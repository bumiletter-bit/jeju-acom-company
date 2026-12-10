// #1408 검증 — 창구가 claude 를 부를 때 문맥 창 100만 못 박기(scripts/desk/fast.js cliModel·usageWindow·ctxNote · launcher.js runDesk·warmSpawn)
//   ① 순수 함수 ② launcher.handle() 실제로 돌림: DB = 메모리 pglite · claude = 이 파일이 만드는 가짜 자식(받은 --model 인자를 답으로 돌려줌) → 실DB·실AI·외부 0
//   틀 = verify-1378-slim.js 와 같은 꼴 · 실행: PGLITE_DIR=<pglite 폴더> node scripts/verify-1408-ctx.js
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), cp = require('child_process');
if (!process.env.PGLITE_DIR) { console.log('PGLITE_DIR 필요(@electric-sql/pglite 가 깔린 폴더)'); process.exit(2); }
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'v1408-'));
const CFG = path.join(TMP, 'claude'), PJ = path.join(CFG, 'projects', 'p'); fs.mkdirSync(PJ, { recursive: true });
process.env.USERPROFILE = process.env.HOME = TMP;
process.env.CLAUDE_CONFIG_DIR = CFG; process.env.DESK_LOG = path.join(TMP, 'l.log'); process.env.DESK_THREADS = path.join(TMP, 'threads.json'); process.env.DESK_NOTES = path.join(TMP, 'notes');
process.env.DESK_MOVE_MS = '200'; process.env.DESK_END_POLL_MS = '150'; process.env.AKKOME_CLAUDE_EXE = process.execPath;
delete process.env.AKKOME_MODEL; delete process.env.DESK_FAST; delete process.env.DESK_SLIM_FORCE; delete process.env.DESK_NOTE_NOPERSIST;
let pass = 0, fail = 0;
const ok = (c, m, x) => { c ? pass++ : fail++; console.log((c ? '  ✅ ' : '  ❌ ') + m + (c || x === undefined ? '' : ' ' + JSON.stringify(x).slice(0, 500))); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const FLAG = n => path.join(TMP, 'flag-' + n);

// ── 가짜 claude: 받은 --model 인자를 답에 실어 돌려줌 · 창 = 꼬리 [1m] 이면 100만 / Fable 꼬리 없음 = 20만(나스 실측 12/10 의 「기능 설정 못 받은 실행」 꼴) / 그 밖 100만
const FAKE = path.join(TMP, 'fake.js');
function fakeClaude() {
    const fs = require('fs'), path = require('path'), crypto = require('crypto'); const A = process.argv.slice(2);
    const NL = String.fromCharCode(10);
    const P = path.join(process.env.CLAUDE_CONFIG_DIR, 'projects', 'p'), T = process.env.V1408_TMP; const has = n => fs.existsSync(path.join(T, 'flag-' + n));
    const ri = A.indexOf('--resume'), old = ri >= 0 ? A[ri + 1] : null, sj = A.includes('--input-format');
    let sid = ri >= 0 ? old : crypto.randomUUID();
    const out = o => process.stdout.write(JSON.stringify(o) + NL); const f = x => path.join(P, x + '.jsonl');
    if (ri >= 0 && !fs.existsSync(f(old))) { out({ type: 'result', is_error: true, errors: ['No conversation found with session ID: ' + old], session_id: old }); process.exit(1); }
    const between = (t, a, b) => { const i = t.indexOf(a); if (i < 0) return null; const j = t.indexOf(b, i + a.length); return t.slice(i + a.length, j); };
    const model = A[A.indexOf('--model') + 1];
    const turn = async t => {
        if (t === '/clear') { sid = crypto.randomUUID(); out({ type: 'system', subtype: 'init', session_id: sid }); out({ type: 'result', is_error: false, result: '', session_id: sid }); return; }
        const id = Number(between(t, '새 지시 #', ' ')); const g = JSON.parse(between(t, '<지시>' + NL, NL + '</지시>'));
        out({ type: 'system', subtype: 'init', session_id: sid });
        fs.appendFileSync(f(sid), JSON.stringify(g.content) + NL);
        const one = /\[1m\]$/.test(model) && !has('still200');
        const cw = one ? 1000000 : (/fable/.test(model) || has('still200') ? 200000 : 1000000);
        const nc = g.content.includes('요약셋') ? 3 : 0;
        for (let i = 0; i < nc; i++) out({ type: 'system', subtype: 'compact_boundary', compact_metadata: { trigger: 'auto', pre_tokens: 180000 } });
        const mu = {}; mu[model] = { contextWindow: cw, inputTokens: 1 }; if (g.content.includes('두모델')) mu['claude-haiku-x'] = { contextWindow: 1000000 };
        out({ type: 'fake_respond', id, answer: JSON.stringify({ model, resume: ri >= 0 ? old : null, sid, warm: sj, key: process.env.ANTHROPIC_API_KEY ? 'key' : 'sub' }) });
        out({ type: 'result', is_error: false, result: '끝', session_id: sid, num_turns: 1, total_cost_usd: 0.1, modelUsage: mu, usage: { iterations: [{ input_tokens: 2, cache_read_input_tokens: 8000, cache_creation_input_tokens: 498 }] } });
    };
    process.stdin.setEncoding('utf8');
    if (sj) { let lb = '', q = Promise.resolve(); process.stdin.on('data', d => { lb += d; let i; while ((i = lb.indexOf(NL)) >= 0) { const l = lb.slice(0, i); lb = lb.slice(i + 1); const t = JSON.parse(l).message.content[0].text; q = q.then(() => turn(t)); } }); process.stdin.on('end', () => { q.then(() => process.exit(0)); }); return; }
    let b = ''; process.stdin.on('data', d => { b += d; });
    process.stdin.on('end', async () => { await turn(b); process.exit(0); });
}
process.env.V1408_TMP = TMP;
fs.writeFileSync(FAKE, '(' + fakeClaude.toString() + ')();');
const { PGlite } = require(path.join(process.env.PGLITE_DIR, 'node_modules', '@electric-sql', 'pglite'));
const pg = new PGlite();
const pool = { query: async (t, p) => { const r = await pg.query(t, (p || []).map(x => x && typeof x === 'object' && !Array.isArray(x) ? JSON.stringify(x) : x)); return { rows: r.rows, rowCount: r.affectedRows }; }, end: async () => { }, on() { } };
const spawns = [];
const realSpawn = cp.spawn;
cp.spawn = function (exe, args, opt) {
    if (exe !== process.execPath || !args.includes('-p') || !args.includes('--model')) return realSpawn(exe, args, opt);
    const ch = realSpawn(process.execPath, [FAKE, ...args], opt); spawns.push(args);
    if (ch.stdout) { let b = ''; ch.stdout.on('data', d => { b += d; let i; while ((i = b.indexOf('\n')) >= 0) { const l = b.slice(0, i); b = b.slice(i + 1); if (l.includes('"fake_respond"')) { const j = JSON.parse(l); pool.query(`UPDATE pending_orders SET status='완료', result=$2, processed_at=NOW() WHERE id=$1`, [j.id, JSON.stringify({ type: 'text', answer: j.answer })]).catch(() => { }); } } }); }
    return ch;
};
const ROOT = path.join(__dirname, '..');
const dbPath = require.resolve('./desk/_db.js');
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: { pool, ROOT, heartbeat: async () => { }, step: (k, t) => ({ k, t }), appendStep: async () => { }, audit: async () => { }, dbState: {} } };
const L = require('./desk/launcher.js'), fast = require('./desk/fast.js'), T = L._t1334, S = L._t1378;

