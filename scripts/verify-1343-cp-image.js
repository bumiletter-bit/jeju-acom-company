// #1343 검증 — 쿠팡 대표 그림 바꾸기(coupang-item.js plan-full --image · --image-from-naver · --image-vid) · 실DB·쿠팡·네트워크 0
//   ① planFull 순수(옵션 전부·고른 옵션·같은 그림 공유 멈춤·이미 그 주소·대표 0/2장·추가 그림 자리 겹침·https 아님)
//   ② main 을 가짜 deps 로: plan-full 카드(🔴 외부 주소 설정 꺼짐 · 켜짐 안내) · 네이버 대표 그림 보관본 · apply-full 이 서버로 보내는 patch = images_replace 만
//   ③ 서버 cpwApplyFull(server.js 에서 떼어 실행)에 그 patch 를 넣으면 고른 옵션의 대표 그림만 바뀌고 추가 그림·다른 옵션 그대로
//   실행: node scripts/verify-1343-cp-image.js
'use strict';
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..');
let pass = 0, fail = 0; const ok = (c, m, d) => { c ? pass++ : fail++; console.log((c ? '  ✅ ' : '  ❌ ') + m + (c || d == null ? '' : ' — ' + JSON.stringify(d).slice(0, 500))); };
const CI = require(path.join(ROOT, 'scripts', 'desk', 'coupang-item.js'));
const NEW = 'https://shop-phinf.pstatic.net/20261202_1/new.jpg';
const im = (k, t, o) => ({ imageOrder: o, imageType: t, cdnPath: k });
const before = () => ({ sellerProductId: 111, sellerProductName: '시험 상품', statusName: '승인완료', items: [
    { itemName: 'A 3kg', vendorItemId: 901, images: [im('vendor_inventory/a/rep.jpg', 'REPRESENTATION', 0), im('vendor_inventory/a/d1.jpg', 'DETAIL', 1)] },
    { itemName: 'B 5kg', vendorItemId: 902, images: [im('vendor_inventory/a/rep.jpg', 'REPRESENTATION', 0), im('vendor_inventory/b/d1.jpg', 'DETAIL', 1)] },
    { itemName: 'C 10kg', vendorItemId: 903, images: [im('vendor_inventory/c/rep.jpg', 'REPRESENTATION', 0)] }] });
