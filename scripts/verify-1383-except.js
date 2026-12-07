// #1383 택배예외수량(효돈 안성센터) 검증 — 실DB·서버·네트워크 0 · 쓰기 = 임시 폴더뿐 · 자료는 전부 가짜
//   ① core buildRows: except 없음·빈 객체·0·빈칸 = git HEAD core 와 결과 JSON 같음 + sheetOf·qtySheetOf 로 만든 파일 바이트 같음
//   ② core splitExcept·buildRows: 넘침·모자람·딱 맞음 · 제주·동봉물·사이즈 꼬리 줄 남김(sizeOk 켜면 보냄) · 수량 3 줄 통째·건너뜀 · 현금 줄·입력삭제 줄 · 합계 보존 · 같은 입력 = 같은 결과
//   ③ 임시 길 scripts/ship-except-split.js: plan(순수) = core 와 같은 줄 · 실제 파일 두 개(임시 폴더) = 줄·수량 시트·합계
//   ④ (B 묶음이 들어온 뒤) 택배비 판정·단가 맵 — 아래 「B」 구역
//   사용: node scripts/verify-1383-except.js
'use strict';
const path = require('path'), fs = require('fs'), os = require('os'), cp = require('child_process');
const ROOT = path.join(__dirname, '..');
const core = require(path.join(ROOT, 'public/final-order-core.js'));
const XLSX = require('xlsx-js-style');
let pass = 0, fail = 0;
const ok = (c, t, d) => { c ? pass++ : fail++; console.log((c ? '  ✅ ' : '  ❌ ') + t + (!c && d !== undefined ? ' — ' + JSON.stringify(d).slice(0, 500) : '')); };
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'v1383-'));
const headCore = (() => { const f = path.join(TMP, 'core-head.js'); fs.writeFileSync(f, cp.execSync('git show ' + (process.env.BASE1383 || 'eb6793c~1') + ':public/final-order-core.js', { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 << 20 })); return require(f); })();

const T = '고당도 타이벡감귤 / 상품 및 과수: 가정용 - ';
const P4 = T + '4kg(로얄과 2S~M)', P8 = T + '8kg(중대과 L이상)', P3 = T + '3kg(로얄과 2S~M)', HG = '노지 황금향 / 상품 및 과수: 선물용 - 3kg';
const BY = { '효돈농협': [P3, P4, P8], '대성(시온)': [HG] };
const SEOUL = '서울특별시 강남구 가짜로 1', JEJU = '제주특별자치도 제주시 가짜로 2';
let seq = 0;
const cash = (opt, qty, addr, bang) => { const i = seq++; return { no: i + 2, bang: !!bang, qty, cells: [bang ? '아꼼 드림!' : '김가짜 드림', '010-0000-1000', '', '받는' + i, opt, String(qty), '010-0000-2' + String(i).padStart(3, '0'), '', addr, '', bang ? '' : '010-9999-0' + String(i).padStart(3, '0'), '', ''] }; };
const prog = (opt, qty, addr, memo) => { const i = seq++; const v = x => ({ v: x, t: typeof x === 'number' ? 'n' : 's', s: {} }); return { key: 'k' + i, cells: [v('보내는' + i), v('010-1111-0' + String(i).padStart(3, '0')), v(''), v('받는' + i), v(opt), v(qty), v('010-3333-0' + String(i).padStart(3, '0')), v(''), v(addr), v(memo || ''), v('')] }; };
const data = () => { seq = 0; return {
    program: [prog(P4, 1, SEOUL), prog(P4, 3, SEOUL), prog(P4, 1, JEJU), prog(P4 + ' 2S사이즈로!', 1, SEOUL), prog(P4, 2, SEOUL), prog(P8, 1, SEOUL), prog(P8, 1, SEOUL, '문 앞'), prog(P3, 1, SEOUL), prog(HG, 1, SEOUL), prog(P4 + ' -동봉물 현대해상', 1, SEOUL), prog(P4, 1, SEOUL), prog('모르는 품목', 1, SEOUL)],
    cash: [cash(P4, 1, SEOUL, true), cash(P8, 2, SEOUL, false), cash(P4, 1, JEJU, true)],
}; };
const build = (c, ex) => { const d = data(); const a = { program: d.program, cash: d.cash, byPartner: BY, picks: {}, defaultMemo: c.DEFAULT_MEMO }; if (ex !== undefined) a.except = ex; return c.buildRows(a); };
const boxes = p => p.rows.reduce((s, r) => s + (Number(r.cells[5].v) || 0), 0);
const opts = p => p.rows.map(r => r.cells[4].v + '|' + r.cells[5].v + '|' + (r.jeju ? 'J' : '') + '|' + r.src);

console.log('① 안 쓰면 종전과 같음');
const headArg = () => { const d = data(); return { program: d.program, cash: d.cash, byPartner: BY, picks: {}, defaultMemo: headCore.DEFAULT_MEMO }; };
const H0 = headCore.buildRows(headArg());
const bytesOf = (c, out) => out.partners.map(p => { const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, c.sheetOf(XLSX, p), 'Sheet1'); XLSX.utils.book_append_sheet(wb, c.qtySheetOf(XLSX, p, () => null), '수량'); return Buffer.from(XLSX.write(wb, { type: 'buffer', bookType: 'xlsx', compression: false })).toString('base64'); });
const sameBytes = ex => { for (let k = 0; k < 4; k++) { if (eq(bytesOf(core, build(core, ex)), bytesOf(headCore, headCore.buildRows(headArg())))) return true; } return false; };   // 파일에 만든 시각(초)이 들어가 초가 넘어가는 순간만 다름 → 바로 이어 만든 두 파일을 견줌(몇 번 다시)
const NOOP = [['인자 없음', undefined], ['null', null], ['빈 객체', {}], ['거래처만', { '효돈농협': {} }], ['items 빈', { '효돈농협': { label: '안성', items: {} } }], ['전부 0', { '효돈농협': { label: '안성', items: { [P4]: 0, [P8]: 0 } } }], ['빈칸·글자', { '효돈농협': { label: '안성', items: { [P4]: '', [P8]: 'abc', [P3]: null } } }], ['음수', { '효돈농협': { label: '안성', items: { [P4]: -5 } } }], ['다른 거래처 이름', { '없는거래처': { label: '안성', items: { [P4]: 10 } } }]];
for (const [t, ex] of NOOP) { const j = JSON.stringify(build(core, ex)) === JSON.stringify(headCore.buildRows(headArg())), b = sameBytes(ex);   /* 둘 다 그 자리에서 새로 만들어 견줌(엑셀 쓰기가 두 core 의 공용 서식 객체를 같은 꼴로 건드림) */ ok(j && b, `${t} = HEAD 와 결과 JSON·파일 바이트 같음`, { json: j, bytes: b }); }
ok(H0.partners.length === 2 && H0.unknown.length === 1, '가짜 자료 = 거래처 2곳 + 모르는 품목 1(분기 열림)', { n: H0.partners.length, u: H0.unknown });
const bytes = out => bytesOf(core, out);

