// #1334-C3 검증 — 직영몰 새 상품 등록(server.js naverProductWriteRun 의 create 갈래 · content_from_product_no)
//   server.js 「#720-B 시작」~「#720-B 끝」을 떼어 가짜 pool·가짜 네이버(verify-720-write.js 것)로 실행 · 실DB·네이버 호출 0
//   ⓐ content_from 이 없는 요청(스토어 · 직영몰)은 HEAD 와 호출 순서·등록 본문·결과가 같음 ⓑ 직영몰 + content_from = 틀 칸은 틀 값 · 내용 칸은 스토어 값 · 열쇠 갈림 ⓒ 거절 갈래
//   실행: node scripts/verify-1334-biz-create.js   (HEAD = git show HEAD:server.js · 뒤에 이 구간을 또 고치면 BASE_SV=<커밋> 으로)
'use strict';
const fs = require('fs'), path = require('path'), { execSync } = require('child_process');
const ROOT = path.join(__dirname, '..');
const NEW_SRC = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
const HEAD_SRC = execSync('git show ' + (process.env.BASE_SV || 'HEAD') + ':server.js', { cwd: ROOT, maxBuffer: 64 * 1024 * 1024 }).toString('utf8');
const cut = s => { const a = s.indexOf('// #720-B 시작'), b = s.indexOf('// #720-B 끝'); if (a < 0 || b <= a) throw new Error('#720-B 구간을 못 찾음'); return new Function(s.slice(a, b) + '\nreturn { naverProductWriteRun };')(); };
const modN = cut(NEW_SRC), modH = cut(HEAD_SRC);
const v720 = fs.readFileSync(path.join(__dirname, 'verify-720-write.js'), 'utf8');
const FV = new Function(v720.slice(v720.indexOf('// ── 가짜 pool'), v720.indexOf('const PRODUCT = {')) + '\nreturn { fakePool, fakeNaver, CH };')();
let pass = 0, fail = 0; const ok = (name, c, extra) => { if (c) pass++; else { fail++; console.log('  ✗ ' + name, extra !== undefined ? JSON.stringify(extra).slice(0, 500) : ''); } };
const quiet = async fn => { const o = console.error, l = console.log; console.error = () => { }; console.log = () => { }; try { return await fn(); } finally { console.error = o; console.log = l; } };
const J = x => JSON.stringify(x), CL = x => JSON.parse(JSON.stringify(x));
const CDN = 'https://shop-phinf.pstatic.net/';

// 틀(직영몰 기존 상품 · 가짜 네이버의 CH) — 계정별 칸(배송·반품 주소·A/S)과 직영몰 값
const TPL = { originProduct: { originProductNo: 9001, statusType: 'SALE', name: '직영몰 노지감귤', stockQuantity: 50, salePrice: 60000, leafCategoryId: 'T-CAT', detailContent: '<p>틀 상세</p>', regDate: 'r', modifiedDate: 'm',
    images: { representativeImage: { url: CDN + 'tpl/rep.jpg' }, optionalImages: [{ url: CDN + 'tpl/o1.jpg' }] },
    deliveryInfo: { deliveryType: 'DELIVERY', deliveryFee: { deliveryFeeType: 'FREE' }, claimDeliveryInfo: { shippingAddressId: 111, returnAddressId: 222 } },
    customerBenefit: { immediateDiscountPolicy: { discountMethod: { value: 30300, unitType: 'WON' } } },
    detailAttribute: { afterServiceInfo: { afterServiceTelephoneNumber: '064-805-9181', afterServiceGuideContent: '직영몰 A/S' }, taxType: 'TAX', originAreaInfo: { originAreaCode: 'T' }, productInfoProvidedNotice: { productInfoProvidedNoticeType: 'T' },
        seoInfo: { pageTitle: '틀' }, naverShoppingSearchInfo: { x: 1 },
        optionInfo: { optionCombinationGroupNames: { optionGroupName1: '틀 묶음' }, useStockManagement: true, optionCombinations: [{ id: 1, sellerManagerCode: 'S', optionName1: '틀옵션', price: 0, stockQuantity: 50, usable: true }] } } },
    smartstoreChannelProduct: { channelProductNo: 13749954158, channelProductName: '직영몰 노지감귤', channelProductDisplayStatusType: 'ON', naverShoppingRegistration: true, storeKeepExclusiveProduct: false } };
