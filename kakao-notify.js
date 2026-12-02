// kakao-notify.js — 카카오 알림톡 발송 모듈 뼈대 (지시 #68 C4, 신규 독립 모듈)
// 🔴 실발송 이중 차단: ① env KAKAO_NOTIFY=on 이 아니면 무조건 dry-run ② 알리고 키(ALIGO_*) 미설정 시 차단.
//    현재 발신프로필 미등록 상태 — 어떤 경우에도 실발송 금지(지시 #68 철칙 2). OFF 상태에선 "발송했을 문면"만 이력 기록.
// API 스펙 근거: 지시 #67 조사1 (알리고 공식 문서 alimapi.html + 공식 Node.js 예제 — 토큰 필수·failover 규칙)
// 🛰️ 경로(지시 #95 — 2026-07-29 실측 정정): 알리고는 등록된 발송 서버 IP에서만 호출 허용(#91 실측: -99/-101 IP 오류).
//    Render 유동 IP 불가 → NCP 릴레이(101.79.16.213, 알리고에 등록) 경유. 릴레이 미설정(로컬 등) 시에만 직접 호출 폴백.
const https = require('https');
const querystring = require('querystring');
const path = require('path');
const relay = require('./naver-relay.js');

const ALIGO_HOST = 'kakaoapi.aligo.in';        // 알림톡 API
const ALIGO_SMS_HOST = 'apis.aligo.in';        // 문자(SMS/LMS) API — 공식 스펙 확정(지시 #76 재검증: smartsms.aligo.in/admin/api/spec.html)
                                               //   토큰 불필요(key+user_id만), msg 1~2000byte, title 1~44byte(LMS만), result_code 양수=성공

// 문안 단일 소스 (등록 스크립트와 동일 JSON — 발송 문면·버튼을 승인 템플릿과 일치시키기 위한 공유 소스)
let TEMPLATES_JSON = null;
try { TEMPLATES_JSON = require(path.join(__dirname, 'scripts', 'alimtalk-templates.json')); } catch (_) { /* 없으면 뼈대 폴백 */ }
function templateByKey(key) {
    if (!TEMPLATES_JSON) return null;
    const pools = [].concat(Array.isArray(TEMPLATES_JSON.templates) ? TEMPLATES_JSON.templates : [],
                            Array.isArray(TEMPLATES_JSON.templates_md) ? TEMPLATES_JSON.templates_md : [],
                            Array.isArray(TEMPLATES_JSON.templates_welcome2) ? TEMPLATES_JSON.templates_welcome2 : [],
                            Array.isArray(TEMPLATES_JSON.templates_roulette) ? TEMPLATES_JSON.templates_roulette : [],
                            Array.isArray(TEMPLATES_JSON.templates_guide4) ? TEMPLATES_JSON.templates_guide4 : []);   /* #414 MD판 · #417 가입환영2 · #467 룰렛 쿠폰 2장 · #587 발송안내4(발송일 변수)도 조회 대상 */
    return pools.find(t => t.key === key) || null;
}

// 지시 #137: 승인 확정 템플릿 코드 (2026-07-31 알리고 실물 검수 — 대표 확인). env가 있으면 env 우선(운영 교체 대비).
//   이미지형(UJ_9135~9138)은 반려 확정 — 어떤 경로에도 투입 금지.
// 지시 #414(대표 GO 8/26): MD([문의하기]) 버튼판 3장 검수 승인(UK_5754·5755·5756 — 8/26 selftest 실측 APR) → 기본 투입.
//   손님이 [문의하기]를 누르면 알림톡 원문이 채널 상담 채팅에 첨부 = 카카오 문의 고객 즉시 특정(#398).
//   롤백 = env(또는 이 표)를 구코드(order UJ_9084 · order_reserve UJ_9085 · guide UJ_9087)로 — 아래 MD_TPL_KEY 자동 일치로 버튼까지 함께 복귀.
// #417(대표 GO 8/28): 가입환영2(UK_5877 — 혜택 3종 문구+[문의하기]) 검수 승인 실측 → 기본 투입. 롤백 = welcome을 UJ_9086으로.
// #679(10/12): 발송안내4(UM_2824 — 「#{발송일} 출발했습니다!」 · #587 등록 10/8 · 검수 APR) 기본 투입. 발송일 변수는 서버가 늘 채운다(server.js kstMdDow · 빠지면 그 줄이 지워져 카카오가 거절 → 대체 문자).
//   롤백 = Render env ALIGO_TPL_CODE_GUIDE=UK_5756(배포 없이 · MD_TPL_KEY 자동 일치로 문안·버튼 함께 복귀) 또는 이 표의 guide 를 UK_5756 으로.
const APPROVED_TPL = { order: 'UK_5754', order_reserve: 'UK_5755', welcome: 'UK_5877', guide: 'UM_2824',
    coupon_issue: 'UL_7570', coupon_expire: 'UL_7571' };   /* #467: 룰렛 쿠폰 안내 — 발급 안내 UL_7570 승인(9/27 투입) · 만료 안내 UL_7571 = 9/23 반려(사용 독려 문구) → 9/27 문안 수정 재검수 → 승인(APR · 문안·버튼 JSON과 바이트 동일 실측) → 대표 GO 투입 */
