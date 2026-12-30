// #610 회사폰(폴드7) 문자 반자동 응대 — 서버 쪽 핵심(총괄 · 2026-10-10)
//   구조: 회사폰의 SMSGate 앱(cloud 모드)이 받은 문자·보낸 문자·전송 결과·MMS 사진을 이 서버의 /api/sms/webhook 으로 올린다.
//         서버는 문자 표(sms_threads · sms_messages · sms_images)에 적고, 모드에 따라 ①record = 기록만 ②draft = 봇 초안만(직원이 [이대로 보내기])
//         ③auto = 유예(기본 75초) 뒤 자동 발송. 보내기는 SMSGate cloud API 에 Basic 인증으로 POST(폰이 실제 SMS 를 보냄 · 0원).
//   🔴 원칙: 상태는 전부 DB(재시작 안전 · 톡톡봇의 메모리 Map 방식은 쓰지 않는다) · 봇 발송분 판정은 gateway_id(메시지 id)로 대조(글자 일치 아님)
//           · 손님 전체 번호·주소는 화면 API 밖으로 안 나감(끝 4자리 · 가림값) · 사진은 sms_images 에 두고 30일 뒤 비움(db_retention.enabled 가 true 일 때만)
//           · 우리가 보낸 id 가 아닌 sms:sent(대시보드 등 전달 앱의 다른 발신)는 gateway_other 로 적고 그 대화의 봇 큐를 멈춤 · 🔴 직원이 삼성 메시지에서 손으로 보낸 글은 앱이 안 올림 → 직원 답은 화면에서만.
//   의존 모듈(워커 몫 · 없으면 그 기능만 꺼짐 · 서버는 그대로 돈다): sms/classify.js(가르기) · sms/rules.js(규칙 답) · sms/lookup.js(번호→주문) · sms/photo-judge.js + photo-reply.js(사진)
//   설정 = agent_office_config 'sms_gateway' { enabled, mode:'record'|'draft'|'auto', cooldown_min:30, daily_cap:1, hourly_send_cap:30, hold_sec:75,
//                                             staff_ids:[], ping_alert_hours:3, image_days:30, lookup_days:14, max_chars:70, ttl_sec:600 }  · 행이 없으면 enabled false = webhook 은 받되 기록만.
//   🔴 워커2 소스 확인(10/10): 직원이 삼성 메시지에서 손으로 보낸 문자는 앱이 서버로 올리지 않는다(앱 자신이 보낸 것의 결과만) → 「직원 답변됨」은 화면(에이전트 오피스) 발송으로만 생긴다.
//      그래서 ①봇은 한 대화에 하루 daily_cap(#625 = 3)번까지 답하고 쿨다운(10분) 안 둘째 글·같은 질문 되풀이는 직원 몫 ②직원 몫·직원 답변 상태의 대화는 사람이 풀거나 staff_open_hours(6)/staff_lock_hours(24) 가 지날 때까지 봇 침묵(잠금) ③webhook 은 즉시 200 을 주고 뒤에서 처리(30초 넘으면 2일간 재시도 → 이중 답변).
//      ④한글 70자 넘는 글은 앱이 분할 SMS 로 보냄(국내 통신사 동작 미확인 · 시험 b-2) → 확정 전까지 봇 답은 max_chars(70) 단위 문장 경계로 나눠 여러 통.
//   env = SMSGATE_SIGNING_KEY(webhook 서명 키 · 폰 Settings → Webhooks · 없으면 webhook 503 잠김) · SMSGATE_USER · SMSGATE_PASS(cloud 모드 아이디·비번) · SMSGATE_API_BASE(기본 https://api.sms-gate.app/3rdparty/v1)
//         · SMS_PUBLIC_URL(webhook 등록용 우리 주소 · 기본 https://jeju-acom-company.onrender.com)
'use strict';
const crypto = require('crypto');

// #625(대표 「고」 10/10 저녁): 봇은 앞 대화를 읽고 답한다 · 하루 3번 · 쿨다운 10분(그 안 둘째 글만 직원) · 같은 질문 되풀이 = 직원 · 직원 몫(staff_needed)도 staff_open_hours 지나면 저절로 끝남(종전 = 하루 1번 · 30분 · 직원 몫은 사람이 풀 때까지)
const TYPING_TTL_MS = 30000;   // #683 「입력 중」 표시 = 마지막 신호 뒤 30초(설정 sms_gateway.typing_ttl_sec 5~120)
const DEFAULT_CFG = { enabled: false, mode: 'record', cooldown_min: 30, daily_cap: 3, hourly_send_cap: 30, hold_sec: 75, staff_ids: [], ping_alert_hours: 3, image_days: 30, lookup_days: 14, max_chars: 70, ttl_sec: 600, staff_lock_hours: 24, staff_open_hours: 6, draft_open_hours: 1, context_msgs: 6, draft_daily_cap: 20, history_days: 60, staff_notify: true, auto_draft_ai: true, auto_draft_rule: true };   // staff_notify = 문자 대화의 직원 알림(알림 종 + 폰 푸시 · type 'sms')을 보낼지(#837 대표 10/24 「회사프로그램에 문자 알림 안 뜨게 · 승인 알림이 묻힘 · 미처리는 에이전트 오피스에서 봄」 → 실DB false · 에이전트 오피스 카드·미처리 집계·텔레그램은 무관)   // draft_daily_cap = 자동 발송이 막힌 갈래에서 AI 초안을 만드는 번호당 하루 횟수(#652 · 0 = 상한 없음) · history_days = 직원 화면 구매이력 기간(#654)   // staff_open_hours = 직원 몫(아무도 안 답함)이 손님 마지막 글 뒤 그 시간 지나면 저절로 끝남(0 = 안 품) · context_msgs = AI 에 같이 주는 앞 대화 통 수(0 = 안 줌)   // staff_lock_hours = 직원이 답한 대화가 그 시간 지나면 저절로 「끝남」(대표 확정 10/10 · 0 이면 안 품)
// #1453(12/16) 아래 「열면 0」은 낡음 = 안 읽음은 답·[처리함]·[읽음 표시]로만 없어짐(열면 staff_seen_at 만 · 답할 일 없는 글뿐이면 종전대로 읽음)
// #635(대표 「고」 10/11 · 폰 문자함 구도): 목록 = 안 읽은 글이 있는 대화(staff_read_at 뒤 들어온 글 수) · 열면 0 · 초안은 손님 글이 올 때마다 새로(쿨다운·하루 상한·잠금·되풀이는 자동 발송만 막는다) · 쿨다운 기본 30분
const WEBHOOK_EVENTS = ['sms:received', 'sms:sent', 'sms:delivered', 'sms:failed', 'sms:cancelled', 'mms:received', 'mms:downloaded', 'system:ping', 'app:started'];
const MODES = ['record', 'draft', 'auto'];
const STATUSES = ['new', 'bot_replied', 'cooldown', 'staff_needed', 'draft', 'staff_replied', 'closed', 'ignored'];
const SMS_MAX_BYTES = 900;   // LMS 한도 안(2,000바이트) 여유 — 긴 글은 문장 단위로 자른다

const digitsOnly = s => String(s || '').replace(/[^0-9]/g, '');
function normalizePhone(s) {
    let d = digitsOnly(s);
    if (d.startsWith('82') && d.length >= 11) d = '0' + d.slice(2);   // +82 10 … → 010 …
    return d;
}
const phoneTail = d => String(d || '').slice(-4);
const phoneMasked = d => { d = String(d || ''); return d.length >= 7 ? d.slice(0, 3) + '****' + d.slice(-4) : (d ? '***' + d.slice(-2) : ''); };
const kstDate = ms => new Date((ms || Date.now()) + 9 * 3600e3).toISOString().slice(0, 10);
const byteLen = s => Buffer.byteLength(String(s || ''), 'utf8');
// 문자 안전 글자: 이모지·그림 기호 제거 · 공백 정리 · 900바이트 안으로 문장 단위 자르기(워커3 sms-safe 가 오면 그쪽으로 합침)
function smsSafeText(s) {
    let t = String(s || '').replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{200D}\u{2B50}\u{2B06}\u{2194}-\u{21AA}\u{25A0}-\u{25FF}\u{2190}-\u{21FF}]/gu, '')
        .replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
    if (byteLen(t) <= SMS_MAX_BYTES) return t;
    const parts = t.split(/(?<=[.!?。]|요\.|다\.)\s+/);
    let out = '';
    for (const p of parts) { if (byteLen(out + (out ? ' ' : '') + p) > SMS_MAX_BYTES) break; out += (out ? ' ' : '') + p; }
    return out || Buffer.from(t, 'utf8').slice(0, SMS_MAX_BYTES - 3).toString('utf8').replace(/�/g, '') + '…';
}
// 봇·직원 답을 max_chars 글자(유니코드 글자 수 · 앱의 분할 기준) 단위로 문장 경계에서 나눔 — 한 통에 들어가면 그대로 1통
function splitForSms(text, maxChars) {
    const t = String(text || '').trim(); if (!t) return [];
    const len = x => Array.from(x).length;
    if (len(t) <= maxChars) return [t];
    const sentences = t.split(/(?<=[.!?。])\s+|\n+/).map(x => x.trim()).filter(Boolean);
    const out = []; let cur = '';
    for (let sen of sentences) {
        if ((sen.includes('http://') || sen.includes('https://')) && len(sen) > maxChars) { if (cur) { out.push(cur); cur = ''; } out.push(sen); continue; }   // #643: 주소가 든 줄은 한도보다 길어도 자르지 않는다(끊긴 주소는 안 눌린다) — 그 줄만 한 통
        while (len(sen) > maxChars) {   // 문장 하나가 한도보다 길면 어절 경계로
            const words = sen.split(' '); let piece = '';
            while (words.length && len(piece + (piece ? ' ' : '') + words[0]) <= maxChars) piece += (piece ? ' ' : '') + words.shift();
            if (!piece) { piece = Array.from(sen).slice(0, maxChars).join(''); sen = Array.from(sen).slice(maxChars).join(''); } else sen = words.join(' ');
            if (cur) { out.push(cur); cur = ''; }
            out.push(piece);
        }
        if (!sen) continue;
        if (len(cur + (cur ? ' ' : '') + sen) <= maxChars) cur += (cur ? ' ' : '') + sen; else { if (cur) out.push(cur); cur = sen; }
    }
    if (cur) out.push(cur);
    return out;
}
function optional(path) { try { return require(path); } catch (e) { if (e && e.code === 'MODULE_NOT_FOUND' && String(e.message).includes(path.replace('./', ''))) return null; throw e; } }