// 내용(스토어 상품) — 번호 STORE_NO
const STORE_NO = '4773814370';
const STO = { originProduct: { originProductNo: 4700000001, statusType: 'SALE', name: '제주 홍귤 산하홍 고당도', stockQuantity: 900, salePrice: 55000, leafCategoryId: 'S-CAT', detailContent: '<p>스토어 상세 <img src="' + CDN + 'sto/d.jpg"></p>',
    images: { representativeImage: { url: CDN + 'sto/rep.jpg' }, optionalImages: [{ url: CDN + 'sto/o1.jpg' }, { url: CDN + 'sto/o2.jpg' }] },
    deliveryInfo: { deliveryType: 'DELIVERY', claimDeliveryInfo: { shippingAddressId: 777, returnAddressId: 888 } },
    customerBenefit: { immediateDiscountPolicy: { discountMethod: { value: 22800, unitType: 'WON' } } },
    detailAttribute: { afterServiceInfo: { afterServiceTelephoneNumber: '010-0000-0000', afterServiceGuideContent: '스토어 A/S' }, taxType: 'DUTYFREE', originAreaInfo: { originAreaCode: 'S' }, productInfoProvidedNotice: { productInfoProvidedNoticeType: 'S' },
        seoInfo: { pageTitle: '스토어' },
        optionInfo: { optionCombinationGroupNames: { optionGroupName1: '상품', optionGroupName2: '과수' }, optionCombinations: [{ id: 9, optionName1: '산하홍', optionName2: '로얄과 - 3kg', price: 0, stockQuantity: 900, usable: true }] } } },
    smartstoreChannelProduct: { channelProductNo: Number(STORE_NO), channelProductDisplayStatusType: 'ON', naverShoppingRegistration: true } };
const ORDERS = [{ id: 101, status: '처리중', is_deleted: false, created_by_id: 1, role: 'admin', position: '대표' }];
const OPTS = [{ name1: '산하홍', name2: '로얄과 - 3kg', price: 0 }, { name1: '산하홍', name2: '로얄과 - 5kg', price: 10000, stock: 77 }];

function mk(o = {}) {
    const db = FV.fakePool(ORDERS, o.cfg === undefined ? { detail_enabled: true, put_enabled: true } : o.cfg), nv = FV.fakeNaver(o.tpl || TPL, o.nvOpts || {}), seen = [], fetched = [], ups = [];
    const call = async r => {
        seen.push({ m: r.method, p: r.path, store: r.store || null });
        const { store, ...rest } = r;
        if (r.method === 'GET' && r.path.endsWith('/' + STORE_NO)) { if (store) { const e = new Error('naver_relay_error_404'); e.status = 404; throw e; } if (o.contentFail) { const e = new Error('naver_relay_error_500'); e.status = 500; throw e; } return CL(o.sto || STO); }
        if (r.method === 'POST' && /product-images\/upload$/.test(r.path)) { if (o.upFailAt && ups.length + 1 === o.upFailAt) { const e = new Error('naver_relay_error_400'); e.status = 400; throw e; } ups.push({ store: store || null, name: r.body.__multipart.files[0].name }); return { images: [{ url: CDN + 'new/' + ups.length + '.jpg' }] }; }
        return nv.call(rest);
    };
    return { db, nv, seen, fetched, ups, deps: { pool: db, audit: async () => { }, gapMs: 0, call, convertImageLinks: h => ({ html: h, converted: 0 }), bizReady: async () => o.ready !== false,
        fetchImage: async u => { if (o.fetchFail === u) throw new Error('x'); fetched.push(u); return { mime: 'image/jpeg', b64: '/9j/4AAQ' }; } } };
}
const run = (mod, req, w) => quiet(() => mod.naverProductWriteRun({ created_by: '시험', ...req }, w.deps));
const g = (o, p) => p.split('.').reduce((c, k) => (c == null ? undefined : c[k]), o);

