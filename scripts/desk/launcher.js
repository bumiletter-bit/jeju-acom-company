// #470 창구 대기 프로그램 — 이 PC에서 조용히 돌면서 직원 지시를 창구(클코)에게 넘긴다
//
//   왜 이렇게 만들었나(2026-09-29 실측):
//   ⓐ 터미널 창을 띄워 첫 문장을 자동으로 넣는 방법은 안 된다 — 창을 열면 문장이 입력칸에 적히기만 하고 Enter를 사람이 눌러야 한다.
//   ⓑ `claude --bg`(창 없는 배경 세션)는 그때그때 준 API 키를 무시하고 대표 로그인으로 돈다 → 회사 요금 분리가 깨진다.
//   ⓒ `claude -p`(창 없이 한 건 처리)는 준 API 키를 그대로 쓴다 → 이 방식으로 지시 1건마다 창구를 부른다.
//   ⓓ 창 안에서 돌던 감시(watch.js)는 PC 메모리가 모자라면 강제로 꺼진다(9/29 실사고) — 이 프로그램은 창 밖에서 돌아 그 영향을 안 받는다.
//
//   #498(대표 GO 2026-10-02) 빠르게: ①새 지시 확인 10초 → 2초 ②진행 상황·답변을 쓰는 대로 화면에 ③지시를 미리 받아 창구에 건넴
//   ④단순한 일은 빠른 모델(Sonnet)·판단과 창작은 Opus ⑤중간발주는 AI 없이 바로. 규칙 = scripts/desk/fast.js
//   되돌리기 = agent_office_config 'desk_fast' 를 {"off":true} 로(대기 프로그램을 다시 띄울 필요 없음 · 10초 안에 반영)
//
// 사용: node scripts/desk/launcher.js              (상주 — 설치는 install-launcher.js)
//       node scripts/desk/launcher.js --once       (지금 대기 중인 1건만 처리하고 끝 · 시험용)
//       node scripts/desk/launcher.js --dry        (실행하지 않고 무엇을 할지만 보기)
//       node scripts/desk/launcher.js --once --id 123 --sub   (시험: 그 지시 1건만 · --sub = 콘솔 키를 쓰지 않고 대표 요금제로 — 시험은 대표 요금제로 한다는 대표 확정 9/29)
const path = require('path');
const fs = require('fs');
const os = require('os');
const net = require('net');
const { spawn } = require('child_process');
const { pool, ROOT, appendStep } = require('./_db');
const { spawnSync } = require('child_process');
const { claim } = require('./get');
const fast = require('./fast');
const clobe = require('./clobe');   // #1401-D 클로브AI — 설정 clobe_desk 가 꺼져 있으면(기본) 아무 일도 안 함
const trust = require('./trust-desk');
const scratchClean = require('./scratch-clean');   // #827-B
const orph = require('./orphans');   // #1446 나스 창구 = 지시가 띄운 프로세스 정리 + 남은 작업 안전망(Windows 는 아무 일도 안 함)

const DESK_DIR = path.join(ROOT, '★에이전트오피스');
const KEY_FILE = path.join(os.homedir(), '.akkome', 'desk-api-key.txt');
const LOG_DIR = path.join(os.homedir(), '.akkome', 'logs');
const LOG = process.env.DESK_LOG || path.join(os.homedir(), '.akkome', 'launcher.log');   // #813 시험은 DESK_LOG 로 다른 파일(없으면 종전 그대로)
const LOCK_PORT = 47469;
const TICK_MS = 10000;                   // 상태 기록·화면 신호 확인 주기(종전 그대로)
const POLL_MS = 2000;                    // #498 새 지시 확인 주기
const BEAT_MS = parseInt(process.env.DESK_BEAT_MS, 10) || 30000;
const RUN_TIMEOUT_MS = 25 * 60 * 1000;   // 한 건이 이보다 오래 걸리면 멈춘 것으로 본다(#1334: desk_fast no_timeout 을 껐을 때·흘려 보기를 껐을 때만 · 켜져 있으면 총 시간은 안 재고 화면에 움직임을 보임 · 멈추는 것은 사람의 [채팅 종료])
const DIRECT_TIMEOUT_MS = 9 * 60 * 1000; // AI 없이 바로 처리하는 일의 한도
const MAX_TRY = 3;                       // 같은 지시를 이만큼 실패하면 오류로 돌린다
const REQ_TTL_MS = 300000;               // 이보다 오래된 화면 버튼 신호는 버린다
// 시험용: DESK_FAST='{"lean":false}' 처럼 주면 DB 설정 대신 이 값을 쓴다
let ENV_FAST = null; try { ENV_FAST = process.env.DESK_FAST ? JSON.parse(process.env.DESK_FAST) : null; } catch (e) { ENV_FAST = null; }
const FORCED_MODEL = process.env.AKKOME_MODEL || '';   // 주면 모델 나누기를 하지 않고 그 모델로만 돈다(시험용)
const MODEL = FORCED_MODEL || 'opus';
// 🔴 윈도에서 'claude' 는 PowerShell 껍데기라 그대로는 못 띄운다 → 진짜 실행 파일(claude.exe)을 찾아 쓴다.
function findClaude() {
    const c = [
        process.env.AKKOME_CLAUDE_EXE,
        path.join(process.env.APPDATA || '', 'npm', 'node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe'),
        path.join(process.env.LOCALAPPDATA || '', 'node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe'),
        path.join(os.homedir(), '.local', 'bin', 'claude.exe'),
    ].filter(Boolean);
    for (const p of c) { try { if (fs.existsSync(p)) return p; } catch (e) { /* 다음 후보 */ } }
    return null;
}

function log(msg) {
    const line = new Date().toISOString() + ' ' + msg;
    try { fs.mkdirSync(path.dirname(LOG), { recursive: true }); fs.appendFileSync(LOG, line + '\n'); } catch (e) { /* 기록 실패는 무시 */ }
    if (process.stdout.isTTY) console.log(line);
}
function trimLog() {
    try { const s = fs.statSync(LOG); if (s.size > 512 * 1024) fs.writeFileSync(LOG, fs.readFileSync(LOG, 'utf8').split('\n').slice(-400).join('\n')); } catch (e) { /* 없음 */ }
    // #498 지시별 기록이 진행 상황까지 담아 커졌다 → 14일 지난 것은 지운다
    try {
        for (const f of fs.readdirSync(LOG_DIR)) {
            if (!/^order-\d+\.log$/.test(f)) continue;
            const p = path.join(LOG_DIR, f);
            if (Date.now() - fs.statSync(p).mtimeMs > 14 * 86400e3) fs.unlinkSync(p);
        }
    } catch (e) { /* 폴더 없음 */ }
    // #598 A: 앞 판정 보관함에서 7일 지난 것을 덜어 낸다(시작할 때 + 하루 한 번) · 주인 없는 쪽지(하루 넘은 것)도 치운다
    try { const c = JSON.parse(fs.readFileSync(MEMO_CACHE, 'utf8')); const p = fast.memoCachePut(c, {}, []); if (Object.keys(p.items).length !== Object.keys(c.items || {}).length) fs.writeFileSync(MEMO_CACHE, JSON.stringify(p)); } catch (e) { /* 보관함 없음·깨짐 — 대조 때 없는 것으로 본다 */ }
    try { for (const f of fs.readdirSync(NOTES_DIR)) { const p = path.join(NOTES_DIR, f); if (Date.now() - fs.statSync(p).mtimeMs > THREAD_DAYS * 86400e3) fs.unlinkSync(p); } } catch (e) { /* 폴더 없음 */ }   // #1378 주인 없는 쪽지
    try { for (const f of fs.readdirSync(LOG_DIR)) { if (!/^memo-reuse-\d+\.json$/.test(f)) continue; const p = path.join(LOG_DIR, f); if (Date.now() - fs.statSync(p).mtimeMs > 86400e3) fs.unlinkSync(p); } } catch (e) { /* 폴더 없음 */ }
}
// #701(대표 「근본 고쳐줘」 10/14): 조용한 죽음 금지 — 어떤 예외든 로그 한 줄을 남기고 종료 코드 1 로 끝낸다(감시자 launcher-guard.js 가 다시 켠다) · 끝날 때도 한 줄.
//   (DB 쉬는 연결의 'error' 는 _db.js 가 받아 죽지 않는다 · 여기는 그 밖의 예외와 신호)
function dieLog(kind, e) {
    log(kind + ' → 종료 1: ' + String(e && e.stack || e).replace(/\s+/g, ' ').slice(0, 600));
    process.exitCode = 1;
    try { killAllKids('치명 오류'); } catch (_) { /* 끄기 실패는 무시 — 다음 기동의 killOrphanKids 가 pid 파일로 다시 끈다 */ }   // #829
    try { pool.end().catch(() => { }); } catch (_) { /* 무시 */ }
    setTimeout(() => process.exit(1), 500).unref();
}
process.on('uncaughtException', e => dieLog('치명 오류', e));
process.on('unhandledRejection', e => dieLog('처리 안 된 거부', e));
process.on('exit', code => log('종료 code=' + code + (process.env.DESK_GUARDED ? ' (감시자 아래)' : '')));
// #829(위험 5): 신호로 꺼질 때 돌던 claude 자식(일반·켜 둔 창구)을 전부 트리로 끈다 — 종전엔 부모만 죽어 자식이 결과를 올리고, 다음 기동의 recoverOrphans 가 같은 지시를 「대기」로 되돌려 두 번 처리될 틈이 있었다.
//   taskkill 은 spawn 호출 시점에 프로세스가 만들어지므로(uv_spawn 동기) 바로 exit 해도 끄기는 진행된다 · 그래도 500ms 를 둔다. Windows 의 child.kill()/taskkill /F 는 신호가 안 와 이 길을 못 타므로 pid 파일(아래 kidsSave) + 기동 때 killOrphanKids 가 뒷받침.
let _shuttingDown = false;
for (const sig of ['SIGINT', 'SIGTERM', 'SIGBREAK', 'SIGHUP']) { try { process.on(sig, () => { if (_shuttingDown) return; _shuttingDown = true; const k = killAllKids('신호 ' + sig); log('신호 ' + sig + ' → 종료' + (k ? ' · 돌던 창구 ' + k + '개 끔(트리)' : '')); setTimeout(() => process.exit(0), k ? 500 : 0).unref(); }); } catch (_) { /* 이 OS 에 없는 신호 */ } }

async function cfgGet(key) {
    const r = await pool.query(`SELECT value FROM agent_office_config WHERE key = $1`, [key]);
    return r.rows[0] ? r.rows[0].value : null;
}
async function cfgSet(key, value, p) {   // p = 시험용 pool(#813 · 없으면 종전 그대로)
    await (p || pool).query(
        `INSERT INTO agent_office_config (key, value) VALUES ($1, $2::jsonb)
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`, [key, JSON.stringify(value)]);
}
function readKey() {
    try {
        const k = fs.readFileSync(KEY_FILE, 'utf8').trim();
        return /^sk-ant-/.test(k) ? k : null;
    } catch (e) { return null; }
}
// 창구에게 건네는 첫 문장 — 규칙은 ★에이전트오피스/CLAUDE.md 가 이미 담고 있다(여기선 무엇을 할지만 짚어 준다)
function promptFor(o) {
    return `새 지시 #${o.id} 가 들어왔습니다(${o.status}${o.has_image ? ' · 이미지 있음' : ''}).\n`
        + `CLAUDE.md의 「일하는 순서」대로 처리하세요: node scripts/desk/get.js ${o.id} 로 받고, 처리한 뒤 node scripts/desk/respond.js ${o.id} <결과.json> 으로 결과를 올립니다.\n`
        + `이 실행은 지시 한 건만 처리하고 끝납니다 — 감시(watch.js)는 돌리지 마세요. 결과를 올린 뒤 한 줄로 끝내면 됩니다.\n`
        + `get.js가 「이미 처리 중」이라고 하면 다른 창이 집어 간 것이니 아무것도 하지 말고 끝내세요.`;
}
// #498 미리 받아 둔 지시를 문장에 넣어 준다 — 창구가 get.js를 부르는 한 차례를 줄인다(내용은 get.js가 내주는 것과 같다)
//   #580 B: inl = fast.inlineFinalOrder() 결과(최종발주 규칙 문서·자료를 미리 읽은 것) — 있으면 그 글을 지시 바로 뒤에 싣는다(읽는 호출 1~2번이 준다)
//   #1334 x = { note: 이어진 대화 안내(없으면 ''), livetext: 본문 글이 화면에 보이는지 }
function promptPrefetched(o, got, inl, x) {
    return `새 지시 #${o.id} 를 대기 프로그램이 이미 받아 두었습니다(상태는 이미 '처리중'). 아래가 get.js가 내주는 내용 그대로입니다 — get.js를 다시 부르지 마세요.\n`
        + '<지시>\n' + JSON.stringify(inl ? inl.got : got, null, 2) + '\n</지시>\n'
        + (inl ? inl.text : '')
        + (x && x.note ? x.note : '')
        + `CLAUDE.md의 「일하는 순서」에서 받기 다음 단계부터 평소와 똑같이 처리하고, node scripts/desk/respond.js ${o.id} <결과.json> 으로 결과를 올립니다.\n`
        + `이 실행은 지시 한 건만 처리하고 끝납니다 — 감시(watch.js)는 돌리지 마세요. 결과를 올린 뒤 한 줄로 끝내면 됩니다.\n`
        + HINTS(o.id) + (x && x.livetext ? LIVETEXT_HINT : '');
}
// #1334 본문 글도 지시한 사람 화면에 쓰는 대로 보인다 → 쉬운 말로 · 내부 이름·남의 정보는 안 쓰게
const LIVETEXT_HINT = `\n· 일하는 동안 본문에 쓰는 글도 지시한 사람 화면에 그대로 보입니다. 지금 무엇을 확인하는지·무엇을 알아냈는지 한두 문장씩 쉬운 말로 적으세요(표·칸·파일·명령 이름, 손님 이름·번호·주소, 비밀값은 적지 않음). 답 전문은 본문에 미리 쓰지 말고 결과 파일에만 씁니다.`;

// ── #1334 탭 대화 유지(대표 12/1 「총괄 창과 대화하는 느낌」) ─────────────────────────────
//   같은 탭(reply_to 사슬의 뿌리)은 Claude 세션 하나를 --resume 으로 이어 쓴다. 켜 둔 창구에서 처리한 첫 지시도 /clear 뒤에 세션 기록이 남아 이어진다(12/1 실측).
//   안 섞이게: 열쇠 = 뿌리 번호 · 요금 종류(콘솔/대표 요금제) · 지시한 사람 — 하나라도 다르면 앞 세션을 안 잇는다(종전 방식 = 직전 1건). 켜진 계정 = desk_fast thread_users.
//   세션이 사라졌거나(파일 없음 · 「No conversation found」) 두 번째 시도면 종전 방식. 끄기 = desk_fast {"thread":false}. 파일에는 번호·세션 id 만(글 없음).
const THREADS_FILE = process.env.DESK_THREADS || path.join(os.homedir(), '.akkome', 'desk-threads.json');
const THREAD_DAYS = 90;   // #1364(대표 12/2 「나중에 그 채팅을 찾아 이어서」) 30 → 90 · 마지막으로 쓴 뒤 이 날수가 지나면 탭 기록을 지운다
const threadKey = (root, key, uid) => root + ':' + (key ? 'key' : 'sub') + ':' + (uid == null ? '-' : uid);
function threadLoad() { try { const v = JSON.parse(fs.readFileSync(THREADS_FILE, 'utf8')); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch (e) { return {}; } }
function threadWrite(v) {
    fs.mkdirSync(path.dirname(THREADS_FILE), { recursive: true });
    const tmp = THREADS_FILE + '.' + process.pid + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(v)); fs.renameSync(tmp, THREADS_FILE);
}
function threadSave(k, ent) {
    try {
        const v = threadLoad(), now = Date.now();
        for (const [x, e] of Object.entries(v)) if (!e || !(now - Date.parse(e.at) < THREAD_DAYS * 86400e3)) { delete v[x]; noteDrop(x); }   // #1378 쪽지도 같이
        v[k] = ent;
        threadWrite(v);
    } catch (e) { log('탭 대화 기록 실패(무시): ' + e.message); }
}
// #1378 탭 기록 한 줄에 칸 덧붙이기(그 사이 새 실행으로 세션이 바뀌었으면 안 씀)
function threadPatch(k, sid, add) {
    try { const v = threadLoad(); if (!v[k] || v[k].sid !== sid) return false; Object.assign(v[k], add); threadWrite(v); return true; } catch (e) { log('탭 대화 기록 실패(무시): ' + e.message); return false; }
}

