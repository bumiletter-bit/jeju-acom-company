// #1455 화면 검증 — 손님 연락 창 네 탭(문자·톡톡·상품문의·주문문의): [읽음 처리] 두 번 누름 · 같은 막대에서 [미처리 지우기]로 바꿔 타기 · 막대 한 줄·같은 자리 · 겹침 0
//   🔴 실DB·실서버·바깥 호출 0 · DB = 이 PC 메모리 PGlite(가짜 손님 글 · scripts/verify-1455-many.js 의 world) · 화면 = scripts/_mock-610.js(포트 PORT) + 진짜 화면 파일 · /api/sms/* · /api/inbox/* = 진짜 sms/index.js + inbox-threads.js(빈 포트)
//   보는 것: 단추 이름 「읽음 처리」 · 들어가면 안 읽은 대화 모두 체크 → [읽음 표시 n] 한 번 · [미처리 지우기] = 체크 전부 풀림·미처리 줄만·전체 선택 없음 · 고른 뒤 새 글 온 대화 건너뜀 안내 · [되돌리기]
//           · 막대 = 찾기 줄 자리에 한 줄(줄바꿈·가로 넘침·단추 겹침 0) · 누름 44px · 되돌리기 알림이 단추·답 칸을 안 가림 · 머리 「손님 연락」 한 줄 · 안 읽음 0이어도 들어감
//   실행: PGLITE_DIR=<폴더> PORT=3462 node scripts/verify-1455-ui.js [캡처 폴더]   · ONLY=0..3(폭 하나만) · DARK=1(야간만) · 폭 = 344 · 390 · 690 · 768
'use strict';
const fs = require('fs'), path = require('path'), { spawn } = require('child_process');
const ROOT = path.resolve(__dirname, '..');
const PORT = Number(process.env.PORT || 3462), BASE = 'http://localhost:' + PORT;
const { world } = require('./verify-1455-many.js');
const { chromium } = require(path.join(ROOT, 'node_modules', 'playwright'));
const SHOT = process.argv[2] ? path.resolve(process.argv[2]) : null;
let pass = 0, fail = 0; const ok = (c, m, d) => { c ? pass++ : fail++; console.log((c ? '  ✅ ' : '  ❌ ') + m + (c || d === undefined ? '' : ' — ' + JSON.stringify(d).slice(0, 700))); return !!c; };
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function run(br, vp, dark) {
    const W = await world(); const errs = [];
    const ctx = await br.newContext(Object.assign({ viewport: vp.size, serviceWorkers: 'block', reducedMotion: 'reduce' }, { isMobile: true, hasTouch: true }));
    const pg = await ctx.newPage(); pg.on('pageerror', e => errs.push(String(e.message).slice(0, 200))); pg.on('dialog', d => d.accept());
    const fwd = async r => { const rq = r.request(), u = new URL(rq.url()); try { const x = await fetch(W.url + u.pathname + u.search, { method: rq.method(), headers: { 'Content-Type': 'application/json' }, body: rq.method() === 'GET' ? undefined : (rq.postData() || '{}') }); r.fulfill({ status: x.status, contentType: 'application/json', body: await x.text() }); } catch (e) { r.fulfill({ status: 502, contentType: 'application/json', body: '{"ok":false}' }); } };
    await pg.route('**/api/inbox/**', fwd); await pg.route('**/api/sms/**', fwd);
    await pg.route('**/api/agent-office/desk/inbox**', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ days: 30, counts: {}, more: { sms: 0, talk: 0, qna: 0, inquiry: 0 }, at: new Date().toISOString(), sms: [], talk: [], qna: [], inquiry: [] }) }));
    await pg.goto(BASE + '/', { waitUntil: 'domcontentloaded' });
    await pg.evaluate(d => { localStorage.setItem('jwt_token', 'mock.token.x'); localStorage.setItem('jwt_user', JSON.stringify({ id: 8, name: '시험직원', position: '대리', role: 'user' })); localStorage.setItem('akm_last_page', 'agent-office'); if (d) localStorage.setItem('akm_ao_theme', 'dark'); else localStorage.removeItem('akm_ao_theme'); }, dark);
    await pg.reload({ waitUntil: 'domcontentloaded' });
    await pg.waitForFunction(() => window.AkmInbox && window.AkmInbox.available && window.AkmInbox.available(), null, { timeout: 20000 }).catch(() => { });
    await pg.waitForTimeout(2000);
    const tap = async (sel, force) => { const l = pg.locator(sel).first(); await l.scrollIntoViewIfNeeded().catch(() => { }); await l.tap(force ? { force: true } : undefined); };   // 실제 터치(좌표 클릭 아님)
    const tag = `${vp.size.width}${dark ? ' 야간' : ''}`;
    const shot = async name => { if (SHOT) await pg.screenshot({ path: path.join(SHOT, `${vp.size.width}${dark ? '-dark' : ''}-${name}.png`) }); };
    const txt = async sel => ((await pg.locator(sel).first().textContent()) || '').trim();
    const vis = sel => pg.locator(sel).first().isVisible().catch(() => false);
    // 막대 꼴: 보이는 단추·글의 자리 · 한 줄인지 · 넘침 · 겹침 · 찾기 줄이 숨었는지
    const geo = P => pg.evaluate(p => {
        const q = s => document.querySelector(s), bar = q('#' + p + '-pickbar'), left = bar.parentNode, sb = left.querySelector(':scope > .sms-bar'), list = q('#' + p + '-list');
        const R = e => { const b = e.getBoundingClientRect(); return { x: Math.round(b.left), y: Math.round(b.top), w: Math.round(b.width), h: Math.round(b.height), r: Math.round(b.right), b: Math.round(b.bottom) }; };
        const shown = e => { const b = e.getBoundingClientRect(); return b.width > 0 && b.height > 0 && getComputedStyle(e).visibility !== 'hidden'; };
        const btns = [...bar.querySelectorAll('button')].filter(shown).map(e => Object.assign({ id: e.id, t: e.textContent.trim(), dis: e.disabled, clip: e.scrollWidth - e.clientWidth }, R(e)));
        const over = []; for (let i = 0; i < btns.length; i++) for (let j = i + 1; j < btns.length; j++) { const a = btns[i], b = btns[j]; if (a.x < b.r && a.r > b.x && a.y < b.b && a.b > b.y) over.push(a.id + '×' + b.id); }
        const br = R(bar), lr = R(left);
        return { bar: br, btns, over, tops: [...new Set(btns.map(b => b.y))].length, out: btns.filter(b => b.x < br.x - 1 || b.r > br.r + 1 || b.r > lr.r + 1).map(b => b.id), barOver: bar.scrollWidth - bar.clientWidth, docOver: document.documentElement.scrollWidth - window.innerWidth,
            sbShown: sb ? shown(sb) : null, listTop: R(list).y, note: (q('#' + p + '-pick-note') || {}).textContent || '', mode: bar.dataset.mode };
    }, P);
    const cover = () => pg.evaluate(() => { const t = document.querySelector('.akm-undo'); if (!t) return { none: true }; const a = t.getBoundingClientRect(); const hit = [];
        for (const el of document.querySelectorAll('#desk-sms button:not(.sms-row), #desk-sms textarea, #desk-sms input')) { if (t.contains(el)) continue; const b = el.getBoundingClientRect(); if (!(b.width > 0 && b.height > 0) || getComputedStyle(el).visibility === 'hidden') continue; if (a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top) hit.push(el.id || el.className); }
        return { hit, inView: a.left >= 0 && a.right <= innerWidth + 1 && a.top >= 0 && a.bottom <= innerHeight + 1, w: Math.round(a.width), h: Math.round(a.height) }; });
    const toastText = () => pg.evaluate(() => { const b = document.querySelector('.akm-undo'); return b ? b.querySelector('span').textContent : ''; });
    await tap('#desk-short-sms'); await pg.waitForTimeout(1000);
    // 머리 「손님 연락」 = 한 줄
    { const h = await pg.evaluate(() => { const e = document.getElementById('sms-title'); const r = document.createRange(); r.selectNodeContents(e); const rs = [...r.getClientRects()].filter(x => x.width > 0); return { t: e.textContent, lines: new Set(rs.map(x => Math.round(x.top))).size, h: Math.round(e.getBoundingClientRect().height), over: e.scrollWidth - e.clientWidth }; });
      ok(h.t === '손님 연락' && h.lines === 1 && h.over <= 0, `[${tag}] 머리 「${h.t}」 한 줄(줄 수 ${h.lines} · 높이 ${h.h})`, h); }
    for (const ch of ['sms', 'talk', 'qna', 'inquiry']) {
        const P = ch === 'sms' ? 'sms' : 'inb', L = `#${P}-list`, SC = ch === 'sms' ? '#sms-scope' : '#inb-open';
        await tap(`#sms-tabs .sms-tab[data-ch="${ch}"]`);
        await pg.waitForFunction(l => document.querySelectorAll(l + ' .sms-item').length >= 5, L, { timeout: 15000 }).catch(() => { });
        await pg.waitForTimeout(700);
        const rows = () => pg.evaluate(l => [...document.querySelectorAll(l + ' .sms-item')].map(li => ({ id: li.dataset.id, un: Number(li.dataset.un) || 0, picked: li.classList.contains('picked'), nopick: li.classList.contains('nopick'), need: li.classList.contains('needs') || !!li.querySelector('.sms-why') })), L);
        const picked = async () => (await rows()).filter(x => x.picked).length;
        const r0 = await rows(); const unN = r0.filter(x => x.un > 0).length, needs = r0.filter(x => x.need);
        ok(r0.length >= 7 && unN >= 6 && needs.length === 2, `[${tag} · ${ch}] 목록 ${r0.length}줄 · 안 읽음 ${unN} · 미처리 ${needs.length}`, r0);
        // 목록과 대화가 같이 보이는 폭 = 대화 하나를 열어 둔 채로(답 칸이 보이는 상태에서 알림이 가리는지까지 봄 · 열기만 해서는 안 읽음 그대로 #1453)
        if (vp.size.width > 720) { await tap(`${L} .sms-item[data-id="${r0[r0.length - 1].id}"] .sms-row`); await pg.waitForTimeout(1300); const rb = await pg.locator(`#${P}-reply, #${P}-text`).first().isVisible().catch(() => false); const same = (await rows()).filter(x => x.un > 0).length === unN; ok(same, `[${tag} · ${ch}] 대화를 열어 둠(답 칸 보임 ${rb}) · 안 읽음 ${unN} 그대로`); }
        // ① 평소
        const g0 = await pg.evaluate(p => { const b = document.querySelector('#' + p + '-pickbar'), sb = b.parentNode.querySelector(':scope > .sms-bar'), r = sb.getBoundingClientRect(), pk = document.querySelector('#' + p + '-pick').getBoundingClientRect(); return { top: Math.round(r.top), h: Math.round(r.height), pkH: Math.round(pk.height), pkW: Math.round(pk.width), listTop: Math.round(document.querySelector('#' + p + '-list').getBoundingClientRect().top) }; }, P);
        ok(await txt(`#${P}-pick`) === '읽음 처리' && !(await vis(`#${P}-pickbar`)) && g0.pkH >= 44, `[${tag} · ${ch}] 평소 = [읽음 처리] 단추(높이 ${g0.pkH}) · 고르기 막대·체크 칸 안 보임`, g0);
        { // 평소 찾기 줄의 줄 수: 톡톡·문의 = 찾기 칸·[미처리 n]·[읽음 처리]가 한 줄(미처리 숫자 두 자리로 바꿔서도) · 문자 = 두 줄을 넘지 않음(종전과 같음)
          const rowsOf = two => pg.evaluate(([p, two]) => { const q = s => document.querySelector(s), n = q(p === 'sms' ? '#sms-open-n' : '#inb-open-n'); const keep = n.textContent, kh = n.hidden; if (two) { n.textContent = '88'; n.hidden = false; }
              const sb = q('#' + p + '-pickbar').parentNode.querySelector(':scope > .sms-bar'); const els = [q('#' + p + '-q'), q(p === 'sms' ? '#sms-scope' : '#inb-open'), q('#' + p + '-pick')].map(e => e.getBoundingClientRect());
              const out = { three: new Set(els.map(r => Math.round(r.top))).size, lines: Math.round(sb.getBoundingClientRect().height), qW: Math.round(els[0].width), over: sb.scrollWidth - sb.clientWidth, clip: [q(p === 'sms' ? '#sms-scope' : '#inb-open'), q('#' + p + '-pick')].some(e => e.scrollWidth > e.clientWidth) };
              n.textContent = keep; n.hidden = kh; return out; }, [P, two]);
          const a = await rowsOf(false), b = await rowsOf(true);
          if (ch === 'sms') ok(a.lines <= 124 && b.lines <= 124 && a.over <= 0, `[${tag} · ${ch}] 평소 찾기 줄 = 두 줄을 넘지 않음(높이 ${a.lines} · 숫자 두 자리 ${b.lines})`, [a, b]);
          else ok(a.three === 1 && b.three === 1 && a.qW >= 96 && b.qW >= 96 && a.over <= 0 && b.over <= 0 && !a.clip && !b.clip, `[${tag} · ${ch}] 평소 = 찾기 칸(${a.qW}px)·[미처리 n]·[읽음 처리] 한 줄 · 미처리 숫자 두 자리(찾기 칸 ${b.qW}px)에도 한 줄 · 넘침·글 잘림 0`, [a, b]); }
        if (ch === 'sms' || ch === 'talk') await shot(ch + '-1-평소');
        // ② [읽음 처리] 한 번 = 안 읽은 대화 모두 체크 · 막대가 찾기 줄 자리에
        await tap(`#${P}-pick`); await pg.waitForTimeout(450);
        const g1 = await geo(P);
        ok(await vis(`#${P}-pickbar`) && g1.sbShown === false && Math.abs(g1.bar.y - g0.top) <= 1, `[${tag} · ${ch}] 누르면 막대가 찾기 줄 자리에 대신 섬(찾기 줄 숨음 · 위 ${g0.top} → ${g1.bar.y}) = 두 겹 아님`, [g0, g1.bar, g1.sbShown]);
        ok(await picked() === unN && await txt(`#${P}-pick-read`) === '읽음 표시 ' + unN && !(await pg.locator(`#${P}-pick-read`).isDisabled()) && await txt(`#${P}-pick-all`) === '모두 풀기', `[${tag} · ${ch}] 처음부터 안 읽은 ${unN}줄 모두 체크 · 「읽음 표시 ${unN}」 바로 누를 수 있음 · 「모두 풀기」`, [await picked(), await txt(`#${P}-pick-read`), await txt(`#${P}-pick-all`)]);
        const line = (g, name) => { ok(g.tops === 1 && g.bar.h <= 70 && g.barOver <= 0 && g.docOver <= 0 && g.out.length === 0 && g.over.length === 0 && g.btns.every(b => b.clip <= 0), `[${tag} · ${ch}] ${name} 막대 = 한 줄(높이 ${g.bar.h}) · 가로 넘침 0 · 단추 겹침 0 · 글 잘림 0`, { tops: g.tops, bar: g.bar, barOver: g.barOver, docOver: g.docOver, out: g.out, over: g.over, clip: g.btns.filter(b => b.clip > 0).map(b => b.id) });
            ok(g.btns.every(b => b.h >= 44 && b.w >= 44), `[${tag} · ${ch}] ${name} 막대 단추 누름 44px 이상(${g.btns.map(b => b.w + '×' + b.h).join(' · ')})`, g.btns); };
        line(g1, '읽음');
        ok(g1.btns.map(b => b.id.replace(P + '-pick-', '')).join(',') === 'all,read,mode,x' && g1.btns[2].t === '미처리 지우기' && g1.btns[3].t === '취소', `[${tag} · ${ch}] 막대 순서 = 모두 풀기 · 읽음 표시 n · 미처리 지우기 · 취소`, g1.btns.map(b => b.t));
        if (ch === 'sms' || ch === 'talk') await shot(ch + '-2-읽음고르기');
        // ③ 뺄 것만 풂 · 전체 선택 · 못 고르는 줄
        const un = r0.filter(x => x.un > 0), rd = r0.filter(x => x.un === 0);
        await tap(`${L} .sms-item[data-id="${un[0].id}"] .sms-row`); await pg.waitForTimeout(250);
        ok(await picked() === unN - 1 && await txt(`#${P}-pick-read`) === '읽음 표시 ' + (unN - 1) && await txt(`#${P}-pick-all`) === '전체 선택 ' + unN, `[${tag} · ${ch}] 한 줄 풂 = 체크 ${unN - 1} · 「전체 선택 ${unN}」`, [await picked(), await txt(`#${P}-pick-all`)]);
        line(await geo(P), '읽음(한 줄 푼 뒤)');
        if (rd.length) { await tap(`${L} .sms-item[data-id="${rd[0].id}"] .sms-row`, true); await pg.waitForTimeout(250); ok(await picked() === unN - 1, `[${tag} · ${ch}] 안 읽은 글이 없는 줄은 안 골라짐`); }
        await tap(`#${P}-pick-all`); await pg.waitForTimeout(250); ok(await picked() === unN, `[${tag} · ${ch}] [전체 선택] = 다시 ${unN}줄`);
        await tap(`#${P}-pick-all`); await pg.waitForTimeout(250); ok(await picked() === 0 && await pg.locator(`#${P}-pick-read`).isDisabled(), `[${tag} · ${ch}] [모두 풀기] = 0줄 · [읽음 표시] 못 누름`);
        await tap(`#${P}-pick-all`); await pg.waitForTimeout(250);
        // ④ [미처리 지우기]로 바꿔 탐 = 체크 전부 풀림 · 미처리 줄만 · 전체 선택 없음
        await tap(`#${P}-pick-mode`); await pg.waitForTimeout(350);
        const g2 = await geo(P), rr2 = await rows();
        ok(g2.mode === 'clear' && rr2.filter(x => x.picked).length === 0 && !(await vis(`#${P}-pick-all`)) && await txt(`#${P}-pick-read`) === '미처리 지우기' && await pg.locator(`#${P}-pick-read`).isDisabled() && await txt(`#${P}-pick-mode`) === '읽음 처리', `[${tag} · ${ch}] [미처리 지우기] = 체크 0(안 읽음 체크가 안 넘어옴) · [전체 선택] 없음 · 「미처리 지우기」 못 누름(미리 체크 없음)`, [rr2.filter(x => x.picked).length, g2.btns.map(b => b.t)]);
        ok(rr2.filter(x => !x.nopick).length === 2 && rr2.filter(x => !x.nopick).every(x => needs.some(n => n.id === x.id)), `[${tag} · ${ch}] 고를 수 있는 줄 = 미처리 2줄뿐`, rr2.filter(x => !x.nopick));
        line(g2, '미처리');
        ok(g2.btns.map(b => b.id.replace(P + '-pick-', '')).join(',') === 'read,mode,x', `[${tag} · ${ch}] 막대 순서 = 미처리 지우기 n · 읽음 처리 · 취소`, g2.btns.map(b => b.t));
        await tap(`${L} .sms-item[data-id="${needs[0].id}"] .sms-row`); await pg.waitForTimeout(250);
        ok(await picked() === 1 && await txt(`#${P}-pick-read`) === '미처리 지우기 1', `[${tag} · ${ch}] 미처리 한 줄 고름 = 「미처리 지우기 1」`);
        line(await geo(P), '미처리(고른 뒤)');
        if (ch === 'sms' || ch === 'talk') await shot(ch + '-3-미처리고르기');
        const other = r0.find(x => x.un > 0 && !needs.some(n => n.id === x.id));
        await tap(`${L} .sms-item[data-id="${other.id}"] .sms-row`, true); await pg.waitForTimeout(250); ok(await picked() === 1, `[${tag} · ${ch}] 미처리가 아닌 줄(안 읽음이어도)은 안 골라짐`);
        // ⑤ 오가도 체크가 섞이지 않음
        await tap(`#${P}-pick-mode`); await pg.waitForTimeout(300); ok(await picked() === unN && (await geo(P)).mode === 'read', `[${tag} · ${ch}] 읽음 쪽으로 돌아가면 안 읽은 ${unN}줄 다시 체크`);
        await tap(`#${P}-pick-mode`); await pg.waitForTimeout(300); ok(await picked() === 0, `[${tag} · ${ch}] 다시 미처리 쪽 = 체크 0`);
        // ⑥ 2줄 고름 → (문자·톡톡) 그 사이 손님 새 글 1건 → [미처리 지우기 2]
        await tap(`${L} .sms-item[data-id="${needs[0].id}"] .sms-row`); await tap(`${L} .sms-item[data-id="${needs[1].id}"] .sms-row`); await pg.waitForTimeout(250);
        ok(await txt(`#${P}-pick-read`) === '미처리 지우기 2', `[${tag} · ${ch}] 미처리 2줄 고름`);
        let late = 0;
        if (ch === 'sms') { await W.pool.query(`INSERT INTO sms_messages (thread_id, direction, kind, body, sender, state, bucket, created_at, event_at) VALUES ($1, 'in', 'sms', '아직 답이 없네요', 'customer', 'received', 'other', now(), now())`, [Number(needs[1].id)]); late = 1; }
        if (ch === 'talk') { const u = [1, 2].map(n => 'user' + n).find(x => W.keyOf(x) === needs[1].id); await W.pool.query(`INSERT INTO ${W.T.logs} (user_id, item, message, answered, bot_response, staff_response, received_at) VALUES ($1, '타이벡감귤', '아직 안 왔어요', false, '', '', (NOW() AT TIME ZONE 'UTC'))`, [u]); late = 1; }
        await tap(`#${P}-pick-read`);
        await pg.waitForSelector('.akm-undo.show', { timeout: 8000 }).catch(() => { });
        const t1 = await toastText(), want1 = late ? '1건을 미처리에서 뺐어요 · 그 사이 새 글이 온 1건은 남겼어요' : '2건을 미처리에서 뺐어요';
        ok(t1 === want1, `[${tag} · ${ch}] 알림 「${t1}」`, want1);
        { const c = await cover(); ok(!c.none && c.hit.length === 0 && c.inView, `[${tag} · ${ch}] 되돌리기 알림이 단추·찾기 칸·답 칸을 안 가림 · 화면 안(${c.w}×${c.h})`, c);
          const ub = await pg.locator('.akm-undo-btn').boundingBox(); ok(ub && ub.height >= 44 && ub.width >= 44, `[${tag} · ${ch}] [되돌리기] 누름 ${ub && Math.round(ub.width)}×${ub && Math.round(ub.height)}`); }
        await pg.waitForTimeout(900);
        const gA = await pg.evaluate(p => { const b = document.querySelector('#' + p + '-pickbar'), sb = b.parentNode.querySelector(':scope > .sms-bar'); return { bar: b.hidden, sb: sb.getBoundingClientRect().height > 0, dlg: document.querySelectorAll('dialog[open], .akm-confirm, .modal.show').length }; }, P);
        ok(gA.bar && gA.sb && gA.dlg === 0, `[${tag} · ${ch}] 끝나면 막대 닫히고 찾기 줄이 제자리에 · 확인 창 안 뜸`, gA);
        const tabN = () => pg.evaluate(c => { const b = document.querySelector(`#sms-tabs .sms-tab[data-ch="${c}"] .sms-n`); return b ? b.textContent.trim() : ''; }, ch);
        await pg.waitForTimeout(600); const n1 = await tabN(); ok(n1 === (late ? '1' : ''), `[${tag} · ${ch}] 탭 미처리 숫자 「${n1}」`, late ? '1' : '(없음)');
        // ⑦ [되돌리기]
        await pg.locator('.akm-undo-btn').tap(); await pg.waitForTimeout(1600);
        ok(await tabN() === '2', `[${tag} · ${ch}] [되돌리기] → 탭 미처리 숫자 2`, await tabN());
        // ⑧ 읽음 = 두 번 누름([읽음 처리] → [읽음 표시 n])
        await pg.waitForTimeout(400); const rNow = await rows(), unNow = rNow.filter(x => x.un > 0).length, needUn = rNow.filter(x => x.un > 0 && x.need).length;
        await tap(`#${P}-pick`); await pg.waitForTimeout(450); await tap(`#${P}-pick-read`);
        await pg.waitForSelector('.akm-undo.show', { timeout: 8000 }).catch(() => { });
        const t2 = await toastText(); ok(unNow >= 5 && t2 === `${unNow}건을 읽음으로 표시했어요` + (needUn ? ` · 답이 필요한 ${needUn}건은 미처리에 남아 있어요` : ''), `[${tag} · ${ch}] 두 번 누름으로 끝 · 알림 「${t2}」`);
        { const c = await cover(); ok(!c.none && c.hit.length === 0 && c.inView, `[${tag} · ${ch}] 읽음 알림도 단추·칸을 안 가림`, c); }
        await pg.waitForTimeout(1200);
        ok((await rows()).every(x => x.un === 0) && !(await vis(`#${P}-pickbar`)) && await tabN() === '2', `[${tag} · ${ch}] 안 읽음 0 · 막대 닫힘 · 미처리 2 그대로`);
        // ⑨ 안 읽음 0 이어도 들어감 → 미처리 지우기로 갈 수 있음 → [취소]
        await tap(`#${P}-pick`); await pg.waitForTimeout(400);
        const g9 = await geo(P);
        ok(await vis(`#${P}-pickbar`) && await pg.locator(`#${P}-pick-read`).isDisabled() && g9.note === '안 읽은 대화가 없어요' && await pg.locator(`#${P}-pick-all`).isDisabled(), `[${tag} · ${ch}] 안 읽음 0 이어도 들어감 · 「${g9.note}」`, g9.btns.map(b => b.t));
        line(g9, '읽음(안 읽음 0)');
        await tap(`#${P}-pick-mode`); await pg.waitForTimeout(300); ok((await rows()).filter(x => !x.nopick).length === 2, `[${tag} · ${ch}] 거기서 [미처리 지우기] → 미처리 2줄 고를 수 있음`);
        await tap(`#${P}-pick-x`); await pg.waitForTimeout(350);
        const gZ = await pg.evaluate(p => { const sb = document.querySelector('#' + p + '-pickbar').parentNode.querySelector(':scope > .sms-bar'); return { sbTop: Math.round(sb.getBoundingClientRect().top), listTop: Math.round(document.querySelector('#' + p + '-list').getBoundingClientRect().top), ck: document.querySelectorAll('#' + p + '-list .sms-ck').length }; }, P);
        ok(!(await vis(`#${P}-pickbar`)) && gZ.sbTop === g0.top && gZ.listTop === g0.listTop && gZ.ck === 0, `[${tag} · ${ch}] [취소] = 처음 꼴 그대로(찾기 줄·목록 자리 · 체크 칸 없음)`, [gZ, g0]);
        await tap(SC); await pg.waitForTimeout(900); { const wantN = 2 + (vp.size.width > 720 ? 1 : 0); ok((await rows()).length === wantN, `[${tag} · ${ch}] [미처리] 거름 = 미처리 2건${wantN > 2 ? ' + 열어 둔 대화 1줄' : ''}(무회귀)`, (await rows()).length); } await tap(SC); await pg.waitForTimeout(700);
    }
    ok(errs.length === 0, `[${tag}] 화면 오류(pageerror) 0`, errs);
    await ctx.close(); await W.close();
}

(async () => {
    if (SHOT) fs.mkdirSync(SHOT, { recursive: true });
    const mock = spawn(process.execPath, [path.join(ROOT, 'scripts', '_mock-610.js'), String(PORT)], { stdio: 'ignore' });
    await sleep(1500);
    const br = await chromium.launch();
    try {
        const VPS = [344, 390, 690, 768].map(w => ({ size: { width: w, height: w < 500 ? 800 : 900 } }));
        const only = process.env.ONLY ? Number(process.env.ONLY) : null, dark = process.env.DARK === '1';
        for (let i = 0; i < VPS.length; i++) { if (only != null && only !== i) continue; console.log(`── 폭 ${VPS[i].size.width}${dark ? ' 야간' : ''}`); await run(br, VPS[i], dark); }
    } catch (e) { fail++; console.log('  ❌ 검증이 멈춤: ' + (e && e.stack || e)); }
    await br.close(); mock.kill();
    console.log(`\n결과 ${pass}/${pass + fail}` + (fail ? ` — 실패 ${fail}` : ' — 전부 통과'));
    process.exit(fail ? 1 : 0);
})();
