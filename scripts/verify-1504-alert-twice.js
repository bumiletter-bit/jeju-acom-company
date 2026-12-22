// #1504 검증 — 네이버 호출이 한 번 튀고 바로 복구되는 건으로는 대표 문자가 안 가는지(연속 두 번 실패부터 알림)
//   🔴 실DB·실서버·중계서버·네이버·문자·텔레그램 0 · server.js 를 띄우지 않음 · 포트 안 씀
//   server.js 의 「#1504 … 시작」~「끝」 두 구간(주문 수집 callWithRetry · 직영몰 알림 naverBizAlert)을 글자 그대로 떼어 가짜 callNaver·가짜 ownerSms·가짜 시계로 실행
//   실행: node scripts/verify-1504-alert-twice.js   (마지막 줄 「합계 n/n」)
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const SRC = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
let pass = 0, failN = 0;
const ok = (c, name, extra) => { if (c) { pass++; console.log('  ✅', name); } else { failN++; console.log('  ❌', name, extra !== undefined ? JSON.stringify(extra).slice(0, 400) : ''); } };
const cut = (a, b) => { const i = SRC.indexOf(a), j = SRC.indexOf(b, i); if (i < 0 || j < 0) throw new Error('구간 못 찾음: ' + a); if (SRC.indexOf(a, i + 1) >= 0) throw new Error('구간 시작 줄이 둘: ' + a); return SRC.slice(SRC.indexOf('\n', i) + 1, j); };
const SEG_BIZ = cut('// ===== #1504 직영몰 알림 연속 두 번째부터 — 시작', '// ===== #1504 직영몰 알림 연속 두 번째부터 — 끝');
const SEG_CALL = cut('// ===== #1504 주문 수집 한 번 다시 부르기 — 시작', '// ===== #1504 주문 수집 한 번 다시 부르기 — 끝');

// 가짜 오류 꼴 = naver-relay.js callNaver 가 실제로 던지는 꼴
const eRelay = () => { const e = new Error('naver_relay_error_500'); e.status = 500; e.data = { error: 'relay_error', message: 'fetch failed', cause: 'ECONNRESET' }; return e; };   // 중계서버 → 네이버 못 붙음
const eUnreach = () => { const e = new Error('relay_unreachable: timeout'); e.cause = new Error('timeout'); return e; };                                                  // Render → 중계서버 못 붙음(상태 없음)
const eNaver = st => { const e = new Error('naver_relay_error_' + st); e.status = st; e.data = { code: 'X', message: '네이버가 직접 준 오류' }; return e; };
const e429 = () => eNaver(429);

function world(store) {
    const w = { alerts: [], sleeps: [], calls: [], logs: [], now: 1e12, plan: [] };
    const sb = {
        console: { error: (...a) => w.logs.push(a.join(' ')), log: () => { } },
        Date: { now: () => w.now },
        ownerSms: { alert: (kind, text, opts, meta) => { w.alerts.push({ kind, text: String(text), label: meta && meta.label }); return Promise.resolve('sent'); } },
        naverRelay: { callNaver: async (req, notify) => { w.calls.push({ req, notify }); const x = w.plan.length ? w.plan.shift() : { ok: 1 }; if (x instanceof Error) throw x; return x; } },
        Map, String, Number, Math, Promise, Error, JSON,
    };
    vm.createContext(sb);
    vm.runInContext(SEG_BIZ + '\nthis.naverBizAlert = naverBizAlert; this.naverBizCollectOk = naverBizCollectOk; this.naverNoAnswer = naverNoAnswer; this.NAVER_AGAIN_MS = NAVER_AGAIN_MS;', sb);
    vm.runInContext('this.mk = function (store, sleep) {\n' + SEG_CALL + '\nreturn callWithRetry; };', sb);
    w.sb = sb; w.call = sb.mk(store, ms => { w.sleeps.push(ms); return Promise.resolve(); });
    return w;
}
const REQ = { method: 'GET', path: '/external/v1/pay-order/seller/product-orders', query: { page: 1 } };
const run = async (w) => { try { return { v: await w.call(REQ) }; } catch (e) { return { e }; } finally { await new Promise(r => setTimeout(r, 0)); } };

