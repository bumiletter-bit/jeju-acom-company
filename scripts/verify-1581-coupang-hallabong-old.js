// #1581-b 검증 — 쿠팡 한라봉 가정용 옛 주문 글(「…, 1박스, 가정용 2.5kg/4kg/9kg」)이 효돈 단가표 줄로 읽히는지 · 다른 글은 HEAD 와 글자 하나 안 다른지
//   읽기만: app.js 실코드(match-check 의 떼어 실행 틀)와 git HEAD 의 app.js 를 같은 입력으로 돌려 비교. DB = 단가표·쿠팡 연결표·쿠팡 보관본 SELECT 뿐(쓰기 0 · 판매처 호출 0).
//   실행: node scripts/verify-1581-coupang-hallabong-old.js [YYYY-MM-DD](기본 2027-01-03)
const path = require('path'), { execSync } = require('child_process');
const ROOT = path.join(__dirname, '..'), MC = require('./desk/match-check.js'), { pool } = require('./desk/_db');
let pass = 0, fail = 0; const ok = (c, t, d) => { c ? pass++ : fail++; console.log((c ? '  ✅ ' : '  ❌ ') + t + (d != null && !c ? ' — ' + String(d).slice(0, 200) : '')); };
(async () => {
    const date = process.argv[2] || '2027-01-03';
    const headSrc = execSync('git show HEAD:public/app.js', { cwd: ROOT, maxBuffer: 64 * 1024 * 1024 }).toString('utf8');
    const cat = await MC.catalogFor(pool, date);
    const mk = async src => { const { P, box } = MC.loadApp(src); box.catalog = { byPartner: cat.byPartner }; await P.aoLoadInvoicePricing(); return P; };
    const NOW = await mk(null), OLD = await mk(headSrc);
    const PN = '제주아꼼이네 제철 한라봉 새콤달콤';
    const conv = (P, reg, vi) => String(P.convertDataCoupang([MC.cpRow(reg, vi)])[0]['옵션정보']);
    const want = { '2.5': '새콤달콤 하우스한라봉 / 상품 및 과수: 한라봉 가정용 - 2.5kg(14과 전후)', '4': '새콤달콤 하우스한라봉 / 상품 및 과수: 한라봉 가정용 - 4kg(25과 전후)', '9': '새콤달콤 하우스한라봉 / 상품 및 과수: 한라봉 가정용 - 9kg(45과 전후)' };
    // ① 옛 글 세 꼴 = 효돈 줄(송장변환 길 = 등록상품명 + 노출상품명 · 중간발주 길 = 노출상품명만)
    for (const w of Object.keys(want)) {
        const vi = `${PN}, 1박스, 가정용 ${w}kg`;
        ok(conv(NOW, PN, vi) === want[w], `송장변환 옛 글 가정용 ${w}kg → 효돈 줄`, conv(NOW, PN, vi));
        ok(NOW.matchProduct(vi) === want[w], `옵션 글만(중간발주 길) 가정용 ${w}kg → 효돈 줄`, NOW.matchProduct(vi));
        ok(/^\[미매칭\]/.test(conv(OLD, PN, vi)), `HEAD 는 가정용 ${w}kg 미매칭이었음(고치기 전 재현)`);
    }
    // ② 넓어지지 않음 = 비슷하지만 다른 글은 HEAD 와 같은 결과(여전히 미매칭)
    const near = ['가정용 10kg', '가정용 3kg', '가정용 5kg', '가정용 4.5kg', '가정용 2.5kg(14과)', '(특가)꼬마 5kg', '(특가)꼬마 9kg', '못난이 5kg', '못난이 10kg', '가정용 4kg 레드향', '선물용 4kg', '가정용 4kg 2박스'];
    for (const t of near) { const vi = `${PN}, 1박스, ${t}`; ok(conv(NOW, PN, vi) === conv(OLD, PN, vi), `「${t}」 = HEAD 와 같음(${/^\[미매칭\]/.test(conv(NOW, PN, vi)) ? '미매칭' : conv(NOW, PN, vi).slice(-24)})`, conv(NOW, PN, vi)); }
    for (const vi of [`${PN}, 2박스, 가정용 4kg`, `제주아꼼이네 제철 천혜향 과즙팡팡, 1박스, 가정용 4kg`, `제주아꼼이네 제철 레드향 알알톡톡, 1박스, 가정용 4kg`, `가정용 4kg`, `한라봉 가정용 4kg`])
        ok(NOW.matchProduct(vi) === OLD.matchProduct(vi), `「${vi.slice(0, 44)}」 = HEAD 와 같음`, NOW.matchProduct(vi));
    // ③ 쿠팡 실제 옵션 글 전수(연결표 글 꼴 + 쿠팡 보관본의 농산물 중량 꼴) = 옛 한라봉 세 꼴 말고는 HEAD 와 같음
    const m = (await pool.query("SELECT value FROM agent_office_config WHERE key='coupang_item_map'")).rows[0].value;
    const texts = new Set();
    for (const e of Object.values(m)) if (e && e.item_name) { texts.add(`${e.product_name}\t${e.product_name}, ${e.item_name}`); texts.add(`${e.product_name}\t${e.product_name}, 1박스, ${e.item_name.replace(/\s*1박스$/, '')}`); }
    const bk = await pool.query("SELECT DISTINCT ON (seller_product_id) before_json FROM coupang_item_backups WHERE kind = 'full' OR before_json ? 'items' ORDER BY seller_product_id, id DESC");
    for (const row of bk.rows) { const j = row.before_json || {}; for (const it of j.items || []) { const w = ((it.attributes || []).find(a => a.attributeTypeName === '농산물 중량') || {}).attributeValueName; if (w && j.sellerProductName) texts.add(`${j.sellerProductName}\t${j.sellerProductName}, 1박스, ${w}`); } }
    let same = 0, diff = [];
    for (const x of texts) { const [reg, vi] = x.split('\t'); const a = conv(NOW, reg, vi), b = conv(OLD, reg, vi); if (a === b) same++; else diff.push(vi + ' → ' + a); }
    ok(diff.every(d => /한라봉 새콤달콤, 1박스, 가정용 (2\.5|4|9)kg → 새콤달콤 하우스한라봉/.test(d)), `쿠팡 옵션 글 ${texts.size}꼴 = 옛 한라봉 가정용 세 꼴 말고 HEAD 와 같음(같음 ${same} · 바뀜 ${diff.length})`, diff.join(' ¦ '));
    // ④ 스토어·자사몰 글 = 단가표 이름 전부 HEAD 와 같음
    const names = Array.from(cat.names || []).length ? Array.from(cat.names) : Object.values(cat.byPartner).flat().map(x => x.name || x);
    ok(names.every(n => NOW.matchProduct('1. ' + n) === OLD.matchProduct('1. ' + n) && NOW.matchProduct(n + ' 2S사이즈로!') === OLD.matchProduct(n + ' 2S사이즈로!')), `단가표 이름 ${names.length}줄(스토어 글 꼴) = HEAD 와 같음`);
    console.log(`\n${fail ? '❌' : '✅'} verify-1581-coupang-hallabong-old ${pass}/${pass + fail}`);
    await pool.end(); process.exit(fail ? 1 : 0);
})().catch(e => { console.error('ERR', e); process.exit(1); });
