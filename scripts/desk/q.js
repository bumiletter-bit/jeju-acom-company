// #498 창구용 조회 도우미 — 읽기 전용 SQL 한 번에(스크립트를 새로 쓰느라 드는 시간을 줄인다)
// 사용: node scripts/desk/q.js "SELECT ..."          (한 문장 · SELECT / WITH 만)
//       node scripts/desk/q.js --file 조회.sql
//       node scripts/desk/q.js --cols 테이블이름      (컬럼 이름·형 보기)
//       #1355 여러 개 한 번에(턴 하나로): node scripts/desk/q.js "SELECT …" "WITH …" "SELECT …"   (인자마다 한 문장 · 모든 인자가 SELECT/WITH 로 시작할 때만)
//             또는 --file 묶음.sql(문장을 ; 로 나눔 · 따옴표·$$ 안의 ; 와 -- 주석은 안 나눔)
//             출력 = 문장마다 머리 줄 「=== [i/n] 문장 앞부분」 + 종전과 같은 JSON(또는 「ERR …」) · 한 문장이 실패해도 나머지는 답 · 하나라도 답하면 종료 0
// 읽기 전용 트랜잭션으로 돌아 값을 바꾸는 문장은 DB가 거절한다. 300행까지만 내준다(문장마다).
// 한 문장(종전 꼴) 출력·오류 글은 종전과 글자까지 같다(검증 scripts/verify-1355-q-kb.js).
const fs = require('fs');
const LEAD = /^(select|with)\b/i;

