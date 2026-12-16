// #1293 검증 — 쿠팡 자동수집 실패 알림 = 연속 3번째부터 · 복구 알림은 실패 알림이 나간 때만 · 다른 키는 종전
//   #1296 = 주기(interval_min) 60분 이하 키도 연속 3번째 · 하루 1회 키 = 종전(첫 실패 1통)
//   #1443 = 주기 60분 초과·주기 모름 = 연속 2번째 1통(대표 12/13) · 복구는 실패 알림이 나간 때만
//   server.js 의 「#1293 연속 실패 알림」 구간 + finishCollect 를 떼어 가짜 pool·notifyTelegram 으로 실행(실DB·텔레그램 0)
//   node scripts/verify-1293-collect-alert.js
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
const a = src.indexOf('// ── #1293 연속 실패 알림 시작'), b = src.indexOf('// ── #1293 연속 실패 알림 끝');
if (a < 0 || b < a) { console.error('구간 표식을 못 찾음'); process.exit(1); }
const f0 = src.indexOf('async function finishCollect(', b);
const f1 = src.indexOf('\nlet _naverTickBusy', f0);
if (f0 < 0 || f1 < f0) { console.error('finishCollect 를 못 찾음'); process.exit(1); }
const code = src.slice(a, b) + '\n' + src.slice(f0, f1) + '\n;this.finishCollect = finishCollect; this.collectAlertDecide = collectAlertDecide;';

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ✅ ' + m); } else { fail++; console.log('  ❌ ' + m); } };

// 가짜 표: key → 줄 · noCol = fail_count 칸 없는 DB 흉내
function makeEnv(noCol) {
    const rows = new Map(), sent = [], queries = [];
    const pool = {
        async query(sql, p) {
            queries.push(sql);
            if (/^\s*UPDATE naver_auto_collect SET last_run_at/.test(sql)) {
                if (/fail_count/.test(sql) && noCol) throw new Error('column "fail_count" of relation "naver_auto_collect" does not exist');
                const r = rows.get(p[0]) || { key: p[0] };
                r.last_status = p[1]; r.last_error = p[2]; if (/fail_count/.test(sql)) r.fail_count = p[3];
                rows.set(p[0], r); return { rows: [], rowCount: 1 };
            }
            throw new Error('예상 밖 쿼리: ' + sql.slice(0, 60));
        },
    };
    const ctx = { pool, notifyTelegram: (t) => sent.push(t), ownerSms: { alert: (k, t) => sent.push(t) }, NAVER_TIMER_LABELS: { coupang_guide: '쿠팡 발송안내(#401·LMS)', coupang_notify: '쿠팡 주문안내', order: '주문' }, console: { log() { } }, Number, Math, String };
    vm.createContext(ctx); vm.runInContext(code, ctx);
    // 틱처럼: 회차마다 그 순간 줄을 복사해 r 로 넘김
    const run = async (key, isFail, init) => {
        if (init && !rows.has(key)) rows.set(key, Object.assign({ key }, init));
        const r = Object.assign({ key }, rows.get(key) || {});
        await ctx.finishCollect(r, isFail ? { e: new Error('coupang_relay_error_504') } : { v: '쿠팡 0건' }, 0);
    };
    return { rows, sent, run, ctx, queries };
}

