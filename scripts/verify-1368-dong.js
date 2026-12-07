// #1368 동봉물 꼬리(옵션 맨 끝 「-동봉물 이름」) 검증 — 실DB·서버·네트워크 0 · 쓰기 0 · 자료는 전부 가짜
//   ① core splitDong·dongBad·partnerOf·stripTail(받는 꼴·안 받는 꼴·과수·사이즈와 함께·거꾸로)
//   ② core buildRows = 일반 → 동봉물(이름순) → 제주 · 수량표 꼬리별 줄 · partners.dong · 옵션 칸 글 그대로
//      + 동봉물 없는 자료 = git HEAD 의 core 와 결과 JSON 같음 · cashCheck(현금 줄 동봉물 ↔ 주문 옵션 = 품목 같음)
//   ③ 메모함 order-memo.js itemKeyOf·checkCash(동봉물 줄 = 확인 줄 아님 · 거꾸로 = 바른 꼴 안내) + HEAD itemKeyOf 와 같은 값(동봉물 없는 글)
//   ④ 자동 송장 invoice-auto prodMatch(꼬리 붙은 송장 상품 ↔ 주문 옵션)
//   ⑤ 중간발주 ao-desk qtyBuild(실코드 떼어 실행 · verify-1121 과 같은 방식) = 꼬리별 따로 줄 · 합계 = 전체 박스 · 동봉물 없는 자료 = HEAD 와 같음
//   ⑥ 메모함 화면 순수 함수(ao-ordermemo.js optMatch·withOptTail·optBase·optTail 떼어 실행) = 파일 올리기 꼬리 살림 · 거꾸로 = 친 글 그대로
//   ⑦ (Playwright · 가짜 서버) 메모함 카드 동봉물 칸 390 터치·884 = 칸 값 · 치면 저장 본문 cells[4] · 지우면 뗌 · 사이즈와 함께 · 넘침 0 · 높이 ≥ 44
//   사용: node scripts/verify-1368-dong.js [--no-ui]   (PORT1368 · 기본 3458 · 그림 ~/.akkome/wip-1368/shots)
'use strict';
const path = require('path'), fs = require('fs'), os = require('os'), vm = require('vm'), cp = require('child_process'), http = require('http');
const ROOT = path.join(__dirname, '..');
const core = require(path.join(ROOT, 'public/final-order-core.js'));
let pass = 0, fail = 0;
const ok = (c, t, d) => { c ? pass++ : fail++; console.log((c ? '  ✅ ' : '  ❌ ') + t + (!c && d !== undefined ? ' — ' + JSON.stringify(d).slice(0, 400) : '')); };
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
/* #1391: 「종전」 = #1368 커밋(c832ee8) 바로 전 판 — 종전 기본값 git HEAD 는 #1368 이 커밋된 뒤 이미 동봉물이 든 판이라 HEAD itemKeyOf 가 core 를 불러 「core is not defined」로 죽었음 */
const BASE_REV = 'c832ee8~1';
const head = f => cp.execSync('git show ' + BASE_REV + ':' + f, { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 << 20 });
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'v1368-'));
const headCore = (() => { const f = path.join(TMP, 'core-head.js'); fs.writeFileSync(f, head('public/final-order-core.js')); return require(f); })();

const TB = '타이벡감귤 가정용 - 5kg(로얄과)', TBS = '타이벡감귤 선물용 - 3kg', HG = '황금향 선물용 - 3kg';
const BY = { '효돈농협': [TB, TBS], '대성(시온)': [HG] };
const has = n => [TB, TBS, HG].includes(n);

console.log('① 꼬리 해석');
const T = [
    [TB + ' -동봉물 현대해상', TB, '현대해상'], [TB + ' - 동봉물 현대해상', TB, '현대해상'], [TB + ' -동봉물:현대해상', TB, '현대해상'], [TB + '-동봉물현대해상', TB, '현대해상'],
    [TB + ' -동봉물：삼성전자', TB, '삼성전자'], [HG + ' 16~18과로! -동봉물 삼성전자', HG + ' 16~18과로!', '삼성전자'], [TB + ' 2S사이즈로! -동봉물 (주)한빛 & Co.', TB + ' 2S사이즈로!', '(주)한빛 & Co.'],
    [TB + ' -동봉물  현대  해상 ', TB, '현대 해상'],
];
for (const [s, b, d] of T) { const r = core.splitDong(s); ok(r.base === b && r.dong === d && !core.dongBad(s), `받음 「${s.slice(s.indexOf('-'))}」 → ${d}`, r); ok(core.partnerOf(s, BY) === core.partnerOf(b, BY) && !!core.partnerOf(s, BY), `  거래처 = 앞 품목과 같음`, core.partnerOf(s, BY)); }
const BAD = [HG + ' -동봉물 현대해상 16~18과로!', TB + ' 동봉물 현대해상', TB + ' (동봉물 현대해상)', '-동봉물 현대해상', TB + ' -동봉물 ', TB + ' -동봉물 이름이너무길어서스무자를훌쩍넘어가는경우입니다아', TB + ' -동봉물 현대-해상', TB + ' -동봉물 현대해상!'];
for (const s of BAD) ok(core.dongBad(s) && core.partnerOf(s, BY) === null && !has(core.stripTail(s, has)), `안 받음(확인 줄) 「${s.replace(TB, '…').replace(HG, '…')}」`, [core.splitDong(s), core.partnerOf(s, BY), core.stripTail(s, has)]);
ok(core.stripTail(HG + ' 16~18과로! -동봉물 삼성전자', has) === HG && core.stripTail(TB + ' -동봉물 현대해상', has) === TB, 'stripTail = 동봉물·과수 꼬리 다 뗀 단가표 이름');
for (const s of [TB, TB + ' 2S사이즈로!', HG + ' 15과로!', HG + ' 16~18과로!', '[미매칭] 무엇', '모르는 품목', '', TB + ' 2S사이즈로 부탁!']) ok(core.partnerOf(s, BY) === headCore.partnerOf(s, BY) && core.stripTail(s, has) === headCore.stripTail(s, has) && eq(core.splitDong(s), { base: s, dong: '' }), `동봉물 없는 글 = 종전 그대로 「${s || '(빈칸)'}」`);
ok(/16~18과로! -동봉물 현대해상/.test(core.DONG_HINT), '안내 글에 바른 꼴 예시(…16~18과로! -동봉물 현대해상)', core.DONG_HINT);

