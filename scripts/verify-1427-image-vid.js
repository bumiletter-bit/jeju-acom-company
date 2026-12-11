// #1427 검증 — 쿠팡 옵션(vendorItemId) 묶음별 대표 그림(coupang-item.js plan-full --image-vid "<vid,vid,…>=<주소>" · 서버 patch.images_rep_by_item)
//   실DB·쿠팡·네트워크 0 · 서버 기동 0 — server.js 의 실코드 cpwApplyFull 을 떼어 가짜 상품(타이벡 묶음 꼴 = 타이벡 10 + 황금향 8 · 전부 같은 대표 그림)으로 돌림
//   ① 서버: 타이벡 10 → A · 황금향 8 → B · 대표 한 장만 · 나머지 칸 전후 같음 · 일부 옵션만 · 막이
//   ② 서버: 종전 칸(images_replace · images)은 HEAD 코드와 결과가 같음(git show HEAD:server.js 에서 같은 함수를 떼어 대조)
//   ③ 도구: planFull 이 묶음 꼴을 images_rep_by_item 으로 · 표 줄 · 막이 / 종전 --image 꼴은 HEAD 도구와 patch·줄이 같음
//   실행: node scripts/verify-1427-image-vid.js
'use strict';
const fs = require('fs'), path = require('path'), { execSync } = require('child_process');
const ROOT = path.join(__dirname, '..');
let pass = 0, fail = 0; const ok = (c, m, d) => { c ? pass++ : fail++; console.log((c ? '  ✅ ' : '  ❌ ') + m + (c || d == null ? '' : ' — ' + JSON.stringify(d).slice(0, 500))); };
const J = x => JSON.stringify(x), clone = x => JSON.parse(J(x));

// server.js 의 쿠팡 쓰기 구간(「// #728 시작」~「// #728 끝」 · verify-728 과 같은 자리)을 통째로 떼어 cpwApplyFull 만 꺼냄
function load(sv) {
    const a = sv.indexOf('// #728 시작'), b = sv.indexOf('// #728 끝');
    if (a < 0 || b <= a) throw new Error('server.js 에서 #728 구간을 못 찾음');
    return new Function(sv.slice(a, b) + '\nreturn cpwApplyFull;')();
}
const svNow = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8').replace(/\r\n/g, '\n');
const svHead = execSync('git show HEAD:server.js', { cwd: ROOT, maxBuffer: 64 * 1024 * 1024 }).toString('utf8').replace(/\r\n/g, '\n');
const applyNow = load(svNow), applyHead = load(svHead);

const TREE = 'vendor_inventory/images/2026/11/01/tree.jpg', A = 'vendor_inventory/images/2026/12/11/box-tybek.jpg', B = 'https://shop-phinf.pstatic.net/20261211_1/gold.jpg';
const TY = Array.from({ length: 10 }, (_, i) => 96000000001 + i), GD = Array.from({ length: 8 }, (_, i) => 96000000101 + i);
const item = (vid, name, price) => ({ sellerProductItemId: vid + 5, vendorItemId: vid, itemName: name, originalPrice: price + 1000, salePrice: price, maximumBuyCount: 99999, saleStatus: 'ONSALE',
    images: [{ imageOrder: 0, imageType: 'REPRESENTATION', cdnPath: TREE }, { imageOrder: 1, imageType: 'DETAIL', cdnPath: 'vendor_inventory/d/' + vid + '.jpg' }],
    attributes: [{ attributeTypeName: '개당 중량', attributeValueName: '3kg' }], contents: [{ contentsType: 'TEXT', contentDetails: [{ content: '<p>상세</p>', detailType: 'TEXT' }] }], notices: [{ noticeCategoryName: '농산물' }] });
const before = () => ({ sellerProductId: 16224612079, sellerProductName: '시험 묶음 상품', statusName: '승인완료', brand: '제주아꼼이네',
    items: [...TY.map((v, i) => item(v, '타이벡 ' + i, 20000 + i * 100)), ...GD.map((v, i) => item(v, '황금향 ' + i, 30000 + i * 100))] });
const byItem = (tyTo, gdTo) => Object.assign({}, ...TY.map(v => ({ [v]: tyTo })), ...GD.map(v => ({ [v]: gdTo })));
const rep = it => it.images.find(im => im.imageType === 'REPRESENTATION');
const strip = b => { const c = clone(b); for (const it of c.items) it.images = it.images.filter(im => im.imageType !== 'REPRESENTATION'); return c; };   // 대표 그림만 뺀 나머지

