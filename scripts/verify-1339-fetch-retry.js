// #1339 검증 — 자동 송장 짝 맞추기의 채널 불러오기 1번 다시(504·시간 초과 등) + 화면 「못 불러온 채널」 글 · 실DB·네트워크 0
//   ① invoice-auto.js 를 가짜 앱에 장착해 match 라우트를 직접 부름(가짜 pool · 가짜 fetchers · fetchRetryMs 0) — 504 1회 뒤 성공 / 2회 실패 / 429(다시 안 함) / 정상
//   ② public/final-order.js render·askSend·drawResult 의 #1339 글 구간이 있는지(글자 대조) · 못 불러온 채널 없을 때 종전 글 그대로 남았는지
//   실행: node scripts/verify-1339-fetch-retry.js
'use strict';
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..');
let pass = 0, fail = 0; const ok = (c, m, d) => { c ? pass++ : fail++; console.log((c ? '  ✅ ' : '  ❌ ') + m + (c || d == null ? '' : ' — ' + JSON.stringify(d).slice(0, 400))); };
const IA = require(path.join(ROOT, 'invoice-auto.js'));
(async () => {
    console.log('① 불러오기 다시');
    let routes = {}, plan = {}, calls = [];
    const app = { get() {}, post(p, ...h) { routes[p] = h[h.length - 1]; } };
    const pool = { query: async () => ({ rows: [] }) };
    const fetchers = {};
    for (const ch of ['naver', 'coupang', 'cafe24']) fetchers[ch] = async () => { calls.push(ch); const q = plan[ch] || []; const v = q.shift(); if (v instanceof Error) throw v; return { rows: [] }; };
    IA(app, { pool, authMiddleware() {}, adminOnly() {}, writeAudit: async () => {}, adminActor: () => ({ name: '시험' }), ExcelJS: null, lois: { shipRows: () => [], upsert: async () => 0 }, fetchers, kstToday: () => '2026-12-02', log: { error() {} }, fetchRetryMs: 0 });
    const match = routes['/api/agent-office/invoice-auto/match'];
    ok(typeof match === 'function', 'match 라우트 장착');
    // match 라우트 몸통 중 불러오기만 시험하려고 fetchOnce 를 소스에서 떼어 실행(라우트는 파일 파싱이 먼저라 가짜 xlsx 가 필요해 여기선 안 부름)
    const src = fs.readFileSync(path.join(ROOT, 'invoice-auto.js'), 'utf8');
    const i = src.indexOf('    const FETCH_RETRY = '), j = src.indexOf('    let _busy', i);
    ok(i > 0 && j > i, 'fetchOnce 구간 있음');
    const mk = new Function('d', 'fetchers', src.slice(i, j) + '; return fetchOnce;');
    const fetchOnce = mk({ fetchRetryMs: 0 }, fetchers);
    const run = async (ch, seq) => { plan[ch] = seq.slice(); calls = []; try { const x = await fetchOnce(ch, 30); return { ok: true, retried: x.retried, calls: calls.length }; } catch (e) { return { ok: false, err: e.message, calls: calls.length }; } };
    // #1398 쿠팡 중계 응답 오류(status 500·502·503·504)는 서버 coupangCallWithRetry 가 이미 다섯 번 다시 시도 → 바깥은 다시 안 함(종전 단언 「쿠팡 504 1번 뒤 성공 = 바깥 다시 1번」을 바꿈)
    const SE = (msg, st) => Object.assign(new Error(msg), { status: st });
    let r = await run('coupang', [SE('coupang_relay_error_504', 504)]);
    ok(!r.ok && r.calls === 1 && /504/.test(r.err), '쿠팡 504(status) = 바깥 다시 안 함(안쪽이 이미 다시 시도 · #1398)', r);
    for (const st of [500, 502, 503]) { r = await run('coupang', [SE('coupang_relay_error_' + st, st)]); ok(!r.ok && r.calls === 1, `쿠팡 ${st}(status) = 바깥 다시 안 함(#1398)`, r); }
    r = await run('coupang', [new Error('relay_unreachable: timeout')]);
    ok(r.ok && r.retried && r.calls === 2, '쿠팡 중계서버 못 닿음(상태 번호 없음) = 바깥 다시 1번(종전 그대로)', r);
    r = await run('coupang', [new Error('relay_unreachable: ECONNRESET'), new Error('relay_unreachable: ECONNRESET')]);
    ok(!r.ok && r.calls === 2, '쿠팡 못 닿음 두 번 = 실패(종전대로 ok:false 로 감)', r);
    r = await run('naver', [SE('naver_relay_error_504', 504)]);
    ok(r.ok && r.retried && r.calls === 2, '네이버 504 = 바깥 다시 1번(종전 그대로)', r);
    r = await run('naver', [SE('naver_relay_error_504', 504), SE('naver_relay_error_504', 504)]);
    ok(!r.ok && r.calls === 2 && /504/.test(r.err), '네이버 504 두 번 = 실패(종전대로)', r);
    r = await run('cafe24', [SE('cafe24 504', 504)]);
    ok(r.ok && r.retried && r.calls === 2, '자사몰 504 = 바깥 다시 1번(종전 그대로)', r);
    r = await run('coupang', [new Error('coupang 429')]);
    ok(!r.ok && r.calls === 1, '429 = 다시 안 함(종전 그대로)', r);
    r = await run('cafe24', [new Error('재승인 필요')]);
    ok(!r.ok && r.calls === 1, '재승인 = 다시 안 함', r);
    r = await run('naver', [new Error('socket hang up')]);
    ok(r.ok && r.retried && r.calls === 2, '연결 끊김 = 다시 1번', r);
    r = await run('naver', []);
    ok(r.ok && !r.retried && r.calls === 1, '정상 = 한 번만 · retried 없음', r);
    ok(/fetchInfo\[ch\] = Object\.assign\(\{ ok: true, orders: os\.length \}, retried \? \{ retried: true \} : \{\}\)/.test(src) && /catch \(e\) \{ fetchInfo\[ch\] = \{ ok: false, orders: 0, error:/.test(src), '라우트가 fetchOnce 를 쓰고 실패 칸은 종전 그대로');

    console.log('② 화면 글');
    const fo = fs.readFileSync(path.join(ROOT, 'public', 'final-order.js'), 'utf8');
    ok(fo.includes("fetchErr.length ? '' : '<p class=\"fo-done\">고를 것이 없어요 · 전부 자동으로 짝이 맞았어요</p>'"), '못 불러온 채널이 있으면 「전부 자동으로 짝이 맞았어요」 안 띄움 · 없으면 종전 글');
    ok(/주문을 못 불러와 운송장 \$\{Number\(s\.unmatched\) \|\| 0\}개가 안 붙었어요<\/b> — 같은 파일로 \[짝 맞추기\]를 다시 눌러 주세요/.test(fo), '할 일 칸 경고 글');
    ok(fo.includes(`<span\${fetchErr.length && s.unmatched ? ' class="warn"' : ''}>주문 없음`), '주문 없음 숫자 warn(못 불러온 채널 있을 때만)');
    ok(/\)\.join\('·'\)\} 주문을 못 불러와 이번에 안 나가요<\/b>/.test(fo) && /const fe = fetchBad\(\);/.test(fo), '[채널에 보내기] 되묻기 한 줄');
    ok(/주문 없음 \$\{ums\.length\} · 못 불러온 채널/.test(fo), '등록 결과 줄');
    // 실행: render 의 할 일 칸 표현식만 떼어 두 경우 글을 만들어 봄
    const a = fo.indexOf('<div class="fo-ia-todo" id="fo-ia-todo">'), b = fo.indexOf('</div>', a);
    const tpl = fo.slice(a, b + 6);
    const f = new Function('todo', 'fetchErr', 's', 'CH_LABEL', 'cardHtml', 'return `' + tpl + '`;');
    const L = { naver: '네이버', coupang: '쿠팡', cafe24: '자사몰' };
    const g0 = f([], [], { unmatched: 0 }, L, x => x), g1 = f([], ['coupang'], { unmatched: 27 }, L, x => x);
    ok(g0 === '<div class="fo-ia-todo" id="fo-ia-todo"><p class="fo-done">고를 것이 없어요 · 전부 자동으로 짝이 맞았어요</p></div>', '정상 날 = 종전 글자 그대로', g0);
    ok(!/전부 자동으로/.test(g1) && /⚠ 쿠팡 주문을 못 불러와 운송장 27개가 안 붙었어요/.test(g1), '쿠팡 실패 날 = 경고 글만', g1);

    console.log('③ #1339-2 쿠팡 10줄 나눔 · 다시 확인');
    {
        const s2 = fs.readFileSync(path.join(ROOT, 'invoice-auto.js'), 'utf8');
        const a = s2.indexOf('    const errCls = '), b = s2.indexOf('    async function sendNaver', a), c = s2.indexOf('    const CP_CHUNK'), e = s2.indexOf('    async function sendCafe24', c);
        const bodies = [];
        const mkSend = new Function('transport', 'sleep', s2.slice(a, b) + s2.slice(c, e) + '; return sendCoupang;');
        const sendCoupang = mkSend({ coupang: async body => { bodies.push(body.orderSheetInvoiceApplyDtos.length); return { data: { responseList: body.orderSheetInvoiceApplyDtos.map(x => ({ shipmentBoxId: x.shipmentBoxId, succeed: true })) } }; } }, async () => {});
        const units = Array.from({ length: 27 }, (_, i) => ({ key: 'coupang:' + i, box_id: String(1000 + i), order_id: 'o' + i, vendor_item_ids: ['v' + i], tracking: '6000' + i }));
        const out = await sendCoupang(units);
        ok(JSON.stringify(bodies) === JSON.stringify([10, 10, 7]) && [...out.values()].every(x => x.state === 'sent'), '27상자 = 10·10·7 줄 세 번', bodies);
        bodies.length = 0; await sendCoupang([{ key: 'k1', box_id: '1', order_id: 'o', vendor_item_ids: Array.from({ length: 12 }, (_, i) => 'v' + i), tracking: '1' }]);
        ok(JSON.stringify(bodies) === JSON.stringify([12]), '한 상자 옵션 12줄 = 상자는 안 쪼갬', bodies);
        let calls = 0; const sc2 = mkSend({ coupang: async () => { calls++; const er = new Error('coupang_relay_error_504'); er.status = 504; er.data = { message: 'Request timed out' }; throw er; } }, async () => {});
        const o2 = await sc2(units.slice(0, 3)); ok(calls === 1 && [...o2.values()].every(x => x.state === 'unknown'), '시간 초과 = 모름 · 다시 보내지 않음(호출 1번)', { calls });
        // 다시 확인 경로
        let routes = {}; const db = { items: [] }, upd = [];
        const app = { get() {}, post(p, ...h) { routes[p] = h[h.length - 1]; } };
        const pool = { query: async (sql, p) => { if (/FROM invoice_auto_items WHERE channel = 'coupang' AND state = 'unknown'/.test(sql)) return { rows: db.items.filter(x => x.state === 'unknown') }; if (/^UPDATE invoice_auto_items SET state = \$2/.test(sql)) { const x = db.items.find(y => y.idem_key === p[0] && y.state === 'unknown'); if (x) { x.state = p[1]; upd.push(p); } return { rowCount: x ? 1 : 0 }; } return { rows: [] }; } };
        let sheets = new Map([['B1', { status: 'DEPARTURE', invoice: '600001' }], ['B2', { status: 'INSTRUCT', invoice: '' }], ['B3', { status: 'DELIVERING', invoice: '699999' }]]), sheetFail = false, audits = [];
        IA(app, { pool, authMiddleware() {}, adminOnly() {}, writeAudit: async x => { audits.push(x); }, adminActor: () => ({ name: '시험' }), ExcelJS: null, lois: {}, fetchers: {}, kstToday: () => '2026-12-02', log: { error() {} }, transport: { coupangSheets: async () => { if (sheetFail) throw new Error('504'); return sheets; } } });
        const rc = routes['/api/agent-office/invoice-auto/recheck'];
        const call = async () => { let st = 200, js = null; await rc({ user: { role: 'admin' }, body: {} }, { status(n) { st = n; return this; }, json(j) { js = j; } }); return { st, js }; };
        db.items = [{ idem_key: 'coupang:B2', order_key: 'B2', tracking: '600002', state: 'unknown', age_s: 120 }];
        let r = await call();
        ok(r.js.ok && r.js.unknown === 1 && db.items[0].state === 'unknown' && /10분이 안 됐어요/.test(r.js.items[0].why), '상품준비중이어도 모름 된 지 10분 안 = 모름 그대로(조금 뒤 다시)', r.js);
        audits.length = 0;
        db.items = [{ idem_key: 'coupang:B1', order_key: 'B1', tracking: '600001', state: 'unknown', age_s: 900 }, { idem_key: 'coupang:B2', order_key: 'B2', tracking: '600002', state: 'unknown', age_s: 900 }, { idem_key: 'coupang:B3', order_key: 'B3', tracking: '600003', state: 'unknown', age_s: 900 }, { idem_key: 'coupang:B4', order_key: 'B4', tracking: '600004', state: 'unknown', age_s: 900 }];
        r = await call();
        ok(r.js.ok && r.js.sent === 1 && r.js.failed === 1 && r.js.unknown === 2 && db.items.map(x => x.state).join() === 'sent,failed,unknown,unknown' && r.js.items.find(x => x.box_id === 'B3').diff === true && audits.length === 1, '다시 확인 = 들어감(배송지시·운송장 같음) · 안 들어감(상품준비중) · 운송장 다름·못 찾음 = 모름 그대로', r.js);
        sheetFail = true; db.items.forEach(x => { x.state = 'unknown'; }); upd.length = 0; r = await call();
        ok(r.st === 502 && !upd.length && db.items.every(x => x.state === 'unknown'), '쿠팡 읽기 실패 = 바꾼 것 없음(502)', r);
        db.items = []; sheetFail = false; r = await call(); ok(r.js.ok && r.js.checked === 0, '모름 줄 없음 = 그대로', r.js);
        const fo2 = fs.readFileSync(path.join(ROOT, 'public', 'final-order.js'), 'utf8');
        ok(fo2.includes("(it.state === 'unknown' || (it.state === 'already' && it.prev_state === 'unknown'))") && !/const cpUnk = [^;]*sending[^;]*;/.test(fo2),'단추 조건 = 다시 확인이 보는 줄(unknown)과 같음 · sending 빼고');
        {   // 결과 판 아래 단추·글 칸(drawResult 그 구간을 떼어 실행) — 모름이 다 풀려도 다시 확인 결과 글은 남음
            const i1 = fo2.indexOf('        const cpUnk = '), i2 = fo2.indexOf('</div>`;', fo2.indexOf('if (cpUnk || rcm)')) + 8;
            const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
            const part0 = new Function('items', 'ia', 'esc', 'let extra = "";\n' + fo2.slice(i1, i2) + '\nreturn extra;'), part = (items, ia) => part0(items, ia, esc);
            const res = { run_id: 72 }, cp = st => ({ channel: 'coupang', state: st, box_id: 'b' });
            const t27 = '쿠팡에서 다시 확인했어요 — 들어감 27 · 안 들어감 0', t24 = '쿠팡에서 다시 확인했어요 — 들어감 24 · 안 들어감 3 · 안 들어간 줄은 같은 파일로 [짝 맞추기]→[등록]→[채널에 보내기]';
            const a = part([cp('sent'), cp('sent')], { res, recheckMsg: { run: 72, t: t27 } }), b = part([cp('sent'), cp('failed')], { res, recheckMsg: { run: 72, t: t24 } });
            ok(!/fo-ia-recheck"/.test(a) && a.includes(t27) && !/fo-ia-recheck"/.test(b) && b.includes(esc(t24)), '모름 다 풀림(들어감 27 · 들어감 24 안 들어감 3) = 단추 없음 · 결과 글 남음', [a, b]);
            const c = part([cp('unknown')], { res, recheckMsg: null }), d = part([cp('sent')], { res, recheckMsg: { run: 71, t: t27 } }), e = part([cp('sent')], { res, recheckMsg: null });
            ok(/id="fo-ia-recheck"/.test(c) && /들어갔는지만 봐요/.test(c) && d === '' && e === '', '모름 있음 = 단추 · 다른 실행의 결과 글은 안 보임 · 둘 다 없으면 칸 없음', [c, d, e]);
        }
        ok(/id="fo-ia-recheck">쿠팡 「모름」 다시 확인<\/button>/.test(fo2) && /쿠팡에서 다시 확인했어요 — 들어감 \$\{r\.sent\} · 안 들어감 \$\{r\.failed\}/.test(fo2) && /else if \(b\.id === 'fo-ia-recheck'\) recheck\(b\);/.test(fo2), '화면 = [쿠팡 「모름」 다시 확인] 단추 · 결과 글');
        ok(!/CH_LABEL\[c\]\)\.join\('·'\)\}은 주문을/.test(fo2) && /CH_LABEL\[c\]\)\.join\('·'\)\} 주문을 못 불러와 이번에 안 나가요/.test(fo2), '조사 없는 꼴(「네이버은」 안 나옴)');
    }
    console.log(`\n결과 ${pass}/${pass + fail}` + (fail ? ` — 실패 ${fail}` : ''));
    process.exitCode = fail ? 1 : 0;
})().catch(e => { console.error(e); process.exitCode = 1; });
