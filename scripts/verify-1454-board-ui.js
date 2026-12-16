// #1454 검증 — 대표 전용 메뉴 「신호판」 틀(public/owner-board.js · index.html 메뉴 1줄·화면 자리 · app.js 2줄) · 화면만
//   서버 = 이 스크립트의 가짜 /api(실DB·실서버 0) · 화면 html 은 노트북 신호판 폴더의 시험판이 있으면 그걸, 없으면 아주 작은 가짜 판(내용 글 0)
//   대표/관리자/직원 세 계정 · 폭 390·884·1280 + 390 야간 · 메뉴 순서 무회귀(HEAD 판과 비교) · 중계 4종 · 남의 창 메시지 무시 · 링크는 유튜브만 · 만료 때 지움
//   실행: node scripts/verify-1454-board-ui.js   (포트 = PORT1454 또는 3463 · 마지막 줄 = 합계 n/n)
'use strict';
const path = require('path'), http = require('http'), fs = require('fs'), cp = require('child_process');
const ROOT = path.join(__dirname, '..');
const express = require(path.join(ROOT, 'node_modules', 'express'));
const PORT = Number(process.env.PORT1454) || 3463;
let pass = 0, failN = 0;
const ok = (c, name, extra) => { if (c) { pass++; console.log('  ✅', name); } else { failN++; console.log('  ❌', name, extra !== undefined ? JSON.stringify(extra).slice(0, 500) : ''); } };

const SIG = path.join(ROOT, '..', '..', '문서', '★주식신호판');
const SIG2 = path.join(require('os').homedir(), 'OneDrive', '문서', '★주식신호판');
const sigDir = [SIG2, SIG].find(d => fs.existsSync(path.join(d, 'embed', 'board-embed.html')));
const REAL = !!sigDir;
const BOARD_HTML = REAL ? fs.readFileSync(path.join(sigDir, 'embed', 'board-embed.html'), 'utf8')
    : `<!doctype html><meta charset=utf-8><body><p id="verdict">시험판</p><script>const D=/*__BOARD_DATA__*/null,T=/*__BOARD_THEME__*/'',AT=/*__BOARD_ASOF__*/'',XB=/*__BOARD_EXTRA__*/null;document.documentElement.dataset.theme=T;window.addEventListener('message',e=>{if(e.source===window.parent&&e.data&&e.data.type==='akm-board-theme')document.documentElement.dataset.theme=e.data.theme;});</script>`;
const SIGNALS = REAL ? JSON.parse(fs.readFileSync(path.join(sigDir, 'site', 'signals.json'), 'utf8')) : { meta: {} };

const USERS = {
    owner: { id: 1, username: 'owner', name: '시험대표', position: '대표', color: '#4F46E5', role: 'admin', annualLeave: 0 },
    admin: { id: 2, username: 'adm', name: '시험관리', position: '실장', color: '#16a34a', role: 'admin', annualLeave: 0 },
    staff: { id: 3, username: 'stf', name: '시험직원', position: '사원', color: '#ea580c', role: 'user', annualLeave: 0 }
};
let boardMode = 'ok';
const calls = [];
const who = req => { const m = /Bearer (\w+)/.exec(req.headers.authorization || ''); return m && USERS[m[1]]; };
const app = express(); app.use(express.json());
app.get('/api/auth/me', (req, res) => { const u = who(req); if (!u) return res.status(401).json({ error: '인증' }); res.json(u); });
const ownerOnly = (req, res, next) => { const u = who(req); calls.push([req.method, req.path, u && u.username]); if (!u) return res.status(401).json({ error: '인증' }); if (!(u.role === 'admin' && u.position === '대표')) return res.status(403).json({ error: '대표만' }); next(); };
app.get('/api/owner/board', ownerOnly, (req, res) => {
    if (boardMode === 'err') return res.status(500).json({ error: '불러오지 못했어요' });
    if (boardMode === 'empty') return res.json({ html: '', signals: null, experts: null, videos: null, meta: {} });
    res.json({ html: BOARD_HTML, signals: SIGNALS, experts: null, videos: null, meta: { signals: { updated_at: '2026-12-16T03:00:00Z' } } });
});
app.get('/api/owner/stock/search', ownerOnly, (req, res) => res.json({ items: [{ code: '005930', name: '시험종목', market: 'KS' }], count: 1 }));
app.get('/api/owner/stock', ownerOnly, (req, res) => res.json({ code: req.query.code, name: '시험종목', price: 1 }));
app.get('/api/owner/video/summaries', ownerOnly, (req, res) => res.json({ items: {}, left: 10, cap: 10 }));
app.post('/api/owner/video/summary', ownerOnly, (req, res) => res.json({ ok: true, again: false, status: 'wait', id: req.body && req.body.id }));
app.use('/api', (req, res) => res.json({}));
app.use(express.static(path.join(ROOT, 'public')));

