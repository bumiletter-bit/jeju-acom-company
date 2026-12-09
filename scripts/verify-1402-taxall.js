// #1402 검증 — 계산서 매입현황·매출현황(tax-invoices.js /api/tax-invoices/all · clobe-intake.js 계산서 받기 · public/tax-all.js 화면) · 실DB·실클로브 0
//   DB = 이 PC 메모리 안 Postgres(pglite) · 자료 = 전부 가짜(거래처 이름·번호·금액 지어냄) · 화면 = public/ 를 그대로 띄우고 /api 는 이 스크립트의 가짜 서버(인증 건너뜀)
//   3공급자 무회귀 = 같은 DB 에 HEAD 판 tax-invoices.js(git show) 와 지금 판을 나란히 붙여 GET /api/tax-invoices·search 14개 응답 JSON 이 글자째 같은지
//   실행: PGLITE_DIR=<@electric-sql/pglite 가 깔린 폴더> node scripts/verify-1402-taxall.js   (포트 = PORT1402 또는 3461)
'use strict';
const path = require('path'), fs = require('fs'), os = require('os'), http = require('http'), crypto = require('crypto'), { execFileSync } = require('child_process');
const ROOT = path.join(__dirname, '..');
let pass = 0, failN = 0;
const ok = (c, name, extra) => { if (c) { pass++; console.log('  ✅', name); } else { failN++; console.log('  ❌', name, extra !== undefined ? JSON.stringify(extra).slice(0, 700) : ''); } };
const PGL = process.env.PGLITE_DIR;
if (!PGL) { console.log('PGLITE_DIR 가 없어요 — npm i @electric-sql/pglite 한 폴더를 주세요'); process.exit(2); }
const { PGlite } = require(path.join(PGL, 'node_modules', '@electric-sql', 'pglite'));
const express = require(path.join(ROOT, 'node_modules', 'express'));
const TI = require(path.join(ROOT, 'tax-invoices.js'));
const SEMI = require(path.join(ROOT, 'agents', '세미.js'));
const PORT = Number(process.env.PORT1402) || 3461;
const TOKEN = 'verify1402-token-0123456789abcdef0123456789';

function mkPool(db) {
    const conv = (v) => (v && typeof v === 'object' && !(v instanceof Date) && !(v instanceof Uint8Array)) ? JSON.stringify(v) : v;
    const pool = { async query(sql, p = []) { const r = await db.query(sql, p.map(conv)); return { rows: r.rows, rowCount: r.affectedRows != null ? r.affectedRows : r.rows.length }; } };
    pool.connect = async () => ({ query: pool.query, release() {} });
    return pool;
}
// HEAD 판 tax-invoices.js 를 임시 폴더에 꺼내 같은 DB 에 붙임(상대 require 는 저장소 경로로)
function headTI() {
    const src = execFileSync('git', ['show', 'HEAD:tax-invoices.js'], { cwd: ROOT, encoding: 'utf8' })
        .replace(/require\('\.\/([^']+)'\)/g, (_m, f) => `require(${JSON.stringify(path.join(ROOT, f))})`);
    const f = path.join(os.tmpdir(), 'ti-head-1402.js'); fs.writeFileSync(f, src);
    delete require.cache[f]; return require(f);
}
const ap = (n) => `20261201-4100${String(n).padStart(4, '0')}-abcd${String(n).padStart(4, '0')}`;   // 클로브 꼴(하이픈) 가짜 승인번호
const apN = (n) => ap(n).replace(/-/g, '');

