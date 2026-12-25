// #1334-D2(대표 12/1 「모두 다 진행해」) 나스 VM — 카페24 관리자 「품목 추가」(옵션값 추가)만 하는 정해진 스크립트 · claude 0 · DB 0
//   부르는 곳 = scripts/vm/vm-watch.js doJob(payload {type:'vm_job', job:'c24_option_add'}) 만 · 만드는 곳 = scripts/desk/mall-option-add.js request
//   node scripts/vm/c24-option-add.js <plan.json>     → 마지막 줄 JSON {ok, state, stop?, pressed, ...}
//   누르는 것(순서 고정 · 11/27 #1307 c109·c105 에서 끝까지 간 순서) = 옵션 [옵션값 수정](a.eOptionModify) → 새 창 [+](button.lv1Plus) → [저장] → 본 화면 「선택한 옵션 품목추가」 → 새 줄만 추가금·진열 F·판매 F → [상품수정](#eProductModify) 1회
//     「설정한 옵션정보 초기화」·「모든 옵션 품목추가」·삭제·결제·회원 화면은 누르지도 열지도 않음(글자가 정확히 같은 단추 · 1개일 때만 누름)
//   멈춤 = 상품 이름·품목 코드·글자·추가금·진열/판매가 plan 과 다름 / 같은 글자 있음 / 새 칸이 빈칸 1개가 아님 / 단추 0·2개↑ / 대화상자가 하나라도 뜸(11/27 성공 2번 모두 0개 · 뜨면 [취소]로 닫고 글을 남기고 멈춤 · 「화면을 나갈까요」 beforeunload 만 확인으로 넘김) / 새로 뜬 판 / 3줄 초과 / 로그인 안 됨
//   로그인 화면 = 아이디 칸 클릭 → 최대 30초(1초마다 다시 봄 · 10초·20초에 아이디 칸 한 번씩 더 · #1447 · #1542) → 금고 칩(ASIDE-INLINE-MENU)이 실제로 있을 때만 1번(값은 읽지도 치지도 않음 · 찼는지만 봄) · 2단계·인증 화면이면 멈춤
//   🔴 #1334-D5 어사이드의 tabs 는 호출이 끝난 뒤에야 새 창을 싣는다(같은 호출 안에서 12초를 기다려도 0 · 12/1 c120 실측) → 누르기(stPopupOpen)와 창 찾기(stPopup)·창 닫기(stPopupAfter)를 서로 다른 호출로 · 창 = 주소 …/ProductPopupOptionModify
//   멈추면 그 자리 화면 정보(탭 주소·판·대화상자 수·보임)를 diag 에 남김
//   🔴 「저장 눌렀음」 표식 ~/.akkome/vm-out/<지시>/c24-pressed.json = 새 창 [저장] 직전(popup)·[상품수정] 직전(product)에 적음 → 다시 불리면 아무것도 누르지 않고 그 사실만 돌려줌(됐는지는 창구가 API 로 판정) · 재시도 0
'use strict';
const fs = require('fs'), os = require('os'), path = require('path');
const HOST = 'akkome.cafe24.com';
const URL_OF = cno => `https://${HOST}/disp/admin/shop1/product/ProductRegister?product_no=${cno}`;
const MAX_NEW = 3;
const ASIDE_EXE = process.env.ASIDE_EXE || path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'Aside', 'CLI', 'current', 'aside.exe');

// plan 꼴 검사(창구가 만든 것만) — { cno, name, vars:[{code,text,add,display,selling}], add:[{text,add}] }
function checkPlan(p) {
    const bad = [];
    if (!p || typeof p !== 'object') return ['plan 이 없어요'];
    if (!Number.isInteger(p.cno) || p.cno <= 0) bad.push('상품 번호');
    if (typeof p.name !== 'string' || !p.name.trim()) bad.push('상품 이름');
    if (!Array.isArray(p.vars) || !p.vars.length || p.vars.some(v => !v || !/^[A-Z0-9]{12}$/.test(v.code) || typeof v.text !== 'string' || !v.text || !Number.isInteger(v.add) || !/^[TF]$/.test(v.display) || !/^[TF]$/.test(v.selling))) bad.push('지금 품목');
    if (!Array.isArray(p.add) || !p.add.length || p.add.length > MAX_NEW) bad.push(`더할 옵션은 1~${MAX_NEW}개`);
    else if (p.add.some(a => !a || typeof a.text !== 'string' || !a.text.trim() || a.text !== a.text.trim() || a.text.length > 100 || !Number.isInteger(a.add) || a.add < 0 || a.add > 9999999)) bad.push('더할 옵션 꼴');
    else if (new Set(p.add.map(a => a.text)).size !== p.add.length || (Array.isArray(p.vars) && p.add.some(a => p.vars.some(v => v && v.text === a.text)))) bad.push('같은 글자 옵션');
    return bad;
}

