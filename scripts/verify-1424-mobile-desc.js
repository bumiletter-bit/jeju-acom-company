// #1424 검증 — 자사몰 상세 쓰기(bulk-detail)가 모바일 따로 쓰는 상품(separated_mobile_description 'T')에만 모바일 설명을 같이 넣는지
//   server.js 의 실코드 c24DetailPut 을 떼어 가짜 cafe24(apiGet·apiReq)로 돌림 · DB 0 · 카페24 호출 0 · 서버 기동 0
//   node scripts/verify-1424-mobile-desc.js
'use strict';
const fs = require('fs'), path = require('path'), { execSync } = require('child_process');
const ROOT = path.join(__dirname, '..');
const src = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ✓ ' + m); } else { fail++; console.log('  ✗ ' + m); } };

// 1. 실코드 떼기
const m = src.match(/async function c24DetailPut\(no, html\) \{[\s\S]*?\r?\n\}\r?\n/);
ok(!!m, 'server.js 에서 c24DetailPut 을 찾음');
if (!m) { console.log(`결과 ${pass}/${pass + fail}`); process.exit(1); }
ok((src.match(/c24DetailPut\(/g) || []).length === 2, '정의 1 + 부르는 곳 1(bulk-detail 한 곳)');
ok(/row\.mobile = await c24DetailPut\(Number\(c24no\), html\);/.test(src), 'bulk-detail 이 결과 줄 row.mobile 에 한마디를 담음');
ok(!/request: \{ description: html \} \}\);/.test(src.slice(src.indexOf("req.action === 'bulk-detail'"), src.indexOf("req.action === 'bulk-image'"))), 'bulk-detail 안에 종전 직접 PUT 줄이 남지 않음');

function load(fake) { return new Function('cafe24', m[0] + '\nreturn c24DetailPut;')(fake); }
function fakeOf(getImpl) { const calls = []; return { calls, cafe24: { apiGet: async (p, q) => { calls.push({ t: 'GET', p, q }); return getImpl(p, q); }, apiReq: async (meth, p, body) => { calls.push({ t: meth, p, body }); return { product: {} }; } } }; }
const HTML = '<style>.akm-det{}</style><div class="akm-det"><img src="https://shop-phinf.pstatic.net/x.png" referrerpolicy="no-referrer">\n<div class="akm-txt">글 "따옴표" &amp; 한글</div></div>';
// 종전(HEAD) 요청 꼴 = server.js 15340 { shop_no: 1, request: { description: html } }
const OLD = no => JSON.stringify({ t: 'PUT', p: `/api/v2/admin/products/${no}`, body: { shop_no: 1, request: { description: HTML } } });

