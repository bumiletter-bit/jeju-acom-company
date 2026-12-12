// #1439 검증 — 손님 연락 창 답 칸 [자주 쓰는 문구](문자·톡톡·상품문의·주문문의) · 서버 API + 화면
//   🔴 실DB·실서버·판매처·텔레그램 0 · 문구는 지어낸 짧은 글만(실제 문구 파일은 안 읽음 · 단 SEED_1439=<파일> 을 주면 그 파일이 서버 검사를 통과하는지만 보고 글은 출력 안 함)
//   ① server.js 「#1439 자주 쓰는 문구」 구간을 떼어 PGlite(이 PC 메모리)로: GET 전 계정 · PUT 관리자만 · 검사 400 · 먼저 저장한 쪽이 이김 409 · 순서·제목 · audit = 건수만
//   ② 가짜 서버 2개(scripts/_mock-610.js 문자 · scripts/_mock-658.js 톡톡·상품문의) + Playwright: 344·390·720·1280 × 밝음·야간 = 단추 한 줄·44px·넘침 0·폭(종전 실측 대비)·판 열기/거르기/넣기/닫기(Esc·덮개·×·뒤로가기)·편집(관리자)
//   실행: node scripts/verify-1439-phrases.js   (PGLITE_DIR 없으면 ~/.akkome/pglite · 포트 PORT1439 또는 3462·3463 · 다른 Playwright 검증과 동시에 돌리지 말 것 · UI1439=0 이면 ②를 건너뜀)
'use strict';
const fs = require('fs'), path = require('path'), os = require('os');
const { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..');
let pass = 0, fail = 0;
const ok = (c, m, d) => { c ? pass++ : fail++; console.log((c ? '  ✅ ' : '  ❌ ') + m + (!c && d !== undefined ? ' — ' + String(typeof d === 'string' ? d : JSON.stringify(d)).slice(0, 500) : '')); };
const cut = (s, a, b) => { const i = s.indexOf(a), j = s.indexOf(b, i); if (i < 0 || j < i) throw new Error('구간 표식을 못 찾음: ' + a.slice(0, 40)); return s.slice(i, j + b.length); };
const SRV = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8').split('\r\n').join('\n');

async function serverPart() {
    console.log('① 서버 API(server.js 구간을 떼어 PGlite 로)');
    const PGDIR = process.env.PGLITE_DIR || path.join(os.homedir(), '.akkome', 'pglite');
    if (!fs.existsSync(path.join(PGDIR, 'node_modules', '@electric-sql', 'pglite'))) { ok(false, 'PGLITE_DIR 필요 — ' + PGDIR); return; }
    const { PGlite } = require(path.join(PGDIR, 'node_modules', '@electric-sql', 'pglite'));
    const db = new PGlite();
    await db.query(`CREATE TABLE agent_office_config (key VARCHAR(100) PRIMARY KEY, value JSONB, updated_at TIMESTAMP DEFAULT NOW())`);
    const pool = { query: (q, p) => db.query(q, p).then(r => ({ rows: r.rows, rowCount: r.affectedRows || r.rows.length })) };
    const sec = cut(SRV, '// ===== #1439 자주 쓰는 문구 — 시작', '// ===== #1439 자주 쓰는 문구 — 끝 =====');
    const adminOnlySrc = cut(SRV, 'function adminOnly(req, res, next) {', '\n}');
    const handleSrc = cut(SRV, 'function handleAdminErr(res, err) {', '\n}');
    ok(/authMiddleware, async \(req, res\)/.test(sec.slice(sec.indexOf("app.get('/api/agent-office/reply-phrases'"))) && /app\.put\('\/api\/agent-office\/reply-phrases', authMiddleware, async/.test(sec) && !/adminOnly/.test(sec), '길 = GET·PUT 모두 authMiddleware(로그인한 직원 누구나 · #1441) · 구간에 adminOnly 0');
    ok(!/naverRelay|callNaver|notifyTelegram|sendAlimtalk|sendLms|fetch\(/.test(sec), '구간에 판매처·텔레그램·문자·바깥 호출 0');
    const routes = {}, audits = [];
    const app = { get: (p, ...h) => { routes['GET ' + p] = h; }, put: (p, ...h) => { routes['PUT ' + p] = h; } };
    const authMiddleware = (req, res, next) => next();
    new Function('app', 'pool', 'authMiddleware', 'writeAudit', 'adminActor', 'console', adminOnlySrc + '\n' + handleSrc + '\n' + sec)(app, pool,
        authMiddleware, async a => { audits.push(JSON.parse(JSON.stringify(a))); }, req => ({ id: req.user.id, name: req.user.name }), { error() { }, log() { } });
    const U = { id: 8, name: '시험직원', role: 'user', position: '대리' }, A = { id: 1, name: '시험대표', role: 'admin', position: '대표' }, A2 = { id: 3, name: '시험관리', role: 'admin', position: '과장' };
    async function hit(method, user, body) {
        const hs = routes[method + ' /api/agent-office/reply-phrases']; const req = { user, body: body === undefined ? {} : body }; const out = { status: 200, body: null };
        let done; const fin = new Promise(r => { done = r; });   // adminOnly 는 next() 를 돌려주지 않는다 → 응답(json)이 나올 때까지 기다림
        const res = { status(s) { out.status = s; return res; }, json(j) { out.body = j; done(); return res; } };
        let i = 0; const next = () => { const h = hs[i++]; if (h) return h(req, res, next); };
        next(); await fin; return out;
    }
    const stored = async () => { const r = await db.query(`SELECT value FROM agent_office_config WHERE key = 'reply_phrases'`); return r.rows[0] ? r.rows[0].value : null; };
    let r = await hit('GET', U);
    ok(r.status === 200 && r.body.ok && r.body.cats.length === 0 && r.body.items.length === 0 && r.body.can_edit === true && r.body.updated_at === '', '처음 = 빈 목록 · 직원도 can_edit true(#1441)', r.body);
    r = await hit('GET', A); ok(r.body.can_edit === true, '관리자 can_edit true');
    r = await hit('PUT', U, { cats: [{ id: 'c1', name: '' }], items: [] }); ok(r.status === 400 && /종류 이름/.test(r.body.error) && await stored() === null, '직원 PUT = 403 아님(검사까지 감 · 틀린 꼴 400 · 저장 0)', r);
    // 대표가 준 꼴 그대로(cats{id,name,order} · items{id,cat,order,title,text} · 덧붙은 note 칸) · order 가 배열 순과 다름
    const seedLike = { note: '시험', cats: [{ id: 'claim', name: '맛·반품', order: 2 }, { id: 'thanks', name: '감사 인사', order: 1 }],
        items: [{ id: 'p2', cat: 'claim', order: 5, title: '반품 회수', text: '시험 문구 둘 ○○ 고객님' }, { id: 'p1', cat: 'thanks', order: 1, title: '', text: '시험 문구 하나' }, { id: 'p3', cat: 'claim', order: 3, text: '시험 문구 셋' }] };
    r = await hit('PUT', A, seedLike);
    if (r.status !== 200) console.log('     PUT 응답', r.status, JSON.stringify(r.body));
    const v1 = await stored();
    ok(r.status === 200 && v1 && v1.cats.map(c => c.id).join() === 'thanks,claim' && v1.items.map(x => x.id).join() === 'p1,p3,p2', '대표 문구 꼴(order·title·note) 그대로 받음 · order 순으로 저장', v1);
    ok(v1 && v1.cats.every((c, i) => c.order === i) && v1.items.every((x, i) => x.order === i) && v1.items[2].title === '반품 회수' && v1.items[1].title === '' && !('note' in v1) && v1.updated_by === 1 && /^\d{4}-/.test(v1.updated_at), 'order 는 0부터 다시 · 제목 보존(없으면 빈 글) · 모르는 칸(note)은 안 담음 · 고친 사람·시각', v1);
    r = await hit('GET', U);
    ok(r.status === 200 && r.body.items.map(x => x.id).join() === 'p1,p3,p2' && r.body.items[2].title === '반품 회수' && r.body.can_edit === true && r.body.updated_at === v1.updated_at, '직원 GET = 같은 목록·제목·시각 · can_edit true', r.body);
    const base = r.body.updated_at;
    r = await hit('PUT', A2, { cats: v1.cats, items: v1.items.slice(0, 2), base: 'oldvalue' });
    ok(r.status === 409 && /먼저 고쳤어요/.test(r.body.error) && (await stored()).items.length === 3, '불러온 시각이 다르면 409 「다른 분이 먼저 고쳤어요」 · 그대로', r);
    r = await hit('PUT', U, { cats: v1.cats, items: v1.items.slice(0, 2), base });
    ok(r.status === 200 && (await stored()).items.length === 2 && (await stored()).updated_by === 8 && r.body.items.length === 2 && r.body.can_edit === true && r.body.updated_at !== base, '직원도 맞는 시각이면 저장 200 · 고친 사람 = 직원 · 새 시각 돌려줌(#1441)', r.body);
    r = await hit('PUT', A, { cats: v1.cats, items: v1.items, base });
    ok(r.status === 409, '앞 저장 뒤 옛 시각으로 다시 = 409(뒤 사람이 덮지 못함)');
    const cur = (await stored()).updated_at;
    const bad = [
        [{ cats: 'x', items: [] }, '꼴'], [{ cats: [{ id: 'c', name: '' }], items: [] }, '종류 이름'], [{ cats: [{ id: 'c', name: '가'.repeat(21) }], items: [] }, '20자'],
        [{ cats: Array.from({ length: 21 }, (_, i) => ({ id: 'c' + i, name: 'n' })), items: [] }, '20개'], [{ cats: [{ id: 'c 1', name: '가' }], items: [] }, '종류 번호'],
        [{ cats: [{ id: 'c', name: '가' }, { id: 'c', name: '나' }], items: [] }, '종류 번호'],
        [{ cats: [{ id: 'c', name: '가' }], items: [{ id: 'p', cat: 'c', text: '  ' }] }, '빈 문구'], [{ cats: [{ id: 'c', name: '가' }], items: [{ id: 'p', cat: 'c', text: '가'.repeat(1001) }] }, '1000자'],
        [{ cats: [{ id: 'c', name: '가' }], items: [{ id: 'p', cat: 'z', text: '가' }] }, '종류를 골라'], [{ cats: [{ id: 'c', name: '가' }], items: [{ id: 'p', cat: 'c', text: '가', title: '가'.repeat(31) }] }, '제목은 30자'],
        [{ cats: [{ id: 'c', name: '가' }], items: [{ id: 'p', cat: 'c', text: '가', title: 5 }] }, '제목 꼴'], [{ cats: [{ id: 'c', name: '가' }], items: Array.from({ length: 201 }, (_, i) => ({ id: 'p' + i, cat: 'c', text: 'x' })) }, '200개'],
        [{ cats: [{ id: 'c', name: '가' }], items: [{ id: 'p', cat: 'c', text: 'a' }, { id: 'p', cat: 'c', text: 'b' }] }, '문구 번호'],
    ];
    let allBad = true; const why = [];
    for (const [b, w] of bad) { const x = await hit('PUT', A, Object.assign({ base: cur }, b)); if (!(x.status === 400 && new RegExp(w).test(x.body.error))) { allBad = false; why.push([w, x.status, x.body]); } }
    ok(allBad && (await stored()).updated_at === cur, `검사 ${bad.length}가지 = 400 · 알아듣는 말 · 저장 0`, why);
    r = await hit('PUT', A, { cats: [{ id: 'c1', name: '가' }], items: [{ id: 'p1', cat: 'c1', text: '가'.repeat(1000), title: '나'.repeat(30) }], base: cur });
    ok(r.status === 200, '끝값(1000자 · 제목 30자) 통과');
    const okAud = audits.filter(a => a.action === 'reply_phrases');
    ok(okAud.length === 3 && okAud.every(a => a.targetType === 'config' && a.source === 'admin_api' && a.changes && Object.keys(a.changes.before).join() === 'cats,items' && Number.isInteger(a.changes.after.items)) && !/시험 문구|가가가/.test(JSON.stringify(okAud)), 'audit = 저장 3번 · 건수만(문구 글 0)', okAud);
    { const n0 = (await db.query(`SELECT count(*)::int AS n FROM agent_office_config`)).rows[0].n; ok(n0 === 1, '설정 줄은 reply_phrases 한 줄뿐(새 표 0)', n0); }
    if (process.env.SEED_1439) {   // 대표가 확정한 실제 문구 파일이 서버 검사를 통과하는지만(글은 출력 안 함)
        let s = null; try { s = JSON.parse(fs.readFileSync(process.env.SEED_1439, 'utf8')); } catch (e) { s = null; }
        const db2 = await db.query(`DELETE FROM agent_office_config`); void db2;
        const x = s ? await hit('PUT', A, s) : { status: 0, body: {} };
        const v = await stored();
        ok(x.status === 200 && v && v.cats.length === s.cats.length && v.items.length === s.items.length && v.items.every(i => typeof i.title === 'string'), `실제 문구 파일 = 서버 검사 통과(종류 ${s ? s.cats.length : '?'} · 문구 ${s ? s.items.length : '?'} · 글 출력 안 함)`, { status: x.status, err: x.body && x.body.error });
    }
}

// ── ② 화면 ─────────────────────────────────────────────
const P1 = Number(process.env.PORT1439 || 3462), P2 = P1 + 1, B1 = 'http://localhost:' + P1, B2 = 'http://localhost:' + P2;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const post = (b, p, body) => fetch(b + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) }).then(r => r.json());
const VW = [{ w: 344, h: 780, phone: true }, { w: 390, h: 844, phone: true }, { w: 720, h: 900, phone: true }, { w: 1280, h: 800, phone: false }];
// 종전(#1439 앞 · v5.9.917) 같은 가짜 서버 실측 폭 — 폰은 이 값의 70%, PC 는 같아야 함
const BASE = { sms: { 344: { mk: 81.3, send: 127.2 }, 390: { mk: 89.3, send: 137.2 }, 720: { mk: 89.3, send: 302.2 }, 1280: { clear: 58.3, mk: 93.8, send: 128 } },
    talk: { 344: { mk: 85.4, send: 126 }, 390: { mk: 93.4, send: 136 }, 720: { mk: 93.4, send: 301 }, 1280: { clear: 60.6, mk: 98.3, send: 128 } },
    qna: { 1280: { clear: 60.6, send: 128 } } };
const FAKE = { cats: [{ id: 'ca', name: '맛·반품', order: 0 }, { id: 'cb', name: '감사 인사', order: 1 }, { id: 'cc', name: '배송·발송', order: 2 }],
    items: [{ id: 'pa', cat: 'ca', order: 0, title: '시험 회수', text: '시험 문구 가나다 ○○ 고객님 확인 부탁드려요. 세 줄이 넘는 긴 글이 미리보기에서 잘리는지 보려고 길게 적은 시험 문구입니다. 한 줄 더 적어 둡니다. 넓은 화면에서도 세 줄을 넘기도록 같은 뜻을 몇 번 더 적어 둡니다. 시험 문구 시험 문구 시험 문구 시험 문구 시험 문구 시험 문구 시험 문구 시험 문구 시험 문구 시험 문구 시험 문구 시험 문구 시험 문구 시험 문구 시험 문구 시험 문구 시험 문구 시험 문구 시험 문구 시험 문구 시험 문구 끝.' },
        { id: 'pb', cat: 'cb', order: 1, title: '', text: '시험 감사 글' }, { id: 'pc', cat: 'cc', order: 2, title: '시험 발송', text: '시험 발송 글 ○○일' }] };
const measure = (pg, ids) => pg.evaluate(ids => {
    const row = document.getElementById(ids.send).closest('.sms-reply-row'), r0 = row.getBoundingClientRect();
    const box = id => { const n = document.getElementById(id); if (!n || !n.offsetParent) return null; const r = n.getBoundingClientRect(); return { t: Math.round(r.top), h: Math.round(r.height), w: +r.width.toFixed(1), x: Math.round(r.left), txt: n.textContent.trim(), over: n.scrollWidth - n.clientWidth }; };
    return { clear: box(ids.clear), len: box(ids.len), ph: box(ids.ph), mk: ids.mk ? box(ids.mk) : null, send: box(ids.send), rowOver: row.scrollWidth - row.clientWidth, rowW: +r0.width.toFixed(1), page: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth), vw: innerWidth };
}, ids);
const near = (a, b, t) => a != null && b != null && Math.abs(a - b) <= t;
function checkRow(m, L, v, base, hasMk, sendName) {
    const btns = [m.clear, m.ph, hasMk ? m.mk : null, m.send].filter(Boolean);
    ok(btns.length === (hasMk ? 4 : 3), `${L}: 단추 ${hasMk ? '4' : '3'}개(지우기·CS문구함·${hasMk ? '초안·' : ''}${sendName || '보내기'})`, m);
    if (btns.length !== (hasMk ? 4 : 3)) return;
    ok(btns.every(b => Math.abs(b.t - m.send.t) <= 2) && btns.every(b => b.h >= 44), `${L}: 한 줄 · 높이 44 이상`, btns.map(b => [b.t, b.h]));
    ok(btns.every((b, i) => i === 0 || btns[i - 1].x < b.x), `${L}: 순서 = 지우기 → CS문구함 → ${hasMk ? '초안 → ' : ''}${sendName || '보내기'}`, btns.map(b => b.x));
    ok(m.rowOver <= 0 && m.page <= m.vw && btns.every(b => b.over <= 0), `${L}: 넘침 0(줄 ${m.rowOver} · 화면 ${m.page}/${m.vw} · 단추 글 넘침 ${btns.map(b => b.over).join('/')})`);
    ok(btns.filter(b => b !== m.send).every(b => m.send.w > b.w), `${L}: ${sendName || '보내기'}가 가장 넓음`, btns.map(b => b.w));
    if (hasMk) ok(near(m.mk.w, m.ph.w, 1), `${L}: 초안 폭 ${m.mk.w} = CS문구함 폭 ${m.ph.w}(±1)`);
    ok(m.ph.txt === 'CS문구함' && (!hasMk || ['초안', '초안 다시', '만드는 중…'].includes(m.mk.txt)) && m.send.txt === (sendName || '보내기'), `${L}: 이름 = CS문구함${hasMk ? ' · ' + m.mk.txt : ''} · ${m.send.txt}`, [m.ph.txt, m.mk && m.mk.txt, m.send.txt]);
    ok(v.w <= 380 ? !m.len : !!m.len, `${L}: 글자 수 칸 = ${v.w <= 380 ? '숨김(≤380)' : '보임'}`);
    if (base && !v.phone) ok(near(m.clear.w, base.clear, 0.6) && near(m.send.w, base.send, 0.6), `${L}: PC 지우기·${sendName || '보내기'} 폭 종전 그대로(${m.clear.w}/${base.clear} · ${m.send.w}/${base.send})`);
}
const contrast = (pg, sel) => pg.evaluate(sel => {
    const n = document.querySelector(sel); if (!n) return null;
    const rgb = s => (s.match(/[\d.]+/g) || []).slice(0, 3).map(Number);
    const L = c => { const v = c.map(x => x / 255).map(x => x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
    let b = n, bg = 'rgba(0, 0, 0, 0)'; while (b && /rgba\(0, 0, 0, 0\)|transparent/.test(bg = getComputedStyle(b).backgroundColor)) b = b.parentElement;
    const f = rgb(getComputedStyle(n).color), g = rgb(bg), a = L(f), c = L(g);
    return { fg: getComputedStyle(n).color, bg, ratio: +((Math.max(a, c) + 0.05) / (Math.min(a, c) + 0.05)).toFixed(2), fs: getComputedStyle(n).fontSize, fw: getComputedStyle(n).fontWeight };
}, sel);
async function fakeApi(ctx, st) {   // 브라우저 안에서 reply-phrases 를 받음(가짜 서버 무변경)
    await ctx.route('**/api/agent-office/reply-phrases', async route => {
        const req = route.request();
        if (req.method() === 'GET') { st.gets++; return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(Object.assign({ ok: true }, st.data, { can_edit: st.admin })) }); }
        st.puts.push(JSON.parse(req.postData() || '{}'));
        if (st.conflict) return route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ error: '다른 분이 먼저 고쳤어요 — 다시 불러와 주세요' }) });
        const b = st.puts[st.puts.length - 1]; st.data = { cats: b.cats, items: b.items, updated_at: 'T' + st.puts.length };
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(Object.assign({ ok: true }, st.data, { can_edit: true })) });
    });
}
async function tapOrClick(pg, sel, phone) { if (phone) await pg.tap(sel); else await pg.click(sel); }
async function sheetChecks(pg, L, v, ids, opt) {
    const phoneUi = v.w <= 720;
    await tapOrClick(pg, '#' + ids.ph, v.phone); await pg.waitForSelector('#akm-ph:not([hidden]) .akm-ph-item', { timeout: 5000 }).catch(() => { });
    const s = await pg.evaluate(() => { const el = document.getElementById('akm-ph'); const card = el && el.querySelector('.akm-ph-card'); const r = card && card.getBoundingClientRect();
        return el && { open: !el.hidden, sheet: el.classList.contains('is-sheet'), pop: el.classList.contains('is-pop'), chips: [...el.querySelectorAll('.akm-ph-chip')].map(c => [c.textContent.trim(), c.getAttribute('aria-pressed'), Math.round(c.getBoundingClientRect().height)]),
            cats: [...el.querySelectorAll('.akm-ph-cat')].map(c => c.textContent.trim()), items: [...el.querySelectorAll('.akm-ph-item')].map(i => ({ ttl: (i.querySelector('.akm-ph-ttl') || {}).textContent || '', h: Math.round(i.getBoundingClientRect().height),
                lines: (() => { const t = i.querySelector('.akm-ph-txt'); return Math.round(t.getBoundingClientRect().height / parseFloat(getComputedStyle(t).lineHeight)); })(), cut: (() => { const t = i.querySelector('.akm-ph-txt'); return t.scrollHeight - t.clientHeight; })(), clamp: String(getComputedStyle(i.querySelector('.akm-ph-txt')).webkitLineClamp) })),
            r: r && { l: Math.round(r.left), rt: Math.round(r.right), t: Math.round(r.top), b: Math.round(r.bottom) }, exp: document.activeElement && document.activeElement.closest('#akm-ph') ? 'in' : 'out', vh: innerHeight, vw: innerWidth }; });
    ok(s && s.open && (phoneUi ? s.sheet : s.pop), `${L} 판 열림 = ${phoneUi ? '아래에서 올라오는 판' : 'PC 펼침'}`, s);
    if (!s || !s.open) return;
    ok(s.chips.map(c => c[0]).join('|') === '전체|맛·반품|감사 인사|배송·발송' && s.chips[0][1] === 'true' && s.chips.every(c => c[2] >= 44) && s.cats.join('|') === '맛·반품|감사 인사|배송·발송' && s.items.length === 3, `${L} 기본 = 「전체」(세 종류 제목 + 문구 전부) · 칩 44px`, s);
    ok(s.items[0].ttl === '시험 회수' && s.items.every(i => i.cut <= 1 && (i.clamp === 'none' || i.clamp === '')) && s.items[0].lines > s.items[1].lines && s.items[1].ttl === '' && s.items.every(i => i.h >= 56), `${L} 문구 줄 = 짧은 제목 + 문구 글 전체(말줄임 없음 · 잘림 0 · 긴 문구가 짧은 문구보다 높음 · 폰·PC 같음) · 제목 없으면 미리보기만 · 줄 높이 56 이상`, s.items);
    ok(phoneUi ? (s.r.b === s.vh && s.r.l === 0 && s.r.rt === s.vw) : (s.r.l >= 8 && s.r.rt <= s.vw - 8 && s.r.t >= 8), `${L} 판 자리 = ${phoneUi ? '화면 아래 끝·폭 전체' : '화면 안쪽'}`, s.r);
    ok(s.exp === 'in' && await pg.getAttribute('#' + ids.ph, 'aria-expanded') === 'true', `${L} 열면 판 안으로 포커스 · 단추 aria-expanded true`);
    const ct = await contrast(pg, '#akm-ph .akm-ph-cat'), tx = await contrast(pg, '#akm-ph .akm-ph-txt'), tt = await contrast(pg, '#akm-ph .akm-ph-ttl');
    const dark = opt.theme === 'dark';
    ok(ct && ct.ratio >= 4.5 && Number(ct.fw) >= 700 && parseFloat(ct.fs) >= 15 && (dark ? /197, 238, 79/.test(ct.fg) : /79, 70, 229/.test(ct.fg)), `${L} 종류 제목 = 굵게 15px · ${dark ? '라임' : '인디고'} · 대비 ${ct && ct.ratio}(4.5 이상)`, ct);
    ok(tx && tx.ratio >= 4.5 && tt && tt.ratio >= 4.5, `${L} 미리보기 대비 ${tx && tx.ratio} · 제목 대비 ${tt && tt.ratio}(4.5 이상)`, [tx, tt]);
    // 칩 거르기
    await tapOrClick(pg, '#akm-ph .akm-ph-chip[data-cat="cc"]', v.phone);
    const f = await pg.evaluate(() => ({ cats: [...document.querySelectorAll('#akm-ph .akm-ph-cat')].map(c => c.textContent.trim()), n: document.querySelectorAll('#akm-ph .akm-ph-item').length, p: document.querySelector('#akm-ph .akm-ph-chip[data-cat="cc"]').getAttribute('aria-pressed') }));
    ok(f.cats.join() === '배송·발송' && f.n === 1 && f.p === 'true', `${L} 칩 = 그 종류만`, f);
    // 빈 칸에 넣기
    await pg.fill('#' + ids.ta, ''); await pg.evaluate(id => { const t = document.getElementById(id); t.dispatchEvent(new Event('input', { bubbles: true })); }, ids.ta);
    const sends0 = await opt.sendCount();
    await tapOrClick(pg, '#akm-ph .akm-ph-item[data-id="pc"]', v.phone); await pg.waitForTimeout(250);
    const a = await pg.evaluate(id => { const t = document.getElementById(id); return { v: t.value, s: t.selectionStart, e: t.selectionEnd, foc: document.activeElement === t, open: !document.getElementById('akm-ph').hidden }; }, ids.ta);
    ok(a.v === '시험 발송 글 ○○일' && !a.open && a.foc && a.v.slice(a.s, a.e) === '○○', `${L} 빈 칸 = 그대로 들어감 · 판 닫힘 · 답 칸 포커스 · 「○○」 골라 둠`, a);
    ok(await pg.isEnabled('#' + ids.send) && await opt.sendCount() === sends0, `${L} 넣어도 보내지 않음(보내기 요청 0 · 답 보내기 켜짐)`);
    // 글 있는 칸 = 끝에 줄 바꿔 이어 붙임
    await pg.fill('#' + ids.ta, '직원이 쓰던 글   '); await tapOrClick(pg, '#' + ids.ph, v.phone); await pg.waitForSelector('#akm-ph:not([hidden]) .akm-ph-item');
    ok(await pg.evaluate(() => document.querySelector('#akm-ph .akm-ph-chip').getAttribute('aria-pressed')) === 'true', `${L} 다시 열면 「전체」부터`);
    await tapOrClick(pg, '#akm-ph .akm-ph-item[data-id="pb"]', v.phone); await pg.waitForTimeout(200);
    ok(await pg.inputValue('#' + ids.ta) === '직원이 쓰던 글\n시험 감사 글', `${L} 글이 있으면 지우지 않고 끝에 줄 바꿔 붙음`, await pg.inputValue('#' + ids.ta));
    ok(await opt.lenOk(), `${L} 글자 수·보내기 단추가 따라옴(종전 sync)`);
    // 닫기 길 — Esc · 덮개 · × (판만 닫히고 대화는 그대로)
    const ways = phoneUi ? [['Esc', async () => pg.keyboard.press('Escape')], ['덮개', async () => pg.tap('#akm-ph .akm-ph-back', { position: { x: 20, y: 20 } })], ['×', async () => pg.tap('#akm-ph .akm-ph-x')]]
        : [['Esc', async () => pg.keyboard.press('Escape')], ['바깥 누름', async () => pg.mouse.click(10, 10)], ['×', async () => pg.click('#akm-ph .akm-ph-x')]];
    for (const [n, fn] of ways) {
        await tapOrClick(pg, '#' + ids.ph, v.phone); await pg.waitForSelector('#akm-ph:not([hidden])'); await fn(); await pg.waitForTimeout(200);
        const st = await pg.evaluate(t => ({ ph: !document.getElementById('akm-ph').hidden, ta: !!document.getElementById(t) && !!document.getElementById(t).offsetParent }), ids.ta);
        ok(!st.ph && st.ta && await pg.getAttribute('#' + ids.ph, 'aria-expanded') === 'false', `${L} ${n} = 판만 닫힘(답 칸·대화 그대로)`, st);
    }
    if (opt.history) {   // 휴대폰 뒤로가기 = 판만 닫힘(ao-desk 의 뒤로가기 한 곳)
        await tapOrClick(pg, '#' + ids.ph, v.phone); await pg.waitForSelector('#akm-ph:not([hidden])'); await pg.waitForTimeout(150);
        await pg.goBack().catch(() => { }); await pg.waitForTimeout(500);
        const st = await pg.evaluate(t => ({ ph: !document.getElementById('akm-ph').hidden, ta: !!document.getElementById(t) && !!document.getElementById(t).offsetParent, win: document.body.classList.contains('sms-win-open') }), ids.ta);
        ok(!st.ph && st.ta && st.win, `${L} 뒤로가기 = 판만 닫힘(창·대화 그대로)`, st);
        await tapOrClick(pg, '#' + ids.ph, v.phone); await pg.waitForSelector('#akm-ph:not([hidden])'); await pg.keyboard.press('Escape'); await pg.waitForTimeout(400);
        await pg.goBack().catch(() => { }); await pg.waitForTimeout(500);
        const st2 = await pg.evaluate(t => ({ ta: !!document.getElementById(t) && !!document.getElementById(t).offsetParent, win: document.body.classList.contains('sms-win-open') }), ids.ta);
        ok(!st2.ta, `${L} Esc 로 닫은 뒤 뒤로가기 = 판 칸은 이미 빠져 대화가 접힘(남은 칸 0)`, st2);
    }
}
async function uiPart() {
    console.log('② 화면(가짜 서버 + Playwright)');
    const s1 = spawn(process.execPath, [path.join(ROOT, 'scripts/_mock-610.js'), String(P1)], { stdio: ['ignore', 'ignore', 'inherit'] });
    const s2 = spawn(process.execPath, [path.join(ROOT, 'scripts/_mock-658.js'), String(P2)], { stdio: ['ignore', 'ignore', 'inherit'] });
    let up = false; for (let i = 0; i < 40 && !up; i++) { await sleep(250); try { up = (await fetch(B1 + '/__mock/log')).ok && (await fetch(B2 + '/__mock/log')).ok; } catch (e) { } }
    const { chromium } = require(path.join(ROOT, 'node_modules', 'playwright')); const browser = await chromium.launch();
    try {
        if (!up) throw new Error('가짜 서버가 안 떴어요');
        for (const theme of ['', 'dark']) for (const v of VW) {   // 문자(진짜 index.html · ao-desk.js)
            const L = `[문자 ${v.w}${theme ? ' 야간' : ''}]`;
            const ctx = await browser.newContext(Object.assign({ viewport: { width: v.w, height: v.h }, serviceWorkers: 'block', reducedMotion: 'reduce' }, v.phone ? { isMobile: true, hasTouch: true } : {}));
            const st = { data: JSON.parse(JSON.stringify(FAKE)), admin: false, gets: 0, puts: [] }; await fakeApi(ctx, st);
            const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', e => errs.push(String(e)));
            await pg.goto(B1 + '/', { waitUntil: 'domcontentloaded' });
            await pg.evaluate(th => { localStorage.setItem('jwt_token', 'mock.token.610'); localStorage.setItem('jwt_user', JSON.stringify({ id: 8, name: '시험직원', position: '대리', role: 'user' })); localStorage.setItem('akm_last_page', 'agent-office'); if (th) localStorage.setItem('akm_ao_theme', th); else localStorage.removeItem('akm_ao_theme'); }, theme);
            await pg.reload({ waitUntil: 'networkidle' }).catch(() => { }); await pg.waitForTimeout(1600);
            await post(B1, '/__mock/reset'); await post(B1, '/__mock/set', { draftMs: 300, draftNo: false });
            await pg.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await pg.waitForTimeout(900);
            if (await pg.evaluate(() => { const m = document.getElementById('desk-plus'); return !!m && m.hidden; })) { await pg.click('#desk-plus-btn'); await pg.waitForTimeout(200); }
            await pg.click('#desk-sms-now'); await pg.waitForTimeout(900);
            await pg.locator('#sms-list .sms-item[data-id="6"] > .sms-row').click({ timeout: 5000 });
            await pg.waitForFunction(() => document.getElementById('sms-phrase') && document.getElementById('sms-mkdraft'), null, { timeout: 6000 }); await pg.waitForTimeout(400);
            if (theme) ok(await pg.evaluate(() => document.documentElement.getAttribute('data-ao-theme')) === 'dark', `${L} 야간 켜짐`);
            const ids = { clear: 'sms-clear', len: 'sms-len', ph: 'sms-phrase', mk: 'sms-mkdraft', send: 'sms-send', ta: 'sms-text' };
            const m0 = await measure(pg, ids); checkRow(m0, L, v, BASE.sms[v.w], true); console.log(`     ${L} 폭 = 지우기 ${m0.clear && m0.clear.w} · 문구 ${m0.ph && m0.ph.w} · 초안 ${m0.mk && m0.mk.w} · 답 ${m0.send && m0.send.w} · 글자 수 ${m0.len ? m0.len.w : '숨김'} · 줄 ${m0.rowW}`);
            const sendCount = async () => (await (await fetch(B1 + '/__mock/log')).json()).log.filter(x => /send/.test(String(x.action || ''))).length;
            await sheetChecks(pg, L, v, ids, { theme, history: true, sendCount, lenOk: async () => /자/.test(await pg.evaluate(() => document.getElementById('sms-len').textContent)) && await pg.isEnabled('#sms-send') });
            if (!(await pg.evaluate(() => { const t = document.getElementById('sms-text'); return !!t && !!t.offsetParent; }))) {   // 뒤로가기 시험이 대화를 접었으면 다시 연다
                await pg.locator('#sms-list .sms-item[data-id="6"] > .sms-row').click({ timeout: 5000 });
                await pg.waitForFunction(() => { const t = document.getElementById('sms-text'); return !!t && !!t.offsetParent; }, null, { timeout: 6000 }); await pg.waitForTimeout(300);
            }
            if (!theme && v.w === 390) {   // 종전 [초안 만들기] 그대로 · 「초안 다시 만들기」·「이대로 보내기」 긴 이름도 한 줄
                await pg.fill('#sms-text', ''); await pg.evaluate(() => document.getElementById('sms-text').dispatchEvent(new Event('input', { bubbles: true })));
                await pg.tap('#sms-mkdraft'); await pg.waitForFunction(() => /누름 초안입니다/.test((document.getElementById('sms-text') || {}).value || ''), null, { timeout: 6000 }).catch(() => { });
                const m1 = await measure(pg, ids);
                const al = await pg.evaluate(() => [document.getElementById('sms-mkdraft').getAttribute('aria-label'), document.getElementById('sms-send').getAttribute('aria-label'), document.getElementById('sms-send').title, !document.getElementById('sms-draft').hidden]);
                ok(m1.mk && m1.mk.txt === '초안 다시' && m1.send.txt === '보내기' && al[0] === '초안 다시 만들기' && al[1] === '이대로 보내기' && al[2] === '이대로 보내기' && al[3], `${L} [초안] 종전 동작(초안 채움 · 초안 띠) · 글 = 「초안 다시」·「보내기」 · 긴 뜻 = aria-label·title`, [m1.mk && m1.mk.txt, m1.send && m1.send.txt, al]);
                checkRow(m1, L + ' 초안 뒤(긴 이름)', v, null, true); console.log(`     ${L} 초안 뒤 폭 = 문구 ${m1.ph.w} · 초안 ${m1.mk.w} · 답 ${m1.send.w} · 줄 ${m1.rowW}`);
            }
            if (!theme && v.w === 344) {   // 폴드7 접힘에서도 긴 이름 한 줄
                await pg.fill('#sms-text', ''); await pg.evaluate(() => document.getElementById('sms-text').dispatchEvent(new Event('input', { bubbles: true })));
                await pg.tap('#sms-mkdraft'); await pg.waitForFunction(() => /누름 초안입니다/.test((document.getElementById('sms-text') || {}).value || ''), null, { timeout: 6000 }).catch(() => { });
                const m1 = await measure(pg, ids); checkRow(m1, L + ' 초안 뒤(긴 이름)', v, null, true); console.log(`     ${L} 초안 뒤 폭 = 문구 ${m1.ph.w} · 초안 ${m1.mk.w} · 답 ${m1.send.w} · 줄 ${m1.rowW}`);
            }
            if (!theme && v.w === 1280) {   // 직원 = [문구 편집] 없음
                await pg.click('#sms-phrase'); await pg.waitForSelector('#akm-ph:not([hidden]) .akm-ph-item');
                ok(await pg.locator('#akm-ph-edit').count() === 0, `${L} 직원 = [문구 편집] 안 보임`); await pg.keyboard.press('Escape');
            }
            ok(st.puts.length === 0 && st.gets >= 1 && st.gets <= 2, `${L} 서버 요청 = 읽기 ${st.gets}번(60초 기억) · 쓰기 0`, st);
            ok(errs.length === 0, `${L} 화면 오류 0`, errs.join(' | '));
            await ctx.close();
        }
        for (const ch of ['talk', 'qna']) for (const theme of ['', 'dark']) for (const v of VW) {   // 톡톡(초안 있음) · 상품문의(초안 없는 탭)
            const L = `[${ch === 'talk' ? '톡톡' : '상품문의(초안 없음)'} ${v.w}${theme ? ' 야간' : ''}]`;
            const ctx = await browser.newContext(Object.assign({ viewport: { width: v.w, height: v.h }, reducedMotion: 'reduce' }, v.phone ? { isMobile: true, hasTouch: true } : {}));
            const st = { data: JSON.parse(JSON.stringify(FAKE)), admin: ch === 'talk' && !theme && v.w === 1280, gets: 0, puts: [] }; await fakeApi(ctx, st);
            await ctx.route('**/__inbox.html*', async route => { const r = await route.fetch(); const b = (await r.text()).replace('<script src="/ao-inbox.js"></script>', '<script src="/ao-inbox.js"></script><script src="/ao-phrases.js"></script>'); return route.fulfill({ response: r, body: b }); });
            const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', e => errs.push(String(e)));
            await post(B2, '/__mock/reset');
            await pg.goto(B2 + '/__inbox.html?ch=' + ch + (theme ? '&dark=1' : '')); if (theme) await pg.evaluate(() => document.documentElement.setAttribute('data-ao-theme', 'dark'));
            const id = ch === 'talk' ? 't1' : 'q1';
            await pg.waitForSelector(`#inb-list .sms-item[data-id="${id}"] .sms-row`); await pg.click(`#inb-list .sms-item[data-id="${id}"] .sms-row`);
            await pg.waitForSelector('#inb-phrase', { timeout: 6000 }); await pg.waitForTimeout(300);
            const ids = { clear: 'inb-clear', len: 'inb-len', ph: 'inb-phrase', mk: ch === 'talk' ? 'inb-mkdraft' : null, send: 'inb-send', ta: 'inb-text' };
            const m0 = await measure(pg, ids); checkRow(m0, L, v, (BASE[ch] || {})[v.w], ch === 'talk', ch === 'talk' ? '보내기' : '등록'); console.log(`     ${L} 폭 = 지우기 ${m0.clear && m0.clear.w} · 문구 ${m0.ph && m0.ph.w}${ch === 'talk' ? ' · 초안 ' + (m0.mk && m0.mk.w) : ''} · 답 ${m0.send && m0.send.w} · 글자 수 ${m0.len ? m0.len.w : '숨김'} · 줄 ${m0.rowW}`);
            if (ch === 'qna') ok(!(await pg.$('#inb-mkdraft')) && ['답변 등록', '이대로 등록', '고쳐서 등록'].includes(await pg.getAttribute('#inb-send', 'aria-label')), `${L} 초안 없는 탭 = [지우기][글자 수][CS문구함][등록] · aria-label 「답변 등록」 계열(초안이 든 칸이면 「이대로 등록」)`);
            const sendCount = async () => (await (await fetch(B2 + '/__mock/log')).json()).log.filter(x => x.op === 'send').length;
            await sheetChecks(pg, L, v, ids, { theme, history: false, sendCount, lenOk: async () => /자/.test(await pg.evaluate(() => document.getElementById('inb-len').textContent)) && await pg.isEnabled('#inb-send') });
            if (st.admin) {   // 관리자 편집: 종류·문구 추가 → 저장(PUT 꼴) → 목록에 보임 · 409 안내
                await pg.click('#inb-phrase'); await pg.waitForSelector('#akm-ph-edit');
                await pg.click('#akm-ph-edit'); await pg.waitForSelector('#akm-ph-save');
                await pg.click('#akm-ph-addc'); await pg.locator('[data-cname]').last().fill('시험 새 종류');
                await pg.click('#akm-ph-addi'); await pg.locator('.akm-ph-eitem:has([data-itext]:focus) [data-icat]').selectOption({ label: '시험 새 종류' });   // 새 문구는 첫 종류 묶음 끝에 붙음 → 그 문구의 종류 칸을 고름(고르면 그 종류 묶음 끝으로 옮겨짐)
                await pg.locator('[data-ititle]').last().fill('시험 제목'); await pg.locator('[data-itext]').last().fill('시험 새 문구 ○○');
                await pg.click('#akm-ph-save'); await pg.waitForSelector('#akm-ph:not([hidden]) .akm-ph-item[data-id]', { timeout: 5000 }).catch(async e => { console.log('     [진단] puts', st.puts.length, 'toast', JSON.stringify(await pg.evaluate(() => (document.querySelector('.toast, #toast, .akm-toast') || {}).textContent || '')), 'hidden', await pg.evaluate(() => document.getElementById('akm-ph').hidden), JSON.stringify(await pg.evaluate(() => (document.getElementById('akm-ph-body') || {}).textContent.slice(0, 300)))); throw e; }); await pg.waitForTimeout(200);
                const put = st.puts[0] || {};
                ok(st.puts.length === 1 && put.cats.length === 4 && put.cats[3].name === '시험 새 종류' && put.cats.every((c, i) => c.order === i) && put.items.length === 4 && put.items[3].title === '시험 제목' && put.items[3].text === '시험 새 문구 ○○' && put.items[3].cat === put.cats[3].id && put.base === '' && put.items.every((x, i) => x.order === i),
                    `${L} 편집 저장 = PUT 1번 · 대표 꼴(cats{id,name,order} · items{id,cat,order,title,text}) · base`, put);
                ok(await pg.evaluate(() => [...document.querySelectorAll('#akm-ph .akm-ph-cat')].map(c => c.textContent.trim()).includes('시험 새 종류') && [...document.querySelectorAll('#akm-ph .akm-ph-ttl')].some(t => t.textContent === '시험 제목')), `${L} 저장 뒤 판에 새 종류·제목이 바로 보임`);
                // 순서 바꾸기·지우기(두 번 누름)
                await pg.click('#akm-ph-edit'); await pg.waitForSelector('#akm-ph-save');
                await pg.locator('.akm-ph-mv[data-mv="c"][data-i="3"][data-d="-1"]').click();
                const delc = pg.locator('[data-delc]').first(); await delc.click(); const armTxt = await pg.locator('[data-delc]').first().textContent();
                ok(/문구 1개도 지워져요/.test(armTxt), `${L} 문구 있는 종류 지우기 = 한 번 더 확인(창 없이 단추 글)`, armTxt);
                await pg.click('#akm-ph-cancel'); ok(st.puts.length === 1 && await pg.locator('#akm-ph-save').count() === 0, `${L} [취소] = 저장 0 · 보기로 돌아감`);
                st.conflict = true; await pg.click('#akm-ph-edit'); await pg.locator('[data-itext]').first().fill('시험 바꾼 글'); await pg.click('#akm-ph-save'); await pg.waitForTimeout(400);
                ok(st.puts.length === 2 && await pg.locator('#akm-ph-save').count() === 1 && await pg.inputValue('[data-itext]') === '시험 바꾼 글', `${L} 409 = 편집 그대로 남음(친 글 안 날아감)`);
                // ① 판 안 작은 단추 44px(.desk-btn.sm 40 을 이김)
                const hs = await pg.evaluate(() => ['#akm-ph-addc', '#akm-ph-addi', '#akm-ph-reload', '#akm-ph-save', '#akm-ph-cancel'].map(s => { const n = document.querySelector(s); return [s, n ? Math.round(n.getBoundingClientRect().height) : 0]; }));
                ok(hs.every(h => h[1] >= 44), `${L} 편집판 단추(+종류 추가·+문구 추가·다시 불러오기·저장·취소) 44px`, hs);
                // ② 409 뒤 = 「다시 불러오기」 · 고친 게 있으면 한 번 더 · 누르면 서버 최신으로 편집판을 다시 그림
                const w409 = await pg.evaluate(() => { const w = document.querySelector('.akm-ph-warn'); return w ? w.textContent : ''; });
                ok(/다른 분이 먼저 고쳤어요/.test(w409) && await pg.textContent('#akm-ph-reload') === '다시 불러오기', `${L} 409 = 「다른 분이 먼저 고쳤어요 — 다시 불러와 주세요」 + [다시 불러오기]`, w409);
                await pg.click('#akm-ph-save'); await pg.waitForTimeout(300);
                ok(st.puts.length === 3 && await pg.locator('#akm-ph-reload').count() === 1, `${L} 그대로 또 저장 = 또 409 · 안내 그대로(옛 시각으로 덮지 않음)`);
                const g0 = st.gets; await pg.click('#akm-ph-reload'); await pg.waitForTimeout(200);
                ok(/한 번 더/.test(await pg.textContent('#akm-ph-reload')) && /버려져요/.test(await pg.textContent('.akm-ph-warn')) && st.gets === g0, `${L} 고친 게 있으면 [다시 불러오기] 첫 누름 = 「지금 친 고침은 버려져요 · 한 번 더」(불러오기 0)`);
                st.conflict = false; st.data.items[0].text = '서버 최신 글'; await pg.click('#akm-ph-reload'); await pg.waitForTimeout(500);
                ok(st.gets === g0 + 1 && await pg.locator('#akm-ph-reload').count() === 0 && await pg.inputValue('[data-itext]') === '서버 최신 글' && await pg.locator('#akm-ph-save').count() === 1, `${L} 한 번 더 = GET 1번 · 서버 최신으로 편집판 다시 그림 · 안내 사라짐`);
                await pg.click('#akm-ph-save'); await pg.waitForTimeout(400);
                ok(st.puts.length === 4 && st.puts[3].base === 'T1' && st.puts[3].items[0].text === '서버 최신 글', `${L} 다시 불러온 뒤 저장 = 새 시각(base T1)으로 PUT · 저장됨`, st.puts[3] && st.puts[3].base);
                // ④ 편집판 = 종류별 묶음 · ▲▼ 는 같은 종류 안에서만 · 누른 단추로 포커스
                await pg.click('#akm-ph-edit'); await pg.waitForSelector('#akm-ph-save');
                const gr = await pg.evaluate(() => [...document.querySelectorAll('.akm-ph-egroup')].map(g => ({ h: g.querySelector('.akm-ph-egh').firstChild && g.querySelector('.akm-ph-egh').textContent, sel: [...g.querySelectorAll('[data-icat]')].map(s => s.value) })));
                const cats = st.data.cats.map(c => c.id);
                ok(gr.length === cats.length && gr.every((g, i) => g.sel.every(v => v === cats[i])), `${L} 편집판 문구 = 종류별 묶음 ${gr.length}개(묶음 안 문구는 모두 그 종류)`, gr);
                await pg.click('#akm-ph-addi'); await pg.waitForTimeout(150);   // 새 문구 = 첫 종류 묶음 끝
                const nid = await pg.evaluate(() => { const g = document.querySelector('.akm-ph-egroup'); const a = g.querySelectorAll('[data-icat]'); return a.length === 2 ? a[1].dataset.id : ''; });
                ok(!!nid && await pg.evaluate(() => document.activeElement && document.activeElement.matches('[data-itext]')), `${L} + 문구 추가 = 첫 종류 묶음 끝에 붙고 글 칸에 포커스`);
                await pg.locator('[data-itext]').nth(1).fill('시험 둘째 글');
                await pg.click(`.akm-ph-mv[data-mv="i"][data-id="${nid}"][data-d="-1"]`); await pg.waitForTimeout(150);
                const mvd = await pg.evaluate(id => { const g = document.querySelector('.akm-ph-egroup'), a = [...g.querySelectorAll('[data-icat]')].map(s => s.dataset.id), f = document.activeElement; return { a, fid: f && f.dataset.id, fd: f && f.dataset.d, up0: g.querySelector('.akm-ph-mv[data-d="-1"]').disabled, lastDown: [...document.querySelectorAll('.akm-ph-egroup')].map(x => { const b = x.querySelectorAll('.akm-ph-mv[data-mv="i"][data-d="1"]'); return b.length ? b[b.length - 1].disabled : true; }) }; }, nid);
                ok(mvd.a[0] === nid && mvd.fid === nid && mvd.fd === '1' && mvd.up0 && mvd.lastDown.every(Boolean), `${L} ▲ = 묶음 안에서 위로 · 맨 위라 ▲ 꺼짐 → 포커스는 같은 문구 ▼ · 묶음마다 끝 ▼ 꺼짐(다른 종류로 안 넘어감)`, mvd);
                // ③ 고친 게 있으면 Esc·덮개·× 로 닫을 때 한 번 더
                for (const [n, fn] of [['Esc', () => pg.keyboard.press('Escape')], ['×', () => pg.click('#akm-ph .akm-ph-x')], ['덮개', () => pg.mouse.click(10, 10)]]) {
                    if (await pg.evaluate(() => document.getElementById('akm-ph').hidden)) { await pg.click('#inb-phrase'); await pg.waitForSelector('#akm-ph-edit'); await pg.click('#akm-ph-edit'); await pg.waitForSelector('#akm-ph-save'); await pg.locator('[data-itext]').first().fill('시험 고침 ' + n); }
                    await fn(); await pg.waitForTimeout(200);
                    const a1 = await pg.evaluate(() => ({ open: !document.getElementById('akm-ph').hidden, warn: (document.getElementById('akm-ph-closewarn') || {}).textContent || '' }));
                    await fn(); await pg.waitForTimeout(200);
                    const a2 = await pg.evaluate(() => !document.getElementById('akm-ph').hidden);
                    ok(a1.open && /저장 안 한 고침이 사라져요/.test(a1.warn) && !a2, `${L} 편집 중 고침 있음 + ${n} = 「저장 안 한 고침이 사라져요」 한 번 → 한 번 더 ${n} = 닫힘`, [a1, a2]);
                }
                ok(st.puts.length === 4, `${L} 닫기 확인 중 저장 0(PUT 그대로 4번)`, st.puts.length);
                await pg.click('#inb-phrase'); await pg.waitForSelector('#akm-ph-edit'); await pg.click('#akm-ph-edit'); await pg.waitForSelector('#akm-ph-save');
                await pg.keyboard.press('Escape'); await pg.waitForTimeout(200);
                ok(!(await pg.evaluate(() => !document.getElementById('akm-ph').hidden)), `${L} 편집 중 고친 게 없으면 Esc 한 번에 바로 닫힘`);
            }
            ok(errs.length === 0, `${L} 화면 오류 0`, errs.join(' | '));
            await ctx.close();
        }
        await stressPart(browser);
        await sheetFoldPart(browser);
    } catch (e) { ok(false, '화면 검증 중단', String(e && e.stack || e)); } finally { await browser.close(); s1.kill(); s2.kill(); }
}
// ── ③ 대표 필수(12/12 「겹겹이 · 보였다 사라짐 · 느려짐 없게」) ──
async function stressPart(browser) {
    console.log('③ 겹침·사라짐·요청 수');
    {   // 문자(진짜 화면 · 틱이 도는 ao-desk.js)
        const L = '[문자 390 반복]';
        const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block', reducedMotion: 'reduce', isMobile: true, hasTouch: true });
        const st = { data: JSON.parse(JSON.stringify(FAKE)), admin: false, gets: 0, puts: [] }; await fakeApi(ctx, st);
        const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', e => errs.push(String(e)));
        const reqs = []; pg.on('request', r => { const u = new URL(r.url()); if (u.pathname.startsWith('/api/')) reqs.push({ t: Date.now(), p: u.pathname }); });
        await pg.goto(B1 + '/', { waitUntil: 'domcontentloaded' });
        await pg.evaluate(() => { localStorage.setItem('jwt_token', 'mock.token.610'); localStorage.setItem('jwt_user', JSON.stringify({ id: 8, name: '시험직원', position: '대리', role: 'user' })); localStorage.setItem('akm_last_page', 'agent-office'); localStorage.removeItem('akm_ao_theme'); });
        const openThread = async (id) => {
            if (await pg.evaluate(() => { const m = document.getElementById('desk-plus'); return !!m && m.hidden; }) && !(await pg.evaluate(() => document.body.classList.contains('sms-win-open')))) { await pg.click('#desk-plus-btn'); await pg.waitForTimeout(200); }
            if (!(await pg.evaluate(() => document.body.classList.contains('sms-win-open')))) { await pg.click('#desk-sms-now'); await pg.waitForTimeout(700); }
            for (const sel of ['#sms-th-back', '#sms-th-x']) { const b = await pg.$(sel); if (b && await b.isVisible()) { await b.tap(); await pg.waitForTimeout(300); break; } }
            await pg.locator(`#sms-list .sms-item[data-id="${id}"] > .sms-row`).tap({ timeout: 5000 });
            await pg.waitForFunction(id => { const t = document.getElementById('sms-thread'); return t && t.dataset.id === String(id) && document.getElementById('sms-phrase'); }, id, { timeout: 6000 });
        };
        await pg.reload({ waitUntil: 'networkidle' }).catch(() => { }); await pg.waitForTimeout(1400); await post(B1, '/__mock/reset');
        await pg.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await pg.waitForTimeout(700);
        await openThread(6);
        // 새로 고침 뒤 대화를 연 순간부터 10초 동안 0.5초마다 = 처음 보인 뒤 한 번도 안 사라짐(틱·다시 그리기 사이)
        const t0 = Date.now(); const seen = [];
        for (let i = 0; i < 20; i++) { seen.push(await pg.evaluate(() => { const b = document.querySelectorAll('#sms-phrase'); return b.length === 1 && !!b[0].offsetParent ? 1 : b.length > 1 ? 2 : 0; })); await pg.waitForTimeout(500); }
        const first = seen.indexOf(1);
        ok(first === 0 && seen.every(x => x === 1), `${L} 새로 고침 뒤 10초(0.5초마다 20번) = 단추가 처음부터 있고 한 번도 안 사라짐 · 겹침 0`, seen.join(''));
        const idle = reqs.filter(r => r.t >= t0); const phIdle = idle.filter(r => /reply-phrases/.test(r.p)).length;
        const byPath = {}; idle.forEach(r => { byPath[r.p] = (byPath[r.p] || 0) + 1; });
        ok(phIdle === 0, `${L} 판을 안 열면 문구 요청 0(주기 호출·폴링 0) · 그 10초 요청 = ${JSON.stringify(byPath)}`, byPath);
        // 대화 바꾸기 10번 → 단추 줄마다 정확히 1개
        let dup = 0; for (let i = 0; i < 10; i++) { await openThread(i % 2 ? 6 : 1); const n = await pg.evaluate(() => [...document.querySelectorAll('.sms-reply-row')].filter(r => r.offsetParent).map(r => r.querySelectorAll('.sms-phrase').length)); if (!(n.length === 1 && n[0] === 1)) dup++; }
        ok(dup === 0, `${L} 대화 바꾸기 10번 = 보이는 단추 줄 1개 · CS문구함 정확히 1개(어긋남 ${dup})`);
        // 열기·닫기 20번 → 판·덮개 한 벌 · GET 1~2번 · 뒤로가기 칸 한 겹
        const g0 = st.gets; const hb = [];
        for (let i = 0; i < 20; i++) {
            await pg.tap('#sms-phrase'); await pg.waitForSelector('#akm-ph:not([hidden]) .akm-ph-item');
            hb.push(await pg.evaluate(() => { try { return Number(history.state && history.state.aoDesk) || 0; } catch (e) { return -1; } }));
            if (i % 3 === 0) await pg.keyboard.press('Escape'); else if (i % 3 === 1) await pg.tap('#akm-ph .akm-ph-x'); else await pg.tap('#akm-ph .akm-ph-back', { position: { x: 20, y: 20 } });
            await pg.waitForTimeout(120);
        }
        const cnt = await pg.evaluate(() => ({ ph: document.querySelectorAll('#akm-ph, .akm-ph').length, back: document.querySelectorAll('.akm-ph-back').length, card: document.querySelectorAll('.akm-ph-card').length, open: !document.getElementById('akm-ph').hidden }));
        ok(cnt.ph === 1 && cnt.back === 1 && cnt.card === 1 && !cnt.open, `${L} 열기·닫기 20번(Esc·×·덮개 돌아가며) = 판 1 · 덮개 1 · 카드 1 · 닫힌 채`, cnt);
        ok(st.gets - g0 <= 1 && st.gets >= 1 && st.gets <= 2, `${L} 문구 GET = 열기 20번에 ${st.gets - g0}번 더(전체 ${st.gets}번 · 60초 기억)`, st.gets);
        ok(hb.every(x => x === hb[0]) && hb[0] > 0, `${L} 열 때마다 뒤로가기 칸 한 겹(깊이 ${[...new Set(hb)].join('/')} · 쌓이지 않음)`, hb);
        // 열기 20번 뒤 문구 한 번 누름 = 한 번만 들어감(누름 처리 중복 0)
        await pg.fill('#sms-text', ''); await pg.tap('#sms-phrase'); await pg.waitForSelector('#akm-ph:not([hidden]) .akm-ph-item');
        await pg.tap('#akm-ph .akm-ph-item[data-id="pb"]'); await pg.waitForTimeout(250);
        ok(await pg.inputValue('#sms-text') === '시험 감사 글', `${L} 문구 한 번 누름 = 답 칸에 한 번만(중복 0)`, await pg.inputValue('#sms-text'));
        ok(errs.length === 0, `${L} 화면 오류 0`, errs.join(' | '));
        await ctx.close();
    }
    {   // 톡톡·상품문의·주문문의 탭 오가기(ao-inbox.js)
        const L = '[손님 연락 탭 반복]';
        const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce', isMobile: true, hasTouch: true });
        const st = { data: JSON.parse(JSON.stringify(FAKE)), admin: false, gets: 0, puts: [] }; await fakeApi(ctx, st);
        await ctx.route('**/__inbox.html*', async route => { const r = await route.fetch(); const b = (await r.text()).replace('<script src="/ao-inbox.js"></script>', '<script src="/ao-inbox.js"></script><script src="/ao-phrases.js"></script>'); return route.fulfill({ response: r, body: b }); });
        const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', e => errs.push(String(e)));
        await post(B2, '/__mock/reset'); await pg.goto(B2 + '/__inbox.html?ch=talk');
        const IDS = { talk: ['t1', 't2'], qna: ['q1', 'q3'], inquiry: ['i1', 'i2'] }; let bad = 0, opened = 0;
        for (let i = 0; i < 10; i++) {
            const ch = ['talk', 'qna', 'inquiry'][i % 3];
            for (const sel of ['#inb-host .sms-th-back', '#inb-host .sms-th-x']) { const b = await pg.$(sel); if (b && await b.isVisible()) { await b.tap(); await pg.waitForTimeout(200); break; } }   // 폰은 열린 대화가 탭 줄을 덮음 → 먼저 접음
            await pg.tap(`#sms-tabs button[data-ch="${ch}"]`); await pg.waitForTimeout(250);
            for (const id of IDS[ch]) {
                const row = pg.locator(`#inb-list .sms-item[data-id="${id}"] .sms-row`); if (!(await row.count())) continue;
                for (const sel of ['#inb-host .sms-th-back', '#inb-host .sms-th-x']) { const b = await pg.$(sel); if (b && await b.isVisible()) { await b.tap(); await pg.waitForTimeout(200); break; } }
                await row.tap(); await pg.waitForTimeout(350); opened++;
                const n = await pg.evaluate(() => ({ rows: [...document.querySelectorAll('.sms-reply-row')].filter(r => r.offsetParent).map(r => r.querySelectorAll('.sms-phrase').length), all: document.querySelectorAll('#inb-phrase').length, lock: !!document.querySelector('.inb-lock') }));
                if (n.lock ? n.all !== 0 : !(n.rows.length === 1 && n.rows[0] === 1 && n.all === 1)) bad++;
            }
        }
        ok(opened >= 10 && bad === 0, `${L} 탭 오가기 10번 + 대화 바꾸기 ${opened}번 = 단추 줄마다 CS문구함 정확히 1개(잠긴 대화는 0) · 어긋남 ${bad}`);
        const tab = await pg.$('#inb-phrase'); if (tab) { for (let i = 0; i < 20; i++) { await pg.tap('#inb-phrase'); await pg.waitForSelector('#akm-ph:not([hidden])'); await pg.keyboard.press('Escape'); await pg.waitForTimeout(80); } }
        const cnt = await pg.evaluate(() => ({ ph: document.querySelectorAll('.akm-ph').length, back: document.querySelectorAll('.akm-ph-back').length }));
        ok(cnt.ph === 1 && cnt.back === 1 && st.gets >= 1 && st.gets <= 2, `${L} 열기·닫기 20번 = 판 1 · 덮개 1 · 문구 GET ${st.gets}번`, [cnt, st.gets]);
        ok(errs.length === 0, `${L} 화면 오류 0`, errs.join(' | '));
        await ctx.close();
    }
}
// ── ④ #1439-2(대표 폰 실물 뒤): 폰 판 끌어올림·내림·닫힘·톡 · 미리보기 15px 3줄 · 폴드 펼침·PC = 대화 칸 안 ──
async function openSmsPage(browser, vp, opt) {
    const ctx = await browser.newContext(Object.assign({ viewport: vp, serviceWorkers: 'block', reducedMotion: opt.motion || 'reduce' }, opt.touch ? { isMobile: true, hasTouch: true } : {}));
    const st = { data: JSON.parse(JSON.stringify(FAKE)), admin: !!opt.admin, gets: 0, puts: [] }; await fakeApi(ctx, st);
    const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', e => errs.push(String(e)));
    await pg.goto(B1 + '/', { waitUntil: 'domcontentloaded' });
    await pg.evaluate(([th, adm]) => { localStorage.setItem('jwt_token', 'mock.token.610'); localStorage.setItem('jwt_user', JSON.stringify(adm ? { id: 1, name: '시험대표', position: '대표', role: 'admin' } : { id: 8, name: '시험직원', position: '대리', role: 'user' })); localStorage.setItem('akm_last_page', 'agent-office'); if (th) localStorage.setItem('akm_ao_theme', th); else localStorage.removeItem('akm_ao_theme'); }, [opt.theme || '', !!opt.admin]);
    await pg.reload({ waitUntil: 'networkidle' }).catch(() => { }); await pg.waitForTimeout(1400); await post(B1, '/__mock/reset');
    await pg.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await pg.waitForTimeout(800);
    if (await pg.evaluate(() => { const m = document.getElementById('desk-plus'); return !!m && m.hidden; })) { await pg.click('#desk-plus-btn'); await pg.waitForTimeout(200); }
    await pg.click('#desk-sms-now'); await pg.waitForTimeout(800);
    await pg.locator('#sms-list .sms-item[data-id="6"] > .sms-row').click({ timeout: 5000 });
    await pg.waitForFunction(() => document.getElementById('sms-phrase'), null, { timeout: 6000 }); await pg.waitForTimeout(400);
    return { ctx, pg, st, errs };
}
const cardBox = pg => pg.evaluate(() => { const el = document.getElementById('akm-ph'); const c = el && el.querySelector('.akm-ph-card'); if (!c || el.hidden) return null; const r = c.getBoundingClientRect(); return { t: Math.round(r.top), b: Math.round(r.bottom), l: Math.round(r.left), rt: Math.round(r.right), h: Math.round(r.height), vh: innerHeight, vw: innerWidth, full: (el.querySelector('.akm-ph-grip') || {}).getAttribute && el.querySelector('.akm-ph-grip').getAttribute('aria-pressed') }; });
async function drag(pg, sel, dy) {
    const b = await pg.locator(sel).boundingBox(); const x = b.x + b.width / 2, y = b.y + b.height / 2;
    await pg.mouse.move(x, y); await pg.mouse.down(); await pg.mouse.move(x, y + dy / 3, { steps: 4 }); await pg.mouse.move(x, y + dy, { steps: 6 }); await pg.mouse.up(); await pg.waitForTimeout(350);
}
async function sheetFoldPart(browser) {
    console.log('④ #1439-2 폰 판 높이·미리보기·폴드 펼침');
    for (const motion of ['reduce', 'no-preference']) {   // 줄임 설정 = 바로 · 아니면 220ms 움직임 뒤 같은 자리
        const L = `[문자 390 판 높이${motion === 'reduce' ? ' · 움직임 줄임' : ''}]`;
        const { ctx, pg, errs } = await openSmsPage(browser, { width: 390, height: 844 }, { touch: true, motion });
        await pg.tap('#sms-phrase'); await pg.waitForSelector('#akm-ph:not([hidden]) .akm-ph-item'); await pg.waitForTimeout(300);
        const b0 = await cardBox(pg);
        ok(b0 && b0.h <= Math.round(b0.vh * 0.72) + 1 && b0.h >= 200 && b0.b === b0.vh && b0.full === 'false', `${L} 처음 = 종전 꼴(72% 이하 · 문구가 적으면 더 낮음 · ${b0 && b0.h}/${b0 && b0.vh}) · 아래 끝`, b0);
        const gh = await pg.evaluate(() => { const g = document.querySelector('#akm-ph .akm-ph-grip'), r = g.getBoundingClientRect(), a = getComputedStyle(g, '::before'); return { h: Math.round(r.height), hit: Math.round(r.height - parseFloat(a.top) - parseFloat(a.bottom)), ta: getComputedStyle(g).touchAction, head: getComputedStyle(document.querySelector('#akm-ph .akm-ph-head')).touchAction, body: getComputedStyle(document.querySelector('#akm-ph .akm-ph-body')).touchAction }; });
        ok(gh.hit >= 44 && gh.ta === 'none' && gh.head === 'none' && gh.body !== 'none', `${L} 손잡이 누름 영역 ${gh.hit}px · 끌기는 손잡이·머리 줄만(목록은 종전 스크롤 ${gh.body})`, gh);
        await drag(pg, '#akm-ph .akm-ph-grip', -400);
        const b1 = await cardBox(pg);
        ok(b1 && b1.t <= 4 && b1.b === b1.vh && b1.full === 'true', `${L} 손잡이 위로 끌기 = 화면 가득(위끝 ${b1 && b1.t}px)`, b1);
        ok(await pg.evaluate(() => { const b = document.querySelector('#akm-ph .akm-ph-body'); return b.scrollHeight <= b.clientHeight + 1 || getComputedStyle(b).overflowY === 'auto'; }), `${L} 가득일 때도 목록은 판 안에서 스크롤`);
        await drag(pg, '#akm-ph .akm-ph-head', Math.round(844 * 0.28));
        const b2 = await cardBox(pg);
        ok(b2 && Math.abs(b2.h - b0.h) <= 2 && b2.full === 'false', `${L} 머리 줄 아래로 끌기 = 72%로(${b2 && b2.h})`, b2);
        await drag(pg, '#akm-ph .akm-ph-head', -300);
        const b3 = await cardBox(pg); ok(b3 && b3.t <= 4, `${L} 머리 줄 위로 끌기도 = 화면 가득`, b3);
        await pg.tap('#akm-ph .akm-ph-grip'); await pg.waitForTimeout(350);
        const b4 = await cardBox(pg); ok(b4 && Math.abs(b4.h - b0.h) <= 2 && b4.full === 'false', `${L} 손잡이 톡 = 가득 → 72%`, b4);
        await pg.tap('#akm-ph .akm-ph-grip'); await pg.waitForTimeout(350);
        const b5 = await cardBox(pg); ok(b5 && b5.t <= 4 && b5.full === 'true', `${L} 손잡이 톡 = 72% → 가득`, b5);
        await drag(pg, '#akm-ph .akm-ph-grip', 700);   // 가득에서 크게 내림 = 닫지 않고 72%
        const b5a = await cardBox(pg); ok(b5a && Math.abs(b5a.h - b0.h) <= 2 && b5a.full === 'false', `${L} 가득에서 크게 내림(700px) = 닫히지 않고 72%로`, b5a);
        ok(await pg.evaluate(() => { const c = document.querySelector('#akm-ph .akm-ph-card'); return getComputedStyle(c).paddingTop; }) === '0px', `${L} 72% 판 위 여백 0(노치 여백은 가득일 때만 · env 값 0인 화면)`);
        await pg.tap('#akm-ph .akm-ph-x'); await pg.waitForTimeout(200);
        await pg.tap('#sms-phrase'); await pg.waitForSelector('#akm-ph:not([hidden]) .akm-ph-item'); await pg.waitForTimeout(300);
        const b6 = await cardBox(pg); ok(b6 && Math.abs(b6.h - b0.h) <= 2 && b6.full === 'false', `${L} 가득에서 닫고 다시 열면 72%부터`, b6);
        await drag(pg, '#akm-ph .akm-ph-grip', 260);
        const b7 = await cardBox(pg);
        ok(b7 === null && await pg.evaluate(() => { const t = document.getElementById('sms-text'); return !!t && !!t.offsetParent && document.body.classList.contains('sms-win-open'); }), `${L} 72%에서 더 아래로 끌기 = 판만 닫힘(대화 그대로)`, b7);
        await pg.tap('#sms-phrase'); await pg.waitForSelector('#akm-ph:not([hidden]) .akm-ph-item');
        await drag(pg, '#akm-ph .akm-ph-grip', 40); const b8 = await cardBox(pg);
        ok(b8 && Math.abs(b8.h - b0.h) <= 2, `${L} 조금만 내렸다 놓으면 72% 그대로(닫히지 않음)`, b8);
        await pg.locator('#akm-ph .akm-ph-item[data-id="pb"]').tap(); await pg.waitForTimeout(200);
        ok(await pg.inputValue('#sms-text') !== '' && await cardBox(pg) === null, `${L} 끈 뒤에도 문구 누름 = 종전대로 넣고 닫힘`);
        // 미리보기 15px · 3줄 · 글색
        await pg.tap('#sms-phrase'); await pg.waitForSelector('#akm-ph:not([hidden]) .akm-ph-item');
        const pv = await pg.evaluate(() => { const t = document.querySelector('#akm-ph .akm-ph-item[data-id="pa"] .akm-ph-txt'), c = document.querySelector('#akm-ph .akm-ph-cat'), tt = document.querySelector('#akm-ph .akm-ph-ttl'); const s = getComputedStyle(t); return { fs: s.fontSize, clamp: s.webkitLineClamp, lines: Math.round(t.getBoundingClientRect().height / parseFloat(s.lineHeight)), color: s.color, cat: getComputedStyle(c).fontSize, ttl: getComputedStyle(tt).fontSize }; });
        ok(pv.fs === '12.5px' && (String(pv.clamp) === 'none' || String(pv.clamp) === '') && pv.lines > 3 && pv.cat === '15px' && pv.ttl === '13px' && /102, 112, 133/.test(pv.color), `${L} 문구 글 전체(말줄임 없음) · 글 12.5px·색 #667085·종류 제목 15px·문구 제목 13px = 종전 그대로`, pv);
        ok(errs.length === 0, `${L} 화면 오류 0`, errs.join(' | '));
        await ctx.close();
    }
    {   // 야간 폰 미리보기 색 · 대비
        const L = '[문자 390 야간 미리보기]';
        const { ctx, pg, errs } = await openSmsPage(browser, { width: 390, height: 844 }, { touch: true, theme: 'dark' });
        await pg.tap('#sms-phrase'); await pg.waitForSelector('#akm-ph:not([hidden]) .akm-ph-item');
        const c = await contrast(pg, '#akm-ph .akm-ph-item[data-id="pa"] .akm-ph-txt');
        ok(c && /174, 180, 203/.test(c.fg) && c.ratio >= 4.5 && c.fs === '12.5px', `${L} 미리보기 글색 #AEB4CB·12.5px 종전 그대로 · 대비 ${c && c.ratio}`, c);
        ok(errs.length === 0, `${L} 화면 오류 0`, errs.join(' | '));
        await ctx.close();
    }
    for (const [vp, touch, theme] of [[{ width: 884, height: 1000 }, true, ''], [{ width: 884, height: 1000 }, true, 'dark'], [{ width: 1280, height: 800 }, false, '']]) {   // 폴드 펼침·PC = 대화 칸 안
        const L = `[문자 ${vp.width}×${vp.height}${theme ? ' 야간' : ''} 판 자리]`;
        const { ctx, pg, errs } = await openSmsPage(browser, vp, { touch, theme });
        if (touch) await pg.tap('#sms-phrase'); else await pg.click('#sms-phrase');
        await pg.waitForSelector('#akm-ph:not([hidden]) .akm-ph-item'); await pg.waitForTimeout(200);
        const g = await pg.evaluate(() => {
            const R = n => { const r = n.getBoundingClientRect(); return { l: +r.left.toFixed(1), r: +r.right.toFixed(1), t: +r.top.toFixed(1), b: +r.bottom.toFixed(1) }; };
            const card = document.querySelector('#akm-ph .akm-ph-card'), th = document.getElementById('sms-thread'), list = document.getElementById('sms-list'), rp = document.getElementById('sms-reply') || th.querySelector('.sms-reply'), hd = th.querySelector('.sms-th-head');
            const ch = document.querySelector('#akm-ph .akm-ph-chips'); ch.scrollLeft = ch.scrollWidth; const last = ch.lastElementChild;
            return { pop: document.getElementById('akm-ph').classList.contains('is-pop'), card: R(card), th: R(th), list: list && list.offsetParent ? R(list) : null, rp: R(rp), hd: hd ? R(hd) : null, chips: R(ch), last: R(last), sw: ch.scrollWidth, cw: ch.clientWidth };
        });
        ok(g.pop && Math.abs(g.card.l - g.th.l) <= 1 && g.card.r <= g.th.r + 0.5, `${L} 판 왼쪽 = 대화 칸 왼쪽(${g.card.l}/${g.th.l}) · 오른쪽 ${g.card.r} ≤ 칸 오른쪽 ${g.th.r}`, g);
        ok(!g.list || g.list.r <= g.card.l + 0.5 || g.list.l >= g.card.r - 0.5 || g.list.b <= g.card.t || g.list.t >= g.card.b, `${L} 목록 칸과 겹침 0(목록 ${g.list ? g.list.l + '~' + g.list.r : '안 보임'} · 판 ${g.card.l}~${g.card.r})`, g);
        ok(g.card.b <= g.rp.t + 0.5 && g.rp.t - g.card.b <= 8 && (!g.hd || g.card.t >= g.hd.b - 0.5), `${L} 답 칸 바로 위(틈 ${(g.rp.t - g.card.b).toFixed(1)}px) · 위끝 ${g.card.t} ≥ 칸 머리 아래 ${g.hd && g.hd.b}`, g);
        ok(g.last.r <= g.chips.r + 1 && g.last.l >= g.chips.l - 1, `${L} 칩 줄 = 가로 스크롤 끝까지 닿음(마지막 칩 ${g.last.r} ≤ ${g.chips.r} · 폭 ${g.sw}/${g.cw})`, g);
        console.log(`     ${L} 대화 칸 ${g.th.l}~${g.th.r} · 판 ${g.card.l}~${g.card.r}(폭 ${(g.card.r - g.card.l).toFixed(1)}) · 높이 ${(g.card.b - g.card.t).toFixed(1)} · 목록 ${g.list ? g.list.l + '~' + g.list.r : '-'}`);
        const pv = await pg.evaluate(() => { const s = getComputedStyle(document.querySelector('#akm-ph .akm-ph-item[data-id="pa"] .akm-ph-txt')); return { fs: s.fontSize, clamp: String(s.webkitLineClamp), color: s.color }; });
        ok(pv.fs === '12.5px' && (pv.clamp === 'none' || pv.clamp === '') && (theme ? /174, 180, 203/.test(pv.color) : /102, 112, 133/.test(pv.color)), `${L} PC 목록 = 글 전체(말줄임 없음) · 12.5px·색 종전 그대로(${pv.color})`, pv);
        ok(errs.length === 0, `${L} 화면 오류 0`, errs.join(' | '));
        await ctx.close();
    }
    for (const vp of [{ width: 884, height: 1000 }, { width: 1280, height: 800 }]) {   // #1439-3 편집 꼴도 대화 칸 머리 아래 ~ 답 칸 위를 꽉 · 자판·새 문자·다시 열기 뒤에도
        const L = `[문자 ${vp.width}×${vp.height} 편집 꼴 자리]`, touch = vp.width < 1000;
        const { ctx, pg, errs } = await openSmsPage(browser, vp, { touch, admin: true });
        const press = sel => touch ? pg.tap(sel) : pg.click(sel);
        const fit = () => pg.evaluate(() => {
            const el = document.getElementById('akm-ph'); if (!el || el.hidden) return null;
            const card = el.querySelector('.akm-ph-card'), th = document.getElementById('sms-thread'), rp = th.querySelector('.sms-reply'), hd = th.querySelector('.sms-th-head');
            const c = card.getBoundingClientRect(), r = rp.getBoundingClientRect(), hb = hd.getBoundingClientRect().bottom, want = Math.max(160, r.top - 4 - hb - 4);
            const b = el.querySelector('.akm-ph-body');
            return { h: Math.round(c.height), want: Math.round(want), gap: Math.round(r.top - c.bottom), top: Math.round(c.top), hb: Math.round(hb), ov: getComputedStyle(card).overflow, body: getComputedStyle(b).overflowY, edit: !!el.querySelector('#akm-ph-save') };
        });
        const good = x => x && Math.abs(x.h - x.want) <= 2 && x.gap >= 2 && x.gap <= 6 && x.top >= x.hb - 1 && x.ov === 'hidden' && x.body === 'auto';
        const KB = on => pg.evaluate(([on, H]) => { const c = document.getElementById('desk-sms'); if (on) { c.style.setProperty('--sms-vh', Math.round(H * 0.55) + 'px'); c.style.setProperty('--sms-kb', Math.round(H * 0.45) + 'px'); c.style.setProperty('--sms-vt', '0px'); c.classList.add('sms-kb-on'); } else { ['--sms-vh', '--sms-kb', '--sms-vt'].forEach(k => c.style.removeProperty(k)); c.classList.remove('sms-kb-on'); } }, [on, vp.height]);
        const steps = [];
        await press('#sms-phrase'); await pg.waitForSelector('#akm-ph:not([hidden]) .akm-ph-item'); await pg.waitForTimeout(150); steps.push(['열림', await fit()]);
        await press('#akm-ph-edit'); await pg.waitForSelector('#akm-ph-save'); await pg.waitForTimeout(150); steps.push(['편집 들어감', await fit()]);
        await KB(true); await pg.waitForTimeout(300); const kbUp = await fit(); steps.push(['자판 뜸(창 크기 그대로 · 문자 창만 줄어듦)', kbUp]);
        await KB(false); await pg.waitForTimeout(300); steps.push(['자판 내림', await fit()]);
        await post(B1, '/__mock/push', { id: 6 }); await pg.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await pg.waitForTimeout(2200); steps.push(['새 문자 도착 뒤', await fit()]);
        await press('#akm-ph-cancel'); await pg.waitForTimeout(150); steps.push(['편집 나옴', await fit()]);
        await press('#akm-ph .akm-ph-x'); await pg.waitForTimeout(150);
        await KB(true); await pg.waitForTimeout(300); await press('#sms-phrase'); await pg.waitForSelector('#akm-ph:not([hidden]) .akm-ph-item'); await pg.waitForTimeout(150);
        await press('#akm-ph-edit'); await pg.waitForSelector('#akm-ph-save'); await KB(false); await pg.waitForTimeout(400); steps.push(['자판 뜬 채 열고 편집 → 자판 내림(대표 사진 꼴)', await fit()]);
        await press('#akm-ph-cancel'); await pg.waitForTimeout(100); await press('#akm-ph .akm-ph-item[data-id="pb"]'); await pg.waitForTimeout(200);
        await press('#sms-phrase'); await pg.waitForSelector('#akm-ph:not([hidden]) .akm-ph-item'); await pg.waitForTimeout(150); steps.push(['문구 고른 뒤 다시 열기', await fit()]);
        await pg.goBack().catch(() => { }); await pg.waitForTimeout(400);
        await press('#sms-phrase'); await pg.waitForSelector('#akm-ph:not([hidden]) .akm-ph-item'); await pg.waitForTimeout(150); steps.push(['뒤로가기 뒤 다시 열기', await fit()]);
        for (const [n, x] of steps) ok(good(x) && (n === '열림' || n.startsWith('자판 뜸') || n.includes('다시 열기') || n === '편집 나옴' || x.edit), `${L} ${n} = 판 높이 ${x && x.h}(가능 높이 ${x && x.want}) · 답 칸 위 틈 ${x && x.gap}px · 판 밖 그림 0(overflow hidden · 안쪽만 스크롤)`, x);
        if (touch) {   // 펼친 채 열고 폰 폭으로 접음 → 대화 칸 지켜보기 떼짐 · 끌기 판 그대로
            const w0 = await pg.evaluate(() => window.AkmPhrases._watching());
            await pg.setViewportSize({ width: 344, height: 780 }); await pg.waitForTimeout(400);
            const w1 = await pg.evaluate(() => ({ w: window.AkmPhrases._watching(), sheet: document.getElementById('akm-ph').classList.contains('is-sheet'), open: !document.getElementById('akm-ph').hidden }));
            ok(w0 === true && w1.w === false && w1.sheet && w1.open, `${L} 넓음 → 폰 폭(344)으로 접음 = 대화 칸 지켜보기 떼짐 · 아래 판으로`, [w0, w1]);
            await pg.setViewportSize(vp); await pg.waitForTimeout(400);
            ok(await pg.evaluate(() => window.AkmPhrases._watching()), `${L} 다시 펼치면 지켜보기 다시 걸림`);
        }
        ok(kbUp && kbUp.h < steps[1][1].h, `${L} 자판이 뜨면 판도 따라 낮아지고(${kbUp && kbUp.h}) 내리면 다시 꽉 참`);
        ok(errs.length === 0, `${L} 화면 오류 0`, errs.join(' | '));
        await ctx.close();
    }
    for (const vp of [{ width: 344, height: 780 }, { width: 390, height: 844 }, { width: 884, height: 1000 }]) {   // #1439-3 편집 글 칸 = 내용 전체 높이(안쪽 스크롤 0) · 칠 때 늘어남
        const L = `[문자 ${vp.width} 편집 글 칸]`;
        const { ctx, pg, errs } = await openSmsPage(browser, vp, { touch: true, admin: true });
        await pg.tap('#sms-phrase'); await pg.waitForSelector('#akm-ph-edit'); await pg.tap('#akm-ph-edit'); await pg.waitForSelector('#akm-ph-save'); await pg.waitForTimeout(150);
        const t0 = await pg.evaluate(() => [...document.querySelectorAll('#akm-ph [data-itext]')].map(t => ({ sh: t.scrollHeight, ch: t.clientHeight, v: t.value.length })));
        ok(t0.length === 3 && t0.every(t => t.sh <= t.ch + 1) && t0[0].ch > t0[1].ch, `${L} 글 칸 = 내용 전체(안쪽 스크롤 0 · 긴 문구 ${t0[0] && t0[0].ch}px > 짧은 문구 ${t0[1] && t0[1].ch}px)`, t0);
        const ta = pg.locator('#akm-ph [data-itext]').nth(1); await ta.tap(); await pg.keyboard.press('End');
        const before = await ta.evaluate(t => ({ h: t.clientHeight, v: t.value }));
        await pg.keyboard.type('\n시험 줄 하나\n시험 줄 둘\n시험 줄 셋', { delay: 5 }); await pg.waitForTimeout(100);
        const after = await ta.evaluate(t => ({ h: t.clientHeight, sh: t.scrollHeight, v: t.value }));
        ok(after.h > before.h && after.sh <= after.h + 1 && after.v === before.v + '\n시험 줄 하나\n시험 줄 둘\n시험 줄 셋', `${L} 칠 때 높이만 따라 늘어남(${before.h} → ${after.h}px) · 친 글 그대로`, [before, after]);
        const b = await pg.evaluate(() => { const x = document.querySelector('#akm-ph .akm-ph-body'); return { sh: x.scrollHeight, ch: x.clientHeight, ov: getComputedStyle(x).overflowY }; });
        ok(b.ov === 'auto', `${L} 문구가 많아 길어지면 판 안(목록)이 스크롤 · 판 ${b.ch}/${b.sh}`, b);
        ok(errs.length === 0, `${L} 화면 오류 0`, errs.join(' | '));
        await ctx.close();
    }
    // #1439-3(대표 폴드 펼침 실물 21:52) 두 칸 꼴 단추 줄 = 답 칸(.sms-reply) 폭 기준 · 보내기가 잘리지 않음
    for (const vp of [{ width: 882, height: 1000 }, { width: 884, height: 1000 }, { width: 900, height: 1000 }, { width: 1024, height: 768 }]) for (const theme of ['', 'dark']) {
        const touch = vp.width < 1000;
        {   const L = `[문자 ${vp.width}×${vp.height}${theme ? ' 야간' : ''} 두 칸 단추 줄]`;
            const { ctx, pg, errs } = await openSmsPage(browser, vp, { touch, theme });
            const ids = { clear: 'sms-clear', len: 'sms-len', ph: 'sms-phrase', mk: 'sms-mkdraft', send: 'sms-send', ta: 'sms-text' };
            const m = await measure(pg, ids); checkRow(m, L, { w: vp.width, phone: true }, null, true, '보내기');
            const rr = await pg.evaluate(() => { const rp = document.querySelector('#sms-thread .sms-reply'); return { rp: Math.round(rp.getBoundingClientRect().right), send: Math.round(document.getElementById('sms-send').getBoundingClientRect().right), w: Math.round(rp.getBoundingClientRect().width) }; });
            ok(rr.send <= rr.rp, `${L} 보내기 오른쪽 끝 ${rr.send} ≤ 답 칸 오른쪽 끝 ${rr.rp}(답 칸 폭 ${rr.w})`, rr);
            console.log(`     ${L} 답 칸 ${rr.w} · 지우기 ${m.clear && m.clear.w} · 글자 수 ${m.len ? m.len.w : '숨김'} · CS문구함 ${m.ph && m.ph.w} · 초안 ${m.mk && m.mk.w} · 보내기 ${m.send && m.send.w}`);
            ok(errs.length === 0, `${L} 화면 오류 0`, errs.join(' | ')); await ctx.close(); }
        for (const ch of ['talk', 'qna']) {
            const L = `[${ch === 'talk' ? '톡톡' : '상품문의(초안 없음)'} ${vp.width}×${vp.height}${theme ? ' 야간' : ''} 두 칸 단추 줄]`;
            const ctx = await browser.newContext(Object.assign({ viewport: vp, reducedMotion: 'reduce' }, touch ? { isMobile: true, hasTouch: true } : {}));
            const st = { data: JSON.parse(JSON.stringify(FAKE)), admin: false, gets: 0, puts: [] }; await fakeApi(ctx, st);
            await ctx.route('**/__inbox.html*', async route => { const r = await route.fetch(); const b = (await r.text()).replace('<script src="/ao-inbox.js"></script>', '<script src="/ao-inbox.js"></script><script src="/ao-phrases.js"></script>'); return route.fulfill({ response: r, body: b }); });
            const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', e => errs.push(String(e)));
            await post(B2, '/__mock/reset'); await pg.goto(B2 + '/__inbox.html?ch=' + ch); if (theme) await pg.evaluate(() => document.documentElement.setAttribute('data-ao-theme', 'dark'));
            const id = ch === 'talk' ? 't1' : 'q1';
            await pg.waitForSelector(`#inb-list .sms-item[data-id="${id}"] .sms-row`); await pg.click(`#inb-list .sms-item[data-id="${id}"] .sms-row`); await pg.waitForSelector('#inb-phrase'); await pg.waitForTimeout(250);
            const ids = { clear: 'inb-clear', len: 'inb-len', ph: 'inb-phrase', mk: ch === 'talk' ? 'inb-mkdraft' : null, send: 'inb-send', ta: 'inb-text' };
            const m = await measure(pg, ids); checkRow(m, L, { w: vp.width, phone: true }, null, ch === 'talk', ch === 'talk' ? '보내기' : '등록');
            const rr = await pg.evaluate(() => { const rp = document.querySelector('#inb-thread .sms-reply'); return { rp: Math.round(rp.getBoundingClientRect().right), send: Math.round(document.getElementById('inb-send').getBoundingClientRect().right), w: Math.round(rp.getBoundingClientRect().width) }; });
            ok(rr.send <= rr.rp, `${L} ${ch === 'talk' ? '보내기' : '등록'} 오른쪽 끝 ${rr.send} ≤ 답 칸 오른쪽 끝 ${rr.rp}(답 칸 폭 ${rr.w})`, rr);
            console.log(`     ${L} 답 칸 ${rr.w} · CS문구함 ${m.ph && m.ph.w}${m.mk ? ' · 초안 ' + m.mk.w : ''} · ${ch === 'talk' ? '보내기' : '등록'} ${m.send && m.send.w}`);
            ok(errs.length === 0, `${L} 화면 오류 0`, errs.join(' | ')); await ctx.close();
        }
    }
    {   // 큰 글씨 설정 근사(단추 글 1.3배) · 답 칸 470(900 폭) = 넘침 0 · 보내기 가장 넓음
        const L = '[문자 900×1000 큰 글씨 1.3배 두 칸 단추 줄]';
        const { ctx, pg, errs } = await openSmsPage(browser, { width: 900, height: 1000 }, { touch: true });
        await pg.addStyleTag({ content: '.sms-reply-row .desk-btn{font-size:calc(1em*1.3)!important}' }); await pg.waitForTimeout(150);
        const m = await measure(pg, { clear: 'sms-clear', len: 'sms-len', ph: 'sms-phrase', mk: 'sms-mkdraft', send: 'sms-send', ta: 'sms-text' });
        ok(m.rowOver <= 0 && m.send && m.mk && m.send.w > m.mk.w && Math.abs(m.mk.w - m.ph.w) <= 1 && [m.clear, m.ph, m.mk, m.send].every(b => b.h >= 44 && Math.abs(b.t - m.send.t) <= 2), `${L} 넘침 0 · 한 줄 · 44px · 보내기 ${m.send && m.send.w} > 초안 ${m.mk && m.mk.w} = CS문구함 ${m.ph && m.ph.w}`, m);
        ok(errs.length === 0, `${L} 화면 오류 0`, errs.join(' | ')); await ctx.close();
    }
    {   // 톡톡 탭(ao-inbox.js) 884 = 대화 칸 안
        const L = '[톡톡 884×1000 판 자리]';
        const ctx = await browser.newContext({ viewport: { width: 884, height: 1000 }, reducedMotion: 'reduce', isMobile: true, hasTouch: true });
        const st = { data: JSON.parse(JSON.stringify(FAKE)), admin: false, gets: 0, puts: [] }; await fakeApi(ctx, st);
        await ctx.route('**/__inbox.html*', async route => { const r = await route.fetch(); const b = (await r.text()).replace('<script src="/ao-inbox.js"></script>', '<script src="/ao-inbox.js"></script><script src="/ao-phrases.js"></script>'); return route.fulfill({ response: r, body: b }); });
        const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', e => errs.push(String(e)));
        await post(B2, '/__mock/reset'); await pg.goto(B2 + '/__inbox.html?ch=talk');
        await pg.waitForSelector('#inb-list .sms-item[data-id="t1"] .sms-row'); await pg.tap('#inb-list .sms-item[data-id="t1"] .sms-row'); await pg.waitForSelector('#inb-phrase');
        await pg.tap('#inb-phrase'); await pg.waitForSelector('#akm-ph:not([hidden]) .akm-ph-item');
        const g = await pg.evaluate(() => { const R = n => { const r = n.getBoundingClientRect(); return { l: +r.left.toFixed(1), r: +r.right.toFixed(1), t: +r.top.toFixed(1), b: +r.bottom.toFixed(1) }; }; const th = document.getElementById('inb-thread'); return { card: R(document.querySelector('#akm-ph .akm-ph-card')), th: R(th), rp: R(th.querySelector('.sms-reply')) }; });
        ok(Math.abs(g.card.l - g.th.l) <= 1 && g.card.r <= g.th.r + 0.5 && g.card.b <= g.rp.t + 0.5, `${L} 판 = 대화 칸 왼쪽 선·폭 안 · 답 칸 위`, g);
        ok(errs.length === 0, `${L} 화면 오류 0`, errs.join(' | '));
        await ctx.close();
    }
}
(async () => {
    try { await serverPart(); } catch (e) { ok(false, '서버 검증 중단', String(e && e.stack || e)); }
    if (process.env.UI1439 !== '0') await uiPart();
    console.log(`\n결과 ${pass}/${pass + fail}${fail ? ' — 실패 ' + fail : ' — 전부 통과'}`); process.exit(fail ? 1 : 0);
})();
