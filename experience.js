// #775 감귤체험 예약 관리 — 서버(표 experience_bookings · 수집 틱 2 · 손님 안내 문자 틱 · 화면 API · 메일 확인 러너)
//   재료 ① 스토어 = 네이버 주문 API 의 체험 상품(설정 experience_products · #775-A 판정 그대로) — 입력형 옵션 글자(00월/00일/00시 00분)에서 방문 일시를 읽는다
//        ② 플레이스 = 네이버 예약 알림 메일(bumiletter@naver.com · IMAP 읽기 전용 · EXAMINE + BODY.PEEK = 읽음 표시 안 바뀜 · 보낸 사람 낱말에 걸린 메일만 연다)
//   🔴 발주확인은 사람이 누른다(자동 0) · 손님 문자는 설정 experience_notify.enabled 가 true 일 때만(기본 꺼짐) · 메일 비밀값(NAVER_MAIL_USER/APP_PW)은 로그·응답에 내지 않는다
//   타이머 키(server.js naverAutoCollectTick 이 부름 · 시드는 꺼짐) = experience_store(스토어 수집) · experience_place(메일 수집) · experience_sms(손님 문자)
//   계약(화면 · 전부 로그인 · 문구·켜기 설정만 관리자):
//     GET   /api/agent-office/experience?from=YYYY-MM-DD&to=YYYY-MM-DD   { items, summary:{today,tomorrow,need_check,teams,…}, settings_view }
//     PATCH /api/agent-office/experience/:id     { visit_date?, visit_time?, exp_count?, entry_count?, infant_count?, memo?, status? }  (직원이 날짜를 고치면 date_fixed · 수집이 다시 덮지 않음)
//     POST  /api/agent-office/experience/:id/visit  { on }  방문 체크
//     GET   /api/agent-office/experience/export.xlsx?from&to   엑셀(#822 시트 ① 체험 예약 디자인 · 시트 ② 현장 판매(귤))
//     PUT   /api/agent-office/experience/notes/:day {note}   #940 날마다 특이사항 메모(알바 휴무 등 · 세무사 X · 2,000자 · 빈 글 = 지움) · 목록 GET 응답의 notes:[{day,note,updated_by,updated_at}]
//     PUT   /api/agent-office/experience/sales/:day {amount, memo}   #822 현장 판매(귤) 적기(전 직원 · 0·빈 메모 = 줄 지움) · 목록 GET 응답의 sales:[{day,amount,memo,updated_by,updated_at}]
//     GET   /api/agent-office/experience/:id/sms-preview      접수·전날 문자 미리보기(보내지 않음)
//     GET/PUT /api/agent-office/experience/settings            문구·켜기·하루 상한(PUT = 관리자)
//   요청 줄(창구·총괄용 · 토큰 없이): agent_office_config 'experience_mail_probe_request' → 'experience_mail_probe_result'(메일 수·낱말별 건수·최근 1통의 보낸 주소와 제목 꼴만 · 본문·손님 정보 0)
'use strict';

const KEY_NOTIFY = 'experience_notify', KEY_MAIL = 'experience_mail';
const DEFAULT_TPL_RECV = '[제주아꼼이네 감귤체험장] {이름}님, 예약이 확정되었습니다.\n방문: {월}월 {일}일 {시간} / {인원}\n주소: 제주시 연삼로 1066-31 제주아꼼이네 (카카오내비 "제주아꼼이네")\n큰길에서 골목길로 들어오시면 길이 좁으니 천천히 오세요. 주황색 컨테이너 옆 주차장에 후진주차 부탁드려요. 주차장이 좁아 자리가 없으면 직원이 안내해 드려요.\n도착하시면 아꼼이 벽화가 있는 창고 건물에서 예약 확인 후 입장해 주세요. (주황 컨테이너는 안내·소품 공간이에요)\n[이벤트] 귤따기 체험 손님께는 체험장에서 차로 약 5분 거리, 바다가 한눈에 보이는 제주아꼼이네 오션라운지에서 쓰실 수 있는 아메리카노 또는 하겐다즈 아이스크림 교환권을 드려요! (체험 시즌 중 언제든 사용 · 제주시 서흘길 9, 3층 · 10~20시)\n비가 많이 오면 운영이 바뀔 수 있어 당일 직접 연락드려요.\n방문 전날까지 취소하시면 전액 환불됩니다. 날짜 변경·취소는 체험장 010-6259-8420 으로 연락 주세요.\n예약일이 멀어 네이버에서 자동 구매확정이 되어도 그대로 두시면 됩니다.';
const DEFAULT_TPL_EVE = '[제주아꼼이네 감귤체험장] {이름}님, 내일 {월}월 {일}일 {시간} 감귤체험 방문 예약 안내드려요.\n주소: 제주시 연삼로 1066-31 제주아꼼이네 (카카오내비 "제주아꼼이네")\n주황색 컨테이너 옆 주차장에 후진주차 부탁드려요. 자리가 없으면 직원이 안내해 드려요.\n도착하시면 아꼼이 벽화가 있는 창고 건물에서 예약 확인 후 입장해 주세요. (주황 컨테이너는 안내·소품 공간이에요)\n[이벤트] 귤따기 체험 손님께는 체험장에서 차로 약 5분 거리, 바다가 한눈에 보이는 제주아꼼이네 오션라운지에서 쓰실 수 있는 아메리카노 또는 하겐다즈 아이스크림 교환권을 드려요! (체험 시즌 중 언제든 사용 · 제주시 서흘길 9, 3층 · 10~20시)\n비가 많이 오면 운영이 바뀔 수 있어 당일 직접 연락드려요. 변경·취소는 체험장 010-6259-8420 으로 연락 주세요.\n큰길에서 골목길로 들어오시면 길이 좁으니 조심히 오세요. 내일 뵙겠습니다!';
//   sender = 알리고 발신번호(비우면 ALIGO_SENDER) — 알리고에 미리 등록된 번호만 나감 · 대표 결정(10/24) = 체험 문자도 회사 번호 6687-4031(ALIGO_SENDER) 그대로 · 체험장 번호는 안 씀
const NOTIFY_DEFAULT = { enabled: false, daily_cap: 40, recv_from: '09:00', recv_to: '21:00', eve_from: '10:00', eve_to: '18:00', sender: '', tpl_recv: DEFAULT_TPL_RECV, tpl_eve: DEFAULT_TPL_EVE,
    alimtalk: { enabled: false, confirm_tpl: 'UN_1894', remind_tpl: 'UN_1895' }, auto_confirm: true, auto_dispatch: true };   // #780 auto_confirm = 체험 주문 자동 발주확인
// 알림톡 템플릿 원문(알리고 등록본과 글자 하나까지 같아야 나감 · 변수 #{고객명} #{방문일시} #{인원}) — 🔴 원문이 비어 있으면(null) 알림톡을 시도하지 않고 LMS 만
//   UN_1894 「제주아꼼이네_감귤체험_예약확인2」 · UN_1895 「제주아꼼이네_감귤체험_방문안내2」(#942 재심사 승인 · #1000 · 옛 글과 다른 곳 = 교환권 문장 「체험 시즌 중 언제든 사용 · 10~20시」 하나) — 원문은 알리고 template/list 에서 그대로 옮긴다
//   옛 UM_6987·UM_6988(「체험 당일 사용」) = #1004 에서 상수 지움(알리고에서도 삭제 · 설정은 UN_1894·UN_1895) · 원문 없는 코드가 설정에 오면 LMS 만
//   원문 = 총괄이 알리고 화면에 넣은 글자 그대로(10/20 · 줄바꿈 \n · 빈 줄 \n\n · 「·」「■」「"」 그대로) — 승인 뒤 template/list 로 한 번 더 대조
const EXP_MAP_URL = 'https://map.naver.com/p/entry/place/1911847116', EXP_PRODUCT_URL = 'https://brand.naver.com/jejuakkome/products/7673020911';
const wl = (name, url) => ({ name, linkType: 'WL', linkTypeName: '웹링크', linkMo: url, linkPc: url });
const EXP_ALIMTALK = {
    UN_1894: {
        content: '[제주아꼼이네 감귤체험장] 예약 확정 안내\n\n#{고객명}님, 감귤체험 예약이 확정되었습니다.\n\n■ 방문 일시 : #{방문일시}\n■ 인원 : #{인원}\n\n■ 오시는 길\n제주시 연삼로 1066-31 제주아꼼이네\n(카카오내비 "제주아꼼이네" 검색)\n큰길에서 골목길로 들어오시면 길이 좁으니 천천히 오세요.\n주황색 컨테이너 옆 주차장에 후진주차 부탁드립니다. 자리가 없으면 직원이 안내해 드립니다.\n도착하시면 아꼼이 벽화가 있는 창고 건물에서 예약 확인 후 입장해 주세요. (주황 컨테이너는 안내·소품 공간입니다)\n\n■ 체험 안내\n- [이벤트] 귤따기 체험 손님께는 체험장에서 차로 약 5분 거리, 바다가 한눈에 보이는 제주아꼼이네 오션라운지에서 쓰실 수 있는 아메리카노 또는 하겐다즈 아이스크림 교환권을 드립니다. (체험 시즌 중 언제든 사용 · 제주시 서흘길 9, 3층 · 10~20시)\n- 비가 많이 오면 운영이 바뀔 수 있어 당일 직접 연락드립니다.\n\n■ 취소·변경\n- 방문 전날까지 취소 시 전액 환불됩니다.\n- 날짜 변경·취소 문의 : 체험장 010-6259-8420\n- 예약일이 멀어 네이버에서 자동 구매확정이 되어도 그대로 두시면 됩니다.',
        button: { button: [wl('길찾기', EXP_MAP_URL), wl('체험 안내 보기', EXP_PRODUCT_URL)] },
    },
    UN_1895: {
        content: '[제주아꼼이네 감귤체험장] 방문 전날 안내\n\n#{고객명}님, 내일 감귤체험 방문 예약을 안내드립니다.\n\n■ 방문 일시 : #{방문일시}\n■ 주소 : 제주시 연삼로 1066-31 제주아꼼이네\n(카카오내비 "제주아꼼이네" 검색)\n\n■ 오시는 길\n주황색 컨테이너 옆 주차장에 후진주차 부탁드립니다. 자리가 없으면 직원이 안내해 드립니다.\n도착하시면 아꼼이 벽화가 있는 창고 건물에서 예약 확인 후 입장해 주세요. (주황 컨테이너는 안내·소품 공간입니다)\n\n■ 체험 안내\n- [이벤트] 귤따기 체험 손님께는 체험장에서 차로 약 5분 거리, 바다가 한눈에 보이는 제주아꼼이네 오션라운지에서 쓰실 수 있는 아메리카노 또는 하겐다즈 아이스크림 교환권을 드립니다. (체험 시즌 중 언제든 사용 · 제주시 서흘길 9, 3층 · 10~20시)\n- 비가 많이 오면 운영이 바뀔 수 있어 당일 직접 연락드립니다.\n- 변경·취소 문의 : 체험장 010-6259-8420\n\n큰길에서 골목길로 들어오시면 길이 좁으니 조심히 오세요. 내일 뵙겠습니다!',
        button: { button: [wl('길찾기', EXP_MAP_URL)] },
    },
};
//   보낸 사람 낱말(IMAP FROM 부분 일치) — 첫 실메일(확인 러너)로 정한 뒤 설정에서 고친다 · 기본은 예약 계열 낱말만(일반 네이버 메일은 안 열게)
const MAIL_DEFAULT = { from_terms: ['booking'], days: 3, max_per_tick: 20 };
const MAIL_PROBE_TERMS = ['booking', 'reservation', 'reserve', 'smartplace', 'place', 'naver'];

