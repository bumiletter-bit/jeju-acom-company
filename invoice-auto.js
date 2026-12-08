// #838-1 자동 송장 등록 — 1단계(외부 쓰기 0) · 설계 정본 docs/838/838-자동송장등록-시공설계(정본).md · 화면 계약 docs/838/838-api.md
//   POST /api/agent-office/invoice-auto/match    (로그인 누구나) = CJ(LOIS) 운송장 시트 xlsx(base64 JSON) → 3채널 「불러오기」 재조회(읽기) → 짝 맞추기 → 카드 JSON 저장
//                                                  + 같은 호출에서 delivery_shipments 색인(종전 /api/delivery/shipments/upload 와 같은 upsert · 종전 길 유지)
//   POST /api/agent-office/invoice-auto/register (직원 전부 · 세무사 X · #858) = 짝 결과 + 선택 → 멱등 열쇠로 「전송 준비」 저장 → {dry:false} + 설정 invoice_auto.send_enabled true 일 때만 3채널 발송처리(#838-4)
//   GET  /api/agent-office/invoice-auto/manual/:id (로그인) = 실패·모름·수기 줄 엑셀(네이버 시트 「발송처리」 = 센터 엑셀 일괄발송 꼴 · 그 밖 시트 「쿠팡·자사몰」)
//   #838-4 전송 단위·멱등 열쇠 = 네이버 productOrderId · 쿠팡 shipmentBoxId(상자 안 옵션마다 한 줄 · 같은 송장) · 카페24 order_id|order_item_code(보낼 때 order_id+운송장으로 묶음 · 한 주문 품목이 다른 거래처면 운송장이 달라서)
//   · 보내기 전에 줄을 집는다(state ready → sending · RETURNING) · 결과 = sent / failed(사유) / unknown(응답에 없음·연결 끊김 = 다시 안 보냄 · 사람이 채널 화면 확인) · already = sent·sending·unknown 만
//   · 공식 바디·코드값 = docs/838/838-api-외부.md(워커2) · 카페24 CJ 코드는 설정 invoice_auto.cafe24_carrier_code(코드에 안 박음 · 없으면 카페24 전송 거절)
//   표 invoice_auto_runs(실행 · 90일 · 손님 이름은 가림·번호 끝 4자리만·주소 0) · invoice_auto_items(주문당 한 줄 = 채널:주문번호 PK · 두 번 등록 막기)
//   🔴 짝 규칙 = 오매칭 > 미매칭(메모리 jeju-invoice-matching-policy): 받는분 이름+번호+주소 셋 다 같을 때만 자동 · 모르면 할 일(todo) · 최종발주 판정·산출 무접촉
'use strict';

const PLACEHOLDER = new Set(['01000000000', '0000000000', '00000000000']);
const dg = v => String(v == null ? '' : v).replace(/\D/g, '');
const normName = v => String(v == null ? '' : v).replace(/\s+/g, '');
const normAddr = v => String(v == null ? '' : v).replace(/\s+/g, '').replace(/[(),.\-]/g, '');
const validTel = d => d.length >= 8 && !PLACEHOLDER.has(d);
// #1368 동봉물 꼬리(「… -동봉물 이름」 · 우리 양식 옵션 칸에만 있음) = final-order-core.js splitDong 과 같은 꼴로 먼저 뗌(「동봉물」 글자 없으면 그대로)
const dongTailOff = s => (/동봉물/.test(s) ? require('./public/final-order-core.js').splitDong(s).base : s);
// 상품 글 비교 꼴 = 공백·괄호 밖 기호 제거 + 끝 요청 꼬리(「 S사이즈로!」 「 17과로!」) 뗌
const normProd = v => dongTailOff(String(v == null ? '' : v)).replace(/\s+(?:\d{1,2}\s*[~∼～〜-]\s*\d{1,2}과로|[^\s]*로)!+$/, '').replace(/[\s·]/g, '').toLowerCase();
function maskName(n) { const s = String(n || '').replace(/\s+/g, ''); if (!s) return ''; if (s.length <= 1) return s; if (s.length === 2) return s[0] + '*'; return s[0] + '*'.repeat(s.length - 2) + s[s.length - 1]; }
function maskRecipient(name, tel) { const t = dg(tel); return [maskName(name), t.length >= 4 ? '끝 ' + t.slice(-4) : ''].filter(Boolean).join(' · '); }

// 채널 행 → 공통 주문 꼴(종전 불러오기 함수 출력 그대로 받음)
function normOrders(channel, rows) {
    const out = [];
    for (const r of (rows || [])) {
        let o = null;
        if (channel === 'naver') o = { order_key: String(r._pid || ''), box_id: String(r._pid || ''), name: r['수취인명'], tel: r['수취인연락처1'], tel2: r['수취인연락처2'], addr: r['통합배송지'], buyer: r['구매자연락처'], option: r['옵션정보'], qty: r['수량'] };
        else if (channel === 'coupang') o = { order_key: String(r._shipmentBoxId || r._orderId || '') + '|' + String(r._vendorItemId || ''), box_id: String(r._shipmentBoxId || ''), order_id: String(r._orderId || ''), vendor_item_id: String(r._vendorItemId || ''), name: r['수취인이름'], tel: r['수취인전화번호'], addr: r['수취인 주소'], buyer: r['구매자전화번호'], option: r['노출상품명(옵션명)'] || r['등록상품명'], qty: r['구매수(수량)'] };
        else if (channel === 'cafe24') o = { order_key: String(r._orderId || '') + '|' + String(r._itemCode || ''), box_id: String(r._orderId || ''), order_id: String(r._orderId || ''), item_code: String(r._itemCode || ''), name: r['수령인'], tel: r['수령인 휴대전화'], addr: r['수령인 주소(전체)'], buyer: r['주문자 휴대전화'], option: r['주문상품명(세트상품 포함)'], qty: r['수량'] };
        if (o && channel === 'naver' && r._store === 'biz') o.store = 'biz';   // #1253 직영몰 주문 표식(화면 표시 갈래만 · 짝 맞추기·보내기 무관 · 스마트스토어 행은 칸 없음)
        if (!o || !o.order_key || o.order_key === '|') continue;
        o.channel = channel; o.qty = Math.max(1, parseInt(o.qty, 10) || 1); o.option = String(o.option || '').trim();
        o.kName = normName(o.name); o.kTel = dg(o.tel); o.kAddr = normAddr(o.addr); o.kBuyer = dg(o.buyer);
        o.key = [o.kName, o.kTel, o.kAddr].join('|');
        out.push(o);
    }
    return out;
}
// 운송장 줄(LOIS 파서 출력 tr·nm·tel·ad·op·q·sn·stel) → 공통 꼴
function normShips(rows, partner) {
    return (rows || []).filter(x => x && dg(x.tr).length >= 10).map(x => ({
        tracking: dg(x.tr), partner: x.partner || partner || '?', name: x.nm, tel: x.tel, addr: x.ad, product: String(x.op || '').trim(), sender: String(x.sn || ''), senderTel: dg(x.stel),
        key: [normName(x.nm), dg(x.tel), normAddr(x.ad)].join('|'), cash: /[!！]/.test(String(x.sn || '')),
    }));
}
// #1051 화면 표시용 거래처 이름(partner_label) — 파일 이름 괄호가 있으면 그것 · 없으면(CJ 「파일접수 상세내역_…」) 운송장 상품명을 그날 단가표 거래처와 대조해 과반 · 못 정하면 ''
//   🔴 표시 전용 — partner(색인 lois.upsert · normShips · 짝)에는 안 넣음(추정값이 송장 색인·짝으로 흐르지 않게)
const shortPartnerName = name => { const s = String(name == null ? '' : name).replace(/\([^)]*\)/g, '').replace(/농협/g, '').trim(); return s || String(name || '').trim(); };   // final-order-core.js shortPartner 와 같은 꼴
function partnerGuess(rows, byPartner) {
    const ps = Object.keys(byPartner || {}); if (!ps.length || !(rows || []).length) return '';
    const sets = ps.map(p => [p, new Set((byPartner[p] || []).map(normProd))]);
    const votes = new Map(); let n = 0;
    for (const r of rows) {
        const k = normProd(r && r.op); if (!k) continue; n++;
        const hit = sets.filter(([, s]) => s.has(k)).map(([p]) => p);
        if (hit.length === 1) votes.set(hit[0], (votes.get(hit[0]) || 0) + 1);   // 두 거래처에 같은 이름이면 표 안 셈
    }
    const top = [...votes.entries()].sort((a, b) => b[1] - a[1]);
    if (!top.length || top[0][1] * 2 <= n || (top[1] && top[1][1] === top[0][1])) return '';   // 줄 과반을 못 넘으면 모름
    return shortPartnerName(top[0][0]);
}
// 주문 옵션 ↔ 운송장 상품명(시트2 상품명 = 우리 양식 옵션정보 = 단가표 이름 · 채널 옵션 글은 더 길다) — 한쪽이 다른 쪽을 품을 때만 같음
function prodMatch(orderOpt, shipProd) {
    const a = normProd(orderOpt), b = normProd(shipProd);
    if (!a || !b) return false;
    if (a === b || a.includes(b)) return true;
    const tail = normProd(String(orderOpt).split(/[:：]/).pop());   // 「… / 상품 및 과수: 하우스감귤 가정용 - 3kg(소과)」 의 마지막 칸
    return !!tail && tail.length >= 4 && (tail === b || b.includes(tail));
}

// #841(대표 10/25 첫 실등록): 채널 옵션 「…하우스감귤 가정용 - 4.5kg(로얄과)」 ↔ 운송장 상품명 = 단가표 이름 「고당도 하우스감귤 / 상품 및 과수: 가정용 - 4.5kg(로얄과)」 는 글자 포함으로 안 맞음
//   → 최종발주·송장변환과 같은 품목 변환(app.js matchProduct · price-check.js optionKey 경유 · 전체 이름 일치만)으로 단가표 이름을 구해 같을 때도 같은 품목(새 넓은 규칙 없음)
let _pc; function pcMod() { if (_pc === undefined) { try { _pc = require('./price-check.js'); } catch (e) { _pc = null; } } return _pc; }
function canonOf(text, pricingNames) {
    const m = pcMod(); if (!m || typeof m.optionKey !== 'function' || !String(text || '').trim()) return '';
    try { const r = m.optionKey([String(text)], Array.isArray(pricingNames) ? pricingNames : []); return r && r.by === 'match' ? normProd(r.label) : ''; } catch (e) { return ''; }
}
// #858(대표 10/26 김*윤 3218 · 김*수 8739): 마지막 칸 「가정용 - 3kg(로얄과 2S~M)」 은 유라·타이벡 둘 다라 글자 비교가 두 장 다 맞힘 → 양쪽 다 단가표 이름이 나오면 그것만 봄(좁히기만) · 한쪽이라도 못 읽으면 종전 글자 비교
const prodHit = (o, s) => (o.canon && s.canonReal) ? o.canon === s.canon : (prodMatch(o.option, s.product) || (!!o.canon && o.canon === s.canon));

