// #1453 화면 검증 — 에이전트 오피스 「손님 연락」 창(문자·톡톡·상품문의 탭)을 진짜 sms/index.js + inbox-threads.js + 진짜 화면 파일로 실클릭
//   🔴 실DB·실서버·바깥 호출 0 · DB = 이 PC 메모리 PGlite(손으로 만든 가짜 손님 글) · 화면 = scripts/_mock-610.js(포트 PORT) · /api/sms/* · /api/inbox/* = 이 스크립트 안 express(빈 포트)로 넘김
//   보는 것: 열어도 안 읽음 그대로 · 대화 머리 [읽음 표시] + 토스트 [되돌리기] · [선택] → 줄 체크·[전체 선택 n]·[읽음 표시 n] · 답 필요 n건 안내 · 범위를 바꾸면 선택 풀림 · 누름 44px · 가로 넘침 0 · 화면 오류 0 · 야간
//   실행: PGLITE_DIR=<폴더> PORT=3458 node scripts/verify-1453-ui.js [캡처 폴더]   (캡처 폴더를 주면 폭·밝기별 그림을 남김)
'use strict';
const fs = require('fs'), path = require('path'), os = require('os'), { spawn } = require('child_process');
const ROOT = path.resolve(__dirname, '..');
const PORT = Number(process.env.PORT || 3458), BASE = 'http://localhost:' + PORT;
const PGDIR = process.env.PGLITE_DIR || path.join(os.homedir(), '.akkome', 'pglite');
if (!fs.existsSync(path.join(PGDIR, 'node_modules', '@electric-sql', 'pglite'))) { console.log('PGLITE_DIR 필요 — ' + PGDIR); process.exit(2); }
const { PGlite } = require(path.join(PGDIR, 'node_modules', '@electric-sql', 'pglite'));
const express = require(path.join(ROOT, 'node_modules', 'express'));
const { chromium } = require(path.join(ROOT, 'node_modules', 'playwright'));
const SHOT = process.argv[2] ? path.resolve(process.argv[2]) : null;
let pass = 0, fail = 0; const ok = (c, m, d) => { c ? pass++ : fail++; console.log((c ? '  ✅ ' : '  ❌ ') + m + (c || d === undefined ? '' : ' — ' + JSON.stringify(d).slice(0, 600))); return !!c; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const arr = v => '{' + v.map(x => x == null ? 'NULL' : '"' + String(x).replace(/["\\]/g, '\\$&') + '"').join(',') + '}';
function mkPool(db) { const conv = v => Array.isArray(v) ? arr(v) : (v && typeof v === 'object' && !(v instanceof Date)) ? JSON.stringify(v) : v; const q = async (sql, p = []) => { const r = await db.query(sql, p.map(conv)); return { rows: r.rows, rowCount: r.affectedRows != null ? r.affectedRows : r.rows.length }; }; return { query: q, connect: async () => ({ query: q, release() { } }) }; }
const T = { logs: 'v1453u_logs', qnas: 'v1453u_qnas', inquiries: 'v1453u_inq', outbox: 'v1453u_outbox', drafts: 'v1453u_drafts', reads: 'v1453u_reads' };

async function world() {
    const db = new PGlite(), pool = mkPool(db);
    await db.query(`CREATE TABLE agent_office_config (key TEXT PRIMARY KEY, value JSONB, updated_at TIMESTAMP DEFAULT NOW())`);
    await db.query(`CREATE TABLE delivery_shipments (tracking text PRIMARY KEY, ship_date date NOT NULL, partner text, recipient text, phone text, addr text, option_text text, qty integer, memo text, source text DEFAULT 'index', uploaded_at timestamptz DEFAULT now(), buyer_phone text)`);
    await db.query(`CREATE TABLE delivery_status (tracking text PRIMARY KEY, bucket text, code text, label text, msg text, event_time text, branch text, driver_name text, driver_phone text, events jsonb, delivered boolean DEFAULT false, checked_at timestamptz DEFAULT now(), first_trouble_at timestamptz)`);
    await db.query(`ALTER TABLE delivery_shipments ADD COLUMN phone_digits text GENERATED ALWAYS AS (regexp_replace(COALESCE(phone, ''), '[^0-9]', '', 'g')) STORED`);
    await db.query(`ALTER TABLE delivery_shipments ADD COLUMN buyer_digits text GENERATED ALWAYS AS (regexp_replace(COALESCE(buyer_phone, ''), '[^0-9]', '', 'g')) STORED`);
    const cfgStore = { sms_gateway: { enabled: true, mode: 'draft', hold_sec: 0, max_chars: 1000, staff_ids: [8] } };
    const auth = (req, res, next) => { req.user = { id: 8, name: '시험직원', role: 'user' }; next(); };
    const app = express(); app.use(express.json());
    const SMSSRC = fs.readFileSync(path.join(ROOT, 'sms', 'index.js'), 'utf8');
    for (const t of ['sms_threads', 'sms_messages']) { const m = SMSSRC.match(new RegExp('CREATE TABLE IF NOT EXISTS ' + t + ' \\([\\s\\S]*?\\)`')); await db.query(m[0].slice(0, -1)); }
    const sms = require(path.join(ROOT, 'sms', 'index.js'))(app, { testMode: true, pool, authMiddleware: auth,
        naverCfgGet: async k => cfgStore[k] === undefined ? null : cfgStore[k], naverCfgSet: async (k, v) => { cfgStore[k] = v; }, stateMerge: async o => { cfgStore.sms_gateway_state = Object.assign({}, cfgStore.sms_gateway_state || {}, o); },
        writeAudit: async () => { }, createNotification: async () => { }, notifyTelegram: async () => { }, loadShippingHolidayInfo: async () => ({ set: new Set(), arriveOff: new Set(), reasons: new Map() }),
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
    const it = require(path.join(ROOT, 'inbox-threads.js'))(app, { pool, authMiddleware: auth, writeAudit: async () => { }, testMode: true, tables: T, salt: 'v1453ui', postQna: post, postInquiry: post });
    await it.ensure();
    const srv = await new Promise(r => { const s = app.listen(0, () => r(s)); });
    return { url: 'http://127.0.0.1:' + srv.address().port, close: async () => { srv.close(); await db.close(); } };
}

async function run(br, vp, dark) {
    const W = await world(); const errs = [];
    const ctx = await br.newContext(Object.assign({ viewport: vp.size, serviceWorkers: 'block', reducedMotion: 'reduce' }, vp.touch ? { isMobile: true, hasTouch: true } : {}));
    const pg = await ctx.newPage(); pg.on('pageerror', e => errs.push(String(e.message).slice(0, 200))); pg.on('dialog', d => d.accept());
    const fwd = async r => { const rq = r.request(), u = new URL(rq.url()); try { const x = await fetch(W.url + u.pathname + u.search, { method: rq.method(), headers: { 'Content-Type': 'application/json' }, body: rq.method() === 'GET' ? undefined : (rq.postData() || '{}') }); r.fulfill({ status: x.status, contentType: 'application/json', body: await x.text() }); } catch (e) { r.fulfill({ status: 502, contentType: 'application/json', body: '{"ok":false}' }); } };
    await pg.route('**/api/inbox/**', fwd); await pg.route('**/api/sms/**', fwd);
    await pg.route('**/api/agent-office/desk/inbox**', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ days: 30, counts: {}, more: { sms: 0, talk: 0, qna: 0, inquiry: 0 }, at: new Date().toISOString(), sms: [], talk: [], qna: [], inquiry: [] }) }));
    await pg.goto(BASE + '/', { waitUntil: 'domcontentloaded' });
    await pg.evaluate(d => { localStorage.setItem('jwt_token', 'mock.token.x'); localStorage.setItem('jwt_user', JSON.stringify({ id: 8, name: '시험직원', position: '대리', role: 'user' })); localStorage.setItem('akm_last_page', 'agent-office'); if (d) localStorage.setItem('akm_ao_theme', 'dark'); else localStorage.removeItem('akm_ao_theme'); }, dark);
    await pg.reload({ waitUntil: 'domcontentloaded' });
    await pg.waitForFunction(() => window.AkmInbox && window.AkmInbox.available && window.AkmInbox.available(), null, { timeout: 20000 }).catch(() => { });
    await pg.waitForTimeout(2000);
    const tap = async sel => { const l = pg.locator(sel).first(); await l.scrollIntoViewIfNeeded().catch(() => { }); if (vp.touch) await l.tap(); else await l.click(); };
    const tag = `${vp.name}${dark ? ' 야간' : ''}`;
    const cover = () => pg.evaluate(() => { const t = document.querySelector('.akm-undo'); if (!t) return { none: true }; const a = t.getBoundingClientRect(); const hit = []; for (const el of document.querySelectorAll('#sms-reply, #inb-reply, #sms-send, #inb-send')) { const b = el.getBoundingClientRect(); if (!(b.width > 0 && b.height > 0)) continue; if (a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top) hit.push(el.id); } return { hit, top: Math.round(a.top), bottom: Math.round(a.bottom), inView: a.top >= 0 && a.bottom <= innerHeight }; });   // #1453 토스트가 답 칸·보내기 단추를 가리지 않음
    const shot = async name => { if (SHOT) await pg.screenshot({ path: path.join(SHOT, `${vp.name.replace(/\s+/g, '')}${dark ? '-dark' : ''}-${name}.png`) }); };
    await tap('#desk-short-sms'); await pg.waitForTimeout(1000);
    for (const ch of ['sms', 'talk', 'qna']) {
        const P = ch === 'sms' ? 'sms' : 'inb', L = `#${P}-list`;
        await tap(`#sms-tabs .sms-tab[data-ch="${ch}"]`);
        await pg.waitForFunction(l => document.querySelectorAll(l + ' .sms-item').length >= 5, L, { timeout: 15000 }).catch(() => { });
        await pg.waitForTimeout(700);
        const rows = () => pg.evaluate(l => [...document.querySelectorAll(l + ' .sms-item')].map(li => ({ id: li.dataset.id, un: Number(li.dataset.un) || 0, badge: (li.querySelector('.sms-un') || {}).textContent || '', unread: li.classList.contains('unread'), picked: li.classList.contains('picked') })), L);
        const backList = async () => { const b = pg.locator(`#${P === 'sms' ? 'sms-th-back' : 'inb-back'}, #${P}-thread .sms-th-back`).first(); if (await b.isVisible().catch(() => false)) { vp.touch ? await b.tap() : await b.click(); await pg.waitForTimeout(500); } };
        const r0 = await rows(); const unN = r0.filter(x => x.un > 0).length;
        ok(r0.length >= 7 && unN >= 6, `[${tag} · ${ch}] 목록 ${r0.length}줄 · 안 읽은 줄 ${unN}`, r0);
        ok(await pg.locator(`#${P}-pick`).isVisible() && !(await pg.locator(`#${P}-pickbar`).isVisible()), `[${tag} · ${ch}] 평소 = [읽음 처리] 단추만 보이고 체크 칸·고르기 줄은 안 보임(#1455 이름 바뀜)`);
        // ① 열기만 → 안 읽음 그대로 · 머리 단추 = [읽음 표시](봇이 답한 대화)
        const openId = ch === 'sms' ? r0.filter(x => x.un > 0)[0].id : r0.filter(x => x.un > 0).slice(-1)[0].id;   // 문자 = 맨 위(봇 답) · 톡톡·문의 = 맨 아래 안 읽음(봇 답)
        await tap(`${L} .sms-item[data-id="${openId}"] .sms-row`); await pg.waitForTimeout(1400);
        const btn = pg.locator(`#${P}-done`);
        const bt = await btn.isVisible().catch(() => false) ? (await btn.textContent()).trim() : '(안 보임)';
        ok(bt === '읽음 표시', `[${tag} · ${ch}] 연 대화 머리 단추 = 「읽음 표시」`, bt);
        const bb = await btn.boundingBox(); ok(bb && bb.height >= (vp.touch ? 44 : 36), `[${tag} · ${ch}] 머리 단추 높이 ${bb && Math.round(bb.height)}px`);
        await shot(ch + '-1-open');
        const inThread = await rows();   // PC·펼친 폭 = 목록이 같이 보임
        const mine = inThread.find(x => x.id === openId); ok(mine && mine.un > 0 && mine.unread && !!mine.badge, `[${tag} · ${ch}] 연 뒤에도 그 줄의 안 읽음 배지 그대로(${mine && mine.badge})`, mine);
        // ② [읽음 표시] → 토스트 + [되돌리기]
        if (vp.touch) await btn.tap(); else await btn.click();
        await pg.waitForSelector('.akm-undo.show', { timeout: 6000 }).catch(() => { });
        const tt = await pg.evaluate(() => { const b = document.querySelector('.akm-undo'); return b ? b.querySelector('span').textContent : ''; });
        ok(tt === '읽음으로 표시했어요', `[${tag} · ${ch}] 토스트 「${tt}」`);
        const ub = await pg.locator('.akm-undo-btn').boundingBox(); const tb = await pg.locator('.akm-undo').boundingBox();
        ok(ub && ub.height >= 44 && ub.width >= 44 && tb && tb.x >= 0 && tb.x + tb.width <= vp.size.width + 1, `[${tag} · ${ch}] [되돌리기] 누름 ${ub && Math.round(ub.width)}×${ub && Math.round(ub.height)} · 토스트가 화면 안`, [ub, tb]);
        { const c = await cover(); ok(!c.none && c.hit.length === 0 && c.inView, `[${tag} · ${ch}] 대화 안 토스트가 답 칸·보내기 단추를 안 가림 · 화면 안`, c); }
        await shot(ch + '-2-toast');
        await pg.waitForTimeout(900);
        ok(((await rows()).find(x => x.id === openId) || {}).un === 0, `[${tag} · ${ch}] 그 줄 안 읽음 0`);
        ok(!(await btn.isVisible().catch(() => false)) || (await btn.textContent()).trim() !== '읽음 표시', `[${tag} · ${ch}] 머리 [읽음 표시] 사라짐`);
        if (vp.touch) await pg.locator('.akm-undo-btn').tap(); else await pg.locator('.akm-undo-btn').click();
        await pg.waitForTimeout(1500);
        ok(((await rows()).find(x => x.id === openId) || {}).un > 0, `[${tag} · ${ch}] [되돌리기] → 그 줄 안 읽음 되살아남`);
        await backList();
        // ③ [읽음 처리](#1455 · 종전 [선택]) → 막대가 찾기 줄 자리에 · 안 읽은 줄이 처음부터 모두 체크 · 줄 누름 = 고르기 · [전체 선택 n] · [읽음 표시 n]
        await tap(`#${P}-pick`); await pg.waitForTimeout(400);
        ok(await pg.locator(`#${P}-pickbar`).isVisible() && !(await pg.locator(`#${P}-pick`).isVisible()) && await pg.locator(`#${P}-pick-x`).isVisible(), `[${tag} · ${ch}] [읽음 처리] → 고르기 막대가 찾기 줄 자리에(끝내기 = 막대의 [취소])`);
        const allTxt = (await pg.locator(`#${P}-pick-all`).textContent()).trim(), readTxt = (await pg.locator(`#${P}-pick-read`).textContent()).trim();
        ok(allTxt === '모두 풀기' && readTxt === '읽음 표시 ' + unN && !(await pg.locator(`#${P}-pick-read`).isDisabled()), `[${tag} · ${ch}] 「${allTxt}」 · 「${readTxt}」(#1455 처음부터 모두 체크)`);
        await tap(`#${P}-pick-all`); await pg.waitForTimeout(300);   // 모두 풀고 아래부터는 종전과 같은 순서
        const geo = await pg.evaluate(([l, p]) => { const q = s => document.querySelector(s), r = e => { const b = e.getBoundingClientRect(); return [Math.round(b.width), Math.round(b.height)]; }; const row = q(l + ' .sms-item .sms-row'), ck = q(l + ' .sms-ck'), bar = q('#' + p + '-pickbar'), list = q(l);
            const title = row.querySelector('.inb-title, .sms-tail, .sms-last'); const tb = title.getBoundingClientRect(), cb = ck.getBoundingClientRect();
            return { row: r(row), ck: r(ck), all: r(q('#' + p + '-pick-all')), read: r(q('#' + p + '-pick-read')), pick: r(q('#' + p + '-pick-x')), barOver: bar.scrollWidth - bar.clientWidth, listOver: list.scrollWidth - list.clientWidth, docOver: document.documentElement.scrollWidth - window.innerWidth, gap: Math.round(tb.left - cb.right), role: row.getAttribute('role') }; }, [L, P]);
        const minH = vp.touch ? 44 : 40;
        ok(geo.row[1] >= 44 && geo.all[1] >= 44 && geo.read[1] >= 44 && geo.pick[1] >= minH && geo.ck[0] === 22, `[${tag} · ${ch}] 누름 크기 = 줄 ${geo.row[1]} · 전체 선택 ${geo.all[1]} · 읽음 표시 ${geo.read[1]} · 취소 ${geo.pick[1]} · 체크 칸 ${geo.ck[0]}`, geo);
        ok(geo.barOver <= 0 && geo.listOver <= 0 && geo.docOver <= 0 && geo.gap >= 4 && geo.role === 'checkbox', `[${tag} · ${ch}] 가로 넘침 0 · 체크 칸과 글 사이 ${geo.gap}px · role=checkbox`, geo);
        const un = (await rows()).filter(x => x.un > 0), rd = (await rows()).filter(x => x.un === 0);
        await tap(`${L} .sms-item[data-id="${un[0].id}"] .sms-row`); await tap(`${L} .sms-item[data-id="${un[1].id}"] .sms-row`); await pg.waitForTimeout(300);
        ok((await rows()).filter(x => x.picked).length === 2 && (await pg.locator(`#${P}-pick-read`).textContent()).trim() === '읽음 표시 2' && !(await pg.locator(`#${P}-thread .sms-th-head`).isVisible().catch(() => false) && vp.size.width < 700), `[${tag} · ${ch}] 줄 2개 누름 = 체크 2 · 「읽음 표시 2」 · 대화는 안 열림`);
        if (rd.length) { { const l = pg.locator(`${L} .sms-item[data-id="${rd[0].id}"] .sms-row`).first(); if (vp.touch) await l.tap({ force: true }); else await l.click({ force: true }); }   /* 못 고르는 줄(aria-disabled)도 실제로 눌러 봄 */ await pg.waitForTimeout(300); ok((await rows()).filter(x => x.picked).length === 2, `[${tag} · ${ch}] 안 읽은 글이 없는 줄은 안 골라짐`); }
        await shot(ch + '-3-pick');
        await tap(`#${P}-pick-all`); await pg.waitForTimeout(300);
        ok((await rows()).filter(x => x.picked).length === unN && (await pg.locator(`#${P}-pick-read`).textContent()).trim() === '읽음 표시 ' + unN && (await pg.locator(`#${P}-pick-all`).textContent()).trim() === '모두 풀기', `[${tag} · ${ch}] [전체 선택] = 안 읽은 ${unN}줄 전부 · 단추 「모두 풀기」`);
        // #1455 고르는 동안 찾기 줄(미처리 거름)은 막대에 자리를 내줌 → [취소]로 끝내면 선택 풀림 · 다시 들어가면 모두 체크
        ok(!(await pg.locator(ch === 'sms' ? '#sms-scope' : '#inb-open').isVisible()), `[${tag} · ${ch}] 고르는 동안 찾기 줄은 안 보임(막대가 그 자리)`);
        await tap(`#${P}-pick-x`); await pg.waitForTimeout(500);
        ok(!(await pg.locator(`#${P}-pickbar`).isVisible()) && (await rows()).filter(x => x.picked).length === 0, `[${tag} · ${ch}] [취소] = 선택 풀림`);
        await tap(`#${P}-pick`); await pg.waitForTimeout(400);
        await tap(`#${P}-pick-read`);
        await pg.waitForSelector('.akm-undo.show', { timeout: 6000 }).catch(() => { });
        const t2 = await pg.evaluate(() => { const b = document.querySelector('.akm-undo'); return b ? b.querySelector('span').textContent : ''; });
        ok(t2 === `${unN}건을 읽음으로 표시했어요 · 답이 필요한 2건은 미처리에 남아 있어요`, `[${tag} · ${ch}] 토스트 「${t2}」`);
        const tb2 = await pg.locator('.akm-undo').boundingBox(); ok(tb2 && tb2.x >= 0 && tb2.x + tb2.width <= vp.size.width + 1, `[${tag} · ${ch}] 긴 토스트도 화면 안(폭 ${tb2 && Math.round(tb2.width)})`);
        { const c = await cover(); ok(!c.none && c.hit.length === 0 && c.inView, `[${tag} · ${ch}] 여럿 토스트가 답 칸·보내기 단추를 안 가림 · 화면 안`, c); }
        await shot(ch + '-4-many');
        await pg.waitForTimeout(1300);
        const r9 = await rows(); ok(r9.every(x => x.un === 0) && !(await pg.locator(`#${P}-pickbar`).isVisible()), `[${tag} · ${ch}] 전부 안 읽음 0 · 고르기 끝남`, r9.filter(x => x.un));
        const tabN = await pg.evaluate(c => { const b = document.querySelector(`#sms-tabs .sms-tab[data-ch="${c}"] .sms-n`); return b ? b.textContent.trim() : ''; }, ch);
        await tap(ch === 'sms' ? '#sms-scope' : '#inb-open'); await pg.waitForTimeout(1000);
        const open = (await rows()).filter(x => x.id !== openId); ok(open.length === 2, `[${tag} · ${ch}] 미처리 목록에는 답이 필요한 2건이 그대로(탭 숫자 「${tabN}」)`, open);
        await tap(ch === 'sms' ? '#sms-scope' : '#inb-open'); await pg.waitForTimeout(700);
        if (vp.touch) await pg.locator('.akm-undo-btn').tap().catch(() => { }); else await pg.locator('.akm-undo-btn').click().catch(() => { });
        await pg.waitForTimeout(1500);
        ok((await rows()).filter(x => x.un > 0).length === unN, `[${tag} · ${ch}] 여럿 [되돌리기] → 안 읽은 줄 ${unN} 원래대로`);
    }
    ok(errs.length === 0, `[${tag}] 화면 오류(pageerror) 0`, errs);
    await ctx.close(); await W.close();
}

(async () => {
    if (SHOT) fs.mkdirSync(SHOT, { recursive: true });
    const mock = spawn(process.execPath, [path.join(ROOT, 'scripts', '_mock-610.js'), String(PORT)], { stdio: 'ignore' });
    await sleep(1500);
    const br = await chromium.launch();
    try {
        const VPS = [{ name: 'PC 1440', size: { width: 1440, height: 900 } }, { name: '폰 390', size: { width: 390, height: 844 }, touch: true }, { name: '폴드 펼침 720', size: { width: 720, height: 900 }, touch: true }, { name: '폴드 펼침 884', size: { width: 884, height: 1000 }, touch: true }];
        const only = process.env.ONLY ? Number(process.env.ONLY) : null;
        for (let i = 0; i < VPS.length; i++) { if (only != null && only !== i) continue; console.log('── ' + VPS[i].name); await run(br, VPS[i], false); }
        if (only == null || process.env.DARK) { console.log('── 야간(PC · 폰)'); await run(br, VPS[0], true); await run(br, VPS[1], true); }
    } catch (e) { fail++; console.log('  ❌ 검증이 멈춤: ' + (e && e.stack || e)); }
    await br.close(); mock.kill();
    console.log(`\n결과 ${pass}/${pass + fail}` + (fail ? ` — 실패 ${fail}` : ' — 전부 통과'));
    process.exit(fail ? 1 : 0);
})();