(async () => {
    // ⓐ 종전 요청 = HEAD 와 같음
    for (const [label, req] of [
        ['스토어 · 본뜬 옵션 그대로', { op: 'create', order_id: 101, from_product_no: FV.CH, name: '새 상품 A' }],
        ['스토어 · 옵션·판매가 지정', { op: 'create', order_id: 101, from_product_no: FV.CH, name: '새 상품 B', sale_price: 30000, options: OPTS }],
        ['직영몰 · content_from 없음', { op: 'create', order_id: 101, from_product_no: FV.CH, name: '새 상품 C', store: 'biz', sale_price: 30000, options: OPTS }],
    ]) {
        const wh = mk(), wn = mk(); const a = await run(modH, req, wh), b = await run(modN, req, wn);
        ok(`ⓐ ${label}: 결과 같음`, a.ok === true && J(a) === J(b), { a, b });
        ok(`ⓐ ${label}: 호출 순서·열쇠 같음`, J(wh.seen) === J(wn.seen), { h: wh.seen, n: wn.seen });
        ok(`ⓐ ${label}: 등록 본문 같음`, J(wh.nv.creates) === J(wn.nv.creates) && wh.nv.creates.length === 1);
        ok(`ⓐ ${label}: 그림 받기·올리기 같음`, J(wh.fetched) === J(wn.fetched) && J(wh.ups) === J(wn.ups));
        ok(`ⓐ ${label}: 보관본 줄 같음`, J(wh.db.backups || wh.db._backups || null) === J(wn.db.backups || wn.db._backups || null));
    }
    // ⓑ 직영몰 + 내용 덮기
    const REQ = { op: 'create', order_id: 101, store: 'biz', from_product_no: FV.CH, content_from_product_no: STORE_NO, name: '제주 홍귤 산하홍(직영몰)', sale_price: 55000, options: OPTS };
    {
        const w = mk(); const r = await run(modN, REQ, w); const body = w.nv.creates && w.nv.creates[0];
        ok('ⓑ 등록 성공 · 직영몰 표시 · 내용 상품 번호 기록', r.ok === true && r.content_from_product_no === STORE_NO && Array.isArray(r.overlay) && r.overlay.length === 7, r);
        ok('ⓑ 호출 = 틀 GET(직영몰) → 내용 GET(스토어 열쇠) → 그림 3장 올림(직영몰) → 등록(직영몰)', w.seen[0].store === 'biz' && /\/6400134206$/.test(w.seen[0].p) && w.seen[1].store === null && w.seen[1].p.endsWith('/' + STORE_NO)
            && w.seen.filter(c => /upload$/.test(c.p)).length === 3 && w.seen.filter(c => /upload$/.test(c.p)).every(c => c.store === 'biz') && w.seen.find(c => c.m === 'POST' && c.p === '/external/v2/products').store === 'biz', w.seen);
        ok('ⓑ 스토어 열쇠 호출은 내용 GET 하나뿐', w.seen.filter(c => c.store === null).length === 1);
        ok('ⓑ 틀 칸 = 틀 값(배송·반품 주소·A/S·할인)', g(body, 'originProduct.deliveryInfo.claimDeliveryInfo.shippingAddressId') === 111 && g(body, 'originProduct.deliveryInfo.claimDeliveryInfo.returnAddressId') === 222
            && g(body, 'originProduct.detailAttribute.afterServiceInfo.afterServiceGuideContent') === '직영몰 A/S' && g(body, 'originProduct.customerBenefit.immediateDiscountPolicy.discountMethod.value') === 30300 && body.smartstoreChannelProduct.storeKeepExclusiveProduct === false);
        ok('ⓑ 내용 칸 = 스토어 값(분류·상세·고시·원산지·과세·묶음 이름)', g(body, 'originProduct.leafCategoryId') === 'S-CAT' && /스토어 상세/.test(g(body, 'originProduct.detailContent')) && g(body, 'originProduct.detailAttribute.productInfoProvidedNotice.productInfoProvidedNoticeType') === 'S'
            && g(body, 'originProduct.detailAttribute.originAreaInfo.originAreaCode') === 'S' && g(body, 'originProduct.detailAttribute.taxType') === 'DUTYFREE' && g(body, 'originProduct.detailAttribute.optionInfo.optionCombinationGroupNames.optionGroupName2') === '과수');
        ok('ⓑ 이름·판매가·옵션 = 요청 값(스토어 값 복사 아님)', g(body, 'originProduct.name') === REQ.name && g(body, 'originProduct.salePrice') === 55000 && body.smartstoreChannelProduct.channelProductName === REQ.name
            && J(g(body, 'originProduct.detailAttribute.optionInfo.optionCombinations')) === J([{ optionName1: '산하홍', optionName2: '로얄과 - 3kg', price: 0, stockQuantity: 99999, usable: true }, { optionName1: '산하홍', optionName2: '로얄과 - 5kg', price: 10000, stockQuantity: 77, usable: true }]));
        ok('ⓑ 그림 = 스토어 그림을 받아 다시 올린 새 주소(대표 1 + 추가 2)', J(w.fetched) === J([CDN + 'sto/rep.jpg', CDN + 'sto/o1.jpg', CDN + 'sto/o2.jpg']) && g(body, 'originProduct.images.representativeImage.url') === CDN + 'new/1.jpg'
            && J(g(body, 'originProduct.images.optionalImages')) === J([{ url: CDN + 'new/2.jpg' }, { url: CDN + 'new/3.jpg' }]));
        ok('ⓑ 틀의 그림 주소는 본문에 없음', !J(body).includes('tpl/'));
        ok('ⓑ 뺄 칸 빠짐 · 안 보이게 값', g(body, 'originProduct.originProductNo') === undefined && body.smartstoreChannelProduct.channelProductNo === undefined && g(body, 'originProduct.detailAttribute.seoInfo') === undefined
            && body.smartstoreChannelProduct.channelProductDisplayStatusType === 'SUSPENSION' && body.smartstoreChannelProduct.naverShoppingRegistration === false);
        ok('ⓑ 스토어 원본 객체를 물고 있지 않음(깊은 복사)', g(body, 'originProduct.images') !== STO.originProduct.images);
    }
    {   // 설정으로 덮을 칸 바꾸기
        const w = mk({ cfg: { detail_enabled: true, put_enabled: true, create_overlay: ['originProduct.detailContent', 'smartstoreChannelProduct.x', '__proto__.y', 5] } }); const r = await run(modN, REQ, w); const body = w.nv.creates[0];
        ok('ⓑ 설정 create_overlay = 그 칸만 덮음(이상한 경로는 버림)', r.ok && J(r.overlay) === J(['originProduct.detailContent']) && g(body, 'originProduct.leafCategoryId') === 'T-CAT' && /스토어 상세/.test(g(body, 'originProduct.detailContent')));
        {   // 설정 create_overlay 거절 낱말(점검3 ⑧)
            const BAD = ['originProduct.__proto__.polluted', 'originProduct.constructor.prototype.x', 'originProduct.customerBenefit', 'originProduct.customerBenefit.immediateDiscountPolicy', 'originProduct.detailAttribute.optionInfo.optionCombinations', 'originProduct.deliveryInfo', 'originProduct.deliveryInfo.claimDeliveryInfo.returnAddressId', 'originProduct..x', 'originProduct.', 'originProduct.a b', 'originProduct'];
            const wb = mk({ cfg: { detail_enabled: true, put_enabled: true, create_overlay: BAD.concat(['originProduct.leafCategoryId']) } }); const rb = await run(modN, REQ, wb); const bb = wb.nv.creates[0];
            ok('ⓑ 설정의 위험한 경로 11개는 전부 버림(분류만 남음)', rb.ok && J(rb.overlay) === J(['originProduct.leafCategoryId']), rb.overlay);
            ok('ⓑ 그때 할인·배송·옵션은 요청/틀 값 그대로 · 객체 원형 무오염', g(bb, 'originProduct.customerBenefit.immediateDiscountPolicy.discountMethod.value') === 30300 && g(bb, 'originProduct.deliveryInfo.claimDeliveryInfo.returnAddressId') === 222 && g(bb, 'originProduct.detailAttribute.optionInfo.optionCombinations').length === 2 && ({}).polluted === undefined && ({}).x === undefined);
        }
        ok('ⓑ 그때 images 는 틀 것 그대로지만 대표 그림은 내용 상품 것으로 올림', w.fetched[0] === CDN + 'sto/rep.jpg' && g(body, 'originProduct.images.representativeImage.url') === CDN + 'new/1.jpg');
        const sto2 = CL(STO); delete sto2.originProduct.detailAttribute.originAreaInfo;
        const w2 = mk({ sto: sto2 }); await run(modN, REQ, w2);
        ok('ⓑ 내용 상품에 없는 칸 = 본문에서 뺌(틀 값이 남지 않음)', g(w2.nv.creates[0], 'originProduct.detailAttribute.originAreaInfo') === undefined);
    }
    // ⓒ 거절·멈춤(등록 호출 0)
    const noCreate = w => !(w.nv.creates && w.nv.creates.length);
    for (const [label, patch, re] of [
        ['스토어 요청에 content_from', { store: undefined }, /직영몰 등록\(store biz\)에서만/],
        ['옵션 없음', { options: undefined }, /옵션\(이름·추가금\)을 직접/],
        ['판매가 없음', { sale_price: undefined }, /판매가\(sale_price\)를 직접/],
        ['틀 = 내용 번호', { content_from_product_no: FV.CH }, /번호가 같아요/],
        ['내용 번호가 숫자 아님', { content_from_product_no: 'abc' }, /숫자가 아니/],
        ['내용 번호 빈 글', { content_from_product_no: '' }, /숫자가 아니/],
    ]) { const w = mk(); const req = { ...REQ, ...patch }; for (const k of Object.keys(patch)) if (patch[k] === undefined) delete req[k]; const r = await run(modN, req, w); ok('ⓒ ' + label + ' = 거절 · 네이버 호출 0', r.ok === false && re.test(r.error) && w.seen.length === 0, r); }
    {
        const w = mk({ contentFail: true }); const r = await run(modN, REQ, w);
        ok('ⓒ 내용 상품 조회 실패 = 등록 안 함', r.ok === false && noCreate(w) && w.ups.length === 0, r);
        const w2 = mk({ ready: false }); const r2 = await run(modN, REQ, w2);
        ok('ⓒ 직영몰 열쇠 준비 안 됨 = 호출 0', r2.ok === false && w2.seen.length === 0);
        const w3 = mk({ upFailAt: 3 }); const r3 = await run(modN, REQ, w3);
        ok('ⓒ 추가 그림 올리기 실패 = 등록 안 함', r3.ok === false && noCreate(w3), r3);
        const w4 = mk({ fetchFail: CDN + 'sto/o2.jpg' }); const r4 = await run(modN, REQ, w4);
        ok('ⓒ 추가 그림 받기 실패 = 등록 안 함', r4.ok === false && /추가 그림 2/.test(r4.error) && noCreate(w4), r4);
        const bad = CL(STO); bad.originProduct.images.optionalImages[0].url = 'https://evil.example/x.jpg';
        const w5 = mk({ sto: bad }); const r5 = await run(modN, REQ, w5);
        ok('ⓒ 추가 그림이 우리 CDN 아님 = 등록 안 함', r5.ok === false && /CDN/.test(r5.error) && noCreate(w5), r5);
        const bad2 = CL(STO); bad2.originProduct.images.representativeImage.url = 'https://evil.example/r.jpg';
        const w6 = mk({ sto: bad2 }); const r6 = await run(modN, REQ, w6);
        ok('ⓒ 대표 그림이 우리 CDN 아님 = 등록 안 함', r6.ok === false && noCreate(w6), r6);
        const w7 = mk({ nvOpts: { createFail: true } }); const r7 = await run(modN, REQ, w7);
        ok('ⓒ 네이버 400 = 받지 않은 칸 이름 전달', r7.ok === false && Array.isArray(r7.invalid_fields) && r7.invalid_fields.includes('originProduct.leafCategoryId'), r7);
    }
    // ⓓ 창구 도구 naver-detail.js create --store biz(가짜 pool · 요청 줄을 쓰면 실패로 셈)
    {
        const ND = require(path.join(__dirname, 'desk', 'naver-detail.js'));
        const TPL_NO = '13749954158';
        const world = (o = {}) => {
            const st = { writes: [], sent: null, outs: [] };
            const rows = { [TPL_NO]: { id: 501, product_no: TPL_NO, before_json: CL(TPL), store: o.tplStore === undefined ? 'biz' : o.tplStore }, [STORE_NO]: { id: 502, product_no: STORE_NO, before_json: CL(STO), store: o.stoStore || null } };
            const pool = { query: async (q, p) => {
                if (/to_char\(created_at/.test(q)) return { rows: o.noAt ? [] : [{ at: '12-01 14:00' }] };
                if (/FROM naver_product_backups/.test(q)) { const r = rows[String(p[0])]; return { rows: r && !(o.missing === String(p[0])) ? [CL(r)] : [] }; }
                if (/SELECT value FROM agent_office_config WHERE key = \$1/.test(q)) return { rows: [] };
                if (/^\s*(INSERT|UPDATE|DELETE)/.test(q)) { st.writes.push(q.slice(0, 50)); if (/INSERT INTO agent_office_config/.test(q)) st.sent = JSON.parse(p[1]); return { rows: [] }; }
                if (/FROM pending_orders/.test(q)) return { rows: [{ created_by: '대표', created_by_id: 1 }] };
                return { rows: [] };
            } };
            return { st, deps: { pool, sleep: async () => { }, now: () => new Date('2026-12-01T15:00:00+09:00').getTime(), out: v => st.outs.push(v) } };
        };
        const ARGS = ['create', '3001', '--store', 'biz', '--from', TPL_NO, '--content-from', STORE_NO, '--name', '제주 홍귤 산하홍', '--price', '55000', '--opt-name1', '산하홍|로얄과 - 3kg=0', '--opt-name1', '산하홍|새 옵션=10000', '--dry'];
        const tryMain = async (args, o) => { const w = world(o); let err = null; try { await ND.main(args, w.deps); } catch (e) { err = e.message; } return { w, err, out: w.st.outs[0] }; };
        const a = await tryMain(ARGS);
        ok('ⓓ --dry = 요청 줄·쓰기 0', !a.err && a.w.st.writes.length === 0 && a.out && a.out.dry === true && a.out.store === 'biz', a.err || a.out);
        ok('ⓓ 요청 꼴 = store biz · 틀·내용 번호 · 판매가 · 옵션', a.out && J(a.out.request) === J({ op: 'create', order_id: 3001, from_product_no: TPL_NO, name: '제주 홍귤 산하홍', hidden: true, options: a.out.request.options, sale_price: 55000, store: 'biz', content_from_product_no: STORE_NO }) && a.out.request.options.length === 2);
        const cardText = a.out ? J(a.out.card) : '';
        ok('ⓓ 카드 = 스토어 결제가 / 직영몰 안 나란히(32,200 ↔ 24,700 · 차이 -7,500)', /산하홍 \/ 로얄과 - 3kg \| 32,200원 \| 24,700원 \| -7,500/.test(cardText), cardText.slice(0, 900));
        ok('ⓓ 카드 = 스토어에 없는 옵션 표시 · 가격 확인 문장 · 틀 할인', /스토어에 없음 \| 34,700원/.test(cardText) && /직영몰 가격은 스토어와 따로/.test(cardText) && /즉시할인\(30,300원\)/.test(cardText));
        ok('ⓓ 카드 = 스토어 보관 시각 · 안 가져오는 칸 · 다른 상품 버튼 안내', /보관본 502\(12-01 14:00 보관\)/.test(cardText) && /태그·페이지 제목 = 비워서 등록/.test(cardText) && /상품속성·무게·단위가격 = 틀 상품 것/.test(cardText) && /스토어 상품으로 가요/.test(cardText), cardText.slice(-700));
        const na = await tryMain(ARGS, { noAt: true }); ok('ⓓ 보관 시각을 못 읽으면 그렇게 적음', !na.err && /보관 시각 모름/.test(J(na.out.card)));
        for (const [label, drop, re] of [['--content-from 없음', '--content-from', /--content-from/], ['--price 없음', '--price', /--price/]]) { const i = ARGS.indexOf(drop); const r = await tryMain(ARGS.slice(0, i).concat(ARGS.slice(i + 2))); ok('ⓓ ' + label + ' = 멈춤 · 쓰기 0', !!r.err && re.test(r.err) && r.w.st.writes.length === 0, r.err); }
        const noOpt = await tryMain(ARGS.filter((x, i) => x !== '--opt-name1' && ARGS[i - 1] !== '--opt-name1'));
        ok('ⓓ 옵션 없음 = 멈춤', !!noOpt.err && /옵션을 직접/.test(noOpt.err), noOpt.err);
        const r1 = await tryMain(ARGS, { tplStore: null }); ok('ⓓ 틀 보관본이 스토어 것 = 멈춤', !!r1.err && /직영몰 것이 아니/.test(r1.err), r1.err);
        const r2 = await tryMain(ARGS, { stoStore: 'biz' }); ok('ⓓ 내용 보관본이 직영몰 것 = 멈춤', !!r2.err && /스토어 상품번호/.test(r2.err), r2.err);
        const r3 = await tryMain(ARGS, { missing: STORE_NO }); ok('ⓓ 내용 상품을 show 안 했으면 멈춤', !!r3.err && /먼저 show/.test(r3.err), r3.err);
        const r4 = await tryMain(['create', '3001', '--from', TPL_NO, '--content-from', STORE_NO, '--name', 'x', '--dry']); ok('ⓓ --store biz 없이 --content-from = 멈춤', !!r4.err && /create --store biz/.test(r4.err), r4.err);
        const r5 = await tryMain(['plan', '501', '--content-from', STORE_NO, '--store', 'biz']); ok('ⓓ create 아닌 명령에 --content-from = 멈춤', !!r5.err && /create --store biz/.test(r5.err), r5.err);
        const r6 = await tryMain(['create', '3001', '--from', '6400134206', '--name', '스토어 새 상품', '--dry']);
        ok('ⓓ 스토어 create --dry 는 종전 꼴(요청에 store·content_from 없음)', !r6.err && r6.out && r6.out.dry === true && !('store' in r6.out.request) && !('content_from_product_no' in r6.out.request) && !('store' in r6.out), r6.err || r6.out);
    }
    console.log(`#1334-C3 biz-create: 통과 ${pass} · 실패 ${fail}`);
    process.exit(fail ? 1 : 0);
})().catch(e => { console.log('오류', e); process.exit(1); });