// 짝 맞추기(순수 함수 · 검증이 바로 부름) — 정본 2절 규칙표 · pricingNames = 그날 단가표 이름(#841 · 없으면 종전 글자 비교만 + 표준명)
// #894 F2 indivKeys(있으면) = 그날 최종발주가 입력삭제로 뺀 주문 「채널:주문 열쇠」 — 그 주문은 받는 분 키 짝에서 빼고 입력삭제 길(구매자 번호)로만
//   (같은 분이 집으로 받는 일반 주문 박스가 받는 분·번호·주소가 같은 입력삭제 주문에 붙지 않게 + 같은 품목 나눔에서 「남은 박스 수가 딱 맞는 주문 하나」 우선 · 둘 다 IND 있을 때만 · 없으면 종전 그대로)
// #938(대표 11/1) holdKeys(있으면) = 그날 최종발주가 「오늘 안 나감」으로 뺀 주문(날짜 지정 등) — 오늘 운송장을 안 붙임(같은 구매자 다른 주문의 주소 줄·같은 집 운송장이 뒤 날짜 주문에 붙어 먼저 발송처리되던 틈) · 없으면 종전 그대로
// #965(대표 11/2 「구매자 기준」) memoAddr = 그날 메모함 주소 줄 [{ name, tel, k, block }] — 운송장에 구매자 번호(K)가 없어 보내는 분 번호(B)가 K 와 다르면 입력삭제 주문을 못 찾던 것
//   남은 운송장의 받는 분 이름+번호로 주소 줄을 찾아 K 가 정확히 하나일 때만 그 K = 이 운송장의 구매자(입력삭제 주문 구매자일 때만) · 현금·서비스 줄(block)과 같은 받는 분이거나 K 가 둘이면 안 묶음 · IND 없는 날·memoAddr 없음 = 종전 그대로
function memoBuyerMap(memoAddr) {
    const m = new Map(); for (const r of (Array.isArray(memoAddr) ? memoAddr : [])) { const key = normName(r.name) + '|' + dg(r.tel); if (key.startsWith('|') || key.endsWith('|')) continue; const v = m.get(key) || { ks: new Set(), block: false, obs: new Set() }; if (r.block) v.block = true; else { if (validTel(dg(r.k))) v.ks.add(dg(r.k)); if (validTel(dg(r.ob))) v.obs.add(dg(r.ob)); } m.set(key, v); }   /* #1146 obs = 그 받는 분 주소 줄의 양식 B(처음 보내는 분 번호) */
    return m;
}
// #1147(대표 11/14) memoGuard = 그날 짝 지은 주소 줄(pair_orig 있음 · 최종발주 「오늘 씀」 전 줄 포함 · 표식 없어도 읽음) — 묶기엔 안 쓰고 「이 운송장은 보내는 분 번호 주인 것이 아님」 막이에만
//   ordersPartial = 채널 하나라도 조회 실패(주문 목록이 덜 옴) → 주문 목록이 온전해야 안전한 갈래(#965 「보내는 분 번호가 그날 구매자 아님」 묶기 · #1145 「그 구매자 주문 하나뿐」)는 끔
function matchShipments({ ships, orders: ordersAll, pricingNames, indivKeys, holdKeys, memoAddr, memoGuard, ordersPartial, swap }) {
    const HOLD = new Set(Array.isArray(holdKeys) ? holdKeys.map(String) : []), orders = HOLD.size ? ordersAll.filter(o => !HOLD.has(o.channel + ':' + o.order_key)) : ordersAll;
    const IND = indivKeys instanceof Set ? indivKeys : new Set(Array.isArray(indivKeys) ? indivKeys.map(String) : []);
    for (const o of orders) if (o.canon === undefined) o.canon = canonOf(o.option, pricingNames);
    // #1385 행사 품목 바꿔 잡기(그 발송일에 쓰는 짝만 넘어옴) — 최종발주가 「3kg 로얄과」 주문을 「4kg 로얄과」 줄로 내보낸 날은 주문 쪽 단가표 이름도 같은 짝으로 바꿔 운송장 상품명과 견줌(주문 옵션 글·손님 안내는 그대로)
    if (Array.isArray(swap) && swap.length) { const SW = new Map(swap.map(p => [normProd(p.from), normProd(p.to)])); for (const o of orders) if (o.canon && !o.swapped && SW.has(o.canon)) { o.canon = SW.get(o.canon); o.swapped = true; } }
    for (const s of ships) if (s.canon === undefined) { const c = canonOf(s.product, pricingNames); s.canonReal = !!c; s.canon = c || normProd(s.product); }
    const byT = (a, b) => (a.tracking < b.tracking ? -1 : a.tracking > b.tracking ? 1 : 0);
    const cash = ships.filter(s => s.cash).sort(byT), live = ships.filter(s => !s.cash).sort(byT);
    const assign = new Map();   // order_key → { o, ships:[], rule, todo?:[ships] }
    const give = (o, list, rule) => { const a = assign.get(o.channel + ':' + o.order_key) || { o, ships: [], rule }; a.ships.push(...list); a.rule = a.rule || rule; assign.set(o.channel + ':' + o.order_key, a); };
    const ordersBy = new Map(); for (const o of orders) { if (IND.has(o.channel + ':' + o.order_key)) continue; if (!ordersBy.has(o.key)) ordersBy.set(o.key, []); ordersBy.get(o.key).push(o); }   // #894 F2
    const shipsBy = new Map(); for (const s of live) { if (!shipsBy.has(s.key)) shipsBy.set(s.key, []); shipsBy.get(s.key).push(s); }
    const leftover = [];   // 셋 다 맞는 주문이 없는 운송장
    const todos = [];      // { o, rule, options:[ships] }
    const distribute = (os, ss, rule) => {   // 같은 품목 여러 주문 = 아무거나 1개씩(주문 수량만큼 차례로 · 남으면 마지막 주문 나머지 박스)
        let i = 0; os.forEach(o => { const take = ss.slice(i, i + o.qty); i += take.length; if (take.length) give(o, take, rule); });
        if (i < ss.length) { const last = os.filter(o => assign.has(o.channel + ':' + o.order_key)).pop() || os[os.length - 1]; give(last, ss.slice(i), rule); }
    };
    for (const [key, ss] of shipsBy) {
        const os = ordersBy.get(key) || [];
        if (!os.length) { leftover.push(...ss); continue; }
        if (os.length === 1) { const o = os[0]; give(o, ss, ss.length === o.qty ? (ss.length > 1 ? 'auto_multi' : 'auto') : 'auto_qty_diff'); continue; }
        const prods = new Set(os.map(o => normProd(o.option)));
        if (prods.size === 1) { const exact = os.filter(o => o.qty === ss.length); if (IND.size && ss.length < os.reduce((n, o) => n + o.qty, 0) && exact.length === 1) { give(exact[0], ss, 'same_item_qty'); continue; } distribute(os, ss, 'same_item_any'); continue; }   // #894 F2 운송장이 모자랄 때 수량 딱 맞는 주문 하나 = 그 주문
        // 같은 분 다른 품목 = 운송장 상품명으로 가름 · 운송장마다 맞는 「품목 묶음」이 정확히 하나여야(아니면 그 열쇠 주문 전부 할 일)
        const groups = new Map(); let bad = false;
        for (const s of ss) {
            const hit = os.filter(o => prodHit(o, s)); const hp = new Set(hit.map(o => normProd(o.option)));
            if (hp.size !== 1) { bad = true; break; }
            const gk = [...hp][0]; if (!groups.has(gk)) groups.set(gk, { os: hit, ss: [] }); groups.get(gk).ss.push(s);
        }
        if (bad) {   // #841 ② 그래도 모르면 할 일 — 이 주문 품목에만 맞는 운송장이 딱 1장이고 주문 수량 1 이면 미리 골라 둠(확인 필요 · 사람이 [등록] 전 봄)
            os.forEach(o => {
                const mine = ss.filter(s => prodHit(o, s) && os.every(x => !prodHit(x, s) || normProd(x.option) === normProd(o.option)));
                const solo = os.filter(x => normProd(x.option) === normProd(o.option)).length === 1;
                const sg = (o.qty === 1 && solo && mine.length === 1) ? mine[0].tracking : null;
                todos.push({ o, rule: 'todo_product', options: ss, suggest: sg, suggest_why: sg ? '확인 필요 — 품목이 같은 운송장 1장' : null });
            });
            continue;
        }
        for (const g of groups.values()) { if (g.os.length === 1) { give(g.os[0], g.ss, 'by_product'); continue; } const exact = g.os.filter(o => o.qty === g.ss.length); if (IND.size && g.ss.length < g.os.reduce((n, o) => n + o.qty, 0) && exact.length === 1) give(exact[0], g.ss, 'same_item_qty'); else distribute(g.os, g.ss, 'same_item_any'); }   // #894 F2
    }
    // 입력삭제(주문 통째 개별 주소 = 현금파일 줄로 나감): 운송장이 안 붙은 주문 → 같은 구매자 번호(시트2 보내는분 전화)로 나간 남은 운송장
    const todoKeys = new Set(todos.map(t => t.o.channel + ':' + t.o.order_key));
    const trackless = orders.filter(o => !assign.has(o.channel + ':' + o.order_key) && !todoKeys.has(o.channel + ':' + o.order_key) && validTel(o.kBuyer));
    const tlByBuyer = new Map(); for (const o of trackless) { if (!tlByBuyer.has(o.kBuyer)) tlByBuyer.set(o.kBuyer, []); tlByBuyer.get(o.kBuyer).push(o); }
    const used = new Set();
    // #1145(대표 11/14) 품목을 바꾼 입력삭제(주소 줄 품목 ≠ 주문 품목) = 운송장 받는 분(이름+번호)의 메모함 주소 줄이 이 주문 구매자 번호(K) 하나에만 걸려 있고 그 줄 품목 = 운송장 품목이면 맞는 것으로
    //   🔴 좁게(오매칭 > 미매칭): 현금·서비스 줄(block)과 같은 받는 분 · K 가 둘 · 그날 그 구매자 주문이 둘 이상 = 안 넓힘(종전 할 일 카드) · 주문 품목 운송장이 있으면 그것 먼저
    const memoItems = new Map();
    if (IND.size && Array.isArray(memoAddr)) for (const r of memoAddr) {
        const key = normName(r.name) + '|' + dg(r.tel); if (key.startsWith('|') || key.endsWith('|')) continue;
        const v = memoItems.get(key) || { ks: new Set(), block: false, prods: new Set(), canons: new Set() };
        if (r.block) v.block = true; else { if (validTel(dg(r.k))) v.ks.add(dg(r.k)); const p = normProd(r.opt); if (p) { v.prods.add(p); const cn = canonOf(r.opt, pricingNames); if (cn) v.canons.add(cn); } }
        memoItems.set(key, v);
    }
    const memoHit = (o, s) => {
        const v = memoItems.get(normName(s.name) + '|' + dg(s.tel)); if (!v || v.block || v.ks.size !== 1 || !v.ks.has(o.kBuyer)) return false;
        const sp = normProd(s.product); if (!sp || !(v.prods.has(sp) || (s.canonReal && v.canons.has(s.canon)))) return false;
        return !ordersPartial && !ordersAll.some(x => x !== o && x.kBuyer === o.kBuyer);   /* #1147 채널 조회 실패 = 그 구매자 다른 주문이 빠졌을 수 있어 안 넓힘 · 워커2 점검: 그날 그 구매자 주문이 이 주문 하나뿐일 때만(여럿 = 도는 순서에 따라 다른 품목 주문에 붙음 → 종전 prodHit 만) */
    };
    const itemOk = (o, s) => prodHit(o, s) || memoHit(o, s);
    // #965 남은 운송장의 구매자(메모함 주소 줄 K) — 입력삭제 주문 구매자일 때만
    if (IND.size && Array.isArray(memoAddr) && memoAddr.length) {
        const mm = memoBuyerMap(memoAddr), indB = new Set(orders.filter(o => IND.has(o.channel + ':' + o.order_key)).map(o => o.kBuyer).filter(validTel)), allB = new Set(ordersAll.map(o => o.kBuyer).filter(validTel));   // allB = 보류 포함 그날 주문 전체 구매자
        for (const s of leftover) { const v = mm.get(normName(s.name) + '|' + dg(s.tel)); if (!v) continue; if (v.block || v.ks.size > 1) { if (indB.has(s.senderTel) === false) s._kbWhy = v.block ? '같은 받는 분 현금·서비스 줄이 메모함에 있어 구매자로 안 묶었어요' : '같은 받는 분 줄이 메모함에 구매자 여럿이라 안 묶었어요'; continue; } const k = [...v.ks][0]; if (k && indB.has(k)) { if (s.senderTel === k || (!ordersPartial && !allB.has(s.senderTel)) || (v.obs && v.obs.has(s.senderTel))) s._kb = k; else s._kbWhy = '보내는 분 번호가 그날 다른 주문의 구매자라 메모함 구매자로 안 묶었어요'; } }   // 🔴 다른 사람 주문의 운송장을 뺏지 않음(워커3 재현 · 안 묶인 줄은 extra·unmatched·카드로 드러남)
    }
    // #1147 처음 B(양식 보내는 분 번호)로 나간 짝 주소 줄 운송장 = 그 번호 주인의 주문엔 안 붙임(memoAddr 를 못 읽은 날 · 구매자 K 주문이 안 왔거나 묶기 못 한 날 · 오매칭 > 미매칭)
    //   받는 분(이름+번호)이 같은 주소 줄의 양식 B = 이 운송장 보내는 분 번호이고, 그 받는 분 줄의 구매자(K)에 이 번호가 없을 때만 · 보통 주문(보내는 분 = 구매자 본인) 무관
    const gm = memoBuyerMap([].concat(Array.isArray(memoAddr) ? memoAddr : [], Array.isArray(memoGuard) ? memoGuard : []));
    if (gm.size) for (const s of leftover) { const v = gm.get(normName(s.name) + '|' + dg(s.tel)); if (v && v.ks.size && v.obs.has(s.senderTel) && !v.ks.has(s.senderTel)) { s._notB = true; if (!s._kb && !s._kbWhy) s._kbWhy = '메모함에서 다른 구매자 주문에 짝지은 주소 줄(처음 넣은 보내는 분 번호)이라 그 번호 주인 주문에 안 붙였어요'; } }
    const buyerOfShip = s => s._kb || (s._notB ? '' : s.senderTel);
    for (const [buyer, osAll] of tlByBuyer) {
        const cand = leftover.filter(s => s.senderTel === buyer && !s._notB && (!s._kb || s._kb === buyer) && !used.has(s.tracking)), candI = leftover.filter(s => buyerOfShip(s) === buyer && !used.has(s.tracking)); if (!cand.length && !candI.length) continue;   // cand = 종전(구매자 번호로 나간 줄) · candI = + 메모함 K 로 찾은 줄(입력삭제 주문에만)
        // #900 1-F·1-G(대표 10/27) 그날 최종발주가 넘긴 입력삭제 주문(IND)만 = 주문마다 1장 · 주문 주소와 같은 줄 먼저(indiv_store_addr) · 나머지는 남은 줄에서 서로 다른 1장(indiv_any) · 할 일 안 냄
        //   자사몰 입력삭제(개인결제창 꼴) = 품목 안 봄(그 번호 자사몰 1건이면 품목 무시 · 2건 이상이면 품목 맞는 줄 먼저 → 없으면 아무 줄) · 네이버·쿠팡 = 품목 맞는 줄만
        //   IND 없는 날(옛 화면·빈 localStorage)·IND 밖 주문 = 아래 종전 길 그대로(뒤 날짜 주문과 섞일 수 있어 할 일)
        const osI = IND.size ? osAll.filter(o => IND.has(o.channel + ':' + o.order_key)) : [], os = osI.length ? osAll.filter(o => !osI.includes(o)) : osAll;
        if (osI.length) {
            const c24n = osI.filter(o => o.channel === 'cafe24').length, ord = osI.filter(o => o.channel !== 'cafe24').concat(osI.filter(o => o.channel === 'cafe24'));   // 품목 맞춰야 하는 주문 먼저 · 자사몰(품목 안 봄) 나중
            // #965 1차 = 구매자 번호로 나간 줄(cand · 종전과 같은 선택) → 그래도 못 받은 입력삭제 주문만 2차 = 메모함 K 로 찾은 줄 · 종전에 이 주문이 쓰던 줄이 남아 IND 밖 주문으로 넘어가지 않게(워커3 재현)
            let src = cand; const pool = () => src.filter(s => !used.has(s.tracking));
            const mineOf = o => { const p = pool(); if (o.channel !== 'cafe24') { const ph = p.filter(s => prodHit(o, s)); return ph.length ? ph : p.filter(s => memoHit(o, s)); }   /* #1145 품목을 바꾼 입력삭제 = 주문 품목 운송장이 없을 때만 메모함 주소 줄 품목 */ const p2 = p.filter(s => !os.some(x => prodHit(x, s))); if (c24n === 1) return p2; const h = p2.filter(s => prodHit(o, s)); return h.length ? h : p2; };   // 자사몰 = 다른 주문(목록 밖) 품목 운송장은 안 집음
            const got = new Set(), passes = candI.length > cand.length ? [cand, candI] : [cand];
            passes.forEach((list, pi) => { src = list; const last = pi === passes.length - 1;
                for (const o of ord) { if (got.has(o)) continue; const same = mineOf(o).filter(s => normAddr(s.addr) === o.kAddr); if (same.length) { used.add(same[0].tracking); give(o, [same[0]], 'indiv_store_addr'); got.add(o); } }
                for (const o of ord) { if (got.has(o)) continue; const m = mineOf(o); if (m.length) { used.add(m[0].tracking); give(o, [m[0]], 'indiv_any'); got.add(o); }
                    else if (last && o.channel === 'cafe24' && pool().length) { todos.push({ o, rule: 'todo_pick', options: pool(), suggest: null, suggest_why: null }); todoKeys.add(o.channel + ':' + o.order_key); } }   // 남은 게 다른 주문 품목뿐 = 사람이 고름(종전 꼴)
            });
        }
        for (const o of os) {
            const mine = cand.filter(s => !used.has(s.tracking) && prodHit(o, s)); if (!mine.length) continue;
            // 그 구매자의 운송장 안 붙은 주문 가운데 같은 품목이 둘 이상이면 어느 주문 것인지 모름(지정발송일 주문과 섞일 수 있음) → 할 일
            const rivals = os.filter(x => x !== o && prodHit(x, mine[0]));
            if (rivals.length) {   // #841 ② 주문 주소와 같은 운송장이 1장이고 같은 주소의 맞수 주문이 없을 때만 미리 고름
                const sameAddr = mine.filter(s => normAddr(s.addr) === o.kAddr);
                const sg = sameAddr.length === 1 && !rivals.some(x => x.kAddr === o.kAddr) ? sameAddr[0].tracking : null;
                todos.push({ o, rule: 'todo_pick', options: mine, suggest: sg, suggest_why: sg ? '확인 필요 — 주문 주소와 같은 운송장 1장' : null }); todoKeys.add(o.channel + ':' + o.order_key); continue;
            }
            const store = mine.find(s => normAddr(s.addr) === o.kAddr);
            const pick = store || mine[0]; used.add(pick.tracking);
            give(o, [pick], store ? 'indiv_store_addr' : 'indiv_any');
        }
    }
    // #937(대표 11/1) 입력삭제(IND) 주문인데 운송장 0 = 조용히 넘기지 않고 할 일 카드(종전 = 「운송장 없는 주문」 숫자에만 → 배송준비로 남아 다음 발주에 또 잡힐 수 있음)
    //   새 자동 짝 없음 · 후보 = 그 구매자의 남은 운송장 중 품목 맞는 줄(상한 20) · 없으면 빈 목록(화면 = 고르기 없이 「채널에서 직접」 · 등록을 막지 않음)
    orders.filter(o => IND.has(o.channel + ':' + o.order_key) && !assign.has(o.channel + ':' + o.order_key) && !todoKeys.has(o.channel + ':' + o.order_key)).forEach(o => {
        const options = validTel(o.kBuyer) ? leftover.filter(s => !used.has(s.tracking) && buyerOfShip(s) === o.kBuyer && itemOk(o, s)).slice(0, 20) : [];   // #1145 후보도 같은 판정
        todos.push({ o, rule: 'todo_indiv_none', options, suggest: null, suggest_why: null, why: '입력삭제 주문인데 운송장을 못 찾았어요 · 거래처 파일을 다 올렸는지·그날 주소 줄이 나갔는지 확인' }); todoKeys.add(o.channel + ':' + o.order_key);
    });
    const assignedBuyers = new Set([...assign.values()].map(a => a.o.kBuyer).filter(validTel));
    const todoTr = new Set(); todos.forEach(t => t.options.forEach(s => todoTr.add(s.tracking)));
    const extra = [], unmatched = [];
    for (const s of leftover) {
        if (used.has(s.tracking) || todoTr.has(s.tracking)) continue;
        if (validTel(buyerOfShip(s)) && assignedBuyers.has(buyerOfShip(s))) extra.push(s); else unmatched.push(s);
    }
    // #841 손질(워커3 점검): 미리 고른 운송장이 이미 다른 주문에 붙었거나(assign·입력삭제 used) 두 할 일이 같은 장을 골랐으면 미리 고르기를 뺀다
    const taken = new Set(used); assign.forEach(a => a.ships.forEach(s => taken.add(s.tracking)));
    const sgN = new Map(); todos.forEach(t => { if (t.suggest) sgN.set(t.suggest, (sgN.get(t.suggest) || 0) + 1); });
    todos.forEach(t => { if (t.suggest && (taken.has(t.suggest) || sgN.get(t.suggest) > 1)) { t.suggest = null; t.suggest_why = null; } });
    return { assign: [...assign.values()], todos, cash, extra, unmatched };
}

