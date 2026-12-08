// #1398 검증 — 쿠팡 조회 504 대응 · 실DB·쿠팡 호출·서버 기동 0
//   ① 서버 파일에서 coupangCallWithRetry·coupangFriendlyError·naverFriendlyError 를 떼어 가짜 중계(naverRelay.callCoupang)로 실행(잠깐 쉬기 = 0ms)
//      GET 504 → 다시 시도 뒤 성공 / GET 504 연속 → 종전 횟수(5번 다시) 뒤 실패 / PATCH 504 → 다시 안 함 / 429·500·502·503 종전과 같음(GET·PATCH) / 200 = 1번
//   ② 오류 글: 쿠팡 504 · 쿠팡 그 밖(429·500·relay·상태 없음) · 네이버 길 naverFriendlyError 는 HEAD 와 글자까지 같음 · 쿠팡 화면 길이 coupangFriendlyError 를 씀
//   ③ public/final-order.js 실패 채널 판 = 안내 한 줄 있음 · 단추 순서(다시 → 없이 계속) · 실패 판정 줄(「⚠」) HEAD 와 같음
//   실행: node scripts/verify-1398-cp504.js
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm'), cp = require('child_process');
const ROOT = path.join(__dirname, '..');
const SV = path.join(ROOT, ['server', 'js'].join('.'));
const LF = t => t.replace(/\r\n/g, '\n');   // 작업본 CRLF ↔ git show LF
const src = LF(fs.readFileSync(SV, 'utf8'));
let pass = 0, fail = 0; const ok = (c, m, d) => { c ? pass++ : fail++; console.log((c ? '  ✅ ' : '  ❌ ') + m + (c || d == null ? '' : ' — ' + JSON.stringify(d).slice(0, 300))); };
function fnText(s, name) {   // 「function name(」 부터 짝 맞는 닫는 중괄호까지
    const i = s.indexOf((s.includes('async function ' + name + '(') ? 'async function ' : 'function ') + name + '(');
    if (i < 0) throw new Error(name + ' 없음');
    let j = s.indexOf('{', i), dep = 0;
    for (let k = j; k < s.length; k++) { if (s[k] === '{') dep++; else if (s[k] === '}') { dep--; if (!dep) return s.slice(i, k + 1); } }
    throw new Error(name + ' 끝 못 찾음');
}
const headSrc = LF(cp.execFileSync('git', ['show', 'HEAD:' + path.basename(SV)], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 << 20 }));
(async () => {
    console.log('① 다시 시도');
    let plan = [], calls = [];
    const ctx = {
        naverRelay: { callCoupang: async (req) => { calls.push(req.method); const st = plan.shift(); if (st === 200 || st === undefined) return { data: [] }; const e = new Error('x'); e.status = st; e.data = {}; throw e; } },
        setTimeout: (f) => setImmediate(f), Promise, Math, String, JSON, Error,
    };
    vm.createContext(ctx);
    vm.runInContext([fnText(src, 'coupangCallWithRetry'), fnText(src, 'naverFriendlyError'), fnText(src, 'coupangFriendlyError'),
        'this.call = coupangCallWithRetry; this.cfe = coupangFriendlyError; this.nfe = naverFriendlyError;'].join('\n'), ctx);
    const run = async (method, seq) => { plan = seq.slice(); calls = []; try { await ctx.call({ method, path: '/p' }); return { ok: true, n: calls.length }; } catch (e) { return { ok: false, st: e.status, n: calls.length }; } };
    let r;
    r = await run('GET', [504, 200]); ok(r.ok && r.n === 2, 'GET 504 → 다시 시도 뒤 성공(2번 부름)', r);
    r = await run('GET', [504, 504, 504, 200]); ok(r.ok && r.n === 4, 'GET 504 세 번 → 넷째 성공', r);
    r = await run('GET', [504, 504, 504, 504, 504, 504, 504]); ok(!r.ok && r.st === 504 && r.n === 6, 'GET 504 연속 → 6번(다시 5번) 뒤 실패 = 종전 횟수', r);
    r = await run('PATCH', [504, 200]); ok(!r.ok && r.st === 504 && r.n === 1, 'PATCH 504 → 다시 안 함(1번)', r);
    r = await run('POST', [504, 200]); ok(!r.ok && r.n === 1, 'POST 504 → 다시 안 함', r);
    r = await run(undefined, [504, 200]); ok(r.ok && r.n === 2, 'method 없음(GET 취급) 504 → 다시', r);
    for (const st of [429, 500, 502, 503]) {
        r = await run('GET', [st, 200]); ok(r.ok && r.n === 2, `GET ${st} → 다시(종전)`, r);
        r = await run('PATCH', [st, 200]); ok(r.ok && r.n === 2, `PATCH ${st} → 다시(종전과 같음)`, r);
        r = await run('GET', Array(7).fill(st)); ok(!r.ok && r.n === 6, `GET ${st} 연속 → 6번 뒤 실패(종전)`, r);
    }
    for (const st of [400, 401, 404]) { r = await run('GET', [st, 200]); ok(!r.ok && r.n === 1, `GET ${st} → 다시 안 함(종전)`, r); }
    r = await run('GET', [200]); ok(r.ok && r.n === 1, '200 → 1번', r);
    // 간격·횟수 문자 대조(종전 1000·2^n · attempt < 5)
    const body = fnText(src, 'coupangCallWithRetry');
    ok(/attempt < 5\) \{ await sleep\(1000 \* Math\.pow\(2, attempt\)\)/.test(body), '간격·횟수 글자 그대로(1초·2배 · 5번)');

    console.log('② 오류 글');
    const E = (st, data, msg) => Object.assign(new Error(msg || 'e'), { status: st, data: data || {} });
    let m = ctx.cfe(E(504)); ok(m.ok === false && m.message === '쿠팡 응답 지연(504) — 잠시 뒤 다시 불러와 주세요.', '쿠팡 504 글', m);
    m = ctx.cfe(E(429)); ok(m.ok === false && /^쿠팡 호출 제한\(429\)/.test(m.message) && !/네이버/.test(m.message), '쿠팡 429 = 「쿠팡」 글', m);
    m = ctx.cfe(E(500, { a: 1 })); ok(m.ok === false && m.message === '쿠팡 API 오류 500 (경로/권한/IP 확인).' && m.detail === '{"a":1}', '쿠팡 500 = 「쿠팡 API 오류」 · detail 그대로', m);
    m = ctx.cfe(Object.assign(new Error('relay_unreachable: x'), {})); ok(m.ok === false && /^중계서버에 연결할 수 없습니다/.test(m.message), '중계 끊김 = 종전 글', m);
    m = ctx.cfe(new Error('boom')); ok(m.ok === false && m.message === '오류: boom', '상태 없음 = 종전 글', m);
    m = ctx.cfe(E(403, { error: 'path_not_allowed', method: 'GET', path: '/p' })); ok(m.need_relay_update === true, '403 path_not_allowed 칸 그대로', m);
    m = ctx.nfe(E(504)); ok(m.message === '네이버 API 오류 504 (경로/권한/IP 확인).', '네이버 길 504 = 종전 글 그대로', m);
    ok(fnText(src, 'naverFriendlyError') === fnText(headSrc, 'naverFriendlyError'), 'naverFriendlyError = HEAD 와 글자까지 같음');
    const r0 = src.indexOf("app.get('/api/agent-office/coupang/invoice-orders'"), route = src.slice(r0, src.indexOf('\n});', r0));
    ok(/res\.json\(coupangFriendlyError\(err\)\)/.test(route) && !/naverFriendlyError/.test(route), '쿠팡 조회 화면 길 = coupangFriendlyError');
    const nCount = s => (s.match(/naverFriendlyError\(/g) || []).length;
    const c0 = src.indexOf("app.get('/api/agent-office/coupang/canceled-since'"), croute = src.slice(c0, src.indexOf('\n});', c0));
    ok(c0 > 0 && /res\.json\(coupangFriendlyError\(err\)\)/.test(croute) && !/naverFriendlyError/.test(croute), '쿠팡 취소 재확인 길(canceled-since) = coupangFriendlyError');
    ok(nCount(src) === nCount(headSrc) - 2 + 1, 'naverFriendlyError 부르는 곳 = 쿠팡 길 2곳만 빠지고(새 함수 안 1곳) 나머지 그대로', { now: nCount(src), head: nCount(headSrc) });
    m = ctx.cfe({ status: 400, message: 'since를 ISO 시각으로 주세요' }); ok(m.ok === false && m.message === '쿠팡 API 오류 400 (경로/권한/IP 확인).', 'canceled-since 의 400(맨 객체) = 쿠팡 글 · 죽지 않음', m);

    console.log('②-2 자동 송장 바깥 다시 불러오기(invoice-auto.js)');
    const IA = LF(fs.readFileSync(path.join(ROOT, 'invoice-auto.js'), 'utf8'));
    const fb = IA.slice(IA.indexOf('    const FETCH_RETRY = '), IA.indexOf('    let _busy'));
    const fetchers = {}; let fcalls = 0, fplan = [];
    for (const ch of ['naver', 'coupang', 'cafe24']) fetchers[ch] = async () => { fcalls++; const v = fplan.shift(); if (v) throw v; return { rows: [] }; };
    const fetchOnce = new Function('d', 'fetchers', fb + '; return fetchOnce;')({ fetchRetryMs: 0 }, fetchers);
    const fr = async (ch, seq) => { fplan = seq.slice(); fcalls = 0; try { const x = await fetchOnce(ch, 30); return { ok: true, n: fcalls, retried: x.retried }; } catch (e) { return { ok: false, n: fcalls }; } };
    const SE = (msg, st) => Object.assign(new Error(msg), { status: st });
    let q = await fr('coupang', [SE('coupang_relay_error_504', 504)]); ok(!q.ok && q.n === 1, '쿠팡 504 = 바깥 다시 안 함(최악 = 안쪽 31초 · 화면 180초 안)', q);
    q = await fr('coupang', [new Error('relay_unreachable: timeout')]); ok(q.ok && q.n === 2, '쿠팡 못 닿음 = 바깥 다시 1번(종전)', q);
    q = await fr('naver', [SE('naver_relay_error_504', 504)]); ok(q.ok && q.n === 2, '네이버 504 = 바깥 다시 1번(종전)', q);
    q = await fr('cafe24', [new Error('socket hang up')]); ok(q.ok && q.n === 2, '자사몰 끊김 = 바깥 다시 1번(종전)', q);
    const iaHead = LF(cp.execFileSync('git', ['show', 'HEAD:invoice-auto.js'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 << 20 }));
    const strip3 = s => s.split('\n').filter(l => !/innerRetried/.test(l) && !/^    \/\/   바깥 1번은 안쪽이/.test(l) && !/^    \/\/ #1398 쿠팡 중계 응답 오류/.test(l)).join('\n');
    const headFetchLine = iaHead.split('\n').find(l => l.includes('catch (e) { if (!FETCH_RETRY.test('));
    ok(strip3(IA) === strip3(iaHead).split('\n').filter(l => l !== headFetchLine).join('\n'),'invoice-auto.js 그 밖 줄 무변경(fetchOnce catch 한 줄 + 새 함수만)');

    console.log('③ 최종발주 실패 채널 판');
    const FO = path.join(ROOT, 'public', 'final-order.js');
    const fo = LF(fs.readFileSync(FO, 'utf8')), foHead = LF(cp.execFileSync('git', ['show', 'HEAD:public/final-order.js'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 << 20 }));
    const line = fo.split('\n').find(l => l.includes('data-fo-load="skip"')) || '';
    ok(line.includes('없이 계속하면 오늘 그 채널 주문은 내일 발주로 넘어가요.'), '안내 한 줄 있음');
    ok(line.indexOf('data-fo-load="retry"') >= 0 && line.indexOf('data-fo-load="retry"') < line.indexOf('data-fo-load="skip"') && line.indexOf('data-fo-load="skip"') < line.indexOf('결과 파일에 들어가지 않아요'), '단추 순서(다시 → 없이 계속) · 종전 안내 그대로');
    ok(/\$\{all \? '' : `<p class="fo-hint">없이 계속하면/.test(line), '모두 실패(없이 계속 단추 없음)면 안내도 안 나옴');
    const judgeLine = s => s.split('\n').find(l => l.includes("st.chState[ch] = /^⚠/.test(msg)")) || null;
    ok(judgeLine(fo) && judgeLine(fo) === judgeLine(foHead), '실패 판정 줄(「⚠」) HEAD 와 같음');
    const strip = s => s.split('\n').filter(l => !l.includes('data-fo-load="skip"')).join('\n');
    ok(strip(fo) === strip(foHead), 'final-order.js 그 밖 줄 무변경');

    console.log(`\n결과: ${pass} 통과 / ${fail} 실패`);
    process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
