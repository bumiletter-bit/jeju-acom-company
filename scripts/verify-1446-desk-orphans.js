// #1446 검증 — 나스 창구가 끝난 지시의 프로세스를 남겨 두지 않는지(scripts/desk/orphans.js + launcher.js 연결)
//   🔴 실DB·실나스·실프로세스 0 · 진짜 kill 0 · server.js 안 띄움 · 가짜 /proc 표와 가짜 kill 을 끼워 넣어 돌린다
//   launcher.js 의 runDesk·killTree 는 소스에서 떼어 vm 으로 실행(가짜 spawn 자식) · Windows 길은 그대로인지 소스·실행 둘 다 확인
//   node scripts/verify-1446-desk-orphans.js
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm'), os = require('os');
const { EventEmitter } = require('events');
const { execFileSync } = require('child_process');
const ROOT = path.resolve(__dirname, '..');
const O = require('./desk/orphans');
let pass = 0, fail = 0;
const ok = (n, c, x) => { if (c) pass++; else fail++; console.log((c ? '✅ ' : '❌ ') + n + (!c && x !== undefined ? '  → ' + JSON.stringify(x).slice(0, 400) : '')); };

// ── 가짜 /proc: 표를 바꿔 가며 쓴다 ──
function world(rows) {
    const W = { rows: new Map(), kills: [] };
    const set = rs => { W.rows = new Map(rs.map(r => [r.pid, Object.assign({ uid: 1000, cpu: 0, args: r.comm, sid: r.pgid }, r)])); };
    set(rows);
    W.set = set;
    W.dep = {
        platform: 'linux', pid: 10, pgid: 10, uid: 1000, hz: 100, mode: 'kill', uptime: 0,   // 1~4장 = kill 모드(종전 41개) · 5장 = log 모드
        table: () => new Map([...W.rows].map(([k, v]) => [k, Object.assign({}, v)])),
        kill: (pid, sig) => {
            W.kills.push(pid);
            // 그룹 끄기(-pgid) = 그 그룹 전부 · 낱개 = 그 pid
            if (pid < 0) { for (const [k, v] of [...W.rows]) if (v.pgid === -pid) W.rows.delete(k); } else W.rows.delete(pid);
        },
        setInterval: () => ({ unref() {} }), clearInterval: () => {},
    };
    return W;
}
// 12/11 #4507 꼴: 창구(10) → claude(100 · 그룹 우두머리) → bash(200 · 새 세션 = 그룹 200) → python(201 · 그룹 200)
const BASE = () => [
    { pid: 1, ppid: 0, pgid: 1, comm: 'tini', start: 1 },
    { pid: 9, ppid: 1, pgid: 9, comm: 'node', start: 2, args: 'node scripts/desk/launcher-guard.js' },
    { pid: 10, ppid: 9, pgid: 10, comm: 'node', start: 3, args: 'node scripts/desk/launcher.js' },
    { pid: 100, ppid: 10, pgid: 100, comm: 'claude', start: 50 },
    { pid: 200, ppid: 100, pgid: 200, comm: 'bash', start: 60 },
    { pid: 201, ppid: 200, pgid: 200, comm: 'python3', start: 61, args: 'python3 -' },
];