console.log('① 서버 images_rep_by_item');
{
    const b0 = before(), keep = J(b0);
    let r = applyNow(b0, { images_rep_by_item: byItem(A, B) }, { allowExternal: true });
    ok(!r.error && r.body, '타이벡 10·황금향 8 = 받음', r.error);
    ok(J(b0) === keep, '넣은 보관본은 그대로(깊은 복사 위에서만)');
    const its = (r.body || {}).items || [];
    ok(its.length === 18 && TY.every(v => J(rep(its.find(it => it.vendorItemId === v))) === J({ imageOrder: 0, imageType: 'REPRESENTATION', vendorPath: A })), '타이벡 10개 대표 = A(자리 0 · 종류 그대로 · vendorPath)');
    ok(GD.every(v => J(rep(its.find(it => it.vendorItemId === v))) === J({ imageOrder: 0, imageType: 'REPRESENTATION', vendorPath: B })), '황금향 8개 대표 = B');
    ok(J(strip(r.body)) === J(strip(before())), '대표 그림 말고 나머지 칸(가격·재고·이름·판매·추가 그림·속성·상세·고시·상품 위 칸) 전후 같음');
    ok(its.every(it => it.images.length === 2 && it.images[1].cdnPath === 'vendor_inventory/d/' + it.vendorItemId + '.jpg'), '추가 그림 자리·주소 그대로');

    r = applyNow(before(), { images_rep_by_item: Object.assign({}, ...TY.map(v => ({ [v]: A }))) }, {});
    ok(!r.error && GD.every(v => J(r.body.items.find(it => it.vendorItemId === v)) === J(before().items.find(it => it.vendorItemId === v))) && TY.every(v => rep(r.body.items.find(it => it.vendorItemId === v)).vendorPath === A), '타이벡만 = 목록에 없는 황금향 8개 옵션 통째 그대로(같은 그림을 쓰고 있어도)', r.error);

    r = applyNow(before(), { images_rep_by_item: byItem(A, B), detail_blocks: [{ type: 'html', html: '<p>새 상세</p>' }] }, { allowExternal: true });
    ok(!r.error && r.body.items.every(it => /새 상세/.test(J(it.contents))) && rep(r.body.items[0]).vendorPath === A && rep(r.body.items[17]).vendorPath === B, '상세 블록과 한 요청에 같이', r.error);

    r = applyNow(before(), { images_rep_by_item: { [TY[0]]: TREE, [TY[1]]: A } }, {});
    ok(!r.error && J(rep(r.body.items[0])) === J(rep(before().items[0])) && rep(r.body.items[1]).vendorPath === A, '이미 그 주소인 옵션은 그대로 두고 나머지만');

    console.log('  — 막이');
    const bad = (patch, re, m, opt) => { const x = applyNow(before(), patch, opt || { allowExternal: true }); ok(!!x.error && re.test(x.error) && !x.body, m, x.error || 'error 없음'); };
    bad({ images_rep_by_item: { 99999: A } }, /이 상품에 없어요/, '없는 옵션 번호 = 거절');
    bad({ images_rep_by_item: { 'abc': A } }, /이 상품에 없어요/, '숫자 아닌 열쇠 = 거절');
    bad({ images_rep_by_item: {} }, /images_rep_by_item 은/, '빈 것 = 거절');
    bad({ images_rep_by_item: [A] }, /images_rep_by_item 은/, '배열 = 거절');
    bad({ images_rep_by_item: { [TY[0]]: B } }, /allow_external_images/, '쿠팡 밖 주소 = 설정 꺼짐이면 거절', { allowExternal: false });
    bad({ images_rep_by_item: { [TY[0]]: 'http://x.example/a.jpg' } }, /https/, 'https 아님 = 거절');
    bad({ images_rep_by_item: { [TY[0]]: '' } }, /비었거나/, '빈 주소 = 거절');
    bad({ images_rep_by_item: { [TY[0]]: TREE } }, /이미 그 주소/, '바뀔 것 0 = 거절');
    bad({ images_rep_by_item: { [TY[0]]: A }, images_replace: { [TREE]: A } }, /같이 못 써요/, 'images_replace 와 같이 = 거절');
    bad({ images_rep_by_item: { [TY[0]]: A }, images: [TREE] }, /같이 못 써요/, 'images 와 같이 = 거절');
    { const b2 = before(); b2.items[0].images.push({ imageOrder: 2, imageType: 'REPRESENTATION', cdnPath: 'vendor_inventory/x.jpg' }); const x = applyNow(b2, { images_rep_by_item: { [TY[0]]: A } }, {}); ok(!!x.error && /대표 그림이 2장/.test(x.error), '대표 2장 옵션 = 거절', x.error); }
    { const b2 = before(); b2.items[0].images = b2.items[0].images.filter(im => im.imageType !== 'REPRESENTATION'); const x = applyNow(b2, { images_rep_by_item: { [TY[1]]: A, [TY[0]]: A } }, {}); ok(!!x.error && /대표 그림이 0장/.test(x.error) && !x.body, '대표 0장 옵션이 섞이면 통째 거절(앞 옵션도 안 바뀜)', x.error); }
}

