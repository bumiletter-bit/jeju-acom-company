// #1335-C 검증 — scripts/vm/kanana-edit.js(누르는 순서·멈춤·vmJob) · scripts/desk/kanana.js
//   실행: PGLITE_PATH=<…/node_modules/@electric-sql/pglite> node scripts/verify-1335-kanana.js   (없으면 시작할 때 바로 멈춤)
//   화면 = 실제 Chromium 에 가짜 답변 정보 화면(모든 요청 가로챔 = 네트워크 0) · 실VM·실어사이드·실카카오·실DB·서버 기동 0 · 11/26·11/27 실화면 꼴(10줄씩 3쪽 · 저장하면 맨 위로 · 머리 키워드 바뀜 · 알림 금방 사라짐 · 미리보기 글 칸이 같이 있음)
'use strict';
const fs = require('fs'), os = require('os'), path = require('path');
if (!process.env.PGLITE_PATH) { console.error('PGLITE_PATH 가 필요해요 — PGLITE_PATH=<…/node_modules/@electric-sql/pglite> node scripts/verify-1335-kanana.js'); process.exit(1); }
const T = fs.mkdtempSync(path.join(os.tmpdir(), 'v1335k-'));
process.env.PLAYWRIGHT_BROWSERS_PATH = process.env.PLAYWRIGHT_BROWSERS_PATH || path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'ms-playwright');
const { chromium } = require('playwright');
process.env.KANANA_BACKUP_DIR = path.join(T, 'bk'); process.env.USERPROFILE = process.env.HOME = T;
const C = require('./vm/kanana-edit.js'), D = require('./desk/kanana.js');
let pass = 0, fail = 0; const ok = (n, c, x) => { c ? pass++ : fail++; console.log((c ? '  ✅ ' : '  ❌ ') + n + (c || x === undefined ? '' : '  → ' + JSON.stringify(x).slice(0, 600))); };
const clone = x => JSON.parse(JSON.stringify(x)), AF = Object.getPrototypeOf(async () => { }).constructor;
const TI = C.ours().map(x => x.title), EV = TI[14], SAN = TI[13];
const body = t => `${t}\n낱말/ 낱말2\n- 첫 줄이에요.\n- 둘째 줄 「따옴표」 & <표> 'x' "y" \\n 글자.\n※ AI 지침: 없음`;
const ITEMS = () => [{ t: EV, on: false, head: '행사 기간' }, ...TI.slice(0, 14).map((t, i) => ({ t, on: true, head: '키워드' + i })), ...['당일 영업', '환불 요청', '가격 문의', '픽업 일정 변경', '당일 예약', '예약 변경', '예약 접수', '예약 지각'].map((h, i) => ({ t: h + ' 글', on: i === 7, head: h, plain: true })), { t: '', on: false, head: '입금 완료', plain: true, text: '- 입금 완료 후 관리자가 확인' }].map(x => ({ head: x.head, on: x.on, text: x.text || (x.plain ? x.t + '\n- 카카오 틀' : body(x.t)), stamp: '11월 2일 오후 12시 59분 수정됨' }));
const html = (S, o) => `<!doctype html><meta charset="utf-8"><body style="white-space:pre-line"><div id="hd">kanana 상담매니저</div><div id="tot"></div>
<textarea name="aiManagerPreviewMessage" maxlength="1000"></textarea><button onclick="X.log('SEND')">전송</button><button onclick="X.log('ADD')">추가하기</button>
<table><tbody id="tb"></tbody></table><div class="paging_comm" id="pg"></div><div id="f"></div><div id="toast" role="alert"></div>
<script>window.X={o:${JSON.stringify(o)},items:${JSON.stringify(S.items).replace(/</g, '\\u003c')},p:1,log:k=>fetch('/log?k='+encodeURIComponent(k)),
esc:s=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;'),
draw(){const o=this.o;document.getElementById('tot').innerText='데이터 필터 옵션\\n전체 '+(this.items.length+(o.totalOff||0));const tb=document.getElementById('tb');tb.innerHTML='';this.items.slice((this.p-1)*10,this.p*10).forEach((x,i)=>{const n=(this.p-1)*10+i,tr=document.createElement('tr');tr.innerHTML='<td><button type="button" class="b1"></button><button type="button">더보기</button><div>'+(o.noStatus&&n===3?'':x.on?'사용':'미사용')+'</div><div>'+x.stamp+'</div></td><td><button type="submit" class="ed">수정</button><button type="submit" class="dl">삭제</button></td>';tr.querySelector('.b1').innerHTML='<div>'+this.esc(x.head)+'</div>'+x.text.split('\\n').map(s=>'<div>'+this.esc(s)+'</div>').join('');tr.querySelector('.ed').onclick=()=>{this.log('edit');setTimeout(()=>this.form(o.wrongForm?(n+1)%this.items.length:n),o.slow||20)};tr.querySelector('.dl').onclick=()=>this.log('DEL');tb.appendChild(tr)});
const N=Math.ceil(this.items.length/10);let h='<button>맨 처음</button><button>이전</button>';for(let k=1;k<=N;k++)h+=k===this.p?'<em class="link_page"><span>현재페이지,</span>\\n'+k+'</em>':'<a href="#none" data-p="'+k+'">'+k+'</a>';h+='<button>다음</button><button>맨 끝</button>';const pg=document.getElementById('pg');pg.innerHTML=h;pg.querySelectorAll('a').forEach(a=>a.onclick=()=>{this.log('page');if(o.pageStuck)return false;setTimeout(()=>{this.p=Number(a.dataset.p);this.draw()},o.slow||20);return false})},
form(n){const o=this.o,x=this.items[n];this.n=n;this.v=o.emptyFirst?'':x.text;this.on=x.on;const f=document.getElementById('f');f.innerHTML='<div role="dialog">'+(o.twoTa?'<textarea name="contents" maxlength="600"></textarea>':'')+'<textarea name="contents" id="ta" maxlength="'+(o.max||600)+'"></textarea><input type="checkbox" id="c1"><label for="c1" id="l1"></label><input type="checkbox" id="c2" checked><label for="c2">저장 후 답변보기</label><button id="cx">취소</button><button id="sv">저장</button>'+(o.twoSave?'<button>저장</button>':'')+'</div>';const ta=document.getElementById('ta'),c=document.getElementById('c1'),l=document.getElementById('l1');ta.value=this.v;c.checked=this.on;const lb=()=>{l.innerText=this.on?'ON':'OFF'};lb();if(o.lateText){ta.value='';setTimeout(()=>{ta.value=this.v},o.lateText)}
ta.addEventListener('input',()=>{this.v=ta.value;if(o.trimFill)ta.value=ta.value.slice(0,50)});c.onchange=()=>{this.log('toggle');if(o.noToggle){c.checked=this.on;return}this.on=c.checked;lb()};
document.getElementById('cx').onclick=()=>{this.log('cancel');if(!o.noCancel)f.innerHTML=''};if(o.saveOff)document.getElementById('sv').disabled=true;
document.getElementById('sv').onclick=()=>{this.log('save');if(o.saveDialog&&!confirm(o.saveDialog)){this.log('DISMISS');return}if(o.saveHang)return;fetch('/save',{method:'POST',body:JSON.stringify({n,text:this.v,on:this.on,head:o.noHead?x.head:'새머리'})}).then(()=>{f.innerHTML='';const t=document.getElementById('toast');if(!o.noToast){t.innerText='상담 정보가 수정되었습니다.';setTimeout(()=>{t.innerText=''},o.toastMs||60)}})}}};X.draw();${o.preForm ? 'X.form(2);' : ''}${o.blank ? "document.getElementById('tb').innerHTML='';document.getElementById('tot').innerText=''" : ''}</script>`;
async function scene(br, o, plan) {
    o = o || {}; const S = { items: o.items ? clone(o.items) : ITEMS(), saves: 0, log: [] };
    const ctx = await br.newContext({ viewport: { width: 1280, height: 900 } });
    await ctx.route('**/*', async r => {
        const u = new URL(r.request().url()), h = b => r.fulfill({ contentType: 'text/html; charset=utf-8', body: b });
        if (u.pathname === '/log') { S.log.push(u.searchParams.get('k')); return r.fulfill({ body: '1' }); }
        if (u.pathname === '/save') { const b = JSON.parse(r.request().postData()); S.saves++; if (!o.saveLost) { const x = S.items.splice(b.n, 1)[0]; S.items.unshift({ ...x, text: o.saveTrim ? b.text.slice(0, -1) : b.text, on: b.on, head: b.head, stamp: '12월 1일' }); } return r.fulfill({ body: '1' }); }
        if (/knowledge$/.test(u.pathname)) { if (o.login || (o.loginAfter && S.saves)) return h('<script>location.replace("https://accounts.kakao.com/login/?continue=x")</script>'); if (o.human) return h('관리자 추가 인증이 필요합니다'); if (o.wrong) return h('<script>location.replace("https://business.kakao.com/not-found")</script>'); return h(html(S, o)); }
        if (u.host === 'accounts.kakao.com') return h('<input id=a onclick="fetch(\'/log?k=LOGIN\')"><button onclick="fetch(\'/log?k=LOGIN\')">로그인</button>');
        return h('x');
    });
    const keep = await ctx.newPage(); const oldTab = o.oldTab ? await ctx.newPage() : null; if (oldTab) await oldTab.goto(C.URL_K); let cuts = 0; const repls = [];
    const env = { open: async u => { if (o.openNever) throw new Error('Timed out'); const p = await ctx.newPage(); await p.goto(u); if (o.openThrow) throw new Error('Timed out waiting for interactive page'); return p; }, close: p => p.close() };
    const exec = async code => { let out = null; await new AF('tabs', 'openTab', 'closeTab', 'console', code)(o.openThrow ? ctx.pages().slice().reverse() : ctx.pages(), env.open, env.close, { log: s => { out = JSON.parse(s); } }); return out; };
    // 실물 repl: 넘긴 tabs 는 호출 시작 때 것 — openThrow 면 호출 안에서 새로 생긴 탭이 앞에 보이게 그때그때 읽는다
    const exec2 = async code => { if (!o.openThrow) return exec(code); let out = null; const tabs = { [Symbol.iterator]: () => ctx.pages().slice().reverse()[Symbol.iterator]() }; await new AF('tabs', 'openTab', 'closeTab', 'console', code)(tabs, env.open, env.close, { log: s => { out = JSON.parse(s); } }); return out; };
    const repl = async (name, code) => { repls.push(name); if (o.cutAt === name && !cuts++) { if (o.cutAfter) await exec2(code); throw new Error('어사이드 응답 없음'); } return exec2(code); };
    let mark = o.mark || null; const marks = []; globalThis.__kanana = undefined;
    const r = await C.runJob(clone(plan), { k: 0.03, repl, titles: TI, markRead: () => mark, markWrite: s => { if (o.markFail) throw new Error('디스크'); mark = { stage: s, at: 't' }; marks.push([s, S.log.filter(k => k === 'save').length]); }, markClear: () => { mark = null; } });
    await new Promise(z => setTimeout(z, 80)); const left = ctx.pages().length, alive = !keep.isClosed(); await ctx.close();
    return { r, S, marks, mark, repls, left, alive };
}
const NEVER = x => !x.S.log.some(k => ['SEND', 'ADD', 'DEL', 'LOGIN'].includes(k));
const tx = (t, after) => ({ op: 'apply', title: t, before: { text: body(t), on: t !== EV }, after: { text: after == null ? body(t).replace('첫 줄이에요', '첫 줄이었어요 🍊') : after, on: t !== EV } });
const og = (t, to) => ({ op: 'apply', title: t, before: { text: body(t), on: t !== EV }, after: { text: body(t), on: to } });
(async () => {
    const br = await chromium.launch({ args: ['--host-resolver-rules=MAP * ~NOTFOUND'] });
    try {
        { const c = await br.newContext(), p = await c.newPage(); let e = ''; try { await p.goto('https://business.kakao.com/'); } catch (x) { e = x.message; } ok('네트워크 막힘(실사이트 못 엶)', /ERR_NAME_NOT_RESOLVED/.test(e)); await c.close(); }
        ok('정본 제목 15개 · 카카오 틀 9개는 없음', TI.length === 15 && new Set(TI).size === 15 && !TI.some(t => /예약 지각|픽업|입금 완료/.test(t)), TI);
        console.log('① 읽기');
        { const x = await scene(br, {}, { op: 'list' }); ok('목록 24줄 = 3쪽 전부 · 켬/끔', x.r.ok && x.r.rows.length === 24 && x.r.rows.filter(y => y.on).length === 15 && x.r.rows[0].title === EV && x.r.rows[0].on === false, x.r); ok('저장·수정 0 · 탭 닫음 · 남의 탭 그대로', x.S.log.every(k => k === 'page') && x.left === 1 && x.alive && !x.S.saves, x.S.log); }
        for (const t of [EV, TI[0], TI[9], SAN]) { const x = await scene(br, {}, { op: 'read', title: t }); ok('read 「' + t.slice(0, 10) + '」 글자까지 · 취소로 닫음', x.r.ok && x.r.text === body(t) && x.r.on === (t !== EV) && x.S.log.filter(k => k === 'edit').length === 1 && x.S.log.filter(k => k === 'cancel').length === 1 && !x.S.saves && NEVER(x) && x.left === 1, [x.r, x.S.log]); }
        { const x = await scene(br, { slow: 150, lateText: 120 }, { op: 'read', title: SAN }); ok('늦게 뜨는 창·늦게 채워지는 글도 기다려 읽음', x.r.ok && x.r.text === body(SAN), x.r); }
        { const x = await scene(br, { openThrow: true }, { op: 'read', title: EV }); ok('첫 열기 시간 초과여도 열린 탭으로 이어 감 · 그 탭 닫음', x.r.ok && x.left === 1, [x.r, x.left]); }
        { const x = await scene(br, { openThrow: true, oldTab: true }, { op: 'read', title: EV }); ok('전부터 있던 같은 주소 탭은 안 쓰고 안 닫음', x.r.ok && x.left === 2, [x.r, x.left]); }
        { const x = await scene(br, { openNever: true, oldTab: true }, { op: 'read', title: EV }); ok('새 탭이 안 생기면 옛 탭을 쓰지 않고 멈춤', x.r.state === 'stopped' && /새 탭/.test(x.r.stop) && x.left === 2 && !x.S.log.length, [x.r, x.left]); }
        { const x = await scene(br, { preForm: true }, tx(EV)); ok('이미 열린 수정 창 = [취소]도 안 누르고 멈춤', /이미 열려/.test(x.r.stop) && !x.S.log.includes('cancel') && !x.S.saves, [x.r, x.S.log]); }
        console.log('② 글 바꾸기·켬끔');
        for (const [n, p] of [['1쪽 글', tx(EV)], ['2쪽 글', tx(SAN)], ['긴 글 600자', tx(TI[2], (TI[2] + '\n' + '가'.repeat(600)).slice(0, 600))]]) { const x = await scene(br, {}, p); ok(n + ': 저장 1번 · 새로 읽어 같음 · 다른 항목 그대로', x.r.ok && x.r.state === 'saved' && x.S.saves === 1 && x.S.items[0].text === p.after.text && x.S.items[0].on === p.before.on && x.S.items.length === 24 && x.S.items.slice(1).every(y => ITEMS().some(z => z.text === y.text && z.on === y.on)), [x.r, x.S.log]); ok(n + ': 표식은 누르기 전 · 토글 0 · 금지 단추 0 · 탭 닫음', JSON.stringify(x.marks) === '[["save",0]]' && !x.S.log.includes('toggle') && NEVER(x) && x.left === 1, [x.marks, x.S.log]); }
        for (const [t, to] of [[EV, true], [SAN, false]]) { const x = await scene(br, { noToast: true }, og(t, to)); ok((to ? '켜기' : '끄기') + ': 글 그대로 · 토글 1번 · 알림이 없어도 다시 읽어 판정', x.r.state === 'saved' && x.S.items[0].on === to && x.S.items[0].text === body(t) && x.S.log.filter(k => k === 'toggle').length === 1, [x.r, x.S.log]); }
        { const x = await scene(br, {}, tx(EV)), y = await scene(br, { items: x.S.items }, { op: 'apply', title: EV, before: tx(EV).after, after: tx(EV).before }); ok('되돌리기 왕복 = 원문 글자까지', y.r.state === 'saved' && y.S.items[0].text === body(EV) && y.S.items[0].on === false); }
        console.log('③ 누르기 전에 멈춤(저장 0)');
        const st = [['로그인 화면 = 아무것도 안 누름', { login: 1 }, /로그인/], ['인증 화면', { human: 1 }, /인증/], ['다른 화면', { wrong: 1 }, /답변 정보 화면이 아니에요/], ['목록이 안 뜸', { blank: 1 }, /안 떴어요/], ['전체 수와 다름', { totalOff: 1 }, /전체/], ['쪽이 안 넘어감', { pageStuck: 1 }, /안 넘어갔/], ['상태를 못 읽는 줄', { noStatus: 1 }, /못 읽은/], ['다른 항목 창', { wrongForm: 1 }, /다른 항목/], ['글 칸 둘', { twoTa: 1 }, /글 칸이 2/], ['한도가 600 아님', { max: 500 }, /한도/], ['저장 단추 둘', { twoSave: 1 }, /저장 단추가 2/], ['저장 꺼짐', { saveOff: 1 }, /꺼져/], ['글이 잘려 들어감', { trimFill: 1 }, /채운 글/], ['제목 같은 줄 둘', { items: [...ITEMS(), ITEMS()[0]] }, /2개/], ['제목 줄 없음', { items: ITEMS().slice(1) }, /0개/]];
        for (const [n, o, re] of st) { const x = await scene(br, o, tx(EV)); ok(n, !x.r.ok && x.r.state === 'stopped' && x.r.pressed === false && re.test(x.r.stop) && !x.S.saves && !x.S.log.includes('save') && !x.marks.length && NEVER(x) && x.left === 1, [x.r, x.S.log, x.left]); if (n.startsWith('로그인')) ok('  need login · 화면 정보 · 물음표 뒤 없음', x.r.need === 'login' && x.r.diag && !/[?=]/.test(x.r.diag.url), x.r); }
        for (const [n, f, re] of [['글이 그 사이 바뀜', i => { i[0].text += '.'; }, /글이 바꾸기 전/], ['켬끔이 그 사이 바뀜', i => { i[0].on = true; }, /켬·끔이/]]) { const it = ITEMS(); f(it); const x = await scene(br, { items: it }, tx(EV)); ok(n + ' = 멈춤 · 창 취소', x.r.state === 'stopped' && re.test(x.r.stop) && !x.S.saves && x.S.log.includes('cancel'), x.r); }
        { const it = ITEMS().map(x => ({ ...x, on: x.text.startsWith(SAN) })); const x = await scene(br, { items: it }, og(SAN, false)); ok('마지막 켜진 항목은 안 끔', /하나뿐/.test(x.r.stop) && !x.S.saves, x.r); }
        { const x = await scene(br, { noToggle: 1 }, og(EV, true)); ok('토글이 안 먹으면 저장 안 함', /켬·끔이 기대/.test(x.r.stop) && !x.S.log.includes('save'), x.r); }
        { const x = await scene(br, { markFail: 1 }, tx(EV)); ok('표식을 못 적으면 안 누름', x.r.state === 'stopped' && !x.S.log.includes('save') && x.left === 1, x.r); }
        { const x = await scene(br, { mark: { stage: 'save', at: 't' } }, tx(EV)); ok('앞 표식이 있으면 화면도 안 엶', x.r.state === 'unknown' && x.r.pressed && !x.repls.length, x.r); }
        { const x = await scene(br, { mark: { stage: 'save', at: 't' } }, { op: 'read', title: EV }); ok('읽기는 표식과 무관', x.r.ok); }
        { const x = await scene(br, { noCancel: 1 }, { op: 'read', title: EV }); ok('취소로 안 닫히면 멈춤 · 탭은 닫음', !x.r.ok && /취소/.test(x.r.stop) && x.left === 1, x.r); }
        const badP = [['모르는 일', { op: 'delete', title: EV }], ['카카오 틀', { op: 'read', title: '예약 지각' }], ['600자 넘음', tx(EV, EV + '\n' + '가'.repeat(600))], ['제목 바꿈', tx(EV, '다른 제목\n글')], ['빈 글', tx(EV, '')], ['끝 빈칸', tx(EV, body(EV) + ' ')], ['그대로', { ...tx(EV), after: tx(EV).before }], ['글·켬끔 같이', { ...tx(EV), after: { text: tx(EV).after.text, on: true } }], ['null', null], ['탭 글자', tx(EV, EV + '\n\ta')]];
        for (const [n, p] of badP) { const x = await scene(br, {}, p); ok('plan 거절: ' + n, x.r.state === 'stopped' && !x.repls.length && /올바르지/.test(x.r.stop), x.r); }
        console.log('④ [저장] 둘레');
        { const x = await scene(br, { saveDialog: '정말?' }, tx(EV)); ok('확인창 = 취소 · 옛 값 확인(same) · 다시 안 누름', x.r.state === 'same' && x.S.saves === 0 && x.S.log.filter(k => k === 'save').length === 1 && x.S.log.includes('DISMISS') && /대화상자/.test(x.r.stop), x.r); }
        { const x = await scene(br, { saveHang: 1 }, tx(EV)); ok('안 닫힘 = 다시 읽어 same', x.r.state === 'same' && x.S.log.filter(k => k === 'save').length === 1 && x.r.closed === false, x.r); }
        { const x = await scene(br, { saveLost: 1, toastMs: 3000 }, tx(EV)); ok('저장됨으로 보여도 값이 옛 값이면 same', x.r.state === 'same' && /수정되었습니다/.test(x.r.toast), x.r); }
        { const x = await scene(br, { saveTrim: 1 }, tx(EV)); ok('저장 뒤 글이 다르면 other', x.r.state === 'other' && !x.r.ok, x.r); }
        { const x = await scene(br, { loginAfter: 1 }, tx(EV)); ok('저장 뒤 못 읽으면 unknown', x.r.state === 'unknown' && x.S.saves === 1, x.r); }
        { const x = await scene(br, { cutAt: 'stSave', cutAfter: true }, tx(EV)); ok('누른 뒤 끊김 = 다시 읽어 saved · 저장 1번뿐', x.r.state === 'saved' && x.S.saves === 1, x.r); }
        { const x = await scene(br, { cutAt: 'stSave' }, tx(EV)); ok('누르기 전 끊김도 다시 안 누름(same)', x.r.state === 'same' && x.S.saves === 0 && x.mark, x.r); }
        { const x = await scene(br, { cutAt: 'stVerify' }, tx(EV)); ok('확인 호출 끊김 = unknown', x.r.state === 'unknown' && x.S.saves === 1, x.r); }
        for (const s of ['stOpen', 'stFill']) { const x = await scene(br, { cutAt: s }, tx(EV)); ok(s + ' 끊김 = 멈춤 · 표식 0', x.r.state === 'stopped' && !x.marks.length && !x.S.saves, x.r); }
        { const m = C.markFile(path.join(T, 'mk')), f = path.join(T, 'mk', 'kanana-pressed.json'); ok('표식 왕복 · 깨진 파일도 「눌렀음」', m.markRead() === null && (m.markWrite('save'), m.markRead().stage === 'save') && (fs.writeFileSync(f, '{'), m.markRead().stage === 'save') && (m.markClear(), m.markRead() === null)); }
        { const src = fs.readFileSync(path.join(__dirname, 'vm', 'kanana-edit.js'), 'utf8'); ok('코드에 발송·채팅·삭제·추가 화면 주소·단추 없음', !/messages|biz-?wallet|\/chats['"`]|'삭제'|'추가하기'|'전송'/.test(src.replace(/^\/\/.*$/mg, '')) && !/password|keyboard/.test(src)); }
    } finally { await br.close(); }

    console.log('⑤ VM 갈래·창구 명령(임시 PostgreSQL)');
    const { PGlite } = require(process.env.PGLITE_PATH), pg = new PGlite(), db = { query: async (q, p) => { const r = await pg.query(q, p); return { rows: r.rows, rowCount: r.affectedRows || r.rows.length }; } };
    await pg.exec(`CREATE TABLE pending_orders(id serial primary key, content text, status text, result jsonb, created_by text, created_by_id int, is_deleted boolean default false, reply_to int, payload jsonb); CREATE TABLE agent_office_config(key text primary key, value jsonb); CREATE TABLE audit_logs(id serial primary key, action text, changes jsonb);`);
    const cfg = async v => { await db.query(`DELETE FROM agent_office_config`); if (v !== undefined) await db.query(`INSERT INTO agent_office_config VALUES('vm_jobs',$1::jsonb)`, [JSON.stringify(v)]); };
    const audits = [], hos = [], M = { pool: db, cfgGet: async k => { const r = await db.query(`SELECT value FROM agent_office_config WHERE key=$1`, [k]); return r.rows.length ? r.rows[0].value : null; }, sleep: async () => { }, who: async () => '클코(창구) · 직원', audit: async (...a) => { audits.push(a); await db.query('INSERT INTO audit_logs(action,changes) VALUES($1,$2::jsonb)', [a[0], JSON.stringify(a[3])]); } };
    const add = async (_p, o, it) => { if (it.what.length > 400 || it.where.length > 400) throw new Error('칸 길이'); hos.push(it); return { ref: 'h' + hos.length }; };
    const OD = (await db.query(`INSERT INTO pending_orders(content,status,created_by,created_by_id) VALUES('카나나 고쳐줘','처리중','직원',5) RETURNING id`)).rows[0].id;
    const J1 = { state: 'read', ok: true, pressed: false, title: EV, text: body(EV), on: false, total: 24, onCount: 15 };
    let nextOut = J1, calls = 0, markNow = false;
    const TT = { claudeCwd: id => { const d = path.join(T, 'vm', String(id)); fs.mkdirSync(d, { recursive: true }); return d; }, heartbeat: async () => { }, clean: (s, n) => String(s || '').slice(0, n), run: async (bin, a, o) => { calls++; if (markNow) fs.writeFileSync(path.join(o.cwd, 'kanana-pressed.json'), '{"stage":"save"}'); TT.plan = JSON.parse(fs.readFileSync(a[1], 'utf8')); return nextOut === 'timeout' ? { timeout: true, out: '', code: null } : { out: 'x\n' + (nextOut === 'garbage' ? '??' : JSON.stringify(nextOut)), code: 0 }; } };
    const vm = async id => { const o = (await db.query(`SELECT * FROM pending_orders WHERE id=$1`, [id])).rows[0], r = await C.vmJob(db, o, TT); await db.query(`UPDATE pending_orders SET status=$2, result=$3::jsonb WHERE id=$1`, [id, r.ok ? '완료' : '오류', JSON.stringify(r.ok ? { answer: r.answer } : { error: r.why })]); return r; };
    await cfg({}); ok('꺼짐 = read·list 안 만듦', (await D.look(M, 'read', OD, '15')).stopped && (await D.look(M, 'list', OD)).stopped);
    await cfg({ kanana: 'true' }); ok('글자 true 도 꺼짐', (await D.look(M, 'list', OD)).stopped);
    await cfg({ kanana: true, c24_option_add: true });
    for (const a of ['16', '예약 지각', '', '산하홍']) { let e = ''; try { await D.look(M, 'read', OD, a); } catch (x) { e = x.message; } ok('read 거절: ' + (a || '빈칸'), /items/.test(e)); }
    let q = await D.look(M, 'read', OD, '15'); const R1 = q.vm_order; ok('read 지시 = [VM] 머리 · payload kanana', q.ok && (await db.query(`SELECT * FROM pending_orders WHERE id=$1`, [R1])).rows.every(x => /^\[VM\] /.test(x.content) && x.payload.job === 'kanana' && x.payload.plan.title === EV && x.reply_to === OD && x.created_by_id === 5), q);
    ok('안 끝난 카나나 일이 있으면 하나 더 안 만듦', (await D.look(M, 'list', OD)).stopped);
    await cfg({ kanana: false }); { const r = await vm(R1); ok('VM 쪽 스위치도 따로 봄 = 스크립트 안 부름', !r.ok && r.noRetry && /꺼져/.test(r.why) && calls === 0); } await cfg({ kanana: true });
    q = await D.look(M, 'read', OD, EV); const R2 = q.vm_order; { const r = await vm(R2), w = await D.wait(M, R2, () => 0); ok('읽은 글이 글자까지 창구로(payload.out)', r.ok && w.ok && w.text === body(EV) && w.on === false && /plan/.test(w.next) && TT.plan.op === 'read', [r, w]); }
    const F = path.join(T, 'n.txt'), NEW = body(EV).replace('첫 줄이에요', '바뀐 줄이에요'); fs.writeFileSync(F, '\uFEFF' + NEW.replace(/\n/g, '\r\n') + '\r\n');
    const P = await D.plan(M, R2, ['text', F]); ok('plan 카드 = 다른 줄 + 전문 + 글자 수 + 대표 확인 글(윈도우 줄바꿈·BOM 정리)', P.ok && P.card.includes('－ - 첫 줄이에요.') && P.card.includes('＋ - 바뀐 줄이에요.') && P.card.includes(NEW) && /\d+\/600자/.test(P.card) && /대표가 글자를 확인/.test(P.card), P);
    ok('plan on = 켜기 카드', /켜기/.test((await D.plan(M, R2, ['on'])).card)); ok('plan off(이미 꺼짐) = 멈춤', (await D.plan(M, R2, ['off'])).stopped);
    for (const bad of [[], ['text'], ['delete'], ['on', 'x']]) { let e = ''; try { await D.plan(M, R2, bad); } catch (x) { e = x.message; } ok('plan 인자 거절 ' + JSON.stringify(bad), /바꿀 것/.test(e)); }
    { let e = ''; try { await D.apply(M, [String(OD), String(R2), 'text', F], Date.now(), add); } catch (x) { e = x.message; } ok('check 없으면 거절', /check/.test(e)); }
    { const r = await D.apply(M, [String(OD), String(R2), '--check', '0123456789', 'text', F], Date.now(), add); ok('check 다르면 멈춤 · 지시 0 · 보관 0', r.stopped && !fs.existsSync(D.BKDIR)); }
    fs.writeFileSync(path.join(T, 'block'), ''); q = await D.apply(M, [String(OD), String(R2), '--check', P.check, 'text', F], Date.UTC(2026, 11, 1), add); const A1 = q.vm_order;
    ok('apply = 원문 보관(글 전문·켬끔) → VM 지시 → 인수인계', q.ok && JSON.parse(fs.readFileSync(path.join(D.BKDIR, q.backup))).text === body(EV) && JSON.parse(fs.readFileSync(path.join(D.BKDIR, q.backup))).on === false && hos.length === 1 && /restore/.test(hos[0].revert) && audits.length === 1, q);
    ok('VM 이 안 끝났으면 verify 안 함', /wait/.test((await D.verify(M, A1, OD, add)).note));
    nextOut = { ok: true, state: 'saved', pressed: true, title: EV, text: NEW, on: false, total: 24 }; markNow = true; { const r = await vm(A1); ok('VM 글 = 저장하고 새로 열어 같은 값', r.ok && /새로 열어 같은 값/.test(r.answer) && TT.plan.op === 'apply' && TT.plan.title === EV && TT.plan.before.text === body(EV) && TT.plan.before.on === false && TT.plan.after.text === NEW && TT.plan.after.on === false, [r, TT.plan]); }
    { const v = await D.verify(M, A1, OD, add), h = hos[hos.length - 1]; ok('verify saved = 인수인계에 전·후 전문 + 「정본 고칠 것」', v.ok && v.state === 'saved' && /정본 고칠 것 = docs\/685/.test(h.left) && /15번/.test(h.left) && h.before.includes(body(EV)) && h.after.includes(NEW), [v, h]); }
    { const n = hos.length, m = audits.length, v = await D.verify(M, A1, OD, add); ok('verify 두 번 = 인수인계·기록 한 줄만', v.ok && v.handover === '이미 적음' && hos.length === n && audits.length === m, v); }
    { let e = ''; try { await D.verify(M, A1, OD + 900, add); } catch (x) { e = x.message; } ok('다른 지시 번호로 verify = 멈춤', /지시 번호/.test(e)); e = ''; try { await D.restore(M, A1, OD + 900, 999999, false, 0, add); } catch (x) { e = x.message; } ok('다른 지시 번호로 restore = 멈춤', /지시 번호/.test(e)); }
    // 전화·줄어듦
    { const w = t => { fs.writeFileSync(F, t); return D.plan(M, R2, ['text', F]); };
      for (const [n, t] of [['하이픈', '010-1234-5678'], ['붙임', '01012345678'], ['점', '010.1234.5678'], ['지역', '064-123-4567']]) { const r = await w(body(EV) + '\n- 문의 ' + t); ok('손님 전화 새로 = 멈춤(' + n + ') · 번호는 가림', r.stopped && /전화번호/.test(r.stops[0]) && !r.stops[0].includes(t), r); }
      for (const t of ['010-6687-4031', '064-805-9181', '주문번호 2026110539641061']) ok('회사 번호·주문번호는 통과 ' + t, (await w(body(EV) + '\n- 문의 ' + t)).ok);
      const r1 = await w(EV); ok('제목 한 줄만 = 🔴 경고(카드에도)', r1.ok && /한 줄만/.test(r1.warnings[0]) && /한 줄만/.test(r1.card), r1); const r2 = await w(EV + '\n- 짧게'); ok('절반 아래 = 🔴 경고', r2.ok && /절반/.test(r2.warnings[0]), r2);
      ok('보통 고침은 경고 0', !(await w(NEW)).warnings); fs.writeFileSync(F, NEW); }
    // 되돌리기
    { let e = ''; try { await D.restore(M, A1, OD, R2, false, 0, add); } catch (x) { e = x.message; } ok('옛 read 로는 되돌리기 거절', /새로 read/.test(e)); }
    nextOut = { ...J1, text: NEW }; markNow = false; q = await D.look(M, 'read', OD, '15'); const R3 = q.vm_order; await vm(R3);
    { nextOut = { ...J1, text: NEW + '!' }; const q2 = await D.look(M, 'read', OD, '15'); await vm(q2.vm_order); const n2 = fs.readdirSync(D.BKDIR).length, r = await D.restore(M, A1, OD, q2.vm_order, true, 0, add); ok('그 뒤 누가 고쳤으면 멈춤 · 지금 글을 돌려줌 · 지시·보관 0', r.stopped && /누가 고쳤/.test(r.stops[0]) && r.now.text === NEW + '!' && fs.readdirSync(D.BKDIR).length === n2, r); const r2 = await D.restore(M, A1, OD, q2.vm_order, false, 0, add, true); ok('--force 보기 = 카드', r2.dry && r2.card.includes(body(EV)), r2); nextOut = { ...J1, text: NEW }; }
    { const d = await D.restore(M, A1, OD, R3, false, 0, add), n0 = (await db.query(`SELECT count(*)::int AS n FROM pending_orders`)).rows[0].n; ok('restore 보기 = 지시 0', d.dry && d.card.includes(body(EV))); const g = await D.restore(M, A1, OD, R3, true, Date.UTC(2026, 11, 2), add), x = (await db.query(`SELECT payload FROM pending_orders WHERE id=$1`, [g.vm_order])).rows[0].payload; ok('restore --go = 옛 글로 되돌리는 apply', g.ok && g.vm_order > n0 - 1 && x.plan.after.text === body(EV) && x.plan.before.text === NEW && x.restore === true, [g, x]);
      nextOut = { ok: false, state: 'stopped', pressed: false, stop: '카카오 로그인 화면이에요', need: 'login', diag: { url: 'a/b' } }; const r = await vm(g.vm_order); ok('로그인 필요 글 · 저장 안 누름 글 · 화면 정보', /카카오 로그인 필요/.test(r.why) && /누르지 않았어요/.test(r.why) && /a\/b/.test(r.why), r); const n1 = hos.length, v = await D.verify(M, g.vm_order, OD, add); ok('멈춘 것 verify = 바뀐 것 없음 · 인수인계 안 적음', !v.ok && v.state === 'stopped' && hos.length === n1, v); }
    { nextOut = { ...J1 }; q = await D.look(M, 'read', OD, '15'); await vm(q.vm_order); ok('이미 옛 값이면 되돌릴 것 없음', (await D.restore(M, A1, OD, q.vm_order, true, 0, add)).nothing); }
    for (const [n, out, mk, re, st] of [['시간 초과(누른 뒤)', 'timeout', true, /눌렀을 수 있어요/, 'unknown'], ['깨진 결과(누르기 전)', 'garbage', false, /누르지 않았어요/, 'stopped'], ['same', { ok: false, state: 'same', pressed: true, stop: '옛 값 그대로' }, true, /옛 값/, 'same'], ['other', { ok: false, state: 'other', pressed: true, stop: '다름', text: 'x', on: false }, true, /다름/, 'other'], ['saved 라는데 글이 다름', { ok: true, state: 'saved', pressed: true, title: EV, text: 'x', on: false, total: 1 }, true, null, 'unknown']]) {
        nextOut = J1; markNow = false; q = await D.look(M, 'read', OD, '15'); await vm(q.vm_order); const p = await D.plan(M, q.vm_order, ['on']), a = await D.apply(M, [String(OD), String(q.vm_order), '--check', p.check, 'on'], Date.now(), add); nextOut = out; markNow = mk; const r = await vm(a.vm_order), v = await D.verify(M, a.vm_order, OD, add); ok('판정: ' + n, (!re || re.test(r.why || '')) && v.state === st && !v.ok, [r, v]);
    }
    { let e = ''; try { await D.wait(M, OD, () => 0); } catch (x) { e = x.message; } ok('카나나 지시가 아니면 거절', /아니에요/.test(e)); }
    { nextOut = J1; markNow = false; q = await D.look(M, 'read', OD, '15'); await vm(q.vm_order); const p = await D.plan(M, q.vm_order, ['on']); await D.look(M, 'list', OD); const n = fs.readdirSync(D.BKDIR).length, r = await D.apply(M, [String(OD), String(q.vm_order), '--check', p.check, 'on'], Date.now(), add); ok('BUSY 면 보관 파일을 안 남김', r.stopped && /이미 대기/.test(r.stops[0]) && fs.readdirSync(D.BKDIR).length === n, r); }
    ok('줄 순서 바뀜·겹친 줄 삭제도 다른 줄로', D.diff('a\nb\nc', 'a\nc\nb').length === 2 && JSON.stringify(D.diff('a\nb\nb', 'a\nb')) === '["－ b"]' && D.diff('a\nb', 'a\nb').length === 0, D.diff('a\nb\nc', 'a\nc\nb'));
    ok('되묻기용 diff', JSON.stringify(D.diff('a\nb', 'a\nc')) === '["－ b","＋ c"]');
    console.log(`결과 ${pass}/${pass + fail}`); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
