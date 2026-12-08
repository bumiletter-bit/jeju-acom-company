// #1399 검증 — scripts/deploy.js 배포 앞 문법 확인(syntaxTargets·syntaxCheck)만 떼어 시험 · 배포·백업·푸시·DB·네트워크 0
//   ① 실제 리포 대상 = 서버 진입 파일(package.json main) + 1단계 require + public .js 전부 · node_modules 0 · 리포 밖 0
//   ② 실제 리포 파일 전부 통과 · 걸린 시간
//   ③ 가짜 리포(임시 폴더 · 인자 또는 OS 임시 폴더) = 깨진 파일 2개만 실패로 잡힘 · 리포 밖·node_modules·패키지 require 는 대상 아님
//   ④ 대상 0개 = 통과 아님 · 실패 줄에 파일 이름·오류 첫 줄
//   ⑤ deploy.js 글 = HEAD 줄이 순서대로 그대로 남음(덧붙임만) · 문법 확인이 ⓪·백업보다 앞 · --desk-only 길에는 없음
//   사용: node scripts/verify-1399-deploy-check.js [임시 폴더]
const fs = require('fs'), path = require('path'), os = require('os');
const { execSync } = require('child_process');
const ROOT = path.join(__dirname, '..');
const D = require('./deploy.js');
let pass = 0, fail = 0;
const ok = (c, m, x) => { if (c) { pass++; console.log('  ✅ ' + m); } else { fail++; console.log('  ❌ ' + m + (x !== undefined ? ' → ' + JSON.stringify(x).slice(0, 300) : '')); } };

console.log('① 실제 리포 대상');
const pj = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const T = D.syntaxTargets(ROOT), rel = T.map(f => path.relative(ROOT, f).replace(/\\/g, '/'));
ok(rel.includes(pj.main), '서버 진입 파일(package.json main) 포함', rel.slice(0, 3));
ok(rel.includes('public/app.js'), 'public/app.js 포함');
const pubGit = execSync('git ls-files public', { cwd: ROOT, encoding: 'utf8' }).split(/\r?\n/).filter(f => /\.js$/i.test(f));
ok(pubGit.every(f => rel.includes(f)), `public 추적 .js ${pubGit.length}개 전부 포함`, pubGit.filter(f => !rel.includes(f)));
ok(rel.some(f => !f.startsWith('public/') && f !== pj.main), '진입 파일이 require 하는 리포 안 파일이 들어감', rel.filter(f => !f.startsWith('public/')).slice(0, 5));
ok(rel.every(f => !f.split('/').includes('node_modules') && !f.startsWith('..')), 'node_modules·리포 밖 0');
ok(T.every(f => fs.existsSync(f)), '대상 파일 전부 있음');
ok(new Set(T).size === T.length, '겹침 0');

console.log('② 실제 리포 문법 확인');
const t0 = Date.now(), R = D.syntaxCheck({ root: ROOT });
const sec = (Date.now() - t0) / 1000;
ok(R.ok && R.files === T.length && R.bad.length === 0, `${R.files}개 통과`, R.bad);
ok(sec < 30, `걸린 시간 ${sec.toFixed(1)}초(30초 안)`);

