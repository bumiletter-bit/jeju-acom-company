// #1335-A 검증 — 네이버·직영몰 「전시 켜기」(전시 상태·네이버쇼핑 노출 두 칸 · --open/--close)
//   server.js 「#720-B 시작」~「#720-B 끝」을 떼어 가짜 pool·가짜 네이버(verify-720-write.js 것)로 실행 + scripts/desk/naver-detail.js 의 계획·실행 카드
//   실DB·네이버 호출 0 · 실행: node scripts/verify-1335-open.js   (옛 판 = git show <BASE_SV|HEAD>:server.js)
'use strict';
const fs = require('fs'), path = require('path'), { execSync } = require('child_process');
const ROOT = path.join(__dirname, '..');
const NEW_SRC = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
const HEAD_SRC = execSync('git show ' + (process.env.BASE_SV || 'HEAD') + ':server.js', { cwd: ROOT, maxBuffer: 64 * 1024 * 1024 }).toString('utf8');
const cut = s => { const a = s.indexOf('// #720-B 시작'), b = s.indexOf('// #720-B 끝'); if (a < 0 || b <= a) throw new Error('#720-B 구간을 못 찾음'); return new Function(s.slice(a, b) + '\nreturn { naverProductWriteRun };')(); };
const modN = cut(NEW_SRC), modH = cut(HEAD_SRC);
const v720 = fs.readFileSync(path.join(__dirname, 'verify-720-write.js'), 'utf8');
const FV = new Function(v720.slice(v720.indexOf('// ── 가짜 pool'), v720.indexOf('const PRODUCT = {')) + '\nreturn { fakePool, fakeNaver, CH };')();
const ND = require(path.join(__dirname, 'desk', 'naver-detail.js'));
let pass = 0, fail = 0; const ok = (name, c, extra) => { if (c) pass++; else { fail++; console.log('  ✗ ' + name, extra !== undefined ? JSON.stringify(extra).slice(0, 600) : ''); } };
const quiet = async fn => { const o = console.error, l = console.log; console.error = () => { }; console.log = () => { }; try { return await fn(); } finally { console.error = o; console.log = l; } };
const J = x => JSON.stringify(x), CL = x => JSON.parse(JSON.stringify(x));
const mkP = (status, disp, shop, o = {}) => ({ originProduct: { statusType: status, name: '시험 감귤', stockQuantity: o.stock == null ? 50 : o.stock, salePrice: 30000, detailContent: o.detail == null ? '<p>상세 글 열 자 이상입니다</p><img src="https://shop-phinf.pstatic.net/a.jpg">' : o.detail,
    images: { representativeImage: { url: 'https://shop-phinf.pstatic.net/rep.jpg' }, optionalImages: [] }, customerBenefit: { immediateDiscountPolicy: { discountMethod: { value: 2000, unitType: 'WON' } } },
    detailAttribute: { seoInfo: o.seo === false ? {} : { pageTitle: '제목', sellerTags: [{ text: '감귤' }] }, optionInfo: { optionCombinations: [{ id: 1, optionName1: 'A', price: 0, stockQuantity: o.stock == null ? 50 : o.stock, usable: true }, { id: 2, optionName1: 'B', price: 5000, stockQuantity: 0, usable: o.bUsable !== false }] } } },
    smartstoreChannelProduct: { channelProductName: '시험 감귤', channelProductDisplayStatusType: disp, naverShoppingRegistration: shop, storeKeepExclusiveProduct: false } });
