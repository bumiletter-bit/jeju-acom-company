// #1487 검증 — 발주 메모함 품목 열쇠(order-memo.js itemKeyOf) 레몬 네 옵션 × 네 채널 글 꼴
//   🔴 실DB 쓰기 0 · 서버 기동 0 · 판매처 0 · 네트워크 0(--db 를 주면 실DB 읽기 2번: 발송 전 주문 글 · 그 주 단가표 이름 = SELECT 만)
//   실행: node scripts/verify-1487-memo-lemon.js            (가짜 자료만)
//         node scripts/verify-1487-memo-lemon.js --db       (+ 발송 전 주문 글 전부를 HEAD 판과 견줌)
//   기준 = git show HEAD:order-memo.js(고치기 전 판)를 떼어 같은 글로 돌려 견줌(레몬 주문 글 말고는 글자까지 같아야 함)
'use strict';
const path = require('path'), cp = require('child_process'), Module = require('module');
const ROOT = path.join(__dirname, '..');
let pass = 0, fail = 0;
const ok = (n, c, x) => { c ? pass++ : fail++; console.log((c ? '  ✅ ' : '  ❌ ') + n + (c || x === undefined ? '' : '  → ' + JSON.stringify(x).slice(0, 500))); };
const NEW = require(path.join(ROOT, 'order-memo.js'));
const BASE = process.env.BASE1487 || '22c865b';
const OLD = (() => { const src = cp.execSync(`git show ${BASE}:order-memo.js`, { cwd: ROOT, maxBuffer: 1 << 28 }).toString(); const f = path.join(ROOT, 'order-memo.base1487.js'); const m = new Module(f); m.filename = f; m.paths = Module._nodeModulePaths(ROOT); m._compile(src, f); return m.exports; })();
const K = NEW.itemKeyOf, K0 = OLD.itemKeyOf;

// 단가표 이름(12/21 주 #130 레몬 4줄 그대로)
const P = { '3': '과수 및 크기: 제주 레몬3kg(중소과)', '5': '과수 및 크기: 제주 레몬5kg(중소과)', '10': '과수 및 크기: 제주 레몬10kg(중소과)', 'm5': '과수 및 크기: 제주 레몬 못난이5kg(랜덤과)' };
const O = { '3': '제주 레몬3kg(중소과)', '5': '제주 레몬5kg(중소과)', '10': '제주 레몬10kg(중소과)', 'm5': '제주 레몬 못난이5kg(랜덤과)' };
// 채널 글 꼴(실제 주문 글 꼴: 스토어·직영몰 = order_memo_preorders naver · 쿠팡 = 같은 표 coupang · 자사몰 = cafe24_option_texts 105 + 주문 글 머리)
const FORMS = {
    '스토어·직영몰': o => '과수 및 크기: ' + o,
    '쿠팡(주문 글)': o => '제주아꼼이네 제철 제주레몬 출하, 1박스, ' + o,
    '쿠팡(2박스)': o => '제주아꼼이네 제철 제주레몬 출하, 2박스, ' + o,
    '쿠팡(연결표 꼴)': o => o + ' 1박스',
    '쿠팡(이름 뒤 옵션)': o => '제주아꼼이네 제철 제주레몬 출하 ' + o + ' 1박스',
    '자사몰': o => '제주 레몬 상품 선택=' + o,
    '자사몰(머리 없음)': o => o,
};
console.log('① 레몬 네 옵션 × 채널 글 꼴 = 단가표 줄 열쇠');
for (const [fn, f] of Object.entries(FORMS)) for (const id of Object.keys(O)) ok(`${fn} · ${O[id]}`, K(f(O[id])) === K(P[id]), [f(O[id]), K(f(O[id])), K(P[id])]);

console.log('② 서로 안 섞임(못난이 ≠ 중소과 · 무게 다르면 다름)');
const ids = Object.keys(O);
for (const [fn, f] of Object.entries(FORMS)) { let mix = 0; for (const a of ids) for (const b of ids) if (a !== b && K(f(O[a])) === K(P[b])) mix++; ok(`${fn} = 다른 옵션 줄과 같은 열쇠 0`, mix === 0, mix); }
ok('열쇠 네 개가 서로 다름', new Set(ids.map(i => K(P[i]))).size === 4);
ok('못난이5kg ≠ 5kg(중소과)', K('제주아꼼이네 제철 제주레몬 출하, 1박스, 제주 레몬 못난이5kg(랜덤과)') !== K(P['5']));
ok('등급 글이 다르면 다름(5kg(대과))', K('제주 레몬 상품 선택=제주 레몬5kg(대과)') !== K(P['5']));
ok('무게만 있고 괄호가 없으면 안 걸림', K('제주 레몬 상품 선택=제주 레몬5kg') === K0('제주 레몬 상품 선택=제주 레몬5kg'));
ok('레몬 글이 끝이 아니면 안 걸림(뒤에 다른 글)', K('제주 레몬5kg(중소과) 문 앞에') === K0('제주 레몬5kg(중소과) 문 앞에'));

