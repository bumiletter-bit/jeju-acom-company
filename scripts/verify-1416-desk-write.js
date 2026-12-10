// #1416 검증 — 옛 마루 엔진(ao_engine api 갈래·processOrderWithMaru) 삭제 뒤 에이전트 오피스 「쓰기 길」이 종전(창구 엔진)과 같은지
//   server.js 의 쓰기 라우트 4개(지시 넣기 · 다시 처리 · 이어서 지시 · 나스 터미널 켜기/끄기)를 글자 그대로 떼어 가짜 app·메모리 pglite 로 실행
//   「고치기 전」 = #1416 직전 커밋(기본 89e4737 · env V1416_BASE) 의 server.js 에 aoEngine 이 'desk' 를 돌려주게 끼움 · 「고친 뒤」 = 작업 트리
//   같은 입력 → 같은 DB 질의(글·인자)·같은 응답·같은 감사 줄·같은 접수(deskIntake) 인자·같은 표 끝 상태인지 나란히 대조 + 옛 엔진 함수는 어느 쪽도 안 불림
//   🔴 실DB·실서버·외부·AI 0 · 실행: PGLITE_DIR=<pglite 폴더> node scripts/verify-1416-desk-write.js   (마지막 줄 「결과 n/n」)
'use strict';
const cp = require('child_process');
const L = require('./verify-1184-lib.js');
let pass = 0, fail = 0;
const ok = (c, m, d) => { c ? pass++ : fail++; console.log((c ? '  ✅ ' : '  ❌ ') + m + (c || d === undefined ? '' : ' — ' + (typeof d === 'string' ? d : JSON.stringify(d)).slice(0, 700))); };
const BASE = process.env.V1416_BASE || '89e4737';

const SCHEMA = `
CREATE TABLE pending_orders (id SERIAL PRIMARY KEY, content TEXT, status VARCHAR(20) DEFAULT '대기', result JSONB, run_id INTEGER, created_at TIMESTAMP DEFAULT NOW(), processed_at TIMESTAMP, created_by TEXT, created_by_id INTEGER, is_deleted BOOLEAN DEFAULT false,
  image_data TEXT, image_mime VARCHAR(40), file_name TEXT, image_more JSONB, mine_hidden BOOLEAN DEFAULT false, hist_hidden BOOLEAN DEFAULT false, payload JSONB, reply_to INTEGER,
  thread_name TEXT, thread_name_set BOOLEAN DEFAULT false);
INSERT INTO pending_orders (id, content, status, result, created_by, created_by_id) VALUES
 (101, '가의 질문', '질문', '{"type":"question","question":"?"}', '직원가', 2),
 (102, '나의 질문', '질문', '{"type":"question","question":"?"}', '직원나', 4),
 (103, '가의 오류', '오류', '{"error":"x"}', '직원가', 2),
 (104, '가의 대기', '대기', null, '직원가', 2),
 (105, '가의 완료', '완료', '{"answer":"a"}', '직원가', 2),
 (106, '지워진 오류', '오류', '{"error":"x"}', '직원가', 2);
UPDATE pending_orders SET is_deleted = true WHERE id = 106;
SELECT setval('pending_orders_id_seq', 200);
`;
const U = { ceo: { id: 1, name: '대표', role: 'admin', position: '대표' }, a: { id: 2, name: '직원가', role: 'user', position: '사원' }, b: { id: 4, name: '직원나', role: 'user', position: '' }, acc: { id: 5, name: '경리', role: 'admin', position: '과장' } };
const PNG = 'data:image/png;base64,' + 'A'.repeat(40);
const ROUTES = [['post', '/api/agent-office/orders'], ['post', '/api/agent-office/orders/:id/process'], ['post', '/api/agent-office/orders/:id/reply'], ['post', '/api/agent-office/terminal/toggle']];

