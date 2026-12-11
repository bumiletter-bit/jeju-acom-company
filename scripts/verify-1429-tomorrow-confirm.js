// #1429 검증 — 08~09 보류 건 [수기 발송] 「내일 발송」 = 발주확인까지(네이버 스토어·직영몰 · 쿠팡) · 「오늘 발송」·자사몰 = 종전 그대로
//   🔴 실DB·실서버·네이버·쿠팡·카페24·알리고 0 · DB = 이 PC 메모리 PGlite · 가짜 주문·번호만 · 서버 기동 0
//   server.js 의 실코드(manualSendConfirm + POST …/manual-send 처리기)를 떼어 가짜 호출로 돌림 · HEAD 판 처리기와 응답·기록 대조
//   실행: PGLITE_DIR=<@electric-sql/pglite 가 깔린 폴더> node scripts/verify-1429-tomorrow-confirm.js   (안 주면 ~/.akkome/pglite)
'use strict';
const fs = require('fs'), path = require('path'), os = require('os'), { execSync } = require('child_process');
const ROOT = path.join(__dirname, '..');
const PGDIR = process.env.PGLITE_DIR || path.join(os.homedir(), '.akkome', 'pglite');
if (!fs.existsSync(path.join(PGDIR, 'node_modules', '@electric-sql', 'pglite'))) { console.log('PGLITE_DIR 필요 — ' + PGDIR); process.exit(2); }
const { PGlite } = require(path.join(PGDIR, 'node_modules', '@electric-sql', 'pglite'));
let pass = 0, fail = 0; const ok = (c, m, d) => { c ? pass++ : fail++; console.log((c ? '  ✅ ' : '  ❌ ') + m + (c || d == null ? '' : ' — ' + JSON.stringify(d).slice(0, 500))); };
const J = x => JSON.stringify(x);
const svNow = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8').replace(/\r\n/g, '\n');
const svHead = execSync('git show 1edb1a7:server.js', { cwd: ROOT, maxBuffer: 64 * 1024 * 1024 }).toString('utf8').replace(/\r\n/g, '\n');
const ROUTE = "app.post('/api/agent-office/kakao-notify-logs/:id/manual-send',";