// #467: 룰렛 쿠폰 안내 — 코드↔문안·버튼 세트(빈 코드 = 미승인 → 호출 측이 dry 처리)
function couponTplCode(kind) { return kind === 'expire' ? (process.env.ALIGO_TPL_CODE_COUPON_EXPIRE || APPROVED_TPL.coupon_expire || '') : (process.env.ALIGO_TPL_CODE_COUPON_ISSUE || APPROVED_TPL.coupon_issue || ''); }
function couponTemplate(kind) { return templateByKey(kind === 'expire' ? 'coupon_expire' : 'coupon_issue'); }
// #414 🔴 문면·버튼·코드는 세트(불일치 = 알리고 발송 거부): 최종 결정된 tpl_code가 MD판이면 문안·버튼도 templates_md에서 취한다.
//   env가 구코드(UJ)를 가리키면 자동으로 구버튼 세트 사용 — 어떤 env 상태에서도 코드↔버튼 불일치가 생기지 않는다.
const MD_TPL_KEY = { 'UK_5754': 'order_normal_md', 'UK_5755': 'order_reserve_md', 'UK_5756': 'ship_guide_md', 'UM_2824': 'ship_guide4', 'UK_5877': 'welcome2', 'UL_7570': 'coupon_issue', 'UL_7571': 'coupon_expire' };   /* #417 · #467 룰렛 쿠폰(테스트 발송 sendTestOne도 이 표로 문안·버튼 일치) */
// #417: 가입 환영 — 코드↔문안·버튼 자동 일치 (welcome-signup·테스트 발송 공용)
function welcomeTplCode() { return process.env.ALIGO_TPL_CODE_WELCOME || APPROVED_TPL.welcome; }
function welcomeTemplate() { const code = welcomeTplCode(); return templateByKey(MD_TPL_KEY[code] || 'welcome'); }
// 주문 안내 템플릿 선택 (지시 #137 — 예약 상품이면 B(order_reserve), 아니면 A(order_normal)) — 문면·버튼·코드가 세트로 일치해야 함
// 지시 #182(🚨 발사 게이트): 예약 판정 보강 — 기존엔 상품명·옵션의 '예약' 문자열만 봤다.
//   같은 청귤이라도 네이버 옵션 표기에 '예약'이 빠진 주문은 일반으로 새어나가, 실제 8/10 발송인데
//   "오늘/내일 오전 발송"으로 오안내됐다(dry-run 이력 13건 실측). → 품목에 등록된 예약 발송 시작일(reserve_ship_start)이
//   아직 오지 않았으면 예약 건으로 판정한다. 시작일이 지난 뒤에는 실제 순차 발송이 시작되므로 일반 계산으로 돌아간다.
function ymdOf(d) {
    const t = new Date(d);
    if (isNaN(t)) return null;
    return new Date(t.getTime() - t.getTimezoneOffset() * 60000).toISOString().slice(0, 10);   // DATE 컬럼(로컬 자정) → YYYY-MM-DD
}
function isReserveOrder(optText, matched, nowMs) {
    if (/예약/.test(String(optText || ''))) return true;
    const rs = matched && matched.reserve_ship_start;
    if (!rs) return false;
    const rsYmd = ymdOf(rs);
    const todayKst = new Date((nowMs || Date.now()) + 9 * 3600 * 1000).toISOString().slice(0, 10);
    return !!rsYmd && rsYmd >= todayKst;
}
function orderTemplate(isReserve) {
    const code = orderTplCode(isReserve);   /* #414: 최종 코드 기준으로 문안·버튼 세트 자동 일치 */
    return templateByKey(MD_TPL_KEY[code] || (isReserve ? 'order_reserve' : 'order_normal'));
}
function orderTplCode(isReserve) {
    return isReserve ? (process.env.ALIGO_TPL_CODE_RESERVE || APPROVED_TPL.order_reserve)
                     : (process.env.ALIGO_TPL_CODE || APPROVED_TPL.order);
}

// 지시 #146(A안): 알림톡 상품명 정제 — 네이버 옵션 원문의 시스템 문구 제거. 하드코딩 문자열 아닌 구조 규칙:
//   ① '…선택:' 접두부(콜론 앞 30자 내 '선택') ② ' / ' 세그먼트별 번호('1. ')·짧은 라벨('상품 및 과수:') 제거 후 재조합.
//   폴백: 결과가 비거나 과잘림(2자 미만)·비정상(100자 초과)이면 원문 유지 (잘못 자르느니 원문 — dry-run 21종 전수 시뮬 부작용 0 확인).
function cleanProductName(s) {
    const raw = String(s || '').trim();
    let t = raw.replace(/^[^:/]{0,30}선택\s*:\s*/, '');
    const segs = t.split(/\s*\/\s*/).map(g => g.replace(/^\d+\.\s*/, '').replace(/^[^:()]{1,20}:\s*/, '').trim()).filter(Boolean);
    const out = segs.join(' ').replace(/\s{2,}/g, ' ').trim();
    return (out.length >= 2 && out.length <= 100) ? out : raw;
}

function switchOn() { return String(process.env.KAKAO_NOTIFY || 'off').toLowerCase() === 'on'; }
function configured() {
    return Boolean(process.env.ALIGO_API_KEY && process.env.ALIGO_USER_ID && process.env.ALIGO_SENDER_KEY && process.env.ALIGO_SENDER);
}

// 수신번호 마스킹 (이력 저장용 — 원문은 DB에 저장하지 않음, 발송은 수집 시점 메모리 값으로만)
function maskPhone(tel) {
    const t = String(tel || '').replace(/[^0-9]/g, '');
    if (t.length < 7) return t ? '***' : '';
    return t.slice(0, 3) + '****' + t.slice(-4);
}

// 공통 템플릿 (카카오 승인 전 뼈대 — 실제 발송 전 승인 템플릿과 100% 일치시켜야 함. 변수는 #{} 표기)
const DEFAULT_TEMPLATE = [
    '안녕하세요 #{고객명}님, 제주아꼼이네입니다 🍊',
    '주문하신 #{상품명} 잘 접수되었습니다.',
    '#{발송안내}',
    '#{품목안내}',
    '맛있게 준비해서 보내드리겠습니다. 감사합니다!',
].join('\n');