async function world(which) {
    const src = which === 'before'
        ? cp.execFileSync('git', ['show', BASE + ':server.js'], { cwd: L.ROOT, maxBuffer: 64 * 1024 * 1024 }).toString('utf8')
        : L.srcOf('server.js', 'after');
    const W = await L.makeDb(SCHEMA);
    const app = L.fakeApp();
    const T = { sql: [], audits: [], intake: [], maru: 0, engineAsked: 0, nasOn: false };
    const pool = { query: async (s, p) => { T.sql.push({ s: String(s).replace(/\s+/g, ' ').trim(), p: (p || []).map(x => typeof x === 'string' && x.length > 80 ? x.slice(0, 30) + '…(' + x.length + ')' : x) }); return W.pool.query(s, p); }, connect: () => W.pool.connect() };
    const parts = [
        L.constLine(src, 'isOwnerUser'), L.constLine(src, 'deskOrderMine') || '', L.constLine(src, 'DESK_TEST_UID_MIN'), L.constLine(src, 'deskIsTestUid'), L.constLine(src, 'deskNoTestSql'),
        L.fn(src, 'ownerOnly'), L.fn(src, 'adminOnly'), L.fn(src, 'handleAdminErr'), L.fn(src, 'deskAttachOf'), L.constLine(src, 'DESK_ACTIVE_STATUS'),
        "const DESK_FILE_EXT = ['xlsx','xls','csv','pdf','txt'];",
        ...ROUTES.map(([m, p]) => L.route(src, m, p)),
        'return null;'];
    W.code = parts.join('\n');
    L.load(['app', 'pool', 'authMiddleware', 'writeAudit', 'adminActor', 'deskIntake', 'aoEngine', 'aoEngineCache', 'processOrderWithMaru', 'terminalState', 'console'],
        [app, pool, (q, r, nx) => nx(), async a => { T.audits.push(a); }, req => ({ id: req.user.id, name: req.user.name }),
            async (o, actor) => { T.intake.push({ id: o.id, content: o.content, status: o.status, run_id: o.run_id === undefined ? '(없음)' : o.run_id, actor: actor && actor.id !== undefined ? actor.id : actor }); },
            async () => { T.engineAsked++; return 'desk'; }, 'desk', () => { T.maru++; }, async () => ({ nas: { on: T.nasOn } }), { log() { }, error() { } }], W.code);
    W.T = T;
    W.call = (m, url, user, body) => app.call(m, url, { user, body }).then(r => r, e => ({ code: 'THROW', body: { error: e.message } }));
    return W;
}

// 응답·표에서 시각 칸만 뺌(두 쪽 실행 시각이 다름)
const strip = v => JSON.parse(JSON.stringify(v, (k, x) => (k === 'created_at' || k === 'processed_at') ? (x ? '(시각)' : x) : x));