const ORDERS = [{ id: 101, status: '처리중', is_deleted: false, created_by_id: 1, role: 'admin', position: '대표' }];
function mk(product, o = {}) {
    const db = FV.fakePool(ORDERS, { detail_enabled: true, put_enabled: o.put === false ? false : true }), nv = FV.fakeNaver(product, o.nvOpts || {}), seen = [];
    const call = async r => { seen.push({ m: r.method, p: r.path.replace('/external', ''), store: r.store || null, disp: r.body && r.body.smartstoreChannelProduct ? r.body.smartstoreChannelProduct.channelProductDisplayStatusType : undefined, shop: r.body && r.body.smartstoreChannelProduct ? r.body.smartstoreChannelProduct.naverShoppingRegistration : undefined, st: r.body && r.body.statusType });
        const { store, ...rest } = r; const out = await nv.call(rest);
        if (o.shopStaysFalse && r.method === 'PUT' && /channel-products/.test(r.path)) nv.product.smartstoreChannelProduct.naverShoppingRegistration = false;   // 광고주가 아니면 네이버가 false 로 저장하는 꼴
        return out; };
    return { db, nv, seen, deps: { pool: db, audit: async () => { }, gapMs: 0, call, convertImageLinks: h => ({ html: h, converted: 0 }), bizReady: async () => true } };
}
const run = (mod, req, w) => quiet(() => mod.naverProductWriteRun({ created_by: '시험', ...req }, w.deps));
const flow = async (mod, product, patch, o = {}) => { const w = mk(product, o), st = o.biz ? { store: 'biz' } : {}; const b = await run(mod, { op: 'backup', order_id: 101, product_no: FV.CH, ...st }, w); const a = b.ok ? await run(mod, { op: 'apply', order_id: 101, backup_id: b.backup_id, patch, ...st }, w) : null; return { w, b, a, st }; };