const STAFF = 7, OWNER = 1, OWNER2 = 10, KEY = 'sk-ant-x';
const mk = async (content, uid, reply) => (await pool.query(`INSERT INTO pending_orders (content, status, created_by, created_by_id, reply_to) VALUES ($1, '대기', $2, $3, $4) RETURNING id`, [content, 'u' + uid, uid, reply || null])).rows[0].id;
const run = async (id, key) => {
    const o = (await pool.query(`SELECT id, status, created_by, created_by_id, false AS has_image, content, reply_to, NULL AS file_name FROM pending_orders WHERE id=$1`, [id])).rows[0];
    await T.handle(o, key || null);
    const a = (await pool.query(`SELECT status, result FROM pending_orders WHERE id=$1`, [id])).rows[0];
    let v = null; try { v = JSON.parse(a.result.answer); } catch (e) { /* 답 없음 */ }
    return Object.assign({ status: a.status }, v || {});
};
const set = c => { T.st.fast = fast.settings(c); };
const logTxt = () => { try { return fs.readFileSync(process.env.DESK_LOG, 'utf8'); } catch (e) { return ''; } };
const logOf = id => logTxt().split('\n').filter(l => l.includes(`#${id} 문맥 창`));
const flag = (n, on) => { if (on) fs.writeFileSync(FLAG(n), ''); else { try { fs.unlinkSync(FLAG(n)); } catch (e) { /* 없음 */ } } };
const reap = async () => { T.warmReap(true); await sleep(300); };

