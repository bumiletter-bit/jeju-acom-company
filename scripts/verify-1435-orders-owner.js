// #1435 검증 — 옛 지시 목록 GET /api/agent-office/orders = 모두의 지시는 대표만 · 관리자라도 대표가 아니면 본인 것만(+ 본인이 내 목록에서 내린 줄 제외)
//   🔴 실DB·실서버 0 · DB = 이 PC 메모리 PGlite · 가짜 지시만 · server.js 의 그 route 처리기(지금 판·고정 커밋 6031b62 판)를 떼어 세 계정으로 실행
//   실행: PGLITE_DIR=<@electric-sql/pglite 폴더> node scripts/verify-1435-orders-owner.js   (안 주면 ~/.akkome/pglite)
'use strict';
const fs = require('fs'), path = require('path'), os = require('os'), { execSync } = require('child_process');
const ROOT = path.join(__dirname, '..');
const PGDIR = process.env.PGLITE_DIR || path.join(os.homedir(), '.akkome', 'pglite');
if (!fs.existsSync(path.join(PGDIR, 'node_modules', '@electric-sql', 'pglite'))) { console.log('PGLITE_DIR 필요 — ' + PGDIR); process.exit(2); }
const { PGlite } = require(path.join(PGDIR, 'node_modules', '@electric-sql', 'pglite'));
let pass = 0, fail = 0; const ok = (c, m, d) => { c ? pass++ : fail++; console.log((c ? '  ✅ ' : '  ❌ ') + m + (c || d == null ? '' : ' — ' + JSON.stringify(d).slice(0, 400))); };
const OLD = '6031b62';
const lf = s => s.split('\r\n').join('\n');
const cut = (s, a, b) => { const i = s.indexOf(a), j = s.indexOf(b, i); if (i < 0 || j < i) throw new Error('표식 못 찾음: ' + a.slice(0, 40)); return s.slice(i, j); };
const A = "app.get('/api/agent-office/orders', authMiddleware,", B = '\n// 4단계: 보고서 파일 다운로드';
const now = lf(fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8')), old = lf(execSync(`git show ${OLD}:server.js`, { cwd: ROOT, maxBuffer: 1 << 28 }).toString('utf8'));
function mount(src, db) {
    const helpers = cut(src, 'const isOwnerUser = ', 'const deskRunSameSideSql');
    let handler = null;
    const app = { get: (p, mw, h) => { handler = h; } };
    const pool = { query: (q, p) => db.query(q, p).then(r => ({ rows: r.rows })) };
    new Function('app', 'pool', 'authMiddleware', 'handleAdminErr', helpers + '\n' + cut(src, A, B))(app, pool, null, (res, e) => res.status(e.status || 500).json({ error: String(e.message || e) }));
    return async (user, query) => { let out = null, code = 200; const res = { status(c) { code = c; return res; }, json(o) { out = o; } }; await handler({ user, query: query || {} }, res); return { code, ids: ((out && out.orders) || []).map(o => o.id).sort((a, b) => a - b), raw: out }; };
}
(async () => {
    const db = new PGlite();
    await db.query(`CREATE TABLE agent_runs (id SERIAL PRIMARY KEY, is_deleted BOOLEAN DEFAULT false)`);
    await db.query(`CREATE TABLE pending_orders (id INT PRIMARY KEY, content TEXT, status TEXT, result JSONB, run_id INT, created_at TIMESTAMP DEFAULT NOW(), processed_at TIMESTAMP, created_by TEXT, created_by_id INT, is_deleted BOOLEAN DEFAULT false, mine_hidden BOOLEAN, hist_hidden BOOLEAN)`);
    await db.query(`INSERT INTO agent_runs (id) VALUES (1),(2),(3),(4),(5)`);
    // 대표 1 · 관리자(대표 아님) 7 · 직원 3 · 시험 번호 990001
    const rows = [
        [1, '대표 지시 A', '대기', null, 1, false, null], [2, '대표 지시 B(끝·실행 있음)', '완료', 1, 1, false, null],
        [3, '관리자 지시 A', '대기', null, 7, false, null], [4, '관리자 지시 B(끝·실행 있음)', '완료', 2, 7, false, null], [5, '관리자가 내 목록에서 내린 줄', '완료', 3, 7, false, true],
        [6, '직원 지시 A', '질문', null, 3, false, null], [7, '직원 지시 B(끝·실행 있음)', '완료', 4, 3, false, null], [8, '직원이 내 목록에서 내린 줄', '오류', null, 3, false, true],
        [9, '[최종발주 메모 읽기] 직원', '대기', null, 3, false, null], [10, '지운 지시', '대기', null, 7, true, null],
        [11, '[검증] 시험 번호 지시', '대기', null, 990001, false, null], [12, '작성자 번호 없는 옛 지시', '대기', null, null, false, null], [13, '직원 끝난 지시(실행 없음)', '완료', null, 3, false, null],
    ];
    for (const r of rows) await db.query(`INSERT INTO pending_orders (id, content, status, run_id, created_by_id, is_deleted, mine_hidden, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,'x')`, r);
    const N = mount(now, db), O = mount(old, db);
    const owner = { id: 1, role: 'admin', position: '대표' }, adm = { id: 7, role: 'admin', position: '과장' }, staff = { id: 3, role: 'staff', position: '사원' }, admNoPos = { id: 7, role: 'admin' }, fakeOwner = { id: 3, role: 'staff', position: '대표' };
    const J = x => JSON.stringify(x);

    console.log('① 기본 목록(include_hidden 없음)');
    const o1 = await N(owner), a1 = await N(adm), s1 = await N(staff);
    ok(J(o1.ids) === J([1, 2, 3, 4, 5, 6, 7, 8, 12]), '대표 = 모두의 지시(내린 줄 포함 · 시험 번호·중간 요청·지운 줄 제외)', o1.ids);
    ok(J(a1.ids) === J([3, 4]), '관리자(대표 아님) = 본인 것만 · 본인이 내린 줄 제외', a1.ids);
    ok(J(s1.ids) === J([6, 7]), '직원 = 본인 것만 · 본인이 내린 줄 제외', s1.ids);
    ok(J((await O(adm)).ids) === J([1, 2, 3, 4, 5, 6, 7, 8, 12]), `종전(${OLD}) = 관리자에게 남의 지시가 다 왔음(고친 까닭 재현)`);
    ok(J((await O(owner)).ids) === J(o1.ids), '대표 결과 = 종전과 같음');

    console.log('② include_hidden=true');
    const q = { include_hidden: 'true' };
    const o2 = await N(owner, q), a2 = await N(adm, q), s2 = await N(staff, q);
    ok(J(o2.ids) === J([1, 2, 3, 4, 5, 6, 7, 8, 12, 13]) && J((await O(owner, q)).ids) === J(o2.ids), '대표 = 전부 · 종전과 같음', o2.ids);
    ok(J(a2.ids) === J([3, 4]) && J(s2.ids) === J([6, 7, 13]), '관리자·직원 = 본인 것만(내린 줄 제외)', [a2.ids, s2.ids]);
    ok(![...a1.ids, ...a2.ids].some(id => [1, 2, 6, 7, 8, 12, 13].includes(id)) && ![...s1.ids, ...s2.ids].some(id => [1, 2, 3, 4, 5, 12].includes(id)), '남의 지시·작성자 없는 옛 지시가 한 줄도 안 옴');

    console.log('③ 가장자리');
    ok(J((await N(admNoPos)).ids) === J([3, 4]), '직함 칸이 없는 관리자 = 본인 것만');
    ok(J((await N(fakeOwner)).ids) === J([6, 7]), '직함만 「대표」인 직원 계정 = 본인 것만(role admin 이어야 대표)');
    ok(J((await N({ id: 990001, role: 'staff' })).ids) === J([11]), '시험 번호 계정 = 자기 시험 지시만(#638 그대로)');
    ok((await N(adm, { limit: '1' })).ids.length === 1 && o1.code === 200, 'limit 동작·200');
    ok(Object.keys(a1.raw.orders[0]).join() === Object.keys((await O(owner)).raw.orders[0]).join(), '돌려주는 칸 = 종전과 같음', Object.keys(a1.raw.orders[0]));

    console.log('④ 글자 대조');
    const fn = cut(now, A, B), fo = cut(old, A, B);
    const L1 = "        // #1435(대표 12/12 「나만 보게 막아 줘」): 모두의 지시는 대표만 — 관리자라도 대표가 아니면 본인 것만 · 본인이 내 목록에서 내린 줄(mine_hidden)도 뺌 = desk/orders 와 같은 기준(#561)\n";
    const back = fn.split(L1).join('').replace('const onlyMine = !isOwnerUser(req.user);', "const onlyMine = req.user.role !== 'admin';").replace("'AND o.created_by_id = $1 AND COALESCE(o.mine_hidden, false) = false'", "'AND o.created_by_id = $1'");
    ok(back === fo, '그 route = 종전 + 조건 2곳·주석 1줄(그 밖 0글자)');
    ok(now.split(fn).join('') === old.split(fo).join(''), `server.js 나머지 = ${OLD} 과 글자까지 같음(다른 길·POST·창구 길 무접촉)`);
    console.log(`결과 ${pass}/${pass + fail}${fail ? ' — 실패 ' + fail : ' — 전부 통과'}`);
    process.exit(fail ? 1 : 0);
})().catch(e => { console.error('검증 중단:', e); process.exit(1); });
