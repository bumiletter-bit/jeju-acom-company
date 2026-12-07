// #1383 ㉮ 중간발주 택배예외(안성) 가름 — 화면 실클릭(실제 ao-desk.js·app.js·core + 가짜 주문) · verify-955-fo.js 와 같은 틀
//   🔴 실DB 읽기만(ro-preload-711 · 쓰기 삼킴 · 타이머 0) · 주문 불러오기·택배예외 읽기/예정 저장 = 가짜 route · 단가표 응답은 진짜 서버 것에 except 칸만 얹음
//   ① 예외 단가 없음 = 칸 없음(기준 표) ② 예외 단가 있음 + 이월 0 + 예정 0 = 기준과 같은 표 · 저장 0
//   ③ 이월 잔여가 있음 = 「거래처 안성(예정 · 최종발주 때 확정)」 표가 따로 · 두 표 합 = 기준 · 칸 글 ④ 예정 수를 치면(390 터치) 표가 다시 그려지고 예정 저장 요청 1번(plan 만) ⑤ 최종발주 칸에 예정 수 미리 채움
//   실행: node scripts/verify-1383-qty-ui.js (PORT508 · 기본 3458)
'use strict';
const path = require('path'), fs = require('fs'), { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..');
const SRC508 = fs.readFileSync(path.join(__dirname, 'verify-508-ui.js'), 'utf8');
const H = path.join(__dirname, '._v1383q.js');
const headEnd = SRC508.indexOf('(async () => {\n    const srv'), plus = SRC508.slice(SRC508.indexOf('async function plusGo'));
if (headEnd < 0) throw new Error('verify-508-ui 구조가 바뀜');
fs.writeFileSync(H, SRC508.slice(0, headEnd) + '\n' + plus + '\nmodule.exports = { fakeApis, newCtx, setCash, idle, plusGo, SEL, TOKEN, USER, BASE, FX, XLSX, TMP, PORT, apiJ, waitUp };\n');
const T = require(H); fs.unlinkSync(H);
const { newCtx, setCash, idle, plusGo, SEL, BASE, FX, PORT, apiJ, waitUp } = T;
let pass = 0, fail = 0; const ok = (c, m, d) => { c ? pass++ : fail++; console.log((c ? '  ✅ ' : '  ❌ ') + m + (c || d === undefined ? '' : ' — ' + JSON.stringify(d).slice(0, 700))); return !!c; };
const shortOf = p => p.replace(/\([^)]*\)/g, '').replace(/농협/g, '').trim();