console.log('② 서버 종전 칸 = HEAD 와 결과 같음');
{
    const same = (patch, opt, m) => { const a = applyNow(before(), clone(patch), opt), h = applyHead(before(), clone(patch), opt); ok(J(a) === J(h) && (a.body || a.error), m, { now: a.error, head: h.error }); };
    same({ images_replace: { [TREE]: B } }, { allowExternal: true }, 'images_replace 주소 짝(18옵션 전부 바뀜) = 같음');
    same({ images_replace: { [TREE]: B } }, { allowExternal: false }, 'images_replace 외부 주소 거절 = 같음');
    same({ images_replace: { 'vendor_inventory/zz.jpg': A } }, {}, 'images_replace 없는 그림 거절 = 같음');
    same({ images: [A, TREE] }, {}, 'images 목록 = 같음');
    same({ detail_blocks: [{ type: 'html', html: '<p>x</p>' }], name: '새 이름' }, {}, '상세·이름 = 같음');
    const h = applyHead(before(), { images_rep_by_item: { [TY[0]]: A } }, {});
    ok(!!h.error && /허용되지 않은 칸/.test(h.error), 'HEAD(배포 전 서버)는 새 칸을 「허용되지 않은 칸」으로 거절 = 도구가 먼저 나가도 반쯤 반영 없음', h.error);
}

