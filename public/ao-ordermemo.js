// #850(대표 10/25 「직원이 회사폰 노트에 적던 발주 메모를 에이전트 오피스로 · 최대한 편리하게 · 글 쓰임 복잡하지 않게 · 디자인 · 무회귀」) — 발주 메모함 창
//   설계 = docs/850-order-memo-design.md · 시안 docs/850-mock-*.png · 서버 계약 = docs/850-api.md(워커2) — 서버 길은 아래 API 한 곳에만(계약이 바뀌면 여기만).
//   창 = 손님 연락 창과 같은 꼴(폰 = 전체 화면 · PC = 2단: 왼쪽 넣기 + 목록 / 오른쪽 「다음 발주에 들어갈 것」 = for-ship 글 그대로).
//   겹·뒤로가기 = ao-desk.js 기록(AkmAoDesk.hbPush/hbDrop · #677·#678) — 열린 순서대로 닫힘: 옵션 목록 → 정리 카드 → 미리보기 판 → 메모함.
//   흐름 = 손님 글 붙여 넣기 → [입력하기](preview · 저장 0) → 정리 결과 카드(칸마다 고침 · ↺ = 처음 정리한 값 · 빈칸 빨강+이유 · 손님께 물어볼 문자 초안) → [저장].
//   고친 것이 있는데 닫으면(× · 취소 · Esc · 뒤로가기) 「저장 안 하고 닫을까요?」 한 번.
//   목록 = 한 줄씩 [×] 지우기(되돌리기 6초) · 날짜 지정 줄 = 「10/30 발송 · 대기」 · 누르면 같은 카드로 고치기.
//   입구 = [+] 메뉴(ao-desk.js) · 최종발주 메모 칸 위 링크(final-order.js) · 문자 대화 [발주 메모로 보내기](AkmOrderMemo.fromText).
(function () {
    'use strict';
    try { const m = /[?&]om1193=(\d)/.exec(location.search); if (m) { if (m[1] === '0') localStorage.removeItem('om1193'); else localStorage.setItem('om1193', m[1]); } const t = localStorage.getItem('om1193'); if (t) document.documentElement.setAttribute('data-om1193', t); } catch (e) { /* #1193 시험 표식 = 주소 ?om1193=1(또는 2) 로 한 번 열면 이 기기에 남음 · ?om1193=0 = 끔 · 표식 없으면 아무것도 안 바뀜 */ }
    const $ = id => document.getElementById(id);
    const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const p2 = n => String(n).padStart(2, '0');
    const toast = (m, ms) => { if (typeof window.showToast === 'function') window.showToast(m, '', ms); };
    const sfx = k => { try { if (typeof window.akmSfxLine === 'function') window.akmSfxLine(k); } catch (_) { /* 소리가 안 돼도 화면은 그대로 */ } };
    const phoneW = () => window.matchMedia('(max-width: 720px)').matches;
    const kstNow = () => new Date(Date.now() + 9 * 3600e3);
    const todayStr = () => kstNow().toISOString().slice(0, 10);
    const WD = '일월화수목금토';
    const md = d => { const m = String(d || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? (+m[2]) + '/' + (+m[3]) : ''; };
    const mdw = d => { const m = String(d || '').match(/^(\d{4})-(\d{2})-(\d{2})/); if (!m) return ''; const dt = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])); return (+m[2]) + '/' + (+m[3]) + '(' + WD[dt.getUTCDay()] + ')'; };
    const hm = t => { if (!t) return ''; const d = new Date(new Date(t).getTime() + 9 * 3600e3); if (isNaN(d)) return ''; const s = p2(d.getUTCHours()) + ':' + p2(d.getUTCMinutes()); return d.toISOString().slice(0, 10) === todayStr() ? s : (d.getUTCMonth() + 1) + '/' + d.getUTCDate() + ' ' + s; };
    const digits = s => String(s || '').replace(/\D/g, '');
    const last4 = s => { const d = digits(s); return d.length >= 4 ? d.slice(-4) : ''; };
    // #850-c 전화번호 = 치는 대로 000-0000-0000(10자리 000-000-0000 · #808 체험 예약 fmtTel 과 같은 꼴) — 0으로 시작하는 11자리 이하 숫자만 · 주문번호(네이버 16자리 · 자사몰 YYYYMMDD-NNNNNNN · 쿠팡)는 그대로
    //   최종발주 메모 칸 대조는 숫자만 본다(invoice-v2 parseLines digits · matchKey) → 하이픈 꼴이어도 판정 무변화
    // 앞자리 = 02(서울 2자리) · 050x(안심번호 4자리 · 12자리까지) · 그 밖 3자리 · 뒤 = 7자리면 3-4 · 8자리면 4-4(보기만 · 숫자는 그대로)
    const telHead = d => d.startsWith('02') ? 2 : d.startsWith('050') ? 4 : 3;
    const telMax = d => d.startsWith('050') ? 12 : 11;
    const fmtTel = v => { let d = digits(v); d = d.slice(0, telMax(d)); const p = telHead(d), r = d.slice(p); if (!r) return d; if (r.length <= 4) return d.slice(0, p) + '-' + r; const m = r.length <= 7 ? 3 : 4; return d.slice(0, p) + '-' + r.slice(0, m) + '-' + r.slice(m); };
    // 한 줄 번호 칸 = 치는 대로 하이픈(카드 번호 칸 · #862 줄 입력판 번호 칸) · 커서 = 그 앞 숫자 개수 기준 · 여러 줄 입력 칸(om-raw)엔 안 씀(#857)
    const lineTel = v => { const d = digits(v); return d.startsWith('02') ? d : fmtTel(v); };   // #862 줄(메모 줄 번호) 꼴 — 02 는 숫자만
    function telLive(t) {
        if (!isPhoneish(t.value)) return;
        const fv = fmtTel(t.value); if (fv === t.value) return;
        const pos = t.selectionStart == null ? t.value.length : t.selectionStart, nd = digits(t.value.slice(0, pos)).length;
        t.value = fv; let cnt = 0, i = 0; while (i < fv.length && cnt < nd) { if (/[0-9]/.test(fv[i])) cnt++; i++; }
        try { t.setSelectionRange(i, i); } catch (er) { /* 그대로 */ }
    }
    const isPhoneish = v => { const s = String(v || '').trim(), d = digits(s); return !!d && d[0] === '0' && d.length <= telMax(d) && !/[A-Za-z가-힣]/.test(s) && !/^\d{8}-\d/.test(s); };
    const telShow = v => isPhoneish(v) && digits(v).length >= 9 ? fmtTel(v) : v;
    const lineView = s => String(s || '').split('\t').map(x => x.trim()).filter(Boolean).join(' ');   // 메모 칸 글 보기 = 칸 사이 한 칸(앞 빈 칸·넓은 탭 없이)
    const nextShip = () => { const d = kstNow(); d.setUTCDate(d.getUTCDate() + 1); if (d.getUTCDay() === 0) d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10); };   // 서버가 기준 발송일을 안 주면 = 내일(일요일 건너뜀)
    const toIso = s => { const t = String(s || '').trim(); if (!t) return null; let m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/); if (m) return `${m[1]}-${p2(+m[2])}-${p2(+m[3])}`; m = t.match(/(\d{1,2})\s*[\/.월-]\s*(\d{1,2})/); if (!m) return undefined; const now = kstNow(); let y = now.getUTCFullYear(); if (+m[1] < now.getUTCMonth() + 1 - 6) y++; return `${y}-${p2(+m[1])}-${p2(+m[2])}`; };   // undefined = 못 읽음
    const clone = o => JSON.parse(JSON.stringify(o));

    // ── 칸 정의 ─────────────────────────────────────────
    //   현금 13칸(최종발주 parseCash 순서 · 계약 1절) — 화면에 보이는 칸만 · need = 비면 빨강(서버 missing 과 같은 번호 3·4·5·6·8)
    const CASH_FIELDS = [
        { i: 4, label: '옵션정보', need: true, why: '품목을 골라 주세요', alias: '품목을 못 정했어요', kind: 'option' },   // alias = 서버 이유 글(같은 칸 이유로 묶음)
        { i: 5, label: '수량', need: true, why: '수량을 넣어 주세요', alias: '수량이 없어요', kind: 'qty' },
        { i: 3, label: '받는 분', need: true, why: '받는 분 성함이 없어요' },
        { i: 6, label: '받는 분 연락처', need: true, why: '받는 분 번호가 없어요', kind: 'tel' },
        { i: 8, label: '배송지', need: true, why: '주소가 없어요', kind: 'area' },
        { i: 10, label: '구매자 연락처', kind: 'tel' },
        { i: 9, label: '배송메세지', ph: '비우면 최종발주가 기본 문구로' },
        { i: 0, label: '보내는 분(선물)', hint: '「드림」 자동', more: true, kind: 'sender', ph: '예) 홍길동' },   // #862 힌트 = 최종발주 「보내는 분 이름(「드림」 자동)」과 같은 글자
        { i: 1, label: '보내는 분 연락처', more: true, kind: 'tel', ph: '비우면 구매자 번호' },   // #927 대신 주문 = 부탁한 분 번호(택배사 양식 B) · 비우면 서버가 K 로(checkCash #858)
        { i: 12, label: '보내는 분 주소', more: true },
    ];
    // #1153(대표 11/14) 입력삭제에 묶인 주소 줄 = 구매자 번호(K = 매칭 열쇠) 잠금 + 「택배 양식 구매자 연락처」(out_k_set · 비우면 입력삭제 번호로 나감) — 묶인 줄 고치기 카드에서만 보임
    const OUTK_F = { k: 'outk', label: '택배 양식 구매자 연락처', kind: 'outk', ph: '비우면 입력삭제 번호로 나가요' };
    const LINE_FIELDS = [
        { k: 'key', label: '번호', hint: '구매자 번호 · 주문번호', need: true, why: '번호가 없어요', kind: 'tel' },
        { k: 'note', label: '할 일', need: true, why: '무엇을 할지 못 읽었어요', ph: '예) S사이즈로 · 입력o삭제x · 보내는이 홍길동' },
        { k: 'plat', label: '판매처', kind: 'platform', need: true, cardOnly: true, why: '판매처를 골라 주세요' },   // #850-c 「모름」 없앰 · 빈칸은 카드 안에서만 셈(목록 알약은 서버 판정 그대로)
    ];
    // #850-c ⑤ 꼬리표 = 누르면 메모장에 틀 한 줄 + 번호 자리 선택(바로 번호만 치면 됨) · #850-f 「현금 손님」도 상태 없이 「현금 손님」 한 줄(대표 정정) · 단추는 누르는 순간만 깜빡(켜짐 상태 없음)
    //   틀 꼴 = 서버 규칙 줄(order-memo.js · invoice-v2 parseLines · sizeLines)이 그대로 읽는 「번호 + 지시」 꼴
    const TEL_PH = '000-0000-0000';
    const TAGS = [['cash', '주문입력', '현금 손님'],   // #895 칩 이름 = 주문입력(누르면 빈 주문 입력 카드 · 틀 글은 안 씀)
 ['indiv', '입력삭제', TEL_PH + ' 입력o삭제x'], ['size', '사이즈·과수', TEL_PH + ' S사이즈로'], ['cedit', '고객정보수정(날짜,보내는이,메모수정)', TEL_PH]];   // #1027(대표 11/5) 날짜 지정·보내는이·메모 수정 칩 뺌 → 고객정보수정 하나(손님 글이 만드는 날짜·보내는이·배송메모 줄·옛 줄은 종전 그대로 읽힘)
    // 틀 자리를 안 고친 채 [입력하기] = 막고 그 자리를 골라 줌
    const TPL_HOLES = [[TEL_PH, '번호를 넣어 주세요 — 000-0000-0000 자리에 손님 번호를 써 주세요'], [/(^|[^0-9])00일/, '발송 날짜를 넣어 주세요 — 00일 자리에 날짜를 써 주세요'], ['보내는이 홍길동', '보내는 분 이름을 넣어 주세요 — 홍길동 자리를 바꿔 주세요']];
    const PLATS = ['네이버', '쿠팡', '자사몰'];
    const RECENT_KEY = 'akm_om_recent_opts';
    const recentGet = () => { try { const a = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]'); return Array.isArray(a) ? a.filter(x => typeof x === 'string').slice(0, 5) : []; } catch (e) { return []; } };
    const recentPut = v => { if (!v) return; try { const a = [v].concat(recentGet().filter(x => x !== v)).slice(0, 5); localStorage.setItem(RECENT_KEY, JSON.stringify(a)); } catch (e) { /* 기억 못 해도 그대로 */ } };

    const OM = { el: null, tab: 'open', list: null, cleared: null, counts: null, err: '', loading: false, shipDate: '', catalog: null, raw: '', tags: new Set(), busy: false,
        card: null, opt: null, undo: null, undoT: 0, sel: new Set(), csel: new Set(), cq: '', cpage: 0, delBusy: false, ask: null, prevOpen: false, ship: null, lastFocus: null };

    // ── 서버(계약 = docs/850-api.md) ─────────────────────
    async function call(url, method, body) {
        const r = await fetch(url, { method: method || 'GET', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (localStorage.getItem('jwt_token') || '') }, body: body ? JSON.stringify(body) : undefined });
        const j = await r.json().catch(() => ({}));
        if (r.status === 401 && typeof window.akmSessionExpired === 'function') window.akmSessionExpired();
        return { status: r.status, ok: r.ok, body: j || {} };
    }
    const safe = p => p.catch(() => ({ ok: false, status: 0, body: {} }));
    const errText = (res, fb) => { const b = res && res.body; return (b && (b.error_text || b.message || (typeof b.error === 'string' && /[가-힣]/.test(b.error) ? b.error : ''))) || fb || '다시 시도해 주세요'; };
    const API = {
        list: st => safe(call('/api/order-memo?state=' + encodeURIComponent(st))),
        holidays: () => safe(call('/api/agent-office/shipping-holidays')),   // #1161 발송일 달력 = 발송 휴무일 흐리게(읽기만 · 발송휴무 달력과 같은 길)
        preview: body => safe(call('/api/order-memo/preview', 'POST', body)),
        previewGet: id => safe(call('/api/order-memo/preview/' + encodeURIComponent(id))),          // 2-1b 창구 정리 기다리기 { state: wait|done|fail }
        previewDel: id => safe(call('/api/order-memo/preview/' + encodeURIComponent(id), 'DELETE')), // done·fail 직후 · 취소 · 시간 넘김 = 손님 글을 서버에서 지움
        save: body => safe(call('/api/order-memo', 'POST', body)),
        update: (id, body) => safe(call('/api/order-memo/rows/' + encodeURIComponent(id), 'PUT', body)),
        remove: id => safe(call('/api/order-memo/rows/' + encodeURIComponent(id), 'DELETE')),
        restore: id => safe(call('/api/order-memo/restore/' + encodeURIComponent(id), 'POST')),
        normal: (id, orders) => safe(call('/api/order-memo/rows/' + encodeURIComponent(id) + '/normal', 'POST', { orders })),   // #970 입력삭제 줄 일반발송 주문
        addrOk: (id, body) => safe(call('/api/order-memo/rows/' + encodeURIComponent(id) + '/addr-ok', 'POST', body)),   // #880-b { raw } = 「이대로 둘게요」 남김 · { undo: true } = 지움 · raw ≠ 지금 주소 = 409
        pair: body => safe(call('/api/order-memo/pair', 'POST', body)),
        service: body => safe(call('/api/order-memo/service', 'POST', body)),   // #936 추가 매칭 판 「붙은 주소 줄」 서비스 켜고 끄기(#900 1-C 길 그대로)
        pairHint: key => safe(call('/api/order-memo/pair-hint?key=' + encodeURIComponent(key))),   // #894 F4 번호로 못 찾은 현금 줄 묶음 후보(읽기만 · 옛 서버 404 = 종전 화면)   // #874 저장된 현금(「!」) 줄 → 입력삭제 주소 줄 · { undo, rows } = 되돌리기
        forShip: date => safe(call('/api/order-memo/for-ship?date=' + encodeURIComponent(date))),
        catalog: () => safe(call('/api/invoice/catalog')),
        lookup: (key, plat, noWait) => safe(call('/api/order-memo/lookup?key=' + encodeURIComponent(key) + '&plat=' + encodeURIComponent(plat || '') + (noWait ? '&wait=0' : ''))),   // #1286 noWait = 0건이어도 즉시 조회를 안 기다림(쿠팡 줄)   // #850-c 판매처 확인(계약 §7 · 읽기만)
    };
    // 서버 줄(계약 1절) → 화면 줄 — 칸은 그대로 두고 빠진 것만 채움
    // #936 메모 줄 badge = 서버가 센 입력삭제 매칭 미리보기(옛 서버 = null)
    function normRow(r, entry) {
        if (!r) return null;
        const o = { id: r.id != null ? r.id : null, kind: r.kind === 'cash' ? 'cash' : 'line', ship_date: r.ship_date ? String(r.ship_date).slice(0, 10) : null,
            sure: r.sure === true, check_why: Array.isArray(r.check_why) ? r.check_why.map(String) : (r.check_why ? [String(r.check_why)] : []), src: r.src || '',
            stale: r.stale === true, indiv: r.indiv === true, state: r.state || 'open', used_on: r.used_on ? String(r.used_on).slice(0, 10) : null, cleared_at: r.cleared_at || '', entry: entry || {},
            addr_ok: r.addr_ok && typeof r.addr_ok === 'object' ? r.addr_ok : ('addr_ok' in r ? null : undefined) };   // #880-b 주소 「이대로 둘게요」 서버 기록 · undefined = 옛 서버(화면 기억 AKEPT 로)
        if (o.kind === 'cash') { o.cells = Array.from({ length: 13 }, (_, i) => (Array.isArray(r.cells) && r.cells[i] != null ? String(r.cells[i]) : '')); o.missing = Array.isArray(r.missing) ? r.missing.map(Number) : []; o.service = r.service === true; o.exp_site = r.exp_site === true; o.split_done = /^\d{4}-\d{2}-\d{2}$/.test(String(r.split_done || '')) ? String(r.split_done) : null;   /* #1186 서버가 내려준 「발송처리 끝」 표식을 옮김(종전 = 안 옮겨 알약·lostOf 가 한 번도 안 탐) */ o.pair_orig = r.pair_orig && typeof r.pair_orig === 'object' ? r.pair_orig : null; o.out_b = r.out_b ? String(r.out_b) : null; o.out_k = r.out_k ? String(r.out_k) : null; o.out_k_set = r.out_k_set ? String(r.out_k_set) : null; }   /* #1146 택배 양식에 나갈 B·K(서버 · 없으면 줄 값) */   // #949 붙기 전 번호 · #900 1-C 서비스 줄(현금 꼴 「!」 · 입력삭제 대조 밖)
        else { o.badge = r.badge && typeof r.badge === 'object' ? r.badge : null; o.boxes = Array.isArray(r.boxes) && r.boxes.length ? r.boxes : null; o.key = r.key || ''; o.note = r.note || ''; o.plat = r.plat || ''; o._key0 = digits(o.key); o._plat0 = o.plat;   /* #1186 받아 온 때의 번호·판매처(안 바뀌었으면 lkCheck 가 split_sent·pno·ship_memo 보존) */ o.line = r.line || [o.ship_date ? md(o.ship_date) : '', o.key, o.note, o.plat].join('\t'); o.checked = r.checked || null; }
        return o;
    }
    const outRow = r => Object.assign(r.kind === 'cash' ? Object.assign({ kind: 'cash', ship_date: r.ship_date || null, cells: r.cells.slice(), indiv: !!r.indiv }, r.pair_orig ? { pair_orig: r.pair_orig } : (r._ik != null && digits(r._ik0) ? { pair_orig: { a: r.cells[0] || '', b: r._ib0 || '', k: r._ik0, d: r.ship_date || null } } : {}), r.service ? { service: true } : {}, r.exp_site ? { exp_site: true } : {}, !r.service && (r._indOff || r._noIndiv) ? { no_indiv: true } : {}) : Object.assign({ kind: 'line', ship_date: r.ship_date || null, key: r.key, note: r.note, plat: r.plat, line: r.line, checked: r.checked || null }, Array.isArray(r.boxes) && r.boxes.length ? { boxes: r.boxes } : {}), r.src ? { src: r.src } : {});   // #1021 박스별 줄 = boxes   // 미리보기에서 받은 src·line 을 그대로(출처 보존 · 고쳤으면 서버가 다시 만듦 · 계약 §6)
    const putBody = r => r.kind === 'cash' ? Object.assign({ cells: r.cells.slice(), ship_date: r.ship_date || null }, r._svcTouched ? { service: !!r.service } : {}, r._expTouched ? { exp_site: !!r.exp_site } : {}) : Object.assign({ key: r.key, note: r.note, plat: r.plat, ship_date: r.ship_date || null }, r._lk && r._lk.state === 'done' ? { checked: r.checked || null } : {}, r._bxTouched ? { boxes: Array.isArray(r.boxes) && r.boxes.length ? r.boxes : null } : {}, r._bxTouched && r.checked && r.checked.pno ? { checked: r.checked } : {});   // #1021 박스별 판을 만졌을 때만 boxes(null = 지움) · 고른 주문 pno 는 찾기 상태와 무관하게   // 찾기가 끝난 줄만 확인 표시를 보냄(못 찾았으면 null = 지움 · 아직이면 안 보냄 = 서버가 번호·판매처 바뀌면 비움)

    // ── 줄 판정(화면 표시) ────────────────────────────────
    const valOf = (r, f) => r.kind === 'cash' ? (r.cells[f.i] || '') : (r[f.k] || '');
    // #850-c 새로 더한 빈 줄(_new)은 손대기 전엔 빨간 글·빈칸 셈 없음(저장 때 그냥 버림) — 대표 「+ 메모 줄을 확인 단추로 착각」
    const blanksOf = (r, inCard) => r._new || r._ce ? [] : (r.kind === 'cash' ? CASH_FIELDS : LINE_FIELDS).filter(f => f.need && (inCard || !f.cardOnly) && !String(valOf(r, f)).trim());
    const isLater = r => !!(r.ship_date && OM.shipDate && r.ship_date > OM.shipDate);
    const isPast = r => !!(r && (r.kind === 'cash' || (isBoxRow(r) && Array.isArray(r.boxes) && r.boxes.length > 0)) && r.state === 'open' && r.ship_date && OM.shipDate && r.ship_date < OM.shipDate);   /* #1186 지난 날짜 현금·주소 줄 = 서버 for-ship 이 「지난 날짜예요」로 빼는 줄(order-memo.js pickForShip) — 종전엔 「다음 발주」로 보였다 */
    const isCheck = r => !r.sure || blanksOf(r).length > 0;
    const whyOf = r => r.check_why.length ? r.check_why.join(' · ') : blanksOf(r).map(f => f.why).join(' · ');
    // 카드 안 줄 머리 이유 = 칸 아래 빨간 글과 겹치지 않는 것만(「주소가 없어요」는 배송지 칸 아래에 이미 있음)
    const nk = s => String(s || '').replace(/[s·]/g, '');
    const fieldWhy = (r, f) => (r.check_why || []).find(w => nk(w).includes(nk(f.why)) || (f.alias && nk(w).includes(nk(f.alias)))) || f.why;   // 서버 이유가 그 칸을 말하면 그 글(「주소가 없어요 · 『어머니댁』만 적혀 있어요」)을 칸 아래에
    const whyExtra = r => { const own = (r.kind === 'cash' ? CASH_FIELDS : LINE_FIELDS).filter(f => f.why).flatMap(f => [f.why, f.alias].filter(Boolean)).map(w => w.replace(/[\s·]/g, '')); return r.check_why.filter(w => { const k = String(w).replace(/[\s·]/g, ''); return !own.some(o => k.includes(o) || o.includes(k)); }); };
    function pillOf(r) {
        if (isCheck(r)) return { k: 'check', t: (r.stale ? '오래된 ' : '') + (blanksOf(r).length ? '빈칸 ' + blanksOf(r).length : '확인') };   // stale = 7일 넘게 안 고친 확인 줄(설정 unsure_days 넘으면 · 대표 10/28 30→10일 서버가 지움)
        if (isLater(r)) return { k: 'later', t: md(r.ship_date) + ' 발송 · 대기' };
        if (isPast(r)) return { k: 'past', t: '지난 날짜 · 안 들어감' };   /* #1186 */
        // #1020(대표 11/5) 날짜 줄 = 발송일 기준 · 「11/5 발송」 줄이 11/4 발주에서 보류(used_on 11/4)돼도 「11/4 발주에 넣음」(나갔다는 뜻으로 읽힘) 대신
        //   발송일 == 다음 발주 = 「오늘 발송」 · 발송일이 넣은 날보다 뒤 = 종전 「M/D 발송 · 대기」 · 「발주에 넣음」 = 발송일 없거나 발송일 ≤ 넣은 날일 때만
        if (r.ship_date && OM.shipDate && r.ship_date === OM.shipDate) return { k: 'today', t: '오늘 발송' };
        if (r.ship_date && r.used_on && r.ship_date > r.used_on && OM.shipDate && r.ship_date >= OM.shipDate) return { k: 'later', t: md(r.ship_date) + ' 발송 · 대기' };
        // #873 다음 발주에 들어갈 줄 = 머리 줄과 같은 날짜 글 하나(「내일」은 자정 넘으면 틀림 · 그 발주를 미리 열어 used_on 이 찍혀도 같은 글)
        //   used_on 이 다음 발주와 다른 날 = 지난 발주에 넣고 안 비운 줄 → 그날 표시(for-ship 은 used_on 을 안 봐서 다음 발주에도 들어감)
        if (r.used_on && r.used_on !== OM.shipDate) return { k: 'used', t: md(r.used_on) + ' 발주에 넣음' };
        return { k: 'next', t: OM.shipDate ? mdw(OM.shipDate) + ' 발주' : '다음 발주' };
    }
    const senderShow = v => String(v || '').replace(/[!！]/g, '').replace(/\s+/g, ' ').trim();   // #863 「!」 어디든(서버가 맨 뒤에 붙임) 떼고 보임
    const senderTelSame = r => !!digits(r.cells[1]) && digits(r.cells[1]) === digits(r.cells[10]);   // #927 보내는사람연락처(B) = 구매자연락처(K) → 따로 넣은 번호 아님
    const senderTelOwn = r => !!digits(r.cells[1]) && !senderTelSame(r);
    // #862 보내는 분 이름만 치면 「○○ 드림」 — 서버 cashSender(order-memo.js) · 최종발주 IvtSender(「이름 드림」) 와 같은 판정(이미 드림·올림 · 제주아꼼이네 · 「○○(제주아꼼이네)」 는 그대로)
    const senderDrim = v => { const n = senderShow(v); return !n || /(?:드림|올림)$|제주아꼼이네\)?$/.test(n) ? n : n + ' 드림'; };
    const nameOf = r => r.kind === 'cash' ? (r.cells[3] || '') : '';
    // #1146(대표 11/14 「입력삭제는 우리가 입력한 정보로」) 입력삭제에 묶인 주소 줄 = 택배 양식엔 처음 넣은 보내는 분 번호·구매자 연락처(서버 out_b·out_k · 저장된 목록 값 기준) · 지금 줄 값과 같으면 안 보임 · 표시만
    const outSaved = r => (r && r.id != null && (OM.list || []).find(y => String(y.id) === String(r.id))) || r;
    const outNote = r => { const x = outSaved(r); if (!x || x.kind !== 'cash' || !x.indiv || x.service) return ''; const b = String(x.out_b || ''), k = String(x.out_k || ''), cb = digits(x.cells[1]) || digits(x.cells[10]), ck = digits(x.cells[10]); const t = [digits(b) && digits(b) !== cb ? `보내는 분 번호 ${b}` : '', digits(k) && digits(k) !== ck ? `구매자 연락처 ${k}` : ''].filter(Boolean).join(' · '); return t ? `택배 양식에는 ${t} 로 나가요` : ''; };   /* #1150 줄 값과 다른 칸만 적음(#1149 = 같으면 out_b·out_k 가 null 로 옴) */
    const numOf = r => r.kind === 'cash' ? (r.cells[6] || r.cells[10]) : r.key;
    const shortOpt = s => String(s || '').replace(/\s*\/\s*상품 및 과수:\s*/, ' · ');
    // #1460(대표 12/19 「수량 화면 좀 다르게 · 눈에 튀게」) 현금 줄 수량 2박스 이상 = 줄 머리 알약 + 고치기 판 수량 칸 색(2~4 호박 · 5 이상 빨강) · 화면만(저장값·판정 무관)
    const qtyCls = n => { n = parseInt(n, 10) || 0; return n >= 5 ? ' q5' : n >= 2 ? ' q2' : ''; };
    const qtyPill = r => { if (!r || r.kind !== 'cash') return ''; const q = qtyCls(r.cells && r.cells[5]); return q ? `<span class="om-pill k-qty${q}">${esc(String(parseInt(r.cells[5], 10)))}박스</span>` : ''; };   /* 목록 줄 머리(이름 옆) · 아래 글 줄은 말줄임이라 수량이 잘림 */
    const previewOf = r => r.kind === 'cash' ? [shortOpt(r.cells[4]), r.cells[5] ? r.cells[5] + '박스' : '', r.cells[8]].filter(Boolean).join(' · ') : lineView(r.line);

    // ── 창 틀 ─────────────────────────────────────────
    const ICON_CLIP = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="8" y="3" width="8" height="4" rx="1.2"/><path d="M8 5H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2"/><path d="M8.5 12h7M8.5 16h4.5"/></svg>';
    const ICON_X = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
    const ICON_UNDO = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9h11a5 5 0 0 1 0 10h-3"/><path d="M8 5L4 9l4 4"/></svg>';
    const ICON_LOCK = '<svg class="om-lock-i" viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>';   /* #1153 묶인 구매자 번호 */
    const ICON_DOWN ='<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';
    function mount() {
        if (OM.el && OM.el.isConnected) return OM.el;
        const root = document.body;   // body 바로 아래 — 최종발주 겹(z 960) 위에서도 열리게 · 색 토큰은 ao-ordermemo.css 가 한 벌 둔다
        const sec = document.createElement('section');
        sec.className = 'om-modal'; sec.id = 'desk-om'; sec.setAttribute('role', 'dialog'); sec.setAttribute('aria-modal', 'true'); sec.setAttribute('aria-labelledby', 'om-title'); sec.hidden = true;
        sec.innerHTML = `
          <div class="om-win">
            <header class="om-head">
              <button type="button" class="om-back" id="om-close" aria-label="발주 메모함 닫기"><span aria-hidden="true">‹</span><em>닫기</em></button>
              <h2 id="om-title">발주 메모함</h2>
              <span class="om-hpill" id="om-hpill" hidden></span>
            </header>
            <div class="om-cols">
              <div class="om-left">
                <form class="om-in" id="om-in" autocomplete="off">
                  <div class="om-in-h"><i class="om-in-ic">${ICON_CLIP}</i><div><b>손님 글을 그대로 붙여 넣어요</b><span>이름·번호·주소·품목이 섞여 있어도 돼요 · 칸 나누기는 이쪽에서</span></div></div>
                  <div class="om-in-paper">
                    <label class="om-sr" for="om-raw">손님 글 · 메모</label>
                    <textarea id="om-raw" class="has-xs" rows="4" maxlength="4000" spellcheck="false"></textarea>
                    <div class="om-in-mirror" id="om-raw-mirror" aria-hidden="true"></div>
                    <div class="om-in-xs" id="om-raw-xs"></div>
                    <button type="button" class="om-in-clear" id="om-raw-clear" aria-label="글 지우기" hidden>${ICON_X}</button>
                  </div>
                  <div class="om-tags" role="group" aria-label="빠른 꼬리표(안 눌러도 글에서 읽어요)">${TAGS.map(t => `<button type="button" class="om-tag" data-tag="${t[0]}">${t[1]}</button>`).join('')}</div>
                  <div class="om-tp" id="om-tp" role="group" aria-labelledby="om-tp-t" hidden>
                    <div class="om-tp-h"><b id="om-tp-t">입력삭제</b><span class="om-tp-s" id="om-tp-s"></span><button type="button" class="om-btn icon om-tp-x" id="om-tp-x" aria-label="줄 입력 닫기">${ICON_X}</button></div>
                    <div class="om-tp-row">
                      <input id="om-tp-tel" class="om-tp-tel" type="tel" inputmode="tel" autocomplete="off" maxlength="16" placeholder="010-1234-5678" aria-label="손님 번호(구매자 번호)">
                      <div class="om-tp-k" id="om-tp-k"></div>
                      <button type="button" class="om-btn primary om-tp-go" id="om-tp-go">넣기</button>
                    </div>
                    <div class="om-sm" id="om-sm" hidden></div>
                    <p class="om-tp-note" id="om-tp-note" role="status"></p>
                  </div>
                  <div class="om-in-acts">
                    <button type="submit" class="om-btn primary" id="om-go" disabled>입력하기</button>
                  </div>
                  <p class="om-in-note" id="om-in-note" role="status"></p><button type="button" class="om-link om-in-undo" id="om-raw-undo" hidden>지운 줄 되돌리기</button>
                </form>
                <div class="om-nexth" id="om-nexth"><b>다음 발주에 들어갈 것</b><span id="om-next-d"></span></div>
                <div class="om-tabs" role="tablist" aria-label="메모 목록">
                  <button type="button" class="om-tabb" role="tab" data-tab="open" aria-selected="true">지금 메모 <b id="om-n-open"></b></button>
                  <button type="button" class="om-tabb" role="tab" data-tab="cleared" aria-selected="false" id="om-tab-clr">비운 것</button>
                </div>
                <p class="om-sum" id="om-sum" role="status"></p>
                <div class="om-cash-q om-clr-q" id="om-clr-qw" hidden><label class="om-sr" for="om-clr-q">비운 것 찾기</label><input type="search" id="om-clr-q" autocomplete="off" spellcheck="false" placeholder="찾기 · 이름·번호 끝자리·주소·품목"></div>
                <div class="om-selbar" id="om-selbar" hidden><label class="om-selall"><input type="checkbox" id="om-selall">전체 선택</label><span class="om-seln" id="om-seln" role="status"></span><button type="button" class="om-btn sm om-del" id="om-ldel" disabled>삭제</button></div>
                <ul class="om-list" id="om-list" aria-live="polite"></ul>
                <p class="om-mnote" id="om-mnote" hidden>뒤 날짜 줄은 최종발주가 「오늘 안 나감」으로 빼요 · 확인 줄은 고친 뒤 들어가요</p>
              </div>
              <aside class="om-prev" id="om-prev" aria-labelledby="om-prev-t">
                <div class="om-prev-h"><b id="om-prev-t">현금 줄</b><span id="om-prev-d"></span><button type="button" class="om-btn sm om-prev-x" id="om-prev-x">닫기</button></div>
                <div class="om-prev-b" id="om-prev-b">
                  <section class="om-cash" id="om-cash" aria-label="현금 줄 표">
                    <div class="om-cash-q"><label class="om-sr" for="om-cash-q">현금 줄 찾기</label><input type="search" id="om-cash-q" autocomplete="off" spellcheck="false" placeholder="찾기 · 이름·번호 끝자리·주소·품목"></div>
                    <div class="om-selbar om-cselbar" id="om-cselbar" hidden><label class="om-selall"><input type="checkbox" id="om-cselall" data-csall="1">전체 선택</label><span class="om-seln" id="om-cseln" role="status"></span><button type="button" class="om-btn sm om-cneed" id="om-cneed" aria-pressed="false" hidden></button></div>
                    <p class="om-cafail" id="om-cafail" role="status" hidden></p>
                    <div class="om-ctw" id="om-ctw" aria-live="polite"></div>
                    <p class="om-prev-held" id="om-cheld" hidden></p>
                  </section>
                </div>
              </aside>
            </div>
            <footer class="om-foot" id="om-foot">
              <button type="button" class="om-btn" id="om-prev-open">현금 줄</button>
              <button type="button" class="om-btn om-del" id="om-del" disabled>현금 줄 삭제</button>
            </footer>
            <div class="om-undo" id="om-undo" role="status" hidden><span id="om-undo-t"></span><button type="button" class="om-btn sm" id="om-undo-b">되돌리기</button></div>
          </div>
          <div class="om-ask-back" id="om-ask-back" hidden></div>
          <div class="om-ask" id="om-ask" role="alertdialog" aria-modal="true" aria-labelledby="om-ask-h" aria-describedby="om-ask-s" hidden>
            <b id="om-ask-h"></b><p id="om-ask-s"></p>
            <div class="om-ask-acts"><button type="button" class="om-btn" id="om-ask-no">취소</button><button type="button" class="om-btn" id="om-ask-mid" hidden>줄만 지우기</button><button type="button" class="om-btn danger" id="om-ask-yes">삭제</button></div>
          </div>
          <div class="om-card-back" id="om-card-back" hidden></div>
          <section class="om-card" id="om-card" role="dialog" aria-modal="true" aria-labelledby="om-card-t" hidden></section>
          <div class="om-optpop" id="om-optpop" role="dialog" aria-modal="true" aria-label="옵션정보 고르기" hidden>
            <div class="om-optpop-h"><label class="om-sr" for="om-opt-q">품목 찾기</label><input type="search" id="om-opt-q" autocomplete="off" placeholder="품목 찾기 · 예) 타이벡 5kg" role="combobox" aria-expanded="true" aria-controls="om-opt-list" aria-autocomplete="list"><button type="button" class="om-btn sm" id="om-opt-x">닫기</button></div>
            <ul class="om-opt-list" id="om-opt-list" role="listbox" aria-label="옵션정보"></ul>
          </div>`;
        root.appendChild(sec);
        OM.el = sec;
        bind();
        inNote('');
        return sec;
    }

    function bind() {
        const raw = $('om-raw');
        $('om-close').addEventListener('click', () => close(true));
        raw.addEventListener('input', e => { telMark(raw, e); OM.raw = raw.value; if (!raw.value.trim()) OM.smsSrc = null; xUndoHide(); inState(); });   // #852 칸이 비면 문자 출처도 끊음
        ['keyup', 'click', 'pointerup'].forEach(k => raw.addEventListener(k, () => telLeave(raw)));   // #857 줄을 떠나면(다른 줄로 커서) 그 줄 번호 정리
        raw.addEventListener('blur', () => telLeave(raw, true));   // #857 칸 밖으로 나가면
        raw.addEventListener('compositionstart', () => { OM.telComp = true; });
        raw.addEventListener('compositionend', () => { OM.telComp = false; });
        raw.addEventListener('scroll', xLayout, { passive: true });
        if (window.ResizeObserver) new ResizeObserver(() => xLayout()).observe(raw);
        $('om-raw-xs').addEventListener('click', e => { const b = e.target.closest('.om-in-x'); if (b) xDel(Number(b.dataset.ln)); });
        $('om-raw-undo').addEventListener('click', xUndo);
        raw.addEventListener('keydown', e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); if (!$('om-go').disabled) runPreview(); } });
        $('om-raw-clear').addEventListener('click', () => { OM.telLn = null; raw.value = ''; OM.raw = ''; OM.tags.clear(); OM.smsSrc = null; syncTags(); inState(); inNote(''); raw.focus(); });
        $('om-in').addEventListener('submit', e => { e.preventDefault(); runPreview(); });
        OM.el.querySelector('.om-tags').addEventListener('click', e => {
            const b = e.target.closest('.om-tag'); if (!b) return;
            const k = b.dataset.tag, tpl = (TAGS.find(t => t[0] === k) || [])[2];
            b.classList.remove('flash'); void b.offsetWidth; b.classList.add('flash'); setTimeout(() => b.classList.remove('flash'), 320);   // 누른 순간만 표시
            if (k === 'cash') { tpClose(false); cashCard(); return; }   // #853 현금 손님 = 바로 빈 현금 카드
            if (tpl) tpOpen(k);   // #862 틀을 칸에 넣지 않고 아래 줄 입력판(번호 칸 + 꼬리표 칸)
        });
        $('om-tp-x').addEventListener('click', () => tpClose(true));
        $('om-tp-go').addEventListener('click', tpGo);
        const tp = $('om-tp');
        tp.addEventListener('input', e => { const sm = OM.tp && OM.tp.k === 'smemo'; if (e.target.id === 'om-tp-tel' && !e.isComposing && !sm) telLive(e.target); if (e.target.closest('.om-tp-row')) tpNote(''); if (sm && e.target.id === 'om-tp-tel') smReset(); if (e.target.id === 'om-sm-t' && OM.sm) OM.sm.text = e.target.value; });   // #955 메모 수정 번호 칸 = 치는 중 안 바꿈(#857 · [주문 찾기] 때 한 번)
        $('om-sm').addEventListener('click', e => { const b = e.target.closest('[data-smact]'); if (!b) return; if (b.dataset.smact === 'save') smSave(); else if (b.dataset.smact === 'close') tpClose(true); });
        $('om-sm').addEventListener('change', e => { if (e.target.name !== 'om-sm-o' || !OM.sm) return; OM.sm.pick = Number(e.target.value); const ex = smExisting(OM.sm.matches[OM.sm.pick]); if (!String(OM.sm.text || '').trim()) OM.sm.text = ex ? ex.checked.ship_memo : ''; tpNote(''); smDraw(); });
        tp.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing && (e.target.id === 'om-tp-tel' || e.target.id === 'om-tp-name' || e.target.id === 'om-tp-gw')) { e.preventDefault(); tpGo(); } });
        tp.addEventListener('change', e => { if (e.target.id === 'om-tp-date') { tpNote(''); if (!$('om-tp-tel').value.trim()) $('om-tp-tel').focus({ preventScroll: true }); else $('om-tp-go').focus({ preventScroll: true }); } });
        tp.addEventListener('click', e => { const q = e.target.closest('[data-tpask]'); if (q) { const f = OM.tpAsk; if (f) f(q.dataset.tpask === 'yes'); else tpNote(''); return; } });   // #1061 ② 되묻기 [그래도 넣기]·[취소]
        tp.addEventListener('click', e => { const b = e.target.closest('[data-tpsz]'); if (!b || !OM.tp) return; OM.tp.sz = b.dataset.tpsz; tp.querySelectorAll('[data-tpsz]').forEach(x => x.setAttribute('aria-checked', x === b ? 'true' : 'false')); const g = $('om-tp-gw'); if (g) g.value = ''; tpNote(''); });   // #882 사이즈 고르면 과수 칸 비움(둘 중 하나)
        tp.addEventListener('input', e => { if (e.target.id !== 'om-tp-gw' || !OM.tp || !e.target.value.trim() || !OM.tp.sz) return; OM.tp.sz = null; tp.querySelectorAll('[data-tpsz]').forEach(x => x.setAttribute('aria-checked', 'false')); });   // #882 과수 치면 사이즈 단추 풂(칸 값은 안 바꿈 · #857)
        OM.el.querySelector('.om-tabs').addEventListener('click', e => { const b = e.target.closest('.om-tabb'); if (!b || b.dataset.tab === OM.tab) return; OM.tab = b.dataset.tab; syncTabs(); load(); });
        $('om-list').addEventListener('click', onList);
        $('om-prev-open').addEventListener('click', () => prevShow(true));
        $('om-prev-x').addEventListener('click', () => prevShow(false, true));
        $('om-list').addEventListener('change', e => { const c = e.target.closest('input[data-act="pick"]'); if (!c) return; const li = c.closest('.om-item'); if (!li) return; if (c.checked) OM.sel.add(String(li.dataset.id)); else OM.sel.delete(String(li.dataset.id)); li.classList.toggle('picked', c.checked); selSync(); });
        $('om-selall').addEventListener('change', e => { const all = memoRows().map(r => String(r.id)); OM.sel = new Set(e.target.checked ? all : []); renderList(); });   // #878 왼쪽 = 메모 줄만
        $('om-ldel').addEventListener('click', () => askDel(memoRows().filter(r => OM.sel.has(String(r.id))), $('om-ldel')));
        $('om-del').addEventListener('click', () => askDel(cashPicked(), $('om-del')));   // #878 맨 아래 [삭제] = 오른쪽 현금 줄 고른 것(찾기에 보이는 것만)
        $('om-ctw').addEventListener('click', onCash);
        const csAll = e => { cashPage(byRank(cashShown())).forEach(r => { const id = String(r.id); if (e.target.checked) OM.csel.add(id); else OM.csel.delete(id); }); renderCash(); };   // 찾은 줄 기준(머리 칸·폰 줄 같은 일)
        $('om-ctw').addEventListener('change', e => { if (e.target.dataset.csall) { csAll(e); return; } const c = e.target.closest('input[data-act="pick"]'); if (!c) return; const tr = c.closest('tr[data-id]'); if (!tr) return; if (c.checked) OM.csel.add(String(tr.dataset.id)); else OM.csel.delete(String(tr.dataset.id)); tr.classList.toggle('picked', c.checked); cselSync(); });
        $('om-cselall').addEventListener('change', csAll);
        $('om-cash-q').addEventListener('input', e => { OM.cq = e.target.value; OM.cpage = 0; renderCash(); });
        $('om-clr-q').addEventListener('input', e => { OM.clq = e.target.value; renderList(); });   // #903 비운 것 찾기(목록만 다시 그림 · 칸 초점 그대로)
        $('om-cneed').addEventListener('click', () => { OM.cneed = !OM.cneed; OM.cpage = 0; renderCash(); if (OM.cneed) aseqStart(); else OM.aseq = null; });   // #880-b 주소 확인 필요 줄만 보기 + 첫 줄 카드부터 이어서 ↔ 모두
        $('om-ask-no').addEventListener('click', () => askClose(true));
        $('om-ask-back').addEventListener('click', () => askClose(true));
        $('om-ask-yes').addEventListener('click', askYes);
        $('om-ask-mid').addEventListener('click', askMid);   // #935 입력삭제 줄만 지우기(주소 줄은 「풀림」으로 남김)
        $('om-ask').addEventListener('keydown', e => { if (e.key !== 'Tab') return; const a = $('om-ask-no'), b = $('om-ask-yes'); if (e.shiftKey && document.activeElement === a) { e.preventDefault(); b.focus(); } else if (!e.shiftKey && document.activeElement === b) { e.preventDefault(); a.focus(); } });   // 초점은 두 단추 안에서만
        $('om-undo-b').addEventListener('click', undoRun);
        $('om-card-back').addEventListener('click', () => cardClose());
        $('om-opt-q').addEventListener('input', () => optRender());
        $('om-opt-q').addEventListener('keydown', optKey);
        $('om-opt-x').addEventListener('click', () => optClose(true));
        $('om-opt-list').addEventListener('click', e => { const li = e.target.closest('[data-v]'); if (li) optPick(li.dataset.v); });
        // Esc 는 문서 전체에서(먼저) 받는다 — 초점이 창 밖(문자 대화의 [발주 메모로] 등)에 있어도 이 창이 떠 있으면 이 창부터 닫힘(뒤 화면으로 새지 않게)
        document.addEventListener('keydown', e => {
            if (e.key !== 'Escape' || !OM.el || OM.el.hidden || e.isComposing) return;
            e.stopPropagation(); e.preventDefault();
            if (OM.ask) { askClose(true); return; }   // #878 삭제 확인 창 = 취소
            if (e.target && e.target.id === 'om-cash-q' && e.target.value) { e.target.value = ''; OM.cq = ''; OM.cpage = 0; renderCash(); return; }
            if (e.target && e.target.id === 'om-clr-q' && e.target.value) { e.target.value = ''; OM.clq = ''; renderList(); return; }   // #903 같은 꼴   // #878 찾기 칸 Esc = 값만 비움(메모함 안 닫힘)
            if ($('om-callog')) { $('om-callog').remove(); return; }   // #1166 기록 판
            if (CAL.inp) { calClose(true); return; }   // #1161 발송일 달력 = 달력만 닫힘
            if (OM.opt) { optClose(true); return; }
            if (OM.card) { cardClose(); return; }   // #1290 ② 묻는 판(ceAsk) = cardClose 가 그 판만 닫음
            if (OM.tp) { tpClose(true); return; }   // #862 줄 입력판
            if (OM.prevOpen) { prevShow(false, true); return; }
            close(true);
        }, true);
    }
    // 기록(뒤로가기) — 평소 = ao-desk.js 의 겹 기록(AkmAoDesk.hbPush/hbDrop) · 최종발주 화면 위에서 열면(그 화면은 popstate 한 번에 닫힘 · ao-desk 기록도 멈춤)
    //   이 창만의 칸을 쌓고, 그 칸의 뒤로가기는 여기서 먼저 받아 최종발주 쪽으로 안 넘긴다(이 파일이 final-order.js 보다 먼저 불려 듣는 순서가 앞)
    const A = () => window.AkmAoDesk || {};
    //   #1148(대표 11/14 「메모 고치기에서 뒤로가기 누르면 꺼짐」) 칸 쌓기·되돌리기 = ao-desk hbSync 꼴 한 곳(ownSync) — 되돌리기(history.go · 비동기)가 끝나기 전에 새 칸을 쌓으면
    //   (판 → 줄 카드 = 판 칸 되돌림 + 줄 카드 칸 쌓기) 되돌림이 새 칸 기준으로 걸려 기록이 한 칸 모자람 → 뒤로가기 한 번에 줄 카드·판·메모함이 다 닫혔다 · 이제 되돌림이 끝난 뒤(popstate) 모자란 칸을 쌓는다
    const OWN = { on: false, stack: [], skip: 0, mt: 0 };
    const ownDepth = () => { try { return (history.state && history.state.omOwn) | 0; } catch (e) { return 0; } };
    function ownSync() {
        if (!OWN.on || OWN.skip) return;
        const d = ownDepth(), want = OWN.stack.length;
        try {
            if (d > want) { OWN.skip = 1; clearTimeout(OWN.mt); OWN.mt = setTimeout(() => { OWN.skip = 0; try { if (OWN.on && ownDepth() > OWN.stack.length) history.replaceState(Object.assign({}, history.state || {}, { omOwn: OWN.stack.length }), ''); } catch (er) { /* 그대로 */ } ownSync(); }, 700); history.go(want - d); }   /* go 는 몇 칸이든 popstate 한 번 · 답이 없으면 700ms 뒤 풂 */
            else for (let i = d; i < want; i++) history.pushState(Object.assign({}, history.state || {}, { omOwn: i + 1 }), '');
        } catch (e) { OWN.skip = 0; }
    }
    function hbPush(k, fn) {
        if (OWN.on) { if (OWN.stack.some(e => e.k === k)) return; OWN.stack.push({ k, fn }); ownSync(); return; }   // 기록 못 쌓아도 단추로 닫힘
        const a = A(); if (typeof a.hbPush === 'function') a.hbPush(k, fn);
    }
    function hbDrop() {
        if (OWN.on) { let n = 0; for (const k of arguments) { const i = OWN.stack.findIndex(e => e.k === k); if (i >= 0) { OWN.stack.splice(i, 1); n++; } } if (n) ownSync(); return; }
        const a = A(); if (typeof a.hbDrop === 'function') a.hbDrop.apply(null, arguments);
    }
    window.addEventListener('popstate', e => {
        if (!OWN.on && !OWN.skip) return;
        if (OWN.skip > 0) { OWN.skip = 0; clearTimeout(OWN.mt); e.stopImmediatePropagation(); ownSync(); return; }   // 우리가 단추로 닫으며 되돌린 칸 · 그사이 쌓인 겹이 있으면 이제 쌓음
        const d = ownDepth(); if (OWN.stack.length <= d) return;
        e.stopImmediatePropagation();   // 이 창의 칸 = 최종발주는 그대로
        while (OWN.stack.length > d) { const x = OWN.stack.pop(); try { x.fn(); } catch (er) { console.error(er); } }
    });

    // ── 넣기 칸 ───────────────────────────────────────
    // 틀 한 줄을 메모장 끝에 넣고 번호 자리(000-0000-0000)를 고른 채 초점 — 자판으로 바로 치면 그 자리가 바뀜
    function tplInsert(tpl) {
        telLeave($('om-raw'), true);   // #857 틀 넣기 전 친 줄 번호 정리
        const raw = $('om-raw'), cur = raw.value, pre = cur && !/\n$/.test(cur) ? cur + '\n' : cur;
        const above = cur.split('\n').map(s => s.trim()).filter(Boolean).pop() || '', m = above.match(/^(0\d{1,3}[-\s]?\d{3,4}[-\s]?\d{4})(?=\s|$)/);   // #850-f 바로 윗줄이 진짜 번호로 시작하면 그 번호로(한 손님 요청 2가지 = 번호 한 번)
        if (!tpl.startsWith(TEL_PH)) { raw.value = pre + tpl; OM.raw = raw.value; inState(); raw.focus({ preventScroll: true }); try { raw.setSelectionRange(raw.value.length, raw.value.length); } catch (e) { /* 그대로 */ } inNote(`「${tpl}」 줄을 넣었어요`, 'ok'); return; }
        const line = m && digits(m[1]).length >= 9 ? m[1] + tpl.slice(TEL_PH.length) : tpl;
        raw.value = pre + line; OM.raw = raw.value; inState();
        raw.focus({ preventScroll: true });
        if (line !== tpl) { const e = raw.value.length, h = line.search(/00일|홍길동/), s = h >= 0 ? pre.length + h : e; try { raw.setSelectionRange(s, h >= 0 ? s + (line.slice(h).startsWith('00일') ? 2 : 3) : e); } catch (er) { /* 그대로 */ } inNote('윗줄 번호로 채웠어요', 'ok'); return; }
        const s = pre.length + tpl.indexOf(TEL_PH);
        try { raw.setSelectionRange(s, s + TEL_PH.length); } catch (e) { /* 그대로 */ }
        inNote('번호 자리를 골라 뒀어요 · 손님 번호를 바로 치세요', 'ok');
    }
    // #862 줄 입력판 — 꼬리표를 누르면 입력 칸에 틀을 넣지 않고 [번호 칸 + 꼬리표 칸 + 넣기] · [넣기]·Enter = 입력 칸 끝에 서버 규칙 줄 꼴 한 줄
    //   입력삭제 「010-1234-5678 입력o삭제x」 · 사이즈 「… S사이즈로」 · 날짜 「… 10/27 발송」(해 넘김 = 「1/3/27 … 발송」) · 보내는이 「… 보내는이 홍길동」 (ruleLine · invoice-v2 parseLines · sizeLines 가 읽는 꼴)
    //   번호 = 직전에 넣은 번호(없으면 입력 칸 마지막 줄 맨 앞 번호)를 미리 채우고 통째 골라 둠 → 같은 손님이면 그대로 · 다른 손님이면 바로 치면 바뀜
    const TP_KIND = { indiv: ['입력삭제', '이 번호 주문은 택배사 양식에서 빼고 현금 주소 줄로'], size: ['사이즈·과수', '귤 로얄과 사이즈 · 만감류 선물용 과수'], date: ['날짜 지정', '그날 발송분으로'], sender: ['보내는이', '선물 보내는 분 이름'], smemo: ['메모 수정', '우리 택배 양식의 배송메시지만 바꿔요 · 판매처 주문 원본은 그대로'], cedit: ['고객정보수정', '이 번호 발송 전 주문을 주문마다 고쳐요 · 품목·사이즈·과수·받는 분·배송메세지·보내는 분·발송일 · 판매처 주문 원본은 그대로'] };
    const tpNote = (t, k) => { const n = $('om-tp-note'); OM.tpAsk = null; OM.tpDone = null; if (!n) return; n.textContent = t || ''; n.dataset.k = k || ''; };   // #1061 다른 글이 오면 되묻기·완료 띠는 끝남
    function tpAskShow(msg, go, lbl) {   // #1061 ② 되묻기 띠([그래도 넣기][취소]) · 번호를 고치거나 다른 글이 오면 사라짐(tpNote)
        const n = $('om-tp-note'); if (!n) return; tpNote('');
        n.innerHTML = `<span class="om-tp-ask-t">${esc(msg)}</span><span class="om-tp-ask-b"><button type="button" class="om-btn sm" data-tpask="no">${esc((lbl && lbl[0]) || '취소')}</button><button type="button" class="om-btn sm primary" data-tpask="yes">${esc((lbl && lbl[1]) || '그래도 넣기')}</button></span>`; n.dataset.k = 'ask';
        OM.tpAsk = go; const y = n.querySelector('[data-tpask="yes"]'); if (y) y.focus({ preventScroll: true });
    }
    function tpDoneShow(head, tl) { tpNote((tl.warn ? '⚠ ' : '✓ ') + head + ' · ' + tl.t, tl.warn ? 'donew' : 'done'); OM.tpDone = { head }; return OM.tpDone; }   // #1061 ① 완료 띠 = 다음 동작(번호 치기·꼬리표 바꾸기·다음 넣기)까지 남음
    function tpDoneTail(r, sid) {   // 저장된 줄 배지(서버) 먼저 · 아직 없으면 주문 찾기 결과
        const sr = sid != null ? rowById(sid) : null, lb = sr && lineBadge(sr);
        if (lb) return lb.state === 'unknown' ? { t: '주문 확인 중' } : lb.state === 'fail' ? { t: '확인필요' + (lb.why ? '(' + lb.why + ')' : ''), warn: true } : { t: (sr.plat ? sr.plat + ' ' : '') + lbText(lb) + tpBoxN(r) + szRecvTxt(r) };
        const ms = szMs(r);
        return ms.length ? { t: (r.plat ? r.plat + ' ' : '') + '매칭완료' + tpBoxN(r) + szRecvTxt(r) } : { t: '미매칭(판매처 빈칸 · 메모함 줄에서 확인)', warn: true };
    }
    // #1061-b(대표 11/9 실기기 · 레몬 주문에 사이즈가 그냥 저장됨) 사이즈·과수 줄은 찾은 주문에 지정 가능한 품목이 있을 때만 저장
    //   판정 = 서버 order-memo.js lineBadge 와 같은 낱말(LB_ROYAL = 귤·로얄과·선물용 아님 · LB_GWA = 황금향·한라봉·레드향·천혜향 · 카라향 X) · 주문 0건·찾는 중 = 여기서 안 막음(종전 길)
    const SZ_ROYAL = o => { const t = String(o || ''); return /귤/.test(t) && /로얄과/.test(t) && !/선물용/.test(t); };
    const SZ_GWA = o => { const t = String(o || ''); return /황금향|한라봉|레드향|천혜향/.test(t) && !/카라향/.test(t) && /선물/.test(t); };   // #1061-c 과수 = 선물용 만감류만(gwaItem 과 같음 · 가정용·혼합과 X · 메모리 jeju-gift-size-rule)
    const LK_RETRY = [2500, 2500, 3000];   // #1061-c 첫 조회 0건 = 즉시 주문 조회(#936)가 끝나기를 기다려 다시 묻는 간격(합 8초)
    const lkPendS = b => (b && b.pending === true ? Math.max(3, Math.min(60, Number(b.retry_s) || 15)) : 0);   // #1286 ② 서버 「즉시 조회가 아직 도는 중」(pending) = 그 초 뒤 다시 · 0 = 아님
    const LK_HOLD_MS = 20000;   // #1286 점검 4) 찾기가 이만큼 넘게 안 끝나면(폰 연결 걸림) [저장]을 더 안 막음
    const lkHold = L => !!L && L.state === 'busy' && !(L.t0 && Date.now() - L.t0 > LK_HOLD_MS);   // 찾기 중이라 [저장]을 잠깐 막을 때 = 20초 안
    const lkCp = r => String((r && r.plat) || '').trim() === '쿠팡';   // #1286 점검 2) 쿠팡 주문 표 번호 = 050 안심번호 → 손님 실제 번호로는 늘 0건 = 「주문 없음」 알림·막기·기다림 대상 아님(종전 꼴)
    const lkOldSrv = b => !!b && !('pending' in b);   // #1286 ② 0건 답에 pending 칸이 없음 = 옛 서버(안 기다리고 0건) → 종전 다시 묻기 그대로 · 새 서버 = 이미 즉시 조회를 기다린 답이라 pending 일 때만 다시
    function szBlock(r) {
        if (!r || r.kind !== 'line' || isBoxRow(r) || !(r._lk && r._lk.state === 'done')) return '';
        const n = String(r.note || ''), k = /사이즈/.test(n) ? 'size' : /\d\s*과로/.test(n) ? 'gwa' : ''; if (!k) return '';
        const ms = lkIn(r); if (!ms.length) return '';
        if (ms.some(m => (k === 'size' ? SZ_ROYAL : SZ_GWA)(m.option))) return '';
        return `⚠ 이 주문(${optBrief(ms[0].option) || '그 품목'})은 ${k === 'size' ? '사이즈' : '과수'} 지정이 안 돼요${k === 'gwa' ? '(선물용만)' : ''} · 저장하지 않았어요`;
    }
    // #1061-b ③ 사이즈·과수 줄을 받는 분 번호로 넣음(찾은 주문이 전부 recv) = 최종발주 matchKey(구매자 번호·주문번호)에 안 붙음 → 구매자 번호(하나일 때) 또는 상품주문번호(선물하기 = 구매자 번호 없음 · 주문 1건)로 바꿔 저장
    const isSzRow = r => !!r && r.kind === 'line' && !isBoxRow(r) && /사이즈|\d\s*과로/.test(String(r.note || ''));
    function szRecvFix(r) {   // null = 바꿀 것 없음 · { k:'buyer'|'pno', key, m } · { k:'multi' }
        if (!isSzRow(r) || r._fromRecv || !(r._lk && r._lk.state === 'done') || r._lk.key !== digits(r.key)) return null;
        const ms = lkIn(r); if (!ms.length || !ms.every(x => x.as === 'recv')) return null;
        const bs = [...new Set(ms.map(x => digits(x.buyer_phone)).filter(d => d.length >= 9))];
        if (bs.length === 1 && ms.every(x => digits(x.buyer_phone) === bs[0])) return { k: 'buyer', key: telShow(bs[0]), m: ms[0] };
        if (!bs.length && ms.length === 1 && ms[0].pno) return { k: 'pno', key: String(ms[0].pno), m: ms[0] };
        return { k: 'multi' };
    }
    function szRecvApply(r, fx) {   // 줄 글 번호도 같이(setV) · checked = 카드에서 구매자 번호로 넣었을 때와 같은 꼴 + from_recv
        setV(r, LINE_FIELDS.find(f => f.k === 'key'), fx.key);
        const plat = r.plat || fx.m.plat || '';
        if (!r.plat && plat) setV(r, LINE_FIELDS.find(f => f.k === 'plat'), plat);
        r.checked = fx.k === 'buyer' ? { plat, as: 'buyer', at: new Date().toISOString(), from_recv: true } : { plat, as: 'order', at: new Date().toISOString(), pno: fx.key, from_recv: true };
        r._fromRecv = fx.k; r._lk = Object.assign({}, r._lk, { key: digits(fx.key) });
    }
    const szRecvAsk = fx => { const x = fx.m, who = x.recv_name || (x.recv_initial ? x.recv_initial + '○' : ''), pd = md(x.paid_at); return [who ? '받는 분 ' + who : '받는 분 번호', optBrief(x.option) + (x.qty ? ` ${x.qty}박스` : ''), pd ? pd + ' 결제' : ''].filter(Boolean).join(' · ') + ' 주문 맞나요?'; };
    const szRecvTxt = r => r._fromRecv === 'buyer' ? ' (받는 분 번호 → 구매자 번호로 저장)' : r._fromRecv === 'pno' ? ' (받는 분 번호 → 주문번호로 저장)' : '';
    const szMs = r => r._lk && r._lk.state === 'done' ? lkIn(r).filter(m => r._fromRecv || m.as === 'buyer') : [];   // #1061-b ③ 받는 분 번호 → 바꿔 저장한 줄 = 찾은 주문 전부
    const tpBoxN = r => { const ms = szMs(r); const n = ms.reduce((s, m) => s + (Number(m.qty) || 1), 0); return n ? `(${n}박스${ms.length > 1 ? ' · 주문 ' + ms.length + '건' : ''})` : ''; };
    function tpLastTel() {
        if (OM.tpLast) return OM.tpLast;
        if (OM.tpSaved) return OM.tpSaved;   // #1058 사이즈 바로 저장한 손님 = 꼬리표 바꾸면 그 번호(입력 칸 마지막 줄의 다른 손님 번호 대신)
        const above = String($('om-raw').value || '').split('\n').map(x => x.trim()).filter(Boolean).pop() || '', m = above.match(/^(0\d{1,3}[-\s]?\d{3,4}[-\s]?\d{4})(?=\s|$)/);
        return m && digits(m[1]).length >= 9 ? fmtTel(m[1]) : '';
    }
    function tpOpen(k) {
        if (!TP_KIND[k]) return;
        const tp = $('om-tp'), tel = $('om-tp-tel'), was = OM.tp;
        OM.tp = { k, sz: null };
        $('om-tp-t').textContent = TP_KIND[k][0]; $('om-tp-s').textContent = TP_KIND[k][1];
        $('om-tp-k').innerHTML = k === 'size' ? `<div class="om-seg om-tp-sz" role="radiogroup" aria-label="사이즈">${['2S', 'S', 'M'].map(z => `<button type="button" role="radio" class="om-seg-b" data-tpsz="${z}" aria-checked="false">${z}</button>`).join('')}</div><label class="om-tp-gw"><input id="om-tp-gw" inputmode="tel" autocomplete="off" maxlength="7" placeholder="과수" aria-label="과수(만감류 선물용 · 예 13 또는 16~18)"><span aria-hidden="true">과</span></label>`
            : k === 'date' ? '<input id="om-tp-date" class="akm-date om-tp-date" readonly autocomplete="off" placeholder="발송 날짜 고르기" aria-label="발송 날짜">'
            : k === 'sender' ? '<input id="om-tp-name" class="om-tp-name" autocomplete="off" maxlength="20" placeholder="보내는 분 이름" aria-label="보내는 분 이름">' : '';
        tp.dataset.k = k; tpNote(''); smReset(); $('om-tp-go').textContent = k === 'smemo' || k === 'cedit' ? '주문 찾기' : '넣기';
        if (!was) { tp.hidden = false; tel.value = tpLastTel(); }
        else if (!tel.value.trim()) tel.value = tpLastTel();
        const fix = () => { if (OM.tp && !tp.hidden && !tpSeen(tel)) { try { tel.scrollIntoView({ block: 'center' }); } catch (e) { /* 그대로 */ } } };   // #1061 ③ 번호 칸이 화면 밖이면 가운데로(보이면 안 움직임) → 커서(폰 자판)
        void tp.offsetHeight; fix();
        tel.focus({ preventScroll: true }); try { tel.select(); } catch (e) { /* 그대로 */ }
        requestAnimationFrame(() => requestAnimationFrame(fix)); setTimeout(fix, 350);   // #1061-b 첫 열기 = 판이 그려진 뒤·폰 자판이 올라온 뒤 한 번 더 잼(종전 = 둘째 누름에야 번호 칸으로)
        const vv = window.visualViewport; if (vv) { const h = () => { vv.removeEventListener('resize', h); fix(); }; vv.addEventListener('resize', h); setTimeout(() => vv.removeEventListener('resize', h), 1500); }
    }
    function tpSeen(el) {   // 화면(폰 자판 뺀 높이)과 스크롤 칸 안에 통째로 보이나
        const r = el.getBoundingClientRect(), vv = window.visualViewport, vh = vv ? vv.height + (vv.offsetTop || 0) : innerHeight;
        if (r.top < 0 || r.bottom > vh) return false;
        for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) { const s = getComputedStyle(p); if (/(auto|scroll|hidden)/.test(s.overflowY)) { const q = p.getBoundingClientRect(); if (r.top < q.top || r.bottom > q.bottom) return false; } }
        return true;
    }
    function tpClose(focusRaw) {
        const tp = $('om-tp'); if (!OM.tp || !tp) { OM.tp = null; return; }
        OM.tp = null; tp.hidden = true; $('om-tp-k').innerHTML = ''; tpNote(''); smReset();
        if (focusRaw) { const t = OM.el.querySelector(`.om-tag[data-tag="${tp.dataset.k}"]`) || $('om-raw'); if (t) t.focus({ preventScroll: true }); }
    }
    // 날짜 → 「10/27」(늘 M/D) · 해가 다르면 「1/3/27」
    function tpDay(iso) {
        const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/); if (!m) return '';
        const t = todayStr(), mo = +m[2], d = +m[3];
        if (t.slice(0, 4) !== iso.slice(0, 4)) return mo + '/' + d + '/' + iso.slice(2, 4);   // 해가 다르면 해까지(「1/3」 만 쓰면 올해로 읽음)
        return mo + '/' + d;   // 늘 「M/D」 — 「27일」은 최종발주가 그날 기준으로 다시 읽어 달이 넘어가면 다음 달로 읽힘(워커2 점검)
    }
    function tpLine(k, tel, x) {
        if (k === 'indiv') return tel + ' 입력o삭제x';
        if (k === 'size') { if (x.sz) return tel + ' ' + x.sz + '사이즈로'; const n = gwaVal(x.gw, 40); return n ? gwLine(tel, n) : null; }   // #882 과수 = 숫자만(1~40 · 최종발주 #883 gwaLines 와 같은 범위)
        if (k === 'date') { const d = tpDay(x.date); return !d ? null : /^\d{1,2}\/\d{1,2}\/\d{2}$/.test(d) ? d + ' ' + tel + ' 발송' : tel + ' ' + d + ' 발송'; }   // 해 넘김 = 날짜를 앞에(「1/3/27 010-… 발송」)
        if (k === 'sender') { const n = String(x.name || '').replace(/\s+/g, ' ').trim(); return n ? tel + ' 보내는이 ' + n : null; }
        return null;
    }
    const gwLine = (tel, n) => tel + ' ' + n + '과로';   // #882 만감류 선물용 과수 줄 꼴(최종발주 #883 gwaLines 가 먹는 꼴 = 사이즈 줄과 같게 판매처는 카드에서)
    // #955 메모 수정 — 번호 → 발송 전 주문 찾기(lookup) → 주문 카드 → 저장(메모함 줄 · checked.ship_memo) → 다음 최종발주 양식 배송메시지 · 판매처 주문 원본은 안 바뀜
    function smReset() { clearTimeout(OM.smT); OM.sm = null; const p = $('om-sm'); if (p) { p.hidden = true; p.innerHTML = ''; } }
    const smPhone = () => { const v = String($('om-tp-tel').value || '').trim(), d = digits(v); return isPhoneish(v) && d.length >= 9 ? d : ''; };
    // #958 같은 주문의 배송메모 줄 = checked.pno 같음(번호 키) · 주문번호 키 옛 줄(11/2 줄 205 꼴) · pno 없는 주문(쿠팡 등)만 번호 키 pno 없는 줄
    const smTel = m => { const x = OM.sm; return !m ? '' : m.as === 'buyer' && x && x.phone ? x.phone : digits(m.buyer_phone || m.buyer_tel || ''); };
    const smExisting = m => { if (!m) return null; const pn = digits(m.pno || m.order_no), tel = smTel(m); return (OM.list || []).find(x => { if (x.kind !== 'line' || x.state !== 'open' || !x.checked || !x.checked.ship_memo) return false; const xp = digits(x.checked.pno); if (xp) return !!pn && xp === pn; if (pn && digits(x.key) === pn) return true; return !m.pno && !!tel && digits(x.key) === tel; }) || null; };
    function smDraw() {
        const p = $('om-sm'), x = OM.sm; if (!p) return; if (!x) { p.hidden = true; p.innerHTML = ''; return; }
        p.hidden = false;
        if (x.state === 'busy') { p.innerHTML = '<p class="om-sm-s" role="status">주문 찾는 중…</p>'; return; }
        if (x.state === 'err') { p.innerHTML = `<p class="om-sm-s err" role="alert">${esc(x.msg)} · [주문 찾기]를 다시 눌러 주세요</p>`; return; }
        if (x.state === 'none' && x.wait) { p.innerHTML = `<p class="om-sm-s" role="status">주문을 불러오는 중이에요 · ${esc(x.wait)}초 뒤 다시 찾아요</p>`; return; }   // #1286 ② 서버 pending
        if (x.state === 'none') { p.innerHTML = `<p class="om-sm-s" role="status">이 번호의 발송 전 주문을 못 찾았어요${x.retried ? ' · 방금 결제했으면 잠시 뒤 [주문 찾기]를 다시 눌러 주세요' : ' · 한 번 더 찾는 중…'}</p>`; return; }
        const m = x.matches, one = m.length === 1, ex = x.pick != null ? smExisting(m[x.pick]) : null;
        const short = o => String(o.option || '').split('/').pop().replace(/^[^:]*:\s*/, '').trim();
        p.innerHTML = `<div class="om-sm-card">${cutHtml(x.cut)}${one ? '' : '<p class="om-sm-s"><b>주문이 ' + m.length + '건이에요</b> · 메모를 고칠 주문을 골라 주세요</p>'}<ul class="om-ordl">${m.map((o, i) => `<li><label class="om-ordck"><input type="radio" name="om-sm-o" value="${i}"${x.pick === i ? ' checked' : ''}><span>${esc(o.plat)} · ${esc(o.buyer_name || '')}${o.recv_name && o.recv_name !== o.buyer_name ? ' → ' + esc(o.recv_name) : ''} · ${esc(short(o))} · ${esc(o.qty || 1)}박스${o.addr ? '<br><small>' + esc(o.addr) + '</small>' : ''}</span></label></li>`).join('')}</ul>`
            + `<p class="om-sm-s">${x.pick == null ? '주문을 고르면 넣어 둔 메모를 보여 드려요' : ex ? '지금 넣어 둔 배송메모: <b>' + esc(ex.checked.ship_memo) + '</b>' : '메모함에 넣어 둔 배송메모 없음 · 손님이 쓴 원래 메모는 최종발주 참고에 같이 나와요'}</p>`
            + `<label class="om-sm-l" for="om-sm-t">배송 메모</label><textarea id="om-sm-t" class="om-sm-t" rows="2" maxlength="200" placeholder="예) 1층 문 열립니다. 2층에 꼭 올려주세요">${esc(x.text || '')}</textarea>`
            + (x.pick != null && !smTel(m[x.pick]) ? `<p class="om-sm-s err">${m[x.pick].pno || m[x.pick].order_no ? '이 주문의 구매자 번호를 못 찾았어요 · 주문번호로 저장해요' : '이 주문의 구매자 번호를 못 찾아 저장할 수 없어요 · 구매자 번호로 다시 찾아 주세요'}</p>` : x.pick != null && m[x.pick].as === 'recv' ? `<p class="om-sm-s">받는 분 번호로 찾았어요 · 구매자 번호 <b>${esc(fmtTel(smTel(m[x.pick])))}</b>로 저장해요</p>` : '')
            + `<p class="om-sm-s">다음 최종발주의 <b>우리 택배 양식 배송메시지</b>로 나가요. 네이버·쿠팡·자사몰 주문 원본은 바뀌지 않아요.</p>`
            + `<div class="om-sm-acts"><button type="button" class="om-btn" data-smact="close">닫기</button><button type="button" class="om-btn primary" data-smact="save"${x.saving ? ' disabled' : ''}>${x.saving ? '저장 중…' : ex ? '메모 고쳐 저장' : '메모 저장'}</button></div></div>`;
    }
    async function smFind(retried, tries) {
        const te = $('om-tp-tel'), v = String(te.value || '').trim(), phone = smPhone(), order = !phone && (/^\d{10,20}$/.test(v) || /^\d{8}-\d{7}$/.test(v));
        if (!phone && !order) { smReset(); tpNote('손님 번호나 주문번호를 넣어 주세요 · 예) 010-1234-5678', 'err'); te.focus({ preventScroll: true }); return; }
        if (phone && !retried) te.value = fmtTel(te.value);
        clearTimeout(OM.smT); const seq = (OM.smSeq = (OM.smSeq || 0) + 1); OM.sm = { state: 'busy', seq, phone, text: '', pick: null, matches: [], retried: !!retried, tries: tries || 0 }; tpNote(''); smDraw();
        const res = await API.lookup(phone || v, '');
        if (!OM.sm || OM.sm.seq !== seq) return;
        if (!res.ok) { OM.sm.state = 'err'; OM.sm.msg = errText(res, '주문을 못 찾았어요'); smDraw(); return; }
        const m = res.body && Array.isArray(res.body.matches) ? res.body.matches : [];
        if (!m.length) {   // lookup 이 즉시 조회를 걸어 둠(#936) → 6초 뒤 한 번 더 · #1286 ② 새 서버 = 즉시 조회를 기다린 답 → 아직 도는 중(pending)일 때만 그 초 뒤 다시(최대 2번) · 아니면 바로 「못 찾았어요」 확정
            const ps = lkPendS(res.body), n0 = OM.sm.tries || 0, again = ps ? n0 < 2 : (!retried && lkOldSrv(res.body));
            OM.sm.state = 'none'; OM.sm.wait = again && ps ? ps : 0; OM.sm.retried = !again || !!retried; smDraw();
            if (again) OM.smT = setTimeout(() => { if (OM.sm && OM.sm.seq === seq) smFind(true, n0 + 1); }, ps ? ps * 1000 : 6000);
            return;
        }
        OM.sm.state = 'done'; OM.sm.matches = m; OM.sm.cut = cutOf(res.body); if (m.length === 1) { OM.sm.pick = 0; const ex = smExisting(m[0]); OM.sm.text = ex ? ex.checked.ship_memo : ''; }
        smDraw(); const t = $('om-sm-t'); if (t && OM.sm.pick != null) t.focus({ preventScroll: true });
    }
    async function smSave() {
        const x = OM.sm; if (!x || x.state !== 'done' || x.saving) return;
        const box = $('om-sm-t'), t = String(box ? box.value : x.text || '').replace(/\s*\n+\s*/g, ' ').trim();
        if (x.pick == null) { tpNote('메모를 고칠 주문을 골라 주세요', 'err'); return; }
        if (!t) { tpNote('배송 메모를 넣어 주세요', 'err'); if (box) box.focus({ preventScroll: true }); return; }
        const o = x.matches[x.pick], buyer = smTel(o), orderKey = String(o.pno || o.order_no || '');
        if (!buyer && !orderKey) { tpNote('이 주문의 구매자 번호를 못 찾아 저장할 수 없어요', 'err'); return; }
        const key = buyer ? lineTel(buyer) : orderKey;   // #958 줄 = 구매자 번호(다른 메모함 줄과 같은 꼴) · 고른 주문 = checked.pno · 쿠팡 등 pno 없음 = 번호만
        const checked = Object.assign({ plat: o.plat, as: o.as, at: new Date().toISOString(), ship_memo: t }, buyer ? { buyer } : {}, buyer && o.pno ? { pno: String(o.pno) } : {}), note = '배송메모 ' + t, ex = smExisting(o);
        x.text = t; x.saving = true; tpNote(''); smDraw();
        const res = ex ? await API.update(ex.id, { key, note, plat: o.plat, ship_date: ex.ship_date || null, checked }) : await API.save({ raw: '', tags: [], source: 'manual', rows: [{ kind: 'line', key, note, plat: o.plat, ship_date: null, src: 'edit', checked }] });
        if (OM.sm !== x) return;
        x.saving = false;
        if (!res.ok) { tpNote(errText(res, '저장하지 못했어요'), 'err'); smDraw(); return; }
        smReset(); tpNote('저장했어요 · 다음 최종발주 양식의 배송메시지로 나가요(판매처 주문 원본은 그대로)', 'ok'); inNote('배송 메모를 저장했어요', 'ok'); await load();
    }
    function tpGo() {
        const x = OM.tp; if (!x) return;
        if (x.k === 'smemo') { smFind(); return; }
        if (x.k === 'cedit') { ceGo(); return; }   // #1027
        const te = $('om-tp-tel'), d = digits(te.value);
        if (!(isPhoneish(te.value) && d.length >= 9)) { tpNote('손님 번호를 넣어 주세요 · 예) 010-1234-5678', 'err'); te.focus({ preventScroll: true }); return; }
        te.value = fmtTel(te.value); const tel = lineTel(te.value);
        const name = $('om-tp-name'), date = $('om-tp-date');
        const gw = $('om-tp-gw'), line = tpLine(x.k, tel, { sz: x.sz, gw: gw && gw.value, date: date && date.value, name: name && name.value });
        if (!line) {
            if (x.k === 'size') { if (gw && gw.value.trim()) { tpNote('과수는 1~40 숫자로 넣어 주세요 · 예) 13 또는 16~18', 'err'); gw.focus({ preventScroll: true }); } else { tpNote('사이즈를 고르거나 과수를 넣어 주세요', 'err'); const b = $('om-tp').querySelector('[data-tpsz]'); if (b) b.focus({ preventScroll: true }); } }
            else if (x.k === 'date') { tpNote('발송 날짜를 골라 주세요', 'err'); if (date) { date.focus({ preventScroll: true }); date.click(); } }
            else { tpNote('보내는 분 이름을 넣어 주세요', 'err'); if (name) name.focus({ preventScroll: true }); }
            return;
        }
        if (x.k === 'size') { tpSizeSave(x, te, line); return; }   // #1058 사이즈·과수 = 입력 칸 안 거치고 바로 저장
        const raw = $('om-raw'); telLeave(raw, true);
        const cur = raw.value, pre = cur && !/\n$/.test(cur) ? cur + '\n' : cur;
        raw.value = (pre + line).slice(0, 4000); OM.raw = raw.value; xUndoHide(); inState();
        try { raw.scrollTop = raw.scrollHeight; } catch (e) { /* 그대로 */ }
        OM.tpLast = null; OM.tpSaved = null; te.value = '';   // #1058 넣은 번호는 비움(다시 누르면 입력 칸 마지막 줄 번호로 채움 = tpLastTel)
        const nSaved = x.k === 'indiv' ? savedCashOf(digits(tel)).length : 0;   // #874 이 번호 현금 줄이 이미 메모함에 있으면 알림만(바꾸기는 [입력하기] 뒤 카드에서)
        inNote(`「${line}」 줄을 넣었어요`, 'ok'); tpNote(nSaved ? `넣었어요 · 메모함에 이 번호 현금 줄 ${nSaved}개가 있어요 — [입력하기] 뒤 카드에서 [바꾸기]를 누르고 저장해야 주소 줄로 바뀌어요(저장 뒤엔 메모함 입력삭제 줄의 [추가 매칭])` : '넣었어요 · 다음 손님 번호를 넣으세요(같은 손님은 꼬리표를 바꾸면 번호가 다시 채워져요)', 'ok');
        x.sz = null; $('om-tp').querySelectorAll('[data-tpsz]').forEach(b => b.setAttribute('aria-checked', 'false')); if (gw) gw.value = ''; if (name) name.value = ''; if (date) date.value = '';
        te.focus({ preventScroll: true });
    }
    // #1058(대표 11/9) 사이즈·과수 [넣기] = 바로 저장 — [입력하기] → 카드 → (손대지 않고) [저장] 과 같은 길·같은 줄 꼴
    //   미리보기(서버 규칙 줄) → 판매처 찾기(한 곳이면 미리 고름 = lkRun 과 같게) → 같은 줄 확인(dupCheck) → POST · 입력 칸은 안 건드림
    //   판매처 여러 곳 · 다른 사이즈 줄이 이미 있음 · 규칙으로 안 읽힘 = 종전 카드를 열어 사람이 고름(저장은 카드 [저장])
    async function tpSizeSave(x, te, line) {
        if (OM.tpBusy) return;
        const go = $('om-tp-go'), gw = $('om-tp-gw');
        OM.tpBusy = true; go.disabled = true; go.textContent = '저장하는 중…'; tpNote('저장하는 중…');
        const end = () => { OM.tpBusy = false; go.disabled = false; go.textContent = OM.tp && (OM.tp.k === 'smemo' || OM.tp.k === 'cedit') ? '주문 찾기' : '넣기'; };   // 저장 중 꼬리표를 바꿨으면 그 꼬리표 글(tpOpen 과 같게)
        const tags = TAG_RE.size.test(line) ? ['size'] : [];
        const toCard = (rows, b, why) => {   // 종전 카드(runPreview 의 cardOpen 과 같은 꼴 · from = 이 줄 → 저장 뒤 입력 칸 안 비움)
            end(); tpNote(why, 'warn');
            const desk = b.desk && typeof b.desk === 'object' ? b.desk : null, waiting = !!(desk && desk.state === 'wait' && desk.id != null);
            cardOpen({ mode: 'new', raw: line, tags, source: 'manual', rows, leftover: b.leftover || '', ask: b.sms_draft || '', from: { text: line, tags, source: 'manual' },
                wait: waiting ? { id: desk.id, start: Date.now(), sec: Number(desk.wait_sec) || 30 } : null,
                deskNote: desk && desk.state === 'off' ? (desk.message || '창구가 꺼져 있어 지금은 규칙으로만 정리했어요 · 남은 글은 직접 채워 주세요') : '' });
            if (waiting) waitLoop(OM.card);
        };
        try {
            const pv = await API.preview({ raw: line, tags, source: 'manual' });
            if (!pv.ok) { end(); tpNote(pv.status === 429 ? '잠시 뒤 다시 해 주세요(너무 자주 눌렀어요)' : errText(pv, '저장하지 못했어요 · 다시 눌러 주세요'), 'err'); return; }
            const b = pv.body || {}, rows = (Array.isArray(b.rows) ? b.rows : []).map(r => normRow(r)).filter(Boolean);
            const r = rows.length === 1 && rows[0].kind === 'line' && !b.leftover && !(b.desk && b.desk.state === 'wait') ? rows[0] : null;
            if (!r) { toCard(rows, b, '이 줄은 카드에서 확인해 주세요'); return; }
            if (canLook(r.key)) {
                let lk = await API.lookup(String(r.key).trim());
                {   // #1061-c(대표 11/9 실기기) 금방 들어온 주문 = 첫 조회가 즉시 주문 조회(#936 · 6초쯤)보다 먼저 와 0건 → 「주문 찾는 중…」 띠로 2.5초마다 다시(최대 3회 · 약 8초) · 그래도 0건일 때만 미매칭 되묻기
                    const tel1 = te.value; let pn = 0;   // #1286 점검 6) pending 다시 = 최대 2번
                    for (let i = 0; i < LK_RETRY.length && lk.ok && lk.body && !(Array.isArray(lk.body.matches) && lk.body.matches.length) && (lkOldSrv(lk.body) || (lkPendS(lk.body) && pn < 2)) && canLook(r.key) && /^0\d{8,11}$/.test(digits(r.key)); i++) {   // #1286 ② 새 서버 = pending 일 때만 다시(그 초 뒤)
                        const ps0 = lkPendS(lk.body); if (ps0) pn++; go.textContent = '주문 찾는 중…'; tpNote(ps0 ? `주문을 불러오는 중이에요 · ${ps0}초 뒤 다시 찾아요` : '주문 찾는 중…');
                        await new Promise(z => setTimeout(z, ps0 ? ps0 * 1000 : LK_RETRY[i]));
                        if (OM.tp !== x || !$('om-tp') || $('om-tp').hidden || !OM.el || OM.el.hidden) { end(); if (OM.tp && $('om-tp') && !$('om-tp').hidden) tpNote('취소했어요 · 저장하지 않았어요', 'warn'); return; }   // 판 × · 다른 꼬리표 = 저장 0(새 판에 띠는 다른 꼬리표일 때만)
                        if (te.value !== tel1) { end(); tpNote('번호가 바뀌었어요 · [넣기]를 다시 눌러 주세요', 'warn'); return; }
                        lk = await API.lookup(String(r.key).trim());
                    }
                    go.textContent = '저장하는 중…'; tpNote('저장하는 중…');
                }
                if (!lk.ok) { toCard(rows, b, '주문을 못 찾아(연결 오류) 카드에서 판매처를 골라 [저장]해 주세요'); return; }   // 연결 오류 = 빈 판매처로 저장하지 않음(못 찾음 0건은 저장)
                r._lk = lk.ok && lk.body ? { state: 'done', key: digits(r.key), matches: Array.isArray(lk.body.matches) ? lk.body.matches : [], cut: cutOf(lk.body) } : { state: 'err', key: digits(r.key), matches: [] };
                const ps = lkPlats(r);
                if (!r.plat && ps.length > 1) { toCard(rows, b, `이 번호 주문이 ${ps.join('·')} 에 다 있어요 · 카드에서 판매처를 골라 [저장]해 주세요`); return; }
                if (!r.plat && ps.length === 1) setV(r, LINE_FIELDS.find(f => f.k === 'plat'), ps[0]);
                lkCheck(r);
                if (r._lk.cut) { toCard(rows, b, '이 번호 주문이 많아 최근 일부만 봤어요 · 카드에서 확인해 [저장]해 주세요'); return; }   // #1102 일부만 본 판단 = 바로 저장 안 함(오매칭 > 미매칭)
            }
            { const no = szBlock(r); if (no) { end(); tpNote(no, 'donew'); te.focus({ preventScroll: true }); return; } }   // #1061-b 지정 안 되는 품목 = 저장 막음(번호 유지 · 되묻기 없음)
            const fx = szRecvFix(r), tel0 = te.value;
            if (fx && fx.k === 'multi') { toCard(rows, b, '받는 분 번호로 찾은 주문의 구매자가 여럿이에요 · 카드에서 확인해 주세요'); return; }
            const commit = async () => {
                const d = await dupCheck([r]);
                if (d && d.same.size) { end(); tpNote('이미 같은 줄이 있어요 · 저장하지 않았어요', 'warn'); return; }
                if (d && d.diff.length) { toCard(rows, b, `이 번호 ${d.diff[0].kind} 줄이 이미 있어요 · 카드 [저장]에서 바꿀지 골라 주세요`); return; }
                const res = await API.save({ raw: line, tags, source: 'manual', rows: [outRow(r)] });
                end();
                if (!res.ok) { tpNote(errText(res, '저장하지 못했어요 · 다시 눌러 주세요'), 'err'); return; }
                const head = (/과로$/.test(line) ? '과수' : '사이즈') + ' 넣기 완료', sid = res.body && Array.isArray(res.body.rows) && res.body.rows[0] ? res.body.rows[0].id : null;
                inNote(`「${line}」 줄을 저장했어요 · 다음 최종발주에 들어가요`, 'ok');
                x.sz = null; $('om-tp').querySelectorAll('[data-tpsz]').forEach(z => z.setAttribute('aria-checked', 'false')); if (gw) gw.value = '';
                OM.tpLast = null; OM.tpSaved = r._fromRecv ? tel0 : fmtTel(r.key); te.value = ''; te.focus({ preventScroll: true });
                const tok = tpDoneShow(head, tpDoneTail(r, null));   // #1061 ① 완료 띠(번호 비운 뒤 · input 이벤트로 안 지워짐)
                const upd = () => { if (OM.tpDone === tok) { tpDoneShow(head, tpDoneTail(r, sid)); OM.tpDone = tok; } };   // 서버 배지가 오면 그 글로(다른 동작이 띠를 지웠으면 그대로)
                OM.tab = 'open'; syncTabs(); const ld = load(); ld.then(upd);
                {   // #1058-b 이 번호 주문이 2박스↑ 또는 2건↑ = 저장된 그 줄 고치기 카드를 바로 열어 「n박스 · 박스별로」가 보이게(1박스·못 찾음 = 저장만)
                    const ms = szMs(r);
                    if (sid != null && (ms.length >= 2 || ms.some(m => Number(m.qty) >= 2))) ld.then(() => { const sr = rowById(sid); if (sr && OM.el && !OM.el.hidden && !OM.card) editOpen(sr); });
                }
                setTimeout(() => { if (OM.el && !OM.el.hidden && (OM.list || []).some(z => z.kind === 'line' && z.badge && z.badge.state === 'unknown')) load().then(upd); }, 6000);   // #936 즉시 조회 뒤 배지 한 번 더(cardSave 와 같게) · #1061 띠 글도
            };
            if (r._lk && r._lk.state === 'done' && !r._lk.matches.length) {   // #1061 ② 주문 0건 = 저장 전에 되묻기(종전 = 판매처 빈칸으로 조용히 저장)
                end(); const dg0 = digits(r.key);
                tpAskShow('⚠ 이 번호 주문을 못 찾았어요(미매칭) · 그래도 넣을까요?', yes => {
                    if (!yes) { tpNote('취소했어요 · 저장하지 않았어요', 'warn'); te.focus({ preventScroll: true }); return; }
                    if (OM.tpBusy || digits(te.value) !== dg0) { tpNote('번호가 바뀌었어요 · [넣기]를 다시 눌러 주세요', 'warn'); return; }
                    OM.tpBusy = true; go.disabled = true; go.textContent = '저장하는 중…'; tpNote('저장하는 중…');
                    commit().catch(e => { console.error(e); end(); tpNote('저장하지 못했어요 · 다시 눌러 주세요', 'err'); });
                });
                return;
            }
            if (fx) {   // #1061-b ③ 받는 분 번호 = 그 주문 맞는지 묻고 「네」 = 구매자 번호(또는 상품주문번호)로 바꿔 저장
                end(); const dg0 = digits(r.key);
                tpAskShow('⚠ ' + szRecvAsk(fx) + (fx.k === 'buyer' ? ' · 구매자 번호 ' + fx.key + '로 저장해요' : ' · 선물하기(구매자 번호 없음) = 주문번호로 저장해요'), yes => {
                    if (!yes) { tpNote('저장하지 않았어요 · 구매자 번호로 다시 넣어 주세요', 'warn'); te.focus({ preventScroll: true }); return; }
                    if (OM.tpBusy || digits(te.value) !== dg0) { tpNote('번호가 바뀌었어요 · [넣기]를 다시 눌러 주세요', 'warn'); return; }
                    szRecvApply(r, fx); OM.tpBusy = true; go.disabled = true; go.textContent = '저장하는 중…'; tpNote('저장하는 중…');
                    commit().catch(e => { console.error(e); end(); tpNote('저장하지 못했어요 · 다시 눌러 주세요', 'err'); });
                }, ['아니요', '네, 넣기']);
                return;
            }
            await commit();
        } catch (e) { console.error(e); end(); tpNote('저장하지 못했어요 · 다시 눌러 주세요', 'err'); }
    }
    // #850-f 꼬리표(서버로 보내는 tags) = 칸에 그 줄이 있을 때만 · 종전 「누른 단추」 tags 와 같은 값
    const TAG_RE = { cash: /현금\s*손님/, indiv: /입력\s*[oO○0]\s*[·,]?\s*삭제\s*[xX×]|입력\s*삭제|개별\s*발송/i, size: /사이즈/, date: /\d+\s*일\s*(?:발송|출고)|\d{1,2}\s*\/\s*\d{1,2}\s*(?:발송|출고)|^\d{1,2}\/\d{1,2}\/\d{2}\s.*(?:발송|출고)/, sender: /보내는\s*(?:이|분|사람)/ };
    function tagsFromText() { const lines = String(OM.raw || '').split('\n'); Object.keys(TAG_RE).forEach(k => { if (lines.some(l => TAG_RE[k].test(l))) OM.tags.add(k); else OM.tags.delete(k); }); syncTags(); }
    // #850-f 입력 칸 줄마다 × — 재는 칸(같은 폭·글꼴)에 줄을 그려 줄 위치를 재고 오른쪽 끝에 놓음 · 빈 줄엔 없음 · 지운 뒤 되돌리기 한 번
    function xLayout() {
        const raw = $('om-raw'), mir = $('om-raw-mirror'), box = $('om-raw-xs'); if (!raw || !mir || !box) return;
        const lines = raw.value.split('\n');
        mir.style.width = raw.clientWidth + 'px';
        mir.innerHTML = lines.map(l => `<div>${esc(l) || '&#8203;'}</div>`).join('');
        const lh = parseFloat(getComputedStyle(raw).lineHeight) || 26, top0 = raw.offsetTop, st = raw.scrollTop, vis = raw.clientHeight;
        box.style.top = top0 + 'px'; box.style.height = vis + 'px';
        const ds = mir.children;
        box.innerHTML = lines.map((l, i) => { if (!l.trim() || !ds[i]) return ''; const y = ds[i].offsetTop - st; if (y + lh < 0 || y > vis) return ''; return `<button type="button" class="om-in-x" data-ln="${i}" style="top:${y + (lh - Math.min(lh, 44)) / 2}px" aria-label="${i + 1}번째 줄 지우기" title="이 줄 지우기">${ICON_X}</button>`; }).join('');
    }
    function xDel(i) {
        const raw = $('om-raw'), lines = raw.value.split('\n'); if (!(i >= 0 && i < lines.length)) return;
        telLeave(raw, true); OM.xUndo = { value: raw.value, smsSrc: OM.smsSrc };
        lines.splice(i, 1); raw.value = lines.join('\n'); OM.raw = raw.value; inState();
        const u = $('om-raw-undo'); if (u) u.hidden = false;
        if (!OM.raw.trim()) OM.smsSrc = null;
        const nb = $('om-raw-xs').querySelector(`[data-ln="${Math.min(i, lines.length - 1)}"]`) || raw; nb.focus({ preventScroll: true });
    }
    function xUndo() { const U = OM.xUndo; if (!U) return; const raw = $('om-raw'); OM.telLn = null; raw.value = U.value; OM.raw = U.value; OM.smsSrc = U.smsSrc; OM.xUndo = null; xUndoHide(); inState(); raw.focus({ preventScroll: true }); }
    function xUndoHide() { OM.xUndo = null; const u = $('om-raw-undo'); if (u) u.hidden = true; }
    // #857 입력 칸 번호 정리 = 치는 동안엔 값을 안 바꿈(폰 자판 낱말 추천과 엉킴 · #855 치는 대로 하이픈 뺌)
    //   사람이 친 줄을 떠날 때(다른 줄로 커서 · 칸 밖 · [입력하기])만 그 줄 맨 앞 번호 덩어리를 fmtTel 로 한 번 + 뒤 글과 붙어 있으면 빈칸 한 칸
    //   0으로 시작 9~12자리만 · 붙여 넣은 줄·주문번호·날짜·줄 뒤쪽 무접촉
    const lnAt = (v, p) => v.slice(0, p).split('\n').length - 1;
    function telMark(ta, e) {
        const t = (e && e.inputType) || '';
        if (/^insertFrom/.test(t)) { OM.telLn = null; return; }   // 붙여 넣기·끌어 넣기 = 정리 안 함
        const ln = lnAt(ta.value, ta.selectionStart);
        if (/^insert(LineBreak|Paragraph)$/.test(t)) { if (OM.telLn != null) telTidy(ta, ln - 1); OM.telLn = null; return; }   // 줄 바꿈 = 앞줄을 떠남
        OM.telLn = ln;
    }
    function telLeave(ta, all) {
        if (OM.telLn == null || OM.telComp) return;
        if (!all && lnAt(ta.value, ta.selectionStart) === OM.telLn) return;
        const ln = OM.telLn; OM.telLn = null; telTidy(ta, ln);
    }
    function telTidy(ta, ln) {
        const v = ta.value, lines = v.split('\n'); if (!(ln >= 0 && ln < lines.length)) return;
        const l = lines[ln], m = l.match(/^0[0-9-]*/); if (!m) return;
        const chunk = m[0], d = digits(chunk); if (d.length < 9 || d.length > 12 || !isPhoneish(chunk)) return;
        if (d.startsWith('02')) return;   // #862 02 는 하이픈을 넣으면 최종발주가 날짜로 읽음 → 숫자 그대로
        const fv = fmtTel(chunk); if (digits(fv) !== d) return;   // 자릿수가 넘쳐 잘리면 안 바꿈
        const rest = l.slice(chunk.length), nl = fv + (rest && !/^\s/.test(rest) ? ' ' : '') + rest; if (nl === l) return;
        const ls = lines.slice(0, ln).join('\n').length + (ln ? 1 : 0), delta = nl.length - l.length, ss = ta.selectionStart, se = ta.selectionEnd;
        lines[ln] = nl; ta.value = lines.join('\n'); OM.raw = ta.value;
        const mv = p => (p > ls ? Math.max(ls, p + delta) : p);
        try { ta.setSelectionRange(mv(ss), mv(se)); } catch (er) { /* 그대로 */ }
        inState();
    }
    function tplHole(text) {   // 안 고친 틀 자리 → { at, len, msg } | null
        for (const [h, msg] of TPL_HOLES) {
            if (typeof h === 'string') { const at = text.indexOf(h); if (at >= 0) return { at: h === TEL_PH ? at : at + '보내는이 '.length, len: h === TEL_PH ? h.length : '홍길동'.length, msg }; }
            else { const m = text.match(h); if (m) { const at = m.index + m[1].length; return { at, len: 2, msg }; } }
        }
        return null;
    }
    function syncTags() { /* #850-f 단추 켜짐 상태 없음 — 꼬리표(tags)는 글에서 정해 서버로만(tagsFromText) */ }
    function inState() {
        const has = OM.raw.trim().length > 0;
        const go = $('om-go'); go.disabled = !has || OM.busy; go.classList.toggle('ready', has && !OM.busy);
        $('om-raw-clear').hidden = true;   // #850-f 전체 × 대신 줄마다 ×
        tagsFromText(); xLayout();
        $('om-in').classList.toggle('filled', has);
    }
    function inNote(t, k) { const n = $('om-in-note'); if (!n) return; n.textContent = t || '입력하면 내용을 확인하고 [저장]해요 · 저장한 줄은 다음 최종발주에 저절로 들어가요.'; n.dataset.k = k || ''; if (k === 'err') sfx('error'); else if (k === 'ok' && /저장했어요|고쳤어요/.test(t || '')) sfx('ok'); }   /* #1553-C 끝 결과(저장·고침·오류)에만 · 안내·읽는 중은 안 울림 */
    async function runPreview(src) {
        if (OM.busy) return;
        if (!src) { OM.telComp = false; telLeave($('om-raw'), true); }   // #857 [입력하기] = 친 줄 번호 정리 먼저
        const raw = src ? src.text : OM.raw.trim(); if (!raw) return;
        if (!src) { const hole = tplHole(OM.raw); if (hole) { inNote(hole.msg, 'err'); const ta = $('om-raw'); ta.focus({ preventScroll: true }); try { ta.setSelectionRange(hole.at, hole.at + hole.len); } catch (e) { /* 그대로 */ } return; } }   // #850-c 틀 자리 안 고침 = 막음
        OM.busy = true; inState(); $('om-go').textContent = '입력하는 중…'; if (!src) inNote('글을 읽고 있어요 · 길면 몇 초 걸려요');
        const sms = !src && OM.smsSrc ? OM.smsSrc : null;   // #850-g 문자 대화에서 입력 칸에 채운 글 = 출처·번호는 그 대화
        const req = { raw, tags: src ? (src.tags || []) : [...OM.tags], source: src ? src.source : sms ? 'sms:' + sms.threadId : 'manual' };
        if ((src || sms) && (src || sms).phone) req.phone = (src || sms).phone;
        const res = await API.preview(req);
        OM.busy = false; $('om-go').textContent = '입력하기'; inState();
        if (!res.ok) {
            const msg = res.status === 404 ? '서버가 아직 발주 메모함을 몰라요(배포 전)' : res.status === 429 ? '잠시 뒤 다시 해 주세요(정리를 너무 자주 눌렀어요)' : errText(res, '정리하지 못했어요 · 다시 눌러 주세요');
            if (src) toast(msg); else inNote(msg, 'err');
            return;
        }
        if (!src) inNote('');
        const b = res.body || {};
        const rows = (Array.isArray(b.rows) ? b.rows : []).map(r => normRow(r)).filter(Boolean);
        const desk = b.desk && typeof b.desk === 'object' ? b.desk : null;   // null = 규칙으로 다 읽힘 · wait = 창구가 남은 글 정리 중 · off = 창구 꺼짐(규칙 줄만)
        const waiting = !!(desk && desk.state === 'wait' && desk.id != null);
        if (!rows.length && !b.leftover && !waiting) { const e = emptyRow(src || sms); if (e) rows.push(e); }   // #850-g 정리된 줄 0 = 문자 출처만 현금 빈 줄 · 그 밖은 안내만
        cardOpen({ mode: 'new', raw, tags: req.tags, source: req.source, rows, leftover: b.leftover || '', ask: b.sms_draft || '', from: src || sms || null,
            wait: waiting ? { id: desk.id, start: Date.now(), sec: Number(desk.wait_sec) || 30 } : null,
            deskNote: desk && desk.state === 'off' ? (desk.message || '창구가 꺼져 있어 지금은 규칙으로만 정리했어요 · 남은 글은 직접 채워 주세요') : '' });
        if (waiting) waitLoop(OM.card);
    }
    // ── 창구 정리 기다리기(최종발주 메모 읽기와 같은 꼴 · 2.5초마다 · 최대 3분) ──
    const WAIT_MAX = 180000;
    async function waitLoop(c) {
        while (OM.card === c && c.wait) {
            await new Promise(r => setTimeout(r, 2500));
            if (OM.card !== c || !c.wait) return;
            if (Date.now() - c.wait.start > WAIT_MAX) { waitEnd(c, { state: 'fail', message: '오래 걸려요 — 남은 글은 직접 채워 주세요' }); return; }
            const res = await API.previewGet(c.wait.id);
            if (OM.card !== c || !c.wait) return;
            if (!res.ok) { if (res.status === 404 || res.status === 403) { waitEnd(c, { state: 'fail', message: '정리 요청을 못 찾았어요 — 남은 글은 직접 채워 주세요' }); return; } continue; }   // 잠깐 끊김 = 다음 바퀴
            const s = res.body || {};
            if (s.state === 'done' || s.state === 'fail') { waitEnd(c, s); return; }
        }
    }
    function waitEnd(c, s) {
        const id = c.wait && c.wait.id; c.wait = null;
        if (id != null) API.previewDel(id);   // 받은 직후 꼭 지움(손님 글·결과)
        if (OM.card !== c) return;
        if (s.state === 'done') {
            const add = (Array.isArray(s.rows) ? s.rows : []).map(r => normRow(r)).filter(Boolean);
            add.forEach(r => { c.rows.push(r); c.orig.push(clone(r)); });   // ↺ 처음 값 = 창구가 정리한 값
            if (s.sms_draft) c.ask = s.sms_draft;
            c.leftover = s.leftover || '';
            c.deskNote = add.length ? '' : (c.leftover ? '창구가 읽지 못한 글이 있어요 · 직접 채워 주세요' : '');
            if (!c.rows.length) { const nr = emptyRow(c.from); if (nr) { c.rows.push(nr); c.orig.push(clone(nr)); } }
        } else {
            c.leftover = s.leftover || c.leftover || c.raw;
            c.deskNote = s.message || '창구가 정리하지 못했어요 — 남은 글은 직접 채워 주세요';
        }
        // #1186 치는 칸·달력이 있으면 다시 그리기를 미룬다(pxRedraw 와 같은 꼴 · 종전 = 바로 다시 그려 치던 칸의 초점이 첫 빈칸으로 옮겨감 → 이어 친 글이 다른 칸에)
        if (cardTyping()) { toast('창구 정리가 끝났어요 · 치던 칸을 벗어나면 결과가 보여요'); const go = () => { if (OM.card !== c) return; if (cardTyping()) { setTimeout(go, 400); return; } waitDraw(c); }; setTimeout(go, 400); return; }
        waitDraw(c);
    }
    function waitDraw(c) {
        renderCard();
        c.rows.forEach((r, i) => { if (r.kind === 'line' && !r._lk && !r._new) lkRun(i); });   // #867 창구가 나중에 넣은 메모 줄도 판매처 확인(입력삭제 받는 분 번호 막기)
        c.rows.forEach((r, i) => { if (r.kind === 'cash' && !r._addr && String(r.cells[8] || '').trim()) addrRun(i); });   // #882 창구가 나중에 넣은 현금 줄도 주소 확인(종전 = cardOpen 의 lkAll 만 돌아 AI 줄은 빠졌음 · ACACHE 공용)
        const f = $('om-card').querySelector('.om-f.blank input, .om-f.blank textarea, .om-f.blank .om-combo'); if (f && !phoneW()) f.focus({ preventScroll: true });
    }
    function waitTick() {   // 기다리는 초만 고쳐 씀(다시 그리지 않음)
        const c = OM.card; if (!c || !c.wait) return;
        const el = $('om-wait-sec'); if (el) el.textContent = String(Math.floor((Date.now() - c.wait.start) / 1000));
        setTimeout(waitTick, 1000);
    }
    // #850-g 정리 결과가 0줄일 때 = 문자 대화에서 왔으면 현금 빈 줄(받는 분 연락처·구매자 번호 = 문자 번호) · 그 밖은 줄 안 만듦(카드에 「정리된 줄이 없어요」)
    function emptyRow(src) {
        if (!(src && src.phone)) return null;
        const r = blankRow('cash'), p = telShow(src.phone); r.cells[6] = p; r.cells[10] = p; return r;
    }
    function blankRow(kind, phone) {
        const r = normRow({ kind, sure: false, check_why: [] });
        if (phone) { if (kind === 'cash') r.cells[10] = phone; else r.key = phone; }
        return r;
    }

    // ── 목록 ──────────────────────────────────────────
    async function load() {
        OM.loading = true; renderList();
        const tab = OM.tab, res = await API.list(tab);
        OM.loading = false;
        if (tab !== OM.tab) return;
        if (!res.ok) { OM.err = res.status === 404 ? '서버가 아직 발주 메모함을 몰라요(배포 전)' : errText(res, '목록을 못 불러왔어요'); renderList(); return; }
        OM.err = '';
        const b = res.body || {};
        OM.shipDate = b.ship_date ? String(b.ship_date).slice(0, 10) : (OM.shipDate || nextShip());
        { const k = Number(b.keep_days); if (Number.isInteger(k) && k >= 1 && k <= 365) { OM.keepDays = k; const t = $('om-tab-clr'); if (t) t.textContent = `비운 것(${k}일)`; } }   // #905 비운 줄 보관 날(설정 · 대표 10/28 30→15) · 응답 전엔 「비운 것」만
        const rows = []; (Array.isArray(b.entries) ? b.entries : []).forEach(e => (Array.isArray(e.rows) ? e.rows : []).forEach(r => { const x = normRow(r, e); if (x && (tab === 'cleared' ? x.state === 'cleared' : x.state !== 'cleared')) rows.push(x); }));
        if (tab === 'open') { OM.list = rows; OM.counts = b.counts || null; } else OM.cleared = rows;
        renderList(); if (tab === 'open') loadShip();
        if (tab === 'open') { try { if (typeof window.tsMemoLocal === 'function') window.tsMemoLocal(b.entries); } catch (e) { /* 띠·배지 맞춤 실패 = 메모함은 그대로 */ } focusRow(); }   /* #1341 */
    }
    // #1341 에이전트 오피스 까닭 띠·일정 띠에서 온 줄 = 그 줄을 화면 가운데로 + 잠깐 테두리(목록에 없으면 아무것도 안 함 · 한 번만)
    function focusRow() {
        const id = OM.focusId; if (id == null) return; OM.focusId = null;
        const el = [...OM.el.querySelectorAll('#om-list [data-id], #om-ctw tr[data-id]')].find(x => x.dataset.id === id && x.offsetParent); if (!el) return;
        try { el.scrollIntoView({ block: 'center' }); } catch (e) { /* 그대로 */ }
        el.classList.add('om-flash'); setTimeout(() => el.classList.remove('om-flash'), 2600);
    }
    function syncTabs() {
        OM.el.querySelectorAll('.om-tabb').forEach(b => b.setAttribute('aria-selected', b.dataset.tab === OM.tab ? 'true' : 'false'));
        $('om-foot').hidden = OM.tab !== 'open';
    }
    // #878(대표 A안 10/27) 왼쪽 「지금 메모」 = 메모 줄(kind line)만 · 현금 줄(현금 손님·입력삭제 주소 줄) = 오른쪽 「현금 줄」 표에서만
    const memoRows = () => (OM.list || []).filter(r => r.kind !== 'cash');
    const cashRows = () => (OM.list || []).filter(r => r.kind === 'cash');
    const RANK_K = { check: 0, past: 0, next: 1, today: 1, later: 2, used: 3 };   // #1020 pillOf 와 같은 판정(오늘 발송 = 다음 발주 무리 · 보류됐다 뒤 날짜 = 날짜 대기 무리)
    const rankOf = r => OM.tab !== 'open' ? 0 : (RANK_K[pillOf(r).k] ?? 1);   // 확인할 줄 → 다음 발주(미리 열어 넣은 줄도 · #873) → 날짜 대기 → 넣은 것 · 같은 무리 안은 최근 순
    const byRank = rows => rows.slice().sort((a, b) => rankOf(a) - rankOf(b) || String(b.entry.created_at || '').localeCompare(String(a.entry.created_at || '')));
    // #879(대표 10/27 · #878 다시) 왼쪽 = 「다음 발주에 들어갈 것」 메모 칸 꼴 상자(고정폭 글 한 줄씩 · 줄마다 체크·× · 누르면 고치기) · 비운 것(keep_days일) 탭은 종전 카드
    const badgeOf = r => { const p = pillOf(r); return p.k === 'next' ? null : p; };   // 다음 발주에 그냥 들어가는 줄 = 표시 없음 · 확인·날짜 대기·지난 발주 줄만 작은 표시(#873 배지 뜻)
    const whoOf = r => nameOf(r) || (last4(numOf(r)) ? '…' + last4(numOf(r)) : '이 줄');
    // #880 현금 줄 알약 = 입력삭제 주소 줄은 「입력삭제 …끝4」(구매자 번호 · 현금 알약과 다른 색) · 현금 손님은 「현금」
    const cashPill = r => { if (r.service) return '<span class="om-pill k-svc">서비스</span>'; if (!r.indiv) return r.exp_site ? '<span class="om-pill k-cash k-exp">현금 · 체험장</span>' : '<span class="om-pill k-cash">현금</span>'; const l4 = last4(r.cells[10] || r.cells[1]); if (lostOf(r)) return `<span class="om-pill k-lost">입력삭제 풀림${l4 ? ' …' + esc(l4) : ''}</span>`; if (r.split_done && noLine(r)) return `<span class="om-pill k-indiv" title="첫날(${esc(md(r.split_done))}) 주문 발송처리 끝 · 남은 박스는 날짜대로">입력삭제 · 발송처리 끝${l4 ? ' …' + esc(l4) : ''}</span>`; /* #1121-b 번호 줄을 지운 뒤 남은 주소 줄 */ return `<span class="om-pill k-indiv">입력삭제${l4 ? ' …' + esc(l4) : ''}</span>`; };   // #935 풀림 = 그 번호 입력삭제 줄이 지워진 주소 줄
    // #903(대표 10/28 폰 실물) 「비운 것」 = 최근 비운 줄 맨 위(cleared_at 내림 · 같으면 줄 번호 큰 것 먼저 · 종전 = 저장 묶음 순이라 어제 저장한 줄을 오늘 비우면 아래로 감)
    //   찾기 = 현금 줄 표 찾기와 같은 꼴(이름·번호 끝자리·주소·품목 · 띄어쓰기 무시) · 메모 줄은 메모 칸 글·번호로
    const clrAt = r => { const t = Date.parse(String(r.cleared_at || '')); return Number.isFinite(t) ? t : 0; };
    const byCleared = rows => rows.slice().sort((a, b) => clrAt(b) - clrAt(a) || Number(b.id) - Number(a.id));
    function clrShown(rows) {
        const q = String(OM.clq || '').trim().toLowerCase().replace(/\s+/g, ''), qd = digits(q); if (!q) return rows;
        const hay = r => r.kind === 'cash' ? cashHay(r) : (lineView(r.line) + ' ' + (r.note || '') + ' ' + (r.plat || '')).toLowerCase().replace(/\s+/g, '');
        const tels = r => r.kind === 'cash' ? cashTels(r) : [digits(r.key)];
        return rows.filter(r => hay(r).includes(q) || (qd.length >= 2 && qd === q.replace(/-/g, '') && tels(r).some(t => t && t.includes(qd))));
    }
    function renderList() {
        const ul = $('om-list'), sum = $('om-sum');
        const isOpenTab = OM.tab === 'open';
        const open = OM.list || [], memo = memoRows();
        const rows = isOpenTab ? (OM.list ? memo : null) : OM.cleared;
        $('om-n-open').textContent = memo.length ? String(memo.length) : '';
        $('om-next-d').textContent = OM.shipDate ? mdw(OM.shipDate) + ' 발주' : '';
        $('om-nexth').hidden = !isOpenTab;
        $('om-clr-qw').hidden = isOpenTab || !(OM.cleared && OM.cleared.length);   // #903 비운 것이 있을 때만 찾기 칸
        const nCheck = open.filter(isCheck).length;
        const have = new Set(memo.map(r => String(r.id))); OM.sel.forEach(id => { if (!have.has(id)) OM.sel.delete(id); });   // #859 없어진 줄은 고른 것에서 뺌
        $('om-selbar').hidden = !isOpenTab || !memo.length || !!OM.err; selSync();
        const hp = $('om-hpill'); hp.hidden = !nCheck; hp.textContent = '확인 ' + nCheck;
        renderCash();
        ul.classList.remove('om-mbox'); $('om-mnote').hidden = true;
        if (OM.loading && !rows) { ul.innerHTML = '<li class="om-skel" aria-hidden="true"></li><li class="om-skel" aria-hidden="true"></li><li class="om-skel" aria-hidden="true"></li>'; sum.textContent = ''; return; }
        if (OM.err) { ul.innerHTML = `<li class="om-empty err"><b>${esc(OM.err)}</b><button type="button" class="om-btn sm" data-act="reload">다시 불러오기</button></li>`; sum.textContent = ''; return; }
        if (isOpenTab && open.length) {
            const ready = open.filter(r => !isCheck(r) && !isLater(r) && !isPast(r)), nPast = open.filter(r => !isCheck(r) && isPast(r)).length;   /* #1186 지난 날짜 줄은 「들어가요」에서 빼고 따로 */
            const nLine = ready.filter(r => r.kind === 'line').length, nCash = ready.filter(r => r.kind === 'cash').length, nLater = open.filter(r => !isCheck(r) && isLater(r)).length;
            sum.innerHTML = `메모 ${nLine}줄 · 현금 ${nCash}줄 들어가요` + (nLater ? ` · 날짜 대기 ${nLater}` : '') + (nPast ? ` · <em>지난 날짜 ${nPast}줄은 안 들어가요</em>` : '') + (nCheck ? ` · <em>확인 ${nCheck}</em>` : '');
        } else sum.textContent = isOpenTab ? '' : (rows && rows.length ? (OM.clq && OM.clq.trim() ? `${clrShown(rows).length}줄 찾음 · ` : '') + '최근 비운 줄이 위 · ' + (OM.keepDays ? `비운 지 ${OM.keepDays}일이 지나면` : '오래 지나면') + ' 영구로 지워져요.' : '');
        if (!rows || !rows.length) {
            const nc = cashRows().length;
            ul.innerHTML = isOpenTab
                ? (nc ? `<li class="om-empty"><b>메모 줄이 없어요</b><span>현금 줄 ${nc}개는 「현금 줄」 표에 있어요${window.matchMedia('(max-width: 899px)').matches ? ' · 아래 [현금 줄]' : ' · 오른쪽'}</span></li>` : '<li class="om-empty"><b>다음 발주에 넣을 메모가 없어요</b><span>손님 글을 위 칸에 붙여 넣으면 여기에 쌓여요.</span></li>')
                : `<li class="om-empty"><b>비운 메모가 없어요</b><span>비운 줄은 ${OM.keepDays ? OM.keepDays + '일 동안' : '한동안'} 여기서 되살릴 수 있어요.</span></li>`;
            return;
        }
        if (isOpenTab) { ul.classList.add('om-mbox'); $('om-mnote').hidden = false; ul.innerHTML = memoSort(rows).map(memoLineHtml).join(''); return; }
        const shown = clrShown(byCleared(rows));   // #903
        ul.innerHTML = shown.length ? shown.map(r => rowHtml(r, false, OM.sel)).join('') : '<li class="om-empty"><b>찾는 줄이 없어요</b><span>이름·번호 끝자리·주소·품목으로 찾아요.</span></li>';
    }
    // #936(대표 11/1) 입력삭제 줄 배지 = 서버 badge(메모함 기준 미리보기 · 최종 판정은 최종발주 카드) · 누르면 ④ 추가 매칭 판 · 옛 서버(badge 없음) = 종전 [추가 매칭] 글 단추
    const BADGE_K = { allnormal: 'ok', normal_later: 'later', normal_split: 'later', ok: 'ok', split: 'later', sent_split: 'later', short: 'short', over: 'over', unknown: 'unk', pre: 'unk', personal: 'pers' };   // split = 오늘 n + 뒤 날짜 later 가 딱 m(중립 · 대기 색)
    function badgeText(b) {
        if (window.AKMToday && AKMToday.memoBadgeText) return AKMToday.memoBadgeText(b);   /* #1341 공용 글(today-rules.js · 같은 식 · 에이전트 오피스 까닭 띠와 한 글) · 없으면 아래 종전 식 */
        if (!b) return '';
        const lt = Number(b.later) || 0, wait = lt ? ` 오늘 · ${lt}박스 ${b.later_date ? md(b.later_date) + ' ' : ''}대기` : '';   // 날짜 나눔(#870) = 「14/15 오늘 · 1박스 11/4 대기」
        const main = b.state === 'allnormal' ? `전부 일반발송 ${b.normal}건` : b.state === 'normal_later' ? `일반발송 ${b.normal}건 · 주소 줄 ${b.later_date ? md(b.later_date) + ' ' : '다음 날짜 '}대기` : b.state === 'normal_split' ? `일반발송 ${b.normal}건 · 오늘 ${b.n}박스 · ${lt}박스 ${b.later_date ? md(b.later_date) + ' ' : ''}대기` : b.state === 'sent_split' ? `발송처리 끝 · ${lt ? `${lt}박스 ${b.later_date ? md(b.later_date) + ' ' : ''}대기` : `오늘 ${b.n}박스`}` : b.state === 'personal' ? (lt ? `개인결제창 · 오늘 ${b.n}박스 · ${lt}박스 ${b.later_date ? md(b.later_date) + ' ' : ''}대기` : `개인결제창 · 주소 줄 ${b.n}`) : b.state === 'unknown' ? `${b.n}/? 주문 확인 중${wait}` : b.state === 'pre' ? `${b.n}/${b.m} 발주확인 전${wait}` : b.state === 'ok' ? (b.unsure ? `${b.n}/${b.m}` : `${b.n}/${b.m} 매칭완료`) : b.state === 'split' ? `${b.n}/${b.m}${wait}` : b.state === 'short' ? `${b.n}/${b.m}${wait} · ${b.m - b.n - lt}박스 모자람` : `${b.n}/${b.m}${wait} · ${b.n + lt - b.m}박스 초과`;
        const tail = [b.ship_now ? '· 주문 오늘 발송처리' : '', b.unsure ? `· 확인 필요 ${b.unsure}` : '', b.service ? `· 서비스 ${b.service}` : '', b.normal && b.state !== 'allnormal' && b.state !== 'normal_later' && b.state !== 'normal_split' ? `· 일반발송 ${b.normal}건` : '', b.item_diff ? '· 품목 다름' : ''].filter(Boolean).join(' ');   // #936-b 확인 줄 = 박스는 세되 완료 아님
        return tail ? main + ' ' + tail : main;
    }
    const badgeK = b => (window.AKMToday && AKMToday.memoBadgeK) ? AKMToday.memoBadgeK(b) /* #1235 공용 판정(today-rules.js · 같은 식) · 없으면 아래 종전 식 */ : (b.unsure > 0 && !['over', 'personal', 'unknown'].includes(b.state)) ? 'short' : (BADGE_K[b.state] || 'unk');   // #936-b 확인 줄 있으면 호박(완료 아님 · 발송됨도 = 실제 안 나간 줄) · 초과는 빨강 그대로
    // #1020(대표 11/5) 일반 메모 줄(사이즈·보내는이 등) 매칭 배지 = 서버 badge {kind:'line', state ok|fail|unknown, t, why} · 입력삭제 n/m 배지(kind 없음)와 따로
    const lineBadge = r => r.badge && r.badge.kind === 'line' ? r.badge : null;
    const indivBadge = r => r.badge && r.badge.kind !== 'line' ? r.badge : null;
    // #1023(대표 11/5 폰) fail 글 = 「확인필요」 · 상태 글은 줄 글 위 작게(입력삭제 n/m 도 같은 자리) · 줄 글 색 = 매칭완료 초록 · 확인필요 빨강
    const LB_K = { ok: 'ok', fail: 'over', unknown: 'unk' }, LB_T = { ok: '매칭완료', fail: '확인필요', unknown: '주문 확인 중' };
    const lbText = lb => (window.AKMToday && AKMToday.memoLbText) ? AKMToday.memoLbText(lb) /* #1341 공용 글 · 없으면 종전 식 */ : lb.state === 'fail' ? LB_T.fail : (lb.t || LB_T[lb.state] || LB_T.unknown);
    const lbHtml = lb => lb ? `<span class="om-pill om-lbadge k-${LB_K[lb.state] || 'unk'}" data-act="edit"${lb.why ? ` title="${esc(lb.why)}"` : ''}>${esc(lbText(lb))}</span>` : '';
    const badgeHtml = r => indivBadge(r) ? `<button type="button" class="om-pill om-badge k-${badgeK(r.badge)}" data-act="pairx" title="메모함 기준 미리보기 · 최종 판정은 최종발주 카드" aria-label="${esc(lineShow(r) + ' 입력삭제 매칭 ' + badgeText(r.badge) + ' · 누르면 추가 매칭')}">${esc(badgeText(r.badge))}</button>` : '';
    const lineTone = (lb, ib) => (window.AKMToday && AKMToday.memoLineTone) ? AKMToday.memoLineTone(lb, ib) /* #1235 공용 판정 · 없으면 종전 식 */ : lb ? (lb.state === 'ok' ? 'ok' : lb.state === 'fail' ? 'bad' : '') : ib ? ({ ok: 'ok', over: 'bad', short: 'bad' }[badgeK(ib)] || '') : '';
    // #1132(대표 11/12) 목록 줄 위 알약 = 한 알약 한 뜻 · 순서 ①매칭 상태 ②줄 종류 ③날짜 · 화면 표시만(서버 판정·저장 글·메모 칸 글 무변경 · aria 는 풀어 쓴 글 그대로)
    const SPLIT_DONE = ['ok', 'split', 'personal', 'normal_split', 'sent_split'];
    const badgeTail = b => [b.unsure ? `· 확인 필요 ${b.unsure}` : '', b.service ? `· 서비스 ${b.service}` : '', b.normal && b.state !== 'allnormal' && b.state !== 'normal_later' && b.state !== 'normal_split' ? `· 일반발송 ${b.normal}건` : '', b.item_diff ? '· 품목 다름' : ''].filter(Boolean).join(' ');
    function matchPill(b) {   /* 입력삭제 배지 → { t 알약 글, k 색, dates 날짜 알약[] | null } · 문제 상태(모자람·초과·확인 중·확인 필요) = 종전 글 그대로 */
        if (!b || b.unsure || !SPLIT_DONE.includes(b.state)) return { t: badgeText(b), k: badgeK(b), dates: null };
        const n = Number(b.n) || 0, lt = Number(b.later) || 0, tl = badgeTail(b), add = t => tl ? t + ' ' + tl : t;
        const two = lt ? [...(n ? [{ t: `오늘 ${n}박스`, title: b.ship_now ? '주문은 오늘 발송처리' : '' }] : []), { t: `${b.later_date ? md(b.later_date) + ' ' : ''}대기 ${lt}박스`, title: '' }] : null;
        if (b.state === 'ok') return { t: add(`${n}/${b.m} 매칭완료`), k: 'ok', dates: null };
        if (b.state === 'split') return { t: add(`${n + lt}/${b.m} 매칭완료`), k: 'ok', dates: two };
        if (b.state === 'personal') return { t: add(`개인결제창 매칭완료 · 총 ${n + lt}박스`), k: 'pers', dates: two };
        if (b.state === 'normal_split') return { t: add(`일반발송 ${b.normal}건`), k: 'later', dates: two };
        return { t: add('발송처리 끝'), k: 'ok', dates: lt ? [{ t: `${b.later_date ? md(b.later_date) + ' ' : ''}대기 ${lt}박스`, title: '' }] : [{ t: `오늘 ${n}박스`, title: '' }] };   /* sent_split */
    }
    const BOX_EDIT_K = ['o', 'n', 'p', 'p2', 'a', 'm', 'sn', 'sp', 's'];
    function kindOf(r, lb) {   /* 줄 종류 알약 = 입력삭제 / 사이즈 지정 / 주문수정(둘 다면 둘) · 그 밖 줄 = 없음 */
        if (isIndivText(r)) return ['입력삭제'];
        const bx = Array.isArray(r.boxes) ? r.boxes : [], out = [];
        if ((lb && /^(size|size_parts|gwa)$/.test(String(lb.type || ''))) || bx.some(b => b && String(b.t || '').trim())) out.push('사이즈 지정');
        if (bx.some(b => b && BOX_EDIT_K.some(k => String(b[k] || '').trim()))) out.push('주문수정');
        return out;
    }
    const INDIV_WORD = /\s*입력\s*[oO○0]\s*[·,]?\s*삭제\s*[xX×]\s*/g;
    // ── #1188(대표 11/18 「왜 이렇게 뜨냐」 · 줄 791 실사례) ⓐ 1박스 박스별 줄 = 목록 글을 바뀐 것 중심으로(화면만 · 저장 글·boxes 무변) ⓑ 기사님 전달 글뿐인 보통 줄 = 「배송메세지 아님」 알약 + 카드 안내 띠
    //   ⓑ 판정은 좁게 = 날짜 없음 · 입력삭제·사이즈·과수·보내는이·박스별·배송메모 줄 아님 · 글에 날짜·건수·수취인 말 없음 · 기사님 낱말(현관·비번·문 앞·경비실·택배함·부재·층·호수)이 있을 때만(서버 판정·저장값 무접촉)
    const SM_DOOR = /현관|비밀\s*번호|비번|문\s*앞|대문|경비실|관리실|택배\s*함|보관함|무인\s*택배|부재|출입문|초인종|\d+\s*층|\d+\s*동\s*\d+\s*호|\d{3,}\s*호(?!\d)|[#*]\s*\d|\d\s*[#*]/;   /* 「n호」 = 동·호수 꼴(「101동 1203호」·「1203호」)만 · 「1호 선물세트」 X */
    const SM_ORDER = /보내는\s*(?:이|사람|분)|보낸\s*(?:이|사람|분)|발신|메모\s*무시|수취인|\d+\s*건|\d{1,2}\s*[\/월.]\s*\d{1,2}|\d{1,2}\s*일(?!\d)|오늘|내일|모레|[월화수목금토일]\s*요일|[월화수목금토일]욜|박스\s*중|나머지/;
    const smText = r => String((r && r.note) || '').replace(/\s+/g, ' ').trim();
    function isDoorRow(r) {
        if (!r || r.kind !== 'line' || r._ce || r._new || (r.state && r.state !== 'open') || r.ship_date) return false;
        const n = smText(r); if (!n || !isPhoneKey(r.key)) return false;   /* 전화번호 줄만(주문번호 줄 = 넘길 길이 없어 알약·띠도 없음) */
        if (isBoxRow(r) || (Array.isArray(r.boxes) && r.boxes.length) || SHIP_NOTE.test(n) || (r.checked && r.checked.ship_memo) || isIndivText(r) || isSzRow(r) || SM_ORDER.test(n)) return false;
        return SM_DOOR.test(n);
    }
    const cut1 = (v, n) => { const t = String(v == null ? '' : v).replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n) + '…' : t; };
    function box1Text(r, hideDate) {   /* 1박스 박스별 줄 → 「번호 배송메세지 → 글 · 받는 분 → 이름」(바꾼 칸만 · 길면 말줄임) · 바꾼 칸을 못 읽으면 '' = 종전 글 */
        const b = (Array.isArray(r.boxes) && r.boxes[0]) || {}, v = k => String(b[k] == null ? '' : b[k]).trim(), p = [];
        if (v('s')) p.push('안 보냄');
        else {
            if (v('n')) p.push('받는 분 → ' + cut1(v('n'), 12));
            if (v('p') || v('p2')) p.push('받는 분 번호 → ' + [v('p'), v('p2')].filter(Boolean).join(' / '));
            if (v('a')) p.push('주소 → ' + cut1(v('a'), 22));
            if (v('m')) p.push('배송메세지 → ' + cut1(v('m'), 30));
            if (v('sn')) p.push('보내는 분 → ' + cut1(v('sn'), 12));
            if (v('sp')) p.push('보내는 분 번호 → ' + v('sp'));
            if (v('o')) p.push('품목 → ' + cut1(v('o'), 24));
            if (v('t')) p.push((/사이즈/.test(v('t')) ? '사이즈 → ' : /과/.test(v('t')) ? '과수 → ' : '사이즈·과수 → ') + (boxShortT(v('t')) || v('t')));
        }
        if (!p.length) return '';
        return [!hideDate && r.ship_date ? md(r.ship_date) : '', telShow(r.key), p.join(' · ')].filter(Boolean).join(' ');
    }
    function lineShowText(r, hideDate) {   /* 목록에 보이는 글만 다듬음(r.line·저장 글 그대로) = 끝 판매처 낱말 · 「입력o삭제x」 · (날짜 알약이 있으면) 맨 앞 M/D · 박스별 요약 「박스1=S」 → 「1박스 S」 */
        if (isBoxRow(r) && Array.isArray(r.boxes) && r.boxes.length === 1) { const t1 = box1Text(r, hideDate); if (t1) return t1; }   /* #1188 ⓐ 2박스↑ = 종전 글 */
        const a = String(r.line || '').split('\t').map(x => x.trim()).filter(Boolean);
        let t = a.map(x => x.replace(INDIV_WORD, ' ').replace(/^박스별\s+\d+박스\s*·\s*/, '').replace(/박스(\d+)=/g, '$1박스 ').trim()).filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
        t = t.replace(/\s(네이버|쿠팡|자사몰)$/, '');   /* 줄 끝 판매처 낱말 하나만(실자료 = 탭 아닌 빈칸으로 이어진 줄도 · #1132-b) · 글 안 다른 낱말은 그대로 */
        if (hideDate) t = t.replace(/^\d{1,2}\/\d{1,2}\s+/, '');
        return t;
    }
    function memoLineHtml(r) {
        const b = badgeOf(r), on = OM.sel.has(String(r.id)), w = whoOf(r), lb = lineBadge(r), ib = indivBadge(r);
        const pxRow = isIndivText(r) && isPhoneKey(lineD(r));
        const pl = String(r.plat || '').trim(), pp = t => (pl ? pl + ' ' : '') + t;
        const mp = ib ? matchPill(ib) : null;
        // ① 매칭 상태(첫 알약 · 입력삭제 전화번호 줄 = 누르면 추가 매칭 판 · 종전 button 그대로)
        const iH = mp ? (pxRow ? `<button type="button" class="om-pill om-badge k-${mp.k}" data-act="pairx" title="메모함 기준 미리보기 · 최종 판정은 최종발주 카드" aria-label="${esc(lineShow(r) + ' 입력삭제 매칭 ' + badgeText(ib) + ' · 누르면 추가 매칭')}">${esc(pp(mp.t))}</button>` : `<span class="om-pill om-badge k-${mp.k}" title="주문번호 줄 · 구매자 번호가 없어 추가 매칭은 안 돼요">${esc(pp(mp.t))}</span>`) : '';
        const lbT = lb ? (lb.state === 'ok' ? (lb.type === 'box' && Array.isArray(r.boxes) && r.boxes.length ? `매칭완료 · ${r.boxes.length}박스` : '매칭완료') : lbText(lb)) : '';
        const lH = lb ? `<span class="om-pill om-lbadge k-${LB_K[lb.state] || 'unk'}" data-act="edit"${lb.why ? ` title="${esc(lb.why)}"` : ''}>${esc(pp(lbT))}</span>` : '';
        const xH = !lb && Array.isArray(r.boxes) && r.boxes.length ? `<span class="om-pill k-box" data-act="edit">${esc(pp('주문수정 ' + r.boxes.length + '박스'))}</span>` : '';   // #1021 서버 배지(type box · t 「박스별 n박스」)가 없을 때만
        // ② 줄 종류
        const kH = kindOf(r, lb).map(t => `<span class="om-pill k-kind" data-act="edit">${esc(t)}</span>`).join('');
        // ③ 날짜(나뉜 입력삭제 = 날짜 알약 둘 · 그 밖 = 종전 날짜 알약)
        const dH = mp && mp.dates ? mp.dates.map(d => `<span class="om-pill k-later" data-act="edit"${d.title ? ` title="${esc(d.title)}"` : ''}>${esc(d.t)}</span>`).join('') : (b ? `<span class="om-pill k-${b.k}" data-act="edit">${esc(b.t)}</span>` : '');
        const nH = isDoorRow(r) ? '<span class="om-pill k-nosm" data-act="edit" title="이 글은 택배 양식 배송메세지에 저절로 안 들어가요 · 눌러서 배송메세지로 넣을 수 있어요">배송메세지 아님</span>' : '';   // #1188 ⓑ
        const head = iH + lH + xH + kH + nH + dH, tone = lineTone(lb, ib);
        const lineT = lineShowText(r, !!(mp && mp.dates) || !!(b && (b.k === 'later' || b.k === 'today')));   /* 날짜가 실제로 알약에 보일 때만 맨 앞 M/D 숨김(확인·발주에 넣음 알약이면 그대로 · 워커2 점검) */
        const lbAria = lb ? ' · ' + lbText(lb) + (lb.why ? ' · ' + lb.why : '') : '';
        return `<li class="om-item om-ml${b ? ' k-' + b.k : ''}${on ? ' picked' : ''}" data-id="${esc(r.id)}">
            <label class="om-ck"><input type="checkbox" data-act="pick" aria-label="${esc(w + ' 고르기')}"${on ? ' checked' : ''}></label>
            <div class="om-ml-b">${head ? `<div class="om-ml-h">${head}</div>` : ''}<button type="button" class="om-ml-t" data-act="edit" aria-label="${esc(lineView(r.line) + lbAria + (lb ? ' · ' : ' ') + '열어 고치기')}"><span class="om-ml-l${tone ? ' c-' + tone : ''}">${esc(lineT || '(빈 줄)')}</span>${isCheck(r) ? `<span class="om-ml-why">${esc(whyOf(r))}</span>` : ''}</button></div>
            ${pxRow && !ib ? `<button type="button" class="om-btn sm om-ml-px" data-act="pairx" aria-label="${esc(lineShow(r) + ' 입력삭제 주문에 현금 줄 추가 매칭')}">추가 매칭</button>` : ''}
            <button type="button" class="om-x" data-act="del" aria-label="${esc(w + ' 지우기')}" title="지우기">${ICON_X}</button></li>`;
    }
    // #1023 「지금 메모」 순서 = 입력삭제 줄 → 날짜 지정 줄(앞 날짜부터) → 그 밖 · 무리 안은 종전 byRank 순서
    const memoGroup = r => isIndivText(r) ? 0 : r.ship_date ? 1 : 2;
    const memoSort = rows => { const rk = new Map(byRank(rows).map((r, i) => [r, i])); return rows.slice().sort((a, b) => memoGroup(a) - memoGroup(b) || (memoGroup(a) === 1 ? String(a.ship_date).localeCompare(String(b.ship_date)) : 0) || rk.get(a) - rk.get(b)); };
    function rowHtml(r, isOpen, sel) {
        const p = isOpen ? pillOf(r) : { k: 'gone', t: '비움 ' + hm(r.cleared_at) };
        const nm = nameOf(r), l4 = last4(numOf(r));
        const who = [r.entry.created_by, hm(r.entry.created_at)].filter(Boolean).join(' · ');
        const why = isOpen && isCheck(r) ? `<p class="om-why">${esc(whyOf(r))}</p>` : '';
        const act = isOpen
            ? `<button type="button" class="om-x" data-act="del" aria-label="${esc((nm || (l4 ? '…' + l4 : '이 줄')) + ' 지우기')}" title="지우기">${ICON_X}</button>`
            : `<button type="button" class="om-btn sm om-restore" data-act="restore">되살리기</button>`;
        const label = (nm || (l4 ? '…' + l4 : '메모')) + (isOpen ? ' 열어 고치기' : '');
        const on = isOpen && sel.has(String(r.id));
        const ck = isOpen ? `<label class="om-ck"><input type="checkbox" data-act="pick" aria-label="${esc((nm || (l4 ? '…' + l4 : '이 줄')) + ' 고르기')}"${on ? ' checked' : ''}></label>` : '';
        return `<li class="om-item k-${p.k}${on ? ' picked' : ''}" data-id="${esc(r.id)}">
            <div class="om-row">${ck}
              <${isOpen ? 'button type="button" class="om-open" data-act="edit"' : 'div class="om-open"'} aria-label="${esc(label)}">
                <span class="om-r1">${nm ? `<b class="om-nm">${esc(nm)}</b>` : ''}${l4 ? `<span class="om-l4">…${esc(l4)}</span>` : ''}${r.kind === 'cash' ? cashPill(r) + qtyPill(r) : ''}<span class="om-pill k-${p.k}">${esc(p.t)}</span><span class="om-who">${esc(who)}</span></span>
                <span class="om-line">${esc(previewOf(r) || '(빈 줄)')}</span>
              </${isOpen ? 'button' : 'div'}>
              ${act}
            </div>${why}</li>`;
    }
    const rowById = id => ((OM.tab === 'open' ? OM.list : OM.cleared) || []).find(r => String(r.id) === String(id));
    const editOpen = (r, more) => cardOpen(Object.assign({ mode: 'edit', rows: [clone(r)], raw: r.entry.raw || '', source: r.entry.source || '' }, more || {}));
    // #880-b 「주소 확인 필요 n줄」 = 그 줄 고치기 카드를 첫 줄부터 이어서(카드에서 [도로명으로 바꾸기]·후보 → [저장] 또는 「이대로 둘게요」로 끝내면 다음 줄 · 닫으면 멈춤)
    function aseqStart() { const ids = byRank(cashRows().filter(addrNeed)).map(r => String(r.id)); if (!ids.length) return; OM.aseq = { ids, i: -1 }; aseqNext(); }
    function aseqNext() {
        const q = OM.aseq; if (!q) return;
        for (q.i++; q.i < q.ids.length; q.i++) {
            const r = cashRows().find(x => String(x.id) === q.ids[q.i]); if (!r || addrKept(r)) continue;
            const h = ACACHE.get(String(r.cells[8] || '').trim()); if (h && h.done && h.res.state === 'one') continue;   // 그사이 확인됨 = 건너뜀
            editOpen(r, { aseq: { at: q.i + 1, n: q.ids.length } }); return;
        }
        OM.aseq = null; toast('주소 확인 다 했어요');
        if (OM.cneed && !cashRows().some(addrNeed)) { OM.cneed = false; renderCash(); }
    }
    const aseqGo = c => { if (c && c.aseq && OM.aseq) { c._aseqGo = true; return true; } return false; };   // 카드가 일을 끝냄 = 닫혀도 멈추지 않고 다음 줄로
    async function onList(e) {
        const b = e.target.closest('[data-act]'); if (!b) return;
        const act = b.dataset.act;
        if (act === 'pick') return;   // #859 고르기 칸 = change 에서
        if (act === 'reload') { load(); return; }
        const li = b.closest('.om-item'); const r = li && rowById(li.dataset.id); if (!r) return;
        if (act === 'edit') { const d = r.kind === 'line' && r.state === 'open' && isIndivText(r) && !(Array.isArray(r.boxes) && r.boxes.length) ? lineD(r) : ''; if (d && isPhoneKey(d)) { const sh = lineShow(r); editOpen(r, { pxOnly: { d, show: sh } }); if (OM.card && OM.card.pxOnly) pxOpen(OM.card, d, sh, { noSeed: true }); return; } editOpen(r); return; }   // #1124(대표 11/11) 입력삭제 줄은 글자를 눌러도 배지와 같은 판(일반발송·붙은 주소 줄·추가 매칭) · 같은 번호 현금 줄 미리 체크만 안 함 · 그 밖 줄·구매자 번호 없는 주문번호 줄 = 종전
        if (act === 'del') { askDel([r], b); return; }
        if (act === 'pairx') { const d = lineD(r), sh = lineShow(r); if (!isPhoneKey(d)) { toast('이 주문번호 줄엔 구매자 번호가 없어요 — 전화번호 줄로 다시 넣어 주세요'); return; } editOpen(r, { pxOnly: { d, show: sh } }); if (OM.card && OM.card.pxOnly) pxOpen(OM.card, d, sh); return; }   // #938 주문번호 줄 = checked.buyer 로   // #934 ④ 메모함 입력삭제 줄 → 번호 다른 현금 줄 붙이기(바로 POST)
        if (act === 'restore') {
            b.disabled = true; const res = await API.restore(r.id);
            if (!res.ok) { b.disabled = false; toast(errText(res, '되살리지 못했어요')); return; }
            OM.cleared = (OM.cleared || []).filter(x => x !== r); renderList(); OM.list = null;
            toast('되살렸어요 · 「지금 메모」로 돌아갔어요');
        }
    }
    // ── #879 오른쪽 「현금 줄」 = #878 전 표 꼴(수취인명·옵션정보·수량·수취인연락처1·배송지) + 맨 앞 체크·머리 전체 선택(찾은 결과 기준)·끝 × · 찾기 · 줄 누르면 고치기 카드(현금 줄 고치기·도로명·#874 짝 그대로)
    const cashHay = r => [r.cells[0], r.cells[3], r.cells[4], r.cells[8], r.cells[9]].join(' ').toLowerCase().replace(/\s+/g, '');
    const cashTels = r => [r.cells[1], r.cells[6], r.cells[10]].map(digits).filter(Boolean);
    function cashShown() {
        const q = String(OM.cq || '').trim().toLowerCase().replace(/\s+/g, ''), qd = digits(q);
        const all = OM.cneed ? cashRows().filter(addrNeed) : cashRows();   // #880-b 「주소 확인 필요 n줄」 누름 = 그 줄들만
        if (!q) return all;
        return all.filter(r => cashHay(r).includes(q) || (qd.length >= 2 && qd === q.replace(/-/g, '') && cashTels(r).some(t => t.includes(qd))));
    }
    function cashRowHtml(r) {
        const b = badgeOf(r), on = OM.csel.has(String(r.id)), w = whoOf(r), c = r.cells;
        return `<tr class="om-ct-r${b ? ' k-' + b.k : ''}${on ? ' picked' : ''}" data-id="${esc(r.id)}">
            <td class="ck"><label class="om-ck"><input type="checkbox" data-act="pick" aria-label="${esc(w + ' 고르기')}"${on ? ' checked' : ''}></label></td>
            <td class="nm"><button type="button" class="om-ct-open" data-act="edit" aria-label="${esc(w + ' 열어 고치기')}">${esc(c[3] || '(이름 없음)')}</button><span class="om-ct-p">${cashPill(r)}${b ? `<span class="om-pill k-${b.k}">${esc(b.t)}</span>` : ''}<span class="om-ct-ap">${addrPillOf(r)}</span></span>${isCheck(r) ? `<span class="om-ct-why">${esc(whyOf(r))}</span>` : ''}</td>
            <td class="opt">${esc(shortOpt(c[4]))}</td><td class="n q">${esc(c[5])}</td><td class="n tel">${esc(c[6])}</td><td class="ad">${esc(c[8])}</td>
            <td class="x"><button type="button" class="om-x sm" data-act="del" aria-label="${esc(w + ' 지우기')}" title="지우기">${ICON_X}</button></td></tr>`;
    }
    // #900 2-B 명절 = 현금 줄 100줄 넘으면 「촘촘히」 꼴(글씨 12 · 줄 36 · 폰 44 그대로) + 한 쪽 50줄 페이지 · 찾기는 전체에서 찾고 결과도 페이지
    //   100줄까지 = 종전 그대로(그리는 글·동작 같음) · 주소 확인(주소 검색) = 보이는 쪽 줄만 · 전체 선택 = 보이는 쪽만 + 「찾은 n줄 전부 고르기」 따로
    const CBIG_MIN = 100, CPAGE = 50;
    const cashBig = () => cashRows().length > CBIG_MIN;
    function cashPage(shown) {   // 큰 표 = 지금 쪽 줄 · 아니면 전부(같은 배열)
        if (!cashBig()) return shown;
        const pages = Math.max(1, Math.ceil(shown.length / CPAGE)); OM.cpage = Math.min(Math.max(0, OM.cpage | 0), pages - 1);
        return shown.slice(OM.cpage * CPAGE, OM.cpage * CPAGE + CPAGE);
    }
    function pagerHtml(n) {   // ‹ 1 2 3 4 5 … 20 › (폰 = ‹ 3 / 20 › · css 로 바꿔 보임)
        const pages = Math.ceil(n / CPAGE); if (pages <= 1) return '';
        const cur = OM.cpage, want = new Set([0, pages - 1]), nums = [];
        for (let i = cur - 2; i <= cur + 2; i++) if (i >= 0 && i < pages) want.add(i);
        if (cur < 4) for (let i = 0; i < Math.min(5, pages); i++) want.add(i);
        if (cur > pages - 5) for (let i = Math.max(0, pages - 5); i < pages; i++) want.add(i);
        let prev = -1; [...want].sort((a, b) => a - b).forEach(i => { if (i - prev > 1) nums.push('<span class="om-pg-gap" aria-hidden="true">…</span>'); nums.push(`<button type="button" class="om-pg-b" data-pg="${i}"${i === cur ? ' aria-current="page"' : ''} aria-label="${i + 1}쪽">${i + 1}</button>`); prev = i; });
        return `<nav class="om-pg" aria-label="현금 줄 쪽 넘기기"><button type="button" class="om-pg-b om-pg-a" data-pg="prev" aria-label="앞 쪽"${cur ? '' : ' disabled'}>‹</button><span class="om-pg-nums">${nums.join('')}</span><span class="om-pg-of" aria-hidden="true"><b>${cur + 1}</b> / ${pages}</span><button type="button" class="om-pg-b om-pg-a" data-pg="next" aria-label="다음 쪽"${cur < pages - 1 ? '' : ' disabled'}>›</button><span class="om-pg-n">${(cur * CPAGE + 1).toLocaleString()}–${Math.min(n, cur * CPAGE + CPAGE).toLocaleString()} / ${n.toLocaleString()}줄</span></nav>`;
    }
    function cashGo(k) {   // 쪽 넘기기 → 표 맨 위가 보이게 · 초점 = 같은 단추(끝에 닿아 꺼졌으면 지금 쪽 숫자)
        const pages = Math.ceil(cashShown().length / CPAGE);
        OM.cpage = k === 'prev' ? OM.cpage - 1 : k === 'next' ? OM.cpage + 1 : +k;
        OM.cpage = Math.min(Math.max(0, OM.cpage | 0), Math.max(0, pages - 1));
        renderCash();
        const box = $('om-ctw'), tw = box && box.querySelector('.om-prev-tw'); if (tw) tw.scrollIntoView({ block: 'start' });
        const f = box && (box.querySelector(`.om-pg-b[data-pg="${k}"]:not([disabled])`) || box.querySelector('.om-pg-b[aria-current]')); if (f) f.focus({ preventScroll: true });
    }
    function cashAllBtn(big, found) {   // 「찾은 n줄 전부 고르기」 = 큰 표에서 여러 쪽일 때만(종전 화면엔 안 생김)
        let b = $('om-callfound');
        if (!big || found.length <= CPAGE) { if (b) b.remove(); return; }
        if (!b) { b = document.createElement('button'); b.type = 'button'; b.id = 'om-callfound'; b.className = 'om-btn sm om-callfound'; b.addEventListener('click', () => { const ids = cashShown().map(r => String(r.id)), on = !ids.every(id => OM.csel.has(id)); ids.forEach(id => { if (on) OM.csel.add(id); else OM.csel.delete(id); }); renderCash(); }); $('om-cseln').after(b); }
        const n = found.length.toLocaleString();
        b.dataset.head = String(OM.cq || '').trim() || OM.cneed ? `찾은 ${n}줄 전부 ` : `${n}줄 전부 `;
        b.textContent = b.dataset.head + (found.every(r => OM.csel.has(String(r.id))) ? '풀기' : '고르기');
    }
    function renderCash() {
        const box = $('om-ctw'); if (!box) return;
        AQ.draw = new Set();   // #880 주소 확인 = 그리기마다 한 번만
        const all = cashRows(), have = new Set(all.map(r => String(r.id)));
        OM.csel.forEach(id => { if (!have.has(id)) OM.csel.delete(id); });
        const big = all.length > CBIG_MIN, found = byRank(cashShown()), shown = cashPage(found), s = OM.ship, nIn = s && Array.isArray(s.cash_ids) ? s.cash_ids.length : null;
        $('om-prev-d').textContent = all.length ? `${all.length}줄${nIn != null ? ` · ${OM.shipDate ? md(OM.shipDate) + ' ' : ''}발주에 ${nIn}줄` : ''} · 현금파일과 합쳐서 대조해요` : '';
        $('om-cselbar').hidden = !shown.length;
        { const l = $('om-cselall'), t = l && l.parentNode.lastChild; if (t && t.nodeType === 3) t.textContent = big ? '이 쪽 전체 선택' : '전체 선택'; }   // #900 2-B 큰 표 = 보이는 쪽만
        cashAllBtn(big, found);
        const pb = $('om-prev-open'); if (pb) pb.textContent = all.length ? `현금 줄 ${all.length}` : '현금 줄';
        const nChk = all.filter(isCheck).length, nWait = all.filter(r => !isCheck(r) && isLater(r)).length, nPastC = all.filter(r => !isCheck(r) && isPast(r)).length, held = $('om-cheld');
        held.hidden = !(nChk || nWait || nPastC); held.textContent = [nChk ? `확인 안 된 ${nChk}줄은 안 들어가요` : '', nWait ? `날짜 대기 ${nWait}줄은 그날 들어가요` : '', nPastC ? `지난 날짜 ${nPastC}줄은 안 들어가요 · 줄을 눌러 발송일을 고쳐 주세요` : ''].filter(Boolean).join(' · ');
        if (!OM.list) box.innerHTML = OM.loading ? '<div class="om-skel" aria-hidden="true"></div>' : '';
        else if (!all.length) box.innerHTML = '<p class="om-empty"><b>현금 줄이 없어요</b><span>[주문입력]이나 입력삭제 주소 줄을 넣으면 여기에 쌓여요.</span></p>';
        else if (!shown.length) box.innerHTML = `<p class="om-empty"><b>「${esc(OM.cq.trim())}」 찾는 현금 줄이 없어요</b></p>`;
        else box.innerHTML = `<div class="om-prev-tw"><table class="om-prev-t om-ct${big ? ' dense' : ''}"><thead><tr><th class="ck"><label class="om-ck"><input type="checkbox" id="om-cselall2" data-csall="1" aria-label="${big ? '이 쪽 현금 줄 전체 선택' : '찾은 현금 줄 전체 선택'}"></label></th><th>수취인명</th><th>옵션정보</th><th>수량</th><th>수취인연락처1</th><th>배송지</th><th class="x"><span class="om-sr">지우기</span></th></tr></thead><tbody>${shown.map(cashRowHtml).join('')}</tbody></table></div>${big ? pagerHtml(found.length) : ''}`;
        (big ? shown : all).forEach(r => { if (!addrOkOf(r)) addrQueue(String(r.cells[8] || '').trim()); }); addrFailNote(); cneedSync();   // #900 2-B 큰 표 = 보이는 쪽 줄만 주소 검색   // #880-b 둔 줄은 검색 안 함   // #880 주소 확인 = 캐시에 없는 것만(찾기·체크로 다시 그려도 호출 0)
        cselSync();
    }
    async function onCash(e) {
        if (e.target.closest('label.om-ck, input')) return;   // 고르기 칸 = change 에서
        const pg = e.target.closest('.om-pg-b[data-pg]'); if (pg) { if (!pg.disabled) cashGo(pg.dataset.pg); return; }   // #900 2-B 쪽 넘기기
        const b = e.target.closest('[data-act]'), tr = e.target.closest('tr[data-id]'); if (!tr) return;
        const r = cashRows().find(x => String(x.id) === String(tr.dataset.id)); if (!r) return;
        if (b && b.dataset.act === 'del') { askDel([r], b); return; }
        editOpen(r);   // 줄 어디를 눌러도 고치기 카드(이름 단추 = 자판 길)
    }
    function undoShow(t, fn) { clearTimeout(OM.undoT); OM.undo = fn; $('om-undo-t').textContent = t; $('om-undo').hidden = false; OM.undoT = setTimeout(undoHide, 6000); }
    function undoHide() { clearTimeout(OM.undoT); OM.undo = null; const u = $('om-undo'); if (u) u.hidden = true; }
    function undoRun() { const fn = OM.undo; undoHide(); if (fn) fn(); }

    // ── #859 고른 줄 삭제 → #878 줄 ×·고른 것 [삭제] 모두 화면 안 확인 창 한 번 더(종전 두 번 누르기 대신) · 서버 길 = 줄 × 와 같음(비운 것 30일 · 되살리기 가능)
    function selSync() {
        const memo = memoRows(), n = OM.sel.size, all = $('om-selall'), b = $('om-ldel');
        if (all) { all.checked = !!memo.length && n === memo.length; all.indeterminate = n > 0 && n < memo.length; }
        const sn = $('om-seln'); if (sn) sn.textContent = n ? n + '줄 고름' : '';
        if (b) { b.disabled = !n || OM.delBusy; b.textContent = OM.delBusy ? '지우는 중…' : n ? `삭제 ${n}` : '삭제'; }
    }
    // 오른쪽 지우기 대상 = 지금 찾기에 보이는 줄 가운데 고른 것만(찾기 밖에 고른 줄은 안 지움 · 숫자도 보이는 것만)
    const cashPicked = () => cashShown().filter(r => OM.csel.has(String(r.id)));
    function cselSync() {
        const shown = cashShown(), n = OM.csel.size, nv = cashPicked().length, b = $('om-del');
        const pg = cashBig() ? cashPage(byRank(shown)) : shown, pv = pg === shown ? nv : pg.filter(r => OM.csel.has(String(r.id))).length;   // #900 2-B 큰 표 = 머리 칸은 이 쪽 기준
        ['om-cselall', 'om-cselall2'].forEach(id => { const all = $(id); if (all) { all.checked = !!pg.length && pv === pg.length; all.indeterminate = pv > 0 && pv < pg.length; } });
        const fb = $('om-callfound'); if (fb) fb.textContent = (fb.dataset.head || '') + (shown.length && nv === shown.length ? '풀기' : '고르기');
        const sn = $('om-cseln'); if (sn) sn.textContent = n ? (nv ? nv + '줄 고름' + (nv > pv ? ` · 다른 쪽 ${nv - pv}줄 포함` : '') : '') + (nv < n ? `${nv ? ' · ' : ''}찾기 밖 ${n - nv}줄은 안 지워요` : '') : '';   // #900 2-B 큰 표 = 다른 쪽에 고른 줄도 지움 대상이라 알림(작은 표는 pv = nv 라 글 그대로)
        if (b) { b.disabled = !nv || OM.delBusy; b.textContent = OM.delBusy ? '지우는 중…' : nv ? `현금 줄 삭제 ${nv}` : '현금 줄 삭제'; }
    }
    function askDel(rows, from) {
        rows = (rows || []).filter(Boolean); if (!rows.length || OM.delBusy) return;
        OM.ask = { rows, from: from || document.activeElement };
        const names = rows.slice(0, 3).map(r => nameOf(r) || (last4(numOf(r)) ? '…' + last4(numOf(r)) : '이름 없는 줄')).join(', ') + (rows.length > 3 ? ` 외 ${rows.length - 3}줄` : '');
        const orphans = orphansIfDel(rows);   // #935 지우는 입력삭제 줄에 붙은 주소 줄(남는 다른 입력삭제 줄에도 안 맞는 것)
        $('om-ask').classList.toggle('three', orphans.length > 0); $('om-ask-mid').hidden = !orphans.length; $('om-ask-yes').textContent = orphans.length ? '주소 줄도 같이 지우기' : '삭제';
        if (orphans.length) {
            OM.ask.orphans = orphans;
            $('om-ask-h').textContent = rows.length > 1 ? `고른 ${rows.length}줄(${names}) 삭제 · 그중 입력삭제 줄 때문에 주소 줄 ${orphans.length}개가 짝을 잃어요` : `입력삭제 줄을 지우면 주소 줄 ${orphans.length}개가 짝을 잃어요`;
            $('om-ask-s').textContent = orphans.slice(0, 3).map(r => nameOf(r) || '…' + last4(r.cells[10])).join(', ') + (orphans.length > 3 ? ` 외 ${orphans.length - 3}줄` : '') + ' · [줄만 지우기] = 주소 줄은 「입력삭제 풀림」으로 남아 다음 최종발주에서 확인 카드가 떠요 · 둘 다 「비운 것」에서 되살릴 수 있어요';
        } else {
            $('om-ask-h').textContent = `${rows.length}줄을 지우면 다음 발주에서 빠져요. 정말 삭제할까요?`;
            $('om-ask-s').textContent = names + ` · 「비운 것${OM.keepDays ? '(' + OM.keepDays + '일)' : ''}」에서 되살릴 수 있어요`;   // #905
        }
        $('om-ask-back').hidden = false; $('om-ask').hidden = false;
        hbPush('omask', () => askClose(false));
        requestAnimationFrame(() => $('om-ask-no').focus({ preventScroll: true }));
    }
    function askClose(hist) {
        const q = OM.ask; if (!q) return; OM.ask = null;
        $('om-ask').hidden = true; $('om-ask-back').hidden = true;
        if (hist) hbDrop('omask');
        const f = q.from; if (f && f.isConnected && !f.disabled) f.focus({ preventScroll: true });
    }
    function askYes() { const q = OM.ask; if (!q) return; askClose(true); delRows(q.orphans ? q.rows.concat(q.orphans) : q.rows); }   // #935 세 갈래 = [주소 줄도 같이 지우기]
    function askMid() { const q = OM.ask; if (!q) return; askClose(true); delRows(q.rows); }   // #935 [줄만 지우기] = 주소 줄은 「풀림」으로 남음
    // #935 지울 줄 가운데 입력삭제 줄의 번호에 붙은 주소 줄(「!」 없음 · K 또는 B = 그 번호 · 서비스 X) — 남는 다른 입력삭제 줄이 같은 번호면 안 잃음
    function orphansIfDel(rows) {
        const del = new Set(rows), gone = new Set(rows.filter(r => r.kind === 'line' && isIndivRow(r) && lineD(r).length >= 8).map(r => lineD(r)));
        if (!gone.size) return [];
        const stay = new Set((OM.list || []).filter(x => x.kind === 'line' && x.state === 'open' && !del.has(x) && isIndivRow(x) && lineD(x).length >= 8).map(x => lineD(x)));
        return cashRows().filter(r => r.state === 'open' && r.indiv && !r.service && !del.has(r) && [r.cells[10], r.cells[1]].map(digits).some(d => d && gone.has(d)) && ![r.cells[10], r.cells[1]].map(digits).some(d => d && stay.has(d)));
    }
    async function delRows(rows) {
        const ids = new Set(rows.map(r => String(r.id)));
        document.querySelectorAll('#om-list .om-item, #om-ctw tr[data-id]').forEach(li => { if (ids.has(li.dataset.id)) li.classList.add('going'); });
        OM.delBusy = true; selSync(); cselSync();
        const res = [];   // #900 2-A 고른 줄을 한꺼번에 지우면(500줄 = 동시 500요청) 서버 DB 연결이 꽉 참 → 10개씩 차례로(순서 = 고른 순서 · 결과 자리 그대로)
        for (let i = 0; i < rows.length; i += 10) res.push(...await Promise.all(rows.slice(i, i + 10).map(r => API.remove(r.id))));
        OM.delBusy = false;
        const done = rows.filter((r, i) => res[i].ok), bad = rows.length - done.length;
        done.forEach(r => { OM.sel.delete(String(r.id)); OM.csel.delete(String(r.id)); });
        OM.list = (OM.list || []).filter(r => !done.includes(r));
        renderList();
        if (bad) toast(errText(res.find(x => !x.ok), '지우지 못했어요') + (done.length ? ` · ${done.length}줄은 지웠어요` : ''));
        if (done.length) {
            const t = done.length === 1 ? '지웠어요 · ' + (nameOf(done[0]) || (last4(numOf(done[0])) ? '…' + last4(numOf(done[0])) : '한 줄')) : `${done.length}줄 지웠어요`;
            undoShow(t, async () => { const ys = await Promise.all(done.map(r => API.restore(r.id))); if (ys.some(y => !y.ok)) toast(errText(ys.find(y => !y.ok), '되돌리지 못했어요')); load(); });
        }
        loadShip();
    }

    // ── for-ship = 오른쪽 머리 「M/D 발주에 n줄」 숫자에만 씀(메모 칸 글은 왼쪽 상자 · #879) ─────
    async function loadShip() {
        if (!OM.shipDate) return;
        const res = await API.forShip(OM.shipDate);
        OM.ship = res.ok ? res.body : null; renderPrev();
    }
    function renderPrev() { renderCash(); }
    function prevShow(on, hist) {
        if (!!on === OM.prevOpen) return;
        OM.prevOpen = !!on; OM.el.classList.toggle('prev-open', OM.prevOpen);
        if (on) { renderPrev(); hbPush('omprev', () => prevShow(false, false)); $('om-prev-x').focus({ preventScroll: true }); }
        else { if (hist) hbDrop('omprev'); const b = $('om-prev-open'); if (b && phoneW()) b.focus({ preventScroll: true }); }
    }

    // ── 정리 결과 카드 ────────────────────────────────
    function cardOpen(c) {
        try { calHolLoad(); } catch (e) { /* 휴무일 못 읽음 = 지난 날만 막음 */ }   // #1167 첫 누름 전에 휴무일 목록(첫 누름에 휴무일이 통과하던 틈)
        // #1157(대표 11/15 「매칭 주소 카드 → 뒤로가기 → 입력삭제 창에서 또 뒤로가기 = 앱 꺼짐」) 판에서 연 줄 카드 = 판의 기록 칸은 두고 그 위에 칸 하나(omcard2)
        //   종전 = 판 칸을 되돌리고 줄 카드 칸을 새로 쌓음 → 뒤로가기로 판에 돌아올 때 판 칸을 popstate 안에서(사람 손 없이) 다시 쌓음 → 크롬이 그 앞 칸(목록)을 「건너뛸 칸」으로 찍어 다음 뒤로가기가 메모함·앱까지 빠짐
        const onPanel = !!(c.back && OM.card && OM.card === c.back);
        c.hk = onPanel ? 'omcard2' : 'omcard';
        if (onPanel) { optClose(false); OM.card = null; }   /* 판은 닫지 않고 감춤(기록 칸 그대로 · 돌아올 때 pxBackOpen 이 그 칸을 다시 씀) */
        else if (OM.card) cardClose(true);   // 앞 카드가 떠 있으면 먼저 닫음(기다리던 창구 요청은 취소·지움)
        c.rows.forEach(r => {   // #850-c 번호 = 000-0000-0000 꼴로 보이게(전화번호 꼴만 · 주문번호 그대로) — 「처음 값」보다 먼저(고친 것으로 안 셈)
            if (r.kind === 'line') { const k = telShow(r.key); if (k !== r.key) { r.key = k; r.line = [r.ship_date ? md(r.ship_date) : '', r.key, r.note, r.plat].join('\t'); } }
            else { [1, 6, 7, 10].forEach(i => { r.cells[i] = telShow(r.cells[i]); }); if (senderTelSame(r)) r.cells[1] = ''; if (c.mode !== 'edit') tailFromNote(r); }   // #856 손님 글의 사이즈·과수 = 미리 고름(처음 값으로 셈)   // #927 B = K(서버가 채운 값) = 빈 칸으로 보임 · 저장 '' = 서버가 다시 K
        });
        c.orig = clone(c.rows); c.dirty = false; c.confirm = false;
        OM.card = c; OM.lastFocus = document.activeElement;
        if (!OM.catalog) loadCatalog();
        renderCard(); lkAll(); listRefreshCard(c);   // #935
        $('om-card').hidden = false; $('om-card-back').hidden = false;
        hbPush(c.hk, () => cardClose(false, true));
        if (c.wait) setTimeout(waitTick, 1000);
        requestAnimationFrame(() => { const f = $('om-card').querySelector('.om-f.blank input, .om-f.blank textarea, .om-f.blank .om-combo') || $('om-card-save'); if (f) f.focus({ preventScroll: !phoneW() }); });
    }
    // fromHist = 뒤로가기로 이미 기록이 빠진 경우 · force = 묻지 않고 닫기
    const cardBoxDirty = c => c.rows.some(r => [r._bx].concat(Object.values(r._xo || {}).map(o => o && o.bx)).some(bx => bx && bx._0 != null && JSON.stringify(boxClean(bx)) !== bx._0));   // #1298 ② 박스 판(박스별 입력) 칸만 고친 것도 닫을 때 묻기
    function cardClose(force, fromHist) {
        const c = OM.card; if (!c) return;
        if (CAL.inp) calClose(false);   // #1169 달력이 뜬 채 카드 뒤로가기 = 달력부터 닫고 종전대로(묻기 포함)
        if (!force && c.ceAsk) { c.ceAsk = null; renderConfirm(); if (fromHist) setTimeout(() => { if (OM.card === c) hbPush(c.hk || 'omcard', () => cardClose(false, true)); }, 0); return; }   // #1290 ② 묻는 판이 뜬 채 ×·뒤로가기 = 그 판만 닫힘(카드·[저장] 그대로)
        if (!force && (c.dirty || c.fileN || cardBoxDirty(c)) && !c.confirm) {   // #895 파일로 넣은 줄 = 고친 것으로 셈(닫을 때 묻기)
            c.confirm = true; renderConfirm();
            if (fromHist) setTimeout(() => { if (OM.card === c) hbPush(c.hk || 'omcard', () => cardClose(false, true)); }, 0);   // 뒤로가기로 빠진 칸을 다시 쌓는다(아직 닫지 않음) — 다음 틱에: 기록 쪽이 칸을 닫는 고리를 다 돈 뒤(안에서 쌓으면 그 고리가 바로 또 닫음)
            return;
        }
        optClose(false); calClose(false); CAL.nat = null;   // #1167 OS 날짜 칸 초점 채로 닫힘 = 다시 그리기 보류가 남지 않게
        if (c.wait) { const id = c.wait.id; c.wait = null; API.previewDel(id); }   // 정리 중에 닫음 = 그 요청 취소(손님 글 지움)
        OM.card = null;
        if (c.aseq && !c._aseqGo) OM.aseq = null;   // #880-b 이어서 확인 중에 그냥 닫음 = 멈춤
        const card = $('om-card'), back = $('om-card-back'); if (card) { card.hidden = true; card.innerHTML = ''; card.classList.remove('om-card-wide'); } if (back) back.hidden = true;
        if (!fromHist) hbDrop(c.hk || 'omcard');
        if (c.back) { const p = c.back; c.back = null; Promise.resolve().then(() => pxBackOpen(p)); }   // #1142 판에서 연 줄 카드 = 닫거나 저장하면 판으로(다른 카드가 바로 열리면 안 돌아감 · pxBackOpen 이 OM.card 를 봄)
        // 초점은 창 안으로만 되돌린다(문자 대화에서 왔으면 그 단추는 창 뒤 — 거기로 가면 다음 Esc·Tab 이 뒤 화면으로 샘)
        const ret = OM.lastFocus && OM.lastFocus.isConnected && OM.el.contains(OM.lastFocus) ? OM.lastFocus : (phoneW() ? $('om-close') : $('om-raw'));
        if (ret && !OM.el.hidden) try { ret.focus({ preventScroll: true }); } catch (e) { /* 그대로 */ }
    }
    function renderConfirm() {
        const f = $('om-card').querySelector('.om-card-f'); if (!f) return;
        const c = OM.card;
        f.innerHTML = c.confirm
            ? `<p class="om-confirm" id="om-confirm-t" role="alert"><b>저장 안 하고 닫을까요?</b> 고친 내용이 사라져요.</p><button type="button" class="om-btn" data-cact="keep">계속 고치기</button><button type="button" class="om-btn danger" data-cact="discard">저장 안 하고 닫기</button>`
            : footHtml();
        const d = f.querySelector(c.confirm ? '[data-cact="keep"]' : '#om-card-save'); if (d) d.focus({ preventScroll: true });
    }
    function renderDup() {   // #850-f 같은 번호 같은 종류 줄이 이미 있음 — 바꿀지 묻기(발 칸에)
        const f = $('om-card').querySelector('.om-card-f'), q = OM.card && OM.card.dupAsk; if (!f || !q) return;
        const items = q.diff.map(x => `<li><b>${esc(telShow(q.rows[x.i].key))}</b> 이미 ${esc(x.kind)} 줄이 있어요 · 「${esc(lineView(x.olds[0].note))}」${x.olds[0].ship_date ? ' ' + esc(md(x.olds[0].ship_date)) : ''} → 「${esc(lineView(q.rows[x.i].note))}」${q.rows[x.i].ship_date ? ' ' + esc(md(q.rows[x.i].ship_date)) : ''}</li>`).join('');
        f.innerHTML = `<div class="om-confirm om-dup" role="alert"><b>새 것으로 바꿀까요?</b><ul>${items}</ul>${q.same.length ? `<small>똑같은 줄 ${q.same.length}개는 이미 있어 빼고 저장해요</small>` : ''}</div><button type="button" class="om-btn" data-cact="dupkeep">취소</button><button type="button" class="om-btn primary" data-cact="dupswap">바꾸기</button>`;
        const d = f.querySelector('[data-cact="dupswap"]'); if (d) d.focus({ preventScroll: true });
    }
    function renderCeAsk(noFocus) {   // #1290 ② [고객정보수정] 새로 넣기 · 같은 번호 열린 기사님 글 줄 1개 = 발 칸에 한 번 묻기(뒤로가기 기록 안 씀 · 닫기·Esc·뒤로가기 = 이 판만 닫힘 → [저장] 그대로)
        const f = $('om-card').querySelector('.om-card-f'), q = OM.card && OM.card.ceAsk; if (!f || !q) return;
        f.innerHTML = `<div class="om-confirm om-dup om-ceask" role="alert"><b>이 번호에 이미 메모 줄이 있어요 · 그 줄을 이 내용으로 바꿀까요?</b><ul><li>「${esc(cut1(q.note, 60))}」</li></ul><small>[바꾸기] = 그 줄의 글은 이 내용으로 바뀌어요(새 줄 없음) · [따로 넣기] = 그 줄은 그대로 두고 새 줄로 저장</small></div><button type="button" class="om-btn" data-cact="ceaskx">닫기</button><button type="button" class="om-btn" data-cact="ceasksep">따로 넣기</button><button type="button" class="om-btn primary" data-cact="ceaskswap">바꾸기</button>`;
        const d = !noFocus && f.querySelector('[data-cact="ceaskswap"]'); if (d) d.focus({ preventScroll: true });
    }
    async function loadCatalog() {
        const res = await API.catalog();
        const set = new Set(); if (res.ok && res.body && res.body.byPartner) Object.values(res.body.byPartner).forEach(a => (a || []).forEach(n => n && set.add(n)));
        OM.catalog = [...set].sort((a, b) => a.localeCompare(b, 'ko'));
        if (OM.opt) optRender();
    }
    const fid = (ri, f) => `om-f-${ri}-${f.kind === 'shipdate' ? 'date' : f.i != null ? 'c' + f.i : f.k}`;
    const getV = (r, f) => f.kind === 'outk' ? String(r.out_k_set || '') : f.kind === 'shipdate' ? (r.ship_date ? md(r.ship_date) : '') : f.kind === 'sender' ? (r.kind === 'cash' && r.indiv ? senderDrim(r.cells[0]) : senderShow(r.cells[0])) : valOf(r, f);   /* #1143(대표 11/14) 입력삭제 주소 줄 = 이름만 저장돼 있어도 「○○ 드림」으로 보임(「!」 없음 · 서버도 같은 판정) */
    function setV(r, f, v) {
        if (f.i === 4) delete r._gwaDraft;   /* #1336 품목 칸을 되돌리거나 다시 고르면 못 읽은 과수 글도 버림 */
        if (f.kind === 'shipdate') { const iso = toIso(v); r.ship_date = iso === undefined ? r.ship_date : iso; r._dateBad = iso === undefined; }
        else if (f.kind === 'outk') r.out_k_set = String(v || '').trim() || null;   /* #1153 빈칸 = null(서버 = 입력삭제 번호로) */
        else if (f.kind === 'sender') r.cells[0] = senderShow(v);   // #863 이름만 보냄(「!」 = 서버가 맨 뒤에)
        else if (r.kind === 'cash') r.cells[f.i] = v; else r[f.k] = v;
        if (r.kind === 'line') r.line = [r.ship_date ? md(r.ship_date) : '', r.key, r.note, r.plat].join('\t');
    }
    // #856 현금 줄 품목 꼬리 = 최종발주와 같은 글자(옵션 끝 「 2S사이즈로!」 · 「 15과로!」 · final-order sizeItem·tailNorm 과 같은 규칙)
    //   사이즈 = 귤 로얄과(선물용 제외) · 과수 = 선물용 만감류(황금향·한라봉·레드향·천혜향 · 카라향·하우스·타이벡 선물 X = jeju-gift-size-rule)
    // #1336(대표 12/2) 과수 범위 「16~18과로!」·「16-18과로!」(파일에 친 글자 그대로 · 「!!」도) — 종전 = 파일 올리기에서 범위 꼬리가 안내 없이 빠졌다
    const OPT_TAIL = /\s+((?:2S|S|M)사이즈로!{1,2}|\d{1,2}(?:\s*[~∼～〜-]\s*\d{1,2})?과로!{1,2})\s*$/;
    //   칸에 친 과수 글 → '16' · '16~18' · '' (못 읽음) · 범위 = 앞<뒤 · 1~40 · max = 숫자 하나일 때 상한
    const gwaVal = (v, max) => { const t = String(v == null ? '' : v).trim().replace(/\s+/g, ''); let m;
        if ((m = t.match(/^(\d{1,2})[~∼～〜-](\d{1,2})(?:과(?:로)?)?!?$/))) { const a = Number(m[1]), b = Number(m[2]); return a >= 1 && a < b && b <= 40 && b - a <= 10 ? a + '~' + b : ''; }
        if ((m = t.match(/^0*(\d{1,2})(?:과(?:로)?)?!?$/))) { const n = Number(m[1]); return n >= 1 && n <= (max || 99) ? String(n) : ''; } return ''; };
    const gwaKeep = v => String(v || '').replace(/[^0-9~∼～〜-]/g, '');   // 칸에 남길 글자(숫자·물결·하이픈)
    const GWA_IN = 'inputmode="tel" maxlength="7"';   // 폰 자판 = 숫자 + 하이픈
    const gwaShow = t => (String(t || '').match(/^(\d{1,2}(?:\s*[~∼～〜-]\s*\d{1,2})?)과로!*$/) || [])[1] || '';
    // 이번에 친 칸만 막는다(옛 값·파일 값은 안 건드리면 통과) · 못 읽는 글은 들고 있다가(_gwaDraft) 다시 그려도 그 글로 · x = 줄(현금 품목 꼬리)·박스·다른 품목 주문
    const gwaDraft = (x, el, v, good) => { if (String(v || '').trim() && !good) { x._gwaDraft = v; el.setAttribute('data-gwabad', ''); } else { delete x._gwaDraft; el.removeAttribute('data-gwabad'); } };
    const gwaBad = x => x && x._gwaDraft ? ' data-gwabad' : '';
    const gwaV = (x, v) => x && x._gwaDraft ? x._gwaDraft : v;
    function gwaBadIn() { return [...$('om-card').querySelectorAll('input[data-gwabad]')].find(x => !x.closest('.om-boxrow.off')) || null; }
    const optBase = v => dongSplit(v).base.replace(OPT_TAIL, '').trim();
    const optTail = v => (dongSplit(v).base.match(OPT_TAIL) || [])[1] || '';
    // #1368 동봉물 꼬리(「… -동봉물 이름」 = final-order-core splitDong · 맨 끝) — 「동봉물」 글자 없으면 아래 셋은 종전과 같음
    const dongSplit = v => (window.FinalOrderCore && window.FinalOrderCore.splitDong ? window.FinalOrderCore.splitDong(String(v || '')) : { base: String(v || ''), dong: '' });
    const dongOf = v => dongSplit(v).dong;
    // 칸에서 이름을 넣을 때 = 옛 동봉물 조각(거꾸로·하이픈 없음 포함)을 걷어내고 사이즈·과수 꼬리만 남김 → 끝에 한 번만 붙임
    const dongWipe = v => { const s = String(v || ''), i = s.search(/\s*[-(（]?\s*동봉물/); if (i < 0) return s; const tm = s.slice(i).match(/\s((?:2S|S|M)사이즈로!{1,2}|\d{1,2}(?:\s*[~∼～〜-]\s*\d{1,2})?과로!{1,2})/); return s.slice(0, i).trim() + (tm ? ' ' + tm[1] : ''); };
    const dongClean = v => String(v || '').replace(/[^0-9A-Za-z가-힣&.()（） ]/g, '').replace(/\s+/g, ' ').trim().slice(0, 20);
    const sizeItem = s => /귤/.test(s) && /로얄과/.test(s) && !/선물용/.test(s);
    const gwaItem = s => /황금향|한라봉|레드향|천혜향/.test(s) && /선물/.test(s);
    const tailFits = (base, t) => !t || (/사이즈로!+$/.test(t) ? sizeItem(base) : /과로!+$/.test(t) ? gwaItem(base) : false);
    const withOptTail = (base, t, dong) => { const d = dong != null ? dong : dongOf(base); return optBase(base) + (t ? ' ' + t : '') + (d ? ' -동봉물 ' + d : ''); };   // #1368 dong 안 주면 base 의 동봉물 꼬리 그대로
    // 손님 글(AI·규칙이 배송메세지 칸에 둔 「S사이즈로」·「15과」)로 미리 고름 → 그 말은 배송메세지에서 뺌(옵션 꼬리로 옮김)
    function tailFromNote(r) {
        if (r.kind !== 'cash' || optTail(r.cells[4])) return;
        const base = optBase(r.cells[4]), note = String(r.cells[9] || '');
        let m, t = '';
        if (sizeItem(base) && (m = note.match(/(^|[^0-9A-Za-z])(2S|S|M)\s*사이즈\s*(?:로)?\s*!?/i))) t = m[2].toUpperCase() + '사이즈로!';
        // 과수 = 「15과」 뒤가 로·수·끝·빈칸·문장부호일 때만(「2 과일상자」는 안 집음)
        else if (gwaItem(base) && (m = note.match(/(^|[^0-9])(\d{1,2}(?:\s*[~∼～〜-]\s*\d{1,2})?)\s*과수?(?=로|$|[\s!.,])\s*(?:로)?\s*!*/))) { const gv = gwaVal(m[2]); t = gv ? gv + '과로!' : ''; }   /* #1336 범위 · 거꾸로·41↑ 은 안 집음 */
        if (!t) return;
        r.cells[4] = withOptTail(base, t, dongOf(r.cells[4]));
        r.cells[9] = (note.slice(0, m.index) + m[1] + note.slice(m.index + m[0].length)).replace(/\s{2,}/g, ' ').replace(/^[\s·,.]+|[\s·,]+$/g, '').trim();
    }
    // #1368 동봉물 칸 = 품목을 고른 현금·주소 줄마다(단체 고객 동봉물 이름 · 비우면 뗌 · 치는 동안 칸 글은 안 바꿈)
    function dongHtml(ri, r) {
        if (!String(r.cells[4] || '').trim()) return '';
        const v = dongOf(r.cells[4]);
        return `<div class="om-tailrow om-dongrow"><label class="om-tail-l" for="om-f-${ri}-dong">동봉물</label><input id="om-f-${ri}-dong" class="om-dong" maxlength="20" autocomplete="off" placeholder="예) 현대해상" data-ri="${ri}" data-fdong="1" value="${esc(v)}"><small class="om-tail-h">단체 동봉물이 있을 때만 이름 · 양식 옵션 끝에 「-동봉물 이름」으로 나가요</small></div>`;
    }
    function tailHtml(ri, r) { return tailHtml0(ri, r) + dongHtml(ri, r); }
    function tailHtml0(ri, r) {
        const base = optBase(r.cells[4]), t = optTail(r.cells[4]);
        if (sizeItem(base)) return `<div class="om-tailrow"><span class="om-tail-l" id="om-tl-${ri}">사이즈</span><div class="om-seg om-tail" role="radiogroup" aria-labelledby="om-tl-${ri}">${[['2S사이즈로!', '2S'], ['S사이즈로!', 'S'], ['M사이즈로!', 'M'], ['', '없음']].map(([v, l]) => `<button type="button" role="radio" class="om-seg-b" data-cact="tail" data-ri="${ri}" data-v="${v}" aria-checked="${t === v ? 'true' : 'false'}">${l}</button>`).join('')}</div></div>`;
        if (gwaItem(base)) return `<div class="om-tailrow"><label class="om-tail-l" for="om-f-${ri}-gwa">과수</label><input id="om-f-${ri}-gwa" class="om-gwa" ${GWA_IN} placeholder="예) 15"${gwaBad(r)} data-ri="${ri}" data-ftail="1" value="${esc(gwaV(r, gwaShow(t)))}"><span class="om-tail-s">과로!</span><small class="om-tail-h">비우면 과수 지정 안 함 · 범위는 16~18 또는 16-18</small></div>`;
        return '';
    }
    const fieldsOf = r => (r.kind === 'cash' ? CASH_FIELDS : LINE_FIELDS).concat([{ kind: 'shipdate', label: '발송일', hint: '비우면 다음 발주', ph: '예) 10/30' }]);
    function fieldHtml(ri, r, f) {
        const v = getV(r, f), o = getV(origOf(ri) || r, f), id = fid(ri, f), lockK = r.kind === 'cash' && f.i === 10 && kLocked(ri, r);
        const blank = !r._new && f.need && !String(v).trim();
        const why = blank ? fieldWhy(r, f) : (f.kind === 'shipdate' && r._dateBad ? '날짜를 못 읽었어요 · 예) 10/30' : '');
        const changed = String(v) !== String(o);
        const undo = `<button type="button" class="om-undo1" data-cact="undo1" data-ri="${ri}" data-f="${esc(id)}" aria-label="${esc(f.label)} 처음 값으로" title="처음 정리한 값으로"${changed ? '' : ' hidden'}>${ICON_UNDO}<span>처음 값</span></button>`;
        let input;
        const aria = `${blank ? ' aria-invalid="true"' : ''} aria-describedby="${id}-w"`;
        if (f.kind === 'option') {
            input = `<button type="button" class="om-combo" id="${id}" data-cact="opt" data-ri="${ri}" aria-haspopup="dialog"${aria}><span>${v ? esc(shortOpt(optBase(v))) + (OM.catalog && !OM.catalog.includes(optBase(v)) ? ' <em>목록에 없음</em>' : '') : '<i>품목 고르기</i>'}</span>${ICON_DOWN}</button>` + (r.kind === 'cash' ? tailHtml(ri, r) : '');   // #856 사이즈·과수 꼬리
        } else if (f.kind === 'qty') {
            input = `<div class="om-step${qtyCls(v)}"><button type="button" class="om-btn icon" data-cact="step" data-d="-1" data-ri="${ri}" aria-label="수량 하나 빼기">−</button><input id="${id}" inputmode="numeric" pattern="[0-9]*" data-ri="${ri}" data-fi="${f.i}" value="${esc(v)}"${aria}><button type="button" class="om-btn icon" data-cact="step" data-d="1" data-ri="${ri}" aria-label="수량 하나 더하기">+</button></div>`;
        } else if (f.kind === 'area') {
            input = `<textarea id="${id}" rows="2" data-ri="${ri}" data-fi="${f.i}"${aria}>${esc(v)}</textarea>` + (r.kind === 'cash' && f.i === 8 ? `<p class="om-addr" id="om-addr-${ri}" role="status" aria-live="polite" data-k="${addrKind(r)}">${addrHtml(r, ri)}</p>` : '');
        } else if (f.kind === 'platform') {
            input = `<div class="om-seg" role="radiogroup" aria-label="${esc(f.label)}">${PLATS.concat(OM.card && OM.card.mode === 'edit' ? [] : [CASH_PLAT]).map(p => `<button type="button" role="radio" class="om-seg-b" data-cact="plat" data-ri="${ri}" data-v="${esc(p)}" aria-checked="${v === p ? 'true' : 'false'}">${p}</button>`).join('')}</div><p class="om-lk" id="om-lk-${ri}" role="status" aria-live="polite" data-k="${lkKind(r)}">${lkHtml(r, ri)}</p><div class="om-orders" id="om-ord-${ri}">${ordHtml(r, ri)}</div><div class="om-boxp" id="om-box-${ri}">${r.kind === 'line' ? boxPanelHtml(r, ri) : ''}</div><div class="om-boxp" id="om-xbox-${ri}">${r.kind === 'line' ? xboxPanelHtml(r, ri) : ''}</div>`;
        } else {
            const at = f.kind === 'outk' ? 'data-fo="1"' : f.kind === 'shipdate' ? 'data-fd="1"' : f.kind === 'sender' ? 'data-fs="1"' : f.i != null ? `data-fi="${f.i}"` : `data-fk="${f.k}"`;
            if (f.kind === 'shipdate' && calOn()) input = calInput(`id="${id}" data-ri="${ri}" ${at} data-omcal="fd"${aria}`, r.ship_date, '다음 발주', '', false);   /* #1161 달력 칸(보이는 글 「11/16(월)」 · 값 = r.ship_date) */
            else if (lockK) input = `<div class="om-telrow"><input id="${id}" class="om-locked" inputmode="tel" data-ri="${ri}" ${at} value="${esc(v)}" readonly aria-readonly="true" aria-describedby="${id}-lk"></div><p class="om-lock-n" id="${id}-lk">묶여 있는 동안은 못 바꿔요 · 풀려면 [현금으로 변경하기]</p>`;   /* #1153 매칭 열쇠 = 잠금 · [수취인과 동일] 없음 */
            else {
                input = `<input id="${id}" ${f.kind === 'tel' || f.kind === 'outk' ? 'inputmode="tel" ' : ''}${f.ph ? `placeholder="${esc(f.ph)}" ` : ''}data-ri="${ri}" ${at} value="${esc(v)}"${aria}>`;
                if (r.kind === 'cash' && f.i === 10) input = `<div class="om-telrow">${input}${sameBtn(r, ri)}</div>`;   // #862 구매자 연락처 = 받는 분 연락처 그대로 넣기
                if (f.kind === 'outk') input += `<p class="om-lock-n om-outk-h">안내 받을 번호가 다르면 여기에 넣어요</p>`;
            }
        }
        const wide = f.kind === 'area' || f.kind === 'option' || f.kind === 'platform' || (r.kind === 'line' && f.k === 'note');
        return `<div class="om-f${blank ? ' blank' : ''}${wide ? ' wide' : ''}${f.kind === 'qty' ? ' qty' : ''}${r.kind === 'cash' ? ' fk-' + (f.kind === 'shipdate' ? 'ship' : f.i != null ? f.i : f.k) : ''}${lockK ? ' om-f-lock' : ''}" data-fwrap="${esc(id)}"><div class="om-f-l"><label for="${id}">${lockK ? `${ICON_LOCK}구매자 번호 <small>입력삭제 매칭(고정)</small>` : `${esc(f.label)}${f.hint ? ` <small>${esc(f.hint)}</small>` : ''}`}</label>${lockK ? '' : undo}</div>${input}<p class="om-f-w" id="${id}-w">${esc(why)}</p></div>`;
    }
    // #1152(대표 11/14 「수취인 입력란 크게 · 구매자번호·보내는이 변경과 구분」) 현금 줄 칸 = 묶음 넷(품목·수량 → 받는 분 → 주문한 분 → 배송메세지·발송일) + 아래 「보내는이 변경」 묶음
    //   칸 차례(탭 순서)·id·저장·판정 = 종전 그대로(묶음 틀만 씌움) · 받는 분 묶음만 옅은 인디고 바탕 + 칸 한 단계 크게
    // #1153 잠금 기준 = 고치기 카드 · 저장된 줄이 입력삭제에 묶임(indiv · 서비스 아님 · 풀림 아님 = lostOf) — 서버 잠금과 같은 판정 · 풀린 줄·현금 줄·새 줄은 종전
    function kLocked(ri, r) { const c = OM.card, o = origOf(ri) || r; return !!(c && c.mode === 'edit' && o && o.kind === 'cash' && o.indiv && !o.service && o.id != null && !lostOf(o, indivLineKeys())); }
    // #1158(대표 11/15) 체험장 체크 = 맨 위(옵션정보 위) · 배송메세지·발송일 = 받는 분 묶음 안(받는 분 배송메모) · 보내는 분 = 따뜻한 색 묶음(cashSendHtml) · 주문한 분 = 회색
    //   화면 순서 = 탭 순서 = 체험장 → 품목 → 수량 → 받는 분 → 연락처 → 배송지 → 배송메세지 → 발송일 → 구매자 연락처 → 보내는 분… (종전 = 구매자 연락처가 배송메세지 앞 · 체험장은 묶음 뒤)
    const ICON_RECV = '<svg class="om-grp-i" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 8l-9-5-9 5v8l9 5 9-5z"/><path d="M3 8l9 5 9-5M12 13v8"/></svg>';
    const ICON_SEND = '<svg class="om-grp-i" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 12v9H4v-9M2 7h20v5H2zM12 21V7"/><path d="M12 7H7.5a2.5 2.5 0 010-5C11 2 12 7 12 7zM12 7h4.5a2.5 2.5 0 000-5C13 2 12 7 12 7z"/></svg>';
    const ICON_BUYER = '<svg class="om-grp-i" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0116 0"/></svg>';
    function cashGroupsHtml(ri, r) {
        const F = fieldsOf(r).filter(f => !f.more), by = k => F.find(f => (k === 'ship' ? f.kind === 'shipdate' : f.i === k)), h = ks => ks.map(by).filter(Boolean).map(f => fieldHtml(ri, r, f)).join('');
        const grp = (cls, id, ic, t, s, ks, extra) => `<div class="om-grp ${cls}" role="group" aria-labelledby="${id}"><p class="om-grp-h" id="${id}">${ic}${t}${s ? ` <small>${s}</small>` : ''}</p><div class="om-grid cash ${cls}-g${extra ? ' ' + extra : ''}">${h(ks)}${extra ? fieldHtml(ri, r, OUTK_F) : ''}</div></div>`;
        const rest = F.filter(f => ![4, 5, 3, 6, 8, 9, 10].includes(f.i) && f.kind !== 'shipdate');   /* 새 칸이 생기면 맨 아래 칸 묶음으로(지금은 없음) */
        return expRowHtml(OM.card, r, ri)
            + `<div class="om-grid cash om-g-what">${h([4, 5])}</div>`
            + grp('om-grp-recv', `om-gh-r-${ri}`, ICON_RECV, '받는 분 정보', '택배가 가는 곳 · 배송메모', [3, 6, 8, 9, 'ship'])
            + grp('om-grp-buyer', `om-gh-b-${ri}`, ICON_BUYER, '주문한 분 정보', '', [10], kLocked(ri, r) ? 'om-g-lock' : '')   /* #1153 묶인 줄 = 구매자 번호 잠금 + 택배 양식 구매자 연락처 */
            + (rest.length ? `<div class="om-grid cash om-g-etc">${rest.map(f => fieldHtml(ri, r, f)).join('')}</div>` : '');
    }
    const cashSendHtml = (ri, r) => `<details class="om-more om-grp-send"${senderShow(r.cells[0]) || r.cells[12] || senderTelOwn(r) ? ' open' : ''}><summary><span class="om-send-t">${ICON_SEND}<b>보내는 분 정보</b> <small>선물로 보낼 때 · 보내는이 변경(클릭)</small></span>${ICON_DOWN}</summary><div class="om-grid cash-more">${CASH_FIELDS.filter(f => f.more).map(f => fieldHtml(ri, r, f)).join('')}</div></details>`;
    const sameBtn = (r, ri) => `<button type="button" class="om-btn om-same" data-cact="same" data-ri="${ri}"${String(r.cells[6] || '').trim() ? '' : ' disabled'} title="받는 분 연락처를 그대로 넣어요">수취인과 동일</button>`;
    const footHtml = () => { const n = blankN(); if (OM.card && OM.card.wait) return `<button type="button" class="om-btn" data-cact="cancel">취소</button><button type="button" class="om-btn primary" id="om-card-save" data-cact="save" disabled>정리 중… <small>끝나면 저장할 수 있어요</small></button>`; return `<button type="button" class="om-btn" data-cact="cancel">취소</button><button type="button" class="om-btn primary${saveBlocked() ? ' om-blocked' : ''}" id="om-card-save" data-cact="save"${saveBlocked() ? ' aria-disabled="true"' : ''}>${saveLabel(n)}</button>`; };
    // #868 막힌 저장(입력삭제 받는 분 번호·번호 확인 중) = 회색·흐림 + aria-disabled · 누르면 그대로 안내+초점(disabled 를 안 씀 = 눌러서 이유를 들을 수 있게) · 풀리면 원래 색
    const saveBlocked = () => indivPendAt() >= 0 || indivBadAt() >= 0;
    function saveSync(sv) { if (!sv) return; const b = saveBlocked(); sv.classList.toggle('om-blocked', b); if (b) sv.setAttribute('aria-disabled', 'true'); else sv.removeAttribute('aria-disabled'); }
    const saveLabel = n => indivPendAt() >= 0 ? '번호 확인 중…' : indivBadAt() >= 0 ? '저장 <small>입력삭제 번호를 구매자 번호로 바꿔 주세요</small>' : n ? '저장 <small>빈칸은 「확인」으로 남아요</small>' : (OM.card.mode === 'edit' ? (editPairJob(OM.card) || normDirty(OM.card) || svcDirty(OM.card) || cashJobs(OM.card).length || OM.card.toCash ? `고친 대로 저장 <small>${[editPairJob(OM.card) ? `+ ${editPairJob(OM.card).ids.length}줄 짝짓기` : '', normDirty(OM.card) ? `+ 일반발송 ${OM.card.norm.sel.size}건` : '', svcDirty(OM.card) ? `+ 서비스 ${svcJobs(OM.card).length}줄` : '', cashJobs(OM.card).length ? `+ 현금으로 ${cashJobs(OM.card).length}줄` : '', OM.card.toCash ? '+ 현금으로 변경' : ''].filter(Boolean).join(' ')}</small>` : '고친 대로 저장') : '저장');   // #867 · #934-b 고치기 카드에서 체크한 짝도 저장 단추로
    const blankN = () => OM.card ? OM.card.rows.reduce((s, r) => s + blanksOf(r, true).length + (addrBad(r) ? 1 : 0), 0) : 0;   // #850-g 주소 확인 안 됨 = 빈칸 1
    // #900 2-B 줄이 50장 넘는 카드(파일 1,500줄) = 앞에서부터 50장씩 그림 + 「더 보기」 · 위에 「빈칸 n줄 → 첫 빈칸으로」 · 50장 이하 = 종전 그대로
    //   그리는 줄은 늘 앞부분(0 ~ shown) = 줄 번호(ri)와 .om-rowcard 순서가 같음(touched·lkPaint 등 종전 길 그대로) · 안 그린 줄의 칠하기는 칸이 없어 조용히 건너뜀
    const CARD_PAGE = 50;
    const rowBlank = r => !r._new && (blanksOf(r, true).length > 0 || addrBad(r));
    const cardBig = c => !!c && c.rows.length > CARD_PAGE;
    const cardShownN = c => cardBig(c) ? Math.min(c.rows.length, Math.max(CARD_PAGE, c.shown | 0)) : c.rows.length;
    function cardReveal(c, ri) { if (!cardBig(c) || ri < cardShownN(c)) return false; c.shown = Math.ceil((ri + 1) / CARD_PAGE) * CARD_PAGE; renderCard(); return true; }
    function jumpHtml(c) {
        if (!cardBig(c)) return '';
        const n = c.rows.filter(rowBlank).length;
        return `<div class="om-jump${n ? '' : ' ok'}" id="om-jump"><span id="om-jump-t">${n ? `빈칸 있는 줄 ${n.toLocaleString()}개 · 앞에 모아 뒀어요` : `빈칸 있는 줄 없음 · ${c.rows.length.toLocaleString()}줄`}</span><button type="button" class="om-btn sm" data-cact="jumpblank"${n ? '' : ' hidden'}>빈칸 ${n.toLocaleString()}줄 → 첫 빈칸으로</button></div>`;
    }
    function jumpSync() {   // 칸을 고칠 때 숫자만(다시 그리지 않음)
        const c = OM.card, j = $('om-jump'); if (!c || !j) return;
        const n = c.rows.filter(rowBlank).length, t = $('om-jump-t'), b = j.querySelector('[data-cact="jumpblank"]');
        j.classList.toggle('ok', !n); if (t) t.textContent = n ? `빈칸 있는 줄 ${n.toLocaleString()}개 · 앞에 모아 뒀어요` : `빈칸 있는 줄 없음 · ${c.rows.length.toLocaleString()}줄`;
        if (b) { b.hidden = !n; b.textContent = `빈칸 ${n.toLocaleString()}줄 → 첫 빈칸으로`; }
    }
    function jumpBlank() {
        const c = OM.card; if (!c) return; const ri = c.rows.findIndex(rowBlank); if (ri < 0) { jumpSync(); return; }
        cardReveal(c, ri);
        const rc = $('om-card').querySelectorAll('.om-rowcard')[ri]; if (!rc) return;
        const t = rc.querySelector('.om-f.blank input, .om-f.blank textarea, .om-f.blank .om-combo') || rc.querySelector('.om-f input, .om-f textarea, .om-f .om-combo');
        rc.scrollIntoView({ block: 'start' }); if (t) t.focus({ preventScroll: true });
    }
    function cardMore() {
        const c = OM.card; if (!cardBig(c)) return; const from = cardShownN(c);
        c.shown = from + CARD_PAGE; renderCard();
        const rc = $('om-card').querySelectorAll('.om-rowcard')[from], t = rc && rc.querySelector('.om-f input, .om-f textarea, .om-f .om-combo'); if (t) t.focus({ preventScroll: true });
    }
    function askText(c) {
        if (c.ask) return c.ask;
        const need = new Set(); c.rows.forEach(r => blanksOf(r).forEach(f => need.add(f.i != null ? f.i : f.k)));
        const want = [];
        if (need.has(3) || need.has(6)) want.push('받으실 분 성함·연락처');
        if (need.has(8)) want.push('주소');
        if (need.has(4) || need.has(5)) want.push('원하시는 품목·수량');
        if (!want.length) return '';
        const d = c.rows.map(r => r.ship_date).filter(Boolean)[0];
        return `안녕하세요 제주아꼼이네입니다. ${want.join('과 ')}를 알려 주시면 ${d ? mdw(d) + '에' : '바로'} 보내 드릴게요.`;
    }
    function renderCard() {
        const c = OM.card; if (!c) return;
        calLog('카드 다시 그림' + (CAL.inp || CAL.nat ? ' · 날짜 고르는 중!' : ''));   // #1166 시험 기록(스위치 켬일 때만)
        const card = $('om-card'); const bEl = card.querySelector('.om-card-b'); const sc = bEl ? bEl.scrollTop : 0;
        const n = blankN();
        const tags = []; if (c.rows.some(r => r.kind === 'cash' && !r.indiv)) tags.push('<span class="om-pill k-cash">주문입력</span>'); if (c.rows.some(r => r.kind === 'cash' && r.indiv)) tags.push('<span class="om-pill k-indiv">입력삭제 주소 줄</span>');   // indiv = 입력삭제 주문의 주소 줄(「!」 없음 · 서버가 정함)
        { const sv = c.rows.filter(r => r.kind === 'cash' && r.service).length; if (sv) tags.push(`<span class="om-pill k-svc">서비스 ${sv}줄</span>`); }   // #900 1-C
        { const nb = c.rows.filter(r => r.kind === 'line' && (r._bx || (Array.isArray(r.boxes) && r.boxes.length))).length; if (nb) tags.push(`<span class="om-pill k-box">박스별 ${nb}줄</span>`); }   // #1021
        const d = c.rows.map(r => r.ship_date).filter(Boolean)[0]; if (d) tags.push(`<span class="om-pill k-later">${esc(mdw(d))} 발송</span>`);
        const srcLabel = /^sms/.test(c.source || '') ? '문자 대화에서 가져옴' + (c.from && c.from.phone ? ' · ' + esc(c.from.phone) : '') : '붙여 넣은 글';
        const ask = '';   // #853 「손님께 물어볼 문자 초안」 칸 안 그림(서버 sms_draft 는 받아 둠 · askText 는 남김)
        card.innerHTML = `
          <header class="om-card-h">
            <button type="button" class="om-back" data-cact="cancel" aria-label="닫기"><span aria-hidden="true">×</span></button>
            <h3 id="om-card-t">${c.mode === 'edit' ? '메모 고치기' : c.cedit ? '고객정보수정' : c.cash ? '주문 입력' : '정리 결과 확인'}${c.aseq ? ` <small class="om-aseq">주소 확인 ${c.aseq.at}/${c.aseq.n}</small>` : ''}</h3>${c.pxOnly ? '' : `<span class="om-calb-card"><button type="button" class="om-calx" data-calb="${calOn() ? 'off' : 'on'}" title="달력이 잘 안 되면 글자로 넣어요 · 길게 누르면 기록">${calOn() ? '직접 입력' : '달력으로'}</button><button type="button" class="om-calx om-callg" data-calb="log" aria-label="달력 기록 보기">기록</button></span>`}
            <button type="button" class="om-btn sm om-reset" data-cact="reset"${c.dirty ? '' : ' hidden'}>${ICON_UNDO}처음으로</button>
            <span class="om-hpill${n ? '' : ' ok'}" id="om-card-n">${n ? '빈칸 ' + n : '빈칸 없음'}</span>
          </header>
          <div class="om-card-b">
            ${c.raw ? `<figure class="om-quote"><figcaption>${srcLabel}</figcaption><blockquote>${esc(c.raw)}</blockquote></figure>` : ''}
            ${c.wait ? `<div class="om-aiband" role="status" aria-live="polite"><i class="om-aiband-dot" aria-hidden="true"></i><b>창구가 남은 글을 정리 중이에요 · ${c.wait.sec}초쯤 걸려요</b><span class="om-aiband-sub">${c.rows.length ? '규칙으로 읽은 줄은 아래에 먼저 · ' : ''}<span id="om-wait-sec">${Math.floor((Date.now() - c.wait.start) / 1000)}</span>초</span><button type="button" class="om-btn sm" data-cact="stopwait">그만 기다리기</button></div>` : ''}
            ${!c.wait && c.deskNote ? `<div class="om-aiband off" role="status"><b>${esc(c.deskNote)}</b></div>` : ''}
            ${cashBarHtml(c)}${jumpHtml(c)}
            ${tags.length ? `<div class="om-card-tags">${tags.join('')}</div>` : ''}
            ${pairHtml(c)}
            ${(cardBig(c) ? c.rows.slice(0, cardShownN(c)) : c.rows).map((r, ri) => r._ce ? ceSecHtml(r, ri) : `
              <section class="om-rowcard" aria-labelledby="om-rc-${ri}">
                <h4 id="om-rc-${ri}"${c.rows.length > 1 ? '' : ' class="om-sr"'}>${r.kind === 'cash' ? '현금 줄' : '메모 칸 줄'}${c.rows.length > 1 ? ' ' + (ri + 1) : ''}${c.mode === 'new' && c.rows.length > 1 ? `<button type="button" class="om-x sm" data-cact="droprow" data-ri="${ri}" aria-label="이 줄 빼기">${ICON_X}</button>` : ''}</h4>
                ${whyExtra(r).length ? `<p class="om-why">${esc(whyExtra(r).join(' · '))}</p>` : ''}
                ${r.kind === 'cash' && r._fromLine ? `<div class="om-f wide om-f-plat"><div class="om-f-l"><label>판매처</label></div>${platSeg(ri, CASH_PLAT)}<p class="om-f-w">현금 손님 칸으로 바꿨어요 · 다른 판매처를 누르면 메모 줄로 돌아가요</p></div>` : ''}
                ${r.kind === 'cash' ? cashGroupsHtml(ri, r) : `<div class="om-grid">${fieldsOf(r).filter(f => !f.more).map(f => fieldHtml(ri, r, f)).join('')}</div>`}
                ${indRowHtml(c, r, ri)}${svcRowHtml(c, r, ri)}${r.kind === 'cash' ? '' : expRowHtml(c, r, ri)}
                ${r.kind === 'cash' && r.indiv ? `<p class="om-indiv${indivWarn(c) ? ' warn' : ''}" role="note">${esc(indivNote(c, r))}</p>${outNote(r) ? `<p class="om-indiv om-out" role="note">${esc(outNote(r))}</p>` : ''}${c.mode === 'edit' && !r.service && r.id != null ? (c.toCash ? `<div class="om-acts om-pend"><button type="button" class="om-btn sm om-pend-b" data-cact="tocash" data-ri="${ri}" aria-pressed="true">현금으로 변경 취소</button><span>[고친 대로 저장]을 누르면 현금 손님 줄로 바뀌어요(「!」 다시 붙음 · 고친 칸 같이) · 다시 누르면 취소</span></div>` : lostOf(r) ? `<div class="om-acts"><button type="button" class="om-btn sm" data-cact="tocash" data-ri="${ri}" aria-pressed="false">현금으로 변경하기</button><span>누른 뒤 [고친 대로 저장]을 눌러야 바뀌어요 · 구매자·보내는 분 번호는 매칭 전으로 돌아가요</span></div>` : `<div class="om-acts"><button type="button" class="om-btn sm" data-cact="tocash" data-ri="${ri}" aria-pressed="false">현금으로 변경하기</button><span>이 줄을 현금 손님 줄로 되돌려요 · 누른 뒤 [고친 대로 저장]을 눌러야 바뀌어요 · 「!」 다시 붙고 구매자·보내는 분 번호는 매칭 전으로 돌아가요</span></div>`) : ''}` : ''}
                ${r.kind === 'cash' ? cashSendHtml(ri, r) : ''}
                ${r.kind === 'line' ? `<div class="om-smb-w" id="om-smb-${ri}">${smBandKeep(c, r, ri)}</div>` : ''}
                ${r.kind === 'line' && r.line ? `<p class="om-linepre"><span>메모 칸에 들어가는 글</span><code>${esc(lineView(r.line))}</code></p>` : ''}
              </section>`).join('')}
            ${cardBig(c) && cardShownN(c) < c.rows.length ? `<button type="button" class="om-btn om-cmore" data-cact="morerows">줄 ${Math.min(CARD_PAGE, c.rows.length - cardShownN(c))}개 더 보기 <small>${cardShownN(c).toLocaleString()} / ${c.rows.length.toLocaleString()}줄</small></button>` : ''}
            ${c.leftover ? `<div class="om-left-over"><b>정리 못 한 글</b><p>${esc(c.leftover)}</p><p class="om-addlink">못 읽은 글이 있어요 · <button type="button" class="om-link" data-cact="add" data-k="line">줄 추가</button></p></div>` : (!c.rows.length && !c.wait ? `<div class="om-left-over"><b>정리된 줄이 없어요</b><p class="om-addlink">판매처를 골라 직접 넣어 주세요 · <button type="button" class="om-link" data-cact="add" data-k="line">줄 추가</button></p></div>` : '')}
            ${ask ? `<div class="om-ask"><b>손님께 물어볼 문자 초안</b><p id="om-ask-t">${esc(ask)}</p><div class="om-acts"><button type="button" class="om-btn sm" data-cact="copy">복사</button>${c.from && c.from.threadId ? '<button type="button" class="om-btn sm" data-cact="toreply">답 칸에 넣기</button>' : ''}<span>보내기는 직접 · 자동으로 안 나가요</span></div></div>` : ''}
          </div>
          <footer class="om-card-f">${c.confirm ? '' : footHtml()}</footer>
          <p class="om-card-note">${c.mode === 'edit' ? '저장하면 이 줄만 바뀌어요 · 서버가 다시 검사해요.' : '저장 전엔 아무것도 안 남아요 · 저장한 뒤에도 목록에서 고치거나 지울 수 있어요.'}</p>`;
        if (c.confirm) renderConfirm(); else if (c.ceAsk) renderCeAsk(true);   // #1298 ① 묻는 판이 뜬 채 카드를 다시 그림(목록 재조회 등) = 판도 다시(종전 = 발 칸이 [취소][저장]으로 돌아가 × 첫 누름이 안 보이는 판만 닫음 · 초점은 안 옮김)
        card.classList.toggle('om-card-wide', !!c.pxOnly);   // #1142 매칭 판 = PC 에서 넓고 높게(폰은 종전 꽉 찬 꼴)
        if (!card._bound) { card._bound = true; card.addEventListener('click', onCard); card.addEventListener('input', onCardInput); card.addEventListener('focusout', onCardLeave); card.addEventListener('change', onCardChange); card.addEventListener('keydown', onCardKey); }
        const nb = card.querySelector('.om-card-b'); if (nb && sc) nb.scrollTop = sc;
    }
    // 입력 중엔 다시 그리지 않는다(초점·자판 유지) — 빨강 풀기 · ↺ 보이기 · 머리 숫자 · 저장 단추만
    function onCardInput(e) {
        const t = e.target, ri = t.dataset ? Number(t.dataset.ri) : NaN;
        if (t && t.dataset && t.dataset.omnat) return;   // #1166 폰 OS 날짜 칸 = change 에서만(휴무일 검사)
        if (t && t.dataset && t.dataset.cact === 'pxq' && OM.card) { pxState(OM.card, t.dataset.k).q = t.value; pxRefresh(OM.card, t.dataset.k); return; }   // #934 추가 매칭 찾기 = 목록만 다시(입력 칸 그대로)
        if (t && t.id === 'om-ind-key' && OM.card && OM.card.ind) { OM.card.ind.draft = t.value; return; }
        if (t && t.dataset && t.dataset.cact === 'xov' && OM.card) { if (e.isComposing) return; const r = OM.card.rows[Number(t.dataset.ri)]; if (!r) return; const d = gwaKeep(t.value), gv = gwaVal(d, 40); if (d !== t.value) t.value = d; const xo = xoOf(r, t.dataset.o, 'gwa', 1); xo.v = gv ? gv + '과로!' : ''; gwaDraft(xo, t, d, gv); return; }   // #1025 1박스 만감류 주문 과수(1~40)
        if (t && t.dataset && t.dataset.cact === 'bxf' && OM.card) {   // #1021 박스 칸 = 치는 대로 판 값만(다시 그리지 않음 · 번호 정리는 저장 때)
            const r = OM.card.rows[Number(t.dataset.ri)], bq = bxGet(r, t.dataset.x), x = bq && bq.arr[Number(t.dataset.bi)]; if (!x) return;
            if (t.dataset.k === 'gwa') { if (e.isComposing) return; const gv = gwaVal(t.value); x.t = gv ? gv + '과로!' : ''; gwaDraft(x, t, t.value, gv); } else x[t.dataset.k] = t.value;
            return;
        }   // #895 주문자 번호 = 치는 동안은 그대로 두고 떠날 때·Enter 때 줄에 넣음(#857)
        if (!OM.card || isNaN(ri)) return;
        const r = OM.card.rows[ri]; if (!r) return;
        if (t.dataset.fdong) {   // #1368 동봉물 이름 = 치는 대로 옵션 꼬리만 고침(칸 글은 그대로 · 다시 그리면 정리된 이름)
            const fo = CASH_FIELDS.find(x => x.i === 4); const w0 = dongWipe(r.cells[4]); setV(r, fo, withOptTail(w0, optTail(w0), dongClean(t.value))); touched(ri, fo);
            return;
        }
        if (t.dataset.ftail) {   // #856 과수 = 숫자만 → 「15과로!」(final-order tailNorm 과 같은 꼴) · 비우면 뗌
            if (e.isComposing) return;
            const d = gwaKeep(t.value); if (d !== t.value) t.value = d; const gv = gwaVal(d);
            const fo = CASH_FIELDS.find(x => x.i === 4); setV(r, fo, withOptTail(r.cells[4], gv ? gv + '과로!' : '')); gwaDraft(r, t, d, gv); touched(ri, fo);
            return;
        }
        const f = t.dataset.fo ? OUTK_F : t.dataset.fd ? fieldsOf(r).find(x => x.kind === 'shipdate') : t.dataset.fs ? CASH_FIELDS.find(x => x.kind === 'sender') : t.dataset.fi != null ? CASH_FIELDS.find(x => x.i === Number(t.dataset.fi)) : LINE_FIELDS.find(x => x.k === t.dataset.fk);
        if (!f) return;
        if (f.kind === 'tel' && !e.isComposing && !(f.k === 'key' && digits(t.value).startsWith('02'))) telLive(t);   // #862 메모 줄 번호의 02 = 숫자 그대로(위 lineTel)   // #850-c 치는 대로 하이픈 · 커서 = 그 앞 숫자 개수 기준(가운데를 고쳐도 끝으로 안 튐)
        setV(r, f, t.value); touched(ri, f);
        if (r.kind === 'cash' && f.i === 10) r._k10typed = true;   // #895 사람이 친 구매자 번호 = 「입력삭제 주소예요」가 안 덮음
        if (r.kind === 'cash' && f.i === 6) { const sb = $('om-card').querySelector(`.om-same[data-ri="${ri}"]`); if (sb) sb.disabled = !String(t.value).trim(); }
    }
    function onCardLeave(e) {   // #862 보내는 분 칸을 떠날 때 「드림」(치는 중엔 안 바꿈)
        const t = e.target;
        { const c0 = OM.card; setTimeout(() => { if (OM.card === c0) smPaint(); }, 300); }   // #1188 ⓑ 칸을 떠난 뒤 안내 띠만(치는 중·누르는 중엔 안 바꿈)
        if (t && t.dataset && t.dataset.omnat) { calLog('OS 날짜 칸 떠남'); calNatQuick(t); if (CAL.nat === t) CAL.nat = null; return; }   // #1166 폰 OS 날짜 칸 = change 때 반영
        if (t && t.dataset && t.dataset.omcal) return;   // #1161 달력 칸 = 고른 순간 반영(떠날 때 다시 읽지 않음)
        if (t && t.dataset && t.dataset.cact === 'orddate' && OM.card) { ordDateCommit(t); return; }
        if (t && t.dataset && t.dataset.cact === 'cedate' && OM.card) { ceDateCommit(t); return; }   // #1027   // #938 주문별 발송일 = 칸을 떠날 때
        if (t && t.id === 'om-ind-key') { indCommit(t); return; }   // #895
        if (t && t.dataset && t.dataset.fo && OM.card) { const ri = Number(t.dataset.ri), r = OM.card.rows[ri]; if (!r) return; const v = telShow(t.value.trim()); if (v !== t.value) { t.value = v; setV(r, OUTK_F, v); touched(ri, OUTK_F); } return; }   /* #1153 택배 양식 구매자 연락처 = 떠날 때만 하이픈 정리(치는 중엔 그대로) */
        if (!t || !t.dataset || !t.dataset.fs || !OM.card) return;
        const ri = Number(t.dataset.ri), r = OM.card.rows[ri]; if (!r) return;
        const v = senderDrim(t.value); if (v === t.value) return;
        t.value = v; const f = CASH_FIELDS.find(x => x.kind === 'sender'); setV(r, f, v); touched(ri, f);
    }
    function touched(ri, f) {
        const c = OM.card, r = c.rows[ri], id = fid(ri, f), wrap = $('om-card').querySelector(`[data-fwrap="${id}"]`);
        if (r._new) { r._new = false; markRow(ri); }   // #850-c 새로 더한 빈 줄 = 처음 칠 때부터 그 줄 빈칸을 셈
        if (wrap) {
            const v = getV(r, f), blank = !!(f.need && !String(v).trim());   /* #1166 need 없는 칸(발송일) = undefined 로 toggle 이 뒤집기가 되어 고칠 때마다 빨강이 켜졌다 꺼짐 */
            wrap.classList.toggle('blank', blank);
            const inp = $(id); if (inp) { if (blank) inp.setAttribute('aria-invalid', 'true'); else inp.removeAttribute('aria-invalid'); }
            const w = $(id + '-w'); if (w) w.textContent = blank ? fieldWhy(r, f) : (f.kind === 'shipdate' && r._dateBad ? '날짜를 못 읽었어요 · 예) 10/30' : '');
            const u = wrap.querySelector('.om-undo1'); if (u) u.hidden = String(v) === String(getV(origOf(ri) || r,f));
        }
        if (r.kind === 'line') indivSync();
        if (r.kind === 'cash' && f.i === 8) { clearTimeout(r._addrT); r._addrT = setTimeout(() => addrRun(c.rows.indexOf(r)), 700); }   // #850-g 주소 고치면 0.7초 뒤 다시 확인
        if (r.kind === 'line' && f.k === 'key' && (!r._lk || r._lk.key !== digits(r.key))) { if (r._bx || Array.isArray(r.boxes)) { const t0 = Array.isArray(r.boxes) && r.boxes[0] ? String(r.boxes[0].t || '') : ''; r._bx = null; if (Array.isArray(r.boxes)) { r.boxes = null; r._bxTouched = true; } if (isBoxRow(r)) { r.note = t0.replace(/!$/, ''); r.line = [r.ship_date ? md(r.ship_date) : '', r.key, r.note, r.plat].join('\t'); const ni = $('om-card').querySelector(`[data-ri="${ri}"][data-fk="note"]`); if (ni) ni.value = r.note; } boxRefresh(c.rows.indexOf(r)); }   /* #1021-b 박스별 글이 보통 줄로 남으면 core 가 「…바꿈)」을 보내는이로 읽음 → 박스1 꼬리 글(「S사이즈로」 · 없으면 빈 할 일 = 사람이 적음)로 */ r.checked = null; /* #1021 번호 바꿈 = 박스별 판 비움(주문이 달라짐) */ clearTimeout(r._lkT); r._lkT = setTimeout(() => lkRun(c.rows.indexOf(r)), 700); }   // #850-c 번호 고침 = 확인 표시 지우고 잠시 뒤 다시 찾기
        if (r.kind === 'line') { const lp = $('om-card').querySelectorAll('.om-rowcard')[ri]; const code = lp && lp.querySelector('.om-linepre code'); if (code) code.textContent = lineView(r.line); }
        c.dirty = JSON.stringify(c.rows.map(stripTmp)) !== JSON.stringify(c.orig.map(stripTmp));
        const rs = $('om-card').querySelector('.om-reset'); if (rs) rs.hidden = !c.dirty;
        const n = blankN(), pill = $('om-card-n'); if (pill) { pill.textContent = n ? '빈칸 ' + n : '빈칸 없음'; pill.classList.toggle('ok', !n); } jumpSync();
        const sv = $('om-card-save'); if (sv && !c.wait) { sv.innerHTML = saveLabel(n); saveSync(sv); }
    }
    // #850-a 입력삭제 주소 줄(indiv) 안내 — 짝인 「입력o삭제x」 메모 줄이 카드에서 빠지면(× · 할 일 칸 비움) 저장 때 서버가 현금 손님(「!」)으로 다시 정한다
    //   판정 = 서버 order-memo.js 의 INDIV 식 · isIndivLine 과 같게(「입력o삭제x」·「입력0삭제x」·「입력삭제」·「개별발송」 + 번호 8자리 이상)
    //   고치기(edit) 카드는 줄 하나만 열리므로 짝 줄이 카드에 없는 게 정상 → 주의 글 없이 「입력삭제 주문의 주소 줄이에요」만
    const INDIV_RE = /입력\s*[oO○0]\s*[·,]?\s*삭제\s*[xX×]|입력\s*삭제|개별\s*발송/i;
    const SHIP_NOTE = /^배송메모(?:\s|$)/, isShipRow = x => !!x && x.kind === 'line' && SHIP_NOTE.test(String(x.note || ''));   // #958 배송메모 줄 = 같은 번호여도 입력삭제·짝·중복 확인·주문별 나누기 밖(서버 isIndivLine 과 같게)
    const isIndivText = x => !SHIP_NOTE.test(String(x.note || '')) && INDIV_RE.test(String(x.note || '') + ' ' + String(x.line || ''));
    const hasIndivLine = c => c.rows.some(x => x.kind === 'line' && isIndivText(x) && digits(x.key).length >= 8);
    const indivWarn = c => c.mode !== 'edit' && !hasIndivLine(c);
    const indivNote = (c, r) => c.mode === 'edit' ? (r && lostOf(r) ? '입력삭제 줄이 없어요(「풀림」) · 그 번호 입력삭제 줄을 다시 넣으면 저절로 매칭돼요 · 현금으로 두려면 [현금으로 변경하기]' : r && lostWait(r) ? `입력삭제 줄은 그날 나갔고 이 줄은 발송일(${md(r.ship_date)})까지 기다려요` : '입력삭제 주문의 주소 줄이에요 · 입력삭제 줄을 지우면 이 줄은 「풀림」이 돼요') : hasIndivLine(c) ? '입력삭제 줄을 지우면 이 주소는 현금 손님이 돼요' : '입력삭제 줄이 빠졌어요 — 저장하면 이 주소는 현금 손님(「!」)으로 들어가요';   // #935 풀림 안내
    // ── #874(대표 10/27) 입력삭제 번호 ↔ 현금(「!」) 줄 짝짓기 = 묻고 → 사람이 누를 때만(자동 없음 · 안 누르면 종전과 같음)
    //   ① 같은 카드의 현금 줄(아직 짝 안 됨) = 줄마다 고르기(기본 안 고름) + 번호 고르기(입력삭제 줄이 둘 이상) → [주소 줄로 짝짓기] = K(구매자 연락처) = 그 번호 → 저장 때 서버 markIndiv 가 짝
    //   ② 메모함에 이미 저장된 현금 줄(K·B 번호 = 그 번호) = [바꾸기] 고르면 저장 뒤 POST /api/order-memo/pair(서버가 그 입력삭제 줄 묶음으로 옮김 · 되돌리기 6초)
    const pairKeys = c => { const m = new Map(); (c && c.mode !== 'edit' ? c.rows : []).forEach(x => { if (x.kind === 'line' && !x._new && isIndivText(x) && /^0\d{8,11}$/.test(digits(x.key)) && !m.has(digits(x.key))) m.set(digits(x.key), telShow(x.key)); }); return [...m].map(([d, show]) => ({ d, show })); };   // #938 전화번호 키 줄만(주문번호 키 줄은 ②·후보·[추가 매칭] 길 X · K 는 늘 전화번호 · 워커2 점검 ②)
    const indKeyOk = c => !!(c && c.ind && c.ind.on && digits(c.ind.key).length >= 9);   // #895 주문 입력 카드 「입력삭제 주소예요」 켜고 번호(9자리↑)를 넣었나 · pairHtml 이 씀(verify-874 가 이 구간을 떼어 씀 = 여기 둠)
    const pair1Rows = c => c.rows.map((r, ri) => ({ r, ri })).filter(x => x.r.kind === 'cash' && !x.r.indiv && !x.r._new && !x.r.service);
    // #935 「입력삭제 풀림」 = 「!」 없는 주소 줄인데 그 번호(K·B) 열린 입력삭제 줄이 메모함에 없음(입력삭제 줄을 지운 뒤) · 화면 표시만(for-ship·최종발주는 종전대로 주소 줄 = core cnot 카드가 잡음 · 「!」로 바꾸면 주문 n박스 + 이 줄 = 조용한 이중 발송) · 그 번호 입력삭제 줄을 다시 넣으면 번호로 저절로 붙음(② 체크 대상 아님)
    // #938(대표 11/1) 주문번호 키 줄(주문별 발송일로 나눠 저장) = 구매자 번호를 checked.buyer 에 둠 → 짝·배지·추가 매칭·붙이기는 전부 그 번호로(K 는 늘 전화번호 · 워커1 대조 1)
    const isPhoneKey = k => /^0\d{8,11}$/.test(digits(k));
    const lineD = x => { const b = x && x.checked && x.checked.buyer ? digits(x.checked.buyer) : ''; return isPhoneKey(b) ? b : digits(x && x.key); };
    const lineShow = x => { const b = x && x.checked && x.checked.buyer; return b && isPhoneKey(b) ? telShow(b) : telShow(x && x.key); };
    const indivLineKeys = () => new Set((OM.list || []).filter(x => x.kind === 'line' && x.state === 'open' && isIndivText(x) && lineD(x).length >= 8).map(x => lineD(x)));
    const noLine = (r, keys) => { const K = keys || indivLineKeys(); return ![r.cells[10], r.cells[1]].map(digits).some(d => d && K.has(d)); };
    const lostWait = r => !!(r && r.kind === 'cash' && r.state === 'open' && r.indiv && !r.service && r.id != null && r.ship_date && OM.shipDate && r.ship_date > OM.shipDate && noLine(r));   // 입력삭제 줄은 그날 나갔고 이 줄은 발송일까지 기다리는 줄(#870 나눠 보내기) = 풀림 아님
    const lostOf = (r, keys) => { if (!r || r.kind !== 'cash' || r.state !== 'open' || !r.indiv || r.service || r.split_done || r.id == null || r.sure === false || (r.ship_date && OM.shipDate && r.ship_date > OM.shipDate)) return false; return noLine(r, keys); };   // 워커2 점검 = 날짜 대기 줄·「확인」 남은 줄은 거짓 경보 → 종전 알약
    const lostCashOf = d => { const K = indivLineKeys(); return (OM.list || []).filter(r => lostOf(r, K) && [r.cells[10], r.cells[1]].map(digits).includes(d)); };
    const lostNote = d => { const L = lostCashOf(d); return L.length ? `<p class="om-pair-s">풀린 주소 줄 ${L.length}개(${esc(L.slice(0, 3).map(r => nameOf(r) || '…' + last4(r.cells[10])).join(', '))}${L.length > 3 ? ' 외' : ''})는 저장하면 저절로 붙어요(풀림)</p>` : ''; };
    const kFirst = (rows, d) => rows.filter(r => digits(r.cells[10]) === d).concat(rows.filter(r => digits(r.cells[10]) !== d));   // #966 구매자 번호(K) 같은 줄 먼저 · 그 안 순서 그대로
    const savedCashOf = d => kFirst((OM.list || []).filter(r => r.kind === 'cash' && r.state === 'open' && !r.indiv && !r.service && r.id != null && [r.cells[10], r.cells[1]].map(digits).includes(d)), d);
    //   ③(대표 10/27 · 순서 반대) 입력삭제 줄은 먼저 저장 · 주소 줄은 나중 다른 묶음 = 주소 글엔 구매자 번호가 없어(AI 가 K 에 받는 분 번호) 번호로 못 찾음
    //     → 메모함에 「아직 주소 줄이 없는 열린 입력삭제 줄」이 있으면 ①과 같은 묻기에 그 번호도 넣음(saved) · 고르면 저장 뒤 POST pair 로 그 줄 묶음에 짝
    //     #875(대표 10/27) 오늘(KST) 저장한 입력삭제 줄만 — 어제 이전 줄은 안 물음(묶음 created_at = UTC ISO → +9시간 날짜 · todayStr 와 같은 KST)
    const kstDay = v => { const t = Date.parse(String(v || '')); return Number.isFinite(t) ? new Date(t + 9 * 3600e3).toISOString().slice(0, 10) : ''; };
    const savedIndivKeys = () => { const L = OM.list || [], m = new Map(), today = todayStr(); L.forEach(x => { const d = lineD(x); if (x.kind !== 'line' || x.state !== 'open' || d.length < 8 || m.has(d) || kstDay(x.entry && x.entry.created_at) !== today || !isIndivText(x)) return; if (L.some(y => y.kind === 'cash' && y.state === 'open' && y.indiv && [y.cells[10], y.cells[1]].map(digits).includes(d))) return; m.set(d, lineShow(x)); }); return [...m].map(([d, show]) => ({ d, show, saved: true })); };
    const pair1Keys = c => { const own = pairKeys(c); return c && c.mode !== 'edit' ? own.concat(savedIndivKeys().filter(k => !own.some(o => o.d === k.d))) : []; };
    const pairWho = r => [nameOf(r), last4(r.cells[6]) ? '…' + last4(r.cells[6]) : '', String(r.cells[8] || '').split(/\s+/).slice(0, 3).join(' ')].filter(Boolean).join(' · ');
    // #900 1-H(대표 10/27) 짝 묻기마다 같은 체크 목록 — 줄마다 체크 · 기본 전부 · 체크한 줄만 입력삭제 짝 · 안 한 줄 = 현금 그대로
    //   머리 = 「n줄 중 m줄 · m박스」 · 맨 위 「전부」 칸 · 줄 글 = 받는 분 · 번호 끝 4 · 주소 앞 3낱말 · 품목 · 박스
    const qtyOf = r => parseInt(r && r.cells && r.cells[5], 10) || 0;
    const pairWhoQ = r => [pairWho(r), String(r.cells[4] || '').split(/[:：]/).pop().replace(/\s+(?:\d{1,2}\s*[~∼～〜-]\s*\d{1,2}과로|[^\s]*로)!+$/, '').trim(), qtyOf(r) ? qtyOf(r) + '박스' : ''].filter(Boolean).join(' · ');
    function chkHtml(grp, k, items, sel) {
        const on = items.filter(x => sel.has(x.v)), all = on.length === items.length;
        return `<p class="om-pair-n">${items.length}줄 중 <b>${on.length}줄</b> · ${on.reduce((t, x) => t + qtyOf(x.r), 0)}박스</p>
                <ul class="om-pair-l"><li class="om-pair-all"><label><input type="checkbox" data-cact="chkall" data-g="${grp}" data-k="${esc(k)}"${all ? ' checked' : ''}> <span>전부</span></label></li>${items.map(x => `<li><label><input type="checkbox" data-cact="chk" data-g="${grp}" data-k="${esc(k)}" data-v="${esc(x.v)}"${sel.has(x.v) ? ' checked' : ''}> <span>${esc(pairWhoQ(x.r) || '현금 줄')}${digits(k) && x.r && x.r.cells && digits(x.r.cells[10]) === digits(k) ? ' <small class="om-px-k">구매자 번호 같음</small>' : ''}</span></label></li>`).join('')}</ul>`;
    }
    // 고른 값 Set — 새로 보이는 줄은 처음 한 번 체크해 둠(기본 전부) · seen = 이미 본 줄(사람이 끈 줄은 다시 안 켬)
    function chkSel(c, grp, k, vals) {
        const S = c.chk || (c.chk = {}), id = grp + ':' + k, o = S[id] || (S[id] = { sel: new Set(), seen: new Set() });
        vals.forEach(v => { if (!o.seen.has(v)) { o.seen.add(v); o.sel.add(v); } });
        return o.sel;
    }
    const chkGot = (c, grp, k) => { const o = c.chk && c.chk[grp + ':' + k]; return o ? o.sel : null; };
    const p2Rows = (c, d) => { const sel = chkGot(c, 'p2', d), all = savedCashOf(d); return sel ? all.filter(r => sel.has(String(r.id))) : all; };   // ② 체크한 줄(체크 목록을 안 그렸으면 = 전부 · 종전)
    // ── #934(대표 11/1 「바꾸기 · 현금 그대로 · 그리고 추가매칭 버튼」) 번호가 다른 현금(「!」) 줄도 사람이 골라 입력삭제 주소 줄로
    //   실사례 = 입력삭제 3박스인데 1박스는 손님이 「따로 보내 달라」며 구매자 연락처가 다른 번호 → ②는 같은 번호 2줄만 보이고 셋째 줄은 짝지을 길이 없었음
    //   [추가 매칭] = ①·②·③ 묻기 카드 끝(그리고 번호 맞는 줄·후보 묶음이 하나도 없을 때도) → 메모함 열린 현금 줄 가운데 아직 짝 없는 줄(번호 무관 · ②에 보이는 같은 번호 줄은 뺌 · 서비스 줄 뺌) 목록 + 찾기(이름·끝 4자리·주소·품목)
    //   기본 체크 없음(번호가 다른 줄 = 사람이 집음 · 오매칭 > 미매칭) · 50줄까지 보임(넘으면 찾기로) · [이 줄도 주소 줄로] = 새 카드면 저장 뒤 POST pair { key, ids, pick: true }(③과 같은 길 · 서버 pairCash anyNumber) · 고치기 카드(④ 메모함 입력삭제 줄의 [추가 매칭])면 바로 POST · 되돌리기 6초 종전 꼴
    //   ⑤(대표 「현금줄 눌렀을 때도 매칭될 수 있는 구도로」) 현금 줄 고치기 카드 = [입력삭제 주문에 붙이기] → 열린 입력삭제 줄 전부(날짜·번호 무관 · #875 오늘만은 자동 묻기 규칙이라 그대로) → 하나 고르면 POST pair { key: 그 번호, ids: [이 줄], pick: true }
    const PX_MAX = 50;
    const pxState = (c, d, show) => { const X = c.pairX || (c.pairX = {}); return X[d] || (X[d] = { key: show || telShow(d), open: false, q: '', sel: new Set(), picked: null }); };
    const pxSame = (r, d) => [r.cells[10], r.cells[1]].map(digits).includes(d);
    const pxCands = (c, d) => { const all = (OM.list || []).filter(r => r.kind === 'cash' && r.state === 'open' && !r.indiv && !r.service && r.id != null); return c && c.pxOnly ? kFirst(all.filter(r => pxSame(r, d)), d).concat(all.filter(r => !pxSame(r, d))) : all.filter(r => !pxSame(r, d)); };   // ④ 저장된 입력삭제 줄에서 열면 같은 번호 줄도(앞에 · 미리 체크) — 저장 뒤엔 ②가 없어 여기가 유일한 길
    const pxHay = r => [r.cells[0], r.cells[3], r.cells[8], r.cells[4]].join(' ').toLowerCase().replace(/\s+/g, '');
    const pxTels = r => [r.cells[6], r.cells[10], r.cells[1]].map(digits).filter(Boolean);
    const pxFilter = (rows, q) => { q = String(q || '').trim().toLowerCase().replace(/\s+/g, ''); const qd = digits(q); if (!q) return rows; return rows.filter(r => pxHay(r).includes(q) || (qd.length >= 2 && qd === q.replace(/-/g, '') && pxTels(r).some(t => t.includes(qd)))); };   // 현금 표 찾기(cashShown)와 같은 규칙
    const pxWho = (r, d) => [pairWhoQ(r) || '현금 줄', digits(r.cells[10]) === d ? '구매자 번호 같음' : pxSame(r, d) ? '보내는 분 번호 같음' : last4(r.cells[10]) ? '구매자 …' + last4(r.cells[10]) : ''].filter(Boolean).join(' · ');
    const pxSelIds = (c, d) => { const x = c.pairX && c.pairX[d]; if (!x) return []; const ok = new Set(pxCands(c, d).map(r => String(r.id))); return [...x.sel].filter(v => ok.has(v)); };
    const pxBtn = (d, show) => `<button type="button" class="om-btn sm" data-cact="pxopen" data-k="${esc(d)}" data-show="${esc(show || '')}">추가 매칭</button>`;
    const pxGoLabel = (n, only) => `${only ? '체크한 줄 바로 매칭' : '이 줄도 주소 줄로'}${n ? ' <small>' + n + '줄</small>' : ''}`;   // #1131-b ④ 판(pxOnly) = 바로 저장이라는 뜻
    function pxListHtml(c, d) {
        const x = pxState(c, d), all = pxCands(c, d), hit = pxFilter(all, x.q), shown = hit.slice(0, PX_MAX), on = pxSelIds(c, d), onSet = new Set(on), onRows = all.filter(r => onSet.has(String(r.id))), allOn = hit.length > 0 && hit.every(r => x.sel.has(String(r.id)));
        if (!all.length) return `<p class="om-pair-n">아직 짝 없는 현금 줄이 메모함에 없어요</p>`;
        const head = `<p class="om-pair-n">${all.length}줄 중 <b>${on.length}줄</b> · ${onRows.reduce((t, r) => t + qtyOf(r), 0)}박스${x.q ? ` · 찾은 ${hit.length}줄` : ''}${hit.length > PX_MAX ? (x.q && allOn ? ` · ${PX_MAX}줄까지 보여요 · ${hit.length - PX_MAX}줄 더 · 전부 선택됨` : ` · ${PX_MAX}줄까지만 보여요 · 찾기로 좁혀 주세요`) : ''}</p>${x.q && hit.length > 1 ? `<label class="om-px-all"><input type="checkbox" data-cact="pxall" data-k="${esc(d)}"${allOn ? ' checked' : ''}> <span>찾은 ${hit.length}줄 전체 선택</span></label>` : ''}`;   // #947 단체 입력삭제 = 찾은 줄 전부(표시 50줄과 무관) · 찾기 글자가 있을 때만(글자 없이 전체 = 남의 줄까지)
        if (!shown.length) return head + `<p class="om-pair-s">찾는 줄이 없어요 · 이름·번호 끝자리·주소·품목으로 찾아요</p>`;
        if (c.pxOnly && c.mode === 'edit') return head + (onRows.length ? `<p class="om-pxs-pick" role="status">고른 줄 ${onRows.length}줄 · ${esc(pxItems(onRows))} · 합 ${pxBox(onRows)}박스</p>` : '') + `<ul class="om-pair-l om-pxc-l">${shown.map(r => { const id = esc(String(r.id)), w = esc(pxWho(r, d)); return `<li class="om-pxc"><label class="om-pxc-ck"><input type="checkbox" data-cact="pxchk" data-k="${esc(d)}" data-v="${id}"${x.sel.has(String(r.id)) ? ' checked' : ''} aria-label="${w} 고르기"></label><button type="button" class="om-pxrow-open" data-cact="pxrowopen" data-v="${id}" aria-label="${w} · 줄 정보 보고 고치기"><span>${w}</span></button></li>`; }).join('')}</ul>`;   // #1142 ④ 판 = 체크 칸 따로 · 줄 글 = 그 줄 고치기 카드(체크는 펼침으로 안 침)
        return head + `<ul class="om-pair-l">${shown.map(r => `<li><label><input type="checkbox" data-cact="pxchk" data-k="${esc(d)}" data-v="${esc(String(r.id))}"${x.sel.has(String(r.id)) ? ' checked' : ''}> <span>${esc(pxWho(r, d))}</span></label></li>`).join('')}</ul>`;
    }
    // #1131-b ④ 판 맨 위 요약 = 「입력삭제 번호 · 주문 n박스 ↔ 매칭된 주소 줄 m박스」 + 그 줄 배지(서버 판정 그대로 · 새 판정 없음) + 저장 안내 한 번(대기 n 꼬리)
    const pxPendN = (c, d) => { const x = c.norm, sv = x && x.state === 'done' ? normSaved(c.rows[0]) : null; const nd = sv ? [...x.sel].filter(v => !sv.includes(v)).length + sv.filter(v => !x.sel.has(v)).length : 0; const px = c.pairX && c.pairX[d], seed = px && px.seedIds || new Set(), on = pxSelIds(c, d).map(String); const pn = on.filter(v => !seed.has(v)).length + [...seed].filter(v => !on.includes(v)).length; return pn + cashJobs(c).length + svcJobs(c).length + nd + (c.toCash ? 1 : 0); };
    const pxSumTail = (c, d) => { const n = pxPendN(c, d); return (n ? `저장 전 · 바뀐 것 ${n} · ` : '') + '체크·변경은 아래 [고친 대로 저장]을 눌러야 저장돼요'; };
    // #1144(대표 11/14 「고르는 대로 품목과 박스 수량이 연동」) ②·③ 박스 합계 = 화면 셈만(쓰기·API 0) · 박스 = cells[5](qtyOf) · 서버 indivBadge 와 같은 셈(서비스 줄 뺌)
    //   ② 저장하면 남는 줄 = [현금으로 변경] 대기 줄 · 서비스 체크(대기 포함 · 이미 서비스) 줄을 뺀 것 · ③ 고른 줄(찾기로 안 보이는 체크 줄도) = 저장하면 더해짐
    const pxItem = r => String(r.cells[4] || '').split(/[:：]/).pop().replace(/\s+(?:\d{1,2}\s*[~∼～〜-]\s*\d{1,2}과로|[^\s]*로)!+$/, '').trim() || '품목 없음';
    const pxBox = rows => rows.reduce((t, r) => t + qtyOf(r), 0);
    const pxItems = rows => { const m = new Map(); rows.forEach(r => { const k = pxItem(r); m.set(k, (m.get(k) || 0) + qtyOf(r)); }); return [...m].map(([k, n]) => `${k} ${n}박스`).join(' · '); };
    const pxStay = (c, d) => pxPaired(d).filter(r => !cashPend(c, r) && !svcOn(c, r));
    const pxPick = (c, d) => { const on = new Set(pxSelIds(c, d).map(String)); return pxCands(c, d).filter(r => on.has(String(r.id))); };
    function pxTotHtml(c, d) {
        const now = pxPaired(d).filter(r => !r.service), st = pxStay(c, d), same = now.length === st.length && now.every(r => st.includes(r)), nb = pxBox(now), sb = pxBox(st), df = nb - sb;
        return `<span class="om-pxs-tot" role="status">${same ? '' : `<b>→ 저장하면 ${st.length}줄 · ${sb}박스</b> <span class="om-pxs-df">(${df >= 0 ? '빠짐 ' + df : '더해짐 ' + (-df)}박스)</span>`}${st.length ? ` <small>${esc(pxItems(st))}</small>` : ''}</span>`;   // ② 머리 p 안(목록 바로 앞 형제는 머리 p 그대로)
    }
    function pxSumTHtml(c, d, x) {
        const nx = c.norm, oq = nx && nx.state === 'done' ? nx.list.filter(o => !(o.pno && nx.sel.has(String(o.pno)))).reduce((t, o) => t + (Number(o.qty) || 1), 0) : null, pq = pxPaired(d).filter(r => !r.service).reduce((t, r) => t + qtyOf(r), 0);   /* #1131-c 주문 = 일반발송 체크 뺀 입력삭제 몫 · 매칭 = 서비스 줄 뺌(배지 n 과 같은 셈) */
        const r0 = c.rows[0] && (OM.list || []).find(y => String(y.id) === String(c.rows[0].id)), b = r0 && r0.badge;
        const pk = pxPick(c, d), pb = pxBox(pk), after = pxBox(pxStay(c, d)) + pb;   /* #1144 저장하면 = ② 남는 줄 + ③ 고른 줄 · 배지는 저장된 값 그대로 */
        return `<strong>입력삭제 ${esc(x.key)}</strong><span>주문 ${oq == null ? '…' : oq}박스 ↔ 매칭된 주소 줄 ${pq}박스</span>${after !== pq || pk.length ? `<span class="om-pxs-after">→ 저장하면 ${after}박스${pk.length ? ` <small>(③ 고른 ${pk.length}줄 ${pb}박스 포함)</small>` : ''}</span>` : ''}${b ? `<span class="om-pill om-badge k-${badgeK(b)}">${esc(badgeText(b))}</span>` : ''}`;
    }
    function pxSumHtml(c, d, x) {
        return `<div class="om-pxs-sum" role="status"><p class="om-pxs-sum-t">${pxSumTHtml(c, d, x)}</p><p class="om-pxs-sum-s">${esc(pxSumTail(c, d))}</p></div>`;
    }
    const pxSumSync = () => {
        const c = OM.card, card = $('om-card'); if (!c || !c.pxOnly || !card) return; const d = c.pxOnly.d, x = c.pairX && c.pairX[d];
        const e = card.querySelector('.om-pxs-sum-s'); if (e) { const t = pxSumTail(c, d); if (e.textContent !== t) e.textContent = t; }
        const s = card.querySelector('.om-pxs-sum-t'); if (s && x) s.innerHTML = pxSumTHtml(c, d, x);   // #1144 저장하면 박스(안에 누를 것 없음)
        const tt = card.querySelector('.om-pxs-tot'); if (tt) tt.outerHTML = pxTotHtml(c, d);
    };
    function pxHtml(c, d, show) {
        const x = c.pairX && c.pairX[d]; if (!x) return '';
        if (x.picked && x.picked.length && !x.open) return `<div class="om-pair ok" role="status"><b>저장하면 번호가 다른 현금 줄 ${x.picked.length}개도 입력삭제 ${esc(x.key)} 주소 줄로 바꿔요</b><div class="om-acts"><button type="button" class="om-btn sm" data-cact="pxundo" data-k="${esc(d)}">안 바꿀래요</button><button type="button" class="om-btn sm" data-cact="pxopen" data-k="${esc(d)}" data-show="${esc(x.key)}">더 고르기</button></div></div>`;
        if (!x.open) return '';
        const n = pxSelIds(c, d).length;
        // #1125(대표 11/11 폰) ④ 판(pxOnly) = 맨 위 「이 번호의 주문」 → 「붙은 주소 줄」 → 「현금 줄 붙이기」(찾기·후보) · 묶음마다 제목 한 줄 + 설명 한 줄 · 정리 결과 카드(②③) = 종전 꼴
        const pxHead = c.pxOnly ? `${pxSumHtml(c, d, x)}<div class="om-pxs-top">${normHtml(c)}${pxPairedHtml(c, d)}</div><div class="om-pxs om-pxs-px"><h4 class="om-pxs-h"><i class="om-pxs-no" aria-hidden="true">3</i>매칭할 현금 줄 고르기</h4><b id="om-px-t-${esc(d)}" class="om-pxs-sub">체크하고 저장하면 ② 매칭된 주소 줄이 돼요</b>
                <p class="om-pair-s om-pxs-d">${x.noSeed ? '같은 번호 줄도 목록에 있어요 · 매칭할 줄만 체크하세요' : '같은 번호 줄은 미리 체크했어요'} · 구매자 연락처만 ${esc(x.key)} 번호로 바뀌어요</p>` : '';   // #1131-b(대표 「매칭된 입력삭제라는 걸 알도록 · 심플하게」)
        return `<div class="om-pair om-pairx${c.pxOnly ? ' om-pxs-wrap' : ''}" role="group" data-px="${esc(d)}" aria-labelledby="om-px-t-${esc(d)}">${c.pxOnly ? pxHead : `<b id="om-px-t-${esc(d)}">번호가 다른 현금 줄 가운데 입력삭제 ${esc(x.key)} 주소 줄을 고르세요</b>
                <p class="om-pair-s">손님이 「따로 보내 달라」며 다른 번호로 들어온 줄 등 · 체크한 줄은 저장하면 주소 줄이 돼요(단추를 안 눌러도) · 체크 안 한 줄은 현금 그대로 · 구매자 연락처만 그 번호로 바꿔요(보내는 분 번호 그대로)</p>`}
                <div class="om-cash-q om-pairx-q"><label class="om-sr" for="om-px-q-${esc(d)}">현금 줄 찾기</label><input type="search" id="om-px-q-${esc(d)}" data-cact="pxq" data-k="${esc(d)}" value="${esc(x.q)}" autocomplete="off" spellcheck="false" placeholder="찾기 · 이름·번호 끝자리·주소·품목"></div>
                <div class="om-pairx-b">${pxListHtml(c, d)}</div>
                <div class="om-acts"><button type="button" class="om-btn sm primary" data-cact="pxgo" data-k="${esc(d)}"${n ? '' : ' disabled'}>${pxGoLabel(n, !!c.pxOnly)}</button><button type="button" class="om-btn sm" data-cact="pxclose" data-k="${esc(d)}">닫기</button></div>${c.pxOnly ? '</div>' : ''}</div>`;
    }
    // #970 ④ 판 「이 번호의 주문」 = 주문마다 [일반발송] 체크(입력삭제에서 빼고 스토어 주소로 · 송장도 일반 짝) · [고친 대로 저장]에 같이 저장 · 저장 안 하고 닫으면 버림
    const normSaved = r => { const x = (OM.list || []).find(y => r && y.id === r.id) || r; return (x && x.checked && Array.isArray(x.checked.normal_orders) ? x.checked.normal_orders : []).map(String); };   // 고치기 카드 줄은 확인 표시를 안 들고 있음 = 목록 값
    const normDirty = c => { const x = c && c.norm; if (!x || x.state !== 'done') return false; const a = [...x.sel].sort().join(), b = normSaved(c.rows[0]).slice().sort().join(); return a !== b; };
    async function normLoad(c, d) {
        if (c.norm) return; const r = c.rows[0]; c.norm = { state: 'busy', list: [], sel: new Set(normSaved(r)) }; renderCard();
        const res = await API.lookup(d, ''); if (OM.card !== c) return;
        if (!res.ok) { c.norm.state = 'err'; renderCard(); return; }
        const plat = String(r.plat || '네이버'), L = res.body && Array.isArray(res.body.matches) ? res.body.matches : []; { const by = new Map(); L.filter(m => m.as === 'buyer' && m.plat === plat).forEach(m => { const k = String(m.pno || ('@' + by.size)); const g = by.get(k); if (g) { g.qty = (Number(g.qty) || 0) + (Number(m.qty) || 0); if (String(m.option || '') !== String(g.option || '')) g.option2 = (g.option2 ? g.option2 + ' + ' : '') + m.option; } else by.set(k, Object.assign({}, m)); }); c.norm.list = [...by.values()]; c.norm.cut = cutOf(res.body); }   // 쿠팡 한 주문 상자 여러 줄 = 주문 하나로(식별값 = 주문번호)
        c.norm.state = 'done'; renderCard();
    }
    function normHtml(c) {
        const x = c.norm; if (!x) return ''; if (x.state === 'busy') return '<div class="om-norm" role="status"><p class="om-pair-s">이 번호 주문 찾는 중…</p></div>'; if (x.state === 'err') return '<div class="om-norm" role="alert"><p class="om-pair-s">이 번호 주문을 못 읽었어요 · 일반발송은 최종발주 카드에서 할 수 있어요</p></div>';
        const short = o => [o.option, o.option2].filter(Boolean).map(v => String(v).split('/').pop().replace(/^[^:]*:\s*/, '').trim()).join(' + '), ids = new Set(x.list.map(o => String(o.pno || ''))), gone = [...x.sel].filter(v => !ids.has(v)), r = c.rows[0], paired = pxPaired(lineD(r)).filter(y => y.indiv), allOn = x.list.length && x.list.every(o => o.pno && x.sel.has(String(o.pno)));
        return `<div class="om-norm om-pxs" role="group" aria-label="주문"><h4 class="om-pxs-h"><i class="om-pxs-no" aria-hidden="true">1</i>주문 <span>${x.list.length}건</span></h4>${cutHtml(x.cut, ' (판매처·받는 분 번호 포함)')}<p class="om-pair-s om-pxs-d">일반발송 체크 = 입력삭제에서 빼고 주문 주소로 보내요</p><ul class="om-pair-l om-pxs-l">${x.list.map(o => { const who = `${o.plat} ${String(o.order_no || '').slice(-6)} · ${short(o)} · ${o.qty || 1}박스 · ${o.recv_name || ''}${o.addr ? ' · ' + o.addr : ''}`; return o.pno ? `<li class="om-norm-li om-pxrow"><span class="om-pxrow-t">${esc(who)}</span><span class="om-pxrow-a"><label class="om-norm-ck"><input type="checkbox" data-cact="normchk" data-v="${esc(String(o.pno))}"${x.sel.has(String(o.pno)) ? ' checked' : ''}> 일반발송</label></span>${/개인결제/.test(String(o.option || '') + String(o.option2 || '')) ? '<span class="om-norm-warn om-norm-pw">개인결제창 주문은 일반발송으로 두면 주문 주소로 1줄 더 나가요</span>' : ''}</li>` : `<li><span>${esc(who)} · 주문번호가 없어 여기선 못 골라요 · 최종발주 카드에서</span></li>`; }).join('')}${gone.map(v => `<li><label><input type="checkbox" data-cact="normchk" data-v="${esc(v)}" checked> <span>${esc('주문 ' + v + ' · 발송 전 주문에 없어요(취소·발송됐을 수 있어요) · 체크를 풀면 지워요')}</span></label></li>`).join('')}</ul>${allOn && paired.length ? `<p class="om-pair-s om-norm-warn" role="alert">전부 일반발송이면 매칭된 주소 줄 ${paired.length}개는 주문 없이 나가요 · 확인해 주세요</p>` : ''}</div>`;
    }
    async function normSave(c, msgs) {
        if (!normDirty(c)) return true; const r = c.rows[0], res = await API.normal(r.id, [...c.norm.sel]);
        if (!res.ok) { const m = errText(res, '일반발송 체크를 저장하지 못했어요'); if (msgs) msgs.push(m); else toast(m); return false; }
        if (res.body && res.body.row) { const li = (OM.list || []).find(y => y.id === r.id); if (li) li.checked = res.body.row.checked; } return true;
    }
    // #936 ④ 판 아래 「붙은 주소 줄」 = 이미 그 번호에 붙은 줄(「!」 없음) + 서비스 줄 · 줄마다 서비스 체크(POST /service · 「!」 없는 줄만 켜짐 = 서버 규칙 그대로) · 바뀌면 목록 다시(배지 갱신)
    // #949 [현금으로 변경] = 서버 toCashCells·toCashDate 와 같은 규칙(묶기 전 A·B·K·발송일 복원 · 묶은 뒤 사람이 고친 값은 그대로 · 옛 줄은 B 가 입력삭제 번호가 아니면 K = B · 아니면 받는 분 + guess = 구매자 번호 확인 안내)
    function toCashView(r) {
        const c = r.cells.slice(), o = r.pair_orig, nm = String(c[0] || '').replace(/[!！]/g, '').replace(/\s+/g, ' ').trim() || '제주아꼼이네'; c[0] = nm + '!';
        if (o && digits(o.k)) { const bare = x => String(x || '').replace(/[!！]/g, '').replace(/\s+/g, ' ').trim(); if (o.a && bare(o.a) === nm) c[0] = /[!！]/.test(o.a) ? o.a : o.a + '!'; if (!digits(c[1]) || !digits(o.ab) || digits(c[1]) === digits(o.ab)) c[1] = o.b || ''; c[10] = o.k; return { cells: c, guess: false, ship_date: 'ad' in o && (r.ship_date || null) === (o.ad || null) ? (o.d || null) : r.ship_date }; }
        const ok = digits(r.cells[10]); if (digits(c[1]) && digits(c[1]) !== ok) { c[10] = c[1]; return { cells: c, guess: false, ship_date: r.ship_date }; }
        if (String(c[6] || '').trim()) { c[1] = String(c[6]).trim(); c[10] = String(c[6]).trim(); }
        return { cells: c, guess: true, ship_date: r.ship_date };
    }
    const toCashNote = g => `현금으로 변경했어요 · 「!」${g ? ' · 구매자 번호를 확인해 주세요' : ''}`;
    const pxPaired = d => (OM.list || []).filter(r => r.kind === 'cash' && r.state === 'open' && r.id != null && (r.indiv || r.service) && [r.cells[10], r.cells[1]].map(digits).includes(d));
    function pxPairedHtml(c, d) {
        const L = pxPaired(d); if (!L.length) return '';
        return `<div class="om-pxs om-pxs-paired"><p class="om-pair-n om-pxs-h"><i class="om-pxs-no" aria-hidden="true">2</i>매칭된 주소 줄 ${L.filter(r => !r.service).length}줄 · ${pxBox(L.filter(r => !r.service))}박스${L.some(r => r.service) ? ` <span class="om-pxs-svcn">· 서비스 ${L.filter(r => r.service).length}줄</span>` : ''} ${pxTotHtml(c, d)}<small class="om-pxs-d">이 입력삭제로 나가는 줄이에요 · 서비스 = 주문과 별개 현금 건 · 잘못 매칭했으면 [현금으로 변경] · 줄 글을 누르면 정보·고치기</small></p>
                <ul class="om-pair-l om-pxs-l om-px-paired">${L.map(r => { const id = esc(String(r.id)), pend = cashPend(c, r); return `<li class="om-pxrow${pend ? ' om-pxrow-pend' : ''}"><span class="om-pxrow-t"><button type="button" class="om-pxrow-open" data-cact="pxrowopen" data-v="${id}" aria-label="${esc(pairWhoQ(r))} · 줄 정보 보고 고치기">${esc(pairWhoQ(r))}</button>${pend ? '<small class="om-pend-t">저장하면 현금으로</small>' : ''}${outNote(r) ? `<small class="om-out-t">${esc(outNote(r))}</small>` : ''}</span><span class="om-px-r om-pxrow-a"><label class="om-px-svc"><input type="checkbox" data-cact="pxsvc" data-v="${id}"${svcOn(c, r) && !pend ? ' checked' : ''}${pend ? ' disabled' : ''}> <span>서비스</span></label>${r.indiv && !r.service ? `<button type="button" class="om-btn sm${pend ? ' om-pend-b' : ''}" data-cact="pxdetach" data-v="${id}" aria-pressed="${pend ? 'true' : 'false'}">${pend ? '변경 취소' : '현금으로 변경'}</button>` : '<span class="om-px-ph" aria-hidden="true"></span>'}</span></li>`; }).join('')}</ul></div>`;   // #944 · #1125 대기 · #1142(대표 11/14) 줄 글 = 그 줄 카드 · 대기 표시는 줄 안(줄 높이가 늘어남) · 단추 없는 줄은 빈 자리(오른쪽 조작 같은 세로 선)
    }
    // #1125(대표 11/11) 서비스 체크 = 누르는 즉시 저장 → 화면에만(c.svc) · [고친 대로 저장]·[이 줄도 주소 줄로] 때 같이 저장 · 저장 안 하고 닫으면 버림(일반발송 체크와 같은 꼴)
    const cashPend = (c, r) => !!(c && c.cashQ && c.cashQ.has(String(r.id)) && r.indiv && !r.service);
    const cashJobs = c => c && c.cashQ ? [...c.cashQ].map(id => (OM.list || []).find(y => String(y.id) === id)).filter(r => r && r.state === 'open' && r.indiv && !r.service) : [];
    const svcOn = (c, r) => c && c.svc && c.svc.has(String(r.id)) ? c.svc.get(String(r.id)) : !!r.service;
    const svcJobs = c => { if (!c || !c.svc || !c.svc.size) return []; return [...c.svc].filter(([id, on]) => { if (c.cashQ && c.cashQ.has(id)) return false;   // 같은 줄 현금 변경 대기 = 현금 변경 우선
         const r = (OM.list || []).find(y => String(y.id) === id); return r && !!r.service !== on; }).map(([id, on]) => ({ id: Number(id), on })); };
    const svcDirty = c => svcJobs(c).length > 0;
    function pxSvc(c, b) { (c.svc = c.svc || new Map()).set(String(b.dataset.v), !!b.checked); const sv = $('om-card-save'); if (sv) sv.innerHTML = saveLabel(blankN()); pxSumSync(); }
    async function svcSave(c, msgs) {
        const jobs = svcJobs(c); if (!jobs.length) return true; let bad = 0, why = '';
        for (const on of [true, false]) { const ids = jobs.filter(j => j.on === on).map(j => j.id); if (!ids.length) continue; const res = await API.service({ ids, on }); const n = res.ok && res.body ? Number(res.body.n) || 0 : 0; if (n < ids.length) { bad += ids.length - n; why = why || (res.ok ? ((res.body && res.body.skipped && res.body.skipped[0] && res.body.skipped[0].why) || '') : errText(res, '')); } }
        c.svc = null; if (bad) { const m = `서비스 표시 ${bad}줄은 못 바꿨어요${why ? ' · ' + why : ''}`; if (msgs) msgs.push(m); else toast(m); return false; } return true;
    }
    // 현금으로 변경 대기 저장 = 줄마다 PUT to_cash(#944 와 같은 몸통) · 되돌리기 = 같은 입력삭제 번호로 다시 pair(여러 줄 한 번에 · pick 길)
    async function cashSave(c, msgs) {
        const L = cashJobs(c); if (!L.length) return { n: 0 };
        const done = [], key = c.pxOnly ? c.pxOnly.show : ''; let bad = 0, why = '', guess = false;
        for (const r of L) { const tv = toCashView(r); const res = await API.update(r.id, Object.assign(putBody(Object.assign({}, r, { cells: tv.cells, ship_date: tv.ship_date })), { to_cash: true })); if (res.ok) { done.push(Number(r.id)); if (tv.guess) guess = true; } else { bad++; why = why || errText(res, ''); } }
        if (bad) msgs.push(`현금으로 변경 ${bad}줄은 못 했어요${why ? ' · ' + why : ''}`);
        return { n: done.length, guess, run: done.length && key ? async () => { const y = await API.pair({ key, ids: done, pick: true }); toast(y.ok && y.body && y.body.n ? `입력삭제 ${key} 주소 줄로 다시 매칭했어요(${y.body.n}줄)` : errText(y, '되돌리지 못했어요')); load(); } : null };
    }
    // #1125 한 판에 섞인 대기(현금으로 변경 → 일반발송 → 서비스) 저장 순서 한 곳 · 실패는 토스트 한 번에 모아
    async function pendSave(c) {
        const msgs = [], cs = await cashSave(c, msgs); await normSave(c, msgs); await svcSave(c, msgs); c.cashQ = null;   // 서비스는 현금 변경 대기 줄을 건너뜀(svcJobs) → 그 뒤 비움
        if (msgs.length) toast(msgs.join(' · ')); return cs;
    }
    const cashDone = (c, cs, pairBand) => { if (!cs || !cs.n) return; const t = `${cs.n}줄을 현금 손님 줄로 바꿨어요${cs.guess ? ' · 구매자 번호를 확인해 주세요' : ''}`; if (pairBand || !cs.run) toast(t); else undoShow(t, cs.run); };   // 되돌리기 띠는 하나뿐 = 짝짓기 띠가 뜨면 현금 변경은 토스트로
    // #944 ④ 판 「붙은 주소 줄」 [떼기] = 그 줄을 현금 손님 줄로(PUT to_cash · #949 붙기 전 B·K) · 되돌리기 = 같은 입력삭제 번호로 다시 pair
    // #1125(대표 11/11) 「붙은 주소 줄」 [현금으로 변경] = 누르는 즉시 PUT → 화면 대기(c.cashQ) · 다시 누르면 취소 · [고친 대로 저장]·[이 줄도 주소 줄로] 때 저장(pendSave) · 저장 안 하고 닫으면 버림
    function pxDetach(c, b) {
        const id = String(b.dataset.v), r = (OM.list || []).find(x => String(x.id) === id); if (!r || !r.indiv || r.service) return;
        const q = c.cashQ = c.cashQ || new Set(); if (q.has(id)) q.delete(id); else q.add(id);
        renderCard(); const back = $('om-card').querySelector(`[data-cact="pxdetach"][data-v="${id}"]`); if (back) back.focus({ preventScroll: true });
    }
    // 판 다시 그림(치는 칸이 있으면 0.4초마다 미룸 · #857)
    function pxRedraw(c) { const go = () => { if (OM.card !== c || c._saving) return; if (cardTyping()) { setTimeout(go, 400); return; } renderCard(); }; go(); }
    // #1142(대표 「매칭된 건 매칭할 건들도 클릭하면 정보 나오고 수정되는 카드」) ②·③ 줄 글 = 메모함 현금 줄을 눌렀을 때와 같은 고치기 카드(editOpen · 같은 저장 길) · 닫거나 저장하면 이 판으로 돌아옴(back · 판의 대기 체크 그대로)
    function pxRowOpen(c, id) {
        if (!c.pxOnly || c._saving) return; const r = (OM.list || []).find(x => String(x.id) === String(id)); if (!r) return;
        c._backFocus = String(id); editOpen(r, { back: c });
    }
    function pxBackOpen(p) {
        if (OM.card || !OM.el || OM.el.hidden) return;
        p.confirm = false; p._saving = false; OM.card = p;
        renderCard(); $('om-card').hidden = false; $('om-card-back').hidden = false;
        hbPush('omcard', () => cardClose(false, true));
        const f = $('om-card').querySelector(`[data-cact="pxrowopen"][data-v="${p._backFocus}"]`) || $('om-card-save'); if (f) f.focus({ preventScroll: true });
        load().then(() => pxRedraw(p));
    }
    const pxEmptyHtml = (c, k) => isPhoneKey(k.d) && pxCands(c, k.d).length ? `<div class="om-pair ok" role="group"><b>메모함에 이 번호(${esc(k.show)}) 현금 줄이 없어요 · 다른 번호로 들어온 줄이면 [추가 매칭]으로 고를 수 있어요</b><div class="om-acts">${pxBtn(k.d, k.show)}</div></div>` : '';
    const pxAllHtml = c => { const X = c.pairX || {}; return Object.keys(X).map(d => pxHtml(c, d, X[d].key)).join(''); };
    const pxJobs = c => { const ok = new Set(pair1Keys(c).map(k => k.d)); return Object.keys(c.pairX || {}).filter(d => ok.has(d)).map(d => { const x = c.pairX[d], ids = x && x.open ? pxSelIds(c, d).map(Number) : x && x.picked && x.picked.length ? x.picked.slice() : []; return ids.length ? { key: x.key, ids, pick: true } : null; }).filter(Boolean); };   // #934-b 판에서 체크만 하고 단추를 안 눌러도 저장 때 보냄   // 지금 카드에 남은 입력삭제 번호만(번호를 바꾸거나 줄을 뺀 뒤 옛 번호로 안 보냄 · hintPicks 와 같게)
    function pxRefresh(c, d) {   // 찾기 글자를 치는 중 = 목록·단추만 다시(입력 칸은 그대로 · #857)
        const box = $('om-card').querySelector(`.om-pairx[data-px="${d}"]`); if (!box) return;
        box.querySelector('.om-pairx-b').innerHTML = pxListHtml(c, d);
        const n = pxSelIds(c, d).length, go = box.querySelector('[data-cact="pxgo"]'); if (go) { go.disabled = !n; go.innerHTML = pxGoLabel(n, !!c.pxOnly); }
        const sv = $('om-card-save'); if (sv && c.mode === 'edit' && !c.wait) sv.innerHTML = saveLabel(blankN()); pxSumSync();   // #934-b 「고친 대로 저장 + n줄 짝짓기」
    }
    const cardTyping = () => { const ae = document.activeElement; return !!(ae && $('om-card').contains(ae) && /^(INPUT|TEXTAREA)$/.test(ae.tagName) && ae.type !== 'checkbox' && ae.type !== 'radio') || !!CAL.inp || !!(CAL.nat && CAL.nat.isConnected); };   // #857 치는 칸이 있으면 다시 안 그림
    function listRefreshCard(c) {   // #935 정리 결과 카드 = 목록 1회 재조회(폰 옛 목록 탓 ②·추가 매칭 후보 누락 막기) → 끝나면 카드 다시(치는 중이면 0.4초마다 미룸)
        if (!c || c.mode !== 'new' || c._refreshed) return; c._refreshed = true;
        load().then(() => { const go = () => { if (OM.card !== c || c._saving) return; if (cardTyping()) { setTimeout(go, 400); return; } renderCard(); }; go(); });   // 저장 중이면 건너뜀(저장 뒤 load 가 그림)
    }
    async function pxOpen(c, d, show, o) { await load(); if (OM.card !== c) return; const x = pxState(c, d, show); x.open = true; if (o && o.noSeed) { x.seeded = true; x.noSeed = true; } if (c.pxOnly && !x.seeded) { x.seeded = true; pxCands(c, d).filter(r => pxSame(r, d)).forEach(r => x.sel.add(String(r.id))); x.seedIds = new Set(x.sel); }   /* #1131-c seedIds = 미리 체크(요약 「바뀐 것」에서 뺌) */ renderCard(); const q = $('om-card').querySelector(`#om-px-q-${d}`); if (q) q.focus({ preventScroll: true }); if (c.pxOnly) normLoad(c, d); }
    // #947 고른 줄이 60줄 넘을 수 있음(단체 120줄) = 서버 한 번에 60줄 → 나눠 보냄(60줄 이하 = 종전과 같은 요청 1회) · 실패하면 거기서 멈춤(된 줄은 되돌리기에 남음)
    async function pairPick(key, ids) {
        let n = 0, sent = 0; const undo = [];
        for (let i = 0; i < ids.length; i += PAIR_CHUNK) {
            const res = await API.pair({ key, ids: ids.slice(i, i + PAIR_CHUNK), pick: true });
            if (!res.ok) return { ok: false, res, n, sent, undo };
            n += Number(res.body && res.body.n) || 0; sent += Math.min(PAIR_CHUNK, ids.length - i); (res.body && Array.isArray(res.body.undo) ? res.body.undo : []).forEach(u => undo.push(u));
        }
        return { ok: true, n, sent, undo };
    }
    async function pairUndoAll(undo) {
        for (let i = 0; i < undo.length; i += PAIR_CHUNK) { const y = await API.pair({ undo: true, rows: undo.slice(i, i + PAIR_CHUNK) }); if (!y.ok) { toast(errText(y, '되돌리지 못했어요')); load(); return; } }
        toast('현금 줄로 되돌렸어요'); load();
    }
    async function pxRunNow(c, d) {   // ④ 고치기 카드(메모함 입력삭제 줄) = 저장할 것 없이 바로
        const x = c.pairX[d], ids = pxSelIds(c, d).map(Number); if (!ids.length) return;
        if (c.dirty) { toast('고친 글이 있어요 · [고친 대로 저장]을 누르면 같이 짝지어요'); return; }
        const go = $('om-card').querySelector(`.om-pairx[data-px="${d}"] [data-cact="pxgo"]`); if (go) { go.disabled = true; go.textContent = '바꾸는 중…'; }
        const pr = await pairPick(x.key, ids), n = pr.n, undo = pr.undo;
        if (OM.card !== c) return;
        if (!pr.ok && !pr.sent) { toast(errText(pr.res, '현금 줄을 주소 줄로 못 바꿨어요') + ' · 현금 줄 그대로예요'); renderCard(); return; }
        const cs = await pendSave(c); if (OM.card !== c) return;   // #970 같은 판 체크도 같이 · #1125 현금으로 변경·서비스 대기도(되돌리기 띠는 짝짓기 것 · 현금 변경은 토스트)
        if (cs.n) toast(`${cs.n}줄을 현금 손님 줄로 바꿨어요`);
        x.open = false; x.sel.clear();
        if (n) { cardClose(true); undoShow(`현금 줄 ${n}개를 입력삭제 ${x.key} 주소 줄로 바꿨어요`, () => pairUndoAll(undo)); }   // 카드를 닫아야 되돌리기 띠를 누를 수 있음(열어 두면 카드 뒤에 깔림 · 총괄 결정)
        if (!pr.ok) toast(errText(pr.res, '현금 줄을 주소 줄로 못 바꿨어요') + ` · ${n}줄까지 바꿨고 나머지 ${ids.length - pr.sent}줄은 현금 그대로예요`);
        else if (!n) toast('바꾼 줄이 없어요 · 이미 주소 줄이거나 비운 줄이에요');
        await load(); if (OM.card === c) renderCard();
    }
    // ⑤ 현금 줄 고치기 카드 → 열린 입력삭제 줄 목록(전부 · 번호 무관) → 하나 골라 그 주문의 주소 줄로
    const pyLines = () => { const L = OM.list || [], m = new Map(); L.forEach(x => { const d = lineD(x); if (x.kind !== 'line' || x.state !== 'open' || !isPhoneKey(d) || m.has(d) || !isIndivText(x)) return; const rows = L.filter(y => y.kind === 'cash' && y.state === 'open' && y.indiv && [y.cells[10], y.cells[1]].map(digits).includes(d)); m.set(d, { d, show: lineShow(x), note: String(x.note || '').trim(), when: hintWhen(x.entry && x.entry.created_at), at: Date.parse(String((x.entry && x.entry.created_at) || '')) || 0, date: x.ship_date || null, n: rows.length, boxes: rows.reduce((t, r) => t + qtyOf(r), 0) }); }); return [...m.values()].sort((a, b) => b.at - a.at); };
    const pyRowOk = (c, r) => !!(c && c.mode === 'edit' && c.rows.length === 1 && r && r.kind === 'cash' && !r.indiv && !r.service && r.id != null);
    const pyWho = l => [l.show, l.note, l.when, l.date ? md(l.date) + ' 발송' : '', l.n ? `주소 줄 ${l.n}줄(${l.boxes}박스)` : '주소 줄 없음'].filter(Boolean).join(' · ');
    function pyHtml(c) {
        const r = c.rows[0]; if (!pyRowOk(c, r)) return '';
        const rk = digits(r.cells[10]), lines0 = pyLines(); if (!lines0.length) return '';
        const lines = lines0.filter(l => l.d === rk).concat(lines0.filter(l => l.d !== rk));   // #966 이 줄 구매자 번호와 같은 입력삭제 줄 먼저
        const y = c.pairY || (c.pairY = { open: false, pick: null });
        if (!y.open) return `<div class="om-pair ok" role="group"><b>이 현금 줄이 입력삭제 주문의 주소 줄이면 그 주문에 매칭할 수 있어요</b><div class="om-acts"><button type="button" class="om-btn sm" data-cact="pyopen">입력삭제 주문에 매칭하기</button></div></div>`;
        if (y.pick && !lines.some(l => l.d === y.pick)) y.pick = null;
        return `<div class="om-pair om-pairy" role="group" aria-labelledby="om-py-t"><b id="om-py-t">어느 입력삭제 주문의 주소 줄인가요?</b>
                <p class="om-pair-s">열린 입력삭제 줄 전부 · 번호가 달라도 돼요 · 매칭하면 그 주문 묶음으로 옮기고 구매자 연락처만 그 번호로 바꿔요(보내는 분 번호 그대로)</p>
                <ul class="om-pair-l">${lines.map(l => `<li><label><input type="radio" name="om-py" data-cact="pypick" data-k="${esc(l.d)}"${y.pick === l.d ? ' checked' : ''}> <span>${esc(pyWho(l))}${l.d === rk ? ' <small class="om-px-k">구매자 번호 같음</small>' : ''}</span></label></li>`).join('')}</ul>
                <div class="om-acts"><button type="button" class="om-btn sm primary" data-cact="pygo"${y.pick ? '' : ' disabled'}>이 주문에 매칭</button><button type="button" class="om-btn sm" data-cact="pyclose">닫기</button></div></div>`;
    }
    async function pyRun(c) {
        const r = c.rows[0], y = c.pairY, l = y && y.pick && pyLines().find(x => x.d === y.pick); if (!pyRowOk(c, r) || !l) return;
        if (c.dirty) { toast('고친 글이 있어요 · [고친 대로 저장]을 누르면 같이 매칭해요'); return; }   // 워커2 점검 = 고친 칸이 조용히 버려지지 않게
        const go = $('om-card').querySelector('[data-cact="pygo"]'); if (go) { go.disabled = true; go.textContent = '매칭하는 중…'; }
        const res = await API.pair({ key: l.show, ids: [Number(r.id)], pick: true });
        if (OM.card !== c) return;
        if (!res.ok) { toast(errText(res, '입력삭제 주문에 매칭하지 못했어요') + ' · 현금 줄 그대로예요'); renderCard(); return; }
        const n = Number(res.body && res.body.n) || 0, undo = res.body && Array.isArray(res.body.undo) ? res.body.undo : [];
        if (!n) { toast('매칭하지 못했어요 · 이미 주소 줄이거나 비운 줄이에요'); y.open = false; renderCard(); return; }
        cardClose(true);
        undoShow(`이 현금 줄을 입력삭제 ${l.show} 주소 줄로 바꿨어요`, async () => { const z = await API.pair({ undo: true, rows: undo }); toast(z.ok ? '현금 줄로 되돌렸어요' : errText(z, '되돌리지 못했어요')); load(); });
        load();
    }
    // #934-b 고치기 카드의 「저장할 짝」 = ④ pxOnly 판에서 체크한 줄(pxSelIds) 또는 ⑤ 붙이기 판에서 고른 입력삭제 줄 → [고친 대로 저장] 뒤 같은 POST pair(pxRunNow·pyRun 과 같은 body) · 되돌리기 띠
    const editPairJob = c => {
        if (!c || c.mode !== 'edit' || c.rows.length !== 1) return null;
        if (c.pxOnly) { const d = c.pxOnly.d, x = c.pairX && c.pairX[d], ids = pxSelIds(c, d).map(Number); return x && x.open && ids.length ? { key: x.key, ids, what: `현금 줄 ${ids.length}개를 입력삭제 ${x.key} 주소 줄로` } : null; }   // 워커2 점검 = 판을 [닫기] 했으면 안 보냄
        const r = c.rows[0], y = c.pairY, l = y && y.open && y.pick && pyRowOk(c, r) ? pyLines().find(x => x.d === y.pick) : null;
        return l ? { key: l.show, ids: [Number(r.id)], what: `이 현금 줄을 입력삭제 ${l.show} 주소 줄로` } : null;
    };
    async function editPairRun(c) {
        const j = editPairJob(c); if (!j) return;
        const pr = await pairPick(j.key, j.ids), n = pr.n, undo = pr.undo;
        if (!pr.ok && !pr.sent) { toast('저장은 됐지만 짝짓기는 못 했어요 · ' + errText(pr.res, '다시 시도해 주세요') + ' · 현금 줄 그대로예요'); return; }
        if (n) undoShow(`${j.what} 바꿨어요`, () => pairUndoAll(undo));
        if (!pr.ok) toast('저장은 됐지만 ' + errText(pr.res, '짝짓기가 끊겼어요') + ` · ${n}줄까지 바꿨고 나머지 ${j.ids.length - pr.sent}줄은 현금 그대로예요`);
        else if (!n) toast('저장은 됐지만 바꾼 줄이 없어요 · 이미 주소 줄이거나 비운 줄이에요');
    }
    const editPairHtml = c => {   // 고치기 카드 = 종전처럼 묻기 0 · ④ 메모함 입력삭제 줄의 [추가 매칭]으로 열었을 때(pxOnly)와 ⑤ 현금 줄만 예외
        if (!c || c.mode !== 'edit' || c.rows.length !== 1) return '';
        if (c.pxOnly) { const d = c.pxOnly.d, show = c.pxOnly.show; return pxHtml(c, d, show) || `<div class="om-pair ok" role="group"><b>입력삭제 ${esc(show)} 줄에 번호가 다른 현금 줄을 주소 줄로 더 붙일 수 있어요</b><div class="om-acts">${pxBtn(d, show)}</div></div>`; }
        return pyHtml(c);
    };
    function pairHtml(c) {
        const keys = pair1Keys(c); if (!keys.length) return editPairHtml(c);   // #934 고치기 카드 ④·⑤
        let h = '';
        const p1 = c.pair1 || (c.pair1 = { sel: new Set(), key: keys.length === 1 ? keys[0].d : null, hide: false });
        if (p1.key && !keys.some(k => k.d === p1.key)) p1.key = null;
        if (!p1.key && keys.length === 1) p1.key = keys[0].d;
        const rows1 = pair1Rows(c);
        { const seen = p1.seen || (p1.seen = new WeakSet()); rows1.forEach(x => { if (!seen.has(x.r)) { seen.add(x.r); p1.sel.add(x.r); } }); }   // #900 1-H 기본 = 전부 체크(종전 안 고름) · 열쇠 = 줄 객체(파일 다시 넣기·앞줄 빠짐·줄 빼기로 번호가 밀려도 그 줄 그대로)
        const on1 = rows1.filter(x => p1.sel.has(x.r)).length;
        if (rows1.length && !p1.hide && !indKeyOk(c)) {   // #895 「입력삭제 주소예요」를 켜고 번호를 넣었으면 = 그쪽이 짝(같은 걸 두 번 안 물음)
            const kTxt = keys.length === 1 ? keys[0].show + (keys[0].saved ? ' 건(메모함)' : '') : '번호(아래에서 고르기)';
            h += `<div class="om-pair" role="group" aria-labelledby="om-pair1-t"><b id="om-pair1-t">이 현금 줄 ${rows1.length}개가 입력삭제 ${esc(kTxt)} 주소 줄인가요?</b>
                <p class="om-pair-s">맞는 줄만 체크하세요 · 체크 안 한 줄은 현금 그대로예요</p>
                ${keys.length > 1 ? `<div class="om-seg" role="radiogroup" aria-label="입력삭제 번호">${keys.map(k => `<button type="button" role="radio" class="om-seg-b" data-cact="p1key" data-k="${esc(k.d)}" aria-checked="${p1.key === k.d ? 'true' : 'false'}">${esc(k.show)}${k.saved ? ' <small>메모함</small>' : ''}</button>`).join('')}</div>` : ''}
                ${chkHtml('p1', 'card', rows1.map(x => ({ v: String(x.ri), r: x.r })), new Set(rows1.filter(x => p1.sel.has(x.r)).map(x => String(x.ri))))}
                <div class="om-acts"><button type="button" class="om-btn sm primary" data-cact="p1go"${on1 && p1.key ? '' : ' disabled'}>주소 줄로 짝짓기${on1 ? ' <small>' + on1 + '줄</small>' : ''}</button><button type="button" class="om-btn sm" data-cact="p1no">현금 그대로</button>${p1.key ? pxBtn(p1.key, (keys.find(k => k.d === p1.key) || {}).show) : ''}</div></div>`;
        }
        const p2 = c.pair2 || (c.pair2 = {});
        pairKeys(c).forEach(k => {   // ② = 이 카드의 입력삭제 줄 번호만
            const saved = savedCashOf(k.d); if (!saved.length) { h += hintSlot(c, k) || pxEmptyHtml(c, k) || (lostNote(k.d) ? `<div class="om-pair ok" role="status">${lostNote(k.d)}</div>` : ''); return; }   // #895 ④ 번호로 짝 줄이 없으면 = 후보 묶음 고르기 · #934 그것도 없으면 [추가 매칭] · #935 풀린 줄만 있으면 글
            if (p2[k.d] === 'no') return;
            const sel2 = chkSel(c, 'p2', k.d, saved.map(r => String(r.id))), on2 = saved.filter(r => sel2.has(String(r.id))).length;   // #900 1-H
            h += p2[k.d] === 'yes'
                ? `<div class="om-pair ok" role="status"><b>저장하면 메모함 현금 줄 ${on2}개${on2 < saved.length ? `(${saved.length}개 중)` : ''}를 입력삭제 ${esc(k.show)} 주소 줄로 바꿔요</b><div class="om-acts"><button type="button" class="om-btn sm" data-cact="p2undo" data-k="${esc(k.d)}">안 바꿀래요</button>${pxBtn(k.d, k.show)}</div></div>`
                : `<div class="om-pair" role="group"><b>메모함에 이 번호(${esc(k.show)}) 현금 줄 ${saved.length}개가 있어요 · 입력삭제 주소 줄로 바꿀까요?</b><p class="om-pair-s">체크한 줄은 저장하면 주소 줄이 돼요 · 현금으로 두려면 [현금 그대로]</p>${lostNote(k.d)}
                    ${chkHtml('p2', k.d, saved.map(r => ({ v: String(r.id), r })), sel2)}
                    <div class="om-acts"><button type="button" class="om-btn sm primary" data-cact="p2yes" data-k="${esc(k.d)}"${on2 ? '' : ' disabled'}>바꾸기</button><button type="button" class="om-btn sm" data-cact="p2no" data-k="${esc(k.d)}">현금 그대로</button>${pxBtn(k.d, k.show)}</div></div>`;
        });
        return h + pxAllHtml(c);   // #934 열린 「추가 매칭」 판·고른 결과(번호마다 하나)
    }
    function pair1Go(c) {
        const p1 = c.pair1, k = p1 && pair1Keys(c).find(x => x.d === p1.key); if (!p1 || !c.rows.some(r => p1.sel.has(r))) return;
        if (!k) { p1.key = null; toast('입력삭제 번호가 바뀌었어요 · 번호를 다시 확인하고 골라 주세요'); renderCard(); return; }   // #875 카드에서 번호를 고친 뒤 누름 = 조용히 안 됨 막기
        let n = 0;
        c.rows.forEach(r => { if (!p1.sel.has(r) || r.kind !== 'cash' || r.indiv) return; if (!r.pair_orig && digits(r.cells[10])) r.pair_orig = { a: r.cells[0] || '', b: r.cells[1] || '', k: r.cells[10], d: r.ship_date || null }; const oldK = digits(r.cells[10]); if (!digits(r.cells[1]) || digits(r.cells[1]) === oldK) r.cells[1] = k.show; r.cells[10] = k.show; r.cells[0] = String(r.cells[0] || '').replace(/[!！]/g, '').replace(/\s+/g, ' ').trim(); r.indiv = true; if (k.saved) r._pairSaved = k.show; n++; });   // ③ 메모함 입력삭제 줄 = 저장 뒤 POST pair(같은 묶음이 아니라 서버 markIndiv 가 못 짝지음)
        p1.sel.clear(); c.dirty = true; renderCard();
        toast(`${n}줄을 입력삭제 ${k.show} 주소 줄로 짝지었어요 · 저장해야 들어가요`);
    }
    // 저장 뒤 ②(고른 번호만) — 실패해도 저장은 그대로(지금과 같은 상태 = 현금 줄)
    const PAIR_CHUNK = 60;
    // #899 5-b 저장 때 「똑같은 줄은 빼고 저장」으로 뺀 입력삭제 줄(메모함에 같은 줄이 이미 있음) — 그 묶음에 입력삭제 줄이 없어져 서버가 주소 줄로 못 짝지음
    //   → 같은 카드의 현금 줄 가운데 K·B 번호가 그 번호인 줄(입력삭제 줄이 남았으면 서버 markIndiv 가 짝지었을 줄과 같은 집합)에 _pairSaved 표식 → 저장 뒤 pair2Run 이 메모함 그 줄과 짝
    function dupPairMark(rows, sameIdx) {
        const keys = new Map(); sameIdx.forEach(i => { const r = rows[i]; if (r && r.kind === 'line' && isIndivText(r) && digits(r.key).length >= 8) keys.set(digits(r.key), telShow(r.key)); });
        if (keys.size) rows.forEach((r, i) => { if (sameIdx.has(i) || r.kind !== 'cash' || r._pairSaved) return; const d = [r.cells[10], r.cells[1]].map(digits).find(x => keys.has(x)); if (d) r._pairSaved = keys.get(d); });
    }
    async function pair2Run(c, sent, saved) {
        const jobs = new Map();   // 번호 → { key, ids }
        pairKeys(c).forEach(k => { const ans = (c.pair2 || {})[k.d]; if (ans === 'no' || (ans !== 'yes' && !chkGot(c, 'p2', k.d))) return; const ids = p2Rows(c, k.d).map(r => r.id); if (ids.length) jobs.set(k.d, { key: k.show, ids }); });   // 워커2 점검 = 체크 목록을 안 그린 번호(저장 전 목록이 바뀜·번호 고친 직후)는 안 보냄   // #934-b(총괄 결정) ② = [바꾸기]를 안 눌러도 체크된 줄은 저장 때 짝(입력 먼저 · 체크 = 뜻) · [현금 그대로] 번호만 제외 · 12:00·12:45 실사례 = 체크 그대로 [저장] → /pair 0
        (sent || []).forEach((r, i) => { const sv = saved && saved[i]; if (!r._pairSaved || r.service || !sv || sv.id == null || sv.kind !== 'cash') return; const d = digits(r._pairSaved), j = jobs.get(d) || { key: r._pairSaved, ids: [] }; j.ids.push(sv.id); const po = r.pair_orig || (r._ik != null && digits(r._ik0) ? { a: r.cells[0] || '', b: r._ib0 || '', k: r._ik0, d: r.ship_date || null } : null); if (po) (j.origs = j.origs || {})[sv.id] = po; jobs.set(d, j); });   // #949 화면이 저장 전에 번호를 바꾼 줄 = 묶기 전 값을 같이   // ③ 방금 저장한 줄(보낸 순서 = 받은 순서)
        const picks = hintPicks(c).concat(pxJobs(c));   // #895 ④ 사람이 고른 후보 묶음 = pick(번호 대조 없이) · #934 추가 매칭으로 고른 줄
        if (!jobs.size && !picks.length) return;
        let n = 0, sentN = 0; const undo = [];   // n = 서버가 바꾼 줄 · sentN = 보내서 처리 끝난 줄(실패 안내의 「나머지」 = 아직 안 보낸 줄 · aa 점검 #899)
        // #899 서버 /pair 는 한 번에 60줄까지(order-memo.js ids.slice(0, 60)) → 60줄씩 차례로 · 실패하면 거기서 멈춤(같은 줄 두 번 안 감 · 된 줄은 되돌리기에 남음)
        const all = [...jobs.values()].concat(picks), total = all.reduce((t, j) => t + j.ids.length, 0);
        outer: for (const j of all) {
            for (let i = 0; i < j.ids.length; i += PAIR_CHUNK) {
                const ids = j.ids.slice(i, i + PAIR_CHUNK), res = await API.pair(Object.assign(j.pick ? { key: j.key, ids, pick: true } : { key: j.key, ids }, j.origs ? { origs: j.origs } : {}));
                if (!res.ok) { toast(errText(res, '현금 줄을 주소 줄로 못 바꿨어요') + (sentN ? ` · ${n}줄까지 바꿨고 나머지 ${total - sentN}줄은 현금 그대로예요` : ' · 현금 줄 그대로예요')); break outer; }
                n += Number(res.body && res.body.n) || 0; sentN += ids.length; (res.body && Array.isArray(res.body.undo) ? res.body.undo : []).forEach(u => undo.push(u));
            }
        }
        if (n) undoShow(`현금 줄 ${n}개를 입력삭제 주소 줄로 바꿨어요`, async () => {   // 되돌리기도 서버가 한 번에 60줄까지 = 나눠 보냄
            let back = 0; for (let i = 0; i < undo.length; i += PAIR_CHUNK) { const y = await API.pair({ undo: true, rows: undo.slice(i, i + PAIR_CHUNK) }); if (!y.ok) { toast(errText(y, '되돌리지 못했어요') + (back ? ` · ${back}줄은 되돌렸어요` : '')); load(); return; } back += Number(y.body && y.body.n) || 0; }
            toast('현금 줄로 되돌렸어요'); load();
        });
    }
    // ── #895 ④(#894 F4 · claude-69 계약) 입력삭제 줄 카드에서 그 번호로 짝 될 현금 줄이 없으면 = GET pair-hint → 품목별 박스가 그 주문과 딱 같은 현금 줄 묶음 후보
    //   여럿이면 고르기(기본 안 고름) → [이 묶음으로 바꾸기] = 저장 뒤 POST pair { key, ids, pick: true } · 옛 서버(404)·실패 = 안 보임(종전 그대로)
    //   불러오는 동안·후보 0 = 아무것도 안 그림(종전 화면 그대로 · verify-874) · 후보가 오면 다시 그림 — 카드 칸을 치는 중이면 그 칸을 떠난 뒤(#857)
    function hintSlot(c, k) {
        const H = c.hint || (c.hint = {}); if (!H[k.d]) { H[k.d] = { st: 'busy' }; hintLoad(c, k); }
        const h = hintHtml(c, k); return h ? `<div class="om-hintslot" data-hk="${esc(k.d)}">${h}</div>` : '';
    }
    async function hintLoad(c, k) {
        const res = API.pairHint ? await API.pairHint(k.show) : { ok: false }, b = res.ok && res.body ? res.body : null;   // 옛 짝 API 묶음(검증 가짜 등) = 안 부름
        c.hint[k.d] = { st: 'done', groups: b && Array.isArray(b.groups) ? b.groups.filter(g => g && Array.isArray(g.ids) && g.ids.length).slice(0, 5) : [], need: b && Array.isArray(b.need) ? b.need : [] };
        if (OM.card !== c || !c.hint[k.d].groups.length) return;
        const typing = () => { const ae = document.activeElement; return !!(ae && $('om-card').contains(ae) && /^(INPUT|TEXTAREA)$/.test(ae.tagName) && ae.type !== 'checkbox' && ae.type !== 'radio') || !!CAL.inp || !!(CAL.nat && CAL.nat.isConnected); };
        const go = () => { if (OM.card !== c) return; if (typing()) { setTimeout(go, 400); return; } renderCard(); };   // 치는 칸이 있으면 0.4초마다 다시 봄(칸을 떠나고 누르는 단추가 끝난 뒤 그림)
        go();
    }
    const hintWhen = iso => { const t = Date.parse(String(iso || '')); if (!Number.isFinite(t)) return ''; const d = new Date(t + 9 * 3600e3); return `${d.getUTCMonth() + 1}/${d.getUTCDate()} ${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())} 저장`; };
    const hintItems = items => (Array.isArray(items) ? items : []).map(it => `${shortOpt(optBase(it.opt))} ${Number(it.qty) || 0}`).join(' · ');
    function hintHtml(c, k) {
        const x = c.hint && c.hint[k.d], sel = (c.pair3 || {})[k.d];
        if (!x || x.st !== 'done' || !x.groups.length || sel === 'no') return '';
        const g0 = sel && x.groups.find(g => String(g.entry_id) === sel);
        if (g0) {   // #900 1-H 고른 묶음 = 줄마다 체크(기본 전부 · 메모함 목록에 다 있을 때만 줄 글 · 아니면 개수만)
            const rs = g0.ids.map(id => (OM.list || []).find(r => String(r.id) === String(id))).filter(Boolean), sel3 = chkSel(c, 'p3', k.d, g0.ids.map(String)), on3 = g0.ids.filter(id => sel3.has(String(id))).length;
            return `<div class="om-pair ok" role="group"><b>저장하면 메모함 현금 줄 ${on3}개${on3 < g0.ids.length ? `(${g0.ids.length}개 중)` : ''}(${esc(hintWhen(g0.created_at))})를 입력삭제 ${esc(k.show)} 주소 줄로 바꿔요</b>${rs.length === g0.ids.length ? chkHtml('p3', k.d, rs.map(r => ({ v: String(r.id), r })), sel3) : ''}<div class="om-acts"><button type="button" class="om-btn sm" data-cact="h3undo" data-k="${esc(k.d)}">안 바꿀래요</button>${pxBtn(k.d, k.show)}</div></div>`;
        }
        const pk = (c.pick3 || {})[k.d];
        return `<div class="om-pair" role="group"><b>입력삭제 ${esc(k.show)} 주문과 박스 수가 같은 현금 줄 묶음이 있어요 · 이 주문의 주소 줄인가요?</b>
                ${x.need.length ? `<p class="om-pair-s">남은 주문 = ${esc(hintItems(x.need))}</p>` : ''}
                <ul class="om-pair-l">${x.groups.map(g => `<li><label><input type="radio" name="om-h3-${esc(k.d)}" data-cact="h3pick" data-k="${esc(k.d)}" data-g="${esc(String(g.entry_id))}"${String(pk) === String(g.entry_id) ? ' checked' : ''}> <span>${esc(hintWhen(g.created_at))} · ${Number(g.boxes) || g.ids.length}박스 · ${esc(hintItems(g.items))}</span></label></li>`).join('')}</ul>
                <div class="om-acts"><button type="button" class="om-btn sm primary" data-cact="h3yes" data-k="${esc(k.d)}"${pk ? '' : ' disabled'}>이 묶음으로 바꾸기</button><button type="button" class="om-btn sm" data-cact="h3no" data-k="${esc(k.d)}">현금 그대로</button>${pxBtn(k.d, k.show)}</div></div>`;
    }
    const hintPicks = c => Object.keys(c.pair3 || {}).map(d => { const v = c.pair3[d]; if (!v || v === 'no') return null; const x = c.hint && c.hint[d], g = x && x.groups && x.groups.find(y => String(y.entry_id) === v), k = pairKeys(c).find(y => y.d === d); const sel = chkGot(c, 'p3', d), ids = sel ? g.ids.filter(id => sel.has(String(id))) : g.ids.slice(); return g && k && ids.length ? { key: k.show, ids, pick: true } : null; }).filter(Boolean);   // #900 1-H 체크한 줄만
    function indivSync() { const c = OM.card; if (!c) return; const w = indivWarn(c); $('om-card').querySelectorAll('.om-indiv').forEach(p => { p.textContent = indivNote(c, c.mode === 'edit' ? c.rows[0] : null); p.classList.toggle('warn', w); }); }
    // ── #850-f 판매처 「현금」 = 그 메모 줄을 현금 손님 칸(받는 분·연락처·주소·품목·수량·보내는이)으로 · 적힌 번호 = 받는 분 연락처 · 다른 판매처 = 메모 줄로 되돌림(적어 둔 메모 줄 그대로)
    const CASH_PLAT = '현금';
    const origOf = ri => { const c = OM.card, o = c && c.orig[ri], r = c && c.rows[ri]; return o && r && o.kind === r.kind ? o : null; };   // 종류가 바뀐 줄은 「처음 값」 없음
    const platSeg = (ri, v) => `<div class="om-seg" role="radiogroup" aria-label="판매처">${PLATS.concat([CASH_PLAT]).map(p => `<button type="button" role="radio" class="om-seg-b" data-cact="plat" data-ri="${ri}" data-v="${esc(p)}" aria-checked="${v === p ? 'true' : 'false'}">${p}</button>`).join('')}</div>`;
    function toCashOrBack(ri, v) {
        const c = OM.card, r = c && c.rows[ri]; if (!r || c.mode === 'edit') return;   // 저장된 줄 고치기 = 종류 못 바꿈(PUT 은 같은 줄만)
        if (r.kind === 'line' && v === CASH_PLAT) {
            const n = blankRow('cash'); n.ship_date = r.ship_date || null; n.src = 'edit'; n._fromLine = clone(stripTmp(r));
            if (isPhoneish(r.key)) n.cells[6] = telShow(r.key);
            if (String(r.note || '').trim()) n.cells[9] = String(r.note).trim();   // 할 일 글 = 배송메세지 칸으로(되돌리면 메모 줄 그대로)
            c.rows[ri] = n;
        } else if (r.kind === 'cash' && v !== CASH_PLAT && r._fromLine) {
            const back = clone(r._fromLine); back.plat = v; back.ship_date = r.ship_date || back.ship_date || null; back.line = [back.ship_date ? md(back.ship_date) : '', back.key, back.note, back.plat].join('\t');
            c.rows[ri] = back;
        } else return;
        c.dirty = true; if (!cardReveal(c, ri)) renderCard(); if (c.rows[ri].kind === 'line') lkRun(ri);   // #900 2-B 안 그린 줄이면 그 쪽까지 펼침
        const fx = $('om-card').querySelectorAll('.om-rowcard')[ri]; const t2 = fx && (fx.querySelector('.om-f.blank input, .om-f.blank textarea, .om-f.blank .om-combo') || fx.querySelector('.om-seg-b[aria-checked="true"]')); if (t2) t2.focus({ preventScroll: true });
    }
    const stripTmp = r => { const o = Object.assign({}, r); delete o._dateBad; delete o._new; delete o._lk; delete o._lkSeq; delete o._lkT; delete o._lkTry; delete o._lkTryKey; delete o.checked; delete o._fromLine; delete o._addr; delete o._addrSeq; delete o._addrT; delete o._ik; delete o._ik0; delete o._ib0; delete o._k10typed; delete o._pairSaved; delete o._svcTouched; delete o._expTouched; delete o._noIndiv; delete o._ord; delete o._splitFrom; delete o._bx; delete o._bxOff; delete o._bxTouched; delete o._xo; return o; };   // checked = 찾기가 저절로 채움(고친 것으로 안 셈)
    // ── #850-c 판매처 확인 — 번호(또는 주문번호)로 발송 전 주문 찾기(계약 §7 · 7일) · 찾은 판매처 하나면 미리 고름 · 판매처 누르면 그 곳 결과로
    //   r._lk = { state: busy|done|err, key(숫자), matches } · r.checked = 고른 판매처에서 찾았을 때만 { plat, as, at }(§8 · 최종발주 「취소됐을 수 있어요」 근거)
    // ── #938(대표 11/1) 같은 구매자 주문이 둘 이상(A 4박스 · B 8박스)이면 주문별로 발송일 다르게 — 「이 주문」 체크 + 발송일 칸 → 저장 때 주문별 발송일이 하나라도 다르거나 일부만 체크면 **주문번호 키 줄로 나눠 저장**(A·B 둘 다 · note·plat 그대로 · 각자 발송일 · 전화번호 줄은 안 남김 · checked.buyer = 전화번호) · 전부 같으면 종전 전화번호 줄 1개(바이트 동일)
    //   주문번호 = 상품주문번호(pno) 우선 · 쿠팡은 pno 없으면 못 나눔(order_key 앞 토막 = 상자 번호 · 워커1 대조 3) · 주소 줄 날짜는 자동 배정 없음 = 사람이 줄마다 발송일 칸에 넣음(안내 글 · 대조 2)
    const ordList = r => { if (!(r && r.kind === 'line' && isPhoneKey(r.key) && r._lk && r._lk.state === 'done')) return []; const m = new Map(); lkIn(r).filter(x => x.as === 'buyer' && x.order_no && (x.plat !== '쿠팡' || x.pno)).forEach(x => { const k = String(x.order_no), o = m.get(k); if (!o) m.set(k, Object.assign({}, x, { qty: Number(x.qty) || 0 })); else { o.qty += Number(x.qty) || 0; if (o.option !== x.option) o.option = o.option + ' + ' + x.option; } }); return [...m.values()]; };   // #938 자사몰 = 한 주문 품목 2개 = 같은 번호 2건 → 한 줄(박스 합 · 워커2 점검 ⑤)
    function ordInit(r) {
        const L = ordList(r); if (L.length < 2) { r._ord = null; return; }
        const o = r._ord && r._ord.key === digits(r.key) ? r._ord : (r._ord = { key: digits(r.key), by: {} });
        L.forEach(x => { if (!o.by[x.order_no]) o.by[x.order_no] = { on: true, date: null, touched: false }; });
    }
    const ordDate = (r, e) => (e && e.touched) ? e.date : (r.ship_date || null);   // 안 만진 주문 = 줄 발송일 따라감
    function ordSplit(r) {   // 나눌 주문 목록 · null = 종전 전화번호 줄 1개
        const L = ordList(r), o = r._ord; if (!o || L.length < 2) return null;
        const es = L.map(x => ({ x, e: o.by[x.order_no] || { on: true, touched: false, date: null } })), on = es.filter(z => z.e.on); if (!on.length) return null;
        const base = r.ship_date || null; return on.length !== es.length || on.some(z => (ordDate(r, z.e) || null) !== base) ? on : null;
    }
    function ordHtml(r, ri) {
        const c = OM.card;
        if (isShipRow(r)) return '';
        if (c && c.mode === 'edit' && r.kind === 'line' && !isPhoneKey(r.key) && r.checked && isPhoneKey(r.checked.buyer)) return ordMergeHtml(r);   // 저장된 주문번호 줄 = 합치기
        const L = ordList(r); if (L.length < 2) return '';
        if (!r._ord) ordInit(r); const o = r._ord, sp = ordSplit(r);
        const dated = sp ? sp.filter(z => ordDate(r, z.e)) : [];
        const bos = boxOrders(r), bOf = x => bos.find(y => String(y.x.order_no) === String(x.order_no) && boxOk(y) && (!crossK(r) || itemK(y.option) !== crossK(r))), yOf = x => bos.find(y => String(y.x.order_no) === String(x.order_no));   // #1025 다른 품목 주문 = 과수 칸·사이즈 칩(xoHtml)   // #1021 주문마다 박스별 단추(한 줄 주문 · 2박스↑만)
        return `<div class="om-ordbox" role="group" aria-label="주문별 발송일"><b>이 번호 주문 ${L.length}건 · 주문마다 발송일을 다르게 하려면 여기서</b>
            <ul class="om-ordl">${L.map(x => { const e = o.by[x.order_no], dt = ordDate(r, e), bo = bOf(x); return `<li><label class="om-ordck"><input type="checkbox" data-cact="ordchk" data-ri="${ri}" data-o="${esc(x.order_no)}"${e.on ? ' checked' : ''}> <span>${esc(optBrief(x.option))}${x.qty ? ` ${x.qty}박스` : ''} · ${esc(x.order_no)}${x.paid_at ? ` · ${esc(md(x.paid_at))} 결제` : ''}</span></label>${bo ? boxBtn(ri, bo) : xoHtml(r, ri, yOf(x))}<label class="om-orddt"><span>발송일</span>${calOn() ? calInput(`data-cact="orddate" data-omcal="ord" data-ri="${ri}" data-o="${esc(x.order_no)}"`, dt, '줄 발송일', '', !e.on) : `<input data-cact="orddate" data-ri="${ri}" data-o="${esc(x.order_no)}" value="${esc(dt ? md(dt) : '')}" placeholder="비우면 줄 발송일" inputmode="numeric"${e.on ? '' : ' disabled'}>`}</label></li>`; }).join('')}</ul>
            <p class="om-ordn">${sp ? `저장하면 주문번호 줄 ${sp.length}개로 나뉘어 저장돼요(전화번호 줄은 안 남아요)${dated.length ? ` · ${dated.map(z => `${md(ordDate(r, z.e))} 주문(${z.x.qty || '?'}박스)의 주소 줄 ${z.x.qty || ''}개에는 발송일 칸에 ${md(ordDate(r, z.e))}를 직접 넣어 주세요`).join(' · ')}` : ''}` : '주문별 발송일이 다르면 주문번호 줄로 나뉘어 저장돼요 · 지금은 전부 같아 전화번호 줄 하나로 저장돼요'}</p></div>`;
    }
    const ordSibs = r => (OM.list || []).filter(x => x.kind === 'line' && !isShipRow(x) && x.state === 'open' && x.id != null && x.id !== r.id && !isPhoneKey(x.key) && lineD(x) === lineD(r) && String(x.plat || '') === String(r.plat || '') && String(x.note || '').replace(/\s+/g, '') === String(r.note || '').replace(/\s+/g, ''));
    // #1168(대표 11/15 「선물하기는 줄 합치기 누르지 않도록 매칭 상태 유지 · 개별발송 건은 설명해서 직원들도 안 헷갈리게」) = 주문번호 줄의 번호(checked.buyer)가 그 주문의 구매자 번호와 같을 때만 [전화번호 줄 하나로 합치기]
    //   선물하기(구매자 번호 없음)·받는 분 번호로 넣은 줄 = 합치면 받는 분 번호 줄이 되어 「네이버 주문 확인 중」(매칭 풀림 · 11/15 실사례 707) → 단추 없이 주문번호 매칭 그대로 + 설명 · 찾는 중 = 단추 없음
    const ordBuyerOk = r => { const L = r && r._lk; if (!L || L.state !== 'done' || L.key !== digits(r.key)) return null; const m = lkIn(r); if (!m.length) return null; if (!m.some(x => 'buyer_tel' in x)) return true; const b = digits(r.checked && r.checked.buyer); return m.some(x => digits(x.buyer_tel) === b); };   /* 주문번호 찾기 = 서버 buyer_tel(그 주문 구매자 번호 · 선물하기 = 없음) · 칸이 없는 옛 찾기 길(문자 수집 표) = 종전 그대로 */
    const giftBoxN = r => { const m = lkIn(r); return Math.max(Array.isArray(r.boxes) ? r.boxes.length : 0, ...m.map(x => Number(x.qty) || 1), 1); };
    const GIFT_BOX_NOTE = '박스마다 따로 보낼 땐 줄을 합치거나 번호를 바꾸지 말고 [고객정보수정]의 [고치기]에서 박스마다 받는 분만 넣어 주세요';
    function ordMergeHtml(r) {
        const bk = ordBuyerOk(r);
        if (bk !== true) {   /* #1168 합치기 막음 */
            const n = bk === null ? 0 : giftBoxN(r);
            return `<div class="om-ordbox om-giftbox" role="group" aria-label="주문번호 줄"><b>주문번호 줄 · 넣은 번호 ${esc(lineShow(r))}</b>
            <p class="om-ordn">${bk === null ? '이 주문의 구매자 번호를 확인하는 중이에요' : `선물하기처럼 구매자 번호가 없거나 받는 분 번호로 넣은 주문이라 주문번호로 매칭돼요 · 전화번호 줄로 합치지 않아요(합치면 매칭이 풀려요)${n >= 2 ? ' · ' + GIFT_BOX_NOTE : ''}`}</p></div>`;
        }
        const sibs = ordSibs(r), same = sibs.every(x => (x.ship_date || null) === (r.ship_date || null));
        return `<div class="om-ordbox" role="group" aria-label="주문번호 줄"><b>주문번호 줄 · 구매자 ${esc(lineShow(r))}${sibs.length ? ` · 같은 구매자 주문번호 줄 ${sibs.length}개 더(${esc(sibs.map(x => (x.ship_date ? md(x.ship_date) : '다음 발주') + ' ' + String(x.key)).join(', '))})` : ''}</b>
            <p class="om-ordn">${same ? '발송일이 모두 같아 전화번호 줄 하나로 합칠 수 있어요(주문번호 줄들은 「비운 것」으로)' : '발송일이 다르면 그대로 두세요 · 같게 고친 뒤 합칠 수 있어요'}</p>
            <div class="om-acts"><button type="button" class="om-btn sm" data-cact="ordmerge"${same ? '' : ' disabled'}>전화번호 줄 하나로 합치기</button></div></div>`;
    }
    function ordRefresh(ri) { const r = OM.card && OM.card.rows[ri], bx = $('om-card').querySelector('#om-ord-' + ri); if (r && bx) bx.innerHTML = ordHtml(r, ri); }
    // ── #1021(대표 11/5) 박스별 카드 = 사이즈·과수 줄 + 번호로 찾은 주문(구매자 번호 · 한 주문 한 줄 · 2박스↑)의 「n박스」 단추 → 박스마다 사이즈/과수·받는 분·배송메세지·보내는 분·안 보냄
    //   저장 = 그 줄을 박스별 줄로(boxes 배열 · note 「박스별 …」 요약 · checked.pno = 고른 주문) · 빈칸 = 주문 그대로 · 바꾼 것 없으면 종전 사이즈 줄 그대로 · 계약 = docs/1021-box-card.md §2-2·§4
    const BOX_NOTE = /^박스별(?:\s|$)/, BOX_K = ['t', 'o', 'n', 'p', 'p2', 'a', 'm', 's', 'sn', 'sp'], BOX_MAX = 20;
    const isBoxRow = x => !!x && x.kind === 'line' && BOX_NOTE.test(String(x.note || ''));
    const boxTailLine = r => !isIndivText(r) && !isShipRow(r) && !r.ship_date && !/보내는\s*(?:이|분|사람)|드림/.test(String(r.note || '')) && (TAG_RE.size.test(String(r.note || '')) || /\d{1,2}\s*과(?:수)?\s*로/.test(String(r.note || '')));
    const boxCanRow = r => !!r && r.kind === 'line' && isPhoneKey(r.key) && !!r._lk && r._lk.state === 'done' && r._lk.key === digits(r.key) && (isBoxRow(r) || boxTailLine(r));
    function boxOrders(r) {   // 구매자 번호로 찾은 주문 → { id, qty, option, one(한 줄 주문) } · 쿠팡·자사몰 한 주문 여러 줄 = one false
        if (!boxCanRow(r)) return [];
        const m = new Map(); lkIn(r).filter(x => x.as === 'buyer' && (x.pno || x.order_no)).forEach(x => { const id = String(x.pno || x.order_no), o = m.get(id); if (!o) m.set(id, { id, qty: Number(x.qty) || 0, option: x.option || '', recv: x.recv_name || '', addr: x.addr || '', n: 1, x }); else { o.n++; o.qty += Number(x.qty) || 0; } });
        return [...m.values()].map(o => Object.assign(o, { one: o.n === 1 }));
    }
    const boxOk = o => o && o.one && o.qty >= 2;
    const boxBtn = (ri, o) => `<button type="button" class="om-btn sm om-boxbtn" data-cact="boxcard" data-ri="${ri}" data-o="${esc(o.id)}" aria-label="${esc(o.qty + '박스 박스마다 사이즈·받는 분·보내는 분 다르게')}">${o.qty}박스 · 박스별로</button>`;
    const boxTail0 = note => { let m; const s = String(note || ''); if ((m = s.match(/(^|[^0-9A-Za-z])(2S|S|M)\s*사이즈/i))) return m[2].toUpperCase() + '사이즈로!'; if ((m = s.match(/(^|[^0-9])(\d{1,2}(?:\s*[~∼～〜-]\s*\d{1,2})?)\s*과(?:수)?\s*로/))) { const gv = gwaVal(m[2]); return gv ? gv + '과로!' : ''; } return ''; };
    const boxKindOf = (bx) => sizeItem(bx.option || '') ? 'size' : gwaItem(bx.option || '') ? 'gwa' : bx.arr.some(b => /사이즈로!$/.test(b.t)) ? 'size' : bx.arr.some(b => /과로!+$/.test(b.t)) ? 'gwa' : '';
    function boxOpen(r, oid) {
        const o = boxOrders(r).find(x => x.id === String(oid)); if (!boxOk(o)) return false;
        const q = Math.min(o.qty, BOX_MAX), t0 = isBoxRow(r) ? '' : boxTail0(r.note);
        const keep = r._bx && r._bx.o === o.id ? r._bx.arr : (Array.isArray(r.boxes) && r.boxes.length === q && r.checked && String(r.checked.pno || '') === o.id ? r.boxes : null);
        r._bx = { o: o.id, qty: q, over: o.qty > BOX_MAX, option: o.option, recv: o.recv, addr: o.addr, plat: o.x.plat || r.plat, t0, arr: Array.from({ length: q }, (_, i) => Object.assign(BOX_K.reduce((a, k) => (a[k] = '', a), {}), keep && keep[i] ? keep[i] : { t: t0 })) };
        return true;
    }
    function boxEditInit(r) {   // 고치기 = 저장된 박스별 줄은 판을 펼쳐 둠(주문 찾기가 끝나면 그 주문으로 · 못 찾으면 저장된 박스 수 그대로)
        if (r._bx || r._bxOff || !Array.isArray(r.boxes) || !r.boxes.length || !OM.card || OM.card.mode !== 'edit') return;
        const pno = r.checked && r.checked.pno ? String(r.checked.pno) : '';
        if (pno && boxOrders(r).some(x => x.id === pno) && boxOpen(r, pno)) return;
        r._bx = { o: pno, qty: r.boxes.length, over: false, option: '', recv: '', addr: '', plat: r.plat, t0: '', arr: r.boxes.map(b => Object.assign(BOX_K.reduce((a, k) => (a[k] = '', a), {}), b)) };
    }
    const BOX_W = { n: '받는 분', p: '번호', p2: '번호', a: '주소', m: '배송메세지', sn: '보내는 분', sp: '보내는 분' };
    const boxShortT = t => /사이즈로!$/.test(t) ? t.replace(/사이즈로!$/, '') : /과로!+$/.test(t) ? t.replace(/로!+$/, '') : '';
    const telClean = v => String(v || '').replace(/[^0-9-]/g, '').slice(0, 14);
    function boxClean(bx) {   // 저장 꼴(§2-2 · 칸 전부 문자열 · '' = 주문 그대로)
        return bx.arr.map(b => { const o = {}; BOX_K.forEach(k => { o[k] = String(b[k] == null ? '' : b[k]).replace(/[\t\r\n]+/g, ' ').trim(); }); ['p', 'p2', 'sp'].forEach(k => { o[k] = telClean(o[k]); }); o.s = o.s ? '1' : ''; o.n = o.n.slice(0, 20); o.sn = o.sn.slice(0, 20); o.a = o.a.slice(0, 200); o.m = o.m.slice(0, 300); o.t = o.t.slice(0, 40); o.o = o.o.slice(0, 120); return o; });
    }
    function boxSummary(arr) {
        return arr.length + '박스 · ' + arr.map((b, i) => { const w = [...new Set(['n', 'p', 'p2', 'a', 'm', 'sn', 'sp'].filter(k => b[k]).map(k => BOX_W[k]))]; if (b.o) { const kg = String(b.o).match(/(\d+(?:\.\d+)?\s*kg)/i); w.unshift(kg ? kg[1].replace(/\s+/g, '') + ' 로' : '품목'); }   // #1026 「박스2=그대로(5kg 로 바꿈)」
            return `박스${i + 1}=` + (b.s ? '안 보냄' : (boxShortT(b.t) || '그대로')) + (w.length && !b.s ? `(${w.join('·')} 바꿈)` : ''); }).join(' · ');
    }
    function boxApply(r) {   // 카드 저장 때 · 'box' = 박스별 줄로 바꿈 · 'none' = 바꾼 것 없음(종전 줄 그대로) · '' = 판 없음
        const bx = r._bx; if (!bx) return '';
        const arr = boxClean(bx), t0 = bx.t0 || '';
        const plain = arr.every(b => !b.s && !['o', 'n', 'p', 'p2', 'a', 'm', 'sn', 'sp'].some(k => b[k]) && b.t === t0);
        if (plain && !isBoxRow(r)) { r._bx = null; return 'none'; }
        r.boxes = arr; r._bxTouched = true; r._ord = null;
        r.note = '박스별 ' + boxSummary(arr); r.line = [r.ship_date ? md(r.ship_date) : '', r.key, r.note, r.plat].join('\t');
        r.checked = Object.assign({ plat: r.plat || bx.plat, as: 'buyer', at: new Date().toISOString() }, bx.o ? { pno: bx.o } : {});
        return 'box';
    }
    // #1025 판 그리기 = 줄 본판(r._bx · x '') + 다른 품목 주문 판(r._xo[주문].bx · x = 주문번호) 같은 꼴 · data-x 로 구분
    const bxGet = (r, x) => !r ? null : x ? (r._xo && r._xo[x] && r._xo[x].bx) || null : r._bx;
    function bxHintFill(r) {   // #1100 고치기로 다시 연 박스별 줄(주문 못 고른 판) = 이미 받은 찾기 결과에서 같은 주문번호의 받는 분·주소 → 흐린 글씨(값 아님 · 추가 호출 0)
        const bx = r && r._bx; if (!bx || !bx.o || bx.recv || bx.addr || !r._lk || r._lk.state !== 'done') return;
        const x = ((r._lk.matches) || []).find(m => String(m.pno || m.order_no || '') === String(bx.o)); if (!x) return;
        bx.recv = x.recv_name || ''; bx.addr = x.addr || '';
    }
    function boxPanelHtml(r, ri) { boxEditInit(r); bxHintFill(r); return r._bx ? bxPanel(r._bx, ri, '') : ''; }
    const xboxPanelHtml = (r, ri) => Object.keys(r._xo || {}).map(o => r._xo[o].bx ? bxPanel(r._xo[o].bx, ri, o) : '').join('');
    function bxPanel(bx, ri, x) {
        if (bx._0 == null) bx._0 = JSON.stringify(boxClean(bx));   // #1298 ② 판을 처음 그릴 때 값 = 닫을 때 「고친 것 있음」 기준(되돌리면 안 물음)
        const kind = boxKindOf(bx), X = x ? ` data-x="${esc(x)}"` : '', id = (i, k) => `om-bx-${ri}${x ? 'x' + digits(x).slice(-8) : ''}-${i}-${k}`;
        const kOf = b => b.o ? itemK(b.o) : kind;   // #1026 박스 품목을 바꾸면 그 박스 칩 종류도 따라감
        const tailH = (b, i) => kOf(b) === 'size' ? `<div class="om-seg om-bx-seg" role="radiogroup" aria-label="박스 ${i + 1} 사이즈">${[['2S사이즈로!', '2S'], ['S사이즈로!', 'S'], ['M사이즈로!', 'M'], ['', '없음']].map(([v, l]) => `<button type="button" role="radio" class="om-seg-b" data-cact="bxt" data-ri="${ri}"${X} data-bi="${i}" data-v="${esc(v)}" aria-checked="${b.t === v ? 'true' : 'false'}">${l}</button>`).join('')}</div>`
            : kOf(b) === 'gwa' ? `<label class="om-bx-gwa">과수 <input data-cact="bxf" data-ri="${ri}"${X} data-bi="${i}" data-k="gwa"${gwaBad(b)} ${GWA_IN} value="${esc(gwaV(b, String(b.t || '').replace(/과로!+$/, '')))}" placeholder="그대로"> 과</label>` : '';
        const f = (b, i, k, label, ph, more) => `<label class="om-bx-f" for="${id(i, k)}"><span>${label}</span><input id="${id(i, k)}" data-cact="bxf" data-ri="${ri}"${X} data-bi="${i}" data-k="${k}" value="${esc(b[k])}" placeholder="${esc(ph)}"${more || ''}></label>`;
        return `<div class="om-boxes" role="group" aria-label="박스별 카드 · ${bx.qty}박스">
            <div class="om-boxes-h"><b>${x ? esc(optBrief(bx.option)) + ' ' : ''}${bx.ce ? bx.qty + '박스 고치기' : '박스별 ' + bx.qty + '박스'}</b><span>빈칸 = 주문 그대로</span>${bx.qty > 1 ? `<button type="button" class="om-btn sm" data-cact="bxsame" data-ri="${ri}"${X}>전부 박스 1과 같게</button>` : ''}<button type="button" class="om-btn sm" data-cact="bxclose" data-ri="${ri}"${X}>${bx.ce ? '고치기 닫기' : '박스별 안 함'}</button></div>
            ${bx.ce ? `<label class="om-bx-date"><span>발송일</span>${calOn() ? calInput(`data-cact="cedate" data-omcal="ce" data-ri="${ri}"${X}`, bx.date, '그대로', '이 주문 발송일', false) : `<input data-cact="cedate" data-ri="${ri}"${X} value="${esc(bx.date ? md(bx.date) : '')}" placeholder="그대로 · 예) 11/8" inputmode="numeric" aria-label="이 주문 발송일">`}</label>` : ''}
            ${x && bx.ce ? `<p class="om-ordn">주문번호 ${esc(x)}</p>` : ''}${x && !bx.ce ? `<p class="om-ordn">이 주문은 저장 때 박스별 줄로 따로 들어가요(${esc(x)})</p>` : ''}${bx.over ? `<p class="om-ordn">20박스까지만 박스별로 적을 수 있어요 · 나머지는 최종발주 카드에서</p>` : ''}
            ${bx.arr.map((b, i) => `<fieldset class="om-boxrow${b.s ? ' off' : ''}"><legend>박스 ${i + 1}</legend>
              <div class="om-bx-top">${tailH(b, i)}${bx.qty === 1 ? '<span class="om-bx-hint">안 보내려면 발송일을 뒤로 넣어 주세요</span>' : `<label class="om-bx-s"><input type="checkbox" data-cact="bxs" data-ri="${ri}"${X} data-bi="${i}"${b.s ? ' checked' : ''}> 이번에 안 보냄</label>`}</div>
              <div class="om-bx-g"><div class="om-bx-f om-bx-o"><span id="${id(i, 'o')}-l">품목</span><button type="button" class="om-combo" data-cact="bxopt" data-ri="${ri}"${X} data-bi="${i}" aria-labelledby="${id(i, 'o')}-l" aria-haspopup="dialog"><span>${b.o ? esc(shortOpt(b.o)) : '<i>주문 그대로</i>'}</span>${ICON_DOWN}</button></div>${f(b, i, 'n', '받는 분', bx.recv || '주문 그대로', ' maxlength="20"')}${f(b, i, 'p', '받는 분 번호', '주문 그대로', ' inputmode="tel" maxlength="14"')}${f(b, i, 'p2', '번호2', '주문 그대로', ' inputmode="tel" maxlength="14"')}${f(b, i, 'a', '주소', bx.addr || '주문 그대로', ' maxlength="200"')}${f(b, i, 'm', '배송메세지', '주문 그대로', ' maxlength="300"')}${f(b, i, 'sn', '보내는 분', '주문 그대로', ' maxlength="20"')}${f(b, i, 'sp', '보내는 분 번호', '주문 그대로', ' inputmode="tel" maxlength="14"')}</div></fieldset>`).join('')}
            <div class="om-acts"><button type="button" class="om-btn primary sm" data-cact="bxsave" data-ri="${ri}"${X}>${bx.ce ? '고친 대로 저장' : '박스별로 저장'}</button><span>카드 [저장]을 눌러도 같이 저장돼요</span></div></div>`;
    }
    function boxRefresh(ri) { const r = OM.card && OM.card.rows[ri], card = $('om-card'), el = card.querySelector('#om-box-' + ri), xe = card.querySelector('#om-xbox-' + ri), ce = card.querySelector('#om-ce-' + ri); if (r && el) el.innerHTML = boxPanelHtml(r, ri); if (r && xe) xe.innerHTML = xboxPanelHtml(r, ri); if (r && r._ce && ce) ce.innerHTML = ceListHtml(r, ri); }
    // ── #1027(대표 11/5) 「고객정보수정」 꼬리표 = 번호 → 정리 결과 카드에 그 번호 발송 전 주문 전부(1박스 포함) · 주문마다 [고치기] → 판(박스마다 품목·사이즈/과수·받는 분·배송메세지·보내는 분·안 보냄 + 발송일 1칸)
    //   저장 = 바꾼 주문마다 「주문수정 …」 줄 1개(boxes ≥1 · ship_date = 발송일 · checked.pno) · 발송일만 = 「M/D 발송」 날짜 줄(checked.pno) · 안 바꾼 주문 = 저장 0 · 카드의 「고객정보수정」 줄 자체는 저장 안 함
    // note 꼴 = 계약 docs/1027-customer-edit.md §2(ⓐ 「M/D 발송」 · ⓑ 「박스별 …」)
    function ceOrders(r) {
        if (!r || !r._lk || r._lk.state !== 'done') return [];
        const m = new Map(); ((r._lk && r._lk.matches) || []).filter(x => x.pno || x.order_no).forEach(x => { const id = String(x.pno || x.order_no), o = m.get(id); if (!o) m.set(id, { id, qty: Number(x.qty) || 0, option: x.option || '', recv: x.recv_name || '', addr: x.addr || '', n: 1, x }); else { o.n++; o.qty += Number(x.qty) || 0; } });
        return [...m.values()].map(o => Object.assign(o, { one: o.n === 1 }));
    }
    function ceFix(r, oid) {
        const o = ceOrders(r).find(x => x.id === String(oid)); if (!o || !o.one) return false;
        const xo = xoOf(r, o.id, itemK(o.option), o.qty), q = Math.max(1, Math.min(o.qty || 1, BOX_MAX));
        if (!xo.bx) xo.bx = { o: o.id, qty: q, over: o.qty > BOX_MAX, option: o.option, recv: o.recv, addr: o.addr, plat: o.x.plat || '', t0: '', ce: true, date: '', key: o.x.as === 'buyer' ? r.key : (telShow(o.x.buyer_phone || '') || r.key), arr: Array.from({ length: q }, () => BOX_K.reduce((a, k) => (a[k] = '', a), {})) };
        return true;
    }
    // #1101·#1102 lookup 잘림(cut) = 서버가 최근 n주문만 보냄 → 같은 글을 고객정보수정·메모 수정·입력삭제 카드·줄 카드에
    function cutOf(b) { return b && b.cut === true ? { n: Number(b.total) || 0, q: Number(b.total_qty) || 0, lim: Number(b.shown || b.limit) || 0 } : null; }
    function cutTxt(c) { return c && c.n ? `이 번호 발송 전 주문 총 ${c.n}건 · ${c.q}박스 — 최근 ${c.lim || 50}건만 보여요 · 나머지는 입력삭제(현금 줄 짝) 또는 최종발주에서` : ''; }
    function cutHtml(c, tail) { return c && c.n ? `<p class="om-ordn om-ce-cut" role="note">${cutTxt(c)}${tail || ''}</p>` : ''; }
    function ceListHtml(r, ri) {
        const L = r._lk;
        if (!L || L.state === 'busy') return `<p class="om-lk" role="status" data-k="busy">${L && L.wait ? `주문을 불러오는 중이에요 · ${esc(L.wait)}초 뒤 다시 찾아요` : '주문 찾는 중…'}</p>`;   // #1286 ②
        if (L.state === 'err') return '<p class="om-lk" role="alert" data-k="warn">주문을 찾지 못했어요(연결 오류) · 카드를 닫고 다시 해 주세요</p>';
        smPre(r); const smN = smNoteHtml(r);   /* #1188 줄 카드에서 넘어온 글 = 주문 1건·1박스면 미리 채움 · 안내 한 줄 */
        const os = ceOrders(r); if (!os.length) return smN + '<p class="om-lk" role="status" data-k="warn">이 번호의 발송 전 주문을 못 찾았어요 · 선물하기 주문은 받는 분 번호로 넣어 주세요 — 7일 지난 주문·예약 주문은 여기서 안 보여요</p>';   // #1038 선물하기 = 구매자 번호 없음 → 받는 분 번호로 찾음(lookup 은 둘 다 찾음)
        const cut = cutHtml(L.cut);   // #1101
        return smN + `<div class="om-ordbox om-cebox" role="group" aria-label="이 번호 주문 ${os.length}건"><b>이 번호 발송 전 주문 ${os.length}건 · 고칠 주문의 [고치기]를 눌러 주세요</b>${cut}<ul class="om-ordl">${os.map(o => { const xo = r._xo && r._xo[o.id], open = !!(xo && xo.bx); const rv = String(o.recv || '').trim(), ad = String(o.addr || '').trim(), pd = o.x.paid_at ? ` · ${esc(md(o.x.paid_at))} 결제` : '';   // #1100 받는 분·주소 있으면 두 줄(1줄 = 이름 · 주소 앞부분 · 2줄 = 판매처 · 품목 · 박스 · 결제일 · 주문번호는 [고치기] 판 머리) · 둘 다 없으면 종전 꼴
            const tH = rv || ad ? `<span class="om-ce-t two"><span class="om-ce-who">${rv ? `<b>${esc(rv)}</b>` : ''}${rv && ad ? ' · ' : ''}${ad ? esc(ad) : ''}</span><span class="om-ce-sub">${esc(o.x.plat || '')} · ${esc(optBrief(o.option))} ${o.qty || 1}박스${pd}</span></span>` : `<span class="om-ce-t">${esc(o.x.plat || '')} · ${esc(optBrief(o.option))} ${o.qty || 1}박스 · ${esc(o.id)}${pd}</span>`;
            return `<li class="om-ce-o">${tH}${o.x && o.x.as === 'recv' && !digits(o.x.buyer_phone) && (Number(o.qty) || 1) >= 2 ? `<p class="om-ordn om-giftn">선물하기 주문(구매자 번호 없음) · 주문번호로 매칭돼요 · ${GIFT_BOX_NOTE.replace(' [고객정보수정]의', '')}</p>` : ''}${o.one ? `<button type="button" class="om-btn sm om-boxbtn" data-cact="cefix" data-ri="${ri}" data-o="${esc(o.id)}" aria-expanded="${open ? 'true' : 'false'}">${open ? '고치는 중' : '고치기'}</button>` : '<small>주문이 여러 줄이라 최종발주 카드에서</small>'}${open ? bxPanel(xo.bx, ri, o.id) : ''}</li>`; }).join('')}</ul></div>`;
    }
    // ── #1188 ⓑ 줄 카드 안내 띠 + [배송메세지로 넣기] = 그 번호 고객정보수정 판으로 넘겨 배송메세지 칸에 글을 미리 채움(저장은 고객정보수정 판의 [저장] · 종전 길 그대로)
    //   한 줄 카드 = 누르면 바로 넘어감 · 여러 줄 정리 카드 = 눌러 두면([저장] 때) 그 줄도 보통 줄로 먼저 저장한 뒤 이어서(판을 닫아도 글이 남게) · 저장된 줄에서 넘어온 글 = 박스별 줄이 저장된 뒤에만 옛 보통 줄을 「비운 것」으로(되살리기 가능)
    const smMulti = c => c.mode !== 'edit' && c.rows.filter(x => !x._new).length > 1;
    function smBandHtml(c, r, ri) {
        if (!c || c.cedit || c.cash || c.pxOnly || c.wait || !isDoorRow(r)) return '';
        const multi = smMulti(c), on = multi && !!r._smGo, sv = c.mode === 'edit' ? '고친 대로 저장' : '저장';
        return `<div class="om-smb" role="note"><p class="om-smb-t"><b>이 글은 택배 양식 배송메세지에 저절로 안 들어가요</b><span>이대로 저장하면 최종발주에 「메모 재확인」 카드로만 떠요 · 기사님께 전할 글이면 배송메세지로 넣어 주세요</span></p>`
            + (multi ? `<div class="om-acts"><button type="button" class="om-btn sm${on ? ' om-pend-b' : ' primary'}" data-cact="smgo" data-ri="${ri}" aria-pressed="${on ? 'true' : 'false'}">${on ? '배송메세지로 넣기 취소' : '배송메세지로 넣기'}</button><span>${on ? '[저장]을 누르면 이 줄도 보통 줄로 먼저 저장하고, 이어서 주문을 골라 배송메세지로 넣는 판이 떠요 · 그 판을 닫으면 보통 줄로 남아요' : '그대로 두려면 아래 [저장]'}</span></div>`
                : `<div class="om-acts"><button type="button" class="om-btn primary sm" data-cact="smgo" data-ri="${ri}">배송메세지로 넣기</button><button type="button" class="om-btn sm" data-cact="smkeep">이대로 저장</button></div>`)
            + `</div>`;
    }
    const smBandKeep = (c, r, ri) => { const h = smBandHtml(c, r, ri); (c._smb = c._smb || {})[ri] = h; return h; };
    function smPaint() {   // 칸을 떠날 때·줄이 바뀔 때 띠만 다시(글이 같으면 손대지 않음 = 누르려던 단추가 안 사라짐 · 입력 칸은 안 건드림)
        const c = OM.card, card = $('om-card'); if (!c || !card || c.cedit) return;
        c.rows.forEach((r, ri) => { if (r.kind !== 'line') return; const el = card.querySelector('#om-smb-' + ri); if (!el) return; const h = smBandHtml(c, r, ri); if ((c._smb || {})[ri] === h) return; (c._smb = c._smb || {})[ri] = h; el.innerHTML = h; });
    }
    function smOpen(q) {   // q = [{ tel, text, id }] · 첫 줄부터 고객정보수정 판(나머지는 저장 뒤 이어서)
        const x = q[0]; if (!x) return;
        const tel = lineTel(x.tel);
        cardOpen({ mode: 'new', cedit: true, raw: '', tags: [], source: 'manual', smFrom: { text: x.text, id: x.id == null ? null : x.id, clearRaw: !!x.clearRaw, done: null, rest: q.slice(1) }, rows: [{ kind: 'line', id: null, key: tel, note: '고객정보수정', plat: '', ship_date: null, sure: true, check_why: [], src: 'edit', state: 'open', line: ['', tel, '고객정보수정', ''].join('\t'), entry: {}, _ce: true }], leftover: '', ask: '', from: null });
    }
    function smGo(c, r, ri) {
        const text = smText(r); if (!text || !isDoorRow(r)) { smPaint(); return; }
        if (!isPhoneKey(r.key)) { toast('전화번호 줄만 여기서 넘길 수 있어요 · [고객정보수정]에 구매자 번호를 넣어 주세요'); return; }
        if (smMulti(c)) { r._smGo = !r._smGo; smPaint(); return; }
        smOpen([{ tel: r.key, text, id: c.mode === 'edit' && r.id != null ? r.id : null, clearRaw: c.mode !== 'edit' && !c.cash && (!c.from || !!c.from.filled) }]);
    }
    // 그 주문에 이미 저장된 박스별 줄(같은 pno · 열림) · 박스 수가 지금 주문과 다르면 이 길에선 손대지 않음(PUT 이 옛 받는 분·주소를 빈칸으로 덮지 않게)
    const smExBox = oid => (OM.list || []).find(o => o.kind === 'line' && o.state === 'open' && isBoxRow(o) && o.checked && String(o.checked.pno || '') === String(oid) && Array.isArray(o.boxes) && o.boxes.length) || null;
    const smMis = (r, oid) => { const ex = smExBox(oid), o = ceOrders(r).find(x => x.id === String(oid)); return !!(ex && o && ex.boxes.length !== Math.max(1, Math.min(o.qty || 1, BOX_MAX))); };
    const smSame = (a, b) => smText({ note: a }) === smText({ note: b });
    // #1286 ③ 옛 보통 줄을 고쳐 쓸 수 있나 = 아직 열린 기사님 글 줄 · 발주에 넣은 표식(used_on) 없음
    const smOldRow = F => (F && F.id != null ? (OM.list || []).find(o => o.id === F.id && o.state === 'open' && !o.used_on && isDoorRow(o)) || null : null);
    // #1188 점검 3 유지 = 넘긴 글이 저장 글에 실려 갔을 때만(머리말 뺌·빈칸·문장부호 무시 · 사람이 앞뒤를 조금 잘라도 실림) · 전혀 다른 글 = 옛 줄 남김
    const smSq = t => smClean(t).replace(/[\s.,·!?~…'"()\[\]-]+/g, '');
    const smCarried = (F, x) => { if (!F || !x || x._ceK !== 'box') return false; const a = smSq(F.text); if (!a) return false; return (x.boxes || []).some(b => { if (!b || b.s) return false; const m = smSq(b.m); return !!m && (m.includes(a) || (m.length >= 4 && a.includes(m))); }); };
    const smClean = t => { const s0 = String(t || '').replace(/\s+/g, ' ').trim(), s1 = s0.replace(/^(?:배송\s*메[세시]지|배송\s*메모|메모)\s*(?:수정|변경)?\s*[:：]?\s*/, '').trim(); return s1 || s0; };   // #1286 ③ 「배송메세지수정 왼쪽 2층…」 → 「왼쪽 2층…」(머리말뿐이면 그대로)
    function smFill(r, oid) {   // 고른 주문 판에 한 번만 · 저장된 박스별 줄 값(받는 분·주소 등)은 그대로 깔고(덮어 지우지 않게) · 배송메세지는 넘어온 글로 채움(저장해 둔 글이 있어도 바꿈 = 대표 11/18 「입력 시 우리가 입력한 걸로」) · 박스마다 주소가 다르면 안 넣고 안내만
        const c = OM.card, F = c && c.smFrom, xo = r._xo && r._xo[oid], bx = xo && xo.bx; if (!F || !bx || bx._smSeen) return;
        bx._smSeen = true; F.st = F.st || {};
        const ex = smExBox(oid);
        if (ex && ex.boxes.length === bx.arr.length) bx.arr.forEach((b, i) => BOX_K.forEach(k => { if (!b[k] && ex.boxes[i] && ex.boxes[i][k]) b[k] = String(ex.boxes[i][k]); }));
        const live = bx.arr.filter(b => !b.s), as = [...new Set(live.map(b => String(b.a || '').trim()))];
        if (bx.arr.length > 1 && as.length > 1) { F.st[oid] = 'addr'; return; }
        live.forEach(b => { b.m = smClean(F.text).slice(0, 300); }); F.st[oid] = 'filled';   // #1286 ③ 직원이 붙인 머리말(「배송메세지수정」·「메모수정」)은 빼고 기사님 글만
        if (F.id == null) c.dirty = true;   /* 아직 어디에도 저장 안 된 글 = 닫을 때 「저장 안 하고 닫을까요?」 */
    }
    function smPre(r) {   // 주문 찾기가 끝났을 때 = 주문 1건·1박스면 바로 그 주문 판을 열고 채움 · 그 밖 = 주문 고르기(고른 주문에 채움)
        const c = OM.card, F = c && c.smFrom; if (!F || F.tried || !r._lk || r._lk.state !== 'done') return;
        F.tried = true; const os = ceOrders(r);
        if (os.length !== 1 || !os[0].one || (Number(os[0].qty) || 1) > 1) return;
        if (smMis(r, os[0].id)) { (F.st = F.st || {})[os[0].id] = 'mis'; return; }
        if (ceFix(r, os[0].id)) smFill(r, os[0].id);
    }
    function smNoteHtml(r) {
        const c = OM.card, F = c && c.smFrom; if (!F) return '';
        const q = `「${esc(cut1(smClean(F.text), 40))}」`, P = t => `<p class="om-smb om-smb-n" role="status">${t}</p>`;   // #1286 ③ 칸에 넣는 글과 같게
        const keep = F.id != null ? '닫으면 보통 줄로 남아요' : '닫으면 이 글은 저장되지 않아요';
        const st = Object.values(F.st || {}), nF = st.filter(v => v === 'filled').length, out = [];
        if (nF) out.push(`배송메세지 칸에 ${q}를 넣어 뒀어요${nF > 1 ? `(주문 ${nF}건)` : ''} · 확인하고 [저장]을 눌러 주세요${F.id != null ? (smOldRow(F) && !Object.keys(F.st || {}).some(oid => F.st[oid] === 'filled' && smExBox(oid)) ? ' · 저장하면 메모함의 옛 보통 줄이 이 내용으로 바뀌어요(새 줄 없음)' : ' · 저장하면 메모함의 옛 보통 줄은 지워요(「비운 것」에서 되살릴 수 있어요)') : ''}`);   // #1286 ③ 점검 5) 실제 길과 같게 = 고쳐 씀(옛 줄 열림·used_on 없음·그 주문 박스별 줄 없음) / 그 밖 = 종전 글
        if (st.includes('addr')) out.push(`박스마다 주소가 달라요 · 넣을 박스에 직접 넣어 주세요(넣을 글 ${q})`);
        if (st.includes('mis')) out.push('이 주문엔 박스 수가 다른 박스별 줄이 저장돼 있어요 · 메모함 목록에서 그 줄을 열어 고쳐 주세요');
        if (out.length) return P(out.join('<br>') + ' · ' + keep);
        if (!r._lk || r._lk.state !== 'done') return '';
        return P(ceOrders(r).length ? `배송메세지를 넣을 주문의 [고치기]를 눌러 주세요 · ${q}가 그 주문 배송메세지 칸에 미리 들어가요 · ${keep}` : `주문을 못 찾아 배송메세지로 넣지 못했어요 · ${keep}`);
    }
    function ceGo() {   // 꼬리표 번호 → 그 번호 고객정보수정 카드(줄 하나 = 찾기 열쇠 · 저장 안 함)
        const te = $('om-tp-tel'), d = digits(te.value);
        if (!(isPhoneish(te.value) && d.length >= 9)) { tpNote('손님 번호를 넣어 주세요 · 예) 010-1234-5678', 'err'); te.focus({ preventScroll: true }); return; }
        te.value = fmtTel(te.value); const tel = lineTel(te.value); OM.tpLast = te.value; tpNote('');
        cardOpen({ mode: 'new', cedit: true, raw: '', tags: [], source: 'manual', rows: [{ kind: 'line', id: null, key: tel, note: '고객정보수정', plat: '', ship_date: null, sure: true, check_why: [], src: 'edit', state: 'open', line: ['', tel, '고객정보수정', ''].join('\t'), entry: {}, _ce: true }], leftover: '', ask: '', from: null });
    }
    const ceSecHtml = (r, ri) => `<section class="om-rowcard om-ce" aria-labelledby="om-rc-${ri}"><h4 id="om-rc-${ri}">고객정보수정 · ${esc(telShow(r.key))}</h4><p class="om-ordn">판매처 주문 원본은 그대로 · 다음 최종발주 양식만 바뀌어요 · 빈칸 = 주문 그대로</p><div id="om-ce-${ri}">${ceListHtml(r, ri)}</div></section>`;   /* #1188 smNoteHtml 은 ceListHtml 머리(다시 칠할 때 같이) */
    function ceDateCommit(t) {
        const r = OM.card && OM.card.rows[Number(t.dataset.ri)], bx = bxGet(r, t.dataset.x); if (!bx) return;
        const v = String(t.value || '').trim(); t.removeAttribute('aria-invalid');
        if (!v) { bx.date = ''; return; }
        const iso = toIso(v); if (!iso) { t.setAttribute('aria-invalid', 'true'); toast('날짜를 못 읽었어요 · 예) 11/8'); return; }
        if (iso < todayStr()) { t.setAttribute('aria-invalid', 'true'); toast('지난 날짜예요 · 오늘 이후 날짜를 넣어 주세요'); return; }
        bx.date = iso; t.value = md(iso);
    }
    function ceRows(r) {   // 카드 저장 = 바꾼 주문마다 줄 하나
        const out = [], os = ceOrders(r), nOrd = os.length;   // #1276 그 번호로 찾은 주문 수(주문번호별)
        Object.keys(r._xo || {}).forEach(oid => {
            const bx = r._xo[oid].bx; if (!bx || !bx.ce) return;
            const ox = (os.find(o => o.id === String(oid)) || {}).x || {}, byBuyer = ox.as === 'buyer';   // #1276 점검 ① 넣은 번호가 그 주문의 구매자 번호일 때만 번호 키 날짜 줄 · 받는 분 번호로 찾은 주문 = 종전 주문번호 키(구매자 번호 없으면 최종발주가 못 잡음 · 있으면 그 구매자의 다른 주문을 nOrd 가 안 세어 전부 보류됨)
            const arr = boxClean(bx), changed = arr.some(b => b.s || b.t || ['o', 'n', 'p', 'p2', 'a', 'm', 'sn', 'sp'].some(k => b[k])), d = bx.date || null;
            if (!changed && !d) return;
            const at = new Date().toISOString(), tel = bx.key || r.key, sd = d ? md(d) : '';   // 계약 docs/1027-customer-edit.md §2 = ⓐ 발송일만 = 날짜 줄(주문번호 키 · #938 꼴) · ⓑ 값 = 박스별 줄(구매자 번호 키 · 1박스도) · 🔴 #1276(대표 11/23 「5056이 2개가 떠 있어 헷갈려」) 둘 다 = ⓑ 한 줄만(ship_date·pno 를 가짐 → 지정일 전 막이는 서버 pickForShip #1133 이 ⓐ 꼴 대기 줄을 대신 만듦 · 양식 결과 같음)
            if (d && !changed && (nOrd >= 2 || !byBuyer)) out.push({ kind: 'line', key: oid, plat: bx.plat, ship_date: d, sure: true, check_why: [], src: 'edit', note: sd + ' 발송', line: [sd, oid, sd + ' 발송', bx.plat].join('\t'), checked: { plat: bx.plat, as: 'order', at, buyer: telShow(tel), pno: oid }, _ceK: 'date' });
            else if (d && !changed) out.push({ kind: 'line', key: tel, plat: bx.plat, ship_date: d, sure: true, check_why: [], src: 'edit', note: sd + ' 발송', line: [sd, tel, sd + ' 발송', bx.plat].join('\t'), checked: { plat: bx.plat, as: 'buyer', at, buyer: telShow(tel), pno: oid }, _ceK: 'tdate' });   // #1276 대표 「주문 번호 줄은 2건 이상일 때 그 한 건만 · 나머지는 구매자 번호로」 = 주문 1건 날짜만 = 번호 키 「M/D 발송」 한 줄(손 입력 「번호 M/D 발송」과 같은 길)
            if (changed) { const note = '박스별 ' + boxSummary(arr); out.push({ kind: 'line', key: tel, plat: bx.plat, ship_date: d, sure: true, check_why: [], src: 'edit', note, boxes: arr, line: [sd, tel, note, bx.plat].join('\t'), checked: { plat: bx.plat, as: 'buyer', at, buyer: telShow(tel), pno: oid }, _ceK: 'box' }); }
        });
        return out;
    }
    // #1025(대표 11/5) 같은 번호에 다른 품목 주문(사이즈 줄인데 만감류 주문 · 과수 줄인데 귤 로얄과 주문)이 #938 주문별 줄에 보이면 그 주문 줄에 과수 칸(또는 사이즈 칩) · 2박스↑ = 「n박스 · 박스별로」 판
    //   채우면 [저장] 때 그 주문 줄(「번호 13과로」 · checked.pno = 그 주문) 또는 박스별 줄을 같은 묶음 두 번째 줄로 같이 저장 · 안 채우면 종전 한 줄
    const rowTail = r => { const n = String(r.note || ''); if (isBoxRow(r)) { const t = (r.boxes || []).map(b => b.t).find(Boolean) || ''; return /사이즈로!$/.test(t) ? 'size' : /과로!+$/.test(t) ? 'gwa' : ''; } return TAG_RE.size.test(n) ? 'size' : /\d{1,2}\s*과(?:수)?\s*로/.test(n) ? 'gwa' : ''; };
    const itemK = opt => sizeItem(opt || '') ? 'size' : gwaItem(opt || '') ? 'gwa' : '';
    const crossK = r => ({ size: 'gwa', gwa: 'size' })[rowTail(r)] || '';
    const xoOf = (r, oid, kind, qty) => { r._xo = r._xo || {}; return r._xo[oid] || (r._xo[oid] = { kind, qty, v: '', bx: null }); };
    function xoHtml(r, ri, y) {   // 주문 줄 끝 = 1박스 과수 칸/사이즈 칩 · 2박스↑ 단추
        const ck = crossK(r); if (!ck || !y || !y.one || itemK(y.option) !== ck) return '';
        if (y.qty >= 2) return `<button type="button" class="om-btn sm om-boxbtn" data-cact="boxcard" data-x="1" data-ri="${ri}" data-o="${esc(y.id)}" aria-label="${esc(optBrief(y.option) + ' ' + y.qty + '박스 박스마다 ' + (ck === 'gwa' ? '과수' : '사이즈'))}">${y.qty}박스 · 박스별로</button>`;
        const xo = (r._xo && r._xo[y.id]) || { v: '' };
        if (ck === 'gwa') return `<label class="om-xo"><span>과수</span><input data-cact="xov" data-ri="${ri}" data-o="${esc(y.id)}" ${GWA_IN}${gwaBad(xo)} value="${esc(gwaV(xo, String(xo.v || '').replace(/과로!+$/, '')))}" placeholder="예) 13" aria-label="${esc(optBrief(y.option) + ' 과수')}"><span>과로</span></label>`;
        return `<div class="om-seg om-xo" role="radiogroup" aria-label="${esc(optBrief(y.option) + ' 사이즈')}">${[['2S사이즈로!', '2S'], ['S사이즈로!', 'S'], ['M사이즈로!', 'M'], ['', '안 넣음']].map(([v, l]) => `<button type="button" role="radio" class="om-seg-b" data-cact="xot" data-ri="${ri}" data-o="${esc(y.id)}" data-v="${esc(v)}" aria-checked="${(xo.v || '') === v ? 'true' : 'false'}">${l}</button>`).join('')}</div>`;
    }
    function boxOpenX(r, oid) {
        const o = boxOrders(r).find(x => x.id === String(oid)); if (!boxOk(o)) return false;
        const xo = xoOf(r, o.id, itemK(o.option), o.qty), q = Math.min(o.qty, BOX_MAX);
        if (!xo.bx) xo.bx = { o: o.id, qty: q, over: o.qty > BOX_MAX, option: o.option, recv: o.recv, addr: o.addr, plat: o.x.plat || r.plat, t0: '', arr: Array.from({ length: q }, () => BOX_K.reduce((a, k) => (a[k] = '', a), {})) };
        return true;
    }
    function xoRows(r) {   // 저장 때 더 들어갈 줄(같은 묶음 두 번째 줄부터)
        const out = [], live = new Set(boxOrders(r).map(x => x.id));
        Object.keys(r._xo || {}).forEach(oid => {
            const xo = r._xo[oid]; if (!live.has(oid) && r._lk && r._lk.state === 'done') return;
            const base = { kind: 'line', key: r.key, plat: r.plat, ship_date: r.ship_date || null, sure: true, check_why: [], src: 'edit', checked: { plat: r.plat, as: 'buyer', at: new Date().toISOString(), pno: oid } };
            if (xo.bx) { const arr = boxClean(xo.bx); if (arr.every(b => !b.s && !b.t && !['o', 'n', 'p', 'p2', 'a', 'm', 'sn', 'sp'].some(k => b[k]))) return; const note = '박스별 ' + boxSummary(arr); out.push(Object.assign(base, { note, boxes: arr, line: [base.ship_date ? md(base.ship_date) : '', r.key, note, r.plat].join('\t') })); return; }
            if (!xo.v) return;
            const note = String(xo.v).replace(/!$/, ''); out.push(Object.assign(base, { note, line: [base.ship_date ? md(base.ship_date) : '', r.key, note, r.plat].join('\t') }));
        });
        return out;
    }
    function ordDateCommit(t) {
        const c = OM.card, ri = Number(t.dataset.ri), r = c && c.rows[ri], e = r && r._ord && r._ord.by[t.dataset.o]; if (!e) return;
        const v = t.value.trim(); if (!v) { e.touched = false; e.date = null; }
        else { const iso = toIso(v); if (!iso) { t.setAttribute('aria-invalid', 'true'); toast('날짜를 못 읽었어요 · 예) 11/4'); return; } e.touched = true; e.date = iso; }
        ordRefresh(ri);
    }
    // 저장 = 나눌 줄을 주문번호 줄들로(outRow 꼴 · checked.buyer = 전화번호 · line 글 = 날짜·주문번호·할 일·판매처)
    function expandOrders(rows) {
        const out = [];
        rows.forEach(r => {
            const on = r.kind === 'line' && !isBoxRow(r) ? ordSplit(r) : null; if (!on) { out.push(r); return; }   // #1021 박스별 줄 = 고른 주문 하나(나누지 않음)
            on.forEach(z => { const d = ordDate(r, z.e) || null, plat = r.plat || z.x.plat || ''; out.push(Object.assign({}, r, { key: String(z.x.order_no), ship_date: d, plat, line: [d ? md(d) : '', String(z.x.order_no), r.note, plat].join('\t'), checked: { plat: plat || z.x.plat, as: 'order', at: new Date().toISOString(), buyer: telShow(r.key) }, _lk: { state: 'done', key: digits(z.x.order_no), matches: [] }, _ord: null, _splitFrom: r })); });
        });
        return out;
    }
    async function ordMerge(c, r, b) {
        if (!r || c.mode !== 'edit' || r.id == null || !r.checked || !isPhoneKey(r.checked.buyer)) return;
        if (ordBuyerOk(r) !== true) { toast('구매자 번호가 없는 주문(선물하기 등)이라 주문번호로 매칭돼요 · 합치지 않아요'); return; }   // #1168
        const sibs = ordSibs(r); if (!sibs.every(x => (x.ship_date || null) === (r.ship_date || null))) { toast('발송일이 다른 줄이 있어요 · 같게 고친 뒤 합쳐 주세요'); return; }
        b.disabled = true; const tel = telShow(r.checked.buyer);
        const res = await API.update(r.id, { key: tel, note: r.note, plat: r.plat, ship_date: r.ship_date || null, checked: { plat: r.plat || '네이버', as: 'buyer', at: new Date().toISOString() } });
        if (!res.ok) { b.disabled = false; toast(errText(res, '합치지 못했어요')); return; }
        let gone = 0; for (const x of sibs) { const y = await API.remove(x.id); if (y.ok) gone++; }
        const left = sibs.length - gone;   /* #1186 못 지운 주문번호 줄 수 안내 */
        cardClose(true); toast(`전화번호 줄 ${tel} 하나로 합쳤어요${gone ? ` · 주문번호 줄 ${gone}개는 「비운 것」으로` : ''}${left ? ` · 주문번호 줄 ${left}개가 남았어요 · 목록에서 직접 지워 주세요` : ''}`, left ? 6000 : undefined); load();
    }
    const canLook = k => { const s = String(k || '').trim(), d = digits(s); return /^\d{8}-\d{7}$/.test(s) || /^0\d{8,11}$/.test(d) || (!/^0/.test(d) && /^\d{10,20}$/.test(d)); };
    const lkIn = r => { const m = (r._lk && r._lk.matches) || []; return r.plat ? m.filter(x => x.plat === r.plat) : m; };
    const lkPlats = r => [...new Set(((r._lk && r._lk.matches) || []).map(x => x.plat))];
    function lkKind(r) {
        const L = r._lk; if (!L) return '';
        if (L.state === 'busy') return 'busy'; if (L.state === 'err') return 'warn';
        if (!L.matches.length) return lkCp(r) ? 'warn' : 'none';   // #1286 ① · 점검 2) 쿠팡 줄 = 종전 꼴 이 번호 발송 전 주문 0건 = 눈에 띄는 호박 판(종전 호박 글자 = 직원이 못 봄 · 11/24 줄 1129)
        if (!r.plat) return 'warn';
        const m = lkIn(r); if (!m.length) return lkCp(r) ? 'warn' : 'none';
        if (indivRecv(r)) return 'warn';   // #867 입력삭제 줄 = 받는 분 번호면 막음
        return m[0].as === 'recv' ? 'ask' : 'ok';
    }
    function lkText(r) {
        const L = r._lk; if (!L) return '';
        if (L.state === 'busy') return L.wait ? `주문을 불러오는 중이에요 · ${L.wait}초 뒤 다시 찾아요` : '주문 찾는 중…';   // #1286 ②
        if (L.state === 'err') return '주문을 찾지 못했어요(연결 오류) · 판매처를 골라 주세요';
        if (!L.matches.length) return lkCp(r) ? '못 찾았어요 — 7일 지난 주문·예약 주문은 여기서 안 보여요 · 판매처를 골라 주세요' : '⚠ 발송 전 주문에서 이 번호를 못 찾았어요 · 번호를 다시 확인해 주세요 — 7일 지난 주문·예약 주문은 여기서 안 보여요 · 판매처를 골라 주세요';   // #1286 ① · 쿠팡 줄 = 종전 글
        const ps = lkPlats(r);
        if (!r.plat) return `${ps.join('·')} 여러 곳에 주문이 있어요 · 판매처를 골라 주세요`;
        const m = lkIn(r);
        if (!m.length) return `${lkCp(r) ? '' : '⚠ '}${r.plat}엔 이 번호 주문이 없어요 · ${ps.join('·')}에 있어요`;
        const x = m[0], who = x.recv_name || (x.recv_initial ? x.recv_initial + '○' : ''), pd = md(x.paid_at);
        const body = [who ? '받는 분 ' + who : '', optBrief(x.option) + (x.qty ? ` ${x.qty}박스` : ''), pd ? pd + ' 결제' : ''].filter(s => s.trim()).join(' · ') + (m.length > 1 ? ` 외 ${m.length - 1}건` : '');
        if (indivRecv(r)) return `입력삭제는 구매자 번호로 넣어야 송장이 붙어요 · 구매자 번호로 바꿔 주세요${indivBuyer(r) ? '' : ' · 구매자 번호를 번호 칸에 직접 넣어 주세요'} · 지금 번호 = 받는 분 번호 · ${x.plat} · ${body}`;   // #867
        if (x.as === 'recv' && isSzRow(r)) { const f = szRecvFix(r); if (f && f.k !== 'multi') return `수취인 번호로 넣으셨네요 · ${x.plat} · ${body} · 저장하면 ${f.k === 'buyer' ? '구매자 번호 ' + f.key : '주문번호 ' + f.key}로 바꿔 저장해요`; }   // #1061-b ③
        if (x.as === 'recv') { const b = indivBuyer(r); return `수취인 번호로 넣으셨네요 · ${x.plat} · ${body}${x.addr ? ' · 주소 ' + x.addr : ''} · 맞나요?${b ? ` ${telShow(b)}(구매자 연락처) · 맞으면 구매자 연락처로 수정해 주세요` : ''}`; }   // 이름·주소 = 새 표(#850-e)에 있을 때만 · 없으면 성 한 글자 · #884 구매자 번호 하나일 때만 덧붙임(단추 없음 · 직접 수정 · 저장 안 막음)
        return `${x.plat}${x.as === 'order' ? ' 주문번호' : ''} · ${body} · 맞아요`;
    }
    // #867 입력삭제 줄(INDIV_RE)인데 고른 판매처에서 받는 분 번호로만 찾힘 = 저장 막음 · [구매자 번호로 바꾸기](그 주문 구매자 번호 하나일 때만 · 서버 lookup buyer_phone)
    const isIndivRow = r => !!r && r.kind === 'line' && isIndivText(r);
    function indivRecv(r) {
        if (!isIndivRow(r) || !r.plat || !r._lk || r._lk.state !== 'done' || r._lk.key !== digits(r.key)) return false;
        const m = lkIn(r); return m.length > 0 && m.every(x => x.as === 'recv');
    }
    const indivBuyer = r => { const b = [...new Set(lkIn(r).map(x => digits(x.buyer_phone)).filter(d => d.length >= 9))]; return b.length === 1 ? b[0] : ''; };   // 주문마다 구매자가 다르면 단추 없음(직접 넣기)
    const lkBox = (r, ri) => { const os = boxOrders(r); if (os.length !== 1) return { h: null, note: '' }; const o = os[0]; if (boxOk(o)) return { h: boxBtn(ri, o), q: o.qty, note: '' }; return { h: null, note: !o.one && o.qty >= 2 ? ' · 주문이 여러 줄이라 박스별은 최종발주 카드에서' : '' }; };   // #1021 주문 1건 = 안내 글의 「n박스」 자리에 단추
    const lkTxtHtml = (r, ri) => { const bb = lkBox(r, ri); let h = esc(lkText(r)); if (bb.h) { const k = h.indexOf(` ${bb.q}박스`); h = k >= 0 ? h.slice(0, k + 1) + bb.h + h.slice(k + 1 + String(bb.q).length + 2) : h + ' ' + bb.h; } return h + esc(bb.note || ''); };
    const lkHtml = (r, ri) => lkTxtHtml(r, ri) + (r._lk && r._lk.state === 'done' && r._lk.cut ? `<span class="om-ce-cut"> · ${esc(cutTxt(r._lk.cut))}</span>` : '') + (indivRecv(r) && indivBuyer(r) ? `<button type="button" class="om-btn sm om-lk-fix" data-cact="tobuyer" data-ri="${ri}">구매자 번호로 바꾸기 <small>${esc(telShow(indivBuyer(r)))}</small></button>` : '');
    const indivBadAt = () => OM.card ? OM.card.rows.findIndex(r => !r._new && indivRecv(r)) : -1;
    // #867 손질 ① 입력삭제 줄 찾기가 도는 중이거나 지금 번호 ≠ 찾은 번호(0.7초 틈) = 잠깐 막음 · 찾기 결과가 없는 줄(_lk 없음)·연결 오류·판매처 미선택은 안 막음
    const indivPendAt = () => OM.card ? OM.card.rows.findIndex(r => !r._new && isIndivRow(r) && !!r._lk && (lkHold(r._lk) || (r._lk.state !== 'busy' && r._lk.key !== digits(r.key)))) : -1;   /* #1286 점검 4) 찾기 20초 넘게 안 끝나면(폰 연결 걸림) 안 막음 */
    const optBrief = s => shortOpt(String(s || '').replace(/^[^:]*선택\s*:\s*/, '').replace(/^\d+\.\s*/, ''));
    function lkCheck(r) { const m = r.plat && r._lk && r._lk.state === 'done' ? lkIn(r) : [], b = !isPhoneKey(r.key) && r.checked && r.checked.buyer && isPhoneKey(r.checked.buyer) ? r.checked.buyer : null; const c0 = r.checked && typeof r.checked === 'object' && r._key0 != null && r._key0 === digits(r.key) && r._plat0 === r.plat ? r.checked : null, keep = {}; if (c0) ['split_sent', 'pno', 'ship_memo'].forEach(k => { if (c0[k] != null && c0[k] !== '') keep[k] = c0[k]; });   /* #1186 번호·판매처가 그대로면 첫날 발송처리 표식·고른 주문·배송메모는 찾기 결과가 다시 와도 보존(종전 = 새 객체로 덮어 저장 때 지워짐) */
        r.checked = m.length ? Object.assign({ plat: r.plat, as: m[0].as, at: new Date().toISOString() }, b ? { buyer: b } : {}, keep) : (b ? Object.assign({}, r.checked, { buyer: b }) : (keep.split_sent && c0.plat && c0.as ? Object.assign({ plat: c0.plat, as: c0.as, at: c0.at || new Date().toISOString() }, keep) : null)); }   // #938 주문번호 줄의 구매자 번호(checked.buyer)는 찾기 결과가 와도 보존
    function lkPaint(ri) {   // 판매처 단추·결과 글·빈칸 숫자만 다시 칠함(다시 그리지 않음 — 초점·자판 유지)
        const c = OM.card, r = c && c.rows[ri]; if (!r) return;
        if (r._ce) { const ce = $('om-card').querySelector('#om-ce-' + ri); if (ce && !ce.contains(document.activeElement)) ce.innerHTML = ceListHtml(r, ri); return; }   // #1027
        const card = $('om-card'), p = card && card.querySelector('#om-lk-' + ri); if (!p) return;
        p.innerHTML = lkHtml(r, ri); p.dataset.k = lkKind(r); const ob = card.querySelector('#om-ord-' + ri); if (ob) ob.innerHTML = ordHtml(r, ri);   // #938
        if (r._bx && r._bx.o && r._lk && r._lk.state === 'done' && !Array.isArray(r.boxes) && !boxOrders(r).some(x => x.id === r._bx.o && boxOk(x))) r._bx = null;   // #1021 고른 주문이 사라짐(판매처 바꿈) = 판 닫음(저장된 박스별 줄 고치기는 그대로)
        const bp = card.querySelector('#om-box-' + ri); if (bp && !bp.contains(document.activeElement)) bp.innerHTML = boxPanelHtml(r, ri);
        const xp = card.querySelector('#om-xbox-' + ri); if (xp && !xp.contains(document.activeElement)) xp.innerHTML = xboxPanelHtml(r, ri);
        const seg = p.parentNode.querySelector('.om-seg'); if (seg) seg.querySelectorAll('.om-seg-b').forEach(x => x.setAttribute('aria-checked', x.dataset.v === r.plat ? 'true' : 'false'));
        touched(ri, LINE_FIELDS.find(x => x.k === 'plat'));
    }
    async function lkRun(ri, again) {   // again = 0건 다시 묻기(찾기 시작 시각 t0 을 이어 감 · #1286 점검 4)
        const c = OM.card, r = c && c.rows[ri]; if (!r || r.kind !== 'line') return;
        if (!canLook(r.key)) { if (r._lk) { r._lk = null; r.checked = null; lkPaint(ri); } return; }
        const key = digits(r.key), seq = (r._lkSeq = (r._lkSeq || 0) + 1);
        const t0 = again && r._lk && r._lk.key === key && r._lk.t0 ? r._lk.t0 : Date.now();
        r._lk = { state: 'busy', key, matches: [], t0 }; lkPaint(ri);
        setTimeout(() => { if (OM.card !== c || r._lkSeq !== seq || !r._lk || r._lk.state !== 'busy') return; const sv = $('om-card-save'); if (sv && !c.wait) { sv.innerHTML = saveLabel(blankN()); saveSync(sv); } }, Math.max(0, t0 + LK_HOLD_MS - Date.now()) + 300);   // #1286 점검 4) 20초 넘게 답이 없으면 [저장] 단추 「번호 확인 중…」·회색을 풂(찾기가 끝나면 종전대로 lkPaint 가 다시 칠함)
        const res = await API.lookup(String(r.key).trim(), '', lkCp(r));   // 셋 다 한 번에 · 판매처를 바꿔 누르면 받아 둔 결과로 거름(호출 0) · #1286 쿠팡 줄 = 즉시 조회 안 기다림
        if (OM.card !== c || r._lkSeq !== seq) return;
        const i = c.rows.indexOf(r); if (i < 0) return;
        r._lk = res.ok && res.body ? { state: 'done', key, matches: Array.isArray(res.body.matches) ? res.body.matches : [], cut: cutOf(res.body) } : { state: 'err', key, matches: [] };   // #1101 cut = 서버가 최근 n건만 보냄(옛 서버 = 칸 없음 → null)
        {   // #1061-c 0건 = 즉시 주문 조회(#936)를 기다려 「주문 찾는 중…」 그대로 다시(번호당 최대 3회 · 약 8초 · 번호 바꾸면 처음부터)
            if (r._lkTryKey !== key) { r._lkTryKey = key; r._lkTry = 0; }
            const ps = res.ok ? lkPendS(res.body) : 0;
            if (ps && r._lk.state === 'done' && !r._lk.matches.length && r._lkTry < 2) {   // #1286 ② 서버 pending(즉시 조회가 아직 도는 중) = 모든 줄 · 「불러오는 중 · N초 뒤」 글로 그 초 뒤 다시(번호당 최대 2번)
                r._lkTry++; r._lk = { state: 'busy', key, matches: [], wait: ps, t0 }; lkPaint(i);
                setTimeout(() => { if (OM.card !== c || r._lkSeq !== seq || digits(r.key) !== key) return; const j = c.rows.indexOf(r); if (j >= 0) lkRun(j, true); }, ps * 1000);
                return;
            }
            if (r._lk.state === 'done' && !r._lk.matches.length && isSzRow(r) && /^0\d{8,11}$/.test(key) && r._lkTry < LK_RETRY.length && res.ok && lkOldSrv(res.body)) {   // #1286 새 서버 = 이미 즉시 조회를 기다린 답 → 다시 안 물음   // 사이즈·과수 줄만(입력삭제·날짜·보내는이 줄 = 종전 1회 · 입력삭제 [저장] 안 막힘)
                const wait = LK_RETRY[r._lkTry++]; r._lk = { state: 'busy', key, matches: [], t0 }; lkPaint(i);
                setTimeout(() => { if (OM.card !== c || r._lkSeq !== seq || digits(r.key) !== key) return; const j = c.rows.indexOf(r); if (j >= 0) lkRun(j, true); }, wait);
                return;
            }
        }
        const ps = lkPlats(r);
        if (!r.plat && ps.length === 1) {   // 한 곳에서만 찾음 = 미리 고름(처음 정리한 값도 같이 — 고친 것으로 안 셈 · 사람이 이미 골랐으면 그대로)
            const f = LINE_FIELDS.find(x => x.k === 'plat'), o = c.orig[i];
            setV(r, f, ps[0]); if (o && o.kind === 'line' && !o.plat && digits(o.key) === key) setV(o, f, ps[0]);
        }
        ordInit(r); lkCheck(r); lkPaint(i);   // #938 주문 둘 이상 = 주문별 발송일 판
    }
    const lkAll = () => { const c = OM.card; if (c) c.rows.forEach((r, i) => { if (r.kind === 'line' && !r._new) lkRun(i); else if (r.kind === 'cash' && String(r.cells[8] || '').trim()) addrRun(i); }); };
    // ── #850-g 현금 줄 주소 확인 = 최종발주 #528 꼴(GET /api/agent-office/juso · 주소 정리기 splitAddr·searchBody·exactMatches) · 1건 = 확인됨 · 여러 건 = 고르기 · 못 찾음 = 확인 필요(빈칸으로 셈 · 「이대로 둘게요」)
    //   상세(동·호수)는 적은 그대로 붙임 · 칸 값은 사람이 [도로명으로 바꾸기]·후보를 눌러야만 바뀜(치는 중에 덮지 않음) · 과호출 = 서버 캐시·상한 그대로
    //   #871 우리 꼴 = 「도로명 본 주소, 세부주소」(세부가 이미 쉼표로 시작해도 한 번만)
    //   #1248(대표 11/22) 도로명 건물 = 「도로명, 건물명 손님 상세」 · 넣는 것은 도로명과 손님이 안 적은 건물명뿐(손님 상세는 한 글자도 안 바꿈 · 자리 = 쉼표 뒤 · 손님 상세 앞)
    //     저절로 끼움 = 손님이 건물명을 안 적음(상세가 숫자로 시작하거나 비었음) + 공동주택(bdKdcd 1) + 그 도로명 건물 이름이 하나 · 그 밖(손님이 적음·공동주택 아님·여럿) = 이름만 보여 주고 [주소에 넣기]
    const addrText = (j, detail, bd) => { const d = String(detail || '').replace(/^[,\s]+/, '').trim(); return String(j.roadAddrPart1 || '').trim() + (bd ? ', ' + bd + (d ? ' ' + d : '') : (d ? ', ' + d : '')); };
    function bdOf(j, list) {   // #1248 같은 도로명(roadAddrPart1) 줄들의 건물 이름 · 공동주택 여부 · 동 목록
        const p1 = String(j.roadAddrPart1 || '').trim(), same = (list || [j]).filter(x => String(x.roadAddrPart1 || '').trim() === p1 && String(x.bdNm || '').trim());
        const names = [...new Set(same.map(x => String(x.bdNm).trim()))];
        return { p1, names, apt: names.length > 0 && same.every(x => String(x.bdKdcd) === '1') };   /* 동 목록(detBdNmList)은 안 씀(대표 11/22 「없는 동?」 안 함) */
    }
    const bdCust = d => { const s = String(d || '').replace(/^[,\s]+/, '').trim(); if (!s || /^[A-Za-z]?\d/.test(s) || /^[A-Za-z]\s*동/.test(s) || /^지하/.test(s)) return ''; const m = /^(.*?)(?=\s*(?:[A-Za-z]?\d+\s*(?:동|호|층)(?![가-힣])|\d+\s*-\s*\d+))/.exec(s); return (m ? m[1] : s).replace(/[,\s]+$/, '').trim(); };   /* #1248 손님이 상세 앞에 적은 건물명(없으면 '') */
    const bdKey = s => String(s || '').replace(/\s+/g, '').replace(/아파트|APT|apt/g, '');
    function bdSame(c, n) {   // #1248 손님 이름 ↔ 도로명 건물 이름 = 숫자 묶음 같고 손님 한글(2자↑)이 그 이름 안에 순서대로 다 있을 때만 「일치」(애매하면 일치 아님 · 표시만 달라짐)
        const a = bdKey(c), b = bdKey(n), dg = s => (s.match(/\d+/g) || []).join(',');
        if (dg(a) !== dg(b)) return false;
        const ha = a.replace(/[^가-힣]/g, ''), hb = b.replace(/[^가-힣]/g, ''); if (ha.length < 2) return false;
        let i = 0; for (const ch of hb) if (ch === ha[i]) i++;
        return i === ha.length;
    }
    function bdIn(d, n) {   // #1248-② 손님 상세 어디에든 그 건물명이 이미 있나(뒤에 적음 「101동 502호 삼성아파트」·숫자로 시작 「2차아이파크 101동」·띄어 씀) = 저절로 끼우지 않음 · 「일치」 표시
        const k = bdKey(n); if (k && bdKey(d).includes(k)) return true;
        return String(d || '').split(/[\s,()]+/).some(t => /[가-힣]{2}/.test(t) && bdSame(t.replace(/\d+\s*(?:동|호|층)$/, ''), n));
    }
    function bdHoAsk(d, cust) {   // #1248 공동주택 호수 알림(대표 11/22 · 알림만 · 애매하면 안 띄움): 손님 건물명을 뺀 상세에 숫자가 없으면 「동·호수」 · 「N동」 하나뿐이면 「호수」 · 그 밖 숫자(호·층·511-103·B01 등)가 있으면 없음
        let s = String(d || ''); if (cust && s.startsWith(cust)) s = s.slice(cust.length);
        if (!/\d/.test(s)) return /[A-Za-z가-힣]\s*동(?![가-힣])/.test(s) ? '호수를 확인해 주세요' : '동·호수를 확인해 주세요';
        return /\d/.test(s.replace(/\d+\s*동(?![가-힣])/, '')) ? '' : '호수를 확인해 주세요';
    }
    function bdHtml(r, ri) {   // #1248 「🏢 도로명 건물: 이름」 줄 + [주소에 넣기]/[주소에서 빼기] · 공동주택 아님·여럿 = (확인 필요) · 공동주택 호수 알림(경고만 · 셈 안 함)
        const A = r._addr, B = A && A.bd; if (!B || A.state !== 'one' || !B.names.length) return '';
        const cell = String(r.cells[8] || '').trim(), d = String(A.detail || '').replace(/^[,\s]+/, '').trim();
        const ins = n => B.p1 + ', ' + n + (d ? ' ' + d : ''), conf = !B.apt || B.names.length > 1;
        const line = B.names.map((n, i) => { const on = cell === ins(n), same = !on && ((!!B.cust && bdSame(B.cust, n)) || bdIn(d, n));   /* #1248-① 「일치」 = 넣기 단추 없음(같은 이름이 두 번 들어가는 길 막음) */
            return `<span class="om-bd-i"><b class="om-bd-n">${esc(n)}</b>${same ? '<span class="om-bd-ok"> · 일치</span>' : ''}${on ? '<span class="om-bd-ok"> · 주소에 넣었어요</span>' : ''}${same ? '' : ` <button type="button" class="om-link${B.cust && !on ? ' om-bd-sub' : ''}" data-cact="addrbd" data-ri="${ri}" data-v="${i}">${on ? '주소에서 빼기' : '주소에 넣기'}</button>`}</span>`; }).join('');
        const pills = [], hq = bdHoAsk(d, B.cust); if (B.apt && hq) pills.push(hq);
        return `<span class="om-bd${B.names.length > 1 ? ' many' : ''}" data-k="${conf ? 'chk' : ''}"><i data-ic=building></i> ${conf ? '이 번지 건물' : '도로명 건물'}${conf ? ' <small>(확인 필요)</small>' : ''}: ${line}${pills.map(p => ` <span class="om-pill k-bdchk">${p}</span>`).join('')}</span>`;
    }
    const addrBtnLab = (A, cell) => { const B = A && A.bd, d = String((A && A.detail) || '').replace(/^[,\s]+/, '').trim(); return B && cell === B.p1 + (d ? ', ' + d : '') ? '건물명 넣기' : '도로명으로 바꾸기'; };   /* #1248-③ 도로명은 이미 같고 건물명만 다르면 무엇이 바뀌는지 분명하게(동작은 같음) */
    const addrBad = r => r.kind === 'cash' && !!r._addr && (r._addr.state === 'none' || r._addr.state === 'fail' || r._addr.state === 'multi') && !r._addr.kept && String(r.cells[8] || '').trim() === r._addr.raw;
    function addrKind(r) { const A = r._addr; if (!A) return ''; if (A.state === 'busy') return 'busy'; if (A.state === 'one') return 'ok'; return A.kept ? '' : 'warn'; }
    function addrHtml(r, ri) {
        const A = r._addr; if (!A) return '';
        if (A.state === 'busy') return '주소 확인 중…';
        if (A.state === 'one') return `확인됨 · 도로명 ${esc(A.road)}${A.road !== String(r.cells[8] || '').trim() ? ` <button type="button" class="om-link" data-cact="addrset" data-ri="${ri}" data-v="one">${addrBtnLab(A, String(r.cells[8] || '').trim())}</button>` : ''}${bdHtml(r, ri)}`;
        if (A.state === 'multi') return `주소 후보가 여러 개예요 · 골라 주세요<span class="om-addr-c">${A.cands.map((x, i) => `<button type="button" class="om-btn sm" data-cact="addrset" data-ri="${ri}" data-v="${i}">${esc(x.road)}${x.bd ? ` <small>${esc(x.bd)}</small>` : ''}</button>`).join('')}<button type="button" class="om-link" data-cact="addrkeep" data-ri="${ri}">적은 그대로</button></span>`;
        return A.kept ? '적은 주소 그대로 둬요' : `${A.state === 'fail' ? '주소 검색이 안 돼요' + (A.err ? '(' + esc(A.err) + ')' : '') + ' · ' : ''}주소를 확인해 주세요 <button type="button" class="om-link" data-cact="addrkeep" data-ri="${ri}">이대로 둘게요</button>`;
    }
    function addrPaint(ri) {
        const c = OM.card, r = c && c.rows[ri]; if (!r) return;
        const p = $('om-card').querySelector('#om-addr-' + ri); if (p) { p.innerHTML = addrHtml(r, ri); p.dataset.k = addrKind(r); }
        const w = $('om-card').querySelector(`[data-fwrap="om-f-${ri}-c8"]`); if (w && String(r.cells[8] || '').trim()) w.classList.toggle('blank', addrBad(r));
        const n = blankN(), pill = $('om-card-n'); if (pill) { pill.textContent = n ? '빈칸 ' + n : '빈칸 없음'; pill.classList.toggle('ok', !n); } jumpSync();
    }
    // #880 주소 확인 한 곳(카드·표 같은 길) · 결과는 화면 메모리 캐시(주소 글 → 결과 · 페이지를 새로 열기 전까지) · 검색 실패만 카드에서 다시 물음
    const ACACHE = new Map(), AKEPT = new Set(), AQ = { q: [], run: 0, draw: new Set() }, AFAIL = new Set(), AF = { n: 0 };   // #880 손질: 검색 실패(fail)는 캐시에 안 둠 · 표는 그리기마다 한 번만 · 연속 실패 3번이면 이 창 동안 표에선 그만 물음
    const acPut = (raw, res) => ACACHE.set(raw, { done: true, res, p: Promise.resolve(res) });
    function addrLookup(raw, fresh) {
        const hit = ACACHE.get(raw); if (hit && !(fresh && hit.done && hit.res.state === 'fail')) return hit.p;
        const h = { done: false, res: null }; ACACHE.set(raw, h);
        h.p = addrSearch(raw).then(res => { h.done = true; h.res = res; if (res.state === 'fail' && ACACHE.get(raw) === h) ACACHE.delete(raw); return res; });
        return h.p;
    }
    async function addrRun(ri) {
        const c = OM.card, r = c && c.rows[ri]; if (!r || r.kind !== 'cash') return;
        const raw = String(r.cells[8] || '').trim(); if (!raw) { r._addr = null; addrPaint(ri); return; }
        const seq = (r._addrSeq = (r._addrSeq || 0) + 1);
        r._addr = { state: 'busy', raw }; addrPaint(ri);
        const R0 = await addrLookup(raw, true);
        const A = Object.assign({}, R0, R0.cands ? { cands: R0.cands.map(x => Object.assign({}, x)) } : {}, (AKEPT.has(raw) || addrOkOf(r)) && R0.state !== 'one' ? { kept: true } : {});   // #880-b 서버에 「이대로 둘게요」 남은 주소 = 경고 없음
        if (OM.card !== c || r._addrSeq !== seq) return;
        const i = c.rows.indexOf(r); if (i < 0) return;
        r._addr = A; addrPaint(i);
        addrPaintTable(raw);
    }
    async function addrSearch(raw) {
        const oo = window.__ooTest, A = { raw, state: 'none' };
        try {
            if (!oo || typeof oo.splitAddr !== 'function') throw new Error('주소 검색 도구를 불러오지 못했어요');
            const [body, detail] = oo.splitAddr(raw); A.detail = detail || '';
            const tries = [body]; const sb = oo.searchBody(body); if (sb && sb !== body) tries.push(sb);
            let list = null, fallback = false, err = '';
            for (let k = 0; k < tries.length && !list; k++) {
                const res = await safe(call('/api/agent-office/juso?keyword=' + encodeURIComponent(tries[k]))); const d = res.ok ? res.body : null;
                if (!res.ok) { err = errText(res, '주소 검색 실패'); continue; }
                if (d && d.error) { err = d.error === 'NOKEY' ? '주소 검색 승인키가 서버에 없어요' : String(d.error); continue; }
                const cm = d && d.results && d.results.common; if (!cm) continue;
                if (cm.errorCode !== '0') { err = cm.errorMessage || cm.errorCode; continue; }
                const ls = d.results.juso || []; if (ls.length) { list = ls; fallback = k > 0; }
            }
            if (!list) { A.state = err ? 'fail' : 'none'; A.err = err; }
            else {
                const uniq = [...new Set(list.map(j => j.roadAddrPart1 + '|' + j.zipNo))];
                const ex = !fallback && uniq.length > 1 ? oo.exactMatches(tries[0], list, A.detail) : [];
                const one = !fallback && (list.length === 1 || uniq.length === 1) ? list[0] : ex.length === 1 ? ex[0] : null;
                const cust = bdCust(A.detail), auto = B => (!cust && B.apt && B.names.length === 1 && !bdIn(A.detail, B.names[0])) ? B.names[0] : '';   // #1248 저절로 끼울 이름(없으면 '' · 상세에 이미 있으면 안 끼움)
                if (one) { const B = Object.assign(bdOf(one, list), { cust }); A.state = 'one'; A.bd = B; A.road = addrText(one, A.detail, auto(B)); }
                else { A.state = 'multi'; A.cands = list.slice(0, 7).map(j => { const B = Object.assign(bdOf(j, list), { cust }), an = auto(B); return { road: addrText(j, A.detail, an), bd: an ? '' : String(j.bdNm || ''), bdi: B }; }); }
            }
        } catch (e) { A.state = 'fail'; A.err = (e && e.message) || String(e); }
        return A;
    }
    // 표 = 그릴 때 캐시에 없는 주소만 줄 세움(2개씩 차례로) · 끝나면 그 주소 줄의 알약만 다시 칠함(다시 그리지 않음 · 찾기·체크로 다시 그려도 호출 0)
    function addrQueue(raw) { if (!raw || ACACHE.has(raw) || AQ.q.includes(raw) || AQ.draw.has(raw) || AF.n >= 3) return; AQ.draw.add(raw); AQ.q.push(raw); addrPump(); }
    function addrPump() { while (AQ.run < 2 && AQ.q.length) { const raw = AQ.q.shift(); if (ACACHE.has(raw)) continue; if (AF.n >= 3) { AQ.q.length = 0; break; } AQ.run++; addrLookup(raw).then(res => { if (res && res.state === 'fail') { AFAIL.add(raw); AF.n++; } else { AFAIL.delete(raw); AF.n = 0; } addrPaintTable(raw); }, () => {}).then(() => { AQ.run--; addrPump(); }); } }
    function addrFailNote() {   // 검색 실패 줄 = 알약 대신 표 머리 아래 회색 한 줄
        const el = $('om-cafail'); if (!el) return;
        const n = cashRows().filter(r => { const raw = String(r.cells[8] || '').trim(); return raw && !addrKept(r) && !ACACHE.has(raw) && (AFAIL.has(raw) || AF.n >= 3); }).length;   // 연속 실패로 그만 물은 줄도 셈
        el.hidden = !n; el.textContent = n ? `주소 검색이 안 돼서 ${n}줄은 확인 못 했어요` : '';
    }
    // #880-b 「이대로 둘게요」 = 서버 addr_ok(그때 주소 글 raw 가 지금 주소와 같을 때만 유효 · 주소가 바뀌면 다시 검색) · 옛 서버(addr_ok 칸 없음) = 화면 기억 AKEPT
    const addrOkOf = r => { const raw = String(r.cells[8] || '').trim(); return !!(raw && r.addr_ok && String(r.addr_ok.raw || '').trim() === raw); };
    const addrKept = r => addrOkOf(r) || AKEPT.has(String(r.cells[8] || '').trim());
    function addrNeed(r) {   // 표 「주소 확인 필요」 = 후보 여럿·못 찾음만(확인됨·확인 중·검색 실패·둔 줄·빈 주소 = 아님)
        const raw = String(r.cells[8] || '').trim(); if (!raw || addrKept(r)) return false;
        const h = ACACHE.get(raw); return !!(h && h.done && (h.res.state === 'none' || h.res.state === 'multi'));
    }
    function addrPillOf(r) {
        if (addrOkOf(r)) return `<span class="om-ct-ok" title="${esc([r.addr_ok.by_name, hm(r.addr_ok.at)].filter(Boolean).join(' · '))}">주소 확인함</span>`;
        return addrNeed(r) ? '<span class="om-pill k-addrchk" title="누르면 이 줄 고치기 카드 · [도로명으로 바꾸기]·후보·이대로 둘게요">주소 확인 필요</span>' : '';
    }
    function cneedSync() {   // 표 머리 줄 「주소 확인 필요 n줄」(0 = 안 보임 · 누르면 그 줄들만 보기 ↔ 모두 보기)
        const b = $('om-cneed'); if (!b) return;
        const n = cashRows().filter(addrNeed).length;
        if (!n && OM.cneed) { OM.cneed = false; renderCash(); return; }
        b.hidden = !n; b.setAttribute('aria-pressed', OM.cneed ? 'true' : 'false');
        b.textContent = OM.cneed ? `주소 확인 필요 ${n}줄만 보는 중 · 모두 보기` : `주소 확인 필요 ${n}줄`;
    }
    // #1499(대표 12/21 「맞는 걸로 고쳐도 또 뜸」) 사람이 후보를 고르거나 [도로명으로 바꾸기]·건물명 넣기/빼기를 누른 결과 글 = 「이대로 둘게요」와 같은 길로 서버 addr_ok 에 남김
    //   (종전 = 화면 기억 ACACHE 에만 → 새로 고침·다른 직원 화면에서 다시 검색해 또 「주소 확인 필요」) · 저장된 줄이고 글이 저장값과 같으면 바로 · 아니면 [저장] 뒤(cardSave)
    //   그 뒤 손으로 한 글자라도 고치면 raw 가 달라 저절로 무효(addrOkOf) · 저장 안 하고 닫으면 안 남음 · 검색만 된 줄은 여기로 안 옴
    async function addrPick(c, r, ri, road) {
        if (!r || !road) return; r._addrOk = road;
        const o = c.orig[ri];
        if (c.mode === 'edit' && r.id != null && o && String(o.cells[8] || '').trim() === road && !addrOkOf(r) && await addrOkSave(r.id, road)) { r.addr_ok = { raw: road }; if (r._addrOk === road) r._addrOk = null; }   // 기다리는 사이 다른 단추로 바뀐 글은 지우지 않음(워커3 점검)
    }
    // 저장된 줄 = 바로 남김 · 아직 저장 안 된 줄(새 카드)·주소를 고친 줄 = 저장 뒤 남김(cardSave)
    async function addrOkSave(id, raw) {
        const res = await API.addrOk(id, { raw });
        if (!res.ok) { if (res.status !== 404) toast(errText(res, '「이대로 둘게요」를 남기지 못했어요 · 이 창에서만 기억해요')); return false; }
        const row = res.body && res.body.row, cur = (OM.list || []).find(x => String(x.id) === String(id));
        if (cur) cur.addr_ok = row && row.addr_ok ? row.addr_ok : { raw, at: new Date().toISOString(), by_name: '' };
        addrPaintTable(raw); return true;
    }
    function addrPaintTable(raw) {
        const box = $('om-ctw'); if (!box) return;
        addrFailNote(); cneedSync();
        box.querySelectorAll('tr[data-id]').forEach(tr => { const r = cashRows().find(x => String(x.id) === tr.dataset.id), ap = tr.querySelector('.om-ct-ap'); if (r && ap && String(r.cells[8] || '').trim() === raw) ap.innerHTML = addrPillOf(r); });
    }
    function markRow(ri) {   // 한 줄의 빨간 칸·이유를 다시 칠함(다시 그리지 않음 — 초점·자판 유지)
        const c = OM.card, r = c && c.rows[ri]; if (!r) return;
        fieldsOf(r).concat(r.kind === 'cash' ? CASH_FIELDS.filter(x => x.more) : []).forEach(f => {
            const id = fid(ri, f), wrap = $('om-card').querySelector(`[data-fwrap="${id}"]`); if (!wrap) return;
            const blank = !!(!r._new && f.need && !String(getV(r, f)).trim());
            wrap.classList.toggle('blank', blank);
            const inp = $(id); if (inp) { if (blank) inp.setAttribute('aria-invalid', 'true'); else inp.removeAttribute('aria-invalid'); }
            const w = $(id + '-w'); if (w && f.kind !== 'shipdate') w.textContent = blank ? fieldWhy(r, f) : '';
        });
    }
    async function onCard(e) {
        if (e.target.closest('[data-calb]')) { calChipClick(e); return; }   // #1166 카드 머리 [기록][끄기](폰 = 카드가 메모함 머리를 덮음)
        const ci = e.target.closest('input[data-omcal]'); if (ci && OM.card) { calOpen(ci); return; }   // #1161 발송일 칸 = 달력
        const sx = e.target.closest('[data-cact="sdclr"]'); if (sx && OM.card) { const n = sx.parentElement && sx.parentElement.querySelector('.om-sdn'); if (n) { calLog('× 비우기'); calNatApply(n, ''); } return; }   // #1166 폰 OS 날짜 칸 비우기
        const b = e.target.closest('[data-cact]'); if (!b || !OM.card) return;
        const a = b.dataset.cact, c = OM.card, ri = Number(b.dataset.ri), r = c.rows[ri];
        if (a === 'cancel') { cardClose(); return; }
        if (a === 'smgo' && r) { smGo(c, r, ri); return; }   // #1188 ⓑ
        if (a === 'smkeep') { const sv = $('om-card-save'); if (sv) sv.click(); return; }   // #1188 [이대로 저장] = 아래 저장 단추와 같은 길(종전 동작)
        if (a === 'keep') { c.confirm = false; renderConfirm(); return; }
        if (a === 'stopwait') { waitEnd(c, { state: 'fail', leftover: '', message: '기다리지 않기로 했어요 — 남은 글은 직접 채워 주세요(위 원문 참고)' }); return; }
        if (a === 'discard') { cardClose(true); return; }
        if (a === 'indon') { indToggle(c, b.checked); return; }   // #895
        if (a === 'morerows') { cardMore(); return; }   // #900 2-B
        if (a === 'jumpblank') { jumpBlank(); return; }
        if (a === 'svcrow' && r) { r.service = !!b.checked; r._svcTouched = true; c.dirty = true; renderCard(); return; }   // #900 1-C
        if (a === 'exprow' && r) { r.exp_site = !!b.checked; r._expTouched = true; c.dirty = true; renderCard(); const back = $('om-card').querySelector('input[data-cact="exprow"][data-ri="' + ri + '"]'); if (back) back.focus({ preventScroll: true }); return; }   // #1003
        if (a === 'indrow' && r) { r._indOff = !b.checked; if (r._indOff) r.service = false; indApply(c); renderCard(); const back = $('om-card').querySelector('input[data-cact="indrow"][data-ri="' + ri + '"]'); if (back) back.focus({ preventScroll: true }); return; }   // #900 1-H 줄마다 입력삭제 체크 · 다시 그림(그 줄 「서비스」 칸이 생기고 사라짐) · 끈 줄은 서비스도 끔
        if (a === 'h3pick') { (c.pick3 = c.pick3 || {})[b.dataset.k] = b.dataset.g; const go = b.closest('.om-pair').querySelector('[data-cact="h3yes"]'); if (go) go.disabled = false; return; }   // #895 ④
        if (a === 'h3yes') { const g = (c.pick3 || {})[b.dataset.k]; if (!g) return; (c.pair3 = c.pair3 || {})[b.dataset.k] = g; renderCard(); return; }
        if (a === 'h3no') { (c.pair3 = c.pair3 || {})[b.dataset.k] = 'no'; renderCard(); return; }
        if (a === 'h3undo') { if (c.pair3) delete c.pair3[b.dataset.k]; renderCard(); return; }
        if (a === 'pxopen') { pxOpen(c, b.dataset.k, b.dataset.show); return; }   // #934 추가 매칭
        if (a === 'normchk') { const x = c.norm; if (!x) return; if (b.checked) x.sel.add(b.dataset.v); else x.sel.delete(b.dataset.v); const sv = $('om-card-save'); if (sv) sv.innerHTML = saveLabel(blankN()); pxSumSync(); return; }   // #970
        if (a === 'pxclose') { const x = c.pairX && c.pairX[b.dataset.k]; if (x) x.open = false; renderCard(); return; }
        if (a === 'pxchk') { const x = pxState(c, b.dataset.k); if (b.checked) x.sel.add(b.dataset.v); else x.sel.delete(b.dataset.v); pxRefresh(c, b.dataset.k); const back = $('om-card').querySelector(`.om-pairx input[data-cact="pxchk"][data-v="${b.dataset.v}"]`); if (back) back.focus({ preventScroll: true }); return; }
        if (a === 'pxall') { const d = b.dataset.k, x = pxState(c, d), hit = pxFilter(pxCands(c, d), x.q); hit.forEach(r => { if (b.checked) x.sel.add(String(r.id)); else x.sel.delete(String(r.id)); }); pxRefresh(c, d); const back = $('om-card').querySelector(`.om-pairx[data-px="${d}"] input[data-cact="pxall"]`); if (back) back.focus({ preventScroll: true }); return; }   // #947
        if (a === 'pxgo') { const d = b.dataset.k, x = pxState(c, d), ids = pxSelIds(c, d); if (!ids.length) return; if (c.mode === 'edit') { pxRunNow(c, d); return; } x.picked = ids.map(Number); x.open = false; renderCard(); toast(`${ids.length}줄을 더 골랐어요 · 저장하면 입력삭제 ${x.key} 주소 줄로 바꿔요`); return; }
        if (a === 'pxsvc') { pxSvc(c, b); return; }   // #936
        if (a === 'pxdetach') { pxDetach(c, b); return; }   // #944
        if (a === 'pxrowopen') { pxRowOpen(c, b.dataset.v); return; }   // #1142
        if (a === 'ordchk' && r) { const e = r._ord && r._ord.by[b.dataset.o]; if (e) { e.on = !!b.checked; ordRefresh(ri); const back = $('om-card').querySelector(`input[data-cact="ordchk"][data-ri="${ri}"][data-o="${b.dataset.o}"]`); if (back) back.focus({ preventScroll: true }); } return; }   // #938
        if (a === 'ordmerge') { ordMerge(c, c.rows[0], b); return; }   // 고치기 카드 = 줄 하나(단추에 ri 없음)
        if (a === 'pxundo') { const x = c.pairX && c.pairX[b.dataset.k]; if (x) { x.picked = null; x.sel.clear(); } renderCard(); return; }
        if (a === 'pyopen') { load().then(() => { if (OM.card !== c) return; (c.pairY = c.pairY || { open: false, pick: null }).open = true; renderCard(); const f = $('om-card').querySelector('input[data-cact="pypick"]'); if (f) f.focus({ preventScroll: true }); }); return; }   // #934 ⑤ · #935 목록 1회 재조회 뒤 그림
        if (a === 'pyclose') { if (c.pairY) c.pairY.open = false; renderCard(); return; }
        if (a === 'pypick') { (c.pairY = c.pairY || { open: true, pick: null }).pick = b.dataset.k; const go = $('om-card').querySelector('[data-cact="pygo"]'); if (go) go.disabled = false; const sv = $('om-card-save'); if (sv && !c.wait) sv.innerHTML = saveLabel(blankN()); return; }   // #934-b 저장 단추 글
        if (a === 'pygo') { pyRun(c); return; }
        if (a === 'tocash' && r && c.mode === 'edit' && r.id != null && r.indiv && !r.service) {   // #935 풀린 주소 줄 · #944 붙은 주소 줄 → 현금 줄 · #1125(대표 11/11) 누르면 대기만(다시 누르면 취소) · [고친 대로 저장] 때 PUT to_cash(고친 칸 같이) · 닫으면 버림
            c.toCash = !c.toCash; renderCard(); const back = $('om-card').querySelector('[data-cact="tocash"]'); if (back) back.focus({ preventScroll: true }); const sv = $('om-card-save'); if (sv) sv.innerHTML = saveLabel(blankN());
            return;
        }
        if (a === 'file') { const fi = $('om-file'); if (fi) fi.click(); return; }
        if (a === 'chk' || a === 'chkall') {   // #900 1-H 체크 목록(① p1 = 카드 줄 번호 · ② p2·④ p3 = 메모함 줄 id)
            const g = b.dataset.g, k = b.dataset.k, box = b.closest('.om-pair'), vals = [...box.querySelectorAll('input[data-cact="chk"]')].map(x => x.dataset.v);
            const set = g === 'p1' ? (c.pair1 && c.pair1.sel) : chkSel(c, g, k, vals); if (!set) return;
            const put = (v, on) => { const x = g === 'p1' ? c.rows[Number(v)] : v; if (!x) return; if (on) set.add(x); else set.delete(x); };   // p1 = 그 순간 화면 줄 번호 → 줄 객체
            if (a === 'chkall') vals.forEach(v => put(v, b.checked)); else put(b.dataset.v, b.checked);
            renderCard(); const back = $('om-card').querySelector(`.om-pair input[data-cact="${a}"][data-g="${g}"][data-k="${k}"]${a === 'chk' ? `[data-v="${b.dataset.v}"]` : ''}`); if (back) back.focus({ preventScroll: true });
            return;
        }
        if (a === 'p1row') { const p1 = c.pair1; if (!p1 || !r) return; if (b.checked) p1.sel.add(r); else p1.sel.delete(r); const go = $('om-card').querySelector('[data-cact="p1go"]'); if (go) { go.disabled = !(p1.sel.size && p1.key); go.innerHTML = '주소 줄로 짝짓기' + (p1.sel.size ? ' <small>' + p1.sel.size + '줄</small>' : ''); } return; }   // #874
        if (a === 'p1key') { if (c.pair1) c.pair1.key = b.dataset.k; renderCard(); return; }
        if (a === 'p1go') { pair1Go(c); return; }
        if (a === 'p1no') { if (c.pair1) { c.pair1.hide = true; c.pair1.sel.clear(); } renderCard(); return; }
        if (a === 'p2yes' || a === 'p2no' || a === 'p2undo') { c.pair2 = c.pair2 || {}; if (a === 'p2undo') { delete c.pair2[b.dataset.k]; const s2 = chkGot(c, 'p2', b.dataset.k); if (s2) s2.clear(); } else c.pair2[b.dataset.k] = a === 'p2yes' ? 'yes' : 'no'; renderCard(); return; }
        if (a === 'reset') { if (c.pair1) c.pair1.sel.clear(); c.rows = clone(c.orig); c.dirty = false; if (c.ind && c.ind.on) indApply(c); renderCard(); lkAll(); toast('처음 정리한 값으로 돌렸어요'); return; }
        if (a === 'same') {   // #862 받는 분 연락처 → 구매자 연락처(이미 있으면 바꿔 넣음 · 처음 값은 칸 ↺)
            const v = String((r && r.cells[6]) || '').trim(), f = CASH_FIELDS.find(x => x.i === 10); if (!v || !f) return;
            setV(r, f, v); r._k10typed = true; const el = $(fid(ri, f)); if (el) el.value = getV(r, f); touched(ri, f); return;
        }
        if (a === 'undo1') {
            const f = fieldsOf(r).concat(CASH_FIELDS.filter(x => x.more), r.kind === 'cash' ? [OUTK_F] : []).find(x => fid(ri, x) === b.dataset.f); if (!f || !origOf(ri)) return;
            setV(r, f, getV(c.orig[ri], f)); if (f.kind === 'shipdate') { r.ship_date = c.orig[ri].ship_date; r._dateBad = false; }
            const el = $(fid(ri, f));
            if (f.kind === 'option') { renderCard(); }
            else if (f.kind === 'platform') renderCard();
            else if (el && f.kind === 'shipdate' && el.dataset.omnat) { calNatShow(el, r.ship_date); touched(ri, f); }   /* #1166 폰 OS 날짜 칸 */
            else if (el && f.kind === 'shipdate' && el.dataset.omcal) { if (CAL.inp === el) calClose(false); el.dataset.iso = r.ship_date || ''; el.value = r.ship_date ? mdw(r.ship_date) : ''; touched(ri, f); }   /* #1161 달력 칸 = 보이는 글 「11/16(월)」(스위치 켬) */   /* #1161 달력 칸 = 보이는 글 「11/16(월)」 */
            else if (el) { el.value = getV(r, f); touched(ri, f); }
            const back = $(fid(ri, f)); if (back) back.focus({ preventScroll: true });
            return;
        }
        if (a === 'step') { const n = Math.max(1, (parseInt(r.cells[5], 10) || 0) + Number(b.dataset.d)); const f = CASH_FIELDS.find(x => x.i === 5); setV(r, f, String(n)); const el = $(fid(ri, f)); if (el) { el.value = String(n); if (el.parentElement && el.parentElement.classList.contains('om-step')) el.parentElement.className = 'om-step' + qtyCls(n); } touched(ri, f); return; }
        if (a === 'plat' && (b.dataset.v === CASH_PLAT || r.kind === 'cash')) { toCashOrBack(ri, b.dataset.v); return; }   // #850-f 「현금」 = 현금 손님 칸으로 · 현금 줄에서 다른 판매처 = 메모 줄로 되돌림
        if (a === 'plat') { const f = LINE_FIELDS.find(x => x.k === 'plat'); setV(r, f, b.dataset.v); if (canLook(r.key) && (!r._lk || r._lk.key !== digits(r.key))) { lkRun(ri); return; } lkCheck(r); lkPaint(ri); return; }   // #850-c 받아 둔 결과로 거름(호출 0) · 번호가 바뀌었으면 다시 찾기
        if (a === 'opt') { optOpen(ri, b); return; }
        if (a === 'bxopt' && bxGet(r, b.dataset.x)) { optOpen(ri, b, { x: b.dataset.x || '', bi: Number(b.dataset.bi) }); return; }   // #1026 박스 품목
        if (a === 'tail' && r && r.kind === 'cash') {   // #856 사이즈 고르기(누른 것 다시 누르면 그대로 · 「없음」 = 꼬리 뗌)
            const f = CASH_FIELDS.find(x => x.i === 4); setV(r, f, withOptTail(r.cells[4], b.dataset.v || '')); touched(ri, f);
            b.parentNode.querySelectorAll('.om-seg-b').forEach(x => x.setAttribute('aria-checked', x === b ? 'true' : 'false'));
            return;
        }
        if (a === 'add') {   // #850-c 새 빈 줄 = 손대기 전엔 빨간 글·빈칸 셈 없음 · 그 줄 번호 칸에 초점
            const nr = blankRow(b.dataset.k); nr._new = true; c.rows.push(nr); c.orig.push(clone(nr)); renderCard();
            const ri2 = c.rows.length - 1, f = $(nr.kind === 'cash' ? `om-f-${ri2}-c6` : `om-f-${ri2}-key`);
            if (f) { f.scrollIntoView({ block: 'center' }); f.focus({ preventScroll: true }); }
            return;
        }
        if (a === 'droprow') { if (c.pair1 && r) c.pair1.sel.delete(r); c.rows.splice(ri, 1); c.orig.splice(ri, 1); c.dirty = true; renderCard(); return; }
        if (a === 'copy') { const t = ($('om-ask-t') || {}).textContent || ''; try { await navigator.clipboard.writeText(t); toast('복사했어요'); } catch (er) { toast('복사하지 못했어요 · 글을 길게 눌러 복사해 주세요'); } return; }
        if (a === 'toreply') { const t = ($('om-ask-t') || {}).textContent || ''; const ok = window.AkmAoDesk && typeof window.AkmAoDesk.smsPutReply === 'function' && window.AkmAoDesk.smsPutReply(c.from.threadId, t); toast(ok ? '답 칸에 넣었어요 · 보내기는 직접' : '문자 답 칸을 못 찾았어요 · [복사]로 넣어 주세요'); return; }
        if (a === 'tobuyer') {   // #867 번호 칸 = 그 주문 구매자 번호(누를 때만 · 치는 중엔 안 바꿈) + 같은 카드 현금 주소 줄 K·B 가 옛 번호면 같이 → 다시 찾기
            const nb = r && indivRecv(r) ? indivBuyer(r) : ''; if (!nb) return;
            const old = digits(r.key), kf = LINE_FIELDS.find(x => x.k === 'key'), nv = telShow(nb);
            setV(r, kf, nv); r.checked = null; r._lk = null;
            let moved = 0;
            if (c.mode !== 'edit') c.rows.forEach(x => { if (x.kind !== 'cash' || !x.indiv) return; [10, 1].forEach(i => { if (digits(x.cells[i]) === old) { x.cells[i] = nv; moved++; } }); });
            renderCard(); touched(ri, kf); clearTimeout(r._lkT); lkRun(ri);
            const k = $('om-f-' + ri + '-key'); if (k) k.focus({ preventScroll: true });
            toast('구매자 번호로 바꿨어요' + (moved ? ' · 현금 주소 줄 번호도 같이' : c.mode === 'edit' ? ' · 저장하면 짝 주소 줄 번호도 같이 바뀌어요' : '') + ' · 다시 찾는 중'); return;
        }
        if (a === 'save') return cardSave(b);
        // #1021 박스별 카드
        if (a === 'cefix' && r && c.smFrom && !(r._xo && r._xo[b.dataset.o] && r._xo[b.dataset.o].bx) && smMis(r, b.dataset.o)) { (c.smFrom.st = c.smFrom.st || {})[b.dataset.o] = 'mis'; toast('이 주문엔 박스 수가 다른 박스별 줄이 저장돼 있어요 · 메모함 목록에서 그 줄을 열어 고쳐 주세요'); boxRefresh(ri); return; }   // #1188 옛 박스별 값을 빈칸으로 덮는 저장 막기(이 길에서만)
        if (a === 'cefix' && r) { const xo = r._xo && r._xo[b.dataset.o]; if (!(xo && xo.bx) && !ceFix(r, b.dataset.o)) { toast('이 주문은 여기서 못 고쳐요(여러 줄 주문)'); return; } smFill(r, b.dataset.o); /* #1188 */ boxRefresh(ri); const f0 = $('om-card').querySelector(`#om-ce-${ri} [data-x="${b.dataset.o}"][data-cact="cedate"]`); if (f0) { f0.scrollIntoView({ block: 'nearest' }); f0.focus({ preventScroll: true }); } return; }   // #1027
        if (a === 'boxcard' && r && b.dataset.x) { if (!boxOpenX(r, b.dataset.o)) { toast('이 주문은 박스별로 못 나눠요(1박스·여러 줄 주문)'); return; } boxRefresh(ri); const f0 = $('om-card').querySelector(`#om-xbox-${ri} [data-x="${b.dataset.o}"]`); if (f0) { f0.scrollIntoView({ block: 'nearest' }); f0.focus({ preventScroll: true }); } return; }
        if (a === 'xot' && r) { const xo = xoOf(r, b.dataset.o, 'size', 1); xo.v = b.dataset.v; b.parentNode.querySelectorAll('.om-seg-b').forEach(y => y.setAttribute('aria-checked', y === b ? 'true' : 'false')); return; }   // #1025 1박스 귤 주문 사이즈
        if (a === 'boxcard' && r) { if (!boxOpen(r, b.dataset.o)) { toast('이 주문은 박스별로 못 나눠요(1박스·여러 줄 주문)'); return; } r._bxOff = false; boxRefresh(ri); const f0 = $('om-card').querySelector(`#om-box-${ri} .om-boxrow input, #om-box-${ri} .om-seg-b`); if (f0) { f0.scrollIntoView({ block: 'nearest' }); f0.focus({ preventScroll: true }); } return; }
        if (a === 'bxt' && bxGet(r, b.dataset.x)) { const bq = bxGet(r, b.dataset.x), bi = Number(b.dataset.bi); if (bq.arr[bi]) { bq.arr[bi].t = b.dataset.v; boxRefresh(ri); const back = $('om-card').querySelector(`[data-cact="bxt"][data-ri="${ri}"]${b.dataset.x ? `[data-x="${b.dataset.x}"]` : ':not([data-x])'}[data-bi="${bi}"][data-v="${b.dataset.v}"]`); if (back) back.focus({ preventScroll: true }); } return; }
        if (a === 'bxs' && bxGet(r, b.dataset.x)) { const bq = bxGet(r, b.dataset.x), bi = Number(b.dataset.bi); if (bq.arr[bi]) { bq.arr[bi].s = b.checked ? '1' : ''; const fs = b.closest('.om-boxrow'); if (fs) fs.classList.toggle('off', !!b.checked); } return; }
        if (a === 'bxsame' && bxGet(r, b.dataset.x)) { const bq = bxGet(r, b.dataset.x), b0 = bq.arr[0]; bq.arr = bq.arr.map((x, i) => i ? Object.assign({}, b0) : x); boxRefresh(ri); toast(`박스 ${bq.arr.length}개 전부 박스 1과 같게 했어요`); return; }
        if (a === 'bxclose' && r && b.dataset.x) { if (r._xo && r._xo[b.dataset.x]) r._xo[b.dataset.x].bx = null; boxRefresh(ri); return; }
        if (a === 'bxclose' && r) { r._bx = null; r._bxOff = true; if (isBoxRow(r) && Array.isArray(r.boxes)) toast('저장된 박스별 값은 그대로예요 · 지우려면 이 줄을 지우고 다시 넣어 주세요'); boxRefresh(ri); return; }
        if (a === 'bxsave') { const sv = $('om-card-save'); if (sv) return cardSave(sv); return; }
        if (a === 'addrset' || a === 'addrkeep') {   // #850-g 도로명 고르기 · 적은 그대로
            const A = r && r._addr; if (!A) return; const f = CASH_FIELDS.find(x => x.i === 8);
            if (a === 'addrkeep') {   // #880 표에서도 「주소 확인 필요」 안 띄움 · #880-b 서버에 남김(저장된 줄이고 주소를 안 고쳤으면 바로 · 아니면 저장 뒤)
                A.kept = true; addrPaint(ri);
                if (A.raw) {
                    AKEPT.add(A.raw); r._addrOk = A.raw; addrPaintTable(A.raw);
                    const o = c.orig[ri], same = c.mode === 'edit' && r.id != null && o && String(o.cells[8] || '').trim() === A.raw;
                    if (same && await addrOkSave(r.id, A.raw)) { r.addr_ok = { raw: A.raw }; r._addrOk = null; if (OM.card === c && !c.dirty && aseqGo(c)) { cardClose(true); aseqNext(); } }   // #880-b 이어서 확인 = 남긴 뒤 다음 줄(고친 칸 있으면 [저장] 기다림)
                }
                return;
            }
            const cand = b.dataset.v === 'one' ? null : (A.cands[Number(b.dataset.v)] || {}), road = cand ? cand.road : A.road; if (!road) return;
            const bd = cand ? cand.bdi : A.bd;   // #1248 고른 도로명의 건물 정보도 같이 기억(넣기·빼기 단추가 남게)
            setV(r, f, road); const el = $(fid(ri, f)); if (el) el.value = road;
            acPut(road, { raw: road, state: 'one', road, detail: A.detail, bd });   // #880 바꾼 도로명 = 확인됨으로 기억(다시 안 물음)
            clearTimeout(r._addrT); r._addr = { state: 'one', raw: road, road, detail: A.detail, bd }; touched(ri, f); clearTimeout(r._addrT); addrPaint(ri); await addrPick(c, r, ri, road); return;
        }
        if (a === 'addrbd') {   // #1248 도로명 건물 이름 넣기 ↔ 빼기(쉼표 뒤 · 손님 상세 앞 · 손님 상세는 그대로 · 저장은 종전 [저장])
            const A = r && r._addr, B = A && A.bd, n = B && B.names[Number(b.dataset.v)]; if (!n) return; const f = CASH_FIELDS.find(x => x.i === 8);
            const d = String(A.detail || '').replace(/^[,\s]+/, '').trim(), ins = B.p1 + ', ' + n + (d ? ' ' + d : ''), plain = B.p1 + (d ? ', ' + d : '');
            const road = String(r.cells[8] || '').trim() === ins ? plain : ins;
            setV(r, f, road); const el = $(fid(ri, f)); if (el) el.value = road;
            acPut(road, { raw: road, state: 'one', road, detail: A.detail, bd: B });
            clearTimeout(r._addrT); r._addr = { state: 'one', raw: road, road, detail: A.detail, bd: B }; touched(ri, f); clearTimeout(r._addrT); addrPaint(ri); await addrPick(c, r, ri, road); return;
        }
        if (a === 'ceaskswap' || a === 'ceasksep' || a === 'ceaskx') {   // #1290 ② 바꾸기 = 그 줄 PUT · 따로 넣기 = 종전(새 줄) · 닫기 = 판만 닫힘([저장]을 다시 누르면 다시 물음)
            const q = c.ceAsk; if (!q) return; c.ceAsk = null; renderConfirm();
            if (a === 'ceaskx') return;
            c._ceAskDone = true; c._ceSwap = a === 'ceaskswap' ? q.id : null; c._ceAskD = q.d;
            const sv = $('om-card-save'); if (sv) return cardSave(sv);
            return;
        }
        if (a === 'dupswap' || a === 'dupkeep') {   // #850-f 바꾸기 = 옛 줄 지우고 새 것 · 취소 = 카드 그대로(고치거나 그 줄 빼고 다시 저장)
            const q = c.dupAsk; if (!q) return; c.dupAsk = null;
            if (a === 'dupkeep') { renderConfirm(); return; }
            c.dupOk = { rows: q.rows, same: q.same, drop: [...new Set(q.diff.flatMap(x => x.olds.map(o => o.id)).filter(id => id != null))] };
            renderConfirm(); const sv = $('om-card-save'); if (sv) return cardSave(sv);
            return;
        }
    }
    // ── #850-f 같은 번호(숫자)에 같은 종류(사이즈·날짜·보내는이·입력삭제) 열린 줄이 이미 있으면 — 같으면 안 넣음 · 다르면 바꿀지 묻기(화면 판정 · 서버 무변경)
    const DUP_KINDS = [['box', '박스별', n => /^박스별/.test(n)], ['size', '사이즈', n => !/^박스별/.test(n) && /사이즈|(?:^|[\s,·])\d?\s*[SMLsml](?=$|[\s,·])/.test(n)], ['date', '날짜', (n, r) => !!r.ship_date || /\d+\s*일\s*(?:발송|출고|보내)/.test(n)], ['sender', '보내는이', n => /보내는\s*(?:이|분|사람)|드림/.test(n)], ['indiv', '입력삭제', n => INDIV_RE.test(n)]];
    const dupKinds = r => r.kind !== 'line' || isShipRow(r) ? [] : DUP_KINDS.filter(k => k[2](String(r.note || ''), r));
    const dupSame = (a, b) => String(a.note || '').replace(/\s+/g, '').toLowerCase() === String(b.note || '').replace(/\s+/g, '').toLowerCase() && (a.ship_date || '') === (b.ship_date || '');
    async function dupCheck(rows) {
        const res = await API.list('open'); if (!res.ok) return null;   // 못 읽으면 확인 없이 종전대로 저장
        const open = []; (Array.isArray(res.body && res.body.entries) ? res.body.entries : []).forEach(e => (Array.isArray(e.rows) ? e.rows : []).forEach(x => { const o = normRow(x, e); if (o && o.kind === 'line' && o.state === 'open') open.push(o); }));
        const same = new Set(), diff = [];
        rows.forEach((r, i) => {
            const d = digits(r.key), ks = dupKinds(r); if (!ks.length || d.length < 8) return;
            const hit = open.filter(o => digits(o.key) === d && dupKinds(o).some(k => ks.some(k2 => k2[0] === k[0])));
            if (!hit.length) return;
            if (hit.some(o => dupSame(o, r))) { same.add(i); return; }
            diff.push({ i, olds: hit, kind: ks.filter(k => hit.some(o => dupKinds(o).some(k2 => k2[0] === k[0])))[0][1] });
        });
        return { same, diff };
    }
    async function cardSave(btn) {
        const c = OM.card; if (!c || btn.disabled || c.wait) return;
        { const gb = gwaBadIn(); if (gb) { toast('과수를 다시 확인해 주세요 · 예) 15 또는 16~18'); gb.focus(); return; } }   // #1336 읽지 못한 과수 글(「16~」·「18~16」)을 과수 없이 저장하지 않음
        c._saving = true;   // #935 저장 중 = 재조회 끝나도 카드 다시 안 그림(단추가 되살아나 이중 저장·못 본 줄 체크 막기 · 실패 분기에서 false)
        let rows = c.rows.filter(r => !r._new);   // #850-c 더하고 손대지 않은 빈 줄은 그냥 버림
        if (c.cedit) {   // #1027 고객정보수정 = 바꾼 주문마다 ⓐ 날짜 줄 · ⓑ 박스별 줄 · 같은 번호·같은 주문 열린 줄이 있으면 그 줄 PUT · 없으면 한 묶음 POST
            const act = document.activeElement; if (act && act.dataset && act.dataset.cact === 'cedate' && !act.dataset.omcal && !act.dataset.omnat) ceDateCommit(act);
            const ce = c.rows.find(r => r._ce), out = ce ? ceRows(ce) : [];
            if (!out.length) { c._saving = false; toast('바꾼 것이 없어요 · 저장하지 않았어요'); return; }
            const keep0 = btn.innerHTML; btn.disabled = true; btn.textContent = '저장하는 중…';
            const open0 = (OM.list || []).filter(o => o.kind === 'line' && o.state === 'open' && o.checked && o.id != null);
            const dNote = o => /^\d{1,2}\/\d{1,2}\s*발송$/.test(String(o.note || '').trim());   // #1276 점검 ③ 날짜 줄 = 「M/D 발송」 꼴만(「개별발송」 등 다른 줄은 PUT·비우기 대상 아님)
            const same = x => open0.find(o => digits(o.key) === digits(x.key) && String(o.checked.pno || '') === String(x.checked.pno) && (x._ceK === 'box' ? isBoxRow(o) : !isBoxRow(o) && dNote(o)));
            let nPut = 0, bad = null; const posts = [], putIds = new Set();
            // #1286 ③(대표 11/24 줄 1129 → 1131) 줄 카드 [배송메세지로 넣기]로 온 판 = 배송메세지가 든 첫 박스별 줄을 새로 만들지 않고 그 옛 보통 줄(F.id)에 고쳐 씀(같은 줄 · 같은 자리 · 손으로 지울 줄 0)
            //   옛 줄 = 아직 열린 보통 줄(기사님 글 줄 · 박스별·날짜·입력삭제 줄 아님 · 발주에 넣은 표식 used_on 없음)일 때만 · 그 주문에 이미 박스별 줄이 있으면(same) 그 줄 PUT + 옛 줄 「비운 것」(종전)
            //   점검 3(#1188) 유지 = 넘긴 글이 실려 갔을 때만(smCarried) · 옛 줄 PUT 이 실패하면(다른 사람이 지움·409 등) 그 줄은 종전대로 새 줄 POST(저장이 먼저 · 막히는 길 0)
            //   #1290 ①(대표 11/25 「권하는 쪽」) 줄을 눌러 들어온 저장 = 글이 달라도 그 옛 줄을 바꿈(점검 3 「실렸을 때만」 풂) · 옛 메모를 남기고 하나 더 = [넣기]·[고객정보수정] 새로 넣기로만
            //   그대로 둔 조건 = 열린 줄·used_on 없음(이미 발주에 쓴 줄은 안 바꿈 → 종전 길)·기사님 글 줄(isDoorRow) · PUT 실패 → 새 줄 POST(종전 안전길)
            //   #1290 ② [고객정보수정] 새로 넣기 + 같은 번호 열린 기사님 글 줄 1개 = 「바꾸기」를 고르면 그 줄 id 로 같은 길(c._ceSwap)
            const smHasM = x => x && x._ceK === 'box' && (x.boxes || []).some(b => b && !b.s && String(b.m || '').trim());
            if (c._ceAskD != null && c._ceAskD !== digits(ce.key)) { c._ceAskDone = false; c._ceSwap = null; c._ceAskD = null; }   // #1290 점검 b 고른 뒤 번호를 바꿈 = 고른 것 무효(다른 손님 줄을 덮지 않게)
            if (!c.smFrom && !c._ceAskDone && out.some(smHasM)) {   // #1290 점검 A 배송메세지가 실제로 실릴 때만 묻기(주소·받는 분만 고친 저장 = 옛 기사님 글 줄 무접촉)
                const ceD = digits(ce.key), pl = new Set(out.map(x => String(x.plat || '')).filter(Boolean));
                const dr = (OM.list || []).filter(o => o.id != null && o.state === 'open' && !o.used_on && isDoorRow(o) && !/보내는\s*(?:이|분|사람)|드림/.test(String(o.note || '')) && digits(o.key) === ceD && (!o.plat || !pl.size || pl.has(String(o.plat))));
                if (dr.length === 1) { c.ceAsk = { id: dr[0].id, note: smText(dr[0]), d: ceD }; c._saving = false; btn.disabled = false; btn.innerHTML = keep0; renderCeAsk(); return; }   // 2줄 이상 = 애매 → 묻지 않고 종전(따로 넣기)
            }
            const F0 = c.smFrom || (c._ceSwap != null ? { id: c._ceSwap, text: '' } : null), smOld0 = smOldRow(F0), smOld = smOld0 && c._ceSwap != null && !c.smFrom && digits(smOld0.key) !== digits(ce.key) ? null : smOld0;   // #1290 점검 b 쓰는 순간 그 줄 번호 = 지금 번호인지 한 번 더
            let smInto = null, smFail = false;
            const smPick = smOld ? (out.find(x => !same(x) && smHasM(x)) || null) : null;   // #1290 점검 A 배송메세지가 든 박스별 줄만(없으면 옛 줄 무접촉 · PUT 은 「비운 것」에 안 남아 덮으면 되살릴 길 없음)
            for (const x of out) { const o = same(x); if (!o && smOld && !smInto && x === smPick) { const res = await API.update(smOld.id, { key: x.key, note: x.note, plat: x.plat, ship_date: x.ship_date || null, checked: x.checked, boxes: x.boxes }); if (res.ok) { smInto = x; putIds.add(smOld.id); } else { smFail = true; posts.push(x); } continue; } if (o) { putIds.add(o.id); const res = await API.update(o.id, Object.assign({ key: x.key, note: x.note, plat: x.plat, ship_date: x.ship_date || null, checked: x.checked }, x._ceK === 'box' ? { boxes: x.boxes } : {})); if (res.ok) nPut++; else bad = res; } else posts.push(x); }
            if (!bad && posts.length) { const res = await API.save({ raw: '', tags: [], source: 'manual', rows: posts.map(outRow) }); if (!res.ok) bad = res; }
            if (OM.card !== c) return;
            if (bad) { c._saving = false; btn.disabled = false; btn.innerHTML = keep0; toast(errText(bad, '저장하지 못했어요 · 다시 눌러 주세요')); return; }
            let staleMsg = '';
            {   // #1276 날짜 담은 번호 키 줄(박스별 줄 · 주문 1건 날짜 줄)을 저장했으면 = 같은 주문의 옛 날짜 줄은 「비운 것」으로(되살리기 가능) · 남기면 옛 날짜에 그 주문이 따로 풀림
                //   옛 날짜 줄 = ⓐ 주문번호 키 「M/D 발송」(#1276 전 저장분) · 점검 ② 같은 번호 키·같은 pno 「M/D 발송」 줄(날짜만 먼저 저장 → 값+날짜로 다시) · 이번에 PUT 한 줄은 뺌
                const stale = [...new Set(out.filter(x => (x._ceK === 'box' || x._ceK === 'tdate') && x.ship_date).flatMap(x => open0.filter(o => !putIds.has(o.id) && !isBoxRow(o) && dNote(o) && ((digits(o.key) === digits(x.checked.pno) && String(o.checked.pno || x.checked.pno) === String(x.checked.pno)) || (digits(o.key) === digits(x.key) && String(o.checked.pno || '') === String(x.checked.pno)))).map(o => o.id)))];
                let nFail = 0; for (const id of stale) { const y = await API.remove(id); if (!y || !y.ok) nFail++; }
                if (nFail) staleMsg = ` · 옛 날짜 줄 ${nFail}개는 못 지웠어요 — 목록에서 직접 지워 주세요`;   // 점검 ④
            }
            { const te0 = $('om-tp-tel'); if (te0) te0.value = ''; OM.tpLast = null; OM.tpSaved = null; }   // #1168 저장 뒤 꼬리표 번호 칸 비움(다음 손님 번호를 지우고 넣지 않게)
            const F = F0, smOk = !!(F && out.some(x => smCarried(F, x))); let smMsg = '';   /* #1286 ③ 넘긴 글이 실려 저장됐을 때(종전 = 글자 그대로만 → 「배송메세지수정」 머리말을 지우면 옛 줄이 남음 · 11/24 줄 1129 · 이제 머리말·빈칸·문장부호 무시) */   // #1188 줄 카드에서 넘어온 글이 배송메세지로 저장됨 = 옛 보통 줄을 「비운 것」으로(되살리기 가능 · 박스별 줄 저장이 된 뒤에만)
            if (smInto) smMsg = c._ceSwap != null ? ' · 이 번호 옛 메모 줄을 이 내용으로 바꿨어요(새 줄 없음)' : ' · 옛 보통 줄을 이 내용으로 바꿨어요(새 줄 없음)';   // #1286 ③ 같은 줄을 고쳐 씀 = 지울 것 없음(nPut 에 안 셈)
            else if (smFail) smMsg = ' · 옛 메모 줄이 방금 바뀌어 그대로 두고 새 줄로 넣었어요 · 필요 없으면 목록에서 지워 주세요';   // #1290 옛 줄 PUT 실패(409 등) = 새 줄 POST · 남이 방금 고친 옛 줄은 지우지 않음
            else if (smOld) { if (out.some(smHasM)) { const y = await API.remove(smOld.id); smMsg = y && y.ok ? ' · 옛 보통 줄은 지웠어요(이미 있던 박스별 줄에 넣음 · 「비운 것」에서 되살릴 수 있어요)' : ' · 옛 보통 줄은 못 지웠어요 — 목록에서 직접 지워 주세요'; } else smMsg = ' · 배송메세지를 안 넣어 옛 보통 줄은 그대로 뒀어요'; }   // #1290 ① 그 주문에 박스별 줄이 이미 있음(그 줄 PUT) = 옛 줄은 「비운 것」(글이 달라도)
            else if (c._ceSwap != null) smMsg = ' · 그 메모 줄은 이미 없어졌거나 바뀌어 새 줄로 넣었어요';   // #1290 점검 d [바꾸기] 뒤 그 줄이 사라짐(다른 사람이 지움·발주에 씀)
            else if (F && F.id != null && !smOk && out.some(smHasM)) smMsg = ' · 옛 보통 줄은 글이 달라 남겨 뒀어요 · 필요 없으면 목록에서 지워 주세요';   // #1188 점검 3 = 전혀 다른 글로 저장하면 옛 글을 지우지 않음
            else if (smOk && F.id != null) { const y = await API.remove(F.id); smMsg = y && y.ok ? ' · 옛 보통 줄은 지웠어요(「비운 것」에서 되살릴 수 있어요)' : ' · 옛 보통 줄은 못 지웠어요 — 목록에서 직접 지워 주세요'; }
            if (smOk && F.clearRaw) { const raw = $('om-raw'); if (raw) { OM.telLn = null; raw.value = ''; OM.raw = ''; OM.tags.clear(); OM.smsSrc = null; syncTags(); inState(); } }
            if (OM.card === c) cardClose(true); toast(`주문 ${new Set(out.map(x => x.checked.pno)).size}건 고친 것을 저장했어요${nPut ? ` · 이미 있던 줄 ${nPut}개는 고쳐 저장` : ''}${smMsg}${staleMsg}`, smMsg || staleMsg ? 6000 : undefined); load(); if (F && F.rest && F.rest.length && !OM.card) smOpen(F.rest); return;
        }
        const smQ = c.mode !== 'edit' ? rows.filter(r => r.kind === 'line' && r._smGo && isDoorRow(r)) : [];   // #1188 여러 줄 카드에서 [배송메세지로 넣기]를 눌러 둔 줄 = 종전대로 보통 줄로 먼저 저장 → 저장된 줄 id 로 고객정보수정 판을 이어 띄움(판을 닫아도 보통 줄은 남음 · 박스별 줄 저장 뒤에만 옛 줄 지움)
        const smNext = (saved, sent) => { if (!smQ.length || OM.card) return; smOpen(smQ.map(r => { const i = sent ? sent.indexOf(r) : -1; let id = i >= 0 && saved && saved[i] && saved[i].id != null ? saved[i].id : null; if (id == null) { const o = (OM.list || []).find(x => x.kind === 'line' && x.state === 'open' && x.id != null && digits(x.key) === digits(r.key) && smText(x) === smText(r) && isDoorRow(x)); if (o) id = o.id; } return { tel: r.key, text: smText(r), id }; }).filter(x => x.id != null)); };   /* 저장된 줄을 못 찾은 글은 넘기지 않음(글이 어디에도 없게 되는 길 없음) */
        { const bi = rows.findIndex(r => szBlock(r)); if (bi >= 0) { c._saving = false; toast(szBlock(rows[bi])); cardReveal(c, c.rows.indexOf(rows[bi])); return; } }   // #1061-b 카드 [저장]·[고친 대로 저장] 길도 같은 판정
        { const fx = rows.map(r => [r, szRecvFix(r)]).filter(z => z[1] && z[1].k !== 'multi'); fx.forEach(z => szRecvApply(z[0], z[1])); if (fx.length) toast(fx.map(z => z[1].k === 'buyer' ? '구매자 번호 ' + z[1].key + '로 저장해요' : '선물하기 = 주문번호 ' + z[1].key + '로 저장해요').join(' · ')); }   // #1061-b ③ 받는 분 번호 사이즈·과수 줄 = 저장 때 같은 변환
        { const bxr = rows.filter(r => r.kind === 'line' && r._bx).map(boxApply); if (bxr.includes('none')) toast('박스마다 다른 것이 없어 사이즈 줄로 저장해요'); if (bxr.includes('box')) c.dupOk = c.dupOk || null; }   // #1021 열린 박스별 판 = 저장 단추가 같이 실행(메모리 feedback-save-button-does-pending-action)
        const xHas = x => (OM.list || []).some(o => o.kind === 'line' && o.state === 'open' && o.id !== (rows[0] && rows[0].id) && digits(o.key) === digits(x.key) && o.checked && x.checked && String(o.checked.pno || '') === String(x.checked.pno || ''));   // #1025-b 같은 번호·같은 주문 줄이 이미 열려 있으면 다시 안 넣음(고치기 두 번 저장 중복)
        const xExtra = c.mode === 'edit' && rows[0] && rows[0].kind === 'line' ? xoRows(rows[0]).filter(x => !xHas(x)) : [];   // #1025 고치기 = 이 줄 PUT 뒤 다른 품목 주문 줄은 새로 POST
        if (c.mode !== 'edit') rows = rows.flatMap(r => r.kind === 'line' ? [r].concat(xoRows(r)) : [r]);   // #1025 다른 품목 주문 과수·사이즈 = 같은 묶음 두 번째 줄
        if (c.mode !== 'edit') rows = expandOrders(rows);   // #938 주문별 발송일이 다르면 주문번호 줄들로
        if (c.pair1 && c.pair1.seen && !indKeyOk(c)) c.rows.forEach(r => { if (r.kind === 'cash') r._noIndiv = c.pair1.seen.has(r) && !c.pair1.sel.has(r) && !r.indiv; });   // #900 1-H ① 묻기에서 체크를 끈 줄 = 같은 묶음에 그 번호 입력삭제 줄이 있어도 서버 markIndiv 가 짝짓지 않게(no_indiv)
        if (!rows.length) { c._saving = false; cardClose(true); return; }
        if (c.ind && c.ind.on && !indKeyOk(c)) { c._saving = false; /* #1186 저장이 막혀 돌아갈 때 저장 중 표시를 푼다(안 풀면 판의 줄이 안 눌림) */ toast('주문자(구매자) 번호를 넣거나 「입력삭제 주소예요」를 꺼 주세요'); const k = $('om-ind-key'); if (k) { k.scrollIntoView({ block: 'center' }); k.focus({ preventScroll: true }); } return; }   // #895
        if (indivPendAt() >= 0) { c._saving = false; toast('번호 확인 중이에요 · 잠시 뒤 다시 눌러 주세요'); return; }   // #867 손질 ①
        const bad = indivBadAt();   // #867 입력삭제 줄이 받는 분 번호 = 저장 안 함(저장 안 되면 [메모함 적용하기]에도 안 들어감)
        if (bad >= 0) {
            c._saving = false;
            toast('입력삭제는 구매자 번호로 넣어야 송장이 붙어요 · 구매자 번호로 바꾼 뒤 저장해 주세요');
            cardReveal(c, bad); const rc = $('om-card').querySelectorAll('.om-rowcard')[bad], t = rc && (rc.querySelector('.om-lk-fix') || rc.querySelector('#om-f-' + bad + '-key'));
            if (t) { t.scrollIntoView({ block: 'center' }); t.focus({ preventScroll: true }); }
            return;
        }
        {   // #1286 ①(대표 11/24 줄 1129 = 번호를 틀리게 넣어도 저장 때 아무 말 없음) 이 번호 발송 전 주문 0건인 메모 줄 = [저장] 한 번 막고 알림 · 같은 번호로 한 번 더 누르면 저장(막지는 않음)
            //   대상 = 목록 배지 「확인필요(발송 전 주문 없음)」 와 같은 줄(메모 줄 · 박스별 줄 아님 · 찾을 수 있는 번호 · 판매처 거름) · 현금 줄 X · 고치기 카드는 번호·판매처를 바꿨을 때만(발송된 옛 줄을 다시 열 때 오경보 X)
            const tgt = (r, i) => !r._new && r.kind === 'line' && !isBoxRow(r) && !lkCp(r) && canLook(r.key) && (c.mode !== 'edit' || digits(r.key) !== digits((c.orig[i] || {}).key) || String(r.plat || '') !== String((c.orig[i] || {}).plat || ''));
            const late = c.rows.map((r, i) => i).filter(i => tgt(c.rows[i], i) && (!c.rows[i]._lk || c.rows[i]._lk.key !== digits(c.rows[i].key)));   // 번호를 막 고쳐 아직 찾기 전(0.7초 틈) = 지금 찾기 시작 · 이번 누름은 「확인 중」(다음 누름부터 아래 20초 상한 안에서 판정)
            if (late.length) { late.forEach(i => { clearTimeout(c.rows[i]._lkT); lkRun(i); }); c._saving = false; toast('주문 확인 중이에요 · 잠시 뒤 다시 눌러 주세요'); return; }
            const pend = c.rows.findIndex((r, i) => tgt(r, i) && lkHold(r._lk));   // 점검 4) 찾기 20초 넘게 안 끝나면 안 막음(저장이 먼저)
            if (pend >= 0) { c._saving = false; toast('주문 확인 중이에요 · 잠시 뒤 다시 눌러 주세요'); return; }
            const noOrd = c.rows.map((r, i) => [r, i]).filter(([r, i]) => tgt(r, i) && r._lk && r._lk.state === 'done' && r._lk.key === digits(r.key) && lkKind(r) === 'none');
            const sig = noOrd.map(([r]) => digits(r.key) + '|' + (r.plat || '')).join(',');
            if (noOrd.length && c._noOrdOk !== sig) {
                c._noOrdOk = sig; c._saving = false;
                const [r0, i0] = noOrd[0];
                toast(`발송 전 주문에서 이 번호를 못 찾았어요(${telShow(r0.key)}${noOrd.length > 1 ? ` 외 ${noOrd.length - 1}줄` : ''}) · 번호를 다시 확인해 주세요 · 맞으면 [저장]을 한 번 더 눌러 주세요`, 8000);
                cardReveal(c, i0); const p0 = $('om-card') && $('om-card').querySelector('#om-lk-' + i0); if (p0) p0.scrollIntoView({ block: 'center' });
                return;
            }
        }
        btn.disabled = true; const keep = btn.innerHTML; btn.textContent = '저장하는 중…';
        let drop = [], skipped = 0;
        if (c.mode !== 'edit') {
            if (!c.dupOk) {
                const d = await dupCheck(rows);
                if (OM.card !== c) return;
                if (d && d.diff.length) { c.dupAsk = { diff: d.diff, same: [...d.same], rows }; c._saving = false; btn.disabled = false; btn.innerHTML = keep; renderDup(); return; }
                if (d && d.same.size) { skipped = d.same.size; dupPairMark(rows, d.same); rows = rows.filter((r, i) => !d.same.has(i)); }
            } else { skipped = c.dupOk.same.length; dupPairMark(c.dupOk.rows, new Set(c.dupOk.same)); rows = c.dupOk.rows.filter((r, i) => !c.dupOk.same.includes(i)); drop = c.dupOk.drop; }
            if (!rows.length) { cardClose(true); inNote(`이미 같은 줄이 있어요 · 저장하지 않았어요`, 'warn'); if (c.pair2 || c.pair3 || c.pairX) { await pair2Run(c); load(); } smNext(null, null); return; }   // #874 입력삭제 줄이 이미 있어도 고른 ②는 함(#934 추가 매칭도)
        }
        let res;
        if (c.mode === 'edit') {   // #938 고치기 카드(전화번호 줄)에서 나누면 = 이 줄은 첫 주문으로 PUT · 나머지 주문은 새 묶음으로 POST
            const ex = rows[0].kind === 'line' ? expandOrders([rows[0]]) : [rows[0]];
            if (ex[0] !== rows[0]) Object.assign(rows[0], { key: ex[0].key, ship_date: ex[0].ship_date, plat: ex[0].plat, line: ex[0].line, checked: ex[0].checked, _lk: ex[0]._lk });
            const tc = c.toCash && rows[0].kind === 'cash' && rows[0].indiv && !(c.orig[0] || rows[0]).service ? (() => { const r0 = rows[0], K0 = indivLineKeys(), d0 = [((c.orig[0] || r0).cells || [])[10], ((c.orig[0] || r0).cells || [])[1]].map(digits).find(d => d && K0.has(d)); return { tv: toCashView(r0), back: r0.cells.slice(), wasLost: !d0, lineKey: d0 ? telShow(d0) : null, r0 }; })() : null;   // #1125 ⑤ 대기한 현금으로 변경
            res = tc ? await API.update(rows[0].id, Object.assign(putBody(Object.assign({}, rows[0], { cells: tc.tv.cells, ship_date: tc.tv.ship_date, _svcTouched: false })), { to_cash: true })) : await API.update(rows[0].id, Object.assign(putBody(rows[0]), outkBody(c.orig[0], rows[0])));
            if (!res.ok && rows[0].kind === 'cash' && /택배 양식 구매자 연락처/.test(errText(res, ''))) { const w = $('om-f-0-outk-w'), wr = $('om-card').querySelector('[data-fwrap="om-f-0-outk"]'); if (w) w.textContent = errText(res, ''); if (wr) wr.classList.add('blank'); }   // #1153 서버 400 문구 = 그 칸 아래 그대로
            if (tc && res.ok) { const r = tc.r0; undoShow(`${nameOf(r) || '이 줄'} = ${toCashNote(tc.tv.guess)}`, async () => { const y = tc.wasLost ? await API.update(r.id, Object.assign(putBody(Object.assign({}, r, { cells: tc.back })), { to_indiv: true })) : await API.pair({ key: tc.lineKey, ids: [Number(r.id)], pick: true }); toast(y.ok && (tc.wasLost || (y.body && y.body.n)) ? (tc.wasLost ? '주소 줄(풀림)로 되돌렸어요' : `입력삭제 ${tc.lineKey} 주소 줄로 다시 붙였어요`) : errText(y, '되돌리지 못했어요')); load(); }); }
            if (res.ok && xExtra.length) { const r3 = await API.save({ raw: c.raw || '', tags: c.tags || [], source: 'manual', rows: xExtra.map(outRow) }); toast(r3.ok ? `다른 품목 주문 줄 ${xExtra.length}개도 저장했어요` : errText(r3, '다른 품목 주문 줄을 못 저장했어요') + ' · 이 줄만 바뀌었어요'); }
            if (res.ok && ex.length > 1) { const r2 = await API.save({ raw: c.raw || '', tags: c.tags || [], source: 'manual', rows: ex.slice(1).map(outRow) }); if (!r2.ok) toast(errText(r2, '나머지 주문 줄을 못 저장했어요') + ' · 이 줄만 바뀌었어요'); else toast(`주문번호 줄 ${ex.length}개로 나눴어요`); }
        }
        else res = await saveRows(c, rows);   // #895 60줄 넘으면 나눠 저장
        if (!res.ok && res.part) {   // #895 나눠 저장하다 중간에 실패 = 저장된 앞줄은 카드에서 빼고 남은 줄만(다시 누르면 남은 줄만 · 같은 줄 두 번 안 들어감)
            const done = rows.slice(0, res.part.n); await pair2Run(c, done, res.part.saved);
            done.forEach(r => { const i = c.rows.indexOf(r); if (i >= 0) { c.rows.splice(i, 1); c.orig.splice(i, 1); } });
            c._saving = false; c.dupOk = null; if (OM.card === c) renderCard(); load();
            toast(`앞 ${res.part.n}줄은 저장했어요 · 남은 ${rows.length - res.part.n}줄은 못 했어요 · 저장을 다시 눌러 주세요`); return;
        }
        if (!res.ok) { c._saving = false; btn.disabled = false; btn.innerHTML = keep; c.dupOk = null; toast(res.status === 409 ? errText(res, '비운 줄이에요 — 되살린 뒤 고쳐 주세요') : errText(res, '저장하지 못했어요 · 다시 눌러 주세요')); return; }
        if (c.mode !== 'edit') await pair2Run(c, rows, res.body && Array.isArray(res.body.rows) ? res.body.rows : []);   // #874 ②·③ 저장된 뒤(서버가 그 입력삭제 줄 묶음으로 옮김)
        else { const cs = await pendSave(c), pj = !!editPairJob(c); await editPairRun(c); cashDone(c, cs, pj); }   // #1125 현금으로 변경·일반발송·서비스 대기 → 짝짓기   // #970 체크한 일반발송도 · #934-b 고치기 카드 = 저장 뒤 판에서 체크한 추가 매칭(④)·고른 입력삭제(⑤)도 이어서(대표 12:48 실사례 = 체크 뒤 [고친 대로 저장]을 눌러 아무 일도 안 생김)
        {   // #880-b 저장 전에 누른 「이대로 둘게요」 = 저장된 줄 id 로 남김(저장된 주소가 그때 주소와 같을 때만)
            const sv = c.mode === 'edit' ? (res.body && res.body.row ? [res.body.row] : []) : (res.body && Array.isArray(res.body.rows) ? res.body.rows : []);
            const sp = v => String(v || '').replace(/\s+/g, ' ').trim();   // 서버가 탭·줄바꿈을 빈칸으로 바꿔 저장 → 견줄 땐 빈칸 하나로 · 보낼 땐 서버에 저장된 글 그대로(claude-69)
            await Promise.all(rows.map((r, i) => { const x = sv[i], saved = x ? String((x.cells || [])[8] || '').trim() : ''; if (r.kind !== 'cash' || !r._addrOk || !x || x.id == null || sp(saved) !== sp(r._addrOk) || (x.addr_ok && x.addr_ok.raw === saved)) return null; return addrOkSave(x.id, saved); }));
        }
        let dropFail = 0; for (const id of drop) { const y = await API.remove(id); if (!y || !y.ok) dropFail++; }   // [바꾸기] = 새 줄 저장이 된 뒤 옛 줄을 「비운 것」으로(되살리기 가능) · #1186 지우기 결과를 확인(실패를 성공으로 안내하지 않음)
        if (skipped || drop.length) toast([skipped ? `같은 줄 ${skipped}개는 이미 있어 뺐어요` : '', drop.length - dropFail ? `옛 줄 ${drop.length - dropFail}개를 새 것으로 바꿨어요` : '', dropFail ? `옛 줄 ${dropFail}개가 남았어요 · 목록에서 직접 지워 주세요(같은 번호 줄이 둘이에요)` : ''].filter(Boolean).join(' · '), dropFail ? 6000 : undefined);
        c.rows.forEach(r => { if (r.kind === 'cash' && r.cells[4]) recentPut(optBase(r.cells[4])); });   // #856 최근 목록 = 꼬리 뗀 품목 이름
        const saved = (res.body && (Array.isArray(res.body.rows) ? res.body.rows : res.body.row ? [res.body.row] : [])).map(r => normRow(r));
        const n = saved.length || c.rows.length, nCheck = saved.length ? saved.filter(r => !r.sure).length : blankN();
        if (c.mode !== 'edit' && !c.cash && (!c.from || c.from.filled)) { const raw = $('om-raw'); OM.telLn = null; raw.value = ''; OM.raw = ''; OM.tags.clear(); OM.smsSrc = null; syncTags(); inState(); }
        const goNext = aseqGo(c);   // #880-b 닫기 전에 표시(닫힘 = 멈춤으로 안 보게)
        cardClose(true);
        inNote(c.mode === 'edit' ? '고쳤어요' + (nCheck ? ' · 아직 「확인」으로 남았어요' : '') + (res.body && res.body.k_kept ? ' · 구매자 번호는 입력삭제 매칭 열쇠라 바꾸지 않았어요' : '') : (nCheck ? `${n}줄 저장했어요 · ${nCheck}줄은 「확인」으로 남았어요` : `${n}줄 저장했어요 · 다음 최종발주에 들어가요`), nCheck ? 'warn' : 'ok');
        OM.tab = 'open'; syncTabs(); const ld = load();
        if (c.rows.some(r => r.kind === 'line')) setTimeout(() => { if (OM.el && !OM.el.hidden && (OM.list || []).some(x => x.kind === 'line' && x.badge && x.badge.state === 'unknown')) load(); }, 6000);   // #936 즉시 조회가 끝난 숫자로 배지 한 번 더
        if (goNext) ld.then(() => aseqNext());   // #880-b 이어서 확인 = 저장 뒤 다음 줄 카드
        else if (smQ.length) ld.then(() => smNext(res.body && Array.isArray(res.body.rows) ? res.body.rows : null, rows));   // #1188 저장된 줄 id(rows 와 같은 순서) → 고객정보수정 판
    }

    // ── #1161(대표 11/15 「발주메모함 발송일 달력으로 해서 클릭하도록 · 11/16 이렇게 말고」) 발송일 칸 = 눌러서 달력 ─────
    //   칸 = 읽기 전용(폰 자판 안 뜸 · 글자 치는 길 없음) · 저장 값 꼴 그대로(줄 = r.ship_date YYYY-MM-DD → setV · 주문별 = e.date · 고객정보수정 = bx.date) · 보이는 글만 「11/16(월)」
    //   모양 = 공통 달력(styles.css .akm-cal · 야간 ao-dark.css) 틀 그대로 · 메모함 겹 안(fixed) · 지난 날·발송 휴무일(no_ship)은 못 고름 · [오늘][내일][비우기]
    //   칸 셋 = data-omcal="fd"(줄 카드·주문입력·정리 결과의 「발송일」) · "ord"(#938 주문별 발송일) · "ce"(#1027 고객정보수정 주문 발송일) · 뒤로가기·Esc = 달력만 닫힘(hbPush 'omcal')
    //   #1165(대표 11/15 폰 「달력 눌러서 체크하니깐 바로 꺼져버려 · 날 뜨고 확인 누르도록」) 원인 = 화면이 낮을 때(자판이 떠 있던 폰) 아래 판이 칸을 가린다고 카드를 밀어 올리다 칸이 화면 위로 나감 → 스크롤 듣개가 「칸이 화면 밖 = 닫음」으로 곧바로 닫음
    //     → 화면 밖이어도 안 닫음 · 밀어 올리기는 칸 위가 화면 안에 남는 만큼만 · 열린 뒤 0.35초는 바깥 누름 무시 · 날 누름 = 「고른 날」만(CAL.pend) → [확인] = 칸에 넣고 닫음 · [취소]·바깥·Esc·뒤로가기 = 그대로 닫음
    const CAL = { el: null, inp: null, y: 0, m: 0, hol: null, holAt: 0, pend: '', t0: 0, nat: null };
    const isoAdd = (d, n) => { const m = String(d).match(/^(\d{4})-(\d{2})-(\d{2})$/); const t = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3] + n)); return t.toISOString().slice(0, 10); };
    const calOff = d => d < todayStr() ? '지난 날짜' : CAL.hol && CAL.hol.has(d) ? (CAL.hol.get(d) || '발송 휴무일') : '';
    function calHolLoad() {
        if (CAL.hol && Date.now() - CAL.holAt < 600e3) return;
        CAL.holAt = Date.now();
        API.holidays().then(res => {
            if (!res.ok || !Array.isArray(res.body.rows)) return;   /* 못 읽으면 지난 날짜만 막음(서버 검사 그대로) */
            const m = new Map(); res.body.rows.forEach(x => { if (x && x.no_ship && x.holiday_date) m.set(String(x.holiday_date).slice(0, 10), '발송 휴무일' + (x.reason ? ' · ' + String(x.reason) : '')); });
            CAL.hol = m; if (CAL.inp) calRender();
        });
    }
    function calEl() {
        if (CAL.el && CAL.el.isConnected) return CAL.el;
        const el = document.createElement('div'); el.className = 'akm-cal om-cal'; el.id = 'om-cal'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', '발송일 고르기'); el.hidden = true;
        el.addEventListener('click', e => {
            const nv = e.target.closest('[data-nav]'); if (nv) { if (nv.disabled) return; CAL.m += Number(nv.dataset.nav); if (CAL.m < 0) { CAL.m = 11; CAL.y--; } if (CAL.m > 11) { CAL.m = 0; CAL.y++; } calRender(); const k = CAL.el.querySelector(`[data-nav="${nv.dataset.nav}"]`); if (k && !k.disabled) k.focus({ preventScroll: true }); return; }
            const ok = e.target.closest('[data-cal]'); if (ok) { if (ok.dataset.cal === 'ok') calPick(CAL.pend || null); else calClose(true); return; }   /* #1165 [확인] = 고른 값 넣기 · [취소] = 그대로 */
            const q = e.target.closest('[data-pick]'); if (q) { if (q.disabled) return; calSel(q.dataset.pick === 'clear' ? '' : q.dataset.pick === 'today' ? todayStr() : isoAdd(todayStr(), 1)); return; }
            const d = e.target.closest('[data-d]'); if (d && !d.disabled) calSel(d.dataset.d);
        });
        el.addEventListener('keydown', calKey);
        (OM.el || document.body).appendChild(el); CAL.el = el;
        return el;
    }
    function calRender() {
        const el = CAL.el, inp = CAL.inp; if (!el || !inp) return;
        const fa = document.activeElement && el.contains(document.activeElement) ? document.activeElement : null, keep = fa ? (fa.dataset.d ? `[data-d="${fa.dataset.d}"]` : fa.dataset.nav ? `[data-nav="${fa.dataset.nav}"]` : fa.dataset.pick ? `[data-pick="${fa.dataset.pick}"]` : fa.dataset.cal ? `[data-cal="${fa.dataset.cal}"]` : '') : '';   /* 다시 그려도(휴무일 읽힘 등) 초점 자리 그대로 */
        const sel = CAL.pend, t = todayStr(), tm = isoAdd(t, 1), first = new Date(Date.UTC(CAL.y, CAL.m, 1)).getUTCDay(), nowM = +t.slice(5, 7) - 1, nowY = +t.slice(0, 4);
        let cells = '';
        for (let i = 0; i < 42; i++) {
            const dt = new Date(Date.UTC(CAL.y, CAL.m, i - first + 1)), d = dt.toISOString().slice(0, 10), off = calOff(d), cls = ['akm-cal-day'];
            if (dt.getUTCMonth() !== CAL.m) cls.push('out'); if (i % 7 === 0) cls.push('sun'); else if (i % 7 === 6) cls.push('sat'); if (d === t) cls.push('today'); if (d === sel) cls.push('sel'); if (off) cls.push('off');
            cells += `<button type="button" class="${cls.join(' ')}" data-d="${d}" tabindex="-1" aria-label="${esc(mdw(d))}${d === t ? ' 오늘' : ''}${off ? ' · ' + esc(off) : ''}"${d === sel ? ' aria-pressed="true"' : ''}${off ? ` disabled title="${esc(off)}"` : ''}>${dt.getUTCDate()}</button>`;
        }
        const prevOff = CAL.y < nowY || (CAL.y === nowY && CAL.m <= nowM);
        el.innerHTML = `<div class="akm-cal-head"><button type="button" class="akm-cal-nav" data-nav="-1" aria-label="이전 달"${prevOff ? ' disabled' : ''}>‹</button><div class="akm-cal-title" aria-live="polite">${CAL.y}년 ${CAL.m + 1}월</div><button type="button" class="akm-cal-nav" data-nav="1" aria-label="다음 달">›</button></div>
            <p class="om-cal-pick" aria-live="polite">고른 날 <b>${sel ? esc(mdw(sel)) : esc(CAL_EMPTY[inp.dataset.omcal] || '비움')}</b>${sel === (inp.dataset.iso || '') ? '' : ' <small>· [확인]을 눌러야 들어가요</small>'}</p>
            <div class="akm-cal-week" aria-hidden="true"><span>일</span><span>월</span><span>화</span><span>수</span><span>목</span><span>금</span><span>토</span></div>
            <div class="akm-cal-grid">${cells}</div>
            <div class="akm-cal-foot om-cal-foot"><button type="button" class="akm-cal-today-btn" data-pick="today"${calOff(t) ? ' disabled' : ''}>오늘</button><button type="button" class="akm-cal-today-btn" data-pick="tomorrow"${calOff(tm) ? ' disabled' : ''}>내일</button><button type="button" class="om-cal-clr" data-pick="clear"${sel ? '' : ' disabled'}>${inp.dataset.omcal === 'fd' ? '비우기 · 다음 발주' : '비우기'}</button></div>
            <div class="om-cal-acts"><button type="button" class="om-btn" data-cal="no">취소</button><button type="button" class="om-btn primary" data-cal="ok">확인</button></div>`;
        if (keep) { const k = el.querySelector(keep); if (k && !k.disabled) { if (k.dataset.d) k.tabIndex = 0; k.focus({ preventScroll: true }); } }
    }
    function calPlace() {
        const el = CAL.el, inp = CAL.inp; if (!el || !inp) return;
        if (!inp.isConnected) { const n = calFind(inp); if (n) { CAL.inp = n; n.setAttribute('aria-expanded', 'true'); calPlace(); } return; }   /* 칸이 다시 그려짐 = 새 칸에 붙음(못 찾으면 그대로 · [확인] 때 다시 찾음) */   /* 칸이 다시 그려짐 = 새 칸에 붙음 */
        const r = inp.getBoundingClientRect(), vw = window.innerWidth, vh = window.innerHeight, pw = el.offsetWidth, ph = el.offsetHeight;
        if (OM.el) OM.el.classList.toggle('cal-open', phoneW());   /* 폴드 접고 펴기(폭 변화) = 판 꼴만 바뀜 · 닫지 않음 */
        if (phoneW()) {   /* 폰 = 아래 판(옵션 고르기 판과 같은 꼴 · CSS) · 고르는 칸이 판에 가리면 칸을 판 위로 밀어 올림(칸 위가 화면 안에 남는 만큼만 · #1165 = 칸이 화면 밖이어도 안 닫음) */
            el.style.left = ''; el.style.top = '';
            const st = vh - ph - 12, dy = Math.min(r.bottom - st, r.top - 8);
            if (dy > 0 && !CAL.moved) { CAL.moved = true; let sc = inp.parentElement; while (sc && sc !== document.body && !(sc.scrollHeight > sc.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(sc).overflowY))) sc = sc.parentElement; if (sc && sc !== document.body) sc.scrollTop += Math.ceil(dy); }
            return;
        }
        if (r.bottom < 0 || r.top > vh || !r.width) return;   /* 칸이 화면 밖 = 자리만 그대로(닫지 않음) */
        const cb = OM.card && $('om-card') ? $('om-card').getBoundingClientRect() : null, rx = cb && cb.width > pw + 16 ? Math.min(vw, cb.right) : vw;   /* 카드 안에 맞춤(카드가 넓을 때) */
        let left = Math.min(Math.max(8, r.left), rx - pw - 8), top = r.bottom + 6;
        if (top + ph > vh - 8) top = r.top - ph - 6 >= 8 ? r.top - ph - 6 : Math.max(8, vh - ph - 8);
        el.style.left = Math.max(8, left) + 'px'; el.style.top = top + 'px';
    }
    function calOpen(inp) {
        if (!inp || inp.disabled) return;
        if (CAL.inp === inp) { if (performance.now() - CAL.t0 < 350) return; calClose(true); return; }   /* #1165 빠른 두 번 누름 = 안 닫음 */
        if (CAL.inp) calClose(false);
        if (OM.opt) optClose(false);
        const el = calEl(), base = inp.dataset.iso || todayStr();
        CAL.inp = inp; CAL.pend = inp.dataset.iso || ''; CAL.t0 = performance.now(); CAL.moved = false; CAL.y = +base.slice(0, 4); CAL.m = +base.slice(5, 7) - 1;
        calLog('달력 열림 · ' + inp.dataset.omcal); calHolLoad(); calRender(); el.hidden = false; if (OM.el) OM.el.classList.toggle('cal-open', phoneW()); calPlace();
        inp.setAttribute('aria-expanded', 'true');
        /* #1169 달력은 뒤로가기 기록을 쓰지 않음(대표 폰 「[확인] 누르니 카드까지 닫힘」 · 닫을 때 history.back 이 카드 칸까지 건드릴 길을 없앰) · 달력이 뜬 채 뒤로가기 = 카드 뒤로가기(카드와 함께 닫힘 · 고친 것 있으면 종전 「저장 안 하고 닫을까요?」) */
        const f = el.querySelector('.akm-cal-day.sel:not([disabled])') || el.querySelector('.akm-cal-day.today:not([disabled])') || el.querySelector('.akm-cal-day:not([disabled]):not(.out)');
        if (f) { f.tabIndex = 0; f.focus({ preventScroll: true }); }
    }
    function calSel(iso) {   /* #1165 날·[오늘]·[내일]·[비우기] = 고른 값만 바꿈(칸은 [확인] 때) */
        calLog('날 고름 · ' + (iso ? mdw(iso) : '비움') + ' · ' + Math.round(performance.now() - CAL.t0) + 'ms');   // #1169 기록
        CAL.pend = iso || ''; if (iso) { const y = +iso.slice(0, 4), m = +iso.slice(5, 7) - 1; if (y !== CAL.y || m !== CAL.m) { CAL.y = y; CAL.m = m; } }
        calRender(); const b = iso && CAL.el.querySelector(`.akm-cal-day[data-d="${iso}"]`); if (b && document.activeElement && document.activeElement.dataset && document.activeElement.dataset.d) { CAL.el.querySelectorAll('.akm-cal-day').forEach(x => { x.tabIndex = -1; }); b.tabIndex = 0; b.focus({ preventScroll: true }); }
    }
    function calClose(hist, fromHist) {
        const inp = CAL.inp; if (!inp) return;
        calLog('달력 닫힘' + (fromHist ? ' · 뒤로가기' : '') + ' ← ' + String((new Error().stack || '').split('\n')[2] || '').trim().replace(/^at /, '').split(' ')[0]);
        CAL.inp = null; if (CAL.el) CAL.el.hidden = true; if (OM.el) OM.el.classList.remove('cal-open'); inp.removeAttribute('aria-expanded');
        if (hist !== false && inp.isConnected) inp.focus({ preventScroll: true });
    }
    function calKey(e) {
        if (e.key === 'Tab') {   /* 초점은 달력 안에서만(칸 → 달 단추 → 날 → 아래 단추) */
            const L = [...CAL.el.querySelectorAll('button:not([disabled])')].filter(b => !b.classList.contains('akm-cal-day') || b.tabIndex === 0); if (!L.length) return;
            const i = L.indexOf(document.activeElement); e.preventDefault(); L[(i + (e.shiftKey ? -1 : 1) + L.length) % L.length].focus({ preventScroll: true }); return;
        }
        const st = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key]; const cur = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.d : ''; if (!st || !cur) return;
        e.preventDefault();
        let d = cur; for (let k = 0; k < 60; k++) { d = isoAdd(d, st); if (!calOff(d)) break; if (d < todayStr()) return; }
        if (calOff(d)) return;
        const y = +d.slice(0, 4), m = +d.slice(5, 7) - 1; if (y !== CAL.y || m !== CAL.m) { CAL.y = y; CAL.m = m; calRender(); }
        CAL.el.querySelectorAll('.akm-cal-day').forEach(b => { b.tabIndex = -1; }); const b = CAL.el.querySelector(`[data-d="${d}"]`); if (b) { b.tabIndex = 0; b.focus({ preventScroll: true }); }
    }
    function calFind(inp) {   /* 달력이 떠 있는 동안 그 칸이 다시 그려졌으면 같은 자리 새 칸 */
        if (!inp || inp.isConnected) return inp; const card = $('om-card'); if (!card) return null; const k = inp.dataset.omcal, ri = inp.dataset.ri;
        if (k === 'fd') return inp.id ? $(inp.id) : null;
        if (k === 'ord') return card.querySelector(`input[data-omcal="ord"][data-ri="${ri}"][data-o="${CSS.escape(inp.dataset.o || '')}"]`);
        if (k === 'ce') return card.querySelector(`input[data-omcal="ce"][data-ri="${ri}"]${inp.dataset.x ? `[data-x="${CSS.escape(inp.dataset.x)}"]` : ''}`);
        return null;
    }
    function calPick(iso) {
        if (CAL.inp && !CAL.inp.isConnected) { const n = calFind(CAL.inp); if (n) CAL.inp = n; }
        const inp = CAL.inp; if (!inp || !OM.card) { calClose(true); return; }
        const k = inp.dataset.omcal, ri = Number(inp.dataset.ri), r = OM.card.rows[ri]; if (!r) { calClose(true); return; }
        const show = v => { inp.dataset.iso = v || ''; inp.value = v ? mdw(v) : ''; };
        if (k === 'fd') { const f = fieldsOf(r).find(x => x.kind === 'shipdate'); setV(r, f, iso || ''); r._dateBad = false; show(r.ship_date); calClose(true); touched(ri, f); return; }
        if (k === 'ord') {
            const e = r._ord && r._ord.by[inp.dataset.o]; if (!e) { calClose(true); return; }
            if (iso) { e.touched = true; e.date = iso; } else { e.touched = false; e.date = null; }
            const o = inp.dataset.o; calClose(false); ordRefresh(ri);
            const back = $('om-card').querySelector(`input[data-cact="orddate"][data-ri="${ri}"][data-o="${CSS.escape(o)}"]`); if (back) back.focus({ preventScroll: true });
            return;
        }
        if (k === 'ce') { const bx = bxGet(r, inp.dataset.x); if (bx) { bx.date = iso || ''; show(bx.date); } calClose(true); }
    }
    const CAL_EMPTY = { fd: '다음 발주', ord: '줄 발송일', ce: '그대로' };
    function calOutside(e) {   /* #1165 바깥 누름 = 달력만 닫고 그 누름은 삼킴(아래 「처음으로」·카드 뒤 흐림 등이 같이 눌리던 것) · 연 뒤 0.35초 = 연 손가락의 뒤따르는 누름 무시 */
        if (!CAL.inp || !CAL.el) return; const t = e.target; if (CAL.el.contains(t) || t === CAL.inp) return;
        e.preventDefault(); e.stopPropagation(); if (e.type !== 'click' || performance.now() - CAL.t0 < 350) return; calLog('바깥 누름 → 닫힘 · ' + (t.id || String(t.className || t.tagName || '').slice(0, 24)) + (t.isConnected ? '' : ' (떨어진 칸)') + ' · ' + Math.round(performance.now() - CAL.t0) + 'ms'); calClose(false);   /* #1169 기록 = 무엇을 눌러 닫혔는지 */
    }
    ['pointerdown', 'mousedown', 'click'].forEach(t => document.addEventListener(t, calOutside, true));
    window.addEventListener('resize', () => { if (CAL.inp) calPlace(); });
    document.addEventListener('scroll', e => { if (CAL.inp && !(CAL.el && CAL.el.contains(e.target))) calPlace(); }, true);
    const calInput0 = (attrs, iso, ph, label, dis) => `<input class="om-sd" readonly inputmode="none" autocomplete="off" ${attrs} data-iso="${esc(iso || '')}" value="${esc(iso ? mdw(iso) : '')}" placeholder="${esc(ph)}" aria-haspopup="dialog"${label ? ` aria-label="${esc(label)}"` : ''}${dis ? ' disabled' : ''}>`;

    // ── #1166(대표 11/15 「달력으로 고」) · #1167(대표 「디자인만 달력 우리 디자인 구도로 · 처음엔 우리 디자인이었어」) = 기본 = 그린 달력(PC·폰 · 인디고 · [취소][확인])
    //   폰 OS 날짜 창 길(투명 type=date)은 남김 = 주소 ?omcal=2 로 이 기기만(om_cal_native 기억) · [직접 입력] = 종전 글자 입력(om_cal_off · [달력으로]) · ?omcal=1 = 둘 다 지우고 그린 달력 · ?omcal=0 = 직접 입력
    //   튕김 단서 = 고객정보수정 [고치기]가 날짜 칸에 초점 → 미뤄 둔 카드 다시 그리기(#857 「치는 중이면 미룸」)가 달력이 초점을 가져가는 순간 renderCard → 칸 갈아 끼움
    //   → 달력(CAL.inp)·OS 날짜 칸(CAL.nat)이 떠 있는 동안은 「치는 중」과 같이 다시 그리기 보류(typing 판정 3곳) · 기록 40줄 = 카드 머리 「기록」(좁은 폰 = [직접 입력] 길게 · 번호·이름 없음)
    const CALB_KEY = 'om_cal_off';
    const calOn = () => { try { return localStorage.getItem(CALB_KEY) !== '1'; } catch (e) { return true; } };
    const calSet = on => { try { if (on) localStorage.removeItem(CALB_KEY); else localStorage.setItem(CALB_KEY, '1'); } catch (e) { /* 저장 못 함 = 그대로 */ } };
    const CALN_KEY = 'om_cal_native';
    const calNative = () => { try { return localStorage.getItem(CALN_KEY) === '1'; } catch (e) { return false; } };   /* #1169-b(대표 「돌릴 필요 없이 바로 수정」) 기본 = 폰도 그린 달력 다시 · OS 날짜 창 = ?omcal=2 기기만 */   /* #1169(대표 폰 v5.9.814 그린 달력 「날 누르면 바로 튕김」) 폰(터치) 기본 = v5.9.813 OS 날짜 창 · PC = 그린 달력 · ?omcal=1 = 이 기기 그린 달력(om_cal_native '0') · ?omcal=2 = OS 날짜 창('1') */
    (function () { try { const q = new URLSearchParams(location.search).get('omcal'); if (q === '1' || q === '0' || q === '2') { calSet(q !== '0'); if (q === '2') localStorage.setItem(CALN_KEY, '1'); else if (q === '1') localStorage.setItem(CALN_KEY, '0'); } } catch (e) { /* 주소 못 읽음 */ } })();
    const CLOG = [];
    function calLog(t) { const d = new Date(Date.now() + 9 * 3600e3); CLOG.push(`${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}:${p2(d.getUTCSeconds())}.${String(d.getUTCMilliseconds()).padStart(3, '0')} ${t}`); if (CLOG.length > 40) CLOG.shift(); }
    window.addEventListener('resize', () => { if (OM.el && !OM.el.hidden) calLog('화면 크기 ' + innerWidth + 'x' + innerHeight); });
    try { if (window.visualViewport) window.visualViewport.addEventListener('resize', () => { if (OM.el && !OM.el.hidden) calLog('보이는 화면 ' + Math.round(visualViewport.width) + 'x' + Math.round(visualViewport.height)); }); } catch (e) { /* 없음 */ }
    window.addEventListener('popstate', () => { if (OM.el && !OM.el.hidden) calLog('뒤로가기(popstate)'); }, true);
    document.addEventListener('focusin', e => { const t = e.target; if (t && t.dataset && t.dataset.omnat) { CAL.nat = t; CAL.natAt = Date.now(); CAL.natChg = false; calHolLoad(); calLog('OS 날짜 칸 누름 · ' + t.dataset.omnat); } }, true);
    document.addEventListener('pointerdown', e => { const b = e.target.closest && e.target.closest('[data-calb]'); clearTimeout(CAL.lpT); if (!b) return; CAL.lp = false; CAL.lpT = setTimeout(() => { CAL.lp = true; calLogShow(); }, 650); }, true);
    ['pointerup', 'pointercancel', 'pointerleave'].forEach(t => document.addEventListener(t, () => clearTimeout(CAL.lpT), true));
    function calNatQuick(t) {   /* 폰 OS 날짜 창이 2초 안에 값 없이 닫힘이 연달아 2번 = 안내 한 줄(자동 전환 X · 대표가 고름) */
        if (CAL.natChg || !CAL.natAt || Date.now() - CAL.natAt > 2000) { CAL.quick = 0; return; }
        CAL.quick = (CAL.quick || 0) + 1; calLog('OS 날짜 창이 바로 닫힘 ' + CAL.quick);
        if (CAL.quick >= 2) { CAL.quick = 0; toast('달력이 잘 안 열리면 위 [직접 입력]을 눌러 주세요'); }
    }
    const calInput = (attrs, iso, ph, label, dis) => calNative() ? calNatHtml(attrs, iso, ph, label, dis) : calInput0(attrs, iso, ph, label, dis);
    function calNatHtml(attrs, iso, ph, label, dis) {   /* 보이는 칸(읽기 전용 「11/16(월)」) + 같은 크기 투명 type=date(손가락이 직접 눌러 OS 날짜 창) + [×] 비우기 */
        return `<span class="om-sdw"><input class="om-sd om-sdv" readonly tabindex="-1" aria-hidden="true" value="${esc(iso ? mdw(iso) : '')}" placeholder="${esc(ph)}"${dis ? ' disabled' : ''}><input type="date" class="om-sdn" ${attrs.replace('data-omcal=', 'data-omnat=')} min="${todayStr()}" value="${esc(iso || '')}" data-iso="${esc(iso || '')}"${label ? ` aria-label="${esc(label)}"` : ''}${dis ? ' disabled' : ''}><button type="button" class="om-sdx" data-cact="sdclr" tabindex="-1" aria-label="발송일 비우기"${iso && !dis ? '' : ' hidden'}>×</button></span>`;
    }
    function calNatShow(t, v) { t.dataset.iso = v || ''; t.value = v || ''; const w = t.closest('.om-sdw'); if (!w) return; const s = w.querySelector('.om-sdv'); if (s) s.value = v ? mdw(v) : ''; const x = w.querySelector('.om-sdx'); if (x) x.hidden = !v || t.disabled; }
    function calNatChange(t) {
        const iso = /^\d{4}-\d{2}-\d{2}$/.test(t.value) ? t.value : ''; CAL.natChg = true;
        calLog('OS 날짜 고름 · ' + (iso ? mdw(iso) : '비움'));
        const off = iso && calOff(iso); if (off) { toast(`${mdw(iso)}은 ${/^지난/.test(off) ? '지난 날짜예요' : '발송 휴무일이에요'} · 다른 날을 골라 주세요`); t.value = t.dataset.iso || ''; return; }   /* 대표 확정 = 휴무일·지난 날 못 고름 */
        calNatApply(t, iso);
    }
    function calNatApply(t, iso) {   /* 저장 길 = 종전 그대로(setV ISO · e.date · bx.date) */
        const k = t.dataset.omnat, ri = Number(t.dataset.ri), r = OM.card && OM.card.rows[ri]; if (!r) return;
        if (k === 'fd') { const f = fieldsOf(r).find(x => x.kind === 'shipdate'); setV(r, f, iso || ''); r._dateBad = false; calNatShow(t, r.ship_date); touched(ri, f); return; }
        if (k === 'ord') { const e = r._ord && r._ord.by[t.dataset.o]; if (!e) return; if (iso) { e.touched = true; e.date = iso; } else { e.touched = false; e.date = null; } if (CAL.nat === t) CAL.nat = null; ordRefresh(ri); return; }
        if (k === 'ce') { const bx = bxGet(r, t.dataset.x); if (bx) { bx.date = iso || ''; calNatShow(t, bx.date); } }
    }
    function calChipClick(e) {
        const b = e.target.closest('[data-calb]'); if (!b) return; const k = b.dataset.calb;
        if (CAL.lp) { CAL.lp = false; return; }   /* 길게 누름 = 기록만 */
        if (k === 'log') { calLogShow(); return; }
        if (CAL.inp) calClose(false);
        calSet(k === 'on'); calLog(k === 'on' ? '[달력으로]' : '[직접 입력]'); if (OM.card) renderCard();
        toast(k === 'on' ? '발송일을 달력으로 골라요' : '이 기기는 발송일을 글자로 넣어요 · 예) 11/16 · 되돌리려면 [달력으로]');
    }
    function calLogShow() {
        let p = $('om-callog'); if (p) { p.remove(); return; }
        const txt = `${String(navigator.userAgent || '').slice(0, 180)}\n화면 ${innerWidth}x${innerHeight} · ${!calOn() ? '직접 입력' : calNative() ? '폰(OS 날짜 창)' : 'PC(달력)'}\n` + (CLOG.join('\n') || '(기록 없음)');
        p = document.createElement('div'); p.id = 'om-callog'; p.className = 'om-callog'; p.setAttribute('role', 'dialog'); p.setAttribute('aria-label', '달력 기록');
        p.innerHTML = '<div class="om-callog-h"><b>달력 기록(최근 40)</b><button type="button" class="om-btn sm" data-cl="copy">복사</button><button type="button" class="om-btn sm" data-cl="x">닫기</button></div><pre></pre>';
        p.querySelector('pre').textContent = txt;
        p.addEventListener('click', e => { const x = e.target.closest('[data-cl]'); if (!x) return; if (x.dataset.cl === 'x') { p.remove(); return; } try { navigator.clipboard.writeText(txt).then(() => toast('기록을 복사했어요'), () => toast('복사가 안 돼요 · 화면을 찍어 주세요')); } catch (er) { toast('복사가 안 돼요 · 화면을 찍어 주세요'); } });
        OM.el.appendChild(p);
    }

    // ── 옵션정보 고르기(찾기 · 최근 고른 것 위) ─────────────
    function optOpen(ri, btn, box) {
        OM.opt = { ri, btn, at: -1, box: box || null };
        const pop = $('om-optpop'), q = $('om-opt-q'); q.value = '';
        optRender(); pop.hidden = false; OM.el.classList.add('opt-open');
        if (!phoneW()) { const r = btn.getBoundingClientRect(), w = Math.max(r.width, 320); pop.style.left = Math.min(r.left, window.innerWidth - w - 12) + 'px'; pop.style.top = Math.min(r.bottom + 6, window.innerHeight - 340) + 'px'; pop.style.width = w + 'px'; }
        else { pop.style.left = ''; pop.style.top = ''; pop.style.width = ''; }
        hbPush('omopt', () => optClose(false, true));
        q.focus({ preventScroll: true });
    }
    function optClose(hist, fromHist) {
        if (!OM.opt) return;
        const btn = OM.opt.btn; OM.opt = null; $('om-optpop').hidden = true; OM.el.classList.remove('opt-open');
        if (hist !== false && !fromHist) hbDrop('omopt'); else if (hist === false && !fromHist) hbDrop('omopt');
        if (btn && btn.isConnected) btn.focus({ preventScroll: true });
    }
    function optRender() {
        if (!OM.opt) return;
        const ul = $('om-opt-list'), qs = $('om-opt-q').value.trim().toLowerCase().split(/\s+/).filter(Boolean);   // 띄어 쓴 낱말이 전부 든 품목(「타이벡 10」 = 타이벡 … 10kg)
        const r0 = OM.card && OM.card.rows[OM.opt.ri], bxo = OM.opt.box && r0 ? bxGet(r0, OM.opt.box.x) : null;
        const cur = OM.opt.box ? (bxo && bxo.arr[OM.opt.box.bi] ? bxo.arr[OM.opt.box.bi].o : '') : r0 && r0.cells ? r0.cells[4] : '';
        if (!OM.catalog) { ul.innerHTML = '<li class="om-opt-empty">품목 목록을 불러오는 중…</li>'; return; }
        const hit = s => { const t = String(s).replace(/\s+/g, '').toLowerCase(); return qs.every(w => t.includes(w)); };
        const rec = recentGet().filter(x => OM.catalog.includes(x) && hit(x));
        const rest = OM.catalog.filter(x => hit(x) && !rec.includes(x));
        const li = (v, i) => `<li role="option" id="om-opt-${i}" data-v="${esc(v)}" aria-selected="${v === cur ? 'true' : 'false'}"><span>${esc(shortOpt(v))}</span>${v === cur ? '<b aria-hidden="true">✓</b>' : ''}</li>`;
        let i = 0, html = '';
        if (rec.length) html += `<li class="om-opt-g" role="presentation">최근 고른 것</li>` + rec.map(v => li(v, i++)).join('');
        if (rest.length) html += (rec.length ? `<li class="om-opt-g" role="presentation">전체</li>` : '') + rest.map(v => li(v, i++)).join('');
        if (OM.opt.box) html = `<li role="option" id="om-opt-${i++}" data-v="" aria-selected="${cur ? 'false' : 'true'}"><span>주문 그대로(안 바꿈)</span>${cur ? '' : '<b aria-hidden="true">✓</b>'}</li>` + html;   // #1026
        ul.innerHTML = html || `<li class="om-opt-empty">「${esc($('om-opt-q').value)}」가 든 품목이 없어요 · 그날 단가표 이름만 고를 수 있어요</li>`;
        OM.opt.at = -1;
    }
    function optKey(e) {
        const items = [...$('om-opt-list').querySelectorAll('[data-v]')]; if (!OM.opt) return;
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (!items.length) return; OM.opt.at = (OM.opt.at + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length; items.forEach((x, j) => x.classList.toggle('act', j === OM.opt.at)); items[OM.opt.at].scrollIntoView({ block: 'nearest' }); $('om-opt-q').setAttribute('aria-activedescendant', items[OM.opt.at].id); }
        else if (e.key === 'Enter') { e.preventDefault(); const it = items[OM.opt.at] || (items.length === 1 ? items[0] : null); if (it) optPick(it.dataset.v); }
    }
    function optPick(v) {
        if (!OM.opt || !OM.card) return;
        if (OM.opt.box) {   // #1026 박스 품목 = boxes[].o(단가표 이름 · '' = 주문 그대로) · 꼬리가 새 품목에 안 맞으면 뗌
            const ri = OM.opt.ri, bx0 = OM.opt.box, r = OM.card.rows[ri], bq = bxGet(r, bx0.x), b = bq && bq.arr[bx0.bi]; optClose(true); if (!b) return;
            b.o = optBase(v) || ''; const kb = b.o ? itemK(b.o) : boxKindOf(Object.assign({}, bq, { arr: bq.arr.map(y => Object.assign({}, y, { o: '' })) }));
            if (b.t && !((/사이즈로!$/.test(b.t) && kb === 'size') || (/과로!+$/.test(b.t) && kb === 'gwa'))) b.t = '';
            boxRefresh(ri); const back = $('om-card').querySelector(`[data-cact="bxopt"][data-ri="${ri}"]${bx0.x ? `[data-x="${bx0.x}"]` : ':not([data-x])'}[data-bi="${bx0.bi}"]`); if (back) back.focus({ preventScroll: true });
            return;
        }
        const ri = OM.opt.ri, r = OM.card.rows[ri], f = CASH_FIELDS.find(x => x.i === 4);
        const t0 = optTail(r.cells[4]);   // #856 고른 꼬리는 새 품목에도 맞으면 그대로(안 맞으면 뗌)
        const d0 = dongOf(r.cells[4]);   // #1368 동봉물 꼬리는 품목을 바꿔도 그대로
        setV(r, f, d0 ? withOptTail(v, tailFits(v, t0) ? t0 : '', d0) : tailFits(v, t0) ? withOptTail(v, t0) : v); optClose(true);
        if (r.check_why.length) r.check_why = r.check_why.filter(w => !/^파일 품목 /.test(w));   // #895 파일 품목 안내 = 고르면 뗌
        touched(ri, f); renderCard();   // 사이즈·과수 칸이 품목 따라 보이고 숨음
        const nx = $(fid(ri, CASH_FIELDS.find(x => x.i === 5))); if (nx) nx.focus({ preventScroll: true });
    }

    // ── 열기·닫기 ─────────────────────────────────────
    function open(opts) {
        mount();
        const el = OM.el;
        if (el.hidden) {
            let fo = false; try { fo = !!(history.state && history.state.foPanel); } catch (e) { fo = false; }
            OWN.on = fo; OWN.stack = [];   /* #1148 되돌리던 칸(skip)은 그대로 — 닫자마자 다시 열면 그 popstate 를 마저 삼키고 쌓는다 */
            OM.tpLast = null; OM.tpSaved = null; el.hidden = false; document.body.classList.add('om-open'); el.classList.toggle('over-fo', fo); hbPush('om', () => close(false));
        }
        OM.focusId = opts && opts.focusId != null && String(opts.focusId) !== '' ? String(opts.focusId) : null;   /* #1341 */
        OM.tab = 'open'; syncTabs(); inState(); load();
        requestAnimationFrame(xLayout);   // #850-f 창이 보인 뒤 줄 × 자리
        if (!(opts && opts.noFocus)) setTimeout(() => { const t = phoneW() ? $('om-close') : $('om-raw'); if (t) t.focus({ preventScroll: true }); }, 60);
    }
    function close(hist) {
        if (!OM.el || OM.el.hidden) return;
        if (OM.card && OM.card.dirty && hist !== false) { cardClose(); return; }   // 고친 카드가 있으면 먼저 묻는다
        if (OM.opt) optClose(false, hist === false);
        if (OM.card) cardClose(true, hist === false);
        if (OM.prevOpen) prevShow(false, hist !== false);
        tpClose(false); askClose(hist !== false); OM.sel.clear(); OM.csel.clear(); OM.cq = ''; OM.cpage = 0; OM.clq = ''; OM.cneed = false; AFAIL.clear(); AF.n = 0; const q = $('om-cash-q'); if (q) q.value = ''; const q2 = $('om-clr-q'); if (q2) q2.value = ''; selSync(); undoHide();   // #859 닫으면 고른 것도 풂 · #878 현금 줄 고른 것·찾기도
        OM.el.hidden = true; document.body.classList.remove('om-open');
        try { if (typeof window.tsLoad === 'function') window.tsLoad(true); } catch (e) { /* #1341 닫을 때 띠·배지 한 번 더 */ }
        if (hist !== false) hbDrop('omcard', 'om');   /* #1157 판 위 줄 카드를 닫으며 메모함을 닫으면 감춰 둔 판 칸(omcard)도 같이 */
        OWN.on = false; OWN.stack = [];
    }
    // #850-g 문자 대화 [발주 메모로] = 이 대화로 마지막 발주 메모를 저장한 뒤의 손님 글 전부(우리 답 사이 것도 · 없으면 최근 24시간 · 사진 글 빼고 · 최대 10개 · 시간순)
    //   → 입력 칸에 채워 사람이 보고 지우거나 고친 뒤 [입력하기](말풍선 꾹 누르기 = 그 글만 바로 정리는 fromText 그대로)
    async function fillFromSms(msgs, o) {
        o = o || {};
        open({ noFocus: true });
        let since = 0;
        for (const st of ['open', 'cleared']) {
            const res = await API.list(st); if (!res.ok) continue;
            (Array.isArray(res.body && res.body.entries) ? res.body.entries : []).forEach(e => { if (String(e.source || '') === 'sms:' + o.threadId) { const t2 = Date.parse(e.created_at); if (t2 > since) since = t2; } });
        }
        const from = since || Date.now() - 24 * 3600e3;
        const pick = (Array.isArray(msgs) ? msgs : []).filter(m => m && m.direction !== 'out' && String(m.body || '').trim() && Date.parse(m.event_at) > from)
            .sort((a, b) => Date.parse(a.event_at) - Date.parse(b.event_at)).slice(-10);
        if (!pick.length) { inNote(since ? '마지막 발주 메모 뒤로 손님이 보낸 글이 없어요' : '최근 24시간 손님이 보낸 글이 없어요', 'warn'); return 0; }
        const raw = $('om-raw'); OM.telLn = null; raw.value = pick.map(m => String(m.body).trim()).join('\n'); OM.raw = raw.value; OM.tags.clear(); syncTags();
        OM.smsSrc = { phone: o.phone || '', threadId: o.threadId || '', filled: true }; inState();
        inNote(`문자 ${pick.length}개를 넣었어요 · 필요 없는 글은 지우고 [입력하기]`, 'ok');
        raw.focus({ preventScroll: true }); try { raw.setSelectionRange(raw.value.length, raw.value.length); } catch (e) { /* 그대로 */ }
        return pick.length;
    }
    // #852 문자 말풍선 「발주메모」 칩 = 그 글 한 개를 입력 칸 끝 줄에 덧붙임(창이 닫혀 있으면 열고) · 여러 말풍선을 차례로 눌러 모음
    //   출처·번호 = 칸이 비었거나 같은 대화일 때 그 대화 · 다른 대화 글이 있으면 안 넣음 · 손으로 친 글 뒤면 넣되 출처 manual·번호 없음
    function appendFromSms(text, o) {
        o = o || {};
        const line = String(text || '').trim(); if (!line) return false;
        open({ noFocus: true });
        const raw = $('om-raw'), cur = raw.value, empty = !cur.trim();
        const same = !empty && OM.smsSrc && String(OM.smsSrc.threadId) === String(o.threadId || '');
        if (!empty && OM.smsSrc && !same) { inNote('다른 손님 글이 칸에 있어요 · 먼저 [입력하기] 하거나 지워 주세요', 'warn'); return false; }   // 번호가 섞이면 남의 번호가 구매자 번호로 들어감
        OM.telLn = null; raw.value = (empty ? '' : cur.replace(/\n*$/, '\n')) + line; raw.value = raw.value.slice(0, 4000); OM.raw = raw.value; xUndoHide();
        if (empty) OM.smsSrc = { phone: o.phone || '', threadId: o.threadId || '', filled: true };   // 손으로 친 글 뒤(smsSrc 없음) = 그대로 없음 → manual·번호 없음
        inState();
        const n = raw.value.split('\n').filter(s => s.trim()).length;
        inNote(empty || same ? `문자 글을 넣었어요(${n}줄) · 더 넣거나 [입력하기]` : '직접 친 글과 섞여 번호를 안 붙여요', empty || same ? 'ok' : 'warn');
        raw.scrollTop = raw.scrollHeight; xLayout();
        return true;
    }
    // #853 「현금 손님」 = 정리 결과 카드의 현금 줄 칸 그대로 빈 채로(옵션·수량·받는 분·연락처·배송지(주소 확인)·구매자 연락처·배송메세지·발송일·보내는 분) → [저장] = 사람이 만든 현금 줄 POST(AI 0) · 입력 칸 글 무접촉
    function cashCard() {
        open({ noFocus: true });
        cardOpen({ mode: 'new', cash: true, raw: '', tags: ['cash'], source: 'manual', rows: [blankRow('cash')], leftover: '', ask: '', from: null });
    }
    // ── #895(대표 10/27 · 순서 = 주문입력으로 개별 주소 먼저 → 입력삭제 번호 나중 → 짝) 주문 입력 카드 위 띠
    //   ① 「입력삭제 주소예요」 + 주문자(구매자) 번호 = 모든 줄 구매자 연락처(K) = 그 번호(보내는사람연락처(B)는 비었거나 옛 K 와 같을 때만 · pair1Go 와 같은 규칙)
    //      사람이 친 다른 K 는 그대로 · 끄면 넣은 번호만 되돌림 · 저장 = 지금처럼 현금 줄(「!」) → 메모함에 그 번호 입력삭제 줄이 이미 있으면 저장 뒤 그 줄과 짝(#874 ③ POST pair)
    //      없으면 나중에 그 번호 입력삭제 줄을 넣을 때 짝지을지 물음(#874 ②) · 치는 동안은 칸을 안 바꿈(#857) — 떠날 때·Enter 때 하이픈·줄에 넣기
    //   ② [택배 양식 파일 올리기] = 최종발주 택배 양식 13칸(FinalOrderCore.HEADERS) xlsx 를 브라우저에서 읽어 현금 줄로 · 파일은 서버로 안 감(저장 = 줄만)
    //      머리줄 = 위 15줄 안에서 「수취인명·옵션정보·배송지」 칸 이름으로 찾음 · 빈 줄·합계 줄(받는 분·주소 없음) 뺌 · 옵션 = 단가표 이름과 맞을 때만(아니면 비워 고르게)
    const IND_MIN = 9, FILE_MAX = 1500, SAVE_CHUNK = 60;   // #900 2-B 명절 = 파일 1,500줄(카드는 50장씩 그림 · cardRows)   // SAVE_CHUNK = 서버 한 번 저장 상한(order-memo.js MAX_ROWS)
    const FILE_HEADERS = ['보내는사람', '보내는사람연락처', '출고지', '수취인명', '옵션정보', '수량', '수취인연락처1', '수취인연락처2', '배송지', '배송메세지', '구매자연락처', '박스타입(입력x)', '보내는이 변경주소'];   // final-order-core.js HEADERS 와 같은 순서(그 파일이 없을 때 대비)
    const savedIndivLine = d => (OM.list || []).some(x => x.kind === 'line' && x.state === 'open' && digits(x.key) === d && isIndivText(x));
    // #902 「입력삭제 주소예요」가 넣은 구매자·보내는사람 번호(_ik)만 있는 줄도 = 손대지 않은 빈 줄(종전엔 그 번호 때문에 파일 줄로 안 바뀌고 빈 「현금 줄 1」이 남음)
    const cashEmpty = r => r.kind === 'cash' && !r.ship_date && !r.cells.some((v, i) => { const t = String(v == null ? '' : v).trim(); return t && !(r._ik != null && (i === 10 || i === 1) && digits(t) === r._ik); });
    function indNote(c) {
        const ind = c.ind; if (!ind || !ind.on) return null;
        if (!digits(ind.key)) return { t: '주문자(구매자) 번호를 넣으면 모든 줄 구매자 연락처가 그 번호가 돼요', w: false };
        if (!indKeyOk(c)) return { t: '번호를 다시 확인해 주세요 · 9자리 이상이에요', w: true };
        const d = digits(ind.key), kept = c.rows.filter(r => r.kind === 'cash' && !r.indiv && r._k10typed && digits(r.cells[10]) && digits(r.cells[10]) !== d).length;
        const onR = c.rows.filter(r => r.kind === 'cash' && !r.indiv && r._ik != null), offN = c.rows.filter(r => r.kind === 'cash' && !r.indiv && r._indOff).length;   // #900 1-H 줄 수·박스
        return { t: `입력삭제 ${onR.length}줄 · ${onR.reduce((t, r) => t + qtyOf(r), 0)}박스${offN ? ` · 체크 안 한 ${offN}줄 = 현금 그대로` : ''} · ` + (savedIndivLine(d) ? `메모함에 ${ind.key} 입력삭제 줄이 있어요 · 저장하면 그 주문의 주소 줄로 짝지어요` : `저장하면 현금 줄로 들어가요 · 나중에 ${ind.key} 입력삭제 줄을 넣으면 짝지을지 물어봐요`) + (kept ? ` · 직접 넣은 다른 번호 ${kept}줄은 그대로예요` : ''), w: !!kept };
    }
    function cashBarHtml(c) {
        if (!c.cash || c.mode === 'edit') return '';
        const ind = c.ind || (c.ind = { on: false, key: '' }), nt = indNote(c), fn = c.fileNote, v = ind.draft != null ? ind.draft : ind.key;
        return `<div class="om-cashbar">
              <div class="om-cashbar-r">
                <label class="om-sw"><input type="checkbox" role="switch" data-cact="indon"${ind.on ? ' checked' : ''}><span>입력삭제 주소예요</span></label>
                <button type="button" class="om-btn sm" data-cact="file"${c.fileBusy ? ' disabled' : ''}>${c.fileBusy ? '파일 읽는 중…' : '택배 양식 파일 올리기'}</button>
                <input type="file" id="om-file" accept=".xlsx,.xls" hidden>
              </div>
              ${ind.on ? `<div class="om-f${ind.key && !indKeyOk(c) ? ' blank' : ''}"><div class="om-f-l"><label for="om-ind-key">주문자(구매자) 번호 <small>입력삭제 주문의 번호</small></label></div><input id="om-ind-key" type="tel" inputmode="tel" autocomplete="off" maxlength="16" placeholder="010-1234-5678" value="${esc(v)}" aria-describedby="om-ind-n"></div>` : ''}
              ${nt ? `<p class="om-barn${nt.w ? ' warn' : ''}" id="om-ind-n" role="note">${esc(nt.t)}</p>` : ''}
              ${fn ? `<p class="om-barn${fn.w ? ' warn' : ''}" id="om-file-n" role="status">${esc(fn.t)}</p>` : ''}
            </div>`;
    }
    // 켜짐 = 그 번호를 줄마다 넣음 · 꺼짐(또는 번호가 틀림) = 넣었던 번호만 되돌림 · 칸은 다시 그리지 않고 값만(초점 유지)
    function indApply(c) {
        const ok = indKeyOk(c), d = ok ? digits(c.ind.key) : '', key = c.ind && c.ind.key, f10 = CASH_FIELDS.find(x => x.i === 10), hit = ok && savedIndivLine(d);
        c.rows.forEach((r, ri) => {
            if (r.kind !== 'cash' || r.indiv) return;
            const cur = digits(r.cells[10]);
            if (ok && !r._indOff) {   // #900 1-H 「입력삭제」 체크를 끈 줄 = 아래 되돌림 길(넣은 번호만 되돌림 · 현금 그대로)
                if (r._k10typed && cur && cur !== d) return;   // 사람이 친 다른 번호
                if (r._ik == null) { r._ik0 = r.cells[10]; r._ib0 = r.cells[1]; }
                const oldK = r._ik != null ? r._ik : cur;
                if (!digits(r.cells[1]) || digits(r.cells[1]) === oldK) r.cells[1] = key;
                r.cells[10] = key; r._ik = d;
                if (hit) r._pairSaved = key; else delete r._pairSaved;
            } else if (r._ik != null) {
                if (cur === r._ik) r.cells[10] = r._ik0 || '';
                if (digits(r.cells[1]) === r._ik) r.cells[1] = r._ib0 || '';
                delete r._ik; delete r._ik0; delete r._ib0; delete r._pairSaved;
            } else return;
            const el = $(fid(ri, f10)); if (el) { el.value = getV(r, f10); touched(ri, f10); }
        });
    }
    // #900 1-H 스위치 켜고 번호를 넣은 카드 = 줄마다 「입력삭제」 체크(기본 켬) · 사람이 다른 구매자 번호를 친 줄은 안 보임(원래 안 바뀜)
    function indRowHtml(c, r, ri) {
        if (!c.cash || c.mode === 'edit' || r.kind !== 'cash' || r.indiv || !indKeyOk(c)) return '';
        const d = digits(c.ind.key), cur = digits(r.cells[10]); if (r._k10typed && cur && cur !== d) return '';
        return `<label class="om-indchk"><input type="checkbox" data-cact="indrow" data-ri="${ri}"${r._indOff ? '' : ' checked'}> <span>입력삭제 ${esc(c.ind.key)} 주소 줄 <small>끄면 현금 그대로</small></span></label>`;
    }
    // #900 1-C(대표 10/27) 「서비스」 = 입력삭제 주소 줄을 주문과 별개인 현금건으로(서버가 A칸 「… 드림!」 꼴 · 박스 대조·짝·자동 송장 등록 밖 · 택배사 양식엔 그대로 나감)
    //   보이는 줄 = 입력삭제 주소 줄이 될 줄(이미 주소 줄 · 스위치로 그 번호를 넣은 줄 · 카드 입력삭제 줄 번호와 K·B 가 같은 줄) 또는 이미 서비스인 줄 · 현금 손님 줄엔 안 보임(서버 400)
    function svcRowHtml(c, r, ri) {
        if (r.kind !== 'cash') return '';
        const keys = new Set(pairKeys(c).map(k => k.d)), willIndiv = r.indiv || r._ik != null || [r.cells[10], r.cells[1]].map(digits).some(d => keys.has(d));
        if (!r.service && !willIndiv) return '';
        return `<label class="om-indchk om-svcchk"><input type="checkbox" data-cact="svcrow" data-ri="${ri}"${r.service ? ' checked' : ''}> <span>서비스 <small>주문과 별개 · 박스 대조·운송장 등록 밖 · 택배는 나가요</small></span></label>`;
    }
    // #1003(대표 11/3) 「체험장」 = 체험장에서 받은 현금 주문 표시(메모함 알약 「현금 · 체험장」만 · 양식 A칸 「!」·for-ship·짝·자동 송장 무변경) · 현금 손님 줄만(입력삭제 주소 줄·서비스 줄·스위치로 주소 줄이 될 줄엔 안 보임)
    function expRowHtml(c, r, ri) {
        if (r.kind !== 'cash' || r.indiv || r.service || (r._ik != null && !r._indOff)) return '';
        return `<label class="om-indchk om-expchk"><input type="checkbox" data-cact="exprow" data-ri="${ri}"${r.exp_site ? ' checked' : ''}> <span>체험장 <small>체험장에서 받은 현금 주문 · 메모함 표시만(양식은 그대로)</small></span></label>`;
    }
    // 카드를 다시 그리되 칸을 치는 중이면 그 칸을 떠난 뒤(#857 · hintLoad 와 같은 꼴)
    function renderSoon(c) {
        const typing = () => { const ae = document.activeElement; return !!(ae && $('om-card').contains(ae) && /^(INPUT|TEXTAREA)$/.test(ae.tagName) && ae.type !== 'checkbox' && ae.type !== 'radio') || !!CAL.inp || !!(CAL.nat && CAL.nat.isConnected); };
        const go = () => { if (OM.card !== c) return; if (typing()) { setTimeout(go, 400); return; } renderCard(); };
        go();
    }
    function indToggle(c, on) {
        c.ind = c.ind || { on: false, key: '' }; c.ind.on = !!on;
        if (c.ind.draft != null) { c.ind.key = c.ind.draft; c.ind.draft = null; }
        indApply(c); renderCard();
        const t = on && !indKeyOk(c) ? $('om-ind-key') : $('om-card').querySelector('[data-cact="indon"]'); if (t) t.focus({ preventScroll: true });
    }
    function indCommit(el) {
        const c = OM.card; if (!c || !c.ind) return;
        const v = String(el.value || '').trim(), show = digits(v).length >= IND_MIN ? telShow(v) : v;
        c.ind.draft = null; if (el.value !== show) el.value = show;
        if (show === c.ind.key) return;
        const was = indKeyOk(c); c.ind.key = show; indApply(c); indPaint(c);
        if (was !== indKeyOk(c)) renderSoon(c);   // #900 1-H 번호가 맞게/틀리게 바뀜 = 줄마다 체크 칸이 생기거나 사라짐
    }
    function indPaint(c) {   // 안내 줄·빨강·저장 단추만 고침(다시 그리지 않음 = 다음 칸 초점 유지)
        const bar = $('om-card').querySelector('.om-cashbar'); if (!bar) return;
        const nt = indNote(c); let p = $('om-ind-n');
        if (nt) { if (!p) { p = document.createElement('p'); p.id = 'om-ind-n'; p.setAttribute('role', 'note'); const fld = bar.querySelector('.om-f'); if (fld) fld.after(p); else bar.appendChild(p); } p.className = 'om-barn' + (nt.w ? ' warn' : ''); p.textContent = nt.t; }
        else if (p) p.remove();
        const k = $('om-ind-key'); if (k) k.closest('.om-f').classList.toggle('blank', !!c.ind.key && !indKeyOk(c));
        const p1 = $('om-card').querySelector('[data-cact="p1go"]'); if (p1) p1.closest('.om-pair').hidden = indKeyOk(c);   // 켜고 번호 = #874 ① 묻기 숨김(다음 그리기 때 pairHtml 이 안 그림)
        const sv = $('om-card-save'); if (sv && !c.wait) { sv.innerHTML = saveLabel(blankN()); saveSync(sv); }
    }
    function onCardKey(e) { if (e.target && e.target.dataset && e.target.dataset.omcal && (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown') && !e.isComposing) { e.preventDefault(); calOpen(e.target); return; }   /* #1161 달력 칸 = Enter·Space·↓ 로 열림 */
        if (e.target && e.target.id === 'om-ind-key' && e.key === 'Enter' && !e.isComposing) { e.preventDefault(); indCommit(e.target); } if (e.target && e.target.dataset && (e.target.dataset.cact === 'orddate' || e.target.dataset.cact === 'cedate') && e.key === 'Enter' && !e.isComposing) { e.preventDefault(); e.target.blur(); } }   // #938
    function onCardChange(e) {
        const t = e.target; if (t && t.dataset && t.dataset.omnat && OM.card) { calNatChange(t); return; }   // #1166
        if (!t || t.id !== 'om-file') return;
        const f = t.files && t.files[0]; t.value = ''; if (f && OM.card) fileLoad(OM.card, f);
    }
    // 단가표 이름과 맞으면 그 글(꼬리 「2S사이즈로!」·「15과로!」 그대로) · 띄어쓰기만 다르면 단가표 이름으로 · 아니면 null(비워서 고르게)
    function optMatch(v) {
        v = String(v || '').trim(); const cat = OM.catalog || []; if (!v || !cat.length) return null;
        const has = n => cat.includes(n), FC = window.FinalOrderCore;
        if (FC && FC.dongBad && FC.dongBad(v)) return v;   // #1368 동봉물 꼴이 틀림(거꾸로 등) = 친 글 그대로 → 확인 줄에 바른 꼴 안내
        if (has(optBase(v))) return v;
        const dg0 = dongOf(v);   // #1368 동봉물 꼬리는 파일에 친 이름 그대로 살림
        const base = FC && FC.stripTail ? FC.stripTail(v, has) : v; if (has(base)) return base === v ? v : withOptTail(base, tailFits(base, optTail(v)) ? optTail(v) : '', dg0);
        const nz = s => String(s).replace(/\s+/g, ''), b0 = optBase(v), hit = cat.find(n => nz(n) === nz(b0));
        return hit ? withOptTail(hit, tailFits(hit, optTail(v)) ? optTail(v) : '', dg0) : null;
    }
    function fileRows(wb) {
        const H = (window.FinalOrderCore && FinalOrderCore.HEADERS) || FILE_HEADERS, nz = s => String(s == null ? '' : s).replace(/\s+/g, '');
        for (const name of wb.SheetNames || []) {
            const ws = wb.Sheets[name]; if (!ws) continue;
            const aoa = XLSX.utils.sheet_to_json(ws, { header: 1, raw: false, defval: '', blankrows: false });
            for (let hi = 0; hi < Math.min(aoa.length, 15); hi++) {
                const head = (aoa[hi] || []).map(nz), col = H.map(h => head.indexOf(nz(h)));
                if (col[3] < 0 || col[4] < 0 || col[8] < 0) continue;   // 수취인명·옵션정보·배송지
                const rows = []; let skip = 0;
                for (let i = hi + 1; i < aoa.length; i++) {
                    const a = aoa[i] || [], cells = col.map(ci => ci < 0 ? '' : String(a[ci] == null ? '' : a[ci]).trim());
                    if (!cells.some(Boolean)) continue;
                    if ((!cells[3] && !cells[8]) || /^(합계|총계|소계|계|total)$/i.test(nz(cells[0] || cells[3]))) { skip++; continue; }
                    rows.push(cells);
                }
                return { rows, skip, sheet: name };
            }
        }
        return { err: '택배 양식 머리줄(수취인명·옵션정보·배송지)을 못 찾았어요 · 최종발주 택배 양식 파일인지 확인해 주세요' };
    }
    function fileRow(cells) {
        const r = blankRow('cash');
        for (let i = 0; i < 13; i++) r.cells[i] = String(cells[i] == null ? '' : cells[i]).trim();
        r.cells[11] = '';   // 박스타입 = 입력x
        [1, 6, 7, 10].forEach(i => { const v = r.cells[i], d = digits(v); r.cells[i] = /^1\d{8,9}$/.test(d) && /^[\d\s.-]*$/.test(v) ? telShow('0' + d) : telShow(v); });   // 엑셀이 숫자로 읽어 앞 0 이 빠진 번호
        const q = Math.round(Number(String(r.cells[5]).replace(/[^\d.]/g, ''))); r.cells[5] = q > 0 ? String(q) : '';
        const o = r.cells[4], m = optMatch(o);
        if (m == null) { r.cells[4] = ''; if (o) r.check_why = ['파일 품목 「' + o.slice(0, 60) + '」은 단가표에 없어요 · 골라 주세요']; }
        else r.cells[4] = m;
        return r;
    }
    async function fileLoad(c, file) {
        if (OM.card !== c || c.fileBusy) return;
        const note = (t, w) => { c.fileNote = { t, w: !!w }; renderCard(); };
        if (!window.XLSX) { note('엑셀 읽는 도구를 못 불러왔어요 · 새로고침한 뒤 다시 올려 주세요', true); return; }
        if (!/\.xlsx?$/i.test(file.name || '')) { note('엑셀 파일(xlsx·xls)만 올릴 수 있어요', true); return; }
        if (file.size > 10 * 1024 * 1024) { note('파일이 너무 커요 · 10MB 까지예요', true); return; }
        c.fileBusy = true; renderCard();
        let got;
        try { got = fileRows(XLSX.read(await file.arrayBuffer(), { type: 'array' })); } catch (e) { got = { err: '엑셀 파일을 못 읽었어요 · 택배 양식 파일인지 확인해 주세요' }; }
        if (!OM.catalog) await loadCatalog();
        c.fileBusy = false; if (OM.card !== c) return;
        if (got.err) { note(got.err, true); return; }
        if (!got.rows.length) { note(`「${file.name}」에 넣을 줄이 없어요(받는 분·주소가 있는 줄이 없어요)`, true); return; }
        const keep = c.rows.map((r, i) => i).filter(i => !cashEmpty(c.rows[i]));   // 손대지 않은 빈 줄 = 파일 줄로 바꿈
        c.rows = keep.map(i => c.rows[i]); c.orig = keep.map(i => c.orig[i]);
        const room = Math.max(0, FILE_MAX - c.rows.length), take = got.rows.slice(0, room), over = got.rows.length - take.length;
        const add = take.map(fileRow), miss = add.filter(r => !r.cells[4]).length, at = c.rows.length;
        add.forEach(r => { c.rows.push(r); c.orig.push(clone(r)); });   // 파일 값 = 처음 값(↺ 기준)
        if (c.rows.length > CARD_PAGE) {   // #900 2-B 큰 카드 = 이번 파일 줄 안에서만 빈칸 있는 줄 먼저(손으로 넣은 앞 줄은 자리 그대로 · 줄·처음 값 같이 · 같은 무리 안 순서 그대로)
            const ix = c.rows.map((r, i) => i).slice(at), bl = i => rowBlank(c.rows[i]) ? 0 : 1; ix.sort((a, b) => bl(a) - bl(b) || a - b);
            const rows = c.rows.slice(0, at).concat(ix.map(i => c.rows[i])), orig = c.orig.slice(0, at).concat(ix.map(i => c.orig[i]));
            c.rows = rows; c.orig = orig; c.shown = CARD_PAGE;
        }
        c.fileN = (c.fileN || 0) + add.length; c.fileName = file.name;
        if (c.ind && c.ind.on) indApply(c);
        note(`「${file.name}」에서 ${add.length}줄을 넣었어요` + (miss ? ` · 품목을 못 맞춘 ${miss}줄은 골라 주세요` : '') + (got.skip ? ` · 빈·합계 줄 ${got.skip}개는 뺐어요` : '') + (over ? ` · ${FILE_MAX}줄이 넘어 ${over}줄은 못 넣었어요` : ''), miss || over);
        let k = 0; const list = add.filter(r => String(r.cells[8] || '').trim());   // 주소 확인 = 두 줄씩(줄이 많아도 한꺼번에 안 부름)
        const next = () => { if (OM.card !== c || k >= list.length) return; const i = c.rows.indexOf(list[k++]); (i >= 0 ? addrRun(i) : Promise.resolve()).catch(() => {}).then(next); };
        next(); next();
    }
    // 서버 한 번 저장 = 60줄까지 → 넘으면 60줄씩 차례로 · 중간에 실패 = part(앞에서 저장된 줄 수·저장 결과)
    // #1153 「택배 양식 구매자 연락처」 = 고쳤을 때만 PUT 에 out_k(지움 = null) · 안 고쳤으면 칸 자체를 안 보냄(서버 = 그대로)
    const outkBody = (o, r) => { if (!o || !r || r.kind !== 'cash') return {}; const a = String(o.out_k_set || '').trim(), b = String(r.out_k_set || '').trim(); return a === b || (digits(a) && digits(a) === digits(b) && !/[^0-9\s-]/.test(b)) ? {} : { out_k: b ? telShow(b) : null }; };   /* 번호 아닌 글은 그대로 보내 서버 400 문구로 */
    async function saveRows(c, rows) {
        const body = part => ({ raw: c.raw || (c.fileName ? '택배 양식 파일 ' + c.fileName : ''), tags: c.tags || [], source: c.source || 'manual', rows: part.map(outRow) });
        if (rows.length <= SAVE_CHUNK) return API.save(body(rows));
        const saved = [];
        for (let i = 0; i < rows.length; i += SAVE_CHUNK) {
            const res = await API.save(body(rows.slice(i, i + SAVE_CHUNK)));
            if (!res.ok) return i ? Object.assign({}, res, { part: { n: i, saved } }) : res;
            (res.body && Array.isArray(res.body.rows) ? res.body.rows : []).forEach(x => saved.push(x));
        }
        return { ok: true, status: 200, body: { ok: true, rows: saved } };
    }
    // 문자 대화에서: 그 글로 바로 정리 → 카드(저장 전엔 DB 0)
    function fromText(text, o) {
        o = o || {};
        open({ noFocus: true });
        runPreview({ text: String(text || '').trim().slice(0, 4000), tags: o.tags || [], source: o.threadId ? 'sms:' + o.threadId : 'manual', phone: o.phone || '', threadId: o.threadId || '' });
    }

    window.AkmOrderMemo = { open, close, fromText, fillFromSms, appendFromSms, isOpen: () => !!(OM.el && !OM.el.hidden), _t: { normRow, outRow, putBody, blanksOf, toIso } };
})();
// #1460 수량 칸에 직접 친 숫자도 색 따라감(화면만)
document.addEventListener('input', e => { const t = e.target, w = t && t.parentElement; if (!w || !w.classList || !w.classList.contains('om-step') || t.tagName !== 'INPUT') return; const n = parseInt(t.value, 10) || 0; w.classList.toggle('q5', n >= 5); w.classList.toggle('q2', n >= 2 && n < 5); });
