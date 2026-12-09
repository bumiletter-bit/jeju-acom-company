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
    } finally {
        srv.close(); await db.close();
    }
    console.log(`결과 ${pass}/${pass + failN}${failN ? ' · 실패 ' + failN : ''}`);
    process.exit(failN ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
