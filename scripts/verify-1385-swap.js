// #1385 행사 품목 바꿔 잡기(행사 옵션과 값이 같은 일반 줄 = 행사 품목으로) 검증 — 실DB·서버·네트워크 0 · 쓰기 0 · 자료는 전부 가짜
//   ① core swapHit·swapOpt = 이름 통째 일치만 · 사이즈·과수·동봉물 꼬리 따라감 · 안 바뀌는 줄(소과·선물용·5kg 로얄과·10kg·앞머리만 같은 글)
//   ② core swapActive = 기간 안/밖/경계 · 꺼짐 · 단가표에 없는 이름 · 거래처 다름 · 설정 꼴 틀림
//   ③ core buildRows = 설정 없음·null·빈 배열 → git HEAD core 와 결과 JSON·양식 파일 바이트 같음 / 켜면 3kg 로얄 → 4kg · 5kg 중대 → 8kg 줄에 합쳐짐(현금 줄·입력삭제 줄 포함) · out.swap 합계 · #1383 택배예외와 함께
//   ④ 화면 중간발주 ao-desk qtyBuild(실코드 떼어 실행) = 켜면 합쳐짐 · QTY.swap 없으면 HEAD ao-desk 와 같은 결과
//   ⑤ 자동 송장 invoice-auto matchShipments = 주문 「3kg 로얄과」 ↔ 운송장 「4kg 로얄과」: 짝 없으면 자동 아님 · 짝 있으면 자동 · swap 없음 = 종전과 같은 결과
//   ⑥ 연결 줄이 실제 파일에 있는지(최종발주 화면 · 창구 qty-image · 서버 catalog)
//   사용: node scripts/verify-1385-swap.js
'use strict';
const path = require('path'), fs = require('fs'), os = require('os'), vm = require('vm'), cp = require('child_process');
const ROOT = path.join(__dirname, '..');
const core = require(path.join(ROOT, 'public/final-order-core.js'));
const XLSX = require(path.join(ROOT, 'node_modules/xlsx-js-style'));
const IA = require(path.join(ROOT, 'invoice-auto.js'));
let pass = 0, fail = 0;
const ok = (c, t, d) => { c ? pass++ : fail++; console.log((c ? '  ✅ ' : '  ❌ ') + t + (!c && d !== undefined ? ' — ' + JSON.stringify(d).slice(0, 600) : '')); };
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const BASE = process.env.BASE1385 || 'eb6793c~1';   // #1385 가 들어가기 직전 커밋(= 종전 코드) · 이 검증의 「HEAD 와 같음」은 전부 이 기준
const head = f => cp.execSync('git show ' + BASE + ':' + f, { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 << 20 });
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'v1385-'));
const headCore = (() => { const f = path.join(TMP, 'core-head.js'); fs.writeFileSync(f, head('public/final-order-core.js')); return require(f); })();

const T = '고당도 타이벡감귤 / 상품 및 과수: ';
const P3 = T + '가정용 - 3kg(로얄과 2S~M)', P4 = T + '가정용 - 4kg(로얄과 2S~M)', P5J = T + '가정용 - 5kg(중대과 L이상)', P8 = T + '가정용 - 8kg(중대과 L이상)';
const P3S = T + '가정용 - 3kg(소과 2S미만)', G3 = T + '선물용 - 3kg(로얄과 2S~M)', P5R = T + '가정용 - 5kg(로얄과 2S~M)', P10 = T + '가정용 - 10kg(로얄과 2S~M)', HG = '노지 황금향 / 상품 및 과수: 선물용 - 3kg';
const BY = { '효돈농협': [P3, P4, P5J, P8, P3S, G3, P5R, P10], '대성(시온)': [HG] };
const PAIRS = [{ partner: '효돈농협', from: P3, to: P4 }, { partner: '효돈농협', from: P5J, to: P8 }];
const CFG = { enabled: true, start: '2026-12-07', end: '2026-12-11', pairs: PAIRS };

