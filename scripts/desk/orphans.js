// #1446 나스 창구(리눅스) — 지시가 끝나면 그 지시가 띄운 프로세스를 모두 정리 + 남은 작업 안전망
//   발단(12/11 지시 #4507 · 12/13 총괄 발견): 사람이 채팅을 종료해 창구가 claude 의 프로세스 그룹을 SIGKILL 했는데,
//   claude 의 Bash 도구는 셸을 새 세션(setsid · 다른 프로세스 그룹)으로 띄우므로 그 셸과 셸이 띄운 `python3 -` 는 그룹 끄기에 안 걸려 살아남았다
//   (무한 반복 스크립트 → 이틀 동안 CPU 99.8% · 메모리 2.6GB · 나스 여유가 줄어 다른 작업이 메모리 부족으로 죽음).
//   claude 가 죽으면 손자들은 tini(pid 1) 밑으로 옮겨 가 나무가 끊긴다 → 돌고 있는 동안 몇 초마다 그 아래 프로세스(pid + 시작 시각)를 적어 두고,
//   끝날 때(정상·오류·시간 초과·사람 종료 모두) 적어 둔 것 중 아직 살아 있는 것을 끈다.
//   안전망(sweep) = tini 밑으로 떨어진(부모 잃은) 창구 계정 프로세스 묶음이 N분 넘게 CPU 를 쓰면 끄고 기록(설정 desk_orphan_last).
//   🔴 Windows = 아무 일도 안 함(taskkill /T 가 트리를 끔 · 종전 그대로) · 모든 함수는 dep 로 /proc·kill·시각을 바꿔 끼워 시험한다(verify-1446-desk-orphans.js)
'use strict';
const fs = require('fs');

const isLinux = d => ((d && d.platform) || process.platform) !== 'win32';
const keyOf = p => p.pid + ':' + p.start;
// 일부러 뒤에 남기는 정당한 작업 = 지시가 끝나도·부모를 잃어도 안 끈다(그 아래까지) · 판정은 명령줄(args) · 없으면 comm
//   share-index.js = invoice-find·share-find·ship-status 가 detached 로 띄우는 색인 갱신 · sessions.sh·tmux·remote-control = 「나스 터미널 켜줘」 세션 · memory-sync · handover · 창구 자신·감시자·tini
const DEF = { enabled: true, min: 10, cpu: 50, except: [] };
const EXCEPT_RE = [/share-index\.js/, /handover\.js/, /launcher(-guard)?\.js/, /\btini\b/, /akkome-entry/, /sessions\.sh/, /\btmux\b/, /remote-control/, /memory-sync/];
const exList = extra => EXCEPT_RE.concat((Array.isArray(extra) ? extra : []).filter(x => typeof x === 'string' && x).map(x => new RegExp(x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))));
const isEx = (p, ex) => !!p && ex.some(re => re.test(p.args || p.comm || ''));
// p 또는 그 조상(지금 표 기준 · pid 1 전까지) 중 예외가 있나
function underEx(T, p, ex, stop) { for (let x = p, i = 0; x && x.pid > 1 && x.pid !== stop && i < 64; x = T.get(x.ppid), i++) if (isEx(x, ex)) return true; return false; }   // stop = 창구 자신(그 위 감시자·창구는 예외라도 보지 않음)
const active = new Set();   // 지금 따라다니는 지시들(track ~ reap) — sweep 이 그 지시의 프로세스(`cmd &` 등)는 건드리지 않게
const SHELL_RE = /^(bash|sh|dash|zsh)$/;   // claude Bash 도구가 띄우는 셸