(async () => {
    console.log('── 판정 함수 naverNoAnswer');
    { const w = world(null), f = w.sb.naverNoAnswer;
      ok(f(eRelay()) === true, '중계서버가 네이버에 못 붙음(500 + relay_error) = 다시 부를 것');
      ok(f(eUnreach()) === true, '중계서버에 못 붙음(상태 없음) = 다시 부를 것');
      ok(f(eNaver(500)) === false && f(eNaver(503)) === false, '네이버가 직접 준 5xx = 아님');
      ok(f(eNaver(400)) === false && f(eNaver(401)) === false && f(e429()) === false, '4xx·429 = 아님');
      ok(f(null) === false && f(undefined) === false, '빈 값 = 아님');
      ok(w.sb.NAVER_AGAIN_MS >= 1000 && w.sb.NAVER_AGAIN_MS <= 2000, '기다림 1~2초', w.sb.NAVER_AGAIN_MS); }

    console.log('── 주문 수집(스마트스토어) callWithRetry');
    { const w = world(null); w.plan = [eRelay(), { data: { contents: [1, 2] } }]; const r = await run(w);
      ok(r.v && r.v.data.contents.length === 2, '1번 실패 → 성공 = 결과 정상', r);
      ok(w.alerts.length === 0, '1번 실패 → 성공 = 알림 0', w.alerts);
      ok(w.calls.length === 2 && w.sleeps.length === 1 && w.sleeps[0] === w.sb.NAVER_AGAIN_MS, '한 번만 다시 부름 · 기다림 한 번', { c: w.calls.length, s: w.sleeps });
      ok(JSON.stringify(w.calls[0].req) === JSON.stringify(REQ) && JSON.stringify(w.calls[1].req) === JSON.stringify(REQ) && w.calls[1].notify === null, '다시 부른 요청 = 같은 요청 · 알림 콜백 없음(store 안 실음)'); }
    { const w = world(null); w.plan = [eUnreach(), { ok: 1 }]; const r = await run(w);
      ok(!!r.v && w.alerts.length === 0 && w.calls.length === 2, '상태 없는 실패 1번 → 성공 = 알림 0'); }
    { const w = world(null); w.plan = [eRelay(), eRelay(), { ok: 1 }]; const r = await run(w);
      ok(!!r.e && r.e.status === 500, '2번 연속 실패 = throw', r);
      ok(w.alerts.length === 1 && w.alerts[0].kind === 'order_fetch' && /네이버 주문 수집 실패 — 500 naver_relay_error_500/.test(w.alerts[0].text), '2번 연속 실패 = order_fetch 알림 1(글 종전 꼴)', w.alerts);
      ok(w.calls.length === 2, '세 번째는 안 부름', w.calls.length); }
    { const w = world(null); w.plan = [eUnreach(), eRelay()]; const r = await run(w);
      ok(!!r.e && w.alerts.length === 1 && w.calls.length === 2, '종류가 다른 두 번 실패도 = 알림 1 · 2번만 부름'); }
    { const w = world(null); w.plan = [eNaver(500)]; const r = await run(w);
      ok(!!r.e && w.alerts.length === 1 && w.calls.length === 1 && w.sleeps.length === 0, '네이버가 직접 준 500 = 다시 안 부르고 바로 알림(종전)'); }
    { const w = world(null); w.plan = [eNaver(400)]; const r = await run(w);
      ok(!!r.e && w.alerts.length === 1 && w.calls.length === 1, '400 = 종전대로 바로 알림'); }
    { const w = world(null); w.plan = [e429(), e429(), { ok: 1 }]; const r = await run(w);
      ok(!!r.v && w.alerts.length === 0 && JSON.stringify(w.sleeps) === '[1000,2000]', '429 두 번 → 성공 = 종전 기다림 1초·2초 · 알림 0', w.sleeps); }
    { const w = world(null); w.plan = [e429(), e429(), e429(), e429(), e429(), e429()]; const r = await run(w);
      ok(!!r.e && r.e.status === 429 && w.calls.length === 6 && JSON.stringify(w.sleeps) === '[1000,2000,4000,8000,16000]' && w.alerts.length === 1, '429 가 계속 = 종전대로 5번 기다린 뒤 6번째에 알림 1·throw', { c: w.calls.length, s: w.sleeps }); }
    { const w = world(null); w.plan = [e429(), eRelay(), e429(), { ok: 1 }]; const r = await run(w);
      ok(!!r.v && w.alerts.length === 0 && JSON.stringify(w.sleeps) === JSON.stringify([1000, w.sb.NAVER_AGAIN_MS, 2000]), '429 와 섞여도 429 횟수는 따로 셈(1초 → 다시 부르기 → 2초)', w.sleeps); }
    { const w = world(null); w.plan = [eRelay(), e429(), eRelay()]; const r = await run(w);
      ok(!!r.e && w.alerts.length === 1 && w.calls.length === 3, '다시 부르기는 한 호출에 한 번뿐(429 뒤 또 못 붙으면 알림)'); }

    console.log('── 주문 수집(직영몰) callWithRetry → biz_order');
    { const w = world('biz'); w.plan = [eRelay(), { ok: 1 }]; const r = await run(w);
      ok(!!r.v && w.alerts.length === 0 && w.calls[1].req.store === 'biz', '직영몰 1번 실패 → 성공 = 알림 0 · store biz 그대로'); }
    { const w = world('biz'); w.plan = [eRelay(), eRelay()]; const r = await run(w);
      ok(!!r.e && w.alerts.length === 1 && w.alerts[0].kind === 'biz_order', '직영몰 2번 연속 = biz_order 알림 1(카운터 없이 바로)', w.alerts);
      w.plan = [eRelay(), eRelay()]; w.now += 10 * 60000; await run(w);
      ok(w.alerts.length === 1, '30분 안 재발 = 종전처럼 묶음(0통)');
      w.plan = [eRelay(), eRelay()]; w.now += 31 * 60000; await run(w);
      ok(w.alerts.length === 2, '30분 지나면 다시 1통'); }

    console.log('── 직영몰 수집 알림(biz_collect) 연속 두 번째부터');
    { const w = world(null), A = w.sb.naverBizAlert, OK = w.sb.naverBizCollectOk;
      ok(await A('직영몰 주문안내 수집 실패 — x', 'biz_collect', '주문안내') === false && w.alerts.length === 0, '1번 실패 = 문자 0(로그만)');
      ok(w.logs.some(l => /#1504/.test(l) && /주문안내/.test(l)), '첫 실패는 로그에 남음');
      ok(await A('직영몰 주문안내 수집 실패 — x', 'biz_collect', '주문안내') === true && w.alerts.length === 1 && w.alerts[0].kind === 'biz_collect' && w.alerts[0].label === '주문안내', '바로 다음 회차도 실패 = 문자 1(갈래·label 종전)', w.alerts);
      w.now += 31 * 60000;
      ok(await A('x', 'biz_collect', '주문안내') === true && w.alerts.length === 2, '세 번째(30분 뒤)도 계속 실패 = 종전 묶음 규칙대로 또 1통');
      OK('주문안내'); w.now += 31 * 60000;
      ok(await A('x', 'biz_collect', '주문안내') === false && w.alerts.length === 2, '성공 뒤 실패 = 다시 첫 번째(문자 0)'); }
    { const w = world(null), A = w.sb.naverBizAlert, OK = w.sb.naverBizCollectOk;
      await A('x', 'biz_collect', '상품문의'); OK('상품문의'); await A('x', 'biz_collect', '상품문의'); OK('상품문의'); await A('x', 'biz_collect', '상품문의');
      ok(w.alerts.length === 0, '실패·성공이 번갈아(한 번씩 튐) = 문자 0');
      await A('x', 'biz_collect', '주문안내'); await A('x', 'biz_collect', '발송안내'); await A('x', 'biz_collect', '고객문의');
      ok(w.alerts.length === 0, '갈래가 다르면 서로 안 셈(각자 첫 실패 = 문자 0)');
      OK('발송안내');
      ok(await A('x', 'biz_collect', '고객문의') === true && w.alerts.length === 1 && w.alerts[0].label === '고객문의', '다른 갈래의 성공이 이 갈래 횟수를 안 지움'); }
    { const w = world(null), A = w.sb.naverBizAlert;
      await A('x', 'biz_collect', '주문안내');
      ok(await A('y', 'biz_order') === true && w.alerts.length === 1 && w.alerts[0].kind === 'biz_order', '첫 실패(로그만)는 30분 묶음 시계를 안 건드림 → 바로 뒤 주문 수집 알림은 나감');
      ok(await A('x', 'biz_collect', '주문안내') === false && w.alerts.length === 1, '연속 두 번째지만 30분 묶음 안 = 종전처럼 로그만'); }
    { const w = world(null), A = w.sb.naverBizAlert;
      ok(await A('x') === true && w.alerts.length === 1 && w.alerts[0].kind === 'biz_collect', 'label 없는 호출 = 종전 그대로 바로'); }

    console.log('── 장착(글자) — 네 수집기의 성공 자리·부르는 곳');
    for (const [fn, lb] of [['collectKakaoNotifyStore', '주문안내'], ['collectLmsGuideStore', '발송안내'], ['collectInquiryStore', '고객문의'], ['collectQnaStore', '상품문의']]) {
        const line = SRC.split('\n').find(l => l.includes(`biz = await ${fn}('biz'`)) || '';
        const i = SRC.indexOf(line), next = SRC.slice(i + line.length + 1, SRC.indexOf('\n', i + line.length + 1));
        ok(line.includes(`naverBizCollectOk('${lb}'); }`) && next.includes(`'biz_collect', '${lb}')`), `${fn} 성공 = naverBizCollectOk('${lb}') · 실패 = 같은 label 알림`, { line: line.trim().slice(0, 140) });
    }
    ok((SRC.match(/callWithRetry\(/g) || []).length === 2 && /await callWithRetry\(\{\s*method: 'GET', path: '\/external\/v1\/pay-order\/seller\/product-orders',/.test(SRC), 'callWithRetry 를 부르는 곳 = 주문 목록 GET 한 곳뿐(쓰기 없음)');
    ok(!/naverNoAnswer|NAVER_AGAIN_MS/.test(SRC.slice(SRC.indexOf('async function naverCallWithRetryRaw'), SRC.indexOf('async function naverCallWithRetryRaw') + 700)), '공용 호출 함수(naverCallWithRetryRaw · 쓰기도 지나감)는 다시 부르기 없음');

    console.log(`\n합계 ${pass}/${pass + failN}`);
    process.exit(failN ? 1 : 0);
})().catch(e => { console.error('검증 스크립트 오류:', e); process.exit(1); });
