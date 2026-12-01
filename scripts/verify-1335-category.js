// #1335-A 검증 — scripts/desk/mall-product.js category(카페24 분류 보기·넣기·빼기·되돌리기)를 가짜 러너로 실행
//   실DB·카페24 호출 0 · 실행: node scripts/verify-1335-category.js
'use strict';
const path = require('path');
const T = require(path.join(__dirname, 'desk', 'mall-product.js'));
let pass = 0, fail = 0; const ok = (name, c, x) => { if (c) pass++; else { fail++; console.log('  ✗ ' + name, x !== undefined ? JSON.stringify(x).slice(0, 500) : ''); } };
const throws = (name, fn, re) => { try { fn(); ok(name, false); } catch (e) { ok(name, !re || re.test(e.message), e.message); } };
const rejects = async (name, p, re) => { try { await p; ok(name, false); } catch (e) { ok(name, !re || re.test(e.message), e.message); } };
const J = JSON.stringify;

function world(o = {}) {
    const st = { cats: o.cats || [{ category_no: 24, category_name: '감귤', full_category_name: { 1: '과일', 2: '감귤' }, category_depth: 2, use_display: 'T' }, { category_no: 27, category_name: '만감류', full_category_name: { 1: '과일', 2: '만감류' }, category_depth: 2, use_display: 'T' }, { category_no: 30, category_name: '숨김', full_category_name: '숨김', category_depth: 1, use_display: 'F' }],
        prod: { 120: { name: '테스트 옵션(시험용 · 구매 금지)', selling: 'F', display: 'F', cat: o.cur120 || [] }, 109: { name: '제주 홍귤 산하홍', selling: 'T', display: 'T', cat: o.cur109 || [24, 27] }, 77: { name: '옛 상품', selling: 'F', display: 'F', cat: [24] } },
        cfg: { cafe24_sync_map: { map: { 4773814370: { c24: 109, minAdd: 0 } } }, cafe24_test_products: { products: [{ product_no: 120 }] }, mall_product_created: { list: o.made ? [{ at: '2026-12-01T00:00:00Z', cno: 131, nno: '1', name: 'x' }] : [] }, ...(o.cfg || {}) },
        sent: [], audits: [], ho: [], sleeps: 0 };
    const shape = no => o.shape === 'num' ? st.prod[no].cat.slice() : o.shape === 'str' ? st.prod[no].cat.map(String) : st.prod[no].cat.map(n => ({ category_no: n, recommend: 'F', new: 'F' }));
    const M = {
        now: () => Date.parse(o.rush ? '2026-12-01T09:00:00+09:00' : '2026-12-01T15:00:00+09:00'), sleep: async () => { st.sleeps++; },
        cfgGet: async k => (k === 'cafe24_product_request' ? null : st.cfg[k] === undefined ? null : JSON.parse(J(st.cfg[k]))), cfgSet: async (k, v) => { st.cfg[k] = JSON.parse(J(v)); },
        who: async id => { if (!id) throw new Error('지시 id 가 필요합니다'); return '클코(창구) · 시험'; }, audit: async (...a) => { st.audits.push(a); }, stepLog: async () => { },
        handover: async (pool, id, item) => { st.ho.push({ id, item }); return { ref: 'h' + st.ho.length }; },
        c24Ok: r => !!r && r.ok !== false && !!r.raw && r.raw.ok !== false,
        c24: async req => {
            st.sent.push(JSON.parse(J(req))); const echo = { raw_req: { method: req.method, path: req.path, tag: req.tag } };
            if (req.method === 'GET' && req.path === '/api/v2/admin/categories') { if (o.noCats) return { ok: true, raw: { ok: false, status: 403 }, ...echo }; return { ok: true, raw: { ok: true, data: { categories: st.cats.slice(req.query.offset, req.query.offset + req.query.limit) } }, ...echo }; }
            const m = /\/products\/(\d+)$/.exec(req.path), no = m && Number(m[1]);
            if (req.method === 'GET' && m) { const p = st.prod[no]; if (!p) return { ok: true, raw: { ok: false, status: 404 }, ...echo }; const prod = { product_no: o.wrongNo || no, product_name: p.name, selling: p.selling, display: p.display, category: o.badCat ? 'x' : o.nullCat ? null : shape(no) }; if (o.noCatKey) delete prod.category; return { ok: true, raw: { ok: true, data: { product: prod } }, ...echo }; }
            if (req.method === 'PUT' && m) {
                if (o.putFail) return { ok: true, raw: { ok: false, status: 422 }, ...echo };
                const r = req.body.request, p = st.prod[no];
                if (!o.ignorePut) { for (const x of (r.add_category_no || [])) if (!p.cat.includes(x.category_no)) p.cat.push(x.category_no); p.cat = p.cat.filter(n => !(r.delete_category_no || []).includes(n)); }
                return { ok: true, raw: { ok: true, data: {} }, ...echo };
            }
            throw new Error('가짜 러너: 모르는 요청 ' + req.method + ' ' + req.path);
        },
    };
    return { M, st };
}
const puts = st => st.sent.filter(x => x.method === 'PUT');

