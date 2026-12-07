// #955·#956 최종발주 실코드 검증 — 실제 final-order.js·core·invoice-v2 + 가짜 주문·가짜 for-ship → 받은 파일을 다시 열어 배송메시지(J칸) 대조
//   🔴 실DB 읽기만(ro-preload-711 · 쓰기 삼킴 · 타이머 0) · 불러오기·표식·기록 API = 가짜 route · 실행: node scripts/verify-955-fo.js (PORT508 · 기본 3458)
//   종전 대조 = git HEAD 의 final-order.js 를 route 로 얹어 같은 자료로 돌림 → 값 없는 줄은 카드·파일 바이트 같아야 함
'use strict';
const path = require('path'), fs = require('fs'), { spawn, execSync } = require('child_process');
const ROOT = path.join(__dirname, '..');
// verify-508-ui.js 의 시험 도우미(가짜 API·창 열기·대기)를 그대로 재사용 — 본 실행부만 빼고 임시 모듈로
const SRC508 = fs.readFileSync(path.join(__dirname, 'verify-508-ui.js'), 'utf8');
const H = path.join(__dirname, '._v955h.js');
const headEnd = SRC508.indexOf('(async () => {\n    const srv'), plus = SRC508.slice(SRC508.indexOf('async function plusGo'));
if (headEnd < 0) throw new Error('verify-508-ui 구조가 바뀜');
fs.writeFileSync(H, SRC508.slice(0, headEnd) + '\n' + plus + '\nmodule.exports = { fakeApis, newCtx, setCash, idle, plusGo, SEL, TOKEN, USER, BASE, FX, XLSX, TMP, PORT, apiJ, waitUp };\n');
const T = require(H); fs.unlinkSync(H);
const { newCtx, setCash, idle, plusGo, SEL, BASE, FX, XLSX, TMP, PORT, apiJ, waitUp } = T;
let pass = 0, fail = 0; const ok = (c, m, d) => { c ? pass++ : fail++; console.log((c ? '  ✅ ' : '  ❌ ') + m + (c || d === undefined ? '' : ' — ' + JSON.stringify(d).slice(0, 700))); return !!c; };
const HEAD_FO = execSync('git show HEAD:public/final-order.js', { cwd: ROOT, maxBuffer: 64 << 20 }).toString();
const EMPTY = { ok: true, memo_text: '', lines: [], cash_aoa: [], cash_ids: [], waiting: [], held: [], ids: [] };
const sm = (id, key, text, plat) => ({ id, key, plat: plat || '네이버', text, line: key + ' 배송메모 ' + text + ' ' + (plat || '네이버'), ship_date: null, checked: { plat: plat || '네이버', as: 'order', at: '2026-11-02T00:00:00Z', ship_memo: text } });

async function run(br, fx, cfg) {
    const hits = { naver: 0, cafe24: 0, coupang: 0, cancel: 0 }, used = [], marksSent = [];
    const ctx = await newCtx(br, fx, hits, cfg.vp || { width: 1400, height: 900 }, false, {});
    await ctx.route('**/api/order-memo/for-ship*', r => r.fulfill({ json: Object.assign({}, EMPTY, cfg.forShip || {}) }));
    await ctx.route('**/api/order-memo/used', r => { used.push(r.request().postDataJSON()); r.fulfill({ json: { ok: true, n: 1 } }); });
    await ctx.route('**/api/agent-office/final-order/marks', r => { marksSent.push(r.request().postDataJSON()); r.fulfill({ json: { ok: true } }); });
    if (cfg.head) await ctx.route('**/final-order.js*', r => r.fulfill({ contentType: 'application/javascript', body: HEAD_FO }));
    const pg = await ctx.newPage(), errs = []; pg.on('pageerror', e => errs.push(e.message)); pg.on('dialog', d => d.accept());
    await pg.goto(BASE + '/', { waitUntil: 'domcontentloaded' }); await pg.waitForTimeout(2500); await pg.evaluate(() => switchPage('agent-office')); await pg.waitForTimeout(1000);
    await plusGo(pg, SEL.btn); await pg.waitForSelector(SEL.panel, { state: 'visible', timeout: 10000 });
    await pg.waitForFunction(sel => /^\d{4}-\d{2}-\d{2}$/.test(document.querySelector(sel.ship).value), SEL, { timeout: 40000 }); await idle(pg);
    await setCash(pg, null);
    await pg.click(SEL.start); await idle(pg);
    await pg.waitForFunction(() => window.AkmFinalOrder.state.judged, null, { timeout: 60000 }); await idle(pg);
    if (cfg.memo) { await pg.fill(SEL.memo, cfg.memo); await pg.waitForTimeout(100); }
    const rejudge = async () => { await pg.click(SEL.rejudge); await idle(pg); await pg.waitForFunction(() => window.AkmFinalOrder.state.judged && !window.AkmFinalOrder.state.stale, null, { timeout: 60000 }); await idle(pg); };
    await rejudge();   // 메모함을 넣은 뒤 상태 = 항상 다시 판정으로 맞춤
    if (cfg.afterJudge) { await cfg.afterJudge(pg, rejudge); }
    const snap = () => pg.evaluate(() => { const s = window.AkmFinalOrder.state; return { cards: s.cards.map(c => ({ id: c.id, type: c.type, tag: c.tag, title: c.title, lines: c.lines, choices: c.choices })), info: s.info.map(i => typeof i === 'string' ? i : i.t) }; });
    const before = await snap();
    // 남은 카드 처리: 먼저 시나리오 지정(cfg.choose: id → 값) · 나머지는 첫 단추
    for (let g = 0; g < 80; g++) {
        const next = await pg.evaluate(sel => { const c = document.querySelector(sel); if (!c) return null; const bs = [...c.querySelectorAll('[data-fo-act]')].map(b => b.getAttribute('data-fo-act')); return { id: c.getAttribute('data-id'), kind: c.getAttribute('data-fo-card'), bs }; }, SEL.pending);
        if (!next) break;
        const want = cfg.choose && cfg.choose[next.id];
        if (cfg.fillMemo && cfg.fillMemo[next.id] != null) await pg.locator(`#fo-cards [data-id="${next.id}"] [data-f="memo"]`).fill(cfg.fillMemo[next.id]);
        const act = want || (next.bs.includes('send') ? 'send' : next.bs[0]);
        if (!act) {   // 거래처 고르기 등 = 첫 라디오·첫 단추
            const done = await pg.evaluate(id => { const c = document.querySelector(`#fo-cards [data-id="${id}"]`); const b = c && c.querySelector('button:not([data-undo])'); if (b) { b.click(); return true; } return false; }, next.id);
            if (!done) throw new Error('누를 단추 없는 카드 ' + next.id); await pg.waitForTimeout(120); continue;
        }
        await pg.locator(`#fo-cards [data-id="${next.id}"] [data-fo-act="${act}"]`).first().click(); await pg.waitForTimeout(100);
    }
    const blockedBefore = cfg.checkBlock ? await cfg.checkBlock(pg) : null;
    await pg.click(SEL.make); await idle(pg);
    await pg.waitForFunction(sel => document.querySelectorAll(sel).length > 0, SEL.save, { timeout: 60000 });
    const names = await pg.evaluate(sel => [...document.querySelectorAll(sel)].map(b => b.getAttribute('data-fo-save')), SEL.save);
    const files = {};
    for (const n of names) { const [d] = await Promise.all([pg.waitForEvent('download', { timeout: 30000 }), pg.locator(`[data-fo-save="${n}"]`).click()]); const f = path.join(TMP, 'v955-' + Date.now() + '.xlsx'); await d.saveAs(f); const wb = XLSX.readFile(f); files[n] = {}; wb.SheetNames.forEach(sn => { files[n][sn] = XLSX.utils.sheet_to_json(wb.Sheets[sn], { header: 1, defval: '' }); }); }
    const after = await snap(), marks = await pg.evaluate(() => { const s = window.AkmFinalOrder.state; return s.out ? Object.keys(s.out).slice(0, 8) : []; });
    await ctx.close();
    return { before, after, files, used, errs, marks, blockedBefore, marksSent };
}
const rowJ = (r, name) => { for (const fn of Object.keys(r.files)) { const s = r.files[fn].Sheet1 || []; const row = s.find(x => String(x[3]) === name); if (row) return String(row[9]); } return null; };
const allRows = r => JSON.stringify(Object.keys(r.files).sort().map(fn => [fn.replace(/\d{4,}/g, ''), r.files[fn]]));

