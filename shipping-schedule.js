// shipping-schedule.js — 발송일·도착예정일 자동 계산 (지시 #68 C3 → #69 대표 확정값 보정)
// ★ 대표 확정 규칙 (지시 #69, 2026-07-28):
//   1) 발송 가능 요일 = 월·화·수·목·금·일 (토요일만 발송 불가) + 발송 휴무일 발송 불가
//   2) 발송일 = 주문 다음날. 그날이 토요일·발송휴무일이면 다음 발송 가능일로 밀기
//      · 금 주문 → 일 발송 / 토 주문 → 일 발송 / 일 주문 → 월 발송
//   3) "오전 발송" 표현 유지 (대표 승인)
//   4) 휴무일 = DB(shipping_holidays, 화면 관리 — 판매현황 탭 "🚫 발송 휴무일 관리")에서 읽음.
//      computeShipping의 shipOffSet 인자로 주입 — 미주입 시 아래 시드 목록 폴백(DB 장애 대비)
//   6) 도착 = 발송 후 배달 가능일 1~2번째 (배달 가능일 = 매일 — 도착불가일만 제외 · #1514 대표 12/22: 택배사 주 7일 배송이라 일요일도 도착 예정에 넣음 · 종전 = 일요일 제외 → 금요일 발송이 「토요일 도착」 하루만 나갔음)
//
// 🔴 #336(2026-08-10 대표 확정 — 이 파일의 가장 중요한 전제):
//   **「발송 휴무」와 「도착 불가」는 별개다.** 종전엔 휴무일 하나를 발송·배달 양쪽에서 똑같이 제외했는데,
//   대표 실물 지적으로 그게 틀렸음이 확인됐다 — 8/13은 "우리가 발송을 안 하는 날"일 뿐 **택배 배달은 되는 날**이라,
//   8/12 발송분은 8/13에 정상 도착한다. 종전 계산은 이를 8/17 도착으로 잘못 안내하고 있었다.
//     · shipOffSet  = 우리가 출고하지 않는 날 (달력 「발송휴무」 체크)
//     · arriveOff   = 택배가 배달되지 않는 날 (달력 「도착불가」 체크 — 명절·공휴일 등 특수사항)
//   한 날짜가 둘 다일 수도, 하나만일 수도 있다(예: 광복절 대체휴무 = 우리는 발송 O · 택배 배달 X).
//   대표 원리: **발송일 다음날 = "내일", 그 다음날 = "모레" 도착**이 기본이고, 그 후보에 도착불가일이 끼면
//   그 날짜만 빼고 남은 날로 안내한다(둘 다 끼면 다음 배달 가능일로 밀림).

// 2026년 공휴일 시드 (DB shipping_holidays 초기 투입용 + DB 미주입 시 폴백)
const HOLIDAYS = [
    ['2026-01-01', '신정'],
    ['2026-02-16', '설날 연휴'], ['2026-02-17', '설날'], ['2026-02-18', '설날 연휴'],
    ['2026-03-01', '삼일절'], ['2026-03-02', '삼일절 대체공휴일'],
    ['2026-05-05', '어린이날'],
    ['2026-05-24', '부처님오신날'], ['2026-05-25', '부처님오신날 대체공휴일'],
    ['2026-06-06', '현충일'],
    ['2026-08-15', '광복절'], ['2026-08-17', '광복절 대체공휴일'],
    ['2026-09-24', '추석 연휴'], ['2026-09-25', '추석'], ['2026-09-26', '추석 연휴'],
    ['2026-10-03', '개천절'], ['2026-10-05', '개천절 대체공휴일'],
    ['2026-10-09', '한글날'],
    ['2026-12-25', '성탄절'],
];
const FALLBACK_SET = new Set(HOLIDAYS.map(h => h[0]));
const DAY_KO = ['일', '월', '화', '수', '목', '금', '토'];
const KST_MS = 9 * 3600 * 1000;

// KST 달력일 표현: UTC ms → KST 기준 자정의 UTC Date (요일·날짜 연산용)
function kstDay(ms) {
    const k = new Date(ms + KST_MS);
    return new Date(Date.UTC(k.getUTCFullYear(), k.getUTCMonth(), k.getUTCDate()));
}
function ymd(d) { return d.toISOString().slice(0, 10); }
function addDays(d, n) { return new Date(d.getTime() + n * 86400000); }
function isHoliday(d, set) { return (set || FALLBACK_SET).has(ymd(d)); }
function isShipDay(d, set) { return d.getUTCDay() !== 6 && !isHoliday(d, set); }                       // 발송: 토요일·발송휴무일만 불가
// #336: 배달 판정은 **도착불가 집합**만 본다(발송휴무는 배달에 영향 없음 — 위 머리말 참조).
//   arriveOff 미주입 시엔 시드 공휴일로 폴백(DB 장애 대비 — 공휴일은 배달도 없다는 보수적 기본값).
function isDeliveryDay(d, arriveOff) { return !isHoliday(d, arriveOff); }       // 배달: 도착불가일만 불가(#1514 일요일도 배달 · 금요일 발송 = 토~일 도착)
function nextMatching(d, pred) { let x = addDays(d, 1); for (let i = 0; i < 30; i++) { if (pred(x)) return x; x = addDays(x, 1); } return x; }