console.log('② 양식 줄·수량표');
const cashRow = (name, opt, qty, addr, i) => ({ no: i + 2, bang: true, cells: ['아꼼 드림!', '010-0000-1000', '제주시 어딘가', name, opt, String(qty), '010-0000-2' + String(i).padStart(3, '0'), '', addr, '', '010-0000-3' + String(i).padStart(3, '0'), '', ''], qty, opt });
const prog = (key, opt, qty, addr) => ({ key, cells: ['보내는분', '010-0000-0001', '', '받는분' + key, opt, qty, '010-0000-4444', '', addr, '', '010-0000-5555'].map((v, c) => ({ v: c === 5 ? Number(v) : v, t: c === 5 ? 'n' : 's' })) });
const SEOUL = '서울특별시 강남구 테헤란로 1', JEJU = '제주특별자치도 제주시 연동 1';
const cashD = [cashRow('가', TB + ' -동봉물 현대해상', 3, SEOUL, 0), cashRow('나', TB, 2, SEOUL, 1), cashRow('다', TB + ' -동봉물 삼성전자', 4, SEOUL, 2), cashRow('라', TB + ' -동봉물 현대해상', 1, JEJU, 3),
    cashRow('마', TB, 1, JEJU, 4), cashRow('바', TBS + ' -동봉물 현대해상', 2, SEOUL, 5), cashRow('사', HG + ' 16~18과로! -동봉물 삼성전자', 5, SEOUL, 6), cashRow('아', HG, 1, SEOUL, 7)];
const progD = [prog('P1', TB, 2, SEOUL), prog('P2', TBS, 1, SEOUL), prog('P3', TB, 1, JEJU)];
const out = core.buildRows({ cash: cashD, program: progD, byPartner: BY });
const hy = out.partners.find(p => p.name === '효돈농협'), ds = out.partners.find(p => p.name === '대성(시온)');
const optsHy = hy.rows.map(r => r.cells[4].v + (r.jeju ? ' [제주]' : ''));
const expHy = [TB, TB, TBS, TB + ' -동봉물 삼성전자', TB + ' -동봉물 현대해상', TBS + ' -동봉물 현대해상', TB + ' [제주]', TB + ' [제주]', TB + ' -동봉물 현대해상 [제주]'];
ok(eq(optsHy, expHy), '효돈 양식 순서 = 일반 → 동봉물(삼성전자 → 현대해상 · 같은 꼬리 연속) → 제주(그 안도 일반 → 동봉물)', optsHy);
ok(eq(ds.rows.map(r => r.cells[4].v), [HG, HG + ' 16~18과로! -동봉물 삼성전자']), '대성 = 일반 → 과수+동봉물 줄 · 옵션 칸 글 그대로', ds.rows.map(r => r.cells[4].v));
ok(eq(hy.dong, [{ name: '삼성전자', qty: 4 }, { name: '현대해상', qty: 6 }]) && eq(ds.dong, [{ name: '삼성전자', qty: 5 }]), 'partners.dong = 이름별 박스(현대해상 3+1+2)', [hy.dong, ds.dong]);
const qn = hy.qty.map(q => q.name + '=' + q.qty);
ok(qn.includes(TB + '=6') && qn.includes(TB + ' -동봉물 현대해상=4') && qn.includes(TB + ' -동봉물 삼성전자=4') && qn.includes(TBS + ' -동봉물 현대해상=2') && hy.total === 17 && hy.total === hy.rows.reduce((n, r) => n + Number(r.cells[5].v), 0), '수량표 = 꼬리별 따로 줄 · 합계 17 = 양식 줄 박스 합(빠짐 0)', [qn, hy.total]);
const noDong = { cash: cashD.map(r => Object.assign({}, r, { cells: r.cells.map((v, c) => (c === 4 ? core.splitDong(v).base : v)), opt: core.splitDong(r.opt).base })), program: progD, byPartner: BY };
ok(eq(core.buildRows(noDong), headCore.buildRows(noDong)), '동봉물 없는 같은 자료 = HEAD core buildRows 결과 JSON 같음');
const fixtures508 = (() => { try { return require(path.join(ROOT, 'scripts/fixtures-508.js')); } catch (e) { return null; } })();
ok(true, 'fixtures-508 ' + (fixtures508 ? '있음(508-core 가 따로 돌림)' : '없음'));
// cashCheck: 현금 줄 동봉물 ↔ 주문 옵션(꼬리 없음) = itemDiff 0
const cc = core.cashCheck({ orders: [{ key: 'o1', digits: '01000003000', buyer: '가', individual: true, qty: 3, opt: TB }], cash: [{ no: 2, digits: '01000003000', qty: 3, opt: TB + ' -동봉물 현대해상', bang: false }] });
ok(cc.itemDiff.length === 0 && cc.boxDiff.length === 0 && cc.missing.length === 0, '현금↔주문 대조 = 동봉물 꼬리 떼고 같은 품목(차이 0)', cc);

