// #1383 택배예외수량 — 최종발주 화면 실클릭(실제 final-order.js·core·invoice-v2 + 가짜 주문) · verify-955-fo.js 와 같은 틀
//   🔴 실DB 읽기만(ro-preload-711 · 쓰기 삼킴 · 타이머 0) · 불러오기·표식·기록·택배예외 저장 API = 가짜 route · 단가표 응답은 진짜 서버 것에 except 칸만 얹음
//   ① 예외 단가 없음 = 칸 안 뜸(기준 파일) ② 예외 단가 있음 + 칸 빈칸 = 기준과 파일 같음 · 저장 요청 0
//   ③ 칸에 수를 넣음(390 터치·884·1400) = 「거래처 라벨」 파일이 따로 · 남은 파일 = 원래 − 빠진 박스 · 저장 요청 본문(want·got) · 누계 글 · 넘침 0 · 칸 높이 ≥ 44
//   ④ 그날 저장값이 있으면 칸에 미리 채움     실행: node scripts/verify-1383-ui.js (PORT508 · 기본 3458)
'use strict';
const path = require('path'), fs = require('fs'), { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..');
const SRC508 = fs.readFileSync(path.join(__dirname, 'verify-508-ui.js'), 'utf8');
const H = path.join(__dirname, '._v1383h.js');
const headEnd = SRC508.indexOf('(async () => {\n    const srv'), plus = SRC508.slice(SRC508.indexOf('async function plusGo'));
if (headEnd < 0) throw new Error('verify-508-ui 구조가 바뀜');
fs.writeFileSync(H, SRC508.slice(0, headEnd) + '\n' + plus + '\nmodule.exports = { fakeApis, newCtx, setCash, idle, plusGo, SEL, TOKEN, USER, BASE, FX, XLSX, TMP, PORT, apiJ, waitUp };\n');
const T = require(H); fs.unlinkSync(H);
const { newCtx, setCash, idle, plusGo, SEL, BASE, FX, XLSX, TMP, PORT, apiJ, waitUp } = T;
let pass = 0, fail = 0; const ok = (c, m, d) => { c ? pass++ : fail++; console.log((c ? '  ✅ ' : '  ❌ ') + m + (c || d === undefined ? '' : ' — ' + JSON.stringify(d).slice(0, 700))); return !!c; };
const EMPTY = { ok: true, memo_text: '', lines: [], cash_aoa: [], cash_ids: [], waiting: [], held: [], ids: [] };
const shortOf = p => p.replace(/\([^)]*\)/g, '').replace(/농협/g, '').trim();
const isJeju = a => String(a).trim().startsWith('제주');