console.log('② 가르기');
const EX = (items, more) => ({ '효돈농협': Object.assign({ label: '안성', items }, more || {}) });
const hy0 = H0.partners.find(p => p.name === '효돈농협'), ds0 = H0.partners.find(p => p.name === '대성(시온)');
{
    const o = build(core, EX({ [P4]: 1200, [P8]: 400 })), keep = o.partners.find(p => p.name === '효돈농협'), ex = o.partners.find(p => p.name === '효돈농협 안성'), ds = o.partners.find(p => p.name === '대성(시온)');
    ok(!!keep && !!ex && ex.short === '효돈 안성' && ex.except && ex.except.of === '효돈농협' && ex.except.label === '안성', '넣은 수 > 주문 = 대상 전부 예외 · 묶음 이름 「효돈농협 안성」·짧은 이름 「효돈 안성」', o.partners.map(p => p.name));
    ok(eq(ds, ds0), '다른 거래처(대성) 묶음 = 그대로');
    ok(boxes(keep) + boxes(ex) === boxes(hy0) && keep.rows.length + ex.rows.length === hy0.rows.length && keep.total + ex.total === hy0.total, '줄 수·박스 합 보존', [boxes(keep), boxes(ex), boxes(hy0)]);
    ok(ex.rows.every(r => !r.jeju) && keep.rows.filter(r => r.jeju).length === 2, '제주도내 줄 2개 = 효돈에 남음');
    ok(ex.rows.every(r => !/동봉물|사이즈로!/.test(r.cells[4].v)) && keep.rows.some(r => /동봉물/.test(r.cells[4].v)) && keep.rows.some(r => /2S사이즈로!/.test(r.cells[4].v)), '동봉물·사이즈 꼬리 줄 = 효돈에 남음');
    ok(ex.rows.every(r => [P4, P8].includes(r.cells[4].v)) && keep.rows.some(r => r.cells[4].v === P3), '예외 품목 아닌 줄(3kg) = 남음');
    ok(ex.rows.filter(r => r.src === 'cash').length === 2 && ex.rows.some(r => r.src === 'cash' && /!$/.test(r.cells[0].v)) && ex.rows.some(r => r.src === 'cash' && !/!$/.test(r.cells[0].v)), '현금 줄(「!」)·입력삭제 주소 줄도 대상');
    const it = o.except[0].items; ok(o.except.length === 1 && o.except[0].partner === '효돈농협' && eq(it, [{ name: P4, want: 1200, got: 8, over: 0 }, { name: P8, want: 400, got: 4, over: 0 }]), '실적 = 4kg 8 · 8kg 4(넣은 수 1200·400)', it);
    ok(eq(ex.qty.map(q => [q.name, q.qty]), [[P4, 8], [P8, 4]]) && ex.total === 12 && !keep.qty.some(q => q.name === P8), '수량 표 = 묶음마다 다시 셈(남은 쪽에 8kg 줄 없음)', [ex.qty, keep.qty]);
    ok(eq(build(core, EX({ [P4]: 1200, [P8]: 400 })), o), '같은 입력 두 번 = 같은 결과');
    const b = bytes(o); ok(b.length === 3 && new Set(b).size === 3, '양식 파일 3개(대성·효돈·효돈 안성)');
}
{
    // 4kg 대상 줄(정렬 순) = 현금 1 · 1 · 3 · 2 · 1 → 넣은 수 3: 현금1 + 1 = 2 · 3박스 줄은 남은 1 이라 건너뜀 · 2박스 줄도 건너뜀 · 마지막 1 = 3
    const o = build(core, EX({ [P4]: 3 })), ex = o.partners.find(p => p.name === '효돈농협 안성'), keep = o.partners.find(p => p.name === '효돈농협');
    ok(o.except[0].items[0].got === 3 && eq(ex.rows.map(r => r.cells[5].v), [1, 1, 1]), '넣은 수 3 = 1박스 줄 3개(3박스·2박스 줄은 통째로 건너뜀)', [o.except[0].items, opts(ex)]);
    ok(keep.rows.some(r => r.cells[4].v === P4 && r.cells[5].v === 3) && keep.rows.some(r => r.cells[4].v === P4 && r.cells[5].v === 2), '3박스 줄·2박스 줄 = 쪼개지 않고 효돈에');
    ok(!o.partners.some(p => p.name === '효돈농협 안성' && p.rows.some(r => r.cells[4].v === P8)), '안 넣은 품목(8kg) = 안 빠짐');
    const o2 = build(core, EX({ [P4]: 4 })); ok(o2.except[0].items[0].got === 4, '넣은 수 4 = 1 + 1 + (3 건너뜀) + 2', o2.except[0].items);
    const o5 = build(core, EX({ [P4]: 5 })); ok(o5.except[0].items[0].got === 5 && eq(o5.partners.find(p => p.name === '효돈농협 안성').rows.map(r => r.cells[5].v), [1, 1, 3]), '넣은 수 5 = 1 + 1 + 3(딱 맞음)', o5.except[0].items);
    const o8 = build(core, EX({ [P4]: 8 })); ok(o8.except[0].items[0].got === 8, '넣은 수 8 = 대상 전부(딱 맞음)');
    const o1 = build(core, EX({ [P4]: 2.9 })); ok(o1.except[0].items[0].want === 2 && o1.except[0].items[0].got === 2, '소수 = 내림');
}
{
    const o = build(core, EX({ [P4]: 1200 }, { sizeOk: true })), ex = o.partners.find(p => p.name === '효돈농협 안성');
    ok(o.except[0].items[0].got === 9 && ex.rows.some(r => /2S사이즈로!$/.test(r.cells[4].v)) && !ex.rows.some(r => /동봉물/.test(r.cells[4].v) || r.jeju), 'sizeOk 켜면 사이즈 꼬리 줄도 예외(꼬리 글 그대로) · 동봉물·제주는 여전히 남음', o.except[0].items);
    const lab = build(core, EX({ [P4]: 1 }, { label: '' })); ok(lab.partners.some(p => p.name === '효돈농협 예외'), '라벨 빈칸 = 「예외」');
    const all = (() => { seq = 0; return core.buildRows({ program: [prog(P4, 1, SEOUL), prog(P4, 2, SEOUL)], cash: [], byPartner: BY, picks: {}, defaultMemo: core.DEFAULT_MEMO, except: EX({ [P4]: 10 }) }); })();
    ok(all.partners.length === 1 && all.partners[0].name === '효돈농협 안성' && all.partners[0].total === 3, '전부 예외면 남은 쪽 묶음은 안 생김(빈 파일 없음)', all.partners.map(p => p.name));
    const none = (() => { seq = 0; return core.buildRows({ program: [prog(P3, 1, SEOUL)], cash: [], byPartner: BY, picks: {}, defaultMemo: core.DEFAULT_MEMO, except: EX({ [P4]: 10 }) }); })();
    ok(none.partners.length === 1 && none.partners[0].name === '효돈농협' && none.except[0].items[0].got === 0, '대상 줄 0 = 예외 묶음 안 생김 · 실적 0');
    const set = (() => { seq = 0; return core.buildRows({ program: [prog(P4 + ' S사이즈로!', 1, SEOUL), prog(P4, 1, SEOUL)], cash: [], byPartner: { '효돈농협': new Set([P4]) }, picks: {}, defaultMemo: core.DEFAULT_MEMO, except: EX({ [P4]: 10 }) }); })();
    ok(set.except[0].items[0].got === 1, '단가표가 Set 이어도 같음');
}

