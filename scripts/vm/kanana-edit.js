// #1335-C(대표 12/1 「자사몰 디자인 층 말고는 다 되도록」) 나스 VM — 카카오 「카나나 상담매니저」 답변 정보 한 항목 읽기·글 바꾸기·사용 켬/끔만 하는 정해진 스크립트 · claude 0 · DB 0(vmJob 의 결과 칸 하나만)
//   부르는 곳 = scripts/vm/vm-watch.js doJob(payload {type:'vm_job', job:'kanana'}) → vmJob · 만드는 곳 = scripts/desk/kanana.js
//   node scripts/vm/kanana-edit.js <plan.json>     → 마지막 줄 JSON {ok, state, stop?, pressed, …}
//   plan = {op:'list'} | {op:'read', title} | {op:'apply', title, before:{text,on}, after:{text,on}}   (글 또는 켬/끔 가운데 하나만 바뀜)
//   누르는 것 = 쪽 번호 → 그 줄 [수정] → (읽기는 [취소]) 글 칸 채우기 또는 ON/OFF 글자 1번 → [저장] 1번 → 화면을 새로 열어 다시 읽기(이 뒤 [수정]·[취소])
//     [추가하기]·[삭제]·[전송](미리보기)·사용 설정·채널 탭·메시지·채팅 화면은 누르지도 열지도 않음
//   멈춤 = 로그인 화면(아무것도 안 누름 = need_login) / 목록 수가 화면 「전체 n」 과 다름 / 제목이 같은 줄이 1개가 아님 / 우리 항목(docs/685 정본 제목)이 아님 / 수정 창 글·켬끔이 before 와 다름 / 600자 초과 / 저장 단추 0·2개↑ / 대화상자 / 마지막 켜진 항목 끄기
//   🔴 쪽 넘김·저장 뒤 목록 순서가 바뀜 → 순번이 아니라 제목(글 첫 줄)으로 찾음 · 카카오가 저장 때 목록 머리(질문 키워드)를 바꾸므로 머리 글로 찾지 않음
//   🔴 「저장됨」 알림 글은 금방 사라짐(11/27 끄기 때 4초 뒤 0) → 알림이 아니라 새로 열어 읽은 글로 판정
//   8분 상한·어사이드 끊김으로 죽으면 내가 연 탭이 남을 수 있음 → 다음 실행은 그 탭을 쓰지도 닫지도 않고 새 탭으로만 일함(남은 탭은 매일 어사이드 다시 열기 때 사라짐)
//   🔴 「눌렀음」 표식 ~/.akkome/vm-out/<지시>/kanana-pressed.json = [저장] 직전 · 다시 불리면 아무것도 누르지 않음 · 재시도 0
'use strict';
const fs = require('fs'), os = require('os'), path = require('path');
const HOST = 'business.kakao.com', URL_K = `https://${HOST}/space/392521/channel/_IbJLs/chats/ai_manager/knowledge`;
const MAX_LEN = 600, DOC = path.join(__dirname, '..', '..', 'docs', '685-kakao-kanana-answers-600.md');
const ASIDE_EXE = process.env.ASIDE_EXE || path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'Aside', 'CLI', 'current', 'aside.exe');

