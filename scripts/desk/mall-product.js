// #1334-C3(대표 12/1 「새 상품 등록도 창구에서」) 창구용 — 자사몰(카페24) 상품 열기·닫기 · 관리자 화면에서 품목을 더한 뒤의 뒤처리
//   node scripts/desk/mall-product.js after-add <상품> [지시 id]        관리자 화면에서 [품목추가]로 더한 새 품목(추가금 0 · 미노출)을 네이버 같은 글자 옵션에 맞춰
//                                                                    추가금 + 판매 T·진열 T 를 한 번에 → 다시 읽어 확인. 지시 id 를 빼면 계획만(쓰기 0)
//   node scripts/desk/mall-product.js open  <상품> [지시 id]            상품 자체를 엶 = 진열 T + 판매 T 를 **같이**(🔴 판매만 보내면 ok 가 와도 안 바뀜 · #1226 실측)
//   node scripts/desk/mall-product.js close <상품> [지시 id]            상품 자체를 내림 = 진열 F + 판매 F
//   node scripts/desk/mall-product.js revert <상품> [지시 id --of <되돌릴 기록의 지시 번호>] [--force]   이 도구로 바꾼 마지막 것을 되돌림(after-add · open · close) · 지시 id 를 빼면 계획만
//        그 뒤 값이 또 바뀌었으면 멈춤(--force 는 되묻기 뒤) · 다시 여는 되돌리기는 open 과 같은 가격 대조 · after-add 되돌리기는 판매·진열만(추가금·minAdd 는 안 건드림)
//   🔴 평일 08:30~10:30(발송 직전)에는 실행 갈래(after-add·open·close·revert·create)가 멈춘다 — 계획은 됨
//   node scripts/desk/mall-product.js category <상품> [지시 id] [--add <분류번호,…>] [--like c109] [--remove <분류번호,…>]   #1335-A 카페24 분류 보기(인자 없으면 지금 분류 + 고를 수 있는 목록)·넣기·빼기
//        <상품> = 연결된 상품 · 이 도구로 만든 상품(c번호) · 시험 상품 · 되돌리기 = revert <상품> <지시 id> --of <번호> · 홈 카테고리 화면(스킨 낱말)과는 별개
//   node scripts/desk/mall-product.js create <네이버 상품번호> [지시 id] --name "<자사몰 상품 이름>" [--group "<옵션 묶음 이름>"]
//        네이버 상품을 본떠 카페24 「새 상품」을 만듦 = 진열 F·판매 F(손님에게 안 보임) · 면세(tax_type B) · 옵션 = 네이버에서 지금 파는 옵션 글자 그대로(묶음 하나) · 품목 추가금까지.
//        지시 id 를 빼면 계획만. 만든 뒤 = mall-link.js link <네이버> <c번호> <지시> --then(연결·대표그림·상세) → open. 하루 2개까지 · 같은 이름 상품이 있으면 멈춤.
//        🔴 카페24 상품은 API 로 지우지 않는다(이 도구에 삭제 없음) — 잘못 만든 것은 진열·판매 F 그대로 두고 관리자 화면에서 정리.
//        근거(카페24 공식 문서 2026-09-01 판 · apidocs.cafe24.com post-products / post-products-by-product-no-options): 필수 = product_name·price·supply_price · display/selling 기본 F ·
//        tax_type A 과세·B 면세·C 영세 · 「옵션을 등록하면 품목은 자동으로 생성됩니다」. 서버 시험 상품 등록(#739 test_product_create)과 같은 본문 꼴.
//   <상품> = 네이버 상품번호 · c109 같은 카페24 번호(동기화 연결표 cafe24_sync_map 에 있는 상품만)
//   🔴 품목(옵션값)을 「더하는」 일은 카페24 API 로 안 된다(옵션 수정 PUT 에 값을 늘리면 422 · docs/737) → 관리자 화면: 상품 수정 › 옵션/재고 설정 › 옵션값 추가 › [품목추가] › 저장.
//      이 도구는 그 「뒤」만 한다. 옵션 글자는 네이버와 글자까지 같게 넣을 것(앞 번호 「1. 」만 무시).
//   규칙: 기본가가 바뀌어야 하면(새 옵션이 가장 싼 옵션) 멈춘다 → 먼저 mall-price.js apply <상품> <지시 id> --with-hidden.
//         네이버 재고 0 옵션은 열지 않는다. 「네이버 전용」 열쇠(cafe24_sync_ignore_opts)에 든 옵션을 열면 그 열쇠를 같이 뺀다(안 빼면 홈에서 그 줄이 계속 숨는다).
//   카페24 호출 = 서버 러너 raw(열쇠는 실서버에만) · 이 도구가 보내는 것은 아래 guard() 가 허용한 경로·메서드·칸뿐(DELETE 0 · /products 아래만).
//   🔴 실제 카페24 쓰기는 미검증(#1334 시공 = 가짜 러너 검증까지) — 첫 실제 사용 때 다시 읽은 값(recheck)을 꼭 볼 것.
'use strict';
const path = require('path');
const nrm = s => String(s || '').normalize('NFC').replace(/\s+/g, ' ').trim();
const noNum = s => nrm(s).replace(/^\d+\.\s*/, '');
const nText = o => (o.n1 && o.n2) ? `${o.n1} · ${o.n2}` : (o.n2 || o.n1 || '');
const won = n => n == null ? '—' : Number(n).toLocaleString('ko-KR');
const PREV_KEY = 'mall_product_prev', REQ_KEY = 'cafe24_product_request';

// ── 러너로 보내는 것 좁히기(총괄 12/1: raw 를 쓰되 도구 쪽에서 경로·메서드·본문 칸 단언)
const P_PRODUCT = /^\/api\/v2\/admin\/products\/\d{1,7}$/, P_VARIANTS = /^\/api\/v2\/admin\/products\/\d{1,7}\/variants$/, P_VARIANT = /^\/api\/v2\/admin\/products\/\d{1,7}\/variants\/[A-Z0-9]{12}$/;
const TF = v => v === 'T' || v === 'F';
const P_PRODUCTS = '/api/v2/admin/products', P_OPTIONS = /^\/api\/v2\/admin\/products\/(\d{1,7})\/options$/;
const only = (o, keys) => !!o && typeof o === 'object' && !Array.isArray(o) && Object.keys(o).every(k => keys.includes(k));
// ctx.created = 이번 실행에서 이 도구가 방금 만든 상품 번호(Set) — 옵션 등록(POST)은 그 상품에만(기존 상품에 옵션 POST = 품목 초기화 위험 · docs/737)
function guard(req, ctx) {
    const m = String(req && req.method || '').toUpperCase(), p = String(req && req.path || '');
    if (!req || req.action !== 'raw') throw new Error('가드: action 은 raw 만');
    if (m === 'GET') {
        if (p === '/api/v2/admin/categories') { if (!only(req.query, ['offset', 'limit']) || !Number.isInteger(req.query.limit) || req.query.limit > 100 || !Number.isInteger(req.query.offset) || req.query.offset < 0) throw new Error('가드: 분류 목록은 offset·limit 으로만'); return req; }   // #1335-A 분류 목록 읽기
        if (p === P_PRODUCTS) { if (!only(req.query, ['product_name', 'fields', 'limit']) || typeof req.query.product_name !== 'string' || !req.query.product_name) throw new Error('가드: 상품 찾기는 이름으로만'); return req; }
        if (!(P_PRODUCT.test(p) || P_VARIANTS.test(p))) throw new Error('가드: 읽기는 상품·품목 목록만 — ' + p); return req;
    }
    if (m === 'POST') {
        const b = req.body, r = b && b.request;
        if (!b || b.shop_no !== 1 || !r || !only(b, ['shop_no', 'request'])) throw new Error('가드: 본문 꼴이 { shop_no:1, request:{…} } 가 아니에요');
        if (p === P_PRODUCTS) {   // 새 상품 = 안 보이게 · 면세 · 정해 둔 칸만
            if (!only(r, ['product_name', 'price', 'supply_price', 'display', 'selling', 'tax_type'])) throw new Error('가드: 상품 등록에 허용하지 않은 칸이 있어요');
            if (r.display !== 'F' || r.selling !== 'F') throw new Error('가드: 새 상품은 진열 F · 판매 F 로만 만들어요');
            if (r.tax_type !== 'B') throw new Error('가드: 새 상품은 면세(tax_type B)로만 만들어요(농산물)');
            if (typeof r.product_name !== 'string' || !r.product_name.trim() || r.product_name.length > 250) throw new Error('가드: 상품 이름은 1~250자');
            if (!/^[1-9]\d{2,7}$/.test(String(r.price)) || String(r.supply_price) !== String(r.price)) throw new Error('가드: 판매가는 100원 이상 정수 글자 · 공급가는 판매가와 같게');
            return req;
        }
        const mo = P_OPTIONS.exec(p);
        if (mo) {
            if (!ctx || !ctx.created || !ctx.created.has(Number(mo[1]))) throw new Error('가드: 옵션 등록은 방금 만든 상품에만 해요(기존 상품의 옵션은 관리자 화면)');
            if (!only(r, ['has_option', 'option_type', 'option_list_type', 'options']) || r.has_option !== 'T' || r.option_type !== 'T' || r.option_list_type !== 'S') throw new Error('가드: 옵션 등록 꼴이 조합형·분리선택 한 묶음이 아니에요');
            if (!Array.isArray(r.options) || r.options.length !== 1 || !only(r.options[0], ['option_name', 'option_value']) || typeof r.options[0].option_name !== 'string' || !r.options[0].option_name.trim()) throw new Error('가드: 옵션 묶음은 하나만');
            const vs = r.options[0].option_value;
            if (!Array.isArray(vs) || !vs.length || vs.length > 60 || vs.some(v => !only(v, ['option_text']) || typeof v.option_text !== 'string' || !v.option_text.trim()) || new Set(vs.map(v => v.option_text)).size !== vs.length) throw new Error('가드: 옵션값은 1~60개 · 글자만 · 겹치지 않게');
            return req;
        }
        throw new Error('가드: 허용하지 않는 POST 경로 — ' + p);
    }
    if (m !== 'PUT') throw new Error('가드: 이 도구는 GET·PUT·POST(새 상품) 만 보내요(' + m + ')');
    const b = req.body, r = b && b.request;
    if (!b || b.shop_no !== 1 || !r || typeof r !== 'object' || Object.keys(b).some(k => k !== 'shop_no' && k !== 'request')) throw new Error('가드: 본문 꼴이 { shop_no:1, request:{…} } 가 아니에요');
    const keys = Object.keys(r);
    if (P_PRODUCT.test(p) && keys.length && keys.every(k => k === 'add_category_no' || k === 'delete_category_no')) {   // #1335-A 분류 넣기·빼기 = 그 두 칸만 · 번호는 ctx 가 읽어 둔 것만
        const okNo = n => Number.isInteger(n) && n > 0, a = r.add_category_no, d = r.delete_category_no;
        if (!ctx || !(ctx.cats instanceof Set) || !(ctx.current instanceof Set)) throw new Error('가드: 분류 변경은 분류 목록·지금 분류를 읽은 뒤에만');
        if (a !== undefined && (!Array.isArray(a) || !a.length || a.length > 5 || a.some(x => !only(x, ['category_no', 'recommend', 'new']) || !okNo(x.category_no) || x.recommend !== 'F' || x.new !== 'F' || !ctx.cats.has(x.category_no) || ctx.current.has(x.category_no)))) throw new Error('가드: 넣을 분류는 1~5개 · 분류 목록에 있고 지금 안 들어 있는 번호만 · 추천·신상품 표시는 F');
        if (d !== undefined && (!Array.isArray(d) || !d.length || d.length > 5 || d.some(n => !okNo(n) || !ctx.current.has(n)))) throw new Error('가드: 뺄 분류는 1~5개 · 지금 들어 있는 번호만');
        if (a && d && a.some(x => d.includes(x.category_no))) throw new Error('가드: 같은 분류를 넣으면서 뺄 수 없어요');
        return req;
    }
    if (P_PRODUCT.test(p)) {   // 상품 열기·닫기 = display + selling 둘 다 · 같은 값
        if (keys.length !== 2 || !TF(r.display) || !TF(r.selling) || r.display !== r.selling) throw new Error('가드: 상품 PUT 은 display·selling 두 칸을 같은 값(T/T · F/F)으로만');
        return req;
    }
    if (P_VARIANT.test(p)) {   // 품목 = 추가금 · 판매 · 진열 칸만
        if (!keys.length || keys.some(k => !['additional_amount', 'selling', 'display'].includes(k))) throw new Error('가드: 품목 PUT 은 additional_amount·selling·display 칸만');
        if ('additional_amount' in r && !/^\d{1,7}$/.test(String(r.additional_amount))) throw new Error('가드: 추가금은 0 이상 정수 글자');
        if (('selling' in r && !TF(r.selling)) || ('display' in r && !TF(r.display))) throw new Error('가드: selling·display 는 T/F');
        if (('selling' in r) !== ('display' in r)) throw new Error('가드: 품목 판매·진열은 같이 보냄');
        return req;
    }
    throw new Error('가드: 허용하지 않는 경로 — ' + p);
}
// 러너는 한 칸(요청 줄 하나) — 다른 도구의 요청이 남아 있으면 비워질 때까지 기다렸다 보낸다(최대 3분)
async function send(M, req, ctx) {
    guard(req, ctx);
    for (let i = 0; i < 36; i++) { const cur = await M.cfgGet(REQ_KEY); if (!cur) break; if (i === 35) throw new Error('카페24 러너가 다른 요청을 3분째 들고 있어요 — 잠시 뒤 다시(다른 창이 카페24 일을 하는 중일 수 있어요)'); await M.sleep(5000); }
    // 응답 짝 맞추기(#1334-C3): 서버가 결과에 raw_req{method,path,tag}를 실어 주면(v5.9.870 뒤) 내 요청의 답인지 대조한다. 그 칸이 없는 옛 서버면 종전 방식(대조 없음 · create 는 따로 다시 읽어 확인)
    const tag = 'mp' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8), r = await M.c24({ ...req, tag });
    const q = r && r.raw_req;
    if (q && (String(q.method) !== String(req.method).toUpperCase() || String(q.path) !== String(req.path) || q.tag !== tag)) {
        const e = new Error(`카페24 러너에서 다른 요청의 답이 섞여 왔어요(${q.method} ${String(q.path).slice(0, 60)}) — 내 요청(${req.method} ${req.path})이 실행됐는지 모릅니다 · 다시 실행하지 말고 총괄에게`); e.mixed = true; throw e;
    }
    return r;
}
const putVar = (M, cno, code, request) => send(M, { action: 'raw', method: 'PUT', path: `/api/v2/admin/products/${cno}/variants/${code}`, body: { shop_no: 1, request } });
const putProd = (M, cno, v) => send(M, { action: 'raw', method: 'PUT', path: `/api/v2/admin/products/${cno}`, body: { shop_no: 1, request: { display: v, selling: v } } });
const resOf = (M, what, r) => ({ what, ok: M.c24Ok(r), err: M.c24Ok(r) ? undefined : JSON.stringify(r).slice(0, 160) });

