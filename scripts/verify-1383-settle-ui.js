// #1383 정산 이미지 창 2개 — 화면 실클릭(실제 ao-desk.js·app.js · 읽기 전용 기동) · 지시 보내기·단가표의 except 칸은 가짜 응답
//   ① 예외 단가 없는 주 = [+] 메뉴에 「정산 이미지(택배예외)」 안 보임 ② 있는 주 = 「정산 이미지(효돈 안성)」 보임 → 누르면 그림 고르기 → 지시 글에 [택배예외:안성] · 그림 2장 = 지시 2건(글 같음)
//   ③ 일반 「정산 이미지」 = 표식 없음(종전) ④ 확인표 창 글(390 폭): 안성 그림(실적·그림 수 나란히 · 다르면 주황) · 「안성 그림이 아직 안 올라왔어요」 · 종류별 바꿔 넣기 안내 · 예외가 얽히지 않은 확인표 = 종전 글
//   실행: node scripts/verify-1383-settle-ui.js (PORT508 · 기본 3458)
'use strict';
const path = require('path'), fs = require('fs'), { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..');
const SRC508 = fs.readFileSync(path.join(__dirname, 'verify-508-ui.js'), 'utf8');
const H = path.join(__dirname, '._v1383su.js');
const headEnd = SRC508.indexOf('(async () => {\n    const srv'), plus = SRC508.slice(SRC508.indexOf('async function plusGo'));
if (headEnd < 0) throw new Error('verify-508-ui 구조가 바뀜');
fs.writeFileSync(H, SRC508.slice(0, headEnd) + '\n' + plus + '\nmodule.exports = { fakeApis, newCtx, idle, plusGo, SEL, TOKEN, USER, BASE, FX, TMP, PORT, apiJ, waitUp };\n');
const T = require(H); fs.unlinkSync(H);
const { newCtx, BASE, FX, PORT, apiJ, waitUp } = T;
let pass = 0, fail = 0; const ok = (c, m, d) => { c ? pass++ : fail++; console.log((c ? '  ✅ ' : '  ❌ ') + m + (c || d === undefined ? '' : ' — ' + JSON.stringify(d).slice(0, 700))); return !!c; };
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const HY = '효돈농협', T4 = '고당도 타이벡감귤 / 상품 및 과수: 가정용 - 4kg(로얄과 2S~M)', T8 = '고당도 타이벡감귤 / 상품 및 과수: 가정용 - 8kg(중대과 L이상)';

async function open(br, fx, cfg) {
    const hits = { naver: 0, cafe24: 0, coupang: 0, cancel: 0 }, posts = [];
    const ctx = await newCtx(br, fx, hits, cfg.vp || { width: 1400, height: 900 }, !!cfg.touch, {});
    await ctx.route('**/api/invoice/catalog*', async r => { let resp; try { resp = await r.fetch(); } catch (e) { return; } const j = await resp.json(); delete j.swap; delete j.except; if (cfg.except) j.except = cfg.except; await r.fulfill({ json: j }); });
    await ctx.route('**/api/agent-office/orders', r => { if (r.request().method() !== 'POST') return r.fallback(); const b = r.request().postDataJSON(); posts.push({ content: b.content, hasImage: !!(b.image_data || (b.images && b.images.length)), n: b.images ? b.images.length : (b.image_data ? 1 : 0) }); r.fulfill({ json: { ok: true, order: { id: 900000 + posts.length, status: '대기', content: b.content } } }); });
    const pg = await ctx.newPage(), errs = []; pg.on('pageerror', e => errs.push(e.message)); pg.on('dialog', d => d.accept());
    await pg.goto(BASE + '/', { waitUntil: 'domcontentloaded' }); await pg.waitForTimeout(2500); await pg.evaluate(() => switchPage('agent-office')); await pg.waitForTimeout(1000);
    return { ctx, pg, posts, errs };
}
const menu = async (pg, want) => { if (await pg.evaluate(() => { const m = document.getElementById('desk-plus'); return !!m && m.hidden; })) { await pg.click('#desk-plus-btn'); } await pg.waitForTimeout(900); if (want) await pg.waitForFunction(() => { const x = document.getElementById('desk-settle-ex'); return x && !x.hidden; }, null, { timeout: 8000 }).catch(() => {}); return pg.evaluate(() => { const b = document.getElementById('desk-settle-ex'), n = document.getElementById('desk-settle-now'); return { exHidden: !b || b.hidden, exText: b ? b.textContent.replace(/\s+/g, ' ').trim() : '', exH: b && !b.hidden ? Math.round(b.getBoundingClientRect().height) : 0, nowText: n ? n.textContent.replace(/\s+/g, ' ').trim() : '' }; }); };

(async () => {
    process.env.LUCKY_TABLE = 'lucky_events_v1383su';
    const srv = spawn(process.execPath, ['-r', './scripts/ro-preload-711.js', 'server.js'], { cwd: ROOT, env: { ...process.env, JWT_SECRET: 'verifytest', PORT: String(PORT), LUCKY_TABLE: 'lucky_events_v1383su' } });
    srv.stdout.on('data', () => {}); let tail = ''; srv.stderr.on('data', d => { tail = (tail + d).slice(-400); });
    let br, code = 1;
    try {
        await waitUp();
        const ver = await apiJ('/api/version').catch(() => null); ok(!!ver, '읽기 전용 기동 = /api/version 응답', ver);
        const cat = await apiJ('/api/invoice/catalog'), mp = await apiJ('/api/agent-office/invoice/memo-parse', 'POST', { memos: [] });
        const fx = FX.build({ byPartner: cat.byPartner || {}, ship: mp.suggested, later: (mp.shipDays || []).find(d => d > mp.suggested), realToday: mp.realToday, noShip: mp.noShip || [] });
        const { chromium } = require('playwright'); br = await chromium.launch();
        const EXC = { [HY]: { label: '안성', names: [T4, T8], sizeOk: false, format: 'jogong' } };

        console.log('\n① 예외 단가 없는 주');
        { const o = await open(br, fx, {}), m = await menu(o.pg);
          ok(o.errs.length === 0 && m.exHidden === true && /정산 이미지/.test(m.nowText), '[+] 메뉴에 「정산 이미지」만 · 「정산 이미지(택배예외)」 안 보임', m); await o.ctx.close(); }

        console.log('\n② 예외 단가 있는 주 · 폭 390 터치');
        { const o = await open(br, fx, { except: EXC, vp: { width: 390, height: 844 }, touch: true }), m = await menu(o.pg, true);
          ok(m.exHidden === false && /정산 이미지\(효돈 안성\)/.test(m.exText) && m.exH >= 44, '「정산 이미지(효돈 안성)」 항목이 보임 · 높이 ≥ 44', m);
          const [fc] = await Promise.all([o.pg.waitForEvent('filechooser', { timeout: 10000 }), o.pg.tap('#desk-settle-ex')]);
          await fc.setFiles([{ name: '수량(효돈 안성) 12.09.png', mimeType: 'image/png', buffer: PNG }, { name: '수량(효돈 안성) 12.09-2.png', mimeType: 'image/png', buffer: PNG }]); await o.pg.waitForTimeout(700);
          const st = await o.pg.evaluate(() => ({ v: document.getElementById('desk-input').value, thumbs: document.querySelectorAll('#desk-thumbs .desk-thumb').length, over: document.documentElement.scrollWidth > window.innerWidth + 1 }));
          ok(st.v === '정산관리에 올려줘 [택배예외:안성]' && st.thumbs === 2 && !st.over, '지시 글 = 「정산관리에 올려줘 [택배예외:안성]」 · 그림 2장 붙음 · 가로 넘침 없음', st);
          await o.pg.tap('#desk-send'); await o.pg.waitForTimeout(1500);
          ok(o.posts.length === 2 && o.posts.every(p => p.content === '정산관리에 올려줘 [택배예외:안성]' && p.hasImage && p.n === 1) && o.errs.length === 0, '보내기 = 그림마다 지시 1건(2건) · 두 건 모두 글에 표식 · 오류 0', [o.posts, o.errs]);
          await o.ctx.close(); }

        console.log('\n③ 일반 「정산 이미지」는 종전대로');
        { const o = await open(br, fx, { except: EXC }); await menu(o.pg, true);
          const [fc] = await Promise.all([o.pg.waitForEvent('filechooser', { timeout: 10000 }), o.pg.click('#desk-settle-now')]);
          await fc.setFiles([{ name: '수량(효돈) 12.09.png', mimeType: 'image/png', buffer: PNG }]); await o.pg.waitForTimeout(600);
          const v = await o.pg.evaluate(() => document.getElementById('desk-input').value);
          ok(v === '정산관리에 올려줘', '지시 글 = 「정산관리에 올려줘」(표식 없음)', v);
          // 이미 글을 써 둔 채 안성 항목을 누르면 글 뒤에 표식만 덧붙음
          await o.pg.fill('#desk-input', '12/9 효돈 안성분 정산'); await menu(o.pg, true);
          const [fc2] = await Promise.all([o.pg.waitForEvent('filechooser', { timeout: 10000 }), o.pg.click('#desk-settle-ex')]); await fc2.setFiles([]);
          const v2 = await o.pg.evaluate(() => document.getElementById('desk-input').value);
          ok(v2 === '12/9 효돈 안성분 정산 [택배예외:안성]', '글을 써 둔 채 안성 항목 = 쓴 글 뒤에 표식만 덧붙임', v2);
          await o.ctx.close(); }

        console.log('\n④ 확인표 창 글 · 폭 390');
        { const o = await open(br, fx, { except: EXC, vp: { width: 390, height: 844 }, touch: true });
          const X4 = T4 + ' [안성]', X8 = T8 + ' [안성]', cat2 = [{ name: T4, price: 14500 }, { name: T8, price: 14300 }, { name: X4, price: 15500 }, { name: X8, price: 16000 }];
          const show = async cand => o.pg.evaluate(c => { document.querySelectorAll('.ao-settle-overlay').forEach(e => e.remove()); window.aoShowSettlementConfirm({ type: 'settlement_ocr_confirm', order_id: 1, partner: '효돈농협', date: '2026-12-10', box_total: 48, candidates: { '효돈농협': c }, rows: c.rows, total: c.total, unmatched: c.unmatched, existing: c.existing });
              const b = document.getElementById('ao-settle-body') || document.querySelector('.ao-settle-overlay'); const g = id => { const e = document.getElementById(id); return e ? e.textContent.replace(/\s+/g, ' ').trim() : null; };
              return { text: b ? b.textContent.replace(/\s+/g, ' ').trim() : '', exnote: g('ao-settle-exnote'), exmiss: g('ao-settle-exmiss'), bg: (() => { const e = document.getElementById('ao-settle-exnote'); return e ? e.style.background : ''; })(), over: document.documentElement.scrollWidth > window.innerWidth + 1 }; }, cand);
          const exRows = [{ name: T4, matched: X4, qty: 28, price: 15500, subtotal: 434000, except: true }, { name: T8, matched: X8, qty: 20, price: 16000, subtotal: 320000, except: true }];
          const a = await show({ rows: exRows, total: 754000, matched: 2, unmatched: [], existing: { id: 5, amount: 2022000, ex_rows: 0, normal_rows: 3 }, catalog: cat2, except: { label: '안성', mode: 'image', only: true, applied: [{ name: T4, got: 28, moved: 28, price: 15500 }, { name: T8, got: 21, moved: 20, price: 16000 }] } });
          ok(!!a.exnote && /택배예외\(안성\) 그림/.test(a.exnote) && /4kg\(로얄과 2S~M\) 그림 28박스 · 최종발주 실적 28박스/.test(a.exnote) && /8kg\(중대과 L이상\) 그림 20박스 · 최종발주 실적 21박스 ⚠ 다름/.test(a.exnote) && /저장 전에 확인해 주세요/.test(a.exnote) && /255, 244, 229|fff4e5/i.test(a.bg) && !a.over, '안성 그림 확인표 = 그림 수·최종발주 실적 나란히 · 다른 줄 「⚠ 다름」 · 주황 바탕 · 가로 넘침 없음', a);
          ok(/안성 줄만 바꿔 넣고 일반 줄\(3개\)은 그대로 둡니다/.test(a.text) && !/저장하면 덮어씁니다/.test(a.text) && a.exmiss === null, '이미 있는 정산 안내 = 「안성 줄만 바꿔 넣고 일반 줄 3개… 그대로」(덮어쓴다는 글 아님)', a.text.slice(0, 200));
          const same = await show({ rows: exRows, total: 754000, matched: 2, unmatched: [], existing: null, catalog: cat2, except: { label: '안성', mode: 'image', only: true, applied: [{ name: T4, got: 28, moved: 28, price: 15500 }, { name: T8, got: 20, moved: 20, price: 16000 }] } });
          ok(!/다름/.test(same.exnote) && /238, 244, 255|eef4ff/i.test(same.bg), '실적 = 그림 수면 파란 바탕 · 「다름」 없음', same.exnote);
          const nRows = [{ name: T4, matched: T4, qty: 100, price: 14500, subtotal: 1450000 }, { name: T8, matched: T8, qty: 40, price: 14300, subtotal: 572000 }];
          const b2 = await show({ rows: nRows, total: 2022000, matched: 2, unmatched: [], existing: null, catalog: cat2, except_missing: { label: '안성', got: [{ name: T4, got: 28 }, { name: T8, got: 21 }] } });
          ok(!!b2.exmiss && /안성 그림이 아직 안 올라왔어요/.test(b2.exmiss) && /4kg\(로얄과 2S~M\) 28박스 · 8kg\(중대과 L이상\) 21박스/.test(b2.exmiss) && /정산 이미지\(효돈 안성\)/.test(b2.exmiss) && /서로 덮지 않아요/.test(b2.exmiss) && b2.exnote === null && !b2.over, '일반 그림 확인표(실적 있음 · 안성 줄 없음) = 「안성 그림이 아직 안 올라왔어요 · 실적 28·21 · [+] › 정산 이미지(효돈 안성)」', b2.exmiss);
          const c3 = await show({ rows: nRows, total: 2022000, matched: 2, unmatched: [], existing: { id: 5, amount: 2776000, ex_rows: 2, normal_rows: 2 }, catalog: cat2 });
          ok(/일반 줄만 바꿔 넣고 택배예외 줄 2개는 그대로 둡니다/.test(c3.text) && c3.exmiss === null, '안성 줄이 이미 있는 정산에 일반 그림 = 「일반 줄만 바꿔 넣고 택배예외 줄 2개는 그대로」', c3.text.slice(0, 200));
          const d4 = await show({ rows: nRows, total: 2022000, matched: 2, unmatched: [], existing: { id: 5, amount: 100 }, catalog: cat2.slice(0, 2) });
          ok(/저장하면 덮어씁니다/.test(d4.text) && d4.exnote === null && d4.exmiss === null, '예외가 얽히지 않은 확인표 = 종전 글 「저장하면 덮어씁니다」 그대로 · 예외 안내 없음', d4.text.slice(0, 160));
          const p5 = await show({ rows: exRows, total: 754000, matched: 2, unmatched: [], existing: { id: 5, amount: 2022000, ex_rows: 0, normal_rows: 3, paid: true }, catalog: cat2.slice(2), except: { label: '안성', mode: 'image', only: true, applied: [] } });
          const paidTxt = await o.pg.evaluate(() => { const e = document.getElementById('ao-settle-expaid'); return e ? e.textContent.replace(/s+/g, ' ').trim() : null; });
          ok(!!paidTxt && /이미 입금 표시/.test(paidTxt) && /금액이 달라져요/.test(paidTxt) && !p5.over, '이미 입금 표시된 날 = 「이미 입금 표시가 있어요 · 저장하면 금액이 달라져요」 알림 · 넘침 없음', paidTxt);
          await show({ rows: nRows, total: 2022000, matched: 2, unmatched: [], existing: { id: 5, amount: 100 }, catalog: cat2.slice(0, 2) });
          ok(await o.pg.evaluate(() => !document.getElementById('ao-settle-expaid')), 'paid 재료가 없는 확인표 = 입금 알림 없음(종전)');
          ok(o.errs.length === 0, '오류 0', o.errs);
          await o.ctx.close(); }
        code = fail ? 1 : 0;
    } catch (e) { console.error('ERR', e && e.stack || e, tail); }
    finally { if (br) await br.close().catch(() => {}); srv.kill(); console.log(`\n결과 ${pass}/${pass + fail}`); process.exit(code); }
})();