(async () => {
    console.log('① 순수 함수');
    const F = fast.FABLE;
    ok(fast.cliModel(F, true, false) === 'claude-fable-5-2[1m]' && fast.cliModel(F, true, true) === 'claude-fable-5-2', 'Fable = 대표 요금제면 꼬리 [1m] · 콘솔 키면 꼬리 없음(콘솔 키로는 절대 안 나감)');
    ok(fast.cliModel('foo-m', true, false) === 'foo-m' && fast.cliModel('claude-opus-4-1', true, false) === 'claude-opus-4-1' && fast.cliModel('opus1m]', true, false) === 'opus1m]' && fast.cliModel('x[1m]', true, false) === 'x[1m]' && fast.cliModel('opus[1m]x', true, false) === 'opus[1m]x', '끝이 m·1·] 인 이름 = 「이미 꼬리」로 안 봄(모르는 이름이라 그대로) · 글자 그대로 [1m] 로 끝날 때만 꼬리로 봄');
    ok(['opus', F, 'opus[1m]', 'sonnet'].every(m => !/\[1m\]/.test(String(fast.cliModel(m, true, true))) || m === 'opus[1m]'), '콘솔 키 = 어떤 모델이든 꼬리를 새로 붙이지 않음');
    ok(fast.cliModel('opus', true, false) === 'opus[1m]' && fast.cliModel('opus', true, true) === 'opus', 'Opus = 대표 요금제(키 없음)만 꼬리 · 콘솔 키는 그대로');
    ok(fast.cliModel('sonnet', true, false) === 'sonnet' && fast.cliModel('haiku', true, false) === 'haiku' && fast.cliModel('claude-opus-5-5', true, false) === 'claude-opus-5-5', '그 밖 모델 = 그대로');
    ok(fast.cliModel(F, false, false) === F && fast.cliModel('opus', false, false) === 'opus' && fast.cliModel(F, undefined, false) === F, '꺼짐(false·칸 없음) = 그대로');
    ok(fast.cliModel('opus[1m]', true, false) === 'opus[1m]' && fast.cliModel(F + '[1m]', true, false) === F + '[1m]' && fast.cliModel(undefined, true, false) === undefined && fast.cliModel(null, true, false) === null, '이미 꼬리 있음 = 두 번 안 붙임 · 글 아님 = 그대로');
    ok(fast.settings(null).ctx1m === true && fast.settings({}).ctx1m === true && fast.settings({ ctx1m: false }).ctx1m === false && fast.settings({ off: true }).ctx1m === false && fast.settings({ ctx1m: 'false' }).ctx1m === true, '설정 desk_fast.ctx1m = 기본 켬 · false 만 끔 · off 면 끔');
    ok(fast.usageWindow({ a: { contextWindow: 1000000 }, b: { contextWindow: 200000 } }) === 200000 && fast.usageWindow({ a: { contextWindow: 1000000 } }) === 1000000 && fast.usageWindow({ a: {} }) === null && fast.usageWindow(null) === null && fast.usageWindow('x') === null, '문맥 창 = modelUsage 중 가장 작은 값 · 없으면 null');
    ok(fast.ctxNote({ ctx_window: 200000, compacts: 3 }, true) === '문맥 창 200000 · 요약 3번' && fast.ctxNote({ ctx_window: 200000, compacts: 0 }, true) === '문맥 창 200000 · 요약 0번', '로그 = 못 박았는데 100만 미만 · 요약이 돎');
    ok(fast.ctxNote({ ctx_window: 1000000, compacts: 0 }, true) === null && fast.ctxNote({ ctx_window: 200000, compacts: 0 }, false) === null && fast.ctxNote({ ctx_window: null, compacts: 0 }, true) === null && fast.ctxNote(null, true) === null, '정상(100만·요약 0)·못 박지 않은 실행의 20만·창 모름 = 로그 없음');
    ok(fast.ctxNote({ ctx_window: 1000000, compacts: 1 }, false) === '문맥 창 1000000 · 요약 1번' && fast.ctxNote({ compacts: 2 }, false) === '문맥 창 모름 · 요약 2번', '요약이 돌면 어느 실행이든 로그');
    const got = []; const w = fast.streamWatcher({ onResult: r => got.push(r) });
    const ln = o => w.line(JSON.stringify(o));
    ln({ type: 'system', subtype: 'init', session_id: 's' }); ln({ type: 'system', subtype: 'compact_boundary' }); ln({ type: 'system', subtype: 'compact_boundary' });
    ln({ type: 'result', is_error: false, result: 'a', modelUsage: { x: { contextWindow: 200000 } } });
    ln({ type: 'result', is_error: false, result: 'b', modelUsage: { x: { contextWindow: 1000000 } } });
    ok(got.length === 2 && got[0].compacts === 2 && got[0].ctx_window === 200000 && got[1].compacts === 0 && got[1].ctx_window === 1000000, '흐름 해석 = compact_boundary 세기 · 결과마다 0 으로(켜 둔 창구 다음 지시에 안 넘어감)', got);

    await pg.exec(`CREATE TABLE pending_orders (id SERIAL PRIMARY KEY, content TEXT, status TEXT, created_by TEXT, created_by_id INT, reply_to INT, result JSONB, run_id INT, image_data TEXT, image_mime TEXT, file_name TEXT, image_more JSONB, payload JSONB, is_deleted BOOLEAN DEFAULT false, created_at TIMESTAMP DEFAULT NOW(), processed_at TIMESTAMP, mine_hidden BOOLEAN DEFAULT false, thread_name TEXT, thread_name_set BOOLEAN);
        CREATE TABLE agents (id INT, role TEXT, is_deleted BOOLEAN); CREATE TABLE agent_runs (id SERIAL, agent_id INT, steps JSONB, is_test BOOLEAN);
        CREATE TABLE users (id INT, username TEXT, role TEXT, position TEXT, deleted_at TIMESTAMP); CREATE TABLE agent_office_config (key TEXT PRIMARY KEY, value JSONB, updated_at TIMESTAMP);
        CREATE TABLE audit_logs (action TEXT, target_type TEXT, target_id TEXT, changes JSONB, source TEXT, actor_name TEXT);
        INSERT INTO users VALUES (1,'admin','admin','대표',NULL),(7,'s','staff','사원',NULL),(10,'order','admin','발주',NULL);
        INSERT INTO agent_office_config VALUES ('desk_subscription_users', '{"ids":[1,10]}', NOW()), ('desk_model', '{"1":"fable"}', NOW());`);

    console.log('② 켬(기본) — 대표 요금제 Fable');
    set({ thread_users: 'all' });
    const a1 = await mk('문맥 시험 하나', OWNER), A1 = await run(a1, null);
    ok(A1.status === '완료' && A1.model === 'claude-fable-5-2[1m]' && A1.key === 'sub', '새 세션(켜 둔 창구) = --model claude-fable-5-2[1m]', A1);
    const ent = S.threadLoad()[a1 + ':sub:' + OWNER];
    ok(!ent || !/\[1m\]/.test(JSON.stringify(ent)), '탭 기록의 모델 이름엔 꼬리 없음(비교·기록용 이름 그대로)', ent);
    ok(logOf(a1).length === 0, '100만·요약 0 = 로그 줄 없음', logOf(a1));
    const a2 = await mk('문맥 시험 둘(이어서)', OWNER, a1), A2 = await run(a2, null);
    ok(A2.model === 'claude-fable-5-2[1m]' && A2.resume === A1.sid && A2.warm === false, '이어서(--resume · 새로 켜는 길) = 같은 꼬리 · 같은 세션', A2);
    const a3 = await mk('요약셋 도는 지시', OWNER), A3 = await run(a3, null);
    ok(A3.model === 'claude-fable-5-2[1m]' && logOf(a3).length === 1 && /문맥 창 1000000 · 요약 3번/.test(logOf(a3)[0]), '요약이 돌면 로그 한 줄(「문맥 창 1000000 · 요약 3번」)', logOf(a3));
    flag('still200', true); await reap();
    const a4 = await mk('꼬리를 줘도 20만', OWNER), A4 = await run(a4, null);
    ok(A4.model === 'claude-fable-5-2[1m]' && logOf(a4).length === 1 && /문맥 창 200000 · 요약 0번/.test(logOf(a4)[0]), '꼬리를 줬는데도 창 20만 = 로그 한 줄', logOf(a4));
    flag('still200', false); await reap();

    console.log('③ 대표 요금제 Opus · 콘솔 키');
    const b1 = await mk('발주 계정 지시', OWNER2), B1 = await run(b1, null);
    ok(B1.model === 'opus[1m]' && B1.key === 'sub' && logOf(b1).length === 0, '대표 요금제 Opus(모델 안 고름) = opus[1m]', B1);
    const s1 = await mk('직원 지시 만들어줘', STAFF), S1 = await run(s1, KEY);
    ok(S1.status === '완료' && S1.key === 'key' && !/\[1m\]/.test(S1.model), '콘솔 키(직원) = 꼬리 없음(종전 인자 그대로)', S1);
    const s2 = await mk('직원 이어서', STAFF, s1), S2 = await run(s2, KEY);
    ok(S2.resume === S1.sid && !/\[1m\]/.test(S2.model), '콘솔 키 이어서 = 꼬리 없음', S2);

    console.log('④ 끔(desk_fast {"ctx1m":false}) = 종전 인자');
    await reap(); set({ thread_users: 'all', ctx1m: false });
    const c1 = await mk('끈 채 Fable', OWNER), C1 = await run(c1, null);
    ok(C1.model === 'claude-fable-5-2' && logOf(c1).length === 0, '끔 = --model claude-fable-5-2(꼬리 없음) · 창 20만이어도 요약이 없으면 로그 없음', { C1, l: logOf(c1) });
    const c2 = await mk('끈 채 요약셋', OWNER), C2 = await run(c2, null);
    ok(C2.model === 'claude-fable-5-2' && logOf(c2).length === 1 && /문맥 창 200000 · 요약 3번/.test(logOf(c2)[0]), '끔이어도 요약이 돌면 로그(「문맥 창 200000 · 요약 3번」 = 12/10 사고 꼴)', logOf(c2));
    const c3 = await mk('끈 채 발주 계정', OWNER2), C3 = await run(c3, null);
    ok(C3.model === 'opus', '끔 = Opus 도 꼬리 없음', C3);
    await reap(); set({ thread_users: 'all' });
    const c4 = await mk('다시 켬', OWNER), C4 = await run(c4, null);
    ok(C4.model === 'claude-fable-5-2[1m]', '다시 켜면 새 창구로 꼬리 붙음(켜 둔 창구 열쇠가 따로)', C4);

    console.log('⑤ 인자 전수 · 코드');
    const ms = spawns.map(a => a[a.indexOf('--model') + 1]);
    ok(spawns.length >= 9 && ms.every(m => ['claude-fable-5-2[1m]', 'claude-fable-5-2', 'opus[1m]', 'opus', 'sonnet'].includes(m)), '켠 claude 전부의 --model 인자가 아는 꼴', ms);
    ok(spawns.every(a => a.filter(x => x === '--model').length === 1), '--model 인자는 실행마다 하나');
    const src = fs.readFileSync(path.join(__dirname, 'desk', 'launcher.js'), 'utf8').replace(/\r\n/g, '\n');
    ok((src.match(/fast\.cliModel\(/g) || []).length === 4 && /const warmKey = \(key, model, effort, ctx1m\)/.test(src), '실행기 = cliModel 4곳(새로 켜기 · 켜 둔 창구 켜기·열쇠·로그 판정)');
    ok(/rt\.model === fast\.FABLE && fast\.modelFail/.test(src) && /if \(rt\.model === fast\.FABLE\) rt\.model = ropt\.model = 'opus'/.test(src), 'Fable 못 쓸 때 Opus 로 · 콘솔 키로는 Fable 안 씀 = 비교가 꼬리 없는 이름 그대로');
    await reap();
    console.log(`\n#1408 검증 ${pass}/${pass + fail}`);
    process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
