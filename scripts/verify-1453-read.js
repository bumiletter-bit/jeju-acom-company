// #1453 검증 — 손님 연락(문자·톡톡·상품문의·주문문의): 열기만 해서는 안 읽음이 안 없어짐 · 답·[처리함]/[확인]·[읽음 표시]로만 · 여럿 골라 읽음 표시 · 되돌리기
//   🔴 실DB·실서버·바깥 호출 0 · DB = 이 PC 메모리 PGlite(손으로 만든 가짜 손님 글) · 발송·알림·감사 기록 = 가짜 · 포트 PORT1453(기본 3458 · 이 스크립트 안에서만)
//   실행: PGLITE_DIR=<@electric-sql/pglite 가 깔린 폴더> node scripts/verify-1453-read.js   (안 주면 ~/.akkome/pglite)
//   나중 수정이 아래를 되돌리면 깨진다: ①여는 순간 읽음 ②[읽음 표시]가 미처리까지 내림 ③읽음 시각을 now 로 덮음(고르는 사이 온 새 글이 읽음으로 넘어감) ④본 글의 폰 알림이 되살아남 ⑤되돌리기가 그 사이 답·처리함을 덮음
'use strict';
const fs = require('fs'), path = require('path'), os = require('os');
const ROOT = path.join(__dirname, '..'); const PORT = Number(process.env.PORT1453 || 3458);
const PGDIR = process.env.PGLITE_DIR || path.join(os.homedir(), '.akkome', 'pglite');
if (!fs.existsSync(path.join(PGDIR, 'node_modules', '@electric-sql', 'pglite'))) { console.log('PGLITE_DIR 필요 — ' + PGDIR); process.exit(2); }
const { PGlite } = require(path.join(PGDIR, 'node_modules', '@electric-sql', 'pglite'));
const express = require(path.join(ROOT, 'node_modules', 'express'));
let pass = 0, fail = 0; const ok = (c, m, d) => { c ? pass++ : fail++; console.log((c ? '  ✅ ' : '  ❌ ') + m + (c || d === undefined ? '' : ' — ' + JSON.stringify(d).slice(0, 700))); return !!c; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const arr = v => '{' + v.map(x => x == null ? 'NULL' : '"' + String(x).replace(/["\\]/g, '\\$&') + '"').join(',') + '}';
function mkPool(db) { const conv = v => Array.isArray(v) ? arr(v) : (v && typeof v === 'object' && !(v instanceof Date)) ? JSON.stringify(v) : v; const q = async (sql, p = []) => { const r = await db.query(sql, p.map(conv)); return { rows: r.rows, rowCount: r.affectedRows != null ? r.affectedRows : r.rows.length }; }; return { query: q, connect: async () => ({ query: q, release() { } }) }; }
const auth = (req, res, next) => { req.user = { id: 8, name: '시험직원', role: 'user' }; next(); };   // 직원 계정(관리자 아님)으로도 되는지

(async () => {
    // ════════ Ⅰ 문자(sms/index.js 실코드) ════════
    console.log('Ⅰ 문자 — 열기·답·처리함·읽음 표시·되돌리기');
    const db = new PGlite(), pool = mkPool(db);
    await db.query(`CREATE TABLE agent_office_config (key TEXT PRIMARY KEY, value JSONB, updated_at TIMESTAMP DEFAULT NOW())`);
    await db.query(`CREATE TABLE delivery_shipments (tracking text PRIMARY KEY, ship_date date NOT NULL, partner text, recipient text, phone text, addr text, option_text text, qty integer, memo text, source text DEFAULT 'index', uploaded_at timestamptz DEFAULT now(), buyer_phone text)`);   // initDB 가 색인을 거는 표(verify-1151 꼴 · 빈 표)
    await db.query(`CREATE TABLE delivery_status (tracking text PRIMARY KEY, bucket text, code text, label text, msg text, event_time text, branch text, driver_name text, driver_phone text, events jsonb, delivered boolean DEFAULT false, checked_at timestamptz DEFAULT now(), first_trouble_at timestamptz)`);
    await db.query(`ALTER TABLE delivery_shipments ADD COLUMN phone_digits text GENERATED ALWAYS AS (regexp_replace(COALESCE(phone, ''), '[^0-9]', '', 'g')) STORED`);
    await db.query(`ALTER TABLE delivery_shipments ADD COLUMN buyer_digits text GENERATED ALWAYS AS (regexp_replace(COALESCE(buyer_phone, ''), '[^0-9]', '', 'g')) STORED`);
    const cfgStore = { sms_gateway: { enabled: true, mode: 'draft', hold_sec: 0, max_chars: 1000, staff_ids: [8] } };
    const audits = [], sent = [];
    const deps = { testMode: true, pool, authMiddleware: auth,
        naverCfgGet: async k => cfgStore[k] === undefined ? null : cfgStore[k], naverCfgSet: async (k, v) => { cfgStore[k] = v; }, stateMerge: async o => { cfgStore.sms_gateway_state = Object.assign({}, cfgStore.sms_gateway_state || {}, o); },
        writeAudit: async a => { audits.push(a); }, createNotification: async () => { }, notifyTelegram: async () => { }, loadShippingHolidayInfo: async () => ({ set: new Set(), arriveOff: new Set(), reasons: new Map() }),
        qnaGenerate: async () => ({ answer: '확인 후 안내드리겠습니다.', used: [] }), cjTrack: null, deliveryUpsertStatus: null, log: { log() { }, error(...a) { console.log('   [모듈 오류]', ...a); } }, gatewaySend: async (d, b) => { sent.push(b); return { id: 'g' + sent.length }; } };
    const app = express(); app.use(express.json());
    const SMSSRC = fs.readFileSync(path.join(ROOT, 'sms', 'index.js'), 'utf8');   // 새 DB 에선 initDB 가 표를 만들기 전에 ALTER 하므로 같은 CREATE 글을 먼저 돌림(verify-1151 꼴)
    for (const t of ['sms_threads', 'sms_messages']) { const m = SMSSRC.match(new RegExp('CREATE TABLE IF NOT EXISTS ' + t + ' \\([\\s\\S]*?\\)`')); await db.query(m[0].slice(0, -1)); }
    const sms = require(path.join(ROOT, 'sms', 'index.js'))(app, deps); await sms.initDB();
    ok((await db.query(`SELECT 1 FROM information_schema.columns WHERE table_name = 'sms_threads' AND column_name = 'staff_seen_at'`)).rows.length === 1, 'initDB 가 「본 시각」 칸(staff_seen_at)을 만듦');
    const srv = await new Promise(r => { const s = app.listen(PORT, () => r(s)); }); const base = 'http://127.0.0.1:' + PORT;
    const call = async (method, u, b) => { const r = await fetch(base + u, { method, headers: { 'content-type': 'application/json', Connection: 'close' }, body: method === 'GET' ? undefined : JSON.stringify(b || {}) }); return { s: r.status, j: await r.json().catch(() => ({})) }; };
    let seq = 0;
    const th = async (o) => { const d = '0999' + String(1000000 + (++seq)); return (await pool.query(`INSERT INTO sms_threads (phone_digits, status, staff_why) VALUES ($1, $2, $3) RETURNING id`, [d, (o && o.status) || 'bot_replied', (o && o.why) || null])).rows[0].id; };
    const msgIn = async (id, body, bucket) => { await sleep(15); const r = (await pool.query(`INSERT INTO sms_messages (thread_id, direction, kind, body, sender, state, bucket) VALUES ($1, 'in', 'sms', $2, 'customer', 'received', $3) RETURNING id`, [id, body, bucket || 'other'])).rows[0]; await pool.query(`UPDATE sms_threads SET last_in_at = now(), last_in_text = $2 WHERE id = $1`, [id, body]); return Number(r.id); };
    const row = async id => { const l = (await call('GET', '/api/sms/threads?scope=all&limit=200')).j.items || []; return l.find(x => x.id === id) || null; };
    const noti = async id => ((await call('GET', '/api/sms/unread-count')).j.unread || []).filter(x => Number(x.tid) === id).length;   // 폰 알림 대상(그 대화의 글 수)
    const sum0 = (await call('GET', '/api/sms/summary')).j; ok(sum0.read_route === true, 'summary.read_route = true(화면이 [읽음 표시]를 켜는 표시)');

    // A 열기만
    const A = await th(); await msgIn(A, '귤 언제 오나요'); const a2 = await msgIn(A, '주소도 확인 부탁드려요');
    { const r0 = await row(A); ok(r0 && r0.unread === 2 && Number(r0.last_in_id) === a2, '안 읽은 글 2 · 줄에 last_in_id(마지막 손님 글)', r0 && [r0.unread, r0.last_in_id]);
      ok(await noti(A) === 2, '열기 전 = 폰 알림 대상에 글 2');
      const d = await call('GET', '/api/sms/threads/' + A); ok(d.s === 200 && d.j.thread && d.j.thread.unread === 2 && Number(d.j.thread.last_in_id) === a2, '대화를 열어도 응답의 안 읽음 = 2 그대로', d.j.thread && [d.j.thread.unread, d.j.thread.last_in_id]);
      const r1 = await row(A); ok(r1.unread === 2, '연 뒤 목록 = 안 읽음 2 그대로(종전 #635 = 0)', r1.unread);
      const s1 = (await call('GET', '/api/sms/summary')).j; ok(s1.unread_threads >= 1, 'summary.unread_threads 에 그대로 셈', s1.unread_threads);
      ok(await noti(A) === 0, '연 뒤 = 폰 알림 대상에서 빠짐(이미 본 글 알림을 되살리지 않음)');
      const pk = await call('GET', '/api/sms/threads/' + A + '?peek=1'); ok(pk.j.thread.unread === 2, '?peek=1 도 그대로'); }
    // 새 글이 오면 알림 대상에 다시
    { const a3 = await msgIn(A, '답 부탁드려요'); ok(await noti(A) === 1, '본 뒤 새 글이 오면 그 글만 폰 알림 대상에 다시(본 글 2는 안 되살아남)'); ok((await row(A)).unread === 3, '목록 안 읽음 3');
      // B 답장
      const rp = await call('POST', '/api/sms/threads/' + A + '/reply', { text: '안녕하세요 고객님 내일 발송됩니다' }); ok(rp.j.ok && (await row(A)).unread === 0, '답을 보내면 안 읽음 0', rp.j);
      await msgIn(A, '감사합니다'); ok((await row(A)).unread === 1, '그 뒤 손님 새 글 → 다시 1'); void a3; }
    // C 읽음 표시(한 건) · 사이 새 글 · 되돌리기
    const C = await th(); const c1 = await msgIn(C, '사이즈 문의요'); const c2 = await msgIn(C, '로얄과 맞나요');
    { const late = await msgIn(C, '(고르는 사이 온 새 글)');   // 화면이 c2 까지만 본 상태에서 새 글이 옴
      const r = await call('POST', '/api/sms/read-many', { items: [{ id: C, upto: c2 }] });
      ok(r.j.ok && r.j.n === 1 && r.j.needs === 0 && r.j.undo.length === 1 && r.j.undo[0].prev === null, '[읽음 표시] 1건 · 미처리 아님 · 되돌리기 재료(전 값 없음)', r.j);
      ok((await row(C)).unread === 1, '화면이 본 글(upto)까지만 읽음 = 사이에 온 새 글 1은 안 읽음으로 남음(now 로 덮지 않음)', (await row(C)).unread);
      const again = await call('POST', '/api/sms/read-many', { items: [{ id: C, upto: c1 }] }); ok(again.j.ok && again.j.n === 0, '더 앞 글로는 뒤로 안 감(n 0)', again.j);
      const u = await call('POST', '/api/sms/read-undo', { items: r.j.undo }); ok(u.j.ok && u.j.n === 1 && (await row(C)).unread === 3, '[되돌리기] → 안 읽음 3 으로 원래대로', [u.j, (await row(C)).unread]);
      const u2 = await call('POST', '/api/sms/read-undo', { items: r.j.undo }); ok(u2.j.ok && u2.j.n === 0 && u2.j.skipped === 1, '되돌리기 두 번째 = 아무것도 안 바꿈');
      const r2 = await call('POST', '/api/sms/read-many', { items: [{ id: C, upto: late }] }); ok(r2.j.n === 1 && (await row(C)).unread === 0, '마지막 글까지 읽음 표시 → 0');
      await call('POST', '/api/sms/threads/' + C + '/reply', { text: '네 로얄과 맞습니다' });
      const u3 = await call('POST', '/api/sms/read-undo', { items: r2.j.undo }); ok(u3.j.n === 0 && u3.j.skipped === 1 && (await row(C)).unread === 0, '읽음 표시 뒤 답을 보냈으면 되돌리기가 덮지 않음(그대로 0)', u3.j); }
    // D 여럿 · 답 필요 섞임
    const D1 = await th(), D2 = await th({ status: 'staff_needed', why: 'ai_judge' }), D3 = await th();
    const d1 = await msgIn(D1, '봇이 답한 글 1'), d2 = await msgIn(D2, '교환 원해요'), d3 = await msgIn(D3, '봇이 답한 글 3');
    { const o0 = (await call('GET', '/api/sms/threads?scope=open&limit=200')).j.items.map(x => x.id); ok(o0.includes(D2) && !o0.includes(D1), '미처리 목록 = 사람 몫(D2)만');
      const na = audits.length; const r = await call('POST', '/api/sms/read-many', { items: [{ id: D1, upto: d1 }, { id: D2, upto: d2 }, { id: D3, upto: d3 }, { id: 99999999, upto: 1 }, { id: 'x', upto: 'y' }] });
      ok(r.j.ok && r.j.n === 3 && r.j.needs === 1, '여럿 읽음 표시 3건 · 답이 필요한 1건을 알려 줌(없는 대화·엉뚱한 값은 건너뜀)', r.j);
      ok(audits.length === na + 1, '감사 기록 1줄', audits.length - na);
      const o1 = (await call('GET', '/api/sms/threads?scope=open&limit=200')).j.items; const x2 = o1.find(x => x.id === D2);
      ok(!!x2 && x2.unread === 0 && x2.needs_staff === true && x2.staff_why === 'ai_judge', '🔴 답이 필요한 대화 = 안 읽음만 0 · 미처리·사유는 그대로', x2 && [x2.unread, x2.needs_staff, x2.staff_why]);
      ok((await row(D1)).unread === 0 && (await row(D3)).unread === 0, '나머지 2건 안 읽음 0');
      const u = await call('POST', '/api/sms/read-undo', { items: r.j.undo }); ok(u.j.n === 3 && (await row(D1)).unread === 1 && (await row(D2)).unread === 1, '여럿 되돌리기 3건');
      // 처리함
      const dn = await call('POST', '/api/sms/threads/' + D2 + '/done', {}); const x = await row(D2); ok(dn.j.ok && dn.j.done === true && x.unread === 0 && !x.needs_staff, '[처리함] = 미처리와 안 읽음이 같이 없어짐(종전 그대로)', [dn.j.done, x.unread, x.needs_staff]);
      ok(dn.j.thread && Number(dn.j.thread.last_in_id) === d2, '[처리함] 응답의 대화 줄에도 last_in_id(점검 반영)', dn.j.thread && dn.j.thread.last_in_id);
      const hd = await call('POST', '/api/sms/threads/' + D1 + '/handled', {}); ok(hd.j.ok && (await row(D1)).unread === 0, '종전 [처리함](handled)도 안 읽음 0'); }
    // E 한도·빈 값·로그인
    { const many = Array.from({ length: 201 }, (_, i) => ({ id: i + 1, upto: 1 })); const r = await call('POST', '/api/sms/read-many', { items: many }); ok(r.s === 400 && /200건/.test(r.j.error || ''), '한 번에 200건 넘으면 400', r.j);
      ok((await call('POST', '/api/sms/read-many', { items: [] })).s === 400 && (await call('POST', '/api/sms/read-many', {})).s === 400, '빈 목록 = 400');
      ok((await call('POST', '/api/sms/read-undo', { items: [{ id: D3, prev: "now(); DROP TABLE x", set: 'x' }] })).s === 400, '되돌리기 값이 시각 꼴이 아니면 400(SQL 로 안 감)');
      const i0 = SMSSRC.indexOf("app.post('/api/sms/read-many', authMiddleware"), i1 = SMSSRC.indexOf("app.post('/api/sms/read-undo', authMiddleware"); ok(i0 > 0 && i1 > 0, '두 라우트 모두 로그인(authMiddleware) 뒤'); }
    // F 인증번호·광고·무시 = 종전대로 열면 읽음
    { const F1 = await th(); await msgIn(F1, '[Web발신] 인증번호 123456', 'otp'); await msgIn(F1, '(광고) 특가', 'ad');
      await call('GET', '/api/sms/threads/' + F1); const l = (await call('GET', '/api/sms/threads?scope=all&limit=200')).j.items.find(x => x.id === F1); ok(!l || l.unread === 0, '인증번호·광고뿐인 대화 = 열면 읽음(종전대로)', l && l.unread);
      const F2 = await th({ status: 'ignored' }); await msgIn(F2, '통신사 안내', 'carrier'); await msgIn(F2, '그냥 글');
      const d = await call('GET', '/api/sms/threads/' + F2); ok(d.j.thread && d.j.thread.unread === 0, '무시(ignored) 대화 = 열면 읽음', d.j.thread && d.j.thread.unread);
      const F3 = await th(); await msgIn(F3, '(광고) 안내', 'ad'); await msgIn(F3, '저 주문했는데요');
      const d3 = await call('GET', '/api/sms/threads/' + F3); ok(d3.j.thread.unread === 2, '광고 꼴 + 손님 글이 섞인 대화 = 열어도 그대로(손님 글을 놓치지 않음)', d3.j.thread.unread); }
    // G 전달 앱에서 직접 보낸 답
    { const G = await th(); await msgIn(G, '전화 주세요'); const d = (await pool.query(`SELECT phone_digits FROM sms_threads WHERE id = $1`, [G])).rows[0].phone_digits;
      const r = await sms.handleSent({ gateway_id: 'other-1', digits: d, body: '', state: 'sent', event_at: new Date() }); ok(r.matched === 'gateway_other' && (await row(G)).unread === 0, '전달 앱에서 직접 보낸 답 = 안 읽음 0', r);
      const G2 = await th(); await msgIn(G2, '전화 주세요'); const dd = (await pool.query(`SELECT phone_digits FROM sms_threads WHERE id = $1`, [G2])).rows[0].phone_digits;
      await sms.handleSent({ gateway_id: 'other-2', digits: dd, body: '', state: 'failed', event_at: new Date() }); ok((await row(G2)).unread === 1, '그 발신이 실패면 안 읽음 그대로'); }
    await new Promise(r => srv.close(r));

    // ════════ Ⅱ 톡톡·상품문의·주문문의(inbox-threads.js 실코드) ════════
    console.log('Ⅱ 톡톡·상품문의·주문문의 — 열기·확인·읽음 표시·되돌리기');
    const T = { logs: 'v1453_logs', qnas: 'v1453_qnas', inquiries: 'v1453_inq', outbox: 'v1453_outbox', drafts: 'v1453_drafts', reads: 'v1453_reads' };
    await db.query(`CREATE TABLE ${T.logs} (id SERIAL PRIMARY KEY, user_id TEXT, item TEXT, message TEXT, answered BOOLEAN, bot_response TEXT, staff_response TEXT, image_url TEXT, received_at TIMESTAMP, reviewed_at TIMESTAMP, reviewed_by VARCHAR(50), scenario_name TEXT, staff_at TIMESTAMPTZ, talk_store VARCHAR(10))`);
    const ddl = (t, id, ty) => `CREATE TABLE ${t} (${id} ${ty} PRIMARY KEY, raw JSONB, answered BOOLEAN, ai_status VARCHAR(10), ai_scenarios JSONB, ai_draft TEXT, posted_at TIMESTAMP, posted_by VARCHAR(50), post_error TEXT, reviewed_at TIMESTAMP, reviewed_by VARCHAR(50), collected_at TIMESTAMP DEFAULT NOW(), store VARCHAR(10))`;
    await db.query(ddl(T.qnas, 'question_id', 'BIGINT')); await db.query(ddl(T.inquiries, 'inquiry_id', 'TEXT'));
    const talkIn = (uid, text, ago, bot) => db.query(`INSERT INTO ${T.logs} (user_id, item, message, answered, bot_response, staff_response, received_at) VALUES ($1, '타이벡감귤', $2, $3, $4, '', (NOW() AT TIME ZONE 'UTC') - ($5 || ' seconds')::interval)`, [uid, text, !!bot, bot || '', String(ago)]);
    for (let u = 1; u <= 6; u++) { await talkIn('user' + u, '귤 언제 와요 ' + u, 3000 + u * 100, u <= 2 ? '' : '내일 발송돼요'); await talkIn('user' + u, '한 번 더 여쭤요 ' + u, 2000 + u * 100, u <= 2 ? '' : '확인해 드릴게요'); }   // 1·2 = 답 안 함(미처리) · 3~6 = 봇이 답함
    for (let i = 1; i <= 6; i++) {
        const ago = i * 1200, done = i > 2, iso = new Date(Date.now() - ago * 1000).toISOString(); const col = `(NOW() AT TIME ZONE 'UTC') - ('${ago}' || ' seconds')::interval`;   // 1·2 = 답 안 함 · 3~6 = 봇이 답함(posted_by auto)
        await db.query(`INSERT INTO ${T.qnas} (question_id, raw, answered, posted_at, posted_by, collected_at) VALUES ($1, $2::jsonb, $3, ${done ? col : 'NULL'}, $4, ${col})`, [1000 + i, JSON.stringify({ product_name: '타이벡감귤 ' + i, productName: '타이벡감귤 ' + i, question: '배송 언제 되나요 ' + i, createDate: iso }), done, done ? 'auto' : null]);
        await db.query(`INSERT INTO ${T.inquiries} (inquiry_id, raw, answered, posted_at, posted_by, collected_at) VALUES ($1, $2::jsonb, $3, ${done ? col : 'NULL'}, $4, ${col})`, [String(5000 + i), JSON.stringify({ title: '주문 문의 ' + i, inquiryContent: '주소 바꿔 주세요 ' + i, content: '주소 바꿔 주세요 ' + i, inquiryRegistrationDateTime: iso }), done, done ? 'auto' : null]);
    }
    const app2 = express(); app2.use(express.json()); const aud2 = [], posts = [];
    const post = async (id, text) => { posts.push([String(id), text]); return { ok: true }; };
    const it = require(path.join(ROOT, 'inbox-threads.js'))(app2, { pool, authMiddleware: auth, writeAudit: async a => { aud2.push(a); }, testMode: true, tables: T, salt: 'v1453', postQna: post, postInquiry: post });
    await it.ensure();
    const srv2 = await new Promise(r => { const s = app2.listen(PORT, () => r(s)); });
    const list = async (ch, scope) => (await call('GET', `/api/inbox/threads?ch=${ch}&scope=${scope || 'all'}`)).j.threads || [];
    const one = async (ch, id) => (await list(ch)).find(x => String(x.id) === String(id));
    const counts = async () => (await call('GET', '/api/inbox/counts')).j.counts;
    for (const ch of ['talk', 'qna', 'inquiry']) {
        console.log('  ── ' + ch);
        const l0 = await list(ch); const bot = l0.filter(x => x.unread > 0 && !x.needs_reply), need = l0.filter(x => x.unread > 0 && x.needs_reply);
        if (!ok(bot.length >= 3 && need.length >= 2, `가짜 자료 = 봇이 답한 안 읽음 ${bot.length} · 답이 필요한 안 읽음 ${need.length}`, l0.map(x => [x.id, x.unread, x.needs_reply, x.state]))) continue;
        if (ch === 'talk') ok(bot.every(x => /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(x.read_upto || '')) && l0.filter(x => !(x.unread > 0)).every(x => !('read_upto' in x)), '톡톡 줄 = 안 읽은 줄에만 read_upto(화면이 본 마지막 글 시각)', bot.map(x => x.read_upto));
        const c0 = await counts(); const B1 = bot[0], B2 = bot[1], N1 = need[0];
        // 열기만
        const d = await call('GET', `/api/inbox/threads/${ch}/${B1.id}`); const after = await one(ch, B1.id); const c1 = await counts();
        ok(d.s === 200 && d.j.thread && d.j.thread.unread === B1.unread && after.unread === B1.unread && c1[ch].unread === c0[ch].unread, '열어도 안 읽음 그대로(대화 응답·목록·탭 숫자)', [d.j.thread && d.j.thread.unread, after.unread, c1[ch].unread, c0[ch].unread]);
        // 여럿 읽음 표시 — 답 필요 섞임
        const na = aud2.length; const r = await call('POST', '/api/inbox/read-many', { ch, items: [B1, B2, N1].map(x => ({ id: x.id, upto: x.read_upto || null })).concat([{ id: ch === 'talk' ? 'zz' : 'abc!', upto: null }]) });
        ok(r.j.ok && r.j.n === 3 && r.j.needs === 1 && r.j.undo.length === 3 && r.j.counts && r.j.counts[ch].unread === c0[ch].unread - 3 && r.j.counts[ch].open === c0[ch].open, '여럿 읽음 표시 3건 · 답 필요 1건 알림 · 탭 숫자 = 안 읽음 −3 · 미처리 그대로', r.j);
        ok(aud2.length === na + 1, '감사 기록 1줄');
        const n1 = await one(ch, N1.id); ok(n1.unread === 0 && n1.needs_reply === true && (await list(ch, 'open')).some(x => String(x.id) === String(N1.id)), '🔴 답이 필요한 건 = 안 읽음만 0 · 미처리에 그대로 남음', n1 && [n1.unread, n1.needs_reply]);
        ok((await one(ch, B1.id)).unread === 0 && (await one(ch, B2.id)).unread === 0, '봇이 답한 2건 안 읽음 0');
        const r0 = await call('POST', '/api/inbox/read-many', { ch, items: [{ id: B1.id, upto: null }] }); ok(r0.j.ok && r0.j.n === 0, '이미 읽은 것 = n 0(다시 안 찍음)', r0.j);
        // 되돌리기
        const u = await call('POST', '/api/inbox/read-undo', { ch, items: r.j.undo }); const cu = await counts();
        ok(u.j.ok && u.j.n === 3 && (await one(ch, B1.id)).unread === B1.unread && (await one(ch, N1.id)).unread === N1.unread && cu[ch].unread === c0[ch].unread && cu[ch].open === c0[ch].open, '[되돌리기] → 안 읽음·숫자 원래대로', [u.j, cu[ch], c0[ch]]);
        ok(r.j.undo.every(x => /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d/.test(x.set || '')), '되돌리기 재료에 우리가 찍은 값(set)', r.j.undo);
        { const r2 = await call('POST', '/api/inbox/read-many', { ch, items: [{ id: B1.id, upto: B1.read_upto || null }] }); await sleep(1100); await call('POST', `/api/inbox/threads/${ch}/${B1.id}/read`, {});   // 그 사이 다른 읽음(지금 시각)이 찍힘
          const u2 = await call('POST', '/api/inbox/read-undo', { ch, items: r2.j.undo }); ok(r2.j.n === 1 && u2.j.ok && u2.j.n === 0 && u2.j.skipped === 1 && (await one(ch, B1.id)).unread === 0, '점검 반영: 읽음 표시 뒤 다른 읽음이 찍혔으면 되돌리기가 덮지 않음(그대로 0)', [r2.j.n, u2.j]);
          const u3 = await call('POST', '/api/inbox/read-undo', { ch, items: [{ id: B1.id, prev: null }] }); ok(u3.s === 400, '찍은 값(set) 없는 되돌리기 = 400', u3.s);
          await db.query(`DELETE FROM ${T.reads} WHERE ch = $1 AND tkey = $2`, [ch, String(B1.id)]); it.invalidate && it.invalidate(); }
        // 사이 새 글(톡톡) — 화면이 본 시각까지만 읽음
        if (ch === 'talk') {
            const B3 = bot[2]; const uid = 'user' + B3.last_text.replace(/\D/g, '').slice(-1); void uid;
            const u3 = (await db.query(`SELECT user_id FROM ${T.logs} GROUP BY user_id`)).rows.map(x => x.user_id); let who = null;
            for (const x of u3) { await db.query(`INSERT INTO ${T.logs} (user_id, item, message, answered, bot_response, staff_response, received_at) VALUES ($1, '타이벡감귤', '(고르는 사이 온 새 글)', true, '봇 답', '', (NOW() AT TIME ZONE 'UTC') - interval '5 seconds')`, [x]); it.invalidate && it.invalidate(); const now3 = await one('talk', B3.id); if (now3 && now3.unread === B3.unread + 1) { who = x; break; } await db.query(`DELETE FROM ${T.logs} WHERE message = '(고르는 사이 온 새 글)'`); it.invalidate && it.invalidate(); }
            ok(!!who, '그 대화에 새 글 1 추가(안 읽음 +1)');
            const rr = await call('POST', '/api/inbox/read-many', { ch, items: [{ id: B3.id, upto: B3.read_upto }] }); const a3 = await one('talk', B3.id);
            ok(rr.j.n === 1 && a3.unread === 1, '옛 화면이 본 글까지만 읽음 = 사이에 온 새 글 1은 안 읽음으로 남음', [rr.j.n, a3 && a3.unread]);
            const rr2 = await call('POST', '/api/inbox/read-many', { ch, items: [{ id: B3.id, upto: a3.read_upto }] }); ok(rr2.j.n === 1 && (await one('talk', B3.id)).unread === 0, '새 글까지 다시 읽음 표시 → 0');
            const fut = await call('POST', '/api/inbox/read-many', { ch, items: [{ id: bot[3].id, upto: '2099-01-01T00:00:00Z' }] }); const mk = (await db.query(`SELECT read_at <= NOW()::timestamp + interval '2 seconds' AS okk FROM ${T.reads} WHERE ch = 'talk' AND tkey = $1`, [bot[3].id])).rows[0];
            ok(fut.j.n === 1 && mk && mk.okk === true, '앞날 시각을 보내도 읽음 시각은 지금을 안 넘음');
        }
        // 확인 = 미처리와 안 읽음 같이
        const dn = await call('POST', '/api/inbox/done', { ch, id: N1.id }); const n2 = await one(ch, N1.id); ok(dn.j.ok && n2.unread === 0 && !n2.needs_reply, '[확인] = 미처리와 안 읽음이 같이 없어짐(종전 그대로)', n2 && [n2.unread, n2.needs_reply]);
        // 강제 안 읽음 → 읽음 표시
        await call('POST', `/api/inbox/threads/${ch}/${B2.id}/read`, {}); await call('POST', `/api/inbox/threads/${ch}/${B2.id}/unread`, {}); const f1 = await one(ch, B2.id);
        const rf = await call('POST', '/api/inbox/read-many', { ch, items: [{ id: B2.id, upto: f1.read_upto || null }] }); ok(f1.unread >= 1 && rf.j.n === 1 && (await one(ch, B2.id)).unread === 0, '「안 읽음으로」 해 둔 것도 [읽음 표시]로 0');
        const uf = await call('POST', '/api/inbox/read-undo', { ch, items: rf.j.undo }); ok(uf.j.ok && (await one(ch, B2.id)).unread >= 1, '되돌리기 = 「안 읽음으로」 표식까지 복원');
        // 답을 보냄(문의)
        if (ch !== 'talk') { const N2 = need[1]; const sd = await call('POST', `/api/inbox/threads/${ch}/${N2.id}/send`, { text: '안녕하세요 고객님 확인해 드렸습니다' }); const x = await one(ch, N2.id); ok(sd.j.ok !== false && posts.length > 0 && x.unread === 0 && !x.needs_reply, '답을 보내면 안 읽음·미처리 0', [sd.j, x && x.unread]); }
        const many = Array.from({ length: 201 }, (_, i) => ({ id: ch === 'talk' ? ('0000000000000000' + i.toString(16)).slice(-16) : String(9000 + i), upto: null })); const lim = await call('POST', '/api/inbox/read-many', { ch, items: many }); ok(lim.s === 400 && /200건/.test(lim.j.error || ''), '한 번에 200건 넘으면 400', lim.j);
    }
    { const SRC = fs.readFileSync(path.join(ROOT, 'inbox-threads.js'), 'utf8'); ok(SRC.includes("app.post('/api/inbox/read-many', authMiddleware") && SRC.includes("app.post('/api/inbox/read-undo', authMiddleware"), '두 라우트 모두 로그인(authMiddleware) 뒤'); }
    await new Promise(r => srv2.close(r)); await db.close();
    console.log(`\n결과 ${pass}/${pass + fail}` + (fail ? ` — 실패 ${fail}` : ' — 전부 통과'));
    process.exit(fail ? 1 : 0);
})().catch(e => { console.error('검증이 멈춤:', e); process.exit(1); });