// ── 날짜·시각 도우미(KST) ───────────────────────────────────────────────
const kstNow = () => new Date(Date.now() + 9 * 3600 * 1000);
const kstDay = (ms) => new Date((ms == null ? Date.now() : ms) + 9 * 3600 * 1000).toISOString().slice(0, 10);
const addDays = (ymd, n) => new Date(Date.parse(ymd + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const pad2 = n => String(n).padStart(2, '0');
const validYmd = (y, m, d) => { const t = new Date(Date.UTC(y, m - 1, d)); return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d; };
const DOW = '일월화수목금토';
const dowOf = ymd => DOW[new Date(ymd + 'T00:00:00Z').getUTCDay()];
// #1231(대표 「알림 머리말도 헷갈리니까 고쳐줘」 11/22) /auto/0/miss 텔레그램 글 — VM 센터 로그인 유지 갈래(예약 id 없음)만 머리말을 「VM 스마트스토어센터」로 · 그 밖(예약 id 있음·다른 kind)은 종전 글자 그대로
const MISS_CENTER_KINDS = new Set(['center_login', 'center_store', 'center_unknown']);
// #1452 대표 문자 갈래(owner-sms.js) — kind 가 있고 deps.ownerSms 가 있으면 그 길(꺼져 있으면 그 안에서 종전 텔레그램) · 없으면 종전 텔레그램 그대로
const ownerTellWith = deps => (kind, text) => (kind && deps.ownerSms && typeof deps.ownerSms.alert === 'function' ? deps.ownerSms.alert(kind, text) : deps.notifyTelegram(text));
// 예약 id 없는 miss = VM·센터·어사이드 쪽 고장 → 대표 문자 종류 · 예약별 「번호 자동 입력 못 함」(row 있음)은 '' = 종전 텔레그램(직원 몫)
function ownerMissKind(row, kind) {
    if (row) return '';
    if (MISS_CENTER_KINDS.has(kind)) return kind;
    if (kind === 'vm_mem' || kind === 'vm_oom') return kind;
    if (/^vm_/.test(String(kind || ''))) return 'vm_alert';
    return kind === 'privacy' ? 'privacy' : 'aside_stop';
}
function missTgText(row, kind, reason) {
    if (!row && MISS_CENTER_KINDS.has(kind)) return `🖥️ VM 스마트스토어센터 확인 필요 · ${reason}`;
    if (!row && /^vm_/.test(String(kind || ''))) return `🖥️ VM 확인 필요 · ${reason}`;   /* #1242 VM 자체 알림(vm_mem 메모리 여유 · vm_oom Claude 메모리 부족) = 체험 번호 머리말을 쓰지 않음 */
    if (!row && kind === 'privacy') return `🍊 체험 번호 자동 입력 멈춤 · 네이버 인증 필요 · ${reason}`;   /* #1312 네이버 예약 「개인정보 조회」 가림(VM exp-phone-auto kind privacy) = 「어사이드 멈춤」이 아님 */
    const what = row ? `예약 ${row.order_no} · ${row.visit_date ? row.visit_date.slice(5).replace('-', '/') : '?'} ${row.visit_time || ''}` : '어사이드 멈춤';
    return `🍊 체험 번호 자동 입력 못 함 · ${what} · ${reason}${row ? ' — 에이전트 오피스 · 체험 예약 「번호 미입력」에서 직접 넣어 주세요' : ''}`;
}
// #822(대표 10/22 「엑셀 디자인 테두리부터 이쁘게 · 취소·반품 색 · 번호 010-0000-0000」) 엑셀 = 시트 ① 체험 예약(머리 인디고·흰 글 · 전체 테두리 · 틀 고정 · 필터 · 금액 #,##0
//   · 취소·반품 줄 = 연빨강 바탕 + 회색 글 + 이름 취소선 · 방문 = 연초록 · 날짜 확인 필요 칸 = 호박 · 맨 아래 합계(취소·반품 뺀 것) · 접수 안내 = 알림톡/문자) · 시트 ② 현장 판매(귤)(날짜·요일·금액·메모·적은 사람 + 합계)
const XL = { head: 'FF4F46E5', line: 'FFD0D5DD', off: 'FFFEF3F2', offInk: 'FF98A2B3', vis: 'FFECFDF3', warn: 'FFFFFAEB', sum: 'FFF2F4F7', sale: 'FFFFF4E6' };
const fmtTelXl = p => { const s = String(p || ''), d = s.replace(/\D/g, ''); return d.length === 11 ? `${d.slice(0, 3)}-${d.slice(3, 7)}-${d.slice(7)}` : d.length === 10 ? (d.startsWith('02') ? `${d.slice(0, 2)}-${d.slice(2, 6)}-${d.slice(6)}` : `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}`) : s; };   // 10·11자리만 하이픈(02 = 2-4-4) · 그 밖은 원래 값 그대로
function buildXlsx(rows, sales, from, to, notes) {
    const ExcelJS = require('exceljs'); const wb = new ExcelJS.Workbook();
    wb.creator = '제주아꼼이네 회사프로그램';
    const thin = { style: 'thin', color: { argb: XL.line } }, border = { top: thin, left: thin, bottom: thin, right: thin };
    const fill = argb => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });
    const head = (ws, n, lastRow) => { const h = ws.getRow(1); h.height = 24; h.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 }; h.alignment = { vertical: 'middle', horizontal: 'center' }; for (let i = 1; i <= n; i++) { const c = h.getCell(i); c.fill = fill(XL.head); c.border = border; } ws.views = [{ state: 'frozen', ySplit: 1 }]; ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: Math.max(1, lastRow || 1), column: n } }; };   // 필터 범위 = 머리 ~ 마지막 자료 줄(합계 줄은 밖 · 정렬해도 안 섞임)
    const body = (row, n, extra) => { row.height = 20; for (let i = 1; i <= n; i++) { const c = row.getCell(i); c.border = border; c.alignment = Object.assign({ vertical: 'middle' }, c.alignment || {}); if (extra) extra(c, i); } };
    // ① 체험 예약
    const ws = wb.addWorksheet('체험 예약', { properties: { defaultRowHeight: 20 } });
    ws.columns = [{ header: '방문일', key: 'd', width: 12 }, { header: '요일', key: 'w', width: 5 }, { header: '시간', key: 't', width: 7 }, { header: '구분', key: 's', width: 9 }, { header: '이름', key: 'n', width: 11 }, { header: '연락처', key: 'p', width: 15 },
        { header: '체험', key: 'e', width: 6 }, { header: '입장', key: 'en', width: 6 }, { header: '유아', key: 'i', width: 6 }, { header: '금액', key: 'a', width: 11 }, { header: '상태', key: 'st', width: 9 }, { header: '접수 안내', key: 'sm', width: 9 }, { header: '날짜 확인', key: 'dk', width: 14 }, { header: '메모', key: 'm', width: 28 }, { header: '번호', key: 'no', width: 19 }];
    const N = ws.columns.length, ST = { confirmed: '확정', canceled: '취소', returned: '반품', visited: '방문', unknown: '확인 필요', deleted: '우리 취소' };   // #1066 deleted
    const live = { e: 0, en: 0, i: 0, a: 0, n: 0 };
    for (const r of rows) {
        const off = r.status === 'canceled' || r.status === 'returned' || r.status === 'deleted', vis = r.status === 'visited';
        const row = ws.addRow({ d: r.visit_date || '', w: r.visit_date ? dowOf(r.visit_date) : '', t: r.visit_time || (timeTbd(r) ? TIME_TBD : ''), s: r.source === 'store' ? '스토어' : r.source === 'manual' ? '수기' : '플레이스', n: r.name || '', p: fmtTelXl(r.phone),
            e: r.exp_count == null ? null : Number(r.exp_count), en: r.entry_count == null ? null : Number(r.entry_count), i: r.infant_count == null ? null : Number(r.infant_count), a: r.amount == null ? null : Number(r.amount), st: ST[r.status] || r.status, sm: r.sms_recv_at ? (r.sms_recv_via === 'alimtalk' ? '알림톡' : '문자') : '', dk: r.date_ok ? '' : (r.date_why || '확인 필요'), m: r.memo || '', no: r.order_no || '' });
        if (!off) { live.e += Number(r.exp_count) || 0; live.en += Number(r.entry_count) || 0; live.i += Number(r.infant_count) || 0; live.a += Number(r.amount) || 0; live.n++; }
        body(row, N, (c, i) => {
            if ([1, 2, 3, 4, 7, 8, 9, 11, 12].includes(i)) c.alignment = { vertical: 'middle', horizontal: 'center' };
            if (i === 10) { c.numFmt = '#,##0'; c.alignment = { vertical: 'middle', horizontal: 'right' }; }
            if (off) { c.fill = fill(XL.off); c.font = { color: { argb: XL.offInk }, strike: i === 5 }; }
            else if (vis) c.fill = fill(XL.vis);
            if (i === 11) c.font = Object.assign({}, c.font || {}, { bold: true, color: { argb: off ? 'FFB42318' : vis ? 'FF067647' : 'FF101828' } });
            if (i === 13 && !r.date_ok) { c.fill = fill(XL.warn); c.font = { color: { argb: 'FFB54708' }, bold: true }; }
        });
    }
    const lastWs = ws.rowCount;
    const tot = ws.addRow({ d: '합계', w: '', t: '', s: `${live.n}팀`, n: '(취소·반품 제외)', p: '', e: live.e, en: live.en, i: live.i, a: live.a, st: '', sm: '', dk: '', m: '', no: '' });
    body(tot, N, (c, i) => { c.fill = fill(XL.sum); c.font = { bold: true }; c.border = Object.assign({}, border, { top: { style: 'double', color: { argb: XL.line } } }); if ([1, 4, 7, 8, 9].includes(i)) c.alignment = { vertical: 'middle', horizontal: 'center' }; if (i === 10) { c.numFmt = '#,##0'; c.alignment = { vertical: 'middle', horizontal: 'right' }; } });
    // ② 현장 판매(귤)
    const w2 = wb.addWorksheet('현장 판매(귤)', { properties: { defaultRowHeight: 20 } });
    w2.columns = [{ header: '날짜', key: 'd', width: 12 }, { header: '요일', key: 'w', width: 5 }, { header: '현장 판매 금액', key: 'a', width: 15 }, { header: '메모', key: 'm', width: 40 }, { header: '적은 사람', key: 'by', width: 11 }, { header: '적은 때', key: 'at', width: 17 }];
    let sum = 0;
    for (const s of sales || []) { const row = w2.addRow({ d: s.day, w: dowOf(s.day), a: Number(s.amount) || 0, m: s.memo || '', by: s.updated_by || '', at: s.updated_at || '' }); sum += Number(s.amount) || 0; body(row, 6, (c, i) => { if ([1, 2, 5, 6].includes(i)) c.alignment = { vertical: 'middle', horizontal: 'center' }; if (i === 3) { c.numFmt = '#,##0'; c.alignment = { vertical: 'middle', horizontal: 'right' }; c.fill = fill(XL.sale); } }); }
    const lastW2 = w2.rowCount;
    const t2 = w2.addRow({ d: '합계', w: '', a: sum, m: `${(sales || []).length}일 · ${from} ~ ${to}`, by: '', at: '' });
    body(t2, 6, (c, i) => { c.fill = fill(XL.sum); c.font = { bold: true }; c.border = Object.assign({}, border, { top: { style: 'double', color: { argb: XL.line } } }); if (i === 1) c.alignment = { vertical: 'middle', horizontal: 'center' }; if (i === 3) { c.numFmt = '#,##0'; c.alignment = { vertical: 'middle', horizontal: 'right' }; } });
    head(ws, N, lastWs); head(w2, 6, lastW2);
    if (notes && notes.length) {   // #940 ③ 특이사항 메모(#1037 화면 이름 = 공지사항 · 시트·머리글도 · 그 기간에 있을 때만 · 없으면 시트 없음 = 종전 파일 그대로)
        const w3 = wb.addWorksheet('공지사항', { properties: { defaultRowHeight: 20 } });
        w3.columns = [{ header: '날짜', key: 'd', width: 12 }, { header: '요일', key: 'w', width: 5 }, { header: '공지사항', key: 'n', width: 70 }, { header: '적은 사람', key: 'by', width: 11 }, { header: '적은 때', key: 'at', width: 17 }];
        for (const x of notes) { const row = w3.addRow({ d: x.day, w: dowOf(x.day), n: x.note || '', by: x.updated_by || '', at: x.updated_at || '' }); body(row, 5, (c, i) => { c.alignment = i === 3 ? { vertical: 'top', wrapText: true } : { vertical: 'middle', horizontal: 'center' }; }); row.height = Math.min(409, Math.max(20, 16 * String(x.note || '').split('\n').reduce((a, l) => a + Math.max(1, Math.ceil(l.length / 40)), 0) + 4)); }
        head(w3, 5, w3.rowCount);
    }
    return wb;
}
const digits = s => String(s || '').replace(/\D/g, '');
// #1458(대표 12/19 「대만이나 외국 번호도 되도록」) 사람이 넣는 번호 = 국내 휴대폰(01…) 그대로 · 해외 = '+국가번호부터 숫자'(9~15자리)로 저장 · 해외는 안내 문자·알림톡을 안 보냄(sms_skip 'foreign')
//   +82 10… = 국내 번호로 바꿈 · 0 으로 시작하는데 01… 이 아닌 번호와 「10…」(0 빠뜨린 국내 번호 꼴)은 종전대로 막음 · 돌려줌 = { phone, foreign } | null(꼴 아님) · 빈 값 = { phone: '' }
const PHONE_BAD = '번호는 010 으로 시작하는 10~11자리(해외 번호는 국가번호부터 숫자만 9~15자리)';
function normPhone(raw) {
    let d = digits(raw); if (!d) return { phone: '', foreign: false };
    if (/^01\d{8,9}$/.test(d)) return { phone: d, foreign: false };
    if (/^00[1-9]/.test(d)) d = d.slice(2);
    const kr = /^82(1\d{8,9})$/.exec(d); if (kr) return { phone: '0' + kr[1], foreign: false };
    if (/^[1-9]\d{8,14}$/.test(d) && !/^10/.test(d)) return { phone: '+' + d, foreign: true };
    return null;
}

// 시각 글자 → 'HH:MM' (손님이 자유롭게 쓴 값 · 못 읽으면 null)
//   12:30 · 12시30분 · 12시 반 · 오후 1시 · 1시(체험 시간대 9~17시라 1~7시는 오후로 봄) · 1230 · 오전 10시
function parseTime(raw) {
    const s = String(raw || '').replace(/\s+/g, ' ').trim();
    if (!s) return null;
    const pm = /오후|pm|p\.m/i.test(s), am = /오전|am|a\.m/i.test(s);
    let h = null, mi = 0, m;
    if ((m = /(\d{1,2})\s*[:：.]\s*(\d{2})/.exec(s))) { h = +m[1]; mi = +m[2]; }
    else if ((m = /(\d{1,2})\s*시\s*(?:(\d{1,2})\s*분|(반))?/.exec(s))) { h = +m[1]; mi = m[2] ? +m[2] : (m[3] ? 30 : 0); }
    else if ((m = /^(\d{3,4})$/.exec(s.replace(/\s/g, '')))) { const v = m[1].padStart(4, '0'); h = +v.slice(0, 2); mi = +v.slice(2); }
    else if ((m = /^(\d{1,2})$/.exec(s))) { h = +m[1]; }
    if (h == null || mi > 59) return null;
    if (pm && h < 12) h += 12;
    else if (!am && h >= 1 && h <= 7) h += 12;   // 「1시」 = 13시(체험장 운영 시간)
    if (h > 23) return null;
    return pad2(h) + ':' + pad2(mi);
}
const firstInt = (s, lo, hi) => { const m = /(\d{1,2})/.exec(String(s || '')); if (!m) return null; const n = +m[1]; return n >= lo && n <= hi ? n : null; };

// 스토어 옵션 글자 → 방문 일시. 꼴(추정 · 첫 실주문으로 확정): 「제주아꼼이네 귤체험: 내가 직접 딴 … / 00월: 11 / 00일: 30 / 00시 00분 (30분단위): 12:30」
//   묶음 이름이 「…월」「…일」「…시…」 인 칸을 찾는다(이름을 바꿔도 끝 글자로) · 월·일 못 읽으면 ok false(「날짜 확인 필요」)
function parseStoreOption(text, orderMs) {
    const segs = String(text || '').split(/\s*\/\s*/).map(x => x.trim()).filter(Boolean);
    let month = null, day = null, time = null, rawTime = null, kind = '';
    for (const sg of segs) {
        const i = sg.indexOf(':'); if (i < 0) continue;
        const label = sg.slice(0, i).trim(), val = sg.slice(i + 1).trim();
        if (/시/.test(label) && /분|시간/.test(label)) { rawTime = val; time = parseTime(val); }
        else if (/월\s*$/.test(label)) { month = firstInt(val, 1, 12); const d2 = /월\s*(\d{1,2})\s*일/.exec(val); if (d2 && day == null) day = firstInt(d2[1], 1, 31); }
        else if (/일\s*$/.test(label)) day = firstInt(val, 1, 31);
        else if (!kind) kind = val;
    }
    if (!kind && segs.length) kind = segs[0].replace(/^[^:]*:\s*/, '');
    const out = { month, day, time, raw_time: rawTime, option: kind, date: null, ok: false, why: '' };
    if (month == null || day == null) { out.why = month == null && day == null ? '월·일 못 읽음' : month == null ? '월 못 읽음' : '일 못 읽음'; return out; }
    const base = kstNow(); const ref = orderMs ? new Date(orderMs + 9 * 3600 * 1000) : base;
    let y = ref.getUTCFullYear();
    if (month < ref.getUTCMonth() + 1 - 1) y++;   // 주문 달보다 앞 달이면 다음 해(11월 주문의 「1월」)
    if (!validYmd(y, month, day)) { out.why = '없는 날짜'; return out; }
    out.date = `${y}-${pad2(month)}-${pad2(day)}`;
    if (!time) { out.why = rawTime ? '시간 못 읽음' : '시간 없음'; return out; }
    out.ok = true; return out;
}
const optKind = (name) => /입장/.test(String(name || '')) ? 'entry' : 'exp';

// ── 플레이스 메일 판독(꼴은 첫 실메일로 확정 · 그 전엔 최선 · 못 읽으면 「꼴 모름」 = 원문만) ──
// 실메일 꼴(10/20 대표 시험 예약·취소 · naverbooking_noreply@navercorp.com · text 꼴에 HTML 주석이 섞여 옴):
//   제목 「[네이버 예약] 제주아꼼이네 고객님이 예약을 신청/취소하셨습니다.」 · 줄 = 「예약자명 전*범님」「예약신청 일시 2026.10.20. 12:54:01」「예약번호 1384521818」
//   「예약상품 …」「이용일시 2026.11.01.(일) 오전 10:00, 1명」「결제금액 내가 직접 딴 노지귤 2kg(36개월까지무료)(1)18,000원 = 18,000원」 · 연락처 줄 없음(가린 이름만)
function parsePlaceMail(subject, text) {
    const s = String(text || '').replace(/<!--[\s\S]*?-->/g, ' ').replace(/<!\[endif\]-->|<!--\[if[^\]]*\]>/g, ' ').replace(/<[^>\n]{1,200}>/g, ' ').replace(/\r/g, ''), sub = String(subject || '');
    const pick = (re) => { const m = re.exec(s); return m ? m[1].trim() : null; };
    const no = pick(/예약\s*번호\s*[:：]?\s*([0-9A-Za-z\-]{5,30})/);
    const name = (pick(/(?:예약자\s*명|예약자|이용자|성함|이름)\s*[:：]?\s*([^\n|]{1,30})/) || '').replace(/\s*님\s*$/, '').trim() || null;
    const phone = pick(/(?:연락처|전화\s*번호|휴대\s*폰(?:\s*번호)?|핸드폰)\s*[:：]?\s*([0-9*\-\s]{9,20})/);
    // 방문 일시 = 「이용일시」 먼저(예약신청·예약취소 「일시」 는 방문일이 아님) → 방문일시 → 이용일자
    const when = pick(/이용\s*일시\s*[:：]?\s*([^\n]{6,80})/) || pick(/방문\s*일시\s*[:：]?\s*([^\n]{6,80})/) || pick(/이용\s*일자\s*[:：]?\s*([^\n]{6,80})/);
    // 결제금액 줄 「상품명(수량)금액원 + … = 합계원」 → 상품마다 수량(입장 낱말 = 입장 · 그 밖 = 체험) · 합계
    const payLine = pick(/(?:^|\n)[ \t]*결제\s*금액\s*[:：]?\s*([^\n]{3,400})/);   // 줄 맨 앞만(「환불수수료 0원(결제금액의 0%)」 안의 낱말은 아님)
    const items = []; if (payLine) { const re = /([^+=\n]*?)\((\d{1,3})\)\s*([\d,]+)\s*원/g; let m; while ((m = re.exec(payLine))) items.push({ name: m[1].trim(), qty: +m[2], won: +m[3].replace(/,/g, '') }); }
    // 상품 갈래: 유아 = 「36개월 미만 …」으로 시작하거나 0원 항목(「36개월 미만 무료(증빙서류 지참)」) · 입장 = 「입장」 낱말 · 그 밖 = 체험(이름 속 「(36개월까지무료)」는 체험 그대로 · 총괄 10/20)
    const kindOf = (x) => /^36\s*개월\s*미만/.test(x.name) || x.won === 0 ? 'infant' : /입장/.test(x.name) ? 'entry' : 'exp';
    const payTotal = payLine ? (/=\s*([\d,]{3,12})\s*원/.exec(payLine) || /([\d,]{3,12})\s*원\s*$/.exec(payLine.trim()) || [])[1] : null;
    const whenPeople = when ? (/(\d{1,3})\s*명/.exec(when) || [])[1] : null;
    const status = /취소/.test(sub) ? 'canceled' : /변경/.test(sub) ? 'changed' : /(확정|신청|접수|완료|예약)/.test(sub) ? 'confirmed' : null;
    let date = null, time = null;
    if (when) {
        let m = /(20\d{2})\s*[.\-년/]\s*(\d{1,2})\s*[.\-월/]\s*(\d{1,2})\s*일?/.exec(when), end = m ? m.index + m[0].length : 0;
        if (!m) { const m2 = /(\d{1,2})\s*월\s*(\d{1,2})\s*일/.exec(when); if (m2) { m = [null, String(kstNow().getUTCFullYear()), m2[1], m2[2]]; end = m2.index + m2[0].length; } }
        if (m && validYmd(+m[1], +m[2], +m[3])) date = `${m[1]}-${pad2(+m[2])}-${pad2(+m[3])}`;
        const rest = (m ? when.slice(end) : when).replace(/,.*$/, '');   // 날짜 뒤 · 「, 1명」 앞 글자에서만 시각을 찾는다(「2026」·인원 숫자를 시각으로 읽지 않게)
        time = parseTime(rest.replace(/^[^0-9오]*?(?=(오전|오후|\d))/, '').replace(/\(.\)/, ''));
    }
    const cnt = (re) => { const v = pick(re); return v == null ? null : +v; };
    // 인원: ① 결제금액 줄의 상품별 수량(입장 = 입장 · 그 밖 = 체험) ② 꼴이 다르면 낱말(성인·체험·입장·유아·인원) ③ 이용일시 끝 「, n명」
    let exp = null, entry = null;
    let itemInfant = null;
    if (items.length) { const sumK = k => items.filter(x => kindOf(x) === k).reduce((a, x) => a + x.qty, 0); exp = sumK('exp'); entry = sumK('entry'); itemInfant = sumK('infant'); }
    else { const adult = cnt(/(?:성인|어른|대인|체험)\s*[:：]?\s*(\d{1,3})\s*(?:명|인)/), en = cnt(/입장\s*[:：]?\s*(\d{1,3})\s*(?:명|인)/), total = cnt(/(?:인원|총\s*인원)\s*[:：]?\s*(\d{1,3})\s*(?:명|인)/);
        exp = adult != null ? adult : (total != null ? total : (whenPeople != null ? +whenPeople : null)); entry = en; }
    const infant = itemInfant != null ? itemInfant : cnt(/(?:유아|영유아|아동|소인|어린이)\s*[:：]?\s*(\d{1,3})\s*(?:명|인)/);
    const amount = payTotal ? +String(payTotal).replace(/,/g, '') : (() => { const v = pick(/(?:총\s*금액|결제\s*금액)\s*[:：]?\s*([\d,]{3,12})\s*원/); return v ? +v.replace(/,/g, '') : null; })();
    const known = !!(no && status);
    // 확인 필요: 날짜·시각 못 읽음 / 인원 못 읽음(체험·입장 둘 다 모름 = 0명으로 두지 않음 · 총괄 10/20)
    const peopleOk = exp != null || entry != null;
    const why = !(date && time) ? '메일 날짜 못 읽음' : !peopleOk ? '인원 못 읽음' : null;
    return { known, no, name, phone: phone ? digits(phone) : null, date, time, status, exp, entry, infant, amount, date_ok: !why, why };
}

