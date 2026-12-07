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
// 견줄 기준: 'before' = 정산·택배비(B)가 들어가기 직전 커밋(1e5d544 · 종전 코드) · 'head' = git HEAD(지금 배포판) · 'after' = 작업 트리
const BASE = process.env.BASE1383S || '1e5d544';
const srcAt = (file, which) => (which === 'before' ? require('child_process').execFileSync('git', ['show', BASE + ':' + file], { cwd: ROOT, maxBuffer: 64 * 1024 * 1024 }).toString('utf8') : L.srcOf(file, which === 'head' ? 'before' : 'after'));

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
CREATE TABLE pending_orders (id SERIAL PRIMARY KEY, content TEXT, status VARCHAR(20), result JSONB, processed_at TIMESTAMP, is_deleted BOOLEAN DEFAULT false);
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
    const src = srcAt('server.js', which), W = await L.makeDb(schema), app = L.fakeApp(), cfg = {};
    const parts = [L.fn(src, 'adminOnly'), L.fn(src, 'handleAdminErr'), L.fn(src, 'normDateSafe'), L.fn(src, 'extractFeatures'), L.fn(src, 'matchItemToPricing'), L.fn(src, 'matchSettlementItemExact'), L.fn(src, 'settleDisplayCalc') || '', L.fn(src, 'buildPriceMapFor'), L.fn(src, 'settlementCalcForPartner'), L.fn(src, 'shipExceptForSettle') || '',
        L.route(src, 'get', '/api/settlements'), L.route(src, 'post', '/api/agent-office/settlement-ocr-save'), L.route(src, 'get', '/api/settlements/box-count'), L.route(src, 'get', '/api/settlements/total-unpaid'), 'return { settlementCalcForPartner };'];
    const api = L.load(['app', 'pool', 'authMiddleware', 'writeAudit', 'adminActor', 'console', 'SHIPEX', 'naverCfgGet'], [app, W.pool, (q, r, nx) => nx(), async () => { }, () => ({ id: 1 }), { log() { }, error() { } }, SX, async k => cfg[k] || null], parts.join('\n'));
    const CEO = { id: 1, name: '대표', role: 'admin', position: '대표' };
    W.get = async url => { try { const r = await app.call('GET', url, { user: CEO }); return [r.code, r.body]; } catch (e) { return ['THROW', e.message]; } };
    W.calc = (p, items, d, opt) => api.settlementCalcForPartner(p, items, d, opt).then(r => r, e => ({ THROW: e.message }));
    // 확인표 저장(화면 [저장하기]와 같은 라우트): 계산 결과를 확인 대기 지시로 넣고 저장 → 그날 그 거래처 정산 줄을 돌려줌
    W.save = async (p, d, calc) => { const id = (await W.q(`INSERT INTO pending_orders (content, status, result) VALUES ('정산', '질문', $1) RETURNING id`, [JSON.stringify({ type: 'settlement_ocr_confirm', candidates: { [p]: calc } })]))[0].id; let r; try { r = await app.call('POST', '/api/agent-office/settlement-ocr-save', { user: CEO, body: { order_id: id, partner: p, date: d } }); } catch (e) { return { THROW: e.message }; } const rows = await W.q(`SELECT amount, items, is_paid FROM settlements WHERE partner = $1 AND date::text = $2 ORDER BY id`, [p, d]); return { code: r.code, n: rows.length, amount: rows[0] ? Number(rows[0].amount) : null, items: rows[0] ? rows[0].items : null, paid: rows[0] ? rows[0].is_paid : null }; };
    W.cfg = cfg;
    return W;
}
async function server() {
    console.log('③ server.js 실코드(고치기 전 = git HEAD · 뒤 = 작업 트리)');
    const hasUnpaid = /app\.get\('\/api\/settlements\/total-unpaid'/.test(srcAt('server.js', 'after'));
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

// ⑤ 정산 이미지 창 2개(지시 글 표식 「[택배예외:안성]」 · 줄 이름 끝 「 [라벨]」 · 저장 = 종류별 바꿔 넣기) — 'head' = 지금 배포판(git HEAD) · 'after' = 작업 트리
async function twoImages() {
    console.log('⑤ 정산 이미지 창 2개');
    ok(SX.tagOf('정산관리에 올려줘 [택배예외:안성]') === '안성' && SX.tagOf('[택배예외 : 안성] 올려줘') === '안성' && SX.tagOf('정산관리에 올려줘') === '' && SX.tagOf('[택배예외:]') === '' && SX.tagOf(null) === '' && SX.tagOf('[택배예외:열한글자가넘는아주긴라벨]') === '' && SX.tagText('안성') === '[택배예외:안성]', '지시 글 표식 읽기(없음·빈 라벨·긴 라벨 = 표식 아님)');
    const N = (n, q, p) => ({ name: n, qty: q, price: p, subtotal: p * q });
    const m0 = SX.mergeKept([N(P4, 5, 1), N(P5, 1, 1)], [N(P4, 100, 14500), N(P5, 7, 20000)]);
    ok(m0.kept === 0 && eq(m0.items, [N(P4, 100, 14500), N(P5, 7, 20000)]) && SX.mergeKept([], [N(P4, 1, 1)]).kept === 0 && SX.mergeKept(null, [N(P4, 1, 1)]).kept === 0, '예외 줄이 어디에도 없으면 = 올린 줄 그대로(종전 덮어쓰기와 같은 값)');
    const m1 = SX.mergeKept([N(P4, 100, 14500), N(P5, 7, 20000)], [N(X4, 28, 15500), N(X8, 20, 16000)]);
    ok(m1.kept === 2 && m1.keptNormal === 2 && eq(m1.items.map(x => [x.name, x.qty]), [[P4, 100], [P5, 7], [X4, 28], [X8, 20]]), '안성 그림 저장 = 일반 줄 그대로 + 안성 줄(일반 먼저 · 예외 뒤)');
    const m2 = SX.mergeKept(m1.items, [N(P4, 90, 14500)]);
    ok(m2.kept === 2 && m2.keptEx === 2 && eq(m2.items.map(x => [x.name, x.qty]), [[P4, 90], [X4, 28], [X8, 20]]), '일반 그림 다시 저장 = 일반 줄만 바뀌고(옛 일반 줄은 통째로 교체) 안성 줄 그대로');
    const m3 = SX.mergeKept(m2.items, [N(X4, 30, 15500)]);
    ok(eq(m3.items.map(x => [x.name, x.qty]), [[P4, 90], [X4, 30]]), '안성 그림 다시 저장 = 안성 줄만 통째로 교체(일반 그대로)');
    const m4 = SX.mergeKept(m2.items, [N(P4, 1, 14500), N(X4, 2, 15500)]);
    ok(m4.kept === 0 && eq(m4.items.map(x => [x.name, x.qty]), [[P4, 1], [X4, 2]]), '두 종류가 다 든 확인표 저장 = 전부 교체');

    const IMG_N = [{ name: P4, qty: 100 }, { name: P8, qty: 40 }, { name: P5, qty: 7 }], IMG_X = [{ name: P4, qty: 28 }, { name: '효돈 ' + P8, qty: 20 }];
    const withGot = `INSERT INTO ship_except (ship_date, partner, label, items) VALUES ('2026-12-10', '${HY}', '안성', '${J([{ name: P4, add: 1200, carry: 0, want: 1200, got: 28 }, { name: P8, add: 400, carry: 0, want: 400, got: 21 }])}');`;
    // (가) 예외가 얽히지 않은 DB = 지금 배포판과 같음(확인표 계산 · 저장 결과)
    for (const [t, schema] of [['예외 단가 없음', SCHEMA_OLD + EX_COLS + SEED(false)], ['예외 단가 있음 · 실적·표식 없음', SCHEMA_OLD + EX_COLS + SEED(true)]]) {
        const h = await world('head', schema), a = await world('after', schema);
        const ch = await h.calc(HY, IMG_N, '2026-12-08'), ca = await a.calc(HY, IMG_N, '2026-12-08');
        ok(!ca.THROW && eq(ch, ca), `${t} · 일반 그림 확인표 = 배포판과 JSON 같음`, [ch.THROW, ca.THROW]);
        const sh = await h.save(HY, '2026-12-08', ch), sa = await a.save(HY, '2026-12-08', ca);
        ok(sa.code === 200 && eq(sh, sa) && sa.n === 1, `${t} · 이미 있는 정산에 다시 저장(덮어쓰기) = 배포판과 저장 값 같음`, [sh, sa]);
        const dh = await h.calc(DS, [{ name: '노지 황금향 / 상품 및 과수: 선물용 - 3kg', qty: 4 }], '2026-12-08', undefined), da = await a.calc(DS, [{ name: '노지 황금향 / 상품 및 과수: 선물용 - 3kg', qty: 4 }], '2026-12-08', { exLabel: '안성' });
        ok(eq(dh, da), `${t} · 예외 단가가 없는 거래처(대성)는 표식이 있어도 종전 계산`);
    }
    // (나) 안성 그림(지시 글 표식)
    {
        const a = await world('after', SCHEMA_OLD + EX_COLS + SEED(true) + withGot);
        const cx = await a.calc(HY, IMG_X, '2026-12-10', { exLabel: '안성' });
        ok(eq(cx.rows.map(r => [r.matched, r.qty, r.price, r.subtotal]), [[X4, 28, 15500, 434000], [X8, 20, 16000, 320000]]) && cx.total === 754000 && cx.unmatched.length === 0 && cx.except.mode === 'image' && cx.except.only === true, '안성 그림 = 줄 전부 「품목 [안성]」·예외 단가 15,500·16,000(품목 이름에 아무것도 안 붙여 올려도)', cx.rows);
        ok(eq(cx.except.applied, [{ name: P4, got: 28, moved: 28, price: 15500 }, { name: P8, got: 21, moved: 20, price: 16000 }]), '확인표 재료 = 최종발주 실적(28·21)과 그림 수(28·20) 나란히(다르면 화면이 주황으로)', cx.except.applied);
        ok(!cx.except_missing && cx.catalog.some(x => x.name === X4 && x.price === 15500), '안성 그림에는 「안 올라왔어요」 경고 없음 · 품목 고르기 목록에 예외 줄');
        const cu = await a.calc(HY, [{ name: P5, qty: 3 }, { name: '모르는 품목', qty: 1 }], '2026-12-10', { exLabel: '안성' });
        ok(cu.rows.every(r => r.matched === null && r.price === null && r.except === true) && cu.unmatched.length === 2 && cu.except.only === true && cu.except.applied.length === 0, '안성 그림인데 예외 단가가 없는 품목·모르는 품목 = 가격 없는 줄(일반 단가로 조용히 안 잡음 · 사람이 매칭)', cu.rows);
        // 일반 그림 확인표(같은 날 · 실적 있음 · 안성 줄 아직 없음) = 「안성 그림이 아직 안 올라왔어요」
        a.cfg.ship_except = { settle_mode: 'separate' };
        const cn = await a.calc(HY, IMG_N, '2026-12-10');
        ok(eq(cn.rows.map(r => [r.matched, r.qty, r.price]), [[P4, 100, 14500], [P8, 40, 14300], [P5, 7, 20000]]) && !cn.except && cn.except_missing && cn.except_missing.label === '안성' && eq(cn.except_missing.got, [{ name: P4, got: 28 }, { name: P8, got: 21 }]), '일반 그림(설정 separate) = 일반 단가 그대로 + 「안성 그림이 아직 안 올라왔어요 · 실적 28·21」 재료', [cn.rows, cn.except_missing]);
        // 저장: 일반 → 안성 → 일반 다시 → 안성 다시(어느 쪽도 서로 안 덮음)
        const s1 = await a.save(HY, '2026-12-10', cn);
        ok(s1.code === 200 && s1.n === 1 && eq(s1.items.map(x => [x.name, x.qty, x.price]), [[P4, 100, 14500], [P8, 40, 14300], [P5, 7, 20000]]) && s1.amount === 100 * 14500 + 40 * 14300 + 7 * 20000, '① 일반 그림 저장 = 일반 줄 3개');
        const cx2 = await a.calc(HY, IMG_X, '2026-12-10', { exLabel: '안성' });
        ok(cx2.existing && cx2.existing.normal_rows === 3 && cx2.existing.ex_rows === 0, '안성 확인표 = 이미 있는 정산의 일반 줄 3개를 알고 있음(화면 글 「안성 줄만 바꿔 넣고 일반 줄 3개는 그대로」)', cx2.existing);
        const s2 = await a.save(HY, '2026-12-10', cx2);
        ok(s2.n === 1 && eq(s2.items.map(x => [x.name, x.qty, x.price]), [[P4, 100, 14500], [P8, 40, 14300], [P5, 7, 20000], [X4, 28, 15500], [X8, 20, 16000]]) && s2.amount === s1.amount + 754000, '② 안성 그림 저장 = 일반 줄 그대로 + 안성 줄 2개 · 합계 = 일반 + 754,000', s2);
        const cn2 = await a.calc(HY, [{ name: P4, qty: 90 }, { name: P5, qty: 7 }], '2026-12-10');
        ok(!cn2.except_missing && cn2.existing.ex_rows === 2, '③ 일반 그림을 다시 올림 = 안성 줄이 이미 있으니 경고 없음 · 「일반 줄만 바꿔 넣고 택배예외 줄 2개는 그대로」 재료', cn2.existing);
        const s3 = await a.save(HY, '2026-12-10', cn2);
        ok(eq(s3.items.map(x => [x.name, x.qty]), [[P4, 90], [P5, 7], [X4, 28], [X8, 20]]) && s3.amount === 90 * 14500 + 7 * 20000 + 754000, '③ 저장 = 일반 줄만 통째로 바뀜(8kg 일반 줄 빠짐) · 안성 줄 그대로', s3);
        const s4 = await a.save(HY, '2026-12-10', await a.calc(HY, [{ name: P4, qty: 30 }], '2026-12-10', { exLabel: '안성' }));
        ok(eq(s4.items.map(x => [x.name, x.qty]), [[P4, 90], [P5, 7], [X4, 30]]) && s4.amount === 90 * 14500 + 7 * 20000 + 30 * 15500, '④ 안성 그림을 다시 올림 = 안성 줄만 통째로 바뀜 · 일반 그대로', s4);
        const list = (await a.get('/api/settlements?month=2026-12'))[1].find(r => r.date === '2026-12-10' && r.partner === HY), box = (await a.get('/api/settlements/box-count?date=2026-12-10'))[1];
        ok(Number(list.amount) === s4.amount && (list.items.find(i => i.name === X4) || {}).price === 15500 && box.hyodon === 97, '저장된 정산 = 목록에서 안성 줄 15,500 유지 · 택배비 박스 수 97(일반 90 + 7 · 안성 30 안 셈)', [list.amount, box]);
        // 입금 표시 유지
        await a.db.exec(`UPDATE settlements SET is_paid = true, paid_at = '2026-12-11 01:00:00' WHERE partner = '${HY}' AND date = '2026-12-10'`);
        const s5 = await a.save(HY, '2026-12-10', await a.calc(HY, [{ name: P4, qty: 31 }], '2026-12-10', { exLabel: '안성' }));
        ok(s5.paid === true && eq(s5.items.map(x => [x.name, x.qty]), [[P4, 90], [P5, 7], [X4, 31]]), '입금 표시가 된 날에 안성 그림을 다시 저장해도 입금 표시·일반 줄 그대로');
        // 순서를 바꿔: 안성 먼저 → 일반 나중
        const s6 = await a.save(HY, '2026-12-12', await a.calc(HY, IMG_X, '2026-12-12', { exLabel: '안성' })), s7 = await a.save(HY, '2026-12-12', await a.calc(HY, IMG_N, '2026-12-12'));
        ok(eq(s6.items.map(x => x.name), [X4, X8]) && eq(s7.items.map(x => [x.name, x.qty]), [[P4, 100], [P8, 40], [P5, 7], [X4, 28], [X8, 20]]), '안성 먼저 → 일반 나중에 올려도 같은 결과(일반 줄 앞 · 안성 줄 뒤)', [s6.items, s7.items]);
    }
    // (다) 표식 없이 줄 이름 끝 「 [안성]」(창구가 붙여 올린 그림) = 설정과 무관하게 그 줄만 예외 줄
    {
        const a = await world('after', SCHEMA_OLD + EX_COLS + SEED(true));
        for (const mode of [undefined, 'merged', 'none', 'separate']) { a.cfg.ship_except = mode ? { settle_mode: mode } : undefined;
            const c = await a.calc(HY, [{ name: P4, qty: 100 }, { name: P4 + ' [안성]', qty: 28 }, { name: '효돈 ' + P8 + ' [안성]', qty: 20 }], '2026-12-08');
            ok(eq(c.rows.map(r => [r.matched, r.qty, r.price]), [[P4, 100, 14500], [X4, 28, 15500], [X8, 20, 16000]]) && c.except.mode === 'tail' && c.except.only === false, `줄 이름 끝 「 [안성]」 = 그 줄만 예외 줄(설정 ${mode || '없음'})`, c.rows); }
        a.cfg.ship_except = undefined;
        const c2 = await a.calc(HY, [{ name: P4 + ' 안성', qty: 5 }], '2026-12-08');
        ok(c2.rows[0].matched === P4 && c2.rows[0].price === 14500, '설정이 separate 가 아니면 이름 속 「안성」 글자만으로는 예외 줄이 아님(끝 대괄호 꼴만)', c2.rows);
        const d = await a.calc(DS, [{ name: '노지 황금향 / 상품 및 과수: 선물용 - 3kg [안성]', qty: 2 }], '2026-12-08');
        ok(d.rows[0].price === 21000 && !d.except, '예외 단가가 없는 거래처의 「 [안성]」 줄 = 종전대로 일반 단가(오류 없음)', d.rows);
    }
    // (라) 점검 지적: 안성 그림에 못 맞춘 줄·일반 이름으로 손 매칭한 줄이 있어도 효돈 일반 줄을 지우지 않음 · 빈 목록 · 입금 표시
    {
        const a = await world('after', SCHEMA_OLD + EX_COLS + SEED(true));
        const sN = await a.save(HY, '2026-12-11', await a.calc(HY, IMG_N, '2026-12-11'));
        const keepN = sN.items.map(x => [x.name, x.qty, x.price, x.subtotal]), sumN = sN.amount;
        // ① 못 맞춘 줄이 섞인 안성 그림을 그대로 저장
        const cu = await a.calc(HY, [{ name: P4, qty: 28 }, { name: '모르는 품목', qty: 3 }], '2026-12-11', { exLabel: '안성' });
        ok(cu.catalog.length > 0 && cu.catalog.every(x => SX.isExName(x.name)), '안성 그림의 손 매칭 목록 = 예외 줄만(일반 이름 없음)', cu.catalog);
        const s1 = await a.save(HY, '2026-12-11', cu);
        ok(eq(s1.items.slice(0, 3).map(x => [x.name, x.qty, x.price, x.subtotal]), keepN) && eq(s1.items.slice(3).map(x => [x.name, x.qty, x.price]), [[X4, 28, 15500], ['모르는 품목 [안성]', 3, 0]]) && s1.amount === sumN + 28 * 15500, '못 맞춘 줄이 있는 안성 그림 저장 = 효돈 일반 줄 글자·금액 그대로 · 못 맞춘 줄은 「원래 글 [안성]」 0원(예외 종류)', s1);
        // ② 사람이 확인표에서 일반 이름·일반 단가로 손 매칭한 줄(옛 화면·직접 요청 포함)
        const ch = await a.calc(HY, [{ name: P4, qty: 28 }, { name: P8, qty: 20 }], '2026-12-11', { exLabel: '안성' });
        ch.rows[1] = Object.assign({}, ch.rows[1], { matched: P8, price: 14300, subtotal: 20 * 14300 });
        const s2 = await a.save(HY, '2026-12-11', ch);
        ok(eq(s2.items.slice(0, 3).map(x => [x.name, x.qty, x.price, x.subtotal]), keepN) && eq(s2.items.slice(3).map(x => x.name), [X4, X8]) && s2.items.length === 5, '일반 이름으로 손 매칭한 줄이 있어도 = 효돈 일반 줄 그대로 · 그 줄은 「품목 [안성]」으로 저장(일반 종류로 안 셈)', s2.items);
        // ③ 입금 표시가 있는 날
        await a.db.exec(`UPDATE settlements SET is_paid = true WHERE partner = '${HY}' AND date = '2026-12-11'`);
        const cp = await a.calc(HY, [{ name: P4, qty: 30 }], '2026-12-11', { exLabel: '안성' }), cq = await a.calc(HY, IMG_N, '2026-12-11');
        ok(cp.existing.paid === true && cq.existing.paid === true, '이미 입금 표시된 날(예외 줄이 얽힘) = 확인표에 paid 재료(화면이 「금액이 달라져요」를 알림)', [cp.existing, cq.existing]);
        const s3 = await a.save(HY, '2026-12-11', cp);
        ok(s3.paid === true && eq(s3.items.slice(0, 3).map(x => [x.name, x.qty, x.price, x.subtotal]), keepN), '저장해도 입금 표시를 저절로 풀지 않음 · 일반 줄 그대로');
        // ④ 빈 목록 = 지금 배포판과 같은 저장 값(옛 줄을 남기지 않음) · 예외가 얽히지 않은 날에는 paid 재료 없음
        ok(eq(SX.mergeKept([{ name: P4, qty: 1 }, { name: X4, qty: 2 }], []), { items: [], kept: 0, keptEx: 0, keptNormal: 0 }), 'mergeKept 빈 목록 = 그대로 덮음(옛 줄 0개 남김)');
        const h = await world('head', SCHEMA_OLD + EX_COLS + SEED(true)), b = await world('after', SCHEMA_OLD + EX_COLS + SEED(true));
        const e1 = await h.save(HY, '2026-12-09', { rows: [], total: 0 }), e2 = await b.save(HY, '2026-12-09', { rows: [], total: 0 });
        ok(eq(e1, e2), '빈 줄 확인표 저장 = 배포판과 같은 결과', [e1, e2]);
        await b.db.exec(`UPDATE settlements SET is_paid = true WHERE partner = '${HY}' AND date = '2026-12-08'`); await h.db.exec(`UPDATE settlements SET is_paid = true WHERE partner = '${HY}' AND date = '2026-12-08'`);
        const p1 = await h.calc(HY, IMG_N, '2026-12-08'), p2 = await b.calc(HY, IMG_N, '2026-12-08');
        ok(eq(p1, p2) && !('paid' in (p2.existing || {})), '예외가 얽히지 않은 입금 표시 날 = 확인표 응답이 배포판과 같음(paid 칸 없음)', p2.existing);
        ok(eq(SX.asExItems([{ name: P4, qty: 1 }], ''), [{ name: P4, qty: 1 }]) && eq(SX.asExItems([{ name: P4, qty: 1 }, { name: X8, qty: 2 }, { name: '글', qty: 3 }], '안성').map(x => x.name), [X4, X8, '글 [안성]']), 'asExItems = 라벨 없으면 그대로 · 있으면 전부 「품목 [라벨]」(이미 붙은 줄은 두 번 안 붙임)');
    }
    // 화면·연결 줄
    const ad = L.norm(fs.readFileSync(path.join(ROOT, 'public/ao-desk.js'), 'utf8')), ap = L.norm(fs.readFileSync(path.join(ROOT, 'public/app.js'), 'utf8')), sv = L.norm(fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8'));
    ok(/id="desk-settle-ex" hidden>/.test(ad) && /S\.settleEx = \{ partner: p, label: lab, tag: '\[택배예외:' \+ lab \+ '\]' \}/.test(ad) && /if \(!p\) \{ S\.settleEx = null; b\.hidden = true; return; \}/.test(ad), '메뉴 「정산 이미지(택배예외)」 = 기본 숨김 · 예외 단가가 든 주에만 보임 · 지시 글에 표식을 실음');
    ok(/const exLabel = SHIPEX\.tagOf\(order && order\.content\);/.test(sv) && /settlementCalcForPartner\(p, readItems, dateStr, exLabel \? \{ exLabel \} : undefined\)/.test(sv) && (sv.match(/SHIPEX\.mergeKept\(/g) || []).length === 2 && (sv.match(/SHIPEX\.asExItems\(/g) || []).length === 2, '서버 = 지시 글 표식을 확인표 계산에 넘김 · 저장 두 길(확인표 창·채팅 「응」) 모두 종류별 바꿔 넣기');
    ok(/id="ao-settle-exmiss"/.test(ap) && /그림이 아직 안 올라왔어요/.test(ap) && /줄만 바꿔 넣고 일반 줄/.test(ap) && /일반 줄만 바꿔 넣고 택배예외 줄/.test(ap) && /'<strong>저장하면 덮어씁니다<\/strong>\.'/.test(ap), '확인표 화면 글 = 안성 그림 안 올라옴 경고 · 종류별 바꿔 넣기 안내 · 그 밖은 종전 「저장하면 덮어씁니다」');
}

function others() {
    console.log('④ 화면·세미·계산서(같은 규칙)');
    const appSrc = L.norm(fs.readFileSync(path.join(ROOT, 'public/app.js'), 'utf8')), line = appSrc.split('\n').find(x => x.startsWith('function cjBoxQty('));
    const cjBoxQty = L.load([], [], line + '\nreturn cjBoxQty;');
    const cases = [[{ name: P4, qty: 100 }, { name: X4, qty: 28 }, { name: P5, qty: 7 }], [{ name: P4, qty: 3 }], [], null, [{ name: P4 }, null, { qty: 2 }]];
    ok(cases.every(c => cjBoxQty(c) === SX.cjQty(c)) && cjBoxQty(cases[0]) === 107, '화면 cjBoxQty = 서버 cjQty 와 같은 값(예외 줄 안 셈)');
    ok(appSrc.split('cjBoxQty(items)').length - 1 === 5 && appSrc.split('cjBoxQty(items) * 3100').length - 1 === 3 && !/items\.reduce\(\(sum, item\) => sum \+ \(item\.qty \|\| 0\), 0\) \* 3100/.test(appSrc) && !/const boxCount = items\.reduce/.test(appSrc), '화면의 택배비 계산 4곳이 모두 cjBoxQty 를 씀(옛 식 0)');
    const headLines = L.norm(srcAt('public/app.js', 'before')).split('\n'), newLines = appSrc.split('\n'), hs = new Set(headLines), ns = new Set(newLines);
    const added = newLines.filter(l => !hs.has(l)), gone = headLines.filter(l => !ns.has(l));
    ok(added.length > 0 && added.every(l => /cjBoxQty|#1383|exNote|exMiss|paidNote|exOnly|exShort|exDiff|exImg|exLab|dupHow|c\.except|c\.existing|ao-settle-ex|택배예외/.test(l)) && gone.every(l => /items\.reduce\(\(sum, item\) => sum \+ \(item\.qty \|\| 0\), 0\)|^    return `\$\{dupWarn\}\$\{warn\}$|정산이 이미 있습니다 \(\$\{c\.existing\.amount\.toLocaleString\(\)\}원\)\. <strong>저장하면 덮어씁니다<\/strong>\./.test(l)) && gone.length <= 8, 'app.js = 새 줄은 전부 택배비 박스 수·예외 단가 읽기 줄·확인표 안내 · 사라진 줄은 옛 박스 수 식과 확인표 안내 글 한 줄뿐(매칭·송장변환 구간 무접촉)', [added.length, gone.length, added.filter(l => !/cjBoxQty|#1383|exNote|exMiss|paidNote|exOnly|exShort|exDiff|exImg|exLab|dupHow|c\.except|c\.existing|ao-settle-ex|택배예외/.test(l)).map(l => l.slice(0, 80)), gone.map(l => l.slice(0, 80))]);
    const semi = require(path.join(ROOT, 'agents/세미.js'));
    ok(typeof semi._fetchSettlements === 'function', '세미 모듈이 불러짐(ship-except 연결 뒤에도)');
    const semiSrc = L.norm(fs.readFileSync(path.join(ROOT, 'agents/세미.js'), 'utf8')), tax = L.norm(fs.readFileSync(path.join(ROOT, 'tax-invoices.js'), 'utf8'));
    ok(/\? s \+ SHIPEX\.cjQty\(r\.items\) : s, 0\);/.test(semiSrc) && /\$\{SHIPEX\.PRICING_ITEMS_EX_SQL\} FROM pricing p/.test(semiSrc) && /boxes \+= require\('\.\/ship-except\.js'\)\.cjQty\(r\.items \|\| \[\]\);/.test(tax), '세미(박스 수·단가 맵)·계산서 발행현황(박스 수)이 같은 도우미를 씀');
}

(async () => {
    pure(); await sql(); await server(); await twoImages(); others();
    end();
})().catch(e => { console.error('검증 실패:', e); process.exit(1); });
