// #1433 화면 검증 — 에이전트 오피스 「손님 연락」 창(문자·톡톡·상품문의·주문문의 탭)을 진짜 inbox-threads.js + 진짜 화면 파일로 실클릭
//   🔴 실DB·실서버·바깥 호출 0 · DB = 이 PC 메모리 PGlite(가짜 손님 글) · 화면·문자 = scripts/_mock-610.js(포트 3461) · /api/inbox/* = 이 스크립트 안의 express(빈 포트)로 넘김
//   숫자 셈(counts)이 부르는 조회만 1초 늦춤 → 「목록이 먼저 · 숫자는 뒤에」 · 탭 숫자가 비거나 0 으로 깜빡이지 않음 · 쓰기 뒤 숫자가 바로 바뀜 · 30초 안 탭 오가기에 셈이 겹치지 않음 · 폰·펼친 폭 탭 터치
//   「종전」 = 커밋 097dc29 의 inbox-threads.js + HEAD 의 public/ao-inbox.js(같은 자료로 목록·최종 숫자 대조) — 종전 파일은 잠깐 리포 뿌리에 .v1433ui-old-inbox-threads.js 로 두고 끝에 지움
//   실행: PGLITE_DIR=<@electric-sql/pglite 폴더> node scripts/verify-1433-inbox-ui.js   (안 주면 ~/.akkome/pglite · PORT 기본 3461)
'use strict';
const fs = require('fs'), path = require('path'), os = require('os'), { spawn, execFileSync } = require('child_process');
const ROOT = path.resolve(__dirname, '..');
const PORT = Number(process.env.PORT || 3461), BASE = 'http://localhost:' + PORT;
const PGDIR = process.env.PGLITE_DIR || path.join(os.homedir(), '.akkome', 'pglite');
if (!fs.existsSync(path.join(PGDIR, 'node_modules', '@electric-sql', 'pglite'))) { console.log('PGLITE_DIR 필요 — ' + PGDIR); process.exit(2); }
const { PGlite } = require(path.join(PGDIR, 'node_modules', '@electric-sql', 'pglite'));
const express = require(path.join(ROOT, 'node_modules', 'express'));
const { chromium } = require(path.join(ROOT, 'node_modules', 'playwright'));
let pass = 0, fail = 0; const fails = [];
const ok = (c, m, d) => { c ? pass++ : (fail++, fails.push(m)); console.log((c ? '  ✅ ' : '  ❌ ') + m + (c || d === undefined ? '' : ' — ' + JSON.stringify(d).slice(0, 600))); return !!c; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const J = JSON.stringify;
const OLD_SRV = path.join(ROOT, '.v1433ui-old-inbox-threads.js');
const OLD_CLIENT = execFileSync('git', ['show', 'HEAD:public/ao-inbox.js'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 16 << 20 });
const T = { logs: 'v1433u_logs', qnas: 'v1433u_qnas', inquiries: 'v1433u_inq', outbox: 'v1433u_outbox', drafts: 'v1433u_drafts', reads: 'v1433u_reads' };
const DELAY = 1000;

async function seedDb(db) {
    await db.query(`CREATE TABLE agent_office_config (key TEXT PRIMARY KEY, value JSONB, updated_at TIMESTAMP DEFAULT NOW())`);
    await db.query(`CREATE TABLE ${T.logs} (id SERIAL PRIMARY KEY, user_id TEXT, item TEXT, message TEXT, answered BOOLEAN, bot_response TEXT, staff_response TEXT, image_url TEXT, received_at TIMESTAMP, reviewed_at TIMESTAMP, reviewed_by VARCHAR(50), scenario_name TEXT, staff_at TIMESTAMPTZ, talk_store VARCHAR(10))`);
    for (let u = 1; u <= 12; u++) for (let k = 0; k < 2; k++) {
        const ago = u * 900 + k * 60, open = u <= 7;   // 1~7 = 답 안 한 손님(미처리) · 8~12 = 봇이 답함
        await db.query(`INSERT INTO ${T.logs} (user_id, item, message, answered, bot_response, staff_response, received_at) VALUES ($1, '타이벡감귤', $2, $3, $4, '', (NOW() AT TIME ZONE 'UTC') - ($5 || ' seconds')::interval)`,
            ['user' + u, '귤 언제 와요 ' + u + '-' + k, !open, open ? '' : '내일 발송돼요', String(ago)]);
    }
    const ddl = (t, id, ty) => `CREATE TABLE ${t} (${id} ${ty} PRIMARY KEY, raw JSONB, answered BOOLEAN, ai_status VARCHAR(10), ai_scenarios JSONB, ai_draft TEXT, posted_at TIMESTAMP, posted_by VARCHAR(50), post_error TEXT, reviewed_at TIMESTAMP, reviewed_by VARCHAR(50), collected_at TIMESTAMP DEFAULT NOW(), store VARCHAR(10))`;
    await db.query(ddl(T.qnas, 'question_id', 'BIGINT')); await db.query(ddl(T.inquiries, 'inquiry_id', 'TEXT'));
    for (let i = 1; i <= 9; i++) {
        const ago = i * 1200, done = i > 6, iso = new Date(Date.now() - ago * 1000).toISOString();   // 1~6 = 답 안 함 · 7~9 = 답함
        const col = `(NOW() AT TIME ZONE 'UTC') - ('${ago}' || ' seconds')::interval`;
        await db.query(`INSERT INTO ${T.qnas} (question_id, raw, answered, posted_at, posted_by, collected_at) VALUES ($1, $2::jsonb, $3, ${done ? col : 'NULL'}, $4, ${col})`, [1000 + i, J({ product_name: '타이벡감귤 ' + i, question: '귤 문의 ' + i, answer: done ? '답 ' + i : '', create_date: iso }), done, done ? '가영' : null]);
        await db.query(`INSERT INTO ${T.inquiries} (inquiry_id, raw, answered, posted_at, posted_by, collected_at) VALUES ($1, $2::jsonb, $3, ${done ? col : 'NULL'}, $4, ${col})`, [String(5000 + i), J({ title: '주문 문의 ' + i, content: '내용 ' + i, product_name: '황금향 ' + i, product_option: '선물용 3kg', category: '배송', registered_at: iso, answer_content: done ? '답 ' + i : '' }), done, done ? '가영' : null]);
    }
}

// 한 세계 = PGlite + inbox-threads(지금 또는 종전) + express(빈 포트)
async function world(label, file) {
    const db = new PGlite(); await seedDb(db);
    const W = { label, cntRuns: [], posts: [] };
    const q = async (s, p) => {
        const st = new Error().stack || '', isCnt = /at (async )?counts \(/.test(st), main = /WITH w AS|collected_at/.test(String(s));
        let rec = null;
        if (isCnt && /WITH w AS/.test(String(s))) { rec = { t0: Date.now(), t1: 0 }; W.cntRuns.push(rec); }
        if (isCnt && main) await sleep(DELAY);
        try { return await db.query(s, p); } finally { if (rec) rec.t1 = Date.now(); }
    };
    const pool = { query: q, connect: async () => ({ query: q, release() { } }) };
    const app = express(); app.use(express.json());
    const auth = (req, res, next) => { req.user = { id: 8, name: '시험직원', role: 'admin' }; next(); };
    const post = async (id, text) => { W.posts.push({ id: String(id), text }); return { ok: true }; };
    W.m = require(file)(app, { pool, authMiddleware: auth, writeAudit: async () => { }, testMode: true, tables: T, salt: 'v1433ui', cntMs: 30000, cacheMs: 30000, postQna: post, postInquiry: post });
    await W.m.ensure();
    W.reqs = [];
    app.use((req, res, next) => { next(); });
    await new Promise(r => { W.srv = app.listen(0, r); });
    W.port = W.srv.address().port; W.url = 'http://127.0.0.1:' + W.port;
    W.close = async () => { W.srv.close(); await db.close(); };
    return W;
}

async function runScenario(W, br, client, vp) {
    const out = { tabs: {}, lists: {}, log: [], errs: [] };
    const ctx = await br.newContext(Object.assign({ viewport: vp.size, serviceWorkers: 'block', reducedMotion: 'reduce' }, vp.touch ? { isMobile: true, hasTouch: true } : {}));
    const pg = await ctx.newPage(); pg.on('pageerror', e => out.errs.push(String(e.message).slice(0, 200)));
    pg.on('dialog', d => d.accept());
    if (client === 'old') await pg.route('**/ao-inbox.js*', r => r.fulfill({ status: 200, contentType: 'application/javascript; charset=utf-8', body: OLD_CLIENT }));
    const net = [];
    await pg.route('**/api/inbox/**', async r => {
        const rq = r.request(), u = new URL(rq.url()), t0 = Date.now(), rec = { p: u.pathname, q: u.search, t0, t1: 0, nullCounts: null };
        net.push(rec);
        try {
            const x = await fetch(W.url + u.pathname + u.search, { method: rq.method(), headers: { 'Content-Type': 'application/json' }, body: rq.method() === 'GET' ? undefined : (rq.postData() || '{}') });
            const txt = await x.text(); rec.t1 = Date.now();
            if (u.pathname === '/api/inbox/threads') { try { rec.nullCounts = JSON.parse(txt).counts === null; } catch (_) { } }
            r.fulfill({ status: x.status, contentType: 'application/json', body: txt });
        } catch (e) { r.fulfill({ status: 502, contentType: 'application/json', body: '{"ok":false}' }); }
    });
    await pg.route('**/api/agent-office/desk/inbox**', async r => {   // 카드 쪽(desk-inbox) = 같은 inbox 서버에서 꾸림(verify-658-host 꼴)
        const j = async p => (await fetch(W.url + p)).json();
        if (r.request().method() === 'POST') return r.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' });
        const o = { days: 30, counts: {}, more: { sms: 0, talk: 0, qna: 0, inquiry: 0 }, at: new Date().toISOString(), sms: [] };
        try { const c = (await j('/api/inbox/counts')).counts || {}; for (const ch of ['talk', 'qna', 'inquiry']) { o[ch] = ((await j('/api/inbox/threads?ch=' + ch + '&scope=all')).threads || []).map(x => Object.assign({}, x, { kind: ch, tkey: x.id })); o.counts[ch] = { open: (c[ch] || {}).open || 0, ai: 0, staff: 0 }; } } catch (_) { }
        r.fulfill({ status: 200, contentType: 'application/json', body: J(o) });
    });
    const backList = async () => { const b = pg.locator('#inb-back'); if (await b.isVisible().catch(() => false)) { vp.touch ? await b.tap() : await b.click(); await pg.waitForTimeout(500); } };
    await pg.goto(BASE + '/', { waitUntil: 'domcontentloaded' });
    await pg.evaluate(() => { localStorage.setItem('jwt_token', 'mock.token.x'); localStorage.setItem('jwt_user', JSON.stringify({ id: 8, name: '시험직원', position: '대리', role: 'user' })); localStorage.setItem('akm_last_page', 'agent-office'); localStorage.removeItem('akm_ao_theme'); });
    await pg.reload({ waitUntil: 'domcontentloaded' });
    // 탭 숫자 25ms 마다 기록(바뀔 때만)
    await pg.evaluate(() => { window.__tl = []; let last = ''; setInterval(() => { const el = document.getElementById('sms-tabs'); if (!el || el.hidden) return; const s = ['talk', 'qna', 'inquiry'].map(k => { const b = el.querySelector('.sms-tab[data-ch="' + k + '"]'); if (!b) return '-'; const n = b.querySelector('.sms-n'); return n ? n.textContent.trim() : ''; }).join('|'); if (s !== last) { last = s; window.__tl.push({ t: Date.now(), s }); } }, 25); });
    await pg.waitForFunction(() => window.AkmInbox && window.AkmInbox.available && window.AkmInbox.available(), null, { timeout: 20000 }).catch(() => { });
    await pg.waitForTimeout(2500);
    const tap = async sel => { const l = pg.locator(sel).first(); await l.scrollIntoViewIfNeeded().catch(() => { }); if (vp.touch) await l.tap(); else await l.click(); };
    await tap('#desk-short-sms'); await pg.waitForTimeout(900);
    const listOf = () => pg.evaluate(() => [...document.querySelectorAll('#inb-list .sms-item')].map(li => li.dataset.id));
    const tabState = () => pg.evaluate(() => { const el = document.getElementById('sms-tabs'); return el ? [...el.querySelectorAll('.sms-tab')].map(b => b.dataset.ch + (b.getAttribute('aria-selected') === 'true' ? '*' : '') + ':' + ((b.querySelector('.sms-n') || {}).textContent || '')).join('|') : ''; });
    out.tabs.open = await tabState();
    // ① 탭 4개 차례로(첫 열기 = 숫자 기억을 비운 뒤)
    for (const ch of ['talk', 'qna', 'inquiry', 'sms']) {
        if (W.m.invalidate) W.m.invalidate();   // 탭마다 「숫자 기억 없음」에서 첫 열기(새 문의 수집 뒤와 같은 상태)
        const n0 = net.length, t0 = Date.now();
        await tap(`#sms-tabs .sms-tab[data-ch="${ch}"]`);
        if (ch === 'sms') { await pg.waitForTimeout(800); out.lists.sms = await pg.evaluate(() => document.querySelectorAll('#sms-list .sms-item').length); continue; }
        await pg.waitForFunction(() => document.querySelector('#inb-list .sms-item'), null, { timeout: 15000 }).catch(() => { });
        const tList = Date.now() - t0; await pg.waitForTimeout(1600);
        const reqs = net.slice(n0), th = reqs.find(x => x.p === '/api/inbox/threads'), cn = reqs.filter(x => x.p === '/api/inbox/counts');
        out.log.push({ ch, tList, th: th ? { ms: th.t1 - th.t0, nul: th.nullCounts } : null, counts: cn.map(x => x.t1 - x.t0) });
        out.lists[ch] = await listOf();
    }
    out.tabs.after1 = await tabState();
    // ② 쓰기 뒤 숫자 — 상품문의 [확인] · 주문문의 답 등록 · 톡톡 열기(읽음)
    const wait4 = async (fn, ms) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await fn()) return Date.now() - t0; await pg.waitForTimeout(100); } return -1; };
    const badge = ch => pg.evaluate(c => { const b = document.querySelector('#sms-tabs .sms-tab[data-ch="' + c + '"] .sms-n'); return b ? Number(b.textContent.trim()) : 0; }, ch);
    await tap('#sms-tabs .sms-tab[data-ch="qna"]'); await pg.waitForFunction(() => document.querySelector('#inb-list .sms-item'), null, { timeout: 15000 }).catch(() => { }); await pg.waitForTimeout(500);
    const q0 = await badge('qna');
    await tap('#inb-list .sms-item[data-id="1001"] .sms-row'); await pg.waitForTimeout(1200);
    await tap('#inb-done'); out.w_done = { before: q0, ms: await wait4(async () => (await badge('qna')) === q0 - 1, 6000) };
    await backList(); await tap('#sms-tabs .sms-tab[data-ch="inquiry"]'); await pg.waitForFunction(() => document.querySelector('#inb-list .sms-item'), null, { timeout: 15000 }).catch(() => { }); await pg.waitForTimeout(500);
    const i0 = await badge('inquiry');
    await tap('#inb-list .sms-item[data-id="5001"] .sms-row'); await pg.waitForTimeout(1200);
    await pg.fill('#inb-text', '내일 보내 드려요'); await pg.waitForTimeout(200); await tap('#inb-send');
    out.w_send = { before: i0, ms: await wait4(async () => (await badge('inquiry')) === i0 - 1, 6000), posts: W.posts.slice() };
    await backList(); await tap('#sms-tabs .sms-tab[data-ch="talk"]'); await pg.waitForFunction(() => document.querySelector('#inb-list .sms-item'), null, { timeout: 15000 }).catch(() => { }); await pg.waitForTimeout(500);
    const unread0 = await pg.evaluate(() => (window.AkmInbox.counts() || {}).talk ? window.AkmInbox.counts().talk.unread : -1);
    const firstUn = await pg.evaluate(() => { const li = document.querySelector('#inb-list .sms-item.unread:not(.needs)'); return li ? li.dataset.id : ''; });   // #1453 봇이 답한 안 읽은 대화(머리 단추 = [읽음 표시])
    if (firstUn) { await tap(`#inb-list .sms-item[data-id="${firstUn}"] .sms-row`); await pg.waitForTimeout(1500); }
    out.w_open = { same: await pg.evaluate(() => (window.AkmInbox.counts() || {}).talk ? window.AkmInbox.counts().talk.unread : -1) === unread0, btn: await pg.evaluate(() => { const b = document.getElementById('inb-done'); return b && !b.hidden ? b.textContent.trim() : ''; }) };   // #1453 열기만 = 숫자 그대로
    if (firstUn && out.w_open.btn === '읽음 표시') await tap('#inb-done');
    out.w_read = { before: unread0, id: !!firstUn, ms: await wait4(async () => { const c = await pg.evaluate(() => window.AkmInbox.counts()); return c && c.talk && c.talk.unread === unread0 - 1; }, 8000) };
    // ③ 30초 안 탭 오가기 — 셈 실행이 겹치지 않음
    await backList(); await pg.waitForTimeout(2500);
    const r0 = W.cntRuns.length, n0 = net.length, t3 = Date.now();
    for (let i = 0; i < 12; i++) { for (const ch of ['qna', 'inquiry', 'talk']) { await tap(`#sms-tabs .sms-tab[data-ch="${ch}"]`); await pg.waitForTimeout(450); } }
    const runs3 = W.cntRuns.slice(r0), cnReq = net.slice(n0).filter(x => x.p === '/api/inbox/counts').length, thReq = net.slice(n0).filter(x => x.p === '/api/inbox/threads').length;
    let overlap = 0; const all = W.cntRuns.slice().sort((a, b) => a.t0 - b.t0); for (let i = 1; i < all.length; i++) if (all[i].t0 < all[i - 1].t1) overlap++;
    out.sw = { secs: Math.round((Date.now() - t3) / 1000), runs: runs3.length, cnReq, thReq, overlapAll: overlap, runsAll: W.cntRuns.length };
    out.tabs.final = await tabState();
    for (const ch of ['talk', 'qna', 'inquiry']) { await tap(`#sms-tabs .sms-tab[data-ch="${ch}"]`); await pg.waitForFunction(() => document.querySelector('#inb-list .sms-item'), null, { timeout: 15000 }).catch(() => { }); await pg.waitForTimeout(700); out.lists[ch + '_final'] = await listOf(); }
    out.tl = await pg.evaluate(() => window.__tl);
    out.over = await pg.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth));
    await ctx.close();
    return out;
}
// 탭 숫자 깜빡임: 한 번 숫자가 뜬 뒤 그 칸이 비거나 0 이 된 적
const flicker = tl => { const seen = [false, false, false], bad = []; for (const x of tl) { const p = x.s.split('|'); p.forEach((v, i) => { if (v && v !== '0') seen[i] = true; else if (seen[i] && p[i] !== '-') bad.push(['talk', 'qna', 'inquiry'][i] + '@' + x.s); }); } return bad; };

