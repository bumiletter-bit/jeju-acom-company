// #1355 검증 — 창구 조회 도우미 q.js(여러 SQL 한 번에) + 새 kb.js(문서 절째 꺼내기) · 실DB·네트워크 0
//   ① q.js 무회귀: 고치기 전 q.js(git HEAD~ 의 #498 판 원문 = 아래 OLD_SRC 를 git 에서 읽음)와 새 q.js 를 같은 모래상자(가짜 require·pool·console·process)로 돌려
//      한 문장 꼴(성공·WITH·300행 자름·쓰기 거절·두 문장 거절·빈 값·--cols·--file·DB 오류·따옴표 없이 친 SQL)의 출력·오류 글·종료 코드가 글자까지 같은지
//   ② 여러 문장: 머리 줄·문장마다 따로 읽기 전용 트랜잭션·한 문장 실패해도 나머지·모두 실패 = 종료 1·20문장 상한·--file 나누기(따옴표·$$·주석 안 ; 안 나눔)
//   ③ kb.js: 절 범위(같은 깊이·얕은 머리 전까지 · ``` 안 # 무시)·찾는 순서·여러 절 목록·상한 자르기·--list·없음
//   실행: node scripts/verify-1355-q-kb.js
'use strict';
const fs = require('fs'), path = require('path'), cp = require('child_process');
let pass = 0, fail = 0; const ok = (c, m, d) => { c ? pass++ : fail++; console.log((c ? '  ✅ ' : '  ❌ ') + m + (c || d == null ? '' : ' — ' + JSON.stringify(d).slice(0, 600))); };
const ROOT = path.join(__dirname, '..');
const NEW_SRC = fs.readFileSync(path.join(__dirname, 'desk', 'q.js'), 'utf8');
// 고치기 전 판 = q.js 를 마지막으로 바꾼 커밋 중 #1355 가 아닌 것(지금 작업 사본이 아니라 git 에 있는 판)
function oldSrc() {
    const log = cp.execSync('git log --format=%H -- scripts/desk/q.js', { cwd: ROOT, encoding: 'utf8' }).trim().split('\n').filter(Boolean);
    for (const h of log) { const s = cp.execSync(`git show ${h}:scripts/desk/q.js`, { cwd: ROOT, encoding: 'utf8' }); if (!s.includes('#1355')) return s; }
    throw new Error('고치기 전 q.js 를 git 에서 못 찾음');
}
const OLD_SRC = oldSrc();

function fakePool(st) {
    return {
        connect: async () => ({ release: () => { st.released++; }, query: async (q0) => {
            const sql = typeof q0 === 'string' ? q0 : q0.text; if (typeof q0 !== 'string') (st.ext = st.ext || []).push(q0.queryMode || 'simple');
            st.q.push(sql);
            if (/^(BEGIN|SET LOCAL|ROLLBACK)/.test(sql)) return { rows: [] };
            if (/boom/.test(sql)) throw new Error('relation "boom" does not exist');
            if (/big/.test(sql)) { const rows = Array.from({ length: 350 }, (_, i) => ({ n: i, t: '한글' + i })); return { rows, rowCount: 350 }; }
            return { rows: [{ sql: sql.slice(0, 60), 값: '가나다', n: 1, d: null }], rowCount: 1 };
        } }),
        end: async () => { st.ended++; if (st.onEnd) st.onEnd(); },
    };
}
// 같은 모래상자 — 파일 원문을 그대로 돌림(require·process·console 만 바꿈)
function sandbox(src, argv, files) {
    return new Promise(resolve => {
        const st = { q: [], released: 0, ended: 0, out: [], err: [], code: null };
        const pool = fakePool(st), mod = {};
        const fakeFs = { readFileSync: (f) => { if (!(f in (files || {}))) throw new Error('ENOENT ' + f); return files[f]; } };
        const req = (m) => m === './_db' ? { pool } : m === 'fs' ? fakeFs : require(m);
        req.main = mod;
        const proc = { argv: ['node', 'q.js', ...argv], exit: (c) => { st.code = c; finish(); } };
        const con = { log: (...x) => st.out.push(x.join(' ')), error: (...x) => st.err.push(x.join(' ')) };
        let done = false; const finish = () => { if (done) return; done = true; setTimeout(() => resolve(st), 5); };
        st.onEnd = () => setTimeout(() => { if (st.code == null) st.code = 0; finish(); }, 20);
        try { new Function('require', 'process', 'console', 'module', 'exports', '__dirname', src)(req, proc, con, mod, {}, path.join(ROOT, 'scripts', 'desk')); }
        catch (e) { st.err.push('THROW ' + e.message); st.code = 'throw'; finish(); }
        setTimeout(() => { if (!done) { st.code = st.code == null ? 'timeout' : st.code; finish(); } }, 3000);
    });
}
const same = (a, b) => JSON.stringify([a.out, a.err, a.code]) === JSON.stringify([b.out, b.err, b.code]);