(async () => {
    // ⓐ 두 칸이 없는 요청 = 옛 판과 같음
    for (const [label, product, patch] of [['판매중지 → 판매중', mkP('SUSPENSION', 'ON', true), { status: 'SALE' }], ['판매가', mkP('SALE', 'ON', true), { sale_price: 31000 }], ['옵션 재고', mkP('SALE', 'ON', true), { options: [{ id: 1, stock: 40 }] }], ['판매중지', mkP('SALE', 'ON', true), { status: 'SUSPENSION' }]]) {
        const h = await flow(modH, product, patch), n = await flow(modN, product, patch);
        ok(`ⓐ ${label}: 결과·호출·보낸 본문이 옛 판과 같음`, h.a && h.a.ok === true && J(h.a) === J(n.a) && J(h.w.seen) === J(n.w.seen) && J(h.w.nv.puts) === J(n.w.nv.puts), { h: h.a && h.a.error, n: n.a && n.a.error });
        const hr = await run(modH, { op: 'revert', order_id: 101, backup_id: h.b.backup_id }, h.w), nr = await run(modN, { op: 'revert', order_id: 101, backup_id: n.b.backup_id }, n.w);
        ok(`ⓐ ${label}: 되돌리기도 같음`, J(hr) === J(nr) && J(h.w.seen) === J(n.w.seen));
    }
    if (HEAD_SRC.indexOf('NPW_DISP_PATH') < 0) ok('ⓐ 옛 판은 display 칸을 모름(거절)', (await flow(modH, mkP('SUSPENSION', 'SUSPENSION', false), { display: 'ON' })).a.ok === false);
    // ⓑ 열기(전시 켬 + 쇼핑 켬 + 판매중) — 새 상품이 등록된 직후 꼴(판매중지 · 전시 중지 · 쇼핑 끔)
    {
        const f = await flow(modN, mkP('SUSPENSION', 'SUSPENSION', false), { display: 'ON', shopping: true, status: 'SALE' }); const a = f.a, p = f.w.nv.product;
        ok('ⓑ 열기 성공 · 세 칸 다시 읽은 값', a.ok === true && J(a.shown) === J({ status: 'SALE', display: 'ON', shopping: true }) && a.not_applied.length === 0, a);
        ok('ⓑ 순서 = 통째 PUT(전시·쇼핑) → change-status(판매중)', J(a.steps) === J(['channel', 'status']) && f.w.seen.filter(c => c.m === 'PUT').map(c => c.p.replace(/\d+/g, 'N')).join(' | ') === '/vN/products/channel-products/N | /vN/products/origin-products/N/change-status');
        const put = f.w.seen.find(c => c.m === 'PUT' && /channel-products/.test(c.p));
        ok('ⓑ 통째 PUT 본문 = 전시 ON · 쇼핑 true · 판매 상태 칸은 그대로(SUSPENSION)', put.disp === 'ON' && put.shop === true && f.w.nv.puts[0].originProduct.statusType === 'SUSPENSION');
        ok('ⓑ 예상 밖으로 바뀐 칸 0 · 다른 칸 무접촉', a.unexpected_paths.length === 0 && p.originProduct.salePrice === 30000 && p.smartstoreChannelProduct.storeKeepExclusiveProduct === false && p.smartstoreChannelProduct.channelProductName === '시험 감귤');
        const r = await run(modN, { op: 'revert', order_id: 101, backup_id: f.b.backup_id }, f.w), p2 = f.w.nv.product;   // 가짜 네이버는 PUT 마다 상품 객체를 새로 둠 → 다시 집음
        ok('ⓑ 되돌리기 = 전시 중지 · 쇼핑 끔 · 판매중지로', r.ok === true && r.same_as_before === true && p2.smartstoreChannelProduct.channelProductDisplayStatusType === 'SUSPENSION' && p2.smartstoreChannelProduct.naverShoppingRegistration === false && p2.originProduct.statusType === 'SUSPENSION', [p2.smartstoreChannelProduct, p2.originProduct.statusType]);
    }
    {   // 전시만 · 쇼핑만 · 닫기 · 직영몰
        const d = await flow(modN, mkP('SALE', 'SUSPENSION', false), { display: 'ON' });
        ok('ⓑ 전시만 켬 = PUT 1번 · 쇼핑·판매 상태 그대로', d.a.ok && J(d.a.shown) === J({ status: 'SALE', display: 'ON', shopping: false }) && d.w.seen.filter(c => c.m === 'PUT').length === 1 && J(d.a.steps) === J(['channel']));
        const c = await flow(modN, mkP('SALE', 'ON', true), { display: 'SUSPENSION' });
        ok('ⓑ 닫기(전시 끔) = 판매 상태·쇼핑 그대로', c.a.ok && J(c.a.shown) === J({ status: 'SALE', display: 'SUSPENSION', shopping: true }));
        const s = await flow(modN, mkP('SALE', 'ON', false), { shopping: true });
        ok('ⓑ 쇼핑만 켬', s.a.ok && s.a.shown.shopping === true && s.a.shown.display === 'ON');
        const s2 = await flow(modN, mkP('SALE', 'ON', false), { shopping: true }, { shopStaysFalse: true });
        ok('ⓑ 네이버가 쇼핑을 끔으로 저장하면 not_applied 에 잡힘', s2.a.ok && s2.a.not_applied.includes('shopping') && s2.a.shown.shopping === false, s2.a.not_applied);
        const b = await flow(modN, mkP('SUSPENSION', 'SUSPENSION', false), { display: 'ON', status: 'SALE' }, { biz: true });
        ok('ⓑ 직영몰 = 호출 전부 직영몰 열쇠 · 쇼핑은 안 건드림', b.a.ok && b.w.seen.every(c => c.store === 'biz') && b.a.shown.shopping === false && b.w.seen.find(c => c.m === 'PUT' && /channel-products/.test(c.p)).shop === false);
    }
    // ⓒ 거절(네이버 쓰기 0)
    for (const [label, product, patch, re] of [
        ['이미 전시 중', mkP('SALE', 'ON', true), { display: 'ON' }, /이미 전시 ON/],
        ['모르는 전시 값', mkP('SALE', 'ON', true), { display: 'WAIT' }, /ON\/SUSPENSION 중 하나/],
        ['지금 전시가 WAIT', mkP('SALE', 'WAIT', false), { display: 'ON' }, /여기서 못 바꿔요/],
        ['쇼핑 값이 글자', mkP('SALE', 'ON', false), { shopping: 'true' }, /true\/false/],
        ['쇼핑 이미 켜짐', mkP('SALE', 'ON', true), { shopping: true }, /이미 켜져/],
        ['쇼핑 칸이 없는 상품', (() => { const p = mkP('SALE', 'ON', true); delete p.smartstoreChannelProduct.naverShoppingRegistration; return p; })(), { shopping: true }, /칸이 없어요/],
    ]) { const f = await flow(modN, product, patch); ok('ⓒ ' + label + ' = 거절 · PUT 0', f.a.ok === false && re.test(f.a.error) && f.w.seen.every(c => c.m !== 'PUT'), f.a.error); }
    { const f = await flow(modN, mkP('SUSPENSION', 'SUSPENSION', false), { display: 'ON' }, { put: false }); ok('ⓒ 통째 수정 잠금(put_enabled 꺼짐)이면 전시도 거절', f.a.ok === false && /통째 수정은/.test(f.a.error) && f.w.seen.every(c => c.m !== 'PUT'), f.a.error); }

    // ⓓ 창구 도구 — 인자 → patch · 계획 줄
    const bp = a => ND.buildPatch(ND.parseOpts(a).o);
    ok('ⓓ --display 켬 → ON · 끔 → SUSPENSION', bp(['--display', '켬']).patch.display === 'ON' && bp(['--display', '끔']).patch.display === 'SUSPENSION' && bp(['--display', 'on']).patch.display === 'ON');
    ok('ⓓ --shopping 켬/끔 → true/false', bp(['--shopping', '켬']).patch.shopping === true && bp(['--shopping', '끔']).patch.shopping === false);
    ok('ⓓ 모르는 값·같이 못 쓰는 조합 = 오류', bp(['--display', '아마']).errs.length === 1 && bp(['--open', '--close']).errs.length === 1 && bp(['--open', '--display', '켬']).errs.length === 1);
    const pr = (product, patch, opt) => ND.planRows(product, patch, opt || {});
    {
        const r = pr(mkP('SUSPENSION', 'SUSPENSION', false), { display: 'ON', shopping: true, status: 'SALE' });
        ok('ⓓ 계획: 세 줄(전시·쇼핑·판매 상태) · 멈춤 0', r.stops.length === 0 && ['전시 상태', '네이버쇼핑 노출', '판매 상태'].every(f => r.rows.some(x => x.field === f)), r);
        ok('ⓓ 계획: 열기 전 점검 줄(옵션·재고·결제가·상세·태그) + 「바로 보임」 경고', r.warns.some(w => /열기 전 점검: 옵션 2개 중 판매 2개 · 재고 합 50 · 고객 판매가 28,000~33,000원/.test(w)) && r.warns.some(w => /손님에게 바로 보이고/.test(w)), r.warns);
        ok('ⓓ 재고 0 이면 멈춤', pr(mkP('SUSPENSION', 'SUSPENSION', false, { stock: 0 }), { display: 'ON', status: 'SALE' }).stops.some(s => /재고 합이 0/.test(s)));
        ok('ⓓ 상세가 비면 멈춤', pr(mkP('SUSPENSION', 'SUSPENSION', false, { detail: '<p></p>' }), { display: 'ON' }).stops.some(s => /상세가 비어/.test(s)));
        ok('ⓓ 태그·제목이 비면 알림(멈추진 않음)', (() => { const x = pr(mkP('SUSPENSION', 'SUSPENSION', false, { seo: false }), { display: 'ON', status: 'SALE' }); return x.stops.length === 0 && x.warns.some(w => /태그·페이지 제목이 비어/.test(w)); })());
        ok('ⓓ 전시만 켜고 판매중지면 알림', pr(mkP('SUSPENSION', 'SUSPENSION', false), { display: 'ON' }).warns.some(w => /판매중도 같이\(--open\)/.test(w)));
        ok('ⓓ 직영몰에서 쇼핑을 켜면 확인 알림', pr(mkP('SALE', 'ON', false), { shopping: true }, { biz: true }).warns.some(w => /직영몰 상품은 지금 전부/.test(w)) && !pr(mkP('SALE', 'ON', false), { shopping: true }).warns.some(w => /직영몰/.test(w)));
        ok('ⓓ 닫기 계획 = 점검 줄 없음', !pr(mkP('SALE', 'ON', true), { display: 'SUSPENSION' }).warns.some(w => /열기 전 점검/.test(w)));
        ok('ⓓ 두 칸 없는 patch 의 계획은 종전 줄만', J(pr(mkP('SALE', 'ON', true), { sale_price: 31000 }).rows.map(x => x.field)).indexOf('전시') < 0);
    }
    // ⓔ 창구 main — --open/--close 가 보관본을 보고 칸을 채움 · 실행 카드 · 인수인계
    {
        const world = (product, o = {}) => {
            const st = { req: null, outs: [], ho: [], writes: 0 }, row = { id: 501, product_no: o.biz ? '13889784421' : '4773814370', order_id: 3001, before_json: CL(product), applied_at: null, reverted_at: null, store: o.biz ? 'biz' : null };
            const cfg = { naver_product_write: { put_enabled: true, detail_enabled: true } };
            const pool = { query: async (q, p) => {
                if (/FROM naver_product_backups/.test(q)) return { rows: [CL(row)] };
                if (/SELECT value FROM agent_office_config WHERE key = \$1/.test(q)) { const k = p[0]; if (k === 'naver_product_write_result' && st.req) { const r = o.result || { ok: true, op: 'apply', order_id: st.req.order_id, steps: ['channel', 'status'], changed_paths: [], unexpected_paths: [], not_applied: o.miss || [], sale_ok: { ok: true, bad: [], status: 'SALE', stock_total: 50 }, shown: o.shown || { status: 'SALE', display: 'ON', shopping: !o.biz } }; return { rows: [{ value: r }] }; } return { rows: cfg[k] ? [{ value: cfg[k] }] : [] }; }
                if (/^\s*INSERT INTO agent_office_config/.test(q)) { st.writes++; st.req = JSON.parse(p[1]); return { rows: [] }; }
                if (/^\s*(INSERT|UPDATE|DELETE)/.test(q)) { st.writes++; return { rows: [] }; }
                if (/FROM pending_orders/.test(q)) return { rows: [{ created_by: '대표', created_by_id: 1, role: 'admin', position: '대표', status: '처리중' }] };
                return { rows: [] };
            } };
            return { st, deps: { pool, sleep: async () => { }, now: () => Date.parse(o.rush ? '2026-12-01T08:30:00+09:00' : '2026-12-01T15:00:00+09:00'), out: v => st.outs.push(v), handover: async (pl, id, item) => { st.ho.push({ id, item }); return { ref: 'h9' }; } } };
        };
        const go = async (args, product, o) => { const w = world(product, o); let err = null; try { await ND.main(args, w.deps); } catch (e) { err = e.message; } return { w, err, out: w.st.outs[0] }; };
        const NEWP = mkP('SUSPENSION', 'SUSPENSION', false);
        const p1 = await go(['plan', '501', '--open'], NEWP);
        ok('ⓔ plan --open(스토어) = 쓰기 0 · 전시·쇼핑·판매 상태 세 줄', !p1.err && p1.w.st.writes === 0 && p1.out.ok === true && ['전시 상태', '네이버쇼핑 노출', '판매 상태'].every(f => p1.out.changes.some(x => x.field === f)), p1.err || p1.out);
        ok('ⓔ plan 카드에 쇼핑 노출 값이 분명히(끔 → 켬) · 점검 줄', /네이버쇼핑 노출/.test(J(p1.out.card)) && /끔/.test(J(p1.out.card)) && /켬/.test(J(p1.out.card)) && /열기 전 점검/.test(J(p1.out.card)));
        const p2 = await go(['plan', '501', '--open', '--store', 'biz'], NEWP, { biz: true });
        ok('ⓔ plan --open(직영몰) = 쇼핑 줄 없음(지금 값 그대로)', !p2.err && p2.out.ok === true && !p2.out.changes.some(x => x.field === '네이버쇼핑 노출') && p2.out.changes.some(x => x.field === '전시 상태') && p2.out.store === 'biz', p2.err || p2.out);
        const p3 = await go(['plan', '501', '--open'], mkP('SALE', 'ON', true));
        ok('ⓔ 이미 열려 있으면 「바꿀 것 없음」', !p3.err && p3.out.changed === false && /이미 열려/.test(p3.out.note));
        const p4 = await go(['plan', '501', '--close'], mkP('SALE', 'ON', true));
        ok('ⓔ plan --close = 전시 줄만', !p4.err && p4.out.changes.length === 1 && p4.out.changes[0].field === '전시 상태');
        const p5 = await go(['plan', '501', '--open'], mkP('SUSPENSION', 'SUSPENSION', false, { stock: 0 }));
        ok('ⓔ 재고 0 이면 계획에서 멈춤', !p5.err && p5.out.stopped === true && p5.out.stops.some(s => /재고 합이 0/.test(s)));
        const a1 = await go(['apply', '501', '3001', '--open'], NEWP);
        ok('ⓔ apply --open = 요청 patch 세 칸', !a1.err && J(a1.w.st.req.patch) === J({ display: 'ON', status: 'SALE', shopping: true }) && a1.w.st.req.op === 'apply' && !('store' in a1.w.st.req), a1.err || a1.w.st.req);
        const c1 = a1.out ? J(a1.out.card) : '';
        ok('ⓔ 결과 카드 = 다시 읽은 세 칸 · 손님 주소 · 「직접 열어 확인」', /다시 읽은 값: 판매 상태 판매중\(SALE\) · 전시 전시 중 · 네이버쇼핑 노출 켬/.test(c1) && /smartstore\.naver\.com\/jejuakkome\/products\/4773814370/.test(c1) && /직접 열어/.test(c1), c1.slice(0, 900));
        ok('ⓔ 인수인계 한 줄(칸 이름 · 되돌리기 명령)', a1.out.handover === 'h9' && a1.w.st.ho.length === 1 && /엶\(손님에게 보임\)/.test(a1.w.st.ho[0].item.what) && /revert 501/.test(a1.w.st.ho[0].item.revert) && Object.keys(a1.w.st.ho[0].item).every(k => ['what', 'where', 'before', 'after', 'backup', 'revert', 'left', 'by'].includes(k)));
        const a2 = await go(['apply', '501', '3001', '--open', '--store', 'biz'], NEWP, { biz: true });
        ok('ⓔ apply --open(직영몰) = store biz · 쇼핑 칸 없음 · 직영몰 주소', !a2.err && a2.w.st.req.store === 'biz' && J(a2.w.st.req.patch) === J({ display: 'ON', status: 'SALE' }) && /product\.shopping\.naver\.com\/biz\/13889784421/.test(J(a2.out.card)), a2.err || a2.w.st.req);
        const a3 = await go(['apply', '501', '3001', '--open'], NEWP, { miss: ['display'], shown: { status: 'SALE', display: 'SUSPENSION', shopping: true } });
        ok('ⓔ 전시가 안 바뀌었으면 빨간 줄 · 확인 필요', !a3.err && a3.out.recommend_revert === true && /전시 상태가 요청대로 안 바뀌었어요/.test(J(a3.out.card)));
        const a4 = await go(['apply', '501', '3001', '--open'], NEWP, { rush: true });
        ok('ⓔ 08:30(#1345 매일 08:00~09:00) = 멈춤 · 요청 0', !a4.err && a4.out.stopped === true && a4.w.st.req === null);
        const a5 = await go(['apply', '501', '3001', '--sale-price', '31000'], mkP('SALE', 'ON', true), { result: { ok: true, op: 'apply', order_id: 3001, steps: ['channel'], changed_paths: [], unexpected_paths: [], not_applied: [], sale_ok: { ok: true, bad: [], status: 'SALE', stock_total: 50 } } });
        ok('ⓔ 두 칸 없는 apply = 인수인계·shown 칸 없음(종전 꼴)', !a5.err && !('handover' in a5.out) && !('shown' in a5.out) && a5.w.st.ho.length === 0, a5.err || Object.keys(a5.out || {}));
    }
    // ── 점검10 반영(워커1)
    {
        const NEWP = mkP('SUSPENSION', 'SUSPENSION', false), Z = mkP('SUSPENSION', 'SUSPENSION', false, { stock: 0 }), E = mkP('SUSPENSION', 'SUSPENSION', false, { detail: '<p></p>' });
        const open = { display: 'ON', status: 'SALE' };
        ok('① 같은 apply 에서 재고를 0 으로 만들며 열기 = 멈춤', pr(NEWP, { ...open, options: [{ id: 1, stock: 0 }] }).stops.some(s => /재고 합이 0/.test(s)));
        ok('① 같은 apply 에서 판매 옵션을 전부 숨기며 열기 = 멈춤', pr(NEWP, { ...open, options: [{ id: 1, usable: false }, { id: 2, usable: false }] }).stops.some(s => /판매하는 옵션이 하나도 없/.test(s)));
        ok('① 재고 0 상품에 재고를 넣으며 열기 = 헛멈춤 없음', (() => { const x = pr(Z, { ...open, options: [{ id: 1, stock: 50 }] }); return !x.stops.some(s => /재고 합이 0/.test(s)) && x.warns.some(w => /재고 합 50/.test(w)); })());
        ok('① 새 옵션(재고 있음)을 붙이며 열기 = 재고에 셈', !pr(Z, { ...open, options_add: [{ name1: 'C', price: 0, stock: 30 }] }).stops.some(s => /재고 합이 0/.test(s)));
        ok('① 상세를 채우며 열기 = 헛멈춤 없음', !pr(E, { ...open, detail_html: '<p>새 상세 글이 열 자 넘게 들어갑니다</p>' }).stops.some(s => /상세가 비어/.test(s)));
        ok('① 상세를 비우며 열기 = 멈춤', pr(NEWP, { ...open, detail_html: '<p> </p>' }).stops.some(s => /상세가 비어/.test(s)));
        ok('① 판매가를 같이 바꾸면 점검의 결제가도 새 값', pr(NEWP, { ...open, sale_price: 40000 }).warns.some(w => /고객 판매가 38,000~43,000원/.test(w)));
        ok('① 태그를 같이 넣으면 「비었어요」 알림 없음', !pr(mkP('SUSPENSION', 'SUSPENSION', false, { seo: false }), { ...open, seo: { page_title: '제목', seller_tags: [{ text: '귤' }] } }).warns.some(w => /태그·페이지 제목이 비어/.test(w)));
        // ②⑥ 은 main 으로
        const world = (product, o = {}) => {
            const st = { req: null, outs: [], ho: [], writes: 0 }, row = { id: 501, product_no: '4773814370', order_id: 3001, before_json: CL(product), applied_at: null, reverted_at: null, store: o.biz ? 'biz' : null };
            const pool = { query: async (q, p) => {
                if (/FROM naver_product_backups/.test(q)) return { rows: [CL(row)] };
                if (/SELECT value FROM agent_office_config WHERE key = \$1/.test(q)) { const k = p[0]; if (k === 'naver_product_write_result' && st.req) return { rows: [{ value: o.result }] }; return { rows: k === 'naver_product_write' ? [{ value: { put_enabled: true, detail_enabled: true } }] : [] }; }
                if (/^\s*INSERT INTO agent_office_config/.test(q)) { st.writes++; st.req = JSON.parse(p[1]); return { rows: [] }; }
                if (/^\s*(INSERT|UPDATE|DELETE)/.test(q)) { st.writes++; return { rows: [] }; }
                if (/FROM pending_orders/.test(q)) return { rows: [{ created_by: '대표', created_by_id: 1, role: 'admin', position: '대표', status: '처리중' }] };
                return { rows: [] };
            } };
            return { st, deps: { pool, sleep: async () => { }, now: () => Date.parse('2026-12-01T15:00:00+09:00'), out: v => st.outs.push(v), handover: async (pl, id, item) => { if (o.hoFail) throw new Error('x'); st.ho.push({ id, item }); return { ref: 'h7' }; } } };
        };
        const go = async (args, product, o) => { const w = world(product, o); let err = null; try { await ND.main(args, w.deps); } catch (e) { err = e.message; } return { w, err, out: w.st.outs[0] }; };
        const b1 = await go(['plan', '501', '--open', '--shopping', '끔', '--store', 'biz'], NEWP, { biz: true });
        ok('② --open --shopping 끔(이미 끔) = 멈추지 않고 그 칸만 뺌', !b1.err && b1.out.ok === true && !b1.out.changes.some(x => x.field === '네이버쇼핑 노출') && b1.out.changes.some(x => x.field === '전시 상태'), b1.err || b1.out);
        const b2 = await go(['plan', '501', '--open', '--shopping', '끔'], NEWP);
        ok('② 스토어 --open --shopping 끔 = 쇼핑은 안 켜고 엶', !b2.err && b2.out.ok === true && !b2.out.changes.some(x => x.field === '네이버쇼핑 노출'), b2.err || b2.out);
        const b3 = await go(['plan', '501', '--shopping', '끔'], NEWP);
        ok('② 낱개 --shopping 끔(이미 끔)은 종전처럼 멈춤', !b3.err && b3.out.stopped === true && b3.out.stops.some(s => /이미 꺼져/.test(s)));
        const half = { ok: false, op: 'apply', order_id: 3001, error: '판매 상태 변경 실패(400)', code: 400, steps_done: ['channel'], status_now: 'SUSPENSION' };
        const c1 = await go(['apply', '501', '3001', '--open'], NEWP, { result: half });
        ok('⑥ 둘째 단계만 실패 = ok false · 반만 됨 표시 · 빨간 줄', !c1.err && c1.out.ok === false && c1.out.partial_open === true && /전시는 켜졌는데 판매 상태 변경/.test(J(c1.out.card)) && /반만 됐어요/.test(c1.out.note), c1.err || c1.out);
        ok('⑥ 그 상태도 인수인계 한 줄(멈춤으로 적음 · 「엶」이 아님)', c1.out.handover === 'h7' && c1.w.st.ho.length === 1 && /열다가 멈춤/.test(c1.w.st.ho[0].item.what) && !/엶\(손님에게 보임\)/.test(c1.w.st.ho[0].item.what));
        const c2 = await go(['apply', '501', '3001', '--open'], NEWP, { result: half, hoFail: true });
        ok('⑥ 인수인계를 못 적어도 빨간 카드는 나감', !c2.err && c2.out.partial_open === true && /못 적음/.test(c2.out.handover));
        const c3 = await go(['apply', '501', '3001', '--open'], NEWP, { result: { ok: false, op: 'apply', order_id: 3001, error: '통째 저장 실패(400)', code: 400, steps_done: [] } });
        ok('⑥ 첫 단계부터 실패 = 반만 됨 아님 · 인수인계 0(종전 실패 꼴)', !c3.err && c3.out.ok === false && !c3.out.partial_open && c3.w.st.ho.length === 0);
        const c4 = await go(['apply', '501', '3001', '--status', '판매중지', '--sale-price', '31000'], mkP('SALE', 'ON', true), { result: { ok: false, op: 'apply', order_id: 3001, error: 'x', steps_done: ['channel'] } });
        ok('⑥ 전시를 안 건드린 apply 의 부분 실패는 종전 글 그대로', !c4.err && !c4.out.partial_open && /일부만 됐어요/.test(c4.out.note) && c4.w.st.ho.length === 0, c4.err || c4.out);
    }
    console.log(`#1335-A open: 통과 ${pass} · 실패 ${fail}`);
    process.exit(fail ? 1 : 0);
})().catch(e => { console.log('오류', e); process.exit(1); });