console.log('③ 메모함 서버(order-memo.js)');
const om = require(path.join(ROOT, 'order-memo.js'));
const headItemKey = (() => { const s = head('order-memo.js'); const i = s.indexOf('const itemKeyOf = o =>'), j = s.indexOf('\n', i); return new Function(s.slice(i, j) + '; return itemKeyOf;')(); })();
for (const s of [TB, '상품선택: ' + TB + ' 2S사이즈로!', '1. (행사) 황금향 가정용-5kg', HG + ' 16~18과로!', '  ' + TBS + '  ', '']) ok(om.itemKeyOf(s) === headItemKey(s), `itemKeyOf 동봉물 없는 글 = 종전 「${s.trim() || '(빈칸)'}」`);
ok(om.itemKeyOf('황금향 가정용-5kg 16~18과로! -동봉물 현대해상') === om.itemKeyOf('황금향 가정용-5kg') && om.itemKeyOf(TB + ' - 동봉물 삼성전자') === om.itemKeyOf(TB), 'itemKeyOf = 동봉물 꼬리 뗌(하이픈 맞춤보다 먼저 · 「가정용-5kg」은 그대로 맞춤)');
const catalog = new Set([TB, TBS, HG]);
const cashCells = opt => ['아꼼 드림!', '010-0000-1000', '제주시 어딘가', '받는분', opt, '2', '010-0000-2000', '', '서울특별시 강남구 테헤란로 1', '', '010-0000-3000', '', ''];
const ck = opt => om.checkCash({ kind: 'cash', cells: cashCells(opt), ship_date: null, src: 'edit' }, '2026-12-03', catalog);
let r = ck(TB + ' -동봉물 현대해상'); ok(r.sure && !r.check_why.length && r.cells[4] === TB + ' -동봉물 현대해상', '동봉물 현금 줄 = 확인 줄 아님 · 글 그대로', r.check_why);
r = ck(HG + ' 16~18과로! -동봉물 삼성전자'); ok(r.sure, '과수 + 동봉물 = 확인 줄 아님', r.check_why);
r = ck(HG + ' -동봉물 현대해상 16~18과로!'); ok(!r.sure && r.check_why.includes(core.DONG_HINT) && r.missing.includes(4), '거꾸로 = 확인 줄 + 바른 꼴 안내', r.check_why);
r = ck(TB + ' 동봉물 현대해상'); ok(!r.sure && r.check_why.includes(core.DONG_HINT), '하이픈 없음 = 확인 줄 + 안내', r.check_why);
r = ck('모르는 품목'); ok(!r.sure && r.check_why.includes('품목이 단가표 이름과 달라요'), '동봉물 아닌 모르는 품목 = 종전 글', r.check_why);

console.log('④ 자동 송장 짝(invoice-auto prodMatch)');
const ia = require(path.join(ROOT, 'invoice-auto.js'));
ok(ia.prodMatch('타이벡감귤 / 상품 및 과수: 가정용 - 5kg(로얄과)', TB + ' -동봉물 현대해상') === ia.prodMatch('타이벡감귤 / 상품 및 과수: 가정용 - 5kg(로얄과)', TB), '송장 상품 「… -동봉물 현대해상」 = 꼬리 없는 것과 같은 짝 판정');
ok(ia.prodMatch(TB, TB + ' 2S사이즈로! -동봉물 삼성전자') === true && ia.prodMatch(TB, TBS + ' -동봉물 삼성전자') === false, '사이즈+동봉물 꼬리 = 같음 · 다른 품목은 여전히 다름(넓히지 않음)');