console.log('① 이름 바꾸기');
for (const [a, b] of [[P3, P4], [P5J, P8], [P3 + ' S사이즈로!', P4 + ' S사이즈로!'], [P3 + ' 2S사이즈로!', P4 + ' 2S사이즈로!'], [P3 + ' -동봉물 현대해상', P4 + ' -동봉물 현대해상'], [P3 + ' M사이즈로! -동봉물 현대해상', P4 + ' M사이즈로! -동봉물 현대해상'], [P5J + '-동봉물 삼성', P8 + '-동봉물 삼성'], [P5J + ' 꼭 큰 것으로!', P8 + ' 꼭 큰 것으로!']])
    ok(core.swapOpt(a, PAIRS) === b && core.swapHit(a, PAIRS).from === (a.startsWith(P3) ? P3 : P5J), `바뀜 「${a.replace(T, '…')}」 → 「${b.replace(T, '…')}」`, core.swapOpt(a, PAIRS));
for (const a of [P3S, G3, P5R, P10, P4, P8, HG, P3 + 'X', P3 + '(행사)', '[미매칭] ' + P3, '아꼼이네 상품선택: ' + P3, '', P3S + ' S사이즈로!'])
    ok(core.swapOpt(a, PAIRS) === a && core.swapHit(a, PAIRS) === null, `안 바뀜 「${a.replace(T, '…') || '(빈 글)'}」`, core.swapOpt(a, PAIRS));
ok(core.swapOpt(P3, null) === P3 && core.swapOpt(P3, []) === P3 && core.swapOpt(null, PAIRS) === '' && core.swapOpt(P3, [{ from: P3, to: P3 }, { from: '', to: P4 }, null]) === P3, '짝 없음·빈 짝·같은 이름 짝 = 그대로');

console.log('② 그날 쓸 짝');
ok(eq(core.swapActive(CFG, '2026-12-07', BY), PAIRS) && eq(core.swapActive(CFG, '2026-12-11', BY), PAIRS) && eq(core.swapActive(CFG, '2026-12-09', BY), PAIRS), '기간 안(12/7 · 12/9 · 12/11) = 짝 2개');
ok(core.swapActive(CFG, '2026-12-06', BY) === null && core.swapActive(CFG, '2026-12-12', BY) === null && core.swapActive(CFG, '2027-12-08', BY) === null, '기간 밖(12/6 · 12/12 · 다음 해) = null');
ok(core.swapActive(Object.assign({}, CFG, { enabled: false }), '2026-12-08', BY) === null && core.swapActive(null, '2026-12-08', BY) === null && core.swapActive({}, '2026-12-08', BY) === null && core.swapActive(Object.assign({}, CFG, { start: '12/7' }), '2026-12-08', BY) === null && core.swapActive(CFG, '', BY) === null && core.swapActive(Object.assign({}, CFG, { pairs: 'x' }), '2026-12-08', BY) === null, '꺼짐·설정 없음·빈 설정·날짜 꼴 틀림·날짜 없음·짝 꼴 틀림 = null');
ok(eq(core.swapActive(CFG, '2026-12-08', { '효돈농협': [P3, P4, P5J] }), [PAIRS[0]]) && core.swapActive(CFG, '2026-12-08', { '효돈농협': [P3, P5J] }) === null, '바뀔 이름(8kg)이 단가표에 없는 짝은 뺌 · 다 빠지면 null');
ok(core.swapActive(CFG, '2026-12-08', { '대성(시온)': [P3, P4, P5J, P8] }) === null && eq(core.swapActive({ start: '2026-12-07', end: '2026-12-11', pairs: [{ from: P3, to: P4 }] }, '2026-12-08', { '대성(시온)': [P3], '효돈농협': [P4] }), [{ from: P3, to: P4 }]), '거래처를 적은 짝 = 그 거래처 단가표에 둘 다 있어야 · 거래처 없는 짝 = 어느 표든');
ok(eq(core.swapActive(CFG, '2026-12-08', { '효돈농협': new Set(BY['효돈농협']) }), PAIRS) && eq(core.swapActive(CFG, '2026-12-08'), PAIRS), '단가표가 Set 이어도 · 단가표를 안 주면 이름 검사 없이');
ok(core.swapActive(CFG, '2026-12-08', { '대성(시온)': [P3, P5J], '효돈농협': BY['효돈농협'] }) === null && eq(core.swapActive(CFG, '2026-12-08', { '효돈농협': BY['효돈농협'], '대성(시온)': [P3] }), PAIRS), '같은 이름이 다른 거래처 표에 먼저 있으면(그 이름의 주인이 다른 거래처) 그 짝은 뺌 · 짝의 거래처가 주인이면 씀(이름만 보는 중간발주·자동 송장 길 보호)');
{
    const v = x => ({ v: x, t: typeof x === 'number' ? 'n' : 's', s: {} });
    const program = [{ key: 'k', cells: [v('s'), v('1'), v(''), v('r'), v(P3), v(2), v('2'), v(''), v('서울 어딘가'), v(''), v('')] }], cashRows = [{ no: 2, bang: true, qty: 3, cells: ['a!', '1', '', 'r2', P3, '3', '2', '', '서울 어딘가', '', '', '', ''] }];
    const a = () => ({ program, cash: cashRows, byPartner: BY, picks: {}, swap: PAIRS }), o1 = core.buildRows(a()), o2 = core.buildRows(a());
    ok(eq(o1.swap, [{ from: P3, to: P4, rows: 2, qty: 5 }]) && eq(o2.swap, o1.swap) && program[0].cells[4].v === P3 && cashRows[0].cells[4] === P3, '같은 입력 객체로 두 번 만들어도 바꾼 내역 같음 · 받은 줄의 옵션 글은 원래 글 그대로(입력을 고치지 않음)', [o1.swap, o2.swap]);
}

