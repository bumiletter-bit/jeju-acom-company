// #1431 검증 — 알림 발송 이력 속도: 곁표 미리 뽑기(= ANY) · [더 보기] 총 건수 다시 안 세기 · 기본 기간 30일 · 덮는 색인 4개
//   🔴 실DB·실서버·바깥 호출 0 · DB = 이 PC 메모리 PGlite · 가짜 이름·번호만 · 서버 기동 0
//   server.js 의 GET /api/agent-office/notify-logs 실처리기를 떼어 지금 판과 910 판(c871f10 = 고치기 전)을 같은 자료로 돌려 응답(줄·순서·total·offset·limit)을 대조
//   실행: PGLITE_DIR=<@electric-sql/pglite 가 깔린 폴더> node scripts/verify-1431-nlog-speed.js   (안 주면 ~/.akkome/pglite)
'use strict';
const fs = require('fs'), path = require('path'), os = require('os'), { execSync } = require('child_process');
const ROOT = path.join(__dirname, '..');
const PGDIR = process.env.PGLITE_DIR || path.join(os.homedir(), '.akkome', 'pglite');
if (!fs.existsSync(path.join(PGDIR, 'node_modules', '@electric-sql', 'pglite'))) { console.log('PGLITE_DIR 필요 — ' + PGDIR); process.exit(2); }
const { PGlite } = require(path.join(PGDIR, 'node_modules', '@electric-sql', 'pglite'));
let pass = 0, fail = 0; const ok = (c, m, d) => { c ? pass++ : fail++; console.log((c ? '  ✅ ' : '  ❌ ') + m + (c || d == null ? '' : ' — ' + JSON.stringify(d).slice(0, 500))); };
const J = x => JSON.stringify(x);
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8').replace(/\r\n/g, '\n');
const svNow = read('server.js');
const sv910 = execSync('git show c871f10:server.js', { cwd: ROOT, maxBuffer: 64 * 1024 * 1024 }).toString('utf8').replace(/\r\n/g, '\n');   // 고치기 전(= 실서버 910)

