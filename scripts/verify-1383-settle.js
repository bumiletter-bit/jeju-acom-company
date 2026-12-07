// #1383 B 묶음 — 택배예외(효돈 안성) 정산·택배비 검증 · 실DB·실서버·외부 0 · DB = 이 PC 메모리 pglite
//   ① ship-except.js 순수 함수(이름 꼬리 판정 · 택배비 박스 수 · 확인표 가르기 세 갈래)
//   ② SQL 조각을 메모리 DB 에서 실제 실행: 예외 단가 없는 표 = 종전 pricing_items 와 JSON 같음 · 칸(ex_items)이 없는 옛 틀에서도 오류 없이 같음 · 있는 표 = 「이름 [라벨]」 줄 덧붙음 · 택배비 SQL
//   ③ server.js 실코드(떼어 실행 · 고치기 전 = git HEAD / 뒤 = 작업 트리): 예외 줄·예외 실적이 없으면 정산 목록·결제 예정·박스 수·확인표가 HEAD 와 숫자 하나 안 다름
//      예외 줄이 있으면 = 그 줄 단가는 예외 단가(다시 값 매기기에서 안 덮임) · 택배비 박스 수에서 빠짐 · 확인표가 그날 실적으로 갈림
//   ④ 화면 app.js cjBoxQty · agents/세미.js cjBoxCount · tax-invoices.js(같은 규칙)
//   실행: PGLITE_DIR=<pglite 폴더> node scripts/verify-1383-settle.js
'use strict';
const path = require('path'), fs = require('fs');
const L = require('./verify-1184-lib.js');
const { ok, end } = L.counter('#1383 정산·택배비 검증');
const ROOT = path.join(__dirname, '..');
const SX = require(path.join(ROOT, 'ship-except.js'));
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const T = '고당도 타이벡감귤 / 상품 및 과수: 가정용 - ';
const P4 = T + '4kg(로얄과 2S~M)', P8 = T + '8kg(중대과 L이상)', P5 = T + '5kg(로얄과 2S~M)', X4 = P4 + ' [안성]', X8 = P8 + ' [안성]';
const HY = '효돈농협', DS = '대성(시온)';

