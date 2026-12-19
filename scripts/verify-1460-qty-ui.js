// #1460 검증 — 현금 줄 수량 2박스 이상 도드라지게(메모함 목록 줄 · 고치기 판 수량 칸 · 최종발주 띠) · 실DB·서버·네트워크 0
//   ① 실코드(ao-ordermemo.js previewHtml·qtyCls · final-order.js omBigQty)를 떼어 가짜 줄로 실행 ② 그 HTML 을 실제 CSS(theme·ao-ordermemo·final-order)로 그려 색·대비·넘침(폰 390 · PC 1280 · 주간·야간)
'use strict';
const path = require('path'), fs = require('fs'), os = require('os');
const ROOT = path.join(__dirname, '..'), PUB = path.join(ROOT, 'public').split(path.sep).join('/');
const { chromium } = require(path.join(ROOT, 'node_modules', 'playwright'));
let pass = 0, fail = 0; const ok = (c, m, d) => { c ? pass++ : fail++; console.log((c ? '  ✅ ' : '  ❌ ') + m + (c || d === undefined ? '' : ' — ' + JSON.stringify(d).slice(0, 400))); };
const om = fs.readFileSync(path.join(ROOT, 'public', 'ao-ordermemo.js'), 'utf8'), fo = fs.readFileSync(path.join(ROOT, 'public', 'final-order.js'), 'utf8');
const line = (s, head) => { const a = s.indexOf(head); if (a < 0) throw new Error('없음 ' + head); return s.slice(a, s.indexOf('\n', a)); };
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const M = new Function('esc', 'lineView', [line(om, 'const shortOpt = '), line(om, 'const qtyCls = '), line(om, 'const qtyPill = '), line(om, 'const previewOf = ')].join('\n') + '\nreturn { qtyCls, qtyPill, previewOf };')(esc, x => String(x || ''));
const OPT = '고당도 타이벡감귤 / 상품 및 과수: 가정용 - 5kg(로얄과 2S~M) S사이즈로!', AD = '경기도 포천시 가산면 가산로348번길 6, 가산농협 건너편골목 오른쪽 2층집';
const cash = q => ({ kind: 'cash', cells: ['가보냄 드림!', '', '', '가받음', OPT, q, '', '', AD] });
console.log('① 실코드');
ok(M.qtyCls('1') === '' && M.qtyCls('') === '' && M.qtyCls('2') === ' q2' && M.qtyCls('4') === ' q2' && M.qtyCls('5') === ' q5' && M.qtyCls('11') === ' q5', '등급 = 1·빈칸 없음 · 2~4 q2 · 5 이상 q5');
ok(M.qtyPill(cash('1')) === '' && M.qtyPill({ kind: 'line' }) === '' && M.qtyPill(cash('')) === '', '1박스·빈칸·메모 줄 = 알약 없음');
ok(M.qtyPill(cash('2')) === '<span class="om-pill k-qty q2">2박스</span>' && M.qtyPill(cash('11')) === '<span class="om-pill k-qty q5">11박스</span>' && M.qtyPill(cash('3<i>')) === '<span class="om-pill k-qty q2">3박스</span>', '2박스·11박스 = 줄 머리 알약(숫자만)');
ok(om.includes("cashPill(r) + qtyPill(r)") && om.includes('<span class="om-line">${esc(previewOf(r) || \'(빈 줄)\')}</span>'), '목록 줄 = 현금 알약 바로 뒤 · 아래 글 줄은 종전 그대로');
const OMF = { cash: [{ qty: 1, cells: ['', '', '', '가하나'] }, { qty: 2, cells: ['', '', '', '가둘'] }, { qty: 11, cells: ['', '', '', '가<열한>'] }] };
const big = new Function('OMF', 'esc', line(fo, 'const omBigQty = ') + '\nreturn omBigQty;')(OMF, esc)();
ok(/2박스 이상 2줄/.test(big) && big.indexOf('가&lt;열한&gt; 11박스') < big.indexOf('가둘 2박스') && /fo-bigq q5">가&lt;열한&gt; 11박스/.test(big) && /fo-bigq q2">가둘 2박스/.test(big) && big.indexOf('가하나') < 0, '최종발주 띠 = 2박스 이상만 · 큰 수량 먼저 · 이름 이스케이프', big);
ok(new Function('OMF', 'esc', line(fo, 'const omBigQty = ') + '\nreturn omBigQty;')({ cash: [{ qty: 1, cells: [] }] }, esc)() === '', '2박스 이상이 없으면 띠에 아무것도 안 붙음');

