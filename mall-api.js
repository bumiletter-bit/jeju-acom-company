'use strict';
/* ============================================================================
 * mall-api.js — 제주아꼼이네 자사몰 게임 백엔드 (독립 Express 라우터 모듈)
 * ============================================================================
 * ▶ 상태: 프로토타입. server.js 결선(require + app.use) 전까지 완전 비활성.
 *   결선 후에도 env MALL_API==='on' && MALL_API_TOKEN 설정 전엔 전 라우트 503.
 *   실지급(쿠폰·마일리지·실물) 0건 — 전부 스텁/pending 기록만.
 *
 * ▶ 모듈 계약:
 *   const { createMallRouter } = require('./mall-api.js');
 *   app.use('/api/mall', createMallRouter({ pool, express, cfgGet, cfgSet, writeAudit }));
 *   - cfgGet(key)/cfgSet(key,val): agent_office_config JSONB (메인 주입)
 *   - writeAudit({action,targetType,targetId,changes,source,actor}) (메인 주입)
 *   - 이 모듈은 cfgSet을 호출하지 않음(설정 관리 화면은 메인 담당).
 *
 * ▶ 전제 테이블(메인 initDB 생성 — 여기엔 DDL 없음):
 *   mall_members / points_ledger(append-only, idem_key UNIQUE)
 *   roulette_spins(UNIQUE(member_id,spin_date)) / tree_state / reward_grants
 *   재사용: season_waitlist, bot_products (읽기·INSERT만)
 *
 * ▶ 원장 원칙: points_ledger는 append-only — 이 모듈은 UPDATE/DELETE를 절대
 *   실행하지 않는다. 잔액 = 해당 회원 마지막 행의 balance_after.
 *
 * ============================================================================
 * ■ 어뷰징 시나리오 상정·방어 (설계 문서화)
 * ============================================================================
 * [A1] 동시 다발 스핀(따닥·멀티탭·스크립트 연타):
 *      → roulette_spins UNIQUE(member_id, spin_date)가 DB 레벨 원자 보장.
 *        ON CONFLICT DO NOTHING + RETURNING 없음 감지 → ROLLBACK 후 409.
 *        앱 레벨 "오늘 참여했나" 선조회에 의존하지 않음(레이스 무의미화).
 * [A2] idem_key 재사용 이중 적립(재시도 폭탄·리플레이):
 *      → points_ledger.idem_key UNIQUE. 중복이면 신규 INSERT 없이 기존 행을
 *        200으로 재반환(이중 처리 방지). 단 idem_key가 "타 회원" 원장 행과
 *        충돌하면 409(남의 처리 결과 탈취 방지).
 *        라우트별 접두사(earn:/redeem:/water:)로 교차 라우트 충돌 차단.
 * [A3] 음수·거대·소수 amount 주입(예: -100 redeem으로 적립 효과):
 *      → Number.isInteger + 1 이상 + 상한(MAX_POINT_AMOUNT) 강제. 문자열 숫자
 *        는 정수 변환 후 재검증. delta 부호는 서버가 결정(클라 부호 무시).
 * [A4] 동시 redeem 이중 인출(잔액 100에 100 인출 2발 동시):
 *      → 모든 잔액 변동은 트랜잭션 안에서 mall_members 행 FOR UPDATE로 회원별
 *        직렬화 후 마지막 원장 행을 읽어 계산 → 음수 잔액 원천 불가.
 * [A5] 타 회원 member_key 도용:
 *      → 현 단계는 단일 서버 토큰(프로토타입) — member_key 신원 위조를 서버가
 *        판별할 수 없음. 🔴 대표 확인 필요: 실오픈 전 회원별 서명(카페24
 *        로그인 연동 HMAC 등) 필수. 임의 확정하지 않고 게이트 주석에 명시.
 * [A6] 요청 폭주(포인트 API 난사·테이블 팽창):
 *      → 인메모리 레이트리밋(IP당 분당 RATE_PER_MIN회 초과 시 429).
 *        프로토타입용 — 다중 인스턴스면 무력(현재 Render 단일 인스턴스 가정).
 * [A7] mall_game_config 오염(weight 합 0·음수·thresholds 비정렬):
 *      → normalizeConfig()가 스키마 검증 실패 시 코드 안전 기본값으로 폴백.
 *
 * ============================================================================
 * ■ 🔴 대표 확인 필요 (임의 확정 금지 목록)
 * ============================================================================
 * 1) 회원 인증: 단일 Bearer 토큰은 프로토타입용 — 회원별 위조 방지 방식 미정.
 * 2) DEFAULT_CONFIG의 확률·weight·water_cost·physical_monthly_limit 값은
 *    데모 수치 — 실서비스 원가(기대 지급 포인트/스핀 = Σ points×weight/Σweight
 *    = 기본값 기준 약 22.7P/회) 승인 필요.
 * 3) MAX_POINT_AMOUNT(1회 적립·사용 상한 100,000) — 운영값 승인 필요.
 * 4) daily_spin_limit은 스키마상 1만 지원(UNIQUE(member_id,spin_date)).
 *    2회 이상으로 바꾸려면 테이블 구조 변경 필요 — 현재 값 무시하고 1 고정.
 * 5) 룰렛 'coupon' 당첨 시 reward_grants에 pending만 기록(실발급 없음) —
 *    카페24 mall.write_promotion / mall.write_mileage scope 재동의 후 개방.
 * ============================================================================ */

const crypto = require('crypto');

// ── 안전 기본값 (cfgGet('mall_game_config') 없거나 오염 시 폴백)
//    지시 #148(대표 확정): 꽝 없음(0%) 확정 — lose 제거. weight는 임시값(실확률은 오픈 전 대표 확정·운영 화면 편집이 최종).
const DEFAULT_CONFIG = Object.freeze({
    probabilities: [
        { key: 'box',      label: '제철 귤 4.5kg (그때 가장 싱싱한 품목)',   points: 0,   weight: 1 },   /* #1556-C 설정이 없거나 깨졌을 때 폴백도 운영 글과 같게(글만 · 확률은 그대로) */
        { key: 'upgrade',  label: '업그레이드 이용권', points: 0,   weight: 4 },
        { key: 'coupon10', label: '10% 할인 쿠폰',     points: 0,   weight: 10 },
        { key: 'coupon5',  label: '5% 할인 쿠폰',      points: 0,   weight: 25 },
        { key: 'w50',      label: '물방울 +50',        points: 50,  weight: 30 },
        { key: 'w100',     label: '물방울 +100',       points: 100, weight: 30 }
    ],
    water_cost: 10,
    level_thresholds: [0, 10, 25, 45, 70, 100],   // #849: 귤나무 화면 6단계와 같게(종전 [0, 5, 15, 30, 50])
    daily_spin_limit: 1,            // ⚠️ 스키마상 1 고정 (상단 대표 확인 4번)
    physical_monthly_limit: 30
});

const MAX_POINT_AMOUNT = 100000;    // 1회 earn/redeem 상한 — 🔴 대표 확인 필요
const RATE_PER_MIN = 120;           // IP당 분당 요청 상한 (프로토타입)

// ── KST 시간 유틸 (서버는 UTC — spin_date/month_key는 반드시 KST 기준) ──
function kstShifted() { return new Date(Date.now() + 9 * 3600 * 1000); } // getUTC* == KST
function pad2(n) { return String(n).padStart(2, '0'); }
function kstDateStr() {
    const k = kstShifted();
    return `${k.getUTCFullYear()}-${pad2(k.getUTCMonth() + 1)}-${pad2(k.getUTCDate())}`;
}
function kstMonthKey() {
    const k = kstShifted();
    return `${k.getUTCFullYear()}-${pad2(k.getUTCMonth() + 1)}`;
}
function kstNextMidnightISO() { // 다음 KST 자정을 UTC ISO로 (룰렛 다음 참여 가능 시각)
    const k = kstShifted();
    const utcMs = Date.UTC(k.getUTCFullYear(), k.getUTCMonth(), k.getUTCDate() + 1, 0, 0, 0) - 9 * 3600 * 1000;
    return new Date(utcMs).toISOString();
}

// ── 입력 검증 ──
const MEMBER_KEY_RE = /^[A-Za-z0-9_\-:@.]{3,100}$/;   // 카페24 member_id 형태 가정
const IDEM_KEY_RE = /^[A-Za-z0-9_\-:.]{1,100}$/;      // 접두사 붙여도 120 이내
function badReq(msg) { const e = new Error(msg); e.status = 400; return e; }
function checkMemberKey(v) {
    if (typeof v !== 'string' || !MEMBER_KEY_RE.test(v)) throw badReq('member_key 형식 오류(3~100자 영숫자·_-:@.)');
    return v;
}
function checkIdemKey(v) {
    if (typeof v !== 'string' || !IDEM_KEY_RE.test(v)) throw badReq('idem_key 필수(1~100자 영숫자·_-:.)');
    return v;
}
function checkAmount(v) { // [A3] 방어: 정수·양수·상한. 부호/한도는 서버가 최종 결정
    const n = typeof v === 'string' ? Number(v) : v;
    if (!Number.isInteger(n) || n < 1 || n > MAX_POINT_AMOUNT) throw badReq(`amount는 1~${MAX_POINT_AMOUNT} 정수`);
    return n;
}
function checkReason(v) {
    if (v == null) return null;
    if (typeof v !== 'string' || v.length > 100) throw badReq('reason은 100자 이내 문자열');
    return v;
}

// ── 설정 검증 [A7] — 오염 시 필드 단위 기본값 폴백 ──
function normalizeConfig(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const cfg = {};
    const probsOk = Array.isArray(src.probabilities) && src.probabilities.length > 0 &&
        src.probabilities.every(p => p && typeof p.key === 'string' &&
            Number.isFinite(Number(p.weight)) && Number(p.weight) > 0 &&
            Number.isInteger(Number(p.points)) && Number(p.points) >= 0);
    cfg.probabilities = probsOk
        ? src.probabilities.map(p => ({
            key: String(p.key).slice(0, 30),
            label: String(p.label || p.key).slice(0, 50),
            points: Number(p.points),
            weight: Number(p.weight)
        }))
        : DEFAULT_CONFIG.probabilities;
    cfg.water_cost = (Number.isInteger(src.water_cost) && src.water_cost > 0 && src.water_cost <= MAX_POINT_AMOUNT)
        ? src.water_cost : DEFAULT_CONFIG.water_cost;
    const thOk = Array.isArray(src.level_thresholds) && src.level_thresholds.length > 0 &&
        src.level_thresholds.every((t, i, a) => Number.isInteger(t) && t >= 0 && (i === 0 || t > a[i - 1]));
    cfg.level_thresholds = thOk ? src.level_thresholds : DEFAULT_CONFIG.level_thresholds;
    cfg.daily_spin_limit = 1; // 스키마 고정 (대표 확인 4번)
    cfg.physical_monthly_limit = (Number.isInteger(src.physical_monthly_limit) && src.physical_monthly_limit >= 0)
        ? src.physical_monthly_limit : DEFAULT_CONFIG.physical_monthly_limit;
    return cfg;
}