// ── IMAP 읽기 전용 클라이언트 · MIME = naver-mail.js(#776 메일 찾기와 같이 씀 · 옮기기만 · 동작 그대로)
const { imapOpen, imapDate, imapFromCrit, decodeCharset, decodeWords, splitHead, headers, param, decodeBody, htmlText, mimeText, parseMail, fromAddr } = require('./naver-mail.js');
const maskSubject = (s) => String(s || '').replace(/\d/g, '#').replace(/([가-힣])[가-힣]{1,3}(?=\s*님)/g, '$1**').slice(0, 80);

// ── #930(대표 10/31) 수기 예약 시간 「미정」 = visit_time NULL · source manual · 방문일 있음 → 글에는 「시간 미정」(스토어·플레이스의 빈 시간은 종전 그대로 = 확인 필요)
const TIME_TBD = '미정';
const timeTbd = b => !!(b && b.source === 'manual' && !b.visit_time && b.visit_date);
const timeText = b => b.visit_time || (timeTbd(b) ? '시간 ' + TIME_TBD : '');
// ── 알림톡 변수(꼴 = 총괄 10/20: 방문일시 「11월 30일(일) 12:30」 · 인원 「체험 2명 · 입장 1명」 · 0명 칸은 뺌 · 유아 있으면 뒤에) ──
function alimVars(b) {
    const [, mo, da] = String(b.visit_date || '').split('-');
    const people = [Number(b.exp_count) > 0 ? `체험 ${b.exp_count}명` : '', Number(b.entry_count) > 0 ? `입장 ${b.entry_count}명` : '', Number(b.infant_count) > 0 ? `유아 ${b.infant_count}명` : ''].filter(Boolean).join(' · ');
    return { '고객명': b.name || '', '방문일시': mo && da && timeText(b) ? `${+mo}월 ${+da}일(${dowOf(b.visit_date)}) ${timeText(b)}` : '', '인원': people };   // #930 미정 = 「11월 5일(수) 시간 미정」
}
// 원문의 #{변수} 를 전부 채운 글 — 하나라도 빈 값이면 null(알림톡 대신 LMS · 줄을 빼면 원문과 달라져 거절됨)
function fillAlim(content, vars) {
    let miss = false;
    const out = String(content).replace(/#\{(.+?)\}/g, (m, k) => { const v = vars[k]; if (v == null || !String(v).trim()) { miss = true; return m; } return String(v); });
    return miss ? null : out;
}

// ── 문자 문구 ───────────────────────────────────────────────────────────
// #804 플레이스 예약 = 네이버 「자동 구매확정」이 없는 길 → 그 줄(스토어 전용)을 뺀 문구 · 알림톡 UN_1894/1895 원문엔 그 줄이 없어 무관
const STORE_ONLY_LINE = /자동 구매확정/;
function tplFor(tpl, b) { return b && b.source && b.source !== 'store' ? String(tpl || '').split('\n').filter(l => !STORE_ONLY_LINE.test(l)).join('\n') : tpl; }
function renderTpl(tpl, b) {
    const [, mo, da] = String(b.visit_date || '').split('-');
    const inf = Number(b.infant_count) > 0 ? ` · 유아 ${b.infant_count}명` : '';
    return String(tpl || '').replace(/\{이름\}/g, b.name || '고객').replace(/\{월\}/g, mo ? String(+mo) : '').replace(/\{일\}/g, da ? String(+da) : '')
        .replace(/\{시간\}/g, timeText(b)).replace(/\{체험\}/g, String(b.exp_count || 0)).replace(/\{입장\}/g, String(b.entry_count || 0)).replace(/\{유아\}/g, inf)
        .replace(/\{요일\}/g, b.visit_date ? dowOf(b.visit_date) : '')
        .replace(/\{인원\}/g, alimVars(b)['인원'] || '인원 확인 필요');   // #782(총괄 10/20) 0명 칸 빼고 = 알림톡 #{인원} 과 같은 함수 · {체험}{입장}{유아} 는 옛 문구용으로 남김
}

// ── #1040 플레이스 번호 자동 입력(나스 VM 어사이드 → 서버 API) · 대조 규칙은 이 한 곳(VM 은 읽은 글자만 보냄) ──────────────
const KEY_AUTO = 'experience_auto', KEY_AUTO_MISS = 'experience_auto_miss', AUTO_BY = 'aside-auto';
const AUTO_DEFAULT = { enabled: false, token: '', daily_max: 30, hours: [8, 21], skip: ['09:25', '09:45'] };   // 설정이 없으면 잠김(503) · 값 넣기 = 총괄(배포 뒤 UPDATE + audit)
const AUTO_MISS_MAX = 6, AUTO_MISS_GAP_MS = 30 * 60000, AUTO_TICK_MAX = 20;   // 같은 예약 하루 6번 · 실패 뒤 30분 · 한 틱 20줄
// #1312-2(대표 11/27 「하루 한 통이면 너무 늦게 확인 · 1통 오고 계속 안 될 시 1시간마다」) 네이버 예약 「개인정보 조회」 가림(kind privacy) 알림 주기 — 이 갈래만 · 다른 갈래(login·center·vm·예약별)는 종전 하루 1회
//   첫 가림 = 바로 1통(밤이어도) · 이어지면 마지막 알림 뒤 repeat 분 지난 틱에 1통(번호 빈 예약 1건 이상일 때만 · 밤 quiet 시간엔 안 보내고 그 뒤 첫 틱에) · 번호 저장 성공(인증 살아남) 또는 12시간 넘게 가림 보고가 없으면 처음부터
//   설정 = experience_auto.privacy_repeat_min(기본 60) · privacy_quiet [시작시, 끝시](기본 [22, 7] · KST) · 상태 = 설정 줄 experience_auto_privacy(날이 바뀌어도 이어짐)
const KEY_AUTO_PRIVACY = 'experience_auto_privacy', PRIVACY_STALE_MS = 12 * 3600e3;
function privacyQuiet(q, nowMs) {
    const h = new Date(nowMs + 9 * 3600e3).getUTCHours(), s = Number(q[0]), e = Number(q[1]);
    return s > e ? (h >= s || h < e) : (h >= s && h < e);
}
function privacyTellStep(st, nowMs, pending, cfg) {
    const repeatMs = Math.max(10, Number(cfg && cfg.privacy_repeat_min) || 60) * 60000;
    const q = Array.isArray(cfg && cfg.privacy_quiet) && cfg.privacy_quiet.length === 2 ? cfg.privacy_quiet : [22, 7];
    const nowIso = new Date(nowMs).toISOString();
    let s = st && typeof st === 'object' && st.first_at ? { ...st } : null;
    if (s && (!s.seen_at || nowMs - Date.parse(s.seen_at) > PRIVACY_STALE_MS)) s = null;   // 오래 끊겼으면 새 가림으로 봄
    if (!(Number(pending) > 0)) return { tell: false, next: s ? { ...s, seen_at: nowIso } : null, why: 'no_pending' };
    if (!s) return { tell: true, nth: 1, hours: 0, next: { first_at: nowIso, last_told_at: nowIso, n: 1, seen_at: nowIso }, why: 'first' };
    s.seen_at = nowIso;
    if (privacyQuiet(q, nowMs)) return { tell: false, next: s, why: 'quiet' };
    if (nowMs - Date.parse(s.last_told_at) < repeatMs) return { tell: false, next: s, why: 'wait' };
    s.n = (Number(s.n) || 1) + 1; s.last_told_at = nowIso;
    return { tell: true, nth: s.n, hours: Math.floor((nowMs - Date.parse(s.first_at)) / 3600e3), next: s, why: 'repeat' };
}
// 🔴 번호 고르기 = 이용고객(방문자) 번호 먼저 · 없거나 꼴이 틀리면 예약자 번호(대표 11/6 「예약자랑 이용고객은 다를 거야 · 이용고객 번호를 적으면 돼」)
const PHONE_PICK_ORDER = ['visitor_phone', 'booker_phone'];
const autoPhoneOk = p => /^01\d{8,9}$/.test(p);
function autoPickPhone(body) {
    for (const k of PHONE_PICK_ORDER) { const p = String((body && body[k]) || '').replace(/\D/g, ''); if (autoPhoneOk(p)) return { phone: p, picked: k }; }
    const p = String((body && body.phone) || '').replace(/\D/g, '');   // 두 칸을 다 못 보낸 옛 꼴 = phone 만
    return autoPhoneOk(p) ? { phone: p, picked: 'phone' } : null;
}
// 메일 이름은 가려 옴(「전*범」) · 화면 이름은 전체 → 글자 수 같고 보이는 글자가 같은 자리에 같아야 · DB 이름에 * 가 없으면 완전 일치
const autoNameNorm = s => String(s || '').replace(/\s+/g, '').replace(/님$/, '');
function autoNameOk(dbName, seen) {
    const a = autoNameNorm(dbName), b = autoNameNorm(seen);
    if (!a || !b || /\*/.test(b) || b.length > 30) return false;
    if (!/\*/.test(a)) return a === b;
    const A = [...a], B = [...b];
    if (A.length !== B.length) return false;
    let shown = 0;
    for (let i = 0; i < A.length; i++) { if (A[i] === '*') continue; shown++; if (A[i] !== B[i]) return false; }
    return shown > 0;   // 전부 가린 이름(「***」)은 대조 근거가 없어 거름
}
const autoHm = s => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(s || '').trim()); return m ? String(+m[1]).padStart(2, '0') + ':' + m[2] : null; };
function autoCheck(row, body) {
    const no = (reason, why) => ({ ok: false, reason, why });
    body = body || {};
    if (!row || row.source !== 'place') return no('source', '플레이스 예약이 아니에요');
    if (row.status !== 'confirmed') return no('status_db', '확정 예약이 아니에요(취소·반품·방문)');
    if (!row.order_no || String(body.order_no_seen || '').trim() !== String(row.order_no)) return no('order_no', '예약번호가 달라요');
    if (String(body.status_seen || '').trim() !== '확정') return no('status_seen', '화면 상태가 「확정」이 아니에요');
    const v = body.visit_seen || {};
    if (!row.visit_date || String(v.date || '') !== row.visit_date) return no('date', '이용 날짜가 달라요');
    if (!row.visit_time || autoHm(v.time) !== autoHm(row.visit_time)) return no('time', '이용 시간이 달라요');
    if (!autoNameOk(row.name, body.name_seen)) return no('name', '이름이 메일 이름과 달라요');
    const p = autoPickPhone(body);
    if (!p) return no('phone', '번호 꼴이 아니에요(010 으로 시작하는 10~11자리)');
    if (body.phone != null && String(body.phone).replace(/\D/g, '') && String(body.phone).replace(/\D/g, '') !== p.phone) return no('phone_pick', '보낸 번호가 고르기 규칙(이용고객 먼저)과 달라요');
    const nm = s => String(s || '').trim().replace(/\s+/g, ' ').replace(/님$/, '');
    const vn = nm(body.visitor_name_seen);   // #1211 대리예약 = 방문자 번호를 고를 때만 방문자 이름으로 저장(* 품거나 30자 넘으면 예약자 이름 · 대조는 계속 name_seen)
    return { ok: true, phone: p.phone, picked: p.picked, name: p.picked === 'visitor_phone' && vn && !/\*/.test(vn) && vn.length <= 30 ? vn : nm(body.name_seen) };   // #1106-b 저장값 = 띄어쓰기 살림(외국 이름) · 대조는 autoNameNorm 그대로
}
// 시간 창 = hours [시작,끝) KST 시 · skip [HH:MM, HH:MM) 은 건너뜀(키워드 순위 09:30 어사이드) · k = kstNow() 꼴(UTC 칸에 KST)
function autoInWindow(c, k) {
    const h = k.getUTCHours(), hm = String(h).padStart(2, '0') + ':' + String(k.getUTCMinutes()).padStart(2, '0');
    const hr = Array.isArray(c.hours) && c.hours.length === 2 ? c.hours : AUTO_DEFAULT.hours;
    if (!(h >= Number(hr[0]) && h < Number(hr[1]))) return false;
    const sk = Array.isArray(c.skip) && c.skip.length === 2 ? c.skip : null;
    if (sk && hm >= String(sk[0]) && hm < String(sk[1])) return false;
    return true;
}