(async () => {
    process.env.LUCKY_TABLE = 'lucky_events_v955';
    const srv = spawn(process.execPath, ['-r', './scripts/ro-preload-711.js', 'server.js'], { cwd: ROOT, env: { ...process.env, JWT_SECRET: 'verifytest', PORT: String(PORT), LUCKY_TABLE: 'lucky_events_v955' } });
    srv.stdout.on('data', () => {}); let tail = ''; srv.stderr.on('data', d => { tail = (tail + d).slice(-400); });
    let br, code = 1;
    try {
        await waitUp();
        const cat = await apiJ('/api/invoice/catalog'), mp = await apiJ('/api/agent-office/invoice/memo-parse', 'POST', { memos: [] });
        const ship = mp.suggested, later = (mp.shipDays || []).find(d => d > ship);
        const fx = FX.build({ byPartner: cat.byPartner || {}, ship, later, realToday: mp.realToday, noShip: mp.noShip || [] });
        const by = n => fx.naver.find(o => o['수취인명'] === n);
        const { chromium } = require('playwright'); br = await chromium.launch();

        console.log('\nⅠ 값 없는 줄 = 전과 바이트 같음(HEAD final-order.js 대조)');
        const r0 = await run(br, fx, { head: true }), r1 = await run(br, fx, {});
        ok(r0.errs.length === 0 && r1.errs.length === 0, '오류 0', [r0.errs, r1.errs]);
        ok(JSON.stringify(r0.before.cards) === JSON.stringify(r1.before.cards), `카드 ${r1.before.cards.length}장 전과 같음`);
        ok(JSON.stringify(r0.before.info) === JSON.stringify(r1.before.info), `참고 ${r1.before.info.length}줄 전과 같음`);
        ok(allRows(r0) === allRows(r1), `파일 ${Object.keys(r1.files).length}개 전 시트·전 칸 같음`);

        console.log('\nⅡ 주문번호 키 · 손님 메모 대신 · 제외·카드 사람 값 우선 · 주문 없음');
        const plain = by('받는01') || by('받는1') || fx.naver.find(o => !o['배송메세지']), withMemo = by('받는05') || fx.naver.find(o => /문앞/.test(o['배송메세지']));
        const excl = fx.naver.find(o => o['수취인명'].endsWith('18')), ordC = fx.naver.find(o => o['수취인명'].endsWith('19')), ordC2 = fx.naver.find(o => o['수취인명'].endsWith('13'));
        const T1 = '1층 문 열립니다. 2층에 꼭 올려주세요', T2 = 'S사이즈로 10일 입력삭제 보내는이 홍길동 낱말이 든 메모', T3 = '제외 주문 메모', T4 = '카드 쪽 메모';
        const R2 = await run(br, fx, { forShip: { ship_memos: [sm(901, plain._pid, T1), sm(902, withMemo._pid, T2), sm(903, excl._pid, T3), sm(904, ordC._pid, T4), sm(905, '2099999999999', '없는 주문')], ids: [901, 902, 903, 904, 905] },
            fillMemo: Object.fromEntries([[`ord:__`, null]]), afterJudge: async pg => {
                const id = await pg.evaluate(k => { const s = window.AkmFinalOrder.state; const c = s.cards.find(x => x.type === 'order' && JSON.stringify(x).includes(k)); return c ? c.id : null; }, ordC['수취인명']);
                if (id) await pg.locator(`#fo-cards [data-id="${id}"] [data-f="memo"]`).fill('사람이 카드에 쓴 글');
            } });
        ok(R2.errs.length === 0, '오류 0', R2.errs);
        ok(rowJ(R2, plain['수취인명']) === T1, `빈 메모 주문 → J칸 「${T1}」`, rowJ(R2, plain['수취인명']));
        ok(rowJ(R2, withMemo['수취인명']) === T2, '손님 메모 있는 주문도 지정 글로 · 글 안 낱말을 규칙으로 안 읽음', rowJ(R2, withMemo['수취인명']));
        ok(R2.after.info.some(t => t.includes('손님 메모') && t.includes(withMemo['배송메세지'])), '참고에 「손님 메모 … 대신」 보임');
        ok(R2.after.info.some(t => t.includes('오늘 안 나감') && t.includes(T3)), '제외 주문 = 참고에 「오늘 안 나감」 · 파일엔 안 나감', R2.after.info.filter(t => t.includes('배송메모')));
        ok(rowJ(R2, excl['수취인명']) === null, '제외 주문 행 없음');
        ok(rowJ(R2, ordC['수취인명']) === '사람이 카드에 쓴 글', '카드에서 사람이 고친 글 우선', rowJ(R2, ordC['수취인명']));
        ok(R2.before.cards.some(c => c.lines.some(l => l[0] === '메모함 배송메모')), '겹친 카드에 「메모함 배송메모」 줄로 보임');
        ok(R2.after.info.some(t => t.includes('주문 없음') && t.includes('2099999999999')), '주문 없는 줄 = 참고에 「주문 없음」');
        { const base = JSON.parse(allRows(r1)), now = JSON.parse(allRows(R2)); let diff = 0; const others = []; base.forEach((b, i) => { const S0 = (b[1].Sheet1 || []), S1 = ((now[i] || [])[1] || {}).Sheet1 || []; S0.forEach((row, j) => { const nm = String(row[3]); if ([plain, withMemo, ordC].some(o => o['수취인명'] === nm)) { row.forEach((v, c) => { if (c !== 9 && String(v) !== String((S1[j] || [])[c])) others.push([nm, c]); }); return; } if (JSON.stringify(row) !== JSON.stringify(S1[j])) diff++; }); });
          ok(diff === 0 && others.length === 0, '다른 줄·수량·품목·받는 분·주소 칸 변화 0', { diff, others: others.slice(0, 5) }); }
        const posted = R2.used.filter(u => !u.undo).flatMap(u => u.ids || []);
        ok([901, 902].every(i => posted.includes(i)), '「오늘 씀」 표시에 배송메모 줄 id 포함', R2.used);
        const fsheet = Object.values(R2.files)[0]; ok(!!fsheet, '파일 있음');

        console.log('\nⅢ 전화번호 키 2건↑ = 묻기 · 같은 주문에 글 둘 = 고르기');
        const a = fx.naver.find(o => o['구매자연락처'] && fx.naver.filter(x => x['구매자연락처'] === o['구매자연락처']).length >= 2 && !/.+/.test(o['배송메세지']));
        const tel = a && a['구매자연락처'], twins = a ? fx.naver.filter(x => x['구매자연락처'] === tel) : [];
        if (ok(!!a, '가짜 자료에 같은 번호 2건↑ 있음')) {
            const idd = 'shipm:911', R3a = await run(br, fx, { forShip: { ship_memos: [sm(911, tel, '둘 다 이 글')], ids: [911] }, choose: { [idd]: 'skip' } });
            ok(R3a.before.cards.some(c => c.id === idd), '묻는 카드 뜸'); ok(!R3a.used.filter(u => !u.undo).flatMap(u => u.ids || []).includes(911), '[안 넣음] = 오늘 씀 안 찍음', R3a.used);
            ok(twins.every(t => rowJ(R3a, t['수취인명']) !== '둘 다 이 글'), '[안 넣음] = 안 들어감');
            const R3b = await run(br, fx, { forShip: { ship_memos: [sm(911, tel, '둘 다 이 글')], ids: [911] }, choose: { [idd]: 'all' } });
            const going = twins.map(t => rowJ(R3b, t['수취인명'])).filter(v => v != null);
            ok(going.length >= 1 && going.every(v => v === '둘 다 이 글'), '[모두] = 나가는 주문 전부', going);
        }
        const R3c = await run(br, fx, { forShip: { ship_memos: [sm(921, plain._pid, '첫 글'), sm(922, plain._pid, '둘째 글')], ids: [921, 922] }, choose: await (async () => ({}))() , afterJudge: null });
        const dupC = R3c.before.cards.find(c => /^shipd:/.test(c.id));
        ok(!!dupC && dupC.choices.length === 3, '같은 주문 글 둘 = 고르기 카드', R3c.before.cards.map(c => c.id).filter(x => /^ship/.test(x)));
        ok(rowJ(R3c, plain['수취인명']) === '첫 글', '첫 단추(1번 글) 고르면 그 글');

        console.log('\nⅢ-b 카드와 겹침: 안 고침 = 배송메모 · 고침 = 카드 글 · AI 닫힘 = 배송메모 · 참고 줄 = 파일 J칸');
        { const SM = '대표가 정한 메모 A', fx2 = JSON.parse(JSON.stringify(fx)), o13 = fx2.naver.find(o => o['수취인명'].endsWith('13')), o21 = fx2.naver.find(o => o['수취인명'].endsWith('21'));
          o13['배송메세지'] = '보내는이 홍길동으로 해주세요 1층 문앞';
          const base = { forShip: { ship_memos: [sm(941, o13._pid, SM), sm(942, o21._pid, SM)], ids: [941, 942] } }, mine = c => /^(memo|samb):/.test(String(c.id));
          const cardFor = (r, o) => r.before.cards.find(c => mine(c) && JSON.stringify(c).includes(o['수취인명'])), infoOf = (r, o) => r.after.info.find(x => x.includes('메모 줄') && x.includes(o._pid));
          const useAll = async pg => { for (let g = 0; g < 8; g++) { const b = pg.locator('#fo-cards [data-fo-card]:not([data-fo-done])[data-id^="memo:"] [data-fo-act="use"], #fo-cards [data-fo-card]:not([data-fo-done])[data-id^="samb:"] [data-fo-act="use"]').first(); if (!(await b.count())) break; await b.click(); await pg.waitForTimeout(120); } };
          const A = await run(br, fx2, Object.assign({}, base, { afterJudge: async pg => { await useAll(pg); } }));
          const c13 = cardFor(A, o13), c21 = cardFor(A, o21);
          ok(!!c13 && !!c21, 'memo-edit·보내는이 카드가 뜸', A.before.cards.map(c => c.id).slice(0, 12));
          ok(rowJ(A, o13['수취인명']) === SM, 'memo-edit 안 고치고 [이대로 넣기] = 배송메모', rowJ(A, o13['수취인명']));
          ok(rowJ(A, o21['수취인명']) === SM, 'sender-order 안 고치고 [이대로 넣기] = 배송메모', rowJ(A, o21['수취인명']));
          ok(infoOf(A, o13) && infoOf(A, o13).includes('배송메시지 지정') && infoOf(A, o13).includes(SM), '참고 줄 = 파일 값', infoOf(A, o13));
          ok(A.used.filter(u => !u.undo).flatMap(u => u.ids || []).includes(941), '들어간 줄 = 오늘 씀', A.used);
          const E = '사람이 카드에서 고친 글';
          const B = await run(br, fx2, Object.assign({}, base, { afterJudge: async pg => { for (const pre of ['memo:', 'samb:']) { const f = pg.locator('#fo-cards [data-id^="' + pre + '"] [data-f="memo"]').first(); if (await f.count()) await f.fill(E); } await useAll(pg); } }));
          ok(rowJ(B, o13['수취인명']) === E, 'memo-edit 고침 = 카드 글', rowJ(B, o13['수취인명']));
          ok(rowJ(B, o21['수취인명']) === E, 'sender-order 고침 = 카드 글', rowJ(B, o21['수취인명']));
          ok(infoOf(B, o13) && infoOf(B, o13).includes('카드에서 고친 글') && infoOf(B, o13).includes(E), '참고 줄 = 카드 글이 나간다고', infoOf(B, o13));
          ok(!B.used.filter(u => !u.undo).flatMap(u => u.ids || []).includes(941), '카드 글이 이긴 줄 = 오늘 씀 안 찍음', B.used);
          const C = await run(br, fx2, Object.assign({}, base, { afterJudge: async pg => { await pg.evaluate(() => { const s = window.AkmFinalOrder.state; s.cards.filter(c => /^memo:/.test(c.id)).forEach(c => { s.ai.tag.set(c.id, 'AI'); s.dec.set(c.id, { use: true, memo: 'AI가 닫은 글' }); const el = document.querySelector('#fo-cards [data-id="' + c.id + '"]'); if (el) el.setAttribute('data-fo-done', '1'); }); }); } }));
          ok(rowJ(C, o13['수취인명']) === SM, 'AI 자동 닫힘 = 배송메모', rowJ(C, o13['수취인명']));
          const D = await run(br, fx2, Object.assign({}, base, { forShip: { ship_memos: [sm(951, o13._pid, o13['배송메세지'])], ids: [951] }, memo: fx2.ship ? '' : '' , afterJudge: async pg => { await useAll(pg); } }));
          ok(rowJ(D, o13['수취인명']) === o13['배송메세지'], '배송메모 = 손님 메모 글자 같음 = 그 글', rowJ(D, o13['수취인명']));
          const shipMd = (+ship.slice(5, 7)) + '/' + (+ship.slice(8, 10));
          const F = await run(br, fx, { forShip: { ship_memos: [sm(961, withMemo._pid, withMemo['배송메세지'])], ids: [961] }, memo: shipMd + ' ' + withMemo['구매자연락처'] + ' 발송' });
          ok(rowJ(F, withMemo['수취인명']) === withMemo['배송메세지'], '🔴 오늘 날짜 줄(clearMemo)로 비운 칸도 채움 · 글자 같아도', rowJ(F, withMemo['수취인명']));
        }
        ok(!R2.used.filter(u => !u.undo).flatMap(u => u.ids || []).some(i => [903, 905].includes(i)), '오늘 안 나감·주문 없음 = 오늘 씀 안 찍음', R2.used);

        console.log('\nⅢ-c #958 번호 키 + pno');
        { const smP = (id, tel, text, pno) => { const x = sm(id, tel, text); x.checked = Object.assign({}, x.checked, { pno, buyer: tel }); return x; };
          const pick = twins.length ? twins[0] : null;
          if (ok(!!pick, '같은 번호 2건 자료')) { const P1 = await run(br, fx, { forShip: { ship_memos: [smP(971, tel, '고른 주문만', pick._pid)], ids: [971] } }); ok(!P1.before.cards.some(c => /^shipm:/.test(c.id)), '묻는 카드 없음'); ok(rowJ(P1, pick['수취인명']) === '고른 주문만' && twins.slice(1).every(o => rowJ(P1, o['수취인명']) !== '고른 주문만'), '고른 주문에만 J칸', twins.map(o => rowJ(P1, o['수취인명'])));
            const P2 = await run(br, fx, { forShip: { ship_memos: [smP(972, tel, '취소된 주문 글', '2099888888888')], ids: [972] } }); ok(twins.every(o => rowJ(P2, o['수취인명']) !== '취소된 주문 글') && P2.after.info.some(x => x.includes('주문 없음') && x.includes('2099888888888')), '고른 주문 없음 = 안 옮김 · 주문 없음');
            ok(!P2.used.filter(u => !u.undo).flatMap(u => u.ids || []).includes(972), '오늘 씀 안 찍음', P2.used);
            const P3 = await run(br, fx, { forShip: { ship_memos: [smP(973, tel, '입력삭제와 공존', pick._pid)], ids: [973] }, memo: (+ship.slice(5, 7)) + '/' + (+ship.slice(8, 10)) + ' ' + tel + ' 입력o삭제x' }); ok(P3.errs.length === 0, '같은 번호 입력삭제 줄과 공존 = 오류 0', P3.errs); }
        }

        console.log('\nⅢ-d #959 표시 줄·참고 꼴·직접 고치기 칸');
        { const TM = '1층 문 열립니다. 2층에 꼭 올려주세요', base = { forShip: { ship_memos: [sm(981, plain._pid, TM), sm(982, excl._pid, '제외 글'), sm(983, '2099999999999', '없는 글')], ids: [981, 982, 983] } };
          const inspect = async pg => pg.evaluate(() => { const rows = [...document.querySelectorAll('#fo-sm-lines .fo-sm-row')].map(r => ({ pill: (r.querySelector('.m span') || {}).textContent || '', k: r.querySelector('.m').className, t: r.querySelector('.fo-sm-t').textContent })); const li = [...document.querySelectorAll('#fo-info li')].find(x => /배송메시지 지정/.test(x.textContent)); const f = document.querySelector('#fo-frame'), v2 = f && f.contentDocument && f.contentDocument.getElementById('ln-all'); return { rows, memo: document.getElementById('fo-memo').value, v2: v2 ? v2.value : null, bar: document.getElementById('fo-memo-bar').textContent, band: (document.querySelector('.fo-om-judge') || {}).textContent || '', li: li ? { ibadge: (li.querySelector('.fo-ibadge') || {}).textContent, src: !!li.querySelector('.fo-isrc'), hl: (li.querySelector('mark.fo-hl') || {}).textContent, em: (li.querySelector('b.fo-em') || {}).textContent, go: (li.querySelector('[data-info-go]') || {}).textContent } : null }; });
          let I1; const R = await run(br, fx, Object.assign({}, base, { afterJudge: async pg => { I1 = await inspect(pg); } }));
          const row0 = I1.rows.find(x => x.t.includes(plain._pid)), rowEx = I1.rows.find(x => x.t.includes(excl._pid)), rowNo = I1.rows.find(x => x.t.includes('2099999999999'));
          ok(row0 && row0.pill.includes('확인완료 1건') && /\bok\b/.test(row0.k), '① 줄 + 「✓ 확인완료 1건」 알약', I1.rows);
          ok(rowEx && rowEx.pill.includes('오늘 안 나감') && /warn/.test(rowEx.k), '① 오늘 안 나감 = ⚠', rowEx);
          ok(rowNo && rowNo.pill.includes('주문 없음') && /none/.test(rowNo.k), '① 고른 주문 없음 = 주문 없음', rowNo);
          ok(!I1.memo.includes(TM) && !String(I1.v2).includes(TM), '🔴 메모 칸·v2 칸에 안 들어감(표시 전용)', [I1.memo.slice(0, 80), String(I1.v2).slice(0, 80)]);
          ok(/확인완료\s*1/.test(I1.bar) && /주문 없음\s*1/.test(I1.bar), '① 위 칩 수에 포함', I1.bar);
          ok(/메모함 3줄/.test(I1.band) && /확인완료 1/.test(I1.band), '① 띠 「판정: 메모함 n줄 · 확인완료 n」', I1.band);
          ok(I1.li && I1.li.ibadge === '배송메시지' && I1.li.src && (I1.li.hl || '').includes(plain._pid) && I1.li.em === TM && I1.li.go === '고치기', '② 참고 줄 = 알약 + 메모 칩 + 형광 + [고치기]', I1.li);
          const ids = ['직접 고치기 칸'];
          let v0; const F0 = await run(br, fx, Object.assign({}, base, { afterJudge: async pg => { await pg.evaluate(k => { const li = [...document.querySelectorAll('#fo-info li')].find(x => x.textContent.includes(k) && /배송메시지 지정/.test(x.textContent)); li.querySelector('[data-info-go]').click(); }, plain._pid); await pg.waitForTimeout(300); const box = pg.locator('#fo-cards .fo-fix[open] [data-x="memo"]').first(); v0 = await box.inputValue(); await pg.locator('#fo-cards .fo-fix[open] [data-fix-apply]').first().click(); await pg.waitForTimeout(200); } }));
          ok(v0 === TM, '③ 직접 고치기 칸 = 지금 나갈 글(배송메모)', v0);
          ok(rowJ(F0, plain['수취인명']) === TM, '③ 그대로 [적용] = 값 안 바뀜·배송메모 유지', rowJ(F0, plain['수취인명']));
          const applyMemo = val => Object.assign({}, base, { afterJudge: async pg => { await pg.evaluate(k => { const li = [...document.querySelectorAll('#fo-info li')].find(x => x.textContent.includes(k) && /배송메시지 지정/.test(x.textContent)); li.querySelector('[data-info-go]').click(); }, plain._pid); await pg.waitForTimeout(300); await pg.locator('#fo-cards .fo-fix[open] [data-x="memo"]').first().fill(val); await pg.locator('#fo-cards .fo-fix[open] [data-fix-apply]').first().click(); await pg.waitForTimeout(200); } });
          const F1 = await run(br, fx, applyMemo('고친 배송 글'));
          ok(rowJ(F1, plain['수취인명']) === '고친 배송 글' && F1.after.info.some(x => x.includes('카드에서 고친 글') && x.includes('고친 배송 글')), '③ 고쳐 [적용] = 그 글 · 참고 줄 같음', [rowJ(F1, plain['수취인명']), F1.after.info.filter(x => x.includes(plain._pid))]);
          ok(!F1.used.filter(u => !u.undo).flatMap(u => u.ids || []).includes(981), '③ 고친 줄 = 오늘 씀 안 찍음(메모함 줄 그대로)', F1.used);
          const F2 = await run(br, fx, applyMemo(''));
          ok(rowJ(F2, plain['수취인명']) !== TM && String(rowJ(F2, plain['수취인명'])).length > 0, '③ 비워 [적용] = 기본 문구', rowJ(F2, plain['수취인명']));
          // 칸 없던 경로: 끝난 주문 확인 카드 · 입력삭제 안내
          let hasOrd = null, ownOpen = null; const F3 = await run(br, fx, Object.assign({}, { forShip: { ship_memos: [sm(984, ordC._pid, '주문 확인 카드 글')], ids: [984] } }, { afterJudge: async pg => { const c = pg.locator('#fo-cards [data-fo-card="order"]').filter({ hasText: ordC['수취인명'] }).first(); ownOpen = await c.locator('.fo-fix [data-x="memo"]').count(); await c.locator('[data-fo-act="send"]').first().click(); await pg.waitForTimeout(200); await pg.evaluate(k => { const li = [...document.querySelectorAll('#fo-info li')].find(x => x.textContent.includes(k) && /배송메시지 지정/.test(x.textContent)); li.querySelector('[data-info-go]').click(); }, ordC._pid); await pg.waitForTimeout(300); hasOrd = await pg.locator('#fo-cards .fo-fix[open] [data-x="memo"]').first().inputValue(); } }));
          ok(ownOpen === 0, '③ 열린 주문 확인 카드 = 칸 안 겹침(종전)', ownOpen);
          ok(hasOrd === '주문 확인 카드 글', '③ 끝난 주문 확인 카드 직접 고치기 = 칸 생김·배송메모 채움', hasOrd);
          let noteT = null, memoN = null; const shipMd2 = (+ship.slice(5, 7)) + '/' + (+ship.slice(8, 10)); await run(br, fx, { memo: shipMd2 + ' ' + plain['구매자연락처'] + ' 입력o삭제x', afterJudge: async pg => { await pg.evaluate(() => { const i = document.getElementById('fo-find-q'); }); await pg.evaluate(k => { const s = window.AkmFinalOrder.state; }, 0); await pg.fill('#fo-find-q', plain['수취인명']); await pg.waitForTimeout(300); await pg.locator('.fo-find [role="option"], .fo-find li, .fo-find button').first().click().catch(() => {}); await pg.waitForTimeout(300); const b = pg.locator('[data-fix-indnote]').first(); noteT = await b.count() ? await b.textContent() : null; memoN = await pg.locator('#fo-cards .fo-fix[open] [data-x="memo"]').count(); } });
          ok(noteT && noteT.includes('현금파일') , '③ 입력삭제 주문 = 안내 글', noteT);
          for (const [w, h, dark, lb] of [[390, 800, false, '390'], [900, 800, false, '900'], [1280, 900, true, '1280 야간'], [390, 800, true, '390 야간']]) {
            let M; await run(br, fx, Object.assign({}, base, { vp: { width: w, height: h }, afterJudge: async pg => { if (dark) await pg.evaluate(() => document.documentElement.setAttribute('data-ao-theme', 'dark')); M = await pg.evaluate(() => { const b = document.getElementById('fo-sm-lines'), o = document.getElementById('fo-panel'), r = b.getBoundingClientRect(), s = getComputedStyle(b.querySelector('.fo-sm-t')), bg = getComputedStyle(b).backgroundColor, row = b.querySelector('.fo-sm-row').getBoundingClientRect(), li = [...document.querySelectorAll('#fo-info li')].find(x => /배송메시지 지정/.test(x.textContent)), hl = li && li.querySelector('mark.fo-hl'); return { over: r.right - o.getBoundingClientRect().right, h: row.height, fg: s.color, bg, hl: hl ? getComputedStyle(hl).backgroundColor : null, ov: document.scrollingElement.scrollWidth - document.scrollingElement.clientWidth }; }); } }));
            const lum = c => { const v = c.match(/[\d.]+/g).slice(0, 3).map(Number).map(x => { x /= 255; return x <= .03928 ? x / 12.92 : Math.pow((x + .055) / 1.055, 2.4); }); return .2126 * v[0] + .7152 * v[1] + .0722 * v[2]; }, cr = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };
            ok(M.over <= 1 && M.ov <= 0 && (w > 960 || M.h >= 44) && cr(M.fg, M.bg) >= 4.5, lb + ': 넘침 0 · 44px · 글 대비 4.5↑', M);
          }
        }

        console.log('\nⅢ-e #959 재점검: 안 고친 칸이 파일 값을 안 되돌림');
        { const findOpen = async (pg, nm) => { await pg.fill('#fo-find-q', nm); await pg.waitForTimeout(250); await pg.locator('.fo-find-row').first().click(); await pg.waitForTimeout(300); };
          const fx3 = JSON.parse(JSON.stringify(fx)), tw = fx3.naver.filter(x => x['구매자연락처'] === tel).slice(0, 2);
          const M3 = '보내는이 홍길동으로 해주세요 1층 문앞'; tw.forEach(o => { o['배송메세지'] = M3; });
          const Y = '사람이 정한 글 Y';
          const R1 = await run(br, fx3, { afterJudge: async pg => { const c = pg.locator('#fo-cards [data-fo-card="memo-edit"]').filter({ hasText: '홍길동으로 해주세요' }).first(); const cid = await c.getAttribute('data-id'); await c.locator('details.fo-fix > summary').first().click(); await c.locator('details.fo-fixsub > summary').first().click(); await pg.waitForTimeout(100); await c.locator('[data-f="memo"]').first().fill(Y); await c.locator('[data-fo-act="use"]').first().click(); await pg.waitForTimeout(250); await findOpen(pg, tw[0]['수취인명']); const c2 = pg.locator('#fo-cards [data-id="' + cid + '"]'); const sub = c2.locator('details.fo-fixsub').first(); if (!(await sub.evaluate(d => d.open))) await sub.locator('summary').click(); await sub.locator('[data-x="tail"]').fill('2S사이즈로!'); await sub.locator('[data-fix-apply]').first().click(); await pg.waitForTimeout(250); } });
          ok(tw.every(o => rowJ(R1, o['수취인명']) === Y), '🔴 묶음 주문별 벌: 카드 글 뒤 꼬리만 [적용] = J칸 카드 글 그대로', tw.map(o => rowJ(R1, o['수취인명'])));
          const GT = '게이트 뒤 글', gid = 'shipm:991';
          let shown = null; const pTel = plain['구매자연락처']; const R2b = await run(br, fx, { forShip: { ship_memos: [sm(991, pTel, GT)], ids: [991] }, afterJudge: async pg => { await findOpen(pg, plain['수취인명']); await pg.locator('#fo-cards [data-id="' + gid + '"] [data-fo-act="all"]').first().click(); await pg.waitForTimeout(250); shown = await pg.locator('#fo-cards .fo-fix[open] [data-x="memo"]').first().inputValue(); await pg.locator('#fo-cards .fo-fix[open] [data-fix-apply]').first().click(); await pg.waitForTimeout(200); } });
          ok(R2b.before.cards.some(c => c.id === gid), '③ pno 없는 번호 줄 1건 = 카드로 묻기', R2b.before.cards.map(c => c.id).slice(0, 8));
          ok(shown === GT, '머리 패널: 게이트 뒤 다시 그리면 새 글 보임', shown);
          ok(rowJ(R2b, plain['수취인명']) === GT, '머리 패널: 안 고치고 [적용] = 배송메모 유지', rowJ(R2b, plain['수취인명']));
          const R2c = await run(br, fx, { forShip: { ship_memos: [sm(992, pTel, GT)], ids: [992] }, choose: { 'shipm:992': 'all' }, afterJudge: async pg => { await findOpen(pg, plain['수취인명']); await pg.locator('#fo-cards .fo-fix[open] [data-x="memo"]').first().fill('사람 글 유지'); await pg.locator('#fo-cards [data-id="shipm:992"] [data-fo-act="all"]').first().click(); await pg.waitForTimeout(250); const v = await pg.locator('#fo-cards .fo-fix[open] [data-x="memo"]').first().inputValue(); if (v !== '사람 글 유지') throw new Error('고친 글 사라짐 ' + v); await pg.locator('#fo-cards .fo-fix[open] [data-fix-apply]').first().click(); await pg.waitForTimeout(200); } });
          ok(rowJ(R2c, plain['수취인명']) === '사람 글 유지', '사람이 고친 글 = 다시 그려도 유지·[적용]으로 나감', rowJ(R2c, plain['수취인명']));
          const big = fx.naver.find(o => Number(o['수량']) >= 2 && !o['배송메세지']);
          if (ok(!!big, '2박스↑ 빈 메모 주문 자료')) { const BG = '2박스 주문 메모'; const R2d = await run(br, fx, { forShip: { ship_memos: [sm(993, big._pid, BG)], ids: [993] }, afterJudge: async pg => { await findOpen(pg, big['수취인명']); await pg.locator('#fo-cards .fo-fix[open] [data-fix-apply]').first().click(); await pg.waitForTimeout(200); } }); ok(rowJ(R2d, big['수취인명']) === BG, '2박스↑ 안 고치고 [적용] = 배송메모 유지', rowJ(R2d, big['수취인명'])); }
          let flash = null; await run(br, fx, { forShip: { ship_memos: [sm(994, plain._pid, '키보드 글')], ids: [994] }, afterJudge: async pg => { await pg.locator('#fo-sm-lines [data-smline="994"]').focus(); await pg.keyboard.press('Enter'); await pg.waitForTimeout(100); flash = await pg.locator('#fo-info li.fo-flash').count(); } });
          ok(flash >= 1, '④ 줄에서 Enter = 참고 줄로', flash);
        }

        console.log('\nⅢ-f #970 메모함 일반발송');
        { const twn = fx.naver.filter(o => o['구매자연락처'] === tel).slice(0, 2), [A0, B0] = twn, md0 = (+ship.slice(5, 7)) + '/' + (+ship.slice(8, 10)), LN = md0 + ' ' + tel + ' 입력o삭제x', dig = String(tel).replace(/\D/g, '');
          const cashR = ['가족 드림', tel, '제주특별자치도 제주시 연삼로 1066-31', '주소받는분', fx.cashAoa[1][4], String(B0['수량'] || 1), '010-8111-0001', '', '서울 가짜구 주소줄로 1', '', tel, '', ''];
          const base = extra => ({ forShip: Object.assign({ memo_text: LN, lines: [{ id: 995, line: LN, ship_date: ship, checked: null, state: 'today' }], cash_aoa: [fx.cashAoa[0], cashR], cash_ids: [996], ids: [995, 996] }, extra || {}) });
          const nm = orders => ({ normal_orders: [{ id: 995, key: tel, plat: '네이버', line: LN, buyer: dig, orders }] });
          const cashHas = r => Object.values(r.files).some(f => (f.Sheet1 || []).some(x => String(x[3]) === '주소받는분'));
          const R0 = await run(br, fx, Object.assign({}, base(), { memo: null }));
          ok(R0.before.cards.some(c => /^cbox:/.test(c.id)) && rowJ(R0, A0['수취인명']) === null && rowJ(R0, B0['수취인명']) === null, '값 없음 = 종전(박스 수 카드 · 입력삭제)', R0.before.cards.map(c => c.id).filter(x => /cbox/.test(x)));
          const R1 = await run(br, fx, base(nm([A0._pid])));
          ok(!R1.before.cards.some(c => /^cbox:/.test(c.id)), '일반발송 체크 = 박스 수 카드 없음', R1.before.cards.map(c => c.id));
          ok(rowJ(R1, A0['수취인명']) !== null && rowJ(R1, B0['수취인명']) === null && cashHas(R1), '양식 = 그 주문 스토어 주소 줄 · 다른 주문 입력삭제 · 현금 줄 그대로', [rowJ(R1, A0['수취인명']), rowJ(R1, B0['수취인명'])]);
          const row = Object.values(R1.files).map(f => (f.Sheet1 || []).find(x => String(x[3]) === A0['수취인명'])).find(Boolean); ok(row && String(row[8]).includes(String(A0['통합배송지']).slice(0, 8)), '그 줄 주소 = 스토어 주소', row && row[8]);
          const mk = R1.marksSent[R1.marksSent.length - 1] || {}; ok(mk.indiv && !mk.indiv.some(k => String(k).includes(A0._pid)) === true, 'final_order_marks IND 에서 빠짐', mk);
          ok(R1.after.info.some(x => x.startsWith('메모 줄로 일반발송') && x.includes(String(A0._pid).slice(-6))), '참고 줄 = 메모 줄로 일반발송', R1.after.info.filter(x => /일반발송/.test(x)));
          let LI; const R1b = await run(br, fx, Object.assign(base(nm([A0._pid])), { afterJudge: async pg => { LI = await pg.evaluate(() => { const li = [...document.querySelectorAll('#fo-info li')].find(x => /메모 줄로 일반발송/.test(x.textContent)); return li && { b: (li.querySelector('.fo-ibadge') || {}).textContent, s: !!li.querySelector('.fo-isrc'), h: !!li.querySelector('mark.fo-hl'), u: !!li.querySelector('[data-info-omnorm]') }; }); } }));
          ok(LI && LI.b === '일반발송' && LI.s && LI.h && LI.u, '참고 줄 꼴 = 알약 · 메모 칩 · 형광 · 되돌리기', LI);
          const R2 = await run(br, fx, Object.assign(base(nm([A0._pid])), { afterJudge: async pg => { await pg.locator('[data-info-omnorm]').first().click(); await pg.waitForTimeout(400); } }));
          ok(R2.after.cards.some(c => /^cbox:/.test(c.id)) && rowJ(R2, A0['수취인명']) === null, '사람 되돌림 = 입력삭제 · 박스 카드', R2.after.cards.map(c => c.id).filter(x => /cbox/.test(x)));
          const R3 = await run(br, fx, base(nm(['2099777777777'])));
          ok(R3.after.info.some(x => x.includes('주문 없음') && x.includes('2099777777777')) && rowJ(R3, A0['수취인명']) === null && rowJ(R3, B0['수취인명']) === null, '주문 취소 = 「주문 없음」 · 다른 주문으로 안 옮김', R3.after.info.filter(x => /2099777777777/.test(x)));
          // 점검 ① 손님 메모 뒤 날짜 + 일반발송 = 판정 1회·2회 같음(오늘 안 나감 · 파일에 없음)
          const ex = fx.naver.find(o => /\d+월\s*\d+일/.test(String(o['배송메세지'] || '')) && !fx.naver.some(x => x !== o && x['구매자연락처'] === o['구매자연락처'])), exT = ex['구매자연락처'], exL = md0 + ' ' + exT + ' 입력o삭제x';
          const exF = { forShip: { memo_text: exL, lines: [{ id: 995, line: exL, ship_date: ship, checked: null, state: 'today' }], cash_aoa: [], cash_ids: [], ids: [995], normal_orders: [{ id: 995, key: exT, plat: '네이버', line: exL, buyer: String(exT).replace(/\D/g, ''), orders: [ex._pid] }] } };
          const exState = pg => pg.evaluate(n => { const e = document.querySelector('#fo-frame').contentWindow.__ivt.S.merged.find(y => String(y.conv['수취인명']) === n); return { ex: !!e.excluded, ind: !!e.individual, off: !!e.indivOff, cards: window.AkmFinalOrder.state.cards.map(c => c.id).sort().join('|') }; }, ex['수취인명']);
          let e1, e2; const REx = await run(br, fx, Object.assign({}, exF, { afterJudge: async (pg, rj) => { e1 = await exState(pg); await rj(); e2 = await exState(pg); } }));
          ok(e1 && e1.ex && !e1.ind && e1.off, '① 판정 1회 = 오늘 안 나감(일반발송 · 메모 뒤 날짜)', e1);
          ok(e1 && e2 && e1.ex === e2.ex && e1.cards === e2.cards, '① 판정 2회와 상태·카드 같음', [e1, e2]);
          ok(rowJ(REx, ex['수취인명']) === null, '① 파일에 없음', rowJ(REx, ex['수취인명']));
          let e3, e4; await run(br, fx, Object.assign({}, exF, { afterJudge: async pg => { await pg.locator('[data-info-omnorm]').first().click(); await pg.waitForTimeout(300); e3 = await exState(pg); await pg.locator('[data-info-omnorm]').first().click(); await pg.waitForTimeout(300); e4 = await exState(pg); } }));
          ok(e3 && e3.ind && !e3.ex && e4 && !e4.ind && e4.ex, '① 입력삭제로 되돌리기 → 다시 일반발송 = 다시 오늘 안 나감', [e3, e4]);
          // 점검 ② 박스 카드 = 일반발송 주문을 입력삭제로 안 셈
          const cashBig = cashR.slice(); cashBig[5] = String((Number(B0['수량']) || 1) + 1);
          const R5b = await run(br, fx, { forShip: Object.assign(base(nm([A0._pid])).forShip, { cash_aoa: [fx.cashAoa[0], cashBig] }) });
          const cb = R5b.before.cards.find(c => /^cbox:/.test(c.id));
          ok(!!cb && cb.id.split(':')[2] === String(Number(B0['수량']) || 1) && !JSON.stringify(cb).includes(String(A0._pid).slice(-6)), '② 박스 카드 주문 수 = 남은 주문만 · 일반발송 주문 안 보임', cb && [cb.id, cb.lines]);
          // 점검 ③ 되돌림 뒤 [주문 다시 불러오기]
          let after3; const R6 = await run(br, fx, Object.assign(base(nm([A0._pid])), { afterJudge: async (pg, rj) => { await pg.locator('[data-info-omnorm]').first().click(); await pg.waitForTimeout(300); await pg.click('#fo-reload'); await idle(pg); await pg.waitForFunction(() => window.AkmFinalOrder.state.loaded, null, { timeout: 60000 }); await rj(); after3 = await pg.evaluate(() => window.AkmFinalOrder.state.info.map(i => typeof i === 'string' ? i : i.t).filter(t => /일반발송/.test(t))); } }));
          ok(after3 && after3.some(x => x.includes('사람이 되돌림')) && !after3.some(x => x.startsWith('메모 줄로 일반발송')) && rowJ(R6, A0['수취인명']) === null, '③ 되돌림 = 다시 불러와도 입력삭제 유지', after3);
        }

        console.log('\nⅢ-g #995 날짜 줄 주문의 손님 메모');
        await br.close(); br = await chromium.launch();   // 긴 실행 메모리(렌더러 crash 방지)
        { const shipM = (+ship.slice(5, 7)) + '/' + (+ship.slice(8, 10)), kor = d => (+d.slice(5, 7)) + '월 ' + (+d.slice(8, 10)) + '일';
          const fx4 = JSON.parse(JSON.stringify(fx)), solo = fx4.naver.filter(o => !String(o['배송메세지'] || '').trim() && Number(o['수량']) === 1 && o['구매자연락처'] && fx4.naver.filter(x => x['구매자연락처'] === o['구매자연락처']).length === 1);
          const MEMO = { only: kor(ship) + '에 보내 주세요', door: kor(ship) + '에 보내 주세요. 부재 시 문 앞', diff: kor(later) + ' 발송 부탁드려요', diffD: kor(later) + ' 발송, 문 앞에 놔주세요', vague: kor(ship) + '까지 도착 부탁드립니다', plain: '경비실에 맡겨 주세요', thanks: '감사합니다', snd: '보내는이 홍길동 010-3333-4444 으로 변경 부탁드립니다', ship: kor(ship) + ' 발송. 부재 시 문 앞', pw: '공동현관 비번 #1,234', pwD: kor(ship) + ' 발송, 공동현관 #1,234, 문 앞', sl: kor(ship) + '에 보내 주세요', sls: '보내는이 김가족으로 해주세요. 부재 시 문 앞' };
          const K = Object.keys(MEMO); if (ok(solo.length >= K.length, '가짜 자료 혼자 주문 ' + K.length + '건↑', solo.length)) {
          const O = {}; K.forEach((k, i) => { O[k] = solo[i]; solo[i]['배송메세지'] = MEMO[k]; });
          const gul = solo.slice(K.length).find(o => /귤/.test(o['옵션정보']) && !/선물/.test(o['옵션정보']) && !/사이즈/.test(o['옵션정보'])); O.size = gul; if (gul) gul['배송메세지'] = '2S로 보내주세요'; ok(!!gul, '사이즈 시험용 귤 주문 있음');
          const LINE = o => shipM + ' ' + o['구매자연락처'] + ' 발송', typed = K.concat('size').map(k => LINE(O[k])).concat([O.sl['구매자연락처'] + ' 보내는이 김가족', O.sls['구매자연락처'] + ' 보내는이 김가족']).join('\n'), nm = k => O[k]['수취인명'];
          const cardOf = (r, k) => r.before.cards.find(c => /^memo:/.test(String(c.id)) && JSON.stringify(c).includes(nm(k)));
          const smv = '배송메모 글 G', fs = { forShip: { ship_memos: [sm(9951, O.ship._pid, smv)], ids: [9951] } };
          const DEF = String(rowJ(r1, (fx.naver.find(o => !String(o['배송메세지'] || '').trim()) || {})['수취인명']) || '');
          const R = await run(br, fx4, Object.assign({ memo: typed }, fs));
          ok(R.errs.length === 0, '오류 0', R.errs);
          ['only', 'diff', 'thanks'].forEach(k => { ok(!cardOf(R, k), k + ' = 카드 없음', cardOf(R, k)); ok(rowJ(R, nm(k)) === DEF, k + ' = 기본 문구', rowJ(R, nm(k))); });
          const cd = cardOf(R, 'door'); ok(!!cd && cd.tag === '메모 재확인' && cd.type === 'memo-edit', '날짜 + 문 앞 = 메모 재확인 카드', cd);
          ok(rowJ(R, nm('door')) === '부재 시 문 앞', '안 고치고 [이대로 넣기] = 남길 글이 J칸', rowJ(R, nm('door')));
          ok(cd && cd.lines.some(l => l[0] === '메모 줄' && String(l[1]).startsWith(shipM + ' 발송 · ')) && cd.lines.some(l => l[0] === '손님 메모' && l[1] === MEMO.door), '카드 = 메모 칸 줄이면 「메모 줄」 · 손님 메모 표시', cd && cd.lines);
          ok(rowJ(R, nm('diffD')) === '문 앞에 놔주세요', '다른 날짜·쉼표 = 날짜 글 빠지고 남길 글만', rowJ(R, nm('diffD')));
          ok(!!cardOf(R, 'vague') && rowJ(R, nm('vague')) === DEF, '애매 = 카드 · 남길 글 빈칸 → 기본 문구', rowJ(R, nm('vague')));
          ok(!!cardOf(R, 'plain') && rowJ(R, nm('plain')) === MEMO.plain, '날짜 없는 글 = 카드 · 그 글', rowJ(R, nm('plain')));
          ok(rowJ(R, nm('ship')) === smv, '🔴 배송메모 있음 = 배송메모(#955 그대로)', rowJ(R, nm('ship')));
          { const cp = cardOf(R, 'pw'); ok(!!cp && rowJ(R, nm('pw')) === MEMO.pw, '① 뺄 글 없음 = 비번 쉼표 그대로', rowJ(R, nm('pw')));
            ok(rowJ(R, nm('pwD')) === '공동현관 #1,234, 문 앞', '① 날짜 마디만 빠지고 남는 글 문장부호 그대로', rowJ(R, nm('pwD')));
            ok(!cardOf(R, 'sl') && rowJ(R, nm('sl')) === DEF, '② 보내는이 줄 + 날짜 글뿐 = 카드 없음 · 기본 문구', [cardOf(R, 'sl'), rowJ(R, nm('sl'))]);
            ok(!!cardOf(R, 'sls') && rowJ(R, nm('sls')) === '부재 시 문 앞', '② 메모에 보내는이 글 있음 = 그 글 빠지고 남길 글', rowJ(R, nm('sls')));
            ok(!cardOf(R, 'size') && rowJ(R, nm('size')) === DEF, '③ 사이즈 말뿐 + 날짜 줄 = 카드 없음 · 기본 문구', [cardOf(R, 'size'), rowJ(R, nm('size'))]);
            const sr = Object.values(R.files).map(f => (f.Sheet1 || []).find(x => String(x[3]) === nm('size'))).find(Boolean); ok(sr && /사이즈로!/.test(String(sr[4])), '③ 옵션 꼬리 붙음', sr && sr[4]); }
          const hasCard = (r, k) => r.before.cards.filter(c => JSON.stringify(c).includes(nm(k))).map(c => String(c.id).split(':')[0]).sort().join('|');
          const Rh = await run(br, fx4, Object.assign({ head: true, memo: typed }, fs));
          ok(hasCard(R, 'snd') === hasCard(Rh, 'snd') && rowJ(R, nm('snd')) === rowJ(Rh, nm('snd')), '보내는이 있음 = 전과 같음', [hasCard(R, 'snd'), hasCard(Rh, 'snd'), rowJ(R, nm('snd')), rowJ(Rh, nm('snd'))]);
          ['only', 'diff', 'thanks', 'ship', 'sl', 'size'].forEach(k => ok(rowJ(Rh, nm(k)) === rowJ(R, nm(k)), k + ' = 전과 파일 값 같음', [rowJ(Rh, nm(k)), rowJ(R, nm(k))]));
          /* #1391: 「(대조) 전」 = 이 고침이 커밋되기 전 HEAD 로 결함을 재현하던 단언 — 커밋 뒤엔 HEAD 도 고친 판이라 늘 실패(낡음) → HEAD 가 아직 옛 판(문 앞 사라짐)일 때만 세고, 이미 고친 판이면 참고로만 찍음 · 지금 판 단언(위 「안 고치고 [이대로 넣기] = 남길 글이 J칸」)은 그대로 */
          if (rowJ(Rh, nm('door')) === DEF) ok(true, '(대조) 전에는 문 앞이 사라짐');
          else console.log(`    (참고) (대조) HEAD final-order.js 도 이미 고친 판 = 문 앞 「${rowJ(Rh, nm('door'))}」 · 재현 대상 아님`);
          const fxO = JSON.parse(JSON.stringify(fx4)); K.filter(k => !['only', 'diff', 'thanks'].includes(k)).forEach(k => { fxO.naver.find(o => o._pid === O[k]._pid)['배송메세지'] = ''; });
          const onlyL = ['only', 'diff', 'thanks'].map(k => LINE(O[k])).join('\n'), A0 = await run(br, fxO, { memo: onlyL }), A1 = await run(br, fxO, { head: true, memo: onlyL });
          ok(JSON.stringify(A0.before.cards) === JSON.stringify(A1.before.cards) && JSON.stringify(A0.after.info) === JSON.stringify(A1.after.info) && allRows(A0) === allRows(A1), '날짜 글뿐 = 카드·참고·파일 전 칸 바이트 같음');
          const fixN = async (pg, k, fn) => { const c = pg.locator('#fo-cards [data-fo-card="memo-edit"]').filter({ hasText: nm(k) }).first(); await fn(c); await pg.waitForTimeout(120); };
          const E1 = await run(br, fx4, { memo: typed, afterJudge: async pg => {
              await fixN(pg, 'door', async c => { await c.locator('[data-f="memo"]').fill('사람이 고친 글'); await c.locator('[data-fo-act="use"]').click(); });
              await fixN(pg, 'plain', async c => { await c.locator('[data-fo-act="keep"]').click(); });
              await fixN(pg, 'diffD', async c => { await c.locator('[data-f="memo"]').fill(''); await c.locator('[data-fo-act="use"]').click(); }); } });
          ok(rowJ(E1, nm('door')) === '사람이 고친 글', '사람이 고친 글 우선', rowJ(E1, nm('door')));
          ok(rowJ(E1, nm('plain')) === MEMO.plain, '[원문 그대로] = 손님 메모 전체', rowJ(E1, nm('plain')));
          ok(rowJ(E1, nm('diffD')) === DEF, '비우면 기본 문구', rowJ(E1, nm('diffD')));
          let shown = null; const E2 = await run(br, fx4, { memo: typed, afterJudge: async pg => { await fixN(pg, 'door', async c => { await c.locator('[data-fo-act="use"]').click(); }); await pg.fill('#fo-find-q', nm('door')); await pg.waitForTimeout(250); await pg.locator('.fo-find-row').first().click(); await pg.waitForTimeout(300); shown = await pg.locator('#fo-cards .fo-fix[open] [data-x="memo"]').first().inputValue(); await pg.locator('#fo-cards .fo-fix[open] [data-fix-apply]').first().click(); await pg.waitForTimeout(200); } });
          ok(shown === '부재 시 문 앞' && rowJ(E2, nm('door')) === '부재 시 문 앞', '끝난 카드 직접 고치기 칸 = 나갈 글 · 그대로 [적용] 유지', [shown, rowJ(E2, nm('door'))]);
          const lb = LINE(O.door), B1 = await run(br, fx4, { forShip: { memo_text: lb, lines: [{ id: 9952, line: lb, ship_date: ship, checked: null, state: 'today' }], ids: [9952] } }), cb = cardOf(B1, 'door');
          ok(cb && cb.lines.some(l => l[0] === '메모함 줄' && String(l[1]).includes(shipM + ' 발송')), '메모함에서 온 줄 = 「메모함 줄」', cb && cb.lines);
          const aiH = await run(br, fx4, { memo: typed, afterJudge: async pg => { const n = await pg.evaluate(ks => { const s = window.AkmFinalOrder.state; return s.cards.filter(c => /^memo:/.test(String(c.id)) && c.recheck).length; }); if (!n) throw new Error('recheck 카드 없음'); } });
          ok(aiH.errs.length === 0, 'recheck 표시(AI 가 닫지 않음)');
          const NM = await run(br, fx4, { memo: FX.usd(ship) + '\t' + O.door['구매자연락처'] + '\t메모무시\t네이버' }); ok(!cardOf(NM, 'door') && rowJ(NM, nm('door')) === DEF, '줄에 「메모무시」 직접 = 카드 없음 · 기본 문구', rowJ(NM, nm('door')));
          let ex; const X = await run(br, fx4, { memo: typed + '\n' + kor(later) + ' ' + O.door['구매자연락처'], afterJudge: async pg => { ex = 1; } }); ok(X.errs.length === 0, '같은 번호 날짜 줄 둘 = 오류 0', X.errs);
          } }

        console.log('\nⅣ 빼기 = 안 나감');
        const R4 = await run(br, fx, { forShip: { ship_memos: [sm(931, plain._pid, '뺄 글')], ids: [931] }, afterJudge: async (pg, rj) => { await pg.click('[data-om="take"]'); await pg.waitForTimeout(300); await rj(); } });
        ok(rowJ(R4, plain['수취인명']) !== '뺄 글', '[빼기] 뒤 양식에 안 들어감', rowJ(R4, plain['수취인명']));

        console.log('\nⅤ #956 보내는이 줄: 받는 분 번호 / 진짜 주문 없음');
        const rcv = plain['수취인연락처1'], noTel = '010-9000-9000';
        const memo956 = `${rcv} 보내는이 김가족\n${noTel} 보내는이 박없음`;
        const R5h = await run(br, fx, { head: true, memo: memo956 }), R5 = await run(br, fx, { memo: memo956 });
        const cR = R5.before.cards.find(c => String(c.id).startsWith('snohit:') && c.title.includes(rcv)), cN = R5.before.cards.find(c => String(c.id).startsWith('snohit:') && c.title.includes(noTel));
        const hR = R5h.before.cards.find(c => c.id === (cR || {}).id), hN = R5h.before.cards.find(c => c.id === (cN || {}).id);
        ok(!!cR && cR.lines[0][1] === '이 번호는 구매자가 아니라 받는 분 번호예요. 보내는이는 구매자 번호(또는 주문번호)로 찾아서 지금은 어느 주문에도 안 붙었어요.', '받는 분 번호 = 새 이유 글', cR);
        ok(!!cR && cR.lines.some(l => String(l[1]).includes(plain['옵션정보'].slice(0, 10)) || String(l[0]).startsWith('주문')) && cR.lines.some(l => String(l[0]).startsWith('구매자 번호') && /\d{3}-\d{3,4}-\d{4}/.test(l[1])), '주문 줄·구매자 번호 표시', cR && cR.lines);
        ok(!!cR && !!hR && cR.id === hR.id && JSON.stringify(cR.choices) === JSON.stringify(hR.choices), '카드 id·[확인함] 그대로');
        ok(JSON.stringify(R5.before.cards.map(c => c.id)) === JSON.stringify(R5h.before.cards.map(c => c.id)), '카드 건수·순서 그대로');
        ok(!!cN && JSON.stringify(cN) === JSON.stringify(hN), '진짜 주문 없음 = 전과 바이트 같음', [cN, hN]);
        ok(allRows(R5) === allRows(R5h), '파일 전 칸 같음(안내만)');
        code = fail ? 1 : 0;
    } catch (e) { fail++; console.log('  ❌ 멈춤:', e.message, e.stack ? e.stack.split('\n').slice(1, 3).join(' ') : ''); console.log('서버 끝글', tail); }
    finally { try { if (br) await br.close(); } catch (_) {} srv.kill(); }
    console.log(`\n결과 ${pass}/${pass + fail}`); process.exit(code);
})();