function resolveIn(map, arg) {
    const s = String(arg || '').trim(); let nno = null;
    if (/^\d{9,}$/.test(s)) nno = s;
    else if (/^c\d+$/i.test(s)) nno = (Object.entries(map).find(([, m]) => String(m.c24) === s.slice(1)) || [])[0];
    else throw new Error('상품은 네이버 상품번호 또는 c109 같은 카페24 번호로 알려 주세요');
    if (!nno || !map[nno]) throw new Error('자사몰과 연결된 상품이 아니에요(동기화 연결표에 없음): ' + s + ' — 새 상품이면 먼저 mall-link.js link');
    return { nno, cno: map[nno].c24, minAdd: Number(map[nno].minAdd) || 0 };
}

// ── after-add 계획(순수 함수 · 검증이 그대로 부름) — nv = _mall.naverLive 한 상품 · c = _mall.c24Product · keyOf = cafe24OptKey
function planAfterAdd({ nv, c, minAdd, ignoreKeys, keyOf }) {
    const P = { name: String(nv.name || '').slice(0, 30), naver_base: nv.discPrice, c24_base: c.base, c24_state: `판매 ${c.selling} · 진열 ${c.display}`, rows: [], puts: [], stops: [], notes: [], ignore_remove: [] };
    if (nv.optsNone || !(nv.opts || []).length) { P.stops.push('네이버가 옵션 없는 단일 상품이에요 — 이 명령 대상이 아니에요'); return P; }
    const usable = nv.opts.filter(o => o.usable), selling = usable.filter(o => !(Number(o.stock) <= 0));
    if (!usable.length) { P.stops.push('네이버에 판매 중인 옵션이 없어요'); return P; }
    const liveMin = Math.min(...usable.map(o => o.price)), targetBase = nv.discPrice + liveMin;
    P.target_base = targetBase;
    const isLive = v => v.selling === 'T' && v.display === 'T';
    const find = o => { const t = nrm(nText(o)); let h = c.vars.filter(v => nrm(v.name) === t); if (!h.length) h = c.vars.filter(v => noNum(v.name) === noNum(t)); return h; };
    for (const o of usable) {
        const txt = nText(o), pay = nv.discPrice + o.price, h = find(o);
        if (h.length > 1) { P.stops.push(`「${txt}」와 이름이 같은 카페24 품목이 ${h.length}개예요 — 어느 것인지 정할 수 없어 멈춥니다`); continue; }
        if (!h.length) { P.rows.push({ opt: txt, naver: pay, state: '카페24에 없음 — 관리자 화면에서 [품목추가] 먼저(글자까지 같게)' }); continue; }
        const v = h[0]; if (isLive(v)) continue;   // 이미 파는 품목은 이 명령 대상이 아님(가격은 mall-price)
        if (Number(o.stock) <= 0) { P.rows.push({ opt: txt, code: v.code, naver: pay, state: '네이버 재고 0 — 열지 않음' }); continue; }
        const add = pay - targetBase, row = { opt: txt, code: v.code, naver: pay, c24_now: c.base + v.add, add_now: v.add, add_new: add, now: `${v.selling}/${v.display}`, state: '엶(추가금 + 판매 T·진열 T)' };
        if (add < 0) { row.state = '막음(음수 추가금)'; P.stops.push(`「${txt}」는 지금 기본가보다 싸요 — 기본가부터 바꿔야 해요`); P.rows.push(row); continue; }
        const k = keyOf(txt); if (k && ignoreKeys.has(k) && !P.ignore_remove.includes(k)) P.ignore_remove.push(k);
        P.puts.push({ code: v.code, name: v.name, request: { additional_amount: String(add), selling: 'T', display: 'T' }, before: { add: v.add, selling: v.selling, display: v.display }, pay_after: pay });
        P.rows.push(row);
    }
    if (targetBase !== c.base) P.stops.push(`기본가가 ${won(c.base)} → ${won(targetBase)}원으로 바뀌어야 해요(가장 싼 옵션이 달라짐) — 먼저 「node scripts/desk/mall-price.js apply <상품> <지시 id> --with-hidden」 으로 기본가·추가금을 맞춘 뒤 다시 실행하세요`);
    const missing = P.rows.filter(r => /^카페24에 없음/.test(r.state)).length;
    if (missing) P.notes.push(`네이버 옵션 ${missing}개는 카페24에 품목이 아직 없어요 — 관리자 화면에서 더한 뒤 이 명령을 다시`);
    if (P.ignore_remove.length) P.notes.push('「네이버 전용」으로 등록돼 있던 옵션이에요 — 열면서 그 열쇠를 같이 뺍니다(안 빼면 홈에서 그 줄이 숨어요): ' + P.ignore_remove.join(' · '));
    if (c.selling !== 'T' || c.display !== 'T') P.notes.push(`상품 자체가 ${P.c24_state} 예요 — 품목을 열어도 손님에게는 안 보여요(상품을 여는 것은 open)`);
    if (liveMin !== minAdd) P.minAdd_change = { from: minAdd, to: liveMin };
    P.selling_naver = selling.length;
    P.can_apply = !P.stops.length && P.puts.length > 0;
    if (!P.puts.length && !P.stops.length) P.notes.push('열 품목이 없어요 — 네이버와 글자가 같은 미노출 품목이 없습니다');
    return P;
}
const table = P => P.rows.map(r => `${r.state} | 네이버 ${won(r.naver)}${r.add_new != null ? ` | 추가금 ${won(r.add_now)}→${won(r.add_new)}` : ''}${r.now ? ` | 지금 ${r.now}` : ''} | ${r.opt}`);

