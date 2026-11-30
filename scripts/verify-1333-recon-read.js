// #1333 검증 — 정산 대조 「!」 = 정산현황 강조(띠·달력 칸·대조 카드) + 누르면 읽음 (가짜 서버 · 실DB 0 · 외부 호출 0 · 포트 3458 · Playwright)
//   실제 today-summary.js + public/ 그대로 · 설정 표만 메모리 가짜(recon_read_<계정>)
//   ①warn 강조 ②누름 → 셋 다 사라짐·새로 고쳐도 유지 ③다른 계정 그대로 ④새 회차·판정 바뀜 → 다시 ⑤ok 없음 ⑥unpaid ⑦저장 실패 ⑧대표 아님·세무사 ⑨저장 중 떠난 조회 ⑩줄 글 = 카드 숫자 ⑪야간
//   사용: node scripts/verify-1333-recon-read.js   (PORT1333=… 로 바꿀 수 있음)
'use strict';
const path = require('path'), ROOT = path.join(__dirname, '..');
const express = require(path.join(ROOT, 'node_modules/express'));
const { chromium } = require(path.join(ROOT, 'node_modules/playwright'));
const R = require(path.join(ROOT, 'public/today-rules.js'));
const PORT = Number(process.env.PORT1333 || 3458), B = 'http://127.0.0.1:' + PORT;
let pass = 0, fail = 0; const ok = (c, t, d) => { c ? pass++ : fail++; console.log((c ? '  ✅ ' : '  ❌ ') + t + (d != null ? ' — ' + String(d).slice(0, 260) : '')); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const today = R.kstToday(), addD = n => new Date(Date.parse(today + 'T00:00:00Z') + n * 86400e3).toISOString().slice(0, 10);
const md = s => Number(s.slice(5, 7)) + '/' + Number(s.slice(8, 10));
const U = (id, role, position) => ({ id, username: 'u' + id, name: '시험' + id, role, position, color: '#4F46E5' });
const USERS = { owner: U(1, 'admin', '대표'), owner2: U(5, 'admin', '대표'), admin2: U(3, 'admin', '과장'), staff: U(2, 'staff', '대리'), acct: U(4, 'accountant', '세무사') };
const S = { status: 'warn', round: 0, postFail: false, delay: 0, cfg: new Map(), writes: [] };
const row = (exp, bs, be, status, o) => Object.assign({ expect_date: exp, basis_start: bs, basis_end: be, complete_date: status === 'unpaid' ? null : exp, pay_amount: 60000000, commission: -3000000, benefit: -1000, return_care: -2000, deduction: 0, settle_amount: 56980854, case_total: 56980854, in_period: 56980854, in_period_count: 100, carried_in: 0, carried_in_count: 0, unknown_amount: 0, unknown_count: 0, pending_out_count: 0, reversal: 0, reversal_count: 0, other_adj: 0, other_detail: {}, input_sum: 57297028, input_dates: [], diff1: 310000, status }, o);
const E = () => S.round ? today : addD(-1);
const RECON = () => { const rows = [row(addD(-5), addD(-6), addD(-6), 'ok', { diff1: 0 }), row(addD(-1), addD(-4), addD(-2), S.round ? 'ok' : S.status)]; if (S.round) rows.push(row(today, addD(-1), addD(-1), S.status)); return { today, rows }; };
const SS = () => [-1, -2, -4, -6].map(n => ({ date: addD(n) + 'T00:00:00', current_cash: 1000000, settlement_scheduled: 50000000, unsettled: 1000 }));
let TS_MOD; const clear = () => TS_MOD._t.clear();
function server() {
    const app = express(); app.use(express.json());
    const auth = (q, s, n) => { const u = USERS[String(q.headers.authorization || '').replace('Bearer ', '')]; if (!u) return s.status(401).json({ error: '인증' }); q.user = u; n(); };
    const pool = { query: async (sql, p) => {
        if (/'today_summary'/.test(sql)) return { rows: [] };
        if (/pending_orders/.test(sql)) return { rows: [{ n: 0 }] };
        if (/^SELECT value FROM agent_office_config WHERE key = [$]1/.test(sql)) return { rows: S.cfg.has(p[0]) ? [{ value: JSON.parse(S.cfg.get(p[0])) }] : [] };
        if (/^INSERT INTO agent_office_config/.test(sql)) { S.writes.push(p[0]); if (S.postFail) throw new Error('가짜 저장 실패'); S.cfg.set(p[0], p[1]); return { rows: [] }; }
        throw new Error('모르는 쿼리 ' + sql.slice(0, 60));
    } };
    app.use((q, s, n) => { if (q.path === '/api/today-summary' && S.delay) { const j = s.json.bind(s), d = S.delay; s.json = v => { setTimeout(() => j(v), d); return s; }; } n(); });
    TS_MOD = require(path.join(ROOT, 'today-summary.js'))(app, { pool, authMiddleware: auth, log: { error() { } } });
    app.get('/api/auth/me', auth, (q, s) => s.json(q.user));
    app.get('/api/agent-office/settle-recon', auth, (q, s) => q.user.role === 'admin' ? s.json(RECON()) : s.status(403).json({ error: 'x' }));
    app.get('/api/settlement-status', auth, (q, s) => s.json(SS()));
    app.get('/api/agent-office/response-stats', auth, (q, s) => s.json({ channels: { talk: { open: 1 } } }));
    app.get('/api/order-memo', auth, (q, s) => s.json({ ok: true, entries: [] }));
    app.get('/api/agent-office/experience', auth, (q, s) => s.json({ ok: true, items: [] }));
    app.get('/api/notifications/unread-count', auth, (q, s) => s.json({ count: 0 }));
    app.all('/api/*', auth, (q, s) => s.json(q.method === 'GET' ? (/list|s$/.test(q.path) ? [] : {}) : { ok: true }));
    app.use(express.static(path.join(ROOT, 'public')));
    return new Promise(r => { const s = app.listen(PORT, '127.0.0.1', () => r(s)); });
}
const post = (tok, body) => fetch(B + '/api/today-summary/recon-read', { method: 'POST', headers: { authorization: 'Bearer ' + tok, 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(r => r.status);
const errs = [];
(async () => {
    const srv = await server(), br = await chromium.launch();
    const open = async (who, w, theme) => {
        const touch = w < 900, cx = await br.newContext({ viewport: { width: w, height: 900 }, ...(touch ? { isMobile: true, hasTouch: true } : {}) });
        await cx.addInitScript(([k, u, th]) => { localStorage.setItem('jwt_token', k); localStorage.setItem('jwt_user', JSON.stringify(u)); localStorage.setItem('akm_ao_theme', th); }, [who, USERS[who], theme || 'light']);
        const pg = await cx.newPage(); pg.on('pageerror', e => errs.push(who + '/' + w + ' ' + e.message));
        await pg.goto(B + '/', { waitUntil: 'load' }); await sleep(1800);
        return { cx, pg };
    };
    const goSS = async pg => { await pg.evaluate(() => notiGo('settlement:settlement-status')); await sleep(1500); };
    const st = pg => pg.evaluate(() => ({ badge: !!document.querySelector('.nav-item[data-page="settlement"] .nav-badge'), band: !!document.querySelector('#today-band [data-ts="recon"]'), bar: !!document.querySelector('#ss-why-bar .ss-why'), cells: [...document.querySelectorAll('.ss-cal-why .ss-cal-num')].map(x => +x.textContent), card: !!document.querySelector('#ss-recon-card .ss-why'), warnBadge: !!document.querySelector('#ss-recon-card .ss-recon-badge.warn'), note: !!document.querySelector('#ss-recon-card .ss-recon-neg'), txt: (document.querySelector('#ss-why-bar .ss-why') || {}).innerText || '', over: document.documentElement.scrollWidth - innerWidth }));
    const pick = (pg, d) => pg.evaluate(x => { const [y, m] = x.split('-'); ssCalYear = +y; ssCalMonth = +m - 1; ssCalClick(x, true); }, d);
    const reset = (status, round) => { S.status = status; S.round = round || 0; S.postFail = false; S.delay = 0; S.cfg.clear(); S.writes = []; clear(); };
    const flat = t => t.split('\n').join(' | ');
    try {
        for (const w of [390, 884]) {
            console.log('\n— 폭 ' + w); reset('warn');
            let { cx, pg } = await open('owner', w); await goSS(pg); await pick(pg, addD(-2)); await sleep(600);
            let a = await st(pg);
            ok(a.badge && a.band && a.bar && a.card && a.cells.length >= 1, '① warn = 메뉴 「!」·일정 띠·맨 위 까닭·대조 카드·달력 칸 강조', JSON.stringify(a.cells));
            ok(a.txt.includes(md(addD(-4)) + '~' + md(addD(-2)) + ' 발송분') && a.txt.includes('57,297,028') && a.txt.includes('56,980,854') && a.txt.includes('316,174원 (차이 큼)') && a.txt.includes('−310,000원'), '⑩ 까닭 글 = 카드 값(차이 316,174 · 취소·이월 310,000)', flat(a.txt));
            const cardNum = await pg.evaluate(() => document.querySelector('#ss-recon-card .ss-sc-val-total').textContent); ok(cardNum === '−316,174', '⑩ 대조 카드 큰 숫자와 같은 차이', cardNum);
            ok(a.over <= 0, '가로 넘침 0', a.over);
            const box = await pg.evaluate(() => [...document.querySelectorAll('.ss-why')].map(x => Math.round(x.getBoundingClientRect().height))); ok(box.length === 2 && box.every(h => h >= 44), '누름 높이 44 이상', box.join(','));
            await pick(pg, addD(-6)); await sleep(500); a = await st(pg); ok(a.bar && !a.card && a.badge, '다른 날짜 카드에는 까닭 줄 없음 · 맨 위 띠는 그대로');
            await pick(pg, addD(-2)); await sleep(900); a = await st(pg); ok(a.badge && a.card && S.writes.length === 0, '⑤-2 열기·날짜 누름만으로는 안 꺼짐(저장 0)');
            const sel = w === 390 ? '#ss-why-bar .ss-why' : '#ss-recon-card .ss-why';
            S.postFail = true; await pg.tap(sel); await sleep(900); a = await st(pg);
            const tst = await pg.evaluate(() => (document.querySelector('.toast-message') || {}).textContent || '');
            ok(a.badge && a.bar && a.card && /못 했어요/.test(tst), '⑦ 저장 실패 = 알림 한 줄·강조 그대로·화면 삶', tst); S.postFail = false;
            await pg.tap(sel); await sleep(900); a = await st(pg);
            ok(!a.badge && !a.band && !a.bar && !a.card && !a.cells.length, '② 누름(tap) → 메뉴 「!」·띠·강조 모두 사라짐');
            ok(a.warnBadge && a.note, '② 대조 카드 판정(차이 큼)·까닭 줄은 종전대로 남음');
            ok(S.cfg.has('recon_read_1') && S.cfg.size === 1, '② 서버 저장 = 이 계정 한 줄', [...S.cfg.entries()].join(' '));
            await pg.reload({ waitUntil: 'load' }); await sleep(1800); await goSS(pg); await pick(pg, addD(-2)); await sleep(500); a = await st(pg); ok(!a.badge && !a.band && !a.bar && !a.cells.length, '② 새로 고쳐도 유지');
            const o2 = await open('owner2', w); await goSS(o2.pg); const b = await st(o2.pg); ok(b.badge && b.bar, '③ 다른 대표 계정 = 그대로 뜸'); await o2.cx.close();
            S.round = 1; clear(); await pg.evaluate(() => tsLoad(true)); await sleep(1500); await pick(pg, addD(-1)); await sleep(500); a = await st(pg);
            ok(a.badge && a.bar && a.card && a.txt.includes(md(addD(-1)) + ' 발송분'), '④ 새 회차 warn = 화면 안 닫아도 다시 뜸(낡은 회차 목록 다시 읽음)', a.txt.split('\n')[0]);
            await cx.close();
        }
        console.log('\n— 판정별·계정별');
        reset('warn'); await post('owner', { expect_date: E(), status: 'warn' }); S.status = 'unpaid'; clear();
        let { cx, pg } = await open('owner', 1280); await goSS(pg); await pick(pg, addD(-2)); await sleep(500); let a = await st(pg);
        ok(a.badge && a.bar && /미입금/.test(a.txt) && /완료 기록이 없어요/.test(a.txt), '⑥④ 같은 회차 warn → unpaid = 다시 뜸 · 미입금 까닭', flat(a.txt));
        await pg.click('#ss-why-bar .ss-why'); await sleep(800); a = await st(pg); ok(!a.badge && !a.bar, '⑥ 미입금도 누르면 사라짐');
        S.status = 'warn'; clear(); await pg.evaluate(() => tsLoad(true)); await sleep(1500); a = await st(pg); ok(a.badge && a.bar, '④ unpaid → warn 으로 다시 바뀜 = 다시 뜸');
        S.delay = 1500; const late = pg.evaluate(() => tsLoad(true)); await sleep(400); await pg.click('#ss-why-bar .ss-why'); await late; await sleep(600); a = await st(pg); ok(!a.badge && !a.bar, '⑨ 읽음 전에 떠난 조회가 늦게 와도 되살아나지 않음'); S.delay = 0;
        await cx.close();
        reset('ok'); ({ cx, pg } = await open('owner', 1280)); await goSS(pg); a = await st(pg); ok(!a.badge && !a.band && !a.bar && !a.cells.length, '⑤ ok 회차 = 처음부터 없음'); await cx.close();
        reset('warn');
        for (const who of ['admin2', 'staff', 'acct']) { ({ cx, pg } = await open(who, 1280)); if (who === 'admin2') await goSS(pg); a = await st(pg); ok(!a.badge && !a.band && !a.bar && !a.cells.length && !a.card, '⑧ ' + who + ' = 강조·배지 없음'); await cx.close(); }
        const codes = []; for (const who of ['admin2', 'staff', 'acct']) codes.push(await post(who, { expect_date: E(), status: 'warn' })); ok(codes.join() === '403,403,403' && !S.writes.length, '⑧ 대표 아님 읽음 저장 = 403·쓰기 0', codes.join());
        const bad = [await post('owner', {}), await post('owner', { expect_date: 'x', status: 'warn' }), await post('owner', { expect_date: E(), status: 'ok' })]; ok(bad.join() === '400,400,400' && !S.writes.length, '값 이상 = 400·쓰기 0', bad.join());
        ({ cx, pg } = await open('owner', 390, 'dark')); await goSS(pg);
        const c = await pg.evaluate(() => { const L = s => s.match(/[0-9.]+/g).map(Number).slice(0, 3).map(v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }).reduce((t, v, i) => t + v * [.2126, .7152, .0722][i], 0); const w = document.querySelector('.ss-why'), bg = L(getComputedStyle(w).backgroundColor); return [...w.children].map(x => { const f = L(getComputedStyle(x).color); return +((Math.max(f, bg) + .05) / (Math.min(f, bg) + .05)).toFixed(1); }); });
        ok(c.length === 4 && c.every(x => x >= 4.5), '⑪ 야간 글 대비 4.5 이상', c.join(', ')); await cx.close();
        ok(!errs.length, '화면 오류 0', errs.join(' / '));
    } catch (e) { fail++; console.log('  ❌ 중단 ' + e.stack); }
    await br.close(); srv.close(); console.log(`\n══ 합계 ${pass}/${pass + fail}`); process.exit(fail ? 1 : 0);
})();
