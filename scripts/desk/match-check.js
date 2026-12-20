// #1350(대표 12/2 「새 품목 올릴 때 상품명이랑 최종발주에 문제 없도록 중간발주랑 메모함 매칭까지 다 되는지 확인하는 구도」) 창구용 매칭 확인 — 읽기만 · 쓰기 0 · 판매처 호출 0
//   node scripts/desk/match-check.js --opt "<네이버 주문 옵션 글(옵션정보)>" [--opt "…" …] [--date YYYY-MM-DD] [--coupang "<쿠팡 노출 옵션명>"] [--cafe24 "<자사몰 옵션 글>"]
//   옵션 글 하나마다 아홉 곳을 본다(줄마다 ✓/✗ + 고칠 곳 한 줄) — 결과 「매칭 n/9」
//     ① 송장변환(스토어) = app.js 실코드(convertDataSmart · invoice-v2 가 쓰는 같은 구간)를 떼어 그 글로 돌림 → [미매칭] 아님
//     ② 단가표 = 그 날짜 품목별 금액(pricing · 서버 /api/invoice/catalog 와 같은 SQL)에 ①이 낸 이름이 있음 + 거래처(aoItemPartner)
//     ③ 최종발주 = final-order-core partnerOf(같은 거래처) · stripTail
//     ④ 중간발주 = recomputeQtyAggregate 집계 줄 이름 = 단가표 이름
//     ⑤ 메모함 = order-memo itemKeyOf(주문 옵션 글) = itemKeyOf(단가표 이름)
//     ⑥ 자동 송장 = invoice-auto canonOf(주문 옵션 글) = canonOf(단가표 이름)
//     ⑦ 쿠팡 = 연결표(agent_office_config coupang_item_map) 옵션 중 convertDataCoupang 이 같은 단가표 이름을 내는 것이 있음(--coupang 을 주면 그 글로도)
//     ⑧ 자사몰 = 05:10 동기화가 적은 카페24 옵션 글(cafe24_option_texts)에 같은 열쇠(cafe24OptKey)가 있고 convertDataJasamol 이 같은 이름을 냄(--cafe24 를 주면 그 글로도)
//     ⑨ 판매현황 = bot_products 에 그 이름 줄(준비중·판매중 · 지운 것 제외)
//   🔴 app.js 구간 표식(「function detectSize(msg)」~「// 채널 초기화」 · 「let qtyAggregated = [];」~「window.resetInvoiceQty = resetInvoiceQty;」)이 바뀌면 멈춤(짐작으로 돌리지 않음)
//   바탕 = 총괄 #1313 시험 스크립트(~/.akkome/wip-1313/t1313.js)의 떼어 실행 틀
'use strict';
const path = require('path'), fs = require('fs');
const ROOT = path.resolve(__dirname, '..', '..');

