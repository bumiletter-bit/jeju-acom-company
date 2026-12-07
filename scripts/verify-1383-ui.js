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
    const hits = { naver: 0, cafe24: 0, coupang: 0, cancel: 0 }, posts = [];
    const ctx = await newCtx(br, fx, hits, cfg.vp || { width: 1400, height: 900 }, !!cfg.touch, {});
    await ctx.route('**/api/order-memo/for-ship*', r => r.fulfill({ json: EMPTY }));
    await ctx.route('**/api/order-memo/used', r => r.fulfill({ json: { ok: true, n: 1 } }));
    await ctx.route('**/api/agent-office/final-order/marks', r => r.fulfill({ json: { ok: true } }));
    await ctx.route('**/api/invoice/catalog*', async r => { const resp = await r.fetch(); const j = await resp.json(); delete j.swap; delete j.except; if (cfg.except) j.except = cfg.except; await r.fulfill({ json: j }); });
    await ctx.route('**/api/agent-office/final-order/except*', r => { if (r.request().method() === 'POST') { posts.push(r.request().postDataJSON()); return r.fulfill({ json: { ok: true } }); } return r.fulfill({ json: { ok: true, date: '', rows: cfg.saved || [], totals: cfg.totals || {} } }); });
    const pg = await ctx.newPage(), errs = []; pg.on('pageerror', e => errs.push(e.message)); pg.on('dialog', d => d.accept());
    await pg.goto(BASE + '/', { waitUntil: 'domcontentloaded' }); await pg.waitForTimeout(2500); await pg.evaluate(() => switchPage('agent-office')); await pg.waitForTimeout(1000);
    await plusGo(pg, SEL.btn); await pg.waitForSelector(SEL.panel, { state: 'visible', timeout: 10000 });
    await pg.waitForFunction(sel => /^\d{4}-\d{2}-\d{2}$/.test(document.querySelector(sel.ship).value), SEL, { timeout: 40000 }); await idle(pg);
    await setCash(pg, null); await pg.waitForTimeout(600);
    const exBefore = await pg.evaluate(() => { const e = document.getElementById('fo-ex'); return e ? { hidden: e.hidden, text: e.textContent.replace(/\s+/g, ' ').trim(), ins: [...e.querySelectorAll('.fo-ex-in')].map(i => ({ v: i.value, h: Math.round(i.getBoundingClientRect().height), n: i.dataset.exN })), docOver: document.documentElement.scrollWidth > window.innerWidth + 1 } : null; });
    if (cfg.fill) for (const val of cfg.fill) { const loc = pg.locator('.fo-ex-in').first(); await loc.scrollIntoViewIfNeeded(); if (cfg.touch) await loc.tap(); else await loc.click(); await pg.keyboard.type(String(val), { delay: 30 }); }
    await pg.click(SEL.start); await idle(pg);
    await pg.waitForFunction(() => window.AkmFinalOrder.state.judged, null, { timeout: 60000 }); await idle(pg);
    for (let g = 0; g < 80; g++) {
        const next = await pg.evaluate(sel => { const c = document.querySelector(sel); if (!c) return null; const bs = [...c.querySelectorAll('[data-fo-act]')].map(b => b.getAttribute('data-fo-act')); return { id: c.getAttribute('data-id'), bs }; }, SEL.pending);
        if (!next) break;
        const act = next.bs.includes('send') ? 'send' : next.bs[0];
        if (!act) { const done = await pg.evaluate(id => { const c = document.querySelector(`#fo-cards [data-id="${id}"]`); const b = c && c.querySelector('button:not([data-undo])'); if (b) { b.click(); return true; } return false; }, next.id); if (!done) throw new Error('누를 단추 없는 카드 ' + next.id); await pg.waitForTimeout(120); continue; }
        await pg.locator(`#fo-cards [data-id="${next.id}"] [data-fo-act="${act}"]`).first().click(); await pg.waitForTimeout(100);
    }
    await pg.click(SEL.make); await idle(pg);
    await pg.waitForFunction(sel => document.querySelectorAll(sel).length > 0, SEL.save, { timeout: 60000 });
    const names = await pg.evaluate(sel => [...document.querySelectorAll(sel)].map(b => b.getAttribute('data-fo-save')), SEL.save);
    const files = {};
    for (const n of names) { const [d] = await Promise.all([pg.waitForEvent('download', { timeout: 30000 }), pg.locator(`[data-fo-save="${n}"]`).click()]); const f = path.join(TMP, 'v1383-' + Date.now() + '.xlsx'); await d.saveAs(f); const wb = XLSX.readFile(f); files[n] = {}; wb.SheetNames.forEach(sn => { files[n][sn] = XLSX.utils.sheet_to_json(wb.Sheets[sn], { header: 1, defval: '' }); }); }
    const note = await pg.evaluate(() => { const e = document.getElementById('fo-ex-result'); return e ? { text: e.textContent.replace(/\s+/g, ' ').trim(), docOver: document.documentElement.scrollWidth > window.innerWidth + 1 } : null; });
    const outEx = await pg.evaluate(() => { const s = window.AkmFinalOrder.state; return s.out && s.out.except ? s.out.except : null; });
    await pg.waitForTimeout(300);
    await ctx.close();
    return { files, errs, note, outEx, exBefore, posts, names };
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
        ok(cat && cat.byPartner && Object.keys(cat.byPartner).length > 0 && !('except' in cat), '진짜 서버 단가표 응답 = 예외 단가가 없어 except 칸 없음', cat && Object.keys(cat));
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
        const EXC = { [pick.partner]: { label: '안성', names: [pick.A], sizeOk: false } }, TOT = { [pick.partner]: { [pick.A]: 37 } };

        console.log('\n② 예외 단가 있음 · 칸 빈칸');
        const r1 = await run(br, fx, { except: EXC, totals: TOT });
        ok(r1.errs.length === 0 && r1.exBefore && r1.exBefore.hidden === false && /택배예외수량\(안성\)/.test(r1.exBefore.text) && /이 발송일 전까지 안성 누계 37박스/.test(r1.exBefore.text) && r1.exBefore.ins.length === 1 && r1.exBefore.ins[0].v === '', '칸이 뜸(제목 · 품목 1칸 빈칸 · 「이 발송일 전까지 안성 누계 37박스」)', r1.exBefore);
        ok(norm(r1) === norm(r0) && r1.note === null && r1.outEx === null && r1.posts.length === 0, '빈칸 = 기준과 파일 내용 같음 · 결과 안내 줄 없음 · 저장 요청 0', [Object.keys(r1.files), r1.posts]);

        for (const [vp, touch, want, label] of [[{ width: 390, height: 844 }, true, pick.can + 50, '넘치게'], [{ width: 884, height: 1104 }, false, pick.rows[0], '첫 줄만큼'], [{ width: 1400, height: 900 }, false, pick.can + 50, '넘치게']]) {
            console.log('\n③ 넣음 ' + want + '(' + label + ') · 폭 ' + vp.width + (touch ? ' 터치' : ''));
            const r = await run(br, fx, { except: EXC, totals: TOT, vp, touch, fill: [want] });
            const exp = (() => { let left = want, got = 0; pick.rows.forEach(q => { if (q <= left) { left -= q; got += q; } }); return got; })();
            ok(r.errs.length === 0, '오류 0', r.errs);
            ok(r.exBefore.ins[0].h >= 44 && !r.exBefore.docOver, '칸 높이 ≥ 44 · 가로 넘침 없음', r.exBefore.ins);
            const ex = r.files[exFile], keep = r.files[pick.fn];
            if (!ok(!!ex && r.names.includes(exFile), '「' + exFile + '」 파일이 따로 생김', r.names)) continue;
            ok(sum(ex.Sheet1) === exp && ex.Sheet1.slice(1).every(y => String(y[4]) === pick.A && !isJeju(y[8])) && getq(ex['수량'], pick.A) === exp && Number(ex['수량'][ex['수량'].length - 1][1]) === exp, '예외 파일 = 그 품목만 · 제주 줄 없음 · ' + exp + '박스(수량 시트 합계 같음)', [sum(ex.Sheet1), exp]);
            const keepSum = keep ? sum(keep.Sheet1) : 0;
            ok(keepSum + exp === sum(r0.files[pick.fn].Sheet1) && getq(keep && keep['수량'], pick.A) === pick.qa - exp, '남은 파일 = 원래 − ' + exp + '박스(그 품목 줄 ' + (pick.qa - exp) + ')', [keepSum, exp, getq(keep && keep['수량'], pick.A)]);
            const rowsOf = f => (f ? f.Sheet1.slice(1) : []).map(y => JSON.stringify(y)), other = Object.keys(r0.files).filter(fn => fn !== pick.fn);
            ok(JSON.stringify(rowsOf(keep).concat(rowsOf(ex)).sort()) === JSON.stringify(rowsOf(r0.files[pick.fn]).sort()) && other.every(fn => JSON.stringify(r.files[fn]) === JSON.stringify(r0.files[fn])), '두 파일 줄을 합치면 기준 파일 줄과 같음(13칸 전부) · 다른 파일은 기준과 같음');
            ok(r.posts.length === 1 && r.posts[0].partner === pick.partner && r.posts[0].label === '안성' && /^\d{4}-\d{2}-\d{2}$/.test(r.posts[0].date) && JSON.stringify(r.posts[0].items) === JSON.stringify([{ name: pick.A, want, got: exp }]), '저장 요청 1번 = 발송일·거래처·라벨·넣은 수 ' + want + '·빠진 박스 ' + exp, r.posts);
            ok(!!r.note && /택배예외수량/.test(r.note.text) && r.note.text.includes(exp + '박스') && (want > exp ? /모자람/.test(r.note.text) : !/모자람/.test(r.note.text)) && !r.note.docOver, '결과 화면 「택배예외수량: … ' + exp + '박스」 줄' + (want > exp ? '(모자람 안내)' : '') + ' · 가로 넘침 없음', r.note);
        }

        console.log('\n④ 그날 저장값이 있으면 칸에 미리 채움');
        const r4 = await run(br, fx, { except: EXC, totals: TOT, saved: [{ partner: pick.partner, label: '안성', items: [{ name: pick.A, want: pick.rows[0], got: pick.rows[0] }] }] });
        ok(r4.errs.length === 0 && r4.exBefore.ins[0].v === String(pick.rows[0]) && r4.posts.length === 1 && r4.posts[0].items[0].want === pick.rows[0] && !!r4.files[exFile], '칸에 저장된 수 ' + pick.rows[0] + ' 가 채워져 있고 그 수로 예외 파일이 나옴', [r4.exBefore.ins, r4.posts, r4.names]);
        code = fail ? 1 : 0;
    } catch (e) { console.error('ERR', e && e.stack || e, tail); }
    finally { if (br) await br.close().catch(() => {}); srv.kill(); console.log(`\n결과 ${pass}/${pass + fail}`); process.exit(code); }
})();