console.log('③ 도구 planFull');
{
    const CI = require(path.join(ROOT, 'scripts', 'desk', 'coupang-item.js'));
    const P = (o, b) => CI.planFull(b || before(), o, () => '');
    const AH = 'https://image1.coupangcdn.com/image/vendor_inventory/images/2026/12/11/box-tybek.jpg';
    let r = P({ imageVid: [TY.join(',') + '=' + AH, GD.join(',') + '=' + B] });
    if (!r.patch || !r.patch.images_rep_by_item) { ok(false, '도구가 아직 묶음 꼴을 모름(coupang-item.js 미반영) — ③ 은 도구 저장 뒤 다시', r.errs); }
    else {
        ok(!r.errs.length && J(r.patch) === J({ images_rep_by_item: byItem(AH, B) }), '묶음 2개 → patch = images_rep_by_item 만(옵션 18개)', r.errs);
        ok(r.rows.length === 2 && /옵션 10개/.test(r.rows[0].field) && /옵션 8개/.test(r.rows[1].field) && r.rows[0].after.includes('box-tybek') && /tree\.jpg/.test(r.rows[0].before), '표 = 묶음마다 한 줄(옵션 수 · 전 → 후)', r.rows);
        const sv = applyNow(before(), r.patch, { allowExternal: true });
        ok(!sv.error && rep(sv.body.items[0]).vendorPath === AH && rep(sv.body.items[17]).vendorPath === B && J(strip(sv.body)) === J(strip(before())), '그 patch 를 서버 실코드에 넣으면 타이벡 → A · 황금향 → B · 나머지 같음', sv.error);
        r = P({ imageVid: [TY.join(',') + '=' + AH] });
        ok(!r.errs.length && Object.keys(r.patch.images_rep_by_item).length === 10 && /그대로|안 바뀌/.test(J(r.rows) + J(r.notes || '')), '타이벡만 = 됨(같은 그림을 쓰는 황금향 8개는 그대로라고 알림)', r);
        r = P({ imageVid: [TY.join(',') + '=' + AH], blocks: [{ type: 'html', html: '<p>새 상세</p>' }] });
        ok(!r.errs.length && r.patch.images_rep_by_item && r.patch.detail_blocks, '상세 블록과 같은 plan 에', r.errs);
        console.log('  — 막이');
        const bad = (o, re, m, b) => { const x = P(o, b); ok(x.errs.length && re.test(x.errs.join(' | ')) && !x.patch.images_rep_by_item && !x.patch.images_replace, m, x.errs); };
        bad({ imageVid: ['99999=' + AH] }, /찾지 못했|없어요/, '없는 옵션 번호 = 멈춤');
        bad({ imageVid: [TY[0] + ',' + TY[1] + '=' + AH, TY[1] + '=' + B] }, /두 번|겹쳐/, '한 옵션이 두 묶음에 = 멈춤');
        bad({ imageVid: [TY[0] + ',' + TY[0] + '=' + AH] }, /두 번|겹쳐/, '한 묶음 안 같은 번호 두 번 = 멈춤');
        bad({ imageVid: [TY[0] + '=' + AH, String(TY[1])] }, /섞/, '묶음 꼴과 옛 꼴 섞음 = 멈춤');
        bad({ image: B, imageVid: [TY[0] + '=' + AH] }, /같이 못|하나만|섞/, '--image 와 묶음 꼴 같이 = 멈춤');
        bad({ imageVid: [TY[0] + '=http://x.example/a.jpg'] }, /https/, 'https 아님 = 멈춤');
        r = P({ imageVid: [TY[0] + '=vendor_inventory/images/other/a.jpg'] });
        ok(!r.errs.length && r.patch.images_rep_by_item[TY[0]] === 'vendor_inventory/images/other/a.jpg' && !applyNow(before(), r.patch, { allowExternal: false }).error, '쿠팡 저장소 경로(vendor_inventory/…) = 받음 · 서버도 외부 설정 꺼진 채 받음', r.errs);
        bad({ imageVid: ['=' + AH] }, /옵션 번호/, '옵션 번호 없음 = 멈춤');
        bad({ imageVid: [TY[0] + '='] }, /https/, '주소 없음 = 멈춤');
        { const b2 = before(); b2.items[0].images.push({ imageOrder: 2, imageType: 'REPRESENTATION', cdnPath: 'vendor_inventory/x.jpg' }); bad({ imageVid: [TY[0] + '=' + AH] }, /대표 그림이 2장/, '대표 2장 옵션 = 멈춤', b2); }
        { const b2 = before(); for (const it of b2.items) rep(it).cdnPath = AH; bad({ imageVid: [TY.join(',') + '=' + AH] }, /이미 그 주소/, '바뀔 것 0 = 멈춤', b2); }
    }
    console.log('  — 종전 --image 꼴 = HEAD 도구와 같음');
    const tmp = path.join(ROOT, 'scripts', 'desk', '_v1427_head_coupang_item.js');
    try {
        fs.writeFileSync(tmp, execSync('git show HEAD:scripts/desk/coupang-item.js', { cwd: ROOT, maxBuffer: 16 * 1024 * 1024 }));
        const CH = require(tmp), PH = (o, b) => CH.planFull(b || before(), o, () => '');
        const mixed = () => { const b = before(); for (const v of GD) rep(b.items.find(it => it.vendorItemId === v)).cdnPath = 'vendor_inventory/gold-old.jpg'; return b; };
        const cases = [[{ image: B }, null, '전부'], [{ image: B, imageVid: [String(TY[0])] }, null, '같은 그림 공유 = 멈춤'], [{ image: B, imageVid: TY.map(String) }, mixed, '고른 옵션만(그림이 갈린 상품)'], [{ image: B, imageVid: ['99999'] }, null, '없는 번호'], [{ image: 'x' }, null, 'https 아님'], [{ imageVid: [String(TY[0])] }, null, '--image 없이 옛 꼴 --image-vid']];
        for (const [o, mk, m] of cases) { const a = P(clone(o), mk && mk()), h = PH(clone(o), mk && mk()); ok(J([a.patch, a.rows, a.errs]) === J([h.patch, h.rows, h.errs]), m + ' = patch·줄·멈춤 글 같음', { now: a.errs, head: h.errs }); }
    } finally { try { fs.unlinkSync(tmp); } catch (e) { /* 없음 */ } }
}
console.log(`결과 ${pass}/${pass + fail}`);
process.exit(fail ? 1 : 0);
