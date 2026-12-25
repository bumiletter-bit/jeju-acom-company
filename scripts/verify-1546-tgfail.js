// #1546-B 검증 — 텔레그램 실패 기록(telegram_fail)에 끊긴 이유·알림 갈래·걸린 시간 더하기
//   떼어 실행: server.js 에서 notifyTelegram 과 도우미만 잘라 가짜 fetch·가짜 writeAudit 로 돌림.
//   실DB·실텔레그램·server.js 기동 = 0 (네트워크 호출 없음 · 쓰기 없음). 실행: node scripts/verify-1546-tgfail.js
//   비교 기준 = git HEAD 의 notifyTelegram(반환값·호출 횟수가 종전과 같은지). HEAD 가 이미 새 판이면 BASE1546=<커밋> 으로 옛 판을 지정.
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const ROOT = path.join(__dirname, '..');
const cur = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
let base = '';
try { base = execFileSync('git', ['show', (process.env.BASE1546 || 'HEAD') + ':server.js'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 28 }); } catch (_) { base = ''; }

let pass = 0, fail = 0;
const ok = (c, name, extra) => { if (c) pass++; else { fail++; console.log('  ✗ ' + name + (extra ? ' — ' + extra : '')); } };

function cut(src, withHelpers) {
    const a = withHelpers ? src.indexOf('const TG_FAIL_BOXES') : src.indexOf('async function notifyTelegram(text, opts) {');
    const b = src.indexOf('// 지시 #11: 자가점검', a);
    if (a < 0 || b < 0) return null;
    return src.slice(a, b);
}
const TOKEN = '123456789:AAfake_TOKEN-for-verify';
function build(code, fetchImpl) {
    const audits = [], calls = [];
    const env = { TELEGRAM_BOT_TOKEN: TOKEN };
    const fakeFetch = (url, o) => { calls.push({ url, body: o && o.body }); return fetchImpl(calls.length, url, o); };
    const fakeTimeout = (fn) => { Promise.resolve().then(fn); return 0; };   // 5초 기다림을 건너뜀(순서는 그대로)
    const f = new Function('fetch', 'writeAudit', 'telegramChatId', 'tgMask', 'tgPlain', 'TG_TIMEOUT_MS', 'process', 'setTimeout', 'AbortSignal',
        code + '\nreturn { notifyTelegram, tgFailCause: typeof tgFailCause === "function" ? tgFailCause : null, tgFailKind: typeof tgFailKind === "function" ? tgFailKind : null, tgErrText: typeof tgErrText === "function" ? tgErrText : null };');
    const api = f(fakeFetch, a => { audits.push(a); return Promise.resolve(); }, async () => '999', (t, m) => String(t || '').slice(0, m || 400),
        h => String(h || '').replace(/<\/?b>/g, ''), 10000, { env }, fakeTimeout, { timeout: () => undefined });
    return { api, audits, calls, env };
}
const errWithCause = (cause) => { const e = new TypeError('fetch failed'); e.cause = cause; return e; };
const CASES = {
    ENOTFOUND: () => Promise.reject(errWithCause(Object.assign(new Error('getaddrinfo ENOTFOUND api.telegram.org'), { code: 'ENOTFOUND', errno: -3008, syscall: 'getaddrinfo', hostname: 'api.telegram.org' }))),
    timeout: () => Promise.reject(Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' })),
    aggregate: () => Promise.reject(errWithCause(Object.assign(new Error(''), { name: 'AggregateError', code: 'ETIMEDOUT', errors: [
        Object.assign(new Error('connect ETIMEDOUT 149.154.167.220:443'), { code: 'ETIMEDOUT', syscall: 'connect', address: '149.154.167.220' }),
        Object.assign(new Error('connect ENETUNREACH 2001:67c:4e8:f004::9:443'), { code: 'ENETUNREACH', syscall: 'connect', address: '2001:67c:4e8:f004::9' })] }))),
    http500: () => Promise.resolve({ ok: false, status: 500 }),
    tokenInMsg: () => Promise.reject(new Error('request to https://api.telegram.org/bot' + TOKEN + '/sendMessage failed')),
    success: () => Promise.resolve({ ok: true, status: 200 }),
    firstFailThenOk: (n) => n === 1 ? Promise.reject(errWithCause({ code: 'ECONNRESET' })) : Promise.resolve({ ok: true, status: 200 }),
    html400ThenOk: (n) => Promise.resolve(n === 1 ? { ok: false, status: 400 } : { ok: true, status: 200 }),
};
const TEXT_QNA = '🟩 상품문의 · 답변완료\n<b>상품</b> 시험상품\n<b>문의</b> 홍길동 010-1234-5678 주문 2026122512345678 언제 오나요';
const TEXT_RED = '🟥 <b>확인 필요</b> · 네이버톡톡(봇이 답 못함)\n톡톡 #12345 · 12/25 22:06\n<b>손님</b> 김아무개 01098765432';
const TEXT_PLAIN = '김아무개 010-2222-3333 손님이 보낸 글 그대로';

(async () => {
    const curCode = cut(cur, true), baseCode = base ? (cut(base, true) || cut(base, false)) : null;
    ok(!!curCode, '지금 server.js 에서 새 판 블록을 잘라냄');
    if (!curCode) { console.log(`\n결과 ${pass}/${pass + fail}`); process.exit(1); }
    ok(!!baseCode, '비교 기준(HEAD) notifyTelegram 을 잘라냄');

    // 1) 갈래마다 반환값·호출 횟수 = 종전과 같음 · 실패 갈래는 audit 1줄
    for (const [name, impl] of Object.entries(CASES)) {
        for (const opts of [undefined, { html: true, keepNums: true }]) {
            const tag = name + (opts ? '(html)' : '');
            const n = build(curCode, impl), r = await n.api.notifyTelegram(opts ? TEXT_RED : TEXT_QNA, opts);
            if (baseCode) {
                const o = build(baseCode, impl), r0 = await o.api.notifyTelegram(opts ? TEXT_RED : TEXT_QNA, opts);
                ok(r === r0, tag + ' 반환값 종전과 같음', r + ' vs ' + r0);
                ok(n.calls.length === o.calls.length, tag + ' fetch 호출 횟수 같음', n.calls.length + ' vs ' + o.calls.length);
                ok(JSON.stringify(n.calls) === JSON.stringify(o.calls), tag + ' 보낸 주소·본문 같음');
                ok(n.audits.length === o.audits.length, tag + ' audit 줄 수 같음');
                if (n.audits.length && o.audits.length) {
                    const a = n.audits[0], b = o.audits[0];
                    ok(a.action === b.action && a.targetType === b.targetType && a.source === b.source, tag + ' audit 머리 칸 같음');
                    ok(a.changes.after.retried === true && (name === 'tokenInMsg' || (a.changes.after.error === b.changes.after.error && a.changes.after.first_error === b.changes.after.first_error)), tag + ' 종전 세 칸(error·retried·first_error) 같음');
                }
            }
            const failing = !['success', 'firstFailThenOk', 'html400ThenOk'].includes(name);
            ok(r === (failing ? 'failed' : 'sent'), tag + ' 반환 = ' + (failing ? 'failed' : 'sent'), String(r));
            ok(n.audits.length === (failing ? 1 : 0), tag + ' audit ' + (failing ? 1 : 0) + '줄');
            if (failing) {
                const af = n.audits[0].changes.after, js = JSON.stringify(n.audits[0]);
                ok(!js.includes(TOKEN) && !/bot[0-9]+:[A-Za-z0-9_-]+/.test(js), tag + ' 토큰 꼴 없음');
                ok(!/홍길동|김아무개|010|1234|5678|98765432|시험상품|12345/.test(js), tag + ' 손님 글·번호·줄번호 없음', js);
                ok(Array.isArray(af.ms) && af.ms.length === 2 && af.ms.every(x => Number.isInteger(x) && x >= 0), tag + ' ms = [첫 시도, 재시도]');
                ok(typeof af.kind === 'string' && af.kind.length <= 40, tag + ' kind 글');
                ok(af.kind === (opts ? '🟥 확인 필요 톡톡' : '🟩 답변완료 상품문의'), tag + ' kind 값', af.kind);
                const want = { ENOTFOUND: 'ENOTFOUND getaddrinfo api.telegram.org', timeout: 'TimeoutError', http500: null, tokenInMsg: null,
                    aggregate: 'ETIMEDOUT / ETIMEDOUT connect 149.154.167.220 / ENETUNREACH connect 2001:67c:4e8:f004::9' }[name];
                ok(af.cause === want && af.first_cause === want, tag + ' cause 값', JSON.stringify(af.cause));
                ok(af.cause == null || af.cause.length <= 120, tag + ' cause 120자 안');
                if (name === 'tokenInMsg') ok(af.error.includes('bot***') && af.first_error.includes('bot***'), tag + ' 오류 글의 토큰 가림');
            }
        }
    }
    // 2) 꺼짐·토큰 없음 = 종전 값
    { const n = build(curCode, CASES.success); n.env.TELEGRAM_NOTIFY = 'off'; ok(await n.api.notifyTelegram('x') === 'off' && n.calls.length === 0, '꺼짐 = off · 호출 0'); }
    { const n = build(curCode, CASES.success); delete n.env.TELEGRAM_BOT_TOKEN; ok(await n.api.notifyTelegram('x') === 'no-token' && n.calls.length === 0, '토큰 없음 = no-token · 호출 0'); }
    // 3) 도우미 낱개
    const h = build(curCode, CASES.success).api;
    ok(h.tgFailKind(TEXT_PLAIN) === 'etc', '머리 낱말 없으면 etc', h.tgFailKind(TEXT_PLAIN));
    ok(h.tgFailKind('🟥 반품 요청 · 김아무개 010-1111-2222') === '🟥 반품', '반품 머리에서 이름·번호 안 나감', h.tgFailKind('🟥 반품 요청 · 김아무개 010-1111-2222'));
    ok(h.tgFailKind('🟩 <b>송장 안내함</b> · 네이버톡톡 #9999 · 2건') === '🟩 송장 안내함 톡톡', '송장 안내함', h.tgFailKind('🟩 <b>송장 안내함</b> · 네이버톡톡 #9999 · 2건'));
    ok(h.tgFailKind('⚠️ 상품문의 자동 게시 실패 2건') === '⚠️ 상품문의 실패', '평문 경고', h.tgFailKind('⚠️ 상품문의 자동 게시 실패 2건'));
    ok(h.tgFailKind(null) === 'etc' && h.tgFailKind('') === 'etc', '빈 글 = etc');
    ok(h.tgFailKind('첫 줄\n🟥 확인 필요') === 'etc', '둘째 줄은 안 봄');
    ok(h.tgFailCause(null) === null && h.tgFailCause(new Error('HTTP 500')) === null && h.tgFailCause('글') === null, 'cause 없으면 null');
    ok(h.tgFailCause(errWithCause({ code: 'https://api.telegram.org/bot' + TOKEN, hostname: '손님 글 010' })) === null, '꼴이 안 맞는 값(주소·한글·빈칸)은 버림');
    ok(h.tgFailCause(errWithCause({ code: 'UND_ERR_CONNECT_TIMEOUT', name: 'ConnectTimeoutError' })) === 'UND_ERR_CONNECT_TIMEOUT', 'undici 연결 시간 초과 코드');
    ok(h.tgFailCause(errWithCause({ get code() { throw new Error('x'); } })) === null, 'cause 읽다 던져도 null');
    ok(h.tgErrText(new Error('a bot1:b_c-d e'), 120) === 'a bot*** e' && h.tgErrText('x'.repeat(300), 80).length === 80, 'tgErrText 가림·자름');
    // 4) 손댄 범위 = notifyTelegram 블록뿐
    if (base) {
        const strip = s => { const a = s.indexOf('// #1546 텔레그램 실패 기록'); const a2 = a >= 0 ? a : s.indexOf('async function notifyTelegram(text, opts) {'); const b = s.indexOf('// 지시 #11: 자가점검', a2); return s.slice(0, a2) + s.slice(b); };
        ok(strip(cur) === strip(base), 'server.js 의 그 밖 줄은 기준과 같음');
        ok((cur.match(/tgFailKind\(|tgFailCause\(|tgErrText\(/g) || []).length === 8, '새 도우미 쓰는 곳 = 정의 3 + 실패 기록 5', String((cur.match(/tgFailKind\(|tgFailCause\(|tgErrText\(/g) || []).length));
    }
    console.log(`\n결과 ${pass}/${pass + fail}`);
    process.exit(fail ? 1 : 0);
})().catch(e => { console.error('검증 자체 오류:', e); process.exit(1); });
