// #1334-A 검증 — 창구 탭 대화 유지(--resume) · 본문 글 흘려 보기 · 총 시간 제한 없음 + 움직임 표시 · 계정 목록 스위치
//   launcher.handle() 를 실제로 돌린다: DB = 메모리 pglite(PGLITE_DIR) · claude = 이 파일이 만드는 가짜 자식(세션 파일을 임시 폴더에 씀) → 실DB·실AI·외부 0
//   실행: PGLITE_DIR=<pglite 폴더> node scripts/verify-1334-desk-thread.js   (실제 claude 로 본 것은 보고 참조)
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), cp = require('child_process');
if (!process.env.PGLITE_DIR) { console.log('PGLITE_DIR 필요(@electric-sql/pglite 가 깔린 폴더)'); process.exit(2); }
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'v1334-'));
const CFG = path.join(TMP, 'claude'); fs.mkdirSync(path.join(CFG, 'projects', 'p'), { recursive: true });
process.env.USERPROFILE = process.env.HOME = TMP;   // ~/.akkome(로그·pid 파일)도 임시 폴더로
process.env.CLAUDE_CONFIG_DIR = CFG; process.env.DESK_LOG = path.join(TMP, 'l.log'); process.env.DESK_THREADS = path.join(TMP, 'threads.json');
process.env.DESK_MOVE_MS = '200'; process.env.DESK_END_POLL_MS = '150'; process.env.AKKOME_CLAUDE_EXE = process.execPath;
delete process.env.AKKOME_MODEL; delete process.env.DESK_FAST;
let pass = 0, fail = 0;
const ok = (c, m) => { c ? pass++ : fail++; console.log((c ? '  ✅ ' : '  ❌ ') + m); };
const sleep = ms => new Promise(r => setTimeout(r, ms));