// ── #1378 쪽지 = 큰 탭이 쉬면 임시 저장이 살아 있을 때 옛 세션 갈래가 「채팅 기억 쪽지」를 써 둔다(판정 = fast.slim*) ──────────
//   쪽지 실행은 지시가 아니다 = pending_orders·agent_runs 에 안 씀 · 동시 자리(PARALLEL) 안 셈 · 그 탭에 지시가 오면 바로 버림(끔)
//   끄기 = desk_fast {"slim":false}(또는 칸 없음) · 시험만 대표 요금제에도 = 환경 변수 DESK_SLIM_FORCE=1
const NOTES_DIR = process.env.DESK_NOTES || path.join(os.homedir(), '.akkome', 'desk-notes');
const SLIM_FORCE = process.env.DESK_SLIM_FORCE === '1';
const NOTE_NOPERSIST = process.env.DESK_NOTE_NOPERSIST !== '0';   // 갈래 세션 파일을 아예 안 남김(--no-session-persistence · 나스 2.1.312 에서 --resume·--fork-session 과 같이 됨 12/4 실측) · '0' = 끄고 끝난 뒤 지우기
const NOTE_TIMEOUT_MS = 180000;
const noteJobs = new Map();   // 탭 열쇠 → { sid, timer, child }
const noteFile = k => path.join(NOTES_DIR, String(k).replace(/[^0-9A-Za-z_-]/g, '_') + '.md');
function noteRead(k) { try { return fs.readFileSync(noteFile(k), 'utf8'); } catch (e) { return null; } }
function noteDrop(k) { try { fs.unlinkSync(noteFile(k)); } catch (e) { /* 없음 */ } }
function sessionPath(sid) {
    if (!/^[0-9a-f-]{36}$/i.test(String(sid || ''))) return null;
    const base = path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), 'projects');
    try { for (const d of fs.readdirSync(base)) { const p = path.join(base, d, sid + '.jsonl'); if (fs.existsSync(p)) return p; } } catch (e) { /* 없음 */ }
    return null;
}
function noteCancel(k, why) {
    const j = noteJobs.get(k);
    if (!j) return;
    noteJobs.delete(k);
    clearTimeout(j.timer);
    if (j.child && j.child.exitCode == null) { try { killTree(j.child); } catch (e) { /* 이미 끝남 */ } log(`쪽지 버림 — 탭 ${k} (${why})`); }
}
// 실행이 끝나고 탭 기록을 저장한 직후 — 큰 탭이면 slim_idle_sec 뒤 쪽지를 쓰게 건다(그 사이 지시가 오면 go() 가 취소)
function noteSchedule(k, ent, key) {
    noteCancel(k, '새 실행');
    const f = st.fast;
    if (!fast.slimNoteDue(f, ent, !!ent.keyed)) return false;
    const job = { sid: ent.sid, timer: null, child: null };
    const wait = Math.max(0, f.slim_idle_sec * 1000 - (Date.now() - Date.parse(ent.end)));
    job.timer = setTimeout(() => { noteFire(k, job, key).catch(e => { if (noteJobs.get(k) === job) noteJobs.delete(k); log(`쪽지 실패(무시) — 탭 ${k}: ${e.message}`); }); }, wait);
    if (job.timer.unref) job.timer.unref();
    noteJobs.set(k, job);
    return true;
}
// 옛 세션 갈래로 쪽지 한 번(같은 모델·같은 실행 설정이어야 임시 저장을 읽는다) · 돌려주는 값 = { ok, text, sid, cost, usage }
function runNote(ent, key, onChild) {
    return new Promise(resolve => {
        const exe = findClaude();
        if (!exe) return resolve({ ok: false, why: 'claude 실행 파일 없음' });
        const env = Object.assign({}, process.env);
        if (key) env.ANTHROPIC_API_KEY = key; else delete env.ANTHROPIC_API_KEY;
        // 권한 건너뛰기(--dangerously-skip-permissions)를 안 줌 = 갈래가 지시문을 어기고 도구를 불러도 쓰기·명령은 거절됨(-p 기본 = 묻지 않고 거절)
        //   도구 목록은 그대로라 임시 저장 앞부분이 같다(나스 12/4 실측: 빼도 캐시 읽기 그대로 · Bash 쓰기·Write 거절 · 창구 settings 에 allow 목록 없음)
        const args = ['-p', '--model', ent.model || MODEL, '--add-dir', ROOT, '--output-format', 'json', '--max-turns', '1'];
        if (ent.lean) args.push('--setting-sources', 'project,local', '--strict-mcp-config');
        if (ent.effort) args.push('--effort', ent.effort);
        args.push('--resume', ent.sid, '--fork-session');
        if (NOTE_NOPERSIST) args.push('--no-session-persistence');
        const child = spawnG(exe, args, { cwd: DESK_DIR, env, stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
        if (onChild) onChild(child);
        let out = '', done = false;
        const finish = (ok, why) => {
            if (done) return; done = true; clearTimeout(timer);
            let j = null;
            for (const l of out.split('\n').reverse()) { const t = l.trim(); if (t.startsWith('{')) { try { j = JSON.parse(t); break; } catch (e) { /* 다음 줄 */ } } }
            if (!j) return resolve({ ok: false, why: why || '결과 없음' });
            const tooled = (Array.isArray(j.permission_denials) && j.permission_denials.length > 0) || Number(j.num_turns) > 1 || (j.subtype && j.subtype !== 'success');   // 도구를 한 번이라도 부름(거절 포함)·차례 넘김
            resolve({ ok: ok && !j.is_error && !tooled && typeof j.result === 'string', tooled, why: tooled ? '도구 호출' : j.is_error ? String(j.subtype || 'error') : why, text: typeof j.result === 'string' ? j.result : '', sid: j.session_id || null, cost: j.total_cost_usd, usage: j.usage || null });
        };
        const timer = setTimeout(() => { try { killTree(child); } catch (e) { /* 이미 끝남 */ } finish(false, '시간 초과'); }, NOTE_TIMEOUT_MS);
        child.stdout.setEncoding('utf8');
        child.stdout.on('data', d => { out += d; });
        child.stdin.on('error', () => { /* 바로 죽은 자식 */ });
        try { child.stdin.end(fast.notePrompt()); } catch (e) { /* exit 가 처리 */ }
        child.on('error', e => finish(false, e.message));
        child.on('exit', code => finish(code === 0, 'exit=' + code));
    });
}
async function noteFire(k, job, key) {
    if (noteJobs.get(k) !== job) return;
    const ent = threadLoad()[k];
    if (_shuttingDown || (st.paused && !st.sub) || !fast.slimNoteNow(st.fast, ent, job.sid, Date.now())) { noteJobs.delete(k); log(`쪽지 건너뜀 — 탭 ${k} (${_shuttingDown ? '종료 중' : st.paused ? '꺼 둔 상태' : '조건 안 맞음'})`); return; }
    if ([...noteJobs.values()].some(x => x !== job && x.running)) { noteJobs.delete(k); log(`쪽지 건너뜀 — 탭 ${k} (다른 쪽지 실행 중 · 한 번에 1개)`); return; }   // 그 탭은 종전 --resume
    const t0 = Date.now();
    job.running = true;
    const r = await runNote(ent, key, ch => { job.child = ch; });
    job.running = false;
    if (r.sid && r.sid !== ent.sid && !NOTE_NOPERSIST) { const p = sessionPath(r.sid); if (p) { try { fs.unlinkSync(p); } catch (e) { /* 무시 */ } } }   // 갈래 세션 파일 뒷정리(옛 세션 파일은 절대 안 지움)
    if (noteJobs.get(k) !== job) return;   // 그 사이 지시가 와서 버려짐(noteCancel 이 이미 로그)
    noteJobs.delete(k);
    const u = r.usage || {}, kk = n => Math.round((Number(n) || 0) / 1000) + 'k';
    const rc = Number(r.cost) || 0, own = rc - (Number(ent.cost) || 0);   // 갈래 결과 비용 = 옛 세션 누계를 이어받음(12/4 실측) → 앞 몫을 뺌 · 0 이하면 받은 값 그대로
    const tail = `${Math.round((Date.now() - t0) / 1000)}초 · $${(own > 0 ? own : rc).toFixed(3)} · 캐시 읽기 ${kk(u.cache_read_input_tokens)} · 새로 쓰기 ${kk(u.cache_creation_input_tokens)}`;
    if (r.tooled) { log(`쪽지 버림 · 도구 호출 — 탭 ${k} (${tail}) → 다음 지시는 종전 이어 쓰기`); return; }
    if (!r.ok || !fast.noteCheck(r.text)) { log(`쪽지 실패 — 탭 ${k} (${r.ok ? '칸 빠짐·길이' : r.why || '실패'} · ${tail}) → 다음 지시는 종전 이어 쓰기`); return; }
    try { fs.mkdirSync(NOTES_DIR, { recursive: true }); const tmp = noteFile(k) + '.' + process.pid + '.tmp'; fs.writeFileSync(tmp, r.text.trim() + '\n'); fs.renameSync(tmp, noteFile(k)); }
    catch (e) { log(`쪽지 저장 실패(무시) — 탭 ${k}: ${e.message}`); return; }
    if (!threadPatch(k, job.sid, { noteFor: job.sid, noteAt: new Date().toISOString() /* noteAt = 쪽지 실행이 임시 저장을 다시 늘린 때(쉰 시간 기준) */ })) { noteDrop(k); log(`쪽지 버림 — 탭 ${k} (그 사이 새 실행)`); return; }
    log(`쪽지 만듦 — 탭 ${k} · 문맥 ${kk(ent.ctx)} · ${tail}`);
}
function sessionAlive(sid) {   // 세션 기록 파일이 이 컴퓨터에 남아 있나
    if (!/^[0-9a-f-]{36}$/i.test(String(sid || ''))) return false;
    const base = path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), 'projects');
    try { return fs.readdirSync(base).some(d => fs.existsSync(path.join(base, d, sid + '.jsonl'))); } catch (e) { return false; }
}
async function threadRoot(order) {   // 화면 threadsOf 와 같은 뿌리(reply_to 를 60번까지 거슬러)
    if (!order.reply_to) return order.id;
    const r = await pool.query(
        `WITH RECURSIVE t AS (SELECT id, reply_to, 0 AS n FROM pending_orders WHERE id = $1
                              UNION ALL SELECT p.id, p.reply_to, t.n + 1 FROM pending_orders p JOIN t ON p.id = t.reply_to WHERE t.n < 60 AND p.is_deleted = false)
         SELECT id FROM t ORDER BY n DESC LIMIT 1`, [order.id]);
    return r.rows[0] ? Number(r.rows[0].id) : order.id;
}
// 이어진 대화에 붙이는 안내 — 업무 기준 문서가 그 사이 바뀌었으면 다시 읽게(세션은 첫 지시 때 읽은 것을 기억한다)
function threadNote(ent) {
    const at = Date.parse(ent.at);
    const changed = ['CLAUDE.md', '업무지식.md'].filter(n => { try { return fs.statSync(path.join(DESK_DIR, n)).mtimeMs > at; } catch (e) { return false; } });
    return `이 지시는 이 대화에서 앞서 처리한 #${ent.last} 에 이어진 것입니다 — 앞 대화를 그대로 이어서 처리하세요. 권한(from_role)은 이번 지시에 적힌 것만 따르고, 재고·주문·가격처럼 바뀔 수 있는 값은 다시 조회합니다.\n`
        + (changed.length ? `그 사이 ${changed.join('·')} 이 바뀌었습니다 — 처리 전에 다시 읽고 새 내용을 따르세요.\n` : '');
}

// 새 탭의 첫 지시(대표 12/1): 다른 탭의 일을 가리키면 짐작하지 말고 그 탭으로 안내
const NEWTAB_NOTE = `이 지시는 새 탭의 첫 지시라 이 대화에는 앞 내용이 없습니다. 「방금 그거」「아까」「위에 것」「그거 다시」처럼 앞 대화를 가리키는 말인데 무엇인지 이 지시 글만으로 알 수 없으면, 지난 지시를 찾아보거나 짐작해 처리하지 말고 answer 로 「이 탭은 새 대화라 앞 내용을 알지 못해요. 앞에서 하던 일은 그 탭에서 이어서 지시해 주세요(새로 시키실 일이면 내용을 적어 주세요).」라고 답하고 끝냅니다. 무엇을 할지 글에 다 적혀 있으면 그대로 처리합니다.\n`;

// #1364(대표 12/2) 끊긴 채팅 안내 — 이어서 보낸 지시인데 앞 세션을 못 이으면(세션 기록이 사라짐 · 탭 기록이 THREAD_DAYS 지나 지워짐 · 탭 대화 전 채팅)
//   respond.js 가 답 첫머리에 「오래된 채팅이라 앞 내용은 직전 것만 이어요.」 한 줄을 붙이게 쪽지를 남긴다(모델 호출 0 · 글 없음 · 끝나면 지움)
//   탭 기록이 없다는 것만으로는 안 붙인다(바로 처리·정해 둔 명령처럼 AI 를 안 쓴 앞 차례도 기록이 없다) → 바로 앞 지시가 THREAD_DAYS 전이거나 탭 대화 시작(12/1 16:00 KST) 전일 때만
const THREAD_SINCE = '2026-12-01 07:00:00';   // #1334 탭 대화 켠 때(UTC · DB 시각은 naive UTC)
const staleMark = id => path.join(os.homedir(), '.akkome', 'logs', 'thread-stale-' + id + '.json');
function staleSet(id, on) {
    try { if (on) { fs.mkdirSync(path.dirname(staleMark(id)), { recursive: true }); fs.writeFileSync(staleMark(id), '{}'); } else fs.unlinkSync(staleMark(id)); } catch (e) { /* 없음·실패는 무시(안내 한 줄만 빠짐) */ }
}
async function prevIsOld(order) {
    if (!order.reply_to) return false;
    const r = await pool.query(`SELECT (COALESCE(processed_at, created_at) < NOW() - make_interval(days => $2) OR COALESCE(processed_at, created_at) < $3::timestamp) AS old FROM pending_orders WHERE id = $1`, [order.reply_to, THREAD_DAYS, THREAD_SINCE]);
    return !!(r.rows[0] && r.rows[0].old);
}

// ── #1334 움직임 표시 — 총 시간 제한 대신 화면에 「지금 단계 n분째 · 마지막 움직임」을 보인다(대표 12/1 「작업하는 게 보이면 시간 제한 없어도 됨」).
//   result.act = { step, since(그 단계 시작), at(마지막 출력), quiet(분) } · 단계가 바뀌면 바로 · 출력이 이어지면 20초에 한 번 · 저절로 끄지 않는다(멈추는 것은 사람의 [채팅 종료] → endWatcher).
const MOVE_MS = parseInt(process.env.DESK_MOVE_MS, 10) || 20000;
function mover(order, opt, dep) {
    const P = (dep && dep.pool) || pool;
    const a = { step: '', since: new Date().toISOString(), at: new Date().toISOString(), quiet: opt.quietMin || 20 };
    const on = !!(opt.noTimeout && opt.stream);
    let last = 0, saved = '', dead = false;
    const save = () => {
        if (!on || dead) return;
        last = Date.now(); saved = a.at;
        P.query(`UPDATE pending_orders SET result = COALESCE(result, '{"type":"live"}'::jsonb) || jsonb_build_object('act', $2::jsonb)
                  WHERE id = $1 AND status = '처리중' AND (result IS NULL OR result->>'type' IN ('live', 'approval_request'))`, [order.id, JSON.stringify(a)]).catch(e => log('움직임 기록 실패(무시): ' + e.message));
    };
    const t = on ? setInterval(() => { if (a.at !== saved && Date.now() - last >= MOVE_MS) save(); }, Math.min(5000, MOVE_MS)) : null;
    if (t && t.unref) t.unref();
    save();
    return { out() { a.at = new Date().toISOString(); }, step(s) { a.step = String(s).slice(0, 80); a.since = a.at = new Date().toISOString(); save(); }, act() { return on ? { act: Object.assign({}, a) } : {}; }, stop() { dead = true; if (t) clearInterval(t); } };
}
// 창구가 매번 헤매던 두 가지(결과 형식·조회 방법)를 미리 알려 준다 — 규칙은 그대로, 길만 짧게(워커 실측: 형식을 몰라 4차례·12초를 썼다)
function HINTS(id) {
    return `\n[빠르게 일하는 법]\n`
        + `· 결과 파일은 Write 도구로 ${path.join(ROOT, '.scratch' + id, 'result.json')} 에 씁니다(직원 화면에 쓰는 대로 보입니다). 맨 위 열쇠는 "kind" 입니다 — 답: {"kind":"answer","title":"한 줄 제목","answer":"답변 글","attachments":["파일 경로"]} · 되묻기: {"kind":"question","question":"…"} · 정산 이미지: {"kind":"ocr","partner":"거래처","items":[{"name":"품목","qty":수량}],"date":"YYYY-MM-DD"} · 그 밖(approval·refuse·error)은 respond.js 머리말 그대로.\n`
        + `· 새 채팅의 첫 답(되묻기 포함)에는 "chat_name" 도 적습니다 = 품목+일 16자 안팎(예: 스토어 옵션·상세 수정 · 산하홍 영상). 채팅 목록 이름이 됩니다.\n`   // #1364 글자만(되묻기·조회 0)
        + `· 회사프로그램 자료 조회는 node scripts/desk/q.js "SELECT …" 한 번이면 됩니다(읽기 전용 · 컬럼은 node scripts/desk/q.js --cols 테이블). 값을 바꾸는 일은 종전 도구·방법 그대로입니다.\n`
        + `· 짧아진 것은 길뿐입니다 — 확인·계산·대조는 종전과 똑같이 합니다(예: 박스재고는 업무지식의 계산 그대로, 저장된 값만 읽고 끝내지 않기). 날짜·시각은 SQL에서 한국 시각으로 바꿔 읽습니다.
`
        + `· 손님에게 나갈 문구에 발송일(「당일 발송」 등)을 적을 때는 발송휴무 달력을 먼저 확인하고, 업무지식에 확정된 사실(반품·보관·후숙 등)은 빠뜨리지 않습니다.
`
        + `· 누구·무엇·언제가 빠져 짐작해야 하는 지시는 answer로 닫지 말고 question(되묻기)으로 올립니다 — 직원 화면에 답 칸이 열립니다.
`
        + `· 답변은 한국어로, 평소 기준(업무지식.md) 그대로 씁니다.`;
}

const st = { active: false, busy: false, lastBeat: 0, tries: new Map(), handledReqAt: null, note: '', paused: false, lastDone: null, sub: false, onlyId: 0, forceWarm: false, lastSlow: 0, running: new Map(), directBusy: false, fast: fast.settings(null), key: null, planTried: new Set(), lastTrim: Date.now(), subAuthFailAt: 0 };

