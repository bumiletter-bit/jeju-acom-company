// #1334-C3 검증 — scripts/desk/mall-product.js(after-add · open · close · revert · 가드)를 가짜 러너·가짜 설정으로 실행
//   실DB·카페24·네이버 호출 0(가짜 M) · 실행: node scripts/verify-1334-mall-product.js
'use strict';
const path = require('path');
const T = require(path.join(__dirname, 'desk', 'mall-product.js'));
const PC = require(path.join(__dirname, '..', 'price-check.js'));
let pass = 0, fail = 0; const ok = (name, c) => { if (c) pass++; else { fail++; console.log('  ✗ ' + name); } };
const throws = (name, fn, re) => { try { fn(); ok(name, false); } catch (e) { ok(name, !re || re.test(e.message)); } };
const rejects = async (name, p, re) => { try { await p; ok(name, false); } catch (e) { ok(name, !re || re.test(e.message)); } };

// ── 가짜 세상: 카페24 상품 하나 + 네이버 상품 하나 + 설정 줄
function world(o = {}) {
    const NNO = '4773814370', CNO = 109;
    const st = {
        product: { selling: 'T', display: 'T', base: 27800, name: '제주 홍귤 산하홍', ...(o.product || {}) },
        vars: (o.vars || [
            { code: 'P00000EF000A', name: '1. 산하홍 · 로얄과 - 3kg', add: 0, selling: 'T', display: 'T' },
            { code: 'P00000EF000B', name: '1. 산하홍 · 로얄과 - 5kg', add: 5000, selling: 'T', display: 'T' },
            { code: 'P00000EF000L', name: '1. 산하홍 · 못난이 - 5kg(랜덤과)', add: 0, selling: 'F', display: 'F' },
            { code: 'P00000EF000M', name: '1. 산하홍 · 못난이 - 10kg(랜덤과)', add: 0, selling: 'F', display: 'F' },
        ]).map(v => ({ ...v })),
        cfg: { cafe24_sync_map: { map: { [NNO]: { c24: CNO, minAdd: 0 } } }, cafe24_sync_ignore_opts: { keys: [], note: 'n' }, ...(o.cfg || {}) },
        nv: { no: NNO, name: '제주 홍귤 산하홍 고당도', statusType: 'SALE', discPrice: 27800, optsNone: false, opts: o.nvOpts || [
            { n1: '산하홍', n2: '로얄과 - 3kg', price: 0, usable: true, stock: 100 },
            { n1: '산하홍', n2: '로얄과 - 5kg', price: 5000, usable: true, stock: 100 },
            { n1: '산하홍', n2: '못난이 - 5kg(랜덤과)', price: 0, usable: true, stock: 100 },
            { n1: '산하홍', n2: '못난이 - 10kg(랜덤과)', price: 12000, usable: true, stock: 100 },
        ] },
        sent: [], audits: [], ho: [], sleeps: 0, c24calls: 0, busy: o.busy || 0, failCode: o.failCode || null, ignorePut: !!o.ignorePut, naverDown: !!o.naverDown,
    };
    const M = {
        ROOT: path.join(__dirname, '..'),
        now: () => Date.parse(o.rush ? '2026-12-01T08:30:00+09:00' : '2026-12-01T15:00:00+09:00'),
        handover: async (pool, id, item) => { if (o.hoFail) throw new Error('적기 실패'); st.ho.push({ id, item }); return { ok: true, ref: 'h' + st.ho.length }; },
        sleep: async () => { st.sleeps++; },
        cfgGet: async k => { if (k === 'cafe24_product_request') { if (st.busy > 0) { st.busy--; return { action: 'other' }; } return null; } return st.cfg[k] === undefined ? null : JSON.parse(JSON.stringify(st.cfg[k])); },
        cfgSet: async (k, v) => { st.cfg[k] = JSON.parse(JSON.stringify(v)); },
        who: async id => { if (!id) throw new Error('지시 id 가 필요합니다'); return '클코(창구) · 시험'; },
        audit: async (...a) => { st.audits.push(a); }, stepLog: async () => { },
        c24Ok: r => !!r && r.ok !== false && !!r.raw && r.raw.ok !== false,
        c24: async req => {
            st.c24calls++; st.sent.push(JSON.parse(JSON.stringify(req)));
            if (req.method === 'GET' && req.path === '/api/v2/admin/products') return { ok: true, raw: { ok: true, data: { products: (o.existing || []).filter(p => p.product_name === req.query.product_name) } } };
            if (req.method === 'POST' && req.path === '/api/v2/admin/products') {
                if (o.createFail) return { ok: true, raw: { ok: false, status: 422 } };
                st.newProduct = { ...req.body.request, product_no: 130 }; st.newVars = [];
                return { ok: true, raw: { ok: true, data: { product: o.noNameInResp ? { product_no: 130 } : { product_no: 130, product_name: req.body.request.product_name } } } };
            }
            if (req.method === 'POST' && /\/products\/130\/options$/.test(req.path)) {
                if (o.optFail) return { ok: true, raw: { ok: false, status: 422 } };
                st.newVars = req.body.request.options[0].option_value.slice(0, o.varsShort ? 1 : 99).map((v, i) => ({ code: 'P00000FA000' + 'ABCDEFGH'[i], name: (o.numbered ? '1. ' : '') + v.option_text, add: 0, selling: 'T', display: 'T' }));
                return { ok: true, raw: { ok: true, data: {} } };
            }
            // 점검5: create 가 방금 만든 상품을 「직접」 다시 읽는 GET 두 개(상품 · 품목)
            const gm = req.method === 'GET' && /^\/api\/v2\/admin\/products\/(\d+)(\/variants)?$/.exec(req.path);
            if (gm) {
                const no = Number(gm[1]), echo = o.echo ? { raw_req: o.echoWrong ? { method: 'GET', path: '/api/v2/admin/products/92', tag: 'zz' } : { method: req.method, path: req.path, tag: req.tag } } : {};
                if (no === 130 && o.lagReads && (st.lag = (st.lag || 0) + 1) <= o.lagReads) return { ok: true, raw: { ok: false, status: 404 }, ...echo };
                const isNew = no === 130 && st.newProduct, prod = isNew ? { product_no: o.freshNo || 130, product_name: st.newProduct.product_name, price: String(o.freshBase || st.newProduct.price), selling: st.newProduct.selling, display: st.newProduct.display } : no === 109 ? { product_no: 109, product_name: st.product.name, price: String(st.product.base), selling: st.product.selling, display: st.product.display } : null;
                if (!prod) return { ok: true, raw: { ok: false, status: 404 }, ...echo };
                if (!gm[2]) return { ok: true, raw: { ok: true, data: { product: prod } }, ...echo };
                if (o.noVariantsKey) return { ok: true, raw: { ok: true, data: {} }, ...echo };
                const vs = isNew ? (st.newVars.length ? st.newVars.map(v => ({ variant_code: v.code, options: [{ name: 'g', value: v.name }] })) : [{ variant_code: 'P00000FA000Z', options: null }]) : st.vars.map(v => ({ variant_code: v.code, options: [{ name: 'g', value: v.name }] }));
                return { ok: true, raw: { ok: true, data: { variants: vs } }, ...echo };
            }
            if (req.method !== 'PUT') throw new Error('가짜 러너: 모르는 요청 ' + req.method + ' ' + req.path);
            if (/\/products\/130\/variants\//.test(req.path)) { const v = st.newVars.find(x => req.path.endsWith(x.code)); if (!o.ignorePut) v.add = Number(req.body.request.additional_amount); return { ok: true, raw: { ok: true, data: {} } }; }
            const m =/\/products\/(\d+)(?:\/variants\/([A-Z0-9]{12}))?$/.exec(req.path), r = req.body.request;
            if (st.failCode && m[2] === st.failCode) return { ok: true, raw: { ok: false, status: 422 } };
            if (st.ignorePut) return { ok: true, raw: { ok: true, data: {} } };   // 카페24 가 받았다고만 하고 안 바꾸는 꼴
            if (m[2]) { const v = st.vars.find(x => x.code === m[2]); if ('additional_amount' in r) v.add = Number(r.additional_amount); if ('selling' in r) v.selling = r.selling; if ('display' in r) v.display = r.display; }
            else { st.product.selling = r.selling; st.product.display = r.display; }
            return { ok: true, raw: { ok: true, data: {} } };
        },
        c24Product: async cno => cno === 130 ? { cno, name: st.newProduct.product_name, base: Number(st.newProduct.price), selling: st.newProduct.selling, display: st.newProduct.display, vars: st.newVars.map(v => ({ ...v })) } : ({ cno, name: st.product.name, base: st.product.base, selling: st.product.selling, display: st.product.display, vars: st.vars.map(v => ({ ...v })) }),
        naverLive: async nos => { if (st.naverDown) throw new Error('네이버 조회 러너 응답 없음'); return { [nos[0]]: JSON.parse(JSON.stringify(st.nv)) }; },
    };
    return { M, st, NNO, CNO };
}
const K = PC.cafe24OptKey;
const puts = st => st.sent.filter(r => r.method === 'PUT');

(async () => {
    // ── 가드
    const g = (method, p, request, extra) => T.guard({ action: 'raw', method, path: p, body: request === undefined ? undefined : { shop_no: 1, request, ...(extra || {}) } });
    ok('가드: 품목 PUT 추가금+판매+진열', !!g('PUT', '/api/v2/admin/products/109/variants/P00000EF000L', { additional_amount: '0', selling: 'T', display: 'T' }));
    ok('가드: 상품 PUT T/T', !!g('PUT', '/api/v2/admin/products/109', { display: 'T', selling: 'T' }));
    ok('가드: 읽기 2종', !!g('GET', '/api/v2/admin/products/109') && !!g('GET', '/api/v2/admin/products/109/variants'));
    throws('가드: DELETE 거절', () => g('DELETE', '/api/v2/admin/products/109'), /GET·PUT/);
    const NEW = { product_name: '새 상품', price: '27800', supply_price: '27800', display: 'F', selling: 'F', tax_type: 'B' };
    ok('가드: 새 상품 POST(안 보이게·면세)', !!g('POST', '/api/v2/admin/products', NEW));
    throws('가드: 새 상품 진열 T 거절', () => g('POST', '/api/v2/admin/products', { ...NEW, display: 'T' }), /진열 F/);
    throws('가드: 새 상품 판매 T 거절', () => g('POST', '/api/v2/admin/products', { ...NEW, selling: 'T' }), /진열 F/);
    throws('가드: 새 상품 과세 거절', () => g('POST', '/api/v2/admin/products', { ...NEW, tax_type: 'A' }), /면세/);
    throws('가드: 새 상품 면세 칸 빠짐 거절', () => g('POST', '/api/v2/admin/products', { product_name: 'x', price: '1000', supply_price: '1000', display: 'F', selling: 'F' }), /면세/);
    throws('가드: 새 상품 다른 칸 거절', () => g('POST', '/api/v2/admin/products', { ...NEW, description: '<b>' }), /허용하지 않은 칸/);
    throws('가드: 새 상품 가격 0 거절', () => g('POST', '/api/v2/admin/products', { ...NEW, price: '0', supply_price: '0' }), /100원/);
    throws('가드: 공급가 ≠ 판매가 거절', () => g('POST', '/api/v2/admin/products', { ...NEW, supply_price: '1' }), /같게/);
    const OPT = { has_option: 'T', option_type: 'T', option_list_type: 'S', options: [{ option_name: '옵션 선택', option_value: [{ option_text: 'a' }, { option_text: 'b' }] }] };
    const gc = (p, request, created) => T.guard({ action: 'raw', method: 'POST', path: p, body: { shop_no: 1, request } }, { created: new Set(created) });
    ok('가드: 방금 만든 상품에 옵션 POST', !!gc('/api/v2/admin/products/130/options', OPT, [130]));
    throws('가드: 기존 상품에 옵션 POST 거절', () => gc('/api/v2/admin/products/109/options', OPT, [130]), /방금 만든 상품에만/);
    throws('가드: ctx 없이 옵션 POST 거절', () => g('POST', '/api/v2/admin/products/130/options', OPT), /방금 만든 상품에만/);
    throws('가드: 옵션 묶음 2개 거절', () => gc('/api/v2/admin/products/130/options', { ...OPT, options: OPT.options.concat(OPT.options) }, [130]), /하나만/);
    throws('가드: 옵션값 겹침 거절', () => gc('/api/v2/admin/products/130/options', { ...OPT, options: [{ option_name: 'x', option_value: [{ option_text: 'a' }, { option_text: 'a' }] }] }, [130]), /겹치지/);
    throws('가드: 옵션값에 추가금 칸 거절', () => gc('/api/v2/admin/products/130/options', { ...OPT, options: [{ option_name: 'x', option_value: [{ option_text: 'a', additional_amount: 1 }] }] }, [130]), /글자만/);
    throws('가드: 독립형 옵션 거절', () => gc('/api/v2/admin/products/130/options', { ...OPT, option_type: 'F' }, [130]), /조합형/);
    throws('가드: 품목 POST 거절', () => gc('/api/v2/admin/products/130/variants', { a: 1 }, [130]), /POST 경로/);
    throws('가드: 쿠폰 POST 거절', () => gc('/api/v2/admin/coupons', { coupon_name: 'x' }, [130]), /POST 경로/);
    ok('가드: 이름으로 상품 찾기', !!T.guard({ action: 'raw', method: 'GET', path: '/api/v2/admin/products', query: { product_name: 'x', fields: 'product_no', limit: 10 } }));
    throws('가드: 조건 없는 상품 목록 거절', () => T.guard({ action: 'raw', method: 'GET', path: '/api/v2/admin/products', query: { limit: 100 } }), /이름으로만/);
    throws('가드: PATCH 거절', () => g('PATCH', '/api/v2/admin/products/109', { display: 'T', selling: 'T' }), /GET·PUT/);
    throws('가드: 상품 PUT 판매만 = 거절', () => g('PUT', '/api/v2/admin/products/109', { selling: 'T' }), /같은 값/);
    throws('가드: 상품 PUT T/F 섞임 거절', () => g('PUT', '/api/v2/admin/products/109', { display: 'F', selling: 'T' }), /같은 값/);
    throws('가드: 상품 PUT 가격 칸 거절', () => g('PUT', '/api/v2/admin/products/109', { display: 'T', selling: 'T', price: '1' }));
    throws('가드: 품목 다른 칸 거절', () => g('PUT', '/api/v2/admin/products/109/variants/P00000EF000L', { quantity: 1 }), /칸만/);
    throws('가드: 품목 판매만(진열 없이) 거절', () => g('PUT', '/api/v2/admin/products/109/variants/P00000EF000L', { selling: 'T' }), /같이/);
    throws('가드: 음수 추가금 거절', () => g('PUT', '/api/v2/admin/products/109/variants/P00000EF000L', { additional_amount: '-100' }), /정수/);
    throws('가드: /products 밖 거절', () => g('PUT', '/api/v2/admin/coupons/1', { display: 'T', selling: 'T' }), /경로/);
    throws('가드: 옵션 경로 거절', () => g('PUT', '/api/v2/admin/products/109/options', { options: [] }), /경로/);
    throws('가드: 주문 읽기 거절', () => g('GET', '/api/v2/admin/orders'), /읽기/);
    throws('가드: shipments 거절', () => g('PUT', '/api/v2/admin/shipments', { a: 1 }), /경로/);
    throws('가드: 본문 군더더기 칸 거절', () => g('PUT', '/api/v2/admin/products/109', { display: 'T', selling: 'T' }, { requests: [] }), /꼴/);
    throws('가드: action 이 raw 아님', () => T.guard({ action: 'sync' }), /raw/);

    // ── 상품 고르기
    ok('resolve: 네이버 번호', T.resolveIn({ 4773814370: { c24: 109, minAdd: -3000 } }, '4773814370').cno === 109);
    ok('resolve: c109', T.resolveIn({ 4773814370: { c24: 109, minAdd: -3000 } }, 'c109').nno === '4773814370');
    throws('resolve: 연결표에 없음', () => T.resolveIn({}, 'c109'), /연결/);
    throws('resolve: 낱말은 안 받음', () => T.resolveIn({ 4773814370: { c24: 109 } }, '산하홍'), /번호/);

    // ── after-add 계획(쓰기 0)
    {
        const w = world(); const r = await T.afterAdd(w.M, w.NNO, null, K);
        ok('계획: 쓰기 0', w.st.c24calls === 0 && w.st.audits.length === 0 && !w.st.cfg.mall_product_prev);
        ok('계획: 못난이 2개만 엶', r.will_open.length === 2 && r.can_apply === true && r.stops.length === 0);
        ok('계획: 금액 = 네이버 고객 판매가', /27,800원/.test(r.will_open[0]) && /39,800원/.test(r.will_open[1]));
    }
    // ── after-add 실행
    {
        const w = world(); const r = await T.afterAdd(w.M, 'c109', 3001, K); const ps = puts(w.st);
        ok('실행: PUT 2번 · 품목 경로만', ps.length === 2 && ps.every(p => /\/products\/109\/variants\/P00000EF000[LM]$/.test(p.path)));
        ok('실행: 한 PUT 에 추가금+판매+진열', JSON.stringify(ps[0].body) === '{"shop_no":1,"request":{"additional_amount":"0","selling":"T","display":"T"}}' && ps[1].body.request.additional_amount === '12000');
        ok('실행: 다시 읽기 통과', r.ok === true && r.recheck_bad.length === 0 && r.changed === true);
        ok('실행: 앞 상태 보관', w.st.cfg.mall_product_prev[w.NNO].length === 1 && w.st.cfg.mall_product_prev[w.NNO][0].vars.length === 2 && w.st.cfg.mall_product_prev[w.NNO][0].vars[1].selling === 'F');
        ok('실행: 기록 1건 · 90초 대기', w.st.audits.length === 1 && w.st.sleeps >= 1);
        ok('실행: 기존 품목 무접촉', w.st.vars[0].add === 0 && w.st.vars[1].add === 5000);
        ok('실행: 되돌리기·다음 단계 안내', /revert 4773814370/.test(r.undo) && r.next.length === 3 && /단가표/.test(r.remind));
        const rp = await T.revert(w.M, w.NNO, null);
        ok('되돌리기 계획: 쓰기 0 · 어느 지시 것인지 보임', rp.can_apply === true && rp.record.order_id === 3001 && rp.will.length === 2 && puts(w.st).length === 2 && /--of 3001/.test(rp.note));
        const rn = await T.revert(w.M, w.NNO, 3002);
        ok('되돌리기: --of 없으면 멈춤', rn.stopped === true && puts(w.st).length === 2 && /--of 3001/.test(rn.stops[0]));
        const rw = await T.revert(w.M, w.NNO, 3002, { of: 2999 });
        ok('되돌리기: --of 가 다른 지시면 멈춤', rw.stopped === true && puts(w.st).length === 2);
        const rv = await T.revert(w.M, w.NNO, 3002, { of: 3001 });
        ok('되돌리기: 두 품목 F/F · 추가금은 안 건드림', rv.ok === true && w.st.vars[2].selling === 'F' && w.st.vars[3].display === 'F' && w.st.vars[3].add === 12000 && w.st.cfg.mall_product_prev[w.NNO].length === 0 && puts(w.st).slice(2).every(p => JSON.stringify(Object.keys(p.body.request)) === '["selling","display"]'));
        await rejects('되돌리기: 기록 없으면 멈춤', T.revert(w.M, w.NNO, 3003), /기록이 없/);
    }
    // ── 멈춤·거름
    {
        const w = world({ nvOpts: [{ n1: '산하홍', n2: '로얄과 - 3kg', price: 0, usable: true, stock: 5 }, { n1: '산하홍', n2: '로얄과 - 5kg', price: 5000, usable: true, stock: 5 }, { n1: '산하홍', n2: '못난이 - 5kg(랜덤과)', price: -3000, usable: true, stock: 5 }] });
        const r = await T.afterAdd(w.M, w.NNO, 3001, K);
        ok('멈춤: 새 옵션이 가장 싸면(기본가 바뀜) 쓰기 0', r.stopped === true && w.st.c24calls === 0 && r.stops.some(s => /mall-price\.js apply/.test(s)) && !w.st.cfg.mall_product_prev);
    }
    {
        const w = world({ nvOpts: [{ n1: '산하홍', n2: '로얄과 - 3kg', price: 0, usable: true, stock: 5 }, { n1: '산하홍', n2: '못난이 - 5kg(랜덤과)', price: 0, usable: true, stock: 0 }, { n1: '산하홍', n2: '못난이 - 10kg(랜덤과)', price: 12000, usable: false, stock: 9 }, { n1: '산하홍', n2: '새 옵션 - 2kg', price: 1000, usable: true, stock: 9 }] });
        const r = await T.afterAdd(w.M, w.NNO, 3001, K);
        ok('거름: 네이버 재고 0·판매 안 함은 안 엶 · 쓰기 0', r.changed === false && w.st.c24calls === 0 && r.table.some(t => /재고 0/.test(t)));
        ok('거름: 카페24에 없는 옵션 안내', r.table.some(t => /카페24에 없음/.test(t)) && r.notes.some(n => /관리자 화면/.test(n)));
    }
    {
        const w = world({ vars: [{ code: 'P00000EF000A', name: '산하홍 · 로얄과 - 3kg', add: 0, selling: 'T', display: 'T' }, { code: 'P00000EF000L', name: '1. 산하홍 · 못난이 - 5kg(랜덤과)', add: 0, selling: 'F', display: 'F' }, { code: 'P00000EF000X', name: '2. 산하홍 · 못난이 - 5kg(랜덤과)', add: 0, selling: 'F', display: 'F' }] });
        const r = await T.afterAdd(w.M, w.NNO, 3001, K);
        ok('멈춤: 같은 이름 품목 2개', r.stopped === true && w.st.c24calls === 0 && r.stops.some(s => /2개/.test(s)));
    }
    {
        const key = K('산하홍 · 못난이 - 5kg(랜덤과)');
        const w = world({ cfg: { cafe24_sync_ignore_opts: { keys: [key, '레몬|못난이|5kg|랜덤과'], note: 'n' } } });
        ok('열쇠 꼴 확인', key === '|못난이|5kg|랜덤과');
        const r = await T.afterAdd(w.M, w.NNO, 3001, K);
        ok('네이버 전용 열쇠 = 같이 뺌(다른 열쇠·note 보존)', r.ok && JSON.stringify(w.st.cfg.cafe24_sync_ignore_opts) === JSON.stringify({ keys: ['레몬|못난이|5kg|랜덤과'], note: 'n' }) && r.ignore_removed.length === 1);
        await T.revert(w.M, w.NNO, 3002, { of: 3001 });
        ok('되돌리기 = 열쇠 되살림', w.st.cfg.cafe24_sync_ignore_opts.keys.includes(key) && w.st.cfg.cafe24_sync_ignore_opts.keys.length === 2);
    }
    {
        const w = world({ failCode: 'P00000EF000M' }); const r = await T.afterAdd(w.M, w.NNO, 3001, K);
        ok('PUT 실패 1건 = ok false · 실패 줄 보임', r.ok === false && r.put_fail.length === 1 && r.recheck_bad.length === 1);
        const w2 = world({ ignorePut: true }); const r2 = await T.afterAdd(w2.M, w2.NNO, 3001, K);
        ok('받았다 하고 안 바뀜 = ok false(다시 읽기에서 잡음)', r2.ok === false && r2.recheck_bad.length === 2 && r2.put_fail.length === 0);
        const w3 = world({ naverDown: true });
        await rejects('네이버 실시간 안 되면 멈춤(스냅샷으로 안 물러남)', T.afterAdd(w3.M, w3.NNO, 3001, K), /응답 없음/);
        ok('그때 쓰기 0', w3.st.c24calls === 0);
        const w4 = world({ busy: 2 }); const r4 = await T.afterAdd(w4.M, w4.NNO, 3001, K);
        ok('러너가 바쁘면 기다렸다 보냄', r4.ok === true && w4.st.sleeps >= 3);
        const w5 = world({ busy: 999 });
        await rejects('러너가 3분째 바쁨 = 멈춤', T.afterAdd(w5.M, w5.NNO, 3001, K), /3분째/);
        ok('그때 PUT 0', w5.st.c24calls === 0);
        const w6 = world({ product: { selling: 'F', display: 'F' } }); const r6 = await T.afterAdd(w6.M, w6.NNO, null, K);
        ok('상품이 내려가 있으면 안내', r6.notes.some(n => /open/.test(n)));
    }
    // ── open / close
    {
        const w = world({ product: { selling: 'F', display: 'F' }, vars: [{ code: 'P00000EF000A', name: '1. 산하홍 · 로얄과 - 3kg', add: 0, selling: 'T', display: 'T' }, { code: 'P00000EF000B', name: '1. 산하홍 · 로얄과 - 5kg', add: 5000, selling: 'T', display: 'T' }],
            nvOpts: [{ n1: '산하홍', n2: '로얄과 - 3kg', price: 0, usable: true, stock: 9 }, { n1: '산하홍', n2: '로얄과 - 5kg', price: 5000, usable: true, stock: 9 }] });
        const p = await T.openClose(w.M, 'open', w.NNO, null);
        ok('open 계획: 쓰기 0', p.can_apply === true && w.st.c24calls === 0);
        const r = await T.openClose(w.M, 'open', w.NNO, 3001); const ps = puts(w.st);
        ok('open: PUT 1번 = display+selling T 같이', ps.length === 1 && ps[0].path === '/api/v2/admin/products/109' && JSON.stringify(ps[0].body) === '{"shop_no":1,"request":{"display":"T","selling":"T"}}');
        ok('open: 다시 읽기 통과 · 기록', r.ok === true && r.after === '판매 T · 진열 T' && w.st.audits.length === 1);
        const again = await T.openClose(w.M, 'open', w.NNO, 3002);
        ok('open: 이미 열림 = 멈춤', again.stopped === true && puts(w.st).length === 1);
        const rv = await T.revert(w.M, w.NNO, 3003, { of: 3001 });
        ok('open 되돌리기 = F/F', rv.ok && w.st.product.selling === 'F' && w.st.product.display === 'F');
    }
    {
        const w = world({ product: { selling: 'F', display: 'F', base: 20000 } });
        const r = await T.openClose(w.M, 'open', w.NNO, 3001);
        ok('open: 고객 판매가가 네이버와 다르면 멈춤', r.stopped === true && w.st.c24calls === 0 && r.stops.some(s => /mall-price\.js apply/.test(s)));
        const w2 = world({ product: { selling: 'F', display: 'F' }, vars: [{ code: 'P00000EF000A', name: '1. 산하홍 · 로얄과 - 3kg', add: 0, selling: 'F', display: 'F' }] });
        ok('open: 파는 품목 0 = 멈춤', (await T.openClose(w2.M, 'open', w2.NNO, 3001)).stopped === true && w2.st.c24calls === 0);
        const w3 = world({ product: { selling: 'F', display: 'F' }, naverDown: true });
        ok('open: 네이버 조회 안 되면 멈춤', (await T.openClose(w3.M, 'open', w3.NNO, 3001)).stopped === true && w3.st.c24calls === 0);
        const w4 = world({ product: { selling: 'F', display: 'F' }, ignorePut: true, vars: [{ code: 'P00000EF000A', name: '1. 산하홍 · 로얄과 - 3kg', add: 0, selling: 'T', display: 'T' }], nvOpts: [{ n1: '산하홍', n2: '로얄과 - 3kg', price: 0, usable: true, stock: 9 }] });
        ok('open: 받았다 하고 안 바뀜 = ok false', (await T.openClose(w4.M, 'open', w4.NNO, 3001)).ok === false);
    }
    {
        const w = world(); const r = await T.openClose(w.M, 'close', 'c109', 3001); const ps = puts(w.st);
        ok('close: PUT 1번 = F/F 같이 · 네이버 조회 없이', r.ok && ps.length === 1 && JSON.stringify(ps[0].body.request) === '{"display":"F","selling":"F"}' && w.st.product.selling === 'F');
        ok('close: 품목은 무접촉', w.st.vars.every((v, i) => v.selling === (i < 2 ? 'T' : 'F')));
        const rv = await T.revert(w.M, 'c109', 3002, { of: 3001 });
        ok('close 되돌리기 = T/T', rv.ok && w.st.product.display === 'T');
    }
    {
        const w = world({ product: { selling: 'T', display: 'F' } }); await T.openClose(w.M, 'close', w.NNO, 3001);
        await rejects('앞 상태가 T·F 로 섞였으면 되돌리기 멈춤', T.revert(w.M, w.NNO, 3002, { of: 3001 }), /관리자 화면/);
    }
    // ── create(새 상품)
    const NV2 = [{ n1: '새귤', n2: '로얄과 - 3kg', price: -3000, usable: true, stock: 9 }, { n1: '새귤', n2: '로얄과 - 5kg', price: 0, usable: true, stock: 9 }, { n1: '새귤', n2: '못난이 - 5kg', price: 2000, usable: true, stock: 0 }, { n1: '새귤', n2: '선물용 - 3kg', price: 9000, usable: false, stock: 9 }];
    const newWorld = (o = {}) => world({ nvOpts: NV2, cfg: { cafe24_sync_map: { map: {} } }, ...o });
    {
        const w = newWorld(); const r = await T.create(w.M, w.NNO, null, { name: '제주 새귤' });
        ok('create 계획: 쓰기 0', w.st.c24calls === 0 && r.can_apply === true && !w.st.cfg.mall_product_created);
        ok('create 계획: 파는 옵션 2개만 · 기본가 = 가장 싼 고객 판매가', r.options.length === 2 && r.base_price === 24800 && /24,800원 \| 추가금 0/.test(r.options[0]) && /27,800원 \| 추가금 3,000/.test(r.options[1]));
        ok('create 계획: 면세·안 보임 표시', r.tax === '면세(B)' && /진열 F/.test(r.state) && r.notes.some(n => /2개.*만들지 않아요/.test(n)));
        const r0 = await T.create(w.M, w.NNO, null, {});
        ok('create: 이름 없으면 멈춤', r0.can_apply === false && r0.stops.some(s => /--name/.test(s)));
        const w1 = world({ nvOpts: NV2 }); const r1 = await T.create(w1.M, w1.NNO, 3001, { name: '제주 새귤' });
        ok('create: 이미 연결된 상품이면 멈춤 · 쓰기 0', r1.stopped === true && w1.st.c24calls === 0 && r1.stops.some(s => /c109/.test(s)));
        await rejects('create: 번호 꼴 아님', T.create(w.M, 'c109', null, { name: 'x' }), /네이버 상품번호/);
    }
    {
        const w = newWorld(); const r = await T.create(w.M, w.NNO, 3001, { name: '제주 새귤', group: '상품 선택' }); const s = w.st.sent.filter(x => !(x.method === 'GET' && /\/products\/\d+/.test(x.path)));
        ok('create: 등록 뒤 그 번호를 직접 다시 읽음(상품·품목 GET) — 옵션 POST 앞', w.st.sent.map(x => x.method + ' ' + x.path.replace('/api/v2/admin', '')).slice(1, 5).join(' | ') === 'POST /products | GET /products/130 | GET /products/130/variants | POST /products/130/options');
        ok('create: 요청마다 표식(tag)을 실어 보냄', w.st.sent.every(x => /^mp[a-z0-9]+$/.test(x.tag)) && new Set(w.st.sent.map(x => x.tag)).size === w.st.sent.length);
        ok('create: 순서 = 찾기 GET → 상품 POST → 옵션 POST → 품목 PUT', s.map(x => x.method + ' ' + x.path.replace('/api/v2/admin', '')).join(' | ') === 'GET /products | POST /products | POST /products/130/options | PUT /products/130/variants/P00000FA000B');
        ok('create: 상품 본문 글자 단언', JSON.stringify(s[1].body) === '{"shop_no":1,"request":{"product_name":"제주 새귤","price":"24800","supply_price":"24800","display":"F","selling":"F","tax_type":"B"}}');
        ok('create: 옵션 본문 글자 단언', JSON.stringify(s[2].body) === '{"shop_no":1,"request":{"has_option":"T","option_type":"T","option_list_type":"S","options":[{"option_name":"상품 선택","option_value":[{"option_text":"새귤 · 로얄과 - 3kg"},{"option_text":"새귤 · 로얄과 - 5kg"}]}]}}');
        ok('create: 추가금 PUT = 추가금 칸만', JSON.stringify(s[3].body.request) === '{"additional_amount":"3000"}');
        ok('create: 통과 · 번호 · 다음 단계', r.ok === true && r.cno === 130 && r.next.some(n => /mall-link\.js link 4773814370 130/.test(n)) && /관리자 화면에서만/.test(r.cleanup));
        ok('create: 상품은 F/F 그대로 · 장부·기록', w.st.newProduct.display === 'F' && w.st.newProduct.selling === 'F' && w.st.cfg.mall_product_created.list.length === 1 && w.st.audits.length === 1);
        ok('create: 연결표는 안 건드림(mall-link 몫)', JSON.stringify(w.st.cfg.cafe24_sync_map) === '{"map":{}}');
        ok('create: DELETE·기존 상품 요청 0', s.every(x => x.method !== 'DELETE' && !/\/products\/109/.test(x.path)));
    }
    {
        const w = newWorld({ existing: [{ product_no: 77, product_name: '제주 새귤', selling: 'F', display: 'F' }] }); const r = await T.create(w.M, w.NNO, 3001, { name: '제주 새귤' });
        ok('create: 같은 이름 상품이 있으면 멈춤 · POST 0', r.stopped === true && w.st.sent.every(x => x.method === 'GET') && r.stops.some(s => /c77/.test(s)));
        const w2 = newWorld({ createFail: true }); const r2 = await T.create(w2.M, w2.NNO, 3001, { name: '제주 새귤' });
        ok('create: 상품 등록 실패 = 옵션 안 보냄', r2.ok === false && /상품 등록/.test(r2.stopped_at) && w2.st.sent.length === 2 && w2.st.cfg.mall_product_created.list.length === 0 && /받지 않았어요/.test(r2.why));
        const w3 = newWorld({ optFail: true }); const r3 = await T.create(w3.M, w3.NNO, 3001, { name: '제주 새귤' });
        ok('create: 옵션 실패 = 번호 남김 · 품목 PUT 0', r3.ok === false && r3.cno === 130 && /옵션 등록/.test(r3.stopped_at) && w3.st.sent.length === 5 && w3.st.sent.every(x => x.method !== 'PUT') && w3.st.cfg.mall_product_created.list.length === 1 && w3.st.cfg.mall_product_created.list[0].cno === 130 && !w3.st.cfg.mall_product_created.list[0].attempt);
        const w4 = newWorld({ varsShort: true }); const r4 = await T.create(w4.M, w4.NNO, 3001, { name: '제주 새귤' });
        ok('create: 품목 수가 모자라면 멈춤(추가금 안 넣음)', r4.ok === false && /품목 확인/.test(r4.stopped_at) && w4.st.sent.filter(x => x.method === 'PUT').length === 0);
        const w5 = newWorld({ ignorePut: true }); const r5 = await T.create(w5.M, w5.NNO, 3001, { name: '제주 새귤' });
        ok('create: 추가금이 안 들어갔으면 ok false', r5.ok === false && r5.created === true && r5.recheck_bad.length === 1);
        const w6 = newWorld({ numbered: true }); const r6 = await T.create(w6.M, w6.NNO, 3001, { name: '제주 새귤' });
        ok('create: 카페24 가 앞 번호를 붙여도 짝 찾음', r6.ok === true);
        const w7 = newWorld({ cfg: { cafe24_sync_map: { map: {} }, mall_product_created: { list: [{ at: new Date().toISOString(), cno: 1 }, { at: new Date().toISOString(), cno: 2 }] } } }); const r7 = await T.create(w7.M, w7.NNO, 3001, { name: '제주 새귤' });
        ok('create: 하루 2개 넘으면 멈춤 · 요청 0', r7.stopped === true && w7.st.c24calls === 0);
        const w8 = newWorld({ nvOpts: [{ n1: '새귤', n2: 'a', price: 0, usable: true, stock: 0 }] }); const r8 = await T.create(w8.M, w8.NNO, 3001, { name: '제주 새귤' });
        ok('create: 파는 옵션 0 = 멈춤', r8.stopped === true && w8.st.c24calls === 0);
    }
    // ── 점검3 반영(막을 것 3 · 고칠 것 ①②③⑦)
    {
        // 🔴1 다른 도구의 응답이 섞여 「기존 상품 번호」가 돌아온 경우 = 옵션 POST 0
        const mixed = (w, data) => { const orig = w.M.c24; w.M.c24 = async req => { if (req.method === 'POST' && req.path === '/api/v2/admin/products') { w.st.sent.push(JSON.parse(JSON.stringify(req))); return { ok: true, raw: { ok: true, data } }; } return orig(req); }; };
        const w = newWorld({ cfg: { cafe24_sync_map: { map: { 111: { c24: 109, minAdd: 0 } } } } }); mixed(w, { product: { product_no: 109, product_name: '제주 홍귤 산하홍', price: '27800', selling: 'T', display: 'T' } });
        const r = await T.create(w.M, w.NNO, 3001, { name: '제주 새귤' });
        ok('🔴1 응답에 기존 상품(연결표 번호) = 멈춤 · 옵션 POST 0', r.ok === false && /방금 만든 상품 확인/.test(r.stopped_at) && w.st.sent.every(x => !/\/options$/.test(x.path)) && w.st.cfg.mall_product_created.list.length === 1 && w.st.cfg.mall_product_created.list[0].attempt === true && !w.st.cfg.mall_product_created.list[0].cno, r.why);
        const w2 = newWorld(); mixed(w2, { product: { product_no: 109, product_name: '제주 새귤' } });   // 이름까지 맞춰 섞여 온 꼴 · 연결표에 없는 기존 상품(다시 읽으면 이름·옵션이 다름)
        const r2 = await T.create(w2.M, w2.NNO, 3001, { name: '제주 새귤' });
        ok('🔴1 번호만 섞여 와도 다시 읽어 이름·판매·옵션이 다르면 멈춤', r2.ok === false && /이름이 달라요/.test(r2.why) && /옵션 품목이 4개/.test(r2.why) && w2.st.sent.every(x => !/\/options$/.test(x.path)), r2.why);
        const w3 = newWorld({ cfg: { cafe24_sync_map: { map: {} }, mall_product_created: { list: [{ at: '2026-11-01T00:00:00Z', cno: 130 }] } } });
        const r3 = await T.create(w3.M, w3.NNO, 3001, { name: '제주 새귤' });
        ok('🔴1 전에 이 도구가 만든 번호가 다시 오면 멈춤', r3.ok === false && /전부터 있던/.test(r3.why) && w3.st.sent.every(x => !/\/options$/.test(x.path)), r3.why);
        const w4 = newWorld({ freshBase: 99999 });
        const r4 = await T.create(w4.M, w4.NNO, 3001, { name: '제주 새귤' });
        ok('🔴1 다시 읽은 기본가가 다르면 멈춤', r4.ok === false && /기본가 99999/.test(r4.why) && w4.st.sent.every(x => !/\/options$/.test(x.path)));
        // 🔴2 네이버 옵션 글자에 앞 번호
        const NV3 = [{ n1: '1. 새귤', n2: '로얄과 - 3kg', price: 0, usable: true, stock: 9 }, { n1: '2. 새귤', n2: '로얄과 - 5kg', price: 5000, usable: true, stock: 9 }];
        const w5 = newWorld({ nvOpts: NV3 }); const r5 = await T.create(w5.M, w5.NNO, 3001, { name: '제주 새귤' });
        ok('🔴2 네이버 옵션에 앞 번호가 있어도 짝을 찾음', r5.ok === true && w5.st.sent.filter(x => x.method === 'PUT').length === 1, r5);
        ok('🔴2 옵션 POST 글자는 네이버 글자 그대로(앞 번호 포함)', w5.st.sent.find(x => /\/options$/.test(x.path)).body.request.options[0].option_value[0].option_text === '1. 새귤 · 로얄과 - 3kg');
        const w7 = newWorld({ nvOpts: [{ n1: '1. 새귤', n2: 'a', price: 0, usable: true, stock: 9 }, { n1: '2. 새귤', n2: 'a', price: 100, usable: true, stock: 9 }] });
        ok('🔴2 앞 번호만 다른 같은 글자 = 계획에서 멈춤', (await T.create(w7.M, w7.NNO, null, { name: '제주 새귤' })).can_apply === false);
    }
    {   // 🔴3 되돌리기
        const mkClosed = async (o) => { const w = world(o); await T.openClose(w.M, 'close', w.NNO, 3001); return w; };
        const w = await mkClosed(); w.st.product.base = 20000;   // 내려 둔 사이 가격이 어긋남
        const r = await T.revert(w.M, w.NNO, 3002, { of: 3001 });
        ok('🔴3 다시 여는 되돌리기 = 가격이 네이버와 다르면 멈춤', r.stopped === true && w.st.product.selling === 'F' && r.stops.some(s => /mall-price\.js apply/.test(s)), r);
        const rf = await T.revert(w.M, w.NNO, 3002, { of: 3001, force: true });
        ok('🔴3 --force 로도 가격 대조는 못 넘김', rf.stopped === true && w.st.product.selling === 'F');
        const w2 = await mkClosed({ naverDown: false }); w2.st.naverDown = true;
        ok('🔴3 다시 여는 되돌리기 = 네이버 조회 안 되면 멈춤', (await T.revert(w2.M, w2.NNO, 3002, { of: 3001 })).stopped === true && w2.st.product.selling === 'F');
        const w3 = world({ product: { selling: 'F', display: 'F' }, vars: [{ code: 'P00000EF000A', name: '1. 산하홍 · 로얄과 - 3kg', add: 0, selling: 'T', display: 'T' }], nvOpts: [{ n1: '산하홍', n2: '로얄과 - 3kg', price: 0, usable: true, stock: 9 }] });
        await T.openClose(w3.M, 'open', w3.NNO, 3001); w3.st.product.selling = 'T'; w3.st.product.display = 'F';   // 그 뒤 누가 진열만 끔
        const r3 = await T.revert(w3.M, w3.NNO, 3002, { of: 3001 });
        ok('🔴3 기록의 바꾼 뒤 값 ≠ 지금 값 = 멈춤', r3.stopped === true && r3.stops.some(s => /또 바뀌었어요/.test(s)) && puts(w3.st).length === 1);
        const r3f = await T.revert(w3.M, w3.NNO, 3002, { of: 3001, force: true });
        ok('🔴3 --force = 닫는 되돌리기는 진행(F/F)', r3f.ok === true && w3.st.product.selling === 'F' && w3.st.product.display === 'F');
        // after-add 뒤 mall-price 가 추가금·minAdd 를 바꾼 경우
        const w4 = world(); await T.afterAdd(w4.M, w4.NNO, 3001, K); w4.st.vars[3].add = 15000; w4.st.cfg.cafe24_sync_map.map[w4.NNO].minAdd = -2000;
        const r4 = await T.revert(w4.M, w4.NNO, 3002, { of: 3001 });
        ok('🔴3 after-add 되돌리기 = 그 뒤 바뀐 추가금·minAdd 를 안 덮음', r4.ok === true && w4.st.vars[3].add === 15000 && w4.st.vars[3].selling === 'F' && w4.st.cfg.cafe24_sync_map.map[w4.NNO].minAdd === -2000 && r4.notes.some(n => /12,000 → 15,000/.test(n)), r4);
        const w5 = world(); await T.afterAdd(w5.M, w5.NNO, 3001, K); w5.st.vars[2].selling = 'T'; w5.st.vars[2].display = 'F';
        const r5 = await T.revert(w5.M, w5.NNO, 3002, { of: 3001 });
        ok('🔴3 after-add 되돌리기 = 품목 상태가 또 바뀌었으면 멈춤 · PUT 추가 0', r5.stopped === true && puts(w5.st).length === 2);
    }
    {   // 고칠 것 ① open 빈틈
        const w = world({ product: { selling: 'F', display: 'F', base: 30000 }, vars: [{ code: 'P00000EF000Z', name: '', add: 0, selling: 'T', display: 'T' }] }); w.st.nv.optsNone = true; w.st.nv.opts = []; w.st.nv.discPrice = 27800;
        const r = await T.openClose(w.M, 'open', w.NNO, 3001);
        ok('① 네이버 단일 상품 = 기본가가 고객 판매가와 다르면 멈춤', r.stopped === true && r.stops.some(s => /기본가 30,000 ≠ 네이버 고객 판매가 27,800/.test(s)) && w.st.c24calls === 0, r.stops);
        w.st.product.base = 27800; const r1 = await T.openClose(w.M, 'open', w.NNO, 3001);
        ok('① 네이버 단일 상품 = 기본가가 같으면 엶', r1.ok === true && w.st.product.selling === 'T', r1);
        const w2 = world({ product: { selling: 'F', display: 'F' }, vars: [{ code: 'P00000EF000A', name: '전혀 다른 글자', add: 0, selling: 'T', display: 'T' }] });
        const r2 = await T.openClose(w2.M, 'open', w2.NNO, 3001);
        ok('① 파는 품목 가운데 네이버와 짝이 0 = 멈춤', r2.stopped === true && r2.stops.some(s => /글자가 같은 것이 하나도 없/.test(s)) && w2.st.c24calls === 0, r2.stops);
    }
    {   // 고칠 것 ② 네이버 전용 열쇠 = 쓰기 직전 다시 읽기
        const key = K('산하홍 · 못난이 - 5kg(랜덤과)');
        const w = world({ cfg: { cafe24_sync_ignore_opts: { keys: [key], note: 'n' } } }); const origPut = w.M.c24; let done = false;
        w.M.c24 = async req => { const r = await origPut(req); if (!done) { done = true; w.st.cfg.cafe24_sync_ignore_opts = { keys: [key, '레몬|못난이|5kg|랜덤과'], note: '그 사이 고침' }; } return r; };   // PUT 도중 다른 창이 열쇠를 더함
        await T.afterAdd(w.M, w.NNO, 3001, K);
        ok('② 그 사이 더해진 열쇠·note 를 안 덮음', JSON.stringify(w.st.cfg.cafe24_sync_ignore_opts) === JSON.stringify({ keys: ['레몬|못난이|5kg|랜덤과'], note: '그 사이 고침' }), w.st.cfg.cafe24_sync_ignore_opts);
    }
    {   // 고칠 것 ③ 인수인계 · ⑦ 발송 직전 막이
        const FIELDS = ['what', 'where', 'before', 'after', 'backup', 'revert', 'left', 'by'], shape = w => w.st.ho.every(h => h.id === 3001 || h.id === 3002) && w.st.ho.every(h => Object.keys(h.item).every(k => FIELDS.includes(k)) && h.item.what);
        const w = world(); const r = await T.afterAdd(w.M, w.NNO, 3001, K);
        ok('③ after-add 인수인계 한 줄(칸 이름 = handover.js 것)', r.handover === 'h1' && w.st.ho.length === 1 && shape(w) && /못난이/.test(w.st.ho[0].item.what) && /revert 4773814370/.test(w.st.ho[0].item.revert));
        const w1 = world(); const r1 = await T.openClose(w1.M, 'close', w1.NNO, 3001); const r1b = await T.revert(w1.M, w1.NNO, 3002, { of: 3001 });
        ok('③ close·revert 인수인계 각 한 줄', r1.handover === 'h1' && r1b.handover === 'h2' && shape(w1));
        const w2 = newWorld(); const r2 = await T.create(w2.M, w2.NNO, 3001, { name: '제주 새귤' });
        ok('③ create 인수인계 한 줄', r2.handover === 'h1' && shape(w2) && /c130/.test(w2.st.ho[0].item.where));
        const w3 = world({ hoFail: true }); const r3 = await T.afterAdd(w3.M, w3.NNO, 3001, K);
        ok('③ 인수인계를 못 적어도 본 일은 성공', r3.ok === true && /못 적음/.test(r3.handover));
        ok('③ 계획 갈래는 인수인계 0', (await (async () => { const x = world(); await T.afterAdd(x.M, x.NNO, null, K); await T.openClose(x.M, 'close', x.NNO, null); return x.st.ho.length; })()) === 0);
        ok('⑦ 판정(#1345 매일 08:00~09:00): 화 08:30·토 08:30 막음 · 09:00·07:59 안 막음', T.busyWindow(Date.parse('2026-12-01T08:30:00+09:00')) && T.busyWindow(Date.parse('2026-12-05T08:30:00+09:00')) && !T.busyWindow(Date.parse('2026-12-01T09:00:00+09:00')) && !T.busyWindow(Date.parse('2026-12-01T07:59:00+09:00')));
        for (const [label, fn] of [['after-add', w => T.afterAdd(w.M, w.NNO, 3001, K)], ['close', w => T.openClose(w.M, 'close', w.NNO, 3001)]]) { const x = world({ rush: true }); const rr = await fn(x); ok('⑦ 08:30 ' + label + ' = 멈춤 · 요청 0', rr.stopped === true && /08:00~09:00/.test(rr.why) && x.st.c24calls === 0 && !x.st.cfg.mall_product_prev); }
        const xo = world({ rush: true, product: { selling: 'F', display: 'F' }, vars: [{ code: 'P00000EF000A', name: '1. 산하홍 · 로얄과 - 3kg', add: 0, selling: 'T', display: 'T' }], nvOpts: [{ n1: '산하홍', n2: '로얄과 - 3kg', price: 0, usable: true, stock: 9 }] });
        ok('⑦ 08:30 open = 멈춤', (await T.openClose(xo.M, 'open', xo.NNO, 3001)).stopped === true && xo.st.c24calls === 0);
        const xc = newWorld({ rush: true }); ok('⑦ 08:30 create = 멈춤 · 요청 0', (await T.create(xc.M, xc.NNO, 3001, { name: '제주 새귤' })).stopped === true && xc.st.c24calls === 0);
        const xp = world({ rush: true }); ok('⑦ 08:30에도 계획은 됨', (await T.afterAdd(xp.M, xp.NNO, null, K)).can_apply === true && (await T.openClose(xp.M, 'close', xp.NNO, null)).can_apply === true);
        const xr = world(); await T.openClose(xr.M, 'close', xr.NNO, 3001); xr.M.now = () => Date.parse('2026-12-01T08:30:00+09:00');
        ok('⑦ 08:30 revert = 멈춤', (await T.revert(xr.M, xr.NNO, 3002, { of: 3001 })).stopped === true && xr.st.product.selling === 'F');
    }
    // ── 점검5 반영(워커1)
    {
        const mk = o => newWorld(o), go = w => T.create(w.M, w.NNO, 3001, { name: '제주 새귤' }), noOpt = w => w.st.sent.every(x => !/\/options$/.test(x.path));
        const a = mk({ freshNo: 109 }); const ra = await go(a);
        ok('① 다시 읽은 응답의 상품 번호가 다르면 멈춤 · 옵션 POST 0', ra.ok === false && /상품 번호가 달라요/.test(ra.why) && noOpt(a), ra.why);
        const b = mk({ noVariantsKey: true }); const rb = await go(b);
        ok('① 품목 응답에 variants 목록이 없으면 통과시키지 않음', rb.ok === false && /목록 꼴이 아님/.test(rb.why) && noOpt(b), rb.why);
        const c = mk({ noNameInResp: true }); const rc = await go(c);
        ok('① 등록 응답에 상품 이름이 없으면 멈춤', rc.ok === false && /상품 이름이 없어요/.test(rc.why) && noOpt(c), rc.why);
        const d = mk(); const od = d.M.c24; d.M.c24 = async req => (req.method === 'GET' && req.path === '/api/v2/admin/products') ? { ok: true, raw: { ok: true, data: { product: { product_no: 92 } } } } : od(req);
        const rd = await go(d);
        ok('① 이름 찾기 응답이 목록 꼴이 아니면 멈춤 · 등록 POST 0', rd.ok === false && /같은 이름 찾기/.test(rd.stopped_at) && d.st.sent.length === 0 && !d.st.cfg.mall_product_created, rd);
        const e = mk({ lagReads: 2 }); const s0 = e.st.sleeps; const re = await go(e);
        ok('② 등록 직후 못 읽으면 기다렸다 다시 읽음(세 번째에 성공)', re.ok === true && e.st.sent.filter(x => x.method === 'GET' && x.path.endsWith('/products/130')).length === 3 && e.st.sleeps - s0 >= 2, re.why || re.note);
        const f = mk({ lagReads: 9 }); const rf = await go(f);
        ok('② 세 번 다 못 읽으면 멈춤 · 옵션 POST 0', rf.ok === false && /다시 못 읽었어요/.test(rf.why) && noOpt(f) && f.st.sent.filter(x => x.method === 'GET' && x.path.endsWith('/products/130')).length === 3);
        // ③ 시도 기록
        const g = mk(); const og = g.M.c24; let seen = null; g.M.c24 = async req => { if (req.method === 'POST' && req.path === '/api/v2/admin/products') { seen = JSON.parse(JSON.stringify(g.st.cfg.mall_product_created || null)); throw new Error('카페24 러너 응답 없음(2분 30초)'); } return og(req); };
        await rejects('③ 등록 요청이 시간 초과 = 오류로 끝남', go(g), /응답 없음/);
        ok('③ 보내기 전에 시도가 적혀 있었음(이름·네이버 번호)', seen && seen.list.length === 1 && seen.list[0].attempt === true && seen.list[0].nno === g.NNO && seen.list[0].name === '제주 새귤');
        g.M.c24 = og; const calls = g.st.c24calls; const rg = await go(g);
        ok('③ 같은 네이버 상품으로 다시 실행 = 멈춤 · 요청 0', rg.stopped === true && /끝을 확인 못 한 시도/.test(rg.stops[0]) && g.st.c24calls === calls, rg.stops);
        const h = mk({ cfg: { cafe24_sync_map: { map: {} }, mall_product_created: { list: [{ at: new Date(Date.parse('2026-12-01T15:00:00+09:00') - 3600e3).toISOString(), nno: '999', name: 'x', attempt: true }, { at: new Date(Date.parse('2026-12-01T15:00:00+09:00') - 7200e3).toISOString(), nno: '998', cno: 5, name: 'y' }] } } });
        ok('③ 끝을 못 본 시도도 하루 상한에 셈', (await go(h)).stopped === true && h.st.c24calls === 0);
        const i = mk({ cfg: { cafe24_sync_map: { map: {} }, mall_product_created: { list: [{ at: '2026-11-20T00:00:00Z', nno: '4773814370', cno: 7, name: '옛 것' }] } } });
        ok('③ 24시간 지난 같은 번호 기록은 안 막음', (await go(i)).ok === true);
        const j = mk({ createFail: true }); await go(j); const rj = await go(j);
        ok('③ 카페24가 분명히 거절(4xx)한 시도는 지워 다시 할 수 있음', j.st.cfg.mall_product_created.list.length === 0 && /상품 등록/.test(rj.stopped_at));
        // 응답 짝 표식(서버가 raw_req 를 실어 줄 때)
        const k = mk({ echo: true }); const rk = await go(k);
        ok('표식: 서버가 제 요청의 답이라고 알려 주면 통과', rk.ok === true, rk.why || rk.note);
        const l = mk({ echo: true, echoWrong: true }); const rl = await go(l);
        ok('표식: 남의 답이 섞여 오면 멈춤 · 옵션 POST 0', rl.ok === false && /다른 요청의 답이 섞여/.test(rl.why) && noOpt(l), rl.why);
        const m = world({ product: { selling: 'T', display: 'T' } }); const om = m.M.c24; m.M.c24 = async req => ({ ...(await om(req)), raw_req: { method: 'GET', path: '/api/v2/admin/products/92' } });
        await rejects('표식: 쓰기 요청에 남의 답이 오면 오류(성공으로 안 침)', T.openClose(m.M, 'close', m.NNO, 3001), /다른 요청의 답이 섞여/);
        ok('가드: tag 가 붙어도 통과(칸 검사는 본문만)', !!T.guard({ action: 'raw', method: 'PUT', path: '/api/v2/admin/products/109', tag: 'mpabc', body: { shop_no: 1, request: { display: 'F', selling: 'F' } } }));
    }
    {   // ④ priceGate
        const base = { product: { selling: 'F', display: 'F' } };
        const w = world({ ...base, vars: [{ code: 'P00000EF000A', name: '1. 산하홍 · 로얄과 - 3kg', add: 0, selling: 'T', display: 'T' }, { code: 'P00000EF000Q', name: '자사몰 전용 대용량', add: 9000, selling: 'T', display: 'T' }], nvOpts: [{ n1: '산하홍', n2: '로얄과 - 3kg', price: 0, usable: true, stock: 9 }] });
        const r = await T.openClose(w.M, 'open', w.NNO, null);
        ok('④ 짝 없는 파는 품목은 이름을 알림 줄에(멈추지는 않음)', r.can_apply === true && r.notes.some(n => /자사몰 전용 대용량/.test(n)), r.notes);
        const w2 = world({ ...base, vars: [{ code: 'P00000EF000A', name: '1. 산하홍 · 로얄과 - 3kg', add: 0, selling: 'T', display: 'T' }], nvOpts: [{ n1: '1. 산하홍', n2: '로얄과 - 3kg', price: 0, usable: true, stock: 9 }, { n1: '2. 산하홍', n2: '로얄과 - 3kg', price: 4000, usable: true, stock: 9 }] });
        const r2 = await T.openClose(w2.M, 'open', w2.NNO, null);
        ok('④ 앞 번호만 다른 네이버 옵션 둘 = 글자까지 같은 것과 대조(통과)', r2.can_apply === true, r2.stops);
        const w3 = world({ ...base, vars: [{ code: 'P00000EF000A', name: '산하홍 · 로얄과 - 3kg', add: 0, selling: 'T', display: 'T' }], nvOpts: [{ n1: '1. 산하홍', n2: '로얄과 - 3kg', price: 0, usable: true, stock: 9 }, { n1: '2. 산하홍', n2: '로얄과 - 3kg', price: 4000, usable: true, stock: 9 }] });
        const r3 = await T.openClose(w3.M, 'open', w3.NNO, 3001);
        ok('④ 글자까지 같은 것이 없고 후보가 둘 = 멈춤 · 요청 0', r3.stopped === true && r3.stops.some(s => /2개예요/.test(s)) && w3.st.c24calls === 0, r3.stops);
    }
    {   // ⑤ revert: 다시 읽어 같을 때만 기록 지움
        const w = world(); await T.openClose(w.M, 'close', w.NNO, 3001); w.st.ignorePut = true;   // 받았다 하고 안 바뀜
        const r = await T.revert(w.M, w.NNO, 3002, { of: 3001 });
        ok('⑤ 받았다 하고 안 바뀌면 ok false · 기록 남김', r.ok === false && r.recheck_bad.length === 1 && w.st.cfg.mall_product_prev[w.NNO].length === 1, r);
        w.st.ignorePut = false; const r2 = await T.revert(w.M, w.NNO, 3003, { of: 3001 });
        ok('⑤ 다시 되돌리면 됨 · 그때 기록 지움', r2.ok === true && w.st.product.selling === 'T' && w.st.cfg.mall_product_prev[w.NNO].length === 0, r2);
        const w2 = world(); await T.afterAdd(w2.M, w2.NNO, 3001, K); w2.st.ignorePut = true;
        const r3 = await T.revert(w2.M, w2.NNO, 3002, { of: 3001 });
        ok('⑤ after-add 되돌리기도 같음(품목이 안 바뀌면 기록 남김)', r3.ok === false && r3.recheck_bad.length === 2 && w2.st.cfg.mall_product_prev[w2.NNO].length === 1);
    }
    {   // 서버 러너가 결과에 요청 표식을 실어 주는 줄(server.js raw 갈래 · 칸만 더함) — 그 한 줄을 떼어 실행
        const sv = require('fs').readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8').replace(/\r\n/g, '\n');
        const i0 = sv.indexOf("} else if (req.action === 'raw' && req.path) {"), seg = sv.slice(i0, i0 + 1400), m = /\n\s*(out\.raw_req = \{[^\n]+\};)\n/.exec(seg);
        ok('서버: raw 갈래 맨 앞에 out.raw_req 줄이 한 번', i0 > 0 && !!m && sv.split('out.raw_req = ').length === 2 && seg.indexOf('out.raw_req') < seg.indexOf('const okPath'));
        const run = req => { const out = {}; new Function('out', 'req', m[1])(out, req); return out.raw_req; };
        ok('서버: method 대문자 · path · tag 를 그대로', JSON.stringify(run({ method: 'put', path: '/api/v2/admin/products/1', tag: 'mpabc12' })) === '{"method":"PUT","path":"/api/v2/admin/products/1","tag":"mpabc12"}');
        ok('서버: tag 없음·이상한 tag = tag 칸 없음(종전 도구 요청 그대로)', JSON.stringify(run({ path: '/x' })) === '{"method":"GET","path":"/x"}' && !('tag' in run({ path: '/x', tag: 'a b<script>' })) && !('tag' in run({ path: '/x', tag: { a: 1 } })));
    }
    console.log(`#1334-C3 mall-product: 통과 ${pass} · 실패 ${fail}`);
    process.exit(fail ? 1 : 0);
})().catch(e => { console.log('오류', e); process.exit(1); });