console.log('⑤ 중간발주 qtyBuild(ao-desk 실코드)');
const cutQ = src => { const a = src.indexOf('    const QTY_PH = new Set('), b = src.indexOf('    function qtyOpen() {'); const qs = src.match(/^    const QTY_SIZE = .*$/m); if (a < 0 || b < a || !qs) throw new Error('ao-desk 구간 못 찾음'); return qs[0] + '\n' + src.slice(a, b); };
const MATCH = { '타이벡 가정 5kg': TB, '타이벡 선물 3kg': TBS, '황금향 선물 3kg': HG };
const runQ = (src, input) => { const ctx = { window: { FinalOrderCore: core }, console, QTY: { src: input.src, om: input.om || null, cash: null }, addSizeSuffix: o => o, matchProduct: o => MATCH[o] || ('[미매칭] ' + o), qtyCategory: () => 'c', aoItemPartner: n => { for (const [p, a] of Object.entries(BY)) if (a.includes(n)) return p; return null; }, aoInvoicePricingByPartner: BY }; vm.createContext(ctx); vm.runInContext(cutQ(src) + '\n;globalThis.__r = qtyBuild();', ctx); return ctx.QTY.base; };
const H = core.HEADERS.slice();
const addr = (k, opt, qty, bang) => [(bang ? '! ' : '') + '아꼼', k, '', '받는분', opt, String(qty), '010-1111-2222', '', '서울특별시 어딘가 1', '', k, '', ''];
const nvRow = (tel, opt, qty) => ({ 구매자연락처: tel, 옵션정보: opt, 배송메세지: '', 수량: String(qty), 수취인명: '김손님', _pid: 'P' + tel + opt });
const src3 = rows => ({ nv: { ok: true, rows }, cp: { ok: true, rows: [] }, cf: { ok: true, rows: [] } });
const K1 = '01012340001', K2 = '01012340002', K3 = '01012340003';
const omX = (lines, cash) => ({ ok: true, date: '2026-12-04', lines, cash_aoa: [H].concat(cash) });
const inQ = { src: src3([nvRow(K1, '타이벡 가정 5kg', 5), nvRow(K2, '타이벡 가정 5kg', 3), nvRow(K3, '황금향 선물 3kg', 2)]),
    om: omX([{ state: 'today', line: `12/4\t${K1}\t입력o삭제x\t네이버`, ship_date: '2026-12-04' }],
        [addr(K1, TB + ' -동봉물 현대해상', 3), addr(K1, TB + ' -동봉물 삼성전자', 2), addr('01099990000', TB + ' -동봉물 현대해상', 4, true), addr('01099990001', HG + ' 16~18과로! -동봉물 삼성전자', 1, true)]) };
const NEW_DESK = fs.readFileSync(path.join(ROOT, 'public/ao-desk.js'), 'utf8'), OLD_DESK = head('public/ao-desk.js');
const qb = runQ(NEW_DESK, inQ), it = n => ((qb.items || []).find(x => x.name === n) || {}).qty || 0;
ok(it(TB) === 3 && it(TB + ' -동봉물 현대해상') === 7 && it(TB + ' -동봉물 삼성전자') === 2 && it(HG) === 2 && it(HG + ' 16~18과로! -동봉물 삼성전자') === 1, '꼬리별 따로 줄(일반 3 · 현대해상 3+4 · 삼성전자 2 · 황금향 일반 2 · 과수+삼성전자 1)', qb.items);
ok((qb.urows || []).length === 0, '미매칭 0(동봉물 줄이 [현금] 미매칭으로 안 빠짐)', qb.urows);
ok((qb.items || []).filter(x => /동봉물/.test(x.name)).every(x => x.partner === (/황금향/.test(x.name) ? '대성(시온)' : '효돈농협')), '동봉물 줄 거래처 = 앞 품목 거래처', qb.items);
ok((qb.items || []).reduce((s, x) => s + x.qty, 0) === 3 + 7 + 2 + 2 + 1, '합계 = 전체 박스(입력삭제 5박스는 주소 줄 5로 · 이중 셈 0)');
const inQ0 = JSON.parse(JSON.stringify(inQ)); inQ0.om.cash_aoa = inQ0.om.cash_aoa.map((row, i) => (i ? row.map((v, c) => (c === 4 ? core.splitDong(v).base : v)) : row));
ok(eq(runQ(NEW_DESK, inQ0), runQ(OLD_DESK, inQ0)), '동봉물 없는 같은 자료 = HEAD ao-desk qtyBuild 와 같음(중간발주 코드 무변경 확인)');
const badQ = JSON.parse(JSON.stringify(inQ)); badQ.om.cash_aoa.push(addr('01099990002', HG + ' -동봉물 현대해상 16~18과로!', 1, true));
ok((runQ(NEW_DESK, badQ).urows || []).some(u => /동봉물 현대해상 16~18과로!/.test(u.name)), '거꾸로 = [현금] 미매칭 줄로 보임(조용히 안 섞임)');