const html = `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="file:///${PUB}/theme.css"><link rel="stylesheet" href="file:///${PUB}/ao-dark.css"><link rel="stylesheet" href="file:///${PUB}/ao-desk.css"><link rel="stylesheet" href="file:///${PUB}/ao-ordermemo.css"><link rel="stylesheet" href="file:///${PUB}/final-order.css"></head>
<body style="margin:0;padding:12px"><div id="box" style="max-width:100%">
<span class="om-r1" id="l1"><b class="om-nm">가받음</b><span class="om-pill k-cash">현금</span>${M.qtyPill(cash('1'))}</span><span class="om-r1" id="l2"><b class="om-nm">가받음</b><span class="om-pill k-cash">현금</span>${M.qtyPill(cash('2'))}</span><span class="om-r1" id="l5"><b class="om-nm">가받음</b><span class="om-pill k-cash">현금</span>${M.qtyPill(cash('11'))}</span>
<div class="om-step" id="s1"><input value="1"></div><div class="om-step q2" id="s2"><input value="3"></div><div class="om-step q5" id="s5"><input value="11"></div>
<div class="fo-om-band" id="band"><b>발주 메모함에서 메모 0줄 · 현금 3줄을 넣었어요</b> <button type="button" class="fo-om-link">빼기</button>${big}</div></div></body></html>`;
const OUT = fs.mkdtempSync(path.join(os.tmpdir(), 'v1460-')); const page = path.join(OUT, 'ui.html'); fs.writeFileSync(page, html);
const CR = `(el) => { const cs = getComputedStyle(el); const p = c => { const m = c.match(/[\\d.]+/g).map(Number); return m; }; const lum = ([r, g, b]) => { const f = v => { v /= 255; return v <= .03928 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4); }; return .2126 * f(r) + .7152 * f(g) + .0722 * f(b); }; const a = lum(p(cs.color)), b = lum(p(cs.backgroundColor)); return { bg: cs.backgroundColor, fg: cs.color, ratio: (Math.max(a, b) + .05) / (Math.min(a, b) + .05), fw: cs.fontWeight }; }`;
(async () => {
    console.log('② 실제 CSS 로 그리기');
    const br = await chromium.launch();
    try {
        for (const [w, dark] of [[390, false], [390, true], [1280, false], [1280, true]]) {
            const tag = `${w}${dark ? ' 야간' : ''}`;
            const pg = await (await br.newContext({ viewport: { width: w, height: 800 } })).newPage(); const errs = []; pg.on('pageerror', e => errs.push(String(e)));
            await pg.goto('file:///' + page.split(path.sep).join('/'));
            if (dark) await pg.evaluate(() => document.documentElement.setAttribute('data-ao-theme', 'dark'));
            const ev = sel => pg.locator(sel).evaluate(new Function('el', 'return (' + CR + ')(el)'));
            const q2 = await ev('#l2 .k-qty'), q5 = await ev('#l5 .k-qty'), f2 = await ev('#band .fo-bigq.q2'), f5 = await ev('#band .fo-bigq.q5'), s1 = await ev('#s1 input'), s2 = await ev('#s2 input'), s5 = await ev('#s5 input');
            ok(q2.bg !== q5.bg && q2.bg !== 'rgba(0, 0, 0, 0)' && q5.bg !== 'rgba(0, 0, 0, 0)', `[${tag}] 목록 알약 = 2박스·11박스 색 다름(바탕 있음)`, [q2.bg, q5.bg]);
            ok(q2.ratio >= 4.5 && q5.ratio >= 4.5 && f2.ratio >= 4.5 && f5.ratio >= 4.5 && s2.ratio >= 4.5 && s5.ratio >= 4.5, `[${tag}] 글자 대비 4.5 이상(알약·띠·수량 칸)`, [q2.ratio, q5.ratio, f2.ratio, f5.ratio, s2.ratio, s5.ratio].map(x => +x.toFixed(1)));
            ok(s1.bg !== s2.bg && s2.bg !== s5.bg, `[${tag}] 수량 칸 = 1·3·11 바탕 다름`, [s1.bg, s2.bg, s5.bg]);
            ok(await pg.locator('#l1 .k-qty').count() === 0, `[${tag}] 1박스 줄 = 알약 없음`);
            { const bw = await pg.locator('#band .fo-bigq.q2').evaluate(e => e.getBoundingClientRect().width); ok(bw < 160, `[${tag}] 띠 알약 = 글 폭만큼(늘어나지 않음 ${Math.round(bw)}px)`); }
            const ov = await pg.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
            ok(ov <= 0 && errs.length === 0, `[${tag}] 가로 넘침 0 · 화면 오류 0`, { ov, errs });
            await pg.context().close();
        }
    } finally { await br.close(); }
    console.log(`\n결과 ${pass}/${pass + fail}`); process.exit(fail ? 1 : 0);
})().catch(e => { console.error('ERR', e); process.exit(1); });
