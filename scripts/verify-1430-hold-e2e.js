// #1428·#1429·#1430 끝-끝 가짜 검증 — 08~09 보류 줄: 수집 → 이력 화면 → [오늘/내일 발송] 실클릭 → 발주확인·취소 판정 · 이름·번호 검색 · 종전 화면 무회귀
//   🔴 실DB·실서버·네이버·쿠팡·카페24·알리고·텔레그램 0 · DB = 이 PC 메모리 PGlite(지금판·HEAD판 따로) · 가짜 주문·번호만
//   server.js 의 진짜 코드(최상위 함수 전부 + 필요한 상수 + 이력 조회·후채움·수기 발송 route)를 떼어 가짜 중계서버·카페24·발송 함수로 돌림
//   화면 = 진짜 public/index.html·app.js·CSS 를 가짜 서버(포트 3461)로 띄워 Playwright 실클릭(confirm 창 수락 · 재렌더 뒤 selector 다시 찾음)
//   실행: PGLITE_DIR=<@electric-sql/pglite 폴더> node scripts/verify-1430-hold-e2e.js   (안 주면 ~/.akkome/pglite · PORT 기본 3461)
'use strict';
const fs = require('fs'), path = require('path'), os = require('os'), { execSync } = require('child_process');
const ROOT = path.join(__dirname, '..');
const PORT = Number(process.env.PORT || 3461);
const PGDIR = process.env.PGLITE_DIR || path.join(os.homedir(), '.akkome', 'pglite');
if (!fs.existsSync(path.join(PGDIR, 'node_modules', '@electric-sql', 'pglite'))) { console.log('PGLITE_DIR 필요 — ' + PGDIR); process.exit(2); }
if (process.env.RENDER || process.env.DATABASE_URL_FORCE) { console.log('Render·실DB 환경에선 안 돌림'); process.exit(2); }
const { PGlite } = require(path.join(PGDIR, 'node_modules', '@electric-sql', 'pglite'));
const REAL_KN = require(path.join(ROOT, 'kakao-notify.js'));
const SHIP = require(path.join(ROOT, 'shipping-schedule.js'));

let pass = 0, fail = 0; const fails = [];
const ok = (c, m, d) => { c ? pass++ : (fail++, fails.push(m)); console.log((c ? '  ✅ ' : '  ❌ ') + m + (c || d === undefined ? '' : ' — ' + JSON.stringify(d).slice(0, 700))); return !!c; };
const J = x => JSON.stringify(x);
const sleep = ms => new Promise(r => setTimeout(r, ms));

const svNow = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8').replace(/\r\n/g, '\n');
const svHead = execSync('git show HEAD:server.js', { cwd: ROOT, maxBuffer: 64 * 1024 * 1024 }).toString('utf8').replace(/\r\n/g, '\n');