// SQL 묶음을 ; 로 나눔 — '…'·"…"·$tag$…$tag$ 안과 -- 줄 주석·/* */ 안의 ; 는 그대로
function splitSql(src) {
    const s = String(src || ''), out = []; let cur = '', i = 0;
    while (i < s.length) {
        const ch = s[i], two = s.slice(i, i + 2);
        if (two === '--') { const j = s.indexOf('\n', i); const e = j < 0 ? s.length : j; cur += s.slice(i, e); i = e; continue; }
        if (two === '/*') { const j = s.indexOf('*/', i + 2); const e = j < 0 ? s.length : j + 2; cur += s.slice(i, e); i = e; continue; }
        if (ch === "'" || ch === '"') { let j = i + 1; while (j < s.length) { if (s[j] === ch) { if (s[j + 1] === ch) { j += 2; continue; } break; } j++; } cur += s.slice(i, j + 1); i = j + 1; continue; }
        if (ch === '$' && !(i > 0 && /[A-Za-z0-9_$\u0080-￿]/.test(s[i - 1]))) { const m = /^\$[A-Za-z_]*\$/.exec(s.slice(i)); if (m) { const j = s.indexOf(m[0], i + m[0].length); const e = j < 0 ? s.length : j + m[0].length; cur += s.slice(i, e); i = e; continue; } }
        if (ch === ';') { out.push(cur); cur = ''; i++; continue; }
        cur += ch; i++;
    }
    out.push(cur);
    return out.map(x => x.trim()).filter(x => x && !/^(--[^\n]*\n?\s*|\/\*[\s\S]*?\*\/\s*)*$/.test(x));
}
// 인자 → 문장 목록 · multi = 여러 개 꼴인지(종전 한 문장 꼴은 false = 출력도 종전 그대로)
function parseArgs(a, readFile) {
    if (a[0] === '--cols') {
        if (!/^[a-z_][a-z0-9_]*$/i.test(a[1] || '')) throw new Error('테이블 이름을 적어 주세요');
        return { multi: false, sqls: [`SELECT column_name, data_type FROM information_schema.columns WHERE table_name = '${a[1]}' ORDER BY ordinal_position`] };
    }
    if (a[0] === '--file') {
        const src = (readFile || (f => fs.readFileSync(f, 'utf8')))(a[1]);
        const parts = splitSql(src);
        if (parts.length >= 2) return { multi: true, sqls: parts };
        return { multi: false, sqls: [src] };
    }
    if (a.length >= 2 && a.every(x => LEAD.test(String(x).trim()))) return { multi: true, sqls: a.map(String) };   // 인자마다 한 문장(따옴표로 묶어 줌)
    return { multi: false, sqls: [a.join(' ')] };   // 종전 = 인자를 이어 한 문장(따옴표 없이 친 SQL 도 그대로)
}
function clean(sql) {
    sql = String(sql || '').trim().replace(/;\s*$/, '');
    if (!sql) throw new Error('사용: q.js "SELECT ..."');
    if (!LEAD.test(sql)) throw new Error('조회(SELECT·WITH)만 됩니다 — 값을 바꾸는 일은 이 도구로 하지 않습니다');
    if (sql.includes(';')) throw new Error('한 번에 한 문장만 됩니다');
    return sql;
}
// 여러 문장 꼴의 한 문장 — 따옴표·$$ 안의 ; 는 괜찮고(나누기와 같은 규칙) 앞 주석은 건너 SELECT/WITH 를 봄
function cleanMulti(sql) {
    const parts = splitSql(sql);
    if (!parts.length) throw new Error('빈 문장');
    if (parts.length > 1) throw new Error('한 번에 한 문장만 됩니다');
    const body = parts[0].replace(/^(\s*(--[^\n]*(\n|$)|\/\*[\s\S]*?\*\/))+\s*/, '');
    if (!LEAD.test(body)) throw new Error('조회(SELECT·WITH)만 됩니다 — 값을 바꾸는 일은 이 도구로 하지 않습니다');
    if (parts[0].includes(';')) throw new Error('한 번에 한 문장만 됩니다');   // 종전 한 문장 규칙과 같게 — 따옴표·이름 안 ; 도 거절(나누기 판정이 틀려도 두 문장이 못 들어가게)
    return parts[0];
}
// #1454 대표만 보는 표(owner_pages)는 이 도구로 읽지 않는다 — 이름이 든 문장 + 글자를 이어 붙여 돌아갈 수 있는 함수(query_to_xml 등 · U& 이름)도 거절
const OWNER_DENY = /owner[\s"_]*pages|query_to_xml|table_to_xml|schema_to_xml|database_to_xml|cursor_to_xml|ts_stat|ts_rewrite|dblink|U&\s*["']/i;   // 글자로 받은 질의를 대신 돌리는 함수들(xml 계열 · ts_stat · ts_rewrite · dblink)
function ownerDeny(sql) { if (OWNER_DENY.test(String(sql || ''))) throw new Error('이 조회는 창구에서 할 수 없어요 — 대표만 보는 자료입니다(대표 화면에서 직접 보세요)'); }
async function runOne(c, sql) {
    ownerDeny(sql);
    await c.query('BEGIN READ ONLY');
    try {
        await c.query(`SET LOCAL statement_timeout = '20s'`);
        const r = await c.query({ text: sql, queryMode: 'extended' });   // 확장 질의 = PG 가 한 질의에 문장 여러 개를 거절(node-pg 8 query.js requiresPreparation · values 빈 배열로는 단순 질의가 됨)
        const rows = r.rows.slice(0, 300);
        return JSON.stringify({ rows: rows.length, total: r.rowCount, cut: r.rowCount > rows.length, data: rows }, null, 1);
    } finally { try { await c.query('ROLLBACK'); } catch (e) { /* 무시 */ } }
}
// 돌리기 → 종료 코드 · io = { pool, log, err, readFile }
async function run(argv, io) {
    const { pool, log, err } = io;
    let P;
    try { P = parseArgs(argv, io.readFile); } catch (e) { err('ERR', e.message); return 1; }
    if (!P.multi) {   // 종전 한 문장 — 순서·글자 그대로
        let sql; try { sql = clean(P.sqls[0]); ownerDeny(sql); } catch (e) { err('ERR', e.message); return 1; }   // #1454 한 문장 꼴도 거절(934 에서는 여러 문장 꼴만 막혀 있었음)
        const c = await pool.connect();
        try {
            await c.query('BEGIN READ ONLY');
            await c.query(`SET LOCAL statement_timeout = '20s'`);
            const r = await c.query(sql);
            const rows = r.rows.slice(0, 300);
            log(JSON.stringify({ rows: rows.length, total: r.rowCount, cut: r.rowCount > rows.length, data: rows }, null, 1));
        } catch (e) { err('ERR', e.message); return 1; }
        finally { try { await c.query('ROLLBACK'); } catch (e) { /* 무시 */ } c.release(); }
        return 0;
    }
    const n = P.sqls.length; let okN = 0;
    if (n > 20) { err('ERR', '한 번에 20문장까지예요'); return 1; }
    const c = await pool.connect();
    try {
        for (let i = 0; i < n; i++) {
            const head = String(P.sqls[i]).trim().replace(/\s+/g, ' ').slice(0, 120);
            log(`=== [${i + 1}/${n}] ${head}`);
            try { log(await runOne(c, cleanMulti(P.sqls[i]))); okN++; }
            catch (e) { log('ERR ' + e.message); }
        }
    } finally { c.release(); }
    if (!okN) { err('ERR', `${n}문장 모두 실패`); return 1; }
    return 0;
}
module.exports = { splitSql, parseArgs, clean, run, ownerDeny };

if (require.main === module) {
    const { pool } = require('./_db');
    run(process.argv.slice(2), { pool, log: (...x) => console.log(...x), err: (...x) => console.error(...x) })
        .then(async code => { try { await pool.end(); } catch (_) { } if (code) process.exit(code); })
        .catch(async e => { console.error('ERR', e.message); try { await pool.end(); } catch (_) { } process.exit(1); });
}