// 도착 표현 (#335, 2026-08-10 — 대표 실물 "수~월 도착으로 뜬다"):
//   종전엔 "배달 가능일 1~2번째"를 무조건 `수~월`처럼 범위로 붙였다. 연휴가 끼면 두 후보가 6일씩 벌어져
//   손님에게 "도착까지 일주일"로 읽힌다(실측: 8/13~8/17 택배사 휴무 등록 → `수~화`).
//   → 두 후보가 **연속일 때만** 범위로 표기하고, 사이에 휴무가 끼면 **가장 빠른 도착일 하나만** 적는다.
//   → 첫 도착일이 발송 다음날이 아니면(연휴로 밀린 경우) **날짜를 함께** 적어 요일만 보고 오해하지 않게 한다.
function arrivePhrase(shipDay, a1, a2) {
    const md = d => `${d.getUTCMonth() + 1}/${d.getUTCDate()}`;
    const gapShip = Math.round((a1 - shipDay) / 86400000);   // 발송 → 첫 도착
    const gapArr = Math.round((a2 - a1) / 86400000);         // 첫 도착 → 둘째 도착
    const d1 = DAY_KO[a1.getUTCDay()], d2 = DAY_KO[a2.getUTCDay()];
    if (gapArr === 1) return gapShip > 1 ? `${d1}(${md(a1)})~${d2} 도착 예정` : `${d1}~${d2} 도착 예정`;
    return gapShip > 1 ? `${d1}요일(${md(a1)}) 도착 예정` : `${d1}요일 도착 예정`;
}

// 발송일 상대 표현: 내일/모레/그 이후는 요일+날짜
function shipPhrase(orderDay, shipDay) {
    const diff = Math.round((shipDay - orderDay) / 86400000);
    const dow = DAY_KO[shipDay.getUTCDay()];
    if (diff === 0) return `오늘 ${dow}요일`;   // #171: 8시 前 주문 = 당일 발송
    if (diff === 1) return `내일 ${dow}요일`;
    if (diff === 2) return `모레 ${dow}요일`;
    if (diff <= 7) return `${dow}요일(${shipDay.getUTCMonth() + 1}/${shipDay.getUTCDate()})`;
    return `${shipDay.getUTCMonth() + 1}월 ${shipDay.getUTCDate()}일 ${dow}요일`;
}

// #336: 발송이 밀린 원인이 된 휴무일의 사유를 찾아준다 (고객 안내에 "왜 늦는지"를 함께 적기 위함).
//   후보일(cand)부터 실제 발송일 전날까지 훑어 **사유가 등록된 발송휴무일**의 첫 사유를 채택.
//   토요일만으로 밀린 경우(사유 없음)는 자명하므로 아무것도 붙이지 않는다.
function shipDelayReason(cand, shipDay, reasonByDate) {
    if (!reasonByDate || !reasonByDate.get || shipDay <= cand) return null;
    for (let d = cand; d < shipDay; d = addDays(d, 1)) {
        const r = reasonByDate.get(ymd(d));
        if (r && String(r).trim()) return String(r).trim();
    }
    return null;
}

/**
 * 주문일시 → 발송·도착 안내 계산
 * @param {Date|number|string} orderAt 주문일시 (기본: 현재)
 * @param {Set<string>|null} shipOffSet 발송 휴무일 'YYYY-MM-DD' 집합 (DB shipping_holidays.no_ship — 미주입 시 시드 폴백)
 * @param {Map<string,string>|null} reasonByDate 날짜별 휴무 사유 (#336 — 발송이 밀렸을 때 그 사유를 문구 끝에 병기.
 *        종전 #73의 "안내 문구로 통째 대체(override)"는 발송일이 사라져 고객이 언제 받는지 알 수 없어 폐지)
 * @param {{forceDay?:'today'|'tomorrow', arriveOff?:Set<string>}} opts
 *        arriveOff = 택배 배달이 안 되는 날 집합 (달력 「도착불가」 — 발송휴무와 별개)
 * @returns {{shipDate:string, arriveStart:string, arriveEnd:string, text:string, reason:string|null, override:boolean}}
 */
