// #1378 검증 — 길어지고 쉰 채팅은 쪽지로 가볍게 잇기(scripts/desk/fast.js slim* · launcher.js 쪽지 실행·갈아타기)
//   ① 판정 단위(순수) ② launcher.handle() 실제로 돌림: DB = 메모리 pglite · claude = 이 파일이 만드는 가짜 자식 → 실DB·실AI·외부 0
//   실행: PGLITE_DIR=<pglite 폴더> node scripts/verify-1378-slim.js
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), cp = require('child_process'), crypto = require('crypto');
if (!process.env.PGLITE_DIR) { console.log('PGLITE_DIR 필요(@electric-sql/pglite 가 깔린 폴더)'); process.exit(2); }
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'v1378-'));
const CFG = path.join(TMP, 'claude'), PJ = path.join(CFG, 'projects', 'p'); fs.mkdirSync(PJ, { recursive: true });
process.env.USERPROFILE = process.env.HOME = TMP;
process.env.CLAUDE_CONFIG_DIR = CFG; process.env.DESK_LOG = path.join(TMP, 'l.log'); process.env.DESK_THREADS = path.join(TMP, 'threads.json'); process.env.DESK_NOTES = path.join(TMP, 'notes');
process.env.DESK_MOVE_MS = '200'; process.env.DESK_END_POLL_MS = '150'; process.env.AKKOME_CLAUDE_EXE = process.execPath;
delete process.env.AKKOME_MODEL; delete process.env.DESK_FAST; delete process.env.DESK_SLIM_FORCE; delete process.env.DESK_NOTE_NOPERSIST;
let pass = 0, fail = 0;
const ok = (c, m) => { c ? pass++ : fail++; console.log((c ? '  ✅ ' : '  ❌ ') + m); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const FLAG = n => path.join(TMP, 'flag-' + n);   // 가짜 claude 동작 바꾸기(파일이 있으면)

// ── 가짜 claude: 지시 실행(stream-json · 세션 파일에 글 쌓음 · usage 에 문맥 크기) / 쪽지 실행(--fork-session · json 한 줄)
const FAKE = path.join(TMP, 'fake.js');
function fakeClaude() {
    const fs = require('fs'), path = require('path'), crypto = require('crypto'); const A = process.argv.slice(2);
    const NL = String.fromCharCode(10);
    const P = path.join(process.env.CLAUDE_CONFIG_DIR, 'projects', 'p'), T = process.env.V1378_TMP; const has = n => fs.existsSync(path.join(T, 'flag-' + n));
    const ri = A.indexOf('--resume'), old = ri >= 0 ? A[ri + 1] : null, fork = A.includes('--fork-session'), sj = A.includes('--input-format');
    let sid = ri >= 0 && !fork ? old : crypto.randomUUID();
    const out = o => process.stdout.write(JSON.stringify(o) + NL); const sl = ms => new Promise(r => setTimeout(r, ms)); const f = x => path.join(P, x + '.jsonl');
    if (ri >= 0 && !fs.existsSync(f(old))) { out({ type: 'result', is_error: true, errors: ['No conversation found with session ID: ' + old], session_id: old }); process.exit(1); }
    const between = (t, a, b) => { const i = t.indexOf(a); if (i < 0) return null; const j = t.indexOf(b, i + a.length); return t.slice(i + a.length, j); };
    const turn = async t => {
        if (t === '/clear') { sid = crypto.randomUUID(); out({ type: 'system', subtype: 'init', session_id: sid }); out({ type: 'result', is_error: false, result: '', session_id: sid }); return; }
        const id = Number(between(t, '새 지시 #', ' ')); const g = JSON.parse(between(t, '<지시>' + NL, NL + '</지시>'));
        out({ type: 'system', subtype: 'init', session_id: sid });
        const slim = t.includes('<채팅 기억 쪽지>');
        if (g.content.includes('쪽지죽음') && slim) process.exit(3);
        const mem = fs.existsSync(f(sid)) ? fs.readFileSync(f(sid), 'utf8').split(NL).filter(Boolean) : [];
        fs.appendFileSync(f(sid), JSON.stringify(g.content) + NL);
        const ctx = g.content.includes('큰') ? 420000 : 9000;
        out({ type: 'fake_respond', id, answer: JSON.stringify({ mem: mem.length + 1, resume: ri >= 0 ? old : null, sid, slim, oldp: t.includes('옛 대화 기록 파일'), follow: !!(g.follow_of && g.follow_of.answer), key: process.env.ANTHROPIC_API_KEY ? 'key' : 'sub', model: A[A.indexOf('--model') + 1], warm: sj }) });
        out({ type: 'result', is_error: false, result: '끝', session_id: sid, num_turns: 1, total_cost_usd: 0.5 * (mem.length + 1), usage: { iterations: [{ input_tokens: 2, cache_read_input_tokens: ctx - 500, cache_creation_input_tokens: 498 }] } });
    };
    process.stdin.setEncoding('utf8');
    if (sj) { let lb = '', q = Promise.resolve(); process.stdin.on('data', d => { lb += d; let i; while ((i = lb.indexOf(NL)) >= 0) { const l = lb.slice(0, i); lb = lb.slice(i + 1); const t = JSON.parse(l).message.content[0].text; q = q.then(() => turn(t)); } }); process.stdin.on('end', () => { q.then(() => process.exit(0)); }); return; }
    let b = ''; process.stdin.on('data', d => { b += d; });
    process.stdin.on('end', async () => {
        if (fork) {
            fs.appendFileSync(path.join(T, 'note-runs'), JSON.stringify({ args: A, prompt: b, key: process.env.ANTHROPIC_API_KEY ? 'key' : 'sub' }) + NL);
            if (!A.includes('--no-session-persistence')) fs.copyFileSync(f(old), f(sid));
            if (has('noteslow')) await sl(8000);
            const good = ['## 1. 확정 규칙', '- 글꼴 굵은 고딕 · 귤색', '## 2. 확정 문구', '- 「제주 햇귤」', '## 3. 반려된 안', '- 파란 바탕(대표 반려)', '## 4. 결과물', '- 시안2 = .scratch9001/sian2.png', '## 5. 진행 상태', '- 시안2 글자 크기 고치는 중 · 다음 = 색 확정 · 아직 답을 기다리는 질문 없음'].join(NL);
            const cf = path.join(T, 'flag-notecost'), cost = fs.existsSync(cf) ? Number(fs.readFileSync(cf, 'utf8')) : 0.18, tool = has('notetool');
            out({ type: 'result', subtype: 'success', num_turns: tool ? 2 : 1, permission_denials: tool ? [{ tool_name: 'Bash' }] : [], is_error: has('noteerr'), result: has('notebad') ? '쪽지를 못 쓰겠어요' : good, session_id: sid, total_cost_usd: cost, usage: { input_tokens: 2, cache_read_input_tokens: 401000, cache_creation_input_tokens: 900, output_tokens: 800 } });
            process.exit(0);
        }
        await turn(b); process.exit(0);
    });
}
process.env.V1378_TMP = TMP;
fs.writeFileSync(FAKE, '(' + fakeClaude.toString() + ')();');
const { PGlite } = require(path.join(process.env.PGLITE_DIR, 'node_modules', '@electric-sql', 'pglite'));
const pg = new PGlite();
const pool = { query: async (t, p) => { const r = await pg.query(t, (p || []).map(x => x && typeof x === 'object' && !Array.isArray(x) ? JSON.stringify(x) : x)); return { rows: r.rows, rowCount: r.affectedRows }; }, end: async () => { }, on() { } };
const spawns = [];
const realSpawn = cp.spawn;
cp.spawn = function (exe, args, opt) {
    if (exe !== process.execPath || !args.includes('-p') || !args.includes('--model')) return realSpawn(exe, args, opt);
    const ch = realSpawn(process.execPath, [FAKE, ...args], opt); spawns.push(args);
    if (ch.stdout && !args.includes('--fork-session')) { let b = ''; ch.stdout.on('data', d => { b += d; let i; while ((i = b.indexOf('\n')) >= 0) { const l = b.slice(0, i); b = b.slice(i + 1); if (l.includes('"fake_respond"')) { const j = JSON.parse(l); pool.query(`UPDATE pending_orders SET status='완료', result=$2, processed_at=NOW() WHERE id=$1 AND status='처리중'`, [j.id, JSON.stringify({ type: 'desk_answer', answer: j.answer })]); } } }); }
    return ch;
};
const ROOT = path.join(__dirname, '..');
const dbPath = require.resolve('./desk/_db.js');
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: { pool, ROOT, heartbeat: async () => { }, step: (k, t) => ({ k, t }), appendStep: async () => { }, audit: async () => { }, dbState: {} } };
const L = require('./desk/launcher.js'), fast = require('./desk/fast.js'), T = L._t1334, S = L._t1378;

