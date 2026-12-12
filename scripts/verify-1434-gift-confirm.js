// #1434 검증 — 선물하기(번호 가림) 주문 = 받는 분이 수락하면 수집 회차에서 발주확인 자동(스토어·직영몰)
//   🔴 실DB·실서버·네이버·알리고·텔레그램 0 · DB = 이 PC 메모리 PGlite · 가짜 주문번호만 · 서버 기동 0
//   server.js 의 「#1434 선물하기 자동 발주확인」 구간 + manualSendCancelWhy + naverConfirmOrders(실코드)를 떼어 가짜 판매처로 실행
//   + 수집 함수(collectKakaoNotifyStore)가 종전(고정 커밋 c7a9f1c = v5.9.912)과 부르는 줄 1줄 말고 글자까지 같은지 대조
//   실행: PGLITE_DIR=<@electric-sql/pglite 가 깔린 폴더> node scripts/verify-1434-gift-confirm.js   (안 주면 ~/.akkome/pglite)
'use strict';
const fs = require('fs'), path = require('path'), os = require('os'), { execSync } = require('child_process');
const ROOT = path.join(__dirname, '..');
const PGDIR = process.env.PGLITE_DIR || path.join(os.homedir(), '.akkome', 'pglite');
if (!fs.existsSync(path.join(PGDIR, 'node_modules', '@electric-sql', 'pglite'))) { console.log('PGLITE_DIR 필요 — ' + PGDIR); process.exit(2); }
const { PGlite } = require(path.join(PGDIR, 'node_modules', '@electric-sql', 'pglite'));
let pass = 0, fail = 0; const ok = (c, m, d) => { c ? pass++ : fail++; console.log((c ? '  ✅ ' : '  ❌ ') + m + (c || d == null ? '' : ' — ' + JSON.stringify(d).slice(0, 500))); };
const OLD = 'c7a9f1c';
const lf = s => s.split('\r\n').join('\n');
const src = lf(fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8'));
const cut = (s, a, b) => { const i = s.indexOf(a), j = s.indexOf(b, i); if (i < 0 || j < i) throw new Error('구간 표식을 못 찾음: ' + a.slice(0, 40)); return s.slice(i, j); };
const SEC = cut(src, '// ===== #1434 선물하기 자동 발주확인 — 시작', '// ===== #1434 선물하기 자동 발주확인 — 끝');
const CANCEL = cut(src, 'function manualSendCancelWhy(kind, x) {', '\nasync function manualSendMarkCanceled');
const CONFIRM = cut(src, 'const naverConfirmIsAlready = ', '\n// ── 지시 #68 C4');

// 가짜 판매처 — orders[id] = { st, place, gift, claimType, claimStatus, giftIn('po'|'od'|없음) } · confirmPlan[id] = 'ok' | {code,message} | 'drop'(응답에 없음) | 'throw'
function makeEnv(opt) {
    opt = opt || {};
    const db = opt.db, cfg = new Map(), calls = [], orders = {}, confirmPlan = {}, tg = [];
    let switchOn = true, bizIds = new Map(), bizReadFail = false, queryThrow = false;
    const pool = { query: (q, p) => db.query(q, p).then(r => ({ rows: r.rows, rowCount: r.affectedRows != null && !r.rows.length ? r.affectedRows : (r.rows.length || r.affectedRows || 0) })) };
    const fakeNaver = async (req) => {
        const ids = (req.body && req.body.productOrderIds) || [];
        const isBiz = ids.length && ids.every(id => bizIds.has(String(id)));
        calls.push({ path: req.path.split('/').pop(), ids: ids.slice(), store: isBiz ? 'biz' : 'main' });
        if (/\/query$/.test(req.path)) {
            if (queryThrow && (queryThrow === true || queryThrow(ids))) { const e = new Error('relay 400 처리 권한이 없는 상품 주문 번호를 요청'); e.status = 400; throw e; }
            return { data: ids.filter(id => orders[id]).map(id => { const o = orders[id];
                const po = { productOrderId: id, productOrderStatus: o.st, ...(o.place ? { placeOrderStatus: o.place } : {}), ...(o.claimType ? { claimType: o.claimType, claimStatus: o.claimStatus } : {}) };
                const od = { orderId: 'O' + id };
                if (o.gift) { if (o.giftIn === 'od') od.giftReceivingStatus = o.gift; else po.giftReceivingStatus = o.gift; }
                return { productOrder: po, order: od }; }) };
        }
        if (/\/confirm$/.test(req.path)) {
            const s = [], f = [];
            for (const id of ids) { const pl = confirmPlan[id] || 'ok';
                if (pl === 'throw') throw new Error('relay 끊김');
                if (pl === 'ok') { s.push({ productOrderId: id }); if (orders[id]) orders[id].place = 'OK'; }
                else if (pl !== 'drop') f.push({ productOrderId: id, code: pl.code, message: pl.message }); }
            return { data: { successProductOrderInfos: s, failProductOrderInfos: f } };
        }
        throw new Error('예상 밖 호출 ' + req.path);
    };
    const realTimeout = setTimeout;
    const body = `
        let _naverBizIds = null;
        async function naverBizIdsMap() { if (E.bizReadFail()) return new Map(); _naverBizIds = E.bizIds(); return _naverBizIds; }
        ${CANCEL}
        ${CONFIRM}
        ${SEC}
        return { giftAutoConfirm, giftAcVerdict, giftAcCfg, GIFT_AC_PAST, setBusy: v => { _giftAcBusy = v; } };`;
    const E = { bizReadFail: () => bizReadFail, bizIds: () => bizIds };
    const m = new Function('pool', 'naverCfgGet', 'naverCfgSet', 'kakaoNotify', 'naverCallWithRetry', 'notifyTelegram', 'E', 'setTimeout', 'console', body)(
        pool, async k => cfg.has(k) ? JSON.parse(JSON.stringify(cfg.get(k))) : null, async (k, v) => { cfg.set(k, JSON.parse(JSON.stringify(v))); },
        { switchOn: () => switchOn }, fakeNaver, t => tg.push(t), E, (fn) => realTimeout(fn, 0), { log() { }, error(...a) { if (process.env.V) console.log('   [err]', ...a); } });
    return { m, cfg, calls, orders, confirmPlan, tg, pool,
        set: o => { if ('switchOn' in o) switchOn = o.switchOn; if ('biz' in o) bizIds = new Map(o.biz.map(id => [id, '2026-12-12'])); if ('bizReadFail' in o) bizReadFail = o.bizReadFail; if ('queryThrow' in o) queryThrow = o.queryThrow; } };
}
const DDL = `CREATE TABLE kakao_notify_log (id SERIAL PRIMARY KEY, order_key VARCHAR(50) UNIQUE, product_name TEXT, receiver_masked TEXT, message TEXT, mode VARCHAR(20), status VARCHAR(30), error TEXT,
    confirm_status VARCHAR(20), confirm_error TEXT, confirmed_at TIMESTAMP, created_at TIMESTAMP DEFAULT NOW(), deleted_at TIMESTAMP)`;
const GIFT_INS = `INSERT INTO kakao_notify_log (order_key, product_name, receiver_masked, mode, status, confirm_status) VALUES ($1,$2,'gift-masked','skip','gift-masked','none') ON CONFLICT (order_key) DO NOTHING`;

(async () => {
    const db = new PGlite(); await db.query(DDL);
    const row = async k => (await db.query(`SELECT status, mode, confirm_status, confirm_error, confirmed_at IS NOT NULL AS at FROM kakao_notify_log WHERE order_key=$1`, [k])).rows[0];
    const gift = async (k, daysAgo) => { await db.query(GIFT_INS, [k, '가짜 상품']); if (daysAgo) await db.query(`UPDATE kakao_notify_log SET created_at = NOW() - make_interval(days => $2::int) WHERE order_key=$1`, [k, daysAgo]); };
    const wipe = async () => db.query('DELETE FROM kakao_notify_log');
    const nConfirm = E => E.calls.filter(c => c.path === 'confirm').length, nQuery = E => E.calls.filter(c => c.path === 'query').length;

    console.log('⓪ 글자 확인 — 자리·종전 대조');
    {
        const s0 = src.indexOf('async function collectKakaoNotifyStore('), s1 = src.indexOf('async function collectLmsGuide', s0);
        const fn = src.slice(s0, s1);
        const CALL = "    if (typeof giftAutoConfirm === 'function') { try { await giftAutoConfirm(store); } catch (_) { /* #1434 선물하기 자동 발주확인 — 실패해도 수집은 종전대로 */ } }\n";
        ok(fn.split(CALL).length === 2, '수집 함수 안 부르는 줄 1개');
        ok(fn.indexOf('await confirmNeedSecond(store);') < fn.indexOf(CALL) && fn.indexOf(CALL) < fn.indexOf("return '신규 결제 0건"), '자리 = confirmNeedSecond 뒤 · 「신규 결제 0건」으로 끝나는 길보다 앞(새 주문 없는 회차에도 돎)');
        const oldSrc = lf(execSync(`git show ${OLD}:server.js`, { cwd: ROOT, maxBuffer: 1 << 28 }).toString('utf8'));
        const o0 = oldSrc.indexOf('async function collectKakaoNotifyStore('), o1 = oldSrc.indexOf('async function collectLmsGuide', o0);
        /* #1437 뒤 = 그 지시가 바꾼 9곳을 되돌리면 종전과 글자까지 같다(그 밖 0글자) */
        const back = (t, pairs) => { for (const [a, b] of pairs) { if (t.split(a).length !== 2) throw new Error('#1437 되돌리기 표식 없음: ' + a.slice(0, 50)); t = t.split(a).join(b); } return t; };
        const c0 = fn.indexOf('    /* #1437(대표 12/12): ①'), c1 = fn.indexOf("    const NOTIFY_LATE_TYPES = ['DELIVERY_ADDRESS_CHANGED'", c0);
        const fnBack = back(fn.slice(0, c0) + fn.slice(c1), [
            ["['DELIVERY_ADDRESS_CHANGED', 'HOPE_DELIVERY_INFO_CHANGED', 'GIFT_RECEIVED'];\n    const lateSet = new Set(list.filter(", "['DELIVERY_ADDRESS_CHANGED', 'HOPE_DELIVERY_INFO_CHANGED'];\n    const lateSet = new Set(store === 'biz' ? [] : list.filter("],
            ["    let giftNew = 0;   // #1437 이번 회차에 새로 만든 선물하기 줄 수\n", ''],
            ["            const giftNoBuyer = !!String(po.giftReceivingStatus || '') && !isUsableTel(od.ordererTel);   // #1437 선물 주문인데 구매자 번호를 못 씀(가림·빈칸) = 받는 분 번호로 넘어가지 않음\n", ''],
            ["let rt0 = ''; if (giftNoBuyer) rt0 = '__MASKED__'; else try {", "let rt0 = ''; try {"],
            ["                            giftNew++;\n", ''],
            ["const recvTel = giftNoBuyer ? '__MASKED__' : await resolveReceiver(", 'const recvTel = await resolveReceiver('],
            ["                    if (!noTel) giftNew++;\n", ''],
            ["    if (giftNew && typeof giftAutoConfirm === 'function') { try { await giftAutoConfirm(store); } catch (_) { /* #1437 새 선물하기 줄 = 같은 회차에 한 번 더 봄 — 실패해도 수집은 종전대로 */ } }\n", ''],
            ['(처음엔 스마트스토어 길만 · #1437 부터 직영몰 길도)', '(스마트스토어 길만 · 직영몰 길은 종전 그대로)'],
        ]);
        ok(c0 > 0 && fnBack.split(CALL).join('') === oldSrc.slice(o0, o1), `수집 함수 = 종전(${OLD} · v5.9.912) + #1434 부르는 1줄 + #1437 이 바꾼 9곳(그 밖 0글자 = 일반 주문 판정·08~09 보류·#1269 판정 글자 무변경)`);
        const base = lf(execSync('git show d7c64a2:server.js', { cwd: ROOT, maxBuffer: 1 << 28 }).toString('utf8'));
        const b0 = base.indexOf('async function collectKakaoNotifyStore('), b1 = base.indexOf('async function collectLmsGuide', b0);
        ok(src.slice(0, s0) + src.slice(s1) === base.slice(0, b0) + base.slice(b1), 'server.js 의 수집 함수 밖 = d7c64a2(v5.9.915)와 글자까지 같음(#1437 은 수집 함수 안만 고침)');
        ok(!/notifyTelegram|alertText|confirmNeedHold|manualKeys|sendAlimtalk|sendLms/.test(SEC.replace(/\/\/.*$/gm, '')), '새 구간 안에 텔레그램·알림톡·문자·「수기 발주확인 필요」 담기 없음');
        ok(/WHERE order_key = ANY\(\$1\) AND status = 'gift-masked' AND confirm_status = 'none' AND deleted_at IS NULL RETURNING order_key/.test(SEC), '집기 = none 인 줄만 UPDATE … RETURNING(돌아온 번호만 누름)');
        const app = lf(fs.readFileSync(path.join(ROOT, 'public', 'app.js'), 'utf8')), oldApp = lf(execSync(`git show ${OLD}:public/app.js`, { cwd: ROOT, maxBuffer: 1 << 28 }).toString('utf8'));
        const g0 = app.indexOf('        /* #1434 선물하기 줄 = 자동 발주확인'), g1 = app.indexOf('        /* #412: 수신 칸 로직은 nlogRecvHtml로 이동', g0);
        ok(g0 > 0 && (app.slice(0, g0) + app.slice(g1)).replace('${cfWarn}${giftNote}${kMsg}', '${cfWarn}${kMsg}') === oldApp, 'app.js = 종전 + 선물하기 줄 작은 글 덩이 + 칸에 끼운 1곳(그 밖 0줄)');
        // 화면 글 — 떼어 실행
        const giftNoteOf = new Function('r', app.slice(g0, g1) + '\n return giftNote;');
        const now = new Date().toISOString(), old = new Date(Date.now() - 20 * 86400000).toISOString();
        const T = (st, cs, at) => giftNoteOf({ k_status: st, confirm_status: cs, at_main: at || now }).replace(/<[^>]+>/g, '');
        ok(T('gift-masked', 'confirmed') === '발주확인 자동 처리' && T('gift-masked', 'already') === '발주확인 됨' && T('gift-masked', 'gift-canceled') === '취소됨' && T('gift-masked', 'none') === '받는 분 주소 입력 대기' && T('gift-masked', 'gift-confirming') === '받는 분 주소 입력 대기', '화면 글 4가지', [T('gift-masked', 'confirmed'), T('gift-masked', 'none')]);
        ok(T('gift-masked', 'none', old) === '' && T('gift-masked', 'failed') === '' && T('sent', 'confirmed') === '' && T('hold-0809', 'manual-needed') === '' && T('no-tel', 'none') === '', '14일 지난 대기 줄·실패 줄(빨간 배지가 따로)·선물하기 아닌 줄 = 글 없음');
        const iss = src.slice(src.indexOf("if (filter === 'issue') {"), src.indexOf("} else if (filter === 'pending')"));
        ok(/k\.confirm_status IN \('manual-needed','failed'\)/.test(iss) && !/gift-c/.test(iss), '「실패·보류만」 필터 조건 무변경(새 값 gift-canceled·gift-confirming 은 안 잡힘 · failed 만 잡힘)');
    }

    console.log('① 판정 함수(순수)');
    {
        const E = makeEnv({ db }); const V = (po, od) => E.m.giftAcVerdict(po, od || {}).v;
        ok(V({ productOrderStatus: 'PAYED', placeOrderStatus: 'NOT_YET', giftReceivingStatus: 'RECEIVED' }) === 'press', 'PAYED + NOT_YET + RECEIVED = 누름');
        ok(V({ productOrderStatus: 'PAYED', placeOrderStatus: 'NOT_YET', giftReceivingStatus: 'WAIT_FOR_RECEIVING' }) === 'wait', '수락 전(WAIT_FOR_RECEIVING) = 대기');
        ok(V({ productOrderStatus: 'PAYED', placeOrderStatus: 'NOT_YET' }) === 'wait' && V({ productOrderStatus: 'PAYED', giftReceivingStatus: 'RECEIVED' }) === 'wait', '선물 칸 없음·발주 칸 없음 = 누르지 않음(대기)');
        ok(V({ productOrderStatus: 'PAYED', placeOrderStatus: 'NOT_YET', giftReceivingStatus: 'SOMETHING_NEW' }) === 'wait' && V({ productOrderStatus: 'PAYED', placeOrderStatus: 'WEIRD', giftReceivingStatus: 'RECEIVED' }) === 'wait' && V({ productOrderStatus: 'PLACE_ORDER', placeOrderStatus: 'NOT_YET', giftReceivingStatus: 'RECEIVED' }) === 'wait', '모르는 값(선물·발주·상태) = 누르지 않음');
        ok(V({ productOrderStatus: 'PAYED', placeOrderStatus: 'OK', giftReceivingStatus: 'RECEIVED' }) === 'already', 'placeOrderStatus OK = 이미 됨');
        ok(V({ productOrderStatus: 'CANCELED', placeOrderStatus: 'OK', giftReceivingStatus: 'RECEIVED', claimType: 'CANCEL', claimStatus: 'CANCEL_DONE' }) === 'cancel', '발주확인 뒤 취소(실측 꼴) = 취소가 먼저');
        ok(V({ productOrderStatus: 'CANCELED', placeOrderStatus: 'NOT_YET', giftReceivingStatus: 'RECEIVED', claimType: 'CANCEL', claimStatus: 'CANCEL_DONE' }) === 'cancel', '수락 뒤 취소(RECEIVED 로 남음 · 실측 꼴) = 취소 · 누르지 않음');
        ok(V({ productOrderStatus: 'PAYED', placeOrderStatus: 'NOT_YET', giftReceivingStatus: 'RECEIVED', claimType: 'CANCEL', claimStatus: 'CANCEL_REQUEST' }) === 'wait' && V({ productOrderStatus: 'PAYED', placeOrderStatus: 'NOT_YET', giftReceivingStatus: 'RECEIVED', claimType: 'RETURN', claimStatus: 'RETURN_REQUEST' }) === 'wait' && V({ productOrderStatus: 'PAYED', placeOrderStatus: 'NOT_YET', giftReceivingStatus: 'RECEIVED', claimType: 'CANCEL', claimStatus: 'CANCELING' }) === 'wait', '취소·반품 요청 중(아직 안 끝난 클레임) = 닫지도 누르지도 않음(대기)');
        ok(V({ productOrderStatus: 'PAYED', placeOrderStatus: 'NOT_YET', giftReceivingStatus: 'RECEIVED', claimType: 'CANCEL', claimStatus: 'CANCEL_DONE' }) === 'cancel' && V({ productOrderStatus: 'RETURNED', giftReceivingStatus: 'RECEIVED' }) === 'cancel' && V({ productOrderStatus: 'CANCELED' }) === 'cancel', '닫는 것 = 클레임 …_DONE 또는 상태 CANCELED·RETURNED');
        ok(V({ productOrderStatus: 'PAYED', placeOrderStatus: 'NOT_YET', giftReceivingStatus: 'RECEIVED', claimType: 'CANCEL', claimStatus: 'CANCEL_REJECT' }) === 'press', '취소 요청이 거절된 주문 = 취소 아님(#1430 과 같은 기준)');
        ok(V({ productOrderStatus: 'DELIVERING', giftReceivingStatus: 'RECEIVED' }) === 'already' && V({ productOrderStatus: 'PURCHASE_DECIDED' }) === 'already', '발주확인 단계를 지난 상태 = 끝(이미 됨)');
        ok(V({ productOrderStatus: 'PAYED', placeOrderStatus: 'NOT_YET' }, { giftReceivingStatus: 'RECEIVED' }) === 'press', '선물 칸이 order 쪽에 와도 읽음(실측 자리는 productOrder)');
        const c = E.m.giftAcCfg;
        ok(c(null).enabled === true && c(null).days === 14 && c({ enabled: false }).enabled === false && c({ days: 7 }).days === 7 && c({ days: 0 }).days === 14 && c({ days: 999 }).days === 14 && c({ days: 'x' }).days === 14, '설정 = 기본 켬·14일 · enabled false 만 끔 · days 1~60 밖은 14');
    }

    console.log('② 대기 → 다음 회차 수락 → 1번만 누름');
    {
        await wipe(); const E = makeEnv({ db });
        await gift('1000000000000001'); E.orders['1000000000000001'] = { st: 'PAYED', place: 'NOT_YET', gift: 'WAIT_FOR_RECEIVING' };
        const r1 = await E.m.giftAutoConfirm(null);
        ok(r1 && r1.pending === 1 && r1.wait === 1 && nQuery(E) === 1 && nConfirm(E) === 0, '회차 1 = 다시 읽기 1 · 누름 0', r1);
        ok((await row('1000000000000001')).confirm_status === 'none', '줄은 none 그대로(다음 회차에 다시 봄)');
        ok(!E.cfg.has('gift_auto_confirm_last'), '바뀐 것 없으면 결과 줄 안 씀');
        E.orders['1000000000000001'].gift = 'RECEIVED';
        const r2 = await E.m.giftAutoConfirm(null);
        const w = await row('1000000000000001');
        ok(r2.confirmed === 1 && nConfirm(E) === 1 && E.calls[E.calls.length - 1].ids.join() === '1000000000000001', '회차 2 = 수락됨 → 발주확인 1번', r2);
        ok(w.confirm_status === 'confirmed' && w.at === true && w.confirm_error === null && w.status === 'gift-masked' && w.mode === 'skip', '줄 = confirmed + confirmed_at · status gift-masked·mode skip 그대로', w);
        const before = E.calls.length; const r3 = await E.m.giftAutoConfirm(null);
        ok(r3.pending === 0 && E.calls.length === before, '회차 3 = 대기 0 → 판매처 호출 0');
        const last = E.cfg.get('gift_auto_confirm_last');
        ok(last && last.main && last.main.confirmed === 1 && !JSON.stringify(last).includes('1000000000000001'), '결과 줄 = 건수만(주문번호·손님 값 없음)', last);
        ok(E.tg.length === 0, '텔레그램 0');
    }

    console.log('③ 취소·이미 됨');
    {
        await wipe(); const E = makeEnv({ db });
        await gift('1000000000000011'); await gift('1000000000000012'); await gift('1000000000000013'); await gift('1000000000000014');
        E.orders['1000000000000011'] = { st: 'CANCELED', place: 'NOT_YET', gift: 'RECEIVED', claimType: 'CANCEL', claimStatus: 'CANCEL_DONE' };
        E.orders['1000000000000012'] = { st: 'PAYED', place: 'OK', gift: 'RECEIVED' };
        E.orders['1000000000000013'] = { st: 'CANCELED', place: 'OK', gift: 'RECEIVED', claimType: 'CANCEL', claimStatus: 'CANCEL_DONE' };
        /* …14 = 판매처 응답에 없음 */
        const r = await E.m.giftAutoConfirm(null);
        const a = await row('1000000000000011'), b = await row('1000000000000012'), c = await row('1000000000000013'), d = await row('1000000000000014');
        ok(r.canceled === 2 && r.already === 1 && nConfirm(E) === 0, '취소 2·이미 됨 1 · 누름 0', r);
        ok(a.confirm_status === 'gift-canceled' && /취소·클레임으로 제외/.test(a.confirm_error) && a.status === 'gift-masked', '취소 줄 = gift-canceled + 사유(#1430 과 같은 글) · status 그대로', a);
        ok(b.confirm_status === 'already' && c.confirm_status === 'gift-canceled', '이미 됨 = already · 발주확인 뒤 취소 = 취소');
        ok(d.confirm_status === 'none', '응답에 없는 주문 = 그대로(누르지 않음)');
        const n = E.calls.length; await E.m.giftAutoConfirm(null);
        ok(E.calls.length === n + 1 && E.calls[n].ids.join() === '1000000000000014', '끝난 줄은 다시 안 읽음(남은 대기 1건만 읽음)', E.calls.slice(n));
    }

    console.log('④ 실패 뒤 재호출 0 · 이미 발주확인 응답 · 응답에 없음 · 끊김');
    {
        await wipe(); const E = makeEnv({ db });
        for (const k of ['1000000000000021', '1000000000000022', '1000000000000023', '1000000000000024']) { await gift(k); E.orders[k] = { st: 'PAYED', place: 'NOT_YET', gift: 'RECEIVED' }; }
        E.confirmPlan['1000000000000021'] = { code: '104999', message: '발주 확인 불가 상태' };
        E.confirmPlan['1000000000000022'] = { code: '104443', message: '이미 발주확인 된 주문입니다' };
        E.confirmPlan['1000000000000023'] = 'drop';
        const r = await E.m.giftAutoConfirm(null);
        const a = await row('1000000000000021'), b = await row('1000000000000022'), c = await row('1000000000000023'), d = await row('1000000000000024');
        ok(nConfirm(E) === 1 && E.calls.find(x => x.path === 'confirm').ids.length === 4, '4건을 한 번의 호출로 누름');
        ok(a.confirm_status === 'failed' && /104999 발주 확인 불가 상태/.test(a.confirm_error), '거절 = failed + 코드·사유', a);
        ok(b.confirm_status === 'already', '「이미 발주확인」 응답 = already');
        ok(c.confirm_status === 'failed' && /응답에 처리 결과 없음/.test(c.confirm_error), '응답에 없는 번호 = failed(무언 통과 없음)');
        ok(d.confirm_status === 'confirmed' && r.confirmed === 1 && r.failed === 2 && r.already === 1, '나머지 1건 = confirmed', r);
        const n = E.calls.length;
        await E.m.giftAutoConfirm(null); await E.m.giftAutoConfirm(null);
        ok(E.calls.length === n, '다음 회차 2번 = 판매처 호출 0(실패 줄을 다시 읽지도 누르지도 않음)');
        // 끊김
        await wipe(); const F = makeEnv({ db });
        await gift('1000000000000031'); F.orders['1000000000000031'] = { st: 'PAYED', place: 'NOT_YET', gift: 'RECEIVED' }; F.confirmPlan['1000000000000031'] = 'throw';
        await F.m.giftAutoConfirm(null);
        const t = await row('1000000000000031');
        ok(t.confirm_status === 'failed' && /끊김/.test(t.confirm_error), '발주확인 호출이 던져도 줄은 failed 로 닫힘(집힌 채 안 남음)', t);
        const n2 = F.calls.length; await F.m.giftAutoConfirm(null);
        ok(F.calls.length === n2, '그 뒤 재호출 0');
        // 다시 읽기 자체가 실패
        await wipe(); const G = makeEnv({ db });
        await gift('1000000000000041'); G.orders['1000000000000041'] = { st: 'PAYED', place: 'NOT_YET', gift: 'RECEIVED' }; G.set({ queryThrow: true });
        const rg = await G.m.giftAutoConfirm(null);
        ok(rg && rg.skipped === 1 && rg.err === '400' && (await row('1000000000000041')).confirm_status === 'none' && nConfirm(G) === 0, '다시 읽기 실패 = 던지지 않음 · 줄 none 그대로 · 누름 0 · 못 읽음 1', rg);
        ok(G.cfg.get('gift_auto_confirm_last').main.skipped === 1 && G.cfg.get('gift_auto_confirm_last').main.err === '400', '결과 줄에 못 읽은 건수·오류 코드(조용히 멈추지 않음)', G.cfg.get('gift_auto_confirm_last'));
        G.set({ queryThrow: false }); await G.m.giftAutoConfirm(null);
        ok((await row('1000000000000041')).confirm_status === 'confirmed', '다음 회차에 정상 처리(막힘 풀림 · 겹침 막이도 풀림)');
    }

    console.log('⑤ 직영몰 갈래');
    {
        await wipe(); const E = makeEnv({ db });
        await gift('1000000000000051'); await gift('2000000000000052');
        E.orders['1000000000000051'] = { st: 'PAYED', place: 'NOT_YET', gift: 'RECEIVED' };
        E.orders['2000000000000052'] = { st: 'PAYED', place: 'NOT_YET', gift: 'RECEIVED' };
        E.set({ biz: ['2000000000000052'] });
        const rm = await E.m.giftAutoConfirm(null);
        ok(rm.pending === 1 && E.calls.every(c => c.ids.join() === '1000000000000051') && (await row('2000000000000052')).confirm_status === 'none', '스토어 갈래 = 스토어 주문만 읽고 누름(직영몰 번호를 한 묶음에 안 섞음)', E.calls);
        const n = E.calls.length;
        const rb = await E.m.giftAutoConfirm('biz');
        ok(rb.store === 'biz' && rb.confirmed === 1 && E.calls.slice(n).every(c => c.ids.join() === '2000000000000052' && c.store === 'biz') && E.calls.length === n + 2, '직영몰 갈래 = 등록부에 있는 주문만 읽기 1·누름 1', E.calls.slice(n));
        ok((await row('2000000000000052')).confirm_status === 'confirmed' && E.cfg.get('gift_auto_confirm_last').biz.confirmed === 1 && E.cfg.get('gift_auto_confirm_last').main.confirmed === 1, '직영몰 줄 confirmed · 결과 줄은 갈래별');
        await wipe(); const F = makeEnv({ db }); await gift('1000000000000053'); F.orders['1000000000000053'] = { st: 'PAYED', place: 'NOT_YET', gift: 'RECEIVED' }; F.set({ bizReadFail: true });
        ok((await F.m.giftAutoConfirm(null)) === null && F.calls.length === 0, '등록부를 못 읽은 회차 = 건너뜀(호출 0)');
    }

    console.log('⑥ 끔 설정 · 스위치 꺼짐 · 14일 밖 · 대기 0 · 다른 줄 무접촉');
    {
        await wipe(); const E = makeEnv({ db });
        await gift('1000000000000061'); E.orders['1000000000000061'] = { st: 'PAYED', place: 'NOT_YET', gift: 'RECEIVED' };
        E.cfg.set('gift_auto_confirm', { enabled: false });
        ok((await E.m.giftAutoConfirm(null)) === null && E.calls.length === 0 && (await row('1000000000000061')).confirm_status === 'none', '설정 enabled false = 호출 0 · 줄 그대로');
        E.cfg.delete('gift_auto_confirm'); E.set({ switchOn: false });
        ok((await E.m.giftAutoConfirm(null)) === null && E.calls.length === 0, '알림톡 스위치 꺼짐(dry-run) = 호출 0(#92 자동 길과 같은 막이)');
        E.set({ switchOn: true });
        await gift('1000000000000062', 15); E.orders['1000000000000062'] = { st: 'PAYED', place: 'NOT_YET', gift: 'RECEIVED' };
        const r = await E.m.giftAutoConfirm(null);
        ok(r.pending === 1 && (await row('1000000000000062')).confirm_status === 'none' && (await row('1000000000000061')).confirm_status === 'confirmed' && !E.calls.some(c => c.ids.includes('1000000000000062')), '15일 된 줄 = 안 읽음·안 누름(기본 14일)', r);
        E.cfg.set('gift_auto_confirm', { days: 30 });
        await E.m.giftAutoConfirm(null);
        ok((await row('1000000000000062')).confirm_status === 'confirmed', 'days 30 으로 넓히면 그 줄도 처리');
        // 다른 줄
        await wipe(); const F = makeEnv({ db });
        const others = [['1000000000000071', 'hold', 'hold-0809', 'manual-needed'], ['1000000000000072', 'skip', 'no-tel', 'none'], ['1000000000000073', 'skip', 'bad-tel', 'none'], ['1000000000000074', 'skip', 'experience', 'none'], ['1000000000000075', 'real', 'sent', 'confirmed'], ['1000000000000076', 'real', 'failed', 'manual-needed'], ['1000000000000077', 'skip', 'canceled-excluded', null]];
        for (const [k, mode, st, cs] of others) { await db.query(`INSERT INTO kakao_notify_log (order_key, mode, status, confirm_status) VALUES ($1,$2,$3,$4)`, [k, mode, st, cs]); F.orders[k] = { st: 'PAYED', place: 'NOT_YET', gift: 'RECEIVED' }; }
        await db.query(`INSERT INTO kakao_notify_log (order_key, mode, status, confirm_status) VALUES ('cp:123456789012','skip','gift-masked','none'), ('c24:20261212-0000001','skip','gift-masked','none')`);
        await gift('1000000000000078'); await db.query(`UPDATE kakao_notify_log SET deleted_at = NOW() WHERE order_key = '1000000000000078'`); F.orders['1000000000000078'] = { st: 'PAYED', place: 'NOT_YET', gift: 'RECEIVED' };
        const snap = async () => JSON.stringify((await db.query(`SELECT order_key, mode, status, confirm_status, confirm_error, confirmed_at FROM kakao_notify_log ORDER BY order_key`)).rows);
        const s0 = await snap(); const rf = await F.m.giftAutoConfirm(null); await F.m.giftAutoConfirm('biz');
        ok(rf.pending === 0 && F.calls.length === 0 && (await snap()) === s0, '선물하기 아닌 줄(보류·번호없음·유선·체험·발송·실패·취소)·쿠팡·자사몰 열쇠·지운 줄 = 호출 0 · 한 글자도 안 바뀜');
    }

    console.log('⑦ 겹침·집기');
    {
        await wipe(); const E = makeEnv({ db });
        await gift('1000000000000081'); E.orders['1000000000000081'] = { st: 'PAYED', place: 'NOT_YET', gift: 'RECEIVED' };
        const [a, b] = await Promise.all([E.m.giftAutoConfirm(null), E.m.giftAutoConfirm(null)]);
        ok(nConfirm(E) === 1 && [a, b].filter(x => x === null).length === 1, '같은 프로세스에서 겹친 두 회차 = 한쪽은 그냥 돌아옴 · 누름 1번', [a, b]);
        // 다른 프로세스가 먼저 집은 줄(방금 집힘) = 안 읽고 안 누름
        await wipe(); const F = makeEnv({ db });
        await gift('1000000000000082'); F.orders['1000000000000082'] = { st: 'PAYED', place: 'NOT_YET', gift: 'RECEIVED' };
        await db.query(`UPDATE kakao_notify_log SET confirm_status='gift-confirming', confirm_error=$1 WHERE order_key='1000000000000082'`, ['claim:' + new Date().toISOString()]);
        const rf = await F.m.giftAutoConfirm(null);
        ok(rf.pending === 0 && F.calls.length === 0, '방금 집힌 줄(다른 프로세스가 처리 중) = 호출 0');
        // 집힌 채 오래 남은 줄 = 다시 읽어 닫음 · 다시 누르지 않음
        await db.query(`UPDATE kakao_notify_log SET confirm_error=$1 WHERE order_key='1000000000000082'`, ['claim:' + new Date(Date.now() - 11 * 60000).toISOString()]);
        const rs = await F.m.giftAutoConfirm(null); const w = await row('1000000000000082');
        ok(nConfirm(F) === 0 && w.confirm_status === 'failed' && /끊김/.test(w.confirm_error) && rs.failed === 1, '11분 전 집힌 채 남은 줄(판매처는 아직 NOT_YET) = failed 로 닫음 · 다시 누르지 않음', w);
        await wipe(); await gift('1000000000000083'); F.orders['1000000000000083'] = { st: 'PAYED', place: 'OK', gift: 'RECEIVED' };
        await db.query(`UPDATE kakao_notify_log SET confirm_status='gift-confirming', confirm_error=$1 WHERE order_key='1000000000000083'`, ['claim:' + new Date(Date.now() - 11 * 60000).toISOString()]);
        await F.m.giftAutoConfirm(null);
        ok((await row('1000000000000083')).confirm_status === 'already', '집힌 채 남았지만 판매처는 이미 OK = already');
        // 읽은 뒤 누르기 전에 사람이 줄을 바꾼 경우(집기 0줄)
        await wipe(); const G = makeEnv({ db });
        await gift('1000000000000084'); G.orders['1000000000000084'] = { st: 'PAYED', place: 'NOT_YET', gift: 'RECEIVED' };
        const realQ = G.pool.query; let hit = 0;
        G.pool.query = async (q, p) => { if (/SET confirm_status = 'gift-confirming'/.test(q) && !hit++) await db.query(`UPDATE kakao_notify_log SET confirm_status='already' WHERE order_key='1000000000000084'`); return realQ(q, p); };
        await G.m.giftAutoConfirm(null);
        ok(hit === 1 && nConfirm(G) === 0 && (await row('1000000000000084')).confirm_status === 'already', '집기 직전에 다른 손이 줄을 바꿨으면 = 집기 0줄 → 누르지 않음');
    }

    console.log('⑧ 많은 줄 — 100건 묶음');
    {
        await wipe(); const E = makeEnv({ db });
        for (let i = 0; i < 130; i++) { const k = '10000000000010' + String(i).padStart(3, '0'); await gift(k); E.orders[k] = { st: 'PAYED', place: 'NOT_YET', gift: i < 35 ? 'RECEIVED' : 'WAIT_FOR_RECEIVING' }; }
        const r = await E.m.giftAutoConfirm(null);
        const q = E.calls.filter(c => c.path === 'query'), cf = E.calls.filter(c => c.path === 'confirm');
        ok(q.length === 2 && q[0].ids.length === 100 && q[1].ids.length === 30, '다시 읽기 = 100건씩 2번');
        ok(cf.length === 2 && cf[0].ids.length === 30 && cf[1].ids.length === 5 && r.confirmed === 35 && r.wait === 95, '발주확인 = 30건씩(네이버 상한) 2번 · 35 처리·95 대기', r);
        const cnt = (await db.query(`SELECT confirm_status, count(*)::int n FROM kakao_notify_log GROUP BY 1 ORDER BY 1`)).rows;
        ok(JSON.stringify(cnt) === JSON.stringify([{ confirm_status: 'confirmed', n: 35 }, { confirm_status: 'none', n: 95 }]), '줄 = confirmed 35 · none 95', cnt);
    }

    console.log('⑨ 점검 반영 — 요청 중 대기 · 한 묶음 거절 · 지운 줄');
    {
        await wipe(); const E = makeEnv({ db });
        await gift('1000000000000091'); await gift('1000000000000092');
        E.orders['1000000000000091'] = { st: 'PAYED', place: 'NOT_YET', gift: 'RECEIVED', claimType: 'CANCEL', claimStatus: 'CANCEL_REQUEST' };
        E.orders['1000000000000092'] = { st: 'PAYED', place: 'NOT_YET', gift: 'RECEIVED', claimType: 'CANCEL', claimStatus: 'CANCEL_REQUEST' };
        const r1 = await E.m.giftAutoConfirm(null);
        ok(r1.wait === 2 && r1.canceled === 0 && nConfirm(E) === 0 && (await row('1000000000000091')).confirm_status === 'none' && (await row('1000000000000092')).confirm_status === 'none', '취소 요청 중 2건 = 닫지 않고 누르지 않음(none 그대로)', r1);
        E.orders['1000000000000091'].claimStatus = 'CANCEL_REJECT';
        Object.assign(E.orders['1000000000000092'], { st: 'CANCELED', claimStatus: 'CANCEL_DONE' });
        const r2 = await E.m.giftAutoConfirm(null);
        const a = await row('1000000000000091'), b = await row('1000000000000092');
        ok(r2.confirmed === 1 && a.confirm_status === 'confirmed' && nConfirm(E) === 1 && E.calls[E.calls.length - 1].ids.join() === '1000000000000091', '다음 회차 — 취소가 거절돼 살아난 주문 = 발주확인 1번', r2);
        ok(r2.canceled === 1 && b.confirm_status === 'gift-canceled' && /CANCEL_DONE/.test(b.confirm_error), '다음 회차 — 취소가 끝난 주문 = 취소됨으로 닫힘', b);
        // 한 묶음 400 이어도 다른 묶음은 처리
        await wipe(); const F = makeEnv({ db });
        for (let i = 0; i < 120; i++) { const k = '10000000000020' + String(i).padStart(3, '0'); await gift(k); F.orders[k] = { st: 'PAYED', place: 'NOT_YET', gift: 'RECEIVED' }; }
        F.set({ queryThrow: ids => ids.length === 100 });   /* 첫 묶음(100건)만 통째 거절 */
        const rf = await F.m.giftAutoConfirm(null);
        const cnt = (await db.query(`SELECT confirm_status, count(*)::int n FROM kakao_notify_log GROUP BY 1 ORDER BY 1`)).rows;
        ok(rf.skipped === 100 && rf.confirmed === 20 && rf.err === '400' && JSON.stringify(cnt) === JSON.stringify([{ confirm_status: 'confirmed', n: 20 }, { confirm_status: 'none', n: 100 }]), '첫 묶음 400 = 그 100건만 건너뜀 · 둘째 묶음 20건은 발주확인', [rf, cnt]);
        const L = F.cfg.get('gift_auto_confirm_last').main;
        ok(L.skipped === 100 && L.err === '400' && L.confirmed === 20, '결과 줄 = skipped 100 · err 400 · confirmed 20', L);
        F.set({ queryThrow: false }); const rf2 = await F.m.giftAutoConfirm(null);
        ok(rf2.confirmed === 100 && rf2.skipped === 0, '다음 회차 = 건너뛴 100건 처리(줄이 그대로 남아 있었음)', rf2);
        // 읽은 뒤 닫기 전에 지워진 줄
        await wipe(); const G = makeEnv({ db });
        await gift('1000000000000095'); G.orders['1000000000000095'] = { st: 'PAYED', place: 'OK', gift: 'RECEIVED' };
        const realQ = G.pool.query; let hit = 0;
        G.pool.query = async (q, p) => { if (/SET confirm_status = \$3::text/.test(q) && !hit++) await db.query(`UPDATE kakao_notify_log SET deleted_at = NOW() WHERE order_key='1000000000000095'`); return realQ(q, p); };
        const rg = await G.m.giftAutoConfirm(null);
        ok(hit === 1 && rg.already === 0 && (await row('1000000000000095')).confirm_status === 'none', '닫기 직전에 지워진 줄 = 안 건드림(deleted_at IS NULL)', rg);
        ok(/AND confirm_status = \$2 AND deleted_at IS NULL/.test(SEC), '닫는 UPDATE 에 deleted_at IS NULL');
    }

    console.log('⑩ #1437 수집 함수 실행 — 선물 수락이 결제 직후 덮인 주문 · 직영몰 늦은 후보 · 받는 분에게 안 나감');
    {
        await db.query(`ALTER TABLE kakao_notify_log ADD COLUMN IF NOT EXISTS order_at TIMESTAMP`);
        await db.query(`CREATE TABLE IF NOT EXISTS bot_products (id SERIAL PRIMARY KEY, name TEXT, notify_message TEXT, reserve_ship_start DATE, deleted_at TIMESTAMP)`);
        await db.query(`CREATE TABLE IF NOT EXISTS agent_office_config (key TEXT PRIMARY KEY, value JSONB)`);
        const baseSrc = lf(execSync('git show d7c64a2:server.js', { cwd: ROOT, maxBuffer: 1 << 28 }).toString('utf8'));
        // 수집 함수 + 그 함수가 쓰는 실코드(번호 판정·재조회·발주확인·#1434 구간)를 떼어 가짜 판매처·가짜 발송으로 실행 — 지금 판·v5.9.915 판 같은 틀
        const mountC = (text, o) => {
            o = o || {};
            const W = { calls: [], sent: [], cfg: Object.assign({}, o.cfg || {}), changes: { main: [], biz: [] }, orders: {}, bizIds: new Map(), shipDay: !!o.shipDay };
            const pool = { query: (q, p) => db.query(q, p).then(r => ({ rows: r.rows, rowCount: r.affectedRows != null && !r.rows.length ? r.affectedRows : (r.rows.length || r.affectedRows || 0) })) };
            const fakeNaver = async (req) => {
                const ids = ((req.body && req.body.productOrderIds) || []).map(String);
                W.calls.push({ path: req.path.split('/').pop(), ids: ids.slice(), store: ids.length && ids.every(id => W.bizIds.has(id)) ? 'biz' : 'main' });
                if (req.path.endsWith('/query')) return { data: ids.filter(id => W.orders[id]).map(id => JSON.parse(JSON.stringify(W.orders[id]))) };
                if (req.path.endsWith('/confirm')) { for (const id of ids) if (W.orders[id]) W.orders[id].productOrder.placeOrderStatus = 'OK'; return { data: { successProductOrderInfos: ids.map(id => ({ productOrderId: id })), failProductOrderInfos: [] } }; }
                throw new Error('예상 밖 호출 ' + req.path);
            };
            const kakaoNotify = { switchOn: () => true, matchNotifyProduct: () => null, isReserveOrder: () => false, orderTemplate: () => ({ content: 't' }), buildMessage: () => '가짜 문면', cleanProductName: x => String(x),
                maskPhone: () => '010-****-0000', orderTplCode: () => 'T', sendAlimtalk: async a => { W.sent.push(String(a.receiver)); return { mode: 'real', status: 'sent' }; } };
            const E = { bizIds: () => W.bizIds };
            const body = `
                let _naverBizIds = null;
                async function naverBizIdsMap() { _naverBizIds = E.bizIds(); return _naverBizIds; }
                async function naverBizRemember(ids) { for (const id of ids) if (id) E.bizIds().set(String(id), 'd'); return 0; }
                ${cut(text, 'function isUsableTel(tel) {', '// 지시 #219 (대표 확정): 알림톡 불가 번호 판정')}
                ${cut(text, 'function manualSendCancelWhy(kind, x) {', '\nasync function manualSendMarkCanceled')}
                ${cut(text, 'const naverConfirmIsAlready = ', '\n// ── 지시 #68 C4')}
                ${cut(text, '// ===== #1434 선물하기 자동 발주확인 — 시작', '\n// ── 지시 #76: 발송 안내(LMS) 자동 감지기')}
                return { run: collectKakaoNotifyStore };`;
            const names = ['pool', 'naverCfgGet', 'naverCfgSet', 'kakaoNotify', 'naverCallWithRetry', 'naverFetchChanges', 'naverKstIso', 'confirmNeedSecond', 'confirmNeedHold', 'experienceProductIds', 'isExperienceOrder',
                'loadShippingHolidayInfo', 'shippingSchedule', 'memoShipLineSafe', 'isBadTel', 'nlogWhoSave', 'kakaoBrokenWhy', 'kakaoBrokenAlert', 'notifyTelegram', 'E', 'setTimeout', 'console'];
            const realTimeout = setTimeout;
            const m = new Function(...names, body)(pool, async k => (k in W.cfg) ? JSON.parse(JSON.stringify(W.cfg[k])) : null, async (k, v) => { W.cfg[k] = JSON.parse(JSON.stringify(v)); }, kakaoNotify, fakeNaver,
                async (a, b, store) => JSON.parse(JSON.stringify(W.changes[store === 'biz' ? 'biz' : 'main'])), ms => new Date(ms).toISOString(), async () => 0, async () => { }, async () => [], () => false,
                async () => ({ set: new Set(), reasons: new Map(), arriveOff: new Set() }), { isShipDay: () => W.shipDay, computeShipping: () => ({ text: '발송 안내' }) }, () => null, () => false, async () => { }, () => null, async () => 'x',
                () => { throw new Error('텔레그램을 부르면 안 됨'); }, E, fn => realTimeout(fn, 0), { log() { }, error() { } });
            return { W, run: (store, ctx) => m.run(store, ctx) };
        };
        const NOWMS = Date.now(), iso = ms => new Date(ms).toISOString();
        const mk = (id, o) => { o = o || {}; const po = { productOrderId: id, productOrderStatus: o.st || 'PAYED', placeOrderStatus: o.place || 'NOT_YET', productName: '가짜 상품', productOption: '가짜 옵션' };
            if (o.gift) po.giftReceivingStatus = o.gift; if (o.saTel !== null) po.shippingAddress = { name: '받는분', tel1: o.saTel === undefined ? '010-5555-6666' : o.saTel, tel2: '' };
            return { productOrder: po, order: { orderId: 'O' + id, ordererName: o.gift ? '김**' : '주문자', ordererTel: o.tel === undefined ? '010-1234-5678' : o.tel, paymentDate: iso(o.pay || NOWMS - 5 * 60000) } }; };
        const MASK = '010-1***-2***';   // 실측 꼴(12/12 워커1): 수락 뒤에도 구매자 번호 가림(숫자 5자리) · 받는 분 번호는 보임(11자리)
        const rowsAll = async () => (await db.query(`SELECT order_key, mode, status, confirm_status, receiver_masked FROM kakao_notify_log ORDER BY order_key`)).rows;
        const both = async (setup, store, o) => { const out = {}; for (const [k, text] of [['old', baseSrc], ['now', src]]) { await wipe(); const M = mountC(text, o); await setup(M.W); const ret = await M.run(store || null, store === 'biz' ? { mainIds: new Set() } : {}); out[k] = { ret, rows: await rowsAll(), calls: M.W.calls, sent: M.W.sent, W: M.W }; } return out; };
        const J = x => JSON.stringify(x);

        // a. 결제 직후 수락 — 마지막 변경 종류가 GIFT_RECEIVED 로 덮인 스토어 주문
        const A = await both(async W => { W.changes.main = [{ productOrderId: '3000000000000001', lastChangedType: 'GIFT_RECEIVED' }]; W.orders['3000000000000001'] = mk('3000000000000001', { gift: 'RECEIVED', tel: MASK }); });
        ok(A.old.rows.length === 0 && !A.old.calls.some(c => c.path === 'confirm'), '종전(v5.9.915) = 이력 줄 0 · 발주확인 0(빠지던 까닭 재현)', A.old.rows);
        ok(J(A.now.rows) === J([{ order_key: '3000000000000001', mode: 'skip', status: 'gift-masked', confirm_status: 'confirmed', receiver_masked: 'gift-masked' }]), '지금 = 선물하기 줄이 생기고 같은 회차에 발주확인(confirmed)', A.now.rows);
        ok(A.now.calls.filter(c => c.path === 'confirm').length === 1 && A.now.calls.find(c => c.path === 'confirm').ids.join() === '3000000000000001' && A.now.sent.length === 0, '발주확인 1번만 · 알림톡 0통(구매자 번호 가림 · 받는 분 번호가 보여도 안 나감 = 실측 꼴)', [A.now.calls, A.now.sent]);
        { const M = mountC(src); M.W.changes.main = [{ productOrderId: '3000000000000001', lastChangedType: 'GIFT_RECEIVED' }]; M.W.orders['3000000000000001'] = mk('3000000000000001', { gift: 'RECEIVED', tel: MASK, place: 'OK' });
          const before = J(await rowsAll()); await M.run(null, {}); await M.run(null, {});
          ok(J(await rowsAll()) === before && !M.W.calls.some(c => c.path === 'confirm') && !M.W.calls.some(c => c.path === 'query'), '이미 줄이 있는 주문의 GIFT_RECEIVED = 무접촉(다시 읽기·발주확인 0 · 두 회차)', M.W.calls); }
        // b. 수락 전 주문이 GIFT_RECEIVED 아닌 PAYED 로 온 평소 꼴 = 종전과 같음
        const B = await both(async W => { W.changes.main = [{ productOrderId: '3000000000000002', lastChangedType: 'PAYED' }]; W.orders['3000000000000002'] = mk('3000000000000002', { gift: 'WAIT_FOR_RECEIVING', tel: MASK, saTel: null }); });
        ok(J(B.now.rows) === J(B.old.rows) && B.now.rows[0].status === 'gift-masked' && B.now.rows[0].confirm_status === 'none' && B.now.sent.length === 0 && !B.now.calls.some(c => c.path === 'confirm'), '평소 선물하기(수락 전 · PAYED) = 줄·기록 종전과 같음 · 누름 0', [B.now.rows, B.now.calls]);
        ok(B.now.calls.length === B.old.calls.length + 1 && B.now.calls[B.now.calls.length - 1].path === 'query', '새 선물하기 줄이 생긴 회차만 끝에서 한 번 더 봄(읽기 1번 더 · 수락 전이라 안 누름)', [B.old.calls, B.now.calls]);
        // c. 창 밖 옛 주문
        const C = await both(async W => { W.changes.main = [{ productOrderId: '3000000000000003', lastChangedType: 'GIFT_RECEIVED' }]; W.orders['3000000000000003'] = mk('3000000000000003', { gift: 'RECEIVED', tel: MASK, pay: NOWMS - 3 * 3600000 }); });
        ok(C.now.rows.length === 0 && !C.now.calls.some(c => c.path === 'confirm') && C.now.sent.length === 0, '조회 창 밖(3시간 전 결제) GIFT_RECEIVED = 줄 0 · 발주확인 0(옛 주문이 한꺼번에 안 나감 = #1269 와 같은 창)', C.now.rows);
        // d. 구매자 번호 빈칸인 선물 주문 = 받는 분에게 안 나감
        const D = await both(async W => { W.changes.main = [{ productOrderId: '3000000000000004', lastChangedType: 'PAYED' }]; W.orders['3000000000000004'] = mk('3000000000000004', { gift: 'RECEIVED', tel: '' }); });
        ok(J(D.old.sent) === J(['010-5555-6666']), '종전 = 구매자 번호가 빈 선물 주문은 받는 분 번호로 주문 안내가 나갔음(막을 까닭 재현)', D.old.sent);
        ok(D.now.sent.length === 0 && D.now.rows[0].status === 'gift-masked' && D.now.rows[0].confirm_status === 'confirmed' && D.now.calls.filter(c => c.path === 'query').length === 2, '지금 = 받는 분에게 0통 · 선물하기 줄 · 재조회 없이(읽기 = 상세 1 + 끝 1) · 수락됐으니 발주확인', [D.now.sent, D.now.rows, D.now.calls]);
        // e. 구매자 번호가 쓸 수 있는 선물 주문 = 구매자에게 종전 길
        const Eb = await both(async W => { W.changes.main = [{ productOrderId: '3000000000000005', lastChangedType: 'PAYED' }]; W.orders['3000000000000005'] = mk('3000000000000005', { gift: 'WAIT_FOR_RECEIVING', tel: '010-7777-8888' }); });
        ok(J(Eb.now.sent) === J(['010-7777-8888']) && J(Eb.now.rows) === J(Eb.old.rows) && J(Eb.now.calls) === J(Eb.old.calls), '구매자 번호가 보이는 선물 주문 = 구매자에게만 · 기록·호출 종전과 같음', [Eb.now.sent, Eb.now.rows]);
        // f. 일반 주문만인 회차 = 호출·기록·발송 종전과 같음(스토어)
        const F = await both(async W => { W.changes.main = [{ productOrderId: '3000000000000011', lastChangedType: 'PAYED' }, { productOrderId: '3000000000000012', lastChangedType: 'PAYED' }, { productOrderId: '3000000000000013', lastChangedType: 'DELIVERY_ADDRESS_CHANGED' },
            { productOrderId: '3000000000000014', lastChangedType: 'HOPE_DELIVERY_INFO_CHANGED' }, { productOrderId: '3000000000000015', lastChangedType: 'DISPATCHED' }, { productOrderId: '3000000000000016', lastChangedType: 'PAYED' }, { productOrderId: '3000000000000017', lastChangedType: 'PAYED' }];
            for (const id of ['3000000000000011', '3000000000000012', '3000000000000013', '3000000000000015']) W.orders[id] = mk(id);
            W.orders['3000000000000014'] = mk('3000000000000014', { place: 'OK' }); W.orders['3000000000000016'] = mk('3000000000000016', { st: 'CANCELED' }); W.orders['3000000000000017'] = mk('3000000000000017', { tel: '', saTel: '' }); });
        ok(J(F.now.calls) === J(F.old.calls) && J(F.now.rows) === J(F.old.rows) && J(F.now.sent) === J(F.old.sent) && F.now.ret === F.old.ret, '일반 주문만인 회차(결제 3·주소 변경·희망일(손 발주확인)·취소·번호 없음) = 판매처 호출 목록·이력 줄·발송·결과 글이 v5.9.915 와 같음', [F.old.calls, F.now.calls]);
        ok(F.now.rows.length === 6 && F.now.sent.length === 4 && F.now.rows.find(r => r.order_key === '3000000000000014').confirm_status === 'already' && F.now.rows.find(r => r.order_key === '3000000000000017').status === 'no-tel', '그 회차 내용 = 발송 4 · 손 발주확인 주문은 안내만(already) · 번호 없는 일반 주문은 no-tel 그대로(선물하기 줄로 안 바뀜)', F.now.rows);
        // g. 직영몰 갈래 — 주소 변경·희망일(손 발주확인)·선물 수락
        const G = await both(async W => { W.changes.biz = [{ productOrderId: '4000000000000001', lastChangedType: 'DELIVERY_ADDRESS_CHANGED' }, { productOrderId: '4000000000000002', lastChangedType: 'HOPE_DELIVERY_INFO_CHANGED' }, { productOrderId: '4000000000000003', lastChangedType: 'GIFT_RECEIVED' }, { productOrderId: '4000000000000004', lastChangedType: 'PAYED' }];
            W.orders['4000000000000001'] = mk('4000000000000001'); W.orders['4000000000000002'] = mk('4000000000000002', { place: 'OK' }); W.orders['4000000000000003'] = mk('4000000000000003', { gift: 'RECEIVED', tel: MASK }); W.orders['4000000000000004'] = mk('4000000000000004'); }, 'biz');
        ok(J(G.old.rows.map(r => r.order_key)) === J(['4000000000000004']), '종전 직영몰 = PAYED 로 온 주문만 집음(주소 변경·희망일·선물 수락은 빠졌음)', G.old.rows);
        const gr = k => G.now.rows.find(r => r.order_key === k) || {};
        ok(G.now.rows.length === 4 && gr('4000000000000001').status === 'sent' && gr('4000000000000001').confirm_status === 'confirmed' && gr('4000000000000002').status === 'sent' && gr('4000000000000002').confirm_status === 'already' && gr('4000000000000003').status === 'gift-masked' && gr('4000000000000003').confirm_status === 'confirmed' && gr('4000000000000004').confirm_status === 'confirmed',
            '지금 직영몰 = 주소 변경 주문 안내+발주확인 · 희망일(손 발주확인됨) 안내만 · 선물 수락 선물하기 줄+발주확인 · PAYED 종전', G.now.rows);
        ok(G.now.sent.length === 3 && G.now.calls.every(c => c.store === 'biz') && G.now.calls.filter(c => c.path === 'confirm').every(c => !c.ids.includes('4000000000000002')), '직영몰 호출은 전부 직영몰 번호 묶음(등록부) · 손 발주확인 주문은 안 누름 · 알림 3통(선물 0)', G.now.calls);
        // 같은 주문 꼴을 스토어 갈래로 = 직영몰과 같은 판정
        const G2 = await both(async W => { W.changes.main = [{ productOrderId: '4000000000000001', lastChangedType: 'DELIVERY_ADDRESS_CHANGED' }, { productOrderId: '4000000000000002', lastChangedType: 'HOPE_DELIVERY_INFO_CHANGED' }, { productOrderId: '4000000000000003', lastChangedType: 'GIFT_RECEIVED' }, { productOrderId: '4000000000000004', lastChangedType: 'PAYED' }];
            W.orders['4000000000000001'] = mk('4000000000000001'); W.orders['4000000000000002'] = mk('4000000000000002', { place: 'OK' }); W.orders['4000000000000003'] = mk('4000000000000003', { gift: 'RECEIVED', tel: MASK }); W.orders['4000000000000004'] = mk('4000000000000004'); });
        ok(J(G2.now.rows) === J(G.now.rows) && J(G2.now.sent) === J(G.now.sent), '같은 주문 꼴 = 스토어 갈래와 직영몰 갈래의 이력 줄·발송이 같음');
        // h. 다시 집기(pick) — 직영몰 번호가 등록부에 있으면 직영몰 열쇠 묶음으로(스토어 갈래에서 한 번 · 종전과 같음)
        const H = await both(async W => { W.cfg.kakao_notify_pick_request = { order_keys: ['4000000000000009'] }; W.bizIds.set('4000000000000009', 'd'); W.orders['4000000000000009'] = mk('4000000000000009', { pay: NOWMS - 5 * 3600000 }); });
        ok(J(H.now.rows) === J(H.old.rows) && J(H.now.calls) === J(H.old.calls) && H.now.rows[0] && H.now.rows[0].confirm_status === 'confirmed' && H.now.calls.every(c => c.store === 'biz') && H.now.W.cfg.kakao_notify_pick_result, '다시 집기 = 직영몰 번호도 안내+발주확인(직영몰 묶음) · 종전과 같음', [H.now.rows, H.now.calls]);
        // i. 8시대(출고일) — 선물 주문은 보류 없이 선물하기 줄 · 일반 주문은 보류 그대로
        { const k = new Date(NOWMS + 9 * 3600000); let p8 = Date.UTC(k.getUTCFullYear(), k.getUTCMonth(), k.getUTCDate(), 8, 0, 30) - 9 * 3600000; if (p8 > NOWMS - 60000) p8 = p8 - 86400000 + 59 * 60000;
          const I = await both(async W => { W.cfg.kakao_notify_checkpoint = iso(NOWMS - 22.4 * 3600000); W.changes.main = [{ productOrderId: '3000000000000021', lastChangedType: 'PAYED' }, { productOrderId: '3000000000000022', lastChangedType: 'PAYED' }, { productOrderId: '3000000000000023', lastChangedType: 'PAYED' }];
              W.orders['3000000000000021'] = mk('3000000000000021', { pay: p8 }); W.orders['3000000000000022'] = mk('3000000000000022', { pay: p8, gift: 'RECEIVED', tel: '' }); W.orders['3000000000000023'] = mk('3000000000000023', { pay: p8, gift: 'WAIT_FOR_RECEIVING', tel: MASK, saTel: null }); }, null, { shipDay: true });
          const ir = (S, id) => S.rows.find(r => r.order_key === id) || {};
          ok(ir(I.now, '3000000000000021').status === 'hold-0809' && J(ir(I.now, '3000000000000021')) === J(ir(I.old, '3000000000000021')) && J(ir(I.now, '3000000000000023')) === J(ir(I.old, '3000000000000023')) && ir(I.now, '3000000000000023').status === 'gift-masked', '8시대 일반 주문 = 보류 그대로 · 평소 선물하기 = 종전과 같음', I.now.rows);
          ok(ir(I.old, '3000000000000022').status === 'hold-0809' && ir(I.now, '3000000000000022').status === 'gift-masked' && ir(I.now, '3000000000000022').confirm_status === 'confirmed' && I.now.sent.length === 0, '8시대 구매자 번호 빈 선물 주문 = 종전엔 보류(누르면 받는 분 번호 쪽) → 지금 선물하기 줄 · 알림 0 · 수락됐으니 발주확인', [ir(I.old, '3000000000000022'), ir(I.now, '3000000000000022')]); }
        // j. 끔 설정이면 끝에서 한 번 더 부르는 것도 아무것도 안 함
        { await wipe(); const M = mountC(src, { cfg: { gift_auto_confirm: { enabled: false } } }); M.W.changes.main = [{ productOrderId: '3000000000000031', lastChangedType: 'GIFT_RECEIVED' }]; M.W.orders['3000000000000031'] = mk('3000000000000031', { gift: 'RECEIVED', tel: MASK }); await M.run(null, {});
          const r = await rowsAll(); ok(r.length === 1 && r[0].status === 'gift-masked' && r[0].confirm_status === 'none' && !M.W.calls.some(c => c.path === 'confirm'), '자동 발주확인을 끈 설정 = 줄만 생기고 누르지 않음', r); }
        await wipe();
    }

    console.log(`결과 ${pass}/${pass + fail}${fail ? ' — 실패 ' + fail : ' — 전부 통과'}`);
    process.exit(fail ? 1 : 0);
})().catch(e => { console.error('검증 중단:', e); process.exit(1); });