// /proc 표 → Map pid → { pid, ppid, pgid, sid, comm, start(틱), cpu(utime+stime 틱), uid, args }
function table(dep) {
    const d = dep || {};
    if (d.table) return d.table();
    const out = new Map();
    let ids; try { ids = fs.readdirSync('/proc').filter(x => /^\d+$/.test(x)); } catch (_) { return out; }
    for (const id of ids) {
        let s; try { s = fs.readFileSync(`/proc/${id}/stat`, 'utf8'); } catch (_) { continue; }
        const a = s.indexOf('('), b = s.lastIndexOf(')'); if (a < 0 || b < a) continue;
        const r = s.slice(b + 2).split(' ');   // r[1]=ppid(4) r[2]=pgrp(5) r[3]=session(6) r[11]=utime(14) r[12]=stime(15) r[19]=starttime(22)
        let uid = null; try { const m = /^Uid:\s+(\d+)/m.exec(fs.readFileSync(`/proc/${id}/status`, 'utf8')); uid = m ? Number(m[1]) : null; } catch (_) { /* 끝남 */ }
        let args = ''; try { args = fs.readFileSync(`/proc/${id}/cmdline`, 'utf8').replace(/\0/g, ' ').trim(); } catch (_) { /* 끝남 */ }
        out.set(Number(id), { pid: Number(id), ppid: Number(r[1]), pgid: Number(r[2]), sid: Number(r[3]), comm: s.slice(a + 1, b), start: Number(r[19]), cpu: Number(r[11]) + Number(r[12]), uid, args });
    }
    return out;
}
// root 아래 전부(root 빼고)
function descOf(T, root) {
    const by = new Map(); for (const p of T.values()) { if (!by.has(p.ppid)) by.set(p.ppid, []); by.get(p.ppid).push(p); }
    const out = [], stack = [root], seen = new Set([root]);
    while (stack.length) { const x = stack.pop(); for (const c of by.get(x) || []) if (!seen.has(c.pid)) { seen.add(c.pid); out.push(c); stack.push(c.pid); } }
    return out;
}
// ── 모드(대표 12/13 「무회귀 · 더 꼬이면 안 됨」) = 설정 desk_orphan.mode : 'log'(기본 · 설정 줄이 없어도) = 아무것도 안 끄고 「껐을 것」만 기록 / 'kill' = 실제로 끔
//   enabled:false = 완전 끔(추적도 안 함) · 설정은 상주 창구가 startSweep 에서 읽어 setCfg 로 넣음(기동 직후 읽기 전 = log)
let CFG = null;
function setCfg(c) { CFG = c && typeof c === 'object' ? c : {}; }
const cfgNow = d => Object.assign({}, DEF, CFG || {}, (d && d.cfg) || {});
const modeOf = d => ((d && d.mode) || cfgNow(d).mode) === 'kill' ? 'kill' : 'log';
const offNow = d => cfgNow(d).enabled === false;
// 기록 줄(손님 번호 꼴은 가림) · 모인 것은 startSweep 이 1분마다 desk_orphan_last 로 · log 는 바로 한 줄
const mask = s => String(s || '').replace(/01\d[-\s.]?\d{3,4}[-\s.]?\d{4}/g, '01x-****-****').replace(/\d{9,}/g, m => m.slice(0, 3) + '*'.repeat(m.length - 3));
// 기록에는 프로그램 이름 + 스크립트 파일 이름만(인자 글 = 손님 이름·주소가 섞일 수 있어 안 남김) · 예 「bash」「python3 -」「node invoice-find.js」
function shortName(args, comm) {
    const t = String(args || '').trim().split(/\s+/).filter(Boolean);
    if (!t.length) return String(comm || '').slice(0, 40);
    const base = x => x.split('/').pop().slice(0, 40);
    const prog = base(t[0]);
    let sc = null;   // 프로그램 바로 뒤 첫 자리만(앞의 옵션은 건너뜀 · -c/-e 뒤 명령 글은 안 봄)
    for (const x of t.slice(1)) { if (x === '-' || /\.(js|mjs|cjs|py|sh)$/.test(x)) { sc = x; break; } if (/^-/.test(x) && !/^-[ce]$/.test(x)) continue; break; }
    return sc ? prog + ' ' + (sc === '-' ? '-' : base(sc)) : prog;
}
const pending = [];
// log 모드 = 몇 초 뒤 다시 보고 그때도 살아 있는 것만 기록(곧 끝날 MCP 등 헛기록 막이 · resolve 를 막지 않게 타이머 unref)
const RECHECK_MS = 5000;
function note(items, d) {
    if (!items.length) return;
    if (items[0].would && !(d && d._rechecked)) {
        const later = (d && d.later) || (f => { const t = setTimeout(f, RECHECK_MS); if (t && t.unref) t.unref(); });
        later(() => {
            try {
                const T = table(d);
                const still = items.filter(x => { const c = T.get(x.pid); return c && c.start === x._start; });
                note(still, Object.assign({}, d, { _rechecked: true }));
            } catch (_) { /* 무시 */ }
        });
        return;
    }
    items = items.map(x => { const y = Object.assign({}, x); delete y._start; return y; });
    for (const it of items) pending.push(it);
    if (pending.length > 200) pending.splice(0, pending.length - 200);
    const L = (d && d.log) || logFn; if (!L) return;
    const w = items[0].would;
    try { L(`${w ? '[기록만] 껐을 것' : '끔'} ${items.length}개(${items[0].path}) — ${items.map(x => `${x.comm}:${x.pid}(${x.age_min}분 · CPU ${x.cpu_s}초 · ${x.why}) ${x.args}`).join(' | ').slice(0, 1500)} #1446`); } catch (_) { /* 무시 */ }
}
let logFn = null;
// 적어 둔 프로세스 중 아직 살아 있는 것(같은 pid·같은 시작 시각 = pid 재사용 막이)을 끈다(kill 모드) · 스스로 그룹 우두머리(setsid 셸)면 그룹째 · log 모드 = 끄지 않고 대상만 돌려줌(would)
//   d.path = 어느 길(reap·sweep·killTree) · d.why = 왜 대상인지
function killList(list, dep) {
    const d = dep || {}; const K = d.kill || process.kill; const T = table(d); const self = d.pid || process.pid; const ex = exList(d.except);
    const selfP = T.get(self); const selfPg = d.pgid != null ? d.pgid : (selfP ? selfP.pgid : -1);
    const would = modeOf(d) !== 'kill'; const hz = Number(d.hz) || 100; const up = d.uptime != null ? Number(d.uptime) : uptime();
    const done = [], seen = new Set();
    const rec = (cur, how) => ({ pid: cur.pid, _start: cur.start, comm: cur.comm, args: mask(shortName(cur.args, cur.comm)), age_min: up ? Math.max(0, Math.round((up - cur.start / hz) / 60)) : null, cpu_s: Math.round((cur.cpu || 0) / hz), path: d.path || 'reap', why: d.why || '', would, how });
    for (const p of list) {
        const cur = T.get(p.pid); if (!cur || cur.start !== p.start || cur.pid === self || seen.has(cur.pid)) continue;
        seen.add(cur.pid);
        if (underEx(T, cur, ex, self)) continue;   // 정당하게 남기는 작업과 그 아래(색인 갱신 · 나스 터미널 세션)
        const mixed = cur.pgid === cur.pid && [...T.values()].some(q => q.pgid === cur.pid && q.pid !== cur.pid && underEx(T, q, ex, self));   // 그룹 안에 예외가 섞였으면 그룹째 말고 낱개
        const grp = !mixed && cur.pgid === cur.pid && cur.pgid !== selfPg;
        if (would) { done.push(rec(cur, grp ? 'group' : 'one')); continue; }
        try { K(grp ? -cur.pid : cur.pid, 'SIGKILL'); done.push(rec(cur, grp ? 'group' : 'one')); } catch (_) { /* 이미 끝남 */ }
    }
    return done;
}
function uptime() { try { return Number(String(fs.readFileSync('/proc/uptime', 'utf8')).split(' ')[0]) || 0; } catch (_) { return 0; } }
// 지금 child 아래 프로세스 목록(끄기 직전에 찍어 두는 용도 · killTree)
function descNow(child, dep) {
    const d = dep || {}; if (!isLinux(d) || !child || !child.pid || offNow(d)) return [];
    try { return descOf(table(d), child.pid).map(p => ({ pid: p.pid, start: p.start, pgid: p.pgid, comm: p.comm })); } catch (_) { return []; }
}
const baseOf = descNow;   // 켜 둔 창구(warm)의 지시 시작 때 이미 있던 것(MCP 등) = 끄지 않을 목록
// killTree 가 그룹을 끈 뒤 = 그룹 밖으로 빠진 손자(끄기 직전에 찍은 것) · 모드를 탐(종전 그룹 끄기는 killTree 가 그대로)
function killPre(pre, dep) {
    const d = Object.assign({}, dep || {}, { path: 'killTree', why: '사람 종료·시간 초과로 창구를 끌 때 그룹 밖에 남은 손자' });
    if (!isLinux(d) || offNow(d) || !pre.length) return [];
    const r = killList(pre, d); note(r, d); return r;
}
// child 를 따라다니며 그 아래 프로세스를 모아 둔다(base 에 있던 것은 빼고) · 끝나면 reap
function track(child, opt, dep) {
    const d = dep || {}; if (!isLinux(d) || !child || !child.pid || offNow(d)) return null;
    if (child._akmTrack) { try { child._akmTrack.stop(); } catch (_) { /* 무시 */ } }
    const base = new Set(((opt && opt.base) || []).map(keyOf));
    const seen = new Map();
    const grab = () => {   // 갈래(branch) = 그 프로세스가 child 의 어느 직속 자식 밑인지(셸 갈래인지 · 켜 둔 창구의 MCP 등과 가름)
        try {
            const T = table(d);
            for (const p of descOf(T, child.pid)) {   // (예외 판정은 끌 때 지금 표로 = killList)
                const k = keyOf(p); if (base.has(k)) continue;
                let b = p; for (let i = 0; i < 64 && b && b.ppid !== child.pid; i++) b = T.get(b.ppid);
                const old = seen.get(k);
                seen.set(k, { pid: p.pid, start: p.start, comm: p.comm, shell: old ? old.shell : !!(b && SHELL_RE.test(b.comm)) });
            }
        } catch (_) { /* 무시 */ }
    };
    grab();
    const t = (d.setInterval || setInterval)(grab, d.ms || 3000); if (t && t.unref) t.unref();
    const tr = { seen, base, grab, stop: () => { (d.clearInterval || clearInterval)(t); active.delete(tr); } };
    active.add(tr);
    child._akmTrack = tr;
    return tr;
}
// 지시가 끝났을 때 — 모아 둔 것 중 살아 있는 것을 끈다(log 모드 = 기록만) · child 가 끝났으면(지시마다 켠 창구) 전부 · child 가 살아 있으면(켜 둔 창구) base 밖의 셸 갈래만(MCP 같은 정당한 자식은 둠)
function reap(child, why, dep) {
    const d = dep || {}; if (!isLinux(d) || !child) return [];
    const tr = child._akmTrack; if (!tr) return [];
    child._akmTrack = null;
    const alive = child.exitCode == null && child.signalCode == null;
    tr.grab(); tr.stop();
    const done = killList([...tr.seen.values()].filter(p => !alive || p.shell), Object.assign({}, d, { path: 'reap', why: `${why || ''} 지시가 끝났는데 남은 ${alive ? '셸 갈래' : '자식'}` }));
    note(done, d);
    return done;
}

