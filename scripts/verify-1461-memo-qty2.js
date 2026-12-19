// #1461 검증 — 발주 메모함 현금 줄 「수량 확인」 다듬기 · 실DB·실AI·네트워크 0(verify-1459-memo-qty 와 같은 틀 = pglite · 가짜 AI)
//   실행: PGLITE_DIR=<@electric-sql/pglite 가 깔린 폴더> node scripts/verify-1461-memo-qty2.js   (포트 PORT1461 · 기본 3462)
//   ① 헛 보류 줄이기(「개·통」· 숫자·한글 수사 앞 경계) ② 종전 판정 세 갈래 그대로 ③ [현금으로 변경하기]·[되돌리기](to_cash·to_indiv) 뒤에도 표식 유지 · 줄을 열어 [저장] 하면 풀림
'use strict';
const path = require('path'), http = require('http');
const ROOT = path.join(__dirname, '..');
let pass = 0, failN = 0;
const ok = (c, name, extra) => { if (c) { pass++; console.log('  ✅', name); } else { failN++; console.log('  ❌', name, extra !== undefined ? JSON.stringify(extra).slice(0, 700) : ''); } };
const PGL = process.env.PGLITE_DIR;
if (!PGL) { console.log('PGLITE_DIR 가 없어요'); process.exit(2); }
const { PGlite } = require(path.join(PGL, 'node_modules', '@electric-sql', 'pglite'));
const express = require(path.join(ROOT, 'node_modules', 'express'));
const OM = require(path.join(ROOT, 'order-memo.js'));
const PORT = Number(process.env.PORT1461) || 3462;
const CAT = ['고당도 타이벡감귤 / 상품 및 과수: 가정용 - 5kg(로얄과 2S~M)'];
const arr = v => '{' + v.map(x => x == null ? 'NULL' : '"' + String(x).replace(/["\\]/g, '\\$&') + '"').join(',') + '}';
function mkPool(db) {
    const conv = v => Array.isArray(v) ? arr(v) : (v && typeof v === 'object' && !(v instanceof Date)) ? JSON.stringify(v) : v;
    const q = async (sql, p = []) => { const r = await db.query(sql, p.map(conv)); return { rows: r.rows, rowCount: r.affectedRows != null ? r.affectedRows : r.rows.length }; };
    return { query: q, connect: async () => ({ query: q, release() {} }) };
}
// 12/17 실사고 글 꼴(이름·번호는 가짜)
const RAW = '오산시 양산로 398번길 58-5 106동1101호 (늘푸른오스카빌)타이벡5키로  한박스 홍길동 01011112222  경기도 포천시 가산면 가산로 348번길6 2층집 김받음 01033334444 타이벡5키로 한박스 보내는사람 홍길동';
const cashAi = (recv, phone, addr, qty) => ({ buyer: '홍길동', buyer_phone: '010-1111-2222', recv, phone1: phone, phone2: '', addr, option: CAT[0], qty, memo: '', sender: '홍길동', sender_phone: '010-1111-2222', sender_addr: '', date: '' });

(async () => {
    console.log('① 헛 보류 줄이기(순수 함수)');
    const W = OM.qtyWords, D = OM.qtyDoubt;
    ok(D('귤 5kg 2개 보내주세요', 2) === '' && D('타이벡 3kg 두 개요', 2) === '' && D('귤 2통', 2) === '' && D('한라봉 세 개 부탁', 3) === '', '「2개·두 개·2통·세 개」 글의 그 수량 = 통과');
    ok(W('모두 박스에 잘 담아주세요 한라봉 1개').length === 0 && D('모두 박스에 잘 담아주세요 한라봉 1개', 1) === '', '「모두 박스」 = 2박스로 안 읽음');
    ok(W('보내주세 박스').length === 0 && W('하세 박스').length === 0 && W('동네 박스').length === 0 && W('진열 박스').length === 0, '「주세 박스·하세 박스·동네 박스·진열 박스」 = 수량 말 아님');
    ok(W('연락처 010-1234-5678 박스 1개').length === 0 && D('연락처 010-1234-5678 박스 1개', 1) === '' && W('01012345678 박스').length === 0 && W('1234박스').length === 0, '전화번호·긴 숫자 뒤 「박스」 = 수량 말 아님');
    ok(W('3.5 박스').length === 0 && W('12-3 박스').length === 0, '소수·번지 뒤 숫자 = 수량 말 아님');
    ok(W('타이벡 5kg-2박스').join() === '2' && W('귤 - 3박스').join() === '3' && W('.2박스').join() === '2', '「5kg-2박스」·「- 3박스」 = 그대로 읽음(새로 걸리지 않음)');
    ok(D('귤 2개월 뒤 보내주세요', 2) !== '' && D('10개입 2통화', 2) !== '' && D('통장 입금 2통장', 2) !== '', '개월·개입·통화·통장 = 수량 말 아님(2박스는 종전대로 의심)');
    ok(/글에는 1박스인데 2박스/.test(D('한 박스 두 개', 2)) && /글에는 1박스인데 2박스/.test(D('한박스 보내주시고 귤 2개 더요', 2)) && /글에는 1박스인데 3박스/.test(D('한박스 3개 들었나요', 3)), '센 수량 말이 있는 글 = 「개」로는 안 풀림(한 박스 두 개 → 2박스는 종전대로 확인)');
    ok(D('2개 보내주세요', 2) === '' && D('두 개요', 2) === '' && D('2통', 2) === '', '수량 말 없는 글의 「2개·두 개·2통」 = 통과');
    ok(/글에는 1박스인데 2박스/.test(D('30개 든 한 박스', 2)) && D('30개 든 한 박스', 1) === '' && /수량 말이 없는데 2박스/.test(D('귤 3개 주세요', 2)), '「개」가 읽은 수량과 다르면 도와주지 않음 = 종전 판정 그대로 · 새로 걸리는 글 없음');
    ok(/5박스\(5박스 이상\)/.test(D('귤 5개', 5)) && /7박스\(5박스 이상\)/.test(D('일곱 개', 7)), '5박스 이상 = 「5개」라고 써도 종전대로 의심');
    console.log('② 종전 판정 그대로');
    ok(W(RAW).join() === '1' && /글에는 1박스인데 11박스/.test(D(RAW, 11)) && D(RAW, 1) === '', '12/17 실사고 글 「한박스」 = 11 은 계속 의심 · 1 은 통과');
    ok(D('2박스', 2) === '' && D('두 박스', 2) === '' && D('3박스요', 3) === '' && D('세박스 부탁', 3) === '' && D('귤 2 BOX', 2) === '' && D('3 상자', 3) === '' && D('선물세트 하나', 1) === '', '정상 글(2박스·두 박스·3박스요·세박스·2 BOX·3 상자) = 통과');
    ok(W('노지 5키로 3박스 / 5키로 2박스 총 5박스').join() === '2,3,5' && W('두 박스').join() === '2' && W('열 박스').join() === '10' && W('2box').join() === '2' && W('노지귤 5키로 세 박스 그리고 레몬 한 박스').join() === '1,3', '수량 말 읽기(숫자·한글·box) 종전과 같음');
    ok(W('귤 두박스, 레몬 세박스').join() === '2,3' && W('(3박스)').join() === '3' && W('총3박스').join() === '3' && W('오후 네 박스').join() === '4', '쉼표·괄호·글자 뒤 수량 말 = 그대로 읽음');
    ok(/수량 말이 없는데 2박스/.test(D('주소만', 2)) && D('주소만', 1) === '' && /20박스\(5박스 이상\)/.test(D('20박스 보내주세요', 20)) && D('4박스', 4) === '' && /글에는 1·2박스인데 9박스/.test(D('두박스씩 8주문 이요 저는 한박스', 9)), '세 갈래(글과 다름 · 5박스 이상 · 수량 말 없이 2 이상) 그대로');
    const g2 = OM.qtyGuard({ kind: 'cash', src: 'edit', cells: ['', '', '', '', '', '11'], sure: true, check_why: [] }, RAW), g3 = OM.qtyGuard({ kind: 'cash', src: 'rule', cells: ['', '', '', '', '', '11'], sure: true, check_why: [] }, RAW);
    ok(g2.sure === true && g3.sure === true, '손 입력(edit)·엑셀(rule) 줄 = 대상 아님');

    console.log('③ 두 단추 뒤 표식 유지(pglite · 가짜 AI)');
    const db = new PGlite();
    await db.query(`CREATE TABLE pricing (id SERIAL PRIMARY KEY, partner TEXT, start_date DATE, end_date DATE, items JSONB)`);
    await db.query(`INSERT INTO pricing (partner, start_date, end_date, items) VALUES ('대성(시온)', '2026-01-01', '2026-12-31', $1)`, [JSON.stringify(CAT.map(n => ({ name: n, price: 1 })))]);
    await db.query(`CREATE TABLE pending_orders (id SERIAL PRIMARY KEY, content TEXT, payload JSONB, created_by TEXT, created_by_id INTEGER, status TEXT, mine_hidden BOOLEAN DEFAULT false,
        result JSONB, processed_at TIMESTAMPTZ, is_deleted BOOLEAN NOT NULL DEFAULT false, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
    await db.query(`CREATE TABLE sms_threads (id SERIAL PRIMARY KEY, phone_digits TEXT UNIQUE NOT NULL)`);
    for (const q of require(path.join(ROOT, 'sms', 'preorders.js')).DDL) await db.query(q);
    const pool = mkPool(db), today = '2026-12-16'; let aiOut = null;
    const app = express(); app.use(express.json());
    const auth = (req, res, next) => { req.user = { id: 991461, name: '검증', position: '', role: 'staff' }; next(); };
    const api = OM.mount(app, { pool, authMiddleware: auth, writeAudit: async () => {}, adminActor: req => ({ id: req.user.id }), handleErr: (res, e) => res.status(e.status || 500).json({ error: e.message }),
        cfgGet: async k => (k === 'order_memo' ? { ai: { direct: true } } : null), deskAlive: async () => false, kstToday: () => today, noTimers: true,
        anthropic: { messages: { create: async () => ({ stop_reason: 'end_turn', usage: { input_tokens: 1, output_tokens: 1 }, content: [{ type: 'text', text: JSON.stringify(aiOut) }] }) } },
        shipCal: async () => ({ realToday: today, shipDays: ['2026-12-16', '2026-12-17'], suggested: '2026-12-17' }) });
    const srv = await new Promise(r => { const s = http.createServer(app).listen(PORT, () => r(s)); });
    const call = async (method, url, body) => { const r = await fetch('http://127.0.0.1:' + PORT + url, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }); return { s: r.status, j: await r.json() }; };
    try {
        await api.ensure();
        const hasQ = r => (r && Array.isArray(r.check_why) ? r.check_why : []).some(w => /^수량 확인:/.test(String(w)));
        const dbRow = async id => (await db.query(`SELECT sure, check_why, src, cells FROM order_memo_rows WHERE id = $1`, [id])).rows[0];
        aiOut = { lines: [], cash: [cashAi('홍길동', '010-1111-2222', '경기도 오산시 양산로398번길 58-5, 106동 1101호', 1), cashAi('김받음', '010-3333-4444', '경기도 포천시 가산면 가산로348번길 6', 11)], unsure: [], sms_draft: '' };
        const pv = await call('POST', '/api/order-memo/preview', { raw: RAW, tags: [] });
        const sv = await call('POST', '/api/order-memo', { raw: RAW, tags: [], source: 'manual', rows: (pv.j.rows || []).map(r => ({ kind: 'cash', cells: r.cells, ship_date: r.ship_date, src: r.src })) });
        const S = sv.j.rows || [];
        ok(sv.s === 200 && S.length === 2 && S[0].sure === true && S[1].sure === false && hasQ(S[1]), '실사고 글 저장 = 11박스 줄 「수량 확인」(종전)', S.map(r => [r.sure, r.check_why]));
        const p1 = await call('PUT', '/api/order-memo/rows/' + S[1].id, { cells: S[1].cells, ship_date: null, to_indiv: true });
        const d1 = await dbRow(S[1].id);
        ok(p1.s === 200 && p1.j.row && p1.j.row.sure === false && hasQ(p1.j.row) && d1.src === 'ai' && String(d1.cells[5]) === '11', '[되돌리기](to_indiv) 뒤 = 표식 그대로 · src ai 그대로', { s: p1.s, row: p1.j.row && [p1.j.row.sure, p1.j.row.check_why], src: d1 && d1.src, err: p1.j.error });
        const p2 = await call('PUT', '/api/order-memo/rows/' + S[1].id, { cells: (p1.j.row || S[1]).cells, ship_date: null, to_cash: true });
        const d2 = await dbRow(S[1].id);
        ok(p2.s === 200 && p2.j.row && p2.j.row.sure === false && hasQ(p2.j.row) && d2.src === 'ai' && /[!！]/.test(String(d2.cells[0])), '[현금으로 변경하기](to_cash) 뒤 = 표식 그대로 · src ai 그대로', { s: p2.s, row: p2.j.row && [p2.j.row.sure, p2.j.row.check_why], src: d2 && d2.src, err: p2.j.error });
        ok(d2.check_why.filter(w => /^수량 확인:/.test(String(w))).length === 1, '두 단추를 거쳐도 사유는 한 줄');
        const fs1 = await call('GET', '/api/order-memo/for-ship?date=2026-12-17');
        ok((fs1.j.held || []).map(h => h.id).includes(S[1].id) && ((fs1.j.cash_aoa || []).length || 1) - 1 === 1, '최종발주 자료 = 그 줄은 계속 보류 · 현금 행 1');
        const p3 = await call('PUT', '/api/order-memo/rows/' + S[1].id, { cells: p2.j.row.cells, ship_date: null });
        const d3 = await dbRow(S[1].id);
        ok(p3.s === 200 && p3.j.row.sure === true && !hasQ(p3.j.row) && d3.src === 'edit', '줄을 열어 [저장] = 풀림(src edit)', p3.j);
        const fs2 = await call('GET', '/api/order-memo/for-ship?date=2026-12-17');
        ok(((fs2.j.cash_aoa || []).length || 1) - 1 === 2 && !(fs2.j.held || []).length, '최종발주 자료 = 현금 행 2 · 보류 0');
        // 단추와 같은 요청에서 수량이 바뀌면 = 사람이 수량을 고친 것 → 종전대로 풀림
        aiOut = { lines: [], cash: [cashAi('셋받음', '010-2222-3333', '서울특별시 강남구 테헤란로 2', 6)], unsure: [], sms_draft: '' };
        const RAW3 = '셋받음 010-2222-3333 서울 강남구 테헤란로 2 타이벡 5키로 한박스';
        const pv3 = await call('POST', '/api/order-memo/preview', { raw: RAW3, tags: [] });
        const sv3 = await call('POST', '/api/order-memo', { raw: RAW3, tags: [], source: 'manual', rows: pv3.j.rows.map(r => ({ kind: 'cash', cells: r.cells, ship_date: r.ship_date, src: r.src })) });
        const c3 = sv3.j.rows[0].cells.slice(); c3[5] = '1';
        const p4 = await call('PUT', '/api/order-memo/rows/' + sv3.j.rows[0].id, { cells: c3, ship_date: null, to_cash: true });
        ok(hasQ(sv3.j.rows[0]) && p4.s === 200 && !hasQ(p4.j.row) && (await dbRow(sv3.j.rows[0].id)).src === 'edit', '단추와 함께 수량을 고친 요청 = 풀림(종전)', p4.j);
        // 표식 없는 ai 줄에 단추 = 종전대로 src edit
        const p5 = await call('PUT', '/api/order-memo/rows/' + S[0].id, { cells: S[0].cells, ship_date: null, to_cash: true });
        ok(p5.s === 200 && !hasQ(p5.j.row) && (await dbRow(S[0].id)).src === 'edit', '표식 없는 줄의 단추 = 종전 그대로(src edit)', p5.j);
        // 「2개」 글 = 미리보기에서 안 걸림
        aiOut = { lines: [], cash: [cashAi('넷받음', '010-4444-5555', '서울특별시 강남구 테헤란로 3', 2)], unsure: [], sms_draft: '' };
        const pv5 = await call('POST', '/api/order-memo/preview', { raw: '넷받음 010-4444-5555 서울 강남구 테헤란로 3 타이벡 5키로 2개 보내주세요', tags: [] });
        ok(pv5.j.rows.length === 1 && pv5.j.rows[0].sure === true && !hasQ(pv5.j.rows[0]), '글 「2개」 + 2박스 = 미리보기 ✅(헛 보류 없음)', pv5.j.rows[0]);
    } finally { srv.close(); }

    console.log(`\n결과 ${pass}/${pass + failN}`);
    process.exit(failN ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
