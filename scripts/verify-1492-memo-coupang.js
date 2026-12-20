// #1492 검증 — 발주 메모함 쿠팡 주문 글 품목 열쇠(order-memo.js itemKeyOfOrder)
//   🔴 실DB 쓰기 0 · 서버 기동 0 · 판매처 0 · 네트워크 0(DB 읽기만: 그 날짜 단가표 이름 · 발송 전 주문 글 · 쿠팡 연결표·옵션 보관본 이름 · 최근 30일 쿠팡 발송안내 글(created_at 색인 + 좁은 칸))
//   실행: node scripts/verify-1492-memo-coupang.js [--date 2026-12-21]
//   기준 = 쿠팡 채널 글만 바뀌고(단가표 한 줄에 품목·용도·무게·등급 넷이 다 맞고 기존 매칭기도 같은 줄일 때만) 그 밖의 글·채널은 itemKeyOf 그대로
'use strict';
const path = require('path');
const ROOT = path.join(__dirname, '..');
require(path.join(ROOT, 'node_modules', 'dotenv')).config({ path: path.join(ROOT, '.env') });
const { Pool } = require(path.join(ROOT, 'node_modules', 'pg'));
const OM = require(path.join(ROOT, 'order-memo.js'));
const K = OM.itemKeyOf, KO = OM.itemKeyOfOrder;
const arg = (n, d) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : d; };
const DATE = arg('--date', '2026-12-21');
let pass = 0, fail = 0;
const ok = (n, c, x) => { c ? pass++ : fail++; console.log((c ? '  ✅ ' : '  ❌ ') + n + (c || x === undefined ? '' : '  → ' + JSON.stringify(x).slice(0, 600))); };

