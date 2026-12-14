// #1447 검증 — scripts/vm/c24-option-add.js 의 금고 칩 기다림(chipWait)만 떼어 가짜 page 로 실행
//   실행: node scripts/verify-1447-vault-wait.js
//   실DB·실화면·실VM·실어사이드·실카페24·네트워크 0 · 서버 기동 0 · 시계도 가짜(wait 가 숫자만 더함 = 1초 안에 끝남)
//   보는 것 = ①칩이 바로 뜸 → 뜸 ②8초에 뜸 → 뜸(그 사이 아이디 칸 한 번 더 누름) ③안 뜸 → 10초에 빈 값(= 「금고 칩이 안 떴어요(10초 기다림)」 멈춤) + 덤(칸이 이미 참 · 로그인 화면 벗어남 · repl 글자에 실림)
'use strict';
const path = require('path');
const C = require(path.join(__dirname, 'vm', 'c24-option-add.js'));
let pass = 0, fail = 0; const ok = (n, c, x) => { c ? pass++ : fail++; console.log((c ? '  ✅ ' : '  ❌ ') + n + (c || x === undefined ? '' : '  → ' + JSON.stringify(x).slice(0, 300))); };
const BOX = { l: 100, t: 200, b: 240, x: 250, y: 220 };
// 가짜 page: chipAt(초) 부터 칩이 보임(null = 끝까지 안 뜸) · fullAt 부터 칸이 참 · leaveAt 부터 로그인 화면이 아님
function scene(o) {
    const st = { now: 0, clicks: [], finds: 0 };
    const t = { evaluate: async () => { st.finds++; return o.chipAt != null && st.now >= o.chipAt * 1000 ? { x: BOX.l + 155, y: 300 } : null; }, mouse: { click: async (x, y) => { st.clicks.push([Math.round(st.now / 1000), x, y]); } } };
    const wait = async ms => { st.now += ms; };
    const filled = async () => o.fullAt != null && st.now >= o.fullAt * 1000;
    const onLogin = () => !(o.leaveAt != null && st.now >= o.leaveAt * 1000);
    return { st, run: () => C.chipWait(t, BOX, wait, filled, onLogin) };
}
(async () => {
    console.log('① 칩이 바로 뜸(0초)');
    { const s = scene({ chipAt: 0 }); const r = await s.run(); ok('뜸 · 칩 자리 돌려줌', !!(r.chip && r.chip.x === 255 && r.chip.y === 300), r); ok('1.5초 안에 끝남 · 아이디 칸 다시 안 누름', s.st.now === 1500 && s.st.clicks.length === 0, s.st); }
    console.log('② 칩이 8초에 뜸');
    { const s = scene({ chipAt: 8 }); const r = await s.run(); ok('뜸(종전 3초 기다림이면 멈췄을 경우)', !!r.chip, r); ok('8.5초에 끝남 · 5초째 아이디 칸을 한 번만 더 누름(칸 자리)', s.st.now === 8500 && s.st.clicks.length === 1 && s.st.clicks[0][0] === 5 && s.st.clicks[0][1] === BOX.x && s.st.clicks[0][2] === BOX.y, s.st); }
    console.log('③ 칩이 안 뜸');
    { const s = scene({}); const r = await s.run(); ok('빈 값(칩·참·벗어남 모두 없음) = 멈춤 갈래', !r.chip && !r.full && !r.left, r); ok('10초에 끝남 · 10번 봄 · 다시 누름 1번', s.st.now === 10000 && s.st.finds === 10 && s.st.clicks.length === 1, s.st); }
    console.log('④ 덤');
    { const s = scene({ fullAt: 2 }); const r = await s.run(); ok('칸이 이미 참 → full(칩 안 누름)', r.full === true && !r.chip && s.st.now === 2000, r); }
    { const s = scene({ leaveAt: 3, chipAt: 3 }); const r = await s.run(); ok('로그인 화면을 벗어남 → left(칩 안 찾음)', r.left === true && !r.chip, r); }
    { const AF = Object.getPrototypeOf(async () => { }).constructor; const A = { url: 'x', host: 'h', plan: { cno: 1 }, k: 1 };
      const code = C.codeOf(C.STAGES.stOpen, A); let syn = ''; try { new AF('tabs', 'openTab', 'closeTab', code); } catch (e) { syn = String(e.message); }
      ok('stOpen repl 글자에 chipWait 가 실림 · 문법 통과', code.includes('const chipWait = async function chipWait(') && syn === '', syn || code.indexOf('chipWait'));
      ok('멈춤 글 = 「금고 칩이 안 떴어요(10초 기다림)」 · login no_chip 그대로 · 고정 3초 기다림 없음', code.includes("stop: '금고 칩이 안 떴어요(10초 기다림)', login: 'no_chip'") && !code.includes('await t.mouse.click(box.x, box.y); await wait(3000)') && code.includes('await t.mouse.click(box.x, box.y);\n        const cw = await chipWait('));   /* 화면 읽기 다시 보기의 wait(3000) 은 다른 줄 = 그대로 */
      const other = Object.keys(C.STAGES).filter(k => k !== 'stOpen').filter(k => C.codeOf(C.STAGES[k], A).includes('chipWait'));
      ok('다른 단계 글자에는 안 실림', other.length === 0, other); }
    console.log('\n' + pass + '/' + (pass + fail));
    process.exit(fail ? 1 : 0);
})().catch(e => { console.log('ERR', e && e.stack || e); process.exit(1); });
