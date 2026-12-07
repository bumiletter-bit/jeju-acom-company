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
    const it = o.except[0].items; ok(o.except.length === 1 && o.except[0].partner === '효돈농협' && eq(it, [{ name: P4, want: 1200, got: 8 }, { name: P8, want: 400, got: 4 }]), '실적 = 4kg 8 · 8kg 4(넣은 수 1200·400)', it);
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
    const dry = cp.spawnSync(process.execPath, [path.join(ROOT, 'scripts/ship-except-split.js'), f, '--take', '4kg(로얄과=2', '--dry', '--out', path.join(TMP, 'out2')], { encoding: 'utf8' });
    ok(dry.status === 0 && !fs.existsSync(path.join(TMP, 'out2')) && /빠진 박스 2/.test(dry.stdout), '--dry = 파일 안 씀 · 계획만', dry.stdout);
    console.log(`\n결과 ${pass}/${pass + fail}`);
    try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (_) { /* 임시 폴더 */ }
    process.exit(fail ? 1 : 0);
})().catch(e => { console.error('ERR', e); process.exit(1); });