module.exports = function mountExperience(app, deps) {
    const { pool, authMiddleware, adminOnly, writeAudit } = deps;
    const ownerTell = ownerTellWith(deps);   // #1452
    const env = deps.env || process.env;
    const audit = (action, id, changes, actor) => { try { return writeAudit({ action, targetType: 'experience', targetId: id || null, changes, source: 'experience', actor }); } catch (e) { return null; } };
    const cfgGet = async (k) => { const r = await pool.query('SELECT value FROM agent_office_config WHERE key=$1', [k]); return r.rows.length ? r.rows[0].value : null; };
    const cfgSet = async (k, v) => pool.query(`INSERT INTO agent_office_config (key, value) VALUES ($1, $2::jsonb) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`, [k, JSON.stringify(v)]);
    const notifyCfg = async () => {
        const v = (await cfgGet(KEY_NOTIFY)) || {}, va = (v && typeof v.alimtalk === 'object' && v.alimtalk) || {};
        return { ...NOTIFY_DEFAULT, ...(typeof v === 'object' ? v : {}), enabled: v && v.enabled === true, auto_confirm: !(v && v.auto_confirm === false), auto_dispatch: !(v && v.auto_dispatch === false), alimtalk: { ...NOTIFY_DEFAULT.alimtalk, ...va, enabled: va.enabled === true } };
    };
    const mailCfg = async () => { const v = (await cfgGet(KEY_MAIL)) || {}; const terms = Array.isArray(v.from_terms) ? v.from_terms.map(x => String(x).trim()).filter(x => /^[\x21-\x7e]{3,60}$/.test(x)).slice(0, 8) : MAIL_DEFAULT.from_terms; return { ...MAIL_DEFAULT, ...v, from_terms: terms.length ? terms : MAIL_DEFAULT.from_terms }; };

    const ready = (deps.skipInit ? Promise.resolve() : (async () => {
        await pool.query(`CREATE TABLE IF NOT EXISTS experience_bookings (
            id SERIAL PRIMARY KEY,
            source VARCHAR(10) NOT NULL,                 -- store | place
            ext_key VARCHAR(120) NOT NULL UNIQUE,        -- store:<주문번호> | place:<예약번호> | placemail:<Message-ID>(꼴 모름)
            order_no VARCHAR(60),
            name VARCHAR(80), phone VARCHAR(20),
            visit_date DATE, visit_time VARCHAR(5),
            exp_count INTEGER NOT NULL DEFAULT 0, entry_count INTEGER NOT NULL DEFAULT 0, infant_count INTEGER NOT NULL DEFAULT 0,
            amount INTEGER,
            status VARCHAR(12) NOT NULL DEFAULT 'confirmed',   -- confirmed | canceled | returned | visited | unknown(메일 꼴 모름) | deleted(#1066 우리가 플레이스·센터에서 취소 = 메일 안 옴 → 직원이 [삭제])
            date_ok BOOLEAN NOT NULL DEFAULT FALSE, date_why VARCHAR(40), date_fixed BOOLEAN NOT NULL DEFAULT FALSE,
            option_text TEXT, raw TEXT, items JSONB NOT NULL DEFAULT '{}'::jsonb,
            memo TEXT,
            sms_recv_at TIMESTAMPTZ, sms_eve_at TIMESTAMPTZ, sms_error TEXT,
            visited_at TIMESTAMPTZ, visited_by VARCHAR(60),
            ordered_at TIMESTAMPTZ, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )`);
        await pool.query(`CREATE INDEX IF NOT EXISTS experience_bookings_visit ON experience_bookings (visit_date)`);
        // 문자 잡기·시도 횟수(중복 발송 방지 · 3번 실패면 멈춤) · 건너뜀 사유(refused = 문자봇 수신거부 기억 · 하루 상한에 안 셈)
        for (const c of ['sms_recv_try_at TIMESTAMPTZ', 'sms_recv_tries INTEGER NOT NULL DEFAULT 0', 'sms_eve_try_at TIMESTAMPTZ', 'sms_eve_tries INTEGER NOT NULL DEFAULT 0', 'sms_skip VARCHAR(20)', 'confirm_state VARCHAR(12)', 'confirm_tries INTEGER NOT NULL DEFAULT 0', 'confirm_at TIMESTAMPTZ', 'confirm_error TEXT', 'dispatch_tries INTEGER NOT NULL DEFAULT 0', 'dispatch_at TIMESTAMPTZ', 'dispatch_error TEXT', 'contact_at TIMESTAMPTZ', 'contact_by VARCHAR(60)', 'sms_recv_via VARCHAR(10)', 'sms_eve_via VARCHAR(10)'])   // #808 *_via = 실제로 나간 길(alimtalk = 알림톡(실패 땐 알리고가 문자로 대체) | lms = 문자)   // #804 contact_* = 사람이 플레이스 손님 이름·번호를 넣은 때·사람(메일 재수집이 덮지 않음 · 문자 대상)
            await pool.query(`ALTER TABLE experience_bookings ADD COLUMN IF NOT EXISTS ${c}`);
        await pool.query(`CREATE TABLE IF NOT EXISTS experience_mail_seen (message_id VARCHAR(200) PRIMARY KEY, uid BIGINT, booking_id INTEGER, state VARCHAR(16), seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
        await pool.query(`ALTER TABLE experience_mail_seen ADD COLUMN IF NOT EXISTS uidv BIGINT`);   // #1184 B9-b 읽은 때의 메일함 UIDVALIDITY(바뀌면 그 uid 기록은 안 믿음 · 옛 줄 = NULL)
        // #822(대표 10/22) 현장 판매(귤) = 그날 체험장에서 직접 판 귤 매출 — 날짜당 한 줄(합계 + 자유 메모) · 체험 예약 결제(네이버·플레이스)와 섞지 않음 · 이 창과 엑셀 둘째 시트에만 보임(정산·통계 무관)
        await pool.query(`CREATE TABLE IF NOT EXISTS experience_daily_sales (day DATE PRIMARY KEY, amount INTEGER NOT NULL DEFAULT 0, memo VARCHAR(200), updated_by VARCHAR(60), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
        // #940(대표 11/1) 날마다 특이사항 메모(알바 휴무 등) = 날짜당 한 줄 · 손님·알림톡·문자 흐름과 무관
        await pool.query(`CREATE TABLE IF NOT EXISTS experience_daily_notes (day DATE PRIMARY KEY, note TEXT NOT NULL, updated_by VARCHAR(60), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
    })().catch(e => console.error('[#775] 표 준비 실패:', e.message)));

    // ── 스토어 수집 ─────────────────────────────────────────────────────
    //   ① 네이버 변경 목록(체크포인트 · 60분 되감기) 의 결제·클레임 ② #775-A 가 주문안내에서 뺀 체험 줄(kakao_notify_log status experience · 60일) ③ 이미 받은 예약의 상품주문
    //   → 상세조회(100건씩) → 체험 상품만 주문 번호로 묶어 저장 · 직원이 고친 날짜(date_fixed)는 덮지 않음
    async function upsertStore(group) {
        const key = 'store:' + group.orderId;
        const old = (await pool.query('SELECT * FROM experience_bookings WHERE ext_key=$1', [key])).rows[0];
        const items = Object.assign({}, old ? old.items : {}, group.items);
        const live = Object.values(items).filter(x => !x.gone);
        const sum = k => live.filter(x => x.kind === k).reduce((a, x) => a + (Number(x.qty) || 0), 0);
        const amount = live.reduce((a, x) => a + (Number(x.amount) || 0), 0);
        const anyReturn = Object.values(items).some(x => x.gone === 'returned');
        let status = old ? old.status : 'confirmed';
        if (!live.length) status = anyReturn ? 'returned' : 'canceled';
        else if (status === 'canceled' || status === 'returned') status = 'confirmed';
        // 날짜 = 살아 있는 줄들의 판독 · 서로 다르면 확인 필요
        let pd = null, why = '';
        // 날짜 = 살아 있는 줄 · 전부 취소·반품이면 모든 줄에서(방문일을 비우면 「취소 포함」 달력에서 사라짐 · #783 대표 시험 반품 실측)
        const parsed = (live.length ? live : Object.values(items)).map(x => x.parsed).filter(Boolean);
        if (parsed.length) {
            const sig = new Set(parsed.map(p => (p.date || '?') + ' ' + (p.time || '?')));
            pd = parsed.find(p => p.ok) || parsed[0];
            if (sig.size > 1) { why = '옵션마다 날짜 다름'; pd = { ...pd, ok: false }; }
            else why = pd.ok ? '' : pd.why;
        }
        const fixed = old && old.date_fixed;
        const vals = {
            name: group.name || (old && old.name) || null, phone: group.phone || (old && old.phone) || null,
            visit_date: fixed ? old.visit_date : (pd && pd.date) || null, visit_time: fixed ? old.visit_time : (pd && pd.time) || null,
            date_ok: fixed ? true : !!(pd && pd.ok), date_why: fixed ? null : (why || null),
            exp_count: sum('exp'), entry_count: sum('entry'), amount, status,
            option_text: live.map(x => x.option_text).filter(Boolean).join('\n').slice(0, 2000) || (old && old.option_text) || null,
        };
        if (old) {
            await pool.query(`UPDATE experience_bookings SET name=$2, phone=$3, visit_date=$4, visit_time=$5, date_ok=$6, date_why=$7, exp_count=$8, entry_count=$9, amount=$10, status=$11, option_text=$12, items=$13::jsonb, updated_at=NOW() WHERE id=$1`,
                [old.id, vals.name, vals.phone, vals.visit_date, vals.visit_time, vals.date_ok, vals.date_why, vals.exp_count, vals.entry_count, vals.amount, vals.status, vals.option_text, JSON.stringify(items)]);
            return { id: old.id, created: false, status: vals.status, prev: old.status };
        }
        const r = await pool.query(`INSERT INTO experience_bookings (source, ext_key, order_no, name, phone, visit_date, visit_time, date_ok, date_why, exp_count, entry_count, amount, status, option_text, items, ordered_at)
            VALUES ('store',$1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::jsonb,$15) ON CONFLICT (ext_key) DO NOTHING RETURNING id`,
            [key, group.orderId, vals.name, vals.phone, vals.visit_date, vals.visit_time, vals.date_ok, vals.date_why, vals.exp_count, vals.entry_count, vals.amount, vals.status, vals.option_text, JSON.stringify(items), group.orderedAt ? new Date(group.orderedAt) : null]);
        return { id: r.rows[0] && r.rows[0].id, created: true, status: vals.status };
    }
    // #780(대표 10/20 「체험 주문 발주확인도 택배처럼 자동으로」) — 배송 없는 상품이라 발주확인 = 바로 배송완료
    //   대상 = 결제완료(PAYED) · 발주확인 전(placeOrderStatus ≠ OK) · 취소·반품 요청 없음 · 인원 남음(날짜 확인 필요여도 함 — 확인은 명단에서 사람이)
    //   길 = #92 와 같은 naverConfirmOrders(같은 중계 · 30건씩) · 「이미 발주확인」 응답 = 됨 · 예약마다 confirm_state(pending → done | 3번 실패 = failed + 텔레그램 1회)
    //   설정 experience_notify.auto_confirm(기본 true · false 면 안 함) · audit experience_auto_confirm
    async function autoConfirm(pairs) {
        if (typeof deps.naverConfirmOrders !== 'function' || !pairs.length) return '';
        const c = await notifyCfg(); if (c.auto_confirm === false) return '';
        const plan = [];
        for (const [g, r] of pairs) {
            if (!r || !r.id) continue;
            const live = Object.entries(g.items).filter(([, x]) => !x.gone && x.status === 'PAYED' && x.place !== 'OK' && Number(x.qty) > 0);
            const need = live.filter(([, x]) => !x.claim).map(([k]) => k);
            const claimed = live.filter(([, x]) => x.claim).map(([, x]) => x.claim);   // 클레임 이력(거부·철회 등)이 남은 줄 = 자동 안 함(총괄 10/20)
            const row = (await pool.query(`SELECT confirm_state, confirm_tries, (confirm_at IS NULL OR confirm_at < NOW() - interval '30 min') AS due FROM experience_bookings WHERE id=$1`, [r.id])).rows[0] || {};
            if (!need.length) {
                if (claimed.length && row.confirm_state !== 'done' && row.confirm_state !== 'skipped_claim') await pool.query(`UPDATE experience_bookings SET confirm_state='skipped_claim', confirm_error=$2 WHERE id=$1`, [r.id, ('클레임 이력 ' + claimed.join(' / ')).slice(0, 300)]);
                else if (row.confirm_state === 'pending') await pool.query(`UPDATE experience_bookings SET confirm_state='done', confirm_at=COALESCE(confirm_at, NOW()), confirm_error=NULL WHERE id=$1`, [r.id]);
                continue;
            }
            if (row.confirm_state === 'failed' || (Number(row.confirm_tries) || 0) >= 3) continue;
            if (row.confirm_state === 'pending' && row.due === false) continue;   // 실패 뒤 30분 간격(confirm_at = 마지막 시도 · 통째 실패로 몇 분 안에 3번이 다 차지 않게)
            plan.push({ id: r.id, need, tries: Number(row.confirm_tries) || 0 });
        }
        if (!plan.length) return '';
        const all = plan.flatMap(p => p.need);
        let cr; try { cr = await deps.naverConfirmOrders(all); } catch (e) { cr = { success: [], fail: all.map(id => ({ id, code: '', message: String(e.message || e).slice(0, 200) })) }; }
        const isAlready = typeof deps.naverConfirmIsAlready === 'function' ? deps.naverConfirmIsAlready : () => false;
        const already = (cr.fail || []).filter(isAlready).map(f => String(f.id));
        const okSet = new Set([...(cr.success || []).map(String), ...already]);
        const failMap = new Map((cr.fail || []).filter(f => !okSet.has(String(f.id))).map(f => [String(f.id), f]));
        let ok = 0, bad = 0, dead = 0;
        for (const p of plan) {
            const miss = p.need.filter(id => !okSet.has(id));
            if (!miss.length) { await pool.query(`UPDATE experience_bookings SET confirm_state='done', confirm_at=NOW(), confirm_error=NULL WHERE id=$1`, [p.id]); ok++; continue; }
            const tries = p.tries + 1, st = tries >= 3 ? 'failed' : 'pending';
            const err = miss.map(id => { const f = failMap.get(id) || {}; return (String(f.code || '') + ' ' + String(f.message || '응답 없음')).trim(); }).join(' / ').slice(0, 300);
            await pool.query(`UPDATE experience_bookings SET confirm_state=$2, confirm_tries=$3, confirm_error=$4, confirm_at=NOW() WHERE id=$1`, [p.id, st, tries, err]);
            bad++; if (st === 'failed') dead++;
        }
        await audit('experience_auto_confirm', null, { after: { asked: all.length, success: (cr.success || []).length, already: already.length, fail: failMap.size, bookings_done: ok, bookings_failed: bad, gave_up: dead } }, { id: null, name: '체험 예약 수집' });
        if (dead && deps.notifyTelegram) ownerTell('exp_confirm', `🍊 체험 주문 발주확인 ${dead}건이 3번 실패했어요 — 스마트스토어센터에서 직접 발주확인해 주세요(에이전트 오피스 · 체험 예약 「발주확인 실패」)`);
        return ` · 발주확인 ${ok}${bad ? ' · 발주확인 실패 ' + bad : ''}`;
    }
    // #782(대표 10/20 「센터에서도 발주확인 → 발송처리를 해야 배송완료」) — 발주확인이 끝난 체험 주문(우리가 했거나 네이버가 이미 OK)을 「배송 없음」으로 발송처리
    //   네이버 POST /external/v1/pay-order/seller/product-orders/dispatch { dispatchProductOrders:[{ productOrderId, deliveryMethod:'NOTHING', dispatchDate:'…T…+09:00'(밀리초) }] }
    //   (개발자포럼 #2114 정상 호출 꼴 · #2170 NOTHING = 배송없음 상품만 · 중계 = 「NOTHING」 바디만 허용 #782)
    //   상태 = confirm_state 'dispatched'(끝) · 실패 = dispatch_tries +1 · 30분 간격 · 3번 = 'dispatch_failed' + 텔레그램 1회 · 설정 experience_notify.auto_dispatch(기본 true) · audit experience_auto_dispatch
    const kstIsoMs = () => new Date(Date.now() + 9 * 3600 * 1000).toISOString().replace('Z', '+09:00');
    async function autoDispatch(pairs) {
        if (typeof deps.naverCall !== 'function' || !pairs.length) return '';
        const c = await notifyCfg(); if (c.auto_dispatch === false) return '';
        const plan = [];
        for (const [g, r] of pairs) {
            if (!r || !r.id) continue;
            const row = (await pool.query(`SELECT confirm_state, dispatch_tries, (dispatch_at IS NULL OR dispatch_at < NOW() - interval '30 min') AS due FROM experience_bookings WHERE id=$1`, [r.id])).rows[0] || {};
            const st = row.confirm_state || null;
            if (['dispatched', 'dispatch_failed', 'skipped_claim', 'failed', 'pending'].includes(st)) continue;   // 끝났거나 · 발주확인 전·실패 · 클레임
            const items = Object.entries(g.items).filter(([, x]) => !x.gone && Number(x.qty) > 0);
            // 이미 발송·배송 뒤(사람이 센터에서 했거나 네이버가 넘김) = 끝으로 표시만
            if (items.length && items.every(([, x]) => /DELIVER|PURCHASE_DECIDED/.test(String(x.status || '')))) { await pool.query(`UPDATE experience_bookings SET confirm_state='dispatched', dispatch_at=COALESCE(dispatch_at, NOW()), dispatch_error=NULL WHERE id=$1`, [r.id]); continue; }
            const need = items.filter(([, x]) => x.status === 'PAYED' && !x.claim && (x.place === 'OK' || st === 'done')).map(([k]) => k);
            if (!need.length) continue;
            if ((Number(row.dispatch_tries) || 0) >= 3 || row.due === false) continue;
            plan.push({ id: r.id, need, tries: Number(row.dispatch_tries) || 0 });
        }
        if (!plan.length) return '';
        const all = plan.flatMap(p => p.need), okSet = new Set(), failMap = new Map();
        for (let i = 0; i < all.length; i += 30) {
            if (i) await new Promise(rs => setTimeout(rs, 350));
            const chunk = all.slice(i, i + 30), when = kstIsoMs();
            try {
                const r = await deps.naverCall({ method: 'POST', path: '/external/v1/pay-order/seller/product-orders/dispatch', body: { dispatchProductOrders: chunk.map(id => ({ productOrderId: id, deliveryMethod: 'NOTHING', dispatchDate: when })) } });
                const body = (r && r.data) ? r.data : r, d = (body && body.data) ? body.data : (body || {});
                for (const id of (d.successProductOrderIds || [])) okSet.add(String(id));
                for (const f of (d.failProductOrderInfos || [])) failMap.set(String(f.productOrderId || ''), { code: String(f.code || ''), message: String(f.message || '').slice(0, 200) });
                for (const id of chunk) if (!okSet.has(id) && !failMap.has(id)) failMap.set(id, { code: '', message: '응답에 처리 결과 없음' });   // 무언 통과 금지(#83 과 같게)
            } catch (e) { for (const id of chunk) failMap.set(id, { code: '', message: String(e.message || e).slice(0, 200) }); }
        }
        let ok = 0, bad = 0, dead = 0;
        for (const p of plan) {
            const miss = p.need.filter(id => !okSet.has(id));
            if (!miss.length) { await pool.query(`UPDATE experience_bookings SET confirm_state='dispatched', dispatch_at=NOW(), dispatch_error=NULL WHERE id=$1`, [p.id]); ok++; continue; }
            const tries = p.tries + 1, gave = tries >= 3;
            const err = miss.map(id => { const f = failMap.get(id) || {}; return (String(f.code || '') + ' ' + String(f.message || '응답 없음')).trim(); }).join(' / ').slice(0, 300);
            await pool.query(`UPDATE experience_bookings SET confirm_state=$2, dispatch_tries=$3, dispatch_error=$4, dispatch_at=NOW() WHERE id=$1`, [p.id, gave ? 'dispatch_failed' : 'done', tries, err]);
            bad++; if (gave) dead++;
        }
        await audit('experience_auto_dispatch', null, { after: { asked: all.length, success: okSet.size, fail: failMap.size, bookings_done: ok, bookings_failed: bad, gave_up: dead } }, { id: null, name: '체험 예약 수집' });
        if (dead && deps.notifyTelegram) ownerTell('exp_dispatch', `🍊 체험 주문 발송처리(배송 없음) ${dead}건이 3번 실패했어요 — 스마트스토어센터에서 직접 발송처리해 주세요(에이전트 오피스 · 체험 예약 「발송처리 실패」)`);
        return ` · 발송처리 ${ok}${bad ? ' · 발송처리 실패 ' + bad : ''}`;
    }
    async function collectStore() {
        await ready;
        const now = Date.now();
        const cp = await deps.naverCfgGet('experience_store_checkpoint');
        const fromMs = Math.max((cp ? Date.parse(cp) : now - 3600 * 1000) - 60 * 60 * 1000, now - 23.5 * 3600 * 1000);
        const list = await deps.naverFetchChanges(deps.naverKstIso(fromMs), deps.naverKstIso(now));
        await deps.naverCfgSet('experience_store_checkpoint', new Date(now).toISOString());
        const ids = new Set();
        for (const x of list) { const id = String(x.productOrderId || ''); if (!id) continue; if (String(x.lastChangedType || '') === 'PAYED' || /CANCEL|RETURN|EXCHANGE/i.test(String(x.claimType || '') + ' ' + String(x.claimStatus || '') + ' ' + String(x.lastChangedType || ''))) ids.add(id); }
        // 이미 받은 예약의 상품주문 중 이번 변경 목록에 있는 것(구매확정·배송완료 등 상태 바뀜)
        const changed = list.map(x => String(x.productOrderId || '')).filter(Boolean);
        if (changed.length) { const k = await pool.query(`SELECT jsonb_object_keys(items) AS k FROM experience_bookings WHERE source='store' AND items ?| $1::text[]`, [changed]); for (const r of k.rows) if (changed.includes(r.k)) ids.add(r.k); }
        // #775-A 가 주문안내에서 뺀 체험 줄 가운데 아직 예약 표에 없는 것(배포 전·체크포인트 밖 주문 받기)
        const miss = await pool.query(`SELECT k.order_key FROM kakao_notify_log k WHERE k.status='experience' AND k.created_at > NOW() - interval '60 days'
            AND NOT EXISTS (SELECT 1 FROM experience_bookings b WHERE b.source='store' AND b.items ? k.order_key) LIMIT 200`);
        for (const r of miss.rows) ids.add(String(r.order_key));
        // #780 발주확인을 아직 못 한 예약(실패 뒤 다음 틱 · 3회 상한) — 그 상품주문을 다시 읽어 지금 상태로 판단
        const retry = await pool.query(`SELECT jsonb_object_keys(items) AS k FROM experience_bookings WHERE source='store' AND ((confirm_state='pending' AND confirm_tries < 3 AND (confirm_at IS NULL OR confirm_at < NOW() - interval '30 min')) OR (confirm_state='done' AND dispatch_tries < 3 AND (dispatch_at IS NULL OR dispatch_at < NOW() - interval '30 min')) OR (confirm_state IS NULL AND status='confirmed' AND created_at > NOW() - interval '60 days'))`   /* #782 네이버가 이미 발주확인(OK)해 둔 주문 = 우리 표시가 비어 있어도 다시 읽어 발송처리 */);
        for (const r of retry.rows) ids.add(String(r.k));
        if (!ids.size) return '체험 주문 변경 0';
        const expIds = await deps.experienceProductIds();
        const groups = new Map(); let seenExp = 0;
        const arr = [...ids];
        for (let i = 0; i < arr.length; i += 100) {
            if (i) await new Promise(r => setTimeout(r, 350));
            const r = await deps.naverCall({ method: 'POST', path: '/external/v1/pay-order/seller/product-orders/query', body: { productOrderIds: arr.slice(i, i + 100) } });
            const body = (r && r.data) ? r.data : r;
            const items = body?.data || body?.list || (Array.isArray(body) ? body : []) || [];
            for (const it of (Array.isArray(items) ? items : [])) {
                const c = it.content || it, po = c.productOrder || it.productOrder || c, od = c.order || it.order || po.order || {};
                if (!deps.isExperienceOrder(po, expIds)) continue;
                seenExp++;
                const poid = String(po.productOrderId || ''), orderId = String(od.orderId || po.orderId || poid);
                const st = String(po.productOrderStatus || ''), claim = (String(po.claimType || '') + ' ' + String(po.claimStatus || '')).trim();
                const gone = /RETURN/i.test(claim) && /DONE|COMPLETE|REQUEST|COLLECT|APPROV/i.test(claim) || st === 'RETURNED' ? 'returned' : (st === 'CANCELED' || /CANCEL/i.test(claim) && /DONE|REQUEST|APPROV/i.test(claim)) ? 'canceled' : null;
                const remain = Number(po.remainQuantity), qty = Number.isFinite(remain) && remain >= 0 ? remain : (Number(po.quantity) || 1);
                const opt = String(po.productOption || '');
                const parsed = parseStoreOption(opt, Date.parse(od.paymentDate || od.orderDate || '') || null);
                let tel = od.ordererTel || (po.shippingAddress && (po.shippingAddress.tel1 || po.shippingAddress.tel2)) || '';
                if (!digits(tel) && deps.resolveReceiver) { try { tel = await deps.resolveReceiver(tel, poid); } catch (_) { } }
                const g = groups.get(orderId) || { orderId, name: od.ordererName || null, phone: null, orderedAt: od.paymentDate || od.orderDate || null, items: {} };
                const dg = digits(tel); if (dg.length >= 10 && !(deps.isMaskedTel && deps.isMaskedTel(tel))) g.phone = dg;
                g.items[poid] = { kind: optKind(parsed.option || opt), qty: gone || qty === 0 ? 0 : qty, amount: gone ? 0 : (Number(po.totalPaymentAmount) || 0), status: st, place: String(po.placeOrderStatus || ''), claim, gone, option_text: opt.slice(0, 400), parsed };
                groups.set(orderId, g);
            }
        }
        let made = 0, upd = 0, canceled = 0, needCheck = 0; const pairs = [];
        for (const g of groups.values()) {
            const r = await upsertStore(g); pairs.push([g, r]);
            if (r.created) made++; else upd++;
            if ((r.status === 'canceled' || r.status === 'returned') && r.prev !== r.status) canceled++;
            const row = (await pool.query('SELECT date_ok FROM experience_bookings WHERE id=$1', [r.id])).rows[0]; if (row && !row.date_ok) needCheck++;
        }
        if (made || canceled) await audit('experience_store_collect', null, { after: { made, upd, canceled, need_check: needCheck } }, { id: null, name: '체험 예약 수집' });
        const conf = await autoConfirm(pairs);   // #780 명단 저장 뒤 발주확인(문자는 그 뒤 experience_sms 틱)
        const disp = await autoDispatch(pairs);   // #782 발주확인 끝난 주문 = 발송처리(배송 없음)
        return `체험 주문 ${seenExp}줄 · 예약 새로 ${made} · 고침 ${upd} · 취소·반품 ${canceled}${needCheck ? ' · 날짜 확인 필요 ' + needCheck : ''}${conf}${disp}`;
    }

    // ── 플레이스 메일 수집 ───────────────────────────────────────────────
    const mailCreds = () => ({ user: env.NAVER_MAIL_USER || '', pass: env.NAVER_MAIL_APP_PW || '' });
    async function withImap(fn) {
        const { user, pass } = mailCreds();
        if (!user || !pass) { const e = new Error('메일 설정 없음(NAVER_MAIL_USER/NAVER_MAIL_APP_PW)'); e.noCreds = true; throw e; }
        const hide = (e) => new Error(String(e && e.message || e).split(pass).join('(비밀값)').split(user).join('(메일 계정)').slice(0, 200));
        let im;
        try { im = await (deps.imapOpen || imapOpen)({ host: 'imap.naver.com', port: 993, user, pass, timeoutMs: 40000 }); } catch (e) { throw hide(e); }
        try {
            await im.login(); const ex = await im.examine('INBOX');
            const vm = /UIDVALIDITY (\d+)/i.exec((Array.isArray(ex) ? ex : []).map(x => (x && x.text) || '').join(' '));   // #1184 B9-b 메일함 번호 체계(바뀌면 uid 가 다른 메일을 가리킴)
            im.uidv = vm ? Number(vm[1]) : null;
            return await fn(im);
        }
        catch (e) { throw hide(e); }
        finally { await im.close(); }
    }
    async function savePlace(mail, uid) {
        const p = parsePlaceMail(mail.subject, mail.text);
        if (!p.known) {   // 꼴 모름 = 원문만(직원·총괄이 보고 파서를 맞춤)
            const key = 'placemail:' + (mail.messageId || ('uid' + uid));
            const r = await pool.query(`INSERT INTO experience_bookings (source, ext_key, status, date_ok, date_why, raw) VALUES ('place',$1,'unknown',FALSE,'메일 꼴 모름',$2) ON CONFLICT (ext_key) DO NOTHING RETURNING id`,
                [key, ('제목: ' + mail.subject + '\n' + mail.text).slice(0, 20000)]);
            return { state: 'unknown', id: r.rows[0] && r.rows[0].id };
        }
        const key = 'place:' + p.no;
        const old = (await pool.query('SELECT * FROM experience_bookings WHERE ext_key=$1', [key])).rows[0];
        const raw = ('제목: ' + mail.subject + '\n' + mail.text).slice(0, 20000);
        if (old) {
            const fixed = old.date_fixed;
            const status = p.status === 'canceled' ? 'canceled' : old.status === 'deleted' ? 'deleted' : (old.status === 'visited' ? 'visited' : 'confirmed');   // #1066 우리가 지운 예약(deleted)은 뒤 메일(변경 등)이 와도 안 살림 · 손님 취소 메일은 종전대로 canceled
            await pool.query(`UPDATE experience_bookings SET status=$2, name=CASE WHEN contact_at IS NOT NULL THEN name ELSE COALESCE($3,name) END, phone=CASE WHEN contact_at IS NOT NULL THEN phone ELSE COALESCE($4,phone) END, visit_date=$5, visit_time=$6, date_ok=$7, date_why=$8,
                exp_count=COALESCE($9,exp_count), entry_count=COALESCE($10,entry_count), infant_count=COALESCE($11,infant_count), amount=COALESCE($12,amount), raw=$13, sms_eve_at = CASE WHEN visit_date IS DISTINCT FROM $5::date THEN NULL ELSE sms_eve_at END, updated_at=NOW() WHERE id=$1`,   /* #804 메일 「변경」으로 날짜가 바뀌면 새 날짜 전날 문자를 다시(PATCH 길과 같은 꼴 · SET 안의 visit_date = 바꾸기 전 값) */
                [old.id, status, p.name, p.phone, fixed ? old.visit_date : (p.date || old.visit_date), fixed ? old.visit_time : (p.time || old.visit_time), fixed ? true : p.date_ok, fixed ? null : (p.date_ok ? null : (p.why || '메일 날짜 못 읽음')),
                    p.exp, p.entry, p.infant, p.amount, raw]);
            return { state: p.status === 'canceled' ? 'canceled' : 'updated', id: old.id };
        }
        const r = await pool.query(`INSERT INTO experience_bookings (source, ext_key, order_no, name, phone, visit_date, visit_time, date_ok, date_why, exp_count, entry_count, infant_count, amount, status, raw)
            VALUES ('place',$1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) ON CONFLICT (ext_key) DO NOTHING RETURNING id`,
            [key, p.no, p.name, p.phone, p.date, p.time, p.date_ok, p.date_ok ? null : (p.why || '메일 날짜 못 읽음'), p.exp || 0, p.entry || 0, p.infant || 0, p.amount, p.status === 'canceled' ? 'canceled' : 'confirmed', raw]);
        return { state: 'new', id: r.rows[0] && r.rows[0].id };
    }
    async function collectPlace() {
        await ready;
        const c = await mailCfg();
        let res;
        try {
            res = await withImap(async (im) => {
                const uids = await im.search('SINCE ' + imapDate(Date.now() - c.days * 86400000) + ' ' + imapFromCrit(c.from_terms));
                const out = { found: uids.length, done: 0, unknown: 0, canceled: 0, skip: 0 };
                // #1184 B9(점검 #1183): 안 읽은 메일만 오래된 것부터 max_per_tick 통 — 이미 읽은 메일은 몫을 쓰지 않음(종전 = 최근 20통만 봐서 3일 안에 20통 넘게 밀리면 앞 메일이 영영 안 읽힘)
                //   #1184 B9-b(워커3 교차 점검): 읽은 메일은 uid 로 한 번에 먼저 뺀다(DB 한 번 · 머리 받기 0) — 종전 고침은 읽은 메일 머리도 틱마다 받고 그 몫(200)이 차면 201번째부터 영영 안 읽혔음
                //   uid 기록 = 같은 메일함 번호 체계(uidv)일 때만 믿음(옛 줄 uidv NULL = 믿음 · 체계가 바뀌면 다시 머리로 확인) · 안 본 uid 는 머리의 메시지 번호로 한 번 더 확인
                const uidv = im.uidv != null ? im.uidv : null;
                const seenU = new Set(uids.length ? (await pool.query('SELECT uid FROM experience_mail_seen WHERE uid = ANY($1::bigint[]) AND (uidv IS NULL OR $2::bigint IS NULL OR uidv = $2::bigint)', [uids, uidv])).rows.map(x => Number(x.uid)) : []);
                const fresh = uids.filter(u => !seenU.has(Number(u)));
                out.skip = uids.length - fresh.length;
                const HDR_MAX = Math.max(200, c.max_per_tick * 10);   // 안 본 uid 머리 받기 상한(한 틱이 길어지지 않게 · 남은 것은 다음 틱)
                let hdrN = 0;
                for (const uid of fresh) {
                    if (out.done >= c.max_per_tick || hdrN >= HDR_MAX) break;
                    hdrN++;
                    const hdr = await im.fetch(uid, 'BODY.PEEK[HEADER.FIELDS (MESSAGE-ID)]');
                    const mid = (hdr ? hdr.toString('latin1') : '').replace(/^message-id:\s*/i, '').replace(/[<>\s]/g, '').slice(0, 200) || ('uid' + uid);
                    if ((await pool.query('SELECT 1 FROM experience_mail_seen WHERE message_id=$1', [mid])).rows.length) {   // 읽은 메일인데 uid 가 바뀜(메일함 번호 체계 변경 등) = uid 만 고쳐 다음 틱부터 uid 로 빠지게
                        await pool.query('UPDATE experience_mail_seen SET uid = $2, uidv = $3 WHERE message_id = $1', [mid, uid, uidv]); out.skip++; continue;
                    }
                    const raw = await im.fetch(uid, 'BODY.PEEK[]');
                    if (!raw || raw.length > 2 * 1024 * 1024) { await pool.query('INSERT INTO experience_mail_seen (message_id, uid, state, uidv) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING', [mid, uid, 'too-big', uidv]); continue; }
                    const mail = parseMail(raw); if (!mail.messageId) mail.messageId = mid;
                    const s = await savePlace(mail, uid);
                    await pool.query('INSERT INTO experience_mail_seen (message_id, uid, booking_id, state, uidv) VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING', [mid, uid, s.id || null, s.state, uidv]);
                    out.done++; if (s.state === 'unknown') out.unknown++; if (s.state === 'canceled') out.canceled++;
                }
                return out;
            });
        } catch (e) { if (e.noCreds) return '메일 설정 없음 — 건너뜀'; throw e; }
        if (res.unknown && deps.notifyTelegram) deps.notifyTelegram(`🍊 체험 예약 메일 ${res.unknown}통을 읽지 못해 원문만 저장했어요(꼴 모름) — 에이전트 오피스 · 체험 예약에서 확인`);
        return `예약 메일 ${res.found}통 · 새로 읽음 ${res.done}(꼴 모름 ${res.unknown} · 취소 ${res.canceled}) · 이미 읽음 ${res.skip}`;
    }
    // 메일 확인 러너(1회 · 결과에 비밀값·본문·손님 정보 없음)
    async function mailProbe() {
        return withImap(async (im) => {
            const out = { at: new Date().toISOString(), inbox: await im.status('INBOX'), since_days: 30, terms: {}, latest: null };
            const since = 'SINCE ' + imapDate(Date.now() - 30 * 86400000);
            let best = null;
            for (const t of MAIL_PROBE_TERMS) { const u = await im.search(since + ' FROM "' + t + '"'); out.terms[t] = u.length; if (t !== 'naver' && u.length && !best) best = u[u.length - 1]; }
            if (best) {
                const h = await im.fetch(best, 'BODY.PEEK[HEADER.FIELDS (FROM SUBJECT DATE)]');
                const hh = headers(h ? h.toString('latin1') : '');
                out.latest = { from: fromAddr(decodeWords(hh.from)), subject_masked: maskSubject(decodeWords(hh.subject)), date: hh.date || null };
            }
            return out;
        });
    }

    // ── 손님 안내 문자(스토어만 · 꺼짐이 기본) ─────────────────────────────
    async function refused(phone) {
        try { return (await pool.query(`SELECT 1 FROM sms_messages m JOIN sms_threads t ON t.id = m.thread_id WHERE t.phone_digits = $1 AND m.direction = 'in' AND m.bucket = 'refuse' AND m.created_at > now() - interval '180 days' LIMIT 1`, [phone])).rows.length > 0; }
        catch (_) { return false; }
    }
    // 시간 창(KST HH:MM) — 접수 문자 = recv_from~recv_to(기본 09~21 · 창 밖 접수는 다음 창 시작 때) · 전날 문자 = eve_from~eve_to(기본 10~18)
    const inRange = (from, to) => { const k = kstNow(), hm = pad2(k.getUTCHours()) + ':' + pad2(k.getUTCMinutes()); return hm >= from && hm < to; };
    // 보내기 전에 줄을 먼저 잡는다(두 틱·두 서버가 같은 줄을 동시에 보내지 않게) — 30분 안에 잡은 줄·3번 시도한 줄은 안 잡힘 · 잡힌 것만 보냄
    const CLAIM = {
        recv: `UPDATE experience_bookings SET sms_recv_try_at=NOW(), sms_recv_tries=sms_recv_tries+1 WHERE id=$1 AND sms_recv_at IS NULL AND sms_skip IS NULL AND (sms_recv_try_at IS NULL OR sms_recv_try_at < NOW() - interval '30 min') AND sms_recv_tries < 3 RETURNING id`,
        eve: `UPDATE experience_bookings SET sms_eve_try_at=NOW(), sms_eve_tries=sms_eve_tries+1 WHERE id=$1 AND sms_eve_at IS NULL AND sms_skip IS NULL AND (sms_eve_try_at IS NULL OR sms_eve_try_at < NOW() - interval '30 min') AND sms_eve_tries < 3 RETURNING id`,
    };
    async function sendOne(b, kind, c) {
        const msg = renderTpl(tplFor(kind === 'recv' ? c.tpl_recv : c.tpl_eve, b), b);   // #804 플레이스 = 스토어 전용 줄 뺌
        const col = kind === 'recv' ? 'sms_recv_at' : 'sms_eve_at';
        // 수신거부 기억 = 이 예약엔 문자를 더 안 보냄(sms_skip · 하루 상한 셈에 안 들어감 · 화면 「수신거부」)
        if (await refused(b.phone)) { await pool.query(`UPDATE experience_bookings SET sms_skip='refused', sms_error=$2 WHERE id=$1`, [b.id, '수신거부 기억 — 문자 안 보냄']); return 'refused'; }
        if (!(await pool.query(CLAIM[kind], [b.id])).rows.length) return 'skip';   // 다른 틱이 잡았거나 3번 실패
        // 알림톡(설정 alimtalk.enabled · 템플릿 원문 있음 · 변수 다 참) → 실패하면 알리고가 LMS 로 대체(failover = 위 문자 전문) · 그 밖 = LMS 바로
        const at = c.alimtalk || {}, code = kind === 'recv' ? at.confirm_tpl : at.remind_tpl, tpl = (deps.alimTemplates || EXP_ALIMTALK)[code];
        const alimMsg = at.enabled === true && tpl && tpl.content ? fillAlim(tpl.content, alimVars(b)) : null;
        let res;
        try {
            res = alimMsg
                ? await deps.kakaoNotify.sendAlimtalk({ receiver: b.phone, subject: '제주아꼼이네 체험 예약', message: alimMsg, failoverMessage: msg, tplCode: code, buttons: tpl.button || undefined })
                : await deps.kakaoNotify.sendLms({ receiver: b.phone, subject: '제주아꼼이네 체험 예약', message: msg, ...(c.sender ? { sender: c.sender } : {}) });
        } catch (e) { res = { status: 'failed', error: String(e.message || e) }; }
        if (res && res.status === 'sent') { await pool.query(`UPDATE experience_bookings SET ${col}=NOW(), sms_error=NULL, ${kind === 'recv' ? 'sms_recv_via' : 'sms_eve_via'}=$2 WHERE id=$1`, [b.id, alimMsg ? 'alimtalk' : 'lms']); return 'sent'; }   // #808 나간 길
        await pool.query(`UPDATE experience_bookings SET sms_error=$2 WHERE id=$1`, [b.id, (kind + ': ' + (res && (res.status + ' ' + (res.error || ''))) || '실패').slice(0, 200)]);
        return 'failed';
    }
    // #804 플레이스 손님 번호를 넣은 그 자리에서 접수 안내 1통 — 조건이 안 맞으면 'later:사유'(타이머가 나중에) · 보냄 = sendOne 결과(sent|failed|refused|skip)
    async function sendRecvNow(id) {
        await ready;
        const c = await notifyCfg();
        if (!c.enabled) return 'later:손님 문자 꺼짐';
        const b = (await pool.query(`SELECT *, to_char(visit_date,'YYYY-MM-DD') AS visit_date FROM experience_bookings WHERE id=$1`, [id])).rows[0];
        if (!b) return 'later:없는 예약';
        const today = kstDay();
        if (b.status !== 'confirmed') return 'later:확정 예약이 아님';
        if (!b.date_ok || !b.visit_date) return 'later:날짜 확인 필요';
        if (b.visit_date < today) return 'later:지난 날짜';
        if (b.sms_recv_at) return 'skip:이미 보냄';
        if (b.sms_skip) return 'skip:' + b.sms_skip;
        if (!b.phone || String(b.phone).length < 10) return 'later:번호 없음';
        if (!inRange(c.recv_from, c.recv_to)) return 'later:접수 문자 시간 밖';
        const sentToday = Number((await pool.query(`SELECT (COUNT(*) FILTER (WHERE (sms_recv_at + interval '9 hours')::date = $1::date) + COUNT(*) FILTER (WHERE (sms_eve_at + interval '9 hours')::date = $1::date))::int AS n FROM experience_bookings`, [today])).rows[0].n) || 0;
        if (Number(c.daily_cap) - sentToday <= 0) return 'later:하루 상한';
        return sendOne(b, 'recv', c);
    }
    async function collectSms() {
        await ready;
        const c = await notifyCfg();
        if (!c.enabled) return '손님 문자 꺼짐(설정 experience_notify)';
        const today = kstDay(), tomorrow = addDays(today, 1);
        // 하루 상한 = 오늘 실제로 보낸 것만(수신거부 건너뜀·실패는 안 셈)
        const sentToday = Number((await pool.query(`SELECT (COUNT(*) FILTER (WHERE (sms_recv_at + interval '9 hours')::date = $1::date) + COUNT(*) FILTER (WHERE (sms_eve_at + interval '9 hours')::date = $1::date))::int AS n FROM experience_bookings`, [today])).rows[0].n) || 0;
        let room = Math.max(0, Number(c.daily_cap) - sentToday);
        if (!room) return `손님 문자 하루 상한(${c.daily_cap}) 다 씀`;
        const base = `(source='store' OR (source IN ('place','manual') AND contact_at IS NOT NULL)) AND status='confirmed' AND date_ok AND phone IS NOT NULL AND length(phone) >= 10 AND visit_date >= $1::date AND sms_skip IS NULL`;
        const recvOn = inRange(c.recv_from, c.recv_to), eveOn = inRange(c.eve_from, c.eve_to);
        const recv = recvOn ? (await pool.query(`SELECT * FROM experience_bookings WHERE ${base} AND sms_recv_at IS NULL AND sms_recv_tries < 3 AND (sms_recv_try_at IS NULL OR sms_recv_try_at < NOW() - interval '30 min') ORDER BY id LIMIT 20`, [today])).rows : [];
        // 전날 문자는 접수 문자가 끝난 예약만(보냈거나 3번 실패) — 같은 틱에 두 통이 몰리지 않게
        const eve = eveOn ? (await pool.query(`SELECT * FROM experience_bookings WHERE ${base} AND visit_date = $2::date AND sms_eve_at IS NULL AND sms_eve_tries < 3 AND (sms_eve_try_at IS NULL OR sms_eve_try_at < NOW() - interval '30 min') AND (sms_recv_at IS NOT NULL OR sms_recv_tries >= 3) ORDER BY id LIMIT 30`, [today, tomorrow])).rows : [];
        const n = { sent: 0, failed: 0, refused: 0, skip: 0 };
        for (const b of recv) { if (!room) break; const r = await sendOne(b, 'recv', c); n[r]++; if (r === 'sent') room--; }
        for (const b of eve) { if (!room) break; const r = await sendOne(b, 'eve', c); n[r]++; if (r === 'sent') room--; }
        return `손님 문자 보냄 ${n.sent} · 실패 ${n.failed} · 수신거부 건너뜀 ${n.refused}${recvOn ? '' : ' · 접수 문자 시간 밖'}${eveOn ? '' : ' · 전날 문자 시간 밖'}`;
    }

    // ── 화면 API ─────────────────────────────────────────────────────────
    const ROW_COLS = `id, source, order_no, name, phone, to_char(visit_date,'YYYY-MM-DD') AS visit_date, visit_time, exp_count, entry_count, infant_count, amount, status, date_ok, date_why, date_fixed, option_text, memo,
        sms_recv_at, sms_eve_at, sms_error, sms_recv_tries, sms_eve_tries, sms_skip, confirm_state, confirm_error, dispatch_error, visited_at, visited_by, ordered_at, created_at, (raw IS NOT NULL) AS has_raw, contact_at, sms_recv_via, sms_eve_via`;
    async function summary() {
        await ready;
        const today = kstDay(), tomorrow = addDays(today, 1);
        const r = (await pool.query(`SELECT
              COUNT(*) FILTER (WHERE visit_date = $1::date AND status IN ('confirmed','visited'))::int AS today,
              COUNT(*) FILTER (WHERE visit_date = $2::date AND status = 'confirmed')::int AS tomorrow,
              COALESCE(SUM(exp_count + entry_count + infant_count) FILTER (WHERE visit_date = $1::date AND status IN ('confirmed','visited')),0)::int AS today_people,
              COALESCE(SUM(exp_count + entry_count + infant_count) FILTER (WHERE visit_date = $2::date AND status = 'confirmed'),0)::int AS tomorrow_people,
              COUNT(*) FILTER (WHERE status IN ('confirmed','unknown') AND NOT date_ok AND (visit_date IS NULL OR visit_date >= $1::date))::int AS need_check,
              COUNT(*) FILTER (WHERE source IN ('place','manual') AND status = 'confirmed' AND (phone IS NULL OR length(phone) < 10) AND (visit_date IS NULL OR visit_date >= $1::date))::int AS place_no_phone   -- #804 번호 미입력(달력 머리 알약)
            FROM experience_bookings`, [today, tomorrow])).rows[0];
        return { today_date: today, tomorrow_date: tomorrow, ...r };
    }
    async function todoLine() {
        const s = await summary();
        if (!s.today && !s.tomorrow && !s.need_check) return null;
        return { key: 'exp', label: `오늘 체험 ${s.today}팀 · 내일 ${s.tomorrow}팀${s.need_check ? ` · 날짜 확인 필요 ${s.need_check}` : ''}`, count: s.today + s.tomorrow + s.need_check, today: s.today, tomorrow: s.tomorrow, need_check: s.need_check, where: '에이전트 오피스 · 체험 예약' };
    }
    const actor = (req) => ({ id: req.user && req.user.id, name: req.user && (req.user.name || req.user.username) });
    const ymdOk = s => /^20\d{2}-\d{2}-\d{2}$/.test(String(s || ''));
    async function listRows(from, to) {
        return (await pool.query(`SELECT ${ROW_COLS} FROM experience_bookings
            WHERE (visit_date BETWEEN $1::date AND $2::date) OR (visit_date IS NULL AND created_at > NOW() - interval '60 days') OR (NOT date_ok AND status IN ('confirmed','unknown') AND created_at > NOW() - interval '60 days')
            ORDER BY visit_date NULLS FIRST, visit_time NULLS LAST, id LIMIT 2000`, [from, to])).rows;
    }
    // #822 현장 판매(귤) 줄 — 기간 안 날짜별(없는 날은 줄 없음) · 표가 아직 없으면 빈 목록(옛 가짜 pool·기동 직후)
    const SALES_COLS = `to_char(day,'YYYY-MM-DD') AS day, amount, memo, updated_by, to_char(updated_at AT TIME ZONE 'Asia/Seoul','YYYY-MM-DD HH24:MI') AS updated_at`;
    const listSales = async (from, to) => (await pool.query(`SELECT ${SALES_COLS} FROM experience_daily_sales WHERE day BETWEEN $1::date AND $2::date ORDER BY day`, [from, to]).catch(() => ({ rows: [] }))).rows;
    const NOTE_COLS = `to_char(day,'YYYY-MM-DD') AS day, note, updated_by, to_char(updated_at AT TIME ZONE 'Asia/Seoul','YYYY-MM-DD HH24:MI') AS updated_at`, NOTE_MAX = 2000;
    const listNotes = async (from, to) => (await pool.query(`SELECT ${NOTE_COLS} FROM experience_daily_notes WHERE day BETWEEN $1::date AND $2::date ORDER BY day`, [from, to]).catch(() => ({ rows: [] }))).rows;   // #940 표가 아직 없으면 빈 목록
    app.get('/api/agent-office/experience', authMiddleware, async (req, res) => {
        try {
            await ready;
            const today = kstDay();
            const from = ymdOk(req.query.from) ? req.query.from : today, to = ymdOk(req.query.to) ? req.query.to : addDays(from, 13);
            const [items, sum, c, sales, notes] = await Promise.all([listRows(from, to), summary(), notifyCfg(), listSales(from, to), listNotes(from, to)]);
            res.json({ from, to, items, sales, notes, summary: sum, settings_view: { sms_enabled: c.enabled, daily_cap: c.daily_cap, alimtalk: !!(c.alimtalk && c.alimtalk.enabled) } });   // #804 alimtalk = 화면 발송 표시 글(✓ 알림톡 / ✓ 문자)
        } catch (e) { console.error('[#775] 목록:', e.message); res.status(500).json({ error: '체험 예약을 읽지 못했어요' }); }
    });
    // #822 현장 판매(귤) 적기 = 날짜당 한 줄 덮어쓰기(전 직원) · 금액 0 이고 메모도 비면 그 줄 지움 · audit experience_sales(before/after · 날짜는 changes 에)
    app.put('/api/agent-office/experience/sales/:day', authMiddleware, async (req, res) => {
        try {
            await ready;
            const day = String(req.params.day || '');
            if (!ymdOk(day) || !validYmd(+day.slice(0, 4), +day.slice(5, 7), +day.slice(8, 10))) return res.status(400).json({ error: '날짜가 이상해요' });
            const b = req.body || {};
            const rawAmt = String(b.amount == null ? '' : b.amount).replace(/[,\s원]/g, '');   // 「120,000원」은 받고 「1e9」「12.5」 같은 꼴은 거절(숫자만 · 9자리 = 1억)
            if (rawAmt && !/^\d{1,9}$/.test(rawAmt)) return res.status(400).json({ error: '금액은 숫자만 0~1억 원' });
            const amount = Number(rawAmt || 0);
            if (!(amount >= 0 && amount <= 100000000)) return res.status(400).json({ error: '금액은 0~1억 원' });
            const memo = String(b.memo || '').replace(/\s+/g, ' ').trim().slice(0, 200) || null;
            const who = String(actor(req).name || '').slice(0, 60) || null;
            const before = (await pool.query(`SELECT ${SALES_COLS} FROM experience_daily_sales WHERE day=$1::date`, [day])).rows[0] || null;
            let after = null;
            if (!amount && !memo) { if (before) await pool.query(`DELETE FROM experience_daily_sales WHERE day=$1::date`, [day]); }
            else {
                await pool.query(`INSERT INTO experience_daily_sales (day, amount, memo, updated_by, updated_at) VALUES ($1::date, $2, $3, $4, NOW())
                    ON CONFLICT (day) DO UPDATE SET amount=EXCLUDED.amount, memo=EXCLUDED.memo, updated_by=EXCLUDED.updated_by, updated_at=NOW()`, [day, amount, memo, who]);
                after = (await pool.query(`SELECT ${SALES_COLS} FROM experience_daily_sales WHERE day=$1::date`, [day])).rows[0] || null;
            }
            if ((before && before.amount) !== (after && after.amount) || (before && before.memo) !== (after && after.memo)) await audit('experience_sales', null, { day, before: before && { amount: before.amount, memo: before.memo }, after: after && { amount: after.amount, memo: after.memo } }, actor(req));
            res.json({ ok: true, day, item: after });
        } catch (e) { console.error('[#822] 현장 판매:', e.message); res.status(500).json({ error: '저장하지 못했어요' }); }
    });
    // #940 특이사항 메모 = 날짜당 한 줄 덮어쓰기(전 직원 · 세무사 X) · 빈 글 = 지움 · 줄바꿈 유지 · audit experience_note
    app.put('/api/agent-office/experience/notes/:day', authMiddleware, async (req, res) => {
        try {
            await ready;
            if (req.user && req.user.role === 'accountant') return res.status(403).json({ error: '세무사 계정은 적을 수 없어요' });
            const day = String(req.params.day || '');
            if (!ymdOk(day) || !validYmd(+day.slice(0, 4), +day.slice(5, 7), +day.slice(8, 10))) return res.status(400).json({ error: '날짜가 이상해요' });
            const note = String((req.body && req.body.note) == null ? '' : req.body.note).replace(/\r\n?/g, '\n').trim();
            if (note.length > NOTE_MAX) return res.status(400).json({ error: `메모는 ${NOTE_MAX.toLocaleString('ko-KR')}자까지 적을 수 있어요` });
            const who = String(actor(req).name || '').slice(0, 60) || null;
            const before = (await pool.query(`SELECT ${NOTE_COLS} FROM experience_daily_notes WHERE day=$1::date`, [day])).rows[0] || null;
            let after = null;
            if (!note) { if (before) await pool.query(`DELETE FROM experience_daily_notes WHERE day=$1::date`, [day]); }
            else if (before && before.note === note) after = before;   // 같은 글 = 적은 사람·때 그대로
            else {
                await pool.query(`INSERT INTO experience_daily_notes (day, note, updated_by, updated_at) VALUES ($1::date, $2, $3, NOW()) ON CONFLICT (day) DO UPDATE SET note=EXCLUDED.note, updated_by=EXCLUDED.updated_by, updated_at=NOW()`, [day, note, who]);
                after = (await pool.query(`SELECT ${NOTE_COLS} FROM experience_daily_notes WHERE day=$1::date`, [day])).rows[0] || null;
            }
            if ((before && before.note) !== (after && after.note)) await audit('experience_note', null, { day, before: before && before.note, after: after && after.note }, actor(req));
            res.json({ ok: true, day, item: after });
        } catch (e) { console.error('[#940] 특이사항 메모:', e.message); res.status(500).json({ error: '저장하지 못했어요' }); }
    });
    app.get('/api/agent-office/experience/export.xlsx', authMiddleware, async (req, res) => {
        try {
            await ready;
            const today = kstDay(); const from = ymdOk(req.query.from) ? req.query.from : today, to = ymdOk(req.query.to) ? req.query.to : addDays(from, 13);
            const [rows, sales, notes] = await Promise.all([listRows(from, to), listSales(from, to), listNotes(from, to)]);
            const wb = buildXlsx(rows, sales, from, to, notes);
            res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
            res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent('체험예약_' + from + '_' + to + '.xlsx')}`);
            await wb.xlsx.write(res); res.end();
        } catch (e) { console.error('[#775] 엑셀:', e.message); if (!res.headersSent) res.status(500).json({ error: '엑셀을 만들지 못했어요' }); }
    });
    app.get('/api/agent-office/experience/settings', authMiddleware, async (req, res) => {
        try { const [c, m] = await Promise.all([notifyCfg(), mailCfg()]); res.json({ notify: c, mail: { from_terms: m.from_terms, days: m.days }, defaults: { tpl_recv: DEFAULT_TPL_RECV, tpl_eve: DEFAULT_TPL_EVE } }); }
        catch (e) { res.status(500).json({ error: '설정을 읽지 못했어요' }); }
    });
    app.put('/api/agent-office/experience/settings', authMiddleware, adminOnly, async (req, res) => {
        try {
            const b = req.body || {}, cur = await notifyCfg(), next = { ...cur };
            if ('enabled' in b) next.enabled = b.enabled === true;
            if ('auto_confirm' in b) next.auto_confirm = b.auto_confirm !== false;   // #780
            if ('auto_dispatch' in b) next.auto_dispatch = b.auto_dispatch !== false;   // #782
            if ('daily_cap' in b) { const n = Math.floor(Number(b.daily_cap)); if (!(n >= 1 && n <= 300)) return res.status(400).json({ error: '하루 상한은 1~300' }); next.daily_cap = n; }
            for (const k of ['recv_from', 'recv_to', 'eve_from', 'eve_to']) if (k in b) { if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(String(b[k]))) return res.status(400).json({ error: '시각은 HH:MM' }); next[k] = String(b[k]); }
            if ('sender' in b) { const d = String(b.sender || '').replace(/\D/g, ''); if (d && !/^0\d{8,11}$/.test(d)) return res.status(400).json({ error: '발신번호는 0 으로 시작하는 9~12자리(비우면 회사 기본 번호)' }); next.sender = d; }
            for (const k of ['tpl_recv', 'tpl_eve']) if (k in b) { const t = String(b[k] || '').trim(); if (t.length < 10 || t.length > 1500) return res.status(400).json({ error: '문구는 10~1500자' }); next[k] = t; }
            if (b.alimtalk && typeof b.alimtalk === 'object') {   // 알림톡(검수 승인 뒤 켬) — 켜기·템플릿 코드만 · 원문은 코드 상수(EXP_ALIMTALK)
                const a = { ...cur.alimtalk };
                if ('enabled' in b.alimtalk) a.enabled = b.alimtalk.enabled === true;
                for (const k of ['confirm_tpl', 'remind_tpl']) if (k in b.alimtalk) { const v = String(b.alimtalk[k] || ''); if (!/^U[A-Z]_\d{4}$/.test(v)) return res.status(400).json({ error: '템플릿 코드는 UN_1894 꼴' }); a[k] = v; }
                next.alimtalk = a;
            }
            await cfgSet(KEY_NOTIFY, next);
            await audit('experience_settings', null, { before: { enabled: cur.enabled, daily_cap: cur.daily_cap, alimtalk: cur.alimtalk }, after: { enabled: next.enabled, daily_cap: next.daily_cap, alimtalk: next.alimtalk, tpl_changed: next.tpl_recv !== cur.tpl_recv || next.tpl_eve !== cur.tpl_eve } }, actor(req));
            res.json({ ok: true, notify: next });
        } catch (e) { console.error('[#775] 설정 저장:', e.message); res.status(500).json({ error: '설정을 저장하지 못했어요' }); }
    });
    app.get('/api/agent-office/experience/:id/sms-preview', authMiddleware, async (req, res) => {
        try {
            const b = (await pool.query('SELECT *, to_char(visit_date,\'YYYY-MM-DD\') AS visit_date FROM experience_bookings WHERE id=$1', [Number(req.params.id) || 0])).rows[0];
            if (!b) return res.status(404).json({ error: '없는 예약이에요' });
            const c = await notifyCfg();
            const smsSafe = deps.kakaoNotify && deps.kakaoNotify.smsSafe ? deps.kakaoNotify.smsSafe : (s => s);
            res.json({ recv: smsSafe(renderTpl(tplFor(c.tpl_recv, b), b)), eve: smsSafe(renderTpl(tplFor(c.tpl_eve, b), b)), will_send: c.enabled && (b.source === 'store' || ((b.source === 'place' || b.source === 'manual') && !!b.contact_at)) && b.date_ok && b.status === 'confirmed' && !!b.phone });   // #804
        } catch (e) { res.status(500).json({ error: '미리보기를 만들지 못했어요' }); }
    });
    app.get('/api/agent-office/experience/:id/raw', authMiddleware, async (req, res) => {
        try { const r = (await pool.query('SELECT raw FROM experience_bookings WHERE id=$1', [Number(req.params.id) || 0])).rows[0]; if (!r) return res.status(404).json({ error: '없는 예약이에요' }); res.json({ raw: r.raw || '' }); }
        catch (e) { res.status(500).json({ error: '원문을 읽지 못했어요' }); }
    });
    app.patch('/api/agent-office/experience/:id', authMiddleware, async (req, res) => {
        try {
            const id = Number(req.params.id) || 0, b = req.body || {};
            const old = (await pool.query(`SELECT id, to_char(visit_date,'YYYY-MM-DD') AS visit_date, visit_time, exp_count, entry_count, infant_count, memo, status, source, name, phone, contact_at, sms_skip FROM experience_bookings WHERE id=$1`, [id])).rows[0];
            if (!old) return res.status(404).json({ error: '없는 예약이에요' });
            const set = [], val = [id], ch = {};
            const put = (col, v) => { val.push(v); set.push(`${col}=$${val.length}`); ch[col] = v; };
            if ('visit_date' in b) { if (b.visit_date !== null && !ymdOk(b.visit_date)) return res.status(400).json({ error: '날짜는 YYYY-MM-DD' }); if (b.visit_date && !validYmd(+b.visit_date.slice(0, 4), +b.visit_date.slice(5, 7), +b.visit_date.slice(8, 10))) return res.status(400).json({ error: '없는 날짜예요' }); put('visit_date', b.visit_date); }
            if ('visit_time' in b) {
                const tbd = old.source === 'manual' && String(b.visit_time || '').trim() === TIME_TBD;   // #930 수기만 「미정」 = 시간 비움
                const t = b.visit_time && !tbd ? parseTime(b.visit_time) : null; if (b.visit_time && !tbd && !t) return res.status(400).json({ error: '시간은 13:30 꼴로' }); put('visit_time', t);
            }
            for (const k of ['exp_count', 'entry_count', 'infant_count']) if (k in b) { const n = Math.floor(Number(b[k])); if (!(n >= 0 && n <= 200)) return res.status(400).json({ error: '인원은 0~200' }); put(k, n); }
            if ('memo' in b) put('memo', String(b.memo || '').slice(0, 500) || null);
            // #804(대표 10/21) 플레이스 손님 이름·번호 = 사람이 넣음(메일엔 번호가 없고 이름은 가려 옴) · 스토어는 주문 정보가 정본이라 안 받음
            if ('amount' in b) {   // #808 금액 = 수기 건만(스토어·플레이스는 결제 정보가 정본)
                if (old.source !== 'manual') return res.status(400).json({ error: '금액은 수기 예약만 고칠 수 있어요' });
                const n = Math.floor(Number(b.amount)); if (!(n >= 0 && n <= 10000000)) return res.status(400).json({ error: '금액은 0~1천만 원' }); put('amount', n);
            }
            if ('name' in b || 'phone' in b) {
                if (old.source !== 'place' && old.source !== 'manual') return res.status(400).json({ error: '스토어 예약의 이름·번호는 주문 정보 그대로예요' });
                if ('name' in b) { const nm = String(b.name || '').replace(/\s+/g, ' ').trim(); if (!nm || nm.length > 30) return res.status(400).json({ error: '이름은 1~30자' }); if (/\*/.test(nm)) return res.status(400).json({ error: '이름에 *(가린 글자)가 있어요 — 손님 이름으로 고쳐 주세요' }); put('name', nm); }
                if ('phone' in b) { const np = normPhone(b.phone); if (!np) return res.status(400).json({ error: PHONE_BAD }); put('phone', np.phone || null); if (np.foreign) set.push(`sms_skip='foreign'`); else if (old.sms_skip === 'foreign') set.push('sms_skip=NULL'); }   // #1458 해외 번호 = 안내 안 보냄 · 국내 번호로 고치면 다시 보냄
                const nmNow = 'name' in ch ? ch.name : old.name, phNow = 'phone' in ch ? ch.phone : old.phone;
                if (phNow && /\*/.test(String(nmNow || ''))) return res.status(400).json({ error: '이름에 *(가린 글자)가 남아 있어요 — 손님 이름으로 고친 뒤 저장해 주세요(그대로면 「박*현님」으로 나가요)' });
                set.push('contact_at=NOW()'); put('contact_by', String(actor(req).name || '').slice(0, 60) || null);
            }
            if ('status' in b && old.status === 'deleted') return res.status(409).json({ error: '우리 취소(삭제)한 예약이에요 · 복구는 관리자 [복구]로' });   // #1066 PATCH 로 deleted 되살리기 막음
            if ('status' in b) { if (!['confirmed', 'canceled', 'visited'].includes(b.status)) return res.status(400).json({ error: '상태는 확정·취소·방문' }); put('status', b.status); }
            if (!set.length) return res.status(400).json({ error: '바꿀 칸이 없어요' });
            if ('visit_date' in b || 'visit_time' in b) {   // 직원이 날짜·시간을 정함 = 확인 끝 · 수집이 다시 덮지 않음
                const nd = 'visit_date' in b ? b.visit_date : old.visit_date, nt = 'visit_time' in b ? ch.visit_time : old.visit_time;
                const okNow = !!(nd && (nt || old.source === 'manual'));   // #930 수기는 시간 미정이어도 확인 끝(방문일만 있으면)
                set.push(`date_fixed=TRUE`, `date_ok=${okNow ? 'TRUE' : 'FALSE'}`, `date_why=${okNow ? 'NULL' : "'시간 없음'"}`);
                if (nd !== old.visit_date) set.push('sms_eve_at=NULL');   // 날짜가 바뀌면 전날 문자를 새 날짜로
            }
            set.push('updated_at=NOW()');
            await pool.query(`UPDATE experience_bookings SET ${set.join(', ')} WHERE id=$1`, val);
            const tail4 = p => p ? '…' + String(p).slice(-4) : p;   // 감사 기록엔 번호 끝 4자리만
            await audit('experience_edit', id, { before: { ...old, phone: tail4(old.phone) }, after: { ...ch, ...('phone' in ch ? { phone: tail4(ch.phone) } : {}) } }, actor(req));
            // #804 번호가 새로 들어왔으면 그 자리에서 접수 안내(알림톡 → 실패면 문자) — 안 되는 사유면 보내지 않고 5분 타이머가 나중에(같은 잡기 줄이라 두 번 0)
            let sent = null;
            if ((old.source === 'place' || old.source === 'manual') && 'phone' in ch && ch.phone && ch.phone !== old.phone) { try { sent = await sendRecvNow(id); } catch (e) { sent = 'later:' + String(e.message || e).slice(0, 80); } }
            const row = (await pool.query(`SELECT ${ROW_COLS} FROM experience_bookings WHERE id=$1`, [id])).rows[0];
            res.json({ ok: true, item: row, sent });
        } catch (e) { console.error('[#775] 고치기:', e.message); res.status(500).json({ error: '저장하지 못했어요' }); }
    });
    // #808(대표 10/21 「현금으로 추가하는 경우」) 수기 예약 = source 'manual' · ext_key 'manual:<id>' · order_no 'M<id>' — 스토어·메일 수집은 ext_key 접두가 달라 안 건드림
    //   방문일·시간·이름 필수 · 번호 있으면 그 자리에서 접수 안내(#804 와 같은 sendRecvNow) · 인원 합 1명 이상 · 금액 = 화면이 18,000·10,000 으로 셈(사람이 고칠 수 있음)
    app.post('/api/agent-office/experience', authMiddleware, async (req, res) => {
        try {
            await ready;
            const b = req.body || {};
            if (!ymdOk(b.visit_date) || !validYmd(+b.visit_date.slice(0, 4), +b.visit_date.slice(5, 7), +b.visit_date.slice(8, 10))) return res.status(400).json({ error: '방문일을 골라 주세요' });
            const tbd = String(b.visit_time || '').trim() === TIME_TBD;   // #930 「미정」 = 시간 비워 저장(글에는 「시간 미정」) · 빈 칸은 종전대로 막음
            const vt = tbd ? null : parseTime(b.visit_time); if (!tbd && !vt) return res.status(400).json({ error: '시간은 13:30 꼴로(모르면 「미정」)' });
            const nm = String(b.name || '').replace(/\s+/g, ' ').trim();
            if (!nm || nm.length > 30) return res.status(400).json({ error: '이름은 1~30자' });
            if (/\*/.test(nm)) return res.status(400).json({ error: '이름에 *(가린 글자)가 있어요 — 손님 이름으로 넣어 주세요' });
            const np = normPhone(b.phone); if (!np) return res.status(400).json({ error: PHONE_BAD });   // #1458 해외 번호 받음
            const ph = np.phone;
            const cnt = {}; for (const k of ['exp_count', 'entry_count', 'infant_count']) { const n = Math.floor(Number(b[k] || 0)); if (!(n >= 0 && n <= 200)) return res.status(400).json({ error: '인원은 0~200' }); cnt[k] = n; }
            if (cnt.exp_count + cnt.entry_count + cnt.infant_count < 1) return res.status(400).json({ error: '인원을 1명 이상 넣어 주세요' });
            let amount = null; if (b.amount != null && b.amount !== '') { amount = Math.floor(Number(b.amount)); if (!(amount >= 0 && amount <= 10000000)) return res.status(400).json({ error: '금액은 0~1천만 원' }); }
            const memo = String(b.memo || '').slice(0, 500) || null;
            const who = String(actor(req).name || '').slice(0, 60) || null;
            const tmpKey = 'manual:new-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8);
            const ins = await pool.query(`INSERT INTO experience_bookings (source, ext_key, order_no, name, phone, visit_date, visit_time, date_ok, date_fixed, exp_count, entry_count, infant_count, amount, status, memo, contact_at, contact_by, ordered_at)
                VALUES ('manual',$1,NULL,$2,$3,$4,$5,TRUE,TRUE,$6,$7,$8,$9,'confirmed',$10,NOW(),$11,NOW()) RETURNING id`,
                [tmpKey, nm, ph || null, b.visit_date, vt, cnt.exp_count, cnt.entry_count, cnt.infant_count, amount, memo, who]);
            const id = ins.rows[0].id;
            try { await pool.query(`UPDATE experience_bookings SET ext_key=$2, order_no=$3, sms_skip=$4 WHERE id=$1`, [id, 'manual:' + id, 'M' + id, np.foreign ? 'foreign' : null]); }
            catch (e) { await pool.query(`DELETE FROM experience_bookings WHERE id=$1 AND source='manual' AND ext_key LIKE 'manual:new-%'`, [id]).catch(() => { }); throw e; }   // #808 번호 붙이기 실패 = 임시 줄 지움(반쪽 줄 0)
            await audit('experience_manual_add', id, { after: { visit_date: b.visit_date, visit_time: vt, name: nm, phone: ph ? '…' + ph.slice(-4) : null, ...cnt, amount, memo } }, actor(req));
            let sent = null;
            if (ph) { try { sent = await sendRecvNow(id); } catch (e) { sent = 'later:' + String(e.message || e).slice(0, 80); } }
            const row = (await pool.query(`SELECT ${ROW_COLS} FROM experience_bookings WHERE id=$1`, [id])).rows[0];
            res.json({ ok: true, item: row, sent });
        } catch (e) { console.error('[#808] 수기 추가:', e.message); res.status(500).json({ error: '저장하지 못했어요' }); }
    });
    app.post('/api/agent-office/experience/:id/visit', authMiddleware, async (req, res) => {
        try {
            const id = Number(req.params.id) || 0, on = !!(req.body && req.body.on);
            const r = await pool.query(`UPDATE experience_bookings SET status = CASE WHEN $2 THEN 'visited' ELSE 'confirmed' END, visited_at = CASE WHEN $2 THEN NOW() ELSE NULL END, visited_by = CASE WHEN $2 THEN $3 ELSE NULL END, updated_at=NOW()
                WHERE id=$1 AND status IN ('confirmed','visited') RETURNING id`, [id, on, String(actor(req).name || '').slice(0, 60)]);
            if (!r.rows.length) return res.status(409).json({ error: '취소·반품된 예약은 방문 체크를 못 해요' });
            await audit('experience_visit', id, { after: { visited: on } }, actor(req));
            const row = (await pool.query(`SELECT ${ROW_COLS} FROM experience_bookings WHERE id=$1`, [id])).rows[0];
            res.json({ ok: true, item: row });
        } catch (e) { console.error('[#775] 방문:', e.message); res.status(500).json({ error: '저장하지 못했어요' }); }
    });
    // #1066(대표 11/9 비 · 「우리가 플레이스에서 취소한 건은 메일이 안 와 화면에 남음」) ① 손님 찾기 ② [삭제] = 우리 취소(status 'deleted' · 표 ALTER 0)
    //   GET  /api/agent-office/experience/search?q=   이름 부분일치 · 번호 끝 4자리 · 예약·주문번호 · (7자리↑ 숫자 = 번호 일부) · 전체 기간 · 최근 방문일 순 50건 · 취소·반품·삭제 줄도(화면이 회색)
    //   POST /api/agent-office/experience/:id/delete {on}   on true = 확정·방문·확인 필요 → deleted(전 직원 · 세무사 X) · on false = 복구(관리자만 · 방문 기록 있으면 visited)
    //        deleted = 건수·명단·달력·엑셀 합계·접수/전날 안내·알림톡·VM 번호 자동 입력에서 빠짐(전부 status='confirmed'·IN(confirmed,visited) 조건이라 저절로) · 손님 취소(메일)·반품 길 무변경
    //        누가·언제 = audit experience_delete / experience_restore(before status) · 플레이스 뒤 메일이 와도 savePlace 가 deleted 유지(손님 취소 메일만 canceled)
    const likeEsc = s => String(s).replace(/[\\%_]/g, c => '\\' + c);
    app.get('/api/agent-office/experience/search', authMiddleware, async (req, res) => {
        try {
            await ready;
            const q = String(req.query.q || '').replace(/\s+/g, ' ').trim().slice(0, 40);
            if (!q) return res.json({ q, items: [] });
            const dg = q.replace(/[^0-9]/g, ''), onlyNum = /^[0-9\s-]+$/.test(q);
            const val = ['%' + likeEsc(q) + '%'], or = [`name ILIKE $1`, `order_no ILIKE $1`];
            if (onlyNum && dg.length === 4) { val.push(dg); or.push(`right(phone, 4) = $${val.length}`); }
            if (onlyNum && dg.length >= 7) { val.push('%' + dg + '%'); or.push(`phone LIKE $${val.length}`); }
            if (onlyNum && dg.length >= 5 && dg !== q) { val.push('%' + dg + '%'); or.push(`order_no LIKE $${val.length}`); }   // 「1393-580…」 꼴로 친 예약번호
            const rows = (await pool.query(`SELECT ${ROW_COLS} FROM experience_bookings WHERE ext_key NOT LIKE 'manual:new-%' AND (${or.join(' OR ')})
                ORDER BY visit_date DESC NULLS LAST, visit_time DESC NULLS LAST, id DESC LIMIT 50`, val)).rows;
            res.json({ q, items: rows });
        } catch (e) { console.error('[#1066] 찾기:', e.message); res.status(500).json({ error: '찾지 못했어요' }); }
    });
    app.post('/api/agent-office/experience/:id/delete', authMiddleware, async (req, res) => {
        try {
            await ready;
            if (req.user && req.user.role === 'accountant') return res.status(403).json({ error: '세무사 계정은 지울 수 없어요' });
            const id = Number(req.params.id) || 0, on = !(req.body && req.body.on === false);
            if (!on && !(req.user && req.user.role === 'admin')) return res.status(403).json({ error: '복구는 관리자만 할 수 있어요' });
            const old = (await pool.query(`SELECT id, status, source, name, to_char(visit_date,'YYYY-MM-DD') AS visit_date, visit_time FROM experience_bookings WHERE id=$1`, [id])).rows[0];
            if (!old) return res.status(404).json({ error: '없는 예약이에요' });
            const r = on
                ? await pool.query(`UPDATE experience_bookings SET status='deleted', updated_at=NOW() WHERE id=$1 AND status IN ('confirmed','visited','unknown') RETURNING id`, [id])
                : await pool.query(`UPDATE experience_bookings SET status = CASE WHEN visited_at IS NOT NULL THEN 'visited' ELSE 'confirmed' END, updated_at=NOW() WHERE id=$1 AND status='deleted' RETURNING id`, [id]);
            if (!r.rows.length) return res.status(409).json({ error: on ? '이미 취소·반품·삭제된 예약이에요' : '삭제된 예약이 아니에요' });
            await audit(on ? 'experience_delete' : 'experience_restore', id, { before: { status: old.status }, after: { status: on ? 'deleted' : 'restored' }, source: old.source, visit_date: old.visit_date, visit_time: old.visit_time }, actor(req));
            const row = (await pool.query(`SELECT ${ROW_COLS} FROM experience_bookings WHERE id=$1`, [id])).rows[0];
            res.json({ ok: true, item: row });
        } catch (e) { console.error('[#1066] 삭제:', e.message); res.status(500).json({ error: '저장하지 못했어요' }); }
    });

    // ── #1040(대표 11/6 「체험예약도 자동으로 확인하고 입력하도록」) 플레이스 번호 미입력 → 나스 VM 어사이드가 읽어 저장 ─────────────
    //   설계 = docs/1039-exp-phone-auto.md (나) 구도 · VM 은 읽기만 · 저장·재대조·기록·알림톡은 여기 한 곳 · 기존 PATCH·타이머·수집 무변경
    //   인증 = 설정 agent_office_config 'experience_auto' {enabled, token(32자↑), daily_max, hours:[시작,끝), skip:[HH:MM,HH:MM]} · 설정·토큰 없음 = 503(잠김) · 토큰 틀림 = 401 · enabled false = 403
    //   GET  /api/experience/auto/todo            → { items:[{id, order_no, name_masked, visit_date, visit_time, people}], window, left, reason? }
    //   PUT  /api/experience/auto/:id {order_no_seen, status_seen, visit_seen:{date,time}, name_seen, visitor_phone?, booker_phone?, phone?}
    //        → 재대조(autoCheck) 통과 = phone·name·contact_at·contact_by 'aside-auto' → audit experience_phone_auto → sendRecvNow · 실패 = 400 {error, reason}
    //   POST /api/experience/auto/:id/miss {reason, kind?} → 시도 기록 + 텔레그램(건당 하루 1회) · id 0 = 예약 없는 멈춤(보안 확인·로그인 · 사유 갈래당 하루 1회)
    const autoCfg = async () => { const v = (await cfgGet(KEY_AUTO)) || null; return v && typeof v === 'object' ? { ...AUTO_DEFAULT, ...v, enabled: v.enabled === true } : null; };
    const autoGate = async (req, res) => {
        const c = await autoCfg();
        if (!c || !c.token || String(c.token).length < 32) { res.status(503).json({ error: '자동 입력 잠김(설정 experience_auto 토큰 없음)' }); return null; }
        const got = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
        const a = Buffer.from(got), b = Buffer.from(String(c.token));
        if (a.length !== b.length || !require('crypto').timingSafeEqual(a, b)) { res.status(401).json({ error: '토큰이 맞지 않아요' }); return null; }
        if (!c.enabled) { res.status(403).json({ error: '자동 입력 꺼짐(설정 experience_auto.enabled)' }); return null; }
        return c;
    };
    const AUTO_ACTOR = { id: null, name: AUTO_BY };
    const missGet = async () => { const v = (await cfgGet(KEY_AUTO_MISS)) || {}; const today = kstDay(); const out = {}; for (const [k, x] of Object.entries(v && typeof v === 'object' ? v : {})) if (x && x.day === today) out[k] = x; return out; };   // 오늘 것만 남김(하루 지나면 저절로 비워짐)
    const autoDone = async () => Number((await pool.query(`SELECT COUNT(*)::int AS n FROM experience_bookings WHERE contact_by = $1 AND (contact_at + interval '9 hours')::date = $2::date`, [AUTO_BY, kstDay()])).rows[0].n) || 0;
    app.get('/api/experience/auto/todo', async (req, res) => {
        try {
            const c = await autoGate(req, res); if (!c) return;
            const window = { hours: c.hours, skip: c.skip };
            if (!autoInWindow(c, kstNow())) return res.json({ items: [], window, left: 0, reason: '시간 밖' });
            const left = Math.max(0, Number(c.daily_max) - await autoDone());
            if (!left) return res.json({ items: [], window, left: 0, reason: '하루 상한' });
            const miss = await missGet(), now = Date.now();
            const rows = (await pool.query(`SELECT id, order_no, name, to_char(visit_date,'YYYY-MM-DD') AS visit_date, visit_time, exp_count, entry_count, infant_count FROM experience_bookings
                WHERE source = 'place' AND status = 'confirmed' AND date_ok AND visit_date >= $1::date AND visit_time IS NOT NULL AND (phone IS NULL OR length(phone) < 10) AND contact_at IS NULL AND order_no IS NOT NULL
                ORDER BY visit_date, visit_time, id LIMIT 50`, [kstDay()])).rows;
            const items = rows.filter(r => { const m = miss[String(r.id)]; return !(m && (m.n >= AUTO_MISS_MAX || now - Date.parse(m.last_at) < AUTO_MISS_GAP_MS)); })
                .slice(0, Math.min(left, AUTO_TICK_MAX))
                .map(r => ({ id: r.id, order_no: r.order_no, name_masked: r.name, visit_date: r.visit_date, visit_time: r.visit_time, people: (r.exp_count || 0) + (r.entry_count || 0) + (r.infant_count || 0) }));
            res.json({ items, window, left });
        } catch (e) { console.error('[#1040] todo:', e.message); res.status(500).json({ error: '목록을 읽지 못했어요' }); }
    });
    app.put('/api/experience/auto/:id', async (req, res) => {
        try {
            const c = await autoGate(req, res); if (!c) return;
            const id = Number(req.params.id) || 0, body = req.body || {};
            const row = (await pool.query(`SELECT id, source, order_no, name, phone, status, contact_at, to_char(visit_date,'YYYY-MM-DD') AS visit_date, visit_time FROM experience_bookings WHERE id=$1`, [id])).rows[0];
            if (!row) return res.status(404).json({ error: '없는 예약이에요', reason: 'not_found' });
            if (row.contact_at || (row.phone && String(row.phone).length >= 10)) return res.status(409).json({ error: '이미 번호가 들어간 예약이에요(사람이 넣었을 수 있음 · 덮지 않음)', reason: 'already' });
            if (await autoDone() >= Number(c.daily_max)) return res.status(429).json({ error: '오늘 자동 입력 상한', reason: 'daily_max' });
            const chk = autoCheck(row, body);
            if (!chk.ok) return res.status(400).json({ error: chk.why, reason: chk.reason });
            const up = await pool.query(`UPDATE experience_bookings SET phone=$2, name=$3, contact_at=NOW(), contact_by=$4, updated_at=NOW() WHERE id=$1 AND contact_at IS NULL AND (phone IS NULL OR length(phone) < 10) AND status='confirmed' RETURNING id`, [id, chk.phone, chk.name, AUTO_BY]);
            if (!up.rows.length) return res.status(409).json({ error: '저장하는 사이 예약이 바뀌었어요', reason: 'race' });
            const dup = (await pool.query(`SELECT id FROM experience_bookings WHERE phone=$1 AND id<>$2 AND status IN ('confirmed','visited') ORDER BY id LIMIT 5`, [chk.phone, id])).rows.map(r => r.id);   // 가족 예약 = 정상(막지 않음 · 기록만)
            const tail4 = p => p ? '…' + String(p).slice(-4) : p;
            await audit('experience_phone_auto', id, { before: { name: row.name, phone: tail4(row.phone) }, after: { name: chk.name, phone: tail4(chk.phone), picked: chk.picked },
                seen: { order_no: String(body.order_no_seen || ''), status: String(body.status_seen || ''), visit: body.visit_seen || null, visitor: tail4(digits(body.visitor_phone)), booker: tail4(digits(body.booker_phone)) }, dup_ids: dup }, AUTO_ACTOR);
            try { const m = await missGet(); if (m[String(id)]) { delete m[String(id)]; await cfgSet(KEY_AUTO_MISS, m); } } catch (_) { }
            try { const pvs = await cfgGet(KEY_AUTO_PRIVACY); if (pvs && pvs.first_at) await cfgSet(KEY_AUTO_PRIVACY, {}); } catch (_) { }   // #1312-2 번호 저장 성공 = 「개인정보 조회」 인증 살아 있음 → 가림 알림 횟수·시각 초기화
            let sent = null; try { sent = await sendRecvNow(id); } catch (e) { sent = 'later:' + String(e.message || e).slice(0, 80); }   // 화면 저장(PATCH :788)과 같은 길 · 안 되면 10분 틱이 나중에
            res.json({ ok: true, id, picked: chk.picked, dup_ids: dup, sent });
        } catch (e) { console.error('[#1040] 저장:', e.message); res.status(500).json({ error: '저장하지 못했어요', reason: 'server' }); }
    });
    app.post('/api/experience/auto/:id/miss', async (req, res) => {
        try {
            const c = await autoGate(req, res); if (!c) return;
            const id = Number(req.params.id) || 0, body = req.body || {};
            const reason = String(body.reason || '이유 없음').replace(/\d{3,4}[-\s]?\d{4}/g, '…').slice(0, 120);   // 번호 같은 숫자는 지움(알림·기록에 손님 번호 0)
            const kind = String(body.kind || '').replace(/[^a-z_]/g, '').slice(0, 20) || 'miss';
            const m = await missGet(), today = kstDay();
            let row = null;
            if (id) { row = (await pool.query(`SELECT id, order_no, to_char(visit_date,'YYYY-MM-DD') AS visit_date, visit_time FROM experience_bookings WHERE id=$1`, [id])).rows[0]; if (!row) return res.status(404).json({ error: '없는 예약이에요' }); }
            const key = id ? String(id) : 'g:' + kind;
            const cur = m[key] || { day: today, n: 0, notified: false };
            cur.n++; cur.last_at = new Date().toISOString(); cur.reason = reason; cur.kind = kind;
            let told = false, pv = null;
            if (!id && kind === 'privacy') {   // #1312-2 이 갈래만 = 첫 1통 + 이어지면 repeat 분마다(밤 quiet 제외 · 번호 빈 예약 0건이면 0) · 상태는 따로(날 바뀜에도 이어짐)
                const nowMs = typeof deps.now === 'function' ? deps.now() : Date.now();
                const prevPv = await cfgGet(KEY_AUTO_PRIVACY);
                const pn = body.pending == null || body.pending === '' ? NaN : Number(body.pending), pend = Number.isFinite(pn) ? pn : 1;   // 워커2 점검 = pending 을 안 보내는 VM 코드(#1312 1차)는 「모름 = 1건 이상」으로 · 0 을 실제로 보낸 때만 0통
                const ownerDirect = !!(deps.ownerSms && typeof deps.ownerSms.direct === 'function' && await deps.ownerSms.direct('privacy'));   // #1452-b 대표 문자가 밤에도 바로 가는 설정이면 되풀이 알림의 밤 쉼(privacy_quiet)을 안 봄
                pv = privacyTellStep(prevPv, nowMs, pend, ownerDirect ? { ...c, privacy_quiet: [0, 0] } : c);
                if (pv.tell && deps.notifyTelegram) {
                    try { ownerTell('privacy', missTgText(row, kind, reason) + (pv.nth > 1 ? ` · ${pv.nth}번째 알림 · 가림 ${pv.hours}시간째` : '')); told = true; } catch (_) { }
                    if (!told && pv.nth === 1) pv.next = null;   // 첫 통이 안 나갔으면 다음 틱에 다시 첫 통
                }
                const seenFresh = prevPv && prevPv.seen_at && nowMs - Date.parse(prevPv.seen_at) < 30 * 60000;
                if (!(!pv.tell && (pv.why === 'wait' || pv.why === 'quiet') && seenFresh)) await cfgSet(KEY_AUTO_PRIVACY, pv.next || {});   // 기다림·밤 틱은 seen_at 이 30분 넘었을 때만 씀(10분 틱마다 쓰지 않게 · 12시간 끊김 판정엔 충분)
                cur.notified = cur.notified || told;
            } else if (!cur.notified && deps.notifyTelegram) {
                try { ownerTell(ownerMissKind(row, kind), missTgText(row, kind, reason)); told = true; } catch (_) { }
                cur.notified = told;
            }
            m[key] = cur; await cfgSet(KEY_AUTO_MISS, m);
            await audit('experience_phone_auto_miss', id || null, { kind, reason, n: cur.n, told, ...(pv ? { privacy: { why: pv.why, nth: pv.nth || null, pending: Number(body.pending) || 0 } } : {}) }, AUTO_ACTOR);
            res.json({ ok: true, n: cur.n, told });
        } catch (e) { console.error('[#1040] miss:', e.message); res.status(500).json({ error: '기록하지 못했어요' }); }
    });

    // 메일 확인 러너(창구·총괄 요청 줄 · 60초)
    async function probeTick() {
        try {
            const req = await cfgGet('experience_mail_probe_request'); if (req == null) return;
            await pool.query(`DELETE FROM agent_office_config WHERE key = 'experience_mail_probe_request'`);
            let out; try { out = await mailProbe(); } catch (e) { out = { error: String(e.message || e).slice(0, 200) }; }
            await cfgSet('experience_mail_probe_result', out);
        } catch (e) { console.error('[#775] 메일 확인 러너:', e.message); }
    }
    if (!deps.noTimers) setInterval(probeTick, 60000);

    return { collectStore, collectPlace, collectSms, todoLine, summary, mailProbe, probeTick, ready, sendRecvNow, _t: { parseStoreOption, parseTime, parsePlaceMail, parseMail, renderTpl, imapFromCrit, upsertStore, tplFor } };
};
module.exports._t = { parseStoreOption, parseTime, parsePlaceMail, parseMail, renderTpl, imapFromCrit, maskSubject, imapOpen, imapDate, alimVars, fillAlim, EXP_ALIMTALK, tplFor, buildXlsx, fmtTelXl };
module.exports._auto = { autoCheck, autoNameOk, autoPickPhone, autoInWindow, PHONE_PICK_ORDER, AUTO_DEFAULT, KEY_AUTO, AUTO_BY, privacyTellStep, privacyQuiet, KEY_AUTO_PRIVACY };   // #1040 검증용