(async () => {
    console.log('① q.js 한 문장 꼴 = 고치기 전과 글자까지 같음');
    const FILES = { 'one.sql': 'SELECT 1 AS a;\n', 'bad.sql': 'SELECT 1; -- 끝\n', 'upd.sql': 'UPDATE x SET a=1' };
    const CASES = [
        ['SELECT 성공', ['SELECT id, name FROM bot_products LIMIT 3']],
        ['WITH 성공', ['WITH a AS (SELECT 1) SELECT * FROM a']],
        ['끝 ; 지움', ['SELECT 1;']],
        ['300행 자름', ['SELECT * FROM big']],
        ['쓰기 거절', ['UPDATE bot_products SET price = 1']],
        ['두 문장 거절', ['SELECT 1; SELECT 2']],
        ['빈 값', []],
        ['--cols', ['--cols', 'pricing']],
        ['--cols 이름 틀림', ['--cols', 'a;b']],
        ['--file 한 문장', ['--file', 'one.sql']],
        ['--file 문장 + 주석 = 거절', ['--file', 'bad.sql']],
        ['--file 쓰기', ['--file', 'upd.sql']],
        ['--file 없음', ['--file', 'nope.sql']],
        ['DB 오류', ['SELECT * FROM boom']],
        ['따옴표 없이 친 SQL(인자 여럿 이음)', ['SELECT', 'id', 'FROM', 'pricing', 'WHERE', 'id', '=', '1']],
        ['소문자 select', ['select 1']],
        ['인자 둘인데 둘째가 SELECT 아님 = 종전처럼 이음', ['SELECT a', 'FROM t']],
    ];
    for (const [name, argv] of CASES) {
        const o = await sandbox(OLD_SRC, argv, FILES), n = await sandbox(NEW_SRC, argv, FILES);
        ok(same(o, n) && o.code !== 'timeout' && o.code !== 'throw', `${name} (종료 ${o.code})`, { old: [o.out.join('|').slice(0, 200), o.err, o.code], new: [n.out.join('|').slice(0, 200), n.err, n.code] });
    }
    {
        const o = await sandbox(OLD_SRC, ['SELECT 1'], FILES), n = await sandbox(NEW_SRC, ['SELECT 1'], FILES);
        ok(JSON.stringify(o.q) === JSON.stringify(n.q) && n.q[0] === 'BEGIN READ ONLY' && /statement_timeout = '20s'/.test(n.q[1]) && n.q[n.q.length - 1] === 'ROLLBACK' && n.released === 1 && n.ended === 1, '한 문장 = DB 에 보내는 순서도 같음(읽기 전용 · 20초 · ROLLBACK · 반납 · 끝)', n.q);
    }
    console.log('② 여러 문장 한 번에');
    {
        const n = await sandbox(NEW_SRC, ['SELECT 1 AS a', 'SELECT * FROM boom', 'WITH b AS (SELECT 2) SELECT * FROM b'], FILES);
        const heads = n.out.filter(l => /^=== \[\d\/3\]/.test(l));
        ok(heads.length === 3 && /^=== \[1\/3\] SELECT 1 AS a$/.test(n.out[0]) && JSON.parse(n.out[1]).rows === 1 && n.out[2].startsWith('=== [2/3]') && /^ERR relation "boom"/.test(n.out[3]) && JSON.parse(n.out[5]).rows === 1 && n.code === 0, '세 문장 = 머리 줄 3 · 실패 1개는 ERR 줄 · 나머지 답 · 종료 0', n.out.map(x => x.slice(0, 50)));
        ok(n.q.filter(x => x === 'BEGIN READ ONLY').length === 3 && n.q.filter(x => x === 'ROLLBACK').length === 3 && n.released === 1, '문장마다 따로 읽기 전용 트랜잭션(실패한 문장이 뒤를 막지 않음)', n.q);
        const n2 = await sandbox(NEW_SRC, ['SELECT * FROM boom', 'SELECT x FROM boom'], FILES);
        ok(n2.code === 1 && /2문장 모두 실패/.test(n2.err.join()), '모두 실패 = 종료 1', [n2.out, n2.err]);
        const n3 = await sandbox(NEW_SRC, ['SELECT 1', 'SELECT big FROM big'], FILES);
        ok(JSON.parse(n3.out[3]).rows === 300 && JSON.parse(n3.out[3]).cut === true, '여러 문장도 문장마다 300행 상한');
        const n4 = await sandbox(NEW_SRC, Array.from({ length: 21 }, () => 'SELECT 1'), FILES);
        ok(n4.code === 1 && /20문장까지/.test(n4.err.join()) && !n4.q.length, '21문장 = 거절 · DB 0');
        const F2 = { 'm.sql': "SELECT 'a;b' AS t;\n-- 주석 ; 안 나눔\nSELECT $$x;y$$ AS u;\n/* 주석 */ WITH z AS (SELECT 1) SELECT * FROM z;\n" };
        const n5 = await sandbox(NEW_SRC, ['--file', 'm.sql'], F2);
        ok(n5.out.filter(l => l.startsWith('=== [')).length === 3 && n5.code === 0 && n5.out.filter(l => /^ERR 한 번에 한 문장만/.test(l)).length === 2 && n5.q.some(q => /WITH z AS/.test(q)) && !n5.q.some(q => /a;b|x;y/.test(q)), '--file 여러 문장 = 따옴표·$$·주석 안 ; 로는 안 나눔(3문장) · 조각에 ; 가 남으면 그 조각만 거절(종전 한 문장 규칙)', [n5.out.filter(l => l.startsWith('===') || l.startsWith('ERR')), n5.q.filter(q => !/^(BEGIN|SET|ROLLBACK)/.test(q))]);
        // #1355 워커1 점검 = 이름 안 $ 를 달러 따옴표로 보면 COMMIT 을 끼운 두 문장이 한 조각으로 통과 → 확장 질의 + 조각 ; 거절 · DB 에 안 감
        for (const [name, argv] of [
            ['a$$; COMMIT; UPDATE …; b$$', ['SELECT 1 AS a$$; COMMIT; UPDATE bot_products SET price = 1; SELECT 1 AS b$$', 'SELECT 2']],
            ['$tag$ 꼴', ['SELECT x$t$; COMMIT; DELETE FROM t; SELECT $t$', 'SELECT 2']],
            ['따옴표 안 숨김', ["SELECT 'a'; COMMIT; UPDATE t SET a = 1; SELECT 'b'", 'SELECT 2']],
            ['주석 뒤 숨김', ['SELECT 1 /* x */; COMMIT; UPDATE t SET a = 1', 'SELECT 2']],
        ]) {
            const n = await sandbox(NEW_SRC, argv, FILES);
            ok(!n.q.some(q => /COMMIT|UPDATE|DELETE/.test(q)) && n.out.some(l => /^ERR 한 번에 한 문장만/.test(l)) && n.q.includes('SELECT 2'), `막이: ${name} = 그 조각 거절 · DB 에 안 감 · 다른 문장은 답`, [n.out.filter(l => /^(===|ERR)/.test(l)), n.q]);
        }
        const nX = await sandbox(NEW_SRC, ['SELECT 1', 'SELECT 2'], FILES);
        ok((nX.ext || []).length === 2 && nX.ext.every(m => m === 'extended'), '여러 문장 꼴 질의 = 확장 질의(queryMode extended) · 한 문장 꼴은 종전 그대로(위 무회귀)', nX.ext);
        const Q = require(path.join(__dirname, 'desk', 'q.js'));
        ok(JSON.stringify(Q.splitSql("SELECT 'it''s;' ; SELECT \"a;b\" FROM t")) === JSON.stringify(["SELECT 'it''s;'", 'SELECT "a;b" FROM t']) && Q.splitSql('SELECT 1; -- 끝').length === 1, 'splitSql = 따옴표 두 번 꼴·" 이름·끝 주석');
        ok((() => { try { Q.run; return true; } catch (e) { return false; } })() && Q.parseArgs(['SELECT 1', 'select 2']).multi === true && Q.parseArgs(['SELECT', '1']).multi === false && Q.parseArgs(['SELECT 1']).multi === false, '여러 문장 꼴 = 모든 인자가 SELECT/WITH 로 시작할 때만');
    }
    console.log('③ kb.js');
    {
        const KB = require(path.join(__dirname, 'desk', 'kb.js'));
        const DOC = ['# 업무지식', '머리글', '## 1. 정산', '정산 글 즉시할인', '### 1-1. 중간발주', '중간발주 글', '```', '## 코드 안 머리(무시)', '```', '중간발주 끝', '## 2. 가격', '가격 글', '### 네이버 상품 고치기', '즉시할인 즉시할인 바꾸기', '### 쿠팡 상품 고치기', '쿠팡 글', '## 3. 쿠폰', '쿠폰 글'].join('\n');
        const DESK = ['# 창구', '## 보고만 · 테스트', '반영 안 함'].join('\n');
        const rf = f => ({ '업무지식.md': DOC, 'CLAUDE.md': DESK })[f];
        const S = KB.sections(DOC, '업무지식.md');
        const mid = S.find(s => s.title === '1-1. 중간발주');
        ok(S.length === 7 && !S.some(s => /코드 안/.test(s.title)) && /중간발주 끝/.test(mid.body) && !/2\. 가격/.test(mid.body), '절 = 다음 같은·얕은 머리 전까지 · ``` 안 # 무시', S.map(s => s.title));
        const r1 = KB.show('1-1. 중간발주', { readFile: rf });
        ok(r1.ok && r1.best.title === '1-1. 중간발주' && /\[업무지식\.md:5~10\]/.test(r1.text) && /중간발주 끝/.test(r1.text), '제목 그대로 = 그 절 통째(파일:줄)', r1.text);
        const r2 = KB.show('즉시할인', { readFile: rf });
        ok(r2.ok && r2.best.title === '네이버 상품 고치기' && /걸린 절 2개/.test(r2.text), '본문 낱말 = 자기 글에 많이 나온 작은 절이 먼저(큰 묶음 절 통째 X) · 걸린 절 목록', r2.text.slice(0, 300));
        const r3 = KB.show('보고만', { readFile: rf });
        ok(r3.ok && r3.best.file === 'CLAUDE.md', '창구 CLAUDE.md 도 찾음');
        const r4 = KB.show('가격', { readFile: rf, max: 1000 });
        ok(r4.ok && r4.best.title === '2. 가격' && /쿠팡 상품 고치기/.test(r4.text), '「2. 가격」 = 그 아래 작은 절까지 통째');
        const BIG = '# 큰\n## 큰 절\n' + 'ㄱ'.repeat(20000) + '\n### 작은 절 하나\n글';
        const r5 = KB.show('큰 절', { readFile: f => f === '업무지식.md' ? BIG : '', max: 12000 });
        ok(r5.ok && /앞 12,000자까지/.test(r5.text) && /작은 절 하나/.test(r5.text) && r5.text.length < 12600, '상한 넘으면 앞 12,000자 + 안의 작은 절 제목', r5.text.slice(-200));
        const r6 = KB.show('', { readFile: rf, list: true });
        ok(r6.ok && /^kb:1 # 업무지식/.test(r6.text) && /desk:2 {3}## 보고만/.test(r6.text) && /\(\d+자\)/.test(r6.text), '--list = 줄 번호 · 깊이 · 글자 수', r6.text.split('\n').slice(0, 3));
        const r7 = KB.show('없는낱말zz', { readFile: rf });
        ok(!r7.ok && /걸린 절이 없어요/.test(r7.text), '없음 = 안내 · 실패');
        const r8 = KB.show('네이버 상품', { readFile: rf, file: 'desk' });
        ok(!r8.ok, '--file desk = 창구 문서만');
        const real = KB.show('중간발주');
        ok(real.ok && /중간발주/.test(real.best.title), '실제 업무지식.md 에서 「중간발주」 절 찾음(읽기만)', real.best);
        const src = fs.readFileSync(path.join(__dirname, 'desk', 'kb.js'), 'utf8');
        ok(!/writeFile|appendFile|unlink|pool|fetch\(/.test(src), 'kb.js = 쓰기·DB·네트워크 없음');
    }
    console.log(`\n결과 ${pass}/${pass + fail}`);
    process.exit(fail ? 1 : 0);
})().catch(e => { console.error('검증 중단:', e); process.exit(1); });
