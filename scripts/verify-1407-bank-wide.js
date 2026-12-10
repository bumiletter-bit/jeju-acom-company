// #1407 검증 — 통장 짝 판 후보(tax-invoices.js GET /:id/bank-candidates): 찾기 칸(q)이 있으면 기간 = min(작성일이 든 해 1/1, 작성일 −120일) ~ 작성일 +120일
//   찾기 없음 = 종전(기본 −10~+70 · 넓힘 −31~+120) 그대로
//   DB = 이 PC 메모리 안 Postgres(pglite) · 자료 = 전부 가짜 · 실DB·실클로브 0 · 쓰기는 메모리 DB 에만
//   실행: PGLITE_DIR=<@electric-sql/pglite 가 깔린 폴더> node scripts/verify-1407-bank-wide.js   (포트 = PORT1407 또는 3462 · TZ=UTC 로도 돌릴 것)
'use strict';
const path = require('path'), http = require('http');
const ROOT = path.join(__dirname, '..');
let pass = 0, failN = 0;
const ok = (c, name, extra) => { if (c) { pass++; console.log('  ✅', name); } else { failN++; console.log('  ❌', name, extra !== undefined ? JSON.stringify(extra).slice(0, 700) : ''); } };
const PGL = process.env.PGLITE_DIR;
if (!PGL) { console.log('PGLITE_DIR 가 없어요 — npm i @electric-sql/pglite 한 폴더를 주세요'); process.exit(2); }
const { PGlite } = require(path.join(PGL, 'node_modules', '@electric-sql', 'pglite'));
const express = require(path.join(ROOT, 'node_modules', 'express'));
const TI = require(path.join(ROOT, 'tax-invoices.js'));
const SEMI = require(path.join(ROOT, 'agents', '세미.js'));
const PORT = Number(process.env.PORT1407) || 3462;

function mkPool(db) {
    const conv = (v) => (v && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Date) && !(v instanceof Uint8Array)) ? JSON.stringify(v) : v;
    const pool = { async query(sql, p = []) { const r = await db.query(sql, p.map(conv)); return { rows: r.rows, rowCount: r.affectedRows != null ? r.affectedRows : r.rows.length }; } };
    pool.connect = async () => ({ query: pool.query, release() { } });
    return pool;
}