// 우리 항목 = docs/685 의 「=== n ===」 바로 아래 첫 줄(제목) — 카카오가 만든 예약·픽업·입금 틀 9개는 여기 없어서 거절됨
function parseDoc(t) {
    const L = String(t).replace(/\r/g, '').split('\n'), out = [];
    for (let i = 0; i < L.length; i++) { const m = /^=== (\d+) ===$/.exec(L[i]); if (!m) continue; const b = []; for (let k = i + 1; k < L.length && !/^=== /.test(L[k]); k++) b.push(L[k]); const text = b.join('\n').trim(); if (text) out.push({ no: Number(m[1]), title: text.split('\n')[0].trim(), text }); }
    return out;
}
const ours = () => parseDoc(fs.readFileSync(DOC, 'utf8'));
const badText = s => typeof s !== 'string' || !s || s !== s.trim() || /\r|\t|[\u0000-\u0008\u000b-\u001f]/.test(s) || s.length > MAX_LEN;
function checkPlan(p, titles) {
    const bad = [];
    if (!p || typeof p !== 'object') return ['plan 이 없어요'];
    if (!['list', 'read', 'apply'].includes(p.op)) return ['모르는 일: ' + String(p.op).slice(0, 20)];
    if (p.op === 'list') return bad;
    if (typeof p.title !== 'string' || !titles.includes(p.title)) bad.push('우리가 등록한 항목(docs/685)이 아니에요');
    if (p.op !== 'apply') return bad;
    const b = p.before, a = p.after;
    if (!b || typeof b.text !== 'string' || !b.text || typeof b.on !== 'boolean') bad.push('바꾸기 전 값');
    if (!a || typeof a.on !== 'boolean' || badText(a.text)) bad.push(`바꿀 글(앞뒤 빈칸 없이 1~${MAX_LEN}자)`);
    if (bad.length) return bad;
    if (b.text.split('\n')[0].trim() !== p.title || a.text.split('\n')[0] !== p.title) bad.push('첫 줄(제목)은 그대로여야 해요');
    const t = b.text !== a.text, o = b.on !== a.on;
    if (t === o) bad.push(t ? '글과 켬·끔을 한 번에 바꾸지 않아요(하나씩)' : '바뀌는 것이 없어요');
    return bad;
}

