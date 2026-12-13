// #1444 검증 — 노지귤 Up 데이 행사 글 「행사★노지귤 3kg로얄과→중량up 4kg」 송장변환·메모함 매칭(public/app.js 카탈로그 1줄 · order-memo.js itemKeyOf 1치환)
//   🔴 실DB 쓰기 0 · 판매처 0 · 실DB 는 읽기만(SELECT) — 4kg 단가 줄·판매현황 줄·쿠팡 연결표·자사몰 옵션 글은 가짜 pool 이 덧씌움(12/14 실제로 넣을 값과 같은 꼴)
//   ① 네 채널 행사 글 꼴 match-check 9/9(스토어·직영몰·쿠팡 새 이름·자사몰) + 쿠팡 승인 늦을 때 옛 3kg 로얄 옵션 = 종전 3kg 줄 그대로
//   ② 전·후 같은 표: 기존 노지 9옵션·타이벡 행사 글·하우스 행사 글 등 = HEAD app.js·order-memo.js 와 결과 같음
//   ③ 말뭉치(실DB 단가표 전 주 이름·판매현황 이름·쿠팡 연결표·자사몰 옵션 글) = 새 글 없는 글은 convertDataSmart·itemKeyOf 결과 HEAD 와 바이트 같음
//   실행: node scripts/verify-1444-match.js
'use strict';
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const ROOT = path.join(__dirname, '..');
const MC = require('./desk/match-check');
const PCK = require(path.join(__dirname, '..', 'price-check.js'));
let pass = 0, fail = 0;
const ok = (n, c, x) => { if (c) pass++; else fail++; console.log((c ? '✅ ' : '❌ ') + n + (!c && x !== undefined ? '  → ' + JSON.stringify(x).slice(0, 600) : '')); };

const N4 = '새콤달콤 노지감귤 / 상품 및 과수: 가정용 - 4kg(로얄과 2S~M)';
const N3 = '새콤달콤 노지감귤 / 상품 및 과수: 가정용 - 3kg(로얄과 2S~M)';
const EV = '행사★노지귤 3kg로얄과→중량up 4kg';
const CP_NEW = '(중량UP) 노지감귤 가정용 4kg(로얄과 2S~M)';
const FAKE_BOT = 990444;

// HEAD 판 파일(같은 폴더에 잠깐 · 끝에 지움 = order-memo 가 ./public/… 을 상대 경로로 부름)
const headSrc = f => execFileSync('git', ['show', 'HEAD:' + f], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 << 20 });
const APP_HEAD = headSrc('public/app.js');
const OM_HEAD_PATH = path.join(ROOT, '.v1444-om-head.js');
fs.writeFileSync(OM_HEAD_PATH, headSrc('order-memo.js'));
const OM_NEW = require(path.join(ROOT, 'order-memo.js'));
const OM_HEAD = require(OM_HEAD_PATH);

