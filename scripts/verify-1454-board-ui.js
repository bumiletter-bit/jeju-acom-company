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
// 영상 요약 상태(가짜) · SUMST[id] = 'done'|'run'|'hold'|'fail' · 맡긴 것 MADE
let SUMST = {}; const MADE = [];
const VIDEOS = { checked_at: '2026-12-16 18:05', ok: true, people: { lee: [{ id: 'AAAAAAAAAA1', title: '옛 영상', date: '2026-12-10' }, { id: 'BBBBBBBBBB2', title: '최신 영상', date: '2026-12-15' }], kim: [] } };
const SUMRES = s => s === 'done' ? { status: 'done', done_at: '2026-12-16 18:00', result: { gist: '요지 글 [34:25] 에서 말함 · <b>굵게</b> · [1:02:03] 끝 · [99:99] 틀린 꼴', stance: '입장 글', caution: '조심 글', is_self: true } } : s === 'fail' ? { status: 'fail', error: '실패함' } : { status: s, retry_at: null };
const calls = [];
const who = req => { const m = /Bearer (\w+)/.exec(req.headers.authorization || ''); return m && USERS[m[1]]; };
// 종목 목록(가짜 3천 줄 + 이름 몇 개 · 이름은 남의 글이라 태그가 든 이름도 하나)
const STOCKS = Array.from({ length: 3000 }, (_, i) => [String(100000 + i * 7).slice(0, 6), '가짜종목' + i, i % 2 ? 'KS' : 'KQ']).concat([['005930', '삼성전자', 'KS'], ['005935', '삼성전자우', 'KS'], ['028260', '삼성물산', 'KS'], ['000660', 'SK하이닉스', 'KS'], ['035720', '카카오', 'KS'], ['323410', '카카오뱅크', 'KS'], ['086520', '에코프로', 'KQ'], ['0001A0', '영문코드종목', 'KS'], ['999990', '<img src=x onerror=alert(1)>', 'KQ']]);
const app = express(); app.use(express.json());
app.get('/api/auth/me', (req, res) => { const u = who(req); if (!u) return res.status(401).json({ error: '인증' }); res.json(u); });
const ownerOnly = (req, res, next) => { const u = who(req); calls.push([req.method, req.path, u && u.username]); if (!u) return res.status(401).json({ error: '인증' }); if (!(u.role === 'admin' && u.position === '대표')) return res.status(403).json({ error: '대표만' }); next(); };
app.get('/api/owner/board', ownerOnly, (req, res) => {
    if (boardMode === 'err') return res.status(500).json({ error: '불러오지 못했어요' });
    if (boardMode === 'empty') return res.json({ html: '', signals: null, experts: null, videos: null, meta: {} });
    res.json({ html: BOARD_HTML, signals: SIGNALS, experts: null, videos: VIDEOS, stocks: STOCKS, meta: { signals: { updated_at: '2026-12-16T03:00:00Z' } } });
});
app.get('/api/owner/stock/search', ownerOnly, (req, res) => res.json({ items: [{ code: '005930', name: '시험종목', market: 'KS' }], count: 1 }));
app.get('/api/owner/stock', ownerOnly, (req, res) => res.json({ code: req.query.code, name: req.query.code === '086520' ? '' : '시험종목', price: 1 }));
app.get('/api/owner/video/summaries', ownerOnly, (req, res) => res.json({ items: Object.fromEntries(Object.entries(SUMST).map(([k, v]) => [k, SUMRES(v)])), left: 10, cap: 10 }));
app.post('/api/owner/video/summary', ownerOnly, (req, res) => { const id = req.body && req.body.id; MADE.push(id); if (/^[A-Z]{10}\d$/.test(id || '')) SUMST[id] = 'done'; res.json({ ok: true, again: false, status: 'wait', id }); });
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
            const fh = await pg.$('#page-owner-board iframe'); let frame = fh ? await fh.contentFrame() : null;
            const inner = frame ? await frame.evaluate(() => ({ verdict: !!document.getElementById('verdict'), theme: document.documentElement.dataset.theme || '', over: document.documentElement.scrollWidth - document.documentElement.clientWidth, load: (document.getElementById('load') || {}).innerText || '' })).catch(e => ({ err: String(e) })) : null;
            ok(shown && before[before.length - 1] === 'owner-board' && F.n === 1 && F.sb === 'allow-scripts' && !F.src && F.act === 'page-owner-board' && F.h >= 300 && F.bottom >= 0 && F.over <= 1 && inner && inner.verdict && inner.theme === (dark ? 'dark' : 'light') && inner.over <= 1,
                `${tag} = 메뉴 맨 끝에 보임 · 누르면 iframe 1개(sandbox allow-scripts 만 · 주소 없음 srcdoc) · 높이 ${F.h} · 가로 넘침 0 · 판이 그려짐 · 테마 ${dark ? '야간' : '밝음'}`, { shown, before, F, inner });

            {   // #1454 종목 이름 치는 동안 연관 목록(화면 안에서 거름 · 서버 안 부름) · 한글 조합 중에도 · 입력 칸 값 무변경
                await frame.evaluate(() => [...document.querySelectorAll('[role=tab]')].find(b => b.innerText.includes('종목')).click());
                const inp = await frame.$('#sqi'); if (w < 500) await inp.tap(); else await inp.click();
                const n0 = calls.length; const cdp = await ctx.newCDPSession(pg);
                await cdp.send('Input.imeSetComposition', { text: 'ㅅ', selectionStart: 1, selectionEnd: 1 }); await cdp.send('Input.imeSetComposition', { text: '사', selectionStart: 1, selectionEnd: 1 });
                await cdp.send('Input.insertText', { text: '삼' }); await cdp.send('Input.imeSetComposition', { text: '서', selectionStart: 1, selectionEnd: 1 }); await pg.waitForTimeout(200);
                const L = () => frame.evaluate(() => { const s = document.getElementById('sac'); return { hid: s.hidden, items: [...s.querySelectorAll('.ac-i b')].map(b => b.textContent), h: Math.min(...[...s.querySelectorAll('.ac-i')].map(li => li.getBoundingClientRect().height)), val: document.getElementById('sqi').value, bot: s.getBoundingClientRect().bottom, vh: innerHeight, over: document.documentElement.scrollWidth - document.documentElement.clientWidth }; });
                const a = await L();
                await cdp.send('Input.insertText', { text: '성' }); await pg.waitForTimeout(150); const b = await L();
                await frame.evaluate(() => { const i = document.getElementById('sqi'); i.value = 'ㅅㅅㅈㅈ'; i.dispatchEvent(new Event('input')); }); await pg.waitForTimeout(150); const c = await L();
                await frame.evaluate(() => { const i = document.getElementById('sqi'); i.value = 'img'; i.dispatchEvent(new Event('input')); }); await pg.waitForTimeout(150); const x = await L();
                await frame.evaluate(() => { const i = document.getElementById('sqi'); i.value = '에코'; i.dispatchEvent(new Event('input')); }); await pg.waitForTimeout(100);
                const li = await frame.$('#sac .ac-i'); if (w < 500) await li.tap(); else await li.click(); await pg.waitForTimeout(400);
                const d = await L(); const nm = await frame.evaluate(() => (document.querySelector('#sview .sv-name') || {}).textContent);
                const got = calls.slice(n0).map(q => q[0] + ' ' + q[1]);
                ok(!a.hid && a.items[0] && a.items[0].startsWith('삼성') && a.val === '삼서' && b.val === '삼성' && b.items.length >= 3 && b.h >= 44 && c.items[0] === '삼성전자' && x.items[0] === '<img src=x onerror=alert(1)>' && d.hid && d.val === '에코프로' && nm === '에코프로' && d.over <= 1 && !got.includes('GET /api/owner/stock/search') && got.filter(g => g === 'GET /api/owner/stock').length === 1 && !errs.length,
                    `${tag} 종목 = 한글 조합 중에도 연관 목록 · 입력 칸 값은 친 그대로 · 초성 · 이름 글자 그대로 · 누르면 종목 화면(이름 나옴)·목록 닫힘 · 치는 동안 서버 부름 0`, { a, b: b.items, c: c.items[0], x: x.items[0], d, nm, got });
                await frame.evaluate(() => [...document.querySelectorAll('[role=tab]')].find(b => b.innerText.includes('지금')).click());
                calls.length = 0;   // 아래 중계 검사는 이 뒤 부름만 셈
            }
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
                {   // 영문 섞인 새 코드(서버와 같은 꼴 /^[0-9][0-9A-Z]{5}$/) = 중계 통과 · 이상한 꼴은 막음 · 판에서 소문자로 쳐도 찾음
                    const n1 = calls.length;
                    const rr = await frame.evaluate(async () => { const ask = (kind, extra) => new Promise(res => { const id = 'c' + Math.random().toString(36).slice(2); const h = e => { if (e.data && e.data.type === 'akm-board-res' && e.data.id === id) { removeEventListener('message', h); res(e.data.ok); } }; addEventListener('message', h); parent.postMessage(Object.assign({ type: 'akm-board-req', id, kind }, extra), '*'); setTimeout(() => res('timeout'), 6000); });
                        return { a: await ask('quote', { code: '0001A0' }), low: await ask('quote', { code: '0001a0' }), lead: await ask('quote', { code: 'A00010' }), long: await ask('quote', { code: '0001A00' }) }; });
                    const sent = calls.slice(n1).filter(c => c[1] === '/api/owner/stock').length;
                    await frame.evaluate(() => [...document.querySelectorAll('[role=tab]')].find(b => b.innerText.includes('종목')).click());
                    await frame.evaluate(() => { const i = document.getElementById('sqi'); i.focus(); i.value = '0001a'; i.dispatchEvent(new Event('input')); }); await pg.waitForTimeout(150);
                    const top = await frame.evaluate(() => { const b = document.querySelector('#sac .ac-i b'); return b && b.textContent; });
                    await frame.evaluate(() => [...document.querySelectorAll('[role=tab]')].find(b => b.innerText.includes('지금')).click());
                    ok(rr.a === true && rr.low === false && rr.lead === false && rr.long === false && sent === 1 && top === '영문코드종목', '영문 섞인 종목 코드(0001A0) = 서버와 같은 꼴로 통과 · 소문자·영문 시작·7자리는 막음 · 판에서 「0001a」로 쳐도 그 종목', { rr, sent, top });
                    calls.length = 0;
                }
                {   // #1454 [새 영상 요약하기] 네 경우 = 이미 요약됨(서버에 안 맡김) · 도는 중 · 안 됨/실패(가장 최근 한 편만) · 목록 빔
                    const res4 = {};
                    for (const [nm, st] of [['done', { BBBBBBBBBB2: 'done' }], ['run', { BBBBBBBBBB2: 'run' }], ['none', { AAAAAAAAAA1: 'done' }], ['fail', { BBBBBBBBBB2: 'fail' }]]) {
                        SUMST = Object.assign({}, st); MADE.length = 0;
                        await pg.evaluate(() => { window.AkmOwnerBoard.clear(); window.AkmOwnerBoard.open(); }); await pg.waitForTimeout(1800);
                        const fr = await (await pg.$('#page-owner-board iframe')).contentFrame();
                        await fr.evaluate(() => { for (const d of document.querySelectorAll('.ex-p')) d.open = true; });
                        const nb = await fr.$('.ex-p .ex-new'); await nb.tap(); await pg.waitForTimeout(nm === 'none' || nm === 'fail' ? 7000 : 800);
                        res4[nm] = await fr.evaluate(() => { const c = document.querySelectorAll('.ex-p')[0]; const b = c.querySelector('.ex-sb[data-vid="BBBBBBBBBB2"]'); return { msg: c.querySelector('.ex-newmsg').textContent, shown: !!b && !b.nextElementSibling.hidden && b.nextElementSibling.textContent.includes('요지 글') }; });
                        res4[nm].made = MADE.slice();
                        if (nm === 'done') {   // 요약 안 [분:초] = 단추 · 누르면 그 자리 · 글줄 안 벌어짐 · 누름 영역 44 · 남의 글은 글자로
                            await pg.evaluate(() => { window.__opened = []; window.open = u => { window.__opened.push(u); return null; }; });
                            const ts = await fr.evaluate(() => { const c = document.querySelectorAll('.ex-p')[0]; const o = c.querySelector('.ex-sb[data-vid="BBBBBBBBBB2"]').nextElementSibling; const bs = [...o.querySelectorAll('.ex-ts')]; const p = bs[0] && bs[0].parentElement;
                                const lh = parseFloat(getComputedStyle(p).lineHeight); const hit = bs[0] && (() => { const r = bs[0].getBoundingClientRect(); const e = document.elementFromPoint(r.left + r.width / 2, r.top - 8); return e === bs[0]; })();
                                return { n: bs.map(b => b.textContent), auto: (o.querySelector('.ex-auto') || {}).textContent, bold: o.querySelectorAll('b').length, raw: p && p.textContent, h: bs[0] && bs[0].getBoundingClientRect().height, lh, hit }; });
                            const tb = await fr.$$('.ex-p .ex-ts'); await tb[0].tap(); await tb[1].tap(); await pg.waitForTimeout(300);
                            res4.ts = Object.assign(ts, { opened: await pg.evaluate(() => window.__opened) });
                        }
                        if (nm === 'done') { await fr.evaluate(() => document.querySelectorAll('.ex-p')[1].querySelector('.ex-new').click()); await pg.waitForTimeout(300); res4.empty = { msg: await fr.evaluate(() => document.querySelectorAll('.ex-p')[1].querySelector('.ex-newmsg').textContent), made: MADE.length }; }
                    }
                    ok(res4.done.made.length === 0 && res4.done.msg.startsWith('새 영상이 없어요 · 마지막 영상 12월 15일') && res4.done.shown
                        && res4.run.made.length === 0 && res4.run.msg.startsWith('요약 중이에요')
                        && JSON.stringify(res4.none.made) === '["BBBBBBBBBB2"]' && res4.none.msg === '12월 15일 영상 · 최신 영상' && res4.none.shown
                        && JSON.stringify(res4.fail.made) === '["BBBBBBBBBB2"]' && res4.fail.shown
                        && res4.empty.msg === '최근 올라온 영상이 없어요.' && res4.empty.made === 0 && !errs.length,
                        '새 영상 요약하기 = 이미 요약됨이면 서버에 안 맡기고 「새 영상이 없어요」+요약 펼침 · 도는 중이면 「요약 중」만 · 안 됨·실패면 가장 최근 한 편만 맡김 · 목록 빔이면 「최근 올라온 영상이 없어요」', res4);
                    ok(res4.ts && JSON.stringify(res4.ts.n) === '["34:25","1:02:03"]' && res4.ts.auto === '자동 요약이라 틀릴 수 있어요. 시간을 눌러 직접 확인하세요.' && res4.ts.bold === 0 && res4.ts.raw.includes('<b>굵게</b>') && res4.ts.raw.includes('[99:99]')
                        && res4.ts.h <= res4.ts.lh && res4.ts.hit && JSON.stringify(res4.ts.opened) === '["https://www.youtube.com/watch?v=BBBBBBBBBB2&t=2065s","https://www.youtube.com/watch?v=BBBBBBBBBB2&t=3723s"]',
                        '요약 안 [34:25]·[1:02:03] = 단추 · 누르면 그 영상 그 자리(&t=초) · 맨 위 「자동 요약이라 틀릴 수 있어요…」 · 글줄 안 벌어짐 · 단추 위 8px 도 눌림 · 태그·틀린 꼴은 글자 그대로', res4.ts);
                    {   // 부모 허용 꼴 = watch?v=11자 + 선택 &t=숫자s 만
                        await pg.evaluate(() => { window.__opened = []; window.open = u => { window.__opened.push(u); return null; }; });
                        const fr2 = await (await pg.$('#page-owner-board iframe')).contentFrame();
                        await fr2.evaluate(() => { for (const u of ['https://www.youtube.com/watch?v=BBBBBBBBBB2&t=12s', 'https://www.youtube.com/watch?v=BBBBBBBBBB2&t=12', 'https://www.youtube.com/watch?v=BBBBBBBBBB2&t=12s&x=1', 'https://www.youtube.com/watch?v=BBBBBBBBBB2&list=x', 'https://youtu.be/BBBBBBBBBB2&t=12s', 'https://www.youtube.com/watch?v=BBBBBBBBBB2&t=1234567s']) parent.postMessage({ type: 'akm-board-open', url: u }, '*'); });
                        await pg.waitForTimeout(400); const op = await pg.evaluate(() => window.__opened);
                        ok(JSON.stringify(op) === '["https://www.youtube.com/watch?v=BBBBBBBBBB2&t=12s"]', '부모가 여는 주소 = 유튜브 영상 + 시작 초(&t=숫자s)만 · s 빠짐·다른 칸·짧은 주소+t·7자리 초는 막음', op);
                    }
                    SUMST = {}; await pg.evaluate(() => { window.AkmOwnerBoard.clear(); window.AkmOwnerBoard.open(); }); await pg.waitForTimeout(1500);
                    frame = await (await pg.$('#page-owner-board iframe')).contentFrame(); calls.length = 0;
                }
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