// #798 대표 요금제(이 PC 의 Claude 로그인)가 만료되면 대표 지시가 「Failed to authenticate: OAuth session expired」로 3번 실패 → 오류(10/20 밤 실사고 #2980~#2982).
//   로그인은 PC 터미널에서 /login 을 쳐야만 풀리므로, 그동안은 대표 지시도 콘솔 API 키로 대신 돌린다(요금 분리 #474 의 예외 · 창구가 멈추는 것보다 낫다 — 대표 지시 10/21).
//   한 번 만료를 보면 SUB_RETRY_MS 동안 대표 요금제를 건너뛰고(헛시도 방지), 그 뒤 다시 대표 요금제를 먼저 써 본다(/login 하면 저절로 돌아옴).
// #799(대표 10/21) 「채팅 종료」 = 사람이 끝낸 지시는 돌던 claude 를 끄고 다음 지시로 — 지시 id → 지금 돌고 있는 자식 프로세스
const kids = new Map();
const END_POLL_MS = parseInt(process.env.DESK_END_POLL_MS, 10) || 3000;
// 자식과 그 아래(claude 가 띄운 node·셸) 전부 끈다 — Windows 는 taskkill /T /F(트리) · 그 밖은 SIGKILL
function killTree(child, dep) {
    const d = dep || {};
    if (!child || child.exitCode != null) return false;
    try {
        // #916 리눅스(나스 창구) = spawnG 로 띄운 자식은 프로세스 그룹 우두머리 → 그룹째(claude 가 띄운 node·bash 손자까지) 끔 · 그룹이 없으면 아래 종전 길
        if ((d.platform || process.platform) !== 'win32' && child.pid && child._akmGroup) { const pre = orph.descNow(child, d); try { (d.kill || process.kill)(-child.pid, 'SIGKILL'); try { orph.killPre(pre, d); } catch (_) { /* 무시 */ } return true; } catch (_) { /* 종전 길로 */ } }   // #1446 그룹 밖(Bash 도구 셸 = 새 세션)으로 빠진 손자도 끄기 직전에 찍어 두고 끔
        if ((d.platform || process.platform) === 'win32' && child.pid) (d.spawn || spawn)('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }).on('error', () => { try { child.kill(); } catch (_) { } });
        else child.kill('SIGKILL');
        return true;
    } catch (e) { try { child.kill(); } catch (_) { } return false; }
}
// #829 돌고 있는 자식 전부(kids = 지시별 · warm = 켜 둔 창구 — 쉬는 것 포함) 끄기 · 끈 수를 돌려준다
function killAllKids(why, dep) {
    const d = dep || {}; const K = d.kids || kids, W = d.warm || warm; const seen = new Set(); let c = 0;
    for (const ch of K.values()) { if (ch && !seen.has(ch)) { seen.add(ch); if ((d.killTree || killTree)(ch, d)) c++; } }
    for (const w of W.values()) { const ch = w && w.child; if (ch && !seen.has(ch)) { seen.add(ch); if ((d.killTree || killTree)(ch, d)) c++; } }
    for (const j of (d.noteJobs || noteJobs).values()) { clearTimeout(j.timer); const ch = j && j.child; if (ch && ch.exitCode == null && !seen.has(ch)) { seen.add(ch); if ((d.killTree || killTree)(ch, d)) c++; } }   // #1378 쪽지 실행도
    try { kidsSave(d); } catch (_) { /* 무시 */ }
    return c;
}
// 돌고 있는 자식의 pid 를 파일에 적어 둔다(~/.akkome/desk-kids.json {order_id: {pid, at}}) — 부모가 신호 없이 죽어도(taskkill /F · 전원) 다음 기동이 그 pid 를 끈다
const KIDS_FILE = path.join(os.homedir(), '.akkome', 'desk-kids.json');
function kidsSave(dep) {
    const d = dep || {}; const K = d.kids || kids; const v = {};
    for (const [id, ch] of K.entries()) if (ch && ch.pid && ch.exitCode == null) v[id] = { pid: ch.pid, at: new Date().toISOString() };
    try { fs.mkdirSync(path.dirname(d.file || KIDS_FILE), { recursive: true }); fs.writeFileSync(d.file || KIDS_FILE, JSON.stringify(v)); } catch (_) { /* 기록 실패는 무시 */ }
}
// 기동 때: 앞 대기 프로그램이 남긴 pid 를 끈다 — pid 재사용(몇 시간 뒤 같은 번호를 받은 워커 claude·감시자 node·자기 자신)으로 남의 프로세스를 끄지 않게 세 겹으로 본다(교차 점검 2 · 10/23):
//   ①자기 pid·부모(감시자) pid 건너뜀 ②PowerShell Get-Process 의 이름이 claude/node/cmd 이고 **시작 시각이 파일에 적은 시각(at)보다 앞**일 때만(뒤면 다른 프로세스) · 시작 시각을 못 읽으면 안 끈다 ③부팅 시각이 at 보다 뒤면(재부팅 뒤) 파일 통째 버림
//   돌려주는 값 = { killed: [{order_id, pid}], order_ids: 파일에 있던 지시 번호 전부(죽였든 이미 없든) } — recoverOrphans({dead}) 가 그 지시를 heartbeat·3분 조건 없이 「대기」로 되돌린다(자식을 끈 지시는 결과를 올릴 길이 없으므로)
function procInfo(pids) {   // Windows: { boot: ISO, procs: [{pid, name, start: ISO|null}] } · 실패·다른 OS = null(= 아무도 안 끈다)
    if (process.platform !== 'win32' && pids.length && fs.existsSync('/proc/stat')) return procInfoProc(pids);   // #916 리눅스 = /proc 에서 같은 꼴로
    if (process.platform !== 'win32' || !pids.length) return null;
    const ps = `$ids=@(${pids.map(Number).join(',')}); $o=@{boot=(Get-CimInstance Win32_OperatingSystem).LastBootUpTime.ToUniversalTime().ToString('o'); procs=@()}; foreach($i in $ids){ try{ $p=Get-Process -Id $i -ErrorAction Stop; $st=$null; try{ $st=$p.StartTime.ToUniversalTime().ToString('o') }catch{}; $o.procs += @{pid=$i; name=$p.ProcessName; start=$st} }catch{} }; $o | ConvertTo-Json -Compress -Depth 3`;
    try { const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { encoding: 'utf8', windowsHide: true, timeout: 20000 }); const j = JSON.parse(String(r.stdout || '').trim()); if (!Array.isArray(j.procs)) j.procs = j.procs ? [j.procs] : []; return j; } catch (_) { return null; }
}
// #916 리눅스(나스 창구)용 — Windows 에서는 쓰이지 않는다
//   procInfoProc = procInfo 의 /proc 판(부팅 = /proc/stat btime · 이름 = /proc/<pid>/stat 괄호 안 comm · 시작 = btime + starttime(22번째 칸)/CLK_TCK)
function procInfoProc(pids, dep) {
    const d = dep || {}; const rd = d.read || (f => fs.readFileSync(f, 'utf8'));
    try {
        const bt = /^btime\s+(\d+)/m.exec(rd('/proc/stat')); if (!bt) return null;
        const btime = Number(bt[1]);
        let hz = Number(d.hz) || 0;
        if (!hz) { try { hz = parseInt(String(spawnSync('getconf', ['CLK_TCK'], { encoding: 'utf8', timeout: 3000 }).stdout).trim(), 10) || 100; } catch (_) { hz = 100; } }
        const procs = [];
        for (const pid of pids.map(Number)) {
            let s; try { s = rd(`/proc/${pid}/stat`); } catch (_) { continue; }   // 없음 = 이미 끝남
            const a = s.indexOf('('), b = s.lastIndexOf(')'); if (a < 0 || b < a) continue;
            const rest = s.slice(b + 2).split(' ');   // rest[0] = 3번째 칸(state) → starttime(22번째) = rest[19]
            const ticks = Number(rest[19]);
            procs.push({ pid, name: s.slice(a + 1, b), start: Number.isFinite(ticks) ? new Date((btime + ticks / hz) * 1000).toISOString() : null });
        }
        return { boot: new Date(btime * 1000).toISOString(), procs };
    } catch (_) { return null; }
}
//   spawnG = 리눅스면 새 프로세스 그룹으로 띄워(detached) killTree 가 그룹째 끄게 · Windows 는 spawn 그대로(인자·옵션 손대지 않음)
function spawnG(cmd, args, opt) {
    if (process.platform === 'win32') return spawn(cmd, args, opt);
    const ch = spawn(cmd, args, Object.assign({}, opt, { detached: true }));
    ch._akmGroup = true;
    return ch;
}
function killOrphanKids(dep) {
    const d = dep || {}; const file = d.file || KIDS_FILE; let v = null;
    const L = d.log || log;
    try { v = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (_) { return { killed: [], order_ids: [] }; }
    const entries = Object.entries(v || {}).filter(([, e]) => e && Number(e.pid) > 0);
    const orderIds = entries.map(([id]) => Number(id)).filter(Boolean);
    const killed = [];
    const info = entries.length ? (d.procInfo || procInfo)(entries.map(([, e]) => Number(e.pid))) : null;
    const bootMs = info && info.boot ? Date.parse(info.boot) : NaN;
    const atMs = Math.min(...entries.map(([, e]) => Date.parse(e.at || '') || Infinity));
    if (Number.isFinite(bootMs) && Number.isFinite(atMs) && bootMs > atMs) L(`기동 복구: 재부팅 뒤(부팅 ${info.boot} > 기록 ${new Date(atMs).toISOString()}) — 앞 창구 자식 pid 파일은 버림(${entries.length}건)`);
    else for (const [id, e] of entries) {
        const pid = Number(e.pid), at = Date.parse(e.at || '');
        if (pid === process.pid || pid === (d.ppid != null ? d.ppid : process.ppid)) { L(`기동 복구: #${id} pid ${pid} = 지금 창구·감시자 자신 — 건너뜀`); continue; }
        const p = info && info.procs.find(x => Number(x.pid) === pid);
        const name = p ? String(p.name || '').toLowerCase() : null;
        if (!p) { L(`기동 복구: #${id} 앞 창구 자식 pid ${pid} 이미 없음 — 건너뜀`); continue; }
        if (!/^(claude|node|cmd)(\.exe)?$/.test(name)) { L(`기동 복구: #${id} pid ${pid} 는 다른 프로그램(${name}) — 건너뜀`); continue; }
        const start = Date.parse(p.start || '');
        if (!Number.isFinite(start) || !Number.isFinite(at) || start > at + 2000) { L(`기동 복구: #${id} pid ${pid}(${name}) 시작 시각 ${p.start || '모름'} 이 기록(${e.at || '모름'}) 뒤 = 다른 프로세스 — 건너뜀`); continue; }
        try { if (process.platform === 'win32') (d.spawnSync || spawnSync)('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore', timeout: 10000 }); else { try { process.kill(-pid, 'SIGKILL'); } catch (_) { process.kill(pid, 'SIGKILL'); } } killed.push({ order_id: Number(id), pid }); L(`기동 복구: #${id} 앞 창구가 남긴 자식 pid ${pid}(${name}) 끔(트리)`); } catch (err) { L(`기동 복구: #${id} pid ${pid} 끄기 실패(무시): ${err.message}`); }
    }
    try { fs.unlinkSync(file); } catch (_) { /* 없음 */ }
    return { killed, order_ids: orderIds };
}
// 3초마다 그 지시가 「사람이 종료」(질문종결 + result.type closed_by_user)가 됐는지 보고, 됐으면 그 자식을 끈다 → run 이 끝나 handle 이 다음으로 넘어간다
function endWatcher(orderId, dep) {
    const d = dep || {}; const P = d.pool || pool; let fired = false; const killed = new Set();
    const t = setInterval(async () => {
        const child = (d.kids || kids).get(orderId);
        if (fired && (!child || killed.has(child))) return;   // 한 번 끈 뒤에도 계속 본다 — 로그인 만료로 콘솔 키에서 다시 켠 창구도 끄게
        try {
            if (!fired) {
                const cur = (await P.query(`SELECT status, result->>'type' AS t FROM pending_orders WHERE id = $1`, [orderId])).rows[0];
                if (!cur || cur.status !== '질문종결' || cur.t !== 'closed_by_user') return;
                fired = true;
            }
            if (child) killed.add(child);
            const did = (d.killTree || killTree)(child);
            (d.log || log)(`#${orderId} 사람이 채팅 종료 — ${did ? '돌던 창구를 끔(트리)' : '끌 창구 없음(이미 끝남 · AI 없는 길)'}`);
        } catch (e) { (d.log || log)('종료 확인 실패(무시): ' + e.message); }
    }, d.ms || END_POLL_MS);
    if (t.unref) t.unref();
    return { stop: () => clearInterval(t), get fired() { return fired; } };
}
const SUB_RETRY_MS = 30 * 60 * 1000;
const SUB_LOGIN_NOTE = '대표 요금제 로그인이 만료됐습니다 — 대표 지시는 당분간 콘솔 키로 처리합니다. 에이전트 오피스에서 대표 계정으로 「로그인 다시 해 줘」라고 해 주세요(안 되면 나스 컨테이너 터미널에서 /login)';
// #1375 만료를 본 뒤 로그인 파일이 새로 써졌으면(= 다시 로그인함 · scripts/desk/login.js 또는 터미널 /login) 30분을 기다리지 않고 바로 대표 요금제를 다시 써 본다(또 만료면 종전대로 콘솔 키로 넘어감)
const CRED_FILE = process.env.DESK_CRED_FILE || path.join(os.homedir(), '.claude', '.credentials.json');
const credFresh = () => { try { return fs.statSync(CRED_FILE).mtimeMs > st.subAuthFailAt; } catch (e) { return false; } };
const subAuthDown = () => st.subAuthFailAt && Date.now() - st.subAuthFailAt < SUB_RETRY_MS && !credFresh();
const isAuthFail = r => !!(r && r.info && (r.info.error === 'authentication_failed' || /Failed to authenticate|OAuth session expired/i.test(r.info.result_text || '')));

// #813 ③(대표 10/21 「고」) 로그인 만료를 사람이 알게 — 10/21 새벽엔 로그 한 줄뿐이라 7시간 뒤에야 알았다(#2980).
//   만료를 보면 ①설정 'desk_login_expired' {at, done:false, todo_n, notified:false}(서버 1분 틱이 텔레그램 1회를 보내고 notified 를 켬 · 서버 쪽 몫)
//   ②대표 할 일(owner_todo · 「지금 챙길 일」 대표 칸) 한 줄 — 같은 글이 열려 있으면 더 안 넣음 ③LOGIN_COOL_MS 안 재발은 건너뜀.
//   대표 요금제가 다시 성공하면(= /login 함) 둘 다 내림(done). 창구에 텔레그램 시크릿이 없어 창구는 DB 에만 적는다.
//   deps = 시험용 주입(가짜 pool·log·now) · 돌려주는 값 = 한 일.
const LOGIN_FLAG = 'desk_login_expired', LOGIN_COOL_MS = 6 * 3600000;
const LOGIN_TODO_TEXT = '창구 대표 요금제 로그인 만료 — 에이전트 오피스에서 대표 계정으로 「로그인 다시 해 줘」 · 안 되면 나스 컨테이너 터미널에서 /login (그동안 대표 지시는 콘솔 키로 대신 처리 중)';
async function loginTodoLoad(p) { const r = await p.query(`SELECT value FROM agent_office_config WHERE key = 'owner_todo'`); const v = r.rows.length ? r.rows[0].value : null; return v && Array.isArray(v.items) ? v : { items: [] }; }
const loginTodoSave = (p, v) => p.query(`INSERT INTO agent_office_config(key, value) VALUES('owner_todo', $1::jsonb) ON CONFLICT(key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`, [JSON.stringify(v)]);
const loginAudit = (p, action, n, changes) => p.query(`INSERT INTO audit_logs(action, target_type, target_id, changes, source, actor_name) VALUES($1, 'owner_todo', $2, $3::jsonb, 'desk', '창구 대기 프로그램')`, [action, String(n), JSON.stringify(changes)]).catch(() => { });
async function loginExpiredNote(why, deps) {
    const d = Object.assign({ pool, log, now: Date.now }, deps || {});
    const cur = ((await d.pool.query(`SELECT value FROM agent_office_config WHERE key = $1`, [LOGIN_FLAG])).rows[0] || {}).value || null;
    if (cur && !cur.done && Number.isFinite(Date.parse(cur.at)) && d.now() - Date.parse(cur.at) < LOGIN_COOL_MS) return { skipped: 'cool' };
    const v = await loginTodoLoad(d.pool);
    let it = v.items.find(x => !x.done && x.text === LOGIN_TODO_TEXT);
    if (!it) {
        const n = v.items.reduce((m, x) => Math.max(m, x.n || 0), 0) + 1;
        it = { n, text: LOGIN_TODO_TEXT, when: '지금', where: '대표 PC · 창구 대기 프로그램(#813)', at: new Date(d.now() + 9 * 3600000).toISOString().slice(0, 10) };
        v.items.push(it); await loginTodoSave(d.pool, v); await loginAudit(d.pool, 'create', n, { text: it.text, why: '#813 로그인 만료 감지' });
    }
    const flag = { at: new Date(d.now()).toISOString(), done: false, todo_n: it.n, notified: false, why: String(why || '').slice(0, 120), host: os.hostname() };
    await cfgSet(LOGIN_FLAG, flag, d.pool);
    st.loginOpen = true;
    d.log(`대표 요금제 로그인 만료 표시 — 설정 ${LOGIN_FLAG} · 대표 할 일 ${it.n}번(서버가 텔레그램 1회)`);
    return { flagged: true, todo_n: it.n };
}
async function loginRecovered(deps) {
    const d = Object.assign({ pool, log, now: Date.now }, deps || {});
    if (st.loginOpen === false && !(deps && deps.force)) return { skipped: 'closed' };
    const cur = ((await d.pool.query(`SELECT value FROM agent_office_config WHERE key = $1`, [LOGIN_FLAG])).rows[0] || {}).value || null;
    if (!cur || cur.done) { st.loginOpen = false; return { skipped: 'none' }; }
    const v = await loginTodoLoad(d.pool);
    const it = v.items.find(x => !x.done && (x.n === cur.todo_n || x.text === LOGIN_TODO_TEXT));
    if (it) { it.done = true; it.done_at = new Date(d.now() + 9 * 3600000).toISOString().slice(0, 10); await loginTodoSave(d.pool, v); await loginAudit(d.pool, 'update', it.n, { done: true, text: it.text, why: '#813 대표 요금제 다시 성공(/login)' }); }
    await cfgSet(LOGIN_FLAG, Object.assign({}, cur, { done: true, done_at: new Date(d.now()).toISOString() }), d.pool);
    st.loginOpen = false;
    d.log(`대표 요금제 다시 성공 — 로그인 만료 표시 내림${it ? ` · 대표 할 일 ${it.n}번 done` : ''}`);
    return { cleared: true, todo_n: it ? it.n : null };
}

function runDesk(order, key, opt) {  // key 가 null 이면 콘솔 키 없이(대표 요금제로) 돈다 · opt = { model, prompt, stream, runId, live }
    opt = opt || {};
    return new Promise(resolve => {
        fs.mkdirSync(LOG_DIR, { recursive: true });
        const outPath = path.join(LOG_DIR, `order-${order.id}.log`);
        const out = fs.openSync(outPath, 'a');
        const env = Object.assign({}, process.env);
        if (key) env.ANTHROPIC_API_KEY = key; else delete env.ANTHROPIC_API_KEY;
        // #829 지시 전문은 명령줄 인자가 아니라 stdin 으로 준다(-p 는 인자 문장이 없으면 stdin 전체를 문장으로 읽음) — 명령줄 길이 상한(ENAMETOOLONG)·프로세스 목록 노출 제거 · --add-dir 가 문장을 폴더로 삼키는 함정도 사라짐
        const promptText = (opt.prompt || promptFor(order)) + (opt.clobe ? opt.clobe.note : '');   // #1401-D 클로브가 붙은 실행만 쪽지 한 덩이
        const m0 = opt.model || MODEL, m1 = fast.cliModel(m0, opt.ctx1m, !!key);   // #1408 문맥 창 100만 못 박기(이름 꼬리 [1m])
        const args = ['-p', '--model', m1, '--dangerously-skip-permissions', '--add-dir', ROOT];
        // #1401-D 클로브AI = 이 실행 한 번에만 붙임(--mcp-config) + 문지기 훅(--settings) · 열린 도구 이름은 환경 변수로(clobe-gate.js 가 그 이름만 통과)
        delete env.CLOBE_RAW_DIR;
        if (opt.clobe && !opt.clobe.fail) { args.push(...opt.clobe.args.filter(a => !(opt.lean && a === '--strict-mcp-config'))); env.CLOBE_ALLOW = opt.clobe.allow; env.CLOBE_ORDER = String(order.id); if (opt.clobe.lane === 'sync') { env.CLOBE_RAW_DIR = path.join(DESK_DIR, `.scratch${order.id}`, 'clobe-raw'); env.MAX_MCP_OUTPUT_TOKENS = clobe.MCP_OUT; } /* 손 받기도 응답 원문을 받아 둠(#1401-D4) */ }
        else { delete env.CLOBE_ALLOW; delete env.CLOBE_ORDER; }
        if (opt.stream) args.push('--output-format', 'stream-json', '--verbose', '--include-partial-messages');
        // 가볍게: 대표 개인 설정(도구를 쓸 때마다 울리는 알림 훅·플러그인)과 외부 연결(MCP)을 창구 실행에서 뺀다.
        //   창구 규칙(★에이전트오피스의 CLAUDE.md·settings.json)은 그대로 읽는다 · 생각 깊이는 종전 값(high)을 그대로 준다.
        if (opt.lean) args.push('--setting-sources', 'project,local', '--strict-mcp-config');
        if (opt.effort) args.push('--effort', opt.effort);
        if (opt.resume) args.push('--resume', opt.resume);   // #1334 같은 탭의 앞 대화
        const exe = findClaude();
        if (!exe) { try { fs.closeSync(out); } catch (_) { } return resolve({ code: -1, err: 'claude 실행 파일을 찾지 못했습니다', outPath, info: {} });
        }
        const child = spawnG(exe, args, { cwd: DESK_DIR, env, stdio: ['pipe', opt.stream ? 'pipe' : out, out], windowsHide: true });
        kids.set(order.id, child); kidsSave();   // #799 · #829 pid 파일
        orph.track(child);   // #1446 그 아래 프로세스를 몇 초마다 적어 둠(claude 가 죽으면 손자가 tini 밑으로 옮겨 가 나무가 끊김)
        child.stdin.on('error', () => { /* 바로 죽은 자식에 쓰려 한 경우 — exit 가 처리한다 */ });
        try { child.stdin.end(promptText); } catch (e) { /* 위 error 핸들러로 */ }   // #829 문장 전체를 넣고 닫는다 — 닫아야 -p 가 읽기를 끝내고 시작한다
        let done = false;
        const info = {};
        const mv = mover(order, opt);   // #1334
        if (opt.stream) {
            // #498 도구 호출은 「지금 하는 일」 한 줄로, 답변 글은 적는 대로 미리 보여 준다(기록 실패는 처리에 영향 없음)
            const watcher = fast.streamWatcher({
                text: opt.livetext, onSession: s => { info.session_id = s; },   // #1334
                onStep: text => {
                    mv.step(text);
                    if (!opt.runId) return;
                    appendStep(opt.runId, 'work', text).then(() => heartbeat('busy', order.id)).catch(e => log('단계 기록 실패(무시): ' + e.message));
                },
                onLive: text => {
                    if (!opt.live) return;
                    pool.query(`UPDATE pending_orders SET result = $2 WHERE id = $1 AND status = '처리중'`,
                        [order.id, JSON.stringify(Object.assign({ type: 'live', text: String(text).slice(0, 20000) }, mv.act()))]).catch(e => log('미리 보기 기록 실패(무시): ' + e.message));
                },
                onResult: r => { Object.assign(info, r); const cn = fast.ctxNote(r, m1 !== m0); if (cn) log(`#${order.id} ${cn}`); },   // #1408
            });
            let buf = '';
            child.stdout.setEncoding('utf8');   // 한글이 조각 경계에서 깨지지 않게
            child.stdout.on('data', d => {
                mv.out();
                try { fs.writeSync(out, d); } catch (_) { /* 기록 실패는 무시 */ }
                buf += d;
                let i;
                while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i); buf = buf.slice(i + 1); try { watcher.line(line); } catch (e) { /* 한 줄 해석 실패는 무시 */ } }
            });
        }
        const finish = r => { if (done) return; done = true; clearTimeout(timer); mv.stop(); try { orph.reap(child, '#' + order.id, { log }); } catch (e) { log('정리 실패(무시): ' + e.message); } if (kids.get(order.id) === child) { kids.delete(order.id); kidsSave(); } try { fs.closeSync(out); } catch (_) { /* 이미 닫힘 */ } resolve(r); };
        const timer = opt.noTimeout && opt.stream ? null : setTimeout(() => {   // #1334 no_timeout = 총 시간 제한 없음(흘려 보기를 끄면 움직임을 못 보므로 종전 25분)
            log(`#${order.id} 25분을 넘겨 중단`);
            try { child.kill(); } catch (e) { /* 이미 끝남 */ }
        }, RUN_TIMEOUT_MS);
        child.on('error', e => finish({ code: -1, err: e.message, outPath, info }));
        child.on('exit', code => finish({ code, outPath, info }));
    });
}