module.exports = function mountSms(app, deps) {
    const { pool, authMiddleware, naverCfgGet, naverCfgSet, writeAudit, createNotification, notifyTelegram, loadShippingHolidayInfo, qnaGenerate, cjTrack, deliveryUpsertStatus, log = console } = deps;
    const followup = optional('./followup.js'), selfcheck = optional('./selfcheck.js'), photoTest = optional('./photo-test.js'), preorders = optional('./preorders.js');
    let selfcheckApi = null;   // 셀프 조회 페이지(워커1) 장착 결과 { initDB, … }
    const classifyMod = optional('./classify.js'), rulesMod = optional('./rules.js'), lookupMod = optional('./lookup.js'), photoJudge = optional('./photo-judge.js'), photoReply = optional('./photo-reply.js'), aiNote = optional('./ai-note.js'), safeMod = optional('./sms-safe.js');
    // #1116(대표 11/11 「직원이 보낸 한 통은 한 통으로」) 직원 글 상한 = 2,000바이트(sms-safe smsBytes 셈 = 한글 2·그 밖 1 = EUC-KR 꼴) — 국내 장문(LMS) 한도 · 답 칸 maxlength 1000자(한글 1000자 = 2,000바이트)와 맞음
    //   이 안이면 자르지도 나누지도 않고 한 통(폰이 장문 MMS 로 보냄 · #610 시험 b-3) · 넘으면 서버가 400 으로 거절(화면이 먼저 알림) · 조용히 자르기 0
    const STAFF_MAX_BYTES = 2000;
    // 워커3 sms-safe(꼬리 줄·「톡톡」·「네이버 페이」 제거 포함) 우선 · #1116 봇 길 = 결과 종전 그대로(900바이트 자르기) · 실제로 잘랐으면 서버 로그 1줄(조용히 넘기지 않음)
    const smsSafeRaw = t => (safeMod && typeof safeMod.smsSafe === 'function') ? safeMod.smsSafe(t) : smsSafeText(t);
    const smsSafe = t => { const r = smsSafeRaw(t); try { if (safeMod && typeof safeMod.smsSafe === 'function') { const full = safeMod.smsSafe(t, { maxBytes: 0 }); if (full !== r) log.error(`[문자] 봇·초안 글이 길어서 뒤가 잘렸어요(${safeMod.smsBytes(full)}→${safeMod.smsBytes(r)}바이트 · #1116)`); } } catch (_) { } return r; };
    const staffFull = t => (safeMod && typeof safeMod.smsSafe === 'function') ? safeMod.smsSafe(t, { maxBytes: 0 }) : smsSafeText(t);
    const staffTooLong = t => { const b = (safeMod && typeof safeMod.smsBytes === 'function') ? safeMod.smsBytes(staffFull(t)) : 0; return b > STAFF_MAX_BYTES ? b : 0; };   // #1116 넘은 바이트 수(0 = 보낼 수 있음)
    const tooLongMsg = b => ({ ok: false, code: 'too_long', bytes: b, max_bytes: STAFF_MAX_BYTES, error: `글이 너무 길어요(한 통 최대 한글 약 1,000자) — 약 ${Math.ceil((b - STAFF_MAX_BYTES) / 2)}자 줄여 주세요` });

    // ── 설정 ──
    function cfgOf(raw) {
        const v = (raw && typeof raw === 'object') ? raw : {};
        const num = (x, d, min, max) => { const n = Math.floor(Number(x)); return Number.isFinite(n) && n >= min && n <= max ? n : d; };
        return {
            enabled: v.enabled === true,
            mode: MODES.includes(v.mode) ? v.mode : DEFAULT_CFG.mode,
            cooldown_min: num(v.cooldown_min, DEFAULT_CFG.cooldown_min, 1, 1440),
            daily_cap: num(v.daily_cap, DEFAULT_CFG.daily_cap, 1, 50),
            hourly_send_cap: num(v.hourly_send_cap, DEFAULT_CFG.hourly_send_cap, 1, 500),
            hold_sec: num(v.hold_sec, DEFAULT_CFG.hold_sec, 0, 600),
            staff_ids: Array.isArray(v.staff_ids) ? v.staff_ids.map(Number).filter(n => Number.isInteger(n) && n > 0) : [],
            ping_alert_hours: num(v.ping_alert_hours, DEFAULT_CFG.ping_alert_hours, 1, 48),
            image_days: num(v.image_days, DEFAULT_CFG.image_days, 3, 365),
            lookup_days: num(v.lookup_days, DEFAULT_CFG.lookup_days, 3, 60),
            draft_daily_cap: num(v.draft_daily_cap, DEFAULT_CFG.draft_daily_cap, 0, 1000),   // #652
            history_days: num(v.history_days, DEFAULT_CFG.history_days, 1, 60),               // #654(송장 표가 60일 뒤 지워져 60이 상한)
            max_chars: num(v.max_chars, DEFAULT_CFG.max_chars, 40, 2000),
            ttl_sec: num(v.ttl_sec, DEFAULT_CFG.ttl_sec, 5, 86400),
            staff_lock_hours: num(v.staff_lock_hours, DEFAULT_CFG.staff_lock_hours, 0, 720),
            staff_open_hours: num(v.staff_open_hours, DEFAULT_CFG.staff_open_hours, 0, 720),   // #625
            draft_open_hours: num(v.draft_open_hours, DEFAULT_CFG.draft_open_hours, 0, 720),   // #695 초안만 남은 대화 자동 종료(시간 · 0 = 안 닫음)
            context_msgs: num(v.context_msgs, DEFAULT_CFG.context_msgs, 0, 20),
            typing_ttl_sec: num(v.typing_ttl_sec, TYPING_TTL_MS / 1000, 5, 120),   // #683 「입력 중」 표시 유효 시간
            auto_draft_rule: v.auto_draft_rule !== false,   // #1109 초안 모드의 규칙 추천 글(배송조회·주문 찾은 손님 규칙 답·주문 못 찾음 고정 문구·첫 불만 확정 글 · AI 0)도 미리 만들지 · false = 누를 때만 · 주문 줄(order_hint)·주문 찾기는 스위치 무관 · 없음 = true(종전)
            auto_draft_ai: v.auto_draft_ai !== false,   // #1109 초안 모드의 자동 AI 초안·사진 판독(비용 드는 것) · false = 누를 때만([초안 만들기]) · 규칙 답(비용 0)은 늘 자동 · 없음 = true(종전)
            staff_notify: v.staff_notify !== false,   // #837 행에 false 만 꺼짐 · 없음·그 밖 = true(종전)
            app_user_ids: Array.isArray(v.app_user_ids) ? v.app_user_ids.map(Number).filter(n => Number.isInteger(n) && n > 0) : [],   // #1062 「아꼼이 문자」 앱 알림 받을 계정(손님 문자마다 · 5분 잠금 X · staff_notify 무관 · 기본 = 아무도 안 받음)
        };
    }
    let _cfgCache = null, _cfgAt = 0;
    async function cfg(force) {
        if (!force && _cfgCache && Date.now() - _cfgAt < 10000) return _cfgCache;
        _cfgCache = cfgOf(await naverCfgGet('sms_gateway')); _cfgAt = Date.now();
        return _cfgCache;
    }

    // 앱 신호 상태(sms_gateway_state)는 jsonb 병합으로만 쓴다 — webhook·watchTick 이 동시에 써도 서로 지우지 않게(코드리뷰)
    async function stateMerge(obj) {
        if (typeof deps.stateMerge === 'function') return deps.stateMerge(obj);   // 검증은 가짜 설정 저장소로
        try { await pool.query(`INSERT INTO agent_office_config (key, value) VALUES ('sms_gateway_state', $1::jsonb) ON CONFLICT (key) DO UPDATE SET value = agent_office_config.value || EXCLUDED.value, updated_at = NOW()`, [JSON.stringify(obj)]); }
        catch (e) { log.error('[문자] 상태 도장 실패(무시):', e.message); }
    }
    // 같은 번호의 글은 한 줄로 세워 처리(동시 두 통 → 둘 다 답하는 것 방지 · 프로세스 안 · 인스턴스는 Render 1개)
    const _lanes = new Map();
    function withLane(key, fn) {
        const prev = _lanes.get(key) || Promise.resolve();
        const run = prev.catch(() => { }).then(fn);
        _lanes.set(key, run);
        run.finally(() => { if (_lanes.get(key) === run) _lanes.delete(key); }).catch(() => { });   // #652: finally 가 돌려주는 약속도 받아 둔다(fn 이 던지면 「받지 않은 거부」로 프로세스가 죽을 수 있다)
        return run;
    }
    // ── 표 ──
    async function initDB() {
        await pool.query(`CREATE TABLE IF NOT EXISTS sms_threads (
            id serial PRIMARY KEY, phone_digits text UNIQUE NOT NULL, status text NOT NULL DEFAULT 'new',
            last_in_at timestamptz, last_out_at timestamptz, last_in_text text, last_out_text text, has_image boolean DEFAULT false,
            cooldown_until timestamptz, bot_count_day date, bot_count integer DEFAULT 0, ask_count integer DEFAULT 0,
            staff_user_id integer, staff_name text, handled_at timestamptz, draft_text text, draft_kind text, order_hint text, order_json jsonb, last_out_state text,
            created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now())`);
        await pool.query(`CREATE INDEX IF NOT EXISTS idx_sms_threads_status ON sms_threads(status, updated_at DESC)`);
        await pool.query(`ALTER TABLE sms_threads ADD COLUMN IF NOT EXISTS last_out_state text, ADD COLUMN IF NOT EXISTS ask_kind text, ADD COLUMN IF NOT EXISTS ask_at timestamptz, ADD COLUMN IF NOT EXISTS last_notify_at timestamptz`);
        // #635: staff_read_at = 직원이 마지막으로 연 시각(그 뒤 들어온 글 수 = 안 읽음) · staff_why = 사람 몫 사유(초안이 생기면 null)
        //   칸을 처음 만들 때만: 이미 끝났거나 봇이 답한 옛 대화는 「읽음」으로(안 그러면 옛 대화 전부가 안 읽음으로 뜬다) · 직원 몫·초안 대기는 안 읽음 그대로 + 초안 없는 직원 몫엔 사유 'staff'
        // #652: 받은 글을 먼저 적고 판정은 그 뒤 — 판정이 끝난 글에 decided_at. 처음 칸이 생길 때 있던 글은 전부 「끝난 글」로(옛 글을 다시 판정하지 않게)
        const had652 = (await pool.query(`SELECT 1 FROM information_schema.columns WHERE table_name = 'sms_messages' AND column_name = 'decided_at'`)).rowCount > 0;
        await pool.query(`ALTER TABLE sms_messages ADD COLUMN IF NOT EXISTS decided_at timestamptz`);
        if (!had652) await pool.query(`UPDATE sms_messages SET decided_at = COALESCE(created_at, now()) WHERE decided_at IS NULL`);
        await pool.query(`ALTER TABLE sms_messages ADD COLUMN IF NOT EXISTS deciding_at timestamptz`);   // 판정을 집은 시각(같은 글을 after 와 다시 판정 틱이 둘 다 판정하지 않게 · 5분 넘게 안 끝나면 죽은 것으로 보고 다시 집힘)
        await pool.query(`CREATE INDEX IF NOT EXISTS idx_sms_messages_undecided ON sms_messages(id) WHERE direction = 'in' AND decided_at IS NULL`);
        await pool.query(`ALTER TABLE sms_threads ADD COLUMN IF NOT EXISTS gated_ai_n integer NOT NULL DEFAULT 0, ADD COLUMN IF NOT EXISTS gated_ai_day text`);   // #652 초안 하루 상한 셈(KST 날짜 글자)
        const had635 = (await pool.query(`SELECT 1 FROM information_schema.columns WHERE table_name = 'sms_threads' AND column_name = 'staff_read_at'`)).rowCount > 0;
        await pool.query(`ALTER TABLE sms_threads ADD COLUMN IF NOT EXISTS staff_read_at timestamptz, ADD COLUMN IF NOT EXISTS staff_why text`);
        await pool.query(`ALTER TABLE sms_threads ADD COLUMN IF NOT EXISTS done_json jsonb`);   // #675 [처리함](전화 등으로 처리) — 되돌리기용으로 그때의 사유·상태·초안을 적어 둔다
        await pool.query(`ALTER TABLE sms_threads ADD COLUMN IF NOT EXISTS staff_seen_at timestamptz`);   // #1453 대화를 연(본) 시각 = 문자 앱 알림 닫기용 · 안 읽음(staff_read_at)과 따로 — 열기만 해서는 안 읽음이 안 없어짐
        if (!had635) {
            await pool.query(`UPDATE sms_threads SET staff_read_at = now() WHERE status NOT IN ('staff_needed','draft')`);
            await pool.query(`UPDATE sms_threads SET staff_why = 'staff' WHERE status = 'staff_needed' AND draft_text IS NULL`);
        }
        if (preorders && typeof preorders.initDB === 'function') await preorders.initDB(pool);
        if (selfcheckApi && typeof selfcheckApi.initDB === 'function') await selfcheckApi.initDB();   // sms_selfcheck_hits(시도 제한 · 해시만)
        await pool.query(`CREATE TABLE IF NOT EXISTS sms_messages (
            id serial PRIMARY KEY, thread_id integer NOT NULL REFERENCES sms_threads(id), direction text NOT NULL, kind text NOT NULL DEFAULT 'sms',
            body text, sender text NOT NULL, state text NOT NULL DEFAULT 'received', gateway_id text, sim_number integer,
            bucket text, rule_kind text, ai_json jsonb, send_after timestamptz, sent_at timestamptz, delivered_at timestamptz, fail_reason text,
            event_at timestamptz DEFAULT now(), created_at timestamptz DEFAULT now())`);
        await pool.query(`CREATE INDEX IF NOT EXISTS idx_sms_messages_thread ON sms_messages(thread_id, id)`);
        await pool.query(`CREATE INDEX IF NOT EXISTS idx_sms_messages_gw ON sms_messages(gateway_id) WHERE gateway_id IS NOT NULL`);
        await pool.query(`CREATE INDEX IF NOT EXISTS idx_sms_messages_queue ON sms_messages(state, send_after) WHERE state = 'queued'`);
        await pool.query(`ALTER TABLE sms_messages ADD COLUMN IF NOT EXISTS envelope_id text, ADD COLUMN IF NOT EXISTS priority integer DEFAULT 0`);
        await pool.query(`CREATE UNIQUE INDEX IF NOT EXISTS idx_sms_messages_envelope ON sms_messages(envelope_id) WHERE envelope_id IS NOT NULL`);
        await pool.query(`CREATE TABLE IF NOT EXISTS sms_images (
            id serial PRIMARY KEY, message_id integer NOT NULL REFERENCES sms_messages(id), content_type text, name text, size_bytes integer,
            data bytea, purged_at timestamptz, created_at timestamptz DEFAULT now())`);
        await pool.query(`CREATE INDEX IF NOT EXISTS idx_sms_images_msg ON sms_images(message_id)`);
        // 번호 → 주문(#610-C · 워커4 설계): 구매자 번호 + 숫자만 칸 + 인덱스 — 종전 칸은 그대로(ship-upload.js 가 채움)
        // 🔴 digits 두 칸은 생성 칸(GENERATED STORED) — INSERT·UPDATE 에 값을 주면 오류 · 올리는 길은 buyer_phone 만 채운다(워커4)
        await pool.query(`ALTER TABLE delivery_shipments ADD COLUMN IF NOT EXISTS buyer_phone text`);
        await pool.query(`ALTER TABLE delivery_shipments ADD COLUMN IF NOT EXISTS phone_digits text GENERATED ALWAYS AS (regexp_replace(COALESCE(phone, ''), '[^0-9]', '', 'g')) STORED`);
        await pool.query(`ALTER TABLE delivery_shipments ADD COLUMN IF NOT EXISTS buyer_digits text GENERATED ALWAYS AS (regexp_replace(COALESCE(buyer_phone, ''), '[^0-9]', '', 'g')) STORED`);
        await pool.query(`CREATE INDEX IF NOT EXISTS idx_ds_phone_digits ON delivery_shipments(phone_digits) WHERE phone_digits <> ''`);
        await pool.query(`CREATE INDEX IF NOT EXISTS idx_ds_buyer_digits ON delivery_shipments(buyer_digits) WHERE buyer_digits <> ''`);
    }

    // ── 서명 검증(SMSGate webhook: X-Signature = HMAC-SHA256(secret, rawBody + X-Timestamp) · 워커2 스펙으로 최종 확정) ──
    function verifySignature(req) {
        const secret = process.env.SMSGATE_SIGNING_KEY || process.env.SMSGATE_WEBHOOK_SECRET;
        if (!secret) return { ok: false, why: 'no_secret' };
        const sig = String(req.get('X-Signature') || '').trim().toLowerCase();
        const ts = String(req.get('X-Timestamp') || '').trim();
        if (!sig || !ts) return { ok: false, why: 'no_sig' };
        const raw = req.rawBody != null ? req.rawBody : JSON.stringify(req.body || {});
        const h = crypto.createHmac('sha256', secret).update(raw + ts).digest('hex');
        const a = Buffer.from(h), b = Buffer.from(sig);
        if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return { ok: false, why: 'bad_sig' };
        const skew = Math.abs(Date.now() / 1000 - Number(ts));
        if (!(skew < 3 * 24 * 3600)) return { ok: false, why: 'stale' };   // 재시도(2일 · 처음 시각 그대로일 수 있음)까지 받는다
        return { ok: true };
    }

    // #648 시험 번호 = 검증 스크립트가 쓰는 0999… — 검증 인스턴스(deps.testMode)가 아니면 집지도·세지도·보여 주지도·알리지도 않는다
    const isTestDigits = d => String(d || '').startsWith('0999');
    // #652 A(워커4 교차 점검): **틱·정리처럼 표를 고치는 문장**은 따로 거른다 — 라이브 = 시험 번호 빼고 / 검증 인스턴스(testMode) = 시험 번호 줄**만**.
    //   종전에는 testMode 면 거름이 없어, 검증이 부르는 sendTick·sweepStuck·다시 판정이 실제 손님 줄을 집을 수 있었다(가짜 게이트웨이로 「보냄」 처리 · 가짜 AI 로 판정)
    const TICK_T = deps.testMode ? "AND t.phone_digits LIKE '0999%'" : "AND t.phone_digits NOT LIKE '0999%'";     // 별칭 t(sms_threads)
    const TICK_P = deps.testMode ? "AND phone_digits LIKE '0999%'" : "AND phone_digits NOT LIKE '0999%'";         // sms_threads 별칭 없이
    const TICK_M = deps.testMode ? "AND thread_id IN (SELECT id FROM sms_threads WHERE phone_digits LIKE '0999%')" : "AND thread_id NOT IN (SELECT id FROM sms_threads WHERE phone_digits LIKE '0999%')";   // sms_messages
    const TEST_HIDE = deps.testMode ? '' : "AND phone_digits NOT LIKE '0999%'";                                   // sms_threads 를 별칭 없이 읽는 문장용
    const TEST_HIDE_T2 = deps.testMode ? '' : "AND t.phone_digits NOT LIKE '0999%'";                               // 별칭 t
    const TEST_HIDE_MSG = deps.testMode ? '' : "AND thread_id NOT IN (SELECT id FROM sms_threads WHERE phone_digits LIKE '0999%')";   // sms_messages 문장용
    // ── 대화·메시지 ──
    async function threadFor(digits) {
        const r = await pool.query(`INSERT INTO sms_threads (phone_digits) VALUES ($1) ON CONFLICT (phone_digits) DO UPDATE SET updated_at = now() RETURNING *`, [digits]);
        return r.rows[0];
    }
    const SQL_NOW = Symbol('sql-now');
    async function setThread(id, fields) {
        const keys = Object.keys(fields); if (!keys.length) return;
        const args = [id];   // 값이 SQL_NOW 면 자리표 없이 now()(DB 시계 · #635 staff_read_at)
        const sets = keys.map(k => { const v = fields[k]; if (v === SQL_NOW) return `${k} = now()`; args.push(v && typeof v === 'object' && !(v instanceof Date) ? JSON.stringify(v) : v); return `${k} = $${args.length}`; }).join(', ');
        await pool.query(`UPDATE sms_threads SET ${sets}, updated_at = now() WHERE id = $1`, args);
    }
    async function addMessage(m) {   // envelope_id 가 있으면 같은 봉투는 한 번만(ON CONFLICT DO NOTHING → null 반환 = 중복)
        const r = await pool.query(`INSERT INTO sms_messages (thread_id, direction, kind, body, sender, state, gateway_id, sim_number, bucket, rule_kind, ai_json, send_after, event_at, envelope_id, priority)
            VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12,COALESCE($13, now()),$14,$15) ON CONFLICT (envelope_id) WHERE envelope_id IS NOT NULL DO NOTHING RETURNING *`,
            [m.thread_id, m.direction, m.kind || 'sms', m.body == null ? null : String(m.body), m.sender, m.state || 'received', m.gateway_id || null, m.sim_number || null,
                m.bucket || null, m.rule_kind || null, m.ai_json ? JSON.stringify(m.ai_json) : null, m.send_after || null, m.event_at || null, m.envelope_id || null, Number.isInteger(m.priority) ? m.priority : 0]);
        return r.rows[0] || null;
    }
    async function staffUserIds(c) {   // #748 받는 사람 = 관리자 전원 ∪ 설정 staff_ids(직원 계정 더하기 · 관리자가 빠지지 않게) · 같은 사람 한 번
        const r = await pool.query(`SELECT id FROM users WHERE role = 'admin' AND deleted_at IS NULL ORDER BY id`);
        return [...new Set(r.rows.map(x => x.id).concat(c.staff_ids))];
    }
    // #1062(대표 11/9) 「아꼼이 문자」 앱 알림 = 진짜 문자 꼴 · 손님 문자가 적힐 때마다(recordInbound · mms:downloaded 사진 붙은 뒤) · 5분 잠금 X · staff_notify 무관
    //   받는 사람 = 설정 sms_gateway.app_user_ids 의 계정 · 그 계정의 문자 앱 구독(label 'sms-app')에만(push.sendApp) · 알림 종 표(notifications)에는 안 적음
    //   제목 = 「이영화 · 010-1234-2485」(#1062-h 가림 없음) — 이름은 문자 보낸 번호가 그 주문의 받는 분일 때만(order_json.role 'recipient' · 구매자 이름은 DB 에 없음 → 번호만)
    //   #1062-h(대표 「A 고」) 글마다 알림 1장(tag sms-<대화id>-<글id> · 문자 앱처럼) · 본문 = 그 글 전문(+ 「📷 사진 n장」) + 다음 줄 「주문: <order_hint>」 · 봇 초안은 안 실음(열면 보임) · 상한 300자는 push.sendApp
    //   거름 = 꺼진 연동(enabled false) · 받을 계정 없음 · 시험 번호(0999 · 검증 testMode 는 통과) · 로컬 서버(RENDER 아님 · testMode 제외)
    //     #1062-f(대표 11/9) 인증번호·광고·무시 대화 글도 알림 = 기존 메시지 앱과 같게(종전 「무시 대화 otp·ad·carrier 거름」 삭제)
    // #1062-h(대표 11/9 「누르면 다 보이는데 가릴 이유 없음 · 문자 앱과 같게」) 제목 = 이름·번호 전부(가림 없음) · 🔴 잠금 화면에도 이름·번호가 보임 = 대표 허용(11/9)
    //   「서지옥 · 010-1234-4031」 · 이름 없으면 번호만 · 이 대화 안 읽은 손님 글 2개↑면 끝에 「 (3)」(그 손님 안 읽은 글 수)
    const fullName = n => String(n || '').replace(/\s+/g, '').slice(0, 20);
    const dashFull = d => { d = String(d || '').replace(/\D/g, ''); if (/^02\d{7,8}$/.test(d)) return '02-' + d.slice(2, -4) + '-' + d.slice(-4); if (/^0\d{9,10}$/.test(d)) return d.slice(0, 3) + '-' + d.slice(3, -4) + '-' + d.slice(-4); return d || '번호 없음'; };
    function appTitle(thread, preName, nUnread) {
        let oj = thread && thread.order_json; if (typeof oj === 'string') { try { oj = JSON.parse(oj); } catch (e) { oj = null; } }
        const o = (oj && oj.order) || {}, nm = oj && oj.role === 'recipient' ? fullName(o.recipient_name || o.recipient_initial || '') : fullName(preName || '');
        const ph = dashFull(thread && thread.phone_digits), k = Number(nUnread) || 0;
        return (nm ? nm + ' · ' + ph : ph) + (k >= 2 ? ` (${k})` : '');
    }
    // #1062-h 본문 = 그 글 전문(+ 「📷 사진 n장」) + 다음 줄 「주문: …」 · 300자(push.sendApp 상한) 안: 글 먼저 — 주문 줄까지 넘치면 주문 줄을 뺌
    const APP_BODY_MAX = 300;
    const photoOf = n => (Number(n) || 0) > 0 ? `📷 사진 ${Number(n)}장` : '';
    function appBody(thread, text, nImg, preHint) {
        const t = String(text || '').trim(), photo = photoOf(nImg);
        const first = t && photo ? t + ' ' + photo : (t || photo || '(내용 없음)');
        const h = String((thread && thread.order_hint) || preHint || '').trim(), full = h ? first + '\n주문: ' + h : first;
        return full.length <= APP_BODY_MAX ? full : first.slice(0, APP_BODY_MAX);
    }
    // 이 대화의 안 읽은 손님 글 수(staff_read_at 뒤 · 제목 「(n)」) · 300ms 넘거나 실패 = null(「(n)」 없이)
    async function appThreadUnread(threadId, ms) {
        const q = pool.query(`SELECT ${NOTI_UNREAD_SQL} AS un FROM sms_threads t WHERE t.id = $1`, [threadId]).then(r => (r.rows[0] ? Number(r.rows[0].un) || 0 : null), () => null);
        let tm; const v = await Promise.race([q, new Promise(ok => { tm = setTimeout(() => ok(null), ms || 300); })]); clearTimeout(tm); return v;
    }
    // #1062-B 새 번호 첫 문자(대화 줄에 order_hint 가 아직 없음) = 발송 전 주문 표(order_memo_preorders · 발주 메모함 표 · 수집기가 이미 받아 둔 줄 · 추가 API 0)를 1번 SELECT
    //   번호가 받는 분(recv_digits) = 받는 분 이름 · 구매자(buyer_digits) = 구매자 이름(둘 다 문자 보낸 그 사람) · 줄 꼴 = order_hint 와 같게 「발송 전 · 결제 M/D · 옵션 · n박스」
    //   300ms 넘거나 표가 없거나 실패 = 없이 보냄(빠르기 우선)
    const shortOpt = t => String(t || '').replace(/아꼼이네\s*상품선택\s*:\s*/g, '').replace(/상품\s*및\s*과수\s*:\s*/g, '').replace(/^\s*\d+\.\s*/, '').replace(/\s+/g, ' ').trim().slice(0, 40);
    async function appPreHint(digits) {
        if (!/^0\d{8,11}$/.test(String(digits || ''))) return null;
        const q = pool.query(`SELECT recv_digits, recv_name, buyer_name, option_text, qty, to_char(paid_at AT TIME ZONE 'Asia/Seoul', 'FMMM/FMDD') AS md FROM order_memo_preorders WHERE miss = 0 AND (buyer_digits = $1 OR recv_digits = $1) ORDER BY paid_at DESC NULLS LAST LIMIT 1`, [digits]).then(r => r.rows[0] || null, () => null);
        let tm; const r = await Promise.race([q, new Promise(ok => { tm = setTimeout(() => ok(null), 300); })]); clearTimeout(tm);
        if (!r) return null;
        const hint = ['발송 전', r.md ? '결제 ' + r.md : '', shortOpt(r.option_text), Number(r.qty) > 1 ? r.qty + '박스' : ''].filter(Boolean).join(' · ');
        return { hint, name: r.recv_digits === digits ? r.recv_name : r.buyer_name };
    }
    // #1062-d·f·h 문자 앱 「안 읽음」 = 기존 메시지 앱과 같게 = **안 읽은 글 수**(#1062-h) — staff_read_at 뒤 손님 글 전부(무시 대화·인증·광고 포함 · 시험 번호 0999 만 뺌)
    //   { n(글 수 합), unread:[{ id(글), tid(대화), t(알림 제목 꼴 · 그 대화 안 읽은 수 (n)), b(그 글 앞 60자) }] 최근 글 순 최대 30, full(목록이 n 전부) } · ms 주면 그 시간 넘으면 null(알림은 숫자·목록 없이)
    //   폰(안드로이드)은 아이콘 숫자 = 떠 있는 알림 수 → /sms/sw.js·화면이 이 목록으로 알림을 맞춤(없는 글 알림 조용히 되살림 · 읽은 것 닫음) · tag = sms-<tid>-<id>
    const APP_UNREAD_N = 30;
    async function unreadInfo(ms) {
        const q = pool.query(`SELECT m.id, m.thread_id, m.body, m.kind, t.phone_digits, t.order_json,
                (SELECT count(*)::int FROM sms_images i WHERE i.message_id = m.id) AS nimg,
                count(*) OVER (PARTITION BY m.thread_id) AS tun, count(*) OVER () AS total
            FROM sms_messages m JOIN sms_threads t ON t.id = m.thread_id
            WHERE m.direction = 'in' AND m.created_at > ${NOTI_SINCE} ${TEST_HIDE_T2}
            ORDER BY m.id DESC LIMIT ${APP_UNREAD_N}`).then(r => {
            const rows = r.rows || [], n = rows.length ? Number(rows[0].total) || rows.length : 0;
            const unread = rows.map(x => {
                const t = String(x.body || '').replace(/\s+/g, ' ').trim(), ph = photoOf(x.nimg) || (x.kind === 'mms' && !t ? '📷 사진' : '');
                return { id: Number(x.id), tid: Number(x.thread_id), t: appTitle(x, null, x.tun), b: (t && ph ? t + ' ' + ph : (t || ph)).slice(0, 60) };
            });
            return { n, unread, full: unread.length >= n };
        }, () => null);
        if (!ms) return q;
        let tm; const v = await Promise.race([q, new Promise(ok => { tm = setTimeout(() => ok(null), ms); })]); clearTimeout(tm); return v;
    }
    const unreadCount = async ms => { const v = await unreadInfo(ms); return v ? v.n : null; };
    async function appNotify(thread, text, nImg, bucket, msgId) {
        try {
            if (!thread || !thread.id || !deps.push || typeof deps.push.sendApp !== 'function') return 0;
            if (!process.env.RENDER && !deps.testMode) return 0;   // 로컬 검증 서버가 실DB 로 폰에 쏘지 않게(push.js 배달부와 같은 원칙)
            const c = await cfg(); if (!c.enabled || !c.app_user_ids.length) return 0;
            if (!deps.testMode && isTestDigits(thread.phone_digits)) return 0;
            const pre = String(thread.order_hint || '').trim() ? null : await appPreHint(thread.phone_digits);   // #1062-B
            const [ur, tun] = await Promise.all([unreadInfo(300), appThreadUnread(thread.id, 300)]);   // #1062-d·f·h 아이콘 숫자(안 읽은 글 수) + 알림 맞추기 목록 + 이 대화 안 읽은 수(이 글 포함 · 300ms 넘으면 없이)
            const mid = Number(msgId) || 0, title = appTitle(thread, pre && pre.name, tun), message = appBody(thread, text, nImg, pre && pre.hint), link = `agent-office?sms=${thread.id}`, tag = mid ? `sms-${thread.id}-${mid}` : 'sms-' + thread.id;   // #1062-h 글마다 한 장
            let sent = 0; for (const uid of c.app_user_ids) { const r = await deps.push.sendApp(uid, Object.assign({ title, message, link, tag }, ur ? { badge: ur.n, unread: ur.unread, unread_full: ur.full } : {})); sent += (r && r.sent) || 0; }
            return sent;
        } catch (e) { log.error('[문자] 문자 앱 알림 실패(무시):', e.message); return 0; }
    }
    const appNotifySoon = (thread, text, nImg, bucket, msgId) => { appNotify(thread, text, nImg, bucket, msgId).catch(() => { }); };   // 기다리지 않음(줄 적기·200 응답을 늦추지 않게)
    // 직원 알림(화면 알림 + 폰 푸시 · type 'sms' · 손님 번호·이름 없이 끝 4자리만)
    async function notifyStaff(c, thread, title, message, opts = {}) {
        if (c && c.staff_notify === false) return 0;   // #837: 설정 sms_gateway.staff_notify false = 직원 알림(알림 종·폰 푸시) 전부 끔 — 모든 문자 알림이 이 함수 하나를 지나므로 여기서 끊음 · 5분 잠금 UPDATE 도 안 함 · 대화 상태·staff_why·미처리 집계·에이전트 오피스 카드·텔레그램은 무접촉
        if (!deps.testMode) {   // #648: 시험 번호(0999…) 대화는 라이브 서버가 알리지 않는다 — 검증이 넣은 줄을 라이브 틱이 집어 진짜 직원에게 헛알림이 가던 것
            let pd = thread && thread.phone_digits;
            if (!pd && thread && thread.id) { try { pd = ((await pool.query(`SELECT phone_digits FROM sms_threads WHERE id = $1`, [thread.id])).rows[0] || {}).phone_digits; } catch (e) { pd = ''; } }
            if (isTestDigits(pd)) return 0;
        }
        if (!opts.force) {   // 같은 대화는 5분에 한 번만(손님이 연속으로 보내도 관리자 전원에게 푸시가 쏟아지지 않게)
            const r = (await pool.query(`UPDATE sms_threads SET last_notify_at = now() WHERE id = $1 AND (last_notify_at IS NULL OR last_notify_at < now() - interval '5 minutes') RETURNING id`, [thread.id])).rowCount;
            if (!r) return 0;
        }
        const ids = await staffUserIds(c);
        for (const uid of ids) await createNotification(uid, 'sms', title, String(message || '').slice(0, NOTE_MAX), `agent-office?sms=${thread.id}`);   // #707-B: 120자 자름 없음(전문 · 상한 NOTE_MAX)
        return ids.length;
    }
    const STAFF_MSG = '에이전트 오피스 「문자」 카드에서 확인해 주세요';   // 본문에 실을 글이 하나도 없을 때만(종전 고정 문구)
    // #707-B(대표 10/15): 알림 본문 = 「손님: 글 전문」 「봇 초안: …」(없으면 「봇 답: …」) 「사유: …」 — 화면 알림·이전 알림 보기에 전문이 남는다(화면 「더보기」는 #707-A).
    //   폰 푸시는 push.js deliver() 가 이 본문 그대로 앞 300자만 보낸다(대표 「잠금 화면에 떠도 된다」 · push.js clip 120 → 300). 상한 2,000자 · 그 위만 「…」.
    const NOTE_MAX = 2000;
    function staffBody({ text, images, draft, sent, why } = {}) {
        const t = String(text || '').trim(), n = Array.isArray(images) ? images.length : (Number(images) || 0);
        const lines = [];
        if (t || n) lines.push('손님: ' + t + (n ? (t ? ' ' : '') + `(사진 ${n}장)` : ''));
        const d = String(draft || '').trim(), s = String(sent || '').trim();
        if (d) lines.push('봇 초안: ' + d); else if (s) lines.push('봇 답: ' + s);
        const w = String(why || '').trim(); if (w) lines.push('사유: ' + w);
        if (!lines.length) return STAFF_MSG;
        const out = lines.join('\n');
        return out.length > NOTE_MAX ? out.slice(0, NOTE_MAX - 1) + '…' : out;
    }
    // 대화 번호만 있는 자리(발송 실패·결과 안 옴·멈춘 글)용 — 표에 남은 마지막 손님 글(300자)·초안·마지막 봇 글로 채움 · 못 읽으면 고정 문구
    async function staffBodyOf(threadId, extra = {}) {
        try {
            const t = (await pool.query(`SELECT last_in_text, draft_text, last_out_text, has_image FROM sms_threads WHERE id = $1`, [threadId])).rows[0] || {};
            return staffBody(Object.assign({ text: t.last_in_text, images: t.has_image && !t.last_in_text ? 1 : 0, draft: t.draft_text, sent: t.last_out_text }, extra));
        } catch (e) { return STAFF_MSG; }
    }
    async function bumpBotCount(thread) {
        const today = kstDate();
        const n = (thread.bot_count_day && kstDate(new Date(thread.bot_count_day).getTime() + 12 * 3600e3) === today) ? (thread.bot_count || 0) : 0;
        await setThread(thread.id, { bot_count_day: today, bot_count: n + 1 });
        return n + 1;
    }
    function botCountToday(thread) {
        const today = kstDate();
        return (thread.bot_count_day && kstDate(new Date(thread.bot_count_day).getTime() + 12 * 3600e3) === today) ? (thread.bot_count || 0) : 0;
    }

    // ── #665(대표 10/12): 문자가 왔는데 주문을 못 찾으면 그 순간 최근 주문을 1회 받아와 다시 찾는다 ──
    //   발송 전 주문 수집은 60분 1회라 주문 직후 문자는 「주문을 찾지 못한 번호」가 된다 → 필요할 때만 조회(주기 단축 대신 · 네이버 호출·429 위험 최소).
    //   조건: 설정 preorders === true · lookup_refresh.enabled !== false · 같은 번호 per_number_min(10)분에 1회 · 전체 1시간 hourly_cap(20)회 · 주기 수집이 5분 안에 돌았거나 도는 중이면 생략 ·
    //   한꺼번에 한 번만(겹친 문자는 같은 조회를 기다림) · timeout_sec(10) 넘거나 실패하면 종전대로 「주문 없음」. 받아온 줄은 얹기만(preorders.collect merge — 옛 줄 셈·삭제 없음)
    const _rfNum = new Map(); let _rfHour = [], _rfBusy = null;
    const RF_LOCK_MS = Number(deps.refreshLockMs) > 0 ? Number(deps.refreshLockMs) : 120000;
    const channelBusy = () => { try { return typeof deps.ordersBusy === 'function' && !!deps.ordersBusy(); } catch (e) { return false; } };
    function refreshCfg(raw) {
        const v = (raw && typeof raw.lookup_refresh === 'object' && raw.lookup_refresh) || {}; const num = (x, d, min, max) => { const n = Math.floor(Number(x)); return Number.isFinite(n) && n >= min && n <= max ? n : d; };
        return { on: !!raw && raw.preorders === true && v.enabled !== false, per_number_min: num(v.per_number_min, 10, 1, 1440), hourly_cap: num(v.hourly_cap, 20, 1, 500), timeout_sec: num(v.timeout_sec, 10, 1, 30), days: num(v.days, 2, 1, 3) };
    }
    async function refreshPreorders(digits) {
        if (!(preorders && typeof preorders.collect === 'function')) return 'off';
        const fns = { fetchNaver: deps.fetchNaver, fetchCoupang: deps.fetchCoupang, fetchCafe24: deps.fetchCafe24 };
        if (!Object.values(fns).some(f => typeof f === 'function')) return 'off';
        const rc = refreshCfg((await naverCfgGet('sms_gateway')) || {}); if (!rc.on) return 'off';
        if (channelBusy()) return 'skip:busy';   // 송장변환·중간발주 등 다른 주문 조회가 도는 중(서버가 deps.ordersBusy 로 알려 줄 때만) → 겹치지 않게 생략(종전 길)
        if (_rfBusy) return _rfBusy;   // 지금 도는 조회가 있으면 그 결과를 같이 기다린다(호출 겹침 없음)
        const now = Date.now(); const lastN = _rfNum.get(digits);
        if (lastN && now - lastN < rc.per_number_min * 60000) return 'skip:number';
        _rfHour = _rfHour.filter(t => now - t < 3600e3); if (_rfHour.length >= rc.hourly_cap) return 'skip:hourly';
        const lastP = (await naverCfgGet('sms_preorders_last').catch(() => null)) || {}; const age = lastP.at ? now - new Date(lastP.at).getTime() : Infinity;
        if (age < 5 * 60000) return lastP.running ? 'skip:running' : 'skip:recent';   // 주기 수집이 방금 돌았거나(5분) 도는 중
        _rfNum.set(digits, now); _rfHour.push(now); if (_rfNum.size > 500) for (const [k, t] of _rfNum) if (now - t > 86400e3) _rfNum.delete(k);
        const run = (async () => {
            try { const r = await preorders.collect({ pool, fetchNaver: fns.fetchNaver, fetchCoupang: fns.fetchCoupang, fetchCafe24: fns.fetchCafe24, log }, { days: rc.days, merge: true }); return { r }; }
            catch (e) { return { error: String(e && e.message || e).slice(0, 160) }; }
        })();
        const limit = Number(deps.refreshTimeoutMs) > 0 ? Number(deps.refreshTimeoutMs) : rc.timeout_sec * 1000;
        const job = (async () => {
            let timer; const o = await Promise.race([run, new Promise(res => { timer = setTimeout(() => res({ timeout: true }), limit); if (timer.unref) timer.unref(); })]); clearTimeout(timer);
            return o.timeout ? 'timeout' : (o.error ? 'error' : 'done');
        })();
        _rfBusy = job; const rel = setTimeout(() => { if (_rfBusy === job) { _rfBusy = null; log.error('[문자] 즉시 주문 조회가 ' + Math.round(RF_LOCK_MS / 1000) + '초 넘게 안 끝나 잠금을 풉니다'); } }, RF_LOCK_MS); if (rel.unref) rel.unref();   // #671 조회가 안 끝나도 잠금은 2분까지만(즉시 조회·주기 수집이 멈추지 않게)
        run.then(o => { clearTimeout(rel); if (_rfBusy === job) _rfBusy = null; if (o.error) log.error('[문자] 즉시 주문 조회 실패(종전대로 주문 없음):', o.error); });   // 시간 초과여도 실제 조회가 끝날 때까지는 다음 조회·주기 수집을 막는다
        return job;
    }
    async function orderForFresh(digits, c, bucket, first) {
        if (!(first && first.match === 'none') || first.why === 'bad-phone' || !isDomestic(digits) || digits.length < 10) return first;
        if (['otp', 'ad', 'carrier', 'greeting', 'wrong', 'refuse'].includes(bucket)) return first;   // 무시 갈래(인증번호·광고·통신사·감사 인사)와 잘못 온 글·수신 거부는 조회하지 않는다
        let how = 'off', t0 = Date.now(), again = first;
        try { how = await refreshPreorders(digits); if (how === 'done') { const r2 = await orderFor(digits, c); if (r2) again = r2; } }
        catch (e) { how = 'error'; log.error('[문자] 즉시 주문 조회 실패(무시):', e.message); }
        if (how === 'off') return first;
        const found = !!(again && again.match !== 'none');
        log.log('[문자] 즉시 주문 조회 끝 ' + phoneTail(digits) + ' → ' + how + (how === 'done' ? (found ? ' · 찾음' : ' · 없음') : '') + ' · ' + (Date.now() - t0) + 'ms');
        try { const st = ((await naverCfgGet('sms_gateway_state').catch(() => null)) || {}).lookup_refresh || {}; const day = kstDate(); const base = st.day === day ? st : { day, tried: 0, found: 0, skipped: 0 };
            await stateMerge({ lookup_refresh: { day, tried: base.tried + (/^skip/.test(how) ? 0 : 1), found: base.found + (found ? 1 : 0), skipped: base.skipped + (/^skip/.test(how) ? 1 : 0), last_at: new Date().toISOString(), last: how, last_found: found, last_ms: Date.now() - t0 } }); } catch (e) { }
        if (found) again.refreshed = true;
        return again;
    }
    // ── 번호 → 주문(워커4 lookup.js 가 오기 전엔 null) ──
    async function orderFor(digits, c) {
        if (!lookupMod || typeof lookupMod.lookupByPhone !== 'function') return null;
        try {
            let r = await lookupMod.lookupByPhone(pool, digits, { days: c.lookup_days });
            if (r && r.match === 'one' && typeof lookupMod.refreshOrder === 'function') {
                try { r = await lookupMod.refreshOrder(pool, r, { maxBoxes: 3 }); } catch (e) { log.error('[문자] 배송 상태 재조회 실패(무시):', e.message); }
            }
            return r;
        } catch (e) { log.error('[문자] 주문 찾기 실패(무시):', e.message); return null; }
    }
    // 화면·힌트용(허용 목록만 · 주소·손님 이름 전체 없음) — 직원 화면에만 쓰는 꼴 + 한 줄 요약. #644: 운송장은 전체 번호(order.trackings)를 싣는다(직원 화면 전용 · 알림·한 줄 요약에는 안 넣는다)
    // #654: 발송 전 주문의 발송 예정일 글자 — rules.prePlan(발송 전 답과 같은 계산기·같은 조건). 모듈·달력을 못 읽으면 null
    async function prePlanOf(order) {
        try {
            if (!(rulesMod && typeof rulesMod.prePlan === 'function')) return null;
            const holidays = loadShippingHolidayInfo ? await loadShippingHolidayInfo() : null;
            return rulesMod.prePlan({ order, holidays, now: Date.now() }) || null;
        } catch (e) { return null; }
    }
    async function orderHintOf(r) {
        if (!(r && r.match === 'one' && r.order)) return null;
        // #644(대표 10/11 「이름도 모두 그대로」): 받는 분 이름 전체는 직원 화면용으로만 여기서 따로 읽는다 — 주문 찾기 결과(lookup · 규칙·AI·사진 답의 재료)에는 이름 전체를 싣지 않는다(그쪽 SELECT 가 안 읽음 · 손님 글로 샐 길 없음)
        let recipientName = '';
        try {
            const trs = Array.isArray(r.order.trackings) ? r.order.trackings.filter(Boolean).slice(0, 5) : [];
            if (trs.length) recipientName = String((await pool.query(`SELECT btrim(min(recipient)) AS n FROM delivery_shipments WHERE tracking = ANY($1::text[])`, [trs])).rows[0].n || '').replace(/\s+/g, ' ').trim().slice(0, 40);
        } catch (e) { log.error('[문자] 받는 분 이름 읽기 실패(무시):', e.message); }
        const pubo = (typeof lookupMod.toStaff === 'function') ? lookupMod.toStaff(r) : (typeof lookupMod.toPublic === 'function') ? lookupMod.toPublic(r) : null;
        if (!pubo) return null;
        if (pubo.order && pubo.order.pre) pubo.order.ship_plan = await prePlanOf(Object.assign({}, r.order));   // #654 직원 화면 「발송 전 · 10/12(월) 발송 예정」(계산 못 하면 null)
        if (pubo.order && recipientName) pubo.order.recipient_name = recipientName;   // 한 줄 요약(line)·알림에는 넣지 않는다
        const o = pubo.order || {};   // toPublic = { match, role, candidates, order:{…} }(워커4 지적 · 평평하게 읽으면 늘 빈 줄)
        const md = x => x ? String(x).slice(5, 10).replace('-', '/') : '';
        const line = o.pre
            ? ['발송 전', o.paid_at ? '결제 ' + md(o.paid_at) + (o.paid_known === false ? '쯤' : '') : '', o.option_text, o.qty > 1 ? o.qty + '개' : ''].filter(Boolean).join(' · ')
            : [o.partner, o.ship_date ? md(o.ship_date) + ' 발송' : '', o.option_text, o.boxes > 1 ? o.boxes + '상자' : '', o.status_label, pubo.pre_pending ? '새 주문 ' + pubo.pre_pending + '건 대기' : ''].filter(Boolean).join(' · ');
        return Object.assign({ line, role: r.role || null }, pubo);
    }

    // #625: AI 에 줄 글 = 「앞 대화(오래된 순 · 손님/우리) + 이번 손님 글」 — 앞 대화가 없으면 이번 글만(종전과 같음). 무시 갈래·취소/실패한 발신은 뺀다.
    const normQ = t => String(t || '').toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, '');
    async function recentTurns(thread, inMsg, n) {
        if (!(n > 0) || !thread || !thread.id) return [];
        const rows = (await pool.query(`SELECT direction, body, sender, bucket, state FROM sms_messages WHERE thread_id = $1 AND id < $2 AND body IS NOT NULL AND body <> ''
            AND created_at > now() - interval '48 hours' AND (direction = 'in' OR state NOT IN ('cancelled','failed')) AND COALESCE(bucket, 'other') NOT IN ('otp','ad','carrier','photo_pending')
            ORDER BY id DESC LIMIT $3`, [thread.id, inMsg.id || 0, n])).rows;
        return rows.reverse();
    }
    async function withContext(thread, inMsg, text, c) {
        let turns = []; try { turns = await recentTurns(thread, inMsg, c.context_msgs); } catch (e) { log.error('[문자] 앞 대화 읽기 실패(무시):', e.message); }
        if (!turns.length) return text;
        const lines = turns.map(t => (t.direction === 'in' ? '손님: ' : '우리: ') + String(t.body).replace(/\s+/g, ' ').trim().slice(0, 300));
        return '[앞 대화 — 이 손님과 최근에 주고받은 문자 · 오래된 순 · 참고만]\n' + lines.join('\n') + '\n\n[이번 손님 글 — 여기에 답하세요]\n' + text;
    }
    // ── 답 만들기: 규칙 → AI. 결과 { text, kind:'rule'|'ai'|'ask', toStaff:boolean, why } ──
    // #645(대표 실물 10/11 — 주문이 없는 번호의 「택배 언제 와요」에 AI 가 「말씀드린 대로 내일 오전 … 출발해서 모레 도착 예정」을 지어내 자동 발송):
    //   ① 「내 주문」을 묻는 배송·주문 물음인데 그 번호로 주문을 못 찾으면 AI 에 넘기지 않는다 → 고정 문구(성함·연락처를 여쭘) + 직원 확인(staff_why order_not_found)
    //      「지금 주문하면 언제 와요」「얼마예요」처럼 사기 전 물음(GENERAL_Q_RE)은 종전대로 AI(일반 안내)
    //   ② AI 는 주문 정보를 받지 않는다 → AI 글에 그 손님의 발송·도착을 단정하는 말이 있으면 보내지 않고 직원 몫(ai_assert). 조건을 단 일반 안내(「8시 이전 주문은 당일 발송」)는 막지 않는다
    const NOT_FOUND_TEXT = '안녕하세요 고객님 ^^ 보내주신 번호로는 주문이 확인되지 않습니다.\n주문하신 분 또는 받으시는 분 성함과 연락처를 알려 주시면 바로 확인해 드리겠습니다.';   // 규칙 모듈이 없을 때의 물러남 글(평소엔 rules.notFoundText)
    const notFound = o => smsSafe((rulesMod && typeof rulesMod.notFoundText === 'function') ? rulesMod.notFoundText(o) : NOT_FOUND_TEXT);
    // #646 오늘(한국 날짜) 이 대화에 우리가 보낸 글(직원·봇 · 취소·실패 제외)이 이미 있는가 — 있으면 둘째 답부터 머리 인사를 줄인다
    async function repliedToday(thread, inMsg) {
        try { return (await pool.query(`SELECT 1 FROM sms_messages WHERE thread_id = $1 AND id <> $2 AND direction = 'out' AND state NOT IN ('cancelled','failed') AND (created_at + interval '9 hours')::date = (now() + interval '9 hours')::date LIMIT 1`, [thread.id, inMsg.id || 0])).rowCount > 0; }
        catch (e) { return false; }
    }
    const GENERAL_CORE_RE = /주문하면|주문\s*시(?![켰킨키])|주문할(?!게|께|래|거|겁|건)|주문하려|주문하고\s*싶|주문\s*하려|시키면|시킬|구매하면|구매\s*시|구매하려|구매할|(^|[\s,.!?])사면|사려|살려|사고\s*싶|얼마(?!나|\s*전|\s*안|\s*동안)|(주문|구매|결제)\s*방법|어떻게\s*(주문|구매)|(주문|구매)[은을]?\s*어떻게/;
    const GENERAL_Q_RE = { test: t => { const s = String(t || ''); return GENERAL_CORE_RE.test(s) || (/가격/.test(s) && /얼마|알려|궁금|\?|？|문의|가격표/.test(s)); } };   // #650 C: 「얼마 전」「그 방법으로」「이 가격에 이 품질」은 사기 전 물음이 아니다 — 「방법」은 주문·구매·결제 방법일 때만 · 「가격」은 물음과 같이 있을 때만
    const AI_COND_RE = /주문하시면|주문하면|주문\s*시(?![켰킨키])|이전\s*주문|이후\s*주문|전에\s*주문|까지\s*주문|결제하시면|결제\s*시|경우|보통|대부분|평균/;   // 조건·일반론 문장 표시(「주문 건·주문은·주문분」은 그 손님 주문을 가리킬 수 있어 조건으로 보지 않는다)
    const AI_PAST_RE = /말씀\s*드린\s*대로|안내\s*드린\s*대로|앞서\s*(말씀|안내)|출발했|출발해서|출발하여|발송됐|발송되었|발송했|발송해\s*드렸|발송\s*완료|보내\s*드렸|도착했|배송\s*중이|배송\s*시작|이동\s*중|나갑니다|나갔|나갈\s*예정|가고\s*있|오고\s*있|곧\s*(도착|받|출발|발송|나가)/;
    const AI_DATE_RE = /(오늘|내일|모레|\d{1,2}\s*일|\d{1,2}\/\d{1,2}|[월화수목금토일]요일(?!은|엔|에는|마다|도))[^.!?\n]{0,24}(출발|발송|도착|배송|받으실|받아\s*보실|나갑|나가|나갈)/;   // 「토요일은 발송을 쉬고」 같은 요일 일반론은 뺀다
    const noHandoff = t => (aiNote && typeof aiNote.stripHandoff === 'function' ? aiNote.stripHandoff(t) : String(t || '').trim());   // #1065 문자 길 AI 글 안전망(sms/ai-note.js)
    const AI_PROMISE_RE =/환불|반품|교환|보상|무료\s*수거|취소\s*(해|처리)|포인트|적립|쿠폰|할인해|보내\s*드리겠|재발송|재배송/;   // 약속 낱말은 사람(종전 글 그대로 · #1063 에서 두 곳이 같이 씀)
    // #1063 주문 못 찾은 「내 주문」 물음의 AI 초안 앞에 붙이는 한 줄(초안 모드만)
    const NF_AI_NOTE = '[안내 — 이 번호로는 주문을 찾지 못했습니다. 손님의 발송일·도착일을 단정하지 말고 일반 안내(배송 기준·주문 확인 방법)로 답하고, 필요하면 주문하신 분 성함·연락처를 여쭤 주세요]\n';
    function aiAsserts(text) {   // 한 문장이라도 「조건 없이」 발송·도착을 단정하면 true
        return String(text || '').split(/(?<=[.!?。])\s+|\n+/).some(sen => { const s = sen.trim(); if (!s) return false; if (/말씀\s*드린\s*대로|안내\s*드린\s*대로|앞서\s*(말씀|안내)/.test(s)) return true; if (AI_COND_RE.test(s)) return false; return AI_PAST_RE.test(s) || AI_DATE_RE.test(s); });
    }
    // #1182(대표 11/17) 최근 24시간 안 이 대화에 손님 사진(사진 달린 받은 글 · bucket photo)이 있는가 — 조회 실패 = 없음(종전 글)
    async function photoRecent(threadId) {
        try { return (await pool.query(`SELECT 1 FROM sms_messages m WHERE m.thread_id = $1 AND m.direction = 'in' AND m.created_at > now() - interval '24 hours' AND (m.bucket = 'photo' OR EXISTS (SELECT 1 FROM sms_images i WHERE i.message_id = m.id)) LIMIT 1`, [threadId])).rowCount > 0; }
        catch (e) { return false; }
    }
    // 30일 안 이 대화에 보낸 불만 답(rule_kind claim)이 있는가 — 불만 답은 한 번만 · 조회 실패 = 있음(사람 몫 · 종전 그대로) · #1182 composeAnswer 와 누름 초안(#1181)이 같이 씀
    async function claimSentRecent(threadId) {
        try { return (await pool.query(`SELECT 1 FROM sms_messages WHERE thread_id = $1 AND direction = 'out' AND rule_kind = 'claim' AND state NOT IN ('cancelled','failed') AND created_at > now() - interval '30 days' LIMIT 1`, [threadId])).rowCount > 0; }
        catch (e) { return true; }
    }
    async function composeAnswer(thread, inMsg, c, lookup, opts) {
        const text = String(inMsg.body || '');
        const bucket = inMsg.bucket || 'other';
        if (['otp', 'ad', 'carrier', 'greeting'].includes(bucket)) return { text: null, kind: null, toStaff: false, why: 'ignore:' + bucket };
        if (bucket === 'photo' || bucket === 'account') return { text: null, kind: null, toStaff: true, why: bucket };   // #628 account = 계좌·입금(사람)
        if (bucket === 'request' || bucket === 'call') return { text: null, kind: null, toStaff: true, why: bucket };     // #650 주문·변경·취소 요청 · 전화 요청 = 사람(봇 답·초안 없음)
        if (bucket === 'wrong' || bucket === 'refuse') return { text: null, kind: null, toStaff: true, why: bucket === 'wrong' ? 'wrong_number' : 'refuse' };
        const again = await repliedToday(thread, inMsg);
        const askName = () => (rulesMod && typeof rulesMod.askNameText === 'function') ? rulesMod.askNameText(again) : ((rulesMod && rulesMod.ASK_NAME_TEXT) || (lookupMod && lookupMod.askText ? lookupMod.askText() : '주문을 여러 건 찾았어요. 어느 분께 보내신 건인지 받는 분 성함을 알려 주시면 확인해 드릴게요.'));
        // #646(대표 10/11 「주문자나 수취인이 연락 오면 톡톡처럼 그대로 응대 · 없으면 주문자나 수취인을 물어보는 구도」): 불만 글
        //   주문을 찾았으면 톡톡 시나리오 뜻의 고정 답을 보내고 직원 확인(staff_why claim) — 그 대화에 한 번만 · 못 찾았으면 성함·연락처 되묻기 · 여럿이면 받는 분 되묻기. 미도착·오배송류와 규칙 모듈이 없을 때는 종전대로 사람 몫
        if (bucket === 'claim') {
            if (!(rulesMod && typeof rulesMod.claimText === 'function')) return { text: null, kind: null, toStaff: true, why: 'claim' };
            if (lookup && lookup.match === 'many') return { text: askName(), kind: 'ask', toStaff: false, why: 'many', staff_flag: 'claim', auto_ok: true };
            if (!(lookup && lookup.match === 'one')) return { text: notFound({ claim: true, text }), kind: 'rule', rule_kind: 'order_not_found', toStaff: false, why: 'order_not_found', staff_flag: 'claim' };
            const ct = rulesMod.claimText({ text, hasPhoto: await photoRecent(thread.id) });   // #1182 사진이 이미 온 대화 = 사진 부탁 줄만 뺌
            if (!ct) return { text: null, kind: null, toStaff: true, why: 'claim' };
            const sentBefore = await claimSentRecent(thread.id);
            if (sentBefore) return { text: null, kind: null, toStaff: true, why: 'claim' };   // 불만 답은 한 번만 — 이어지는 불만 글은 사람이 받는다
            return { text: smsSafe(ct), kind: 'rule', rule_kind: 'claim', toStaff: false, why: 'claim_reply', staff_flag: 'claim', auto_ok: (typeof rulesMod.claimAuto === 'function') ? rulesMod.claimAuto({ text }) : false };   // #650 ③ 상태 낱말이 있고 물음이 아닐 때만 자동 · 「환불·반품·교환」만 있는 글·물음 꼴은 초안
        }
        if (lookup && lookup.match === 'many') return { text: askName(), kind: 'ask', toStaff: false, why: 'many', auto_ok: true };   // #650 ④
        if (rulesMod && typeof rulesMod.answer === 'function') {
            try {
                const holidays = loadShippingHolidayInfo ? await loadShippingHolidayInfo() : null;
                const r = rulesMod.answer({ text, bucket, order: lookup, holidays, now: Date.now(), again });
                if (r && r.staff) return { text: null, kind: null, toStaff: true, why: 'rule_' + (r.why || 'staff') };   // 예약 상품 · 발송/도착 예정일 지남 = 규칙이 「사람」으로 판정
                if (r && r.text) return { text: smsSafe(r.text), kind: 'rule', rule_kind: r.kind || null, toStaff: false, why: 'rule', auto_ok: !!(lookup && lookup.match === 'one') };   // #650 ① 주문을 찾은 손님의 규칙 답
            } catch (e) { log.error('[문자] 규칙 답 실패(무시):', e.message); }
        }
        if ((bucket === 'ship_q' || bucket === 'order_q') && !lookup && !GENERAL_Q_RE.test(text)) return { text: null, kind: null, toStaff: true, why: 'lookup_error' };   // 주문 찾기 실패(DB 오류·모듈 없음) = 틀린 「주문이 확인되지 않습니다」를 보내지 않는다
        if ((bucket === 'ship_q' || bucket === 'order_q') && !(lookup && lookup.match === 'one') && !GENERAL_Q_RE.test(text)) {   // #645 ① 주문을 못 찾은 「내 주문」 물음
            const nf = { text: notFound({ again }), kind: 'rule', rule_kind: 'order_not_found', toStaff: false, why: 'order_not_found', staff_flag: 'order_not_found' };
            // #1063(대표 11/9 「주문 확인 안 되면 그 고정 답에 국한되지 말고 톡톡 답처럼 초안을 넣어라」) = **초안 모드(c.mode 'draft')에서만** AI 초안
            //   전제 = 초안은 사람이 [이대로 보내기]를 눌러야 나감 → 자동 모드(auto)는 #645 그대로 고정 문구(AI 호출 없음 · 지어낸 발송일 자동 발송 사고 재발 막음)
            //   AI 에 「이 번호로 주문 못 찾음 · 발송·도착일 단정 금지 · 일반 안내 · 필요하면 주문하신 분 성함·연락처 여쭘」 한 줄을 붙임 · staff_flag order_not_found 그대로(직원 알림 제목·카드 종전)
            //   안전장치 = AI 가 [사람]·빈 글·약속 낱말·발송/도착 단정(aiAsserts)·실패면 종전 고정 문구 · 초안 하루 상한(noAi)이면 AI 안 부르고 고정 문구(종전)
            if (c && c.mode === 'draft' && !(opts && opts.noAi) && !(opts && opts.noAutoAi) && typeof qnaGenerate === 'function') {   // #1109 noAutoAi = 자동 AI 초안 꺼짐 → 종전 고정 문구(AI 0)
                try {
                    if (opts) opts.aiUsed = true;
                    const g = await qnaGenerate(NF_AI_NOTE + await withContext(thread, inMsg, text, c), null, undefined, 'sms');
                    if (g && g.answer) {
                        const parsed = aiNote && typeof aiNote.parse === 'function' ? aiNote.parse(g.answer) : { toStaff: /^\[사람\]/.test(g.answer), text: g.answer.replace(/^\[사람\]\s*/, '') };
                        const t = noHandoff(String((parsed && parsed.text) || '').trim());   // #1065 넘기기 문장 뺌
                        // #1065-b(대표 「초안만이라 우리가 수정」) 이 길은 늘 초안 모드 = 약속 낱말은 막지 않고 promise 표시(카드 제목 「약속 글 포함 · 확인」) · 발송·도착 단정(aiAsserts)은 종전대로 폴백
                        if (!parsed.toStaff && t && !aiAsserts(t)) return Object.assign({ text: smsSafe(t), kind: 'ai', toStaff: false, why: 'order_not_found_ai', staff_flag: 'order_not_found', used: g.used, auto_ok: false }, AI_PROMISE_RE.test(t) ? { promise: true } : {});
                    }
                } catch (e) { log.error('[문자] 주문 못 찾음 AI 초안 실패(고정 문구로):', e.message); }
            }
            return nf;
        }
        if (opts && opts.noAutoAi) return { text: null, kind: null, toStaff: true, why: 'no_draft' };   // #1109 자동 AI 초안 꺼짐(초안 모드) = 초안 없이 직원 몫 「직원 답 필요」(미처리·손님 n 에 잡힘 · [초안 만들기]로 만듦)
        if (opts && opts.noAi) return { text: null, kind: null, toStaff: true, why: 'draft_cap' };   // #652 초안 하루 상한을 넘은 번호 — AI 를 부르지 않는다(규칙 답·고정 문구는 위에서 이미 나갔다)
        if (typeof qnaGenerate === 'function') {
            try {
                if (opts) opts.aiUsed = true;
                const g = await qnaGenerate(await withContext(thread, inMsg, text, c), null, undefined, 'sms');   // #625: 앞 대화(최근 context_msgs 통 · 48시간 안)를 질문 앞에 붙여 되풀이 답을 막는다
                if (g && g.answer) {
                    const parsed = aiNote && typeof aiNote.parse === 'function' ? aiNote.parse(g.answer) : { toStaff: /^\[사람\]/.test(g.answer), text: g.answer.replace(/^\[사람\]\s*/, '') };
                    if (parsed.toStaff) return { text: null, kind: null, toStaff: true, why: 'ai_to_staff' };
                    parsed.text = noHandoff(parsed.text);   // #1065 「직원에게 연결」·「담당자가 연락」·「다른 상품은 괜찮으신가요」 문장 뺌 · 다 빠지면 답 없음
                    if (!parsed.text) return { text: null, kind: null, toStaff: true, why: 'ai_skip' };
                    // #1065-b(대표 「초안만이라 우리가 수정」) 약속 낱말 = 초안 모드면 초안 그대로 + promise 표시(사람이 보고 고쳐 보냄 · 자동 아님) · 자동 모드는 종전대로 직원 몫(ai_promise)
                    const promise = AI_PROMISE_RE.test(parsed.text);
                    if (promise && !(c && c.mode === 'draft')) return { text: null, kind: null, toStaff: true, why: 'ai_promise' };   // 약속 낱말은 사람(안내 블록만 믿지 않음)
                    if (aiAsserts(parsed.text)) return { text: null, kind: null, toStaff: true, why: 'ai_assert' };   // #645 ② 주문 정보 없이 발송·도착을 단정한 글 = 사람(초안 모드도 그대로 · 날짜 지어내기 막음)
                    return Object.assign({ text: smsSafe(parsed.text), kind: 'ai', toStaff: false, why: 'ai', used: g.used, auto_ok: !promise && GENERAL_Q_RE.test(text) }, promise ? { promise: true } : {});   // #650 ② 명백한 사기 전 물음에 대한 AI 답만 자동 · 그 밖 AI 답은 초안
                }
                return { text: null, kind: null, toStaff: true, why: 'ai_skip' };
            } catch (e) { log.error('[문자] AI 답 실패:', e.message); return { text: null, kind: null, toStaff: true, why: 'ai_error' }; }
        }
        return { text: null, kind: null, toStaff: true, why: 'no_engine' };
    }

    // ── 받은 문자 처리(핵심 흐름) ──
    const LATE_MS = 30 * 60000;   // 이보다 오래된 사건(재시도로 뒤늦게 옴 · 비행기 모드 뒤 몰려 옴)은 답하지 않고 직원 몫
    const imageOnly = atts => (Array.isArray(atts) ? atts : []).filter(im => im && /^image\//i.test(String(im.contentType || '')));
    const textParts = atts => (Array.isArray(atts) ? atts : []).filter(im => im && /^text\/plain/i.test(String(im.contentType || '')) && im.data).map(im => Buffer.from(String(im.data), 'base64').toString('utf8').trim()).filter(Boolean);
    async function saveImages(msgId, images) {
        let n = 0;
        for (const im of images) {
            const buf = im.data ? Buffer.from(String(im.data), 'base64') : null;
            await pool.query(`INSERT INTO sms_images (message_id, content_type, name, size_bytes, data) VALUES ($1,$2,$3,$4,$5)`, [msgId, im.contentType || null, im.name || null, buf ? buf.length : (im.size || null), buf]);
            if (buf) n++;
        }
        return n;
    }
    // 받은 문자 기록 — { recordOnly } 면 상태 판정 없이 줄만(mms:received 메타 단계) · 봉투 중복이면 { dup:true }
    // #652: 적기와 판정을 나눈다 — webhook 은 「줄 적기」까지 끝낸 뒤 200 을 주고(배포·재시작 순간에도 글이 남는다) 판정·AI·주문 찾기는 그 뒤.
    //   recordInbound → { done }(중복·메타만 = 판정 없음) 또는 { thread, msg, bodyText, imgs } · decideRecorded 가 판정하고 끝나면 decided_at 을 찍는다(실패해도 찍는다 — 실패는 inboundSafe 가 직원 몫으로)
    const markDecided = id => pool.query(`UPDATE sms_messages SET decided_at = now() WHERE id = $1`, [id]).catch(() => { });
    async function recordInbound({ digits, body, kind, gateway_id, sim_number, event_at, images, envelope_id, recordOnly }) {
        const thread = await threadFor(digits);
        const imgs = imageOnly(images);
        const bodyText = String(body || '').trim() || textParts(images).join('\n');
        const hasImage = imgs.length > 0;
        const bucket = recordOnly ? 'photo_pending' : await bucketSmart(bodyText, digits, hasImage, thread.status !== 'new' || !!thread.order_hint);
        const msg = await addMessage({ thread_id: thread.id, direction: 'in', kind: kind || (hasImage ? 'mms' : 'sms'), body: bodyText, sender: 'customer', state: 'received', gateway_id, sim_number, bucket, event_at, envelope_id });
        if (!msg) return { done: { thread_id: thread.id, dup: true, action: 'dup' } };
        if (hasImage) await saveImages(msg.id, imgs);
        if (recordOnly) { await setThread(thread.id, { last_in_at: msg.event_at, last_in_text: thread.last_in_text || '', has_image: thread.has_image || hasImage }); await markDecided(msg.id); return { done: { thread_id: thread.id, message_id: msg.id, bucket, action: 'pending_photo' } }; }
        appNotifySoon(thread, bodyText, imgs.length, bucket, msg.id);   // #1062 문자 앱 알림(손님 문자마다)
        return { thread, msg, bodyText, imgs };
    }
    async function decideRecorded(rec) {
        if (!rec || rec.done) return Object.assign({}, rec && rec.extra, rec && rec.done);
        // D: 한 글은 한 번만 판정 — 아직 안 끝났고 다른 쪽이 집지 않은(또는 5분 넘게 멈춘) 글만 집는다
        const got = await pool.query(`UPDATE sms_messages SET deciding_at = now() WHERE id = $1 AND decided_at IS NULL AND (deciding_at IS NULL OR deciding_at < now() - interval '5 minutes') RETURNING id`, [rec.msg.id]);
        if (!got.rowCount) return Object.assign({}, rec.extra, { thread_id: rec.thread.id, message_id: rec.msg.id, action: 'already_decided' });
        try {
            const thread = (await pool.query(`SELECT * FROM sms_threads WHERE id = $1`, [rec.thread.id])).rows[0] || rec.thread;   // 적은 뒤 사이에 다른 글이 상태를 바꿨을 수 있다
            return Object.assign({}, rec.extra, await decideInbound(thread, rec.msg, await cfg(), { bodyText: rec.bodyText, images: rec.imgs }));
        } finally { await markDecided(rec.msg.id); }
    }
    async function handleInbound(args) { return decideRecorded(await recordInbound(args)); }
    // 적고 나서 판정 전에 죽은 글(배포·재시작)을 다시 판정 — 새 번호·기존 대화 모두. 그 글 뒤에 이미 보낸 글이 있으면(판정은 됐고 표시만 못 찍음) 표시만 찍는다. 30분 넘은 글은 decideInbound 의 늦은 글 규칙이 자동 답을 막는다
    async function redecideTick() {
        // #652 B: 기준 시각(sms_gateway_state.decide_since) 뒤에 적힌 글만 다시 판정한다 — 이 코드가 처음 도는 순간을 한 번 적고(있으면 유지), 그 전 글은 「옛 코드가 이미 판정한 글」로 본다(배포 순간 옛 글 재판정 방지)
        const st0 = (await naverCfgGet('sms_gateway_state').catch(() => null)) || {};
        let since = st0.decide_since;
        if (!since || isNaN(new Date(since).getTime())) { since = new Date().toISOString(); await stateMerge({ decide_since: since }); return 0; }
        const rows = (await pool.query(`SELECT m.id, t.phone_digits FROM sms_messages m JOIN sms_threads t ON t.id = m.thread_id
            WHERE m.direction = 'in' AND m.decided_at IS NULL AND m.created_at < now() - interval '2 minutes' AND m.created_at > now() - interval '1 day' AND m.created_at > $1::timestamptz
              AND (m.deciding_at IS NULL OR m.deciding_at < now() - interval '5 minutes') ${TICK_T} ORDER BY m.id LIMIT 20`, [since])).rows;
        let n = 0;
        for (const r of rows) {
            await withLane(r.phone_digits, async () => {
                const msg = (await pool.query(`SELECT * FROM sms_messages WHERE id = $1 AND decided_at IS NULL AND (deciding_at IS NULL OR deciding_at < now() - interval '5 minutes')`, [r.id])).rows[0]; if (!msg) return;
                const thread = (await pool.query(`SELECT * FROM sms_threads WHERE id = $1`, [msg.thread_id])).rows[0]; if (!thread) return;
                const answered = (await pool.query(`SELECT 1 FROM sms_messages WHERE thread_id = $1 AND direction = 'out' AND created_at >= $2 LIMIT 1`, [thread.id, msg.created_at])).rowCount > 0;
                if (answered || msg.bucket === 'photo_pending') { await markDecided(msg.id); return; }
                const imgs = (await pool.query(`SELECT content_type, data FROM sms_images WHERE message_id = $1 AND data IS NOT NULL ORDER BY id`, [msg.id])).rows.map(x => ({ contentType: x.content_type, data: x.data.toString('base64') }));
                try { await decideRecorded({ thread, msg, bodyText: String(msg.body || ''), imgs }); n++; log.log(`[문자] 판정 못 한 글 다시 판정: 끝 ${phoneTail(r.phone_digits)}`); }
                catch (err) {
                    log.error('[문자] 다시 판정 실패:', err.message);
                    try { await setThread(thread.id, { status: 'staff_needed', staff_why: thread.staff_why || 'stuck' }); const c = await cfg(); if (c.enabled) await notifyStaff(c, thread, `문자 · 끝 ${phoneTail(r.phone_digits)} 처리 중 오류`, staffBody({ text: msg.body, images: imgs, draft: thread.draft_text })); } catch (_) { }
                }
            }).catch(e => log.error('[문자] 다시 판정 줄 실패(무시):', e.message));
        }
        return n;
    }
    // #650 B: 가르기 결과가 「기사 안내문·발신처 머리 안내문·뜻 없는 글」이면 그 번호로 주문이 있는지 한 번 보고, 있으면 그 판정 없이 다시 가른다(주문 손님의 글이 무시되지 않게)
    async function bucketSmart(bodyText, digits, hasImage, known) {
        const b = bucketOf(bodyText, digits, hasImage, known);
        if (!(classifyMod && typeof classifyMod.classify === 'function' && lookupMod && typeof lookupMod.lookupByPhone === 'function')) return b;
        let reason = ''; try { reason = (classifyMod.classify(bodyText, { hasImage, isKnownCustomer: !!known, from: digits, fromShortCode: digits.length < 10 }) || {}).reason || ''; } catch (e) { reason = ''; }
        if (!/기사·기관 안내문|발신처 머리|뜻 없는 글/.test(reason)) return b;
        try {
            const r = await lookupMod.lookupByPhone(pool, digits, { days: 14 });
            if (r && (r.match === 'one' || r.match === 'many')) return (classifyMod.classify(bodyText, { hasImage, isKnownCustomer: true, hasOrder: true, from: digits, fromShortCode: digits.length < 10 }) || {}).bucket || b;
        } catch (e) { log.error('[문자] 가르기용 주문 확인 실패(무시):', e.message); }
        return b;
    }
    function bucketOf(bodyText, digits, hasImage, known) {
        let bucket = null;
        if (classifyMod && typeof classifyMod.classify === 'function') {
            try { bucket = (classifyMod.classify(bodyText, { hasImage, isKnownCustomer: !!known, from: digits, fromShortCode: digits.length < 10 }) || {}).bucket || null; } catch (e) { log.error('[문자] 가르기 실패(무시):', e.message); }
        }
        if (!bucket) bucket = hasImage && bodyText.length < 8 ? 'photo' : (digits.length < 10 ? 'carrier' : 'other');
        return bucket;
    }
    // #635: 번호로 주문 찾기 → 답 만들기(규칙 → AI · 사진은 판독). patch 에 주문 힌트를 얹는다 · gated = 자동 발송이 막힌 갈래(사진은 판독하지 않고 사람 몫)
    async function makeAnswer(thread, msg, c, patch, { bodyText, images, gated, aiOpts }) {
        const digits = thread.phone_digits, hasImage = images.length > 0, bucket = msg.bucket;
        const lookup = await orderForFresh(digits, c, bucket, await orderFor(digits, c));   // #665 못 찾았으면 최근 주문을 1회 받아와 다시 찾는다
        const hint = await orderHintOf(lookup);
        if (hint && lookup.refreshed) hint.refreshed = true;   // 직원 화면용 표시(방금 조회해 찾은 주문)
        if (hint) Object.assign(patch, { order_hint: hint.line || null, order_json: hint });
        if (lookup && lookup.match === 'one' && lookup.order) lookup.order = Object.assign({}, lookup.order, { option: lookup.order.option_text || lookup.order.option });   // rules.js 는 option/option_text 둘 다 읽음
        let ans;
        const orderQ = bucket === 'ship_q' || bucket === 'order_q';
        // #1109 초안 모드 + auto_draft_ai false = AI·사진 판독을 부르지 않음(누름 초안 aiOpts.manual 은 예외) · true(종전)면 aiOpts 를 그대로 넘겨 종전과 같음
        const noAutoAi = !!(c && c.mode === 'draft' && c.auto_draft_ai === false && !(aiOpts && aiOpts.manual));
        if (noAutoAi) aiOpts = Object.assign(aiOpts || {}, { noAutoAi: true });
        // #1109 auto_draft_rule false(초안 모드 · 누름 아님) = 규칙 글도 미리 안 만듦 → 사람 몫 「직원 답 필요」(no_draft) · 주문 찾기·주문 줄(patch.order_hint)은 위에서 이미 끝남 = 그대로
        //   무시 갈래(인증·광고·택배사·인사)와 사람 갈래(사진·계좌·요청·전화·잘못 온 글·수신거부)는 composeAnswer 가 글을 만들지 않고 바로 돌려주므로 종전 사유 그대로 둔다
        const noAutoRule = !!(c && c.mode === 'draft' && c.auto_draft_rule === false && !(aiOpts && aiOpts.manual));
        const PASS_BUCKETS = ['otp', 'ad', 'carrier', 'greeting', 'photo', 'account', 'request', 'call', 'wrong', 'refuse'];
        if (noAutoRule && !PASS_BUCKETS.includes(bucket)) ans = { text: null, kind: null, toStaff: true, why: 'no_draft' };
        else if (noAutoRule && hasImage) ans = { text: null, toStaff: true, why: 'photo' };
        else         if (hasImage && !gated && !noAutoAi && photoJudge && photoReply) { ans = await composePhotoAnswer(thread, msg, c, lookup, images, bodyText); if (ans && ans.text) ans.auto_ok = !!(lookup && lookup.match === 'one'); }   // #650: 사진 답은 주문을 찾은 손님에게만 자동(#617) · 주문 없는 번호의 사진 답은 초안   // 사진이 있으면 글이 클레임이어도 사진 판독 쪽(대표 📱 ④ · 결정은 사람)
        else if (hasImage) ans = { text: null, toStaff: true, why: 'photo' };
        else ans = await composeAnswer(thread, msg, c, (orderQ || bucket === 'claim') ? lookup : (lookup && lookup.match === 'one' ? lookup : null), aiOpts);   // 주문 물음이 아니면 many 되묻기 안 함(보관법 물음에 「받는 분 성함」 묻지 않게)
        if (ans.why !== 'draft_cap' && !(aiOpts && aiOpts.manual) && (ans.ai_json || (ans.toStaff && ans.why))) await pool.query(`UPDATE sms_messages SET ai_json = $2::jsonb WHERE id = $1`, [msg.id, JSON.stringify(Object.assign({}, ans.ai_json || {}, ans.toStaff && ans.why ? { staff_why: ans.why } : {}))]).catch(() => { });   // #633: 직원 몫으로 넘긴 사유를 받은 글에 남김(「지금 챙길 일 · 봇 실패」 셈)
        return ans;
    }
    // #1109(대표 11/11 「이미 한 번 답한 대화의 두 번째 답은 인사 빼고 내용만」) 초안에만 = 최근 7일 안 우리가 보낸 글(봇·직원 · 취소·실패 제외)이 있는 대화면 첫머리 인사 문장만 뗌
    //   (규칙 답 #646 「오늘」 기준·사진 판독 답 머리·AI 글 공통) · 자동 발송 글(queueBotAnswer)·대표 확정 글 본문은 무변경 · 첫 답은 인사 유지 · 조회 실패 = 원문
    async function helloTrim(thread, text) {
        if (!text || !thread || !thread.id) return text;
        try { const r = await pool.query(`SELECT 1 FROM sms_messages WHERE thread_id = $1 AND direction = 'out' AND state NOT IN ('cancelled','failed') AND created_at > now() - interval '7 days' LIMIT 1`, [thread.id]); if (!r.rowCount) return text; }
        catch (e) { return text; }
        return require('../inbox-talk-draft-note.js').stripHello(text);
    }
    // 답 → 대화에 적을 초안 칸(#635): 무시 갈래 = 안 건드림 · 사람 몫 = 초안 없음 + 사유 · 그 밖 = 초안 + 사유 비움
    const isIgnoreAns = ans => !!(ans && ans.why && ans.why.startsWith('ignore:'));
    const draftFields = ans => isIgnoreAns(ans) ? {} : (!ans || ans.toStaff || !ans.text) ? { draft_text: null, draft_kind: null, staff_why: (ans && ans.why) || 'staff' } : { draft_text: ans.text, draft_kind: ans.kind || null, staff_why: ans.staff_flag || null };   // staff_flag = 답은 나가지만 직원도 봐야 하는 건(#645 주문 못 찾음)
    // 자동 발송이 막힌 갈래(잠금·쿨다운·상한·되풀이·늦은 사건)에서도 초안은 새로 만든다 — record·꺼짐이면 안 만든다(AI 호출 0)
    async function draftForGated(thread, msg, c, patch, ctx) {
        if (!c.enabled || c.mode === 'record') return null;
        // #652(대표 10/11): 번호당 하루(KST) draft_daily_cap 번까지만 AI 초안 — 넘으면 AI 를 부르지 않고 초안 없이 안 읽음으로만(사유는 종전 그대로). 규칙 답 초안(AI 호출 없음)은 세지 않는다
        const aiOpts = { noAi: false, aiUsed: false }; const day = kstDate();
        if (c.draft_daily_cap > 0) {
            try { const g = (await pool.query(`SELECT gated_ai_n, gated_ai_day FROM sms_threads WHERE id = $1`, [thread.id])).rows[0]; aiOpts.noAi = !!(g && g.gated_ai_day === day && Number(g.gated_ai_n) >= c.draft_daily_cap); } catch (e) { aiOpts.noAi = false; }
        }
        const bump = async () => { if (aiOpts.aiUsed) await pool.query(`UPDATE sms_threads SET gated_ai_n = CASE WHEN gated_ai_day = $2 THEN gated_ai_n + 1 ELSE 1 END, gated_ai_day = $2 WHERE id = $1`, [thread.id, day]).catch(() => { }); };
        try {
            const ans = await makeAnswer(thread, msg, c, patch, Object.assign({}, ctx, { gated: true, aiOpts }));
            await bump();
            if (ans && ans.why === 'draft_cap') return {};   // 새 초안 없음 — 앞서 만든 초안·사유는 그대로 둔다(안 읽음으로만 뜸)
            const f = draftFields(ans); if (f.draft_text) f.draft_text = await helloTrim(thread, f.draft_text);   // #1109
            return f;
        }
        catch (e) {
            log.error('[문자] 초안 만들기 실패:', e.message); await bump();
            await pool.query(`UPDATE sms_messages SET ai_json = COALESCE(ai_json, '{}'::jsonb) || '{"staff_why":"ai_error"}'::jsonb WHERE id = $1`, [msg.id]).catch(() => { });   // #633 「봇 실패」 셈과 같은 자리
            return { draft_text: null, draft_kind: null, staff_why: 'ai_error' };
        }
    }
    const isDomestic = d => /^0\d{8,10}$/.test(String(d || ''));   // 국내 휴대폰·유선 꼴(0 으로 시작 · 9~11자리)
    async function refusedBefore(thread, msg) {
        try { return (await pool.query(`SELECT 1 FROM sms_messages WHERE thread_id = $1 AND id <> $2 AND direction = 'in' AND bucket = 'refuse' AND created_at > now() - interval '180 days' LIMIT 1`, [thread.id, msg.id || 0])).rowCount > 0; }
        catch (e) { return false; }
    }
    // 판정·답 — thread 는 이 글이 오기 전 상태 · msg 는 기록된 줄 · images 는 바이트 있는 사진만
    async function decideInbound(thread, msg, c, { bodyText, images }) {
        const digits = thread.phone_digits, hasImage = images.length > 0, bucket = msg.bucket;
        const patch = { last_in_at: msg.event_at, last_in_text: bodyText.slice(0, 300), has_image: thread.has_image || hasImage };
        const done = (action, extra) => Object.assign({ thread_id: thread.id, message_id: msg.id, bucket, action }, extra || {});
        // 되묻기(받는 분 성함) 뒤 답 — 🔴 가르기(무시·인사)보다 먼저: 「네 김영희요」가 인사로 버려지지 않게 · followup.js(워커3) · 60분 안 · 이 답 한 번은 쿨다운·하루 1번 검사에서 뺀다(되묻기 1회만 · 또 many 면 직원 몫)
        let askedName = null;
        const lateEvent = !!(msg.event_at && Date.now() - new Date(msg.event_at).getTime() > LATE_MS);
        if (thread.ask_kind === 'name') await setThread(thread.id, { ask_kind: null, ask_at: null });   // 어느 갈래든 비움(안 비우면 60분 안 다음 글도 이름으로 읽음)
        if (thread.ask_kind === 'name' && thread.status === 'bot_replied' && c.enabled && c.mode === 'auto' && !lateEvent && followup && typeof followup.expectName === 'function' && followup.expectName(thread)) {
            let parsed = null; try { parsed = followup.parseNameReply(bodyText); } catch (e) { log.error('[문자] 이름 답 읽기 실패(무시):', e.message); }
            if (parsed && parsed.name && parsed.sure !== false && lookupMod && typeof lookupMod.lookupByPhone === 'function') {
                askedName = parsed.name;
                try {
                    let r2 = await lookupMod.lookupByPhone(pool, digits, { days: c.lookup_days, recipientName: askedName });
                    if (r2 && r2.match === 'one' && typeof lookupMod.refreshOrder === 'function') { try { r2 = await lookupMod.refreshOrder(pool, r2, { maxBoxes: 3 }); } catch (_) { } }
                    if (r2 && r2.match === 'one' && r2.order) {
                        const hint2 = await orderHintOf(r2); if (hint2) Object.assign(patch, { order_hint: hint2.line || null, order_json: hint2 });
                        r2.order = Object.assign({}, r2.order, { option: r2.order.option_text || r2.order.option });
                        const prevQ = (await pool.query(`SELECT body, bucket FROM sms_messages WHERE thread_id = $1 AND direction = 'in' AND id < $2 ORDER BY id DESC LIMIT 1`, [thread.id, msg.id])).rows[0];   // 되묻기 전 원래 물음(「송장」 물음도 살게 · 원래 갈래 유지)
                        const ans2 = await composeAnswer(thread, Object.assign({}, msg, { bucket: (prevQ && prevQ.bucket) || 'ship_q', body: (prevQ && prevQ.body) || bodyText }), c, r2);
                        if (ans2 && ans2.text && !ans2.toStaff && ans2.kind !== 'ask' && ans2.auto_ok) return await queueBotAnswer(thread, msg, c, patch, ans2, { bypassCap: true, images });
                        if (ans2 && ans2.text && !ans2.toStaff && ans2.kind !== 'ask') {   // #650: 2차 답이 AI 글이면 초안으로
                            await setThread(thread.id, Object.assign(patch, { status: 'draft', draft_text: await helloTrim(thread, ans2.text), draft_kind: ans2.kind, staff_why: ans2.staff_flag || null }));
                            await notifyStaff(c, thread, `문자 · 끝 ${phoneTail(digits)} 봇 초안 확인`, staffBody({ text: bodyText, images, draft: ans2.text }));
                            return done('draft', { kind: ans2.kind, second: true });
                        }
                    }
                } catch (e) { log.error('[문자] 2차 조회 실패(무시):', e.message); }
            }
            // 이름을 못 읽었거나 여전히 여럿·없음 → 직원 몫
            await setThread(thread.id, Object.assign(patch, { status: 'staff_needed', draft_text: null, draft_kind: null, staff_why: 'ask_failed' }));
            await notifyStaff(c, thread, `문자 · 끝 ${phoneTail(digits)} 받는 분 확인 뒤에도 주문을 못 골랐어요`, staffBody({ text: bodyText, images }));
            return done('ask_to_staff', { name: askedName ? '있음' : '없음' });
        }
        // 무시 갈래(인증번호·광고·통신사) — 기록만 · 상태 ignored(이미 대화 중인 손님 글은 상태 유지)
        if (['otp', 'ad', 'carrier'].includes(bucket) && !['bot_replied', 'staff_needed', 'draft', 'cooldown', 'staff_replied'].includes(thread.status)) {
            const hide = bucket !== 'carrier' || !isDomestic(digits) || digits.length < 10;   // #650 B: 국내 번호에서 온 「안내문 꼴」 글은 답 없이 안 읽음으로만(상태 그대로 · 목록에서 숨기지 않는다)
            await setThread(thread.id, Object.assign(patch, hide ? { status: 'ignored' } : (thread.status === 'ignored' || thread.status === 'closed' ? { status: 'new' } : {}))); return done(hide ? 'ignored' : 'noop');
        }
        if (bucket === 'greeting' && thread.status !== 'new') { await setThread(thread.id, patch); return done('noop'); }
        // #649 ③ 「수신거부·그만 보내」 = 답·초안 없음 + 이 번호에는 봇이 다시 답하지 않는다(받은 글의 갈래 refuse 가 기억 · 180일) — 직원 화면에는 사유로 보인다
        if (bucket === 'refuse') {
            await setThread(thread.id, Object.assign(patch, { status: 'staff_needed', draft_text: null, draft_kind: null, staff_why: 'refuse' }));
            if (c.enabled) await notifyStaff(c, thread, `문자 · 끝 ${phoneTail(digits)} 수신거부·그만 보내 달라는 글이에요(봇 응대 끔)`, staffBody({ text: bodyText, images }));
            return done('refuse');
        }
        if (bucket !== 'greeting' && await refusedBefore(thread, msg)) {
            await setThread(thread.id, Object.assign(patch, { status: 'staff_needed', draft_text: null, draft_kind: null, staff_why: 'no_bot' }));
            if (c.enabled) await notifyStaff(c, thread, `문자 · 끝 ${phoneTail(digits)} 봇 응대를 끈 번호에서 글이 왔어요`, staffBody({ text: bodyText, images }));
            return done('no_bot');
        }
        // #649 ② 국내 꼴이 아닌 번호(+1 … 등)로는 봇이 절대 보내지 않는다 — 답·초안 없이 직원 몫
        if (!isDomestic(digits) && !['otp', 'ad', 'carrier'].includes(bucket)) {
            await setThread(thread.id, Object.assign(patch, { status: 'staff_needed', draft_text: null, draft_kind: null, staff_why: 'foreign_number' }));
            if (c.enabled) await notifyStaff(c, thread, `문자 · 끝 ${phoneTail(digits)} 해외·알 수 없는 번호의 글이에요(봇 답 안 함)`, staffBody({ text: bodyText, images }));
            return done('foreign');
        }
        // 직원 몫·직원 답변 상태(잠금)로 손님이 다시 보냄 → 봇 침묵 + 알림
        if (thread.status === 'staff_replied' || thread.status === 'staff_needed' || (thread.status === 'draft' && (!!thread.staff_why || !c.enabled || c.mode !== 'auto'))) {   // #650 D: 자동 모드에서 「초안만 대기 중(사유 없음)」은 잠금이 아니다 → 아래 보통 흐름으로(주문 손님의 배송 물음은 늘 자동)
            const d = await draftForGated(thread, msg, c, patch, { bodyText, images });   // #635: 잠금은 자동 발송만 막는다 · 초안은 이번 글로 새로
            const staffy = ['claim', 'photo', 'account', 'request', 'call', 'wrong'].includes(bucket) || hasImage;
            await setThread(thread.id, Object.assign(patch, { status: 'staff_needed' }, d || Object.assign({ draft_text: thread.status === 'draft' ? thread.draft_text : null }, staffy ? { staff_why: hasImage ? 'photo' : (bucket === 'wrong' ? 'wrong_number' : bucket) } : {})));   // record·꺼짐 = 종전(초안은 남기고 AI 안 부름)
            if (c.enabled) await notifyStaff(c, thread, `문자 · 끝 ${phoneTail(digits)} 손님이 다시 보냈어요`, staffBody({ text: bodyText, images, draft: d && d.draft_text ? d.draft_text : (thread.status === 'draft' ? thread.draft_text : null) }));
            return done('staff_again');
        }
        // 기록만(꺼짐 · record 모드) — 아무 것도 보내지 않음 · 알림은 클레임·사진만
        if (!c.enabled || c.mode === 'record') {
            const toStaff = ['claim', 'photo', 'account', 'request', 'call', 'wrong'].includes(bucket) || hasImage;   // #628 · #650
            await setThread(thread.id, Object.assign(patch, toStaff ? { status: 'staff_needed', staff_why: hasImage ? 'photo' : (bucket === 'wrong' ? 'wrong_number' : bucket) } : (thread.status === 'ignored' || thread.status === 'closed' ? { status: 'new', draft_text: null, draft_kind: null } : {})));   // #630: 끝난 대화에 손님이 다시 보내면 record 모드에서도 다시 떠야 한다
            if (toStaff && c.enabled) await notifyStaff(c, thread, `문자 · 끝 ${phoneTail(digits)} ${hasImage ? '사진' : '확인 필요'}`, staffBody({ text: bodyText, images }));
            return done('recorded');
        }
        // 뒤늦게 들어온 옛 사건(재시도·비행기 모드) → 답하지 않고 직원 몫
        if (lateEvent) {
            const dl = await draftForGated(thread, msg, c, patch, { bodyText, images }) || {};
            await setThread(thread.id, Object.assign(patch, { status: 'staff_needed' }, dl));
            await notifyStaff(c, thread, `문자 · 끝 ${phoneTail(digits)} 늦게 들어온 문자(봇 답 안 함)`, staffBody({ text: bodyText, images, draft: dl.draft_text }));
            return done('late_to_staff');
        }
        // 쿨다운 안 · 오늘 봇이 이미 답함(daily_cap) · 유예 중인 봇 답이 큐에 있음 → 직원 몫(대표 10/9 「30분 뒤 다시 온 것은 직원」 · 유예 75초 안 둘째 글도 같은 취급)
        const inCooldown = thread.cooldown_until && new Date(thread.cooldown_until).getTime() > Date.now();
        const pendingBot = (await pool.query(`SELECT 1 FROM sms_messages WHERE thread_id = $1 AND direction = 'out' AND sender = 'bot' AND state IN ('queued','sending') LIMIT 1`, [thread.id])).rowCount > 0;
        if (inCooldown || pendingBot || botCountToday(thread) >= c.daily_cap) {
            const dc = await draftForGated(thread, msg, c, patch, { bodyText, images }) || {};   // #635: 자동 발송만 막고 초안은 만든다
            await setThread(thread.id, Object.assign(patch, { status: 'staff_needed' }, dc));
            await notifyStaff(c, thread, `문자 · 끝 ${phoneTail(digits)} 봇 답 뒤 다시 왔어요`, staffBody({ text: bodyText, images, draft: dc.draft_text }));
            return done('cooldown_to_staff');
        }
        // #625: 같은 질문을 또 보냄(24시간 안 · 띄어쓰기·기호만 다름) = 봇 답이 안 통한 것 → 직원 몫(되풀이 답 금지)
        if (botCountToday(thread) > 0 && normQ(bodyText).length >= 2) {
            const prevIn = (await pool.query(`SELECT body FROM sms_messages WHERE thread_id = $1 AND direction = 'in' AND id < $2 AND created_at > now() - interval '24 hours' AND COALESCE(bucket,'other') NOT IN ('otp','ad','carrier','greeting','photo_pending') ORDER BY id DESC LIMIT 5`, [thread.id, msg.id])).rows;
            if (prevIn.some(r => normQ(r.body) === normQ(bodyText))) {
                const dr = await draftForGated(thread, msg, c, patch, { bodyText, images }) || {};
                await setThread(thread.id, Object.assign(patch, { status: 'staff_needed' }, dr));
                await notifyStaff(c, thread, `문자 · 끝 ${phoneTail(digits)} 같은 질문을 다시 보냈어요`, staffBody({ text: bodyText, images, draft: dr.draft_text }));
                return done('repeat_to_staff');
            }
        }
        // 번호로 주문 찾기 → 답 만들기
        const ans = await makeAnswer(thread, msg, c, patch, { bodyText, images });
        if (ans.why && ans.why.startsWith('ignore:')) { await setThread(thread.id, Object.assign(patch, { status: (thread.status === 'new' && ans.why !== 'ignore:greeting' && !(ans.why === 'ignore:carrier' && isDomestic(digits) && digits.length >= 10)) ? 'ignored' : thread.status })); return done(ans.why === 'ignore:greeting' ? 'noop' : 'ignored'); }   // #641: 인사·「잘 받았어요」는 답·초안 없이 안 읽음으로만(숨기지 않음)
        if (ans.toStaff || !ans.text) {
            await setThread(thread.id, Object.assign(patch, { status: 'staff_needed', draft_text: null, draft_kind: null, staff_why: ans.why || 'staff' }));
            await notifyStaff(c, thread, `문자 · 끝 ${phoneTail(digits)} 직원 답 필요${ans.why === 'no_draft' ? '' : '(' + labelWhy(ans.why) + ')'}`, staffBody({ text: bodyText, images, why: ans.staff_summary }));
            return done('to_staff', { why: ans.why });
        }
        // #650(대표 「고」 10/11 · 문자 최종 점검): 자동으로 나가도 되는 답(auto_ok)은 ①주문을 찾은 손님의 규칙 답 ②명백한 사기 전 물음의 AI 답 ③주문을 찾은 손님의 불만 고정 답 ④주문 여럿 되묻기 + 주문을 찾은 손님의 사진 답뿐 — 그 밖은 자동 모드에서도 초안만(직원이 [이대로 보내기])
        if (c.mode === 'draft' || !ans.auto_ok) {
            await setThread(thread.id, Object.assign(patch, { status: 'draft', draft_text: await helloTrim(thread, ans.text), draft_kind: ans.kind, staff_why: ans.staff_flag || (ans.promise ? 'ai_promise_draft' : null) }));   // #1065-b 약속 글 초안 = 카드 사유 칩 「약속 글 포함 · 확인」
            const what = (ans.staff_flag === 'order_not_found' ? '주문을 못 찾았어요 · 되묻기 초안 확인' : ans.staff_flag === 'claim' ? '불만 글 · 초안 확인' : '봇 초안 확인') + (ans.promise ? ' · 약속 글 포함 · 확인' : '');
            await notifyStaff(c, thread, `문자 · 끝 ${phoneTail(digits)} ${what}`, staffBody({ text: bodyText, images, draft: ans.text, why: ans.staff_summary }));
            return done('draft', { kind: ans.kind, held: c.mode !== 'draft' });
        }
        return await queueBotAnswer(thread, msg, c, patch, ans, { images });
    }
    // auto — 유예(hold_sec) 뒤 발송 큐에(그 사이 직원이 화면에서 답하면 취소) · 여러 통은 priority 9,8,7… 로 순서 보장(앱 기본 LIFO)
    //   되묻기(kind 'ask')면 thread.ask_kind='name' 을 적어 다음 글을 이름으로 읽는다(followup.js) · bypassCap = 되묻기 뒤 2차 답(상한에서 뺌 · bot_count 는 올림)
    async function queueBotAnswer(thread, msg, c, patch, ans, opts = {}) {
        const digits = thread.phone_digits, bucket = msg.bucket;
        if (!isDomestic(digits)) { await setThread(thread.id, Object.assign(patch, { status: 'staff_needed', draft_text: null, draft_kind: null, staff_why: 'foreign_number' })); return Object.assign({ thread_id: thread.id, message_id: msg.id, bucket, action: 'foreign' }); }   // 마지막 방어 — 봇은 국내 번호로만 보낸다
        const done = (action, extra) => Object.assign({ thread_id: thread.id, message_id: msg.id, bucket, action }, extra || {});
        const sendAfter = new Date(Date.now() + c.hold_sec * 1000);
        const pieces = splitForSms(ans.text, c.max_chars);
        let out = null;
        for (let i = 0; i < pieces.length; i++) {
            const m = await addMessage({ thread_id: thread.id, direction: 'out', kind: 'sms', body: pieces[i], sender: 'bot', state: 'queued', rule_kind: ans.rule_kind || ans.kind, priority: Math.max(0, 9 - i), ai_json: Object.assign({ why: ans.why, part: i + 1, parts: pieces.length, second: !!opts.bypassCap }, ans.used ? { used: ans.used } : {}), send_after: sendAfter });
            if (!out) out = m;
        }
        const ask = ans.kind === 'ask';
        await setThread(thread.id, Object.assign(patch, { status: 'bot_replied', draft_text: null, draft_kind: null, staff_why: ans.staff_flag || null, ask_kind: ask ? 'name' : null, ask_at: ask ? new Date() : null, cooldown_until: new Date(Date.now() + c.cooldown_min * 60000) }));
        await bumpBotCount(thread);   // 한 답에 1번(조각 수와 무관) · 큐에 넣는 순간 올려 유예 창에서도 상한이 먹게
        if (ask) await setThread(thread.id, { ask_count: (thread.ask_count || 0) + 1 });
        const nb = staffBody({ text: msg.body, images: opts.images, sent: ans.text, why: ans.staff_summary });   // #707-B: 손님 글 + 봇이 보낸 글(+ 사진 요약)
        if (ans.staff_flag === 'claim') await notifyStaff(c, thread, `문자 · 끝 ${phoneTail(digits)} 불만 글 — 봇이 ${ans.why === 'claim_reply' ? '사과·안내 답을 보냈어요' : '주문 확인을 여쭸어요'} · 이어받아 주세요`, nb, { force: true });   // #646
        if (ans.staff_flag === 'order_not_found') await notifyStaff(c, thread, `문자 · 끝 ${phoneTail(digits)} 주문을 못 찾았어요(봇이 성함·연락처를 여쭸어요)`, nb);   // #645
        if (ans.staff_summary) await notifyStaff(c, thread, `문자 · 끝 ${phoneTail(digits)} 봇이 답했어요(사진) · 이어받아 주세요`, nb, { force: true });   // 대표 📷 규칙: 사진 답 뒤 직원 푸시는 반드시
        return done('queued', { out_id: out.id, parts: pieces.length, kind: ans.kind, second: !!opts.bypassCap, send_after: sendAfter.toISOString() });
    }
    // mms:downloaded — 같은 번호의 최근 10분 안 「사진 받는 중」 줄에 사진·글을 붙이고 그 줄로 판정(없으면 새 수신으로)
    async function recordDownloaded(e) {
        const prev = e.digits ? (await pool.query(`SELECT m.*, t.phone_digits FROM sms_messages m JOIN sms_threads t ON t.id = m.thread_id
            WHERE t.phone_digits = $1 AND m.direction = 'in' AND m.kind = 'mms' AND m.bucket IN ('photo_pending','photo') AND m.event_at > now() - interval '15 minutes'
              AND NOT EXISTS (SELECT 1 FROM sms_images i WHERE i.message_id = m.id AND i.data IS NOT NULL) ORDER BY m.id DESC LIMIT 1`, [e.digits])).rows[0] : null;   // 5분 뒤 photo 로 바뀐 줄도 15분 안이면 같은 줄에(코드리뷰)
        const imgs = imageOnly(e.attachments);
        const bodyText = String(e.body || '').trim() || textParts(e.attachments).join('\n');
        if (!prev) {
            if (!e.digits) return { done: { skipped: 'no_phone' } };
            return recordInbound({ digits: e.digits, body: bodyText, kind: imgs.length ? 'mms' : 'sms', gateway_id: e.gateway_id, sim_number: e.sim_number, event_at: e.event_at, images: imgs, envelope_id: e.envelope_id });
        }
        const thread = (await pool.query(`SELECT * FROM sms_threads WHERE id = $1`, [prev.thread_id])).rows[0];
        const n = await saveImages(prev.id, imgs);
        if (n) await pool.query(`DELETE FROM sms_images WHERE message_id = $1 AND data IS NULL AND purged_at IS NULL`, [prev.id]);
        const bucket = await bucketSmart(bodyText, thread.phone_digits, n > 0, thread.status !== 'new' || !!thread.order_hint);
        await pool.query(`UPDATE sms_messages SET body = $2, bucket = $3, kind = $4, decided_at = NULL WHERE id = $1`, [prev.id, bodyText, bucket, n > 0 ? 'mms' : 'sms']);   // 사진이 붙었으니 다시 「판정 전」(집기 표시도 푼다)
        await pool.query(`UPDATE sms_messages SET deciding_at = NULL WHERE id = $1`, [prev.id]);
        const msg = Object.assign({}, prev, { body: bodyText, bucket, kind: n > 0 ? 'mms' : 'sms' });
        const rows = n ? (await pool.query(`SELECT content_type, data FROM sms_images WHERE message_id = $1 AND data IS NOT NULL ORDER BY id`, [prev.id])).rows.map(r => ({ contentType: r.content_type, data: r.data.toString('base64') })) : [];
        appNotifySoon(thread, bodyText, n, bucket, prev.id);   // #1062 사진 문자 = 사진이 붙은 이때 한 번(mms:received 메타 단계는 안 알림)
        return { thread, msg, bodyText, imgs: rows, extra: { attached: n } };
    }
    async function attachDownloaded(e) { return Object.assign({ ok: true, event: e.ev }, await decideRecorded(await recordDownloaded(e))); }
    // mms:received 뒤 mms:downloaded 가 5분 안 안 오면 「사진 못 받음」 → 직원 몫(삼성 메시지 자동 가져오기 꺼짐 등)
    async function pendingPhotoTick() {
        const rows = (await pool.query(`SELECT m.id, m.thread_id, t.phone_digits, t.status FROM sms_messages m JOIN sms_threads t ON t.id = m.thread_id
            WHERE m.direction = 'in' AND m.bucket = 'photo_pending' AND m.event_at < now() - interval '5 minutes' ${TICK_T} ORDER BY m.id LIMIT 20`)).rows;
        const c = await cfg();
        for (const r of rows) {
            await pool.query(`UPDATE sms_messages SET bucket = 'photo' WHERE id = $1`, [r.id]);
            await setThread(r.thread_id, { status: 'staff_needed', staff_why: 'photo' });
            await pool.query(`UPDATE sms_threads SET last_in_text = '(사진 · 파일을 못 받았어요)' WHERE id = $1 AND COALESCE(last_in_text, '') = ''`, [r.thread_id]);
            if (c.enabled) await notifyStaff(c, { id: r.thread_id }, `문자 · 끝 ${phoneTail(r.phone_digits)} 사진을 못 받았어요`, '폰 삼성 메시지에서 직접 확인해 주세요(MMS 자동 가져오기 설정)');
        }
        return rows.length;
    }
    const labelWhy = w => ({ no_draft: '직원 답 필요', claim: '불만·클레임', account: '계좌·입금 문의', photo: '사진', ai_to_staff: 'AI 판단', ai_skip: 'AI 답 없음', ai_error: 'AI 오류', ai_promise: 'AI 글에 약속 낱말', no_engine: '엔진 없음', request: '요청(주문·변경·취소)', call: '전화 요청', wrong_number: '잘못 온 문자라는 글', refuse: '수신거부·그만 보내', no_bot: '봇 응대 끔(수신거부)', foreign_number: '해외·알 수 없는 번호', order_not_found: '주문 못 찾음', order_not_found_ai: '주문 못 찾음(AI 초안)', ai_promise_draft: '약속 글 포함 · 확인', lookup_error: '주문 확인 실패', ai_assert: 'AI 글에 발송·도착 단정', ask_failed: '받는 분 확인 실패', send_failed: '보내지 못함', stuck: '처리 안 된 글', staff: '직원 확인', photo_not_fruit: '과일 사진 아님', photo_unclear: '사진 불명확', photo_ai_error: '사진 판독 실패', photo_too_big: '사진 한도 초과', photo_damage_low: '파손 의심(확신 낮음)', photo_leak: '사진 문구 검사',
        rule_reserve: '예약 상품', rule_trouble: '배송 이상', rule_not_received: '못 받았다는 글', rule_arrive_overdue: '도착 예정일 지남', rule_ship_overdue: '발송 예정일 지남',
        rule_new_order_pending: '새 주문 대기', rule_pre_no_paid_at: '결제 시각 모름', rule_memo_date: '배송메세지 날짜 요청', rule_staff: '직원 확인' }[w] || (w ? '직원 확인' : ''));

    // 사진 판독(워커5 모듈 · 톡톡과 같은 규칙: 직원이 30분 안에 답한 대화면 침묵 + 직원 요약만) — 손님 문구는 photo-reply 가 3벌에서 고름(숫자 없음)
    async function composePhotoAnswer(thread, msg, c, lookup, images, text) {
        try {
            const bufs = images.filter(im => im.data).map(im => ({ buf: Buffer.isBuffer(im.data) ? im.data : Buffer.from(String(im.data), 'base64'), contentType: im.contentType || 'image/jpeg' }));
            if (!bufs.length) return { text: null, toStaff: true, why: 'photo', staff_summary: '사진이 왔지만 파일을 받지 못했어요(메타만)' };
            const lastOrder = lookup && lookup.match === 'one' ? lookup.order : null;
            const j = await photoJudge.judge(bufs, { text, lastOrder, channel: 'sms' });
            const staffSummary = j && j.staff_summary ? j.staff_summary : '';
            if (!j || j.kind === 'error' || (j.raw && j.raw.error)) return { text: null, toStaff: true, why: (j && j.raw && j.raw.too_big) ? 'photo_too_big' : 'photo_ai_error', staff_summary: staffSummary || ((j && j.raw && j.raw.too_big) ? '사진이 커서 판독 못 함 · 직접 확인' : '사진 판독 실패(AI) · 직접 확인'), ai_json: j };   // 판독 실패에 「확인했어요」가 나가지 않게
            if (j.kind === 'not_fruit') return { text: null, toStaff: true, why: 'photo_not_fruit', staff_summary: staffSummary, ai_json: j };
            if (j.kind === 'damage' && j.confidence !== 'high') return { text: null, toStaff: true, why: 'photo_damage_low', staff_summary: staffSummary || '파손 의심(확신 낮음)', ai_json: j };   // 보상 문구는 확신 높을 때만
            // 🔴 대표 확정(10/10): 사진이 온 손님은 불만 상황 — 봇이 알아본 경우(damage·size 확신 높음)만 답하고 그 밖(other·unclear·size 낮음)은 되묻기 없이 직원 연결
            if (!((j.kind === 'damage' || j.kind === 'size') && j.confidence === 'high')) return { text: null, toStaff: true, why: 'photo_unclear', staff_summary: staffSummary || '사진 상황 불명확 · 직접 확인', ai_json: j };
            const reply = photoReply.reply(j, { channel: 'sms', lastOrder, prevOrder: lookup && lookup.prev ? lookup.prev : null });
            if (!reply) return { text: null, toStaff: true, why: 'photo_unclear', staff_summary: staffSummary, ai_json: j };
            if (typeof photoReply.leakCheck === 'function') { const leak = photoReply.leakCheck(reply); if (leak) return { text: null, toStaff: true, why: 'photo_leak', staff_summary: (staffSummary || '') + ' · 문구 검사: ' + leak, ai_json: j }; }   // 발송 직전 숫자·약속 안전망
            return { text: smsSafe(reply), kind: 'photo', toStaff: false, why: 'photo_' + j.kind, staff_summary: staffSummary || `사진 판독: ${j.kind}`, ai_json: j };
        } catch (e) { log.error('[문자] 사진 판독 실패:', e.message); return { text: null, toStaff: true, why: 'photo', staff_summary: '사진 판독 실패 · 직접 확인' }; }
    }

    // ── 보낸 문자 결과 · 직원 수동 발신 ──
    async function handleSent(ev) {   // ev = { gateway_id, digits, body, state:'sent'|'delivered'|'failed', reason, event_at, sim_number }
        const own = ev.gateway_id ? (await pool.query(`SELECT m.*, t.phone_digits FROM sms_messages m JOIN sms_threads t ON t.id = m.thread_id WHERE m.gateway_id = $1 AND m.direction = 'out' LIMIT 1`, [ev.gateway_id])).rows[0] : null;
        if (own) {
            if (ev.state === 'failed' && own.state === 'sending' && await aligoSend(own)) return { matched: 'own', message_id: own.id, state: 'sent', via: 'aligo' };   // #1566 폰이 못 보냈다고 알려 옴 = 알리고로
            const f = ev.state === 'delivered' ? { state: 'delivered', delivered_at: ev.event_at || new Date() }
                : ev.state === 'failed' ? { state: 'failed', fail_reason: String(ev.reason || '').slice(0, 200) }
                    : { state: 'sent', sent_at: ev.event_at || new Date() };
            const keys = Object.keys(f);
            await pool.query(`UPDATE sms_messages SET ${keys.map((k, i) => `${k} = $${i + 2}`).join(', ')} WHERE id = $1 AND NOT (state = 'delivered' AND $${keys.length + 2} <> 'delivered')`, [own.id, ...keys.map(k => f[k]), f.state]);   // 조각마다 delivered 가 먼저 올 수 있음 → 되돌리지 않음
            await setThread(own.thread_id, { last_out_state: f.state }).catch(() => { });
            if (ev.state === 'failed') {
                const c = await cfg();
                await setThread(own.thread_id, { status: 'staff_needed', staff_why: 'send_failed' });
                await notifyStaff(c, { id: own.thread_id }, `문자 · 끝 ${phoneTail(own.phone_digits)} 발송 실패`, await staffBodyOf(own.thread_id, { sent: own.body, why: ev.reason ? `발송 실패: ${String(ev.reason).slice(0, 200)}` : '발송 실패' }), { force: true });
            }
            return { matched: 'own', message_id: own.id, state: f.state };
        }
        // 우리가 보낸 id 가 아님 = 전달 앱의 다른 발신(대시보드·다른 클라이언트 · 또는 재시작 사이 우리 글) — 🔴 직원이 삼성 메시지에서 손으로 보낸 글은 여기로 안 온다(앱이 안 올림 · 워커2 소스 확인)
        //    안전한 쪽 = 기록 + 그 대화의 봇 큐 취소 + 잠금(staff_replied). sms:sent payload 엔 글이 없어 본문은 안내문으로.
        if (!ev.digits) return { matched: 'none' };
        const thread = await threadFor(ev.digits);
        const dup = ev.gateway_id ? (await pool.query(`SELECT id FROM sms_messages WHERE gateway_id = $1 LIMIT 1`, [ev.gateway_id])).rows[0] : null;
        if (dup) { if (ev.state === 'delivered') await pool.query(`UPDATE sms_messages SET state = 'delivered', delivered_at = COALESCE($2, now()) WHERE id = $1`, [dup.id, ev.event_at || null]); return { matched: 'staff_dup', message_id: dup.id }; }
        const bodyText = String(ev.body || '').trim() || '(전달 앱이 보낸 글 · 내용 없음)';
        const m = await addMessage({ thread_id: thread.id, direction: 'out', kind: 'sms', body: bodyText, sender: 'gateway_other', state: ev.state === 'failed' ? 'failed' : 'sent', gateway_id: ev.gateway_id || null, sim_number: ev.sim_number, event_at: ev.event_at });
        const cancelled = await cancelPending(thread.id, 'gateway_other');
        await setThread(thread.id, { status: ev.state === 'failed' ? 'staff_needed' : 'staff_replied', last_out_at: m.event_at, last_out_text: bodyText.slice(0, 300), handled_at: new Date(), staff_name: '전달 앱', draft_text: null, draft_kind: null, ask_kind: null, ask_at: null, staff_why: ev.state === 'failed' ? 'send_failed' : null, ...(ev.state === 'failed' ? {} : { staff_read_at: SQL_NOW }) });   // #1453 회사폰·전달 앱에서 나간 답도 「답함」 = 안 읽음 없어짐(실패는 그대로)
        return { matched: 'gateway_other', message_id: m.id, cancelled };
    }
    async function cancelPending(threadId, by) {
        const r = await pool.query(`UPDATE sms_messages SET state = 'cancelled', fail_reason = $2 WHERE thread_id = $1 AND direction = 'out' AND state = 'queued' RETURNING id`, [threadId, 'cancelled:' + by]);
        return r.rowCount || 0;
    }

    // ── 보내기 큐(10초마다 · 한 번에 최대 5건 · 시간당 상한) ──
    const gwEnv = () => ({ user: process.env.SMSGATE_USER || process.env.SMSGATE_LOGIN, pass: process.env.SMSGATE_PASS || process.env.SMSGATE_PASSWORD, base: (process.env.SMSGATE_API_BASE || process.env.SMSGATE_API || 'https://api.sms-gate.app/3rdparty/v1').replace(/\/$/, '') });
    const toE164 = digits => digits.startsWith('0') ? '+82' + digits.slice(1) : '+' + digits;
    async function gwFetch(path, opts = {}) {
        const { user, pass, base } = gwEnv();
        if (!user || !pass) throw new Error('SMSGATE_USER/PASS 없음');
        const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), 20000);
        try {
            const res = await fetch(base + path, Object.assign({ signal: ctrl.signal }, opts, { headers: Object.assign({ 'content-type': 'application/json', authorization: 'Basic ' + Buffer.from(user + ':' + pass).toString('base64') }, opts.headers || {}) }));
            const txt = await res.text(); let j = {}; try { j = txt ? JSON.parse(txt) : {}; } catch (_) { j = { raw: txt.slice(0, 200) }; }
            return { status: res.status, ok: res.ok, json: j };
        } finally { clearTimeout(t); }
    }
    // #1566(대표 12/30 「문자 앱 실패 시 알리고로 보내고 밑에 표시」 · 발단 = SMSGate 클라우드 장애) 문자 앱으로 못 나간 글은 알리고(이미 있는 문자 발신 함수 deps.sendLms · 발신번호 = 회사폰)로 같은 글을 보낸다 — 서비스가 돌아오면 손댈 것 없이 종전 길
    //   🔴 중복 0: 줄을 먼저 집고(aligo_try) 보냄 · 「나갔는지 모름」 줄은 요청에 실린 유효 시간(ttl)이 지나 폰이 더는 안 보내게 된 뒤에만(sweepStuck ③) · 그 사이 폰의 「보냄」 신호가 오면 알리고 0
    const GW_UNREACHED = new Set([521, 522, 523, 525, 526, 530]);   // 앞단(클라우드플레어)이 원 서버와 연결을 못 맺음
    const GW_WAIT_MARGIN_SEC = 60;   // #1568 「확인 중」 줄 = 유효 시간(ttl_sec) + 이 여유 뒤에 알리고로(폰의 「보냄」 신호가 늦게 오는 틈)
    async function aligoSend(m) {   // m = { id, thread_id, body, phone_digits } · true = 알리고로 나감(또는 이미 다른 길로 끝남) · false = 못 보냄(부른 쪽이 「보내지 못함」 처리)
        if (typeof deps.sendLms !== 'function' || (isTestDigits(m.phone_digits) && !deps.testMode)) return false;
        const got = await pool.query(`UPDATE sms_messages SET fail_reason = 'aligo_try' WHERE id = $1 AND state = 'sending' AND fail_reason IS DISTINCT FROM 'aligo_try' RETURNING id`, [m.id]);   // 한 번만 집힘(두 틱·두 인스턴스가 겹쳐도 알리고 1통)
        if (!got.rowCount) return true;
        let r = null;
        try { r = await deps.sendLms({ receiver: m.phone_digits, subject: '제주아꼼이네', message: m.body }); }
        catch (e) { log.error('[문자] 알리고 대체 발신 응답 없음:', e.message); await sendFailed(await cfg(), m, 'aligo_unknown'); return true; }   // 응답이 끊김 = 알리고가 받았을 수도 있음 → 화면 「알리고로 나갔는지 확인 필요」(직원이 손님 대화를 본 뒤 판단)
        if (!r || r.mode !== 'real' || r.status !== 'sent') return false;
        await pool.query(`UPDATE sms_messages SET state = 'sent', sent_at = now(), fail_reason = 'via_aligo' WHERE id = $1`, [m.id]);
        await setThread(m.thread_id, { last_out_at: new Date(), last_out_text: String(m.body || '').slice(0, 300), last_out_state: 'sent' });
        try { await writeAudit({ action: 'create', targetType: 'sms_via_aligo', targetId: m.id, changes: { after: { thread: m.thread_id, bytes: byteLen(m.body) } }, source: 'sms', actor: { id: null, name: '문자 대체 발신(자동)' } }); } catch (e) { /* 기록 실패는 발신과 무관 */ }
        return true;
    }
    async function sendFailed(c, m, reason) {   // 「보내지 못함」 + 직원 몫(발송 틱·유효 시간 뒤 정리가 같이 씀)
        await pool.query(`UPDATE sms_messages SET state = 'failed', fail_reason = $2 WHERE id = $1`, [m.id, String(reason).replace(/\+?82\s?1\d[\d\s-]{7,}|01\d[\d\s-]{7,}/g, '[번호]').slice(0, 200)]);
        await setThread(m.thread_id, { status: 'staff_needed', last_out_state: 'failed', staff_why: 'send_failed' });   // #676 사유도 적는다 — 사유가 비면 미처리(#664 OPEN_SQL)에 안 떠서 발송 실패가 창에서 안 보였음
        await notifyStaff(c, { id: m.thread_id }, `문자 · 끝 ${phoneTail(m.phone_digits)} 발송 실패`, await staffBodyOf(m.thread_id, { sent: m.body, why: '발송 실패(폰 앱이 받지 못함)' }), { force: true });
    }
    // 보내기: id 는 우리가 정해 보낸다(같은 id 재전송은 409 → 중복 발송 방지) · ttl 지나면 폰이 안 보냄(꺼졌다 켜질 때 옛 답 방지) · priority 0(앱 상한 적용)
    async function gatewaySend(digits, text, ourId, ttlSec, priority) {
        const id = ourId || crypto.randomUUID();
        const body = JSON.stringify({ id, textMessage: { text }, phoneNumbers: [toE164(digits)], ttl: ttlSec || DEFAULT_CFG.ttl_sec, priority: Math.min(99, Math.max(0, Number(priority) || 0)) });   // 100 미만 = 앱 상한 적용
        // #1566 실패는 둘로 가름(e.gwFail) — 'sure' = 게이트에 닿지 않았거나 게이트가 거절(나갔을 수 없음 → 바로 알리고) · 'unknown' = 닿았을 수도 있음(시간 초과·응답 끊김·그 밖 5xx → 유효 시간 뒤에 알리고)
        let r;
        try { r = await gwFetch('/messages', { method: 'POST', body }); }
        catch (e) { e.gwFail = !/fetch failed|aborted|socket|terminated/i.test(String(e && e.message)) || /ECONNREFUSED|ENOTFOUND|EAI_AGAIN|UND_ERR_CONNECT_TIMEOUT/.test(String((e.cause && e.cause.code) || '')) ? 'sure' : 'unknown'; throw e; }
        if (r.status === 409) return { id, dup: true, raw: r.json };
        if (!r.ok) { const e = new Error(`gateway ${r.status} ${JSON.stringify(r.json).slice(0, 200)}`); e.gwFail = r.status < 500 || GW_UNREACHED.has(r.status) ? 'sure' : 'unknown'; throw e; }
        return { id: r.json.id || id, raw: r.json };
    }
    // webhook 등록(cloud API · 이벤트당 1개 · 앱 화면에선 못 함) — 총괄이 배포 뒤 1회 · 관리자 라우트
    async function registerWebhooks(urlBase) {
        const url = (urlBase || process.env.SMS_PUBLIC_URL || 'https://jeju-acom-company.onrender.com').replace(/\/$/, '') + '/api/sms/webhook';
        const have = await gwFetch('/webhooks');
        if (!have.ok) return { url, error: 'list ' + have.status, detail: JSON.stringify(have.json).slice(0, 200), hint: have.status === 401 ? 'SMSGATE_USER/PASS 확인' : undefined };
        const list = Array.isArray(have.json) ? have.json : [];
        const out = [];
        for (const event of WEBHOOK_EVENTS) {
            const exists = list.find(w => w && w.event === event && w.url === url);
            if (exists) { out.push({ event, status: 'exists', id: exists.id }); continue; }
            const r = await gwFetch('/webhooks', { method: 'POST', body: JSON.stringify({ id: 'akkome-' + event.replace(/[^a-z]/g, '-'), url, event }) });
            out.push({ event, status: r.ok ? 'created' : 'error', code: r.status, detail: r.ok ? undefined : JSON.stringify(r.json).slice(0, 120) });
        }
        return { url, before: list.length, result: out };
    }
    // 멈춘 줄 정리(sendTick 머리 · watchTick) — 재시작·폰 꺼짐·처리 중 죽음 뒤에도 손님 글이 조용히 사라지지 않게
    // 시험 번호(0999…) 줄은 실서버가 집지 않는다 — verify-610-server 가 실DB 에 만든 큐를 실서버 sendTick·정리가 가로채 가짜 게이트웨이 판정이 어긋나던 것(10/10 실측 · 폰 연동 켠 뒤). 검증은 deps.testMode 로 켜서 자기 줄을 집는다.
    async function sweepStuck() {
        const c = await cfg(); const out = {};
        // ① 보낼 시각이 15분 넘게 지난 queued(꺼 둔 사이 쌓인 큐) → 취소 + 직원 몫(며칠 뒤 켰을 때 옛 답이 나가지 않게)
        const stale = await pool.query(`UPDATE sms_messages SET state = 'cancelled', fail_reason = 'cancelled:stale' WHERE direction = 'out' AND state = 'queued' AND send_after < now() - interval '15 minutes' ${TICK_M} RETURNING thread_id`);
        for (const r of stale.rows) await setThread(r.thread_id, { status: 'staff_needed', staff_why: 'send_failed' });
        out.stale = stale.rowCount || 0;
        // ② 202 를 못 받고 죽은 sending(sent_at 없음 · 2분) → 같은 gateway_id 로 다시 queued(게이트웨이 409 = 이미 들어간 것)
        const re = await pool.query(`UPDATE sms_messages SET state = 'queued' WHERE direction = 'out' AND state = 'sending' AND sent_at IS NULL AND created_at < now() - interval '2 minutes' ${TICK_M} RETURNING id`);
        out.requeued = re.rowCount || 0;
        // ③-가 #1566 「나갔는지 모름」(gw_wait) 줄 = 유효 시간 + 여유(GW_WAIT_MARGIN_SEC)가 지나도 폰의 「보냄」 신호가 없음(= 폰은 이제 안 보냄) → 알리고로 · 그것도 안 되면 보내지 못함
        const wait = await pool.query(`SELECT m.id, m.thread_id, m.body, t.phone_digits FROM sms_messages m JOIN sms_threads t ON t.id = m.thread_id WHERE m.direction = 'out' AND m.state = 'sending' AND m.fail_reason = 'gw_wait' AND m.sent_at < now() - make_interval(secs => $1::int) ORDER BY m.id LIMIT 20`, [c.ttl_sec + GW_WAIT_MARGIN_SEC]);
        for (const m of wait.rows) { if (isTestDigits(m.phone_digits) !== !!deps.testMode) continue; if (!(await aligoSend(m))) await sendFailed(c, m, 'no_result'); }
        out.aligo_wait = wait.rowCount || 0;
        // ③ 202 뒤 ttl+10분이 지나도 sms:sent/failed 가 안 옴 → 보내지 못함으로 + 직원 몫
        const lost = await pool.query(`UPDATE sms_messages SET state = 'failed', fail_reason = 'no_result' WHERE direction = 'out' AND state = 'sending' AND sent_at IS NOT NULL AND sent_at < now() - make_interval(secs => $1::int) ${TICK_M} RETURNING thread_id, id`, [c.ttl_sec + 600]);
        for (const r of lost.rows) { await setThread(r.thread_id, { status: 'staff_needed', last_out_state: 'failed', staff_why: 'send_failed' }); if (c.enabled) await notifyStaff(c, { id: r.thread_id }, '문자 · 보낸 결과가 안 와요(폰 꺼짐?)', await staffBodyOf(r.thread_id, { why: '보낸 결과가 안 옴(폰 꺼짐?)' })); }
        out.no_result = lost.rowCount || 0;
        // ⑤ 직원이 답한 뒤(staff_replied) staff_lock_hours 지나면 저절로 「끝남」 — 끝내기를 안 눌러도 다음 문자부터 봇이 다시 답함(대표 확정 10/10 · 「직원 몫」(staff_needed · 아직 아무도 안 답함)은 그대로)
        if (c.staff_lock_hours > 0) {
            const rel = await pool.query(`UPDATE sms_threads SET status = 'closed', staff_why = NULL WHERE status = 'staff_replied' AND COALESCE(handled_at, updated_at) < now() - make_interval(hours => $1::int) ${TICK_P} RETURNING id`, [c.staff_lock_hours]);
            out.auto_closed = rel.rowCount || 0;
        }
        // #625(대표 「고」 10/10): 직원 몫(staff_needed · 아무도 안 답함)도 손님 마지막 글 뒤 staff_open_hours 지나면 저절로 끝남 — [처리함]을 안 눌러도 봇이 영영 침묵하지 않게(직원은 폰에서 답하는 구조)
        //   #1109 staff_why 'no_draft'(자동 AI 초안 꺼짐으로 초안 없이 직원 몫) 는 저절로 닫지 않는다 — 밤 문자가 새벽에 닫혀 미처리에서 빠지지 않게(#1050 꼴) · 다른 사유는 종전
        if (c.staff_open_hours > 0) {
            const rel2 = await pool.query(`UPDATE sms_threads SET status = 'closed', staff_why = NULL WHERE status = 'staff_needed' AND staff_why IS DISTINCT FROM 'no_draft' AND COALESCE(last_in_at, updated_at) < now() - make_interval(hours => $1::int) ${TICK_P} RETURNING id`, [c.staff_open_hours]);
            out.auto_closed_open = rel2.rowCount || 0;
        }
        // #695(대표 10/14 15:2x): 「초안만 남은 대화」(status draft · 사유 없음 · 초안 있음 = 자동 모드에서 자동 발송 5갈래 밖이라 사람이 보내야 하는 AI 초안)는 손님 마지막 글 뒤
        //   draft_open_hours(기본 1시간 · 0 = 안 닫음) 지나면 저절로 끝남 — 사유 있는 draft(잠금)·staff_needed 는 위 6시간 규칙 그대로 · 큐 대기 봇 답(bot_replied)은 대상 아님.
        //   초안 글은 done_json.draft_text 에 남긴다(auto 'draft_timeout' · 화면 [처리함] 되돌리기는 staff_replied 만이라 안 걸림 · 다시 열려면 손님 새 글 또는 직원 [새 문자]).
        //   🔴 모드가 draft(모든 봇 답 = 초안)일 때는 모든 봇 초안이 이 갈래에 걸려 1시간 뒤 닫힌다 — draft 모드로 바꿀 때 draft_open_hours 를 늘리거나 0 으로.
        if (c.draft_open_hours > 0) {
            const rel3 = await pool.query(`UPDATE sms_threads SET status = 'closed', done_json = jsonb_build_object('auto', 'draft_timeout', 'draft_text', draft_text, 'draft_kind', draft_kind, 'at', now()), draft_text = NULL, draft_kind = NULL
                WHERE status = 'draft' AND staff_why IS NULL AND draft_text IS NOT NULL AND COALESCE(last_in_at, updated_at) < now() - make_interval(hours => $1::int) ${TICK_P} RETURNING id`, [c.draft_open_hours]);
            out.auto_closed_draft = rel3.rowCount || 0;
            if (rel3.rowCount) log.log('[문자] 초안 자동 종료(' + c.draft_open_hours + '시간 · 사람이 안 보낸 초안):', rel3.rows.map(r => r.id).join(','));
        }
        // ⑥(#652) 적었는데 판정 전에 죽은 글 → 다시 판정(새 번호·기존 대화 모두). 아래 ④는 그래도 남은 것의 마지막 그물
        try { out.redecided = await redecideTick(); } catch (e) { log.error('[문자] 다시 판정 실패(무시):', e.message); out.redecided = 0; }
        // ④ 받은 글은 있는데 판정 전에 죽어 status new 로 남은 대화(2분) → 직원 몫
        if (c.enabled && c.mode !== 'record') {   // record 모드는 new 가 정상 종착(워커2 ops 검증)
            const stuck = await pool.query(`UPDATE sms_threads t SET status = 'staff_needed', staff_why = COALESCE(t.staff_why, 'stuck') WHERE t.status = 'new' AND t.last_in_at IS NOT NULL AND t.last_in_at < now() - interval '2 minutes'
                AND EXISTS (SELECT 1 FROM sms_messages m WHERE m.thread_id = t.id AND m.direction = 'in' AND COALESCE(m.bucket, 'other') NOT IN ('otp','ad','carrier','greeting','photo_pending') AND m.created_at < now() - interval '2 minutes')
                AND NOT EXISTS (SELECT 1 FROM sms_messages m WHERE m.thread_id = t.id AND m.direction = 'out') AND t.created_at > now() - interval '1 day' ${TICK_T} RETURNING id`);   // #648: 검증이 옛 시각으로 넣은 시험 대화를 라이브가 집어 「처리되지 않은 글」 헛알림을 보냈음
            for (const r of stuck.rows) await notifyStaff(c, { id: r.id }, '문자 · 처리되지 않은 글이 있어요', await staffBodyOf(r.id, { sent: null }));
            out.stuck_new = stuck.rowCount || 0;
        }
        return out;
    }
    let _sendBusy = false, _capAlertAt = 0;
    async function sendTick() {
        if (_sendBusy) return null; _sendBusy = true;
        try {
            const c = await cfg();
            if (!c.enabled) return null;
            try { await sweepStuck(); } catch (e) { log.error('[문자] 멈춘 줄 정리 실패(무시):', e.message); }
            // 시간당 상한은 봇 답에만(직원 답이 막히지 않게) · 걸리면 텔레그램 1시간 1회
            const hourN = (await pool.query(`SELECT count(*)::int AS n FROM sms_messages WHERE direction = 'out' AND sender = 'bot' AND state IN ('sent','delivered','sending') AND sent_at > now() - interval '1 hour' ${TICK_M}`)).rows[0].n;
            const botCapHit = hourN >= c.hourly_send_cap;
            if (botCapHit && Date.now() - _capAlertAt > 3600e3) { _capAlertAt = Date.now(); if (notifyTelegram) await notifyTelegram(`⚠️ 회사폰 문자 봇 답이 시간당 상한(${c.hourly_send_cap})에 걸렸어요 — 봇 답은 멈추고 직원 답만 나가요`); }
            const rows = (await pool.query(`SELECT m.*, t.phone_digits, t.status AS thread_status FROM sms_messages m JOIN sms_threads t ON t.id = m.thread_id
                WHERE m.direction = 'out' AND m.state = 'queued' AND (m.send_after IS NULL OR m.send_after <= now()) ${botCapHit ? "AND m.sender <> 'bot'" : ''} ${TICK_T} ORDER BY m.priority DESC, m.id LIMIT 5`)).rows;
            const out = [];
            for (const m of rows) {
                // 유예 사이에 직원이 답했으면(상태 바뀜) 취소
                if (m.sender === 'bot' && ['staff_replied', 'staff_needed', 'closed'].includes(m.thread_status)) { await pool.query(`UPDATE sms_messages SET state = 'cancelled', fail_reason = $2 WHERE id = $1 AND state = 'queued'`, [m.id, m.thread_status === 'staff_needed' ? 'cancelled:handover' : 'cancelled:staff']); out.push({ id: m.id, cancelled: true }); continue; }   // #675 staff_needed = 직원이 답한 것이 아니라 사람 몫으로 넘어간 것(유예 중 손님이 이어서 보냄 등)
                // 🔴 원자적으로 집기(두 인스턴스·직원 답과 겹침 방지) · id 는 줄 번호로 고정(겹쳐도 게이트웨이 409)
                const ourId = m.gateway_id || ('akk-' + m.id + '-' + crypto.createHash('sha1').update(String(m.created_at || m.id)).digest('hex').slice(0, 8));
                const got = await pool.query(`UPDATE sms_messages SET state = 'sending', gateway_id = $2 WHERE id = $1 AND state = 'queued' RETURNING id`, [m.id, ourId]);
                if (!got.rowCount) { out.push({ id: m.id, skipped: 'taken' }); continue; }
                try {
                    const r = await (deps.gatewaySend || gatewaySend)(m.phone_digits, m.body, ourId, c.ttl_sec, m.priority || 0);   // 검증은 deps.gatewaySend 로 가짜 발송
                    // 202 = 대기열에 들어감(Pending) → 'sending' 유지 · 실제 'sent' 는 sms:sent webhook 이 적는다(화면엔 「보내는 중」) · 쿨다운·bot_count 는 큐에 넣을 때 이미 올림
                    await pool.query(`UPDATE sms_messages SET sent_at = now() WHERE id = $1`, [m.id]);
                    await setThread(m.thread_id, { last_out_at: new Date(), last_out_text: String(m.body || '').slice(0, 300), last_out_state: 'sending' });
                    out.push({ id: m.id, sent: true, gateway_id: r.id });
                } catch (e) {
                    if (e && e.gwFail === 'unknown') {   // #1566 나갔는지 모름 = 「보내는 중」으로 두고 표식만(gw_wait) — 폰의 「보냄」 신호가 오면 그대로 끝 · 유효 시간이 지나도 없으면 sweepStuck ③ 이 알리고로
                        await pool.query(`UPDATE sms_messages SET state = 'sending', sent_at = now(), fail_reason = 'gw_wait' WHERE id = $1 AND state IN ('sending', 'queued')`, [m.id]);
                        await setThread(m.thread_id, { last_out_at: new Date(), last_out_text: String(m.body || '').slice(0, 300), last_out_state: 'sending' });
                        out.push({ id: m.id, waiting: e.message }); continue;
                    }
                    if (e && e.gwFail === 'sure' && await aligoSend(m)) { out.push({ id: m.id, sent: true, via: 'aligo' }); continue; }
                    await sendFailed(c, m, e.message);
                    out.push({ id: m.id, failed: e.message });
                }
            }
            return out;
        } catch (e) { log.error('[문자] 보내기 틱 오류:', e.message); return { error: e.message }; }
        finally { _sendBusy = false; }
    }

    // ── 끊김 감시(system:ping 이 ping_alert_hours 넘게 없으면 텔레그램 1회 · 돌아오면 복구 1회) · 사진 보관 정리(03:50 · db_retention.enabled 일 때만) ──
    let _pingAlerted = false, _purgeDay = '';
    async function watchTick() {
        try {
            const c = await cfg();
            try { await pendingPhotoTick(); } catch (e) { log.error('[문자] 사진 대기 정리 실패(무시):', e.message); }
            // 발송 전 주문 짧은 보관(sms/preorders.js · 워커4) — 설정 preorders === true 일 때만 · preorders_interval_min(기본 60)분에 1회 · 네이버 자동수집·중간발주 조회와 겹치지 않게 시각 기록
            const rawCfg = (await naverCfgGet('sms_gateway')) || {};
            if (preorders && typeof preorders.collect === 'function' && rawCfg.preorders === true) {
                const lastP = (await naverCfgGet('sms_preorders_last')) || {};
                const kh = new Date(Date.now() + 9 * 3600e3).getUTCHours();   // 한국 01~07시는 쉼(04:30 스냅샷 · 05:10 자사몰 점검과 겹침 방지)
                const pIv = (n => (Number.isFinite(n) && n >= 10 && n <= 180 ? n : 60))(Math.floor(Number(rawCfg.preorders_interval_min)));   // #864 간격(분) = 설정 preorders_interval_min(10~180 · 그 밖·없음 = 60)
                if (!_rfBusy && !channelBusy() && !(kh >= 1 && kh < 7) && (!lastP.at || Date.now() - new Date(lastP.at).getTime() > pIv * 60000)) {   // #665 즉시 조회가 도는 중이면 다음 틱에
                    await naverCfgSet('sms_preorders_last', Object.assign(lastP, { at: new Date().toISOString(), running: true }));
                    try { const r = await preorders.collect({ pool, fetchNaver: deps.fetchNaver, fetchCoupang: deps.fetchCoupang, fetchCafe24: deps.fetchCafe24, log }); await naverCfgSet('sms_preorders_last', { at: new Date().toISOString(), running: false, result: r }); log.log('[문자] 발송 전 주문 수집', JSON.stringify(r).slice(0, 200)); }
                    catch (e) { await naverCfgSet('sms_preorders_last', { at: new Date().toISOString(), running: false, error: String(e.message).slice(0, 200) }); log.error('[문자] 발송 전 주문 수집 실패:', e.message); }
                }
            }
            if (c.enabled) {
                const st = (await naverCfgGet('sms_gateway_state')) || {};
                const last = Math.max(st.last_ping_at ? new Date(st.last_ping_at).getTime() : 0, st.last_event_at ? new Date(st.last_event_at).getTime() : 0);
                const dead = !!last && Date.now() - last > c.ping_alert_hours * 3600e3;   // 한 번도 신호가 없었으면(켠 직후) 끊김으로 보지 않음
                if (dead && !_pingAlerted && !st.alerted) { _pingAlerted = true; await stateMerge({ alerted: true, alerted_at: new Date().toISOString() }); if (notifyTelegram) await notifyTelegram(`📵 회사폰 문자 앱 신호가 ${c.ping_alert_hours}시간 넘게 없어요 — 폰·앱·채팅+ 설정을 확인해 주세요`); }
                if (!dead && last && (st.alerted || _pingAlerted)) { _pingAlerted = false; await stateMerge({ alerted: false }); if (notifyTelegram) await notifyTelegram('✅ 회사폰 문자 앱 신호 복구'); }
                try { await sweepStuck(); } catch (e) { log.error('[문자] 멈춘 줄 정리 실패(무시):', e.message); }
            }
            const k = new Date(Date.now() + 9 * 3600e3), today = k.toISOString().slice(0, 10), hhmm = String(k.getUTCHours()).padStart(2, '0') + ':' + String(k.getUTCMinutes()).padStart(2, '0');
            if (hhmm >= '03:50' && _purgeDay !== today) {
                const r = await retentionRun();
                if (!r.error) _purgeDay = today;   // 실패하면 다음 틱에 다시
            }
        } catch (e) { log.error('[문자] 감시 틱 오류:', e.message); }
    }
    // 보관 정리 본체(매일 03:50 · db_retention.enabled 가 true 일 때만) — 사진 비움(30일) · 발송 전 주문 7일 · 셀프 조회 시도 표 1일 ·
    //   🔴 송장 표(delivery_shipments) 60일 삭제는 **건수만 세고**(sms_retention_last) 설정 sms_gateway.purge_shipments === true 일 때만 실제로 지운다(작업 규칙 「물리삭제 금지 · 건수 보고 뒤 대표 「고」」 · 대표 결정 ③「60일 보관」은 켜는 근거)
    async function retentionRun() {
        try {
            const c = await cfg(); const raw = (await naverCfgGet('sms_gateway')) || {};
            const scPurge0 = (selfcheckApi && typeof selfcheckApi.purge === 'function') ? selfcheckApi.purge : (selfcheck && typeof selfcheck.purge === 'function' ? selfcheck.purge : null);
            if (scPurge0) { try { await scPurge0(pool); } catch (e) { log.error('[문자] 셀프 조회 시도 표 정리 실패(무시):', e.message); } }   // 시도 기록(해시)은 보관 정리 스위치와 무관하게 하루 지난 것 정리
            const ret = await naverCfgGet('db_retention');
            if (!(ret && ret.enabled === true)) return { skipped: 'db_retention_off' };
            const r = await pool.query(`UPDATE sms_images SET data = NULL, purged_at = now() WHERE purged_at IS NULL AND data IS NOT NULL AND created_at < now() - make_interval(days => $1::int) ${deps.testMode ? "AND message_id IN (SELECT m.id FROM sms_messages m JOIN sms_threads t ON t.id = m.thread_id WHERE t.phone_digits LIKE '0999%')" : ''}`, [c.image_days]);
            let pre = 0, hits = 0;
            if (preorders && typeof preorders.purge === 'function') { try { pre = (await preorders.purge(pool, 7)) || 0; } catch (e) { log.error('[문자] 발송 전 주문 정리 실패(무시):', e.message); } }
            const scPurge = (selfcheckApi && typeof selfcheckApi.purge === 'function') ? selfcheckApi.purge : (selfcheck && typeof selfcheck.purge === 'function' ? selfcheck.purge : null);
            if (scPurge) { try { hits = (await scPurge(pool)) || 0; } catch (e) { log.error('[문자] 셀프 조회 시도 표 정리 실패(무시):', e.message); } }
            const target = (await pool.query(`SELECT count(*)::int AS n FROM delivery_shipments WHERE ship_date < (now() AT TIME ZONE 'Asia/Seoul')::date - 60`)).rows[0].n;
            let shipDeleted = 0, statusDeleted = 0;
            if (raw.purge_shipments === true && target > 0) {
                shipDeleted = (await pool.query(`DELETE FROM delivery_shipments WHERE tracking IN (SELECT tracking FROM delivery_shipments WHERE ship_date < (now() AT TIME ZONE 'Asia/Seoul')::date - 60 ${deps.testMode ? "AND tracking LIKE '9996000%'" : ''} LIMIT 5000)`)).rowCount || 0;
                statusDeleted = (await pool.query(`DELETE FROM delivery_status t WHERE NOT EXISTS (SELECT 1 FROM delivery_shipments s WHERE s.tracking = t.tracking) AND t.checked_at < now() - interval '60 days' ${deps.testMode ? "AND t.tracking LIKE '9996000%'" : ''}`)).rowCount || 0;
            }
            // #644: 직원 화면용 주문 칸(order_json)에 실린 받는 분 이름 전체·운송장 전체는 마지막 글이 60일 지난 대화에서 비운다(송장 표 보관 기간과 같게 · 끝 4자리·성 한 글자는 남김)
            let ojCleared = 0;
            try { ojCleared = (await pool.query(`UPDATE sms_threads SET order_json = (order_json #- '{order,recipient_name}') #- '{order,trackings}'
                WHERE order_json IS NOT NULL AND (order_json #> '{order,recipient_name}' IS NOT NULL OR order_json #> '{order,trackings}' IS NOT NULL)
                  AND COALESCE(GREATEST(last_in_at, last_out_at), updated_at) < now() - interval '60 days' ${TICK_P}`)).rowCount || 0; } catch (e) { log.error('[문자] 주문 칸 이름·송장 비우기 실패(무시):', e.message); }
            const result = { date: kstDate(), order_json_cleared: ojCleared, sms_images: r.rowCount || 0, preorders: pre, selfcheck_hits: hits, shipments_target: target, shipments_deleted: shipDeleted, status_deleted: statusDeleted, purge_shipments: raw.purge_shipments === true };
            await naverCfgSet('sms_retention_last', result);
            if ((r.rowCount || 0) + shipDeleted > 0) await writeAudit({ action: 'purge', targetType: 'sms_retention', changes: { after: result }, source: 'db_retention', actor: { id: null, name: '보관 정리(자동)' } });
            log.log(`[문자] 보관 정리 — 사진 ${r.rowCount}건 · 송장 60일 대상 ${target}행(${raw.purge_shipments === true ? '삭제 ' + shipDeleted : '세기만'})`);
            return result;
        } catch (e) { log.error('[문자] 보관 정리 오류:', e.message); return { error: e.message }; }
    }

    // ── webhook 이벤트 파서(SMSGate · 필드 이름은 워커2 스펙으로 재확인 — 모르는 이벤트는 기록만) ──
    function parseEvent(b) {
        const ev = String(b && (b.event || b.type) || '').trim();
        const p = (b && (b.payload || b.data)) || {};
        const outbound = /^sms:(sent|delivered|failed|cancelled)$/.test(ev);   // 보낸 쪽 이벤트는 sender = 회사폰 자기 번호 · recipient = 손님(워커2 스펙 1-1)
        const phone = outbound ? (p.recipient || p.phoneNumber || (Array.isArray(p.phoneNumbers) ? p.phoneNumbers[0] : null)) : (p.sender || p.phoneNumber || p.from || p.address);
        const at = p.receivedAt || p.sentAt || p.deliveredAt || p.failedAt || p.at || null;
        const atD = at ? new Date(at) : null;
        return { ev, p, outbound, envelope_id: (b && b.id) ? String(b.id) : null, device_id: b && b.deviceId || null, digits: normalizePhone(phone), body: p.message != null ? p.message : (p.text != null ? p.text : (p.body || '')), gateway_id: p.messageId || p.id || null,
            sim_number: Number.isInteger(p.simNumber) ? p.simNumber : null, event_at: atD && !isNaN(atD.getTime()) ? atD : null, reason: p.reason || p.error || null, attachments: Array.isArray(p.attachments) ? p.attachments : [] };   // webhookId(등록 id · 이벤트마다 같음)는 봉투 id 로 쓰지 않는다
    }
    const seenEvents = new Map();   // 같은 이벤트 재시도(2일간 14회) 1차 거름 — 3일 기억(정본은 sms_messages.envelope_id UNIQUE · 재시작 뒤에도 거름)
    function seenOnce(key) { const now = Date.now(); if (seenEvents.size > 5000) for (const [k, t] of seenEvents) if (now - t > 3 * 86400e3) seenEvents.delete(k); if (seenEvents.has(key)) return true; seenEvents.set(key, now); return false; }

    async function handleWebhook(body, opts) {
        const e = parseEvent(body);
        const nowIso = new Date().toISOString();
        if (e.ev === 'system:ping' || e.ev === 'app:started') {
            const st = (await naverCfgGet('sms_gateway_state').catch(() => null)) || {};
            await stateMerge(Object.assign({ last_event_at: nowIso, last_event: e.ev, last_ping_at: nowIso }, e.ev === 'app:started' ? { started_at: nowIso, starts: (Number(st.starts) || 0) + 1 } : {}));
            return { ok: true, event: e.ev };
        }
        await stateMerge({ last_event_at: nowIso, last_event: e.ev });   // 다른 이벤트는 last_event_at 만(ping 간격·재시작 이력이 남게 · 살아 있음 판정은 둘 중 최근) · 병합 쓰기라 동시 이벤트가 서로 지우지 않음
        const dupKey = e.envelope_id ? 'env:' + e.envelope_id : (e.outbound && e.gateway_id ? e.ev + ':' + e.gateway_id : null);   // 봉투 id 가 없으면 보낸 쪽 이벤트(우리 uuid)만 대체 · 받은 글은 messageId 가 내용 기반이라 쓰지 않음
        if (dupKey && seenOnce(dupKey)) return { ok: true, event: e.ev, dup: true };
        const inboundSafe = async (fn) => {   // 받은 글 처리 중 예외 → 손님 글이 조용히 사라지지 않게 직원 몫 + 텔레그램
            try { return await withLane(e.digits || 'x', fn); }
            catch (err) {
                log.error('[문자] 받은 글 처리 실패:', err.message);
                try { if (e.digits) { const t = await threadFor(e.digits); await setThread(t.id, { status: 'staff_needed', staff_why: t.staff_why || 'stuck', last_in_at: new Date(), last_in_text: String(e.body || '').slice(0, 300) }); const c = await cfg(); if (c.enabled) await notifyStaff(c, t, `문자 · 끝 ${phoneTail(e.digits)} 처리 중 오류 · 직접 확인`, staffBody({ text: e.body, images: (e.attachments || []).length }), { force: true }); } } catch (_) { }
                if (notifyTelegram && (deps.testMode || !isTestDigits(e.digits))) { try { await notifyTelegram('⚠️ 회사폰 문자 처리 중 오류: ' + String(err.message).slice(0, 120)); } catch (_) { } }
                return { ok: false, event: e.ev, error: String(err.message).slice(0, 200), action: 'error_to_staff' };
            }
        };
        // #652: opts.split = 줄 적기만 끝내고 { recorded:true, after } 를 돌려준다(라우트가 200 을 준 뒤 after 로 판정). 적다가 실패하면 던진다 → 라우트가 500 → 앱이 다시 보냄(봉투 id 로 한 번만 적힌다)
        const inbound = async (recFn) => {
            if (opts && opts.split) {
                let rec;
                try { rec = await withLane(e.digits || 'x', recFn); } catch (err) { if (dupKey) seenEvents.delete(dupKey); throw err; }
                return { ok: true, event: e.ev, recorded: true, after: async () => Object.assign({ ok: true, event: e.ev }, await inboundSafe(() => decideRecorded(rec))) };
            }
            return Object.assign({ ok: true, event: e.ev }, await inboundSafe(async () => decideRecorded(await recFn())));
        };
        if (e.ev === 'sms:received') { if (!e.digits) return { ok: true, event: e.ev, skipped: 'no_phone' }; return inbound(() => recordInbound({ digits: e.digits, body: e.body, kind: 'sms', gateway_id: e.gateway_id, sim_number: e.sim_number, event_at: e.event_at, envelope_id: e.envelope_id })); }
        if (e.ev === 'sms:batch:received') return { ok: true, event: e.ev, ignored: true, n: Array.isArray(e.p.messages) ? e.p.messages.length : 0 };   // 받은함 다시 읽기(옛 글 내보내기) — 답하면 옛 글마다 봇이 답함 · 등록도 안 함
        // 정상 순서 = mms:received(메타만 · 기록) → mms:downloaded(사진·글 · 여기서 판정). received 가 유실되면 downloaded 가 새 수신으로.
        if (e.ev === 'mms:received') {
            if (!e.digits) return { ok: true, event: e.ev, skipped: 'no_phone' };
            // downloaded 가 먼저 와서 이미 사진이 붙은 줄이 10분 안에 있으면 메타 줄을 새로 만들지 않음(거짓 「사진 못 받음」 알림 방지)
            const already = (await pool.query(`SELECT 1 FROM sms_messages m JOIN sms_threads t ON t.id = m.thread_id WHERE t.phone_digits = $1 AND m.direction = 'in' AND m.kind = 'mms' AND m.event_at > now() - interval '10 minutes' AND EXISTS (SELECT 1 FROM sms_images i WHERE i.message_id = m.id AND i.data IS NOT NULL) LIMIT 1`, [e.digits])).rowCount;
            if (already) return { ok: true, event: e.ev, skipped: 'already_downloaded' };
            return inbound(() => recordInbound({ digits: e.digits, body: '', kind: 'mms', gateway_id: e.gateway_id, sim_number: e.sim_number, event_at: e.event_at, images: [{ contentType: null, size: e.p.size || null, data: null }], envelope_id: e.envelope_id, recordOnly: true }));
        }
        if (e.ev === 'mms:downloaded') return inbound(() => recordDownloaded(e));
        if (e.ev === 'sms:cancelled') return Object.assign({ ok: true, event: e.ev }, await handleSent({ gateway_id: e.gateway_id, digits: e.digits, body: e.body, state: 'failed', reason: 'cancelled', event_at: e.event_at, sim_number: e.sim_number }));
        if (e.ev === 'sms:sent' || e.ev === 'sms:delivered' || e.ev === 'sms:failed') return Object.assign({ ok: true, event: e.ev }, await handleSent({ gateway_id: e.gateway_id, digits: e.digits, body: e.body, state: e.ev.split(':')[1], reason: e.reason, event_at: e.event_at, sim_number: e.sim_number }));
        return { ok: true, event: e.ev, ignored: true };
    }

    // ── 라우트 ──
    let _recFailAt = 0;
    const wrap = fn => async (req, res) => { try { await fn(req, res); } catch (e) { log.error('[문자] 라우트 오류:', e.message); res.status(500).json({ ok: false, error: '문자 처리 중 문제가 생겼어요. 잠시 후 다시 시도해 주세요' }); } };   /* #704: 원문은 위 로그에만 */
    // 🔴 즉시 200 → 뒤에서 처리(앱은 30초 안 2xx 아니면 2일간 재시도 → 늦게 답하면 같은 사건이 두 번 와 봇이 두 번 답함) · 서명은 req.rawBody(server.js express.json verify 로 잡은 원문)로 검사
    app.post('/api/sms/webhook', wrap(async (req, res) => {
        const v = verifySignature(req);
        if (!v.ok) { if (v.why === 'no_secret') return res.status(503).json({ ok: false, error: 'webhook locked' }); return res.status(401).json({ ok: false, error: v.why }); }
        const body = req.body || {};
        const say = r => { if (r && r.action) log.log(`[문자] ${r.event || ''} → ${r.action}${r.why ? '(' + r.why + ')' : ''}`); };
        // #652(대표 10/11): 받은 글 사건은 「줄 적기」까지 끝낸 뒤 200(배포·재시작 순간에 글이 사라지지 않게) — 판정·AI·주문 찾기는 종전대로 200 뒤. 적다가 실패하면 500(앱이 다시 보낸다). 보낸 쪽 사건은 종전대로
        if (['sms:received', 'mms:received', 'mms:downloaded'].includes(String(body.event || ''))) {
            let r;
            try { r = await handleWebhook(body, { split: true }); }
            catch (e) {
                log.error('[문자] 받은 글 적기 실패(500 → 앱이 다시 보냄):', e.message);
                if (notifyTelegram && Date.now() - _recFailAt > 3600e3) { _recFailAt = Date.now(); notifyTelegram('⚠️ 회사폰 문자를 받아 적지 못했어요(앱이 다시 보냅니다 · 계속되면 DB 확인): ' + String(e.message).slice(0, 120)).catch(() => { }); }   // 조용한 유실 방지 · 1시간 1회
                return res.status(500).json({ ok: false, error: 'record_failed' });
            }
            res.json({ ok: true, accepted: true, event: body.event || null, recorded: !!(r && r.recorded) });
            if (r && typeof r.after === 'function') setImmediate(() => { r.after().then(say).catch(e => log.error('[문자] webhook 처리 오류:', e.message)); }); else say(r);
            return;
        }
        res.json({ ok: true, accepted: true, event: body.event || null });
        setImmediate(() => { handleWebhook(body).then(r => { if (r && r.action) log.log(`[문자] ${r.event || ''} → ${r.action}${r.why ? '(' + r.why + ')' : ''}`); }).catch(e => log.error('[문자] webhook 처리 오류:', e.message)); });
    }));
    app.post('/api/sms/register-webhooks', authMiddleware, wrap(async (req, res) => {
        if (req.user.role !== 'admin') return res.status(403).json({ ok: false, error: '관리자만' });
        const want = req.body && req.body.url ? String(req.body.url) : null;
        if (want) { try { const h = new URL(want).host, base = new URL(process.env.SMS_PUBLIC_URL || 'https://jeju-acom-company.onrender.com').host; if (h !== base) return res.status(400).json({ ok: false, error: '우리 서버 주소(SMS_PUBLIC_URL)로만 등록할 수 있어요' }); } catch (_) { return res.status(400).json({ ok: false, error: '주소 형식이 틀려요' }); } }
        const r = await registerWebhooks(want);
        await writeAudit({ action: 'update', targetType: 'sms_gateway', changes: { after: { webhooks: r } }, source: 'sms', actor: who(req) });
        res.json(Object.assign({ ok: true }, r));
    }));
    // #695: 줄 하나의 「사람 몫」 = 사유 있음 또는 초안 있음(끝난·무시 제외) — HUMAN_SQL 과 같은 뜻(큐의 봇 답은 draft_text 가 아니다 · queueBotAnswer 가 비움)
    const DRAFT_LABEL = '초안 확인(보내기 전)';
    const humanOf = t => (!!t.staff_why || !!t.draft_text) && t.status !== 'closed' && t.status !== 'ignored';
    const pub = t => ({ id: t.id, phone_tail: phoneTail(t.phone_digits), phone_masked: phoneMasked(t.phone_digits), phone_full: String(t.phone_digits || ""), customer_hint: t.order_hint || null, status: t.status,   // #624 phone_full = 전체 번호(화면에서 010-0000-0000 꼴 · 60일 보관 그대로) · 🔴 #630: 종전 총괄 패치가 이 주석을 같은 줄 앞에 붙여 customer_hint·status 가 주석에 먹혔음(목록 배지 「확인」·끝난 대화 숨김 안 됨)
        last_in_text: String(t.last_in_text || '').slice(0, 120), last_in_at: t.last_in_at, last_out_text: String(t.last_out_text || '').slice(0, 120), last_out_at: t.last_out_at,
        has_image: !!t.has_image, draft_text: t.draft_text || null, draft_kind: t.draft_kind || null,
        done: !!(t.done_json && t.status === 'staff_replied' && !t.staff_why), done_by: (t.done_json && t.done_json.by) || null, done_at: (t.done_json && t.done_json.at) || null,   // #675 [처리함]으로 넘긴 대화(손님 새 글이 오면 상태가 바뀌어 false)
        last_in_id: t.last_in_id != null ? Number(t.last_in_id) : null,   // #1453 화면이 본 마지막 손님 글 id(읽음 표시의 기준 · 목록·대화 조회에만 실림)
        unread: Number(t.unread) || 0, needs_staff: humanOf(t), staff_why: t.staff_why || null, staff_why_label: t.staff_why ? labelWhy(t.staff_why) : (humanOf(t) ? DRAFT_LABEL : null), staff_read_at: t.staff_read_at || null,   // #635 폰 문자함 구도 · #695 초안만 남은 대화 = needs_staff true + 「초안 확인(보내기 전)」(화면 [처리함]·사유 칩이 그대로 먹음)
        last_dir: (t.last_out_at && (!t.last_in_at || new Date(t.last_out_at) > new Date(t.last_in_at))) ? 'out' : (t.last_in_at ? 'in' : null),
        last_at: (t.last_out_at && (!t.last_in_at || new Date(t.last_out_at) > new Date(t.last_in_at))) ? t.last_out_at : (t.last_in_at || null), staff_name: t.staff_name || null, handled_at: t.handled_at, bot_count_today: botCountToday(t), last_out_state: t.last_out_state || null });
    // #635: 안 읽음 = 직원이 마지막으로 연 뒤(staff_read_at) 들어온 손님 글 수 — 서버가 받은 시각(created_at) 기준(폰 시계·늦은 재시도와 무관)
    const UNREAD_SQL = `(SELECT count(*)::int FROM sms_messages m WHERE m.thread_id = t.id AND m.direction = 'in' AND m.created_at > COALESCE(t.staff_read_at, 'epoch'::timestamptz))`;
    // #1453(대표 12/16 「열기만 해도 안 읽음이 0 이 돼 놓친다」): 안 읽음(staff_read_at)은 답을 보냄·[처리함]·[읽음 표시]로만 없어진다 · 대화를 열면 staff_seen_at(본 시각)만 찍는다
    //   문자 앱 알림·아이콘 숫자(unreadInfo)는 「읽음 또는 봄」 뒤 글만 = 연 대화의 폰 알림은 종전처럼 닫히고 조용히 되살아나지 않음(목록의 안 읽음 숫자만 남음)
    const NOTI_SINCE = `COALESCE(GREATEST(t.staff_read_at, t.staff_seen_at), 'epoch'::timestamptz)`;
    const NOTI_UNREAD_SQL = `(SELECT count(*)::int FROM sms_messages m WHERE m.thread_id = t.id AND m.direction = 'in' AND m.created_at > ${NOTI_SINCE})`;
    const LAST_IN_SQL = `(SELECT max(m.id) FROM sms_messages m WHERE m.thread_id = t.id AND m.direction = 'in')`;
    // 답할 일 없는 글만 안 읽음으로 남은 대화(무시 대화 · 인증번호·광고·통신사 글뿐)는 종전대로 여는 순간 읽음
    const UNREAD_M = `m.thread_id = t.id AND m.direction = 'in' AND m.created_at > COALESCE(t.staff_read_at, 'epoch'::timestamptz)`;
    const AUTO_READ_SQL = `(EXISTS (SELECT 1 FROM sms_messages m WHERE ${UNREAD_M}) AND (t.status = 'ignored' OR NOT EXISTS (SELECT 1 FROM sms_messages m WHERE ${UNREAD_M} AND COALESCE(m.bucket, 'other') NOT IN ('otp','ad','carrier'))))`;
    const ACTIVE_SQL = `t.status <> 'ignored' AND ${UNREAD_SQL} > 0 ${TEST_HIDE_T2}`;   // 목록(scope=active): 안 읽은 글이 있는 대화 · 인증번호·광고·통신사만 온 번호(ignored)는 뺀다
    // #695(대표 「고」 10/14): 「초안만 있고 사람이 보내야 하는 대화」(draft_text 있음 · 사유 없음 — status draft 또는 잠금 안 초안 staff_needed)도 미처리 — 10/14 09:25 대화 6555(주문 못 찾은 손님 「내일까지 배달될까요」 · AI 초안 · 자동 발송 5갈래 밖 · 초안만 + 알림)가
    //   status draft · staff_why NULL 이라 「손님 n」·카드 칩·봇 실패 어디에도 안 잡힌 실사고. 자동 발송 유예 중인 봇 답(큐 queued·sending)은 초안이 아니다 — queueBotAnswer 가 draft_text 를 비우고 status bot_replied 로 두므로 저절로 미처리 밖.
    //   (큐에 봇 답이 남은 채 둘째 글로 직원 초안이 생긴 대화는 사람이 보낼 초안이 있으니 미처리가 맞다 → 「큐 있으면 제외」 조건은 두지 않는다 · humanOf 와 같은 뜻)
    //   직원이 [이대로 보내기]·답·[처리함]·[끝내기] 하면 draft_text 가 비어 빠진다(종전 흐름). staff_why 를 'draft' 로 채우는 길은 안 씀 — 622행 잠금 판정(「draft + 사유 = 잠금」)에 걸려 #650 D(자동 모드의 초안 대기는 잠금 아님)가 깨진다.
    const HUMAN_SQL = `(t.staff_why IS NOT NULL OR t.draft_text IS NOT NULL)`;   // 사람 몫 = 사유 있음 또는 사람이 보내야 하는 초안(#695) · pub() 의 humanOf 와 같은 뜻
    const OPEN_SQL = `t.status NOT IN ('closed','ignored') AND ${HUMAN_SQL} ${TEST_HIDE_T2}`;   // #664 목록(scope=open · 미처리) = 사람 몫(직원 확인 필요)만 — 끝난·무시 제외 · 안 읽음은 안 섞는다(읽어도 남고 · 직원이 답하거나 끝내면 빠짐) · #695 초안만 남은 대화 포함
    const CUST_LAST_SQL = `COALESCE((SELECT max(m.id) FROM sms_messages m WHERE m.thread_id = t.id AND m.direction = 'in' AND COALESCE(m.bucket, 'other') NOT IN ('otp','ad','carrier','greeting')), 0) > COALESCE((SELECT max(m.id) FROM sms_messages m WHERE m.thread_id = t.id AND m.direction = 'out' AND m.state NOT IN ('cancelled','failed')), 0)`;   // #1109-b 손님 글이 마지막(아직 안 답함) · 감사 인사(greeting)는 받을 때 무시 갈래(491행)와 같이 셈에서 뺌
    // #661 「확인 필요 문의」 칸·손님 연락 창 숫자에 문자 미답변(scope=open 과 같은 식)을 내준다 — desk-inbox.js 의 고리로(server.js 무접촉)
    let _cardSms = async () => null;
    try {
        _cardSms = async () => {
            const n = (await pool.query(`SELECT (SELECT count(*)::int FROM sms_threads t WHERE ${OPEN_SQL}) AS open, (SELECT count(*)::int FROM sms_threads t WHERE ${ACTIVE_SQL}) AS unread`)).rows[0];
            // 카드 줄 = 전체 대화(무시 갈래 제외) 최근순 30 — 미처리(사람 몫 = scope=open 과 같은 식 · #664) 줄을 빠짐없이 먼저 담는다
            const rows = (await pool.query(`SELECT t.*, ${UNREAD_SQL} AS unread, (${OPEN_SQL}) AS is_open, count(*) OVER ()::int AS total FROM sms_threads t WHERE t.status <> 'ignored' ${TEST_HIDE_T2}
                ORDER BY (${OPEN_SQL}) DESC, COALESCE(GREATEST(t.last_in_at, t.last_out_at), t.updated_at) DESC, t.id DESC LIMIT 30`)).rows;
            await fillHints(rows);   // #672 카드의 문자 줄도 낡은 「주문을 찾지 못한 번호」를 구매이력으로 고친다(빈 줄만 · 같은 상한·기억)
            const items = rows.map(t => { const p = pub(t); return Object.assign({ kind: 'sms', needs_reply: !!t.is_open, done: false, last_text: p.last_dir === 'out' ? p.last_out_text : p.last_in_text }, p); })
                .sort((a, b) => new Date(b.last_at || 0) - new Date(a.last_at || 0));
            return { open: n.open, unread: n.unread, more: rows.length ? Math.max(0, rows[0].total - rows.length) : 0, items };
        };
        require('../desk-inbox.js').hook('sms', () => _cardSms());
    } catch (e) { }
    // #1436(대표 12/12) 손님 연락 창 「숫자」 전용 고리 — 위 _cardSms 가 숫자를 내는 그 조회 하나만(글자 그대로 · verify-1433 이 두 조회 글이 같은지 본다). 목록 30줄·fillHints(구매이력 조회) 없이 { open, unread } 만.
    //   카드(「확인 필요 문의」 칸)는 종전 고리 'sms' 그대로. 이 고리가 없는 곳(옛 판·모듈 없음)은 inbox-threads.js 가 종전 고리로 센다.
    const _countSms = async () => {
        const n = (await pool.query(`SELECT (SELECT count(*)::int FROM sms_threads t WHERE ${OPEN_SQL}) AS open, (SELECT count(*)::int FROM sms_threads t WHERE ${ACTIVE_SQL}) AS unread`)).rows[0];
        return { open: n.open, unread: n.unread };
    };
    try { require('../desk-inbox.js').hook('sms_count', () => _countSms()); } catch (e) { }
    // #676 「지금 챙길 일 · 봇 실패」의 문자 몫 = 미처리(OPEN_SQL · #664)와 같은 집합 가운데 봇이 못 낸 것(AI·조회·발송 실패 갈래) · 14일 — [처리함](#675)·답 보내기·끝내기 뒤면 staff_why 가 비어 빠진다
    //   (주문 못 찾음·AI 가 사람에게 넘김·불만·계좌·사진은 봇 실패가 아니다 — #633 과 같은 갈래)
    const BOTFAIL_WHY = { ai_error: '봇이 답을 만들지 못함', ai_skip: '봇이 답을 만들지 못함', no_engine: '봇이 답을 만들지 못함', ai_promise: '봇 답을 막음(약속 낱말)', ai_assert: '봇 답을 막음(지어낸 내용)', lookup_error: '주문 조회 실패', stuck: '처리 중 멈춤', send_failed: '발송 실패', photo_ai_error: '사진 판독 실패', photo_too_big: '사진이 너무 큼' };
    const _botFailSms = async () => (await pool.query(`SELECT t.id, t.phone_digits, t.staff_why, t.last_out_state, COALESCE(t.last_in_at, t.updated_at) AS at FROM sms_threads t
        WHERE t.status NOT IN ('closed','ignored') AND t.staff_why IS NOT NULL ${TEST_HIDE_T2} AND (t.last_out_state = 'failed' OR t.staff_why = ANY($1::text[]))   /* #695 보완: 봇 실패는 옛 식(사유 있는 대화만) 고정 — 초안만 남은 대화로 「발송 실패」 수가 늘지 않게 */ AND COALESCE(t.last_in_at, t.updated_at) > now() - interval '14 days'
        ORDER BY COALESCE(t.last_in_at, t.updated_at) DESC, t.id DESC LIMIT 100`, [Object.keys(BOTFAIL_WHY)])).rows
        .map(t => ({ ch: 'sms', id: t.id, why: BOTFAIL_WHY[t.staff_why] || (t.last_out_state === 'failed' ? '발송 실패' : '봇 실패'), at: t.at ? new Date(t.at).toISOString() : null, who: '끝 ' + phoneTail(t.phone_digits) }));
    try { require('../desk-inbox.js').hook('botfail_sms', () => _botFailSms()); } catch (e) { }
    // #1062-d 문자 앱 아이콘 숫자(화면이 대화 읽은 뒤·켤 때 setAppBadge) — 읽기만 · { ok, n }
    app.get('/api/sms/unread-count', authMiddleware, wrap(async (req, res) => {
        const v = await unreadInfo(); if (v == null) return res.status(500).json({ ok: false, error: '안 읽은 수를 못 셌어요' });
        res.json({ ok: true, n: v.n, unread: v.unread, unread_full: v.full });   // #1062-f 화면이 알림 맞추기에 씀
    }));
    app.get('/api/sms/summary', authMiddleware, wrap(async (req, res) => {
        const c = await cfg(); const st = (await naverCfgGet('sms_gateway_state')) || {};
        const today = kstDate();
        const r = (await pool.query(`SELECT
            (SELECT count(*)::int FROM sms_threads WHERE status = 'staff_needed' ${TEST_HIDE}) AS staff_needed,
            (SELECT count(*)::int FROM sms_threads WHERE draft_text IS NOT NULL AND status NOT IN ('closed','ignored') ${TEST_HIDE}) AS drafts,
            (SELECT count(*)::int FROM sms_threads t WHERE t.status NOT IN ('closed','ignored') AND ${HUMAN_SQL} ${TEST_HIDE_T2}) AS staff_open,   /* #695 보완: [직원 확인 n] 단추 숫자 = 그 단추로 거른 목록(needs_staff · 초안만 남은 대화 포함) */
            (SELECT count(*)::int FROM sms_threads t WHERE ${ACTIVE_SQL}) AS unread_threads,
            (SELECT count(*)::int FROM sms_threads t WHERE ${OPEN_SQL}) AS open_threads, true AS done_route, true AS send_route, true AS read_route, true AS done_many_route,
            (SELECT count(*)::int FROM sms_threads t WHERE ${ACTIVE_SQL} AND ${HUMAN_SQL} AND t.status <> 'closed') AS needs_staff,   /* #695: 초안만 남은 대화도 사람 몫 */
            (SELECT count(*)::int FROM sms_messages WHERE direction = 'in' AND event_at >= ($1::date::timestamptz - interval '9 hours') AND event_at < ($1::date::timestamptz + interval '1 day' - interval '9 hours') ${TEST_HIDE_MSG}) AS today_in,   /* #1113-4 시각 범위(색인) · 뜻 = 종전 (event_at+9h)::date = 오늘 */
            (SELECT count(*)::int FROM sms_messages WHERE direction = 'out' AND sender = 'bot' AND state IN ('sent','delivered') AND sent_at >= ($1::date::timestamptz - interval '9 hours') AND sent_at < ($1::date::timestamptz + interval '1 day' - interval '9 hours') ${TEST_HIDE_MSG}) AS today_bot,
            (SELECT count(*)::int FROM sms_messages WHERE direction = 'out' AND sender IN ('gateway_other','staff_desk') AND event_at >= ($1::date::timestamptz - interval '9 hours') AND event_at < ($1::date::timestamptz + interval '1 day' - interval '9 hours') ${TEST_HIDE_MSG}) AS today_staff`, [today])).rows[0];
        const lastPing = Math.max(st.last_ping_at ? new Date(st.last_ping_at).getTime() : 0, st.last_event_at ? new Date(st.last_event_at).getTime() : 0);
        const counts = {}; for (const row of (await pool.query(`SELECT status, count(*)::int AS n FROM sms_threads WHERE TRUE ${TEST_HIDE} GROUP BY status`)).rows) counts[row.status] = row.n;   // 숫자 칸(워커1 계약 제안 1)
        res.json(Object.assign({ enabled: c.enabled, mode: c.mode, counts }, r, { gateway: { last_ping_at: st.last_ping_at || null, alive: !!lastPing && Date.now() - lastPing < c.ping_alert_hours * 3600e3 } }));
    }));
    // #1201 「직영몰 주문」 표시(직원 화면 전용 · 손님 글·봇 판정·알림 무접촉) — 상대 번호가 직영몰(사업자몰) 발송 전 주문의 구매자 또는 받는 분 번호와 같을 때만
    //   근거 = 등록부 agent_office_config 'naver_biz_order_ids'(#1197 수집 때 store 'biz' 로 받은 주문번호) × order_memo_preorders(naver · 발송 전 주문) · 한 번에 두 조회 · 30초 기억
    //   등록부 비었음 = 조회 0 · 어느 조회든 실패 = 표시 없음(종전 응답 그대로) · 발송이 끝나 발송 전 표에서 빠진 주문은 표시가 사라짐(알고 둠)
    let _bizDigits = null;
    async function bizDigitSet() {
        if (_bizDigits && Date.now() - _bizDigits.at < 30000) return _bizDigits.v;
        let v = new Set();
        try {
            const r = (await pool.query(`SELECT value FROM agent_office_config WHERE key = 'naver_biz_order_ids'`)).rows[0];
            const ids = Object.keys((r && r.value && typeof r.value === 'object' && !Array.isArray(r.value)) ? r.value : {}).map(String).filter(Boolean);
            if (ids.length) {
                const q = await pool.query(`SELECT buyer_digits, recv_digits FROM order_memo_preorders WHERE channel = 'naver' AND (product_order_no = ANY($1::text[]) OR order_key = ANY($1::text[]))`, [ids]);
                for (const x of q.rows) for (const d of [x.buyer_digits, x.recv_digits]) { const s = String(d || '').replace(/\D/g, ''); if (s.length >= 9) v.add(s); }
            }
        } catch (e) { log.error('[문자] 직영몰 주문 번호 읽기 실패(표시 없이):', e.message); v = new Set(); }
        _bizDigits = { at: Date.now(), v }; return v;
    }
    async function markBiz(items, rows) {   // items[i] = pub(rows[i]) · 맞는 줄에만 biz_order: true(아니면 칸 없음)
        try { const set = await bizDigitSet(); if (!set.size) return items; rows.forEach((t, i) => { if (set.has(String(t.phone_digits || '').replace(/\D/g, ''))) items[i].biz_order = true; }); } catch (_) { /* 표시 보조 */ }
        return items;
    }
    app.get('/api/sms/threads', authMiddleware, wrap(async (req, res) => {
        // #635: scope=active(기본 · 안 읽은 글이 있는 대화) | all(전부 · 끝난 대화·무시 포함) · q 가 있으면 scope 와 무관하게 전체에서 찾는다 · 종전 status= 는 그대로(옛 화면·검증)
        const hasStatus = req.query.status !== undefined && req.query.status !== '';
        const status = String(req.query.status || 'all'), q = String(req.query.q || '').trim().slice(0, 40), limit = Math.min(200, Math.max(1, parseInt(req.query.limit, 10) || 50));
        const scope = String(req.query.scope || (hasStatus ? '' : 'active'));
        if (scope && !['active', 'all', 'open'].includes(scope)) return res.status(400).json({ ok: false, error: '범위 값이 틀려요' });
        const where = [], args = [];
        if (hasStatus && status !== 'all') { if (!STATUSES.includes(status)) return res.status(400).json({ ok: false, error: '상태 값이 틀려요' }); args.push(status); where.push(`t.status = $${args.length}`); }
        else if (q || scope === 'all') where.push('TRUE');
        else if (scope === 'active') where.push(ACTIVE_SQL);
        else if (scope === 'open') where.push(OPEN_SQL);   // #660
        else where.push(`t.status <> 'ignored'`);   // 종전 status=all
        if (q) {
            const qd = /^[\d\s-]+$/.test(q) ? q.replace(/\D/g, '') : '', qt = q.replace(/\d/g, '').trim();
            if (qd.length === 3 || qd.length === 4) { args.push(qd); where.push(`right(t.phone_digits, ${qd.length}) = $${args.length}`); }   // 숫자는 끝자리 일치만(한 자씩 늘려 전체 번호를 알아내는 뒷문 차단)
            else if (qd.length >= 5) { args.push(qd); where.push(`t.phone_digits = $${args.length}`); }   // 5자리 이상 = 전체 번호가 같을 때만(배송조회 #613 과 같은 규칙 · 종전엔 숫자를 지운 빈 글 '%%' 로 전부 나왔음)
            else if (!qt) where.push('FALSE');   // 숫자 1~2자리뿐 = 찾지 않음
            else { args.push('%' + qt.replace(/[\\%_]/g, '\\$&') + '%'); where.push(`(t.last_in_text ILIKE $${args.length} ESCAPE '\\' OR t.last_out_text ILIKE $${args.length} ESCAPE '\\' OR EXISTS (SELECT 1 FROM sms_messages x WHERE x.thread_id = t.id AND x.body ILIKE $${args.length} ESCAPE '\\'))`); }   // #635 「이전 대화 보기」 검색 = 오간 글 전체에서
        }
        if (!deps.testMode) where.push(`t.phone_digits NOT LIKE '0999%'`);   // #648: 목록 전 갈래(active·all·찾기·상태)에서 시험 번호 대화를 뺀다(대화 한 건 조회는 id 직접이라 그대로)
        // #730(대표 10/18 「나머지도 다 보여야」): offset = 앞에서 본 줄 수(「더 보기」 · 0~5000) · 한 줄 더 읽어 more(다음 쪽 있음)를 알린다 · 같은 정렬(시각 → id)이라 이어 붙여도 겹침 없음(사이에 새 글이 오면 한 줄 겹칠 수 있어 화면이 id 로 거른다)
        const offset = Math.min(5000, Math.max(0, parseInt(req.query.offset, 10) || 0));
        args.push(limit + 1); const limI = args.length; args.push(offset);
        const got = (await pool.query(`SELECT t.*, ${UNREAD_SQL} AS unread, ${LAST_IN_SQL} AS last_in_id FROM sms_threads t WHERE ${where.join(' AND ')} ORDER BY COALESCE(GREATEST(t.last_in_at, t.last_out_at), t.updated_at) DESC, t.id DESC LIMIT $${limI} OFFSET $${args.length}`, args)).rows;
        const more = got.length > limit, rows = more ? got.slice(0, limit) : got;
        await fillHints(rows);   // #672 「주문을 찾지 못한 번호」가 낡았으면 구매이력으로 고쳐 보여 준다
        res.json({ scope: (hasStatus && status !== 'all') ? 'status' : q ? 'all' : (scope || 'legacy'), items: await markBiz(rows.map(pub), rows), offset, more });   // #1201 biz_order
    }));
    app.get('/api/sms/threads/:id', authMiddleware, wrap(async (req, res) => {
        const id = parseInt(req.params.id, 10); if (!id) return res.status(400).json({ ok: false, error: 'id' });
        // #1453: 열기만 해서는 안 읽음이 안 없어진다(종전 #635 = 여는 순간 읽음) — 여는 순간 = 본 시각(staff_seen_at)만 · 답할 일 없는 글뿐인 대화(AUTO_READ_SQL)만 종전대로 읽음 · ?peek=1 = 아무것도 안 바꿈
        const peek = String(req.query.peek || '') === '1';
        const pt0 = process.hrtime.bigint(), pms = a => Number(process.hrtime.bigint() - a) / 1e6;   // #1095 단계별 시간(응답 머리 Server-Timing 만 · JSON 은 그대로)
        const t = (await pool.query(peek ? `SELECT t.*, ${UNREAD_SQL} AS unread, ${LAST_IN_SQL} AS last_in_id FROM sms_threads t WHERE t.id = $1` : `UPDATE sms_threads t SET staff_seen_at = now(), staff_read_at = CASE WHEN ${AUTO_READ_SQL} THEN now() ELSE t.staff_read_at END WHERE t.id = $1 RETURNING t.*, ${UNREAD_SQL} AS unread, ${LAST_IN_SQL} AS last_in_id`, [id])).rows[0]; if (!t) return res.status(404).json({ ok: false, error: '없는 대화예요' });
        const ms = (await pool.query(`SELECT m.id, m.direction, m.kind, m.body, m.sender, m.state, m.bucket, m.rule_kind, m.event_at, m.sent_at, m.fail_reason, m.send_after,
            COALESCE((SELECT array_agg(i.id ORDER BY i.id) FROM sms_images i WHERE i.message_id = m.id AND i.purged_at IS NULL AND i.data IS NOT NULL), '{}') AS image_ids
            FROM sms_messages m WHERE m.thread_id = $1 ORDER BY m.id DESC LIMIT 300`, [id])).rows.reverse();   // #1113-5 최근 300통(종전 = 오래된 300통이라 긴 대화에서 새 글이 안 보였음) · 화면 순서는 종전대로 오래된 → 최신
        const pDb = pms(pt0), pt1 = process.hrtime.bigint();
        const cH = await cfg(); let hist = { items: [], more: false };
        try { hist = await staffHistory(t.phone_digits, cH); } catch (e) { log.error('[문자] 구매이력 읽기 실패(무시):', e.message); }   // #654 실패해도 대화는 열린다
        const pHist = pms(pt1), pt2 = process.hrtime.bigint();
        if (!t.order_hint) await saveHint(t, hist);   // #672 받은 뒤에 주문이 생긴 번호 — 여는 순간 목록 줄 글도 고친다
        try { res.set('Server-Timing', `db;dur=${pDb.toFixed(1)}, hist;dur=${pHist.toFixed(1)}, hint;dur=${pms(pt2).toFixed(1)}, total;dur=${pms(pt0).toFixed(1)}`); } catch (_) { /* 머리 못 붙여도 응답은 그대로 */ }
        const pubT = (await markBiz([pub(t)], [t]))[0];   // #1201 biz_order(직영몰 주문 번호일 때만)
        res.json({ thread: pubT, messages: ms.map(m => ({ id: m.id, direction: m.direction, kind: m.kind, body: m.body, sender: m.sender, state: m.state, bucket: m.bucket, rule_kind: m.rule_kind, image_ids: m.image_ids, event_at: m.event_at, fail_reason: m.fail_reason, send_after: (m.direction === 'out' && m.state === 'queued') ? (m.send_after || null) : null })), gw_wait_sec: cH.ttl_sec + GW_WAIT_MARGIN_SEC, order: t.order_json || null, history: hist.items, history_days: cH.history_days, history_more: hist.more });
    }));
    // #654(대표 10/11 「60일 구매이력으로」): 직원 화면 전용 — 그 번호가 받는 분 또는 구매자인 송장 묶음(발송일 + 받는 분) history_days 일치 전부 + 발송 전 주문. 최신순 · 최대 60건(#657 · 종전 20).
    //   🔴 봇의 자동 답 판정용 주문 찾기(lookup_days 14일)와는 따로다 · CJ 재조회 없음(저장된 상태만) · 손님에게 나가는 글·알림·한 줄 요약에는 쓰지 않는다
    // #672(워커4 발견 10/12): 목록 줄의 「주문을 찾지 못한 번호」(order_hint 빈값)는 글을 받은 순간의 판정이라, 그 뒤 주문이 생기거나(발송 전 주문·송장 올리기) 주문이 여러 건(봇 판정 many)이면 낡은 채 남는다 →
    //   직원 화면용 구매이력(staffHistory · 60일)에 줄이 있으면 한 줄 요약을 만들어 order_hint 에 적는다(빈값일 때만 · updated_at 안 건드림 · order_json·봇 답 판정은 무접촉 · 손님 글에는 안 쓰임).
    //   목록에서는 빈값인 줄만 한 번에 HINT_FILL_MAX 건까지 보고, 없었던 번호는 HINT_MISS_MS 동안 다시 안 본다(목록을 자주 불러도 조회가 쌓이지 않게)
    const HINT_FILL_MAX = 15, HINT_MISS_MS = 10 * 60000; const _hintMiss = new Map();
    const mdOf = v => { if (!v) return ''; const s = v instanceof Date ? kstDate(v.getTime()) : String(v); return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(5, 10).replace('-', '/') : ''; };
    function hintLineOf(hist) {
        const it = hist && Array.isArray(hist.items) ? hist.items : []; if (!it.length) return null; const f = it[0];
        return [it.length > 1 ? '구매이력 ' + it.length + (hist.more ? '건 이상' : '건') : '', f.pre ? '발송 전' : (mdOf(f.ship_date) ? mdOf(f.ship_date) + ' 발송' : ''), f.option_text, f.pre ? '' : f.status_text].filter(Boolean).join(' · ').slice(0, 200) || null;
    }
    async function saveHint(t, hist) {
        try { const line = hintLineOf(hist); if (!line) return false; t.order_hint = line; await pool.query(`UPDATE sms_threads SET order_hint = $2 WHERE id = $1 AND order_hint IS NULL`, [t.id, line]); return true; }
        catch (e) { log.error('[문자] 주문 요약 고치기 실패(무시):', e.message); return false; }
    }
    async function fillHints(rows) {
        try {
            const c = await cfg(); const now = Date.now(); let n = 0;
            for (const t of rows) {
                if (t.order_hint || t.status === 'ignored' || !/^0\d{8,11}$/.test(String(t.phone_digits || ''))) continue;
                const miss = _hintMiss.get(t.phone_digits); if (!deps.testMode && miss && now - miss < HINT_MISS_MS) continue;
                if (++n > HINT_FILL_MAX) break;
                if (!(await saveHint(t, await staffHistory(t.phone_digits, c)))) { if (_hintMiss.size > 2000) _hintMiss.clear(); _hintMiss.set(t.phone_digits, now); }
            }
        } catch (e) { log.error('[문자] 목록 주문 요약 고치기 실패(무시):', e.message); }
    }
    const _histCache = new Map(); let _histTtl = deps.testMode ? 0 : 45000;   // 번호 → { at, val } · 45초(검증은 0 = 기억 안 함 · _setHistTtl 로 시험)
    async function staffHistory(digits, c) {
        const d = String(digits || ''); if (!/^0\d{8,11}$/.test(d)) return { items: [], more: false };
        const hit = _histTtl > 0 ? _histCache.get(d) : null;
        if (hit && Date.now() - hit.at < _histTtl) return hit.val;
        const val = await staffHistoryRead(d, c);
        if (_histTtl > 0) { if (_histCache.size > 300) _histCache.clear(); _histCache.set(d, { at: Date.now(), val }); }
        return val;
    }
    // #657(대표 10/11 「정보 없음으로 왜 나오는 거야 · 배송 중이나」): 직원 화면에 보일 상태 이름. status_label(우리 분류 원값)은 그대로 두고 이 글자만 따로 준다
    //   정보없음(또는 아직 조회한 적 없음) = 송장은 발행됐는데 CJ 전산에 아직 안 올라온 것 → 발송 2일 안이면 「배송 중 · 집화 전」 · 3일 넘으면 「조회 안 됨」
    //   #1120(대표 11/11) 발송 7일 넘었는데 아직 배송 중 꼴(집화·이동·배송 출발)이면 「확인 필요 · M/D 마지막 확인」(멈춘 상태를 「배송 중」으로 믿지 않게 · checkedAt = delivery_status.checked_at) · 7일 안·완료는 종전 글자
    function staffStatusText(label, shipDate, delivered, checkedAt) {
        const l = String(label || '');
        if (delivered || l === '배송완료') return '배송완료';
        if ((l === '집화' || l === '간선상하차' || l === '배송출발') && shipDate) {
            const today = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
            const gap = Math.round((Date.parse(today + 'T00:00:00Z') - Date.parse(String(shipDate).slice(0, 10) + 'T00:00:00Z')) / 86400e3);
            if (gap > 7) { const c = checkedAt ? new Date(new Date(checkedAt).getTime() + 9 * 3600e3) : null; return '확인 필요' + (c && !isNaN(c) ? ' · ' + (c.getUTCMonth() + 1) + '/' + c.getUTCDate() + ' 마지막 확인' : ''); }
        }
        if (l === '집화') return '배송 중 · 집화';
        if (l === '간선상하차') return '배송 중 · 이동';
        if (l === '배송출발') return '배송 중 · 배송 출발';
        if (!l || l === '정보없음' || l === '조회실패') {
            const today = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
            const gap = shipDate ? Math.round((Date.parse(today + 'T00:00:00Z') - Date.parse(String(shipDate).slice(0, 10) + 'T00:00:00Z')) / 86400e3) : 99;
            return gap <= 2 ? '배송 중 · 집화 전' : '조회 안 됨';
        }
        return l;   // 미배송 · 사고 · 기타 = 그대로
    }
    async function staffHistoryRead(d, c) {
        const MAX = 60, items = [];   // #657 대표 「수십 건 고객도 있으니」 — 화면이 접어서 보여 준다(종전 20)
        try {
            // #1155(대표 11/14 「여기선 왜 문**으로 나온거야」) 직원 화면 전용 = 발주 메모함 표(order_memo_preorders · 같은 수집기가 같은 열쇠로 씀 · #1062-B 처럼 읽기만)에서 받는 분·구매자 이름 전체 + 상품주문번호를 붙인다
            //   sms_preorders 는 그대로(성 한 글자 · #610-G) · 묶음(그룹) 꼴·수량 합은 종전 그대로(열쇠 1:1 LEFT JOIN) · 메모함 표가 없는 서버 = 종전 SELECT(성 한 글자)
            //   🔴 이 칸들은 이 목록(직원 화면 응답)에만 — 한 줄 요약(hintLineOf)·알림·초안·AI 는 이 칸을 안 읽는다
            const preSql = memo => `SELECT p.channel, min(p.recipient_initial) AS recipient_initial, bool_or(p.recipient_digits = $1) AS is_r, bool_or(p.buyer_digits = $1) AS is_b,
                    min(COALESCE(p.paid_at, p.created_at)) AS paid_at, bool_and(p.paid_at IS NOT NULL) AS paid_known, array_remove(array_agg(DISTINCT NULLIF(btrim(p.option_text), '')), NULL) AS options, COALESCE(sum(p.qty), 0)::int AS qty
                    ${memo ? `, array_remove(array_agg(DISTINCT NULLIF(regexp_replace(btrim(COALESCE(o.recv_name, '')), '[[:space:]]+', ' ', 'g'), '')), NULL) AS recv_names,
                    array_remove(array_agg(DISTINCT NULLIF(regexp_replace(btrim(COALESCE(o.buyer_name, '')), '[[:space:]]+', ' ', 'g'), '')), NULL) AS buyer_names,
                    array_remove(array_agg(DISTINCT COALESCE(NULLIF(btrim(COALESCE(o.product_order_no, '')), ''), CASE WHEN p.channel = 'naver' THEN NULLIF(p.order_key, '') END)), NULL) AS order_nos` : ''}
                FROM sms_preorders p ${memo ? 'LEFT JOIN order_memo_preorders o ON o.channel = p.channel AND o.order_key = p.order_key' : ''}
                WHERE (p.recipient_digits = $1 OR p.buyer_digits = $1) AND p.miss = 0 AND COALESCE(p.paid_at, p.created_at) >= now() - make_interval(days => $2::int)
                GROUP BY p.channel, p.recipient_digits, p.recipient_initial, (COALESCE(p.paid_at, p.created_at) AT TIME ZONE 'Asia/Seoul')::date ORDER BY min(COALESCE(p.paid_at, p.created_at)) DESC LIMIT 10`;
            let pre;
            try { pre = (await pool.query(preSql(true), [d, c.history_days])).rows; }
            catch (e1) { if (!(e1 && e1.code === '42P01' && /order_memo_preorders/.test(String(e1.message)))) throw e1; pre = (await pool.query(preSql(false), [d, c.history_days])).rows; }
            const nm = a => (Array.isArray(a) ? a : []).map(x => String(x || '').trim().slice(0, 40)).filter(Boolean);
            for (const p of pre) {
                const rn = nm(p.recv_names), bn = nm(p.buyer_names), on = nm(p.order_nos).slice(0, 5);
                items.push({ pre: true, ship_date: null, recipient_name: rn.length ? rn.join(' · ').slice(0, 60) : (p.recipient_initial || null), option_text: (p.options || []).join(' + ') || null, qty: p.qty || null, boxes: null, trackings: [],
                    status_label: null, status_text: null, boxes_detail: [], delivered: false, event_time: null, partner: null, role: p.is_r && p.is_b ? 'both' : (p.is_r ? 'recipient' : 'buyer'), channel: p.channel || null, paid_at: p.paid_at ? new Date(p.paid_at).toISOString() : null,
                    recipient_initial: p.recipient_initial || null, buyer_name: bn.length ? bn.join(' · ').slice(0, 60) : null, order_no: on[0] || null, order_nos: on,
                    ship_plan: await prePlanOf({ pre: true, paid_at: p.paid_at ? new Date(p.paid_at).toISOString() : null, paid_known: !!p.paid_known, option_text: (p.options || []).join(' + ') }) });
            }
        } catch (e) { if (!(e && e.code === '42P01')) log.error('[문자] 구매이력(발송 전) 읽기 실패(무시):', e.message); }
        const g = (await pool.query(`SELECT s.ship_date::text AS ship_date, btrim(min(s.recipient)) AS recipient_name, bool_or(s.phone_digits = $1) AS is_r, bool_or(s.buyer_digits = $1) AS is_b,
                array_agg(s.tracking ORDER BY s.tracking) AS trackings, array_remove(array_agg(DISTINCT NULLIF(btrim(s.partner), '')), NULL) AS partners,
                json_agg(json_build_object('t', s.tracking, 'o', btrim(COALESCE(s.option_text, '')), 'q', s.qty) ORDER BY s.tracking) AS lines,
                array_remove(array_agg(DISTINCT NULLIF(btrim(s.option_text), '')), NULL) AS options, COALESCE(sum(s.qty), 0)::int AS qty
            FROM delivery_shipments s WHERE (s.phone_digits = $1 OR s.buyer_digits = $1) AND s.ship_date >= (now() AT TIME ZONE 'Asia/Seoul')::date - $2::int ${deps.testMode ? '' : "AND COALESCE(s.source, '') NOT LIKE 'verify%'"}
            GROUP BY s.ship_date, regexp_replace(COALESCE(s.recipient, ''), '[[:space:]]+', '', 'g') ORDER BY s.ship_date DESC LIMIT ${MAX + 1}`, [d, c.history_days])).rows;
        const all = [].concat(...g.map(x => x.trackings || [])).filter(Boolean);
        const st = new Map(all.length ? (await pool.query(`SELECT tracking, bucket, label, event_time, delivered, checked_at FROM delivery_status WHERE tracking = ANY($1::text[])`, [all])).rows.map(r => [r.tracking, r]) : []);
        for (const x of g) {
            const trs = (x.trackings || []).filter(Boolean); const ss = trs.map(t => st.get(t) || null);
            const pend = ss.findIndex(v => !(v && v.delivered)); const rep1 = ss[pend >= 0 ? pend : 0] || null;   // 안 끝난 상자가 있으면 그 상자가 대표(lookup.fillStatus 와 같은 규칙)
            // #657 송장 한 줄 = 그 송장의 품목·수량·상태(대표 「송장별 품목 다른 경우도 그 품목이랑 송장 뜨는 거지?」) — 묶음 칸(option_text·trackings·status_label)은 종전 그대로
            const detail = (Array.isArray(x.lines) ? x.lines : []).map(ln => {
                const tr = String(ln && ln.t == null ? '' : ln.t).replace(/[^0-9]/g, ''); if (!/^\d{10,12}$/.test(tr)) return null;
                const v = st.get(ln.t) || null; const lab = v ? (v.bucket || v.label || null) : null; const dv = !!(v && v.delivered);
                return { tracking: tr, option_text: String(ln.o || '').slice(0, 200) || null, qty: Number(ln.q) > 0 ? Number(ln.q) : null, status_label: lab, status_text: staffStatusText(lab, x.ship_date, dv, v ? v.checked_at : null), delivered: dv, event_time: v ? (v.event_time || null) : null };
            }).filter(Boolean).slice(0, 20);
            items.push({ pre: false, status_text: staffStatusText(rep1 ? (rep1.bucket || rep1.label || null) : null, x.ship_date, trs.length > 0 && pend < 0, rep1 ? rep1.checked_at : null), boxes_detail: detail, ship_date: x.ship_date, recipient_name: String(x.recipient_name || '').replace(/\s+/g, ' ').trim().slice(0, 40) || null, option_text: (x.options || []).join(' + ') || null, qty: x.qty || null, boxes: trs.length,
                trackings: [...new Set(trs.map(t => String(t).replace(/[^0-9]/g, '')).filter(t => /^\d{10,12}$/.test(t)))].slice(0, 5), status_label: rep1 ? (rep1.bucket || rep1.label || null) : null, delivered: trs.length > 0 && pend < 0,
                event_time: rep1 ? (rep1.event_time || null) : null, partner: (x.partners || []).join(' · ') || null, role: x.is_r && x.is_b ? 'both' : (x.is_r ? 'recipient' : 'buyer') });
        }
        return { items: items.slice(0, MAX), more: items.length > MAX };
    }
    app.get('/api/sms/images/:id', authMiddleware, wrap(async (req, res) => {
        const id = parseInt(req.params.id, 10); if (!id) return res.status(400).end();
        const r = (await pool.query(`SELECT content_type, data FROM sms_images WHERE id = $1 AND purged_at IS NULL AND data IS NOT NULL`, [id])).rows[0];
        if (!r) return res.status(404).json({ ok: false, error: '사진이 없어요(보관 기간이 지났을 수 있어요)' });
        res.set('content-type', r.content_type || 'image/jpeg'); res.set('cache-control', 'private, max-age=3600'); res.send(r.data);
    }));
    const who = req => ({ id: req.user.id, name: req.user.name || req.user.username || '' });
    // #683(대표 「고」) 「○○님이 입력 중..」 — 같은 대화를 연 다른 직원에게 보여 주는 표시일 뿐(막는 것 없음). 메모리에만 둔다: DB 쓰기·audit 0.
    //   Render 인스턴스 1개 전제 · 재시작하면 비워짐(30초짜리라 무해). 마지막 on 신호 뒤 typing_ttl_sec(기본 30) 지나면 풀림 · 답·처리함·끝내기를 하면 그 직원 것은 바로 풀림.
    const _typing = new Map();   // 대화 번호 → Map(계정 번호 → { name, at })
    let _typingSwept = 0;
    const typingTtl = () => ((_cfgCache && _cfgCache.typing_ttl_sec) || TYPING_TTL_MS / 1000) * 1000;   // 설정은 틱이 읽어 둔 것만 본다(여기서 DB 를 읽지 않는다 — 화면이 3초마다 물음)
    function typingSweep(force) {   // 지난 것 비움(Map 이 끝없이 자라지 않게 · 1분에 한 번 또는 500 대화 넘으면)
        const now = Date.now(); if (!force && now - _typingSwept < 60000 && _typing.size < 500) return; _typingSwept = now; const ttl = typingTtl();
        for (const [tid, m] of _typing) { for (const [uid, v] of m) if (now - v.at > ttl) m.delete(uid); if (!m.size) _typing.delete(tid); }
    }
    function typingClear(threadId, uid) { const m = _typing.get(Number(threadId)); if (!m) return; m.delete(Number(uid)); if (!m.size) _typing.delete(Number(threadId)); }
    function typingOf(threadId, me) { const m = _typing.get(Number(threadId)); if (!m) return []; const now = Date.now(), ttl = typingTtl(), out = []; for (const [uid, v] of m) if (uid !== Number(me) && now - v.at <= ttl) out.push({ id: uid, name: v.name }); return out; }
    async function queueStaffReply(t, text, req, kind) {
        // #1116(대표 11/11 직원 긴 답이 「3.」 에서 조용히 잘림 → 「한 통은 한 통으로」) 900바이트 넘는 직원 글 = 자르지도 나누지도 않고 한 통(상한 STAFF_MAX_BYTES 는 라우트가 먼저 거름)
        //   900바이트 이하 = 종전과 바이트 동일(smsSafe 결과 → splitForSms(max_chars) · 설정 1000 이면 늘 1통)
        const full = staffFull(text);
        const long = !!(safeMod && typeof safeMod.smsBytes === 'function') && safeMod.smsBytes(full) > 900;
        const body = long ? full : smsSafe(text); if (!body) return null;
        const c = await cfg(); const pieces = long ? [body] : splitForSms(body, c.max_chars);   // 직원·초안 발송도 봇 답과 같이 max_chars 조각(워커2 지적 · b-2 뒤 1000 으로 올리면 한 통)
        // #1184 B8(점검 #1183): 직원 답·새 문자 = 같은 대화에 같은 글이 60초 안에 또 오면(두 번 누름 · 요청이 끊긴 뒤 다시 누름) 새로 넣지 않고 앞 것을 돌려준다
        //   (톡톡 talkSend 막이와 같은 꼴 — 대화 열쇠로 잠근 채 보고 넣음 · 초안 보내기·자동 답 길은 무변경)
        const lk = (kind === 'staff' || kind === 'staff_new') ? await pool.connect() : null;
        try {
        if (lk) {
            await lk.query('BEGIN'); await lk.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, ['sms1184:' + t.id]);
            const prev = (await lk.query(`SELECT * FROM sms_messages WHERE thread_id = $1 AND direction = 'out' AND sender = 'staff_desk' AND body = $2 AND state NOT IN ('cancelled', 'failed') AND (created_at > NOW() - interval '60 seconds' OR (state = 'sending' AND fail_reason IN ('gw_wait', 'aligo_try'))) ORDER BY id ASC LIMIT 1`, [t.id, pieces[0]])).rows[0];
            if (prev) return Object.assign(prev, { dup: true });
        }
        let m = null;
        for (let i = 0; i < pieces.length; i++) { const x = await addMessage({ thread_id: t.id, direction: 'out', kind: 'sms', body: pieces[i], sender: 'staff_desk', state: 'queued', rule_kind: kind || null, priority: Math.max(0, 9 - i), ai_json: { part: i + 1, parts: pieces.length }, send_after: new Date() }); if (!m) m = x; }
        await pool.query(`UPDATE sms_messages SET state = 'cancelled', fail_reason = 'cancelled:staff_desk' WHERE thread_id = $1 AND direction = 'out' AND state = 'queued' AND sender <> 'staff_desk'`, [t.id]);
        await setThread(t.id, { status: 'staff_replied', staff_user_id: req.user.id, staff_name: who(req).name, handled_at: new Date(), draft_text: null, draft_kind: null, ask_kind: null, ask_at: null, staff_why: null, staff_read_at: SQL_NOW, done_json: null });
        await writeAudit({ action: 'create', targetType: 'sms_reply', targetId: m.id, changes: { after: { thread: t.id, kind: kind || 'staff', bytes: byteLen(body) } }, source: 'sms', actor: who(req) });
        typingClear(t.id, req.user.id);   // #683 답이 나가면 입력 중 풀림(reply · send-draft)
        return m;
        } finally { if (lk) { await lk.query('COMMIT').catch(() => { }); lk.release(); } }   // #1184 B8 잠금 풀기(잠금 묶음은 읽기만 · 넣기는 종전 그대로 바로 저장)
    }
    async function cancelPendingExcept(threadId, keepId) { await pool.query(`UPDATE sms_messages SET state = 'cancelled', fail_reason = 'cancelled:staff_desk' WHERE thread_id = $1 AND direction = 'out' AND state = 'queued' AND id <> $2`, [threadId, keepId]); }
    const loadThread = async (req, res) => { const id = parseInt(req.params.id, 10); const t = id ? (await pool.query(`SELECT * FROM sms_threads WHERE id = $1`, [id])).rows[0] : null; if (!t) { res.status(404).json({ ok: false, error: '없는 대화예요' }); return null; } return t; };
    app.post('/api/sms/threads/:id/reply', authMiddleware, wrap(async (req, res) => {
        const t = await loadThread(req, res); if (!t) return;
        const text = String(req.body && req.body.text || '').trim(); if (!text) return res.status(400).json({ ok: false, error: '보낼 글이 비었어요' });
        const c = await cfg(); if (!c.enabled) return res.status(409).json({ ok: false, error: '문자 연동이 꺼져 있어요(설정 sms_gateway.enabled)' });
        { const tl = staffTooLong(text); if (tl) return res.status(400).json(tooLongMsg(tl)); }   // #1116 상한 넘음 = 보내지 않고 알림(자르기·나누기 0)
        const m = await queueStaffReply(t, text, req, 'staff'); if (!m) return res.status(400).json({ ok: false, error: '문자로 보낼 글자가 없어요(이모지만 있으면 지워져요)' }); res.json({ ok: true, message_id: m.id, dup: !!m.dup });   // #1184 B8-b dup = 60초 안 같은 글(새로 안 넣음)
    }));
    // #688(대표 「고」 10/14): 우리가 먼저 보내기 — 문자가 온 적 없는 번호(또는 아무 번호)에 에이전트 오피스에서 새 문자. 폰 삼성 메시지로 손 발송은 서버에 안 남아(SMSGate 한계) 「보내기는 전부 여기서」.
    //   { phone, text } → 번호 정규화(받는 길과 같은 normalizePhone · 휴대폰 번호만) → 대화 찾기/만들기(threadFor) → 직원 답과 같은 길(queueStaffReply · sender staff_desk · 기존 발송 틱·한도·audit · 봇은 그 대화에 30분 침묵).
    //   돌려주는 값 = { ok, thread_id, message_id, created(새 대화인지) } — 화면은 thread_id 로 그 대화를 바로 연다. 시험 번호(0999…)는 testMode 가 아니면 거절(실제 직원이 시험 줄을 만들지 않게).
    const MOBILE_RE = /^01[016789]\d{7,8}$/;
    app.post('/api/sms/send', authMiddleware, wrap(async (req, res) => {
        const digits = normalizePhone(req.body && req.body.phone);
        const text = String(req.body && req.body.text || '').trim();
        if (!digits) return res.status(400).json({ ok: false, error: '받는 분 번호를 적어 주세요' });
        if (isTestDigits(digits)) { if (!deps.testMode) return res.status(400).json({ ok: false, error: '그 번호(0999…)는 검증용이라 보낼 수 없어요' }); }   // 검증(testMode)만 시험 번호로 보냄
        else if (!MOBILE_RE.test(digits)) return res.status(400).json({ ok: false, error: '휴대폰 번호(010-0000-0000 꼴)만 보낼 수 있어요' });
        if (!text) return res.status(400).json({ ok: false, error: '보낼 글이 비었어요' });
        const c = await cfg(); if (!c.enabled) return res.status(409).json({ ok: false, error: '문자 연동이 꺼져 있어요(설정 sms_gateway.enabled)' });
        { const tl = staffTooLong(text); if (tl) return res.status(400).json(tooLongMsg(tl)); }   // #1116 대화 만들기 전에 거름
        const before = (await pool.query(`SELECT id FROM sms_threads WHERE phone_digits = $1`, [digits])).rows[0];
        const t = await threadFor(digits);
        const m = await queueStaffReply(t, text, req, 'staff_new'); if (!m) return res.status(400).json({ ok: false, error: '문자로 보낼 글자가 없어요(이모지만 있으면 지워져요)' });
        const parts = Number(m.ai_json && m.ai_json.parts) || 1;
        const fresh = (await pool.query(`SELECT t.*, ${UNREAD_SQL} AS unread, ${LAST_IN_SQL} AS last_in_id FROM sms_threads t WHERE t.id = $1`, [t.id])).rows[0] || t;   // #1453 last_in_id = [읽음 표시] 기준
        res.json({ ok: true, thread_id: t.id, message_id: m.id, created: !before, parts, phone_tail: phoneTail(digits), thread: pub(fresh), dup: !!m.dup });   // thread = 목록 줄과 같은 꼴(워커2 화면 계약)
    }));
    app.post('/api/sms/threads/:id/send-draft', authMiddleware, wrap(async (req, res) => {
        const t = await loadThread(req, res); if (!t) return;
        const c = await cfg(); if (!c.enabled) return res.status(409).json({ ok: false, error: '문자 연동이 꺼져 있어요' });
        // #635-C: 화면이 「내가 본 초안 글」(body.seen)을 같이 보내면 DB 초안과 같을 때만 보낸다 — 폴링 사이 손님 글이 와 초안이 바뀌면 직원이 못 본 글이 나가던 구멍. seen 이 없으면(옛 화면) 종전 그대로
        const seen = (req.body && typeof req.body.seen === 'string') ? req.body.seen : null;
        const WS = `E' \\n\\r\\t'`;   // 앞뒤 빈칸·줄바꿈은 무시하고 견준다
        const taken = (await pool.query(`WITH old AS (SELECT id, draft_text, draft_kind FROM sms_threads WHERE id = $1 AND draft_text IS NOT NULL AND ($2::text IS NULL OR btrim(draft_text, ${WS}) = btrim($2::text, ${WS})) FOR UPDATE)
            UPDATE sms_threads t SET draft_text = NULL FROM old WHERE t.id = old.id RETURNING old.draft_text, old.draft_kind`, [t.id, seen])).rows[0];   // 두 사람이 동시에 눌러도 한 번만(RETURNING 은 새 값이라 옛 값은 CTE 로)
        if (!taken && seen !== null) {   // 초안이 바뀌었거나 사라짐 → 보내지 않고 지금 초안을 돌려준다(화면이 새 초안을 보여 주고 다시 누르게)
            const cur = (await pool.query(`SELECT draft_text, draft_kind FROM sms_threads WHERE id = $1`, [t.id])).rows[0] || {};
            return res.status(409).json({ ok: false, error: 'draft_changed', draft_text: cur.draft_text || null, draft_kind: cur.draft_text ? (cur.draft_kind || null) : null });
        }
        if (!taken) return res.status(409).json({ ok: false, error: '보낼 초안이 없어요(이미 보냈을 수 있어요)' });
        const m = await queueStaffReply(t, taken.draft_text, req, 'draft:' + (taken.draft_kind || '')); if (!m) return res.status(400).json({ ok: false, error: '초안에 문자로 보낼 글자가 없어요' }); res.json({ ok: true, message_id: m.id });
    }));
    // #1109(대표 11/11 「초안 만들기를 눌러야 만들 수 있도록」) [초안 만들기] = 그 대화의 마지막 손님 글(사진 포함)로 답 엔진(makeAnswer · 규칙 → 사진 판독 → AI · #1065·#1077 확정 글)을 한 번 —
    //   초안 모드처럼(약속 글도 초안 · 자동 발송 0) · 하루 상한·자동 AI 스위치(auto_draft_ai)와 무관 · draft_text·draft_kind 만 쓴다(status·staff_why 는 그대로 = 미처리 판정 안 흔듦) · 같은 대화 연타 = 409
    const _drafting = new Set();
    const DRAFT = require('../inbox-talk-draft-note.js');
    // #1109 ② 문자 대화 → 톡톡 초안 엔진 입력(message_logs 줄 꼴로 옮김 · 최근 7일은 엔진이 거름) · 채널 'talk_draft' 재사용 + 문자 머리 한 줄 · 결과 = cleanDraft(「[사람]」 거름·금액 자리표) → smsSafe(이모지 뺌)
    const SMS_CTX_HEAD = '[채널 — 이 대화는 회사 휴대폰 문자입니다 · 「톡톡」 「스마트스토어」 낱말 대신 「문자」 · 이모지는 쓰지 마세요(ㅠ ^^ 는 됨) · 다른 곳으로 연락하라고 하지 마세요]\n';
    async function contextDraft(t) {
        if (typeof qnaGenerate !== 'function') return null;
        const rows = (await pool.query(`SELECT m.id, m.direction, m.sender, m.body, (SELECT count(*)::int FROM sms_images i WHERE i.message_id = m.id) AS nimg, EXTRACT(EPOCH FROM (now() - m.created_at)) / 86400 AS age
            FROM sms_messages m WHERE m.thread_id = $1 AND m.created_at > now() - interval '7 days' AND (m.direction = 'in' OR m.state NOT IN ('cancelled','failed')) AND COALESCE(m.bucket, 'other') NOT IN ('otp','ad','carrier')
            ORDER BY m.id DESC LIMIT 40`, [t.id])).rows.reverse();
        const logRows = rows.map(m => m.direction === 'in'
            ? { id: m.id, message: String(m.body || '').trim() || (m.nimg ? '[이미지 전송]' : ''), image_url: m.nimg ? 'sms-image' : null, answered: false, bot_response: '', staff_response: '', age: Number(m.age) }
            : (m.sender === 'bot' ? { id: m.id, message: '', answered: true, bot_response: String(m.body || ''), staff_response: '', age: Number(m.age) } : { id: m.id, message: '', answered: false, bot_response: '', staff_response: String(m.body || ''), age: Number(m.age) }));
        const ctx = DRAFT.buildInput(logRows, s => (String(s || '').trim() ? [{ body: String(s) }] : []));
        if (!ctx) return null;
        const g = await qnaGenerate(SMS_CTX_HEAD + ctx.input, null, undefined, 'talk_draft');
        const body = g && DRAFT.cleanDraft(g.answer, ctx.staffAmounts, { noHello: ctx.hasOurReply });
        const text = body ? smsSafe(String(body).replace(/스마트스토어\s*톡톡|네이버\s*톡톡|톡톡/g, '문자')) : '';
        return text ? { text, kind: 'ai', why: 'context_draft' } : null;
    }
    // #1151(대표 11/14) 송장번호 요청 글(우리 마지막 답 뒤 손님 글 최대 3통 중 하나라도 server.js invoiceReq) = 보낸 번호의 최근 7일 송장 목록 고정 초안(AI 0)
    //   null = 요청 아님(종전 길 그대로) · { note } = 요청인데 기록 없음(종전 초안 + 직원 줄) · { text, note } = 목록 초안
    const invMod = (() => { try { return require('../invoice-reply.js'); } catch (e) { return null; } })();
    async function invoiceDraft(t, msg) {
        if (!invMod || typeof deps.invoiceReq !== 'function') return null;
        const recent = (await pool.query(`SELECT body FROM sms_messages WHERE thread_id = $1 AND direction = 'in' AND COALESCE(bucket, 'other') NOT IN ('otp','ad','carrier') AND created_at > now() - interval '7 days'
            AND id > COALESCE((SELECT max(id) FROM sms_messages WHERE thread_id = $1 AND direction = 'out' AND state NOT IN ('cancelled','failed')), 0) ORDER BY id DESC LIMIT 3`, [t.id])).rows.map(x => x.body);
        if (!recent.some(x => deps.invoiceReq(x))) return null;   /* 워커3 점검: 최근 7일 안 글만(옛 요청에 오늘 다른 글이 와도 목록 초안 X) */
        const rows = await invMod.findShipments(pool, t.phone_digits, { testMode: !!deps.testMode });
        if (!rows.length) return { note: invMod.NOTE.not_found() };
        const c = invMod.compose(rows, 'sms', safeMod && safeMod.smsBytes);
        return { text: staffFull(c.text), note: invMod.NOTE.sms_found(t.phone_digits, c.total), n: c.total };
    }
    app.post('/api/sms/threads/:id/draft', authMiddleware, wrap(async (req, res) => {
        const t = await loadThread(req, res); if (!t) return;
        const c = await cfg(); if (!c.enabled) return res.status(409).json({ ok: false, error: '문자 연동이 꺼져 있어요' });
        if (_drafting.has(t.id)) return res.status(409).json({ ok: false, error: '초안을 만드는 중이에요', code: 'busy' });
        _drafting.add(t.id);
        try {
            const msg = (await pool.query(`SELECT * FROM sms_messages WHERE thread_id = $1 AND direction = 'in' AND COALESCE(bucket, 'other') NOT IN ('otp','ad','carrier') ORDER BY id DESC LIMIT 1`, [t.id])).rows[0];
            if (!msg) return res.status(400).json({ ok: false, error: '손님 글이 없어 초안을 만들 수 없어요', code: 'no_message' });
            const imgs = (await pool.query(`SELECT content_type, data FROM sms_images WHERE message_id = $1 AND data IS NOT NULL ORDER BY id`, [msg.id])).rows.map(x => ({ contentType: x.content_type, data: x.data.toString('base64') }));
            let inv = null; try { inv = await invoiceDraft(t, msg); } catch (e) { log.error('[문자] 송장 안내 초안 실패(종전 초안으로):', e.message); inv = null; }
            if (inv && inv.text) {   // #1151 목록 초안 = AI 없이 바로 저장(하루 상한·AI 무관)
                const text = await helloTrim(t, inv.text);
                await pool.query(`UPDATE sms_threads SET draft_text = $2, draft_kind = $3, updated_at = now() WHERE id = $1`, [t.id, text, 'invoice']);
                await writeAudit({ action: 'update', targetType: 'sms_thread', targetId: t.id, changes: { after: { draft_made: true, kind: 'invoice', why: 'invoice_list', n: inv.n } }, source: 'sms', actor: who(req) }).catch(() => { });
                return res.json({ ok: true, draft_text: text, draft_kind: 'invoice', invoice_note: inv.note, thread: pub(await withUnread(t.id)) });
            }
            const invNote = inv && inv.note ? { invoice_note: inv.note } : {};
            const cDraft = Object.assign({}, c, { mode: 'draft' });
            let ans;
            // #1109 ② 첫 불만 글은 대표 확정 글(#1065·#1077) 먼저 · 이미 우리가 답한 뒤(7일 안)의 불만 글(보상·반품 요구 등)은 바로 맥락 초안
            const priorOut = msg.bucket === 'claim' && (await pool.query(`SELECT 1 FROM sms_messages WHERE thread_id = $1 AND direction = 'out' AND state NOT IN ('cancelled','failed') AND id < $2 AND created_at > now() - interval '7 days' LIMIT 1`, [t.id, msg.id])).rowCount > 0;
            if (priorOut) { try { ans = await contextDraft(t); } catch (e) { log.error('[문자] 맥락 초안 실패:', e.message); return res.status(502).json({ ok: false, error: '초안을 만들지 못했어요(AI 오류) — 직접 적어 주세요', code: 'ai_error' }); } if (!ans) return res.json(Object.assign({ ok: false, code: 'no_draft', error: '초안을 만들지 못했어요 — 직접 적어 주세요' }, invNote)); }
            else try { ans = await makeAnswer(t, msg, cDraft, {},{ bodyText: String(msg.body || ''), images: imgs, aiOpts: { noAi: false, aiUsed: false, manual: true } }); }
            catch (e) { log.error('[문자] 초안 만들기(누름) 실패:', e.message); return res.status(502).json({ ok: false, error: '초안을 만들지 못했어요(AI 오류) — 직접 적어 주세요', code: 'ai_error' }); }
            // #1181(대표 11/17) 누름 초안에서만 = 주문이 여러 건이라 「받는 분 성함」 되묻기(kind ask · why many)가 나오면 되묻기 대신 손님 글에 답하는 초안
            //   불만 글 = 주문 하나일 때와 같은 대표 확정 첫 불만 글(#1065·#1077 rules.claimText · 30일 안 보낸 불만 답이 있으면 맥락 초안) · 그 밖 = 맥락 초안(contextDraft) · 실패·빈 값 = 종전 no_draft
            //   자동 답·자동 초안 길(수집 때 makeAnswer · #650 ④ 자동 되묻기)은 무변경
            if (ans && ans.kind === 'ask' && ans.why === 'many') {
                let alt = null;
                if (msg.bucket === 'claim' && rulesMod && typeof rulesMod.claimText === 'function') {
                    const ct = rulesMod.claimText({ text: String(msg.body || ''), hasPhoto: await photoRecent(t.id) });   // #1182
                    const sentClaim = await claimSentRecent(t.id);
                    if (ct && !sentClaim) alt = { text: smsSafe(ct), kind: 'rule', rule_kind: 'claim', why: 'many_manual_claim' };
                }
                if (!alt) {
                    try { alt = await contextDraft(t); } catch (e) { log.error('[문자] 맥락 초안 실패:', e.message); return res.status(502).json({ ok: false, error: '초안을 만들지 못했어요(AI 오류) — 직접 적어 주세요', code: 'ai_error' }); }
                    if (!alt) return res.json(Object.assign({ ok: false, code: 'no_draft', error: '초안을 만들지 못했어요 — 직접 적어 주세요' }, invNote));
                    alt.why = 'many_manual';
                }
                ans = alt;
            }
            if (!ans || ans.toStaff || !ans.text) {   // #1109 ② 엔진이 사람 몫(불만 재발·보상/반품 요구·요청·전화·계좌·AI 넘김 등)으로 넘기면 = 톡톡 초안 엔진으로 맥락 초안
                let ctxAns = null;
                try { ctxAns = await contextDraft(t); } catch (e) { log.error('[문자] 맥락 초안 실패:', e.message); return res.status(502).json({ ok: false, error: '초안을 만들지 못했어요(AI 오류) — 직접 적어 주세요', code: 'ai_error' }); }
                if (!ctxAns) return res.json(Object.assign({ ok: false, code: 'no_draft', error: '초안을 만들지 못했어요 — 직접 적어 주세요' }, invNote));
                ans = ctxAns;
            }
            ans.text = await helloTrim(t, ans.text);   // #1109 우리 글이 이미 있는 대화 = 첫머리 인사 뗌
            await pool.query(`UPDATE sms_threads SET draft_text = $2, draft_kind = $3, updated_at = now() WHERE id = $1`, [t.id, ans.text, ans.kind || null]);
            await writeAudit({ action: 'update', targetType: 'sms_thread', targetId: t.id, changes: { after: { draft_made: true, kind: ans.kind || null, why: ans.why || null } }, source: 'sms', actor: who(req) }).catch(() => { });
            res.json(Object.assign({ ok: true, draft_text: ans.text, draft_kind: ans.kind || null, thread: pub(await withUnread(t.id)) }, invNote));
        } finally { _drafting.delete(t.id); }
    }));
    // #1109-b(대표 11/11 폴드7 「지우면 없어져야 해 · 초안 누르고 남기면 그대로 초안으로」) [지우기] = 답 칸 글이 지금 서버 초안 그대로면 서버 초안도 비움(누른 초안·봇 자동 초안 가리지 않음)
    //   seen = 화면이 본 서버 초안 · 다르면(그 사이 다른 사람이 새 초안) 안 지움 · 지운 뒤 손님 글이 마지막(아직 안 답함)이면 미처리에 남게 사유 없을 때 no_draft(「직원 답 필요」)·staff_needed
    //   우리 답이 마지막(이미 답함)이면 초안만 비움 = 초안 칩·미처리에서 빠짐 · 종전 「봇 자동 초안 대화는 안 비움」 가드는 이 꼴로 바꿈(워커3 점검 틈 = 지우면 미처리에서 사라짐 → no_draft 로 막음)
    app.post('/api/sms/threads/:id/draft-clear', authMiddleware, wrap(async (req, res) => {
        const t = await loadThread(req, res); if (!t) return;
        const seen = (req.body && typeof req.body.seen === 'string') ? req.body.seen : null; if (seen === null) return res.status(400).json({ ok: false, error: 'seen 이 필요해요' });
        const WS = `E' \\n\\r\\t'`;
        const r = await pool.query(`UPDATE sms_threads t SET draft_text = NULL, draft_kind = NULL, updated_at = now(),
            staff_why = CASE WHEN t.staff_why IS NULL AND t.status NOT IN ('closed','ignored') AND ${CUST_LAST_SQL} THEN 'no_draft' ELSE t.staff_why END,
            status = CASE WHEN t.staff_why IS NULL AND t.status NOT IN ('closed','ignored') AND ${CUST_LAST_SQL} THEN 'staff_needed' ELSE t.status END
            WHERE t.id = $1 AND t.draft_text IS NOT NULL AND btrim(t.draft_text, ${WS}) = btrim($2::text, ${WS}) RETURNING t.id, t.status, t.staff_why`, [t.id, seen]);
        if (r.rowCount) await writeAudit({ action: 'update', targetType: 'sms_thread', targetId: t.id, changes: { before: { status: t.status, staff_why: t.staff_why || null, draft_kind: t.draft_kind || null }, after: { draft_cleared: true, status: r.rows[0].status, staff_why: r.rows[0].staff_why || null } }, source: 'sms', actor: who(req) }).catch(() => { });
        res.json({ ok: true, cleared: r.rowCount > 0, thread: pub(await withUnread(t.id)) });
    }));
    app.post('/api/sms/threads/:id/handled', authMiddleware, wrap(async (req, res) => {
        const t = await loadThread(req, res); if (!t) return;
        const cancelled = await cancelPending(t.id, 'handled');
        await setThread(t.id, { status: 'staff_replied', staff_user_id: req.user.id, staff_name: who(req).name, handled_at: new Date(), draft_text: null, draft_kind: null, ask_kind: null, ask_at: null, staff_why: null, staff_read_at: SQL_NOW, done_json: null });
        typingClear(t.id, req.user.id);   // #683
        res.json({ ok: true, cancelled });
    }));
    // #675(대표 10/12 실물 — 사진 손님을 전화로 처리했는데 문자 「미처리」가 안 빠짐): [처리함] = 사람 몫 표시를 내린다(답 글 없이) · undo = 되돌림
    //   처리함 = 종전 [처리함](handled)과 같은 잠금(staff_replied · 봇 침묵 · staff_lock_hours 뒤 저절로 끝) + 그때의 사유·상태·초안을 done_json 에 적어 둔다.
    //   손님이 새 글을 보내면 평소대로 다시 판정된다(잠금 중 재수신 길) — 그 뒤에는 되돌릴 수 없다(409).
    const openCount = async () => (await pool.query(`SELECT count(*)::int AS n FROM sms_threads t WHERE ${OPEN_SQL}`)).rows[0].n;
    const withUnread = async id => (await pool.query(`SELECT t.*, ${UNREAD_SQL} AS unread, ${LAST_IN_SQL} AS last_in_id FROM sms_threads t WHERE t.id = $1`, [id])).rows[0];   // #1453 last_in_id = [읽음 표시] 기준(처리함·초안 응답도 목록 줄과 같은 꼴)
    // #1455 [처리함] 한 건(/threads/:id/done)과 묶음(/api/sms/done-many)이 같이 쓰는 처리 — 뜻이 갈리지 않게 여기 한 곳(보내려던 봇 답 취소 포함)
    //   대표 12/16 「느려지지 않게」: 대화마다 SQL 을 돌리지 않는다 = 취소 1문장 + 대화 갱신 1문장 + 감사 기록 1건(건수가 늘어도 그대로)
    async function doneApplyMany(ts, req) {   // ts = 사람 몫(humanOf)인 대화 줄들 → { n, cancelled }
        ts = ts.filter(humanOf); if (!ts.length) return { n: 0, cancelled: 0 };   // #695: 초안만 남은 대화도 [처리함]으로 내릴 수 있다(사유 없음 · why null 로 적어 둠)
        const me = who(req), at = new Date().toISOString(), ids = ts.map(t => t.id);
        const keeps = ts.map(t => JSON.stringify({ why: t.staff_why || null, status: t.status, draft_text: t.draft_text || null, draft_kind: t.draft_kind || null, by: me.name, by_id: req.user.id, at, last_in_at: t.last_in_at ? new Date(t.last_in_at).toISOString() : null }));
        const c = await pool.query(`UPDATE sms_messages SET state = 'cancelled', fail_reason = 'cancelled:handled' WHERE id IN (SELECT id FROM sms_messages WHERE thread_id = ANY($1::int[]) AND direction = 'out' AND state = 'queued' ORDER BY id FOR UPDATE) RETURNING id`, [ids]);   // 줄을 id 순으로 잠근 뒤(두 직원 동시 묶음이 서로 물리지 않게)   // cancelPending(·, 'handled') 와 같은 표식
        await pool.query(`UPDATE sms_threads t SET status = 'staff_replied', staff_user_id = $3, staff_name = $4, handled_at = now(), draft_text = NULL, draft_kind = NULL, ask_kind = NULL, ask_at = NULL, staff_why = NULL, staff_read_at = now(), done_json = v.j::jsonb, updated_at = now()
            FROM unnest($1::int[], $2::text[]) AS v(id, j) WHERE t.id = v.id AND t.id IN (SELECT id FROM sms_threads WHERE id = ANY($1::int[]) ORDER BY id FOR UPDATE)`, [ids, keeps, req.user.id, me.name]);
        await writeAudit(ts.length === 1 ? { action: 'update', targetType: 'sms_thread', targetId: ts[0].id, changes: { after: { done: true, why: ts[0].staff_why || null } }, source: 'sms', actor: me }
            : { action: 'update', targetType: 'sms_thread', targetId: null, changes: { after: { done_many: ts.length, cancelled: c.rowCount || 0, ids: ids.slice(0, 20) } }, source: 'sms', actor: me });
        return { n: ts.length, cancelled: c.rowCount || 0 };
    }
    const doneUndoWhy = t => { const k = t.done_json;
        if (!k || (!k.why && !k.draft_text)) return '되돌릴 것이 없어요';   // #695: 초안만 있던 대화의 되돌리기(why null · 초안 복구)
        const sameIn = String(k.last_in_at || '') === String(t.last_in_at ? new Date(t.last_in_at).toISOString() : '');
        return (t.status !== 'staff_replied' || t.staff_why || !sameIn) ? '그 뒤 손님 글이 와서(또는 답을 보내서) 되돌릴 수 없어요' : ''; };
    async function doneUndoMany(ts, req) {   // ts = doneUndoWhy 가 빈 대화 줄들
        if (!ts.length) return 0;
        const k = ts.map(t => t.done_json);
        await pool.query(`UPDATE sms_threads t SET status = v.st, staff_why = v.why, draft_text = v.dt, draft_kind = v.dk, done_json = NULL, updated_at = now()
            FROM unnest($1::int[], $2::text[], $3::text[], $4::text[], $5::text[]) AS v(id, st, why, dt, dk) WHERE t.id = v.id AND t.id IN (SELECT id FROM sms_threads WHERE id = ANY($1::int[]) ORDER BY id FOR UPDATE)`, [ts.map(t => t.id), k.map(x => x.status || 'staff_needed'), k.map(x => x.why || null), k.map(x => x.draft_text || null), k.map(x => x.draft_kind || null)]);
        await writeAudit(ts.length === 1 ? { action: 'update', targetType: 'sms_thread', targetId: ts[0].id, changes: { after: { done: false, why: k[0].why } }, source: 'sms', actor: who(req) }
            : { action: 'update', targetType: 'sms_thread', targetId: null, changes: { after: { done_many_undo: ts.length, ids: ts.slice(0, 20).map(t => t.id) } }, source: 'sms', actor: who(req) });
        return ts.length;
    }
    app.post('/api/sms/threads/:id/done', authMiddleware, wrap(async (req, res) => {
        const t = await loadThread(req, res); if (!t) return;
        const undo = !!(req.body && req.body.undo === true);
        typingClear(t.id, req.user.id);   // #683
        if (!undo) {
            const r = await doneApplyMany([t], req);
            if (!r.n) return res.json({ ok: true, done: false, noop: true, thread: pub(await withUnread(t.id)), open_threads: await openCount(), cancelled: 0 });
            return res.json({ ok: true, done: true, thread: pub(await withUnread(t.id)), open_threads: await openCount(), cancelled: r.cancelled });
        }
        const why = doneUndoWhy(t);
        if (why) return res.status(409).json({ ok: false, error: why });
        await doneUndoMany([t], req);
        res.json({ ok: true, done: false, thread: pub(await withUnread(t.id)), open_threads: await openCount(), cancelled: 0 });
    }));
    // #1455(대표 12/16) 미처리 여럿 지우기 — 고른 미처리 대화를 한 번에 [처리함](한 건과 같은 doneApply) · 직원 누구나 · 한 번에 DONE_MAX 건
    //   items [{ id, seen }] · seen = 고른 순간 화면이 본 마지막 손님 글 id → 그 뒤 손님 새 글이 왔으면 건너뜀(skipped_new) · 지금 미처리가 아니면 건너뜀
    //   undo: true = 한 건 되돌리기(doneUndo)와 같은 조건(그 사이 손님 글·답이 있으면 그대로 둠) · 🔴 취소된 봇 답은 되돌려도 살아나지 않는다 → 응답 cancelled 건수를 화면이 알림
    const DONE_MAX = 200;
    app.post('/api/sms/done-many', authMiddleware, wrap(async (req, res) => {
        const raw = req.body && Array.isArray(req.body.items) ? req.body.items : []; const undo = !!(req.body && req.body.undo === true);
        const none = undo ? '되돌릴 것이 없어요' : '지울 미처리 대화를 골라 주세요';
        if (!raw.length) return res.status(400).json({ ok: false, error: none });
        if (raw.length > DONE_MAX) return res.status(400).json({ ok: false, error: `한 번에 ${DONE_MAX}건까지 할 수 있어요` });
        const m = new Map(); for (const x of raw) { const id = Number(x && x.id), sn = Number(x && x.seen); if (Number.isInteger(id) && id > 0) m.set(id, Number.isInteger(sn) && sn >= 0 ? sn : null); }
        if (!m.size) return res.status(400).json({ ok: false, error: none });
        const rows = (await pool.query(`SELECT t.*, ${LAST_IN_SQL} AS last_in_id FROM sms_threads t WHERE t.id = ANY($1::int[])`, [[...m.keys()]])).rows;
        const by = new Map(rows.map(t => [t.id, t])); const go = []; let fresh = 0, skipped = 0;
        for (const [id, seen] of m) {
            const t = by.get(id); if (!t) { skipped++; continue; }
            if (undo) { if (doneUndoWhy(t)) skipped++; else go.push(t); continue; }
            if (!humanOf(t)) { skipped++; continue; }
            if (seen != null && Number(t.last_in_id || 0) > seen) { fresh++; continue; }   // 고른 뒤 손님 새 글이 옴 = 그 대화는 그대로 둠
            typingClear(t.id, req.user.id); go.push(t);
        }
        const cancelled = undo ? (await doneUndoMany(go, req), 0) : (await doneApplyMany(go, req)).cancelled;   // 조회 1 + 쓰기 2(되돌리기 1) + 감사 1 + 셈 1 = 건수와 무관
        res.json({ ok: true, n: go.length, ids: go.map(t => t.id), cancelled, skipped_new: fresh, skipped, open_threads: await openCount() });
    }));
    // #1453 [읽음 표시](한 건·여럿) — 안 읽음 숫자만 없앤다(상태·사유·초안·봇 무접촉 = 답이 필요한 대화의 미처리 표시는 그대로) · 직원 누구나 · 한 번에 READ_MAX 건
    //   items [{ id, upto }] · upto = 화면이 본 마지막 손님 글 id → staff_read_at = 그 글을 받은 시각(now 로 덮지 않음 = 고르는 사이 온 새 글은 안 읽음으로 남음) · 뒤로는 안 감
    //   응답 undo [{ id, prev, set }] = 되돌리기 재료(시각 글자 그대로 · 마이크로초까지) → POST /api/sms/read-undo 가 「아직 우리가 찍은 값 그대로」일 때만 되돌림(그 사이 답·처리함이 있었으면 그대로 둠)
    const READ_MAX = 200, TS_TXT = /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d(\.\d{1,6})?[+-]\d\d(:\d\d)?$/;
    app.post('/api/sms/read-many', authMiddleware, wrap(async (req, res) => {
        const raw = req.body && Array.isArray(req.body.items) ? req.body.items : [];
        if (!raw.length) return res.status(400).json({ ok: false, error: '읽음으로 표시할 대화를 골라 주세요' });
        if (raw.length > READ_MAX) return res.status(400).json({ ok: false, error: `한 번에 ${READ_MAX}건까지 할 수 있어요` });
        const m = new Map(); for (const x of raw) { const id = Number(x && x.id), up = Number(x && x.upto); if (Number.isInteger(id) && id > 0 && Number.isInteger(up) && up > 0) m.set(id, up); }
        if (!m.size) return res.status(400).json({ ok: false, error: '읽음으로 표시할 대화를 골라 주세요' });
        const r = await pool.query(`UPDATE sms_threads t SET staff_read_at = v.at
            FROM (SELECT x.id, (SELECT max(mm.created_at) FROM sms_messages mm WHERE mm.thread_id = x.id AND mm.direction = 'in' AND mm.id <= x.upto) AS at FROM unnest($1::int[], $2::bigint[]) AS x(id, upto)) v, sms_threads o
            WHERE t.id = v.id AND o.id = t.id AND v.at IS NOT NULL AND v.at > COALESCE(t.staff_read_at, 'epoch'::timestamptz)
            RETURNING t.id, o.staff_read_at::text AS prev, t.staff_read_at::text AS set, (${OPEN_SQL}) AS is_open`, [[...m.keys()], [...m.values()]]);
        const needs = r.rows.filter(x => x.is_open).length;
        if (r.rowCount) await writeAudit({ action: 'update', targetType: 'sms_thread', targetId: r.rows.length === 1 ? r.rows[0].id : null, changes: { after: { read_mark: r.rowCount, needs_left: needs, ids: r.rows.slice(0, 20).map(x => x.id) } }, source: 'sms', actor: who(req) }).catch(() => { });
        res.json({ ok: true, n: r.rowCount, needs, undo: r.rows.map(x => ({ id: x.id, prev: x.prev, set: x.set })) });
    }));
    app.post('/api/sms/read-undo', authMiddleware, wrap(async (req, res) => {
        const raw = req.body && Array.isArray(req.body.items) ? req.body.items : [];
        if (!raw.length || raw.length > READ_MAX) return res.status(400).json({ ok: false, error: '되돌릴 것이 없어요' });
        const ids = [], prevs = [], sets = [];
        for (const x of raw) { const id = Number(x && x.id), p = x && x.prev == null ? null : String(x.prev), st = String((x && x.set) || ''); if (Number.isInteger(id) && id > 0 && TS_TXT.test(st) && (p === null || TS_TXT.test(p))) { ids.push(id); prevs.push(p); sets.push(st); } }
        if (!ids.length) return res.status(400).json({ ok: false, error: '되돌릴 것이 없어요' });
        const r = await pool.query(`UPDATE sms_threads t SET staff_read_at = v.prev::timestamptz FROM unnest($1::int[], $2::text[], $3::text[]) AS v(id, prev, set) WHERE t.id = v.id AND t.staff_read_at = v.set::timestamptz RETURNING t.id`, [ids, prevs, sets]);
        if (r.rowCount) await writeAudit({ action: 'update', targetType: 'sms_thread', targetId: r.rows.length === 1 ? r.rows[0].id : null, changes: { after: { read_mark_undo: r.rowCount, ids: r.rows.slice(0, 20).map(x => x.id) } }, source: 'sms', actor: who(req) }).catch(() => { });
        res.json({ ok: true, n: r.rowCount, skipped: ids.length - r.rowCount });
    }));
    app.post('/api/sms/threads/:id/close', authMiddleware, wrap(async (req, res) => {
        const t = await loadThread(req, res); if (!t) return;
        const cancelled = await cancelPending(t.id, 'close');
        await setThread(t.id, { status: 'closed', staff_user_id: req.user.id, staff_name: who(req).name, handled_at: new Date(), draft_text: null, draft_kind: null, ask_kind: null, ask_at: null, staff_why: null, staff_read_at: SQL_NOW, done_json: null });
        typingClear(t.id, req.user.id);   // #683
        res.json({ ok: true, cancelled });
    }));
    // #683 입력 중 신호 — body {on:true|false} · 응답 = 그 대화에서 나를 뺀 입력자. 대화가 있는지는 DB 로 확인하지 않는다(번호 꼴만 · 없는 번호면 빈 배열 — 30초 뒤 저절로 비워짐)
    app.post('/api/sms/threads/:id/typing', authMiddleware, wrap(async (req, res) => {
        const id = /^[0-9]{1,10}$/.test(String(req.params.id)) ? Number(req.params.id) : 0, uid = Number(req.user && req.user.id);
        if (!(id > 0) || !(uid > 0)) return res.status(400).json({ ok: false, error: '대화 번호가 이상해요' });
        typingSweep();
        if (req.body && req.body.on === false) typingClear(id, uid);
        else { let m = _typing.get(id); if (!m) { m = new Map(); _typing.set(id, m); } m.set(uid, { name: String(who(req).name || '').slice(0, 40), at: Date.now() }); }
        res.json({ ok: true, typing: typingOf(id, uid) });
    }));
    // #683 지금 입력 중인 대화 전부(나를 뺀) — 화면이 3초마다 묻는다 · DB 조회 0
    app.get('/api/sms/typing', authMiddleware, wrap(async (req, res) => {
        typingSweep(); const me = Number(req.user && req.user.id), threads = {};
        for (const tid of _typing.keys()) { const a = typingOf(tid, me); if (a.length) threads[String(tid)] = a; }
        res.json({ ok: true, ttl_sec: Math.round(typingTtl() / 1000), threads });
    }));
    // #1095 대화 열기·사진 받기 걸린 시간(화면이 보냄 · 재기만) → agent_office_config 'sms_perf' 최근 100건 고리. 숫자 칸만 받는다(손님 번호·글 저장 0).
    //   끄기 = 설정 키 'sms_perf_off' 가 true 면 받지 않고 204(30초 캐시) · 실패해도 화면 흐름과 무관(늘 204)
    const PERF_MAX = 100; let _perfOff = null, _perfOffAt = 0;
    const perfNum = (v, max) => { const n = Number(v); return Number.isFinite(n) && n >= 0 ? Math.min(max, Math.round(n * 10) / 10) : null; };
    function perfRow(b, uid) {
        if (!b || typeof b !== 'object') return null;
        const kind = b.kind === 'img' ? 'img' : 'open';
        return { at: new Date().toISOString(), kind, user_id: Number(uid) || null, thread_id: perfNum(b.thread_id, 1e10), img_id: kind === 'img' ? perfNum(b.img_id, 1e10) : undefined,
            net_ms: perfNum(b.net_ms, 600000), server_ms: perfNum(b.server_ms, 600000), render_ms: perfNum(b.render_ms, 600000), msgs: perfNum(b.msgs, 10000), imgs: perfNum(b.imgs, 10000),
            bytes: kind === 'img' ? perfNum(b.bytes, 1e9) : undefined, ok: b.ok === false ? false : undefined, app: b.app === true, ua: String(b.ua || '').replace(/[^\x20-\x7e]/g, '').slice(0, 60) };
    }
    app.post('/api/sms/perf', authMiddleware, wrap(async (req, res) => {
        try {
            if (_perfOff === null || Date.now() - _perfOffAt > 30000) { _perfOff = (await naverCfgGet('sms_perf_off')) === true; _perfOffAt = Date.now(); }
            if (_perfOff) return res.status(204).end();
            const b = req.body || {}, list = Array.isArray(b.items) ? b.items.slice(0, 20) : [b];
            const rows = list.map(x => perfRow(x, req.user && req.user.id)).filter(Boolean);
            if (rows.length) await pool.query(`INSERT INTO agent_office_config (key, value) VALUES ('sms_perf', $1::jsonb)
                ON CONFLICT (key) DO UPDATE SET value = (SELECT COALESCE(jsonb_agg(e ORDER BY n), '[]'::jsonb) FROM (SELECT e, n FROM jsonb_array_elements(CASE WHEN jsonb_typeof(agent_office_config.value) = 'array' THEN agent_office_config.value ELSE '[]'::jsonb END || EXCLUDED.value) WITH ORDINALITY AS x(e, n) ORDER BY n DESC LIMIT ${PERF_MAX}) s), updated_at = NOW()`, [JSON.stringify(rows)]);
        } catch (e) { log.error('[문자] 시간 기록 실패(무시):', e.message); }
        res.status(204).end();
    }));
    // 설정 보기·바꾸기(관리자 · 모드 전환은 여기서 — 첫 자동 발송(auto) 전환은 대표 「고」 뒤)
    app.get('/api/sms/config', authMiddleware, wrap(async (req, res) => { const c = await cfg(true); res.json(Object.assign({}, c, { gateway_env: { user: !!gwEnv().user, pass: !!gwEnv().pass, signing_key: !!(process.env.SMSGATE_SIGNING_KEY || process.env.SMSGATE_WEBHOOK_SECRET) }, modules: { classify: !!classifyMod, rules: !!rulesMod, lookup: !!lookupMod, photo: !!(photoJudge && photoReply), ai_note: !!aiNote, followup: !!followup, selfcheck: !!selfcheck, photo_test: !!photoTest, preorders: !!preorders } })); }));
    app.post('/api/sms/config', authMiddleware, wrap(async (req, res) => {
        if (req.user.role !== 'admin') return res.status(403).json({ ok: false, error: '관리자만' });
        const prev = (await naverCfgGet('sms_gateway')) || {}; const next = Object.assign({}, prev, req.body || {});
        const c = cfgOf(next); await naverCfgSet('sms_gateway', Object.assign({}, next, c));
        await writeAudit({ action: 'update', targetType: 'sms_gateway', changes: { before: cfgOf(prev), after: c }, source: 'sms', actor: who(req) });
        _cfgCache = null; res.json({ ok: true, config: c });
    }));

    // 하위 모듈 장착(워커 몫 · 없으면 건너뜀): 셀프 조회 페이지 · 사진 판독 시험 라우트
    try { const sm = typeof selfcheck === 'function' ? selfcheck : (selfcheck && selfcheck.mount); if (typeof sm === 'function') selfcheckApi = sm(app, { pool, lookup: lookupMod, cjTrack, holidays: loadShippingHolidayInfo, log, secret: process.env.JWT_SECRET, notifyTelegram }); } catch (e) { log.error('[문자] 셀프 조회 페이지 장착 실패:', e.message); }   // /track-order · /api/track-order · /track-order/go
    try { const pm = typeof photoTest === 'function' ? photoTest : (photoTest && photoTest.mount); if (typeof pm === 'function') pm(app, { authMiddleware, log }); } catch (e) { log.error('[문자] 사진 시험 라우트 장착 실패:', e.message); }   // sms/photo-test.js(워커5) · judge·reply 는 모듈이 스스로 require
    const timers = [];
    function start() {
        timers.push(setInterval(() => { sendTick(); }, 10 * 1000));
        timers.push(setInterval(() => { watchTick(); }, 60 * 1000));
    }
    function stop() { for (const t of timers) clearInterval(t); timers.length = 0; }

    return { _gwSend: gatewaySend, _aligoSend: aligoSend, _sweepStuck: sweepStuck, _handleSent: handleSent, initDB, start, stop, handleWebhook, handleInbound, refreshPreorders, _cardSms: () => _cardSms(), _botFailSms: () => _botFailSms(), _redecideTick: redecideTick, _staffHistory: staffHistory, _typingAge: ms => { for (const m of _typing.values()) for (const v of m.values()) v.at -= Number(ms) || 0; }, _typingSize: () => { typingSweep(true); return _typing.size; }, _setHistTtl: ms => { _histTtl = Number(ms) || 0; _histCache.clear(); }, _tickSql: { TICK_T, TICK_P, TICK_M }, handleSent, sendTick, watchTick, cfg, cfgOf, parseEvent, verifySignature, normalizePhone, smsSafeText, phoneMasked, phoneTail, modules: { classify: !!classifyMod, rules: !!rulesMod, lookup: !!lookupMod, photo: !!(photoJudge && photoReply), aiNote: !!aiNote }, _gatewaySend: gatewaySend, registerWebhooks, splitForSms, smsSafe, pendingPhotoTick, attachDownloaded, sweepStuck, retentionRun, stateMerge, resetCfg: () => { _cfgCache = null; }, _notifyStaff: notifyStaff, _staffBody: staffBody, _appNotify: appNotify, _appTitle: appTitle, _appBody: appBody, _appThreadUnread: appThreadUnread, _appPreHint: appPreHint, _unreadCount: unreadCount, _unreadInfo: unreadInfo, _classify: (t, ctx) => (classifyMod ? classifyMod.classify(t, ctx) : null), _aiAsserts: aiAsserts, _composeAnswer: composeAnswer, _generalQ: t => GENERAL_Q_RE.test(String(t || '')) };   // _aiAsserts·_generalQ = 검증용(#645)
};
module.exports.normalizePhone = normalizePhone;
module.exports.smsSafeText = smsSafeText;
module.exports.splitForSms = splitForSms;
module.exports.DEFAULT_CFG = DEFAULT_CFG;