async function load(M, arg) {
    const map = ((await M.cfgGet('cafe24_sync_map')) || {}).map || {}; const R = resolveIn(map, arg);
    return R;
}
async function saveBefore(M, nno, rec) { const prev = (await M.cfgGet(PREV_KEY)) || {}; const list = Array.isArray(prev[nno]) ? prev[nno] : []; list.push(rec); prev[nno] = list.slice(-5); await M.cfgSet(PREV_KEY, prev); }
// 인수인계 한 줄(#1334 handover.js · 칸 = what·where·before·after·backup·revert·left) — 못 적어도 본 일은 그대로(결과의 handover 칸에 「못 적음」)
async function handover(M, orderId, item) { try { const r = await (M.handover || require('./handover.js').add)(M.pool, orderId, item); return (r && r.ref) || null; } catch (e) { return '못 적음(직접 handover.js add): ' + String(e && e.message || e).slice(0, 120); } }
// 평일 08:30~10:30(직원 발주·발송 직전)에는 손님 화면이 바뀌는 쓰기를 하지 않는다(계획 갈래는 됨)
function busyWindow(ms) { const k = new Date(ms + 9 * 3600e3), dow = k.getUTCDay(), hm = k.getUTCHours() * 60 + k.getUTCMinutes(); return dow >= 1 && dow <= 5 && hm >= 8 * 60 + 30 && hm < 10 * 60 + 30; }
const isBusy = M => busyWindow(M.now ? M.now() : Date.now());
const BUSY = { ok: false, stopped: true, why: '평일 08:30~10:30(발송 직전)엔 바꾸지 않아요 — 10:30 뒤에 같은 명령으로', note: '바꾼 것 없음' };
// 상품을 열어도 되는 가격인가 — 네이버 실시간과 대조(open · T/T 로 가는 revert 가 같이 씀). 05:10 자동 동기화는 진열 T 상품만 맞춰서 내려가 있던 동안 어긋나도 경보가 없었을 수 있다
async function priceGate(M, R, c) {
    const stops = [], notes = [], liveVars = c.vars.filter(v => v.selling === 'T' && v.display === 'T');
    if (c.vars.some(v => v.name) && !liveVars.length) stops.push('파는 품목이 하나도 없어요(전부 미노출) — 먼저 품목을 여세요(after-add 또는 mall-price.js show)');
    let nv = null; try { nv = (await M.naverLive([R.nno]))[R.nno]; } catch (e) { stops.push('네이버 실시간 조회가 안 돼 지금은 열지 않아요(가격이 맞는지 확인 못 함): ' + String(e.message).slice(0, 80)); }
    if (!nv) return { stops, notes };
    if (nv.statusType && nv.statusType !== 'SALE') notes.push(`네이버 상품 상태 = ${nv.statusType}(판매 중 아님) — 자사몰만 먼저 여는 것이 맞는지 확인하세요`);
    const usable = (nv.opts || []).filter(o => o.usable), bad = [];
    if (nv.optsNone || !(nv.opts || []).length) {   // 네이버가 옵션 없는 단일 상품 = 카페24 기본가가 곧 결제가
        if (c.base !== nv.discPrice) bad.push(`기본가 ${won(c.base)} ≠ 네이버 결제가 ${won(nv.discPrice)}`);
    } else if (!usable.length) stops.push('네이버에 판매 중인 옵션이 없어요');
    else {
        const base = nv.discPrice + Math.min(...usable.map(o => o.price)); let paired = 0;
        if (base !== c.base) bad.push(`기본가 ${won(c.base)} ≠ ${won(base)}`);
        const lone = [];
        for (const v of liveVars) {
            // 네이버 쪽 짝 = 글자까지 같은 것 먼저 · 없으면 앞 번호를 뺀 글자 · 그래도 둘 이상이면 어느 값과 견줄지 몰라 멈춤
            let cand = usable.filter(x => nrm(nText(x)) === nrm(v.name)); if (!cand.length) cand = usable.filter(x => noNum(nText(x)) === noNum(v.name));
            if (cand.length > 1) { stops.push(`「${String(v.name).slice(-30)}」와 글자가 같은 네이버 판매 옵션이 ${cand.length}개예요 — 어느 가격과 맞출지 정할 수 없어 열지 않아요`); paired++; continue; }
            if (!cand.length) { lone.push(String(v.name).slice(-30)); continue; }
            paired++; if (c.base + v.add !== nv.discPrice + cand[0].price) bad.push(`${String(v.name).slice(-20)} ${won(c.base + v.add)} ≠ ${won(nv.discPrice + cand[0].price)}`);
        }
        if (lone.length && paired) notes.push(`네이버 판매 옵션에 짝이 없는 자사몰 품목 ${lone.length}개는 가격을 대조하지 못했어요(자사몰 전용이면 그대로): ${lone.slice(0, 5).join(' · ')}${lone.length > 5 ? ' …' : ''}`);
        if (liveVars.length && !paired) stops.push('카페24에서 파는 품목 가운데 네이버 판매 옵션과 글자가 같은 것이 하나도 없어요 — 가격이 맞는지 확인할 수 없어 열지 않아요(옵션 글자부터 맞추기)');
    }
    if (bad.length) stops.push('결제가가 네이버와 달라요 — 먼저 「mall-price.js apply」 로 맞춘 뒤 여세요: ' + bad.slice(0, 4).join(' · ') + (bad.length > 4 ? ` 외 ${bad.length - 4}` : ''));
    return { stops, notes };
}

async function afterAdd(M, arg, orderId, keyOf) {
    const R = await load(M, arg);
    const nv = (await M.naverLive([R.nno]))[R.nno];   // 여는 판단은 네이버 실시간 값으로만(스냅샷으로 물러나지 않음 · mall-price hide 와 같은 까닭)
    const c = await M.c24Product(R.cno);
    const igCfg = (await M.cfgGet('cafe24_sync_ignore_opts')) || {}, ignoreKeys = new Set(Array.isArray(igCfg.keys) ? igCfg.keys.map(String) : []);
    const P = planAfterAdd({ nv, c, minAdd: R.minAdd, ignoreKeys, keyOf });
    const head = { nno: R.nno, cno: R.cno, name: P.name, source: '네이버 실시간', c24_state: P.c24_state, table: table(P), will_open: P.puts.map(t => `${t.name} = ${won(t.pay_after)}원`), stops: P.stops, notes: P.notes };
    if (!orderId) return { ...head, can_apply: P.can_apply, note: '계획만 — 아직 아무것도 바꾸지 않았어요(실행하려면 끝에 지시 id)' };
    if (P.stops.length) return { ok: false, stopped: true, ...head, note: '멈췄어요 — 바꾼 것 없음' };
    if (!P.can_apply) return { ok: true, changed: false, ...head, note: '열 품목이 없어요 — 바꾼 것 없음' };
    if (isBusy(M)) return { ...BUSY, ...head };
    const actor = await M.who(orderId);
    await saveBefore(M, R.nno, { at: new Date().toISOString(), order_id: orderId, by: actor, mode: 'after-add', cno: R.cno, minAdd: R.minAdd, ignore_removed: P.ignore_remove, vars: P.puts.map(t => ({ code: t.code, name: t.name, ...t.before, after: { add: Number(t.request.additional_amount), selling: 'T', display: 'T' } })) });
    const res = []; let i = 0;
    for (const t of P.puts) { await M.stepLog(orderId, `자사몰 새 품목: ${++i}/${P.puts.length} 여는 중`); res.push(resOf(M, t.code + ' ' + String(t.name).slice(-24), await putVar(M, R.cno, t.code, t.request))); }
    const allOk = res.every(r => r.ok);
    if (allOk && P.ignore_remove.length) {   // 쓰기 직전에 다시 읽어 그 열쇠만 뺀다(그 사이 config-set·다른 창이 고친 열쇠·note 를 덮지 않게)
        const cur = (await M.cfgGet('cafe24_sync_ignore_opts')) || {}, keys = Array.isArray(cur.keys) ? cur.keys : [];
        if (keys.some(k => P.ignore_remove.includes(String(k)))) await M.cfgSet('cafe24_sync_ignore_opts', { ...cur, keys: keys.filter(k => !P.ignore_remove.includes(String(k))) });
    }
    if (allOk && P.minAdd_change) { const cfg = await M.cfgGet('cafe24_sync_map'); if (cfg && cfg.map && cfg.map[R.nno]) { cfg.map[R.nno].minAdd = P.minAdd_change.to; await M.cfgSet('cafe24_sync_map', cfg); } }
    await M.audit('cafe24_variant_update', 'cafe24_product', R.cno, { tool: 'mall-product', mode: 'after-add', order_id: orderId, naver_no: R.nno, puts: P.puts, ignore_removed: allOk ? P.ignore_remove : [], results: res }, actor);
    await M.stepLog(orderId, '자사몰 새 품목: 카페24가 새 값을 보여 줄 때까지 90초 대기'); await M.sleep(90000);
    const aft = await M.c24Product(R.cno), bad = [];
    for (const t of P.puts) { const v = aft.vars.find(x => x.code === t.code); if (!v || v.selling !== 'T' || v.display !== 'T' || aft.base + v.add !== t.pay_after) bad.push(`${String(t.name).slice(-24)} ${v ? `${v.selling}/${v.display} ${aft.base + v.add}` : '없음'} ≠ T/T ${t.pay_after}`); }
    const ho = await handover(M, orderId, { what: ('자사몰 새 품목 엶: ' + P.puts.map(t => `${noNum(t.name)} ${won(t.pay_after)}원`).join(' · ')).slice(0, 380), where: `카페24 c${R.cno} · 네이버 ${R.nno}`, before: P.puts.map(t => `${t.code} 추가금 ${t.before.add} ${t.before.selling}/${t.before.display}`).join(' · '),
        after: allOk && !bad.length ? P.puts.map(t => `${t.code} 추가금 ${t.request.additional_amount} T/T`).join(' · ') : '확인 필요(다시 읽은 값이 다름)', revert: `node scripts/desk/mall-product.js revert ${R.nno} <지시 id>`, left: '화면 가격(mall-price screen)·결제창(checkout)·단가표·판매현황 줄 확인' + (allOk && P.ignore_remove.length ? ' · 네이버 전용 열쇠 뺌: ' + P.ignore_remove.join(' , ') : '') });
    return { ok: allOk && !bad.length, changed: true, ...head, handover: ho, put_fail: res.filter(r => !r.ok), recheck_bad: bad, ignore_removed: allOk ? P.ignore_remove : [],
        undo: `node scripts/desk/mall-product.js revert ${R.nno} <지시 id>`,
        next: [`node scripts/desk/mall-price.js screen ${R.nno} <지시 id>  (화면 가격 = 결제가)`, `node scripts/desk/mall-price.js checkout ${R.nno} "<새 옵션 글자>"  (결제창 금액)`, `node scripts/desk/mall-sync.js preview ${R.nno}  (홈 옵션 줄은 네이버 스냅샷으로 그려져요 — 안 보이면 run)`],
        remind: '송장변환·발주 매칭은 품목별 금액(단가표)·판매현황에 그 품목 줄이 있어야 해요 — 없으면 주문이 미매칭으로 남아요',
        note: bad.length ? '다시 읽은 값이 아직 달라요 — 카페24 조회는 몇 분 늦을 수 있어요. 3분 뒤 mall-price.js preview 로 확인하고 그래도 다르면 총괄에게' : `새 품목 ${P.puts.length}개를 열었어요(추가금 + 판매·진열)` };
}