const STAFF = 7, OWNER = 1, KEY = 'sk-ant-x';
const mk = async (content, uid, reply) => (await pool.query(`INSERT INTO pending_orders (content, status, created_by, created_by_id, reply_to) VALUES ($1, '대기', $2, $3, $4) RETURNING id`, [content, 'u' + uid, uid, reply || null])).rows[0].id;
const run = async (id, key) => {
    const o = (await pool.query(`SELECT id, status, created_by, created_by_id, false AS has_image, content, reply_to, NULL AS file_name FROM pending_orders WHERE id=$1`, [id])).rows[0];
    await T.handle(o, key || null);
    const a = (await pool.query(`SELECT status, result FROM pending_orders WHERE id=$1`, [id])).rows[0];
    let v = null; try { v = JSON.parse(a.result.answer); } catch (e) { /* 답 없음 */ }
    return Object.assign({ status: a.status }, v || {});
};
const set = c => { T.st.fast = fast.settings(c); };
const ON = { thread_users: 'all', slim: true };
const tkOf = (root, key, uid) => root + ':' + (key ? 'key' : 'sub') + ':' + uid;
const entOf = tk => S.threadLoad()[tk];
const ago = (tk, sec) => { const v = S.threadLoad(); v[tk].end = new Date(Date.now() - sec * 1000).toISOString(); if (v[tk].noteAt) v[tk].noteAt = v[tk].end; fs.writeFileSync(process.env.DESK_THREADS, JSON.stringify(v)); };
const fire = async tk => { const j = S.noteJobs.get(tk); if (!j) return false; clearTimeout(j.timer); await S.noteFire(tk, j, KEY); return true; };
const noteRuns = () => { try { return fs.readFileSync(path.join(TMP, 'note-runs'), 'utf8').split('\n').filter(Boolean).map(x => JSON.parse(x)); } catch (e) { return []; } };
const logTxt = () => { try { return fs.readFileSync(process.env.DESK_LOG, 'utf8'); } catch (e) { return ''; } };
const flag = (n, on) => { if (on) fs.writeFileSync(FLAG(n), ''); else { try { fs.unlinkSync(FLAG(n)); } catch (e) { /* 없음 */ } } };
const sha = p => crypto.createHash('sha1').update(fs.readFileSync(p)).digest('hex');