(async () => {
    fs.writeFileSync(OLD_SRV, execFileSync('git', ['show', '097dc29:inbox-threads.js'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 16 << 20 }));
    const mock = spawn(process.execPath, [path.join(ROOT, 'scripts', '_mock-610.js'), String(PORT)], { stdio: 'ignore' });
    await sleep(1500);
    const br = await chromium.launch();
    const results = {};
    try {
        const VPS = [{ name: 'PC 1440', size: { width: 1440, height: 900 } }, { name: '폰 390', size: { width: 390, height: 844 }, touch: true }, { name: '접은 폴드 360', size: { width: 360, height: 800 }, touch: true }, { name: '펼친 폴드 720', size: { width: 720, height: 900 }, touch: true }, { name: '펼친 폭 884', size: { width: 884, height: 1000 }, touch: true }];
        // 종전(PC 한 벌만 — 대조용)
        { const O = await world('종전', OLD_SRV); results.old = await runScenario(O, br, 'old', VPS[0]); await O.close(); }
        for (const vp of VPS) { const N = await world('지금', path.join(ROOT, 'inbox-threads.js')); results[vp.name] = await runScenario(N, br, 'new', vp); await N.close(); }
        const o = results.old;
        console.log('\n종전(097dc29 서버 + HEAD 화면) 첫 열기 = ' + J(o.log));
        for (const vp of VPS) {
            const r = results[vp.name], P = '[' + vp.name + '] ';
            console.log('\n' + P + '첫 열기 = ' + J(r.log) + ' · 탭 ' + r.tabs.after1 + ' · 탭 오가기 ' + J(r.sw));
            // ① 목록이 먼저 · 숫자는 뒤에 · 깜빡임 없음
            ok(r.log.length === 3 && r.log.every(x => x.th && x.th.nul === true && x.th.ms < 600 && x.counts.length >= 1 && x.counts.every(ms => ms >= DELAY - 50) && x.tList < 900),
                P + '① 탭마다 숫자 기억을 비운 뒤 톡톡·상품문의·주문문의 탭 = 목록 응답 counts:null 로 바로(' + r.log.map(x => x.th && x.th.ms).join('·') + 'ms · 목록 그려짐 ' + r.log.map(x => x.tList).join('·') + 'ms) · 숫자는 /counts 로 뒤에(' + r.log.map(x => x.counts.join('+')).join('·') + 'ms)', r.log);
            ok(r.lists.sms > 0 && ['talk', 'qna', 'inquiry'].every(ch => r.lists[ch] && r.lists[ch].length > 0), P + '① 탭 4개(문자·톡톡·상품문의·주문문의) 목록이 다 뜸(' + [r.lists.sms].concat(['talk', 'qna', 'inquiry'].map(c => r.lists[c].length)).join('·') + '줄)', r.lists);
            const fl = flicker(r.tl);
            ok(fl.length === 0 && r.tl.some(x => x.s.split('|').every(v => v && v !== '0')), P + '① 탭 숫자가 한 번 뜬 뒤 비거나 0 으로 깜빡인 적 0(기록 ' + r.tl.length + '번 바뀜 · 마지막 ' + (r.tl[r.tl.length - 1] || {}).s + ')', fl.slice(0, 5));
            // ② 쓰기 뒤
            ok(r.w_done.ms >= 0 && r.w_done.ms < 5000, P + '② 상품문의 [확인] → 탭 숫자 ' + r.w_done.before + ' → ' + (r.w_done.before - 1) + ' 가 ' + r.w_done.ms + 'ms 만에', r.w_done);
            ok(r.w_send.ms >= 0 && r.w_send.ms < 5000 && r.w_send.posts.some(p => p.id === '5001'), P + '② 주문문의 답 등록 → 탭 숫자 ' + r.w_send.before + ' → ' + (r.w_send.before - 1) + ' 가 ' + r.w_send.ms + 'ms 만에(등록 함수 1번)', r.w_send);
            ok(r.w_open.same && r.w_open.btn === '읽음 표시', P + '② #1453 톡톡 안 읽은 대화를 열기만 함 → 안 읽음 숫자 그대로 · 머리 단추 「읽음 표시」', r.w_open);
            ok(r.w_read.id && r.w_read.ms >= 0 && r.w_read.ms < 7000, P + '② 톡톡 대화 머리 [읽음 표시] → 안 읽음 숫자 ' + r.w_read.before + ' → ' + (r.w_read.before - 1) + ' 가 ' + r.w_read.ms + 'ms 만에', r.w_read);
            // ③ 겹치지 않음
            ok(r.sw.runs <= 1 && r.sw.overlapAll === 0, P + '③ ' + r.sw.secs + '초 동안 탭 36번 오감 = 숫자 셈 실행 ' + r.sw.runs + '번(목록 요청 ' + r.sw.thReq + ' · /counts 요청 ' + r.sw.cnReq + ') · 전 과정 셈 ' + r.sw.runsAll + '번 중 겹친 것 0', r.sw);
            // HEAD 와 같은 결과
            ok(['talk', 'qna', 'inquiry'].every(ch => J(r.lists[ch]) === J(o.lists[ch]) && J(r.lists[ch + '_final']) === J(o.lists[ch + '_final'])) && r.tabs.final === o.tabs.final && r.tabs.after1 === o.tabs.after1,
                P + '종전과 같음: 탭별 목록 줄·순서(처음·쓰기 뒤) · 탭 숫자(처음 ' + r.tabs.after1 + ' · 끝 ' + r.tabs.final + ')', { now: [r.tabs.after1, r.tabs.final], old: [o.tabs.after1, o.tabs.final] });
            ok(r.errs.length === 0, P + '⑤ 화면 오류(pageerror) 0', r.errs);
            ok(r.over <= vp.size.width + 1, P + '④ 가로 넘침 없음(' + r.over + ' ≤ ' + vp.size.width + ')', r.over);
        }
        ok(o.errs.length === 0 && o.log.every(x => x.th && x.th.nul === false && x.th.ms >= DELAY - 50), '종전 대조 확인: 종전 서버는 목록이 숫자 셈을 기다림(' + o.log.map(x => x.th && x.th.ms).join('·') + 'ms · counts 실림) · 오류 0', o.log);
    } finally {
        await br.close().catch(() => { }); mock.kill(); try { fs.unlinkSync(OLD_SRV); } catch (_) { }
    }
    console.log('\n결과 ' + pass + '/' + (pass + fail) + (fail ? ' · 실패: ' + fails.join(' / ') : ''));
    process.exit(fail ? 1 : 0);
})().catch(e => { console.error('멈춤:', e && e.stack || e); try { fs.unlinkSync(OLD_SRV); } catch (_) { } process.exit(3); });