async function openClose(M, cmd, arg, orderId) {
    const R = await load(M, arg), want = cmd === 'open' ? 'T' : 'F';
    const c = await M.c24Product(R.cno), liveVars = c.vars.filter(v => v.selling === 'T' && v.display === 'T');
    const stops = [], notes = [];
    if (c.selling === want && c.display === want) stops.push(`이미 ${want === 'T' ? '열려' : '내려가'} 있어요(판매 ${c.selling} · 진열 ${c.display})`);
    if (cmd === 'open') { const g = await priceGate(M, R, c); stops.push(...g.stops); notes.push(...g.notes); }
    else notes.push('내리면 장바구니에 담아 둔 손님도 살 수 없어요 · 05:10 자동 동기화는 진열 T 상품만 맞추니 내려 둔 동안 가격은 따라가지 않아요');
    const head = { nno: R.nno, cno: R.cno, name: String(c.name).slice(0, 30), action: cmd === 'open' ? '상품 엶(진열 T + 판매 T)' : '상품 내림(진열 F + 판매 F)', now: `판매 ${c.selling} · 진열 ${c.display}`, live_variants: liveVars.length, stops, notes };
    if (!orderId) return { ...head, can_apply: !stops.length, note: '계획만 — 아직 아무것도 바꾸지 않았어요(실행하려면 끝에 지시 id)' };
    if (stops.length) return { ok: false, stopped: true, ...head, note: '멈췄어요 — 바꾼 것 없음' };
    if (isBusy(M)) return { ...BUSY, ...head };
    const actor = await M.who(orderId);
    await saveBefore(M, R.nno, { at: new Date().toISOString(), order_id: orderId, by: actor, mode: cmd, cno: R.cno, product: { selling: c.selling, display: c.display }, after: { selling: want, display: want } });
    const r = resOf(M, `상품 c${R.cno} ${want}/${want}`, await putProd(M, R.cno, want));
    await M.audit('cafe24_product_update', 'cafe24_product', R.cno, { tool: 'mall-product', mode: cmd, order_id: orderId, naver_no: R.nno, before: { selling: c.selling, display: c.display }, want, result: r }, actor);
    await M.stepLog(orderId, `자사몰 상품 ${cmd === 'open' ? '열기' : '내리기'}: 카페24가 새 값을 보여 줄 때까지 90초 대기`); await M.sleep(90000);
    const aft = await M.c24Product(R.cno), same = aft.selling === want && aft.display === want;
    const ho = await handover(M, orderId, { what: `자사몰 상품 「${String(c.name).slice(0, 40)}」 ${cmd === 'open' ? '엶(손님에게 보임)' : '내림(손님에게 안 보임)'}`, where: `카페24 c${R.cno} · 네이버 ${R.nno}`, before: `판매 ${c.selling} · 진열 ${c.display}`, after: `판매 ${aft.selling} · 진열 ${aft.display}` + (same ? '' : ' (기대와 다름 · 확인 필요)'), revert: `node scripts/desk/mall-product.js revert ${R.nno} <지시 id>`, left: cmd === 'open' ? '결제창 확인(mall-price checkout) · 홈 카드' : '다시 열 때는 open(가격 대조를 거침)' });
    return { ok: r.ok && same, changed: true, ...head, handover: ho, put: r, after: `판매 ${aft.selling} · 진열 ${aft.display}`, undo: `node scripts/desk/mall-product.js revert ${R.nno} <지시 id>`,
        next: cmd === 'open' ? [`node scripts/desk/mall-price.js checkout ${R.nno}  (결제창 금액)`, '홈 화면에 상품 카드가 뜨는지는 홈 자료(STORE_DATA)에 그 상품이 있어야 해요 — 없던 새 상품이면 총괄(터미널) 몫'] : undefined,
        note: same ? (cmd === 'open' ? '상품을 열었어요' : '상품을 내렸어요') : '다시 읽은 값이 아직 달라요 — 3분 뒤 다시 확인하고 그래도 다르면 총괄에게(판매만 바뀌고 진열이 안 바뀌는 꼴이면 관리자 화면에서 확인)' };
}

// 되돌리기 — 지시 id 를 빼면 계획만. 실행은 --of <되돌릴 기록의 지시 번호> 를 같이(엉뚱한 기록을 되돌리지 않게) · 기록의 「바꾼 뒤 값」과 지금 값이 다르면 멈춤(--force 는 되묻기 뒤)
//   상품을 다시 여는(T/T) 되돌리기는 open 과 같은 가격 대조를 거친다(--force 로도 못 넘김). after-add 되돌리기는 판매·진열만 앞 상태로 — 추가금·minAdd 는 그 뒤 mall-price 가 맞췄을 수 있어 건드리지 않는다
async function revert(M, arg, orderId, opts) {
    {   // #1335-A 마지막 기록이 분류 변경이면 그 갈래로(연결 안 된 상품 c120 도 됨 · 기록 열쇠 = 네이버 번호 또는 c번호)
        let RC = null; try { RC = await resolveC(M, arg); } catch (e) { RC = null; }
        if (RC) { const k = RC.nno || 'c' + RC.cno, l = (((await M.cfgGet(PREV_KEY)) || {})[k]) || []; if (l.length && l[l.length - 1].mode === 'category') return revertCategory(M, RC, k, orderId, opts || {}); }
    }
    const R = await load(M, arg), o = opts || {};
    const prev = (await M.cfgGet(PREV_KEY)) || {}, list = prev[R.nno] || [], last = list[list.length - 1];
    if (!last) throw new Error('되돌릴 기록이 없어요(이 도구로 바꾼 적이 없는 상품)');
    const c = await M.c24Product(R.cno), stops = [], notes = [], todo = [];
    if (last.mode === 'after-add') {
        for (const v of last.vars) {
            const x = c.vars.find(y => y.code === v.code), a = v.after || { selling: 'T', display: 'T' };
            if (!x) { stops.push(`${v.code} 품목이 지금 없어요`); continue; }
            if (x.selling === v.selling && x.display === v.display) continue;   // 이미 앞 상태
            if (v.selling !== v.display || !TF(v.selling)) { stops.push(`${v.code} 앞 상태가 판매 ${v.selling}·진열 ${v.display} 로 서로 달라 이 도구로는 못 되돌려요(관리자 화면)`); continue; }
            if (!(x.selling === a.selling && x.display === a.display) && !o.force) { stops.push(`${v.code} 가 그 뒤 또 바뀌었어요(지금 ${x.selling}/${x.display} · 이 도구가 바꾼 값 ${a.selling}/${a.display}) — 되돌리지 않아요`); continue; }
            if (a.add != null && x.add !== a.add) notes.push(`${v.code} 추가금이 그 뒤 ${won(a.add)} → ${won(x.add)} 로 바뀌어 있어요 — 추가금은 그대로 두고 판매·진열만 되돌려요`);
            todo.push({ kind: 'var', code: v.code, name: v.name, request: { selling: v.selling, display: v.display }, from: `${x.selling}/${x.display}` });
        }
        notes.push('추가금·동기화 기준값(minAdd)은 되돌리지 않아요(그 뒤 가격 맞추기가 바꿨을 수 있음) — 필요하면 mall-price.js preview 로 확인');
    } else if (last.mode === 'open' || last.mode === 'close') {
        const b = last.product || {}, a = last.after || { selling: last.mode === 'open' ? 'T' : 'F', display: last.mode === 'open' ? 'T' : 'F' };
        if (b.selling !== b.display || !TF(b.selling)) throw new Error(`앞 상태가 판매 ${b.selling}·진열 ${b.display} 로 서로 달라 이 도구로는 못 되돌려요 — 관리자 화면에서`);
        if (!(c.selling === b.selling && c.display === b.display)) {
            if (!(c.selling === a.selling && c.display === a.display) && !o.force) stops.push(`상품 상태가 그 뒤 또 바뀌었어요(지금 판매 ${c.selling}·진열 ${c.display} · 이 도구가 바꾼 값 ${a.selling}/${a.display}) — 되돌리지 않아요`);
            if (b.selling === 'T') { const g = await priceGate(M, R, c); stops.push(...g.stops); notes.push(...g.notes); }   // 다시 여는 되돌리기 = open 과 같은 문
            todo.push({ kind: 'prod', to: b.selling, from: `${c.selling}/${c.display}` });
        }
    } else throw new Error('모르는 기록 꼴이에요: ' + last.mode);
    const head = { nno: R.nno, cno: R.cno, record: { mode: last.mode, at: last.at, order_id: last.order_id, by: last.by }, will: todo.map(t => t.kind === 'prod' ? `상품 c${R.cno} ${t.from} → ${t.to}/${t.to}` : `${t.code} ${String(t.name).slice(-24)} ${t.from} → ${t.request.selling}/${t.request.display}`), stops, notes };
    if (!orderId) return { ...head, can_apply: !stops.length, note: `계획만 — 아직 아무것도 바꾸지 않았어요(실행 = revert ${R.nno} <지시 id> --of ${last.order_id})` };
    if (o.of == null || Number(o.of) !== Number(last.order_id)) return { ok: false, stopped: true, ...head, stops: [`가장 최근 기록은 지시 ${last.order_id} 의 ${last.mode} 예요 — 그것을 되돌리려면 --of ${last.order_id} 를 붙여 주세요(다른 기록은 이 도구로 못 되돌려요)`], note: '멈췄어요 — 바꾼 것 없음' };
    if (stops.length) return { ok: false, stopped: true, ...head, note: '멈췄어요 — 바꾼 것 없음' };
    if (isBusy(M)) return { ...BUSY, ...head };
    const actor = await M.who(orderId), res = [];
    for (const t of todo) res.push(t.kind === 'prod' ? resOf(M, `상품 c${R.cno} ${t.to}/${t.to}`, await putProd(M, R.cno, t.to)) : resOf(M, t.code + ' ' + String(t.name).slice(-24), await putVar(M, R.cno, t.code, t.request)));
    const allOk = res.every(r => r.ok);
    if (allOk && last.mode === 'after-add' && (last.ignore_removed || []).length) {   // 뺐던 「네이버 전용」 열쇠 되살림(쓰기 직전에 다시 읽음)
        const ig = (await M.cfgGet('cafe24_sync_ignore_opts')) || { keys: [] }, keys = Array.isArray(ig.keys) ? ig.keys.slice() : []; let ch = false;
        for (const k of last.ignore_removed) if (!keys.includes(k)) { keys.push(k); ch = true; }
        if (ch) await M.cfgSet('cafe24_sync_ignore_opts', { ...ig, keys });
    }
    // 바꾼 뒤 다시 읽어 실제로 되돌아갔을 때만 기록을 지운다(받았다 하고 안 바뀌는 꼴이면 기록을 남겨 다시 되돌릴 수 있게)
    const bad = [];
    if (allOk && todo.length) {
        await M.stepLog(orderId, '자사몰 되돌리기: 카페24가 새 값을 보여 줄 때까지 90초 대기'); await M.sleep(90000);
        const aft = await M.c24Product(R.cno);
        for (const t of todo) {
            if (t.kind === 'prod') { if (aft.selling !== t.to || aft.display !== t.to) bad.push(`상품 판매 ${aft.selling} · 진열 ${aft.display} ≠ ${t.to}/${t.to}`); }
            else { const x = aft.vars.find(y => y.code === t.code); if (!x || x.selling !== t.request.selling || x.display !== t.request.display) bad.push(`${t.code} ${x ? x.selling + '/' + x.display : '없음'} ≠ ${t.request.selling}/${t.request.display}`); }
        }
    }
    if (allOk && !bad.length) { const p2 = (await M.cfgGet(PREV_KEY)) || {}, l2 = p2[R.nno] || []; if (l2.length && l2[l2.length - 1].at === last.at) { p2[R.nno] = l2.slice(0, -1); await M.cfgSet(PREV_KEY, p2); } }
    await M.audit(last.mode === 'after-add' ? 'cafe24_variant_update' : 'cafe24_product_update', 'cafe24_product', R.cno, { tool: 'mall-product', mode: 'revert', order_id: orderId, naver_no: R.nno, restored_to: last, forced: !!o.force, results: res }, actor);
    const ho = await handover(M, orderId, { what: `자사몰 되돌림(지시 ${last.order_id} 의 ${last.mode})`, where: `카페24 c${R.cno} · 네이버 ${R.nno}`, before: todo.map(t => t.from).join(' · ') || '(바꿀 것 없음)', after: head.will.join(' · ') || '(이미 앞 상태)', left: last.mode === 'after-add' ? '추가금·minAdd 는 안 되돌림 → mall-price preview' : '' });
    return { ok: allOk && !bad.length, ...head, reverted: head.record, handover: ho, put: res, recheck_bad: bad,
        note: !allOk ? '일부를 못 되돌렸어요 — put 을 그대로 총괄에게' : bad.length ? '보냈지만 다시 읽은 값이 아직 달라요 — 기록은 남겨 뒀어요 · 3분 뒤 revert 계획(지시 id 없이)으로 다시 보고, 그래도 다르면 총괄에게' : (res.length ? '되돌렸어요(다시 읽어 확인)' : '이미 앞 상태와 같아요 — 보낸 것 없음') };
}