// ── 안전망: tini(pid 1) 밑으로 떨어진 창구 계정 프로세스 묶음이 N분 넘게 CPU 를 쓰면 끈다(log 모드 = 묶음마다 한 번 기록만) ──
// state = { prev: Map(top 키 → { cpu, at, hotSince }), told: Set } · cfg = DEF 꼴 · 돌려주는 값 = 끈(또는 껐을) 묶음 목록
function sweep(state, cfg, dep) {
    const d = dep || {}; if (!isLinux(d)) return [];
    const c = Object.assign({}, DEF, cfg || {}); if (c.enabled === false) return [];
    const T = table(d); const now = (d.now || Date.now)(); const self = d.pid || process.pid;
    // uid = 창구 계정만(getuid 가 없는 OS = null → 계정 거르기 없이 · 리눅스에선 늘 있음) · hz = CLK_TCK(리눅스 기본 100 · CPU 틱 → 초 · 정확하지 않아도 50% 문턱엔 충분)
    const uid = d.uid != null ? d.uid : (typeof process.getuid === 'function' ? process.getuid() : null);
    const hz = Number(d.hz) || 100;
    const ex = exList(c.except);
    const busy = new Set(); for (const tr of (d.active || active)) for (const p of tr.seen.values()) busy.add(keyOf(p));
    const prev = state.prev || (state.prev = new Map()); const told = state.told || (state.told = new Set()); const next = new Map(); const out = [];
    for (const top of T.values()) {
        if (top.ppid !== 1 || top.pid === self || top.pid === 1) continue;   // 부모 잃은 묶음의 맨 위만
        if (uid != null && top.uid !== uid) continue;
        const tree = [top].concat(descOf(T, top.pid));
        if (tree.some(p => p.pid === self)) continue;   // 창구 자신·감시자 줄기
        if (tree.some(p => isEx(p, ex))) continue;   // 정당한 긴 작업이 든 묶음은 통째로 건너뜀(색인 갱신·hand-off·나스 터미널 tmux 세션) · 설정 except
        if (tree.some(p => busy.has(keyOf(p)))) continue;   // 지금 도는 지시가 띄운 것(`cmd &` 등) = 그 지시가 끝날 때 reap 몫
        const k = keyOf(top), cpu = tree.reduce((s, p) => s + (p.cpu || 0), 0), pv = prev.get(k);
        let hotSince = null;
        if (pv && now > pv.at) { const pct = ((cpu - pv.cpu) / hz) / ((now - pv.at) / 1000) * 100; if (pct >= c.cpu) hotSince = pv.hotSince || pv.at; }
        next.set(k, { cpu, at: now, hotSince });
        if (hotSince && now - hotSince >= c.min * 60000 && !told.has(k)) {
            const hm = Math.round((now - hotSince) / 60000);
            const done = killList(tree.map(p => ({ pid: p.pid, start: p.start })), Object.assign({}, d, { except: c.except, mode: d.mode || c.mode, path: 'sweep', why: `부모 잃은 묶음이 ${hm}분째 CPU ${c.cpu}% 넘음` }));
            if (done.length) {
                note(done, d);
                out.push({ top: top.pid, comm: top.comm, args: mask(shortName(top.args, top.comm)), hot_min: hm, killed: done.length, would: done[0].would });
                if (done[0].would) told.add(k); else next.delete(k);   // log 모드 = 같은 묶음은 한 번만 기록
            }
        }
    }
    for (const k of [...told]) if (!next.has(k)) told.delete(k);
    state.prev = next;
    return out;
}
// 상주 창구에서 1분마다 sweep · 설정 agent_office_config 'desk_orphan' {enabled, mode('log'|'kill' · 기본 log), min, cpu, except[]}(시작 때 + 10분마다 다시 읽음 · 없으면 기본)
//   기록 = launcher.log 한 줄 + 설정 desk_orphan_last {at, mode, items(최근 50 · reap·sweep·killTree 모두 · would:true = 기록만), notified:false}
function startSweep(o) {
    if (!isLinux(o)) return null;
    logFn = o.log;
    const state = {}; let cfgAt = 0;
    const load = async () => { cfgAt = Date.now(); try { setCfg((await o.cfgGet('desk_orphan')) || {}); } catch (_) { if (!CFG) setCfg({}); } };
    load();
    const t = setInterval(async () => {
        try {
            if (Date.now() - cfgAt > 600000) await load();
            const c = cfgNow();
            if (c.enabled !== false) sweep(state, c, Object.assign({ log: o.log }, o.dep || {}));
            if (!pending.length) return;
            const items = pending.splice(0, pending.length).slice(-50);
            try { await o.cfgSet('desk_orphan_last', { at: new Date().toISOString(), mode: modeOf(), items, notified: false }); } catch (e) { o.log('남은 작업 기록 실패(무시): ' + e.message); }
        } catch (e) { o.log('남은 작업 확인 실패(무시): ' + e.message); }
    }, o.ms || 60000);
    if (t.unref) t.unref();
    return { stop: () => clearInterval(t), state };
}

module.exports = { shortName, table, descOf, killList, killPre, descNow, baseOf, track, reap, sweep, startSweep, setCfg, mask, pending, DEF, EXCEPT_RE, active };
