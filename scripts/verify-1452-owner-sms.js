// #1452 대표 문자 알림 검증 — owner-sms.js 를 가짜 시계·가짜 발송기·가짜 설정 표로 돌린다
//   실DB·실문자·실텔레그램·서버 기동 0 · 읽는 파일 = owner-sms.js(실행) · server.js·experience.js(글자 확인만)
//   번호는 시험용 가짜(010-0000-0000)만 씀 · 돌리기 = node scripts/verify-1452-owner-sms.js (TZ=UTC 로도 같은 결과여야 함)
'use strict';
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..');
const create = require(path.join(ROOT, 'owner-sms.js'));
const FAKE = '01000000000';
let pass = 0, fail = 0;
const ok = (c, name) => { if (c) pass++; else { fail++; console.log('  ✗ ' + name); } };
const sec = t => console.log('\n■ ' + t);
const kstMs = (ymd, hm) => Date.parse(`${ymd}T${hm}:00+09:00`);

function world(o = {}) {
    const w = { store: {}, sms: [], tg: [], logs: [], t: o.t || kstMs('2026-12-16', '14:00'), lms: o.lms || (async () => ({ mode: 'real', status: 'sent' })), probes: o.probes || {} };
    if (o.cfg !== undefined) w.store.owner_sms = o.cfg;
    w.make = () => create({
        now: () => w.t, log: (...a) => w.logs.push(a.join(' ')),
        cfgGet: async k => { if (w.failGet && w.failGet.has(k)) throw new Error('db down'); return w.store[k] === undefined ? null : JSON.parse(JSON.stringify(w.store[k])); },
        cfgSet: async (k, v) => { if (w.failSet) throw new Error('db down'); w.store[k] = JSON.parse(JSON.stringify(v)); },
        mask: t => String(t).replace(/\d{5,}/g, '●●●').slice(0, 400),
        telegram: async (...a) => { w.tg.push(a); return 'sent'; },
        sendLms: async a => { w.sms.push(a); return w.lms(a); },
        quietCfg: async () => ({ night_start: '21:30', night_end: '07:30' }),
        probes: w.probes,
    });
    w.o = w.make();
    w.at = (ymd, hm) => { w.t = kstMs(ymd, hm); };
    return w;
}
const ON = { enabled: true, phone: '010-0000-0000' };
const ONM = { ...ON, night: 'morning' };   /* 종전 꼴(밤이면 아침 묶음) — #1452-b 뒤 기본은 밤에도 바로 */
const A_KINDS = ['center_store', 'center_unknown', 'vm_mem', 'vm_oom', 'vm_alert', 'aside_stop', 'relay_err', 'privacy', 'center_login', 'collect_fail', 'collect_recover', 'collect_slow', 'order_fetch', 'biz_order', 'biz_collect', 'desk_login', 'confirmneed', 'exp_confirm', 'exp_dispatch'];
const C_KINDS = ['slowapi', 'sms_app', 'memory_sync', 'db_size', 'cafe24_sync'];