// ── create: 네이버 상품을 본떠 카페24 새 상품(안 보이게) + 옵션 한 묶음 + 품목 추가금
const CREATED_KEY = 'mall_product_created', CREATE_DAILY_MAX = 2;
function planCreate({ nv, name, group, map, nno }) {
    const P = { nno, name: nrm(name), group: nrm(group) || '옵션 선택', naver_name: String(nv.name || '').slice(0, 40), rows: [], stops: [], notes: [] };
    if (!P.name) P.stops.push('자사몰 상품 이름이 필요해요(--name "…") — 네이버 이름을 그대로 쓰지 않아요(자사몰은 짧은 이름을 써 왔어요)');
    if (P.name.length > 250) P.stops.push('상품 이름은 250자까지');
    if (/테스트|시험용/.test(P.name)) P.notes.push('이름에 「테스트·시험용」이 있으면 홈 공개 자료에서 빠져요(#832)');
    if (map[nno]) P.stops.push(`이 네이버 상품은 이미 카페24 c${map[nno].c24} 와 연결돼 있어요 — 새로 만들지 않아요(다시 여는 것은 open · 옵션은 after-add)`);
    if (nv.optsNone || !(nv.opts || []).length) { P.stops.push('네이버가 옵션 없는 단일 상품이에요 — 이 명령은 옵션 상품만(단일 상품은 총괄에게)'); return P; }
    const sell = nv.opts.filter(o => o.usable && !(Number(o.stock) <= 0));
    if (!sell.length) { P.stops.push('네이버에 지금 파는 옵션(판매 중 · 재고 있음)이 없어요'); return P; }
    if (sell.length > 60) P.stops.push(`옵션이 ${sell.length}개예요(60개까지)`);
    const texts = sell.map(o => nrm(nText(o)));
    if (new Set(texts.map(noNum)).size !== texts.length) P.stops.push('네이버 옵션 글자가 겹쳐요(앞 번호 「1. 」을 빼고 볼 때) — 같은 글자 품목을 둘 만들 수 없어요');
    const min = Math.min(...sell.map(o => o.price));
    P.base = nv.discPrice + min; P.minAdd = min;
    if (!(P.base >= 100)) P.stops.push('기본가가 100원 미만으로 계산돼요 — 네이버 값을 확인하세요');
    P.values = sell.map((o, i) => ({ text: texts[i], add: o.price - min, pay: nv.discPrice + o.price }));
    P.rows = P.values.map(v => `${won(v.pay)}원 | 추가금 ${won(v.add)} | ${v.text}`);
    const off = nv.opts.length - sell.length; if (off) P.notes.push(`네이버 옵션 ${off}개(판매 안 함·재고 0)는 만들지 않아요 — 나중에 열면 관리자 화면 품목추가 → after-add`);
    if (nv.statusType && nv.statusType !== 'SALE') P.notes.push(`네이버 상품 상태 = ${nv.statusType}(판매 중 아님)`);
    P.notes.push('면세(농산물)로 만들어요 · 과세 품목이면 만들지 말고 총괄에게', '분류(카테고리)·대표 그림·상세는 이 명령이 넣지 않아요 — 대표 그림·상세는 mall-link link --then · 분류는 mall-product.js category');
    P.can_apply = !P.stops.length;
    return P;
}
async function create(M, nnoArg, orderId, opts) {
    const nno = String(nnoArg || '').trim(); if (!/^\d{9,}$/.test(nno)) throw new Error('네이버 상품번호로 알려 주세요');
    const map = ((await M.cfgGet('cafe24_sync_map')) || {}).map || {};
    const nv = (await M.naverLive([nno]))[nno];
    const P = planCreate({ nv, name: (opts || {}).name, group: (opts || {}).group, map, nno });
    const head = { nno, name: P.name, option_group: P.group, base_price: P.base, tax: '면세(B)', state: '진열 F · 판매 F(손님에게 안 보임)', options: P.rows, stops: P.stops, notes: P.notes };
    if (!orderId) return { ...head, can_apply: P.can_apply, note: '계획만 — 아직 아무것도 만들지 않았어요(실행하려면 지시 id)' };
    if (P.stops.length) return { ok: false, stopped: true, ...head, note: '멈췄어요 — 만든 것 없음' };
    if (isBusy(M)) return { ...BUSY, ...head };
    const actor = await M.who(orderId);
    const log = (await M.cfgGet(CREATED_KEY)) || { list: [] }, nowMs = M.now ? M.now() : Date.now(), day = nowMs - 24 * 3600e3;
    const recent = (log.list || []).filter(x => Date.parse(x.at) > day);
    if (recent.length >= CREATE_DAILY_MAX) return { ok: false, stopped: true, ...head, stops: [`새 상품 만들기는 24시간에 ${CREATE_DAILY_MAX}개까지예요(끝까지 못 간 시도도 셉니다)`], note: '멈췄어요 — 만든 것 없음' };
    // 같은 네이버 상품으로 최근에 시도한 적이 있으면 멈춤 — 앞 시도가 시간 초과로 끝났어도 카페24에는 상품이 생겼을 수 있어, 다시 보내면 같은 이름 상품이 둘이 된다
    const prior = recent.filter(x => String(x.nno) === nno);
    if (prior.length) return { ok: false, stopped: true, ...head, stops: [`이 네이버 상품으로 24시간 안에 만든(또는 만들다 만) 기록이 있어요: ${prior.map(x => (x.cno ? 'c' + x.cno : '번호 모름') + ' 「' + String(x.name).slice(0, 20) + '」' + (x.attempt ? '(끝을 확인 못 한 시도)' : '')).join(' · ')} — 관리자 화면에서 그 상품을 확인하고 총괄에게`], note: '멈췄어요 — 만든 것 없음' };
    const ctx = { created: new Set() };
    // ① 같은 이름 상품이 이미 있나(앞 시도가 반쯤 됐을 수 있음)
    const dup = await send(M, { action: 'raw', method: 'GET', path: P_PRODUCTS, query: { product_name: P.name, fields: 'product_no,product_name,display,selling', limit: 10 } }, ctx);
    if (!M.c24Ok(dup) || !dup.raw.data || !Array.isArray(dup.raw.data.products)) return { ok: false, stopped_at: '① 같은 이름 찾기', why: '상품 목록 응답 꼴이 아니에요(다른 요청의 답이 섞였을 수 있음): ' + JSON.stringify(dup).slice(0, 160), ...head, note: '만든 것 없음' };
    const hit = dup.raw.data.products.filter(p => nrm(p.product_name) === P.name);
    if (hit.length) return { ok: false, stopped: true, ...head, stops: [`같은 이름의 카페24 상품이 이미 있어요: ${hit.map(p => 'c' + p.product_no + '(' + p.selling + '/' + p.display + ')').join(' · ')} — 앞 시도가 만든 것이면 관리자 화면에서 옵션을 확인하고, 다른 이름으로 만들려면 --name 을 바꾸세요`], note: '멈췄어요 — 만든 것 없음' };
    // ② 상품(안 보이게 · 면세) — 보내기 「전」에 시도를 적는다(응답을 못 받아도 흔적이 남게)
    const stamp = new Date(nowMs).toISOString();
    const saveLog = async fn => { const cur = (await M.cfgGet(CREATED_KEY)) || { list: [] }; cur.list = fn(Array.isArray(cur.list) ? cur.list : []).slice(-30); await M.cfgSet(CREATED_KEY, cur); return cur; };
    await saveLog(l => l.concat([{ at: stamp, order_id: orderId, by: actor, nno, name: P.name, attempt: true }]));
    await M.stepLog(orderId, '자사몰 새 상품 1/3: 상품 만드는 중(안 보이게)');
    const cr = await send(M, { action: 'raw', method: 'POST', path: P_PRODUCTS, body: { shop_no: 1, request: { product_name: P.name, price: String(P.base), supply_price: String(P.base), display: 'F', selling: 'F', tax_type: 'B' } } }, ctx);
    const cno = M.c24Ok(cr) && cr.raw.data && cr.raw.data.product ? Number(cr.raw.data.product.product_no) : null;
    if (!cno) {
        const refused = !!(cr && cr.raw && cr.raw.ok === false && Number(cr.raw.status) >= 400 && Number(cr.raw.status) < 500);   // 카페24가 분명히 거절(4xx) = 안 만들어짐 → 시도 기록을 지워 다시 할 수 있게
        if (refused) await saveLog(l => l.filter(x => !(x.attempt && x.at === stamp && String(x.nno) === nno)));
        await M.audit('cafe24_product_create', 'cafe24_product', null, { tool: 'mall-product', order_id: orderId, naver_no: nno, ok: false, refused, result: JSON.stringify(cr).slice(0, 300) }, actor);
        return { ok: false, stopped_at: '② 상품 등록', why: (refused ? '카페24가 상품 등록을 받지 않았어요: ' : '상품이 만들어졌는지 모릅니다(번호를 못 받음): ') + JSON.stringify(cr).slice(0, 160), ...head, note: refused ? '만든 것 없음 — 사유를 보고 다시' : '🔴 관리자 화면에서 같은 이름 상품이 생겼는지 확인하고 총괄에게 — 다시 실행하지 마세요(같은 네이버 상품은 24시간 멈춥니다)' };
    }
    // 🔴 「방금 만든 상품」 확인 — 요청 줄이 한 칸이라 다른 도구의 응답(기존 상품 조회)이 섞여 올 수 있다. 그 번호를 그대로 믿고 옵션을 POST 하면 기존 상품의 품목이 사라질 수 있으므로
    //   그 번호를 「직접」 다시 읽어(응답의 product_no 가 그 번호 · variants 가 목록 꼴) 이름·안 보임·기본가·옵션 없음·전에 없던 번호가 전부 맞을 때만 옵션 등록을 연다. 하나라도 다르면 여기서 멈춤(POST 0)
    //   (_mall.c24Product 는 넘긴 번호를 그대로 돌려주고 품목 칸이 없어도 빈 목록으로 읽어 이 확인에 못 쓴다)
    const known = new Set(Object.values(map).map(m => Number(m && m.c24)).concat(dup.raw.data.products.map(p => Number(p.product_no))).concat((log.list || []).map(x => Number(x.cno)).filter(n => n > 0)));
    const why = [], rp = cr.raw.data.product;
    if (rp.product_name == null) why.push('등록 응답에 상품 이름이 없어요');
    else if (nrm(rp.product_name) !== P.name) why.push('등록 응답의 상품 이름이 달라요');
    if (known.has(cno)) why.push(`c${cno} 는 전부터 있던 상품 번호예요`);
    const readFresh = async () => {   // 카페24 읽기는 등록 직후 늦을 수 있어 60초 간격으로 세 번까지 — 「못 읽음·아직 없음」만 다시 읽고, 읽혔는데 값이 다르면 바로 멈춤
        let last = '못 읽음';
        for (let i = 0; i < 3; i++) {
            if (i) { await M.stepLog(orderId, '자사몰 새 상품: 방금 만든 상품이 보일 때까지 기다리는 중'); await M.sleep(60000); }
            let pr, vr;
            try { pr = await send(M, { action: 'raw', method: 'GET', path: `${P_PRODUCTS}/${cno}`, query: { fields: 'product_no,product_name,price,selling,display' } }, ctx); } catch (e) { if (e.mixed) throw e; last = String(e.message).slice(0, 80); continue; }
            const p = M.c24Ok(pr) && pr.raw.data && pr.raw.data.product; if (!p) { last = '상품 응답 없음'; continue; }
            if (Number(p.product_no) !== cno) return { bad: `다시 읽은 응답의 상품 번호가 달라요(${p.product_no})` };
            try { vr = await send(M, { action: 'raw', method: 'GET', path: `${P_PRODUCTS}/${cno}/variants`, query: { limit: 100 } }, ctx); } catch (e) { if (e.mixed) throw e; last = String(e.message).slice(0, 80); continue; }
            const vs = M.c24Ok(vr) && vr.raw.data && vr.raw.data.variants; if (!Array.isArray(vs)) { last = '품목 응답이 목록 꼴이 아님'; continue; }
            return { name: p.product_name, base: Math.round(Number(p.price)), selling: p.selling, display: p.display, optVars: vs.filter(v => Array.isArray(v.options) && v.options.length).length };
        }
        return { bad: '방금 만든 상품을 다시 못 읽었어요(' + last + ')' };
    };
    if (!why.length) {
        let fresh; try { fresh = await readFresh(); } catch (e) { fresh = { bad: String(e.message).slice(0, 160) }; }
        if (fresh.bad) why.push(fresh.bad);
        else {
            if (nrm(fresh.name) !== P.name) why.push(`이름이 달라요(「${String(fresh.name).slice(0, 30)}」)`);
            if (fresh.selling !== 'F' || fresh.display !== 'F') why.push(`판매 ${fresh.selling} · 진열 ${fresh.display}(안 보임이 아님)`);
            if (fresh.base !== P.base) why.push(`기본가 ${fresh.base} ≠ ${P.base}`);
            if (fresh.optVars) why.push(`이미 옵션 품목이 ${fresh.optVars}개 있어요`);
        }
    }
    if (why.length) { await M.audit('cafe24_product_create', 'cafe24_product', null, { tool: 'mall-product', order_id: orderId, naver_no: nno, ok: false, stopped_at: '방금 만든 상품 확인', cno, why }, actor); return { ok: false, stopped_at: '②-2 방금 만든 상품 확인', why: `c${cno} 가 방금 만든 상품인지 확인하지 못했어요(${why.join(' · ')}) — 옵션은 넣지 않았어요`, ...head, note: '🔴 같은 이름 상품이 생겼는지 관리자 화면에서 확인하고 총괄에게 — 다시 실행하지 마세요(같은 네이버 상품은 24시간 멈춥니다 · 다른 창이 카페24 일을 같이 하고 있었을 수 있어요)' }; }
    ctx.created.add(cno);
    await saveLog(l => l.map(x => (x.attempt && x.at === stamp && String(x.nno) === nno) ? { at: x.at, order_id: orderId, by: actor, nno, cno, name: P.name } : x));   // 시도 줄 → 만든 줄(번호 채움)
    const fin = async (o) => { await M.audit('cafe24_product_create', 'cafe24_product', cno, { tool: 'mall-product', order_id: orderId, naver_no: nno, name: P.name, base: P.base, values: P.values, ...o.audit }, actor); const ho = await handover(M, orderId, { what: `자사몰 새 상품 「${P.name}」 만듦(안 보이게 · 면세 · 옵션 ${P.values.length}개)`, where: `카페24 c${cno} · 네이버 ${nno}`, before: '없던 상품', after: o.out.ok ? `진열 F · 판매 F · 기본가 ${P.base}원` : '만들다 멈춤 — ' + String(o.out.stopped_at || '다시 읽은 값이 다름'), revert: '지우기는 관리자 화면에서만(진열·판매 F 로 남음)', left: 'mall-link link --then(연결·대표그림·상세) → category(분류) → open · 홈 카드는 터미널' }); return { ...o.out, cno, handover: ho, ...head, cleanup: `c${cno} 는 진열·판매 F 로 남아 있어요(손님에게 안 보임) — 지우는 것은 관리자 화면에서만` }; };
    // ③ 옵션 한 묶음 → 품목 자동 생성
    await M.stepLog(orderId, '자사몰 새 상품 2/3: 옵션 넣는 중');
    const op = await send(M, { action: 'raw', method: 'POST', path: `/api/v2/admin/products/${cno}/options`, body: { shop_no: 1, request: { has_option: 'T', option_type: 'T', option_list_type: 'S', options: [{ option_name: P.group, option_value: P.values.map(v => ({ option_text: v.text })) }] } } }, ctx);
    if (!M.c24Ok(op)) return fin({ audit: { stopped_at: '옵션 등록', result: JSON.stringify(op).slice(0, 300) }, out: { ok: false, stopped_at: '③ 옵션 등록', why: '상품은 만들어졌는데 옵션 등록이 안 됐어요: ' + JSON.stringify(op).slice(0, 160), note: '옵션은 관리자 화면에서 넣거나 총괄에게 — 같은 이름으로 다시 create 하면 「이미 있음」으로 멈춰요' } });
    // ④ 품목 읽기(카페24 읽기는 1~1.5분 늦을 수 있음) → 추가금
    let c = null, missing = P.values;
    for (let i = 0; i < 3 && missing.length; i++) { await M.stepLog(orderId, '자사몰 새 상품 3/3: 품목이 보일 때까지 기다리는 중'); await M.sleep(i ? 60000 : 90000); c = await M.c24Product(cno); missing = P.values.filter(v => c.vars.filter(x => noNum(x.name) === noNum(v.text)).length !== 1); }
    if (missing.length) return fin({ audit: { stopped_at: '품목 읽기', missing: missing.map(v => v.text) }, out: { ok: false, stopped_at: '④ 품목 확인', why: `품목이 기대와 달라요(짝 못 찾은 옵션 ${missing.length}개 · 카페24 품목 ${c ? c.vars.length : 0}개)`, note: '몇 분 뒤 다시 보거나 총괄에게 — 추가금은 아직 0 이에요' } });
    const res = [];
    for (const v of P.values) { if (!v.add) continue; const x = c.vars.find(y => noNum(y.name) === noNum(v.text)); res.push(resOf(M, x.code + ' ' + v.text.slice(-24), await putVar(M, cno, x.code, { additional_amount: String(v.add) }))); }
    await M.sleep(90000); const aft = await M.c24Product(cno), bad = [];
    if (aft.base !== P.base) bad.push(`기본가 ${aft.base} ≠ ${P.base}`);
    if (aft.selling !== 'F' || aft.display !== 'F') bad.push(`상품이 판매 ${aft.selling} · 진열 ${aft.display}(안 보이게가 아님)`);
    for (const v of P.values) { const x = aft.vars.find(y => noNum(y.name) === noNum(v.text)); if (!x || aft.base + x.add !== v.pay) bad.push(`${v.text.slice(-24)} ${x ? aft.base + x.add : '없음'} ≠ ${v.pay}`); }
    const okAll = res.every(r => r.ok) && !bad.length;
    return fin({ audit: { ok: okAll, puts: res, recheck_bad: bad }, out: { ok: okAll, created: true, put_fail: res.filter(r => !r.ok), recheck_bad: bad,
        next: [`node scripts/desk/mall-link.js preview ${nno} ${cno}  (옵션 짝·빠진 것)`, `node scripts/desk/mall-link.js link ${nno} ${cno} <지시 id> --then  (연결 · 대표그림 · 상세)`, `node scripts/desk/mall-product.js open c${cno} <지시 id>  (연결한 뒤 · 손님에게 엶)`, `node scripts/desk/mall-product.js category c${cno} --like <비슷한 상품 c번호>  (분류 넣기 · 계획 → 되묻기 → 지시 id)`, '홈 화면 카드 = 홈 자료에 없던 새 상품이면 총괄(터미널) 몫'],
        note: okAll ? `카페24 c${cno} 를 만들었어요(안 보이게 · 면세 · 옵션 ${P.values.length}개 · 결제가 = 네이버)` : '만들었지만 다시 읽은 값이 달라요 — 3분 뒤 다시 확인하고 그래도 다르면 총괄에게' } });
}