console.log('⑥ 메모함 화면 순수 함수(파일 올리기)');
const OMJ = fs.readFileSync(path.join(ROOT, 'public/ao-ordermemo.js'), 'utf8'), cutO = (a, b) => { const i = OMJ.indexOf(a), j = OMJ.indexOf(b, i); if (i < 0 || j < 0) throw new Error('못 찾음 ' + a); return OMJ.slice(i, j); };
const ui = new Function('OM', 'window', cutO('    const OPT_TAIL =', '    function gwaBadIn') + cutO('    const optBase =', '    function tailHtml(') + cutO('    function optMatch', '    function fileRows') + '; return { optMatch, withOptTail, optBase, optTail, dongOf, dongClean };')({ catalog: [TB, TBS, HG] }, { FinalOrderCore: core });
ok(ui.optMatch(TB + ' -동봉물 현대해상') === TB + ' -동봉물 현대해상', '파일 「품목 -동봉물 이름」 = 그대로 살림');
ok(ui.optMatch(TB.replace(/ /g, '  ') + ' -동봉물:현대해상') === TB + ' -동봉물 현대해상', '띄어쓰기만 다른 품목 + 쌍점 꼴 = 단가표 이름 + 「 -동봉물 이름」', ui.optMatch(TB.replace(/ /g, '  ') + ' -동봉물:현대해상'));
ok(ui.optMatch(HG + ' 16~18과로! -동봉물 삼성전자') === HG + ' 16~18과로! -동봉물 삼성전자', '과수 + 동봉물 = 둘 다 살림');
ok(ui.optMatch(HG + ' -동봉물 현대해상 16~18과로!') === HG + ' -동봉물 현대해상 16~18과로!', '거꾸로 = 친 글 그대로(비우지 않음 → 서버 확인 줄 안내)');
ok(ui.optMatch(TB) === TB && ui.optMatch(HG + ' 15과로!') === HG + ' 15과로!' && ui.optMatch('모르는 것') === null, '동봉물 없는 글 = 종전 그대로');
ok(ui.withOptTail(TB + ' -동봉물 현대해상', '2S사이즈로!') === TB + ' 2S사이즈로! -동봉물 현대해상' && ui.withOptTail(TB + ' 2S사이즈로! -동봉물 현대해상', '') === TB + ' -동봉물 현대해상' && ui.withOptTail(TB, '', '삼성전자') === TB + ' -동봉물 삼성전자' && ui.withOptTail(TB + ' -동봉물 현대해상', '', '') === TB, '꼬리 조립 = 사이즈·과수 → 동봉물 순 · 사이즈를 바꿔도 동봉물 그대로 · 이름 비우면 뗌');
ok(ui.optBase(TB + ' 2S사이즈로! -동봉물 현대해상') === TB && ui.optTail(TB + ' 2S사이즈로! -동봉물 현대해상') === '2S사이즈로!' && ui.dongClean(' 현대-해상! ') === '현대해상', 'optBase·optTail 이 동봉물 꼬리 뒤에서도 바로 읽음 · 이름 정리');