// ── 가짜 claude: 세션 파일에 받은 지시 글을 쌓고, 기억하는 글 전부를 답으로 낸다
const FAKE = path.join(TMP, 'fake.js');
fs.writeFileSync(FAKE, `
const fs=require('fs'),path=require('path'),crypto=require('crypto');const A=process.argv.slice(2);
const P=path.join(process.env.CLAUDE_CONFIG_DIR,'projects','p');const ri=A.indexOf('--resume');let sid=ri>=0?A[ri+1]:crypto.randomUUID();
const out=o=>process.stdout.write(JSON.stringify(o)+'\\n');const sl=ms=>new Promise(r=>setTimeout(r,ms));
const f=()=>path.join(P,sid+'.jsonl');
if(ri>=0){let body=null;try{body=fs.readFileSync(f(),'utf8')}catch(e){}if(body==null||/^BROKEN/.test(body)){out({type:'result',is_error:true,errors:['No conversation found with session ID: '+sid],session_id:sid,num_turns:0});process.exit(1)}}
async function turn(t){
 if(t==='/clear'){sid=crypto.randomUUID();out({type:'system',subtype:'init',session_id:sid});out({type:'result',is_error:false,result:'',session_id:sid});return}
 out({type:'system',subtype:'init',session_id:sid});
 if(/페이블거절/.test(t)&&A.includes('claude-fable-5-2')){out({type:'result',is_error:true,api_error_status:404,result:'There is an issue with the selected model',session_id:sid,num_turns:1});return}
 const id=Number(/새 지시 #(\\d+)/.exec(t)[1]);const g=JSON.parse(/<지시>\\n([\\s\\S]*?)\\n<\\/지시>/.exec(t)[1]);
 const mem=fs.existsSync(f())?fs.readFileSync(f(),'utf8').split('\\n').filter(Boolean).map(x=>JSON.parse(x)):[];
 const ev=e=>out({type:'stream_event',event:e});
 if(/글흘림/.test(g.content)){ev({type:'message_start'});ev({type:'content_block_start',index:0,content_block:{type:'text'}});for(const w of ['재고를 확인하고 ','있어요. 잠시만 ','기다려 주세요.']){ev({type:'content_block_delta',index:0,delta:{type:'text_delta',text:w}});await sl(700)}ev({type:'content_block_stop',index:0});await sl(700)}
 if(/단계/.test(g.content)){out({type:'assistant',message:{content:[{type:'tool_use',name:'Bash',input:{command:'node q.js "SELECT 1"'}}]}});await sl(900);out({type:'user'});await sl(700)}
 if(/조용/.test(g.content))await sl(2500);
 if(/멈춤/.test(g.content))await sl(60000);
 if(/죽어/.test(g.content))process.exit(3);
 fs.appendFileSync(f(),JSON.stringify(g.content)+'\\n');
 out({type:'fake_respond',id,answer:JSON.stringify({mem:mem.concat([g.content]),follow:g.follow_of&&g.follow_of.answer,recent:(g.recent_talk||[]).length,note:/이 대화에서 앞서 처리한/.test(t),reread:/이 바뀌었습니다/.test(t),lt:/본문에 쓰는 글도/.test(t),nt:/새 탭의 첫 지시라/.test(t),model:A[A.indexOf('--model')+1],key:process.env.ANTHROPIC_API_KEY?'key':'sub',resume:ri>=0?sid:null,warm:A.includes('--input-format')})});
 out({type:'result',is_error:false,result:'끝',session_id:sid,num_turns:1});
}
let b='',q=Promise.resolve();process.stdin.setEncoding('utf8');const sj=A.includes('--input-format');
process.stdin.on('data',d=>{b+=d;if(!sj)return;let i;while((i=b.indexOf('\\n'))>=0){const l=b.slice(0,i);b=b.slice(i+1);const t=JSON.parse(l).message.content[0].text;q=q.then(()=>turn(t))}});
process.stdin.on('end',()=>{q=q.then(()=>sj?0:turn(b)).then(()=>process.exit(0))});
`);
const { PGlite } = require(path.join(process.env.PGLITE_DIR, 'node_modules', '@electric-sql', 'pglite'));
const pg = new PGlite();
const pool = { query: async (t, p) => { const r = await pg.query(t, (p || []).map(x => x && typeof x === 'object' && !Array.isArray(x) ? JSON.stringify(x) : x)); return { rows: r.rows, rowCount: r.affectedRows }; }, end: async () => { }, on() { } };
const spawns = [];
const realSpawn = cp.spawn;
cp.spawn = function (exe, args, opt) {
    if (exe !== process.execPath || !args.includes('--dangerously-skip-permissions')) return realSpawn(exe, args, opt);
    const ch = realSpawn(process.execPath, [FAKE, ...args], opt); spawns.push(args);
    if (ch.stdout) { let b = ''; ch.stdout.on('data', d => { b += d; let i; while ((i = b.indexOf('\n')) >= 0) { const l = b.slice(0, i); b = b.slice(i + 1); if (l.includes('"fake_respond"')) { const j = JSON.parse(l); pool.query(`UPDATE pending_orders SET status='완료', result=$2, processed_at=NOW() WHERE id=$1 AND status='처리중'`, [j.id, JSON.stringify({ type: 'desk_answer', answer: j.answer })]); } } }); }
    return ch;
};
const ROOT = path.join(__dirname, '..');
const dbPath = require.resolve('./desk/_db.js');
const steps = [];
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: { pool, ROOT, heartbeat: async () => { }, step: (k, t) => ({ k, t }), appendStep: async (r, k, t) => { steps.push([r, k, t]); }, audit: async () => { }, dbState: {} } };
const L = require('./desk/launcher.js'), fast = require('./desk/fast.js'), T = L._t1334;
fs.writeFileSync(path.join(TMP, 'none'), '');

const OWNER = 1, STAFF = 7, STAFF2 = 8;
const mk = async (content, uid, reply, extra) => (await pool.query(`INSERT INTO pending_orders (content, status, created_by, created_by_id, reply_to) VALUES ($1, $5, $2, $3, $4) RETURNING id`, [content, 'u' + uid, uid, reply || null, (extra && extra.status) || '대기'])).rows[0].id;
const run = async (id, key) => {
    const o = (await pool.query(`SELECT id, status, created_by, created_by_id, false AS has_image, content, reply_to, NULL AS file_name FROM pending_orders WHERE id=$1`, [id])).rows[0];
    await T.handle(o, key || null);
    const a = (await pool.query(`SELECT status, result FROM pending_orders WHERE id=$1`, [id])).rows[0];
    let v = null; try { v = JSON.parse(a.result.answer); } catch (e) { /* 답 없음 */ }
    return Object.assign({ status: a.status }, v || {});
};
const set = c => { T.st.fast = fast.settings(c); };