(async () => {
    const db = new PGlite();
    const pre = await db.query(`SELECT count(*)::int n FROM information_schema.tables WHERE table_name IN ('kakao_notify_log','bot_products')`);
    if (pre.rows[0].n !== 0) throw new Error('빈 메모리 DB 가 아니에요 — 멈춤');
    await db.exec(`
      CREATE TABLE kakao_notify_log (id SERIAL PRIMARY KEY, order_key VARCHAR(50) UNIQUE, product_name TEXT, receiver_masked VARCHAR(20), message TEXT, mode VARCHAR(20), status VARCHAR(30), error TEXT,
        confirm_status VARCHAR(20), confirm_error TEXT, confirmed_at TIMESTAMP, created_at TIMESTAMP DEFAULT NOW(), deleted_at TIMESTAMP);
      CREATE TABLE bot_products (id SERIAL PRIMARY KEY, name TEXT, notify_message TEXT, shipping_guide TEXT, reserve_ship_start DATE, deleted_at TIMESTAMP);`);
    const BIZMAP = new Map([['2026121188880002', '2026-12-11']]);
    const S = {};   // 시험마다 바꾸는 가짜 상태
    const reset = () => Object.assign(S, { send: { mode: 'real', status: 'sent', error: null }, switchOn: true, live: true, nvCalls: [], cpCalls: [], nvResult: null, cpResult: null, sendSide: null, sends: 0,
        sheets: { ACCEPT: [], INSTRUCT: [], DEPARTURE: [] }, fetches: [], po: null, c24Items: null, bizFail: false });
    const pool = { query: async (sql, params) => { const r = await db.query(sql, params || []); return { rows: r.rows || [], rowCount: r.affectedRows != null && !(r.rows || []).length ? r.affectedRows : (r.rows || []).length }; } };
    const deps = () => ({
        pool,
        kakaoNotify: { matchNotifyProductLoose: () => null, matchNotifyProduct: () => null, isReserveOrder: () => false, orderTemplate: () => ({ content: 'x', button: null }), buildMessage: v => 'MSG ' + v['발송안내'],
            cleanProductName: s => String(s), orderTplCode: () => 'T', maskPhone: t => { const d = String(t || '').replace(/\D/g, ''); return d.length < 7 ? (d ? '***' : '') : d.slice(0, 3) + '****' + d.slice(-4); },
            switchOn: () => S.switchOn,
            sendAlimtalk: async () => { S.sends++; if (S.sendSide) await S.sendSide(); return { ...S.send }; }, sendLms: async () => { S.sends++; if (S.sendSide) await S.sendSide(); return { ...S.send }; } },
        shippingSchedule: { computeShipping: (t, a, b, o) => ({ text: 'ship-' + o.forceDay }) },
        cafe24: { apiGet: async (p, q) => ({ orders: [{ order_id: q.order_id, buyer: { name: '자사손님', cellphone: '010-2222-3333' }, items: S.c24Items || [{ order_status: 'N20', product_name: '감귤', option_value: '옵션=3kg' }] }] }) },
        coupangFetchSheets: async (d, st) => { S.fetches.push(st); return S.sheets[st] || []; },
        coupangRecvTel: s => String((s.orderer && s.orderer.safeNumber) || ''),
        notifyChannelLive: async () => S.live, loadShippingHolidayInfo: async () => ({ set: new Set(), reasons: {}, arriveOff: new Set() }), buildShipLineFor: () => 'reserve', c24OptClean: v => String(v || '').replace(/^[^=]{0,20}=\s*/, '').trim(),
        naverCallWithRetry: async (rq) => ({ data: { data: [{ productOrder: { productOrderId: rq.body.productOrderIds[0], productName: '타이벡감귤', productOption: '3kg', ...(S.po || {}) }, order: { ordererName: '네이버손님', ordererTel: '010-1111-5552' } }] } }),
        naverConfirmOrders: async (ids) => { S.nvCalls.push(ids.slice()); if (S.nvResult instanceof Error) throw S.nvResult; return S.nvResult || { success: ids.slice(), fail: [] }; },
        coupangConfirmSheets: async (boxes) => { S.cpCalls.push(boxes.slice()); if (S.cpResult instanceof Error) throw S.cpResult; return S.cpResult || { success: boxes.map(String), fail: [] }; },
        _naverBizIds: BIZMAP, naverBizIdsMap: async () => { if (S.bizFail) return new Map(); return BIZMAP; },
        naverConfirmIsAlready: f => !!f && (f.code === '105306' || f.code === '104443' || /이미\s*발주\s*확인/.test(String(f.message || ''))),
        handleAdminErr: (res, e) => res.status(e.status || 500).json({ error: String(e.message || e) }), authMiddleware: null,
    });
    const build = (sv, withHelper) => {
        const a = sv.indexOf(ROUTE), b = sv.indexOf('\napp.', a + 10); if (a < 0 || b < 0) throw new Error('처리기를 못 찾음');
        let helper = '';
        if (withHelper) { const h = sv.indexOf('// #1429(대표 12/11) 08~09 보류 건'); if (h < 0 || h > a) throw new Error('manualSendConfirm 을 못 찾음'); helper = sv.slice(h, a); }
        const d = deps(), names = Object.keys(d);
        return new Function(...names, 'let H; const app = { post: (p, mw, fn) => { H = fn; } };\n' + helper + sv.slice(a, b) + '\nreturn H;')(...names.map(n => d[n]));
    };
    const HN = build(svNow, true), HH = build(svHead, false);
    const NV = '2026121188880001', BIZ = '2026121188880002', CP = 'cp:7700001', C24 = 'c24:20261211-0000007';
    const seed = async (key, cs) => { await db.query(`DELETE FROM kakao_notify_log`); await db.query(`INSERT INTO kakao_notify_log (id, order_key, product_name, receiver_masked, mode, status, confirm_status) VALUES (1,$1,'p','010****0000','hold','hold-0809',$2)`, [key, cs]); };
    const rowOf = async () => { const r = (await db.query(`SELECT order_key, message, mode, status, error, receiver_masked, confirm_status, confirm_error, (confirmed_at IS NOT NULL) AS has_at FROM kakao_notify_log WHERE id=1`)).rows[0]; return r; };
    const call = async (H, day, id) => { let code = 200, body = null; const res = { status(c) { code = c; return this; }, json(b) { body = b; return this; } }; await H({ params: { id: String(id || 1) }, body: { day }, user: { id: 1 } }, res); return { code, body }; };
    const cpSheets = () => { S.sheets.ACCEPT = [{ orderId: 7700001, shipmentBoxId: 501, orderer: { name: '쿠팡손님', safeNumber: '0502-111-2222' }, orderItems: [{ vendorItemName: '감귤 3kg' }] }, { orderId: 7700001, shipmentBoxId: 502, orderer: { name: '쿠팡손님', safeNumber: '0502-111-2222' }, orderItems: [{ vendorItemName: '감귤 5kg' }] }, { orderId: 7799999, shipmentBoxId: 900, orderer: { safeNumber: '0502-9-9' }, orderItems: [{}] }];
        S.sheets.INSTRUCT = [{ orderId: 7700001, shipmentBoxId: 503, orderer: { name: '쿠팡손님', safeNumber: '0502-111-2222' }, orderItems: [{ vendorItemName: '감귤 10kg' }] }]; };

    console.log('① 내일 발송 = 발주확인까지');
    for (const [nm, key, msg] of [['스토어', NV, '알림톡 발송 완료 · 발주확인도 처리했어요(스토어 · 배송준비로 넘어감)'], ['직영몰(번호 등록부로 갈리는 같은 함수)', BIZ, '알림톡 발송 완료 · 발주확인도 처리했어요(직영몰 · 배송준비로 넘어감)']]) {
        reset(); await seed(key, 'manual-needed');
        const r = await call(HN, 'tomorrow'), row = await rowOf();
        ok(r.code === 200 && J(S.nvCalls) === J([[key]]) && S.cpCalls.length === 0 && row.status === 'sent' && row.confirm_status === 'confirmed' && row.has_at === true && row.confirm_error == null && r.body.message === msg && r.body.confirm === 'confirmed' && r.body.result === 'sent' && row.message === 'MSG ship-tomorrow',
            `네이버 ${nm}: 알림 1통 → 발주확인 1번(그 주문만) → confirmed + 시각 · 안내 문구는 내일 발송`, { r, row, nv: S.nvCalls });
    }
    reset(); cpSheets(); await seed(CP, 'none');
    let r = await call(HN, 'tomorrow'), row = await rowOf();
    ok(r.code === 200 && J(S.cpCalls) === J([['501', '502']]) && S.nvCalls.length === 0 && row.status === 'sent' && row.confirm_status === 'confirmed' && row.has_at && r.body.message === '문자(LMS) 발송 완료 · 발주확인도 처리했어요(쿠팡 · 상품준비중으로 넘어감)' && J(S.fetches) === J(['ACCEPT', 'INSTRUCT', 'DEPARTURE']),
        '쿠팡: 그 주문의 결제완료 박스 2개만(상품준비중 박스·다른 주문 박스 제외) · 주문서 조회 3번·순서 종전과 같음', { r, row, cp: S.cpCalls, f: S.fetches });
    reset(); cpSheets(); S.sheets.ACCEPT = S.sheets.ACCEPT.filter(x => x.orderId !== 7700001); await seed(CP, 'none');
    r = await call(HN, 'tomorrow'); row = await rowOf();
    ok(S.cpCalls.length === 0 && row.status === 'sent' && row.confirm_status === 'already' && r.body.confirm === 'already' && r.body.message === '문자(LMS) 발송 완료 · 발주확인은 이미 돼 있는 주문이에요', '쿠팡: 결제완료 박스 없음(이미 상품준비중) = 호출 0 · already', { r, row });
    reset(); await seed(C24, 'none');
    r = await call(HN, 'tomorrow'); row = await rowOf();
    reset(); await seed(C24, 'none'); const rh = await call(HH, 'tomorrow'), rowh = await rowOf();
    ok(S.nvCalls.length === 0 && S.cpCalls.length === 0 && J(r) === J(rh) && J(row) === J(rowh) && row.confirm_status === 'none' && !('confirm' in r.body), '자사몰: 내일이어도 발주확인 0 · 응답·기록 = HEAD 와 같음', { r, rh, row });

    console.log('② 오늘 발송 = 전부 종전 그대로(HEAD 와 응답·기록 같음 · 발주확인 호출 0)');
    for (const [nm, key, cs] of [['스토어', NV, 'manual-needed'], ['직영몰', BIZ, 'manual-needed'], ['쿠팡', CP, 'none'], ['자사몰', C24, 'none']]) {
        reset(); cpSheets(); await seed(key, cs); const a = await call(HN, 'today'), ra = await rowOf(), calls = S.nvCalls.length + S.cpCalls.length;
        reset(); cpSheets(); await seed(key, cs); const h = await call(HH, 'today'), rb = await rowOf();
        ok(calls === 0 && J(a) === J(h) && J(ra) === J(rb) && ra.message === 'MSG ship-today' && ra.confirm_status === cs, `${nm}: 오늘`, { a, h, ra, rb });
    }

    console.log('③ 알림이 안 나갔으면 발주확인 0(HEAD 와 같음)');
    for (const [nm, key, cs, mut] of [['네이버 알림 실패', NV, 'manual-needed', () => { S.send = { mode: 'real', status: 'failed', error: 'x' }; }], ['네이버 dry-run(스위치 꺼짐)', NV, 'manual-needed', () => { S.send = { mode: 'dry-run', status: 'dry-run', error: null }; }],
        ['쿠팡 문자 실패', CP, 'none', () => { S.send = { mode: 'real', status: 'failed', error: 'x' }; }], ['쿠팡 채널 dry(실발송 전환 전)', CP, 'none', () => { S.live = false; }]]) {
        reset(); cpSheets(); mut(); await seed(key, cs); const a = await call(HN, 'tomorrow'), ra = await rowOf(), calls = S.nvCalls.length + S.cpCalls.length;
        reset(); cpSheets(); mut(); await seed(key, cs); const h = await call(HH, 'tomorrow'), rb = await rowOf();
        ok(calls === 0 && J(a) === J(h) && J(ra) === J(rb) && ra.confirm_status === cs, `${nm}: 내일이어도 호출 0`, { a, ra });
    }
    reset(); S.switchOn = false; await seed(NV, 'manual-needed'); r = await call(HN, 'tomorrow'); row = await rowOf();
    ok(S.nvCalls.length === 0 && row.confirm_status === 'manual-needed' && !('confirm' in r.body), '네이버: 스위치가 꺼져 있으면 발주확인 0(자동 길과 같은 막이)', { r, row });

    console.log('④ 발주확인 실패 = 알림은 나간 채 failed');
    reset(); S.nvResult = { success: [], fail: [{ id: NV, code: '104105', message: '발주확인 불가능 주문상태' }] }; await seed(NV, 'manual-needed'); r = await call(HN, 'tomorrow'); row = await rowOf();
    ok(r.code === 200 && row.status === 'sent' && row.confirm_status === 'failed' && /104105 발주확인 불가능/.test(row.confirm_error) && !row.has_at && r.body.confirm === 'failed' && r.body.message === '알림톡 발송 완료 · 알림은 나갔지만 발주확인은 안 됐어요 — 스마트스토어센터(직영몰이면 직영몰 센터)에서 직접 눌러 주세요' && r.body.result === 'sent', '네이버 거절(취소 등): failed + 사유 · 응답에 「센터에서 직접」', { r, row });
    reset(); S.nvResult = { success: [], fail: [{ id: NV, code: '105306', message: '이미 발주확인' }] }; await seed(NV, 'manual-needed'); r = await call(HN, 'tomorrow'); row = await rowOf();
    ok(row.confirm_status === 'already' && r.body.confirm === 'already' && r.body.message === '알림톡 발송 완료 · 발주확인은 이미 돼 있는 주문이에요', '네이버 이미 발주확인 = already(자동 길과 같은 판정)', { r, row });
    reset(); S.nvResult = new Error('relay 504'); await seed(NV, 'manual-needed'); r = await call(HN, 'tomorrow'); row = await rowOf();
    ok(r.code === 200 && row.status === 'sent' && row.confirm_status === 'failed' && /relay 504/.test(row.confirm_error), '네이버 호출 오류: 예외를 밖으로 안 냄 · failed', { r, row });
    reset(); S.nvResult = { success: [], fail: [] }; await seed(NV, 'manual-needed'); r = await call(HN, 'tomorrow'); row = await rowOf();
    ok(row.confirm_status === 'failed' && /응답에 처리 결과 없음/.test(row.confirm_error), '네이버 응답에 결과 없음 = 성공으로 치지 않음(failed)', { row });
    reset(); cpSheets(); S.cpResult = { success: ['501'], fail: [{ id: '502', code: '400', message: '부분취소 진행' }] }; await seed(CP, 'none'); r = await call(HN, 'tomorrow'); row = await rowOf();
    ok(row.status === 'sent' && row.confirm_status === 'failed' && /부분취소/.test(row.confirm_error) && r.body.confirm === 'failed' && r.body.message === '문자(LMS) 발송 완료 · 알림은 나갔지만 발주확인은 안 됐어요 — 쿠팡 윙에서 직접 눌러 주세요', '쿠팡 박스 하나라도 실패 = failed', { r, row });
    reset(); cpSheets(); S.cpResult = new Error('coupang 500'); await seed(CP, 'none'); r = await call(HN, 'tomorrow'); row = await rowOf();
    ok(r.code === 200 && row.confirm_status === 'failed', '쿠팡 호출 오류 = failed · 응답 200', { r, row });

    reset(); S.bizFail = true; await seed(NV, 'manual-needed'); r = await call(HN, 'tomorrow');
    ok(r.body.message === '알림톡 발송 완료 · 발주확인도 처리했어요(배송준비로 넘어감)' && r.body.confirm === 'confirmed', '직영몰 등록부를 못 읽으면 판매처 이름 없이', r);
    console.log('⑤ 멱등');
    reset(); await seed(NV, 'manual-needed'); await db.query(`UPDATE kakao_notify_log SET status='sent' WHERE id=1`); r = await call(HN, 'tomorrow');
    ok(r.code === 409 && S.sends === 0 && S.nvCalls.length === 0, '이미 처리된 줄 = 409 · 발송·발주확인 0', r);
    reset(); await seed(NV, 'manual-needed'); S.sendSide = async () => { await db.query(`UPDATE kakao_notify_log SET status='sent', confirm_status='confirmed' WHERE id=1`); }; r = await call(HN, 'tomorrow'); row = await rowOf();
    ok(S.nvCalls.length === 0 && row.confirm_status === 'confirmed' && !('confirm' in r.body), '발송 사이에 다른 요청이 먼저 처리(이 요청의 UPDATE 0줄) = 발주확인 안 부름', { r, row });
    r = await call(HN, 'someday'); ok(r.code === 400, 'day 값이 다르면 400(종전)');
    r = await call(HN, 'tomorrow', 999); ok(r.code === 404, '없는 줄 404(종전)');

    console.log('⑦ #1430 다시 읽은 주문이 취소·반품 = 알림 0 · 발주확인 0 · 줄은 「취소·클레임 제외」');
    const canceled = async (nm, key, cs, mut, whyRe) => {
        for (const day of ['tomorrow', 'today']) {
            reset(); cpSheets(); mut(); await seed(key, cs);
            const a = await call(HN, day), ra = await rowOf();
            ok(a.code === 409 && /취소된 주문이라 보내지 않았어요/.test(a.body.error) && a.body.canceled === true && S.sends === 0 && S.nvCalls.length === 0 && S.cpCalls.length === 0 && ra.status === 'canceled-excluded' && ra.mode === 'skip' && whyRe.test(ra.error) && ra.confirm_status === 'none' && ra.message == null,
                `${nm} · ${day === 'today' ? '오늘' : '내일'}`, { a, ra, sends: S.sends });
        }
        const again = await call(HN, 'tomorrow');
        ok(again.code === 409 && /보류 상태가 아닙니다/.test(again.body.error) && S.sends === 0, `${nm} · 바뀐 줄을 다시 누름 = 409(이미 처리됨)`, again);
    };
    await canceled('스토어 취소 요청(상태 PAYED · 클레임 칸 있음)', NV, 'manual-needed', () => { S.po = { productOrderStatus: 'PAYED', claimType: 'CANCEL', claimStatus: 'CANCEL_REQUEST' }; }, /취소·클레임으로 제외 \(상태 PAYED · 클레임 CANCEL CANCEL_REQUEST\)/);
    await canceled('직영몰 취소 완료(상태 CANCELED)', BIZ, 'manual-needed', () => { S.po = { productOrderStatus: 'CANCELED' }; }, /취소·클레임으로 제외 \(상태 CANCELED\)/);
    await canceled('스토어 반품(상태 RETURNED)', NV, 'manual-needed', () => { S.po = { productOrderStatus: 'RETURNED' }; }, /상태 RETURNED/);
    await canceled('스토어 거절 표시가 남았어도 상태가 CANCELED = 취소', NV, 'manual-needed', () => { S.po = { productOrderStatus: 'CANCELED', claimType: 'CANCEL', claimStatus: 'CANCEL_REJECT' }; }, /상태 CANCELED/);
    { const aj = fs.readFileSync(path.join(ROOT, 'public', 'app.js'), 'utf8'); const i = aj.indexOf('window.manualSendHold = async function'), body = aj.slice(i, aj.indexOf('\n};', i));
      ok(/e\.status === 409 && e\.body && e\.body\.canceled\) renderNotifyLogs\(\)/.test(body) && body.includes("showToast('❌ ' + String(e.message || '').slice(0, 80)); btn.disabled = false;"), '화면: 낱개 [수기 발송] 409 취소 건이면 목록 다시 그림(다른 오류 갈래 글자 그대로)'); }
    await canceled('쿠팡 전 품목 취소', CP, 'none', () => { for (const st of ['ACCEPT', 'INSTRUCT']) for (const x of S.sheets[st]) if (x.orderId === 7700001) x.orderItems = [{ vendorItemName: '감귤', shippingCount: 2, cancelCount: 1, holdCountForCancel: 1 }]; }, /쿠팡: 전 품목 취소\(예정 포함\)/);
    await canceled('자사몰 전 품목 취소·클레임', C24, 'none', () => { S.c24Items = [{ order_status: 'C40', product_name: '감귤' }, { order_status: 'N20', claim_code: 'C1', product_name: '귤' }]; }, /자사몰: 전 품목 취소·클레임/);
    console.log('  — 취소가 아니면 종전대로 보냄(HEAD 와 응답·기록 같음)');
    for (const [nm, key, cs, mut] of [
        ['네이버 PAYED · 클레임 없음', NV, 'manual-needed', () => { S.po = { productOrderStatus: 'PAYED' }; }],
        ['네이버 이미 발송처리(DELIVERING · 취소 아님)', NV, 'manual-needed', () => { S.po = { productOrderStatus: 'DELIVERING' }; }],
        ['네이버 상태 칸 없음(판정 못 함)', NV, 'manual-needed', () => { S.po = {}; }],
        ['네이버 취소 요청 거절(PAYED · CANCEL_REJECT) = 취소 아님', NV, 'manual-needed', () => { S.po = { productOrderStatus: 'PAYED', claimType: 'CANCEL', claimStatus: 'CANCEL_REJECT' }; }],
        ['네이버 반품 요청 거절(RETURN_REJECT) = 취소 아님', NV, 'manual-needed', () => { S.po = { productOrderStatus: 'PAYED', claimType: 'RETURN', claimStatus: 'RETURN_REJECT' }; }],
        ['쿠팡 부분 취소(남은 수량 있음)', CP, 'none', () => { S.sheets.ACCEPT[0].orderItems = [{ vendorItemName: '감귤 3kg', shippingCount: 2, cancelCount: 1 }]; }],
        ['쿠팡 박스 하나만 전 품목 취소(다른 박스는 정상)', CP, 'none', () => { S.sheets.ACCEPT[0].orderItems = [{ vendorItemName: '감귤 3kg', shippingCount: 1, cancelCount: 1 }]; }],
        ['자사몰 일부 품목만 취소', C24, 'none', () => { S.c24Items = [{ order_status: 'C40', product_name: '감귤' }, { order_status: 'N20', product_name: '귤', option_value: '옵션=3kg' }]; }],
        ['자사몰 입금 대기 품목(취소 아님)', C24, 'none', () => { S.c24Items = [{ order_status: 'N10', product_name: '감귤' }]; }],
        ['자사몰 품목 칸 빔(판정 못 함)', C24, 'none', () => { S.c24Items = []; }]]) {
        reset(); cpSheets(); mut(); await seed(key, cs); const a = await call(HN, 'today'), ra = await rowOf(), sends = S.sends;
        reset(); cpSheets(); mut(); await seed(key, cs); const h = await call(HH, 'today'), rb = await rowOf();
        ok(sends === 1 && a.code === 200 && J(a) === J(h) && J(ra) === J(rb) && ra.status === 'sent', nm, { a, h, ra });
    }
    // 자동 수집 길의 판정 식·글이 그대로인지(이 함수는 그 식을 옮긴 것 — 자동 길이 바뀌면 여기서 알아챔)
    ok(svNow.includes("if ((poStatus && poStatus !== 'PAYED') || claimMark) {") && svNow.includes("allItems.filter(it => /^N[2-4]/.test(String(it.order_status || '')) && !it.claim_code);") && svNow.includes("const qty = (Number(it.shippingCount) || 0) - ((Number(it.holdCountForCancel) || 0) + (Number(it.cancelCount) || 0));")
        && (svNow.match(/'자사몰: 전 품목 취소·클레임'/g) || []).length === 2 && (svNow.match(/'쿠팡: 전 품목 취소\(예정 포함\)'/g) || []).length === 2, '자동 수집 길의 취소 판정 식·글 = 그대로(수기 발송은 같은 글을 씀)');

    console.log('⑥ 정적');
    const h0 = svNow.indexOf('// #1429(대표 12/11) 08~09 보류 건'), helper = svNow.slice(h0, svNow.indexOf(ROUTE));
    ok(!/notifyTelegram|alertText|audit_logs/.test(helper), '새 텔레그램·audit 없음');
    const cut = (sv) => { const a = sv.indexOf(ROUTE); return sv.slice(a, sv.indexOf('\napp.', a + 10)); };
    const strip = s => s.replace(/^.*#14(29|30).*$/gm, '').replace(/const up2? = await pool\.query/g, 'await pool.query');
    const nowLines = strip(cut(svNow)).split('\n').filter(l => !/res\.json\(\{ message: \(?out/.test(l) && l.trim()), headLines = cut(svHead).split('\n').filter(l => !/res\.json\(\{ message: \(?out/.test(l) && !/const pools = \[\.\.\.await coupangFetchSheets/.test(l) && !/let name2 = /.test(l) && l.trim());
    const extra = nowLines.filter(l => !headLines.includes(l));
    ok(extra.length <= 3 && extra.every(l => /const pools = \[\.\.\.acc2|let name2 = |cpBoxes2 = acc2/.test(l)), '처리기의 다른 줄(문면·발송·보류 판정·UPDATE 문장)은 HEAD 와 글자 같음', extra.map(l => l.trim().slice(0, 80)));
    await db.close();
    console.log(`결과 ${pass}/${pass + fail}`);
    process.exit(fail ? 1 : 0);
})().catch(e => { console.error('ERR', e && e.stack || e); process.exit(1); });