console.log('⑧ 최종발주 입력삭제 현금 줄 꼬리(final-order.js cashRowsWithSize·withTail·colorOf 실코드 떼어 실행)');
{
    const FO = fs.readFileSync(path.join(ROOT, 'public/final-order.js'), 'utf8'), FOH = head('public/final-order.js');
    const grab = (src, a, b) => { const i = src.indexOf(a), j = src.indexOf(b, i); if (i < 0 || j < 0) throw new Error('final-order 구간 못 찾음 ' + a); return src.slice(i, j); };
    const build = (src, input) => {
        const code = grab(src, '    const inCatalog = n =>', '    // #601 박스별 꼬리') + grab(src, '    const boxGroup = tails =>', '\n', 0) + '\n' + grab(src, '    function cashRowsWithSize(rows) {', '    // 사진 1장을')
            + '\n' + grab(src, '        const colorOf = ', '\n') + '\n';
        const st = { byPartner: BY, sizeLines: input.sizeLines || [], upLines: [], upRes: new Map(), patch: new Map(input.patch || []) };
        const ctx = { st, S: () => ({ merged: input.merged || [] }), keyOf: e => e.key, buyerTel: e => e.tel, core: () => core, CAT_RGB: { orange: 'F4B183', yellow: 'FFFF00' }, window: { qtyCategory: n => (/로얄과/.test(n) ? 'yellow' : '') }, BOX_F: ['t', 'o', 's'] };
        vm.createContext(ctx); vm.runInContext(code + ';globalThis.__f = { cashRowsWithSize, withTail, colorOf };', ctx); return ctx.__f;
    };
    const K = '01077770001', cr = (opt, qty, no) => ({ no, digits: K, qty, opt, bang: false, cells: ['아꼼', K, '', '받는분', opt, String(qty), '010-1', '', '서울 1', '', K, '', ''] });
    const TBR = '타이벡감귤 가정용 - 5kg 로얄과', NJ = '노지감귤 가정용 - 10kg';
    const BY2 = BY; BY2['효돈농협'] = [TB, TBS, TBR, NJ];
    // ⓐ 메모 사이즈 줄(번호 + S) → 동봉물 줄에 사이즈 꼬리 한 번 · 동봉물 유지
    let f = build(FO, { sizeLines: [{ digits: K, size: 'S' }] });
    let o = f.cashRowsWithSize([cr(TBR + ' -동봉물 현대해상', 2, 2)]);
    ok(o[0].opt === TBR + ' S사이즈로! -동봉물 현대해상' && o[0].cells[4] === o[0].opt, '사이즈 줄 + 동봉물 = 「… S사이즈로! -동봉물 현대해상」(동봉물 유지)', o[0].opt);
    o = f.cashRowsWithSize([cr(TBR + ' 2S사이즈로! -동봉물 현대해상', 2, 2)]);
    ok(o[0].opt === TBR + ' 2S사이즈로! -동봉물 현대해상', '이미 사이즈 꼬리 있는 동봉물 줄 = 안 덮음(꼬리 한 번만)', o[0].opt);
    // ⓑ 카드 꼬리(사람이 정함)
    f = build(FO, { merged: [{ key: 'e1', tel: K, individual: true }], patch: [['e1', { tailBy: 'card', tail: 'M사이즈로!' }]] });
    o = f.cashRowsWithSize([cr(TBR + ' -동봉물 삼성전자', 1, 2)]);
    ok(o[0].opt === TBR + ' M사이즈로! -동봉물 삼성전자', '카드 꼬리 + 동봉물 = 동봉물 유지', o[0].opt);
    // ⓒ 박스별 꼬리(사람) = 줄 나눔마다 동봉물 유지
    f = build(FO, { merged: [{ key: 'e1', tel: K, individual: true }], patch: [['e1', { boxes: [{ tail: 'S사이즈로!', qty: 1 }, { tail: null, qty: 2 }] }]] });
    o = f.cashRowsWithSize([cr(TBR + ' -동봉물 현대해상', 3, 2)]);
    ok(eq(o.map(x => x.opt + '×' + x.qty), [TBR + ' S사이즈로! -동봉물 현대해상×1', TBR + ' -동봉물 현대해상×2']), '박스별 꼬리 = 박스 묶음마다 동봉물 유지', o.map(x => x.opt + '×' + x.qty));
    // ⓓ 동봉물 없는 같은 자료 = HEAD final-order 와 같음
    const cases = [{ sizeLines: [{ digits: K, size: 'S' }] }, { merged: [{ key: 'e1', tel: K, individual: true }], patch: [['e1', { tailBy: 'card', tail: 'M사이즈로!' }]] }, { merged: [{ key: 'e1', tel: K, individual: true }], patch: [['e1', { boxes: [{ tail: 'S사이즈로!', qty: 1 }, { tail: null, qty: 2 }] }]] }];
    for (const [i, c] of cases.entries()) { const rows = [cr(TBR, 3, 2), cr(TBR + ' 2S사이즈로!', 3, 3), cr(NJ, 1, 4)]; ok(eq(build(FO, c).cashRowsWithSize(rows), build(FOH, c).cashRowsWithSize(rows)), `동봉물 없는 자료 = HEAD 결과 같음 (${['사이즈 줄', '카드 꼬리', '박스별'][i]})`); }
    ok(['S사이즈로!', ''].every(t => build(FO, {}).withTail(TBR + ' 2S사이즈로!', t) === build(FOH, {}).withTail(TBR + ' 2S사이즈로!', t)), 'withTail 동봉물 없는 글 = HEAD 같음');
    // ⓔ 색 = 꼬리 뗀 품목으로(사이즈 꼬리 + 동봉물 = 주황)
    f = build(FO, {});
    ok(f.colorOf(TBR + ' S사이즈로! -동봉물 현대해상') === 'F4B183' && f.colorOf(TBR + ' S사이즈로!') === 'F4B183', '「… S사이즈로! -동봉물 X」 = 주황(사이즈 꼬리 줄과 같음)', f.colorOf(TBR + ' S사이즈로! -동봉물 현대해상'));
    ok(f.colorOf(TBR + ' -동봉물 현대해상') === f.colorOf(TBR) && build(FOH, {}).colorOf(TBR) === f.colorOf(TBR), '동봉물만 = 앞 품목 색 · 동봉물 없는 글 = HEAD 색', [f.colorOf(TBR + ' -동봉물 현대해상'), f.colorOf(TBR)]);
}
console.log('⑨ 하이픈 든 가정용 품목 + 동봉물(품목 종류 제한 없음)');
{
    const TBR = '타이벡감귤 가정용 - 5kg 로얄과', NJ = '노지감귤 가정용 - 10kg', BY3 = { '효돈농협': [TBR, NJ] }, has3 = n => [TBR, NJ].includes(n);
    for (const [s, b, d] of [[TBR + ' -동봉물 현대해상', TBR, '현대해상'], [NJ + ' -동봉물 삼성전자', NJ, '삼성전자'], [TBR + ' S사이즈로! -동봉물 현대해상', TBR + ' S사이즈로!', '현대해상'], [NJ + '-동봉물 삼성전자', NJ, '삼성전자']]) {
        const sp = core.splitDong(s); ok(sp.base === b && sp.dong === d && core.partnerOf(s, BY3) === '효돈농협' && has3(core.stripTail(s, has3)), `「${s}」 → 품목 ${core.stripTail(s, has3)} · 동봉물 ${sp.dong}`, [sp, core.stripTail(s, has3)]);
    }
    const o3 = core.buildRows({ cash: [{ no: 2, bang: true, qty: 2, opt: NJ + ' -동봉물 삼성전자', cells: ['아꼼 드림!', '010', '', '가', NJ + ' -동봉물 삼성전자', '2', '010-2', '', '서울 1', '', '010-3', '', ''] }], program: [], byPartner: BY3 });
    ok(o3.partners[0].rows[0].cells[4].v === NJ + ' -동봉물 삼성전자' && eq(o3.partners[0].dong, [{ name: '삼성전자', qty: 2 }]), '양식 옵션 칸 = 친 글 그대로 · 동봉물 2박스', o3.partners[0]);
    ok(om.itemKeyOf(NJ + ' -동봉물 삼성전자') === om.itemKeyOf(NJ) && om.itemKeyOf('노지감귤 가정용-10kg -동봉물 삼성전자') === om.itemKeyOf(NJ), '메모함 열쇠 = 하이픈 띄어쓰기 달라도 원래 품목');
    const srcCore = fs.readFileSync(path.join(ROOT, 'public/final-order-core.js'), 'utf8'), dongPart = srcCore.slice(srcCore.indexOf('const DONG_WORD'), srcCore.indexOf('function partnerOf('));
    ok(!/선물|가정|귤|황금향|로얄/.test(dongPart), '동봉물 해석 코드에 품목 종류 조건 없음(전 품목)');
    const W = (() => { const s = OMJ, i = s.indexOf('    const dongWipe'); return new Function(s.slice(i, s.indexOf('\n', i)) + ';return dongWipe;')(); })();
    ok(W(HG + ' -동봉물 현대해상 16~18과로!') === HG + ' 16~18과로!' && W(TB + ' 동봉물 현대해상') === TB && W(TB + ' 2S사이즈로! -동봉물 A') === TB + ' 2S사이즈로!' && W(TB) === TB, '메모함 칸 = 옛 동봉물 조각(거꾸로·하이픈 없음) 걷어내고 꼬리만 남김 → 한 번만 붙음');
}

