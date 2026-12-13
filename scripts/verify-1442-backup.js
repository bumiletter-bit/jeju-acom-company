// #1442 검증 — 배포 백업 줄이기
//   A = deploy.js 백업 판정(가짜 git 저장소 · 화면만 / 표 추가 / 애매 / 강제 2개 / 기준 태그 없음 / 검증 파일·한글 경로)
//   B = db-backup.js(BACKUP_DELTA=1) 줄 지문 덧붙임 → db-restore.js 빈 DB 복원 = 원본과 표마다 행 수·해시 같음
//       가짜 DB = PGlite(메모리) + pglite-socket(pg 연결) · 🔴 실DB 0 · 실백업 폴더 0(임시 폴더) · 배포·푸시 0
//       섞는 변화 = UPDATE · DELETE · 보관 정리(data=NULL) · 늦은 커밋(앞번호 id 가 나중에 생김) · 새 줄 · 생성 칸 · 외래 키 · 큰 bytea(1MB 넘음)
//   사용: node scripts/verify-1442-backup.js          (PGlite 위치 = env PGLITE_DIR · 그 아래 node_modules 에 @electric-sql/pglite·pglite-socket)
//         node scripts/verify-1442-backup.js --size   (크기 추정만: 실DB 표 꼴을 흉내 낸 가짜 표로 지문·덧붙임 크기·시간)
//   마지막 줄 = n/n
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execSync, spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PGL_DIR = process.env.PGLITE_DIR || 'C:/Users/전승범/AppData/Local/Temp/claude/s/203151245299/scratchpad/pgs';
const req = m => require(path.join(PGL_DIR, 'node_modules', m));
let pass = 0, fail = 0;
const ok = (c, msg) => { if (c) { pass++; console.log('  ✅ ' + msg); } else { fail++; console.log('  ❌ ' + msg); } };