async function run(br, fx, cfg) {
    const hits = { naver: 0, cafe24: 0, coupang: 0, cancel: 0 }, posts = [], plans = [], phase = { make: false }; let gets = 0, stop = null;
    const ctx = await newCtx(br, fx, hits, cfg.vp || { width: 1400, height: 900 }, !!cfg.touch, {});
    await ctx.route('**/api/order-memo/for-ship*', r => r.fulfill({ json: EMPTY }));
    await ctx.route('**/api/order-memo/used', r => r.fulfill({ json: { ok: true, n: 1 } }));
    await ctx.route('**/api/agent-office/final-order/marks', r => r.fulfill({ json: { ok: true } }));
    await ctx.route('**/api/invoice/catalog*', async r => { let resp; try { resp = await r.fetch(); } catch (e) { return; } const j = await resp.json(); delete j.swap; delete j.except; if (cfg.except) j.except = cfg.except; await r.fulfill({ json: j }); });
    await ctx.route('**/api/agent-office/final-order/except*', r => { if (r.request().method() === 'POST') { (/except-plan/.test(r.request().url()) ? plans : posts).push(r.request().postDataJSON()); return r.fulfill({ json: { ok: true } }); } gets++; if (phase.make && cfg.failAtMake) return r.fulfill({ status: 500, json: { ok: false, error: '가짜 실패' } }); return r.fulfill({ json: { ok: true, date: '', rows: cfg.saved || [], totals: {}, planOn: cfg.planOn || {}, plan: cfg.plan || {}, carry: (phase.make && cfg.carryAtMake) || cfg.carry || {} } }); });
    const pg = await ctx.newPage(), errs = []; pg.on('pageerror', e => errs.push(e.message)); pg.on('dialog', d => d.accept());
    await pg.goto(BASE + '/', { waitUntil: 'domcontentloaded' }); await pg.waitForTimeout(2500); await pg.evaluate(() => switchPage('agent-office')); await pg.waitForTimeout(1000);
    await plusGo(pg, SEL.btn); await pg.waitForSelector(SEL.panel, { state: 'visible', timeout: 10000 });
    await pg.waitForFunction(sel => /^\d{4}-\d{2}-\d{2}$/.test(document.querySelector(sel.ship).value), SEL, { timeout: 40000 }); await idle(pg);
    await setCash(pg, null); await pg.waitForTimeout(600);
    const exBefore = await pg.evaluate(() => { const e = document.getElementById('fo-ex'); return e ? { hidden: e.hidden, text: e.textContent.replace(/\s+/g, ' ').trim(), ins: [...e.querySelectorAll('.fo-ex-in')].map(i => ({ v: i.value, h: Math.round(i.getBoundingClientRect().height), n: i.dataset.exN })), docOver: document.documentElement.scrollWidth > window.innerWidth + 1 } : null; });
    if (cfg.fill) for (const val of cfg.fill) { const loc = pg.locator('.fo-ex-in').first(); await loc.scrollIntoViewIfNeeded(); if (cfg.touch) await loc.tap(); else await loc.click(); await pg.keyboard.type(String(val), { delay: 30 }); }
    const clickOn = async () => { const cb = pg.locator('#fo-ex [data-ex-on]').first(); await cb.scrollIntoViewIfNeeded(); if (cfg.touch) await cb.tap(); else await cb.click(); await pg.waitForTimeout(150); };
    const exMid = await pg.evaluate(() => { const e = document.getElementById('fo-ex'), cb = e && e.querySelector('[data-ex-on]'); return e ? { text: e.textContent.replace(/\s+/g, ' ').trim(), checked: !!(cb && cb.checked) } : null; });   // 수를 넣은 뒤 · 체크 누르기 전
    if ((cfg.fill || cfg.carry) && !cfg.noOn && !cfg.saved && !cfg.planOn) await clickOn();
    if (cfg.toggle) { await clickOn(); await clickOn(); }   // 켰다가 끔
    if (cfg.turnOff) await clickOn();   // 켜진 채 열린 날(저장값·예정)을 끔
    const exAfter = await pg.evaluate(() => { const e = document.getElementById('fo-ex'), cb = e && e.querySelector('[data-ex-on]'), lb = cb && cb.closest('label'); return e ? { text: e.textContent.replace(/\s+/g, ' ').trim(), checked: !!(cb && cb.checked), offH: lb ? Math.round(lb.getBoundingClientRect().height) : 0, vals: [...e.querySelectorAll('.fo-ex-in')].map(i => i.value) } : null; });
    await pg.click(SEL.start); await idle(pg);
    await pg.waitForFunction(() => window.AkmFinalOrder.state.judged, null, { timeout: 60000 }); await idle(pg);
    for (let g = 0; g < 80; g++) {
        const next = await pg.evaluate(sel => { const c = document.querySelector(sel); if (!c) return null; const bs = [...c.querySelectorAll('[data-fo-act]')].map(b => b.getAttribute('data-fo-act')); return { id: c.getAttribute('data-id'), bs }; }, SEL.pending);
        if (!next) break;
        const act = next.bs.includes('send') ? 'send' : next.bs[0];
        if (!act) { const done = await pg.evaluate(id => { const c = document.querySelector(`#fo-cards [data-id="${id}"]`); const b = c && c.querySelector('button:not([data-undo])'); if (b) { b.click(); return true; } return false; }, next.id); if (!done) throw new Error('누를 단추 없는 카드 ' + next.id); await pg.waitForTimeout(120); continue; }
        await pg.locator(`#fo-cards [data-id="${next.id}"] [data-fo-act="${act}"]`).first().click(); await pg.waitForTimeout(100);
    }
    phase.make = true; const getsBefore = gets;
    await pg.click(SEL.make); await idle(pg);
    if (cfg.carryAtMake || cfg.failAtMake) {   // 파일 만들기 직전 이월 다시 읽기에서 멈추는 장면 → 멈춘 모습을 적어 두고 다시 누름(실패 장면은 「안 보냄」 체크 뒤)
        await pg.waitForTimeout(900);
        stop = await pg.evaluate(sel => { const e = document.getElementById('fo-ex'); return { msg: (document.getElementById('fo-make-msg') || {}).textContent || '', files: document.querySelectorAll(sel).length, text: e ? e.textContent.replace(/\s+/g, ' ').trim() : '', vals: e ? [...e.querySelectorAll('.fo-ex-in')].map(i => i.value) : [] }; }, SEL.save);
        if (cfg.failAtMake) { const cb = pg.locator('#fo-ex [data-ex-on]').first(); await cb.scrollIntoViewIfNeeded(); await cb.click(); await pg.waitForTimeout(150); }
        await pg.click(SEL.make); await idle(pg);
    }
    await pg.waitForFunction(sel => document.querySelectorAll(sel).length > 0, SEL.save, { timeout: 60000 });
    const names = await pg.evaluate(sel => [...document.querySelectorAll(sel)].map(b => b.getAttribute('data-fo-save')), SEL.save);
    const files = {};
    for (const n of names) { const [d] = await Promise.all([pg.waitForEvent('download', { timeout: 30000 }), pg.locator(`[data-fo-save="${n}"]`).click()]); const f = path.join(TMP, 'v1383-' + Date.now() + '.xlsx'); await d.saveAs(f); const wb = XLSX.readFile(f); files[n] = {}; wb.SheetNames.forEach(sn => { files[n][sn] = XLSX.utils.sheet_to_json(wb.Sheets[sn], { header: 1, defval: '' }); }); }
    const note = await pg.evaluate(() => { const e = document.getElementById('fo-ex-result'); return e ? { text: e.textContent.replace(/\s+/g, ' ').trim(), docOver: document.documentElement.scrollWidth > window.innerWidth + 1 } : null; });
    const outEx = await pg.evaluate(() => { const s = window.AkmFinalOrder.state; return s.out && s.out.except ? s.out.except : null; });
    await pg.waitForTimeout(300);
    await ctx.close();
    return { files, errs, note, outEx, exBefore, exMid, exAfter, posts, plans, names, stop, getsAtMake: gets - getsBefore };
}
const norm = r => JSON.stringify(Object.keys(r.files).sort().map(fn => [fn, r.files[fn]]));
const sum = sh => sh.slice(1).reduce((s, y) => s + Number(y[5]), 0);
const getq = (t, n) => { const x = (t || []).find(y => String(y[0]) === n); return x ? Number(x[1]) : 0; };

