// #1454 「대표」 판정 지키기 검증 — server.js 의 ownerGuardUserEdit 를 그대로 떼어 돌림 + 두 길(계정 만들기·고치기)에 걸렸는지 글자 확인 · 실DB·실서버 0
//   돌리기 = node scripts/verify-1454-owner-guard.js   (마지막 줄 = 합계 n/n)
'use strict';
const fs = require('fs'), path = require('path');
const S = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8').split('\r\n').join('\n');
let pass = 0, fail = 0;
const ok = (c, name) => { if (c) pass++; else { fail++; console.log('  ✗ ' + name); } };
const sec = t => console.log('\n■ ' + t);
const gi = S.indexOf('function ownerGuardUserEdit(actor, before, patch) {');
const G = new Function(S.match(/const isOwnerUser = [^\n]+/)[0] + '\n' + S.slice(gi, S.indexOf('\n}\n', gi) + 2) + '\nreturn { g: ownerGuardUserEdit, isOwnerUser };')();
const OWNER = { id: 1, role: 'admin', position: '대표' }, ADMIN = { id: 2, role: 'admin', position: '과장' };
const T_OWNER = { role: 'admin', position: '대표' }, T_STAFF = { role: 'user', position: '사원' }, T_ADMIN = { role: 'admin', position: '과장' }, T_ODD = { role: 'user', position: '대표' };
const blocked = (a, b, p) => G.g(a, b, p) !== '', free = (a, b, p) => G.g(a, b, p) === '';

sec('1. 대표가 하면 전부 됨');
for (const [b, p, n] of [[null, { position: '대표', role: 'admin' }, '대표 계정 새로'], [T_STAFF, { position: '대표', role: 'admin' }, '직원을 대표로'], [T_OWNER, { role: 'user' }, '대표 계정 권한 내림'], [T_OWNER, { password: 'x' }, '대표 비밀번호'], [T_OWNER, { position: '회장' }, '대표 직급 바꿈']]) ok(free(OWNER, b, p), n);

sec('2. 대표 아닌 관리자 — 막는 것');
ok(blocked(ADMIN, null, { position: '대표', role: 'admin' }), '새 계정을 대표·관리자로');
ok(blocked(ADMIN, null, { position: '대표', role: 'user' }), '새 계정을 대표 직급(권한 일반)으로');
ok(blocked(ADMIN, null, { position: ' 대표 ', role: 'admin' }), '빈칸을 붙인 「대표」');
ok(blocked(ADMIN, T_STAFF, { position: '대표' }), '직원 직급을 대표로');
ok(blocked(ADMIN, T_ADMIN, { position: '대표' }), '관리자 직급을 대표로');
ok(blocked(ADMIN, T_ADMIN, { position: '대표', role: 'admin' }), '자기 같은 관리자를 대표로(권한 같이 보냄)');
ok(blocked(ADMIN, T_ODD, { role: 'admin' }), '직급이 이미 대표인 일반 계정의 권한을 관리자로(= 대표가 됨)');
ok(blocked(ADMIN, T_ODD, { position: '대표', role: 'admin' }), '위와 같음(직급 같이 보냄)');
ok(blocked(ADMIN, T_OWNER, { password: 'new' }), '대표 계정 비밀번호');
ok(blocked(ADMIN, T_OWNER, { role: 'user' }), '대표 계정 권한 내림');
ok(blocked(ADMIN, T_OWNER, { position: '과장' }), '대표 계정 직급 바꿈');
ok(blocked(ADMIN, T_OWNER, { position: '대표', role: 'admin', password: 'x' }), '값은 그대로인데 비밀번호가 같이 옴');
ok(/대표만/.test(G.g(ADMIN, T_OWNER, { password: 'x' })) && /대표만/.test(G.g(ADMIN, T_STAFF, { position: '대표' })), '안내 글 = 「대표만 …」');

sec('3. 대표 아닌 관리자 — 종전 그대로 되는 것');
ok(free(ADMIN, null, { position: '사원', role: 'user' }), '새 직원');
ok(free(ADMIN, null, { position: '과장', role: 'admin' }), '새 관리자');
ok(free(ADMIN, null, { position: undefined, role: undefined }), '직급·권한 안 넣은 새 계정');
ok(free(ADMIN, null, { position: '대표이사 비서', role: 'user' }), '「대표」가 든 다른 직급');
ok(free(ADMIN, T_STAFF, { position: '주임' }), '직원 직급 바꿈');
ok(free(ADMIN, T_STAFF, { role: 'admin' }), '직원을 관리자로');
ok(free(ADMIN, T_STAFF, { password: 'x' }), '직원 비밀번호');
ok(free(ADMIN, T_STAFF, { position: '사원', role: 'user' }), '화면이 값을 그대로 다시 보냄(직원)');
ok(free(ADMIN, T_ADMIN, { role: 'user' }), '관리자 권한 내림');
ok(free(ADMIN, T_OWNER, { position: '대표', role: 'admin' }), '대표 계정 = 직급·권한을 그대로 다시 보내는 저장(이름·색·연차만 바꾼 꼴)은 됨');
ok(free(ADMIN, T_OWNER, {}), '대표 계정의 이름·색·연차만(대표 판정 칸 없음)');
ok(free(ADMIN, T_ODD, { position: '대표', role: 'user' }), '직급이 이미 대표인 일반 계정을 그대로 저장');
ok(free(ADMIN, T_ODD, { position: '사원' }), '그 계정의 직급을 내림');

sec('4. 길에 걸렸는지');
const post = S.slice(S.indexOf("app.post('/api/users', authMiddleware, adminOnly"), S.indexOf("app.get('/api/users/approvers'"));
const put = S.slice(S.indexOf("app.put('/api/users/:id', authMiddleware, adminOnly"), S.indexOf("app.delete('/api/users/:id'"));
ok(post.indexOf('ownerGuardUserEdit(req.user, null, { position, role })') > 0 && post.indexOf('ownerGuardUserEdit') < post.indexOf('INSERT INTO users') && /status\(403\)/.test(post), '계정 만들기 = INSERT 앞에서 403');
ok(put.indexOf('ownerGuardUserEdit(req.user, tgt, { position, role, password })') > 0 && put.indexOf('ownerGuardUserEdit') < put.indexOf('UPDATE users SET') && /status\(403\)/.test(put), '계정 고치기 = UPDATE 앞에서 403');
ok(put.includes("if (!isOwnerUser(req.user) && (position !== undefined || role !== undefined || password)) {"), '고치기 = 대표 판정 칸이 올 때만 그 계정을 더 읽음(이름·색·연차만 고칠 때는 조회 0)');
ok(S.split('INSERT INTO users').length === 3 && S.split('UPDATE users SET ${fields').length === 2, '직급·권한을 쓰는 길 = 처음 시드 1 + 만들기 1 + 고치기 1 뿐');
ok(S.split('ownerGuardUserEdit').length === 4, '쓰는 곳 = 함수 + 두 길');
ok(S.includes("const isOwnerUser = u => !!u && u.role === 'admin' && u.position === '대표';"), '대표 판정 줄은 그대로');
ok(S.split("require('./owner-videos.js')(app, { pool, authMiddleware, ownerOnly });").length === 2 && S.split("require('./owner-pages.js')(app, { pool, authMiddleware, ownerOnly });").length === 2, '장착 = owner-pages 1 · owner-videos 1');

console.log(`\n합계 ${pass}/${pass + fail}${fail ? ' · 실패 ' + fail : ''}`);
process.exit(fail ? 1 : 0);
