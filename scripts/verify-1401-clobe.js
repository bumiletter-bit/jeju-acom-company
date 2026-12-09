// #1401-S 클로브 받기·결의서 없는 카드 사용 검증
//   실행: node scripts/verify-1401-clobe.js   (포트 PORT1401 · 기본 3462)
//   🔴 실DB 에 남기는 것: 없음 — 가짜 표 ct_t1401·er_t1401·ti_t1401 만 만들고 끝에 DROP · 운영 표(card_transactions·expense_reports·tax_invoices)는 줄 수만 읽어 시작·끝 같음을 단언
//   🔴 설정 줄(agent_office_config)은 읽지도 쓰지도 않음(cfgGet 을 가짜로 줌) · 값은 전부 가짜(가맹점·금액·승인번호·사업자번호)
//   ① 받기(카드) = 토큰 문 · 넣기 · 겹침 ①②③ · 같은 날 같은 가게 같은 금액 2건 · 취소 갱신 · dry · 200줄 상한 · 카드 종류 알약 글
//   ② 받기(계산서) = 있는 줄 빈칸만 채움 · 공급자 범위 · SALES 건너뜀 · 수정 계산서 당초 승인번호
//   ③ 카드 → 결의서(cardTxToExpense) = 잇기 · 두 번째는 건너뜀 · 승인번호 결의서 겹침
//   ④ 원본 대조 = 결의서 일괄 업로드·check-duplicates 는 새 갈래 2줄 말고 #1401 직전 커밋(ff7bfdc · BASE1401 로 바꿈) 과 같음(898 배포 뒤 HEAD 엔 이미 들어 있어서)
//   ⑤ 화면 = public/card-unbilled.js 를 가짜 전역으로 띄워 실클릭(Playwright · PW1401 = playwright-core 가 든 폴더 · CHROME1401 = chrome.exe)
require('dotenv').config();
const path = require('path'), fs = require('fs'), crypto = require('crypto'), { execFileSync } = require('child_process');
const express = require('express'); const { Pool } = require('pg');
const ROOT = path.join(__dirname, '..'), PORT = Number(process.env.PORT1401) || 3462, BASE = 'http://localhost:' + PORT;
const CT = 'ct_t1401', ER = 'er_t1401', TI = 'ti_t1401';
let pass = 0, fail = 0; const ok = (c, m, d) => { c ? pass++ : fail++; console.log((c ? '  ✅ ' : '  ❌ ') + m + (c || d == null ? '' : ' — ' + String(d).slice(0, 400))); return !!c; };
const ADM = { id: 990801, role: 'admin', name: '시험관리자' };
const TOKEN = 'T'.repeat(40), SHA = crypto.createHash('sha256').update(TOKEN).digest('hex');