(async () => {
    process.env.LUCKY_TABLE = 'lucky_events_v1383';
    const srv = spawn(process.execPath, ['-r', './scripts/ro-preload-711.js', 'server.js'], { cwd: ROOT, env: { ...process.env, JWT_SECRET: 'verifytest', PORT: String(PORT), LUCKY_TABLE: 'lucky_events_v1383' } });
    srv.stdout.on('data', () => {}); let tail = ''; srv.stderr.on('data', d => { tail = (tail + d).slice(-400); });
    let br, code = 1;
    try {
        await waitUp();
        const ver = await apiJ('/api/version').catch(() => null); ok(!!ver, '읽기 전용 기동 = /api/version 응답', ver);
        const cat = await apiJ('/api/invoice/catalog'), mp = await apiJ('/api/agent-office/invoice/memo-parse', 'POST', { memos: [] });
        ok(cat && cat.byPartner && Object.keys(cat.byPartner).length > 0 && (!cat.except || Object.values(cat.except).every(e => e && typeof e.label === 'string' && Array.isArray(e.names) && e.names.length > 0 && (e.format === undefined || e.format === 'jogong'))), '진짜 서버 단가표 응답 = byPartner + (예외 단가가 든 주에만) except { label, names, sizeOk, format? }', cat && Object.keys(cat));
        const exGet = await apiJ('/api/agent-office/final-order/except?date=' + mp.suggested).catch(e => ({ err: String(e && e.message || e) }));
        ok(exGet && (exGet.ok === true || /500|읽지 못/.test(JSON.stringify(exGet))), '진짜 서버 택배예외 읽기 길이 붙어 있음(표가 아직 없으면 「읽지 못했어요」 · 있으면 ok)', exGet);
        const ship = mp.suggested, later = (mp.shipDays || []).find(d => d > ship);
        const fx = FX.build({ byPartner: cat.byPartner || {}, ship, later, realToday: mp.realToday, noShip: mp.noShip || [] });
        const { chromium } = require('playwright'); br = await chromium.launch();

        console.log('\n① 기준(예외 단가 없음)');
        const r0 = await run(br, fx, {});
        ok(r0.errs.length === 0 && r0.exBefore && r0.exBefore.hidden === true && r0.note === null && r0.posts.length === 0, '오류 0 · 택배예외수량 칸 안 뜸 · 저장 요청 0', [r0.errs, r0.exBefore]);
        let pick = null;
        for (const fn of Object.keys(r0.files)) {
            const sh = r0.files[fn].Sheet1, q = r0.files[fn]['수량']; if (!sh || !q) continue;
            const partner = Object.keys(cat.byPartner).find(p => fn.includes('(' + shortOf(p) + ')')); if (!partner) continue;
            const c = q.filter(x => String(x[0]) && cat.byPartner[partner].includes(String(x[0]))).map(x => ({ n: String(x[0]), q: Number(x[1]), rows: sh.slice(1).filter(y => String(y[4]) === String(x[0]) && !isJeju(y[8])).map(y => Number(y[5])) })).filter(x => x.rows.length >= 2).sort((a, b) => b.rows.length - a.rows.length)[0];
            if (c) { pick = { fn, partner, A: c.n, qa: c.q, rows: c.rows, can: c.rows.reduce((s, v) => s + v, 0) }; break; }
        }
        if (!ok(!!pick, '기준 파일에 예외로 뺄 품목이 있음(제주 아닌 줄 2개 이상)', Object.keys(r0.files))) throw new Error('자료 없음');
        const exFile = pick.fn.replace('(' + shortOf(pick.partner) + ')', '(' + shortOf(pick.partner) + ' 안성)');
        console.log('    품목 「' + pick.A + '」 ' + pick.qa + '박스(제주 아닌 줄 ' + JSON.stringify(pick.rows) + ' = ' + pick.can + '박스) · ' + pick.partner);
        const EXC = { [pick.partner]: { label: '안성', names: [pick.A], sizeOk: false } };
        const CAR = n => ({ [pick.partner]: { [pick.A]: n } });
        const alloc = want => { let left = want, got = 0, over = 0; pick.rows.forEach(q => { if (q <= left) { left -= q; got += q; } else over += q; }); return { got, over }; };
        const checkFiles = (r, exp, tag) => {
            const ex = r.files[exFile], keep = r.files[pick.fn];
            if (!ok(!!ex && r.names.includes(exFile), tag + '「' + exFile + '」 파일이 따로 생김', r.names)) return false;
            ok(sum(ex.Sheet1) === exp && ex.Sheet1.slice(1).every(y => String(y[4]) === pick.A && !isJeju(y[8])) && getq(ex['수량'], pick.A) === exp && Number(ex['수량'][ex['수량'].length - 1][1]) === exp, tag + '예외 파일 = 그 품목만 · 제주 줄 없음 · ' + exp + '박스(수량 시트 합계 같음)', [sum(ex.Sheet1), exp]);
            const rowsOf = f => (f ? f.Sheet1.slice(1) : []).map(y => JSON.stringify(y)), other = Object.keys(r0.files).filter(fn => fn !== pick.fn);
            ok((keep ? sum(keep.Sheet1) : 0) + exp === sum(r0.files[pick.fn].Sheet1) && getq(keep && keep['수량'], pick.A) === pick.qa - exp && JSON.stringify(rowsOf(keep).concat(rowsOf(ex)).sort()) === JSON.stringify(rowsOf(r0.files[pick.fn]).sort()) && other.every(fn => JSON.stringify(r.files[fn]) === JSON.stringify(r0.files[fn])), tag + '남은 파일 = 원래 − ' + exp + '박스 · 두 파일 줄을 합치면 기준 줄과 13칸 전부 같음 · 다른 파일 그대로');
            return true;
        };

        console.log('\n② 예외 단가 있음 · 이월 0 · 칸 빈칸');
        const r1 = await run(br, fx, { except: EXC });
        ok(r1.errs.length === 0 && r1.exBefore && r1.exBefore.hidden === false && /택배예외수량\(안성\)/.test(r1.exBefore.text) && /오늘 안성에 올리는 수/.test(r1.exBefore.text) && /이월 잔여 0박스/.test(r1.exBefore.text) && /오늘 안성으로 보냄/.test(r1.exBefore.text) && /오늘은 전부 .+ 파일로 나가요/.test(r1.exBefore.text) && !/까지 나가요/.test(r1.exBefore.text) && r1.exAfter.checked === false && r1.exBefore.ins.length === 1 && r1.exBefore.ins[0].v === '', '칸이 뜸(제목 · 품목 1칸 빈칸 · 「이월 잔여 0박스」 · 「오늘 안성으로 보냄」 체크 = 꺼짐 · 「오늘은 전부 … 파일로 나가요」)', r1.exBefore);
        ok(norm(r1) === norm(r0) && r1.note === null && r1.outEx === null && r1.posts.length === 0, '이월 0 + 빈칸 = 기준과 파일 내용 같음 · 결과 안내 줄 없음 · 저장 요청 0', [Object.keys(r1.files), r1.posts]);

        for (const [vp, touch, add, label] of [[{ width: 390, height: 844 }, true, pick.can + 50, '넘치게'], [{ width: 884, height: 1104 }, false, pick.rows[0], '첫 줄만큼'], [{ width: 1400, height: 900 }, false, pick.can + 50, '넘치게']]) {
            console.log('\n③ 오늘 올림 ' + add + '(' + label + ') · 이월 0 · 폭 ' + vp.width + (touch ? ' 터치' : ''));
            const r = await run(br, fx, { except: EXC, vp, touch, fill: [add] }), a = alloc(add);
            ok(r.errs.length === 0, '오류 0', r.errs);
            ok(r.exBefore.ins[0].h >= 44 && !r.exBefore.docOver && r.exAfter.offH >= 44, '칸 높이 ≥ 44 · 체크 줄 높이 ≥ 44 · 가로 넘침 없음', [r.exBefore.ins, r.exAfter]);
            if (!checkFiles(r, a.got, '')) continue;
            ok(r.posts.length === 1 && r.posts[0].partner === pick.partner && r.posts[0].label === '안성' && /^\d{4}-\d{2}-\d{2}$/.test(r.posts[0].date) && JSON.stringify(r.posts[0].items) === JSON.stringify([{ name: pick.A, add, carry: 0, want: add, got: a.got, over: a.over }]), '저장 요청 1번 = 올린 수 ' + add + ' · 이월 0 · 나감 ' + a.got + ' · 택배로 ' + a.over, r.posts);
            ok(!!r.note && /택배예외수량/.test(r.note.text) && r.note.text.includes('나감 ' + a.got + '박스') && r.note.text.includes('잔여 ' + (add - a.got) + '박스(이월 0 + 오늘 ' + add + ')') && (a.over > 0 ? r.note.text.includes(a.over + '박스는') && /택배로/.test(r.note.text) : !/택배로/.test(r.note.text)) && !r.note.docOver, '결과 글 「나감 ' + a.got + '박스 · 잔여 ' + (add - a.got) + '박스(이월 0 + 오늘 ' + add + ')' + (a.over > 0 ? ' · ' + a.over + '박스는 … 택배로' : '') + '」 · 가로 넘침 없음', r.note);
        }

        console.log('\n④ 이월 잔여가 있으면 빈칸이어도 나감 · 이월 + 오늘 합산');
        const c1 = pick.rows[0], r6 = await run(br, fx, { except: EXC, carry: CAR(c1), vp: { width: 390, height: 844 }, touch: true }), a6 = alloc(c1);
        ok(r6.errs.length === 0 && r6.exBefore.text.includes('이월 잔여 ' + c1 + '박스 있음') && /보내려면 「오늘 안성으로 보냄」을 체크/.test(r6.exBefore.text) && r6.exMid.checked === false && r6.exBefore.ins[0].v === '', '열면 꺼져 있고 「이월 잔여 ' + c1 + '박스 있음 · 안성으로 보내려면 체크」가 보임 · 칸은 빈칸', r6.exBefore);
        ok(r6.exAfter.checked === true && r6.exAfter.text.includes('오늘 안성으로 ' + c1 + '박스까지 나가요(이월 ' + c1 + ' + 오늘 0)'), '체크하면 파일 만들기 전에 「오늘 안성으로 ' + c1 + '박스까지 나가요(이월 ' + c1 + ' + 오늘 0)」가 보임', r6.exAfter);
        if (checkFiles(r6, a6.got, '(이월만) ')) {
            ok(r6.posts.length === 1 && JSON.stringify(r6.posts[0].items) === JSON.stringify([{ name: pick.A, add: 0, carry: c1, want: c1, got: a6.got, over: a6.over }]) && r6.note.text.includes('잔여 ' + (c1 - a6.got) + '박스(이월 ' + c1 + ' + 오늘 0)'), '저장 = 올린 수 0 · 이월 ' + c1 + ' · 나감 ' + a6.got + ' / 결과 글 「잔여 ' + (c1 - a6.got) + '박스(이월 ' + c1 + ' + 오늘 0)」', [r6.posts, r6.note]);
        }
        const c2 = pick.rows[0], add2 = pick.rows[1], r7 = await run(br, fx, { except: EXC, carry: CAR(c2), vp: { width: 884, height: 1104 }, fill: [add2] }), a7 = alloc(c2 + add2);
        if (checkFiles(r7, a7.got, '(이월 ' + c2 + ' + 오늘 ' + add2 + ') ')) {
            ok(r7.posts.length === 1 && JSON.stringify(r7.posts[0].items) === JSON.stringify([{ name: pick.A, add: add2, carry: c2, want: c2 + add2, got: a7.got, over: a7.over }]) && r7.note.text.includes('(이월 ' + c2 + ' + 오늘 ' + add2 + ')'), '저장·결과 글 = 이월 ' + c2 + ' + 오늘 ' + add2 + ' = ' + (c2 + add2) + ' · 나감 ' + a7.got, [r7.posts, r7.note]);
        }
        const big = 500, r8 = await run(br, fx, { except: EXC, carry: CAR(big) }), a8 = alloc(big);
        ok(r8.posts.length === 1 && r8.posts[0].items[0].got === pick.can && r8.posts[0].items[0].over === 0 && r8.note.text.includes('잔여 ' + (big - pick.can) + '박스(이월 ' + big + ' + 오늘 0)') && !/택배로/.test(r8.note.text) && a8.got === pick.can, '이월이 주문보다 많으면 = 대상 전부 나가고 잔여 ' + (big - pick.can) + '박스가 남음(택배로 0)', [r8.posts, r8.note]);

        console.log('\n⑤ 체크하지 않은 날(기본) = 이월이 있어도·수를 넣어도 전부 원래 파일 · 저장 0');
        const r9 = await run(br, fx, { except: EXC, carry: CAR(c1), noOn: true, vp: { width: 390, height: 844 }, touch: true });
        ok(r9.errs.length === 0 && r9.exAfter.checked === false && r9.exAfter.text.includes('이월 잔여 ' + c1 + '박스 있음') && r9.getsAtMake === 0, '꺼진 채 = 「이월 잔여 ' + c1 + '박스 있음 · 보내려면 체크」 안내만 · 파일 만들 때 서버 이월 다시 읽기 0번', r9.exAfter);
        ok(norm(r9) === norm(r0) && r9.posts.length === 0 && r9.outEx === null, '파일 = 기준과 같음(예외 파일 없음) · 저장 요청 0(이월 그대로)', [r9.names, r9.posts]);
        ok(!!r9.note && /오늘은 안 보냄/.test(r9.note.text) && r9.note.text.includes('잔여 ' + c1 + '박스(이월 ' + c1 + ' + 오늘 0)'), '결과 글 「오늘은 안 보냄 · 잔여 ' + c1 + '박스(이월 ' + c1 + ' + 오늘 0)」', r9.note);
        const r10 = await run(br, fx, { except: EXC, carry: CAR(c1), noOn: true, fill: [7] });
        ok(norm(r10) === norm(r0) && r10.posts.length === 0 && r10.outEx === null && /넣은 수도 체크해야 쓰여요/.test(r10.exMid.text) && r10.note.text.includes('잔여 ' + c1 + '박스(이월 ' + c1 + ' + 오늘 0)'), '꺼진 날에 수 7 을 넣어도 = 파일은 기준 그대로 · 저장 요청 0(재고에 안 더함) · 「넣은 수도 체크해야 쓰여요」 · 잔여 ' + c1 + ' 그대로', [r10.posts, r10.note, r10.exMid]);
        const r11 = await run(br, fx, { except: EXC, noOn: true, fill: [pick.can + 50] });
        ok(norm(r11) === norm(r0) && r11.posts.length === 0 && r11.outEx === null && r11.note === null && r11.getsAtMake === 0 && /체크하지 않으면 넣은 수는 쓰이지 않고/.test(r11.exMid.text), '이월 0 · 수만 넣고 체크 안 함 = 기준과 파일 같음 · 저장 0 · 결과 안내 없음 · 이월 다시 읽기 0번', [r11.names, r11.posts, r11.exMid]);
        const r12 = await run(br, fx, { except: EXC, carry: CAR(c1), noOn: true, toggle: true, fill: [3], vp: { width: 390, height: 844 }, touch: true });
        ok(r12.errs.length === 0 && r12.exAfter.checked === false && norm(r12) === norm(r0) && r12.posts.length === 0 && r12.outEx === null, '켰다가 끔 = 기준과 파일 같음 · 저장 0', [r12.names, r12.posts]);
        console.log('\n⑤-2 중간발주에서 [확인]으로 켠 날 = 켜진 채 + 예정 수가 채워진 채 열림');
        const r13 = await run(br, fx, { except: EXC, carry: CAR(c1), planOn: { [pick.partner]: true }, plan: { [pick.partner]: { [pick.A]: pick.rows[1] } }, vp: { width: 390, height: 844 }, touch: true }), a13 = alloc(c1 + pick.rows[1]);
        ok(r13.errs.length === 0 && r13.exMid.checked === true && r13.exBefore.ins[0].v === String(pick.rows[1]) && /중간발주 때 넣은 예정 수예요/.test(r13.exBefore.text) && r13.exBefore.text.includes('오늘 안성으로 ' + (c1 + pick.rows[1]) + '박스까지 나가요(이월 ' + c1 + ' + 오늘 ' + pick.rows[1] + ')'), '체크 켜짐 · 칸에 예정 ' + pick.rows[1] + ' · 「오늘 안성으로 ' + (c1 + pick.rows[1]) + '박스까지 나가요(이월 ' + c1 + ' + 오늘 ' + pick.rows[1] + ')」가 파일 만들기 전에 보임', [r13.exMid, r13.exBefore]);
        if (checkFiles(r13, a13.got, '(예정으로 켠 날) ')) ok(r13.posts.length === 1 && JSON.stringify(r13.posts[0].items) === JSON.stringify([{ name: pick.A, add: pick.rows[1], carry: c1, want: c1 + pick.rows[1], got: a13.got, over: a13.over }]), '그대로 [파일 만들기] = 이월 + 예정으로 가르고 저장', r13.posts);
        const r14 = await run(br, fx, { except: EXC, planOn: { [pick.partner]: true }, plan: { [pick.partner]: { [pick.A]: pick.rows[1] } }, turnOff: true });
        ok(norm(r14) === norm(r0) && r14.posts.length === 0 && r14.exAfter.checked === false && r14.plans.length === 1 && r14.plans[0].on === false && r14.plans[0].partner === pick.partner && Object.values(r14.plans[0].plan).every(v => v === 0), '예정으로 켜진 날을 최종발주에서 끔 = 기준과 파일 같음 · 실적 저장 0 · #1392 예정 지우기 요청 1번(on false · 다시 열 때 꺼진 채)', [r14.names, r14.posts, r14.plans]);
        const r15 = await run(br, fx, { except: EXC, plan: { [pick.partner]: { [pick.A]: 9 } } });
        ok(r15.exMid.checked === false && norm(r15) === norm(r0) && r15.posts.length === 0, '켜지 않은 날의 예정 수(planOn 없음)만으로는 안 켜짐 = 기준과 같음', [r15.exMid, r15.posts]);
        ok([r0, r1, r9, r10, r11, r12, r15, r13].every(x => x.plans.length === 0), '#1392 평소 꺼진 날·켜서 만든 날 = 예정 지우기 요청 0(표식이 있던 날을 끌 때만 보냄)', [r0, r1, r9, r10, r11, r12, r15, r13].map(x => x.plans.length));
        console.log('\n⑤-3 그날 이미 안성으로 만든 뒤 끄고 다시 만들기 = 그 줄을 0 으로 고쳐 씀');
        const r16 = await run(br, fx, { except: EXC, carry: CAR(c1), turnOff: true, saved: [{ partner: pick.partner, label: '안성', items: [{ name: pick.A, add: 2, carry: c1, want: c1 + 2, got: 1, over: 0 }] }] });
        ok(r16.exMid.checked === true && r16.exAfter.checked === false && norm(r16) === norm(r0) && r16.posts.length === 1 && JSON.stringify(r16.posts[0].items) === JSON.stringify([{ name: pick.A, add: 0, carry: c1, want: c1, got: 0, over: 0, off: true }]) && JSON.stringify(r16.posts[0].keys) === '[]' && r16.plans.length === 1 && r16.plans[0].on === false, '저장값이 있는 날은 켜진 채 열림 → 끄고 만들면 파일 = 기준 · 그날 줄을 올린 수 0·나감 0·열쇠 없음으로 고쳐 씀(낡은 나간 수·자동 송장 건너뛰기 열쇠가 남지 않게)', r16.posts);

        console.log('\n⑥ 그날 저장값이 있으면 칸에 미리 채움(다시 열기·다시 만들기)');
        const r4 = await run(br, fx, { except: EXC, carry: CAR(c1), saved: [{ partner: pick.partner, label: '안성', items: [{ name: pick.A, add: pick.rows[1], carry: c1, want: c1 + pick.rows[1], got: 1, over: 0 }] }] }), a4 = alloc(c1 + pick.rows[1]);
        ok(r4.errs.length === 0 && r4.exBefore.ins[0].v === String(pick.rows[1]) && r4.posts.length === 1 && JSON.stringify(r4.posts[0].items) === JSON.stringify([{ name: pick.A, add: pick.rows[1], carry: c1, want: c1 + pick.rows[1], got: a4.got, over: a4.over }]) && !!r4.files[exFile], '칸에 그날 올린 수 ' + pick.rows[1] + ' 가 채워져 있고 이월 ' + c1 + '(그날 전까지)과 더해 같은 값으로 다시 저장(두 번 더해지지 않음)', [r4.exBefore.ins, r4.posts]);

        console.log('\n⑧ 파일 만들기 직전 이월 다시 읽기');
        ok(r6.getsAtMake >= 1 && r1.getsAtMake === 0, '켠 날은 [파일 만들기]를 누르면 서버 이월을 한 번 더 읽음 · 꺼진 날은 안 읽음(종전과 같은 요청)', [r6.getsAtMake, r1.getsAtMake]);
        const hi = pick.rows[0] + pick.rows[1], lo = pick.rows[0], rA = await run(br, fx, { except: EXC, carry: CAR(hi), carryAtMake: CAR(lo), fill: [3], vp: { width: 390, height: 844 }, touch: true }), aA = alloc(lo + 3);
        ok(rA.errs.length === 0 && !!rA.stop && rA.stop.files === 0 && rA.stop.msg.includes('이월 잔여가 바뀌었어요') && rA.stop.msg.includes(hi + ' → ' + lo + '박스') && /다시 눌러/.test(rA.stop.msg), '화면이 본 이월 ' + hi + ' 이 그 사이 ' + lo + ' 로 바뀜 = 파일을 안 만들고 「이월 잔여가 바뀌었어요(… ' + hi + ' → ' + lo + '박스) … 다시 눌러 주세요」', rA.stop);
        ok(!!rA.stop && rA.stop.text.includes('이월 잔여 ' + lo + '박스') && !rA.stop.text.includes('이월 잔여 ' + hi + '박스') && rA.stop.vals[0] === '3', '칸의 이월 표시가 새 값 ' + lo + ' 으로 바뀜 · 친 「오늘 올리는 수」 3 은 그대로', rA.stop);
        ok(rA.posts.length === 1 && JSON.stringify(rA.posts[0].items) === JSON.stringify([{ name: pick.A, add: 3, carry: lo, want: lo + 3, got: aA.got, over: aA.over }]) && sum(rA.files[exFile].Sheet1) === aA.got, '다시 누르면 새 이월 ' + lo + ' + 오늘 3 으로 가름(옛 이월로는 한 번도 안 나감)', rA.posts);
        const rB = await run(br, fx, { except: EXC, carry: CAR(lo), failAtMake: true, fill: [3] });
        ok(rB.errs.length === 0 && !!rB.stop && rB.stop.files === 0 && /이월 잔여를 읽지 못해 파일을 만들지 않았어요/.test(rB.stop.msg) && /체크를 풀면 전부/.test(rB.stop.msg), '이월을 못 읽으면 = 파일을 안 만들고 알림(「오늘 안성으로 보냄」 체크를 푸는 길 안내)', rB.stop);
        ok(!rB.files[exFile] && JSON.stringify(Object.keys(rB.files).sort().map(fn => [fn, rB.files[fn]])) === norm(r0), '그 상태에서 체크를 풀고 다시 누르면 = 전부 기준 파일로 만들어짐(안성 가름 0)', rB.names);

        console.log('\n⑦ 조공 발주서 양식(format jogong) · 폭 390 터치');
        const EXJ = { [pick.partner]: { label: '안성', names: [pick.A], sizeOk: false, format: 'jogong' } }, jogFile = '발주서(' + shortOf(pick.partner) + ' 안성)' + (exFile.match(/\)(.*)\.xlsx$/) || ['', ''])[1] + '.xlsx';
        const r3 = await run(br, fx, { except: EXC, fill: [pick.can + 50] }), r5 = await run(br, fx, { except: EXJ, vp: { width: 390, height: 844 }, touch: true, fill: [pick.can + 50] });
        ok(r5.errs.length === 0 && r5.names.includes(jogFile) && r5.names.includes(exFile) && !r3.names.some(n => /^발주서/.test(n)), 'format jogong = 「' + jogFile + '」가 하나 더 · format 없으면 발주서 파일 없음', [r5.names, r3.names]);
        ok(JSON.stringify(Object.keys(r5.files).filter(n => n !== jogFile).sort().map(n => [n, r5.files[n]])) === norm(r3), '발주서 말고 나머지 파일(13칸 두 파일·다른 거래처·스토어 양식)은 format 없을 때와 내용 같음');
        const jg = r5.files[jogFile] && r5.files[jogFile].Sheet1, e13 = r5.files[exFile] && r5.files[exFile].Sheet1;
        if (ok(!!jg && !!e13, '발주서·13칸 예외 파일 둘 다 열림')) {
            ok(JSON.stringify(jg[0]) === JSON.stringify(['출하농협', '송장번호', '택배사', '주문자명', '주문자연락처', '주문자주소', '수취인명', '수취인연락처', '수취인주소', '상품명(수집)', '수량', '배송메세지', '쇼핑몰명', '주문금액', '주문번호(사방넷)', '주문번호(쇼핑몰)']), '머리 16칸 글자');
            ok(jg.length === e13.length && jg.slice(1).reduce((s, r) => s + Number(r[10]), 0) === sum(e13), '줄 수·수량 합 = 13칸 예외 파일과 같음', [jg.length, e13.length]);
            ok(jg.slice(1).every((r, i) => { const o = e13[i + 1]; return [0, 1, 2, 12, 13, 14, 15].every(k => r[k] === '') && r[3] === String(o[0]) && r[4] === String(o[1]) && r[5] === (String(o[12] || '').trim() || String(o[2])) && r[6] === String(o[3]) && r[7] === String(o[6]) && r[8] === String(o[8]) && r[9] === String(o[4]) && Number(r[10]) === Number(o[5]) && r[11] === String(o[9]); }), '줄마다 칸 옮김 맞음(이름·전화·주소·상품명·수량·배송메세지 글자 그대로 · H = 연락처1) · A·B·C·M~P 빈칸');
            ok(jg.slice(1).every(r => typeof r[4] === 'string' && typeof r[7] === 'string' && (r[7] === '' || /^0/.test(r[7]))), '전화 칸 = 글자(앞 0 안 빠짐)');
            ok(JSON.stringify(r5.files[jogFile]['수량']) === JSON.stringify(r5.files[exFile]['수량']), '발주서 파일의 수량 시트 = 13칸 예외 파일 수량 시트와 같음');
        }
        console.log('\n⑨ 네이버 일괄발송 양식(택배예외분) = 「스마트스토어 발주발송관리」 파일과 같은 꼴(#1392)');
        {
            const r = r3, tag = shortOf(pick.partner) + ' 안성', dotx = (exFile.match(/\)(.*)\.xlsx$/) || ['', ''])[1];
            const stS = '스마트스토어 발주발송관리 ' + dotx + '.xlsx', stB = '네이버 직영몰 발주발송관리 ' + dotx + '.xlsx';
            const upS = '스마트스토어 발주발송관리(' + tag + ') ' + dotx + '.xlsx', upB = '네이버 직영몰 발주발송관리(' + tag + ') ' + dotx + '.xlsx', ckN = '일괄발송 대조(' + tag + ')' + dotx + '.xlsx';
            const exName = n => /일괄발송|발주발송관리\(/.test(n);
            ok(!Object.keys(r0.files).some(exName) && !Object.keys(r1.files).some(exName), '예외로 나간 줄이 없으면 안성 일괄발송 파일 없음(기준·빈칸 장면)');
            ok(!r.names.some(n => /\.xls$/.test(n)) && !r.names.some(n => /^네이버 일괄발송/.test(n)), '옛 4칸 .xls 파일은 더 안 나옴', r.names);
            ok(!!r.files[stS] && JSON.stringify(r.files[stS]) === JSON.stringify(r0.files[stS]) && JSON.stringify(r.files[stB] || null) === JSON.stringify(r0.files[stB] || null), '전체 스토어·직영몰 양식 파일 = 기준과 내용 같음(안성으로 가른 날에도 무변화)');
            const ck = r.files[ckN] && r.files[ckN]['대조'], e13 = r.files[exFile].Sheet1;
            if (ok(!!ck && r.names.includes(ckN), '대조용 파일 「' + ckN + '」 생김', r.names)) {
                ok(JSON.stringify(ck[0]) === JSON.stringify(['상품주문번호', '발주서 줄 번호', '수취인명', '수취인연락처', '수취인주소', '상품명(수집)', '수량', '구분', '비고']) && ck.length === e13.length, '대조 머리 9칸 · 줄 수 = 예외 파일 줄 수');
                ok(ck.slice(1).every((c, i) => { const o = e13[i + 1]; return Number(c[1]) === i + 2 && c[2] === String(o[3]) && c[3] === String(o[6]) && c[4] === String(o[8]) && c[5] === String(o[4]) && Number(c[6]) === Number(o[5]); }), '줄마다 발주서 줄 번호(2부터 차례) · 수취인명·연락처·주소·상품명·수량 = 예외 파일(발주서 G·H·I·J·K) 글자 그대로 · 같은 순서');
                ok(ck.slice(1).every(c => (c[0] !== '' && ['스토어', '직영몰'].includes(c[7])) || (c[0] === '' && c[8] !== '')) && ck.slice(1).every(c => typeof c[3] === 'string' && (c[3] === '' || /^0/.test(c[3]))), '상품주문번호가 없는 줄(현금·쿠팡·자사몰)은 비고에 까닭 · 전화 글자형');
                const pidsS = ck.slice(1).filter(c => c[7] === '스토어' && c[0] && !/일부만|다른 박스|못 읽음/.test(c[8])).map(c => String(c[0])), pidsB = ck.slice(1).filter(c => c[7] === '직영몰' && c[0] && !/일부만|다른 박스|못 읽음/.test(c[8])).map(c => String(c[0]));
                const HDR27 = ['상품주문번호', '배송방법(구매자 요청)', '배송방법', '택배사', '송장번호', '구매자명', '수취인명', '옵션정보', '수량', '수취인연락처1', '수취인연락처2', '통합배송지', '배송메세지', '구매자연락처', '주문번호', '발송일', '주문상태', '결제일', '상품번호', '상품명', '정산예정금액', '주문일시', '발송기한', '구매자ID', '고객 등급', '1년 주문건수', '주문 유입경로'];
                for (const [name, want, lab, full] of [[upS, pidsS, '스토어', stS], [upB, pidsB, '직영몰', stB]]) {
                    const f = r.files[name];
                    if (!want.length) { ok(!f, lab + ' 주문이 없으면 그 파일은 안 만듦'); continue; }
                    if (!ok(!!f && Object.keys(f).length === 1 && !!f['발주발송관리'], lab + ' 올리는 파일 「' + name + '」 = .xlsx · 시트 「발주발송관리」 하나(전체 양식 파일과 같은 시트 이름)', f && Object.keys(f))) continue;
                    const s = f['발주발송관리'], src = (r0.files[full] || {})['발주발송관리'] || [], byId = new Map(src.slice(2).map(x => [String(x[0]), x]));
                    ok(JSON.stringify(s[0]) === JSON.stringify(src[0]) && /엑셀 일괄발송/.test(String(s[0][0])) && JSON.stringify(s[1]) === JSON.stringify(HDR27) && JSON.stringify(s[1]) === JSON.stringify(src[1]), lab + ' 1행 안내 글·2행 머리글 27칸 = 전체 양식 파일과 글자 같음', [String(s[0][0]).slice(0, 30), s[1].length]);
                    ok(s.length === want.length + 2 && JSON.stringify(s.slice(2).map(x => String(x[0]))) === JSON.stringify(want), lab + ' 3행부터 자료 ' + want.length + '줄 · 상품주문번호 순서 = 대조 파일(조공 발주서 줄 순서)', [s.length, want.length]);
                    ok(s.slice(2).every(x => x[3] === '한진택배' && x[4] === '' && x[2] === '택배,등기,소포'), lab + ' 택배사 「한진택배」 · 송장번호 빈칸 · 배송방법 「택배,등기,소포」');
                    ok(s.slice(2).every(x => { const o = byId.get(String(x[0])); return !!o && x.length === o.length && x.every((v, c) => c === 3 || c === 4 || JSON.stringify(v) === JSON.stringify(o[c])); }) && s.slice(2).every(x => String(x[6]) !== '' && String(x[7]) !== ''), lab + ' 나머지 25칸(구매자명·수취인명·옵션정보… 뒤 칸 전부) = 전체 양식 파일의 그 주문 줄과 값 같음');
                    ok(new Set(want).size === want.length, lab + ' 같은 상품주문번호가 두 번 안 들어감');
                    const o2 = path.join(TMP, 'v1392-' + (lab === '스토어' ? 'store' : 'biz') + '.json'); fs.writeFileSync(o2, JSON.stringify({ name, rows: s })); console.log('     저장(그림용): ' + o2);
                }
                ok(r.posts[0] && Array.isArray(r.posts[0].keys) && r.posts[0].keys.filter(k => /^naver:/.test(k)).length === pidsS.length + pidsB.length && r.posts[0].keys.every(k => /^(naver|coupang|cafe24):.+/.test(k)), '택배예외 저장 요청의 주문 열쇠(자동 송장 건너뛰기용) 가운데 네이버 = 일괄발송 양식의 주문 수와 같음', r.posts[0] && r.posts[0].keys.length);
            }
        }
        code = fail ? 1 : 0;
    } catch (e) { console.error('ERR', e && e.stack || e, tail); }
    finally { if (br) await br.close().catch(() => {}); srv.kill(); console.log(`\n결과 ${pass}/${pass + fail}`); process.exit(code); }
})();
