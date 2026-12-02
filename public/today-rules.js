// #1235(대표 11/22 「오늘 챙길 일 · 메뉴 숫자 배지」) 화면과 서버가 같이 쓰는 판정 — 브라우저(전역 AKMToday) · Node(module.exports) 양쪽
//   「띠·배지 숫자 = 그 메뉴 안 숫자」(#199 교훈)를 지키려고, 메뉴 화면이 쓰던 판정식을 여기로 옮겨 화면(ao-ordermemo.js·ao-exp.js)과 서버(today-summary.js)가 같은 함수를 부른다.
//   뜻은 옮기기 전과 한 글자도 같다(옮긴 원본 = ao-ordermemo.js BADGE_K·badgeK·lineTone · ao-exp.js noPhone · app.js rvAll).
//   화면 쪽은 이 파일이 안 실렸을 때 종전 식으로 떨어진다(안전망).
(function (root) {
    'use strict';
    /* ── 발주 메모함 줄 배지(옮긴 원본 ao-ordermemo.js · #936 · #936-b · #1020 · #1023) ── */
    var MEMO_BADGE_K = { allnormal: 'ok', normal_later: 'later', normal_split: 'later', ok: 'ok', split: 'later', sent_split: 'later', short: 'short', over: 'over', unknown: 'unk', pre: 'unk', personal: 'pers' };
    function memoBadgeK(b) { return (b.unsure > 0 && ['over', 'personal', 'unknown'].indexOf(b.state) < 0) ? 'short' : (MEMO_BADGE_K[b.state] || 'unk'); }
    function memoLineTone(lb, ib) { return lb ? (lb.state === 'ok' ? 'ok' : lb.state === 'fail' ? 'bad' : '') : ib ? ({ ok: 'ok', over: 'bad', short: 'bad' }[memoBadgeK(ib)] || '') : ''; }
    /* 메모함 「확인 필요」 줄 = 줄 글이 빨강(lineTone 'bad')으로 그려지는 줄 — 서버 /api/order-memo 줄의 badge 그대로 */
    function memoRowBad(r) {
        var b = r && r.badge;
        var lb = b && b.kind === 'line' ? b : null, ib = b && b.kind !== 'line' ? b : null;
        return memoLineTone(lb, ib) === 'bad';
    }
    /* ── #1341(대표 12/2 「배지가 무엇 때문에 1인지」) 메모함 배지 글 = 옮긴 원본 ao-ordermemo.js badgeText·lbText(#936 · #870 · #1023) · 뜻은 옮기기 전과 한 글자도 같다 ──
       메모함 화면과 에이전트 오피스 맨 위 까닭 띠(app.js aoWhyRender)·서버(today-summary.js)가 같은 글·같은 줄 고르기를 쓴다(띠 줄 수 = 배지 숫자) */
    function memoMd(d) { var m = String(d || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? (+m[2]) + '/' + (+m[3]) : ''; }
    function memoBadgeText(b) {
        if (!b) return '';
        var lt = Number(b.later) || 0, ld = b.later_date ? memoMd(b.later_date) + ' ' : '', nm = b.n + '/' + b.m;
        var wait = lt ? ' 오늘 · ' + lt + '박스 ' + ld + '대기' : '';
        var main = b.state === 'allnormal' ? '전부 일반발송 ' + b.normal + '건'
            : b.state === 'normal_later' ? '일반발송 ' + b.normal + '건 · 주소 줄 ' + (b.later_date ? memoMd(b.later_date) + ' ' : '다음 날짜 ') + '대기'
            : b.state === 'normal_split' ? '일반발송 ' + b.normal + '건 · 오늘 ' + b.n + '박스 · ' + lt + '박스 ' + ld + '대기'
            : b.state === 'sent_split' ? '발송처리 끝 · ' + (lt ? lt + '박스 ' + ld + '대기' : '오늘 ' + b.n + '박스')
            : b.state === 'personal' ? (lt ? '개인결제창 · 오늘 ' + b.n + '박스 · ' + lt + '박스 ' + ld + '대기' : '개인결제창 · 주소 줄 ' + b.n)
            : b.state === 'unknown' ? b.n + '/? 주문 확인 중' + wait
            : b.state === 'pre' ? nm + ' 발주확인 전' + wait
            : b.state === 'ok' ? (b.unsure ? nm : nm + ' 매칭완료')
            : b.state === 'split' ? nm + wait
            : b.state === 'short' ? nm + wait + ' · ' + (b.m - b.n - lt) + '박스 모자람'
            : nm + wait + ' · ' + (b.n + lt - b.m) + '박스 초과';
        var tail = [b.ship_now ? '· 주문 오늘 발송처리' : '', b.unsure ? '· 확인 필요 ' + b.unsure : '', b.service ? '· 서비스 ' + b.service : '', b.normal && b.state !== 'allnormal' && b.state !== 'normal_later' && b.state !== 'normal_split' ? '· 일반발송 ' + b.normal + '건' : '', b.item_diff ? '· 품목 다름' : ''].filter(Boolean).join(' ');
        return tail ? main + ' ' + tail : main;
    }
    var MEMO_LB_T = { ok: '매칭완료', fail: '확인필요', unknown: '주문 확인 중' };
    function memoLbText(lb) { return lb.state === 'fail' ? MEMO_LB_T.fail : (lb.t || MEMO_LB_T[lb.state] || MEMO_LB_T.unknown); }
    /* 빨강 줄 한 줄의 까닭 = { id, kind 'indiv'|'line', text, tail(번호 끝 4자리) } — 번호 전체·이름·주소는 담지 않는다(사유 글 안 긴 숫자도 가림) */
    function memoWhy(r) {
        var b = r && r.badge; if (!b) return null;
        var line = b.kind === 'line', cells = (r && r.cells) || [];
        var buyer = r.checked && r.checked.buyer, dg = function (s) { return String(s == null ? '' : s).replace(/\D/g, ''); };
        var d = dg(r.kind === 'cash' ? (cells[10] || cells[1]) : (dg(buyer).length >= 8 ? buyer : r.key));
        var why = line ? String(b.why || '').replace(/\d{7,}/g, '…').slice(0, 60) : '';
        return { id: r.id, kind: line ? 'line' : 'indiv', text: line ? memoLbText(b) + (why ? ' · ' + why : '') : '입력삭제 ' + memoBadgeText(b), tail: d.length >= 4 ? d.slice(-4) : '' };
    }
    /* /api/order-memo 응답의 entries → { n 빨강 줄 수(배지 숫자) , list 까닭 줄(앞 max 줄 · 기본 30) } — 서버와 화면이 같은 함수로 센다 */
    function memoWhyList(entries, max) {
        var n = 0, list = [], cap = max == null ? 30 : max;
        (entries || []).forEach(function (e) { ((e && e.rows) || []).forEach(function (r) { if (!memoRowBad(r)) return; n++; if (list.length < cap) { var w = memoWhy(r); if (w) list.push(w); } }); });
        return { n: n, list: list };
    }
    /* ── 체험 예약 「번호 미입력」(옮긴 원본 ao-exp.js · #804 · #808) · today = KST YYYY-MM-DD ── */
    function expNoPhone(b, today) { return (b.source === 'place' || b.source === 'manual') && b.status === 'confirmed' && !(b.phone && String(b.phone).length >= 10) && (!b.visit_date || b.visit_date >= today); }
    /* ── 문의 관리 › 응대 현황 「아직 안 답함」(옮긴 원본 app.js rvAll · #1122 = 톡톡+상품문의+고객문의 · 문자 제외) ── */
    function inqOpen(d) {
        if (!d) return null;
        if (!d.channels) return d.all ? (Number(d.all.open) || 0) : null;
        var n = 0, ks = ['talk', 'qna', 'inquiry'];
        for (var i = 0; i < ks.length; i++) { var c = d.channels[ks[i]]; if (c) n += Number(c.open) || 0; }
        return n;
    }
    function kstToday(now) { return new Date((now == null ? Date.now() : now) + 9 * 3600e3).toISOString().slice(0, 10); }
    var api = { MEMO_BADGE_K: MEMO_BADGE_K, memoBadgeK: memoBadgeK, memoLineTone: memoLineTone, memoRowBad: memoRowBad, memoBadgeText: memoBadgeText, memoLbText: memoLbText, memoWhy: memoWhy, memoWhyList: memoWhyList, expNoPhone: expNoPhone, inqOpen: inqOpen, kstToday: kstToday };
    root.AKMToday = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
