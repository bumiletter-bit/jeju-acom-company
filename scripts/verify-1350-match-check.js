// #1350 검증 — scripts/desk/match-check.js(새 품목 매칭 확인 · 읽기만)를 가짜 pool(고정 단가표·연결표·카페24 글·판매현황)로 돌림 · 실DB·네트워크 0
//   고정 시험 = #1313(11/27 산하홍·레몬 못난이 오픈) 실글 16줄 꼴(스토어·직영몰 옵션 글 · 쿠팡 노출 옵션명 · 자사몰 옵션 글) + 빠진 곳이 있을 때 ✗ 가 제자리에 뜨는지
//   실행: node scripts/verify-1350-match-check.js
'use strict';
const path = require('path'), fs = require('fs');
const MC = require(path.join(__dirname, 'desk', 'match-check.js'));
let pass = 0, fail = 0; const ok = (c, m, d) => { c ? pass++ : fail++; console.log((c ? '  ✅ ' : '  ❌ ') + m + (c || d == null ? '' : ' — ' + JSON.stringify(d).slice(0, 500))); };

const N = s => `아꼼이네 상품선택: 1. (제철)홍귤 산하홍 / 상품 및 과수: ${s}`;
const SAN = '제주 홍귤 산하홍 고당도 3kg 5kg 10kg', LEM_CP = '제주아꼼이네 제철 제주레몬 출하';
const NAME = { s5: '홍귤 산하홍 / 상품 및 과수: 못난이 - 5kg(랜덤과)', s10: '홍귤 산하홍 / 상품 및 과수: 못난이 - 10kg(랜덤과)', r5: '홍귤 산하홍 / 상품 및 과수: 로얄과 - 5kg(가정용 2S~M)',
    l5: '과수 및 크기: 제주 그린레몬 못난이5kg(랜덤과)', lm: '과수 및 크기: 제주 그린레몬5kg(중소과)' };
function fakePool(o = {}) {
    const items = Object.values(NAME).filter(n => !(o.dropName || []).includes(n)).map(n => ({ name: n, price: 10000, box: '귤 박스 5kg' }));
    const cpMap = o.cpMap || {
        '96402811528': { item_name: '홍귤 산하홍 못난이 - 5kg(랜덤과)', product_name: SAN }, '96402811529': { item_name: '1박스, 홍귤 산하홍 못난이 - 10kg(랜덤과)', product_name: SAN },
        '96371060616': { item_name: '1박스 홍귤 산하홍 로얄과 - 5kg(가정용 2S~M)', product_name: SAN }, '95321166895': { item_name: '그린레몬 못난이 5kg 1박스', product_name: LEM_CP },
        '94637756057': { item_name: '그린레몬 중소과 5kg 1박스', product_name: LEM_CP }, '99999999999': { item_name: '홍귤 산하홍 못난이 - 5kg(랜덤과)', product_name: SAN, ignore: true } };
    const k = { s5: '||5kg|랜덤과', s10: '||10kg|랜덤과', r5: '||5kg|로얄과', l5: '레몬|못난이|5kg|랜덤과', lm: '레몬||5kg|중소과' };
    const c24 = o.c24 || { by: { 109: [{ k: k.s5, t: '1. (제철)홍귤 산하홍 · 못난이 - 5kg(랜덤과)' }, { k: k.s10, t: '1. (제철)홍귤 산하홍 · 못난이 - 10kg(랜덤과)' }, { k: k.r5, t: '1. (제철)홍귤 산하홍 · 로얄과 - 5kg(가정용 2S~M)' }],
        105: [{ k: k.l5, t: '제주 그린레몬 못난이5kg(랜덤과)' }, { k: k.lm, t: '제주 그린레몬5kg(중소과)' }] } };
    const bots = Object.values(NAME).filter(n => !(o.dropBot || []).includes(n)).map((n, i) => ({ id: 900 + i, name: n, status: '판매중', price: '27,800원' }));
    return { async query(sql, p = []) {
        if (/FROM pricing WHERE start_date/.test(sql)) return { rows: o.noPricing ? [] : [{ id: 1, partner: '대성(시온)', items }] };
        if (/FROM agent_office_config WHERE key = \$1/.test(sql)) { if (p[0] === 'coupang_item_map') return { rows: [{ value: cpMap }] }; if (p[0] === 'cafe24_option_texts') return { rows: [{ value: c24 }] }; return { rows: [] }; }
        if (/FROM bot_products WHERE deleted_at IS NULL/.test(sql)) return { rows: bots };
        if (/^\s*(INSERT|UPDATE|DELETE)/i.test(sql)) throw new Error('쓰기 금지: ' + sql.slice(0, 40));
        throw new Error('가짜 pool 이 모르는 SQL: ' + sql.slice(0, 80));
    } };
}
// cafe24OptKey 를 가짜 글자와 맞추려고 실함수로 열쇠를 다시 셈(가짜 표의 k 를 실열쇠로 덮음)
const PC = require(path.join(__dirname, '..', 'price-check.js'));
function realC24() { const by = {}; const add = (no, t) => (by[no] = by[no] || []).push({ k: PC.cafe24OptKey(t), t });
    add(109, '1. (제철)홍귤 산하홍 · 못난이 - 5kg(랜덤과)'); add(109, '1. (제철)홍귤 산하홍 · 못난이 - 10kg(랜덤과)'); add(109, '1. (제철)홍귤 산하홍 · 로얄과 - 5kg(가정용 2S~M)');
    add(105, '제주 그린레몬 못난이5kg(랜덤과)'); add(105, '제주 그린레몬5kg(중소과)'); return { by }; }