(async () => {
    await pg.exec(`CREATE TABLE pending_orders (id SERIAL PRIMARY KEY, content TEXT, status TEXT, created_by TEXT, created_by_id INT, reply_to INT, result JSONB, run_id INT, image_data TEXT, image_mime TEXT, file_name TEXT, image_more JSONB, payload JSONB, is_deleted BOOLEAN DEFAULT false, created_at TIMESTAMP DEFAULT NOW(), processed_at TIMESTAMP);
        CREATE TABLE agents (id INT, role TEXT, is_deleted BOOLEAN); CREATE TABLE agent_runs (id SERIAL, agent_id INT, steps JSONB, is_test BOOLEAN);
        CREATE TABLE users (id INT, username TEXT, role TEXT, position TEXT, deleted_at TIMESTAMP); CREATE TABLE agent_office_config (key TEXT PRIMARY KEY, value JSONB, updated_at TIMESTAMP);
        CREATE TABLE audit_logs (action TEXT, target_type TEXT, target_id TEXT, changes JSONB, source TEXT, actor_name TEXT);
        INSERT INTO users VALUES (1,'admin','admin','대표',NULL),(7,'s','staff','사원',NULL),(8,'t','staff','사원',NULL);`);

    console.log('① 스위치');
    let f = fast.settings(null);
    ok(f.thread && f.livetext && f.no_timeout && f.owner_opus && f.quiet_min === 20 && f.thread_users.length === 0, '기본: 시간 제한 없음 켜짐 · 계정 목록 비어 있음 · 움직임 표시 20분');
    ok(!fast.threadOn(f, 1) && fast.threadOn(fast.settings({ thread_users: [1] }), 1) && !fast.threadOn(fast.settings({ thread_users: [1] }), 7) && fast.threadOn(fast.settings({ thread_users: 'all' }), 7), '목록에 든 계정만 · "all" = 전 계정 · 없음 = 꺼짐');
    ok(!fast.threadOn(fast.settings({ thread_users: 'ALL ' }), 1) && !fast.threadOn(fast.settings({ thread_users: ['x', 0] }), 0), '이상한 값 = 꺼짐');
    f = fast.settings({ off: true, thread_users: 'all' }); ok(!f.thread && !f.no_timeout && !f.livetext && !fast.threadOn(f, 1), 'off = 전부 종전');
    f = fast.settings({ thread: false, no_timeout: false }); ok(!f.thread && !f.no_timeout && f.livetext && f.warm, '낱개 끄기');
    const R = o => fast.route(Object.assign({ status: '대기', content: '오늘 재고 알려줘', has_image: false }, o), null);
    ok(R({}).model === 'sonnet' && R({ owner: true }).model === 'opus', '대표 표시가 있으면 조회도 Opus · 없으면 종전 Sonnet');
    ok(R({ owner: true, content: '중간발주' }).lane === 'direct_qty' && R({ owner: true, has_image: true, content: '대성 정산 올려줘' }).model === 'sonnet', '대표라도 중간발주 바로 처리·정산 이미지 판독은 종전');

    console.log('② 탭 대화 유지');
    set({ thread_users: [OWNER], memo_reuse: false });
    const a1 = await mk('첫 글 파란귤471 만들어줘', OWNER); const A1 = await run(a1);
    ok(A1.status === '완료' && A1.warm && !A1.resume && A1.mem.length === 1 && A1.model === 'opus', '첫 지시 = 종전처럼 켜 둔 창구 · 깨끗한 대화');
    const a2 = await mk('둘째', OWNER, a1), A2 = await run(a2); const a3 = await mk('셋째', OWNER, a2), A3 = await run(a3);
    ok(A2.resume && A2.mem[0].includes('파란귤471') && A3.mem.length === 3 && A3.mem[0].includes('파란귤471') && A3.resume === A2.resume, '같은 탭 세 번째가 첫 지시를 기억(세션 하나)');
    ok(A3.note && A3.follow === null && A3.recent === 0, '이어 묻기 = 안내 한 줄 · 직전 답 다시 안 붙임');
    ok(!A3.reread, '기준 문서가 안 바뀌었으면 「다시 읽기」 없음');
    const b1 = await mk('다른 탭 글 만들어줘', OWNER), B1 = await run(b1);
    ok(B1.mem.length === 1 && B1.recent === 0 && B1.warm && !B1.resume, '다른 탭 = 앞 탭을 모름(최근 1시간 대화도 안 붙음)');
    const b2 = await mk('다른 탭 둘째', OWNER, b1), B2 = await run(b2); ok(B2.mem.length === 2 && B2.mem[0].startsWith('다른 탭') && B2.resume !== A3.resume, '두 탭 세션이 서로 다름');
    const a4 = await mk('넷째(둘째에 이어)', OWNER, a2), A4 = await run(a4);
    ok(A4.mem.length === 4 && A4.follow && A4.follow.includes('둘째'), '중간 차례에 이어 쓰면 같은 탭 세션 + 그 차례의 답을 붙임');

    ok(A1.nt && B1.nt && !A2.nt && !A3.nt, '새 탭의 첫 지시에만 「앞 내용이 없으면 그 탭으로 안내」 한 줄');

    console.log('③ 안 이어야 할 때');
    const s1 = await mk('직원 글 만들어줘', STAFF), S1 = await run(s1, 'sk-ant-x'); const s2 = await mk('직원 둘째', STAFF, s1), S2 = await run(s2, 'sk-ant-x');
    ok(S1.key === 'key' && !S2.resume && S2.mem.length === 1 && S2.follow && S2.recent > 0 && !S2.lt && !S2.note && !S1.nt && !S2.nt, '목록에 없는 직원 = 종전 그대로(직전 1건 · 최근 대화 · 본문 글 안내 없음)');
    const sQ = await mk('오늘 재고 알려줘', STAFF), SQ = await run(sQ, 'sk-ant-x'); ok(SQ.model === 'sonnet', '직원 조회 = 종전 Sonnet');
    const oQ = await mk('오늘 재고 알려줘', OWNER), OQ = await run(oQ); ok(OQ.model === 'opus', '대표 조회 = Opus');
    set({ thread_users: 'all' });
    const t1 = await mk('직원 탭 만들어줘', STAFF), _1 = await run(t1, 'sk-ant-x'); const t2 = await mk('직원 탭 둘째', STAFF, t1), T2 = await run(t2, 'sk-ant-x');
    ok(T2.resume && T2.mem.length === 2 && T2.key === 'key' && T2.model === 'opus', '"all" = 직원도 이어짐 · 콘솔 키 그대로');
    const t3 = await mk('대표가 직원 탭에', OWNER, t2), T3 = await run(t3); ok(!T3.resume && T3.mem.length === 1 && T3.key === 'sub' && T3.follow, '대표가 직원 탭에 이어 쓰면 앞 세션 안 이음(직전 1건)');
    const t4 = await mk('다른 직원이', STAFF2, t2), T4 = await run(t4, 'sk-ant-x'); ok(!T4.resume && T4.mem.length === 1, '사람이 다르면 안 이음');
    const a5 = await mk('대표 콘솔로', OWNER, a4), A5 = await run(a5, 'sk-ant-x'); ok(!A5.resume && A5.key === 'key', '요금 종류가 다르면(대표 로그인 만료) 안 이음');
    const q1 = await mk('오늘 재고 알려줘', STAFF), Q1 = await run(q1, 'sk-ant-x'); const q2 = await mk('더 자세히', STAFF, q1), Q2 = await run(q2, 'sk-ant-x'); ok(Q1.model === 'sonnet' && Q2.model === 'opus' && Q2.resume && Q2.mem.length === 2, '조회(Sonnet)로 시작한 탭 = 이어 묻기부터 Opus · 기억은 이어짐');
    const sid = A3.resume; fs.unlinkSync(path.join(CFG, 'projects', 'p', sid + '.jsonl'));
    const a6 = await mk('세션 파일 사라진 뒤', OWNER, a4), A6 = await run(a6); ok(A6.status === '완료' && !A6.resume && A6.mem.length === 1 && A6.follow && A6.follow.includes('넷째') && !A6.nt, '세션 파일이 없으면 종전 방식(직전 1건)으로 바로');
    const a7 = await mk('그 다음', OWNER, a6), A7 = await run(a7); ok(A7.resume && A7.mem.length === 2, '그 뒤로는 새 세션이 이어짐');
    fs.writeFileSync(path.join(CFG, 'projects', 'p', A7.resume + '.jsonl'), 'BROKEN'); const n0 = spawns.length;
    const a8 = await mk('claude 가 세션 없다고 함', OWNER, a7), A8 = await run(a8); ok(A8.status === '완료' && !A8.resume && A8.follow && spawns.length - n0 <= 2, '「No conversation found」 = 그 자리에서 종전 방식으로 한 번 더(실패로 안 셈)');
    const a9 = await mk('이어서', OWNER, a8); T.st.tries.set(a9, 1); const A9 = await run(a9); ok(!A9.resume && A9.status === '완료', '두 번째 시도 = 종전 방식');
    fs.writeFileSync(process.env.DESK_THREADS, '{깨짐'); const c1 = await mk('기록 깨짐', OWNER, a9), C1 = await run(c1); ok(C1.status === '완료' && !C1.resume, '탭 기록 파일이 깨져도 종전 방식으로 처리');
    const D = JSON.stringify(T.threadLoad()); ok(!/귤|글|직원/.test(D) && Object.values(JSON.parse(D)).every(e => Object.keys(e).sort().join() === 'at,cost,last,n,sid'), '탭 기록 파일 = 번호·세션 id 만(글 없음)');
    const note = at => T.threadNote({ last: 5, at }); ok(/이 바뀌었습니다/.test(note('2020-01-01T00:00:00Z')) && !/이 바뀌었습니다/.test(note(new Date(Date.now() + 1e9).toISOString())), '기준 문서가 그 세션 뒤에 바뀐 때만 「다시 읽기」');
    const ap1 = await mk('승인 요청할 일 해줘', OWNER), AP1 = await run(ap1); await pool.query(`UPDATE pending_orders SET status='승인됨', result='{"type":"approval_request","action":"send","summary":"x"}' WHERE id=$1`, [ap1]); const AP2 = await run(ap1); ok(AP2.resume && AP2.mem.length === 2, '승인된 실행 = 승인 요청하던 세션을 이어서');

    console.log('④ 끄기');
    set({ thread_users: 'all', thread: false }); const k1 = await mk('끔 만들어줘', OWNER), K1 = await run(k1), k2 = await mk('끔 둘째', OWNER, k1), K2 = await run(k2); ok(!K2.resume && K2.mem.length === 1 && K2.follow && K2.recent > 0 && K2.lt, 'thread:false = 종전(직전 1건·최근 대화) · 본문 글은 그대로 켜짐');
    set({ thread_users: 'all', livetext: false }); const k3 = await mk('본문 끔 만들어줘', OWNER), K3 = await run(k3); ok(!K3.lt, 'livetext:false = 본문 글 안내 없음');
    const HEADSRC = cp.execFileSync('git', ['show', (process.env.BASE_LC || '3898517') + ':scripts/desk/launcher.js'], { cwd: ROOT, encoding: 'utf8' });
    const pick = s => { s = s.replace(/\r\n/g, '\n'); return s.slice(s.indexOf('function promptPrefetched'), s.indexOf('\n}\n', s.indexOf('function promptPrefetched'))); };
    ok(/function promptPrefetched/.test(HEADSRC), '기준(HEAD) launcher 읽음');
    const oldP = new Function('ROOT', 'path', HEADSRC.replace(/\r\n/g, '\n').match(/function HINTS\(id\) \{[\s\S]*?\n\}\n/)[0] + pick(HEADSRC) + '\n}\nreturn promptPrefetched;')(ROOT, path);
    const g = { ok: true, id: 9, content: 'x', recent_talk: [1], follow_of: { answer: 'y' } }; ok(oldP({ id: 9 }, g, null) === T.promptPrefetched({ id: 9 }, g, null) && oldP({ id: 9 }, g, null) === T.promptPrefetched({ id: 9 }, g, null, { livetext: false }), '끈 계정의 지시문 = 고치기 전과 글자까지 같음');

    console.log('⑤ 글 흘려 보기');
    set({ thread_users: [OWNER] });
    const lw = await mk('글흘림 만들어줘', OWNER); const seen = []; const pr = run(lw); for (let i = 0; i < 40; i++) { await sleep(100); const r = (await pool.query(`SELECT result FROM pending_orders WHERE id=$1`, [lw])).rows[0].result; if (r && r.type === 'live' && r.text) { if (seen[seen.length - 1] !== r.text) seen.push(r.text); } else if (r && r.type !== 'live') break; }
    const LW = await pr; ok(seen.length >= 2 && seen[0].length < seen[seen.length - 1].length && seen[seen.length - 1].startsWith('재고를 확인하고') && LW.status === '완료' && LW.lt, '본문 글이 점점 길어지며 보임(' + seen.length + '번) · 끝나면 최종 답으로 덮임');
    const st1 = await mk('글흘림 만들어줘', STAFF); let staffLive = 0; const pr2 = run(st1, 'sk-ant-x'); for (let i = 0; i < 30; i++) { await sleep(100); const r = (await pool.query(`SELECT result FROM pending_orders WHERE id=$1`, [st1])).rows[0].result; if (r && r.type === 'live' && r.text) staffLive++; } await pr2; ok(staffLive === 0, '목록에 없는 직원 = 본문 글 안 보임');
    { const got = []; const w = fast.streamWatcher({ text: true, onLive: t => got.push(t) }); const ev = (e, x) => w.line(JSON.stringify(Object.assign({ type: 'stream_event', event: e }, x)));
      ev({ type: 'content_block_start', index: 0, content_block: { type: 'text' } }, { parent_tool_use_id: 'x' }); ev({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: '하위 작업 글은 안 보임 열 글자' } }, { parent_tool_use_id: 'x' }); ok(!got.length, '하위 작업의 글은 안 보임');
      ev({ type: 'content_block_start', index: 1, content_block: { type: 'tool_use', name: 'Write' } }); ev({ type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: JSON.stringify({ file_path: 'r.json', content: '{"kind":"answer","answer":"최종 답 미리 보기입니다"}' }) } }); ev({ type: 'content_block_stop', index: 1 });
      ev({ type: 'content_block_start', index: 2, content_block: { type: 'text' } }); ev({ type: 'content_block_delta', index: 2, delta: { type: 'text_delta', text: '이제 결과를 올리겠습니다요' } }); await sleep(1400);
      ok(got.length === 1 && got[0] === '최종 답 미리 보기입니다', '답 미리 보기가 뜬 뒤엔 본문 글이 덮지 않음'); }

    console.log('⑥ 시간 제한 없음 · 움직임 표시 · 사람이 멈춤');
    const mv = await mk('단계 만들어줘', STAFF); const acts = []; const pm = run(mv, 'sk-ant-x'); for (let i = 0; i < 25; i++) { await sleep(100); const r = (await pool.query(`SELECT result FROM pending_orders WHERE id=$1`, [mv])).rows[0].result; if (r && r.act) acts.push(r.act); } await pm;
    ok(acts.some(a => /자료 조회 중/.test(a.step)) && new Set(acts.map(a => a.at)).size >= 2 && acts[0].quiet === 20, '지금 단계·마지막 움직임 시각이 계속 갱신(전 계정)');
    const real = global.setTimeout; let t25 = 0; global.setTimeout = (fn, ms, ...x) => { if (ms === 25 * 60000) t25++; return real(fn, ms, ...x); };
    set({ thread_users: [] }); await run(await mk('만들어줘 1', STAFF), 'sk-ant-x'); const none = t25; set({ no_timeout: false }); await run(await mk('만들어줘 2', STAFF), 'sk-ant-x'); const one = t25; set({ no_timeout: false, warm: false }); await run(await mk('만들어줘 3', STAFF), 'sk-ant-x'); const two = t25; set({ warm: false }); await run(await mk('만들어줘 4', STAFF), 'sk-ant-x'); 
    const n4 = t25; for (const ty of ['fo_memo', 'fo_chat', 'order_memo']) { const m = await mk('[검증] 카드 없는 지시', STAFF); await pool.query(`UPDATE pending_orders SET payload=$2 WHERE id=$1`, [m, JSON.stringify({ type: ty, items: [], orders: [], text: 'x' })]); set({ warm: ty !== 'fo_chat', thread_users: 'all', inline: false }); await run(m, 'sk-ant-x'); } const memo25 = t25 - n4;
    const n5 = t25; { const pf = await mk('미리 받기 끔 만들어줘', STAFF); set({ prefetch: false, thread_users: 'all' }); await run(pf, 'sk-ant-x'); } const pf25 = t25 - n5;
    global.setTimeout = real; T.st.tries.clear();
    ok(memo25 === 3, '화면에 카드가 없는 지시(메모 읽기·대화·발주 메모) = 25분 제한 그대로(3/3)'); ok(pf25 === 1, '미리 받기를 끈 길 = 25분 제한 그대로');
    ok(none === 0 && one === 1 && two === 2 && n4 === 2, '25분 시계 = 안 걸림(켜 둔 창구·새 창구 둘 다) · no_timeout:false 면 종전처럼 걸림');
    { const im = fs.readFileSync(path.join(__dirname, 'desk', 'launcher.js'), 'utf8'); ok(/!got\.final_order_memo && !fast\.settleImage\(order\)\)/.test(im), '정산 이미지 판독은 탭 세션에서 뺌(코드)'); }
    set({ thread_users: [] });
    const qu = await mk('조용 만들어줘', STAFF), QU = await run(qu, 'sk-ant-x'); ok(QU.status === '완료', '아무 출력 없이 있어도 저절로 끊지 않음');
    const hang = await mk('멈춤 만들어줘', STAFF); const t0 = Date.now(), ph = run(hang, 'sk-ant-x'); await sleep(700); await pool.query(`UPDATE pending_orders SET status='질문종결', result='{"type":"closed_by_user"}' WHERE id=$1 AND status='처리중'`, [hang]); const H = await ph;
    ok(H.status === '질문종결' && Date.now() - t0 < 8000, '처리 중 [채팅 종료] = 멈춘 창구를 바로 끔(' + Math.round((Date.now() - t0) / 100) / 10 + '초)');
    const die = await mk('죽어 만들어줘', STAFF), DI = await run(die, 'sk-ant-x'); ok(DI.status === '대기', '프로세스가 실제로 죽으면 종전처럼 바로 정리(다시 대기 · 움직임 글 지움)');
    ok((await pool.query(`SELECT result FROM pending_orders WHERE id=$1`, [die])).rows[0].result === null, '되돌릴 때 쓰던 글·움직임을 비움');
    const ap = await mk('단계 승인', STAFF, null, { status: '승인됨' }); await pool.query(`UPDATE pending_orders SET result='{"type":"approval_request","action":"send","summary":"보낼 것"}' WHERE id=$1`, [ap]); let keepReq = true; const pa = run(ap, 'sk-ant-x'); for (let i = 0; i < 10; i++) { await sleep(100); const r = (await pool.query(`SELECT status, result FROM pending_orders WHERE id=$1`, [ap])).rows[0]; if (r.status === '처리중' && (r.result.type !== 'approval_request' || r.result.summary !== '보낼 것')) keepReq = false; } await pa; ok(keepReq, '승인된 실행 중에도 승인 요청 내용이 안 지워짐');

    console.log('⑥-2 모델 고르기');
    await pool.query(`INSERT INTO agent_office_config VALUES ('desk_subscription_users', '{"ids":[1,10]}', NOW()), ('desk_model', '{"10":"fable","7":"fable","1":"opus"}', NOW())`);
    set({ thread_users: [10] });
    const P = (u, c, k, r) => mk(c, u, r).then(id => run(id, k).then(v => Object.assign(v, { id })));
    { const j = L._t1334; j.st.tries.clear(); }
    T.subReset();
    const F1 = await P(10, '만들어줘 하나'); ok(F1.model === 'claude-fable-5-2' && F1.status === '완료', '대표 요금제 계정이 Fable 을 고르면 Fable 로');
    await pool.query(`UPDATE agent_office_config SET value='{"10":"opus","7":"fable"}' WHERE key='desk_model'`); const F2 = await P(10, '둘', null, F1.id); ok(F2.model === 'opus' && F2.resume && F2.mem.length === 2, '탭 중간에 Opus 로 바꿔도 같은 탭 기억');
    await pool.query(`UPDATE agent_office_config SET value='{"10":"fable","7":"fable"}' WHERE key='desk_model'`); const F3 = await P(10, '셋', null, F2.id); ok(F3.model === 'claude-fable-5-2' && F3.mem.length === 3, '다시 Fable 로');
    const F4 = await P(7, '직원 만들어줘', 'sk-ant-x'); ok(F4.model === 'opus', '직원(콘솔)은 값이 있어도 무시');
    const F5 = await P(10, '만료라 콘솔로 만들어줘', 'sk-ant-x'); ok(F5.model === 'opus', '대표 로그인 만료로 콘솔 키일 땐 Fable 안 씀');
    const F6 = await P(1, '오늘 재고 알려줘'); ok(F6.model === 'opus', '안 고른 대표 요금제 계정 = Opus(조회도 · 화면 글과 같게)');
    set({ thread_users: [10], model_pick: false }); const F7 = await P(10, '만들어줘'); ok(F7.model === 'opus', 'model_pick:false = Fable 안 씀'); set({ thread_users: [], model_pick: false }); const F9 = await P(10, '오늘 재고 알려줘'); ok(F9.model === 'sonnet', 'model_pick:false + 목록 없음 = 조회 종전 Sonnet');
    set({ thread_users: [10] }); const nf = spawns.length, F8 = await P(10, '페이블거절 만들어줘'); ok(F8.model === 'opus' && F8.status === '완료' && spawns.length - nf <= 2 && steps.some(x => /Fable 사용 불가 → Opus/.test(x[2])), 'Fable 거절 → 그 자리에서 Opus 로 · 화면에 한 줄');
    ok(fast.modelFail({ is_error: true, api_status: 404, tools: 0 }) && !fast.modelFail({ is_error: true, api_status: 429, tools: 2 }) && !fast.modelFail({ is_error: false }), '이미 도구를 쓴 실행은 바로 다시 안 돌림(두 번 하지 않게)');
    ok(fast.pickModel({ 10: 'fable' }, 10, true) === 'opus' && fast.pickModel({ 10: 'gpt' }, 10) === 'opus' && fast.pickModel(null, 10) === 'opus', '다시 시도·이상한 값·없음 = Opus');
    { const im = await mk('대성 정산 올려줘', 10); const o = (await pool.query(`SELECT id, status, created_by, created_by_id, true AS has_image, content, reply_to, NULL AS file_name FROM pending_orders WHERE id=$1`, [im])).rows[0]; await T.handle(o, null); const v = JSON.parse((await pool.query(`SELECT result FROM pending_orders WHERE id=$1`, [im])).rows[0].result.answer); ok(v.model === 'sonnet', '정산 이미지 판독은 고른 모델과 무관하게 종전'); }

    console.log('⑦ 화면 글');
    const ao = fs.readFileSync(path.join(ROOT, 'public', 'ao-desk.js'), 'utf8'); const cut = (a, b) => ao.slice(ao.indexOf(a), ao.indexOf(b, ao.indexOf(a)));
    const SS = { orders: [] };
    const M = new Function('esc', 'S', cut('    const tms =', '    const elapsedHtml') + cut('    function moveText', '    const moveHtml') + '; return moveText;')(String, SS);
    const at = m => new Date(Date.now() - m * 60000).toISOString(); const O = (a, s) => ({ status: s || '처리중', result: { type: 'live', act: a } });
    console.log('     · ' + M(O({ step: '🔎 회사프로그램 자료 조회 중', since: at(3), at: at(0.35), quiet: 10 })).t + '\n     · ' + M(O({ step: '🎨 그림·영상 만드는 중', since: at(14), at: at(12), quiet: 10 })).t);
    ok(/3분째 · 마지막 움직임 2\d초 전$/.test(M(O({ step: 's', since: at(3), at: at(0.35), quiet: 10 })).t) && M(O({ step: 's', since: at(14), at: at(12), quiet: 10 })).warn && !M(O({ step: 's', since: at(14), at: at(12) })).warn && M(O({ since: at(22), at: at(21) })).warn && /12분째 움직임 없음 · 오래 걸리는 반영 중일 수 있어요 · 멈추려면 \[채팅 종료\]/.test(M(O({ since: at(14), at: at(12), quiet: 10 })).t), '「n분째 · 마지막 움직임」 · 20분(기본) 넘으면 「n분째 움직임 없음」');
    ok(!M(O({ since: at(1), at: at(1), quiet: 10 }, '완료')).t && !M({ status: '처리중', result: null }).t, '끝난 줄·표시 없는 줄 = 아무 글 없음');
    SS.orders = [Object.assign({ id: 5, created_by_id: 7 }, O({ since: at(30), at: at(25), quiet: 20 })), { id: 6, created_by_id: 7, status: '대기' }, { id: 7, created_by_id: 8, status: '대기' }];
    ok(/앞 지시\(5번\)가 25분째 움직임이 없어 기다리는 중/.test(M(SS.orders[1]).t) && !M(SS.orders[2]).t, '순서 대기 카드 = 같은 사람의 앞 지시가 멈춘 때만 그 사실'); SS.orders[0].result.act.at = at(1); ok(!M(SS.orders[1]).t, '앞 지시가 움직이면 아무 글 없음');
    T.warmReap(true); await sleep(300);
    console.log(`\n#1334-A 검증 ${pass}/${pass + fail}`);
    process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
