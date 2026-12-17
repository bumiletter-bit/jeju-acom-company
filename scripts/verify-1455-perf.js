// #1455 측정 — 「느려지지 않게」(대표 12/16): 전(HEAD)·후 숫자를 잰다. 합격·불합격이 아니라 숫자 보고용 + 넘으면 안 되는 선 몇 개만 판정
//   🔴 실DB·실서버·바깥 호출 0 · DB = 이 PC 메모리 PGlite(가짜 손님 글 · verify-1455-many.js 의 world + 200줄 더) · 화면 = scripts/_mock-610.js(포트 PORT)
//   ① 묶음 1·50·200건의 SQL 수(문자·톡톡·상품문의) — 건수가 늘어도 그대로인지 · 견줌 = 한 건 길의 SQL 수 × 건수(HEAD 에는 묶음 길이 없음)
//   ② 평소 목록 열기의 /api 요청 수 = HEAD 화면 파일(git show HEAD:public/…)과 지금 파일을 같은 순서로 눌러 견줌
//   ③ 200줄에서 체크 한 번·전체 체크에 걸린 시간(CPU 4배 느리게 · 폰 흉내) = HEAD 와 지금
//   실행: PGLITE_DIR=<폴더> PORT=3462 node scripts/verify-1455-perf.js
'use strict';
const fs = require('fs'), path = require('path'), { spawn, execFileSync } = require('child_process');
const ROOT = path.resolve(__dirname, '..');
const PORT = Number(process.env.PORT || 3462), BASE = 'http://localhost:' + PORT;
const { world } = require('./verify-1455-many.js');
const { chromium } = require(path.join(ROOT, 'node_modules', 'playwright'));
let pass = 0, fail = 0; const ok = (c, m, d) => { c ? pass++ : fail++; console.log((c ? '  ✅ ' : '  ❌ ') + m + (c || d === undefined ? '' : ' — ' + JSON.stringify(d).slice(0, 500))); return !!c; };
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function big() {   // world + 문자 200대화(50 미처리) · 톡톡 200손님(전부 미처리) · 상품문의 200(전부 미처리)
    const W = await world(); const { pool, T } = W;
    await pool.query(`INSERT INTO sms_threads (phone_digits, status, staff_why, last_in_at, last_in_text) SELECT '0999' || (3000000 + g), CASE WHEN g <= 200 THEN 'staff_needed' ELSE 'bot_replied' END, CASE WHEN g <= 200 THEN 'ai_judge' END, now() - (g || ' seconds')::interval, '문의 ' || g FROM generate_series(1, 200) g`);
    await pool.query(`INSERT INTO sms_messages (thread_id, direction, kind, body, sender, state, bucket, created_at, event_at) SELECT t.id, 'in', 'sms', '문의 글', 'customer', 'received', 'other', t.last_in_at, t.last_in_at FROM sms_threads t WHERE t.phone_digits LIKE '09993%'`);
    await pool.query(`INSERT INTO ${T.logs} (user_id, item, message, answered, bot_response, staff_response, received_at) SELECT 'big' || g, '타이벡감귤', '언제 와요 ' || g, false, '', '', (NOW() AT TIME ZONE 'UTC') - (g || ' seconds')::interval FROM generate_series(1, 200) g`);
    await pool.query(`INSERT INTO ${T.qnas} (question_id, raw, answered, collected_at) SELECT 2000 + g, jsonb_build_object('product_name', '타이벡감귤 ' || g, 'question', '배송 문의 ' || g, 'create_date', to_char((NOW() AT TIME ZONE 'UTC') - (g || ' seconds')::interval, 'YYYY-MM-DD"T"HH24:MI:SS"Z"')), false, (NOW() AT TIME ZONE 'UTC') - (g || ' seconds')::interval FROM generate_series(1, 200) g`);
    let n = 0; const q0 = pool.query; pool.query = function () { n++; return q0.apply(this, arguments); };
    W.sql = { reset: () => { n = 0; }, n: () => n };
    return W;
}