// ── #498 ③ 켜 둔 창구 — 지시마다 새로 켜지 않고, 한 번 켠 창구를 잠깐 살려 두었다가 다음 지시에 다시 쓴다
//   워커 실측(10/2): 살려 둔 프로세스도 준 키를 그대로 따르고(요금 분리 유지), 「/clear」를 넣으면 앞 대화를 잊는다(지시끼리 섞이지 않음).
//   요금·모델은 프로세스마다 정해지므로 (요금 종류 × 모델)별로 하나씩 둔다. 20분 동안 일이 없으면 끈다(메모리 약 230MB씩).
//   끄는 법: agent_office_config 'desk_fast' 에 {"warm":false}. 살려 둔 창구가 죽었거나 바쁘면 종전처럼 새로 켠다.
const warm = new Map();
const WARM_IDLE_MS = 20 * 60 * 1000;
const PARALLEL = Math.max(1, Math.min(8, parseInt(process.env.DESK_PARALLEL, 10) || 4));   // #503(대표 10/3 「창구 4개」): 동시에 돌리는 창구 수
const WARM_MAX = PARALLEL;
const warmKey = (key, model, effort, ctx1m) => (key ? 'key' : 'sub') + ':' + fast.cliModel(model, ctx1m, !!key) + (effort ? ':' + effort : '');   // #1408 꼬리가 붙는 실행은 따로 켬(설정을 바꾸면 새 창구)
function warmSpawn(key, model, lean, effort, ctx1m) {
    const exe = findClaude();
    if (!exe) return null;
    const env = Object.assign({}, process.env);
    if (key) env.ANTHROPIC_API_KEY = key; else delete env.ANTHROPIC_API_KEY;
    const args = ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--include-partial-messages',
        '--model', fast.cliModel(model, ctx1m, !!key), '--dangerously-skip-permissions', '--add-dir', ROOT];
    if (lean) args.push('--setting-sources', 'project,local', '--strict-mcp-config');
    if (effort) args.push('--effort', effort);
    const child = spawnG(exe, args, { cwd: DESK_DIR, env, stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
    const w = { k: warmKey(key, model, effort, ctx1m), child, busy: false, dead: false, last: Date.now(), onOut: null, onLine: null, onExit: null, used: 0 };
    let buf = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', d => {
        if (w.onOut) w.onOut();   // #1334
        buf += d;
        let i;
        while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i); buf = buf.slice(i + 1); if (w.onLine) { try { w.onLine(line); } catch (e) { /* 무시 */ } } }
    });
    const gone = () => { if (w.dead) return; w.dead = true; if (warm.get(w.k) === w) warm.delete(w.k); if (w.onExit) { try { w.onExit(); } catch (e) { /* 무시 */ } } };
    child.on('exit', gone);
    child.on('error', gone);
    child.stdin.on('error', () => { /* 이미 닫힌 창구에 쓰려 한 경우 — exit 가 처리한다 */ });
    warm.set(w.k, w);
    return w;
}
function warmSend(w, text) {
    w.child.stdin.write(JSON.stringify({ type: 'user', message: { role: 'user', content: [{ type: 'text', text }] } }) + '\n');
}
function warmEnd(w) { try { w.child.stdin.end(); } catch (e) { /* 무시 */ } setTimeout(() => { if (!w.dead) { try { w.child.kill(); } catch (e) { /* 무시 */ } } }, 5000).unref(); }
function warmReap(all) {
    for (const w of warm.values()) if (!w.busy && (all || Date.now() - w.last > WARM_IDLE_MS)) { warm.delete(w.k); warmEnd(w); }
}
function runWarm(order, key, opt) {
    const model = opt.model || MODEL;
    let w = warm.get(warmKey(key, model, opt.effort, opt.ctx1m));
    const reused = !!(w && !w.dead && !w.busy);
    if (!reused && !(w && w.busy)) {
        // 살려 두는 창구는 2개까지 — 넘으면 가장 오래 쉰 것을 끈다(메모리 아끼기)
        const idle = [...warm.values()].filter(x => !x.busy).sort((a, b) => a.last - b.last);
        while (warm.size >= WARM_MAX && idle.length) { const x = idle.shift(); warm.delete(x.k); warmEnd(x); }
    }
    if (!reused) w = (w && w.busy) ? null : warmSpawn(key, model, opt.lean, opt.effort, opt.ctx1m);
    if (!w) return runDesk(order, key, opt);   // 살려 둔 창구가 바쁘거나 못 켰으면 종전 방식
    return new Promise(resolve => {
        fs.mkdirSync(LOG_DIR, { recursive: true });
        const outPath = path.join(LOG_DIR, `order-${order.id}.log`);
        const out = fs.openSync(outPath, 'a');
        const info = { warm: reused ? 'reused' : 'new' };
        let done = false;
        const mv = mover(order, opt);   // #1334
        const finish = code => {
            if (done) return; done = true; clearTimeout(timer); mv.stop(); w.onOut = null;
            try { orph.reap(w.child, '#' + order.id, { log }); } catch (e) { log('정리 실패(무시): ' + e.message); }   // #1446 켜 둔 창구는 지시 시작 때 있던 것(base)은 두고 그 뒤 생긴 것만
            if (kids.get(order.id) === w.child) { kids.delete(order.id); kidsSave(); }   // #799 · #829
            try { fs.closeSync(out); } catch (_) { /* 이미 닫힘 */ }
            w.onExit = null;
            if (w.dead) { w.onLine = null; return resolve({ code, outPath, info }); }
            // 다음 지시와 섞이지 않게 앞 대화를 비운다 — 비우기가 끝나야 다시 쓸 수 있다(15초 안에 안 끝나면 끈다)
            const guard = setTimeout(() => { if (warm.get(w.k) === w) warm.delete(w.k); warmEnd(w); }, 15000);
            w.onLine = line => { if (line.includes('"type":"result"')) { clearTimeout(guard); w.onLine = null; w.busy = false; w.last = Date.now(); w.used++; } };
            try { warmSend(w, '/clear'); } catch (e) { clearTimeout(guard); if (warm.get(w.k) === w) warm.delete(w.k); warmEnd(w); }
            resolve({ code, outPath, info });
        };
        const watcher = fast.streamWatcher({
            text: opt.livetext, onSession: s => { info.session_id = s; },   // #1334
            onStep: text => { mv.step(text); if (opt.runId) appendStep(opt.runId, 'work', text).then(() => heartbeat('busy', order.id)).catch(e => log('단계 기록 실패(무시): ' + e.message)); },
            onLive: text => {
                if (!opt.live) return;
                pool.query(`UPDATE pending_orders SET result = $2 WHERE id = $1 AND status = '처리중'`,
                    [order.id, JSON.stringify(Object.assign({ type: 'live', text: String(text).slice(0, 20000) }, mv.act()))]).catch(e => log('미리 보기 기록 실패(무시): ' + e.message));
            },
            onResult: r => { Object.assign(info, r); const cn = fast.ctxNote(r, fast.cliModel(model, opt.ctx1m, !!key) !== model); if (cn) log(`#${order.id} ${cn}`); finish(r.is_error ? 1 : 0); },   // #1408
        });
        const timer = opt.noTimeout ? null : setTimeout(() => { log(`#${order.id} 25분을 넘겨 중단`); try { w.child.kill(); } catch (e) { /* 이미 끝남 */ } }, RUN_TIMEOUT_MS);   // #1334
        w.onOut = () => mv.out();
        w.busy = true;
        kids.set(order.id, w.child); kidsSave();   // #799 · #829
        orph.track(w.child, { base: orph.baseOf(w.child) });   // #1446
        w.onLine = line => { try { fs.writeSync(out, line + '\n'); } catch (_) { /* 무시 */ } watcher.line(line); };
        w.onExit = () => finish(-1);
        try { warmSend(w, opt.prompt); } catch (e) { finish(-1); }
    });
}