// ───── 어사이드 repl 안에서 도는 단계(글자로 넘김 · env = {tabs, openTab, closeTab, G}) — 결과 { ok, stop?, … } · 손님 정보 없음
//   공용 도구(각 단계 앞에 같이 실림)
const LIB = `
const K = A.k || 1, wait = ms => new Promise(r => setTimeout(r, Math.max(5, ms * K)));
const S = G.__c24opt; if (!S) return { ok: false, stop: '앞 단계 상태가 사라졌어요(어사이드가 다시 켜짐)' };
const hook = p => { p.on('dialog', async d => { if (d.type() === 'beforeunload') { try { await d.accept(); } catch (e) {} return; } S.dl.push((d.type() + ': ' + d.message()).slice(0, 160)); try { await d.dismiss(); } catch (e) {} }); };
const dlg = () => S.dl.length ? '대화상자가 떴어요(취소로 닫음): ' + S.dl.join(' / ') : '';
const at = p => { try { return new URL(p.url()); } catch (e) { return { host: '', pathname: '' }; } };
const layers = p => p.evaluate(() => [...document.querySelectorAll('.mLayer, [role=dialog], [role=alertdialog]')].filter(e => { const b = e.getBoundingClientRect(); return b.width > 0 && b.height > 0; }).map(e => (e.innerText || '').replace(/\\s+/g, ' ').trim().slice(0, 120)));
const newLayer = async p => { const l = (await layers(p)).filter(x => !S.layers.includes(x)); return l.length ? '새 판이 떴어요: ' + l[0] : ''; };
const readMain = p => p.evaluate(() => {
  const vis = e => e.getBoundingClientRect().width > 0;
  const q = n => [...document.querySelectorAll(n)];
  const names = q('input[name="mp_option_value[]"]').map(h => h.value), codes = q('input[name="mp_prd_item_code[]"]').map(h => h.value);
  const rows = q('input.eOptionAddedPrice').filter(vis).map(p => { let tr = p; for (let i = 0; i < 12 && tr; i++) { tr = tr.parentElement; if (tr && tr.tagName === 'TR' && tr.parentElement && String(tr.parentElement.className).indexOf('center') >= 0) break; } return tr ? { p, tr } : null; });
  const bad = rows.some(x => !x);
  const g = (tr, c) => [...tr.querySelectorAll('select')].filter(s => String(s.className).indexOf(c) >= 0);
  const out = bad ? [] : rows.map(({ p, tr }) => { const d = g(tr, 'eBatchIsDisplay'), s = g(tr, 'eBatchIsSelling'), n = g(tr, 'eHasModifyProd'); return { cells: [d.length, s.length, n.length, tr.querySelectorAll('input.eOptionAddedPrice').length].join('/'), display: d.map(x => x.value).join(''), selling: s.map(x => x.value).join(''), sign: n.map(x => x.value).join(''), price: String(p.value || '').replace(/[,\\s]/g, '') }; });
  return { name: (q('input[name=product_name]')[0] || {}).value || '', names, codes, rows: out, bad, boxes: q('input[type=checkbox]').filter(e => (e.name || '').indexOf('option_row[') === 0).map(e => ({ v: e.value, on: e.checked })), modify: q('#eProductModify').filter(vis).length, opt: q('a.eOptionModify').filter(vis).length };
});
/* 화면 줄 → [{text, code, add, display, selling}] · 앞에 낀 본보기 줄(글자 칸만 하나 더 있음) 떼기 */
const rowsOf = m => {
  if (m.bad || !m.rows.length) return { err: '품목 줄을 못 읽었어요' };
  const off = m.names.length - m.rows.length;
  if (off < 0 || off > 1 || m.codes.length !== m.names.length) return { err: '품목 줄 수가 맞지 않아요(' + [m.names.length, m.codes.length, m.rows.length].join('/') + ')' };
  if (m.rows.some(r => r.cells !== '1/1/1/1' || !/^\\d*$/.test(r.price) || !/^[TF]$/.test(r.display) || !/^[TF]$/.test(r.selling) || !/^[+-]$/.test(r.sign))) return { err: '품목 줄 칸이 아는 꼴이 아니에요' };
  return { list: m.rows.map((r, i) => ({ text: m.names[i + off], code: m.codes[i + off], add: (r.sign === '-' ? -1 : 1) * Number(r.price || 0), display: r.display, selling: r.selling })) };
};
/* 옛 품목이 plan 과 글자까지 같은가 → '' | 다른 까닭 */
const sameOld = (list, vars) => {
  if (list.length !== vars.length) return '품목 수가 달라요(화면 ' + list.length + ' · plan ' + vars.length + ')';
  for (const v of vars) { const x = list.filter(r => r.code === v.code); if (x.length !== 1) return '품목 코드가 달라요: ' + v.code; const r = x[0]; if (r.text !== v.text) return '품목 글자가 달라요: ' + v.code; if (r.add !== v.add) return '추가금이 달라요: ' + v.code + ' ' + r.add + ' ≠ ' + v.add; if (r.display !== v.display || r.selling !== v.selling) return '진열·판매가 달라요: ' + v.code; }
  return '';
};
const center = (p, sel, txt) => p.evaluate(([s, t]) => { const a = [...document.querySelectorAll(s)].filter(e => { const b = e.getBoundingClientRect(); return b.width > 0 && b.height > 0 && (t == null || (e.innerText || e.value || '').trim() === t); }); if (a.length !== 1) return { n: a.length }; a[0].scrollIntoView({ block: 'center' }); const r = a[0].getBoundingClientRect(), x = Math.round(r.x + r.width / 2), y = Math.round(r.y + r.height / 2), top = document.elementFromPoint(x, y); return { n: 1, x, y, hit: !!top && (top === a[0] || a[0].contains(top) || top.contains(a[0])) }; }, [sel, txt]);
/* 좌표 누르기 = 1개일 때만 · 스크롤 뒤 다시 재고 · 가려져 있으면 안 누름 → '' | 까닭 */
const press = async (p, sel, txt, what) => { let b = await center(p, sel, txt); if (b.n !== 1) return what + ' 단추가 ' + b.n + '개예요'; await wait(600); b = await center(p, sel, txt); if (b.n !== 1) return what + ' 단추가 ' + b.n + '개예요'; if (!b.hit) return what + ' 단추가 다른 것에 가려져 있어요'; await p.mouse.click(b.x, b.y); return ''; };
S.diag = null;
const isPop = x => /\\/product\\/ProductPopupOptionModify$/.test(at(x).pathname), pops = () => env.tabs().filter(isPop);
const diag = async () => { const d = { tabs: env.tabs().slice(0, 12).map(x => at(x).host + at(x).pathname), dialogs: S.dl.length, front: S.front || '' }; try { if (S.main) { Object.assign(d, await S.main.evaluate(() => ({ vis: document.visibilityState, focus: document.hasFocus(), w: innerWidth }))); d.layers = (await layers(S.main)).slice(0, 4); } } catch (e) { d.err = String(e && e.message || e).slice(0, 60); } return d; };
S.d = diag;
const closeMine = async () => { if (!S.diag) S.diag = await diag(); for (const x of S.mine.splice(0)) { try { await env.closeTab(x); } catch (e) {} } };
const main = () => S.main;
`;
// #1447 금고 칩 기다림 = 아이디 칸을 누른 뒤 1초마다 다시 봄(12/7·12/14 실측 = 금고는 열려 있는데 칩이 3초보다 늦게 뜸)
//   #1542(대표 12/25 「칩 기다리는 시간 늘려줘」 · VM 지시 4898 이 10초에 멈췄는데 칩은 늦게 뜸) = 최대 10초 → 30초 · 10초·20초째에 칩이 아직 없을 때만 아이디 칸을 한 번씩 더 누름(칩이 떠 있으면 안 누름 = 누름이 칩을 닫지 않게)
//   돌려주는 값 = { full:true }(칸이 이미 참) | { left:true }(로그인 화면을 벗어남) | { chip:{x,y}, waited, reclicks }(칩 자리 · 처음 보인 뒤 0.5초 있다 다시 잰 값) | { waited, reclicks }(30초 동안 안 뜸)
//   어사이드 repl 안에서 도는 글자로 실림(codeOf) — 바깥 변수 0 · 값·길이는 안 읽음(filled 는 참/거짓만)
async function chipWait(t, box, wait, filled, onLogin) {
    const find = () => t.evaluate(b => { const ys = []; for (let y = b.b + 6; y <= b.b + 130; y += 6) { const e = document.elementFromPoint(b.l + 155, y); if (e && /^ASIDE-INLINE-MENU$/i.test(e.tagName)) ys.push(y); } return ys.length ? { x: b.l + 155, y: ys[Math.floor(ys.length / 2)] } : null; }, box);
    const MAX = 30, AGAIN = [10, 20];
    let reclicks = 0;
    for (let i = 1; i <= MAX; i++) {
        await wait(1000);
        if (!onLogin()) return { left: true };
        let full = false; try { full = await filled(); } catch (e) { full = false; }
        if (full) return { full: true };
        let chip = null; try { chip = await find(); } catch (e) { chip = null; }
        if (chip) { await wait(500); let again = null; try { again = await find(); } catch (e) { again = null; } return { chip: again || chip, waited: i, reclicks }; }
        if (AGAIN.includes(i)) { try { await t.mouse.click(box.x, box.y); reclicks++; } catch (e) { /* 다음 초에 다시 봄 */ } }
    }
    return { waited: MAX, reclicks };
}
// ① 열기 + (로그인) + 지금 화면 = plan 인가 — 누름 0(로그인 칩 제외)
async function stOpen(env, A, G) {
    const S0 = G.__c24opt = { dl: [], mine: [], layers: [], main: null, keep: false };
    /*LIB*/
    let t = await env.openTab(A.url);
    if (!t || typeof t.on !== 'function') return { ok: false, stop: '새 탭을 못 열었어요' };
    S0.mine.push(t); S0.main = t;
    hook(t);
    await wait(9000);
    let u = at(t), login = '';
    if (/eclogin\.cafe24\.com$/.test(u.host)) {
        const guard = () => t.evaluate(() => /2단계|인증번호|본인\s*확인|보안문자|자동입력|휴대폰|OTP/.test((document.body.innerText || '').slice(0, 3000)));
        if (await guard()) { S0.keep = true; return { ok: false, stop: '카페24 로그인에 인증 화면이 떴어요', login: 'need_human' }; }
        const box = await t.evaluate(() => { const v = [...document.querySelectorAll('input[name=loginId], #loginId, input[type=text]')].filter(e => e.getBoundingClientRect().width > 0)[0]; if (!v) return null; const r = v.getBoundingClientRect(); return { l: r.left, t: r.top, b: r.bottom, x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
        if (!box) { S0.keep = true; return { ok: false, stop: '카페24 로그인 칸을 못 찾았어요', login: 'need_human' }; }
        const filled = () => t.evaluate(() => { const v = e => e && e.value !== ''; const p = [...document.querySelectorAll('input[type=password]')].filter(e => e.getBoundingClientRect().width > 0)[0], i = [...document.querySelectorAll('input[name=loginId], #loginId, input[type=text]')].filter(e => e.getBoundingClientRect().width > 0)[0]; return !!(v(i) && v(p)); });   // 찼는지(참/거짓)만 · 값·길이는 안 읽음
        await t.mouse.click(box.x, box.y);
        const cw = await chipWait(t, box, wait, filled, () => /eclogin\.cafe24\.com$/.test(at(t).host));   /* #1447 고정 3초 → 최대 10초 → #1542 최대 30초(1초마다 다시 봄 · 10초·20초에 아이디 칸 한 번씩 더) */
        if (!cw.full && !cw.left) {
            const chip = cw.chip;
            if (!chip) { S0.keep = true; let where = ''; try { where = at(t).host + at(t).pathname; } catch (e) { where = ''; } return { ok: false, stop: '금고 칩이 안 떴어요(' + (cw.waited || 30) + '초 기다림 · 아이디 칸 다시 누름 ' + (cw.reclicks || 0) + '번 · 화면 ' + where + ')', login: 'no_chip', chip_wait: { waited: cw.waited || 30, reclicks: cw.reclicks || 0, at: where } }; }
            try { await t.mouse.click(chip.x, chip.y); } catch (e) { /* 화면이 넘어가며 끊길 수 있음 */ }
            await wait(6000);
        }
        if (/eclogin\.cafe24\.com$/.test(at(t).host)) {
            let f2 = false; try { f2 = await filled(); } catch (e) { f2 = false; }
            if (f2) { const b = await center(t, 'button, a, input[type=submit]', '로그인'); if (b.n === 1) { try { await t.mouse.click(b.x, b.y); } catch (e) { /* 넘어감 */ } await wait(9000); } }
        }
        u = at(t);
        if (u.host !== A.host) { S0.keep = true; return { ok: false, stop: '금고로 1번 로그인해 봤지만 안 됐어요', login: 'fail' }; }
        login = 'vault';
        try { await t.goto(A.url, { timeout: 40000 }); } catch (e) { /* 아래에서 주소로 판정 */ }
        await wait(8000);
    }
    u = at(t);
    if (u.host !== A.host || !/\/product\/ProductRegister$/.test(u.pathname) || u.searchParams.get('product_no') !== String(A.plan.cno)) { await closeMine(); return { ok: false, stop: '상품 수정 화면이 아니에요: ' + u.host + u.pathname, login }; }
    if (dlg()) { const s = dlg(); await closeMine(); return { ok: false, stop: s, login }; }
    if (pops().length) { await closeMine(); return { ok: false, stop: '옵션값 창이 이미 열려 있어요 — 내 것이 아닐 수 있어 닫지 않아요', login }; }
    S0.layers = await layers(t);
    let m = null, r = null;
    for (let i = 0; i < 4; i++) { m = await readMain(t); r = rowsOf(m); if (!r.err) break; await wait(3000); }
    const why = r.err || (m.name !== A.plan.name ? '상품 이름이 달라요' : '') || sameOld(r.list, A.plan.vars) || (A.plan.add.some(a => r.list.some(x => x.text === a.text) || m.boxes.some(b => b.v === a.text)) ? '같은 글자 옵션이 이미 있어요' : '') || (m.opt !== 1 ? '옵션값 수정 단추가 ' + m.opt + '개예요' : '') || (m.modify !== 1 ? '상품수정 단추가 ' + m.modify + '개예요' : '') || (!m.boxes.length ? '옵션값 목록을 못 읽었어요' : '');
    if (why) { await closeMine(); return { ok: false, stop: why, login }; }
    S0.boxes = m.boxes.map(b => b.v);
    return { ok: true, login, rows: r.list.length };
}
// ② [옵션값 수정] 누르기까지만 — 새 창은 이 호출이 끝나야 tabs 에 실림(위 #1334-D5)
async function stPopupOpen(env, A, G) {
    /*LIB*/
    const t = main();
    try { if (typeof t.bringToFront === 'function') { await t.bringToFront(); S.front = 'bring'; await wait(500); } else S.front = 'none'; } catch (e) { S.front = 'err'; }   /* 뒤쪽 탭이면 팝업이 막힌 전례 — 앞으로 가져오는 호출이 있을 때만 */
    if (pops().length) { await closeMine(); return { ok: false, stop: '옵션값 창이 이미 열려 있어요 — 내 것이 아닐 수 있어 닫지 않아요' }; }
    const see = await t.evaluate(() => ({ vis: document.visibilityState, focus: document.hasFocus() }));
    S.asked = true;   /* 여기부터 뜬 옵션값 창은 내 것(누르기 전 0개 확인) */
    const e1 = await press(t, 'a.eOptionModify', null, '옵션값 수정'); if (e1) { S.asked = false; await closeMine(); return { ok: false, stop: e1 }; }
    await wait(4000);
    const s1 = dlg(); if (s1) { await closeMine(); return { ok: false, stop: s1 }; }
    return { ok: true, front: S.front, ...see };
}
// ②-2 (다른 호출) 옵션값 창을 찾아 새 글자 채우기(창 [저장] 전까지) — 아직 0개면 again(부른 쪽이 2.5초 뒤 새 호출로 다시)
async function stPopup(env, A, G) {
    /*LIB*/
    const pop = pops(), s1 = dlg() || (pop.length > 1 ? '옵션값 창이 ' + pop.length + '개 떴어요' : '');
    if (s1) { await closeMine(); return { ok: false, stop: s1 }; }
    if (!pop.length) { S.diag = await diag(); return { ok: false, again: true, stop: '옵션값 창이 0개 떴어요', diag: S.diag }; }
    const p = S.pop = pop[0]; hook(p); await wait(2500);
    const vals = () => p.evaluate(() => [...document.querySelectorAll('input[type=text]')].filter(e => /^option_value\[\d+\]\[\d+\]$/.test(e.name || '')).map(e => ({ n: e.name, v: e.value })));
    const pno = await p.evaluate(() => (document.querySelector('input[name=product_no]') || {}).value || '');
    let v = await vals(), why = '';
    if (pno !== String(A.plan.cno)) why = '옵션값 창의 상품 번호가 달라요';
    else if (!v.length || v.some(x => x.n.indexOf('option_value[1][') !== 0)) why = '옵션 묶음이 하나가 아니에요';
    else if (JSON.stringify(v.map(x => x.v)) !== JSON.stringify(S.boxes)) why = '옵션값 창 목록이 본 화면과 달라요';
    for (const a of why ? [] : A.plan.add) {
        const c = await p.evaluate(() => { const ins = [...document.querySelectorAll('input[type=text]')].filter(e => /^option_value\[1\]\[\d+\]$/.test(e.name || '')); let row = ins[ins.length - 1]; for (let i = 0; i < 6 && row && !row.querySelector('button.lv1Plus'); i++) row = row.parentElement; const b = row ? [...row.querySelectorAll('button.lv1Plus')] : []; if (b.length !== 1) return '더하기 단추가 ' + b.length + '개예요'; b[0].click(); return ''; });
        if (c) { why = c; break; }
        await wait(900); const v2 = await vals();
        if (v2.length !== v.length + 1 || v2[v2.length - 1].v !== '' || JSON.stringify(v2.slice(0, -1)) !== JSON.stringify(v)) { why = '새 칸이 빈칸 1개가 아니에요'; break; }
        await p.locator('input[name="' + v2[v2.length - 1].n + '"]').fill(a.text); await wait(400); v = await vals();
        if (v[v.length - 1].v !== a.text) { why = '새 글자가 다르게 들어갔어요'; break; }
    }
    why = why || dlg();
    if (!why) { const b = await center(p, 'a.btnSubmit', '저장'); if (b.n !== 1) why = '옵션값 창 저장 단추가 ' + b.n + '개예요'; }
    if (why) { await closeMine(); return { ok: false, stop: why }; }
    return { ok: true, values: v.length };
}
// ③ 옵션값 창 [저장](🔴 표식 popup 을 적은 뒤에만 부름) — 창이 닫혔는지·본 화면은 다음 호출에서
async function stPopupSave(env, A, G) {
    /*LIB*/
    const p = S.pop;
    /* 이 창은 #1307 에서 끝까지 간 그대로 스크립트 click(a.btnSubmit 「저장」 · 보이는 것 1개일 때만) — 좌표 누름은 본 화면 단추에만 · 누르자마자 창이 닫히면 evaluate 가 끊길 수 있음 = 아래 본 화면 목록으로 판정 */
    let e1 = ''; try { e1 = await p.evaluate(() => { const b = [...document.querySelectorAll('a.btnSubmit')].filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && (e.innerText || '').trim() === '저장'; }); if (b.length !== 1) return '옵션값 창 저장 단추가 ' + b.length + '개예요'; b[0].click(); return ''; }); } catch (e) { e1 = ''; }
    if (e1) { await closeMine(); return { ok: false, stop: e1 }; }
    await wait(6000);
    const s1 = dlg(); if (s1) { await closeMine(); return { ok: false, stop: s1 }; }
    return { ok: true };
}
// ③-2 (다른 호출) 안 닫힌 옵션값 창 닫기 → 본 화면에 새 글자가 생겼나
async function stPopupAfter(env, A, G) {
    /*LIB*/
    const t = main(), popLeft = pops().length;   /* 0 = 저절로 닫힘 */
    for (const x of pops()) { try { await env.closeTab(x); } catch (e) { /* 이미 닫힘 */ } }
    S.asked = false; S.pop = null;
    const m = await readMain(t), want = S.boxes.concat(A.plan.add.map(a => a.text));
    const why = dlg() || (await newLayer(t)) || (JSON.stringify(m.boxes.map(b => b.v)) !== JSON.stringify(want) ? '본 화면 옵션값 목록이 기대와 달라요(' + m.boxes.length + '/' + want.length + ')' : '');
    if (why) { await closeMine(); return { ok: false, stop: why }; }
    return { ok: true, values: m.boxes.length, popLeft };
}
// ④ 새 글자만 골라 「선택한 옵션 품목추가」 → 새 줄만 추가금·진열 F·판매 F → 옛 줄 그대로인지(저장 전)
async function stItems(env, A, G) {
    /*LIB*/
    const t = main(), N = A.plan.add.map(a => a.text), fail = async s => { await closeMine(); return { ok: false, stop: s }; };
    await t.evaluate(N => { for (const e of [...document.querySelectorAll('input[type=checkbox]')].filter(e => (e.name || '').indexOf('option_row[') === 0)) { const want = N.indexOf(e.value) >= 0; if (e.checked !== want) e.click(); } }, N);
    await wait(800);
    let m = await readMain(t);
    if (JSON.stringify(m.boxes.filter(b => b.on).map(b => b.v)) !== JSON.stringify(N)) return fail('새 옵션만 골라지지 않았어요');
    const e1 = await press(t, 'a.btnCtrl', '선택한 옵션 품목추가', '선택한 옵션 품목추가'); if (e1) return fail(e1);
    await wait(4500);
    const s1 = dlg() || (await newLayer(t)); if (s1) return fail(s1);
    m = await readMain(t); let r = rowsOf(m);
    if (r.err) return fail(r.err);
    const n0 = A.plan.vars.length, tail = r.list.slice(n0);
    if (r.list.length !== n0 + N.length || JSON.stringify(tail.map(x => x.text)) !== JSON.stringify(N) || tail.some(x => x.code !== '' || x.add !== 0)) return fail('새 품목 줄이 기대와 달라요(' + r.list.length + '/' + (n0 + N.length) + ')');
    const o1 = sameOld(r.list.slice(0, n0), A.plan.vars); if (o1) return fail('품목추가 뒤 옛 줄이 달라졌어요 — ' + o1);
    const mark = await t.evaluate(([n0, n]) => { const vis = e => e.getBoundingClientRect().width > 0; const rows = [...document.querySelectorAll('input.eOptionAddedPrice')].filter(vis); if (rows.length !== n0 + n) return '줄 수 ' + rows.length; for (let k = 0; k < n; k++) { const p = rows[n0 + k]; let tr = p; for (let i = 0; i < 12 && tr; i++) { tr = tr.parentElement; if (tr && tr.tagName === 'TR' && tr.parentElement && String(tr.parentElement.className).indexOf('center') >= 0) break; } if (!tr) return '줄 못 찾음'; const g = c => [...tr.querySelectorAll('select')].filter(s => String(s.className).indexOf(c) >= 0); const d = g('eBatchIsDisplay'), s = g('eBatchIsSelling'); if (d.length !== 1 || s.length !== 1) return '칸 수'; for (const el of [d[0], s[0]]) { el.value = 'F'; el.dispatchEvent(new Event('change', { bubbles: true })); } p.setAttribute('data-akm-new', 'n' + k); } return ''; }, [n0, N.length]);
    if (mark) return fail('새 줄을 표시하지 못했어요: ' + mark);
    for (let k = 0; k < N.length; k++) { const loc = t.locator('input[data-akm-new="n' + k + '"]'); await loc.fill(String(A.plan.add[k].add)); await loc.blur(); await wait(400); }
    await wait(600);
    const why = await checkReady();
    async function checkReady() {
        const s = dlg() || (await newLayer(t)); if (s) return s;
        const m2 = await readMain(t), r2 = rowsOf(m2); if (r2.err) return r2.err;
        if (m2.name !== A.plan.name) return '상품 이름이 달라졌어요';
        const o = sameOld(r2.list.slice(0, n0), A.plan.vars); if (o) return '옛 줄이 달라졌어요 — ' + o;
        const nw = r2.list.slice(n0);
        if (nw.length !== N.length || nw.some((x, i) => x.text !== N[i] || x.add !== A.plan.add[i].add || x.display !== 'F' || x.selling !== 'F' || x.code !== '')) return '새 줄 값이 기대와 달라요';
        if (m2.modify !== 1) return '상품수정 단추가 ' + m2.modify + '개예요';
        return '';
    }
    if (why) return fail(why);
    return { ok: true, rows: n0 + N.length };
}
// ⑤ [상품수정] 1회(🔴 표식 product 를 적은 뒤에만 부름) — 누른 뒤에는 무엇이 와도 다시 안 누름
async function stSave(env, A, G) {
    /*LIB*/
    const t = main(), n0 = A.plan.vars.length, N = A.plan.add;
    const m = await readMain(t), r = rowsOf(m);
    const bad = r.err || dlg() || (m.name !== A.plan.name ? '상품 이름이 달라졌어요' : '') || sameOld(r.list.slice(0, n0), A.plan.vars) || (r.list.length !== n0 + N.length || r.list.slice(n0).some((x, i) => x.text !== N[i].text || x.add !== N[i].add || x.display !== 'F' || x.selling !== 'F') ? '저장 직전 새 줄이 달라졌어요' : '');
    if (bad) { await closeMine(); return { ok: false, stop: bad, pressed: false }; }
    const e1 = await press(t, '#eProductModify', null, '상품수정'); if (e1) { await closeMine(); return { ok: false, stop: e1, pressed: false }; }
    let u = null;
    for (let i = 0; i < 16; i++) { await wait(2500); u = at(t); if (/ProductBlank$/.test(u.pathname)) break; }   /* 끝 화면을 못 보면 40초까지 기다린 뒤에만 닫음(저장이 늦게 끝나는 중일 수 있음) */
    const d = dlg(), lay = d ? '' : await newLayer(t).catch(() => '');
    await closeMine();
    if (d || lay) return { ok: false, pressed: true, stop: d || lay, at: u ? u.pathname : '' };
    return { ok: /ProductBlank$/.test((u && u.pathname) || ''), pressed: true, at: u ? u.pathname : '', ...(/ProductBlank$/.test((u && u.pathname) || '') ? {} : { stop: '[상품수정]을 눌렀을 수 있어요 — 40초 안에 끝 화면이 안 보였어요' }) };
}
async function stClose(env, A, G) {   // 다른 호출이라 새 창이 tabs 에 보임 — 내가 누른 뒤 뜬 옵션값 창까지 닫음
    /*LIB*/
    const after = env.tabs().slice(0, 12).map(x => at(x).host + at(x).pathname);
    if (S.asked) for (const x of pops()) { try { await env.closeTab(x); } catch (e) { /* 이미 닫힘 */ } }
    if (!S.keep) await closeMine();
    return { ok: true, kept: !!S.keep, after };
}
const STAGES = { stOpen, stPopupOpen, stPopup, stPopupSave, stPopupAfter, stItems, stSave, stClose };
// 단계 함수 → repl 코드(글자) · env.tabs() = 그때의 탭 목록
function codeOf(fn, A) {
    const body = fn.toString().replace('/*LIB*/', () => LIB + (fn === stOpen ? '\nconst chipWait = ' + chipWait.toString() + ';\n' : ''));
    return `{ const __r = await (${body})({ tabs: () => [...tabs], openTab: u => openTab(u), closeTab: t => closeTab(t) }, ${JSON.stringify(A)}, globalThis);\nif (__r && __r.ok === false && !__r.diag && globalThis.__c24opt) { const g = globalThis.__c24opt; try { __r.diag = g.diag || (g.d ? await g.d() : null); } catch (e) { __r.diag = null; } }\nconsole.log(JSON.stringify(__r)); }`;
}

// ───── 순서(어사이드·표식은 갈아끼울 수 있음 · 검증이 그대로 부름)
async function runJob(plan, dep) {
    const bad = checkPlan(plan); if (bad.length) return { ok: false, state: 'stopped', pressed: null, stop: 'plan 이 올바르지 않아요: ' + bad.join(' · ') };
    const seen = dep.markRead();
    if (seen) return { ok: false, state: 'unknown', pressed: seen.stage, stop: '앞 시도가 이미 저장을 눌렀을 수 있어요(' + (seen.stage === 'product' ? '상품수정' : '옵션값 창') + ' · ' + seen.at + ') — 다시 누르지 않아요 · 됐는지는 창구가 API 로 확인' };
    const A = { plan, url: URL_OF(plan.cno), host: HOST, ...(dep.k ? { k: dep.k } : {}) }, log = [];
    let pressed = null;
    const step = async (name) => { const r = await dep.repl(name, codeOf(STAGES[name], A)); log.push(name + (r && r.ok ? '' : ' ✗ ' + String(r && r.stop).slice(0, 60))); return r || { ok: false, stop: '단계 결과가 없어요' }; };
    const nap = dep.sleep || (ms => new Promise(z => setTimeout(z, Math.max(5, ms * (dep.k || 1)))));
    const end = async (r, state) => { let c = null; try { c = await dep.repl('stClose', codeOf(stClose, A)); } catch (e) { /* 이미 끊김 */ } const diag = { ...(r.diag || {}), ...(c && c.after ? { after: c.after } : {}), ...(seeOpen ? { open: seeOpen } : {}) }; return { ok: false, state, pressed, stop: r.stop || '알 수 없는 멈춤', ...(r.login ? { login: r.login } : {}), log, diag }; };
    let seeOpen = null;
    const guard = async (name) => { try { return await step(name); } catch (e) { log.push(name + ' 끊김'); return { ok: false, cut: true, stop: '어사이드가 끊겼어요: ' + String(e && e.message || e).slice(0, 120) }; } };
    let r = await guard('stOpen'); if (!r.ok) return end(r, 'stopped');
    const login = r.login || '';
    r = await guard('stPopupOpen'); if (!r.ok) return end(r, 'stopped');
    seeOpen = { front: r.front, vis: r.vis, focus: r.focus };
    for (let i = 0; i < 3; i++) { if (i) await nap(2500); r = await guard('stPopup'); if (r.ok || !r.again) break; }   // 창 찾기 = 호출마다 tabs 가 새로 실림(세 번까지 · 누르기는 한 번뿐)
    if (!r.ok) return end(r, 'stopped');
    try { dep.markWrite('popup'); } catch (e) { return end({ stop: '표식을 못 적어 누르지 않았어요: ' + e.message }, 'stopped'); }
    pressed = 'popup';
    r = await guard('stPopupSave'); if (!r.ok) return end(r, 'popup_only');
    r = await guard('stPopupAfter'); if (!r.ok) return end(r, 'popup_only');
    const popLeft = r.popLeft;
    r = await guard('stItems'); if (!r.ok) return end(r, 'popup_only');
    try { dep.markWrite('product'); } catch (e) { return end({ stop: '표식을 못 적어 [상품수정]을 누르지 않았어요: ' + e.message }, 'popup_only'); }
    pressed = 'product';
    r = await guard('stSave');
    if (!r.ok && r.pressed === false) return end(r, 'popup_only');
    if (!r.ok) return end(r, 'unknown');
    return { ok: true, state: 'saved', pressed, login, at: r.at, log, screen: { ...seeOpen, popLeft } };
}
function markFile(dir) {
    const f = path.join(dir, 'c24-pressed.json');
    return { markRead: () => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return fs.existsSync(f) ? { stage: 'unknown', at: '?' } : null; } },
        markWrite: stage => { fs.mkdirSync(dir, { recursive: true }); const fd = fs.openSync(f, 'w'); try { fs.writeSync(fd, JSON.stringify({ stage, at: new Date().toISOString() })); fs.fsyncSync(fd); } finally { fs.closeSync(fd); } } };
}
module.exports = { runJob, checkPlan, codeOf, STAGES, markFile, URL_OF, HOST, MAX_NEW, chipWait };