(async () => {
    for (const t of [CT, ER, TI]) if (!/_t1401$/.test(t)) throw new Error('가짜 표 이름 틀림 ' + t);
    const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false }, max: 3 });
    const q = async (s, p) => (await pool.query(s, p)).rows;
    const realCounts = async () => (await q(`SELECT (SELECT count(*) FROM card_transactions)::int a, (SELECT count(*) FROM expense_reports)::int b, (SELECT count(*) FROM tax_invoices)::int c`))[0];
    const real0 = await realCounts();
    const drop = () => pool.query(`DROP TABLE IF EXISTS ${CT}, ${ER}, ${TI}`);
    await drop();
    await pool.query(`CREATE TABLE ${ER} (id SERIAL PRIMARY KEY, title VARCHAR(200) NOT NULL, applicant_id INTEGER, total_amount INTEGER DEFAULT 0, purpose TEXT, items JSONB DEFAULT '[]'::jsonb,
        status VARCHAR(20) DEFAULT 'pending', manager_id INTEGER, ceo_id INTEGER, use_date DATE, created_at TIMESTAMP DEFAULT NOW())`);
    await pool.query(`CREATE TABLE ${CT} (id SERIAL PRIMARY KEY, transaction_date DATE NOT NULL, merchant_name VARCHAR(200) NOT NULL, amount NUMERIC NOT NULL DEFAULT 0, category VARCHAR(50) DEFAULT '기타',
        memo TEXT DEFAULT '', expense_report_id INTEGER REFERENCES ${ER}(id) ON DELETE SET NULL, card_name VARCHAR(100) DEFAULT '제주은행 법인카드', created_by INTEGER, created_at TIMESTAMP DEFAULT NOW(), is_processed BOOLEAN DEFAULT false)`);
    await pool.query(`CREATE TABLE ${TI} (id SERIAL PRIMARY KEY, supplier TEXT NOT NULL DEFAULT 'other', supplier_name TEXT, supplier_bizno TEXT, approval_no TEXT, kind TEXT, orig_approval_no TEXT,
        issue_date DATE, supply_amount BIGINT, vat_amount BIGINT, total_amount BIGINT, mail_folder TEXT, mail_uid BIGINT, mail_uidvalidity BIGINT, mail_subject TEXT, mail_at TIMESTAMPTZ,
        pdf_name TEXT, pdf_data BYTEA, read_status TEXT NOT NULL DEFAULT 'check', read_note TEXT, status TEXT NOT NULL DEFAULT 'draft', memo TEXT, confirmed_by TEXT, confirmed_at TIMESTAMPTZ,
        dedup_key TEXT NOT NULL UNIQUE, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
    await pool.query(`CREATE UNIQUE INDEX ${TI}_approval ON ${TI} (approval_no) WHERE approval_no IS NOT NULL`);

    let desk = { enabled: true, token_sha256: SHA, cards: { '0003': { label: '법인 큰카드' } } };
    const taxCfg = { suppliers: { hyodon: ['111-22-33333'], sion: ['2223334445'], cj: ['3334445556'] } };
    const audits = [];
    const app = express(); app.use(express.json({ limit: '5mb' }));
    let who = { id: 990801, role: 'admin', name: '시험관리자' };
    const auth = (req, res, next) => { if (!req.headers.authorization) return res.status(401).json({ error: 'no' }); req.user = who; next(); };
    const adminOrAccountant = (req, res, next) => (req.user.role === 'admin' || req.user.role === 'accountant') ? next() : res.status(403).json({ error: '권한' });
    let mod;
    let srv;
    let code = 1, br;
    try {
        mod = require(path.join(ROOT, 'clobe-intake.js'))(app, { pool, authMiddleware: auth, adminOrAccountant, writeAudit: async a => { audits.push(a); },
            cardTable: CT, expenseTable: ER, invoiceTable: TI, cfgGet: async k => k === 'clobe_desk' ? desk : k === 'tax_invoice' ? taxCfg : null });
        await mod.ready;
        let threw = false, offMod = null; const offApp = express();
        try { offMod = require(path.join(ROOT, 'clobe-intake.js'))(offApp, { pool, cardTable: 'CardTx;drop' }); } catch (_) { threw = true; }
        const offSrv = offApp.listen(PORT + 1000);
        const offR = await fetch(`http://localhost:${PORT + 1000}/api/clobe/ingest`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Desk-Token': TOKEN }, body: '{}' });
        offSrv.close();
        ok(!threw && offMod && offMod.disabled === true && offR.status === 503 && (await offMod.cardTxToExpense({ card_tx_id: 1, category: '기타' }, ADM)) === 'fail',
            '표 이름이 틀리면 throw 없이 이 모듈만 꺼짐(받기 503 · 결의서 갈래 fail · 운영 표로 안 떨어짐)');
        srv = app.listen(PORT);
        const post = async (body, tok = TOKEN) => { const r = await fetch(BASE + '/api/clobe/ingest', { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, tok ? { 'X-Desk-Token': tok } : {}, { 'X-Desk-By': encodeURIComponent('시험창구') }), body: JSON.stringify(body) }); return { s: r.status, j: await r.json().catch(() => ({})) }; };
        const get = async url => { const r = await fetch(BASE + url, { headers: { Authorization: 'Bearer x' } }); return { s: r.status, j: await r.json().catch(() => ({})) }; };
        const card = (o) => Object.assign({ approvalId: 10000001, approvalNo: '12345678', cardNo: '123456******0001', memberStoreName: '가짜식당', usedAmountKrw: 10000, remainingUsedAmountKrw: 10000, cancelType: 'NONE', usedAt: '2026-11-02T12:34:56' }, o);
        const ct = async () => q(`SELECT * FROM ${CT} ORDER BY id`);

        console.log('⓪ 칸·토큰 문');
        const cols = (await q(`SELECT column_name FROM information_schema.columns WHERE table_name = $1`, [CT])).map(x => x.column_name);
        ok(['approval_no', 'card_last4', 'used_at', 'cancel_type', 'orig_amount', 'source', 'clobe_approval_id', 'card_kind'].every(c => cols.includes(c)), '카드 표에 새 칸 8개(ADD COLUMN IF NOT EXISTS)', cols.join(','));
        ok((await q(`SELECT indexdef FROM pg_indexes WHERE tablename = $1 AND indexname = $2`, [CT, CT + '_clobe_uq']))[0]?.indexdef.includes('UNIQUE'), 'clobe_approval_id 유일 색인');
        let r = await post({ kind: 'card_approvals', items: [card()] }, null); ok(r.s === 401 && r.j.error === 'DESK_TOKEN', '토큰 없음 = 401');
        r = await post({ kind: 'card_approvals', items: [card()] }, 'X'.repeat(40)); ok(r.s === 401, '토큰 틀림 = 401');
        r = await post({ kind: 'card_approvals', items: [card()] }, 'T'.repeat(31)); ok(r.s === 401, '31자 = 401');
        desk.enabled = false; r = await post({ kind: 'card_approvals', items: [card()] }); ok(r.s === 401, '꺼짐(enabled false) = 401'); desk.enabled = true;
        r = await post({ kind: 'bank', items: [] }); ok(r.s === 400 && r.j.error === 'KIND', 'kind 모름 = 400');
        r = await post({ kind: 'card_approvals', items: Array.from({ length: 201 }, (_, i) => card({ approvalId: 1 + i })) }); ok(r.s === 400 && r.j.error === 'TOO_MANY', '201줄 = 400 TOO_MANY');
        ok((await ct()).length === 0, '거절된 요청은 쓰기 0');

        console.log('① 카드 받기');
        r = await post({ kind: 'card_approvals', dry: true, items: [card()] }); ok(r.s === 200 && r.j.inserted === 1 && (await ct()).length === 0, 'dry = 「넣을 1」 · 쓰기 0', JSON.stringify(r.j));
        r = await post({ kind: 'card_approvals', items: [card(), card({ approvalId: 10000002, approvalNo: '22222222', cardNo: '999999******0002', card_kind: 'check', memberStoreName: '가짜마트', usedAmountKrw: 5500, remainingUsedAmountKrw: 5500 }),
            card({ approvalId: 10000009, memberStoreName: '' }), card({ approvalId: 10000010, usedAt: '어제' })] });
        ok(r.j.inserted === 2 && r.j.errors.length === 2 && r.j.errors[0].i === 2, '넣음 2 · 잘못된 줄 2(가맹점 없음·날짜 아님)', JSON.stringify(r.j));
        let rows = await ct();
        ok(rows[0].clobe_approval_id === '10000001' && rows[0].approval_no === '12345678' && rows[0].card_last4 === '0001' && rows[0].source === 'clobe' && Number(rows[0].amount) === 10000 && rows[0].cancel_type === 'NONE', '칸 대응(승인번호·끝4자리·출처·금액)');
        ok(rows[0].card_name === '제주은행 법인카드 카드 0001' && rows[1].card_name === '제주은행 법인카드 체크 0002' && rows[1].card_kind === 'check', 'card_name = 종류 모름 「카드 0001」 · 체크 「체크 0002」', rows.map(x => x.card_name).join(' | '));
        ok(audits.length === 1 && audits[0].source === 'clobe' && audits[0].actor.name === '클코(창구) · 시험창구' && !JSON.stringify(audits[0]).includes('가짜식당'), 'audit = 출처 clobe · 건수만(가맹점 글 없음)');
        r = await post({ kind: 'card_approvals', items: [card()] }); ok(r.j.skipped === 1 && r.j.inserted === 0 && (await ct()).length === 2, '① 같은 클로브 id 다시 = 건너뜀(바뀐 것 없음)');
        r = await post({ kind: 'card_approvals', items: [card({ cancelType: 'FULL_CANCEL', remainingUsedAmountKrw: 0 })] });
        rows = await ct(); ok(r.j.updated === 1 && Number(rows[0].amount) === 0 && rows[0].cancel_type === 'FULL_CANCEL' && Number(rows[0].orig_amount) === 10000 && rows.length === 2, '① 전액 취소 = 같은 줄 금액 0 · cancel_type · 원 승인액 남음');
        r = await post({ kind: 'card_approvals', items: [card({ approvalId: 10000003, cancelType: 'FULL_CANCEL', remainingUsedAmountKrw: 0, memberStoreName: '가짜카페' })] });
        ok(r.j.skipped === 1 && (await ct()).length === 2, '처음 보는 취소 줄 = 넣지 않음');
        // ② 승인번호 + 날짜 + 끝4자리(클로브 id 없는 줄)
        await pool.query(`INSERT INTO ${CT} (transaction_date, merchant_name, amount, approval_no, card_last4) VALUES ('2026-11-03', '가짜약국', 7000, '33333333', '0001')`);
        r = await post({ kind: 'card_approvals', items: [card({ approvalId: 10000004, approvalNo: '33333333', usedAt: '2026-11-03T10:00:00', memberStoreName: '가짜약국(본점)', usedAmountKrw: 7000, remainingUsedAmountKrw: 7000 })] });
        rows = await ct(); ok(r.j.updated === 1 && rows.length === 3 && rows[2].clobe_approval_id === '10000004', '② 승인번호+날짜+끝4자리 = 그 줄에 클로브 id 붙임(새 줄 0)');
        // ③ 옛 엑셀 줄(승인번호 없음) · 같은 날 같은 가게 같은 금액 2건
        await pool.query(`INSERT INTO ${CT} (transaction_date, merchant_name, amount, category, memo, is_processed) VALUES ('2026-11-04', '가짜주유소', 50000, '차량유지비', '사람 메모', true), ('2026-11-05', '가짜문구', 3000, '소모품비', '', false)`);
        const n0 = (await ct()).length;
        r = await post({ kind: 'card_approvals', items: [card({ approvalId: 10000005, approvalNo: '55555555', usedAt: '2026-11-04T08:00:00', memberStoreName: '가짜주유소 제주점', usedAmountKrw: 50000, remainingUsedAmountKrw: 50000 }),
            card({ approvalId: 10000006, approvalNo: '66666666', usedAt: '2026-11-04T18:00:00', memberStoreName: '가짜주유소 제주점', usedAmountKrw: 50000, remainingUsedAmountKrw: 50000 })] });
        rows = await ct();
        const ex = rows.find(x => x.memo === '사람 메모');
        ok(r.j.updated === 1 && r.j.inserted === 1 && rows.length === n0 + 1, '③ 같은 날 같은 가게 같은 금액 2건 = 옛 줄 하나에 하나만 붙고 남는 쪽은 새 줄', JSON.stringify(r.j));
        ok(ex.clobe_approval_id === '10000005' && ex.approval_no === '55555555' && ex.category === '차량유지비' && ex.is_processed === true && Number(ex.amount) === 50000 && ex.source === 'excel', '③ 붙인 옛 줄 = 분류·메모·처리상태·금액 그대로 · 클로브 칸만 채움 · 출처 excel');
        r = await post({ kind: 'card_approvals', items: [card({ approvalId: 10000007, approvalNo: '77777777', usedAt: '2026-11-05T09:00:00', memberStoreName: '가짜문구', usedAmountKrw: 3000, remainingUsedAmountKrw: 3000, cardNo: '1234******0003' })] });
        ok(r.j.updated === 1, '③ 가맹점 글이 같아도 붙음');
        // 결의서 붙은 줄 취소 → cancel_with_report
        const erid = (await q(`INSERT INTO ${ER} (title, total_amount, items, use_date) VALUES ('기타', 5500, '[]', '2026-11-02') RETURNING id`))[0].id;
        const mart = (await ct()).find(x => x.clobe_approval_id === '10000002');
        await pool.query(`UPDATE ${CT} SET expense_report_id = $1 WHERE id = $2`, [erid, mart.id]);
        r = await post({ kind: 'card_approvals', items: [card({ approvalId: 10000002, approvalNo: '22222222', cardNo: '999999******0002', memberStoreName: '가짜마트', usedAmountKrw: 5500, remainingUsedAmountKrw: 0, cancelType: 'FULL_CANCEL' })] });
        ok(r.j.updated === 1 && r.j.cancel_with_report.length === 1 && r.j.cancel_with_report[0] === mart.id && (await q(`SELECT count(*)::int n FROM ${ER}`))[0].n === 1, '결의서가 붙은 줄 취소 = cancel_with_report 에 id · 결의서는 그대로');

        console.log('①-점검 C·②·③·④·⑥');
        // C = 옛 엑셀 줄에 클로브 id 가 붙은 뒤 두 번째·세 번째 받기(부분·전액 취소)에도 금액 무접촉
        const exC = card({ approvalId: 10000005, approvalNo: '55555555', usedAt: '2026-11-04T08:00:00', memberStoreName: '가짜주유소 제주점', usedAmountKrw: 50000 });
        r = await post({ kind: 'card_approvals', items: [Object.assign({}, exC, { remainingUsedAmountKrw: 30000, cancelType: 'PARTIAL_CANCEL' })] });
        let exNow = (await q(`SELECT * FROM ${CT} WHERE id = $1`, [ex.id]))[0];
        ok(r.j.updated === 1 && Number(exNow.amount) === 50000 && exNow.cancel_type === 'PARTIAL_CANCEL' && r.j.cancel_excel.includes(ex.id), 'C 엑셀 줄 두 번째 받기(부분 취소) = 금액 그대로 · 취소 표시 · 응답 cancel_excel', JSON.stringify(r.j));
        r = await post({ kind: 'card_approvals', items: [Object.assign({}, exC, { remainingUsedAmountKrw: 0, cancelType: 'FULL_CANCEL' })] });
        exNow = (await q(`SELECT * FROM ${CT} WHERE id = $1`, [ex.id]))[0];
        ok(r.j.updated === 1 && Number(exNow.amount) === 50000 && exNow.cancel_type === 'FULL_CANCEL' && r.j.cancel_excel.includes(ex.id) && exNow.source === 'excel', 'C 세 번째 받기(전액 취소) = 금액 그대로 · 표시만 · 출처 excel 그대로');
        r = await post({ kind: 'card_approvals', items: [Object.assign({}, exC, { remainingUsedAmountKrw: 0, cancelType: 'FULL_CANCEL' })] });
        ok(r.j.skipped === 1 && r.j.cancel_excel.length === 0, 'C 같은 것 다시 = 건너뜀(알림 반복 없음)');
        // ② used_at 없는 줄 = 매번 updated·audit 안 됨
        const a0 = audits.length;
        r = await post({ kind: 'card_approvals', items: [card({ approvalId: 10000020, approvalNo: '20202020', usedAt: '2026-11-08', memberStoreName: '가짜빵집', usedAmountKrw: 4000, remainingUsedAmountKrw: 4000 })] });
        const a1 = audits.length;
        r = await post({ kind: 'card_approvals', items: [card({ approvalId: 10000020, approvalNo: '20202020', usedAt: '2026-11-08', memberStoreName: '가짜빵집', usedAmountKrw: 4000, remainingUsedAmountKrw: 4000 })] });
        ok(a1 === a0 + 1 && r.j.skipped === 1 && r.j.updated === 0 && audits.length === a1, '② 시각 없는 줄 다시 = 건너뜀 · audit 안 늘어남');
        // ④ 부분 취소 + 결의서 붙은 클로브 줄 = cancel_with_report
        const bread = (await ct()).find(x => x.clobe_approval_id === '10000020');
        const erB = (await q(`INSERT INTO ${ER} (title, total_amount, items, use_date) VALUES ('기타', 4000, '[]', '2026-11-08') RETURNING id`))[0].id;
        await pool.query(`UPDATE ${CT} SET expense_report_id = $1 WHERE id = $2`, [erB, bread.id]);
        r = await post({ kind: 'card_approvals', items: [card({ approvalId: 10000020, approvalNo: '20202020', usedAt: '2026-11-08', memberStoreName: '가짜빵집', usedAmountKrw: 4000, remainingUsedAmountKrw: 1500, cancelType: 'PARTIAL_CANCEL' })] });
        ok(r.j.updated === 1 && r.j.cancel_with_report.includes(bread.id) && Number((await q(`SELECT amount FROM ${CT} WHERE id = $1`, [bread.id]))[0].amount) === 1500, '④ 부분 취소도 결의서 붙은 줄이면 cancel_with_report · 클로브 줄 금액은 남은 금액');
        // ③ X-Desk-Order = audit 이름에 지시 번호
        const a2 = audits.length;
        const rr = await fetch(BASE + '/api/clobe/ingest', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Desk-Token': TOKEN, 'X-Desk-Order': '4321' }, body: JSON.stringify({ kind: 'card_approvals', items: [card({ approvalId: 10000021, approvalNo: '21212121', memberStoreName: '가짜서점', usedAmountKrw: 9000, remainingUsedAmountKrw: 9000 })] }) });
        ok(rr.status === 200 && audits.length === a2 + 1 && audits[a2].actor.name === '클코(창구) · 지시 4321', '③ X-Desk-Order 머리 = audit 이름 「지시 4321」', audits[a2] && audits[a2].actor.name);
        // ⑥ 빈 가맹점 옛 줄은 짝 후보 아님
        await pool.query(`INSERT INTO ${CT} (transaction_date, merchant_name, amount) VALUES ('2026-11-09', '', 6000)`);
        r = await post({ kind: 'card_approvals', items: [card({ approvalId: 10000022, approvalNo: '22220000', usedAt: '2026-11-09T10:00:00', memberStoreName: '가짜꽃집', usedAmountKrw: 6000, remainingUsedAmountKrw: 6000 })] });
        ok(r.j.inserted === 1 && (await q(`SELECT clobe_approval_id FROM ${CT} WHERE merchant_name = '' `))[0].clobe_approval_id === null, '⑥ 빈 가맹점 엑셀 줄에 안 붙음 · 새 줄');
        // 재점검 = 미입력 엑셀 줄이 전액 취소 / 부분 취소로 받힘
        await pool.query(`INSERT INTO ${CT} (transaction_date, merchant_name, amount) VALUES ('2026-11-10', '가짜세탁', 8000), ('2026-11-11', '가짜철물', 20000)`);
        r = await post({ kind: 'card_approvals', items: [card({ approvalId: 10000030, approvalNo: '30303030', usedAt: '2026-11-10T09:00:00', memberStoreName: '가짜세탁', usedAmountKrw: 8000, remainingUsedAmountKrw: 0, cancelType: 'FULL_CANCEL' }),
            card({ approvalId: 10000031, approvalNo: '31313131', usedAt: '2026-11-11T09:00:00', memberStoreName: '가짜철물', usedAmountKrw: 20000, remainingUsedAmountKrw: 12000, cancelType: 'PARTIAL_CANCEL' })] });
        var wash = (await ct()).find(x => x.merchant_name === '가짜세탁'), iron = (await ct()).find(x => x.merchant_name === '가짜철물');
        ok(r.j.updated === 2 && Number(wash.amount) === 8000 && wash.cancel_type === 'FULL_CANCEL' && Number(iron.amount) === 20000 && iron.cancel_type === 'PARTIAL_CANCEL', '엑셀 줄 전액·부분 취소 = 금액 그대로 · 표시만');

        console.log('①-S5 옛 엑셀 짝 넓힘(③b 정규화 · ③c 날짜+금액 유일 · ③d 해외 · 양쪽 1:1 · 겹칠 수 있음)');
        await pool.query(`INSERT INTO ${CT} (transaction_date, merchant_name, amount) VALUES
            ('2026-12-11', '가짜_상회-제주', 7000), ('2026-12-12', 'PGX-가짜몰_결제', 8800), ('2026-12-13', '가짜엑스가게', 4400), ('2026-12-13', '가짜와이가게', 4400),
            ('2026-12-14', '가짜넷플', 10250), ('2026-12-16', '가짜클라우드', 5150), ('2026-12-17', '가짜앱', 6000), ('2026-12-18', '가짜제트상점', 3000)`);
        const exS5 = Object.fromEntries((await q(`SELECT id, merchant_name FROM ${CT} WHERE transaction_date >= '2026-12-11'`)).map(r => [r.merchant_name, r.id]));
        const F = o => card(Object.assign({ homeForeignType: 'FOREIGN' }, o));
        const s5 = [
            card({ approvalId: 10000501, approvalNo: '50100001', usedAt: '2026-12-11T10:00:00', memberStoreName: '(주)가짜상회', usedAmountKrw: 7000, remainingUsedAmountKrw: 7000 }),          // ③b
            card({ approvalId: 10000502, approvalNo: '50200002', usedAt: '2026-12-12T10:00:00', memberStoreName: '전혀다른이름', usedAmountKrw: 8800, remainingUsedAmountKrw: 8800 }),          // ③c
            card({ approvalId: 10000503, approvalNo: '50300003', usedAt: '2026-12-13T10:00:00', memberStoreName: '또다른이름', usedAmountKrw: 4400, remainingUsedAmountKrw: 4400 }),            // ③c 후보 2 = 안 붙임 · 겹칠 수 있음
            F({ approvalId: 10000504, approvalNo: '50400004', usedAt: '2026-12-14T10:00:00', memberStoreName: '가짜넷플 서비스', usedAmountKrw: 10000, remainingUsedAmountKrw: 10000 }),     // ③d +2.5%
            F({ approvalId: 10000505, approvalNo: '50500005', usedAt: '2026-12-15T10:00:00', memberStoreName: '가짜클라우드', usedAmountKrw: 5000, remainingUsedAmountKrw: 5000 }),           // ③d 하루 뒤 +3%
            F({ approvalId: 10000506, approvalNo: '50600006', usedAt: '2026-12-17T10:00:00', memberStoreName: '가짜앱', usedAmountKrw: 5000, remainingUsedAmountKrw: 5000 }),                 // ③d +20% = 안 붙임 · 겹칠 수 있음
            card({ approvalId: 10000507, approvalNo: '50700007', usedAt: '2026-12-18T10:00:00', memberStoreName: '갑가게', usedAmountKrw: 3000, remainingUsedAmountKrw: 3000 }),              // 같은 엑셀 줄을 둘이 노림 = 둘 다 안 붙임
            card({ approvalId: 10000508, approvalNo: '50800008', usedAt: '2026-12-18T11:00:00', memberStoreName: '을가게', usedAmountKrw: 3000, remainingUsedAmountKrw: 3000 })];
        r = await post({ kind: 'card_approvals', dry: true, items: s5 });
        const dryS5 = JSON.stringify([r.j.updated, r.j.inserted, r.j.maybe_dup, r.j.matched_by]);
        ok((await q(`SELECT count(*)::int n FROM ${CT} WHERE clobe_approval_id::text LIKE '100005%'`))[0].n === 0, 'dry = 쓰기 0');
        r = await post({ kind: 'card_approvals', items: s5 });
        ok(r.j.updated === 4 && r.j.inserted === 4 && r.j.maybe_dup === 4 && JSON.stringify(r.j.matched_by) === JSON.stringify({ excel_b: 1, excel_c: 1, excel_d: 2 }) && dryS5 === JSON.stringify([r.j.updated, r.j.inserted, r.j.maybe_dup, r.j.matched_by]),
            '붙임 4(③b 1 · ③c 1 · ③d 2) · 새로 4 · 겹칠 수 있음 4 · dry 수치 = 실제 수치', JSON.stringify(r.j) + ' dry ' + dryS5);
        const s5rows = Object.fromEntries((await q(`SELECT * FROM ${CT} WHERE transaction_date >= '2026-12-11'`)).map(x => [x.clobe_approval_id || 'ex' + x.id, x]));
        const at = (cid) => s5rows[cid];
        ok(at('10000501').id === exS5['가짜_상회-제주'] && at('10000501').match_how === 'excel_b' && at('10000502').id === exS5['PGX-가짜몰_결제'] && at('10000502').match_how === 'excel_c',
            '③b·③c = 그 엑셀 줄에 붙고 붙인 단계(match_how) 남음');
        ok(at('10000504').id === exS5['가짜넷플'] && Number(at('10000504').amount) === 10250 && Number(at('10000504').orig_amount) === 10000 && at('10000504').match_how === 'excel_d'
            && at('10000505').id === exS5['가짜클라우드'] && Number(at('10000505').amount) === 5150 && at('10000505').source === 'excel',
            '③d 해외 = 엑셀 금액 그대로(10,250 · 5,150) · 클로브 원화는 orig_amount · 하루 뒤 엑셀 날짜도 붙음');
        ok(at('10000503').source === 'clobe' && at('10000503').match_how === 'clobe_new_dup' && s5rows['ex' + exS5['가짜엑스가게']] && s5rows['ex' + exS5['가짜와이가게']]
            && at('10000506').match_how === 'clobe_new_dup' && Number(s5rows['ex' + exS5['가짜앱']].amount) === 6000
            && at('10000507').match_how === 'clobe_new_dup' && at('10000508').match_how === 'clobe_new_dup' && s5rows['ex' + exS5['가짜제트상점']],
            '애매(후보 2 · 같은 엑셀 줄을 둘이 노림 · 해외 금액 범위 밖) = 안 붙임 · 새 줄은 「엑셀과 겹칠 수 있음」(clobe_new_dup) · 엑셀 줄 그대로');
        r = await post({ kind: 'card_approvals', items: s5 });
        ok(r.j.inserted === 0 && r.j.updated === 0 && r.j.skipped === 8, '같은 묶음 다시 = 건너뜀 8(새 줄·붙임 0)', JSON.stringify(r.j));
        r = await get('/api/clobe/card-unbilled');
        const mhs = Object.fromEntries((r.j.items || []).map(x => [x.id, x.match_how]));
        ok(mhs[at('10000503').id] === 'clobe_new_dup', '목록에 match_how 실림(화면 「엑셀과 겹칠 수 있음」 알약용)');
        await pool.query(`DELETE FROM ${CT} WHERE transaction_date >= '2026-12-11'`);
        // 점검 S5 ② = ③d 는 정규화 가맹점 글 3자 이상만 · ① = 같은 엑셀 줄을 두 받기가 동시에 노려도 클로브 id 안 덮임
        await pool.query(`INSERT INTO ${CT} (transaction_date, merchant_name, amount) VALUES ('2026-12-20', 'AB', 5100), ('2026-12-21', '가짜동시상점', 9000)`);
        r = await post({ kind: 'card_approvals', items: [F({ approvalId: 10000601, approvalNo: '60100001', usedAt: '2026-12-20T10:00:00', memberStoreName: 'AB', usedAmountKrw: 5000, remainingUsedAmountKrw: 5000 })] });
        ok(r.j.inserted === 1 && r.j.maybe_dup === 1 && !(r.j.matched_by || {}).excel_d, '③d 가맹점 정규화 글 2자 = 안 붙임 · 새 줄 「엑셀과 겹칠 수 있음」', JSON.stringify(r.j));
        const race = (cid, ap) => post({ kind: 'card_approvals', items: [card({ approvalId: cid, approvalNo: ap, usedAt: '2026-12-21T10:00:00', memberStoreName: '가짜동시상점', usedAmountKrw: 9000, remainingUsedAmountKrw: 9000 })] });
        const [ra, rb] = await Promise.all([race(10000602, '60200002'), race(10000603, '60300003')]);
        const rRace = await q(`SELECT clobe_approval_id::text c, source, match_how FROM ${CT} WHERE transaction_date = '2026-12-21' ORDER BY id`);
        ok(rRace.length === 2 && rRace[0].source === 'excel' && ['10000602', '10000603'].includes(rRace[0].c) && rRace[1].source === 'clobe' && rRace[1].c !== rRace[0].c && ra.j.updated + rb.j.updated === 1 && ra.j.inserted + rb.j.inserted === 1,
            '동시 받기 = 엑셀 줄엔 한쪽 id 만 · 다른 쪽은 새 줄(id 덮임 없음)', JSON.stringify([rRace, ra.j.matched_by, rb.j.matched_by, ra.j.maybe_dup, rb.j.maybe_dup]));
        await pool.query(`DELETE FROM ${CT} WHERE transaction_date >= '2026-12-11'`);

        console.log('② 계산서 받기');
        const inv = o => Object.assign({ id: '20261101-41000000-abcd0001', type: 'PURCHASE', reportingDate: '2026-11-01', issueDate: '2026-11-02', supplierCompanyName: '가짜농협', supplierRegNumber: '1112233333', supplierName: '홍가짜', supplyValue: 1000000, taxAmount: 0, totalAmount: 1000000, taxationType: 'TAX_FREE', invoiceKind: '일반', note: null }, o);
        // 우리 표 꼴 = 하이픈 없는 24자·소문자(메일 길) · 클로브 꼴 = 8-8-8 하이픈(점검 B · 여기선 대문자도 섞어 봄)
        await pool.query(`INSERT INTO ${TI} (supplier, approval_no, kind, issue_date, total_amount, status, memo, read_status, dedup_key, mail_subject) VALUES ('hyodon', '2026110141000000abcd0002', 'modify', '2026-11-01', -1000000, 'confirmed', '사람 메모', 'read', 'a:2026110141000000abcd0002', '메일 제목')`);
        r = await post({ kind: 'tax_invoices', items: [inv(),
            inv({ id: '20261101-41000000-ABCD0002', supplyValue: -1000000, totalAmount: -1000000, invoiceKind: '일반(수정)', modificationReason: '기재사항 착오정정', note: '당초 승인번호(20261101-41000000-abcd0001)' }),
            inv({ id: '20261101-41000000-zzzz0003', supplierRegNumber: '9998887776', supplierCompanyName: '가짜통신' }),
            inv({ id: '20261101-41000000-ssss0004', type: 'SALES' })] });
        ok(r.s === 200 && r.j.inserted === 1 && r.j.updated === 1 && r.j.skipped === 2 && r.j.scope === 'shown', "기본 범위 'shown' = 넣음 1(효돈) · 갱신 1 · 건너뜀 2(다른 공급자·SALES)", JSON.stringify(r.j));
        let ti = await q(`SELECT * FROM ${TI} ORDER BY id`);
        const t1 = ti.find(x => x.approval_no === '2026110141000000abcd0001'), t2 = ti.find(x => x.approval_no === '2026110141000000abcd0002');
        ok(ti.length === 2 && t1 && t2 && !ti.some(x => /-|[A-Z]/.test(x.approval_no)), 'B 승인번호 정규화 = 하이픈·대문자 꼴로 와도 있는 줄을 찾음(한 장 더 안 생김) · 새 줄은 하이픈 없는 24자 소문자로 저장', ti.map(x => x.approval_no).join(','));
        ok(t1 && t1.supplier === 'hyodon' && t1.supplier_name === '가짜농협' && t1.supplier_bizno === '111-22-33333' && t1.kind === 'free' && t1.read_status === 'read' && t1.dedup_key === 'a:' + t1.approval_no && Number(t1.vat_amount) === 0,
            '새 줄 = 공급자 판정(설정 사업자번호)·상호(대표자 이름 아님)·면세·dedup_key a:', JSON.stringify(t1 && { s: t1.supplier, n: t1.supplier_name, b: t1.supplier_bizno, k: t1.kind }));
        ok(t2.orig_approval_no === '2026110141000000abcd0001' && t2.supplier_name === '가짜농협' && t2.status === 'confirmed' && t2.memo === '사람 메모' && t2.mail_subject === '메일 제목' && t2.kind === 'modify' && Number(t2.total_amount) === -1000000,
            '있는 줄 = 빈칸만 채움(당초 승인번호·상호) · 사람이 누른 상태·메모·메일·이미 있는 값 그대로');
        r = await post({ kind: 'tax_invoices', items: [inv(), inv({ id: '20261101-41000000-abcd0002', note: '당초 승인번호(20261101-41000000-abcd0001)' })] });
        ok(r.j.skipped === 2 && r.j.updated === 0 && r.j.inserted === 0, '같은 것 다시 = 건너뜀 2');
        desk.tax_scope = 'purchase';
        r = await post({ kind: 'tax_invoices', items: [inv({ id: '20261101-41000000-zzzz0003', supplierRegNumber: '9998887776', supplierCompanyName: '가짜통신' }), inv({ id: '20261101-41000000-ssss0004', type: 'SALES' })] });
        ti = await q(`SELECT supplier FROM ${TI} WHERE approval_no = '2026110141000000zzzz0003'`);
        ok(r.j.inserted === 1 && r.j.skipped === 1 && ti[0] && ti[0].supplier === 'other', "'purchase' = 다른 공급자는 supplier other 로 · SALES 는 그래도 건너뜀");
        delete desk.tax_scope;

        console.log('③ 결의서 없는 카드 사용 · 카드 → 결의서');
        r = await get('/api/clobe/card-unbilled');
        const ids = (r.j.items || []).map(x => x.id);
        const big = (await ct()).find(x => x.clobe_approval_id === '10000007');
        ok(r.s === 200 && !ids.includes(mart.id) && !ids.includes(ex.id) && !(r.j.items || []).some(x => Number(x.amount) <= 0) && ids.includes(big.id), '목록 = 결의서 없음·미입력·금액 있음만(결의서 붙은 줄·처리된 줄·취소 0원 빠짐)', ids.join(','));
        const ironItem = (r.j.items || []).find(x => x.id === iron.id);
        ok(!ids.includes(wash.id) && ironItem && ironItem.amount === 20000 && ironItem.cancel_type === 'PARTIAL_CANCEL', '재점검 = 전액 취소 엑셀 줄은 목록에 없음 · 부분 취소 엑셀 줄은 원금액으로 뜨고 cancel_type 실림');
        ok((await mod.cardTxToExpense({ card_tx_id: wash.id, category: '기타' }, ADM, null, 990803)) === 'skip' && (await q(`SELECT expense_report_id FROM ${CT} WHERE id = $1`, [wash.id]))[0].expense_report_id === null, '재점검 = 전액 취소 엑셀 줄로 결의서 거절');
        const lab = Object.fromEntries((r.j.items || []).map(x => [x.id, x.card_label]));
        ok(lab[big.id] === '법인 큰카드' && Object.values(lab).includes('카드 0001') && !JSON.stringify(r.j).includes(SHA), '알약 글 = 설정 별칭 우선 · 모르면 「카드 0001」 · 토큰 해시는 안 내려감', JSON.stringify(lab));
        who = { id: 990802, role: 'user', name: '시험직원' }; r = await get('/api/clobe/card-unbilled'); ok(r.s === 403, '일반 직원 = 403(카드 목록과 같은 권한)'); who = { id: 990801, role: 'admin', name: '시험관리자' };
        const res1 = await mod.cardTxToExpense({ card_tx_id: big.id, category: '소모품비', detail: '사무용품', purpose: '시험 목적' }, ADM, null, 990803);
        const e1 = (await q(`SELECT * FROM ${ER} ORDER BY id DESC LIMIT 1`))[0], big2 = (await q(`SELECT * FROM ${CT} WHERE id = $1`, [big.id]))[0];
        ok(res1 === 'ok' && big2.expense_report_id === e1.id && e1.total_amount === 3000 && e1.title === '소모품비' && e1.ceo_id === 990803 && String(e1.use_date.toISOString ? new Date(e1.use_date.getTime() - e1.use_date.getTimezoneOffset() * 60000).toISOString().slice(0, 10) : e1.use_date) === '2026-11-05'
            && e1.items[0].approval_no === '77777777' && e1.items[0].card_tx_id === big.id && e1.items[0].note === '가짜문구', '잇기 = 결의서 1(금액·날짜·거래처는 카드 줄 값) · 카드 줄 expense_report_id', JSON.stringify(e1.items));
        ok((await mod.cardTxToExpense({ card_tx_id: big.id, category: '소모품비' }, ADM, null, 990803)) === 'skip', '두 번째 = 건너뜀(이미 이어짐)');
        await pool.query(`UPDATE ${CT} SET expense_report_id = NULL WHERE id = $1`, [big.id]);
        ok((await mod.cardTxToExpense({ card_tx_id: big.id, category: '소모품비' }, ADM, null, 990803)) === 'skip', '같은 승인번호+끝4자리+사용일 결의서가 있으면 건너뜀(새 열쇠)');
        ok((await mod.cardTxToExpense({ card_tx_id: mart.id, category: '기타' }, ADM, null, 990803)) === 'skip', '취소 0원 줄 = 건너뜀');
        ok((await mod.cardTxToExpense({ card_tx_id: 'x', category: '기타' }, ADM, null, 990803)) === 'fail', '잘못된 번호 = 실패');
        const flower = (await ct()).find(x => x.clobe_approval_id === '10000022'), erN = (await q(`SELECT count(*)::int n FROM ${ER}`))[0].n;
        const rU = await mod.cardTxToExpense({ card_tx_id: flower.id, category: '기타' }, { id: 990802, role: 'user', name: '시험직원' }, null, 990803);
        const rN = await mod.cardTxToExpense({ card_tx_id: flower.id, category: '기타' }, null, null, 990803);
        ok(rU === 'fail' && rN === 'fail' && (await q(`SELECT count(*)::int n FROM ${ER}`))[0].n === erN && (await q(`SELECT expense_report_id FROM ${CT} WHERE id = $1`, [flower.id]))[0].expense_report_id === null,
            'A 일반 직원·계정 없음이 card_tx_id 를 실으면 거절(결의서 0 · 카드 줄 안 이어짐)');
        const rAcc = await mod.cardTxToExpense({ card_tx_id: flower.id, category: '기타' }, { id: 990804, role: 'accountant', name: '시험세무' }, null, 990803);
        ok(rAcc === 'ok', 'A 세무사 계정 = 됨(카드 목록과 같은 권한)');
        await pool.query(`DELETE FROM ${ER} WHERE id = $1`, [e1.id]);
        ok((await q(`SELECT expense_report_id FROM ${CT} WHERE id = $1`, [big.id]))[0].expense_report_id === null, '결의서 지우면 카드 줄은 목록으로 돌아옴(ON DELETE SET NULL)');

        console.log('④ 원본 대조(결의서 일괄 업로드·중복 확인)');
        const SV = 'ser' + 'ver.js';
        const LF = s => s.replace(/\r\n/g, '\n');
        const now = LF(fs.readFileSync(path.join(ROOT, SV), 'utf8')), head = LF(execFileSync('git', ['show', (process.env.BASE1401 || 'ff7bfdc') + ':' + SV], { cwd: ROOT, maxBuffer: 1 << 28 }).toString('utf8'));
        const seg = (s, a, b) => { const i = s.indexOf(a); const j = s.indexOf(b, i); return i < 0 || j < 0 ? null : s.slice(i, j); };
        const A1 = "app.post('/api/expense-reports/check-duplicates'", A2 = "app.post('/api/expense-reports/bulk'", B2 = '// 결재자에게 일괄 알림';
        ok(seg(now, A1, A2) && seg(now, A1, A2) === seg(head, A1, A2), 'check-duplicates = HEAD 와 같음');
        const bNow = seg(now, A2, B2), bHead = seg(head, A2, B2);
        const NEW2 = /\n\s*\/\/ #1401-S [^\n]*\n\s*if \(tx && tx\.card_tx_id != null\) \{[^\n]*\n/;
        ok(bNow && NEW2.test(bNow) && bNow.replace(NEW2, '\n') === bHead, '일괄 업로드 = 새 갈래 2줄 말고 HEAD 와 같음');
        ok(/const clobeIntake = require\('\.\/clobe-intake\.js'\)/.test(now) && now.indexOf("require('./clobe-intake.js')") > now.indexOf("app.post('/api/expense-reports/bulk'"), '장착 줄 있음(라우트 안 런타임 참조 · 최상위 참조 없음)');
        ok((now.match(/clobeIntake\./g) || []).length === 1, 'clobeIntake 참조 = 일괄 업로드 안 1곳');

        console.log('⑤ 화면(public/card-unbilled.js 실클릭)');
        const pwDir = process.env.PW1401; let pw = null; try { pw = require(pwDir ? path.join(pwDir, 'node_modules', 'playwright-core') : 'playwright'); } catch (_) { }
        if (!pw) ok(false, 'Playwright 없음 → 화면 단계 못 함(PW1401 로 playwright-core 폴더)');
        else {
            br = await pw.chromium.launch(process.env.CHROME1401 ? { executablePath: process.env.CHROME1401 } : {});
            const CSS = ['styles.css', 'theme.css', 'card-unbilled.css', 'ao-dark.css'].map(f => fs.readFileSync(path.join(ROOT, 'public', f), 'utf8')).join('\n');
            const JS = fs.readFileSync(path.join(ROOT, 'public', 'card-unbilled.js'), 'utf8');
            const list = { ok: true, items: [
                { id: 11, transaction_date: '2026-11-05', merchant_name: '가짜문구', amount: 3000, card_last4: '5384', card_kind: 'credit', card_label: '신용 5384', memo: '' },
                { id: 12, transaction_date: '2026-11-06', merchant_name: '가짜식당', amount: 12000, card_last4: '8236', card_kind: 'check', card_label: '체크 8236', memo: '점심' },
                { id: 13, transaction_date: '2026-11-07', merchant_name: '가짜<b>마트 아주 긴 가맹점 이름이 붙은 제주 어딘가의 상점', amount: 5000, card_last4: '5693', card_kind: 'credit', card_label: '신용 5693', memo: '', cancel_type: 'PARTIAL_CANCEL' }] };
            const page = async (w, lst) => {
                const pg = await (await br.newContext({ viewport: { width: w, height: w < 600 ? 844 : 900 }, hasTouch: true, isMobile: w < 600 })).newPage();
                const errs = []; pg.on('pageerror', e => errs.push(e.message));
                await pg.setContent(`<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>${CSS}</style></head><body><div><button id="expense-bulk-btn">📤 엑셀 일괄 업로드</button></div><script>
                    let currentUser = null; const EXPENSE_CATEGORIES = [{ name: '기타', detail: '' }, { name: '소모품비', detail: '사무용품' }];
                    window.__calls = []; window.__preview = null; window.__alerts = [];
                    async function api(u, m, b) { __calls.push([u, m || 'GET', b]); if (u === '/api/clobe/card-unbilled') return ${JSON.stringify(lst)}; if (u === '/api/expense-reports/check-duplicates') return { results: b.transactions.map((t, i) => ({ isDuplicate: i === 1 })) }; throw new Error('?'); }
                    function akmAlert(m) { __alerts.push(m); } function classifyExpenseAuto(n, m) { return /문구/.test(m) ? '소모품비' : '기타'; } function showBulkExpensePreview(t) { __preview = t; } window.__toasts = []; function showToast(m, t) { __toasts.push([m, t]); }
                </script><script>${JS}</script></body></html>`);
                return { pg, errs };
            };
            const { pg, errs } = await page(390, list);
            ok(await pg.$eval('#expense-card-unbilled-btn', b => getComputedStyle(b).display === 'none'), '로그인 전·권한 없음 = 단추 숨김');
            await pg.evaluate(() => { currentUser = { role: 'user' }; }); await pg.waitForTimeout(2300);
            ok(await pg.$eval('#expense-card-unbilled-btn', b => getComputedStyle(b).display === 'none'), '일반 직원 = 숨김');
            await pg.evaluate(() => { currentUser = { role: 'admin' }; }); await pg.waitForTimeout(2300);
            ok(await pg.$eval('#expense-card-unbilled-btn', b => getComputedStyle(b).display !== 'none'), '관리자 = 단추 보임(엑셀 일괄 업로드 옆)');
            await pg.tap('#expense-card-unbilled-btn'); await pg.waitForSelector('.cu-body tr');
            ok((await pg.$$('.cu-body tr')).length === 3, '목록 3줄');
            const pills = await pg.$$eval('.cu-pill', a => a.map(x => [x.textContent, getComputedStyle(x).fontWeight, getComputedStyle(x).backgroundColor, getComputedStyle(x).borderRadius, getComputedStyle(x).fontSize]));
            ok(pills.map(p => p[0]).join(',') === '신용 5384,체크 8236,신용 5693' && pills.every(p => Number(p[1]) >= 700 && parseFloat(p[3]) >= 100 && p[4] === '12px') && pills[0][2] !== pills[1][2], '카드 알약 = 가이드 알약 꼴(999·12px·굵은 글) · 신용/체크 바탕 다름', JSON.stringify(pills));
            ok(await pg.$eval('.cu-body', b => b.innerHTML.includes('가짜&lt;b&gt;마트')), '가맹점 글 이스케이프');
            const cp = await pg.$$eval('.cu-cancel-pill', a => a.map(x => [x.textContent, x.closest('tr').textContent.includes('마트'), getComputedStyle(x).fontWeight]));
            ok(cp.length === 1 && cp[0][0] === '부분 취소' && cp[0][1] && Number(cp[0][2]) >= 700, '부분 취소 줄에만 「부분 취소」 알약 1개(굵은 글)', JSON.stringify(cp));
            ok(await pg.$eval('.cu-modal', m => !m.querySelector('[style*="color"], [style*="font-size"], [style*="background"]')), '판 안에 inline 색·글자 크기 0(클래스만)');
            const chks = await pg.$$eval('.cu-chk', a => a.map(x => x.checked)); ok(chks.join() === 'true,false,true' && (await pg.$eval('.cu-body', b => b.textContent.includes('비슷한 결의서 있음'))), '비슷한 결의서 줄 = 표시 + 체크 빠짐');
            const sum0 = await pg.evaluate(() => [document.querySelector('.cu-sum-n').textContent, document.querySelector('.cu-sum-amt').textContent, getComputedStyle(document.querySelector('.cu-sum-amt')).fontSize]);
            ok(sum0[0] === '2' && sum0[1] === '8,000' && parseFloat(sum0[2]) >= 22, '맨 위 요약 = 고른 2건 · 합계 8,000원 큰 숫자', sum0);
            ok((await pg.$$('.cu-f')).length === 4, '카드별 걸러 보기 단추 = 전체 + 3장');
            for (const w of [390, 884, 1280]) {
                const P = w === 390 ? { pg, errs } : await page(w, list);
                if (w !== 390) { await P.pg.evaluate(() => { currentUser = { role: 'admin' }; }); await P.pg.waitForTimeout(2300); await P.pg.tap('#expense-card-unbilled-btn'); await P.pg.waitForSelector('.cu-body tr'); }
                const g = await P.pg.evaluate(() => {
                    const m = document.querySelector('.cu-modal'), wr = document.querySelector('.cu-wrap'), r = m.getBoundingClientRect();
                    const hits = [...document.querySelectorAll('.cu-f, .cu-chk-lab, .cu-go, .cu-cancel')].map(e => { const b = e.getBoundingClientRect(), be = getComputedStyle(e, '::before'); const ex = be.content === 'none' ? 0 : -parseFloat(be.top || 0) * 2; return Math.round(Math.max(b.height + (isNaN(ex) ? 0 : ex), 0)); });
                    return { docW: document.documentElement.scrollWidth, vw: innerWidth, inView: r.left >= 0 && r.right <= innerWidth + 0.5, wrapScroll: wr.scrollWidth - wr.clientWidth, minHit: Math.min(...hits), thead: getComputedStyle(document.querySelector('.cu-table thead th.cu-c-day')).display, amtW: getComputedStyle(document.querySelector('.cu-body .cu-c-amt')).fontWeight, over: [...wr.querySelectorAll('*')].filter(e => e.getBoundingClientRect().right > wr.getBoundingClientRect().right + 1).slice(0, 4).map(e => e.tagName + '.' + e.className + ':' + Math.round(e.getBoundingClientRect().width)) };
                    
                });
                ok(g.docW <= g.vw && g.inView && g.wrapScroll <= 1 && g.minHit >= 44 && Number(g.amtW) >= 700 && g.over.length === 0 && (w < 600 ? g.thead === 'none' : g.thead !== 'none'), `${w} 폭 = 가로 넘침 0 · 판이 화면 안 · 누름 44 이상 · 금액 굵게 · ${w < 600 ? "줄 카드 꼴" : "표 꼴"}`, JSON.stringify(g));
                if (w !== 390) {   // 터치 실클릭 한 바퀴 = 걸러 보기 → 고르기 → 미리보기
                    await P.pg.tap('.cu-f[data-v="체크 8236"]'); const n1 = (await P.pg.$$('.cu-body tr')).length;
                    await P.pg.tap('.cu-chk-lab'); await P.pg.tap('.cu-f[data-v=""]'); await P.pg.tap('.cu-go');
                    const pv = await P.pg.evaluate(() => window.__preview);
                    ok(n1 === 1 && pv && pv.length === 3 && P.errs.length === 0, `${w} 폭 터치 = 걸러 보기 1줄 → 고르기 → 미리보기 3건 · 화면 오류 0`, { n1, pv: pv && pv.length, e: P.errs });
                    await P.pg.context().close();
                }
            }
            await pg.tap('.cu-f[data-v="체크 8236"]'); ok((await pg.$$('.cu-body tr')).length === 1 && (await pg.$eval('.cu-f[data-v="체크 8236"]', b => b.getAttribute('aria-pressed'))) === 'true', '「체크 8236」 = 1줄만 · 고른 단추 aria-pressed');
            const box = await (await pg.$('.cu-chk-lab')).boundingBox();
            await pg.touchscreen.tap(box.x + box.width + 4, box.y + box.height / 2);   // 보이는 상자 바깥 4px = 넓힌 누름 영역
            ok(await pg.$eval('.cu-chk', c => c.checked), '체크 상자 바깥 4px 를 눌러도 체크됨(누름 영역 44)');
            await pg.tap('.cu-f[data-v=""]');
            ok((await pg.$eval('.cu-sum-n', s => s.textContent)) === '3', '걸러 본 뒤 고른 것 유지 · 3건');
            await pg.tap('.cu-chk-lab:has(.cu-chk[data-id="13"])');
            await pg.tap('.cu-go');
            const pv = await pg.evaluate(() => window.__preview);
            ok(pv && pv.length === 2 && pv[0].card_tx_id === 11 && pv[0].category === '소모품비' && pv[0].detail === '사무용품' && pv[0].useDate === '2026-11-05' && pv[0].note === '가짜문구' && pv[1].card_tx_id === 12 && pv[1].purpose === '점심',
                '결의서로 올리기 = 기존 미리보기에 card_tx_id 실어 2건', JSON.stringify(pv));
            ok(!(await pg.$('.modal-overlay')), '목록 판 닫힘');
            await pg.tap('#expense-card-unbilled-btn'); await pg.waitForSelector('.cu-body tr'); await pg.keyboard.press('Escape');
            ok(!(await pg.$('.modal-overlay')), 'Esc = 닫힘');
            await pg.tap('#expense-card-unbilled-btn'); await pg.waitForSelector('.cu-body tr'); await pg.tap('.modal-close');
            await pg.evaluate(() => { window.__keep = window.showBulkExpensePreview; window.showBulkExpensePreview = () => { throw new Error('시험 실패'); }; });
            await pg.tap('#expense-card-unbilled-btn'); await pg.waitForSelector('.cu-body tr'); await pg.tap('.cu-go');
            const ts = await pg.evaluate(() => { window.showBulkExpensePreview = window.__keep; return window.__toasts; });
            ok(ts.length === 1 && /시험 실패/.test(ts[0][0]) && ts[0][1] === 'error', '미리보기 실패 = 조용히 멈추지 않고 알림 한 줄(showToast)', JSON.stringify(ts));
            ok(!(await pg.$('.modal-overlay')), '× = 닫힘');
            // 야간 = ao-dark.css 속성만 붙여 봄 · 알약·요약 숫자가 밝은 값과 다름 · 판 바탕 어두움
            await pg.evaluate(() => document.documentElement.setAttribute('data-ao-theme', 'dark'));
            await pg.tap('#expense-card-unbilled-btn'); await pg.waitForSelector('.cu-body tr');
            const dk = await pg.evaluate(() => ({ p: getComputedStyle(document.querySelector('.cu-pill.k-credit')).color, m: getComputedStyle(document.querySelector('.cu-modal')).backgroundColor, n: getComputedStyle(document.querySelector('.cu-sum-amt')).color }));
            ok(dk.p !== 'rgb(55, 48, 163)' && dk.n !== 'rgb(55, 48, 163)' && dk.m !== 'rgb(255, 255, 255)', '야간 = 알약·요약 숫자 밝은 인디고 · 판 바탕 어두움', dk);
            await pg.keyboard.press('Escape'); await pg.evaluate(() => document.documentElement.removeAttribute('data-ao-theme'));
            const calls = await pg.evaluate(() => __calls.map(c => c[0]));
            ok(calls.filter(u => u === '/api/expense-reports/check-duplicates').length === 5, '중복 확인 = 종전 check-duplicates 를 그대로 부름');
            ok(errs.length === 0, '화면 오류 0', errs.join(' | '));
            // 빈 상태 = 판 + 안내 글(알림창 아님) · 올리기 단추 없음
            const E = await page(390, { ok: true, items: [] });
            await E.pg.evaluate(() => { currentUser = { role: 'admin' }; }); await E.pg.waitForTimeout(2300);
            await E.pg.tap('#expense-card-unbilled-btn'); await E.pg.waitForSelector('.cu-empty');
            ok((await E.pg.$eval('.cu-empty-h', e => e.textContent)) === '가져온 카드 사용이 없어요' && !(await E.pg.$('.cu-go')) && (await E.pg.evaluate(() => __alerts.length)) === 0 && E.errs.length === 0, '빈 상태 = 「가져온 카드 사용이 없어요」 + 한 줄 안내 · 올리기 단추 없음');
            await E.pg.tap('.cu-cancel'); ok(!(await E.pg.$('.modal-overlay')), '빈 상태 닫기');
            const M = await page(390, { ok: true, items: [{ id: 21, transaction_date: '2026-11-09', merchant_name: '가짜서점', amount: 7000, card_kind: 'credit', card_label: '신용 5384', match_how: 'clobe_new_dup' },
                { id: 22, transaction_date: '2026-11-10', merchant_name: '가짜빵집', amount: 2000, card_kind: 'credit', card_label: '신용 5384', match_how: 'clobe_new' }] });
            await M.pg.evaluate(() => { currentUser = { role: 'admin' }; }); await M.pg.waitForTimeout(2300);
            await M.pg.tap('#expense-card-unbilled-btn'); await M.pg.waitForSelector('.cu-body tr');
            const mp = await M.pg.evaluate(() => ({ pills: [...document.querySelectorAll('.cu-maybe-pill')].map(x => [x.textContent, x.closest('tr').textContent.includes('서점'), getComputedStyle(x).fontWeight]), chk: [...document.querySelectorAll('.cu-chk')].map(c => c.checked) }));
            ok(mp.pills.length === 1 && mp.pills[0][0] === '엑셀과 겹칠 수 있음' && mp.pills[0][1] && Number(mp.pills[0][2]) >= 700 && mp.chk[0] === false && M.errs.length === 0,
                '「엑셀과 겹칠 수 있음」 알약 = 그 줄에만 · 체크 빠짐', JSON.stringify(mp));
        }
        code = 0;
    } catch (e) { ok(false, '예외', e.stack); }
    finally {
        try { if (br) await br.close(); } catch (_) { }
        try { if (srv) srv.close(); } catch (_) { }
        await drop();
        const left = (await q(`SELECT count(*)::int n FROM pg_tables WHERE tablename IN ($1, $2, $3)`, [CT, ER, TI]))[0].n;
        const real1 = await realCounts();
        ok(left === 0, '가짜 표 3개 지움');
        ok(JSON.stringify(real0) === JSON.stringify(real1), '운영 표 줄 수 그대로(카드·결의서·계산서)', JSON.stringify([real0, real1]));
        await pool.end();
        console.log(`\n결과 ${pass}/${pass + fail}` + (fail ? ` · 실패 ${fail}` : ''));
        process.exit(fail || code ? 1 : 0);
    }
})();