// node 스크립트 한 개를 돌려 출력을 받는다(AI 없음)
function runNode(script, args, timeoutMs) {
    return new Promise(resolve => {
        const child = spawn(process.execPath, [path.join(__dirname, script)].concat(args || []), { cwd: ROOT, env: process.env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
        let out = '', err = '', done = false;
        const finish = code => { if (done) return; done = true; clearTimeout(timer); resolve({ code, out, err }); };
        const timer = setTimeout(() => { try { child.kill(); } catch (e) { /* 이미 끝남 */ } finish(-2); }, timeoutMs || 120000);
        child.stdout.on('data', d => { out += d.toString('utf8'); });
        child.stderr.on('data', d => { err += d.toString('utf8'); });
        child.on('error', e => { err += e.message; finish(-1); });
        child.on('exit', finish);
    });
}
// #498 ⑤ 중간발주 — AI 없이 바로: 회사프로그램과 같은 집계·그림(qty-image.js)을 돌려 결과만 올린다(콘솔 요금 0)
async function runDirectQty(order, got) {
    const say = t => got.run_id ? appendStep(got.run_id, 'work', t).catch(() => { }) : null;
    await say('📦 중간발주 집계 중 — 3채널 주문을 불러와요 (AI 없이 바로 · 1~2분)');
    const r = await runNode('qty-image.js', [], DIRECT_TIMEOUT_MS);
    fs.mkdirSync(LOG_DIR, { recursive: true });
    const resFile = path.join(LOG_DIR, `direct-${order.id}.json`);
    let payload;
    if (r.code === 0) {
        try { const a = fast.qtyAnswer(r.out); payload = { kind: 'answer', title: a.title, answer: a.answer, attachments: a.attachments }; }
        catch (e) { payload = { kind: 'error', error: '중간발주 집계 결과를 정리하지 못했어요: ' + e.message }; }
    } else {
        const why = (r.err || r.out || '').split(/\r?\n/).filter(Boolean).slice(-1)[0] || (r.code === -2 ? '시간이 너무 오래 걸렸어요' : '알 수 없는 오류');
        payload = { kind: 'error', error: '중간발주를 집계하지 못했어요 — ' + String(why).replace(/^ERR\s*/, '').slice(0, 300) + ' (잠시 뒤 다시 눌러 주세요. 송장변환 > 중간발주에서도 바로 볼 수 있어요)' };
    }
    fs.writeFileSync(resFile, JSON.stringify(payload));
    const up = await runNode('respond.js', [String(order.id), resFile], 120000);
    if (up.code !== 0) log(`#${order.id} 바로 처리 결과 올리기 실패: ${(up.err || up.out).slice(0, 200)}`);
    return { code: up.code === 0 ? 0 : 1, outPath: resFile, info: { direct: true } };
}

// ── #598 A: 최종발주 메모 읽기 — 앞서 판정한 같은 메모는 다시 묻지 않는다(규칙·열쇠 = fast.memoPlan · 끄기 = desk_fast {"memo_reuse":false})
//   앞 판정 보관함 = ~/.akkome/memo-reuse.json(7일 · 열쇠는 해시). 서버는 결과를 화면이 받아 가면 지우므로(손님 글 보관 안 함) DB 에는 앞 판정이 없다.
//   돌려주는 값: null(재사용 안 함 · 종전대로) / { all:true, payload }(새 메모 0건 → AI 없이 바로) / { part:true }(새 메모만 자료 파일에 남김 · 합치기는 respond.js)
const MEMO_CACHE = path.join(os.homedir(), '.akkome', 'memo-reuse.json');
const memoSide = id => path.join(LOG_DIR, 'memo-reuse-' + id + '.json');
function memoPrepare(order, got) {
    const fm = got.final_order_memo;
    try { fs.unlinkSync(memoSide(order.id)); } catch (e) { /* 앞 시도의 쪽지 없음 */ }
    const payload = JSON.parse(fs.readFileSync(fm.payload_path, 'utf8'));
    if (payload.type !== 'fo_memo' || !Array.isArray(payload.items) || !payload.items.length) return null;
    const rules = fs.readFileSync(fm.rules, 'utf8');
    let cache = null; try { if (fs.existsSync(MEMO_CACHE)) cache = JSON.parse(fs.readFileSync(MEMO_CACHE, 'utf8')); } catch (e) { cache = null; log(`#${order.id} 앞 판정 보관함을 읽지 못함 — 전부 새로 읽음: ${e.message}`); }
    const plan = fast.memoPlan(payload, cache, rules, Date.now());
    fs.mkdirSync(LOG_DIR, { recursive: true });
    if (!plan.fresh.length) {
        const items = plan.reused;
        return { all: true, n: items.length, payload: { kind: 'answer', title: `메모 ${items.length}건 읽음`, answer: `${fast.memoSummary(items)} (앞 판정 재사용 ${items.length}건)`, data: { items } } };
    }
    // 쪽지: 이번에 읽은 판정을 보관함에 넣을 열쇠 + 합칠 앞 판정(없으면 빈 목록 — 보관만 한다)
    fs.writeFileSync(memoSide(order.id), JSON.stringify({ keys: plan.keys, reused: plan.reused, order: plan.order, total: plan.total }));
    if (!plan.reused.length) return { part: true, reused: 0, fresh: plan.fresh.length };
    fs.writeFileSync(fm.payload_path, JSON.stringify(Object.assign({}, payload, { items: plan.fresh }), null, 1));   // 새 메모만(원래 i 그대로)
    fm.count = plan.fresh.length;
    return { part: true, reused: plan.reused.length, fresh: plan.fresh.length };
}
async function runMemoReuse(order, got, m) {
    fs.mkdirSync(LOG_DIR, { recursive: true });
    const resFile = path.join(LOG_DIR, `direct-${order.id}.json`);
    fs.writeFileSync(resFile, JSON.stringify(m.payload));
    const up = await runNode('respond.js', [String(order.id), resFile], 120000);
    try { fs.unlinkSync(resFile); } catch (e) { /* 무시 */ }   // 판정 글이 들어 있어 남기지 않는다
    try { fs.unlinkSync(got.final_order_memo.payload_path); } catch (e) { /* 이미 없음 */ }
    if (up.code !== 0) log(`#${order.id} 앞 판정 재사용 결과 올리기 실패: ${(up.err || up.out).slice(0, 200)}`);
    return { code: up.code === 0 ? 0 : 1, outPath: '', info: { direct: true } };
}

// ── #598 B: 되묻기에 실어 둔 명령(result.plan) — 답이 화면 버튼 글 「[이대로 진행]」이면 AI 없이 그 명령만 실행(끄기 = desk_fast {"plan":false})
//   조건(하나라도 아니면 null → 종전 AI 길): 원 지시가 창구의 되묻기(clarify) · plan 이 허용 목록 통과 · 원 지시와 답 모두 대표 계정(승인 없이 바로 실행하는 계정 — get.js from_role admin 과 같은 기준)
//   · 그 되묻기에 「[이대로 진행]」을 실행한 적이 없음(두 번 보내는 일 방지). 직원 지시는 종전대로 AI → 승인 흐름.
async function planLookup(order) {
    if (!order.reply_to || order.has_image || order.status !== '대기' || !fast.planGo(order.content)) return null;
    const p = (await pool.query(`SELECT id, status, result, created_by_id FROM pending_orders WHERE id = $1 AND is_deleted = false`, [order.reply_to])).rows[0];
    if (!p || !p.result || p.result.type !== 'clarify' || !['질문', '질문종결'].includes(p.status)) return null;
    const chk = fast.planCheck(p.result.plan);
    if (!chk.ok) { if (p.result.plan) log(`#${order.id} 정해 둔 명령을 쓰지 않음 — ${chk.why} (종전 AI 길)`); return null; }
    if (!order.created_by_id || !p.created_by_id) return null;
    const us = (await pool.query(`SELECT id FROM users WHERE id = ANY($1::int[]) AND deleted_at IS NULL AND role = 'admin' AND position = '대표'`, [[order.created_by_id, p.created_by_id]])).rows.map(r => Number(r.id));
    if (!us.includes(Number(order.created_by_id)) || !us.includes(Number(p.created_by_id))) return null;
    // 두 번 실행 방지: 같은 되묻기에 이미 실행한 답이 있거나(버튼 두 번), 이 지시가 실행 도중 끊긴 적이 있으면 다시 돌리지 않고 알린다
    const dup = (await pool.query(`SELECT id FROM pending_orders WHERE (reply_to = $1 OR id = $2) AND is_deleted = false AND result->>'plan_run' = 'yes' ORDER BY id LIMIT 1`, [p.id, order.id])).rows[0];
    if (dup || st.planTried.has(order.id)) return Object.assign(chk, { stop: dup && Number(dup.id) !== Number(order.id) ? `이 확인의 명령(${chk.label})은 앞에서 이미 실행했어요. 다시 실행하지 않았어요 — 더 필요한 것이 있으면 글로 지시해 주세요.` : `「${chk.label}」 실행이 도중에 끊겼어요. 어디까지 됐는지 모르므로 다시 실행하지 않았어요 — 상태를 확인해 달라고 글로 지시해 주세요.` });
    return chk;
}
function runScript(script, args, timeoutMs) {
    return new Promise(resolve => {
        const child = spawn(process.execPath, [path.join(__dirname, script)].concat(args), { cwd: ROOT, env: process.env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });   // 셸을 거치지 않는다(인자 배열 그대로)
        let out = '', err = '', done = false;
        const finish = code => { if (done) return; done = true; clearTimeout(timer); resolve({ code, out, err }); };
        const timer = setTimeout(() => { try { child.kill(); } catch (e) { /* 이미 끝남 */ } finish(-2); }, timeoutMs);
        child.stdout.on('data', d => { out += d.toString('utf8'); if (out.length > 400000) out = out.slice(-200000); });
        child.stderr.on('data', d => { err += d.toString('utf8'); if (err.length > 400000) err = err.slice(-200000); });
        child.on('error', e => { err += e.message; finish(-1); });
        child.on('exit', finish);
    });
}
async function runPlan(order, got, plan) {
    if (plan.stop) {
        const rf = path.join(LOG_DIR, `direct-${order.id}.json`); fs.mkdirSync(LOG_DIR, { recursive: true }); fs.writeFileSync(rf, JSON.stringify({ kind: 'error', error: plan.stop }));
        const u = await runNode('respond.js', [String(order.id), rf], 120000);
        return { code: u.code === 0 ? 0 : 1, outPath: rf, info: { direct: true } };
    }
    st.planTried.add(order.id);
    const say = t => got.run_id ? appendStep(got.run_id, 'work', t).catch(() => { }) : null;
    // 실행을 시작했다는 표시를 먼저 남긴다 — 도중에 꺼져도 같은 명령을 두 번 돌리지 않게(다시 시도는 AI 길로 간다)
    await pool.query(`UPDATE pending_orders SET result = $2 WHERE id = $1 AND status = '처리중'`, [order.id, JSON.stringify({ type: 'live', text: `실행 중: ${plan.label}`, plan_run: 'yes' })]);
    const runs = [];
    for (const [i, c] of plan.cmds.entries()) {
        await say(`▶ ${plan.label} (${i + 1}/${plan.cmds.length}) — AI 없이 정해 둔 명령 그대로`);
        const args = c.args.map(a => a === '{id}' ? String(order.id) : a);
        const r = await runScript(c.script, args, RUN_TIMEOUT_MS - 60000);
        runs.push({ script: c.script, args, code: r.code, out: r.out, err: r.err });
        log(`#${order.id} 정해 둔 명령 ${i + 1}/${plan.cmds.length} ${c.script} ${args[0] || ''} → exit ${r.code}`);
        if (r.code !== 0) break;
    }
    fs.mkdirSync(LOG_DIR, { recursive: true });
    const resFile = path.join(LOG_DIR, `direct-${order.id}.json`);
    fs.writeFileSync(resFile, JSON.stringify(fast.planAnswer(plan.label, runs, plan.cmds.length)));
    const up = await runNode('respond.js', [String(order.id), resFile], 120000);
    if (up.code !== 0) log(`#${order.id} 정해 둔 명령 결과 올리기 실패: ${(up.err || up.out).slice(0, 200)}`);
    else await pool.query(`UPDATE pending_orders SET result = result || '{"plan_run":"yes"}'::jsonb WHERE id = $1`, [order.id]).catch(() => { });
    return { code: up.code === 0 ? 0 : 1, outPath: resFile, info: { direct: true } };
}

// #474 요금 나누기(대표 확정 2026-09-30): 대표 본인 계정이 넣은 지시 = 이 PC에 로그인된 대표 요금제(키 없이 실행),
//   그 밖의 모든 지시(조가영 포함) = 콘솔 API 키. 개인 요금제는 본인 것만 처리해야 하기 때문이다.
//   누가 대표인지 = agent_office_config 'desk_subscription_users' {ids:[...]} · 없으면 username 'admin' 한 명.
let subIds = null, subAt = 0;
async function subscriptionUsers() {
    if (subIds && Date.now() - subAt < 300000) return subIds;
    try {
        const c = await cfgGet('desk_subscription_users');
        if (c && Array.isArray(c.ids) && c.ids.length) subIds = new Set(c.ids.map(Number));
        else subIds = new Set((await pool.query(`SELECT id FROM users WHERE username = 'admin' AND deleted_at IS NULL`)).rows.map(r => r.id));
    } catch (e) { subIds = subIds || new Set(); }
    subAt = Date.now();
    return subIds;
}

// #813 ④(대표 10/21 「고」) 같은 지시 묶기 — 같은 사람이 DUP_SEC 안에 같은 지시를 또 보내면(아침 정산 이미지 2번 등 · 같은 질문이 두 번 나가던 것)
//   둘째는 첫째가 끝날 때까지 집지 않는다. 첫째가 질문 → 둘째 = 「앞 지시(#n)에서 같은 내용을 묻고 있어요」 질문종결 · 완료 → 「앞 지시 #n 결과와 같음」 완료
//   · 판독완료·확인표작성·승인대기·안내 → 안내(정산 두 번 저장 막기) · 오류·취소·반려·질문종결 → 묶지 않고 둘째를 그대로 처리.
//   같음 = 글(공백 빼고) · 이어서 지시 대상(reply_to) · 첨부 이름 · 첨부 자료(payload) · 그림(md5) 전부 같을 때만(보수적 — 하나라도 다르면 안 묶음).
//   집어 주는 --id/--ids 시험 길은 묶지 않는다(번호를 사람이 고름) · 시험 번호 계정(#638)은 nextOrder 가 원래 안 집음.
const DUP_SEC = parseInt(process.env.DESK_DUP_SEC, 10) || 120;
const DUP_WAIT = ['대기', '처리중', '승인됨'], DUP_ROUTE = ['판독완료', '확인표작성', '승인대기', '안내'];
const dupGo = new Set();   // 묶지 않기로 정한 지시(앞 = 더 작은 번호라 나중에 앞 지시가 새로 생길 일은 없다)
async function dupParent(o, p) {
    if (o.created_by_id == null) return null;
    const r = await p.query(
        `SELECT a.id, a.status, a.result->>'dup_of' AS dup_of
           FROM pending_orders a JOIN pending_orders b ON b.id = $1
          WHERE a.is_deleted = false AND a.id < b.id AND a.created_by_id = b.created_by_id
            AND b.payload IS NULL AND COALESCE(b.content, '') NOT LIKE '[%'   -- 사람이 친 지시만 · 화면이 만든 지시(「[최종발주 메모 읽기]」·「[계산서 정리]」 등 = 자기 번호 결과를 기다림)는 안 묶음
            AND a.created_at >= b.created_at - make_interval(secs => $2::int) AND a.created_at <= b.created_at
            AND regexp_replace(COALESCE(a.content, ''), '\\s', '', 'g') = regexp_replace(COALESCE(b.content, ''), '\\s', '', 'g')   -- 템플릿 글자라 \\ 두 번(SQL 에는 \s 하나)
            AND a.reply_to IS NOT DISTINCT FROM b.reply_to AND COALESCE(a.file_name, '') = COALESCE(b.file_name, '')
            AND md5(COALESCE(a.payload::text, '')) = md5(COALESCE(b.payload::text, ''))
            AND ((a.image_data IS NULL AND b.image_data IS NULL) OR md5(a.image_data::text) = md5(b.image_data::text))
            AND md5(COALESCE((to_jsonb(a)->'image_more')::text, '')) = md5(COALESCE((to_jsonb(b)->'image_more')::text, ''))   -- #1104-b 글+사진 여러 장 = 둘째 장부터도 같아야 같은 지시(1장 지시 = 둘 다 빈 값 = 종전 · 칸 없는 DB 에서도 안 죽게 to_jsonb)
          ORDER BY a.id DESC LIMIT 1`, [o.id, DUP_SEC]);
    return r.rows[0] || null;
}
async function dupDecide(o, deps) {   // → 'go'(그대로 처리) | 'wait'(앞 지시 끝날 때까지 안 집음) | 'resolved'(둘째를 닫음)
    const d = Object.assign({ pool, log, audit: require('./_db').audit }, deps || {});
    if (dupGo.has(o.id)) return 'go';
    const a = await dupParent(o, d.pool);
    if (!a) { dupGo.add(o.id); return 'go'; }
    if (DUP_WAIT.includes(a.status)) return 'wait';
    const first = a.dup_of ? Number(a.dup_of) : a.id;
    let status, result;
    if (a.status === '질문') { status = '질문종결'; result = { type: 'clarify', question: `앞 지시(#${first})에서 같은 내용을 묻고 있어요 — 그쪽에 답해 주세요.`, summary: '같은 지시', by: 'desk', dup_of: first }; }
    else if (a.status === '완료') { status = '완료'; result = { type: 'desk_answer', title: '앞 지시와 같음', answer: `앞 지시 #${first} 와 같은 내용이라 다시 처리하지 않았어요 — #${first} 결과를 봐 주세요.`, by: 'desk', dup_of: first }; }
    else if (DUP_ROUTE.includes(a.status)) { status = '안내'; result = { type: 'route', notice: `같은 내용(같은 그림)을 앞 지시 #${first} 에서 처리하고 있어요 — 두 번 올리지 않도록 이 지시는 닫았어요.`, summary: '같은 지시', dup_of: first }; }
    else { dupGo.add(o.id); return 'go'; }
    const u = await d.pool.query(`UPDATE pending_orders SET status = $2, result = $3::jsonb, processed_at = NOW() WHERE id = $1 AND status IN ('대기', '승인됨') RETURNING id`, [o.id, status, JSON.stringify(result)]);
    if (!u.rows.length) return 'wait';
    d.log(`#${o.id} 같은 지시 묶음 — 앞 지시 #${first}(${a.status}) → ${status}`);
    try { await d.audit('desk_dup', o.id, { status, dup_of: first, parent_status: a.status }); } catch (e) { /* 기록 실패는 무시 */ }
    return 'resolved';
}

// #1401-D 클로브AI(clobe MCP) — 이 지시에 클로브를 붙일지·어느 도구를 열지(clobe.js plan) · 꺼져 있으면 null = 종전과 글자 그대로
//   설정 agent_office_config 'clobe_desk' {enabled, read_users:[대표·조가영 id], read, issue, sync, mcp_config} — 60초에 한 번만 읽음(지시마다 조회 0)
//   붙일 때 필요한 것 = 나스 ~/.akkome/clobe-mcp.json(없으면 안 붙임 + 로그 한 줄) · 훅 설정 파일은 실행마다 새로 씀(창구가 고쳐 놓아도 다음 실행엔 원래대로)
let clobeCfg = null, clobeCfgAt = 0;
async function clobePlanFor(order, deps) {
    const d = Object.assign({ pool, log, cfgGet, now: Date.now, exists: fs.existsSync, write: fs.writeFileSync, read: f => fs.readFileSync(f, 'utf8'), rm: f => fs.unlinkSync(f), gateTest: clobeGateTest }, deps || {});
    if (!clobeCfgAt || d.now() - clobeCfgAt > 60000 || (deps && deps.fresh)) { clobeCfg = await d.cfgGet('clobe_desk'); clobeCfgAt = d.now(); }
    if (!clobeCfg || clobeCfg.enabled !== true) return null;
    let anc = [], parentAsked = false;
    if (order.reply_to) {
        const r = await d.pool.query(
            `WITH RECURSIVE t AS (SELECT id, reply_to, content, status, result->>'type' AS rtype, 1 AS n FROM pending_orders WHERE id = $1 AND is_deleted = false
                                  UNION ALL SELECT p.id, p.reply_to, p.content, p.status, p.result->>'type', t.n + 1 FROM pending_orders p JOIN t ON p.id = t.reply_to WHERE t.n < 12 AND p.is_deleted = false)
             SELECT content, status, rtype, n FROM t ORDER BY n ASC`, [order.reply_to]);
        anc = r.rows.map(x => x.content || '');
        parentAsked = !!(r.rows[0] && ['질문', '질문종결'].includes(r.rows[0].status) && r.rows[0].rtype === 'clarify');
    }
    // 「발급」 확정 = 바로 앞 지시에서 문지기가 남긴 미리보기 표식이 10분 안일 때만(모델이 아니라 훅이 쓴 파일)
    let parentPreview = false, markFile = null, markOld = false;
    if (order.reply_to && parentAsked) { try { const mf = path.join(LOG_DIR, `clobe-preview-${Number(order.reply_to)}.json`); const at = Date.parse(JSON.parse(d.read(mf)).at); markFile = mf; parentPreview = Number.isFinite(at) && d.now() - at >= 0 && d.now() - at <= clobe.PREVIEW_MIN * 60000; markOld = !(d.now() - at <= clobe.PREVIEW_MIN * 60000); } catch (e) { parentPreview = false; } }
    const p = clobe.plan(clobeCfg, order, { ancestors: anc, parentAsked, parentPreview });
    // 표식은 한 번 쓰면(확정이 열림) 또는 10분이 지났으면 그 자리에서 지움(쌓임 방지 · 같은 표식으로 확정 두 번 X · 실패해도 무시)
    if (markFile && (markOld || (p && p.tools.includes(clobe.ISSUE_GO)))) { try { d.rm(markFile); } catch (e) { /* 무시 */ } }
    if (!p) return null;
    if (p.deny) return { fail: true, lane: 'deny', tools: [], args: [], allow: '', note: clobe.denyNote() };   // 발행 권한 없는 계정 = 클로브 안 붙이고 안내 쪽지만
    const mcpConfig = clobe.settings(clobeCfg).mcp_config || path.join(os.homedir(), '.akkome', 'clobe-mcp.json');
    if (!d.exists(mcpConfig)) { d.log(`#${order.id} 클로브 설정 파일 없음(${mcpConfig}) — 클로브 없이 종전대로`); return null; }
    // 설정 파일의 서버 열쇠가 정확히 clobe 하나일 때만(다른 서버가 섞였거나 이름이 다르면 안 붙임)
    let keys = null; try { keys = Object.keys(JSON.parse(String(d.read(mcpConfig)).replace(/^\uFEFF/, '')).mcpServers || {}); } catch (e) { keys = null; }
    if (!keys || keys.length !== 1 || keys[0] !== clobe.SERVER) { d.log(`#${order.id} 클로브 설정 파일 꼴이 다름(서버 열쇠 = ${keys ? keys.join(',') || '없음' : '못 읽음'}) — 클로브 없이`); return { fail: true, lane: p.lane, tools: [], args: [], allow: '', note: clobe.failNote('설정 파일 꼴') }; }
    // 문지기가 실제로 막는지 붙이기 직전에 한 번(훅은 exit 2 만 막는다 — 문지기가 죽거나 파일이 없으면 도구가 그냥 돎 = 열림) → 금지 이름 exit 2 · 열린 이름 exit 0 이 아니면 안 붙임
    const allow = clobe.allowEnv(p), gatePath = path.join(__dirname, 'clobe-gate.js');
    let gt = null; try { gt = d.gateTest(gatePath, allow, p.tools.find(t => t !== 'get_tax_invoice_issuances') || p.tools[0]); /* 발급 현황은 인자 조건이 있어 시험 도구로 안 씀 */ } catch (e) { gt = { ok: false, why: e.message }; }
    if (!gt || gt.ok !== true) { d.log(`#${order.id} 클로브 문지기 확인 실패(${gt && gt.why || '모름'}) — 클로브 없이`); return { fail: true, lane: p.lane, tools: [], args: [], allow: '', note: clobe.failNote('문지기') }; }
    fs.mkdirSync(LOG_DIR, { recursive: true });
    const isSync = p.lane === 'sync', settingsFile = path.join(LOG_DIR, isSync ? 'clobe-hook-sync.json' : 'clobe-hook.json');   // 받기 길은 원문 받는 훅이 더 붙은 따로 파일
    d.write(settingsFile, JSON.stringify(clobe.hookSettings(gatePath, process.execPath, isSync ? path.join(__dirname, 'clobe-raw.js') : null)));
    return { lane: p.lane, tools: p.tools, args: clobe.cliArgs(p, { mcpConfig, settingsFile }), allow, note: clobe.note(p) };
}
function clobeGateTest(gatePath, allow, openTool) {
    const run = name => require('child_process').spawnSync(process.execPath, [gatePath], { input: JSON.stringify({ tool_name: name }), env: Object.assign({}, process.env, { CLOBE_ALLOW: allow, CLOBE_ORDER: 'selftest' }), encoding: 'utf8', timeout: 3000, windowsHide: true });   // 문지기가 멈추면 3번 × 3초 = 최대 9초 뒤 「안 붙임」
    const no = run('mcp__clobe__zz_not_allowed_selftest'), no2 = run('mcp__other__anything'), yes = run(clobe.PREFIX + openTool);
    if (no.status !== 2 || no2.status !== 2) return { ok: false, why: `금지 이름이 안 막힘(exit ${no.status}/${no2.status})` };
    if (yes.status !== 0) return { ok: false, why: `열린 이름이 안 통과(exit ${yes.status})` };
    return { ok: true };
}

const ORDER_COLS = `o.id, o.status, o.created_by, o.created_by_id, (o.image_data IS NOT NULL) AS has_image, o.content, o.reply_to, o.file_name,
                    (SELECT p.content FROM pending_orders p WHERE p.id = o.reply_to) AS parent_content`;
async function nextOrder(onlyId) {
    const busyUsers = new Set([...st.running.values()].map(x => Number(x.by)));
    // #580 C: 그 사람의 돌고 있는 일이 전부 「정산 이미지 판독」이고 새 지시도 정산 이미지면 같이 돌린다(끄기 = desk_fast {"settlepar":false})
    const mixedUsers = new Set([...st.running.values()].filter(x => !x.settle).map(x => Number(x.by)));
    const sameUserBusy = o => o.created_by_id != null && busyUsers.has(Number(o.created_by_id))
        && !(!st.fast.off && st.fast.settlepar && fast.settleImage(o) && !mixedUsers.has(Number(o.created_by_id)));
    const blocked = o => st.running.has(o.id) || sameUserBusy(o)
        || (st.directBusy && !st.fast.off && st.fast.direct && fast.route(o, null).lane === 'direct_qty');
    if (onlyId) {
        const one = await pool.query(
            `SELECT ${ORDER_COLS} FROM pending_orders o WHERE o.id = $1 AND o.is_deleted = false AND o.status IN ('대기', '승인됨') AND NOT (o.content LIKE '[VM]%')`, [onlyId]);   // #1042: 「[VM]」 머리 지시는 작성자 무관 전부 VM 러너 몫(창구는 안 집음 · 대표 11/6)
        const o = one.rows[0] || null;
        return o && !blocked(o) ? o : null;
    }
    const r = await pool.query(
        `SELECT ${ORDER_COLS} FROM pending_orders o
         WHERE o.is_deleted = false AND o.status IN ('대기', '승인됨')
           AND o.content NOT LIKE '[검증469]%'
           AND NOT (o.content LIKE '[VM]%')   -- #1042: 「[VM]」 머리 지시는 작성자 무관 전부 VM 러너 몫(창구는 안 집음 · 대표 11/6)
           AND COALESCE(o.created_by_id, 0) < 990000   -- #638: 시험 번호 계정 지시는 스스로 집지 않는다(번호를 집어 주는 --ids 길은 그대로)
         ORDER BY (o.status = '승인됨') DESC, o.id ASC LIMIT 20`);
    // #503 같은 사람의 지시는 한 번에 하나(이어서 지시가 앞 답을 받아야 하므로 차례를 지킨다) · 돌고 있는 건 제외 · 중간발주(바로 처리)는 조회 통로가 하나라 한 번에 하나
    for (const o of r.rows) {
        if (blocked(o)) continue;
        let dd = 'go';
        if (typeof dupDecide === 'function') { try { dd = await dupDecide(o); } catch (e) { dd = 'go'; try { log(`#${o.id} 같은 지시 확인 실패(무시 · 그대로 처리): ${e.message}`); } catch (_) { /* 무시 */ } } }   // #813 ④ (구간만 떼어 도는 검증에선 함수가 없음 = 종전대로)
        if (dd === 'go') return o;
    }
    return null;
}

async function writeState() {
    await cfgSet('desk_launcher', {
        at: new Date().toISOString(), host: os.hostname(), on: !!st.active, busy: st.running.size > 0, running: [...st.running.keys()], parallel: PARALLEL, note: st.note,
        last_done: st.lastDone, handled_req_at: st.handledReqAt, mode: 'headless', fast: st.fast.off ? 'off' : 'on',
    });
}

const firstRunning = () => { const it = st.running.keys().next(); return it.done ? null : it.value; };
// #829(위험 5): heartbeat 에 돌고 있는 지시 전부(order_ids · PARALLEL 4) — 종전엔 한 id 만 적어 다른 창구의 recoverOrphans 가 나머지 3건을 「대기」로 되돌릴 틈이 있었다 · order_id(첫 번째)는 종전 그대로
async function heartbeat(state, orderId) {
    const ids = [...st.running.keys()];
    await cfgSet('desk_heartbeat', { at: new Date().toISOString(), state, order_id: orderId || ids[0] || null, order_ids: ids });
}
async function handle(order, key) {
    st.running.set(order.id, { by: order.created_by_id, at: Date.now(), settle: fast.settleImage(order) });   // settle = 정산 이미지 판독(#580 C)
    await heartbeat('busy', firstRunning() || order.id);
    await writeState();
    // #475 처리하는 동안에도 「살아 있다」는 신호를 계속 보낸다.
    //   종전엔 시작할 때 한 번만 보내 2분 넘게 걸리는 지시는 화면이 「자리 비움」으로 바뀌었다(PC가 꺼진 것으로 오해).
    const keep = setInterval(async () => {
        try {
            const cur = (await pool.query(`SELECT status FROM pending_orders WHERE id = $1`, [order.id])).rows[0];
            const open = !cur || ['대기', '처리중', '승인됨'].includes(cur.status);
            if (open) await heartbeat('busy', firstRunning() || order.id); else if (!st.running.size) await heartbeat('idle');
            await writeState();
        } catch (e) { log('처리 중 신호 실패(무시): ' + e.message); }
    }, BEAT_MS);
    const ender = endWatcher(order.id);   // #799 사람이 채팅 종료하면 돌던 창구를 끔
    const f = st.fast;
    const thrOn = fast.threadOn(f, order.created_by_id);   // #1334 이 계정에 켰나
    if (f.owner_opus && thrOn) { try { order.owner = (await subscriptionUsers()).has(Number(order.created_by_id)); } catch (e) { /* 종전 길 */ } }   // #1334 대표 지시 = Opus 고정
    const rt = f.off ? { lane: 'ai', model: MODEL, why: '종전 방식' }
        : fast.route(order, f.route ? FORCED_MODEL : (FORCED_MODEL || 'opus'));
    if (rt.lane === 'direct_qty' && !f.direct) { rt.lane = 'ai'; rt.model = MODEL; rt.why = '바로 처리 꺼짐'; }
    // #598 B: 되묻기에 실어 둔 명령 + 화면 버튼 답 「[이대로 진행]」 → AI 없이 그 명령만(미리 받기가 켜져 있을 때)
    let plan = null;
    if (rt.lane === 'ai' && !f.off && f.plan && f.prefetch) { try { plan = await planLookup(order); } catch (e) { plan = null; log(`#${order.id} 정해 둔 명령 확인 실패(종전 AI 길): ${e.message}`); } }
    if (plan) { rt.lane = 'plan'; rt.model = null; rt.why = '정해 둔 명령 — AI 없이'; }
    log(`#${order.id} 처리 시작 (${order.status} · ${order.created_by || '-'} · ${rt.lane === 'ai' ? (key ? '콘솔' : '대표 요금제') + ' · ' + rt.model : 'AI 없음'} · ${rt.why})`);
    const t0 = Date.now();
    let r = { code: -1, outPath: '', info: {} };
    let pick = null;   // #1334 대표 요금제 계정이 화면에서 고른 모델(콘솔 키로 도는 지시·직원은 해당 없음)
    if (rt.lane === 'ai' && f.model_pick && !f.off && !key && !FORCED_MODEL && rt.why !== '정산 이미지 판독') { try { if ((await subscriptionUsers()).has(Number(order.created_by_id))) pick = fast.pickModel(await cfgGet('desk_model'), order.created_by_id, !!st.tries.get(order.id)); } catch (e) { log(`#${order.id} 고른 모델 확인 실패(종전 길): ${e.message}`); } }
    let thrDone = null;   // #1334 이번에 쓴 세션(끝나면 탭에 기록)
    try {
        // 미리 받기: 대기 프로그램이 지시를 집어(처리중) 내용을 문장에 넣어 준다. 끄면 종전처럼 창구가 get.js로 받는다.
        let got = null;
        if (rt.lane !== 'ai' || f.prefetch) {
            got = await claim(order.id);
            if (!got.ok) { log(`#${order.id} 다른 곳에서 이미 집어 감 — 건너뜀`); got = null; r = { code: 0, outPath: '', info: { skipped: true } }; }
        }
        if (pick && !(got && got.final_order_memo)) { if (pick !== rt.model) log(`#${order.id} 고른 모델 ${pick}`); rt.model = pick; }   // #1334
        // 어느 길로 처리하는지 화면에 한 줄(답변 옆 작은 표시로도 쓰인다)
        // #598 A: 최종발주 메모 읽기 — 앞 판정 재사용(전부 같으면 AI 없이 · 일부면 새 메모만 자료 파일에 남긴다)
        let memo = null;
        if (got && rt.lane === 'ai' && !f.off && f.memo_reuse && f.prefetch && got.final_order_memo && /^(\[검증469\]\s*)?\[최종발주 메모 읽기\]/.test(order.content || '')) {
            try { memo = memoPrepare(order, got); } catch (e) { memo = null; try { fs.unlinkSync(memoSide(order.id)); } catch (_) { /* 없음 */ } log(`#${order.id} 앞 판정 재사용 준비 실패(전부 새로 읽음): ${e.message}`); }
            if (memo && memo.all) { rt.lane = 'memo_reuse'; rt.model = null; }
            if (memo) log(`#${order.id} 메모 재사용 ${memo.all ? memo.n + '건 전부 — AI 없이' : memo.reused + '건 · 새로 읽기 ' + memo.fresh + '건'}`);
        }
        if (got && got.run_id) await appendStep(got.run_id, 'lane', rt.lane === 'direct_qty' ? '📦 바로 처리' : rt.lane === 'memo_reuse' ? '♻ 앞 판정 재사용' : rt.lane === 'plan' ? '▶ 정해 둔 명령 실행' : rt.model === 'sonnet' ? '⚡ 빠른 답' : rt.model === fast.FABLE ? '🧠 Fable' : '🧠 깊은 답').catch(() => { });
        if (rt.lane === 'direct_qty') { if (got) r = await runDirectQty(order, got); }
        else if (rt.lane === 'memo_reuse') r = await runMemoReuse(order, got, memo);
        else if (rt.lane === 'plan') { if (got) r = await runPlan(order, got, plan); }
        else if (f.prefetch) {
            let run = (f.warm || st.forceWarm) && f.stream ? runWarm : runDesk;
            // #1401-D 클로브가 붙는 지시 = 살려 둔 창구(인자가 프로세스에 고정) 대신 새로 켬 · 판정 실패·꺼짐 = null = 종전 그대로
            let cb = null;
            if (got && !got.final_order_memo && !fast.settleImage(order)) { try { cb = await clobePlanFor(order); } catch (e) { cb = null; log(`#${order.id} 클로브 판정 실패(클로브 없이 종전대로): ${e.message}`); } }
            if (cb) { run = runDesk; if (!cb.fail) log(`#${order.id} 클로브 붙임(${cb.lane} · 도구 ${cb.tools.length}개)`); }   // fail = 안 붙이고 쪽지만(「문지기 확인 실패 — 대표에게」)
            // #580 B: 최종발주 메모 읽기·대화는 규칙 문서와 자료를 미리 읽어 지시문에 넣는다(끄기 = desk_fast {"inline":false} · 못 읽으면 종전대로 창구가 읽는다)
            let inl = null;
            if (got && f.inline) { try { inl = fast.inlineFinalOrder(got, p => { try { return fs.readFileSync(p, 'utf8'); } catch (e) { return null; } }); } catch (e) { inl = null; log(`#${order.id} 규칙 미리 넣기 실패(종전 방식으로): ${e.message}`); } }
            if (inl) log(`#${order.id} 규칙 문서 미리 넣음 (${inl.name}${inl.withData ? ' + 자료' : ''} · ${inl.text.length}자)`);
            if (got) {
                const lt = thrOn && f.stream && f.livetext && !got.final_order_memo;   // 화면이 만든 메모 읽기는 글을 안 보인다
                const ropt = { model: rt.model, prompt: promptPrefetched(order, got, inl, { livetext: lt }), stream: f.stream, lean: f.lean, ctx1m: f.ctx1m, effort: f.effort, runId: got.run_id, live: f.stream && order.status !== '승인됨', livetext: lt, noTimeout: f.no_timeout && !got.final_order_memo /* 화면에 카드가 없어 멈춰도 사람이 못 보고 못 끔 → 종전 25분 */, quietMin: f.quiet_min };
                if (cb) ropt.clobe = cb;   // #1401-D
                // #1334 같은 탭이면 앞 세션을 이어서 — 탭 기억이 대신하므로 다른 탭 글이 섞일 수 있는 recent_talk(그 사람의 최근 1시간)은 뺀다
                let root = 0;
                if (thrOn && f.thread && f.stream && !got.final_order_memo && !fast.settleImage(order)) {   /* 동시에 도는 정산 이미지(#580 C)는 세션을 안 이음 */
                     try { root = await threadRoot(order); } catch (e) { root = 0; log(`#${order.id} 탭 뿌리 찾기 실패(종전 방식): ${e.message}`); } }
                if (root) ropt.prompt = promptPrefetched(order, Object.assign({}, got, { recent_talk: [] }), inl, { livetext: lt, note: !order.reply_to && order.status !== '승인됨' ? NEWTAB_NOTE : '' });
                const go = async k => {
                    if (!root) return run(order, k, ropt);
                    const tk = threadKey(root, k, order.created_by_id);
                    noteCancel(tk, `새 지시 #${order.id}`);   // #1378 쪽지 기다림·쓰는 중이면 버림(지시를 늦추지 않음)
                    const retry = !!st.tries.get(order.id);
                    let ent = retry ? null : threadLoad()[tk];   // 두 번째 시도는 종전 방식(망가진 세션에 세 번 걸리지 않게)
                    if (ent && ent.last === order.id && order.status !== '승인됨') ent = null;   // 되돌려진 같은 지시 = 처음부터
                    // #1364 끊긴 채팅 = 이어서 보낸 지시인데 앞 세션이 사라졌거나 · 탭 기록이 없고 바로 앞 지시가 오래됨(두 번째 시도·승인됨 실행은 안내 없음)
                    let stale = false;
                    if (ent && !sessionAlive(ent.sid)) { log(`#${order.id} 탭 ${root} 의 앞 세션이 사라짐 — 직전 1건만 붙여 새로`); ent = null; stale = true; }
                    else if (!ent && !retry && order.reply_to && order.status !== '승인됨') { try { stale = await prevIsOld(order); } catch (e) { stale = false; } }
                    let x, slimFrom = null;
                    // #1378 큰 탭이 5분 넘게 쉬었고 쪽지가 있으면 = 쪽지로 새 세션(대화 전체를 다시 쓰지 않음) · 아니면 종전
                    if (ent) { const nt = noteRead(tk); if (fast.slimPlan(f, ent, { keyed: !!k, force: SLIM_FORCE, noteText: nt, now: Date.now() }) === 'note') slimFrom = Object.assign({}, ent, { note: nt }); }
                    if (slimFrom) {
                        const g3 = Object.assign({}, got, { recent_talk: [] });   // follow_of 그대로(새 세션은 바로 앞 답을 모른다)
                        log(`#${order.id} 탭 ${root} 쪽지로 새 세션(앞 #${ent.last} · 앞 문맥 ${Math.round((Number(ent.ctx) || 0) / 1000)}k · ${Math.round((Date.now() - Date.parse(ent.end)) / 60000)}분 쉼)`);
                        ent = null;   // 비용 누계는 새 세션 기준(0부터) · n 은 이어 셈(아래)
                        x = await run(order, k, Object.assign({}, ropt, { prompt: promptPrefetched(order, g3, inl, { livetext: lt, note: fast.slimIntro(slimFrom.note, sessionPath(slimFrom.sid), slimFrom.last) }) }));
                    } else if (ent) {
                        const g2 = Object.assign({}, got, { recent_talk: [] });
                        if (Number(ent.last) === Number(order.reply_to)) g2.follow_of = null;   // 바로 앞 답은 세션이 기억한다(빠진 차례가 있으면 그대로 붙임)
                        log(`#${order.id} 탭 ${root} 대화 이어서(앞 #${ent.last} · ${ent.n || 1}번째 뒤)`);
                        x = await runDesk(order, k, Object.assign({}, ropt, { resume: ent.sid, prompt: promptPrefetched(order, g2, inl, { livetext: lt, note: threadNote(ent) }) }));
                        if (x.info && x.info.no_session && !ender.fired) { log(`#${order.id} 이어 갈 세션 없음 — 직전 1건만 붙여 새로`); ent = null; staleSet(order.id, true); try { x = await run(order, k, ropt); } finally { staleSet(order.id, false); } }
                    } else {
                        if (stale) { log(`#${order.id} 탭 ${root} 오래된 채팅 — 답 첫머리에 안내 한 줄`); staleSet(order.id, true); }
                        try { x = await run(order, k, ropt); } finally { if (stale) staleSet(order.id, false); }   // 예외로 끝나도 쪽지는 지움
                    }
                    if (x.info && x.info.session_id && x.code === 0) {
                        const sum = Number(x.info.cost_usd) || 0;   // 이어진 세션의 total_cost_usd 는 그 세션 누계(12/1 실측) → 로그에는 이번 몫만
                        if (ent && sum >= (ent.cost || 0)) x.info.cost_usd = sum - (ent.cost || 0);
                        const pe = ent || slimFrom;   // 쪽지로 갈아탔어도 탭 차례 수는 이어 셈
                        thrDone = { tk, sid: x.info.session_id, n: pe ? (pe.n || 1) + 1 : 1, cost: sum, ctx: Number(x.info.ctx) || null, keyed: !!k || SLIM_FORCE, model: ropt.model || MODEL, lean: !!ropt.lean, effort: ropt.effort || null, key: k };   // #1378 ctx·실행 설정 = 쪽지 판정·쪽지 실행용(열쇠 값은 파일에 안 씀)
                    }
                    return x;
                };
                r = await go(key);
                if (rt.model === fast.FABLE && fast.modelFail(r.info) && !ender.fired && !isAuthFail(r)) {   // #1334 Fable 을 못 쓰면 같은 지시를 Opus 로(횟수 안 씀)
                    log(`#${order.id} Fable 사용 불가(${(r.info.result_text || r.info.api_status || '').toString().slice(0, 80)}) → Opus`);
                    if (got.run_id) await appendStep(got.run_id, 'work', '🔁 Fable 사용 불가 → Opus').catch(() => { });
                    rt.model = ropt.model = 'opus';
                    r = await go(key);
                }
                // #798 대표 요금제 로그인 만료 → 같은 지시를 콘솔 키로 바로 다시(횟수 안 씀)
                if (!key && st.key && isAuthFail(r) && !ender.fired) {   /* #799 사람이 종료했으면 다시 돌리지 않음 */
                    st.subAuthFailAt = Date.now(); st.note = SUB_LOGIN_NOTE;
                    loginExpiredNote(`#${order.id}`).catch(e => log(`로그인 만료 표시 실패(무시): ${e.message}`));   // #813
                    log(`#${order.id} 대표 요금제 로그인 만료(${(r.info.result_text || r.info.error || '').slice(0, 80)}) → 콘솔 키로 다시 돌림`);
                    if (got.run_id) await appendStep(got.run_id, 'lane', '🔑 대표 요금제 만료 → 콘솔 키').catch(() => { });
                    if (rt.model === fast.FABLE) rt.model = ropt.model = 'opus';   // #1334 콘솔 키로는 Fable 을 안 씀
                    r = await go(st.key);
                } else if (!key && !isAuthFail(r) && r.code === 0) { st.subAuthFailAt = 0; if (st.note === SUB_LOGIN_NOTE) st.note = ''; loginRecovered().catch(e => log(`로그인 만료 내림 실패(무시): ${e.message}`)); }   // #813
            }
            // 미리 넣은 경우 자료 파일은 여기서 지운다(창구에게 「지우지 말라」고 했으므로) — 다시 시도하게 되면 받기(claim)가 파일을 새로 쓴다
            if (inl && inl.cleanup) { try { fs.unlinkSync(inl.cleanup); } catch (e) { /* 이미 없음 */ } }
        } else {
            let runId = null;
            if (f.stream) {   // 미리 받기를 껐을 때: 단계 기록에 쓸 실행 번호는 창구가 받은 뒤에야 생긴다 → 잠깐 기다렸다 찾는다
                setTimeout(async () => { try { runId = (await pool.query(`SELECT run_id FROM pending_orders WHERE id = $1`, [order.id])).rows[0].run_id; } catch (e) { /* 무시 */ } }, 20000).unref();
            }
            const ropt = { model: rt.model, stream: f.stream, lean: f.lean, ctx1m: f.ctx1m, effort: f.effort, get runId() { return runId; }, live: f.stream && order.status !== '승인됨' };   // #1334 미리 받기를 끄면 지시 종류를 몰라 전부 종전(25분 · 탭 대화·본문 글 없음)
            r = await runDesk(order, key, ropt);
            if (!key && st.key && isAuthFail(r) && !ender.fired) {   /* #799 사람이 종료했으면 다시 돌리지 않음 */   // #798
                st.subAuthFailAt = Date.now(); st.note = SUB_LOGIN_NOTE;
                loginExpiredNote(`#${order.id}`).catch(e => log(`로그인 만료 표시 실패(무시): ${e.message}`));   // #813
                log(`#${order.id} 대표 요금제 로그인 만료 → 콘솔 키로 다시 돌림`);
                r = await runDesk(order, st.key, ropt);
            } else if (!key && !isAuthFail(r) && r.code === 0) { st.subAuthFailAt = 0; if (st.note === SUB_LOGIN_NOTE) st.note = ''; loginRecovered().catch(e => log(`로그인 만료 내림 실패(무시): ${e.message}`)); }   // #813 (미리 받기 끈 길도 같게)
        }
    } catch (e) { log(`#${order.id} 처리 중 오류: ${e.message}`); }
    finally { clearInterval(keep); ender.stop(); try { fs.unlinkSync(memoSide(order.id)); } catch (_) { /* respond.js 가 이미 치웠거나 없음(#598 A) */ } }
    const sec = Math.round((Date.now() - t0) / 1000);
    const after = (await pool.query(`SELECT status FROM pending_orders WHERE id = $1`, [order.id])).rows[0];
    const stillOpen = !after || ['대기', '처리중', '승인됨'].includes(after.status);
    if (HF_ORDER_RE.test(String((r.info || {}).result_text || ''))) hfs.soon = true;   // #975 지시 답에 힉스필드 로그인 글 → 다음 틱에 바로 확인
    const info = r.info || {};
    const costNote = (info.cost_usd != null ? ` · $${Number(info.cost_usd).toFixed(3)} · ${info.turns || '?'}턴` : '') + (info.warm ? ` · 켜 둔 창구(${info.warm === 'reused' ? '다시 씀' : '새로 켬'})` : '');
    if (!stillOpen) {
        st.tries.delete(order.id);
        if (thrDone) {
            const ent = { sid: thrDone.sid, last: order.id, n: thrDone.n, cost: thrDone.cost, at: new Date(t0).toISOString() };   // #1334 at = 시작 시각(그 뒤 바뀐 기준 문서를 다시 읽게)
            if (st.fast.slim) Object.assign(ent, { end: new Date().toISOString(), ctx: thrDone.ctx, keyed: thrDone.keyed, model: thrDone.model, lean: thrDone.lean, effort: thrDone.effort });   // #1378 끝난 시각(쉰 시간 기준)·문맥·실행 설정 — slim 을 켰을 때만(끄면 기록 꼴도 종전)
            threadSave(thrDone.tk, ent);
            noteDrop(thrDone.tk);   // 옛 세션 쪽지는 이제 낡음
            noteSchedule(thrDone.tk, ent, thrDone.key);
        }
        st.lastDone = { id: order.id, at: new Date().toISOString(), sec, status: after.status, model: rt.lane === 'ai' ? rt.model : 'none' };
        log(`#${order.id} 끝 — ${after.status} (${sec}초${costNote})`);
    } else {
        const n = (st.tries.get(order.id) || 0) + 1;
        st.tries.set(order.id, n);
        log(`#${order.id} 결과가 안 올라옴 (${n}/${MAX_TRY} · exit=${r.code} · ${sec}초 · 기록 ${r.outPath})`);
        if (n >= MAX_TRY) {
            await pool.query(
                `UPDATE pending_orders SET status = '오류', result = $2, processed_at = NOW() WHERE id = $1 AND status IN ('대기', '처리중', '승인됨')`,
                [order.id, JSON.stringify({ type: 'error', error: `창구가 ${MAX_TRY}번 시도했지만 결과를 올리지 못했습니다. 대표 창에서 확인해 주세요.` })]);
            st.tries.delete(order.id);
            log(`#${order.id} 오류로 돌림`);
        } else {
            // '처리중'으로 잡혀 있으면 되돌려 다음 차례에 다시 집게 한다(쓰다 만 미리 보기는 지운다)
            await pool.query(`UPDATE pending_orders SET status = '대기', result = CASE WHEN result->>'type' = 'live' THEN NULL ELSE result END WHERE id = $1 AND status = '처리중'`, [order.id]);
        }
    }
    st.running.delete(order.id);
    if (st.running.size) await heartbeat('busy', firstRunning()); else await heartbeat('idle');
    st.lastBeat = Date.now();
    try { await writeState(); } catch (e) { /* 다음 주기에 다시 적는다 */ }
}

// #1401-D3 클로브 자동 받기 — 매일 09:00(KST) 뒤 하루 1번(설정 clobe_desk {enabled:true, sync:{enabled:true}} 일 때만 · 기본 꺼짐 · scripts/desk/clobe-sync.js)
//   9시 전·오늘 끝난 뒤에는 설정도 안 읽음 · 꺼져 있으면 30분에 한 번 설정 줄 1개만 읽음(60초 캐시 같이 씀) · clobe-mcp.json 이 없는 기기(노트북 창구)는 안 돎
//   화면 지시 줄 없음 · 요금 = 대표 요금제(콘솔 키 없이) · 받기 도구만 열림(문지기 그대로) · 20분 넘으면 끔 · 평소 지시 처리 길과 무관(기다리지 않음)
const clobeSync = require('./clobe-sync');
const CS_STATE = path.join(os.homedir(), '.akkome', 'clobe-sync.json');
const css = { nextAt: Date.now() + 2 * 60000, busy: false, child: null };
process.on('exit', () => { if (css.child) { try { killTree(css.child); } catch (e) { /* 이미 끝남 */ } } });
function clobeSyncSpawn(promptText, at) {
    return new Promise(resolve => {
        const exe = findClaude();
        if (!exe) return resolve({ code: -1 });
        fs.mkdirSync(LOG_DIR, { recursive: true });
        const out = fs.openSync(path.join(LOG_DIR, `clobe-sync-${clobeSync.dayOf(Date.now())}.log`), 'a');
        const env = Object.assign({}, process.env); delete env.ANTHROPIC_API_KEY;   // 대표 요금제
        env.CLOBE_ALLOW = at.allow; env.CLOBE_ORDER = 'sync'; env.CLOBE_RAW_DIR = path.join(DESK_DIR, '.scratch-clobe-sync');
        env.MAX_MCP_OUTPUT_TOKENS = clobe.MCP_OUT;   // 계산서 한 쪽이 기본 상한을 넘으면 응답이 오류 글로 바뀌어 버려짐(12/9 실측 · size 100 = 84,843자)
        const sid = require('crypto').randomUUID();   // 이 실행의 세션 번호를 정해 줌 → 끝나면 그 세션 폴더(상한 넘은 응답 사본 tool-results)만 지움
        const args = ['-p', '--model', MODEL, '--dangerously-skip-permissions', '--no-session-persistence' /* 세션 파일을 안 남김(가맹점·금액이 쌓이지 않게) */, '--session-id', sid, '--add-dir', ROOT, ...at.args, '--setting-sources', 'project,local'];
        let ch, done = false;
        try { ch = spawnG(exe, args, { cwd: DESK_DIR, env, stdio: ['pipe', out, out], windowsHide: true }); } catch (e) { try { fs.closeSync(out); } catch (_) { /* 무시 */ } return resolve({ code: -1 }); }
        css.child = ch;
        const fin = code => { if (done) return; done = true; clearTimeout(tm); if (css.child === ch) css.child = null; try { clobeSync.wipeSession(sid); } catch (_) { /* 못 지우면 둠 */ } try { fs.closeSync(out); } catch (_) { /* 이미 닫힘 */ } resolve({ code }); };
        const tm = setTimeout(() => { log('클로브 자동 받기: 20분 넘어 끔'); try { killTree(ch); } catch (e) { /* 이미 끝남 */ } fin(-2); }, 20 * 60000);
        ch.stdin.on('error', () => { /* 바로 죽은 자식 */ });
        try { ch.stdin.end(promptText); } catch (e) { /* exit 가 처리 */ }
        ch.on('error', () => fin(-1)); ch.on('exit', code => fin(code));
    });
}
function clobeSyncDeps() {
    const mcpPath = () => clobe.settings(clobeCfg).mcp_config || path.join(os.homedir(), '.akkome', 'clobe-mcp.json');
    return {
        now: Date.now, log, cfgGet, cfgSet, fs, dir: path.join(DESK_DIR, '.scratch-clobe-sync'), send: clobeSync.send, subDown: subAuthDown, spawnRun: clobeSyncSpawn,
        cfg: async () => { if (!clobeCfgAt || Date.now() - clobeCfgAt > 60000) { clobeCfg = await cfgGet('clobe_desk'); clobeCfgAt = Date.now(); } return clobeCfg; },
        ready: () => fs.existsSync(mcpPath()),
        planFor: () => { const uid = [...clobe.settings(clobeCfg).money_users][0]; return clobePlanFor({ id: 'sync', content: '[클로브 받기] 자동', created_by_id: uid }); },
        state: { read: () => { try { return JSON.parse(fs.readFileSync(CS_STATE, 'utf8')); } catch (e) { return null; } }, write: v => { try { fs.writeFileSync(CS_STATE, JSON.stringify(v)); } catch (e) { /* 다음 확인 때 DB 로 */ } } },
        claim: async (old, next) => {   // 비교 뒤 바꿔 끼움 — 창구가 둘이어도 한 곳만 집음
            const r = old ? await pool.query(`UPDATE agent_office_config SET value = $2::jsonb, updated_at = NOW() WHERE key = $1 AND value = $3::jsonb RETURNING key`, [clobeSync.KEY_LAST, JSON.stringify(next), JSON.stringify(old)])
                : await pool.query(`INSERT INTO agent_office_config (key, value) VALUES ($1, $2::jsonb) ON CONFLICT (key) DO NOTHING RETURNING key`, [clobeSync.KEY_LAST, JSON.stringify(next)]);
            return r.rows.length === 1;
        },
        record: async (kind, ch) => {   // ok = 기록만 · handover·fail = 총괄 인수인계 줄(건수만 · 금액·가맹점 0)
            const ho = kind !== 'ok';
            await pool.query(`INSERT INTO audit_logs (action, target_type, target_id, changes, source, actor_name) VALUES ($1, $1, NULL, $2::jsonb, $3, '클코(창구) · 자동')`, [ho ? 'desk_handover' : 'clobe_sync', JSON.stringify(ho ? Object.assign({ order: '자동' }, ch) : ch), ho ? 'desk_handover' : 'desk']   /* 목록에 「지시 자동」으로 보임 */);
        },
    };
}
function clobeSyncMaybe() {
    if (css.busy || Date.now() < css.nextAt) return;
    css.nextAt = Date.now() + 60000; css.busy = true;
    clobeSync.maybe(clobeSyncDeps()).then(w => { if (w && w.waitMs) css.nextAt = Date.now() + w.waitMs; }).catch(e => log('클로브 자동 받기 확인 실패(무시): ' + e.message)).finally(() => { css.busy = false; });
}

// #827-B .scratch{지시번호} 정리 — 설정 agent_office_config 'desk_scratch_clean' {enabled:true, keep_days} 일 때만(기본 꺼짐).
//   기동 5분 뒤부터 · 한 시간에 한 번 확인 · 하루 한 번(마지막 날 = ~/.akkome/scratch-clean.json) · 처리 중 지시가 0일 때만 · 실패해도 대기 프로그램은 그대로.
const SCRATCH_STATE = path.join(os.homedir(), '.akkome', 'scratch-clean.json');
const scr = { nextAt: Date.now() + 5 * 60000, busy: false };
function scratchMaybe() {
    if (scr.busy || Date.now() < scr.nextAt || st.running.size) return;
    scr.nextAt = Date.now() + 60 * 60000;
    scr.busy = true;
    (async () => {
        const today = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);   // KST 날짜
        let last = null; try { last = JSON.parse(fs.readFileSync(SCRATCH_STATE, 'utf8')).day; } catch (e) { /* 처음 */ }
        if (last === today) return;
        const cfg = await scratchClean.readConfig(pool);
        if (!cfg.enabled) return;
        const r = await scratchClean.clean({ root: ROOT, days: cfg.keep_days, apply: true, busyIds: new Set(st.running.keys()), log });
        try { fs.writeFileSync(SCRATCH_STATE, JSON.stringify({ day: today, at: new Date().toISOString(), deleted: r.deleted, bytes: r.bytes })); } catch (e) { /* 다음 확인 때 다시 */ }
        log(`.scratch 정리: ${r.deleted}개 · ${(r.bytes / 1048576).toFixed(1)}MB (${r.days}일 기준 · 살펴본 ${r.checked}개)`);
    })().catch(e => log('.scratch 정리 실패(무시): ' + e.message)).finally(() => { scr.busy = false; });
}

// #910 네이버 키워드 순위 자동 수집 — 설정 agent_office_config 'keyword_rank' {enabled:true, time:"09:30"} 일 때만(없으면 아무것도 안 함).
//   1분에 한 번 확인 · KST 그 시각 지나면 하루 한 번 node scripts/desk/keyword-rank.js --apply 를 띄움(기다리지 않음 · AI 0 · 처리 중 지시와 무관)
//   로그 = ~/.akkome/logs/keyword-rank-YYYY-MM-DD.log · 하루 한 번 기록 = ~/.akkome/keyword-rank.json(띄우기 전에 적음 = 실패해도 그날 다시 안 띄움) · 20분 넘으면 끔
//   결과 알림(텔레그램·알림 종)은 서버 1분 틱이 keyword_rank_last 를 보고 보냄
const KR_STATE = path.join(os.homedir(), '.akkome', 'keyword-rank.json');
const krs = { nextAt: Date.now() + 60000, child: null, busy: false, noFileDay: '' };
function rankMaybe() {
    if (process.env.DESK_NO_ASIDE === '1') return;   // #916 나스 창구엔 어사이드 없음 — 띄우면 모든 키워드 오류로 keyword_rank_last 를 덮음(노트북 작업 스케줄러가 돌림)
    if (krs.busy || krs.child || Date.now() < krs.nextAt) return;
    krs.nextAt = Date.now() + 60000;
    krs.busy = true;
    (async () => {
        const k = new Date(Date.now() + 9 * 3600e3).toISOString(), today = k.slice(0, 10), hm = k.slice(11, 16);   // KST
        let last = null; try { last = JSON.parse(fs.readFileSync(KR_STATE, 'utf8')).day; } catch (e) { /* 처음 */ }
        if (last === today) return;
        const cfg = await cfgGet('keyword_rank');
        if (!cfg || cfg.enabled !== true) return;
        const at = /^\d{2}:\d{2}$/.test(String(cfg.time || '')) ? cfg.time : '09:30';
        if (hm < at) return;
        const script = path.join(ROOT, 'scripts', 'desk', 'keyword-rank.js');
        if (!fs.existsSync(script)) { if (krs.noFileDay !== today) { krs.noFileDay = today; log('키워드 순위: scripts/desk/keyword-rank.js 없음 — 건너뜀(파일 생기면 그날 다시 확인)'); } return; }
        fs.mkdirSync(LOG_DIR, { recursive: true });
        fs.writeFileSync(KR_STATE, JSON.stringify({ day: today, at: new Date().toISOString() }));
        const outPath = path.join(LOG_DIR, `keyword-rank-${today}.log`);
        const fd = fs.openSync(outPath, 'a');
        let ch;
        try { ch = spawn(process.execPath, [script, '--apply'], { cwd: ROOT, stdio: ['ignore', fd, fd], windowsHide: true }); } finally { fs.closeSync(fd); }
        krs.child = ch;
        const kill = setTimeout(() => { killTree(ch); log('키워드 순위: 20분 넘어 끔(자식 트리 · aside 포함)'); }, 20 * 60000); kill.unref();
        const done = (msg) => { clearTimeout(kill); if (krs.child === ch) krs.child = null; log(msg); try { fs.writeFileSync(KR_STATE, JSON.stringify({ day: today, at: new Date().toISOString(), result: msg })); } catch (e) { /* 다음 날은 그대로 */ } };
        ch.on('error', e => done('키워드 순위 띄우기 실패: ' + e.message));
        ch.on('exit', code => done(`키워드 순위 끝(exit ${code}) · 로그 ${outPath}`));
        log(`키워드 순위 수집 시작(pid ${ch.pid}) · ${outPath}`);
    })().catch(e => log('키워드 순위 확인 실패(무시): ' + e.message)).finally(() => { krs.busy = false; });
}

// #916 송장 올리기(ship-upload.js --days 3) — 리눅스(나스) 창구만. Windows 는 작업 스케줄러(install-ship-upload.js · 매일 10:00 + 로그온)가 하므로 첫 줄에서 돌아간다.
//   1분에 한 번 확인 · KST 10:00 지나면 하루 한 번 · 하루 한 번 기록 = ~/.akkome/ship-upload-day.json(띄우기 전에 적음 = 실패해도 그날 다시 안 띄움 · 노트북 vbs 와 같은 「하루 1회」)
//   로그 = ~/.akkome/logs/ship-upload-YYYY-MM-DD.log · 30분 넘으면 끔(그룹째)
const SHIP_STATE = path.join(os.homedir(), '.akkome', 'ship-upload-day.json');
const shs = { nextAt: Date.now() + 60000, child: null, busy: false };
function shipMaybe() {
    if (process.platform === 'win32') return;
    if (shs.busy || shs.child || Date.now() < shs.nextAt) return;
    shs.nextAt = Date.now() + 60000;
    shs.busy = true;
    try {
        const k = new Date(Date.now() + 9 * 3600e3).toISOString(), today = k.slice(0, 10), hm = k.slice(11, 16);   // KST
        if (hm < '10:00') return;
        let last = null; try { last = JSON.parse(fs.readFileSync(SHIP_STATE, 'utf8')).day; } catch (e) { /* 처음 */ }
        if (last === today) return;
        const script = path.join(ROOT, 'scripts', 'desk', 'ship-upload.js');
        if (!fs.existsSync(script)) return;
        fs.mkdirSync(LOG_DIR, { recursive: true });
        fs.writeFileSync(SHIP_STATE, JSON.stringify({ day: today, at: new Date().toISOString() }));
        const outPath = path.join(LOG_DIR, `ship-upload-${today}.log`);
        const fd = fs.openSync(outPath, 'a');
        let ch;
        try { ch = spawnG(process.execPath, [script, '--days', '3'], { cwd: ROOT, stdio: ['ignore', fd, fd], windowsHide: true }); } finally { fs.closeSync(fd); }
        shs.child = ch;
        const kill = setTimeout(() => { killTree(ch); log('송장 올리기: 30분 넘어 끔(그룹째)'); }, 30 * 60000); kill.unref();
        const done = (msg) => { clearTimeout(kill); if (shs.child === ch) shs.child = null; log(msg); try { fs.writeFileSync(SHIP_STATE, JSON.stringify({ day: today, at: new Date().toISOString(), result: msg })); } catch (e) { /* 다음 날은 그대로 */ } };
        ch.on('error', e => done('송장 올리기 띄우기 실패: ' + e.message));
        ch.on('exit', code => done(`송장 올리기 끝(exit ${code}) · 로그 ${outPath}`));
        log(`송장 올리기 시작(pid ${ch.pid}) · ${outPath}`);
    } catch (e) { log('송장 올리기 확인 실패(무시): ' + e.message); } finally { shs.busy = false; }
}

// #975 창구 힉스필드 로그인 풀림 알리기(대표 11/2 · 텔레그램 X) — 나스 창구가 「higgsfield account status」 로 하루 1회(풀린 동안 1시간마다 · 힉스필드 로그인 글이 나온 지시 뒤엔 바로) 확인.
//   풀림 = 대표 할 일(owner_todo · 「지금 챙길 일」) 한 줄 + 설정 'desk_higgsfield_login' {at, done:false, todo_n, notified:false}(서버 1분 틱이 대표 알림 1회) · 복구 = 둘 다 내림.
//   판별 = 로그인 글(「Hint: Run: hf auth login」 꼴) = 풀림 · 종료 0 + credits 글 = 정상 · 「request failed (no response received)」 = 10분 뒤 한 번 더 봐서 또 그러면 풀림(네트워크 한 번에 가짜 경보 막기) · 그 밖(명령 없음·시간 초과) = 아무것도 안 함.
const HF_FLAG = 'desk_higgsfield_login', HF_TODO_TEXT = '창구 힉스필드 로그인이 풀렸어요 · 총괄에게 말하면 승인 주소를 보내 드려요(컨테이너에서 hf auth login · 노트북 로그인 파일 복사 금지)';
const HF_STATE = path.join(os.homedir(), '.akkome', 'higgsfield-check.json');
const HF_FAIL_RE = /(?:hf|higgsfield)\s+auth\s+login|not\s+logged\s+in|not\s+authenticated|unauthori[sz]ed|login\s+required|session\s+expired/i;
const HF_MAYBE_RE = /request\s+failed/i;
const HF_ORDER_RE = /(?:hf|higgsfield)\s+auth\s+login|힉스필드\s*로그인\s*필요/i;
const hfClassify = (code, out) => { const t = String(out || ''); if (HF_FAIL_RE.test(t)) return 'fail'; if (code === 0 && /credits/i.test(t)) return 'ok'; if (HF_MAYBE_RE.test(t)) return 'maybe'; return 'unknown'; };
function hfRunStatus() {
    return new Promise(res => {
        let out = '', done = false, tm = null;
        const fin = code => { if (done) return; done = true; if (tm) clearTimeout(tm); res({ code, out }); };
        let ch; try { ch = spawn('higgsfield', ['account', 'status'], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }); } catch (e) { return res({ code: null, out: '' }); }
        tm = setTimeout(() => { try { ch.kill(); } catch (e) { /* 이미 끝남 */ } fin(null); }, 30000);
        ch.stdout.on('data', d => { out += d; }); ch.stderr.on('data', d => { out += d; });
        ch.on('error', () => fin(null)); ch.on('close', c => fin(c));
    });
}
async function hfNote(kind, deps) {
    const d = Object.assign({ pool, log, now: Date.now }, deps || {});
    const cur = ((await d.pool.query('SELECT value FROM agent_office_config WHERE key = $1', [HF_FLAG])).rows[0] || {}).value || null;
    const open = !!(cur && !cur.done);
    const kst = new Date(d.now() + 9 * 3600000).toISOString().slice(0, 10);
    if (kind === 'fail') {
        if (open) return { skipped: 'open' };
        const v = await loginTodoLoad(d.pool);
        let it = v.items.find(x => !x.done && x.text === HF_TODO_TEXT);
        if (!it) {
            const n = v.items.reduce((m, x) => Math.max(m, x.n || 0), 0) + 1;
            it = { n, text: HF_TODO_TEXT, when: '지금', where: '나스 창구 · 그동안 창구 그림·영상 안 됨(#975)', at: kst };
            v.items.push(it); await loginTodoSave(d.pool, v); await loginAudit(d.pool, 'create', n, { text: it.text, why: '#975 힉스필드 로그인 풀림 감지' });
        }
        await cfgSet(HF_FLAG, { at: new Date(d.now()).toISOString(), done: false, todo_n: it.n, notified: false, host: os.hostname() }, d.pool);
        d.log('힉스필드 로그인 풀림 표시 — 설정 ' + HF_FLAG + ' · 대표 할 일 ' + it.n + '번(서버가 대표 알림 1회)');
        return { flagged: true, todo_n: it.n };
    }
    if (kind === 'ok') {
        if (!open) return { skipped: 'closed' };
        const v = await loginTodoLoad(d.pool);
        const it = v.items.find(x => !x.done && x.text === HF_TODO_TEXT);
        if (it) { it.done = true; it.done_at = kst; await loginTodoSave(d.pool, v); await loginAudit(d.pool, 'update', it.n, { done: true, text: it.text, why: '#975 힉스필드 다시 로그인됨' }); }
        await cfgSet(HF_FLAG, Object.assign({}, cur, { done: true, done_at: new Date(d.now()).toISOString() }), d.pool);
        d.log('힉스필드 다시 로그인됨 — 표시 내림');
        return { cleared: true };
    }
    return { skipped: 'unknown' };
}
const hfs = { nextAt: Date.now() + 5 * 60000, busy: false, soon: false, maybe: false };
function hfMaybe() {   // 나스(리눅스) 창구만 — 노트북 CLI 는 원래 미인증이라 대상 아님
    if (process.platform === 'win32' || hfs.busy || (Date.now() < hfs.nextAt && !hfs.soon)) return;
    hfs.nextAt = Date.now() + 60 * 60000; const forced = hfs.soon || hfs.maybe; hfs.soon = false; hfs.busy = true;
    (async () => {
        const today = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
        const cur = await cfgGet(HF_FLAG);
        let last = null; try { last = JSON.parse(fs.readFileSync(HF_STATE, 'utf8')).day; } catch (e) { /* 처음 */ }
        if (!forced && last === today && !(cur && !cur.done)) return;   // 하루 1회 · 풀린 동안은 시간마다
        const r = await hfRunStatus(); let kind = hfClassify(r.code, r.out);
        if (kind === 'maybe') {
            if (!hfs.maybe) { hfs.maybe = true; hfs.nextAt = Date.now() + 10 * 60000; return; }   // 첫 번째는 10분 뒤 다시
            kind = 'fail';
        }
        hfs.maybe = false;
        if (kind !== 'unknown') { try { fs.writeFileSync(HF_STATE, JSON.stringify({ day: today, at: new Date().toISOString(), kind })); } catch (e) { /* 다음에 다시 */ } }
        await hfNote(kind);
    })().catch(e => log('힉스필드 로그인 확인 실패(무시): ' + e.message)).finally(() => { hfs.busy = false; });
}

