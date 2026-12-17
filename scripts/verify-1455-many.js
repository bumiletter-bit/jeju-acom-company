// #1455 검증(서버) — 손님 연락 「미처리 여럿 지우기」 묶음 길: POST /api/inbox/done-many(톡톡·상품문의·주문문의) · POST /api/sms/done-many(문자)
//   🔴 실DB·실서버·바깥 호출 0 · DB = 이 PC 메모리 PGlite(손으로 만든 가짜 손님 글) · 발송·알림·감사 기록 = 가짜 · 서버 = 이 스크립트 안 express(빈 포트)
//   실행: PGLITE_DIR=<@electric-sql/pglite 가 깔린 폴더> node scripts/verify-1455-many.js   (안 주면 ~/.akkome/pglite)
//   보는 것: 묶음 = 한 건 [확인]/[처리함]과 같은 결과 · 미처리가 아닌 대화는 건너뜀 · 고른 뒤 손님 새 글이 온 대화는 건너뛰고 건수 알림 · 되돌리기(그 사이 새 글·답이 있으면 그대로 둠)
//           · 문자 = 보내려던 봇 답 취소 건수(되돌려도 살아나지 않음) · 감사 기록 · 200건 상한 · 한 건 길 응답 꼴 무회귀 · 읽음 표시(#1453)는 미처리를 안 건드림
//   scripts/verify-1455-ui.js 가 이 파일의 world() 를 불러 쓴다(가짜 세계 한 벌).
'use strict';
const fs = require('fs'), path = require('path'), os = require('os');
const ROOT = path.resolve(__dirname, '..');
const PGDIR = process.env.PGLITE_DIR || path.join(os.homedir(), '.akkome', 'pglite');
if (!fs.existsSync(path.join(PGDIR, 'node_modules', '@electric-sql', 'pglite'))) { console.log('PGLITE_DIR 필요 — ' + PGDIR); process.exit(2); }
const { PGlite } = require(path.join(PGDIR, 'node_modules', '@electric-sql', 'pglite'));
const express = require(path.join(ROOT, 'node_modules', 'express'));
let pass = 0, fail = 0; const ok = (c, m, d) => { c ? pass++ : fail++; console.log((c ? '  ✅ ' : '  ❌ ') + m + (c || d === undefined ? '' : ' — ' + JSON.stringify(d).slice(0, 700))); return !!c; };
const arr = v => '{' + v.map(x => x == null ? 'NULL' : '"' + String(x).replace(/["\\]/g, '\\$&') + '"').join(',') + '}';
function mkPool(db) { const conv = v => Array.isArray(v) ? arr(v) : (v && typeof v === 'object' && !(v instanceof Date)) ? JSON.stringify(v) : v; const q = async (sql, p = []) => { const r = await db.query(sql, p.map(conv)); return { rows: r.rows, rowCount: r.affectedRows != null ? r.affectedRows : r.rows.length }; }; return { query: q, connect: async () => ({ query: q, release() { } }) }; }
const T = { logs: 'v1455_logs', qnas: 'v1455_qnas', inquiries: 'v1455_inq', outbox: 'v1455_outbox', drafts: 'v1455_drafts', reads: 'v1455_reads' };

async function world(opt) {
    const db = new PGlite(), pool = mkPool(db);
    await db.query(`CREATE TABLE agent_office_config (key TEXT PRIMARY KEY, value JSONB, updated_at TIMESTAMP DEFAULT NOW())`);
    await db.query(`CREATE TABLE delivery_shipments (tracking text PRIMARY KEY, ship_date date NOT NULL, partner text, recipient text, phone text, addr text, option_text text, qty integer, memo text, source text DEFAULT 'index', uploaded_at timestamptz DEFAULT now(), buyer_phone text)`);
    await db.query(`CREATE TABLE delivery_status (tracking text PRIMARY KEY, bucket text, code text, label text, msg text, event_time text, branch text, driver_name text, driver_phone text, events jsonb, delivered boolean DEFAULT false, checked_at timestamptz DEFAULT now(), first_trouble_at timestamptz)`);
    await db.query(`ALTER TABLE delivery_shipments ADD COLUMN phone_digits text GENERATED ALWAYS AS (regexp_replace(COALESCE(phone, ''), '[^0-9]', '', 'g')) STORED`);
    await db.query(`ALTER TABLE delivery_shipments ADD COLUMN buyer_digits text GENERATED ALWAYS AS (regexp_replace(COALESCE(buyer_phone, ''), '[^0-9]', '', 'g')) STORED`);
    const cfgStore = { sms_gateway: { enabled: true, mode: 'draft', hold_sec: 0, max_chars: 1000, staff_ids: [8] } };
    const auth = (req, res, next) => { req.user = { id: 8, name: '시험직원', role: 'user' }; next(); };
    const app = express(); app.use(express.json()); const audits = [];
    const SMSSRC = fs.readFileSync(path.join(ROOT, 'sms', 'index.js'), 'utf8');
    for (const t of ['sms_threads', 'sms_messages']) { const m = SMSSRC.match(new RegExp('CREATE TABLE IF NOT EXISTS ' + t + ' \\([\\s\\S]*?\\)`')); await db.query(m[0].slice(0, -1)); }
    const sms = require(path.join(ROOT, 'sms', 'index.js'))(app, { testMode: true, pool, authMiddleware: auth,
        naverCfgGet: async k => cfgStore[k] === undefined ? null : cfgStore[k], naverCfgSet: async (k, v) => { cfgStore[k] = v; }, stateMerge: async o => { cfgStore.sms_gateway_state = Object.assign({}, cfgStore.sms_gateway_state || {}, o); },
        writeAudit: async a => { audits.push(a); }, createNotification: async () => { }, notifyTelegram: async () => { }, loadShippingHolidayInfo: async () => ({ set: new Set(), arriveOff: new Set(), reasons: new Map() }),
        qnaGenerate: async () => ({ answer: '확인 후 안내드리겠습니다.', used: [] }), cjTrack: null, deliveryUpsertStatus: null, log: { log() { }, error() { } }, gatewaySend: async () => ({ id: 'g' }) });
    await sms.initDB();
    // 문자: 1~4 = 봇이 답한 안 읽음 · 5·6 = 사람 몫(미처리) 안 읽음 · 7·8 = 읽은 대화
    for (let i = 1; i <= 8; i++) {
        const need = i === 5 || i === 6, read = i >= 7;
        const id = (await pool.query(`INSERT INTO sms_threads (phone_digits, status, staff_why, staff_read_at) VALUES ($1, $2, $3, ${read ? 'now()' : 'NULL'}) RETURNING id`, ['0999' + (2000000 + i), need ? 'staff_needed' : 'bot_replied', need ? 'ai_judge' : null])).rows[0].id;
        for (let k = 0; k < (i % 2 ? 2 : 1); k++) await pool.query(`INSERT INTO sms_messages (thread_id, direction, kind, body, sender, state, bucket, created_at, event_at) VALUES ($1, 'in', 'sms', $2, 'customer', 'received', 'other', now() - ($3 || ' minutes')::interval, now() - ($3 || ' minutes')::interval)`, [id, (need ? '교환하고 싶어요 ' : '귤 언제 도착하나요 ') + i + '-' + k, String(i * 10 + 5 - k)]);
        if (!need) await pool.query(`INSERT INTO sms_messages (thread_id, direction, kind, body, sender, state, bucket, created_at, event_at) VALUES ($1, 'out', 'sms', '내일 발송될 예정입니다', 'bot', 'delivered', 'other', now() - ($2 || ' minutes')::interval, now() - ($2 || ' minutes')::interval)`, [id, String(i * 10 + 20)]);
        await pool.query(`UPDATE sms_threads SET last_in_at = now() - ($2 || ' minutes')::interval, last_in_text = $3 WHERE id = $1`, [id, String(i * 10 + 4), (need ? '교환하고 싶어요 ' : '귤 언제 도착하나요 ') + i]);
    }
    await db.query(`CREATE TABLE ${T.logs} (id SERIAL PRIMARY KEY, user_id TEXT, item TEXT, message TEXT, answered BOOLEAN, bot_response TEXT, staff_response TEXT, image_url TEXT, received_at TIMESTAMP, reviewed_at TIMESTAMP, reviewed_by VARCHAR(50), scenario_name TEXT, staff_at TIMESTAMPTZ, talk_store VARCHAR(10))`);
    const ddl = (t, id, ty) => `CREATE TABLE ${t} (${id} ${ty} PRIMARY KEY, raw JSONB, answered BOOLEAN, ai_status VARCHAR(10), ai_scenarios JSONB, ai_draft TEXT, posted_at TIMESTAMP, posted_by VARCHAR(50), post_error TEXT, reviewed_at TIMESTAMP, reviewed_by VARCHAR(50), collected_at TIMESTAMP DEFAULT NOW(), store VARCHAR(10))`;
    await db.query(ddl(T.qnas, 'question_id', 'BIGINT')); await db.query(ddl(T.inquiries, 'inquiry_id', 'TEXT'));
    for (let u = 1; u <= 7; u++) for (let k = 0; k < 2; k++) await db.query(`INSERT INTO ${T.logs} (user_id, item, message, answered, bot_response, staff_response, received_at) VALUES ($1, '타이벡감귤', $2, $3, $4, '', (NOW() AT TIME ZONE 'UTC') - ($5 || ' seconds')::interval)`, ['user' + u, '귤 언제 와요 ' + u + '-' + k, u > 2, u > 2 ? '내일 발송돼요' : '', String(u * 900 + 300 - k * 60)]);   // 1·2 = 답 안 함 · 3~7 = 봇이 답함
    for (let i = 1; i <= 7; i++) {
        const ago = i * 1200, done = i > 2, iso = new Date(Date.now() - ago * 1000).toISOString(); const col = `(NOW() AT TIME ZONE 'UTC') - ('${ago}' || ' seconds')::interval`;
        await db.query(`INSERT INTO ${T.qnas} (question_id, raw, answered, posted_at, posted_by, collected_at) VALUES ($1, $2::jsonb, $3, ${done ? col : 'NULL'}, $4, ${col})`, [1000 + i, JSON.stringify({ product_name: '고당도 타이벡감귤 가정용 선물용 ' + i, productName: '고당도 타이벡감귤 가정용 선물용 ' + i, question: '배송 언제 되나요 ' + i, answer: done ? '내일 발송됩니다' : '', createDate: iso }), done, done ? 'auto' : null]);
        await db.query(`INSERT INTO ${T.inquiries} (inquiry_id, raw, answered, posted_at, posted_by, collected_at) VALUES ($1, $2::jsonb, $3, ${done ? col : 'NULL'}, $4, ${col})`, [String(5000 + i), JSON.stringify({ title: '주문 문의 ' + i, inquiryContent: '주소 바꿔 주세요 ' + i, inquiryRegistrationDateTime: iso }), done, done ? 'auto' : null]);
    }
    const post = async () => ({ ok: true });
    const it = require(path.join(ROOT, 'inbox-threads.js'))(app, { pool, authMiddleware: auth, writeAudit: async a => { audits.push(a); }, testMode: true, tables: T, salt: 'v1455', doneWaitMs: 3000, ...((opt && opt.inbox) || {}), postQna: post, postInquiry: post });
    await it.ensure();
    const srv = await new Promise(r => { const s = app.listen(0, () => r(s)); });
    return { url: 'http://127.0.0.1:' + srv.address().port, pool, db, audits, T, keyOf: it.keyOf, close: async () => { srv.close(); await db.close(); } };
}

async function main() {
    const W = await world(); const { pool, audits, T } = W;
    const call = async (p, body) => { const r = await fetch(W.url + p, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, body: await r.json().catch(() => ({})) }; };
    const list = async (ch, scope) => (await call(`/api/inbox/threads?ch=${ch}&scope=${scope || 'all'}`)).body.threads || [];
    const smsList = async scope => (await call('/api/sms/threads?scope=' + (scope || 'all'))).body.threads || (await call('/api/sms/threads?scope=' + (scope || 'all'))).body.items || [];

    console.log('── 톡톡');
    {
        const all = await list('talk'); const need = all.filter(x => x.needs_reply), rest = all.filter(x => !x.needs_reply);
        ok(need.length === 2 && rest.length >= 4, `처음 = 미처리 ${need.length} · 그 밖 ${rest.length}`);
        let r = await call('/api/inbox/done-many', { ch: 'talk', items: [] }); ok(r.status === 400, '빈 묶음 = 400', r);
        r = await call('/api/inbox/done-many', { ch: 'talk', items: Array.from({ length: 201 }, (_, i) => ({ id: ('0000000000000000' + i.toString(16)).slice(-16) })) }); ok(r.status === 400 && /200건/.test(r.body.error || ''), '201건 = 400(한 번에 200건)', r.body);
        r = await call('/api/inbox/done-many', { ch: 'talk', items: [{ id: 'zz' }, { id: "x' OR 1=1" }] }); ok(r.status === 400, '꼴이 틀린 id 만 = 400', r.body);
        // 미처리 아닌 대화 + 없는 대화는 건너뜀
        const a0 = audits.length;
        r = await call('/api/inbox/done-many', { ch: 'talk', items: [{ id: rest[0].id, seen: rest[0].last_at }, { id: 'abcdefabcdef0123' }] });
        ok(r.status === 200 && r.body.n === 0 && r.body.skipped === 2 && audits.length === a0, '미처리가 아닌 대화·없는 대화 = 건너뜀(n 0 · 감사 기록 없음)', r.body);
        ok((await list('talk')).filter(x => x.done).length === 0, '건너뛴 대화에 [확인] 표식이 안 찍힘');
        // 고른 뒤 손님 새 글 → 그 대화만 건너뜀
        const uidOf = async th => { for (let u = 1; u <= 7; u++) { const d = await call('/api/inbox/threads/talk/' + th.id); const first = (d.body.messages || [])[0]; if (first && first.body.includes(' ' + u + '-')) return 'user' + u; } return null; };
        const uB = await uidOf(need[1]);
        await pool.query(`INSERT INTO ${T.logs} (user_id, item, message, answered, bot_response, staff_response, received_at) VALUES ($1, '타이벡감귤', '아직도 안 왔어요', false, '', '', (NOW() AT TIME ZONE 'UTC'))`, [uB]);
        r = await call('/api/inbox/done-many', { ch: 'talk', items: need.map(x => ({ id: x.id, seen: x.last_at })) });
        ok(r.status === 200 && r.body.n === 1 && r.body.skipped_new === 1 && r.body.ids.length === 1 && r.body.ids[0] === need[0].id, `2건 고름 → 1건 처리 · 새 글 온 1건 건너뜀`, r.body);
        ok(r.body.counts && r.body.counts.talk && r.body.counts.talk.open === 1, '응답 counts.talk.open = 1', r.body.counts && r.body.counts.talk);
        const au = audits[audits.length - 1]; ok(au && au.changes.after.done_many === 1 && au.changes.after.skipped_new === 1 && au.source === 'inbox_threads' && !/user\d/.test(JSON.stringify(au.changes)), '감사 기록 1건(건수 · 가린 열쇠만)', au && au.changes);
        const l2 = await list('talk'); const A = l2.find(x => x.id === need[0].id), B = l2.find(x => x.id === need[1].id);
        ok(A.done && !A.needs_reply && A.unread === 0, '처리한 대화 = 확인함 · 미처리 아님 · 안 읽음 0', A);
        ok(B.needs_reply && !B.done && B.unread > 0, '새 글 온 대화 = 미처리·안 읽음 그대로', B);
        // 한 건 [확인]과 같은 결과인지 = 같은 대화를 되돌린 뒤 한 건 길로 해서 견줌
        const snap = async id => (await pool.query(`SELECT count(*) FILTER (WHERE reviewed_at IS NOT NULL)::int AS rv, max(reviewed_by) AS by FROM ${T.logs} WHERE user_id = $1`, [await uidOf(need[0])])).rows[0];
        const sMany = await snap();
        r = await call('/api/inbox/done-many', { ch: 'talk', undo: true, items: [{ id: need[0].id }, { id: need[1].id }] });
        ok(r.body.n === 1 && r.body.skipped === 1, '되돌리기 = [확인]된 1건만(아직 미처리인 대화는 건너뜀)', r.body);
        ok((await list('talk')).find(x => x.id === need[0].id).needs_reply === true, '되돌린 대화 = 다시 미처리');
        r = await call('/api/inbox/done', { ch: 'talk', id: need[0].id }); const sOne = await snap();
        ok(r.status === 200 && r.body.done === true && JSON.stringify(sOne) === JSON.stringify(sMany), '한 건 [확인]과 묶음의 DB 결과가 같음', [sOne, sMany]);
        // 답한 뒤에는 되돌리기가 안 건드림
        await pool.query(`UPDATE ${T.logs} SET staff_response = '[에이전트오피스·시험직원] 내일 보내 드려요' WHERE id = (SELECT max(id) FROM ${T.logs} WHERE user_id = $1)`, [await uidOf(need[0])]);
        r = await call('/api/inbox/done-many', { ch: 'talk', undo: true, items: [{ id: need[0].id }] });
        ok(r.body.n === 0 && r.body.skipped === 1, '그 사이 직원이 답한 대화 = 되돌리기 건너뜀', r.body);
    }
    for (const ch of ['qna', 'inquiry']) {
        console.log('── ' + (ch === 'qna' ? '상품문의' : '주문문의'));
        const all = await list(ch); const need = all.filter(x => x.needs_reply), rest = all.filter(x => !x.needs_reply);
        ok(need.length === 2 && rest.length === 5, `처음 = 미처리 ${need.length} · 그 밖 ${rest.length}`);
        let r = await call('/api/inbox/done-many', { ch, items: need.map(x => ({ id: x.id, seen: x.last_at })).concat([{ id: rest[0].id, seen: rest[0].last_at }, { id: '99999' }]) });
        ok(r.status === 200 && r.body.n === 2 && r.body.skipped === 2 && r.body.skipped_new === 0, '미처리 2건 처리 · 답한 문의·없는 문의 건너뜀', r.body);
        const l2 = await list(ch); ok(l2.filter(x => x.needs_reply).length === 0 && l2.filter(x => x.done).length === 2 && r.body.counts[ch].open === 0, '미처리 0 · 확인함 2 · counts 0');
        const tb = ch === 'qna' ? T.qnas : T.inquiries, idc = ch === 'qna' ? 'question_id' : 'inquiry_id';
        const rb = (await pool.query(`SELECT reviewed_by FROM ${tb} WHERE ${idc}::text = $1`, [need[0].id])).rows[0]; ok(rb.reviewed_by === '시험직원', '확인한 사람 이름이 찍힘(한 건 길과 같은 칸)', rb);
        r = await call('/api/inbox/done-many', { ch, undo: true, items: r.body.ids.map(id => ({ id })) });
        ok(r.body.n === 2 && (await list(ch)).filter(x => x.needs_reply).length === 2, '되돌리기 2건 → 다시 미처리 2');
        // seen 이 다르면(화면이 본 글과 다름) 건너뜀
        r = await call('/api/inbox/done-many', { ch, items: [{ id: need[0].id, seen: '2020-01-01T00:00:00Z' }, { id: need[1].id }] });
        ok(r.body.n === 1 && r.body.skipped_new === 1, 'seen 이 지금 값과 다른 대화는 건너뜀 · seen 없는 것은 처리', r.body);
        r = await call('/api/inbox/done', { ch, id: need[1].id, undo: true }); ok(r.status === 200 && r.body.done === false && 'counts' in r.body, '한 건 길 되돌리기 응답 꼴 그대로({ ok, done, counts })', Object.keys(r.body));
    }
    console.log('── 읽음 표시(#1453)는 미처리를 안 건드림');
    {
        const all = await list('qna'); const need = all.filter(x => x.needs_reply);
        const r = await call('/api/inbox/read-many', { ch: 'qna', items: all.filter(x => x.unread > 0).map(x => ({ id: x.id, upto: x.read_upto || null })) });
        ok(r.status === 200 && (await list('qna')).filter(x => x.needs_reply).length === need.length, `읽음 표시 ${r.body.n}건 뒤에도 미처리 ${need.length}건 그대로`);
    }
    console.log('── 문자');
    {
        const q = async () => (await pool.query(`SELECT id, status, staff_why, draft_text, done_json, staff_read_at IS NOT NULL AS rd, (SELECT max(m.id) FROM sms_messages m WHERE m.thread_id = t.id AND m.direction = 'in') AS lin FROM sms_threads t ORDER BY id`)).rows;
        const t0 = await q(); const need = t0.filter(x => x.staff_why), rest = t0.filter(x => !x.staff_why);
        ok(need.length === 2, `처음 = 미처리 ${need.length}`);
        const sum = (await call('/api/sms/summary')).body; ok(sum.done_many_route === true && sum.done_route === true && sum.read_route === true, '요약에 done_many_route 표식', [sum.done_many_route]);
        let r = await call('/api/sms/done-many', { items: [] }); ok(r.status === 400, '빈 묶음 = 400');
        r = await call('/api/sms/done-many', { items: Array.from({ length: 201 }, (_, i) => ({ id: i + 1, seen: 1 })) }); ok(r.status === 400 && /200건/.test(r.body.error || ''), '201건 = 400');
        r = await call('/api/sms/done-many', { items: [{ id: 'abc' }, { id: -3 }] }); ok(r.status === 400, '꼴이 틀린 id 만 = 400');
        const a0 = audits.length;
        r = await call('/api/sms/done-many', { items: [{ id: rest[0].id, seen: Number(rest[0].lin) }, { id: 99999, seen: 1 }] });
        ok(r.body.n === 0 && r.body.skipped === 2 && audits.length === a0, '미처리가 아닌 대화·없는 대화 = 건너뜀', r.body);
        // 보내려던 봇 답(곧 발송) 1건 + 손님 새 글 1건
        await pool.query(`INSERT INTO sms_messages (thread_id, direction, kind, body, sender, state, bucket, send_after, created_at, event_at) VALUES ($1, 'out', 'sms', '확인 후 안내드리겠습니다', 'bot', 'queued', 'other', now() + interval '1 hour', now(), now())`, [need[0].id]);
        await pool.query(`INSERT INTO sms_messages (thread_id, direction, kind, body, sender, state, bucket, created_at, event_at) VALUES ($1, 'in', 'sms', '아직도 답이 없네요', 'customer', 'received', 'other', now(), now())`, [need[1].id]);
        r = await call('/api/sms/done-many', { items: need.map(x => ({ id: x.id, seen: Number(x.lin) })) });
        ok(r.body.n === 1 && r.body.skipped_new === 1 && r.body.cancelled === 1 && r.body.ids[0] === need[0].id && r.body.open_threads === 1, '2건 고름 → 1건 처리 · 새 글 온 1건 건너뜀 · 봇 답 취소 1건 · 미처리 1', r.body);
        const t1 = await q(); const A = t1.find(x => x.id === need[0].id), B = t1.find(x => x.id === need[1].id);
        ok(A.status === 'staff_replied' && !A.staff_why && A.done_json && A.done_json.why === 'ai_judge' && A.rd, '처리한 대화 = 한 건 [처리함]과 같은 상태(staff_replied · 사유 내림 · done_json 에 원래 사유 · 읽음)', A);
        ok(B.status === 'staff_needed' && B.staff_why === 'ai_judge' && !B.done_json, '새 글 온 대화 = 그대로', B);
        const qd = (await pool.query(`SELECT state, fail_reason FROM sms_messages WHERE thread_id = $1 AND direction = 'out' AND sender = 'bot' ORDER BY id DESC LIMIT 1`, [need[0].id])).rows[0];
        ok(qd.state === 'cancelled' && qd.fail_reason === 'cancelled:handled', '보내려던 봇 답 = 취소됨(한 건 길과 같은 표식)', qd);
        ok(audits.slice(a0).filter(a => a.targetType === 'sms_thread' && a.changes.after.done === true).length === 1, '감사 기록 = 처리한 대화마다 1건(한 건 길과 같은 꼴)');
        // 되돌리기
        r = await call('/api/sms/done-many', { undo: true, items: [{ id: need[0].id }, { id: need[1].id }] });
        ok(r.body.n === 1 && r.body.skipped === 1 && r.body.open_threads === 2, '되돌리기 = 처리했던 1건만 · 미처리 2', r.body);
        const A2 = (await q()).find(x => x.id === need[0].id); ok(A2.status === 'staff_needed' && A2.staff_why === 'ai_judge' && !A2.done_json, '되돌린 대화 = 원래 사유·상태', A2);
        const qd2 = (await pool.query(`SELECT state FROM sms_messages WHERE thread_id = $1 AND direction = 'out' AND sender = 'bot' ORDER BY id DESC LIMIT 1`, [need[0].id])).rows[0];
        ok(qd2.state === 'cancelled', '🔴 되돌려도 취소된 봇 답은 살아나지 않음(화면이 건수를 알림)', qd2);
        // 처리 뒤 손님 새 글이 오면 되돌리기 건너뜀(한 건 길의 409 와 같은 조건)
        r = await call('/api/sms/done-many', { items: [{ id: need[0].id, seen: Number(need[0].lin) }] }); ok(r.body.n === 1, '다시 처리 1건');
        await pool.query(`UPDATE sms_threads SET last_in_at = now() + interval '1 second' WHERE id = $1`, [need[0].id]);
        r = await call('/api/sms/done-many', { undo: true, items: [{ id: need[0].id }] }); ok(r.body.n === 0 && r.body.skipped === 1, '그 뒤 손님 글이 온 대화 = 되돌리기 건너뜀', r.body);
        r = await call('/api/sms/threads/' + need[0].id + '/done', { undo: true }); ok(r.status === 409 && /되돌릴 수 없어요/.test(r.body.error || ''), '한 건 길 되돌리기도 같은 까닭으로 409(무회귀)', r.body);
        // 한 건 길 응답 꼴 무회귀
        r = await call('/api/sms/threads/' + need[1].id + '/done', {}); ok(r.status === 200 && r.body.done === true && r.body.thread && typeof r.body.open_threads === 'number' && typeof r.body.cancelled === 'number', '한 건 [처리함] 응답 꼴 그대로({ ok, done, thread, open_threads, cancelled })', Object.keys(r.body));
        r = await call('/api/sms/threads/' + need[1].id + '/done', {}); ok(r.body.noop === true && r.body.done === false, '이미 처리한 대화 한 건 길 = noop(무회귀)', r.body.noop);
        r = await call('/api/sms/threads/' + need[1].id + '/done', { undo: true }); ok(r.status === 200 && r.body.done === false, '한 건 길 되돌리기 그대로');
    }
    await W.close();
    console.log('── 톡톡 목록 기억(30초)을 켠 채 · 고른 뒤 새 글');
    {
        const W2 = await world({ inbox: { cacheMs: 30000 } }); const p2 = W2.pool, T2 = W2.T;
        const c2 = async (p, body) => { const r = await fetch(W2.url + p, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }); return r.json(); };
        const l0 = (await c2('/api/inbox/threads?ch=talk&scope=all')).threads; const need = l0.filter(x => x.needs_reply);
        ok(need.length === 2 && need.every(x => Number.isInteger(x.seen_id)) && l0.filter(x => !x.needs_reply).every(x => x.seen_id === undefined), '목록의 미처리 줄에만 seen_id(판정 줄 번호)', need.map(x => x.seen_id));
        const uA = ['user1', 'user2'].find(u => W2.keyOf(u) === need[0].id);
        await p2.query(`INSERT INTO ${T2.logs} (user_id, item, message, answered, bot_response, staff_response, received_at) VALUES ($1, '타이벡감귤', '추가로 여쭤요', false, '', '', (NOW() AT TIME ZONE 'UTC'))`, [uA]);   // 목록 기억에는 아직 없음
        const stale = (await c2('/api/inbox/threads?ch=talk&scope=all')).threads.find(x => x.id === need[0].id);
        ok(stale.last_at === need[0].last_at && stale.seen_id === need[0].seen_id, '기억된 목록에는 새 글이 아직 안 보임(시험 전제)');
        const r = await c2('/api/inbox/done-many', { ch: 'talk', items: [{ id: need[0].id, seen: need[0].last_at, seen_id: need[0].seen_id }] });
        ok(r.n === 1, '옛 글 기준으로 [확인] 1건(서버 기억도 옛 목록)', r);
        const after = (await c2('/api/inbox/threads?ch=talk&scope=all')).threads.find(x => x.id === need[0].id);
        ok(after.needs_reply === true && after.done === false && after.unread >= 1, '🔴 그 사이 온 새 글 = 미처리·안 읽음으로 남음(읽음 시각을 지금으로 덮지 않음)', after);
        const mk = (await p2.query(`SELECT (read_at <= (SELECT max(received_at) FROM ${T2.logs} WHERE user_id = $2 AND message <> '추가로 여쭤요')) AS upto FROM ${T2.reads} WHERE ch = 'talk' AND tkey = $1`, [need[0].id, uA])).rows[0];
        ok(mk && mk.upto === true, '읽음 시각 = 본 글 시각까지(지금 아님)', mk);
        // 이미 더 늦은 읽음 표식이 있으면 그대로(뒤로 안 감)
        await p2.query(`INSERT INTO ${T2.reads} (ch, tkey, read_at, read_by, forced_unread) VALUES ('talk', $1, NOW()::timestamp + interval '1 minute', 'x', false) ON CONFLICT (ch, tkey) DO UPDATE SET read_at = EXCLUDED.read_at`, [need[1].id]);
        await c2('/api/inbox/done-many', { ch: 'talk', items: [{ id: need[1].id, seen: need[1].last_at, seen_id: need[1].seen_id }] });
        const late = (await p2.query(`SELECT (read_at > NOW()::timestamp) AS kept FROM ${T2.reads} WHERE ch = 'talk' AND tkey = $1`, [need[1].id])).rows[0]; ok(late.kept === true, '더 늦은 읽음 표식은 그대로(GREATEST)', late);
        // 한 건 [확인]은 종전대로 지금 시각
        await c2('/api/inbox/done', { ch: 'talk', id: need[0].id });
        const one = (await p2.query(`SELECT (read_at >= NOW()::timestamp - interval '5 seconds') AS nowish FROM ${T2.reads} WHERE ch = 'talk' AND tkey = $1`, [need[0].id])).rows[0]; ok(one.nowish === true, '한 건 [확인]의 읽음 시각 = 지금(종전 그대로)', one);
        await W2.close();
    }
    console.log('── 같은 초에 온 톡톡 새 글');
    {
        const W3 = await world(); const p3 = W3.pool, T3 = W3.T;
        const c3 = async (p, body) => { const r = await fetch(W3.url + p, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }); return r.json(); };
        const need = (await c3('/api/inbox/threads?ch=talk&scope=open')).threads; const uA = ['user1', 'user2'].find(u => W3.keyOf(u) === need[0].id);
        await p3.query(`INSERT INTO ${T3.logs} (user_id, item, message, answered, bot_response, staff_response, received_at) SELECT user_id, item, '같은 초에 한 번 더', false, '', '', received_at FROM ${T3.logs} WHERE id = $1`, [need[0].seen_id]);
        const now = (await c3('/api/inbox/threads?ch=talk&scope=open')).threads.find(x => x.id === need[0].id);
        ok(now.last_at === need[0].last_at && now.seen_id !== need[0].seen_id, '같은 초 새 글 = last_at 은 같고 판정 줄 번호만 다름(시험 전제)', [now.last_at, now.seen_id, need[0].seen_id]);
        let r = await c3('/api/inbox/done-many', { ch: 'talk', items: [{ id: need[0].id, seen: need[0].last_at, seen_id: need[0].seen_id }] });
        ok(r.n === 0 && r.skipped_new === 1, '줄 번호가 달라 건너뜀(새 글에 [확인]이 안 찍힘)', r);
        ok((await p3.query(`SELECT count(*)::int AS n FROM ${T3.logs} WHERE user_id = $1 AND reviewed_at IS NOT NULL`, [uA])).rows[0].n === 0, '그 손님 줄에 [확인] 표식 0');
        r = await c3('/api/inbox/done-many', { ch: 'talk', items: [{ id: need[0].id, seen: now.last_at, seen_id: now.seen_id }] }); ok(r.n === 1, '새로 본 값으로는 처리됨', r);
        await W3.close();
    }
}
module.exports = { world };
if (require.main === module) main().then(() => { console.log(`\n결과 ${pass}/${pass + fail}` + (fail ? ` — 실패 ${fail}` : ' — 전부 통과')); process.exit(fail ? 1 : 0); }).catch(e => { console.log('  ❌ 검증이 멈춤: ' + (e && e.stack || e)); process.exit(1); });