(async () => {
    console.log('■ 분리 T');
    { const f = fakeOf(() => ({ product: { product_no: 92, separated_mobile_description: 'T' } })); const r = await load(f.cafe24)(92, HTML);
      ok(f.calls.length === 2 && f.calls[0].t === 'GET' && f.calls[1].t === 'PUT', '읽기 1 → 쓰기 1');
      ok(f.calls[0].p === '/api/v2/admin/products/92' && f.calls[0].q.fields === 'product_no,separated_mobile_description', '읽기 = 그 상품·분리 칸만');
      const rq = f.calls[1].body.request; ok(f.calls[1].body.shop_no === 1, 'shop_no 1');
      ok(rq.description === HTML && rq.mobile_description === HTML, 'PC·모바일 설명 = 같은 글(바이트)');
      ok(Object.keys(rq).sort().join() === 'description,mobile_description', '요청 칸은 두 개뿐(가격·품목·진열 칸 없음)');
      ok(r === 'PC·모바일 같이', '결과 한마디 = PC·모바일 같이'); }
    console.log('■ 분리 F');
    { const f = fakeOf(() => ({ product: { product_no: 91, separated_mobile_description: 'F' } })); const r = await load(f.cafe24)(91, HTML);
      ok(f.calls.length === 2, '읽기 1 → 쓰기 1');
      ok(JSON.stringify(f.calls[1]) === OLD(91), '쓰기 요청 = 종전 요청과 바이트 같음(모바일 칸 없음)');
      ok(r === 'PC만(모바일 따로 안 씀)', '결과 한마디 = PC만'); }
    console.log('■ 분리 여부 읽기 실패(오류)');
    { const f = fakeOf(() => { const e = new Error('api_failed'); e.status = 500; throw e; }); const r = await load(f.cafe24)(100, HTML);
      ok(JSON.stringify(f.calls[1]) === OLD(100), '쓰기 요청 = 종전 그대로(PC 만)');
      ok(/^🔴/.test(r), '결과 한마디가 🔴 로 시작'); }
    console.log('■ 분리 칸이 비어 옴·모르는 값');
    for (const [label, g] of [['칸 없음', { product: { product_no: 5 } }], ['product 없음', {}], ['소문자 t', { product: { separated_mobile_description: 't' } }]]) {
      const f = fakeOf(() => g); const r = await load(f.cafe24)(5, HTML);
      ok(JSON.stringify(f.calls[1]) === OLD(5) && /^🔴/.test(r), label + ' → PC 만 · 🔴'); }
    console.log('■ 쓰기 실패');
    { const f = fakeOf(() => ({ product: { separated_mobile_description: 'T' } })); f.cafe24.apiReq = async () => { const e = new Error('x'); e.reason = 'put_failed'; throw e; };
      let thrown = null; try { await load(f.cafe24)(92, HTML); } catch (e) { thrown = e; }
      ok(thrown && thrown.reason === 'put_failed', '쓰기 오류는 그대로 던짐 → bulk-detail 이 종전처럼 row.error 로 적음'); }
    console.log('■ apply-428-c24detail.js 마지막 줄');
    { const s = fs.readFileSync(path.join(ROOT, 'scripts/apply-428-c24detail.js'), 'utf8');
      const fm = s.match(/const mobRed = .*\r?\n\s*console\.log\(\(bad\.length.*\);/); ok(!!fm, '마지막 줄 코드를 찾음');
      if (fm) { const run = rows => { const out = []; const bad = rows.filter(r => !r.ok); const okN = rows.length - bad.length; new Function('rows', 'bad', 'okN', 'console', fm[0])(rows, bad, okN, { log: x => out.push(x) }); return out[0]; };
        ok(run([{ ok: true, c24_no: 92, mobile: 'PC·모바일 같이' }, { ok: true, c24_no: 91, mobile: 'PC만(모바일 따로 안 씀)' }]) === '✅ 카페24 상세 2/2 성공', '🔴 없으면 종전 마지막 줄과 같음');
        const l = run([{ ok: true, c24_no: 100, mobile: '🔴 모바일 따로 쓰는지 못 읽음 — PC 만 바뀜 · 폰 화면 확인' }, { ok: true, c24_no: 92, mobile: 'PC·모바일 같이' }]);
        ok(/^✅ 카페24 상세 2\/2 성공 · 🔴 모바일 설명 확인 못 함\(PC 만 바뀜\): c100$/.test(l), '🔴 상품이 있으면 마지막 줄에 🔴 + 상품 번호 → mall-sync ⑤ 에 보임'); } }
    console.log('■ mall-sync ⑤ 가 마지막 줄을 그대로 씀');
    { const s = fs.readFileSync(path.join(ROOT, 'scripts/desk/mall-sync.js'), 'utf8'); ok(/'⑤ 카페24 상세: ' \+ \(cdOk \? tail\(cd\.out, 1\)\[0\]/.test(s), "mall-sync ⑤ = apply-428 출력 마지막 줄"); }
    console.log('■ 종전(HEAD) 코드 대조');
    { let head = ''; try { head = execSync('git show HEAD:server.js', { cwd: ROOT, maxBuffer: 64 * 1024 * 1024 }).toString('utf8'); } catch (e) { /* git 없음 */ }
      ok(head.includes("await cafe24.apiReq('PUT', `/api/v2/admin/products/${Number(c24no)}`, { shop_no: 1, request: { description: html } });"), 'HEAD 의 종전 요청 꼴 = 이 검증의 OLD 와 같음'); }
    console.log(`결과 ${pass}/${pass + fail}`); process.exit(fail ? 1 : 0);
})().catch(e => { console.log('ERR', e.message); process.exit(2); });