function computeShipping(orderAt, shipOffSet, reasonByDate, opts) {
    const ms = orderAt ? new Date(orderAt).getTime() : Date.now();
    const orderDay = kstDay(ms);
    const arriveOff = (opts && opts.arriveOff) || null;
    // 지시 #171(대표 확정 — 8시 마감 컷오프): 주문 ~07:59 = 당일 발송 후보, 09:00~ = 익일 후보.
    //   (08시대 주문은 홀드 구간 — 호출부(collectKakaoNotify)에서 보류. 이 함수가 직접 받으면 익일 기본)
    //   opts.forceDay: 'today'|'tomorrow' — 보류 건 [수기 발송] 시 대표 선택으로 강제.
    const kstHour = new Date(ms + KST_MS).getUTCHours();
    const force = opts && opts.forceDay;
    const cand = (force === 'today' || (!force && kstHour < 8)) ? orderDay : addDays(orderDay, 1);
    const shipDay = isShipDay(cand, shipOffSet) ? cand : nextMatching(cand, d => isShipDay(d, shipOffSet));   // 후보일 포함, 토·발송휴무일이면 밀기
    const arrive1 = nextMatching(shipDay, d => isDeliveryDay(d, arriveOff));       // 규칙6: 발송 후 첫 배달 가능일
    const arrive2 = nextMatching(arrive1, d => isDeliveryDay(d, arriveOff));       //        ~ 둘째 배달 가능일
    const reason = shipDelayReason(cand, shipDay, reasonByDate);
    const text = `${shipPhrase(orderDay, shipDay)} 오전 발송, ${arrivePhrase(shipDay, arrive1, arrive2)}`
        + (reason ? ` (${delayPhrase(reason, cand, shipDay)})` : '');
    return { shipDate: ymd(shipDay), arriveStart: ymd(arrive1), arriveEnd: ymd(arrive2), text, reason, override: false };
}
// #573(대표 10/7 「알림톡에 한글날 휴무로 일요일 발송된다는 이유가 안 들어간다」): 등록된 사유 글자만 괄호에 붙이던 것(「(공휴일(한글날))」)을
//   「한글날 연휴 휴무로 일요일 발송이에요」 꼴 문장으로. 사유가 이미 문장이면(「휴무」「쉬」「발송」이 든 긴 글) 등록한 그대로 둔다.
//   알림톡 변수 값이라 템플릿 재심사 없음. 봇(톡톡·상품문의)도 같은 계산기를 쓰므로 같은 문장이 나간다.
function delayPhrase(reason, cand, shipDay) {
    const r = String(reason || '').trim();
    if (!r) return '';
    if (/휴무|쉬|발송|배송|택배/.test(r) && r.length > 8) return r;                  // 이미 설명 문장으로 등록한 사유는 그대로
    const name = r.replace(/^(?:공휴일|휴일|연휴)\s*\(\s*(.+?)\s*\)$/, '$1').replace(/\s*(?:공휴일|휴일|휴무|연휴|쉬는\s*날)+\s*$/, '').trim() || r;   // 「시험 휴무」「추석 연휴」 → 「시험」「추석」(뒤에 「연휴 휴무로」를 붙이므로)
    const days = Math.round((shipDay - cand) / 86400000);
    const dow = DAY_KO[shipDay.getUTCDay()];
    return `${name} ${days >= 2 ? '연휴 ' : ''}휴무로 ${dow}요일 발송이에요`;
}

// ── #336: 발송 안내(E·LMS)용 도착 표기 — 발송 당일 기준 "내일/모레"
//   🔴 종전엔 '내일 {{내일요일}}요일~모레 {{모레요일}}요일'을 **문자열로 박아** 요일만 갈아끼웠다.
//      그래서 도착불가일이 끼어 닷새 뒤에 도착하는 건에도 "내일"이 그대로 붙었다(대표 지적).
//      → 실제 간격을 재서 "내일"이 맞을 때만 "내일"이라 쓰고, 아니면 요일+날짜로 적는다.
function arriveGuidePhrase(shipDay, a1, a2) {
    const md = d => `${d.getUTCMonth() + 1}/${d.getUTCDate()}`;
    const g1 = Math.round((a1 - shipDay) / 86400000);   // 발송 → 첫 도착
    const gA = Math.round((a2 - a1) / 86400000);        // 첫 도착 → 둘째 도착
    const d1 = DAY_KO[a1.getUTCDay()], d2 = DAY_KO[a2.getUTCDay()];
    // #585(대표 10/8): 손님이 며칠 뒤 알림톡의 [문의하기]를 누르면 그 문면이 채팅에 다시 인용돼 「오늘 출발·내일 도착」이 거짓처럼 보인다(10/6 발송 건을 10/8 에 봄).
    //   「오늘 출발했습니다!」는 템플릿 고정 문안이라 못 바꾸고, 변수인 도착안내에 날짜를 늘 붙인다 — 「내일 수요일(10/7)~모레 목요일(10/8) 사이 도착 예정」(알림톡 변수 값이라 재심사 없음).
    const first = g1 === 1 ? `내일 ${d1}요일(${md(a1)})` : `${d1}요일(${md(a1)})`;
    if (gA !== 1) return `${first} 도착 예정`;                                   // 둘째 후보가 떨어져 있으면 최단 도착일만
    return `${first}~${g1 === 1 ? `모레 ${d2}요일(${md(a2)})` : `${d2}요일(${md(a2)})`} 사이 도착 예정`;
}
/**
 * 발송(출고) 시점 → 도착 안내 문구
 * @param {Date|number|string} shipAt 발송처리 일시 (기본: 현재)
 * @param {Set<string>|null} arriveOff 도착 불가일 집합
 * @param {Map<string,string>|null} reasonByDate 날짜별 사유 — 도착이 다음날보다 밀렸을 때 사유 병기
 */
function computeArrival(shipAt, arriveOff, reasonByDate) {
    const ms = shipAt ? new Date(shipAt).getTime() : Date.now();
    const shipDay = kstDay(ms);
    const a1 = nextMatching(shipDay, d => isDeliveryDay(d, arriveOff));
    const a2 = nextMatching(a1, d => isDeliveryDay(d, arriveOff));
    // 도착이 발송 다음날이 아니면(중간에 도착불가일) 그 사유를 함께 알린다
    let reason = null;
    if (reasonByDate && reasonByDate.get && Math.round((a1 - shipDay) / 86400000) > 1) {
        for (let d = addDays(shipDay, 1); d < a1; d = addDays(d, 1)) {
            const r = reasonByDate.get(ymd(d));
            if (r && String(r).trim()) { reason = String(r).trim(); break; }
        }
    }
    return { arriveStart: ymd(a1), arriveEnd: ymd(a2), reason,
             text: arriveGuidePhrase(shipDay, a1, a2) + (reason ? ` (${reason})` : '') };
}

