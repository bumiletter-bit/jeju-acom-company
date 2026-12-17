// #1403 검증 — 통장 거래 받기(clobe-intake.js kind bank_transactions) · 계산서 ↔ 통장 손 짝(tax-invoices.js /:id/bank-candidates · /:id/match) · /all 확인 표시
//   DB = 이 PC 메모리 안 Postgres(pglite) · 자료 = 전부 가짜(거래처·적요·금액·거래 id 지어냄) · 실DB·실클로브 0
//   실행: PGLITE_DIR=<@electric-sql/pglite 가 깔린 폴더> node scripts/verify-1403-banklink.js   (포트 = PORT1403 또는 3462)
'use strict';
const path = require('path'), http = require('http'), crypto = require('crypto');
const ROOT = path.join(__dirname, '..');
let pass = 0, failN = 0;
const ok = (c, name, extra) => { if (c) { pass++; console.log('  ✅', name); } else { failN++; console.log('  ❌', name, extra !== undefined ? JSON.stringify(extra).slice(0, 700) : ''); } };
const PGL = process.env.PGLITE_DIR;
if (!PGL) { console.log('PGLITE_DIR 가 없어요 — npm i @electric-sql/pglite 한 폴더를 주세요'); process.exit(2); }
const { PGlite } = require(path.join(PGL, 'node_modules', '@electric-sql', 'pglite'));
const express = require(path.join(ROOT, 'node_modules', 'express'));
const TI = require(path.join(ROOT, 'tax-invoices.js'));
const SEMI = require(path.join(ROOT, 'agents', '세미.js'));
const PORT = Number(process.env.PORT1403) || 3462;
const TOKEN = 'verify1403-token-0123456789abcdef0123456789';

function mkPool(db) {
    const conv = (v) => (v && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Date) && !(v instanceof Uint8Array)) ? JSON.stringify(v) : v;   // 배열은 그대로(실서버 pg 와 같게 = ANY($1::int[]))
    const pool = { async query(sql, p = []) { const r = await db.query(sql, p.map(conv)); return { rows: r.rows, rowCount: r.affectedRows != null ? r.affectedRows : r.rows.length }; } };
    pool.connect = async () => ({ query: pool.query, release() { } });
    return pool;
}

