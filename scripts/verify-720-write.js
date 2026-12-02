// #720-B 검증 — 네이버 상품 쓰기 러너(server.js 「#720-B 시작」~「#720-B 끝」)를 떼어 가짜 deps 로 돌린다.
//   실DB·네이버 호출 0: pool 은 메모리 가짜(naver_product_backups·pending_orders 두 표만 흉내) · call 은 가짜 네이버
//   (채널 상품 GET/PUT · 원상품 change-status · 상품 목록 search · 그림 올리기).
//   실행: node scripts/verify-720-write.js
'use strict';
const fs = require('fs');
const path = require('path');

const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
const a = src.indexOf('// #720-B 시작'), b = src.indexOf('// #720-B 끝');
if (a < 0 || b <= a) { console.error('server.js 에서 #720-B 구간을 못 찾음'); process.exit(1); }
const mod = new Function(src.slice(a, b) + '\nreturn { naverProductWriteRun, npwDiff, npwSummary, NPW_FIELDS, npwDetailSame };')();

let pass = 0, failN = 0;
const ok = (cond, name, extra) => { if (cond) { pass++; console.log('  ✅', name); } else { failN++; console.log('  ❌', name, extra !== undefined ? JSON.stringify(extra).slice(0, 400) : ''); } };
const quiet = async (fn) => { const o = console.error; console.error = () => {}; try { return await fn(); } finally { console.error = o; } };

// ── 가짜 pool ──────────────────────────────────────────
function fakePool(orders, cfg = { detail_enabled: true, put_enabled: true }) {   // cfg = 'naver_product_write' 설정 행(null = 행 없음)
    const backups = []; let seq = 0;
    const find = (id) => backups.find(x => x.id === id);
    return {
        backups,
        async query(sql, p = []) {
            if (/FROM agent_office_config WHERE key = 'naver_product_write'/.test(sql)) return { rows: cfg ? [{ value: cfg }] : [] };
            if (/FROM pending_orders WHERE id = ANY/.test(sql)) return { rows: orders.filter(o => p[0].includes(o.id)) };
            if (/FROM pending_orders o LEFT JOIN users u/.test(sql)) return { rows: orders.filter(o => o.id === p[0]).map(o => ({ ...o, approved_at: o.approved_at || null, role: o.role || null, position: o.position || null })) };
            if (/^\s*INSERT INTO naver_product_backups \(product_no, origin_product_no, order_id, before_json, created_by\)/.test(sql)) {
                const r = { id: ++seq, product_no: p[0], origin_product_no: p[1], order_id: p[2], before_json: JSON.parse(p[3]), created_by: p[4], patch_json: null, after_json: null, applied_at: null, reverted_at: null, result_json: null };
                backups.push(r); return { rows: [{ id: r.id }] };
            }
            if (/SELECT \* FROM naver_product_backups WHERE id = \$1/.test(sql)) { const r = find(p[0]); return { rows: r ? [JSON.parse(JSON.stringify(r))] : [] }; }
            if (/SET patch_json = \$2::jsonb, applied_at = COALESCE\(applied_at, NOW\(\)\)/.test(sql)) { const r = find(p[0]); r.patch_json = JSON.parse(p[1]); r.applied_at = r.applied_at || new Date(); return { rows: [] }; }
            if (/SET patch_json = \$2::jsonb, result_json = \$3::jsonb/.test(sql)) { const r = find(p[0]); r.patch_json = JSON.parse(p[1]); r.result_json = JSON.parse(p[2]); return { rows: [] }; }
            if (/SET after_json = \$2::jsonb, result_json = \$3::jsonb/.test(sql)) { const r = find(p[0]); r.after_json = JSON.parse(p[1]); r.result_json = JSON.parse(p[2]); return { rows: [] }; }
            if (/count\(\*\)::int AS n FROM naver_product_backups WHERE result_json->>'op' IN \('create', 'create_unknown'\)/.test(sql)) return { rows: [{ n: backups.filter(x => x.result_json && ['create', 'create_unknown'].includes(x.result_json.op)).length }] };
            if (/^\s*INSERT INTO naver_product_backups \(product_no, origin_product_no, order_id, before_json, created_by, result_json\)/.test(sql)) {
                const r = { id: ++seq, product_no: p[0], origin_product_no: p[1], order_id: p[2], before_json: JSON.parse(p[3]), created_by: p[4], patch_json: null, after_json: null, applied_at: null, reverted_at: null, result_json: JSON.parse(p[5]) };
                backups.push(r); return { rows: [{ id: r.id }] };
            }
            if (/SET result_json = \$2::jsonb WHERE id = \$1/.test(sql)) { const r = find(p[0]); r.result_json = JSON.parse(p[1]); return { rows: [] }; }
            if (/SET result_json = COALESCE\(result_json, '\{\}'::jsonb\) \|\| \$2::jsonb WHERE id = \$1/.test(sql)) { const r = find(p[0]); r.result_json = { ...(r.result_json || {}), ...JSON.parse(p[1]) }; return { rows: [] }; }
            if (/SET reverted_at = NOW\(\)/.test(sql)) { const r = find(p[0]); r.reverted_at = new Date(); r.result_json = { ...(r.result_json || {}), ...JSON.parse(p[1]) }; return { rows: [] }; }
            // #1203-2 앞 보관본 스토어 조회 · 직영몰 보관본 넣기(store 'biz')
            if (/SELECT to_jsonb\(b\) ->> 'store' AS store FROM naver_product_backups b WHERE product_no = \$1 ORDER BY id DESC LIMIT 1/.test(sql)) { const r = backups.filter(x => x.product_no === p[0]).slice(-1)[0]; return { rows: r ? [{ store: r.store || null }] : [] }; }
            if (/^\s*INSERT INTO naver_product_backups \(product_no, origin_product_no, order_id, before_json, created_by(, result_json)?, store\)/.test(sql)) {
                const hasRes = /created_by, result_json, store/.test(sql);
                const r = { id: ++seq, product_no: p[0], origin_product_no: p[1], order_id: p[2], before_json: JSON.parse(p[3]), created_by: p[4], patch_json: null, after_json: null, applied_at: null, reverted_at: null, result_json: hasRes ? JSON.parse(p[5]) : null, store: 'biz' };
                backups.push(r); return { rows: [{ id: r.id }] };
            }
            throw new Error('가짜 pool 이 모르는 SQL: ' + sql.slice(0, 120));
        },
    };
}
// ── 가짜 네이버 ────────────────────────────────────────
const CH = '6400134206', ORIGIN = '9001';
function fakeNaver(product, opts = {}) {
    const st = { product: JSON.parse(JSON.stringify(product)), calls: [], puts: [], statusPuts: [] };
    const sum = () => { const oc = st.product.originProduct.detailAttribute.optionInfo.optionCombinations; st.product.originProduct.stockQuantity = oc.reduce((s, o) => s + o.stockQuantity, 0); };
    st.call = async (r) => {
        st.calls.push(r.method + ' ' + r.path);
        if (opts.delay) await new Promise(res => setTimeout(res, opts.delay));
        if (r.method === 'GET' && r.path === `/external/v2/products/channel-products/${CH}`) return JSON.parse(JSON.stringify(st.product));
        // #723-C 새 상품 등록 · 새 번호 GET(새 상품은 st.made 에 따로 · PUT 은 CH 만)
        if (r.method === 'POST' && r.path === '/external/v2/products') {
            if (opts.createFail) { const e = new Error('naver_relay_error_400'); e.status = 400; e.data = { message: '원문', invalidInputs: [{ name: 'originProduct.leafCategoryId' }] }; throw e; }
            st.creates = st.creates || []; st.creates.push(r.body);
            const no = String(7000 + st.creates.length), made = JSON.parse(JSON.stringify(r.body));
            made.originProduct.detailAttribute.optionInfo.optionCombinations.forEach((o, i) => { o.id = 80000 + i; });
            st.made = st.made || {}; st.made[no] = made;
            st.madeOrigin = st.madeOrigin || {}; st.madeOrigin[String(9500 + st.creates.length)] = no;
            if (opts.createNoNumbers && opts.searchNone) return {};
            if (opts.createNoNumbers) { st.searchMade = { originProductNo: 9500 + st.creates.length, channelProducts: [{ channelProductNo: Number(no), name: made.originProduct.name }] }; return {}; }
            return { originProductNo: 9500 + st.creates.length, smartstoreChannelProductNo: Number(no) };
        }
        if (r.method === 'GET' && st.made && st.made[r.path.split('/').pop()]) {
            if (opts.madeGetFail) { const e = new Error('naver_relay_error_500'); e.status = 500; throw e; }
            return JSON.parse(JSON.stringify(st.made[r.path.split('/').pop()]));
        }
        // 새 상품 change-status(원상품 95xx)
        const mo = r.method === 'PUT' && st.madeOrigin && (r.path.match(/origin-products\/(\d+)\/change-status$/) || [])[1];
        if (mo && st.madeOrigin[mo]) {
            st.madeStatusPuts = st.madeStatusPuts || []; st.madeStatusPuts.push(r.body);
            if (opts.madeStatusFail) { const e = new Error('naver_relay_error_400'); e.status = 400; e.data = { message: '원문' }; throw e; }
            st.made[st.madeOrigin[mo]].originProduct.statusType = r.body.statusType; return {};
        }
        if (r.method === 'PUT' && r.path === `/external/v2/products/channel-products/${CH}`) {
            if (opts.putFail) { const e = new Error('naver_relay_error_400'); e.status = 400; e.data = { message: '원문', invalidInputs: [{ name: 'originProduct.foo', message: 'x' }] }; throw e; }
            // 실측(10/17 레드키위): 바디의 statusType 이 지금과 다르면 400 invalid originProduct.statusType
            if (opts.outPut400 && st.product.originProduct.statusType === 'OUTOFSTOCK' && r.body.originProduct.statusType === 'OUTOFSTOCK') { const e = new Error('naver_relay_error_400'); e.status = 400; e.data = { message: '원문', invalidInputs: [{ name: 'originProduct.statusType' }] }; throw e; }   // #1179 실측(11/16 한라봉): 품절 상품 바디 OUTOFSTOCK = 400
            if (r.body.originProduct.statusType !== st.product.originProduct.statusType && !(opts.putSaleOk && r.body.originProduct.statusType === 'SALE')) { const e = new Error('naver_relay_error_400'); e.status = 400; e.data = { message: '원문', invalidInputs: [{ name: 'originProduct.statusType' }] }; throw e; }
            // #723-D 실측 흉내: 품절 상품에 재고 PUT(상태 그대로) = 400
            if (opts.putStockWhileOut400 && st.product.originProduct.statusType === 'OUTOFSTOCK' && r.body.originProduct.statusType === 'OUTOFSTOCK' && r.body.originProduct.detailAttribute.optionInfo.optionCombinations.some(o => o.stockQuantity > 0)) { const e = new Error('naver_relay_error_400'); e.status = 400; e.data = { message: '원문', invalidInputs: [{ name: 'originProduct.detailAttribute.optionInfo.optionCombinations[0].stockQuantity' }] }; throw e; }
            st.puts.push(r.body);
            const wasOut = st.product.originProduct.statusType === 'OUTOFSTOCK';
            st.product = JSON.parse(JSON.stringify(r.body));
            {   // #733-B: id 없는 새 조합에 네이버가 새 id 를 주는 척(지금 가장 큰 id + 1 부터) · opts.addReorder = 새 조합을 맨 앞으로(순서 바뀜 흉내)
                const oc = st.product.originProduct.detailAttribute.optionInfo.optionCombinations;
                let mx = Math.max(0, ...oc.filter(o => o.id != null).map(o => Number(o.id)));
                for (const o of oc) if (o.id == null) o.id = ++mx;
                if (opts.addReorder) oc.sort((a, b) => b.id - a.id);
                if (opts.sortById) oc.sort((a, b) => a.id - b.id);   // #1178 보낸 배열 순서를 무시하고 id 순으로 두는 네이버인 척
            }
            if (opts.putZeroStock) for (const o of st.product.originProduct.detailAttribute.optionInfo.optionCombinations) o.stockQuantity = 0;   // 재고가 0 으로 들어간 척
            sum();
            if (st.product.originProduct.stockQuantity === 0 && !opts.staySale) st.product.originProduct.statusType = 'OUTOFSTOCK';   // 문서: 조합 전부 0 = 품절 · staySale = 재고 0 인데 SALE 로 남기는 네이버인 척(#1179)
            else if (wasOut && opts.putAutoSale) st.product.originProduct.statusType = 'SALE';   // 재고 채우면 네이버가 판매로 되돌리는 척(미확정)
            if (opts.stripLinks) st.product.originProduct.detailContent = st.product.originProduct.detailContent.replace(/\shref="[^"]*"/g, '');   // 일반 href 도 지우는 네이버인 척
            if (opts.sideEffect) opts.sideEffect(st.product);   // 네이버가 다른 칸까지 바꾼 척
            return {};
        }
        if (r.method === 'POST' && r.path === '/external/v1/products/search') {
            return { contents: [...(opts.noOrigin ? [] : [{ originProductNo: Number(ORIGIN), channelProducts: [{ channelProductNo: Number(CH) }] }]), ...(st.searchMade ? [st.searchMade] : [])] };
        }
        if (r.method === 'PUT' && r.path === `/external/v1/products/origin-products/${ORIGIN}/change-status`) {
            st.statusPuts.push(r.body);
            if (opts.statusFromOut400 && r.body.statusType === 'SALE' && st.product.originProduct.statusType === 'OUTOFSTOCK') { const e = new Error('naver_relay_error_400'); e.status = 400; e.data = { message: '재고 수량 필수' }; throw e; }
            if (opts.csSaleNeedsStock && r.body.statusType === 'SALE' && st.product.originProduct.statusType === 'OUTOFSTOCK') {
                if (!(r.body.stockQuantity > 0)) { const e = new Error('naver_relay_error_400'); e.status = 400; e.data = { message: '재고 수량 필수' }; throw e; }
                st.product.originProduct.statusType = 'SALE'; return {};   // 상태만 판매 · 옵션 재고는 그대로 0(재고 PUT 이 따로 필요한 꼴)
            }
            st.product.originProduct.statusType = r.body.statusType;
            if (r.body.statusType === 'SALE' && st.product.originProduct.stockQuantity === 0) st.product.originProduct.statusType = 'OUTOFSTOCK';   // 문서: 재고 0 이면 품절 유지
            if (r.body.statusType === 'OUTOFSTOCK') { for (const o of st.product.originProduct.detailAttribute.optionInfo.optionCombinations) o.stockQuantity = 0; sum(); }
            return {};
        }
        if (r.method === 'POST' && r.path === '/external/v1/product-images/upload') {
            const f = r.body && r.body.__multipart && r.body.__multipart.files || [];
            return { images: f.map((x, i) => ({ url: `https://shop-phinf.pstatic.net/fake/${i}.jpg` })) };
        }
        throw new Error('가짜 네이버가 모르는 호출 ' + r.method + ' ' + r.path);
    };
    return st;
}
const PRODUCT = {
    originProduct: {
        statusType: 'SALE', name: '하우스감귤', stockQuantity: 50, salePrice: 29000,
        detailContent: '<p>첫 줄</p><p>둘째 줄</p>',
        images: { representativeImage: { url: 'https://x/1.jpg' }, optionalImages: [{ url: 'https://x/2.jpg' }] },
        detailAttribute: { naverShoppingSearchInfo: { catalogMatchingYn: false, modelName: 'x' },
            optionInfo: { optionCombinations: [{ id: 1, optionName1: '2.5kg', price: 0, stockQuantity: 20, usable: true }, { id: 2, optionName1: '4kg', price: 9000, stockQuantity: 30, usable: true }] } },
    },
    smartstoreChannelProduct: { channelProductDisplayStatusType: 'ON', naverShoppingRegistration: true },
};
const ORDERS = [{ id: 101, status: '처리중', is_deleted: false, created_by_id: 1, role: 'admin', position: '대표' },
    { id: 103, status: '처리중', is_deleted: false, created_by_id: 7, role: 'user', position: '사원' },
    { id: 104, status: '승인됨', is_deleted: false, created_by_id: 7, role: 'user', position: '사원', approved_at: '2026-10-17T00:00:00Z' },
    { id: 105, status: '대기', is_deleted: false, created_by_id: 990720, role: null, position: null }, { id: 102, status: '반려', is_deleted: false },
    { id: 201, status: '완료', is_deleted: false, image_data: 'data:image/png;base64,iVBORw0KGgo=', image_mime: 'image/png', file_name: null },
    { id: 202, status: '완료', is_deleted: false, image_data: 'data:application/pdf;base64,JVBER', image_mime: 'application/pdf', file_name: 'a.pdf' },
    { id: 203, status: '완료', is_deleted: false, image_data: 'data:image/jpeg;base64,' + 'A'.repeat(14 * 1024 * 1024), image_mime: 'image/jpeg', file_name: null }];
const audits = [];
const audit = async (x) => { audits.push(x); };
const LINKS = require(path.join(__dirname, '..', 'naver-detail-links.js'));
const mk = (product, opts) => { const db = fakePool(ORDERS), nv = fakeNaver(product || PRODUCT, opts); return { db, nv, deps: { pool: db, call: nv.call, audit, convertImageLinks: LINKS.convertImageLinks } }; };