// ───────── A ─────────
function partA() {
    console.log('\n[A] deploy.js 백업 판정');
    const D = require('./deploy.js');
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'v1442git-'));
    const g = cmd => execSync(cmd, { cwd: tmp, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    const w = (f, s) => { fs.mkdirSync(path.dirname(path.join(tmp, f)), { recursive: true }); fs.writeFileSync(path.join(tmp, f), s); };
    g('git init -q'); g('git config user.email t@t'); g('git config user.name t'); g('git config core.autocrlf false');
    w('server.js', 'async function initDB(){}\n'); w('public/app.js', 'x=1\n'); w('package.json', '{"name":"t"}\n');
    g('git add -A'); g('git commit -qm base'); g('git tag -a v1.0.0 -m r');
    const at = (argv, prev = 'v1.0.0', version = 'v1.0.1') => D.decideBackup({ argv: ['node', 'deploy.js', ...argv], prev, version, git: g });
    // ① 화면만(public · docs · md · version.js · verify 검증 파일 안의 SQL)
    w('public/app.js', 'x=2\nconst s = "UPDATE a SET b=1"\n'); w('docs/a.md', '# CREATE TABLE x\n'); w('CHANGELOG.md', 'ALTER TABLE\n'); w('version.js', "module.exports={VERSION:'v1.0.1'}\n");
    w('scripts/verify-9-x.js', 'await q("DELETE FROM t")\n');
    g('git add -A'); g('git commit -qm screen');
    let r = at([]);
    ok(r.backup === false && /DB 바꾸는 코드 없음/.test(r.why) && r.base === 'v1.0.0', `화면만 = 건너뜀(${r.why} · 기준 ${r.base})`);
    ok(at(['--backup']).backup === true, '화면만 + --backup = 백업(강제)');
    // ② 표 추가
    w('server.js', 'async function initDB(){\n  await pool.query(`CREATE TABLE IF NOT EXISTS foo (id SERIAL PRIMARY KEY)`);\n}\n');
    g('git add -A'); g('git commit -qm table');
    r = at([]);
    ok(r.backup === true && r.hits.some(h => h.file === 'server.js'), `표 추가 = 백업(${r.hits.map(h => h.file + ':' + h.rule).join(', ')})`);
    ok(at(['--no-backup']).backup === false, '표 추가 + --no-backup = 건너뜀(강제)');
    ok(at(['--backup', '--no-backup']).backup === null, '--backup 과 --no-backup 같이 = 멈춤(null)');
    // ③ 애매 — UPDATE 한 줄(라우트인지 기동 마이그레이션인지 못 가림) · 의존성 · 한글 경로 · 칸 더하기 · 백업 도구
    const t2 = fs.mkdtempSync(path.join(os.tmpdir(), 'v1442git2-'));
    const g2 = cmd => execSync(cmd, { cwd: t2, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    const w2 = (f, s) => { fs.mkdirSync(path.dirname(path.join(t2, f)), { recursive: true }); fs.writeFileSync(path.join(t2, f), s); };
    g2('git init -q'); g2('git config user.email t@t'); g2('git config user.name t'); g2('git config core.autocrlf false');
    w2('a.js', '1\n'); g2('git add -A'); g2('git commit -qm b'); g2('git tag v2.0.0');
    const at2 = argv => D.decideBackup({ argv: ['node', 'd', ...argv], prev: 'v2.0.0', version: 'v2.0.1', git: g2 });
    const step = (f, s, want, label) => { w2(f, s); g2('git add -A'); g2('git commit -qm s'); const x = at2([]); ok(x.backup === want && (!want || x.hits.some(h => h.file === f)), `${label} → ${want ? '백업' : '건너뜀'}(${x.hits.map(h => h.rule).join(',') || x.why})`); g2('git reset -q --hard v2.0.0'); };
    step('sms/index.js', 'await pool.query(`UPDATE sms_images SET data = NULL WHERE id=$1`)\n', true, '애매(UPDATE 한 줄)');
    step('package.json', '{"dependencies":{"pg":"9"}}\n', true, '애매(의존성 package.json)');
    step('scripts/desk/한글도구.js', 'await db.query("DELETE FROM x WHERE id=1")\n', true, '한글 경로 파일의 DELETE');
    step('tax.js', 'await pool.query("ALTER TABLE t ADD COLUMN IF NOT EXISTS z int")\n', true, '칸 더하기(ALTER … ADD COLUMN)');
    step('scripts/db-backup.js', '// 주석만\n', true, '백업 도구 파일 바뀜');
    step('lib.js', 'const updated = rows.filter(r => r.ok)  // update 낱말만\n', false, '낱말만 비슷(update·select) = 건너뜀');
    // 지운 줄도 봄(마이그레이션 줄을 뺀 것)
    w2('m.js', 'await pool.query("INSERT INTO seed VALUES (1)")\n'); g2('git add -A'); g2('git commit -qm m'); g2('git tag -f v2.0.0'); fs.unlinkSync(path.join(t2, 'm.js')); g2('git add -A'); g2('git commit -qm rm');
    r = at2([]); ok(r.backup === true, `지운 파일의 INSERT 줄도 봄 → 백업(${r.hits.map(h => h.rule).join(',')})`);
    // 덩어리(-U3) 기준(워커1 점검) — 이미 있는 파일에서 키워드 없는 줄만 바뀐 경우
    const hunkCase = (label, file, before, after, want) => {
        const t = fs.mkdtempSync(path.join(os.tmpdir(), 'v1442h-'));
        const gh = cmd => execSync(cmd, { cwd: t, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
        gh('git init -q'); gh('git config user.email t@t'); gh('git config user.name t'); gh('git config core.autocrlf false');
        fs.mkdirSync(path.dirname(path.join(t, file)), { recursive: true });
        fs.writeFileSync(path.join(t, file), before); gh('git add -A'); gh('git commit -qm b'); gh('git tag v3.0.0');
        fs.writeFileSync(path.join(t, file), after); gh('git add -A'); gh('git commit -qm c');
        const x = D.decideBackup({ argv: ['n', 'd'], prev: 'v3.0.0', version: 'v3.0.1', git: gh });
        ok(x.backup === want, `${label} → ${want ? '백업' : '건너뜀'}(${x.hits.map(h => h.rule + ' · ' + h.text.slice(0, 50)).join(' | ') || x.why})`);
        fs.rmSync(t, { recursive: true, force: true });
    };
    const pad = n => Array.from({ length: n }, (_, i) => `  const v${i} = ${i};`).join('\n');
    hunkCase('값 목록 줄만 바뀜(INSERT 는 맥락 줄)', 'seed.js',
        `${pad(8)}\nasync function seed() {\n  await pool.query(\`\n    INSERT INTO pricing (a, b)\n    VALUES\n      (1, 2),\n      (3, 4)\n  \`);\n}\n${pad(8)}\n`,
        `${pad(8)}\nasync function seed() {\n  await pool.query(\`\n    INSERT INTO pricing (a, b)\n    VALUES\n      (1, 2),\n      (3, 5)\n  \`);\n}\n${pad(8)}\n`, true);
    hunkCase('WHERE 줄만 바뀜(DELETE 는 맥락 줄)', 'clean.js',
        `${pad(8)}\n  await pool.query(\`DELETE FROM invoice_auto_runs\n     WHERE created_at < now() - interval '90 days'\`);\n${pad(8)}\n`,
        `${pad(8)}\n  await pool.query(\`DELETE FROM invoice_auto_runs\n     WHERE created_at < now() - interval '60 days'\`);\n${pad(8)}\n`, true);
    hunkCase('UPDATE·SET 줄 나뉨', 'job.js', `${pad(10)}\n`,
        `${pad(5)}\n  await pool.query(\`UPDATE kakao_notify_log\n       SET status = 'x' WHERE id = $1\`, [id]);\n${pad(10).split('\n').slice(5).join('\n')}\n`, true);
    hunkCase('naverCfgSet 한 줄', 'cfg.js', `${pad(10)}\n`, `${pad(5)}\n  await naverCfgSet('gift_auto_confirm', { enabled: true });\n${pad(10).split('\n').slice(5).join('\n')}\n`, true);
    hunkCase('ON CONFLICT DO UPDATE(UPDATE 뒤 표 이름 없음)', 'up.js', `${pad(10)}\n`, `${pad(5)}\n  const sql = 'ON CONFLICT (k) DO UPDATE SET v = EXCLUDED.v';\n${pad(10).split('\n').slice(5).join('\n')}\n`, true);
    const body = Array.from({ length: 30 }, (_, i) => `    await step${i}();`).join('\n');
    hunkCase('initDB 함수 안쪽(머리에서 멀리) 줄 추가', 'server.js',
        `const a = 1;\nasync function initDB() {\n${body}\n}\nfunction other() {}\n`,
        `const a = 1;\nasync function initDB() {\n${body.split('\n').slice(0, 20).join('\n')}\n    await seedDefaults();\n${body.split('\n').slice(20).join('\n')}\n}\nfunction other() {}\n`, true);
    hunkCase('다른 함수 안 평범한 줄(맥락에도 키워드 없음) = 건너뜀', 'server.js',
        `${pad(6)}\nfunction view() {\n${body}\n}\n`, `${pad(6)}\nfunction view() {\n${body.split('\n').slice(0, 15).join('\n')}\n    render(1);\n${body.split('\n').slice(15).join('\n')}\n}\n`, false);
    // 기준 태그
    r = D.decideBackup({ argv: ['n', 'd'], prev: 'v9.9.9', version: 'v2.0.1', git: g2 });
    ok(r.base === 'v2.0.0', `origin/main 버전 태그가 없으면 가장 가까운 v 태그(${r.base})`);
    const t3 = fs.mkdtempSync(path.join(os.tmpdir(), 'v1442git3-'));
    const g3 = cmd => execSync(cmd, { cwd: t3, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    g3('git init -q'); g3('git config user.email t@t'); g3('git config user.name t'); fs.writeFileSync(path.join(t3, 'a'), '1'); g3('git add -A'); g3('git commit -qm b');
    r = D.decideBackup({ argv: ['n', 'd'], prev: null, version: 'v1', git: g3 });
    ok(r.backup === true && /태그를 못 찾음/.test(r.why), `기준 태그 없음 = 백업(${r.why})`);
    r = D.decideBackup({ argv: ['n', 'd'], prev: 'v2.0.0', version: 'v2.0.1', git: c => { if (/diff/.test(c)) throw new Error('boom'); return g2(c); } });
    ok(r.backup === true && /git diff 실패/.test(r.why), `git diff 실패 = 백업(${r.why.slice(0, 30)})`);
    // deploy.js main 이 판정 뒤에만 db-backup 을 부름 · 배포 백업에 BACKUP_DELTA
    const src = fs.readFileSync(path.join(__dirname, 'deploy.js'), 'utf8');
    const iDec = src.indexOf('decideBackup({ prev: prevV'), iRun = src.indexOf("db-backup.js')}\" ${VERSION}`");
    ok(iDec > 0 && iRun > iDec && /DB 백업 건너뜀\(까닭: /.test(src) && /if \(process\.env\.BACKUP_DELTA !== '0'\) process\.env\.BACKUP_DELTA = '1'/.test(src) && src.indexOf("process.env.BACKUP_DELTA = '1'") < iRun, 'main = 판정 → 건너뜀 한 줄 또는 백업(BACKUP_DELTA=1)');
    for (const d of [tmp, t2, t3]) fs.rmSync(d, { recursive: true, force: true });
    // main 을 가짜 execSync·fetch 로 실제 실행(깃·DB·외부 0) — diff 글을 바꿔 가며
    const drive = (diffText, argv = []) => {
        const T = fs.mkdtempSync(path.join(os.tmpdir(), 'v1442m-')), root = path.join(T, 'r');
        fs.mkdirSync(path.join(root, 'scripts', 'nas'), { recursive: true });
        fs.copyFileSync(path.join(__dirname, 'deploy.js'), path.join(root, 'scripts', 'deploy.js'));
        fs.copyFileSync(path.join(__dirname, 'nas', 'nas-env.js'), path.join(root, 'scripts', 'nas', 'nas-env.js'));
        fs.writeFileSync(path.join(root, 'version.js'), "module.exports = { VERSION: 'v9.9.2' };\n");
        fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ main: 'srv.js' })); fs.writeFileSync(path.join(root, 'srv.js'), 'module.exports = 1;\n');
        const drv = path.join(T, 'd.js'), OUT = path.join(T, 'o.json');
        fs.writeFileSync(drv, `const cp=require('child_process'),fs=require('fs');const log=[];const D=${JSON.stringify(diffText)};
cp.execSync=(c)=>{log.push('RUN '+c);if(/git show origin\\/main:version/.test(c))return "VERSION: 'v9.9.1'";if(/rev-parse/.test(c))return 'a'.repeat(40);if(/ diff /.test(c))return D;if(/git tag$/.test(c))return 'v9.9.1';if(/nas-desk-pull/.test(c))return '{"status":"skip","why":"t"}';return ''};
let n=0;global.fetch=async()=>({ok:true,json:async()=>({version:n++?'v9.9.2':'v9.9.1'})});
const st=global.setTimeout;global.setTimeout=(f,ms,...a)=>st(f,1,...a);
for(const k of ['log','error'])console[k]=(...a)=>log.push(k+' '+a.join(' '));
process.on('exit',c=>{fs.writeFileSync(${JSON.stringify(OUT)},JSON.stringify({code:c,log,delta:process.env.BACKUP_DELTA||''}))});
process.argv=[process.argv[0],${JSON.stringify(path.join(root, 'scripts', 'deploy.js'))},...${JSON.stringify(argv)}];require('module').runMain(process.argv[1]);`);
        const env = { ...process.env }; delete env.BACKUP_DELTA; delete env.DEPLOY_SKIP_LIVE_CHECK; delete env.BACKUP_DIR;
        require('child_process').spawnSync(process.execPath, [drv], { env, encoding: 'utf8', timeout: 60000 });
        const r = JSON.parse(fs.readFileSync(OUT, 'utf8')); fs.rmSync(T, { recursive: true, force: true }); return r;
    };
    const SCREEN = 'diff --git a/public/app.js b/public/app.js\n--- a/public/app.js\n+++ b/public/app.js\n@@ -1 +1 @@\n-x=1\n+x=2\n';
    const TABLE = 'diff --git a/server.js b/server.js\n--- a/server.js\n+++ b/server.js\n@@ -1,0 +2 @@\n+  await pool.query(`ALTER TABLE t ADD COLUMN z INT`);\n';
    let m = drive(SCREEN);
    const ran = x => x.log.some(l => /RUN node .*db-backup\.js/.test(l));
    ok(m.code === 0 && !ran(m) && m.log.some(l => /② DB 백업 건너뜀\(까닭: DB 바꾸는 코드 없음 · 기준 v9\.9\.1\)/.test(l)) && m.log.some(l => /RUN git push origin main/.test(l)) && m.log.some(l => /실서버 반영 확인 v9\.9\.2/.test(l)), 'main 화면만 = 백업 안 돌고 건너뜀 한 줄 → 태그·푸시·⑤ 확인 그대로');
    m = drive(TABLE);
    ok(m.code === 0 && ran(m) && m.delta === '1' && m.log.some(l => /까닭: DB 를 바꿀 수 있는 변경 1개 파일/.test(l)) && m.log.findIndex(l => /db-backup/.test(l)) < m.log.findIndex(l => /push origin main/.test(l)), 'main 칸 더하기 = 백업(BACKUP_DELTA=1) 뒤 푸시');
    m = drive(SCREEN, ['--backup']); ok(m.code === 0 && ran(m) && !m.log.some(l => / diff /.test(l)), 'main --backup = git diff 안 읽고 백업');
    m = drive(TABLE, ['--no-backup']); ok(m.code === 0 && !ran(m) && m.log.some(l => /건너뜀\(까닭: --no-backup\(강제\)\)/.test(l)), 'main --no-backup = 백업 안 함');
    m = drive(TABLE, ['--backup', '--no-backup']); ok(m.code === 1 && !ran(m) && !m.log.some(l => /push/.test(l)), 'main 둘 다 = 멈춤(푸시 0)');
}

// ───────── B ─────────
function runNode(args, env) {
    return new Promise(res => {
        const p = spawn(process.execPath, args, { cwd: ROOT, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
        let out = ''; p.stdout.on('data', d => out += d); p.stderr.on('data', d => out += d);
        p.on('close', code => res({ code, out }));
    });
}
const SCHEMA = `-- 제주아꼼이네 DB 표 틀 (verify-1442 가짜)
CREATE TABLE big_log (id SERIAL PRIMARY KEY, order_key TEXT UNIQUE, status TEXT, payload JSONB, tags TEXT[], created_at TIMESTAMPTZ DEFAULT now(), n INT);
CREATE TABLE img (id SERIAL PRIMARY KEY, message_id INT REFERENCES big_log(id) ON DELETE CASCADE, data BYTEA, purged_at TIMESTAMPTZ);
CREATE TABLE comp (a INT, b INT, v TEXT, PRIMARY KEY (a, b));
CREATE TABLE plain (id SERIAL PRIMARY KEY, v TEXT);
CREATE TABLE gen (id BIGSERIAL PRIMARY KEY, phone TEXT, digits TEXT GENERATED ALWAYS AS (regexp_replace(phone, '[^0-9]', '', 'g')) STORED);
CREATE TABLE zz_ts (id SERIAL PRIMARY KEY, t TIMESTAMPTZ);
`;
const TABLES = { big_log: 'id', img: 'id', comp: 'a, b', plain: 'id', gen: 'id', zz_ts: 'id' };
async function snap(db) {
    const o = {};
    for (const [t, k] of Object.entries(TABLES)) {
        const { rows: [r] } = await db.query(`SELECT count(*)::int AS n, md5(coalesce(string_agg(md5(x::text), ',' ORDER BY ${k.split(', ').map(c => 'x.' + c).join(', ')}), '')) AS h FROM ${t} x`);
        o[t] = r.n + ':' + r.h;
    }
    const { rows: seq } = await db.query(`SELECT last_value::text AS v FROM big_log_id_seq`);
    o._seq = seq[0].v;
    return o;
}
const same = (a, b) => Object.keys(TABLES).every(t => a[t] === b[t]);
const rnd = n => require('crypto').randomBytes(n);

async function partB() {
    console.log('\n[B] 줄 지문 덧붙임 백업 → 빈 DB 복원');
    const { PGlite } = req('@electric-sql/pglite');
    const { PGLiteSocketServer } = req('@electric-sql/pglite-socket');
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'v1442db-'));
    const BK = path.join(tmp, 'bk'); fs.mkdirSync(BK);
    const schemaFile = path.join(tmp, 'schema.sql'); fs.writeFileSync(schemaFile, SCHEMA);
    const serve = async (port) => { const db = await PGlite.create(); const s = new PGLiteSocketServer({ db, port, host: '127.0.0.1' }); await s.start(); return { db, s, url: `postgres://postgres@localhost:${port}/postgres` }; };
    const A = await serve(54461);
    const envA = { DATABASE_URL: A.url, BACKUP_DIR: BK, BACKUP_DELTA: '1', BACKUP_DELTA_TABLES: 'big_log,img,comp,gen' };
    const backup = async (ver, extra = {}) => { const r = await runNode([path.join(__dirname, 'db-backup.js'), ver], { ...envA, ...extra }); if (r.code !== 0) console.log(r.out); return r; };
    const mainOf = ver => fs.readdirSync(BK).find(f => f.startsWith(`backup_${ver}_`) && f.endsWith('.sql'));
    const restore = async (ver, port, extraArgs = []) => {
        const B = await serve(port);
        const r = await runNode([path.join(__dirname, 'db-restore.js'), path.join(BK, mainOf(ver)), `--init=${schemaFile}`, '--yes', ...extraArgs], { DATABASE_URL: B.url, BACKUP_DIR: BK });
        const s = r.code === 0 ? await snap(B.db) : null;
        await B.s.stop(); await B.db.close();
        return { ...r, snap: s };
    };
    const st = () => JSON.parse(fs.readFileSync(path.join(BK, 'delta', 'state.json'), 'utf8'));
    try {
        // 바탕 자료
        await A.db.exec(SCHEMA.split('\n').slice(1).join('\n'));
        await A.db.exec(`INSERT INTO big_log (order_key, status, payload, tags, n) SELECT 'k' || g, 'new', jsonb_build_object('g', g, 's', repeat('가', g % 50)), ARRAY['a', 'b''c'], g FROM generate_series(1, 3000) g`);
        await A.db.exec(`SELECT setval('big_log_id_seq', 3010)`);   // 3001~3010 = 번호는 나갔지만 아직 커밋 안 된 자리(늦은 커밋 흉내)
        for (let i = 1; i <= 40; i++) await A.db.query('INSERT INTO img (message_id, data) VALUES ($1, $2)', [i, rnd(i <= 2 ? 1200000 : 20000 + i * 3000)]);   // 둘은 1MB 넘음
        await A.db.exec(`INSERT INTO comp SELECT g, g % 7, 'v' || g FROM generate_series(1, 200) g; INSERT INTO plain (v) SELECT 'p' || g FROM generate_series(1, 100) g; INSERT INTO gen (phone) SELECT '010-' || g FROM generate_series(1, 300) g; INSERT INTO zz_ts (t) VALUES ('2026-12-13 00:00:00+00')`);
        let r = await backup('t1');
        const S1 = await snap(A.db);
        ok(r.code === 0 && /📎 big_log: 새 바탕\(처음\)/.test(r.out) && /📎 img: 새 바탕/.test(r.out) && /📎 gen: 새 바탕/.test(r.out), '1회 = 덧붙임 표 새 바탕(big_log·img·gen)');
        ok(!/📎 comp/.test(r.out) && fs.readFileSync(path.join(BK, mainOf('t1')), 'utf8').includes('INSERT INTO "comp"'), 'comp(기본키 두 칸) = 통째로 둠');
        const m1 = fs.readFileSync(path.join(BK, mainOf('t1')), 'utf8');
        ok(!m1.includes('INSERT INTO "big_log"') && (m1.match(/^SELECT '📎덧붙임'/gm) || []).length === 3, '본 파일 = 덧붙임 표는 표지 문장만(3줄)');
        // 변화 1 — UPDATE(옛 줄) · DELETE · 보관 정리 · 늦은 커밋 · 새 줄 · 생성 칸
        await A.db.exec(`UPDATE big_log SET status = 'confirmed', payload = payload || '{"c":1}' WHERE id IN (5, 77, 1500);
            UPDATE big_log SET tags = NULL WHERE id = 9;
            DELETE FROM big_log WHERE id IN (10, 11, 2999);
            UPDATE img SET data = NULL, purged_at = now() WHERE id IN (3, 4, 5);
            DELETE FROM img WHERE id = 6;
            INSERT INTO big_log (order_key, status, n) SELECT 'n' || g, 'new', g FROM generate_series(1, 50) g;
            INSERT INTO big_log (id, order_key, status, n) VALUES (3005, 'late-3005', 'late', 0);
            UPDATE gen SET phone = '011-9999' WHERE id = 7; DELETE FROM gen WHERE id = 8; INSERT INTO gen (phone) VALUES ('02-123');
            UPDATE comp SET v = 'zz' WHERE a = 3; UPDATE plain SET v = 'q' WHERE id = 2;`);
        await A.db.query('INSERT INTO img (message_id, data) VALUES (3005, $1), (12, $2)', [rnd(1500000), rnd(30000)]);
        r = await backup('t2');
        const S2 = await snap(A.db);
        ok(r.code === 0 && /📎 big_log: 덧붙임 지움 3·바뀜 4·새 51/.test(r.out), `2회 big_log = 지움 3·바뀜 4·새 51(늦은 3005 포함) · ${(r.out.match(/📎 big_log: [^\n]*/) || [''])[0]}`);
        ok(/📎 img: 덧붙임 지움 3·바뀜 3·새 2/.test(r.out), `2회 img = 지움 3(id 6 + big_log 10·11 지울 때 외래 키 CASCADE 2)·보관 정리 3·새 2 · ${(r.out.match(/📎 img: [^\n]*/) || [''])[0]}`);
        // 변화 2 — 또 섞음(늦은 커밋 3002 · 1회 덧붙임에서 넣은 줄 고치기·지우기)
        await A.db.exec(`INSERT INTO big_log (id, order_key, status, n) VALUES (3002, 'late-3002', 'late', 1);
            UPDATE big_log SET status = 'done' WHERE order_key IN ('n3', 'late-3005', 'k1');
            DELETE FROM big_log WHERE order_key IN ('n4', 'k20');
            UPDATE img SET data = NULL, purged_at = now() WHERE id = 1;
            INSERT INTO big_log (order_key, status, n) SELECT 'm' || g, 'new', g FROM generate_series(1, 30) g;
            UPDATE gen SET phone = phone || '1' WHERE id < 5;`);
        r = await backup('t3');
        const S3 = await snap(A.db);
        ok(r.code === 0 && /📎 big_log: 덧붙임 지움 2·바뀜 3·새 31/.test(r.out), `3회 big_log = 지움 2·바뀜 3·새 31 · ${(r.out.match(/📎 big_log: [^\n]*/) || [''])[0]}`);
        // 바뀜 없음
        r = await backup('t4');
        ok(r.code === 0 && /📎 big_log: 바뀐 줄 없음/.test(r.out) && st().tables.big_log.chain.length === 3, '4회 = 바뀐 줄 없음(덧붙임 파일 안 만듦 · 사슬 = 바탕 + 2)');
        // 세션 시간대가 바뀌어도(PGlite 소켓은 한 백엔드라 여기서 SET 하면 백업 연결도 그 설정) 지문은 그대로 · 통째 표 출력은 그 세션 시간대 그대로(지문 뒤 되돌림)
        await A.db.exec(`SET TimeZone = 'Asia/Seoul'; SET DateStyle = 'SQL, DMY'`);
        r = await backup('tz');
        await A.db.exec(`SET TimeZone = 'UTC'; SET DateStyle = 'ISO, MDY'`);
        const mtz = fs.readFileSync(path.join(BK, mainOf('tz')), 'utf8');
        const tsRow = mtz.slice(mtz.indexOf('INSERT INTO "zz_ts"')).split('\n')[1] || '';
        ok(r.code === 0 && /📎 big_log: 바뀐 줄 없음/.test(r.out) && /📎 gen: 바뀐 줄 없음/.test(r.out) && /\+09|KST/.test(tsRow), `시간대·날짜 꼴 바뀐 세션 = 지문 그대로(바뀐 줄 없음) · zz_ts 통째 출력은 세션 꼴 그대로(${tsRow.slice(0, 40)})`);
        // 복원 — 가장 새것 · 옛것(사슬이 더 자란 뒤에도)
        let x = await restore('t3', 54462);
        ok(x.code === 0 && x.snap && same(x.snap, S3), `t3 빈 DB 복원 = 원본과 표 6개 행 수·해시 같음${x.code ? ' — ' + x.out.slice(-300) : ''}`);
        ok(x.snap && Number(x.snap._seq) >= Number(S3._seq) - 1 && /📎 덧붙임 형식/.test(x.out), `시퀀스 복구(${x.snap && x.snap._seq} · 원본 ${S3._seq}) · 덧붙임 형식 줄`);
        x = await restore('t2', 54463);
        ok(x.code === 0 && x.snap && same(x.snap, S2) && !same(S2, S3), 't2(옛 본 파일) 빈 DB 복원 = 그때 원본과 같음');
        x = await restore('t1', 54464);
        ok(x.code === 0 && x.snap && same(x.snap, S1), 't1(바탕만) 빈 DB 복원 = 그때 원본과 같음');
        // 크기
        const s4 = st().tables;
        const sz = t => s4[t].chain.map(f => `${f.kind}=${f.bytes}`).join(' ') + ` fp=${s4[t].fp.bytes}`;
        console.log(`     (가짜 크기 바이트) big_log ${sz('big_log')} · img ${sz('img')}`);
        ok(s4.big_log.chain[1].bytes < s4.big_log.chain[0].bytes / 20, '덧붙임 파일이 바탕보다 훨씬 작음(1/20 아래)');
        // 깨진 바탕 → 복원 거절 · 다음 백업 = 새 바탕
        const baseRel = s4.big_log.chain[0].file;
        fs.appendFileSync(path.join(BK, baseRel), '\n-- x');
        x = await restore('t3', 54465);
        ok(x.code !== 0 && /sha256 다름/.test(x.out), '바탕 파일이 깨지면 복원 거절(sha256)');
        await A.db.exec(`UPDATE big_log SET n = -1 WHERE id = 100`);
        r = await backup('t5');
        const S5 = await snap(A.db);
        ok(r.code === 0 && /📎 big_log: 새 바탕\(sha256 다름/.test(r.out) && /📎 img: 바뀐 줄 없음/.test(r.out), '깨진 바탕 → 그 표만 새 바탕(통째) · 다른 표는 덧붙임 그대로');
        x = await restore('t5', 54466);
        ok(x.code === 0 && x.snap && same(x.snap, S5), `t5 빈 DB 복원 = 원본과 같음${x.code ? ' — ' + x.out.slice(-300) : ''}`);
        // 파일 없음 → 거절
        const addRel = st().tables.img.chain[1].file;
        fs.renameSync(path.join(BK, addRel), path.join(BK, addRel + '.off'));
        x = await restore('t5', 54467);
        ok(x.code !== 0 && /파일이 없음/.test(x.out), '덧붙임 파일이 없으면 복원 거절');
        r = await backup('t6');
        ok(r.code === 0 && /📎 img: 새 바탕\(파일 없음/.test(r.out), '덧붙임 파일 없음 → 다음 백업에서 그 표 새 바탕');
        fs.renameSync(path.join(BK, addRel + '.off'), path.join(BK, addRel));
        // 덧붙임 상한 → 새 바탕
        // gen 은 t2·t3 덧붙임으로 이미 바탕 + 2 → 상한 2 면 t7 에서 새 바탕 → t8·t9 = 덧붙임 1·2
        const addsBefore = st().tables.gen.chain.length - 1;
        await A.db.exec(`UPDATE gen SET phone = '1' WHERE id = 1`); const r7 = await backup('t7', { BACKUP_DELTA_MAX_ADDS: '2' });
        await A.db.exec(`UPDATE gen SET phone = '2' WHERE id = 1`); r = await backup('t8', { BACKUP_DELTA_MAX_ADDS: '2' });
        await A.db.exec(`UPDATE gen SET phone = '3' WHERE id = 1`); r = await backup('t9', { BACKUP_DELTA_MAX_ADDS: '2' });
        ok(addsBefore === 2 && /📎 gen: 새 바탕\(덧붙임 2번 = 새 바탕\)/.test(r7.out) && st().tables.gen.chain.length === 3, `덧붙임 상한(시험 2번) = t7 새 바탕 → t8·t9 덧붙임(사슬 ${st().tables.gen.chain.length}) · ${(r7.out.match(/📎 gen: [^\n]*/) || [''])[0]}`);
        const S9 = await snap(A.db);
        x = await restore('t9', 54468);
        ok(x.code === 0 && x.snap && same(x.snap, S9), 't9 빈 DB 복원 = 원본과 같음');
        // 부분 백업 = 덧붙임 끔 · 상태 그대로
        const before = fs.readFileSync(path.join(BK, 'delta', 'state.json'), 'utf8');
        r = await backup('tp', { BACKUP_TABLES: 'big_log' });
        ok(r.code === 0 && !/📎/.test(r.out) && fs.readFileSync(path.join(BK, mainOf('tp')), 'utf8').includes('INSERT INTO "big_log"') && fs.readFileSync(path.join(BK, 'delta', 'state.json'), 'utf8') === before, '부분 백업 = 덧붙임 끔(통째) · 상태 안 바뀜');
        // BACKUP_DELTA 없음(매일·매주·손 백업) = 통째 · 종전 코드와 바이트 같음(날짜 줄 빼고)
        r = await backup('tf', { BACKUP_DELTA: '' });
        const oldDir = path.join(tmp, 'old', 'scripts'); fs.mkdirSync(path.join(oldDir, 'nas'), { recursive: true });
        fs.writeFileSync(path.join(oldDir, 'db-backup.js'), execSync('git show HEAD:scripts/db-backup.js', { cwd: ROOT }));
        fs.copyFileSync(path.join(__dirname, 'nas', 'nas-env.js'), path.join(oldDir, 'nas', 'nas-env.js'));
        const BK2 = path.join(tmp, 'bk-old'); fs.mkdirSync(BK2);
        const ro = await runNode([path.join(oldDir, 'db-backup.js'), 'tf'], { DATABASE_URL: A.url, BACKUP_DIR: BK2, NODE_PATH: path.join(ROOT, 'node_modules') });
        const strip = s => s.replace(/^-- 버전: .*$/m, '');
        const fNew = fs.readFileSync(path.join(BK, mainOf('tf')), 'utf8'), fOld = ro.code === 0 ? fs.readFileSync(path.join(BK2, fs.readdirSync(BK2)[0]), 'utf8') : '';
        ok(r.code === 0 && ro.code === 0 && !/📎/.test(fNew) && strip(fNew) === strip(fOld), `덧붙임 끔 = 통째 · 종전 db-backup.js 와 바이트 같음(${fNew.length}자)${ro.code ? ' — ' + ro.out.slice(-200) : ''}`);
        // 옛 db-restore.js 가 덧붙임 형식을 조용히 빈 표로 복원하지 않음 = 표지 문장은 없는 표 오류
        let err = ''; try { await A.db.query(fs.readFileSync(path.join(BK, mainOf('t9')), 'utf8').match(/^SELECT '📎덧붙임'.*$/m)[0]); } catch (e) { err = e.code || e.message; }
        ok(err === '42P01', `표지 문장을 그냥 실행하면 없는 표 오류(${err}) = 옛 복원 스크립트는 전부 롤백`);
        // 정리 — 본 파일이 없어진 사슬 파일만 지움
        const keepBefore = new Set(Object.values(st().tables).flatMap(t => [...t.chain.map(f => f.file), t.fp.file]));
        for (const v of ['t1', 't2', 't3', 't4', 'tz', 't5', 't6', 't7', 't8']) fs.unlinkSync(path.join(BK, mainOf(v)));
        await A.db.exec(`INSERT INTO big_log (order_key) VALUES ('zz')`);
        r = await backup('t10');
        const left = fs.readdirSync(path.join(BK, 'delta')).filter(d => d !== 'state.json').flatMap(d => fs.readdirSync(path.join(BK, 'delta', d)).map(f => `delta/${d}/${f}`));
        const refs = new Set(fs.readdirSync(BK).filter(f => f.endsWith('.delta.json')).flatMap(f => JSON.parse(fs.readFileSync(path.join(BK, f), 'utf8')).files));
        Object.values(st().tables).forEach(t => { t.chain.forEach(f => refs.add(f.file)); refs.add(t.fp.file); });
        ok(r.code === 0 && /안 쓰는 사슬 파일 \d+개 지움/.test(r.out) && left.every(f => refs.has(f)) && !fs.existsSync(path.join(BK, baseRel)), `정리 = 남은 본 파일·상태가 안 가리키는 파일 지움(남은 ${left.length}개 · 옛 깨진 바탕 지움) · 짝 없는 .delta.json 지움 ${!fs.readdirSync(BK).some(f => f.startsWith('backup_t1_') && f.endsWith('.delta.json'))}`);
        const S10 = await snap(A.db);
        x = await restore('t10', 54469);
        ok(x.code === 0 && x.snap && same(x.snap, S10), 't10(정리 뒤) 빈 DB 복원 = 원본과 같음');
        x = await restore('t9', 54470);
        ok(x.code === 0 && x.snap && same(x.snap, S9), 't9(남겨 둔 본 파일) 정리 뒤에도 복원 = 그때 원본과 같음');
        void keepBefore;
    } finally {
        await A.s.stop().catch(() => { }); await A.db.close().catch(() => { });
        fs.rmSync(tmp, { recursive: true, force: true });
    }
}

// ───────── 크기 추정(--size) ─────────
async function partSize() {
    console.log('\n[크기] 실DB 표 꼴 흉내(가짜 · PGlite = wasm 한 줄기라 실DB 보다 느릴 수 있음)');
    const { PGlite } = req('@electric-sql/pglite');
    const { PGLiteSocketServer } = req('@electric-sql/pglite-socket');
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'v1442sz-'));
    const db = await PGlite.create(); const s = new PGLiteSocketServer({ db, port: 54480, host: '127.0.0.1' }); await s.start();
    try {
        // kakao_notify_log 꼴 ≈ 6만 줄 · 줄당 약 750바이트 · sms_images 꼴 ≈ 120줄 × 500KB(실 513줄 242MB 의 1/4)
        await db.exec(`CREATE TABLE klog (id SERIAL PRIMARY KEY, order_key TEXT, product_name TEXT, message TEXT, status TEXT, mode TEXT, confirm_status TEXT, receiver_masked TEXT, created_at TIMESTAMPTZ DEFAULT now());
            INSERT INTO klog (order_key, product_name, message, status, mode, confirm_status, receiver_masked)
            SELECT 'ord' || g, '제주 황금향 선물용 5kg', repeat('안녕하세요 제주아꼼이네입니다. 주문 안내 ', 12), 'sent', 'live', 'none', '010-****-1234' FROM generate_series(1, 60000) g;
            CREATE TABLE simg (id SERIAL PRIMARY KEY, message_id INT, data BYTEA, purged_at TIMESTAMPTZ);`);
        for (let i = 0; i < 120; i++) await db.query('INSERT INTO simg (message_id, data) VALUES ($1, $2)', [i, rnd(500000)]);
        const env = { DATABASE_URL: 'postgres://postgres@localhost:54480/postgres', BACKUP_DIR: tmp, BACKUP_DELTA: '1', BACKUP_DELTA_TABLES: 'klog,simg' };
        let t0 = Date.now(); let r = await runNode([path.join(__dirname, 'db-backup.js'), 's1'], env); const tBase = Date.now() - t0;
        console.log(r.out.split('\n').filter(l => /📎|✅/.test(l)).join('\n'));
        // 하루치 변화 흉내: 새 300줄 · 옛 줄 200 UPDATE · 사진 새 5장 · 보관 정리 5장
        await db.exec(`INSERT INTO klog (order_key, message, status) SELECT 'x' || g, repeat('새 안내 ', 60), 'sent' FROM generate_series(1, 300) g;
            UPDATE klog SET confirm_status = 'confirmed' WHERE id % 300 = 0; UPDATE simg SET data = NULL, purged_at = now() WHERE id <= 5;`);
        for (let i = 0; i < 5; i++) await db.query('INSERT INTO simg (message_id, data) VALUES ($1, $2)', [900 + i, rnd(500000)]);
        t0 = Date.now(); r = await runNode([path.join(__dirname, 'db-backup.js'), 's2'], env); const tAdd = Date.now() - t0;
        console.log(r.out.split('\n').filter(l => /📎|✅|테이블/.test(l)).join('\n'));
        const stt = JSON.parse(fs.readFileSync(path.join(tmp, 'delta', 'state.json'), 'utf8')).tables;
        for (const [t, v] of Object.entries(stt)) console.log(`     ${t}: ${v.chain.map(f => `${f.kind} ${(f.bytes / 1048576).toFixed(2)}MB`).join(' · ')} · 지문 ${(v.fp.bytes / 1024).toFixed(0)}KB`);
        console.log(`     시간: 1회(바탕) ${(tBase / 1000).toFixed(1)}초 · 2회(덧붙임) ${(tAdd / 1000).toFixed(1)}초`);
        ok(r.code === 0, '크기 추정 실행');
    } finally { await s.stop(); await db.close(); fs.rmSync(tmp, { recursive: true, force: true }); }
}

(async () => {
    if (process.argv.includes('--size')) await partSize();
    else { partA(); await partB(); }
    console.log(`\n${fail ? '❌' : '✅'} verify-1442 ${pass}/${pass + fail}`);
    process.exit(fail ? 1 : 0);
})().catch(e => { console.error('❌ 검증 오류:', e && e.stack || e); console.log(`\n❌ verify-1442 ${pass}/${pass + fail + 1}`); process.exit(1); });