/**
 * 발송 안내문 요일 플레이스홀더 치환 (지시 #74) — 발송 당일 기준
 * {{내일요일}} = 발송일 이후 첫 배달 가능일 요일, {{모레요일}} = 둘째 배달 가능일 요일
 * (배달 가능일 = 매일, 도착불가일만 제외 · #1514 — computeShipping 도착 규칙과 동일 기준)
 * @param {string} text 안내문 원문 ({{내일요일}}·{{모레요일}} 포함 가능)
 * @param {Date|number|string} baseAt 발송(출발) 일시 — 기본: 현재
 * @param {Set<string>|null} arriveOff 도착 불가일 집합 (#336 — 발송휴무가 아니라 배달 불가 기준)
 */
function renderGuidePlaceholders(text, baseAt, arriveOff) {
    const ms = baseAt ? new Date(baseAt).getTime() : Date.now();
    const base = kstDay(ms);
    const d1 = nextMatching(base, d => isDeliveryDay(d, arriveOff));
    const d2 = nextMatching(d1, d => isDeliveryDay(d, arriveOff));
    // #1514(대표 12/22 · 12/23 발송분이 「내일(목) ~ 모레(토)」로 찍히던 것): 안내문 글의 「내일」「모레」는 고정 글자라 도착불가일이 끼면 틀린 말이 된다 → 알림톡 도착안내(arriveGuidePhrase)와 같은 뜻으로 맞춤(품목 글은 그대로 둠)
    //   둘째 날이 이어지지 않으면 「 ~ 모레(○)」 조각을 뺌 = 「내일(목) 도착 예정」 · 첫 날이 내일이 아니면 「내일(○)」 → 「○요일(월/일)」 · 그때 「모레(○)」도 「○요일(월/일)」
    const g1 = Math.round((d1 - base) / 86400000), gA = Math.round((d2 - d1) / 86400000);
    const lab = d => `${DAY_KO[d.getUTCDay()]}요일(${d.getUTCMonth() + 1}/${d.getUTCDate()})`;
    let t = String(text || '');
    if (gA !== 1) t = t.replace(/\s*~\s*(모레\s*)?(\(\s*)?\{\{모레요일\}\}(\s*\))?/g, (m, mo, op) => (op ? '' : '요일'));
    if (g1 !== 1) t = t.replace(/내일\s*\(\s*\{\{내일요일\}\}\s*\)/g, lab(d1)).replace(/모레\s*\(\s*\{\{모레요일\}\}\s*\)/g, lab(d2));
    return t
        .replace(/\{\{내일요일\}\}/g, DAY_KO[d1.getUTCDay()])
        .replace(/\{\{모레요일\}\}/g, DAY_KO[d2.getUTCDay()]);
}


