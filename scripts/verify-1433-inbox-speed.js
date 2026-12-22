// #1433 검증 — 손님 연락 창 속도(목록이 숫자 셈을 안 기다림 · 톡톡 목록 좁은 CTE · 기억 30초) + 재발 막이(느린 조회 기록·알림 · 새벽 좁은 칸 ANALYZE)
//   🔴 실DB·실서버·바깥 호출 0 · DB = 이 PC 메모리 PGlite · 가짜 손님 글만 · 서버 기동 0 · 포트 안 씀
//   「종전」 = 고정 커밋 097dc29 의 inbox-threads.js(이 지시 직전 · HEAD 가 아니라 못 박음) — 끝나면 임시 파일을 지운다
//   실행: PGLITE_DIR=<@electric-sql/pglite 가 깔린 폴더> node scripts/verify-1433-inbox-speed.js   (안 주면 ~/.akkome/pglite)
//   나중 수정이 아래를 되돌리면 깨진다: ①threads 가 숫자 셈을 기다림 ②톡톡 목록 결과가 종전과 달라짐 ③w CTE 에 긴 글·to_jsonb 가 돌아옴 ④쓰기 뒤 기억을 안 비움 ⑤느림 기록에 길 이름·횟수·시간 밖의 값
'use strict';
const fs = require('fs'), path = require('path'), os = require('os');
const { execFileSync } = require('child_process');
const ROOT = path.resolve(__dirname, '..'); const BASE = '097dc29';
const PGDIR = process.env.PGLITE_DIR || path.join(os.homedir(), '.akkome', 'pglite');
if (!fs.existsSync(path.join(PGDIR, 'node_modules', '@electric-sql', 'pglite'))) { console.log('PGLITE_DIR 필요 — ' + PGDIR); process.exit(2); }
const { PGlite } = require(path.join(PGDIR, 'node_modules', '@electric-sql', 'pglite'));
let pass = 0, fail = 0;
const ok = (cond, name, extra) => { if (cond) pass++; else fail++; console.log((cond ? '  ✅ ' : '  ❌ ') + name + (!cond && extra !== undefined ? '  → ' + JSON.stringify(extra).slice(0, 600) : '')); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const OLD_FILE = path.join(ROOT, '.v1433-old-inbox-threads.js');
const NEW_SRC = fs.readFileSync(path.join(ROOT, 'inbox-threads.js'), 'utf8');
const SRV = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8').split('\r\n').join('\n');
const cut = (src, a, b) => { const i = src.indexOf(a); if (i < 0) throw new Error('표식 없음: ' + a); const j = src.indexOf(b, i + a.length); if (j < 0) throw new Error('끝 표식 없음: ' + b); return src.slice(i, j); };

// ── 가짜 자료(씨앗 고정) ──
let seed = 1433; const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
const pick = a => a[Math.floor(rnd() * a.length)];
const MSGS = ['귤이 언제 오나요', '배송 문의드려요', '이 상품을 문의합니다.', '이 상품을 문의합니다', '[직원 직접답변]', '[이미지 전송]', '', 'www.광고.com 상위 노출 해드립니다', '[메시지1] 이 상품을 문의합니다.\n[메시지2] 선물용 되나요', '환불 답 주세요', '100%_할인 되나요'];
const BOTS = ['안녕하세요 답변드립니다 귤은 내일 발송', '[SKIP-무응답]', '[AI에러] 시간 초과', '[쿨다운] 30분', '[1회응대] 넘김', '[직원응답] 접음', '[직영몰-없는상품-무응답] x', '[직영몰-금액거름-무응답] y', '[이미지] 사진', ''];
const STAFFS = ['', '', '', '네 내일 나갑니다', '[에이전트오피스·가영] 확인했습니다 | 추가 답 드려요', '[에이전트오피스] 답'];
function talkRows(nUsers) {
    const rows = []; let sec = 0;
    for (let u = 0; u < nUsers; u++) {
        const uid = (u % 17 === 0 ? 'kakao:' : u % 23 === 0 ? 'mall:' : '') + 'user' + u;
        const n = 1 + Math.floor(rnd() * 6); const base = Math.floor(rnd() * 36 * 86400);   // 0~36일 전(30일 밖 포함)
        for (let k = 0; k < n; k++) {
            sec += 7; const ago = base + k * 3600 + sec; const bot = pick(BOTS); const answered = bot && !bot.startsWith('[') ? rnd() < 0.9 : false; const staff = pick(STAFFS);
            rows.push({ uid, item: pick(['기타', '타이벡감귤', '황금향 선물용']), message: pick(MSGS), answered, bot, staff, ago, sat: staff && rnd() < 0.7 ? Math.max(1, ago - 600) : null,
                rev: rnd() < 0.15 ? Math.max(1, ago - 300) : null, by: '가영', sc: rnd() < 0.5 ? '배송 안내' : null, ts: rnd() < 0.2 ? 'biz' : null, img: null });
        }
    }
    return rows;
}
const LOG_DDL = (t, withTs) => `CREATE TABLE ${t} (id SERIAL PRIMARY KEY, user_id TEXT, item TEXT, message TEXT, answered BOOLEAN, bot_response TEXT, staff_response TEXT, image_url TEXT, received_at TIMESTAMP, reviewed_at TIMESTAMP, reviewed_by VARCHAR(50), scenario_name TEXT, staff_at TIMESTAMPTZ${withTs ? ', talk_store VARCHAR(10)' : ''})`;
async function fillLogs(db, t, rows, withTs) {
    await db.query(LOG_DDL(t, withTs));
    for (const x of rows) await db.query(`INSERT INTO ${t} (user_id, item, message, answered, bot_response, staff_response, received_at, reviewed_at, reviewed_by, scenario_name, staff_at${withTs ? ', talk_store' : ''})
        VALUES ($1,$2,$3,$4,$5,$6, (NOW() AT TIME ZONE 'UTC') - ($7 || ' seconds')::interval, CASE WHEN $8::text IS NULL THEN NULL ELSE (NOW() AT TIME ZONE 'UTC') - ($8 || ' seconds')::interval END, $9, $10, CASE WHEN $11::text IS NULL THEN NULL ELSE NOW() - ($11 || ' seconds')::interval END${withTs ? ', $12' : ''})`,
        [x.uid, x.item, x.message, x.answered, x.bot, x.staff, String(x.ago), x.rev == null ? null : String(x.rev), x.rev == null ? null : x.by, x.sc, x.sat == null ? null : String(x.sat)].concat(withTs ? [x.ts] : []));
}
async function fillPosts(db, T) {
    const ddl = (t, id, idType) => `CREATE TABLE ${t} (${id} ${idType} PRIMARY KEY, raw JSONB, answered BOOLEAN, ai_status VARCHAR(10), ai_scenarios JSONB, ai_draft TEXT, posted_at TIMESTAMP, posted_by VARCHAR(50), post_error TEXT, reviewed_at TIMESTAMP, reviewed_by VARCHAR(50), collected_at TIMESTAMP DEFAULT NOW(), store VARCHAR(10))`;
    await db.query(ddl(T.qnas, 'question_id', 'BIGINT')); await db.query(ddl(T.inquiries, 'inquiry_id', 'TEXT'));
    for (let i = 1; i <= 45; i++) {
        const ago = Math.floor(rnd() * 34 * 86400) + i; const done = rnd() < 0.5; const auto = done && rnd() < 0.5; const st = pick([null, 'claim', 'skip', 'staff', 'ok']);
        const common = [done && rnd() < 0.5, st, !done && rnd() < 0.4 ? '초안 글 ' + i : (done ? '등록한 답 ' + i : null), done ? String(Math.max(1, ago - 100)) : null, done ? (auto ? 'auto' : '가영') : null, !done && rnd() < 0.2 ? '등록 실패' : null, rnd() < 0.2 ? String(Math.max(1, ago - 50)) : null, String(ago), rnd() < 0.25 ? 'biz' : null];
        const ins = (t, id, idv, raw) => db.query(`INSERT INTO ${t} (${id}, raw, answered, ai_status, ai_draft, posted_at, posted_by, post_error, reviewed_at, collected_at, store)
            VALUES ($1, $2::jsonb, $3, $4, $5, CASE WHEN $6::text IS NULL THEN NULL ELSE (NOW() AT TIME ZONE 'UTC') - ($6 || ' seconds')::interval END, $7, $8, CASE WHEN $9::text IS NULL THEN NULL ELSE (NOW() AT TIME ZONE 'UTC') - ($9 || ' seconds')::interval END, (NOW() AT TIME ZONE 'UTC') - ($10 || ' seconds')::interval, $11)`, [idv, JSON.stringify(raw)].concat(common));
        const iso = new Date(Date.now() - ago * 1000).toISOString();
        await ins(T.qnas, 'question_id', 1000 + i, { product_name: '타이벡감귤 ' + i, question: '귤 문의 ' + i + (i % 7 ? '' : ' 답 주세요'), answer: done ? '센터 답 ' + i : '', create_date: iso });
        await ins(T.inquiries, 'inquiry_id', String(5000 + i), { title: '주문 문의 ' + i, content: '내용 ' + i, product_name: '황금향 ' + i, product_option: '선물용 3kg', category: pick(['배송', '교환', '']), registered_at: iso, answer_content: done ? '답 내용 ' + i : '' });
    }
}
const shape = l => l.map(th => { const o = Object.assign({}, th, { _card: th._card, _bot: th._bot }); delete o.read_upto; delete o.seen_id; return o; });   // #1522: #1455(d7ef3dc)가 톡톡 미처리 줄에 seen_id(판정 줄 번호 · 묶음 [확인]용)를 더함 = 종전에 없던 칸 → 같이 빼고 견줌 ·   // #1453 새 칸 read_upto(안 읽은 줄에만 · [읽음 표시] 기준 시각)는 종전에 없던 것 → 빼고 견줌
const noUpto = body => { if (body && Array.isArray(body.threads)) body.threads.forEach(t => { delete t.read_upto; delete t.seen_id; }); return body; };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
function fakeApp() { const routes = {}; const reg = m => (p, ...h) => { routes[m + ' ' + p] = h[h.length - 1]; }; return { get: reg('GET'), post: reg('POST'), put: reg('PUT'), delete: reg('DELETE'), use() { }, routes }; }
const call = (app, key, req) => new Promise((resolve, reject) => { const res = { code: 200, status(c) { this.code = c; return this; }, json(o) { resolve({ code: this.code, body: o }); } }; Promise.resolve(app.routes[key](Object.assign({ query: {}, params: {}, body: {}, user: { id: 1, name: '시험', role: 'admin' } }, req), res)).catch(reject); });

(async () => {
    fs.writeFileSync(OLD_FILE, execFileSync('git', ['show', BASE + ':inbox-threads.js'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 }));
    try {
        const db = new PGlite();
        const sqls = []; let slowRe = null, slowMs = 0;
        const q = async (s, p) => { sqls.push(String(s)); if (slowRe && slowRe.test(String(s))) await sleep(slowMs); return db.query(s, p); };
        const pool = { query: q, connect: async () => ({ query: q, release() { } }) };
        await db.query(`CREATE TABLE agent_office_config (key TEXT PRIMARY KEY, value JSONB, updated_at TIMESTAMP DEFAULT NOW())`);
        const T1 = { logs: 'v1433_logs', qnas: 'v1433_qnas', inquiries: 'v1433_inq', outbox: 'v1433_outbox', drafts: 'v1433_drafts', reads: 'v1433_reads' };
        const T2 = Object.assign({}, T1, { logs: 'v1433_logs_nots' });
        const rows = talkRows(330);
        await fillLogs(db, T1.logs, rows, true); await fillLogs(db, T2.logs, rows, false); await fillPosts(db, T1);
        const auth = (req, res, next) => next && next();
        const mk = (file, tables, extra) => { const app = fakeApp(); const m = require(file)(app, Object.assign({ pool, authMiddleware: auth, writeAudit: async () => { }, testMode: true, tables, salt: 'v1433' }, extra || {})); return { app, m }; };
        const NEWF = path.join(ROOT, 'inbox-threads.js');
        const O = mk(OLD_FILE, T1), N = mk(NEWF, T1);
        await N.m.ensure(); await O.m.ensure();
        // 초안·읽음 표식(여러 꼴)
        const all0 = await O.m._talkThreads({ scope: 'all' });
        ok(all0.length === 200, '가짜 자료: 톡톡 손님이 200명을 넘어 LIMIT 200 이 걸림', all0.length);
        for (let i = 0; i < all0.length; i += 9) await db.query(`INSERT INTO ${T1.drafts} (ch, tkey, body, src_id) VALUES ('talk', $1, '초안', 1)`, [all0[i].id]);
        for (let i = 0; i < all0.length; i += 5) await db.query(`INSERT INTO ${T1.reads} (ch, tkey, read_at, read_by, forced_unread) VALUES ('talk', $1, (NOW() AT TIME ZONE 'UTC') - ($2 || ' seconds')::interval, '가영', $3)`, [all0[i].id, String(i * 4000), i % 20 === 0]);
        for (let i = 1; i <= 45; i += 6) await db.query(`INSERT INTO ${T1.reads} (ch, tkey, read_by, forced_unread) VALUES ('qna', $1, '가영', $2), ('inquiry', $3, '가영', $2)`, [String(1000 + i), i % 12 === 1, String(5000 + i)]);

        console.log('① 톡톡 목록 = 종전(' + BASE + ')과 줄·순서·값 같음');
        const kinds = new Set();
        for (const scope of ['all', 'active', 'open']) for (const qq of ['', '귤', '답', '광고', '100%', '_할인', '없는낱말zz', all0[3].id.slice(0, 6)]) {
            const a = shape(await O.m._talkThreads({ scope, q: qq })), b = shape(await N.m._talkThreads({ scope, q: qq }));
            ok(same(a, b), `scope=${scope} q=「${qq}」 ${a.length}줄`, { a: a.length, b: b.length });
            if (!qq) a.forEach(t => { kinds.add('state:' + t.state); if (t.unread > 0) kinds.add('unread'); if (t.needs_reply) kinds.add('needs'); if (t.done) kinds.add('done'); if (t.has_draft) kinds.add('draft'); if (t.store === 'biz') kinds.add('biz'); kinds.add('ch:' + t.sub_ch); if (!t.can_send) kinds.add('cannot'); if (t.why) kinds.add('why'); });
        }
        const need = ['state:staff', 'state:ai', 'state:open', 'unread', 'needs', 'done', 'draft', 'biz', 'ch:talk', 'ch:kakao', 'ch:mall', 'cannot', 'why'];
        ok(need.every(k => kinds.has(k)), '가짜 자료가 갈래를 다 엶(직원 답·봇 답·미답·안 읽음·미처리·확인·초안·직영몰·카카오·자사몰·못 보냄)', need.filter(k => !kinds.has(k)));
        { const O2 = mk(OLD_FILE, T2), N2 = mk(NEWF, T2); await N2.m.ensure(); await O2.m.ensure();
          for (const scope of ['all', 'open']) ok(same(shape(await O2.m._talkThreads({ scope })), shape(await N2.m._talkThreads({ scope }))), `talk_store 칸이 없는 표 · scope=${scope} 도 같음`);
          sqls.length = 0; await N2.m._talkThreads({ scope: 'all' }); ok(!sqls.some(s => /talk_store/.test(s) && /WITH w AS/.test(s) && !/NULL::text AS ts/.test(s)), '칸이 없으면 NULL::text 로 읽음(오류 없음)'); }
        for (const id of [all0[0].id, all0[7].id, all0[40].id]) { const a = await call(O.app, 'GET /api/inbox/threads/:ch/:id', { params: { ch: 'talk', id }, query: { peek: '1' } }), b = await call(N.app, 'GET /api/inbox/threads/:ch/:id', { params: { ch: 'talk', id }, query: { peek: '1' } }); ok(same(a.body, b.body) && b.body.ok === true, '대화 열기(읽음 처리 없이) 응답도 같음 · 메시지 ' + (b.body.messages || []).length + '개'); }

        console.log('② 톡톡 목록 SQL 꼴 — w 가 좁은 칸만 · 통째 jsonb 0');
        sqls.length = 0; await N.m._talkThreads({ scope: 'all' }); const main = sqls.find(s => /WITH w AS/.test(s)) || '';
        const wPart = main.slice(main.indexOf('WITH w AS'), main.indexOf(' r AS ('));
        ok(!!main && !/to_jsonb\(/.test(main), '목록 SQL 에 to_jsonb(통째 줄) 없음');
        ok(!/\b(bot_response|item|scenario_name|reviewed_by)\b/.test(wPart) && !/SELECT[^)]*\bmessage\s*,/.test(wPart) && /AS e0/.test(wPart) && /AS c0/.test(wPart), 'w CTE = id·user_id·시각·판정 두 칸(e0·c0)만(긴 글 칸을 싣지 않음)', wPart.slice(0, 300));
        ok(/SELECT DISTINCT ON \(user_id\) id, user_id, received_at, sat FROM w/.test(main) && !/DISTINCT ON \(user_id\) \*/.test(main), 'l = 좁은 칸만 고름(SELECT * 아님)');
        ok(/JOIN v1433_logs m ON m\.id = l\.id/.test(main) && /m\.talk_store::text AS ts/.test(main), '긴 글·talk_store 는 끝에서 고른 줄만 본표에서 읽음');
        ok(/ORDER BY GREATEST\(l\.received_at, l\.sat\) DESC LIMIT 200/.test(main), '정렬·LIMIT 200 그대로');

        console.log('③ 상품문의·고객문의 목록 · 카드 · 봇 실패 · 숫자 = 종전과 같음');
        for (const c of ['qna', 'inquiry']) for (const scope of ['all', 'active', 'open']) for (const qq of ['', '답', '문의 1']) ok(same(shape(await O.m._postThreads(c, { scope, q: qq })), shape(await N.m._postThreads(c, { scope, q: qq }))), `${c} scope=${scope} q=「${qq}」`);
        { const a = await O.m._cardData(), b = await N.m._cardData(); delete a.at; delete b.at; ok(same(a, b), '「확인 필요 문의」 카드 내용 같음'); }
        ok(same(await O.m._botFails({}), await N.m._botFails({})), '봇 실패 줄 같음');
        const cntOld = await O.m.counts(); ok(same(cntOld, await N.m.counts()) && cntOld.talk && cntOld.qna && cntOld.inquiry, '탭 숫자 같음', cntOld);
        ok(Object.values(cntOld).filter(Boolean).some(v => v.unread > 0) && Object.values(cntOld).filter(Boolean).some(v => v.open > 0), '숫자가 0 이 아닌 자료', cntOld);
        for (const ch of ['talk', 'qna', 'inquiry']) for (const scope of ['all', 'open', 'active']) { const a = await call(O.app, 'GET /api/inbox/threads', { query: { ch, scope } }), b = await call(N.app, 'GET /api/inbox/threads', { query: { ch, scope } }); delete a.body.at; delete b.body.at; noUpto(b.body); ok(same(a.body, b.body) && b.body.counts && same(b.body.counts, cntOld), `기억을 안 쓰는 설정(시험 기본)에서는 목록 응답 전체가 종전과 같음 · ${ch}/${scope}`); }
        { const a = await call(O.app, 'GET /api/inbox/counts', {}), b = await call(N.app, 'GET /api/inbox/counts', {}); ok(same(a.body.counts, b.body.counts), '/api/inbox/counts 같음'); }

        console.log('④ 목록이 숫자 셈을 기다리지 않음(기억 30초 설정) · 쓰기 뒤에는 바로 비움');
        const L = mk(NEWF, T1, { cntMs: 30000, cacheMs: 30000, doneWaitMs: 60000 }); await L.m.ensure();   /* #1449 이 장착은 [확인] 응답의 숫자를 바로 읽음 → 기다림 한도를 넉넉히 */
        slowRe = /FROM v1433_qnas WHERE collected_at/; slowMs = 700;
        let t0 = Date.now(); const r1 = await call(L.app, 'GET /api/inbox/threads', { query: { ch: 'talk', scope: 'all' } }); const d1 = Date.now() - t0;
        ok(r1.body.ok && r1.body.threads.length === 200 && r1.body.counts === null && d1 < 500, `숫자 셈이 0.7초 걸리게 해도 목록은 먼저 옴(${d1}ms) · counts = null`, { d1, counts: r1.body.counts });
        sqls.length = 0; t0 = Date.now(); const [c1, c2] = await Promise.all([call(L.app, 'GET /api/inbox/counts', {}), call(L.app, 'GET /api/inbox/counts', {})]);
        ok(same(c1.body.counts, cntOld) && same(c2.body.counts, cntOld), '화면이 이어서 부르는 /counts = 바른 숫자(뒤에서 돌던 셈을 같이 기다림)');
        ok(sqls.filter(s => slowRe.test(s)).length === 0, '이미 돌고 있는 셈을 다시 시작하지 않음(겹쳐 세지 않음)', sqls.filter(s => slowRe.test(s)).length);
        t0 = Date.now(); const r2 = await call(L.app, 'GET /api/inbox/threads', { query: { ch: 'qna', scope: 'all' } });
        ok(same(r2.body.counts, cntOld), '기억이 살아 있으면 목록 응답에 숫자를 실음');
        sqls.length = 0; await call(L.app, 'GET /api/inbox/counts', {}); ok(!sqls.some(s => /WITH w AS|collected_at >/.test(s)), '30초 안 /counts 는 DB 를 다시 읽지 않음');
        sqls.length = 0; await call(L.app, 'GET /api/inbox/threads', { query: { ch: 'talk', scope: 'open' } }); ok(!sqls.some(s => /WITH w AS/.test(s)), '30초 안 톡톡 목록도 기억에서(다른 scope 는 걸러 냄)');
        // 쓰기 뒤 비움 — 읽음/안 읽음 · [확인] · 초안 지우기 · 서버가 부르는 invalidate
        const openTh = r1.body.threads.find(t => t.needs_reply && t.unread > 0) || r1.body.threads.find(t => t.needs_reply);
        const afterNull = async (label) => { const r = await call(L.app, 'GET /api/inbox/threads', { query: { ch: 'inquiry', scope: 'all' } }); ok(r.body.counts === null, label + ' → 다음 목록 응답의 숫자 = null(묵은 숫자를 싣지 않음)', r.body.counts); await call(L.app, 'GET /api/inbox/counts', {}); };
        await call(L.app, 'POST /api/inbox/threads/:ch/:id/unread', { params: { ch: 'talk', id: openTh.id } }); await afterNull('「안 읽음으로」');
        const rA = await call(L.app, 'GET /api/inbox/threads', { query: { ch: 'talk', scope: 'all' } }); ok(rA.body.threads.find(t => t.id === openTh.id).unread >= 1, '읽음 표식이 바뀌면 톡톡 목록 기억도 비워짐(바뀐 안 읽음이 바로 보임)');
        await call(L.app, 'POST /api/inbox/threads/:ch/:id/read', { params: { ch: 'talk', id: openTh.id } }); await afterNull('「읽음」');
        const dn = await call(L.app, 'POST /api/inbox/done', { body: { ch: 'talk', id: openTh.id } });
        ok(dn.body.ok && dn.body.counts && dn.body.counts.talk.open === cntOld.talk.open - 1, '[확인] 응답의 숫자 = 바로 새로 센 값(미처리 1 줄어듦)', { was: cntOld.talk.open, now: dn.body.counts && dn.body.counts.talk });
        const dn2 = await call(L.app, 'POST /api/inbox/done', { body: { ch: 'talk', id: openTh.id, undo: true } }); ok(dn2.body.counts.talk.open === cntOld.talk.open, '[확인] 되돌리기도 바로 새 숫자');
        // #1449 [확인] 응답은 새 숫자를 한도(doneWaitMs · 라이브 800ms)까지만 기다림 — 넘으면 counts null 로 먼저 답하고 화면이 /counts 로 채운다(같은 숫자)
        { const keep = [slowRe, slowMs]; slowRe = /FROM v1433_qnas WHERE collected_at/; slowMs = 700; const Z = mk(NEWF, T1, { cntMs: 30000, cacheMs: 30000, doneWaitMs: 100 }); await Z.m.ensure();
          const tz = Date.now(); const dz = await call(Z.app, 'POST /api/inbox/done', { body: { ch: 'talk', id: openTh.id } }); const msz = Date.now() - tz; const cz = await call(Z.app, 'GET /api/inbox/counts', {});
          ok(dz.body.ok && dz.body.done === true && dz.body.counts === null && msz < 600, `셈이 0.7초 걸리면 [확인]은 한도에서 먼저 답함(${msz}ms) · counts = null`, { msz, counts: dz.body.counts });
          ok(cz.body.counts && cz.body.counts.talk.open === cntOld.talk.open - 1 && same(Object.assign({}, cz.body.counts, { talk: null }), Object.assign({}, cntOld, { talk: null })), '그 뒤 /counts = 새로 센 바른 숫자(미처리 1 줄어듦 · 다른 채널 그대로)', cz.body.counts);
          const uz = await call(Z.app, 'POST /api/inbox/done', { body: { ch: 'talk', id: openTh.id, undo: true } }); const cu = await call(Z.app, 'GET /api/inbox/counts', {}); ok(uz.body.done === false && cu.body.counts.talk.open === cntOld.talk.open, '되돌리기도 같은 길(/counts 가 원래 숫자)', cu.body.counts);
          slowRe = keep[0]; slowMs = keep[1]; }
        await call(L.app, 'GET /api/inbox/counts', {}); L.m.invalidate(); await afterNull('서버의 invalidate()(새 문의 수집)');
        const qOpen = (await N.m._postThreads('qna', { scope: 'open' }))[0];
        await call(L.app, 'GET /api/inbox/counts', {}); { const qa = (await N.m._postThreads('qna', { scope: 'active' }))[0];   // #1453 열기만 해서는 읽음이 아님 → 숫자 기억 그대로 · [읽음 표시]가 읽음으로 넘기고 기억을 비움
          await call(L.app, 'GET /api/inbox/threads/:ch/:id', { params: { ch: 'qna', id: qa.id } });
          const r0 = await call(L.app, 'GET /api/inbox/threads', { query: { ch: 'inquiry', scope: 'all' } }); ok(r0.body.counts && r0.body.counts.qna.unread === cntOld.qna.unread, '#1453 문의를 열기만 함 → 숫자 기억 그대로(안 읽음 수 안 줄어듦)', r0.body.counts);
          const rm = await call(L.app, 'POST /api/inbox/read-many', { body: { ch: 'qna', items: [{ id: qa.id, upto: null }] } }); ok(rm.body.ok && rm.body.n === 1 && rm.body.counts && rm.body.counts.qna.unread === cntOld.qna.unread - 1, '#1453 [읽음 표시] 응답의 숫자 = 바로 새로 센 값(안 읽음 1 줄어듦)', rm.body);
          L.m.invalidate(); await call(L.app, 'GET /api/inbox/counts', {});
          const ru = await call(L.app, 'POST /api/inbox/read-undo', { body: { ch: 'qna', items: rm.body.undo } }); ok(ru.body.ok && ru.body.counts && ru.body.counts.qna.unread === cntOld.qna.unread, '#1453 [되돌리기] → 숫자 원래대로', ru.body); }
        // 세대 번호: 셈이 도는 중에 비우면 그 셈 결과를 기억에 넣지 않음
        L.m.invalidate(); const pSlow = call(L.app, 'GET /api/inbox/counts', {}); await sleep(100); L.m.invalidate(); await pSlow;
        sqls.length = 0; await call(L.app, 'GET /api/inbox/counts', {}); ok(sqls.some(s => slowRe.test(s)), '셈 도중에 비워지면 그 결과를 기억에 안 넣음(다음 요청이 새로 셈)');
        slowRe = null;
        ok(!!qOpen, '(상품문의 미처리 자료 있음)');
        { let boom = true; const pf = { query: async (s, p) => { if (boom && /FROM v1433_qnas WHERE collected_at/.test(String(s))) throw new Error('일시 오류'); return q(s, p); }, connect: pool.connect };
          const app = fakeApp(); const errs = console.error; console.error = () => { }; const F = require(NEWF)(app, { pool: pf, authMiddleware: auth, writeAudit: async () => { }, testMode: true, tables: T1, salt: 'v1433', cntMs: 30000, cacheMs: 30000 }); await F.ensure();
          const a = await call(app, 'GET /api/inbox/counts', {}); boom = false; const b = await call(app, 'GET /api/inbox/counts', {}); console.error = errs;
          ok(a.body.counts.qna === null && !!a.body.counts.talk && !!b.body.counts.qna && same(b.body.counts, await N.m.counts()), '한 채널 셈이 실패(null)한 결과는 기억에 안 넣음 — 다음 요청이 바로 다시 세어 숫자가 돌아옴', { a: a.body.counts, b: b.body.counts }); }

        console.log('⑤ 소스 못 박기');
        const thr = cut(NEW_SRC, "app.get('/api/inbox/threads', authMiddleware", "app.get('/api/inbox/threads/:ch/:id'");
        ok(/countsPeek\(\)/.test(thr) && /if \(CNT_TTL > 0\) countsWarm\(\); else cv = await countsCached\(\)/.test(thr) && !/counts: await countsCached\(\)/.test(thr), 'threads 처리기 = 기억 엿보기 + 뒤에서 셈(응답에서 await countsCached 안 씀)');
        ok(/deps\.testMode \? 0 : 30000\)/.test(NEW_SRC) && (NEW_SRC.match(/deps\.testMode \? 0 : 30000/g) || []).length === 2 && !/: 8000\)/.test(NEW_SRC), '숫자·톡톡 목록 기억 = 30초(8초 흔적 없음)');
        ok(!/_cnt = null;(?! \};)/.test(NEW_SRC.replace('const cntInvalidate = () => { _cntGen++; _cnt = null; };', '')) && (NEW_SRC.match(/cntInvalidate\(\)/g) || []).length >= 10, '숫자 기억 비우기는 전부 cntInvalidate()(세대 번호) — 손으로 _cnt = null 안 씀', (NEW_SRC.match(/cntInvalidate\(\)/g) || []).length);
        ok((NEW_SRC.match(/talkInvalidate\(\)/g) || []).length >= 8, '톡톡 목록 기억 비우는 곳 수 유지(8곳 이상)', (NEW_SRC.match(/talkInvalidate\(\)/g) || []).length);
        const UI = fs.readFileSync(path.join(ROOT, 'public', 'ao-inbox.js'), 'utf8');
        ok(UI.includes('if (r.body.counts) { setCounts(r.body.counts, true); I.cAt = Date.now(); } else { setCounts(null, true); loadCounts(); }') && UI.includes('if (n) I.counts = n;'), '화면: 목록 응답의 숫자가 null 이면 옛 숫자를 그대로 두고 /counts 를 바로 부름');
        ok(SRV.split("\n    if ((added || updatedCnt) && typeof inboxChanged === 'function') inboxChanged();").length - 1 === 2 && SRV.split('inboxChanged()').length - 1 === 3 && /slowNote: slowApiNote,/.test(SRV) && /function inboxChanged\(\) \{ try \{ inboxThreads\.invalidate\(\); \}/.test(SRV), '서버: 상품문의·고객문의 수집 회차 끝에 1번씩만 기억 비움(줄마다 아님 · 2곳) · 느림 기록 고리 연결');
        ok(SRV.includes("app.use('/api/agent-office/notify-logs', (req, res, next) => { if (req.method === 'GET' && req.path === '/')") && SRV.includes("'confirmneed', 'slowapi'];"), '서버: 알림 발송 이력 걸린 시간 재기 · 알림 종류 slowapi');
        ok(!/naver_auto_collect[^\n]*(slow|stats|1433)/i.test(SRV), '새 타이머 키(naver_auto_collect 줄) 없음');

        console.log('⑥ 느린 조회 기록 · 알림(server.js 구간을 떼어 실행)');
        const slowSrc = cut(SRV, '// ===== #1433 느린 화면 조회 기록 — 시작', '// ===== #1433 느린 화면 조회 기록 — 끝');
        const mkSlow = (o) => { const cfg = {}; const sent = []; const st = Object.assign({ on: true, quiet: false, sets: 0 }, o);
            const f = new Function('process', 'naverCfgGet', 'naverCfgSet', 'alertEnabled', 'alertQuietNow', 'notifyTelegram', 'console', 'const ownerSms = { alert: (k, t) => notifyTelegram(t) };\n' + slowSrc + '\nreturn { slowApiNote, slowApiWrite, reset: () => { _slowApi = null; } };');
            const api = f({ env: { RENDER: st.render === false ? '' : '1' } }, async k => cfg[k] ? JSON.parse(JSON.stringify(cfg[k])) : null, async (k, v) => { st.sets++; cfg[k] = JSON.parse(JSON.stringify(v)); }, async k => { st.asked = k; return st.on; }, async () => st.quiet, async t => { sent.push(t); return 'sent'; }, { error() { }, log() { } });
            return { api, cfg, sent, st }; };
        { const S = mkSlow(); await S.api.slowApiNote('손님 연락 목록', 2999); ok(S.st.sets === 0 && !S.cfg.slow_api, '기준(3초) 아래는 안 적음');
          for (let i = 0; i < 29; i++) await S.api.slowApiNote('손님 연락 목록', 3100 + i * 10); await S.api.slowApiNote('알림 발송 이력', 5400);
          ok(S.sent.length === 0 && S.cfg.slow_api.by['손님 연락 목록'].n === 29 && S.cfg.slow_api.by['알림 발송 이력'].n === 1, '#1438 29번째까지는 기록만(알림 0)', S.cfg.slow_api);
          await S.api.slowApiNote('손님 연락 목록', 4600);
          ok(S.sent.length === 1 && S.sent[0] === '⚠️ 대표 확인 요망 — 에이전트 오피스 「손님 연락」 탭 목록이 느려졌을 수 있어요\n· 오늘 3초 넘게 걸린 조회: 30번 (가장 느린 것 4.6초 · 마지막 ' + S.cfg.slow_api.by['손님 연락 목록'].last + ')\n· 서버를 다시 켠 직후 한두 번은 느릴 수 있어요. 계속 느리면 에이전트 오피스나 터미널에 「느린 조회 확인해 줘」라고 해 주세요.' && S.st.asked === 'slowapi', '#1438 30번째에 1통 · 풀어 쓴 글(갈래 없는 길 = 「가장 느렸던 곳」 줄 없음)', S.sent);
          await S.api.slowApiNote('손님 연락 목록', 3200); ok(S.sent.length === 1, '#1438 31번째 = 0통(그날 1통)');
          for (let i = 0; i < 15; i++) await S.api.slowApiNote('알림 발송 이력', 9000); ok(S.sent.length === 1 && S.cfg.slow_api.by['알림 발송 이력'].n === 16, '그날은 더 안 보냄(다른 길이 넘어도 1통)');
          const v = S.cfg.slow_api; const keys = Object.keys(v).sort().join(','); const inner = Object.values(v.by).every(b => Object.keys(b).sort().join(',') === 'last,max_ms,n' && /^\d\d:\d\d$/.test(b.last) && Number.isInteger(b.max_ms));
          const tOk = Array.isArray(v.times) && v.times.length <= 20 && v.times.every(t => Object.keys(t).every(k2 => ['at', 'path', 'ms', 'parts'].includes(k2)) && /^[0-9]{2}:[0-9]{2}:[0-9]{2}$/.test(t.at) && Number.isInteger(t.ms) && Object.keys(v.by).includes(t.path));
          ok(keys === 'alerted,by,date,times' && tOk && /^\d{4}-\d\d-\d\d$/.test(v.date) && inner, '기록 꼴 = 날짜·길 이름·횟수·최댓값·마지막 시각뿐(손님 값 없음)', v);
          S.api.reset(); await S.api.slowApiNote('손님 연락 숫자', 3500); ok(S.cfg.slow_api.by['손님 연락 목록'].n === 31 && S.cfg.slow_api.alerted === true && S.sent.length === 1, '서버가 다시 켜져도 그날 기록을 이어 씀(알림 다시 안 보냄)');
          await S.api.slowApiWrite('손님 연락 목록', 3300, Date.now() + 86400e3); ok(Object.keys(S.cfg.slow_api.by).length === 1 && S.cfg.slow_api.by['손님 연락 목록'].n === 1 && S.cfg.slow_api.alerted === false, '날이 바뀌면 그날 치로 덮어씀'); }
        { const S = mkSlow({ on: false }); for (let i = 0; i < 32; i++) await S.api.slowApiNote('손님 연락 목록', 4000); ok(S.sent.length === 0 && S.cfg.slow_api.by['손님 연락 목록'].n === 32, '알림을 꺼 두면 기록만(30번 넘어도 0통)'); }
        { const S = mkSlow({ quiet: true }); for (let i = 0; i < 32; i++) await S.api.slowApiNote('손님 연락 목록', 4000); ok(S.sent.length === 0, '밤 쉼 시간에는 안 보냄(30번 넘어도)'); S.st.quiet = false; await S.api.slowApiNote('손님 연락 목록', 4000); ok(S.sent.length === 1 && /조회: 33번/.test(S.sent[0]), '쉼이 끝난 뒤 다음 느린 조회 때 1통'); }
        { const S = mkSlow({ render: false }); for (let i = 0; i < 12; i++) await S.api.slowApiNote('손님 연락 목록', 9000); ok(S.st.sets === 0 && S.sent.length === 0, '실서버가 아니면(로컬 검증 서버) 아무것도 안 적음'); }
        { const got = []; const X = mk(NEWF, T1, { cntMs: 30000, cacheMs: 30000, slowNote: (n, ms) => { got.push([n, typeof ms]); } }); await X.m.ensure(); await call(X.app, 'GET /api/inbox/threads', { query: { ch: 'talk', scope: 'all' } }); await call(X.app, 'GET /api/inbox/counts', {});
          ok(got.some(g => g[0] === '손님 연락 목록' && g[1] === 'number') && got.some(g => g[0] === '손님 연락 숫자') && got.every(g => g.length === 2), '모듈이 느림 기록 고리에 넘기는 것 = 길 이름·걸린 시간뿐', got);
          const Y = mk(NEWF, T1, { slowNote: () => { throw new Error('x'); } }); await Y.m.ensure(); ok((await call(Y.app, 'GET /api/inbox/threads', { query: { ch: 'qna' } })).body.ok === true, '기록 고리가 터져도 목록은 정상'); }

        console.log('⑦ 새벽 통계 갱신(좁은 칸만 ANALYZE)');
        const stSrc = cut(SRV, '// #1433(대표 12/11 「시간이 지나도 다시 느려지지 않게」): 알림 이력 두 표는', 'let _dbRetBusy = false');
        await db.query(`CREATE TABLE kakao_notify_log (id SERIAL PRIMARY KEY, order_key VARCHAR(60), status VARCHAR(20), mode VARCHAR(10), confirm_status VARCHAR(20), receiver_masked VARCHAR(30), product_name VARCHAR(200), message TEXT, error TEXT, raw JSONB, created_at TIMESTAMP DEFAULT NOW(), order_at TIMESTAMP, deleted_at TIMESTAMP, resend_count INT, backfill BOOLEAN)`);
        await db.query(`INSERT INTO kakao_notify_log (order_key, status, message) SELECT 'k' || g, 'sent', repeat('글', 50) FROM generate_series(1, 200) g`);
        { const cfg = {}; const f = new Function('pool', 'naverCfgSet', 'console', stSrc + '\nreturn { dbStatsRefresh, DB_STATS_BEFORE };'); const logs = [];
          sqls.length = 0; const api = f(pool, async (k, v) => { cfg[k] = v; }, { log: s => logs.push(s), error() { } }); const out = await api.dbStatsRefresh('2026-12-12');
          const an = sqls.filter(s => /^ANALYZE /.test(s));
          ok(an.length === 1 && /^ANALYZE kakao_notify_log \(/.test(an[0]) && /\border_key\b/.test(an[0]) && /\bcreated_at\b/.test(an[0]) && /\bstatus\b/.test(an[0]) && /\bid\b/.test(an[0]), '있는 표 = 칸을 골라 ANALYZE(조건·색인 칸 포함)', an);
          ok(an[0] && !/\b(message|error|raw|product_name)\b/.test(an[0]), '넓은 글·json 칸은 뺌', an[0]);
          ok(out.tables.kakao_notify_log.ok === true && out.tables.kakao_notify_log.cols >= 9 && out.tables.lms_guide_log.ok === false && cfg.db_stats_last === out && out.date === '2026-12-12', '없는 표·실패는 삼키고 결과를 db_stats_last 에 기록', out);
          ok(sqls.some(s => /SET statement_timeout = '120s'/.test(s)) && sqls.some(s => /RESET statement_timeout/.test(s)), '문장 제한 120초를 걸고 끝나면 되돌림');
          const n = (await db.query(`SELECT count(*)::int n FROM pg_stats WHERE tablename = 'kakao_notify_log'`)).rows[0].n; ok(n > 0, '실제로 통계가 생김(pg_stats ' + n + '칸)');
          ok(api.DB_STATS_BEFORE === '07:00' && SRV.includes("if (process.env.RENDER && hhmm < DB_STATS_BEFORE) { try { await dbStatsRefresh(today); }") && SRV.indexOf('async function dbStatsRefresh') > SRV.indexOf('// ===== #579 DB 보관 정리 — 시작') && SRV.indexOf('async function dbStatsRefresh') < SRV.indexOf('// ===== #579 DB 보관 정리 — 끝'), '하루 한 번 보관 정리 갈래에 붙음 · 실서버·새벽(07시 전)에만 · #579 구간 안');
          const noConn = await f({ query: q }, async () => { }, { log() { }, error() { } }).dbStatsRefresh('2026-12-12'); ok(noConn === null, '전용 연결을 못 얻는 곳(가짜 pool)에서는 아무것도 안 함'); }

        console.log('⑧ #1436 문자 숫자 전용 고리 · 갈래별 시간');
        {
            const cp = require('child_process'), pth = require('path'), RT = pth.join(__dirname, '..');
            const lfx = x => x.split('\r\n').join('\n');
            const SMS = lfx(fs.readFileSync(pth.join(RT, 'sms', 'index.js'), 'utf8')), SMS_OLD = lfx(cp.execSync('git show ddcb49f:sms/index.js', { cwd: RT, maxBuffer: 1 << 28 }).toString('utf8'));
            const NSQL = 'SELECT (SELECT count(*)::int FROM sms_threads t WHERE ${OPEN_SQL}) AS open, (SELECT count(*)::int FROM sms_threads t WHERE ${ACTIVE_SQL}) AS unread';
            ok(SMS.split(NSQL).length - 1 === 2 && SMS_OLD.split(NSQL).length - 1 === 1, '숫자 조회 글 = 카드 묶음 것과 글자까지 같은 것이 2곳(종전 1곳 + 새 고리)');
            const a0 = SMS.indexOf('    // #1436(대표 12/12) 손님 연락 창 「숫자」 전용 고리'), a1 = SMS.indexOf("    try { require('../desk-inbox.js').hook('sms_count', () => _countSms()); } catch (e) { }\n", a0);
            const added = SMS.slice(a0, a1 + "    try { require('../desk-inbox.js').hook('sms_count', () => _countSms()); } catch (e) { }\n".length);
            { const lineOf = (src, head) => { const i = src.indexOf(head); return i < 0 ? null : src.slice(i, src.indexOf('\n', i)); };   // #1453 이 sms/index.js 를 고침(본 시각 칸·[읽음 표시]) → 「통째 같음」 대신 고리 덩이·셈 조각 줄이 그대로인지
              const SMS_1436 = lfx(cp.execSync('git show 5e083d7:sms/index.js', { cwd: RT, maxBuffer: 1 << 28 }).toString('utf8')); const b0 = SMS_1436.indexOf('    // #1436(대표 12/12) 손님 연락 창 「숫자」 전용 고리');
              ok(a0 > 0 && a1 > a0 && b0 > 0 && SMS_1436.slice(b0, b0 + added.length) === added, 'sms/index.js 새 고리 덩이 = #1436 배포 판(5e083d7)과 글자까지 같음');
              ok(['    const UNREAD_SQL = ', '    const ACTIVE_SQL = ', '    const OPEN_SQL = ', '    const HUMAN_SQL = '].every(h => { const x = lineOf(SMS, h); return x && x === lineOf(SMS_OLD, h); }), 'UNREAD·ACTIVE·OPEN·HUMAN 셈 조각 줄 = 종전(ddcb49f)과 글자까지 같음(뜻 0글자 변경)'); }
            // 새 고리 실행 — 조회 1개 · fillHints 0
            const qs = []; let hints = 0, reg = null;
            const body = added.split("require('../desk-inbox.js')").join('DESK');
            new Function('pool', 'OPEN_SQL', 'ACTIVE_SQL', 'fillHints', 'DESK', body)({ query: async q => { qs.push(q); return { rows: [{ open: 4, unread: 2, extra: 9 }] }; } }, 'OPENX', 'ACTIVEX', async () => { hints++; }, { hook: (k, fn) => { reg = { k, fn }; } });
            const got = await reg.fn();
            ok(reg.k === 'sms_count' && qs.length === 1 && hints === 0 && same(got, { open: 4, unread: 2 }) && /WHERE OPENX\) AS open, .*WHERE ACTIVEX\) AS unread/.test(qs[0]), '새 고리 = 조회 1개 · fillHints 호출 0 · { open, unread } 만', [qs.length, hints, got]);
            // 손님 연락 숫자 = 새 고리를 씀(카드 고리 0번) · 값 같음 · 새 고리가 없으면 종전 고리로
            const desk = require(pth.join(RT, 'desk-inbox.js')); const keep = { sms: desk.hook('sms'), cnt: desk.hook('sms_count') };
            let nCard = 0, nCnt = 0;
            const cap = [];
            try {
                desk.hook('sms', async () => { nCard++; return { open: 5, unread: 3, more: 0, items: [{ kind: 'sms' }] }; });
                desk.hook('sms_count', async () => { nCnt++; return { open: 5, unread: 3 }; });
                const P = mk(NEWF, T1, { slowNote: (n, ms, parts) => { cap.push({ n, ms, parts }); } });
                const v1 = await P.m.counts();
                ok(nCnt === 1 && nCard === 0 && same(v1.sms, { unread: 3, open: 5 }), '숫자 셈 = 숫자 전용 고리 1번 · 카드 묶음 고리 0번', [nCnt, nCard, v1.sms]);
                desk.hook('sms_count', null);
                const v2 = await P.m.counts();
                ok(nCnt === 1 && nCard === 1 && same(v2.sms, v1.sms) && same(v2.talk, v1.talk) && same(v2.qna, v1.qna) && same(v2.inquiry, v1.inquiry), '전용 고리가 없는 곳 = 종전 고리로 · 숫자 같음(톡톡·상품문의·고객문의 숫자도 그대로)');
                desk.hook('sms_count', async () => { throw new Error('x'); });
                ok((await P.m.counts()).sms === null && nCard === 1, '전용 고리가 실패하면 문자 숫자 null(종전 실패 꼴 그대로 · 카드 고리로 돌아가 무겁게 세지 않음)');
                desk.hook('sms_count', async () => { nCnt++; return { open: 5, unread: 3 }; });
                const card = await P.m._cardData();
                ok(nCard === 2 && card.sms && card.sms.length === 1 && card.counts.sms.open === 5, '카드(「확인 필요 문의」 칸)는 종전 고리 그대로(목록 줄 포함)');
                const r = await call(P.app, 'GET /api/inbox/counts', {});
                const c0 = cap.filter(x => x.n === '손님 연락 숫자').pop();
                ok(r.code === 200 && c0 && c0.parts && ['talk', 'qna', 'inquiry', 'sms'].every(k => Number.isInteger(c0.parts[k]) && c0.parts[k] >= 0) && Object.keys(c0.parts).length === 4 && Object.keys(r.body.counts).sort().join() === 'inquiry,qna,sms,talk', '/counts 한 번 = slowNote 에 갈래별 ms 넷(응답 꼴은 그대로)', c0);
                ok(same(r.body.counts, (await call(O.app, 'GET /api/inbox/counts', {})).body.counts) || same(Object.assign({}, r.body.counts, { sms: null }), Object.assign({}, (await call(O.app, 'GET /api/inbox/counts', {})).body.counts, { sms: null })), '톡톡·상품문의·고객문의 숫자 = 종전 판과 같음');
            } finally { desk.hook('sms', keep.sms); desk.hook('sms_count', keep.cnt); }
            // 느린 꼴 → times
            { const S = mkSlow(); await S.api.slowApiNote('손님 연락 숫자', 2999, { talk: 2000, qna: 10, inquiry: 5, sms: 900 }); ok(!S.cfg.slow_api, '3초 안 넘으면 times 도 기록 0');
              await S.api.slowApiNote('손님 연락 숫자', 5200.4, { talk: 4100.6, qna: 310, inquiry: 120, sms: 2900, name: '손님', tel: '010' });
              const t = S.cfg.slow_api.times;
              ok(t.length === 1 && same(t[0].parts, { talk: 4101, qna: 310, inquiry: 120, sms: 2900 }) && t[0].ms === 5200 && t[0].path === '손님 연락 숫자' && /^[0-9]{2}:[0-9]{2}:[0-9]{2}$/.test(t[0].at) && Object.keys(t[0]).sort().join() === 'at,ms,parts,path', 'times 한 줄 = 시각·길·ms·갈래별 ms 넷(다른 칸이 와도 안 담음)', t);
              await S.api.slowApiNote('손님 연락 목록', 3300); ok(S.cfg.slow_api.times.length === 2 && !('parts' in S.cfg.slow_api.times[1]), '갈래가 없는 길 = parts 칸 없이');
              for (let i = 0; i < 30; i++) await S.api.slowApiNote('손님 연락 숫자', 3000 + i, { talk: i, qna: 1, inquiry: 1, sms: 1 });
              const t2 = S.cfg.slow_api.times;
              ok(t2.length === 20 && t2[19].parts.talk === 29 && t2[0].parts.talk === 10 && S.cfg.slow_api.by['손님 연락 숫자'].n === 31, 'times 는 최근 20개만(횟수 셈은 종전대로 31)', [t2.length, S.cfg.slow_api.by['손님 연락 숫자']]);
              ok(S.sent.length === 1 && /조회: 30번/.test(S.sent[0]) && /「손님 연락」 탭이 느려졌을/.test(S.sent[0]), '#1438 알림 기준 30번째에 1통', S.sent);
              S.api.reset(); await S.api.slowApiNote('손님 연락 숫자', 3100, { talk: 1, qna: 1, inquiry: 1, sms: 1 }); ok(S.cfg.slow_api.times.length === 20 && S.cfg.slow_api.times[19].parts.talk === 1, '서버가 다시 켜져도 그날 times 를 이어 씀(20개 상한)');
              await S.api.slowApiWrite('손님 연락 숫자', 3300, Date.now() + 86400e3, { talk: 7, qna: 1, inquiry: 1, sms: 1 }); ok(S.cfg.slow_api.times.length === 1 && S.cfg.slow_api.times[0].parts.talk === 7 && S.cfg.slow_api.by['손님 연락 숫자'].n === 1, '날짜가 바뀌면 times 도 비우고 새로'); }
            ok(/smsCount\(\)\)\]\);/.test(fs.readFileSync(NEWF, 'utf8')) && /one\(\(\) => postThreads\('inquiry', \{ scope: 'all' \}\)\), smsOpen\(\)\]\);/.test(fs.readFileSync(NEWF, 'utf8')), 'counts 는 smsCount · 카드는 smsOpen(글자)');
        }
        console.log('⑨ #1438 느린 조회 알림 = 30번 · 풀어 쓴 글');
        {
            const S = mkSlow(); const base = Date.UTC(2026, 11, 12, 9, 20, 0);   /* KST 18:20:00 */
            for (let i = 0; i < 28; i++) await S.api.slowApiWrite('손님 연락 숫자', 3100, base + i * 1000, { talk: 1200, qna: 300, inquiry: 200, sms: 900 });
            await S.api.slowApiWrite('손님 연락 숫자', 4491, base + 203000, { talk: 3612, qna: 410, inquiry: 120, sms: 2900, tel: '010-0000-0000', name: '손님' });   /* 18:23:23 가장 느린 줄 */
            ok(S.sent.length === 0, '#1438 29번째 = 0통');
            await S.api.slowApiWrite('손님 연락 숫자', 3300, base + 205000, { talk: 100, qna: 100, inquiry: 100, sms: 3000 });
            const WANT = '⚠️ 대표 확인 요망 — 에이전트 오피스 「손님 연락」 탭이 느려졌을 수 있어요\n· 오늘 3초 넘게 걸린 조회: 30번 (가장 느린 것 4.5초 · 마지막 18:23)\n· 최근 기록 중 가장 느렸던 곳: 톡톡 3.6초 (18:23:23)\n· 서버를 다시 켠 직후 한두 번은 느릴 수 있어요. 계속 느리면 에이전트 오피스나 터미널에 「느린 조회 확인해 줘」라고 해 주세요.';
            ok(S.sent.length === 1 && S.sent[0] === WANT, '#1438 30번째 1통 · 글 전문 = 화면 이름·횟수·가장 느린 것(소수 첫째 자리 4491 → 4.5)·마지막 시각·가장 느린 줄의 가장 큰 갈래(톡톡 3.6초 · 그 줄 시각)·안내', S.sent[0]);
            ok(!/010|손님 [^연]|tel|name/.test(S.sent[0]) && S.sent[0].split('\n').length === 4, '#1438 글에 개인정보·다른 칸 0 · 4줄');
            await S.api.slowApiWrite('손님 연락 숫자', 3400, base + 206000, { talk: 1, qna: 1, inquiry: 1, sms: 1 }); ok(S.sent.length === 1, '#1438 31번째 = 0통');
            await S.api.slowApiWrite('손님 연락 숫자', 3100, base + 86400000, { talk: 1, qna: 1, inquiry: 1, sms: 1 });
            ok(S.cfg.slow_api.by['손님 연락 숫자'].n === 1 && S.cfg.slow_api.alerted === false && S.cfg.slow_api.times.length === 1, '#1438 날짜가 바뀌면 다시 0부터(1번째 · 알림 표시 지움)');
            for (let i = 0; i < 29; i++) await S.api.slowApiWrite('손님 연락 숫자', 3100, base + 86400000 + (i + 1) * 1000, { talk: 1, qna: 1, inquiry: 1, sms: 1 });
            ok(S.sent.length === 2 && /조회: 30번/.test(S.sent[1]), '#1438 다음 날 30번째에 다시 1통');
            // 갈래별 가장 큰 값 · 문자가 가장 클 때
            const S2 = mkSlow(); for (let i = 0; i < 30; i++) await S2.api.slowApiWrite('손님 연락 숫자', 3000 + i, base + i * 1000, { talk: 10, qna: 20, inquiry: 30, sms: 2900 + i });
            ok(/· 최근 기록 중 가장 느렸던 곳: 문자 2\.9초 \(18:20:29\)/.test(S2.sent[0]) && /가장 느린 것 3\.0초/.test(S2.sent[0]), '#1438 가장 느린 줄 = 마지막 줄(3029ms) · 그 줄의 가장 큰 갈래 = 문자 2.9초(2929 → 2.9 · 소수 반올림)', S2.sent[0]);
            // parts 없는 날 = 그 줄 빠짐 · 화면 이름(알림 발송 이력)
            const S3 = mkSlow(); for (let i = 0; i < 30; i++) await S3.api.slowApiWrite('알림 발송 이력', 6049, base + i * 1000);
            ok(S3.sent[0] === '⚠️ 대표 확인 요망 — 「판매현황·가격」 탭 안 알림 발송 이력이 느려졌을 수 있어요\n· 오늘 3초 넘게 걸린 조회: 30번 (가장 느린 것 6.0초 · 마지막 18:20)\n· 서버를 다시 켠 직후 한두 번은 느릴 수 있어요. 계속 느리면 에이전트 오피스나 터미널에 「느린 조회 확인해 줘」라고 해 주세요.', '#1438 갈래 없는 길 = 「가장 느렸던 곳」 줄 빠짐 · 화면 이름 「판매현황·가격」 탭 안 알림 발송 이력', S3.sent[0]);
            // 밤 쉼 · 끔 = 0통(종전)
            const S4 = mkSlow({ quiet: true }); for (let i = 0; i < 31; i++) await S4.api.slowApiWrite('손님 연락 숫자', 4000, base + i * 1000, { talk: 1, qna: 1, inquiry: 1, sms: 1 }); ok(S4.sent.length === 0, '#1438 밤 쉼 = 0통');
            const S5 = mkSlow({ on: false }); for (let i = 0; i < 31; i++) await S5.api.slowApiWrite('손님 연락 숫자', 4000, base + i * 1000, { talk: 1, qna: 1, inquiry: 1, sms: 1 }); ok(S5.sent.length === 0 && S5.st.asked === 'slowapi', '#1438 slowapi 끔 = 0통');
            ok(/const SLOW_API_MS = 3000, SLOW_API_ALERT_N = 30, SLOW_API_TIMES = 20;/.test(SRV), '#1438 기준 3초·30번·times 20(글자)');
            // 갈래 값이 전부 0 = 그 줄 생략
            const S6 = mkSlow(); for (let i = 0; i < 30; i++) await S6.api.slowApiWrite('손님 연락 숫자', 3500, base + i * 1000, { talk: 0, qna: 0, inquiry: 0, sms: 0 });
            ok(S6.sent.length === 1 && !/가장 느렸던 곳/.test(S6.sent[0]) && S6.sent[0].split('\n').length === 3, '#1438 갈래 값이 전부 0 = 「최근 기록 중 가장 느렸던 곳」 줄 생략(3줄)', S6.sent[0]);
            // 글 만들기가 던짐 = 종전 한 줄 글 · 기록은 남음
            { const HEAD = 'function slowApiAlertText(name, b, times) {'; ok(slowSrc.split(HEAD).length === 2, '#1438 글 함수 머리 1개');
              const bad = slowSrc.split(HEAD).join(HEAD + " throw new Error('글 실패 흉내');");
              const cfg = {}; const sent = []; let sets = 0;
              const api = new Function('process', 'naverCfgGet', 'naverCfgSet', 'alertEnabled', 'alertQuietNow', 'notifyTelegram', 'console', 'const ownerSms = { alert: (k, t) => notifyTelegram(t) };\n' + bad + '\nreturn { slowApiWrite };')({ env: { RENDER: '1' } }, async k => cfg[k] ? JSON.parse(JSON.stringify(cfg[k])) : null, async (k, val) => { sets++; cfg[k] = JSON.parse(JSON.stringify(val)); }, async () => true, async () => false, async t => { sent.push(t); }, { error() { }, log() { } });
              let threw = false; try { for (let i = 0; i < 30; i++) await api.slowApiWrite('손님 연락 숫자', i === 5 ? 4491 : 3100, base + i * 1000, { talk: 1, qna: 1, inquiry: 1, sms: 1 }); } catch (e) { threw = true; }
              ok(!threw && sent.length === 1 && sent[0] === '화면 조회가 느려요 — 손님 연락 숫자 30번·최대 4.5초', '#1438 글 만들기가 던지면 = 종전 한 줄 글로 1통(조회는 안 막힘)', sent);
              ok(sets === 30 && cfg.slow_api.by['손님 연락 숫자'].n === 30 && cfg.slow_api.alerted === true, '#1438 그때도 기록(slow_api)은 늘 남음 · 알림 표시', [sets, cfg.slow_api && cfg.slow_api.by]); }
            console.log('     [글 전문 예시]\n' + S.sent[0].split('\n').map(x => '     ' + x).join('\n'));
        }
    } finally { try { fs.unlinkSync(OLD_FILE); } catch (e) { /* 없음 */ } }
    console.log(`\n결과 ${pass}/${pass + fail}` + (fail ? ' — 실패 ' + fail : ' — 전부 통과'));
    process.exit(fail ? 1 : 0);
})().catch(e => { try { fs.unlinkSync(OLD_FILE); } catch (_) { } console.error('ERR', e && e.stack || e); process.exit(1); });