if (require.main === module) (async () => {
    const f = process.argv[2];
    if (!f) { console.log(JSON.stringify({ ok: false, state: 'stopped', pressed: null, stop: '사용: c24-option-add.js <plan.json>' })); process.exit(1); }
    const plan = JSON.parse(fs.readFileSync(f, 'utf8')), { Aside } = require('../desk/keyword-rank.js');
    const aside = new Aside(ASIDE_EXE, s => console.error(String(s).slice(0, 300)));
    let out;
    try {
        const mk = markFile(path.dirname(path.resolve(f)));
        if (!mk.markRead()) await aside.start();   // 이미 눌렀으면 어사이드도 안 켬
        out = await runJob(plan, { ...mk, repl: (name, code) => aside.replJson('#1334 카페24 품목 추가 ' + name, code) });
    } catch (e) { const m = markFile(path.dirname(path.resolve(f))).markRead(); out = { ok: false, state: m ? 'unknown' : 'stopped', pressed: m ? m.stage : null, stop: '어사이드를 쓸 수 없어요: ' + String(e && e.message || e).slice(0, 160) }; }
    try { await aside.stop({ keepTabs: true }); } catch (e) { /* 무시 */ }
    console.log(JSON.stringify(out)); process.exit(out.ok ? 0 : 1);
})();