console.log('③ 최종발주 양식 줄');
const SEOUL = '서울특별시 강남구 가짜로 1', JEJU = '제주특별자치도 제주시 가짜로 2';
let seq = 0;
const cash = (opt, qty, addr, bang) => { const i = seq++; return { no: i + 2, bang: !!bang, qty, cells: [bang ? '아꼼 드림!' : '김가짜 드림', '010-0000-1000', '', '받는' + i, opt, String(qty), '010-0000-2' + String(i).padStart(3, '0'), '', addr, '', bang ? '' : '010-9999-0' + String(i).padStart(3, '0'), '', ''] }; };
const prog = (opt, qty, addr) => { const i = seq++; const v = x => ({ v: x, t: typeof x === 'number' ? 'n' : 's', s: {} }); return { key: 'k' + i, cells: [v('보내는' + i), v('010-1111-0' + String(i).padStart(3, '0')), v(''), v('받는' + i), v(opt), v(qty), v('010-3333-0' + String(i).padStart(3, '0')), v(''), v(addr), v(''), v('')] }; };
const data = () => { seq = 0; return {
    program: [prog(P3, 2, SEOUL), prog(P5J, 4, SEOUL), prog(P4, 1, SEOUL), prog(P8, 1, SEOUL), prog(P3 + ' S사이즈로!', 1, SEOUL), prog(P3, 1, JEJU), prog(P3S, 1, SEOUL), prog(G3, 1, SEOUL), prog(P5R, 1, SEOUL), prog(P10, 1, SEOUL), prog(HG, 1, SEOUL), prog(P5J + ' -동봉물 현대해상', 2, SEOUL), prog('모르는 품목', 1, SEOUL)],
    cash: [cash(P3, 3, SEOUL, true), cash(P5J, 1, SEOUL, false)],
}; };
const arg = (c, more) => { const d = data(); return Object.assign({ program: d.program, cash: d.cash, byPartner: BY, picks: {}, defaultMemo: c.DEFAULT_MEMO }, more || {}); };
const bytesOf = (c, out) => out.partners.map(p => { const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, c.sheetOf(XLSX, p), 'Sheet1'); XLSX.utils.book_append_sheet(wb, c.qtySheetOf(XLSX, p, () => null), '수량'); return Buffer.from(XLSX.write(wb, { type: 'buffer', bookType: 'xlsx', compression: false })).toString('base64'); });
const sameBytes = more => { for (let k = 0; k < 4; k++) { if (eq(bytesOf(core, core.buildRows(arg(core, more))), bytesOf(headCore, headCore.buildRows(arg(headCore))))) return true; } return false; };   // 파일에 만든 시각(초)이 들어감 → 바로 이어 만든 둘을 견줌
for (const [t, more] of [['인자 없음', undefined], ['swap null', { swap: null }], ['swap 빈 배열', { swap: [] }], ['기간 밖(swapActive = null)', { swap: core.swapActive(CFG, '2026-12-12', BY) }], ['꺼짐', { swap: core.swapActive(Object.assign({}, CFG, { enabled: false }), '2026-12-08', BY) }], ['짝이 줄과 무관', { swap: [{ partner: '효돈농협', from: T + '없는 품목', to: P4 }] }]]) {
    const j = JSON.stringify(core.buildRows(arg(core, more))) === JSON.stringify(headCore.buildRows(arg(headCore))), b = sameBytes(more); ok(j && b, `${t} = HEAD 와 결과 JSON·양식 파일 바이트 같음`, { json: j, bytes: b });
}
const H0 = headCore.buildRows(arg(headCore)), hy0 = H0.partners.find(p => p.name === '효돈농협');
{
    const o = core.buildRows(arg(core, { swap: core.swapActive(CFG, '2026-12-08', BY) })), hy = o.partners.find(p => p.name === '효돈농협'), q = n => (hy.qty.find(x => x.name === n) || {}).qty || 0;
    ok(q(P4) === 2 + 1 + 1 + 3 && q(P8) === 4 + 1 + 1 && q(P3) === 0 && q(P5J) === 0, '3kg 로얄 2(+제주 1·현금 3) → 4kg 줄 7 · 5kg 중대 4(+입력삭제 줄 1) → 8kg 줄 6 · 3kg·5kg 중대 줄 없음', hy.qty);
    ok(q(P4 + ' S사이즈로!') === 1 && q(P8 + ' -동봉물 현대해상') === 2 && Array.isArray(hy.dong) && hy.dong[0].name === '현대해상' && hy.dong[0].qty === 2, '사이즈 꼬리·동봉물 꼬리 = 꼬리째 행사 품목으로(동봉물 묶음 그대로)', hy.qty);
    ok(q(P3S) === 1 && q(G3) === 1 && q(P5R) === 1 && q(P10) === 1, '안 바뀌는 4줄(3kg 소과 · 선물용 3kg · 5kg 로얄과 · 10kg) 그대로');
    ok(hy.total === hy0.total && hy.rows.length === hy0.rows.length && eq(o.unknown, H0.unknown) && eq(o.partners.find(p => p.name === '대성(시온)'), H0.partners.find(p => p.name === '대성(시온)')), '박스 합·줄 수·모르는 품목·다른 거래처 = 그대로', [hy.total, hy0.total]);
    ok(hy.rows.every(r => !String(r.cells[4].v).startsWith(P3 + ' ') && r.cells[4].v !== P3 && !String(r.cells[4].v).startsWith(P5J)) && hy.rows.filter(r => r.src === 'cash').map(r => r.cells[4].v).sort().join('|') === [P4, P8].sort().join('|'), '양식 옵션 칸 글도 행사 품목(현금 줄·입력삭제 줄 포함)');
    const row = hy.rows.find(r => r.cells[3].v === '받는0'), row0 = hy0.rows.find(r => r.cells[3].v === '받는0');
    ok(row.cells[4].v === P4 && eq(row.cells.filter((_, i) => i !== 4), row0.cells.filter((_, i) => i !== 4)) && eq(Object.assign({}, row.cells[4], { v: P3 }), row0.cells[4]), '바뀐 줄 = 옵션 칸 글만 다르고 나머지 12칸·칸 서식은 같음');
    ok(eq(o.swap, [{ from: P3, to: P4, rows: 4, qty: 7 }, { from: P5J, to: P8, rows: 3, qty: 7 }]), '바꾼 내역 = 3kg → 4kg 4줄 7박스 · 5kg 중대 → 8kg 3줄 7박스', o.swap);
    ok(!('swap' in core.buildRows(arg(core))) && !('swap' in core.buildRows(arg(core, { swap: [{ from: T + '없는 품목', to: P4 }] }))), '바꾼 줄이 없으면 swap 칸 자체가 없음');
    const other = core.buildRows(arg(core, { swap: [{ partner: '대성(시온)', from: P3, to: P4 }] })); ok(!('swap' in other), '짝의 거래처가 그 줄 거래처와 다르면 안 바꿈');
    const bad = core.buildRows(arg(core, { swap: [{ from: P3, to: T + '단가표에 없는 이름' }] })); ok(!('swap' in bad) && eq(bad.unknown, H0.unknown), '바뀔 이름이 단가표에 없으면 안 바꿈(미매칭을 만들지 않음)');
    const ex = core.buildRows(arg(core, { swap: core.swapActive(CFG, '2026-12-08', BY), except: { '효돈농협': { label: '안성', items: { [P4]: 100, [P8]: 100 } } } })), an = ex.partners.find(p => p.name === '효돈농협 안성');
    ok(!!an && eq(ex.except[0].items, [{ name: P4, want: 100, got: 6, over: 0 }, { name: P8, want: 100, got: 6, over: 0 }]), '#1383 택배예외와 함께 = 바뀐 4kg·8kg 줄도 예외 대상(제주·사이즈·동봉물 줄은 남음)', ex.except);
}