console.log('②-1 수가 모자라 택배로 남는 박스(over) · 이월 잔여');
{
    // 4kg 대상 줄(정렬 순) = 현금 1 · 1 · 3 · 2 · 1 = 8박스
    const o3 = build(core, EX({ [P4]: 3 })).except[0].items[0], o5 = build(core, EX({ [P4]: 5 })).except[0].items[0], o8 = build(core, EX({ [P4]: 8 })).except[0].items[0], o99 = build(core, EX({ [P4]: 99 })).except[0].items[0];
    ok(eq([o3.got, o3.over], [3, 5]) && eq([o5.got, o5.over], [5, 3]) && eq([o8.got, o8.over], [8, 0]) && eq([o99.got, o99.over], [8, 0]), '넣은 수 3 → 나감 3·택배로 5 / 5 → 5·3 / 8 → 8·0 / 99 → 8·0(주문이 적으면 남는 박스 0)', [o3, o5, o8, o99]);
    ok(o3.got + o3.over === 8 && o5.got + o5.over === 8, '나감 + 택배로 남음 = 보낼 수 있던 줄 전부(제주·사이즈·동봉물 줄은 여기 안 셈)');
    const IA = require(path.join(ROOT, 'invoice-auto.js')), P = '효돈농협';
    const row = (d, items, partner) => ({ ship_date: d, partner: partner || P, items });
    // 3일 이어 돌리기: 1일 올림 1200·나감 300 → 잔여 900 / 2일 올림 0·나감 400 → 잔여 500 / 3일 올림 100·주문 700 → 나감 600·잔여 0·100 은 효돈
    const D1 = row('2026-12-09', [{ name: P4, add: 1200, carry: 0, want: 1200, got: 300 }]), D2 = row('2026-12-10', [{ name: P4, add: 0, carry: 900, want: 900, got: 400 }]);
    const c1 = IA.exCarry([], '2026-12-09'), c2 = IA.exCarry([D1], '2026-12-10'), c3 = IA.exCarry([D1, D2], '2026-12-11');
    ok(eq(c1, {}) && eq(c2, { [P]: { [P4]: 900 } }) && eq(c3, { [P]: { [P4]: 500 } }), '이월: 1일 전 0 → 2일 전 900 → 3일 전 500', [c1, c2, c3]);
    seq = 0; const many = []; for (let i = 0; i < 700; i++) many.push(prog(P4, 1, SEOUL));
    const d3 = core.buildRows({ program: many, cash: [], byPartner: BY, picks: {}, defaultMemo: core.DEFAULT_MEMO, except: EX({ [P4]: c3[P][P4] + 100 }) }), i3 = d3.except[0].items[0];
    ok(i3.want === 600 && i3.got === 600 && i3.over === 100 && d3.partners.find(p => p.name === '효돈농협').total === 100 && d3.partners.find(p => p.name === '효돈농협 안성').total === 600, '3일: 이월 500 + 오늘 100 = 600 · 주문 700 → 안성 600 · 잔여 0 · 100 은 효돈 택배', i3);
    const D3 = row('2026-12-11', [{ name: P4, add: 100, carry: 500, want: 600, got: 600, over: 100 }]);
    ok(eq(IA.exCarry([D1, D2, D3], '2026-12-12'), {}), '4일 전 이월 = 0(잔여 0 인 품목은 안 나옴)');
    ok(eq(IA.exCarry([D1, D2, D3], '2026-12-11'), { [P]: { [P4]: 500 } }) && eq(IA.exCarry([D3, D2, D1], '2026-12-11'), { [P]: { [P4]: 500 } }), '같은 날 다시 만들기 = 그날 줄은 안 셈 → 이월 그대로 500 · 줄 순서와 무관');
    const D1b = row('2026-12-09', [{ name: P4, add: 1000, carry: 0, want: 1000, got: 300 }]);
    ok(eq(IA.exCarry([D1b, D2], '2026-12-11'), { [P]: { [P4]: 300 } }) && eq(IA.exCarry([D1b, D2], '2026-12-10'), { [P]: { [P4]: 700 } }), '지난 날(1일)을 올림 1000 으로 다시 만들면 뒤 날짜 이월이 다음 읽기에서 따라 바뀜(2일 전 700 · 3일 전 300)');
    ok(eq(IA.exCarry([row('2026-12-09', [{ name: P4, add: 50, carry: 0, want: 50, got: 20, over: 0 }])], '2026-12-10'), { [P]: { [P4]: 30 } }), '제주·사이즈·동봉물로 못 나가 주문이 덜 빠진 날 = 잔여가 남음(50 올림 · 20 나감 → 30)');
    ok(eq(IA.exCarry([row('2026-12-09', [{ name: P4, add: 40, carry: 10, want: 50, got: 0, off: true }]), row('2026-12-08', [{ name: P4, add: 10, carry: 0, want: 10, got: 0 }])], '2026-12-10'), { [P]: { [P4]: 50 } }), '「오늘은 안 보냄」 날 = 올린 수는 더해지고 나간 것 0 → 이월 10 + 40 = 50');
    ok(eq(IA.exCarry([row('2026-12-09', [{ name: P4, want: 30, got: 10 }])], '2026-12-10'), { [P]: { [P4]: 20 } }), '옛 꼴 줄(add 없음) = want 를 올린 수로 봄');
    ok(eq(IA.exCarry([row('2026-12-09', [{ name: P4, add: 5, got: 9 }, { name: P8, add: 7, got: 2 }]), row('2026-12-09', [{ name: P4, add: 3, got: 0 }], '대성(시온)')], '2026-12-10'), { [P]: { [P8]: 5 }, '대성(시온)': { [P4]: 3 } }), '나간 수가 더 많게 적힌 품목 = 0 으로(음수 없음) · 거래처·품목별 따로');
    ok(eq(IA.exCarry(null, '2026-12-10'), {}) && eq(IA.exCarry([{ ship_date: '2026-12-09', partner: P, items: 'x' }, null], '2026-12-10'), {}), '빈 값·깨진 줄 = 이월 없음(오류 없음)');
    const sw = core.buildRows({ program: (() => { seq = 0; return [prog(P3, 2, SEOUL), prog(P4, 1, SEOUL)]; })(), cash: [], byPartner: BY, picks: {}, defaultMemo: core.DEFAULT_MEMO, swap: [{ partner: P, from: P3, to: P4 }], except: EX({ [P4]: 2 }) }).except[0].items[0];
    ok(sw.got === 2 && sw.over === 1, '3kg → 4kg 로 바뀐 줄도 같은 재고에서 나감(2박스 줄 나감 · 1박스 줄은 택배로)', sw);
}