// ── 1. orphans 기본 ──
{
    const W = world(BASE());
    const T = W.dep.table();
    ok('1-1 descOf = claude 아래 bash·python', JSON.stringify(O.descOf(T, 100).map(p => p.pid).sort()) === '[200,201]');
    const child = { pid: 100, exitCode: null, signalCode: null };
    O.track(child, null, W.dep);
    // claude 가 죽음 → bash 는 tini 밑으로(나무가 끊김)
    W.set(BASE().filter(r => r.pid !== 100).map(r => r.pid === 200 ? Object.assign({}, r, { ppid: 1 }) : r));
    child.exitCode = 137;
    const k = O.reap(child, '#t', W.dep);
    ok('1-2 claude 가 죽은 뒤 reap = 적어 둔 bash 그룹째 끔(-200)', W.kills.includes(-200) && !W.rows.has(200) && !W.rows.has(201), W.kills);
    ok('1-3 창구 자신·감시자·tini 는 안 건드림', W.rows.has(10) && W.rows.has(9) && W.rows.has(1));
    ok('1-4 reap 두 번째는 할 일 없음', O.reap(child, '#t', W.dep).length === 0 && k.length >= 1);
}
{   // pid 재사용 막이: 같은 pid 가 다른 시작 시각이면 안 끔
    const W = world(BASE());
    const child = { pid: 100, exitCode: null, signalCode: null };
    O.track(child, null, W.dep);
    W.set(BASE().filter(r => ![100, 200, 201].includes(r.pid)).concat([{ pid: 200, ppid: 1, pgid: 200, comm: 'bash', start: 999 }]));
    child.exitCode = 0;
    O.reap(child, '#t', W.dep);
    ok('1-5 pid 재사용(시작 시각 다름) = 안 끔', W.kills.length === 0 && W.rows.has(200), W.kills);
}
{   // 켜 둔 창구(살아 있음): 지시 시작 때 있던 것(base)과 셸 아닌 갈래(MCP)는 두고, 그 뒤 생긴 셸 갈래만
    const rows = BASE().concat([{ pid: 300, ppid: 100, pgid: 100, comm: 'node', start: 55, args: 'node mcp-server.js' }]);
    const W = world(rows.filter(r => ![200, 201].includes(r.pid)));
    const child = { pid: 100, exitCode: null, signalCode: null };
    O.track(child, { base: O.baseOf(child, W.dep) }, W.dep);
    // 지시 중: bash·python 생김 + 새 MCP 하나 더(node 갈래)
    W.set(rows.concat([{ pid: 301, ppid: 100, pgid: 100, comm: 'node', start: 70, args: 'node mcp2.js' }]));
    O.reap(child, '#t', W.dep);
    ok('1-6 켜 둔 창구 = 셸 갈래(bash 200)만 끔', W.kills.includes(-200) && !W.rows.has(201), W.kills);
    ok('1-7 켜 둔 창구 = base(MCP 300)·셸 아닌 새 갈래(301)·claude 는 둠', W.rows.has(300) && W.rows.has(301) && W.rows.has(100));
}
{   // killTree 직전 찍기 → 그룹 밖 손자까지
    const W = world(BASE());
    const pre = O.descNow({ pid: 100 }, W.dep);
    ok('1-8 descNow = bash·python', pre.map(p => p.pid).sort().join() === '200,201');
}