// ── app.js 실코드 떼어 실행(송장변환 · 중간발주) ──
function loadApp(appSrc) {
    const txt = appSrc != null ? appSrc : fs.readFileSync(path.join(ROOT, 'public', 'app.js'), 'utf8');
    const a = txt.indexOf('function detectSize(msg)'), b = txt.indexOf('// 채널 초기화');
    const q0 = txt.indexOf('let qtyAggregated = [];'), q1 = txt.indexOf('window.resetInvoiceQty = resetInvoiceQty;');
    if (a < 0 || b <= a || q0 < 0 || q1 < 0) throw new Error('app.js 구간 표식이 바뀌었어요 — 매칭 확인을 돌리지 않았어요(총괄에게)');
    const code = txt.slice(a, b) + '\n' + txt.slice(q0, q1 + 'window.resetInvoiceQty = resetInvoiceQty;'.length);
    const el = () => ({ value: '제주특별자치도 제주시 연삼로 1066-31, 제주아꼼이네', style: {}, innerHTML: '', textContent: '', classList: { add() {}, remove() {}, toggle() {} }, addEventListener() {}, appendChild() {}, querySelector: () => null, querySelectorAll: () => [] });
    const documentStub = { getElementById: () => el(), querySelector: () => null, querySelectorAll: () => [], createElement: () => el() };
    if (typeof global.window === 'undefined') global.window = {};
    const box = { catalog: { byPartner: {} } };
    const api = async url => { if (/\/api\/invoice\/catalog/.test(url)) return box.catalog; throw new Error('예상 밖 api ' + url); };
    const P = new Function('api', 'aoEsc', 'XLSX', 'document', 'aoProgressBarTicker', 'akmAlert', code +
        '\nreturn { convertDataSmart, convertDataJasamol, convertDataCoupang, aoLoadInvoicePricing, aoItemPartner, matchProduct, setQtyRows: (rows) => { qtyManual = []; qtyRowsMain = rows; recomputeQtyAggregate(); }, agg: () => qtyAggregated.map(x => ({ name: x.name, qty: x.qty })) };')(
        api, s => String(s), {}, documentStub, () => ({ stop() {} }), () => {});
    return { P, box };
}
// 예시 주문 행(채널별 실제 칸 꼴 · 손님 정보는 가짜)
const nvRow = (opt) => ({ '구매자명': '시험구매', '구매자연락처': '010-7000-1001', '수취인명': '받는분', '옵션정보': opt, '수량': 1, '수취인연락처1': '010-7100-1001', '수취인연락처2': '', '통합배송지': '서울특별시 가짜구 시험로 1', '배송메세지': '', _store: '' });
const cpRow = (reg, vi) => ({ '구매자': '쿠팡구매', '구매자전화번호': '0505-700-1001', '수취인이름': '쿠팡받는', '수취인전화번호': '0505-700-2001', '수취인 주소': '서울특별시 가짜구 시험로 2', '배송메세지': '', '등록상품명': reg, '노출상품명(옵션명)': vi, '구매수(수량)': 1 });
const c24Row = (opt) => ({ '주문자명': '자사구매', '주문상품명(세트상품 포함)': opt, '배송메시지': '', '수령인': '자사받는', '주문자 휴대전화': '010-7200-1001', '수량': 1, '수령인 휴대전화': '010-7200-2001', '주소': '서울특별시 가짜구 시험로 3' });
const SIZE_TAIL = /\s*\(?\s*[0-9A-Z~]+사이즈로!?\s*\)?\s*$/;
const kstToday = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);

async function catalogFor(pool, date) {
    const r = await pool.query(`SELECT id, partner, items FROM pricing WHERE start_date <= $1::date AND end_date >= $1::date ORDER BY id`, [date]);
    const byPartner = {}, names = new Set(), ids = [];
    r.rows.forEach(row => { ids.push(row.id + ' ' + row.partner); const s = byPartner[row.partner] = byPartner[row.partner] || []; (row.items || []).forEach(it => { if (it && it.name) { if (!s.includes(it.name)) s.push(it.name); names.add(it.name); } }); });
    return { byPartner, names, ids };
}
async function cfg(pool, key) { const r = await pool.query(`SELECT value FROM agent_office_config WHERE key = $1`, [key]); return r.rows[0] ? r.rows[0].value : null; }

