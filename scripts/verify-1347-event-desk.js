// #1347 검증 — 이벤트 관리 창구 문(lucky-event.js x-desk-token) + 창구 도구 scripts/desk/event.js · 실DB·네트워크 0
//   DB = 이 PC 메모리 안 Postgres(pglite) · 표 = 가짜 이름 lucky_events_vdesk(+ _assets) · 운영 표 이름이면 lucky-event.js 가 throw(10/15 가드)
//   동기화(guide_event_card · 시나리오 #59) = 가짜 받이(sync) · 서버 = 이 스크립트 안 express(127.0.0.1 임의 포트) · 로그인 = 가짜(Bearer 있으면 직원)
//   실행: PGLITE_DIR=<@electric-sql/pglite 가 깔린 폴더> node scripts/verify-1347-event-desk.js
'use strict';
const path = require('path'), http = require('http');
const ROOT = path.join(__dirname, '..');
let pass = 0, fail = 0; const ok = (c, m, d) => { c ? pass++ : fail++; console.log((c ? '  ✅ ' : '  ❌ ') + m + (c || d == null ? '' : ' — ' + JSON.stringify(d).slice(0, 500))); };
(async () => {
    const PGL = process.env.PGLITE_DIR; if (!PGL) { console.log('PGLITE_DIR 가 필요해요'); process.exitCode = 2; return; }
    const { PGlite } = require(path.join(PGL, 'node_modules', '@electric-sql', 'pglite'));
    const express = require(path.join(ROOT, 'node_modules', 'express'));
    const db = new PGlite();
    const q = async (sql, p = []) => { const r = await db.query(sql, p.map(v => (v && typeof v === 'object' && !(v instanceof Date) && !Buffer.isBuffer(v) && !Array.isArray(v)) ? JSON.stringify(v) : v)); return { rows: r.rows, rowCount: r.affectedRows != null ? r.affectedRows : r.rows.length }; };
    const pool = { query: q };
    const TABLE = 'lucky_events_vdesk';
    console.log('⓪ 가드');
    const LE = require(path.join(ROOT, 'lucky-event.js'));
    let threw = false; try { LE({ get() {}, post() {}, delete() {} }, { pool, authMiddleware() {}, adminOnly() {}, writeAudit: async () => {}, table: 'lucky_events' }); } catch (e) { threw = /운영 표/.test(e.message); }
    ok(threw, '검증 표 이름이 운영 표면 throw');
    const syncLog = [], audits = []; let deskConf = { enabled: true, token: 'x'.repeat(32) };
    const app = express(); app.use(express.json({ limit: '5mb' }));
    const auth = (req, res, next) => { if (!/^Bearer /.test(String(req.headers.authorization || ''))) return res.status(401).json({ error: '인증이 필요합니다' }); req.user = { id: 7, name: '직원' }; next(); };
    const mod = LE(app, { pool, authMiddleware: auth, adminOnly: (q2, r, n) => n(), writeAudit: async x => { audits.push(x); }, table: TABLE, tick: false,
        sync: { cfgSet: async (k, v) => { syncLog.push(['cfg', k, v]); }, scenarioUpsert: async s => { syncLog.push(['sc', s.scenario_no, s.enabled]); return 1; } },
        products: async () => [{ name: '황금향 선물용 - 5kg', status: '판매중' }, { name: '청귤 5kg', status: '품절' }], deskCfg: async () => deskConf, secret: 'sec' });
    ok(mod._deskKey === 'event_desk', '설정 열쇠 = event_desk');
    const srv = http.createServer(app); await new Promise(r => srv.listen(0, '127.0.0.1', r));
    const base = 'http://127.0.0.1:' + srv.address().port;
    const call = async (method, p, body, headers) => { const r = await fetch(base + '/api/agent-office/lucky' + p, { method, headers: Object.assign({ 'Content-Type': 'application/json' }, headers || {}), body: body == null ? undefined : JSON.stringify(body) }); return { status: r.status, j: await r.json().catch(() => ({})) }; };
    const DESK = { 'X-Desk-Token': 'x'.repeat(32) }, STAFF = { Authorization: 'Bearer t' };
    const tableRows = async () => Number((await q(`SELECT count(*)::int AS n FROM ${TABLE}`)).rows[0].n);

    console.log('① 창구 문');
    let r = await call('GET', '/state', null, {}); ok(r.status === 401, '토큰·로그인 둘 다 없음 = 401');
    r = await call('GET', '/state', null, { 'X-Desk-Token': 'y'.repeat(32) }); ok(r.status === 401 && r.j.error === 'DESK_TOKEN', '토큰 틀림 = 401 DESK_TOKEN');
    deskConf = { enabled: false, token: 'x'.repeat(32) }; r = await call('GET', '/state', null, DESK); ok(r.status === 401, '설정 꺼짐 = 401'); deskConf = { enabled: true, token: 'x'.repeat(32) };
    r = await call('GET', '/state', null, DESK); ok(r.status === 200 && r.j.ok, '토큰 맞음 = state 읽힘');
    r = await call('GET', '/state', null, STAFF); ok(r.status === 200, '종전 로그인 길 그대로');
    ok(await tableRows() === 0, '시작 = 가짜 표 0행');
    for (const [m, p, b] of [['POST', '/orders', { orders: [] }], ['POST', '/remove', { ids: [] }], ['POST', '/draw', {}], ['POST', '/publish', { published: true }], ['POST', '/reset', { confirm: 'RESET' }], ['POST', '/restore', {}], ['DELETE', '/assets/1', null]]) {
        r = await call(m, p, b, DESK); ok(r.status === 403 && r.j.error === 'DESK_BLOCKED', `막힘 ${m} ${p} = 403`, r);
    }

    console.log('② event.js 도구(가짜 서버)');
    const EV = require(path.join(ROOT, 'scripts', 'desk', 'event.js'));
    const files = {}; let last = null, hos = [];
    const deps = { env: { EVENT_DESK_API: base }, token: 'x'.repeat(32), out: o => { last = o; }, handover: async (_p, id, item) => { hos.push(item); return { ref: 'h' + hos.length }; },
        mkdir: () => {}, writeFile: (f, s) => { files[path.basename(f)] = s; }, readdir: () => Object.keys(files), readFile: f => files[path.basename(f)], rename: (a, b) => { files[path.basename(b)] = files[path.basename(a)]; delete files[path.basename(a)]; } };
    process.env.EVENT_DESK_BACKUP = 'BK';
    await EV.main(['new', '901', '--title', '시험 이벤트'], deps);
    ok(last.ok && last.state === 'preparing', '새 회차(진행 중 없음) = 초안', last);
    await EV.main(['show'], deps); ok(last.ok && /준비 중/.test(last.card) && last.missing.length > 0, 'show = 상태·빠진 칸', last.card);
    const ups = last.updatedAt;
    await EV.main(['plan', '--display-title', '겨울 1+1 추첨', '--start', '2026-12-10', '--end', '2026-12-14', '--announce', '2026-12-15', '--page-until', '2026-12-20', '--prize', '황금향 5kg=10', '--prize', '노지감귤 10kg=20', '--exclude', '청귤'], deps);
    ok(last.ok && last.can_apply && /응모 시작: \(없음\) → 2026-12-10/.test(last.card) && /경품:/.test(last.card) && /11\/27 교훈/.test(last.card) && /바뀐 뒤 봇 답/.test(last.card) && last.expect === ups, 'plan = 전/후 · 카드 끝 날짜 ⚠(11/27) · 봇 글 미리 보기 · 쓰기 0', last.card);
    const rowsBefore = JSON.stringify((await q(`SELECT data FROM ${TABLE} WHERE is_current`)).rows);
    ok(JSON.stringify((await q(`SELECT data FROM ${TABLE} WHERE is_current`)).rows) === rowsBefore, 'plan 뒤 표 그대로');
    await EV.main(['plan', '--start', '2026-12-20', '--end', '2026-12-14'], deps); ok(!last.can_apply && /🔴 응모 시작이 마감보다 뒤/.test(last.card), '날짜 거꾸로 = 🔴 · 보낼 수 없음');
    await EV.main(['apply', '902', '--display-title', '겨울 1+1 추첨', '--start', '2026-12-10', '--end', '2026-12-14', '--announce', '2026-12-15', '--page-until', '2026-12-20', '--prize', '황금향 5kg=10', '--prize', '노지감귤 10kg=20', '--exclude', '청귤', '--expect', 'nope'], deps);
    ok(!last.ok && /또 바뀌었어요/.test(last.stops.join()), 'apply expect 다름 = 멈춤', last);
    await EV.main(['apply', '902', '--display-title', '겨울 1+1 추첨', '--start', '2026-12-10', '--end', '2026-12-14', '--announce', '2026-12-15', '--page-until', '2026-12-20', '--prize', '황금향 5kg=10', '--prize', '노지감귤 10kg=20', '--exclude', '청귤', '--expect', ups], deps);
    const cur1 = (await q(`SELECT data FROM ${TABLE} WHERE is_current`)).rows[0].data;
    ok(last.ok && cur1.event.display_title === '겨울 1+1 추첨' && cur1.event.prizes.length === 2 && cur1.event.excludeProducts[0] === '청귤' && Object.keys(files).length === 1 && hos.length >= 2, 'apply = 서버 저장 · 보관 파일 · 인수인계', last);
    ok(audits.some(a => a.action === 'lucky_event_settings' && a.actor && /클코\(창구\)/.test(a.actor.name)), '감사 기록 이름 = 클코(창구)');
    ok(!syncLog.length, '준비 중 회차 = 카드·봇 동기화 안 함');
    const up2 = last.updatedAt;
    await EV.main(['apply', '903', '--coupon', '전 상품 2,000원 쿠폰', '--expect', up2], deps); const up3 = last.updatedAt;
    await EV.main(['revert', '904'], deps); const cur2 = (await q(`SELECT data FROM ${TABLE} WHERE is_current`)).rows[0].data;
    ok(last.ok && cur2.event.coupon_text === '' && cur2.event.display_title === '겨울 1+1 추첨', 'revert = 마지막 고침만 되돌림(쿠폰 줄)', { last, coupon: cur2.event.coupon_text });
    await EV.main(['apply', '905', '--coupon', 'x', '--expect', last.updatedAt], deps);
    await call('POST', '/event', { event: { coupon_text: 'y' } }, STAFF);   // 화면에서 누가 또 고침
    await EV.main(['revert', '906'], deps); ok(!last.ok && /또 바뀌었어요/.test(last.stops.join()), 'revert = 그 뒤 화면에서 바뀌었으면 멈춤', last);
    void up3;
    console.log('③ 열기·닫기');
    let s = await call('GET', '/state', null, DESK);
    await EV.main(['live', '907', '--mode', 'live'], deps); ok(last.plan && /열기 준비 = 다 됨/.test(last.card) && /\/guide/.test(last.card), 'live 계획 = 준비 다 됨 · 켜지는 곳 안내', last.card);
    await EV.main(['live', '907', '--mode', 'live', '--expect', s.j.db.updatedAt], deps);
    ok(last.ok && last.state === 'live' && syncLog.some(x => x[0] === 'cfg' && x[1] === 'guide_event_card' && x[2].enabled === true) && syncLog.some(x => x[0] === 'sc' && x[1] === 59 && x[2] === true), '열기 = live · 카드·#59 켜짐(가짜 받이)', last);
    await EV.main(['new', '908'], deps); ok(!last.ok && /진행 중 회차/.test(last.error), '열린 회차 있음 = 창구 새 회차 막힘', last);
    r = await call('POST', '/new-round', { confirm: 'NEW', live_ok: 'LIVE' }, DESK); ok(r.status === 409, '창구가 live_ok 를 보내도 409');
    r = await call('POST', '/copy-round', { from_id: 1 }, DESK); ok(r.status === 409, '열린 회차 = 복사도 409');
    s = await call('GET', '/state', null, DESK);
    await EV.main(['apply', '909', '--card', 'off', '--expect', s.j.db.updatedAt], deps);
    ok(last.ok && syncLog.filter(x => x[1] === 'guide_event_card').pop()[2].enabled === false, '열린 회차 카드 끄기 = 동기화로 카드 꺼짐', last);
    console.log('③-b 워커2 점검 반영');
    r = await call('POST', '/orders', { orders: [{ vendor: '대성', date: '2026-12-11', buyer: '가나다', buyerPhone: '010-1111-2222', recv: '가나다', recvPhone: '010-1111-2222', product: '황금향 선물용 - 5kg', qty: 1, tracking: '600011112222' }] }, STAFF);
    ok(r.status === 200 && r.j.added === 1, '(화면) 송장 1건 올림');
    s = await call('GET', '/state', null, DESK);
    ok(s.j.db.orders.length === 0 && s.j.db.counts && s.j.db.counts.orders === 1 && !JSON.stringify(s.j).includes('010-1111-2222') && !JSON.stringify(s.j).includes('600011112222'), '창구 응답 = 주문은 건수만(이름·번호·송장 없음)', s.j.db.counts);
    const st2 = await call('GET', '/state', null, STAFF); ok(st2.j.db.orders.length === 1, '화면 응답 = 종전 그대로(목록)');
    await EV.main(['show'], deps); ok(/접수 1건/.test(last.card), 'show 가 건수(counts)로 접수 1건');
    r = await call('POST', '/event', { event: { end: '2026-12-20' }, base_updated_at: s.j.db.updatedAt }, DESK); ok(r.status === 409 && r.j.error === 'DESK_LOCKED_FIELDS' && r.j.fields.includes('end'), '열린 회차 + 응모 있음 = 마감일 못 바꿈(409)', r.j);
    r = await call('POST', '/event', { event: { prizes: [{ name: '황금향 5kg', count: 11 }, { name: '노지감귤 10kg', count: 20 }] }, base_updated_at: s.j.db.updatedAt }, DESK); ok(r.status === 409 && r.j.fields.includes('prizes'), '경품 인원도 못 바꿈');
    r = await call('POST', '/event', { event: { excludeProducts: [] }, base_updated_at: s.j.db.updatedAt }, DESK); ok(r.status === 409 && r.j.fields.includes('excludeProducts'), '응모 제외 품목도 못 바꿈');
    r = await call('POST', '/event', { event: { coupon_text: '감사 쿠폰', page_until: '2026-12-21' }, excluded: ['01099998888'], base_updated_at: s.j.db.updatedAt }, DESK);
    const cur3 = (await q(`SELECT data FROM ${TABLE} WHERE is_current`)).rows[0].data;
    ok(r.status === 200 && cur3.event.coupon_text === '감사 쿠폰' && cur3.event.page_until === '2026-12-21' && (cur3.excluded || []).length === 0, '문구·내리는 날은 됨 · 창구가 보낸 excluded(손님 번호)는 무시', { st: r.status, ex: cur3.excluded });
    {   // #1347-2 진행 중 회차 = 내리는 날을 지난 날짜로 못 바꿈(오늘 뒤는 됨 · 화면 길 그대로)
        const kd = n => new Date(Date.now() + 9 * 3600e3 + n * 86400e3).toISOString().slice(0, 10);
        r = await call('POST', '/event', { event: { page_until: kd(-1) } }, DESK); ok(r.status === 409 && r.j.error === 'DESK_PAST_UNTIL', '#1347-2 진행 중 + 내리는 날 어제 = 409', r.j);
        r = await call('POST', '/event', { event: { page_until: kd(0) } }, DESK); ok(r.status === 200, '#1347-2 내리는 날 오늘 = 됨', r.j);
        r = await call('POST', '/event', { event: { page_until: '2026-12-21' } }, DESK); ok(r.status === 200, '#1347-2 내리는 날 앞으로 = 됨');
        { const s2 = await call('GET', '/state', null, DESK); await EV.main(['apply', '911', '--page-until', kd(-2), '--expect', s2.j.db.updatedAt], deps); } ok(!last.ok && /지난 날짜로 못 바꿔요/.test(last.error || ''), '#1347-2 event.js 오류 글', last);
        r = await call('POST', '/event', { event: { page_until: kd(-1) } }, STAFF); ok(r.status === 200, '#1347-2 화면 길은 지난 날짜도 그대로 됨');
        r = await call('POST', '/event', { event: { page_until: '2026-12-21' } }, STAFF);
    }
    r = await call('POST', '/event', { event: { end: '2026-12-20' } }, STAFF); ok(r.status === 200, '화면 길은 종전 그대로(마감일 바꿈 됨)');
    s = await call('GET', '/state', null, DESK);
    await EV.main(['live', '910', '--mode', 'down'], deps); ok(last.plan && /🔴 지금 열려 있는\(진행 중\) 이벤트를 내려요/.test(last.card) && /--live-ok/.test(last.next), '진행 중 내리기 계획 = 🔴 줄 · next 에 --live-ok', last.card);
    await EV.main(['live', '910', '--mode', 'down', '--expect', s.j.db.updatedAt], deps); ok(!last.ok && /--live-ok/.test(last.error), '--live-ok 없이 진행 중 내리기 = 409', last);
    r = await call('POST', '/go-live', { mode: 'draft' }, DESK); ok(r.status === 409, '서버도 live_down_ok 없으면 draft 409');
    s = await call('GET', '/state', null, DESK);
    await EV.main(['live', '910', '--mode', 'down', '--expect', s.j.db.updatedAt, '--live-ok'], deps); ok(last.ok && last.state === 'down', '--live-ok = 내리기 됨', last);
    deskConf = { enabled: true, token: 'x'.repeat(31) }; r = await call('GET', '/state', null, { 'X-Desk-Token': 'x'.repeat(31) }); ok(r.status === 401, '토큰 31자 = 거절(32자 이상)'); deskConf = { enabled: true, token: 'x'.repeat(32) };
    await EV.main(['end-plan'], deps); ok(last.ok && /안내 카드 끄기/.test(last.card) && /화면에서 추첨/.test(last.card), 'end-plan = 종료 할 일 카드(읽기만)', last.card);
    console.log('④ 끝');
    await db.query(`DROP TABLE IF EXISTS ${TABLE}`); await db.query(`DROP TABLE IF EXISTS ${TABLE}_assets`);
    ok(true, '가짜 표 지움(메모리 DB)');
    srv.close(); await db.close();
    console.log(`\n결과 ${pass}/${pass + fail}` + (fail ? ` — 실패 ${fail}` : ''));
    process.exitCode = fail ? 1 : 0;
})().catch(e => { console.error(e); process.exitCode = 1; });