const byNo = (r, no) => r.rows.find(x => x.no === no) || {};

(async () => {
    const DATE = '2026-11-27';
    console.log('① 고정 시험 — 산하홍·레몬 못난이 실글(#1313 꼴) = 9/9');
    const CASES = [
        ['스토어 산하홍 못난이 5kg', N('못난이 - 5kg(랜덤과)'), NAME.s5, {}],
        ['스토어 산하홍 못난이 10kg', N('못난이 - 10kg(랜덤과)'), NAME.s10, {}],
        ['스토어 산하홍 로얄과 5kg(대조)', N('로얄과 - 5kg(가정용 2S~M)'), NAME.r5, {}],
        ['스토어 레몬 못난이 5kg', '과수 및 크기: 제주 그린레몬 못난이5kg(랜덤과)', NAME.l5, {}],
        ['스토어 그린레몬 중소과 5kg(대조)', '과수 및 크기: 제주 그린레몬5kg(중소과)', NAME.lm, {}],
        ['쿠팡 꼴 ① 「상품명, 옵션명」', N('못난이 - 5kg(랜덤과)'), NAME.s5, { coupang: `${SAN}, 홍귤 산하홍 못난이 - 5kg(랜덤과)` }],
        ['쿠팡 꼴 ② 「상품명, 1박스, 옵션명」', N('못난이 - 10kg(랜덤과)'), NAME.s10, { coupang: `${SAN}, 1박스, 홍귤 산하홍 못난이 - 10kg(랜덤과)` }],
        ['쿠팡 레몬 「그린레몬 못난이 5kg 1박스」', '과수 및 크기: 제주 그린레몬 못난이5kg(랜덤과)', NAME.l5, { coupang: `${LEM_CP}, 그린레몬 못난이 5kg 1박스` }],
        ['자사몰 산하홍 못난이 5kg 글', N('못난이 - 5kg(랜덤과)'), NAME.s5, { cafe24: '1. (제철)홍귤 산하홍 · 못난이 - 5kg(랜덤과)' }],
        ['자사몰 레몬 못난이 5kg 글', '과수 및 크기: 제주 그린레몬 못난이5kg(랜덤과)', NAME.l5, { cafe24: '제주 그린레몬 못난이5kg(랜덤과)' }],
    ];
    for (const [label, opt, want, ex] of CASES) {
        const r = await MC.run(fakePool({ c24: realC24() }), { opts: [opt], date: DATE, ...ex });
        const x = r.results[0];
        ok(x.name === want && x.ok === 9 && r.ok === true, `${label} = 9/9 · 이름 ${want.slice(0, 40)}`, x.rows.filter(y => !y.ok));
    }
    console.log('② 여러 옵션 한 번에 · 카드 꼴');
    {
        const r = await MC.run(fakePool({ c24: realC24() }), { opts: [N('못난이 - 5kg(랜덤과)'), '과수 및 크기: 제주 그린레몬 못난이5kg(랜덤과)'], date: DATE });
        ok(r.results.length === 2 && r.ok && /━━━ 매칭 9\/9 · 홍귤 산하홍/.test(r.card) && /━━━ 매칭 9\/9 · 과수 및 크기/.test(r.card) && r.pricing.join() === '1 대성(시온)', '두 옵션 = 두 카드 · 단가표 표시', [r.card.slice(0, 200), r.pricing]);
    }
    console.log('③ 빠진 곳 = 제자리 ✗ + 고칠 곳');
    {
        const r1 = await MC.run(fakePool({ c24: realC24(), dropName: [NAME.s5] }), { opts: [N('못난이 - 5kg(랜덤과)')], date: DATE }), x1 = r1.results[0];
        ok(!byNo(x1, '①').ok && /단가표에 네이버 옵션 글자 그대로/.test(byNo(x1, '①').fix) && !byNo(x1, '②').ok && /pricing-add/.test(byNo(x1, '②').fix) && !r1.ok, '단가표에 이름 없음 = ①·② ✗ · 고칠 곳 = pricing-add', x1.rows.slice(0, 2));
        const r2 = await MC.run(fakePool({ c24: realC24(), cpMap: {} }), { opts: [N('못난이 - 5kg(랜덤과)')], date: DATE }), x2 = r2.results[0];
        ok(!byNo(x2, '⑦').ok && /map/.test(byNo(x2, '⑦').fix) && x2.ok === 8, '쿠팡 연결표에 없음 = ⑦ 만 ✗(8/9)', x2.rows.filter(y => !y.ok));
        const r3 = await MC.run(fakePool({ c24: { by: {} } }), { opts: [N('못난이 - 5kg(랜덤과)')], date: DATE }), x3 = r3.results[0];
        ok(!byNo(x3, '⑧').ok && /05:10/.test(byNo(x3, '⑧').fix) && x3.ok === 8, '자사몰 옵션 글 없음 = ⑧ 만 ✗', x3.rows.filter(y => !y.ok));
        const r4 = await MC.run(fakePool({ c24: realC24(), dropBot: [NAME.s5] }), { opts: [N('못난이 - 5kg(랜덤과)')], date: DATE }), x4 = r4.results[0];
        ok(!byNo(x4, '⑨').ok && x4.ok === 8, '판매현황 줄 없음 = ⑨ 만 ✗', x4.rows.filter(y => !y.ok));
        const ig = { '99999999999': { item_name: '홍귤 산하홍 못난이 - 5kg(랜덤과)', product_name: SAN, ignore: true } };
        const r5 = await MC.run(fakePool({ c24: realC24(), cpMap: ig }), { opts: [N('못난이 - 5kg(랜덤과)')], date: DATE });
        ok(!byNo(r5.results[0], '⑦').ok, '연결표의 ignore(판매중지) 줄은 셈하지 않음');
        const r5b = await MC.run(fakePool({ c24: realC24(), cpMap: { '96402811528': { bot_product_id: 900 } } }), { opts: [N('못난이 - 5kg(랜덤과)')], date: DATE });
        ok(byNo(r5b.results[0], '⑦').ok, '연결표 줄이 판매현황 번호만 가진 꼴(bot=) = 연결됨으로 셈(실연결표 11/27 꼴)', byNo(r5b.results[0], '⑦'));
        const r5c = await MC.run(fakePool({ c24: realC24(), cpMap: { '96402811528': { bot_product_id: 901 } } }), { opts: [N('못난이 - 5kg(랜덤과)')], date: DATE });
        ok(!byNo(r5c.results[0], '⑦').ok, '판매현황 번호가 다른 품목이면 ✗');
        const r6 = await MC.run(fakePool({ c24: realC24() }), { opts: [N('못난이 - 5kg(랜덤과)')], date: DATE, coupang: `${SAN}, 1박스, 홍귤 산하홍 로얄과 - 5kg(가정용 2S~M)` });
        ok(!byNo(r6.results[0], '⑦').ok && /안 읽혀요/.test(byNo(r6.results[0], '⑦').fix), '준 쿠팡 글이 다른 품목으로 읽힘 = ⑦ ✗(연결표에 맞는 줄이 있어도)', byNo(r6.results[0], '⑦'));
        const r7 = await MC.run(fakePool({ c24: realC24() }), { opts: ['아꼼이네 상품선택: 9. 없는 품목 / 상품 및 과수: 없음 - 1kg'], date: DATE }), x7 = r7.results[0];
        ok(x7.name === null && !byNo(x7, '①').ok && x7.ok <= 2, '모르는 글 = ① 미매칭 · 대부분 ✗', x7.rows.map(y => y.no + (y.ok ? '✓' : '✗')).join(''));
    }
    console.log('④ 막이 · 쓰기 0');
    {
        let e1 = null; try { await MC.run(fakePool(), { opts: [], date: DATE }); } catch (e) { e1 = e.message; }
        let e2 = null; try { await MC.run(fakePool(), { opts: ['x'], date: '12/2' }); } catch (e) { e2 = e.message; }
        const src = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8').replace('function detectSize(msg)', 'function detectSizeX(msg)');
        let e3 = null; try { await MC.run(fakePool(), { opts: ['x'], date: DATE }, { appSrc: src }); } catch (e) { e3 = e.message; }
        ok(/하나 이상/.test(e1 || '') && /YYYY-MM-DD/.test(e2 || '') && /표식이 바뀌었어요/.test(e3 || ''), '옵션 없음·날짜 꼴·app.js 표식 바뀜 = 멈춤', [e1, e2, e3]);
        const tool = fs.readFileSync(path.join(__dirname, 'desk', 'match-check.js'), 'utf8');
        ok(!/\b(INSERT|UPDATE|DELETE)\s/i.test(tool.replace(/\/\/.*$/gm, '')), '도구 안에 쓰기 SQL 없음');
    }
    console.log(`\n결과 ${pass}/${pass + fail}`);
    process.exit(fail ? 1 : 0);
})().catch(e => { console.error('검증 중단:', e); process.exit(1); });