// ── category(#1335-A · 대표 12/1 「디자인 층 말고는 다 되게」): 카페24 상품의 분류(카테고리) 보기·넣기·빼기
//   길 = 상품 수정 PUT 의 add_category_no · delete_category_no(카페24 공식 문서 2026-09-01 판 put-products-by-product-no: 「상품분류 번호를 입력하여 해당 상품에 특정 상품분류를 추가 등록 / 삭제」)
//   분류 목록 = GET /categories(읽기) · 지금 분류 = GET /products/{번호} 의 category. 문서의 꼴 설명이 엇갈려(add_category_no = 객체/배열 · category = 글자 배열/객체 배열) 읽을 때는 두 꼴을 다 받고, 보낼 때는 문서 예시 꼴(객체 배열)
//   🔴 자사몰(skin6) 홈의 카테고리 화면은 스킨이 상품 이름 낱말로 그림 = 카페24 분류와 별개(홈 카테고리에 뜨게 하는 것은 터미널 몫). 카페24 분류는 카페24 기본 목록·검색·앱 쪽에 쓰임
//   🔴 실제 카페24 쓰기는 미검증(#1335 시공 = 가짜 러너 검증까지) — 첫 실측은 시험 상품 c120 으로
const catNos = v => { const out = []; for (const x of (Array.isArray(v) ? v : [])) { const n = Number(x && typeof x === 'object' ? x.category_no : x); if (Number.isInteger(n) && n > 0 && !out.includes(n)) out.push(n); } return out; };
async function readCats(M) {
    const all = [];
    for (let off = 0; off <= 400; off += 100) {
        const r = await send(M, { action: 'raw', method: 'GET', path: '/api/v2/admin/categories', query: { offset: off, limit: 100 } });
        const list = M.c24Ok(r) && r.raw.data && r.raw.data.categories;
        if (!Array.isArray(list)) throw new Error('분류 목록을 못 읽었어요(서버가 분류 읽기를 아직 모르거나 권한 없음): ' + JSON.stringify(r).slice(0, 160));
        for (const c of list) { const n = Number(c.category_no); if (Number.isInteger(n) && n > 0) all.push({ no: n, name: String(c.full_category_name && typeof c.full_category_name === 'object' ? Object.values(c.full_category_name).filter(Boolean).join(' > ') : (c.full_category_name || c.category_name || '')).slice(0, 80) || String(c.category_name || ''), depth: c.category_depth, show: c.use_display }); }
        if (list.length < 100) break;
    }
    return all;
}
async function readProdCats(M, cno) {
    const r = await send(M, { action: 'raw', method: 'GET', path: `${P_PRODUCTS}/${cno}`, query: { fields: 'product_no,product_name,category,selling,display' } });
    const p = M.c24Ok(r) && r.raw.data && r.raw.data.product;
    if (!p || Number(p.product_no) !== Number(cno)) throw new Error(`카페24 c${cno} 조회 실패(또는 다른 상품의 답): ` + JSON.stringify(r).slice(0, 160));
    if (!('category' in p)) throw new Error('카페24 응답에 분류 칸이 없어요 — 「분류 없음」으로 보지 않고 멈춥니다(총괄에게)');   // 칸이 빠진 응답을 빈 분류로 읽으면 이미 든 분류를 또 넣거나 되돌리기가 틀어짐
    if (p.category !== null && !Array.isArray(p.category)) throw new Error('상품의 분류 칸이 아는 꼴이 아니에요 — 총괄에게');
    return { name: String(p.product_name || ''), state: `판매 ${p.selling} · 진열 ${p.display}`, cats: catNos(p.category), shape: Array.isArray(p.category) && p.category.length ? typeof p.category[0] : 'empty' };
}
// 대상 = 연결표 상품 · 이 도구가 만든 상품(mall_product_created) · 시험 상품(cafe24_test_products)
async function resolveC(M, arg) {
    const s = String(arg || '').trim(), map = ((await M.cfgGet('cafe24_sync_map')) || {}).map || {};
    if (/^\d{9,}$/.test(s)) { if (!map[s]) throw new Error('자사몰과 연결된 상품이 아니에요: ' + s); return { cno: Number(map[s].c24), nno: s }; }
    if (!/^c\d{1,7}$/i.test(s)) throw new Error('상품은 네이버 상품번호 또는 c109 같은 카페24 번호로 알려 주세요');
    const cno = Number(s.slice(1)), nno = (Object.entries(map).find(([, m]) => Number(m.c24) === cno) || [])[0] || null;
    if (nno) return { cno, nno };
    const made = (((await M.cfgGet(CREATED_KEY)) || {}).list || []).some(x => Number(x.cno) === cno), test = ((((await M.cfgGet('cafe24_test_products')) || {}).products) || []).some(x => Number(x.product_no) === cno);
    if (!made && !test) throw new Error(`c${cno} 는 연결표에도, 이 도구가 만든 상품·시험 상품 목록에도 없어요 — 총괄에게`);
    return { cno, nno: null, test };
}
const nums = v => String(v == null ? '' : v).split(',').map(x => x.trim()).filter(Boolean);
async function category(M, arg, orderId, opts) {
    const o = opts || {}, R = await resolveC(M, arg), key = R.nno || 'c' + R.cno;
    const cats = await readCats(M), byNo = new Map(cats.map(c => [c.no, c])), cur = await readProdCats(M, R.cno);
    const nm = n => `${n}${byNo.has(n) ? ' ' + byNo.get(n).name : ' (목록에 없음)'}`;
    const head = { cno: R.cno, nno: R.nno, name: cur.name.slice(0, 30), state: cur.state, now: cur.cats.map(nm) };
    const wantAdd = [], wantDel = [], stops = [], notes = [];
    for (const t of nums(o.add)) { if (!/^\d{1,7}$/.test(t)) stops.push('--add 는 분류 번호(숫자)로: ' + t); else wantAdd.push(Number(t)); }
    for (const t of nums(o.remove)) { if (!/^\d{1,7}$/.test(t)) stops.push('--remove 는 분류 번호(숫자)로: ' + t); else wantDel.push(Number(t)); }
    if (o.like != null) { const L = await resolveC(M, o.like), lc = await readProdCats(M, L.cno); if (!lc.cats.length) stops.push(`본뜰 상품 c${L.cno} 에 분류가 없어요`); for (const n of lc.cats) wantAdd.push(n); notes.push(`c${L.cno}(${lc.name.slice(0, 20)}) 의 분류를 본떠요: ${lc.cats.map(nm).join(' · ') || '없음'}`); }
    if (!wantAdd.length && !wantDel.length && !stops.length) return { ...head, categories: cats.map(c => `${c.no} ${c.name}${c.show === 'F' ? ' (안 보이는 분류)' : ''}`), note: '지금 분류와 고를 수 있는 분류 목록이에요 — 넣기 = --add <번호,…> 또는 --like c109 · 빼기 = --remove <번호,…>' };
    const add = [...new Set(wantAdd)].filter(n => !cur.cats.includes(n)), del = [...new Set(wantDel)];
    for (const n of [...new Set(wantAdd)]) if (!byNo.has(n)) stops.push(`분류 ${n} 는 분류 목록에 없어요`);
    for (const n of del) if (!cur.cats.includes(n)) stops.push(`분류 ${n} 는 지금 이 상품에 안 들어 있어요`);
    if (add.some(n => del.includes(n))) stops.push('같은 분류를 넣으면서 뺄 수 없어요');
    if (add.length > 5 || del.length > 5) stops.push('한 번에 5개까지예요');
    if (!add.length && !del.length && !stops.length) stops.push('이미 그 분류에 들어 있어요 — 바꿀 것 없음');
    for (const n of add) if (byNo.has(n) && byNo.get(n).show === 'F') notes.push(`분류 ${nm(n)} 는 「표시 안 함」 분류예요 — 넣어도 손님에게 안 보일 수 있어요`);
    if (del.length && cur.cats.length - del.length + add.length === 0) notes.push('빼고 나면 분류가 하나도 없어요');
    notes.push('자사몰 홈의 카테고리 화면은 상품 이름 낱말로 그려져요 — 카페24 분류를 바꿔도 홈 카테고리에는 영향이 없어요(그쪽은 터미널 몫)');
    const after = cur.cats.filter(n => !del.includes(n)).concat(add);
    const plan = { ...head, add: add.map(nm), remove: del.map(nm), after: after.map(nm), stops, notes };
    if (!orderId) return { ...plan, can_apply: !stops.length, note: '계획만 — 아직 아무것도 바꾸지 않았어요(실행하려면 지시 id)' };
    if (stops.length) return { ok: false, stopped: true, ...plan, note: '멈췄어요 — 바꾼 것 없음' };
    if (isBusy(M)) return { ...BUSY, ...plan };
    const actor = await M.who(orderId), request = {};
    if (add.length) request.add_category_no = add.map(n => ({ category_no: n, recommend: 'F', new: 'F' }));
    if (del.length) request.delete_category_no = del;
    await saveBefore(M, key, { at: new Date().toISOString(), order_id: orderId, by: actor, mode: 'category', cno: R.cno, before: cur.cats, added: add, removed: del, after });
    const r = resOf(M, `상품 c${R.cno} 분류`, await send(M, { action: 'raw', method: 'PUT', path: `${P_PRODUCTS}/${R.cno}`, body: { shop_no: 1, request } }, { cats: new Set(cats.map(c => c.no)), current: new Set(cur.cats) }));
    await M.audit('cafe24_product_update', 'cafe24_product', R.cno, { tool: 'mall-product', mode: 'category', order_id: orderId, naver_no: R.nno, before: cur.cats, added: add, removed: del, result: r }, actor);
    await M.stepLog(orderId, '자사몰 분류: 카페24가 새 값을 보여 줄 때까지 90초 대기'); await M.sleep(90000);
    const aft = await readProdCats(M, R.cno), same = JSON.stringify(aft.cats.slice().sort((a, b) => a - b)) === JSON.stringify(after.slice().sort((a, b) => a - b));
    const ho = await handover(M, orderId, { what: `자사몰 상품 「${cur.name.slice(0, 40)}」 분류 ${add.length ? '넣음 ' + add.map(nm).join(' · ') : ''}${add.length && del.length ? ' / ' : ''}${del.length ? '뺌 ' + del.map(nm).join(' · ') : ''}`.slice(0, 380), where: `카페24 c${R.cno}${R.nno ? ' · 네이버 ' + R.nno : ''}`, before: cur.cats.map(nm).join(' · ') || '(분류 없음)', after: (aft.cats.map(nm).join(' · ') || '(분류 없음)') + (same ? '' : ' (기대와 다름 · 확인 필요)'), revert: `node scripts/desk/mall-product.js revert ${key} <지시 id> --of ${orderId}`, left: '홈 카테고리 화면은 스킨 낱말(터미널 몫)' });
    return { ok: r.ok && same, changed: true, ...plan, put: r, now_after: aft.cats.map(nm), handover: ho, undo: `node scripts/desk/mall-product.js revert ${key} <지시 id> --of ${orderId}`,
        note: !r.ok ? '카페24가 받지 않았어요 — put 의 err 를 그대로 총괄에게(분류 칸 꼴이 문서와 다를 수 있음)' : same ? '분류를 바꿨어요(다시 읽어 확인)' : '보냈지만 다시 읽은 분류가 기대와 달라요 — 3분 뒤 category 로 다시 보고 그래도 다르면 총괄에게' };
}