async function sqlCounts() {
    console.log('── ① 묶음 SQL 수(가짜 표 · 건수 1·50·200)');
    const W = await big(); const { pool } = W;
    const call = async (p, body) => { const r = await fetch(W.url + p, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }); return r.json(); };
    const out = {};
    for (const ch of ['sms', 'talk', 'qna']) {
        const needs = async () => ch === 'sms' ? (await pool.query(`SELECT id, (SELECT max(m.id) FROM sms_messages m WHERE m.thread_id = t.id AND m.direction = 'in') AS seen FROM sms_threads t WHERE staff_why IS NOT NULL ORDER BY id`)).rows.map(x => ({ id: x.id, seen: Number(x.seen) }))
            : ((await call(`/api/inbox/threads?ch=${ch}&scope=open`)).threads || []).map(x => ({ id: x.id, seen: x.last_at }));
        const many = (items, undo) => ch === 'sms' ? call('/api/sms/done-many', { items, undo }) : call('/api/inbox/done-many', { ch, items, undo });
        const row = {};
        for (const k of [1, 50, 200]) {
            const items = (await needs()).slice(0, k); if (ch !== 'sms') await sleep(50);
            W.sql.reset(); const r = await many(items); const a = W.sql.n();
            W.sql.reset(); const u = await many(r.ids.map(id => ({ id })), true); const b = W.sql.n();
            row[k] = { 처리: a, 되돌리기: b, n: r.n, back: u.n };
        }
        // 견줌 = 한 건 길 한 번의 SQL 수
        const one = (await needs())[0]; W.sql.reset();
        if (ch === 'sms') await call('/api/sms/threads/' + one.id + '/done', {}); else await call('/api/inbox/done', { ch, id: one.id });
        row.one = W.sql.n(); if (ch === 'sms') await call('/api/sms/threads/' + one.id + '/done', { undo: true }); else await call('/api/inbox/done', { ch, id: one.id, undo: true });
        out[ch] = row;
        console.log(`  ${ch}: 묶음 1건 = SQL ${row[1].처리} · 50건 = ${row[50].처리} · 200건 = ${row[200].처리}(처리 ${row[200].n}건) | 되돌리기 1·50·200 = ${row[1].되돌리기} · ${row[50].되돌리기} · ${row[200].되돌리기} | 견줌: 한 건 길 1번 = SQL ${row.one} → 200번이면 ${row.one * 200}`);
        ok(row[1].n === 1 && row[50].n === 50 && row[200].n === 200 && row[200].back === 200, `[${ch}] 1·50·200건이 다 처리·되돌려짐`, row);
        ok(row[200].처리 <= row[1].처리 + 2 && row[200].되돌리기 <= row[1].되돌리기 + 2 && row[200].처리 <= row.one + 2, `[${ch}] 건수가 늘어도 SQL 수 그대로(200건 ${row[200].처리} = 1건 ${row[1].처리} · 한 건 길 ${row.one} 과 비슷)`, row);
    }
    // 평소 목록·숫자 조회의 SQL 수(묶음 길이 평소 조회에 SQL 을 더하지 않았는지 — 숫자만 남김)
    for (const [name, p] of [['문자 목록', '/api/sms/threads?scope=all'], ['문자 요약', '/api/sms/summary'], ['톡톡 목록', '/api/inbox/threads?ch=talk&scope=all'], ['상품문의 목록', '/api/inbox/threads?ch=qna&scope=all'], ['숫자', '/api/inbox/counts']]) { await sleep(30); W.sql.reset(); await call(p); console.log(`  평소 ${name} 1번 = SQL ${W.sql.n()}`); }
    await W.close(); return out;
}