(async () => {
    const db = new PGlite();
    const pre = await db.query(`SELECT count(*)::int n FROM information_schema.tables WHERE table_name IN ('kakao_notify_log','lms_guide_log','notify_who')`);
    if (pre.rows[0].n !== 0) throw new Error('빈 메모리 DB 가 아니에요 — 멈춤');
    await db.exec(`
      CREATE TABLE kakao_notify_log (id SERIAL PRIMARY KEY, order_key VARCHAR(50) UNIQUE, product_name TEXT, receiver_masked VARCHAR(20), message TEXT, mode VARCHAR(20), status VARCHAR(30), error TEXT,
        confirm_status VARCHAR(20), confirm_error TEXT, confirmed_at TIMESTAMP, created_at TIMESTAMP DEFAULT NOW(), resend_count INT DEFAULT 0, deleted_at TIMESTAMP, backfill BOOLEAN DEFAULT FALSE, order_at TIMESTAMP, cp_name VARCHAR(50), cp_tel VARCHAR(30));
      CREATE TABLE lms_guide_log (id SERIAL PRIMARY KEY, order_key VARCHAR(50) UNIQUE, product_name TEXT, receiver_masked VARCHAR(20), message TEXT, mode VARCHAR(20), status VARCHAR(30), error TEXT,
        created_at TIMESTAMP DEFAULT NOW(), resend_count INT DEFAULT 0, order_at TIMESTAMP, cp_name VARCHAR(50), cp_tel VARCHAR(30));
      CREATE TABLE notify_who (order_key VARCHAR(50) PRIMARY KEY, buyer_name VARCHAR(50), recv_name VARCHAR(50), recv_masked VARCHAR(20), created_at TIMESTAMP DEFAULT NOW());
      CREATE TABLE phone_view_log (viewed_date DATE, user_id INT, actor_name TEXT, view_count INT, last_at TIMESTAMP, UNIQUE (viewed_date, user_id));`);
    // 가짜 자료 60줄: 주문안내만·둘 다·발송안내만·지운 줄·쿠팡·자사몰·보류 · 나이 0~80일(30일·90일 경계 양쪽) · 같은 시각 줄(정렬 타이브레이커)
    const NAMES = ['가나다', '가나라', '마바사', '아자차', '카타파'];
    for (let i = 0; i < 60; i++) {
        const key = (i % 7 === 3 ? 'cp:' : i % 7 === 5 ? 'c24:' : '') + String(2026121100000000 + i);
        const age = `NOW() - interval '${(i * 37) % 81} days' - interval '${i % 5} hours'`;
        const hasK = i % 6 !== 4, hasL = i % 3 !== 1 || !hasK;
        const tel = '010****' + String(1000 + (i * 7) % 40).padStart(4, '0');
        if (hasK) await db.query(`INSERT INTO kakao_notify_log (order_key, product_name, receiver_masked, mode, status, confirm_status, created_at, deleted_at, cp_name) VALUES ($1,$2,$3,'real',$4,$5, ${age}, ${i === 12 ? 'NOW()' : 'NULL'}, $6)`,
            [key, i % 4 === 0 ? '타이벡감귤 3kg' : '황금향 5kg', tel, i % 9 === 2 ? 'hold-0809' : (i % 11 === 6 ? 'failed' : 'sent'), i % 9 === 2 ? 'manual-needed' : 'confirmed', key.startsWith('cp:') ? '쿠팡' + NAMES[i % 5] : null]);
        if (hasL) await db.query(`INSERT INTO lms_guide_log (order_key, product_name, receiver_masked, mode, status, created_at) VALUES ($1,$2,$3,'real','sent', ${age} + interval '3 hours')`, [key, '황금향 5kg', tel]);
        if (i % 4 !== 1) await db.query(`INSERT INTO notify_who (order_key, buyer_name, recv_name, recv_masked) VALUES ($1,$2,$3,$4)`, [key, NAMES[i % 5], i % 2 ? NAMES[(i + 2) % 5] : null, i % 2 ? '050****' + String(3300 + (i % 6)).padStart(4, '0') : null]);
    }
    await db.query(`UPDATE kakao_notify_log SET created_at = (SELECT created_at FROM kakao_notify_log WHERE id = 1) WHERE id IN (2, 8)`);   // 같은 시각 줄
    const cnt = (await db.query(`SELECT (SELECT count(*)::int FROM kakao_notify_log) k, (SELECT count(*)::int FROM lms_guide_log) l, (SELECT count(*)::int FROM notify_who) w`)).rows[0];
    if (!(cnt.k > 40 && cnt.l > 30 && cnt.w > 40)) throw new Error('가짜 자료가 덜 들어감 ' + J(cnt));

    let sqls = [];
    const pool = { query: async (sql, params) => { sqls.push(String(sql)); const r = await db.query(sql, params || []); return { rows: r.rows || [], rowCount: (r.rows || []).length }; } };
    const handlerOf = (sv, days, preMax) => {
        const a = sv.indexOf("app.get('/api/agent-office/notify-logs',"), b = sv.indexOf('\napp.', a + 10);
        if (a < 0 || b < 0) throw new Error('처리기를 못 찾음');
        return new Function('pool', 'nlogFetchTels', '_telCache', 'nlogFmtTel', 'NLOG_DEFAULT_DAYS', 'handleAdminErr', 'authMiddleware', 'NLOG_WHO_PRE_MAX',
            'let H; const app = { get: (p, mw, fn) => { H = fn; } };\n' + sv.slice(a, b) + '\nreturn H;')(pool, async () => { }, new Map(), t => String(t), days, (res, e) => { throw e; }, null, preMax);
    };
    const run = async (H, query) => { sqls = []; let body = null; await H({ query: { fast: '1', ...query }, user: { id: 1, name: 't' } }, { json(b) { body = b; }, status() { return this; } }); return { body, sqls: sqls.slice() }; };
    const slim = b => b && { keys: b.rows.map(r => r.order_key), total: b.total, offset: b.offset, limit: b.limit, days: b.default_days, cols: b.rows[0] ? Object.keys(b.rows[0]).sort() : [], first: b.rows[0] ? J(b.rows[0]) : null };
    const kst = off => new Date(Date.now() + 9 * 3600 * 1000 + off * 86400000).toISOString().slice(0, 10);
    const R7 = { from: kst(-7), to: kst(0) }, R60 = { from: kst(-60), to: kst(0) };
    // 같은 기본 기간(90)으로 맞춰 지금 판 ↔ 910 판 대조(기본 기간만 다르게 한 ⓒ 는 따로 봄)
    const HN = handlerOf(svNow, 90, 5000), H9 = handlerOf(sv910, 90, undefined), HSMALL = handlerOf(svNow, 90, 1);

    console.log('① 곁표 미리 뽑기 = 910(EXISTS)과 같은 결과');
    for (const q of ['가나', '가나다', '마바사', '카타파', '쿠팡', '황금향', '타이벡', '없는이름', '3301', '3303', '1007', '050-0000-3302', '01000001014', '0100', '%', '_']) {
        for (const [nm, extra] of [['7일', R7], ['60일', R60], ['기간 없음', {}], ['기간 없음·실패·보류만', { filter: 'issue' }], ['60일·쿠팡만', { ...R60, ch: 'cp' }]]) {
            const a = await run(HN, { q, ...extra }), h = await run(H9, { q, ...extra });
            ok(a.body && h.body && J(slim(a.body)) === J(slim(h.body)), `「${q}」 · ${nm} (${a.body ? a.body.total : '-'}줄)`, { now: slim(a.body), old: slim(h.body) });
        }
    }
    let r = await run(HN, { q: '가나', ...R60 });
    ok(r.sqls.some(s => /FROM notify_who w WHERE .*LIMIT 5001/.test(s)) && r.sqls.some(s => /k\.order_key = ANY\(\$\d+::text\[\]\) OR l\.order_key = ANY/.test(s)) && !r.sqls.some(s => /EXISTS \(SELECT 1 FROM notify_who/.test(s)) && r.body.total > 3, '이름 검색 = 곁표를 먼저 1번 읽고 본 조회는 = ANY(EXISTS 없음)', r.sqls.map(s => s.slice(0, 90)));
    r = await run(HN, { q: '3301' });
    ok(r.sqls.some(s => /= ANY\(\$\d+::text\[\]\)/.test(s)) && !r.sqls.some(s => /EXISTS \(SELECT 1 FROM notify_who/.test(s)), '번호 검색(뒤 4자리)도 같은 꼴');
    r = await run(HN, { ...R60 });
    ok(!r.sqls.some(s => /notify_who/.test(s)), '검색어가 없으면 곁표를 안 읽음(첫 화면 조회 수 그대로)');

    console.log('② 상한을 넘으면 종전 EXISTS 로(결과 같음)');
    for (const [q, extra] of [['가나', R60], ['가나', {}], ['3301', R60], ['3301', {}]]) {
        const a = await run(HSMALL, { q, ...extra }), h = await run(H9, { q, ...extra });
        ok(J(slim(a.body)) === J(slim(h.body)) && a.sqls.some(s => /EXISTS \(SELECT 1 FROM notify_who/.test(s)) && !a.sqls.some(s => /= ANY\(\$\d+::text\[\]\)/.test(s)), `상한 1 · 「${q}」${extra.from ? ' · 60일' : ' · 기간 없음'} = EXISTS 꼴 · 결과 같음`, { now: slim(a.body), old: slim(h.body) });
    }
    r = await run(HSMALL, { q: '없는이름', ...R60 });
    ok(r.body.total === 0 && r.sqls.some(s => /= ANY/.test(s)), '상한 안(0건)이면 = ANY(빈 배열 = 0건)');
    { const boomPool = { query: async (sql, params) => { if (/FROM notify_who w WHERE/.test(sql) && /LIMIT 5001/.test(sql)) throw new Error('시험용 실패'); return pool.query(sql, params); } };
      const a0 = svNow.indexOf("app.get('/api/agent-office/notify-logs',"), b0 = svNow.indexOf('\napp.', a0 + 10);
      const HB = new Function('pool', 'nlogFetchTels', '_telCache', 'nlogFmtTel', 'NLOG_DEFAULT_DAYS', 'handleAdminErr', 'authMiddleware', 'NLOG_WHO_PRE_MAX', 'let H; const app = { get: (p, mw, fn) => { H = fn; } };\n' + svNow.slice(a0, b0) + '\nreturn H;')(boomPool, async () => { }, new Map(), t => String(t), 90, (res, e) => { throw e; }, null, 5000);
      const a = await run(HB, { q: '가나', ...R60 }), h = await run(H9, { q: '가나', ...R60 });
      ok(J(slim(a.body)) === J(slim(h.body)), '미리 뽑기가 실패해도 종전 EXISTS 로 답함(결과 같음)', { now: slim(a.body), old: slim(h.body) }); }

    console.log('③ [더 보기] = 총 건수 다시 안 셈');
    for (const [nm, extra] of [['60일', R60], ['기간 없음', {}], ['60일·이름', { ...R60, q: '가나' }], ['기간 없음·이름', { q: '가나' }]]) {
        const p1 = await run(HN, { ...extra, limit: 5 }), o1 = await run(H9, { ...extra, limit: 5 });
        const p2 = await run(HN, { ...extra, limit: 5, offset: 5, total: String(p1.body.total) }), o2 = await run(H9, { ...extra, limit: 5, offset: 5 });
        const counted = p2.sqls.some(s => /count\(\*\) OVER \(\)|SELECT count\(\*\) n FROM|SELECT \(SELECT count\(\*\) FROM kakao_notify_log k LEFT JOIN/.test(s));
        ok(J(slim(p1.body)) === J(slim(o1.body)) && J(slim(p2.body)) === J(slim(o2.body)) && !counted && p2.body.total === p1.body.total && p1.body.total > 5, `${nm}: 첫 쪽·둘째 쪽 응답 = 910 과 같음 · 둘째 쪽은 세는 문장 0`, { p2: slim(p2.body), o2: slim(o2.body), counted });
        const p2b = await run(HN, { ...extra, limit: 5, offset: 5 });
        ok(J(slim(p2b.body)) === J(slim(o2.body)) && p2b.sqls.some(s => /count\(\*\)/.test(s)), `${nm}: total 인자 없는 옛 화면 = 종전대로 셈`, slim(p2b.body));
    }
    r = await run(HN, { ...R60, limit: 5, offset: 0, total: '999' });
    const r0 = await run(H9, { ...R60, limit: 5 });
    ok(r.body.total === r0.body.total && r.body.total !== 999, '첫 쪽(offset 0)은 total 인자를 무시하고 셈');
    for (const bad of ['abc', '-3', '0', '1e5', '12;DROP']) { r = await run(HN, { ...R60, limit: 5, offset: 5, total: bad }); ok(r.body.total === r0.body.total, `이상한 total 인자 「${bad}」 = 무시하고 셈`, r.body.total); }
    r = await run(HN, { ...R60, limit: 5, offset: 5000, total: String(r0.body.total) });
    ok(r.body.rows.length === 0 && r.body.total === r0.body.total, '끝을 넘긴 쪽 = 0줄 · total 은 받은 값 그대로');

    console.log('④ 기본 기간 30일');
    ok(/\nconst NLOG_DEFAULT_DAYS = 30;/.test(svNow) && /\nconst NLOG_DEFAULT_DAYS = 90;/.test(sv910), '서버 상수 90 → 30');
    const H30 = handlerOf(svNow, 30, 5000);
    const d30 = await run(H30, {}), d90 = await run(HN, {}), all = await run(H30, { all: '1' }), all9 = await run(H9, { all: '1' }), rg = await run(H30, R60), rg9 = await run(H9, R60);
    const in30 = (await db.query(`SELECT count(*)::int n FROM kakao_notify_log k FULL OUTER JOIN lms_guide_log l ON k.order_key = l.order_key WHERE (k.id IS NULL OR k.deleted_at IS NULL) AND COALESCE(k.created_at, l.created_at) > NOW() - interval '30 days'`)).rows[0].n;
    ok(d30.body.default_days === 30 && d30.body.total === in30 && d30.body.total < d90.body.total, `기간 없음 = 최근 30일만(${d30.body.total}줄 · 90일이면 ${d90.body.total}줄) · default_days 30`, { d30: d30.body.total, in30 });
    ok(J(slim(all.body)) === J(slim(all9.body)) && all.body.default_days === 0, 'all=1 = 전체 그대로(910 과 같음)');
    ok(J(slim(rg.body)) === J(slim(rg9.body)) && rg.body.default_days === 0, '날짜를 고른 조회 = 기본 기간과 무관(910 과 같음)');
    const html = read('public/index.html'), appjs = read('public/app.js');
    ok(/id="notify-log-range-note"[^>]*>최근 30일 기록이에요/.test(html) && !/notify-log-range-note"[^>]*>최근 90일/.test(html), '화면 안내 글 「최근 30일 기록이에요」');
    ok(appjs.includes("if (append && notifyLogShown > 0 && notifyLogTotal > 0) qs.push('total=' + notifyLogTotal);") && appjs.includes("note.textContent = '최근 ' + days + '일 기록이에요"), '화면: 더 보기 때만 total 을 같이 보냄 · 안내 글은 서버 값(days)으로');

    console.log('⑤ 덮는 색인 4개(initDB 실문장)');
    const idx = svNow.match(/`CREATE INDEX IF NOT EXISTS idx_(knl|lgl)_[a-z_]+_1431 ON [^`]+`/g) || [];
    ok(idx.length === 4, 'initDB 에 #1431 색인 문장 4개', idx.length);
    let idxErr = null; try { for (let n = 0; n < 2; n++) for (const s of idx) await db.exec(s.slice(1, -1)); } catch (e) { idxErr = e.message; }
    const made = (await db.query(`SELECT indexname FROM pg_indexes WHERE indexname LIKE '%_1431' ORDER BY 1`)).rows.map(x => x.indexname);
    ok(!idxErr && J(made) === J(['idx_knl_created_cov_1431', 'idx_knl_okey_cov_1431', 'idx_lgl_created_cov_1431', 'idx_lgl_okey_cov_1431']), '네 문장 실행됨 · 두 번 돌려도 됨 · 이름 = 총괄이 실DB 에 만드는 것과 같음', { idxErr, made });
    const block = svNow.slice(svNow.indexOf('idx_kakao_notify_log_kstday_1394 ON'), svNow.indexOf('idx_lgl_okey_cov_1431') + 200);
    ok(!/CONCURRENTLY/.test(idx.join('')) && /catch/.test(svNow.slice(svNow.indexOf('idx_lgl_okey_cov_1431'), svNow.indexOf('idx_lgl_okey_cov_1431') + 600)) && block.length > 0, '색인 만들기 실패가 기동을 막지 않게 기존 #1412 묶음(try/catch) 안');
    // 색인을 만든 뒤에도 결과가 같은지 한 번 더
    for (const [nm, q] of [['60일', { ...R60 }], ['60일·이름', { ...R60, q: '가나' }], ['기간 없음·번호', { q: '3301' }]]) { const a = await run(HN, q), h = await run(H9, q); ok(J(slim(a.body)) === J(slim(h.body)), `색인 뒤 ${nm} = 910 과 같음`); }

    console.log('⑥ #1431-2 날짜 안 고른 조회(기본 30일)를 두 갈래 길로 — 옛 길(FULL OUTER JOIN)과 응답 전체가 같음');
    // 경계 줄: 30일 전 ±10분 · k 는 밖인데 l 은 안(기준 = k) · l 만 있는 줄 경계 · order_at 은 새것인데 created_at 은 옛것(기준 = created_at) · 지운 k + 새 l · KST 자정 앞뒤
    const B = (n) => 'b' + String(2026990000000000 + n);
    const insK = (key, at, extra) => db.query(`INSERT INTO kakao_notify_log (order_key, product_name, receiver_masked, mode, status, confirm_status, created_at, deleted_at, order_at) VALUES ($1,'경계귤 3kg','010****7777','real','sent','confirmed', ${at}, ${(extra && extra.del) ? 'NOW()' : 'NULL'}, ${(extra && extra.oat) || 'NULL'})`, [key]);
    const insL = (key, at) => db.query(`INSERT INTO lms_guide_log (order_key, product_name, receiver_masked, mode, status, created_at) VALUES ($1,'경계귤 3kg','010****7777','real','sent', ${at})`, [key]);
    const D30 = `NOW() - interval '30 days'`;
    await insK(B(1), `${D30} + interval '10 minutes'`);                                   // 안
    await insK(B(2), `${D30} - interval '10 minutes'`);                                   // 밖
    await insK(B(3), `${D30} - interval '1 hour'`); await insL(B(3), `${D30} + interval '2 hours'`);   // k 밖 · l 안 → 밖(기준 k)
    await insK(B(4), `${D30} + interval '1 hour'`); await insL(B(4), `${D30} + interval '5 hours'`);   // 둘 다 안
    await insL(B(5), `${D30} + interval '10 minutes'`);                                   // l 만 · 안
    await insL(B(6), `${D30} - interval '10 minutes'`);                                   // l 만 · 밖
    await insK(B(7), `${D30} - interval '3 days'`, { oat: `NOW() - interval '1 day'` });  // order_at 새것 · created_at 옛것 → 밖
    await insK(B(8), `${D30} + interval '3 days'`, { oat: `NOW() - interval '50 days'` }); // order_at 옛것 · created_at 안 → 안
    await insK(B(9), `NOW() - interval '2 days'`, { del: 1 }); await insL(B(9), `NOW() - interval '1 day'`);   // 지운 k + 새 l → 안 보임
    await insK(B(10), `((NOW() AT TIME ZONE 'Asia/Seoul')::date - interval '30 days' - interval '9 hours' + interval '5 minutes')`);   // KST 30일 전 자정 바로 뒤
    await insK(B(11), `((NOW() AT TIME ZONE 'Asia/Seoul')::date - interval '30 days' - interval '9 hours' - interval '5 minutes')`);   // KST 30일 전 자정 바로 앞
    await insK(B(12), `((NOW() AT TIME ZONE 'Asia/Seoul')::date - interval '29 days' - interval '9 hours' - interval '5 minutes')`);
    for (const n of [1, 4, 5, 8]) await db.query(`INSERT INTO notify_who (order_key, buyer_name, recv_name, recv_masked) VALUES ($1,'경계손님','경계받는분','050****8801')`, [B(n)]);
    const HOLD = handlerOf(svNow.split('if (!useRange && !defaultDays) {').join('if (!useRange) {'), 30, 5000);   // 지금 판에서 갈래 조건만 되돌린 것 = 고치기 직전 미커밋 판(30일 옛 길)
    const H9_30 = handlerOf(sv910, 30, undefined);                                                                 // 910 처리기에 기본 30일만 넣은 것(옛 길 · EXISTS)
    ok(svNow.split('if (!useRange && !defaultDays) {').length === 2 && !/\n\s*if \(!useRange\) \{\n\s*const whereSql/.test(svNow), '서버: 갈래 조건이 한 곳 · 「기간 없는 all=1 만」 옛 길');
    const whole = b => b && J({ rows: b.rows, summary: b.summary, total: b.total, offset: b.offset, limit: b.limit, default_days: b.default_days, keys: Object.keys(b).sort() });
    const CASES = [['검색어 없음', {}], ['실패·보류만', { filter: 'issue' }], ['발송안내 전만', { filter: 'pending' }], ['쿠팡만', { ch: 'cp' }], ['네이버만', { ch: 'naver' }], ['자사몰만', { ch: 'c24' }], ['쿠폰', { ch: 'coupon' }],
        ['이름', { q: '가나' }], ['이름(경계)', { q: '경계손님' }], ['받는 분 이름', { q: '경계받는분' }], ['품목', { q: '경계귤' }], ['뒤 4자리', { q: '7777' }], ['뒤 4자리(곁표)', { q: '8801' }], ['번호 전체', { q: '010-0000-7777' }], ['안심번호', { q: '050-0000-8801' }],
        ['이름·실패·보류', { q: '가나', filter: 'issue' }], ['이름·쿠팡', { q: '쿠팡', ch: 'cp' }], ['없는 이름', { q: '없는이름' }], ['fast 아님', { fast: '0' }]];
    for (const [nm, extra] of CASES) {
        const a = await run(H30, extra), o = await run(HOLD, extra), h = await run(H9_30, extra);
        ok(a.body && whole(a.body) === whole(o.body) && whole(a.body) === whole(h.body) && a.body.default_days === 30, `기본 30일 · ${nm} (${a.body ? a.body.total : '-'}줄) = 옛 길·910 과 줄·순서·total·summary·칸 같음`, { now: slim(a.body), old: slim(o.body), h910: slim(h.body) });
    }
    { const a = await run(H30, {}); const ks = a.body.rows.map(x => x.order_key);
      const want = { in: [B(1), B(4), B(5), B(8), B(12)], out: [B(2), B(3), B(6), B(7), B(9)] };
      ok(want.in.every(k => ks.includes(k)) && want.out.every(k => !ks.includes(k)), '경계 줄: 30일 전 +10분 안·−10분 밖 · 기준 = created_at(주문안내 우선 · order_at 아님) · 지운 줄 안 보임', { in: want.in.map(k => ks.includes(k)), out: want.out.map(k => ks.includes(k)) });
      const o = await run(HOLD, {}); const oks = o.body.rows.map(x => x.order_key);
      ok(ks.includes(B(10)) === oks.includes(B(10)) && ks.includes(B(11)) === oks.includes(B(11)), 'KST 자정 앞뒤 줄 = 옛 길과 같은 판정(경계는 날짜가 아니라 지금 시각 − 30일 그대로)', { now: [ks.includes(B(10)), ks.includes(B(11))], old: [oks.includes(B(10)), oks.includes(B(11))] });
      ok(!a.sqls.some(s => /FULL OUTER JOIN/.test(s)) && a.sqls.some(s => /UNION ALL/.test(s) && /k\.created_at > NOW\(\) - interval '30 days'/.test(s) && /l\.created_at > NOW\(\) - interval '30 days'/.test(s)) && !a.sqls.some(s => /SELECT count\(\*\) n FROM/.test(s)), '기본 30일 = 두 갈래 길(FULL OUTER JOIN 0 · 따로 세는 문장 0 · 표마다 created_at 조건)', a.sqls.map(s => s.slice(0, 80)));
      ok(o.sqls.some(s => /FULL OUTER JOIN/.test(s)), '(대조용 옛 길은 FULL OUTER JOIN 인 것 확인)'); }
    { const a = await run(H30, { all: '1' }), o = await run(HOLD, { all: '1' }), h = await run(H9_30, { all: '1' });
      ok(whole(a.body) === whole(o.body) && whole(a.body) === whole(h.body) && a.body.default_days === 0 && a.sqls.filter(s => /FULL OUTER JOIN/.test(s)).length === 2 && !a.sqls.some(s => /UNION ALL/.test(s)), 'all=1 = 종전 길 그대로(FULL OUTER JOIN 2문장 · 응답 같음)');
      const aq = await run(H30, { all: '1', q: '가나' }), oq = await run(H9_30, { all: '1', q: '가나' });
      ok(whole(aq.body) === whole(oq.body) && aq.sqls.some(s => /FULL OUTER JOIN/.test(s)), 'all=1 + 이름 = 종전 길 · 910 과 같음');
      const rg2 = await run(H30, R7), rg2o = await run(HOLD, R7);
      ok(whole(rg2.body) === whole(rg2o.body) && rg2.body.default_days === 0, '날짜 고른 조회 = 그대로'); }
    for (const [nm, extra] of [['검색어 없음', {}], ['이름', { q: '가나' }], ['실패·보류만', { filter: 'issue' }], ['쿠팡만', { ch: 'cp' }]]) {
        const p1 = await run(H30, { ...extra, limit: 4 }), q1 = await run(HOLD, { ...extra, limit: 4 });
        let same = whole(p1.body) === whole(q1.body), seen = p1.body.rows.map(x => x.order_key), counted = false;
        for (let off = 4; off < p1.body.total + 4 && off < 60; off += 4) {
            const p = await run(H30, { ...extra, limit: 4, offset: off, total: String(p1.body.total) }), q = await run(HOLD, { ...extra, limit: 4, offset: off, total: String(q1.body.total) }), pn = await run(H30, { ...extra, limit: 4, offset: off });
            same = same && whole(p.body) === whole(q.body) && whole(pn.body) === whole(p.body); seen = seen.concat(p.body.rows.map(x => x.order_key));
            counted = counted || p.sqls.some(s => /count\(\*\) OVER \(\)|SELECT count\(\*\) n FROM|SELECT \(SELECT count\(\*\) FROM kakao_notify_log k LEFT JOIN/.test(s));
        }
        const full = await run(H30, { ...extra, limit: 100 });
        ok(same && !counted && J(seen) === J(full.body.rows.map(x => x.order_key).slice(0, seen.length)) && seen.length === Math.min(full.body.total, seen.length) && new Set(seen).size === seen.length, `기본 30일 · ${nm} [더 보기] 4줄씩 끝까지 = 옛 길과 쪽마다 같음 · 겹침·빠짐 0 · total 인자 있으면 안 셈·없으면 셈(값 같음)`, { same, counted, n: seen.length, total: full.body.total });
    }
    { const e = await run(H30, { limit: 4, offset: 9000 }), eo = await run(HOLD, { limit: 4, offset: 9000 });
      ok(whole(e.body) === whole(eo.body) && e.body.rows.length === 0 && e.body.total > 0, '끝을 넘긴 쪽(total 인자 없음) = 0줄 · total 은 옛 길과 같은 값', { now: e.body.total, old: eo.body.total }); }
    ok(/기본 90일 때 판단/.test(svNow) && !/날짜를 안 고른 조회\(최근 90일 · all=1\)는 거의 전 줄이라/.test(svNow), '처리기 주석: 「색인이 느림」은 90일 때 판단이었다고 고쳐 적음');

    await db.close();
    console.log(`결과 ${pass}/${pass + fail}`);
    process.exit(fail ? 1 : 0);
})().catch(e => { console.error('ERR', e && e.stack || e); process.exit(1); });