// 응답 꼴 — #841 ③ 화면용 전체 이름·번호(recipient_name·recipient_tel · 로그인 직원 응답에만) + 가림(recipient_masked) · 주소 0
//   🔴 DB(invoice_auto_runs.result)·audit 에는 stripPII 로 뺀 꼴만 저장(종전처럼 가림만)
// #961 주문에 안 붙은 운송장 이유 = 판정 분기(matchShipments unmatched) 그대로 · 번호는 끝 4자리만(DB 에도 이 글이 남음)
const unmatchedWhy = s => { const t = String((s && s.senderTel) || '').replace(/\D/g, ''); return '그날 주문에 받는분 이름·번호·주소가 같은 주문이 없어요 · ' + (validTel(t) ? `운송장 보내는 분 번호 끝 ${t.slice(-4)} 도 그날 짝지은 구매자 번호에 없어요` : '운송장에 보내는 분 번호가 없어요') + (s && s._kbWhy ? ' · ' + s._kbWhy : ''); };
// #961 수기 파일·화면 공통 이유(이유 없는 줄 0)
const manualWhy = x => { const e = String((x && x.error) || '').trim(), st = x && x.state; if (st === 'manual') return e || '수기(고르지 않음·수기 선택)'; if (st === 'unknown') return '모름 — 응답을 못 받았어요 · 다시 보내지 말고 채널 화면에서 발송됐는지 먼저 확인' + (e ? ': ' + e : ''); if (st === 'failed') return '실패: ' + (e || '이유 미상 · 총괄 확인'); return '전송 안 됨(' + (st || '?') + ')' + (e ? ': ' + e : ' · 이유 미상 · 총괄 확인'); };
const PII_KEYS = ['recipient_name', 'recipient_tel'];
const who = (name, tel) => ({ recipient_name: String(name == null ? '' : name).trim(), recipient_tel: String(tel == null ? '' : tel).trim() });
function stripPII(card) {
    const un = x => { const y = { ...x }; PII_KEYS.forEach(k => { delete y[k]; }); if (Array.isArray(y.pick_options)) y.pick_options = y.pick_options.map(un); return y; };
    const L = a => (Array.isArray(a) ? a.map(un) : a);
    return { ...card, rows: L(card.rows), cash: L(card.cash), extra: L(card.extra), unmatched: L(card.unmatched) };
}
function buildCard(m, orders) {
    const rows = []; let n = 0;
    const by = { naver: { auto: 0, todo: 0, cash: 0, skipped: 0 }, coupang: { auto: 0, todo: 0, cash: 0, skipped: 0 }, cafe24: { auto: 0, todo: 0, cash: 0, skipped: 0 } };
    const biz = { auto: 0, todo: 0, cash: 0, skipped: 0 }, bizOf = o => (o.store === 'biz' ? { store: 'biz' } : {});   // #1253 직영몰 몫(by.naver 안에 들어 있는 수 · 화면이 갈라 보임)
    const shipOpt = s => ({ tracking: s.tracking, recipient_masked: maskRecipient(s.name, s.tel), ...who(s.name, s.tel), product: s.product });
    const boxItems = new Map(); for (const o of orders) if (o.channel === 'coupang' && o.box_id) { if (!boxItems.has(o.box_id)) boxItems.set(o.box_id, []); if (o.vendor_item_id && !boxItems.get(o.box_id).includes(o.vendor_item_id)) boxItems.get(o.box_id).push(o.vendor_item_id); }
    const sendCols = o => ({ order_id: o.order_id || null, vendor_item_id: o.vendor_item_id || null, box_vendor_items: o.channel === 'coupang' ? (boxItems.get(o.box_id) || [o.vendor_item_id]).filter(Boolean) : null });   // #838-4 B 전송 칸(쿠팡 = 상자 안 옵션 전부)
    for (const a of m.assign) {
        const o = a.o, ss = a.ships.slice().sort((x, y) => (x.tracking < y.tracking ? -1 : 1));
        rows.push({ id: 'r' + (++n), channel: o.channel, order_key: o.order_key, box_id: o.box_id, item_code: o.item_code || null, ...sendCols(o), recipient_masked: maskRecipient(o.name, o.tel), ...who(o.name, o.tel), option: o.option, qty: o.qty,
            tracking: ss[0].tracking, tracking_all: ss.map(s => s.tracking), rule: a.rule, status: 'auto', pick_options: [], ...bizOf(o) });
        by[o.channel].auto++; by[o.channel].skipped += ss.length - 1;
        if (o.store === 'biz') { biz.auto++; biz.skipped += ss.length - 1; }
    }
    for (const t of m.todos) {
        const o = t.o;
        rows.push({ id: 'r' + (++n), channel: o.channel, order_key: o.order_key, box_id: o.box_id, item_code: o.item_code || null, ...sendCols(o), recipient_masked: maskRecipient(o.name, o.tel), ...who(o.name, o.tel), option: o.option, qty: o.qty,
            tracking: null, tracking_all: [], rule: t.rule, status: 'todo', pick_options: t.options.map(shipOpt), suggest: t.suggest || null, suggest_why: t.suggest ? (t.suggest_why || '확인 필요') : null, ...(t.why ? { why: t.why } : {}), ...bizOf(o) });
        by[o.channel].todo++; if (o.store === 'biz') biz.todo++;
    }
    const assignedKeys = new Set(m.assign.map(a => a.o.channel + ':' + a.o.order_key).concat(m.todos.map(t => t.o.channel + ':' + t.o.order_key)));
    const extraByCh = new Map(m.assign.map(a => [a.o.kBuyer, a.o])); m.extra.forEach(s => { const eo = extraByCh.get(s._kb || s.senderTel); if (eo) { by[eo.channel].skipped++; if (eo.store === 'biz') biz.skipped++; } });
    return {
        by_channel: by, rows, ...(biz.auto + biz.todo ? { by_biz: biz } : {}),
        cash: m.cash.map(s => ({ ...shipOpt(s), why: '보내는이 ! = 현금 주문(송장만 · 등록 대상 아님)' })),
        extra: m.extra.map(s => ({ ...shipOpt(s), why: '같은 구매자의 다른 주소 박스(입력삭제 나머지 · 등록 안 함 · 색인에만)' })),
        unmatched: m.unmatched.map(s => ({ ...shipOpt(s), why: unmatchedWhy(s) })),
        orders_without_tracking: orders.filter(o => !assignedKeys.has(o.channel + ':' + o.order_key)).length,
    };
}