async function scenario(W) {
    const R = {}, T = W.T;
    const c = async (k, m, url, user, body) => { const r = await W.call(m, url, user, body); R[k] = strip({ code: r.code, body: r.body }); return r; };
    // ── 지시 넣기 ──
    await c('넣기 · 대표 글', 'POST', '/api/agent-office/orders', U.ceo, { content: '오늘 주문 몇 건이야' });
    await c('넣기 · 직원 글(직급 있음)', 'POST', '/api/agent-office/orders', U.a, { content: '  타이벡 가격 알려줘  ' });
    await c('넣기 · 직원 글(직급 없음)', 'POST', '/api/agent-office/orders', U.b, { content: '황금향 품절 처리해줘' });
    await c('넣기 · 직원 사진 1장 + 글', 'POST', '/api/agent-office/orders', U.a, { content: '효돈 정산 올려줘', image_data: PNG, image_mime: 'image/png' });
    await c('넣기 · 사진만(글 없음)', 'POST', '/api/agent-office/orders', U.a, { image_data: PNG, image_mime: 'image/png' });
    await c('넣기 · 사진 3장', 'POST', '/api/agent-office/orders', U.ceo, { content: '세 장 봐줘', images: [{ data: PNG, mime: 'image/png' }, { data: PNG, mime: 'image/png' }, { data: PNG, mime: 'image/jpeg' }] });
    await c('넣기 · 파일 첨부(xlsx)', 'POST', '/api/agent-office/orders', U.a, { content: '', file_name: '발주.xlsx', image_data: 'data:application/vnd.openxmlformats-officedocument.spreadsheetml.sheet;base64,UEsDBA==', image_mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    await c('넣기 · 빈 글', 'POST', '/api/agent-office/orders', U.a, { content: '   ' });
    await c('넣기 · 501자(창구 = 2000자까지)', 'POST', '/api/agent-office/orders', U.a, { content: '가'.repeat(501) });
    await c('넣기 · 2000자', 'POST', '/api/agent-office/orders', U.a, { content: '나'.repeat(2000) });
    await c('넣기 · 2001자', 'POST', '/api/agent-office/orders', U.a, { content: '다'.repeat(2001) });
    await c('넣기 · 사진 7장', 'POST', '/api/agent-office/orders', U.a, { content: 'x', images: Array.from({ length: 7 }, () => ({ data: PNG, mime: 'image/png' })) });
    // ── 다시 처리 ──
    await c('다시 · 대표 → 오류(103)', 'POST', '/api/agent-office/orders/103/process', U.ceo);
    await c('다시 · 경리(관리자) → 대기(104)', 'POST', '/api/agent-office/orders/104/process', U.acc);
    await c('다시 · 대표 → 완료(105)', 'POST', '/api/agent-office/orders/105/process', U.ceo);
    await c('다시 · 대표 → 질문(101)', 'POST', '/api/agent-office/orders/101/process', U.ceo);
    await c('다시 · 대표 → 지워진 줄(106)', 'POST', '/api/agent-office/orders/106/process', U.ceo);
    await c('다시 · 대표 → 없는 번호', 'POST', '/api/agent-office/orders/999/process', U.ceo);
    await c('다시 · 직원 → 오류(103)', 'POST', '/api/agent-office/orders/103/process', U.a);
    // ── 이어서 지시 ──
    await c('이어서 · 직원가 → 내 질문(101)', 'POST', '/api/agent-office/orders/101/reply', U.a, { content: '효돈이야' });
    await c('이어서 · 직원가 → 남의 질문(102)', 'POST', '/api/agent-office/orders/102/reply', U.a, { content: '응' });
    await c('이어서 · 대표 → 남의 질문(102) + 사진', 'POST', '/api/agent-office/orders/102/reply', U.ceo, { content: '이걸로', image_data: PNG, image_mime: 'image/png' });
    await c('이어서 · 직원가 → 끝난 내 지시(105)', 'POST', '/api/agent-office/orders/105/reply', U.a, { content: '하나 더' });
    await c('이어서 · 빈 글', 'POST', '/api/agent-office/orders/105/reply', U.a, { content: '' });
    // ── 나스 터미널 ──
    T.nasOn = false; await c('터미널 · 대표(꺼져 있음 → 켜줘)', 'POST', '/api/agent-office/terminal/toggle', U.ceo);
    T.nasOn = true; await c('터미널 · 대표(켜져 있음 → 꺼줘)', 'POST', '/api/agent-office/terminal/toggle', U.ceo);
    await c('터미널 · 직원', 'POST', '/api/agent-office/terminal/toggle', U.a);
    await c('터미널 · 경리(관리자지만 대표 아님)', 'POST', '/api/agent-office/terminal/toggle', U.acc);
    R.__table = strip(await W.q('SELECT id, content, status, result, run_id, created_by, created_by_id, is_deleted, LEFT(image_data, 30) AS img, image_mime, file_name, jsonb_array_length(image_more) AS more_n, reply_to, (processed_at IS NOT NULL) AS processed FROM pending_orders ORDER BY id'));
    return R;
}

(async () => {
    const B = await world('before'), A = await world('after');
    console.log('① 떼어 온 글 = 고친 뒤 판에 옛 엔진 이름이 없음');
    ok(/aoEngine\(\)|processOrderWithMaru\(/.test(B.code), '기준 판(' + BASE + ')에는 옛 엔진 갈래가 있음(대조에 뜻이 있음)');
    ok(!/aoEngine|processOrderWithMaru|마루가/.test(A.code), '고친 뒤 4개 라우트 = aoEngine·processOrderWithMaru·「마루가 …」 글 0');
    const RB = await scenario(B), RA = await scenario(A);
    console.log('② 같은 입력 → 같은 응답(코드·본문) · 줄마다');
    const keys = Object.keys(RB).filter(k => k !== '__table');
    ok(keys.length === Object.keys(RA).length - 1 && keys.length >= 28, '시나리오 ' + keys.length + '개가 두 쪽에서 돎');
    for (const k of keys) ok(JSON.stringify(RB[k]) === JSON.stringify(RA[k]), k + ' = ' + RA[k].code, { 전: RB[k], 뒤: RA[k] });
    console.log('③ 기대 값(뜻) — 고친 뒤');
    const g = k => RA[k];
    ok(g('넣기 · 대표 글').code === 200 && g('넣기 · 대표 글').body.order.status === '처리중' && g('넣기 · 대표 글').body.engine === 'desk' && /클코가 확인/.test(g('넣기 · 대표 글').body.message), '넣기 = 200 · 상태 「처리중」 · engine desk · 「클코가 확인합니다」');
    ok(g('넣기 · 직원 글(직급 있음)').body.order.created_by === '직원가 사원' && g('넣기 · 직원 글(직급 없음)').body.order.created_by === '직원나' && g('넣기 · 직원 글(직급 있음)').body.order.content === '타이벡 가격 알려줘', '작성자 = 이름 + 직급(없으면 이름만) · 글 앞뒤 공백 정리');
    ok(g('넣기 · 사진만(글 없음)').body.order.content === '[이미지 첨부] 오늘 정산관리에 올려줘' && g('넣기 · 파일 첨부(xlsx)').body.order.content === '[파일 첨부] 확인해줘', '글 없는 사진·파일 = 기본 지시문');
    ok(g('넣기 · 빈 글').code === 400 && g('넣기 · 2001자').code === 400 && g('넣기 · 사진 7장').code === 400 && g('넣기 · 501자(창구 = 2000자까지)').code === 200 && g('넣기 · 2000자').code === 200, '거절 = 빈 글·2001자·사진 7장 · 통과 = 501자·2000자');
    ok(g('다시 · 대표 → 오류(103)').code === 200 && g('다시 · 대표 → 오류(103)').body.order.status === '대기' && g('다시 · 경리(관리자) → 대기(104)').code === 200, '다시 처리 = 오류·대기 줄을 「대기」로(클코가 확인)');
    ok(g('다시 · 대표 → 완료(105)').code === 400 && g('다시 · 대표 → 질문(101)').code === 400 && g('다시 · 대표 → 지워진 줄(106)').code === 404 && g('다시 · 대표 → 없는 번호').code === 404 && g('다시 · 직원 → 오류(103)').code === 403, '다시 처리 거절 = 완료·질문 400 · 지워진 줄·없는 번호 404 · 직원 403');
    ok(g('이어서 · 직원가 → 내 질문(101)').code === 200 && g('이어서 · 직원가 → 남의 질문(102)').code === 403 && g('이어서 · 대표 → 남의 질문(102) + 사진').code === 200, '이어서 = 본인·대표 200 · 남의 것 403');
    ok(g('터미널 · 대표(꺼져 있음 → 켜줘)').body.want === 'on' && g('터미널 · 대표(켜져 있음 → 꺼줘)').body.want === 'off' && g('터미널 · 직원').code === 403 && g('터미널 · 경리(관리자지만 대표 아님)').code === 403, '터미널 = 대표만 · 꺼져 있으면 켜줘 · 켜져 있으면 꺼줘');
    console.log('④ DB 질의·감사·접수 인자·표 끝 상태 = 전후 같음');
    const sqlB = B.T.sql, sqlA = A.T.sql;
    ok(sqlB.length === sqlA.length && sqlA.length > 30, 'DB 질의 수 같음(' + sqlA.length + ')', { 전: sqlB.length, 뒤: sqlA.length });
    const firstDiff = sqlA.findIndex((x, i) => JSON.stringify(x) !== JSON.stringify(sqlB[i]));
    ok(firstDiff < 0, 'DB 질의 글·인자 = 차례대로 전부 같음', firstDiff < 0 ? undefined : { i: firstDiff, 전: sqlB[firstDiff], 뒤: sqlA[firstDiff] });
    ok(sqlA.filter(x => /^INSERT INTO pending_orders/.test(x.s)).length === 14, '지시 INSERT 14번(넣기 9 · 이어서 3 · 터미널 2)', sqlA.filter(x => /^INSERT/.test(x.s)).length);
    ok(sqlA.filter(x => /^INSERT INTO pending_orders \(content, image_data/.test(x.s)).every(x => x.p[5] === '처리중'), '넣기 INSERT 의 상태 인자 = 전부 「처리중」');
    ok(!sqlA.some(x => /ao_engine/.test(x.s)) && !sqlB.some(x => /ao_engine/.test(x.s)), '설정 ao_engine 읽기 0(기준 판은 가짜 aoEngine 이 대신 답함)');
    ok(JSON.stringify(strip(B.T.audits)) === JSON.stringify(strip(A.T.audits)) && A.T.audits.length >= 12, '감사 줄 같음(' + A.T.audits.length + ')', { 전: B.T.audits.length, 뒤: A.T.audits.length });
    ok(JSON.stringify(B.T.intake) === JSON.stringify(A.T.intake) && A.T.intake.length === 14, '접수(deskIntake) 인자 같음 · 14번(넣은 줄마다 1번)', { 전: B.T.intake, 뒤: A.T.intake });
    ok(JSON.stringify(RB.__table) === JSON.stringify(RA.__table), '표 끝 상태(전 줄 · 시각 빼고) 같음', { 전: RB.__table.length, 뒤: RA.__table.length });
    ok(B.T.maru === 0 && A.T.maru === 0, '옛 엔진(processOrderWithMaru) 호출 = 두 쪽 다 0');
    ok(B.T.engineAsked > 0 && A.T.engineAsked === 0, '엔진 묻기 = 기준 판 ' + B.T.engineAsked + '번 → 고친 뒤 0번');
    const t = RA.__table;
    ok(t.find(r => r.id === 103).status === '대기' && t.find(r => r.id === 103).result === null && t.find(r => r.id === 105).status === '완료' && t.find(r => r.id === 101).status === '질문종결' && t.find(r => r.id === 106).status === '오류', '표 = 103 대기·결과 비움 / 105 완료 그대로 / 101 질문종결 / 106 그대로');
    console.log('\n결과 ' + pass + '/' + (pass + fail));
    process.exit(fail ? 1 : 0);
})().catch(e => { console.error('ERR', e); console.log('\n결과 ' + pass + '/' + (pass + fail + 1)); process.exit(1); });