(async () => {
    const run = (req, deps) => mod.naverProductWriteRun(req, { gapMs: 0, ...deps });
    const NEW_HTML = '<p>첫 줄</p><p>둘째 줄 — 고침</p>';

    console.log('① backup → apply(상세 한 줄) → 재조회 대조');
    {
        const { db, nv, deps } = mk();
        const b1 = await run({ op: 'backup', product_no: CH, order_id: 101, created_by: '시험' }, deps);
        ok(b1.ok && b1.backup_id === 1 && b1.origin_product_no === ORIGIN, 'backup 성공 · 원상품 번호 풀림', b1);
        ok(b1.summary && b1.summary.status === 'SALE' && b1.summary.images_n === 2 && b1.summary.options_n === 2, 'summary(status·images_n·options_n)', b1.summary);
        ok(JSON.stringify(db.backups[0].before_json) === JSON.stringify(PRODUCT) && db.backups[0].origin_product_no === ORIGIN, 'before_json = 네이버 응답 통째 · origin_product_no 저장');
        const a1 = await run({ op: 'apply', order_id: 101, backup_id: b1.backup_id, patch: { detail_html: NEW_HTML } }, deps);
        ok(a1.ok && a1.steps.join() === 'detail', 'apply 성공 · 길 = 통째 PUT 하나', a1);
        ok(a1.changed_paths.length === 1 && a1.changed_paths[0] === 'originProduct.detailContent', 'changed_paths = 1 (originProduct.detailContent)', a1.changed_paths);
        ok(a1.unexpected_paths.length === 0 && a1.not_applied.length === 0, 'unexpected 0 · not_applied 0');
        const put = nv.puts[0];
        ok(put && put.originProduct.detailContent === NEW_HTML && put.originProduct.salePrice === 29000 && put.originProduct.detailAttribute.optionInfo.optionCombinations[1].price === 9000
            && put.smartstoreChannelProduct.channelProductDisplayStatusType === 'ON', 'PUT 바디 = 보관본 통째 + 그 칸만(옵션·가격·채널 칸 그대로)');
        ok(put.originProduct.detailAttribute.naverShoppingSearchInfo, '카탈로그 매칭 아님 → naverShoppingSearchInfo 그대로 보냄');
        ok(nv.statusPuts.length === 0, '상세만 바꿀 땐 change-status 0');
        ok(db.backups[0].applied_at && db.backups[0].after_json && db.backups[0].patch_json.detail_html === NEW_HTML, '보관본에 applied_at·after_json·patch_json 저장');
        const again = await run({ op: 'apply', order_id: 101, backup_id: b1.backup_id, patch: { status: 'SUSPENSION' } }, deps);
        ok(!again.ok && /이미 적용/.test(again.error), '같은 보관본 두 번 apply 거절');

        console.log('③ revert 뒤 before 와 같음');
        const r1 = await run({ op: 'revert', order_id: 101, backup_id: b1.backup_id }, deps);
        ok(r1.ok && r1.same_as_before === true && r1.residual_paths.length === 0, 'revert 뒤 잔여 차이 0', r1);
        ok(JSON.stringify(nv.product) === JSON.stringify(PRODUCT), '가짜 네이버 상품 = 원본 그대로');
        ok(db.backups[0].reverted_at, 'reverted_at 저장');
        const r2 = await run({ op: 'revert', order_id: 101, backup_id: b1.backup_id }, deps);
        ok(!r2.ok && /이미 되돌린/.test(r2.error), '두 번 revert 거절');
        const acts = audits.map(x => x.action);
        ok(['naver_product_backup', 'naver_product_apply', 'naver_product_revert'].every(x => acts.includes(x)) && audits.every(x => x.source === 'naver-product-write'), 'audit 3종 · source naver-product-write');
    }

    console.log('②-a 판매 상태 = change-status(원상품 번호) · 되돌리기');
    {
        const { db, nv, deps } = mk();
        const b = await run({ op: 'backup', product_no: CH, order_id: 101 }, deps);
        const ap = await run({ op: 'apply', order_id: 101, backup_id: b.backup_id, patch: { status: 'SUSPENSION' } }, deps);
        ok(ap.ok && ap.steps.join() === 'status' && nv.puts.length === 0, '상태만 = change-status 하나(통째 PUT 0)', ap);
        ok(nv.statusPuts.length === 1 && JSON.stringify(nv.statusPuts[0]) === '{"statusType":"SUSPENSION"}', 'change-status 바디 = statusType 하나', nv.statusPuts);
        ok(nv.calls.includes(`PUT /external/v1/products/origin-products/${ORIGIN}/change-status`), '경로 = 원상품 번호');
        ok(ap.changed_paths.join() === 'originProduct.statusType' && ap.unexpected_paths.length === 0, 'changed = statusType · unexpected 0', ap.changed_paths);
        const rv = await run({ op: 'revert', order_id: 101, backup_id: b.backup_id }, deps);
        ok(rv.ok && rv.same_as_before && rv.steps.join() === 'status' && nv.statusPuts[1].statusType === 'SALE', '되돌리기 = change-status SALE · 잔여 0', rv);
        // 품절 — 옵션 재고가 0 으로 같이 움직여도 unexpected 아님 · 되돌리면 통째 PUT 으로 옵션 재고 복구 뒤 상태
        const k = mk();
        const b2 = await run({ op: 'backup', product_no: CH, order_id: 101 }, k.deps);
        const ap2 = await run({ op: 'apply', order_id: 101, backup_id: b2.backup_id, patch: { status: 'OUTOFSTOCK' } }, k.deps);
        ok(ap2.ok && ap2.unexpected_paths.length === 0 && ap2.changed_paths.some(p => /optionCombinations\[0\]\.stockQuantity/.test(p)), '품절 → 옵션 재고 0 은 예상 범위', ap2);
        const rv2 = await run({ op: 'revert', order_id: 101, backup_id: b2.backup_id }, k.deps);
        ok(rv2.ok && rv2.same_as_before && rv2.steps[0] === 'channel', '품절 되돌리기 = 통째 PUT(옵션 재고) 먼저(상태가 남으면 change-status) · 잔여 0', rv2);
        // 통째 PUT 이 상태를 안 되돌리는 네이버라도 change-status 가 이어서 맞춤
        const k2 = mk();
        const b4 = await run({ op: 'backup', product_no: CH, order_id: 101 }, k2.deps);
        await run({ op: 'apply', order_id: 101, backup_id: b4.backup_id, patch: { status: 'OUTOFSTOCK' } }, k2.deps);
        k2.nv.call = (orig => async (req) => { if (req.method === 'PUT' && /channel-products/.test(req.path)) { const keep = k2.nv.product.originProduct.statusType; const r = await orig(req); k2.nv.product.originProduct.statusType = keep; return r; } return orig(req); })(k2.nv.call);
        const rv4 = await quiet(() => run({ op: 'revert', order_id: 101, backup_id: b4.backup_id }, { pool: k2.db, call: k2.nv.call, audit }));
        ok(rv4.ok && rv4.same_as_before && rv4.steps.join() === 'channel,status' && rv4.status_after_put === 'OUTOFSTOCK' && k2.nv.statusPuts.length === 1 && JSON.stringify(k2.nv.statusPuts[0]) === '{"statusType":"SALE"}'
            && rv4.sale_attempts.map(x => x.via + ':' + x.code + ':' + x.status_after).join() === 'channel+SALE:400:OUTOFSTOCK,channel:null:OUTOFSTOCK,change-status:null:SALE' && rv4.sale_ok.ok,
            '#721-B 안전망: 통째 PUT 뒤 품절이면 change-status SALE 1회 → 판매 · attempts 두 줄', rv4);
        // 안전망도 400 이면 오류 · attempts 에 두 code · 재고 복원 ✓ · 상태 남음
        const k3 = mk(null, { statusFromOut400: true });
        const b5 = await run({ op: 'backup', product_no: CH, order_id: 101 }, k3.deps);
        await run({ op: 'apply', order_id: 101, backup_id: b5.backup_id, patch: { status: 'OUTOFSTOCK' } }, k3.deps);
        k3.nv.call = (orig => async (req) => { if (req.method === 'PUT' && /channel-products/.test(req.path)) { const keep = k3.nv.product.originProduct.statusType; const r = await orig(req); k3.nv.product.originProduct.statusType = keep; return r; } return orig(req); })(k3.nv.call);
        const rv5 = await quiet(() => run({ op: 'revert', order_id: 101, backup_id: b5.backup_id }, { pool: k3.db, call: k3.nv.call, audit }));
        ok(!rv5.ok && rv5.steps_done.join() === 'channel' && rv5.attempts.map(x => x.via + ':' + x.code).join() === 'channel+SALE:400,channel:null,change-status:400,change-status+stock:400' && rv5.stock_restored === true && rv5.status_now === 'OUTOFSTOCK' && /판매중이 아님/.test(rv5.note) && !k3.db.backups[0].reverted_at,
            '#723-D 네 가지 시도 전부 실패 → 오류 · attempts 4줄(code) · 재고 복원 ✓ · 상태 남음 · reverted_at 없음', rv5);
        // 원상품 번호를 못 푼 보관본
        const n = mk(null, { noOrigin: true });
        const b3 = await run({ op: 'backup', product_no: CH, order_id: 101 }, n.deps);
        ok(b3.ok && b3.origin_product_no === null, '원상품 번호 못 풀어도 보관은 됨');
        const ap3 = await run({ op: 'apply', order_id: 101, backup_id: b3.backup_id, patch: { status: 'SUSPENSION' } }, n.deps);
        ok(!ap3.ok && /원상품 번호/.test(ap3.error) && n.nv.statusPuts.length === 0, '그 보관본으로 상태 변경 거절');
    }

    console.log('②-b 재조회가 다른 칸까지 바뀌면 unexpected · 신선도');
    {
        const { nv, deps } = mk(null, { sideEffect: (p) => { p.originProduct.detailAttribute.optionInfo.optionCombinations[0].price = 1000; } });
        const b = await run({ op: 'backup', product_no: CH, order_id: 101 }, deps);
        const ap = await run({ op: 'apply', order_id: 101, backup_id: b.backup_id, patch: { detail_html: NEW_HTML } }, deps);
        ok(ap.ok, 'apply 자체는 성공(보고만)', ap);
        ok(ap.unexpected_paths.length === 1 && ap.unexpected_paths[0] === 'originProduct.detailAttribute.optionInfo.optionCombinations[0].price', 'unexpected = 옵션 0 가격', ap.unexpected_paths);
        const k = mk();
        const b2 = await run({ op: 'backup', product_no: CH, order_id: 101 }, k.deps);
        k.nv.product.originProduct.salePrice = 25000;   // 사람이 네이버에서 고친 척
        const ap2 = await run({ op: 'apply', order_id: 101, backup_id: b2.backup_id, patch: { detail_html: NEW_HTML } }, k.deps);
        ok(!ap2.ok && ap2.drift_paths && ap2.drift_paths[0] === 'originProduct.salePrice' && k.nv.puts.length === 0, '보관 뒤 바뀐 상품엔 PUT 안 함(drift)', ap2);
        // revert 전에 또 바뀌면 force 없이 거절
        const m = mk();
        const b3 = await run({ op: 'backup', product_no: CH, order_id: 101 }, m.deps);
        await run({ op: 'apply', order_id: 101, backup_id: b3.backup_id, patch: { detail_html: NEW_HTML } }, m.deps);
        m.nv.product.originProduct.name = '누가 고침';
        const rv = await run({ op: 'revert', order_id: 101, backup_id: b3.backup_id }, m.deps);
        ok(!rv.ok && /force/.test(rv.error) && m.nv.puts.length === 1, '적용 뒤 또 바뀌면 revert 거절(force 없이)');
        const rv2 = await run({ op: 'revert', order_id: 101, backup_id: b3.backup_id, force: true }, m.deps);
        ok(rv2.ok && m.nv.product.originProduct.detailContent === PRODUCT.originProduct.detailContent && m.nv.product.originProduct.name === '누가 고침'
            && rv2.residual_paths.join() === 'originProduct.name', 'force 면 우리 칸(상세)만 되돌리고 남의 변경(이름)은 유지 · 잔여로 보고', rv2);
    }

    console.log('④ 허용 밖 칸·재고·반려 지시·꼴 거절');
    {
        const { nv, deps } = mk();
        const b = await run({ op: 'backup', product_no: CH, order_id: 101 }, deps);
        const t = async (patch, re, name) => { const x = await run({ op: 'apply', order_id: 101, backup_id: b.backup_id, patch }, deps); ok(!x.ok && re.test(x.error), name, x); };
        await t({ salePrice: 1 }, /허용되지 않은 칸/, '화이트리스트 밖 키(salePrice) 거절');
        await t({ stock: 10 }, /재고는 옵션별로/, '상품 단위 재고 = 「옵션별로」 고정 문구로 거절');
        await t({}, /비었/, '빈 patch 거절');
        await t({ status: 'DELETE' }, /판매 상태/, '판매 상태 꼴 밖 거절');
        await t({ status: 'SALE' }, /이미 SALE/, '같은 상태 거절');
        await t({ detail_html: '<html><p>x</p></html>' }, /쓸 수 없는 태그/, '상세 금지 태그(html) 거절');
        await t({ detail_html: '<script>x</script>' }, /쓸 수 없는 태그/, '상세 금지 태그(script) 거절');
        await t({ detail_html: 'a'.repeat(320001) }, /너무 길/, '상세 320,000자 초과 거절');
        const x5 = await run({ op: 'backup', product_no: CH, order_id: 102 }, deps);
        ok(!x5.ok && /반려/.test(x5.error), '반려 지시 거절');
        const x6 = await run({ op: 'backup', product_no: CH, order_id: 999 }, deps);
        ok(!x6.ok && /찾지 못/.test(x6.error), '없는 지시 거절');
        const x7 = await run({ op: 'apply', product_no: '1111', order_id: 101, backup_id: b.backup_id, patch: { detail_html: NEW_HTML } }, deps);
        ok(!x7.ok && /상품 번호/.test(x7.error), '보관본과 다른 상품 번호 거절');
        ok(nv.puts.length === 0 && nv.statusPuts.length === 0, '거절된 요청은 쓰기 0');
        // 품절 → 판매인데 보관본 재고 0 = 거절(#721-B · 옵션 재고 입력은 다음 차례)
        const out0 = JSON.parse(JSON.stringify(PRODUCT)); out0.originProduct.statusType = 'OUTOFSTOCK'; out0.originProduct.stockQuantity = 0;
        for (const o of out0.originProduct.detailAttribute.optionInfo.optionCombinations) o.stockQuantity = 0;
        const s = mk(out0);
        const bs = await run({ op: 'backup', product_no: CH, order_id: 101 }, s.deps);
        const xs = await run({ op: 'apply', order_id: 101, backup_id: bs.backup_id, patch: { status: 'SALE' } }, s.deps);
        ok(!xs.ok && /품절 → 판매는 재고가 있어야/.test(xs.error) && s.nv.statusPuts.length === 0, '품절 → 판매 · 보관본 재고 0 이면 거절(쓰기 0)', xs);
        // 카탈로그 매칭 상품은 naverShoppingSearchInfo 를 빼고 보냄
        const cat = JSON.parse(JSON.stringify(PRODUCT)); cat.originProduct.detailAttribute.naverShoppingSearchInfo.catalogMatchingYn = true;
        const c = mk(cat);
        const bc = await run({ op: 'backup', product_no: CH, order_id: 101 }, c.deps);
        await quiet(() => run({ op: 'apply', order_id: 101, backup_id: bc.backup_id, patch: { detail_html: NEW_HTML } }, c.deps));
        ok(c.nv.puts[0] && !('naverShoppingSearchInfo' in c.nv.puts[0].originProduct.detailAttribute), '카탈로그 매칭 → naverShoppingSearchInfo 빼고 PUT');
    }

    console.log('⑤ 같은 상품 동시 거절');
    {
        const { nv, deps } = mk(null, { delay: 30 });
        const b = await run({ op: 'backup', product_no: CH, order_id: 101 }, deps);
        const [p1, p2] = await Promise.all([
            run({ op: 'apply', order_id: 101, backup_id: b.backup_id, patch: { detail_html: NEW_HTML } }, deps),
            run({ op: 'backup', product_no: CH, order_id: 101 }, deps),
        ]);
        const won = [p1, p2].filter(x => x.ok), lost = [p1, p2].filter(x => !x.ok);
        ok(won.length === 1 && lost.length === 1 && /진행 중/.test(lost[0].error), '동시 둘 중 하나만 · 나머지 「진행 중」 거절', [p1, p2]);
        ok(nv.puts.length <= 1, '동시 요청에도 PUT 최대 1회');
        const p3 = await run({ op: 'backup', product_no: CH, order_id: 101 }, deps);
        ok(p3.ok, '끝난 뒤엔 다시 됨(잠금 풀림)');
    }

    console.log('⑥ 그림 올리기');
    {
        const { nv, deps } = mk(null, { delay: 20 });
        const u1 = await run({ op: 'upload_image', order_id: 201, order_ids: [201] }, deps);
        ok(u1.ok && u1.urls.length === 1, '그림 1장 올림 → url 1', u1);
        ok(nv.calls[nv.calls.length - 1] === 'POST /external/v1/product-images/upload', '경로 = product-images/upload');
        const u2 = await run({ op: 'upload_image', order_id: 201, order_ids: [202] }, deps);
        ok(!u2.ok && /그림/.test(u2.error), 'PDF 첨부 거절');
        const u3 = await run({ op: 'upload_image', order_id: 201, order_ids: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] }, deps);
        ok(!u3.ok && /10장/.test(u3.error), '11장 거절');
        const u4 = await run({ op: 'upload_image', order_id: 201, order_ids: [203] }, deps);
        ok(!u4.ok && /10MB/.test(u4.error), '합계 10MB 초과 거절');
        // #736 files 로 바로 싣기 — order_id 는 기록용 · 결과 urls 순서 = files 순서 · 이름 정리
        const spy = []; const dS = { ...deps, call: async (r) => { if (r.path === '/external/v1/product-images/upload') spy.push(r.body.__multipart.files); return deps.call(r); } };
        const PNG = 'iVBORw0KGgo=', JPG = '/9j/4AAQ';
        const f1 = await run({ op: 'upload_image', order_id: 101, files: [{ name: '공유폴더/타이벡 1.png', mime: 'image/png', b64: PNG }, { name: 'h2.jpeg', mime: 'image/jpeg', b64: JPG }] }, dS);
        ok(f1.ok && f1.urls.length === 2 && spy[0].length === 2 && spy[0][0].name === '타이벡_1.png' && spy[0][1].name === 'h2.jpg' && spy[0][0].b64 === PNG && spy[0][1].mime === 'image/jpeg',
            'files 2장 = multipart 2장(순서 · 이름 정리 · 확장자 = mime) · urls 2', [f1, spy[0] && spy[0].map(x => x.name)]);
        const fx = async (req, re, name) => { const x = await run({ op: 'upload_image', order_id: 101, ...req }, deps); ok(!x.ok && re.test(x.error), name, x); };
        await fx({ files: [{ name: 'a', mime: 'image/png', b64: PNG }], order_ids: [201] }, /둘 중 하나만/, 'files + order_ids 같이 = 거절');
        await fx({ files: [{ name: 'a', mime: 'image/png', b64: 'data:image/png;base64,' + PNG }] }, /data: 없이/, 'b64 에 data: 머리 = 거절');
        await fx({ files: [{ name: 'a', mime: 'image/webp', b64: PNG }] }, /mime 은/, 'mime webp = 거절');
        await fx({ files: Array.from({ length: 11 }, () => ({ name: 'a', mime: 'image/png', b64: PNG })) }, /10장까지/, 'files 11장 = 거절');
        await fx({ files: [{ name: 'a', mime: 'image/png', b64: 'A'.repeat(14 * 1024 * 1024) }] }, /10MB/, 'files 합 10MB 넘음 = 거절');
        await fx({ files: [] }, /비었어요/, 'files 빈 배열 = 거절');
        await fx({ files: [{ name: 'a', mime: 'image/png', b64: PNG, url: 'x' }] }, /허용되지 않은 칸 url/, 'files 모르는 칸 = 거절');
        const [q1, q2] = await Promise.all([run({ op: 'upload_image', order_id: 201, order_ids: [201] }, deps), run({ op: 'upload_image', order_id: 201, order_ids: [201] }, deps)]);
        ok([q1, q2].filter(x => x.ok).length === 1 && /진행 중/.test([q1, q2].find(x => !x.ok).error), '그림 올리기 동시 1건만');
    }

    console.log('⑦ 네이버 오류 원문은 응답에 안 나감 · 칸 이름은 보관본에');
    {
        const db = fakePool(ORDERS);
        const call = async () => { const e = new Error('naver_relay_error_400'); e.status = 400; e.data = { message: '비밀 원문 SECRET' }; throw e; };
        const r = await quiet(() => run({ op: 'backup', product_no: CH, order_id: 101 }, { pool: db, call, audit }));
        ok(!r.ok && r.code === 400 && !JSON.stringify(r).includes('SECRET'), '고정 문구 + 코드만', r);
        const k = mk(null, {});
        const b = await run({ op: 'backup', product_no: CH, order_id: 101 }, k.deps);
        k.nv.call = (orig => async (req) => { if (req.method === 'PUT') { const e = new Error('naver_relay_error_400'); e.status = 400; e.data = { message: '원문', invalidInputs: [{ name: 'originProduct.foo' }] }; throw e; } return orig(req); })(k.nv.call);
        const r2 = await quiet(() => run({ op: 'apply', order_id: 101, backup_id: b.backup_id, patch: { detail_html: NEW_HTML } }, { pool: k.db, call: k.nv.call, audit }));
        const row = k.db.backups.find(x => x.id === b.backup_id);
        ok(!r2.ok && r2.code === 400 && !row.applied_at && JSON.stringify(row.result_json.invalid_fields) === '["originProduct.foo"]' && !JSON.stringify(r2).includes('foo'), 'PUT 400 → 적용 안 됨 · invalid_fields 는 보관본에만', [r2, row.result_json]);
    }

    console.log('⑧ 손질 1바퀴(워커2 점검): audit targetId · 승인 강제 · 그림 60초 · revert 는 지금 값 위에 · 금지 태그 증가만 · 호출 간격');
    {
        ok(audits.length > 0 && audits.every(x => x.targetId === null || (Number.isInteger(x.targetId) && x.targetId < 2 ** 31)), 'audit targetId = null 또는 2^31 미만(INTEGER 칸)', audits.map(x => x.targetId).slice(0, 5));
        ok(audits.filter(x => x.action !== 'naver_product_image_upload').every(x => x.changes && x.changes.product_no === CH), '상품 번호는 changes.product_no 에');
        // #727(대표 10/18): 승인 검사 없음 — 직원 지시도 apply · revert force 실행
        const k = mk();
        const b = await run({ op: 'backup', product_no: CH, order_id: 103 }, k.deps);
        ok(b.ok, '직원 지시 backup(읽기)은 됨');
        const x1 = await run({ op: 'apply', order_id: 103, backup_id: b.backup_id, patch: { detail_html: NEW_HTML } }, k.deps);
        ok(x1.ok && k.nv.puts.length > 0, '#727: 승인 없는 직원 지시 apply 도 실행', x1);
        k.nv.product.originProduct.name = '누가 고침';
        const x3 = await run({ op: 'revert', order_id: 103, backup_id: b.backup_id, force: true }, k.deps);
        ok(x3.ok, '#727: 직원 지시 revert force 도 실행', x3);
        const k2 = mk();
        const b2 = await run({ op: 'backup', product_no: CH, order_id: 104 }, k2.deps);
        const x2 = await run({ op: 'apply', order_id: 104, backup_id: b2.backup_id, patch: { detail_html: NEW_HTML } }, k2.deps);
        ok(x2.ok, '[승인] 받은 직원 지시 apply 됨', x2);
        const t = mk();
        const bt = await run({ op: 'backup', product_no: CH, order_id: 105 }, t.deps);
        const xt = await run({ op: 'apply', order_id: 105, backup_id: bt.backup_id, patch: { detail_html: NEW_HTML } }, t.deps);
        ok(xt.ok, '시험 번호 계정(≥990000) 지시는 통과', xt);
        // 그림 60초
        const seen = []; const g = mk();
        const callSpy = async (r) => { seen.push(r); return g.nv.call(r); };
        await run({ op: 'upload_image', order_id: 201, order_ids: [201] }, { pool: g.db, call: callSpy, audit });
        ok(seen[0] && seen[0].timeoutMs === 60000, '그림 올리기 요청 timeoutMs 60000');
        // revert = 지금 값 위에 — 사이에 팔려 줄어든 옵션 재고는 유지, 상세만 복원
        const r = mk();
        const br = await run({ op: 'backup', product_no: CH, order_id: 101 }, r.deps);
        r.nv.product.originProduct.detailAttribute.optionInfo.optionCombinations[0].stockQuantity = 17;   // 보관 뒤 팔림
        const ar = await run({ op: 'apply', order_id: 101, backup_id: br.backup_id, patch: { detail_html: NEW_HTML } }, r.deps);
        ok(ar.ok && ar.unexpected_paths.length === 0 && r.nv.puts[0].originProduct.detailAttribute.optionInfo.optionCombinations[0].stockQuantity === 17, 'apply 바디 = 지금 값(팔린 재고 17 유지) · 재고 변동은 drift 아님', ar);
        r.nv.product.originProduct.detailAttribute.optionInfo.optionCombinations[0].stockQuantity = 15;   // 적용 뒤 또 팔림
        const rr = await run({ op: 'revert', order_id: 101, backup_id: br.backup_id }, r.deps);
        const op = r.nv.product.originProduct;
        ok(rr.ok && rr.same_as_before && op.detailContent === PRODUCT.originProduct.detailContent && op.detailAttribute.optionInfo.optionCombinations[0].stockQuantity === 15, 'revert 뒤 상세만 복원 · 줄어든 재고 15 유지', rr);
        ok(rr.stock_paths.includes('originProduct.detailAttribute.optionInfo.optionCombinations[0].stockQuantity'), '재고 차이는 stock_paths 로 따로 보고');
        // 품절 되돌림: 0 된 조합만 보관본 값 · 품절 뒤 재고가 따로 채워진 조합은 안 덮음
        const s2 = mk();
        const bs2 = await run({ op: 'backup', product_no: CH, order_id: 101 }, s2.deps);
        await run({ op: 'apply', order_id: 101, backup_id: bs2.backup_id, patch: { status: 'OUTOFSTOCK' } }, s2.deps);
        s2.nv.product.originProduct.detailAttribute.optionInfo.optionCombinations[1].stockQuantity = 5;   // 품절 중 사람이 한 조합만 채움
        const rs2 = await run({ op: 'revert', order_id: 101, backup_id: bs2.backup_id }, s2.deps);
        const oc2 = s2.nv.product.originProduct.detailAttribute.optionInfo.optionCombinations;
        ok(rs2.ok && oc2[0].stockQuantity === 20 && oc2[1].stockQuantity === 5, '품절 되돌림 = 0 된 조합만 20 복원 · 사람이 채운 5 유지', [rs2, oc2.map(o => o.stockQuantity)]);
        // 상태만(SUSPENSION) 되돌림은 통째 PUT 없음
        const s3 = mk();
        const bs3 = await run({ op: 'backup', product_no: CH, order_id: 101 }, s3.deps);
        await run({ op: 'apply', order_id: 101, backup_id: bs3.backup_id, patch: { status: 'SUSPENSION' } }, s3.deps);
        const rs3 = await run({ op: 'revert', order_id: 101, backup_id: bs3.backup_id }, s3.deps);
        ok(rs3.ok && rs3.steps.join() === 'status' && s3.nv.puts.length === 0, '판매중지 되돌림 = change-status 하나(통째 PUT 0)');
        // 금지 태그 = 보관본보다 늘었을 때만
        const styled = JSON.parse(JSON.stringify(PRODUCT)); styled.originProduct.detailContent = '<style>.a{}</style><p>본문</p>';
        const st = mk(styled);
        const bst = await run({ op: 'backup', product_no: CH, order_id: 101 }, st.deps);
        const keep = await run({ op: 'apply', order_id: 101, backup_id: bst.backup_id, patch: { detail_html: '<style>.a{}</style><p>본문 고침</p>' } }, st.deps);
        ok(keep.ok, '원래 있던 style 1개 그대로면 통과', keep);
        const st2 = mk(styled);
        const bst2 = await run({ op: 'backup', product_no: CH, order_id: 101 }, st2.deps);
        const more = await run({ op: 'apply', order_id: 101, backup_id: bst2.backup_id, patch: { detail_html: '<style>.a{}</style><style>.b{}</style><p>x</p>' } }, st2.deps);
        ok(!more.ok && /style/.test(more.error), 'style 이 늘면 거절', more);
        // 호출 간격
        const gp = mk(); const t0 = Date.now();
        await mod.naverProductWriteRun({ op: 'backup', product_no: CH, order_id: 101 }, { ...gp.deps, gapMs: 60 });   // GET + search = 2콜
        ok(Date.now() - t0 >= 55, '호출 사이 간격 적용(gapMs)', Date.now() - t0);
    }

    console.log('⑨ #720-D 상세 잠금 · #721-B 통째 PUT 잠금(put_enabled) · 판매중지/재개는 늘 열림 · 시험 계정 통과');
    {
        for (const [cfg, name, re] of [[null, '설정 행 없음', /통째 수정은 네이버가/], [{ detail_enabled: true }, 'put_enabled 없음', /통째 수정은 네이버가/], [{ put_enabled: true, detail_enabled: false }, 'put_enabled · detail_enabled false', /상세 수정은 대표 확정 대기/]]) {
            const db = fakePool(ORDERS, cfg), nv = fakeNaver(PRODUCT);
            const deps = { pool: db, call: nv.call, audit };
            const b = await run({ op: 'backup', product_no: CH, order_id: 101 }, deps);
            const x = await run({ op: 'apply', order_id: 101, backup_id: b.backup_id, patch: { detail_html: NEW_HTML } }, deps);
            ok(!x.ok && re.test(x.error) && nv.puts.length === 0 && !db.backups[0].applied_at, `${name} → 상세 apply 거절(쓰기 0 · 적용 표시 0)`, x);
            const y = await run({ op: 'apply', order_id: 101, backup_id: b.backup_id, patch: { status: 'SUSPENSION' } }, deps);
            ok(y.ok && nv.statusPuts.length === 1, `${name} → 판매 상태 apply 는 됨`, y);
        }
        // 잠금 아래: 옵션·판매가·품목명·품절 걸기도 거절 · 판매중지만 됨
        {
            const db = fakePool(ORDERS, null), nv = fakeNaver(PRODUCT);
            const deps = { pool: db, call: nv.call, audit };
            const b = await run({ op: 'backup', product_no: CH, order_id: 101 }, deps);
            for (const [p, nm] of [[{ options: [{ id: 1, stock: 19 }] }, '옵션 재고'], [{ sale_price: 28000 }, '판매가'], [{ name: '새 이름' }, '품목명'], [{ status: 'OUTOFSTOCK' }, '품절 걸기']]) {
                const x = await run({ op: 'apply', order_id: 101, backup_id: b.backup_id, patch: p }, deps);
                ok(!x.ok && /통째 수정은 네이버가/.test(x.error), `잠금 → ${nm} 거절`, x);
            }
            ok(nv.puts.length === 0 && !db.backups[0].applied_at, '잠금 거절들 = 쓰기 0');
            // 시험 번호 계정(≥990000) 지시는 잠금 통과(상세 포함)
            const bt = await run({ op: 'backup', product_no: CH, order_id: 105 }, deps);
            const xt = await run({ op: 'apply', order_id: 105, backup_id: bt.backup_id, patch: { detail_html: NEW_HTML, options: [{ id: 1, stock: 19 }] } }, deps);
            ok(xt.ok && nv.puts.length === 1, '시험 계정 지시 = 잠금 통과(상세+옵션)', xt);
            const rt = await run({ op: 'revert', order_id: 105, backup_id: bt.backup_id }, deps);
            ok(rt.ok && rt.same_as_before, '잠금 아래에서도 revert 는 됨', rt);
        }
    }

    console.log('⑩ #721-B 품절 → 판매 복귀 · 「판매 정상 확인」(sale_ok)');
    {
        const first = (x) => x.originProduct.detailAttribute.optionInfo.optionCombinations;
        // backup 에 건들기 전 sale_ok
        const k = mk();
        const b = await run({ op: 'backup', product_no: CH, order_id: 101 }, k.deps);
        ok(b.sale_ok && b.sale_ok.ok === true && b.sale_ok.bad.length === 0 && b.sale_ok.stock_total === 50 && b.sale_ok.status === 'SALE', 'backup 결과 sale_ok = ✓(판매중 · 재고 50)', b.sale_ok);
        const ap = await run({ op: 'apply', order_id: 101, backup_id: b.backup_id, patch: { status: 'OUTOFSTOCK' } }, k.deps);
        ok(ap.ok && ap.sale_ok.ok === false && ap.sale_ok.bad.join() === 'status,stock', '품절 apply 뒤 sale_ok = ⚠ status·stock 만(가격·상세·그림 그대로)', ap.sale_ok);
        const rv = await run({ op: 'revert', order_id: 101, backup_id: b.backup_id }, k.deps);
        const putOut = k.nv.puts[0], put0 = k.nv.puts[1];
        ok(ap.steps.join() === 'channel' && putOut.originProduct.statusType === 'SALE' && first(putOut).every(o => o.stockQuantity === 0) && ap.not_applied.length === 0 && ap.after_summary.status === 'OUTOFSTOCK', '실측 반영(10/17 레드키위 400 statusType): 품절 걸기 = 통째 PUT 재고 0 만(바디 statusType 그대로) → 재조회 OUTOFSTOCK', [ap.steps, putOut && putOut.originProduct.statusType]);
        ok(rv.ok && rv.steps.join() === 'channel,status' && rv.status_after_put === 'OUTOFSTOCK' && k.nv.statusPuts.length === 1 && JSON.stringify(k.nv.statusPuts[0]) === '{"statusType":"SALE"}', '복귀 = 통째 PUT 재고만 → 품절 그대로면 change-status SALE 안전망', [rv, k.nv.statusPuts]);
        ok(put0.originProduct.statusType === 'OUTOFSTOCK' && first(put0).map(o => o.stockQuantity).join() === '20,30' && put0.originProduct.stockQuantity === 0, '복귀 PUT 바디 = 옵션 재고 20·30 · statusType 은 지금 값(안 바꿈) · 상품 단위 재고 안 고침', put0 && put0.originProduct);
        ok(rv.same_as_before && rv.sale_ok.ok === true && JSON.stringify(k.nv.product) === JSON.stringify(PRODUCT), '복귀 뒤 sale_ok ✓ · 잔여 0 · 상품 = 원본', rv.sale_ok);
        ok(k.db.backups[0].result_json.revert_sale_ok.ok === true && k.db.backups[0].result_json.revert_status_after_put === 'OUTOFSTOCK', '보관본 result_json 에 revert_sale_ok · status_after_put');
        // change-status 로 품절 복귀를 하는 네이버(400)여도 안 씀 → 통과
        const n = mk(null, { statusFromOut400: true, putAutoSale: true });
        const bn = await run({ op: 'backup', product_no: CH, order_id: 101 }, n.deps);
        await run({ op: 'apply', order_id: 101, backup_id: bn.backup_id, patch: { status: 'OUTOFSTOCK' } }, n.deps);
        const rn = await run({ op: 'revert', order_id: 101, backup_id: bn.backup_id }, n.deps);
        ok(rn.ok && rn.sale_ok.ok && n.nv.statusPuts.length === 0 && rn.sale_attempts.map(x => x.via + ':' + x.code).join() === 'channel+SALE:400,channel:null' && rn.steps.join() === 'channel', '재고 채우면 네이버가 판매로 되돌리는 경우 = PUT 하나로 끝 · change-status 0', rn);
        // 판매중지 되돌림은 종전대로 change-status statusType 하나
        const u = mk();
        const bu = await run({ op: 'backup', product_no: CH, order_id: 101 }, u.deps);
        await run({ op: 'apply', order_id: 101, backup_id: bu.backup_id, patch: { status: 'SUSPENSION' } }, u.deps);
        const ru = await run({ op: 'revert', order_id: 101, backup_id: bu.backup_id }, u.deps);
        ok(ru.ok && JSON.stringify(u.nv.statusPuts[1]) === '{"statusType":"SALE"}' && u.nv.puts.length === 0 && ru.sale_ok.ok, '판매중지 → 판매 = change-status statusType 하나 · sale_ok ✓', u.nv.statusPuts);
        // 재고가 0 으로 들어가 네이버가 품절 유지 → 오류 + 「재고 0 이라 품절 유지」 · 되돌림 표시 안 함
        const fo = {}; const f = mk(null, fo);
        const bf = await run({ op: 'backup', product_no: CH, order_id: 101 }, f.deps);
        await run({ op: 'apply', order_id: 101, backup_id: bf.backup_id, patch: { status: 'OUTOFSTOCK' } }, f.deps);
        fo.putZeroStock = true;
        const rf = await quiet(() => run({ op: 'revert', order_id: 101, backup_id: bf.backup_id }, f.deps));
        const rowf = f.db.backups[0];
        ok(!rf.ok && rf.steps_done.join() === 'channel,status,status' && rf.attempts.length === 4 && rf.stock_restored === false && rf.status_now === 'OUTOFSTOCK' && rf.note === '재고 0 이라 품절 유지', '재고 0 → 「재고 0 이라 품절 유지」 · 재고 복원 ✗ · 상태 남음', rf);
        ok(rf.sale_ok && rf.sale_ok.bad.join() === 'status,stock' && !rowf.reverted_at && rowf.result_json.revert_failed, 'sale_ok ⚠ status·stock · reverted_at 없음 · 보관본에 revert_failed', [rf.sale_ok, rowf.result_json]);
        // 통째 PUT 400 → 지금 상태 나눠 보고 · 원문 안 나감
        const qo = {}; const q = mk(null, qo);
        const bq = await run({ op: 'backup', product_no: CH, order_id: 101 }, q.deps);
        await run({ op: 'apply', order_id: 101, backup_id: bq.backup_id, patch: { status: 'OUTOFSTOCK' } }, q.deps);
        qo.putFail = true;
        const rq = await quiet(() => run({ op: 'revert', order_id: 101, backup_id: bq.backup_id }, q.deps));
        ok(!rq.ok && rq.attempts[1].via === 'channel' && rq.attempts[1].code === 400 && JSON.stringify(rq.attempts[1].invalid_fields) === '["originProduct.foo"]' && rq.attempts.length === 4 && rq.status_now === 'OUTOFSTOCK' && rq.stock_restored === false && !JSON.stringify(rq).includes('원문'), 'PUT 400 → 다음 시도로 · 칸 이름은 attempts 에 · 품절 그대로 · 원문 안 나감', rq);
        // apply 품절 → 판매(보관본 재고 있음) = change-status SALE + 재고 합
        const os = JSON.parse(JSON.stringify(PRODUCT)); os.originProduct.statusType = 'OUTOFSTOCK';
        const o = mk(os);
        const bo = await run({ op: 'backup', product_no: CH, order_id: 101 }, o.deps);
        ok(bo.sale_ok.ok === false && bo.sale_ok.bad.join() === 'status', '품절 상품 backup sale_ok = ⚠ status', bo.sale_ok);
        const ao = await run({ op: 'apply', order_id: 101, backup_id: bo.backup_id, patch: { status: 'SALE' } }, o.deps);
        ok(ao.ok && ao.steps.join() === 'channel,status' && o.nv.statusPuts.length === 1 && o.nv.puts[0].originProduct.statusType === 'OUTOFSTOCK' && ao.sale_ok.ok && ao.unexpected_paths.length === 0 && o.db.backups[0].applied_at, 'apply 품절 → 판매 = 통째 PUT(재고만) → change-status SALE · sale_ok ✓ · 적용 표시', [ao, o.nv.statusPuts]);
        // sale_ok 가 잡는 칸 — 옵션 가격 · 대표 그림 · 옵션 usable
        const g = mk(null, { sideEffect: (x) => { first(x)[0].price = 1000; x.originProduct.images.representativeImage.url = 'https://x/9.jpg'; first(x)[1].usable = false; } });
        const bg = await run({ op: 'backup', product_no: CH, order_id: 101 }, g.deps);
        const ag = await run({ op: 'apply', order_id: 101, backup_id: bg.backup_id, patch: { detail_html: NEW_HTML } }, g.deps);
        ok(ag.ok && ag.sale_ok.ok === false && ag.sale_ok.bad.join() === 'options_usable,option_price,rep_image', 'sale_ok ⚠ = usable·옵션 가격·대표 그림을 칸 이름으로 · 바꾼 상세는 ref(보관본+patch)와 같아 bad 아님', ag.sale_ok);
    }

    console.log('⑪ #721-B3 옵션·단가·품목명 · 재고만 넣어 판매 복귀 · 거절 상한');
    {
        const OC = (x) => x.originProduct.detailAttribute.optionInfo.optionCombinations;
        const OP = '/^originProduct\\.detailAttribute\\.optionInfo\\.optionCombinations/';
        // 판매가 + 옵션 추가금 + 품목명 = 통째 PUT 한 번 · 할인 칸 그대로 · 되돌리면 원본
        const P2 = JSON.parse(JSON.stringify(PRODUCT));
        P2.originProduct.customerBenefit = { immediateDiscountPolicy: { discountMethod: { value: 1000, unitType: 'WON' } } };
        P2.smartstoreChannelProduct.channelProductName = '하우스감귤';
        const k = mk(P2);
        const b = await run({ op: 'backup', product_no: CH, order_id: 101 }, k.deps);
        const patch = { sale_price: 30000, name: '제주 하우스감귤', options: [{ id: 2, price: 10000 }] };
        const ap = await run({ op: 'apply', order_id: 101, backup_id: b.backup_id, patch }, k.deps);
        const put = k.nv.puts[0];
        ok(ap.ok && ap.steps.join() === 'channel' && k.nv.puts.length === 1 && k.nv.statusPuts.length === 0, '판매가·품목명·옵션 = 통째 PUT 한 번(change-status 0)', ap);
        ok(put.originProduct.salePrice === 30000 && put.originProduct.name === '제주 하우스감귤' && put.smartstoreChannelProduct.channelProductName === '제주 하우스감귤' && OC(put)[1].price === 10000 && OC(put)[0].price === 0
            && JSON.stringify(put.originProduct.customerBenefit) === JSON.stringify(P2.originProduct.customerBenefit) && OC(put)[1].stockQuantity === 30, 'PUT 바디 = 준 칸만(채널 상품명도 같은 글 · 할인·다른 옵션·재고 그대로)', put && put.originProduct);
        ok(['originProduct.salePrice', 'originProduct.name', 'smartstoreChannelProduct.channelProductName', 'originProduct.detailAttribute.optionInfo.optionCombinations[1].price'].every(p => ap.changed_paths.includes(p))
            && ap.unexpected_paths.length === 0 && ap.not_applied.length === 0 && ap.option_ids_kept === true, 'changed = 4칸 · unexpected 0 · not_applied 0 · 옵션 id 유지', ap.changed_paths);
        ok(ap.sale_ok.ok === true, 'sale_ok ref = 보관본+patch → 바꾼 가격은 bad 아님', ap.sale_ok);
        const row2 = ap.options_table.find(r => r.id === 2), row1 = ap.options_table.find(r => r.id === 1);
        ok(row2.before.pay === 37000 && row2.after.pay === 39000 && row2.changed.join() === 'price,pay' && row1.before.pay === 28000 && row1.after.pay === 29000 && row1.changed.join() === 'pay', '옵션 표 결제가 = 판매가 − 할인(원 1,000) + 추가금 · 전 → 후', ap.options_table);
        ok(ap.price_basis.sale_price_before === 29000 && ap.price_basis.sale_price_after === 30000 && ap.price_basis.discount.unitType === 'WON', 'price_basis', ap.price_basis);
        const rv = await run({ op: 'revert', order_id: 101, backup_id: b.backup_id }, k.deps);
        ok(rv.ok && rv.same_as_before && JSON.stringify(k.nv.product) === JSON.stringify(P2) && rv.steps.join() === 'channel' && rv.sale_ok.ok, '되돌리기 = 판매가·품목명·채널 상품명·추가금 보관본 값 · 상품 = 원본', rv);
        // 채널 상품명이 비어 있으면 원상품 이름만
        const e = mk();
        const be = await run({ op: 'backup', product_no: CH, order_id: 101 }, e.deps);
        await run({ op: 'apply', order_id: 101, backup_id: be.backup_id, patch: { name: '새 이름' } }, e.deps);
        ok(e.nv.puts[0].originProduct.name === '새 이름' && !('channelProductName' in e.nv.puts[0].smartstoreChannelProduct), '채널 상품명 빈 상품 = originProduct.name 만');
        // PERCENT 할인 결제가
        const P3 = JSON.parse(JSON.stringify(PRODUCT)); P3.originProduct.customerBenefit = { immediateDiscountPolicy: { discountMethod: { value: 10, unitType: 'PERCENT' } } };
        const pc = mk(P3);
        const bpc = await run({ op: 'backup', product_no: CH, order_id: 101 }, pc.deps);
        const apc = await run({ op: 'apply', order_id: 101, backup_id: bpc.backup_id, patch: { options: [{ id: 2, price: 9500 }] } }, pc.deps);
        ok(apc.ok && apc.options_table.find(r => r.id === 2).after.pay === 29000 - 2900 + 9500 && apc.options_table.find(r => r.id === 1).before.pay === 26100, '결제가 PERCENT = floor(판매가×10%) 차감', apc.options_table);
        // 옵션 재고 −1 → 기대 경로(stock_paths 아님) · 되돌리면 보관본 재고
        const s = mk();
        const bs = await run({ op: 'backup', product_no: CH, order_id: 101 }, s.deps);
        const as = await run({ op: 'apply', order_id: 101, backup_id: bs.backup_id, patch: { options: [{ id: 1, stock: 19 }] } }, s.deps);
        ok(as.ok && as.changed_paths.includes('originProduct.detailAttribute.optionInfo.optionCombinations[0].stockQuantity') && as.unexpected_paths.length === 0 && as.stock_paths.length === 0 && OC(s.nv.product)[0].stockQuantity === 19 && OC(s.nv.product)[1].stockQuantity === 30, '옵션 재고 −1 = 그 옵션만 · 기대 경로 · 상품 재고 합 변화도 기대', as);
        const rs = await run({ op: 'revert', order_id: 101, backup_id: bs.backup_id }, s.deps);
        ok(rs.ok && rs.same_as_before && OC(s.nv.product)[0].stockQuantity === 20 && rs.sale_ok.ok, '되돌리면 그 옵션 재고 20(보관본)', rs);
        // 숨김 = usable:false · sale_ok 는 ref 에도 숨김이라 bad 아님
        const h = mk();
        const bh = await run({ op: 'backup', product_no: CH, order_id: 101 }, h.deps);
        const ah = await run({ op: 'apply', order_id: 101, backup_id: bh.backup_id, patch: { options: [{ id: 2, usable: false }] } }, h.deps);
        ok(ah.ok && OC(h.nv.product).length === 2 && OC(h.nv.product)[1].usable === false && ah.sale_ok.ok === true, '숨김 = usable:false(배열에서 안 뺌) · 일부러 숨긴 옵션은 sale_ok bad 아님', ah.sale_ok);
        const bh2 = await run({ op: 'backup', product_no: CH, order_id: 101 }, h.deps);
        ok(bh2.sale_ok.ok === true, '숨긴 옵션이 있는 상품도 backup sale_ok ✓(영원히 ⚠ 아님)', bh2.sale_ok);
        // 재조회에서 옵션 id·관리코드가 바뀌면 unexpected 'option_regenerated'
        const g = mk(null, { sideEffect: (x) => { OC(x)[0].sellerManagerCode = 'NEW'; } });
        const bg = await run({ op: 'backup', product_no: CH, order_id: 101 }, g.deps);
        const ag = await run({ op: 'apply', order_id: 101, backup_id: bg.backup_id, patch: { options: [{ id: 2, price: 9100 }] } }, g.deps);
        ok(ag.ok && ag.option_ids_kept === false && ag.unexpected_paths.includes('option_regenerated:1'), '옵션 관리코드 바뀜 → option_regenerated · option_ids_kept false', ag);
        // 품절 상품에 재고만 넣기 = 판매 복귀 길(auto_sale) · 되돌리면 다시 품절
        const O0 = JSON.parse(JSON.stringify(PRODUCT)); O0.originProduct.statusType = 'OUTOFSTOCK'; O0.originProduct.stockQuantity = 0; for (const o of OC(O0)) o.stockQuantity = 0;
        const a0 = mk(O0);
        const ba = await run({ op: 'backup', product_no: CH, order_id: 101 }, a0.deps);
        const aa = await run({ op: 'apply', order_id: 101, backup_id: ba.backup_id, patch: { options: [{ id: 1, stock: 5 }] } }, a0.deps);
        ok(aa.ok && aa.auto_sale === true && aa.steps.join() === 'channel,status' && a0.nv.product.originProduct.statusType === 'SALE' && OC(a0.nv.product)[0].stockQuantity === 5 && OC(a0.nv.product)[1].stockQuantity === 0 && aa.unexpected_paths.length === 0, '품절 + 재고만 = auto_sale(통째 PUT 재고 → change-status SALE) · 준 옵션만 재고', aa);
        const ra = await run({ op: 'revert', order_id: 101, backup_id: ba.backup_id }, a0.deps);
        ok(ra.ok && ra.same_as_before && a0.nv.product.originProduct.statusType === 'OUTOFSTOCK' && OC(a0.nv.product).every(o => o.stockQuantity === 0) && a0.nv.statusPuts.length === 1 && a0.nv.puts[a0.nv.puts.length - 1].originProduct.statusType === 'SALE', '되돌리기 = 통째 PUT 재고 0(바디 statusType 그대로) → 네이버가 품절 · change-status 추가 0', ra);
        // 품절 → 판매(status SALE) + 재고 같이
        const a1 = mk(O0);
        const bb = await run({ op: 'backup', product_no: CH, order_id: 101 }, a1.deps);
        const ab = await run({ op: 'apply', order_id: 101, backup_id: bb.backup_id, patch: { status: 'SALE', options: [{ id: 2, stock: 7 }] } }, a1.deps);
        ok(ab.ok && ab.auto_sale === false && a1.nv.product.originProduct.statusType === 'SALE' && OC(a1.nv.product)[1].stockQuantity === 7, '품절 → 판매 + 옵션 재고 = 한 번에', ab);
        // 판매중지 + 판매가 = PUT 먼저 → change-status
        const ss = mk();
        const bss = await run({ op: 'backup', product_no: CH, order_id: 101 }, ss.deps);
        const ass = await run({ op: 'apply', order_id: 101, backup_id: bss.backup_id, patch: { status: 'SUSPENSION', sale_price: 28000 } }, ss.deps);
        ok(ass.ok && ass.steps.join() === 'channel,status' && ss.nv.product.originProduct.salePrice === 28000 && ss.nv.product.originProduct.statusType === 'SUSPENSION', '판매중지 + 판매가 = 통째 PUT → change-status', ass);
        // 원상품 번호 없어도 품절 걸기는 됨(채널 번호 통째 PUT)
        const no = mk(null, { noOrigin: true });
        const bno = await run({ op: 'backup', product_no: CH, order_id: 101 }, no.deps);
        const ano = await run({ op: 'apply', order_id: 101, backup_id: bno.backup_id, patch: { status: 'OUTOFSTOCK' } }, no.deps);
        ok(ano.ok && no.nv.product.originProduct.statusType === 'OUTOFSTOCK', '원상품 번호 없어도 품절 걸기 됨(채널 통째 PUT)', ano);
        // 전이표: 품절 → 판매중지 거절(change-status 는 SALE↔SUSPENSION 만)
        const tz = mk(O0);
        const btz = await run({ op: 'backup', product_no: CH, order_id: 101 }, tz.deps);
        const xtz = await run({ op: 'apply', order_id: 101, backup_id: btz.backup_id, patch: { status: 'SUSPENSION' } }, tz.deps);
        ok(!xtz.ok && /바꿀 수 없는 전이/.test(xtz.error), '품절 → 판매중지 거절(전이표 정정)', xtz);
        // 거절 상한
        const r = mk();
        const br = await run({ op: 'backup', product_no: CH, order_id: 101 }, r.deps);
        const t = async (patch, re, name) => { const x = await run({ op: 'apply', order_id: 101, backup_id: br.backup_id, patch }, r.deps); ok(!x.ok && re.test(x.error), name, x); };
        await t({ options: [{ price: 1000 }] }, /새 옵션 추가/, '새 옵션(id 없음) 거절');
        await t({ options: [{ id: 99, price: 1000 }] }, /이 상품에 없어요/, '없는 옵션 id 거절');
        await t({ options: [{ id: 1, price: 100 }, { id: 1, price: 200 }] }, /두 번/, '같은 id 두 번 거절');
        await t({ options: [{ id: 2, price: 9000 }] }, /지금과 같은 값/, '같은 값 거절');
        await t({ options: [{ id: 1, price: 1.5 }] }, /정수/, '추가금 소수 거절');
        await t({ options: [{ id: 1, stock: -1 }] }, /0 이상 정수/, '재고 음수 거절');
        await t({ options: [{ id: 1, foo: 1 }] }, /허용되지 않은 칸 foo/, '옵션 모르는 칸 거절');
        await t({ options: [{ id: 1, name1: '' }] }, /1~50자/, '옵션명 빈 글 거절');
        await t({ options: Array.from({ length: 21 }, (_, i) => ({ id: i + 1, price: 1 })) }, /20개까지/, '옵션 21개 거절');
        await t({ options: [{ id: 1, price: 300000 }] }, /10배/, '결제가 10배 이상 거절');
        await t({ sale_price: 2000 }, /10배/, '결제가 1/10 이하 거절');
        await t({ sale_price: 0 }, /0 보다 큰 정수/, '판매가 0 거절');
        await t({ sale_price: 29000 }, /지금과 같아요/, '판매가 같은 값 거절');
        await t({ options: [{ id: 1, price: -29500 }] }, /0 이하/, '결제가 0 이하 거절');
        await t({ name: '' }, /품목명이 비었/, '품목명 빈 글 거절');
        await t({ name: 'x'.repeat(101) }, /100자/, '품목명 100자 초과 거절');
        await t({ status: 'OUTOFSTOCK', options: [{ id: 1, stock: 3 }] }, /같이 바꿀 수 없어요/, '품절 + 옵션 재고 거절');
        await t({ customerBenefit: {} }, /허용되지 않은 칸/, '할인 칸 거절');
        ok(r.nv.puts.length === 0 && r.nv.statusPuts.length === 0, '거절된 요청은 쓰기 0');
        void OP;
    }

    console.log('⑫ #721-B 통째 PUT 상세 링크 보존 · 실패 step 이름 · 품절 판정');
    {
        // 스마트에디터 그림 링크(속성) · 이미 걸러진 링크(주석) 둘 다 → 일반 <a href> 로 PUT
        const LD = (u) => `{&quot;id&quot;:&quot;SE-1&quot;,&quot;linkUse&quot;:&quot;true&quot;,&quot;link&quot;:&quot;${u}&quot;}`;
        const PL = JSON.parse(JSON.stringify(PRODUCT));
        PL.originProduct.detailContent = `<p>글</p><a href="#" class="se-module-image-link" onclick="return false;" data-linktype="img" data-linkdata="${LD('https://smartstore.naver.com/akkome/products/1')}"><img src="https://x/a.jpg"></a>`
            + `<!-- Not Allowed Attribute Filtered ( onclick="return false;" data-linktype="img" data-linkdata="${LD('https://brand.naver.com/jejuakkome/products/2')}" ) --><a class="se-module-image-link"><img src="https://x/b.jpg"></a>`;
        const k = mk(PL);
        const b = await run({ op: 'backup', product_no: CH, order_id: 101 }, k.deps);
        const ap = await run({ op: 'apply', order_id: 101, backup_id: b.backup_id, patch: { options: [{ id: 1, stock: 19 }] } }, k.deps);
        const d = k.nv.puts[0].originProduct.detailContent;
        ok(ap.ok && ap.links_converted === 2 && ap.links_after === 2 && /href="https:\/\/smartstore\.naver\.com\/akkome\/products\/1" rel="noopener"/.test(d) && !/target="_blank"/.test(d) && /href="https:\/\/brand\.naver\.com\/jejuakkome\/products\/2"/.test(d), '옵션만 바꾼 PUT 도 상세 링크 2개(속성·주석) → 일반 href · links_converted 2 · links_after 2', [ap.links_converted, ap.links_after]);
        ok(!ap.unexpected_paths.includes('originProduct.detailContent') && ap.detail_filtered === true && ap.sale_ok.ok === true && ap.sale_ok.detail === 'filtered', '#724: 보낸 상세(링크 href)와 재조회가 같으면 거름 판정 = detail_filtered · unexpected 아님 · sale_ok detail ✓', [ap.unexpected_paths, ap.detail_filtered, ap.sale_ok]);
        // 네이버가 일반 href 까지 지우면 links_after 0 으로 드러남
        const sk = mk(PL, { stripLinks: true });
        const bs = await run({ op: 'backup', product_no: CH, order_id: 101 }, sk.deps);
        const as = await run({ op: 'apply', order_id: 101, backup_id: bs.backup_id, patch: { options: [{ id: 1, stock: 19 }] } }, sk.deps);
        ok(as.ok && as.links_converted === 2 && as.links_after === 0, '네이버가 href 를 지우면 links_after 0(실측 판정 칸)', [as.links_converted, as.links_after]);
        // 링크 함수가 없는 deps(옛 호출)면 그대로 보냄
        const nl = mk(PL); delete nl.deps.convertImageLinks;
        const bnl = await run({ op: 'backup', product_no: CH, order_id: 101 }, nl.deps);
        const anl = await run({ op: 'apply', order_id: 101, backup_id: bnl.backup_id, patch: { options: [{ id: 1, stock: 19 }] } }, nl.deps);
        ok(anl.ok && anl.links_converted === 0 && nl.nv.puts[0].originProduct.detailContent === PL.originProduct.detailContent, 'convertImageLinks 없으면 상세 바이트 그대로', anl.links_converted);
        // 품절 걸기 PUT 실패 step 이름 = channel(종전 'detail' 오기)
        const fo = { putFail: true }; const f = mk(null, fo);
        const bf = await run({ op: 'backup', product_no: CH, order_id: 101 }, f.deps);
        await quiet(() => run({ op: 'apply', order_id: 101, backup_id: bf.backup_id, patch: { status: 'OUTOFSTOCK' } }, f.deps));
        ok(f.db.backups[0].result_json.step === 'channel' && !f.db.backups[0].applied_at, '품절 걸기 PUT 실패 step = channel · 적용 표시 0', f.db.backups[0].result_json);
        const f2 = mk(null, { putFail: true });
        const bf2 = await run({ op: 'backup', product_no: CH, order_id: 101 }, f2.deps);
        await quiet(() => run({ op: 'apply', order_id: 101, backup_id: bf2.backup_id, patch: { detail_html: NEW_HTML } }, f2.deps));
        ok(f2.db.backups[0].result_json.step === 'detail', '상세만 PUT 실패 step = detail(종전 이름 유지)', f2.db.backups[0].result_json);
        // 재고 0 으로 보냈는데 네이버가 판매중으로 두면 not_applied 'status'
        const z = mk(null, { sideEffect: (x) => { x.originProduct.statusType = 'SALE'; } });
        const bz = await run({ op: 'backup', product_no: CH, order_id: 101 }, z.deps);
        const az = await run({ op: 'apply', order_id: 101, backup_id: bz.backup_id, patch: { status: 'OUTOFSTOCK' } }, z.deps);
        ok(az.ok && az.not_applied.includes('status') && z.nv.statusPuts.length === 0, '재고 0 뒤에도 판매중이면 not_applied status(change-status 로 우회 안 함)', az);
    }

    console.log('⑬ #723-C create — 본떠 새 상품 등록 · 비노출(WAIT → SUSPENSION) · 대표 그림 다시 올림 · 뺄 칸 설정 · 하루 상한 · 승인');
    {
        const TN = '테스트 한라봉(시험용 · 구매 금지)';
        const OCs = (x) => x.originProduct.detailAttribute.optionInfo.optionCombinations;
        const PC = JSON.parse(JSON.stringify(PRODUCT));
        PC.originProduct.images.representativeImage.url = 'https://shop-phinf.pstatic.net/20261001_1/rep.jpg';
        PC.originProduct.detailAttribute.seoInfo = { pageTitle: 'x' };
        OCs(PC)[0].sellerManagerCode = 'S1';
        const fetched = [];
        const fetchImage = async (u) => { fetched.push(u); return { mime: 'image/jpeg', b64: '/9j/4AAQ' }; };
        const mkc = (opts, cfg) => { const db = fakePool(ORDERS, cfg === undefined ? { detail_enabled: true, put_enabled: true } : cfg), nv = fakeNaver(PC, opts || {}); return { db, nv, deps: { pool: db, call: nv.call, audit, convertImageLinks: LINKS.convertImageLinks, fetchImage } }; };
        const k = mkc();
        const c = await run({ op: 'create', order_id: 105, from_product_no: CH, name: TN, created_by: '시험' }, k.deps);
        const body = k.nv.creates && k.nv.creates[0];
        ok(c.ok && c.product_no === '7001' && c.origin_product_no === '9501' && c.found_by === 'response' && c.backup_id, '시험 계정 create = 새 번호(응답) · 보관본', c);
        ok(body.originProduct.name === TN && body.originProduct.statusType === 'SALE' && body.smartstoreChannelProduct.channelProductDisplayStatusType === 'SUSPENSION' && body.smartstoreChannelProduct.naverShoppingRegistration === false,
            '등록 바디 = 새 이름 · SALE(WAIT 는 400 실측) · 전시중지 · 네이버쇼핑 미등록', body && { st: body.originProduct.statusType, ch: body.smartstoreChannelProduct });
        ok(JSON.stringify(k.nv.madeStatusPuts) === '[{"statusType":"SUSPENSION"}]' && c.status_step.ok && c.hidden === true && c.hidden_ok === true && c.status_now === 'SUSPENSION' && c.display === 'SUSPENSION' && c.shopping === false,
            '등록 뒤 change-status SUSPENSION · 결과 status_now·display·shopping 고정 칸 · hidden_ok', c);
        ok(OCs(body).every(o => o.id == null && o.sellerManagerCode == null && o.stockQuantity === 99999) && OCs(body).length === 2 && body.originProduct.detailAttribute.optionInfo.useStockManagement === true && body.originProduct.stockQuantity === 199998,
            '옵션 id·관리코드 빼고 본뜸 · 재고 99999 · useStockManagement true · 상품 재고 = 합', OCs(body));
        ok(!('seoInfo' in body.originProduct.detailAttribute) && !('naverShoppingSearchInfo' in body.originProduct.detailAttribute) && body.originProduct.salePrice === 29000 && body.originProduct.detailContent === PRODUCT.originProduct.detailContent,
            '기본 뺄 칸(seoInfo·naverShoppingSearchInfo) 제거 · 판매가·상세 그대로', Object.keys(body.originProduct.detailAttribute));
        ok(fetched[0] === PC.originProduct.images.representativeImage.url && body.originProduct.images.representativeImage.url === 'https://shop-phinf.pstatic.net/fake/0.jpg' && c.rep_image === 'https://shop-phinf.pstatic.net/fake/0.jpg'
            && k.nv.calls.indexOf('POST /external/v1/product-images/upload') < k.nv.calls.indexOf('POST /external/v2/products'), '대표 그림 = 받아서 그림 올리기 API 로 다시 올린 새 주소(등록 전에)', [fetched, c.rep_image]);
        ok(JSON.stringify(k.nv.product) === JSON.stringify(PC) && k.nv.puts.length === 0 && k.nv.statusPuts.length === 0, '원본 상품 쓰기 0(PUT·change-status 0)');
        const row = k.db.backups.find(x => x.id === c.backup_id);
        ok(row && row.product_no === '7001' && row.origin_product_no === '9501' && row.result_json.op === 'create' && row.result_json.from_product_no === CH && !row.applied_at && row.before_json.originProduct.statusType === 'SUSPENSION', '보관본 = 생성 직후 재조회 · op create', row && row.result_json);
        ok(audits.some(x => x.action === 'naver_product_create' && x.changes.product_no === '7001'), 'audit naver_product_create');
        // 그 보관본으로 바로 backup·apply 길이 이어짐(새 번호 GET)
        const bb = await run({ op: 'backup', product_no: '7001', order_id: 105 }, k.deps);
        ok(bb.ok && bb.summary.name === TN, '새 상품 번호로 backup 됨', bb);
        // 옵션·판매가 지정(재고 없으면 99999)
        const k2 = mkc();
        const c2 = await run({ op: 'create', order_id: 105, from_product_no: CH, name: TN, sale_price: 30000, options: [{ name1: '3kg', price: 0 }, { name1: '5kg', price: 12000, stock: 10 }, { name1: '10kg', price: 30000 }] }, k2.deps);
        const b2 = k2.nv.creates[0];
        ok(c2.ok && OCs(b2).map(o => o.optionName1 + ':' + o.price + ':' + o.stockQuantity).join() === '3kg:0:99999,5kg:12000:10,10kg:30000:99999' && b2.originProduct.stockQuantity === 200008 && b2.originProduct.salePrice === 30000, '옵션 3개·판매가 지정 · 재고 기본 99999 · 합 자동', OCs(b2));
        // 뺄 칸 = 설정 create_strip 이 있으면 그것으로 덮음
        const k3 = mkc(null, { put_enabled: true, create_strip: ['originProduct.detailAttribute.seoInfo', 'originProduct.customerBenefit'] });
        const c3 = await run({ op: 'create', order_id: 105, from_product_no: CH, name: TN }, k3.deps);
        const b3 = k3.nv.creates[0];
        ok(c3.ok && !('seoInfo' in b3.originProduct.detailAttribute) && ('naverShoppingSearchInfo' in b3.originProduct.detailAttribute) && k3.db.backups.find(x => x.id === c3.backup_id).result_json.strip.length === 2, '설정 create_strip 이 코드 기본을 덮음(재배포 없이)', Object.keys(b3.originProduct.detailAttribute));
        // 응답에 번호가 없으면 상품 목록에서 같은 이름으로
        const k4 = mkc({ createNoNumbers: true });
        const c4 = await run({ op: 'create', order_id: 105, from_product_no: CH, name: TN }, k4.deps);
        ok(c4.ok && c4.product_no === '7001' && c4.origin_product_no === '9501' && c4.found_by === 'search', '응답에 번호 없음 → 이름으로 찾아 채움', c4);
        // 판매중지 전환 실패 → WAIT 로 남음 · 결과에 보임 · 창구 apply status SUSPENSION 으로 풂(WAIT → SUSPENSION 전이)
        const k5 = mkc({ madeStatusFail: true });
        const c5 = await quiet(() => run({ op: 'create', order_id: 105, from_product_no: CH, name: TN }, k5.deps));
        ok(c5.ok && c5.status_now === 'SALE' && c5.status_step.ok === false && c5.hidden_ok === false && c5.display === 'SUSPENSION', '판매중지 전환 실패 = status_now SALE(전시는 중지) · hidden_ok false 로 드러남', c5);
        // 설정 create_status 가 있으면 등록 statusType 을 덮음(재배포 없이)
        const k7 = mkc(null, { put_enabled: true, create_status: 'SUSPENSION' });
        const c7 = await run({ op: 'create', order_id: 105, from_product_no: CH, name: TN }, k7.deps);
        ok(c7.ok && k7.nv.creates[0].originProduct.statusType === 'SUSPENSION' && c7.hidden_ok === true, '설정 create_status = 등록 statusType 덮음', [k7.nv.creates[0].originProduct.statusType, c7.hidden_ok]);
        const nv5call = k5.nv.call;
        const ap5 = await run({ op: 'apply', order_id: 105, backup_id: c5.backup_id, patch: { status: 'SUSPENSION' } }, { ...k5.deps, call: async (r) => { if (/change-status/.test(r.path)) { k5.nv.made['7001'].originProduct.statusType = r.body.statusType; return {}; } return nv5call(r); } });
        ok(ap5.ok && ap5.after_summary.status === 'SUSPENSION', 'WAIT → SUSPENSION apply 로 풂(전이표 WAIT)', ap5);
        // 「등록됐을 수 있는」 경우(번호 못 찾음 · 재조회 실패) = op create_unknown 행 · 상한에 셈 · 그 행으로 apply 안 됨
        const u1 = mkc({ createNoNumbers: true, searchNone: true });
        const cu1 = await quiet(() => run({ op: 'create', order_id: 105, from_product_no: CH, name: TN }, u1.deps));
        const ur1 = u1.db.backups.find(x => x.result_json.op === 'create_unknown');
        ok(!cu1.ok && /번호를 못 찾았어요/.test(cu1.error) && ur1 && ur1.result_json.note === 'no_channel_no', '번호 못 찾음 → 실패 응답 + create_unknown 행', [cu1, ur1 && ur1.result_json]);
        const u2 = mkc({ madeGetFail: true });
        const cu2 = await quiet(() => run({ op: 'create', order_id: 105, from_product_no: CH, name: TN }, u2.deps));
        const ur2 = u2.db.backups.find(x => x.result_json.op === 'create_unknown');
        ok(cu2.ok && cu2.backup_id === null && /재조회 실패/.test(cu2.error_note) && ur2 && ur2.product_no === '7001', '재조회 실패 → create_unknown 행(backup_id 없음)', [cu2, ur2 && ur2.result_json]);
        const xa = await run({ op: 'apply', order_id: 105, backup_id: ur2.id, patch: { sale_price: 1 } }, u2.deps);
        ok(!xa.ok && /등록 실패·불명 기록/.test(xa.error), 'create_unknown 행으로 apply 거절', xa);
        for (let i = 0; i < 2; i++) await quiet(() => run({ op: 'create', order_id: 105, from_product_no: CH, name: TN }, u2.deps));
        const cu4 = await run({ op: 'create', order_id: 105, from_product_no: CH, name: TN }, u2.deps);
        ok(!cu4.ok && /3개까지/.test(cu4.error), 'create_unknown 도 24시간 상한에 셈(중복 등록 방지)', cu4);
        // 노출 요청: 시험 계정 = 비노출 강제 · 대표 + create_enabled + 이름 「테스트」 = 노출(상태는 본뜬 값 · change-status 0) · 이름에 「테스트」 없으면 강제
        const h1 = await run({ op: 'create', order_id: 105, from_product_no: CH, name: TN, hidden: false }, mkc().deps);
        ok(h1.ok && h1.hidden === true && h1.hidden_forced === true, '시험 계정 hidden:false → 비노출 강제', h1);
        const k6 = mkc(null, { put_enabled: true, create_enabled: true });
        const h2 = await run({ op: 'create', order_id: 101, from_product_no: CH, name: TN, hidden: false }, k6.deps);
        ok(h2.ok && h2.hidden === false && k6.nv.creates[0].originProduct.statusType === 'SALE' && !k6.nv.madeStatusPuts, '대표 지시 + create_enabled + 이름 「테스트」 = 노출 허용(change-status 0)', h2);
        const h3 = await run({ op: 'create', order_id: 101, from_product_no: CH, name: '제주 한라봉 선물', hidden: false }, k6.deps);
        ok(h3.ok && h3.hidden === true && h3.hidden_forced === true, '이름에 「테스트」 없으면 비노출 강제', h3);
        const h4 = await run({ op: 'create', order_id: 101, from_product_no: CH, name: TN, hidden: false }, mkc(null, { put_enabled: true }).deps);
        ok(h4.ok && h4.hidden === true, 'create_enabled 없으면 비노출', h4);
        // 하루 상한 3(실패한 등록은 셈하지 않음)
        const m = mkc();
        for (let i = 0; i < 3; i++) await run({ op: 'create', order_id: 105, from_product_no: CH, name: TN }, m.deps);
        const m4 = await run({ op: 'create', order_id: 105, from_product_no: CH, name: TN }, m.deps);
        ok(!m4.ok && /3개까지/.test(m4.error) && m.nv.creates.length === 3, '24시간 3개 상한', m4);
        // 승인·꼴·그림·네이버 400
        const x1 = await run({ op: 'create', order_id: 103, from_product_no: CH, name: TN }, mkc().deps);
        ok(x1.ok && x1.hidden === true, '#727: 승인 없는 직원 지시 create 도 실행(비노출)', x1);
        const x2 = await run({ op: 'create', order_id: 105, from_product_no: CH, name: '' }, mkc().deps);
        ok(!x2.ok && /이름/.test(x2.error), '이름 없음 거절');
        const x3 = await run({ op: 'create', order_id: 105, from_product_no: CH, name: TN, options: [{ name1: '3kg', price: 0, stock: -1 }] }, mkc().deps);
        ok(!x3.ok && /0 이상 정수/.test(x3.error), '옵션 재고 음수 거절');
        const x4 = await run({ op: 'create', order_id: 105, from_product_no: CH, name: TN, options: [{ name1: '3kg', price: 0, stock: 1, id: 5 }] }, mkc().deps);
        ok(!x4.ok && /허용되지 않은 칸 id/.test(x4.error), '옵션에 id 거절(새 옵션만)');
        const x7 = await run({ op: 'create', order_id: 105, from_product_no: CH, name: TN }, mk().deps);
        ok(!x7.ok && /그림 CDN/.test(x7.error), '대표 그림이 우리 CDN 주소가 아니면 거절(받지 않음)', x7);
        const ng = mkc(); delete ng.deps.fetchImage;
        const x8 = await run({ op: 'create', order_id: 105, from_product_no: CH, name: TN }, ng.deps);
        ok(!x8.ok && /fetchImage/.test(x8.error) && !ng.nv.creates, 'fetchImage 없으면 등록 안 함', x8);
        const fk = mkc({ createFail: true });
        const x5 = await quiet(() => run({ op: 'create', order_id: 105, from_product_no: CH, name: TN }, fk.deps));
        const frow = fk.db.backups[0];
        ok(!x5.ok && x5.code === 400 && JSON.stringify(x5.invalid_fields) === '["originProduct.leafCategoryId"]' && !JSON.stringify(x5).includes('원문')
            && frow && frow.result_json.op === 'create_failed' && JSON.stringify(frow.result_json.invalid_fields) === '["originProduct.leafCategoryId"]' && Array.isArray(frow.result_json.strip), '네이버 400 → 응답은 칸 이름만 · 보관본 result_json(create_failed)에 invalid_fields·strip', [x5, frow && frow.result_json]);
        const fk2 = await quiet(() => run({ op: 'create', order_id: 105, from_product_no: CH, name: TN }, fk.deps));
        ok(!fk2.ok && fk.nv.calls.filter(c => c === 'POST /external/v2/products').length === 2 && fk.db.backups.filter(x => x.result_json.op === 'create').length === 0, '실패는 상한에 안 셈 · 1요청 1회(두 번 넣으면 두 번 · 재시도 없음)', fk.nv.calls.filter(c => /v2\/products$/.test(c)));
    }

    console.log('⑭ #723-D 품절 → 판매 순차 시도(재고 PUT 400 실측) · 성공 지점 · revert 실패 칸 이름');
    {
        const run4 = async (opts, name, expVia, expSteps) => {
            const k = mk(null, opts);
            const b = await run({ op: 'backup', product_no: CH, order_id: 101 }, k.deps);
            await run({ op: 'apply', order_id: 101, backup_id: b.backup_id, patch: { status: 'OUTOFSTOCK' } }, k.deps);
            const rv = await quiet(() => run({ op: 'revert', order_id: 101, backup_id: b.backup_id }, k.deps));
            const vias = (rv.sale_attempts || rv.attempts || []).map(x => x.via + ':' + x.code + ':' + x.status_after).join();
            ok(rv.ok && vias === expVia && rv.steps.join() === expSteps && rv.same_as_before && rv.sale_ok.ok && JSON.stringify(k.nv.product) === JSON.stringify(PRODUCT), name, [vias, rv.steps, rv.sale_ok]);
            return rv;
        };
        const r1 = await run4({ putStockWhileOut400: true, csSaleNeedsStock: true }, '재고 PUT 400 → change-status 400 → change-status+재고 = SALE → 재고 PUT 다시(상태 SALE) → 원본',
            'channel+SALE:400:OUTOFSTOCK,channel:400:OUTOFSTOCK,change-status:400:OUTOFSTOCK,change-status+stock:null:SALE,channel-restock:null:SALE', 'status,channel');
        ok(JSON.stringify(r1.sale_attempts[1].invalid_fields) === '["originProduct.detailAttribute.optionInfo.optionCombinations[0].stockQuantity"]', '실패 시도마다 invalid_fields(칸 이름) 기록', r1.sale_attempts[0]);
        await run4({ putStockWhileOut400: true, statusFromOut400: true, putSaleOk: true }, '#724: 실측 길(통째 PUT statusType SALE + 재고)이 첫 시도에 먹음 → 400 0번',
            'channel+SALE:null:SALE', 'channel');
        // revert 실패 길에도 invalid_fields 가 보관본에
        const k = mk();
        const b = await run({ op: 'backup', product_no: CH, order_id: 101 }, k.deps);
        await run({ op: 'apply', order_id: 101, backup_id: b.backup_id, patch: { options: [{ id: 1, stock: 19 }] } }, k.deps);
        k.nv.call = (orig => async (req) => { if (req.method === 'PUT' && /channel-products/.test(req.path)) { const e = new Error('naver_relay_error_400'); e.status = 400; e.data = { message: '원문', invalidInputs: [{ name: 'originProduct.bar' }] }; throw e; } return orig(req); })(k.nv.call);
        const rf = await quiet(() => run({ op: 'revert', order_id: 101, backup_id: b.backup_id }, { ...k.deps, call: k.nv.call }));
        const row = k.db.backups[0];
        ok(!rf.ok && JSON.stringify(rf.invalid_fields) === '["originProduct.bar"]' && row.result_json.revert_failed && JSON.stringify(row.result_json.revert_failed.invalid_fields) === '["originProduct.bar"]' && !row.reverted_at, 'revert 통째 PUT 400 → invalid_fields 응답·보관본 둘 다 · reverted_at 없음', [rf, row.result_json.revert_failed]);
    }

    console.log('⑮ #724 상세 거름 = 예상된 변화(정규화 같음 → detail_filtered · sale_ok ✓) · 진짜 변화 = ⚠');
    {
        // 네이버가 저장 때 스마트에디터 자료를 걸러 내는 척(스크립트 삭제 · onclick·data-* 를 주석으로 · 빈 style·class 끝 공백·자기닫기)
        const SE = '<div class="se-a ">  <a href="#" class="se-module-image-link " style="" onclick="return false;" data-linktype="img" data-linkdata="{&quot;linkUse&quot;:&quot;false&quot;}"><img src="https://x/a.jpg" /></a></div><script type="text/data">{"x":1}</script><p>본문</p>';
        const PF = JSON.parse(JSON.stringify(PRODUCT)); PF.originProduct.detailContent = SE;
        const filt = (x) => { x.originProduct.detailContent = x.originProduct.detailContent
            .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
            .replace(/ style="" onclick="return false;" data-linktype="img" data-linkdata="[^"]*"/, '')
            .replace(/<a href="#"/, '<!-- Not Allowed Attribute Filtered ( style="" onclick="return false;" ) --><a href="#"')
            .replace('class="se-a "', 'class="se-a"').replace(' />', '>'); };
        const k = mk(PF, { sideEffect: filt });
        const b = await run({ op: 'backup', product_no: CH, order_id: 101 }, k.deps);
        const ap = await run({ op: 'apply', order_id: 101, backup_id: b.backup_id, patch: { options: [{ id: 1, stock: 19 }] } }, k.deps);
        ok(ap.ok && k.nv.product.originProduct.detailContent !== SE && ap.detail_filtered === true && !ap.changed_paths.includes('originProduct.detailContent') && ap.unexpected_paths.length === 0 && ap.sale_ok.ok === true,
            '옵션만 바꾼 PUT 에서 네이버 거름(바이트 다름) = detail_filtered · changed·unexpected 에서 빠짐 · sale_ok ✓', [ap.detail_filtered, ap.changed_paths, ap.unexpected_paths, ap.sale_ok]);
        const rv = await run({ op: 'revert', order_id: 101, backup_id: b.backup_id }, k.deps);
        ok(rv.ok && rv.same_as_before === true && rv.detail_filtered === true && rv.sale_ok.ok === true, 'revert 도 거름만 남으면 same_as_before · detail_filtered · sale_ok ✓', rv);
        // 진짜 변화(글자가 바뀜)는 종전대로 ⚠
        const k2 = mk(PF, { sideEffect: (x) => { filt(x); x.originProduct.detailContent = x.originProduct.detailContent.replace('본문', '다른 글'); } });
        const b2 = await run({ op: 'backup', product_no: CH, order_id: 101 }, k2.deps);
        const a2 = await run({ op: 'apply', order_id: 101, backup_id: b2.backup_id, patch: { sale_price: 30000 } }, k2.deps);
        ok(a2.ok && !a2.detail_filtered && a2.unexpected_paths.includes('originProduct.detailContent') && a2.sale_ok.bad.includes('detail'), '거름 밖 변화(글자) = unexpected · sale_ok ⚠ detail', [a2.detail_filtered, a2.unexpected_paths, a2.sale_ok]);
        // 상세를 바꾼 apply 도: 보낸 상세와 거름만 다르면 not_applied 에서 detail_html 빠짐
        const k3 = mk(PF, { sideEffect: filt });
        const b3 = await run({ op: 'backup', product_no: CH, order_id: 101 }, k3.deps);
        const a3 = await run({ op: 'apply', order_id: 101, backup_id: b3.backup_id, patch: { detail_html: SE.replace('본문', '본문 고침') } }, k3.deps);
        ok(a3.ok && a3.detail_filtered === true && !a3.not_applied.includes('detail_html') && a3.sale_ok.ok === true, '상세 patch 도 거름만 다르면 not_applied 아님 · sale_ok ✓', [a3.detail_filtered, a3.not_applied, a3.sale_ok]);
        // 정규화 함수 단독
        ok(mod.npwDetailSame('<p class="a ">x</p><!-- c --><img src="y" />', '<p class="a">x</p><img src="y">') && !mod.npwDetailSame('<p>x</p>', '<p>y</p>'), 'npwDetailSame: 거름만 다르면 같음 · 글이 다르면 다름');
        // #726 실측: 네이버가 target="_blank" 를 지움(레드키위·VIP) → 그 차이만이면 같음 · href 가 다르면 다름
        ok(mod.npwDetailSame('<a href="https://x/1" target="_blank" rel="noopener" class="l">', '<a href="https://x/1" rel="noopener" class="l">') && !mod.npwDetailSame('<a href="https://x/1" target="_blank">', '<a href="https://x/2">'), 'npwDetailSame: target 만 지워진 것 = 같음 · 링크 주소가 다르면 다름');
    }

    console.log('⑯ #733-B 옵션 추가(options_add) → 재조회로 새 id → 되돌리기 = 숨김(usable false · 삭제 없음)');
    {
        const ADD = [{ name1: '10kg', price: 20000, stock: 5 }];
        const k = mk();
        const b = await run({ op: 'backup', product_no: CH, order_id: 101 }, k.deps);
        const ap = await run({ op: 'apply', order_id: 101, backup_id: b.backup_id, patch: { options_add: ADD } }, k.deps);
        const sent = k.nv.puts[0] && k.nv.puts[0].originProduct.detailAttribute.optionInfo.optionCombinations;
        ok(ap.ok && sent && sent.length === 3 && sent[0].id === 1 && sent[1].id === 2 && sent[2].id == null && sent[2].optionName1 === '10kg' && sent[2].stockQuantity === 5 && sent[2].usable === true,
            '바디 = 기존 조합 id 그대로 전부 + 새 조합 id 없이 끝에', sent);
        ok(ap.new_options && ap.new_options.length === 1 && ap.new_options[0].id === 3 && ap.new_options[0].name === '10kg' && ap.new_options[0].pay === 49000,
            '결과 new_options = 재조회로 받은 새 id · 이름 · 결제가', ap.new_options);
        ok(ap.unexpected_paths.length === 0 && ap.not_applied.length === 0 && ap.sale_ok.ok === true && ap.option_ids_kept === true, '기존 옵션 무변경(unexpected 0 · id 유지 · sale_ok ✓)', [ap.unexpected_paths, ap.not_applied, ap.sale_ok]);
        const rv = await run({ op: 'revert', order_id: 101, backup_id: b.backup_id }, k.deps);
        const back = k.nv.product.originProduct.detailAttribute.optionInfo.optionCombinations;
        ok(rv.ok && back.length === 3 && back.find(o => o.id === 3).usable === false && JSON.stringify(rv.hidden_options) === '["3"]' && rv.same_as_before === true && rv.sale_ok.ok === true,
            '되돌리기 = 새 조합 usable false(배열에 남김) · same_as_before · sale_ok ✓', [rv.hidden_options, rv.residual_paths, rv.sale_ok]);
        // 네이버가 새 조합을 앞으로 옮겨도(순서 바뀜) id 순 비교라 unexpected 0
        const k2 = mk(null, { addReorder: true });
        const b2 = await run({ op: 'backup', product_no: CH, order_id: 101 }, k2.deps);
        const a2 = await run({ op: 'apply', order_id: 101, backup_id: b2.backup_id, patch: { options_add: [{ name1: '10kg', price: 20000, stock: 5 }, { name1: '15kg', price: 30000, stock: 0 }] } }, k2.deps);
        ok(a2.ok && a2.unexpected_paths.length === 0 && a2.new_options.map(x => x.id).join() === '3,4' && a2.sale_ok.ok === true, '순서가 바뀌어도 unexpected 0 · 새 id 2개', [a2.unexpected_paths, a2.new_options]);
        // 거절
        const kx = mk();
        const bx = await run({ op: 'backup', product_no: CH, order_id: 101 }, kx.deps);
        const t = async (patch, re, name) => { const x = await run({ op: 'apply', order_id: 101, backup_id: bx.backup_id, patch }, kx.deps); ok(!x.ok && re.test(x.error), name, x); };
        await t({ options_add: [{ name1: 'a', name2: 'b', price: 0, stock: 1 }] }, /옵션명 1칸이라 name2/, '단 수 다름(name2) 거절');
        await t({ options_add: [{ name1: '2.5kg', price: 0, stock: 1 }] }, /같은 이름 조합이 이미/, '이미 있는 이름 거절');
        await t({ options_add: [{ name1: 'x', price: 0, stock: 1 }, { name1: 'x', price: 0, stock: 1 }] }, /같은 이름 조합이 이미/, '추가 안에서 이름 겹침 거절');
        await t({ options_add: [{ id: 9, name1: 'x', price: 0, stock: 1 }] }, /id 는 못 넣음/, 'id 칸 거절');
        await t({ options_add: [{ name1: 'x', price: 0, stock: 1 }], options: [{ id: 1, stock: 3 }] }, /따로 보내/, '옵션 수정과 같이 = 거절');
        await t({ options_add: [{ name1: 'x', price: 0, stock: -1 }] }, /재고는 0 이상/, '재고 음수 거절');
        await t({ options_add: [{ name1: 'x', price: 1.5, stock: 1 }] }, /추가금은 정수/, '추가금 소수 거절');
        await t({ options_add: [{ name1: 'x', price: 900000, stock: 1 }] }, /10배/, '결제가 10배 거절');
        await t({ options_add: Array.from({ length: 11 }, (_, i) => ({ name1: 'n' + i, price: 0, stock: 1 })) }, /10개까지/, '11개 거절');
        ok(kx.nv.puts.length === 0, '거절 동안 PUT 0');
        // 품절 상품에 재고 있는 옵션 추가 = 판매 복귀 길(auto_sale)
        const PO = JSON.parse(JSON.stringify(PRODUCT)); PO.originProduct.statusType = 'OUTOFSTOCK'; PO.originProduct.stockQuantity = 0;
        for (const o of PO.originProduct.detailAttribute.optionInfo.optionCombinations) o.stockQuantity = 0;
        const ko = mk(PO, { putSaleOk: true });
        const bo = await run({ op: 'backup', product_no: CH, order_id: 101 }, ko.deps);
        const ao = await run({ op: 'apply', order_id: 101, backup_id: bo.backup_id, patch: { options_add: [{ name1: '10kg', price: 20000, stock: 5 }] } }, ko.deps);
        ok(ao.ok && ao.auto_sale === true && ko.nv.product.originProduct.statusType === 'SALE' && ao.new_options[0].id === 3, '품절 상품 옵션 추가(재고>0) = 판매 복귀 길 · 새 id', [ao.auto_sale, ao.sale_attempts, ao.new_options]);
    }

    console.log('⑰ #1177 옵션 순서(options_order) — 새 옵션을 사이사이에 · 되돌리기 = 보관본 순서 + 새 옵션 숨김');
    {
        const ADD = [{ name1: '1kg', price: -20000, stock: 7 }, { name1: '3kg', price: 5000, stock: 8 }, { name1: '10kg', price: 20000, stock: 9 }];
        const ORD = ['add:0', '1', 'add:1', '2', 'add:2'];   // 1kg · 2.5kg(1) · 3kg · 4kg(2) · 10kg
        const k = mk();
        const b = await run({ op: 'backup', product_no: CH, order_id: 101 }, k.deps);
        const ap = await run({ op: 'apply', order_id: 101, backup_id: b.backup_id, patch: { options_add: ADD, options_order: ORD } }, k.deps);
        const sent = k.nv.puts[0] && k.nv.puts[0].originProduct.detailAttribute.optionInfo.optionCombinations;
        ok(ap.ok && sent && sent.map(o => o.optionName1).join() === '1kg,2.5kg,3kg,4kg,10kg' && sent[1].id === 1 && sent[3].id === 2 && sent[0].id == null && sent[0].stockQuantity === 7,
            '바디 = 정한 순서(기존 id 그대로 · 새 조합 id 없이)', sent && sent.map(o => [o.id, o.optionName1]));
        ok(ap.new_options && ap.new_options.map(x => x.name + ':' + x.id).join() === '1kg:3,3kg:4,10kg:5' && ap.new_options.every(x => x.id != null),
            '새 id 를 이름으로 찾음(자리가 끝이 아니어도)', ap.new_options);
        ok(ap.unexpected_paths.length === 0 && ap.not_applied.length === 0 && ap.sale_ok.ok === true && ap.option_ids_kept === true, '순서 바꿔도 unexpected 0 · not_applied 0 · sale_ok ✓', [ap.unexpected_paths, ap.not_applied, ap.sale_ok]);
        const now = k.nv.product.originProduct.detailAttribute.optionInfo.optionCombinations;
        ok(now.map(o => o.optionName1).join() === '1kg,2.5kg,3kg,4kg,10kg', '재조회 순서 = 정한 순서', now.map(o => o.optionName1));
        const rv = await run({ op: 'revert', order_id: 101, backup_id: b.backup_id }, k.deps);
        const back = k.nv.product.originProduct.detailAttribute.optionInfo.optionCombinations;
        ok(rv.ok && back.map(o => o.optionName1).join() === '2.5kg,4kg,1kg,3kg,10kg' && back.slice(2).every(o => o.usable === false) && back.slice(0, 2).every(o => o.usable !== false) && rv.same_as_before === true && rv.sale_ok.ok === true,
            '되돌리기 = 보관본 순서(2.5kg·4kg) 먼저 + 새 옵션 3개 숨김 · same_as_before', [back.map(o => [o.optionName1, o.usable]), rv.residual_paths]);
        // 순서 없이 옵션 추가(종전) = 끝에 붙음 그대로
        const k0 = mk();
        const b0 = await run({ op: 'backup', product_no: CH, order_id: 101 }, k0.deps);
        const a0 = await run({ op: 'apply', order_id: 101, backup_id: b0.backup_id, patch: { options_add: ADD } }, k0.deps);
        ok(a0.ok && k0.nv.puts[0].originProduct.detailAttribute.optionInfo.optionCombinations.map(o => o.optionName1).join() === '2.5kg,4kg,1kg,3kg,10kg', '순서 칸 없으면 종전대로 끝에');
        ok(a0.not_applied.length === 0, '순서 칸 없으면 순서 판정 없음(not_applied 0)', a0.not_applied);
        ok(ap.not_applied.indexOf('options_order') < 0, '정한 순서대로 남으면 not_applied 에 options_order 없음');
        // #1178 네이버가 순서를 무시(id 순)하면 = not_applied 'options_order' · 그래도 다른 칸은 성공
        const ks = mk(null, { sortById: true });
        const bs = await run({ op: 'backup', product_no: CH, order_id: 101 }, ks.deps);
        const as = await run({ op: 'apply', order_id: 101, backup_id: bs.backup_id, patch: { options_add: ADD, options_order: ORD } }, ks.deps);
        ok(as.ok && JSON.stringify(as.not_applied) === '["options_order"]' && as.unexpected_paths.length === 0 && as.new_options.every(x => x.id != null), '순서 무시한 네이버 = not_applied options_order 한 줄(새 옵션·가격은 정상)', [as.not_applied, as.unexpected_paths]);
        // #1178 순서를 거꾸로 두는 네이버 = apply not_applied · revert 도 보관본 순서가 아니면 residual options_order_not_restored
        const kr = mk(null, { addReorder: true });
        const br = await run({ op: 'backup', product_no: CH, order_id: 101 }, kr.deps);
        const ar = await run({ op: 'apply', order_id: 101, backup_id: br.backup_id, patch: { options_add: ADD, options_order: ORD } }, kr.deps);
        ok(ar.ok && ar.not_applied.includes('options_order'), '거꾸로 둔 네이버 = apply not_applied options_order', ar.not_applied);
        const rr = await run({ op: 'revert', order_id: 101, backup_id: br.backup_id }, kr.deps);
        ok(rr.ok && rr.residual_paths.includes('options_order_not_restored') && rr.same_as_before === false, '되돌린 뒤 순서가 보관본과 다름 = residual options_order_not_restored · same_as_before false', rr.residual_paths);
        ok(rv.residual_paths.indexOf('options_order_not_restored') < 0, '제대로 되돌린 경우엔 그 줄 없음');
        // #1178 창구 --opt-order 빈 값·쉼표만 = 한 줄 거절
        const nd = require(path.join(__dirname, 'desk', 'naver-detail.js'));
        for (const v of ['', ' , ,', ',']) { const r = nd.buildPatch(nd.parseOpts(['--add-opt', '1kg=0', '--opt-order', v]).o); ok(r.errs.length === 1 && /--opt-order 가 비었어요/.test(r.errs[0]) && !('options_order' in r.patch), `창구 --opt-order 「${v}」 = 한 줄 거절`, r.errs); }
        // 거절
        const kx = mk();
        const bx = await run({ op: 'backup', product_no: CH, order_id: 101 }, kx.deps);
        const t = async (patch, re, name) => { const x = await run({ op: 'apply', order_id: 101, backup_id: bx.backup_id, patch }, kx.deps); ok(!x.ok && re.test(x.error), name, x); };
        // #1258(대표 11/23 「기준가 0 줄이 맨 위」) 옵션 추가 없이 순서만 = 받음(종전 = 거절) · 조합 내용 그대로 자리만 · 되돌리기 = 보관본 순서
        await t({ options_order: ['1', '2'] }, /지금과 같아요/, '#1258 순서만: 지금과 같은 순서 = 거절(바꿀 것 없음)');
        await t({ options_order: ['2'] }, /모두 적어요/, '#1258 순서만: 하나 빠짐 = 거절');
        await t({ options_order: ['2', '2'] }, /두 번/, '#1258 순서만: 같은 id 두 번 = 거절');
        await t({ options_order: ['2', '99'] }, /id 도/, '#1258 순서만: 없는 id = 거절');
        await t({ options_order: ['2', 'add:0'] }, /id 도/, '#1258 순서만: 새 자리(add:n) = 거절(추가가 없음)');
        {
            const ko = mk(); const bo = await run({ op: 'backup', product_no: CH, order_id: 101 }, ko.deps);
            const ao = await run({ op: 'apply', order_id: 101, backup_id: bo.backup_id, patch: { options_order: ['2', '1'] } }, ko.deps);
            const so = ko.nv.puts[0] && ko.nv.puts[0].originProduct.detailAttribute.optionInfo.optionCombinations;
            ok(ao.ok && ko.nv.puts.length === 1 && so && so.map(o => o.id).join() === '2,1', '#1258 순서만: 통째 PUT 1번 · 보낸 순서 = 정한 순서(4kg → 2.5kg)', { ok: ao.ok, err: ao.error, ids: so && so.map(o => o.id) });
            const b0 = PRODUCT.originProduct.detailAttribute.optionInfo.optionCombinations;
            ok(so && so.every(o => JSON.stringify(o) === JSON.stringify(b0.find(x => x.id === o.id))), '#1258 순서만: 조합 내용(이름·추가금·재고·판매 여부) 글자까지 그대로');
            ok(ao.ok && ao.not_applied.indexOf('options_order') < 0 && ao.unexpected_paths.length === 0 && (ao.new_options || []).length === 0, '#1258 순서만: not_applied 0 · 뜻밖의 변경 0 · 새 옵션 0', { na: ao.not_applied, un: ao.unexpected_paths });
            ok(ao.sale_ok && ao.sale_ok.ok === true, '#1258 순서만: 건든 뒤 판매 정상', ao.sale_ok);
            const ro = await run({ op: 'revert', order_id: 101, backup_id: bo.backup_id }, ko.deps);
            const back = ko.nv.puts[ko.nv.puts.length - 1].originProduct.detailAttribute.optionInfo.optionCombinations;
            ok(ro.ok && back.map(o => o.id).join() === '1,2' && (ro.residual_paths || []).indexOf('options_order_not_restored') < 0, '#1258 순서만: 되돌리기 = 보관본 순서(2.5kg → 4kg)', { ok: ro.ok, err: ro.error, ids: back.map(o => o.id), res: ro.residual_paths });
            const ks2 = mk(PRODUCT, { sortById: true }); const bs2 = await run({ op: 'backup', product_no: CH, order_id: 101 }, ks2.deps);
            const as2 = await run({ op: 'apply', order_id: 101, backup_id: bs2.backup_id, patch: { options_order: ['2', '1'] } }, ks2.deps);
            ok(as2.ok && as2.not_applied.includes('options_order') && as2.unexpected_paths.length === 0, '#1258 순서만: 네이버가 순서를 무시(id 순)하면 not_applied 에 options_order · 뜻밖의 변경 0', { na: as2.not_applied, un: as2.unexpected_paths });
        }
        await t({ options_add: ADD, options_order: ['add:0', '1', 'add:1', '2'] }, /모두 적어요/, '하나 빠짐 = 거절');
        await t({ options_add: ADD, options_order: ['add:0', '1', 'add:1', '2', 'add:1'] }, /두 번/, '같은 자리 두 번 = 거절');
        await t({ options_add: ADD, options_order: ['add:0', '1', 'add:1', '99', 'add:2'] }, /id 도/, '없는 id = 거절');
        await t({ options_add: ADD, options_order: ['add:0', '1', 'add:1', '2', 'add:3'] }, /id 도/, '없는 새 자리 = 거절');
        ok(kx.nv.puts.length === 0, '거절 동안 PUT 0');
    }

    console.log('⑱ #1179 품절 유지 저장 — 품절 상품에 재고 0 옵션 추가 = 바디 SALE 로 PUT · 다시 읽어 품절 확인 · 되돌리기도 같은 길');
    {
        const PO = JSON.parse(JSON.stringify(PRODUCT)); PO.originProduct.statusType = 'OUTOFSTOCK'; PO.originProduct.stockQuantity = 0;
        for (const o of PO.originProduct.detailAttribute.optionInfo.optionCombinations) o.stockQuantity = 0;
        const ADD0 = [{ name1: '10kg', price: 20000, stock: 0 }];
        // 네이버가 재고 0 이면 품절로 두는 판(가설)
        const k = mk(PO, { putSaleOk: true, outPut400: true });
        const b = await run({ op: 'backup', product_no: CH, order_id: 101 }, k.deps);
        const ap = await run({ op: 'apply', order_id: 101, backup_id: b.backup_id, patch: { options_add: ADD0 } }, k.deps);
        const put = k.nv.puts[0] && k.nv.puts[0].originProduct;
        ok(ap.ok && put && put.statusType === 'SALE' && put.detailAttribute.optionInfo.optionCombinations.every(o => o.stockQuantity === 0), '바디 = 상태만 SALE · 옵션 재고 전부 0 그대로', put && [put.statusType, put.detailAttribute.optionInfo.optionCombinations.map(o => o.stockQuantity)]);
        ok(k.nv.product.originProduct.statusType === 'OUTOFSTOCK' && ap.stay_out === true && !ap.not_applied.includes('stay_outofstock') && ap.auto_sale === false && k.nv.statusPuts.length === 0, '다시 읽어 품절 그대로 · stay_out true · not_applied 에 stay_outofstock 없음 · change-status 0', [ap.not_applied, ap.auto_sale]);
        ok(ap.unexpected_paths.length === 0 && ap.new_options.length === 1 && ap.new_options[0].stock === 0, '예상 밖 칸 0 · 새 옵션 재고 0', [ap.unexpected_paths, ap.new_options]);
        const rv = await run({ op: 'revert', order_id: 101, backup_id: b.backup_id }, k.deps);
        const rput = k.nv.puts[1] && k.nv.puts[1].originProduct;
        ok(rv.ok && rput && rput.statusType === 'SALE' && k.nv.product.originProduct.statusType === 'OUTOFSTOCK' && rv.same_as_before === true && JSON.stringify(rv.hidden_options) === '["3"]', '되돌리기 = 같은 길(바디 SALE · 재고 0) → 품절 그대로 · 새 옵션 숨김 · same_as_before', [rput && rput.statusType, rv.residual_paths]);
        // 네이버가 SALE 로 남기는 판 = not_applied stay_outofstock(카드 🔴)
        const k2 = mk(PO, { putSaleOk: true, outPut400: true, staySale: true });
        const b2 = await run({ op: 'backup', product_no: CH, order_id: 101 }, k2.deps);
        const a2 = await run({ op: 'apply', order_id: 101, backup_id: b2.backup_id, patch: { options_add: ADD0 } }, k2.deps);
        ok(a2.ok && a2.stay_out === true && a2.not_applied.includes('stay_outofstock') && k2.nv.product.originProduct.statusType === 'SALE', 'SALE 로 남는 네이버 = not_applied stay_outofstock', a2.not_applied);
        // 재고 있는 옵션 추가 = 종전 판매 복귀 길(auto_sale · stay_out 없음)
        const k3 = mk(PO, { putSaleOk: true, outPut400: true });
        const b3 = await run({ op: 'backup', product_no: CH, order_id: 101 }, k3.deps);
        const a3 = await run({ op: 'apply', order_id: 101, backup_id: b3.backup_id, patch: { options_add: [{ name1: '10kg', price: 20000, stock: 5 }] } }, k3.deps);
        ok(a3.ok && a3.auto_sale === true && !('stay_out' in a3) && k3.nv.product.originProduct.statusType === 'SALE', '재고 있으면 종전 길(auto_sale · 판매중 · stay_out 칸 없음)', [a3.auto_sale, a3.stay_out]);
        // 판매중 상품 = 종전 바이트(stay_out 칸 없음 · 바디 상태 그대로)
        const k4 = mk();
        const b4 = await run({ op: 'backup', product_no: CH, order_id: 101 }, k4.deps);
        const a4 = await run({ op: 'apply', order_id: 101, backup_id: b4.backup_id, patch: { options_add: ADD0 } }, k4.deps);
        ok(a4.ok && !('stay_out' in a4) && k4.nv.puts[0].originProduct.statusType === 'SALE' && a4.not_applied.length === 0, '판매중 상품 = 종전 그대로(stay_out 칸 없음)', [a4.stay_out, a4.not_applied]);
        // 품절 상품 + 상태 지정(--status 판매중 + 재고) = 종전 toSale 길
        const k5 = mk(PO, { putSaleOk: true, outPut400: true });
        const b5 = await run({ op: 'backup', product_no: CH, order_id: 101 }, k5.deps);
        const a5 = await run({ op: 'apply', order_id: 101, backup_id: b5.backup_id, patch: { status: 'SALE', options: [{ id: 1, stock: 3 }] } }, k5.deps);
        ok(a5.ok && !('stay_out' in a5) && k5.nv.product.originProduct.statusType === 'SALE', '상태 지정 판매 복귀 = 종전 toSale 길', [a5.error, a5.stay_out]);
        // 창구 plan 카드 = 품절 유지 저장 안내 한 줄(재고 0 일 때만)
        const nd = require(path.join(__dirname, 'desk', 'naver-detail.js'));
        const w0 = nd.planRows(PO, { options_add: ADD0 }).warns.some(w => /품절 유지 저장/.test(w)), w1 = nd.planRows(PO, { options_add: [{ name1: '10kg', price: 20000, stock: 5 }] }).warns.some(w => /품절 유지 저장/.test(w)), w2 = nd.planRows(PRODUCT, { options_add: ADD0 }).warns.some(w => /품절 유지 저장/.test(w));
        ok(w0 && !w1 && !w2, '창구 카드 안내 = 품절 + 재고 0 일 때만', [w0, w1, w2]);
    }

    console.log('#1346 대표 그림(rep_image) — upload 가 돌려준 주소만 · 그 칸만 PUT · 되돌리기 = 보관본 그림을 다시 올린 주소');
    {
        const OLD = 'https://shop-phinf.pstatic.net/old/rep.jpg';
        const PR = JSON.parse(JSON.stringify(PRODUCT)); PR.originProduct.images.representativeImage.url = OLD;
        const mkR = (o = {}) => {
            const k = mk(PR); let n = o.start || 0; const fetched = [];
            const call = async (r) => { if (r.method === 'POST' && r.path === '/external/v1/product-images/upload') { n++; k.uploads = (k.uploads || []).concat([{ store: r.store || null, n }]); return { images: [{ url: `https://shop-phinf.pstatic.net/up/${n}.jpg` }] }; } return k.nv.call(r); };
            k.deps = { ...k.deps, call, fetchImage: async (u) => { fetched.push(u); if (o.fetchFail) throw new Error('image_http_404'); return { mime: 'image/jpeg', b64: 'QUJD' }; } };
            k.fetched = fetched;
            k.db.query = ((q0) => async (sql, p = []) => { if (/FROM audit_logs WHERE action = 'naver_product_image_upload'/.test(sql)) { k.auditSql = { sql, p }; return { rows: audits.some(x => x.action === 'naver_product_image_upload' && (x.changes.urls || []).includes(p[1]) && String(x.changes.store || '') === p[2]) ? [{ '?column?': 1 }] : [] }; } return q0(sql, p); })(k.db.query.bind(k.db));
            return k;
        };
        // ① 스토어: upload → apply(rep_image) → 재조회 → revert
        const k = mkR();
        const up = await run({ op: 'upload_image', order_id: 201, order_ids: [201] }, k.deps);
        const NEW = up.urls && up.urls[0];
        ok(up.ok && NEW === 'https://shop-phinf.pstatic.net/up/1.jpg' && audits.some(x => x.action === 'naver_product_image_upload' && x.changes.urls.includes(NEW) && !('store' in x.changes)), '스토어 upload = 주소 · 기록(store 칸 없음)', up);
        const b = await run({ op: 'backup', product_no: CH, order_id: 101 }, k.deps);
        const a = await run({ op: 'apply', order_id: 101, backup_id: b.backup_id, patch: { rep_image: NEW } }, k.deps);
        const put = k.nv.puts[0];
        ok(a.ok && a.steps.join() === 'channel' && put && put.originProduct.images.representativeImage.url === NEW, 'apply = 통째 PUT 하나 · 대표 그림 주소만 새 것', a);
        ok(put && JSON.stringify(put.originProduct.images.optionalImages) === JSON.stringify(PR.originProduct.images.optionalImages) && put.originProduct.detailContent === PR.originProduct.detailContent && put.originProduct.salePrice === PR.originProduct.salePrice, '추가 그림·상세·판매가 그대로 보냄');
        ok(JSON.stringify(a.changed_paths) === '["originProduct.images.representativeImage.url"]' && !a.unexpected_paths.length && !a.not_applied.length, 'changed = 대표 그림 한 칸 · 뜻밖 0 · 안 먹음 0', a);
        ok(a.sale_ok && a.sale_ok.ok === true && a.rep_image && a.rep_image.before === OLD && a.rep_image.after === NEW, '판매 정상 ✓(rep_image bad 아님) · 결과에 전/후 주소', [a.sale_ok, a.rep_image]);
        ok(k.auditSql && k.auditSql.p[0] === 30 && k.auditSql.p[1] === NEW && k.auditSql.p[2] === '', 'apply 전에 그림 올리기 기록 조회(30일 · 그 주소 · 스토어)', k.auditSql);
        const rv = await run({ op: 'revert', order_id: 101, backup_id: b.backup_id }, k.deps);
        const rput = k.nv.puts[1];
        ok(rv.ok && k.fetched[0] === OLD && rput && rput.originProduct.images.representativeImage.url === 'https://shop-phinf.pstatic.net/up/2.jpg', '되돌리기 = 보관본 그림을 받아 다시 올린 새 주소로 PUT', [rv.error, k.fetched, rput && rput.originProduct.images]);
        ok(rv.same_as_before === true && rv.residual_paths.length === 0 && rv.sale_ok && rv.sale_ok.ok === true && rv.rep_image_restored && rv.rep_image_restored.from_backup === OLD && rv.rep_image_restored.now === 'https://shop-phinf.pstatic.net/up/2.jpg', '되돌린 뒤 잔여 0(새 주소는 기대값) · 결과 rep_image_restored', rv);
        ok(audits.some(x => x.action === 'naver_product_image_upload' && x.changes.urls.includes('https://shop-phinf.pstatic.net/up/2.jpg') && /되돌리기/.test(x.changes.note || '')), '되돌릴 때 올린 그림도 기록');
        // ② 거절
        const k2 = mkR(); const b2 = await run({ op: 'backup', product_no: CH, order_id: 101 }, k2.deps);
        const rj = async (patch, re, name) => { const x = await run({ op: 'apply', order_id: 101, backup_id: b2.backup_id, patch }, k2.deps); ok(!x.ok && re.test(x.error) && k2.nv.puts.length === 0, name, x); };
        await rj({ rep_image: 'https://example.com/a.jpg' }, /shop-phinf/, '바깥 주소 = 거절 · PUT 0');
        await rj({ rep_image: OLD }, /지금과 같은/, '지금과 같은 주소 = 거절');
        await rj({ rep_image: 'https://shop-phinf.pstatic.net/never/uploaded.jpg' }, /그림 올리기 기록에 없어요/, '올린 기록 없는 주소 = 거절');
        await rj({ rep_image: 123 }, /shop-phinf/, '글자 아님 = 거절');
        const NR = JSON.parse(JSON.stringify(PR)); delete NR.originProduct.images.representativeImage;
        const k3 = mkR(); k3.nv.product = JSON.parse(JSON.stringify(NR)); const b3 = await run({ op: 'backup', product_no: CH, order_id: 101 }, k3.deps);
        const x3 = await run({ op: 'apply', order_id: 101, backup_id: b3.backup_id, patch: { rep_image: NEW } }, k3.deps);
        ok(!x3.ok && /지금 대표 그림이 없어요/.test(x3.error), '지금 대표 그림 없는 상품 = 거절', x3);
        // ③ put_enabled 잠금 = 통째 PUT 칸이라 같이 막힘
        const k4 = mkR(); k4.db = (() => { const d = fakePool(ORDERS, { put_enabled: false }); const q0 = d.query.bind(d); d.query = async (sql, p = []) => /FROM audit_logs WHERE action/.test(sql) ? { rows: [{ x: 1 }] } : q0(sql, p); return d; })(); k4.deps.pool = k4.db;
        const b4 = await run({ op: 'backup', product_no: CH, order_id: 101 }, k4.deps);
        const x4 = await run({ op: 'apply', order_id: 101, backup_id: b4.backup_id, patch: { rep_image: NEW } }, k4.deps);
        ok(!x4.ok && k4.nv.puts.length === 0 && /통째/.test(x4.error), 'put_enabled false = 막힘(통째 PUT 잠금 그대로)', x4);
        // ④ 직영몰: upload --store biz 기록만 인정 · 스토어 기록 주소는 거절 · 직영몰 열쇠로 올리고 PUT
        const k5 = mkR({ start: 100 });   // 직영몰 주소가 스토어 시험 주소(up/1)와 겹치지 않게
        const ub = await run({ store: 'biz', op: 'upload_image', order_id: 201, order_ids: [201] }, k5.deps);
        const BIZ = ub.urls && ub.urls[0];
        ok(ub.ok && k5.uploads[0].store === 'biz' && audits.some(x => x.action === 'naver_product_image_upload' && x.changes.urls.includes(BIZ) && x.changes.store === 'biz'), '직영몰 upload = 직영몰 열쇠 · 기록 store biz', [ub, k5.uploads]);
        const b5 = await run({ store: 'biz', op: 'backup', product_no: CH, order_id: 101 }, k5.deps);
        const x5 = await run({ store: 'biz', op: 'apply', order_id: 101, backup_id: b5.backup_id, patch: { rep_image: NEW } }, k5.deps);
        ok(!x5.ok && /직영몰 그림 올리기 기록에 없어요/.test(x5.error), '직영몰 보관본에 스토어로 올린 주소 = 거절', x5);
        const a5 = await run({ store: 'biz', op: 'apply', order_id: 101, backup_id: b5.backup_id, patch: { rep_image: BIZ } }, k5.deps);
        ok(a5.ok && JSON.stringify(a5.changed_paths) === '["originProduct.images.representativeImage.url"]', '직영몰 보관본 + 직영몰 기록 주소 = 적용', a5);
        const rv5 = await run({ store: 'biz', op: 'revert', order_id: 101, backup_id: b5.backup_id }, k5.deps);
        ok(rv5.ok && k5.uploads.slice(-1)[0].store === 'biz' && rv5.same_as_before === true, '직영몰 되돌리기 = 직영몰 열쇠로 다시 올림', [rv5.error, k5.uploads]);
        // ⑤ 되돌릴 그림을 못 받으면 되돌리지 않음(PUT 0)
        const k6 = mkR({ fetchFail: true });
        const u6 = await run({ op: 'upload_image', order_id: 201, order_ids: [201] }, k6.deps);
        const b6 = await run({ op: 'backup', product_no: CH, order_id: 101 }, k6.deps);
        await run({ op: 'apply', order_id: 101, backup_id: b6.backup_id, patch: { rep_image: u6.urls[0] } }, k6.deps);
        const nPut = k6.nv.puts.length, rv6 = await run({ op: 'revert', order_id: 101, backup_id: b6.backup_id }, k6.deps);
        ok(!rv6.ok && /받기 실패/.test(rv6.error) && k6.nv.puts.length === nPut, '보관본 그림 받기 실패 = 되돌리지 않음 · PUT 0', rv6);
        // ⑥ 창구 도구: --rep-image 인자·계획 카드
        const nd = require(path.join(__dirname, 'desk', 'naver-detail.js'));
        const pp = nd.buildPatch({ repImage: NEW }), pbad = nd.buildPatch({ repImage: 'https://x.com/a.jpg' });
        ok(pp.patch.rep_image === NEW && !pp.errs.length && pbad.errs.some(e => /shop-phinf/.test(e)), 'naver-detail --rep-image = 주소 꼴 검사', [pp, pbad.errs]);
        const pr = nd.planRows(PR, { rep_image: NEW }), ps = nd.planRows(PR, { rep_image: OLD });
        ok(pr.rows.some(r => r.field === '대표 그림' && r.before === OLD && r.after === NEW) && pr.warns.some(w => /썸네일/.test(w)) && ps.stops.some(s => /이미 그 주소/.test(s)), '계획 카드 = 전/후 · 썸네일 안내 · 같은 주소 멈춤', [pr, ps.stops]);
    }

    console.log('#1356 upload from_product — 다른 상품(스토어) 대표·추가 사진을 이 요청 열쇠로 다시 올림');
    {
        const REP = 'https://shop-phinf.pstatic.net/src/rep.jpg', O1 = 'https://shop-phinf.pstatic.net/src/o1.jpg', O2 = 'https://shop-phinf.pstatic.net/src/o2.jpg';
        const PS = JSON.parse(JSON.stringify(PRODUCT)); PS.originProduct.images = { representativeImage: { url: REP + '?type=m510' }, optionalImages: [{ url: O1 }, { url: O2 }] };
        const mkF = (o = {}) => {
            const k = mk(o.product || PS); let n = o.start || 500; const fetched = [], calls = [];
            const call = async (r) => { calls.push({ method: r.method, path: r.path, store: r.store || null }); if (r.method === 'POST' && r.path === '/external/v1/product-images/upload') { n++; if (o.noUrl) return { images: [] }; return { images: [{ url: `https://shop-phinf.pstatic.net/up/${n}.jpg` }] }; } return k.nv.call(r); };
            k.deps = { ...k.deps, call, fetchImage: async (u) => { fetched.push(u); if (o.fetchFail) throw new Error('image_http_404'); return { mime: o.mime || 'image/jpeg', b64: o.b64 || 'QUJD' }; } };
            k.fetched = fetched; k.calls = calls; return k;
        };
        const k = mkF(), n0 = audits.length;
        const r1 = await run({ op: 'upload_image', order_id: 201, from_product: { product_no: CH, which: 'rep' } }, k.deps);
        const A1 = audits.slice(n0).find(x => x.action === 'naver_product_image_upload');
        ok(r1.ok && r1.urls[0] === 'https://shop-phinf.pstatic.net/up/501.jpg' && r1.source_url === REP && k.fetched[0] === REP, '스토어 = 원본 상품 대표 사진을 받아 다시 올림 · 새 주소 · 꼬리(?type=m510) 떼고 원본을 받음', [r1, k.fetched]);
        ok(k.calls.length === 2 && k.calls[0].method === 'GET' && k.calls[0].path.endsWith(CH) && !k.calls[0].store && k.calls[1].path === '/external/v1/product-images/upload' && !k.calls[1].store, '호출 = 원본 GET 1 + 올리기 1 · 둘 다 스토어 열쇠', k.calls);
        ok(A1 && A1.changes.urls[0] === r1.urls[0] && A1.changes.from_product === CH && A1.changes.which === 'rep' && !('store' in A1.changes), '기록 = 종전 upload 와 같은 action · 원본 상품·어느 사진 · store 칸 없음', A1 && A1.changes);
        const kb = mkF(), nb = audits.length;
        const r2 = await run({ store: 'biz', op: 'upload_image', order_id: 201, from_product: { product_no: CH, which: 'opt:2' } }, kb.deps);
        const A2 = audits.slice(nb).find(x => x.action === 'naver_product_image_upload');
        ok(r2.ok && r2.store === 'biz' && kb.fetched[0] === O2 && !kb.calls[0].store && kb.calls[1].store === 'biz' && A2 && A2.changes.store === 'biz', '직영몰 = 원본 읽기는 스토어 열쇠 · 올리기는 직영몰 열쇠 · 기록 store biz(→ 직영몰 rep_image apply 가 인정)', [r2, kb.calls, A2 && A2.changes]);
        const rj = async (req, re, name, o) => { const kk = mkF(o); const x = await run({ op: 'upload_image', order_id: 201, ...req }, kk.deps); ok(!x.ok && re.test(x.error || '') && !kk.calls.some(c => c.method === 'POST'), name, [x, kk.calls]); };
        await rj({ from_product: { product_no: CH, which: 'opt:3' } }, /추가 사진 3번이 없어요/, '없는 추가 사진 번호 = 거절 · 올리기 0');
        await rj({ from_product: { product_no: CH, which: 'opt:0' } }, /which/, 'which 꼴 틀림 = 거절');
        await rj({ from_product: { product_no: 'abc' } }, /상품번호/, '상품번호 아님 = 거절');
        await rj({ from_product: { product_no: CH, url: 'https://x.com/a.jpg' } }, /product_no·which 만/, '모르는 칸(url) = 거절');
        await rj({ from_product: { product_no: CH }, files: [] }, /같이 못 써요/, 'files 와 같이 = 거절');
        const PX = JSON.parse(JSON.stringify(PS)); PX.originProduct.images.representativeImage.url = 'https://evil.example.com/a.jpg';
        await rj({ from_product: { product_no: CH } }, /우리 그림 CDN 이 아니라/, '원본 사진이 바깥 주소 = 받지 않음', { product: PX });
        await rj({ from_product: { product_no: CH } }, /받기 실패/, '사진 받기 실패 = 올리기 0', { fetchFail: true });
        await rj({ from_product: { product_no: CH } }, /꼴/, 'webp 등 4종 밖 = 거절', { mime: 'image/webp' });
        await rj({ from_product: { product_no: CH } }, /크기/, '10MB 넘음 = 거절', { b64: 'A'.repeat(14 * 1024 * 1024) });
        const kn = mkF({ noUrl: true }); const rn = await run({ op: 'upload_image', order_id: 201, from_product: { product_no: CH } }, kn.deps);
        ok(!rn.ok && /주소를 못 받았어요/.test(rn.error), '올렸는데 주소 없음 = 실패로', rn);
        const nd = require(path.join(__dirname, 'desk', 'naver-detail.js'));
        let sent = null, outv = null; const fakeR = { pool: { query: async () => ({ rows: [{ created_by: '시험' }] }) }, sleep: async () => {}, now: () => Date.parse('2026-12-02T05:00:00Z'), out: v => { outv = v; } };
        const origMk = nd.makeRunner; let e1 = null;
        try { await nd.main(['upload', '4117', '--from-product', '13817259794', '--which', 'opt:9x'], fakeR); } catch (e) { e1 = e.message; }
        let e2 = null; try { await nd.main(['plan', '509', '4117', '--from-product', '1'], fakeR); } catch (e) { e2 = e.message; }
        let e3 = null; try { await nd.main(['upload', '4117', '--which', 'rep'], fakeR); } catch (e) { e3 = e.message; }
        ok(/--which 는 rep/.test(e1 || '') && /upload 에서만/.test(e2 || '') && /--from-product 와 같이/.test(e3 || ''), '창구 도구 인자 막이(which 꼴 · upload 밖 · which 단독)', [e1, e2, e3]);
        void sent; void outv; void origMk;
    }

    console.log('#1348-A 추가 그림(optional_images) — 목록 통째 · 새 주소만 upload 기록 검사 · 되돌리기 = 빠진 그림만 다시 올림');
    {
        const REP = 'https://shop-phinf.pstatic.net/old/rep.jpg', O1 = 'https://shop-phinf.pstatic.net/old/o1.jpg', O2 = 'https://shop-phinf.pstatic.net/old/o2.jpg', O3 = 'https://shop-phinf.pstatic.net/old/o3.jpg';
        const PI = JSON.parse(JSON.stringify(PRODUCT)); PI.originProduct.images = { representativeImage: { url: REP }, optionalImages: [{ url: O1 }, { url: O2 }, { url: O3 }] };
        const mkI = (o = {}) => {
            const k = mk(PI); let n = o.start || 200; const fetched = [];
            const call = async (r) => { if (r.method === 'POST' && r.path === '/external/v1/product-images/upload') { n++; k.ups = (k.ups || []).concat([{ store: r.store || null, n }]); return { images: [{ url: `https://shop-phinf.pstatic.net/up/${n}.jpg` }] }; } return k.nv.call(r); };
            k.deps = { ...k.deps, call, fetchImage: async (u) => { fetched.push(u); if (o.fetchFail) throw new Error('image_http_404'); return { mime: 'image/jpeg', b64: 'QUJD' }; } };
            k.fetched = fetched;
            k.db.query = ((q0) => async (sql, p = []) => /FROM audit_logs WHERE action = 'naver_product_image_upload'/.test(sql) ? { rows: audits.some(x => x.action === 'naver_product_image_upload' && (x.changes.urls || []).includes(p[1]) && String(x.changes.store || '') === p[2]) ? [{ x: 1 }] : [] } : q0(sql, p))(k.db.query.bind(k.db));
            return k;
        };
        const k = mkI();
        const up = await run({ op: 'upload_image', order_id: 201, order_ids: [201] }, k.deps); const N1 = up.urls[0];
        const b = await run({ op: 'backup', product_no: CH, order_id: 101 }, k.deps);
        const LIST = [O3, O1, N1];   // O2 빼기 · 순서 3,1 · 새 그림 더하기
        const a = await run({ op: 'apply', order_id: 101, backup_id: b.backup_id, patch: { optional_images: LIST } }, k.deps);
        const put = k.nv.puts[0];
        ok(a.ok && put && JSON.stringify(put.originProduct.images.optionalImages.map(x => x.url)) === JSON.stringify(LIST) && put.originProduct.images.representativeImage.url === REP, 'apply = 추가 그림 목록 통째(빼기·순서·더하기) · 대표 그림 그대로', [a.error, put && put.originProduct.images]);
        ok(a.changed_paths.length > 0 && a.changed_paths.every(p => /^originProduct\.images\.optionalImages/.test(p)) && !a.unexpected_paths.length && !a.not_applied.length, 'changed = 추가 그림 칸만 · 뜻밖 0 · 안 먹음 0', a.changed_paths);
        ok(a.optional_images && JSON.stringify(a.optional_images.before) === JSON.stringify([O1, O2, O3]) && JSON.stringify(a.optional_images.after) === JSON.stringify(LIST) && a.sale_ok.ok === true, '결과 = 전/후 목록 · 판매 정상 ✓', a.optional_images);
        const rv = await run({ op: 'revert', order_id: 101, backup_id: b.backup_id }, k.deps);
        const rput = k.nv.puts[1];
        ok(rv.ok && JSON.stringify(k.fetched) === JSON.stringify([O2]) && rput && rput.originProduct.images.optionalImages.map(x => x.url).join() === [O1, 'https://shop-phinf.pstatic.net/up/202.jpg', O3].join(), '되돌리기 = 보관본 순서 · 남아 있던 O1·O3 그대로 · 빠진 O2 만 받아 다시 올림', [rv.error, k.fetched, rput && rput.originProduct.images.optionalImages]);
        ok(rv.same_as_before === true && rv.residual_paths.length === 0 && rv.optional_images_restored && rv.optional_images_restored.now.length === 3, '되돌린 뒤 잔여 0 · 결과 optional_images_restored', rv);
        // 전부 빼기(0장)
        const k0 = mkI(); const b0 = await run({ op: 'backup', product_no: CH, order_id: 101 }, k0.deps);
        const a0 = await run({ op: 'apply', order_id: 101, backup_id: b0.backup_id, patch: { optional_images: [] } }, k0.deps);
        ok(a0.ok && k0.nv.puts[0].originProduct.images.optionalImages.length === 0 && !a0.not_applied.length, '0장 = 추가 그림 전부 빼기', a0);
        // 거절
        const k2 = mkI(); const b2 = await run({ op: 'backup', product_no: CH, order_id: 101 }, k2.deps);
        const rj = async (patch, re, name) => { const x = await run({ op: 'apply', order_id: 101, backup_id: b2.backup_id, patch }, k2.deps); ok(!x.ok && re.test(x.error) && k2.nv.puts.length === 0, name, x); };
        await rj({ optional_images: Array.from({ length: 10 }, (_, i) => `https://shop-phinf.pstatic.net/a/${i}.jpg`) }, /0~9장/, '10장 = 거절');
        await rj({ optional_images: [O1, O1] }, /두 번/, '같은 주소 두 번 = 거절');
        await rj({ optional_images: [O1, REP] }, /대표 그림과 같은/, '대표 그림 주소 = 거절');
        await rj({ optional_images: [O1, O2, O3] }, /지금과 같아요/, '지금과 같은 목록 = 거절');
        await rj({ optional_images: [O1, 'https://shop-phinf.pstatic.net/never/x.jpg'] }, /추가 그림 주소가 최근 30일/, '새 주소인데 올린 기록 없음 = 거절');
        await rj({ optional_images: ['https://example.com/a.jpg'] }, /shop-phinf/, '바깥 주소 = 거절');
        await rj({ optional_images: 'x' }, /0~9장/, '목록 아님 = 거절');
        // 되돌릴 그림을 못 받으면 되돌리지 않음
        const k3 = mkI({ fetchFail: true }); const b3 = await run({ op: 'backup', product_no: CH, order_id: 101 }, k3.deps);
        await run({ op: 'apply', order_id: 101, backup_id: b3.backup_id, patch: { optional_images: [O1] } }, k3.deps);
        const n3 = k3.nv.puts.length, rv3 = await run({ op: 'revert', order_id: 101, backup_id: b3.backup_id }, k3.deps);
        ok(!rv3.ok && /받기 실패/.test(rv3.error) && k3.nv.puts.length === n3, '빠진 그림 받기 실패 = 되돌리지 않음 · PUT 0', rv3);
        // 창구 도구: 인자·카드·더하기/빼기/순서(main plan · 가짜 pool)
        const nd = require(path.join(__dirname, 'desk', 'naver-detail.js'));
        const bp = nd.buildPatch({ optImages: `${O3},${O1}` }), bpe = nd.buildPatch({ optImages: '' }), bpx = nd.buildPatch({ optImages: O1, optImgAdd: [N1] }), bpd = nd.buildPatch({ optImgDel: ['0'] });
        ok(JSON.stringify(bp.patch.optional_images) === JSON.stringify([O3, O1]) && JSON.stringify(bpe.patch.optional_images) === '[]' && bpx.errs.some(e => /같이 쓰지 않아요/.test(e)) && bpd.errs.some(e => /1부터/.test(e)) && !nd.buildPatch({ optImgAdd: [N1] }).errs.length, '--opt-images 통째·빈 글 = 0장 · 통째+더하기 같이 = 멈춤 · 번호 검사 · 더하기만 = 통과', [bp, bpe.patch, bpx.errs, bpd.errs]);
        const pr = nd.planRows(PI, { optional_images: LIST }), ps = nd.planRows(PI, { optional_images: [O1, O2, O3] });
        ok(pr.rows.some(r => /추가 그림\(3장 → 3장\)/.test(r.field)) && pr.warns.some(w => /새로 1장 · 빠짐 1장/.test(w)) && ps.stops.some(s => /지금과 같아요/.test(s)), '계획 카드 = 전/후 목록 · 새로/빠짐 수 · 같은 목록 멈춤', [pr, ps.stops]);
        const outs = []; const fp = { query: async (sql, p = []) => { if (/FROM naver_product_backups b WHERE id = \$1/.test(sql)) return { rows: [{ id: 9, product_no: CH, order_id: 101, before_json: PI, applied_at: null, reverted_at: null, store: null }] }; return { rows: [] }; } };
        const runPlan = async (args) => { outs.length = 0; try { await nd.main(['plan', '9', ...args], { pool: fp, now: () => Date.parse('2026-12-02T14:00:00+09:00'), sleep: async () => {}, out: o => outs.push(o) }); return outs[0]; } catch (e) { return { thrown: e.message }; } };
        const m1 = await runPlan(['--opt-image-del', '2', '--opt-image-order', '3,1', '--opt-image-add', N1]);
        ok(m1 && m1.ok && (m1.changes || []).some(r => /추가 그림\(3장 → 3장\)/.test(r.field) && /1\. …/.test(r.after) && r.after.includes(O3.slice(-20)) && r.after.includes(N1.slice(-20))), 'main plan = 빼기(2)·순서(3,1)·더하기로 통째 목록 [O3, O1, 새]', m1);
        const m2 = await runPlan(['--opt-image-order', '1,2']), m3 = await runPlan(['--opt-image-del', '5']);
        ok(m2 && /남는 추가 그림 번호 전부/.test(m2.thrown || '') && m3 && /지금 추가 그림은 3장/.test(m3.thrown || ''), '순서에 빠진 번호 = 멈춤 · 없는 번호 빼기 = 멈춤', [m2, m3]);
    }

    console.log(`\n결과 ${pass}/${pass + failN}`);
    process.exit(failN ? 1 : 0);
})().catch(e => { console.error('검증 중단:', e); process.exit(1); });