(async () => {
    const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false }, max: 2 });
    try {
        const pr = await pool.query(`SELECT id, items FROM pricing WHERE start_date <= $1::date AND end_date >= $1::date`, [DATE]);
        const cat = new Set(); pr.rows.forEach(r => (r.items || []).forEach(it => it && it.name && cat.add(String(it.name))));
        const keyOfName = new Map([...cat].map(n => [K(n), n]));
        console.log(`단가표 ${DATE} = #${pr.rows.map(r => r.id).join('·#')} · 이름 ${cat.size}`);
        const cp30 = (await pool.query(`SELECT guide_opt AS t, max(product_name) AS pn, count(*)::int AS n FROM lms_guide_log WHERE created_at > now() - interval '30 days' AND order_key LIKE 'cp:%' AND guide_opt IS NOT NULL GROUP BY 1 ORDER BY 1`)).rows;
        const pre = (await pool.query(`SELECT channel, option_text AS t, count(*)::int AS n FROM order_memo_preorders WHERE miss = 0 AND option_text IS NOT NULL GROUP BY 1, 2 ORDER BY 1, 2`)).rows;
        const map = ((await pool.query(`SELECT value FROM agent_office_config WHERE key = 'coupang_item_map'`)).rows[0] || {}).value || {};
        const bk = (await pool.query(`SELECT DISTINCT ON (seller_product_id) seller_product_id, before_json FROM coupang_item_backups ORDER BY seller_product_id, id DESC`)).rows;

        // 쿠팡 판매 옵션 글(연결표 이름 + 보관본 이름) → 주문 글 꼴 「등록상품명, 1박스, 옵션」
        const strip1 = s => String(s || '').replace(/\s*\d+박스$/, '').trim();
        const listing = new Map();
        for (const [vid, e] of Object.entries(map)) if (e && e.product_name && e.item_name) listing.set(`${e.product_name}, 1박스, ${strip1(e.item_name)}`, { src: 'map ' + vid + (e.ignore ? ' IGN' : '') });
        for (const b of bk) { const j = typeof b.before_json === 'string' ? JSON.parse(b.before_json) : (b.before_json || {}); const nm = j.sellerProductName || (j.data && j.data.sellerProductName); (j.items || (j.data && j.data.items) || []).forEach(it => { if (nm && it && it.itemName) { const t = `${nm}, 1박스, ${strip1(it.itemName)}`; if (!listing.has(t)) listing.set(t, { src: 'backup ' + it.vendorItemId }); } }); }

        console.log('\n① 최근 30일 쿠팡 주문 글(발송안내 기록) 전/후');
        let same = 0, fixed = 0, worse = 0; const fixRows = [], leftRows = [];
        for (const r of cp30) {
            const a = K(r.t), b = KO(r.t, 'coupang', cat), wasOk = keyOfName.has(a), nowOk = keyOfName.has(b);
            if (a === b) same++;
            if (wasOk && !nowOk) worse++;
            if (wasOk && a !== b) worse++;
            if (!wasOk && nowOk) { fixed++; fixRows.push([r.n, r.t, keyOfName.get(b), r.pn]); }
            if (!nowOk) leftRows.push([r.n, r.t]);
        }
        ok(`글 ${cp30.length}종(${cp30.reduce((s, r) => s + r.n, 0)}건) · ✓ 였던 것이 바뀌거나 ✗ 된 것 0`, worse === 0, worse);
        console.log(`     ✗→✓ ${fixed}종 · 그대로 ${same}종`);
        fixRows.forEach(([n, t, nm, pn]) => console.log(`     ✗→✓ ${n}건 | ${t.split(', 1박스, ')[1] || t}  ⇒  ${nm}${pn && pn !== nm ? '   (발송안내 상품 ' + pn + ')' : ''}`));
        const pnHit = fixRows.filter(([, , nm, pn]) => pn && cat.has(pn));
        ok(`✗→✓ 가 그 주문의 발송안내 상품 이름(단가표에 있는 것)과 모두 같음 ${pnHit.length}종`, pnHit.every(([, , nm, pn]) => nm === pn), pnHit.filter(([, , nm, pn]) => nm !== pn));
        leftRows.forEach(([n, t]) => console.log(`     남은 ✗ ${n}건 | ${t}`));
        ok('남은 ✗ = 단가표에 그 품목 줄이 없는 지난 철·행사 글뿐(황금향·그린레몬·레드키위·중량UP·행사)', leftRows.every(([, t]) => /황금향|그린레몬|레드키위|중량\s*UP|행사|특가/i.test(t)), leftRows);

        console.log('\n② 쿠팡 판매 옵션 글(연결표·보관본) = 맞는 줄 열쇠 또는 그대로');
        let mapped = 0, kept = 0, wrong = 0; const keyBy = new Map();
        for (const [t, x] of listing) {
            const b = KO(t, 'coupang', cat), nm = keyOfName.get(b);
            if (nm) { const opt = t.split(', 1박스, ')[1]; const okTp = OM.itemKeyOfOrder === KO; mapped++; if (!keyBy.has(b)) keyBy.set(b, []); keyBy.get(b).push(opt + ' [' + x.src + ']'); }
            else kept++;
            if (b !== K(t) && !nm) wrong++;
        }
        ok(`옵션 글 ${listing.size}종 · 바뀐 것은 전부 단가표 줄 열쇠(${mapped}) · 그대로 ${kept}`, wrong === 0, wrong);
        const multi = [...keyBy].filter(([k, v]) => new Set(v.map(s => { const o = s.replace(/\s*\[.*$/, ''); const reg = [...listing.keys()].find(t => t.endsWith(', 1박스, ' + o)).split(', 1박스, ')[0]; return OM.cpTuple(o, reg); })).size > 1);
        ok('한 단가표 줄에 모인 옵션 글은 모두 품목·용도·무게·등급이 같은 글(같은 옵션의 다른 표기·숨긴 중복)', multi.length === 0, multi);
        const tpBad = [...keyBy].filter(([k, v]) => v.some(s => { const o = s.replace(/\s*\[.*$/, ''); const reg = [...listing.keys()].find(t => t.endsWith(', 1박스, ' + o)).split(', 1박스, ')[0]; return OM.cpTuple(o, reg) !== OM.cpTuple(keyOfName.get(k), null); }));
        ok('바뀐 열쇠의 단가표 줄 = 그 글과 품목·용도·무게·등급 넷 다 같음', tpBad.length === 0, tpBad);
        [...keyBy].forEach(([k, v]) => console.log(`     ${keyOfName.get(k)}  ⇐  ${v.join(' | ')}`));

        console.log('\n③ 틀리게 붙으면 안 되는 쌍(일부러 바꾼 글 = 원래 줄 열쇠로 가지 않음 · 가면 그 바뀐 값의 줄일 때만)');
        const tupOf = name => { const m = /^(.*?) \/ 상품 및 과수: (.*)$/.exec(name); return m ? m[2] : name; };
        const SW = [[/가정용/, '선물용'], [/선물용/, '가정용'], [/로얄과/, '중대과'], [/로얄과/, '소과'], [/중대과/, '소과'], [/소과/, '로얄과'], [/\b3kg/, '5kg'], [/\b5kg/, '10kg'], [/\b10kg/, '3kg'], [/노지감귤/, '타이벡감귤'], [/타이벡감귤/, '노지감귤'], [/홍귤 산하홍/, '새콤달콤 노지감귤'], [/레몬 못난이5kg\(랜덤과\)/, '레몬5kg(중소과)'], [/레몬5kg\(중소과\)/, '레몬 못난이5kg(랜덤과)'], [/2S~M/, 'L이상']];
        let bad = 0, tried = 0; const badRows = [];
        for (const [t, x] of listing) {
            const b0 = KO(t, 'coupang', cat); if (!keyOfName.has(b0)) continue;
            const [reg, opt] = [t.split(', 1박스, ')[0], t.split(', 1박스, ')[1]];
            for (const [re, to] of SW) {
                if (!re.test(opt)) continue;
                const v = opt.replace(re, to); if (v === opt) continue;
                tried++;
                const tv = `${reg}, 1박스, ${v}`, bv = KO(tv, 'coupang', cat);
                if (bv === b0) { bad++; badRows.push([opt, '→', v, '같은 열쇠']); continue; }
                if (keyOfName.has(bv) && bv !== K(tv)) {   // 바뀐 글이 다른 줄로 갔으면 그 줄이 바뀐 값과 같은 줄이어야(같은 판정 다시 = 넷이 다 같음)
                    const nm = keyOfName.get(bv), want = KO(`${reg}, 1박스, ${tupOf(nm).replace(/\s*-\s*/, ' ')}`, 'coupang', cat);
                    if (!new RegExp(to.replace(/[()]/g, '\\$&')).test(nm.replace(/ - /g, ' ')) && !new RegExp(to.replace(/[()]/g, '\\$&')).test(nm)) { bad++; badRows.push([opt, '→', v, '⇒', nm]); }
                    void want;
                }
            }
        }
        ok(`바꾼 글 ${tried}개 · 원래 줄로 붙은 것·바뀐 값과 다른 줄로 붙은 것 0`, bad === 0 && tried > 20, { bad, tried, badRows: badRows.slice(0, 8) });
        const NEG = [
            '제주아꼼이네 제철 새콤달콤 노지감귤, 1박스, 새콤달콤 노지감귤 선물용 5kg(로얄과 2S~M)',
            '제주아꼼이네 제철 고당도 타이벡감귤, 1박스, (행사) 타이벡감귤 가정용 5kg(로얄과 2S~M)',
            '제주아꼼이네 제철 고당도 타이벡감귤, 1박스, (중량UP) 타이벡감귤 가정용 4kg(로얄과 2S~M)',
            '제주아꼼이네 제철 새콤달콤 노지감귤, 1박스, (행사) 노지감귤 가정용 10kg(로얄과 2S~M)',
            '제주아꼼이네 제철 새콤달콤 레드키위, 1박스, 5kg 로얄과',
            '제주아꼼이네 제철 제주레몬 출하, 1박스, 그린레몬 중소과 5kg',
            '제주아꼼이네 제철 과일 선물세트 혼합세트, 1박스, 한라봉/카라향 2종세트 3kg',
            '제주아꼼이네 제철 새콤달콤 노지감귤, 1박스, 새콤달콤 노지감귤 가정용(로얄과 2S~M)',
            '제주아꼼이네 제철 새콤달콤 노지감귤, 1박스, 새콤달콤 노지감귤 가정용 3kg 5kg(로얄과 2S~M)',
        ];
        if (![...cat].some(n => /황금향/.test(n))) NEG.push('제주아꼼이네 제철 과즙팡팡 황금향 출하, 1박스, 노지 황금향 가정용 - 5kg(혼합과)');   // 단가표에 황금향 줄이 없는 날만 「그대로」 기대(12/21 표는 발송 전 황금향 주문 때문에 줄이 남아 있음 = 맞는 줄로 감)
        NEG.forEach(t => ok('그대로 · ' + t.split(', 1박스, ')[1], KO(t, 'coupang', cat) === K(t), [KO(t, 'coupang', cat)]));
        const p5 = KO('제주아꼼이네 제철 제주레몬 출하, 1박스, 제주 레몬5kg(중소과)', 'coupang', cat), pm5 = KO('제주아꼼이네 제철 제주레몬 출하, 1박스, 제주 레몬 못난이5kg(랜덤과)', 'coupang', cat);
        ok('레몬 못난이5kg ≠ 레몬5kg(중소과) 열쇠', p5 !== pm5 && keyOfName.has(p5) && keyOfName.has(pm5), [p5, pm5]);

        console.log('\n④ 쿠팡 밖 채널·현금 줄 글 = itemKeyOf 와 글자까지 같음');
        let diff = 0; const diffRows = [];
        for (const r of pre) { const ch = r.channel === 'coupang' ? 'naver' : r.channel; if (KO(r.t, ch, cat) !== K(r.t)) { diff++; diffRows.push([r.channel, r.t]); } }
        for (const r of pre.filter(r => r.channel !== 'coupang')) if (KO(r.t, r.channel, cat) !== K(r.t)) { diff++; diffRows.push([r.channel, r.t]); }
        for (const t of [...listing.keys(), ...cp30.map(r => r.t)]) for (const ch of ['naver', 'cafe24', undefined, '']) if (KO(t, ch, cat) !== K(t)) { diff++; diffRows.push([ch, t]); }
        for (const n of cat) for (const ch of ['naver', 'cafe24', 'coupang']) if (KO(n, ch, cat) !== K(n)) { diff++; diffRows.push([ch, n]); }
        ['새콤달콤 노지감귤 가정용 5kg 소과', '노지 5kg 로얄 2박스', '타이벡 3kg', '레드향 선물 2kg', '그린레몬 3kg'].forEach(t => { if (KO(t, 'naver', cat) !== K(t) || KO(t, 'coupang', cat) !== K(t)) { diff++; diffRows.push(['손 글', t]); } });
        ok(`발송 전 주문 ${pre.length}종(쿠팡 밖 ${pre.filter(r => r.channel !== 'coupang').length}) · 쿠팡 글을 다른 채널로 · 단가표 이름 ${cat.size} · 현금 줄 손 글 = 바뀐 것 0`, diff === 0, diffRows.slice(0, 6));
        ok('단가표 없이 부르면(catalog 없음) 쿠팡 글도 그대로', cp30.every(r => KO(r.t, 'coupang', null) === K(r.t) && KO(r.t, 'coupang', new Set()) === K(r.t)));

        console.log('\n⑤ 발송 전 쿠팡 주문(지금 표) 전/후');
        for (const r of pre.filter(r => r.channel === 'coupang')) { const a = K(r.t), b = KO(r.t, 'coupang', cat); console.log(`     ${keyOfName.has(a) ? '✓' : '✗'} → ${keyOfName.has(b) ? '✓' : '✗'} | ${r.n}건 | ${r.t}`); }
        ok('발송 전 쿠팡 주문 글 전부 ✓', pre.filter(r => r.channel === 'coupang').every(r => keyOfName.has(KO(r.t, 'coupang', cat))));

        console.log('\n⑥ 배지(indivBadge item_diff)·짝 후보(pairHint) 실제 판정');
        const num = '01000001492', opt = '제주아꼼이네 제철 새콤달콤 노지감귤, 1박스, 새콤달콤 노지감귤 가정용 5kg(소과 2S미만)', nm = '새콤달콤 노지감귤 / 상품 및 과수: 가정용 - 5kg(소과 2S미만)';
        const cash = (item, qty) => ({ id: 1, entry_id: 1, kind: 'cash', state: 'open', sure: true, cells: ['', num, '', '', item, String(qty), '01099990000', '', '', '', num] });
        const line = { line_key: num, plat: '쿠팡' };
        const ord = [{ channel: 'coupang', buyer_digits: num, option_text: opt, qty: 1 }];
        ok('맞는 단가표 줄 하나 = 「품목 다름」 안 뜸', (() => { const b = OM.indivBadge(line, [cash(nm, 1)], ord, DATE, { catalog: cat }); return b.state === 'ok' && !b.item_diff; })(), OM.indivBadge(line, [cash(nm, 1)], ord, DATE, { catalog: cat }));
        ok('종전(단가표 없이 = 고치기 전 꼴)은 「품목 다름」', (() => { const b = OM.indivBadge(line, [cash(nm, 1)], ord, DATE, {}); return b.state === 'ok' && b.item_diff === true; })());
        ok('무게가 다른 줄(10kg)이면 여전히 「품목 다름」', (() => { const b = OM.indivBadge(line, [cash('새콤달콤 노지감귤 / 상품 및 과수: 가정용 - 10kg(소과 2S미만)', 1)], ord, DATE, { catalog: cat }); return b.state === 'ok' && b.item_diff === true; })());
        ok('등급이 다른 줄(로얄과)이면 여전히 「품목 다름」', (() => { const b = OM.indivBadge(line, [cash('새콤달콤 노지감귤 / 상품 및 과수: 가정용 - 5kg(로얄과 2S~M)', 1)], ord, DATE, { catalog: cat }); return b.item_diff === true; })());
        ok('스토어 줄(네이버 주문)은 종전 그대로', (() => { const b = OM.indivBadge({ line_key: num, plat: '네이버' }, [cash(nm, 1)], [{ channel: 'naver', buyer_digits: num, option_text: '아꼼이네 상품선택: 2. (제철)새콤달콤 노지감귤 / 상품 및 과수: 가정용 - 5kg(소과 2S미만)', qty: 1 }], DATE, { catalog: cat }); return b.state === 'ok' && !b.item_diff; })());
        const h1 = OM.pairHint([{ option: opt, qty: 1, channel: 'coupang' }], [cash(nm, 1)], num, { catalog: cat });
        ok('짝 후보 = 이미 짝 된 주소 줄로 셈(남은 0)', h1.short === 0 && h1.paired_boxes === 1, h1);
        const h0 = OM.pairHint([{ option: opt, qty: 1 }], [cash(nm, 1)], num);
        ok('짝 후보(단가표 없이 부름) = 종전 그대로(남은 1)', h0.short === 1, h0);
    } finally { await pool.end(); }
    console.log(`\n결과: 통과 ${pass} · 실패 ${fail}`);
    console.log(`${pass}/${pass + fail}`);
    process.exit(fail ? 1 : 0);
})().catch(e => { console.error('오류', e); process.exit(2); });