(async () => {
    console.log('① planFull');
    const P = (o, b) => CI.planFull(b || before(), o, () => '');
    let r = P({ image: NEW });
    ok(!r.errs.length && JSON.stringify(r.patch) === JSON.stringify({ images_replace: { 'vendor_inventory/a/rep.jpg': NEW, 'vendor_inventory/c/rep.jpg': NEW } }) && /옵션 3개 · 지금 그림 2종/.test(r.rows[0].field), '옵션 전부 = 대표 그림 2종 → 한 장', r);
    r = P({ image: NEW, imageVid: ['903'] });
    ok(!r.errs.length && JSON.stringify(r.patch.images_replace) === JSON.stringify({ 'vendor_inventory/c/rep.jpg': NEW }), '고른 옵션(903)만', r);
    r = P({ image: NEW, imageVid: ['901'] });
    ok(r.errs.length === 1 && /같은 그림을 써서 같이 바뀌어요/.test(r.errs[0]) && !r.patch.images_replace, '901 만 고름 = 902 가 같은 그림 → 멈춤', r.errs);
    r = P({ image: NEW, imageVid: ['901', '902'] });
    ok(!r.errs.length && Object.keys(r.patch.images_replace).length === 1, '901·902 같이 = 됨', r);
    r = P({ image: 'vendor_inventory/c/rep.jpg' });
    ok(r.errs.length && /https/.test(r.errs[0]), 'https 아님 = 멈춤', r.errs);
    const b2 = before(); b2.items[2].images = [im('vendor_inventory/c/rep.jpg', 'REPRESENTATION', 0), im('vendor_inventory/c/rep2.jpg', 'REPRESENTATION', 1)];
    r = P({ image: NEW }, b2); ok(r.errs.length && /2장/.test(r.errs[0]), '대표 2장 = 멈춤', r.errs);
    const b3 = before(); b3.items[2].images.push(im('vendor_inventory/a/rep.jpg', 'DETAIL', 1));
    r = P({ image: NEW, imageVid: ['901', '902'] }, b3); ok(r.errs.length && /같은 그림을 써서/.test(r.errs[0]), '고르지 않은 옵션 추가 그림 자리에 같은 그림 = 멈춤', r.errs);
    const b4 = before(); b4.items[0].images[1] = im('vendor_inventory/a/rep.jpg', 'DETAIL', 1);
    r = P({ image: NEW }, b4); ok(r.errs.length && /추가 그림 자리/.test(r.errs[0]), '같은 옵션 추가 그림 자리 겹침 = 멈춤', r.errs);
    const b5 = before(); b5.items.forEach(it => { it.images[0].cdnPath = NEW; });
    r = P({ image: NEW }, b5); ok(r.errs.length && /이미 그 주소/.test(r.errs[0]), '이미 그 주소 = 멈춤', r.errs);
    r = P({ imageVid: ['901'] }); ok(r.errs.some(e => /--image-vid 는/.test(e)), '--image-vid 만 = 멈춤', r.errs);
    r = P({ image: NEW, imageVid: ['999'] }); ok(r.errs.length && /다 찾지 못했어요/.test(r.errs[0]), '없는 옵션 번호 = 멈춤', r.errs);

    console.log('② main(가짜 deps)');
    const row = { id: 501, kind: 'product', seller_product_id: '111', before_json: before(), result_json: { op: 'get_full' }, applied_at: null };
    let allowExt = false, sent = [];
    const mkDeps = () => ({ now: () => Date.parse('2026-12-02T06:00:00Z'), out: o => { last = o; },
        pool: { query: async (sql, p) => {
            if (/FROM coupang_item_backups/.test(sql)) return { rows: [Object.assign({}, row, { before_json: JSON.stringify(row.before_json), patch_json: null, result_json: JSON.stringify(row.result_json) })] };
            if (/FROM naver_product_backups/.test(sql)) return { rows: [{ id: 77, created_at: new Date('2026-12-02T05:00:00Z'), before_json: { originProduct: { images: { representativeImage: { url: NEW } }, detailContent: '<p>x</p>' } } }] };
            if (/FROM agent_office_config/.test(sql) && /coupang_item_write'?/.test(String(p && p[0]) + sql)) return { rows: [{ value: { allow_external_images: allowExt } }] };
            if (/FROM pending_orders/.test(sql)) return { rows: [{ created_by: '시험' }] };
            return { rows: [] };
        } } });
    let last = null;
    // 서버 요청 줄 = 가짜 R.send 로 바꿔 끼우기(makeRunner 를 감싼다)
    const realMake = CI.makeRunner;
    const src = fs.readFileSync(path.join(ROOT, 'scripts', 'desk', 'coupang-item.js'), 'utf8');
    ok(/const R = makeRunner\(deps\);/.test(src), 'main 이 makeRunner(deps) 를 씀');
    const deps = mkDeps();
    deps.runner = null;
    // makeRunner 는 모듈 안에서 부르므로 deps.pool 로만 바꿀 수 있음 — send 는 요청 줄 INSERT 뒤 결과를 기다림 → plan-full 은 send 를 안 부름
    await CI.main(['plan-full', '501', '--image-from-naver', '6400134206'], deps);
    ok(last && last.ok === true && last.can_apply === false && /🔴 새 그림이 쿠팡 밖 주소/.test(last.card) && /보관본 #77/.test(last.card) && JSON.stringify(last.patch.images_replace).includes('new.jpg'), '네이버 대표 그림 · 외부 주소 설정 꺼짐 = 🔴 · 보낼 수 없음', last && last.card);
    allowExt = true;
    await CI.main(['plan-full', '501', '--image', NEW, '--image-vid', '903'], deps);
    ok(last && last.ok === true && last.can_apply === true && /쿠팡이 받아 쿠팡 그림 저장소로/.test(last.card) && /대표 그림\(옵션 1개\)/.test(last.card) && /🟡 승인된 상품이라 쿠팡 승인 심사/.test(last.card), '설정 켜짐 = 보낼 수 있음 · 규격 안내 · 승인 심사 줄', last && last.card);
    await CI.main(['plan-full', '501', '--image', NEW, '--image-from-naver', '6400134206'], deps).then(() => ok(false, '둘 다 주면 멈춰야 함'), e => ok(/하나만/.test(e.message), '--image 와 --image-from-naver 같이 = 멈춤', e.message));

    console.log('③ 서버 cpwApplyFull 에 넣으면');
    const sv = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8').replace(/\r\n/g, '\n');
    const cut = (a, b) => { const i = sv.indexOf(a), j = sv.indexOf(b, i + 1); if (i < 0 || j < 0) throw new Error('못 찾음 ' + a); return sv.slice(i, j); };
    const code = cut('const cpwImgKey = ', '// 전체 수정 응답') + cut('// #733-B 그림 주소', 'function cpwApplyFull') + cut('function cpwApplyFull', '\n}\n') + '\n}\n';
    const cpwApplyFull = new Function(code + '; return cpwApplyFull;')();
    const plan = CI.planFull(before(), { image: NEW, imageVid: ['901', '902'] }, () => '');
    const out = cpwApplyFull(before(), plan.patch, { allowExternal: true });
    const body = out && (out.body || out.json || out);
    const its = (body && body.items) || [];
    ok(!out.error && its.length === 3 && its[0].images[0].vendorPath === NEW && its[0].images[0].imageType === 'REPRESENTATION' && its[0].images[1].cdnPath === 'vendor_inventory/a/d1.jpg' && its[1].images[0].vendorPath === NEW && its[2].images[0].cdnPath === 'vendor_inventory/c/rep.jpg', '고른 옵션 대표만 바뀜 · 추가 그림·다른 옵션 그대로', out.error || its.map(it => it.images));
    const no = cpwApplyFull(before(), plan.patch, { allowExternal: false });
    ok(no && no.error && /allow_external_images/.test(no.error), '서버도 설정 꺼짐이면 거절', no);
    console.log(`\n결과 ${pass}/${pass + fail}` + (fail ? ` — 실패 ${fail}` : ''));
    process.exitCode = fail ? 1 : 0;
})().catch(e => { console.error(e); process.exitCode = 1; });
