'use strict';
// #1452 대표 문자 알림(대표 12/16 「오류·고장은 텔레그램에서 빼고 문자로만 · 응대 글에 급한 알림이 묻힌다」)
//   설정 = agent_office_config 'owner_sms' { enabled, phone, kinds? } · 없거나 enabled 가 true 가 아니거나 번호 꼴이 아니면 = 종전 그대로(텔레그램 · 글·인자 같음)
//   상태 = 'owner_sms_state' { queue[], digest{}, digest_day, fail{}, sending, last_digest } · 번호는 설정 줄에만(코드·로그·상태·검증에 없음)
//   갈래(LANE)
//     A = 문자만(텔레그램 X) · 문자가 안 나가면(실패·dry-run·시간 초과) 그 글을 텔레그램으로 대신
//     B = 텔레그램은 호출부가 종전대로 + also() 로 문자도 = 알림톡 고장 의심 하나(알리고 자체가 고장이면 문자도 안 나가므로 둘 다)
//     상품문의·고객문의 자동 답변에 관한 글(답변완료·확인 필요·실패 n건)은 여기 없음 = 종전대로 텔레그램만(대표 12/16 · 직원이 확인하는 일)
//     C = 급하지 않은 시스템 글 = 텔레그램 X · 다음 아침 문자 1통에 묶음(없으면 0통)
//     N = 켜져 있으면 안 보냄(정상 변경 보고)
//   되풀이 = 새 억제 없음(호출부의 지금 간격 그대로 · 대표 「같은 문제 또 와도 돼」) · 예외 하나 = 주문 수집 실패가 order_fetch 와 collect_fail(order) 로 겹치면 한 통
//   밤 = #1452-b(대표 12/16 「밤에도 모으지 말고 그냥 계속 오도록」) 설정 owner_sms.night 'now'(기본 · 없어도) = A·B 갈래는 밤에도 바로 · 'morning' = 종전처럼 아침 한 통으로 묶음(그 사이 풀린 것은 뺌 · 주문 수집 실패는 밤에도 바로)
//     C 갈래(급하지 않은 글)는 어느 쪽이든 다음 날 아침 한 통 · 텔레그램 쪽 밤 설정(alert_quiet)은 시각만 빌려 씀(무변경) · 'now' 로 바뀐 때 이미 모여 있던 것은 다음 1분 확인 때 바로 나감
//   직원 화면·문자함·알림 발송 이력에 남지 않음(kakaoNotify.sendLms 를 바로 부름 · 이력 표에 안 씀)
const KEY = 'owner_sms', KEY_STATE = 'owner_sms_state', TITLE = '제주아꼼이네 확인 필요';
const LANE = {
    privacy: 'A', center_login: 'A', center_store: 'A', center_unknown: 'A', vm_mem: 'A', vm_oom: 'A', vm_alert: 'A', aside_stop: 'A', relay_err: 'A', collect_fail: 'A', collect_recover: 'A', collect_slow: 'A', order_fetch: 'A', biz_order: 'A', biz_collect: 'A', desk_login: 'A',
    confirmneed: 'A', exp_confirm: 'A', exp_dispatch: 'A',
    kakao_broken: 'B',
    slowapi: 'C', sms_app: 'C', memory_sync: 'C', db_size: 'C', cafe24_sync: 'C',
    cafe24_sync_ok: 'N',
};
const nightPass = (kind, meta) => kind === 'order_fetch' || kind === 'biz_order' || ((kind === 'collect_fail' || kind === 'collect_recover') && !!meta && meta.key === 'order');
const lbl = m => String((m && m.label) || '').replace(/\(#[^)]*\)/g, '').replace(/\s+/g, ' ').trim() || '자동';
// 문자 글 = 무엇이 안 되는지 + 어떻게 하면 되는지 · 이모지 0 · 손님 이름·번호·주문번호·오류 원문 0
const SMS = {
    privacy: () => '[확인 필요] 체험 예약 손님 번호를 자동으로 못 받고 있어요.\n네이버 예약 인증이 풀렸어요. 에이전트 오피스에 「체험 인증해줘」라고 보낸 뒤, 폰 네이버 앱 알림을 승인해 주세요.',
    center_login: () => '[확인 필요] 스마트스토어센터 로그인이 풀렸어요.\n폰 네이버 앱에 승인 알림이 와 있으면 눌러 주세요. 그 전에는 포인트 지급·배송지 변경이 안 돼요.',
    center_store: () => '[확인 필요] 나스 VM 의 스마트스토어센터가 다른 스토어로 열려 있어요.\n총괄(클로드)에게 「VM 센터 스토어 봐줘」라고 알려 주세요.',
    center_unknown: () => '[확인 필요] 나스 VM 의 스마트스토어센터 화면을 읽지 못하고 있어요.\n총괄(클로드)에게 「VM 센터 화면 봐줘」라고 알려 주세요.',
    vm_mem: () => '[확인 필요] 나스 VM 메모리가 모자라요.\n총괄(클로드)에게 「VM 메모리 봐줘」라고 알려 주세요.',
    vm_oom: () => '[확인 필요] 나스 VM 에서 작업이 메모리 부족으로 멈췄어요.\n총괄(클로드)에게 「VM 메모리 봐줘」라고 알려 주세요.',
    vm_alert: () => '[확인 필요] 나스 VM 에 확인할 것이 생겼어요.\n총괄(클로드)에게 「VM 봐줘」라고 알려 주세요.',
    aside_stop: () => '[확인 필요] 나스 VM 의 어사이드가 멈춰 체험 예약 손님 번호를 못 받고 있어요.\n총괄(클로드)에게 「VM 어사이드 봐줘」라고 알려 주세요.',
    relay_err: () => '[확인 필요] 네이버·쿠팡 연결(중계서버)에서 오류가 났어요.\n잠시 뒤 다시 해 보시고, 또 안 되면 총괄(클로드)에게 「중계서버 봐줘」라고 알려 주세요.',
    collect_fail: m => `[확인 필요] ${lbl(m)} 자동수집이 계속 실패하고 있어요.\n총괄(클로드)에게 「자동수집 실패 봐줘」라고 알려 주세요.`,
    collect_recover: m => `[다시 정상] ${lbl(m)} 자동수집이 다시 돼요.\n따로 하실 일은 없어요.`,
    collect_slow: m => `[확인 필요] ${lbl(m)} 수집이 오래 걸리고 있어요.\n다른 수집은 돌고 있어요. 총괄(클로드)에게 「수집이 안 끝나」라고 알려 주세요.`,
    order_fetch: () => '[확인 필요] 네이버 주문을 불러오지 못했어요.\n잠시 뒤 다시 불러와 보시고, 또 안 되면 총괄(클로드)에게 알려 주세요.',
    biz_order: () => '[확인 필요] 네이버 직영몰 주문을 불러오지 못했어요.\n잠시 뒤 다시 불러와 보시고, 또 안 되면 총괄(클로드)에게 알려 주세요.',
    biz_collect: m => `[확인 필요] 네이버 직영몰 ${lbl(m)} 수집이 실패했어요.\n계속 오면 총괄(클로드)에게 알려 주세요.`,
    desk_login: () => '[확인 필요] 에이전트 오피스 창구 로그인이 만료됐어요.\n대표 PC 터미널에서 /login 을 해 주세요. 그동안 지시는 다른 길로 처리돼요.',
    kakao_broken: () => '[확인 필요] 주문 알림톡이 안 나가고 있는 것 같아요.\n회사프로그램 [알림 발송 이력]을 확인해 주세요.',
    confirmneed: () => '[확인 필요] 알림톡이 안 나가 발주확인이 안 된 주문이 있어요.\n스마트스토어센터에서 직접 발주확인해 주세요.',
    exp_confirm: () => '[확인 필요] 체험 주문 발주확인이 3번 실패했어요.\n스마트스토어센터에서 직접 발주확인해 주세요.',
    exp_dispatch: () => '[확인 필요] 체험 주문 발송처리가 3번 실패했어요.\n스마트스토어센터에서 직접 발송처리해 주세요.',
};
const DIGEST = {
    slowapi: '화면 조회가 느린 때가 있었어요',
    sms_app: '문자 앱 화면 파일을 손봐야 해요',
    memory_sync: '총괄 메모리 맞추기에 확인할 파일이 있어요',
    db_size: 'DB 용량이 기준을 넘었어요',
    cafe24_sync: '자사몰 가격 맞추기에 확인할 것이 있어요',
};
const DIGEST_TAIL = '급하지 않아요. 총괄(클로드)에게 「시스템 알림 봐줘」라고 하시면 돼요.';
const SEND_WAIT_MS = 20000, SENDING_HOLD_MS = 10 * 60000, ORDER_DUP_MS = 10 * 60000, ORDER_GAP_MS = 30 * 60000, PART_MAX = 2, CFG_TTL_MS = 30000, QUEUE_MAX = 60, MSG_MAX = 900;
const strip = s => String(s || '').replace(/^\[[^\]]+\]\s*/, '');

module.exports = function createOwnerSms(deps) {
    const now = () => (typeof deps.now === 'function' ? deps.now() : Date.now());
    const log = (...a) => { try { (deps.log || console.log)('[#1452 대표 문자]', ...a); } catch (_) { /* 로그 실패 무시 */ } };
    const tg = (text, opts) => (opts === undefined ? deps.telegram(text) : deps.telegram(text, opts));   // 종전 호출과 인자 수까지 같게
    const kst = ms => new Date(ms + 9 * 3600 * 1000);
    const kstDay = () => kst(now()).toISOString().slice(0, 10);
    const kstHHMM = () => { const k = kst(now()); return String(k.getUTCHours()).padStart(2, '0') + ':' + String(k.getUTCMinutes()).padStart(2, '0'); };
    async function quiet() {
        let q = null; try { q = await deps.quietCfg(); } catch (_) { q = null; }
        const s = String((q && q.night_start) || '21:30'), e = String((q && q.night_end) || '07:30'), h = kstHHMM();
        return s <= e ? (h >= s && h < e) : (h >= s || h < e);
    }
    // 설정 = 30초 기억 · 읽기 오류는 「꺼짐」이 아님 = 마지막으로 읽은 값을 그대로 씀 · 한 번도 못 읽었으면 모름(_cfgKnown false → alert 는 텔레그램 · tick 은 쉼)
    let _cfg = { at: -Infinity, v: null }, _cfgKnown = false;
    async function cfg() {
        if (now() - _cfg.at < CFG_TTL_MS && now() >= _cfg.at) return _cfg.v;
        try {
            const c = await deps.cfgGet(KEY);
            const v = c && typeof c === 'object' && c.enabled === true && /^01\d{8,9}$/.test(String(c.phone || '').replace(/[^0-9]/g, '')) ? { phone: String(c.phone).replace(/[^0-9]/g, ''), kinds: Array.isArray(c.kinds) ? c.kinds.map(String) : null, night: c.night === 'morning' ? 'morning' : 'now' } : null;
            _cfg = { at: now(), v }; _cfgKnown = true;
        } catch (e) { _cfg = { at: now(), v: _cfg.v }; log('설정 읽기 실패 — ' + (_cfgKnown ? '마지막 값으로' : '아직 모름(텔레그램으로)') + ':', String((e && e.message) || e).slice(0, 80)); }
        return _cfg.v;
    }
    const kindOn = (c, kind) => !!c && (!c.kinds || c.kinds.includes(kind));
    // 상태 = 처음 한 번 읽고 메모리에 둠(서버 한 대) · 바뀔 때만 적음 · 고치는 일은 한 줄로 세움(겹쳐 덮지 않게)
    let _st = null, _chain = Promise.resolve();
    const blank = () => ({ queue: [], digest: {}, digest_day: '', fail: {}, sending: null, last_digest: null });
    async function load() {
        if (_st) return _st;
        const v = await deps.cfgGet(KEY_STATE);   // 읽기 오류 = 던짐(빈 상태로 굳히지 않음 — 굳히면 다음 저장이 DB 의 묶음을 덮어 지움) · 줄이 없는 것만 빈 상태
        const b = blank();
        if (v && typeof v === 'object' && !Array.isArray(v)) {
            if (Array.isArray(v.queue)) b.queue = v.queue.filter(x => x && typeof x === 'object' && LANE[x.kind]).slice(-QUEUE_MAX);
            if (v.digest && typeof v.digest === 'object' && !Array.isArray(v.digest)) b.digest = v.digest;
            if (v.fail && typeof v.fail === 'object' && !Array.isArray(v.fail)) b.fail = v.fail;
            b.digest_day = String(v.digest_day || ''); b.sending = Number(v.sending) || null; b.last_digest = v.last_digest || null;
        }
        _st = b; return _st;
    }
    let _dirty = false;   // 적기 실패 = 메모리에는 남아 있음 → 다음 적기(늦어도 다음 tick)가 통째로 다시 적음
    const save = async () => { try { await deps.cfgSet(KEY_STATE, _st); _dirty = false; } catch (e) { _dirty = true; log('상태 적기 실패(다음에 다시):', String((e && e.message) || e).slice(0, 80)); } };
    // ⑨ 상태에 남기는 원문 = 텔레그램에 나가는 것과 같은 가림(tgMask)을 거친 글만
    const masked = (text, opts) => { try { return typeof deps.mask === 'function' ? String(deps.mask(text, opts)) : String(text).slice(0, 400); } catch (_) { return '(글 가림 실패 — 원문 안 남김)'; } };
    const mut = fn => { const p = _chain.then(async () => { const s = await load(); return fn(s); }); _chain = p.then(() => { }, () => { }); return p; };
    let _orderFetchAt = -Infinity, _orderFetchBusy = null;   // 주문 수집 실패 문자 = 30분에 1통(문자가 실제로 나간 때부터 셈) · 보내는 중인 것이 있으면 그 결과를 보고 정함

    async function sendNow(phone, message) {
        let timer = null;
        try {
            const r = await Promise.race([
                Promise.resolve().then(() => deps.sendLms({ receiver: phone, subject: TITLE, message: String(message).slice(0, MSG_MAX) })),
                new Promise(res => { timer = setTimeout(() => res({ status: 'timeout' }), SEND_WAIT_MS); if (timer && timer.unref) timer.unref(); }),
            ]);
            const ok = !!r && r.status === 'sent' && r.mode !== 'dry-run';
            if (!ok) log('안 나감 → 텔레그램으로 대신:', String((r && (r.status || r.mode)) || 'unknown'));
            return ok;
        } catch (e) { log('발송 오류 → 텔레그램으로 대신:', String((e && e.message) || e).slice(0, 80)); return false; }
        finally { if (timer) clearTimeout(timer); }
    }
    const smsOf = (kind, meta) => { try { return SMS[kind] ? SMS[kind](meta || {}) : ''; } catch (_) { return ''; } };
    const slim = meta => (meta && typeof meta === 'object' ? { ...(meta.key != null ? { key: String(meta.key).slice(0, 40) } : {}), ...(meta.label != null ? { label: String(meta.label).slice(0, 40) } : {}), ...(meta.biz ? { biz: true } : {}) } : {});

    // A·C·N 갈래 = notifyTelegram 자리에 대신 부름 · 돌려주는 값은 notifyTelegram 과 같은 뜻('sent' = 나갔거나 아침 묶음에 실림)
    async function alert(kind, text, opts, meta) {
        const c = await cfg();   // 읽기 오류 = 마지막 값(없으면 null → 텔레그램)
        const lane = LANE[kind];
        if (!kindOn(c, kind) || !lane || lane === 'B') return tg(text, opts);   // 꺼짐·번호 없음·모르는 종류 = 종전 그대로
        try { return await route(c, kind, lane, text, opts, slim(meta)); }
        catch (e) { log('길 오류 → 텔레그램으로:', kind, String((e && e.message) || e).slice(0, 80)); return tg(text, opts); }
    }
    async function route(c, kind, lane, text, opts, meta) {
        if (lane === 'N') return 'sent';
        if (lane === 'C') {
            await mut(async s => { const d = s.digest[kind] || { n: 0 }; d.n = (Number(d.n) || 0) + 1; d.text = masked(text); d.at = new Date(now()).toISOString(); s.digest[kind] = d; await save(); });
            return 'sent';
        }
        const key = meta.key || '';
        if (kind === 'collect_recover') {   // 실패 문자를 실제로 보낸 것만 「다시 정상」 문자 · 아침 묶음에 실려 있던 실패는 같이 뺌 · 텔레그램으로 나갔던 실패는 복구도 텔레그램
            const mode = await mut(async s => { const m = s.fail[key] || ''; if (m) { delete s.fail[key]; if (m === 'queued') s.queue = s.queue.filter(x => !(x.kind === 'collect_fail' && x.key === key)); await save(); } return m; });
            if (mode === 'queued') return 'sent';
            if (mode !== 'sms') return tg(text, opts);
        }
        if ((kind === 'collect_fail' && key === 'order') || kind === 'order_fetch') { if (_orderFetchBusy) { try { await _orderFetchBusy; } catch (_) { /* 무시 */ } } }
        if (kind === 'order_fetch' && now() - _orderFetchAt < ORDER_GAP_MS && now() >= _orderFetchAt) return 'sent';   // 30분 안 재발 = 묶음(문자·텔레그램 둘 다 안 보냄 · 직영몰 naverBizAlert 와 같은 간격)
        if (kind === 'collect_fail' && key === 'order' && now() - _orderFetchAt < ORDER_DUP_MS && now() >= _orderFetchAt) {   // 같은 고장의 「주문 수집 실패」 문자가 방금 나감 = 한 통만
            await mut(async s => { s.fail[key] = 'sms'; await save(); });
            return 'sent';
        }
        const sms = smsOf(kind, meta);
        if (!sms) return tg(text, opts);
        if (c.night === 'morning' && !nightPass(kind, meta) && await quiet()) {
            await mut(async s => { s.queue.push({ kind, key, sms, tg: masked(text, opts), ...(opts !== undefined ? { opts } : {}), at: now() }); if (s.queue.length > QUEUE_MAX) s.queue = s.queue.slice(-QUEUE_MAX); if (kind === 'collect_fail') s.fail[key] = 'queued'; await save(); });
            return 'sent';
        }
        let ok;
        if (kind === 'order_fetch') { const p = sendNow(c.phone, sms); _orderFetchBusy = p; try { ok = await p; } finally { if (_orderFetchBusy === p) _orderFetchBusy = null; } }
        else ok = await sendNow(c.phone, sms);
        if (kind === 'collect_fail') await mut(async s => { s.fail[key] = ok ? 'sms' : 'tg'; await save(); });
        if (ok && kind === 'order_fetch') _orderFetchAt = now();
        return ok ? 'sent' : tg(text, opts);
    }
    // B 갈래 = 텔레그램은 호출부가 종전대로 보내고, 여기는 문자만 더함 · 던지지 않음 · 기다릴 필요 없음
    async function also(kind, meta) {
        try {
            const c = await cfg(); if (!kindOn(c, kind) || LANE[kind] !== 'B') return 'off';
            const m = slim(meta), sms = smsOf(kind, m); if (!sms) return 'off';
            if (c.night === 'morning' && !nightPass(kind, m) && await quiet()) { await mut(async s => { s.queue.push({ kind, key: m.key || '', sms, at: now() }); if (s.queue.length > QUEUE_MAX) s.queue = s.queue.slice(-QUEUE_MAX); await save(); }); return 'queued'; }
            return (await sendNow(c.phone, sms)) ? 'sent' : 'failed';
        } catch (e) { log('also 오류(무시):', kind, String((e && e.message) || e).slice(0, 80)); return 'error'; }
    }
    // 1분마다 = 밤이 끝났으면 모아 둔 것을 한 통으로 · 그 사이 풀린 것은 뺌 · 급하지 않은 글은 하루 한 번
    //   글이 길면(MSG_MAX) 버리지 않고 2통까지 나눔 · 그래도 못 실은 것은 그 원문을 텔레그램으로
    function plan(urgent, digest) {
        if (urgent.length === 1 && !digest.length) return { parts: [{ text: urgent[0].sms, src: urgent.slice() }], left: [] };
        const ent = [];   // { line, src[], sec }
        if (urgent.length) {
            const seen = new Map(); for (const x of urgent) { const k = strip(x.sms); if (!seen.has(k)) seen.set(k, []); seen.get(k).push(x); }
            let i = 0; for (const [k, xs] of seen) ent.push({ sec: 'u', line: `${++i}) ${k}${xs.length > 1 ? ` (${xs.length}번)` : ''}`, src: xs });
        }
        for (const d of digest) ent.push({ sec: 'd', line: `- ${DIGEST[d.kind] || d.kind}${d.n > 1 ? ` (${d.n}번)` : ''}`, src: [d] });
        const nU = ent.filter(e => e.sec === 'u').length;
        const parts = []; let i = 0;
        while (i < ent.length && parts.length < PART_MAX) {
            const lines = [], src = []; let hasD = false;
            const first = parts.length === 0;
            lines.push(ent[i].sec === 'u' ? (first ? `[확인 필요] 밤사이 확인할 것이 ${nU}가지 있어요.` : '[확인 필요] 밤사이 확인할 것(이어서)') : (first ? '[알림] 급하지 않은 시스템 알림이에요.' : '[알림] 급하지 않은 시스템 알림(이어서)'));
            let lastSec = ent[i].sec;
            while (i < ent.length) {
                const e = ent[i], add = (e.sec === 'd' && lastSec === 'u' ? ['그 밖(급하지 않음)', e.line] : [e.line]);
                const tail = e.sec === 'd' || hasD ? DIGEST_TAIL.length + 1 : 0;
                if (lines.concat(add).join('\n').length + tail > MSG_MAX && src.length) break;
                lines.push(...add); src.push(...e.src); lastSec = e.sec; if (e.sec === 'd') hasD = true; i++;
            }
            if (hasD) lines.push(DIGEST_TAIL);
            parts.push({ text: lines.join('\n'), src });
        }
        const left = []; for (; i < ent.length; i++) left.push(...ent[i].src);
        return { parts, left };
    }
    const origTg = async x => { const t = x.tg || x.text; if (!t) return; try { await (x.opts !== undefined ? deps.telegram(t, x.opts) : deps.telegram(t)); } catch (_) { /* 무시 */ } };   // B 갈래(tg 없음)는 호출부가 이미 텔레그램을 보냄
    async function tick() {
        const c = await cfg();
        if (!_cfgKnown) return 0;   // 설정을 아직 한 번도 못 읽음 = 꺼짐으로 보지 않고 쉼(묶음을 텔레그램으로 쏟지 않음)
        return mut(async s => {
            if (_dirty) await save();
            const day = kstDay(), hasDigest = Object.keys(s.digest).length > 0;
            if (!c) {
                if (!s.queue.length && !hasDigest) return 0;   // 모아 둔 사이에 꺼짐 = 버리지 않고 텔레그램으로 내보냄
                const q = s.queue, d = Object.keys(s.digest).map(k => s.digest[k]);
                for (const x of q) if (x.kind === 'collect_fail' && s.fail[x.key] === 'queued') s.fail[x.key] = 'tg';   // 실패가 텔레그램으로 나감 = 복구도 텔레그램
                s.queue = []; s.digest = {}; s.sending = null; await save();
                for (const x of q) await origTg(x);
                for (const x of d) if (x) await origTg(x);
                return -1;
            }
            const night = await quiet();
            if (night && (c.night === 'morning' || !s.queue.length)) return 0;   // 'now' = 모여 있던 급한 것은 밤에도 바로 내보냄 · 급하지 않은 글은 밤엔 안 보냄
            const newDay = !night && s.digest_day !== day, digestDue = hasDigest && newDay;   // 급하지 않은 글 = 밤이 끝난 뒤 첫 확인 때 하루 한 번(그 뒤에 생긴 것은 다음 날 아침)
            if (!s.queue.length && !digestDue) { if (newDay) { s.digest_day = day; await save(); } return 0; }
            if (s.sending && now() - s.sending < SENDING_HOLD_MS && now() >= s.sending) return 0;   // 보내던 중 꺼졌다 켜진 때 = 10분 기다린 뒤 다시(잃지 않게)
            const urgent = [];
            for (const x of s.queue) {
                let gone = false;
                try { const p = deps.probes && deps.probes[x.kind]; if (typeof p === 'function') gone = !!(await p(x)); } catch (_) { gone = false; }
                if (!gone) urgent.push(x); else if (x.kind === 'collect_fail') delete s.fail[x.key];
            }
            const digest = digestDue ? Object.keys(s.digest).map(k => ({ kind: k, n: Number(s.digest[k].n) || 1, text: s.digest[k].text || '', at: s.digest[k].at || null })) : [];
            if (!urgent.length && !digest.length) { s.queue = []; if (!night) s.digest_day = day; await save(); return 0; }
            s.sending = now(); await save();
            const pl = plan(urgent, digest), bySms = new Set();
            for (const part of pl.parts) {
                if (await sendNow(c.phone, part.text)) for (const x of part.src) bySms.add(x);
                else for (const x of part.src) await origTg(x);   // 그 통이 안 나감 = 거기 실린 것의 원래 글을 텔레그램으로
            }
            for (const x of pl.left) await origTg(x);   // 2통에도 못 실은 것 = 원문을 텔레그램으로(버리지 않음)
            for (const x of urgent) if (x.kind === 'collect_fail') s.fail[x.key] = bySms.has(x) ? 'sms' : 'tg';
            s.queue = []; s.sending = null; if (!night) s.digest_day = day;
            if (digest.length) { s.digest = {}; s.last_digest = { at: new Date(now()).toISOString(), via: digest.every(x => bySms.has(x)) ? 'sms' : (digest.some(x => bySms.has(x)) ? 'sms+telegram' : 'telegram'), items: digest }; }
            await save();
            return urgent.length + digest.length;
        });
    }
    const on = async kind => { try { const c = await cfg(); return kindOn(c, kind) && !!LANE[kind]; } catch (_) { return false; } };
    const direct = async kind => { try { const c = await cfg(); return kindOn(c, kind) && !!LANE[kind] && LANE[kind] !== 'C' && LANE[kind] !== 'N' && c.night !== 'morning'; } catch (_) { return false; } };   // 켜져 있고 밤에도 바로 보내는 종류인지(호출부가 자기 밤 쉼을 풀 때 물음)
    return { alert, also, tick, on, direct, _state: () => _st, _reset: () => { _st = null; _cfg = { at: -Infinity, v: null }; _orderFetchAt = -Infinity; } };
};
module.exports.LANE = LANE; module.exports.SMS = SMS; module.exports.DIGEST = DIGEST; module.exports.DIGEST_TAIL = DIGEST_TAIL; module.exports.KEY = KEY; module.exports.KEY_STATE = KEY_STATE; module.exports.TITLE = TITLE;
