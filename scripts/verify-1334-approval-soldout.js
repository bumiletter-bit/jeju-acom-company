// #1334-D1 검증 — coupang-item.js approval-plan/approval-apply · mall-price.js hide --soldout
//   실행: node scripts/verify-1334-approval-soldout.js   (가짜 DB·가짜 쿠팡·가짜 카페24 · 실DB·실쿠팡·실카페24·네이버 0 · 서버 기동 0)
//   쿠팡 쪽 가짜 실서버 = server.js 「#728 시작~끝」 구간을 그대로 떼어 돌림(거절 판정까지 진짜 코드) · 옛 판 = git show <BASE|3898517>
'use strict';
const fs = require('fs'), path = require('path'), { execSync } = require('child_process');
const ROOT = path.join(__dirname, '..'), BASE = process.env.BASE || '3898517';
const old = f => execSync(`git show ${BASE}:${f}`, { cwd: ROOT, maxBuffer: 64 << 20 }).toString('utf8').replace(/\r\n/g, '\n'), cur = f => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\r\n/g, '\n');
let pass = 0, fail = 0; const ok = (n, c, x) => { c ? pass++ : fail++; console.log((c ? '  ✅ ' : '  ❌ ') + n + (c || x === undefined ? '' : '  → ' + JSON.stringify(x).slice(0, 500))); };
const clone = x => JSON.parse(JSON.stringify(x)), J = JSON.stringify;
const reqFrom = require('module').createRequire(path.join(__dirname, 'desk', 'coupang-item.js'));
const load = (src, extra) => { const m = { exports: {} }; new Function('module', 'exports', 'require', '__dirname', ...Object.keys(extra || {}), src)(m, m.exports, reqFrom, path.join(__dirname, 'desk'), ...Object.values(extra || {})); return m.exports; };
const CN = load(cur('scripts/desk/coupang-item.js')), CO = load(old('scripts/desk/coupang-item.js'));
const sv = cur('server.js'), sa = sv.indexOf('// #728 시작'), sb = sv.indexOf('// #728 끝'); if (sa < 0 || sb < sa) throw new Error('#728 구간 없음');
const runServer = new Function(sv.slice(sa, sb) + '\nreturn coupangItemWriteRun;')();
const KST = (d, h, m) => Date.UTC(2026, 11, d, h - 9, m || 0);   // 12/1 = 화
const OKT = KST(1, 14);
const ITEM = (n, p, o) => Object.assign({ sellerProductItemId: 1, vendorItemId: null, itemName: n, salePrice: p, originalPrice: p, maximumBuyCount: 99999, images: [{ cdnPath: 'vendor_inventory/a.jpg' }], attributes: [{ attributeTypeName: '개당 중량', attributeValueName: '5kg' }], contents: [{ contentsType: 'TEXT', contentDetails: [{ content: 'x', detailType: 'TEXT' }] }] }, o || {});
const PROD = (st, items, o) => Object.assign({ sellerProductId: 777, sellerProductName: '제주아꼼이네 산하홍', displayProductName: '산하홍', statusName: st, requested: false, items: items || [ITEM('로얄과 5kg', 32800), ITEM('소과 5kg', 29800)] }, o || {});
// 가짜 세계 = DB(설정·보관본·지시·기록) + 쿠팡(상품 하나) · 서버 구간이 실제로 돈다
function world(opt) {
    const o = Object.assign({ prod: PROD('임시저장'), afterStatus: '승인대기중', now: OKT }, opt);
    const cfg = new Map(), bk = new Map(), log = { ops: [], cp: [], audits: [], ho: [] }; let nid = 500, t = o.now;
    const put = (j, extra) => { const id = nid++; bk.set(id, Object.assign({ id, kind: 'product', seller_product_id: '777', vendor_item_id: null, order_id: 10, before_json: clone(j), patch_json: null, applied_at: null, reverted_at: null, result_json: null, created_by: 'x', created_at: new Date() }, extra || {})); return id; };
    const call = async r => {
        log.cp.push(r.method + ' ' + r.path.replace(/.*seller-products/, ''));
        if (o.cp) { const x = o.cp(r, w); if (x !== undefined) return x; }
        if (r.method === 'GET' && /histories/.test(r.path)) return { code: 'SUCCESS', data: [{ status: o.prod.statusName, createdAt: '2026-12-01', comment: o.comment || '' }] };
        if (r.method === 'GET') return { code: 'SUCCESS', data: clone(o.prod) };
        if (r.method === 'PUT' && /approvals$/.test(r.path)) { o.prod.statusName = o.afterStatus; return { code: 'SUCCESS', message: '', data: '777' }; }
        throw new Error('예상 밖 쿠팡 호출 ' + r.method + ' ' + r.path);
    };
    const pool = { async query(sql, p) {
        sql = sql.trim();
        if (/^SELECT value FROM agent_office_config WHERE key = \$1/.test(sql)) return { rows: cfg.has(p[0]) ? [{ value: clone(cfg.get(p[0])) }] : [] };
        if (/^SELECT value FROM agent_office_config WHERE key = 'coupang_item_write'/.test(sql)) return { rows: [] };
        if (/^DELETE FROM agent_office_config/.test(sql)) { cfg.delete(p[0]); return { rows: [] }; }
        if (/^INSERT INTO agent_office_config/.test(sql)) {
            const v = JSON.parse(p[1]); cfg.set(p[0], v);
            if (p[0] === CN.REQ_KEY) {
                log.ops.push(v.op); cfg.delete(CN.REQ_KEY);
                if (o.silent && o.silent(v)) return { rows: [] };   // 서버가 안 깸
                let r = o.fakeRes && o.fakeRes(v); if (!r) r = await runServer(v, { pool, call, audit: async a => { log.audits.push(a.action); }, gapMs: 0, rereadMs: 0 });
                cfg.set(CN.RES_KEY, clone(Object.assign({ order_id: v.order_id }, r)));
            }
            return { rows: [] };
        }
        if (/FROM pending_orders/.test(sql)) return { rows: Number(p[0]) === 999 ? [] : [{ id: Number(p[0]), created_by: '직원', status: '처리중', is_deleted: false, result: null }] };
        if (/^INSERT INTO coupang_item_backups/.test(sql)) { const id = put(JSON.parse(p[2])); return { rows: [{ id }] }; }
        if (/FROM coupang_item_backups WHERE id = \$1/.test(sql)) return { rows: bk.has(Number(p[0])) ? [clone(bk.get(Number(p[0])))] : [] };
        throw new Error('예상 밖 SQL: ' + sql.slice(0, 90));
    } };
    const deps = { pool, sleep: async ms => { t += ms; }, now: () => t, handover: o.handover || (async (db, id, it) => { log.ho.push([id, it]); return { ok: true, ref: 'h1' }; }) };
    const w = { o, cfg, bk, log, put, deps };
    w.run = async (C, ...argv) => { let r; try { await C.main(argv.map(String), Object.assign({}, deps, { out: x => { r = x; } })); } catch (e) { return { threw: e.message }; } return r; };
    return w;
}
const approvals = w => w.log.cp.filter(x => /^PUT/.test(x)).length;
(async () => {
    console.log('① 승인 요청 — 정상');
    { const w = world(), f = await w.run(CN, 'full', 777, 10), id = f.backup_id;
      const p = await w.run(CN, 'approval-plan', id);
      ok('plan = 카드·가격·상태 · PUT 0', p.ok && p.can_apply && /32,800원/.test(p.card) && /임시저장/.test(p.card) && /바로 손님에게/.test(p.card) && approvals(w) === 0 && !w.log.ops.includes('request_approval'), p);
      ok('plan 은 인수인계·새 보관본 0', w.log.ho.length === 0 && w.bk.size === 1 && p.next === `approval-apply ${id} <지시 id>`);
      const a = await w.run(CN, 'approval-apply', id, 10);
      ok('apply = 승인 요청 PUT 정확히 1회 · 상태 확인', a.ok && approvals(w) === 1 && a.status_before === '임시저장' && a.status_after === '승인대기중' && /심사에 올렸어요/.test(a.card), a);
      ok('순서 = approval → get_full → request_approval → approval', w.log.ops.slice(-4).join() === 'approval,get_full,request_approval,approval');
      ok('서버 audit · 인수인계 1줄(전 → 후 · 보관본)', w.log.audits.includes('coupang_product_request_approval') && w.log.ho.length === 1 && w.log.ho[0][0] === 10 && /승인 요청/.test(w.log.ho[0][1].what) && a.handover === 'h1');
      require('./desk/handover.js').clean(w.log.ho[0][1]); ok('인수인계 줄이 handover.js 검사 통과', true);
      const b = await w.run(CN, 'approval-apply', id, 10);
      ok('두 번째 apply = 멈춤(PUT 그대로 1회)', b.ok === false && b.stopped && approvals(w) === 1, b); }
    { const w = world({ afterStatus: '승인완료' }), id = (await w.run(CN, 'full', 777, 10)).backup_id, a = await w.run(CN, 'approval-apply', id, 10); ok('바로 승인완료여도 「판매 시작」이라 안 씀', a.ok && a.status_after === '승인완료' && !/판매 시작됨/.test(a.card)); }
    { const w = world({ handover: async () => { throw new Error('DB 끊김'); } }), id = (await w.run(CN, 'full', 777, 10)).backup_id, a = await w.run(CN, 'approval-apply', id, 10); ok('인수인계 실패해도 성공 + 알림', a.ok === true && /못 적음/.test(a.handover) && approvals(w) === 1); }
    console.log('② 승인 요청 — 거절·멈춤(PUT 0)');
    for (const st of ['승인완료', '판매중', '승인대기중', '심사중', '부분승인완료', '승인반려', '임시저장중', '상품삭제', '']) {
        const w = world({ prod: PROD(st) }), id = w.put(w.o.prod);
        const p = await w.run(CN, 'approval-plan', id), a = await w.run(CN, 'approval-apply', id, 10); ok(`상태 「${st}」 거절(plan·apply)`, p.stopped && a.stopped && approvals(w) === 0, [p, a]);
        const w2 = world({ prod: PROD(st) }), id2 = w2.put(PROD('임시저장')), a2 = await w2.run(CN, 'approval-apply', id2, 10); ok(`보관은 임시저장 · 지금 「${st}」 = 거절`, (a2.stopped || a2.ok === false) && approvals(w2) === 0, a2);
    }
    { const w = world(), id = (await w.run(CN, 'full', 777, 10)).backup_id; w.o.prod.items[0].salePrice = 3280; const a = await w.run(CN, 'approval-apply', id, 10); ok('되묻기 뒤 가격이 바뀌면 멈춤', a.stopped && /바뀌었어요/.test(a.stops[0]) && approvals(w) === 0, a); }
    { const w = world(), id = (await w.run(CN, 'full', 777, 10)).backup_id; w.o.prod.items.push(ITEM('몰래 추가', 100)); ok('되묻기 뒤 옵션이 늘면 멈춤', (await w.run(CN, 'approval-apply', id, 10)).stopped && approvals(w) === 0); }
    { const w = world(), id = (await w.run(CN, 'full', 777, 10)).backup_id; Object.assign(w.o.prod, { version: 9, updatedAt: 'x' }); ok('날짜·번호만 다르면 통과', (await w.run(CN, 'approval-apply', id, 10)).ok && approvals(w) === 1); }
    { const w = world({ prod: PROD('임시저장', [ITEM('무가격', 0)]) }), id = w.put(w.o.prod); ok('가격 0 멈춤', (await w.run(CN, 'approval-plan', id)).stopped); }
    { const w = world({ prod: PROD('임시저장', []) }), id = w.put(w.o.prod); ok('옵션 0 멈춤', (await w.run(CN, 'approval-plan', id)).stopped); }
    { const w = world({ prod: PROD('임시저장', [ITEM('못난이 5kg', 27800, { attributes: [], images: [], maximumBuyCount: 0 })]) }), p = await w.run(CN, 'approval-plan', w.put(w.o.prod)); ok('개당 중량 빈칸·그림 0·재고 0 경고', p.warnings.length === 3 && /노출제한/.test(p.card), p.warnings); }
    for (const [d, h, m, stop] of [[1, 7, 59, false], [1, 8, 0, true], [1, 8, 59, true], [1, 9, 0, false], [5, 10, 0, false]]) { /* #1345(v5.9.876) 막이 = 매일 08:00~09:00 · 종전 평일 08:30~10:30 단언은 낡음 */ const w = world({ now: KST(d, h, m) }), id = w.put(w.o.prod), a = await w.run(CN, 'approval-apply', id, 10); ok(`12/${d} ${h}:${m} ${stop ? '막음' : '됨'}`, stop ? a.stopped && w.log.ops.length === 0 : a.ok === true, a); }
    { const w = world({ now: KST(1, 8, 30) }), p = await w.run(CN, 'approval-plan', w.put(w.o.prod)); ok('발주 시간에도 plan 은 됨', p.ok); }
    { const w = world(), id = w.put(w.o.prod, { kind: 'item' }); ok('옵션 보관본 거절', /full/.test((await w.run(CN, 'approval-plan', id)).threw || '')); }
    { const w = world(), id = w.put(w.o.prod, { applied_at: new Date() }); ok('고친 뒤의 보관본 = 멈춤', (await w.run(CN, 'approval-apply', id, 10)).stopped); }
    { const w = world(), id = w.put(w.o.prod); ok('지시 id 없음', /지시 id/.test((await w.run(CN, 'approval-apply', id)).threw || '') && w.log.ops.length === 0); ok('없는 지시', /없는 지시/.test((await w.run(CN, 'approval-apply', id, 999)).threw || '') && approvals(w) === 0); }
    { const w = world({ cp: r => { if (r.method === 'PUT') { const e = new Error('x'); e.status = 400; e.data = { message: '등록·수정 중' }; throw e; } } }), id = w.put(w.o.prod), a = await w.run(CN, 'approval-apply', id, 10); ok('쿠팡 400 = 실패 · 다시 보내지 말라 · 인수인계 0', a.ok === false && /다시 보내지 말고/.test(a.note) && w.log.ho.length === 0, a); }
    { const w = world({ silent: v => v.op === 'request_approval' }), id = w.put(w.o.prod), a = await w.run(CN, 'approval-apply', id, 10); ok('응답 없음 = 갔는지 모름 안내', /갔는지 모름/.test(a.threw || ''), a); }
    { let n = 0; const w = world({ fakeRes: v => v.op === 'approval' && ++n === 2 ? { ok: false, op: 'approval', error: '조회 실패' } : null }), id = w.put(w.o.prod), a = await w.run(CN, 'approval-apply', id, 10); ok('올린 뒤 상태 조회 실패해도 성공 · 서버 값', a.ok && a.status_after === '승인대기중', a); }
    { const w = world({ fakeRes: v => v.op === 'approval' ? { ok: false, op: 'approval', error: 'x' } : null }), id = w.put(w.o.prod); ok('처음 상태를 못 읽으면 안 보냄', (await w.run(CN, 'approval-apply', id, 10)).ok === false && approvals(w) === 0); }

    console.log('③ 쿠팡 기존 명령 = 옛 판과 같음');
    const CASES = [['list', '산하홍'], ['full', 777, 10], ['approval', 777], ['approval', 'x'], ['show', 1], ['plan', 500, '--price', '100'], ['apply', 500, 10, '--price', '30000'], ['plan-full', 501, '--name', '새 이름'], ['apply-full', 501], ['apply-full', 501, 10, '--name', '새 이름'], ['revert-full', 501, 10], ['revert', 500, 10], ['create-saved', 10, '--from', 777, '--name', 'a', '--dry'], ['delete-saved', 777, 10], ['full'], ['map']];
    for (const c of CASES) {
        const mk = () => { const w = world({ fakeRes: v => v.op === 'list' ? { ok: true, op: 'list', products: [{ sellerProductId: '777', name: '산하홍', vendorItems: [{ vendorItemId: '1', itemName: 'a', salePrice: 1000, quantity: 3, saleStatus: 'ON_SALE' }] }] } : /^(apply|update_full|revert|revert_full|delete_saved)$/.test(v.op) ? { ok: true, op: v.op, saved: true, name: 'n', changed: [], before: {}, after: { price: 30000, stock: 1, on_sale: true }, sale_ok: { ok: true, bad: [] } } : null });
            w.put({ price: 32800, stock: 5, on_sale: true, item_name: 'a' }, { kind: 'item', vendor_item_id: '1' }); w.put(PROD('임시저장')); return w; };
        const zc = v => J(v).replace(/바꿀 것을 주세요:(?:\\.|[^"\\])*/g, '바꿀 것을 주세요:').replace(/고객 판매가/g, '판매가');   // #1363 낱말만 바뀜(손님 값 = 고객 판매가)   // 사용법 목록은 뒤 지시(#1343 --image-from-naver 등)로 늘어남 = 같음 대조에서 뺌
        const x = await mk().run(CO, ...c), y = await mk().run(CN, ...c); ok('같음: ' + c.join(' '), zc(x) === zc(y) && x !== undefined, [x, y]);
    }
    ok('없는 명령 글에 새 두 이름만 늘어남', (await world().run(CN, 'zzz')).threw.replace('approval-plan · approval-apply · ', '') === (await world().run(CO, 'zzz')).threw);

    console.log('④ 자사몰 hide --soldout');
    const MP = { n: cur('scripts/desk/mall-price.js'), o: old('scripts/desk/mall-price.js') };
    const G = '1. 타이벡 · ', OPT = (n2, stock, usable, n1) => ({ n1: n1 || '1. 타이벡', n2, price: 0, usable: usable !== false, stock });
    async function mp(src, argv, opt) {
        const o = Object.assign({ live: true, opts: [OPT('로얄과 5kg', 100), OPT('소과 3kg', 0), OPT('중대과 5kg', 50), OPT('끝난 옵션', 0, false), OPT('모름 옵션', undefined)] }, opt), puts = [], ho = [], cfg = { cafe24_sync_map: { map: { 6400134206: { c24: 92, minAdd: 0 } } } }, log = { audits: 0, cfgSet: [] };
        const vars = o.vars || ['로얄과 5kg', '소과 3kg', '중대과 5kg', '끝난 옵션', '모름 옵션', '자사몰 전용'].map((n, i) => ({ code: 'P' + i, name: G + n, add: i * 1000, selling: 'T', display: 'T' }));
        const M = { pool: { end: async () => { }, query: async () => ({ rows: [] }) }, latestSnapshot: async () => ({ id: 1, kst: 'k', ageMin: 5, items: [{ no: 6400134206, name: '타이벡', statusType: 'SALE', discPrice: 20000, opts: o.opts.map(x => ({ n1: x.n1, n2: x.n2, price: x.price, usable: x.usable })) }] }),
            naverLive: async () => { if (!o.live) throw new Error('러너 없음'); return { 6400134206: { no: '6400134206', name: '타이벡', statusType: 'SALE', discPrice: 20000, optsNone: false, opts: clone(o.opts).map((x, i) => Object.assign(x, o.opts[i].stock === undefined ? { stock: undefined } : {})) } }; },
            c24Product: async () => ({ cno: 92, base: 20000, selling: 'T', display: 'T', vars: clone(vars) }), cfgGet: async k => cfg[k] || null, cfgSet: async (k, v) => { log.cfgSet.push(k); cfg[k] = v; },
            c24: async r => { puts.push([r.method, r.path, J(r.body)]); const v = vars.find(x => r.path.endsWith('/' + x.code)); if (v && !o.lag) Object.assign(v, { selling: r.body.request.selling, display: r.body.request.display }); return { ok: true, raw: { ok: true } }; }, c24Ok: () => true,
            stepLog: async () => { }, sleep: async () => { }, who: async id => '클코(창구) · ' + id, audit: async () => { log.audits++; }, NM: () => { throw new Error('playwright 금지'); } };
        const outs = []; let exit = null;
        const req = n => n === './_mall' ? M : n === './handover.js' ? { add: async (db, id, it) => { if (o.hoFail) throw new Error('끊김'); require('./desk/handover.js').clean(it); ho.push([id, it]); return { ref: 'h7' }; } } : reqFrom(n);
        await new Promise(res => { const end = M.pool.end; M.pool.end = async () => { await end(); setTimeout(res, 5); };
            new Function('require', 'process', 'console', src)(req, { argv: ['node', 'x', ...argv.map(String)], exit: c => { exit = c; res(); }, env: {} }, { log: s => outs.push(String(s)), error: s => outs.push(String(s)) }); });
        return { r: outs.length ? JSON.parse(outs[outs.length - 1]) : null, puts: puts.filter(x => x[0] === 'PUT'), ho, exit, log, vars };
    }
    const P = '6400134206';
    { const x = await mp(MP.n, ['hide', P, '소과 3kg', 10]); ok('--soldout 없으면 종전 멈춤(파는 옵션)', x.r.stopped && /아직 파는 옵션/.test(x.r.stops[0]) && !x.puts.length); }
    { const x = await mp(MP.n, ['hide', P, '소과 3kg', '--soldout']); ok('계획(지시 id 없음) = 쓰기 0 · 품절이라 내린다는 글', x.r.targets.length === 1 && !x.puts.length && x.log.cfgSet.length === 0 && x.ho.length === 0 && /네이버 재고 0/.test(x.r.notes.join()), x.r); }
    for (const av of [['hide', P, '소과 3kg', '--soldout', 10], ['hide', '--soldout', P, '소과 3kg', 10], ['hide', P, '소과 3kg', 10, '--soldout']]) {
        const x = await mp(MP.n, av); ok('실행 = 그 품목만 F/F · 인수인계 1 · audit 1 (' + av.indexOf('--soldout') + '번째 자리)', x.r.ok && x.puts.length === 1 && /variants\/P1$/.test(x.puts[0][1]) && /"selling":"F","display":"F"/.test(x.puts[0][2]) && x.ho.length === 1 && x.ho[0][0] === 10 && /show/.test(x.ho[0][1].revert) && x.r.handover === 'h7' && x.log.audits === 1, x.r); }
    { const x = await mp(MP.n, ['hide', P, '중대과 5kg', '--soldout', 10]); ok('재고 있는 옵션은 거절(재고 값 보임)', x.r.stopped && /재고 50/.test(x.r.stops[0]) && !x.puts.length, x.r); }
    { const x = await mp(MP.n, ['hide', P, '모름 옵션', '--soldout', 10]); ok('재고를 모르면 거절', x.r.stopped && /모름/.test(x.r.stops[0]) && !x.puts.length, x.r); }
    { const x = await mp(MP.n, ['hide', P, '소과 3kg', '중대과 5kg', '--soldout', 10]); ok('섞이면 하나도 안 바꿈', x.r.stopped && !x.puts.length); }
    { const x = await mp(MP.n, ['hide', P, '소과 3kg', '--soldout', 10], { live: false }); ok('네이버 실시간이 안 되면 거절', x.r.stopped && /실시간 조회 안 됨/.test(x.r.stops[0]) && !x.puts.length, x.r); }
    { const x = await mp(MP.n, ['hide', P, '소과 3kg', '--soldout', 10], { opts: [OPT('로얄과 5kg', 100), OPT('소과 3kg', 0), OPT('소과 3kg', 7, true, '2. 타이벡')] }); ok('같은 글자 옵션 둘 중 하나라도 재고가 있으면 거절', x.r.stopped && !x.puts.length, x.r); }
    for (const s of ['', null, 'abc', -1]) { const x = await mp(MP.n, ['hide', P, '소과 3kg', '--soldout', 10], { opts: [OPT('로얄과 5kg', 1), OPT('소과 3kg', s)] }); ok(`재고 값 ${J(s)} 은 0 으로 안 봄`, x.r.stopped && !x.puts.length, x.r); }
    { const x = await mp(MP.n, ['hide', P, '소과 3kg', '--soldout', 10], { vars: [{ code: 'P1', name: G + '소과 3kg', add: 0, selling: 'T', display: 'T' }], opts: [OPT('소과 3kg', 0)] }); ok('마지막 판매 옵션은 종전대로 멈춤 + mall-product close 안내', x.r.stopped && !x.puts.length && x.r.stops.some(t => /mall-product\.js close 6400134206/.test(t)), x.r.stops); }
    { const x = await mp(MP.n, ['hide', P, '소과 3kg', '--soldout', 10], { hoFail: true }); ok('인수인계 실패해도 본 일 성공', x.r.ok && /못 적음/.test(x.r.handover) && x.puts.length === 1); }
    { const x = await mp(MP.n, ['hide', P, '소과 3kg', '--soldout', 10], { lag: true }); ok('다시 읽은 값이 다르면 ok false · 인수인계에 확인 필요', x.r.ok === false && /확인 필요/.test(x.ho[0][1].after)); }
    { const x = await mp(MP.n, ['show', P, '소과 3kg', '--soldout', 10]); ok('show --soldout 거절', x.exit === 1 && /hide 에서만/.test(x.r.error) && !x.puts.length, x.r); }
    { const v = ['로얄과 5kg', '소과 3kg'].map((n, i) => ({ code: 'P' + i, name: G + n, add: 0, selling: i ? 'F' : 'T', display: i ? 'F' : 'T' })); const x = await mp(MP.n, ['show', P, '소과 3kg', 10], { vars: v }); ok('show 로 되살림 = T/T', x.r.ok && /"selling":"T","display":"T"/.test(x.puts[0][2]) && x.ho.length === 0, x.r);
      const y = await mp(MP.n, ['hide', P, '소과 3kg', '--soldout', 10], { vars: ['로얄과 5kg', '소과 3kg'].map((n, i) => ({ code: 'P' + i, name: G + n, add: 0, selling: i ? 'F' : 'T', display: i ? 'F' : 'T' })) }); ok('이미 미노출 = 멈춤', y.r.stopped && /이미 미노출/.test(y.r.stops[0]), y.r); }
    { const x = await mp(MP.n, ['hide', P, '끝난 옵션', '--soldout', 10]); ok('네이버에서 내린 옵션은 --soldout 이 있어도 종전 길(인수인계 없음)', x.r.ok && x.puts.length === 1 && x.ho.length === 0, x.r); }

    console.log('⑤ 자사몰 기존 명령 = 옛 판과 같음');
    for (const [av, o] of [[['hide', P, '끝난 옵션', 10]], [['hide', P, '끝난 옵션']], [['hide', P, '소과 3kg', 10]], [['hide', P, '소과', '없음', 10]], [['hide', P, '자사몰 전용', 10]], [['hide', P, '5kg', 10]], [['hide', P, '끝난 옵션', 10], { live: false }], [['show', P, '소과 3kg', 10]], [['show', P, '끝난 옵션', 10], { vars: [{ code: 'P3', name: G + '끝난 옵션', add: 0, selling: 'F', display: 'F' }] }], [['preview', P]], [['preview', P, '--with-hidden']], [['apply', P, 10], { vars: [] }], [['preview']], [['hide', P]]]) {
        const a = await mp(MP.o, av, o && clone(o)), b = await mp(MP.n, av, o && clone(o)), z = s => J(s).replace(/"at":"[^"]*"/g, '').replace(/고객 판매가/g, '결제가'); ok('같음: ' + av.join(' ').replace(P, 'P'), z(a.r) === z(b.r) && J(a.puts) === J(b.puts) && a.exit === b.exit && z(a.log) === z(b.log) && a.r !== null, [a.r, b.r]); }
    console.log(`\n결과: 통과 ${pass} · 실패 ${fail}`); process.exit(fail ? 1 : 0);
})().catch(e => { console.error('멈춤:', e.stack); process.exit(1); });