// 10초마다: 화면 버튼 신호·설정·상태 기록(종전 tick의 앞부분 그대로)
async function slowTick() {
    const [req, autoCfg, fastCfg] = await Promise.all([cfgGet('desk_wake_request'), cfgGet('desk_auto'), cfgGet('desk_fast')]);
    st.paused = !!(autoCfg && autoCfg.on === false);
    st.fast = fast.settings(ENV_FAST || fastCfg);
    if (Date.now() - st.lastTrim > 86400e3) { st.lastTrim = Date.now(); trimLog(); }   // 하루 한 번(상주 시작 때는 main 이 이미 돌렸다)
    scratchMaybe();   // #827-B 끝난 지시의 .scratch 폴더 정리(설정 켰을 때만 · 하루 한 번 · 기다리지 않음)
    shipMaybe();      // #916 리눅스(나스) 창구만 = 송장 올리기 KST 10:00 하루 한 번(Windows 는 작업 스케줄러 install-ship-upload.js 그대로 · 여기선 바로 돌아감)
    hfMaybe();        // #975 나스 창구 힉스필드 로그인 확인(하루 1회 · 기다리지 않음)
    clobeSyncMaybe(); // #1401-D3 클로브 자동 받기(설정 켰을 때만 · 09시 뒤 하루 한 번 · 기다리지 않음)
    rankMaybe();      // #910 키워드 순위 자동 수집(설정 켰을 때만 · 09:30 지나면 하루 한 번 · 기다리지 않음)
    warmReap(!st.fast.warm && !st.forceWarm);   // 오래 쉰 창구는 끈다(켜 둔 창구를 안 쓰는 설정이면 전부)

    // 화면 버튼 신호(켜기/끄기)
    const reqAt = req && req.at ? Date.parse(req.at) : NaN;
    const isNew = Number.isFinite(reqAt) && req.at !== st.handledReqAt && Date.now() - reqAt < REQ_TTL_MS;
    if (req && req.at && req.at !== st.handledReqAt) {
        st.handledReqAt = req.at;
        if (isNew) {
            const on = req.action !== 'sleep';
            st.paused = !on;
            await cfgSet('desk_auto', { on, by: req.by || null, at: new Date().toISOString() });
            log(on ? '화면에서 창구 켜기' : '화면에서 창구 끄기');
        }
    }

    const key = readKey();
    st.key = key;
    if (!key) st.note = '콘솔 API 키 파일이 없습니다 (' + KEY_FILE + ')';
    else if (st.paused) st.note = '꺼 둔 상태입니다 — 화면에서 [창구 켜기]를 누르면 다시 받습니다';
    else if (subAuthDown()) st.note = SUB_LOGIN_NOTE;   // #798
    else st.note = '';

    const active = !!key && !st.paused;
    if (active && !st.running.size && Date.now() - st.lastBeat >= BEAT_MS) { await heartbeat('idle'); st.lastBeat = Date.now(); }

    st.active = active;
    await writeState();
}