// 분류 변경 되돌리기 — 넣은 것은 빼고 뺀 것은 다시 넣음 · 지금 분류가 「바꾼 뒤 값」과 다르면 멈춤(--force 는 되묻기 뒤) · 다시 읽어 같을 때만 기록 지움
async function revertCategory(M, R, key, orderId, o) {
    const prev = (await M.cfgGet(PREV_KEY)) || {}, list = prev[key] || [], last = list[list.length - 1];
    const cats = await readCats(M), byNo = new Map(cats.map(c => [c.no, c])), cur = await readProdCats(M, R.cno), nm = n => `${n}${byNo.has(n) ? ' ' + byNo.get(n).name : ''}`;
    const sortS = a => JSON.stringify(a.slice().sort((x, y) => x - y)), stops = [];
    if (sortS(cur.cats) !== sortS(last.after || []) && !o.force) stops.push(`분류가 그 뒤 또 바뀌었어요(지금 ${cur.cats.join(',') || '없음'} · 이 도구가 바꾼 뒤 ${(last.after || []).join(',') || '없음'}) — 되돌리지 않아요`);
    const del = (last.added || []).filter(n => cur.cats.includes(n)), add = (last.removed || []).filter(n => !cur.cats.includes(n));
    for (const n of add) if (!byNo.has(n)) stops.push(`다시 넣을 분류 ${n} 가 분류 목록에 없어요(분류가 지워졌을 수 있음)`);
    const head = { cno: R.cno, nno: R.nno, record: { mode: 'category', at: last.at, order_id: last.order_id, by: last.by }, will: [].concat(del.map(n => '뺌 ' + nm(n)), add.map(n => '다시 넣음 ' + nm(n))), stops, notes: [] };
    if (!orderId) return { ...head, can_apply: !stops.length, note: `계획만 — 아직 아무것도 바꾸지 않았어요(실행 = revert ${key} <지시 id> --of ${last.order_id})` };
    if (o.of == null || Number(o.of) !== Number(last.order_id)) return { ok: false, stopped: true, ...head, stops: [`가장 최근 기록은 지시 ${last.order_id} 의 분류 변경이에요 — 그것을 되돌리려면 --of ${last.order_id} 를 붙여 주세요`], note: '멈췄어요 — 바꾼 것 없음' };
    if (stops.length) return { ok: false, stopped: true, ...head, note: '멈췄어요 — 바꾼 것 없음' };
    if (isBusy(M)) return { ...BUSY, ...head };
    const actor = await M.who(orderId), request = {}, res = [];
    if (add.length) request.add_category_no = add.map(n => ({ category_no: n, recommend: 'F', new: 'F' }));
    if (del.length) request.delete_category_no = del;
    if (add.length || del.length) res.push(resOf(M, `상품 c${R.cno} 분류 되돌림`, await send(M, { action: 'raw', method: 'PUT', path: `${P_PRODUCTS}/${R.cno}`, body: { shop_no: 1, request } }, { cats: new Set(cats.map(c => c.no)), current: new Set(cur.cats) })));
    const allOk = res.every(r => r.ok); let same = true, aft = cur;
    if (allOk && res.length) { await M.sleep(90000); aft = await readProdCats(M, R.cno); same = sortS(aft.cats) === sortS(last.before || []); }
    if (allOk && same) { const p2 = (await M.cfgGet(PREV_KEY)) || {}, l2 = p2[key] || []; if (l2.length && l2[l2.length - 1].at === last.at) { p2[key] = l2.slice(0, -1); await M.cfgSet(PREV_KEY, p2); } }
    await M.audit('cafe24_product_update', 'cafe24_product', R.cno, { tool: 'mall-product', mode: 'revert-category', order_id: orderId, restored_to: last, forced: !!o.force, results: res }, actor);
    const ho = await handover(M, orderId, { what: `자사몰 분류 되돌림(지시 ${last.order_id} 의 분류 변경)`, where: `카페24 c${R.cno}`, before: cur.cats.map(nm).join(' · ') || '(분류 없음)', after: aft.cats.map(nm).join(' · ') || '(분류 없음)' });
    return { ok: allOk && same, ...head, reverted: head.record, handover: ho, put: res, note: !allOk ? '카페24가 받지 않았어요 — put 을 그대로 총괄에게' : same ? (res.length ? '분류를 되돌렸어요(다시 읽어 확인)' : '이미 앞 상태와 같아요 — 보낸 것 없음') : '보냈지만 다시 읽은 분류가 앞 상태와 달라요 — 기록은 남겨 뒀어요 · 3분 뒤 다시' };
}

