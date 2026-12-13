// #1334-H 검증 — 나스 배포 갈래(deploy.js · db-backup.js 기본 자리 · nas-env.js)가 노트북 동작을 안 바꾸는지 + 나스 갈래 단위
//   deploy.js 의 main 을 「고치기 전(git BASE)」과 「지금」 둘 다 가짜 execSync·fetch 로 실제 실행해 보낸 명령·찍은 글을 나란히 비교 — 깃·DB·외부·나스 0
//   실행: node scripts/verify-1334-deploy-nas.js   (BASE=<커밋> 으로 기준 바꿈 · 기본 64d26f0)
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), cp = require('child_process');
const ROOT = path.join(__dirname, '..'), BASE = process.env.BASE || '64d26f0';
let pass = 0, fail = 0; const ok = (c, m, x) => { c ? pass++ : fail++; console.log((c ? '  ✅ ' : '  ❌ ') + m + (c || x === undefined ? '' : ' → ' + JSON.stringify(x).slice(0, 400))); };
const N = require('./nas/nas-env.js');
const show = f => cp.execFileSync('git', ['show', BASE + ':' + f], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1e8 });

// 자식에서 deploy.js 를 실제로 돌림(자리·명령을 JSON 줄로) — o = { nas, dir, backupEnv, fail }
const DRV = `
const cp=require('child_process'),path=require('path'),fs=require('fs'),os=require('os');const o=JSON.parse(process.env.O);const log=[];
if(o.nas){const ne=require(o.env);ne.isNas=()=>true;ne.markOn=()=>{log.push('MARK')};ne.pruneBackups=d=>{log.push('PRUNE '+d);return []};ne.nasBackupDir=()=>'/h/db-backup'}
cp.execSync=(c,x)=>{log.push('RUN '+c+' @'+path.relative(o.root,(x&&x.cwd)||o.root));if(o.fail&&c.includes(o.fail))throw new Error('가짜 실패');if(/git show/.test(c))return "VERSION: 'vP'";if(/git tag$/.test(c))return 'v0';if(/status --porcelain/.test(c))return o.dirty||'';if(/nas-desk-pull/.test(c))return '{"status":"ok","commit":"abc1234","msg":"m"}';if(/rev-parse/.test(c))return 'a'.repeat(40);return ''};
let n=0;global.fetch=async()=>({ok:true,json:async()=>({version:n++?require(path.join(o.root,'version.js')).VERSION:'vP'})});
const st=global.setTimeout;global.setTimeout=(f,ms,...a)=>st(f,Math.min(ms,1),...a);
for(const k of ['log','error'])console[k]=(...a)=>log.push(k+' '+a.join(' '));
process.on('exit',c=>{fs.writeFileSync(process.env.OUT,JSON.stringify({code:c,log}))});
process.argv[1]=o.file;if(o.arg)process.argv[2]=o.arg;process.argv.push('--backup');/* #1442 강제 백업 = git diff 판정 없이 종전과 같은 길(BASE 판은 이 인자를 모름) · 판정 자체는 verify-1442 */require('module').runMain?require('module').runMain(o.file):0;`;
function drive(src, o) {
    const T = fs.mkdtempSync(path.join(os.tmpdir(), 'v1334h-')), root = path.join(T, 'r'); fs.mkdirSync(path.join(root, 'scripts', 'nas'), { recursive: true });
    fs.copyFileSync(path.join(ROOT, 'version.js'), path.join(root, 'version.js')); fs.copyFileSync(path.join(ROOT, 'scripts/nas/nas-env.js'), path.join(root, 'scripts/nas/nas-env.js'));
    fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ main: 'srv.js' })); fs.writeFileSync(path.join(root, 'srv.js'), 'module.exports = 1;\n');   // #1399 문법 확인 대상(통과하는 진입 파일 1개)
    const file = path.join(root, 'scripts', 'deploy.js'); fs.writeFileSync(file, src); const drv = path.join(T, 'd.js'); fs.writeFileSync(drv, DRV); const OUT = path.join(T, 'o.json');
    const env = Object.assign({}, process.env, { OUT, O: JSON.stringify(Object.assign({ root, file, env: path.join(root, 'scripts/nas/nas-env.js') }, o)) }); delete env.BACKUP_DIR; delete env.DEPLOY_SKIP_LIVE_CHECK; if (o.backupEnv) env.BACKUP_DIR = o.backupEnv;
    cp.spawnSync(process.execPath, [drv], { env, encoding: 'utf8', timeout: 60000 });
    const r = JSON.parse(fs.readFileSync(OUT, 'utf8')); r.log = r.log.map(x => x.split(root).join('<R>')).filter(x => !/^log 문법 확인 /.test(x)); /* #1399 새 단계 한 줄은 BASE 판과 대조에서 뺌 */ fs.rmSync(T, { recursive: true, force: true }); return r;
}
const OLD = show('scripts/deploy.js'), NEW = fs.readFileSync(path.join(__dirname, 'deploy.js'), 'utf8');
console.log('① 노트북(Windows) = 고치기 전과 같음');
for (const [name, o] of [['정상 배포', {}], ['커밋 안 한 것 있음', { dirty: ' M x' }], ['백업 실패', { fail: 'db-backup' }], ['푸시 실패', { fail: 'push origin main' }], ['창구 pull 실패', { fail: 'nas-desk-pull' }], ['--desk-only', { arg: '--desk-only' }], ['BACKUP_DIR 준 배포', { backupEnv: 'X:/b' }]]) {
    const a = drive(OLD, o), b = drive(NEW, o); ok(JSON.stringify(a) === JSON.stringify(b) && a.log.length > 1, `${name}: 보낸 명령·찍은 글·종료 코드 ${a.code} 가 글자까지 같음(${a.log.length}줄)`, { a, b });
}
ok(N.isNas({ platform: 'win32', exists: () => true }) === false && N.isNas({ platform: 'linux', exists: () => false }) === false && N.isNas({ platform: 'linux', exists: () => true }) === true && (process.platform !== 'win32' || N.isNas() === false), 'isNas = 리눅스 + /work/scripts/desk/launcher.js 둘 다일 때만');
const cut = s => s.slice(s.indexOf('    const backupDir'), s.indexOf('    fs.mkdirSync(backupDir')), B0 = show('scripts/db-backup.js'), B1 = fs.readFileSync(path.join(__dirname, 'db-backup.js'), 'utf8');
const dir = (s, nas, envDir) => new Function('process', 'path', '__dirname', 'require', s + ';return backupDir')({ env: envDir ? { BACKUP_DIR: envDir } : {} }, path, __dirname, () => ({ isNas: () => nas, nasBackupDir: () => '/h/db-backup' }));
const seg1 = B1.slice(B1.indexOf("    const nasEnv"), B1.indexOf('    fs.mkdirSync(backupDir'));
ok(dir(cut(B0), false) === dir(seg1, false) && dir(seg1, false, 'Y') === 'Y' && dir(seg1, true, '/share-db') === '/share-db' && dir(seg1, true) === '/h/db-backup', '백업 자리: 노트북 = 종전 · BACKUP_DIR 이 늘 우선(매일 백업 /share-db) · 나스 = ~/db-backup');
ok(B1.includes(seg1), 'db-backup.js 백업 자리 줄 그대로(#1442 뒤 나머지 변경 = 덧붙임 갈래 · 통째 출력이 종전과 바이트 같은지는 verify-1442 가 봄)');