(async () => {
    sec('1. 설정 없음·꺼짐·번호 없음 = 종전 그대로 텔레그램(글·인자 같음) · 문자 0통');
    for (const [name, cfg] of [['없음', undefined], ['enabled false', { enabled: false, phone: FAKE }], ['번호 없음', { enabled: true }], ['번호 꼴 아님', { enabled: true, phone: '1234' }], ['enabled 가 글자', { enabled: 'true', phone: FAKE }]]) {
        const w = world({ cfg });
        const r1 = await w.o.alert('collect_fail', '🛰️ [주문] 자동수집 실패 — x', undefined, { key: 'order', label: '주문' });
        const r2 = await w.o.alert('slowapi', '느려요');
        const r3 = await w.o.alert('cafe24_sync_ok', '정상 변경');
        const r4 = await w.o.also('kakao_broken');
        ok(w.sms.length === 0, `${name}: 문자 0통`);
        ok(w.tg.length === 3 && w.tg[0].length === 1 && w.tg[0][0] === '🛰️ [주문] 자동수집 실패 — x' && w.tg[1][0] === '느려요' && w.tg[2][0] === '정상 변경', `${name}: 텔레그램 3통 · 글 그대로 · 인자 1개`);
        ok(r1 === 'sent' && r2 === 'sent' && r3 === 'sent' && r4 === 'off', `${name}: 반환 = 텔레그램 반환 그대로`);
        ok(await w.o.on('confirmneed') === false, `${name}: on() = false`);
        await w.o.tick(); ok(w.sms.length === 0 && w.tg.length === 3 && w.store.owner_sms_state === undefined, `${name}: tick = 아무 일 없음 · 상태 줄 안 만듦`);
    }
    { const w = world({}); await w.o.alert('desk_login', '글', { html: true }); ok(w.tg[0].length === 2 && w.tg[0][1].html === true, '꺼짐: opts 를 준 호출은 opts 까지 그대로'); }

    sec('2. 켜짐 · 낮 = A 갈래는 문자 1통 · 텔레그램 0통');
    for (const kind of A_KINDS) {
        const w = world({ cfg: ON });
        if (kind === 'collect_recover') await w.o.alert('collect_fail', 'f', undefined, { key: 'qna', label: '상품문의' });
        const before = w.sms.length;
        const r = await w.o.alert(kind, '원래 글 ' + kind, undefined, { key: 'qna', label: '상품문의' });
        ok(w.sms.length === before + 1 && w.tg.length === 0 && r === 'sent', `${kind}: 문자 1통 · 텔레그램 0통 · 'sent'`);
        const m = w.sms[w.sms.length - 1];
        ok(m.receiver === FAKE && m.subject === '제주아꼼이네 확인 필요' && m.sender === undefined, `${kind}: 받는 번호 = 설정 값 · 제목 · 발신 기본`);
        ok(m.message === create.SMS[kind]({ key: 'qna', label: '상품문의' }) && !m.message.includes('원래 글'), `${kind}: 글 = 정해 둔 문자 글(텔레그램 원문 안 실림)`);
    }
    ok(await world({ cfg: ON }).o.on('confirmneed') === true, 'on(confirmneed) = true');
    { const w = world({ cfg: { ...ON, kinds: ['privacy'] } });
      await w.o.alert('privacy', 'p'); await w.o.alert('desk_login', 'd');
      ok(w.sms.length === 1 && w.tg.length === 1 && w.tg[0][0] === 'd' && await w.o.on('desk_login') === false, 'kinds 에 없는 종류 = 종전 텔레그램'); }

    sec('3. 문자 글 = 쉬운 말 2~3줄 · 이모지 0 · 숫자열 0 · 원문 0');
    const samples = [];
    for (const k of Object.keys(create.SMS)) for (const meta of [{}, { key: 'coupang_notify', label: '쿠팡 주문안내(#401·LMS)' }, { label: '체험 예약 · 스토어 주문(#775)' }]) samples.push([k, create.SMS[k](meta)]);
    ok(Object.keys(create.SMS).sort().join() === [...A_KINDS, 'kakao_broken'].sort().join(), '문자 글이 있는 종류 = A 전부 + 알림톡 고장 의심');
    for (const [k, t] of samples) {
        ok(/^\[(확인 필요|다시 정상)\] /.test(t), `${k}: 머리 [확인 필요]/[다시 정상]`);
        ok(t.split('\n').length <= 3 && t.length <= 160, `${k}: 3줄·160자 안(${t.length}자)`);
        ok(!/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}]/u.test(t), `${k}: 이모지 0`);
        ok(!/\d{4,}/.test(t) && !/#\d/.test(t) && !/relay|error|timeout|HTTP/i.test(t), `${k}: 긴 숫자·지시 번호·오류 원문 0`);
    }
    ok(create.SMS.collect_fail({ label: '쿠팡 주문안내(#401·LMS)' }).includes('쿠팡 주문안내 자동수집'), '이름표의 (#번호) 꼬리는 뗌');

    sec('4. 문자가 안 나감(실패·dry-run·오류·응답 없음) = 그 글을 텔레그램으로 1통');
    for (const [name, lms] of [['failed', async () => ({ mode: 'real', status: 'failed', error: 'x' })], ['switch-off', async () => ({ mode: 'dry-run', status: 'switch-off' })], ['keys-missing', async () => ({ mode: 'dry-run', status: 'keys-missing' })], ['던짐', async () => { throw new Error('boom'); }], ['빈 응답', async () => null]]) {
        const w = world({ cfg: ON, lms });
        const r = await w.o.alert('desk_login', '🔑 원래 글');
        ok(w.sms.length === 1 && w.tg.length === 1 && w.tg[0][0] === '🔑 원래 글' && w.tg[0].length === 1 && r === 'sent', `${name}: 문자 시도 1 · 텔레그램 1통(원래 글)`);
        ok(!w.logs.join(' ').includes(FAKE) && !w.logs.join(' ').includes('0000'), `${name}: 로그에 번호 없음`);
    }
    { const w = world({ cfg: ON, lms: () => new Promise(() => { }) });   /* 응답이 영영 안 옴 */
      const st = global.setTimeout; global.setTimeout = (fn, ms) => { st(fn, ms >= 1000 ? 5 : ms); return {}; };   /* unref 못 하게(검증이 중간에 끝나지 않게) */
      const r = await w.o.alert('center_login', '원래'); global.setTimeout = st;
      ok(w.tg.length === 1 && r === 'sent', '응답 없음 = 기다리다 끊고 텔레그램으로'); }

    sec('5. 계속되는 고장 = 지금 간격대로 또 감(새 억제 없음)');
    { const w = world({ cfg: ON });
      for (let i = 0; i < 12; i++) { w.t += 30 * 60000; await w.o.alert('privacy', 'p' + i); }
      ok(w.sms.length === 12 && w.tg.length === 0, '같은 종류 12번 = 문자 12통(하루 상한·하루 1통 억제 없음)');
      for (let i = 0; i < 3; i++) await w.o.alert('biz_collect', 'b', undefined, { label: '발송안내' });
      ok(w.sms.length === 15, '직영몰 수집 실패도 부르는 대로'); }

    sec('6. 주문 수집 실패가 두 길로 겹침 = 한 통 · 복구 = 실패 문자를 보낸 것만');
    { const w = world({ cfg: ON });
      await w.o.alert('order_fetch', '🛰️ 네이버 주문 수집 실패 — 500');
      await w.o.alert('collect_fail', '🛰️ [주문] 자동수집 실패(연속 2번째)', undefined, { key: 'order', label: '주문' });
      ok(w.sms.length === 1 && w.tg.length === 0, '같은 고장 = 문자 1통(텔레그램 0)');
      await w.o.alert('collect_recover', '✅ [주문] 자동수집 복구', undefined, { key: 'order', label: '주문' });
      ok(w.sms.length === 2 && /^\[다시 정상\] 주문 자동수집/.test(w.sms[1].message) && w.tg.length === 0, '복구 = 「다시 정상」 문자 1통');
      await w.o.alert('collect_recover', '✅ 또', undefined, { key: 'order', label: '주문' });
      ok(w.sms.length === 2 && w.tg.length === 1, '실패 기록 없는 복구 = 문자 X(종전 텔레그램)');
      w.t += 11 * 60000;
      await w.o.alert('collect_fail', 'f', undefined, { key: 'order', label: '주문' });
      ok(w.sms.length === 3, '10분 지난 뒤의 자동수집 실패 = 따로 한 통');
      await w.o.alert('collect_fail', 'f', undefined, { key: 'qna', label: '상품문의' });
      ok(w.sms.length === 4, '다른 수집(상품문의) 실패는 겹침으로 안 봄'); }
    { const w = world({ cfg: ON, lms: async () => ({ status: 'failed' }) });
      await w.o.alert('collect_fail', 'F', undefined, { key: 'claim', label: '반품·교환' });
      w.lms = async () => ({ mode: 'real', status: 'sent' });
      await w.o.alert('collect_recover', 'R', undefined, { key: 'claim', label: '반품·교환' });
      ok(w.tg.length === 2 && w.tg[0][0] === 'F' && w.tg[1][0] === 'R' && w.sms.length === 1, '실패가 텔레그램으로 갔으면 복구도 텔레그램'); }
    { const w = world({ cfg: ON });
      await w.o.alert('collect_fail', 'F', undefined, { key: 'claim', label: '반품·교환' });
      const w2o = w.make();   /* 재시작 */
      await w2o.alert('collect_recover', 'R', undefined, { key: 'claim', label: '반품·교환' });
      ok(w.sms.length === 2 && w.tg.length === 0, '재시작 뒤에도 복구 문자(실패 표시가 설정 표에 남음)'); }

    sec('7. 밤(21:30~07:30) = 아침 한 통으로 묶음 · 풀린 것은 뺌 · 주문 수집은 밤에도 바로');
    { const gone = new Set();
      const w = world({ cfg: ONM, t: kstMs('2026-12-16', '23:10'), probes: { privacy: async () => gone.has('privacy'), center_login: async () => gone.has('center') } });
      await w.o.alert('privacy', 'P'); await w.o.alert('center_login', 'C'); await w.o.alert('desk_login', 'D');
      await w.o.alert('biz_collect', 'B', undefined, { label: '발송안내' }); await w.o.alert('biz_collect', 'B', undefined, { label: '발송안내' });
      await w.o.alert('confirmneed', 'N'); await w.o.alert('collect_fail', 'Q', undefined, { key: 'qna', label: '상품문의' });
      ok(w.sms.length === 0 && w.tg.length === 0, '밤 = 문자 0 · 텔레그램 0(모아 둠)');
      await w.o.alert('order_fetch', 'O'); ok(w.sms.length === 1, '주문 수집 실패(8068) = 밤에도 바로');
      w.t += 11 * 60000; await w.o.alert('collect_fail', 'OF', undefined, { key: 'order', label: '주문' }); ok(w.sms.length === 2, '자동수집 [주문] 실패 = 밤에도 바로');
      await w.o.alert('collect_recover', 'OR', undefined, { key: 'order', label: '주문' }); ok(w.sms.length === 3, '[주문] 복구 = 밤에도 바로');
      await w.o.alert('biz_order', 'BO'); ok(w.sms.length === 4, '직영몰 주문 수집 실패 = 밤에도 바로');
      await w.o.alert('collect_recover', 'QR', undefined, { key: 'qna', label: '상품문의' });
      ok(w.sms.length === 4 && w.tg.length === 0, '밤에 모아 둔 실패가 밤사이 복구 = 둘 다 조용히 뺌');
      w.at('2026-12-17', '03:00'); await w.o.tick(); ok(w.sms.length === 4, '밤중 tick = 안 보냄');
      gone.add('center');
      const o2 = w.make();   /* 밤사이 재시작 */
      w.at('2026-12-17', '07:31'); await o2.tick();
      ok(w.sms.length === 5 && w.tg.length === 0, '아침 = 문자 한 통');
      const m = w.sms[4].message;
      ok(/^\[확인 필요\] 밤사이 확인할 것이 4가지 있어요\./.test(m), '머리 = 가짓수(4가지 · 풀린 센터 로그인 빠짐)');
      ok(m.includes('체험 예약 손님 번호') && m.includes('창구 로그인') && m.includes('발주확인이 안 된 주문') && !m.includes('스마트스토어센터 로그인이 풀렸'), '남은 것만 실림');
      ok(/직영몰 발송안내 수집이 실패했어요[^\n]*\n?[^\n]*\(2번\)/.test(m) || m.includes('(2번)'), '같은 글 2번 = 한 줄 + (2번)');
      ok(!m.includes('상품문의 자동수집'), '복구된 상품문의 수집은 없음');
      await o2.tick(); w.t += 60000; await o2.tick(); ok(w.sms.length === 5, '다시 tick = 중복 0');
      ok(!JSON.stringify(w.store.owner_sms_state).includes('0000'), '상태 줄에 번호 없음'); }
    { const w = world({ cfg: ONM, t: kstMs('2026-12-16', '22:00'), probes: { privacy: async () => true } });
      await w.o.alert('privacy', 'P'); w.at('2026-12-17', '07:30'); await w.o.tick();
      ok(w.sms.length === 0 && w.tg.length === 0 && w.store.owner_sms_state.queue.length === 0, '모아 둔 것이 전부 풀렸으면 아침 0통'); }
    { const w = world({ cfg: ONM, t: kstMs('2026-12-16', '22:00') });
      await w.o.alert('desk_login', 'D'); w.at('2026-12-17', '08:00'); await w.o.tick();
      ok(w.sms.length === 1 && w.sms[0].message === create.SMS.desk_login(), '한 가지뿐이면 그 글 그대로 한 통'); }
    { const w = world({ cfg: ONM, t: kstMs('2026-12-16', '22:00') });
      await w.o.alert('desk_login', 'D원문'); await w.o.alert('privacy', 'P원문');
      w.lms = async () => ({ status: 'failed' }); w.at('2026-12-17', '08:00'); await w.o.tick();
      ok(w.tg.length === 2 && w.tg[0][0] === 'D원문' && w.tg[1][0] === 'P원문', '아침 문자가 안 나가면 원래 글들을 텔레그램으로');
      await w.o.tick(); ok(w.tg.length === 2 && w.sms.length === 1, '그 뒤 중복 0'); }
    { const w = world({ cfg: ONM, t: kstMs('2026-12-16', '22:00') });
      await w.o.alert('desk_login', 'D원문'); w.store.owner_sms = { enabled: false }; const o2 = w.make();
      await o2.tick(); ok(w.tg.length === 1 && w.tg[0][0] === 'D원문' && w.sms.length === 0, '모아 둔 사이 꺼짐 = 버리지 않고 텔레그램으로'); }
    { const w = world({ cfg: ONM, t: kstMs('2026-12-16', '22:00') });
      await w.o.alert('desk_login', 'D'); w.at('2026-12-17', '08:00');
      w.store.owner_sms_state.sending = w.t - 60000;   /* 보내던 중 꺼진 꼴 */
      const o2 = w.make(); await o2.tick(); ok(w.sms.length === 0, '보내던 중 재시작 = 10분 동안은 다시 안 보냄(겹침 막이)');
      w.t += 10 * 60000; await o2.tick(); ok(w.sms.length === 1, '10분 뒤 = 보냄(잃지 않음)'); }

    sec('8. C 갈래(급하지 않은 시스템 글) = 텔레그램 0 · 다음 아침 문자 1통 · 없으면 0통');
    { const w = world({ cfg: ON, t: kstMs('2026-12-16', '08:00') });
      await w.o.tick(); ok(w.sms.length === 0, '없으면 0통');
      w.at('2026-12-16', '14:00');
      for (const k of C_KINDS) ok(await w.o.alert(k, '원문 ' + k) === 'sent', `${k}: 'sent'(묶음에 실림)`);
      await w.o.alert('slowapi', '원문2'); await w.o.alert('cafe24_sync_ok', '정상 변경');
      ok(w.sms.length === 0 && w.tg.length === 0, '바로는 문자 0 · 텔레그램 0(정상 변경만인 동기화 글도 0)');
      await w.o.tick(); w.at('2026-12-16', '20:00'); await w.o.tick(); w.at('2026-12-17', '02:00'); await w.o.tick();
      ok(w.sms.length === 0, '같은 날 낮·밤 tick = 아직 안 보냄');
      w.at('2026-12-17', '07:30'); await w.make().tick();
      ok(w.sms.length === 1 && w.tg.length === 0, '다음 날 아침 = 문자 1통');
      const m = w.sms[0].message;
      ok(/^\[알림\] 급하지 않은 시스템 알림이에요\./.test(m) && m.includes('화면 조회가 느린 때가 있었어요 (2번)') && m.includes('DB 용량') && m.includes('자사몰 가격 맞추기') && m.includes('문자 앱 화면') && m.includes('메모리 맞추기') && m.endsWith(create.DIGEST_TAIL), '글 = 종류마다 한 줄 + 횟수 + 꼬리');
      ok(!m.includes('원문') && !/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(m), '원문·이모지 0');
      ok(w.store.owner_sms_state.last_digest.items.length === 5 && w.store.owner_sms_state.last_digest.items.some(x => x.text === '원문 db_size'), '원문은 상태 줄 last_digest 에 남음(총괄이 읽을 것)');
      w.at('2026-12-17', '09:00'); const o3 = w.make(); await o3.alert('db_size', '또'); await o3.tick();   /* 서버는 한 대 = 앞 인스턴스(w.o)는 더 안 씀 */ w.at('2026-12-17', '20:00'); await o3.tick();
      ok(w.sms.length === 1, '아침 문자 뒤에 생긴 것 = 그날은 안 보냄');
      w.at('2026-12-18', '07:31'); await o3.tick(); ok(w.sms.length === 2, '그다음 날 아침 1통'); }
    { const w = world({ cfg: ONM, t: kstMs('2026-12-16', '22:00') });
      await w.o.alert('desk_login', 'D'); await w.o.alert('db_size', 'S원문'); w.at('2026-12-17', '07:40'); await w.o.tick();
      ok(w.sms.length === 1 && w.sms[0].message.includes('밤사이 확인할 것이 1가지') && w.sms[0].message.includes('그 밖(급하지 않음)') && w.sms[0].message.includes('DB 용량'), '밤 묶음 + 급하지 않은 글 = 한 통에 같이'); }
    { const w = world({ cfg: ON, t: kstMs('2026-12-16', '14:00'), lms: async () => ({ status: 'failed' }) });
      await w.o.alert('db_size', 'S원문'); w.at('2026-12-17', '07:40'); await w.o.tick();
      ok(w.tg.length === 1 && w.tg[0][0] === 'S원문', '아침 문자 실패 = 원문을 텔레그램으로'); }

    sec('9. 알림톡 고장 의심 = 문자도(텔레그램은 호출부가 그대로) · 안 갈 종류 = 문자 0통');
    { const w = world({ cfg: ON });
      ok(await w.o.also('kakao_broken') === 'sent' && w.sms.length === 1 && w.tg.length === 0 && w.sms[0].message === create.SMS.kakao_broken(), 'also(kakao_broken) = 문자 1통(모듈은 텔레그램 안 건드림)');
      w.lms = async () => ({ status: 'failed' }); ok(await w.o.also('kakao_broken') === 'failed' && w.tg.length === 0, '문자 실패여도 also 는 텔레그램을 더 안 보냄(이미 호출부가 보냄)');
      ok(await w.o.also('confirmneed') === 'off' && await w.o.also('order') === 'off', 'also 는 B 갈래만');
      w.lms = async () => ({ mode: 'real', status: 'sent' }); const n0 = w.sms.length;
      for (const k of ['keyword_miss', 'inquiry_fail', 'qna_fail', 'order', 'claim', 'talk', 'staffneed', 'autodone', 'reminder', 'briefing', 'settlement', 'roulette', 'grievance', 'exp_mail', '']) await w.o.alert(k, '글 ' + k);
      ok(w.sms.length === n0 && w.tg.length === 15 && w.tg[0][0] === '글 keyword_miss', '모르는 종류(키워드 미수집·문의 답변 실패·주문·응대 등) = 문자 0 · 종전 텔레그램'); }
    ok(!('inquiry_fail' in create.LANE) && !('qna_fail' in create.LANE), '갈래 표에 문의 자동 답변 실패 없음');
    ok(Object.keys(create.LANE).filter(k => create.LANE[k] === 'B').join() === 'kakao_broken', '둘 다 보내는 것 = 알림톡 고장 의심 하나');

    sec('10. 서버 끼움 확인(글자) — 종전대로 둘 곳은 그대로');
    const rd = f => fs.readFileSync(path.join(ROOT, f), 'utf8').split('\r\n').join('\n');   /* 줄 끝(CRLF·LF) 어느 쪽이어도 같게 */
    const S = rd('server.js'), E = rd('experience.js'), M = rd('owner-sms.js');
    const cnt = (s, a) => s.split(a).length - 1;
    ok(cnt(S, "require('./owner-sms.js')(") === 1 && cnt(S, 'ownerSms.tick()') === 1 && /if \(process\.env\.RENDER\) setInterval\(\(\) => \{ ownerSms\.tick\(\)/.test(S), '장착 1곳 · tick 은 렌더에서만');
    for (const k of ['sms_app', 'slowapi', 'order_fetch', 'collect_fail', 'collect_recover', 'collect_slow', 'memory_sync', 'db_size', 'desk_login', 'confirmneed']) ok(cnt(S, `ownerSms.alert('${k}'`) === 1, `server.js alert('${k}') 1곳`);
    ok(cnt(S, "'biz_order')") === 1 && cnt(S, "'biz_collect', '") === 4 && S.includes("ownerSms.alert(kind || 'biz_collect', text"), '직영몰 = 주문 1 + 수집 4 · naverBizAlert 30분 간격 안에서');
    ok(cnt(S, "ownerSms.also('kakao_broken')") === 1 && S.includes('notifyTelegram(`🚨 알림톡 고장 의심'), '알림톡 고장 의심 = 텔레그램 그대로 + 문자');
    ok(S.includes("? 'cafe24_sync' : 'cafe24_sync_ok'"), '카페24 동기화 = 보류·불일치·오류만 묶음에');
    ok(S.includes('if (inqFailed) notifyTelegram(`⚠️ ${isBiz ?') && S.includes('if (failed) notifyTelegram(`⚠️ ${isBiz ?'), '고객문의·상품문의 자동 답변 실패 = 종전 텔레그램 그대로');
    for (const a of ["notifyTelegram(await alertText('briefing'", "notifyTelegram(await alertText('reminder'", "notifyTelegram(await alertText('settlement'", 'notifyTelegram(`📨 알림톡 ${kakaoSentN}건 발송`)', "notifyTelegram(await alertText('claim'", 'notifyTelegram(`🎡 [룰렛', "notifyTelegram(blocks[i], { html: true, keepNums: true })"]) ok(S.includes(a), '그대로: ' + a.slice(0, 44));
    ok(S.includes("row.key !== 'owner_sms' && row.key !== 'owner_sms_state'"), '설정 API(관리자)에서 두 줄 안 냄');
    ok(S.includes("else if (await alertQuietNow()) await alertNightAcc('confirmneed', n);\n            else notifyTelegram(await alertText('confirmneed', { '건수': n }));"), 'confirmneed 꺼짐 길 = 종전 두 줄 그대로');
    ok(cnt(E, "ownerTell('exp_confirm'") === 1 && cnt(E, "ownerTell('exp_dispatch'") === 1 && cnt(E, "ownerTell('privacy'") === 1 && E.includes('ownerTell(ownerMissKind(row, kind), missTgText(row, kind, reason))'), 'experience.js 네 곳');
    { const mk = new Function(E.match(/const MISS_CENTER_KINDS = [^\n]+/)[0] + '\n' + E.slice(E.indexOf('function ownerMissKind('), E.indexOf('function missTgText(')) + '\nreturn ownerMissKind;')();
      ok(mk({ id: 1 }, 'miss') === '' && mk({ id: 1 }, 'center_login') === '', '예약별 「번호 자동 입력 못 함」 = 종전 텔레그램');
      ok(mk(null, 'center_login') === 'center_login' && mk(null, 'center_store') === 'center_store' && mk(null, 'center_unknown') === 'center_unknown' && mk(null, 'vm_mem') === 'vm_mem' && mk(null, 'vm_oom') === 'vm_oom' && mk(null, 'vm_disk') === 'vm_alert' && mk(null, 'miss') === 'aside_stop' && mk(null, '') === 'aside_stop' && mk(null, 'privacy') === 'privacy', '예약 id 없는 miss = VM·센터·어사이드 종류로');
      for (const k of ['center_login', 'center_store', 'center_unknown', 'vm_mem', 'vm_oom', 'vm_alert', 'aside_stop', 'privacy']) ok(create.LANE[k] === 'A' && typeof create.SMS[k] === 'function', 'miss 종류 ' + k + ' = A · 글 있음'); }
    ok(cnt(S, "}, t => { ownerSms.alert('relay_err', t).catch(() => { }); });") === 3 && cnt(S, '}, notifyTelegram);') === 0, '중계서버 오류 3곳 = 대표 문자 길 · 안 기다림');
    ok(!S.includes("await ownerSms.alert('order_fetch'") && S.includes("else ownerSms.alert('order_fetch', `🛰️ 네이버 주문 수집 실패") && S.includes("ownerSms.alert(kind || 'biz_collect', text, undefined, label ? { label } : undefined).catch(") && !S.includes("await ownerSms.alert(kind || 'biz_collect'"), '주문 수집 실패·직영몰 = 문자를 안 기다림(.catch 만)');
    ok(S.includes("(rep.diffs.length || rep.blocked.length || (mode !== 'fix' && rep.sellState.length) || rep.optSkip.length || (rep.optMismatch && rep.optMismatch.length) || (rep.optMissing && rep.optMissing.length) || rep.errors.length || rep.missing.length) ? 'cafe24_sync' : 'cafe24_sync_ok'"), '카페24 = 미보정 차이·보류·dry 품절·옵션 미수집·불일치·오류·대조 불가 전부 확인할 것');
    { const body = S.slice(S.indexOf('    const parts = [];\n    if (rep.fixed.length)'), S.indexOf("? 'cafe24_sync' : 'cafe24_sync_ok'")); const made = [...body.matchAll(/if \((rep\.[a-zA-Z]+)(?: && rep\.[a-zA-Z]+)?\.length\) parts\.push/g)].map(x => x[1]).sort().join();
      ok(made === 'rep.baseMoved,rep.blocked,rep.diffs,rep.errors,rep.fixed,rep.missing,rep.optMismatch,rep.optMissing,rep.optSkip,rep.sellState', '카페24 글을 만드는 조건 10가지 = 대조한 목록과 같음(새 조건이 생기면 여기서 깨짐): ' + made); }
    ok(S.includes('mask: (t, o) => (o && o.html ? tgMask(t, 4096, !!o.keepNums) : tgMask(t))'), '상태에 남기는 원문 = tgMask 를 거침');
    ok(!S.includes('keyword_miss') && !M.includes('keyword_miss') && S.includes('send = o.send || notifyTelegram, day = o.today || kstTodayStr(), hm = o.hm || krKstHM();') && S.includes('send = o.send || notifyTelegram, noti = o.noti || createNotification'), '키워드 미수집·순위 글 = 둘 다 텔레그램 그대로');
    ok(E.includes('if (res.unknown && deps.notifyTelegram) deps.notifyTelegram(`🍊 체험 예약 메일'), '체험 예약 메일 못 읽음 = 텔레그램 그대로');
    ok(!/01\d[-\s]?\d{3,4}[-\s]?\d{4}/.test(M) && !/01\d{8,9}/.test(S.slice(S.indexOf("require('./owner-sms.js')"), S.indexOf("require('./owner-sms.js')") + 1500)), '코드에 전화번호 없음');
    ok(!/kakao_notify_log|lms_guide_log|sms_messages|sms_threads|audit/i.test(M), '모듈이 이력 표·문자함·audit 에 안 씀');
    { const tell = k => { const out = []; const deps = { ownerSms: { alert: (kind, t) => out.push(['sms', kind, t]) }, notifyTelegram: t => out.push(['tg', t]) }; const f = new Function('deps', E.match(/const ownerTellWith = [^\n]+/)[0] + '\nreturn ownerTellWith(deps);')(deps); f(k, '글'); return out[0]; };
      ok(tell('privacy')[0] === 'sms' && tell('')[0] === 'tg', 'ownerTell: 종류 있으면 문자 길 · 없으면 종전 텔레그램');
      const f2 = new Function('deps', E.match(/const ownerTellWith = [^\n]+/)[0] + '\nreturn ownerTellWith(deps);'); let got = null; f2({ notifyTelegram: t => { got = t; } })('privacy', '글'); ok(got === '글', 'ownerSms 를 안 넘긴 장착(옛 검증) = 종전 텔레그램'); }

    sec('11. 점검 보완 — 읽기 오류·긴 묶음·주문 수집 30분·가림');
    { const w = world({ cfg: ONM, t: kstMs('2026-12-16', '22:00') });   /* ① 상태 읽기 오류 = 빈 상태로 굳히지 않음 */
      await w.o.alert('desk_login', 'D원문'); const o2 = w.make(); w.failGet = new Set(['owner_sms_state']);
      const r = await o2.alert('privacy', 'P원문');
      ok(r === 'sent' && w.tg.length === 1 && w.tg[0][0] === 'P원문' && w.sms.length === 0, '상태 읽기 오류 = 그 글은 텔레그램으로');
      ok(w.store.owner_sms_state.queue.length === 1, 'DB 의 묶음은 안 덮임');
      let threw = false; w.at('2026-12-17', '08:00'); try { await o2.tick(); } catch (_) { threw = true; } ok(threw && w.sms.length === 0, 'tick = 던지고 쉼(호출부가 로그만)');
      w.failGet = null; await o2.tick(); ok(w.sms.length === 1 && w.sms[0].message === create.SMS.desk_login(), '다음 분에 읽히면 모아 둔 것 그대로 보냄'); }
    { const w = world({ cfg: ONM, t: kstMs('2026-12-16', '22:00') });   /* ① 적기 실패 = 메모리에 남고 다음에 다시 적음 */
      w.failSet = true; await w.o.alert('desk_login', 'D'); ok(w.store.owner_sms_state === undefined && w.o._state().queue.length === 1, '적기 실패 = 메모리에는 남음');
      w.failSet = false; w.at('2026-12-17', '03:00'); await w.o.tick(); ok(w.store.owner_sms_state.queue.length === 1, '다음 tick 이 통째로 다시 적음(밤이라 보내진 않음)'); }
    { const w = world({ t: kstMs('2026-12-16', '22:00') }); w.failGet = new Set(['owner_sms']);   /* ⑥ 설정 읽기 오류 ≠ 꺼짐 */
      await w.o.alert('desk_login', 'D'); ok(w.tg.length === 1 && w.sms.length === 0, '한 번도 못 읽음 = 텔레그램');
      w.store.owner_sms_state = { queue: [{ kind: 'privacy', key: '', sms: create.SMS.privacy(), tg: 'P', at: 1 }], digest: {}, fail: {} };
      w.t += 60000; await w.o.tick(); ok(w.tg.length === 1 && w.store.owner_sms_state.queue.length === 1, '한 번도 못 읽음 = tick 쉼(묶음을 텔레그램으로 쏟지 않음)'); }
    { const w = world({ cfg: ON }); await w.o.alert('desk_login', 'D'); w.failGet = new Set(['owner_sms']); w.t += 5 * 60000;
      await w.o.alert('desk_login', 'D2'); ok(w.sms.length === 2 && w.tg.length === 0, '읽기 오류 = 마지막으로 읽은 값(켜짐)으로 계속 문자'); }
    { const w = world({ cfg: ONM, t: kstMs('2026-12-16', '22:00') });   /* ⑥ 꺼져서 쏟을 때 실패 표시도 tg */
      await w.o.alert('collect_fail', 'F', undefined, { key: 'qna', label: '상품문의' }); w.store.owner_sms = { enabled: false }; w.t += 60000; await w.o.tick();
      ok(w.tg.length === 1 && w.store.owner_sms_state.fail.qna === 'tg', '꺼져서 텔레그램으로 쏟음 = 실패 표시 tg');
      w.store.owner_sms = ON; w.t += 60000; await w.o.alert('collect_recover', 'R', undefined, { key: 'qna', label: '상품문의' });
      ok(w.tg.length === 2 && w.tg[1][0] === 'R' && w.sms.length === 0, '그 복구도 텔레그램'); }
    { const w = world({ cfg: ONM, t: kstMs('2026-12-16', '22:00') });   /* ③ 긴 묶음 = 2통까지 나눔 · 남으면 원문 텔레그램 */
      const N = 40; for (let i = 0; i < N; i++) await w.o.alert('collect_slow', '원문' + i, undefined, { key: 'k' + i, label: '아주 긴 이름의 수집 종류 ' + i });
      await w.o.alert('db_size', 'DB원문'); w.at('2026-12-17', '07:31'); await w.o.tick();
      ok(w.sms.length === 2 && w.sms.every(x => x.message.length <= 900), '2통 · 각 900자 안(' + w.sms.map(x => x.message.length).join('·') + ')');
      const inSms = w.sms.map(x => x.message).join('\n'), cntIn = Array.from({ length: N }, (_, i) => i).filter(i => inSms.includes('종류 ' + i + ' 수집')).length;
      ok(cntIn > 0 && cntIn < N && w.tg.length === N - cntIn + 1 && w.tg.some(a => a[0] === 'DB원문') && w.tg.every(a => /원문/.test(a[0])), '못 실은 ' + (N - cntIn) + '개 + 급하지 않은 글 = 원문 텔레그램(버린 것 0)');
      ok(/^\[확인 필요\] 밤사이 확인할 것이 40가지/.test(w.sms[0].message) && /^\[확인 필요\] 밤사이 확인할 것\(이어서\)/.test(w.sms[1].message), '둘째 통 머리 = (이어서)');
      ok(w.store.owner_sms_state.queue.length === 0 && Object.keys(w.store.owner_sms_state.digest).length === 0, '묶음 비움'); }
    { const w = world({ cfg: ONM, t: kstMs('2026-12-16', '22:00') }); let k = 0; w.lms = async () => ({ status: ++k === 1 ? 'sent' : 'failed' });
      for (let i = 0; i < 20; i++) await w.o.alert('collect_slow', '원문' + i, undefined, { key: 'k' + i, label: '아주 긴 이름의 수집 종류 ' + i });
      w.at('2026-12-17', '07:31'); await w.o.tick();
      const in1 = Array.from({ length: 20 }, (_, i) => i).filter(i => w.sms[0].message.includes('종류 ' + i + ' 수집')).length;
      ok(w.sms.length === 2 && w.tg.length === 20 - in1, '둘째 통만 실패 = 거기 실린 것만 텔레그램(' + (20 - in1) + '통)'); }
    { const w = world({ cfg: ON });   /* ④ 주문 수집 실패 = 30분에 1통 */
      await w.o.alert('order_fetch', 'O1'); w.t += 29 * 60000; const r = await w.o.alert('order_fetch', 'O2');
      ok(w.sms.length === 1 && w.tg.length === 0 && r === 'sent', '30분 안 재발 = 문자·텔레그램 둘 다 안 보냄');
      w.t += 2 * 60000; await w.o.alert('order_fetch', 'O3'); ok(w.sms.length === 2, '30분 지나면 다시 1통'); }
    { const w = world({ cfg: ON, lms: async () => ({ status: 'failed' }) });
      await w.o.alert('order_fetch', 'O1'); await w.o.alert('order_fetch', 'O2');
      ok(w.tg.length === 2 && w.tg[1][0] === 'O2', '문자가 안 나간 때 = 시계 안 시작 · 종전대로 매번 텔레그램'); }
    { let rel; const gate = new Promise(r => { rel = r; }); const w = world({ cfg: ON, lms: async () => { await gate; return { mode: 'real', status: 'sent' }; } });
      const p1 = w.o.alert('order_fetch', 'O1'), p2 = w.o.alert('order_fetch', 'O2'), p3 = w.o.alert('collect_fail', 'F', undefined, { key: 'order', label: '주문' });
      await new Promise(r => setTimeout(r, 20)); rel(); await Promise.all([p1, p2, p3]);
      ok(w.sms.length === 1 && w.tg.length === 0, '동시에 셋(8081 둘 + 자동수집 [주문]) = 한 통'); }
    { const w = world({ cfg: ONM, t: kstMs('2026-12-16', '22:00') });   /* ⑨ 남기는 원문 = 가림을 거친 글 */
      await w.o.alert('desk_login', '번호 01012345678 금액 1234567'); await w.o.alert('db_size', '주문 2026121612345 건');
      const st = JSON.stringify(w.store.owner_sms_state);
      ok(!/\d{5,}/.test(st.replace(/"at":\d+/g, '').replace(/"sending":\d+/g, '')) && st.includes('●●●'), '큐·묶음 원문에 긴 숫자 없음(가림)');
      w.at('2026-12-17', '07:31'); await w.o.tick(); ok(!/\d{5,}/.test(JSON.stringify(w.store.owner_sms_state.last_digest.items)), 'last_digest 원문도 가림'); }

    sec('12. #1452-b 밤에도 바로(기본) — night 없음·now = 모으지 않음 · C 갈래만 아침 한 통');
    for (const [name, cfg] of [['night 없음', ON], ['night now', { ...ON, night: 'now' }], ['night 모르는 값', { ...ON, night: 'x' }]]) {
      const w = world({ cfg, t: kstMs('2026-12-16', '23:10') });
      for (const k of A_KINDS.filter(k => k !== 'collect_recover')) await w.o.alert(k, '원문 ' + k, undefined, { key: 'qna', label: '상품문의' });
      ok(w.sms.length === A_KINDS.length - 1 && w.tg.length === 0, name + ': 밤 23:10 A 갈래 전부 = 바로 문자(' + w.sms.length + '통) · 텔레그램 0');
      ok(!w.store.owner_sms_state || w.store.owner_sms_state.queue.length === 0, name + ': 모아 둔 것 0');
      await w.o.alert('collect_recover', 'R', undefined, { key: 'qna', label: '상품문의' }); ok(/^\[다시 정상\]/.test(w.sms[w.sms.length - 1].message), name + ': 밤 복구도 바로');
      ok(await w.o.also('kakao_broken') === 'sent', name + ': 알림톡 고장 의심 문자도 밤에 바로');
      ok(await w.o.direct('privacy') === true && await w.o.direct('db_size') === false && await w.o.direct('nope') === false, name + ': direct() = A·B 만 true');
      const n0 = w.sms.length; await w.o.alert('db_size', 'S원문'); w.at('2026-12-17', '03:00'); await w.o.tick();
      ok(w.sms.length === n0 && w.tg.length === 0, name + ': 급하지 않은 글은 밤에 안 보냄');
      w.at('2026-12-17', '07:31'); await w.o.tick(); ok(w.sms.length === n0 + 1 && /^\[알림\] 급하지 않은/.test(w.sms[n0].message), name + ': 아침 한 통');
      w.at('2026-12-17', '23:00'); await w.o.alert('order_fetch', 'O1'); w.t += 10 * 60000; await w.o.alert('order_fetch', 'O2'); ok(w.sms.length === n0 + 2, name + ': 주문 수집 실패 30분 1통 유지'); }
    ok(await world({ cfg: ONM }).o.direct('privacy') === false && await world({}).o.direct('privacy') === false, 'direct() = morning·꺼짐이면 false');
    { const w = world({ cfg: ONM, t: kstMs('2026-12-16', '22:00') });   /* 바꾸는 순간 이미 모여 있던 것 */
      await w.o.alert('desk_login', 'D'); await w.o.alert('privacy', 'P'); await w.o.alert('db_size', 'S'); ok(w.sms.length === 0, 'morning: 밤엔 모음');
      w.store.owner_sms = ON; const o2 = w.make(); w.at('2026-12-17', '00:30'); await o2.tick();
      ok(w.sms.length === 1 && w.sms[0].message.includes('밤사이 확인할 것이 2가지') && !w.sms[0].message.includes('DB 용량') && w.tg.length === 0, 'now 로 바뀐 뒤 첫 확인 = 모여 있던 급한 것 한 통으로 바로(밤이어도) · 급하지 않은 글은 빼고');
      await o2.tick(); ok(w.sms.length === 1 && Object.keys(w.store.owner_sms_state.digest).length === 1, '중복 0 · 급하지 않은 글은 남음');
      w.at('2026-12-17', '07:31'); await o2.tick(); ok(w.sms.length === 2 && w.sms[1].message.includes('DB 용량'), '아침 = 급하지 않은 글 한 통'); }
    { const E2 = fs.readFileSync(path.join(ROOT, 'experience.js'), 'utf8').split('\r\n').join('\n');
      ok(E2.includes("pv = privacyTellStep(prevPv, nowMs, pend, ownerDirect ? { ...c, privacy_quiet: [0, 0] } : c);") && E2.includes("await deps.ownerSms.direct('privacy')"), '체험 인증 되풀이 알림 = 대표 문자가 바로 가는 설정이면 밤 쉼 안 봄');
      const step = require(path.join(ROOT, 'experience.js'))._auto.privacyTellStep, t0 = kstMs('2026-12-16', '21:00'), st = step(null, t0, 1, {}).next, t1 = kstMs('2026-12-17', '02:00');
      ok(step({ ...st, seen_at: new Date(t1 - 60000).toISOString() }, t1, 1, {}).why === 'quiet' && step({ ...st, seen_at: new Date(t1 - 60000).toISOString() }, t1, 1, { privacy_quiet: [0, 0] }).tell === true, 'privacy_quiet [0,0] = 새벽 2시에도 되풀이 알림(종전 설정이면 쉼)'); }

    console.log(`\n합계 ${pass}/${pass + fail}${fail ? ' · 실패 ' + fail : ''}`);
    process.exit(fail ? 1 : 0);
})().catch(e => { console.error('검증 오류:', e); process.exit(2); });