console.log('③ 그린레몬 옛 글 = 고치기 전과 같음');
for (const t of ['과수 및 크기: 제주 그린레몬3kg(중소과)', '과수 및 크기: 제주 그린레몬 못난이5kg(랜덤과)', '제주아꼼이네 제철 제주레몬 출하, 1박스, 제주 그린레몬5kg(중소과)', '제주 레몬 상품 선택=제주 그린레몬10kg(중소과)', '제주 그린레몬5kg(중소과) 1박스']) ok(t, K(t) === K0(t), [K(t), K0(t)]);

console.log('④ 기존 품목 = 고치기 전(' + BASE + ')과 글자까지 같음');
const KEEP = [
    // 단가표 이름
    P['3'], P['5'], P['10'], P['m5'],
    '새콤달콤 노지감귤 / 상품 및 과수: 가정용 - 5kg(소과 2S미만)', '새콤달콤 노지감귤 / 상품 및 과수: 가정용 - 4kg(로얄과 2S~M)', '고당도 타이벡감귤 / 상품 및 과수: 가정용 - 3kg(로얄과 2S~M)', '고당도 타이벡감귤 / 상품 및 과수: 선물용 - 3kg(로얄과 2S~M)',
    '새콤달콤 하우스한라봉 / 상품 및 과수: 한라봉 선물용 - 3kg(대과 7~13과)', '새콤달콤 하우스한라봉 / 상품 및 과수: 한라봉 선물용 - 5kg(대과 12~22과)',
    '알알톡톡 레드향 / 상품 및 과수: 레드향 가정용 - 2.5kg(10~14과)', '알알톡톡 레드향 / 상품 및 과수: 레드향 가정용 - 4kg(16~21과)', '알알톡톡 레드향 / 상품 및 과수: 레드향 가정용 - 9kg(38~48과)', '알알톡톡 레드향 / 상품 및 과수: 레드향 선물용 - 2kg',
    '홍귤 산하홍 / 상품 및 과수: 로얄과 - 3kg(가정용 2S~M)', '홍귤 산하홍 / 상품 및 과수: 못난이 - 5kg(랜덤과)', '과즙팡팡 황금향 / 상품 및 과수: 황금향 선물용 - 3kg(중대과 7~15과)', '과즙팡팡 황금향 / 상품 및 과수: 황금향 선물용 - 5kg(중대과 13~25과)',
    // 스토어·직영몰 주문 글
    '아꼼이네 상품선택: 1. (제철)새콤달콤 노지감귤 / 상품 및 과수: 가정용 - 5kg(소과 2S미만)', '아꼼이네 상품선택: 2. (제철)고당도 타이벡감귤 / 상품 및 과수: 가정용 - 3kg(로얄과 2S~M) S사이즈로!',
    '아꼼이네 상품선택: 1. (제철)새콤달콤 하우스한라봉 / 상품 및 과수: 한라봉 선물용 - 3kg(대과 7~13과)', '아꼼이네 상품선택: 1. (제철)알알톡톡 레드향 / 상품 및 과수: 레드향 가정용 - 4kg(16~21과)',
    '아꼼이네 상품선택: 2. ★추천 선물세트 / 상품 및 과수: 레드향 선물용 - 2kg', '아꼼이네 상품선택: 2. ★추천 선물세트 / 상품 및 과수: 한라봉 선물용 - 3kg(대과 7~13과)', '아꼼이네 상품선택: 2. ★추천 선물세트 / 상품 및 과수: 한라봉 선물용 - 5kg(대과 12~22과)', '아꼼이네 상품선택: 2. ★추천 선물세트 / 상품 및 과수: 타이벡감귤 선물용 - 3kg(로얄과 2S~M)',
    '아꼼이네 선물세트 상품선택: 4. 알알톡톡 레드향 / 상품 및 과수: 레드향 선물용 - 2kg', '아꼼이네 선물세트 상품선택: 3. 새콤달콤 하우스한라봉 / 상품 및 과수: 한라봉 선물용 - 3kg(대과 7~13과)', '아꼼이네 선물세트 상품선택: 2. 과즙팡팡 황금향 / 상품 및 과수: 황금향 선물용 - 5kg(중대과 13~25과)',
    '아꼼이네 상품선택: 3. (제철)과즙팡팡 황금향 / 상품 및 과수: 황금향 선물용 - 3kg(중대과 7~15과)', '아꼼이네 상품선택: 1. (제철)홍귤 산하홍 / 상품 및 과수: 로얄과 - 3kg(가정용 2S~M)',
    '아꼼이네 상품선택: 1. (제철)새콤달콤 노지감귤 / 상품 및 과수: 행사★노지귤 3kg로얄과→중량up 4kg', '과수 및 크기: 체험 없이 입장만(시식 무제한)',
    // 자사몰 주문 글
    '제주 감귤 상품 선택=1. (제철)고당도 타이벡감귤 · 가정용 - 3kg(로얄과 2S~M)', '제주도 제철 레드향 최고급 가정용 못난이 상품 선택=1. (제철)알알톡톡 레드향 · 레드향 선물용 - 2kg', '제주도 제철 레드향 최고급 가정용 못난이 상품 선택=2. ★추천 선물세트 · 한라봉 선물용 - 3kg(대과 7~13과)', '혼합 과일 선물세트 상품 선택=4. 알알톡톡 레드향 · 레드향 선물용 - 2kg',
    '제주 감귤 체험 농장 방문 아꼼이네 귤따기 시식 상품 선택=체험 없이 입장만(시식 무제한)',
    // 쿠팡 주문 글(레몬 아님 = 그대로)
    '제주아꼼이네 제철 새콤달콤 노지감귤, 1박스, 새콤달콤 노지감귤 가정용 5kg(소과 2S미만)', '제주아꼼이네 제철 새콤달콤 노지감귤, 1박스, 새콤달콤 노지감귤 가정용 10kg(로얄과 2S~M)', '제주아꼼이네 제철 레드향 알알톡톡, 1박스, 알알톡톡 레드향 레드향 선물용-2kg', '제주아꼼이네 제철 하우스한라봉, 1박스, 새콤달콤 하우스한라봉 한라봉 선물용-3kg(대과 7~13과)',
    // 손 글
    '', '레몬', '레몬 5kg', '귤 · 한라봉', '타이벡 3kg 로얄', '제주 레몬5kg(중소과) / 메모', '메모: 제주 레몬5kg(중소과) 말고 3kg 로',
];
{ const diff = KEEP.filter(t => K(t) !== K0(t)); ok(`${KEEP.length}꼴 전부 같음`, diff.length === 0, diff.map(t => [t, K0(t), K(t)])); }
{ const lemonOrder = [].concat(...Object.entries(FORMS).filter(([n]) => n !== '스토어·직영몰').map(([, f]) => ids.map(i => f(O[i])))); const ch = lemonOrder.filter(t => K(t) !== K0(t)); ok(`바뀐 것 = 레몬 주문 글뿐(${ch.length}/${lemonOrder.length}꼴 · 전에는 단가표 열쇠와 달랐음)`, ch.length === lemonOrder.length && lemonOrder.every(t => !ids.some(i => K0(t) === K0(P[i])))); }