(async () => {
    const db = new PGlite();
    await db.exec(`CREATE TABLE agent_office_config (key TEXT PRIMARY KEY, value JSONB, updated_at TIMESTAMP DEFAULT NOW());
        CREATE TABLE settlements (id SERIAL PRIMARY KEY, date DATE, partner VARCHAR(50), amount NUMERIC DEFAULT 0, items JSONB DEFAULT '[]');
        CREATE TABLE pricing (id SERIAL PRIMARY KEY, partner VARCHAR(50), start_date DATE, end_date DATE, items JSONB);
        CREATE TABLE product_mappings (partner TEXT, sales_name TEXT, pricing_name TEXT);
        CREATE TABLE cj_carryover (id SERIAL PRIMARY KEY, month VARCHAR(7) UNIQUE, amount INTEGER DEFAULT 0);
        CREATE TABLE audit_logs (id SERIAL PRIMARY KEY, action TEXT, target_type TEXT, target_id INTEGER, changes JSONB, source TEXT, actor_id INTEGER, actor_name TEXT);
        CREATE TABLE card_transactions (id SERIAL PRIMARY KEY, transaction_date DATE, merchant_name TEXT, amount NUMERIC, category TEXT, memo TEXT, card_name TEXT, created_by INTEGER, expense_report_id INTEGER, is_processed BOOLEAN DEFAULT false);
        CREATE TABLE expense_reports (id SERIAL PRIMARY KEY, title VARCHAR(200), applicant_id INTEGER, total_amount INTEGER DEFAULT 0, purpose TEXT, items JSONB DEFAULT '[]', status VARCHAR(20) DEFAULT 'pending', manager_id INTEGER, ceo_id INTEGER, use_date DATE, created_at TIMESTAMP DEFAULT NOW());
        INSERT INTO settlements (date, partner, amount, items) VALUES ('2026-12-02','대성(시온)',0,'[{"name":"감귤","qty":10,"price":100000}]'), ('2026-12-03','효돈농협',0,'[{"name":"하우스","qty":5,"price":20000}]');
        INSERT INTO cj_carryover (month, amount) VALUES ('2026-12', 0);`);
    const pool = mkPool(db);
    await TI.ensureTable(pool); await TI.ensureTable(pool);
    const cols = (await db.query(`SELECT column_name FROM information_schema.columns WHERE table_name = 'tax_invoices'`)).rows.map(r => r.column_name);
    console.log('① 표 새 칸');
    ok(['direction', 'taxation', 'party_name', 'party_bizno', 'item_summary', 'bank_n', 'bank_last'].every(c => cols.includes(c)), '새 칸 7개(ADD COLUMN IF NOT EXISTS · 두 번 돌려도 오류 0)', cols);

    // 메일 길 줄(3공급자 · 종전 그대로)
    const up = (o) => TI.upsertRow(pool, { mail_folder: 'INBOX', mail_uidvalidity: 7, read_status: 'read', ...o });
    const A1 = (await up({ supplier: 'sion', supplier_name: '시험공급처S', supplier_bizno: '616-82-99999', mail_uid: 1, approval_no: apN(1), issue_date: '2026-12-03', supply_amount: 1000000, vat_amount: 0, total_amount: 1000000, kind: 'free' })).id;
    const A2 = (await up({ supplier: 'sion', mail_uid: 2, approval_no: apN(2), issue_date: '2026-12-10', total_amount: 500000 })).id;
    const A3 = (await up({ supplier: 'hyodon', supplier_name: '시험공급처H', mail_uid: 3, approval_no: apN(3), issue_date: '2026-12-05', supply_amount: 300000, vat_amount: 0, total_amount: 300000 })).id;
    const A4 = (await up({ supplier: 'cj', supplier_name: '시험택배사', mail_uid: 4, approval_no: apN(4), issue_date: '2026-12-31', supply_amount: 2000000, vat_amount: 200000, total_amount: 2200000, kind: 'tax' })).id;
    const A5 = (await up({ supplier: 'sion', supplier_name: '시험공급처S', supplier_bizno: '616-82-99999', mail_uid: 5, approval_no: apN(5), issue_date: '2026-11-20', total_amount: 400000 })).id;
    await db.query(`INSERT INTO tax_invoice_payments (supplier, paid_on, amount, memo) VALUES ('sion', '2026-11-25', 400000, ''), ('sion', '2026-12-06', 1000000, '')`);
    await db.query(`INSERT INTO tax_invoice_checks (supplier, month, checked_name) VALUES ('cj', '2026-12', '대표')`);
    await db.query(`INSERT INTO agent_office_config (key, value) VALUES ('tax_invoice', $1), ('clobe_desk', $2)`, [JSON.stringify({ suppliers: { sion: ['616-82-12345'], hyodon: ['123-45-67890'], cj: ['110-81-00000'] } }), JSON.stringify({ enabled: true, token_sha256: crypto.createHash('sha256').update(TOKEN).digest('hex') })]);

    // 가짜 서버 = 지금 판 TI + clobe 받기 + 화면 파일 · 인증 건너뜀(관리자)
    const app = express(); app.use(express.json({ limit: '15mb' }));
    let role = 'admin';
    const auth = (req, res, next) => { req.user = { id: 1, name: '대표', username: 'owner', role }; next(); };
    const adminOnly = (req, res, next) => role === 'admin' ? next() : res.status(403).json({ error: '관리자만' });
    const adminOrAccountant = (req, res, next) => (role === 'admin' || role === 'accountant') ? next() : res.status(403).json({ error: 'x' });
    TI.mount(app, { pool, authMiddleware: auth, adminOnly, writeAudit: async () => { }, matchItemToPricing: () => undefined, fetchSettlements: SEMI._fetchSettlements, skipInit: true });
    require(path.join(ROOT, 'clobe-intake.js'))(app, { pool, authMiddleware: auth, adminOrAccountant, writeAudit: async () => { }, cfgGet: async (k) => { const r = await pool.query(`SELECT value FROM agent_office_config WHERE key = $1`, [k]); return r.rows.length ? r.rows[0].value : null; } });
    app.get('/api/auth/me', (req, res) => res.json({ id: 1, username: 'owner', name: '대표', position: '대표', color: '#4F46E5', role: 'admin', annualLeave: 0, hasSignature: false }));
    app.use('/api', (req, res) => res.json({}));   // 그 밖 화면 API = 빈 응답(이 검증 밖)
    app.use(express.static(path.join(ROOT, 'public')));
    // HEAD 판(무회귀 대조용) = 다른 앱 · 같은 DB
    const appH = express(); appH.use(express.json());
    headTI().mount(appH, { pool, authMiddleware: auth, adminOnly, writeAudit: async () => { }, matchItemToPricing: () => undefined, fetchSettlements: SEMI._fetchSettlements, skipInit: true });
    const srv = http.createServer(app); await new Promise(r => srv.listen(PORT, r));
    const srvH = http.createServer(appH); await new Promise(r => srvH.listen(0, r)); const PH = srvH.address().port;
    const callP = async (port, m, p, body, hdr) => { const r = await fetch(`http://127.0.0.1:${port}${p}`, { method: m, headers: { 'content-type': 'application/json', ...(hdr || {}) }, body: body ? JSON.stringify(body) : undefined }); return { s: r.status, j: await r.json() }; };
    const call = (m, p, b, h) => callP(PORT, m, p, b, h);
    const Q14 = ['/api/tax-invoices?month=2026-12', '/api/tax-invoices?month=2026-11', '/api/tax-invoices?from=2026-11-15&to=2026-12-31', '/api/tax-invoices?month=2026-12&supplier=sion',
        '/api/tax-invoices?month=2026-12&supplier=hyodon', '/api/tax-invoices?month=2026-12&supplier=cj', '/api/tax-invoices?from=2026-03-29&to=2026-12-31', '/api/tax-invoices?from=2026-12-04&to=2026-12-10',
        '/api/tax-invoices/search?q=' + encodeURIComponent('시험공급처'), '/api/tax-invoices/search?q=' + encodeURIComponent('2,200,000'), '/api/tax-invoices/search?q=5555555555',
        '/api/tax-invoices/search?q=' + encodeURIComponent('시험통신'), '/api/tax-invoices/search?q=abcd0002', '/api/tax-invoices/search?q=' + encodeURIComponent('시험광고')];
    const cmpHead = async (tag) => {
        const bad = [];
        for (const q of Q14) { const a = await callP(PORT, 'GET', q), b = await callP(PH, 'GET', q); if (a.s !== b.s || JSON.stringify(a.j) !== JSON.stringify(b.j)) bad.push(q); }
        ok(!bad.length, `${tag} = 기존 GET /api/tax-invoices·search 14개 응답이 HEAD 판과 글자째 같음`, bad);
    };
    const groupsOf = async () => JSON.stringify((await call('GET', '/api/tax-invoices?from=2026-03-29&to=2026-12-31')).j.groups);

    console.log('② 3공급자 무회귀(받기 전)');
    await cmpHead('받기 전');
    const g0 = await groupsOf();

    console.log('③ 클로브 받기(tax_invoices) — 기본 범위(shown) = 매출·다른 공급자 건너뜀 · 있는 줄은 빈칸 + 통장 짝');
    const H = { 'x-desk-token': TOKEN };
    const inv = (o) => ({ id: ap(o.n), type: o.type || 'PURCHASE', reportingDate: o.day, issueDate: o.day, supplierCompanyName: o.sup || '제주아꼼이네', supplierRegNumber: o.supBiz || '4228104127',
        contractorCompanyName: o.con || '제주아꼼이네', contractorRegNumber: o.conBiz || '4228104127', supplyValue: o.supply, taxAmount: o.vat || 0, totalAmount: o.total, taxationType: o.tt || 'TAX_FREE',
        invoiceKind: o.mod ? '일반(수정)' : '일반', modificationReason: o.mod ? 'x' : null, note: o.note || null, itemSummary: o.item || null, items: [{ name: o.item || '품목' }],
        ...(o.mt ? { matchedTransactions: o.mt.map(d => ({ transactionId: 1, accountId: 1, transactionAt: d + 'T10:00:00', amountKrw: -1 })) } : {}) });
    const ITEMS = [
        inv({ n: 2, sup: '시험공급처S 지점', supBiz: '6168212345', day: '2026-12-10', supply: 500000, total: 500000, item: '감귤', mt: ['2026-12-11'] }),
        inv({ n: 12, sup: '(주)시험통신A', supBiz: '7777777777', day: '2026-12-04', supply: 100000, vat: 10000, total: 110000, tt: 'NORMAL', item: '인터넷 요금' }),
        inv({ n: 13, type: 'SALES', con: '시험상점D', conBiz: '5555555555', day: '2026-12-07', supply: 50000, total: 50000, item: '귤 5kg', mt: ['2026-12-08', '2026-12-09'] }),
    ];
    let r = await call('POST', '/api/clobe/ingest', { kind: 'tax_invoices', items: ITEMS }, H);
    ok(r.s === 200 && r.j.scope === 'shown' && r.j.updated === 1 && r.j.inserted === 0 && r.j.skipped === 2 && !r.j.errors.length, '기본 = 있는 시온 줄만 고침 · 매출·다른 공급자 = 건너뜀(종전 그대로)', r.j);
    let a2 = (await db.query(`SELECT supplier_name, direction, taxation, party_name, party_bizno, item_summary, bank_n, to_char(bank_last,'YYYY-MM-DD') AS bl FROM tax_invoices WHERE id = $1`, [A2])).rows[0];
    ok(a2.direction === 'purchase' && a2.taxation === 'TAX_FREE' && a2.party_name === '시험공급처S 지점' && a2.party_bizno === '616-82-12345' && a2.item_summary === '감귤' && a2.bank_n === 1 && a2.bl === '2026-12-11', '있는 줄 = 빈칸(방향·과세·상대·품목) + 통장 짝 1건·날짜', a2);
    ok((await db.query(`SELECT count(*)::int n FROM tax_invoices`)).rows[0].n === 5, '새 줄 0(매출·다른 공급자 안 넣음)');
    r = await call('POST', '/api/clobe/ingest', { kind: 'tax_invoices', items: ITEMS.slice(0, 1) }, H);
    ok(r.j.skipped === 1 && r.j.updated === 0, '같은 줄 다시 = 건너뜀(바뀐 것 없음)', r.j);
    r = await call('POST', '/api/clobe/ingest', { kind: 'tax_invoices', items: [{ ...ITEMS[0], matchedTransactions: [] }] }, H);
    a2 = (await db.query(`SELECT bank_n, bank_last FROM tax_invoices WHERE id = $1`, [A2])).rows[0];
    ok(r.j.updated === 1 && a2.bank_n === 0 && a2.bank_last == null, '통장 짝이 풀리면 클로브 값 따라 0 으로(빈칸만 채우는 칸이 아님)', { r: r.j, a2 });
    await call('POST', '/api/clobe/ingest', { kind: 'tax_invoices', items: ITEMS.slice(0, 1) }, H);

    console.log('④ tax_scope all = 매입·매출 전부');
    await db.query(`UPDATE agent_office_config SET value = value || '{"tax_scope":"all"}'::jsonb WHERE key = 'clobe_desk'`);
    const MORE = [
        inv({ n: 14, sup: '시험전력B', supBiz: '8888888888', day: '2026-12-08', supply: 30000, vat: 3000, total: 33000, tt: 'NORMAL', item: '전기요금' }),
        inv({ n: 15, sup: '시험광고C', supBiz: '9999999999', day: '2026-12-02', supply: 20000, vat: 2000, total: 22000, tt: 'NORMAL', item: '검색 광고' }),
        inv({ n: 16, sup: '(주)시험통신A', supBiz: '7777777777', day: '2026-12-15', supply: -100000, vat: -10000, total: -110000, tt: 'NORMAL', mod: true, note: `당초 승인번호(${ap(12)})` }),
        inv({ n: 17, type: 'SALES', con: '시험상점D', conBiz: '5555555555', day: '2026-12-20', supply: 30000, total: 30000, item: '귤 3kg' }),
        inv({ n: 18, type: 'SALES', con: '시험공급처H', conBiz: '1234567890', day: '2026-12-21', supply: 10000, total: 10000, item: '시험' }),
        { id: ap(19), type: 'REFUND' },
    ];
    r = await call('POST', '/api/clobe/ingest', { kind: 'tax_invoices', items: ITEMS.concat(MORE) }, H);
    ok(r.s === 200 && r.j.scope === 'all' && r.j.inserted === 7 && r.j.skipped === 2 && !r.j.errors.length, 'all = 다른 공급자 매입 4 + 매출 3 새로 · 모르는 type 은 건너뜀', r.j);
    const sales = (await db.query(`SELECT supplier, direction, party_name, party_bizno, supplier_name, bank_n FROM tax_invoices WHERE direction = 'sales' ORDER BY id`)).rows;
    ok(sales.length === 3 && sales.every(x => x.supplier === 'other') && sales[0].party_name === '시험상점D' && sales[0].party_bizno === '555-55-55555' && sales[0].supplier_name === '제주아꼼이네' && sales[0].bank_n === 2 && sales[2].party_name === '시험공급처H',
        '매출 = 늘 supplier other(효돈 번호여도) · 상대 = 공급받는자 · 공급자 칸 = 우리 · 통장 짝 2건', sales);
    const mod = (await db.query(`SELECT kind, orig_approval_no, direction, taxation FROM tax_invoices WHERE approval_no = $1`, [apN(16)])).rows[0];
    ok(mod && mod.kind === 'modify' && mod.orig_approval_no === apN(12) && mod.direction === 'purchase' && mod.taxation === 'NORMAL', '수정 계산서 = 원 승인번호(note) · 방향·과세', mod);

    console.log('⑤ 3공급자 무회귀(받은 뒤)');
    await cmpHead('받은 뒤');
    ok(await groupsOf() === g0, '3공급자 묶음 숫자(미발행·월 잔액·입금 짝·CJ 박스) 받기 전후 글자째 같음');

    console.log('⑥ GET /api/tax-invoices/all — 거래처·확인 표시');
    await db.query(`INSERT INTO expense_reports (title, total_amount, purpose, items, status, use_date) VALUES ('전기요금', 33000, '시험전력B 12월분', '[]', 'approved', '2026-12-09'),
        ('광고비', 22000, '시험광고C', '[]', 'approved', '2026-12-03'), ('광고비 2', 22000, '시험광고C 추가', '[]', 'approved', '2026-12-04'), ('반려된 것', 300000, '시험공급처H', '[]', 'rejected', '2026-12-05')`);
    await db.query(`UPDATE tax_invoices SET status = 'hold', memo = '시험 보류' WHERE id = $1`, [A3]);
    r = await call('GET', '/api/tax-invoices/all?dir=purchase&month=2026-12');
    const P = r.j, byAp = (n) => P.rows.find(x => String(x.approval_no).replace(/-/g, '') === apN(n));
    ok(r.s === 200 && P.dir === 'purchase' && P.from === '2026-12-01' && P.to === '2026-12-31' && P.parties.filter(p => p.fixed).map(p => p.key).join() === 'sion,hyodon,cj' && P.parties.slice(0, 4).map(p => p.key).join() === 'sion,b:6168212345,hyodon,cj', '거래처 = 시온·효돈·CJ 늘 앞자리 · #1405 시온 안 다른 사업자 알약은 시온 바로 뒤', P.parties && P.parties.map(p => p.key));
    ok(P.parties.filter(p => !p.fixed && !p.sub_of).map(p => p.name).join() === '시험전력B,시험광고C,(주)시험통신A' && P.parties.find(p => p.name === '(주)시험통신A').count === 2 && P.parties.find(p => p.name === '(주)시험통신A').total === 0, '그 밖 = 금액 큰 순 · 원본+수정 = 2건 · 합계 0', P.parties);
    const cf = (n) => (byAp(n) || {}).confirm;
    ok(cf(1) && cf(1).k === 'out' && cf(1).by === 'pay' && cf(1).on === '2026-12-06', '시온 = 우리 입금 기록 짝 → 출금 확인(입금일)', cf(1));
    ok(cf(2) && cf(2).k === 'out' && cf(2).by === 'bank' && cf(2).on === '2026-12-11', '통장 짝(클로브) → 출금 확인(통장 날짜)', cf(2));
    ok(cf(3) && cf(3).k === 'hold', '보류 줄 = 보류(확인 전으로 안 셈 · 반려 결의서는 짝 아님)', cf(3));
    ok(cf(4) && cf(4).k === 'check', 'CJ = 그 달 [대조 확인] → 대조 확인', cf(4));
    ok(cf(14) && cf(14).k === 'report', '결의서 = 같은 달·같은 합계·이름 든 것 딱 하나 → 결의서 확인', cf(14));
    ok(cf(15) === null, '결의서 후보 둘 = 애매 → 표시 안 함(확인 전)', cf(15));
    ok(cf(12) && cf(12).k === 'offset' && cf(16) && cf(16).k === 'mod' && byAp(16).parent_id === byAp(12).id, '수정 계산서 = 원본과 합쳐 0 → 원본 「수정으로 상쇄」 · 수정 줄 「수정분」 · 원본 밑으로', { a: cf(12), b: cf(16) });
    ok(P.totals.count === 8 && P.totals.unconfirmed === 1 && P.totals.total === 1000000 + 500000 + 2200000 + 110000 - 110000 + 33000 + 22000 && !P.rows.some(x => x.direction === 'sales') && !P.rows.some(x => x.issue_date < '2026-12-01'), '요약 = 8건 · 확인 전 1 · 합계(보류 뺌) · 매출·11월 줄 없음', P.totals);
    ok(P.rows.every(x => !('pdf_data' in x) && !('_bank' in x)) && byAp(14).party_bizno === '888-88-88888' && byAp(1).party_name === '시험공급처S' && byAp(1).party_key === 'sion' && !byAp(1).sub_key && P.rows.every(x => !('_mname' in x)), '줄 = PDF 바이트·속칸 없음 · 사업자번호 꼴 · #1405 3곳 줄 거래처 글 = 계산서 실제 상호(묶음 키 그대로)', byAp(1));
    { const sp = P.parties.find(p => p.key === 'b:6168212345'), sn = P.parties.find(p => p.key === 'sion'), r2 = P.rows.find(x => x.sub_key === 'b:6168212345');
      ok(sp && sp.sub_of === 'sion' && sp.name === '시험공급처S 지점' && sp.bizno === '616-82-12345' && sp.count === 1 && sn.count === 2 && sn.name === '시온(조천감귤농협)' && r2 && r2.party_key === 'sion' && r2.party_name === '시험공급처S 지점', '#1405 묶음 안 다른 사업자 = 따로 알약(사업자번호 · 1건) · 묶음 알약 이름·건수 그대로(2)', { sp, sn: sn && sn.count }); }
    r = await call('GET', '/api/tax-invoices/all?dir=sales&month=2026-12');
    ok(r.s === 200 && r.j.rows.length === 3 && r.j.parties.map(p => p.name).join() === '시험상점D,시험공급처H' && r.j.parties[0].count === 2 && r.j.rows.find(x => x.party_name === '시험상점D' && x.issue_date === '2026-12-07').confirm.k === 'in' && r.j.totals.unconfirmed === 2,
        '매출 = 3줄 · 거래처 금액 순(고정 자리 없음) · 통장 짝 = 입금 확인 · 확인 전 2', r.j.parties);
    const bad = []; for (const q of ['dir=x', 'from=2026-12-10&to=2026-12-01', 'from=2026-12-01', 'month=2026-13', 'from=2025-01-01&to=2026-01-02']) bad.push((await call('GET', '/api/tax-invoices/all?' + q)).s);
    ok(bad.every(x => x === 400), '틀린 값 = 400(dir · 거꾸로 · 한쪽 · 없는 달 · 366일 넘음)', bad);
    role = 'staff'; ok((await call('GET', '/api/tax-invoices/all')).s === 403, '관리자 아님 = 403(발행현황과 같은 권한)'); role = 'admin';
    r = await call('GET', '/api/tax-invoices/all?dir=purchase&month=2026-11');
    ok(r.j.rows.length === 1 && r.j.rows[0].confirm && r.j.rows[0].confirm.k === 'out' && r.j.parties.length === 3 && r.j.parties[1].count === 0, '11월 = 시온 1줄(11/25 입금 짝) · 0건이어도 3곳 알약', r.j.parties);
    // 점검 ② = 결의서는 최종 승인만 · 거래처 이름(정규화) 3자 이상만 · 9월 따로(위 12월 숫자 무접촉)
    await db.query(`INSERT INTO tax_invoices (supplier, direction, party_name, issue_date, supply_amount, vat_amount, total_amount, read_status, dedup_key) VALUES
        ('other','purchase','시험대기E','2026-09-03',44000,0,44000,'read','v:1'), ('other','purchase','가나','2026-09-04',55000,0,55000,'read','v:2'), ('other','purchase','(주)시험승인F','2026-09-05',66000,0,66000,'read','v:3'), ('other','purchase','시험중간G','2026-09-06',77000,0,77000,'read','v:4')`);
    await db.query(`INSERT INTO expense_reports (title, total_amount, purpose, items, status, use_date) VALUES ('대기', 44000, '시험대기E', '[]', 'pending', '2026-09-03'),
        ('짧은 이름', 55000, '가나다라 상회', '[]', 'approved', '2026-09-04'), ('승인', 66000, '시험승인F 9월', '[]', 'approved', '2026-09-05'), ('팀장만', 77000, '시험중간G', '[]', 'manager_approved', '2026-09-06')`);
    r = await call('GET', '/api/tax-invoices/all?dir=purchase&month=2026-09');
    { const c9 = (n) => (r.j.rows.find(x => x.party_name === n) || {}).confirm;
      ok(c9('(주)시험승인F') && c9('(주)시험승인F').k === 'report' && c9('시험대기E') === null && c9('시험중간G') === null && c9('가나') === null && r.j.totals.unconfirmed === 3,
        '결의서 확인 = 최종 승인(approved)만 · 대기·팀장 승인 = 확인 전 · 이름 2자(가나) = 안 붙임', { a: c9('(주)시험승인F'), b: c9('시험대기E'), c: c9('시험중간G'), d: c9('가나') }); }

    console.log('⑥-b 받기 칸 만들기 실패 뒤 다시 시도(점검 ①)');
    {
        let failOnce = true;
        const pool2 = { query: async (sql, p) => { if (failOnce && /ALTER TABLE tax_invoices ADD COLUMN IF NOT EXISTS direction/.test(sql)) { failOnce = false; throw new Error('시험 실패'); } return pool.query(sql, p); } };
        const app2 = express(); app2.use(express.json());
        require(path.join(ROOT, 'clobe-intake.js'))(app2, { pool: pool2, authMiddleware: auth, adminOrAccountant, writeAudit: async () => { }, cfgGet: async (k) => { const q = await pool.query(`SELECT value FROM agent_office_config WHERE key = $1`, [k]); return q.rows.length ? q.rows[0].value : null; } });
        const s2 = http.createServer(app2); await new Promise(rr => s2.listen(0, rr)); const P2 = s2.address().port;
        await new Promise(rr => setTimeout(rr, 300));
        const one = inv({ n: 20, sup: '시험재시도H', supBiz: '6666666666', day: '2026-08-02', supply: 1000, total: 1000, item: '재시도' });
        const x1 = await callP(P2, 'POST', '/api/clobe/ingest', { kind: 'tax_invoices', items: [one] }, H);
        ok(!failOnce && x1.s === 200 && x1.j.inserted === 1 && !x1.j.errors.length, '장착 때 칸 만들기 실패(첫 ALTER) → 다음 받기에서 다시 만들고 넣음(굳지 않음)', x1.j);
        s2.close();
    }

    console.log('⑦ 화면(390 · 884 · 1280 · 터치) — 실제 index.html + app.js · 가짜 /api');
    let br;
    try {
        const { chromium } = require(path.join(ROOT, 'node_modules', 'playwright'));
        br = await chromium.launch();
        for (const [w, h, dark] of [[390, 844, false], [884, 1000, false], [1280, 900, false], [390, 844, true]]) {
            const tag = `${w}${dark ? ' 야간' : ''}`;
            const ctx = await br.newContext({ viewport: { width: w, height: h }, hasTouch: true, isMobile: w < 500, deviceScaleFactor: 1 });
            const pg = await ctx.newPage(), errs = [];
            pg.on('pageerror', e => errs.push(String(e && (e.stack || e.message) || e)));
            await pg.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'domcontentloaded' });
            await pg.evaluate(([d]) => { localStorage.setItem('jwt_token', 'x.y.z'); localStorage.setItem('jwt_user', JSON.stringify({ id: 1, username: 'owner', name: '대표', role: 'admin' })); localStorage.setItem('akm_last_page', 'settlement'); if (d) localStorage.setItem('akm_ao_theme', 'dark'); else localStorage.removeItem('akm_ao_theme'); }, [dark]);
            await pg.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'load' }); await pg.waitForTimeout(2500);
            await pg.evaluate(() => { if (typeof switchPage === 'function') switchPage('settlement'); });
            await pg.waitForTimeout(500);
            await pg.evaluate(() => { const t = document.querySelector('.settlement-tab[data-tab="settlement-invoice"]'); t && t.click(); });
            await pg.waitForSelector('#ta-bar', { timeout: 8000 }).catch(() => { });
            await pg.evaluate(() => { const s = window._siState; if (s) { s.from = '2026-12-01'; s.to = '2026-12-31'; } const b = document.querySelector('#settlement-invoice [data-si="go"]'); });
            // 기간 = 12월(오늘 달이 12월이 아니어도 같게) → 기존 [조회] 길로
            await pg.evaluate(() => { const f = document.getElementById('si-from'), t = document.getElementById('si-to'); f.value = '2026-12-01'; t.value = '2026-12-31'; f.dispatchEvent(new Event('change', { bubbles: true })); });
            await pg.waitForFunction(() => window._taState && !window._taState.loading && window._taState.data && window._taState.from === '2026-12-01', null, { timeout: 8000 }).catch(() => { });
            const tap = async (sel) => { const el = await pg.$(sel); if (!el) return false; await el.scrollIntoViewIfNeeded(); const b = await el.boundingBox(); await pg.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2); await pg.waitForTimeout(350); return true; };
            const S0 = await pg.evaluate(() => ({ newMode: document.getElementById('settlement-invoice').classList.contains('ta-new'), siBody: getComputedStyle(document.getElementById('si-body')).display, rows: document.querySelectorAll('#ta-body tbody tr:not(.ta-mh)').length, mh: document.querySelectorAll('#ta-body tr.ta-mh').length, tab: document.querySelector('#ta-bar .ta-tab.on') && document.querySelector('#ta-bar .ta-tab.on').textContent, chips: [...document.querySelectorAll('#ta-chips .ta-chip')].map(c => c.querySelector('.ta-cn').textContent), oldChips: getComputedStyle(document.getElementById('si-groups')).display, over: document.documentElement.scrollWidth - innerWidth }));
            ok(S0.newMode && S0.siBody === 'none' && S0.rows === 7 && S0.mh === 1 && S0.tab === '매입현황' && S0.chips.slice(0, 5).join() === '전체,시온(조천감귤농협),시험공급처S 지점,효돈농협유통,CJ대한통운(택배비)' && S0.oldChips === 'none' && S0.over <= 1,
                `${tag} 첫 화면 = 매입현황 · 전체 7줄(수정분 접힘) · 달 머리 1 · 알약 앞 3곳 · 기존 몸통 가림 · 가로 넘침 0`, S0);
            const hit = await pg.evaluate(() => { const r = (s) => { const e = document.querySelector(s); if (!e) return 0; const b = e.getBoundingClientRect(); return Math.round(b.height); }; return { tab: r('#ta-bar .ta-tab'), chip: r('#ta-chips .ta-chip'), only: r('#ta-body [data-ta="only"]'), xl: r('#ta-body [data-ta="xlsx"]') }; });
            ok(hit.tab >= 44 && hit.chip >= 36 && hit.only >= 44 && hit.xl >= 44, `${tag} 누름 = 탭·확인 전만·엑셀 44 · 알약 36(+위아래 4 = 44)`, hit);
            await tap('#ta-chips [data-v="sion"]');
            const S1 = await pg.evaluate(() => ({ newMode: document.getElementById('settlement-invoice').classList.contains('ta-new'), siBody: getComputedStyle(document.getElementById('si-body')).display, taBody: getComputedStyle(document.getElementById('ta-body')).display, group: window._siState.group, secs: [...document.querySelectorAll('#si-body section.si-group')].map(s => s.className) }));
            ok(!S1.newMode && S1.siBody !== 'none' && S1.taBody === 'none' && S1.group === 'sion' && S1.secs.length === 1 && /si-g-sion/.test(S1.secs[0]), `${tag} 시온 알약 = 기존 화면 그대로(기존 시온 묶음만 · 입금 짝·월 잔액 칸)`, S1);
            await tap('#ta-chips [data-v="b:6168212345"]');
            const S1b = await pg.evaluate(() => ({ newMode: document.getElementById('settlement-invoice').classList.contains('ta-new'), siBody: getComputedStyle(document.getElementById('si-body')).display, title: (document.querySelector('#ta-body .ta-st') || {}).textContent, biz: (document.querySelector('#ta-body .ta-biz') || {}).textContent, rows: document.querySelectorAll('#ta-body tbody tr:not(.ta-mh)').length }));
            ok(S1b.newMode && S1b.siBody === 'none' && S1b.title === '시험공급처S 지점' && S1b.biz === '616-82-12345' && S1b.rows === 1, `${tag} #1405 다른 사업자 알약 = 새 목록 꼴 · 그 사업자 1줄 · 사업자번호`, S1b);
            await tap('#ta-chips [data-v="all"]');
            const S1c = await pg.evaluate(() => [...document.querySelectorAll('#ta-body td.ta-c-party')].map(t => t.textContent));
            ok(S1c.includes('시험공급처S') && S1c.includes('시험공급처S 지점') && S1c.includes('시험택배사') && !S1c.some(t => /CJ대한통운\(택배비\)|시온\(조천감귤농협\)/.test(t)), `${tag} #1405 전체 목록 거래처 칸 = 실제 상호(묶음 이름 안 씀)`, S1c);
            await tap('#ta-body [data-ta="only"]');
            const S2 = await pg.evaluate(() => [...document.querySelectorAll('#ta-body tbody tr:not(.ta-mh)')].map(t => t.querySelector('.ta-cf').textContent));
            ok(S2.length === 1 && S2[0] === '확인 전', `${tag} 확인 전만 = 1줄(시험광고C)`, S2);
            await tap('#ta-body [data-ta="only"]');
            await tap('#ta-body [data-ta="fold"]');
            const S3 = await pg.evaluate(() => ({ kids: document.querySelectorAll('#ta-body tr.ta-kid').length, kidConf: (document.querySelector('#ta-body tr.ta-kid .ta-cf') || {}).textContent, par: [...document.querySelectorAll('#ta-body .ta-cf')].map(x => x.textContent), over: document.documentElement.scrollWidth - innerWidth }));
            ok(S3.kids === 1 && S3.kidConf === '수정분' && ['출금 확인', '대조 확인', '결의서 확인', '수정으로 상쇄', '보류', '확인 전'].every(t => S3.par.includes(t)) && S3.over <= 1, `${tag} 수정 1건 보기 = 원본 밑에 펼침 · 확인 알약 7종 글`, S3);
            await tap('#ta-chips [data-v^="b:9999"]');
            const S4 = await pg.evaluate(() => ({ title: (document.querySelector('#ta-body .ta-st') || {}).textContent, biz: (document.querySelector('#ta-body .ta-biz') || {}).textContent, rows: document.querySelectorAll('#ta-body tbody tr:not(.ta-mh)').length, partyCol: !!document.querySelector('#ta-body td.ta-c-party'), sum: (document.querySelector('#ta-body .ta-nv') || {}).textContent }));
            ok(S4.title === '시험광고C' && S4.biz === '999-99-99999' && S4.rows === 1 && !S4.partyCol && /22,000/.test(S4.sum), `${tag} 다른 거래처 알약 = 그 거래처 계산서만 · 사업자번호 · 합계 큰 숫자 · 거래처 칸 숨김`, S4);
            await tap('#ta-bar [data-v="sales"]');
            await pg.waitForFunction(() => window._taState.dir === 'sales' && window._taState.data, null, { timeout: 5000 }).catch(() => { });
            await pg.waitForTimeout(200);
            const S5 = await pg.evaluate(() => ({ tab: document.querySelector('#ta-bar .ta-tab.on').textContent, rows: document.querySelectorAll('#ta-body tbody tr:not(.ta-mh)').length, chips: [...document.querySelectorAll('#ta-chips .ta-chip .ta-cn')].map(c => c.textContent), conf: [...document.querySelectorAll('#ta-body .ta-cf')].map(x => x.textContent), newMode: document.getElementById('settlement-invoice').classList.contains('ta-new'), over: document.documentElement.scrollWidth - innerWidth }));
            ok(S5.tab === '매출현황' && S5.rows === 3 && S5.chips.join() === '전체,시험상점D,시험공급처H' && S5.conf.includes('입금 확인') && S5.newMode && S5.over <= 1, `${tag} 매출현황 = 3줄 · 알약(고정 3곳 없음) · 입금 확인`, S5);
            await tap('#ta-chips [data-v^="b:1234"]');
            const S6 = await pg.evaluate(() => ({ newMode: document.getElementById('settlement-invoice').classList.contains('ta-new'), rows: document.querySelectorAll('#ta-body tbody tr:not(.ta-mh)').length }));
            ok(S6.newMode && S6.rows === 1, `${tag} 매출의 효돈(공급받는자) = 기존 화면으로 안 넘어감 · 새 목록 1줄`, S6);
            // 점검 ④ = 매입 「전체」 찾기 칸(이름·품목)
            await tap('#ta-bar [data-v="purchase"]');
            await pg.waitForFunction(() => window._taState.dir === 'purchase' && window._taState.data && !window._taState.loading, null, { timeout: 5000 }).catch(() => { });
            await pg.fill('#ta-pq', '전기'); await pg.waitForTimeout(250);
            const S7 = await pg.evaluate(() => ({ rows: [...document.querySelectorAll('#ta-body tbody tr:not(.ta-mh)')].map(t => (t.querySelector('.ta-c-item') || {}).textContent), chips: [...document.querySelectorAll('#ta-chips .ta-cn')].map(c => c.textContent), focus: document.activeElement && document.activeElement.id }));
            await pg.fill('#ta-pq', '22000'); await pg.waitForTimeout(250);
            const S7b = await pg.evaluate(() => document.querySelectorAll('#ta-body tbody tr:not(.ta-mh)').length);
            await pg.fill('#ta-pq', '없는글자xyz'); await pg.waitForTimeout(250);
            const S7c = await pg.evaluate(() => (document.querySelector('#ta-body .ta-empty') || {}).textContent || '');
            await pg.fill('#ta-pq', ''); await pg.waitForTimeout(250);
            const S7d = await pg.evaluate(() => document.querySelectorAll('#ta-body tbody tr:not(.ta-mh)').length);
            ok(S7.rows.length === 1 && /전기/.test(S7.rows[0]) && S7.chips.includes('시험전력B') && !S7.chips.includes('시험광고C') && S7.focus === 'ta-pq' && S7b === 1 && /맞는 계산서가 없어요/.test(S7c) && S7d === 7,
                `${tag} 찾기 칸 = 품목 「전기」 1줄·알약도 거름 · 금액 22000 1줄 · 없으면 안내 · 비우면 7줄 · 치는 중 포커스 유지`, { S7, S7b, S7c, S7d });
            // 점검 ③ = 시온 기존 화면을 보는 중 기간을 바꾸면 /all 안 부름 → 「전체」로 돌아올 때 부름
            const reqs = []; const onReq = rq => { if (rq.url().includes('/api/tax-invoices/all')) reqs.push(rq.url()); }; pg.on('request', onReq);
            await tap('#ta-chips [data-v="sion"]');
            await pg.evaluate(() => { const f = document.getElementById('si-from'); f.value = '2026-11-01'; f.dispatchEvent(new Event('change', { bubbles: true })); });
            await pg.waitForTimeout(600);
            const n1 = reqs.length, stale = await pg.evaluate(() => ({ s: window._taState.stale, cc: document.querySelectorAll('#ta-chips .ta-cc').length }));
            await tap('#ta-chips [data-v="all"]');
            await pg.waitForFunction(() => window._taState.data && !window._taState.loading && !window._taState.stale, null, { timeout: 5000 }).catch(() => { });
            const n2 = reqs.length, back = await pg.evaluate(() => ({ from: window._taState.from, newMode: document.getElementById('settlement-invoice').classList.contains('ta-new'), rows: document.querySelectorAll('#ta-body tbody tr:not(.ta-mh)').length }));
            pg.off('request', onReq);
            ok(n1 === 0 && stale.s === true && stale.cc === 0 && n2 === 1 && reqs[0].includes('from=2026-11-01') && back.newMode && back.from === '2026-11-01' && back.rows === 8,
                `${tag} 시온 화면에서 기간 바꿈 = /all 0번(알약 숫자 감춤) → 전체로 오면 1번 · 11/1~12/31 8줄`, { n1, n2, stale, back, reqs });
            const mine = errs.filter(e => /tax-all\.js/.test(e));
            ok(!mine.length, `${tag} 화면 오류 0(tax-all.js)`, mine.slice(0, 3));
            if (errs.length && !mine.length) console.log('    (참고) 이 검증 밖 화면 오류', errs.length, '건 — 가짜 /api 가 빈 응답이라', errs[0].slice(0, 120));
            await ctx.close();
        }
    } catch (e) { ok(false, '화면 검증 실행', String(e && e.message || e)); }
    finally { if (br) await br.close(); }

    console.log('⑦-b 꾸민 이름(화면 글 이스케이프)');
    try {
        await db.query(`INSERT INTO tax_invoices (supplier, direction, party_name, party_bizno, item_summary, issue_date, supply_amount, vat_amount, total_amount, read_status, dedup_key)
            VALUES ('other', 'purchase', '<i data-x="1" onmouseover="window.__x1402=1">가짜</i>', '1111111111', '<b>굵게</b>', '2026-10-05', 1000, 0, 1000, 'read', 'x:1402')`);
        const { chromium } = require(path.join(ROOT, 'node_modules', 'playwright'));
        const b2 = await chromium.launch(), pg = await (await b2.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
        await pg.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'domcontentloaded' });
        await pg.evaluate(() => { localStorage.setItem('jwt_token', 'x.y.z'); localStorage.setItem('jwt_user', JSON.stringify({ id: 1, username: 'owner', name: '대표', role: 'admin' })); localStorage.setItem('akm_last_page', 'settlement'); });
        await pg.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'load' }); await pg.waitForTimeout(2500);
        await pg.evaluate(() => { switchPage('settlement'); document.querySelector('.settlement-tab[data-tab="settlement-invoice"]').click(); });
        await pg.waitForSelector('#ta-bar', { timeout: 8000 });
        await pg.evaluate(() => { const f = document.getElementById('si-from'), t = document.getElementById('si-to'); f.value = '2026-10-01'; t.value = '2026-10-31'; f.dispatchEvent(new Event('change', { bubbles: true })); });
        await pg.waitForFunction(() => window._taState.from === '2026-10-01' && window._taState.data && !window._taState.loading, null, { timeout: 8000 });
        await pg.waitForTimeout(300);
        const x = await pg.evaluate(() => ({ tags: document.querySelectorAll('#settlement-invoice [data-x]').length, bold: document.querySelectorAll('#ta-body td b').length, party: (document.querySelector('#ta-body td.ta-c-party') || {}).textContent || '', chip: [...document.querySelectorAll('#ta-chips .ta-cn')].map(c => c.textContent).join('|') }));
        ok(x.tags === 0 && x.bold === 0 && x.party.includes('<i data-x') && x.chip.includes('<i data-x'), '거래처·품목 글이 태그여도 글자로만(목록·알약)', x);
        await b2.close();
    } catch (e) { ok(false, '꾸민 이름 시험 실행', String(e && e.message || e)); }

    console.log('⑧ 파일 · 장착');
    const css = fs.readFileSync(path.join(ROOT, 'public', 'tax-all.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    const sels = css.split('}').map(b => b.split('{')[0].trim()).filter(Boolean).filter(s => !/^@media|^@supports/.test(s)).flatMap(s => s.replace(/^@media[^{]*/, '').split(','));
    const scoped = s => /#settlement-invoice|\.ta-mo\b/.test(s) || /^(from|to|@keyframes taUp)$/.test(s.trim());   // #1403 짝 맞추기 판은 body 에 붙음 = .ta-mo 아래
    ok(sels.every(scoped), 'tax-all.css 모든 규칙이 #settlement-invoice 또는 .ta-mo(짝 맞추기 판) 아래(전역 선택자 0)', sels.filter(s => !scoped(s)).slice(0, 5));
    const js = fs.readFileSync(path.join(ROOT, 'public', 'tax-all.js'), 'utf8');
    { const FIELD = /party_name|item_summary|bizno|\bname\b|T\.err|T\.q|\bttl\b|\bkn\b|(?<!['"])\btx\b(?!['"])|approval_no|memo|M\.err/;   // 'tx' 같은 글자 상수는 제외 · #1403 판 오류 글(M.err) 포함   // 서버·사람이 준 글이 들어가는 ${…} 는 모두 esc( 를 품어야 함(개수 셈 아님)
      const raw = [...js.matchAll(/\$\{([^}]*)\}/g)].map(m => m[1]).filter(x => FIELD.test(x) && !/esc\(/.test(x));
      ok(!raw.length, 'tax-all.js 화면 글 = 이름·품목·사업자번호·오류 글이 든 자리는 전부 esc()(실제 꾸민 이름 시험은 ⑦-b)', raw.slice(0, 5)); }
    const idx = fs.readFileSync(path.join(ROOT, 'public', 'index.html'), 'utf8');
    ok((idx.match(/tax-all\.(css|js)/g) || []).length === 2 && idx.indexOf('tax-all.js') > idx.indexOf('src="app.js'), 'index.html = css 1줄 + js 1줄(app.js 뒤)');
    { const sv = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8'); ok(!sv.includes('/api/tax-invoices/all') && sv.includes("require('./tax-invoices.js').mount(app, { pool, authMiddleware, adminOnly, writeAudit, matchItemToPricing, fetchSettlements: require('./agents/세미.js')._fetchSettlements });"), 'server.js 무변경(새 API 는 tax-invoices.js 안 · 장착 줄 글자 그대로)'); }

    srv.close(); srvH.close();
    console.log(`\n결과 ${pass}/${pass + failN}`);
    process.exit(failN ? 1 : 0);
})().catch(e => { console.error('검증 멈춤:', e); console.log(`\n결과 ${pass}/${pass + failN + 1}`); process.exit(1); });