async function page(br, head) {
    const W = await big(); const errs = [];
    const ctx = await br.newContext({ viewport: { width: 390, height: 800 }, serviceWorkers: 'block', reducedMotion: 'reduce', isMobile: true, hasTouch: true });
    const pg = await ctx.newPage(); pg.on('pageerror', e => errs.push(String(e.message).slice(0, 200)));
    const api = []; pg.on('request', r => { const u = new URL(r.url()); if (u.pathname.startsWith('/api/')) api.push(r.method() + ' ' + u.pathname.replace(/\/\d+(\/|$)/g, '/:id$1')); });
    if (head) for (const f of ['ao-inbox.js', 'ao-inbox.css', 'ao-desk.js', 'ao-desk.css']) { const body = execFileSync('git', ['show', 'HEAD:public/' + f], { cwd: ROOT, maxBuffer: 64 << 20 }); await pg.route('**/' + f + '*', r => r.fulfill({ status: 200, contentType: f.endsWith('.css') ? 'text/css; charset=utf-8' : 'application/javascript; charset=utf-8', body })); }
    const fwd = async r => { const rq = r.request(), u = new URL(rq.url()); try { const x = await fetch(W.url + u.pathname + u.search, { method: rq.method(), headers: { 'Content-Type': 'application/json' }, body: rq.method() === 'GET' ? undefined : (rq.postData() || '{}') }); r.fulfill({ status: x.status, contentType: 'application/json', body: await x.text() }); } catch (e) { r.fulfill({ status: 502, contentType: 'application/json', body: '{"ok":false}' }); } };
    await pg.route('**/api/inbox/**', fwd); await pg.route('**/api/sms/**', fwd);
    await pg.route('**/api/agent-office/desk/inbox**', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ days: 30, counts: {}, more: { sms: 0, talk: 0, qna: 0, inquiry: 0 }, at: new Date().toISOString(), sms: [], talk: [], qna: [], inquiry: [] }) }));
    await pg.goto(BASE + '/', { waitUntil: 'domcontentloaded' });
    await pg.evaluate(() => { localStorage.setItem('jwt_token', 'mock.token.x'); localStorage.setItem('jwt_user', JSON.stringify({ id: 8, name: '시험직원', position: '대리', role: 'user' })); localStorage.setItem('akm_last_page', 'agent-office'); localStorage.removeItem('akm_ao_theme'); });
    await pg.reload({ waitUntil: 'domcontentloaded' });
    await pg.waitForFunction(() => window.AkmInbox && window.AkmInbox.available && window.AkmInbox.available(), null, { timeout: 20000 }).catch(() => { });
    await pg.waitForTimeout(2500);
    // ② 같은 순서: 창 열기 → 2.5초 → 톡톡 → 2.5초 → 상품문의 → 2.5초 → 주문문의 → 2.5초 → 문자 → 2.5초
    api.length = 0; const seg = {};
    const mark = async (name, sel) => { const a = api.length; await pg.locator(sel).first().tap(); await pg.waitForTimeout(2500); seg[name] = api.slice(a).filter(x => /\/api\/(sms|inbox)\//.test(x)); };
    await mark('창 열기(문자)', '#desk-short-sms');
    for (const [n, c] of [['톡톡', 'talk'], ['상품문의', 'qna'], ['주문문의', 'inquiry'], ['문자', 'sms']]) await mark(n, `#sms-tabs .sms-tab[data-ch="${c}"]`);
    // ③ 톡톡 200줄 · CPU 4배 느리게 · 누름 처리 + 다시 그리기(레이아웃 강제)까지
    await pg.locator('#sms-tabs .sms-tab[data-ch="talk"]').tap(); await pg.waitForFunction(() => document.querySelectorAll('#inb-list .sms-item').length >= 150, null, { timeout: 15000 }).catch(() => { }); await pg.waitForTimeout(800);
    const cdp = await ctx.newCDPSession(pg); await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    const t = sel => pg.evaluate(s => { const el = typeof s === 'string' ? document.querySelector(s) : null; const a = performance.now(); el.click(); void document.body.offsetHeight; return Math.round((performance.now() - a) * 10) / 10; }, sel);
    const med = a => a.slice().sort((x, y) => x - y)[Math.floor(a.length / 2)];
    const tm = { rows: await pg.evaluate(() => document.querySelectorAll('#inb-list .sms-item').length) };
    tm['들어가기'] = await t('#inb-pick');
    if (!head) await t('#inb-pick-all');   // 지금 = 들어가면 모두 체크 → 한 번 풀어 HEAD 와 같은 출발
    const one = []; for (let i = 3; i < 14; i++) one.push(await t(`#inb-list .sms-item:nth-child(${i}) .sms-row`)); tm['체크 한 번(가운데값)'] = med(one); tm['체크 한 번(가장 긴 것)'] = Math.max(...one);
    const all = []; for (let i = 0; i < 6; i++) all.push(await t('#inb-pick-all')); tm['전체 체크·풀기(가운데값)'] = med(all);
    tm['고른 줄'] = await pg.evaluate(() => document.querySelectorAll('#inb-list .sms-item.picked').length);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    await ctx.close(); await W.close();
    return { seg, tm, errs };
}

(async () => {
    const mock = spawn(process.execPath, [path.join(ROOT, 'scripts', '_mock-610.js'), String(PORT)], { stdio: 'ignore' });
    await sleep(1500); let br = null;
    try {
        await sqlCounts();
        br = await chromium.launch();
        const H = await page(br, true), N = await page(br, false);
        console.log('── ② 평소 목록 열기의 /api/sms·/api/inbox 요청 수(같은 순서 · 탭마다 2.5초)');
        for (const k of Object.keys(N.seg)) { const h = H.seg[k].length, n = N.seg[k].length; console.log(`  ${k}: HEAD ${h} → 지금 ${n}`); ok(n <= h, `[${k}] 요청 수가 늘지 않음(HEAD ${h} · 지금 ${n})`, { HEAD: H.seg[k], now: N.seg[k] }); }
        console.log('── ③ 톡톡 ' + N.tm.rows + '줄 · CPU 4배 느리게(ms)');
        for (const k of Object.keys(N.tm)) console.log(`  ${k}: HEAD ${H.tm[k]} → 지금 ${N.tm[k]}`);
        ok(N.tm.rows >= 150 && H.tm.rows === N.tm.rows, `두 판 모두 ${N.tm.rows}줄`);
        ok(N.tm['체크 한 번(가운데값)'] <= Math.max(H.tm['체크 한 번(가운데값)'] * 1.15, H.tm['체크 한 번(가운데값)'] + 3), `체크 한 번이 HEAD 보다 느려지지 않음(${H.tm['체크 한 번(가운데값)']} → ${N.tm['체크 한 번(가운데값)']}ms)`);
        ok(N.tm['전체 체크·풀기(가운데값)'] <= Math.max(H.tm['전체 체크·풀기(가운데값)'] * 1.15, H.tm['전체 체크·풀기(가운데값)'] + 3), `전체 체크가 HEAD 보다 느려지지 않음(${H.tm['전체 체크·풀기(가운데값)']} → ${N.tm['전체 체크·풀기(가운데값)']}ms)`);
        ok(H.errs.length === 0 && N.errs.length === 0, '화면 오류 0', [H.errs, N.errs]);
    } catch (e) { fail++; console.log('  ❌ 측정이 멈춤: ' + (e && e.stack || e)); }
    if (br) await br.close(); mock.kill();
    console.log(`\n결과 ${pass}/${pass + fail}` + (fail ? ` — 실패 ${fail}` : ' — 전부 통과'));
    process.exit(fail ? 1 : 0);
})();