async function qty(br, fx, cfg) {
    const hits = { naver: 0, cafe24: 0, coupang: 0, cancel: 0 }, plans = [], other = [];
    const ctx = await newCtx(br, fx, hits, cfg.vp || { width: 1400, height: 900 }, !!cfg.touch, {});
    await ctx.route('**/api/invoice/catalog*', async r => { let resp; try { resp = await r.fetch(); } catch (e) { return; } const j = await resp.json(); delete j.swap; delete j.except; if (cfg.except) j.except = cfg.except; await r.fulfill({ json: j }); });
    await ctx.route('**/api/agent-office/final-order/except-plan', r => { plans.push(r.request().postDataJSON()); r.fulfill({ json: { ok: true } }); });
    await ctx.route('**/api/agent-office/final-order/except?*', r => { if (r.request().method() !== 'GET') { other.push(r.request().url()); return r.fulfill({ json: { ok: true } }); } r.fulfill({ json: { ok: true, date: '', rows: [], totals: {}, carry: cfg.carry || {}, plan: cfg.plan || {}, planOn: cfg.planOn || {} } }); });
    const pg = await ctx.newPage(), errs = []; pg.on('pageerror', e => errs.push(e.message)); pg.on('dialog', d => d.accept());
    await pg.goto(BASE + '/', { waitUntil: 'domcontentloaded' }); await pg.waitForTimeout(2500); await pg.evaluate(() => switchPage('agent-office')); await pg.waitForTimeout(1000);
    await plusGo(pg, '#desk-qty-now');
    await pg.waitForSelector('#qty-figs figure', { timeout: 90000 }); await pg.waitForTimeout(500);
    const read = () => pg.evaluate(() => ({ figs: [...document.querySelectorAll('#qty-figs figure')].map(f => { const b = f.querySelector('figcaption b'), s = f.querySelector('figcaption span'); const m = /합계 ([0-9,]+)박스/.exec(s ? s.textContent : ''); return { title: b ? b.textContent : '', total: m ? Number(m[1].replace(/,/g, '')) : -1, text: s ? s.textContent : '' }; }),
        ex: (() => { const e = document.getElementById('qty-ex'); return e ? { hidden: e.hidden, text: e.textContent.replace(/\s+/g, ' ').trim(), chk: (e.querySelector('.qty-ex-on') || {}).checked === true, chkH: e.querySelector('.qty-ex-chk') ? Math.round(e.querySelector('.qty-ex-chk').getBoundingClientRect().height) : 0, goH: e.querySelector('.qty-ex-go') ? Math.round(e.querySelector('.qty-ex-go').getBoundingClientRect().height) : 0, state: (e.querySelector('.qty-ex-state') || {}).textContent || '', ins: [...e.querySelectorAll('.qty-ex-in')].map(i => ({ v: i.value, h: Math.round(i.getBoundingClientRect().height), n: i.dataset.qexN })) } : null; })(), docOver: document.documentElement.scrollWidth > window.innerWidth + 1 }));
    const first = await read(); let after = null; const snaps = [];
    const hit = async loc => { await loc.scrollIntoViewIfNeeded(); if (cfg.touch) await loc.tap(); else await loc.click(); };
    for (const st of cfg.steps || []) {   // ['type', 품목, 수] · ['check'](체크 칸 누름) · ['go']([확인])
        if (st[0] === 'type') { await hit(pg.locator('.qty-ex-in[data-qex-n="' + st[1].replace(/"/g, '\\"') + '"]').first()); await pg.keyboard.type(String(st[2]), { delay: 30 }); await pg.keyboard.press('Tab'); await pg.waitForTimeout(900); }
        else if (st[0] === 'check') { await hit(pg.locator('#qty-ex .qty-ex-on').first()); await pg.waitForTimeout(300); }
        else if (st[0] === 'go') { await hit(pg.locator('#qty-ex .qty-ex-go').first()); await pg.waitForTimeout(2500); }
        snaps.push(Object.assign(await read(), { plans: plans.length }));
    }
    after = snaps[snaps.length - 1] || null;
    if (cfg.shot) await pg.locator('#desk-qty').screenshot({ path: cfg.shot }).catch(() => {});
    await ctx.close();
    return { first, after, snaps, plans, other, errs };
}

(async () => {
    process.env.LUCKY_TABLE = 'lucky_events_v1383q';
    const srv = spawn(process.execPath, ['-r', './scripts/ro-preload-711.js', 'server.js'], { cwd: ROOT, env: { ...process.env, JWT_SECRET: 'verifytest', PORT: String(PORT), LUCKY_TABLE: 'lucky_events_v1383q' } });
    srv.stdout.on('data', () => {}); let tail = ''; srv.stderr.on('data', d => { tail = (tail + d).slice(-400); });
    let br, code = 1;
    try {
        await waitUp();
        const cat = await apiJ('/api/invoice/catalog'), mp = await apiJ('/api/agent-office/invoice/memo-parse', 'POST', { memos: [] });
        const ship = mp.suggested, later = (mp.shipDays || []).find(d => d > ship);
        const fx = FX.build({ byPartner: cat.byPartner || {}, ship, later, realToday: mp.realToday, noShip: mp.noShip || [] });
        const { chromium } = require('playwright'); br = await chromium.launch();
        const sum = (r, t) => (r.figs.find(f => f.title === t) || { total: 0 }).total;

        console.log('\n① 기준(예외 단가 없음)');
        const r0 = await qty(br, fx, {});
        ok(r0.errs.length === 0 && r0.first.figs.length > 0 && (!r0.first.ex || r0.first.ex.hidden) && r0.plans.length === 0, '오류 0 · 표가 그려짐 · 택배예외 칸 안 뜸 · 저장 요청 0', [r0.errs, r0.first.figs.map(f => f.title)]);
        const P = Object.keys(cat.byPartner).map(p => [p, sum(r0.first, p)]).sort((a, b) => b[1] - a[1])[0];
        if (!ok(!!P && P[1] >= 2, '기준 표에 거래처 표가 있음(2박스 이상)', r0.first.figs)) throw new Error('자료 없음');
        const partner = P[0], total0 = P[1], names = cat.byPartner[partner], EXC = { [partner]: { label: '안성', names, sizeOk: false } }, exTitle = partner + ' 안성(예정 · 최종발주 때 확정)';
        console.log('    거래처 「' + partner + '」 기준 합계 ' + total0 + '박스 · 예외 품목 ' + names.length + '종(그 거래처 품목 전부로 시험)');

        console.log('\n② 예외 단가 있음 · 이월 0 · 예정 0');
        const r1 = await qty(br, fx, { except: EXC });
        ok(r1.errs.length === 0 && r1.first.ex && r1.first.ex.hidden === false && /택배예외수량\(안성\)/.test(r1.first.ex.text) && /오늘 안성에 올릴 수\(예정\)/.test(r1.first.ex.text) && /최종발주 때 확정/.test(r1.first.ex.text) && r1.first.ex.ins.length === names.length && r1.first.ex.ins.every(i => i.v === ''), '칸이 뜸(제목 · 「오늘 안성에 올릴 수(예정) — 최종발주 때 확정」 · 품목마다 빈칸)', r1.first.ex && r1.first.ex.text.slice(0, 200));
        ok(JSON.stringify(r1.first.figs) === JSON.stringify(r0.first.figs) && r1.plans.length === 0, '표 = 기준과 같음(제목·종 수·합계) · 저장 요청 0', [r1.first.figs, r0.first.figs]);

        console.log('\n③ 이월 잔여가 있음(품목마다 1박스) · 체크 안 함 = 가르지 않음');
        const CAR = { [partner]: Object.fromEntries(names.map(n => [n, 1])) }, same = r => JSON.stringify(r.figs) === JSON.stringify(r0.first.figs);
        const r2 = await qty(br, fx, { except: EXC, carry: CAR });
        ok(r2.errs.length === 0 && same(r2.first) && r2.first.ex.chk === false && r2.plans.length === 0, '열면 꺼져 있음 · 표 = 기준과 같음(이월 잔여가 있어도 안 갈림) · 저장 요청 0', r2.first.figs);
        ok(/이월 잔여 1박스/.test(r2.first.ex.text) && new RegExp('이월 잔여 ' + names.length + '박스 있음 · 안성으로 보내려면 체크하고 \\[확인\\]').test(r2.first.ex.state) && !/지금 주문 기준/.test(r2.first.ex.text), '안내 「지금은 전부 … 으로 나가요. 이월 잔여 n박스 있음 · 안성으로 보내려면 체크하고 [확인]」', r2.first.ex.state);

        console.log('\n③-2 체크 → [확인] = 그때 갈리고 저장');
        const r2b = await qty(br, fx, { except: EXC, carry: CAR, steps: [['check'], ['go']], shot: path.join(T.TMP, 'v1383q-carry.png') });
        ok(r2b.errs.length === 0 && same(r2b.snaps[0]) && r2b.snaps[0].plans === 0 && r2b.snaps[0].ex.chk === true && /\[확인\]을 눌러야/.test(r2b.snaps[0].ex.state), '체크만 = 표 그대로 · 저장 0 · 「[확인]을 눌러야 …」', r2b.snaps[0].ex.state);
        const ex2 = sum(r2b.after, exTitle), keep2 = sum(r2b.after, partner);
        ok(ex2 >= 1 && ex2 + keep2 === total0, '[확인] 뒤 「' + exTitle + '」 표가 따로 · 두 표 합 ' + (ex2 + keep2) + ' = 기준 ' + total0, r2b.after.figs);
        ok(r2b.after.figs.filter(f => f.title !== partner && f.title !== exTitle).every(f => JSON.stringify(f) === JSON.stringify(r0.first.figs.find(g => g.title === f.title))), '다른 거래처·미매칭 표 = 기준과 같음');
        ok(/지금 주문 기준 안성 \d+박스/.test(r2b.after.ex.text) && /발송분 안성 예정으로 저장했어요 · 오늘 올릴 수 0\(이월 잔여만\)/.test(r2b.after.ex.state) && /지우려면 체크를 풀고 \[확인\]/.test(r2b.after.ex.state) && r2b.after.ex.chk === true, '칸 옆 「지금 주문 기준 안성 n박스 · 남는 수 …」 · 상태 「안성으로 보냄 — 표가 … 갈려 있어요」', r2b.after.ex.state);
        ok(r2b.plans.length === 1 && r2b.plans[0].on === true && r2b.plans[0].partner === partner && r2b.plans[0].label === '안성' && /^\d{4}-\d{2}-\d{2}$/.test(r2b.plans[0].date) && Object.values(r2b.plans[0].plan).every(v => v === 0) && Object.keys(r2b.plans[0]).sort().join() === 'date,label,on,partner,plan' && r2b.other.length === 0, '저장 요청 1번 = 발송일·거래처·라벨·plan·on 뿐(올린 수·나간 박스·열쇠 없음) · 다른 저장 요청 0', [r2b.plans, r2b.other]);

        console.log('\n④ 수를 침 → 체크 → [확인] → 체크 풀고 [확인] · 폭 390 터치');
        const r3 = await qty(br, fx, { except: EXC, vp: { width: 390, height: 844 }, touch: true, steps: [['type', names[0], 999], ['check'], ['go'], ['check'], ['go']] });
        const [sT, sC, sG, sU, sX] = r3.snaps, pick = sT.ex.ins.find(i => i.n === names[0]);
        ok(r3.errs.length === 0 && pick && pick.v === '999' && pick.h >= 44 && sT.ex.chkH >= 44 && sT.ex.goH >= 44 && !sT.docOver, '친 값 999 그대로 · 칸·체크 줄·[확인] 높이 ≥ 44 · 가로 넘침 없음', [pick, sT.ex.chkH, sT.ex.goH, sT.docOver]);
        ok(same(sT) && sT.plans === 0 && sT.ex.chk === false, '수만 넣음 = 표 그대로 · 저장 요청 0(체크 꺼짐)', sT.figs);
        ok(same(sC) && sC.plans === 0, '체크만 = 표 그대로 · 저장 요청 0');
        const ex3 = sum(sG, exTitle), keep3 = sum(sG, partner);
        ok(sG.plans === 1 && r3.plans[0].on === true && r3.plans[0].plan[names[0]] === 999 && ex3 + keep3 === total0 && sG.ex.ins.find(i => i.n === names[0]).v === '999' && sG.ex.chk === true && /예정으로 저장했어요 · .+ 999./.test(sG.ex.state) && !sG.docOver, '[확인] = 저장 1번(on · 999) · 두 표 합 ' + (ex3 + keep3) + ' = 기준 ' + total0 + '(안성 표 ' + ex3 + '박스) · 친 값 그대로', [r3.plans[0], sG.figs]);
        ok(sU.plans === 1 && sU.ex.chk === false && JSON.stringify(sU.figs) === JSON.stringify(sG.figs) && /\[확인\]을 눌러야 안성 예정이 지워지고/.test(sU.ex.state), '체크를 풀기만 = 표·저장 그대로 · 「[확인]을 눌러야 안성 예정이 지워지고 …」', sU.ex.state);
        ok(sX.plans === 2 && r3.plans[1].on === false && Object.values(r3.plans[1].plan).every(v => v === 0) && same(sX) && sX.ex.chk === false && r3.other.length === 0, '풀고 [확인] = 저장(on false · 예정 0) · 표 = 기준과 같음(하나로)', [r3.plans[1], sX.figs]);

        console.log('\n⑤ [확인]으로 켠 날을 다시 열면 = 켜진 채 · 예정 수 채워짐(중간발주·최종발주)');
        const PLAN = { [partner]: { [names[0]]: 37 } }, PON = { [partner]: true };
        const r4 = await qty(br, fx, { except: EXC, plan: PLAN, planOn: PON });
        ok(r4.first.ex.ins.find(i => i.n === names[0]).v === '37' && r4.first.ex.chk === true && sum(r4.first, exTitle) + sum(r4.first, partner) === total0 && r4.plans.length === 0, '중간발주 = 체크 켜짐 · 칸에 37 · 두 표 합 = 기준 · 열기만 해서는 저장 0', [r4.first.ex.chk, r4.first.figs]);

        {   // 최종발주 화면
            const hits = { naver: 0, cafe24: 0, coupang: 0, cancel: 0 };
            const ctx = await newCtx(br, fx, hits, { width: 1400, height: 900 }, false, {});
            await ctx.route('**/api/order-memo/for-ship*', r => r.fulfill({ json: { ok: true, memo_text: '', lines: [], cash_aoa: [], cash_ids: [], waiting: [], held: [], ids: [] } }));
            await ctx.route('**/api/invoice/catalog*', async r => { let resp; try { resp = await r.fetch(); } catch (e) { return; } const j = await resp.json(); delete j.swap; j.except = EXC; await r.fulfill({ json: j }); });
            await ctx.route('**/api/agent-office/final-order/except?*', r => r.fulfill({ json: { ok: true, date: '', rows: [{ partner, label: '안성', items: [] }], totals: {}, carry: {}, plan: PLAN, planOn: PON } }));
            const pg = await ctx.newPage(); pg.on('dialog', d => d.accept());
            await pg.goto(BASE + '/', { waitUntil: 'domcontentloaded' }); await pg.waitForTimeout(2500); await pg.evaluate(() => switchPage('agent-office')); await pg.waitForTimeout(1000);
            await plusGo(pg, SEL.btn); await pg.waitForSelector(SEL.panel, { state: 'visible', timeout: 10000 });
            await pg.waitForFunction(sel => /^\d{4}-\d{2}-\d{2}$/.test(document.querySelector(sel.ship).value), SEL, { timeout: 40000 }); await idle(pg); await pg.waitForTimeout(800);
            const fo = await pg.evaluate(n => { const e = document.getElementById('fo-ex'), i = e && [...e.querySelectorAll('.fo-ex-in')].find(x => x.dataset.exN === n); return { on: (e && e.querySelector('[data-ex-on]') || {}).checked === true, v: i ? i.value : null, text: e ? e.textContent.replace(/\s+/g, ' ').trim() : '' }; }, names[0]);
            ok(fo.v === '37' && fo.on === true && /중간발주 때 넣은 예정 수예요/.test(fo.text) && /오늘 안성으로 37박스까지 나가요\(이월 0 \+ 오늘 37\)/.test(fo.text), '최종발주 = 「오늘 안성으로 보냄」 켜진 채 · 칸에 37 + 「중간발주 때 넣은 예정 수예요」 · 「오늘 안성으로 37박스까지 나가요(이월 0 + 오늘 37)」', fo);
            await ctx.close();
        }
        code = fail ? 1 : 0;
    } catch (e) { console.error('ERR', e && e.stack || e, tail); }
    finally { if (br) await br.close().catch(() => {}); srv.kill(); console.log(`\n결과 ${pass}/${pass + fail}`); process.exit(code); }
})();