// ───── 어사이드 repl 안에서 도는 단계(글자로 넘김 · env = {tabs, openTab, closeTab})
const LIB = `
const K = A.k || 1, wait = ms => new Promise(r => setTimeout(r, Math.max(5, ms * K)));
const S = G.__kanana; if (!S) return { ok: false, stop: '앞 단계 상태가 사라졌어요(어사이드가 다시 켜짐)' };
const hook = p => { p.on('dialog', async d => { if (d.type() === 'beforeunload') { try { await d.accept(); } catch (e) {} return; } S.dl.push((d.type() + ': ' + d.message()).slice(0, 160)); try { await d.dismiss(); } catch (e) {} }); };
const dlg = () => S.dl.length ? '대화상자가 떴어요(취소로 닫음): ' + S.dl.join(' / ') : '';
const at = p => { try { return new URL(p.url()); } catch (e) { return { host: '', pathname: '' }; } };
const t = S.main;
const poll = async (f, ms, step) => { let v = null; for (let w = 0; ; w += step) { try { v = await f(); } catch (e) { v = null; } if (v || w >= ms) return v; await wait(step); } };
/* 목록 한 쪽 — 제목 = 줄 글의 둘째 줄(첫 줄 = 카카오가 붙이는 질문 키워드) · 상태 = [더보기] 뒤의 「사용/미사용」 */
const readRows = () => t.evaluate(() => { const vis = e => e.getBoundingClientRect().width > 0; const rows = [...document.querySelectorAll('tbody tr')].filter(r => vis(r) && [...r.querySelectorAll('button')].some(b => (b.innerText || '').trim() === '수정')); const m = /전체\\s*(\\d+)/.exec(document.body.innerText || ''); const cur = [...document.querySelectorAll('[class*=pag] *')].map(e => (e.innerText || '').replace(/\\s+/g, ' ').trim()).filter(s => /^현재페이지, ?\\d+$/.test(s)).map(s => Number(s.replace(/\\D/g, '')));
  return { total: m ? Number(m[1]) : null, page: cur.length ? cur[0] : null, rows: rows.map(r => { const L = (r.innerText || '').split('\\n').map(s => s.trim()).filter(Boolean); const i = L.lastIndexOf('더보기'), tail = i >= 0 ? L.slice(i + 1) : L; const st = tail.filter(s => s === '사용' || s === '미사용'); return { head: L[0] || '', title: L[1] || '', on: st.length === 1 ? st[0] === '사용' : null, stamp: (tail.find(s => /\\d+월 \\d+일/.test(s)) || '').slice(0, 40) }; }) }; });
const goPage = async n => { const before = JSON.stringify((await readRows()).rows);
  const c = await t.evaluate(n => { const els = [...document.querySelectorAll('[class*=pag] a, [class*=pag] button')].filter(e => e.getBoundingClientRect().width > 0 && (e.innerText || '').trim() === String(n)); if (els.length !== 1) return els.length; els[0].click(); return 1; }, n);
  if (c !== 1) return '쪽 번호 ' + n + ' 단추가 ' + c + '개예요';
  const ok = await poll(async () => { const r = await readRows(); return r.page === n && r.rows.length && JSON.stringify(r.rows) !== before; }, 12000, 1000);
  return ok ? '' : n + '쪽으로 안 넘어갔어요'; };
/* 목록 전부(1쪽부터) → { rows:[{…, page}], total } | { stop } */
const readAll = async () => { let r = await poll(async () => { const x = await readRows(); return x.rows.length && x.total ? x : null; }, 30000, 2000); if (!r) return { stop: '답변 정보 목록이 안 떴어요' };
  if (r.page != null && r.page !== 1) { const e = await goPage(1); if (e) return { stop: e }; r = await readRows(); }
  const all = r.rows.map(x => ({ ...x, page: 1 })), per = r.rows.length, pages = Math.ceil(r.total / Math.max(1, per)); if (pages > 8) return { stop: '목록이 너무 많아요(' + r.total + ')' };
  for (let n = 2; n <= pages; n++) { const e = await goPage(n); if (e) return { stop: e }; const x = await readRows(); if (x.total !== r.total) return { stop: '읽는 사이 목록 수가 바뀌었어요' }; all.push(...x.rows.map(y => ({ ...y, page: n }))); }
  S.page = pages;
  if (all.length !== r.total) return { stop: '읽은 줄 수가 화면의 「전체 ' + r.total + '」 과 달라요(' + all.length + ')' };
  if (all.some(x => x.on === null)) return { stop: '사용·미사용을 못 읽은 줄이 있어요' };
  return { rows: all, total: r.total }; };
/* 수정 창 — 글 칸(name=contents) · ON/OFF 글자와 그 체크 칸 · [저장][취소] */
const form = () => t.evaluate(() => { const vis = e => e.getBoundingClientRect().width > 0; const ta = [...document.querySelectorAll('textarea[name=contents]')].filter(vis); if (!ta.length) return null; const lab = [...document.querySelectorAll('label')].filter(l => vis(l) && ['ON', 'OFF'].includes((l.innerText || '').trim())); const cb = lab.length === 1 ? (lab[0].control || document.getElementById(lab[0].htmlFor) || lab[0].querySelector('input') || lab[0].previousElementSibling) : null; const bt = s => [...document.querySelectorAll('button')].filter(b => vis(b) && (b.innerText || '').trim() === s);
  return { n: ta.length, text: ta[0].value.replace(/\\r/g, ''), max: ta[0].maxLength, labs: lab.length, lab: lab.length === 1 ? lab[0].innerText.trim() : '', on: cb && cb.type === 'checkbox' ? cb.checked : null, save: bt('저장').length, saveOff: bt('저장').some(b => b.disabled), cancel: bt('취소').length }; });
const formBad = f => !f ? '수정 창이 안 떴어요' : f.n !== 1 ? '글 칸이 ' + f.n + '개예요' : f.max !== A.max ? '글 칸 글자 수 한도가 ' + f.max + ' 이에요' : (f.labs !== 1 || f.on === null || f.lab !== (f.on ? 'ON' : 'OFF')) ? '켬·끔 칸이 아는 꼴이 아니에요' : f.save !== 1 ? '저장 단추가 ' + f.save + '개예요' : f.cancel < 1 ? '취소 단추가 없어요' : '';
const cancel = async () => { const n = await t.evaluate(() => { const b = [...document.querySelectorAll('button')].filter(e => e.getBoundingClientRect().width > 0 && (e.innerText || '').trim() === '취소'); if (b.length) b[b.length - 1].click(); return b.length; }); if (!n) return false; return !!(await poll(async () => (await form()) ? null : true, 6000, 600)); };
/* 제목으로 찾아 그 줄 [수정] → 창 읽기 */
const openForm = async title => { S.opened = false; if (await form()) return { stop: '수정 창이 이미 열려 있어요(내가 연 것이 아니라 [취소]도 안 눌렀어요)' }; const L = await readAll(); if (L.stop) return L; const hit = L.rows.filter(x => x.title === title); if (hit.length !== 1) return { stop: '제목이 「' + title + '」 인 줄이 ' + hit.length + '개예요' };
  const now = await readRows(); if (now.page != null && now.page !== hit[0].page) { const e = await goPage(hit[0].page); if (e) return { stop: e }; }
  const c = await t.evaluate(title => { const rows = [...document.querySelectorAll('tbody tr')].filter(r => ((r.innerText || '').split('\\n').map(s => s.trim()).filter(Boolean)[1] || '') === title); if (rows.length !== 1) return '줄 ' + rows.length + '개'; const b = [...rows[0].querySelectorAll('button')].filter(e => (e.innerText || '').trim() === '수정'); if (b.length !== 1) return '수정 단추 ' + b.length + '개'; b[0].scrollIntoView({ block: 'center' }); b[0].click(); return ''; }, title);
  if (!c) S.opened = true;   /* 여기부터 뜬 수정 창은 내 것 */
  if (c) return { stop: '그 줄을 못 눌렀어요(' + c + ')' };
  const f = await poll(async () => { const x = await form(); return x && (x.text || x.n > 1) ? x : null; }, 12000, 1000), e = dlg() || formBad(f); if (e) return { stop: e };
  if (f.text.split('\\n')[0].trim() !== title) return { stop: '다른 항목 창이 열렸어요: ' + f.text.slice(0, 30) };
  return { f, row: hit[0], rows: L.rows, total: L.total }; };
const diag = async () => { const d = { url: at(t).host + at(t).pathname, tabs: env.tabs().length, dialogs: S.dl.length }; try { Object.assign(d, await t.evaluate(() => ({ vis: document.visibilityState, forms: document.querySelectorAll('textarea[name=contents]').length, layers: [...document.querySelectorAll('[role=dialog],[role=alertdialog],[role=alert]')].filter(e => e.getBoundingClientRect().width > 0).map(e => (e.innerText || '').replace(/\\s+/g, ' ').slice(0, 80)).slice(0, 3) }))); } catch (e) { d.err = String(e && e.message || e).slice(0, 60); } return d; };
const stopOut = async (stop, x) => { const d = await diag(); try { if (S.opened && await form()) await cancel(); } catch (e) {} return { ok: false, stop, diag: d, ...(x || {}) }; };
`;
async function stOpen(env, A, G) {
    const S0 = G.__kanana = { dl: [], mine: [], main: null };
    const old = env.tabs();   // 열기 전부터 있던 탭(사람·앞 실행 것) = 쓰지도 닫지도 않음
    let p = null; try { p = await env.openTab(A.url); } catch (e) { const nw = env.tabs().filter(x => !old.includes(x) && (() => { try { return x.url().indexOf(A.url) === 0; } catch (z) { return false; } })()); p = nw.length === 1 ? nw[0] : null; }   // 첫 열기 30초 시간 초과가 가끔 남 = 그 사이 새로 생긴 탭이 딱 1개일 때만 내 것
    if (!p || typeof p.on !== 'function') return { ok: false, stop: '새 탭을 못 열었어요' };
    S0.mine.push(p); S0.main = p;
    /*LIB*/
    hook(t); await wait(9000);
    const u = at(t);
    if (/(^|\.)accounts\.kakao\.com$/.test(u.host) || /login/i.test(u.pathname)) return { ok: false, stop: '카카오 로그인 화면이에요 — 아무것도 누르지 않았어요', need: 'login', diag: await diag() };
    if (u.host !== A.host || u.pathname !== new URL(A.url).pathname) return { ok: false, stop: '답변 정보 화면이 아니에요: ' + u.host + u.pathname, diag: await diag() };
    const human = await t.evaluate(() => /추가\s*인증|2단계\s*인증|인증번호|본인\s*확인/.test((document.body.innerText || '').slice(0, 1500)) && !document.querySelector('tbody tr'));
    if (human) return { ok: false, stop: '카카오 인증 화면이 떴어요 — 아무것도 누르지 않았어요', need: 'login', diag: await diag() };
    return dlg() ? stopOut(dlg()) : { ok: true };
}
async function stList(env, A, G) {
    /*LIB*/
    const L = await readAll(); if (L.stop) return stopOut(L.stop);
    return { ok: true, total: L.total, rows: L.rows };
}
async function stRead(env, A, G) {   // 열어 읽고 [취소]
    /*LIB*/
    const o = await openForm(A.plan.title); if (o.stop) return stopOut(o.stop);
    if (!(await cancel())) return stopOut('수정 창이 [취소]로 안 닫혔어요');
    return { ok: true, text: o.f.text, on: o.f.on, rowOn: o.row.on, stamp: o.row.stamp, total: o.total, onCount: o.rows.filter(x => x.on).length };
}
async function stFill(env, A, G) {   // 열어 before 와 글자까지 같은지 → 글 칸 채우기 또는 ON/OFF 1번(저장 전)
    /*LIB*/
    const P = A.plan, o = await openForm(P.title); if (o.stop) return stopOut(o.stop);
    if (o.f.text !== P.before.text) return stopOut('지금 글이 바꾸기 전 글과 달라요(그 사이 고쳐짐)');
    if (o.f.on !== P.before.on || o.row.on !== P.before.on) return stopOut('지금 켬·끔이 바꾸기 전과 달라요');
    if (P.before.on && !P.after.on && o.rows.filter(x => x.on).length < 2) return stopOut('켜진 항목이 하나뿐이라 끌 수 없어요');
    if (P.after.text !== P.before.text) { await t.locator('textarea[name=contents]').first().fill(P.after.text); }
    else { const c = await t.evaluate(() => { const l = [...document.querySelectorAll('label')].filter(l => l.getBoundingClientRect().width > 0 && ['ON', 'OFF'].includes((l.innerText || '').trim())); if (l.length !== 1) return l.length; l[0].click(); return 1; }); if (c !== 1) return stopOut('켬·끔 칸이 ' + c + '개예요'); }
    await wait(1500);
    const f = await form(), e = dlg() || formBad(f) || (f.text !== P.after.text ? '채운 글이 달라요(' + f.text.length + '/' + P.after.text.length + '자)' : '') || (f.on !== P.after.on ? '켬·끔이 기대와 달라요' : '') || (f.saveOff ? '저장 단추가 꺼져 있어요' : '');
    if (e) return stopOut(e);
    return { ok: true };
}
async function stSave(env, A, G) {   // [저장] 1회(🔴 표식을 적은 뒤에만 부름) — 누른 뒤에는 무엇이 와도 다시 안 누름
    /*LIB*/
    const P = A.plan, f = await form(), e = dlg() || formBad(f) || (f.text !== P.after.text || f.on !== P.after.on ? '저장 직전 값이 달라졌어요' : '') || (f.saveOff ? '저장 단추가 꺼져 있어요' : '');
    if (e) return stopOut(e, { pressed: false });
    let n = 1; try { n = await t.evaluate(() => { const b = [...document.querySelectorAll('button')].filter(x => x.getBoundingClientRect().width > 0 && (x.innerText || '').trim() === '저장' && !x.disabled); if (b.length !== 1) return b.length; b[0].click(); return 1; }); } catch (x) { n = 1; /* 눌렸는지 모름 = 눌린 것으로 */ }
    if (n !== 1) return stopOut('저장 단추가 ' + n + '개예요', { pressed: false });
    let toast = ''; const see = async () => { const r = await t.evaluate(() => (/상담 정보가 [^\n]{1,12}되었습니다/.exec(document.body.innerText || '') || [''])[0]); if (r) toast = r; };
    const closed = await poll(async () => { await see(); if (await form()) return null; await see(); return true; }, 20000, 800);
    return { ok: true, pressed: true, closed: !!closed, toast, dl: dlg(), diag: closed && !dlg() ? undefined : await diag() };
}
async function stVerify(env, A, G) {   // 새로 열어 다시 읽음(글·켬끔)
    /*LIB*/
    S.dl = [];   // 저장 때 뜬 대화상자는 stSave 결과에 이미 실림 — 여기서는 다시 읽기만
    try { await t.goto(A.url, { timeout: 40000 }); } catch (e) { /* 아래에서 판정 */ }
    await wait(7000);
    const o = await openForm(A.plan.title); if (o.stop) return stopOut(o.stop);
    await cancel();
    return { ok: true, text: o.f.text, on: o.f.on, rowOn: o.row.on, stamp: o.row.stamp, total: o.total };
}
async function stClose(env, A, G) {
    /*LIB*/
    for (const x of S.mine.splice(0)) { try { await env.closeTab(x); } catch (e) { /* 이미 닫힘 */ } }
    return { ok: true, left: env.tabs().length };
}
const STAGES = { stOpen, stList, stRead, stFill, stSave, stVerify, stClose };
function codeOf(fn, A) {
    const body = fn.toString().replace('/*LIB*/', () => LIB);
    return `{ const __r = await (${body})({ tabs: () => [...tabs], openTab: u => openTab(u), closeTab: x => closeTab(x) }, ${JSON.stringify(A)}, globalThis);\nconsole.log(JSON.stringify(__r)); }`;
}