function pure() {
    console.log('① 순수 함수');
    ok(SX.isExName(X4) && SX.isExName(P4 + ' [예외]') && !SX.isExName(P4) && !SX.isExName('[미매칭] 무엇') && !SX.isExName(P4 + '[안성]') && !SX.isExName(P4 + ' [안성] ') && !SX.isExName(P4 + ' [열한글자가넘는아주긴꼬리]') && !SX.isExName(null), '예외 줄 = 이름이 「 [글자 1~10]」로 끝날 때만(빈칸 없이 붙은 꼴·뒤에 빈칸·긴 꼬리·앞머리 대괄호 = 아님)');
    ok(SX.exName(P4, '안성') === X4 && SX.exName(P4, '') === P4 + ' [예외]' && SX.exBase(X4) === P4 && SX.exBase(P4) === P4, '이름 붙이기·떼기');
    const items = [{ name: P4, qty: 100 }, { name: X4, qty: 28 }, { name: P5, qty: 7 }, { name: X8, qty: 20 }, null, { name: P8 }];
    ok(SX.cjQty(items) === 107 && SX.cjQty([{ name: P4, qty: 3 }, { name: P5, qty: '2' }]) === 5 && SX.cjQty(null) === 0 && SX.cjQty([]) === 0, '택배비 박스 수 = 예외 줄을 뺀 수량 합(일반 100 + 7 = 107 · 안성 48 은 안 셈)');
    const rows = () => [{ name: 'a', matched: P4, qty: 128, price: 14500, subtotal: 128 * 14500 }, { name: 'b', matched: P8, qty: 60, price: 14300, subtotal: 60 * 14300 }, { name: 'c', matched: P5, qty: 7, price: 20000, subtotal: 140000 }, { name: 'd', matched: null, qty: 1, price: null, subtotal: null }];
    const EX = { label: '안성', price: { [P4]: 15500, [P8]: 16000 }, got: { [P4]: 28, [P8]: 20 } };
    const base = rows(), sum = base.reduce((s, r) => s + (r.subtotal || 0), 0);
    for (const [t, ex] of [['실적 없음', { label: '안성', price: EX.price, got: {} }], ['실적 0', { label: '안성', price: EX.price, got: { [P4]: 0 } }], ['예외 단가 없음', { label: '안성', price: {}, got: EX.got }], ['ex 없음', null]]) { const r = SX.splitConfirm(rows(), ex, 'merged'); ok(eq(r.rows, base) && r.total === sum && r.applied.length === 0, `${t} = 받은 줄·합계 그대로`); }
    const m = SX.splitConfirm(rows(), EX, 'merged'), q = n => (m.rows.find(r => r.matched === n) || {}).qty;
    ok(q(P4) === 100 && q(X4) === 28 && q(P8) === 40 && q(X8) === 20 && q(P5) === 7 && m.rows.length === 6 && m.total === 100 * 14500 + 28 * 15500 + 40 * 14300 + 20 * 16000 + 140000, 'merged(기본): 이미지 128·60 → 일반 100·40 + 안성 28·20 · 합계 = 일반 단가 × 일반 + 예외 단가 × 안성', m.rows.map(r => [r.matched, r.qty, r.price]));
    ok(m.rows.reduce((s, r) => s + r.qty, 0) === base.reduce((s, r) => s + r.qty, 0) && eq(m.applied, [{ name: P4, got: 28, moved: 28, price: 15500 }, { name: P8, got: 20, moved: 20, price: 16000 }]) && m.rows.find(r => r.matched === X4).except === true, 'merged: 박스 합은 그대로(옮기기만) · 옮긴 내역');
    const few = SX.splitConfirm([{ name: 'a', matched: P4, qty: 10, price: 14500, subtotal: 145000 }], EX, 'merged');
    ok(eq(few.rows.map(r => [r.matched, r.qty]), [[X4, 10]]) && few.total === 155000 && few.applied[0].moved === 10, 'merged: 이미지 수량(10)이 실적(28)보다 적으면 그 수량까지만 예외로(음수 없음 · 0박스 된 일반 줄은 뺌)', few.rows);
    const none = SX.splitConfirm(rows(), EX, 'none');
    ok(none.rows.length === 6 && none.rows.find(r => r.matched === P4).qty === 128 && none.rows.find(r => r.matched === X4).qty === 28 && none.total === sum + 28 * 15500 + 20 * 16000, 'none(이미지에 안성분이 안 옴): 일반 줄 그대로 + 안성 줄 덧붙임');
    const sepRows = [{ name: '타이벡 4kg 로얄과 안성', matched: P4, qty: 28, price: 14500, subtotal: 28 * 14500 }, { name: '타이벡 4kg 로얄과', matched: P4, qty: 100, price: 14500, subtotal: 100 * 14500 }];
    const sep = SX.splitConfirm(sepRows, EX, 'separate');
    ok(eq(sep.rows.map(r => [r.matched, r.qty, r.price]), [[X4, 28, 15500], [P4, 100, 14500]]) && sep.total === 28 * 15500 + 100 * 14500, 'separate(따로 줄로 옴): 줄 이름에 「안성」이 든 줄만 예외 이름·예외 단가로');
    ok(eq(SX.splitConfirm(sepRows, { label: '안성', price: EX.price, got: {} }, 'separate').rows.map(r => r.matched), [X4, P4]) && SX.splitConfirm(rows(), EX, '모르는값').rows.length === 6, 'separate 는 실적이 없어도 줄 이름으로 가름 · 모르는 모드 = merged');
    ok(eq(rows(), base), '받은 줄 객체는 안 고침(복사본에만)');
}

