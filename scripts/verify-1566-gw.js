// #1566 문자 앱(SMSGate) 실패 → 알리고 대체 발신 검증 — 실발신 0 · 실DB 0 · 실 알림 0
//   장착 = sms/index.js 를 가짜 deps(가짜 pool·가짜 sendLms)로 띄우고 전역 fetch 를 가짜 응답으로 바꿔
//          보내기(_gwSend)의 실패 가름 · 알리고 대체(_aligoSend) · 유효 시간 뒤 정리(_sweepStuck) · 폰 실패 신호(_handleSent)를 부른다.
//   가짜 주소 = SMSGATE_API_BASE 를 없는 호스트로(가짜가 빠져도 실서비스에 안 닿게)
//   실행: node scripts/verify-1566-gw.js   (끝 줄 「n/n」)
process.env.SMSGATE_USER = 'u'; process.env.SMSGATE_PASS = 'p'; process.env.SMSGATE_API_BASE = 'http://gw.invalid/3rdparty/v1';
const fs = require('fs'), path = require('path');
const mount = require('../sms/index.js');
let pass = 0, fail = 0; const ok = (c, m, d) => { c ? pass++ : fail++; console.log((c ? '  ✅ ' : '  ❌ ') + m + (!c && d != null ? ' — ' + String(d).slice(0, 300) : '')); };
const realFetch = global.fetch;
const res = (status, body) => ({ status, ok: status >= 200 && status < 300, text: async () => typeof body === 'string' ? body : JSON.stringify(body || {}) });
const abortErr = () => { const e = new Error('This operation was aborted'); e.name = 'AbortError'; return e; };
const netErr = code => { const e = new TypeError('fetch failed'); if (code) e.cause = { code }; return e; };
const row = id => ({ id, thread_id: 900 + id, body: '검증 글 ' + id, phone_digits: '09991566001', state: 'sending', gateway_id: 'akk-' + id });
// opt: lms(알리고 가짜 응답 · null = 길 없음 · 'throw') · claim(줄 집기 성공 여부) · waitRows(유효 시간 지난 모름 줄) · own(gateway_id 로 찾는 줄)
function build(opt = {}) {
    const calls = [], lms = [], audits = [], sql = [], claimed = new Set();
    const pool = { query: async (s, params) => {
        const q = String(s).replace(/\s+/g, ' '); sql.push({ q, params });
        if (/SET fail_reason = 'aligo_try' WHERE id = \$1 AND state = 'sending' AND fail_reason IS DISTINCT FROM 'aligo_try' RETURNING id/.test(q)) { if (opt.claim === false || claimed.has(params[0])) return { rows: [], rowCount: 0 }; claimed.add(params[0]); return { rows: [{ id: params[0] }], rowCount: 1 }; }   // 실DB 처럼 한 번만 집힘
        if (/m\.fail_reason = 'gw_wait' AND m\.sent_at < now\(\)/.test(q)) return { rows: (opt.waitRows || []).slice(), rowCount: (opt.waitRows || []).length };
        if (/WHERE m\.gateway_id = \$1 AND m\.direction = 'out'/.test(q)) return opt.own ? { rows: [opt.own], rowCount: 1 } : { rows: [], rowCount: 0 };
        return { rows: [], rowCount: 0 };
    } };
    const deps = {
        testMode: true, pool, authMiddleware: (q, r, n) => n(), naverCfgGet: async () => opt.cfg || null, naverCfgSet: async () => { }, stateMerge: async () => { },
        writeAudit: async a => { audits.push(a); }, createNotification: async () => { }, notifyTelegram: async () => { },
        loadShippingHolidayInfo: async () => ({ set: new Set(), arriveOff: new Set(), reasons: new Map() }), qnaGenerate: async () => ({ answer: '', used: [] }), cjTrack: null, deliveryUpsertStatus: null,
        log: { log() { }, error() { } },
    };
    if (opt.lms !== null) deps.sendLms = async a => { lms.push(a); if (opt.lms === 'throw') throw new Error('aligo down'); return opt.lms || { mode: 'real', status: 'sent', mid: '1' }; };
    const sms = mount(new Proxy({}, { get: () => () => { } }), deps);
    let script = [];
    global.fetch = async (url, o) => { calls.push({ url: String(url), id: o && o.body ? JSON.parse(o.body).id : null }); const step = script.length > 1 ? script.shift() : script[0]; if (step instanceof Error) throw step; return step; };
    return { sms, calls, lms, audits, sql, has: re => sql.some(x => re.test(x.q)), play: s => { script = s.slice(); calls.length = 0; } };
}
const send = async (h, id) => { try { return { r: await h.sms._gwSend('09991566001', '검증 글', id, 600, 0) }; } catch (e) { return { e }; } };
(async () => {
    console.log('① 보내기: 성공·409 = 그대로 · 자동 재시도 없음(한 번만 부름)');
    let h = build(); h.play([res(202, { id: 'a1' })]); let o = await send(h, 'a1'); ok(!!o.r && h.calls.length === 1, '202 = 성공 · 호출 1번');
    h.play([res(409, {})]); o = await send(h, 'a2'); ok(!!o.r && o.r.dup === true, '409 = 이미 들어감 → 성공 처리');

    console.log('② 보내기: 실패 가름 — 확실히 안 나감(sure) / 나갔는지 모름(unknown)');
    for (const st of [521, 522, 523, 525, 526, 530, 400, 401, 404]) { h.play([res(st, 'x')]); o = await send(h, 's' + st); ok(!!o.e && o.e.gwFail === 'sure' && h.calls.length === 1, st + ' = sure · 호출 1번', o.e && o.e.gwFail); }
    for (const st of [500, 502, 503, 504, 520, 524, 527]) { h.play([res(st, 'x')]); o = await send(h, 'u' + st); ok(!!o.e && o.e.gwFail === 'unknown' && h.calls.length === 1, st + ' = unknown · 호출 1번', o.e && o.e.gwFail); }
    h.play([abortErr()]); o = await send(h, 't1'); ok(!!o.e && o.e.gwFail === 'unknown' && h.calls.length === 1, '시간 초과 = unknown · 다시 안 부름(종전 「1번 더」 없음)', h.calls.length);
    h.play([netErr()]); o = await send(h, 't2'); ok(!!o.e && o.e.gwFail === 'unknown', '응답 끊김(까닭 모름) = unknown');
    h.play([netErr('UND_ERR_SOCKET')]); o = await send(h, 't3'); ok(!!o.e && o.e.gwFail === 'unknown', '소켓 끊김 = unknown');
    for (const c of ['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'UND_ERR_CONNECT_TIMEOUT']) { h.play([netErr(c)]); o = await send(h, 'n' + c); ok(!!o.e && o.e.gwFail === 'sure', c + '(연결 자체 실패) = sure', o.e && o.e.gwFail); }
    h.play([res(525, 'x')]); o = await send(h, 'm1'); ok(/^gateway 525/.test(o.e.message), '오류 글 머리 = 종전 꼴(gateway 525 …)', o.e.message);

    console.log('③ 알리고 대체: 줄을 먼저 집고 → 보냄 → 발송완료 + 표식 via_aligo + 감사 기록 1줄');
    h = build(); let r1 = await h.sms._aligoSend(row(1));
    ok(r1 === true && h.lms.length === 1, '알리고 1통', h.lms.length);
    ok(h.lms[0].receiver === '09991566001' && h.lms[0].message === '검증 글 1' && h.lms[0].subject === '제주아꼼이네', '같은 글 · 제목 「제주아꼼이네」', JSON.stringify(h.lms[0]));
    const iClaim = h.sql.findIndex(x => /fail_reason = 'aligo_try'/.test(x.q)), iDone = h.sql.findIndex(x => /SET state = 'sent', sent_at = now\(\), fail_reason = 'via_aligo'/.test(x.q));
    ok(iClaim >= 0 && iDone > iClaim, '집기(aligo_try) → 끝(via_aligo) 순서', iClaim + ' ' + iDone);
    ok(h.audits.length === 1 && h.audits[0].targetType === 'sms_via_aligo' && !/0999|검증 글/.test(JSON.stringify(h.audits[0])), '감사 기록 1줄 · 번호·본문 없음', JSON.stringify(h.audits));
    h = build({ claim: false }); r1 = await h.sms._aligoSend(row(2)); ok(r1 === true && h.lms.length === 0, '🔴 줄이 이미 끝남(폰 「보냄」 신호가 먼저 옴) = 알리고 0', h.lms.length);

    console.log('④ 알리고도 실패 = false(부른 쪽이 종전 「보내지 못함」)');
    h = build({ lms: { mode: 'real', status: 'failed', error: 'x' } }); r1 = await h.sms._aligoSend(row(3)); ok(r1 === false && !h.has(/via_aligo/), '알리고 실패 응답 = false · 표식 없음');
    h = build({ lms: { mode: 'dry-run', status: 'switch-off' } }); r1 = await h.sms._aligoSend(row(4)); ok(r1 === false && !h.has(/via_aligo/), '알리고 스위치 꺼짐(dry-run) = false');
    h = build({ lms: 'throw' }); r1 = await h.sms._aligoSend(row(5)); ok(r1 === true && h.sql.some(x => /SET state = 'failed', fail_reason = \$2/.test(x.q) && x.params[1] === 'aligo_unknown') && !h.has(/via_aligo/), '🔴 알리고 응답 끊김 = 「보내지 못함」 단정 아님 → 표식 aligo_unknown(확인 필요)', JSON.stringify(h.sql.map(x => x.params)));
    h = build(); const two = await Promise.all([h.sms._aligoSend(row(7)), h.sms._aligoSend(row(7))]); ok(h.lms.length === 1 && two[0] === true && two[1] === true, '🔴 같은 줄을 두 곳이 동시에 집음 = 알리고 1통', h.lms.length);
    await h.sms._aligoSend(row(7)); ok(h.lms.length === 1, '이미 집힌 줄을 또 부름 = 알리고 0');
    h = build({ lms: null }); r1 = await h.sms._aligoSend(row(6)); ok(r1 === false && h.sql.length === 0, '알리고 길이 안 붙은 장착(다른 검증들) = 아무것도 안 함');

    console.log('⑤ 유효 시간 뒤 정리: 「나갔는지 모름」 줄만 알리고로 · 옛 실패 줄은 안 주움');
    h = build({ waitRows: [row(11), row(12)] }); await h.sms._sweepStuck();
    ok(h.lms.length === 2, '모름 줄 2 = 알리고 2통', h.lms.length);
    const wq = h.sql.find(x => /m\.fail_reason = 'gw_wait' AND m\.sent_at < now\(\)/.test(x.q));
    ok(!!wq && /m\.state = 'sending' AND m\.fail_reason = 'gw_wait'/.test(wq.q) && wq.params[0] === 660, '고르는 조건 = 보내는 중 + gw_wait + 유효 600초(기본) + 여유 60초(실패·취소 줄은 조건 밖)', wq && JSON.stringify(wq.params));
    h = build({ cfg: { ttl_sec: 60 }, waitRows: [row(14)] }); await h.sms._sweepStuck(); const wq2 = h.sql.find(x => /m\.fail_reason = 'gw_wait' AND m\.sent_at < now\(\)/.test(x.q)), lq2 = h.sql.find(x => /fail_reason = 'no_result' WHERE direction = 'out' AND state = 'sending' AND sent_at IS NOT NULL/.test(x.q));
    ok(!!wq2 && wq2.params[0] === 120 && h.lms.length === 1, '#1568 설정 유효 60초 = 넘긴 뒤 120초(2분)에 알리고 1번', wq2 && JSON.stringify(wq2.params));
    ok(!!lq2 && lq2.params[0] === 660, '#1568 유효 60초일 때 평소 줄의 「보낸 결과가 안 와요」 = 유효 + 10분(660초 · 식 그대로)', lq2 && JSON.stringify(lq2.params));
    h = build({ cfg: { ttl_sec: 60 }, own: Object.assign(row(15), { fail_reason: 'gw_wait' }), waitRows: [] }); await h.sms._handleSent({ gateway_id: 'akk-15', state: 'sent' }); await h.sms._sweepStuck(); ok(h.lms.length === 0, '#1568 확인 중 줄에 폰 「보냄」 신호가 유효 시간 안에 늦게 옴 = 알리고 0', h.lms.length);
    h = build({ waitRows: [row(13)], lms: { mode: 'real', status: 'failed' } }); await h.sms._sweepStuck(); ok(h.has(/SET state = 'failed', fail_reason = \$2 WHERE id = \$1/), '알리고도 실패 = 「보내지 못함」으로');
    h = build({ waitRows: [] }); await h.sms._sweepStuck(); ok(h.lms.length === 0, '모름 줄 0 = 알리고 0');

    console.log('⑥ 폰 신호: 「실패」 = 알리고로 · 「보냄」 = 알리고 0');
    h = build({ own: row(21) }); let hs = await h.sms._handleSent({ gateway_id: 'akk-21', state: 'failed', reason: 'expired' });
    ok(h.lms.length === 1 && hs && hs.via === 'aligo', '폰 실패 신호 = 알리고 1통', JSON.stringify(hs));
    h = build({ own: row(22) }); hs = await h.sms._handleSent({ gateway_id: 'akk-22', state: 'sent' }); ok(h.lms.length === 0 && hs && hs.state === 'sent', '폰 「보냄」 신호 = 알리고 0', JSON.stringify(hs));
    h = build({ own: Object.assign(row(23), { state: 'failed' }) }); hs = await h.sms._handleSent({ gateway_id: 'akk-23', state: 'failed' }); ok(h.lms.length === 0, '이미 실패로 끝난 줄(옛 줄)의 실패 신호 = 알리고 0');
    h = build({ own: row(24), lms: { mode: 'real', status: 'failed' } }); hs = await h.sms._handleSent({ gateway_id: 'akk-24', state: 'failed' }); ok(hs && hs.state === 'failed' && !hs.via, '폰 실패 + 알리고도 실패 = 종전 「보내지 못함」', JSON.stringify(hs));

    console.log('⑦ 코드 자리(글자로 확인)');
    const src = fs.readFileSync(path.join(__dirname, '..', 'sms', 'index.js'), 'utf8'), ui = fs.readFileSync(path.join(__dirname, '..', 'public', 'ao-desk.js'), 'utf8'), sv = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
    ok(/if \(e && e\.gwFail === 'unknown'\) \{[^\n]*\r?\n\s+await pool\.query\(`UPDATE sms_messages SET state = 'sending', sent_at = now\(\), fail_reason = 'gw_wait' WHERE id = \$1 AND state IN \('sending', 'queued'\)`/.test(src), '발송 틱: 모름 = 보내는 중 + gw_wait(알리고로 바로 안 넘김)');
    ok(/if \(e && e\.gwFail === 'sure' && await aligoSend\(m\)\) \{/.test(src) && /await sendFailed\(c, m, e\.message\);/.test(src), '발송 틱: 확실 = 알리고 → 안 되면 종전 「보내지 못함」');
    ok(/OR \(state = 'sending' AND fail_reason IN \('gw_wait', 'aligo_try'\)\)\)/.test(src), '직원이 기다리는 중에 같은 글을 다시 누름 = 그 줄을 돌려줌(새 줄 0)');
    ok((src.match(/why: '발송 실패\(폰 앱이 받지 못함\)'/g) || []).length === 1, '종전 실패 글은 한 자리(sendFailed)');
    ok(!/AbortError'\) r = await gwFetch/.test(src), '종전 「시간 초과면 1번 더」 재시도 지움');
    ok(!/ttl_sec \+ 180/.test(src) && (src.match(/GW_WAIT_MARGIN_SEC/g) || []).length === 4 && /const GW_WAIT_MARGIN_SEC = 60;/.test(src), '#1568 여유 = 상수 한 곳(60초) · 정리와 화면 값이 같은 식 · 옛 180 지움');
    ok(/발송완료 · 문자 앱 실패 → 알리고로 보냄/.test(ui) && !/13분쯤/.test(ui) && /SMS\.gwWaitSec > 0 \? Math\.ceil\(SMS\.gwWaitSec \/ 60\) \+ '분쯤' : '잠시'/.test(ui) && /SMS\.gwWaitSec = Number\(d\.gw_wait_sec\) \|\| 0;/.test(ui) && /gw_wait_sec: cH\.ttl_sec \+ GW_WAIT_MARGIN_SEC/.test(src) && /알리고로 나갔는지 확인 필요 · 다시 보내기 전에 손님 대화 확인/.test(ui), '화면 글 세 가지');
    ok(/sendLms: a => kakaoNotify\.sendLms\(a\)/.test(sv) && !/ownerAlert/.test(sv), '서버가 문자 모듈에 알리고 발신 함수를 넘김');
    ok(!/gw_unknown|gateway_down|GW_TRUST_404|gwProbe|sms_gw/.test(src + ui), '접은 설계(확인 중 조회·장애 알림) 흔적 0');

    global.fetch = realFetch;
    console.log(`\n${pass}/${pass + fail}`); process.exit(fail ? 1 : 0);
})().catch(e => { global.fetch = realFetch; console.error('검증 오류', e); process.exit(1); });