// ───── 순서(어사이드·표식은 갈아끼울 수 있음 · 검증이 그대로 부름)
//   state: list·read(읽음) / saved(새로 읽은 값이 바꿀 값과 같음) / same(저장은 눌렀는데 값이 옛 값 그대로) / other(둘 다 아님) / unknown(눌렀고 다시 못 읽음) / stopped(안 누름)
async function runJob(plan, dep) {
    const bad = checkPlan(plan, dep.titles || ours().map(x => x.title)); if (bad.length) return { ok: false, state: 'stopped', pressed: false, stop: 'plan 이 올바르지 않아요: ' + bad.join(' · ') };
    const seen = plan.op === 'apply' ? dep.markRead() : null;
    if (seen) return { ok: false, state: 'unknown', pressed: true, stop: '앞 시도가 이미 [저장]을 눌렀을 수 있어요(' + seen.at + ') — 다시 누르지 않아요 · 됐는지는 read 로 확인' };
    const A = { plan, url: URL_K, host: HOST, max: MAX_LEN, ...(dep.k ? { k: dep.k } : {}) }, log = [];
    let pressed = false;
    const guard = async name => { try { const r = await dep.repl(name, codeOf(STAGES[name], A)) || { ok: false, stop: '단계 결과가 없어요' }; log.push(name + (r.ok ? '' : ' ✗ ' + String(r.stop).slice(0, 60))); return r; } catch (e) { log.push(name + ' 끊김'); return { ok: false, cut: true, stop: '어사이드가 끊겼어요: ' + String(e && e.message || e).slice(0, 120) }; } };
    const end = async o => { await guard('stClose'); return { ...o, pressed, log }; };
    const stop = (r, state) => end({ ok: false, state, stop: r.stop || '알 수 없는 멈춤', ...(r.need ? { need: r.need } : {}), ...(r.diag ? { diag: r.diag } : {}) });
    let r = await guard('stOpen'); if (!r.ok) return stop(r, 'stopped');
    if (plan.op === 'list') { r = await guard('stList'); return r.ok ? end({ ok: true, state: 'list', total: r.total, rows: r.rows }) : stop(r, 'stopped'); }
    if (plan.op === 'read') { r = await guard('stRead'); if (!r.ok) return stop(r, 'stopped'); if (r.on !== r.rowOn) return stop({ stop: '목록과 수정 창의 켬·끔이 달라요' }, 'stopped'); return end({ ok: true, state: 'read', title: plan.title, text: r.text, on: r.on, stamp: r.stamp, total: r.total, onCount: r.onCount }); }
    r = await guard('stFill'); if (!r.ok) return stop(r, 'stopped');
    try { dep.markWrite('save'); } catch (e) { return stop({ stop: '표식을 못 적어 누르지 않았어요: ' + e.message }, 'stopped'); }
    pressed = true;
    const s = await guard('stSave');
    if (!s.ok && s.pressed === false) { pressed = false; try { dep.markClear(); } catch (e) { /* 표식이 남아도 다시 안 누를 뿐 */ } return stop(s, 'stopped'); }
    r = await guard('stVerify');
    const eq = x => r.ok && r.text === x.text && r.on === x.on && r.rowOn === x.on, extra = { toast: s.toast || '', ...(s.ok && s.closed === false ? { closed: false } : {}), ...(s.diag || r.diag ? { diag: s.diag || r.diag } : {}) };
    if (eq(plan.after)) return end({ ok: true, state: 'saved', title: plan.title, text: r.text, on: r.on, stamp: r.stamp, total: r.total, ...extra });
    if (!r.ok) return end({ ok: false, state: 'unknown', stop: '[저장]을 눌렀는데 다시 읽지 못했어요: ' + r.stop, ...extra });
    if (eq(plan.before)) return end({ ok: false, state: 'same', stop: '[저장]을 눌렀는데 값이 옛 값 그대로예요' + (s.dl ? ' · ' + s.dl : ''), text: r.text, on: r.on, ...extra });
    return end({ ok: false, state: 'other', stop: '[저장] 뒤 읽은 값이 바꿀 값과 달라요(' + r.text.length + '/' + plan.after.text.length + '자 · ' + (r.on ? '켬' : '끔') + ')', text: r.text, on: r.on, ...extra });
}
function markFile(dir) {
    const f = path.join(dir, 'kanana-pressed.json');
    return { markRead: () => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return fs.existsSync(f) ? { stage: 'save', at: '?' } : null; } },
        markWrite: stage => { fs.mkdirSync(dir, { recursive: true }); const fd = fs.openSync(f, 'w'); try { fs.writeSync(fd, JSON.stringify({ stage, at: new Date().toISOString() })); fs.fsyncSync(fd); } finally { fs.closeSync(fd); } },
        markClear: () => fs.unlinkSync(f) };
}