// ── #450(대표 GO 9/16 "배송메모에 쓴 날짜를 주문완료 알림톡 발송안내에 반영"): 배송메세지의 발송·도착 요청일 해석
//   배경: 손님이 메모에 「21일 발송」을 써도 알림톡은 「내일 발송」으로 나가 톡톡으로 재확인이 반복됐다(직원 "AI 카톡은 무시하세요" 3회 — 9/10~16 실기록).
//   설계(보수적 — 틀린 날짜를 확정 문구로 내보내지 않는다):
//     · 메모에 날짜(N일·M월 N일·M/N·요일)가 없으면 null → 호출부는 종전 computeShipping 그대로(출력 바이트 동일).
//     · 발송 키워드(발송·출고·출발·보내·출하)가 붙은 날짜 = 발송일 확정 문구(그 날이 출고 가능일이고 최단 발송일 이후일 때만).
//     · 도착 키워드(도착·받·수령·까지)가 붙은 날짜 = 도착 희망일 이틀 전 발송, 그날이 발송 없는 날이거나 지났으면 하루 전(#515 대표 정답 — 도착일이 배달 가능일일 때만).
//     · 「배송」만 있는 경우·키워드 없음·날짜 2개 이상·제외/부정(주말 X·이후·이전…)·계산 불가 = 「요청 확인·담당자 확인 후 발송」 확인형(ack) 문구.
//     · 날짜 2개라도 범위·이어진 이틀 중 하나로 적은 도착 요청(「12~13일 도착」「12일 또는 13일 도착」)은 첫 날짜 하루 전 발송(#519 대표 정답 — 아래 pair).
//     · 요청 발송일이 종전 계산과 같으면 null(종전 문구 그대로).
//   반환: null | { kind:'ship'|'arrive'|'ack', text, reqDate?:'YYYY-MM-DD' }
function memoShipLine(memo, orderAt, shipOffSet, reasonByDate, opts) {
    const raw = String(memo || '').replace(/\s+/g, ' ').trim();
    if (!raw) return null;
    const ms = orderAt ? new Date(orderAt).getTime() : Date.now();
    if (isNaN(ms)) return null;
    const orderDay = kstDay(ms);
    const arriveOff = (opts && opts.arriveOff) || null;
    const normal = computeShipping(ms, shipOffSet, reasonByDate, { arriveOff });
    const normalShip = new Date(normal.shipDate + 'T00:00:00Z');
    const md = d => (d.getUTCMonth() + 1) + '/' + d.getUTCDate();
    const ack = (label) => ({ kind: 'ack', text: '배송메세지에 남겨주신 요청(' + label + ') 확인했어요. 담당자가 확인 후 요청에 맞춰 발송 예정이며, 발송 후 안내 다시 드릴게요' });
    const negative = /(안\s*돼|안돼|안되|말아|말고|제외|피해|빼고|빼주|아닌|이외|이후|이전|전에|전까지|불가)/.test(raw);
    // 날짜 후보: 「M월 N일」·「N일」(범위·기간 표현 제외)·「M/N」
    const found = [];
    const reDay = /(?<![\d~\-–.])(?:(\d{1,2})\s*월\s*)?(\d{1,2})\s*일(?![\d간째분시치씩]|\s*(?:후|뒤|이내|안에|정도|만에|간|째|정도|이상))/g;
    let m;
    while ((m = reDay.exec(raw))) {
        const mo = m[1] ? Number(m[1]) : null, dd = Number(m[2]);
        if (dd < 1 || dd > 31 || (mo != null && (mo < 1 || mo > 12))) continue;
        found.push({ mo, dd, idx: m.index, len: m[0].length });
    }
    const reSlash = /(?<![\d\-])(\d{1,2})\s*\/\s*(\d{1,2})(?![\d/])/g;
    while ((m = reSlash.exec(raw))) {
        const mo = Number(m[1]), dd = Number(m[2]);
        if (mo < 1 || mo > 12 || dd < 1 || dd > 31) continue;
        found.push({ mo, dd, idx: m.index, len: m[0].length });
    }
    // #452: 「9.22.」·「9.22 (화)」처럼 점으로 쓴 날짜 — 단위(kg·박스 등)가 뒤에 붙으면 제외(2.5kg 오인 방지)
    const reDot = /(?<![\d.])(\d{1,2})\s*\.\s*(\d{1,2})\s*\.?(?=\s*[(\s]|\s*(?:도착|발송|출고|배송|까지|출발|보내|받)|$)/g;
    while ((m = reDot.exec(raw))) {
        const mo = Number(m[1]), dd = Number(m[2]);
        if (mo < 1 || mo > 12 || dd < 1 || dd > 31) continue;
        if (found.some(f => f.idx === m.index)) continue;
        found.push({ mo, dd, idx: m.index, len: m[0].length });
    }
    // #452-b(3일치 실메모): 「9월21~22일」「21~22일」 범위 = 날짜 2개(확인형) — 종전엔 「21~」 쪽이 lookbehind에 걸려 통째로 미인식
    const reRange = /(?:(\d{1,2})\s*월\s*)?(\d{1,2})\s*[~\-–]\s*(\d{1,2})\s*일(?![\d간째분시치씩]|\s*(?:후|뒤|이내|안에|정도|만에|간|째|이상))/g;
    while ((m = reRange.exec(raw))) {
        const d1 = Number(m[2]), d2 = Number(m[3]);
        if (d1 < 1 || d1 > 31 || d2 < 1 || d2 > 31) continue;
        if (!found.some(f => f.idx === m.index)) found.push({ mo: m[1] ? Number(m[1]) : null, dd: d1, idx: m.index, len: m[0].length });
        found.push({ mo: m[1] ? Number(m[1]) : null, dd: d2, idx: m.index + 1, len: m[0].length - 1, rangeEnd: true });
    }
    // #515-A(대표 10/4): 「9월 21일~22일」「9월18일~21일」처럼 「일」을 두 번 쓴 범위 — 물결·대시 바로 뒤 날짜가 reDay 의 lookbehind 에 걸려 앞 날짜 하나로만 읽히던 것 → 뒤 날짜도 후보에 넣어 날짜 2개(확인형).
    //   띄어 쓴 꼴(「21일 ~ 22일」)·「에서」「부터」로 이은 꼴은 reDay 가 이미 둘 다 잡는다(같은 자리 후보는 다시 넣지 않음).
    const reRange2 = /\d{1,2}\s*일\s*(?:\([월화수목금토일]\)|[월화수목금토일]요일)?\s*(?:[~\-–]|에서|부터)\s*((?:(\d{1,2})\s*월\s*)?(\d{1,2})\s*일(?![\d간째분시치씩]|\s*(?:후|뒤|이내|안에|정도|만에|간|째|이상)))/g;
    while ((m = reRange2.exec(raw))) {
        const mo = m[2] ? Number(m[2]) : null, dd = Number(m[3]);
        if (dd < 1 || dd > 31 || (mo != null && (mo < 1 || mo > 12))) continue;
        const at2 = m.index + m[0].length - m[1].length, end2 = m.index + m[0].length;
        // #519: 뒤 날짜에 달이 적혀 있는데(「2월 27일~3월 2일」) reDay 가 달 없이 「2일」만 읽어 둔 경우 → 달이 붙은 것으로 바꿔 넣는다
        if (mo != null) { for (let k = found.length - 1; k >= 0; k--) if (found[k].idx >= at2 && found[k].idx < end2 && found[k].mo == null && found[k].dd === dd) found.splice(k, 1); }
        if (!found.some(f => f.idx >= at2 && f.idx < end2)) found.push({ mo: mo != null ? mo : null, dd, idx: at2, len: m[1].length, rangeEnd: true });
        reRange2.lastIndex = at2;   // 「20일~21일~22일」처럼 이어 쓴 경우 뒤 날짜에서 다시 시작
    }
    // #517(설날 실자료): 「13,14일」 「13, 14일」처럼 쉼표로 이은 날짜 — 뒤 날짜(14일)만 읽혀 날짜 하나로 확정되던 것 → 앞 숫자도 후보에 넣어 날짜 2개(확인형).
    //   기간 표현(「3,4일 정도」)은 reDay 와 같은 조건으로 제외. 전화번호·주소 숫자 뒤(「…5678, 14일」)는 앞 글자가 숫자라 걸리지 않는다.
    const reList = /(?<![\d~\-–.\/])(\d{1,2})\s*,\s*\d{1,2}\s*일(?![\d간째분시치씩]|\s*(?:후|뒤|이내|안에|정도|만에|간|째|이상))/g;
    while ((m = reList.exec(raw))) {
        const dd = Number(m[1]); if (dd < 1 || dd > 31) continue;
        const mm = raw.slice(0, m.index).match(/(\d{1,2})\s*월\s*$/); const mo = mm && Number(mm[1]) >= 1 && Number(mm[1]) <= 12 ? Number(mm[1]) : null;
        if (!found.some(f => f.idx === m.index)) found.push({ mo, dd, idx: m.index, len: m[1].length, listHead: true });
    }
    const reDow = /(다음\s*주|담주|이번\s*주)?\s*([월화수목금토일])(?:요일|욜)/g;
    while ((m = reDow.exec(raw))) found.push({ dow: '일월화수목금토'.indexOf(m[2]), next: /다음|담주/.test(m[1] || ''), idx: m.index, len: m[0].length });
    const weekendNeg = negative && /(주말|토요일|토욜|일요일)/.test(raw);
    if (!found.length) return weekendNeg ? ack('주말 제외') : null;
    // 요청일 결정(KST 달력일) — 후보마다 계산
    const resolve = (f) => {
        if (f.dow != null) {
            const kstHour = new Date(ms + KST_MS).getUTCHours();
            const todayDow = orderDay.getUTCDay();
            let diff = (f.dow - todayDow + 7) % 7;
            if (diff === 0 && kstHour >= 8) diff = 7;
            if (f.next) {   // 다음 주 = 다음 월요일부터 시작하는 주
                const toNextMon = ((1 - todayDow + 7) % 7) || 7;
                diff = toNextMon + ((f.dow - 1 + 7) % 7);
            }
            return addDays(orderDay, diff);
        }
        const y = orderDay.getUTCFullYear(), curMo = orderDay.getUTCMonth() + 1;
        const mo = f.mo != null ? f.mo : curMo;
        let cand = new Date(Date.UTC(y, mo - 1, f.dd));
        if (cand.getUTCDate() !== f.dd) return null;   // 존재하지 않는 날짜(9/31 등)
        // #452-d(대표 9/18 실사고 예방): 「16일 발송」을 18일에 보면 종전엔 10/16로 굴려 확정 문구가 나갔다 → 15일 이내 과거는 「지난 날짜」로 두어 확인형으로.
        //   월말에 쓴 「1일」(다음 달 1일)처럼 15일 넘게 거슬러 올라가야 할 때만 다음 달로 본다. 월이 명시된 과거는 60일 이내면 지난 날짜, 그 이상이면 내년.
        const daysBack = Math.round((orderDay - cand) / 86400000);
        if (f.mo == null && daysBack > 15) cand = new Date(Date.UTC(y, mo, f.dd));
        if (f.mo != null && daysBack > 60) cand = new Date(Date.UTC(y + 1, mo - 1, f.dd));
        return cand;
    };
    // #452-b: 「21일 월요일 발송」처럼 숫자 날짜와 요일이 같은 날을 가리키면 하나로 본다(종전엔 후보 2개 = 확인형)
    const resolved = found.map(f => ({ f, d: resolve(f) }));
    const uniq = []; for (const r of resolved) { if (!r.d) return ack('일정 지정'); if (!uniq.some(u => u.d.getTime() === r.d.getTime())) uniq.push(r); }
    // #519(대표 10/4 「12~13일 도착은 하루 전인 11일 발송 — 12일에서 13일 도착이 되어야 해」): 날짜 2개가 범위(「12~13일」「12일에서 13일」)이거나
    //   둘 중 하나(「12일 또는 13일」「12,13일」)인 **도착 요청**이면 확인형이 아니라 발송일을 정한다 — 배송이 1~2일 걸리므로 첫 날짜 하루 전에 보내면 그 사이에 닿는다.
    //   그 밖의 날짜 2개(이어 주는 말 없이 나열 · 발송 낱말 · 부정 표현 · 지난 날짜)는 종전대로 확인형(문구도 종전 그대로 「일정 지정」).
    let pair = null;
    if (uniq.length === 2) {
        const [ua, ub] = uniq[0].d < uniq[1].d ? [uniq[0], uniq[1]] : [uniq[1], uniq[0]];
        const g1 = resolved.filter(r => r.d.getTime() === ua.d.getTime()), g2 = resolved.filter(r => r.d.getTime() === ub.d.getTime());
        const g1End = Math.max(...g1.map(r => r.f.idx + r.f.len)), g2Start = Math.min(...g2.map(r => r.f.idx));
        const between = g2Start >= g1End ? raw.slice(g1End, g2Start) : null;
        const isRange = resolved.some(r => r.f.rangeEnd) || (between != null && /^\s*(?:\([월화수목금토일]\)\s*)?(?:[~\-–]|에서|부터)\s*(?:\d{1,2}\s*월\s*)?$/.test(between));
        const isEither = !isRange && (resolved.some(r => r.f.listHead) || (between != null && /^\s*(?:\([월화수목금토일]\)\s*)?(?:,|또는|혹은|이나|아니면)\s*(?:\d{1,2}\s*월\s*)?$/.test(between)));
        if (!isRange && !isEither) return ack('일정 지정');
        if (Math.round((ub.d - ua.d) / 86400000) > 6) return ack('일정 지정');   // 두 날짜가 일주일 넘게 떨어짐(달이 다르게 읽힌 경우 포함) = 범위로 보지 않는다
        pair = { d1: ua.d, d2: ub.d, either: isEither };
    } else if (uniq.length > 1) return ack('일정 지정');
    const f = pair ? null : uniq[0].f; const req = pair ? pair.d1 : uniq[0].d;
    const ackL = (t) => pair ? ack('일정 지정') : ack(t);
    const span = Math.round((req - orderDay) / 86400000);
    const label = md(req) + '(' + DAY_KO[req.getUTCDay()] + ')';
    // #452-d(대표 9/18 "애매한 건 사람이 보게 — 발주는 금액이라 실수 0"): 지난 날짜·45일 넘는 날짜도 조용히 통과시키지 않고 확인형
    if (span < 0) return ackL(label + ' 이미 지난 날짜');
    if (span > 45) return ackL(label + ' 먼 날짜');
    if (negative) return ackL(label + ' 관련');
    // 키워드 판정: 날짜 표현 전체 구간(숫자 날짜+요일이 같이 있으면 둘을 합친 범위) 앞 12자·뒤 10자
    //   — #452-b: 「출고해주세요 9월21일」(앞에 멀리) · 「9월 21일 월요일에 배송 출발」(요일 뒤에 키워드)
    const spanS = Math.min(...resolved.map(r => r.f.idx)), spanE = Math.max(...resolved.map(r => r.f.idx + r.f.len));
    const around = raw.slice(Math.max(0, spanS - 12), spanE + 10);
    // #514(대표 GO 10/4): 「보내는분·보내는 사람·보내는이·보낸이·발신자」는 보내는 사람을 가리키는 말이지 발송 요청이 아니다 → 그 낱말을 가린 글로 발송 키워드를 찾는다.
    //   실사고(9/16): 「○월○일 배송희망 보내는분 ○○ …」의 「보내」 때문에 발송 요청으로 읽혀 하루 늦게 잡혔다. 「보내주세요·보내 달라」 같은 진짜 발송 요청은 그대로.
    //   「보내는 이번 주」처럼 뒤에 글자가 이어지는 「이」는 가리지 않는다. 글자 수를 그대로 두어(같은 길이의 □) 창의 위치는 변하지 않는다.
    const aroundShip = raw.replace(/보내시?는\s*(?:분|사람)|보내시?는\s*이(?![가-힣])|보내시?는\s*이(?=[는가를의도]\s)|보낸\s*(?:분|사람)|보낸\s*이(?![가-힣])|발신(?:자|인)/g, m => '□'.repeat(m.length)).slice(Math.max(0, spanS - 12), spanE + 10);
    let shipKw = /(발송|출고|출발|보내|출하)/.test(aroundShip);
    const arriveKw = /(도착|받|수령|까지|배달)/.test(around);
    // #517(설날 실자료 · 대표 GO 10/4): 「13일에 도착하게끔 출고 부탁」 「11일 도착할 수 있게 발송 부탁」 「14일 받을 수 있게 보내 주세요」 —
    //   날짜 바로 뒤가 「도착·받·수령 … 게/게끔/도록」이고 그 뒤에 발송 낱말이 오면, 발송 낱말은 「그렇게 되도록 보내 달라」는 말이지 발송일 지정이 아니다 → 도착 요청으로 읽는다(도착 낱말 우선).
    //   종전엔 두 낱말이 다 있다고 확인형이 됐다(사람은 이런 메모를 도착일 이틀 전에 보냈다). 날짜가 둘 이상이면 위에서 이미 확인형이라 여기 오지 않는다.
    if (shipKw && arriveKw && /^\s*(?:일|날|에는|에|쯤|경)?\s*(?:\([월화수목금토일]\)|[월화수목금토일]요일)?\s*(?:에는|에|날|쯤|경|까지는|까지)?\s*(?:꼭\s*)?(?:도착|받|수령)[가-힣\s]{0,9}?(?:게끔|도록|게)\s*(?:꼭\s*)?[가-힣\s]{0,5}?(?:발송|출고|출발|보내|출하|배송)/.test(raw.slice(spanE))
        && !/(발송|출고|출발|보내|출하)/.test(raw.replace(/보내시?는\s*(?:분|사람|이)|보낸\s*(?:분|사람|이)|발신(?:자|인)/g, m => '□'.repeat(m.length)).slice(Math.max(0, spanS - 12), spanS))) shipKw = false;
    const deliverKw = /배송/.test(around);
    if (shipKw && arriveKw) return ackL(label);
    if (pair && !arriveKw) return ackL(label);   // 「21일~22일 발송」처럼 범위에 발송 낱말만 = 어느 날 보낼지 알 수 없음 → 확인형
    if (shipKw) {
        if (!isShipDay(req, shipOffSet)) return ackL(label + ' 발송');           // 토·발송휴무일 요청 = 사람 확인
        if (req < normalShip) return ackL(label + ' 발송');                      // 최단 발송일보다 앞선 요청(오늘 8시 이후 「오늘 발송」 등)
        if (ymd(req) === normal.shipDate) return null;                           // 종전 계산과 같음 = 종전 문구
        const a1 = nextMatching(req, d => isDeliveryDay(d, arriveOff)), a2 = nextMatching(a1, d => isDeliveryDay(d, arriveOff));
        return { kind: 'ship', reqDate: ymd(req), text: '배송메세지에 남겨주신 요청대로 ' + shipPhrase(orderDay, req) + ' 오전 발송, ' + arrivePhrase(req, a1, a2) + '이에요' };
    }
    if (arriveKw) {   // #452-b: 도착 키워드가 있으면 「배송」은 일반어로 무시(「9/21 도착으로 배송해주세요」 = 도착 요청)
        if (pair) {
            // 첫 날짜 하루 전부터 차례로 — 그날 보내서 닿는 이틀(배달 가능일 기준)이 손님이 적은 날짜 안에 들어오는 가장 빠른 발송일.
            //   「둘 중 하나」는 닿는 이틀이 그 두 날과 꼭 같을 때만(첫 날짜 하루 전 한 번만 본다). 못 찾으면 확인형.
            let s = null;
            for (let d = addDays(pair.d1, -1); d < pair.d2; d = addDays(d, 1)) {
                if (d >= normalShip && isShipDay(d, shipOffSet)) {
                    const a1 = nextMatching(d, x => isDeliveryDay(x, arriveOff)), a2 = nextMatching(a1, x => isDeliveryDay(x, arriveOff));
                    const fit = pair.either ? (a1.getTime() === pair.d1.getTime() && a2.getTime() === pair.d2.getTime()) : (a1 >= pair.d1 && a2 <= pair.d2);
                    if (fit) { s = d; break; }
                }
                if (pair.either) break;
            }
            if (!s) return ackL(label);
            const lab2 = label + '~' + md(pair.d2) + '(' + DAY_KO[pair.d2.getUTCDay()] + ')';
            if (ymd(s) === normal.shipDate) return (opts && opts.detail) ? { kind: 'arrive', reqDate: ymd(pair.d1), reqDateTo: ymd(pair.d2), latestShip: ymd(s), ambiguous: false, onTime: true, text: '' } : null;
            return { kind: 'arrive', reqDate: ymd(pair.d1), reqDateTo: ymd(pair.d2), latestShip: ymd(s), ambiguous: false, text: shipPhrase(orderDay, s) + ' 오전 발송 예정이에요 (배송메세지에 남겨주신 ' + lab2 + ' 도착 요청 기준 — 택배 사정으로 하루 정도 차이가 날 수 있어요)' };
        }
        if (req.getUTCDay() === 0 || !isDeliveryDay(req, arriveOff)) return ackL(label + ' 도착');           // 일요일·도착불가일 도착 요청 → 사람 확인(#1514 일요일 배달이 생겼어도 읍·면은 일요일 배달이 없는 곳이 있어 「일요일 도착」 요청은 종전대로 사람이 봄)
        // #515(대표 정답 10/4): 배송이 1~2일 걸리므로 **도착 희망일 이틀 전에 발송**한다. 이틀 전이 발송 없는 날(토요일·발송휴무일)이거나 이미 지났으면(주문이 늦음) 하루 전.
        //   월요일 도착 = 이틀 전 토요일은 발송이 없으니 일요일 발송 · 화요일 도착 = 일요일 발송 · 수 = 월 · 목 = 화 · 금 = 수 · 토 = 목.
        //   둘 다 안 되면(둘 다 발송 없는 날 · 둘 다 가장 빠른 발송일보다 앞) 확인형. 종전(#450·#452-x)은 「가장 늦은 출고일(하루 전)」 + 「기준일에 보내도 닿으면 애매」였다.
        let s = null;
        for (const back of [2, 1]) { const d = addDays(req, -back); if (d >= normalShip && isShipDay(d, shipOffSet)) { s = d; break; } }
        if (!s) return ackL(label + ' 도착');
        // 고른 발송일 = 평소 발송일이면 종전 문구 그대로(null — #450 원칙). opts.detail(송장변환·최종발주의 메모 판정용)일 때만 「그날 발송이 요청대로」임을 알려 준다(text 없음 = 알림톡 문구에는 쓰이지 않는다)
        if (ymd(s) === normal.shipDate) return (opts && opts.detail) ? { kind: 'arrive', reqDate: ymd(req), latestShip: ymd(s), ambiguous: false, onTime: true, text: '' } : null;
        return { kind: 'arrive', reqDate: ymd(req), latestShip: ymd(s), ambiguous: false, text: shipPhrase(orderDay, s) + ' 오전 발송 예정이에요 (배송메세지에 남겨주신 ' + label + ' 도착 요청 기준 — 택배 사정으로 하루 정도 차이가 날 수 있어요)' };
    }
    return ackL(label + (deliverKw ? ' 배송' : ''));
}

// #1517(대표 12/22 「하루 여유 두는 쪽」): 「도착 예정일이 지났다」 판정에만 쓰는 여유일 = 마지막 도착 예정일 다음 배달 가능일(도착불가일은 건너뜀)
//   #1514 로 금요일 발송분 도착 창이 토~월 → 토~일로 줄어, 월요일에 받는 곳(일요일 배달이 없는 읍·면)의 손님이 월요일에 물으면 「지남」으로 가던 것. 손님에게 나가는 도착 예정 글(토~일)은 그대로.
function arriveGraceDay(arriveEndYmd, arriveOff) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(arriveEndYmd || '')); if (!m) return null;
    return ymd(nextMatching(new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])), d => isDeliveryDay(d, arriveOff)));
}

module.exports = { computeShipping, computeArrival, renderGuidePlaceholders, isShipDay, isDeliveryDay, HOLIDAYS, memoShipLine, arriveGraceDay };
