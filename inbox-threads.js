/* #658 문의 대화 창 — 톡톡 · 상품문의 · 주문문의를 문자 전용 창과 같은 꼴(목록 · 대화 · 보내기)로 (대표 2026-10-11)
 *
 * 쓰는 법(server.js): require('./inbox-threads.js')(app, { pool, authMiddleware, writeAudit, postQna, postInquiry, generate, kick });
 *   postQna(id, text, actor) · postInquiry(id, text, actor, opts) = server.js 의 등록 함수 그대로(여기서 네이버를 직접 부르지 않는다)
 *   generate(question, product) → { answer } | null = 자동답변 엔진 1회(톡톡 [초안 만들기] 버튼을 눌렀을 때만)
 *   kick() = 톡톡 배달부(desk-inbox.js deliver)를 바로 한 번 깨움(없으면 4초 틱을 기다림)
 *
 * · 읽는 표 = message_logs(톡톡봇과 같은 DB) · naver_qnas · naver_inquiries — 「확인 필요 문의」 칸(desk-inbox.js)·문의 관리 화면과 같은 reviewed_at 을 쓴다
 *   reviewed_at([확인] 버튼 · 「확인 필요 문의」 칸·아침 정리가 보는 칸) = 이 창의 [확인](/api/inbox/done)과 **같은 표식**(#661 — 어느 쪽에서 눌러도 양쪽에서 빠진다) · 이 창에서 답을 보내 성공해도 찍는다.
 *   「확인 필요 문의」 칸(desk-inbox.js GET)은 이 모듈의 판정(cardData = scope=open 과 같은 줄)을 불러 쓴다 — 판정은 한 곳.
 *   이 창의 읽음 표식(inbox_thread_reads)은 따로다 — 🔴 #1453(대표 12/16): 열기만 해서는 읽음이 안 된다(종전 「열면 읽음」) · 답을 보냄·[확인]·[읽음 표시](한 건·여럿)로만 안 읽음이 없어진다.
 *   [읽음 표시](POST /api/inbox/read-many)는 안 읽음 숫자만 없앤다 — 답이 필요한 건의 미처리(needs_reply · reviewed_at)는 그대로. 읽음 시각 = 화면이 본 마지막 손님 글 시각(upto · now 로 덮지 않음 = 그 뒤 온 글은 안 읽음).
 * · 톡톡 보내기 = talk_outbox 에 넣고 배달 결과(sent/failed)를 최대 30초 기다린다. 카카오(kakao:)·자사몰(mall:) 손님은 볼 수만 있다.
 * · 상품문의·주문문의 보내기 = 누르면 바로 등록(대표 확정 — 고칠 때는 스마트스토어 센터). 둘이 같은 순간 눌러도 한 번만(posting_at 집기).
 * · 손님 식별값(톡톡 user_id)은 응답에 싣지 않는다 — 가린 열쇠(16자)로만 주고받는다.
 * · 표와 칸은 첫 요청 때 만든다(initDB·타이머 무접촉). 검증은 testMode + tables 로 시험용 표만 쓴다(라이브 표에 시험 줄을 넣지 않는다).
 */
'use strict';
const crypto = require('crypto');
const DRAFT = require('./inbox-talk-draft-note.js');
const INV = (() => { try { return require('./invoice-reply.js'); } catch (e) { return null; } })();   // #1151 송장번호 요청 초안   // #1107-D 톡톡 초안 = 앞 대화 맥락 조립·결과 거르기·금액 자리표

