// #1335-B(대표 12/1 「자사몰 디자인 층 말고는 다 되도록」) 나스 VM — 스마트스토어 센터 「브랜드스토어 홈 프로모션 관리(배너)」·「쇼핑 스토리」 정해진 일 · claude 0 · DB 0
//   부르는 곳 = scripts/vm/vm-watch.js doStore(payload {type:'vm_job', job:'store_banner'|'store_story'}) 만 · 만드는 곳 = scripts/desk/store-home.js
//   node scripts/vm/store-home.js <req.json> → 마지막 줄 JSON {ok, state, pressed, stop?, diag?, setting?|list? …}
//   배너 op = read(설정 원본 읽기) · dry(값까지 넣고 대조한 뒤 적용 없이 닫기) · noop(아무것도 안 고치고 적용) · apply · 1차 범위 = 칸 하나의 보이기·제목·내용만
//     🔴 [적용하기]는 홈 설정 전체(위젯 21개)를 저장 → 열자마자 설정 원본 sha = plan · 화면 칸 10개 = 원본 · 고친 뒤 대상 칸의 그 값만 다름 · 누르기 직전 서버 원본을 한 번 더(GET) = plan 일 때만 1번
//     설정 원본 = window.__PRELOADED_STATE__.center.originHomeSetting(화면에 통째로 실림 · channelNo 100535383 = 제주아꼼이네 · 직영몰이면 멈춤) · 칸 = 체크칸 id = item id
//   스토리 op = read(목록) · hide(전시기간 = 오늘 지금 시:00~시:59) · show(전시기간 설정안함) — 11/27 #1319 에서 끝까지 간 순서
//   멈춤 = 로그인 화면 · 다른 스토어 · 값 다름 · 단추 0·2개 · 대화상자(나가기 확인만 넘김) · 누르기 직전 바뀜 · 결과 글이 아는 글이 아님 · 적용 전 멈춤 = 탭만 닫음(무변경)
//   「눌렀음」 표식 ~/.akkome/vm-out/<지시>/store-pressed.json 을 누르기 직전에 적음 → 다시 불리면 안 누름 · 재시도 0
//   🔴 어사이드의 tabs 는 호출이 끝나야 새 창을 실음(#1334-D5) → 이 일은 새 창을 안 씀(상품 링크 바꾸기는 3차)
//   #1349(대표 12/2 「배너 그림도 넣을 수 있도록」) 그림 바꾸기 = plan.image { mobile?, pc? }(문구·보이기와 한 일에 안 섞음) · 칸 [수정] → 「이미지 편집 및 적용」 판에 파일 → 판 [적용하기] → 본 화면 [적용하기] 1번
//     파일 = vm-watch 가 report_files 에서 받아 지시 폴더에 둔 것(plan.image.<쪽>.path) → 어사이드 세션 폴더로 복사(repl 은 세션 폴더 밖 파일을 거절) · 새 그림 주소는 네이버가 새로 매김(파일 이름은 주소 끝에 남음 = 그 이름으로 확인)
//     판 안 [적용하기]와 본 화면 [적용하기]는 글자가 같음 → 판 범위(파일 칸이 있고 칸 목록이 없는 상자) 안의 것만 누르고, 범위를 못 가리면 멈춤 · 본 화면 것은 판이 사라진 뒤(화면에 1개일 때)만
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto');
const URL_HOME = 'https://sell.smartstore.naver.com/n/display-config/home', URL_ST = 'https://sell.smartstore.naver.com/#/story/search', CHANNEL = 100535383;
const ASIDE_EXE = process.env.ASIDE_EXE || path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'Aside', 'CLI', 'current', 'aside.exe');
// 글자 순서에 안 흔들리는 설정 글(그때그때 바뀌는 진행 표시 3칸은 뺌)
const RUNTIME = ['isLoading', 'isSaving', 'error'];
const canon = v => Array.isArray(v) ? '[' + v.map(canon).join(',') + ']' : v && typeof v === 'object' ? '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + canon(v[k])).join(',') + '}' : JSON.stringify(v === undefined ? null : v);
const strip = s => { const o = { ...s }; for (const k of RUNTIME) delete o[k]; return o; };
const shaOf = s => crypto.createHash('sha256').update(canon(strip(s))).digest('hex');
const itemsOf = s => { const g = s && s.widgets && s.widgets.promotionManageWidget && s.widgets.promotionManageWidget.generalPromotion; return g && Array.isArray(g.items) ? g.items : null; };
const SET_KEYS = ['visible', 'title', 'description'];
// #1349 그림 쪽(칸 안 [수정] 단추 차례 = 모바일 → PC · 판 머리 글 · 판이 보여 주는 가로세로)
const IMG_SIDES = { mobile: { key: 'mobileImage', at: 0, tab: '모바일', w: 750, h: 1308, tag: 'm' }, pc: { key: 'pcImage', at: 1, tab: 'PC', w: 1920, h: 860, tag: 'p' } };
const IMG_NAME = /^akm-bn-[0-9a-f]{12}-[mp]\.(png|jpg)$/, IMG_MAX = 10 * 1024 * 1024;
const imgSides = p => Object.keys(IMG_SIDES).filter(k => p && p.image && p.image[k]);
const baseName = u => String(u || '').split('?')[0].split('/').pop();
function imageBad(im) {
    const bad = []; if (!im || typeof im !== 'object' || Array.isArray(im)) return ['그림 꼴'];
    const ks = Object.keys(im); if (!ks.length || ks.some(k => !IMG_SIDES[k])) bad.push('그림 쪽');
    for (const k of ks.filter(x => IMG_SIDES[x])) { const x = im[k] || {}; if (!Number.isInteger(x.file_id) || x.file_id < 1) bad.push(k + ' 파일 번호'); if (!/^[0-9a-f]{64}$/.test(String(x.sha || ''))) bad.push(k + ' sha'); if (!Number.isInteger(x.bytes) || x.bytes < 1 || x.bytes > IMG_MAX) bad.push(k + ' 크기'); if (!IMG_NAME.test(String(x.name || '')) || x.name !== `akm-bn-${String(x.sha).slice(0, 12)}-${IMG_SIDES[k].tag}.${x.ext}`) bad.push(k + ' 파일 이름'); if ('path' in x && typeof x.path !== 'string') bad.push(k + ' 경로'); }
    return bad;
}
// 문구 규칙(센터 칸 상한) → [] | 까닭들
function textBad(set) {
    const bad = [], ctl = /[\u0000-\u0009\u000b-\u001f\u007f]/;
    for (const [k, n, max, lines] of [['title', '제목', 40, 3], ['description', '내용', 150, 8]]) { if (!(k in set)) continue; const t = set[k]; if (typeof t !== 'string') { bad.push(n + ' 꼴'); continue; } if (t.length > max || t.split('\n').length > lines) bad.push(`${n}은 ${max}자·${lines}줄까지`); if (ctl.test(t) || t !== t.trim()) bad.push(`${n} 앞뒤 빈칸·못 쓰는 글자`); if (/https?:|www\.|\.com|\.kr\b/i.test(t)) bad.push(`${n}에 링크 주소`); if (k === 'title' && !t) bad.push('제목이 빈칸'); }
    return bad;
}
// 원본 + 계획 → 적용 뒤 원본이어야 할 값(그 칸의 그 값만 다름)
function expectOf(base, plan) {
    const s = JSON.parse(JSON.stringify(base)); if (!plan.item) return s;
    const hit = itemsOf(s).filter(x => x.id === plan.item.id); if (hit.length !== 1) throw new Error('대상 칸이 ' + hit.length + '개');
    for (const k of SET_KEYS) if (k in (plan.set || {})) hit[0][k] = plan.set[k];
    return s;
}
function checkReq(q) {
    if (!q || !['store_banner', 'store_story'].includes(q.job)) return ['일 이름'];
    const bad = [], p = q.plan || {};
    if (q.job === 'store_banner') {
        if (!['read', 'dry', 'noop', 'apply'].includes(q.op)) bad.push('op'); if (q.op === 'read') return bad;
        if (!/^[0-9a-f]{64}$/.test(String(p.base_sha || ''))) bad.push('원본 sha');
        if (q.op === 'noop') { if (p.item || p.set || p.image) bad.push('무변경 저장에 값이 있음'); return bad; }
        if (!p.item || !Number.isInteger(p.item.id) || !Number.isInteger(p.item.index) || typeof p.item.title !== 'string') bad.push('대상 칸');
        if ('image' in p) { if ('set' in p) bad.push('그림과 문구·보이기를 한 일에'); bad.push(...imageBad(p.image)); return bad; }   // #1349 그림 일 = 그림만
        const ks = Object.keys(p.set || {}); if (!ks.length || ks.some(k => !SET_KEYS.includes(k))) bad.push('바꿀 값'); else { if ('visible' in p.set && typeof p.set.visible !== 'boolean') bad.push('보이기 꼴'); if (p.restore === true) { if (['title', 'description'].some(k => k in p.set && (typeof p.set[k] !== 'string' || p.set[k].length > 150 || /[\u0000-\u0009\u000b-\u001f]/.test(p.set[k])))) bad.push('되돌릴 글 꼴'); } else bad.push(...textBad(p.set)); }   // restore = 원래 있던 글(빈 제목·링크·끝 빈칸)로 되돌리기만 문구 규칙을 안 봄
        return bad;
    }
    if (!['read', 'hide', 'show'].includes(q.op)) bad.push('op'); if (q.op === 'read') return bad;
    if (!/^\d{6,12}$/.test(String(p.id || '')) || typeof p.title !== 'string' || !p.title) bad.push('대상 글'); if (q.op === 'hide' && !/^\d{4}-\d{2}-\d{2} \d{2}$/.test(String(p.hour || ''))) bad.push('시');
    return bad;
}
// 칸 하나의 화면 값(원본에서 나와야 할 꼴)
const AL = { TOP: '상단', MIDDLE: '중앙', CENTER: '중앙', BOTTOM: '하단', LEFT: '좌측', RIGHT: '우측' };
const u0 = u => String(u || '').split('?')[0];
const domOf = x => ({ id: String(x.id), title: String(x.title || ''), desc: String(x.description || ''), show: !!x.visible, dim: x.imageDimType, link: x.linkType, color: x.textColor, btn: x.buttonUsageType, lv: [/(\d)$/.exec(x.titleTextSize || ''), /(\d)$/.exec(x.contentTextSize || '')].map(m => m ? m[1] : '').join('/'), pos: [AL[x.verticalAlign] || '', AL[x.horizontalAlign] || ''].join('/'), imgs: x.imageRegistrationType === 'NORMAL' ? [u0(x.mobileImage && x.mobileImage.url), u0(x.pcImage && x.pcImage.url)].filter(Boolean).join(' ') : null, prod: x.productNo ? String(x.productNo) : '' });
function domDiff(dom, setting, skipImg) {   // skipImg = 그림 칸을 안 보는 자리 번호(#1349 그림을 바꾼 칸 · 그림은 imgCheck 가 따로)
    const it = itemsOf(setting); if (!Array.isArray(dom) || dom.length !== it.length) return `칸 수가 달라요(화면 ${dom && dom.length} · 원본 ${it.length})`;
    for (let i = 0; i < it.length; i++) { const w = domOf(it[i]), d = dom[i]; for (const k of Object.keys(w)) { if (w[k] === null || (k === 'pos' && /^\/|\/$/.test(w.pos)) || (k === 'imgs' && i === skipImg)) continue; if (String(w[k]) !== String(d[k])) return `${i + 1}번째 칸 ${k} 가 달라요(화면 ${JSON.stringify(d[k]).slice(0, 60)} · 원본 ${JSON.stringify(w[k]).slice(0, 60)})`; } }
    return '';
}
// #1349 그림을 바꾼 칸의 화면 그림 2장 = 계획한 쪽은 새 파일 이름(우리 그림 CDN) · 안 바꾼 쪽은 원본 그대로 → '' | 까닭
function imgCheck(dom, base, plan) {
    const i = plan.item.index, x = itemsOf(base)[i], d = dom && dom[i], got = String((d && d.imgs) || '').split(' ').filter(Boolean);
    if (!x || got.length !== 2) return `${i + 1}번째 칸 그림이 2장이 아니에요(${got.length})`;
    for (const k of Object.keys(IMG_SIDES)) { const sd = IMG_SIDES[k], u = got[sd.at], im = plan.image[k];
        if (im) { if (!/^https:\/\/shop-phinf\.pstatic\.net\//.test(u) || baseName(u) !== im.name) return `${sd.tab} 그림이 올린 파일이 아니에요(${baseName(u).slice(0, 40)})`; }
        else if (u !== u0(x[sd.key] && x[sd.key].url)) return `${sd.tab} 그림은 안 바꾸는데 달라졌어요`; }
    return '';
}

// ───── 어사이드 repl 단계(글자로 넘김)
const LIB = `
const K = A.k || 1, wait = ms => new Promise(r => setTimeout(r, Math.max(5, ms * K)));
const S = G.__sh; if (!S) return { ok: false, stop: '앞 단계 상태가 사라졌어요(어사이드가 다시 켜짐)' };
const at = p => { try { return new URL(p.url()); } catch (e) { return { host: '', pathname: '', hash: '' }; } };
const hook = p => { p.on('dialog', async d => { if (d.type() === 'beforeunload') { try { await d.accept(); } catch (e) {} return; } S.dl.push((d.type() + ': ' + d.message()).slice(0, 160)); try { await d.dismiss(); } catch (e) {} }); };
const dlg = () => S.dl.length ? '대화상자가 떴어요(취소로 닫음): ' + S.dl.join(' / ') : '';
S.diag = null;
S.d = async () => { const d = { tabs: env.tabs().slice(0, 12).map(x => at(x).host + at(x).pathname), dialogs: S.dl.length }; try { if (S.main) Object.assign(d, await S.main.evaluate(() => ({ vis: document.visibilityState, focus: document.hasFocus(), w: innerWidth, toast: [...document.querySelectorAll('[role=alert],[role=dialog],[class*=toast],.modal-dialog')].filter(e => e.getBoundingClientRect().width > 0).map(e => (e.innerText || '').replace(/\\s+/g, ' ').slice(0, 60)).filter(Boolean).slice(0, 3) }))); } catch (e) { d.err = String(e && e.message || e).slice(0, 60); } return d; };
const closeMine = async () => { if (!S.diag) S.diag = await S.d(); for (const x of S.mine.splice(0)) { try { await env.closeTab(x); } catch (e) {} } };
const stop = async (s, x) => { await closeMine(); return Object.assign({ ok: false, stop: s }, x || {}); };
const loginAt = p => { const u = at(p); return /nid\\.naver\\.com|accounts\\.commerce\\.naver\\.com/.test(u.host) || /\\/(login|about)/.test(u.hash || '') || /login/i.test(u.pathname); };
const spot = (p, sel, txt) => p.evaluate(([s, t]) => { const a = [...document.querySelectorAll(s)].filter(e => { const b = e.getBoundingClientRect(); return b.width > 0 && b.height > 0 && (t == null || (e.innerText || e.value || '').replace(/\\s+/g, ' ').trim() === t); }); if (a.length !== 1) return { n: a.length }; a[0].scrollIntoView({ block: 'center' }); const r = a[0].getBoundingClientRect(), x = Math.round(r.x + r.width / 2), y = Math.round(r.y + r.height / 2), top = document.elementFromPoint(x, y); return { n: 1, x, y, off: !!a[0].disabled, hit: !!top && (top === a[0] || a[0].contains(top) || top.contains(a[0])) }; }, [sel, txt]);
const press = async (p, sel, txt, what) => { let b = await spot(p, sel, txt); if (b.n !== 1) return what + ' 이(가) ' + b.n + '개예요'; await wait(500); b = await spot(p, sel, txt); if (b.n !== 1) return what + ' 이(가) ' + b.n + '개예요'; if (b.off) return what + ' 이(가) 눌리지 않는 상태예요'; if (!b.hit) return what + ' 이(가) 다른 것에 가려져 있어요'; await p.mouse.click(b.x, b.y); return ''; };
`;
// 칸 상자 찾기(화면 안에서 도는 글 · 센터 CSP 가 eval 을 막아도 되게 new Function 없이 코드에 그대로 끼움)
const BOX = `const __n = x => x.querySelectorAll('button.button_expand').length; let e = document.querySelector('input[type=checkbox][id="' + id + '"]'); while (e && __n(e) === 0) e = e.parentElement; while (e && e.parentElement && __n(e.parentElement) === 1) e = e.parentElement;`;
async function bnOpen(env, A, G) {
    G.__sh = { dl: [], mine: [], main: null };
    /*LIB*/
    const t = await env.openTab(A.url); if (!t || typeof t.on !== 'function') return { ok: false, stop: '새 탭을 못 열었어요' };
    S.mine.push(t); S.main = t; hook(t); await wait(9000);
    if (loginAt(t)) return stop('센터 로그인이 풀려 있어요', { login: 'need' });
    if (at(t).host !== 'sell.smartstore.naver.com' || at(t).pathname !== '/n/display-config/home') return stop('브랜드스토어 홈 설정 화면이 아니에요: ' + at(t).host + at(t).pathname);
    if (dlg()) return stop(dlg());
    let x = null; for (let i = 0; i < 4; i++) { x = await t.evaluate(() => { const s = window.__PRELOADED_STATE__, o = s && s.center && s.center.originHomeSetting; return o ? JSON.stringify(o) : ''; }); if (x) break; await wait(3000); }
    if (!x) return stop('설정 원본을 못 찾았어요(센터 화면이 바뀌었을 수 있음)');
    S.txt = x; return { ok: true, len: x.length };
}
async function bnChunk(env, A, G) { /*LIB*/ return { ok: true, part: S.txt.slice(A.from, A.from + A.size) }; }
// 프로모션 관리 펼치고 칸을 하나씩 열어 화면 값 읽기(누름 = 펼치기·접기뿐)
async function bnRead(env, A, G) {
    /*LIB*/
    const t = S.main;
    if (!S.panel) { try { if (typeof t.bringToFront === 'function') await t.bringToFront(); } catch (e) { /* 없음 */ }
        const ok = await t.evaluate(() => { const a = [...document.querySelectorAll('*')].filter(e => e.children.length === 0 && (e.textContent || '').trim() === '프로모션 관리' && e.getBoundingClientRect().width > 0); if (a.length !== 1) return a.length; a[0].click(); return 'ok'; });
        if (ok !== 'ok') return stop('「프로모션 관리」 가 ' + ok + '개예요'); await wait(4000); S.panel = true; }
    const ids = await t.evaluate(() => [...document.querySelectorAll('button.button_expand')].map(b => { let e = b; while (e && !e.querySelector('input[type=checkbox][id]')) e = e.parentElement; const c = e ? [...e.querySelectorAll('input[type=checkbox][id]')].filter(x => /^\d+$/.test(x.id)) : []; return c.length === 1 ? c[0].id : null; }));
    if (!ids.length || ids.some(x => !x) || new Set(ids).size !== ids.length) return stop('칸 번호를 못 읽었어요(' + JSON.stringify(ids).slice(0, 80) + ')');
    const out = [];
    for (const id of ids) out.push(await t.evaluate(async ([id, ms]) => { /*BOX*/ const b = e.querySelector('button.button_expand'), was = b.getAttribute('aria-expanded') === 'true'; if (!was) b.click(); for (let i = 0; i < 12 && !e.querySelector('textarea[name=title]'); i++) await new Promise(r => setTimeout(r, ms)); await new Promise(r => setTimeout(r, ms * 3)); const v = n => { const a = [...e.querySelectorAll('input[name="' + n + '"]')].filter(x => x.checked); return a.length === 1 ? a[0].value : 'x' + a.length; }, ta = n => { const a = e.querySelectorAll('textarea[name=' + n + ']'); return a.length === 1 ? a[0].value : 'x' + a.length; }; const o = { id, title: ta('title'), desc: ta('description'), show: document.querySelector('input[type=checkbox][id="' + id + '"]').checked, dim: v('imageDimType'), link: v('linkType'), color: v('textColor'), btn: v('buttonUsageType'), lv: [...e.querySelectorAll('*')].filter(x => x.children.length === 0 && /단계 중 현재/.test(x.textContent || '')).map(x => (/현재 (\d)/.exec(x.textContent) || [])[1]).join('/'), pos: [...e.querySelectorAll('a[aria-haspopup=listbox]')].map(a => (a.textContent || '').trim()).join('/'), imgs: [...e.querySelectorAll('img')].map(i => i.src.split('?')[0]).join(' '), prod: (/\[(\d{6,})\]/.exec(e.innerText) || ['', ''])[1] }; if (!was) b.click(); await new Promise(r => setTimeout(r, ms)); return o; }, [id, Math.max(5, 350 * K)]));
    if (dlg()) return stop(dlg());
    return { ok: true, dom: out };
}
// 대상 칸의 보이기·제목·내용만 바꿈(아직 저장 아님)
async function bnEdit(env, A, G) {
    /*LIB*/
    const t = S.main, id = String(A.plan.item.id), set = A.plan.set, q = ['input[type=checkbox][id="' + id + '"]', 'label[for="' + id + '"]'];
    if (!/^\d{1,9}$/.test(id)) return stop('칸 번호');
    if ('title' in set || 'description' in set) {
        await t.evaluate(([id]) => { /*BOX*/ const b = e.querySelector('button.button_expand'); if (b.getAttribute('aria-expanded') !== 'true') b.click(); document.querySelectorAll('[data-akm-ed]').forEach(x => x.removeAttribute('data-akm-ed')); }, [id]); await wait(1800);
        for (const [k, n] of [['title', 'title'], ['description', 'description']]) { if (!(k in set)) continue;
            const m = await t.evaluate(([id, n]) => { /*BOX*/ const a = e.querySelectorAll('textarea[name=' + n + ']'); if (a.length !== 1) return a.length; a[0].setAttribute('data-akm-ed', n); a[0].scrollIntoView({ block: 'center' }); return 'ok'; }, [id, n]);
            if (m !== 'ok') return stop(n + ' 칸이 ' + m + '개예요');
            const l = t.locator('textarea[data-akm-ed="' + n + '"]'); await l.click(); await t.keyboard.press('Control+A'); await t.keyboard.press('Delete'); await wait(300);
            const ls = set[k].split('\n'); for (let i = 0; i < ls.length; i++) { if (i) await t.keyboard.press('Enter'); if (ls[i]) await l.pressSequentially(ls[i]); }
            await wait(700); const v = await t.evaluate(n => document.querySelector('textarea[data-akm-ed="' + n + '"]').value, n); if (v !== set[k]) return stop(n + ' 글이 다르게 들어갔어요: ' + JSON.stringify(v).slice(0, 80)); }
        await t.evaluate(([id]) => { /*BOX*/ const b = e.querySelector('button.button_expand'); if (b.getAttribute('aria-expanded') === 'true') b.click(); }, [id]); await wait(800);
    }
    if ('visible' in set) { const now = await t.evaluate(s => { const a = document.querySelectorAll(s); return a.length === 1 ? a[0].checked : null; }, q[0]); if (now === null) return stop('보이기 칸이 1개가 아니에요'); if (now !== set.visible) { const e1 = await press(t, q[1], null, '보이기 단추'); if (e1) return stop(e1); await wait(800); } }
    if (dlg()) return stop(dlg());
    return { ok: true };
}
// #1349 어사이드 세션 폴더(repl 의 path.resolve('.') · 파일 올리기는 이 폴더 안 파일만 받음)
async function bnPwd(env, A, G) { /*LIB*/ let d = ''; try { d = typeof path !== 'undefined' && path && typeof path.resolve === 'function' ? String(path.resolve('.')) : ''; } catch (e) { d = ''; } if (!d) return stop('어사이드 세션 폴더를 못 읽었어요'); return { ok: true, dir: d }; }
// #1349 대상 칸의 한쪽 그림(모바일·PC)을 새 파일로 — 칸 [수정] → 「이미지 편집 및 적용」 판 → 파일 → 판 [적용하기](아직 홈 저장 아님)
async function bnImage(env, A, G) {
    /*LIB*/
    const t = S.main, id = String(A.plan.item.id), sd = A.sd, name = A.name;
    if (!/^\d{1,9}$/.test(id) || !/^akm-bn-[0-9a-f]{12}-[mp]\.(png|jpg)$/.test(name) || !sd || ![0, 1].includes(sd.at)) return stop('그림 일 내용');
    // 판 찾기 = 머리 글 「이미지 편집 및 적용」 1개 → 파일 칸과 [적용하기] 1개를 가진 가장 안쪽 상자 · 칸 목록(펼침 단추)을 품으면 판이 아님
    const modal = () => t.evaluate(() => { document.querySelectorAll('[data-akm-modal],[data-akm-up],[data-akm-mok]').forEach(x => { x.removeAttribute('data-akm-modal'); x.removeAttribute('data-akm-up'); x.removeAttribute('data-akm-mok'); });
        const vis = e => { const b = e.getBoundingClientRect(); return b.width > 0 && b.height > 0; }, tx = e => (e.innerText || '').replace(/\s+/g, ' ').trim();
        const h = [...document.querySelectorAll('*')].filter(e => e.children.length === 0 && /^이미지 편집 및 적용/.test((e.textContent || '').trim()) && vis(e)); if (h.length !== 1) return { n: h.length };
        let p = h[0], root = null; for (let k = 0; k < 14 && p && p !== document.body; k++, p = p.parentElement) { if (p.querySelectorAll('input[type=file]').length && [...p.querySelectorAll('button')].some(b => tx(b) === '적용하기' && vis(b))) { root = p; break; } }
        if (!root) return { n: 1, bad: '판 범위를 못 찾았어요' };
        if (root.querySelector('button.button_expand') || root.querySelector('textarea[name=title]')) return { n: 1, bad: '판 범위가 칸 목록까지 닿아요' };
        const oks = [...root.querySelectorAll('button')].filter(b => tx(b) === '적용하기' && vis(b)), all = [...document.querySelectorAll('button')].filter(b => tx(b) === '적용하기' && vis(b));
        if (oks.length !== 1) return { n: 1, bad: '판 안 적용하기가 ' + oks.length + '개예요' };
        if (all.length !== 2) return { n: 1, bad: '화면의 적용하기가 ' + all.length + '개예요(판 1 + 본 화면 1 이어야 함)' };
        const fu = [...root.querySelectorAll('input[type=file]')].filter(i => i.id === 'fileUpload'); if (fu.length !== 1) return { n: 1, bad: '판 안 파일 칸(fileUpload)이 ' + fu.length + '개예요' };
        root.setAttribute('data-akm-modal', '1'); fu[0].setAttribute('data-akm-up', '1'); oks[0].setAttribute('data-akm-mok', '1');
        const text = tx(root), side = (/^이미지 편집 및 적용 ?(모바일|PC)/.exec(text) || [])[1] || '', wh = /W ?(\d{2,5}) ?H ?(\d{2,5})/.exec(text);
        const tabs = [...root.querySelectorAll('label')].filter(l => /^(모바일|PC) 편집$/.test(tx(l))).map(l => { const i = l.htmlFor ? document.getElementById(l.htmlFor) : l.querySelector('input'); return [tx(l), !!(i && i.checked)]; });
        return { n: 1, side, tabs, w: wh ? Number(wh[1]) : 0, h: wh ? Number(wh[2]) : 0, imgs: [...root.querySelectorAll('img')].slice(0, 3).map(i => i.src.split('?')[0].split('/').pop()) }; });
    const gone = () => t.evaluate(() => [...document.querySelectorAll('*')].filter(e => e.children.length === 0 && /^이미지 편집 및 적용/.test((e.textContent || '').trim()) && e.getBoundingClientRect().width > 0).length === 0);
    if (!(await gone())) return stop('그림 판이 이미 떠 있어요');
    // 칸 펼치기 → 그 칸 안 [수정] 2개(모바일 → PC 차례)
    await t.evaluate(([id]) => { /*BOX*/ const b = e.querySelector('button.button_expand'); if (b.getAttribute('aria-expanded') !== 'true') b.click(); document.querySelectorAll('[data-akm-ib]').forEach(x => x.removeAttribute('data-akm-ib')); }, [id]); await wait(1800);
    const m = await t.evaluate(([id, at]) => { /*BOX*/ const tx = x => (x.innerText || '').replace(/\s+/g, ' ').trim(), b = [...e.querySelectorAll('button')].filter(x => tx(x) === '수정' && x.getBoundingClientRect().width > 0); if (b.length !== 2) return '수정 단추가 ' + b.length + '개예요'; const all = tx(e), i1 = all.indexOf('모바일 이미지'), i2 = all.indexOf('PC 이미지'); if (i1 < 0 || i2 < 0 || i1 > i2 || all.indexOf('모바일 이미지', i1 + 1) >= 0 || all.indexOf('PC 이미지', i2 + 1) >= 0) return '모바일·PC 그림 자리를 못 가렸어요'; if (e.querySelectorAll('img').length !== 2) return '칸 그림이 ' + e.querySelectorAll('img').length + '장이에요'; b[at].setAttribute('data-akm-ib', '1'); return 'ok'; }, [id, sd.at]);
    if (m !== 'ok') return stop(m);
    const e1 = await press(t, 'button[data-akm-ib]', '수정', sd.tab + ' 그림 수정 단추'); if (e1) return stop(e1);
    let st = null; for (let i = 0; i < 12; i++) { await wait(700); st = await modal(); if (st && st.n === 1 && !st.bad && st.side) break; }
    if (!st || st.n !== 1) return stop('그림 판(이미지 편집 및 적용)이 ' + (st ? st.n : 0) + '개예요');
    if (st.bad) return stop(st.bad);
    if (st.side !== sd.tab || !st.tabs.some(x => x[0] === sd.tab + ' 편집' && x[1]) || st.tabs.some(x => x[0] !== sd.tab + ' 편집' && x[1])) return stop('그림 판이 ' + sd.tab + ' 쪽으로 안 열렸어요(' + (st.side || '?') + ')');
    if (dlg()) return stop(dlg());
    try { await t.locator('input[data-akm-up]').setInputFiles(path.resolve(name)); } catch (e) { return stop('파일을 판에 못 넣었어요: ' + String(e && e.message || e).slice(0, 100)); }
    let up = null; for (let i = 0; i < 30; i++) { await wait(1000); up = await modal(); if (up && up.n === 1 && !up.bad && up.imgs[0] === name && up.w === sd.w && up.h === sd.h) break; if (S.dl.length) break; }
    if (dlg()) return stop(dlg());
    if (!up || up.n !== 1 || up.bad) return stop('올린 뒤 그림 판을 못 읽었어요: ' + ((up && up.bad) || (up ? up.n + '개' : '없음')));
    if (up.imgs[0] !== name) return stop('올린 그림이 판 맨 앞에 안 보여요(' + String(up.imgs[0] || '없음').slice(0, 40) + ')');
    if (up.w !== sd.w || up.h !== sd.h) return stop('판이 보여 주는 크기가 ' + up.w + '×' + up.h + ' 예요(' + sd.w + '×' + sd.h + ' 이어야 함)');
    if (up.side !== sd.tab) return stop('그림 판 쪽이 바뀌었어요');
    const e2 = await press(t, 'button[data-akm-mok]', '적용하기', '그림 판의 적용하기'); if (e2) return stop(e2);
    let closed = false; for (let i = 0; i < 15; i++) { await wait(700); if (await gone()) { closed = true; break; } if (S.dl.length) break; }
    if (dlg()) return stop(dlg());
    if (!closed) return stop('그림 판이 안 닫혔어요');
    await wait(1200);
    const box = await t.evaluate(([id]) => { /*BOX*/ return [...e.querySelectorAll('img')].map(i => i.src.split('?')[0]); }, [id]);
    if (box.length !== 2 || box[sd.at].split('/').pop() !== name) return stop('칸 그림이 올린 파일로 안 바뀌었어요');
    if (A.other && box[1 - sd.at] !== A.other) return stop('안 바꾸는 쪽 그림이 달라졌어요');
    await t.evaluate(([id]) => { /*BOX*/ const b = e.querySelector('button.button_expand'); if (b.getAttribute('aria-expanded') === 'true') b.click(); }, [id]); await wait(800);
    return { ok: true, url: box[sd.at] };
}
// 누르기 직전 서버 원본(같은 화면에서 GET · 저장 아님)
async function bnFresh(env, A, G) {
    /*LIB*/
    const x = await S.main.evaluate(async () => { const r = await fetch('/n/display-config/home', { credentials: 'include', cache: 'no-store' }); if (r.status !== 200) return { er: 'HTTP ' + r.status }; const t = await r.text(), k = '"originHomeSetting":'; if (t.split(k).length !== 2) return { er: '원본 자리 ' + (t.split(k).length - 1) + '곳' }; const i = t.indexOf(k) + k.length; let d = 0, s = false, j = i; for (; j < t.length; j++) { const c = t[j]; if (s) { if (c === '\\') j++; else if (c === '"') s = false; continue; } if (c === '"') s = true; else if (c === '{') d++; else if (c === '}' && --d === 0) { j++; break; } } try { return { txt: JSON.stringify(JSON.parse(t.slice(i, j))) }; } catch (e) { return { er: '원본을 못 풂' }; } });
    if (!x || x.er) return stop('누르기 직전 설정을 다시 못 읽었어요: ' + (x && x.er));
    S.txt = x.txt; return { ok: true, len: x.txt.length };
}
// [적용하기] 1번(🔴 표식을 적은 뒤에만) — 누른 뒤에는 무엇이 와도 다시 안 누름
async function bnApply(env, A, G) {
    /*LIB*/
    const t = S.main; if (dlg()) return stop(dlg(), { pressed: false });
    const notes = () => t.evaluate(() => [...document.querySelectorAll('[role=alert],[role=dialog],[role=alertdialog],[role=status],[class*=toast],[class*=Toast]')].filter(e => e.getBoundingClientRect().width > 0).map(e => (e.innerText || '').replace(/\s+/g, ' ').trim()).filter(Boolean)).catch(() => []);
    const pre = await notes(); if (pre.some(x => /적용 되었습니다/.test(x))) return stop('누르기 전부터 「적용 되었습니다」 글이 떠 있어요', { pressed: false });
    const e1 = await press(t, 'button', '적용하기', '적용하기'); if (e1) return stop(e1, { pressed: false });
    let msg = ''; for (let i = 0; i < 15; i++) { await wait(1000); msg = (await notes()).filter(x => !pre.includes(x))[0] || ''; if (msg || S.dl.length) break; }
    const d = dlg(); await wait(2000); await closeMine();
    const good = /^수정 사항이 적용 되었습니다\.?$/.test(msg);
    return { ok: !d && good, pressed: true, msg: msg.slice(0, 120), ...(d || !good ? { stop: d || '[적용하기]를 눌렀을 수 있어요 — 끝 글이 아는 글이 아니에요: ' + (msg || '없음').slice(0, 80) } : {}) };
}
async function shClose(env, A, G) { /*LIB*/ const after = env.tabs().slice(0, 12).map(x => at(x).host + at(x).pathname); await closeMine(); return { ok: true, after }; }
// ── 스토리
async function stOpen(env, A, G) {
    G.__sh = { dl: [], mine: [], main: null };
    /*LIB*/
    const t = await env.openTab(A.url); if (!t || typeof t.on !== 'function') return { ok: false, stop: '새 탭을 못 열었어요' };
    S.mine.push(t); S.main = t; hook(t); await wait(9000);
    if (loginAt(t)) return stop('센터 로그인이 풀려 있어요', { login: 'need' });
    if (dlg()) return stop(dlg());
    const x = await t.evaluate(async end => { const u = '/api/v3/contents/posts?_action=queryPage&endDate=' + end + 'T23:59:59.999%2B09:00&keyword=&page=0&pageSize=100&postCategoryType=&postDisplayStatusType=&postOrderType=REG_DATE&postType=STORY&searchKeywordType=TITLE&size=100&startDate=2020-01-01T00:00:00.000%2B09:00&storeType=STOREFARM'; const r = await fetch(u, { credentials: 'include', headers: { accept: 'application/json' } }); if (r.status !== 200) return { er: 'HTTP ' + r.status }; const j = await r.json(); if (!j || !Array.isArray(j.content)) return { er: '목록 꼴' }; return { total: j.total, list: j.content.map(p => ({ id: String(p.id), st: p.postDisplayStatusType, ds: p.displayStartDate || null, de: p.displayEndDate || null, t: p.postTitle, store: p.storeNo, reg: String(p.regDate || '').slice(0, 10) })) }; }, A.today).catch(e => ({ er: String(e && e.message || e).slice(0, 80) }));
    if (!x || x.er) return stop('스토리 목록을 못 읽었어요: ' + (x && x.er));
    if (!x.list.length || x.list.some(p => Number(p.store) !== A.channel)) return stop('제주아꼼이네 스토어의 스토리가 아니에요(다른 스토어로 열렸을 수 있음)');
    return { ok: true, list: x.list, total: x.total };
}
async function stForm(env, A, G) {
    /*LIB*/
    const t = S.main; try { if (typeof t.bringToFront === 'function') await t.bringToFront(); } catch (e) { /* 없음 */ }
    try { await t.goto('https://sell.smartstore.naver.com/#/story/register/' + A.plan.id, { timeout: 40000 }); } catch (e) { /* 아래에서 판정 */ }
    const fs0 = () => t.evaluate(() => ({ h: location.hash, title: (document.querySelector('input[name=postTitle]') || {}).value, p: [...document.querySelectorAll('input[name=setDisplayPeriod]')].map(r => r.checked), r: [...document.querySelectorAll('input[name=setRelationProductSection]')].map(r => r.checked), s: (document.querySelector('input[ng-model="vm.startDateModel"]') || {}).value || '', e: (document.querySelector('input[ng-model="vm.endDateModel"]') || {}).value || '', sect: (b => b.slice(b.indexOf('섹션 등록하기'), b.indexOf('전시기간 설정')).replace(/\s+/g, ' ').slice(0, 300))(document.body.innerText) }));
    let f = null; for (let i = 0; i < 20; i++) { await wait(700); f = await fs0(); if (f.h === '#/story/register/' + A.plan.id && f.title && f.p.length === 2 && f.r.length === 2) break; }
    await wait(900); f = await fs0();
    if (f.h !== '#/story/register/' + A.plan.id || f.p.length !== 2 || f.r.length !== 2) return stop('스토리 수정 화면이 아니에요');
    if (f.title !== A.plan.title) return stop('글 제목이 달라요: ' + String(f.title).slice(0, 40));
    if (f.p[0] === f.p[1] || f.r[0] === f.r[1]) return stop('고르는 칸 상태를 못 읽었어요');
    if (f.r[0] && /상품 수 삭제( 수정)? \d* ?.* 0 삭제/.test(f.sect)) return stop('관련상품이 0개인 글이라 센터가 저장을 막아요(관련상품 「설정안함」으로 바꿔야 함 — 총괄에게)');
    if (dlg()) return stop(dlg());
    const radio = async i => { const b = await t.evaluate(i => { const r = document.querySelectorAll('input[name=setDisplayPeriod]')[i], l = r.closest('label') || r; l.scrollIntoView({ block: 'center' }); return 1; }, i); await wait(400); const c = await t.evaluate(i => { const r = document.querySelectorAll('input[name=setDisplayPeriod]')[i], l = r.closest('label') || r, q = l.getBoundingClientRect(); return { x: q.x + q.width / 2, y: q.y + q.height / 2 }; }, i); await t.mouse.click(c.x, c.y); await wait(1000); void b; };
    if (A.op === 'show') { if (!f.p[1]) await radio(1); }
    else {
        if (!f.p[0]) await radio(0);
        const day = A.plan.hour.slice(0, 10), hh = String(Number(A.plan.hour.slice(11))), dd = String(Number(day.slice(8)));
        for (const [model, label] of [['vm.startDateModel', hh + ':00'], ['vm.endDateModel', hh + ':59']]) {
            const go = async (src, arg, what) => { const ok = await t.evaluate(new Function('arg', 'const e=(' + src + ')(arg); if(!e) return 0; e.scrollIntoView({block:"center"}); return 1;'), arg); if (!ok) return what + ' 을(를) 못 찾았어요'; await wait(400); const c = await t.evaluate(new Function('arg', 'const e=(' + src + ')(arg); if(!e) return null; const q=e.getBoundingClientRect(); return {x:q.x+q.width/2,y:q.y+q.height/2};'), arg); if (!c) return what + ' 을(를) 못 찾았어요'; await t.mouse.click(c.x, c.y); await wait(1200); return ''; };
            const cal = 'const c=[...document.querySelectorAll(".datetimepicker")].filter(e=>e.getBoundingClientRect().width>0);';
            const e1 = await go('(m)=>document.querySelector(\'input[ng-model="\'+m+\'"]\')', model, '날짜 칸') || await go('(d)=>{' + cal + 'if(c.length!==1)return null;const x=[...c[0].querySelectorAll("td.day")].filter(t=>/current/.test(t.className)&&!/disabled/.test(t.className)&&t.textContent.trim()===d);return x.length===1?x[0]:null;}', dd, '달력의 오늘') || await go('(h)=>{' + cal + 'if(c.length!==1)return null;const x=[...c[0].querySelectorAll(".hour")].filter(t=>t.textContent.trim()===h&&!/disabled/.test(t.className));return x.length===1?x[0]:null;}', label, '시 ' + label);
            if (e1) return stop(e1);
        }
    }
    const g = await fs0(), d8 = A.op === 'hide' ? A.plan.hour.slice(0, 10).replace(/-/g, '.') + '. ' + A.plan.hour.slice(11) : '';
    const bad = dlg() || (g.title !== f.title ? '제목이 달라졌어요' : '') || (JSON.stringify(g.r) !== JSON.stringify(f.r) ? '관련상품 칸이 달라졌어요' : '') || (g.sect !== f.sect ? '관련상품 목록이 달라졌어요' : '') || (A.op === 'show' ? (g.p[1] && !g.p[0] ? '' : '전시기간 「설정안함」이 안 골라졌어요') : (g.p[0] && g.s === d8 + ':00' && g.e === d8 + ':59' ? '' : '전시기간이 다르게 들어갔어요: ' + g.s + ' ~ ' + g.e));
    if (bad) return stop(bad);
    S.form = g; return { ok: true, form: g, was: f };
}
async function stSave(env, A, G) {
    /*LIB*/
    const t = S.main; if (dlg()) return stop(dlg(), { pressed: false });
    const e1 = await press(t, 'button', '쇼핑 스토리 수정', '쇼핑 스토리 수정 단추'); if (e1) return stop(e1, { pressed: false });
    let m = ''; for (let i = 0; i < 15; i++) { await wait(800); m = await t.evaluate(() => [...document.querySelectorAll('.modal-dialog')].filter(e => e.getBoundingClientRect().width > 0).map(e => e.innerText.replace(/\s+/g, ' ').trim())[0] || '').catch(() => ''); if (m || S.dl.length) break; }
    const d = dlg(), good = /^×? ?수정되었습니다\. ?확인?$/.test(m);
    if (good) { await press(t, '.modal-dialog button', '확인', '확인'); await wait(1500); }
    await closeMine();
    return { ok: !d && good, pressed: true, msg: m.slice(0, 120), ...(d || !good ? { stop: d || '[쇼핑 스토리 수정]을 눌렀을 수 있어요 — 끝 글이 아는 글이 아니에요: ' + (m || '없음').slice(0, 80) } : {}) };
}
const STAGES = { bnOpen, bnChunk, bnRead, bnEdit, bnPwd, bnImage, bnFresh, bnApply, shClose, stOpen, stForm, stSave };
function codeOf(fn, A) {
    const body = fn.toString().replace('/*LIB*/', () => LIB).split('/*BOX*/').join(BOX);
    return `{ const __r = await (${body})({ tabs: () => [...tabs], openTab: u => openTab(u), closeTab: t => closeTab(t) }, ${JSON.stringify(A)}, globalThis);\nif (__r && __r.ok === false && !__r.diag && globalThis.__sh) { const g = globalThis.__sh; try { __r.diag = g.diag || (g.d ? await g.d() : null); } catch (e) { __r.diag = null; } }\nconsole.log(JSON.stringify(__r)); }`;
}
const CH = 6000;
async function runJob(q, dep) {
    const bad = checkReq(q); if (bad.length) return { ok: false, state: 'stopped', pressed: false, stop: '일 내용이 올바르지 않아요: ' + bad.join(' · ') };
    const seen = q.op === 'read' ? null : dep.markRead(); if (seen) return { ok: false, state: 'unknown', pressed: true, stop: '앞 시도가 이미 눌렀을 수 있어요(' + seen.at + ') — 다시 누르지 않아요' };
    const A0 = { ...(dep.k ? { k: dep.k } : {}) }, log = []; let pressed = false;
    const call = async (name, A) => { let r; try { r = await dep.repl(name, codeOf(STAGES[name], { ...A0, ...A })); } catch (e) { r = { ok: false, stop: '어사이드가 끊겼어요: ' + String(e && e.message || e).slice(0, 120) }; } r = r || { ok: false, stop: '단계 결과가 없어요' }; log.push(name + (r.ok ? '' : ' ✗')); return r; };
    const end = async (r, state) => { let c = null; try { c = await dep.repl('shClose', codeOf(shClose, A0)); } catch (e) { /* 끊김 */ } return { ok: false, state, pressed, stop: r.stop || '알 수 없는 멈춤', ...(r.login ? { login: r.login } : {}), log, diag: { ...(r.diag || {}), ...(c && c.after ? { after: c.after } : {}) } }; };
    const close = async () => { try { await dep.repl('shClose', codeOf(shClose, A0)); } catch (e) { /* 끊김 */ } };
    const pull = async len => { let s = ''; for (let i = 0; i < len; i += CH) { const r = await call('bnChunk', { from: i, size: CH }); if (!r.ok || typeof r.part !== 'string') return null; s += r.part; } return s.length === len ? s : null; };
    if (q.job === 'store_banner') {
        let r = await call('bnOpen', { url: URL_HOME }); if (!r.ok) return end(r, 'stopped');
        let t = await pull(r.len), base = null; try { base = JSON.parse(t); } catch (e) { base = null; }
        if (!base || !itemsOf(base)) return end({ stop: '설정 원본을 다 못 받았어요' }, 'stopped');
        if (Number(base.channelNo) !== CHANNEL) return end({ stop: '제주아꼼이네 스토어가 아니에요(채널 ' + base.channelNo + ')' }, 'stopped');
        const sha = shaOf(base);
        if (q.op === 'read') { await close(); return { ok: true, state: 'read', pressed, sha, setting: base, log }; }
        const p = q.plan; if (sha !== p.base_sha) return end({ stop: '홈 설정이 계획 때와 달라요(그 사이 누가 고쳤을 수 있음)' }, 'stopped');
        let want; try { want = expectOf(base, p); } catch (e) { return end({ stop: e.message }, 'stopped'); }
        const sides = imgSides(p), newUrl = {};
        if (p.item) { const x = itemsOf(base)[p.item.index]; if (!x || x.id !== p.item.id || String(x.title || '') !== p.item.title) return end({ stop: '대상 칸이 계획과 달라요' }, 'stopped'); if (!sides.length && shaOf(want) === sha) return end({ stop: '바뀌는 것이 없어요' }, 'stopped');
            if (sides.length) { if (x.imageRegistrationType !== 'NORMAL') return end({ stop: '이 칸은 모바일·PC 그림을 따로 넣는 꼴이 아니에요' }, 'stopped'); if (sides.some(k => baseName(x[IMG_SIDES[k].key] && x[IMG_SIDES[k].key].url) === p.image[k].name)) return end({ stop: '이미 그 그림이에요' }, 'stopped'); if (typeof dep.putFiles !== 'function') return end({ stop: '그림 파일을 놓을 길이 없어요' }, 'stopped'); } }
        r = await call('bnRead', {}); if (!r.ok) return end(r, 'stopped'); let d = domDiff(r.dom, base); if (d) return end({ stop: '화면이 원본과 달라요: ' + d }, 'stopped');
        if (p.item && sides.length) {   // #1349 그림 = 세션 폴더에 파일 → 쪽마다 판에서 올림 → 화면 대조(그 칸 그림만 다름)
            r = await call('bnPwd', {}); if (!r.ok) return end(r, 'stopped');
            const sess = r.dir; try { dep.putFiles(sess, p.image); } catch (e) { return end({ stop: '그림 파일을 세션 폴더에 못 놓았어요: ' + String(e && e.message || e).slice(0, 120) }, 'stopped'); }
            const drop = () => { try { if (typeof dep.dropFiles === 'function') dep.dropFiles(sess, p.image); } catch (e) { /* 남아도 해 없음 */ } };
            const x = itemsOf(base)[p.item.index];
            for (const k of sides) { const sd = IMG_SIDES[k], oth = Object.values(IMG_SIDES).find(z => z.at !== sd.at); r = await call('bnImage', { plan: { item: p.item }, sd: { at: sd.at, tab: sd.tab, w: sd.w, h: sd.h }, name: p.image[k].name, other: sides.length === 1 ? u0(x[oth.key] && x[oth.key].url) : '' }); if (!r.ok) { drop(); return end(r, 'stopped'); } newUrl[k] = r.url; }
            drop();
            r = await call('bnRead', {}); if (!r.ok) return end(r, 'stopped'); d = domDiff(r.dom, base, p.item.index) || imgCheck(r.dom, base, p); if (d) return end({ stop: '그림을 넣은 뒤 화면이 계획과 달라요: ' + d }, 'stopped');
        } else if (p.item) { r = await call('bnEdit', { plan: p }); if (!r.ok) return end(r, 'stopped'); r = await call('bnRead', {}); if (!r.ok) return end(r, 'stopped'); d = domDiff(r.dom, want); if (d) return end({ stop: '고친 뒤 화면이 계획과 달라요: ' + d }, 'stopped'); }
        if (q.op === 'dry') { await close(); return { ok: true, state: 'dry', pressed, sha, want_sha: shaOf(want), ...(sides.length ? { image: newUrl } : {}), log }; }
        r = await call('bnFresh', {}); if (!r.ok) return end(r, 'stopped'); t = await pull(r.len); let fresh = null; try { fresh = JSON.parse(t); } catch (e) { fresh = null; }
        if (!fresh || shaOf(fresh) !== p.base_sha) return end({ stop: '누르기 직전 홈 설정이 바뀌어 있어요(센터에서 누가 고치는 중일 수 있음)' }, 'stopped');
        try { dep.markWrite('banner'); } catch (e) { return end({ stop: '표식을 못 적어 누르지 않았어요: ' + e.message }, 'stopped'); }
        pressed = true; r = await call('bnApply', {});
        if (!r.ok && r.pressed === false) { pressed = false; dep.markClear(); return end(r, 'stopped'); }
        if (!r.ok) return end(r, 'unknown');
        await close(); return { ok: true, state: 'applied', pressed, sha, want_sha: shaOf(want), msg: r.msg, ...(sides.length ? { image: newUrl } : {}), log };
    }
    const k = new Date(dep.now() + 9 * 3600e3).toISOString(), today = k.slice(0, 10), A1 = { url: URL_ST, today, channel: CHANNEL };
    if (q.op === 'hide') { if (k.slice(0, 13).replace('T', ' ') !== q.plan.hour) return { ok: false, state: 'stopped', pressed, stop: '계획한 시가 지났어요(' + q.plan.hour + '시) — 다시 plan' }; if (Number(k.slice(14, 16)) >= 54) return { ok: false, state: 'stopped', pressed, stop: '시가 바뀌기 직전이라 하지 않았어요 — 정각 뒤에 다시' }; }
    let r = await call('stOpen', A1); if (!r.ok) return end(r, 'stopped');
    if (q.op === 'read') { await close(); return { ok: true, state: 'read', pressed, list: r.list, total: r.total, log }; }
    const x = r.list.filter(y => y.id === String(q.plan.id)); if (x.length !== 1 || x[0].t !== q.plan.title) return end({ stop: '대상 글이 목록과 달라요' }, 'stopped');
    const before = x[0];
    r = await call('stForm', { op: q.op, plan: q.plan }); if (!r.ok) return end(r, 'stopped');
    const was = r.was;
    try { dep.markWrite('story'); } catch (e) { return end({ stop: '표식을 못 적어 누르지 않았어요: ' + e.message }, 'stopped'); }
    pressed = true; r = await call('stSave', {});
    if (!r.ok && r.pressed === false) { pressed = false; dep.markClear(); return end(r, 'stopped'); }
    if (!r.ok) return end(r, 'unknown');
    await close(); return { ok: true, state: 'saved', pressed, msg: r.msg, before, was: { s: was.s, e: was.e, p: was.p }, log };
}
function markFile(dir) {
    const f = path.join(dir, 'store-pressed.json');
    return { markRead: () => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return fs.existsSync(f) ? { at: '?' } : null; } },
        markWrite: stage => { fs.mkdirSync(dir, { recursive: true }); const fd = fs.openSync(f, 'w'); try { fs.writeSync(fd, JSON.stringify({ stage, at: new Date().toISOString() })); fs.fsyncSync(fd); } finally { fs.closeSync(fd); } },
        markClear: () => { try { fs.unlinkSync(f); } catch (e) { /* 남아도 안 누를 뿐 */ } } };   // 단추를 못 찾아 「안 눌렀음」이 분명할 때만
}
// #1349 그림 파일을 어사이드 세션 폴더로(파일 내용 sha 를 한 번 더 봄) · 끝나면 지움
function fileDeps() {
    const sha = b => crypto.createHash('sha256').update(b).digest('hex');
    return { putFiles: (dir, image) => { if (!dir || !path.isAbsolute(dir) || !fs.statSync(dir).isDirectory()) throw new Error('세션 폴더가 아니에요'); for (const k of Object.keys(image)) { const x = image[k]; if (!x.path || !path.isAbsolute(x.path)) throw new Error(k + ' 파일 경로 없음'); const b = fs.readFileSync(x.path); if (b.length !== x.bytes || sha(b) !== x.sha) throw new Error(k + ' 파일이 계획과 달라요'); fs.writeFileSync(path.join(dir, x.name), b); } },
        dropFiles: (dir, image) => { for (const k of Object.keys(image)) { try { fs.unlinkSync(path.join(dir, image[k].name)); } catch (e) { /* 없음 */ } } } };
}
module.exports = { runJob, checkReq, expectOf, shaOf, strip, canon, itemsOf, domOf, domDiff, imgCheck, imageBad, imgSides, baseName, fileDeps, IMG_SIDES, IMG_NAME, IMG_MAX, textBad, codeOf, STAGES, markFile, CHANNEL, SET_KEYS };

if (require.main === module) (async () => {
    const f = process.argv[2]; if (!f) { console.log(JSON.stringify({ ok: false, state: 'stopped', pressed: false, stop: '사용: store-home.js <req.json>' })); process.exit(1); }
    const q = JSON.parse(fs.readFileSync(f, 'utf8')), { Aside } = require('../desk/keyword-rank.js'), aside = new Aside(ASIDE_EXE, s => console.error(String(s).slice(0, 300))), mk = markFile(path.dirname(path.resolve(f)));
    let out;
    try { if (q.op === 'read' || !mk.markRead()) await aside.start(); out = await runJob(q, { ...mk, ...fileDeps(), now: () => Date.now(), repl: (n, code) => aside.replJson('#1335 스토어 홈 ' + n, code) }); }
    catch (e) { const m = mk.markRead(); out = { ok: false, state: m ? 'unknown' : 'stopped', pressed: !!m, stop: '어사이드를 쓸 수 없어요: ' + String(e && e.message || e).slice(0, 160) }; }
    try { await aside.stop({ keepTabs: true }); } catch (e) { /* 무시 */ }
    console.log(JSON.stringify(out)); process.exit(out.ok ? 0 : 1);
})();