console.log('④ 화면 중간발주(ao-desk qtyBuild 실코드)');
{
    const cutQ = src => { const a = src.indexOf('    const QTY_PH = new Set('), b = src.indexOf('    function qtyOpen() {'); const qs = src.match(/^    const QTY_SIZE = .*$/m); if (a < 0 || b < a || !qs) throw new Error('ao-desk 구간 못 찾음'); return qs[0] + '\n' + src.slice(a, b); };
    const MATCH = { '타이벡 3 로얄': P3, '타이벡 5 중대': P5J, '타이벡 4 로얄': P4, '타이벡 3 소과': P3S, '황금향': HG };
    const all = Object.values(BY).flat();
    const runQ = (src, c, swap) => { const ctx = { window: { FinalOrderCore: c }, console, QTY: { src: { nv: { ok: true, rows: [['타이벡 3 로얄', 2], ['타이벡 5 중대', 4], ['타이벡 4 로얄', 1], ['타이벡 3 소과', 1], ['황금향', 1], ['모름', 1]].map(([o, q], i) => ({ 구매자연락처: '0101234000' + i, 옵션정보: o, 배송메세지: '', 수량: String(q), 수취인명: '김손님', _pid: 'P' + i })) }, cp: { ok: true, rows: [] }, cf: { ok: true, rows: [] } }, om: { ok: true, date: '2026-12-08', lines: [], cash_aoa: [c.HEADERS.slice(), ['! 아꼼', '01099990000', '', '받는분', P3 + ' S사이즈로!', '2', '010-1111-2222', '', SEOUL, '', '01099990000', '', '']] }, cash: null, swap }, addSizeSuffix: o => o, matchProduct: o => MATCH[o] || ('[미매칭] ' + o), qtyCategory: () => 'c', aoItemPartner: n => { for (const [p, a] of Object.entries(BY)) if (a.includes(n)) return p; return null; }, aoInvoicePricingByPartner: BY }; vm.createContext(ctx); vm.runInContext(cutQ(src) + '\n;globalThis.__r = qtyBuild();', ctx); return ctx.QTY.base; };
    const NEW = fs.readFileSync(path.join(ROOT, 'public/ao-desk.js'), 'utf8'), OLD = head('public/ao-desk.js');
    const on = runQ(NEW, core, PAIRS), it = (b, n) => ((b.items || []).find(x => x.name === n) || {}).qty || 0;
    ok(it(on, P4) === 3 && it(on, P8) === 4 && it(on, P3) === 0 && it(on, P5J) === 0 && it(on, P3S) === 1 && it(on, HG) === 1 && it(on, P4 + ' S사이즈로!') === 2, '켜면 3kg 로얄 2 → 4kg 줄(1 + 2 = 3) · 5kg 중대 4 → 8kg 줄 · 현금 줄 사이즈 꼬리째 · 소과·황금향 그대로', on.items);
    ok(on.items.every(x => x.partner === (x.name === HG ? '대성(시온)' : '효돈농협')) && on.urows.length === 1, '바뀐 줄 거래처 = 효돈 · 미매칭 줄 그대로', [on.items.map(x => x.partner), on.urows]);
    ok(eq(runQ(NEW, core, null), runQ(OLD, headCore, null)) && eq(runQ(NEW, core, undefined), runQ(OLD, headCore, undefined)) && eq(runQ(NEW, headCore, PAIRS), runQ(OLD, headCore, null)), '짝 없음(QTY.swap null·없음)·옛 core = HEAD ao-desk 와 같은 결과');
}