const SCHEMA_OLD = `
CREATE TABLE settlements (id SERIAL PRIMARY KEY, date DATE NOT NULL, partner VARCHAR(50) NOT NULL, amount NUMERIC DEFAULT 0, items JSONB DEFAULT '[]'::jsonb, from_pricing BOOLEAN DEFAULT false, created_at TIMESTAMP DEFAULT NOW(), is_paid BOOLEAN DEFAULT false, paid_at TIMESTAMP, paid_amount NUMERIC, box_adjusted_at TIMESTAMP);
CREATE TABLE pricing (id SERIAL PRIMARY KEY, start_date DATE NOT NULL, end_date DATE NOT NULL, partner VARCHAR(50) NOT NULL, items JSONB DEFAULT '[]'::jsonb, created_at TIMESTAMP DEFAULT NOW());
CREATE TABLE product_mappings (id SERIAL PRIMARY KEY, sales_name TEXT NOT NULL, pricing_name TEXT NOT NULL, partner VARCHAR(50) NOT NULL, created_at TIMESTAMP DEFAULT NOW(), UNIQUE(sales_name, partner));
CREATE TABLE cj_daily_payments (date DATE PRIMARY KEY, is_paid BOOLEAN DEFAULT false);
CREATE TABLE cj_carryover (month TEXT PRIMARY KEY, amount NUMERIC DEFAULT 0);
CREATE TABLE prepayments (id SERIAL PRIMARY KEY, partner VARCHAR(50), amount NUMERIC, date DATE, memo TEXT);
CREATE TABLE ship_except (ship_date DATE NOT NULL, partner TEXT NOT NULL, label TEXT, items JSONB NOT NULL DEFAULT '[]', updated_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_by TEXT, PRIMARY KEY (ship_date, partner));
CREATE TABLE agent_office_config (key TEXT PRIMARY KEY, value JSONB);
`;
const J = v => JSON.stringify(v).replace(/'/g, "''");
const SEED = (withEx) => `
INSERT INTO pricing (start_date, end_date, partner, items${withEx ? ', ex_items, ex_label' : ''}) VALUES
 ('2026-12-07', '2026-12-13', '${HY}', '${J([{ name: P4, price: 14500, boxType: '해당없음' }, { name: P8, price: 14300, boxType: '해당없음' }, { name: P5, price: 20000, boxType: '귤 박스 5kg' }])}'${withEx ? `, '${J([{ name: P4, price: 15500 }, { name: P8, price: 16000 }])}', '안성'` : ''}),
 ('2026-12-07', '2026-12-13', '${DS}', '${J([{ name: '노지 황금향 / 상품 및 과수: 선물용 - 3kg', price: 21000 }])}'${withEx ? `, '[]', NULL` : ''});
INSERT INTO settlements (id, date, partner, amount, items, from_pricing) VALUES
 (1, '2026-12-08', '${HY}', 0, '${J([{ name: P4, qty: 100, price: 1 }, { name: P5, qty: 7, price: 1 }])}', true),
 (2, '2026-12-08', '${DS}', 0, '${J([{ name: '노지 황금향 / 상품 및 과수: 선물용 - 3kg', qty: 4, price: 1 }])}', true),
 (3, '2026-12-09', '${HY}', 0, '${J([{ name: P4, qty: 30, price: 1 }, { name: P8, qty: 10, price: 1 }])}', true);
SELECT setval('settlements_id_seq', 50);
`;
const EX_COLS = `ALTER TABLE pricing ADD COLUMN IF NOT EXISTS ex_items JSONB DEFAULT '[]'::jsonb; ALTER TABLE pricing ADD COLUMN IF NOT EXISTS ex_label TEXT; ALTER TABLE pricing ADD COLUMN IF NOT EXISTS ex_format TEXT;`;

async function sql() {
    console.log('② SQL 조각(메모리 DB 에서 실행)');
    const OLD = `(SELECT jsonb_agg(p.items ORDER BY p.id ASC) FROM pricing p WHERE p.partner = s.partner AND p.start_date <= s.date AND p.end_date >= s.date)`, NEW = `(SELECT ${SX.PRICING_ITEMS_EX_SQL} FROM pricing p WHERE p.partner = s.partner AND p.start_date <= s.date AND p.end_date >= s.date)`;
    const Q = sub => `SELECT s.id, ${sub} AS pricing_items FROM settlements s ORDER BY s.id`;
    const A = await L.makeDb(SCHEMA_OLD + SEED(false));   // 예외 칸이 아예 없는 옛 틀
    ok(eq(await A.q(Q(NEW)), await A.q(Q(OLD))), '칸(ex_items)이 없는 옛 틀 = 오류 없이 종전 pricing_items 와 JSON 같음');
    const B = await L.makeDb(SCHEMA_OLD + EX_COLS + SEED(false));   // 칸은 있고 예외 단가 없음(기본값 [] · NULL)
    ok(eq(await B.q(Q(NEW)), await B.q(Q(OLD))), '칸은 있고 예외 단가 없음 = 종전과 JSON 같음');
    await B.db.exec(`UPDATE pricing SET ex_items = NULL WHERE partner = '${DS}'; UPDATE pricing SET ex_items = '{}'::jsonb, ex_label = '안성' WHERE partner = '${HY}';`);
    ok(eq(await B.q(Q(NEW)), await B.q(Q(OLD))), 'ex_items 가 NULL·배열 아님 = 종전과 같음(오류 없음)');
    const C = await L.makeDb(SCHEMA_OLD + EX_COLS + SEED(true));
    const cn = await C.q(Q(NEW)), co = await C.q(Q(OLD)), names = r => r.pricing_items.flat().map(x => x.name);
    ok(eq(cn[1], co[1]) && eq(names(cn[0]), [P4, P8, P5, X4, X8]) && eq(cn[0].pricing_items[0].slice(3), [{ name: X4, price: 15500 }, { name: X8, price: 16000 }]) && eq(cn[0].pricing_items[0].slice(0, 3), co[0].pricing_items[0]), '예외 단가가 든 표 = 품목 줄 뒤에 「이름 [안성]」 줄(단가 숫자) · 품목 줄은 그대로 · 다른 거래처 표는 그대로', cn[0]);
    await C.db.exec(`UPDATE pricing SET ex_label = '  ' WHERE partner = '${HY}'`);
    ok(names((await C.q(Q(NEW)))[0]).includes(P4 + ' [예외]'), '라벨이 빈 표 = 「[예외]」');
    await C.db.exec(`UPDATE pricing SET ex_label = '안성' WHERE partner = '${HY}'; INSERT INTO settlements (id, date, partner, items) VALUES (9, '2026-12-10', '${HY}', '${J([{ name: P4, qty: 100 }, { name: X4, qty: 28 }, { name: X8, qty: 20 }, { name: P5, qty: 7 }])}');`);
    const cjOld = `SELECT s.id, COALESCE((SELECT SUM((item->>'qty')::int) FROM jsonb_array_elements(CASE WHEN jsonb_typeof(s.items) = 'array' THEN s.items ELSE '[]'::jsonb END) item), 0) AS n FROM settlements s ORDER BY s.id`, cjNew = cjOld.replace(`SUM((item->>'qty')::int)`, () => SX.CJ_QTY_SQL);
    const o = await C.q(cjOld), n = await C.q(cjNew), by = (rs, id) => Number(rs.find(r => r.id === id).n);
    ok([1, 2, 3].every(id => by(o, id) === by(n, id)) && by(o, 9) === 155 && by(n, 9) === 107, '택배비 박스 수 SQL: 예외 줄 없는 정산 = 종전과 같음 · 있는 정산 = 155 → 107(안성 48 안 셈)', [o, n]);
}

// server.js 실코드 떼어 실행(정산 목록 · 결제 예정 · 박스 수 · 확인표 계산)
async function world(which, schema) {
    const src = L.srcOf('server.js', which), W = await L.makeDb(schema), app = L.fakeApp(), cfg = {};
    const parts = [L.fn(src, 'adminOnly'), L.fn(src, 'handleAdminErr'), L.fn(src, 'normDateSafe'), L.fn(src, 'extractFeatures'), L.fn(src, 'matchItemToPricing'), L.fn(src, 'matchSettlementItemExact'), L.fn(src, 'settleDisplayCalc') || '', L.fn(src, 'buildPriceMapFor'), L.fn(src, 'settlementCalcForPartner'), L.fn(src, 'shipExceptForSettle') || '',
        L.route(src, 'get', '/api/settlements'), L.route(src, 'get', '/api/settlements/box-count'), L.route(src, 'get', '/api/settlements/total-unpaid'), 'return { settlementCalcForPartner };'];
    const api = L.load(['app', 'pool', 'authMiddleware', 'writeAudit', 'adminActor', 'console', 'SHIPEX', 'naverCfgGet'], [app, W.pool, (q, r, nx) => nx(), async () => { }, () => ({ id: 1 }), { log() { }, error() { } }, SX, async k => cfg[k] || null], parts.join('\n'));
    const CEO = { id: 1, name: '대표', role: 'admin', position: '대표' };
    W.get = async url => { try { const r = await app.call('GET', url, { user: CEO }); return [r.code, r.body]; } catch (e) { return ['THROW', e.message]; } };
    W.calc = (p, items, d) => api.settlementCalcForPartner(p, items, d).then(r => r, e => ({ THROW: e.message }));
    W.cfg = cfg;
    return W;
}
async function server() {
    console.log('③ server.js 실코드(고치기 전 = git HEAD · 뒤 = 작업 트리)');
    const hasUnpaid = /app\.get\('\/api\/settlements\/total-unpaid'/.test(L.srcOf('server.js', 'after'));
    if (!hasUnpaid) throw new Error('total-unpaid 라우트 이름이 다름 — 검증을 고칠 것');
    const READ = [['12월 목록', '/api/settlements?month=2026-12'], ['전체 목록', '/api/settlements'], ['박스 수 12/8', '/api/settlements/box-count?date=2026-12-08'], ['박스 수 12/9', '/api/settlements/box-count?date=2026-12-09'], ['미결제 합계', '/api/settlements/total-unpaid']];
    const IMG = [{ name: '효돈 ' + P4, qty: 128 }, { name: P8, qty: 60 }, { name: P5, qty: 7 }, { name: '없는 품목', qty: 1 }];
    // (가) 예외 단가·예외 줄·예외 실적이 하나도 없는 DB — 옛 틀(칸 없음)과 새 틀(칸 있음) 둘 다
    for (const [t, schema] of [['옛 틀(예외 칸 없음)', SCHEMA_OLD + SEED(false)], ['새 틀(칸 있음 · 예외 단가 없음)', SCHEMA_OLD + EX_COLS + SEED(false)]]) {
        const b = await world('before', schema), a = await world('after', schema);
        for (const [n, u] of READ) { const x = await b.get(u), y = await a.get(u); ok(x[0] === 200 && eq(x, y), `${t} · ${n} = HEAD 와 응답 JSON 같음`, [x[0], y[0], JSON.stringify(y).slice(0, 200)]); }
        const cb = await b.calc(HY, IMG, '2026-12-08'), ca = await a.calc(HY, IMG, '2026-12-08');
        ok(!cb.THROW && eq(cb, ca) && !('except' in ca), `${t} · 정산 이미지 확인표 계산 = HEAD 와 같음(except 칸 없음)`, [cb.THROW, ca.THROW]);
    }
    // (나) 예외 단가는 있으나 그날 실적(ship_except)이 없음 · 예외 줄도 없음 → 목록·박스 수·확인표가 HEAD 와 같음
    {
        const schema = SCHEMA_OLD + EX_COLS + SEED(true), b = await world('before', schema), a = await world('after', schema);
        for (const [n, u] of READ) { const x = await b.get(u), y = await a.get(u); ok(x[0] === 200 && eq(x, y), `예외 단가만 있고 실적 0줄 · ${n} = HEAD 와 응답 JSON 같음`, [x[0], y[0]]); }
        const cb = await b.calc(HY, IMG, '2026-12-08'), ca = await a.calc(HY, IMG, '2026-12-08');
        ok(eq(cb, ca), '예외 단가만 있고 실적 0줄 · 확인표 계산 = HEAD 와 같음');
        ok(eq(await a.calc(HY, IMG, '2026-12-08'), ca), '같은 계산 두 번 = 같은 결과');
    }
    // (다) 예외 줄이 든 정산 + 그날 실적
    {
        const schema = SCHEMA_OLD + EX_COLS + SEED(true) + `
INSERT INTO settlements (id, date, partner, amount, items, from_pricing) VALUES (10, '2026-12-10', '${HY}', 0, '${J([{ name: P4, qty: 100, price: 1 }, { name: X4, qty: 28, price: 1 }, { name: X8, qty: 20, price: 1 }, { name: P5, qty: 7, price: 1 }])}', true);
INSERT INTO ship_except (ship_date, partner, label, items) VALUES ('2026-12-10', '${HY}', '안성', '${J([{ name: P4, add: 1200, carry: 0, want: 1200, got: 28, over: 0 }, { name: P8, add: 400, carry: 0, want: 400, got: 20, over: 0 }])}'), ('2026-12-11', '${HY}', '안성', '${J([{ name: P4, add: 0, carry: 1172, want: 1172, got: 0, over: 0, off: true }])}');`;
        const b = await world('before', schema), a = await world('after', schema);
        const la = (await a.get('/api/settlements?month=2026-12'))[1], lb = (await b.get('/api/settlements?month=2026-12'))[1], r10 = la.find(r => r.id === 10), pr = n => (r10.items.find(i => i.name === n) || {}).price;
        ok(pr(P4) === 14500 && pr(X4) === 15500 && pr(X8) === 16000 && pr(P5) === 20000 && Number(r10.amount) === 100 * 14500 + 28 * 15500 + 20 * 16000 + 7 * 20000, '예외 줄 단가 = 예외 단가(안성 4kg 15,500 · 8kg 16,000) · 일반 줄 = 일반 단가 · 합계 맞음', r10);
        const b10 = lb.find(r => r.id === 10), bpr = n => (b10.items.find(i => i.name === n) || {}).price;
        ok(bpr(X4) === 14500 && bpr(X8) === 14300, '(대조) 고치기 전에는 예외 줄이 일반 단가로 덮였음(14,500 · 14,300)', b10.items);
        ok(eq(la.filter(r => r.id !== 10), lb.filter(r => r.id !== 10)), '예외 줄이 없는 다른 정산 줄 = HEAD 와 같음');
        const bc = (await a.get('/api/settlements/box-count?date=2026-12-10'))[1], bcb = (await b.get('/api/settlements/box-count?date=2026-12-10'))[1];
        ok(bc.hyodon === 107 && bc.totalBoxes === 107 && bcb.hyodon === 155, '택배비 박스 수 12/10 = 107(고치기 전 155 · 안성 48 안 셈)', [bc, bcb]);
        const ua = (await a.get('/api/settlements/total-unpaid'))[1], ub = (await b.get('/api/settlements/total-unpaid'))[1];
        const cjKey = Object.keys(ua).find(k => /cj/i.test(k));
        ok(!!cjKey && Number(ub[cjKey]) - Number(ua[cjKey]) === 48 * 3100, '미결제 택배비 합계 = 고치기 전보다 48박스 × 3,100 = 148,800원 적음', [cjKey, ua[cjKey], ub[cjKey]]);
        const hyKey = Object.keys(ua).find(k => /hyodon/i.test(k));
        ok(!!hyKey && Number(ua[hyKey]) - Number(ub[hyKey]) === 28 * (15500 - 14500) + 20 * (16000 - 14300), '미결제 효돈 합계 = 예외 단가 차이만큼 많음(28 × 1,000 + 20 × 1,700)', [ua[hyKey], ub[hyKey]]);
        // 확인표: 12/10 실적 = 4kg 28 · 8kg 20
        const c = await a.calc(HY, IMG, '2026-12-10'), q = n => (c.rows.find(r => r.matched === n) || {}).qty;
        ok(q(P4) === 100 && q(X4) === 28 && q(P8) === 40 && q(X8) === 20 && q(P5) === 7 && c.total === 100 * 14500 + 28 * 15500 + 40 * 14300 + 20 * 16000 + 7 * 20000 && c.except && c.except.label === '안성' && c.except.mode === 'merged' && c.unmatched.length === 1, '확인표 12/10(기본 merged) = 이미지 128·60 → 일반 100·40 + 안성 28·20 · 합계 · 미매칭 1건은 그대로', c.rows && c.rows.map(r => [r.matched, r.qty]));
        ok(c.catalog.some(x => x.name === X4 && x.price === 15500) && c.catalog.some(x => x.name === X8 && x.price === 16000), '확인표의 품목 고르기 목록에 예외 줄 이름·단가가 들어감(사람이 손으로 맞출 때)');
        const cOff = await a.calc(HY, IMG, '2026-12-11'), cB = await b.calc(HY, IMG, '2026-12-11');
        ok(eq(cOff, cB), '「안 보냄」 날(나간 박스 0) 확인표 = HEAD 와 같음');
        const cDs = await a.calc(DS, [{ name: '노지 황금향 / 상품 및 과수: 선물용 - 3kg', qty: 4 }], '2026-12-10'), cDsB = await b.calc(DS, [{ name: '노지 황금향 / 상품 및 과수: 선물용 - 3kg', qty: 4 }], '2026-12-10');
        ok(eq(cDs, cDsB), '예외 단가가 없는 거래처(대성) 확인표 = HEAD 와 같음');
        a.cfg.ship_except = { settle_mode: 'none' };
        const cN = await a.calc(HY, IMG, '2026-12-10'), qn = n => (cN.rows.find(r => r.matched === n) || {}).qty;
        ok(qn(P4) === 128 && qn(X4) === 28 && qn(P8) === 60 && qn(X8) === 20 && cN.except.mode === 'none', '설정 settle_mode none = 일반 줄 그대로 + 안성 줄 덧붙임');
        a.cfg.ship_except = { settle_mode: 'separate' };
        const cS = await a.calc(HY, [{ name: P4 + ' 안성', qty: 28 }, { name: P4, qty: 100 }], '2026-12-10');
        ok(eq(cS.rows.map(r => [r.matched, r.qty, r.price]), [[X4, 28, 15500], [P4, 100, 14500]]) && cS.except.mode === 'separate', '설정 settle_mode separate = 줄 이름에 「안성」이 든 줄만 예외 단가로');
        a.cfg.ship_except = { settle_mode: '이상한값', size_ok: true };
        ok((await a.calc(HY, IMG, '2026-12-10')).except.mode === 'merged', '모르는 settle_mode = merged');
    }
}

function others() {
    console.log('④ 화면·세미·계산서(같은 규칙)');
    const appSrc = L.norm(fs.readFileSync(path.join(ROOT, 'public/app.js'), 'utf8')), line = appSrc.split('\n').find(x => x.startsWith('function cjBoxQty('));
    const cjBoxQty = L.load([], [], line + '\nreturn cjBoxQty;');
    const cases = [[{ name: P4, qty: 100 }, { name: X4, qty: 28 }, { name: P5, qty: 7 }], [{ name: P4, qty: 3 }], [], null, [{ name: P4 }, null, { qty: 2 }]];
    ok(cases.every(c => cjBoxQty(c) === SX.cjQty(c)) && cjBoxQty(cases[0]) === 107, '화면 cjBoxQty = 서버 cjQty 와 같은 값(예외 줄 안 셈)');
    ok(appSrc.split('cjBoxQty(items)').length - 1 === 5 && appSrc.split('cjBoxQty(items) * 3100').length - 1 === 3 && !/items\.reduce\(\(sum, item\) => sum \+ \(item\.qty \|\| 0\), 0\) \* 3100/.test(appSrc) && !/const boxCount = items\.reduce/.test(appSrc), '화면의 택배비 계산 4곳이 모두 cjBoxQty 를 씀(옛 식 0)');
    const headLines = L.norm(L.srcOf('public/app.js', 'before')).split('\n'), newLines = appSrc.split('\n'), hs = new Set(headLines), ns = new Set(newLines);
    const added = newLines.filter(l => !hs.has(l)), gone = headLines.filter(l => !ns.has(l));
    ok(added.length > 0 && added.every(l => /cjBoxQty|#1383|exNote|택배예외/.test(l)) && gone.every(l => /items\.reduce\(\(sum, item\) => sum \+ \(item\.qty \|\| 0\), 0\)|^    return `\$\{dupWarn\}\$\{warn\}$/.test(l)) && gone.length === 5, 'app.js = 새 줄은 전부 택배비 박스 수·예외 단가 읽기 줄·확인표 안내 · 사라진 줄은 옛 박스 수 식뿐(매칭·송장변환 구간 무접촉)', [added.length, gone.length, added.filter(l => !/cjBoxQty|#1383|exNote|택배예외/.test(l)).map(l => l.slice(0, 80)), gone.map(l => l.slice(0, 80))]);
    const semi = require(path.join(ROOT, 'agents/세미.js'));
    ok(typeof semi._fetchSettlements === 'function', '세미 모듈이 불러짐(ship-except 연결 뒤에도)');
    const semiSrc = L.norm(fs.readFileSync(path.join(ROOT, 'agents/세미.js'), 'utf8')), tax = L.norm(fs.readFileSync(path.join(ROOT, 'tax-invoices.js'), 'utf8'));
    ok(/\? s \+ SHIPEX\.cjQty\(r\.items\) : s, 0\);/.test(semiSrc) && /\$\{SHIPEX\.PRICING_ITEMS_EX_SQL\} FROM pricing p/.test(semiSrc) && /boxes \+= require\('\.\/ship-except\.js'\)\.cjQty\(r\.items \|\| \[\]\);/.test(tax), '세미(박스 수·단가 맵)·계산서 발행현황(박스 수)이 같은 도우미를 씀');
}

(async () => {
    pure(); await sql(); await server(); others();
    end();
})().catch(e => { console.error('검증 실패:', e); process.exit(1); });