// #1186 발송일 읽기 도우미(순수) — realDay = 달력에 있는 YYYY-MM-DD 인지 · fileShipDate = 파일 이름의 「월.일」 → YYYY-MM-DD(못 읽으면 null)
//   종전 = 이름의 첫 「숫자.숫자」를 그대로 월-일로 → 「2.5kg」이 02-05 · 「0.5」「26.11」 같은 없는 날은 DB 에서 500. 지금 = 앞이 숫자가 아니고 뒤가 숫자·무게 단위가 아닌 것 중 달력에 있는 첫 날짜
//   해 = 올해 · 오늘보다 한 달 넘게 뒤면 작년(1월에 올린 12월 파일)
function realDay(iso) { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || '')); if (!m) return false; const t = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])); return t.getUTCFullYear() === +m[1] && t.getUTCMonth() === +m[2] - 1 && t.getUTCDate() === +m[3]; }
// #1383 택배예외 이월 잔여(순수) — rows = [{ ship_date:'YYYY-MM-DD', partner, items:[{ name, add, want, got }] }] · date 「전」 줄만 봄(같은 날·뒤 날짜 줄은 안 셈 = 같은 날 다시 만들기·지난 날 다시 만들기에 안 틀어짐)
//   잔여 = Σ 올린 수(add · 옛 줄은 want) − Σ 나간 박스(got) · 품목별 · 0 아래로 안 내려감 · 돌려줌 = { 거래처: { 품목: 잔여 } }(잔여 0 인 품목은 뺌)
function exCarry(rows, date) {
    const sum = {};
    (Array.isArray(rows) ? rows : []).forEach(r => { if (!r || String(r.ship_date || '').slice(0, 10) >= String(date)) return; (Array.isArray(r.items) ? r.items : []).forEach(x => { if (!x || !x.name) return; const t = sum[r.partner] = sum[r.partner] || {}; const add = Math.max(0, Math.floor(Number(x.add != null ? x.add : x.want) || 0)), got = Math.max(0, Math.floor(Number(x.got) || 0)); t[x.name] = (t[x.name] || 0) + add - got; }); });
    const out = {}; Object.keys(sum).forEach(p => Object.keys(sum[p]).forEach(n => { if (sum[p][n] > 0) (out[p] = out[p] || {})[n] = sum[p][n]; }));
    return out;
}
// #1383 그날 택배예외로 나간 주문(열쇠 「채널:주문 열쇠」)을 짝 대상에서 뺌(순수) — 열쇠가 없으면 받은 배열 그대로(같은 객체 = 종전 길)
function skipExcept(orders, keys) {
    const set = keys instanceof Set ? keys : new Set(Array.isArray(keys) ? keys.map(String) : []);
    return set.size ? (orders || []).filter(o => !set.has(o.channel + ':' + o.order_key)) : orders;
}
function fileShipDate(name, today) {
    const s = String(name || ''), ty = +String(today).slice(0, 4), re = /(\d{1,2})\.(\d{1,2})/g; let m;
    while ((m = re.exec(s))) {
        const pre = m.index ? s[m.index - 1] : '', post = s.slice(m.index + m[0].length);
        const iso = [ty, m[1].padStart(2, '0'), m[2].padStart(2, '0')].join('-');
        if (/\d/.test(pre) || /^(\d|\s*(kg|g|키로|박스|개|과)(?![가-힣a-z]))/i.test(post) || !realDay(iso)) { re.lastIndex = m.index + 1; continue; }
        if (Date.parse(iso) > Date.parse(today) + 31 * 86400e3) { const prev = [ty - 1, iso.slice(5, 7), iso.slice(8, 10)].join('-'); return realDay(prev) ? prev : null; }
        return iso;
    }
    return null;
}
module.exports = function mountInvoiceAuto(app, d) {
    const { pool, authMiddleware, adminOnly, writeAudit, adminActor, ExcelJS, lois, fetchers, kstToday } = d;
    // #1339(대표 12/2 「오늘 쿠팡 짝맞추기 안 됨」 = 쿠팡 불러오기 504 한 번에 쿠팡 운송장 27개 전부 「주문 없음」) 잠깐 끊긴 오류(504·502·503·시간 초과·연결 끊김·중계 오류)면 그 채널만 쉬었다 1번 다시 · 그 밖 오류(429·재승인 등)는 종전대로 바로 실패
    const FETCH_RETRY = /\b50[234]\b|timeout|timed out|ETIMEDOUT|ECONNRESET|ECONNREFUSED|socket hang up|fetch failed|relay_error/i;
    const FETCH_RETRY_MS = Number.isFinite(Number(d.fetchRetryMs)) ? Number(d.fetchRetryMs) : 2500;
    async function fetchOnce(ch, days) {
        try { return { r: await fetchers[ch](days), retried: false }; }
        catch (e) { if (!FETCH_RETRY.test(String((e && e.message) || e)) || innerRetried(ch, e)) throw e; await new Promise(z => setTimeout(z, FETCH_RETRY_MS)); return { r: await fetchers[ch](days), retried: true }; }
    }
    // #1398 쿠팡 중계 응답 오류(500·502·503·504)는 서버 coupangCallWithRetry 가 이미 다섯 번 다시 시도한 뒤라 여기서 통째로 또 돌리지 않음(최악 240초 → 화면 180초 상한 초과 막이)
    //   바깥 1번은 안쪽이 다시 안 하는 꼴(중계서버 못 닿음 relay_unreachable·timeout 등 = 상태 번호 없음)에만 · 네이버·자사몰 길은 종전 그대로
    function innerRetried(ch, e) { const st = e && Number(e.status); return ch === 'coupang' && [500, 502, 503, 504].includes(st); }
    const log = d.log || console;
    const transport = d.transport || {};   // #838-4 { naver(body) · coupang(body) · cafe24(body) } = 실제 호출(서버가 주입 · 검증은 가짜) · naverQuery(ids) = 전송 뒤 상태 확인(선택)
    const cfgGet = d.naverCfgGet || (async () => null);
    const sleep = d.sleep || (ms => new Promise(r => setTimeout(r, ms)));
    const notify = d.notifyTelegram || (async () => {});
    const kstIsoMs = d.kstIsoMs || (() => new Date(Date.now() + 9 * 3600 * 1000).toISOString().replace('Z', '+09:00'));
    const FILE_MAX = 5 * 1024 * 1024, FILES_MAX = 4;
    let _busy = false;
    // #858(대표 10/26 「발주컴퓨터부터 직원 모두 되야 함」) 등록·채널에 보내기 = 로그인 직원 전부 · 세무사(accountant)만 막음 · 누가 했는지 = audit actor 그대로
    const staffOnly = (req, res, next) => (req.user && req.user.role && req.user.role !== 'accountant') ? next() : res.status(403).json({ ok: false, error: '직원 계정만 등록할 수 있어요' });

    async function initDB() {
        await pool.query(`CREATE TABLE IF NOT EXISTS invoice_auto_runs (
            id SERIAL PRIMARY KEY, created_at TIMESTAMPTZ DEFAULT now(), created_by TEXT, ship_date DATE, file_hash TEXT,
            files JSONB, fetch_info JSONB, summary JSONB,   /* #838 핫픽스: fetch 는 PostgreSQL 예약어(v5.9.618 표 생성 실패) → fetch_info */ result JSONB, register_state TEXT, register JSONB, registered_at TIMESTAMPTZ, registered_by TEXT)`);
        await pool.query(`CREATE TABLE IF NOT EXISTS invoice_auto_items (
            idem_key TEXT PRIMARY KEY, run_id INTEGER, channel TEXT, order_key TEXT, tracking TEXT, state TEXT, created_at TIMESTAMPTZ DEFAULT now(), updated_at TIMESTAMPTZ DEFAULT now())`);
        await pool.query(`ALTER TABLE invoice_auto_items ADD COLUMN IF NOT EXISTS error_text TEXT`);       // #838-4 실패·모름 사유(채널 원문 · 손님 정보 0)
        await pool.query(`ALTER TABLE invoice_auto_items ADD COLUMN IF NOT EXISTS sent_at TIMESTAMPTZ`);
        // #939 그날 최종발주 표식(입력삭제 주문·오늘 안 나감 주문 열쇠 · 주문번호뿐 · 손님 정보 0) = 날짜당 한 줄(같은 날 다시 만들면 통째 교체 = 마지막이 정본) · 30일
        await pool.query(`CREATE TABLE IF NOT EXISTS final_order_marks (ship_date DATE PRIMARY KEY, indiv JSONB NOT NULL DEFAULT '[]', hold JSONB NOT NULL DEFAULT '[]', updated_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_by TEXT)`);
        // #1383 택배예외수량 그날 실적(거래처별 · 품목 이름·넣은 수 want·실제 빠진 박스 got · 손님 정보 0) = 날짜·거래처당 한 줄(같은 날 다시 만들면 통째 교체) · 누계·정산이 읽음
        await pool.query(`CREATE TABLE IF NOT EXISTS ship_except (ship_date DATE NOT NULL, partner TEXT NOT NULL, label TEXT, items JSONB NOT NULL DEFAULT '[]', updated_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_by TEXT, PRIMARY KEY (ship_date, partner))`);
        await pool.query(`ALTER TABLE ship_except ADD COLUMN IF NOT EXISTS keys JSONB NOT NULL DEFAULT '[]'`);
        await pool.query(`ALTER TABLE ship_except ADD COLUMN IF NOT EXISTS plan JSONB NOT NULL DEFAULT '{}'`);   // #1383 ㉮ 중간발주 때 넣은 「오늘 올릴 수(예정)」 { 품목: n } — 미리 채워 주는 값일 뿐 이월·실적(items)과 따로   // 그날 예외로 나간 주문 열쇠(「채널:주문 열쇠」뿐 · 손님 정보 0) = 자동 송장이 건너뜀
        await healSending();   // #1186 기동 복구(함수 선언은 아래 · 호출은 장착이 끝난 뒤라 닿음)
    }

    // #1383(대표 12/7) 택배예외수량 — GET = 그 발송일에 저장된 값(rows) + 그 전날까지 나간 누계(totals · 최근 60일) / POST = 최종발주가 파일을 만들 때 그날 값 저장(통째 교체)
    const EX_MAX = 99999;   // 한 품목 넣은 수·빠진 박스 한도(화면 final-order.js EX_MAX 와 같은 값)
    const exN = v => Math.max(0, Math.floor(Number(v) || 0));
    //   줄 꼴 = { name, add(그날 올린 수), carry(그날 쓴 이월 · 기록용 — 합산에는 안 씀), want(= carry + add = 그날 쓸 수 있던 수), got(실제 나간 박스), over(수가 모자라 택배로 남은 박스), off(그날 「안 보냄」) } · 옛 줄(add 없음) = add = want
    const exItems = v => (Array.isArray(v) ? v : []).slice(0, 50).map(x => Object.assign({ name: String((x && x.name) || '').slice(0, 200), add: exN(x && (x.add != null ? x.add : x.want)), carry: exN(x && x.carry), want: exN(x && x.want), got: exN(x && x.got), over: exN(x && x.over) }, x && x.off === true ? { off: true } : {})).filter(x => x.name);
    app.get('/api/agent-office/final-order/except', authMiddleware, async (req, res) => {
        try {
            const date = String(req.query.date || '');
            if (!realDay(date)) return res.status(400).json({ ok: false, error: '기준 발송일이 없어요' });
            const cur = await pool.query(`SELECT partner, label, items, to_jsonb(ship_except.*)->'plan' AS plan, updated_at, updated_by FROM ship_except WHERE ship_date = $1::date ORDER BY partner`, [date]);
            const plan = {}, planOn = {}; cur.rows.forEach(r => { if (!exPlanOn(r.plan)) return; planOn[r.partner] = true; const p = exPlan(r.plan); if (Object.keys(p).length) plan[r.partner] = p; });   // 중간발주에서 체크 + [확인]으로 켠 날만(planOn) · 켜지 않은 날은 예정 수도 안 줌   // 예정 수(있을 때만)
            const old = await pool.query(`SELECT ship_date::text AS ship_date, partner, items FROM ship_except WHERE ship_date < $1::date AND ship_date >= $1::date - 120`, [date]);
            const totals = {}; old.rows.forEach(r => exItems(r.items).forEach(x => { const t = totals[r.partner] = totals[r.partner] || {}; t[x.name] = (t[x.name] || 0) + x.got; }));
            const carry = exCarry(old.rows.map(r => ({ ship_date: r.ship_date, partner: r.partner, items: exItems(r.items) })), date);   // 이월 잔여 = 그 발송일 전 줄만
            res.json({ ok: true, date, rows: cur.rows.map(r => ({ partner: r.partner, label: r.label || '', items: exItems(r.items), updated_by: r.updated_by || '' })), totals, carry, plan, planOn });
        } catch (e) { log.error('[#1383 택배예외수량] 읽기 실패:', e && e.message); res.status(500).json({ ok: false, error: '택배예외수량을 읽지 못했어요' }); }
    });
    // 예정 수 정리: { 품목: 0~99,999 정수 } · 0 은 뺌 · 50개까지
    const exPlan = v => { const out = {}; if (v && typeof v === 'object' && !Array.isArray(v)) Object.keys(v).slice(0, 50).forEach(k => { const n = Math.floor(Number(v[k])); if (k && k !== '_on' && n > 0 && n <= EX_MAX) out[String(k).slice(0, 200)] = n; }); return out; };
    const exPlanOn = v => !!(v && typeof v === 'object' && !Array.isArray(v) && Number(v._on) === 1);   // 「안성으로 보냄」 체크 + [확인]으로 저장한 날(plan 칸 안 표식 · 표 틀 무변경)
    // #1383 ㉮ 중간발주가 넣는 「오늘 올릴 수(예정)」 — 그 발송일 줄의 plan 칸만 씀(줄이 없으면 items 빈 줄로 만듦) · items(올린 수·나간 박스)·keys 는 절대 안 건드림 = 이월·실적 무변동
    app.post('/api/agent-office/final-order/except-plan', authMiddleware, staffOnly, async (req, res) => {
        try {
            const b = req.body || {}, date = String(b.date || ''), partner = String(b.partner || '').trim().slice(0, 50), label = String(b.label || '').trim().slice(0, 20);
            if (!realDay(date) || !partner || !b.plan || typeof b.plan !== 'object' || Array.isArray(b.plan)) return res.status(400).json({ ok: false, error: '기준 발송일·거래처·예정 수가 필요해요' });
            const bad = Object.keys(b.plan).length > 50 || Object.values(b.plan).some(v => typeof v === 'boolean' || v === '' || v == null || !Number.isInteger(Number(v)) || Number(v) < 0 || Number(v) > EX_MAX);
            if (bad) return res.status(400).json({ ok: false, error: '수량은 0~' + EX_MAX.toLocaleString('ko-KR') + ' 사이 정수여야 해요' });
            if (Number(req.user && req.user.id) >= 990000 || (!process.env.RENDER && process.env.MARKS_LOCAL_WRITE !== '1')) return res.json({ ok: true, skipped: true });
            const on = b.on === true, plan = on ? exPlan(b.plan) : {}, who = (adminActor(req) || {}).name || null;   // on 이 아니면(체크를 풀고 확인 · 옛 화면) 예정을 지움
            await pool.query(`INSERT INTO ship_except (ship_date, partner, label, items, plan, updated_at, updated_by) VALUES ($1::date, $2, $3, '[]'::jsonb, $4::jsonb, now(), $5) ON CONFLICT (ship_date, partner) DO UPDATE SET plan = EXCLUDED.plan`, [date, partner, label, JSON.stringify(on ? Object.assign({}, plan, { _on: 1 }) : {}), who]);
            res.json({ ok: true, date, partner, plan, on });
        } catch (e) { log.error('[#1383 택배예외 예정 수] 저장 실패:', e && e.message); res.status(500).json({ ok: false, error: '예정 수를 저장하지 못했어요' }); }
    });
    app.post('/api/agent-office/final-order/except', authMiddleware, staffOnly, async (req, res) => {
        try {
            const b = req.body || {}, date = String(b.date || ''), partner = String(b.partner || '').trim().slice(0, 50), label = String(b.label || '').trim().slice(0, 20);
            if (!realDay(date) || !partner || !Array.isArray(b.items)) return res.status(400).json({ ok: false, error: '기준 발송일·거래처·품목이 필요해요' });
            const exInt = v => typeof v !== 'boolean' && v !== '' && v != null && Number.isInteger(Number(v)) && Number(v) >= 0 && Number(v) <= EX_MAX;
            if (b.items.length > 50 || b.items.some(x => !x || !exInt(x.want) || !exInt(x.got) || ['add', 'carry', 'over'].some(k => x[k] != null && !exInt(x[k])))) return res.status(400).json({ ok: false, error: '수량은 0~' + EX_MAX.toLocaleString('ko-KR') + ' 사이 정수여야 해요' });
            const items = exItems(b.items), who = (adminActor(req) || {}).name || null;
            // 나간 박스는 그날 쓸 수 있던 수(서버가 「그 발송일 전 줄만」으로 다시 계산한 이월 + 오늘 올린 수)를 넘을 수 없음 — 화면이 본 이월이 그 사이 바뀌었으면(다른 PC 에서 앞 날짜를 다시 만듦) 재고보다 많이 나간 것으로 적히지 않게 거절
            const prev = await pool.query(`SELECT ship_date::text AS ship_date, partner, items FROM ship_except WHERE partner = $2 AND ship_date < $1::date AND ship_date >= $1::date - 120`, [date, partner]);
            const car = exCarry(prev.rows.map(r => ({ ship_date: r.ship_date, partner: r.partner, items: exItems(r.items) })), date)[partner] || {};
            const over = items.find(x => x.got > (car[x.name] || 0) + x.add);
            if (over) return res.status(400).json({ ok: false, code: 'EX_OVER', error: '나간 박스가 재고(이월 잔여 + 오늘 올린 수)보다 많아요 — 이월 잔여가 그 사이 바뀌었을 수 있어요. [파일 만들기]를 다시 눌러 주세요', name: over.name, carry: car[over.name] || 0 });
            // 🔴 시험 번호 계정 · 로컬 기동 = 저장 안 함(위 표식 저장과 같은 막이 · 메모리 DB 검증만 MARKS_LOCAL_WRITE=1)
            if (Number(req.user && req.user.id) >= 990000 || (!process.env.RENDER && process.env.MARKS_LOCAL_WRITE !== '1')) return res.json({ ok: true, skipped: true });
            const keys = Array.isArray(b.keys) ? markList(b.keys).slice(0, MARK_MAX) : [];   // 예외로 나간 주문 열쇠(표식과 같은 꼴 · 주문번호뿐)
            await pool.query(`INSERT INTO ship_except (ship_date, partner, label, items, keys, updated_at, updated_by) VALUES ($1::date, $2, $3, $4::jsonb, $6::jsonb, now(), $5) ON CONFLICT (ship_date, partner) DO UPDATE SET label = EXCLUDED.label, items = EXCLUDED.items, keys = EXCLUDED.keys, updated_at = now(), updated_by = EXCLUDED.updated_by`, [date, partner, label, JSON.stringify(items), who, JSON.stringify(keys)]);
            await writeAudit({ action: 'ship_except', targetType: 'ship_except', targetId: null, changes: { date, partner, label, items, keys: keys.length }, source: 'invoice-auto', actor: adminActor(req) });
            res.json({ ok: true, date, partner, items: items.length });
        } catch (e) { log.error('[#1383 택배예외수량] 저장 실패:', e && e.message); res.status(500).json({ ok: false, error: '택배예외수량을 저장하지 못했어요' }); }
    });

    // #939(대표 11/1 · 간혹 노트북에서 최종발주 · 자동 송장은 발주컴퓨터) 최종발주 표식을 서버에 → 자동 송장이 PC·브라우저와 무관하게 읽음
    const MARK_MAX = 5000, markList = v => (Array.isArray(v) ? v : []).map(k => String(k).slice(0, 120)).filter(k => /^(naver|coupang|cafe24):.*[^:|]$/.test(k));
    app.post('/api/agent-office/final-order/marks', authMiddleware, staffOnly, async (req, res) => {
        try {
            const b = req.body || {}, date = String(b.date || '');
            if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return res.status(400).json({ ok: false, error: '기준 발송일이 없어요' });
            if (!Array.isArray(b.indiv) || !Array.isArray(b.hold)) return res.status(400).json({ ok: false, error: '표식 목록이 없어요' });
            if (b.indiv.length > MARK_MAX || b.hold.length > MARK_MAX) return res.status(400).json({ ok: false, error: '표식이 너무 많아요(' + MARK_MAX + '개까지)' });
            // 🔴 시험 번호 계정 · 로컬 기동(렌더 밖 = 검증이 띄운 진짜 server.js 가 실DB 를 봄) = 저장 안 함(시험 주문 열쇠로 그날 실DB 표식을 덮지 않게 · 10/25 메모함 used 사고 꼴) · 메모리 DB 검증만 MARKS_LOCAL_WRITE=1
            if (Number(req.user && req.user.id) >= 990000 || (!process.env.RENDER && process.env.MARKS_LOCAL_WRITE !== '1')) return res.json({ ok: true, skipped: true });
            const indiv = markList(b.indiv), hold = markList(b.hold), who = (adminActor(req) || {}).name || null;
            await pool.query(`DELETE FROM final_order_marks WHERE ship_date < (now() AT TIME ZONE 'Asia/Seoul')::date - 30`);
            await pool.query(`INSERT INTO final_order_marks (ship_date, indiv, hold, updated_at, updated_by) VALUES ($1::date, $2::jsonb, $3::jsonb, now(), $4) ON CONFLICT (ship_date) DO UPDATE SET indiv = EXCLUDED.indiv, hold = EXCLUDED.hold, updated_at = now(), updated_by = EXCLUDED.updated_by`, [date, JSON.stringify(indiv), JSON.stringify(hold), who]);
            await writeAudit({ action: 'final_order_marks', targetType: 'final_order_marks', targetId: null, changes: { date, indiv: indiv.length, hold: hold.length }, source: 'invoice-auto', actor: adminActor(req) });
            res.json({ ok: true, date, indiv: indiv.length, hold: hold.length });
        } catch (e) { log.error('[#939 최종발주 표식] 저장 실패:', e && e.message); res.status(500).json({ ok: false, error: '표식을 저장하지 못했어요' }); }
    });

    app.post('/api/agent-office/invoice-auto/match', authMiddleware, async (req, res) => {
        // 빈 목록·개수 검사가 맨 먼저(화면이 열릴 때 {files:[]} 로 새 서버인지 봄 = 400 · 3채널 재조회·DB 쓰기 0 · 진행 중이어도 400)
        const files = Array.isArray(req.body && req.body.files) ? req.body.files : [];
        if (!files.length) return res.status(400).json({ ok: false, error: '운송장 파일이 없어요' });
        if (files.length > FILES_MAX) return res.status(400).json({ ok: false, error: '파일은 ' + FILES_MAX + '개까지' });
        if (_busy) return res.status(409).json({ ok: false, error: '다른 짝 맞추기가 진행 중이에요 — 끝난 뒤 다시 눌러 주세요' });
        _busy = true;
        try {
            const hash = require('crypto').createHash('sha256');
            const parsed = [];
            for (const f of files) {
                const name = String((f && f.name) || '').slice(0, 200), b64 = String((f && f.data) || '').replace(/^data:[^,]*,/, '');
                if (!b64) return res.status(400).json({ ok: false, error: '파일 내용이 비었어요: ' + name });
                const buf = Buffer.from(b64, 'base64'); if (buf.length > FILE_MAX) return res.status(400).json({ ok: false, error: '파일이 너무 커요(5MB): ' + name });
                hash.update(buf);
                const wb = new ExcelJS.Workbook(); try { await wb.xlsx.load(buf); } catch (e) { return res.status(400).json({ ok: false, error: '엑셀을 읽지 못했어요: ' + name }); }
                const rows = lois.shipRows(wb);
                if (!rows.length) return res.status(400).json({ ok: false, error: '「운송장번호」 머리글이 있는 시트가 없어요(CJ 운송장 시트인지 확인): ' + name });
                const pm = (name.match(/\(([^)]+)\)/g) || []).map(x => x.slice(1, -1).trim()).find(x => x && !/^\d+$/.test(x)); const partner = pm || '?';   // #1186 브라우저가 붙인 「(1)」은 거래처 이름이 아님
                parsed.push({ name, partner, wb, rows });
            }
            const today = kstToday();
            // #1186 발송일 = 화면이 보낸 날짜(사람이 고른 것) → 파일 이름의 「월.일」(「2.5kg」 같은 숫자·없는 날은 안 읽음) → 오늘 · 어디서 왔는지 ship_date_src 로 돌려줌
            const bodyDate = String(req.body.ship_date || '');
            if (bodyDate && !realDay(bodyDate)) return res.status(400).json({ ok: false, error: '발송일이 달력에 없는 날짜예요 — 발송일을 다시 골라 주세요' });
            const fileDate = parsed.map(p => fileShipDate(p.name, today)).find(Boolean) || null;
            const shipDate = bodyDate || fileDate || today, shipSrc = bodyDate ? 'picked' : fileDate ? 'file' : 'today';
            const days = Math.min(Math.max(parseInt(req.body.days, 10) || 30, 1), 60);
            // 3채널 재조회(읽기 · 종전 불러오기 함수 그대로) — 하나가 실패해도 나머지로
            const fetchInfo = {}, orders = [];
            for (const ch of ['naver', 'coupang', 'cafe24']) {
                try { const { r, retried } = await fetchOnce(ch, days); const os = normOrders(ch, r && r.rows); orders.push(...os); fetchInfo[ch] = Object.assign({ ok: true, orders: os.length }, retried ? { retried: true } : {}); }
                catch (e) { fetchInfo[ch] = { ok: false, orders: 0, error: String((e && e.message) || e).slice(0, 120) }; }
            }
            const ships = []; parsed.forEach(p => ships.push(...normShips(p.rows.map(r => ({ ...r, partner: p.partner })), p.partner)));
            let pricingNames = [], byPartner = {};   // #841 그날 단가표 이름(/api/invoice/catalog 와 같은 SQL · 읽기) · 실패하면 빈 목록(표준명·글자 비교로) · #1051 거래처별 이름(표시용 거래처 추정)
            try { const pr = await pool.query(`SELECT partner, items FROM pricing WHERE start_date <= $1::date AND end_date >= $1::date`, [shipDate]); const set = new Set(); pr.rows.forEach(row => (row.items || []).forEach(it => { if (it && it.name) { set.add(it.name); if (row.partner) (byPartner[row.partner] = byPartner[row.partner] || []).push(it.name); } })); pricingNames = [...set]; } catch (e) { pricingNames = []; byPartner = {}; }
            const iv = req.body && req.body.indiv; let indivKeys = iv && iv.date === shipDate && Array.isArray(iv.keys) ? iv.keys.slice(0, 500).map(k => String(k).slice(0, 120)) : [], holdKeys = iv && iv.date === shipDate && Array.isArray(iv.hold) ? iv.hold.slice(0, 500).map(k => String(k).slice(0, 120)) : [];   // #894 F2 최종발주가 남긴 입력삭제 주문(그 발송일만) · #938 오늘 안 나감
            // #939 서버 표식 우선 · 그날 표식이 없으면 브라우저 값(종전 길) · 브라우저 값이 1분 넘게 더 새것이면(서버 저장 실패 뒤 다시 만든 경우) 브라우저 값
            let marks = { source: iv && iv.date === shipDate ? 'browser' : 'none', differs: false };
            try {
                const mr = (await pool.query(`SELECT indiv, hold, updated_at, updated_by FROM final_order_marks WHERE ship_date = $1::date`, [shipDate])).rows[0];
                if (mr && !(iv && iv.date === shipDate && Number(iv.at) > new Date(mr.updated_at).getTime() + 60000)) {
                    const si = markList(mr.indiv), sh = markList(mr.hold), same = (a, b) => a.length === b.length && [...a].sort().join() === [...b].sort().join();
                    marks = { source: 'server', local: iv && iv.date === shipDate ? 'has' : 'none', differs: !(iv && iv.date === shipDate) ? si.length + sh.length > 0 : !same(si, indivKeys) || !same(sh, holdKeys), updated_at: new Date(mr.updated_at).toISOString(), updated_by: mr.updated_by || '' };
                    indivKeys = si; holdKeys = sh;
                }
            } catch (e) { log.error('[#939 최종발주 표식] 읽기 실패(브라우저 값으로):', e && e.message); }
            // #965 그날 메모함 주소 줄(읽기 · 입력삭제 표식 있을 때만 · 비운 줄 포함 = used_on·ship_date 기준 · 실패하면 종전 길)
            //   #1147 채널 조회 실패여도 읽음(메모함 표는 채널과 따로) · 대신 ordersPartial 로 주문 목록이 온전해야 안전한 갈래만 끔
            let memoAddr = [], memoGuard = [];
            const ordersPartial = !Object.values(fetchInfo).every(x => x.ok);
            const outBK = (() => { try { return require('./order-memo.js').outBK; } catch (e) { return null; } })();   // #1146 양식에 찍힌 보내는 분 번호(처음 B) = 메모함과 같은 판정
            const memoOut = rows => (rows || []).filter(r => Array.isArray(r.cells)).map(r => ({ name: r.cells[3], tel: r.cells[6], k: r.cells[10], opt: r.cells[4], ob: (() => { try { const x = outBK ? outBK(r) : null; return x ? x.b : ''; } catch (e) { return ''; } })(), block: !!r.service || /[!！]/.test(String(r.cells[0] || '')) }));   /* #1145 opt = 주소 줄 품목(품목을 바꾼 입력삭제 짝) · #1146 ob = 그 줄 양식 B */
            if (indivKeys.length) { try { const mr = await pool.query(`SELECT kind, cells, service, pair_orig FROM order_memo_rows WHERE kind = 'cash' AND (ship_date = $1::date OR (ship_date IS NULL AND used_on = $1::date)) AND (state = 'open' OR used_on = $1::date)`, [shipDate]);   // 그날 안 쓰고 지운 줄 안 읽음
                memoAddr = memoOut(mr.rows); } catch (e) { log.error('[#965 메모함 주소 줄] 읽기 실패(종전 길로):', e && e.message); } }
            // #1147 막이용(묶기엔 안 씀) = 그날 짝 지은 주소 줄 + 최종발주 「오늘 씀」 전 열린 줄 · 표식 없어도 · 실패하면 막이 없이 종전
            try { const gr = await pool.query(`SELECT kind, cells, service, pair_orig FROM order_memo_rows WHERE kind = 'cash' AND pair_orig IS NOT NULL AND (ship_date = $1::date OR (ship_date IS NULL AND (used_on = $1::date OR (used_on IS NULL AND state = 'open'))))`, [shipDate]);
                memoGuard = memoOut(gr.rows); } catch (e) { log.error('[#1147 메모함 짝 줄 막이] 읽기 실패(막이 없이):', e && e.message); }
            let swap = null; try { const SA = require('./public/final-order-core.js').swapActive, sc = await cfgGet('order_item_swap'); swap = SA(sc, today, byPartner) || SA(sc, shipDate, byPartner); } catch (e) { swap = null; }   // #1385 기준 = 돌리는 날(KST) · 뒤늦게 올리는 날을 위해 발송일이 기간 안이어도 · 설정 없음·기간 밖 = null(종전 그대로)
            // #1383 그날 택배예외(안성)로 나간 주문 = 다른 택배사로 직접 발송처리 → 이 짝 맞추기 대상에서 뺌(운송장을 안 붙임 · 「운송장 없는 주문」·실패에도 안 셈 · 따로 ship_except 로 셈) · 그날 열쇠가 없으면 주문 목록 그대로 = 종전 결과
            let exSkip = new Set();
            try { const xr = await pool.query(`SELECT keys FROM ship_except WHERE ship_date = $1::date`, [shipDate]); xr.rows.forEach(r => markList(r.keys).forEach(k => exSkip.add(k))); } catch (e) { exSkip = new Set(); log.error('[#1383 택배예외 주문 열쇠] 읽기 실패(종전대로 전부 짝 대상):', e && e.message); }
            const ordersM = skipExcept(orders, exSkip), exSkipped = orders.length - ordersM.length;
            const m = matchShipments({ ships, orders: ordersM, pricingNames, indivKeys, holdKeys, memoAddr, memoGuard, ordersPartial, swap });
            const card = buildCard(m, ordersM);
            // 송장 색인(delivery_shipments) — 종전 LOIS 업로드와 같은 upsert(파일마다 · 같은 운송장은 합침) · 실패해도 짝 결과는 돌려줌
            let indexUp = 0, indexErr = null;
            for (const p of parsed) { try { indexUp += await lois.upsert(p.wb, p.rows, shipDate, p.partner === '?' ? '' : p.partner); } catch (e) { indexErr = String(e.message || e).slice(0, 120); } }
            const summary = { shipments: ships.length, auto: card.rows.filter(r => r.status === 'auto').length, todo: card.rows.filter(r => r.status === 'todo').length, cash: card.cash.length, extra: card.extra.length, unmatched: card.unmatched.length, todo_indiv_none: card.rows.filter(r => r.rule === 'todo_indiv_none').length, orders_without_tracking: card.orders_without_tracking, marks_source: marks.source, ...(exSkipped ? { ship_except: exSkipped } : {}), index_upserted: indexUp, ...(indexErr ? { index_error: indexErr } : {}) };
            const filesOut = parsed.map(p => ({ name: p.name, partner: p.partner, partner_label: p.partner !== '?' ? p.partner : partnerGuess(p.rows, byPartner), rows: p.rows.length }));   // #1051 partner_label = 화면 요약 글 전용
            await pool.query(`DELETE FROM invoice_auto_runs WHERE created_at < now() - interval '90 days'`);
            await pool.query(`DELETE FROM invoice_auto_items WHERE created_at < now() - interval '90 days'`);   // #838-4 E
            const ins = await pool.query(`INSERT INTO invoice_auto_runs (created_by, ship_date, file_hash, files, fetch_info, summary, result) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
                [(adminActor(req) || {}).name || null, shipDate, hash.digest('hex').slice(0, 16), JSON.stringify(filesOut), JSON.stringify(fetchInfo), JSON.stringify(summary), JSON.stringify(stripPII(card))]);
            const runId = ins.rows[0].id;
            await writeAudit({ action: 'invoice_auto_match', targetType: 'invoice_auto_run', targetId: runId, changes: { ship_date: shipDate, files: filesOut, fetch: fetchInfo, summary, by_channel: card.by_channel }, source: 'invoice-auto', actor: adminActor(req) });
            res.json({ ok: true, run_id: runId, ship_date: shipDate, ship_date_src: shipSrc, files: filesOut, fetch: fetchInfo, summary, marks, ...card });
        } catch (e) { log.error('[#838 자동 송장] 짝 맞추기 실패:', e && e.message); res.status(500).json({ ok: false, error: '짝 맞추기에 실패했어요 — 잠시 뒤 다시 해 주세요' }); }
        finally { _busy = false; }
    });

    // ── #838-4 register = 준비(dry) → {dry:false} + send_enabled 이면 3채널 발송처리 ──
    const UNIT_KEY = row => row.channel === 'coupang' ? 'coupang:' + row.box_id : row.channel + ':' + row.order_key;   // 쿠팡 = 상자 · 그 밖 = 줄
    const BLOCK_STATES = ['sent', 'sending', 'unknown'];   // A: already 는 이 셋만(dry 준비 ready·실패 failed 는 새 실행이 덮음)
    // #1186 전송 도중 서버가 멈추면(배포 재시작 등) 줄이 'sending' 에 남아 영영 「이미 등록」으로만 보였다 → 10분 넘은 sending = unknown(「모름 · 채널에서 확인」)
    //   unknown 은 종전대로 다시 안 보냄(이중 전송 0) · 화면이 「앞 실행에서 결과를 모르는 줄」로 따로 보여 줌 · 기동(initDB)과 준비 저장 앞에서 한 번씩(가벼운 UPDATE)
    const STALE_SENDING_MIN = 10;
    async function healSending() {
        try { const r = await pool.query(`UPDATE invoice_auto_items SET state = 'unknown', error_text = COALESCE(error_text, '전송 중 서버가 멈춤 · 채널 화면에서 발송 여부 확인'), updated_at = now() WHERE state = 'sending' AND updated_at < now() - make_interval(mins => $1::int)`, [STALE_SENDING_MIN]); if (r && r.rowCount) log.error('[자동 송장] 멈춘 sending ' + r.rowCount + '줄 → unknown'); return (r && r.rowCount) || 0; }
        catch (e) { log.error('[자동 송장] sending 복구 실패:', e && e.message); return 0; }
    }
    const errCls = e => (e && e.status >= 400 && e.status < 500) ? 'failed' : 'unknown';   // 4xx = 채널·relay 가 처리 전에 거절 · 그 밖(끊김·5xx) = 모름
    const errMsg = e => String((e && ((e.data && (e.data.error || e.data.message)) || e.reason || e.message)) || e || '').slice(0, 200);
    async function sendNaver(units) {   // ≤30 · 줄마다 판정(HTTP 상태만 믿지 않음 · 두 목록 어디에도 없으면 unknown)
        const out = new Map();
        for (let i = 0; i < units.length; i += 30) {
            const chunk = units.slice(i, i + 30), when = kstIsoMs();
            const body = { dispatchProductOrders: chunk.map(u => ({ productOrderId: u.product_order_id, deliveryMethod: 'DELIVERY', deliveryCompanyCode: 'CJGLS', trackingNumber: u.tracking, dispatchDate: when })) };
            let data = null, err = null;
            try { data = await transport.naver(body); } catch (e) { err = e; data = e && e.data; }
            const dd = (data && data.data) ? data.data : (data || {});
            const okSet = new Set((dd.successProductOrderIds || []).map(String)), fail = new Map((dd.failProductOrderInfos || []).map(f => [String(f.productOrderId || ''), String((f.code || '') + ' ' + (f.message || '')).trim().slice(0, 200)]));
            for (const u of chunk) {
                if (okSet.has(u.product_order_id)) out.set(u.key, { state: 'sent' });
                else if (fail.has(u.product_order_id)) out.set(u.key, { state: 'failed', error: fail.get(u.product_order_id) || '실패' });
                else out.set(u.key, err ? { state: errCls(err), error: errMsg(err) } : { state: 'unknown', error: '응답에 처리 결과 없음' });
            }
            if (i + 30 < units.length) await sleep(350);
        }
        return out;
    }
    // #1339-2(대표 12/2 쿠팡 27상자 한 번에 보냄 → 쿠팡 「Request timed out」 · 실제로는 다 들어감 = 모름 27) 한 번에 10줄로 줄임 · 🔴 보내기 자동 다시 시도는 안 함(받고도 시간 초과면 이중 전송 소지)
    const CP_CHUNK = 10;
    async function sendCoupang(units) {   // 상자마다 옵션 전부 한 줄씩 · 한 번에 10줄(상자는 안 쪼갬) · 0.5초 간격 · 번호는 글자 그대로
        const out = new Map(); const chunks = []; let cur = [], lines = 0;
        for (const u of units) { const n = u.vendor_item_ids.length; if (cur.length && lines + n > CP_CHUNK) { chunks.push(cur); cur = []; lines = 0; } cur.push(u); lines += n; }
        if (cur.length) chunks.push(cur);
        for (let ci = 0; ci < chunks.length; ci++) {
            const chunk = chunks[ci];
            const body = { orderSheetInvoiceApplyDtos: chunk.flatMap(u => u.vendor_item_ids.map(v => ({ shipmentBoxId: u.box_id, orderId: u.order_id, vendorItemId: v, deliveryCompanyCode: 'CJGLS', invoiceNumber: u.tracking, splitShipping: false, preSplitShipped: false, estimatedShippingDate: '' }))) };
            let data = null, err = null;
            try { data = await transport.coupang(body); } catch (e) { err = e; data = e && e.data; }
            const dd = (data && data.data) ? data.data : (data || {});
            // #1186 한 상자에 결과가 여러 줄 오면(옵션마다) 전부 성공일 때만 sent · 하나라도 실패면 그 실패로(종전 = 마지막 줄만 봄) · 상자당 한 줄(문서 예시 꼴)이면 종전과 같음
            const byBox = new Map(); (dd.responseList || []).forEach(x => { const k = String(x.shipmentBoxId), cur = byBox.get(k); if (!cur || (cur.succeed === true && x.succeed !== true)) byBox.set(k, x); });
            for (const u of chunk) {
                const x = byBox.get(u.box_id);
                if (x && x.succeed === true) out.set(u.key, { state: 'sent' });
                else if (x) out.set(u.key, { state: 'failed', error: String((x.resultCode || '') + ' ' + (x.resultMessage || '') + (x.retryRequired ? ' (쿠팡: 다시 해도 됨 — 사람이 확인 뒤)' : '')).trim().slice(0, 200) });
                else out.set(u.key, err ? { state: errCls(err), error: errMsg(err) } : { state: 'unknown', error: '응답에 처리 결과 없음' });
            }
            if (ci + 1 < chunks.length) await sleep(500);
        }
        return out;
    }
    async function sendCafe24(units, carrier) {   // order_id + 운송장 으로 묶음 · 한 번에 100건 · 같은 order_id 는 한 묶음에 하나만(응답이 order_id 로 오므로)
        const out = new Map(); const groups = new Map();
        for (const u of units) { const g = u.order_id + '|' + u.tracking; if (!groups.has(g)) groups.set(g, { order_id: u.order_id, tracking: u.tracking, units: [] }); groups.get(g).units.push(u); }
        const chunks = []; for (const g of groups.values()) { let c = chunks.find(x => x.length < 100 && !x.some(y => y.order_id === g.order_id)); if (!c) { c = []; chunks.push(c); } c.push(g); }
        for (const chunk of chunks) {
            const body = { shop_no: 1, requests: chunk.map(g => ({ order_id: g.order_id, order_item_code: g.units.map(u => u.item_code), tracking_no: g.tracking, shipping_company_code: carrier, status: 'shipping' })) };
            let data = null, err = null;
            try { data = await transport.cafe24(body); } catch (e) { err = e; data = e && e.detail; }
            const list = Array.isArray(data && data.shipments) ? data.shipments : [];
            for (const g of chunk) {
                const hit = list.find(x => String(x.order_id || '') === g.order_id);
                let r;
                if (hit && !(hit.error || (hit.status && /^(4|5)\d\d$/.test(String(hit.status))))) r = { state: 'sent' };
                else if (hit) r = { state: 'failed', error: String((hit.error && (hit.error.message || hit.error.code)) || hit.message || hit.status || '실패').slice(0, 200) };
                else r = err ? { state: errCls(err), error: errMsg(err) + (err.status === 403 ? ' — 카페24 권한(write_order) 재승인 필요' : '') } : { state: 'unknown', error: '응답에 처리 결과 없음' };
                g.units.forEach(u => out.set(u.key, r));
            }
        }
        return out;
    }

    app.post('/api/agent-office/invoice-auto/register', authMiddleware, staffOnly, async (req, res) => {
        try {
            const runId = parseInt(req.body && req.body.run_id, 10); if (!runId) return res.status(400).json({ ok: false, error: 'run_id 가 없어요' });
            const r = await pool.query(`SELECT id, result, register_state FROM invoice_auto_runs WHERE id = $1`, [runId]);
            if (!r.rows.length) return res.status(404).json({ ok: false, error: '그 짝 맞추기 결과가 없어요(90일 지나 지워졌거나 번호가 틀림)' });
            if (r.rows[0].register_state === 'sent') return res.status(409).json({ ok: false, error: '이미 보낸 실행이에요 — 실패 줄은 [짝 맞추기]를 새로 해서 다시 보내세요' });
            let cfg = null; try { cfg = await cfgGet('invoice_auto'); } catch (_) { cfg = null; } cfg = cfg || {};
            const sendEnabled = cfg.send_enabled === true, wantSend = req.body.dry === false;
            const card = r.rows[0].result || {}; const picks = (req.body.picks && typeof req.body.picks === 'object') ? req.body.picks : {};
            const skip = new Set(Array.isArray(req.body.skip) ? req.body.skip.map(String) : []);
            const items = []; let manual = 0, skipped = 0;
            // ① 줄마다 운송장 정하기
            const chosen = [];
            for (const row of (card.rows || [])) {
                const base = { id: row.id, channel: row.channel, order_key: row.order_key, box_id: row.box_id };
                if (skip.has(row.id)) { skipped++; items.push({ ...base, tracking: null, idem: null, state: 'skipped' }); continue; }
                let tr = row.status === 'auto' ? row.tracking : null;
                if (row.status === 'todo') { const p = picks[row.id]; const ok = p && p !== 'manual' && (row.pick_options || []).some(x => x.tracking === dg(p)); tr = ok ? dg(p) : null; }
                if (!tr) { manual++; items.push({ ...base, tracking: null, idem: null, state: 'manual', ...(row.why ? { error: row.why } : {}) }); continue; }   // #937 카드 사유 = 수기 파일 사유 칸
                chosen.push({ row, tr });
            }
            // #841 손질(워커3 점검): 같은 운송장이 서로 다른 주문 두 줄에 쓰이면 둘 다 보내지 않고 수기(쿠팡 같은 상자 · 카페24 같은 주문번호 = 한 상자라 제외)
            const grpOf = row => row.channel === 'coupang' ? 'coupang:' + row.box_id : row.channel === 'cafe24' ? 'cafe24:' + (row.order_id || row.box_id) : row.channel + ':' + row.order_key;
            const trGrp = new Map(); chosen.forEach(c => { if (!trGrp.has(c.tr)) trGrp.set(c.tr, new Set()); trGrp.get(c.tr).add(grpOf(c.row)); });
            for (let i = chosen.length - 1; i >= 0; i--) { const c = chosen[i]; if (trGrp.get(c.tr).size > 1) { manual++; items.push({ id: c.row.id, channel: c.row.channel, order_key: c.row.order_key, box_id: c.row.box_id, tracking: c.tr, idem: null, state: 'manual', error: '같은 운송장 두 줄 — 어느 주문 것인지 채널 화면에서 확인해 주세요' }); chosen.splice(i, 1); } }
            // ② 전송 단위(쿠팡 = 상자 · 운송장 = 상자 안 가장 작은 것 · 상자의 다른 줄이 건너뜀·수기면 상자째 수기)
            const units = new Map(); const blockedBox = new Set(items.filter(x => x.channel === 'coupang' && (x.state === 'manual' || x.state === 'skipped')).map(x => x.box_id));
            for (const c of chosen) {
                const key = UNIT_KEY(c.row);
                if (c.row.channel === 'coupang' && blockedBox.has(c.row.box_id)) { manual++; items.push({ id: c.row.id, channel: 'coupang', order_key: c.row.order_key, box_id: c.row.box_id, tracking: c.tr, idem: null, state: 'manual', error: '같은 상자의 다른 줄이 수기·건너뜀이라 상자째 수기' }); continue; }
                if (c.row.channel === 'coupang' && !c.row.order_id) { manual++; items.push({ id: c.row.id, channel: 'coupang', order_key: c.row.order_key, box_id: c.row.box_id, tracking: c.tr, idem: null, state: 'failed', error: '옛 짝 결과(쿠팡 주문번호 없음) — [짝 맞추기]를 다시 해 주세요' }); continue; }   // #838-4 손질(워커2): orderId 없이 보내지 않음
                const u = units.get(key) || { key, channel: c.row.channel, rows: [], tracking: c.tr, product_order_id: c.row.channel === 'naver' ? c.row.order_key : null, box_id: c.row.box_id, order_id: c.row.channel === 'coupang' ? c.row.order_id : (c.row.order_id || c.row.box_id), item_code: c.row.item_code || null,
                    vendor_item_ids: c.row.channel === 'coupang' ? (c.row.box_vendor_items && c.row.box_vendor_items.length ? c.row.box_vendor_items : [c.row.vendor_item_id]).filter(Boolean).map(String) : [] };
                u.rows.push(c.row); if (c.tr < u.tracking) u.tracking = c.tr; units.set(key, u);
            }
            // ③ 준비 저장(A: already = sent·sending·unknown 만 · 그 밖은 이 실행이 덮음)
            await healSending();   // #1186 멈춘 sending → unknown(아래 prev 판정 전에)
            const ready = { naver: 0, coupang: 0, cafe24: 0 }; let already = 0; const readyUnits = [];
            for (const u of units.values()) {
                const prev = (await pool.query(`SELECT run_id, state, tracking FROM invoice_auto_items WHERE idem_key = $1`, [u.key])).rows[0];
                if (prev && BLOCK_STATES.includes(prev.state)) { already += u.rows.length; u.rows.forEach(row => items.push({ id: row.id, channel: u.channel, order_key: row.order_key, box_id: u.box_id, tracking: u.tracking, idem: u.key + ':' + u.tracking, state: 'already', prev_run: prev.run_id, prev_state: prev.state })); continue; }
                await pool.query(`INSERT INTO invoice_auto_items (idem_key, run_id, channel, order_key, tracking, state) VALUES ($1,$2,$3,$4,$5,'ready')
                    ON CONFLICT (idem_key) DO UPDATE SET run_id = EXCLUDED.run_id, tracking = EXCLUDED.tracking, state = 'ready', error_text = NULL, updated_at = now() WHERE invoice_auto_items.state NOT IN ('sent','sending','unknown')`, [u.key, runId, u.channel, u.key.slice(u.channel.length + 1), u.tracking]);
                ready[u.channel]++; readyUnits.push(u);
            }
            const itemOf = (u, row, extra) => ({ id: row.id, channel: u.channel, order_key: row.order_key, box_id: u.box_id, tracking: u.tracking, idem: u.key + ':' + u.tracking, ...extra });
            const actor = adminActor(req) || {};
            if (!wantSend || !sendEnabled) {
                readyUnits.forEach(u => u.rows.forEach(row => items.push(itemOf(u, row, { state: 'ready' }))));
                const reg = { dry: true, ready, already, manual, skipped, at: new Date().toISOString(), items };
                await pool.query(`UPDATE invoice_auto_runs SET register_state = 'prepared', register = $2, registered_at = now(), registered_by = $3 WHERE id = $1`, [runId, JSON.stringify(reg), actor.name || null]);
                await writeAudit({ action: 'invoice_auto_prepare', targetType: 'invoice_auto_run', targetId: runId, changes: { dry: true, ready, already, manual, skipped }, source: 'invoice-auto', actor: adminActor(req) });
                const base = { run_id: runId, dry: true, send_enabled: sendEnabled, ready, already, manual, skipped, items, manual_file: '/api/agent-office/invoice-auto/manual/' + runId };
                if (wantSend && !sendEnabled) return res.status(409).json({ ok: false, error: '자동 송장 전송이 꺼져 있어요(설정 invoice_auto.send_enabled) — 준비만 저장했어요', ...base });
                return res.json({ ok: true, ...base });
            }
            // ④ 전송 — 줄 집기(D: ready → sending · 이 실행 것만 · RETURNING) → 채널 순서 네이버 → 쿠팡 → 카페24
            const claimed = new Set((await pool.query(`UPDATE invoice_auto_items SET state = 'sending', updated_at = now() WHERE idem_key = ANY($1::text[]) AND run_id = $2 AND state = 'ready' RETURNING idem_key`, [readyUnits.map(u => u.key), runId])).rows.map(x => x.idem_key));
            const go = readyUnits.filter(u => claimed.has(u.key));
            readyUnits.filter(u => !claimed.has(u.key)).forEach(u => { already += u.rows.length; u.rows.forEach(row => items.push(itemOf(u, row, { state: 'already', error: '다른 요청이 먼저 집음' }))); });
            const results = new Map();
            const byCh = ch => go.filter(u => u.channel === ch);
            if (byCh('naver').length) { const m = typeof transport.naver === 'function' ? await sendNaver(byCh('naver')) : null; byCh('naver').forEach(u => results.set(u.key, m ? m.get(u.key) : { state: 'failed', error: '네이버 전송 함수 없음' })); }
            if (byCh('coupang').length) { const m = typeof transport.coupang === 'function' ? await sendCoupang(byCh('coupang')) : null; byCh('coupang').forEach(u => results.set(u.key, m ? m.get(u.key) : { state: 'failed', error: '쿠팡 전송 함수 없음' })); }
            if (byCh('cafe24').length) {
                const carrier = String(cfg.cafe24_carrier_code || '').trim();
                const m = (carrier && typeof transport.cafe24 === 'function') ? await sendCafe24(byCh('cafe24'), carrier) : null;
                byCh('cafe24').forEach(u => results.set(u.key, m ? m.get(u.key) : { state: 'failed', error: carrier ? '카페24 전송 함수 없음' : '카페24 CJ 배송사 코드 설정 없음(invoice_auto.cafe24_carrier_code)' }));
            }
            const cnt = { sent: { naver: 0, coupang: 0, cafe24: 0 }, failed: { naver: 0, coupang: 0, cafe24: 0 }, unknown: { naver: 0, coupang: 0, cafe24: 0 } };
            for (const u of go) {
                const rr = results.get(u.key) || { state: 'unknown', error: '결과 없음' };
                await pool.query(`UPDATE invoice_auto_items SET state = $2, error_text = $3, sent_at = CASE WHEN $2 = 'sent' THEN now() ELSE sent_at END, updated_at = now() WHERE idem_key = $1 AND run_id = $4`, [u.key, rr.state, rr.error || null, runId]);
                cnt[rr.state][u.channel]++;
                u.rows.forEach(row => items.push(itemOf(u, row, { state: rr.state, ...(rr.error ? { error: rr.error } : {}) })));
            }
            // ⑤ 전송 뒤 상태 확인(네이버만 · 선택 · 실패해도 결과 그대로)
            let confirmed = null;
            const sentNaver = go.filter(u => u.channel === 'naver' && (results.get(u.key) || {}).state === 'sent').map(u => u.product_order_id);
            if (sentNaver.length && typeof transport.naverQuery === 'function') { try { const st = await transport.naverQuery(sentNaver); confirmed = { naver: sentNaver.filter(id => /DELIVER|DISPATCH/.test(String(st[id] || ''))).length, checked: sentNaver.length }; } catch (e) { confirmed = { error: errMsg(e) }; } }
            const total = k => cnt[k].naver + cnt[k].coupang + cnt[k].cafe24;
            const reg = { dry: false, ready, already, manual, skipped, sent: cnt.sent, failed: cnt.failed, unknown: cnt.unknown, confirmed, at: new Date().toISOString(), items };
            await pool.query(`UPDATE invoice_auto_runs SET register_state = 'sent', register = $2, registered_at = now(), registered_by = $3 WHERE id = $1`, [runId, JSON.stringify(reg), actor.name || null]);
            await writeAudit({ action: 'invoice_auto_send', targetType: 'invoice_auto_run', targetId: runId, changes: { sent: cnt.sent, failed: cnt.failed, unknown: cnt.unknown, already, manual, skipped, confirmed }, source: 'invoice-auto-send', actor: adminActor(req) });
            if (total('failed') + total('unknown')) { try { await notify(`📦 자동 송장 등록 #${runId} — 보냄 ${total('sent')} · 실패 ${total('failed')} · 모름 ${total('unknown')} — 에이전트 오피스 최종발주 화면에서 실패 줄 파일을 내려받아 확인해 주세요`); } catch (_) {} }
            res.json({ ok: true, run_id: runId, dry: false, send_enabled: true, ready, already, manual, skipped, sent: cnt.sent, failed: cnt.failed, unknown: cnt.unknown, confirmed, items, manual_file: '/api/agent-office/invoice-auto/manual/' + runId });
        } catch (e) { log.error('[#838 자동 송장] 등록 실패:', e && e.message); res.status(500).json({ ok: false, error: '등록에 실패했어요 — 보낸 줄이 있을 수 있으니 채널 화면을 먼저 확인해 주세요' }); }
    });

    // #838-4 카페24 배송사 목록(읽기 · 관리자) — CJ대한통운 코드값을 설정 invoice_auto.cafe24_carrier_code 에 넣으려고(워커2 문서 3-3) · scope mall.read_shipping · 응답 원문(배송사 정보뿐 · 손님 정보 0) + CJ 후보
    const cafe24Get = d.cafe24Get || ((p, q) => require('./cafe24.js').apiGet(p, q));   // 서버와 같은 cafe24 모듈 인스턴스(토큰 공유) · 검증은 주입
    app.get('/api/agent-office/invoice-auto/cafe24-carriers', authMiddleware, adminOnly, async (req, res) => {
        try {
            const data = await cafe24Get('/api/v2/admin/carriers', { shop_no: 1 });
            const list = Array.isArray(data && data.carriers) ? data.carriers : [];
            const nameOf = c => String(c.shipping_carrier || c.shipping_carrier_name || c.carrier_name || c.name || '');
            const cj = list.filter(c => /CJ|대한통운/i.test(nameOf(c)));
            res.json({ ok: true, count: list.length, cj_candidates: cj.map(c => ({ shipping_carrier_code: c.shipping_carrier_code, carrier_id: c.carrier_id, name: nameOf(c), default: c.default_shipping_carrier != null ? c.default_shipping_carrier : (c.default != null ? c.default : null) })), raw: data });
        } catch (e) {
            const forbidden = !!(e && e.status === 403);
            res.status(forbidden ? 403 : 502).json({ ok: false, error: forbidden ? '카페24 권한(mall.read_shipping) 없음 — 재승인 확인' : '카페24 배송사 목록을 못 읽었어요: ' + String((e && (e.reason || e.message)) || e).slice(0, 120) });
        }
    });

    // #1339-2 쿠팡 「모름」 줄 다시 확인(사람이 누를 때만 · 쿠팡 쓰기 0 · 읽기 = 발주서 목록) — 최근 7일 쿠팡 unknown 줄 전부
    //   판정 = 그 상자가 INSTRUCT(상품준비중)에 있음 → failed(다음 [짝 맞추기]→[등록]이 다시 보냄) · DEPARTURE·DELIVERING 이고 운송장 같음 → sent · 운송장 다름 = 모름 그대로(글로 알림) · 못 찾음·읽기 실패 = 모름 그대로
    function recheckJudge(row, sheet) {
        if (!sheet) return { state: 'unknown', why: '쿠팡 발주서에서 이 상자를 못 찾았어요(7일 안 상품준비중·배송지시·배송중 아님) — 윙에서 확인' };
        if (sheet.status === 'INSTRUCT') return Number(row.age_s) < 600 ? { state: 'unknown', why: '쿠팡에 아직 상품준비중이지만 보낸 지 10분이 안 됐어요(쿠팡 반영이 늦을 수 있음) — 조금 뒤 다시 확인' }   // 워커3 점검 A-1 반영 지연 틈
            : { state: 'failed', why: '쿠팡에 아직 상품준비중 = 송장 안 들어감 · 다음 [짝 맞추기]→[등록] 때 다시 보내요' };
        const inv = String(sheet.invoice || '').replace(/\D/g, ''), mine = String(row.tracking || '').replace(/\D/g, '');
        if (inv && inv === mine) return { state: 'sent', why: '쿠팡에 ' + sheet.status + ' · 운송장 같음 = 들어감' };
        return { state: 'unknown', why: '쿠팡에 ' + sheet.status + '인데 운송장이 달라요(' + (inv ? '끝 ' + inv.slice(-4) : '없음') + ') — 윙에서 확인', diff: true };
    }
    app.post('/api/agent-office/invoice-auto/recheck', authMiddleware, staffOnly, async (req, res) => {
        if (_busy) return res.status(409).json({ ok: false, error: '다른 짝 맞추기·등록이 도는 중이에요 — 잠시 뒤 다시' });
        if (typeof transport.coupangSheets !== 'function') return res.status(503).json({ ok: false, error: '쿠팡 다시 확인 길이 서버에 없어요(총괄에게)' });
        _busy = true;
        try {
            const rows = (await pool.query(`SELECT idem_key, order_key, tracking, EXTRACT(EPOCH FROM (now() - updated_at))::int AS age_s FROM invoice_auto_items WHERE channel = 'coupang' AND state = 'unknown' AND updated_at > now() - interval '7 days' ORDER BY idem_key`)).rows;
            if (!rows.length) return res.json({ ok: true, checked: 0, sent: 0, failed: 0, unknown: 0, items: [], note: '쿠팡 「모름」 줄이 없어요' });
            let sheets;
            try { sheets = await transport.coupangSheets(7, ['INSTRUCT', 'DEPARTURE', 'DELIVERING']); } catch (e) { return res.status(502).json({ ok: false, error: '쿠팡 발주서를 못 읽었어요(' + String((e && e.message) || e).slice(0, 80) + ') — 바꾼 것 없음 · 잠시 뒤 다시' }); }
            const cnt = { sent: 0, failed: 0, unknown: 0 }, items = [];
            for (const r of rows) {
                const box = String(r.order_key || '').split('|')[0], j = recheckJudge(r, sheets.get(box));
                if (j.state !== 'unknown') await pool.query(`UPDATE invoice_auto_items SET state = $2, error_text = $3, updated_at = now() WHERE idem_key = $1 AND state = 'unknown'`, [r.idem_key, j.state, '#1339 다시 확인: ' + j.why]);
                cnt[j.state]++; items.push({ idem: r.idem_key, box_id: box, state: j.state, why: j.why, diff: !!j.diff });
            }
            await writeAudit({ action: 'invoice_auto_recheck', targetType: 'invoice_auto_items', targetId: null, changes: { checked: rows.length, ...cnt }, source: 'invoice-auto', actor: adminActor(req) });
            res.json({ ok: true, checked: rows.length, ...cnt, items });
        } catch (e) { log.error('[#1339 다시 확인] 실패:', e && e.message); res.status(500).json({ ok: false, error: '다시 확인에 실패했어요 — 잠시 뒤 다시' }); }
        finally { _busy = false; }
    });

    // 실패·모름·수기 줄 엑셀(손님 이름 가림 · 번호·주소 0) — 네이버 「발송처리」 시트 = 센터 엑셀 일괄발송 4칸 꼴
    app.get('/api/agent-office/invoice-auto/manual/:id', authMiddleware, async (req, res) => {
        try {
            const runId = parseInt(req.params.id, 10);
            const r = await pool.query(`SELECT id, ship_date, result, register FROM invoice_auto_runs WHERE id = $1`, [runId]);
            if (!r.rows.length) return res.status(404).json({ ok: false, error: '그 실행이 없어요' });
            const card = r.rows[0].result || {}, reg = r.rows[0].register || {}; const byId = new Map((card.rows || []).map(x => [x.id, x]));
            const bad = (reg.items || []).filter(x => !/^(ready|already|sent|skipped)$/.test(x.state || ''));   // #961 화면 숫자(failRows)와 같은 기준
            const why = manualWhy;
            const wb = new ExcelJS.Workbook();
            const s1 = wb.addWorksheet('발송처리'); s1.addRow(['상품주문번호', '배송방법', '택배사', '송장번호', '받는분(가림)', '옵션', '사유']);
            const s2 = wb.addWorksheet('쿠팡·자사몰'); s2.addRow(['채널', '주문번호', '배송번호·품주코드', '운송장', '받는분(가림)', '옵션', '사유']);
            for (const x of bad) {
                const row = byId.get(x.id) || {}; const tr = x.tracking || '';
                if (x.channel === 'naver') s1.addRow([row.order_key || x.order_key, '택배,등기,소포', 'CJ대한통운', tr, row.recipient_masked || '', row.option || '', why(x)]);
                else s2.addRow([x.channel === 'coupang' ? '쿠팡' : '자사몰', row.order_id || '', x.channel === 'coupang' ? (row.box_id || '') : (row.item_code || ''), tr, row.recipient_masked || '', row.option || '', why(x)]);
            }
            [s1, s2].forEach(ws => { ws.getRow(1).font = { bold: true }; ws.columns.forEach(c => { c.width = 22; }); });
            const buf = await wb.xlsx.writeBuffer();
            res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
            res.setHeader('Content-Disposition', "attachment; filename*=UTF-8''" + encodeURIComponent('자동송장_수기확인_#' + runId + '.xlsx'));
            res.send(Buffer.from(buf));
        } catch (e) { log.error('[#838 자동 송장] 수기 파일 실패:', e && e.message); res.status(500).json({ ok: false, error: '파일을 만들지 못했어요' }); }
    });

    return { initDB };
};
module.exports.unmatchedWhy = unmatchedWhy;
module.exports.manualWhy = manualWhy;
module.exports.matchShipments = matchShipments;
module.exports.normOrders = normOrders;
module.exports.normShips = normShips;
module.exports.buildCard = buildCard;
module.exports.prodMatch = prodMatch;
module.exports.maskRecipient = maskRecipient;
module.exports.stripPII = stripPII;
module.exports.canonOf = canonOf;
module.exports.partnerGuess = partnerGuess;   // #1051

module.exports.fileShipDate = fileShipDate;
module.exports.exCarry = exCarry;   // #1383
module.exports.skipExcept = skipExcept;   // #1383   // #1186
module.exports.realDay = realDay;
