// #1334-H 나스 컨테이너(akkome-desk) 안에서 배포할 때만 쓰는 것 — 노트북(Windows)에서는 isNas() 가 거짓이라 아무 일도 하지 않는다
//   창구 자리 = /work(대기 프로그램이 도는 사본 · 여기서 코딩하지 않음) · 코딩 자리 = ~/dev/jeju(나스 터미널 · docs/914/sessions.sh) · 배포 백업 자리 = ~/db-backup(매일 백업 /share-db·직원 공유 밖)
'use strict';
const fs = require('fs'), os = require('os'), path = require('path');
const DESK = '/work', KEEP = 10;
function isNas(d) { const x = d || {}; return (x.platform || process.platform) === 'linux' && (x.exists || fs.existsSync)(path.posix.join(DESK, 'scripts/desk/launcher.js')); }
const nasBackupDir = home => path.posix.join(home || os.homedir(), 'db-backup');
// 창구(/work)가 켜져 있는 동안 메모리에 올라가 있는 파일 — 바뀌면 창구를 다시 켜야 새 코드가 돈다(respond·q 등은 지시마다 새로 떠서 필요 없음)
const LIVE = ['launcher.js', 'fast.js', 'get.js', '_db.js', 'trust-desk.js', 'scratch-clean.js', 'remember.js'].map(f => 'scripts/desk/' + f), GUARD = 'scripts/desk/launcher-guard.js';
function restartNeed(files) { const l = files.filter(f => LIVE.includes(f)); return { live: l, guard: files.includes(GUARD) }; }
const RESTART_LINES = ['① 돌던 지시가 0 인지(idle 이어야 함): cd /work && node scripts/desk/q.js "SELECT value->>\'state\' AS st FROM agent_office_config WHERE key=\'desk_heartbeat\'"',
    '② idle 이면 대기 프로그램만 끔(감시자가 약 5초 뒤 새 코드로 다시 켬): pkill -TERM -f "node /work/scripts/desk/launcher[.]js$"',
    '③ 다시 켜졌는지: tail -3 ~/.akkome/launcher.log'];
// 배포 중 표시 — sessions.sh 가 이것을 보고 「노트북 켜짐 → 저절로 끔」을 미룬다(끝나거나 실패하면 지움 · 30분 넘거나 pid 가 없으면 무시)
const markFile = home => path.join(home || os.homedir(), '.akkome', 'deploy-running.json');
function markOn(dep) {
    const d = dep || {}, f = d.file || markFile(), P = d.process || process;
    try { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify({ pid: P.pid, at: new Date().toISOString() })); } catch (e) { return () => { }; }
    const off = () => { try { const j = JSON.parse(fs.readFileSync(f, 'utf8')); if (Number(j.pid) === Number(P.pid)) fs.unlinkSync(f); } catch (e) { /* 이미 없음 */ } };
    P.on('exit', off);   // 신호 처리기는 달지 않는다 — execSync 중에는 처리기가 안 돌아 「멈춘 줄 알았는데 태그·푸시까지」 가 버린다(달지 않으면 그 자리에서 죽음 · 남은 표시는 pid·30분 판정이 무시)
    return off;
}
// 배포 백업은 최근 KEEP 개만(이 폴더의 backup_v<버전>_<날짜>.sql 만 셈 · 같은 이름 꼴로 손으로 만든 것도 그 10개에 들어감 · 다른 이름(daily·복원전 등)은 안 건드림)
function pruneBackups(dir, dep) {
    const F = (dep && dep.fs) || fs, gone = [];
    let l = []; try { l = F.readdirSync(dir).filter(f => /^backup_v\d[^/\\]*_\d{8}\.sql$/.test(f)).map(f => ({ f, m: F.statSync(path.join(dir, f)).mtimeMs })).sort((a, b) => b.m - a.m); } catch (e) { return gone; }
    for (const x of l.slice(KEEP)) { try { F.unlinkSync(path.join(dir, x.f)); gone.push(x.f); } catch (e) { /* 다음 배포 때 */ } }
    return gone;
}
// ⑥ 나스 안 = SSH 없이 창구 사본을 앞으로만 당김 → { status:'ok'|'fail', commit, msg, files }
function pullDesk(run) {
    const g = a => String(run(`git -C ${DESK} ${a}`)).trim();
    let old = '';
    try {
        old = g('rev-parse HEAD'); g('pull --ff-only'); const now = g('rev-parse HEAD');
        const files = old === now ? [] : g(`-c core.quotepath=off diff --name-only ${old} ${now}`).split(/\r?\n/).filter(Boolean);
        return { status: 'ok', commit: now.slice(0, 7), msg: files.length ? `파일 ${files.length}개 받음` : 'Already up to date.', files };
    } catch (e) { return { status: 'fail', msg: maskUrl((e && (e.stderr || e.message)) || e).replace(/\s+/g, ' ').slice(0, 200), files: [] }; }
}
// 정리 전에 찍는 디스크 여유 한 줄
function freeLine(dir) { try { const s = fs.statfsSync(dir); return `${dir} 여유 ${(s.bavail * s.bsize / 1e9).toFixed(0)}GB`; } catch (e) { return `${dir} 여유 모름(${e.code || e.message})`; } }
const maskUrl = t => String(t || '').replace(/\/\/[^/@\s]+@/g, '//***@');   // git 주소에 열쇠가 박혀 있어도 출력에 안 남게
module.exports = { freeLine, maskUrl, isNas, nasBackupDir, restartNeed, RESTART_LINES, markOn, markFile, pruneBackups, pullDesk, DESK, KEEP };
