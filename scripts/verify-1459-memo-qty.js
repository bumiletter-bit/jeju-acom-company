// #1459 검증 — 발주 메모함 자동 읽기 현금 줄 수량 다시 보기 · 실DB·실AI·네트워크 0(verify-850-server 와 같은 틀 = 메모리 안 Postgres pglite · 가짜 AI)
//   실행: PGLITE_DIR=<@electric-sql/pglite 가 깔린 폴더> node scripts/verify-1459-memo-qty.js   (포트 PORT1459 · 기본 3463)
//   ① 순수 함수(글의 수량 말 · 의심 판정) ② 12/17 실사고 글 = 미리보기에서 「확인」 ③ 그대로 저장 = 「확인」 줄 · for-ship held(발주에 안 들어감)
//   ④ 사람이 줄을 열어 저장(PUT) = 풀림 · for-ship 현금 행 ⑤ 맞게 읽힌 줄·손으로 넣은 줄·엑셀 붙여넣기 = 종전 그대로 ⑥ 서비스 켬끔(딸린 재계산)으로는 안 풀림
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
const PORT = Number(process.env.PORT1459) || 3463;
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
    console.log('① 순수 함수');
    const W = OM.qtyWords, D = OM.qtyDoubt;
    ok(W(RAW).join() === '1', '실사고 글의 수량 말 = 1(동호수 1101·무게 5키로·전화번호는 수량 아님)', W(RAW));
    ok(/글에는 1박스인데 11박스/.test(D(RAW, 11)) && D(RAW, 1) === '', '「한박스」 글 = 11 은 의심 · 1 은 통과');
    ok(W('노지 5키로 3박스 / 5키로 2박스 총 5박스').join() === '2,3,5' && D('3박스 / 2박스', 3) === '' && D('3박스 / 2박스', 2) === '', '여러 분 글 = 적힌 수량이면 통과');
    ok(W('두 박스').join() === '2' && W('세박스 부탁').join() === '3' && W('3 상자').join() === '3' && W('2box').join() === '2' && W('열 박스').join() === '10', '한글 수량 말·상자·box');
    ok(W('5kg 로얄 S사이즈 010-1234-5678 101동 1101호').length === 0, '무게·사이즈·번호·동호수만 = 수량 말 없음');
    ok(D('주소만', 1) === '' && /수량 말이 없는데 2박스/.test(D('주소만', 2)), '수량 말 없는 글 = 1 은 통과 · 2 이상은 의심');
    ok(/20박스\(5박스 이상\)/.test(D('20박스 보내주세요', 20)) && /5박스\(5박스 이상\)/.test(D('5박스', 5)) && D('4박스', 4) === '', '5박스 이상 = 글과 같아도 의심 · 4박스는 통과');
    ok(D(RAW, '') === '' && D(RAW, 0) === '' && D(RAW, 'x') === '', '수량 빈칸·0·글자 = 이 검사 대상 아님(빈칸은 종전 「수량」 확인)');
    const g1 = OM.qtyGuard({ kind: 'cash', src: 'ai', cells: ['', '', '', '', '', '11'], sure: true, check_why: [] }, RAW);
    const g2 = OM.qtyGuard({ kind: 'cash', src: 'edit', cells: ['', '', '', '', '', '11'], sure: true, check_why: [] }, RAW);
    const g3 = OM.qtyGuard({ kind: 'cash', src: 'rule', cells: ['', '', '', '', '', '11'], sure: true, check_why: [] }, RAW);
    ok(g1.sure === false && g1.check_why.length === 1 && g2.sure === true && g3.sure === true, '붙이기 = 자동 읽기(ai) 줄만 · 손으로 넣은 줄(edit)·엑셀 붙여넣기(rule) 는 그대로');
    ok(OM.qtyGuard(OM.qtyGuard(g1, RAW), RAW).check_why.length === 1, '두 번 붙여도 사유 한 줄');
    const k1 = OM.qtyKeep({ src: 'ai', cells: ['', '', '', '', '', '11'], check_why: g1.check_why }, { cells: ['', '', '', '', '', '11'], sure: true, check_why: [] });
    const k2 = OM.qtyKeep({ src: 'ai', cells: ['', '', '', '', '', '11'], check_why: g1.check_why }, { cells: ['', '', '', '', '', '1'], sure: true, check_why: [] });
    ok(k1.sure === false && k1.check_why.length === 1 && k2.sure === true && OM.qtyKeep({ src: 'ai', cells: [], check_why: [] }, null) === null, '딸린 재계산 = 수량이 같으면 경고 유지 · null 은 그대로');

    console.log('② API(pglite · 가짜 AI)');
    const db = new PGlite();
    await db.query(`CREATE TABLE pricing (id SERIAL PRIMARY KEY, partner TEXT, start_date DATE, end_date DATE, items JSONB)`);
    await db.query(`INSERT INTO pricing (partner, start_date, end_date, items) VALUES ('대성(시온)', '2026-01-01', '2026-12-31', $1)`, [JSON.stringify(CAT.map(n => ({ name: n, price: 1 })))]);
    await db.query(`CREATE TABLE pending_orders (id SERIAL PRIMARY KEY, content TEXT, payload JSONB, created_by TEXT, created_by_id INTEGER, status TEXT, mine_hidden BOOLEAN DEFAULT false,
        result JSONB, processed_at TIMESTAMPTZ, is_deleted BOOLEAN NOT NULL DEFAULT false, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
    await db.query(`CREATE TABLE sms_threads (id SERIAL PRIMARY KEY, phone_digits TEXT UNIQUE NOT NULL)`);
    for (const q of require(path.join(ROOT, 'sms', 'preorders.js')).DDL) await db.query(q);
    const pool = mkPool(db), today = '2026-12-16'; let aiOut = null;
    const app = express(); app.use(express.json());
    const auth = (req, res, next) => { req.user = { id: 991459, name: '검증', position: '', role: 'staff' }; next(); };
    const api = OM.mount(app, { pool, authMiddleware: auth, writeAudit: async () => {}, adminActor: req => ({ id: req.user.id }), handleErr: (res, e) => res.status(e.status || 500).json({ error: e.message }),
        cfgGet: async k => (k === 'order_memo' ? { ai: { direct: true } } : null), deskAlive: async () => false, kstToday: () => today, noTimers: true,
        anthropic: { messages: { create: async () => ({ stop_reason: 'end_turn', usage: { input_tokens: 1, output_tokens: 1 }, content: [{ type: 'text', text: JSON.stringify(aiOut) }] }) } },
        shipCal: async () => ({ realToday: today, shipDays: ['2026-12-16', '2026-12-17'], suggested: '2026-12-17' }) });
    const srv = await new Promise(r => { const s = http.createServer(app).listen(PORT, () => r(s)); });
    const call = async (method, url, body) => { const r = await fetch('http://127.0.0.1:' + PORT + url, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }); return { s: r.status, j: await r.json() }; };
    try {
        await api.ensure();
        // 실사고 = 같은 글 두 분 · 첫 분 1 · 둘째 분 11
        aiOut = { lines: [], cash: [cashAi('홍길동', '010-1111-2222', '경기도 오산시 양산로398번길 58-5, 106동 1101호', 1), cashAi('김받음', '010-3333-4444', '경기도 포천시 가산면 가산로348번길 6', 11)], unsure: [], sms_draft: '' };
        const pv = await call('POST', '/api/order-memo/preview', { raw: RAW, tags: [] });
        const R = pv.j.rows || [];
        ok(pv.s === 200 && R.length === 2 && R[0].sure === true && R[0].cells[5] === '1', '미리보기 = 1박스로 읽힌 줄은 종전대로 ✅', R[0]);
        ok(R[1] && R[1].sure === false && R[1].cells[5] === '11' && R[1].check_why.some(w => /^수량 확인: 글에는 1박스인데 11박스/.test(w)), '미리보기 = 11박스 줄에 「수량 확인」', R[1]);
        const sv = await call('POST', '/api/order-memo', { raw: RAW, tags: [], source: 'manual', rows: R.map(r => ({ kind: 'cash', cells: r.cells, ship_date: r.ship_date, src: r.src })) });
        const S = sv.j.rows || [];
        ok(sv.s === 200 && S.length === 2 && S[0].sure === true && S[1].sure === false, '그대로 저장 = 11박스 줄은 「확인」 줄로 저장', S.map(r => [r.sure, r.check_why]));
        const fs1 = await call('GET', '/api/order-memo/for-ship?date=2026-12-17');
        const held1 = (fs1.j.held || []).map(h => h.id), cashN1 = ((fs1.j.cash_aoa || []).length || 1) - 1;
        ok(fs1.s === 200 && held1.includes(S[1].id) && cashN1 === 1, '최종발주 자료 = 11박스 줄은 보류(held) · 현금 행은 1박스 줄 하나', { held1, cashN1 });
        // 서비스 켬끔 같은 딸린 재계산으로는 안 풀림(현금 손님 줄은 서비스 막힘 → 건너뜀 · 값 그대로인지)
        const db1 = (await db.query(`SELECT sure, check_why, src FROM order_memo_rows WHERE id = $1`, [S[1].id])).rows[0];
        ok(db1.sure === false && db1.src === 'ai', 'DB = sure false · src ai', db1);
        // 사람이 줄을 열어 수량을 1로 고쳐 저장
        const c2 = S[1].cells.slice(); c2[5] = '1';
        const put = await call('PUT', '/api/order-memo/rows/' + S[1].id, { cells: c2, ship_date: null });
        ok(put.s === 200 && put.j.row && put.j.row.sure === true && put.j.row.cells[5] === '1' && !(put.j.row.check_why || []).length, '사람이 수량을 고쳐 [저장] = 풀림', put.j);
        const fs2 = await call('GET', '/api/order-memo/for-ship?date=2026-12-17');
        ok(((fs2.j.cash_aoa || []).length || 1) - 1 === 2 && !(fs2.j.held || []).length, '최종발주 자료 = 현금 행 2 · 보류 0');
        // 큰 수량이 맞는 경우 = 그대로 [저장]만 눌러도 풀림
        aiOut = { lines: [], cash: [cashAi('회사받음', '010-5555-6666', '경기도 하남시 조정대로 150, 518호', 20)], unsure: [], sms_draft: '' };
        const RAW2 = '회사받음 010-5555-6666 경기도 하남시 조정대로 150 518호 타이벡 5키로 20박스';
        const pv2 = await call('POST', '/api/order-memo/preview', { raw: RAW2, tags: [] });
        ok(pv2.j.rows.length === 1 && pv2.j.rows[0].sure === false && /20박스\(5박스 이상\)/.test(pv2.j.rows[0].check_why.join()), '20박스(글과 같음) = 5박스 이상이라 「수량 확인」');
        const sv2 = await call('POST', '/api/order-memo', { raw: RAW2, tags: [], source: 'manual', rows: pv2.j.rows.map(r => ({ kind: 'cash', cells: r.cells, ship_date: r.ship_date, src: r.src })) });
        const put2 = await call('PUT', '/api/order-memo/rows/' + sv2.j.rows[0].id, { cells: sv2.j.rows[0].cells, ship_date: null });
        ok(sv2.j.rows[0].sure === false && put2.s === 200 && put2.j.row.sure === true && put2.j.row.cells[5] === '20', '맞는 큰 수량 = 줄을 열어 그대로 [저장] 하면 풀림(수량 20 그대로)', put2.j);
        // 손으로 넣은 줄(src edit)·엑셀 붙여넣기(rule) = 큰 수량이어도 종전 그대로
        const cells = ['홍길동(제주아꼼이네)!', '010-1111-2222', '', '김받음', CAT[0], '12', '010-3333-4444', '', '경기도 포천시 가산면 가산로348번길 6', '', '010-1111-2222', '', ''];
        const sv3 = await call('POST', '/api/order-memo', { raw: '(줄만 저장)', tags: [], source: 'manual', rows: [{ kind: 'cash', cells, ship_date: null, src: 'edit' }, { kind: 'cash', cells, ship_date: null, src: 'rule' }] });
        ok(sv3.s === 200 && sv3.j.rows.every(r => r.sure === true), '손으로 넣은 줄·엑셀 붙여넣기 12박스 = 종전대로 ✅(대상 아님)', sv3.j.rows && sv3.j.rows.map(r => [r.sure, r.check_why]));
        // 맞게 읽힌 2박스
        aiOut = { lines: [], cash: [cashAi('둘받음', '010-7777-8888', '서울특별시 강남구 테헤란로 1', 2)], unsure: [], sms_draft: '' };
        const pv4 = await call('POST', '/api/order-memo/preview', { raw: '둘받음 010-7777-8888 서울 강남구 테헤란로 1 타이벡4kg로얄 2박스', tags: [] });
        ok(pv4.j.rows.length === 1 && pv4.j.rows[0].sure === true, '글 「2박스」 = 2박스로 읽힘 → 종전대로 ✅', pv4.j.rows[0]);
    } finally { srv.close(); }
    console.log(`\n결과 ${pass}/${pass + failN}`);
    process.exit(failN ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