(async () => {
    const { pool } = require('./desk/_db');
    try {
        // 읽기만 하는 pool + 12/14 넣을 값 덧씌움
        const fake = {
            query: async (sql, args) => {
                if (!/^\s*SELECT/i.test(sql)) throw new Error('읽기 밖 SQL 막음: ' + sql.slice(0, 40));
                const r = await pool.query(sql, args);
                if (/FROM pricing/.test(sql)) r.rows = r.rows.map(x => x.partner === '대성(시온)' ? Object.assign({}, x, { items: (x.items || []).concat([{ name: N4, price: '7400' }]) }) : x);
                if (/FROM bot_products/.test(sql)) r.rows = r.rows.concat([{ id: FAKE_BOT, name: N4, status: '준비중', price: '' }]);
                if (/agent_office_config/.test(sql) && args && args[0] === 'coupang_item_map' && r.rows[0]) {
                    const m = Object.assign({}, r.rows[0].value); m['96376413372'] = Object.assign({}, m['96376413372'], { item_name: CP_NEW, bot_product_id: FAKE_BOT }); r.rows = [{ value: m }];
                }
                if (/agent_office_config/.test(sql) && args && args[0] === 'cafe24_option_texts' && r.rows[0]) {
                    const v = JSON.parse(JSON.stringify(r.rows[0].value)); const t = '2. (제철)새콤달콤 노지감귤 · ' + EV; (v.by['92'] = v.by['92'] || []).push({ k: PCK.cafe24OptKey(t), t }); /* 열쇠는 05:10 동기화와 같은 함수로 */ r.rows = [{ value: v }];
                }
                return r;
            },
        };
        const DATE = '2026-12-15';
        const STORE = '아꼼이네 상품선택: 2. (제철)새콤달콤 노지감귤 / 상품 및 과수: ' + EV;
        // ① 네 채널
        const runNew = (opts, extra) => MC.run(fake, Object.assign({ date: DATE, opts }, extra || {}), {});
        const r1 = await runNew([STORE]);
        const a = r1.results[0];
        ok('1-1 스토어 행사 글 = 9/9 · 이름 4kg 로얄과 · 대성', a.ok === 9 && a.name === N4 && a.partner === '대성(시온)', a.rows.filter(x => !x.ok));
        ok('1-2 직영몰(같은 옵션 글 꼴 · 같은 함수) = 9/9', (await runNew([STORE])).results[0].ok === 9);
        const r3 = await runNew([STORE], { coupang: '제주아꼼이네 제철 새콤달콤 노지감귤, ' + CP_NEW });
        ok('1-3 쿠팡 새 이름 「' + CP_NEW + '」 = ⑦ 가 그 글로 4kg', r3.results[0].ok === 9 && /--coupang/.test(r3.results[0].rows[6].value), r3.results[0].rows[6]);
        const r4 = await runNew([STORE], { cafe24: '2. (제철)새콤달콤 노지감귤 · ' + EV });
        ok('1-4 자사몰 옵션 글 「2. … · 행사★노지귤…」 = ⑧ 가 그 글로 4kg', r4.results[0].ok === 9 && /--cafe24/.test(r4.results[0].rows[7].value), r4.results[0].rows[7]);
        const r5 = await runNew(['아꼼이네 상품선택: 2. (제철)새콤달콤 노지감귤 / 상품 및 과수: 가정용 - 3kg(로얄과 2S~M)'], { coupang: '제주아꼼이네 제철 새콤달콤 노지감귤, 새콤달콤 노지감귤 가정용 3kg(로얄과 2S~M) 1박스' });
        ok('1-5 쿠팡 승인 늦을 때 옛 3kg 로얄 옵션 = 종전 3kg 줄 그대로 9/9(4kg 은 order_item_swap 몫)', r5.results[0].ok === 9 && r5.results[0].name === N3, r5.results[0].rows.filter(x => !x.ok));
        const r6 = await MC.run(fake, { date: DATE, opts: [STORE] }, { appSrc: APP_HEAD, OM: OM_HEAD });
        ok('1-6 (비교) HEAD 판으로는 같은 글이 [미매칭] = 이번 두 줄이 고친 것', r6.results[0].ok < 9 && /^\[미매칭\]/.test(r6.results[0].rows[0].value), r6.results[0].ok);
        // 변형 = 4kg 또는 [미매칭](다른 품목으로 안 감)
        const VAR = ['행사★노지귤 3kg 로얄과 → 중량up 4kg', '행사★노지귤 3kg로얄과→중량UP 4kg', '행사★노지귤 3kg소과→중량up 4kg', '행사★노지귤 3kg로얄과→중량up 5kg'];
        const rv = await runNew(VAR.map(v => '아꼼이네 상품선택: 2. (제철)새콤달콤 노지감귤 / 상품 및 과수: ' + v));
        const want = [N4, N4, null, N4.replace('4kg', '5kg')];   // 띄어쓰기·대문자 = 같은 4kg · 소과 4kg 은 단가표에 없음 = [미매칭] · 「중량up 5kg」 = 중량up 숫자 규칙대로 5kg 로얄과(종전 파서 그대로 · 타이벡도 같음)
        ok('1-7 변형 4개 = 띄어쓰기·대문자 4kg · 소과 [미매칭] · 중량up 숫자대로(다른 과일·등급으로 안 감)', rv.results.every((x, i) => x.name === want[i] && (want[i] !== null || /^\[미매칭\]/.test(x.rows[0].value))), rv.results.map(x => [x.opt.slice(-30), x.name]));

        // ② 전·후 같은 표
        const KEEP = [
            ...['3kg(로얄과 2S~M)', '3kg(소과 2S미만)', '3kg(중대과 L이상)', '5kg(로얄과 2S~M)', '5kg(소과 2S미만)', '5kg(중대과 L이상)', '10kg(로얄과 2S~M)', '10kg(소과 2S미만)', '10kg(중대과 L이상)'].map(s => '아꼼이네 상품선택: 2. (제철)새콤달콤 노지감귤 / 상품 및 과수: 가정용 - ' + s),
            '아꼼이네 상품선택: 1. (제철)고당도 타이벡감귤 / 상품 및 과수: 행사★타이벡귤 3kg로얄과→중량up 4kg',
            '아꼼이네 상품선택: 1. (제철)고당도 타이벡감귤 / 상품 및 과수: 행사★타이벡귤 5kg중대과→중량up 8kg',
            '아꼼이네 상품선택: 1. (제철)고당도 타이벡감귤 / 상품 및 과수: 가정용 - 3kg(로얄과 2S~M)',
            '아꼼이네 상품선택: 2. (제철)새콤달콤 노지감귤 / 상품 및 과수: (행사) 가정용 - 10kg(로얄과 2S~M)',
            '아꼼이네 상품선택: (제철)고당도 하우스감귤 / 상품 및 과수: 행사★소과 2.5→중량up 4kg',
            '아꼼이네 상품선택: (제철)고당도 하우스감귤 / 상품 및 과수: 행사★로얄과 2.5→중량up 4kg',
            '아꼼이네 상품선택: 3. (제철)과즙팡팡 황금향 / 상품 및 과수: 노지 황금향 가정용 - 5kg(혼합과)',
        ];
        const before = await MC.run(fake, { date: DATE, opts: KEEP }, { appSrc: APP_HEAD, OM: OM_HEAD });
        const after = await MC.run(fake, { date: DATE, opts: KEEP }, {});
        const diff = [];
        before.results.forEach((b, i) => { const n = after.results[i]; const sig = r => JSON.stringify([r.name, r.partner, r.ok, r.rows.map(x => [x.ok, x.value])]); if (sig(b) !== sig(n)) diff.push({ opt: b.opt.slice(-40), before: [b.name, b.ok], after: [n.name, n.ok] }); });
        console.log('   전·후 표:'); before.results.forEach((b, i) => console.log(`   ${b.ok}/9 → ${after.results[i].ok}/9  ${(b.name || b.rows[0].value).slice(0, 70)}`));
        ok('2-1 기존 노지 9옵션·타이벡 행사 2·하우스 행사 2 등 ' + KEEP.length + '줄 = 전·후 결과 같음(아홉 칸 값까지)', diff.length === 0, diff);
        ok('2-2 기존 노지 9옵션은 전후 모두 9/9', after.results.slice(0, 9).every(x => x.ok === 9), after.results.slice(0, 9).map(x => x.ok));

        // ③ 말뭉치 바이트 같음
        const LN = MC.loadApp(), LH = MC.loadApp(APP_HEAD), P_NEW = LN.P, P_HEAD = LH.P;
        const cat = await MC.catalogFor(fake, DATE);
        LN.box.catalog = { byPartner: cat.byPartner }; LH.box.catalog = { byPartner: cat.byPartner };
        const nm = (await pool.query(`SELECT DISTINCT e->>'name' n FROM pricing p, jsonb_array_elements(p.items::jsonb) e WHERE p.start_date >= '2026-06-01'`)).rows.map(x => x.n);
        const bp = (await pool.query(`SELECT name FROM bot_products WHERE deleted_at IS NULL`)).rows.map(x => x.name);
        const cfgv = async k => { const r = await pool.query(`SELECT value FROM agent_office_config WHERE key=$1`, [k]); return r.rows[0] ? r.rows[0].value : {}; };
        const cpm = await cfgv('coupang_item_map'), c24 = await cfgv('cafe24_option_texts');
        const corpus = new Set();
        for (const n of nm.concat(bp)) { if (!n) continue; corpus.add(n); const [h, t] = n.split(' / '); if (t) corpus.add('아꼼이네 상품선택: (제철)' + h + ' / ' + t); }
        for (const e of Object.values(cpm || {})) if (e && e.item_name) corpus.add((e.product_name || '') + ' ' + e.item_name);
        for (const l of Object.values((c24 && c24.by) || {})) for (const x of (l || [])) if (x && x.t) corpus.add('아꼼이네 상품선택: ' + x.t.replace(' · ', ' / 상품 및 과수: '));
        const list = [...corpus].filter(s => !s.includes('노지귤'));
        // 두 판 모두 같은 단가표로 매칭(새 4kg 줄 덧씌운 표)
        await P_NEW.aoLoadInvoicePricing(); await P_HEAD.aoLoadInvoicePricing();
        let dConv = [], dKey = [];
        for (const s of list) {
            const a1 = String((P_HEAD.convertDataSmart([MC.nvRow(s)])[0] || {})['옵션정보']), a2 = String((P_NEW.convertDataSmart([MC.nvRow(s)])[0] || {})['옵션정보']);
            if (a1 !== a2) dConv.push([s, a1, a2]);
            if (OM_HEAD.itemKeyOf(s) !== OM_NEW.itemKeyOf(s)) dKey.push(s);
        }
        ok(`3-1 말뭉치 ${list.length}줄(새 글 없는 것) = convertDataSmart 결과 HEAD 와 같음`, list.length > 100 && dConv.length === 0, dConv.slice(0, 5));
        ok(`3-2 같은 말뭉치 = itemKeyOf 결과 HEAD 와 같음`, dKey.length === 0, dKey.slice(0, 5));
        ok('3-3 itemKeyOf(행사 글) = itemKeyOf(단가표 4kg 이름) · 타이벡 글은 종전 그대로', OM_NEW.itemKeyOf(STORE) === OM_NEW.itemKeyOf(N4) && OM_NEW.itemKeyOf(KEEP[9]) === OM_HEAD.itemKeyOf(KEEP[9]));
        ok('3-4 칸 경계 없는 같은 낱말(손님 메모 글 등)은 안 바꿈', OM_NEW.itemKeyOf('메모 행사★노지귤 3kg로얄과→중량up 4kg 부탁') === OM_HEAD.itemKeyOf('메모 행사★노지귤 3kg로얄과→중량up 4kg 부탁'));
    } finally {
        try { fs.unlinkSync(OM_HEAD_PATH); } catch (_) { /* 이미 없음 */ }
        await pool.end().catch(() => {});
    }
    console.log(`\n${pass}/${pass + fail}`);
    process.exit(fail ? 1 : 0);
})().catch(e => { try { fs.unlinkSync(OM_HEAD_PATH); } catch (_) { } console.error('멈춤:', e); process.exit(1); });