// HEAD 판 메뉴 순서(무회귀 비교용)
const headIdx = cp.execSync('git show HEAD:public/index.html', { cwd: ROOT, maxBuffer: 64 << 20 }).toString('utf8');
const navOf = html => [...html.matchAll(/class="nav-item[^"]*"[^>]*data-page="([^"]+)"/g)].map(m => m[1]);
const HEAD_NAV = navOf(headIdx);

(async () => {
    const srv = http.createServer(app); await new Promise(r => srv.listen(PORT, '127.0.0.1', r));
    const { chromium } = require(path.join(ROOT, 'node_modules', 'playwright'));
    const br = await chromium.launch();
    console.log(`화면 html = ${REAL ? '노트북 신호판 시험판' : '작은 가짜 판'}`);
    const NOW_NAV = navOf(fs.readFileSync(path.join(ROOT, 'public', 'index.html'), 'utf8'));
    ok(JSON.stringify(NOW_NAV) === JSON.stringify(HEAD_NAV.includes('owner-board') ? HEAD_NAV : HEAD_NAV.concat('owner-board')), '메뉴 순서 = 종전 그대로 + 맨 끝(내 정보 밑) 신호판 1줄', { HEAD_NAV, NOW_NAV });
    try {
        const open = async (user, w, h, dark, last) => {
            const ctx = await br.newContext({ viewport: { width: w, height: h }, hasTouch: w < 500, isMobile: w < 500 });
            const pg = await ctx.newPage(), errs = [];
            pg.on('pageerror', e => errs.push(String(e && (e.message || e))));
            await pg.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'domcontentloaded' });
            await pg.evaluate(([u, d, l]) => { localStorage.clear(); localStorage.setItem('jwt_token', u); localStorage.setItem('jwt_user', JSON.stringify({ id: 0, username: u, role: 'user' })); if (l) localStorage.setItem('akm_last_page', l); if (d) localStorage.setItem('akm_ao_theme', 'dark'); }, [user, dark, last]);
            await pg.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'load' }); await pg.waitForTimeout(2200);
            return { ctx, pg, errs };
        };
        const navShown = pg => pg.evaluate(() => { const n = document.querySelector('.nav-item[data-page="owner-board"]'); return !!n && getComputedStyle(n).display !== 'none'; });
        const active = pg => pg.evaluate(() => (document.querySelector('.page.active') || {}).id);

        // ── 직원·관리자: 메뉴 없음 · 주소(저장된 마지막 화면)로 들어와도 일정표 · 서버 부름 0
        for (const u of ['staff', 'admin']) {
            calls.length = 0;
            const { ctx, pg, errs } = await open(u, 390, 844, false, 'owner-board');
            const a1 = await active(pg), shown = await navShown(pg);
            await pg.evaluate(() => switchPage('owner-board')); await pg.waitForTimeout(400);
            const a2 = await active(pg);
            await pg.evaluate(() => switchPage('myinfo')); await pg.waitForTimeout(300);
            const a3 = await active(pg), ifr = await pg.$$eval('#page-owner-board iframe', x => x.length);
            ok(!shown && a1 === 'page-schedule' && a2 === 'page-schedule' && a3 === 'page-myinfo' && ifr === 0 && !calls.some(c => c[1] === '/api/owner/board') && errs.length === 0,
                `${u} = 메뉴 안 보임 · 저장된 화면·직접 전환 모두 일정표로 · 내 정보는 그대로 · 신호판 서버 부름 0 · 화면 오류 0`, { shown, a1, a2, a3, ifr, calls, errs });
            await ctx.close();
        }

        // ── 대표: 폭 4가지
        for (const [w, h, dark] of [[390, 844, false], [884, 1000, false], [1280, 900, false], [390, 844, true]]) {
            const tag = `대표 ${w}${dark ? ' 야간' : ''}`;
            calls.length = 0; boardMode = 'ok';
            const { ctx, pg, errs } = await open('owner', w, h, dark, null);
            const shown = await navShown(pg);
            const before = await pg.evaluate(() => [...document.querySelectorAll('.nav-item[data-page]')].filter(n => getComputedStyle(n).display !== 'none').map(n => n.dataset.page));
            await pg.evaluate(() => { if (window.toggleMobileSidebar && innerWidth < 769) toggleMobileSidebar(); });
            await pg.waitForTimeout(200);
            await pg.click('.nav-item[data-page="owner-board"]');
            await pg.waitForSelector('#page-owner-board iframe', { timeout: 8000 }).catch(() => { });
            await pg.waitForTimeout(1500);
            const F = await pg.evaluate(() => { const f = document.querySelector('#page-owner-board iframe'); const r = f && f.getBoundingClientRect();
                return { n: document.querySelectorAll('#page-owner-board iframe').length, sb: f && f.getAttribute('sandbox'), src: f && f.getAttribute('src'), h: r && Math.round(r.height), bottom: r && Math.round(innerHeight - r.bottom), over: document.documentElement.scrollWidth - innerWidth, act: (document.querySelector('.page.active') || {}).id }; });
            const fh = await pg.$('#page-owner-board iframe'); const frame = fh ? await fh.contentFrame() : null;
            const inner = frame ? await frame.evaluate(() => ({ verdict: !!document.getElementById('verdict'), theme: document.documentElement.dataset.theme || '', over: document.documentElement.scrollWidth - document.documentElement.clientWidth, load: (document.getElementById('load') || {}).innerText || '' })).catch(e => ({ err: String(e) })) : null;
            ok(shown && before[before.length - 1] === 'owner-board' && F.n === 1 && F.sb === 'allow-scripts' && !F.src && F.act === 'page-owner-board' && F.h >= 300 && F.bottom >= 0 && F.over <= 1 && inner && inner.verdict && inner.theme === (dark ? 'dark' : 'light') && inner.over <= 1,
                `${tag} = 메뉴 맨 끝에 보임 · 누르면 iframe 1개(sandbox allow-scripts 만 · 주소 없음 srcdoc) · 높이 ${F.h} · 가로 넘침 0 · 판이 그려짐 · 테마 ${dark ? '야간' : '밝음'}`, { shown, before, F, inner });

            if (w === 390 && !dark) {
                // 중계: 우리 iframe 의 부탁만 · 4종
                const relay = await frame.evaluate(async () => {
                    const ask = (kind, extra) => new Promise(res => { const id = 't' + Math.random().toString(36).slice(2); const h = e => { if (e.data && e.data.type === 'akm-board-res' && e.data.id === id) { removeEventListener('message', h); res(e.data); } }; addEventListener('message', h); parent.postMessage(Object.assign({ type: 'akm-board-req', id, kind }, extra), '*'); setTimeout(() => res({ timeout: true }), 6000); });
                    return { s: await ask('search', { q: '시험' }), q: await ask('quote', { code: '005930' }), bad: await ask('quote', { code: '../x' }), v: await ask('vsums', {}), m: await ask('vsum-make', { vid: 'dpAhhOYGt2I' }), mbad: await ask('vsum-make', { vid: 'x' }), nope: await ask('rm', {}) };
                });
                const paths = calls.map(c => c[0] + ' ' + c[1]);
                ok(relay.s.ok && relay.s.data.items[0].code === '005930' && relay.q.ok && relay.q.data.code === '005930' && !relay.bad.ok && relay.v.ok && relay.v.data.cap === 10 && relay.m.ok && relay.m.data.id === 'dpAhhOYGt2I' && !relay.mbad.ok && !relay.nope.ok
                    && paths.includes('GET /api/owner/stock/search') && paths.includes('GET /api/owner/stock') && paths.includes('GET /api/owner/video/summaries') && paths.includes('POST /api/owner/video/summary') && calls.filter(c => c[1] === '/api/owner/stock').length === 1,
                    '중계 = 종목 찾기·보기·요약 상태·요약 만들기 4종만 · 이상한 코드·영상 번호·모르는 부탁은 서버로 안 감', { relay, paths });
                // 남의 창(부모 자신)이 보낸 부탁은 무시 · 링크는 유튜브만
                const n0 = calls.length;
                const other = await pg.evaluate(async () => { window.__opened = []; window.open = (u) => { window.__opened.push(u); return null; }; window.postMessage({ type: 'akm-board-req', id: 'zz', kind: 'search', q: '1' }, '*'); await new Promise(r => setTimeout(r, 600)); return window.__opened.length; });
                await frame.evaluate(() => { parent.postMessage({ type: 'akm-board-open', url: 'https://evil.example/watch?v=aaaaaaaaaaa' }, '*'); parent.postMessage({ type: 'akm-board-open', url: 'javascript:alert(1)' }, '*'); parent.postMessage({ type: 'akm-board-open', url: 'https://www.youtube.com/watch?v=dpAhhOYGt2I' }, '*'); });
                await pg.waitForTimeout(400);
                const opened = await pg.evaluate(() => window.__opened);
                ok(calls.length === n0 && other === 0 && JSON.stringify(opened) === JSON.stringify(['https://www.youtube.com/watch?v=dpAhhOYGt2I']), '부모 창에서 보낸 부탁은 무시 · 새 창은 유튜브 주소만', { n0, n1: calls.length, opened });
                // 야간 바꿈 → iframe 에 전달
                await pg.evaluate(() => { localStorage.setItem('akm_ao_theme', 'dark'); document.dispatchEvent(new CustomEvent('akm-ao-theme', { detail: { dark: true } })); }); await pg.waitForTimeout(300);
                const th = await frame.evaluate(() => document.documentElement.dataset.theme);
                ok(th === 'dark', '야간으로 바꾸면 신호판도 야간', th);
                // 다른 메뉴 오가기
                await pg.evaluate(() => switchPage('myinfo')); await pg.waitForTimeout(300);
                const mi = await pg.evaluate(() => ({ act: (document.querySelector('.page.active') || {}).id, name: (document.getElementById('myinfo-name') || {}).textContent, tabs: document.querySelectorAll('#myinfo-tabs .ps-tab').length }));
                const bn = calls.filter(c => c[1] === '/api/owner/board').length;
                await pg.evaluate(() => switchPage('owner-board')); await pg.waitForTimeout(500);
                const again = await pg.evaluate(() => document.querySelectorAll('#page-owner-board iframe').length);
                ok(mi.act === 'page-myinfo' && mi.tabs === 4 && again === 1 && calls.filter(c => c[1] === '/api/owner/board').length === bn, '내 정보 오갔다 돌아옴 = 내 정보 탭 4개 그대로 · 신호판은 다시 안 불러옴(10분 기억)', { mi, again });
                // 만료 → 로그인 화면 + 내용 지움
                await pg.evaluate(() => akmSessionExpired()); await pg.waitForTimeout(300);
                const gone = await pg.evaluate(() => ({ ifr: document.querySelectorAll('#page-owner-board iframe').length, login: getComputedStyle(document.getElementById('login-page')).display }));
                ok(gone.ifr === 0 && gone.login !== 'none', '로그인 만료 → 로그인 화면 · 신호판 내용 지움', gone);
            }
            ok(errs.length === 0, `${tag} 화면 오류 0`, errs);
            await ctx.close();
        }

        // ── 실패·빈 자료 = 이 칸에만 안내 · 다른 메뉴 무영향
        for (const mode of ['err', 'empty']) {
            boardMode = mode;
            const { ctx, pg, errs } = await open('owner', 390, 844, false, 'owner-board');
            await pg.waitForTimeout(800);
            const M = await pg.evaluate(() => ({ act: (document.querySelector('.page.active') || {}).id, msg: (document.querySelector('#page-owner-board .ob-msg') || {}).textContent || '', btn: !!document.querySelector('#page-owner-board .ob-msg button'), ifr: document.querySelectorAll('#page-owner-board iframe').length }));
            await pg.evaluate(() => switchPage('myinfo')); await pg.waitForTimeout(300);
            const act2 = await active(pg);
            ok(M.act === 'page-owner-board' && M.ifr === 0 && M.btn && (mode === 'err' ? /불러오지 못했어요/.test(M.msg) : /아직 화면이 올라오지 않았어요/.test(M.msg)) && act2 === 'page-myinfo' && errs.length === 0,
                `서버 ${mode === 'err' ? '오류' : '빈 자료'} = 안내 한 줄 + [다시 불러오기] · 다른 메뉴 그대로 · 화면 오류 0`, { M, act2, errs });
            await ctx.close();
        }
    } catch (e) { failN++; console.log('  ❌ 검증 중단', String(e && e.stack || e).slice(0, 400)); }
    finally { await br.close(); srv.close(); }
    console.log(`\n합계 ${pass}/${pass + failN}`);
    process.exit(failN ? 1 : 0);
})();