console.log('②-3 예외로 간 주문 열쇠 · 자동 송장 건너뛰기');
{
    const IA = require(path.join(ROOT, 'invoice-auto.js'));
    const o = build(core, EX({ [P4]: 1200, [P8]: 400 })), x = o.except[0], exP = o.partners.find(p => p.name === '효돈농협 안성');
    // 가짜 자료의 program 줄 열쇠 = k0,k1,… · 4kg 일반 줄 = k0(1)·k1(3)·k4(2)·k10(1) · 8kg = k5·k6 · 제주 k2 · 사이즈 k3 · 동봉물 k9 · 현금 줄은 열쇠 없음
    ok(eq([...x.keys].sort(), ['k0', 'k1', 'k10', 'k4', 'k5', 'k6'].sort()), '예외로 간 주문 열쇠 = 그 주문 줄만(제주·사이즈·동봉물·다른 품목·현금 줄 열쇠 없음)', x.keys);
    ok(!JSON.stringify(exP.rows).includes('"key"') && !JSON.stringify(o.partners).includes('"key"'), '열쇠는 묶음 줄(양식 재료)에는 안 실림 = 양식·수량표 JSON 그대로');
    ok(eq(build(core, EX({ [P4]: 3 })).except[0].keys, ['k0', 'k10']), '넣은 수 3 = 현금 1 + k0 + k10 → 주문 열쇠는 k0·k10 만');
    // 박스별로 나뉜 한 주문(열쇠 꼬리 \u0001b…)의 일부만 예외로 가면 그 주문은 열쇠에서 뺌
    seq = 0; const a = prog(P4, 1, SEOUL), b = prog(P4, 5, SEOUL), c = prog(P4, 1, SEOUL); b.key = a.key + '\u0001b1'; c.key = 'solo';
    const part = core.buildRows({ program: [a, b, c], cash: [], byPartner: BY, picks: {}, defaultMemo: core.DEFAULT_MEMO, except: EX({ [P4]: 2 }) }).except[0];
    ok(part.items[0].got === 2 && eq(part.keys, ['solo']), '같은 주문의 줄이 하나라도 택배에 남으면(1박스 줄만 예외 · 5박스 줄은 남음) 그 주문은 열쇠에서 빠짐 · 전부 간 주문만', part);
    const whole = core.buildRows({ program: [a, b, c], cash: [], byPartner: BY, picks: {}, defaultMemo: core.DEFAULT_MEMO, except: EX({ [P4]: 99 }) }).except[0];
    ok(eq([...whole.keys].sort(), [a.key, 'solo'].sort()), '나뉜 줄이 전부 예외로 가면 그 주문 열쇠 하나로(꼬리 뗌)', whole.keys);
    const orders = [{ channel: 'naver', order_key: 'N1' }, { channel: 'naver', order_key: 'N2' }, { channel: 'coupang', order_key: 'B1|V1' }, { channel: 'cafe24', order_key: 'O1|I1' }];
    ok(IA.skipExcept(orders, []) === orders && IA.skipExcept(orders, new Set()) === orders && IA.skipExcept(orders, null) === orders, '그날 예외 열쇠가 없으면 주문 목록 그대로(같은 객체 = 종전 길)');
    ok(eq(IA.skipExcept(orders, ['naver:N2', 'coupang:B1|V1', 'naver:없는것']).map(o2 => o2.order_key), ['N1', 'O1|I1']) && orders.length === 4, '열쇠에 든 주문만 짝 대상에서 빠짐(채널까지 같아야) · 받은 배열은 안 고침');
    const src = fs.readFileSync(path.join(ROOT, 'invoice-auto.js'), 'utf8');
    ok(/const ordersM = skipExcept\(orders, exSkip\), exSkipped = orders\.length - ordersM\.length;/.test(src) && /matchShipments\(\{ ships, orders: ordersM,/.test(src) && /const card = buildCard\(m, ordersM\);/.test(src) && /\.\.\.\(exSkipped \? \{ ship_except: exSkipped \} : \{\}\)/.test(src), '짝 맞추기 라우트 = 뺀 목록으로 짝·카드(운송장 없는 주문 수에도 안 셈) · 요약에 ship_except 는 뺀 주문이 있을 때만');
    const fo = fs.readFileSync(path.join(ROOT, 'public/final-order.js'), 'utf8');
    ok(/keys: P\.off \? \[\] : \(P\.keys \|\| \[\]\)/.test(fo) && /택배예외 \$\{Number\(s\.ship_except\)\}건/.test(fo), '최종발주 저장 요청에 keys(안 보내는 날 = 빈 목록) · 자동 송장 판에 「택배예외 n건 = 직접 발송처리」 줄');
}

console.log('②-4 중간발주 안성 가름(화면 ao-desk qtyBuild 실코드 · 창구 qty-image)');
{
    const vm = require('vm'), IA = require(path.join(ROOT, 'invoice-auto.js'));
    const cutQ = src => { const a = src.indexOf('    const QTY_PH = new Set('), b = src.indexOf('    function qtyOpen() {'); const qs = src.match(/^    const QTY_SIZE = .*$/m); if (a < 0 || b < a || !qs) throw new Error('ao-desk 구간 못 찾음'); return qs[0] + '\n' + src.slice(a, b); };
    const MATCH = { 't4': P4, 't8': P8, 't3': P3, 'hg': HG };
    const HY = '효돈농협', BYS = { [HY]: new Set([P3, P4, P8]), '대성(시온)': new Set([HG]) };
    const nvRow = (i, opt, q, addr) => ({ 구매자연락처: '0101234' + String(1000 + i), 옵션정보: opt, 배송메세지: '', 수량: String(q), 수취인명: '김손님', 통합배송지: addr || SEOUL, _pid: 'P' + i });
    // 주문: 4kg 1·1·3·2 + 제주 1 · 8kg 1·1 · 3kg 1 · 황금향 1 / 현금 줄: 4kg S사이즈 2(「!」)
    const ordersQ = [nvRow(1, 't4', 1), nvRow(2, 't4', 1), nvRow(3, 't4', 3), nvRow(4, 't4', 2), nvRow(5, 't4', 1, JEJU), nvRow(6, 't8', 1), nvRow(7, 't8', 1), nvRow(8, 't3', 1), nvRow(9, 'hg', 1)];
    const runQ = (src, c, ex) => { const ctx = { window: { FinalOrderCore: c }, console, document: { getElementById: () => null }, QTY: { src: { nv: { ok: true, rows: ordersQ }, cp: { ok: true, rows: [] }, cf: { ok: true, rows: [] } }, om: { ok: true, date: '2026-12-09', lines: [], cash_aoa: [c.HEADERS.slice(), ['! 아꼼', '01099990000', '', '받는분', P4 + ' S사이즈로!', '2', '010-1111-2222', '', SEOUL, '', '01099990000', '', '']] }, cash: null, swap: null, ex }, addSizeSuffix: o => o, matchProduct: o => MATCH[o] || ('[미매칭] ' + o), qtyCategory: () => 'c', aoItemPartner: n => { for (const [p, a] of Object.entries(BYS)) if (a.has(n)) return p; return null; }, aoInvoicePricingByPartner: BYS, api: () => Promise.resolve({ ok: true }), esc: x => String(x), nfmt: x => String(x) }; vm.createContext(ctx); vm.runInContext(cutQ(src) + '\n;globalThis.__r = qtyBuild();', ctx); return { base: ctx.QTY.base, stat: ctx.QTY.exStat || null, names: ctx.QTY.exNames ? [...ctx.QTY.exNames] : null }; };
    const NEW = fs.readFileSync(path.join(ROOT, 'public/ao-desk.js'), 'utf8'), OLD = cp.execSync('git show eb6793c~1:public/ao-desk.js', { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 << 20 });
    const CFG = { [HY]: { label: '안성', names: [P4, P8], sizeOk: false } }, mkEx = (want, carry, on) => ({ cfg: CFG, date: '2026-12-09', carry: carry || {}, want: want || {}, touched: {}, on: { [HY]: on !== false }, chk: { [HY]: on !== false }, chkTouched: {}, app: Object.fromEntries(Object.keys(want || {}).map(k => [k, Math.max(0, parseInt(String(want[k]).replace(/[^0-9]/g, ''), 10) || 0)])) });   // on 기본 true = 화면에서 체크 + [확인]으로 켠 상태(app = 반영된 예정 수)
    const k4 = HY + '\n' + P4, k8 = HY + '\n' + P8, q = (r, p, n) => ((r.base.items || []).find(x => x.partner === p && x.name === n) || {}).qty || 0, tot = (r, p) => (r.base.items || []).filter(x => x.partner === p).reduce((s, x) => s + x.qty, 0);
    const base0 = runQ(OLD, headCore, undefined), none = runQ(NEW, core, null), zero = runQ(NEW, core, mkEx({}, {})), zero2 = runQ(NEW, core, mkEx({ [k4]: '', [k8]: '0' }, { [HY]: {} }));
    ok(eq(none.base, base0.base) && none.stat === null, '예외 재료 없음(예외 단가 없는 주·옛 서버) = 종전 ao-desk 와 같은 표');
    { const off = runQ(NEW, core, mkEx({ [k4]: '584', [k8]: '888' }, { [HY]: { [P4]: 300, [P8]: 400 } }, false)), typed = (() => { const x = mkEx({ [k4]: '584', [k8]: '888' }, {}, true); x.app = {}; return runQ(NEW, core, x); })();
      ok(eq(off.base, base0.base), '🔴 꺼진 날(체크 + [확인] 안 함) = 칸에 584·888 이 있고 이월 잔여가 있어도 종전 ao-desk 와 같은 표(안성 표 없음)');
      ok(eq(typed.base, base0.base), '켠 날이어도 [확인] 전의 친 글자(x.want)는 가름에 안 씀(반영된 수 x.app 만) = 이월 0 이면 표 그대로'); }
    ok(eq(zero.base, base0.base) && eq(zero2.base, base0.base) && zero.names.length === 0, '예외 단가 있음 + 이월 0 + 예정 0·빈칸 = 종전과 같은 표(안성 표 없음)', zero.base.items);
    const a1 = runQ(NEW, core, mkEx({ [k4]: '1200', [k8]: '400' }, {}));
    ok(q(a1, HY + ' 안성', P4) === 7 && q(a1, HY + ' 안성', P8) === 2 && q(a1, HY, P4) === 1 && q(a1, HY, P4 + ' S사이즈로!') === 2 && q(a1, HY, P8) === 0 && q(a1, HY, P3) === 1 && tot(a1, '대성(시온)') === 1, '예정 1200·400 = 「효돈농협 안성」 표 4kg 7 · 8kg 2 / 「효돈농협」 표에 제주 1 · 사이즈 지정 현금 2 · 3kg 1 남음 · 대성 그대로', a1.base.items);
    ok(tot(a1, HY) + tot(a1, HY + ' 안성') === tot(base0, HY) && eq(a1.names, [HY + ' 안성']) && eq(a1.base.urows, base0.base.urows), '두 표 합 = 원래 효돈 표 합 · 미매칭 그대로');
    const s4 = a1.stat.find(x => x.name === P4); ok(s4.add === 1200 && s4.carry === 0 && s4.want === 1200 && s4.got === 7 && s4.over === 0, '칸 옆 숫자 재료 = 예정 1200 · 이월 0 · 나감 7 · 택배로 0', s4);
    const a2 = runQ(NEW, core, mkEx({ [k4]: '1' }, { [HY]: { [P4]: 2, [P8]: 1 } })), t4 = a2.stat.find(x => x.name === P4), t8 = a2.stat.find(x => x.name === P8);
    ok(t4.want === 3 && t4.got === 2 && t4.over === 5 && t8.want === 1 && t8.got === 1 && t8.over === 1 && q(a2, HY + ' 안성', P4) === 2 && q(a2, HY, P4) === 6, '이월 2 + 예정 1 = 3: 1박스 줄 둘이 나가고 3박스·2박스 줄은 남은 1 로는 못 나감(줄 안 쪼갬) → 나감 2 · 택배로 5 / 8kg 이월 1 = 나감 1 · 택배로 1', [t4, t8]);
    const a3 = runQ(NEW, core, mkEx({}, { [HY]: { [P4]: 500 } }));
    ok(q(a3, HY + ' 안성', P4) === 7 && a3.stat.find(x => x.name === P4).add === 0 && a3.stat.find(x => x.name === P4).carry === 500, '예정이 없어도 이월 잔여만으로 가름(이월 500 → 나감 7)');
    ok(eq(runQ(NEW, core, mkEx({ [k4]: '1200', [k8]: '400' }, {})), a1), '같은 입력 두 번 = 같은 표');
    const ord = r => r.base.items.filter(x => x.partner === HY || x.partner === '대성(시온)').map(x => x.name), gone = new Set(base0.base.items.map(x => x.name).filter(n => !a1.base.items.some(x => x.partner !== HY + ' 안성' && x.name === n)));
    ok(eq(ord(a1), ord(base0).filter(n => !gone.has(n))) && eq(ord(a2), ord(base0)) && eq([...gone], [P8]), '안성이 켜져도 원래 표의 줄 순서 = 종전과 같음(전부 안성으로 간 품목 줄만 빠짐 · 남는 줄은 처음 나온 자리 그대로)', [ord(a1), ord(base0)]);
    // 창구 qty-image(묶음을 1박스 줄로 풀어 가름 · 주소 없음)
    const QI = require(path.join(ROOT, 'scripts/desk/qty-image.js')), pOf = n => { const b = String(n).replace(/\s+(2S|S|M)사이즈로!$/, ''); return Object.keys(BYS).find(p => BYS[p].has(b)) || null; };
    const mapOf = () => new Map([[P4, 8], [P4 + ' S사이즈로!', 2], [P8, 2], [P3, 1], [HG, 1]]);
    const SSv = require(path.join(ROOT, 'shipping-schedule.js')), K = (iso, h) => new Date(Date.parse(iso + 'T00:00:00Z') + h * 3600e3), noHol = new Set();
    const calc = (set, kst) => { const realToday = kst.toISOString().slice(0, 10), isShip = iso => SSv.isShipDay(new Date(iso + 'T00:00:00Z'), set), addD = (iso, n) => new Date(Date.parse(iso + 'T00:00:00Z') + n * 86400e3).toISOString().slice(0, 10); const shipDays = []; for (let i = 0, d = realToday; i < 21 && shipDays.length < 7; i++, d = addD(d, 1)) if (isShip(d)) shipDays.push(d); return (isShip(realToday) && kst.getUTCHours() < 12) ? realToday : (shipDays.find(x => x > realToday) || realToday); };   // server.js shipCal 과 같은 식
    const srvSrc = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
    ok(/suggested: \(isShip\(realToday\) && kst\.getUTCHours\(\) < 12\) \? realToday : \(shipDays\.find\(x => x > realToday\) \|\| realToday\)/.test(srvSrc), '서버 달력 식(shipCal)이 그대로임(창구 도구가 같은 식을 씀)');
    const cases = [['2026-12-08', 9, noHol], ['2026-12-08', 15, noHol], ['2026-12-11', 15, noHol], ['2026-12-12', 9, noHol], ['2026-12-08', 15, new Set(['2026-12-09'])], ['2026-12-08', 9, new Set(['2026-12-08'])]];
    ok(cases.every(([d, h, set]) => QI.nextShipFrom(SSv, set, K(d, h)) === calc(set, K(d, h))) && QI.nextShipFrom(SSv, noHol, K('2026-12-08', 9)) === '2026-12-08' && QI.nextShipFrom(SSv, noHol, K('2026-12-08', 15)) > '2026-12-08' && QI.nextShipFrom(SSv, new Set(['2026-12-09']), K('2026-12-08', 15)) > '2026-12-09', '창구 길 다음 발송일 = 서버 달력과 같은 값(정오 전 = 오늘 · 정오 뒤 = 다음 발송일 · 발송휴무일은 건너뜀) 6가지', cases.map(([d, h, set]) => QI.nextShipFrom(SSv, set, K(d, h))));
    const qsrc = fs.readFileSync(path.join(ROOT, 'scripts/desk/qty-image.js'), 'utf8');
    ok(/try \{ exOut = splitExceptMap\(map, exCtx, partnerOf, byPartner\); \} catch \(e\) \{ map\.clear\(\); snap\.forEach/.test(qsrc) && /const exCtx = await loadExcept\(pool, byPartner\)\.catch\(\(\) => null\);/.test(qsrc), '창구 길: 가름 재료 읽기·가름이 실패해도 종전 표로(전체가 멈추지 않음)');
    const m0 = mapOf(), o0 = QI.splitExceptMap(m0, null, pOf, BYS); ok(eq([...m0], [...mapOf()]) && o0.list.length === 0 && o0.lines.length === 0, '창구 길: 예외 재료 없음 = 표 그대로');
    const exQ = (w4, w8) => ({ FC: core, cfg: { [HY]: { label: '안성', names: [P4, P8] } }, date: '2026-12-09', sizeOk: false, want: { [HY]: { [P4]: w4, [P8]: w8 } } });
    const mz = mapOf(), oz = QI.splitExceptMap(mz, exQ({ add: 0, carry: 0 }, { add: 0, carry: 0 }), pOf, BYS); ok(eq([...mz], [...mapOf()]) && oz.list.length === 0, '창구 길: 이월 0 + 예정 0 = 표 그대로');
    const m1 = mapOf(), o1 = QI.splitExceptMap(m1, exQ({ add: 5, carry: 1 }, { add: 0, carry: 400 }), pOf, BYS), e1 = o1.list[0];
    ok(e1.title === HY + ' 안성' && e1.map.get(P4) === 6 && e1.map.get(P8) === 2 && m1.get(P4) === 2 && m1.get(P8) === 0 && m1.get(P4 + ' S사이즈로!') === 2 && m1.get(P3) === 1 && m1.get(HG) === 1, '창구 길: 이월 1 + 예정 5 = 4kg 6박스 안성 · 2박스는 효돈 / 8kg 이월 400 = 2박스 전부 안성 · 사이즈 지정·다른 품목 그대로', [[...e1.map], [...m1]]);
    ok(/예정 · 최종발주 때 확정/.test(e1.note) && /이월 1 \+ 예정 5 = 6/.test(e1.note) && /2박스는 효돈농협 택배로/.test(e1.note) && o1.lines.length === 1 && /제주도내는 최종발주에서 효돈농협으로 빠져요/.test(o1.lines[0]), '창구 길: 표 아래 글 = 「예정 · 최종발주 때 확정」·셈·「제주도내는 최종발주에서 효돈으로 빠져요」', [e1.note, o1.lines]);
    // 예정 수는 이월·실적에 안 섞임
    const P = HY, D1 = { ship_date: '2026-12-09', partner: P, items: [], plan: { [P4]: 1200 } }, D0 = { ship_date: '2026-12-08', partner: P, items: [{ name: P4, add: 100, got: 30 }], plan: { [P4]: 999 } };
    ok(eq(IA.exCarry([D1], '2026-12-10'), {}) && eq(IA.exCarry([D0, D1], '2026-12-10'), { [P]: { [P4]: 70 } }), '예정 수(plan)만 있는 줄은 이월에 0 · 실적 줄의 plan 값도 이월에 안 섞임(올린 수 100 − 나감 30 = 70)');
    const src = fs.readFileSync(path.join(ROOT, 'invoice-auto.js'), 'utf8');
    ok(/ON CONFLICT \(ship_date, partner\) DO UPDATE SET plan = EXCLUDED\.plan`/.test(src) && /ON CONFLICT \(ship_date, partner\) DO UPDATE SET label = EXCLUDED\.label, items = EXCLUDED\.items, keys = EXCLUDED\.keys, updated_at = now\(\), updated_by = EXCLUDED\.updated_by`/.test(src), '예정 저장은 plan 칸만 고침(items·keys 무접촉) · 최종발주 저장은 plan 을 안 건드림');
}

console.log('②-2 조공 발주서 양식(16칸)');
{
    const JH = ['출하농협', '송장번호', '택배사', '주문자명', '주문자연락처', '주문자주소', '수취인명', '수취인연락처', '수취인주소', '상품명(수집)', '수량', '배송메세지', '쇼핑몰명', '주문금액', '주문번호(사방넷)', '주문번호(쇼핑몰)'];
    ok(eq(core.JOGONG_HEADERS, JH), '머리 16칸 글자·순서');
    const sample = path.join(os.homedir(), '.akkome/wip-1383/양식/발주서 양식.xlsx');
    if (fs.existsSync(sample)) { const wb = XLSX.readFile(sample), h = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: '' })[0]; ok(eq(h, core.JOGONG_HEADERS), '머리 글자 = 조공이 준 양식 사본과 같음', h); } else console.log('  (조공 양식 사본이 이 PC 에 없어 사본 대조는 건너뜀)');
    const plain = build(core, EX({ [P4]: 1200, [P8]: 400 })), jog = build(core, EX({ [P4]: 1200, [P8]: 400 }, { format: 'jogong' })), bad = build(core, EX({ [P4]: 1200 }, { format: '아무거나' }));
    const exP = plain.partners.find(p => p.name === '효돈농협 안성'), exJ = jog.partners.find(p => p.name === '효돈농협 안성');
    ok(!('format' in exP.except) && exJ.except.format === 'jogong' && !('format' in bad.partners.find(p => p.name === '효돈농협 안성').except), 'format 은 jogong 일 때만 묶음에 실림(없음·모르는 값 = 우리 13칸만)');
    ok(eq(Object.assign({}, exJ, { except: exP.except }), exP) && eq(jog.partners.filter(p => p !== exJ), plain.partners.filter(p => p !== exP)) && eq(jog.except, plain.except), 'format 을 줘도 가르는 결과(줄·수량·남은 묶음)는 같음');
    const ws = core.sheetOfJogong(XLSX, exJ), aoa = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '', raw: true }), body = aoa.slice(1);
    ok(eq(aoa[0], JH) && body.length === exJ.rows.length && body.reduce((s, r) => s + r[10], 0) === exJ.total, '줄 수·수량 합 = 13칸 묶음과 같음', [body.length, exJ.rows.length]);
    ok(body.every(r => [0, 1, 2, 12, 13, 14, 15].every(i => r[i] === '')), 'A 출하농협·B 송장번호·C 택배사·M~P = 빈칸');
    ok(body.every((r, i) => { const c = exJ.rows[i].cells, t = k => String(c[k].v == null ? '' : c[k].v).trim(); return r[3] === t(0) && r[4] === t(1) && r[5] === (t(12) || t(2)) && r[6] === t(3) && r[7] === t(6) && r[8] === t(8) && r[9] === t(4) && r[10] === Number(c[5].v) && r[11] === t(9); }), '칸 옮김 = D 보내는사람 · E 연락처 · F 변경주소(없으면 출고지) · G 수취인명 · H 연락처1 · I 배송지 · J 옵션 글 · K 수량 · L 배송메세지(같은 줄 순서)');
    ok(body.every((_, i) => ['D', 'E', 'F', 'G', 'H', 'I', 'J', 'L'].every(col => ws[col + (i + 2)].t === 's') && ws['K' + (i + 2)].t === 'n') && body.every(r => /^010-/.test(r[4]) && /^010-/.test(r[7])), '전화·이름·주소 칸 = 글자형(앞 0·하이픈 그대로) · 수량 칸만 숫자');
    ok(body.some(r => /드림!?$/.test(r[3])) && body.every(r => !/동봉물|사이즈로!/.test(r[9])), '주문자명 = 「○○ 드림」 꼴 그대로 · 상품명 = 옵션 글 그대로');
    const sz = build(core, EX({ [P4]: 1200 }, { format: 'jogong', sizeOk: true })), szJ = XLSX.utils.sheet_to_json(core.sheetOfJogong(XLSX, sz.partners.find(p => p.name === '효돈농협 안성')), { header: 1, defval: '' }).slice(1);
    ok(szJ.some(r => /2S사이즈로!$/.test(r[9])), '사이즈 지정 줄을 보내는 설정이면 상품명에 사이즈 꼬리 그대로');
    const r12 = core.jogongRow([{ v: '가 드림' }, { v: '010-1' }, { v: '출고지 주소' }, { v: '받' }, { v: 'X' }, { v: 2 }, { v: '010-2' }, { v: '010-3' }, { v: '배송지' }, { v: '메모' }, { v: '010-9' }, { v: '' }, { v: '변경 주소' }]);
    ok(r12[5] === '변경 주소' && r12[7] === '010-2' && !r12.includes('010-3') && !r12.includes('010-9') && r12.length === 16, '변경주소가 있으면 그것 · 연락처2·구매자연락처는 안 실음 · 16칸');
}