(async () => {
    // ── 가드
    const ctx = { cats: new Set([24, 27, 30]), current: new Set([24]) };
    const g = (request, c) => T.guard({ action: 'raw', method: 'PUT', path: '/api/v2/admin/products/120', body: { shop_no: 1, request } }, c === undefined ? ctx : c);
    ok('가드: 분류 넣기(문서 예시 꼴)', !!g({ add_category_no: [{ category_no: 27, recommend: 'F', new: 'F' }] }));
    ok('가드: 분류 빼기', !!g({ delete_category_no: [24] }));
    ok('가드: 넣기 + 빼기', !!g({ add_category_no: [{ category_no: 27, recommend: 'F', new: 'F' }], delete_category_no: [24] }));
    throws('가드: 목록에 없는 분류 거절', () => g({ add_category_no: [{ category_no: 99, recommend: 'F', new: 'F' }] }), /목록에 있고/);
    throws('가드: 이미 들어 있는 분류 넣기 거절', () => g({ add_category_no: [{ category_no: 24, recommend: 'F', new: 'F' }] }), /지금 안 들어 있는/);
    throws('가드: 추천 표시 T 거절', () => g({ add_category_no: [{ category_no: 27, recommend: 'T', new: 'F' }] }), /표시는 F/);
    throws('가드: 군더더기 칸 거절', () => g({ add_category_no: [{ category_no: 27, recommend: 'F', new: 'F', x: 1 }] }));
    throws('가드: 안 들어 있는 분류 빼기 거절', () => g({ delete_category_no: [27] }), /지금 들어 있는/);
    throws('가드: 6개 넘으면 거절', () => T.guard({ action: 'raw', method: 'PUT', path: '/api/v2/admin/products/120', body: { shop_no: 1, request: { delete_category_no: [1, 2, 3, 4, 5, 6] } } }, { cats: new Set(), current: new Set([1, 2, 3, 4, 5, 6]) }), /1~5개/);
    throws('가드: ctx 없이 분류 변경 거절', () => g({ delete_category_no: [24] }, null), /읽은 뒤에만/);
    throws('가드: 분류 칸 + 다른 칸 섞으면 거절(가격·설명 못 실음)', () => g({ add_category_no: [{ category_no: 27, recommend: 'F', new: 'F' }], price: '1' }));
    throws('가드: 분류 칸 + 진열 칸 섞으면 거절', () => g({ delete_category_no: [24], display: 'T', selling: 'T' }));
    ok('가드: 열기·닫기 PUT 은 종전 그대로', !!T.guard({ action: 'raw', method: 'PUT', path: '/api/v2/admin/products/109', body: { shop_no: 1, request: { display: 'F', selling: 'F' } } }));
    ok('가드: 분류 목록 읽기', !!T.guard({ action: 'raw', method: 'GET', path: '/api/v2/admin/categories', query: { offset: 0, limit: 100 } }));
    throws('가드: 분류 목록에 다른 조건 거절', () => T.guard({ action: 'raw', method: 'GET', path: '/api/v2/admin/categories', query: { offset: 0, limit: 100, category_name: 'x' } }), /offset·limit/);
    throws('가드: 분류 만들기(POST) 거절', () => T.guard({ action: 'raw', method: 'POST', path: '/api/v2/admin/categories', body: { shop_no: 1, request: { category_name: 'x' } } }), /POST 경로/);
    throws('가드: 분류-상품 연결 POST 경로 거절(이 도구는 상품 PUT 만)', () => T.guard({ action: 'raw', method: 'POST', path: '/api/v2/admin/categories/24/products', body: { shop_no: 1, request: { product_no: 120 } } }), /POST 경로/);
    throws('가드: DELETE 거절', () => T.guard({ action: 'raw', method: 'DELETE', path: '/api/v2/admin/categories/24/products/120' }), /GET·PUT/);

    {   // 보기
        const w = world(); const r = await T.category(w.M, 'c109', null, {});
        ok('보기: 지금 분류 이름까지 · 목록 3개 · 쓰기 0', J(r.now) === J(['24 과일 > 감귤', '27 과일 > 만감류']) && r.categories.length === 3 && /안 보이는 분류/.test(r.categories[2]) && puts(w.st).length === 0 && w.st.audits.length === 0, r);
        ok('보기: 요청마다 표식(tag)', w.st.sent.every(x => /^mp/.test(x.tag)));
        const w2 = world({ shape: 'num' }); ok('보기: 분류 칸이 숫자 배열이어도 읽음', J((await T.category(w2.M, 'c109', null, {})).now.map(x => x.split(' ')[0])) === J(['24', '27']));
        const w3 = world({ shape: 'str' }); ok('보기: 분류 칸이 글자 배열이어도 읽음', (await T.category(w3.M, 'c109', null, {})).now.length === 2);
        const w4 = world({ badCat: true }); await rejects('보기: 분류 칸이 모르는 꼴이면 멈춤', T.category(w4.M, 'c109', null, {}), /아는 꼴이 아니/);
        const w5 = world({ noCats: true }); await rejects('보기: 분류 목록을 못 읽으면 멈춤', T.category(w5.M, 'c109', null, {}), /분류 목록을 못 읽/);
        const w7 = world({ noCatKey: true }); await rejects('보기: 응답에 분류 칸이 아예 없으면 「분류 없음」이 아니라 멈춤(점검10 ③)', T.category(w7.M, 'c109', null, {}), /분류 칸이 없어요/);
        await rejects('그때 넣기 실행도 멈춤 · PUT 0', T.category(w7.M, 'c109', 3001, { add: '30' }), /분류 칸이 없어요/); ok('(PUT 0 확인)', puts(w7.st).length === 0);
        const w8 = world({ nullCat: true }); ok('보기: 분류 칸이 null 이면 분류 없음으로 읽음', (await T.category(w8.M, 'c120', null, {})).now.length === 0);
        const w6 = world({ wrongNo: 92 }); await rejects('보기: 다른 상품의 답이면 멈춤', T.category(w6.M, 'c109', null, {}), /다른 상품의 답/);
    }
    {   // 대상 고르기
        const w = world();
        ok('대상: 네이버 번호(연결표)', (await T.resolveC(w.M, '4773814370')).cno === 109);
        ok('대상: 시험 상품 c120', (await T.resolveC(w.M, 'c120')).cno === 120);
        await rejects('대상: 연결표·만든 목록·시험 목록에 없는 c번호 거절', T.resolveC(w.M, 'c77'), /목록에도 없어요/);
        const w2 = world({ made: true }); ok('대상: 이 도구가 만든 상품', (await T.resolveC(w2.M, 'c131')).cno === 131);
        await rejects('대상: 낱말 거절', T.resolveC(w.M, '산하홍'), /번호로/);
    }
    {   // 계획 · 실행 · 되돌리기(c120)
        const w = world(); const p = await T.category(w.M, 'c120', null, { add: '24,27' });
        ok('계획: 넣을 것 2 · 뒤 분류 2 · 쓰기 0', p.can_apply === true && p.add.length === 2 && p.after.length === 2 && puts(w.st).length === 0 && !w.st.cfg.mall_product_prev, p);
        ok('계획: 홈 카테고리와 별개 안내', p.notes.some(n => /홈의 카테고리 화면은 상품 이름 낱말/.test(n)));
        const r = await T.category(w.M, 'c120', 3001, { add: '24,27' }); const ps = puts(w.st);
        ok('실행: PUT 1번 · 본문 글자 단언', ps.length === 1 && ps[0].path === '/api/v2/admin/products/120' && J(ps[0].body) === '{"shop_no":1,"request":{"add_category_no":[{"category_no":24,"recommend":"F","new":"F"},{"category_no":27,"recommend":"F","new":"F"}]}}', ps[0] && ps[0].body);
        ok('실행: 다시 읽어 확인 · 기록 · 인수인계 · 되돌리기 안내', r.ok === true && J(w.st.prod[120].cat) === '[24,27]' && w.st.cfg.mall_product_prev.c120.length === 1 && w.st.audits.length === 1 && r.handover === 'h1' && /revert c120 <지시 id> --of 3001/.test(r.undo), r);
        const rp = await T.revert(w.M, 'c120', null);
        ok('되돌리기 계획: 뺄 것 2 · 쓰기 추가 0', rp.can_apply === true && rp.will.length === 2 && puts(w.st).length === 1 && rp.record.mode === 'category', rp);
        ok('되돌리기: --of 없으면 멈춤', (await T.revert(w.M, 'c120', 3002)).stopped === true && puts(w.st).length === 1);
        const rv = await T.revert(w.M, 'c120', 3002, { of: 3001 });
        ok('되돌리기: 분류 0 으로 · 본문 = delete 만 · 기록 지움', rv.ok === true && J(w.st.prod[120].cat) === '[]' && J(puts(w.st)[1].body.request) === '{"delete_category_no":[24,27]}' && w.st.cfg.mall_product_prev.c120.length === 0, rv);
    }
    {   // --like · 빼기 · 섞어 쓰기
        const w = world(); const p = await T.category(w.M, 'c120', null, { like: 'c109' });
        ok('--like: 본뜰 상품의 분류를 넣음', p.can_apply && J(p.add.map(x => x.split(' ')[0])) === J(['24', '27']) && p.notes.some(n => /c109.*본떠요/.test(n)), p);
        const w2 = world({ cur120: [24] }); const p2 = await T.category(w2.M, 'c120', null, { like: 'c109' });
        ok('--like: 이미 있는 분류는 빼고 넣음', J(p2.add.map(x => x.split(' ')[0])) === J(['27']));
        const w3 = world(); const r3 = await T.category(w3.M, '4773814370', 3001, { remove: '27', add: '30' });
        ok('넣기+빼기 한 번에 · 숨김 분류 알림', r3.ok === true && J(w3.st.prod[109].cat) === '[24,30]' && r3.notes.some(n => /표시 안 함/.test(n)) && J(puts(w3.st)[0].body.request) === '{"add_category_no":[{"category_no":30,"recommend":"F","new":"F"}],"delete_category_no":[27]}', r3);
        const rv = await T.revert(w3.M, 'c109', 3002, { of: 3001 });
        ok('그 되돌리기 = 30 빼고 27 다시(연결된 상품 · 열쇠 = 네이버 번호)', rv.ok === true && J(w3.st.prod[109].cat.slice().sort()) === '[24,27]', rv);
    }
    {   // 멈춤
        const w = world();
        ok('멈춤: 목록에 없는 분류', (await T.category(w.M, 'c120', 3001, { add: '99' })).stopped === true && puts(w.st).length === 0);
        ok('멈춤: 안 들어 있는 분류 빼기', (await T.category(w.M, 'c120', 3001, { remove: '24' })).stopped === true);
        ok('멈춤: 이미 들어 있음', (await T.category(w.M, 'c109', 3001, { add: '24' })).stops.some(s => /이미 그 분류/.test(s)));
        ok('멈춤: 숫자가 아닌 값', (await T.category(w.M, 'c120', 3001, { add: '감귤' })).stopped === true);
        ok('멈춤: 같은 분류 넣고 빼기', (await T.category(w.M, 'c109', 3001, { add: '30', remove: '30' })).stopped === true);
        const w2 = world({ rush: true }); const r2 = await T.category(w2.M, 'c120', 3001, { add: '24' });
        ok('평일 09시 = 멈춤 · PUT 0 · 계획은 됨', r2.stopped === true && /08:30~10:30/.test(r2.why) && puts(w2.st).length === 0 && (await T.category(w2.M, 'c120', null, { add: '24' })).can_apply === true);
        const w3 = world({ putFail: true }); const r3 = await T.category(w3.M, 'c120', 3001, { add: '24' });
        ok('카페24가 안 받으면 ok false · 「꼴이 문서와 다를 수 있음」 안내', r3.ok === false && /분류 칸 꼴이 문서와/.test(r3.note));
        const w4 = world({ ignorePut: true }); const r4 = await T.category(w4.M, 'c120', 3001, { add: '24' });
        ok('받았다 하고 안 바뀌면 ok false', r4.ok === false && /기대와 달라요/.test(r4.note));
        const w5 = world(); await T.category(w5.M, 'c120', 3001, { add: '24' }); w5.st.prod[120].cat.push(27);   // 그 뒤 누가 분류를 더함
        const r5 = await T.revert(w5.M, 'c120', 3002, { of: 3001 });
        ok('되돌리기: 그 뒤 분류가 또 바뀌었으면 멈춤', r5.stopped === true && r5.stops.some(s => /또 바뀌었어요/.test(s)) && puts(w5.st).length === 1);
        const r5f = await T.revert(w5.M, 'c120', 3002, { of: 3001, force: true });
        ok('되돌리기 --force = 넣었던 것만 뺌(남이 넣은 27 은 그대로)', J(w5.st.prod[120].cat) === '[27]' && r5f.ok === false, [w5.st.prod[120].cat, r5f.note]);
        const w6 = world(); await T.category(w6.M, 'c120', 3001, { add: '24' }); w6.M.now = () => Date.parse('2026-12-01T09:00:00+09:00');
        ok('되돌리기도 평일 09시 = 멈춤', (await T.revert(w6.M, 'c120', 3002, { of: 3001 })).stopped === true && J(w6.st.prod[120].cat) === '[24]');
    }
    {   // 다른 명령의 되돌리기는 종전 길
        const w = world(); w.st.cfg.mall_product_prev = { 4773814370: [{ at: 'x', order_id: 3001, mode: 'close', cno: 109, product: { selling: 'T', display: 'T' }, after: { selling: 'F', display: 'F' } }] };
        w.M.c24Product = async cno => ({ cno, name: 'x', base: 1, selling: 'F', display: 'F', vars: [] }); w.M.naverLive = async () => { throw new Error('응답 없음'); };
        const r = await T.revert(w.M, 'c109', null);
        ok('마지막 기록이 분류가 아니면 종전 되돌리기로', r.record && r.record.mode === 'close', r);
    }
    console.log(`#1335-A category: 통과 ${pass} · 실패 ${fail}`);
    process.exit(fail ? 1 : 0);
})().catch(e => { console.log('오류', e); process.exit(1); });