(async () => {
    console.log('① 쿠팡 실패 1·2회 → 0통 / 3회 → 1통 / 4·5회 → 그대로 / 성공 → 복구 1통');
    {
        const E = makeEnv(false), K = 'coupang_guide';
        await E.run(K, true, { last_status: 'ok', fail_count: 0 });
        ok(E.sent.length === 0 && E.rows.get(K).fail_count === 1 && E.rows.get(K).last_status === 'fail', '1회 실패 = 알림 0 · 횟수 1 · last_status fail 기록');
        ok(E.rows.get(K).last_error === 'coupang_relay_error_504', '1회 실패도 last_error 기록(화면 종전)');
        await E.run(K, true);
        ok(E.sent.length === 0 && E.rows.get(K).fail_count === 2, '2회 실패 = 알림 0 · 횟수 2');
        await E.run(K, true);
        ok(E.sent.length === 1 && /쿠팡 발송안내\(#401·LMS\)\] 자동수집 실패\(연속 3번째\) — coupang_relay_error_504/.test(E.sent[0]), '3회 실패 = 1통 「연속 3번째」');
        await E.run(K, true); await E.run(K, true);
        ok(E.sent.length === 1 && E.rows.get(K).fail_count === 5, '4·5회 실패 = 더 안 옴(종전처럼 한 번)');
        await E.run(K, false);
        ok(E.sent.length === 2 && /✅ \[쿠팡 발송안내\(#401·LMS\)\] 자동수집 복구/.test(E.sent[1]) && E.rows.get(K).fail_count === 0, '성공 = 복구 1통 · 횟수 0');
        await E.run(K, false);
        ok(E.sent.length === 2, '연속 성공 = 더 안 옴');
    }
    console.log('② 쿠팡 실패 2회 뒤 성공 → 실패·복구 0통 · 다음 실패 줄은 1부터');
    {
        const E = makeEnv(false), K = 'coupang_notify';
        await E.run(K, true, { last_status: 'ok', fail_count: 0 });
        await E.run(K, true);
        await E.run(K, false);
        ok(E.sent.length === 0 && E.rows.get(K).fail_count === 0, '실패 2 → 성공 = 0통');
        await E.run(K, true); await E.run(K, true);
        ok(E.sent.length === 0 && E.rows.get(K).fail_count === 2, '다시 실패 2 = 0통(횟수 새로 셈)');
        await E.run(K, true);
        ok(E.sent.length === 1, '다시 3번째 = 1통');
    }
    console.log('③ 하루 1회 키 = 종전(1번째 실패 1통 · 복구 1통 · 연속 실패 반복 0)');
    for (const [K, iv] of [['coupon_expire_notify', 1440], ['settlement', 1440], ['product_snapshot', 1440], ['cafe24_sync', 1440], ['settlement', 5], ['coupon_expire_notify', undefined]]) {
        const E = makeEnv(false);
        const init = { last_status: 'ok', fail_count: null }; if (iv !== undefined) init.interval_min = iv;
        const K0 = K + ' (주기 ' + (iv === undefined ? '칸 없음' : JSON.stringify(iv)) + ')';
        await E.run(K, true, init);
        ok(E.sent.length === 1 && /자동수집 실패 — coupang_relay_error_504$/.test(E.sent[0]), K0 + ' 1회 실패 = 1통(「연속」 글 없음 = 종전 문구)');
        await E.run(K, true);
        ok(E.sent.length === 1, K0 + ' 2회 실패 = 더 안 옴');
        await E.run(K, false);
        ok(E.sent.length === 2 && /자동수집 복구/.test(E.sent[1]), K0 + ' 성공 = 복구 1통');
    }
    console.log('③-a #1443 주기 60분 초과·주기 모름 = 연속 2번째 1통 · 1번 뒤 복구 0통 · 알린 뒤 복구 1통');
    for (const [K, iv] of [['order', 300], ['claim', 61], ['cafe24_guide', undefined], ['lms_guide', null], ['qna', 'x'], ['inquiry', 0], ['order', undefined]]) {
        const E = makeEnv(false);
        const init = { last_status: 'ok', fail_count: null }; if (iv !== undefined) init.interval_min = iv;
        const K0 = K + ' (주기 ' + (iv === undefined ? '칸 없음' : JSON.stringify(iv)) + ')';
        await E.run(K, true, init);
        ok(E.sent.length === 0 && E.rows.get(K).fail_count === 1 && E.rows.get(K).last_status === 'fail', K0 + ' 1회 실패 = 알림 0 · 횟수 1');
        await E.run(K, false);
        ok(E.sent.length === 0 && E.rows.get(K).fail_count === 0, K0 + ' 1회 뒤 성공 = 복구 0통(실패 알림이 안 나갔으므로)');
        await E.run(K, true); await E.run(K, true);
        ok(E.sent.length === 1 && new RegExp('자동수집 실패\\(연속 2번째\\) — coupang_relay_error_504$').test(E.sent[0]), K0 + ' 연속 2회 실패 = 1통 「연속 2번째」', E.sent);
        await E.run(K, true);
        ok(E.sent.length === 1, K0 + ' 3번째 = 더 안 옴');
        await E.run(K, false);
        ok(E.sent.length === 2 && /자동수집 복구/.test(E.sent[1]), K0 + ' 성공 = 복구 1통');
    }
    {   // #1443 발단 사례 = [주문] order 300분 · 12/13 09:52 naver_relay_error_500 1회 → 다음 회차 정상
        const E = makeEnv(false);
        await E.run('order', true, { last_status: 'ok', fail_count: 0, interval_min: 300 });
        ok(E.sent.length === 0, '#1443 [주문] 300분 1회 실패 = 알림 없음');
        await E.run('order', true);
        ok(E.sent.length === 1 && /\[주문\] 자동수집 실패\(연속 2번째\)/.test(E.sent[0]), '#1443 [주문] 300분 2회 연속 = 알림 1통', E.sent);
        await E.run('order', false);
        ok(E.sent.length === 2 && /자동수집 복구/.test(E.sent[1]), '#1443 [주문] 그 뒤 성공 = 복구 1통');
        const d = E.ctx.collectAlertDecide;
        ok(d({ key: 'order', interval_min: 300, last_status: 'fail', fail_count: null }, 'ok').alert === 'recover' && d({ key: 'order', interval_min: 300, last_status: 'fail', fail_count: null }, 'fail').alert === null, '#1443 칸 NULL + 직전 실패 = 이미 알린 것으로(성공 = 복구 1통 · 또 실패 = 0통)');
    }
    console.log('③-b #1296 주기 60분 이하 키 = 연속 3번째 1통 · 1~2번 뒤 복구 0통');
    for (const [K, iv] of [['qna', 3], ['inquiry', 3], ['kakao_notify', 3], ['cafe24_notify', 3], ['experience_store', 5], ['claim', 10], ['naver_mail_index', 10], ['lms_guide', 30], ['cafe24_guide', 30], ['welcome_notify', 30], ['order', 60]]) {
        const E = makeEnv(false), K0 = K + ' (주기 ' + iv + ')';
        await E.run(K, true, { last_status: 'ok', fail_count: 0, interval_min: iv });
        await E.run(K, true);
        ok(E.sent.length === 0 && E.rows.get(K).fail_count === 2, K0 + ' 실패 1·2회 = 0통');
        await E.run(K, false);
        ok(E.sent.length === 0 && E.rows.get(K).fail_count === 0, K0 + ' 2회 뒤 성공 = 복구 0통');
        await E.run(K, true); await E.run(K, true); await E.run(K, true);
        ok(E.sent.length === 1 && new RegExp('자동수집 실패\\(연속 3번째\\) — coupang_relay_error_504$').test(E.sent[0]), K0 + ' 다시 3번째 = 1통 「연속 3번째」');
        await E.run(K, true);
        ok(E.sent.length === 1, K0 + ' 4번째 = 더 안 옴');
        await E.run(K, false);
        ok(E.sent.length === 2 && /자동수집 복구/.test(E.sent[1]), K0 + ' 성공 = 복구 1통');
    }
    {
        const d = (() => { const E = makeEnv(false); return E.ctx.collectAlertDecide; })();
        ok(d({ key: 'qna', interval_min: 3, last_status: 'fail', fail_count: 1 }, 'ok').alert === null, '배포 순간 qna 처럼 「실패 · 셈 1」 줄 → 성공 = 복구 0통(일회성 · 종전 규칙으로 실패 1통은 이미 나감 · 총괄 그대로 둠)');
        ok(d({ key: 'qna', interval_min: 3, last_status: 'fail', fail_count: null }, 'ok').alert === 'recover', '주기 짧은 키라도 칸 NULL + 직전 실패 = 이미 알린 것으로 → 복구 1통');
        ok(d({ key: 'coupang_notify', interval_min: 1440, last_status: 'ok', fail_count: 0 }, 'fail').alert === null, '쿠팡은 주기와 무관하게 3번째(종전 #1293)');
    }
    console.log('③-c (하루 1회 키 · 주기 칸 없는 줄 = 종전 꼴 그대로 · 다른 키의 칸 없는 줄은 ③-a)');
    for (const K of ['coupon_expire_notify', 'cafe24_sync']) {
        const E = makeEnv(false);
        await E.run(K, true, { last_status: 'ok', fail_count: null });
        ok(E.sent.length === 1 && /자동수집 실패 — coupang_relay_error_504$/.test(E.sent[0]), K + ' 1회 실패 = 1통(「연속」 글 없음 = 종전 문구)');
        await E.run(K, true);
        ok(E.sent.length === 1, K + ' 2회 실패 = 더 안 옴');
        await E.run(K, false);
        ok(E.sent.length === 2 && /자동수집 복구/.test(E.sent[1]), K + ' 성공 = 복구 1통');
    }
    {
        const E = makeEnv(false);
        await E.run('order', true, { last_status: 'fail', fail_count: null });   // 배포 전부터 실패 중
        ok(E.sent.length === 0, '네이버 키 직전 실패(칸 NULL) 뒤 또 실패 = 0통(종전)');
    }
    console.log('④ 배포 직후(fail_count NULL) 쿠팡 키');
    {
        const E = makeEnv(false), K = 'coupang_guide';
        await E.run(K, true, { last_status: 'fail', fail_count: null });   // 종전 코드가 이미 실패 알림을 보낸 상태
        ok(E.sent.length === 0 && E.rows.get(K).fail_count === 4, '직전 실패 + NULL = 이미 알린 것으로 봄 → 0통');
        await E.run(K, false);
        ok(E.sent.length === 1 && /복구/.test(E.sent[0]), '그 뒤 성공 = 복구 1통(종전 실패 알림의 짝)');
    }
    {
        const E = makeEnv(false), K = 'coupang_guide';
        await E.run(K, false, { last_status: 'ok', fail_count: null });
        ok(E.sent.length === 0 && E.rows.get(K).fail_count === 0, '직전 정상 + NULL → 성공 = 0통 · 횟수 0');
        await E.run(K, true); await E.run(K, true);
        ok(E.sent.length === 0, '그 뒤 실패 2 = 0통');
        await E.run(K, true);
        ok(E.sent.length === 1, '3번째 = 1통');
    }
    console.log('⑤ fail_count 칸이 없는 DB = 기록은 종전 쿼리로(저장 막힘 0)');
    {
        const E = makeEnv(true), K = 'order';
        await E.run(K, true, { last_status: 'ok' });
        ok(E.rows.get(K).last_status === 'fail' && E.rows.get(K).last_error === 'coupang_relay_error_504' && E.sent.length === 1, '칸 없음 = 종전 UPDATE 로 기록 · 네이버 1통');
        ok(E.queries.filter(q => /UPDATE/.test(q)).length === 2, 'UPDATE 2번(새 → 실패 → 종전)');
    }
    {
        const E = makeEnv(true), K = 'coupang_guide';
        await E.run(K, true, { last_status: 'ok' });
        ok(E.sent.length === 1 && /자동수집 실패 — coupang_relay_error_504$/.test(E.sent[0]), '칸 없음 + 쿠팡 1번째 실패 = 종전 꼴 1통(「연속」 글 없음)');
        await E.run(K, true);
        ok(E.sent.length === 1, '칸 없음 + 쿠팡 2번째 실패 = 더 안 옴(종전)');
        await E.run(K, false);
        ok(E.sent.length === 2 && /복구/.test(E.sent[1]), '칸 없음 + 쿠팡 성공 = 복구 1통(종전)');
        await E.run(K, false);
        ok(E.sent.length === 2, '칸 없음 + 연속 성공 = 더 안 옴');
    }
    {
        const E = makeEnv(true), K = 'qna';
        await E.run(K, true, { last_status: 'ok', interval_min: 3 });
        ok(E.sent.length === 1 && /자동수집 실패 — coupang_relay_error_504$/.test(E.sent[0]), '#1296 칸 없음 + 주기 3분 키 1번째 실패 = 종전 꼴 1통');
        await E.run(K, false);
        ok(E.sent.length === 2 && /복구/.test(E.sent[1]), '#1296 칸 없음 + 주기 3분 키 성공 = 복구 1통(종전)');
    }
    {
        const E = makeEnv(false), K = 'coupang_guide';
        E.rows.set(K, { key: K, last_status: 'ok', fail_count: 0 });
        const q0 = E.ctx.pool.query; let n = 0;
        E.ctx.pool.query = async (sql, p) => { n++; throw new Error('Connection terminated unexpectedly'); };
        let thrown = null;
        try { await E.ctx.finishCollect(Object.assign({}, E.rows.get(K)), { e: new Error('x') }, 0); } catch (e) { thrown = e; }
        E.ctx.pool.query = q0;
        ok(thrown && /Connection terminated/.test(thrown.message) && n === 1 && E.sent.length === 0, '칸과 무관한 DB 오류 = 폴백 없이 throw(쿼리 1번 · 알림 0)');
    }
    console.log('⑥ 늦게 끝남·판정표');
    {
        const E = makeEnv(false), K = 'coupang_guide';
        E.rows.set(K, { key: K, last_status: 'ok', fail_count: 0 });
        await E.ctx.finishCollect(Object.assign({}, E.rows.get(K)), { v: '끝' }, 7);
        ok(E.rows.get(K).last_error === '늦게 끝남(7분)' && E.rows.get(K).last_status === 'ok' && E.sent.length === 0, '늦게 끝난 정상 = 메모 · 알림 0(종전)');
        const d = E.ctx.collectAlertDecide;
        ok(d({ key: 'coupang_x', last_status: 'fail', fail_count: 2 }, 'fail').alert === 'fail', 'coupang_ 로 시작하는 새 키도 같은 규칙');
        ok(d({ key: 'coupon_expire_notify', last_status: 'ok', fail_count: 0 }, 'fail').alert === 'fail', 'coupon_ 은 쿠팡 아님 = 1번째 알림');
        ok(d({ key: 'coupang_guide', last_status: 'fail', fail_count: 'x' }, 'ok').alert === 'recover', '이상한 값 = NULL 처럼(직전 실패 → 복구 1통)');
    }
    console.log(`\n결과 ${pass}/${pass + fail}`);
    process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