// ── server.js 최상위 문장 나누기 ──────────────────────────────────────────
const START = /^(async\s+function[\s*]|function[\s*]|const\s|let\s|var\s|class\s|app\.|module\.|process\.|if\s*\(|for\s*\(|try\s*\{|while\s*\(|\(async|\(\(|;|[A-Za-z_$][\w$]*(\.[\w$]+)*\s*(\(|=[^=>]))/;
function chunksOf(src) {
    const lines = src.split('\n'), starts = [];
    lines.forEach((l, i) => { if (START.test(l)) starts.push(i); });
    return starts.map((s, k) => ({ line: s + 1, head: lines[s], text: lines.slice(s, k + 1 < starts.length ? starts[k + 1] : lines.length).join('\n') }));
}
const CONSTS = ['_telCache', 'NLOG_DEFAULT_DAYS', 'nlogFmtTel', 'NLOG_WHO_UPSERT', 'naverConfirmIsAlready', 'COUPANG_ORDERSHEETS_PATH', 'COUPANG_ACK_PATH',
    'NAVER_BIZ_LABEL', '_naverBizCfg', '_naverBizRelay', '_naverBizIds', '_naverBizAlertAt', 'naverIs4xx', 'EXPERIENCE_PRODUCTS_DEFAULT', 'CONFIRMNEED_PENDING_KEY',
    '_nameTail', 'naverKstIso', '_kakaoStallAt', '_expProductsCache', '_expIdsCache', '_ordersBusy'].concat((process.env.V1430_CONSTS || '').split(',').filter(Boolean));
const ROUTES = ["app.get('/api/agent-office/notify-logs',", "app.post('/api/agent-office/notify-logs/enrich',", "app.post('/api/agent-office/kakao-notify-logs/:id/manual-send',"];
function buildCode(sv) {
    const parts = [], names = new Set();
    for (const c of chunksOf(sv)) {
        const fm = c.head.match(/^(?:async\s+)?function\s*\*?\s*([\w$]+)/);
        if (fm) { parts.push(c.text); names.add(fm[1]); continue; }
        const cm = c.head.match(/^(?:const|let|var)\s+([\w$]+)\s*=/);
        if (cm && CONSTS.includes(cm[1])) { parts.push(c.text); continue; }
        // 짧고 바깥 세상을 안 건드리는 상수(정규식·숫자·글·작은 화살표 함수·빈 Map/Set)는 저절로 실음
        if (cm && c.text.length < 600) {
            const rhs = c.head.replace(/^(?:const|let|var)\s+[\w$]+\s*=\s*/, '');
            const safe = /^(\/[^/*]|\d|'|"|new (Map|Set)\(\)|(async\s+)?\([^)]*\)\s*=>|(async\s+)?[\w$]+\s*=>)/.test(rhs) || (/^[\[{]/.test(rhs) && !/[\w$]\s*\(/.test(c.text.replace(/\/\/.*$/gm, '')));
            if (safe) { parts.push(c.text); continue; }
        }
        if (ROUTES.some(r => c.head.startsWith(r))) parts.push(c.text);
    }
    const ret = ['collectKakaoNotify', 'collectCafe24Notify', 'collectCoupangNotify', 'loadShippingHolidayInfo'].filter(n => names.has(n));
    return '"use strict_off";\n' + parts.join('\n') + '\nreturn { ' + ret.join(', ') + ' };';
}

// ── 가짜 바깥 세상(판매처·발송) ──────────────────────────────────────────
const kstIso = (ymd, hm) => new Date(Date.parse(ymd + 'T' + hm + ':00+09:00')).toISOString();
const TODAY = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);   // 오늘(KST)
const dowToday = new Date(TODAY + 'T00:00:00Z').getUTCDay();
const SAT = (() => { const d = new Date(TODAY + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() - ((dowToday + 1) % 7 || 7)); return d.toISOString().slice(0, 10); })();   // 지난 토요일
const NV_ROWS = {
    // key: [시각, 주문자, 받는 분, 받는 분 번호, 주문자 번호, 상품, 옵션]
    '2026121100000001': [TODAY, '08:10', '김가람', '박보람', '010-1234-5678', '010-1111-2222', '고당도 타이벡감귤', '가정용 - 5kg(중대과 L이상)'],
    '2026121100000002': [TODAY, '08:11', '이나래', '이나래', '010-2000-0002', '010-3000-0002', '고당도 타이벡감귤', '가정용 - 3kg(로얄과 2S~M)'],
    '2026121100000003': [TODAY, '08:12', '정다운', '정다운', '010-2000-0003', '010-3000-0003', '노지 황금향', '가정용 - 10kg'],
    '2026121100000004': [TODAY, '08:15', '최바다', '최바다', '010-2000-0004', '010-3000-0004', '고당도 타이벡감귤', '선물용 - 3kg'],
    '2026121100000005': [TODAY, '08:20', '한소리', '한소리', '010-2000-0005', '010-3000-0005', '고당도 타이벡감귤', '가정용 - 5kg'],
    '2026121100000006': [TODAY, '08:25', '오하늘', '오하늘', '010-2000-0006', '010-3000-0006', '산하홍', '가정용 - 3kg'],
    '2026121100000007': [TODAY, '09:05', '윤구름', '윤구름', '010-2000-0007', '010-3000-0007', '고당도 타이벡감귤', '가정용 - 5kg'],
    '2026121100000008': [SAT, '08:10', '서토요', '서토요', '010-2000-0008', '010-3000-0008', '고당도 타이벡감귤', '가정용 - 5kg'],
    '2026121100000009': [TODAY, '08:30', '강선물', '강선물', '010-9***-7***', '010-9***-7***', '고당도 타이벡감귤', '선물용 - 3kg'],
    '2026121100000010': [TODAY, '08:40', '문휴무', '문휴무', '010-2000-0010', '010-3000-0010', '고당도 타이벡감귤', '가정용 - 5kg'],
    '2026121100000012': [TODAY, '08:50', '안이미', '안이미', '010-2000-0012', '010-3000-0012', '고당도 타이벡감귤', '가정용 - 5kg'],
    '2026121100000011': [TODAY, '08:45', '백폰폭', '백폰폭', '010-2000-0011', '010-3000-0011', '고당도 타이벡감귤', '가정용 - 5kg'],
};
const BIZ_ROWS = {
    '2026121199990001': [TODAY, '08:11', '장직영', '장받음', '010-2000-0101', '010-3000-0101', '고당도 타이벡감귤', '가정용 - 5kg'],
    '2026121199990003': [TODAY, '08:18', '차직실', '차직실', '010-2000-0103', '010-3000-0103', '고당도 타이벡감귤', '가정용 - 5kg'],
    '2026121199990002': [TODAY, '08:14', '조취소', '조취소', '010-2000-0102', '010-3000-0102', '고당도 타이벡감귤', '가정용 - 3kg'],
};
const CP_ROWS = {   // orderId: [시각, 주문자, 받는 분, 주문자 안심번호, 받는 분 안심번호, 옵션, 박스들(ACCEPT), INSTRUCT 박스]
    '9100001': [TODAY, '08:10', '이쿠팡', '최받음', '0502-3333-4444', '0502-7777-8888', '타이벡감귤 가정용 5kg', ['501', '502'], ['503']],
    '9100002': [TODAY, '08:12', '나오늘', '나오늘', '0502-3333-0002', '0502-7777-0002', '타이벡감귤 가정용 3kg', ['511'], []],
    '9100003': [TODAY, '08:13', '도취소', '도취소', '0502-3333-0003', '0502-7777-0003', '타이벡감귤 가정용 3kg', ['521'], []],
    '9100004': [TODAY, '09:05', '라아홉', '라아홉', '0502-3333-0004', '0502-7777-0004', '타이벡감귤 가정용 5kg', ['541'], []],
    '9100005': [TODAY, '08:16', '마거절', '마거절', '0502-3333-0005', '0502-7777-0005', '타이벡감귤 가정용 5kg', ['551'], []],
};
const C24_ROWS = {   // order_id: [시각, 주문자, 번호, 상품, 옵션]
    '20261211-0000001': [TODAY, '08:10', '구자사', '010-4000-0001', '고당도 타이벡감귤', '상품 선택=가정용 5kg'],
    '20261211-0000002': [TODAY, '08:12', '누오늘', '010-4000-0002', '고당도 타이벡감귤', '상품 선택=가정용 3kg'],
    '20261211-0000003': [TODAY, '08:14', '두취소', '010-4000-0003', '고당도 타이벡감귤', '상품 선택=가정용 3kg'],
    '20261211-0000004': [TODAY, '09:05', '루아홉', '010-4000-0004', '고당도 타이벡감귤', '상품 선택=가정용 5kg'],
};

function makeWorld(label) {
    const S = { sends: [], nvConfirm: [], cpAck: [], tele: [], nvFail400: new Set(), nvAlready: new Set(), cpAckFail: new Set(), nvState: {}, cpCancel: new Set(), c24Claim: new Set(), calls: [] };
    const nvDetail = (id) => {
        const biz = !!BIZ_ROWS[id], r = NV_ROWS[id] || BIZ_ROWS[id]; if (!r) return null;
        const st = S.nvState[id] || {};
        return { productOrder: { productOrderId: id, productId: '1111', productName: r[6], productOption: r[7], productOrderStatus: st.status || 'PAYED', placeOrderStatus: 'NOT_YET',
            ...(st.claimType ? { claimType: st.claimType, claimStatus: st.claimStatus } : {}), shippingAddress: { name: r[3], tel1: r[4] }, shippingMemo: '' },
            order: { ordererName: r[2], ordererTel: r[5], paymentDate: kstIso(r[0], r[1]), orderDate: kstIso(r[0], r[1]) }, _biz: biz };
    };
    const naverRelay = {
        configured: () => true,
        relayHealth: async () => ({ ok: true, biz_keys_set: true }),
        callNaver: async (req) => {
            const p = String(req.path || ''), store = req.store === 'biz' ? 'biz' : 'main';
            S.calls.push({ kind: 'naver', method: req.method, path: p, store });
            if (/last-changed-statuses$/.test(p)) {
                const rows = store === 'biz' ? BIZ_ROWS : NV_ROWS;
                return { data: { data: { lastChangeStatuses: Object.keys(rows).map(id => ({ productOrderId: id, lastChangedType: 'PAYED' })) } } };
            }
            if (/product-orders\/query$/.test(p)) return { data: { data: (req.body.productOrderIds || []).map(nvDetail).filter(Boolean) } };
            if (/product-orders\/confirm$/.test(p)) {
                const ids = (req.body.productOrderIds || []).map(String);
                S.nvConfirm.push({ store, ids });
                if (ids.some(id => S.nvFail400.has(id))) { const e = new Error('가짜 400 발주확인 거절'); e.status = 400; e.data = { message: '가짜 400' }; throw e; }
                return { data: { successProductOrderInfos: ids.filter(id => !S.nvAlready.has(id)).map(id => ({ productOrderId: id })), failProductOrderInfos: ids.filter(id => S.nvAlready.has(id)).map(id => ({ productOrderId: id, code: '104443', message: '이미 발주확인 된 주문입니다' })) } };
            }
            throw new Error('가짜 중계서버: 모르는 네이버 길 ' + p);
        },
        callCoupang: async (req) => {
            const p = String(req.path || '');
            S.calls.push({ kind: 'coupang', method: req.method, path: p, status: req.query && req.query.status });
            if (/ordersheets$/.test(p) && String(req.method).toUpperCase() === 'GET') {
                const want = req.query.status, out = [];
                for (const [id, r] of Object.entries(CP_ROWS)) {
                    const mk = (box, status) => ({ orderId: Number(id), shipmentBoxId: Number(box), status, paidAt: kstIso(r[0], r[1]), orderedAt: kstIso(r[0], r[1]),
                        orderer: { name: r[2], safeNumber: r[3] }, receiver: { name: r[3 - 1 + 1] === r[3] ? r[3] : r[3], safeNumber: r[5], receiverNumber: r[5] },
                        orderItems: [{ vendorItemName: r[6], sellerProductName: r[6], shippingCount: 1, holdCountForCancel: 0, cancelCount: S.cpCancel.has(id) ? 1 : 0 }], parcelPrintMessage: '' });
                    if (want === 'ACCEPT') r[7].forEach(b => out.push(mk(b, 'ACCEPT')));
                    if (want === 'INSTRUCT') r[8].forEach(b => out.push(mk(b, 'INSTRUCT')));
                }
                out.forEach(s => { s.receiver.name = CP_ROWS[String(s.orderId)][3]; });
                return { data: out, nextToken: '' };
            }
            if (/acknowledgement$/.test(p)) {
                const boxes = (req.body.shipmentBoxIds || []).map(String);
                S.cpAck.push(boxes);
                return { data: { responseList: boxes.map(b => S.cpAckFail.has(b) ? { shipmentBoxId: Number(b), succeed: false, resultCode: 'FAKE', resultMessage: '가짜 거절' } : { shipmentBoxId: Number(b), succeed: true }) } };
            }
            throw new Error('가짜 중계서버: 모르는 쿠팡 길 ' + p);
        },
    };
    const c24Order = (id) => {
        const r = C24_ROWS[id]; const claimed = S.c24Claim.has(id);
        return { order_id: id, order_date: kstIso(r[0], r[1]), payment_date: kstIso(r[0], r[1]), buyer: { name: r[2], cellphone: r[3] },
            items: [{ order_status: claimed ? 'C40' : 'N20', claim_code: claimed ? 'C1' : '', product_name: r[4], option_value: r[5] }] };
    };
    const cafe24 = { apiGet: async (p, q) => { S.calls.push({ kind: 'cafe24', path: p }); if (q && q.order_id) return { orders: C24_ROWS[q.order_id] ? [c24Order(q.order_id)] : [] }; return { orders: Object.keys(C24_ROWS).map(c24Order) }; } };
    const fakeSend = (fn) => async (a) => { S.sends.push({ fn, receiver: a.receiver, message: a.message }); return { mode: 'real', status: 'sent', error: null }; };
    const kakaoNotify = Object.assign({}, REAL_KN, { switchOn: () => true, configured: () => true, sendAlimtalk: fakeSend('alimtalk'), sendLms: fakeSend('lms'), setCfgReader: () => {} });
    return { label, S, naverRelay, cafe24, kakaoNotify };
}

async function bootWorld(label, sv) {
    const W = makeWorld(label);
    const db = new PGlite();
    const pre = await db.query(`SELECT count(*)::int n FROM information_schema.tables WHERE table_schema='public'`);
    if (pre.rows[0].n !== 0) throw new Error('빈 메모리 DB 가 아니에요 — 멈춤');
    // 진짜 initDB 의 CREATE·ALTER 문을 그대로(값 끼움 없는 것만) · 실패는 셈만
    const ini = sv.slice(sv.indexOf('async function initDB'), sv.indexOf('\n}\n', sv.indexOf('async function initDB')));
    let ddlOk = 0, ddlFail = 0;
    for (const m of ini.matchAll(/pool\.query\(\s*`([\s\S]*?)`/g)) { const q = m[1]; if (q.includes('${') || !/^\s*(CREATE|ALTER)/i.test(q)) continue; try { await db.exec(q); ddlOk++; } catch (_) { ddlFail++; } }
    const need = ['kakao_notify_log', 'lms_guide_log', 'agent_office_config', 'bot_products', 'shipping_holidays'];
    const have = (await db.query(`SELECT table_name FROM information_schema.tables WHERE table_schema='public'`)).rows.map(r => r.table_name);
    for (const t of need) if (!have.includes(t)) throw new Error(label + ': 표 ' + t + ' 를 못 만듦');
    W.db = db; W.ddl = { ok: ddlOk, fail: ddlFail, notify_who: have.includes('notify_who') };
    const pool = { query: async (sql, params) => { const r = await db.query(sql, params || []); const rows = r.rows || []; return { rows, rowCount: rows.length ? rows.length : (r.affectedRows || 0) }; }, connect: async () => ({ query: (a, b) => pool.query(a, b), release() {} }) };
    W.pool = pool;
    const routes = {};
    const app = { get: (p, ...f) => { routes['GET ' + p] = f[f.length - 1]; }, post: (p, ...f) => { routes['POST ' + p] = f[f.length - 1]; }, put() {}, patch() {}, delete() {}, use() {} };
    const missing = new Set();
    const deps = {
        pool, app, naverRelay: W.naverRelay, cafe24: W.cafe24, kakaoNotify: W.kakaoNotify, shippingSchedule: SHIP,
        authMiddleware: (q, s, n) => n(), adminOnly: (q, s, n) => n(), ownerOnly: (q, s, n) => n(),
        notifyTelegram: async (t) => { W.S.tele.push(String(t)); return true; }, ownerSms: { alert: async (k, t) => { W.S.tele.push(String(t)); return true; }, also: async () => 'off', on: async () => false, direct: async () => false },   /* #1452 대표 문자 꺼짐 꼴 = 종전 텔레그램과 같음 */ writeAudit: async () => {}, createNotification: async () => {},
        handleAdminErr: (res, e) => { console.log('    [' + label + ' handleAdminErr] ' + String((e && e.stack) || e).slice(0, 300)); res.status(e.status || 500).json({ error: String(e.message || e) }); },
        console: { log() {}, error() {}, warn() {}, info() {} },
    };
    const D = new Proxy(deps, {
        has: (t, k) => typeof k === 'string',
        get: (t, k) => { if (k === Symbol.unscopables) return undefined; if (k in t) return t[k]; if (k in globalThis) return globalThis[k]; if (building) { loadMiss.add(String(k)); return new Proxy(function () {}, { get: (a, b) => b === Symbol.toPrimitive ? () => '' : undefined }); } missing.add(String(k)); throw new ReferenceError('FAKE_MISSING ' + String(k)); },
        set: (t, k, v) => { t[k] = v; return true; },
    });
    const code = buildCode(sv);
    const fn = new Function('D', 'with (D) { return (function () {\n' + code + '\n})(); }');
    let building = true; const loadMiss = new Set(); W.fns = fn(D); building = false; W.routes = routes; W.missing = missing; W.loadMiss = loadMiss;
    for (const r of ROUTES) { const key = (r.startsWith('app.get') ? 'GET ' : 'POST ') + r.match(/'([^']+)'/)[1]; if (!routes[key]) throw new Error(label + ': route 를 못 뗌 ' + key); }
    await pool.query(`INSERT INTO agent_office_config (key, value) VALUES ('notify_channel_mode', $1::jsonb), ('naver_biz_store', $2::jsonb) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
        [J({ c24: 'live', cp: 'live' }), J({ enabled: true })]);
    return W;
}
const callRoute = async (W, key, req) => { let code = 200, body = null; const res = { status(c) { code = c; return this; }, json(b) { body = b; return this; } };
    await W.routes[key](Object.assign({ params: {}, query: {}, body: {}, user: { id: 1, role: 'admin', name: '대표' }, headers: {} }, req), res); return { code, body }; };
const logRows = async (W) => (await W.pool.query(`SELECT order_key, product_name, receiver_masked, message, mode, status, error, confirm_status, confirm_error,
    (confirmed_at IS NOT NULL) AS has_cat, to_char(order_at, 'YYYY-MM-DD HH24:MI') AS oat, cp_name, cp_tel FROM kakao_notify_log ORDER BY order_key`)).rows;

(async () => {
    console.log('준비 — 오늘(KST) ' + TODAY + ' (요일 ' + '일월화수목금토'[dowToday] + ') · 지난 토요일 ' + SAT);
    if (!SHIP.isShipDay(new Date(TODAY + 'T00:00:00Z'), new Set())) { console.log('오늘이 출고일이 아니라 08시 보류 시나리오가 성립 안 함 — 출고일에 다시 돌려 주세요'); process.exit(2); }
    const NOW = await bootWorld('지금', svNow), HEAD = await bootWorld('HEAD', svHead);
    console.log('  표 만들기 = 지금 ' + J(NOW.ddl) + ' · HEAD ' + J(HEAD.ddl));

    // ════ ① 수집 ════
    console.log('\n① 수집 — 스토어·직영몰·쿠팡·자사몰 08시대 / 09:05 / 토요일 08시 / 선물하기');
    const runCollect = async (W) => { const out = {}; for (const f of ['collectKakaoNotify', 'collectCafe24Notify', 'collectCoupangNotify']) { try { out[f] = await W.fns[f](); } catch (e) { out[f] = '오류 ' + String(e.stack || e).slice(0, 400); } } return out; };
    const rN = await runCollect(NOW), rH = await runCollect(HEAD);
    console.log('    지금: ' + J(rN)); console.log('    HEAD: ' + J(rH));
    ok(NOW.missing.size === 0 && HEAD.missing.size === 0, '뗀 코드가 모르는 이름 0(가짜 틀 빠짐 없음)', [...NOW.missing, ...HEAD.missing]);
    ok(!Object.values(rN).some(v => /^오류/.test(v)), '지금판 수집 세 갈래 오류 없음', rN);
    const rowsN = await logRows(NOW), rowsH = await logRows(HEAD), by = Object.fromEntries(rowsN.map(r => [r.order_key, r]));
    const HOLD_NV = ['2026121100000001', '2026121100000002', '2026121100000003', '2026121100000004', '2026121100000005', '2026121100000006', '2026121100000010', '2026121100000011', '2026121100000012', '2026121199990001', '2026121199990002', '2026121199990003'];
    const HOLD_CP = ['cp:9100001', 'cp:9100002', 'cp:9100003', 'cp:9100005'], HOLD_C24 = ['c24:20261211-0000001', 'c24:20261211-0000002', 'c24:20261211-0000003'];
    ok(HOLD_NV.every(k => by[k] && by[k].status === 'hold-0809' && by[k].confirm_status === 'manual-needed'), '네이버 스토어·직영몰 08시대 = hold-0809 · 발주확인 manual-needed', HOLD_NV.map(k => [k, by[k] && by[k].status, by[k] && by[k].confirm_status]));
    ok(HOLD_CP.concat(HOLD_C24).every(k => by[k] && by[k].status === 'hold-0809' && by[k].confirm_status === 'none'), '쿠팡·자사몰 08시대 = hold-0809 · 발주확인 none', HOLD_CP.concat(HOLD_C24).map(k => [k, by[k] && by[k].status, by[k] && by[k].confirm_status]));
    ok(by['2026121100000007'] && by['2026121100000007'].status === 'sent' && by['2026121100000007'].confirm_status === 'confirmed', '네이버 09:05 = 보류 없이 발송 + 자동 발주확인', by['2026121100000007']);
    ok(by['cp:9100004'] && by['cp:9100004'].status === 'sent' && by['cp:9100004'].confirm_status === 'confirmed' && by['c24:20261211-0000004'] && by['c24:20261211-0000004'].status === 'sent', '쿠팡·자사몰 09:05 = 보류 없이 발송(쿠팡 자동 발주확인)', [by['cp:9100004'], by['c24:20261211-0000004']]);
    ok(by['2026121100000008'] && by['2026121100000008'].status === 'sent' && by['2026121100000008'].confirm_status === 'confirmed', '토요일(발송 없는 날) 08:10 주문 = 보류 안 됨(발송·발주확인)', by['2026121100000008']);
    ok(by['2026121100000009'] && by['2026121100000009'].status === 'gift-masked' && by['2026121100000009'].confirm_status === 'none', '08시대 선물하기(번호 가림) = gift-masked', by['2026121100000009']);
    ok(J(NOW.S.nvConfirm) === J([{ store: 'main', ids: ['2026121100000007', '2026121100000008'] }]) && J(NOW.S.cpAck) === J([['541']]), '수집 때 발주확인 호출 = 09:05·토요일 네이버 1번 + 쿠팡 09:05 박스만', [NOW.S.nvConfirm, NOW.S.cpAck]);
    ok(J(rowsN) === J(rowsH), '수집 결과 기록 = HEAD 와 같음(전 줄·전 칸)', rowsN.filter((r, i) => J(r) !== J(rowsH[i])).slice(0, 3));
    ok(J(NOW.S.sends) === J(HEAD.S.sends) && J(NOW.S.nvConfirm) === J(HEAD.S.nvConfirm) && J(NOW.S.cpAck) === J(HEAD.S.cpAck) && J(NOW.S.tele) === J(HEAD.S.tele), '수집 때 보낸 것·발주확인·텔레그램 = HEAD 와 같음', [NOW.S.sends.length, HEAD.S.sends.length, NOW.S.tele, HEAD.S.tele]);
    const who = (await NOW.pool.query(`SELECT order_key, buyer_name, recv_name, recv_masked FROM notify_who ORDER BY order_key`)).rows, wb = Object.fromEntries(who.map(r => [r.order_key, r]));
    ok(wb['2026121100000001'] && wb['2026121100000001'].buyer_name === '김가람' && wb['2026121100000001'].recv_name === '박보람' && /^010\*+5678$/.test(wb['2026121100000001'].recv_masked || '')
        && wb['cp:9100001'] && wb['cp:9100001'].recv_name === '최받음' && wb['c24:20261211-0000001'] && wb['c24:20261211-0000001'].buyer_name === '구자사', '곁표 notify_who 에 보류 줄 이름·받는 분 번호(가린 꼴만)', [wb['2026121100000001'], wb['cp:9100001'], wb['c24:20261211-0000001']]);
    ok(who.every(r => !/\d{4}-?\d{4}$/.test(String(r.recv_masked || '').replace(/\*/g, 'x')) || /\*/.test(r.recv_masked)), '곁표에 원번호 저장 0(전부 가린 꼴)', who.map(r => r.recv_masked));

    // ════ ⑨-a 이력 조회 응답 무회귀(같은 가짜 자료 · HEAD 서버 코드와 대조) ════
    console.log('\n⑨-a 이력 조회 응답 = HEAD 와 같음(필터·채널·날짜)');
    const DROP = new Set(['k_id', 'l_id', 'k_at', 'l_at', 'confirmed_at']);
    const norm = (b, keysOf) => J({ total: b && b.total, summary: b && b.summary, rows: ((b && b.rows) || []).map(r => Object.fromEntries(Object.keys(keysOf || r).filter(k => !DROP.has(k)).sort().map(k => [k, r[k] instanceof Date ? r[k].toISOString() : r[k]]))) });
    let same = 0, diff = [];
    for (const filter of ['all', 'issue', 'pending']) for (const ch of ['all', 'naver', 'cp', 'c24']) for (const ranged of [true, false]) for (const fast of ['1', '']) {
        const query = { filter, ch, limit: '100', offset: '0', ...(fast ? { fast } : {}), ...(ranged ? { from: TODAY, to: TODAY } : {}) };
        const a = await callRoute(HEAD, 'GET /api/agent-office/notify-logs', { query }), b = await callRoute(NOW, 'GET /api/agent-office/notify-logs', { query });
        const keys = (a.body && a.body.rows && a.body.rows[0]) || null;
        const nb = b.body ? Object.assign({}, b.body, { rows: (b.body.rows || []).map(r => keys ? Object.fromEntries(Object.keys(keys).map(k => [k, r[k]])) : r) }) : b.body;
        const ah = Object.assign({}, a.body || {}), bh = Object.assign({}, nb || {}); delete ah.rows; delete bh.rows; delete ah.summary; delete bh.summary; delete ah.total; delete bh.total;
        const eq = a.code === b.code && norm(a.body, keys) === norm(nb, keys) && J(Object.keys(ah).sort()) === J(Object.keys(bh).sort());
        eq ? same++ : diff.push({ query, a: a.code, b: b.code });
    }
    ok(diff.length === 0, '조회 48가지(필터 3 × 채널 4 × 날짜 유무 × 빠른 표시 유무) 전부 같음 · ' + same + '/48', diff.slice(0, 4));
    { const q = { filter: 'all', ch: 'all', from: TODAY, to: TODAY, q: '타이벡' }; const a = await callRoute(HEAD, 'GET /api/agent-office/notify-logs', { query: q }), b = await callRoute(NOW, 'GET /api/agent-office/notify-logs', { query: q });
        const ka = (a.body.rows || []).map(r => r.order_key).sort(), kb = (b.body.rows || []).map(r => r.order_key).sort();
        ok(ka.length > 0 && ka.every(k => kb.includes(k)), '종전 검색(품목명 「타이벡」)에 찾히던 줄은 지금도 전부 찾힘(' + ka.length + ' → ' + kb.length + ')', { ka, kb }); }

    // ════ 화면 ════
    const express = require('express');
    let CUR = HEAD;
    const srvApp = express(); srvApp.use(express.json());
    const USER = { id: 1, username: 'owner', name: '대표', role: 'admin' };
    srvApp.get('/api/auth/me', (q, s) => s.json(USER));
    const wrap = (key) => async (req, res) => { try { await CUR.routes[key](Object.assign(req, { user: USER }), res); } catch (e) { res.status(500).json({ error: String(e.message || e) }); } };
    srvApp.get('/api/agent-office/notify-logs', wrap('GET /api/agent-office/notify-logs'));
    srvApp.post('/api/agent-office/notify-logs/enrich', wrap('POST /api/agent-office/notify-logs/enrich'));
    srvApp.post('/api/agent-office/kakao-notify-logs/:id/manual-send', wrap('POST /api/agent-office/kakao-notify-logs/:id/manual-send'));
    const otherApi = [];
    srvApp.get('/api/schedules', (q, s) => s.json([]));
    srvApp.all(/^\/api\//, (q, s) => { otherApi.push(q.method + ' ' + q.path); s.json({}); });
    srvApp.use(express.static(path.join(ROOT, 'public')));
    const httpSrv = await new Promise((res, rej) => { const h = srvApp.listen(PORT, () => res(h)); h.on('error', rej); });
    const BASE = 'http://localhost:' + PORT;
    const { chromium } = require('playwright'); const br = await chromium.launch();
    const bootNoise = [];
    const TOKEN = 'fake.' + Buffer.from(J({ id: 1, role: 'admin', exp: 9999999999 })).toString('base64') + '.sig';
    async function openNotify(vp, touch) {
        const ctx = await br.newContext({ viewport: vp || { width: 1400, height: 950 }, hasTouch: !!touch, isMobile: !!touch });
        await ctx.addInitScript(([t, u]) => { localStorage.setItem('jwt_token', t); localStorage.setItem('jwt_user', u);
            window.__toasts = []; const _ob = () => new MutationObserver(ms => { for (const m of ms) for (const n of m.addedNodes) if (n.classList && n.classList.contains('toast-message')) window.__toasts.push(n.textContent); }).observe(document.body, { childList: true });
            if (document.body) _ob(); else document.addEventListener('DOMContentLoaded', _ob); }, [TOKEN, J(USER)]);
        const pg = await ctx.newPage(); const errs = [], cerr = [];
        pg.on('pageerror', e => errs.push(String(e.message).slice(0, 200))); pg.on('console', m => { if (m.type() === 'error') cerr.push(m.text().slice(0, 200)); }); pg.on('dialog', d => d.accept());
        await pg.goto(BASE + '/', { waitUntil: 'domcontentloaded' }); await pg.waitForTimeout(2500);
        bootNoise.push(...cerr.splice(0), ...errs.splice(0).map(x => '[pageerror] ' + x));   // 부팅 때 가짜 서버 빈 응답 탓 오류는 따로(문의 관리 화면 전 · 이 검증 대상 밖)
        const nav = pg.locator('a.nav-item[data-page="inquiry"]').first();
        if (!touch && await nav.isVisible().catch(() => false)) await nav.click();
        else await pg.evaluate(() => window.switchPage && window.switchPage('inquiry'));
        await pg.waitForTimeout(800);
        const tb = pg.locator('#inquiry-tab-btn-notify'); await tb.scrollIntoViewIfNeeded(); touch ? await tb.tap() : await tb.click();
        await pg.waitForSelector('#notify-log-list tr[data-okey], #notify-log-list', { timeout: 20000 }); await pg.waitForTimeout(1500);
        return { ctx, pg, errs, cerr };
    }
    const readList = (pg) => pg.evaluate(() => ({
        summary: (document.getElementById('notify-log-summary') || {}).textContent || '',
        rows: [...document.querySelectorAll('#notify-log-list tr[data-okey]')].map(tr => ({ k: tr.getAttribute('data-okey'), t: tr.innerText.replace(/\s+/g, ' ').trim() })),
        empty: (document.getElementById('notify-log-list') || {}).innerText || '' }));
    const settle = async (pg) => { await pg.waitForTimeout(400); await pg.waitForLoadState('networkidle').catch(() => {}); await pg.waitForTimeout(600); };
    const setSel = async (pg, id, v) => { await pg.selectOption('#' + id, v); await settle(pg); };

    // ⑨-b 화면 무회귀 — 같은 자료를 HEAD 서버 코드 / 지금 서버 코드로 띄워 표·집계 글 대조(앱 화면 파일은 지금 것)
    console.log('\n⑨-b 화면(필터·채널·당일 집계) = HEAD 서버로 띄운 것과 같음');
    const shots = {};
    for (const W of [HEAD, NOW]) {
        CUR = W; const { ctx, pg, errs, cerr } = await openNotify();
        const out = []; out.push(['기본', await readList(pg)]);
        for (const f of ['issue', 'pending', 'all']) { await setSel(pg, 'notify-log-filter', f); out.push(['필터 ' + f, await readList(pg)]); }
        for (const c of ['naver', 'cp', 'c24', 'all']) { await setSel(pg, 'notify-log-ch', c); out.push(['채널 ' + c, await readList(pg)]); }
        await pg.locator('#btn-notify-log-week').click(); await settle(pg); out.push(['최근 7일', await readList(pg)]);
        await pg.locator('#btn-notify-log-today').click(); await settle(pg); out.push(['오늘', await readList(pg)]);
        shots[W.label] = { out, errs: errs.slice(), cerr: cerr.slice() }; await ctx.close();
    }
    const strip = t => t.replace(/\d{1,2}:\d{2}(:\d{2})?/g, 'HH:MM');
    const dv = shots['지금'].out.map((x, i) => [x[0], J(x[1]).length, strip(J(x[1])) === strip(J(shots.HEAD.out[i][1]))]).filter(x => !x[2]);
    ok(dv.length === 0, '화면 표·요약 글 ' + shots['지금'].out.length + '가지 = HEAD 서버와 같음(기본·필터 3·채널 4·기간 2)', dv);
    ok(shots['지금'].out[0][1].rows.length >= 20, '기본 화면에 오늘 줄이 그려짐(' + shots['지금'].out[0][1].rows.length + '줄)', shots['지금'].out[0][1].summary);
    ok(J(shots['지금'].errs) === J(shots.HEAD.errs) && shots['지금'].errs.length === 0, '화면 오류(pageerror) 0 · HEAD 와 같음', [shots['지금'].errs, shots.HEAD.errs]);
    const cerrN = shots['지금'].cerr.filter(t => !/Failed to load resource|favicon/i.test(t));
    ok(cerrN.length === 0, '콘솔 오류 0(가짜 서버의 빈 응답 404 제외)', shots['지금'].cerr.slice(0, 5));

    // ⑧ 검색
    console.log('\n⑧ 검색 — 주문자·받는 분 이름 · 번호 꼴 · 안심번호 · 뒤 4자리 · 품목명 · 없는 이름 · 비우기');
    CUR = NOW;
    { const { ctx, pg, errs } = await openNotify();
        const base = await readList(pg);
        const search = async (q) => { const box = pg.locator('#notify-log-q'); await box.fill(q); await pg.locator('#btn-notify-log-search').click(); await settle(pg); return (await readList(pg)); };
        const cases = [['김가람', '2026121100000001', '주문자 이름'], ['박보람', '2026121100000001', '받는 분 이름'], ['010-1234-5678', '2026121100000001', '받는 분 번호 하이픈'], ['01012345678', '2026121100000001', '받는 분 번호 숫자만 11자리'],
            ['0502-7777-8888', 'cp:9100001', '쿠팡 받는 분 안심번호'], ['8888', 'cp:9100001', '뒤 4자리'], ['최받음', 'cp:9100001', '쿠팡 받는 분 이름'], ['이쿠팡', 'cp:9100001', '쿠팡 주문자 이름'], ['구자사', 'c24:20261211-0000001', '자사몰 주문자 이름'],
            ['장받음', '2026121199990001', '직영몰 받는 분 이름'], ['산하홍', '2026121100000006', '품목명']];
        for (const [q, want, what] of cases) { const r = await search(q); ok(r.rows.some(x => x.k === want), what + ' 「' + q + '」 → ' + want + ' 찾힘(' + r.rows.length + '줄)', r.rows.map(x => x.k)); }
        { const r = await search('없는이름가나'); ok(r.rows.length === 0, '없는 이름 = 0줄', r.rows.map(x => x.k)); }
        { await pg.locator('#notify-log-q').fill(''); await pg.locator('#btn-notify-log-search').click(); await settle(pg); const r = await readList(pg);
            ok(J(r.rows.map(x => x.k)) === J(base.rows.map(x => x.k)), '검색을 비우고 [조회] = 처음 목록(' + r.rows.length + '줄)', [r.rows.length, base.rows.length]); }
        ok(errs.length === 0, '검색 중 화면 오류 0', errs); await ctx.close(); }

    // ②~⑦ 클릭
    console.log('\n②~⑦ 보류 줄 [오늘/내일 발송] 실클릭');
    // 누르는 시점의 판매처 상태(수집 뒤 바뀜)
    NOW.S.nvState['2026121100000004'] = { status: 'PAYED', claimType: 'CANCEL', claimStatus: 'CANCEL_REQUEST' };   // 취소 요청
    NOW.S.nvState['2026121199990002'] = { status: 'CANCELED' };                                                     // 직영몰 취소 완료
    NOW.S.nvState['2026121100000005'] = { status: 'DELIVERING' };                                                   // 이미 발송처리(취소 아님)
    NOW.S.nvState['2026121100000006'] = { status: 'PAYED', claimType: 'CANCEL', claimStatus: 'CANCEL_REJECT' };    // 취소 요청 거절 = 정상
    NOW.S.cpCancel.add('9100003'); NOW.S.c24Claim.add('20261211-0000003');
    NOW.S.nvFail400.add('2026121100000003'); NOW.S.nvFail400.add('2026121199990003'); NOW.S.nvAlready.add('2026121100000012'); NOW.S.cpAckFail.add('551');
    const rowOf = async (k) => (await NOW.pool.query(`SELECT status, mode, message, confirm_status, confirm_error, (confirmed_at IS NOT NULL) AS has_cat FROM kakao_notify_log WHERE order_key=$1`, [k])).rows[0] || {};
    const expShip = async (day) => { const h = await NOW.fns.loadShippingHolidayInfo(); return SHIP.computeShipping(Date.now(), h.set, h.reasons, { forceDay: day, arriveOff: h.arriveOff }).text; };
    async function clickHold(pg, key, day, touch) {
        const sel = '#notify-log-list tr[data-okey="' + key + '"]';
        const btn = pg.locator(sel + ' button', { hasText: day === 'today' ? '오늘 발송' : '내일 발송' }).first();
        if (!(await btn.count())) return { missing: true, status: 0, toasts: [], tr: null, sends: [], nv: [], cp: [] };
        await btn.scrollIntoViewIfNeeded();
        const s0 = NOW.S.sends.length, n0 = NOW.S.nvConfirm.length, c0 = NOW.S.cpAck.length;
        await pg.evaluate(() => { window.__toasts = []; });
        const resp = pg.waitForResponse(r => /manual-send$/.test(r.url()), { timeout: 20000 });
        touch ? await btn.tap() : await btn.click();
        const rr = await resp; const status = rr.status();
        await settle(pg); await pg.waitForTimeout(500);
        const toasts = await pg.evaluate(() => window.__toasts.slice().map(t => t.replace(/^✓ /, '✅ ')));   // #1538-F5: 화면 글 ✅ → ✓ (기대값은 옛 꼴 그대로 비교)
        const tr = await pg.evaluate((s) => { const t = document.querySelector(s); return t ? { text: t.innerText.replace(/\s+/g, ' ').trim(), btns: [...t.querySelectorAll('button')].map(b => b.textContent.trim()).filter(x => /발송으로 안내|내일 발송/.test(x)) } : null; }, sel);
        return { status, toasts, tr, sends: NOW.S.sends.slice(s0), nv: NOW.S.nvConfirm.slice(n0), cp: NOW.S.cpAck.slice(c0) };
    }
    const { ctx, pg, errs } = await openNotify();
    const SUN = await expShip('tomorrow');
    console.log('    「내일 발송」 안내 글(휴무 없음) = ' + SUN);
    { const h = await NOW.fns.loadShippingHolidayInfo(); const d = new Date(TODAY + 'T00:00:00Z');   // 기대값 = 오늘(KST) 다음 날부터 토요일·발송휴무일을 건너뛴 첫 날(어느 요일에 돌려도 맞게)
        do d.setUTCDate(d.getUTCDate() + 1); while (d.getUTCDay() === 6 || (h.set && h.set.has(d.toISOString().slice(0, 10))));
        const dw = '일월화수목금토'[d.getUTCDay()];
        ok(SUN.includes(dw + '요일') || SUN.includes(dw + ')'), '「내일」 = 다음 출고일(' + d.toISOString().slice(0, 10) + ' ' + dw + ')', SUN); }
    { const FRI = SHIP.computeShipping(Date.parse('2026-12-11T10:00:00+09:00'), new Set(), new Map(), { forceDay: 'tomorrow' }).text;   // 고정 날짜 = 12/11(금)
        ok(/일\)|일요일/.test(FRI), '금요일 「내일」 = 토요일 건너뛰고 일요일(고정 12/11)', FRI); }
    // ③ 내일 · 스토어
    { const r = await clickHold(pg, '2026121100000001', 'tomorrow'); const row = await rowOf('2026121100000001');
        ok(r.status === 200 && r.sends.length === 1 && r.sends[0].fn === 'alimtalk' && r.sends[0].message.includes(SUN), '③ 스토어 「내일」 = 알림톡 1번 · 글 = 다음 출고일(' + SUN + ')', r);
        ok(J(r.nv) === J([{ store: 'main', ids: ['2026121100000001'] }]) && r.cp.length === 0, '③ 스토어 발주확인 호출 1번(스토어 열쇠)', r.nv);
        ok(row.status === 'sent' && row.confirm_status === 'confirmed' && row.has_cat, '③ 줄 = sent · confirmed · 시각', row);
        ok(J(r.toasts) === J(['✅ 알림톡 발송 완료 · 발주확인도 처리했어요(스토어 · 배송준비로 넘어감)']), '③ 토스트 = 「✅ 알림톡 발송 완료 · 발주확인도 처리했어요(스토어 · 배송준비로 넘어감)」', r.toasts);
        ok(r.tr && r.tr.btns.length === 0, '③ 그 줄 단추 사라짐(재렌더 뒤)', r.tr); }
    // ③ 내일 · 직영몰
    { const r = await clickHold(pg, '2026121199990001', 'tomorrow'); const row = await rowOf('2026121199990001');
        ok(r.status === 200 && J(r.nv) === J([{ store: 'biz', ids: ['2026121199990001'] }]) && row.confirm_status === 'confirmed' && J(r.toasts) === J(['✅ 알림톡 발송 완료 · 발주확인도 처리했어요(직영몰 · 배송준비로 넘어감)']), '③ 직영몰 「내일」 = 발주확인 1번(store biz) · confirmed · 토스트 「✅ 알림톡 발송 완료 · 발주확인도 처리했어요(직영몰 · 배송준비로 넘어감)」', [r.nv, row.confirm_status, r.toasts]); }
    // ③ 내일 · 쿠팡
    { const r = await clickHold(pg, 'cp:9100001', 'tomorrow'); const row = await rowOf('cp:9100001');
        ok(r.status === 200 && r.sends.length === 1 && r.sends[0].fn === 'lms' && r.sends[0].message.includes(SUN), '③ 쿠팡 「내일」 = 문자 1번 · 글 = 다음 출고일', r.sends);
        ok(J(r.cp) === J([['501', '502']]) && r.nv.length === 0 && row.confirm_status === 'confirmed' && J(r.toasts) === J(['✅ 문자(LMS) 발송 완료 · 발주확인도 처리했어요(쿠팡 · 상품준비중으로 넘어감)']), '③ 쿠팡 발주확인 = 결제완료(ACCEPT) 박스 501·502 만(상품준비중 503 빠짐) · confirmed · 토스트 「✅ 문자(LMS) 발송 완료 · 발주확인도 처리했어요(쿠팡 · 상품준비중으로 넘어감)」', [r.cp, row.confirm_status, r.toasts]); }
    // ④ 오늘
    { const r = await clickHold(pg, '2026121100000002', 'today'); const row = await rowOf('2026121100000002'), TD = await expShip('today');
        ok(r.status === 200 && r.sends.length === 1 && r.sends[0].message.includes(TD) && r.nv.length === 0 && r.cp.length === 0 && row.status === 'sent' && row.confirm_status === 'manual-needed' && J(r.toasts) === J(['✅ 알림톡 발송 완료']),
            '④ 스토어 「오늘」 = 알림만 · 발주확인 호출 0 · 줄 confirm = 종전 값(manual-needed) · 토스트 종전 글', [r, row]); }
    { const r = await clickHold(pg, 'cp:9100002', 'today'); const row = await rowOf('cp:9100002');
        ok(r.status === 200 && r.sends.length === 1 && r.cp.length === 0 && r.nv.length === 0 && row.status === 'sent' && row.confirm_status === 'none' && J(r.toasts) === J(['✅ 문자(LMS) 발송 완료']), '④ 쿠팡 「오늘」 = 문자만 · 발주확인 0 · confirm = 종전 값(none) · 토스트 종전 글', [r, row]); }
    // ⑤ 자사몰
    { const r1 = await clickHold(pg, 'c24:20261211-0000001', 'tomorrow'), r2 = await clickHold(pg, 'c24:20261211-0000002', 'today');
        const a = await rowOf('c24:20261211-0000001'), b = await rowOf('c24:20261211-0000002');
        ok(r1.status === 200 && r2.status === 200 && r1.sends.length === 1 && r2.sends.length === 1 && r1.sends[0].fn === 'alimtalk' && r1.nv.length + r1.cp.length + r2.nv.length + r2.cp.length === 0
            && a.confirm_status === 'none' && b.confirm_status === 'none' && a.status === 'sent' && b.status === 'sent' && r1.sends[0].message.includes(SUN) && J(r1.toasts) === J(['✅ 알림톡 발송 완료']) && J(r2.toasts) === J(['✅ 알림톡 발송 완료']), '⑤ 자사몰 「내일」·「오늘」 = 알림톡만 · 발주확인 0 · confirm none · 토스트 종전 글', [r1, r2, a, b]); }
    // ⑥ 발주확인 거절
    { const r = await clickHold(pg, '2026121100000003', 'tomorrow'); const row = await rowOf('2026121100000003');
        ok(r.status === 200 && r.sends.length === 1 && row.status === 'sent' && row.confirm_status === 'failed' && /400|거절/.test(row.confirm_error || '') && r.toasts.length === 1 && r.toasts[0].startsWith('✅ 알림톡 발송 완료 · 알림은 나갔지만 발주확인은 안 됐어요 — ') && /스마트스토어센터/.test(r.toasts[0]), '⑥ 스토어 발주확인 400 = 알림 sent · failed · 토스트 「' + (r.toasts[0] || '') + '」', [row, r.toasts]); }
    { const r = await clickHold(pg, '2026121199990003', 'tomorrow'); const row = await rowOf('2026121199990003');
        ok(r.status === 200 && r.sends.length === 1 && J(r.nv) === J([{ store: 'biz', ids: ['2026121199990003'] }]) && row.confirm_status === 'failed' && r.toasts.length === 1 && r.toasts[0].startsWith('✅ 알림톡 발송 완료 · 알림은 나갔지만 발주확인은 안 됐어요 — ') && /직영몰/.test(r.toasts[0]), '⑥ 직영몰 발주확인 400 = failed · 토스트 「' + (r.toasts[0] || '') + '」', [row, r.toasts]); }
    { const r = await clickHold(pg, '2026121100000012', 'tomorrow'); const row = await rowOf('2026121100000012');
        ok(r.status === 200 && r.sends.length === 1 && row.status === 'sent' && row.confirm_status === 'already' && J(r.toasts) === J(['✅ 알림톡 발송 완료 · 발주확인은 이미 돼 있는 주문이에요']), '⑥ 이미 발주확인된 주문(104443) = already · 토스트 「알림톡 발송 완료 · 발주확인은 이미 돼 있는 주문이에요」', [row, r.toasts]); }
    { const r = await clickHold(pg, 'cp:9100005', 'tomorrow'); const row = await rowOf('cp:9100005');
        ok(r.status === 200 && J(r.cp) === J([['551']]) && row.status === 'sent' && row.confirm_status === 'failed' && J(r.toasts) === J(['✅ 문자(LMS) 발송 완료 · 알림은 나갔지만 발주확인은 안 됐어요 — 쿠팡 윙에서 직접 눌러 주세요']), '⑥ 쿠팡 발주확인 거절 = 문자 sent · failed · 토스트 「…쿠팡 윙에서 직접 눌러 주세요」', [row, r.toasts]); }
    // ⑦ 누를 때 취소
    for (const [k, what] of [['2026121100000004', '스토어 취소 요청'], ['2026121199990002', '직영몰 취소 완료'], ['cp:9100003', '쿠팡 전 품목 취소'], ['c24:20261211-0000003', '자사몰 전 품목 클레임']]) {
        const r = await clickHold(pg, k, 'tomorrow'); const row = await rowOf(k);
        ok(r.status === 409 && r.sends.length === 0 && r.nv.length === 0 && r.cp.length === 0, '⑦ ' + what + ' = 알림 0 · 발주확인 0 · 409', r);
        ok(row.status === 'canceled-excluded' && row.mode === 'skip' && row.confirm_status === 'none', '⑦ ' + what + ' = 줄 「취소·클레임 제외」(confirm none)', row);
        ok(r.toasts.some(t => /취소된 주문이라 보내지 않았어요/.test(t)), '⑦ ' + what + ' 토스트 글', r.toasts);
        ok(r.tr && r.tr.btns.length === 0 && /취소·클레임 제외/.test(r.tr.text), '⑦ ' + what + ' = 새로고침 없이 단추 사라지고 배지 「취소·클레임 제외」', r.tr);
    }
    // ⑦ 취소 아님 두 꼴
    { const r = await clickHold(pg, '2026121100000005', 'today'); const row = await rowOf('2026121100000005');
        ok(r.status === 200 && r.sends.length === 1 && row.status === 'sent', '⑦ 이미 발송처리(DELIVERING · 클레임 없음) = 취소로 안 바뀌고 정상 발송', [r.status, row]); }
    { const r = await clickHold(pg, '2026121100000006', 'tomorrow'); const row = await rowOf('2026121100000006');
        ok(r.status === 200 && r.sends.length === 1 && row.status === 'sent' && row.confirm_status === 'confirmed' && J(r.nv) === J([{ store: 'main', ids: ['2026121100000006'] }]) && J(r.toasts) === J(['✅ 알림톡 발송 완료 · 발주확인도 처리했어요(스토어 · 배송준비로 넘어감)']), '⑦ 취소 요청 거절(CANCEL_REJECT) = 정상 발송 + 발주확인 · 스토어 토스트', [r.status, row, r.nv]); }
    // ③-휴무 달력 반영
    { const sunday = (() => { const d = new Date(TODAY + 'T00:00:00Z'); for (let i = 1; i < 8; i++) { d.setUTCDate(d.getUTCDate() + 1); if (SHIP.isShipDay(d, new Set())) return d.toISOString().slice(0, 10); } })();
        await NOW.pool.query(`INSERT INTO shipping_holidays (holiday_date, reason, no_ship, no_arrive) VALUES ($1, '가짜 휴무', TRUE, FALSE)`, [sunday]);
        const NEXT = await expShip('tomorrow'); const r = await clickHold(pg, '2026121100000010', 'tomorrow'); const row = await rowOf('2026121100000010');
        ok(NEXT !== SUN && r.status === 200 && r.sends.length === 1 && r.sends[0].message.includes(NEXT) && row.confirm_status === 'confirmed', '③ 발송휴무 달력 반영 — ' + sunday + ' 휴무를 넣으면 「내일」 글 = ' + NEXT, [SUN, NEXT, r.sends.map(s => s.message.slice(0, 80))]);
        await NOW.pool.query(`DELETE FROM shipping_holidays WHERE reason = '가짜 휴무'`); }
    ok(errs.length === 0, '클릭 중 화면 오류 0', errs);
    // 새로고침 뒤
    await pg.reload({ waitUntil: 'domcontentloaded' }); await pg.waitForTimeout(2000);
    { const nav = pg.locator('a.nav-item[data-page="inquiry"]').first(); if (await nav.isVisible().catch(() => false)) await nav.click(); await pg.waitForTimeout(600);
        await pg.locator('#inquiry-tab-btn-notify').click(); await settle(pg);
        const st = await pg.evaluate(() => [...document.querySelectorAll('#notify-log-list tr[data-okey]')].map(tr => ({ k: tr.getAttribute('data-okey'), btn: [...tr.querySelectorAll('button')].some(b => /발송으로 안내/.test(b.textContent)), t: tr.innerText })));
        const canc = st.filter(x => ['2026121100000004', '2026121199990002', 'cp:9100003', 'c24:20261211-0000003'].includes(x.k));
        ok(canc.length === 4 && canc.every(x => !x.btn && /취소·클레임 제외/.test(x.t)), '⑦ 새로고침 뒤에도 취소 4줄 = 단추 없음 · 「취소·클레임 제외」', canc.map(x => [x.k, x.btn]));
        const left = st.filter(x => x.btn).map(x => x.k).sort();
        ok(J(left) === J(['2026121100000011']), '남은 보류 단추 = 안 누른 폰 시험 줄 1개뿐', left); }
    await ctx.close();
    // 폰 폭 390 탭 1회
    { const o = await openNotify({ width: 390, height: 844 }, true);
        const r = await clickHold(o.pg, '2026121100000011', 'today', true); const row = await rowOf('2026121100000011');
        const h = await o.pg.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
        ok(!r.missing && r.status === 200 && r.sends.length === 1 && row.status === 'sent' && r.nv.length === 0, '폰 폭 390 터치로 「오늘 발송」 1번 = 알림 1번 · 발주확인 0', [r.status, row && row.status]);
        ok(o.errs.length === 0, '폰 화면 오류 0', o.errs);
        console.log('    (참고) 폰 폭에서 문서 가로 넘침 = ' + h);
        await o.ctx.close(); }
    // ════ ⑩ #1431 [더 보기] · 날짜 없는 조회(최근 30일) · 이름 검색 여러 쪽 ════
    console.log('\n⑩ [더 보기] 실클릭 — 둘째 쪽 붙음 · 분모 유지 · total 인자 · 새 조회는 total 없음 · 최근 30일 안내 · 이름 검색 여러 쪽');
    {
        // 가짜 지난 줄: 1~20일 전 230줄(그중 120줄 주문자 「공통이름」) + 40일 전 5줄(30일 밖)
        for (let i = 0; i < 235; i++) {
            const k = 'F' + String(900000 + i), old = i >= 230, days = old ? 40 : 1 + (i % 20);
            await NOW.pool.query(`INSERT INTO kakao_notify_log (order_key, product_name, receiver_masked, message, mode, status, confirm_status, created_at, order_at)
                VALUES ($1, '가짜 지난 품목', '010****' || lpad($2::text, 4, '0'), '가짜', 'real', 'sent', 'none', NOW() - ($3::text || ' days')::interval - ($2::text || ' minutes')::interval, NOW() - ($3::text || ' days')::interval)`, [k, i, days]);
            if (i < 120) await NOW.pool.query(`INSERT INTO notify_who (order_key, buyer_name, recv_name, recv_masked) VALUES ($1, '공통이름', '받는이' || $2::text, NULL)`, [k, i]);
        }
        const apiTotal = async (query) => (await callRoute(NOW, 'GET /api/agent-office/notify-logs', { query })).body;
        const all30 = await apiTotal({ filter: 'all', ch: 'all', limit: '100', offset: '0', fast: '1' });
        const o = await openNotify(); const pg2 = o.pg, reqs = [];
        pg2.on('request', r => { if (/\/api\/agent-office\/notify-logs\?/.test(r.url())) reqs.push(new URL(r.url()).searchParams); });
        const moreTxt = () => pg2.evaluate(() => (document.getElementById('notify-log-more') || {}).innerText || '');
        const keysNow = async () => (await readList(pg2)).rows.map(x => x.k);
        const lastReq = () => reqs[reqs.length - 1];
        // 날짜 비우고 조회
        await pg2.evaluate(() => { document.getElementById('notify-log-from').value = ''; document.getElementById('notify-log-to').value = ''; });
        reqs.length = 0; await pg2.locator('#btn-notify-log-search').click(); await settle(pg2);
        const r0 = lastReq(), note = await pg2.evaluate(() => { const n = document.getElementById('notify-log-range-note'); return n ? { hidden: n.hidden, t: n.textContent } : null; });
        const N = all30.total;
        ok(r0 && !r0.has('from') && !r0.has('total') && r0.get('offset') === '0', '날짜 없이 조회 = from·total 없이 offset 0 요청', r0 && [...r0.entries()]);
        ok(note && !note.hidden && /^최근 30일 기록이에요/.test(note.t), '안내 글 「' + (note && note.t) + '」 보임', note);
        const in30 = (await NOW.pool.query(`SELECT count(*)::int n FROM kakao_notify_log WHERE deleted_at IS NULL AND created_at > NOW() - interval '30 days'`)).rows[0].n;
        ok(N === in30 && N > 200 && all30.default_days === 30, '서버 총 건수 = 30일 안 줄만(' + N + ' · 40일 전 5줄 빠짐) · default_days 30', [N, in30, all30.default_days]);
        let k1 = await keysNow(), m1 = await moreTxt();
        ok(k1.length === 100 && m1.includes('100 / ' + N + '건'), '첫 쪽 100줄 · 「더보기 (100 / ' + N + '건)」', [k1.length, m1]);
        // 더 보기 1
        reqs.length = 0; await pg2.locator('#btn-notify-log-more').click(); await settle(pg2);
        const r1 = lastReq(); let k2 = await keysNow(), m2 = await moreTxt();
        ok(r1 && r1.get('offset') === '100' && r1.get('total') === String(N), '[더 보기] 요청 = offset 100 · total=' + N, r1 && [...r1.entries()]);
        ok(k2.length === 200 && J(k2.slice(0, 100)) === J(k1) && new Set(k2).size === 200 && m2.includes('200 / ' + N + '건'), '둘째 쪽이 뒤에 붙음(앞 100줄 그대로 · 겹침 0) · 「200 / ' + N + '건」 분모 유지', [k2.length, new Set(k2).size, m2]);
        // 더 보기 2(끝)
        reqs.length = 0; await pg2.locator('#btn-notify-log-more').click(); await settle(pg2);
        const r2 = lastReq(); let k3 = await keysNow(), m3 = await moreTxt();
        ok(r2 && r2.get('offset') === '200' && r2.get('total') === String(N) && k3.length === N && new Set(k3).size === N && m3.includes('모두 표시됨 (' + N + ' / ' + N + '건)'), '끝 쪽 = offset 200 · total 인자 · 「모두 표시됨 (' + N + ' / ' + N + '건)」 · 겹침 0', [r2 && [...r2.entries()], k3.length, m3]);
        ok(!k3.some(k => /^F90023[0-4]$/.test(k)), '40일 전 줄은 날짜 없는 조회에 안 나옴', k3.filter(k => /^F90023/.test(k)));
        // 필터 바꿔 새로 조회 = total 없음
        reqs.length = 0; await setSel(pg2, 'notify-log-filter', 'issue');
        const r3 = lastReq();
        ok(r3 && !r3.has('total') && r3.get('offset') === '0' && r3.get('filter') === 'issue', '필터 바꿔 새 조회 = total 안 보냄 · offset 0', r3 && [...r3.entries()]);
        await setSel(pg2, 'notify-log-filter', 'all');
        // 이름 검색 여러 쪽
        await pg2.locator('#notify-log-q').fill('공통이름'); reqs.length = 0; await pg2.locator('#btn-notify-log-search').click(); await settle(pg2);
        const r4 = lastReq(); let s1 = await keysNow(), sm1 = await moreTxt();
        ok(r4 && r4.get('q') === '공통이름' && !r4.has('total') && s1.length === 100 && s1.every(k => /^F9/.test(k)) && sm1.includes('100 / 120건'), '이름 「공통이름」 검색 = 100줄 · 「더보기 (100 / 120건)」 · 새 검색은 total 없음', [r4 && [...r4.entries()], s1.length, sm1]);
        reqs.length = 0; await pg2.locator('#btn-notify-log-more').click(); await settle(pg2);
        const r5 = lastReq(); let s2 = await keysNow(), sm2 = await moreTxt();
        const want = Array.from({ length: 120 }, (_, i) => 'F' + (900000 + i)).sort();
        ok(r5 && r5.get('q') === '공통이름' && r5.get('total') === '120' && r5.get('offset') === '100' && J(s2.slice().sort()) === J(want) && sm2.includes('모두 표시됨 (120 / 120건)'), '검색 [더 보기] = q·total=120·offset 100 · 맞는 120줄 전부(남는 줄·겹침 0) · 「모두 표시됨 (120 / 120건)」', [r5 && [...r5.entries()], s2.length, sm2]);
        // 날짜를 고른 상태의 [더 보기]
        {
            const F = new Date(Date.parse(TODAY + 'T00:00:00Z') - 20 * 86400e3).toISOString().slice(0, 10);
            const R = (await apiTotal({ filter: 'all', ch: 'all', limit: '100', offset: '0', fast: '1', from: F, to: TODAY })).total;
            await pg2.locator('#notify-log-q').fill('');
            await pg2.evaluate(([f, t]) => { document.getElementById('notify-log-from').value = f; document.getElementById('notify-log-to').value = t; }, [F, TODAY]);
            reqs.length = 0; await pg2.locator('#btn-notify-log-search').click(); await settle(pg2);
            const d0 = lastReq(), dk1 = await keysNow(), dm1 = await moreTxt(), dn = await pg2.evaluate(() => document.getElementById('notify-log-range-note').hidden);
            ok(d0 && d0.get('from') === F && d0.get('to') === TODAY && !d0.has('total') && dk1.length === 100 && dm1.includes('100 / ' + R + '건') && dn && R > 200, '날짜 고름(' + F + '~' + TODAY + ') 첫 조회 = from·to 있고 total 없음 · 100줄 · 「100 / ' + R + '건」 · 30일 안내 숨김', [d0 && [...d0.entries()], dk1.length, dm1, dn, R]);
            const seen = dk1.slice(); let guard = 0;
            while (guard++ < 5 && await pg2.locator('#btn-notify-log-more').count()) {
                reqs.length = 0; await pg2.locator('#btn-notify-log-more').click(); await settle(pg2);
                const dr = lastReq();
                ok(dr && dr.get('from') === F && dr.get('to') === TODAY && dr.get('total') === String(R) && dr.get('offset') === String(seen.length), '날짜 고른 [더 보기] 요청 ' + guard + ' = from·to 유지 · offset ' + seen.length + ' · total=' + R, dr && [...dr.entries()]);
                const now = await keysNow(); ok(J(now.slice(0, seen.length)) === J(seen), '날짜 고른 [더 보기] ' + guard + ' = 앞 줄 그대로 두고 붙음', [now.length, seen.length]); seen.splice(0, seen.length, ...now);
            }
            const dmEnd = await moreTxt();
            ok(seen.length === R && new Set(seen).size === R && dmEnd.includes('모두 표시됨 (' + R + ' / ' + R + '건)'), '날짜 고른 끝 = ' + R + '줄 겹침 0 · 「모두 표시됨 (' + R + ' / ' + R + '건)」', [seen.length, new Set(seen).size, dmEnd]);
        }
        // 서버: total 인자는 offset 0 에서 무시 · 이상한 값 무시
        const a0 = await apiTotal({ filter: 'all', ch: 'all', limit: '100', offset: '0', fast: '1', total: '7' }), a1 = await apiTotal({ filter: 'all', ch: 'all', limit: '100', offset: '100', fast: '1', total: 'abc' });
        ok(a0.total === N && a1.total === N, '서버 = offset 0 의 total 인자 무시 · 숫자 아닌 total 무시(다시 셈)', [a0.total, a1.total]);
        ok(o.errs.length === 0, '⑩ 화면 오류 0', o.errs);
        await o.ctx.close();
    }
    // 마무리 — 판매처 쓰기 전체 목록
    ok(NOW.S.tele.length === HEAD.S.tele.length, '텔레그램 새 알림 0(수집 때와 같은 수)', NOW.S.tele);
    console.log('    가짜 서버가 빈 값으로 답한 다른 API ' + otherApi.length + '번(화면 부팅용 · 이 검증 대상 아님) · 부팅 때 오류(문의 관리 화면 전) ' + [...new Set(bootNoise.map(x => x.split('\n')[0].slice(0, 90)))].length + '종: ' + J([...new Set(bootNoise.map(x => x.split('\n')[0].slice(0, 90)))]));
    await br.close(); httpSrv.close(); await NOW.db.close(); await HEAD.db.close();
    console.log('\n결과 ' + pass + '/' + (pass + fail) + (fail ? ' · 실패: ' + fails.join(' / ') : ''));
    process.exit(fail ? 1 : 0);
})().catch(e => { console.error('멈춤:', e && e.stack || e); process.exit(3); });