(async () => {
    if (process.argv.includes('--no-ui')) return done();
    console.log('⑦ 메모함 카드 동봉물 칸(Playwright · 가짜 서버)');
    const { chromium } = require('playwright');
    const SHOTS = path.join(os.homedir(), '.akkome', 'wip-1368', 'shots'); fs.mkdirSync(SHOTS, { recursive: true });
    const CAT = [TB, TBS, HG], S = { puts: [] };
    const rowsOf = () => [
        { id: 701, kind: 'cash', state: 'open', sure: true, check_why: [], addr_ok: null, indiv: false, service: false, cells: ['보내는분 드림!', '010-3300-0001', '제주시 연삼로 1', '손님 가', TB + ' -동봉물 현대해상', '2', '010-5500-0001', '', '서울특별시 강남구 테헤란로 1', '', '010-5500-0001', '', ''] },
        { id: 702, kind: 'cash', state: 'open', sure: true, check_why: [], addr_ok: null, indiv: false, service: false, cells: ['보내는분 드림!', '010-3300-0002', '제주시 연삼로 1', '손님 나', TBS, '1', '010-5500-0002', '', '서울특별시 강남구 테헤란로 2', '', '010-5500-0002', '', ''] },
    ];
    const list = () => ({ ok: true, ship_date: '2026-12-04', keep_days: 15, counts: {}, entries: [{ id: 1, created_at: new Date().toISOString(), source: 'manual', rows: rowsOf() }] });
    const page0 = () => `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0;background:#EEF0F4;font-family:system-ui,"Malgun Gothic",sans-serif}*{animation:none!important;transition:none!important;caret-color:transparent!important}</style>
<link rel="stylesheet" href="/app/styles.css"><link rel="stylesheet" href="/app/theme.css"><link rel="stylesheet" href="/app/ao-desk.css"><link rel="stylesheet" href="/om.css"></head><body>
<script>localStorage.setItem('jwt_token','x');window.showToast=function(m){(window.__toasts=window.__toasts||[]).push(m)};</script><script src="/core.js"></script><script src="/om.js"></script></body></html>`;
    const srv = await new Promise(res => { const s = http.createServer((req, rs) => {
        const u = new URL(req.url, 'http://x'), send = (code, body, type) => { rs.writeHead(code, { 'Content-Type': type || 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); rs.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body)); };
        if (u.pathname === '/') return send(200, page0(), 'text/html; charset=utf-8');
        if (u.pathname === '/om.js') return send(200, OMJ, 'text/javascript; charset=utf-8');
        if (u.pathname === '/core.js') return send(200, fs.readFileSync(path.join(ROOT, 'public/final-order-core.js')), 'text/javascript; charset=utf-8');
        if (/^\/app\/(styles|theme|ao-desk)\.css$/.test(u.pathname)) return send(200, fs.readFileSync(path.join(ROOT, 'public', path.basename(u.pathname))), 'text/css; charset=utf-8');
        if (u.pathname === '/om.css') return send(200, fs.readFileSync(path.join(ROOT, 'public/ao-ordermemo.css')), 'text/css; charset=utf-8');
        if (u.pathname === '/api/order-memo' && req.method === 'GET') return send(200, u.searchParams.get('state') === 'cleared' ? { ok: true, entries: [] } : list());
        if (u.pathname === '/api/order-memo/for-ship') return send(200, { ok: true, cash_ids: [], lines: [] });
        if (u.pathname === '/api/invoice/catalog') return send(200, { byPartner: { a: CAT } });
        if (u.pathname === '/api/agent-office/juso') return send(200, { results: { common: { errorCode: '0' }, juso: [] } });
        if (req.method === 'PUT') { let b = ''; req.on('data', d => b += d); req.on('end', () => { try { S.puts.push(JSON.parse(b)); } catch (e) { } send(200, { ok: true }); }); return; }
        if (req.method !== 'GET') return send(200, { ok: true });
        return send(404, { ok: false });
    }); s.listen(Number(process.env.PORT1368 || 3458), '127.0.0.1', () => res(s)); });
    const base = `http://127.0.0.1:${srv.address().port}/`, until = async (fn, ms = 8000) => { const t0 = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t0 > ms) return null; await new Promise(q => setTimeout(q, 40)); } };
    const browser = await chromium.launch();
    try {
        for (const [w, h] of [[390, 844], [884, 1000]]) {
            const tag = w + ' 터치';
            const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: true, isMobile: w < 600 });
            const p = await ctx.newPage(); const pe = []; p.on('pageerror', e => pe.push(String(e))); p.on('console', m => { if (m.type() === 'error' && !/status of 404/.test(m.text())) pe.push('console ' + m.text()); });
            await p.goto(base); await p.evaluate(() => window.AkmOrderMemo.open({ noFocus: true })); await p.waitForSelector('#om-ctw tbody tr', { state: 'attached' }); if (await p.isVisible('#om-prev-open')) await p.click('#om-prev-open'); await p.waitForSelector('#om-ctw tbody tr'); await p.waitForTimeout(500);
            const openRow = async nm => { await p.waitForTimeout(600); if (await p.evaluate(() => !document.getElementById('om-card').hidden)) { await p.locator('#om-card [data-cact="cancel"]').first().click({ timeout: 5000 }).catch(() => { }); await p.waitForTimeout(200); const dz = p.locator('#om-card [data-cact="discard"]'); if (await dz.count()) { await dz.first().click(); await p.waitForTimeout(200); } } await p.locator('#om-ctw tbody tr', { hasText: nm }).locator('.om-ct-open').click(); await p.waitForSelector('#om-card:not([hidden]) .om-rowcard'); await p.waitForTimeout(200); };
            const probe = () => p.evaluate(() => { const i = document.querySelector('#om-card .om-dong'), card = document.querySelector('#om-card .om-rowcard'); const r = i && i.getBoundingClientRect(); return { v: i ? i.value : null, h: r ? Math.round(r.height) : 0, right: r ? Math.round(r.right) : 0, over: card ? card.scrollWidth - card.clientWidth : 0, docw: document.documentElement.scrollWidth, lab: !!(i && document.querySelector('label[for="' + i.id + '"]')) }; });
            await openRow('손님 가'); let pr = await probe();
            ok(pr.v === '현대해상' && pr.lab, `${tag} 동봉물 줄 = 칸 값 「현대해상」 · 이름표(label for) 있음`, pr);
            ok(pr.h >= 44 && pr.over <= 0 && pr.docw <= w && pr.right <= w, `${tag} 칸 높이 ≥ 44 · 판 넘침 0 · 문서 폭 ≤ ${w}`, pr);
            await p.locator('#om-card .om-rowcard').screenshot({ path: path.join(SHOTS, `dong-${w}.png`) }).catch(() => { });
            await p.tap('#om-card .om-dong'); await p.fill('#om-card .om-dong', ''); await p.waitForTimeout(100);
            if (w === 390) { S.puts = []; await p.tap('#om-card-save'); await until(() => S.puts.length); const c4 = S.puts.length && (S.puts[0].cells || (S.puts[0].row || {}).cells || [])[4]; ok(c4 === TB, '390 이름 지우고 [저장] = cells[4] 꼬리 뗀 품목만', S.puts[0]); }
            await openRow('손님 나'); pr = await probe();
            ok(pr.v === '', `${tag} 동봉물 없는 줄 = 빈 칸`, pr);
            await p.tap('#om-card .om-dong'); await p.keyboard.type('삼성전자'); await p.waitForTimeout(100);
            const keep = await p.evaluate(() => document.querySelector('#om-card .om-dong').value);
            ok(keep === '삼성전자', `${tag} 치는 동안 칸 글 그대로`, keep);
            if (w === 390) { S.puts = []; await p.tap('#om-card-save'); await until(() => S.puts.length); const c4 = S.puts.length && (S.puts[0].cells || (S.puts[0].row || {}).cells || [])[4]; ok(c4 === TBS + ' -동봉물 삼성전자', '390 이름 넣고 [저장] = cells[4] 「품목 -동봉물 삼성전자」', S.puts[0]); }
            ok(pe.length === 0, `${tag} 화면 오류 0`, pe);
            await ctx.close();
        }
    } catch (e) { fail++; console.log('  ❌ 실행 오류', e && e.stack || e); }
    await browser.close(); srv.close();
    done();
})();
function done() { try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) { } console.log(`\n#1368 결과 ${pass}/${pass + fail}`); process.exit(fail ? 1 : 0); }