// ── 2. launcher.js 에서 killTree·runDesk 를 떼어 실행 ──
const SRC = fs.readFileSync(path.join(ROOT, 'scripts/desk/launcher.js'), 'utf8').replace(/\r\n/g, '\n');   // 작업 폴더는 CRLF(autocrlf) · HEAD 는 LF
function grab(name) {
    const i = SRC.indexOf('function ' + name + '(');
    if (i < 0) throw new Error('못 찾음 ' + name);
    let j = SRC.indexOf('{', i), depth = 0;
    for (; j < SRC.length; j++) { const c = SRC[j]; if (c === '{') depth++; else if (c === '}') { depth--; if (depth === 0) break; } else if (c === '`') { j = SRC.indexOf('`', j + 1); } else if (c === "'" || c === '"') { const q = c; j++; while (SRC[j] !== q) { if (SRC[j] === '\\') j++; j++; } } else if (c === '/' && SRC[j + 1] === '/') { j = SRC.indexOf('\n', j); } }
    return SRC.slice(i, j + 1);
}
function orphWrap(W) {   // runDesk 는 dep 없이 orph.track/reap 을 부르므로 가짜 세상을 덧씌운 orph 를 넣는다
    const m = d => Object.assign({}, W.dep, d || {});
    return { track: (c, o, d) => O.track(c, o, m(d)), reap: (c, w, d) => O.reap(c, w, m(d)), descNow: (c, d) => O.descNow(c, m(d)), killList: (l, d) => O.killList(l, m(d)), killPre: (l, d) => O.killPre(l, m(d)), baseOf: (c, d) => O.baseOf(c, m(d)) };
}
function fakeChild(W, onKill) {
    const ch = new EventEmitter(); ch.pid = 100; ch.exitCode = null; ch.signalCode = null; ch._akmGroup = true;
    ch.stdin = new EventEmitter(); ch.stdin.end = () => {}; ch.stdout = new EventEmitter(); ch.stdout.setEncoding = () => {};
    ch.kill = sig => { if (onKill) onKill(sig); };
    return ch;
}
const claudeDies = W => W.set(BASE().filter(r => r.pid !== 100).map(r => r.pid === 200 ? Object.assign({}, r, { ppid: 1 }) : r));
function ctxFor(W, child, extra) {
    const logs = [];
    const c = Object.assign({
        orph: orphWrap(W), process: { platform: 'linux', kill: W.dep.kill, env: {} }, console, Promise, Object, JSON, Date, String, Number, Error, Map, Set, Math, Array, RegExp,
        setTimeout, clearTimeout, setInterval: () => ({ unref() {} }), clearInterval: () => {},
        fs: { mkdirSync() {}, openSync: () => 99, closeSync() {}, writeSync() {} }, path, LOG_DIR: os.tmpdir(), DESK_DIR: os.tmpdir(), MODEL: 'opus', RUN_TIMEOUT_MS: 30,
        kids: new Map(), kidsSave() {}, log: m => logs.push(m), promptFor: () => 'p', findClaude: () => 'claude',
        spawnG: () => child, spawn: () => ({ on() { return this; } }), ROOT,
        fast: { cliModel: m => m, streamWatcher: () => ({ line() {} }), ctxNote: () => null },
        mover: () => ({ step() {}, out() {}, stop() {}, act: () => ({}) }), appendStep: async () => {}, heartbeat: async () => {}, pool: { query: async () => ({ rows: [] }) },
    }, extra || {});
    c.logs = logs;
    vm.createContext(c);
    vm.runInContext(grab('killTree') + '\n' + grab('runDesk') + '\nthis.killTree = killTree; this.runDesk = runDesk;', c);
    return c;
}
(async () => {
    // 2-1 정상 종료: claude 가 스스로 끝남(Bash 도구 셸은 남음) → finish 에서 reap
    {
        const W = world(BASE()); const ch = fakeChild(W); const C = ctxFor(W, ch);
        const p = C.runDesk({ id: 4507 }, null, {});
        claudeDies(W); ch.exitCode = 0; ch.emit('exit', 0);
        const r = await p;
        ok('2-1 정상 종료 = 남은 bash 그룹 정리(-200)', r.code === 0 && W.kills.includes(-200) && !W.rows.has(201), W.kills);
        ok('2-1b 정리 로그 한 줄(#4507 · #1446)', C.logs.some(l => /^끔 \d+개\(reap\)/.test(l) && /#4507 지시가 끝났는데/.test(l) && /#1446/.test(l)), C.logs);
    }
    // 2-2 오류 길: spawn error → finish → reap(자식이 살아 있다고 보면 셸 갈래만 = bash 갈래)
    {
        const W = world(BASE()); const ch = fakeChild(W); const C = ctxFor(W, ch);
        const p = C.runDesk({ id: 1 }, null, {});
        ch.emit('error', new Error('boom'));
        const r = await p;
        ok('2-2 오류 = 셸 갈래 정리(-200)', r.code === -1 && W.kills.includes(-200), W.kills);
    }
    // 2-3 시간 초과: 타이머가 child.kill() → claude 죽음 → exit → reap
    {
        const W = world(BASE()); let ch;
        ch = fakeChild(W, () => { claudeDies(W); ch.exitCode = null; ch.signalCode = 'SIGTERM'; setImmediate(() => ch.emit('exit', null)); });
        const C = ctxFor(W, ch);
        const r = await C.runDesk({ id: 2 }, null, {});
        ok('2-3 시간 초과 = 로그 「25분을 넘겨 중단」 + bash 그룹 정리', C.logs.some(l => /25분을 넘겨 중단/.test(l)) && W.kills.includes(-200) && !W.rows.has(201), { kills: W.kills, logs: C.logs });
        ok('2-3b 시간 초과 결과 code null(종전 그대로)', r.code === null);
    }
    // 2-4 사람 종료(endWatcher → killTree): 그룹(-100) + 그룹 밖 손자(-200)를 끄기 직전에 찍어 같이 끔
    {
        const W = world(BASE()); const ch = fakeChild(W); const C = ctxFor(W, ch);
        const p = C.runDesk({ id: 3 }, null, {});
        const did = C.killTree(ch, { platform: 'linux', kill: W.dep.kill });
        ok('2-4 killTree = -100 그룹 + -200 그룹(새 세션 셸)', did === true && W.kills.includes(-100) && W.kills.includes(-200) && !W.rows.has(201), W.kills);
        ch.exitCode = 137; ch.emit('exit', null); await p;
        ok('2-4b 사람 종료 뒤 남은 것 0', ![100, 200, 201].some(x => W.rows.has(x)));
    }
    // 2-5 Windows 길 = taskkill /T /F 그대로 · kill·/proc 안 씀
    {
        const W = world(BASE()); const calls = [];
        const C = ctxFor(W, null, { spawn: (cmd, args) => { calls.push([cmd, args.join(' ')]); return { on() { return this; } }; } });
        const ch = fakeChild(W);
        C.killTree(ch, { platform: 'win32', spawn: (cmd, args) => { calls.push([cmd, args.join(' ')]); return { on() { return this; } }; }, kill: W.dep.kill });
        ok('2-5 Windows = taskkill /PID 100 /T /F 한 번 · kill 0', calls.length === 1 && calls[0][0] === 'taskkill' && calls[0][1] === '/PID 100 /T /F' && W.kills.length === 0, { calls, kills: W.kills });
        ok('2-5b orphans 는 win32 에서 아무 일도 안 함', O.track({ pid: 1 }, null, { platform: 'win32' }) === null && O.reap({ pid: 1, _akmTrack: null }, '', { platform: 'win32' }).length === 0 && O.descNow({ pid: 1 }, { platform: 'win32' }).length === 0 && O.sweep({}, {}, { platform: 'win32' }).length === 0);
    }

    // ── 3. 안전망 sweep ──
    {
        let now = 0;
        const rows = () => [
            { pid: 1, ppid: 0, pgid: 1, comm: 'tini', start: 1 },
            { pid: 9, ppid: 1, pgid: 9, comm: 'node', start: 2, args: 'node scripts/desk/launcher-guard.js', cpu: 0 },
            { pid: 10, ppid: 9, pgid: 10, comm: 'node', start: 3, args: 'node scripts/desk/launcher.js', cpu: now / 10 },   // 창구 자신도 바쁨(안 건드려야)
            { pid: 200, ppid: 1, pgid: 200, comm: 'bash', start: 60, cpu: 0 },
            { pid: 201, ppid: 200, pgid: 200, comm: 'python3', start: 61, args: 'python3 -', cpu: now / 10 },   // 1초에 100틱 = 100%
            { pid: 400, ppid: 1, pgid: 400, comm: 'node', start: 80, args: 'node /tmp/w1445/scripts/desk/share-index.js', cpu: now / 10 },   // 예외(색인)
            { pid: 500, ppid: 1, pgid: 500, comm: 'sleep', start: 90, cpu: 0 },   // 부모 잃었지만 CPU 0
            { pid: 600, ppid: 1, pgid: 600, comm: 'python3', start: 95, uid: 0, cpu: now / 10 },   // 다른 계정(root)
            { pid: 700, ppid: 0, pgid: 700, comm: 'node', start: 96, args: 'node - x', cpu: now / 10 },   // docker exec 로 들어온 것(ppid 0)
        ];
        const W = world(rows()); W.dep.now = () => now;
        const state = {};
        let got = [];
        for (let m = 0; m <= 11; m++) { now = m * 60000; W.set(rows().filter(r => W.rows.has(r.pid))); got = got.concat(O.sweep(state, { min: 10, cpu: 50 }, W.dep)); }
        ok('3-1 부모 잃은 python 묶음 = 10분 넘게 CPU → 그룹째 끔(-200)', W.kills.includes(-200) && !W.rows.has(201), W.kills);
        ok('3-2 기록 = top 200 · 10분 이상 · 2개', got.length === 1 && got[0].top === 200 && got[0].hot_min >= 10 && got[0].killed === 2, got);
        ok('3-3 예외(share-index)·CPU 0·다른 계정·docker exec·창구 줄기는 안 끔', [400, 500, 600, 700, 9, 10, 1].every(p => W.rows.has(p)), W.kills);
    }
    {
        let now = 0; const rows = () => [{ pid: 1, ppid: 0, pgid: 1, comm: 'tini', start: 1 }, { pid: 200, ppid: 1, pgid: 200, comm: 'bash', start: 60, cpu: now / 10 }];
        const W = world(rows()); W.dep.now = () => now; const state = {};
        for (let m = 0; m <= 9; m++) { now = m * 60000; W.set(rows()); O.sweep(state, { min: 10, cpu: 50 }, W.dep); }
        ok('3-4 9분째까지는 안 끔', W.kills.length === 0);
        const st2 = {}; for (let m = 0; m <= 11; m++) { now = m * 60000; W.set(rows()); O.sweep(st2, { enabled: false }, W.dep); }
        ok('3-5 설정 enabled:false = 안 끔', W.kills.length === 0);
        const st3 = {}; for (let m = 0; m <= 11; m++) { now = m * 60000; W.set(rows()); O.sweep(st3, { min: 10, cpu: 50, except: ['bash'] }, W.dep); }
        ok('3-6 설정 except 낱말 = 안 끔', W.kills.length === 0);
    }
    {   // CPU 가 중간에 식으면 처음부터 다시 셈
        let now = 0, cpu = 0; const rows = () => [{ pid: 1, ppid: 0, pgid: 1, comm: 'tini', start: 1 }, { pid: 200, ppid: 1, pgid: 200, comm: 'bash', start: 60, cpu }];
        const W = world(rows()); W.dep.now = () => now; const state = {};
        for (let m = 0; m <= 14; m++) { now = m * 60000; if (m !== 6) cpu += 6000; W.set(rows()); O.sweep(state, { min: 10, cpu: 50 }, W.dep); }
        ok('3-7 6분째에 식음 → 14분째(뜨거운 지 8분)까지 안 끔', W.kills.length === 0, W.kills);
    }

    // ── 3b. 점검 반영(워커2): 정당하게 남기는 작업은 reap·sweep 둘 다에서 살아남음 · 도는 지시의 `cmd &` 는 sweep 이 안 건드림 ──
    {   // detached share-index(invoice-find 가 띄움 · 자기 그룹) + 주인 없는 python 이 같이 남은 지시 끝
        const rows = BASE().concat([
            { pid: 210, ppid: 200, pgid: 210, comm: 'node', start: 62, args: 'node scripts/desk/share-index.js' },
            { pid: 211, ppid: 210, pgid: 210, comm: 'node', start: 63, args: 'node worker' },
        ]);
        const W = world(rows); const child = { pid: 100, exitCode: null, signalCode: null };
        O.track(child, null, W.dep);
        W.set(rows.filter(r => r.pid !== 100).map(r => r.pid === 200 ? Object.assign({}, r, { ppid: 1 }) : r)); child.exitCode = 0;
        O.reap(child, '#t', W.dep);
        ok('3b-1 지시 끝: detached share-index(와 그 아래)는 살아남음', W.rows.has(210) && W.rows.has(211) && !W.kills.includes(-210), W.kills);
        ok('3b-2 같은 지시의 주인 없는 python(#4507 꼴)은 꺼짐', !W.rows.has(201), W.kills);
    }
    {   // 「나스 터미널 켜줘」 = setsid nohup bash sessions.sh watch & · tmux 서버 + claude 창 · remote-control
        const rows = BASE().concat([
            { pid: 220, ppid: 200, pgid: 220, comm: 'bash', start: 64, args: 'bash /work/scripts/nas/sessions.sh watch' },
            { pid: 230, ppid: 200, pgid: 230, comm: 'tmux: server', start: 65, args: 'tmux new-session -d -s akm' },
            { pid: 231, ppid: 230, pgid: 231, comm: 'claude', start: 66, args: 'claude' },
            { pid: 232, ppid: 231, pgid: 231, comm: 'node', start: 67, args: 'node scripts/verify-x.js' },
            { pid: 240, ppid: 200, pgid: 240, comm: 'claude', start: 68, args: 'claude remote-control' },
        ]);
        const W = world(rows); const child = { pid: 100, exitCode: null, signalCode: null };
        O.track(child, null, W.dep);
        W.set(rows.filter(r => r.pid !== 100).map(r => [200, 220, 230, 240].includes(r.pid) ? Object.assign({}, r, { ppid: 1 }) : r)); child.exitCode = 0;
        O.reap(child, '#t', W.dep);
        ok('3b-3 지시 끝: sessions.sh·tmux 서버·그 아래 claude 창·검증·remote-control 은 살아남음', [220, 230, 231, 232, 240].every(p => W.rows.has(p)), W.kills);
        ok('3b-4 같은 지시의 python 은 꺼짐', !W.rows.has(201));
        // 그 묶음이 10분 넘게 바빠도 sweep 이 통째로 건너뜀
        let now = 0; W.dep.now = () => now; const state = {};
        const live = () => [...W.rows.values()].map(r => Object.assign({}, r, { cpu: [231, 232, 220].includes(r.pid) ? now / 10 : 0 }));
        for (let m = 0; m <= 12; m++) { now = m * 60000; W.set(live()); O.sweep(state, { min: 10, cpu: 50 }, W.dep); }
        ok('3b-5 sweep: tmux·sessions.sh 묶음은 12분 바빠도 안 끔', [220, 230, 231, 232].every(p => W.rows.has(p)), W.kills);
    }
    {   // 도는 지시가 `ffmpeg &` 로 띄워 부모를 잃은 것 = 지시가 살아 있는 동안 sweep 이 안 끔 → 지시가 끝나면 reap 이 끔
        const rows = BASE().concat([{ pid: 250, ppid: 200, pgid: 200, comm: 'ffmpeg', start: 70, args: 'ffmpeg -i a.mp4 b.mp4' }]);
        const W = world(rows); const child = { pid: 100, exitCode: null, signalCode: null };
        O.track(child, null, W.dep);
        let now = 0; W.dep.now = () => now; const state = {};
        const live = () => rows.filter(r => W.rows.has(r.pid)).map(r => r.pid === 250 ? Object.assign({}, r, { ppid: 1, cpu: now / 10 }) : r);
        for (let m = 0; m <= 12; m++) { now = m * 60000; W.set(live()); O.sweep(state, { min: 10, cpu: 50 }, W.dep); }
        ok('3b-6 살아 있는 지시의 `ffmpeg &` = sweep 이 12분 동안 안 끔', W.rows.has(250) && W.kills.length === 0, W.kills);
        child.exitCode = 0; O.reap(child, '#t', W.dep);
        ok('3b-7 그 지시가 끝나면 reap 이 끔', !W.rows.has(250), W.kills);
        ok('3b-8 reap 뒤 active 목록에서 빠짐', ![...O.active].some(tr => [...tr.seen.values()].some(p => p.pid === 250)));
    }
    {   // 주인 없는 python 은(예외 아님 · 도는 지시 아님) sweep 이 여전히 끔
        let now = 0; const rows = () => [{ pid: 1, ppid: 0, pgid: 1, comm: 'tini', start: 1 }, { pid: 200, ppid: 1, pgid: 200, comm: 'bash', start: 60, args: '/bin/bash -c source snapshot' }, { pid: 201, ppid: 200, pgid: 200, comm: 'python3', start: 61, args: 'python3 -', cpu: now / 10 }];
        const W = world(rows()); W.dep.now = () => now; const state = {};
        for (let m = 0; m <= 11; m++) { now = m * 60000; W.set(rows().filter(r => W.rows.has(r.pid))); O.sweep(state, { min: 10, cpu: 50 }, W.dep); }
        ok('3b-9 #4507 꼴은 sweep 이 여전히 끔(-200)', W.kills.includes(-200) && !W.rows.has(201), W.kills);
    }
    {   // 같은 그룹 안에 예외가 섞이면 그룹째 말고 낱개
        const rows = [{ pid: 1, ppid: 0, pgid: 1, comm: 'tini', start: 1 }, { pid: 200, ppid: 1, pgid: 200, comm: 'bash', start: 60 }, { pid: 205, ppid: 200, pgid: 200, comm: 'node', start: 61, args: 'node share-index.js' }];
        const W = world(rows);
        O.killList([{ pid: 200, start: 60 }, { pid: 205, start: 61 }], W.dep);
        ok('3b-10 그룹에 예외가 섞이면 우두머리만 낱개로(-200 안 씀) · 예외는 살아남음', W.kills.includes(200) && !W.kills.includes(-200) && W.rows.has(205), W.kills);
    }

    // ── 5. log 모드(기본 · 대표 12/13 「무회귀」) = 아무것도 안 끄고 「껐을 것」만 기록 ──
    {
        const W = world(BASE()); const LD = Object.assign({}, W.dep, { mode: undefined, later: f => f() }); const logs = []; LD.log = m => logs.push(m);
        O.setCfg(null);   // 설정 줄 없음 = log
        const child = { pid: 100, exitCode: null, signalCode: null };
        O.track(child, null, LD);
        W.set(BASE().filter(r => r.pid !== 100).map(r => r.pid === 200 ? Object.assign({}, r, { ppid: 1, args: '/bin/bash -c python3 - 홍길동 제주시 어딘가로 010-1234-5678' }) : r)); child.exitCode = 0;
        const n0 = O.pending.length;
        const r = O.reap(child, '#4507', LD);
        ok('5-1 설정 없음 = log: reap 이 kill 0번', W.kills.length === 0 && W.rows.has(200) && W.rows.has(201), W.kills);
        ok('5-2 기록 = would:true · path reap · 왜 · pid·나이·CPU', r.length === 2 && r.every(x => x.would === true && x.path === 'reap' && /#4507 지시가 끝났는데/.test(x.why) && x.pid && 'age_min' in x && 'cpu_s' in x), r);
        ok('5-3 launcher.log 한 줄 「[기록만] 껐을 것」', logs.length === 1 && /^\[기록만\] 껐을 것 2개\(reap\)/.test(logs[0]), logs);
        ok('5-4 인자 글 안 남김(이름·주소·번호 0) · 프로그램 이름만', !/1234|5678|홍길동|제주시/.test(logs[0] + JSON.stringify(O.pending)) && O.pending.slice(-2).map(x => x.args).sort().join() === 'bash,python3 -', { log: logs[0], items: O.pending.slice(-2) });
        ok('5-5 desk_orphan_last 로 갈 목록(pending)에 쌓임', O.pending.length === n0 + 2 && O.pending.slice(-2).every(x => x.would));
        O.pending.splice(0);
        // killTree 의 그룹 밖 손자 = log 면 안 끔 · 종전 그룹 끄기(-100)는 그대로
        const W2 = world(BASE()); const D2 = Object.assign({}, W2.dep, { mode: undefined, log: () => {}, later: f => f() });
        const pre = O.descNow({ pid: 100 }, D2); D2.kill(-100, 'SIGKILL'); const k = O.killPre(pre, D2);
        ok('5-6 killTree 손자: log 면 -200 안 씀 · 기록 2', !W2.kills.includes(-200) && W2.rows.has(201) && k.length === 2 && k[0].path === 'killTree', W2.kills);
        O.pending.splice(0);
        // sweep: log = 안 끄고 묶음마다 한 번만 기록
        let now = 0; const rows = () => [{ pid: 1, ppid: 0, pgid: 1, comm: 'tini', start: 1 }, { pid: 200, ppid: 1, pgid: 200, comm: 'bash', start: 60 }, { pid: 201, ppid: 200, pgid: 200, comm: 'python3', start: 61, cpu: now / 10 }];
        const W3 = world(rows()); const D3 = Object.assign({}, W3.dep, { mode: undefined, now: () => now, log: () => {}, later: f => f() }); const st = {}; let got = [];
        for (let m = 0; m <= 15; m++) { now = m * 60000; W3.set(rows()); got = got.concat(O.sweep(st, { min: 10, cpu: 50 }, D3)); }
        ok('5-7 sweep log: 15분 바빠도 kill 0 · 기록 1번(would)', W3.kills.length === 0 && got.length === 1 && got[0].would === true && got[0].hot_min === 10, { kills: W3.kills, got });
        ok('5-8 sweep 기록 줄 path sweep · 왜 「10분째」', O.pending.length === 2 && O.pending.every(x => x.path === 'sweep' && /10분째/.test(x.why)), O.pending);
        O.pending.splice(0);
        // 설정 mode:'kill' 을 읽으면 실제로 끔
        O.setCfg({ mode: 'kill' });
        const W4 = world(BASE()); const D4 = Object.assign({}, W4.dep, { mode: undefined, log: () => {} }); const c4 = { pid: 100, exitCode: null, signalCode: null };
        O.track(c4, null, D4); W4.set(BASE().filter(r => r.pid !== 100).map(r => r.pid === 200 ? Object.assign({}, r, { ppid: 1 }) : r)); c4.exitCode = 0; O.reap(c4, '#t', D4);
        ok('5-9 설정 mode kill = 실제로 끔(-200)', W4.kills.includes(-200) && !W4.rows.has(201), W4.kills);
        O.setCfg({ enabled: false });
        const c5 = { pid: 100, exitCode: null, signalCode: null };
        ok('5-10 enabled:false = 추적도 안 함(track null · descNow 빈 목록)', O.track(c5, null, D4) === null && O.descNow({ pid: 100 }, D4).length === 0 && O.reap(c5, '#t', D4).length === 0);

        // log 모드 다시 보기: 몇 초 사이 끝난 것(곧 끝날 MCP 등)은 기록 안 함 · reap 은 기다리지 않고 바로 돌아옴
        O.setCfg(null); O.pending.splice(0);
        const W6 = world(BASE()); let queued = null; const logs6 = [];
        const D6 = Object.assign({}, W6.dep, { mode: undefined, log: m => logs6.push(m), later: f => { queued = f; } });
        const c6 = { pid: 100, exitCode: null, signalCode: null };
        O.track(c6, null, D6); W6.set(BASE().filter(r => r.pid !== 100).map(r => r.pid === 200 ? Object.assign({}, r, { ppid: 1 }) : r)); c6.exitCode = 0;
        const r6 = O.reap(c6, '#t', D6);
        ok('5-11 reap 은 바로 돌아옴(다시 보기 전 기록 0)', r6.length === 2 && typeof queued === 'function' && O.pending.length === 0 && logs6.length === 0);
        W6.set(BASE().filter(r => ![100, 201].includes(r.pid)).map(r => r.pid === 200 ? Object.assign({}, r, { ppid: 1 }) : r));   // python 은 그 사이 끝남
        queued();
        ok('5-12 다시 볼 때 살아 있는 것(bash)만 기록 · 끝난 python 은 빠짐', O.pending.length === 1 && O.pending[0].pid === 200 && !('_start' in O.pending[0]) && logs6.length === 1 && W6.kills.length === 0, O.pending);
        O.pending.splice(0);
        ok('5-13 shortName 예', O.shortName('/bin/bash -c "cd /x && python3 - <<EOF"', 'bash') === 'bash' && O.shortName('python3 - 홍길동', 'python3') === 'python3 -' && O.shortName('node /work/scripts/desk/invoice-find.js --addr 제주', 'node') === 'node invoice-find.js' && O.shortName('', 'ffmpeg') === 'ffmpeg');
        O.setCfg(null); O.pending.splice(0);
    }

    // ── 4. launcher.js 연결·Windows 무변경(소스) ──
    {
        const HEAD = execFileSync('git', ['show', 'HEAD:scripts/desk/launcher.js'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 << 20 });
        const winLine = "if ((d.platform || process.platform) === 'win32' && child.pid) (d.spawn || spawn)('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }).on('error', () => { try { child.kill(); } catch (_) { } });";
        ok('4-0 killTree 종전 그룹 끄기(-child.pid) 그대로 · 손자는 killPre(모드 탐) · try 한 겹', /\(d\.kill \|\| process\.kill\)\(-child\.pid, 'SIGKILL'\); try \{ orph\.killPre\(pre, d\); \}/.test(grab('killTree')));
        ok('4-1 killTree 의 Windows 줄 = HEAD 와 글자까지 같음', HEAD.includes(winLine) && SRC.includes(winLine));
        ok('4-2 spawnG 함수 통째 = HEAD 와 같음(Windows 길 무변경)', (() => { const cut = t => { const i = t.indexOf('function spawnG('); return t.slice(i, t.indexOf('\n}\n', i) + 2); }; return cut(HEAD).length > 50 && cut(HEAD) === cut(SRC); })());
        ok('4-3 runDesk: track 1번 · finish 에서 reap(try 한 겹)', /orph\.track\(child\)/.test(grab('runDesk')) && /const finish = r => \{[^\n]*try \{ orph\.reap\(child/.test(grab('runDesk')));
        ok('4-4 runWarm: base 찍고 track · finish 에서 reap', /orph\.track\(w\.child, \{ base: orph\.baseOf\(w\.child\) \}\)/.test(grab('runWarm')) && /try \{ orph\.reap\(w\.child/.test(grab('runWarm')));
        ok('4-5 상주 시작 때 startSweep 1번', (SRC.match(/orph\.startSweep\(/g) || []).length === 1);
        ok('4-6 바뀐 줄 = launcher.js 안에서만 · 종전 줄 삭제 2줄(killTree 그룹 줄 · finish 줄 교체)', (() => { const out = execFileSync('git', ['diff', '--numstat', 'HEAD', '--', 'scripts/desk/launcher.js'], { cwd: ROOT, encoding: 'utf8' }).trim().split(/\s+/); return out[1] === '2'; })());
        const L = require('./desk/launcher.js');
        ok('4-7 launcher.js 를 불러도 상주 시작 안 함(require.main 가드) · 내보내기 그대로', typeof L.recoverOrphans === 'function' && !!L._t1401);
    }
    console.log(`\n${pass}/${pass + fail}`);
    process.exit(fail ? 1 : 0);
})().catch(e => { console.error('멈춤:', e); process.exit(1); });