// 옵션 글 하나 → 아홉 줄
async function checkOne(ctx, opt, extra) {
    const { P, cat, core, OM, IA, PC, cpMap, c24Texts, bots } = ctx;
    const rows = [], add = (no, step, ok, value, fix) => rows.push({ no, step, ok: !!ok, value: value == null ? '' : String(value), fix: ok ? '' : (fix || '') });
    const names = [...cat.names];
    // ①
    const conv = P.convertDataSmart([nvRow(opt)])[0] || {}, out = String(conv['옵션정보'] || '');
    const unm = out.startsWith('[미매칭]');
    const base = out.replace(SIZE_TAIL, '');
    const name = !unm ? (cat.names.has(base) ? base : (cat.names.has(out) ? out : null)) : null;
    add('①', '송장변환(스토어)', !unm, out, '단가표에 네이버 옵션 글자 그대로 이름을 넣어야 해요(띄어쓰기·괄호까지)');
    // ②
    const partner = name ? (P.aoItemPartner(name) || null) : null;
    add('②', '단가표(' + ctx.date + ')', !!(name && partner), name ? `${name} · ${partner || '거래처 없음'}` : '없음', `그 날짜 품목별 금액에 「${base || opt}」 줄이 없어요 — pricing-add 로 더하기(그 주 표)`);
    // ③
    const p3 = name ? core.partnerOf(name, cat.byPartner) : null;
    add('③', '최종발주(거래처)', !!(p3 && p3 === partner), p3 || '없음', '최종발주가 거래처를 못 찾아요 — 단가표 거래처 칸 확인');
    // ④
    let aggName = '';
    try { P.setQtyRows([{ '옵션정보': opt, '수량': 1 }]); aggName = (P.agg()[0] || {}).name || ''; } catch (e) { aggName = '오류: ' + e.message; }
    add('④', '중간발주(집계 줄)', !!(name && aggName.replace(SIZE_TAIL, '') === name), aggName || '없음', '중간발주 집계가 다른 이름으로 묶여요 — 단가표 이름 확인');
    // ⑤
    const k1 = (/^[^,]+, \d+박스, /.test(opt) && typeof OM.itemKeyOfOrder === 'function') ? OM.itemKeyOfOrder(opt, 'coupang', cat.names) : OM.itemKeyOf(opt), k2 = name ? OM.itemKeyOf(name) : null;   /* #1492 쿠팡 주문 글 꼴(「등록상품명, n박스, 옵션」)만 메모함과 같은 쿠팡 열쇠로 · 그 밖은 종전 */
    add('⑤', '메모함(품목 열쇠)', !!(name && k1 === k2), k1, `주문 열쇠 「${k1}」 ≠ 단가표 열쇠 「${k2 || '-'}」 — 메모함 현금 줄 「품목 다름」 오판 소지(총괄에게)`);
    // ⑥
    const c1 = IA.canonOf(opt, names), c2 = name ? IA.canonOf(name, names) : '';
    add('⑥', '자동 송장(품목 대조)', !!(name && c1 && c1 === c2), c1 || '못 맞춤', '자동 송장이 거래처 송장 품목과 못 맞춰요(가격표 optionKey) — 총괄에게');
    // ⑦ 쿠팡
    const cpTexts = [];
    if (extra.coupang) cpTexts.push({ reg: String(extra.coupang).split(',')[0].trim(), vi: extra.coupang, src: '--coupang' });   // 쿠팡 노출 옵션명 = 「등록상품명, 옵션명」 꼴
    for (const [vid, e] of Object.entries(cpMap || {})) if (e && e.item_name && e.ignore !== true) cpTexts.push({ reg: e.product_name || '', vi: `${e.product_name || ''}, ${e.item_name}`, src: vid });
    let cpHit = null;
    if (name && cpTexts.length) { const cv = P.convertDataCoupang(cpTexts.map(x => cpRow(x.reg, x.vi))); cv.forEach((c, i) => { const o = String((c || {})['옵션정보'] || '').replace(SIZE_TAIL, ''); if (!cpHit && o === name) cpHit = cpTexts[i]; }); }
    if (!cpHit && name && !extra.coupang) {   // 연결표 줄이 판매현황 번호만 가진 꼴(map --set bot=) = 그 번호의 이름이 같으면 연결됨(price-check 묶음 열쇠 1순위와 같음)
        const b = (bots || []).find(x => x.name === name);
        const hit = b && Object.entries(cpMap || {}).find(([, e]) => e && e.ignore !== true && Number(e.bot_product_id) === Number(b.id));
        if (hit) cpHit = { src: hit[0], vi: `판매현황 #${b.id} 로 연결` };
    }
    const cpForced = extra.coupang && !(cpHit && cpHit.src === '--coupang') && cpTexts.length;
    add('⑦', '쿠팡(연결표)', !!cpHit && !cpForced, cpHit ? `${cpHit.src} · ${cpHit.vi.slice(0, 60)}` : '연결표에 같은 품목 옵션 없음', extra.coupang && cpForced ? `준 쿠팡 글 「${extra.coupang}」이 「${name}」로 안 읽혀요` : '쿠팡 승인 뒤 coupang-item.js map 으로 연결표에 넣기(옵션 번호 = 승인 뒤 생김)');
    // ⑧ 자사몰
    const key = PC.cafe24OptKey(opt);
    const c24Cands = [];
    for (const [cno, list] of Object.entries(c24Texts || {})) for (const x of (Array.isArray(list) ? list : [])) if (x && x.k === key) c24Cands.push({ cno, t: x.t });
    if (extra.cafe24) c24Cands.unshift({ cno: '--cafe24', t: extra.cafe24 });
    let c24Hit = null;
    if (name && c24Cands.length) { const cv = P.convertDataJasamol(c24Cands.map(x => c24Row('상품 선택=' + x.t))); cv.forEach((c, i) => { const o = String((c || {})['옵션정보'] || '').replace(SIZE_TAIL, ''); if (!c24Hit && o === name) c24Hit = c24Cands[i]; }); }
    add('⑧', '자사몰(옵션 글)', !!c24Hit, c24Hit ? `c${c24Hit.cno} · ${c24Hit.t.slice(0, 60)}` : (key ? `열쇠 ${key} 없음` : '열쇠 못 만듦'), '자사몰 옵션이 아직 없거나 05:10 동기화 전 — 만든 뒤 다음 날 다시(또는 --cafe24 "<카페24 옵션 글>")');
    // ⑨
    const bot = name ? bots.find(b => b.name === name) : null;
    add('⑨', '판매현황', !!bot, bot ? `#${bot.id} ${bot.status}${bot.price ? ' · ' + bot.price : ''}` : '없음', '단가표를 저장하면 판매현황 준비중 줄이 생겨요 — 없으면 단가표 저장 길 확인');
    const okN = rows.filter(r => r.ok).length;
    return { opt, name, partner, ok: okN, total: rows.length, rows };
}