console.log('② 나스 갈래');
let r = drive(NEW, { nas: true });
ok(r.code === 0 && r.log.indexOf('MARK') >= 0 && r.log.indexOf('MARK') < r.log.findIndex(x => /db-backup/.test(x)), '시작하자마자 배포 중 표시 → 그 뒤 백업');
ok(r.log.findIndex(x => /^PRUNE \/h\/db-backup/.test(x)) > r.log.findIndex(x => /RUN node .*db-backup/.test(x)) && r.log.findIndex(x => /^PRUNE/.test(x)) < r.log.findIndex(x => /push origin main/.test(x)) && r.log.findIndex(x => /💾 .*여유/.test(x)) >= 0 && r.log.findIndex(x => /💾/.test(x)) < r.log.findIndex(x => /^PRUNE/.test(x)), '여유를 찍고 · 백업이 끝난 뒤에만 오래된 것 정리');
ok(r.log.some(x => /RUN git -C \/work pull --ff-only/.test(x)) && !r.log.some(x => /nas-desk-pull/.test(x)) && r.log.some(x => /창구\(\/work\) = aaaaaaa/.test(x)), '⑥ = SSH 없이 /work 를 앞으로만 당김');
r = drive(NEW, { nas: true, backupEnv: '/b' }); ok(!r.log.some(x => /^PRUNE/.test(x)), 'BACKUP_DIR 을 준 배포 = 정리 안 함(남의 폴더 무접촉)');
r = drive(NEW, { nas: true, fail: 'db-backup' }); ok(r.code === 1 && !r.log.some(x => /^PRUNE|RUN git push/.test(x)), '백업 실패 = 정리·푸시 0');
r = drive(NEW, { nas: true, arg: '--desk-only' }); ok(r.log.some(x => /git -C \/work pull/.test(x)) && !r.log.some(x => /db-backup|push/.test(x)), '--desk-only = /work 당기기만');
ok(/path\.resolve\(ROOT\) === NAS\.DESK/.test(NEW), '/work 에서 배포하려 하면 멈춤(코드)');
const L = [], c0 = console.log, e0 = console.error; console.log = console.error = (...a) => L.push(a.join(' '));
const D = require('./deploy.js'); let k = 0; const pr = D.nasDeskPull(c => /rev-parse/.test(c) ? (k++ ? 'b' : 'a').repeat(40) : /diff/.test(c) ? 'scripts/desk/launcher.js\nscripts/desk/respond.js\npublic/app.js' : ''); const t1 = L.splice(0).join('\n');
let k2 = 0; D.nasDeskPull(c => /rev-parse/.test(c) ? (k2++ ? 'b' : 'a').repeat(40) : /diff/.test(c) ? 'scripts/desk/respond.js\nscripts/desk/q.js' : ''); const t2 = L.splice(0).join('\n');
const pf = D.nasDeskPull(c => { if (/pull/.test(c)) throw Object.assign(new Error('x'), { stderr: 'local changes would be overwritten' }); return 'a'.repeat(40); }); const t3 = L.splice(0).join('\n'); console.log = c0; console.error = e0;
ok(/창구 다시 켜기 필요 — 바뀐 파일: scripts\/desk\/launcher\.js\n/.test(t1) && /pkill -TERM -f "node \/work\/scripts\/desk\/launcher\[\.\]js\$"/.test(t1), '대기 프로그램 파일이 바뀌면 크게 + 다시 켜는 명령');
ok(!/다시 켜기/.test(t2), 'respond·q 만 바뀌면(지시마다 새로 뜸) 조용');
ok(pf.status === 'fail' && /local changes/.test(t3), '당기기 실패 = 큰 경고 · 예외로 안 죽음');
const T = fs.mkdtempSync(path.join(os.tmpdir(), 'v1334p-')); for (let i = 1; i <= 13; i++) { const f = path.join(T, `backup_v5.9.${i}_202612${String(i).padStart(2, '0')}.sql`); fs.writeFileSync(f, 'x'); fs.utimesSync(f, i * 1000, i * 1000); } for (const f of ['backup_daily_20261201.sql', 'backup_복원전_20261201.sql', 'a.txt', 'backup_v5.9.14_20261214.sql.part']) { fs.writeFileSync(path.join(T, f), 'x'); fs.utimesSync(path.join(T, f), 1, 1); }
const gone = N.pruneBackups(T).sort(), left = fs.readdirSync(T); ok(gone.length === 3 && gone.every(g => /5\.9\.[123]_/.test(g)) && left.length === 14 && left.includes('backup_daily_20261201.sql') && left.includes('a.txt'), '정리 = 배포 백업만 · 최근 10개 남김 · 다른 파일 무접촉', gone); ok(N.pruneBackups(path.join(T, '없음')).length === 0, '폴더가 없어도 안 죽음'); fs.rmSync(T, { recursive: true, force: true });
{ const on = []; const f = path.join(os.tmpdir(), 'v1334m-' + process.pid + '.json'); N.markOn({ file: f, process: { pid: 5, on: (k, fn) => on.push([k, fn]) } }); const had = fs.existsSync(f); ok(had && on.length === 1 && on[0][0] === 'exit', '배포 중 표시 = exit 때만 지움(신호 처리기 없음 → kill 하면 그 자리에서 죽음)'); on[0][1](); ok(!fs.existsSync(f), 'exit = 표시 지움'); }
const mk = N.pullDesk(c => { if (/pull/.test(c)) throw Object.assign(new Error('x'), { stderr: "fatal: unable to access 'https://user:ghp_SECRET@github.com/a/b.git/'" }); return 'a'.repeat(40); }); ok(/\/\/\*\*\*@github/.test(mk.msg) && !/SECRET/.test(mk.msg), 'git 오류 글의 //…@ 가림'); ok(/여유 \d+GB/.test(N.freeLine(os.tmpdir())) && /여유 모름/.test(N.freeLine('/없는/곳')), '디스크 여유 한 줄(못 읽어도 안 죽음)');
const sh = fs.readFileSync(path.join(ROOT, 'docs/914/sessions.sh'), 'utf8'); ok(!/-c \/work|cd \/work; (sleep|\$cmd)/.test(sh) && /claude-fable-5-2/.test(sh) && !/fable-5-1/.test(sh) && !sh.includes('\r'), 'sessions.sh: 창이 /work 에서 안 열림 · fable-5-2 · LF'); ok(sh.indexOf('if deploy_busy; then') < sh.indexOf('log "노트북 켜짐(') && sh.indexOf('if deploy_busy; then') > sh.indexOf('do_watch()'), '배포 중 = 저절로 끄기보다 먼저 봄');
console.log(`\n#1334-H 검증 ${pass}/${pass + fail}`); process.exit(fail ? 1 : 0);