(async () => {
    const db = new PGlite();
    await db.exec(`CREATE TABLE agent_office_config (key TEXT PRIMARY KEY, value JSONB, updated_at TIMESTAMP DEFAULT NOW());
        CREATE TABLE settlements (id SERIAL PRIMARY KEY, date DATE, partner VARCHAR(50), amount NUMERIC DEFAULT 0, items JSONB DEFAULT '[]');
        CREATE TABLE pricing (id SERIAL PRIMARY KEY, partner VARCHAR(50), start_date DATE, end_date DATE, items JSONB);
        CREATE TABLE product_mappings (partner TEXT, sales_name TEXT, pricing_name TEXT);
        CREATE TABLE cj_carryover (id SERIAL PRIMARY KEY, month VARCHAR(7) UNIQUE, amount INTEGER DEFAULT 0);
        CREATE TABLE audit_logs (id SERIAL PRIMARY KEY, action TEXT, target_type TEXT, target_id INTEGER, changes JSONB, source TEXT, actor_id INTEGER, actor_name TEXT);
        CREATE TABLE card_transactions (id SERIAL PRIMARY KEY, transaction_date DATE, merchant_name TEXT, amount NUMERIC, category TEXT, memo TEXT, card_name TEXT, created_by INTEGER, expense_report_id INTEGER, is_processed BOOLEAN DEFAULT false);
        CREATE TABLE expense_reports (id SERIAL PRIMARY KEY, title VARCHAR(200), applicant_id INTEGER, total_amount INTEGER DEFAULT 0, purpose TEXT, items JSONB DEFAULT '[]', status VARCHAR(20) DEFAULT 'pending', manager_id INTEGER, ceo_id INTEGER, use_date DATE, created_at TIMESTAMP DEFAULT NOW());`);
    const pool = mkPool(db);
    await TI.ensureTable(pool);
    const app = express(); app.use(express.json());
    const auth = (req, res, next) => { req.user = { id: 1, name: '대표', username: 'owner', role: 'admin' }; next(); };
    TI.mount(app, { pool, authMiddleware: auth, adminOnly: (q, s, n) => n(), writeAudit: async () => { }, matchItemToPricing: () => undefined, fetchSettlements: SEMI._fetchSettlements, skipInit: true });
    const srv = http.createServer(app); await new Promise(r => srv.listen(PORT, r));
    const call = async (url) => { const r = await fetch(`http://localhost:${PORT}${url}`); let j = null; try { j = await r.json(); } catch (_) { } return { s: r.status, j }; };
    const cand = (id, q, wide) => call(`/api/tax-invoices/${id}/bank-candidates` + ((q || wide) ? '?' + [q ? 'q=' + encodeURIComponent(q) : '', wide ? 'wide=1' : ''].filter(Boolean).join('&') : ''));
    let seq = 700000;
    const tx = async (day, dir, amount, desc) => (await db.query(`INSERT INTO bank_transactions (clobe_tx_id, account_last4, bank_name, tx_at, tx_day, direction, amount, tx_type, description)
        VALUES ($1, '0000', '가짜', ($2 || ' 10:00:00')::timestamp, $2::date, $3, $4, '가짜', $5) RETURNING id`, [++seq, day, dir, amount, desc])).rows[0].id;
    const inv = async (ap, day, total, party, dir) => (await db.query(`INSERT INTO tax_invoices (supplier, approval_no, issue_date, total_amount, supply_amount, vat_amount, dedup_key, direction, party_name, read_status)
        VALUES ('other', $1, $2::date, $3, $3, 0, $4, $5, $6, 'read') RETURNING id`, [ap, day, total, 'v1407:' + ap, dir || null, party])).rows[0].id;
    const days = (r) => (r.j.candidates || []).map(c => c.date).sort().join();
    try {
        // 가짜 자료 — 매입 계산서 작성일 3/13 · 합계 39,600,000 · 같은 이름 출금 여러 날
        const A = await inv('1407000000000000000000a1', '2026-03-13', 39600000, '가짜건설');
        const T = {};
        for (const [k, d, dir, amt, memo] of [
            ['early', '2025-11-12', 'out', 19800000, '박가짜'],   // 하한(11/13) 하루 앞 = 안 나옴
            ['lo', '2025-11-13', 'out', 19800000, '박가짜'],      // 하한 그날
            ['jan', '2026-01-29', 'out', 19800000, '박가짜'],
            ['feb', '2026-02-12', 'out', 19800000, '박가짜'],
            ['in', '2026-02-12', 'in', 19800000, '박가짜'],       // 입금 = 매입 후보 아님
            ['other', '2026-01-23', 'out', 20000000, '다른사람-보증금'],
            ['mar', '2026-03-10', 'out', 5000, '수수료'],
            ['jun', '2026-06-15', 'out', 12000000, '박가짜'],
            ['hi', '2026-07-11', 'out', 9000000, '박가짜'],       // 상한 그날
            ['late', '2026-07-12', 'out', 9000000, '박가짜'],     // 상한 하루 뒤
        ]) T[k] = await tx(d, dir, amt, memo);

        console.log('① 찾기 없음 = 종전 기간');
        let r = await cand(A);
        ok(r.s === 200 && r.j.window.from === '2026-03-03' && r.j.window.to === '2026-05-22' && r.j.window.wide === false && days(r) === '2026-03-10', '기본 = 작성일 −10 ~ +70(3/3 ~ 5/22) · 그 안 출금만', r.j && { w: r.j.window, d: days(r) });
        r = await cand(A, '', true);
        ok(r.j.window.from === '2026-02-10' && r.j.window.to === '2026-07-11' && r.j.window.wide === true && days(r) === '2026-02-12,2026-03-10,2026-06-15,2026-07-11', '넓힘 = −31 ~ +120(2/10 ~ 7/11) · 1/29 는 안 나옴(종전 그대로)', r.j && { w: r.j.window, d: days(r) });

        console.log('② 찾기 있음 = 그 해 1/1(또는 −120일) ~ +120일');
        r = await cand(A, '박가짜');
        ok(r.s === 200 && r.j.window.from === '2025-11-13' && r.j.window.to === '2026-07-11', '기간 = 2025-11-13(−120일이 1/1 보다 이름) ~ 2026-07-11', r.j && r.j.window);
        ok(days(r) === '2025-11-13,2026-01-29,2026-02-12,2026-06-15,2026-07-11', '이름 찾기 = 1/29·2/12 둘 다 나옴 · 하한 그날·상한 그날 포함 · 하루 밖·입금·다른 이름 빠짐', days(r));
        const top = r.j.candidates.map(c => c.amount);
        ok(top.join() === '19800000,19800000,19800000,12000000,9000000' && r.j.candidates[0].tx_id === T.jan && r.j.candidates[1].tx_id === T.feb && r.j.candidates[2].tx_id === T.lo && r.j.split.tx_ids.join() === [T.jan, T.feb].join(), '정렬 = (#1407-3) 합계와 맞는 조 1/29·2/12 가 날짜순 맨 위 → 남은 후보 11/13 → 금액 가까운 순', r.j.candidates.map(c => [c.date, c.amount]));
        const r2 = await cand(A, '박가짜', true);
        ok(JSON.stringify(r2.j.window.from + r2.j.window.to) === JSON.stringify(r.j.window.from + r.j.window.to) && days(r2) === days(r), '찾기 중엔 넓힘 단추와 무관하게 같은 기간', r2.j && r2.j.window);
        r = await cand(A, '19,800,000');
        ok(days(r) === '2025-11-13,2026-01-29,2026-02-12', '금액 찾기도 같은 기간(1/29 나옴)', days(r));
        r = await cand(A, '   ');
        ok(r.j.window.from === '2026-03-03' && r.j.window.to === '2026-05-22', '빈칸뿐인 찾기 = 찾기 없음(기본 기간)', r.j && r.j.window);

        for (const q of [',', '-.', ' , - ']) { r = await cand(A, q); ok(r.j.window.from === '2026-03-03' && r.j.window.to === '2026-05-22' && r.j.window.search === false && days(r) === '2026-03-10', `정리하면 빈 글이 되는 찾기 「${q}」 = 찾기 없음(기본 기간 · 넓은 기간 전부가 나오지 않음)`, r.j && { w: r.j.window, d: days(r) }); }
        r = await cand(A, '박가짜');
        ok(r.j.window.search === true && r.j.window.can_wide === false, '찾기 중 = search true · can_wide false(넓힘 단추 눌 수 없는 꼴)', r.j && r.j.window);

        console.log('⑥~⑨ 화면에서 고른 기간(pf·pt)');
        const raw = (id, qs) => call(`/api/tax-invoices/${id}/bank-candidates?${qs}`);
        r = await raw(A, 'pf=2026-01-01&pt=2026-12-31');
        ok(r.s === 200 && r.j.window.from === '2026-01-01' && r.j.window.to === '2026-12-31' && r.j.window.page === true && r.j.window.search === false && r.j.window.can_wide === false, '⑥ 화면 기간 1/1~12/31 = 후보 기간 1/1~12/31 · 넓힘 단추는 눌 수 없는 꼴', r.j && r.j.window);
        ok(days(r) === '2026-01-23,2026-01-29,2026-02-12,2026-03-10,2026-06-15,2026-07-11,2026-07-12' && !r.j.candidates.some(c => c.tx_id === T.in), '⑥ 찾기 글 없이 1/29·2/12 둘 다 나옴(출금만 · 전해 줄은 빠짐)', days(r));
        ok(r.j.candidates.slice(0, 3).map(c => c.tx_id).join() === [T.jan, T.feb, T.other].join() && r.j.split.n === 2, '⑥ (#1407-3) 조 1/29·2/12 가 맨 위(더 가까운 금액 20,000,000 줄보다 앞) · 그 뒤는 금액 가까운 순', r.j.candidates.map(c => [c.date, c.amount]));
        r = await cand(A);
        ok(r.j.window.page === false && r.j.window.can_wide === true && r.j.window.from === '2026-03-03' && r.j.window.to === '2026-05-22', '⑦ 화면 기간 없음 = 종전(page false · 넓힘 단추 살아 있음)', r.j && r.j.window);
        r = await raw(A, 'pf=2026-03-10&pt=2026-03-12');
        ok(r.j.window.from === '2026-03-03' && r.j.window.to === '2026-05-22' && r.j.window.page === true && r.j.window.can_wide === true && days(r) === '2026-03-10', '⑧ 화면 기간이 기본보다 좁음 = 기본 기간 안 줄어듦 · 넓힘 단추 살아 있음', r.j && r.j.window);
        r = await raw(A, 'pf=2026-03-10&pt=2026-03-12&wide=1');
        ok(r.j.window.from === '2026-02-10' && r.j.window.to === '2026-07-11', '⑧ 좁은 화면 기간 + 넓힘 = 종전 넓힘 기간', r.j && r.j.window);
        r = await raw(A, 'pf=2026-01-01&pt=2026-04-30');
        ok(r.j.window.from === '2026-01-01' && r.j.window.to === '2026-05-22' && r.j.window.can_wide === true, '한쪽만 더 넓음 = 하한은 화면 · 상한은 기본(합침) · 넓힘은 상한을 더 늘리니 살아 있음', r.j && r.j.window);
        r = await raw(A, 'pf=2026-01-01&pt=2026-12-31&q=' + encodeURIComponent('박가짜'));
        ok(r.j.window.from === '2025-11-13' && r.j.window.to === '2026-12-31' && days(r) === '2025-11-13,2026-01-29,2026-02-12,2026-06-15,2026-07-11,2026-07-12', '화면 기간 + 찾기 = 두 기간을 합침(7/12 도 나옴)', r.j && { w: r.j.window, d: days(r) });
        for (const [qs, why] of [['pf=2026-13-01&pt=2026-12-31', '없는 달'], ['pf=2026-02-30&pt=2026-12-31', '없는 날'], ['pf=2026-12-31&pt=2026-01-01', '거꾸로'], ['pf=2025-01-01&pt=2026-02-06', '400일 넘음'], ['pf=2026-01-01', '한쪽만'], ['pf=abc&pt=%27;drop', '글자'], ['pf=2026-01-01&pf=2026-02-01&pt=2026-12-31', '같은 칸 두 번']]) {
            r = await raw(A, qs);
            ok(r.s === 200 && r.j.window.page === false && r.j.window.from === '2026-03-03' && r.j.window.to === '2026-05-22' && days(r) === '2026-03-10', `⑨ 잘못된 화면 기간(${why}) = 무시 · 기본 기간`, r.j && r.j.window);
        }
        r = await raw(A, 'pf=2025-12-01&pt=2027-01-05');
        ok(r.j.window.page === true && r.j.window.from === '2025-12-01' && r.j.window.to === '2027-01-05', '400일 꼭 맞는 기간 = 받음', r.j && r.j.window);

        console.log('③ 작성일에 따른 하한');
        const B = await inv('1407000000000000000000b1', '2027-01-05', 3000000, '가짜창고');
        const b1 = await tx('2026-09-07', 'out', 3000000, '김선금'), b0 = await tx('2026-09-06', 'out', 3000000, '김선금'), b2 = await tx('2026-12-20', 'out', 3000000, '김선금');
        r = await cand(B, '김선금');
        ok(r.j.window.from === '2026-09-07' && r.j.window.to === '2027-05-05' && r.j.candidates.map(c => c.tx_id).sort().join() === [b1, b2].sort().join(), '1월 초 작성일 = 하한 작성일 −120일(2026-09-07) · 전해 12월 선금 나옴 · 9/6 은 빠짐', r.j && { w: r.j.window, n: r.j.candidates.length, b0 });
        const C = await inv('1407000000000000000000c1', '2026-12-04', 70000, '가짜상회');
        const c1 = await tx('2026-01-01', 'out', 70000, '이연초'), c0 = await tx('2025-12-31', 'out', 70000, '이연초');
        r = await cand(C, '이연초');
        ok(r.j.window.from === '2026-01-01' && r.j.window.to === '2027-04-03' && r.j.candidates.length === 1 && r.j.candidates[0].tx_id === c1, '연말 작성일 = 하한 그 해 1/1 · 전해 12/31 은 빠짐', r.j && { w: r.j.window, n: r.j.candidates.length, c0 });
        r = await cand(C);
        ok(r.j.window.from === '2026-11-24' && r.j.window.to === '2027-02-12', '연말 작성일 · 찾기 없음 = 종전 −10 ~ +70', r.j && r.j.window);

        console.log('④ 매출(입금) 쪽 같은 규칙');
        const S = await inv('1407000000000000000000d1', '2026-03-13', 500000, '가짜매출처', 'sales');
        const s1 = await tx('2026-01-15', 'in', 500000, '최입금'), s2 = await tx('2026-01-15', 'out', 500000, '최입금');
        r = await cand(S);
        ok(r.j.window.from === '2026-03-03' && r.j.window.to === '2026-05-22' && !r.j.candidates.some(c => c.tx_id === s1), '매출 · 찾기 없음 = 종전 기간(1/15 입금 안 나옴)', r.j && r.j.window);
        r = await cand(S, '최입금');
        ok(r.j.invoice.direction === 'sales' && r.j.window.from === '2025-11-13' && r.j.candidates.length === 1 && r.j.candidates[0].tx_id === s1 && r.j.candidates[0].same === true, '매출 · 찾기 = 1/15 입금만 나옴(출금 빠짐)', r.j && { w: r.j.window, c: r.j.candidates.map(c => c.tx_id), s2 });

        console.log('⑩~⑮ 나눠 냄 후보(#1407-3)');
        const yr = (y) => `pf=${y}-01-01&pt=${y}-12-31`;
        const P = await inv('1407000000000000000000e1', '2028-03-13', 39600000, '가짜건설둘');
        const pj = await tx('2028-01-29', 'out', 19800000, '박나눔'), pfb = await tx('2028-02-12', 'out', 19800000, '박나눔');
        for (let i = 0; i < 45; i++) await tx('2028-04-10', 'out', 30000000 + i * 1000, '더가까운줄');
        for (let i = 0; i < 10; i++) await tx('2028-05-10', 'out', 100 + i, '먼줄');
        r = await raw(P, yr(2028));
        ok(r.s === 200 && r.j.candidates.length === 50 && r.j.more === true && r.j.candidates[0].tx_id === pj && r.j.candidates[1].tx_id === pfb && r.j.candidates[0].part === 2 && r.j.candidates[1].part === 2,
            '⑩ 39,600,000 + 19,800,000 두 줄(더 가까운 금액 45줄 뒤) = 두 줄이 맨 위(날짜순) · part 2 · 50줄 상한·more 그대로', r.j && r.j.candidates.slice(0, 3).map(c => [c.date, c.amount, c.part]));
        ok(r.j.split && r.j.split.tx_ids.join() === [pj, pfb].join() && r.j.split.n === 2 && r.j.split.sum === 39600000, '⑩ split = 그 두 줄(n 2 · 합 = 합계)', r.j && r.j.split);
        const rest = r.j.candidates.slice(2);
        ok(rest.every(c => !('part' in c)) && rest.every((c, i) => i === 0 || Math.abs(rest[i - 1].diff) <= Math.abs(c.diff)) && rest.length === 48, '⑩ 나머지 48줄 = 종전 순서(금액 가까운 순) · part 칸 없음', rest.slice(0, 3).map(c => c.amount));
        const R3 = await inv('1407000000000000000000e2', '2029-03-13', 30000, '가짜셋');
        const k3 = []; for (const d of ['2029-03-01', '2029-03-05', '2029-03-09']) k3.push(await tx(d, 'out', 10000, '김셋'));
        const k4 = []; for (const d of ['2029-03-02', '2029-03-03', '2029-03-04', '2029-03-06']) k4.push(await tx(d, 'out', 7500, '이넷'));
        const k5 = await tx('2029-03-07', 'out', 6000, '오분의일');   // 1/5 = 후보 아님
        r = await raw(R3, yr(2029));
        const byId = (i) => r.j.candidates.find(c => c.tx_id === i);
        ok(k3.every(i => byId(i).part === 3) && k4.every(i => byId(i).part === 4) && !('part' in byId(k5)), '⑪ 1/3 = part 3 · 1/4 = part 4 · 1/5 는 후보 아님', r.j.candidates.map(c => [c.amount, c.part]));
        ok(r.j.split && r.j.split.n === 3 && r.j.split.tx_ids.join() === k3.join() && r.j.candidates.slice(0, 3).map(c => c.tx_id).join() === k3.join() && r.j.candidates.slice(3, 7).every(c => c.part === 4), '⑪ 조 = 줄 수 적은 쪽(3줄 · 날짜순 맨 위) · 4줄 조는 알약만(그 뒤)', r.j && { s: r.j.split, top: r.j.candidates.slice(0, 7).map(c => c.tx_id), k3, k4 });
        const S2 = await inv('1407000000000000000000e3', '2030-03-13', 50000, '가짜둘');
        const sa = await tx('2030-03-01', 'out', 25000, '갑돌이'), sb = await tx('2030-03-02', 'out', 25000, '을순이');
        r = await raw(S2, yr(2030));
        ok(byId(sa).part === 2 && byId(sb).part === 2 && !('split' in r.j), '⑫ 1/2 인데 이름이 다른 두 줄 = 알약만 · 조 안내 없음', r.j && { c: r.j.candidates.map(c => [c.memo, c.part]), split: r.j.split });
        const U = await inv('1407000000000000000000e4', '2031-03-13', 80000, '가짜한번');
        const u2a = await tx('2031-03-10', 'out', 40000, '두번냄'), u2b = await tx('2031-03-11', 'out', 40000, '두번냄'), u1 = await tx('2031-06-01', 'out', 80000, '한번에냄');
        r = await raw(U, yr(2031));
        ok(r.j.candidates[0].tx_id === u1 && r.j.candidates[0].same === true && !('part' in r.j.candidates[0]) && r.j.candidates[1].tx_id === u2a && r.j.candidates[2].tx_id === u2b && r.j.split.n === 2, '⑬ 금액 같은 한 줄이 여전히 맨 위 · 조는 그 바로 뒤', r.j && r.j.candidates.map(c => [c.tx_id, c.amount, c.same, c.part]));
        const N = await inv('1407000000000000000000e5', '2028-03-13', 39600001, '가짜없음');
        r = await raw(N, yr(2028));
        const txt = JSON.stringify(r.j);
        ok(!txt.includes('"part"') && !txt.includes('"split"') && r.j.candidates.length === 50 && r.j.candidates.every((c, i) => i === 0 || Math.abs(r.j.candidates[i - 1].diff) <= Math.abs(c.diff))
            && Object.keys(r.j).join() === 'invoice,window,q,groups,candidates,more,match' && Object.keys(r.j.candidates[0]).join() === 'tx_id,date,time,memo,counterparty,account_last4,amount,same,diff,diff_pct,group,name_hit,day_diff,used,used_up',
            '⑭ 나눠 냄 후보 없음(합계 1원 다름) = part·split 칸 없음 · 응답 칸·줄 칸·순서 종전 그대로', { keys: Object.keys(r.j), c0: Object.keys(r.j.candidates[0]) });
        const SS = await inv('1407000000000000000000e6', '2032-03-13', 60000, '가짜매출둘', 'sales');
        const i1 = await tx('2032-03-14', 'in', 30000, '입금나눔'), i2 = await tx('2032-03-20', 'in', 30000, '입금나눔'); await tx('2032-03-15', 'out', 30000, '입금나눔'); await tx('2032-03-16', 'out', 30000, '입금나눔');
        r = await raw(SS, yr(2032));
        ok(r.j.invoice.direction === 'sales' && r.j.candidates.length === 2 && r.j.split && r.j.split.tx_ids.join() === [i1, i2].join() && r.j.candidates.every(c => c.part === 2), '⑮ 매출 = 입금 줄만 같은 규칙(출금 두 줄은 빠짐)', r.j && { c: r.j.candidates.map(c => [c.tx_id, c.part]), s: r.j.split });
        const W = await inv('1407000000000000000000e7', '2033-03-13', 20000, '가짜쓰임'), W0 = await inv('1407000000000000000000e8', '2033-03-12', 10000, '가짜다른장');
        const w1 = await tx('2033-03-10', 'out', 10000, '병나눔'), w2 = await tx('2033-03-11', 'out', 10000, '병나눔');
        await db.query(`INSERT INTO tax_invoice_bank_links (invoice_id, bank_tx_id) VALUES ($1, $2)`, [W0, w1]);
        r = await raw(W, yr(2033));
        ok(byId(w1).used_up === true && !('part' in byId(w1)) && byId(w2).part === 2 && !('split' in r.j), '다른 계산서에 다 쓰인 줄 = 후보 아님 → 남은 한 줄은 알약만 · 조 없음', r.j && r.j.candidates.map(c => [c.tx_id, c.used_up, c.part]));
        const NG = await inv('1407000000000000000000e9', '2034-03-13', -20000, '가짜음수'); await tx('2034-03-10', 'out', 10000, '음수줄');
        r = await raw(NG, yr(2034));
        ok(r.s === 200 && !JSON.stringify(r.j).includes('"part"'), '합계가 0 이하(수정 계산서) = 후보 표식 없음', r.j && r.j.candidates);

        console.log('⑤ 줄 수 상한 그대로');
        for (let i = 0; i < 55; i++) await tx('2026-01-10', 'out', 1000 + i, '많은줄');
        r = await cand(A, '많은줄');
        ok(r.j.candidates.length === 50 && r.j.more === true, '찾기 결과 50줄 상한 · more 표시 그대로', r.j && { n: r.j.candidates.length, more: r.j.more });
        console.log('   TZ =', process.env.TZ || '(기본)');
    } finally {
        srv.close(); await db.close();
    }
    console.log(`결과 ${pass}/${pass + failN}${failN ? ' · 실패 ' + failN : ''}`);
    process.exit(failN ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