// ───── vm-watch doJob 이 부르는 갈래(연결은 한 줄) — T = { run, claudeCwd, heartbeat, clean }
//   켜기 = 설정 vm_jobs {kanana:true}(기본 꺼짐 · 읽기도 같이) · 결과 값(글 전문)은 payload.out 에 남김(창구 도구가 읽음 · 손님 정보 없음)
const LIMIT_MS = 8 * 60000;
async function vmJob(db, o, T) {
    const p = o.payload, fail = why => ({ ok: false, noRetry: true, why });
    let on = false; try { const v = ((await db.query(`SELECT value FROM agent_office_config WHERE key = 'vm_jobs'`)).rows[0] || {}).value; on = !!(v && v.kanana === true); } catch (e) { on = false; }
    if (!on) return fail('카나나 답변 정보 일이 꺼져 있어요(설정 vm_jobs) — 누른 것 없음');
    const dir = T.claudeCwd(o.id), pf = path.join(dir, 'plan.json'); fs.writeFileSync(pf, JSON.stringify(p.plan || null));
    const r = await T.run(process.env.VM_NODE_BIN || process.execPath, [process.env.VM_KANANA_SCRIPT || __filename, pf], { limitMs: LIMIT_MS, cwd: dir, onTick: () => T.heartbeat(db, 'busy', o.id) });
    let j = null; try { j = JSON.parse(String(r.out).trim().split(/\r?\n/).filter(Boolean).pop() || ''); } catch (e) { j = null; }
    const hit = !!markFile(dir).markRead(), tail = hit ? ' · 🔴 [저장]을 눌렀을 수 있어요 — 다시 누르지 않아요 · 됐는지는 read 로 확인' : ' · 저장은 누르지 않았어요';
    if (r.timeout || !j) j = { ok: false, state: hit ? 'unknown' : 'stopped', pressed: hit, stop: r.timeout ? `${LIMIT_MS / 60000}분 넘어 끔` : '결과를 못 받음(exit ' + r.code + ')' };
    const u = await db.query(`UPDATE pending_orders SET payload = payload || jsonb_build_object('out', $2::jsonb) WHERE id = $1`, [o.id, JSON.stringify(j)]).then(() => '', e => ' · 결과 칸을 못 적음: ' + T.clean(e.message, 80));
    if (!j.ok) return fail('카나나 멈춤: ' + T.clean(j.stop, 200) + tail + u + (j.need === 'login' ? ' · 카카오 로그인 필요(나스 VM 어사이드에서 사람이 로그인 → 같은 명령 다시)' : '') + (j.diag ? ' · 화면: ' + T.clean(JSON.stringify(j.diag), 400) : ''));
    const KO = { list: () => `답변 정보 목록 ${j.total}개를 읽었어요`, read: () => `「${j.title}」 ${j.on ? '켜짐' : '꺼짐'} · ${j.text.length}자를 읽었어요`, saved: () => `「${j.title}」 저장하고 새로 열어 같은 값인 것까지 봤어요(${j.on ? '켜짐' : '꺼짐'} · ${j.text.length}자)` };
    return { ok: true, title: '카나나 답변 정보', files: [], answer: KO[j.state]() + u };
}
module.exports = { runJob, checkPlan, parseDoc, ours, badText, codeOf, STAGES, markFile, vmJob, URL_K, HOST, MAX_LEN, LIMIT_MS };

if (require.main === module) (async () => {
    const f = process.argv[2];
    if (!f) { console.log(JSON.stringify({ ok: false, state: 'stopped', pressed: false, stop: '사용: kanana-edit.js <plan.json>' })); process.exit(1); }
    let out, aside = null; const mk = markFile(path.dirname(path.resolve(f)));
    try {
        const plan = JSON.parse(fs.readFileSync(f, 'utf8')), { Aside } = require('../desk/keyword-rank.js');
        aside = new Aside(ASIDE_EXE, s => console.error(String(s).slice(0, 300)));
        if (!(plan && plan.op === 'apply' && mk.markRead())) await aside.start();   // 이미 눌렀으면 어사이드도 안 켬
        out = await runJob(plan, { ...mk, repl: (name, code) => aside.replJson('#1335 카나나 ' + name, code) });
    } catch (e) { const m = mk.markRead(); out = { ok: false, state: m ? 'unknown' : 'stopped', pressed: !!m, stop: '어사이드를 쓸 수 없어요: ' + String(e && e.message || e).slice(0, 160) }; }
    try { if (aside) await aside.stop({ keepTabs: true }); } catch (e) { /* 무시 */ }
    console.log(JSON.stringify(out)); process.exit(out.ok ? 0 : 1);
})();