(async () => {
    console.log('① 판정 단위(순수)');
    let f = fast.settings(null);
    ok(f.slim === false && f.slim_ctx === 300000 && f.slim_idle_sec === 240 && f.slim_gap_sec === 300, '기본 = 꺼짐 · 30만 · 4분 · 5분');
    f = fast.settings({ slim: true, slim_ctx: 10, slim_idle_sec: 999, slim_gap_sec: 60 }); ok(f.slim && f.slim_ctx === 300000 && f.slim_idle_sec === 240 && f.slim_gap_sec === 300, '범위 밖 값 = 기본값(4분은 270초까지 · 5분 아래로 못 내림)');
    f = fast.settings({ slim: true, slim_ctx: 250000, slim_idle_sec: 200, slim_gap_sec: 600 }); ok(f.slim_ctx === 250000 && f.slim_idle_sec === 200 && f.slim_gap_sec === 600, '설정값 따름');
    ok(!fast.settings({ slim: 'true' }).slim && !fast.settings({ off: true, slim: true }).slim, '"true" 글자·off = 꺼짐');
    f = fast.settings({ slim: true });
    const now = Date.now(), E = (o) => Object.assign({ sid: 's1', ctx: 420000, noteFor: 's1', end: new Date(now - 400000).toISOString(), keyed: true }, o);
    const N = '## 1. 확정 규칙\n가\n## 2. 확정 문구\n나\n## 3. 반려된 안\n없음\n## 4. 결과물\n.scratch1/a.png\n## 5. 진행 상태\n' + '다'.repeat(120);
    ok(fast.noteCheck(N) && !fast.noteCheck(N.replace('## 3. 반려된 안', '## 3 반려')) && !fast.noteCheck('짧음') && !fast.noteCheck(null), '쪽지 검사 = 다섯 칸 머리·길이');
    const P = (o, e) => fast.slimPlan(f, E(e), Object.assign({ keyed: true, noteText: N, now }, o));
    ok(P({}) === 'note', '큰 탭 · 5분 넘게 쉼 · 쪽지 있음 · 콘솔 = 쪽지로');
    ok(P({ keyed: false }) === 'resume' && P({ keyed: false, force: true }) === 'note', '대표 요금제(키 없음) = 종전 · 시험 강제 칸이면 쪽지');
    ok(P({}, { ctx: 299999 }) === 'resume' && P({}, { ctx: null }) === 'resume', '30만 아래·문맥 모름 = 종전');
    ok(P({}, { end: new Date(now - 299000).toISOString() }) === 'resume' && P({}, { end: undefined }) === 'resume', '5분 안·끝난 시각 모름 = 종전 이어 쓰기');
    ok(P({}, { noteFor: 'old' }) === 'resume' && P({ noteText: null }) === 'resume' && P({ noteText: '깨진 쪽지' }) === 'resume', '쪽지가 다른 세션 것·없음·깨짐 = 종전');
    ok(P({}, { noteAt: new Date(now - 200000).toISOString() }) === 'resume' && P({}, { noteAt: new Date(now - 350000).toISOString() }) === 'note' && P({}, { noteAt: '깨짐' }) === 'note', '쉰 시간 = max(끝난 시각, 쪽지 만든 시각) 기준(쪽지 뒤 5분 안 = 이어 쓰기)');
    ok(fast.slimPlan(fast.settings(null), E(), { keyed: true, noteText: N, now }) === 'resume' && fast.slimPlan(fast.settings({ off: true, slim: true }), E(), { keyed: true, noteText: N, now }) === 'resume', 'slim 꺼짐·off = 종전');
    ok(fast.slimNoteDue(f, E(), true) && !fast.slimNoteDue(f, E(), false) && !fast.slimNoteDue(f, E({ ctx: 1000 }), true) && !fast.slimNoteDue(fast.settings(null), E(), true), '쪽지 걸기 = 켬 · 콘솔 · 30만 이상만');
    ok(fast.slimNoteNow(f, E({ end: new Date(now - 250000).toISOString() }), 's1', now) && !fast.slimNoteNow(f, E({ end: new Date(now - 291000).toISOString() }), 's1', now) && !fast.slimNoteNow(f, E({ end: new Date(now - 250000).toISOString() }), 's2', now), '쪽지 실행 = 끝난 뒤 290초 안(임시 저장 살아 있음) · 그 사이 새 실행 없을 때만');
    ok(fast.usageCtx({ iterations: [{ cache_read_input_tokens: 5 }, { cache_read_input_tokens: 400000, cache_creation_input_tokens: 1000, input_tokens: 2 }] }) === 401002 && fast.usageCtx({ cache_read_input_tokens: 7 }) === 7 && fast.usageCtx(null) === null, '문맥 크기 = 마지막 요청 기준');
    const np = fast.notePrompt(); ok(fast.NOTE_HEADS.every(h => np.includes(h)) && /짐작으로 채우지 말 것/.test(np) && /손님 이름·전화번호·주문번호는 일에 꼭 필요한 것만/.test(np) && /경로·파일 이름/.test(np) && /도구를 쓰지 말고/.test(np), '쪽지 지시문 = 다섯 칸 · 짐작 금지 · 손님 정보 · 경로 · 도구 안 씀');
    const si = fast.slimIntro(N, '/x/old.jsonl', 41); ok(si.includes('<채팅 기억 쪽지>') && si.includes('/x/old.jsonl') && /Grep/.test(si) && /#41/.test(si) && /권한\(from_role\)/.test(si), '새 세션 안내 = 쪽지 · 옛 기록 경로(Grep) · 앞 지시 번호 · 권한');

    await pg.exec(`CREATE TABLE pending_orders (id SERIAL PRIMARY KEY, content TEXT, status TEXT, created_by TEXT, created_by_id INT, reply_to INT, result JSONB, run_id INT, image_data TEXT, image_mime TEXT, file_name TEXT, image_more JSONB, payload JSONB, is_deleted BOOLEAN DEFAULT false, created_at TIMESTAMP DEFAULT NOW(), processed_at TIMESTAMP);
        CREATE TABLE agents (id INT, role TEXT, is_deleted BOOLEAN); CREATE TABLE agent_runs (id SERIAL, agent_id INT, steps JSONB, is_test BOOLEAN);
        CREATE TABLE users (id INT, username TEXT, role TEXT, position TEXT, deleted_at TIMESTAMP); CREATE TABLE agent_office_config (key TEXT PRIMARY KEY, value JSONB, updated_at TIMESTAMP);
        CREATE TABLE audit_logs (action TEXT, target_type TEXT, target_id TEXT, changes JSONB, source TEXT, actor_name TEXT);
        INSERT INTO users VALUES (1,'admin','admin','대표',NULL),(7,'s','staff','사원',NULL);
        INSERT INTO agent_office_config VALUES ('desk_subscription_users', '{"ids":[1,10]}', NOW());`);

    console.log('② slim 꺼짐 = 종전 그대로');
    set({ thread_users: 'all' });
    const o1 = await mk('큰 그림 만들어줘', STAFF), O1 = await run(o1, KEY); const o2 = await mk('큰 둘째', STAFF, o1), O2 = await run(o2, KEY);
    const tk0 = tkOf(o1, KEY, STAFF);
    ok(O2.resume === O1.sid && Object.keys(entOf(tk0)).sort().join() === 'at,cost,last,n,sid', '꺼짐 = 종전 --resume · 탭 기록 칸도 종전(at,cost,last,n,sid)');
    ok(S.noteJobs.size === 0 && !spawns.some(a => a.includes('--fork-session')) && noteRuns().length === 0, '꺼짐 = 쪽지 안 걺 · 갈래 실행 0');
    ago(tk0, 600); const o3 = await mk('큰 셋째(10분 뒤)', STAFF, o2), O3 = await run(o3, KEY); ok(O3.resume === O1.sid && !O3.slim, '꺼짐이면 오래 쉬어도 종전 --resume');

    console.log('③ 켬 — 쪽지 걸기·만들기');
    set(ON);
    const a1 = await mk('큰 카드뉴스 만들어줘', STAFF), A1 = await run(a1, KEY);
    const tk = tkOf(a1, KEY, STAFF); let e = entOf(tk);
    ok(e && e.ctx === 420000 && e.keyed === true && e.model === 'opus' && typeof e.lean === 'boolean' && Number.isFinite(Date.parse(e.end)) && !/sk-ant/.test(JSON.stringify(S.threadLoad())), '탭 기록 = 문맥·끝난 시각·실행 설정(열쇠 값 없음)');
    ok(S.noteJobs.has(tk), '큰 탭(42만) = 쪽지 타이머 걸림');
    const s1 = await mk('작은 조회 해줘', STAFF), S1 = await run(s1, KEY); ok(!S.noteJobs.has(tkOf(s1, KEY, STAFF)) && S1.status === '완료', '작은 탭 = 안 걺');
    const w1 = await mk('대표 큰 그림 만들어줘', OWNER), W1 = await run(w1, null); ok(W1.key === 'sub' && !S.noteJobs.has(tkOf(w1, null, OWNER)), '대표 요금제(키 없이) = slim 켜도 안 걺');
    const oldFile = path.join(PJ, A1.sid + '.jsonl'), oldSha = sha(oldFile);
    ok(await fire(tk), '타이머 깨움');
    let nr = noteRuns(); const na = nr[nr.length - 1];
    ok(nr.length === 1 && na.args.includes('--fork-session') && na.args[na.args.indexOf('--resume') + 1] === A1.sid && na.args[na.args.indexOf('--model') + 1] === 'opus' && na.args.includes('--max-turns') && na.args.includes('json') && na.args.includes('--no-session-persistence') && na.key === 'key', '쪽지 실행 = 옛 세션 갈래 · 같은 모델 · 1턴 · 갈래 파일 안 남김 · 콘솔 키');
    ok(na.args.includes('--strict-mcp-config') === !!e.lean, '실행 설정(lean)이 원래 지시와 같음(임시 저장 앞부분이 같아야 읽힘)');
    e = entOf(tk); const nt = S.noteRead(tk);
    ok(e.noteFor === A1.sid && fast.noteCheck(nt) && /시안2/.test(nt), '쪽지 저장 · 탭 기록 noteFor = 그 세션');
    ok(sha(oldFile) === oldSha, '옛 세션 파일 무변경');
    ok(!fs.readdirSync(PJ).some(x => x !== A1.sid + '.jsonl' && fs.readFileSync(path.join(PJ, x), 'utf8') === fs.readFileSync(oldFile, 'utf8')), '갈래 세션 파일은 뒷정리됨');
    ok(/쪽지 만듦 — 탭 .* 문맥 420k .* \$0\.180 · 캐시 읽기 401k · 새로 쓰기 1k/.test(logTxt()), '로그 = 쪽지 만듦(문맥·초·비용·캐시 읽기) · 누계 빼기가 0 이하면 받은 값 그대로($0.180)');
    ok(!na.args.includes('--dangerously-skip-permissions') && spawns.filter(a => !a.includes('--fork-session')).every(a => a.includes('--dangerously-skip-permissions')), '쪽지 실행만 권한 건너뛰기 없음(지시 실행은 종전 그대로)');
    ok(Number.isFinite(Date.parse(entOf(tk).noteAt)), '탭 기록 noteAt = 쪽지 만든 시각');
    ok(!/카드뉴스|글꼴|제주 햇귤/.test(JSON.stringify(S.threadLoad())), '탭 기록에 글 없음(쪽지는 따로 파일)');

    console.log('④ 지시가 오면');
    const a2 = await mk('큰 둘째(3분 뒤)', STAFF, a1); ago(tk, 180); const A2 = await run(a2, KEY);
    ok(A2.resume === A1.sid && !A2.slim && A2.mem === 2, '5분 안 = 종전 --resume(싸고 기억 온전)');
    ok(!fs.existsSync(S.noteFile(tk)) && S.noteJobs.has(tk), '새 실행 = 옛 쪽지 지움 · 새 타이머');
    await fire(tk); ago(tk, 400);
    const ePrev = entOf(tk);
    const a3 = await mk('큰 셋째(7분 뒤) 시안2 글자 키워줘', STAFF, a2), A3 = await run(a3, KEY);
    ok(!A3.resume && A3.slim && A3.oldp && A3.follow && A3.mem === 1, '5분 넘게 쉼 + 쪽지 = 새 세션(--resume 없음) · 쪽지·옛 기록 경로·직전 답 붙임');
    e = entOf(tk);
    ok(e.sid === A3.sid && e.sid !== A1.sid && e.n === ePrev.n + 1 && e.cost === 0.5 && e.ctx === 420000, '탭 기록 = 새 세션 · 차례 수 이어 셈 · 비용 누계는 새 세션 기준(0부터)');
    ok(/쪽지로 새 세션\(앞 #\d+ · 앞 문맥 420k · \d+분 쉼\)/.test(logTxt()), '로그 = 쪽지로 새 세션(탭·앞 문맥)');
    const a4 = await mk('큰 넷째(바로)', STAFF, a3), A4 = await run(a4, KEY); ok(A4.resume === A3.sid && A4.mem === 2 && !A4.slim, '갈아탄 뒤로는 새 세션을 이어 씀');

    console.log('⑤ 쪽지 쓰는 중 지시 = 버림 · 지시는 안 늦음');
    flag('noteslow', true);
    const j = S.noteJobs.get(tk); clearTimeout(j.timer); const pf = S.noteFire(tk, j, KEY); await sleep(600);
    const nb = noteRuns().length; ok(j.child && j.child.exitCode == null, '쪽지 실행 도는 중');
    const t0 = Date.now(); const a5 = await mk('큰 다섯째(쪽지 쓰는 중)', STAFF, a4), A5 = await run(a5, KEY); await pf;
    ok(A5.resume === A3.sid && Date.now() - t0 < 6000, '원래 세션 --resume 으로 바로(' + Math.round((Date.now() - t0) / 100) / 10 + '초 · 쪽지 기다리지 않음)');
    ok(/쪽지 버림 — 탭/.test(logTxt()) && !fs.existsSync(S.noteFile(tk)) && entOf(tk).noteFor !== A3.sid, '쪽지 버림(로그) · 쪽지 파일 안 생김');
    flag('noteslow', false); await sleep(200);

    console.log('⑥ 실패 = 종전 길');
    for (const fl of ['notebad', 'noteerr']) { flag(fl, true); await fire(tk); flag(fl, false); ok(!fs.existsSync(S.noteFile(tk)) && !entOf(tk).noteFor && new RegExp('쪽지 실패 — 탭').test(logTxt()), (fl === 'notebad' ? '칸 빠진 쪽지' : '실행 오류') + ' = 쪽지 없음'); }
    ago(tk, 600); const a6 = await mk('큰 여섯째(쪽지 없음)', STAFF, a5), A6 = await run(a6, KEY); ok(A6.resume === A3.sid && !A6.slim, '쪽지 없으면 10분 쉬어도 종전 --resume');
    await fire(tk); fs.writeFileSync(S.noteFile(tk), '깨진 쪽지'); ago(tk, 600); const a7 = await mk('큰 일곱째(쪽지 깨짐)', STAFF, a6), A7 = await run(a7, KEY); ok(A7.resume === A3.sid && !A7.slim, '쪽지 파일이 깨졌으면 종전 --resume');
    await fire(tk); ago(tk, 600); const a8 = await mk('큰 쪽지죽음', STAFF, a7), A8 = await run(a8, KEY);
    ok(A8.status === '대기' && T.st.tries.get(a8) === 1, '갈아탄 실행이 죽으면 = 종전처럼 다시 대기(1번째 시도)');
    const A8b = await run(a8, KEY); ok(A8b.status === '완료' && !A8b.slim && !A8b.resume && A8b.follow, '두 번째 시도 = 종전 방식(새 세션 · 직전 1건 · 쪽지 없음)');
    T.st.tries.clear();

    console.log('⑥-2 도구 호출·한 번에 1개·비용 줄');
    S.noteCancel(tk, '시험'); flag('notetool', true); ago(tk, 100); { const jt = { sid: entOf(tk).sid, timer: null, child: null }; S.noteJobs.set(tk, jt); await S.noteFire(tk, jt, KEY); } flag('notetool', false);
    ok(/쪽지 버림 · 도구 호출 — 탭/.test(logTxt()) && !fs.existsSync(S.noteFile(tk)) && entOf(tk).noteFor !== entOf(tk).sid, '도구를 한 번이라도 부른 쪽지 = 버림(로그) · 쪽지 없음');
    fs.writeFileSync(FLAG('notecost'), String(Number(entOf(tk).cost) + 0.056)); ago(tk, 100); { const jt = { sid: entOf(tk).sid, timer: null, child: null }; S.noteJobs.set(tk, jt); await S.noteFire(tk, jt, KEY); } flag('notecost', false);
    ok(/쪽지 만듦 — 탭 .* \$0\.056 · 캐시 읽기/.test(logTxt()), '갈래 비용이 옛 누계를 이어받으면 앞 몫을 뺀 이번 몫($0.056)');
    { const b1 = await mk('큰 두번째 탭 만들어줘', STAFF), B1 = await run(b1, KEY); const tkB = tkOf(b1, KEY, STAFF);
      flag('noteslow', true); ago(tk, 100); ago(tkB, 100); S.noteCancel(tk, '시험'); S.noteCancel(tkB, '시험');
      const ja = { sid: entOf(tk).sid, timer: null, child: null }, jb2 = { sid: entOf(tkB).sid, timer: null, child: null }; S.noteJobs.set(tk, ja); S.noteJobs.set(tkB, jb2);
      const n0 = noteRuns().length; const pa = S.noteFire(tk, ja, KEY); await sleep(500); await S.noteFire(tkB, jb2, KEY);
      ok(/쪽지 건너뜀 — 탭 .*다른 쪽지 실행 중 · 한 번에 1개/.test(logTxt()) && !S.noteJobs.has(tkB) && !fs.existsSync(S.noteFile(tkB)), '쪽지 실행은 한 번에 1개 · 나머지 탭은 건너뜀(종전 --resume)');
      S.noteCancel(tk, '시험'); await pa; flag('noteslow', false); await sleep(200); ok(noteRuns().length - n0 === 1 && B1.status === '완료', '도는 쪽지만 실행됨(1번)'); }
    console.log('⑦ 타이머·끄기·뒷정리');
    const e2 = entOf(tk); S.noteCancel(tk, '시험'); ago(tk, 295); const jb = { sid: e2.sid, timer: null, child: null }; S.noteJobs.set(tk, jb); const nb2 = noteRuns().length; await S.noteFire(tk, jb, KEY);
    ok(noteRuns().length === nb2 && /쪽지 건너뜀 — 탭 .*조건 안 맞음/.test(logTxt()), '끝난 지 290초 넘어 깨면 쪽지 실행 안 함(캐시 풀림 = 제값)');
    S.st.paused = true; ago(tk, 250); S.noteJobs.set(tk, jb); await S.noteFire(tk, jb, KEY); S.st.paused = false; ok(noteRuns().length === nb2 && /꺼 둔 상태/.test(logTxt()), '창구 꺼 둔 상태 = 쪽지 안 돎');
    set({ thread_users: 'all', slim: false }); ago(tk, 250); S.noteJobs.set(tk, jb); await S.noteFire(tk, jb, KEY); ok(noteRuns().length === nb2, '그 사이 slim 을 끄면 쪽지 안 돎');
    set(ON); flag('noteslow', true); ago(tk, 100); const jc = { sid: entOf(tk).sid, timer: null, child: null }; S.noteJobs.set(tk, jc); const pk = S.noteFire(tk, jc, KEY); await sleep(600);
    const killed = S.killAllKids('시험', { kids: new Map(), warm: new Map(), file: path.join(TMP, 'k.json') }); await pk; flag('noteslow', false);
    ok(killed >= 1 && jc.child && jc.child.exitCode !== null, '종료 신호 때 쪽지 실행도 끔');
    S.noteJobs.clear();
    const v = S.threadLoad(); v['999:key:7'] = { sid: 'x', last: 1, n: 1, cost: 0, at: '2020-01-01T00:00:00Z' }; fs.writeFileSync(process.env.DESK_THREADS, JSON.stringify(v)); fs.writeFileSync(S.noteFile('999:key:7'), 'x');
    S.threadSave('1000:key:7', { sid: 'y', last: 2, n: 1, cost: 0, at: new Date().toISOString() }); ok(!S.threadLoad()['999:key:7'] && !fs.existsSync(S.noteFile('999:key:7')), '탭 기록이 90일 지나 지워지면 쪽지도 같이');
    ok(S.noteFile('4219:key:5').endsWith('4219_key_5.md'), '쪽지 파일 이름 = 열쇠의 「:」를 「_」로(윈도우에서도)');

    console.log('⑧ 코드');
    const src = fs.readFileSync(path.join(__dirname, 'desk', 'launcher.js'), 'utf8').replace(/\r\n/g, '\n');
    const nf = src.slice(src.indexOf('async function noteFire'), src.indexOf('\n}\n', src.indexOf('async function noteFire')));
    ok(!/pending_orders|agent_runs|pool\.query|st\.running/.test(nf + src.slice(src.indexOf('function runNote'), src.indexOf('async function noteFire'))), '쪽지 실행은 pending_orders·agent_runs·동시 자리(st.running)를 안 건드림');
    ok(/r\.sid !== ent\.sid/.test(nf), '갈래 파일 지울 때 옛 세션 파일은 안 지움(조건)');
    T.warmReap(true); await sleep(300);
    console.log(`\n#1378 검증 ${pass}/${pass + fail}`);
    process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