async function run(pool, o, deps) {
    deps = deps || {};
    const date = o.date || kstToday();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('--date 는 YYYY-MM-DD');
    const opts = (o.opts || []).map(s => String(s || '').trim()).filter(Boolean);
    if (!opts.length) throw new Error('--opt "<네이버 주문 옵션 글>" 을 하나 이상 주세요');
    const { P, box } = loadApp(deps.appSrc);
    const cat = await catalogFor(pool, date);
    box.catalog = { byPartner: cat.byPartner };
    await P.aoLoadInvoicePricing();
    const core = deps.core || require(path.join(ROOT, 'public', 'final-order-core.js'));
    const OM = deps.OM || require(path.join(ROOT, 'order-memo.js'));
    const IA = deps.IA || require(path.join(ROOT, 'invoice-auto.js'));
    const PC = deps.PC || require(path.join(ROOT, 'price-check.js'));
    const cpMap = (await cfg(pool, 'coupang_item_map')) || {};
    const t = await cfg(pool, 'cafe24_option_texts'); const c24Texts = (t && t.by) || {};
    const bots = (await pool.query(`SELECT id, name, status, price FROM bot_products WHERE deleted_at IS NULL`)).rows;
    const ctx = { P, cat, core, OM, IA, PC, cpMap, c24Texts, bots, date };
    const results = [];
    for (const opt of opts) results.push(await checkOne(ctx, opt, { coupang: o.coupang, cafe24: o.cafe24 }));
    const card = results.map(r => [`━━━ 매칭 ${r.ok}/${r.total} · ${r.name || r.opt.slice(0, 50)} ━━━`]
        .concat(r.rows.map(x => `${x.ok ? '✓' : '✗'} ${x.no} ${x.step} · ${x.value}${x.fix ? '\n   → ' + x.fix : ''}`)).join('\n')).join('\n\n');
    return { ok: results.every(r => r.ok === r.total), date, pricing: cat.ids, results, card,
        note: results.every(r => r.ok === r.total) ? '전부 ✓ — 이 글로 주문이 들어와도 송장변환·최종발주·중간발주·메모함·자동 송장·쿠팡·자사몰·판매현황이 같은 품목으로 읽어요' : '✗ 줄의 → 고칠 곳을 끝낸 뒤 같은 명령으로 다시(쿠팡·자사몰은 승인·동기화 뒤에야 ✓ 가 될 수 있음)' };
}

module.exports = { run, checkOne, loadApp, catalogFor, nvRow, cpRow, c24Row };

if (require.main === module) {
    const args = process.argv.slice(2), o = { opts: [] };
    for (let i = 0; i < args.length; i++) {
        const a = args[i];
        if (a === '--opt') o.opts.push(args[++i]);
        else if (a === '--date') o.date = args[++i];
        else if (a === '--coupang') o.coupang = args[++i];
        else if (a === '--cafe24') o.cafe24 = args[++i];
        else o.opts.push(a);
    }
    const { pool } = require('./_db');
    run(pool, o).then(r => console.log(JSON.stringify(r, null, 1))).catch(e => { console.log(JSON.stringify({ ok: false, error: e.message })); process.exitCode = 1; }).finally(() => pool.end().catch(() => {}));
}