(async () => {
    const db = new PGlite();
    await db.exec(`CREATE TABLE agent_office_config (key TEXT PRIMARY KEY, value JSONB, updated_at TIMESTAMP DEFAULT NOW());
        CREATE TABLE settlements (id SERIAL PRIMARY KEY, date DATE, partner VARCHAR(50), amount NUMERIC DEFAULT 0, items JSONB DEFAULT '[]');
        CREATE TABLE pricing (id SERIAL PRIMARY KEY, partner VARCHAR(50), start_date DATE, end_date DATE, items JSONB);
        CREATE TABLE product_mappings (partner TEXT, sales_name TEXT, pricing_name TEXT);
        CREATE TABLE cj_carryover (id SERIAL PRIMARY KEY, month VARCHAR(7) UNIQUE, amount INTEGER DEFAULT 0);
        CREATE TABLE audit_logs (id SERIAL PRIMARY KEY, action TEXT, target_type TEXT, target_id INTEGER, changes JSONB, source TEXT, actor_id INTEGER, actor_name TEXT);
        CREATE TABLE card_transactions (id SERIAL PRIMARY KEY, transaction_date DATE, merchant_name TEXT, amount NUMERIC, category TEXT, memo TEXT, card_name TEXT, created_by INTEGER, expense_report_id INTEGER, is_processed BOOLEAN DEFAULT false);
        CREATE TABLE expense_reports (id SERIAL PRIMARY KEY, title VARCHAR(200), applicant_id INTEGER, total_amount INTEGER DEFAULT 0, purpose TEXT, items JSONB DEFAULT '[]', status VARCHAR(20) DEFAULT 'pending', manager_id INTEGER, ceo_id INTEGER, use_date DATE, created_at TIMESTAMP DEFAULT NOW());`);
    const pool = mkPool(db);
    await TI.ensureTable(pool); await TI.ensureTable(pool);
    await db.query(`INSERT INTO agent_office_config (key, value) VALUES ('clobe_desk', $1)`, [JSON.stringify({ enabled: true, token_sha256: crypto.createHash('sha256').update(TOKEN).digest('hex') })]);
    console.log('① 표');
    const colsOf = async (t) => (await db.query(`SELECT column_name FROM information_schema.columns WHERE table_name = $1`, [t])).rows.map(r => r.column_name);
    const bc = await colsOf('bank_transactions'), lc = await colsOf('tax_invoice_bank_links');
    ok(bc.includes('clobe_tx_id') && bc.includes('account_last4') && !bc.some(c => /balance|account_number|account_name/.test(c)), '통장 표 = 끝 4자리만 · 잔액·계좌번호·별칭 칸 없음(두 번 만들어도 오류 0)', bc);
    ok(['invoice_id', 'bank_tx_id', 'reason', 'memo', 'deleted_at', 'deleted_by'].every(c => lc.includes(c)), '손 짝 표 칸', lc);

    const audits = [];
    const app = express(); app.use(express.json({ limit: '5mb' }));
    let role = 'admin';
    const auth = (req, res, next) => { req.user = { id: 1, name: '대표', username: 'owner', role }; next(); };
    const adminOnly = (req, res, next) => role === 'admin' ? next() : res.status(403).json({ error: '관리자만' });
    const adminOrAccountant = (req, res, next) => (role === 'admin' || role === 'accountant') ? next() : res.status(403).json({ error: 'x' });
    const writeAudit = async (a) => { audits.push(a); };
    TI.mount(app, { pool, authMiddleware: auth, adminOnly, writeAudit, matchItemToPricing: () => undefined, fetchSettlements: SEMI._fetchSettlements, skipInit: true });
    require(path.join(ROOT, 'clobe-intake.js'))(app, { pool, authMiddleware: auth, adminOrAccountant, writeAudit, cfgGet: async (k) => { const r = await pool.query(`SELECT value FROM agent_office_config WHERE key = $1`, [k]); return r.rows.length ? r.rows[0].value : null; } });
    const srv = http.createServer(app); await new Promise(r => srv.listen(PORT, r));
    const BASE = `http://localhost:${PORT}`;
    const call = async (method, url, body, tok) => { const r = await fetch(BASE + url, { method, headers: Object.assign({ 'Content-Type': 'application/json' }, tok ? { 'X-Desk-Token': tok } : {}), body: body ? JSON.stringify(body) : undefined }); let j = null; try { j = await r.json(); } catch (_) { } return { s: r.status, j }; };
    const ingest = (items, dry) => call('POST', '/api/clobe/ingest', { kind: 'bank_transactions', dry: !!dry, items }, TOKEN);
    try {
        console.log('② 통장 받기');
        const tx = (o) => Object.assign({ transactionId: 900001, accountId: 77, transactionAt: '2026-12-05T10:11:12', transactionName: '', transactionType: '인터넷', transactionDescription: '가짜택배', inAmount: 0, outAmount: 33000,
            afterBalance: 1234567, accountName: '가짜별칭', bankName: '가짜', accountNumber: '111-222-333344', category: '기타' }, o);
        const items = [
            tx({}),                                                                                                   // 출금 33,000 · 가짜택배(이름 맞음 · 금액 맞음)
            tx({ transactionId: 900002, transactionAt: '2026-12-01T09:00:00', transactionDescription: '전혀다른곳', outAmount: 33000 }),  // 금액 맞음 · 이름 X
            tx({ transactionId: 900003, transactionAt: '2026-12-02T09:00:00', transactionDescription: '가짜택배', outAmount: 12000 }),   // 이름만
            tx({ transactionId: 900004, transactionAt: '2026-12-03T09:00:00', transactionDescription: '가짜택배', inAmount: 33000, outAmount: 0 }),   // 입금 = 매입 후보 아님
            tx({ transactionId: 900005, transactionAt: '2027-03-30T09:00:00', transactionDescription: '가짜택배', outAmount: 33000 }),   // 기간 밖(+70일 넘음)
            tx({ transactionId: 900006, transactionAt: '2026-12-20T09:00:00', transactionDescription: '가짜매출처', inAmount: 55000, outAmount: 0 }),
            { transactionId: 900007, transactionAt: '2026-12-05T10:00:00', inAmount: 100, outAmount: 100 },                // 잘못 = 둘 다
            { transactionAt: '2026-12-05T10:00:00', inAmount: 0, outAmount: 100 },                                          // 잘못 = id 없음
        ];
        let r = await ingest(items, true);
        const cnt = async () => Number((await db.query(`SELECT count(*)::int n FROM bank_transactions`)).rows[0].n);
        ok(r.s === 200 && r.j.inserted === 6 && r.j.errors.length === 2 && await cnt() === 0, 'dry = 넣을 6 · 오류 2 · 쓰기 0', r.j);
        r = await ingest(items);
        ok(r.j.inserted === 6 && r.j.errors.map(e => e.i).join() === '6,7' && await cnt() === 6, '넣기 = 6 · 잘못 2줄은 errors', r.j);
        const row1 = (await db.query(`SELECT * FROM bank_transactions WHERE clobe_tx_id = 900001`)).rows[0];
        ok(row1.account_last4 === '3344' && row1.direction === 'out' && Number(row1.amount) === 33000 && row1.description === '가짜택배' && !JSON.stringify(row1).includes('111-222') && !JSON.stringify(row1).includes('가짜별칭') && !JSON.stringify(row1).includes('1234567'),
            '계좌 = 끝 4자리만 · 잔액·별칭 안 담김 · 방향·금액', row1);
        r = await ingest(items);
        ok(r.j.inserted === 0 && r.j.updated === 0 && r.j.skipped === 6, '같은 묶음 다시 = 건너뜀 6', r.j);
        r = await ingest([tx({ transactionId: 900003, transactionAt: '2026-12-02T09:00:00', transactionDescription: '가짜택배 고침', outAmount: 12000, accountNumber: undefined, accountLast4: '3344' })]);
        ok(r.j.updated === 1 && (await db.query(`SELECT description FROM bank_transactions WHERE clobe_tx_id = 900003`)).rows[0].description === '가짜택배 고침', '같은 id 적요 바뀜 = 고침 1 · accountLast4 칸도 받음', r.j);
        ok((await call('POST', '/api/clobe/ingest', { kind: 'bank_transactions', items }, 'x'.repeat(40))).s === 401, '창구 문 토큰 틀림 = 401');
        ok(audits.some(a => a.action === 'clobe_bank_ingest'), 'audit = clobe_bank_ingest');
        const TX = Object.fromEntries((await db.query(`SELECT id, clobe_tx_id FROM bank_transactions`)).rows.map(x => [String(x.clobe_tx_id), x.id]));

        console.log('③ 후보');
        const inv = async (o) => (await db.query(`INSERT INTO tax_invoices (supplier, supplier_name, approval_no, issue_date, total_amount, supply_amount, vat_amount, dedup_key, direction, party_name, read_status)
            VALUES ($1, $2, $3, $4::date, $5, $5, 0, $6, $7, $8, 'read') RETURNING id`, [o.supplier || 'other', o.sname || null, o.ap, o.day, o.total, 'v1403:' + o.ap, o.dir || null, o.party || null])).rows[0].id;
        const I1 = await inv({ ap: '1403000000000000000000a1', day: '2026-12-04', total: 33000, party: '(주)가짜택배' });
        const I2 = await inv({ ap: '1403000000000000000000a2', day: '2026-12-04', total: 33000, party: '다른가게' });
        const I3 = await inv({ ap: '1403000000000000000000a3', day: '2026-12-15', total: 55000, party: '가짜매출처', dir: 'sales' });
        r = await call('GET', `/api/tax-invoices/${I1}/bank-candidates`);
        const ids = (r.j.candidates || []).map(c => c.tx_id);
        ok(r.s === 200 && ids.join() === [TX['900001'], TX['900002'], TX['900003']].join(), '매입 = 출금만 · 기간 −10~+70일 · 순서 금액 같음+이름 → 금액 같음 → 이름', r.j);
        const c1 = r.j.candidates[0];
        ok(c1.same === true && c1.name_hit === true && c1.day_diff === 1 && c1.account_last4 === '3344' && c1.memo === '가짜택배' && c1.used === false && r.j.match === null && r.j.window.from === '2026-11-24' && r.j.window.to === '2027-02-12'
            && r.j.invoice.direction === 'purchase' && r.j.invoice.total_amount === 33000, '후보 칸(same·name_hit·day_diff·끝4·used·window·invoice)', r.j);
        r = await call('GET', `/api/tax-invoices/${I3}/bank-candidates`);
        ok(r.j.candidates.map(c => c.tx_id).join() === String(TX['900006']), '매출 = 입금만(기간 밖 입금 900004 빠짐)', r.j.candidates);

        console.log('④ 손 짝 · 사유 · 되돌리기');
        const all = async (dir) => (await call('GET', `/api/tax-invoices/all?dir=${dir || 'purchase'}&from=2026-12-01&to=2026-12-31`)).j;
        const conf = (a, id) => (a.rows.find(x => x.id === id) || {}).confirm;
        ok(conf(await all(), I1) === null, '짝 전 = 확인 전');
        r = await call('POST', `/api/tax-invoices/${I1}/match`, { tx_ids: [TX['900001']] });
        ok(r.s === 200 && r.j.confirm.k === 'out' && r.j.confirm.by === 'manual' && r.j.confirm.on === '2026-12-05', '통장 짝 = 출금 확인(by manual · on 거래일)', r.j);
        let c = conf(await all(), I1);
        ok(c && c.k === 'out' && c.by === 'manual' && c.tx_n === 1 && c.on === '2026-12-05', '/all = 손 짝 표시', c);
        r = await call('GET', `/api/tax-invoices/${I2}/bank-candidates`);
        const u = r.j.candidates.find(x => x.tx_id === TX['900001']);
        ok(u && u.used === true && u.used_up === true, '다른 계산서에 다 쓰인 거래 = used·used_up(흐리게)', u);
        r = await call('GET', `/api/tax-invoices/${I1}/bank-candidates`);
        ok(r.j.match && r.j.match.tx_ids.join() === String(TX['900001']) && r.j.match.txs[0].amount === 33000 && r.j.match.by_name === '대표' && r.j.candidates.find(x => x.tx_id === TX['900001']).used === false, '자기 짝은 match 로 · 자기 후보엔 used 아님', r.j.match);
        r = await call('POST', `/api/tax-invoices/${I1}/match`, { reason: 'settle_fee', memo: '정산에서 빼고 받음' });
        c = conf(await all(), I1);
        ok(r.s === 200 && c.k === 'man' && c.reason === 'settle_fee' && c.memo === '정산에서 빼고 받음' && Number((await db.query(`SELECT count(*)::int n FROM tax_invoice_bank_links WHERE invoice_id = $1 AND deleted_at IS NULL`, [I1])).rows[0].n) === 1,
            '다시 맞춤 = 앞 짝 soft 취소 · 사유 확인(k man · settle_fee)', c);
        ok(Number((await db.query(`SELECT count(*)::int n FROM tax_invoice_bank_links WHERE invoice_id = $1`, [I1])).rows[0].n) === 2, '지운 줄은 남음(soft)');
        r = await call('POST', `/api/tax-invoices/${I3}/match`, { tx_ids: [TX['900006']] });
        ok(r.s === 200 && conf(await all('sales'), I3).k === 'in', '매출 + 입금 = 입금 확인', r.j);
        const bad = [
            [{}, 400], [{ tx_ids: [TX['900001']], reason: 'card' }, 400], [{ reason: 'etc' }, 400], [{ reason: 'xx' }, 400], [{ tx_ids: ['a'] }, 400],
            [{ tx_ids: [999999] }, 404], [{ tx_ids: [TX['900004']] }, 409]];
        const got = []; for (const [b, s] of bad) got.push((await call('POST', `/api/tax-invoices/${I2}/match`, b)).s === s);
        ok(got.every(Boolean) && (await call('POST', '/api/tax-invoices/99999/match', { reason: 'card' })).s === 404 && (await call('GET', '/api/tax-invoices/abc/bank-candidates')).s === 400, '잘못 = 400·404·409(방향 다른 거래)', got);
        ok(conf(await all(), I2) === null, '거절된 저장은 아무것도 안 남김');
        r = await call('DELETE', `/api/tax-invoices/${I1}/match`);
        ok(r.s === 200 && r.j.removed === 1 && conf(await all(), I1) === null, '되돌리기 = 확인 전으로', r.j);
        r = await call('DELETE', `/api/tax-invoices/${I1}/match`);
        ok(r.j.removed === 0, '두 번째 되돌리기 = 0');
        ok(audits.filter(a => a.action === 'tax_invoice_bank_match').length === 3 && audits.some(a => a.action === 'tax_invoice_bank_unmatch'), 'audit = 짝 3 · 되돌리기 1');
        role = 'staff';
        ok((await call('GET', `/api/tax-invoices/${I1}/bank-candidates`)).s === 403 && (await call('POST', `/api/tax-invoices/${I1}/match`, { reason: 'card' })).s === 403 && (await call('DELETE', `/api/tax-invoices/${I1}/match`)).s === 403, '관리자 아님 = 403');
        role = 'admin';

        console.log('⑤ 기존 확인 판정 그대로(손 짝 없을 때)');
        const S1 = await inv({ supplier: 'sion', sname: '가짜S', ap: '1403000000000000000000b1', day: '2026-12-03', total: 400000 });
        await db.query(`INSERT INTO tax_invoice_payments (supplier, paid_on, amount, memo) VALUES ('sion', '2026-12-08', 400000, '')`);
        c = conf(await all(), S1);
        ok(c && c.k === 'out' && c.by === 'pay', '시온 = 우리 입금 기록 짝(by pay) 그대로', c);
        await call('POST', `/api/tax-invoices/${S1}/match`, { reason: 'card' });
        c = conf(await all(), S1);
        ok(c.k === 'man' && c.reason === 'card', '손 짝이 맨 앞 순위');
        const list = (await call('GET', '/api/tax-invoices?from=2026-12-01&to=2026-12-31')).j;
        ok(list && Array.isArray(list.rows) && list.rows.some(x => x.id === S1), '발행현황 목록(3공급자) 정상');

        console.log('⑥ 점검 반영(C 금액 0 · D 통장 짝 메모 · A 손 짝 못 읽어도 목록)');
        r = await ingest([tx({ transactionId: 900010, inAmount: 0, outAmount: 0 })]);
        ok(r.j.skipped === 1 && r.j.errors.length === 0 && r.j.inserted === 0, '금액 둘 다 0 = 건너뜀(오류 아님)', r.j);
        await call('POST', `/api/tax-invoices/${I2}/match`, { tx_ids: [TX['900002']], memo: '통장 짝 메모' });
        r = await call('GET', `/api/tax-invoices/${I2}/bank-candidates`);
        ok(r.j.match && r.j.match.memo === '통장 짝 메모' && r.j.match.reason === null, '통장 짝 메모도 match.memo 로', r.j.match);
        await db.query(`ALTER TABLE tax_invoice_bank_links RENAME TO tibl_x1403`);
        const a2 = await call('GET', '/api/tax-invoices/all?dir=purchase&from=2026-12-01&to=2026-12-31');
        await db.query(`ALTER TABLE tibl_x1403 RENAME TO tax_invoice_bank_links`);
        ok(a2.s === 200 && Array.isArray(a2.j.rows) && (a2.j.rows.find(x => x.id === S1) || {}).confirm.by === 'pay', '손 짝 표를 못 읽어도 /all 200 · 짝 표시만 빠짐', a2.s);

        console.log('⑦ #1403-2 묶음 힌트 · 찾기(q) · 넓히기(wide) · 여러 계산서 한 번에');
        const invB = async (ap, day, total, biz, dir) => (await db.query(`INSERT INTO tax_invoices (supplier, approval_no, issue_date, total_amount, supply_amount, vat_amount, dedup_key, direction, party_name, party_bizno, read_status)
            VALUES ('other', $1, $2::date, $3, $3, 0, $4, $5, '가짜묶음상사', $6, 'read') RETURNING id`, [ap, day, total, 'v1403:' + ap, dir || 'purchase', biz])).rows[0].id;
        const G1 = await invB('1403000000000000000000c1', '2027-01-05', 10000, '999-88-77777');
        const G2 = await invB('1403000000000000000000c2', '2027-01-20', 20000, '9998877777');
        const G3 = await invB('1403000000000000000000c3', '2026-12-28', 5000, '999-88-77777');
        const G4 = await invB('1403000000000000000000c4', '2027-01-07', 7000, '111-22-33333');   // 다른 거래처 = 묶음 밖
        await ingest([
            tx({ transactionId: 900101, transactionAt: '2027-01-25T10:00:00', transactionDescription: '아무개', outAmount: 30000 }),    // 그 달 합(G1+G2)
            tx({ transactionId: 900102, transactionAt: '2027-01-26T10:00:00', transactionDescription: '아무개', outAmount: 35000 }),    // ±35일 전부 합(G1+G2+G3)
            tx({ transactionId: 900103, transactionAt: '2027-01-06T10:00:00', transactionDescription: '아무개', outAmount: 10100 }),    // 금액 차이 1%
            tx({ transactionId: 900104, transactionAt: '2027-01-06T11:00:00', transactionDescription: '가짜묶음상사 결제', outAmount: 99000 }),   // 이름만
            tx({ transactionId: 900105, transactionAt: '2027-04-20T10:00:00', transactionDescription: '먼거래', outAmount: 10000 }),     // +105일 = wide 때만
        ]);
        const TB = Object.fromEntries((await db.query(`SELECT id, clobe_tx_id FROM bank_transactions WHERE clobe_tx_id > 900100`)).rows.map(x => [String(x.clobe_tx_id), x.id]));
        r = await call('GET', `/api/tax-invoices/${G1}/bank-candidates`);
        const ord = r.j.candidates.map(c => c.tx_id);
        ok(ord.slice(0, 4).join() === [TB['900101'], TB['900102'], TB['900104'], TB['900103']].join(), '순서 = 묶음 힌트(그 달 → 전부) → 이름 → 금액 차이 작은 순', [ord, r.j.candidates.slice(0, 4)]);
        const gm = r.j.candidates[0].group, ga = r.j.candidates[1].group;
        ok(gm && gm.kind === 'month' && gm.sum === 30000 && gm.invoice_ids.slice().sort().join() === [G1, G2].sort().join() && gm.tx_id === TB['900101'] && gm.invoices.length === 2
            && ga && ga.kind === 'all' && ga.sum === 35000 && ga.invoice_ids.length === 3 && !ga.invoice_ids.includes(G4) && r.j.groups.length === 2, '묶음 = 같은 사업자번호(하이픈 무관)·확인 전·그 달 합 / ±35일 합 · 다른 거래처 빠짐', [gm, ga]);
        const c103 = r.j.candidates.find(c => c.tx_id === TB['900103']);
        ok(c103.diff === 100 && c103.diff_pct === 1 && r.j.candidates[0].diff === 20000 && !ord.includes(TB['900105']) && r.j.window.wide === false, 'diff(원 · 부호)·diff_pct · 기본 기간엔 +105일 거래 없음', c103);
        r = await call('GET', `/api/tax-invoices/${G1}/bank-candidates?wide=1`);
        ok(r.j.window.from === '2026-12-05' && r.j.window.to === '2027-05-05' && r.j.candidates.some(c => c.tx_id === TB['900105']), 'wide=1 = −31~+120일', r.j.window);
        r = await call('GET', `/api/tax-invoices/${G1}/bank-candidates?q=${encodeURIComponent('35,000')}`);
        const r2 = await call('GET', `/api/tax-invoices/${G1}/bank-candidates?q=${encodeURIComponent('묶음상사')}`);
        ok(r.j.candidates.map(c => c.tx_id).join() === String(TB['900102']) && r2.j.candidates.map(c => c.tx_id).join() === String(TB['900104']) && r.j.q === '35,000', 'q = 숫자면 금액 · 글이면 적요·상대 이름', [r.j.candidates, r2.j.candidates]);
        r = await call('POST', `/api/tax-invoices/${G1}/match`, { tx_ids: [TB['900101']], invoice_ids: [G2] });
        const aJ = await call('GET', '/api/tax-invoices/all?dir=purchase&from=2027-01-01&to=2027-01-31');
        const cf = (id) => (aJ.j.rows.find(x => x.id === id) || {}).confirm;
        ok(r.s === 200 && r.j.invoice_ids.slice().sort().join() === [G1, G2].sort().join() && r.j.confirms[G2].k === 'out' && cf(G1).by === 'manual' && cf(G2).by === 'manual' && cf(G4) === null, '여러 계산서 한 번에 = 둘 다 출금 확인 · confirms', [r.j, cf(G1), cf(G2)]);
        r = await call('GET', `/api/tax-invoices/${G3}/bank-candidates`);
        ok(!(r.j.groups || []).some(g => g.invoice_ids.includes(G1)), '확인된 계산서는 다른 계산서의 묶음 힌트에서 빠짐', r.j.groups);
        const S2 = await invB('1403000000000000000000c5', '2027-01-08', 4000, '999-88-77777', 'sales');
        ok((await call('POST', `/api/tax-invoices/${G3}/match`, { reason: 'card', invoice_ids: [S2] })).s === 409 && (await call('POST', `/api/tax-invoices/${G3}/match`, { reason: 'card', invoice_ids: [987654] })).s === 404
            && (await call('POST', `/api/tax-invoices/${G3}/match`, { reason: 'card', invoice_ids: 'x' })).s === 400 && (await call('GET', `/api/tax-invoices/${G3}/bank-candidates`)).j.match === null, '여러 건 잘못 = 409(매입·매출 섞임)·404·400 · 아무것도 안 남김');

        console.log('⑦-b #1456 확인 뒤 = 같은 통장 거래를 같이 쓰는 계산서(mates)');
        const mOf = async (id) => (await call('GET', `/api/tax-invoices/${id}/bank-candidates`)).j.match;
        let m1 = await mOf(G1), m2 = await mOf(G2);
        ok(m1 && m1.mates && m1.mates.length === 1 && m1.mates[0].id === G2 && m1.mates[0].total_amount === 20000 && m1.mates[0].issue_date === '2027-01-20' && m1.mates[0].party_name === '가짜묶음상사' && m1.mates_clean === true
            && m2.mates.map(x => x.id).join() === String(G1) && m2.mates_clean === true && m1.tx_ids.join() === String(TB['900101']), '묶음 같음 = mates 1건(자기 제외 · 날짜·금액·이름) · mates_clean true · 기존 칸 그대로', [m1, m2]);
        const mI2 = await mOf(I2);
        ok(mI2 && mI2.tx_ids.length === 1 && !('mates' in mI2) && !('mates_clean' in mI2), '단건 = mates 칸 없음(종전 꼴)', mI2);
        await call('POST', `/api/tax-invoices/${G4}/match`, { tx_ids: [TB['900101'], TB['900103']] });
        m1 = await mOf(G1); const m4 = await mOf(G4);
        ok(m1.mates.map(x => x.id).sort().join() === [G2, G4].sort().join() && m1.mates_clean === false && m4.mates.map(x => x.id).sort().join() === [G1, G2].sort().join() && m4.mates_clean === false, '얽힘(다른 거래에도 걸림) = mates 다 · mates_clean false', [m1, m4]);
        const nAud = audits.length;
        await call('DELETE', `/api/tax-invoices/${G4}/match`);
        const ua = audits.slice(nAud).find(a => a.action === 'tax_invoice_bank_unmatch');
        m1 = await mOf(G1);
        ok(ua && ua.changes.before && !('mates' in ua.changes.before) && m1.mates.map(x => x.id).join() === String(G2) && m1.mates_clean === true && (await mOf(G2)).tx_ids.join() === String(TB['900101']),
            '되돌리기 = 그 계산서 한 건만 풂(묶인 G1·G2 그대로) · audit before 는 종전 꼴(mates 없음)', [ua && ua.changes, m1]);

        console.log('⑧ #1404 현금영수증(매입만)');
        const cr = (o) => Object.assign({ id: 'abc123def@20270110', type: 'PURCHASE', usedDateTime: '2027-02-10T12:30:00', counterpartName: '가짜식당', counterpartRegNo: '5556667777', totalAmount: 22000, supplyAmount: 20000, vatAmount: 2000, tipAmount: 0, transactionType: '승인거래', businessType: '음식점업' }, o);
        const crs = [cr({}), cr({ id: 'abc123def@20270111', usedDateTime: '2027-02-11T09:00:00', totalAmount: 5500, supplyAmount: 5000, vatAmount: 500, transactionType: '취소거래' }),
            cr({ id: 'zz9', type: 'SALES' }), cr({ id: '' })];
        const cashIn = (items, dry) => call('POST', '/api/clobe/ingest', { kind: 'cash_receipts', dry: !!dry, items }, TOKEN);
        const tiN = async () => Number((await db.query(`SELECT count(*)::int n FROM tax_invoices`)).rows[0].n);
        const n0 = await tiN();
        r = await cashIn(crs, true);
        ok(r.j.inserted === 2 && r.j.skipped === 1 && r.j.errors.length === 1 && await tiN() === n0, 'dry = 넣을 2 · 매출 건너뜀 1 · id 없음 오류 1 · 쓰기 0', r.j);
        r = await cashIn(crs);
        const cRows = (await db.query(`SELECT * FROM tax_invoices WHERE kind = 'cash' ORDER BY id`)).rows;
        ok(r.j.inserted === 2 && cRows.length === 2 && cRows[0].supplier === 'other' && cRows[0].direction === 'purchase' && cRows[0].approval_no === 'cr:abc123def@20270110' && cRows[0].dedup_key === cRows[0].approval_no
            && cRows[0].party_bizno === '555-66-67777' && cRows[0].item_summary === '음식점업' && Number(cRows[1].total_amount) === -5500 && Number(cRows[1].supply_amount) === -5000, '넣기 = kind cash · other · purchase · cr: 번호 · 취소거래는 음수', cRows);
        r = await cashIn(crs);
        ok(r.j.inserted === 0 && r.j.updated === 0 && r.j.skipped === 3, '같은 묶음 다시 = 건너뜀', r.j);
        await db.query(`UPDATE tax_invoices SET status = 'confirmed', memo = '사람 메모' WHERE approval_no = 'cr:abc123def@20270110'`);
        r = await cashIn([cr({ totalAmount: 23000, supplyAmount: 21000 })]);
        const c0 = (await db.query(`SELECT status, memo, total_amount FROM tax_invoices WHERE approval_no = 'cr:abc123def@20270110'`)).rows[0];
        ok(r.j.updated === 1 && Number(c0.total_amount) === 23000 && c0.status === 'confirmed' && c0.memo === '사람 메모', '같은 id 금액 바뀜 = 고침 · 사람 status·memo 그대로', c0);
        const aC = (await call('GET', '/api/tax-invoices/all?dir=purchase&from=2027-02-01&to=2027-02-28')).j;
        const k0 = aC.rows.find(x => x.approval_no === 'cr:abc123def@20270110'), k1 = aC.rows.find(x => x.approval_no === 'cr:abc123def@20270111');
        ok(k0 && k0.kind === 'cash' && k0.confirm === null && k0.party_name === '가짜식당' && k1 && k1.confirm && k1.confirm.k === 'cancel' && aC.totals.unconfirmed === 1 && aC.totals.total === 23000 - 5500, '/all = 현금영수증 줄 · 취소거래 = cancel(확인 전에 안 셈) · 합계는 빼서', aC.totals);
        r = await call('POST', `/api/tax-invoices/${k0.id}/match`, { reason: 'etc', memo: '현금 결제' });
        ok(r.s === 200 && (await call('GET', '/api/tax-invoices/all?dir=purchase&from=2027-02-01&to=2027-02-28')).j.rows.find(x => x.id === k0.id).confirm.k === 'man', '현금영수증도 손 짝(사유) 됨');
        const L3 = (await call('GET', '/api/tax-invoices?from=2027-02-01&to=2027-02-28')).j;
        ok(L3 && Array.isArray(L3.rows) && !L3.rows.some(x => x.kind === 'cash') && !(await call('GET', '/api/tax-invoices/search?q=' + encodeURIComponent('가짜식당'))).j.rows.length, '3공급자 발행현황·검색엔 안 섞임');
        r = await call('POST', '/api/clobe/ingest', { kind: 'tax_invoices', items: [{ id: '20270210-41000000-cr000001', type: 'PURCHASE', reportingDate: '2027-02-10', supplierRegNumber: '5556667777', supplierCompanyName: '가짜식당', totalAmount: 22000 }] }, TOKEN);
        ok(r.s === 200 && (await db.query(`SELECT count(*)::int n FROM tax_invoices WHERE kind = 'cash'`)).rows[0].n === 2, '계산서 받기가 현금영수증 줄을 안 건드림');
    } finally {
        srv.close(); await db.close();
    }
    console.log(`결과 ${pass}/${pass + failN}${failN ? ' · 실패 ' + failN : ''}`);
    process.exit(failN ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