console.log('⑤ 자동 송장 짝');
{
    const nv = (pid, opt, name, tel, addr) => ({ _pid: pid, 수취인명: name, 수취인연락처1: tel, 수취인연락처2: '', 통합배송지: addr, 구매자연락처: tel, 옵션정보: opt, 수량: '1' });
    const O = () => IA.normOrders('naver', [nv('N1', '아꼼이네 상품선택: 1. (제철)' + P3, '김하나', '010-1111-0001', SEOUL + ' 101호'), nv('N2', '아꼼이네 상품선택: 1. (제철)' + P5J, '이두리', '010-1111-0002', SEOUL + ' 102호'), nv('N3', '아꼼이네 상품선택: 1. (제철)' + P3S, '김하나', '010-1111-0001', SEOUL + ' 101호')]);
    const S = () => IA.normShips([{ tr: '5001-0000-0001', nm: '김하나', tel: '010-1111-0001', ad: SEOUL + ' 101호', op: P4, q: 1, sn: '김하나 드림', stel: '01011110001' }, { tr: '5001-0000-0002', nm: '이두리', tel: '010-1111-0002', ad: SEOUL + ' 102호', op: P8, q: 1, sn: '이두리 드림', stel: '01011110002' }, { tr: '5001-0000-0003', nm: '김하나', tel: '010-1111-0001', ad: SEOUL + ' 101호', op: P3S, q: 1, sn: '김하나 드림', stel: '01011110001' }], '효돈');
    const names = BY['효돈농협'];
    const run = swap => { const orders = O(); const m = IA.matchShipments(Object.assign({ ships: S(), orders, pricingNames: names, indivKeys: [], holdKeys: [], memoAddr: [], memoGuard: [], ordersPartial: false }, swap === undefined ? {} : { swap })); return IA.buildCard(m, orders); };
    const st = c => c.rows.map(r => r.order_key + ':' + r.status + ':' + (r.tracking || '')).sort();
    const off = run(undefined), on = run(core.swapActive(CFG, '2026-12-08', BY));
    ok(off.rows.find(r => r.order_key === 'N1').status !== 'auto', '짝 없이는 같은 분의 3kg 로얄 주문(+ 소과 주문) ↔ 4kg 운송장 = 자동으로 안 붙음(품목이 달라 사람 확인으로)', st(off));
    ok(on.rows.filter(r => r.status === 'auto').length === 3 && eq(st(on), ['N1:auto:500100000001', 'N2:auto:500100000002', 'N3:auto:500100000003']) && on.unmatched.length === 0, '짝이 있으면 3건 다 자동(같은 분 3kg 로얄 ↔ 4kg 운송장 · 소과 ↔ 소과 · 다른 분 5kg 중대 ↔ 8kg)', [st(on), on.unmatched]);
    ok(eq(run(null), off) && eq(run([]), off), 'swap null·빈 배열 = 인자 없을 때와 같은 결과');
    const cut = t => { const a = t.indexOf('function matchShipments('), b = t.indexOf('function stripPII('); return t.slice(a, b).split(/\r?\n/).filter(l => !/#1385/.test(l) && !/const SW = new Map\(swap/.test(l) && !/^function matchShipments\(/.test(l)).join('\n'); };
    ok(cut(fs.readFileSync(path.join(ROOT, 'invoice-auto.js'), 'utf8')) === cut(head('invoice-auto.js')), 'invoice-auto.js 짝 맞추기 함수 = #1385 줄을 빼면 종전과 같음(다른 줄 무접촉)');
}

console.log('⑥ 연결 줄');
{
    const fo = fs.readFileSync(path.join(ROOT, 'public/final-order.js'), 'utf8'), sv = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8'), qi = fs.readFileSync(path.join(ROOT, 'scripts/desk/qty-image.js'), 'utf8'), ad = fs.readFileSync(path.join(ROOT, 'public/ao-desk.js'), 'utf8');
    ok(/st\.swapCfg = r\.swap \|\| null;/.test(fo) && /swap: st\.swapCfg && core\(\)\.swapActive \? core\(\)\.swapActive\(st\.swapCfg, kstToday\(\), st\.byPartner\) : null/.test(fo), '최종발주 화면 = 단가표 응답의 swap 을 받아 오늘(KST) 기준으로 buildRows 에 넘김');
    ok(/naverCfgGet\('order_item_swap'\)/.test(sv) && /if \(swap\) out\.swap = swap;/.test(sv), '서버 단가표 응답 = 설정이 있을 때만 swap 칸');
    ok(/swapActive\(sc\.value, new Date\(Date\.now\(\) \+ 9 \* 3600 \* 1000\)/.test(qi) && /if \(swaps && swapOpt\) name = swapOpt\(name, swaps\);/.test(qi), '창구 중간발주(qty-image) = 같은 함수·같은 설정');
    ok(/QTY\.swap = C\.swapActive\(cr\.swap, new Date\(Date\.now\(\) \+ 9 \* 3600 \* 1000\)\.toISOString\(\)\.slice\(0, 10\), cr\.byPartner\)/.test(ad), '화면 중간발주 = 오늘(KST) 기준으로 짝을 받음');
    // 종전(#1385 직전) 파일과 견줌: 새로 생긴 줄은 전부 #1385(행사 품목 바꿔 잡기)·#1383(택배예외 가름) 것 · 사라진 줄은 그 두 묶음이 고쳐 쓴 6줄뿐
    const baseA = head('public/ao-desk.js').split(/\r?\n/), nowA = ad.split(/\r?\n/), bs = new Set(baseA), ns = new Set(nowA), blkA = new Set(nowA.slice(nowA.findIndex(l => l.includes('#1383 ㉮(대표')), nowA.findIndex(l => l === '    function qtyBuild() {'))), addA = nowA.filter(l => !bs.has(l) && !blkA.has(l)), goneA = baseA.filter(l => !ns.has(l));   // blkA = #1383 ㉮ 도우미 덩이(qtyBuild 바로 위 · 통째로 새 줄)
    const MARK = /#1385|#1383|sw\(|qtyEx|qty-ex|qtyJeju|exOn|exRows|exTake|exItems|QTY\.ex|QTY\.cat|settleEx|desk-settle-ex|r\.except|ex\[p\]\.label|택배예외/;
    ok(addA.every(l => MARK.test(l)) && goneA.length <= 10 && goneA.every(l => /map\.set\(name, \(map\.get\(name\) \|\| 0\) \+ g\.qty\);|map\.set\(it\.name,|lines\.push\(\{ ch, opt: o, qty: parseInt\(qty\) \|\| 1 \}\);|const items = \[\.\.\.map\.entries\(\)\]\.map|<details class="qty-extra" id="qty-extra"|qtyExtraPaint\(\); qtyExtraDirty\(false\); qtyOmLine\(\);|for \(const \[p, v\] of partners\) figs\.push|const omP = qtyOmLoad\(\);|aoLoadInvoicePricing\(\);/.test(l)), 'ao-desk.js = 새 줄은 전부 #1385·#1383 것 · 사라진 줄은 그 묶음이 고쳐 쓴 줄뿐(다른 줄 무접촉)', [addA.filter(l => !MARK.test(l)).map(l => l.trim().slice(0, 90)), goneA.map(l => l.trim().slice(0, 70))]);
}
console.log(`\n결과 ${pass}/${pass + fail}`);
try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (_) { /* 임시 폴더 */ }
process.exit(fail ? 1 : 0);