module.exports = { guard, planAfterAdd, planCreate, resolveIn, resolveC, afterAdd, openClose, revert, create, category, readCats, readProdCats, send, busyWindow, priceGate };

if (require.main === module) (async () => {
    const M = require('./_mall'), PC = require(path.join(M.ROOT, 'price-check.js'));
    const args = process.argv.slice(2), cmd = args.shift(), flags = {};
    const fi = args.indexOf('--force'), force = fi >= 0; if (force) args.splice(fi, 1);
    for (const k of ['name', 'group', 'of', 'add', 'remove', 'like']) { const i = args.indexOf('--' + k); if (i >= 0) { flags[k] = args[i + 1] || ''; args.splice(i, 2); } }
    const last = args[args.length - 1], orderId = args.length > 1 && /^\d{1,9}$/.test(String(last || '')) ? parseInt(last, 10) : null;
    try {
        let out;
        if (cmd === 'after-add' && args[0]) out = await afterAdd(M, args[0], orderId, PC.cafe24OptKey);
        else if ((cmd === 'open' || cmd === 'close') && args[0]) out = await openClose(M, cmd, args[0], orderId);
        else if (cmd === 'revert' && args[0]) out = await revert(M, args[0], orderId, { of: flags.of, force });
        else if (cmd === 'create' && args[0]) out = await create(M, args[0], orderId, flags);
        else if (cmd === 'category' && args[0]) out = await category(M, args[0], orderId, flags);
        else throw new Error('사용: mall-product.js after-add <상품> [지시 id] | open <상품> [지시 id] | close <상품> [지시 id] | revert <상품> [지시 id --of <되돌릴 기록의 지시 번호>] [--force] | create <네이버 상품번호> [지시 id] --name "<이름>" [--group "<옵션 묶음 이름>"] | category <상품> [지시 id] [--add <분류번호,…>] [--like c109] [--remove <분류번호,…>]  (지시 id 를 빼면 계획만)');
        console.log(JSON.stringify(out, null, 1));
    } catch (e) { console.log(JSON.stringify({ ok: false, error: e.message })); process.exitCode = 1; }
    try { await M.pool.end(); } catch (_) { }
})();