// ── 가중치 추첨 — Math.random() 지양(시드 예측 여지) → crypto 기반 ──
function weightedDraw(probs) {
    const total = probs.reduce((s, p) => s + p.weight, 0);
    let r = (crypto.randomInt(1e9) / 1e9) * total;
    for (const p of probs) { r -= p.weight; if (r < 0) return p; }
    return probs[probs.length - 1]; // 부동소수 잔여 방어
}

// ── 레벨 산출: thresholds 중 water_count 이상 통과한 개수 (최소 1) ──
function calcLevel(thresholds, waterCount) {
    let lvl = 0;
    for (const t of thresholds) { if (waterCount >= t) lvl++; else break; }
    return Math.max(1, lvl);
}

// ── 토큰 비교 (타이밍 공격 방어) ──
function safeEqual(a, b) {
    const A = Buffer.from(String(a)), B = Buffer.from(String(b));
    if (A.length !== B.length) return false;
    return crypto.timingSafeEqual(A, B);
}

// ── PG 오류 판별: 23505(UNIQUE 위반)를 제약별로 구분 [함정 3] ──
function isUniqueViolation(err, constraintIncludes) {
    if (!err || err.code !== '23505') return false;
    if (!constraintIncludes) return true;
    return String(err.constraint || err.detail || '').includes(constraintIncludes);
}