async function tick(mode) {
    if (mode || Date.now() - st.lastSlow >= TICK_MS) { await slowTick(); st.lastSlow = Date.now(); }
    const key = st.key;
    if (st.paused && !st.sub) return false;
    if (st.running.size >= PARALLEL) return false;
    const o = await nextOrder(st.onlyId);
    if (!o) return false;
    const mine = (await subscriptionUsers()).has(Number(o.created_by_id));   // 대표 본인 지시인가
    const direct = !st.fast.off && st.fast.direct && fast.route(o, null).lane === 'direct_qty';   // AI를 안 쓰는 일은 키가 없어도 된다
    if (!mine && !st.sub && !key && !direct) { st.note = '콘솔 API 키 파일이 없어 직원 지시를 처리하지 못합니다'; return false; }
    if (mode === 'dry') { const rt = st.fast.off ? { lane: 'ai', model: MODEL, why: '종전 방식' } : fast.route(o, FORCED_MODEL); log(`(시험) 처리할 지시 #${o.id} ${o.status} → ${rt.lane} ${rt.model || ''} (${rt.why})`); return true; }
    try { trust.ensure(); } catch (e) { /* 신뢰 등록은 창을 직접 열 때만 필요하다 */ }
    if (direct) st.directBusy = true;
    // #798 대표 요금제가 만료된 것을 본 뒤 30분은 대표 지시도 콘솔 키로(헛시도 없이) · --sub 시험은 그대로 대표 요금제
    const useKey = st.sub ? null : (mine && !subAuthDown()) ? null : key;
    const p = handle(o, useKey).catch(e => { log(`#${o.id} 처리 실패: ${e.message}`); if (st.running.has(o.id)) { st.running.delete(o.id); st.needRecoverAt = Date.now(); log(`#${o.id} 자리 비움(처리 끝 기록 중 DB 오류 · 자식은 이미 끝남) → ${RECOVER_MIN}분 뒤 기동 복구와 같은 판정 #1164`); } }).finally(() => { if (direct) st.directBusy = false; });
    if (mode && !st.multi) await p;   // 시험(--once 1건)은 끝까지 기다린다 · --ids 여러 건과 상주 모드는 바로 다음 자리를 본다
    return true;
}

