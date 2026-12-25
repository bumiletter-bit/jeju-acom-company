// #1447 검증 — scripts/vm/c24-option-add.js 의 금고 칩 기다림(chipWait)만 떼어 가짜 page 로 실행
//   실행: node scripts/verify-1447-vault-wait.js
//   실DB·실화면·실VM·실어사이드·실카페24·네트워크 0 · 서버 기동 0 · 시계도 가짜(wait 가 숫자만 더함 = 1초 안에 끝남)
//   보는 것(#1542 · 최대 30초 · 10초·20초에 칩이 없을 때만 아이디 칸 다시 누름) = 칩이 0초·8초·18초·27초에 뜸 → 뜨는 즉시 진행 · 끝내 안 뜸 → 30초에 빈 값(= 「금고 칩이 안 떴어요(30초 기다림 · 다시 누름 2번 · 화면 …)」 멈춤) + 덤(칸이 이미 참 · 로그인 화면 벗어남 · repl 글자에 실림)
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
    const at = (s, sec) => s.st.clicks.map(c => c[0]);
    const CASES = [[0, 1500, []], [8, 8500, []], [18, 18500, [10]], [27, 27500, [10, 20]]];
    for (const [sec, ms, re] of CASES) {
        console.log('칩이 ' + sec + '초에 뜸');
        const s = scene({ chipAt: sec }); const r = await s.run();
        ok('뜸 · 칩 자리 돌려줌', !!(r.chip && r.chip.x === 255 && r.chip.y === 300), r);
        ok((ms / 1000) + '초에 끝남(뜨는 즉시) · 다시 누른 때 = [' + re + ']', s.st.now === ms && JSON.stringify(at(s)) === JSON.stringify(re) && r.reclicks === re.length && r.waited === Math.max(1, sec), [s.st.now, at(s), r]);
        ok('다시 누를 때는 아이디 칸 자리', s.st.clicks.every(c => c[1] === BOX.x && c[2] === BOX.y), s.st.clicks);
    }
    console.log('칩이 끝내 안 뜸');
    { const s = scene({}); const r = await s.run(); ok('빈 값(칩·참·벗어남 없음) = 멈춤 갈래 · waited 30 · reclicks 2', !r.chip && !r.full && !r.left && r.waited === 30 && r.reclicks === 2, r); ok('30초에 끝남 · 30번 봄 · 10초·20초에 다시 누름', s.st.now === 30000 && s.st.finds === 30 && JSON.stringify(at(s)) === '[10,20]', s.st); }
    console.log('덤');
    { const s = scene({ fullAt: 2 }); const r = await s.run(); ok('칸이 이미 참 → full(칩 안 누름)', r.full === true && !r.chip && s.st.now === 2000, r); }
    { const s = scene({ leaveAt: 3, chipAt: 3 }); const r = await s.run(); ok('로그인 화면을 벗어남 → left(칩 안 찾음)', r.left === true && !r.chip, r); }
    { const AF = Object.getPrototypeOf(async () => { }).constructor; const A = { url: 'x', host: 'h', plan: { cno: 1 }, k: 1 };
      const code = C.codeOf(C.STAGES.stOpen, A).replace(/\r\n/g, '\n'); let syn = ''; try { new AF('tabs', 'openTab', 'closeTab', code); } catch (e) { syn = String(e.message); }
      ok('stOpen repl 글자에 chipWait 가 실림 · 문법 통과', code.includes('const chipWait = async function chipWait(') && syn === '', syn || code.indexOf('chipWait'));
      ok("멈춤 글 = 「금고 칩이 안 떴어요(n초 기다림 · 아이디 칸 다시 누름 n번 · 화면 …)」 · login no_chip · chip_wait 기록", code.includes("stop: '금고 칩이 안 떴어요(' + (cw.waited || 30) + '초 기다림 · 아이디 칸 다시 누름 ' + (cw.reclicks || 0) + '번 · 화면 ' + where + ')', login: 'no_chip', chip_wait:") && !code.includes('10초 기다림') && code.includes('await t.mouse.click(box.x, box.y);\n        const cw = await chipWait('));
      const other = Object.keys(C.STAGES).filter(k => k !== 'stOpen').filter(k => C.codeOf(C.STAGES[k], A).includes('chipWait'));
      ok('다른 단계 글자에는 안 실림', other.length === 0, other); }
    { const src = require('fs').readFileSync(path.join(__dirname, 'vm', 'vm-watch.js'), 'utf8'); ok('VM 지시 글(Claude 몫 두 곳) = 30초 · 10초 기다림 글 없음', (src.match(/30초까지 기다려 보면/g) || []).length === 2 && !/10초까지 기다려 보면|칩이 안 떴어요\(10초/.test(src)); }
    console.log('\n' + pass + '/' + (pass + fail));
    process.exit(fail ? 1 : 0);
})().catch(e => { console.log('ERR', e && e.stack || e); process.exit(1); });