console.log('③ 가짜 리포(깨진 파일)');
const tmp = path.join(process.argv[2] || os.tmpdir(), 'v1399-' + Date.now());
const put = (f, s) => { fs.mkdirSync(path.dirname(path.join(tmp, f)), { recursive: true }); fs.writeFileSync(path.join(tmp, f), s); };
put('package.json', JSON.stringify({ main: 'srv.js' }));
put('srv.js', "const a = require('./a.js'); const b = require('./lib/b'); const e = require('express'); const o = require('../outside.js'); const n = require('./node_modules/m.js');\n");
put('a.js', 'module.exports = 1;\n');
put('lib/b.js', 'module.exports = function ( { ;\n');                 // 깨짐
put('node_modules/m.js', 'this is broken (\n');                      // 대상 아님
put('public/x.js', 'const x = () => 1;\n');
put('public/sub/y.js', 'if (true) { const y = ;\n');                // 깨짐
put('public/node_modules/z.js', 'broken {{{\n');                     // 대상 아님
fs.writeFileSync(path.join(path.dirname(tmp), 'outside.js'), 'broken ((\n');   // 리포 밖 = 대상 아님
const FT = D.syntaxTargets(tmp).map(f => path.relative(tmp, f).replace(/\\/g, '/')).sort();
ok(JSON.stringify(FT) === JSON.stringify(['a.js', 'lib/b.js', 'public/sub/y.js', 'public/x.js', 'srv.js']), '대상 = srv·a·lib/b·public x·y(패키지·리포 밖·node_modules 제외)', FT);
const FR = D.syntaxCheck({ root: tmp });
ok(!FR.ok && FR.files === 5 && FR.bad.length === 2, '실패 2개 · 통과 아님', FR);
ok(FR.bad.map(b => b.file.replace(/\\/g, '/')).sort().join(',') === 'lib/b.js,public/sub/y.js', '실패 파일 이름 = lib/b.js · public/sub/y.js', FR.bad);
ok(FR.bad.every(b => /SyntaxError/.test(b.err)), '오류 글 = SyntaxError 줄', FR.bad);

console.log('④ 빈 대상·주입');
ok(D.syntaxCheck({ files: [] }).ok === false, '대상 0개 = 통과 아님');
const RJ = D.syntaxCheck({ root: tmp, files: [path.join(tmp, 'a.js')], runner: () => ({ status: 1, stderr: 'C:\\x\\a.js:3\nfoo(\n^\n\nSyntaxError: Unexpected end of input\n' }) });
ok(!RJ.ok && RJ.bad[0].err.startsWith('SyntaxError: Unexpected end of input') && /a\.js:3/.test(RJ.bad[0].err), '오류 첫 줄 + 자리(파일:줄)', RJ.bad);

console.log('⑤ deploy.js 글');
const now = fs.readFileSync(path.join(__dirname, 'deploy.js'), 'utf8');
const head = execSync('git show HEAD:scripts/deploy.js', { cwd: ROOT, encoding: 'utf8' });
const nl = now.split(/\r?\n/); let j = 0, missing = [];
for (const l0 of head.split(/\r?\n/)) { const l = l0 === 'module.exports = { liveVersion, waitLive, checkPrevLive, deskPull, nasDeskPull };' ? 'module.exports = { liveVersion, waitLive, checkPrevLive, deskPull, nasDeskPull, syntaxTargets, syntaxCheck };' : l0; while (j < nl.length && nl[j] !== l) j++; if (j >= nl.length) { missing.push(l); break; } j++; }
ok(missing.length === 0, 'HEAD 줄이 순서대로 그대로 남음(덧붙임만 · 내보내기 줄만 두 이름 더함)', missing);
const iSc = now.indexOf('const sc = syntaxCheck();'), i0 = now.indexOf('// ⓪ 직전 배포가 실서버에 반영됐는지'), iB = now.indexOf("console.log('② DB 백업 실행...')"), iP = now.indexOf("run('git push origin main')");
ok(iSc > now.indexOf('async function main()') && iSc < i0 && i0 < iB && iB < iP, '문법 확인 = main 안 · ⓪·백업·푸시보다 앞');
ok(/if \(!sc\.ok\) \{[\s\S]{0,400}?process\.exit\(1\);/.test(now.slice(iSc, i0)), '실패면 exit 1');
const desk = now.slice(now.indexOf("process.argv.includes('--desk-only')"), now.indexOf('} else if (require.main === module)'));
ok(desk.length > 0 && !/syntaxCheck/.test(desk), '--desk-only 길에는 문법 확인 없음');

console.log(`\n#1399 ${pass}/${pass + fail}` + (fail ? ' ❌' : ' ✅') + ` · 임시 폴더 ${tmp}(지우지 않음)`);
process.exit(fail ? 1 : 0);