// #701 보완(워커2 점검): 기동 복구 — 앞 대기 프로그램이 죽어 「처리중」으로 남은 창구 지시를 대기로 되돌린다(server.js 기동 복구와 같은 뜻 · 창구 몫만).
//   대상 = status 처리중 · 창구가 집은 기록(audit desk_claim)이 있거나 만든 지 N분 넘음 · 마지막 집은 시각이 N분(기본 3) 전 · 시험 계정(≥990000) 제외
//   · 살아 있는 다른 창구의 heartbeat 가 지금 그 지시를 가리키면(at 이 N분 안) 건너뜀. 시각 비교는 SQL 안에서(naive timestamp — 메모리 jeju-db-time-calc).
//   deps 는 시험용 주입(가짜 pool·log·audit) · 돌려주는 값 = 되돌린 id 배열.
// #829 잠금 포트를 들고 있는 pid(Windows netstat) — 로그용 · 못 찾으면 null
function portOwnerPid(port) {
    if (process.platform !== 'win32') return null;
    try { const r = spawnSync('netstat', ['-ano', '-p', 'tcp'], { encoding: 'utf8', windowsHide: true, timeout: 5000 }); const m = new RegExp('127\\.0\\.0\\.1:' + port + '\\s+\\S+\\s+LISTENING\\s+(\\d+)').exec(String(r.stdout || '')); return m ? Number(m[1]) : null; } catch (_) { return null; }
}
const RECOVER_MIN = 3;
async function recoverOrphans(deps) {
    const d = Object.assign({ pool, log, audit: require('./_db').audit, minutes: RECOVER_MIN, now: Date.now, dead: [], skip: [] }, deps || {});
    const skip = new Set((Array.isArray(d.skip) ? d.skip : []).map(Number));   // #1164 돌던 중 복구(주기 안) = 이 프로세스가 지금 돌리는 지시는 손대지 않음(기동 때는 빈 목록 = 종전 그대로)
    // #829 보완: 앞 창구가 자식을 끈 채 죽은 지시(pid 파일에 있던 것)는 결과를 올릴 길이 없다 → heartbeat·3분 조건 없이 「대기」로(교차 점검 2 — 종전엔 자식이 살아 respond 까지 갔음)
    const dead = [...new Set((Array.isArray(d.dead) ? d.dead : []).map(Number).filter(x => x > 0))];
    const doneDead = [];
    if (dead.length) {
        const u = await d.pool.query(`UPDATE pending_orders SET status = '대기', result = CASE WHEN result->>'type' = 'live' THEN NULL ELSE result END WHERE id = ANY($1::int[]) AND status = '처리중' AND is_deleted = false RETURNING id`, [dead]);
        for (const r of u.rows) { doneDead.push(Number(r.id)); d.log(`기동 복구: #${r.id} 대기로(앞 창구가 자식을 끈 채 꺼짐 · heartbeat 와 무관)`); try { await d.audit('desk_recover', Number(r.id), { status: '대기', why: '기동 복구 #829 — 자식 끊긴 지시' }); } catch (e) { /* 기록 실패는 무시 */ } }
    }
    const hb = ((await d.pool.query(`SELECT value FROM agent_office_config WHERE key = 'desk_heartbeat'`)).rows[0] || {}).value || null;
    const hbFresh = !!(hb && hb.at && Number.isFinite(Date.parse(hb.at)) && d.now() - Date.parse(hb.at) < d.minutes * 60000);
    const rows = (await d.pool.query(
        `SELECT o.id, o.created_by_id, a.last_claim
           FROM pending_orders o
           LEFT JOIN (SELECT target_id, MAX(created_at) AS last_claim FROM audit_logs WHERE source = 'desk' AND action = 'desk_claim' AND target_type = 'pending_order' GROUP BY target_id) a ON a.target_id = o.id
          WHERE o.status = '처리중' AND o.is_deleted = false AND COALESCE(o.created_by_id, 0) < 990000
            AND NOT (o.content LIKE '[VM]%')   -- #1042: VM 러너 몫인 「[VM]」 줄은 되돌리지 않음
            AND COALESCE(a.last_claim, o.created_at) < now() - make_interval(mins => $1::int)
          ORDER BY o.id`, [d.minutes])).rows;
    const done = [...doneDead];
    for (const r of rows) {
        if (dead.includes(Number(r.id))) continue;   // 위에서 이미 처리
        if (skip.has(Number(r.id))) continue;   // #1164
        const hbHas = hb && (Number(hb.order_id) === Number(r.id) || (Array.isArray(hb.order_ids) && hb.order_ids.map(Number).includes(Number(r.id))));   // #829 order_ids(전부) 또는 종전 order_id
        if (hbFresh && hbHas) { d.log(`기동 복구: #${r.id} 는 살아 있는 창구가 처리 중(heartbeat) — 그대로 둠`); continue; }
        const u = await d.pool.query(`UPDATE pending_orders SET status = '대기', result = CASE WHEN result->>'type' = 'live' THEN NULL ELSE result END WHERE id = $1 AND status = '처리중' RETURNING id`, [r.id]);
        if (!u.rows.length) continue;
        done.push(r.id);
        d.log(`기동 복구: #${r.id} 대기로(앞 창구가 집은 채 죽음 · ${d.minutes}분 넘음)`);
        try { await d.audit('desk_recover', r.id, { status: '대기', why: '기동 복구 #701' }); } catch (e) { /* 기록 실패는 무시 */ }
    }
    return done;
}

// #1164(11/15 · 대표 「고쳐줘」): DB 응답이 한 번 늦었다고 통째로 꺼지지 않는다 — 주기 오류는 적고 다시(연속 실패면 간격을 늘림 · 최대 30초 = 화면 「자리 비움」 2분 안)
//   연속 LOOP_FAIL_MAX 번(약 10분) 넘게 못 닿고 돌던 창구도 없으면 그때 종료 1 → 감시자(launcher-guard)가 다시 켬(최후 안전망 그대로) · 돌던 창구가 있으면 죽이지 않고 계속 기다림
//   쓰기를 보낸 뒤 끊김(_db dbState.lostAt)·처리 끝 기록 실패(st.needRecoverAt) = 다시 보내지 않음(종전 원칙) · RECOVER_MIN 분 뒤 주기가 다시 성공하면 기동 복구와 같은 판정을 한 번(지금 돌리는 지시는 skip)
const LOOP_FAIL_MAX = Math.max(1, parseInt(process.env.DESK_LOOP_FAIL_MAX, 10) || 25);
const LOOP_BACKOFF_MAX_MS = Math.max(1, parseInt(process.env.DESK_LOOP_BACKOFF_MAX_MS, 10) || 30000);
const RECOVER_LATE_MS = Math.max(0, parseInt(process.env.DESK_RECOVER_LATE_MS, 10) || (RECOVER_MIN * 60000 + 30000));
function loopFail(e) { st.failN = (st.failN || 0) + 1; log('주기 오류(재시도 · 연속 ' + st.failN + '번): ' + e.message); }
async function lateRecover(deps) {
    const dbs = require('./_db').dbState || {};
    const since = Math.max(dbs.lostAt || 0, st.needRecoverAt || 0);
    if (!since || Date.now() - since < RECOVER_LATE_MS) return null;
    const mark = since;
    const ids = await recoverOrphans(Object.assign({ skip: [...st.running.keys()] }, deps || {}));
    log('주기 안 복구(보낸 뒤 끊김 ' + Math.round((Date.now() - mark) / 1000) + '초 뒤): ' + (ids.length ? '대기로 ' + ids.join(',') : '되돌릴 「처리중」 없음') + ' #1164');
    if ((dbs.lostAt || 0) <= mark) dbs.lostAt = 0;
    if ((st.needRecoverAt || 0) <= mark) st.needRecoverAt = 0;
    return ids;
}

async function main() {
    const mode = process.argv.includes('--dry') ? 'dry' : process.argv.includes('--once') ? 'once' : null;
    st.sub = process.argv.includes('--sub');
    const idx = process.argv.indexOf('--id');
    st.onlyId = idx > 0 ? parseInt(process.argv[idx + 1], 10) || 0 : 0;
    if (mode) {
        // 시험: --ids 1,2,3 = 그 지시들을 한 프로세스에서 차례로 · --warm = 켜 둔 창구 방식으로(설정과 무관하게)
        st.forceWarm = process.argv.includes('--warm');
        const li = process.argv.indexOf('--ids');
        const ids = li > 0 ? String(process.argv[li + 1] || '').split(',').map(x => parseInt(x, 10)).filter(Boolean) : [st.onlyId];
        const runs = [];
        st.multi = ids.length > 1;
        // 지정한 지시들도 상주 모드와 같은 규칙(같은 사람은 차례로 · 중간발주는 한 번에 하나)으로 자리가 날 때 띄운다
        const left = [...ids]; const t0 = Date.now();
        while (left.length && Date.now() - t0 < RUN_TIMEOUT_MS) {
            for (const id of [...left]) {
                st.onlyId = id;
                const did = await tick(mode);
                if (did) { runs.push({ id, did }); left.splice(left.indexOf(id), 1); continue; }
                const cur = (await pool.query(`SELECT status FROM pending_orders WHERE id = $1`, [id])).rows[0];
                if (!cur || !['대기', '승인됨'].includes(cur.status)) { runs.push({ id, did: false, status: cur ? cur.status : '없음' }); left.splice(left.indexOf(id), 1); }
            }
            if (left.length) await new Promise(r => setTimeout(r, 1000));
        }
        while (st.running.size) await new Promise(r => setTimeout(r, 500));
        for (let i = 0; i < 1200 && noteJobs.size; i++) await new Promise(r => setTimeout(r, 500));   // #1378 시험 실행은 걸어 둔 쪽지가 끝날 때까지(최대 10분)
        for (let i = 0; i < 20 && [...warm.values()].some(w => w.busy); i++) await new Promise(r => setTimeout(r, 500));
        warmReap(true);
        console.log(JSON.stringify({ ok: true, did: runs.some(x => x.did), note: st.note, last: st.lastDone, runs }));
        await pool.end();
        return;
    }
    await new Promise((resolve, reject) => {
        const srv = net.createServer();
        srv.once('error', e => { if (e.code === 'EADDRINUSE') { log('포트 ' + LOCK_PORT + ' 점유자 pid=' + (portOwnerPid(LOCK_PORT) || '?') + ' — 이미 실행 중이라 이 실행은 끝냄'); return reject(new Error('이미 실행 중입니다')); } reject(e); });   // #829 누가 들고 있는지 한 줄
        srv.listen(LOCK_PORT, '127.0.0.1', () => resolve(srv));
    });
    trimLog();
    // #829 ① 앞 창구가 남긴 자식(pid 파일)을 먼저 끈다 → ② 그 뒤에 「처리중」을 되돌린다. 순서가 이래야 되돌린 지시를 새 창구가 집는 동안 옛 자식이 같은 지시의 결과를 올리는 일이 없다.
    let deadIds = [];
    try { const k = killOrphanKids(); deadIds = k.order_ids; if (k.killed.length || k.order_ids.length) log('기동 복구: 앞 창구 자식 ' + k.killed.length + '개 끔 · 끊긴 지시 ' + k.order_ids.join(',')); } catch (e) { log('기동 복구: 앞 창구 자식 끄기 실패(무시): ' + e.message); }
    try { const ids = await recoverOrphans({ dead: deadIds }); if (!ids.length) log('기동 복구: 되돌릴 「처리중」 없음'); } catch (e) { log('기동 복구 실패(무시 · 다음 기동 때 다시): ' + e.message); }   // #701 보완
    log('대기 프로그램 시작 host=' + os.hostname() + ' model=' + (FORCED_MODEL || '자동(sonnet/opus)') + ' #498 · 동시 ' + PARALLEL + '개 #503' + (process.env.DESK_GUARDED ? ' · 감시자 아래(pid ' + process.pid + ') #701' : ' · 감시자 없음(pid ' + process.pid + ')'));
    orph.startSweep({ log, cfgGet, cfgSet });   // #1446 부모 잃은 창구 프로세스 묶음이 10분 넘게 CPU 를 쓰면 끔(설정 desk_orphan · 기록 desk_orphan_last)
    for (;;) {
        let ok = true;
        try { await tick(null); } catch (e) { ok = false; loopFail(e); }
        if (ok) { if (st.failN) log('주기 회복 — DB 다시 닿음(연속 실패 ' + st.failN + '번 뒤) #1164'); st.failN = 0; try { await lateRecover(); } catch (e) { log('주기 안 복구 실패(다음 주기에 다시): ' + e.message); } }
        if (st.failN >= LOOP_FAIL_MAX && !st.running.size && ![...warm.values()].some(w => w.busy)) { log('DB 연속 ' + st.failN + '번 실패 · 돌던 창구 없음 → 종료 1(감시자가 다시 켬) #1164'); try { await pool.end(); } catch (_) { /* 무시 */ } process.exit(1); }
        const base = st.fast.poll ? POLL_MS : TICK_MS;
        await new Promise(r => setTimeout(r, st.failN ? Math.min(LOOP_BACKOFF_MAX_MS, base * Math.pow(2, Math.min(st.failN - 1, 4))) : base));
    }
}
if (require.main === module) main().catch(async e => { log('종료: ' + e.message); try { await pool.end(); } catch (_) { /* 무시 */ } process.exit(e.message === '이미 실행 중입니다' ? 0 : 1); });
module.exports = { recoverOrphans, _t1401: { clobePlanFor, clobeGateTest, runDesk, clobeReset: () => { clobeCfg = null; clobeCfgAt = 0; } }, _t1378: { noteSchedule, noteFire, noteCancel, noteJobs, noteRead, noteFile, noteDrop, threadPatch, threadSave, threadLoad, runNote, sessionPath, killAllKids, st }, _t1375: { subAuthDown, credFresh, CRED_FILE, SUB_RETRY_MS, st }, _t1334: { mover, subReset: () => { subIds = null; }, threadKey, threadLoad, threadSave, sessionAlive, threadRoot, threadNote, promptPrefetched, runDesk, runWarm, warmReap, handle, st, THREADS_FILE }, _t1164: { loopFail, lateRecover, st, LOOP_FAIL_MAX }, _t975: { hfClassify, hfNote, HF_FLAG, HF_TODO_TEXT, HF_ORDER_RE }, _t829: { killAllKids, kidsSave, killOrphanKids, procInfo, heartbeat, portOwnerPid, KIDS_FILE, runDesk, findClaude }, _t799: { killTree, endWatcher, kids, nextOrder }, _t916: { procInfoProc, spawnG, shipMaybe, rankMaybe, shs, krs }, _t813: { loginExpiredNote, loginRecovered, dupDecide, dupParent, dupGo, st, LOGIN_FLAG, LOGIN_TODO_TEXT } };   // #701 시험용(직접 실행일 때만 main 이 돈다)
