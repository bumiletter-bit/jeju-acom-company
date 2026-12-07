// #1385 행사 품목 바꿔 잡기 — 최종발주 화면 실클릭(실제 final-order.js·core·invoice-v2 + 가짜 주문) · verify-955-fo.js 와 같은 틀
//   🔴 실DB 읽기만(ro-preload-711 · 쓰기 삼킴 · 타이머 0) · 불러오기·표식·기록 API = 가짜 route · 단가표 응답은 진짜 서버 것에 swap 칸만 얹음
//   ① 설정 없음 = 결과 파일 받아 둠(기준) ② 같은 자료 + swap(기준 파일의 품목 A → B) = A 줄 사라지고 B 줄에 합쳐짐 · 합계 같음 · 결과 화면에 「행사 품목으로 바꿈」 줄 · 오류 0
//   ③ 기간이 지난 swap = 기준과 파일 내용 같음   실행: node scripts/verify-1385-ui.js (PORT508 · 기본 3458)
'use strict';
const path = require('path'), fs = require('fs'), { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..');
const SRC508 = fs.readFileSync(path.join(__dirname, 'verify-508-ui.js'), 'utf8');
const H = path.join(__dirname, '._v1385h.js');
const headEnd = SRC508.indexOf('(async () => {\n    const srv'), plus = SRC508.slice(SRC508.indexOf('async function plusGo'));
if (headEnd < 0) throw new Error('verify-508-ui 구조가 바뀜');
fs.writeFileSync(H, SRC508.slice(0, headEnd) + '\n' + plus + '\nmodule.exports = { fakeApis, newCtx, setCash, idle, plusGo, SEL, TOKEN, USER, BASE, FX, XLSX, TMP, PORT, apiJ, waitUp };\n');
const T = require(H); fs.unlinkSync(H);
const { newCtx, setCash, idle, plusGo, SEL, BASE, FX, XLSX, TMP, PORT, apiJ, waitUp } = T;
let pass = 0, fail = 0; const ok = (c, m, d) => { c ? pass++ : fail++; console.log((c ? '  ✅ ' : '  ❌ ') + m + (c || d === undefined ? '' : ' — ' + JSON.stringify(d).slice(0, 700))); return !!c; };
const EMPTY = { ok: true, memo_text: '', lines: [], cash_aoa: [], cash_ids: [], waiting: [], held: [], ids: [] };

async function run(br, fx, cfg) {
    const hits = { naver: 0, cafe24: 0, coupang: 0, cancel: 0 };
    const ctx = await newCtx(br, fx, hits, cfg.vp || { width: 1400, height: 900 }, false, {});
    await ctx.route('**/api/order-memo/for-ship*', r => r.fulfill({ json: EMPTY }));
    await ctx.route('**/api/order-memo/used', r => r.fulfill({ json: { ok: true, n: 1 } }));
    await ctx.route('**/api/agent-office/final-order/marks', r => r.fulfill({ json: { ok: true } }));
    await ctx.route('**/api/invoice/catalog*', async r => { const resp = await r.fetch(); const j = await resp.json(); delete j.swap; delete j.except; if (cfg.swap) j.swap = cfg.swap;   /* #1391: 실DB 에 행사(order_item_swap)·안성 단가(ex_items)가 켜진 동안엔 진짜 응답에 swap·except 가 옴 → 기준 실행이 「설정 없음」이 되게 둘 다 지우고 시험 값만 얹음 */ await r.fulfill({ json: j }); });
    const pg = await ctx.newPage(), errs = []; pg.on('pageerror', e => errs.push(e.message)); pg.on('dialog', d => d.accept());
    await pg.goto(BASE + '/', { waitUntil: 'domcontentloaded' }); await pg.waitForTimeout(2500); await pg.evaluate(() => switchPage('agent-office')); await pg.waitForTimeout(1000);
    await plusGo(pg, SEL.btn); await pg.waitForSelector(SEL.panel, { state: 'visible', timeout: 10000 });
    await pg.waitForFunction(sel => /^\d{4}-\d{2}-\d{2}$/.test(document.querySelector(sel.ship).value), SEL, { timeout: 40000 }); await idle(pg);
    await setCash(pg, null);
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
    for (const n of names) { const [d] = await Promise.all([pg.waitForEvent('download', { timeout: 30000 }), pg.locator(`[data-fo-save="${n}"]`).click()]); const f = path.join(TMP, 'v1385-' + Date.now() + '.xlsx'); await d.saveAs(f); const wb = XLSX.readFile(f); files[n] = {}; wb.SheetNames.forEach(sn => { files[n][sn] = XLSX.utils.sheet_to_json(wb.Sheets[sn], { header: 1, defval: '' }); }); }
    const note = await pg.evaluate(() => { const e = document.getElementById('fo-swap-result'); return e ? { text: e.textContent.replace(/\s+/g, ' ').trim(), over: e.scrollWidth > e.clientWidth + 1, docOver: document.documentElement.scrollWidth > window.innerWidth + 1 } : null; });
    const outSwap = await pg.evaluate(() => { const s = window.AkmFinalOrder.state; return s.out && s.out.swap ? s.out.swap : null; });
    await ctx.close();
    return { files, errs, note, outSwap };
}
const norm = r => JSON.stringify(Object.keys(r.files).sort().map(fn => [fn, r.files[fn]]));
const kst = off => new Date(Date.now() + 9 * 3600e3 + off * 86400e3).toISOString().slice(0, 10);

(async () => {
    process.env.LUCKY_TABLE = 'lucky_events_v1385';
    const srv = spawn(process.execPath, ['-r', './scripts/ro-preload-711.js', 'server.js'], { cwd: ROOT, env: { ...process.env, JWT_SECRET: 'verifytest', PORT: String(PORT), LUCKY_TABLE: 'lucky_events_v1385' } });
    srv.stdout.on('data', () => {}); let tail = ''; srv.stderr.on('data', d => { tail = (tail + d).slice(-400); });
    let br, code = 1;
    try {
        await waitUp();
        const ver = await apiJ('/api/version').catch(() => null); ok(!!ver, '읽기 전용 기동 = /api/version 응답', ver);
        const cat = await apiJ('/api/invoice/catalog'), mp = await apiJ('/api/agent-office/invoice/memo-parse', 'POST', { memos: [] });
        /* #1391: 종전 단언 「진짜 응답에 swap·except 칸 없음」은 실DB 설정에 따라 바뀌는 값(12/7~12/11 행사·안성 켜짐 = 늘 실패)이라 낡음 → 진짜 응답은 byPartner 만 보고, swap·except 는 화면 쪽 route 가 지워 기준을 「설정 없음」으로 고정(위 route) · 실DB 상태는 참고로 찍음 */
        ok(cat && cat.byPartner && Object.keys(cat.byPartner).length > 0, '진짜 서버 단가표 응답 = byPartner 있음(swap·except 는 화면 route 가 지우고 시험 값만 얹음)', cat && Object.keys(cat));
        console.log(`    (참고) 지금 실DB 단가표 응답 칸 = ${cat ? Object.keys(cat).join(',') : '없음'}`);
        const ship = mp.suggested, later = (mp.shipDays || []).find(d => d > ship);
        const fx = FX.build({ byPartner: cat.byPartner || {}, ship, later, realToday: mp.realToday, noShip: mp.noShip || [] });
        const { chromium } = require('playwright'); br = await chromium.launch();

        console.log('\n① 기준(설정 없음)');
        const r0 = await run(br, fx, {});
        ok(r0.errs.length === 0 && r0.note === null && r0.outSwap === null, '오류 0 · 「행사 품목으로 바꿈」 줄 없음', [r0.errs, r0.note]);
        // 기준 파일에서 같은 거래처 수량 표의 꼬리 없는 품목 둘(A → B)을 고름
        let pick = null;
        for (const fn of Object.keys(r0.files)) { const q = (r0.files[fn]['수량'] || []).filter(x => String(x[0]) && !/!$|동봉물/.test(String(x[0]))); const partner = Object.keys(cat.byPartner).find(p => q.length >= 2 && q.every(x => cat.byPartner[p].includes(String(x[0])))) || Object.keys(cat.byPartner).find(p => q.filter(x => cat.byPartner[p].includes(String(x[0]))).length >= 2); if (!partner) continue; const two = q.filter(x => cat.byPartner[partner].includes(String(x[0]))).slice(0, 2); if (two.length === 2) { pick = { fn, partner, A: String(two[0][0]), qa: Number(two[0][1]), B: String(two[1][0]), qb: Number(two[1][1]) }; break; } }
        if (!ok(!!pick, '기준 파일에 바꿔 볼 품목 둘이 있음', Object.keys(r0.files))) throw new Error('자료 없음');
        console.log(`    A 「${pick.A}」 ${pick.qa} → B 「${pick.B}」 ${pick.qb} (${pick.partner})`);
        const swapOn = { start: kst(-1), end: kst(1), pairs: [{ partner: pick.partner, from: pick.A, to: pick.B }] };

        for (const vp of [{ width: 1400, height: 900 }, { width: 390, height: 844 }, { width: 884, height: 1104 }]) {
            console.log(`\n② 켬 · 폭 ${vp.width}`);
            const r = await run(br, fx, { swap: swapOn, vp });
            const q = (r.files[pick.fn] || {})['수량'] || [], q0 = r0.files[pick.fn]['수량'], get = (t, n) => { const x = t.find(y => String(y[0]) === n); return x ? Number(x[1]) : 0; }, tot = t => Number(t[t.length - 1][1]);
            const tailSum = t => t.filter(x => String(x[0]).startsWith(pick.A + ' ')).reduce((s, x) => s + Number(x[1]), 0);
            ok(r.errs.length === 0, '오류 0', r.errs);
            ok(get(q, pick.A) === 0 && get(q, pick.B) === pick.qa + pick.qb && tot(q) === tot(q0) && tailSum(q) === 0, `수량 표: A 줄 없음 · B = ${pick.qa} + ${pick.qb} · 합계 그대로(${tot(q0)})`, [get(q, pick.A), get(q, pick.B), tot(q), tot(q0)]);
            const s1 = r.files[pick.fn].Sheet1, s0 = r0.files[pick.fn].Sheet1;
            ok(s1.length === s0.length && !s1.some(x => String(x[4]) === pick.A || String(x[4]).startsWith(pick.A + ' ')) && s1.slice(1).reduce((s, x) => s + Number(x[5]), 0) === s0.slice(1).reduce((s, x) => s + Number(x[5]), 0), '양식: 줄 수·박스 합 같음 · 옵션 칸에 A 없음');
            const strip = s => JSON.stringify(s.map(x => x.filter((_, i) => i !== 4)).sort()), other = Object.keys(r0.files).filter(fn => fn !== pick.fn);
            ok(strip(s1) === strip(s0) && other.every(fn => JSON.stringify(r.files[fn]) === JSON.stringify(r0.files[fn])), '옵션 칸 말고는 같은 줄들 · 다른 파일(다른 거래처·스토어 양식)은 기준과 같음');
            ok(!!r.note && /행사 품목으로 바꿈/.test(r.note.text) && r.note.text.includes(String(r.outSwap && r.outSwap[0] && r.outSwap[0].qty) + '박스') && !r.note.docOver, '결과 화면에 「행사 품목으로 바꿈: … n박스」 줄 · 가로 넘침 없음', r.note);
            ok(Array.isArray(r.outSwap) && r.outSwap.length === 1 && r.outSwap[0].from === pick.A && r.outSwap[0].to === pick.B && r.outSwap[0].qty >= pick.qa, '바꾼 내역 = A → B', r.outSwap);
        }

        console.log('\n③ 기간 지난 설정');
        const r3 = await run(br, fx, { swap: { start: kst(-9), end: kst(-2), pairs: swapOn.pairs } });
        ok(r3.errs.length === 0 && r3.note === null && norm(r3) === norm(r0), '기준과 파일 내용 같음 · 안내 줄 없음', r3.note);
        code = fail ? 1 : 0;
    } catch (e) { console.error('ERR', e && e.stack || e, tail); }
    finally { if (br) await br.close().catch(() => {}); srv.kill(); console.log(`\n결과 ${pass}/${pass + fail}`); process.exit(code); }
})();