// ============================================================================
function createMallRouter({ pool, express, cfgGet, cfgSet, writeAudit, cafe24, notify, onRewardGrant, keyPrefix, beta }) {   /* #467: onRewardGrant = 실물 당첨 후처리(쿠폰 자동 발급·안내) — 미주입이면 종전 텔레그램 안내 */
    if (!pool || !express || typeof cfgGet !== 'function' || typeof writeAudit !== 'function') {
        throw new Error('createMallRouter: pool/express/cfgGet/writeAudit 주입 필수');
    }
    /* #1136-a 귤나무 베타: keyPrefix = mall_members.member_key 앞머리(기본 '' = 종전 그대로) · beta = 베타 장착(게이트 mall_beta ·
       게임 설정 mall_beta_game_config 우선 · 알림·쿠폰 발급 0 · 당첨 기록은 status 'beta' · 토큰 내부 길 막음 · 게임 길 2개) */
    const KP = (typeof keyPrefix === 'string') ? keyPrefix : '';
    const BETA = beta === true;
    void cfgSet; // 계약상 주입받지만 이 모듈은 설정을 쓰지 않음(메인 담당)

    const router = express.Router();
    router.use(express.json({ limit: '50kb' })); // 메인 앱에 이미 있어도 무해(중복 파싱 안전)

    // ════════════════════════════════════════════════════════════
    // 0. 공개 게임 API (#256 — 대표 (a)안 승인 2026-08-07)
    //    스킨(akkome.cafe24.com/akkome.com)에서 직접 호출 — 무토큰.
    //    신뢰 모델: member_id 사칭은 가능하나 실익 차단 — 티켓·후기 지급은 "카페24 실주문 대사"로 상한,
    //    가입 +5·출석 +1은 소액(콘텐츠 재미 수준). 게이트 = DB 스위치 cfg 'mall_pub' {on:true}.
    //    ⚠️ 이 섹션은 전역 게이트(토큰)보다 앞에 있어야 한다.
    // ════════════════════════════════════════════════════════════
    const PUB_ORIGINS = ['https://akkome.cafe24.com', 'https://akkome.com', 'https://www.akkome.com'];
    const pubRl = new Map();
    router.use('/pub', (req, res, next) => {
        const org = String(req.headers.origin || '');
        if (PUB_ORIGINS.indexOf(org) !== -1) {
            res.set('Access-Control-Allow-Origin', org);
            res.set('Vary', 'Origin');
            res.set('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
            res.set('Access-Control-Allow-Headers', 'Content-Type');
        }
        if (req.method === 'OPTIONS') return res.status(204).end();
        // 레이트리밋 (인메모리)
        const now = Date.now();
        const ip = req.ip || req.socket?.remoteAddress || '?';
        let b = pubRl.get(ip);
        if (!b || now > b.reset) { b = { n: 0, reset: now + 60000 }; pubRl.set(ip, b); }
        if (++b.n > 120) return res.status(429).json({ error: '요청이 너무 잦습니다' });
        if (pubRl.size > 5000) { for (const [k, v] of pubRl) if (now > v.reset) pubRl.delete(k); }
        next();
    });
    const pubGate = async (req, res, next) => {
        if (BETA) {
            /* #1136-a 베타 게이트 = 설정 mall_beta {on:true, members:[아이디…]} 만 봄(mall_pub 무관) · 없음·꺼짐 503 · 명단 밖 403 */
            try {
                const bc = await cfgGet('mall_beta');
                if (!bc || bc.on !== true) return res.status(503).json({ error: '준비 중' });
                const mid = String((req.query && req.query.mid) || (req.body && req.body.mid) || '').trim();
                const list = Array.isArray(bc.members) ? bc.members.map(x => String(x).trim()) : [];
                if (!mid || list.indexOf(mid) === -1) return res.status(403).json({ error: '베타 참여 회원이 아니에요' });
                return next();
            } catch (e) { return res.status(503).json({ error: '준비 중' }); }
        }
        try {
            const sw = await cfgGet('mall_pub');
            if (!sw || sw.on !== true) return res.status(503).json({ error: '준비 중' });
            next();
        } catch (e) { res.status(503).json({ error: '준비 중' }); }
    };
    const pubWrap = fn => (req, res) => Promise.resolve(fn(req, res)).catch(err => {
        const status = (err && err.status) || 500;
        if (status >= 500) console.error('[mall-pub] 오류:', err && err.message);
        res.status(status).json({ error: status >= 500 ? '서버 오류' : (err.message || '오류') });
    });

    // ── 주문 대사: 카페24 실주문 수(최근 180일·배송 계열 상태) — 60초 캐시 ──
    const orderCntCache = new Map();   // member_key → {n, at}
    // #277: statuses 파라미터화 — 룰렛권은 배송완료(N40)만, 후기 상한은 종전(입금완료~배송완료) 그대로.
    // #343(대표 확정 2026-08-10): 게임 티켓 산정은 **자사몰 리뉴얼 이후 주문**만 인정한다.
    //   그 전(4~7월) 배송완료건까지 세면 리뉴얼 전 고객에게 소급 지급이 되어버린다(실측: 한 회원 7장).
    //   기준일은 DB 설정 mall_ticket_since — 코드에 박지 않는다.
    let _ticketSince = null, _ticketSinceAt = 0;
    async function ticketSince() {
        if (_ticketSince && Date.now() - _ticketSinceAt < 300000) return _ticketSince;
        let v = '2026-08-01';
        try {
            const r = await pool.query("SELECT value FROM agent_office_config WHERE key='mall_ticket_since'");
            if (r.rows.length) {
                const raw = typeof r.rows[0].value === 'string' ? JSON.parse(r.rows[0].value) : r.rows[0].value;
                if (typeof raw === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw)) v = raw;
            }
        } catch (_) { /* 설정 없으면 기본값 */ }
        _ticketSince = v; _ticketSinceAt = Date.now();
        return v;
    }
    async function countPaidOrders(memberKey, statuses) {
        if (KP && String(memberKey).indexOf(KP) === 0) memberKey = String(memberKey).slice(KP.length);   /* #1136-a 카페24 주문은 실아이디로 셈 */
        const ST = statuses || 'N10,N20,N21,N22,N30,N40';
        if (!cafe24 || typeof cafe24.apiGet !== 'function') return 0;
        const since = await ticketSince();
        const ck = memberKey + '|' + ST + '|' + since;
        const c = orderCntCache.get(ck);
        if (c && Date.now() - c.at < 60000) return c.n;
        let total = 0;
        const now = new Date(Date.now() + 9 * 3600 * 1000);
        const fmt = d => d.toISOString().slice(0, 10);
        for (let seg = 0; seg < 2; seg++) {
            const end = new Date(now.getTime() - seg * 90 * 86400000);
            let start = new Date(end.getTime() - 89 * 86400000);
            // 🔴 기준일 이전은 세지 않는다. 구간 전체가 기준일 이전이면 그 구간은 건너뛴다.
            if (fmt(end) < since) continue;
            if (fmt(start) < since) start = new Date(since + 'T00:00:00Z');
            try {
                const r = await cafe24.apiGet('/api/v2/admin/orders/count', {
                    start_date: fmt(start), end_date: fmt(end), member_id: memberKey,
                    order_status: ST,
                });
                total += Number(r && r.count) || 0;
            } catch (e) { /* 구간 실패 = 그 구간 0 (부분 성공) */ }
        }
        orderCntCache.set(ck, { n: total, at: Date.now() });
        if (orderCntCache.size > 2000) orderCntCache.clear();
        return total;
    }
    // #277(대표 확정): 룰렛 이용권 = 배송완료 주문 수. 배송 전/취소·반품 건은 티켓이 생기지 않는다.
    const countDeliveredOrders = (memberKey) => countPaidOrders(memberKey, 'N40');
    async function ledgerCountByReason(memberId, reasonPrefix) {
        const r = await pool.query(
            `SELECT COUNT(*)::int AS n FROM points_ledger WHERE member_id=$1 AND reason LIKE $2`,
            [memberId, reasonPrefix + '%']);
        return r.rows[0].n;
    }
    async function currentBalance(memberId) {
        const r = await pool.query(
            `SELECT balance_after FROM points_ledger WHERE member_id=$1 ORDER BY id DESC LIMIT 1`, [memberId]);
        return r.rows.length ? Number(r.rows[0].balance_after) : 0;
    }
    // 지급 공통 (idem — 재클릭·재로드 무해)
    async function pubGrant(member, delta, reason, idemKey) {
        const prior = await findLedgerByIdem(idemKey);
        if (prior) return { replayed: true, balance: Number(prior.balance_after) };
        try {
            const out = await withTx(async (client) => {
                await lockMember(client, member.id);
                return insertLedger(client, { memberId: member.id, delta, reason, refType: 'pub', refId: null, idemKey });
            });
            return { replayed: false, balance: Number(out.balance_after) };
        } catch (err) {
            if (isUniqueViolation(err, 'idem')) {
                const again = await findLedgerByIdem(idemKey);
                if (again) return { replayed: true, balance: Number(again.balance_after) };
            }
            throw err;
        }
    }
    function pubMid(v) {
        const s = String(v || '').trim();
        if (!s || s.length > 40 || /[^A-Za-z0-9_@.\-]/.test(s)) { const e = new Error('잘못된 회원 식별자'); e.status = 400; throw e; }
        return s;
    }

    // 지갑 종합 (자동 회원 생성)
    router.get('/pub/wallet', pubGate, pubWrap(async (req, res) => {
        const mid = pubMid(req.query.mid);
        const member = await resolveMember(mid, null);
        const [balance, tree, quota, spins, attend, delivered] = await Promise.all([
            currentBalance(member.id),
            pool.query(`SELECT water_count FROM tree_state WHERE member_id=$1`, [member.id]),
            reviewQuota(mid, member.id),   // #381: 리뷰 관리·퀘스트와 같은 계산(배송완료 30일 이내 기준)
            pool.query(`SELECT COUNT(*)::int AS n FROM roulette_spins WHERE member_id=$1`, [member.id]),
            pool.query(`SELECT 1 FROM points_ledger WHERE member_id=$1 AND reason='출석 체크' AND idem_key=$2`,
                [member.id, 'attend:' + member.id + ':' + kstDateStr()]),
            countDeliveredOrders(mid),   // #277: 룰렛권 = 배송완료 기준
        ]);
        const joined = !!(await findLedgerByIdem('join:' + member.id));
        const body = {
            water: balance,
            given: tree.rows.length ? Number(tree.rows[0].water_count) : 0,
            goal: (await loadConfig()).level_thresholds.slice(-1)[0] || 100,
            tickets: Math.max(0, delivered - spins.rows[0].n),   // #277: 배송완료 1건당 1회
            delivered,
            review_left: quota.claimable,          // #381: 실제로 지금 받을 수 있는 수
            review_pending: quota.items.length,    // 후기를 아직 안 쓴 주문 수(30일 이내)
            review_window_days: REVIEW_WINDOW_DAYS,
            attend_today: attend.rows.length > 0,
            join_bonus: joined,
        };
        if (BETA && gameStatus) body.game = Object.assign(await gameStatus(member.id), gameBestFn ? await gameBestFn(member.id) : {});   /* #1136-a 베타만 · 실서비스 응답 무변 · #1136-g 최고 점수·단계 */
        res.json(body);
    }));

    /* ══════ #355(대표 8/11): 마이 > 「시즌 대기 목록」·「리뷰 관리」 실목록 ══════
       둘 다 **내 것이 있으면 목록, 없으면 빈 배열**(화면이 "없습니다"를 표시). */

    /* 시즌 대기 — 내가 신청한 것만.
       🔴 연락처로는 조회하지 않는다(남의 번호를 넣으면 남의 신청이 보인다) — **회원ID 기준만**.
          응답에도 연락처를 담지 않는다(PII 최소). 회원 연결 없이 접수된 옛 건은 뜨지 않는다. */
    router.get('/pub/waitlist', pubGate, pubWrap(async (req, res) => {
        const mid = pubMid(req.query.mid);
        const r = await pool.query(
            `SELECT id, item, notified, to_char(created_at + interval '9 hours', 'YYYY-MM-DD') AS at
               FROM season_waitlist
              WHERE member_key = $1 AND deleted_at IS NULL
              ORDER BY id DESC LIMIT 50`, [mid]);
        res.json({ ok: true, items: r.rows });
    }));

    /* 리뷰 관리 — **아직 후기를 안 쓴 배송완료 주문**만.
       ⚠️ 카페24 주문 조회는 구간 3개월 제한이라 90일씩 2구간으로 돈다(countPaidOrders와 같은 방식).
       ⚠️ PII 최소: 주문번호·주문일·상품명만 담는다(수취인·연락처·주소는 담지 않는다). */
    /* #381(대표 8/12): 후기 물방울 대상 = **배송완료 후 30일 이내** 주문만.
       🔴 카페24에는 「배송완료일」 필드가 없다(실측). 있는 것은 items[].shipped_date = **출고일**이고,
          상태 N40이면 이미 배송이 끝난 건이다. 우리 배송은 출고 다음날~이틀 도착이므로
          **출고일 + 32일**을 경계로 잡으면 손님 기준 "받은 날로부터 30일"이 확실히 보장된다
          (짧게 잡아 손님이 손해 보는 쪽을 피한다 — 화면 문구는 "배송완료 후 30일 이내"). */
    const REVIEW_WINDOW_DAYS = 30;
    const REVIEW_ARRIVE_PAD = 2;      // 출고 → 도착 여유
    const deliveredListCache = new Map();   // 지갑·리뷰 관리가 같은 값을 쓰도록 60초 공유(카페24 호출 절감)
    async function deliveredOrderList(memberKey) {
        if (!cafe24 || typeof cafe24.apiGet !== 'function') return [];
        const cc = deliveredListCache.get(memberKey);
        if (cc && Date.now() - cc.at < 60000) return cc.list;
        const since = await ticketSince();
        const out = [];
        const now = new Date(Date.now() + 9 * 3600 * 1000);
        const fmt = d => d.toISOString().slice(0, 10);
        const limitMs = (REVIEW_WINDOW_DAYS + REVIEW_ARRIVE_PAD) * 86400000;
        for (let seg = 0; seg < 2; seg++) {
            const end = new Date(now.getTime() - seg * 90 * 86400000);
            let start = new Date(end.getTime() - 89 * 86400000);
            if (fmt(end) < since) continue;
            if (fmt(start) < since) start = new Date(since + 'T00:00:00Z');
            try {
                const r = await cafe24.apiGet('/api/v2/admin/orders', {
                    start_date: fmt(start), end_date: fmt(end), member_id: memberKey,
                    order_status: 'N40', limit: 50, embed: 'items',
                });
                ((r && r.orders) || []).forEach(o => {
                    const items = (o.items) || [];
                    const names = items.map(i => i && i.product_name).filter(Boolean);
                    // 출고일 = items 중 가장 늦은 shipped_date (없으면 주문일로 폴백 — 판정 자체가 막히지 않게)
                    const shipped = items.map(i => i && i.shipped_date).filter(Boolean).sort().slice(-1)[0]
                        || o.shipped_date || o.order_date;
                    const shippedMs = shipped ? new Date(shipped).getTime() : NaN;
                    if (Number.isFinite(shippedMs) && (Date.now() - shippedMs) > limitMs) return;   // 30일 지난 건 대상 아님
                    out.push({
                        order_id: String(o.order_id || ''),
                        date: String(o.order_date || '').slice(0, 10),
                        shipped: String(shipped || '').slice(0, 10),
                        name: names[0] || '주문 상품',
                        more: Math.max(0, names.length - 1),
                    });
                });
            } catch (e) { /* 구간 실패 = 그 구간 없음(부분 성공) */ }
        }
        deliveredListCache.set(memberKey, { list: out, at: Date.now() });
        if (deliveredListCache.size > 500) deliveredListCache.clear();
        return out;
    }
    /* 이 회원이 이미 후기를 쓴 주문번호 집합 — 카페24 상품후기 게시판(board 4).
       scope 미개통·실패 시 null → 화면은 "판정 불가"로 보고 전체를 보여준다(#259와 같은 안전 폴백).
       🔴 #381: 조회를 **300건(100 × 3페이지)** 으로 확대 — 카페24는 1회 limit 100이 상한이라(실측 422)
          offset으로 이어 부른다. 자사몰 주문이 늘면 최근 100건만으로는 회원 후기가 밀려날 수 있다.
          ⚠️ member_id 파라미터는 카페24가 **무시**한다(실측: 지정해도 전체가 온다) → 응답에서 직접 거른다. */
    const REVIEW_PAGES = 3, REVIEW_PAGE_SIZE = 100;
    const reviewArtCache = new Map();
    async function reviewArticles(memberKey) {
        if (!cafe24 || typeof cafe24.apiGet !== 'function') return null;
        const c = reviewArtCache.get(memberKey);
        if (c && Date.now() - c.at < 30000) return c.arr;
        const all = [];
        for (let p = 0; p < REVIEW_PAGES; p++) {
            const r = await cafe24.apiGet('/api/v2/admin/boards/4/articles',
                { member_id: memberKey, limit: REVIEW_PAGE_SIZE, offset: p * REVIEW_PAGE_SIZE });
            const arr = (r && r.articles) || [];
            all.push(...arr);
            if (arr.length < REVIEW_PAGE_SIZE) break;   // 마지막 페이지
        }
        reviewArtCache.set(memberKey, { arr: all, at: Date.now() });
        if (reviewArtCache.size > 500) reviewArtCache.clear();
        return all;
    }
    async function reviewedOrderIds(memberKey) {
        try {
            const arr = await reviewArticles(memberKey);
            if (!arr) return null;
            const s = new Set();
            arr.forEach(a => { if (a && a.order_id) s.add(String(a.order_id)); });
            return s;
        } catch (e) { return null; }
    }
    /* #381: 「받을 수 있는 후기 물방울」 계산을 **한 곳으로 통일**.
       🔴 종전엔 리뷰 관리(order_id 대조)와 귤나무 퀘스트(member_id 대조)가 **서로 다른 기준**으로 세고 있었다.
          같은 사실을 두 곳에서 각자 계산하면 반드시 어긋난다(#379 교훈) → 이 함수 하나만 쓴다.
       판정 = 「30일 이내 배송완료 주문」 중 후기를 실제로 쓴 건수 − 이미 받은 수. */
    async function reviewQuota(memberKey, memberId) {
        const [list, done, claimed] = await Promise.all([
            deliveredOrderList(memberKey),
            reviewedOrderIds(memberKey),
            ledgerCountByReason(memberId, '후기 물방울'),
        ]);
        const pending = list.filter(o => !(done && done.has(o.order_id)));   // 아직 후기 안 쓴 주문
        const written = done ? (list.length - pending.length) : null;        // null = 게시판 조회 실패(판정 불가)
        const cap = (written === null) ? list.length : written;              // 조회 실패 시 폴백 = 주문 수 상한
        /* #386-c: 작성완료 주문번호 목록 — 주문내역 카드가 「후기 작성완료 ✓」 표시에 쓴다(30일 창과 무관).
           🔴 done 집합은 게시판 300건 전체(다른 회원 후기 포함)라 그대로 내보내면 **남의 주문번호가 공개 응답에 실린다**
              → 게시글 member_id가 본인인 것만 추린다(v5.9.268에서 교정 — 267은 전체가 나갔음). */
        let reviewed = [];
        if (done) {
            try {
                const arts = await reviewArticles(memberKey);   // 30초 캐시라 추가 호출 비용 0
                const mk = String(memberKey).toLowerCase();
                reviewed = [...new Set((arts || [])
                    .filter(a => a && a.order_id && String(a.member_id || '').toLowerCase() === mk)
                    .map(a => String(a.order_id)))];
            } catch (e) { reviewed = []; }
        }
        return { items: pending, reviewed, orders: list.length, written, claimed, claimable: Math.max(0, cap - claimed) };
    }
    router.get('/pub/reviewable', pubGate, pubWrap(async (req, res) => {
        const mid = pubMid(req.query.mid);
        const member = await resolveMember(mid, null);
        const q = await reviewQuota(mid, member.id);      // #381: review-claim과 **같은 함수**
        res.json({ ok: true, items: q.items, reviewed: q.reviewed, written: q.written, claimed: q.claimed, claimable: q.claimable, window_days: REVIEW_WINDOW_DAYS });
    }));

    // 가입 혜택 +5 (1회)
    router.post('/pub/join-bonus', pubGate, pubWrap(async (req, res) => {
        const mid = pubMid((req.body || {}).mid);
        const member = await resolveMember(mid, null);
        const out = await pubGrant(member, 5, '회원가입 혜택', 'join:' + member.id);
        if (!out.replayed) await audit('grant', 'mall_member', member.id, { kind: 'join-bonus', delta: 5 });
        res.json({ ok: true, replayed: out.replayed, balance: out.balance });
    }));

    // 출석 +1 (KST 1일 1회)
    router.post('/pub/attend', pubGate, pubWrap(async (req, res) => {
        const mid = pubMid((req.body || {}).mid);
        const member = await resolveMember(mid, null);
        const out = await pubGrant(member, 1, '출석 체크', 'attend:' + member.id + ':' + kstDateStr());
        res.json({ ok: true, replayed: out.replayed, balance: out.balance });
    }));

    /* 후기 물방울 +1 — 대표 확정: 사진 무관(#259) · 주문 1건당 1회 · 실제 후기 작성 확인
       #381(대표 8/12): 대상 = **배송완료 후 30일 이내** 주문. 판정은 reviewQuota 하나로 통일
       (리뷰 관리 화면과 같은 함수 — 두 곳이 다른 기준으로 세면 반드시 어긋난다). */
    router.post('/pub/review-claim', pubGate, pubWrap(async (req, res) => {
        const mid = pubMid((req.body || {}).mid);
        const member = await resolveMember(mid, null);
        const q = await reviewQuota(mid, member.id);
        if (!q.orders) {
            return res.status(403).json({ error: `후기 물방울은 배송완료 후 ${REVIEW_WINDOW_DAYS}일 이내 주문만 받을 수 있어요 🍊` });
        }
        if (q.claimable <= 0) {
            const msg = (q.written !== null && q.claimed >= q.written)
                ? '후기를 먼저 작성해 주세요 🍊 작성 후 이 버튼을 누르면 물방울 1개를 드려요!'
                : '지급 가능한 후기 물방울을 모두 받았어요 (주문 1건당 1회)';
            return res.status(403).json({ error: msg });
        }
        const out = await pubGrant(member, 1, '후기 물방울', 'review:' + member.id + ':' + (q.claimed + 1));
        res.json({ ok: true, replayed: out.replayed, balance: out.balance, review_left: Math.max(0, q.claimable - 1) });
    }));

    // 나무 물주기 −1 (+수확 알림)
    router.post('/pub/tree-water', pubGate, pubWrap(async (req, res) => {
        const mid = pubMid((req.body || {}).mid);
        const idem = (BETA ? 'betawater:' : 'pubwater:') + checkIdemKey(String((req.body || {}).idem_key || ''));   /* #1136-a 베타 idem 이 실회원 줄과 안 겹치게 */
        const cfg = await loadConfig();
        const member = await resolveMember(mid, null);
        const prior = await findLedgerByIdem(idem);
        if (prior) {
            const t = await pool.query(`SELECT water_count FROM tree_state WHERE member_id=$1`, [member.id]);
            return res.json({ ok: true, replayed: true, balance: Number(prior.balance_after), given: t.rows[0]?.water_count ?? 0 });
        }
        const out = await withTx(async (client) => {
            await lockMember(client, member.id);
            const ledger = await insertLedger(client, { memberId: member.id, delta: -cfg.water_cost, reason: '나무 물주기', refType: 'tree', refId: null, idemKey: idem });
            const up = await client.query(
                `INSERT INTO tree_state (member_id, water_count, level, updated_at) VALUES ($1, 1, 1, now())
                 ON CONFLICT (member_id) DO UPDATE SET water_count = tree_state.water_count + 1, updated_at = now()
                 RETURNING water_count`, [member.id]);
            const waterCount = Number(up.rows[0].water_count);   // #849: 자사몰 길도 레벨 저장(종전엔 내부 /tree/water 만 적어 전원 Lv1)
            await client.query(`UPDATE tree_state SET level=$1 WHERE member_id=$2`, [calcLevel(cfg.level_thresholds, waterCount), member.id]);
            return { ledger, waterCount };
        });
        const goal = cfg.level_thresholds.slice(-1)[0] || 100;
        if (!BETA && out.waterCount === goal && typeof notify === 'function') {   /* #1136-a 베타 = 수확 알림 0 */
            notify(`🌳 [귤나무 수확!] 회원 ${mid} — 물 ${goal}개 달성. **지금 제일 싱싱한 제철 귤 4.5kg** 발송 안내 필요(배송지 확인)`);
        }
        res.json({ ok: true, replayed: false, balance: Number(out.ledger.balance_after), given: out.waterCount });
    }));

    // 룰렛 — 티켓(실주문 대사) 검증 → 서버 추첨 → 지급/기록
    router.post('/pub/spin', pubGate, pubWrap(async (req, res) => {
        const mid = pubMid((req.body || {}).mid);
        const cfg = await loadConfig();
        const member = await resolveMember(mid, null);
        const orders = await countDeliveredOrders(mid);   // #277: 배송완료 기준
        const used = await pool.query(`SELECT COUNT(*)::int AS n FROM roulette_spins WHERE member_id=$1`, [member.id]);
        if (used.rows[0].n >= orders) return res.status(403).json({ error: '룰렛 이용권이 없어요 — 배송이 완료되면 1건당 1번 드려요 🍊' });
        const out = await withTx(async (client) => {
            await lockMember(client, member.id);
            const prize = weightedDraw(cfg.probabilities);
            const ins = await client.query(
                `INSERT INTO roulette_spins (member_id, spin_date, result_key, points) VALUES ($1,$2,$3,$4) RETURNING id`,
                [member.id, kstDateStr(), prize.key, prize.points]);
            const spinId = ins.rows[0].id;
            let ledger = null;
            if (prize.points > 0) {
                ledger = await insertLedger(client, {
                    memberId: member.id, delta: prize.points,
                    reason: `룰렛 당첨(${prize.label})`, refType: 'roulette', refId: String(spinId), idemKey: 'spin:' + spinId });
            }
            let grantId = null;
            if (/^coupon/.test(prize.key) || prize.key === 'box' || prize.key === 'upgrade') {
                const gr = await client.query(
                    `INSERT INTO reward_grants (member_id, kind, amount, status, month_key, idem_key)
                     VALUES ($1,$4,1,'${BETA ? 'beta' : 'pending'}',$2,$3) ON CONFLICT (idem_key) DO NOTHING RETURNING id`,
                    [member.id, kstMonthKey(), 'spin-' + prize.key + ':' + spinId, prize.key]);
                grantId = gr.rows[0] ? gr.rows[0].id : null;   /* #467: 후처리(자동 발급·안내)용 — 충돌(중복)이면 null */
            }
            return { spinId, prize, ledger, grantId };
        });
        if (!BETA && (/^coupon/.test(out.prize.key) || out.prize.key === 'box' || out.prize.key === 'upgrade')) {   /* #1136-a 베타 = 쿠폰 발급·알림 0(기록만) */
            if (typeof onRewardGrant === 'function') {
                // #467(대표 GO 9/23): 쿠폰 = 당첨 즉시 자동 발급 + 발급 안내 알림톡 — 응답을 막지 않도록 비동기. 텔레그램 안내도 후처리가 담당(성공/실패 문구 분기).
                const payload = { grantId: out.grantId, member: { id: member.id, member_key: member.member_key, nickname: member.nickname }, prize: { key: out.prize.key, label: out.prize.label } };
                setImmediate(() => { Promise.resolve().then(() => onRewardGrant(payload)).catch(e => console.error('[룰렛 후처리 #467]', String(e && e.message || e).slice(0, 200))); });
            } else if (typeof notify === 'function') {
                // #340: 대표가 이 메시지만 보고 바로 지급할 수 있어야 한다 — 회원ID·이름·미지급 누계·처리 위치.
                let pend = '';
                try {
                    const q = await pool.query("SELECT COUNT(*)::int AS n FROM reward_grants WHERE status='pending'");
                    pend = ' · 미지급 누적 ' + q.rows[0].n + '건';
                } catch (_) { /* 집계 실패는 알림에 영향 없음 */ }
                notify(`🎡 [룰렛 실물 당첨] ${out.prize.label}\n회원ID ${member.member_key}${member.nickname ? ' (' + member.nickname + ')' : ''}${pend}\n→ 카페24 관리자에서 회원ID로 찾아 발급 후, 문의 관리 > 🎁 당첨 지급에서 [지급완료]`);
            }
        }
        await audit('create', 'roulette_spin', out.spinId, BETA ? { member_id: member.id, result: out.prize.key, pub: true, beta: true } : { member_id: member.id, result: out.prize.key, pub: true });
        res.json({
            ok: true, result: { key: out.prize.key, label: out.prize.label, points: out.prize.points },
            balance: out.ledger ? Number(out.ledger.balance_after) : (await currentBalance(member.id)),
            tickets: Math.max(0, orders - used.rows[0].n - 1),
        });
    }));

    /* ══════ #1136-a 베타 전용 게임 길 2개 — beta:true 장착에서만 생김(실서비스 /api/mall 엔 없음) ══════
       판 기록 = points_ledger 줄(새 표 0): 시작 = delta 0 · idem 'gamestart:<회원id>:<KST날짜>:<n>' · ref_type 'game' · ref_id = play_id
       끝 = delta 물방울 · idem 'gameend:<play_id>'(같은 판 두 번 = 처음 결과). 날짜·경과 시간은 SQL 안에서(KST · 렌더 = UTC).
       점수는 기록만 · 물방울은 서버가 설정 범위 안에서 정함(점수 조작 이득 0). bonus_plays 칸은 자리만(2판에서 씀). */
    let gameStatus = null, gameBestFn = null;
    if (BETA) {
        const GAME_RE = /^[a-z0-9_-]{1,20}$/;
        const PLAY_RE = /^[a-f0-9]{24}$/;
        const GAME_MIN_SEC = 5, GAME_MAX_SEC = 1800;
        const gameErr = (msg, status) => { const e = new Error(msg); e.status = status || 400; return e; };
        const gameCfg = async () => {
            let raw = null;
            try { raw = await cfgGet('mall_beta_game_config'); } catch (_) { raw = null; }
            const g = (raw && typeof raw === 'object' && raw.game && typeof raw.game === 'object') ? raw.game : {};
            const int = (v, d, lo, hi) => { const n = Number(v); return (v !== null && v !== '' && Number.isInteger(n) && n >= lo && n <= hi) ? n : d; };
            const lo = int(g.drops_min, 1, 0, 20);
            let hi = int(g.drops_max, 3, 0, 20);
            if (hi < lo) hi = lo;
            return { daily_max: int(g.daily_max, 3, 0, 50), drops_min: lo, drops_max: hi, score_cap: int(g.score_cap, 5000, 1, 999999999),
                invite_plays_inviter: int(g.invite_plays_inviter, 2, 0, 20), invite_plays_friend: int(g.invite_plays_friend, 1, 0, 20),
                invite_daily_cap: int(g.invite_daily_cap, 3, 0, 50), invite_weekly_cap: int(g.invite_weekly_cap, 10, 0, 500) };   /* #1139 친구 초대 = 판 수만(물방울·쿠폰 0) */   /* #1138-b score_cap 넘는 점수 = 순위 표에 안 넣음 */
        };
        const kstToday = async (q) => (await q.query(`SELECT to_char((now() AT TIME ZONE 'Asia/Seoul')::date, 'YYYY-MM-DD') AS d`)).rows[0].d;
        const gameUsed = async (q, memberId, day) => (await q.query(
            `SELECT COUNT(*)::int AS n FROM points_ledger WHERE member_id=$1 AND idem_key LIKE $2`,
            [memberId, 'gamestart:' + memberId + ':' + day + ':%'])).rows[0].n;
        /* #1139 그날(KST) 초대로 받은 추가 판 = mall_game_invites 의 성립 줄(초대한 사람 inviter_plays · 초대받은 사람 friend_plays) · 표 없거나 실패 = 0 */
        const WEEK_START = `(date_trunc('week', now() AT TIME ZONE 'Asia/Seoul') AT TIME ZONE 'Asia/Seoul')`;
        const gameBonus = async (q, memberId, day) => {
            try {
                const r = await q.query(
                    `SELECT COALESCE(SUM(CASE WHEN inviter_member_id=$1 THEN inviter_plays ELSE 0 END), 0)::int AS inv_p,
                            COALESCE(SUM(CASE WHEN friend_member_id=$1 THEN friend_plays ELSE 0 END), 0)::int AS fr_p,
                            (COUNT(*) FILTER (WHERE inviter_member_id=$1))::int AS done_today
                       FROM mall_game_invites WHERE done_day = $2::date AND (inviter_member_id=$1 OR friend_member_id=$1)`, [memberId, day]);
                const x = r.rows[0] || {};
                return { bonus: (Number(x.inv_p) || 0) + (Number(x.fr_p) || 0), done_today: Number(x.done_today) || 0 };
            } catch (e) { return { bonus: 0, done_today: 0 }; }
        };
        gameStatus = async (memberId) => {
            const gc = await gameCfg();
            const day = await kstToday(pool);
            const used = await gameUsed(pool, memberId, day);
            const bn = await gameBonus(pool, memberId, day);
            const max = gc.daily_max + bn.bonus;   /* bonus_plays 자리 = 그날 초대 추가 판 */
            return { left: Math.max(0, max - used), max, bonus: bn.bonus, invite: { done_today: bn.done_today, cap: gc.invite_daily_cap } };
        };
        /* #1138-b 최고 기록 = 새 표 mall_game_scores 에서(게임별 best {게임:{score,stage}} + 전체 best_score·best_stage) · 표 없거나 실패 = 0(지갑은 그대로 뜸) */
        const gameBest = async (memberId) => {
            const best = {}; let bs = 0, bst = 0;
            try {
                const r = await pool.query(`SELECT game, MAX(score)::int AS s, MAX(stage)::int AS st FROM mall_game_scores WHERE member_id=$1 GROUP BY game`, [memberId]);
                for (const x of r.rows) {
                    best[x.game] = { score: Number(x.s) || 0, stage: x.st == null ? 0 : Number(x.st) };
                    bs = Math.max(bs, best[x.game].score); bst = Math.max(bst, best[x.game].stage);
                }
            } catch (e) { console.error('[mall-beta] 최고 기록 읽기 실패:', e && e.message); }
            return { best_score: bs, best_stage: bst, best };
        };
        /* 순위 이름 = 가린 이름(전*범 · 두 글자 = 전*) · 이름 없으면 아이디 앞 2자 + *** · 아이디·번호 전체는 응답에 안 넣음 */
        const maskName = (nick, mkey) => {
            const a = [...String(nick || '').trim()];
            if (a.length >= 3) return a[0] + '*'.repeat(a.length - 2) + a[a.length - 1];
            if (a.length >= 1) return a[0] + '*';
            return String(mkey || '').slice(KP.length).slice(0, 2) + '***';
        };
        /* 화면이 읽은 회원 이름(game-end 본문 name) = 한글·영문·빈칸만 20자 · 이상하면 버림 */
        const cleanName = (v) => String(v == null ? '' : v).replace(/[^가-힣A-Za-z ]/g, '').replace(/ +/g, ' ').trim().slice(0, 20);
        gameBestFn = gameBest;
        const STAT_KEYS = ['gold', 'max_combo', 'miss', 'rot_tap', 'clears', 'sec', 'goal', 'goal_hit'];
        /* 게임 v2 기록용 = 숫자만 추림(정수 0~1천만 · goal_hit 은 참/거짓 → 1/0) · 이상한 값은 버림 · JSON 300자 안 */
        const cleanStats = (st) => {
            const out = {};
            if (!st || typeof st !== 'object' || Array.isArray(st)) return out;
            for (const k of STAT_KEYS) {
                let v = st[k];
                if (k === 'goal_hit' && typeof v === 'boolean') v = v ? 1 : 0;
                if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 10000000) continue;
                out[k] = Math.floor(v);
            }
            return JSON.stringify(out).length <= 300 ? out : {};
        };

        router.post('/pub/game-start', pubGate, pubWrap(async (req, res) => {
            const b = req.body || {};
            const mid = pubMid(b.mid);
            const game = String(b.game || '').trim();
            if (!GAME_RE.test(game)) throw gameErr('게임 이름 오류');
            const gc = await gameCfg();
            const member = await resolveMember(mid, null);
            const bonus = (await gameBonus(pool, member.id, await kstToday(pool))).bonus;   /* #1139 트랜잭션 밖에서 읽음(표 오류가 트랜잭션을 깨지 않게) */
            const cap = gc.daily_max + bonus;
            const out = await withTx(async (client) => {
                await lockMember(client, member.id);   /* 같은 회원 동시 시작 = 직렬화 → 하루 판 수 넘침 0 */
                const day = await kstToday(client);
                const used = await gameUsed(client, member.id, day);
                if (used >= cap) return { limit: true };
                const playId = crypto.randomBytes(12).toString('hex');
                await insertLedger(client, { memberId: member.id, delta: 0, reason: '게임 시작(' + game + ')', refType: 'game', refId: playId,
                    idemKey: 'gamestart:' + member.id + ':' + day + ':' + (used + 1) });
                return { playId, left: cap - used - 1 };
            });
            if (out.limit) return res.json({ ok: false, reason: 'limit', left: 0, max: cap });
            await audit('create', 'mall_game_play', member.id, { beta: true, game, play_id: out.playId });
            res.json({ ok: true, play_id: out.playId, left: out.left, max: cap });
        }));

        router.post('/pub/game-end', pubGate, pubWrap(async (req, res) => {
            const b = req.body || {};
            const mid = pubMid(b.mid);
            const playId = String(b.play_id || '');
            if (!PLAY_RE.test(playId)) throw gameErr('판 번호 오류');
            const sn = Number(b.score);
            const score = Number.isFinite(sn) ? Math.max(0, Math.min(999999999, Math.floor(sn))) : 0;
            const stn = Number(b.stage);
            const stage = (b.stage != null && Number.isInteger(stn) && stn >= 0 && stn <= 999) ? stn : null;   /* #1136-g 도달 단계 · 이상하면 버림 */
            const stats = cleanStats(b.stats);
            const member = await resolveMember(mid, cleanName(b.name) || null);   /* #1138-b 이름 있으면 베타 회원 nickname 에 저장(없으면 그대로) */
            const endKey = 'gameend:' + playId;
            const replay = async (row) => {
                if (row.member_id !== member.id) throw gameErr('다른 회원의 판이에요', 403);
                return res.json({ ok: true, replayed: true, drops: Number(row.delta), left: (await gameStatus(member.id)).left });
            };
            const prior = await findLedgerByIdem(endKey);
            if (prior) return replay(prior);
            const st = await pool.query(
                `SELECT member_id, reason, EXTRACT(EPOCH FROM (LOCALTIMESTAMP - created_at))::float8 AS age
                   FROM points_ledger WHERE ref_type='game' AND ref_id=$1 AND idem_key LIKE 'gamestart:%' LIMIT 1`, [playId]);
            if (!st.rows.length) throw gameErr('시작하지 않은 판이에요', 403);
            if (st.rows[0].member_id !== member.id) throw gameErr('다른 회원의 판이에요', 403);
            const age = Number(st.rows[0].age);
            if (!(age >= GAME_MIN_SEC)) throw gameErr('너무 빨리 끝났어요');
            if (age > GAME_MAX_SEC) throw gameErr('시간이 지난 판이에요');
            const gm = /^게임 시작\(([a-z0-9_-]{1,20})\)$/.exec(String(st.rows[0].reason || ''));
            const game = gm ? gm[1] : null;
            const gc = await gameCfg();
            const drops = gc.drops_min + crypto.randomInt(gc.drops_max - gc.drops_min + 1);
            let row, inviteDone = null;
            try {
                row = await withTx(async (client) => {
                    await lockMember(client, member.id);
                    const led = await insertLedger(client, { memberId: member.id, delta: drops, reason: ('게임 물방울(점수 ' + score + (stage != null ? ' · 단계 ' + stage : '') + ')').slice(0, 100),
                        refType: 'game', refId: playId, idemKey: endKey });
                    if (game && score <= gc.score_cap) {
                        /* #1138-b 순위 표 1줄(같은 트랜잭션) · 표 문제로 실패해도 물방울은 그대로(SAVEPOINT) */
                        await client.query('SAVEPOINT gs');
                        try {
                            await client.query(`INSERT INTO mall_game_scores (member_id, game, score, stage, stats, play_id) VALUES ($1,$2,$3,$4,$5::jsonb,$6) ON CONFLICT (play_id) DO NOTHING`,
                                [member.id, game, score, stage, JSON.stringify(stats), playId]);
                            await client.query('RELEASE SAVEPOINT gs');
                        } catch (e) { await client.query('ROLLBACK TO SAVEPOINT gs'); console.error('[mall-beta] 순위 기록 실패:', e && e.message); }
                    }
                    /* #1139 초대 성립 = 초대받은 사람이 수락 뒤 처음 끝낸 판 → 양쪽 그날 추가 판(하루 상한 · 초대한 사람 주간 인원 상한) · 실패해도 물방울 그대로(SAVEPOINT) */
                    await client.query('SAVEPOINT gi');
                    try {
                        const iv = (await client.query(`SELECT id, inviter_member_id FROM mall_game_invites WHERE friend_member_id=$1 AND done_at IS NULL FOR UPDATE`, [member.id])).rows[0];
                        if (iv) {
                            const day = await kstToday(client);
                            const got = async (mId) => (await gameBonus(client, mId, day)).bonus;
                            const wk = (await client.query(`SELECT COUNT(*)::int AS n FROM mall_game_invites WHERE inviter_member_id=$1 AND done_at >= ${WEEK_START}`, [iv.inviter_member_id])).rows[0].n;
                            const invP = wk >= gc.invite_weekly_cap ? 0 : Math.min(gc.invite_plays_inviter, Math.max(0, gc.invite_daily_cap - await got(iv.inviter_member_id)));
                            const frP = Math.min(gc.invite_plays_friend, Math.max(0, gc.invite_daily_cap - await got(member.id)));
                            await client.query(`UPDATE mall_game_invites SET done_at=now(), done_day=$2::date, inviter_plays=$3, friend_plays=$4 WHERE id=$1`, [iv.id, day, invP, frP]);
                            inviteDone = { friend_plays: frP, inviter_plays: invP };
                        }
                        await client.query('RELEASE SAVEPOINT gi');
                    } catch (e) { await client.query('ROLLBACK TO SAVEPOINT gi'); inviteDone = null; console.error('[mall-beta] 초대 성립 실패:', e && e.message); }
                    return led;
                });
            } catch (err) {
                if (isUniqueViolation(err, 'idem')) { const again = await findLedgerByIdem(endKey); if (again) return replay(again); }
                throw err;
            }
            await audit('grant', 'mall_game_play', member.id, { beta: true, play_id: playId, score, drops, stage, stats });
            if (inviteDone) await audit('grant', 'mall_game_invite', member.id, Object.assign({ beta: true }, inviteDone));
            const body = { ok: true, drops, left: (await gameStatus(member.id)).left, balance: Number(row.balance_after) };
            if (inviteDone) body.invite = { done: true, plays: inviteDone.friend_plays };   /* #1139 초대 성립 = 이 판으로 내 추가 판 n */
            res.json(body);
        }));

        /* #1138-b 게임 순위 = 게임별 · 주간(KST 월요일 0시부터) 또는 전체 · 회원당 그 기간 최고 점수 1줄 · 동점은 먼저 낸 사람 · 위 30 + 내 자리 */
        router.get('/pub/game-rank', pubGate, pubWrap(async (req, res) => {
            const mid = pubMid(req.query.mid);
            const game = String(req.query.game || '').trim();
            if (!GAME_RE.test(game)) throw gameErr('게임 이름 오류');
            const period = req.query.period === 'all' ? 'all' : 'week';
            const member = await resolveMember(mid, null);
            const r = await pool.query(`
                WITH b AS (SELECT DISTINCT ON (s.member_id) s.member_id, s.score, s.stage, s.created_at
                             FROM mall_game_scores s JOIN mall_members m ON m.id = s.member_id AND m.deleted_at IS NULL AND m.member_key LIKE $3
                            WHERE s.game = $1 AND ($2::text = 'all' OR s.created_at >= (date_trunc('week', now() AT TIME ZONE 'Asia/Seoul') AT TIME ZONE 'Asia/Seoul'))
                            ORDER BY s.member_id, s.score DESC, s.created_at ASC, s.id ASC),
                     k AS (SELECT b.*, (ROW_NUMBER() OVER (ORDER BY b.score DESC, b.created_at ASC, b.member_id ASC))::int AS rank FROM b)
                SELECT k.rank, k.member_id, k.score, k.stage, m.nickname, m.member_key
                  FROM k JOIN mall_members m ON m.id = k.member_id
                 WHERE k.rank <= 30 OR k.member_id = $4 ORDER BY k.rank`, [game, period, KP + '%', member.id]);
            const top = r.rows.filter(x => x.rank <= 30).map(x => ({ rank: x.rank, name: maskName(x.nickname, x.member_key), score: Number(x.score), stage: x.stage == null ? 0 : Number(x.stage), me: x.member_id === member.id }));
            const mine = r.rows.find(x => x.member_id === member.id);
            res.json({ game, period, top, me: mine ? { rank: mine.rank, score: Number(mine.score), stage: mine.stage == null ? 0 : Number(mine.stage) } : { rank: null, score: 0, stage: 0 } });
        }));

        /* ══ #1139 친구 초대 = 게임 판 수 추가(대표 · 물방울·쿠폰 0) ══
           코드 = 회원마다 고정 8자 무작위(points_ledger delta 0 줄 · idem 'invcode:<회원id>' · ref_id = 코드) · 아이디를 되짚을 수 없음
           수락 = 자기 코드 X · 초대받은 사람 평생 1번(friend_member_id UNIQUE) · 맞초대 X → 그 뒤 게임 1판 끝내면 성립(위 game-end) */
        const CODE_AB = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
        const CODE_RE = /^[A-Z0-9]{8}$/;
        router.get('/pub/invite-code', pubGate, pubWrap(async (req, res) => {
            const mid = pubMid(req.query.mid);
            const member = await resolveMember(mid, null);
            const key = 'invcode:' + member.id;
            if (!(await findLedgerByIdem(key))) {
                let code = '';
                for (let t = 0; t < 5 && !code; t++) {
                    let c = '';
                    for (let i = 0; i < 8; i++) c += CODE_AB[crypto.randomInt(CODE_AB.length)];
                    const ex = await pool.query(`SELECT 1 FROM points_ledger WHERE ref_type='invite_code' AND ref_id=$1 LIMIT 1`, [c]);
                    if (!ex.rows.length) code = c;
                }
                if (!code) throw gameErr('잠시 뒤 다시 해 주세요', 503);
                try {
                    await withTx(async (client) => {
                        await lockMember(client, member.id);
                        return insertLedger(client, { memberId: member.id, delta: 0, reason: '초대 코드', refType: 'invite_code', refId: code, idemKey: key });
                    });
                } catch (err) { if (!isUniqueViolation(err, 'idem')) throw err; }
            }
            const r = await pool.query(`SELECT ref_id FROM points_ledger WHERE idem_key=$1`, [key]);
            res.json({ ok: true, code: r.rows[0].ref_id });
        }));
        router.post('/pub/invite-accept', pubGate, pubWrap(async (req, res) => {
            const b = req.body || {};
            const mid = pubMid(b.mid);
            const code = String(b.code || '').trim().toUpperCase();
            if (!CODE_RE.test(code)) return res.json({ ok: false, reason: 'bad_code' });
            const member = await resolveMember(mid, null);
            const own = await pool.query(
                `SELECT l.member_id FROM points_ledger l JOIN mall_members m ON m.id = l.member_id AND m.deleted_at IS NULL AND m.member_key LIKE $2
                  WHERE l.ref_type='invite_code' AND l.ref_id=$1 LIMIT 1`, [code, KP + '%']);
            if (!own.rows.length) return res.json({ ok: false, reason: 'bad_code' });
            const inviter = own.rows[0].member_id;
            if (inviter === member.id) return res.json({ ok: false, reason: 'self' });
            const had = await pool.query(
                `SELECT friend_member_id FROM mall_game_invites WHERE friend_member_id=$1 OR (inviter_member_id=$1 AND friend_member_id=$2) LIMIT 1`, [member.id, inviter]);
            if (had.rows.length) return res.json({ ok: false, reason: had.rows[0].friend_member_id === member.id ? 'already' : 'mutual' });
            try {
                await pool.query(`INSERT INTO mall_game_invites (inviter_member_id, friend_member_id, code) VALUES ($1,$2,$3)`, [inviter, member.id, code]);
            } catch (err) { if (isUniqueViolation(err)) return res.json({ ok: false, reason: 'already' }); throw err; }
            await audit('create', 'mall_game_invite', member.id, { beta: true, inviter_member_id: inviter });
            res.json({ ok: true, state: 'accepted', need: 'play_one' });
        }));

        /* 베타는 공개 길(/pub)만 — 토큰 내부 길(회원·포인트 적립·나무 등)은 베타 장착에서 열지 않는다 */
        router.use((req, res) => res.status(404).json({ error: '베타는 공개 길만 열려 있어요' }));
    }

    // ── 전역 게이트 ──────────────────────────────────────────────
    // 🔴 프로토타입 인증: 단일 서버 토큰 — member_key 신원 위조는 못 막음.
    //    회원별 위조 방지(카페24 로그인 연동 서명 등)는 "대표 확인 필요".
    const rl = new Map(); // ip → {n, reset}  [A6]
    router.use((req, res, next) => {
        if (process.env.MALL_API !== 'on') return res.status(503).json({ error: '준비 중' });
        const token = process.env.MALL_API_TOKEN;
        if (!token) return res.status(503).json({ error: '준비 중' }); // 토큰 미설정 = 미개방
        const auth = String(req.headers['authorization'] || '');
        const bearer = auth.startsWith('Bearer ') ? auth.slice(7) : '';
        if (!bearer || !safeEqual(bearer, token)) return res.status(401).json({ error: '인증 실패' });
        // QA D4: 전역 json 파서(15mb)가 라우터 레벨 한도보다 먼저 돌므로 게이트에서 바디 크기 직접 상한 (외부 노출 API 방어)
        if (Number(req.headers['content-length'] || 0) > 51200) return res.status(413).json({ error: '요청이 너무 큽니다' });
        // 레이트리밋 (인메모리 — 단일 인스턴스 전제, 프로토타입)
        const now = Date.now();
        const ip = req.ip || req.socket?.remoteAddress || '?';
        let b = rl.get(ip);
        if (!b || now > b.reset) { b = { n: 0, reset: now + 60000 }; rl.set(ip, b); }
        if (++b.n > RATE_PER_MIN) return res.status(429).json({ error: '요청이 너무 잦습니다' });
        if (rl.size > 5000) { for (const [k, v] of rl) if (now > v.reset) rl.delete(k); } // 팽창 방어
        next();
    });

    // ── 공통 헬퍼 ────────────────────────────────────────────────
    const wrap = fn => (req, res) => Promise.resolve(fn(req, res)).catch(err => {
        const status = (err && err.status) || 500;
        if (status >= 500) console.error('[mall-api] 오류:', err && err.message); // 스택·시크릿 응답 미노출
        res.status(status).json({ error: status >= 500 ? '서버 오류' : (err.message || '오류') });
    });

    async function audit(action, targetType, targetId, changes) {
        // 시크릿·연락처 원문 로그 금지 — changes는 호출부에서 마스킹된 값만 전달
        try { await writeAudit({ action, targetType, targetId, changes, source: 'mall-api', actor: null }); }
        catch (_) { /* 감사 실패가 본 처리를 막지 않음 (메인 writeAudit도 자체 catch) */ }
    }

    async function loadConfig() {
        let raw = null;
        try { raw = await cfgGet('mall_game_config'); } catch (_) { /* 폴백 */ }
        if (BETA) {
            /* #1136-a 베타 = 실서비스 설정 위에 베타 칸만 덮음(game 칸만 있어도 확률·레벨·물 값은 실서비스와 같게 · 실서비스 값 무변) */
            let b = null;
            try { b = await cfgGet('mall_beta_game_config'); } catch (_) { b = null; }
            raw = Object.assign({}, (raw && typeof raw === 'object') ? raw : {}, (b && typeof b === 'object') ? b : {});
        }
        return normalizeConfig(raw);
    }

    // 회원 조회 (없으면 404 — 자동 생성은 resolve/spin만)
    async function getMember(memberKey) {
        const r = await pool.query(
            `SELECT id, member_key, nickname, deleted_at FROM mall_members WHERE member_key=$1`, [KP + memberKey]);
        if (!r.rows.length) { const e = new Error('회원 없음 — POST /members/resolve 먼저'); e.status = 404; throw e; }
        const m = r.rows[0];
        if (m.deleted_at) { const e = new Error('사용할 수 없는 회원입니다'); e.status = 403; throw e; }
        return m;
    }

    // upsert 회원 (resolve·spin 공용). deleted 회원은 부활시키지 않음 → 403
    async function resolveMember(memberKey, nickname) {
        const nick = (typeof nickname === 'string' && nickname.trim()) ? nickname.trim().slice(0, 50) : null;
        const r = await pool.query(
            `INSERT INTO mall_members (member_key, nickname) VALUES ($1, $2)
             ON CONFLICT (member_key) DO UPDATE SET nickname = COALESCE(EXCLUDED.nickname, mall_members.nickname)
             RETURNING id, member_key, nickname, created_at, deleted_at,
                       (xmax = 0) AS is_new`,   // xmax=0 → 신규 INSERT 판별
            [KP + memberKey, nick]);   /* #1136-a 베타 = 'beta:아이디' 행 따로 */
        const m = r.rows[0];
        if (m.deleted_at) { const e = new Error('사용할 수 없는 회원입니다'); e.status = 403; throw e; }
        return m;
    }

    // ── 동시성 핵심: 회원 행 FOR UPDATE = 회원별 잔액 변동 직렬화 앵커 ──
    // 방식 선택 이유(주석 요구사항): "원장 마지막 행 잠금"은 첫 거래(행 없음)에
    // 잠글 대상이 없어 레이스 구멍이 생김. mall_members 행은 항상 존재하므로
    // FOR UPDATE로 잡으면 그 회원의 모든 잔액 변동이 완전 직렬화된다. [A4]
    async function lockMember(client, memberId) {
        const r = await client.query(
            `SELECT id, deleted_at FROM mall_members WHERE id=$1 FOR UPDATE`, [memberId]);
        if (!r.rows.length) { const e = new Error('회원 없음'); e.status = 404; throw e; }
        if (r.rows[0].deleted_at) { const e = new Error('사용할 수 없는 회원입니다'); e.status = 403; throw e; }
    }

    // 원장 append (호출부가 lockMember 선행 필수). 음수 잔액 절대 불가.
    async function insertLedger(client, { memberId, delta, reason, refType, refId, idemKey }) {
        const prev = await client.query(
            `SELECT balance_after FROM points_ledger WHERE member_id=$1 ORDER BY id DESC LIMIT 1`, [memberId]);
        const before = prev.rows.length ? Number(prev.rows[0].balance_after) : 0;
        const after = before + delta;
        if (after < 0) { const e = new Error(`잔액 부족 (보유 ${before})`); e.status = 400; throw e; }
        const r = await client.query(
            `INSERT INTO points_ledger (member_id, delta, balance_after, reason, ref_type, ref_id, idem_key)
             VALUES ($1,$2,$3,$4,$5,$6,$7)
             RETURNING id, delta, balance_after, reason, created_at`,
            [memberId, delta, after, reason, refType, refId, idemKey]);
        return r.rows[0];
    }

    async function findLedgerByIdem(idemKey) {
        const r = await pool.query(
            `SELECT id, member_id, delta, balance_after, reason, created_at FROM points_ledger WHERE idem_key=$1`,
            [idemKey]);
        return r.rows[0] || null;
    }

    // idem 재생 응답 [A2]: 같은 회원이면 200 + 기존 결과, 타 회원 충돌은 409
    function replayOr409(res, prior, memberId) {
        if (prior.member_id !== memberId) {
            return res.status(409).json({ error: 'idem_key가 다른 처리에 이미 사용됨' });
        }
        return res.json({
            ok: true, replayed: true,
            ledger_id: prior.id, delta: prior.delta, balance: Number(prior.balance_after),
            created_at: prior.created_at
        });
    }

    // 트랜잭션 래퍼 — 실패 시 전체 ROLLBACK + release 보장 [함정 5]
    async function withTx(fn) {
        const client = await pool.connect();
        try {
            await client.query('BEGIN');
            const out = await fn(client);
            await client.query('COMMIT');
            return out;
        } catch (err) {
            try { await client.query('ROLLBACK'); } catch (_) { /* 이미 끊긴 커넥션 등 */ }
            throw err;
        } finally {
            client.release();
        }
    }

    // ════════════════════════════════════════════════════════════
    // 2. 회원
    // ════════════════════════════════════════════════════════════
    router.post('/members/resolve', wrap(async (req, res) => {
        const { member_key, nickname } = req.body || {};
        checkMemberKey(member_key);
        const m = await resolveMember(member_key, nickname);
        if (m.is_new) await audit('create', 'mall_member', m.id, { member_key });
        res.json({ id: m.id, member_key: m.member_key, nickname: m.nickname, created_at: m.created_at });
    }));

    // ════════════════════════════════════════════════════════════
    // 3. 룰렛
    // ════════════════════════════════════════════════════════════
    // 1일 1회의 진짜 보장 = roulette_spins UNIQUE(member_id, spin_date). [A1]
    // 클라 idem_key는 형식 검증만 하고 원장 idem은 스펙대로 'spin:'+spin행id
    // (spin행이 곧 멱등 앵커 — 재시도는 daily UNIQUE에 걸려 409 + 기존 결과 반환).
    router.post('/roulette/spin', wrap(async (req, res) => {
        const { member_key, idem_key } = req.body || {};
        checkMemberKey(member_key);
        checkIdemKey(idem_key);
        const cfg = await loadConfig();
        const member = await resolveMember(member_key, null);
        const today = kstDateStr(); // [함정 1] KST 날짜 — UTC 금지

        const out = await withTx(async (client) => {
            await lockMember(client, member.id); // [함정 2] 잔액 직렬화
            const prize = weightedDraw(cfg.probabilities);
            /* #256: UNIQUE(member,spin_date) 제약은 "주문 1건당 1회" 정책으로 제거됨(마이그레이션) —
               이 구(토큰) 라우트의 1일 1회는 사전 SELECT로 유지(레거시 호환·미가동 경로) */
            const dup = await client.query(
                `SELECT 1 FROM roulette_spins WHERE member_id=$1 AND spin_date=$2 LIMIT 1`, [member.id, today]);
            if (dup.rows.length) return { already: true };
            const ins = await client.query(
                `INSERT INTO roulette_spins (member_id, spin_date, result_key, points)
                 VALUES ($1,$2,$3,$4)
                 RETURNING id`,
                [member.id, today, prize.key, prize.points]);
            const spinId = ins.rows[0].id;
            let ledger = null;
            if (prize.points > 0) {
                ledger = await insertLedger(client, {
                    memberId: member.id, delta: prize.points,
                    reason: `룰렛 당첨(${prize.label})`, refType: 'roulette', refId: String(spinId),
                    idemKey: 'spin:' + spinId
                });
            }
            if (/^coupon/.test(prize.key) || prize.key === 'box' || prize.key === 'upgrade') {
                // 실발급 아님 — pending 기록만 (개방은 카페24 scope 재동의 후, 대표 확인 5번). #148: 실물성 경품(box·upgrade·쿠폰 등급) 전부 원장 기록.
                await client.query(
                    `INSERT INTO reward_grants (member_id, kind, amount, status, month_key, idem_key)
                     VALUES ($1,$4,1,'pending',$2,$3)
                     ON CONFLICT (idem_key) DO NOTHING`,
                    [member.id, kstMonthKey(), 'spin-' + prize.key + ':' + spinId, prize.key]);
            }
            return { spinId, prize, ledger };
        });

        if (out.already) {
            const cur = await pool.query(
                `SELECT result_key, points, created_at FROM roulette_spins WHERE member_id=$1 AND spin_date=$2`,
                [member.id, today]);
            return res.status(409).json({
                error: '오늘 이미 참여했습니다',
                today: cur.rows[0] || null,
                next_available_at: kstNextMidnightISO()
            });
        }
        await audit('create', 'roulette_spin', out.spinId,
            { member_id: member.id, result: out.prize.key, points: out.prize.points, date: today });
        res.json({
            ok: true, spin_id: out.spinId, date: today,
            result: { key: out.prize.key, label: out.prize.label, points: out.prize.points },
            balance: out.ledger ? Number(out.ledger.balance_after) : null,
            next_available_at: kstNextMidnightISO()
        });
    }));

    router.get('/roulette/status', wrap(async (req, res) => {
        const memberKey = checkMemberKey(req.query.member_key);
        const member = await getMember(memberKey);
        const today = kstDateStr();
        const r = await pool.query(
            `SELECT result_key, points, created_at FROM roulette_spins WHERE member_id=$1 AND spin_date=$2`,
            [member.id, today]);
        res.json({
            date: today,
            spun_today: r.rows.length > 0,
            today: r.rows[0] || null,
            next_available_at: r.rows.length ? kstNextMidnightISO() : null
        });
    }));

    // ════════════════════════════════════════════════════════════
    // 4. 포인트
    // ════════════════════════════════════════════════════════════
    router.get('/points/balance', wrap(async (req, res) => {
        const member = await getMember(checkMemberKey(req.query.member_key));
        const r = await pool.query(
            `SELECT balance_after FROM points_ledger WHERE member_id=$1 ORDER BY id DESC LIMIT 1`, [member.id]);
        res.json({ member_key: member.member_key, balance: r.rows.length ? Number(r.rows[0].balance_after) : 0 });
    }));

    router.get('/points/ledger', wrap(async (req, res) => {
        const member = await getMember(checkMemberKey(req.query.member_key));
        let limit = Number(req.query.limit);
        if (!Number.isInteger(limit) || limit < 1 || limit > 50) limit = 50;
        const r = await pool.query(
            `SELECT id, delta, balance_after, reason, ref_type, ref_id, created_at
             FROM points_ledger WHERE member_id=$1 ORDER BY id DESC LIMIT $2`,
            [member.id, limit]);
        res.json({ member_key: member.member_key, rows: r.rows });
    }));

    // earn/redeem 공용 — kind가 delta 부호를 결정(클라 부호 무시) [A3]
    async function ledgerWrite(req, res, kind) {
        const { member_key, amount, reason, idem_key } = req.body || {};
        checkMemberKey(member_key);
        const amt = checkAmount(amount);
        const rsn = checkReason(reason) || (kind === 'earn' ? '적립' : '사용');
        const idem = kind + ':' + checkIdemKey(idem_key); // 라우트별 접두사 [A2]
        const member = await getMember(member_key);

        // 빠른 재생 경로 (레이스는 아래 23505 처리로 커버)
        const prior = await findLedgerByIdem(idem);
        if (prior) return replayOr409(res, prior, member.id);

        const delta = kind === 'earn' ? amt : -amt;
        let row;
        try {
            row = await withTx(async (client) => {
                await lockMember(client, member.id); // [A4] 직렬화 → 음수 잔액 불가
                return insertLedger(client, {
                    memberId: member.id, delta, reason: rsn,
                    refType: 'api', refId: null, idemKey: idem
                });
            });
        } catch (err) {
            if (isUniqueViolation(err, 'idem')) {        // 동시 재시도 레이스 → 기존 결과 재반환
                const again = await findLedgerByIdem(idem);
                if (again) return replayOr409(res, again, member.id);
            }
            throw err;
        }
        await audit(kind, 'points_ledger', row.id, { member_id: member.id, delta, reason: rsn }); // idem·연락처 등 원문 미기록
        res.json({ ok: true, replayed: false, ledger_id: row.id, delta, balance: Number(row.balance_after) });
    }
    router.post('/points/earn', wrap((req, res) => ledgerWrite(req, res, 'earn')));
    router.post('/points/redeem', wrap((req, res) => ledgerWrite(req, res, 'redeem')));

    // ════════════════════════════════════════════════════════════
    // 5. 나무 키우기
    // ════════════════════════════════════════════════════════════
    router.get('/tree', wrap(async (req, res) => {
        const member = await getMember(checkMemberKey(req.query.member_key));
        const cfg = await loadConfig();
        const r = await pool.query(
            `SELECT level, water_count, updated_at FROM tree_state WHERE member_id=$1`, [member.id]);
        const st = r.rows[0] || { level: 1, water_count: 0, updated_at: null };
        const next = cfg.level_thresholds.find(t => t > st.water_count);
        res.json({
            member_key: member.member_key,
            level: st.level, water_count: st.water_count,
            water_cost: cfg.water_cost,
            next_level_at: next != null ? next : null,   // 최고 레벨이면 null
            level_thresholds: cfg.level_thresholds,
            updated_at: st.updated_at
        });
    }));

    router.post('/tree/water', wrap(async (req, res) => {
        const { member_key, idem_key } = req.body || {};
        checkMemberKey(member_key);
        const idem = 'water:' + checkIdemKey(idem_key);
        const cfg = await loadConfig();
        const member = await getMember(member_key);

        // 재생: 같은 idem이면 물주기 재실행 없이 현재 나무 상태 반환 [A2]
        const prior = await findLedgerByIdem(idem);
        if (prior) {
            if (prior.member_id !== member.id) return res.status(409).json({ error: 'idem_key가 다른 처리에 이미 사용됨' });
            const t = await pool.query(`SELECT level, water_count FROM tree_state WHERE member_id=$1`, [member.id]);
            return res.json({ ok: true, replayed: true, balance: Number(prior.balance_after),
                level: t.rows[0]?.level ?? 1, water_count: t.rows[0]?.water_count ?? 0 });
        }

        let out;
        try {
            out = await withTx(async (client) => {
                await lockMember(client, member.id);
                const ledger = await insertLedger(client, {   // 잔액 부족 시 여기서 400 → 전체 ROLLBACK
                    memberId: member.id, delta: -cfg.water_cost,
                    reason: '나무 물주기', refType: 'tree', refId: null, idemKey: idem
                });
                const up = await client.query(
                    `INSERT INTO tree_state (member_id, water_count, level, updated_at)
                     VALUES ($1, 1, 1, now())
                     ON CONFLICT (member_id) DO UPDATE
                       SET water_count = tree_state.water_count + 1, updated_at = now()
                     RETURNING water_count`,
                    [member.id]);
                const waterCount = Number(up.rows[0].water_count);
                const level = calcLevel(cfg.level_thresholds, waterCount);
                await client.query(`UPDATE tree_state SET level=$1 WHERE member_id=$2`, [level, member.id]);
                return { ledger, waterCount, level };
            });
        } catch (err) {
            if (isUniqueViolation(err, 'idem')) {
                const again = await findLedgerByIdem(idem);
                if (again && again.member_id === member.id) {
                    const t = await pool.query(`SELECT level, water_count FROM tree_state WHERE member_id=$1`, [member.id]);
                    return res.json({ ok: true, replayed: true, balance: Number(again.balance_after),
                        level: t.rows[0]?.level ?? 1, water_count: t.rows[0]?.water_count ?? 0 });
                }
            }
            throw err;
        }
        await audit('water', 'tree_state', member.id,
            { member_id: member.id, cost: cfg.water_cost, water_count: out.waterCount, level: out.level });
        res.json({
            ok: true, replayed: false,
            level: out.level, water_count: out.waterCount,
            balance: Number(out.ledger.balance_after)
        });
    }));

    // ════════════════════════════════════════════════════════════
    // 6. 상품 (읽기 전용 — bot_products, price는 TEXT 원문 그대로)
    // ════════════════════════════════════════════════════════════
    router.get('/products', wrap(async (req, res) => {
        const r = await pool.query(
            `SELECT id, name, price, status FROM bot_products
             WHERE deleted_at IS NULL AND status='판매중' ORDER BY id`);
        res.json({ rows: r.rows });
    }));

    // ════════════════════════════════════════════════════════════
    // 7. 시즌 오픈 대기 신청 (기존 season_waitlist 재사용 — 응답에 연락처 없음)
    // ════════════════════════════════════════════════════════════
    router.post('/season-waitlist', wrap(async (req, res) => {
        const { item, contact, memo } = req.body || {};
        if (typeof item !== 'string' || !item.trim() || item.length > 100) throw badReq('item은 1~100자');
        const digits = String(contact || '').replace(/\D/g, '');
        if (digits.length < 10 || digits.length > 11) throw badReq('연락처는 숫자 10~11자리');
        const memoVal = (typeof memo === 'string' && memo.trim()) ? memo.trim().slice(0, 500) : null;
        // 중복: 직원이 하이픈 포함 저장했을 수 있어 숫자만 비교
        const dup = await pool.query(
            `SELECT id FROM season_waitlist
             WHERE item=$1 AND regexp_replace(contact, '\\D', '', 'g')=$2 AND deleted_at IS NULL`,
            [item.trim(), digits]);
        if (dup.rows.length) return res.status(409).json({ error: '이미 신청된 연락처입니다' });
        const ins = await pool.query(
            `INSERT INTO season_waitlist (item, contact, memo, created_by)
             VALUES ($1,$2,$3,'mall-api') RETURNING id, item, created_at`,
            [item.trim(), digits, memoVal]);
        const row = ins.rows[0];
        // 감사 로그에 연락처 원문 금지 — 마스킹만
        await audit('create', 'season_waitlist', row.id,
            { item: row.item, contact_masked: digits.slice(0, 3) + '****' + digits.slice(-2) });
        res.json({ ok: true, id: row.id, item: row.item, created_at: row.created_at }); // 연락처 미포함
    }));

    // ════════════════════════════════════════════════════════════
    // 8·9. 보상 스텁 (실지급 0건 — 개방 전 501)
    // ════════════════════════════════════════════════════════════
    // 설계 메모: 개방 시 흐름(현재 미구현·주석만) —
    //  ① 카페24 scope 재동의: 쿠폰 = mall.write_promotion, 마일리지 = mall.write_mileage
    //  ② withTx: lockMember → reward_grants INSERT(status 'pending', idem_key
    //     UNIQUE로 멱등) → 카페24 API 성공 시 status 'granted' UPDATE(원장 아님·갱신 허용)
    //  ③ [9] 실물(kind='physical') 월 한도: 당월 합계
    //     SELECT COALESCE(SUM(amount),0) FROM reward_grants
    //      WHERE kind='physical' AND month_key=$당월 AND status<>'canceled'
    //     이 physical_monthly_limit 도달 시 → kind를 'coupon'으로 자동 전환하는 분기.
    const rewardStub = wrap(async (req, res) => {
        // 자리 스텁: 한도 분기 형태만 명시 (실동작 없음)
        // const cfg = await loadConfig();
        // const used = await pool.query(`SELECT COALESCE(SUM(amount),0) AS s FROM reward_grants
        //     WHERE kind='physical' AND month_key=$1 AND status<>'canceled'`, [kstMonthKey()]);
        // const kind = Number(used.rows[0].s) >= cfg.physical_monthly_limit ? 'coupon' : requestedKind;
        res.status(501).json({ error: '카페24 scope 재동의 후 개방 예정' });
    });
    router.post('/rewards/coupon', rewardStub);
    router.post('/rewards/mileage', rewardStub);

    return router;
}

module.exports = { createMallRouter };