const DAYS = 30;                 // 목록·대화가 보는 기간
const FRESH_DAYS = 3, OPEN_DAYS = 14;   // 안 읽음으로 세는 기간: 봇이 답한 글은 3일 · 아무도 안 답한 글은 14일(「확인 필요 문의」 칸과 같은 기준 — 옛 자동 답이 숫자에 쌓이지 않게)
const fresh = (state, ageDays) => ageDays <= FRESH_DAYS || (state === 'open' && ageDays <= OPEN_DAYS);
const ageOf = at => { const t = Date.parse(at); return Number.isFinite(t) ? (Date.now() - t) / 86400e3 : 999; };
const TALK_SEND_DAYS = 7;        // 톡톡봇 /send 가 받는 기간(최근 7일 안에 대화한 손님)
const TALK_MAX = 1000, POST_MAX = 2000;
const PAY_WORDS = /계좌|입금|이체|무통장|송금|현금\s*결제|현금으로/;   // 톡톡봇 /send 와 같은 낱말(네이버가 낱말만 보고 경고)
const AD_RE = /https?:\/\/|www\.|\.(kr|com|net|co\.kr)\b|순위\s*올리|상위\s*노출|리워드|마케팅\s*(대행|제안)|체험단|제휴\s*(문의|제안)|광고\s*(대행|문의|제안)|최상단\s*(노출|등록|가능|보장)|순위\s*(추적|보장)|▰|▱/i;   // desk-inbox.js 의 거름(업체 제안 글) + #660 「최상단 노출·등록·가능·보장 · 순위 추적/보장」(손님 글 「상자 최상단 귤」은 안 걸리게 좁게)
const STAFF_ONLY = '[직원 직접답변]', PHOTO_ONLY = '[이미지 전송]';
// #660 미답변 판정 — 톡톡봇 server.js 의 표식 뜻(코드 확인): [직원응답]·[직원응답-발송취소] = 직원이 센터에서 먼저 답해 봇이 접은 줄(직원 답 글은 앞 줄에 붙음) ·
//   [SKIP-무응답] = AI 가 재료로 답할 수 없어 넘긴 글(광고 판정이 아님 — 진짜 질문도 든다 → 미답변으로 둔다) · 「이 상품을 문의합니다.」 = 상품 페이지에서 들어올 때 네이버가 넣는 입장 글
const ENTRY = '이 상품을 문의합니다.', ENTRY2 = '이 상품을 문의합니다';
const STAFF_FIRST = /^\[직원응답/;
const entryOnly = m => !String(m || '').split('\n').map(s => s.replace(/^\[메시지\d+\]\s*/, '').trim()).filter(s => s && s !== ENTRY && s !== ENTRY2).length;   // 입장 글뿐인 글(묶인 글 포함)
const isEntryRow = x => { const m = String(x.message || '').trim(); return (m === ENTRY || m === ENTRY2) && !String(x.staff_response || '').trim(); };   // 마지막 글 고를 때 건너뛰는 줄(직원 답이 붙은 입장 글은 건너뛰지 않는다)
const ALREADY = '이미 답변한 문의예요 — 수정은 스마트스토어 센터에서 해 주세요';
const CHS = ['talk', 'qna', 'inquiry'];
const clip = (s, n) => String(s == null ? '' : s).slice(0, n);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const iso = c => `to_char(${c}, 'YYYY-MM-DD"T"HH24:MI:SS"Z"')`;   // 칸이 전부 timestamp(시간대 없음 · UTC 값)이라 글자로 받아 Z 를 붙인다(JS Date 로 받으면 9시간 어긋남)
const like = q => '%' + String(q).replace(/[\\%_]/g, m => '\\' + m) + '%';
// #1184 A12(점검 #1183): 최근 대화순 정렬 = 시각을 숫자로(Date.parse) 견준다 — 답한 글은 'Z'(UTC) 글자, 안 답한 글은 '+09:00' 원문이라 글자 비교로는 최대 9시간 어긋났다 · 못 읽는 값은 맨 뒤
const atNum = v => { const n = Date.parse(String(v || '')); return Number.isFinite(n) ? n : -Infinity; };
const byLastAt = (a, b) => { const x = atNum(b.last_at), y = atNum(a.last_at); return x === y ? 0 : (x > y ? 1 : -1); };

module.exports = function mountInboxThreads(app, deps) {
    const { pool, authMiddleware, writeAudit } = deps;
    const T = { logs: 'message_logs', qnas: 'naver_qnas', inquiries: 'naver_inquiries', outbox: 'talk_outbox', drafts: 'inbox_thread_drafts', reads: 'inbox_thread_reads' };
    if (deps.testMode && deps.tables) for (const k of Object.keys(T)) if (/^[a-z0-9_]{3,60}$/.test(String(deps.tables[k] || ''))) T[k] = deps.tables[k];
    const CFG_KEY = deps.testMode ? 'inbox_threads_verify' : 'inbox_threads';
    const SALT = String(deps.salt || process.env.JWT_SECRET || 'akkome-inbox-threads');
    const KEY = `substr(md5($1::text || user_id), 1, 16)`;   // 가린 열쇠($1 = SALT)
    const keyOf = uid => crypto.createHash('md5').update(SALT + String(uid)).digest('hex').slice(0, 16);
    const log = { error: (...a) => console.error(...a) };
    const slow = (name, ms, parts) => { if (typeof deps.slowNote === 'function') { try { const p = deps.slowNote(name, ms, parts); if (p && typeof p.catch === 'function') p.catch(() => { }); } catch (e) { /* 기록 실패는 넘긴다 */ } } };   // #1433 느린 조회 기록(서버가 넘겨 줌 · 손님 값 없음)
    const desk = (() => { try { return require('./desk-inbox.js'); } catch (e) { return null; } })();   // #661 카드 쪽과 주고받는 고리(hook) — 없으면 없는 대로 돈다
    const hook = k => (desk && typeof desk.hook === 'function') ? desk.hook(k) : null;

    // #662 직원 답 시각(message_logs.staff_at timestamptz · 톡톡봇이 직원 답을 붙일 때 적는다 · 옛 줄은 null). 칸이 아직 없으면(만들기 실패) 없는 대로 돈다
    let hasStaffAt = false;
    // #1433 talk_store 칸(톡톡봇이 적는 스토어 표식): 종전 = to_jsonb(통째 줄) ->> 'talk_store'(줄마다 긴 글까지 jsonb 로 바꿈) → 칸이 있으면 칸을 바로 읽는다 · 아직 모르면(null) 종전 식 · 없으면 NULL
    let hasTalkStore = null;
    const TS = a => hasTalkStore === true ? `${a}talk_store::text` : hasTalkStore === false ? 'NULL::text' : `to_jsonb(${a ? a.slice(0, -1) : T.logs}) ->> 'talk_store'`;
    const SAT = a => hasStaffAt ? `(${a}staff_at AT TIME ZONE 'UTC')` : 'NULL::timestamp';
    let ready = null;
    // 표·칸은 없는 것만 만든다. message_logs 는 톡톡봇이 계속 쓰는 표라 잠금을 오래 기다리지 않는다(3초) — 실패하면 적어 두고 1분 뒤 다시(라우트는 계속 돈다)
    function ensure() {
        if (!ready) ready = (async () => {
            const hasCol = async (t, c) => (await pool.query(`SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = $1 AND column_name = $2`, [t, c])).rows.length > 0;
            try { hasTalkStore = await hasCol(T.logs, 'talk_store'); } catch (e) { hasTalkStore = null; }   // #1433 실패 = 종전 식 그대로
            const ddl = async sql => { const cl = await pool.connect(); try { await cl.query('BEGIN'); await cl.query(`SET LOCAL lock_timeout = '3s'`); await cl.query(sql); await cl.query('COMMIT'); } catch (e) { await cl.query('ROLLBACK').catch(() => { }); throw e; } finally { cl.release(); } };
            for (const t of [T.logs, T.qnas, T.inquiries]) {
                if (!(await hasCol(t, 'reviewed_at'))) await ddl(`ALTER TABLE ${t} ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMP`);
                if (!(await hasCol(t, 'reviewed_by'))) await ddl(`ALTER TABLE ${t} ADD COLUMN IF NOT EXISTS reviewed_by VARCHAR(50)`);
            }
            try { if (!(await hasCol(T.logs, 'staff_at'))) await ddl(`ALTER TABLE ${T.logs} ADD COLUMN IF NOT EXISTS staff_at TIMESTAMPTZ`); hasStaffAt = true; }
            catch (e) { hasStaffAt = await hasCol(T.logs, 'staff_at').catch(() => false); log.error('[문의 창] staff_at 칸 준비 실패(없는 대로 돈다):', e.message); }
            for (const t of [T.qnas, T.inquiries]) if (!(await hasCol(t, 'posting_at'))) await ddl(`ALTER TABLE ${t} ADD COLUMN IF NOT EXISTS posting_at TIMESTAMP`);   // 집기 칸(등록하는 중)
            await pool.query(`CREATE TABLE IF NOT EXISTS ${T.outbox} (id SERIAL PRIMARY KEY, log_id INTEGER, user_id TEXT NOT NULL, body TEXT NOT NULL, order_id INTEGER, requested_by VARCHAR(50),
                status VARCHAR(12) DEFAULT 'queued', error TEXT, created_at TIMESTAMP DEFAULT NOW(), sent_at TIMESTAMP)`);
            await pool.query(`CREATE TABLE IF NOT EXISTS ${T.drafts} (ch VARCHAR(10) NOT NULL, tkey VARCHAR(40) NOT NULL, body TEXT NOT NULL, src_id BIGINT, made_by VARCHAR(50), made_at TIMESTAMP DEFAULT NOW(), PRIMARY KEY (ch, tkey))`);
            await pool.query(`CREATE TABLE IF NOT EXISTS ${T.reads} (ch VARCHAR(10) NOT NULL, tkey VARCHAR(40) NOT NULL, read_at TIMESTAMP DEFAULT NOW(), read_by VARCHAR(50), forced_unread BOOLEAN DEFAULT false, PRIMARY KEY (ch, tkey))`);
        })().catch(e => { log.error('[문의 창] 표·칸 준비 실패(1분 뒤 다시):', e.message); const t = setTimeout(() => { ready = null; }, 60000); if (t.unref) t.unref(); });
        return ready;
    }
    // 이 창의 읽음 표식(교차 점검 ②) — reviewed_at 과 따로다
    async function readMarks(ch) { const m = new Map(); for (const x of (await pool.query(`SELECT tkey, ${iso('read_at')} AS at, forced_unread FROM ${T.reads} WHERE ch = $1`, [ch])).rows) m.set(x.tkey, { at: x.at, forced: !!x.forced_unread }); return m; }
    async function readMark(ch, key) { const x = (await pool.query(`SELECT ${iso('read_at')} AS at, forced_unread FROM ${T.reads} WHERE ch = $1 AND tkey = $2`, [ch, String(key)])).rows[0]; return x ? { at: x.at, forced: !!x.forced_unread } : null; }
    // #660·#661 「확인」 = reviewed_at(「확인 필요 문의」 칸의 [확인]과 같은 표식) — 손님 새 글이 오기 전까지 숫자(안 읽음·답 안 한 것)에서 뺀다. undo = 표식만 지움(읽음은 그대로)
    //   톡톡: 판정하는 줄(lq)에 찍는다 · undo 는 그 줄부터 뒤 줄 전부 비움(뒤에 온 입장 글에 찍힌 옛 표식 포함)
    // #1455(대표 12/16 「느려지지 않게」): 여럿을 한 번에 — list [{ key, uid?, rowId? }](톡톡 = uid·rowId 필요) · 한 건 [확인]도 원소 1개로 이 함수를 쓴다(SQL 수는 건수와 무관: 표식 1 + 읽음 1)
    //   두 직원이 같은 대화들을 동시에 묶음 처리해도 서로 물리지 않게 = 줄을 늘 id 순으로 잠근 뒤 쓴다(같은 문장 안 ORDER BY … FOR UPDATE · SQL 수 그대로)
    //   opt.upto(묶음 길만) = 읽음 시각을 대화마다 「본 데까지」(x.readAt · 지금보다 늦지 않게 · 더 늦은 표식이면 그대로 = read-many 와 같은 뜻) — 목록 기억(30초) 사이에 온 새 글이 안 읽음에서 사라지지 않게 · 한 건 [확인]은 종전대로 NOW()
    async function setDoneMany(ch, list, name, undo, opt) {
        if (!list.length) return;
        list = list.slice().sort((a, b) => String(a.key) < String(b.key) ? -1 : 1);
        if (ch === 'talk') {
            if (undo) await pool.query(`UPDATE ${T.logs} SET reviewed_at = NULL, reviewed_by = NULL WHERE id IN (SELECT m.id FROM ${T.logs} m JOIN unnest($1::text[], $2::int[]) AS v(uid, rid) ON m.user_id = v.uid AND m.id >= v.rid ORDER BY m.id FOR UPDATE OF m)`, [list.map(x => String(x.uid)), list.map(x => Number(x.rowId))]);
            else await pool.query(`UPDATE ${T.logs} SET reviewed_at = NOW(), reviewed_by = $2 WHERE id IN (SELECT id FROM ${T.logs} WHERE id = ANY($1::int[]) ORDER BY id FOR UPDATE)`, [list.map(x => Number(x.rowId)), clip(name, 50)]);
            talkInvalidate();   // #702 [확인]·되돌리기 뒤 즉시
        } else {
            const P = POST[ch];
            await pool.query(`UPDATE ${P.table()} SET reviewed_at = ${undo ? 'NULL' : 'NOW()'}, reviewed_by = $2 WHERE ${P.id} IN (SELECT ${P.id} FROM ${P.table()} WHERE ${P.id}::text = ANY($1::text[]) ORDER BY ${P.id} FOR UPDATE)`, [list.map(x => String(x.key)), undo ? null : clip(name, 50)]);
        }
        if (!undo) {   // setRead(·, false) 와 같은 표식을 한 문장으로(열쇠 순)
            const up = !!(opt && opt.upto);
            await pool.query(`INSERT INTO ${T.reads} (ch, tkey, read_at, read_by, forced_unread) SELECT $1, v.k, ${up ? 'LEAST(NOW()::timestamp, COALESCE(v.u::timestamp, NOW()::timestamp))' : 'NOW()'}, $2, false FROM unnest($3::text[], $4::text[]) AS v(k, u) ORDER BY v.k
                ON CONFLICT (ch, tkey) DO UPDATE SET read_at = ${up ? `GREATEST(${T.reads}.read_at, EXCLUDED.read_at)` : 'NOW()'}, read_by = EXCLUDED.read_by, forced_unread = EXCLUDED.forced_unread`, [ch, clip(name, 50), list.map(x => String(x.key)), list.map(x => (up && x.readAt) || null)]);
            if (ch === 'talk') talkInvalidate();
        }
    }
    const setDone = (ch, key, name, undo, talk) => setDoneMany(ch, [{ key, uid: talk && talk.uid, rowId: talk && talk.rowId }], name, undo);
    const ISO_RE = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/;   // 이 모듈이 내주는 시각 글자 꼴(iso()) — 읽음 표시의 upto·되돌리기 prev 가 이 꼴일 때만 받는다
    const tsOf = v => (typeof v === 'string' && ISO_RE.test(v)) ? v.slice(0, 19).replace('T', ' ') : null;   // → timestamp(시간대 없음 · UTC 값) 글자
    async function setRead(ch, key, name, undo) {
        await pool.query(`INSERT INTO ${T.reads} (ch, tkey, read_at, read_by, forced_unread) VALUES ($1, $2, NOW(), $3, $4) ON CONFLICT (ch, tkey) DO UPDATE SET ${undo ? '' : 'read_at = NOW(), read_by = EXCLUDED.read_by, '}forced_unread = EXCLUDED.forced_unread`, [ch, String(key), clip(name, 50), !!undo]);
        if (ch === 'talk') talkInvalidate();   // #702 읽음 표식이 바뀌면 톡톡 목록 기억 비움
    }
    const who = req => ({ id: req.user.id, name: clip(req.user.name || req.user.username || '', 50) || 'staff', position: req.user.position, role: req.user.role, source: 'inbox_threads' });
    const wrap = fn => async (req, res) => {
        try { await ensure(); await fn(req, res); }
        catch (e) {
            if (e && e.status && e.message) return res.status(e.status).json(Object.assign({ ok: false, error: e.message }, e.extra || {}));
            log.error('[문의 창]', e && e.message); res.status(500).json({ ok: false, error: '처리하지 못했어요. 잠시 뒤 다시 해 주세요.' });
        }
    };
    const bad = (status, message, extra) => ({ status, message, extra });

    // ───────── 설정(초안 하루 상한) ─────────
    async function cfgGet(key) { try { const r = await pool.query(`SELECT value FROM agent_office_config WHERE key = $1`, [key]); return r.rows[0] ? r.rows[0].value : null; } catch (e) { return null; } }
    async function cfgSet(key, value) { await pool.query(`INSERT INTO agent_office_config (key, value) VALUES ($1, $2::jsonb) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`, [key, JSON.stringify(value)]); }
    async function draftCap() { const v = (await cfgGet(CFG_KEY)) || {}; const n = Number(v.draft_daily_cap); return Number.isFinite(n) && n >= 0 && n <= 1000 ? Math.floor(n) : 50; }   // 0 = 상한 없음
    const kstDay = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);

    // ───────── 톡톡 ─────────
    const chOfUser = uid => { const u = String(uid || ''); return u.startsWith('kakao:') ? 'kakao' : u.startsWith('mall:') ? 'mall' : 'talk'; };
    const CH_NAME = { talk: '톡톡', kakao: '카카오', mall: '자사몰' };
    const staffParts = s => String(s || '').split(' | ').map(x => x.trim()).filter(Boolean).map(x => { const m = x.match(/^\[에이전트오피스(?:·([^\]]{1,20}))?\]\s*/); return m ? { body: x.slice(m[0].length), by: m[1] || '', via: 'office' } : { body: x, by: '', via: 'center' }; });
    const BIZ_SILENT = /^\[직영몰-(?:없는상품|금액거름)-무응답\]/;   // #1201 톡톡봇 직영몰 무응답 표식(#1198)
    const botSilent = b => { const s = String(b || ''); if (/^\[직영몰-없는상품/.test(s)) return '직영몰 · 없는 상품 문의'; if (/^\[직영몰-금액거름/.test(s)) return '직영몰 · 봇 답에 금액'; return /^\[쿨다운/.test(s) ? '봇이 답한 뒤 30분 안에 다시 온 글' : /^\[1회응대/.test(s) ? '이미 응대한 대화 · 봇이 답하지 않음' :/^\[AI에러/.test(s) ? '봇이 답을 만들지 못함' : /^\[이미지/.test(s) ? '사진(봇이 답하지 않음)' : /^\[직원응답/.test(s) ? '직원이 먼저 답함' : '봇이 넘긴 글'; };
    function talkCannot(uid, lastAgeDays) {
        const c = chOfUser(uid);
        if (c === 'kakao') return '카카오 손님에게는 여기서 보낼 수 없어요(카카오 채널 관리자센터에서 답해 주세요)';
        if (c === 'mall') return '자사몰 채팅 손님에게는 보낼 길이 없어요(손님이 창을 닫으면 닿지 않아요)';
        if (lastAgeDays > TALK_SEND_DAYS) return '마지막 대화가 7일을 넘어 톡톡으로 보낼 수 없어요';
        return '';
    }
    // #702(대표 「다 진행해」 10/14 · 워커2 측정 = DB 안 240~330ms · 열 때 2~3회 호출): ①마지막 글 시각(sage)을 줄마다 상관 하위 쿼리(SubPlan ×200)로 구하던 것 → s CTE 한 번 묶어 조인
    //   ②같은 결과를 8초 안에 다시 쓰는 짧은 기억(counts 의 8초 캐시 꼴) — 열쇠 = 찾기(q) 없는 전체 목록 하나뿐(scope active·open 은 그 목록을 걸러 냄 · 읽음 표식 inbox_thread_reads 는 사용자별이 아니라 공용이라 목록 전체가 공용)
    //   🔴 쓰기 뒤 즉시 무효화 = 읽음/안 읽음(setRead · 열기) · [확인](setDone) · 톡톡 답 보내기(talkSend) · 초안 만들기(talkMakeDraft · has_draft) · 카드 쪽 [확인](desk hook 'changed') — 세대(gen) 번호로, 쓰기 도중에 시작한 읽기가 옛 값을 다시 넣지 못하게 한다.
    //   톡톡봇이 message_logs 에 새로 적는 손님 글은 최대 30초 늦게 보인다(#1433 · 종전 8초 · counts 와 같은 기준). 찾기(q)가 있으면 기억을 안 쓴다. 시험 = deps.cacheMs(없으면 testMode 0 · 라이브 30000).
    const TALK_TTL = deps.cacheMs != null ? Number(deps.cacheMs) : (deps.testMode ? 0 : 30000);   // #1433 8 → 30초(쓰기 뒤 비우는 길은 그대로 · 톡톡봇이 새로 적은 손님 글만 최대 30초 늦음)
    let _talk = null, _talkGen = 0, _talkP = null;
    const talkInvalidate = () => { _talkGen++; _talk = null; };
    async function talkThreads({ scope, q }) {
        if (q) return talkThreadsRaw({ scope, q });
        let all;
        if (_talk && Date.now() - _talk.at < TALK_TTL) all = _talk.v;
        else if (TALK_TTL > 0 && _talkP && _talkP.g === _talkGen) all = await _talkP.p;   /* #1449 같은 세대의 조회가 돌고 있으면 같이 기다림(목록·숫자가 겹쳐 같은 SQL 을 두 번 돌지 않게 · 쓰기 뒤엔 세대가 달라 새로 읽음) */
        else { const g = _talkGen, p = talkThreadsRaw({ scope: 'all', q: '' }); if (TALK_TTL > 0) { const ent = { g, p }; _talkP = ent; const clear = () => { if (_talkP === ent) _talkP = null; }; p.then(clear, clear); } all = await p; if (TALK_TTL > 0 && g === _talkGen) _talk = { at: Date.now(), v: all }; }
        if (scope === 'active') return all.filter(th => th.unread > 0);     // 원래 식: unread <= 0 또는 광고면 뺌(광고는 unread 0 으로 적힘)
        if (scope === 'open') return all.filter(th => th.needs_reply);
        return all.slice();
    }
    async function talkThreadsRaw({ scope, q }) {
        const params = [SALT, String(DAYS)]; let qsql = '';
        // #1433(대표 12/11 「시간이 지나도 다시 느려지지 않게」 · 워커1 측정 = 0.6~1초 · 임시 파일 32MB): 종전 w 는 긴 글 칸(message·bot_response·staff_response)과 to_jsonb(통째 줄)를 들고 구체화·정렬됐다
        //   → w = 좁은 칸만(id·user_id·시각 + 판정 두 가지 e0·c0) · 긴 글은 맨 끝에서 고른 줄(l · 손님당 1줄 · 최대 200)만 id 로 본표(m)에서 읽는다. 판정 식·정렬·LIMIT 은 글자 그대로 = 결과 줄·순서·값 종전과 같음(verify-1433 이 종전 SQL 과 대조)
        const WH = `received_at > NOW() - ($2 || ' days')::interval AND user_id IS NOT NULL`;
        if (q) { params.push(like(q)); qsql = `WHERE l.user_id IN (SELECT user_id FROM ${T.logs} WHERE ${WH} AND (message ILIKE $3 OR (answered AND bot_response ILIKE $3) OR staff_response ILIKE $3 OR ${KEY} ILIKE $3))`; }
        const r = await pool.query(`
            WITH w AS (SELECT id, user_id, received_at, reviewed_at, ${SAT('')} AS sat,
                              (btrim(COALESCE(message, '')) IN ('${ENTRY}', '${ENTRY2}') AND btrim(COALESCE(staff_response, '')) = '') AS e0,
                              (btrim(COALESCE(message, '')) NOT IN ('', '${STAFF_ONLY}', '${ENTRY}', '${ENTRY2}')) AS c0
                         FROM ${T.logs} WHERE ${WH}),
                 r AS (SELECT user_id, COALESCE(max(id) FILTER (WHERE reviewed_at IS NOT NULL), 0) AS rid FROM w GROUP BY user_id),
                 u AS (SELECT w.user_id, array_agg(${iso('w.received_at')}) AS cand FROM w JOIN r USING (user_id) WHERE w.id > r.rid AND w.reviewed_at IS NULL AND w.c0 GROUP BY w.user_id),
                 l AS (SELECT DISTINCT ON (user_id) id, user_id, received_at, sat FROM w ORDER BY user_id, e0 ASC, received_at DESC, id DESC),
                 s AS (SELECT user_id, max(received_at) AS last_in FROM w GROUP BY user_id)
            SELECT l.id, l.user_id, m.item, m.message, m.answered, m.bot_response, m.staff_response, m.reviewed_by, m.scenario_name, ${TS('m.')} AS ts, COALESCE(r.rid, 0) AS rid, ${iso('l.received_at')} AS at, ${iso('GREATEST(l.received_at, l.sat)')} AS lat, u.cand,
                   ${KEY.replace('user_id', 'l.user_id')} AS tkey, EXTRACT(EPOCH FROM (NOW() - l.received_at)) / 86400 AS age,
                   EXTRACT(EPOCH FROM (NOW() - s.last_in)) / 86400 AS sage
            FROM l LEFT JOIN u USING (user_id) LEFT JOIN r USING (user_id) LEFT JOIN s USING (user_id) JOIN ${T.logs} m ON m.id = l.id ${qsql} ORDER BY GREATEST(l.received_at, l.sat) DESC LIMIT 200`, params);   // #662 최근 대화순 = 손님 글·직원 답 중 늦은 시각 · #702 sage = s 조인 · #1433 좁은 w + 끝에서 본표 조인
        const dk = new Set((await pool.query(`SELECT d.tkey FROM ${T.drafts} d WHERE d.ch = 'talk'`)).rows.map(x => x.tkey));
        const marks = await readMarks('talk'); const out = [];
        for (const x of r.rows) {
            const msg = String(x.message || '').trim(); const staff = staffParts(x.staff_response); const bot = x.answered ? String(x.bot_response || '') : '';
            const ad = !x.answered && !staff.length && AD_RE.test(msg); const mk = marks.get(x.tkey) || null; const age = Number(x.age) || 0;
            const c = chOfUser(x.user_id);
            const handled = staff.length > 0 || STAFF_FIRST.test(String(x.bot_response || ''));          // #660 직원이 답함(이 줄에 붙었거나 · 먼저 답해 봇이 접은 줄)
            const entry = !handled && !x.answered && entryOnly(msg);                                      // #660 입장 글뿐
            const done = Number(x.rid) >= Number(x.id);                                                   // #660·#661 「확인」(reviewed_at — 카드의 [확인]과 같은 표식) · 그 뒤 손님 새 글이 오면 새 줄이라 풀린다
            const cu = (x.cand || []).filter(t => !mk || t > mk.at); x.unread = cu.length;                // 이 창에서 마지막으로 읽은 뒤(또는 [확인]한 줄 뒤)에 온 손님 글
            const upto = cu.length ? cu.reduce((a, b) => (a > b ? a : b)) : null;                         // #1453 화면이 본 마지막 안 읽은 손님 글 시각([읽음 표시]의 기준)
            if (handled || entry || done || !fresh(x.answered ? 'ai' : 'open', age)) x.unread = 0;        // 마지막 글에 직원이 이미 답했으면(센터에서 친 답 포함) 안 읽음으로 세지 않는다
            if (mk && mk.forced) x.unread = Math.max(1, x.unread);                                        // 「안 읽음으로」 되돌린 대화
            const needs = !ad && !x.answered && !handled && !entry && !done && c === 'talk' && !!msg && msg !== STAFF_ONLY && age <= OPEN_DAYS;   // 답이 필요한데 아직 아무도 안 답함(읽음과 무관) · 카카오·자사몰은 보낼 길이 없어 세지 않는다
            if (scope === 'active' && (x.unread <= 0 || ad)) continue;
            if (scope === 'open' && !needs) continue;
            const th = { ch: 'talk', id: x.tkey, sub_ch: c, title: CH_NAME[c] + ' 손님 ' + x.tkey.slice(-4), sub: x.item && x.item !== '기타' ? clip(x.item, 40) : '',
                last_text: clip(staff.length ? staff[staff.length - 1].body : (bot || (msg === PHOTO_ONLY ? '사진' : msg)), 120), last_at: staff.length ? (x.lat || x.at) : x.at, last_dir: (staff.length || bot) ? 'out' : 'in',
                unread: ad ? 0 : x.unread, state: handled ? 'staff' : x.answered ? 'ai' : 'open', why: (x.answered || staff.length) ? '' : entry ? '상품 페이지에서 들어온 자동 글' : botSilent(x.bot_response),
                needs_reply: needs, done, has_draft: dk.has(x.tkey), can_send: !talkCannot(x.user_id, Number(x.sage) || age) };
            if (th.unread > 0 && upto) th.read_upto = upto;   // #1453 안 읽은 글이 있을 때만
            if (needs) th.seen_id = x.id;   // #1455 미처리 줄만 · 판정 줄 번호(묶음 [확인]이 「고른 뒤 새 글」을 줄 번호로도 가려냄)
            if (c === 'talk' && x.ts === 'biz') th.store = 'biz';   // #1201 직영몰(사업자몰) 손님 = 판정 줄(l)의 talk_store(톡톡봇이 적음) · 아니면 칸 없음 = 종전 응답 그대로
            // 「확인 필요 문의」 칸이 쓰는 줄(응답 JSON 에는 안 실림 — 셀 수 없는 칸)
            Object.defineProperty(th, '_uid', { value: x.user_id });   // #1455 묶음 [확인]이 대화마다 다시 조회하지 않게(응답 JSON 에는 안 실림)
            Object.defineProperty(th, '_bot', { value: { b: String(x.bot_response || ''), msg } });   // #676 봇 실패 판정 재료(응답 JSON 에는 안 실림)
            Object.defineProperty(th, '_card', { value: { kind: 'talk', id: x.id, tkey: x.tkey, at: x.at, item: th.sub, state: th.state, why: th.why, question: clip(msg === PHOTO_ONLY ? '사진' : msg, 600), answer: clip(bot, 1200), staff: clip(String(x.staff_response || '').trim(), 1200), scenario: x.scenario_name || '', seen_by: x.reviewed_by || '' } });
            out.push(th);
        }
        return out;
    }
    async function talkRows(tkey) {
        if (!/^[0-9a-f]{16}$/.test(String(tkey || ''))) return [];
        const r = await pool.query(`SELECT id, user_id, item, message, answered, bot_response, staff_response, image_url, reviewed_at, ${iso('received_at')} AS at, ${iso(SAT(''))} AS sat, EXTRACT(EPOCH FROM (NOW() - received_at)) / 86400 AS age, ${TS('')} AS ts
            FROM ${T.logs} WHERE received_at > NOW() - ($2 || ' days')::interval AND user_id IS NOT NULL AND ${KEY} = $3 ORDER BY received_at DESC, id DESC LIMIT 300`, [SALT, String(DAYS), tkey]);
        return r.rows.reverse();
    }
    async function talkDraft(tkey, rows) {
        const lastIn = [...rows].reverse().find(x => { const m = String(x.message || '').trim(); return m && m !== STAFF_ONLY; });
        const d = (await pool.query(`SELECT body, src_id FROM ${T.drafts} WHERE ch = 'talk' AND tkey = $1`, [tkey])).rows[0];
        return d && lastIn && String(d.src_id) === String(lastIn.id) ? d.body : null;   // 손님이 새 글을 보내면 옛 초안은 안 보인다
    }
    async function talkDetail(tkey) {
        const rows = await talkRows(tkey); if (!rows.length) throw bad(404, '없는 대화예요(30일이 지났을 수 있어요)');
        const last = rows[rows.length - 1]; const c = chOfUser(last.user_id); const messages = [];
        for (const x of rows) {
            const msg = String(x.message || '').trim();
            if (msg && msg !== STAFF_ONLY) messages.push({ id: 'i' + x.id, direction: 'in', sender: 'customer', body: msg === PHOTO_ONLY ? '' : clip(msg, 2000), at: x.at, image_url: x.image_url || null, note: x.answered ? '' : botSilent(x.bot_response) });
            if (x.answered && x.bot_response) messages.push({ id: 'b' + x.id, direction: 'out', sender: 'bot', body: clip(x.bot_response, 3000), at: x.at });
            staffParts(x.staff_response).forEach((p, i) => messages.push({ id: 's' + x.id + '_' + i, direction: 'out', sender: 'staff', by: p.by, via: p.via, body: clip(p.body, 3000), at: (x.sat && x.sat > x.at) ? x.sat : x.at }));   // #662 답 시각(한 줄에 여러 답이면 마지막 답 시각 · 없으면 손님 글 시각)
        }
        const cannot = talkCannot(last.user_id, Number(last.age) || 0);
        const lq = [...rows].reverse().find(x => !isEntryRow(x)) || last;   // #660 판정하는 줄 = 입장 글(직원 답 없는 것)을 건너뛴 마지막 줄 — 목록 SQL 의 l 과 같은 줄
        const lqMsg = String(lq.message || '').trim(); const lqAge = Number(lq.age) || 0;
        const staffN = (staffParts(lq.staff_response).length || STAFF_FIRST.test(String(lq.bot_response || ''))) ? 1 : 0;
        const entry = !staffN && !lq.answered && entryOnly(lqMsg);
        const rid = rows.reduce((m, x) => x.reviewed_at && x.id > m ? x.id : m, 0); const mk = await readMark('talk', tkey);
        const done = rid >= lq.id;   // 목록과 같은 규칙(확인 = reviewed_at)
        const cu = rows.filter(x => x.id > rid && !x.reviewed_at && !['', STAFF_ONLY, ENTRY, ENTRY2].includes(String(x.message || '').trim()) && (!mk || x.at > mk.at));
        let unread = cu.length * ((staffN || entry || done || !fresh(lq.answered ? 'ai' : 'open', lqAge)) ? 0 : 1);   // 목록의 셈과 같은 규칙
        const upto = cu.length ? cu.map(x => x.at).reduce((a, b) => (a > b ? a : b)) : null;   // #1453
        if (mk && mk.forced) unread = Math.max(1, unread);
        const needs = !lq.answered && !staffN && !entry && !done && c === 'talk' && !!lqMsg && lqMsg !== STAFF_ONLY && !AD_RE.test(lqMsg) && lqAge <= OPEN_DAYS;
        return { rows, last, lq,
            thread: { ch: 'talk', id: tkey, sub_ch: c, title: CH_NAME[c] + ' 손님 ' + tkey.slice(-4), sub: last.item && last.item !== '기타' ? clip(last.item, 40) : '', state: staffN ? 'staff' : lq.answered ? 'ai' : 'open', unread, needs_reply: needs, done, last_at: (lq.sat && lq.sat > lq.at && staffParts(lq.staff_response).length) ? lq.sat : lq.at,
                ...(unread > 0 && upto ? { read_upto: upto } : {}),   // #1453
                ...(c === 'talk' && lq.ts === 'biz' ? { store: 'biz' } : {}) },   // #1201 직영몰 손님(목록과 같은 판정 줄 lq) · 아니면 칸 없음
            messages, draft: await talkDraft(tkey, rows), can_send: !cannot, cannot_why: cannot, can_draft: !cannot, limits: { max_chars: TALK_MAX, confirm: false, time_note: '봇 답과 시각이 없는 옛 직원 답은 손님 글 시각으로 보여요' } };
    }
    async function talkRead(tkey, name, undo) {
        const rows = await talkRows(tkey); if (!rows.length) throw bad(404, '없는 대화예요');
        await setRead('talk', tkey, name, undo);   // reviewed_at 은 건드리지 않는다(다른 화면의 [확인]과 따로)
    }
    async function talkSend(tkey, text, actor) {
        const d = await talkDetail(tkey);
        if (!d.can_send) throw bad(400, d.cannot_why);
        if (text.length > TALK_MAX) throw bad(400, '톡톡은 1,000자까지 보낼 수 있어요');
        if (PAY_WORDS.test(text)) throw bad(400, '결제 낱말(계좌·입금·이체·송금 등)이 든 글은 톡톡으로 보낼 수 없어요 — 네이버가 낱말만 보고 경고해요');
        // 같은 손님에게 같은 글이 아직 가는 중(10분 — 배달부가 집는 기한)이거나 방금(1분) 나갔으면 넣지 않는다(두 번 누름 · 둘이 같이 누름 · 요청이 끊긴 뒤 다시 누름)
        //   (같은 순간 두 요청이 서로를 못 보고 둘 다 넣지 않게 그 손님 열쇠로 잠근 채 넣는다)
        const cl = await pool.connect(); let ins;
        try {
            await cl.query('BEGIN'); await cl.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, ['inbox658:' + d.last.user_id]);
            ins = await cl.query(`INSERT INTO ${T.outbox} (log_id, user_id, body, requested_by)
                SELECT $1, $2, $3, $4 WHERE NOT EXISTS (SELECT 1 FROM ${T.outbox} WHERE user_id = $2 AND body = $3 AND ((status IN ('queued', 'sending') AND created_at > NOW() - interval '10 minutes') OR (status = 'sent' AND created_at > NOW() - interval '1 minute'))) RETURNING id`,
                [d.last.id, d.last.user_id, text, clip(actor.name, 50)]);
            await cl.query('COMMIT');
        } catch (e) { await cl.query('ROLLBACK').catch(() => { }); throw e; } finally { cl.release(); }
        if (!ins.rows.length) throw bad(409, '같은 글을 방금 보냈거나 아직 가는 중이에요 — 잠시 뒤 이 대화를 다시 열어 확인해 주세요', { code: 'duplicate' });
        const oid = ins.rows[0].id;
        if (typeof deps.kick === 'function') { try { Promise.resolve(deps.kick()).catch(() => { }); } catch (_) { } }
        const waitMs = Number(deps.talkWaitMs) > 0 ? Number(deps.talkWaitMs) : 30000; const t0 = Date.now(); let s = null;
        while (Date.now() - t0 < waitMs) {
            s = (await pool.query(`SELECT status, error FROM ${T.outbox} WHERE id = $1`, [oid])).rows[0];
            if (!s || s.status === 'sent' || s.status === 'failed') break;
            await sleep(deps.testMode ? 80 : 700);
        }
        if (s && s.status === 'sent') {
            await pool.query(`UPDATE ${T.logs} SET reviewed_at = COALESCE(reviewed_at, NOW()), reviewed_by = COALESCE(reviewed_by, $2) WHERE id = ANY($1::int[])`, [d.rows.map(x => x.id), clip(actor.name, 50)]);
            await pool.query(`DELETE FROM ${T.drafts} WHERE ch = 'talk' AND tkey = $1`, [tkey]);
            await setRead('talk', tkey, actor.name, false);
            talkInvalidate();   // #702 답이 붙은 뒤 목록 기억 비움
            return { ok: true, state: 'staff' };
        }
        if (s && s.status === 'failed') throw bad(502, '톡톡으로 보내지 못했어요: ' + clip(s.error || '사유 없음', 200), { code: 'send_failed' });
        const c = await pool.query(`UPDATE ${T.outbox} SET status = 'failed', error = '30초 안에 응답 없음(취소)' WHERE id = $1 AND status = 'queued' RETURNING id`, [oid]);
        if (c.rows.length) throw bad(504, '30초 안에 보내지지 않아 취소했어요. 잠시 뒤 다시 보내 주세요.', { code: 'timeout_cancelled' });
        throw bad(504, '보내는 중인데 결과를 아직 받지 못했어요 — 잠시 뒤 이 대화를 다시 열어 나갔는지 확인해 주세요(다시 보내면 두 번 나갈 수 있어요).', { code: 'timeout_unknown' });
    }
    const drafting = new Set();
    // #1151(대표 11/14) 톡톡 송장번호 요청 — 요청 판정 = 마지막 직원 답 뒤 손님 글 최대 3통 중 하나라도 invoiceReq · 번호 = 최근 7일 손님 글에 적힌 010 번호
    //   null = 요청 아님(종전 길) · { note } = 목록 없음(종전 초안 + 직원 줄) · { text, note } = 목록 고정 초안(AI 0)
    async function talkInvoice(rows) {
        if (!INV || typeof deps.invoiceReq !== 'function') return null;
        const cust = x => { const m = String(x.message || '').trim(); return m && m !== STAFF_ONLY && m !== PHOTO_ONLY && m !== ENTRY && m !== ENTRY2 ? m : ''; };
        let k = -1; rows.forEach((x, i) => { if (staffParts(x.staff_response).length || STAFF_FIRST.test(String(x.bot_response || ''))) k = i; });
        const after = rows.slice(k + 1).filter(x => (Number(x.age) || 0) <= INV.DAYS).map(cust).filter(Boolean).slice(-3);   // 워커3 점검: 최근 7일 안 글만
        if (!after.some(m => deps.invoiceReq(m))) return null;
        const week = rows.filter(x => (Number(x.age) || 0) <= INV.DAYS).map(cust).filter(Boolean);
        const p = await INV.pickFromText(pool, week, { testMode: !!deps.testMode });
        if (!p.rows) return { note: INV.NOTE[p.why] ? INV.NOTE[p.why]() : INV.NOTE.not_found() };
        const c = INV.compose(p.rows, 'talk');
        const ours = rows.some(x => (Number(x.age) || 0) <= 7 && ((x.answered && String(x.bot_response || '').trim()) || staffParts(x.staff_response).length));
        return { text: ours ? DRAFT.stripHello(c.text) : c.text, note: INV.NOTE.talk_found(p.d, c.total, !p.rows.some(x => x.is_b)), n: c.total };
    }
    async function talkMakeDraft(tkey, actor) {
        if (typeof deps.generate !== 'function') throw bad(503, '초안을 만드는 길이 꺼져 있어요');
        const d = await talkDetail(tkey);
        if (!d.can_draft) throw bad(400, d.cannot_why);
        const ins = d.rows.filter(x => { const m = String(x.message || '').trim(); return m && m !== STAFF_ONLY && m !== PHOTO_ONLY; });
        if (!ins.length) throw bad(400, '손님 글이 없어 초안을 만들 수 없어요(사진만 온 대화는 직접 적어 주세요)');
        if (drafting.has(tkey)) throw bad(409, '초안을 만드는 중이에요', { code: 'busy' });
        drafting.add(tkey);
        try {
            let inv = null; try { inv = await talkInvoice(d.rows); } catch (e) { log.error('[문의 창] 송장 안내 초안 실패(종전 초안으로):', e.message); inv = null; }
            if (inv && inv.text) {   // #1151 목록 초안 = AI 없이 바로 저장(하루 상한 셈 안 함)
                const lastIn0 = [...d.rows].reverse().find(x => { const m = String(x.message || '').trim(); return m && m !== STAFF_ONLY; });
                await pool.query(`INSERT INTO ${T.drafts} (ch, tkey, body, src_id, made_by) VALUES ('talk', $1, $2, $3, $4) ON CONFLICT (ch, tkey) DO UPDATE SET body = EXCLUDED.body, src_id = EXCLUDED.src_id, made_by = EXCLUDED.made_by, made_at = NOW()`, [tkey, clip(inv.text, TALK_MAX), lastIn0.id, clip(actor.name, 50)]);
                talkInvalidate();
                if (writeAudit) await writeAudit({ action: 'update', targetType: 'inbox_thread', targetId: null, changes: { after: { ch: 'talk', draft_made: true, kind: 'invoice', n: inv.n } }, source: 'inbox_threads', actor }).catch(() => { });
                return { ok: true, draft: clip(inv.text, TALK_MAX), kind: 'invoice', invoice_note: inv.note };
            }
            const invNote = inv && inv.note ? { invoice_note: inv.note } : {};
            const cap = await draftCap(); const day = kstDay();
            // 셈과 늘리기를 한 문장으로(둘이 같은 순간 눌러도 상한을 넘지 않게) — 상한이면 줄이 안 돌아온다
            const up = await pool.query(`INSERT INTO agent_office_config (key, value) VALUES ($1, jsonb_build_object('day', $2::text, 'n', 1))
                ON CONFLICT (key) DO UPDATE SET value = jsonb_build_object('day', $2::text, 'n', CASE WHEN agent_office_config.value->>'day' = $2::text THEN COALESCE((agent_office_config.value->>'n')::int, 0) + 1 ELSE 1 END), updated_at = NOW()
                WHERE $3::int = 0 OR agent_office_config.value->>'day' IS DISTINCT FROM $2::text OR COALESCE((agent_office_config.value->>'n')::int, 0) < $3::int
                RETURNING (value->>'n')::int AS n`, [CFG_KEY + '_state', day, cap]);
            if (!up.rows.length) throw bad(429, `오늘 초안 만들기 상한(${cap}번)을 다 썼어요 — 직접 적어 주세요`, { code: 'draft_cap' });
            const n = up.rows[0].n - 1;
            // #1107-D(대표 11/11): 앞 대화(손님·봇·직원 · 10턴 · 턴당 300자) + 이번 손님 글(마지막 우리 답 뒤 최대 3통) 꼴로 넘기고, 직원 말투 초안 채널('talk_draft')로 만든다
            const ctx = DRAFT.buildInput(d.rows, staffParts);
            if (!ctx) throw bad(400, '손님 글이 없어 초안을 만들 수 없어요(사진만 온 대화는 직접 적어 주세요)');
            let gen = null; try { gen = await deps.generate(ctx.input, d.thread.sub || ''); } catch (e) { log.error('[문의 창] 초안 만들기 실패:', e.message); throw bad(502, '초안을 만들지 못했어요(AI 오류) — 직접 적어 주세요'); }
            const body = gen && DRAFT.cleanDraft(gen.answer, ctx.staffAmounts, { noHello: ctx.hasOurReply });   // #1109 우리 답이 이미 있으면 첫머리 인사 뗌   // 「[사람]」 줄·꼬리 거름 · 보상 금액 = 자리표(우리 직원이 말한 금액만 살림)
            if (!body) return Object.assign({ ok: false, error: '이 글은 초안을 만들 재료가 없어요 — 직접 적어 주세요', code: 'no_draft' }, invNote);
            const lastIn = [...d.rows].reverse().find(x => { const m = String(x.message || '').trim(); return m && m !== STAFF_ONLY; });
            await pool.query(`INSERT INTO ${T.drafts} (ch, tkey, body, src_id, made_by) VALUES ('talk', $1, $2, $3, $4) ON CONFLICT (ch, tkey) DO UPDATE SET body = EXCLUDED.body, src_id = EXCLUDED.src_id, made_by = EXCLUDED.made_by, made_at = NOW()`, [tkey, clip(body, TALK_MAX), lastIn.id, clip(actor.name, 50)]);
            talkInvalidate();   // #702 has_draft 가 바뀜
            return Object.assign({ ok: true, draft: clip(body, TALK_MAX), used_today: n + 1, cap }, invNote);
        } finally { drafting.delete(tkey); }
    }

    // #1130(대표 11/11) 상품문의·주문문의 [초안 만들기] = 누를 때만 생성(수집기는 사람 몫 건에 초안을 미리 안 만듦 · ai_status 'staff') · 생성 = 수집기와 같은 함수(server.js 가 넘김 · 없으면 400) · 하루 상한·셈 = 톡톡과 같은 칸(draft_daily_cap · 0 = 상한 없음)
    //   저장 = 그 표 ai_draft·ai_scenarios(ai_status 그대로 = 사람 몫 유지) · 이미 답한 문의 = 409 · 같은 문의 동시 누름 = 409 busy
    const postGen = c => c === 'qna' ? deps.genQna : c === 'inquiry' ? deps.genInquiry : null;
    async function postMakeDraft(c, id, actor) {
        const gen0 = postGen(c); if (typeof gen0 !== 'function') throw bad(400, '지금은 초안을 만들 수 없어요');
        const x = await postRow(c, id), P = POST[c], raw = x.raw || {};
        if (x.answered || x.posted_at) throw bad(409, ALREADY, { code: 'already' });
        const dk = c + ':' + String(x.id); if (drafting.has(dk)) throw bad(409, '초안을 만드는 중이에요', { code: 'busy' });
        drafting.add(dk);
        try {
            // #1151 송장번호 요청 = 상품문의(공개 게시판)는 송장·성함 없는 고정 초안(AI 0) · 주문문의는 주문 연결이 없어 종전 초안 + 직원 줄
            const qText = c === 'qna' ? String(raw.question || '') : [raw.title, raw.content].filter(Boolean).join('\n');
            const invReq = !!(INV && typeof deps.invoiceReq === 'function' && deps.invoiceReq(qText));
            if (invReq && c === 'qna') {
                const w0 = await pool.query(`UPDATE ${P.table()} SET ai_draft = $2, ai_scenarios = $3 WHERE ${P.id}::text = $1 AND NOT COALESCE(answered, false) AND posted_at IS NULL RETURNING ${P.id}`, [String(x.id), INV.QNA_TEXT, JSON.stringify([])]);
                if (!w0.rowCount) throw bad(409, ALREADY, { code: 'already' });
                cntInvalidate();
                if (writeAudit) await writeAudit({ action: 'update', targetType: 'inbox_thread', targetId: null, changes: { after: { ch: c, id: String(x.id), draft_made: true, kind: 'invoice' } }, source: 'inbox_threads', actor }).catch(() => { });
                return { ok: true, draft: clip(INV.QNA_TEXT, POST_MAX), kind: 'invoice', invoice_note: INV.NOTE.qna() };
            }
            const invNote = invReq ? { invoice_note: INV.NOTE.inquiry() } : {};
            const cap = await draftCap(); const day = kstDay();
            const up = await pool.query(`INSERT INTO agent_office_config (key, value) VALUES ($1, jsonb_build_object('day', $2::text, 'n', 1))
                ON CONFLICT (key) DO UPDATE SET value = jsonb_build_object('day', $2::text, 'n', CASE WHEN agent_office_config.value->>'day' = $2::text THEN COALESCE((agent_office_config.value->>'n')::int, 0) + 1 ELSE 1 END), updated_at = NOW()
                WHERE $3::int = 0 OR agent_office_config.value->>'day' IS DISTINCT FROM $2::text OR COALESCE((agent_office_config.value->>'n')::int, 0) < $3::int
                RETURNING (value->>'n')::int AS n`, [CFG_KEY + '_state', day, cap]);
            if (!up.rows.length) throw bad(429, `오늘 초안 만들기 상한(${cap}번)을 다 썼어요 — 직접 적어 주세요`, { code: 'draft_cap' });
            let g = null; try { g = c === 'qna' ? await gen0(String(raw.question || ''), String(raw.product_name || ''), String(x.id)) : await gen0(raw, String(x.id)); } catch (e) { log.error('[문의 창] ' + P.name + ' 초안 만들기 실패:', e.message); throw bad(502, '초안을 만들지 못했어요(AI 오류) — 직접 적어 주세요'); }
            const body = g && String(g.answer || '').trim();
            if (!body) return Object.assign({ ok: false, error: '이 글은 초안을 만들 재료가 없어요 — 직접 적어 주세요', code: 'no_draft' }, invNote);
            const w = await pool.query(`UPDATE ${P.table()} SET ai_draft = $2, ai_scenarios = $3 WHERE ${P.id}::text = $1 AND NOT COALESCE(answered, false) AND posted_at IS NULL RETURNING ${P.id}`, [String(x.id), body, JSON.stringify(Array.isArray(g.used) ? g.used : [])]);
            if (!w.rowCount) throw bad(409, ALREADY, { code: 'already' });
            cntInvalidate();
            if (writeAudit) await writeAudit({ action: 'update', targetType: 'inbox_thread', targetId: null, changes: { after: { ch: c, id: String(x.id), draft_made: true } }, source: 'inbox_threads', actor }).catch(() => { });
            return Object.assign({ ok: true, draft: clip(body, POST_MAX), used_today: up.rows[0].n, cap }, invNote);
        } finally { drafting.delete(dk); }
    }

    // ───────── 상품문의 · 주문문의(질문 1 + 답 1) ─────────
    const POST = {
        qna: { table: () => T.qnas, id: 'question_id', okId: v => /^\d{1,15}$/.test(v), atKey: 'create_date', at: raw => raw.create_date, q: raw => clip(raw.question, 2000), a: raw => raw.answer, sub: () => '', why: () => '', fn: () => deps.postQna, arg: v => Number(v), opts: undefined, name: '상품문의' },
        inquiry: { table: () => T.inquiries, id: 'inquiry_id', okId: v => /^\d{1,30}$/.test(v), atKey: 'registered_at', at: raw => raw.registered_at, q: raw => clip([raw.title, raw.content].filter(Boolean).join('\n'), 2000), a: raw => raw.answer_content, sub: raw => clip(raw.product_option, 60), why: raw => clip(raw.category, 20), fn: () => deps.postInquiry, arg: v => String(v), opts: { skipPhone: true }, name: '주문문의' },   // ⑤ 주문문의는 비공개라 전화번호 검사만 뺀다(대표 10/11)
    };
    const POST_COLS = c => `${POST[c].id}::text AS id, raw, answered, ai_status, ai_draft, posted_by, post_error, reviewed_by, ${iso('posted_at')} AS posted_at, ${iso('reviewed_at')} AS reviewed_at, ${iso('collected_at')} AS collected_at, to_jsonb(${POST[c].table()}) ->> 'store' AS store`;   // #1202 store 'biz' = 직영몰 문의(칸이 없어도 null)
    function postShape(c, x, mk) {
        const P = POST[c], raw = x.raw || {}; const done = !!(x.answered || x.posted_at); const auto = done && x.posted_by === 'auto';
        const ans = done ? String(P.a(raw) || x.ai_draft || '') : ''; const draft = !done && x.ai_draft ? String(x.ai_draft) : null;
        const at = P.at(raw) || x.collected_at; const question = P.q(raw);
        const thread = { ch: c, id: String(x.id), title: clip(raw.product_name, 60) || P.name, sub: P.sub(raw), last_text: clip(done ? (ans || '답변함') : question, 120), last_at: done ? (x.posted_at || at) : at, last_dir: done ? 'out' : 'in',
            unread: ((mk && mk.forced) || (!mk && !x.reviewed_at && (!done || auto) && fresh(done ? 'ai' : 'open', ageOf(at)))) ? 1 : 0, needs_reply: !done && !x.reviewed_at && ageOf(at) <= OPEN_DAYS, done: !!x.reviewed_at, state: !done ? 'open' : auto ? 'ai' : 'done', why: done ? '' : (x.post_error ? '자동 등록 실패' : x.ai_status === 'claim' ? '반품·교환·환불 분류' : x.ai_status === 'skip' ? '봇이 넘긴 글' : x.ai_status === 'staff' ? '직원 답 필요' : (P.why(raw) || '')), has_draft: !!draft, can_send: !done };
        if (x.store === 'biz') thread.store = 'biz';   // #1202 직영몰 문의만 · 아니면 칸 없음(톡톡 #1201 과 같은 칸 → 화면 「직영몰」 알약)
        Object.defineProperty(thread, '_card', { value: { kind: c, id: String(x.id), at, item: clip(raw.product_name, 60), state: !done ? 'open' : auto ? 'ai' : 'staff', why: P.why(raw), question: clip(question, 600), answer: clip(ans, 1200), draft: clip(draft || '', 1200), seen_by: x.reviewed_by || '' } });
        return { thread, raw, done, auto, ans, draft, at, question };
    }
    async function postThreads(c, { scope, q }) {
        const P = POST[c];
        const r = await pool.query(`SELECT ${POST_COLS(c)} FROM ${P.table()} WHERE collected_at > NOW() - ($1 || ' days')::interval ORDER BY collected_at DESC, ${P.id} DESC LIMIT 300`, [String(DAYS)]);
        const ql = String(q || '').toLowerCase(); const out = []; const marks = await readMarks(c);
        for (const x of r.rows) {
            const s = postShape(c, x, marks.get(String(x.id)) || null);
            if (scope === 'active' && s.thread.unread <= 0) continue;
            if (scope === 'open' && !s.thread.needs_reply) continue;
            if (ql && !(s.question + '\n' + s.ans + '\n' + (s.draft || '') + '\n' + s.thread.title + '\n' + s.thread.id).toLowerCase().includes(ql)) continue;
            out.push(s.thread);
        }
        return out.sort(byLastAt);   // #1184 A12 시각 숫자로 정렬(종전 = 글자 비교라 'Z' 시각과 '+09:00' 시각이 최대 9시간 어긋남)
    }
    // #1507(대표 12/22 「손님 연락 숫자 다시 1초 안」) 숫자 셈 전용 = postThreads 와 같은 줄·같은 순서(WHERE·ORDER BY·LIMIT 글자 그대로)를 셈에 쓰는 칸만 읽어 postShape 의 unread·needs_reply 를 그대로 셈
    //   종전 셈은 목록용 통째 줄(raw 전체 + to_jsonb(줄 통째) ->> 'store' · 줄 너비 1.7KB)을 300개 끌고 정렬 → DB 116ms(바쁠 땐 몇 초) · 이 조회 = 2ms 안팎. raw 는 날짜 한 칸(P.atKey)만 = P.at(raw) 값 같음. 목록·카드·찾기는 종전 postThreads 그대로
    async function postCountList(c) {
        const P = POST[c], k = P.atKey;
        const r = await pool.query(`SELECT ${P.id}::text AS id, jsonb_build_object('${k}', raw -> '${k}') AS raw, answered, posted_by, ${iso('posted_at')} AS posted_at, ${iso('reviewed_at')} AS reviewed_at, ${iso('collected_at')} AS collected_at
            FROM ${P.table()} WHERE collected_at > NOW() - ($1 || ' days')::interval ORDER BY collected_at DESC, ${P.id} DESC LIMIT 300`, [String(DAYS)]);
        const marks = await readMarks(c);
        return r.rows.map(x => postShape(c, x, marks.get(String(x.id)) || null).thread);
    }
    async function postRow(c, id) {
        const P = POST[c]; if (!P.okId(String(id || ''))) throw bad(400, '어느 문의인지 알 수 없어요');
        const x = (await pool.query(`SELECT ${POST_COLS(c)} FROM ${P.table()} WHERE ${P.id}::text = $1`, [String(id)])).rows[0];
        if (!x) throw bad(404, '없는 문의예요(수집 뒤 다시 열어 주세요)');
        return x;
    }
    async function postDetail(c, id) {
        const x = await postRow(c, id); const s = postShape(c, x, await readMark(c, id)); const messages = [{ id: 'q', direction: 'in', sender: 'customer', body: s.question, at: s.at }];
        if (s.done) messages.push({ id: 'a', direction: 'out', sender: s.auto ? 'bot' : 'staff', by: s.auto ? '' : clip(x.posted_by || '', 20), via: x.posted_at ? 'office' : 'center', body: clip(s.ans || '(답변 내용은 스마트스토어 센터에서 확인해 주세요)', 3000), at: x.posted_at || s.at });
        return { x, s, thread: s.thread, messages, draft: s.draft, can_send: !s.done, cannot_why: s.done ? ALREADY : '', can_draft: !s.done && typeof postGen(c) === 'function', post_error: s.done ? '' : clip(x.post_error, 300),
            limits: { max_chars: POST_MAX, confirm: false, public: c === 'qna', pii_note: c === 'qna' ? '공개 게시판이에요 — 전화번호·주소·이메일이 들면 등록되지 않아요' : '주소·이메일이 들면 등록되지 않아요(전화번호는 돼요)' } };
    }
    async function postRead(c, id, name, undo) {
        const P = POST[c]; if (!P.okId(String(id || ''))) throw bad(400, '어느 문의인지 알 수 없어요');
        await postRow(c, id);
        await setRead(c, id, name, undo);   // reviewed_at 은 건드리지 않는다
    }
    async function postSend(c, id, text, actor) {
        const P = POST[c]; const fn = P.fn(); if (typeof fn !== 'function') throw bad(503, '등록하는 길이 꺼져 있어요');
        await postRow(c, id);
        if (text.length > POST_MAX) throw bad(400, '답변은 2,000자까지 등록할 수 있어요');
        // 집기: 아직 안 답했고 아무도 등록하는 중이 아닐 때만 한 사람이 집는다(2분 넘게 멈춘 집기는 풀린 것으로 본다)
        const claim = await pool.query(`UPDATE ${P.table()} SET posting_at = NOW() WHERE ${P.id}::text = $1 AND answered IS NOT TRUE AND posted_at IS NULL AND (posting_at IS NULL OR posting_at < NOW() - interval '2 minutes') RETURNING ${P.id}`, [String(id)]);
        if (!claim.rows.length) {
            const cur = (await pool.query(`SELECT answered, posted_at FROM ${P.table()} WHERE ${P.id}::text = $1`, [String(id)])).rows[0];
            if (cur && (cur.answered || cur.posted_at)) throw bad(409, ALREADY, { code: 'already' });
            throw bad(409, '다른 분이 지금 이 문의에 답을 등록하는 중이에요. 잠시 뒤 다시 열어 주세요.', { code: 'busy' });
        }
        try { await fn(P.arg(id), text, actor, P.opts); }
        catch (e) {
            await pool.query(`UPDATE ${P.table()} SET posting_at = NULL WHERE ${P.id}::text = $1`, [String(id)]).catch(() => { });
            const st = Number(e && e.status) || 500; const em = clip((e && e.message) || '', 400);
            if (st === 409) throw bad(409, ALREADY, { code: 'already' });
            if (st === 403 && /^개인정보 의심/.test(em)) throw bad(403, em, { code: 'pii' });                 // 우리 쪽 개인정보 검사(등록 함수 안)
            if (st === 400 || st === 404) throw bad(st, em || '등록하지 못했어요', { code: 'post_failed' });      // 빈 글 · 길이 · 없는 문의(등록 함수의 한국어 사유)
            // 그 밖(네이버·중계서버의 401·403·5xx 등)은 502 로 — 화면이 401 을 「로그인 만료」로 읽어 쓰던 답이 날아가지 않게
            throw bad(502, '네이버에 등록하지 못했어요' + (em ? ': ' + em : '') + ' — 잠시 뒤 다시 해 주세요.', { code: 'post_failed', upstream: st });
        }
        await pool.query(`UPDATE ${P.table()} SET posting_at = NULL, reviewed_at = COALESCE(reviewed_at, NOW()), reviewed_by = COALESCE(reviewed_by, $2) WHERE ${P.id}::text = $1`, [String(id), clip(actor.name, 50)]);
        await setRead(c, id, actor.name, false);
        return { ok: true, state: 'done' };
    }

    // ───────── 탭 숫자 ─────────
    // #1433 탭 숫자 기억 = 30초(종전 8) · 쓰기 뒤에는 cntInvalidate() 로 바로 비움(세대 번호 = 비우기 전에 시작한 셈이 옛 값을 다시 넣지 못함) · 같은 세대의 셈이 돌고 있으면 그 셈을 같이 기다림(겹쳐 세지 않음)
    //   🔴 목록(GET /api/inbox/threads)은 이 셈을 기다리지 않는다 — 기억이 살아 있으면 싣고, 없으면 counts: null 로 먼저 답하고 뒤에서 셈(화면이 null 이면 /api/inbox/counts 로 채움). 되돌리면 verify-1433 이 깨진다.
    //   시험 = deps.cntMs(없으면 testMode 0 = 기억 안 씀 · 그때 목록은 종전처럼 셈을 기다려 싣는다)
    const CNT_TTL = deps.cntMs != null ? Number(deps.cntMs) : (deps.testMode ? 0 : 30000);
    let _cnt = null, _cntGen = 0, _cntP = null;
    const DONE_WAIT = deps.doneWaitMs != null ? Number(deps.doneWaitMs) : 800;   // #1449 [확인] 응답이 새 숫자를 기다리는 한도(ms)
    const cntInvalidate = () => { _cntGen++; _cnt = null; };
    const cntWhole = v => !!(v && v.talk && v.qna && v.inquiry && (v.sms || typeof hook('sms') !== 'function'));   // 한 채널이라도 셈에 실패(null)했으면 기억에 안 넣고 돌려만 줌 — 일부 실패가 30초 굳어 그 탭 숫자가 꺼지지 않게(문자 모듈이 원래 없는 곳의 sms null 은 실패 아님)
    const countsPeek = () => (_cnt && Date.now() - _cnt.at < CNT_TTL) ? _cnt.v : null;
    function countsCached() {
        const hit = countsPeek(); if (hit) return Promise.resolve(hit);
        if (CNT_TTL > 0 && _cntP && _cntP.g === _cntGen) return _cntP.p;
        const g = _cntGen, t0 = Date.now();
        const p = counts().then(v => { if (CNT_TTL > 0 && g === _cntGen && cntWhole(v)) _cnt = { at: Date.now(), v }; slow('손님 연락 숫자', Date.now() - t0, _cntParts.get(v)); return v; });
        const ent = { g, p }; _cntP = ent; const clear = () => { if (_cntP === ent) _cntP = null; }; p.then(clear, clear);
        return p;
    }
    const countsWarm = () => { countsCached().catch(e => log.error('[문의 창] 숫자 미리 셈 실패:', e && e.message)); };
    async function counts() {
        const one = async fn => { try { const l = await fn(); return { unread: l.filter(x => x.unread > 0).length, open: l.filter(x => x.needs_reply).length }; } catch (e) { log.error('[문의 창] 셈 실패:', e.message); return null; } };
        const parts = {}, tm = async (k, fn) => { const t = Date.now(); try { return await fn(); } finally { parts[k] = Date.now() - t; } };   // #1436 갈래별 걸린 시간(ms) — 느린 조회 기록에만 씀(응답·숫자 무변경)
        const [talk, qna, inquiry, sms] = await Promise.all([tm('talk', () => one(() => talkThreads({ scope: 'all' }))), tm('qna', () => one(() => postCountList('qna'))), tm('inquiry', () => one(() => postCountList('inquiry'))), tm('sms', () => smsCount())]);   // #1507 상품문의·주문문의 = 셈 전용 가벼운 조회(줄·판정 같음)
        const v = { talk, qna, inquiry, sms: sms ? { unread: sms.unread, open: sms.open } : null };   // #661 문자(문자 모듈이 없으면 null)
        _cntParts.set(v, parts);
        return v;
    }
    const _cntParts = new WeakMap();
    // #676(대표 10/12 실물 — 「지금 챙길 일 · 봇 실패 n건」이 어느 대화인지 모르고 확인해도 안 없어짐): 봇 실패 = 이 창의 미처리(needs_reply)와 같은 집합 가운데 봇이 답을 못 낸 것
    //   톡톡 = 미처리 줄(직원 답·[확인] 뒤면 빠짐 · 14일) 중 [AI에러…] 또는 [SKIP-무응답]인데 물음·요청 낱말이 있는 글(needsRe = 텔레그램 「봇이 답 못함」과 같은 낱말표 · server.js 가 넘겨 줌)
    //   문자 = 문자 모듈의 고리(botfail_sms — 미처리(OPEN_SQL) 중 AI·발송 실패 갈래 · [처리함]·답 뒤면 빠짐)
    //   items = 그 대화로 바로 열 재료(ch · id = 이 창의 대화 id · why · at · who) 최근순 최대 10 · more = 못 실은 수
    async function botFails(opts) {
        const needsRe = opts && opts.needsRe instanceof RegExp ? opts.needsRe : null; let talk = [], sms = [];
        try {
            talk = (await talkThreads({ scope: 'open' })).filter(th => { const o = th._bot || {}; return /^\[AI에러/.test(o.b) || (o.b === '[SKIP-무응답]' && (!needsRe || needsRe.test(o.msg || ''))) || BIZ_SILENT.test(o.b); })   // #1201 직영몰 무응답 두 표식 = 직원 몫 확정(낱말표 없이 늘)
                .map(th => ({ ch: 'talk', id: th.id, why: /^\[AI에러/.test(th._bot.b) ? '봇이 답을 만들지 못함' : BIZ_SILENT.test(th._bot.b) ? botSilent(th._bot.b) : '봇이 답하지 않고 넘긴 글', at: th.last_at, who: th.title }));
        } catch (e) { log.error('[문의 창] 봇 실패(톡톡) 셈 실패:', e.message); }
        const f = hook('botfail_sms');
        if (typeof f === 'function') { try { sms = (await f()) || []; } catch (e) { log.error('[문의 창] 봇 실패(문자) 셈 실패:', e.message); } }
        const all = talk.concat(sms).sort((a, b) => new Date(b.at || 0) - new Date(a.at || 0));
        return { count: all.length, talk: talk.length, sms: sms.length, items: all.slice(0, 10), more: Math.max(0, all.length - 10) };
    }
    if (desk && typeof desk.hook === 'function' && !deps.testMode) desk.hook('botfail', async opts => { await ensure(); return botFails(opts); });
    async function smsOpen() { const f = hook('sms'); if (typeof f !== 'function') return null; try { return await f(); } catch (e) { log.error('[문의 창] 문자 셈 실패:', e.message); return null; } }
    // #1436 숫자 셈은 문자 모듈의 숫자 전용 고리('sms_count' = 조회 1개)로 — 종전엔 카드용 묶음('sms' = 숫자 + 30줄 + 구매이력 조회)을 통째로 불렀다. 그 고리가 없으면 종전 고리로(값은 같음).
    async function smsCount() { const f = hook('sms_count'); if (typeof f !== 'function') return smsOpen(); try { return await f(); } catch (e) { log.error('[문의 창] 문자 셈 실패:', e.message); return null; } }
    // #661 「확인 필요 문의」 칸 = 이 창의 전체 목록(scope=all)을 간단히(대표 10/12 — 네이버 톡톡상담관리 꼴): 최근 대화순 · 채널당 CARD_MAX 줄(대기 줄은 빠짐없이 먼저 담는다) ·
    //   줄마다 needs_reply(= 대기 · 칩 숫자가 세는 것)·done·last_* 를 단다. 숫자(counts.open)는 이 창의 「답 안 한 것」과 같은 값. more = 카드에 못 실은 줄 수(창에서 봄)
    const CARD_MAX = 30;
    const cardPick = l => { const w = l.filter(x => x.needs_reply), r = l.filter(x => !x.needs_reply); return w.concat(r.slice(0, Math.max(0, CARD_MAX - w.length))).sort(byLastAt); };
    async function cardData() {
        const one = async fn => { try { const l = await fn(); const p = cardPick(l); return { n: l.filter(x => x.needs_reply).length, more: l.length - p.length,
            items: p.map(x => Object.assign({}, x._card, { seen: !!x.done, done: !!x.done, needs_reply: !!x.needs_reply, unread: x.unread, title: x.title, sub: x.sub, sub_ch: x.sub_ch, last_dir: x.last_dir, last_text: x.last_text, last_at: x.last_at, can_send: x.can_send })) }; } catch (e) { log.error('[문의 창] 카드 줄 실패:', e.message); return null; } };
        const [talk, qna, inquiry, sms] = await Promise.all([one(() => talkThreads({ scope: 'all' })), one(() => postThreads('qna', { scope: 'all' })), one(() => postThreads('inquiry', { scope: 'all' })), smsOpen()]);
        const cnt = v => v ? { open: v.n, ai: 0, staff: 0 } : null;
        return { days: DAYS, talk: talk && talk.items, qna: qna && qna.items, inquiry: inquiry && inquiry.items, sms: sms ? sms.items : null,
            counts: { talk: cnt(talk), qna: cnt(qna), inquiry: cnt(inquiry), sms: sms ? { open: sms.open } : null },
            more: { talk: talk ? talk.more : 0, qna: qna ? qna.more : 0, inquiry: inquiry ? inquiry.more : 0, sms: sms ? (sms.more || 0) : 0 }, at: new Date().toISOString() };
    }
    if (desk && typeof desk.hook === 'function' && !deps.testMode) { desk.hook('card', async seen => { await ensure(); return cardData(seen); }); desk.hook('changed', () => { cntInvalidate(); talkInvalidate(); });   /* #702 카드 쪽 [확인] 뒤 톡톡 목록 기억도 비움 */ }

    // ───────── 라우트 ─────────
    const chOf = v => { const c = String(v || ''); if (!CHS.includes(c)) throw bad(400, '채널은 talk · qna · inquiry 중 하나예요'); return c; };
    app.get('/api/inbox/counts', authMiddleware, wrap(async (req, res) => res.json({ ok: true, counts: await countsCached(), at: new Date().toISOString() })));
    app.get('/api/inbox/threads', authMiddleware, wrap(async (req, res) => {
        const c = chOf(req.query.ch || 'talk'); const scope = ['all', 'open'].includes(req.query.scope) ? req.query.scope : 'active'; const q = clip(String(req.query.q || '').trim(), 60);
        const t0 = Date.now();
        const threads = c === 'talk' ? await talkThreads({ scope, q }) : await postThreads(c, { scope, q });
        // #1433 숫자 셈을 기다리지 않는다(어느 탭을 눌러도 네 채널 셈이 끝나야 목록이 오던 것) — 기억이 살아 있으면 그 값 · 없으면 null 로 먼저 답하고 뒤에서 셈
        let cv = countsPeek();
        if (!cv) { if (CNT_TTL > 0) countsWarm(); else cv = await countsCached(); }
        slow('손님 연락 목록', Date.now() - t0);
        res.json({ ok: true, ch: c, scope, days: DAYS, threads, counts: cv, at: new Date().toISOString() });
    }));
    app.get('/api/inbox/threads/:ch/:id', authMiddleware, wrap(async (req, res) => {
        const c = chOf(req.params.ch), id = String(req.params.id || ''), peek = req.query.peek === '1';
        const d = c === 'talk' ? await talkDetail(id) : await postDetail(c, id);
        void peek;   // #1453 열기만 해서는 읽음으로 안 바꾼다(종전 = 안 읽은 글이 있으면 여는 순간 읽음 표식) — 안 읽음은 답·[확인]·[읽음 표시]로만 없어짐 · ?peek=1 은 옛 화면용으로 받기만
        res.json({ ok: true, thread: d.thread, messages: d.messages, draft: d.draft, can_send: d.can_send, cannot_why: d.cannot_why, can_draft: d.can_draft, post_error: d.post_error || '', limits: d.limits });
    }));
    const readRoute = undo => wrap(async (req, res) => {
        const c = chOf(req.params.ch), id = String(req.params.id || '');
        if (c === 'talk') await talkRead(id, who(req).name, undo); else await postRead(c, id, who(req).name, undo);
        cntInvalidate(); res.json({ ok: true });
    });
    // #1453 [읽음 표시](한 건·여럿) — 안 읽음 숫자만 없앤다(reviewed_at 무접촉 = 답이 필요한 건은 미처리에 남음) · 직원 누구나 · 한 번에 READ_MAX 건
    //   body { ch, items [{ id, upto }] } · upto = 화면이 본 마지막 안 읽은 손님 글 시각(톡톡 목록·대화의 read_upto · 없으면 지금) → 읽음 시각 = 그 시각(지금보다 늦지 않게 · 이미 더 늦게 읽은 표식이면 그대로)
    //   지금 안 읽음이 아닌 대화는 건너뜀 · 응답 { n, needs(그중 답이 필요한 건), undo [{ id, prev }] (되돌리기 재료 = 전 표식 · 없었으면 null), counts }
    const READ_MAX = 200;
    const cntSoon = async () => { const cp = countsCached(); cp.catch(() => { }); return CNT_TTL > 0 ? Promise.race([cp, new Promise(r => { const t = setTimeout(() => r(null), DONE_WAIT); if (t.unref) t.unref(); })]) : cp; };   // [확인](#1449)과 같은 기다림
    const readIdOk = (c, v) => c === 'talk' ? /^[0-9a-f]{16}$/.test(v) : POST[c].okId(v);
    app.post('/api/inbox/read-many', authMiddleware, wrap(async (req, res) => {
        const b = req.body || {}; const c = chOf(b.ch); const raw = Array.isArray(b.items) ? b.items : [];
        if (!raw.length) throw bad(400, '읽음으로 표시할 대화를 골라 주세요');
        if (raw.length > READ_MAX) throw bad(400, `한 번에 ${READ_MAX}건까지 할 수 있어요`);
        const want = new Map(); for (const x of raw) { const id = String(x && x.id != null ? x.id : ''); if (readIdOk(c, id)) want.set(id, tsOf(x.upto)); }
        if (!want.size) throw bad(400, '읽음으로 표시할 대화를 골라 주세요');
        const list = c === 'talk' ? await talkThreads({ scope: 'all' }) : await postThreads(c, { scope: 'all' });
        const by = new Map(list.map(th => [String(th.id), th]));
        let far = 0; for (const id of want.keys()) { if (by.has(id) || far >= 5) continue; far++; try { const d = c === 'talk' ? await talkDetail(id) : await postDetail(c, id); by.set(id, d.thread); } catch (e) { /* 없는 대화 = 건너뜀 */ } }   // 목록 건수 밖의 대화(알림으로 연 것)는 몇 건만 따로 확인
        const marks = await readMarks(c); const ids = [], ups = [], undo = []; let needs = 0;
        for (const [id, up] of want) { const th = by.get(id); if (!th || !(th.unread > 0)) continue; ids.push(id); ups.push(up); undo.push({ id, prev: marks.get(id) || null }); if (th.needs_reply) needs++; }
        if (ids.length) {
            const got = await pool.query(`INSERT INTO ${T.reads} (ch, tkey, read_at, read_by, forced_unread) SELECT $1, v.k, LEAST(NOW()::timestamp, COALESCE(v.u::timestamp, NOW()::timestamp)), $2, false FROM unnest($3::text[], $4::text[]) AS v(k, u)
                ON CONFLICT (ch, tkey) DO UPDATE SET read_at = GREATEST(${T.reads}.read_at, EXCLUDED.read_at), read_by = EXCLUDED.read_by, forced_unread = false RETURNING tkey, read_at::text AS set`, [c, clip(who(req).name, 50), ids, ups]);
            const setOf = new Map(got.rows.map(x => [x.tkey, x.set])); for (const u of undo) u.set = setOf.get(u.id) || null;   // 되돌리기 재료 = 우리가 찍은 값(마이크로초까지 글자 그대로)
            if (c === 'talk') talkInvalidate(); cntInvalidate();
            if (writeAudit) await writeAudit({ action: 'update', targetType: 'inbox_thread', targetId: null, changes: { after: { ch: c, read_mark: ids.length, needs_left: needs, ids: ids.slice(0, 20) } }, source: 'inbox_threads', actor: who(req) }).catch(() => { });
        }
        res.json({ ok: true, n: ids.length, needs, undo, counts: ids.length ? await cntSoon() : countsPeek() });
    }));
    // 되돌리기 = 전 표식 그대로(없었으면 표식 줄을 지움) · [확인]·답(reviewed_at)은 건드리지 않는다
    app.post('/api/inbox/read-undo', authMiddleware, wrap(async (req, res) => {
        const b = req.body || {}; const c = chOf(b.ch); const raw = Array.isArray(b.items) ? b.items : [];
        if (!raw.length || raw.length > READ_MAX) throw bad(400, '되돌릴 것이 없어요');
        // #1453 점검: 지금 표식이 [읽음 표시]가 찍은 값(set) 그대로이고 「안 읽음으로」가 아닐 때만 되돌림 — 그 사이 다른 읽음(답·[확인] 뒤 표식 · 다른 직원의 읽음 표시)이 찍혔으면 그대로 둠(문자 read-undo 와 같은 뜻)
        const TS_TXT = /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d(\.\d{1,6})?$/;
        const del = [], dset = [], ids = [], ats = [], fs2 = [], sets = []; let total = 0;
        for (const x of raw) { const id = String(x && x.id != null ? x.id : ''); if (!readIdOk(c, id)) continue; const st = String((x && x.set) || ''); if (!TS_TXT.test(st)) continue; const p = x.prev; total++; if (p == null) { del.push(id); dset.push(st); } else { const at = tsOf(p.at); if (at) { ids.push(id); ats.push(at); fs2.push(!!p.forced); sets.push(st); } else total--; } }
        if (!del.length && !ids.length) throw bad(400, '되돌릴 것이 없어요');
        let n = 0;
        if (del.length) n += (await pool.query(`DELETE FROM ${T.reads} r USING unnest($2::text[], $3::text[]) AS v(k, st) WHERE r.ch = $1 AND r.tkey = v.k AND r.read_at = v.st::timestamp AND NOT r.forced_unread`, [c, del, dset])).rowCount;
        if (ids.length) n += (await pool.query(`UPDATE ${T.reads} r SET read_at = v.at::timestamp, forced_unread = v.f FROM unnest($2::text[], $3::text[], $4::boolean[], $5::text[]) AS v(k, at, f, st) WHERE r.ch = $1 AND r.tkey = v.k AND r.read_at = v.st::timestamp AND NOT r.forced_unread`, [c, ids, ats, fs2, sets])).rowCount;
        if (n) { if (c === 'talk') talkInvalidate(); cntInvalidate(); }
        if (n && writeAudit) await writeAudit({ action: 'update', targetType: 'inbox_thread', targetId: null, changes: { after: { ch: c, read_mark_undo: n, ids: del.concat(ids).slice(0, 20) } }, source: 'inbox_threads', actor: who(req) }).catch(() => { });
        res.json({ ok: true, n, skipped: total - n, counts: n ? await cntSoon() : countsPeek() });
    }));
    // #1455 [확인] 한 건(/api/inbox/done)과 묶음(/api/inbox/done-many)이 같이 쓰는 처리 — 뜻이 갈리지 않게 여기 한 곳
    async function doneOne(c, id, name, undo) {
        let talk = null;
        if (c === 'talk') { const d = await talkDetail(id); talk = { uid: d.last.user_id, rowId: d.lq.id }; }
        else { if (!POST[c].okId(id)) throw bad(400, '어느 문의인지 알 수 없어요'); await postRow(c, id); }
        await setDone(c, id, name, undo, talk);
    }
    // #1455(대표 12/16) 미처리 여럿 지우기 — 고른 미처리 대화를 한 번에 [확인](한 건 [확인]과 같은 setDoneMany) · 직원 누구나 · 한 번에 READ_MAX 건
    //   body { ch, items [{ id, seen }], undo? } · seen = 고른 순간 화면이 본 그 대화의 last_at → 지금 값과 다르면(그 사이 손님 새 글·답) 건너뜀(skipped_new)
    //   지금 미처리(needs_reply)가 아닌 대화는 건너뜀 · undo = [확인]만 된 대화(답은 없음)만 되돌림
    //   「느려지지 않게」: 판정은 목록 한 번(톡톡 = 30초 기억 → 그 사이 온 새 글은 seen·seen_id 대조와 「본 데까지」 읽음 시각으로 지킴 · 판정 줄 id·손님 값은 목록 줄의 숨은 칸 _card.id·_uid)으로 하고 쓰기는 setDoneMany 한 번 — 건수가 늘어도 SQL 수는 그대로(목록 밖 대화만 5건까지 따로 확인)
    //   응답 { n, ids(한 것 = 되돌리기 재료), skipped_new, skipped, counts }
    app.post('/api/inbox/done-many', authMiddleware, wrap(async (req, res) => {
        const b = req.body || {}; const c = chOf(b.ch); const raw = Array.isArray(b.items) ? b.items : []; const undo = b.undo === true;
        if (!raw.length) throw bad(400, undo ? '되돌릴 것이 없어요' : '지울 미처리 대화를 골라 주세요');
        if (raw.length > READ_MAX) throw bad(400, `한 번에 ${READ_MAX}건까지 할 수 있어요`);
        const want = new Map(), wantId = new Map(); for (const x of raw) { const id = String(x && x.id != null ? x.id : ''); if (readIdOk(c, id)) { want.set(id, x && typeof x.seen === 'string' ? x.seen.slice(0, 40) : null); const sid = Number(x && x.seen_id); if (Number.isInteger(sid) && sid > 0) wantId.set(id, sid); } }   // seen_id = 고른 순간 화면이 본 판정 줄 번호(톡톡 · 같은 초에 온 새 글도 가려냄 · 옛 화면은 안 보냄 = seen 만 대조)
        if (!want.size) throw bad(400, undo ? '되돌릴 것이 없어요' : '지울 미처리 대화를 골라 주세요');
        const list = c === 'talk' ? await talkThreads({ scope: 'all' }) : await postThreads(c, { scope: 'all' });
        const by = new Map(list.map(th => [String(th.id), th]));
        let far = 0; for (const id of want.keys()) { if (by.has(id) || far >= 5) continue; far++; try { const d = c === 'talk' ? await talkDetail(id) : await postDetail(c, id); by.set(id, c === 'talk' ? Object.assign({}, d.thread, { _uid: d.last.user_id, _card: { id: d.lq.id, at: d.lq.at } }) : d.thread); } catch (e) { /* 없는 대화 = 건너뜀 */ } }
        const go = []; let fresh2 = 0, skipped = 0;
        for (const [id, seen] of want) {
            const th = by.get(id);
            if (!th) { skipped++; continue; }
            if (undo) { if (!(th.done && th.state !== 'done' && th.state !== 'staff')) { skipped++; continue; } }
            else {
                if (!th.needs_reply) { skipped++; continue; }
                if ((seen != null && String(th.last_at || '') !== seen) || (c === 'talk' && wantId.has(id) && Number(th._card && th._card.id) !== wantId.get(id))) { fresh2++; continue; }   // 고른 뒤 손님 새 글이 옴 = 그 대화는 그대로 둠
            }
            if (c === 'talk' && !(th._uid && th._card && th._card.id)) { skipped++; continue; }
            go.push({ key: id, uid: th._uid, rowId: th._card && th._card.id, readAt: c === 'talk' ? tsOf(th.read_upto || (th._card && th._card.at) || th.last_at) : null });   // 톡톡 읽음 시각 = 안 읽은 글이 있으면 그 마지막 글 · 없으면 판정 줄의 손님 글 시각(직원 답 시각 아님) · 문의는 표식만 있으면 읽음이라 지금
        }
        const ids = go.map(x => x.key);
        if (ids.length) {
            await setDoneMany(c, go, who(req).name, undo, { upto: true });
            cntInvalidate();
            if (writeAudit) await writeAudit({ action: 'update', targetType: 'inbox_thread', targetId: null, changes: { after: Object.assign({ ch: c, ids: ids.slice(0, 20) }, undo ? { done_many_undo: ids.length } : { done_many: ids.length, skipped_new: fresh2 }) }, source: 'inbox_threads', actor: who(req) }).catch(() => { });
        }
        res.json({ ok: true, n: ids.length, ids, skipped_new: fresh2, skipped, counts: ids.length ? await cntSoon() : countsPeek() });
    }));
    // #660 「확인」 — 그 대화를 손님 새 글이 오기 전까지 숫자에서 뺀다(undo = 되돌림). 응답에 바뀐 탭 숫자를 같이 준다
    app.post('/api/inbox/done', authMiddleware, wrap(async (req, res) => {
        const b = req.body || {}; const c = chOf(b.ch), id = String(b.id == null ? '' : b.id), undo = b.undo === true || b.undo === 'true' || b.undo === 1;
        await doneOne(c, id, who(req).name, undo); cntInvalidate();
        // #1449 새 숫자 셈을 DONE_WAIT 까지만 기다린다 — 넘으면 counts: null 로 먼저 답함(화면은 null 이면 /api/inbox/counts 로 채움 = 돌고 있는 같은 셈을 같이 기다림 · 숫자 값·맞는 시각은 종전과 같고 [확인] 단추만 먼저 풀림)
        const cp = countsCached(); cp.catch(() => { });
        res.json({ ok: true, done: !undo, counts: CNT_TTL > 0 ? await Promise.race([cp, new Promise(r => { const t = setTimeout(() => r(null), DONE_WAIT); if (t.unref) t.unref(); })]) : await cp });
    }));
    app.post('/api/inbox/threads/:ch/:id/read', authMiddleware, readRoute(false));
    app.post('/api/inbox/threads/:ch/:id/unread', authMiddleware, readRoute(true));
    app.post('/api/inbox/threads/:ch/:id/send', authMiddleware, wrap(async (req, res) => {
        const c = chOf(req.params.ch), id = String(req.params.id || ''); const b = req.body || {}; const actor = who(req);
        const text = String(b.text == null ? '' : b.text).replace(/\r\n/g, '\n').trim();
        if (!text) throw bad(400, '보낼 글을 적어 주세요');
        // 순서: 보낼 수 없는 대화(이미 답함 · 카카오 등) 판정 → 화면이 본 초안(seen) 대조 → 보내기. seen 은 문자열일 때만 대조한다(문자 창 send-draft 와 같은 뜻)
        const d0 = c === 'talk' ? await talkDetail(id) : await postDetail(c, id);
        if (!d0.can_send) throw c === 'talk' ? bad(400, d0.cannot_why) : bad(409, ALREADY, { code: 'already' });
        if (typeof b.seen === 'string' && b.seen !== String(d0.draft || '')) throw bad(409, '초안이 바뀌었어요. 다시 확인하고 보내 주세요.', { code: 'draft_changed', draft: d0.draft || null });
        const r = c === 'talk' ? await talkSend(id, text, actor) : await postSend(c, id, text, actor);
        cntInvalidate();
        if (writeAudit) await writeAudit({ action: 'send', targetType: 'inbox_thread', targetId: null, changes: { after: { ch: c, id: c === 'talk' ? id : String(id), length: text.length } }, source: 'inbox_threads', actor }).catch(e => log.error('[문의 창] audit 실패(무시):', e.message));
        res.json(r);
    }));
    app.post('/api/inbox/threads/:ch/:id/draft', authMiddleware, wrap(async (req, res) => {
        const c = chOf(req.params.ch); if (c !== 'talk') return res.json(await postMakeDraft(c, String(req.params.id || ''), who(req)));   // #1130 상품문의·주문문의
        res.json(await talkMakeDraft(String(req.params.id || ''), who(req)));
    }));
    // #1109-b(대표 11/11 「지우면 없어져야 해」) 톡톡 [지우기] = 답 칸 글이 지금 서버 초안 그대로면 초안 줄도 지움(「초안」 칩·다시 열 때 채우기 사라짐) · 다르면(그 사이 새 초안) 안 지움 · 미처리(needs_reply)는 대화 글로 정해져 그대로
    app.post('/api/inbox/threads/:ch/:id/draft-clear', authMiddleware, wrap(async (req, res) => {
        const c = chOf(req.params.ch);
        if (c !== 'talk') {   // #1130 상품문의·주문문의 [지우기] = ai_draft 가 본 글 그대로일 때만 비움(답한 문의 = 그대로)
            const P = POST[c], id = String(req.params.id || ''); if (!P.okId(id)) throw bad(404, '없는 문의예요');
            const seen = req.body && typeof req.body.seen === 'string' ? req.body.seen : null; if (seen === null) throw bad(400, 'seen 이 필요해요');
            const r = await pool.query(`UPDATE ${P.table()} SET ai_draft = NULL WHERE ${P.id}::text = $1 AND ai_draft IS NOT NULL AND btrim(ai_draft, E' \\n\\r\\t') = btrim($2::text, E' \\n\\r\\t') AND NOT COALESCE(answered, false) AND posted_at IS NULL RETURNING ${P.id}`, [id, seen]);
            if (r.rowCount) { cntInvalidate(); if (writeAudit) await writeAudit({ action: 'update', targetType: 'inbox_thread', targetId: null, changes: { after: { ch: c, id, draft_cleared: true } }, source: 'inbox_threads', actor: who(req) }).catch(() => { }); }
            return res.json({ ok: true, cleared: r.rowCount > 0 });
        }
        const tkey = String(req.params.id || ''); if (!/^[0-9a-f]{16}$/.test(tkey)) throw bad(404, '없는 대화예요');
        const seen = req.body && typeof req.body.seen === 'string' ? req.body.seen : null; if (seen === null) throw bad(400, 'seen 이 필요해요');
        const r = await pool.query(`DELETE FROM ${T.drafts} WHERE ch = 'talk' AND tkey = $1 AND btrim(body, E' \\n\\r\\t') = btrim($2::text, E' \\n\\r\\t') RETURNING tkey`, [tkey, seen]);
        if (r.rowCount) { talkInvalidate(); if (writeAudit) await writeAudit({ action: 'update', targetType: 'inbox_thread', targetId: null, changes: { after: { ch: 'talk', id: tkey, draft_cleared: true } }, source: 'inbox_threads', actor: who(req) }).catch(() => { }); }
        res.json({ ok: true, cleared: r.rowCount > 0 });
    }));

    return { ensure, counts, keyOf, invalidate: () => { cntInvalidate(); talkInvalidate(); },   /* #1433 서버가 새 문의를 수집·자동 등록한 뒤 부름 */ tables: T, _talkThreads: talkThreads, _postThreads: postThreads, _postCountList: postCountList, _cardData: cardData, _botFails: botFails };
};