(async () => {
    if (process.argv.includes('--db')) {
        console.log('⑤ 실DB 읽기 — 발송 전 주문 글 전부 전/후 · 12/21 주 단가표 이름');
        const M = require(path.join(ROOT, 'scripts', 'desk', '_mall'));
        const od = (await M.pool.query(`SELECT channel, option_text, count(*)::int n FROM order_memo_preorders WHERE miss = 0 GROUP BY 1, 2 ORDER BY 1, 2`)).rows;
        const pr = (await M.pool.query(`SELECT id, items FROM pricing WHERE start_date <= DATE '2026-12-21' AND end_date >= DATE '2026-12-21' ORDER BY id`)).rows;
        const names = []; for (const p of pr) { const it = typeof p.items === 'string' ? JSON.parse(p.items) : p.items; (Array.isArray(it) ? it : Object.values(it || {})).forEach(x => { if (x && x.name) names.push(String(x.name)); }); }
        const k1 = new Set(names.map(K)), k0 = new Set(names.map(K0));
        ok(`단가표 ${pr.map(p => '#' + p.id).join('·')} 이름 ${names.length}줄 = 열쇠 전부 전과 같음`, names.every(n => K(n) === K0(n)));
        let same = 0; const ch = [];
        for (const o of od) { const a = K0(o.option_text), b = K(o.option_text); if (a === b) same++; else ch.push(o); console.log(`     ${k0.has(a) ? '✓' : '✗'} → ${k1.has(b) ? '✓' : '✗'}${a === b ? '' : ' (바뀜)'} | ${o.channel} ${o.n}건 | ${o.option_text}`); }
        ok(`발송 전 주문 글 ${od.length}종: 같음 ${same} · 바뀜 ${ch.length} = 바뀐 것은 전부 레몬 글`, ch.every(o => /레몬/.test(o.option_text)), ch.map(o => o.option_text));
        ok('✓ 였다가 ✗ 된 것 0', od.every(o => !(k0.has(K0(o.option_text)) && !k1.has(K(o.option_text)))));
        ok('레몬 주문 글은 전부 ✓', od.filter(o => /레몬/.test(o.option_text)).every(o => k1.has(K(o.option_text))), od.filter(o => /레몬/.test(o.option_text) && !k1.has(K(o.option_text))).map(o => o.option_text));
        const left = od.filter(o => !k1.has(K(o.option_text))); console.log('     남은 ✗ ' + left.length + '종: ' + left.map(o => o.channel + ' | ' + o.option_text).join(' ‖ '));
        await M.pool.end().catch(() => { });
    }
    console.log(`\n결과: 통과 ${pass} · 실패 ${fail}`); console.log(`${pass}/${pass + fail}`);
    process.exit(fail ? 1 : 0);
})().catch(e => { console.error('멈춤', e.message); process.exit(1); });