// 변수 치환 — 값 없는 변수 줄은 통째로 제거(품목안내가 없을 때 빈 줄 방지)
function buildMessage(vars, template) {
    const tpl = template || DEFAULT_TEMPLATE;
    return tpl.split('\n')
        .map(line => line.replace(/#\{(.+?)\}/g, (m, k) => (vars[k] != null && String(vars[k]).trim() ? String(vars[k]).trim() : m)))
        .filter(line => !/#\{.+?\}/.test(line))   // 미치환 변수가 남은 줄은 제거
        .join('\n');
}

// 품목 판별: 옵션 문자열에 이름이 포함되는 판매현황 품목 중 가장 긴 이름 채택 (부분 문자열 오탐 최소화)
// #482(대표 9/30 — 하우스감귤 발송안내 「안내문 미등록」 230건/3일): 네이버 옵션이 「상품 및 과수: 하우스감귤 가정용 - 2.5kg(로얄과)」·
//   「(특가)하우스감귤 …」처럼 품목명을 한 번 더 붙이면서 판매현황 이름(「… / 상품 및 과수: 가정용 - 2.5kg(로얄과)」)이 통째 포함되지 않아
//   9/10 이후 하우스감귤 전 옵션이 미매칭(버튼 = 빈 안내 페이지). → 1차 = 종전 통째 포함(그대로) · 2차 = 품목명 토큰 전부 포함(#401 자사몰·쿠팡과 같은 규칙).
//   통째 포함으로 이미 잡히던 것은 결과가 절대 바뀌지 않는다(2차는 1차가 못 잡을 때만).
function matchNotifyProductExact(optionText, botProducts) {
    const opt = String(optionText || '');
    let best = null;
    for (const p of botProducts || []) {
        const nm = String(p.name || '').trim();
        if (nm && opt.includes(nm) && (!best || nm.length > best.name.length)) best = p;
    }
    return best;   // { name, notify_message } | null
}
function matchNotifyProduct(optionText, botProducts) {
    return matchNotifyProductExact(optionText, botProducts) || matchNotifyProductTokens(optionText, botProducts, true);
}

// #401: 새 채널(자사몰·쿠팡)용 보조 매칭 — 옵션 문자열 형식이 네이버와 달라(구분자 「·」 vs 「/ 상품 및 과수:」)
//   exact includes가 미매칭이던 것. 1차 = 종전 exact → 2차 = 품목명 토큰(2자+·조사어 제외)이 **전부** 포함될 때만 채택
//   (오매칭>미매칭 원칙 #350 — 일부 일치로 단정 금지). 후보 여러 개면 이름이 긴(구체적인) 쪽.
//   🔴 네이버 경로는 종전 matchNotifyProduct 그대로 사용 — 이 함수는 새 채널 전용(무회귀).
function matchNotifyProductLoose(optionText, botProducts) {
    // #1357(12/2) 쿠팡 옵션 글 = 「<상품 제목(3kg 5kg 10kg …)>, 1박스, <실제 옵션 이름>」 꼴 → 제목의 무게들 때문에 같은 등급 다른 무게 줄이 후보가 돼 긴 이름(10kg)이 이겼음
    //   마지막 쉼표 뒤 칸(실제 옵션 이름)으로 먼저 맞추고, 못 맞추면(쉼표 없음·「1박스」처럼 품목이 아닌 칸) 종전처럼 전체 글로(규칙을 좁히기만)
    const s = String(optionText || ''), i = s.lastIndexOf(',');
    if (i >= 0) { const seg = s.slice(i + 1).trim(); if (seg) { const r = matchNotifyProductExact(seg, botProducts) || matchNotifyProductTokens(seg, botProducts, false); if (r) return r; } }
    return matchNotifyProductExact(optionText, botProducts) || matchNotifyProductTokens(optionText, botProducts, false);   // 자사몰·쿠팡 = 종전(#401) 그대로
}
// #696(대표 10/14): 자사몰·쿠팡 발송안내 연결표 — 위 두 규칙이 못 잡은 옵션만, 설정 notify_opt_alias {map:{"옵션 글": 판매현황 id}} 과
//   글자가 **통째로 같을 때만** 그 행(규칙을 넓히지 않음 · 오매칭 > 미매칭). 비교 = 「옵션명=」·「1. 」 머리와 띄어쓰기를 뗀 글 · 삭제된 행(목록에 없음)이면 미매칭.
function aliasKey(s) { return String(s || '').normalize('NFC').replace(/^[^=]{0,20}=\s*/, '').replace(/^\d+\.\s*/, '').replace(/\s+/g, ''); }
function matchNotifyAlias(optionText, botProducts, aliasCfg) {
    const map = aliasCfg && aliasCfg.map; if (!map || typeof map !== 'object') return null;
    const k = aliasKey(optionText); if (!k) return null;
    let pid = null; for (const [key, id] of Object.entries(map)) if (aliasKey(key) === k) { pid = Number(id); break; }
    return pid ? ((botProducts || []).find(p => Number(p.id) === pid) || null) : null;
}
// strict(네이버 #482) = 괄호째 한 덩어리로 비교 — 「4.5kg(소과)」가 「4.5kg(중소과)」에 걸리지 않게(하우스귤·유라조생 동시 판매 대비 · 대표 9/30)
function matchNotifyProductTokens(optionText, botProducts, strict) {
    const norm = (s) => String(s || '').normalize('NFC').replace(/\s+/g, '');
    const hay = norm(optionText);
    if (!hay) return null;
    let best = null;
    for (const p of botProducts || []) {
        const tokens = String(p.name || '').normalize('NFC').split(strict ? /[\s/·:\-]+/ : /[\s/·:()\-]+/)
            .map(t => t.trim()).filter(t => t.length >= 2 && !/^(상품|및|과수|선택)$/.test(t));
        if (!tokens.length) continue;
        if (strict) {
            // 옵션 칸(「상품 및 과수:」 뒤)의 한글 단어가 판매현황 이름에 없으면 다른 품목이다 — 「유라조생 가정용 - 2.5kg(소과)」가
            //   하우스감귤 품목에 붙지 않게. 「(특가)」 같은 괄호 표식은 떼고 본다(「(특가)하우스감귤」 → 하우스감귤).
            const optPart = String(optionText || '').split('상품 및 과수:').slice(1).join(' ');
            const words = optPart.replace(/\([^)]*\)/g, ' ').split(/[\s/·:\-,]+/).map(w => w.trim()).filter(w => /^[가-힣]{2,}$/.test(w));
            const nameNorm = norm(p.name);
            if (words.some(w => !nameNorm.includes(w))) continue;
        }
        if (tokens.every(t => hay.includes(norm(t)))) {
            if (!best || String(p.name).length > String(best.name).length) best = p;
        }
    }
    return best;
}

// 직접 호출 (릴레이 미설정 시 폴백 전용 — 지시 #95 이후 정식 경로는 릴레이)
function aligoDirectPost(reqPath, form, host) {
    return new Promise((resolve, reject) => {
        const body = querystring.stringify(form);
        const req = https.request({
            host: host || ALIGO_HOST, path: reqPath, method: 'POST', timeout: 20000,
            headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Content-Length': Buffer.byteLength(body) },
        }, (res) => {
            let data = '';
            res.on('data', c => data += c);
            res.on('end', () => { try { resolve(JSON.parse(data)); } catch (_) { resolve({ raw: data }); } });
        });
        req.on('error', reject);
        req.on('timeout', () => { req.destroy(new Error('알리고 응답 시간 초과')); });
        req.end(body);
    });
}
// 알리고 호출 — 릴레이(고정 IP) 경유가 정식 경로 (지시 #95). extra = {imageB64, imageName} (지시 #100 이미지형 등록 — 릴레이 전용).
async function aligoPost(reqPath, form, host, extra) {
    if (relay.configured()) return relay.callAligo({ host: host || ALIGO_HOST, path: reqPath, form, ...(extra || {}) });
    if (extra && extra.imageB64) throw new Error('이미지 업로드는 릴레이 경유에서만 지원');
    return aligoDirectPost(reqPath, form, host);
}

// 실발송 경로 (조사1 스펙: 토큰 발급 → alimtalk/send, failover=Y 시 fsubject/fmessage 필수)
// ⚠️ 호출돼도 switchOn()·configured() 둘 다 통과해야만 실제 API에 닿음.
// #549(대표 실물 10/6 「대체 문자에 물음표가 들어간다」): 문자(LMS)는 이모지를 못 싣는다 → 「?」로 찍힌다.
//   알림톡 본문은 그대로 두고(승인 문안), 문자로 나가는 글(대체 문자 · 쿠팡 등 문자 직행)에서만 이모지를 뺀다. 전화기 그림은 ☎ 로, 문자에 실리는 기호(★ ☆ → ▶ ※ ♥ 등)는 그대로.
const SMS_KEEP = new Set(['☎', '★', '☆', '♥', '♡', '♠', '♣', '♤', '♧', '☜', '☞', '♨', '♪', '♬', '▶', '◀', '※', '↔', '↕', '™', '©', '®']);
function smsSafe(s) {
    return String(s == null ? '' : s)
        .replace(/📞/gu, '☎')
        .replace(/\p{Extended_Pictographic}/gu, m => SMS_KEEP.has(m) ? m : '')
        .replace(/[️‍⃣]/g, '')
        .replace(/[\u{1F3FB}-\u{1F3FF}\u{1F1E6}-\u{1F1FF}]/gu, '')
        .split('\n').map(l => l.replace(/[ \t]{2,}/g, ' ').replace(/^[ \t]+|[ \t]+$/g, '')).join('\n');
}
async function sendAlimtalk({ receiver, subject, message, tplCode, failoverMessage, buttons }) {
    if (!switchOn()) return { mode: 'dry-run', status: 'switch-off', message };
    if (!configured()) return { mode: 'dry-run', status: 'keys-missing', message };
    const auth = { apikey: process.env.ALIGO_API_KEY, userid: process.env.ALIGO_USER_ID };
    const tok = await aligoPost('/akv10/token/create/30/s', auth);
    const token = tok && (tok.token || tok.urlencode || (tok.data && tok.data.token));
    if (!token) return { mode: 'real', status: 'token-failed', error: JSON.stringify(tok).slice(0, 200) };
    const form = {
        ...auth, token,
        senderkey: process.env.ALIGO_SENDER_KEY,
        tpl_code: tplCode || process.env.ALIGO_TPL_CODE || APPROVED_TPL.order,   // #137: 승인 기본값 투입
        sender: process.env.ALIGO_SENDER,
        receiver_1: String(receiver || '').replace(/[^0-9]/g, ''),
        subject_1: subject || '주문 안내',
        message_1: message,
    };
    if (failoverMessage) { form.failover = 'Y'; form.fsubject_1 = subject || '주문 안내'; form.fmessage_1 = smsSafe(failoverMessage); }   // #549
    if (buttons) form.button_1 = JSON.stringify(buttons);                                     // 승인 템플릿과 동일 구성이어야 함 (공식 button_1 JSON)
    if (String(process.env.ALIGO_TEST || '').toUpperCase() === 'Y') form.testMode = 'Y';      // 알림톡 API 공식 testMode — 과금·실발송 없는 연동 테스트
    const r = await aligoPost('/akv10/alimtalk/send/', form);
    const ok = r && Number(r.code) === 0;
    return { mode: 'real', status: ok ? 'sent' : 'failed', error: ok ? null : JSON.stringify(r).slice(0, 300), mid: r && r.info && r.info.mid };
}

// ── 발송 안내 알림톡 E (지시 #93·#94) — "알림톡 우선 → 실패 시 SMS 대체(failover, 문면=기존 LMS 전문)"
//    문면·버튼 = 문안 단일 소스(alimtalk-templates.json 'ship_guide')에서 생성 — 승인 템플릿과 자동 일치.
//    버튼 링크의 #{상품코드}만 발송 시 실값 치환(버튼명은 변수 금지 — 가이드). E 코드 미투입·템플릿 부재 시 SMS(기존 LMS) 직행.
async function sendShippingGuideAlimtalk({ receiver, vars, fallback }) {
    const tplCode = process.env.ALIGO_TPL_CODE_GUIDE || APPROVED_TPL.guide;   // #137 env 우선 → #679 기본 = UM_2824(발송안내4 · 종전 UK_5756 발송안내3)
    const tpl = templateByKey(MD_TPL_KEY[tplCode] || 'ship_guide');           /* #414: 코드↔문안·버튼 자동 일치 */
    const messageText = tpl ? buildMessage(vars || {}, tpl.content) : ((fallback && fallback.message) || '');
    if (!switchOn()) return { mode: 'dry-run', status: 'switch-off', via: 'alimtalk-e', messageText };
    if (!configured()) return { mode: 'dry-run', status: 'keys-missing', via: 'alimtalk-e', messageText };
    if (!tpl || !tplCode) {   // E 미승인 단계 — 기존 LMS 경로로 직행 (안내 공백 방지)
        const r = await sendLms({ receiver, subject: (fallback && fallback.subject) || '제주아꼼이네 배송 안내', message: (fallback && fallback.message) || '' });
        return { ...r, via: 'sms-direct', messageText: (fallback && fallback.message) || '' };
    }
    let buttons = null;
    if (tpl.button) {
        buttons = JSON.parse(JSON.stringify(tpl.button));
        if (Array.isArray(buttons.button)) for (const b of buttons.button) {
            for (const k of ['linkMo', 'linkPc']) if (b[k]) b[k] = String(b[k]).replace(/#\{(.+?)\}/g, (m, key) => (vars && vars[key] != null) ? String(vars[key]) : m);
        }
    }
    const r = await sendAlimtalk({
        receiver, subject: '배송 안내', message: messageText, tplCode,
        failoverMessage: (fallback && fallback.message) || undefined, buttons,
    });
    return { ...r, via: 'alimtalk-e', messageText };
}

// LMS(알리고 문자) 발송 뼈대 (지시 #74) — 품목별 발송 안내문용: 자유 문안·템플릿 심사 불필요.
// 🔴 알림톡과 동일 이중 차단(KAKAO_NOTIFY=on + 키 필요). 문자 API는 senderkey 불필요 — key·user_id·sender만.
// #775: sender(선택) = 알리고에 미리 등록된 다른 발신번호(숫자 9~12자리) — 없거나 꼴이 틀리면 종전 ALIGO_SENDER(기존 호출 무변경)
async function sendLms({ receiver, subject, message, sender }) {
    if (!switchOn()) return { mode: 'dry-run', status: 'switch-off', message };
    if (!process.env.ALIGO_API_KEY || !process.env.ALIGO_USER_ID || !process.env.ALIGO_SENDER) {
        return { mode: 'dry-run', status: 'keys-missing', message };
    }
    const altSender = String(sender || '').replace(/[^0-9]/g, '');
    const form = {
        key: process.env.ALIGO_API_KEY,
        user_id: process.env.ALIGO_USER_ID,     // 공식 표기 user_id (언더스코어 — 알림톡의 userid와 다름)
        sender: /^0\d{8,11}$/.test(altSender) ? altSender : process.env.ALIGO_SENDER,
        receiver: String(receiver || '').replace(/[^0-9]/g, ''),
        msg: smsSafe(message),   // #549
        msg_type: 'LMS',
        title: (subject || '제주아꼼이네 배송 안내').slice(0, 20),   // 제목 1~44byte 제한 — 한글 20자 상한으로 방어
    };
    if (String(process.env.ALIGO_TEST || '').toUpperCase() === 'Y') form.testmode_yn = 'Y';   // 연동 테스트: 과금·실발송 없이 검증
    const r = await aligoPost('/send/', form, ALIGO_SMS_HOST);
    const ok = r && Number(r.result_code) > 0;   // 공식 스펙: result_code 양수(1)=성공, 음수=실패 (문자열로 올 수 있어 Number 판정)
    return { mode: 'real', status: ok ? 'sent' : 'failed', error: ok ? null : JSON.stringify(r).slice(0, 300), mid: r && r.msg_id };
}

// ── 연동 자가진단 (지시 #91) — 무해한 '읽기' 호출만: 토큰 발급(키·ID 인증)·템플릿 목록(발신프로필 검증)·문자 잔여건수(과금 없음).
//    등록(template/add)·검수(template/request)·발송(send) API는 절대 호출하지 않음. 키 값은 마스킹(길이+앞2자)만 기록.
function maskEnv(name) {
    const s = String(process.env[name] || '');
    return s ? { set: true, len: s.length, head2: s.slice(0, 2) } : { set: false };
}
async function selftest(opts) {
    const full = !!(opts && opts.full);   // 지시 #153: full=true 시 템플릿 문안 원문·버튼 구성까지 수집(이모지 저장 상태 판정용 — 읽기 전용)
    const out = { at: new Date().toISOString(), env: {}, checks: {} };
    for (const k of ['ALIGO_API_KEY', 'ALIGO_USER_ID', 'ALIGO_SENDER_KEY', 'ALIGO_SENDER',
        'ALIGO_TPL_CODE', 'ALIGO_TPL_CODE_RESERVE', 'ALIGO_TPL_CODE_GUIDE', 'ALIGO_TPL_CODE_WELCOME']) out.env[k] = maskEnv(k);   /* #414: env가 코드 기본값을 덮는지 판별용(head2로 UJ/UK 식별) */
    const senderDigits = String(process.env.ALIGO_SENDER || '').replace(/[^0-9]/g, '');
    // 발신번호는 검증용 무해 API가 없어 형식 확인만 (실검증은 실발송 리허설 단계에서)
    out.checks.sender_format = { ok: senderDigits.length >= 8 && senderDigits.length <= 11, digits_len: senderDigits.length };
    if (!out.env.ALIGO_API_KEY.set || !out.env.ALIGO_USER_ID.set) {
        out.checks.token = { ok: false, error: 'ALIGO_API_KEY 또는 ALIGO_USER_ID 미설정' };
        return out;
    }
    const auth = { apikey: process.env.ALIGO_API_KEY, userid: process.env.ALIGO_USER_ID };
    try {
        const tok = await aligoPost('/akv10/token/create/30/s', auth);
        const token = tok && (tok.token || tok.urlencode || (tok.data && tok.data.token));
        out.checks.token = token ? { ok: true } : { ok: false, error: JSON.stringify(tok).slice(0, 200) };
        if (token && process.env.ALIGO_SENDER_KEY) {
            const list = await aligoPost('/akv10/template/list/', { ...auth, token, senderkey: process.env.ALIGO_SENDER_KEY });
            const ok = list && Number(list.code) === 0;
            out.checks.senderkey_template_list = ok
                ? { ok: true, template_count: Array.isArray(list.list) ? list.list.length : null,
                    // 지시 #98: 심사 상태 추적 — 템플릿별 상태(응답 필드명 방어적 수집, 문안 원문은 미수집)
                    templates: (Array.isArray(list.list) ? list.list : []).slice(0, 40).map(x => ({   // #801 템플릿 13개 넘어 UM_6988 이 잘리던 것(읽기 전용 진단)
                        code: x.templtCode || x.tpl_code || null, name: x.templtName || x.tpl_name || null,
                        status: x.status != null ? x.status : null, inspStatus: x.inspStatus != null ? x.inspStatus : null,
                        ...(full ? { content: x.templtContent || x.tpl_content || null,
                            buttons: x.buttons || x.templtButton || x.button || null } : {}) })) }
                : { ok: false, error: JSON.stringify(list).slice(0, 200) };
        }
    } catch (e) { out.checks.token = { ok: false, error: String(e.message || e).slice(0, 200) }; }
    try {
        const remain = await aligoPost('/remain/', { key: process.env.ALIGO_API_KEY, user_id: process.env.ALIGO_USER_ID }, ALIGO_SMS_HOST);
        const ok = remain && Number(remain.result_code) > 0;
        out.checks.sms_remain = ok
            ? { ok: true, SMS_CNT: remain.SMS_CNT, LMS_CNT: remain.LMS_CNT, MMS_CNT: remain.MMS_CNT }
            : { ok: false, error: JSON.stringify(remain).slice(0, 200) };
    } catch (e) { out.checks.sms_remain = { ok: false, error: String(e.message || e).slice(0, 200) }; }
    return out;
}

// ── 지시 #153-4: 단건 테스트 실발송 — 이모지 실물 확정용. 🔴 대표 GO 후 플래그(aligo_test_send_request)로만 발동.
//    KAKAO_NOTIFY 스위치와 무관하게 지정 번호 1건만 발송(스위치 전체 ON 없이 검증). 수신번호는 화이트리스트(대표 번호)로 하드 제한.
// #829 대표 개인 번호는 공개 리포에서 뺌 → ① Render env ALIGO_TEST_SEND_ALLOW(쉼표로 여러 개) ② 없으면 실DB 설정 agent_office_config 'aligo_test_send_allow'
//   ({"numbers":["010…"]} · ["010…"] · 쉼표 글자 · 60초 기억 · 서버가 setCfgReader(naverCfgGet) 로 붙여야 읽음) · 회사 번호는 그대로 · 이 목록 밖은 하드 차단
const TEST_SEND_COMPANY = '01066874031';
let testAllowWarned = false, cfgRead = null, allowCache = null;
function setCfgReader(fn) { cfgRead = typeof fn === 'function' ? fn : null; allowCache = null; }
const allowNums = (v) => (Array.isArray(v) ? v : (v && Array.isArray(v.numbers)) ? v.numbers : typeof v === 'string' ? v.split(',') : [])
    .map(x => String(x).replace(/[^0-9]/g, '')).filter(x => /^01\d{8,9}$/.test(x));
async function testSendAllow(now = Date.now()) {
    let extra = allowNums(String(process.env.ALIGO_TEST_SEND_ALLOW || ''));
    if (!extra.length && cfgRead) {
        if (!allowCache || now - allowCache.at > 60000) {
            try { allowCache = { at: now, nums: allowNums(await cfgRead('aligo_test_send_allow')) }; }
            catch (e) { console.error('[알림톡 시험] 설정 aligo_test_send_allow 읽기 실패:', String(e && e.message || e).slice(0, 120)); }   // 실패는 기억하지 않음(다음에 다시)
        }
        extra = (allowCache && allowCache.nums) || [];
    }
    if (!extra.length && !testAllowWarned) { testAllowWarned = true; console.log('[알림톡 시험] env ALIGO_TEST_SEND_ALLOW·설정 aligo_test_send_allow 없음 — 시험 발송은 회사 번호만'); }
    return [TEST_SEND_COMPANY, ...extra];
}
function kstMdDowNow() { const d = new Date(Date.now() + 9 * 3600 * 1000); return (d.getUTCMonth() + 1) + '/' + d.getUTCDate() + '(' + '일월화수목금토'[d.getUTCDay()] + ')'; }   // #679 시험 발송 기본값만(실발송 값은 server.js kstMdDow 가 채운다)
async function sendTestOne({ to, key, vars: extVars }) {
    const receiver = String(to || '').replace(/[^0-9]/g, '');
    if (!(await testSendAllow()).includes(receiver)) return { status: 'blocked', error: '허용 수신번호(대표) 아님' };
    if (!configured()) return { status: 'keys-missing' };
    const KEYMAP = { order: 'order_normal', order_reserve: 'order_reserve', welcome: 'welcome', guide: 'ship_guide' };   // APPROVED_TPL 별칭 → 문안 JSON key
    const testTplCode = (key === 'guide' && process.env.ALIGO_TPL_CODE_GUIDE) || APPROVED_TPL[key || 'welcome'] || APPROVED_TPL.welcome;   // #679: 발송안내 시험은 실발송과 같은 코드로(env 롤백 중이면 그 코드)
    const tpl = templateByKey(MD_TPL_KEY[testTplCode] || KEYMAP[key || 'welcome'] || key);   /* #414: 테스트도 코드↔버튼 자동 일치 */
    if (!tpl) return { status: 'no-template', key };
    const vars = Object.assign({ '고객명': '전승범', '상품명': '미니밤호박 특품최상급 특품 5kg(10~20개)', '발송안내': '내일 오전 발송 예정입니다.', '도착안내': '내일 (토) 도착 예정', '발송일': kstMdDowNow(), '송장번호': '123456789012', '상품코드': '216' }, extVars || {});   // #161: 플래그의 실감 변수로 오버라이드
    const message = buildMessage(vars, tpl.content);
    let buttons = null;
    if (tpl.button) {
        buttons = JSON.parse(JSON.stringify(tpl.button));
        if (Array.isArray(buttons.button)) for (const b of buttons.button) {
            for (const k of ['linkMo', 'linkPc']) if (b[k]) b[k] = String(b[k]).replace(/#\{(.+?)\}/g, (m, kk) => vars[kk] != null ? String(vars[kk]) : m);
        }
    }
    const auth = { apikey: process.env.ALIGO_API_KEY, userid: process.env.ALIGO_USER_ID };
    const tok = await aligoPost('/akv10/token/create/30/s', auth);
    const token = tok && (tok.token || tok.urlencode || (tok.data && tok.data.token));
    if (!token) return { status: 'token-failed', error: JSON.stringify(tok).slice(0, 200) };
    const form = {
        ...auth, token, senderkey: process.env.ALIGO_SENDER_KEY,
        tpl_code: testTplCode,
        sender: process.env.ALIGO_SENDER, receiver_1: receiver,
        subject_1: '테스트', message_1: message,
    };
    if (buttons) form.button_1 = JSON.stringify(buttons);
    const r = await aligoPost('/akv10/alimtalk/send/', form);
    const ok = r && Number(r.code) === 0;
    return { status: ok ? 'sent' : 'failed', error: ok ? null : JSON.stringify(r).slice(0, 300), message, tpl_code: form.tpl_code };
}
// #1262(대표 11/23): 시험 발송 — 문자(LMS) 한 통. 받는 번호 = sendTestOne 과 같은 허용 목록(회사 번호 + aligo_test_send_allow)만 · 발송은 실발송과 같은 sendLms(smsSafe 포함 · 스위치·키 판정 그대로)
async function sendTestLms({ to, subject, message }) {
    const receiver = String(to || '').replace(/[^0-9]/g, '');
    if (!(await testSendAllow()).includes(receiver)) return { status: 'blocked', error: '허용 수신번호(대표) 아님' };
    if (!message || !String(message).trim()) return { status: 'no-message' };
    const r = await sendLms({ receiver, subject: subject || '제주아꼼이네 배송 안내', message: String(message) });
    return { ...r, message: String(message) };
}

// ── 템플릿 등록·검수 신청 실행기 (지시 #98 — 대표 최종 GO 전용, 서버 측 실행: 알리고 키가 Render env에만 있으므로)
//    발동은 server.js 플래그 폴러(aligo_register_request {go:'yes'})로만. 실발송 아님 — 등록(template/add)·검수 신청(template/request)만.
//    문안·버튼 = alimtalk-templates.json 그대로(임의 수정 금지·status='confirmed' 필수). 텍스트형(tpl_emtype 미지정=NONE) — 이미지형은 별도 트랙.
async function registerTemplates({ audit, set, only } = {}) {
    const out = { at: new Date().toISOString(), audit: audit === true, set: set || 'text', only: Array.isArray(only) ? only : null, results: [] };
    if (!configured()) return { ...out, error: 'keys-missing — 알리고 키 미설정' };
    if (!TEMPLATES_JSON || TEMPLATES_JSON.status !== 'confirmed') return { ...out, error: `templates-not-confirmed (status=${TEMPLATES_JSON && TEMPLATES_JSON.status})` };
    // 지시 #100: set='image' → 이미지형 4장(templates_image — 문의하기 버튼 포함·같은 이미지 파일). 기본 = 텍스트형(templates).
    // 지시 #398: set='md' → MD(메시지전달) 버튼판 3장(templates_md — [문의하기] 탭 시 알림톡 원문이 상담 채팅에 첨부 = 고객 특정).
    // 지시 #401: set='welcome2' → 가입환영 혜택 문구판 1장(templates_welcome2 — 자사몰 가입 환영 가동용).
    const list0 = set === 'image' ? (TEMPLATES_JSON.templates_image || [])
        : set === 'md' ? (TEMPLATES_JSON.templates_md || [])
        : set === 'welcome2' ? (TEMPLATES_JSON.templates_welcome2 || [])
        : set === 'roulette' ? (TEMPLATES_JSON.templates_roulette || [])   /* #467: 룰렛 쿠폰 발급/만료 안내 2장 */
        : set === 'exp2' ? (TEMPLATES_JSON.templates_exp2 || [])   /* #942: 체험 예약확인·방문안내 교환권 문장 바꾼 판 2장(시즌 중 · 10~20시) */
        : set === 'guide4' ? (TEMPLATES_JSON.templates_guide4 || [])   /* #587: 발송안내4 — 「#{발송일} 출발했습니다!」 1장 */
        : TEMPLATES_JSON.templates;
    // #467-e: only=['coupon_expire'] → 세트 안 일부만(반려 1장 재신청 때 승인된 다른 장이 중복 등록되지 않게)
    const list = Array.isArray(only) && only.length ? list0.filter(t => only.includes(t.key)) : list0;
    if (!list.length) return { ...out, error: `템플릿 세트 비어있음 (set=${set || 'text'}${only ? ' only=' + only.join(',') : ''})` };
    const auth = { apikey: process.env.ALIGO_API_KEY, userid: process.env.ALIGO_USER_ID };
    const tok = await aligoPost('/akv10/token/create/5/m', auth);   // 4장 순차 등록 여유분 5분 토큰
    const token = tok && (tok.token || tok.urlencode || (tok.data && tok.data.token));
    if (!token) return { ...out, error: 'token-failed: ' + JSON.stringify(tok).slice(0, 200) };
    const base = { ...auth, token, senderkey: process.env.ALIGO_SENDER_KEY };
    // 🔴 필드명 차이 (2026-07-29 실패 실측·공식 문서 확인): 등록 API 버튼 링크는 linkM/linkP, 발송 API는 linkMo/linkPc.
    //    JSON 단일 소스는 발송용(linkMo/linkPc)으로 유지 — 등록 시에만 여기서 매핑 (버튼 내용 무변경).
    const toRegButton = (btn) => ({
        button: (btn.button || []).map(b => {
            const o = { name: b.name, linkType: b.linkType, linkTypeName: b.linkTypeName };
            if (b.linkMo) o.linkM = b.linkMo;
            if (b.linkPc) o.linkP = b.linkPc;
            return o;
        }),
    });
    for (const t of list) {
        const r = { key: t.key, name: t.name, env_key: t.env_key };
        try {
            // 지시 #100: 이미지형 — 파일 존재·규격(≤500KB) 실측 후 base64 전달 (릴레이가 multipart 재조립)
            let extra = null;
            if (t.tpl_emtype === 'IMAGE') {
                const imgPath = path.join(__dirname, t.image_file || 'assets/alimtalk_image.jpg');
                if (!require('fs').existsSync(imgPath)) { r.error = `이미지 파일 없음: ${t.image_file}`; out.results.push(r); continue; }
                const buf = require('fs').readFileSync(imgPath);
                if (buf.length > 500 * 1024) { r.error = `이미지 500KB 초과 (${Math.round(buf.length / 1024)}KB)`; out.results.push(r); continue; }
                extra = { imageB64: buf.toString('base64'), imageName: path.basename(imgPath) };
                r.image = { file: t.image_file, kb: Math.round(buf.length / 1024) };
            }
            // #467-e: 반려(REJ) 템플릿은 같은 코드로 수정(modify) 후 재검수 — 새로 add 하면 승인본 옆에 중복이 생긴다(#398 사고 계열)
            const isModify = !!t.modify_code;
            if (isModify) r.modify_code = t.modify_code;
            const add = await aligoPost(isModify ? '/akv10/template/modify/' : '/akv10/template/add/', {
                ...base, ...(isModify ? { tpl_code: t.modify_code } : {}), tpl_name: t.name, tpl_content: t.content,
                // 🔴 AC(채널 추가) 버튼은 채널추가형에서만 허용 — tpl_type=AD 미지정이 2026-07-29 510 실패 원인.
                //    tpl_advert = 채널추가 안내 문구(카카오 고정 문구 — AD형 필수 파라미터).
                ...(t.tpl_type ? { tpl_type: t.tpl_type } : {}),
                ...(t.tpl_type === 'AD' ? { tpl_advert: '채널 추가하고 이 채널의 마케팅 메시지 등을 카카오톡으로 받기' } : {}),
                ...(t.tpl_emtype ? { tpl_emtype: t.tpl_emtype } : {}),
                ...(t.button ? { tpl_button: JSON.stringify(toRegButton(t.button)) } : {}),
            }, undefined, extra);
            r.add = { code: add && add.code, message: String((add && add.message) || '').slice(0, 200) };
            const tplCode = (add && ((add.data && add.data.templtCode) || add.templtCode)) || (isModify && add && Number(add.code) === 0 ? t.modify_code : null);
            r.tpl_code = tplCode || null;
            if (tplCode && audit === true) {
                const rq = await aligoPost('/akv10/template/request/', { ...base, tpl_code: tplCode });
                r.audit_request = { code: rq && rq.code, message: String((rq && rq.message) || '').slice(0, 200) };
            }
        } catch (e) { r.error = String(e.message || e).slice(0, 200); }
        await new Promise(res => setTimeout(res, 500));
        out.results.push(r);
    }
    return out;
}

// ── 템플릿 삭제 실행기 (지시 #138 — 대표 확정 정리 전용: 구본 9082 + 반려 이미지형 4종만)
//    🔴 실전 승인 4종(UJ_9084~9087)은 화이트리스트 밖 — 요청에 섞여 와도 하드 차단. 발동은 server.js 플래그 러너로만.
const DELETABLE_TPL = ['UJ_9082', 'UJ_9135', 'UJ_9136', 'UJ_9137', 'UJ_9138',
    'UK_5750', 'UK_5751', 'UK_5752', 'UK_5753'];   /* #1004: 체험 옛 UM_6987·UM_6988 은 알리고에서 삭제 끝 → 목록에서 뺌 */   /* #418(대표 GO 8/28): #398 배포 롤링 사고로 오등록된 중복본 4장 — 심사 종료(8/28 실측) 후 정리. 발송 코드 어디서도 미참조 */
async function deleteTemplates(codes) {
    const out = { at: new Date().toISOString(), results: [] };
    if (!configured()) return { ...out, error: 'keys-missing — 알리고 키 미설정' };
    const targets = (Array.isArray(codes) ? codes : []).map(String);
    const blocked = targets.filter(c => !DELETABLE_TPL.includes(c));
    if (blocked.length) return { ...out, error: `화이트리스트 밖 코드 차단: ${blocked.join(',')} (허용: ${DELETABLE_TPL.join(',')})` };
    if (!targets.length) return { ...out, error: 'codes 비어있음' };
    const auth = { apikey: process.env.ALIGO_API_KEY, userid: process.env.ALIGO_USER_ID };
    const tok = await aligoPost('/akv10/token/create/5/m', auth);
    const token = tok && (tok.token || tok.urlencode || (tok.data && tok.data.token));
    if (!token) return { ...out, error: 'token-failed: ' + JSON.stringify(tok).slice(0, 200) };
    for (const code of targets) {
        const r = { tpl_code: code };
        try {
            const del = await aligoPost('/akv10/template/del/', { ...auth, token, senderkey: process.env.ALIGO_SENDER_KEY, tpl_code: code });
            r.code = del && del.code; r.message = String((del && del.message) || '').slice(0, 200);
            r.ok = del && Number(del.code) === 0;
        } catch (e) { r.error = String(e.message || e).slice(0, 200); }
        await new Promise(res => setTimeout(res, 400));
        out.results.push(r);
    }
    return out;
}

module.exports = { smsSafe, switchOn, configured, maskPhone, buildMessage, cleanProductName, matchNotifyProduct, matchNotifyProductLoose, matchNotifyAlias, templateByKey, sendAlimtalk, sendShippingGuideAlimtalk, sendLms, selftest, registerTemplates, deleteTemplates, sendTestOne, sendTestLms, setCfgReader, testSendAllow, DEFAULT_TEMPLATE, APPROVED_TPL, orderTemplate, orderTplCode, isReserveOrder, welcomeTplCode, welcomeTemplate, couponTplCode, couponTemplate };   /* #417 · #467 */