console.log('③ 임시 길 ship-except-split.js');
const SP = require(path.join(ROOT, 'scripts/ship-except-split.js'));
(async () => {
    const hyRows = hy0.rows.map(r => r.cells.map((c, i) => (i === 5 ? Number(c.v) || 0 : String(c.v == null ? '' : c.v))));
    const p = SP.plan(hyRows, { '4kg(로얄과': 1200, '8kg(중대과': 400 }, { label: '안성' });
    const o = build(core, EX({ [P4]: 1200, [P8]: 400 })), ex = o.partners.find(x => x.name === '효돈농협 안성');
    ok(eq(p.items, o.except[0].items) && eq(p.pick.map(i => hyRows[i][3]), ex.rows.map(r => r.cells[3].v)), 'plan = 화면(core buildRows)과 같은 줄·같은 실적', p.items);
    let e1 = '', e2 = ''; try { SP.plan(hyRows, { 'kg': 1 }); } catch (e) { e1 = e.message; } try { SP.plan(hyRows, { '10kg': 1 }); } catch (e) { e2 = e.message; }
    ok(/걸려요/.test(e1) && /없어요/.test(e2), '글자가 품목 여럿·0개에 걸리면 멈춤', [e1, e2]);
    const f = path.join(TMP, '제주아꼼이네송장(효돈)12.09.xlsx'); { const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, core.sheetOf(XLSX, hy0), 'Sheet1'); XLSX.utils.book_append_sheet(wb, core.qtySheetOf(XLSX, hy0, () => 'FFFF00'), '수량'); XLSX.writeFile(wb, f); }
    const before = fs.readFileSync(f).toString('base64');
    const run = cp.spawnSync(process.execPath, [path.join(ROOT, 'scripts/ship-except-split.js'), f, '--take', '4kg(로얄과=1200,8kg(중대과=400', '--out', path.join(TMP, 'out')], { encoding: 'utf8' });
    const fa = path.join(TMP, 'out', '제주아꼼이네송장(효돈)12.09.xlsx'), fb = path.join(TMP, 'out', '제주아꼼이네송장(효돈 안성)12.09.xlsx');
    ok(run.status === 0 && fs.existsSync(fa) && fs.existsSync(fb) && fs.readFileSync(f).toString('base64') === before, '파일 두 개 생김 · 원본 그대로', (run.stdout || '') + (run.stderr || ''));
    if (fs.existsSync(fa) && fs.existsSync(fb)) {
        const rd = x => { const wb = XLSX.readFile(x); return { s: XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: '' }), q: XLSX.utils.sheet_to_json(wb.Sheets['수량'], { header: 1, defval: '' }) }; };
        const A = rd(fa), B = rd(fb), keep = o.partners.find(x => x.name === '효돈농협');
        ok(eq(B.s.slice(1).map(r => [r[3], r[4], Number(r[5])]), ex.rows.map(r => [r.cells[3].v, r.cells[4].v, Number(r.cells[5].v)])) && eq(A.s.slice(1).map(r => [r[3], r[4], Number(r[5])]), keep.rows.map(r => [r.cells[3].v, r.cells[4].v, Number(r.cells[5].v)])), '두 파일 줄 = 화면 결과와 같은 줄·같은 순서', [A.s.length, B.s.length]);
        ok(eq(A.s[0], core.HEADERS) && eq(B.s[0], core.HEADERS), '머리글 13칸 그대로');
        const qq = (Q, P) => eq(Q.q.map(r => [String(r[0]), Number(r[1])]), P.qty.map(x => [x.name, x.qty]).concat([['', P.total]]));
        ok(qq(A, keep) && qq(B, ex), '수량 시트 = 남은 품목만 · 수량·합계 다시 셈', [A.q, B.q]);
    }
    const jr = cp.spawnSync(process.execPath, [path.join(ROOT, 'scripts/ship-except-split.js'), f, '--take', '4kg(로얄과=1200,8kg(중대과=400', '--format', 'jogong', '--out', path.join(TMP, 'outj')], { encoding: 'utf8' });
    const fj = path.join(TMP, 'outj', '발주서(효돈 안성)12.09.xlsx');
    ok(jr.status === 0 && fs.existsSync(fj) && fs.existsSync(path.join(TMP, 'outj', '제주아꼼이네송장(효돈 안성)12.09.xlsx')) && fs.existsSync(path.join(TMP, 'outj', '제주아꼼이네송장(효돈)12.09.xlsx')), '--format jogong = 발주서 파일이 하나 더(13칸 두 파일은 그대로)', (jr.stdout || '') + (jr.stderr || ''));
    if (fs.existsSync(fj)) { const wb = XLSX.readFile(fj), ws = wb.Sheets[wb.SheetNames[0]], a = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '', raw: true }), oj = build(core, EX({ [P4]: 1200, [P8]: 400 }, { format: 'jogong' })), want = XLSX.utils.sheet_to_json(core.sheetOfJogong(XLSX, oj.partners.find(x => x.name === '효돈농협 안성')), { header: 1, defval: '', raw: true });
        ok(eq(a, want) && ws.E2.t === 's' && ws.H2.t === 's' && ws.K2.t === 'n', '스크립트 발주서 = 화면이 만드는 발주서와 칸 값 전부 같음 · 전화 글자형', [a.length, want.length]); }
    const dry = cp.spawnSync(process.execPath, [path.join(ROOT, 'scripts/ship-except-split.js'), f, '--take', '4kg(로얄과=2', '--dry', '--out', path.join(TMP, 'out2')], { encoding: 'utf8' });
    ok(dry.status === 0 && !fs.existsSync(path.join(TMP, 'out2')) && /빠진 박스 2/.test(dry.stdout), '--dry = 파일 안 씀 · 계획만', dry.stdout);
    console.log(`\n결과 ${pass}/${pass + fail}`);
    try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (_) { /* 임시 폴더 */ }
    process.exit(fail ? 1 : 0);
})().catch(e => { console.error('ERR', e); process.exit(1); });
