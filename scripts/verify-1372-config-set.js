// #1372 검증 — scripts/desk/config-set.js 에 더한 열쇠 5개(다시 집기 · 쿠팡 문자 머리 줄 · 이벤트 카드 · 텔레그램 켬·끔 · 밤 쉼)
//   실행: node scripts/verify-1372-config-set.js   (로컬 임시 PostgreSQL 을 새로 만들어 켜고 끝에 끄고 지움 · 127.0.0.1:3458 · 실DB·서버·AI·발송 0)
//   PostgreSQL 실행 폴더 = env PG_BIN 또는 C:/pg1287/bin · ~/tools/pgsql18/bin(없으면 실패로 끝남 = 건너뛰지 않음)
//   서버가 실제로 읽는 꼴은 server.js 의 판정 함수를 떼어 같은 값으로 돌려 봄(notifyNameTailCfg · guideEventCardHtml 앞부분 · telegramAlertSettings 병합 · 다시 집기 받기)
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), { spawnSync, execFileSync } = require('child_process');
const { Pool } = require('pg');
const H = require('./desk/handover.js'), C = require('./desk/config-set.js');
const PORT = Number(process.env.PG_PORT) || 3458;
const BIN = [process.env.PG_BIN, 'C:/pg1287/bin', path.join(os.homedir(), 'tools', 'pgsql18', 'bin')].filter(Boolean).find(d => fs.existsSync(path.join(d, 'initdb.exe')) || fs.existsSync(path.join(d, 'initdb')));
const SV = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
let pass = 0, fail = 0;
const ok = (n, c, x) => { c ? pass++ : fail++; console.log((c ? '  ✅ ' : '  ❌ ') + n + (c || x === undefined ? '' : '  → ' + JSON.stringify(x).slice(0, 500))); };
const bad = async (n, p, re) => { let m = null; try { await p(); } catch (e) { m = e.message; } ok(n, m !== null && (!re || re.test(m)), m); };
const kst = (d = 0) => new Date(Date.now() + 9 * 3600e3 + d * 86400e3).toISOString().slice(0, 10);
(async () => {
    if (!BIN) throw new Error('PostgreSQL 실행 폴더를 못 찾음(PG_BIN)');
    const DIR = path.join(process.platform === 'win32' ? 'C:/Users/Public' : os.tmpdir(), 'pg1372-' + process.pid);
    const ctl = (...a) => spawnSync(path.join(BIN, 'pg_ctl'), ['-D', DIR, ...a], { stdio: 'ignore' });
    execFileSync(path.join(BIN, 'initdb'), ['-D', DIR, '-U', 'v', '-A', 'trust', '-E', 'UTF8', '--no-locale'], { stdio: 'ignore' });
    const pools = []; const P = m => { const p = new Pool({ host: '127.0.0.1', port: PORT, user: 'v', database: 'postgres', max: m || 4 }); p.on('error', () => { }); pools.push(p); return p; };
    try {
        if (ctl('-o', `-p ${PORT} -c listen_addresses=127.0.0.1 -c timezone=UTC -c fsync=off`, '-w', 'start').status !== 0) throw new Error('PostgreSQL 이 안 켜짐(포트 ' + PORT + ')');
        const db = P();
        const me = (await db.query(`SELECT host(inet_server_addr()) AS h, current_user AS u, (SELECT count(*)::int FROM information_schema.tables WHERE table_schema = 'public') AS n`)).rows[0];
        if (me.h !== '127.0.0.1' || me.u !== 'v' || me.n !== 0) throw new Error('빈 로컬 시험 DB 가 아님 — 멈춤');
        const sql = fs.readFileSync(path.join(__dirname, 'db-schema.sql'), 'utf8').replace(/\r\n/g, '\n');
        for (const t of ['agent_office_config', 'audit_logs', 'pending_orders', 'order_memo_preorders', 'kakao_notify_log', 'lucky_events', 'naver_product_backups', 'coupang_item_backups']) {
            const i = sql.indexOf(`CREATE TABLE "${t}" (`); if (i < 0) throw new Error('틀 없음 ' + t);
            const body = sql.slice(i, sql.indexOf('\n);', i) + 3).split('\n').filter(l => !/FOREIGN KEY/.test(l)).join('\n').replace(/,(\n\);)$/, '$1');
            for (const m of body.matchAll(/nextval\('([a-z_]+)'/g)) await db.query(`CREATE SEQUENCE IF NOT EXISTS "${m[1]}"`);
            await db.query(body);
        }
        const N = async (q, a) => (await db.query(q, a)).rows;
        const V = async k => { const r = (await N(`SELECT value FROM agent_office_config WHERE key=$1`, [k]))[0]; return r ? r.value : undefined; };
        const put = (k, v) => db.query(`INSERT INTO agent_office_config (key, value) VALUES ($1, $2::jsonb) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`, [k, JSON.stringify(v)]);
        for (const id of [1, 2, 3]) await db.query(`INSERT INTO pending_orders (id, content, created_by, created_by_id, is_deleted) VALUES ($1, 'x', '직원', 5, false)`, [id]);
        const flow = async (key, args, by) => { const p = await C.plan(db, key, args); if (!p.changed) return { p }; const a = await C.apply(db, key, 2, p.check, args, by || '영희'); return { p, a }; };

        console.log('① 다시 집기(kakao_notify_pick_request)');
        // 발송 전 주문 표: 오늘 결제 2 · 어제 결제 1 · 결제 시각 없음 1 · 쿠팡 같은 번호 1
        const pre = (ch, k, pno, paidKst) => db.query(`INSERT INTO order_memo_preorders (channel, order_key, product_order_no, paid_at) VALUES ($1, $2, $3, $4::timestamptz)`, [ch, k, pno, paidKst ? paidKst + '+09:00' : null]);
        await pre('naver', '2026120300000001', '2026120300000001', kst() + ' 10:05'); await pre('naver', '2026120300000002', null, kst() + ' 00:10');
        await pre('naver', '2026120200000003', '2026120200000003', kst(-1) + ' 23:50'); await pre('naver', '2026120300000004', '2026120300000004', null);
        await pre('coupang', '2026120300000009|1', '2026120300000009', kst() + ' 09:00');
        await db.query(`INSERT INTO kakao_notify_log (order_key, product_name, mode, status) VALUES ('2026120300000005', 'x', 'real', 'sent')`);
        await pre('naver', '2026120300000005', '2026120300000005', kst() + ' 08:00');
        await bad('주문번호 꼴 아님 거절', () => C.plan(db, 'kakao_notify_pick_request', ['order_keys=abc']), /숫자 10~20자리/);
        await bad('6건 거절', () => C.plan(db, 'kakao_notify_pick_request', ['order_keys=' + Array.from({ length: 6 }, (_, i) => '202612030000001' + i).join(',')]), /5건까지/);
        await bad('발송 전 주문 표에 없음 거절', () => C.plan(db, 'kakao_notify_pick_request', ['order_keys=2026120399999999']), /발송 전 네이버 주문에 없어요/);
        await bad('쿠팡 주문 번호는 거절(네이버만)', () => C.plan(db, 'kakao_notify_pick_request', ['order_keys=2026120300000009']), /네이버 주문에 없어요/);
        await bad('어제 결제 거절', () => C.plan(db, 'kakao_notify_pick_request', ['order_keys=2026120200000003']), /오늘 결제한 주문만/);
        await bad('결제 시각 없음 거절', () => C.plan(db, 'kakao_notify_pick_request', ['order_keys=2026120300000004']), /결제 시각 없음/);
        await bad('이미 안내 이력 = 중복 막이로 거절', () => C.plan(db, 'kakao_notify_pick_request', ['order_keys=2026120300000005']), /이미 안내 기록이 있어/);
        await bad('여럿 중 하나라도 안 되면 전부 거절', () => C.plan(db, 'kakao_notify_pick_request', ['order_keys=2026120300000001,2026120200000003']), /오늘 결제/);
        ok('거절 동안 설정 줄 안 생김', (await V('kakao_notify_pick_request')) === undefined);
        let r = await flow('kakao_notify_pick_request', ['order_keys=2026-1203-0000-0001']);
        ok('오늘 결제 1건(하이픈 섞어도) = plan → apply', r.p.changed && /한 번 집고 지워져요/.test(r.p.card) && JSON.stringify((await V('kakao_notify_pick_request')).order_keys) === '["2026120300000001"]', [r.p, await V('kakao_notify_pick_request')]);
        r = await flow('kakao_notify_pick_request', ['order_keys=2026120300000002']);
        ok('아직 안 집힌 요청이 있으면 합침(앞 요청 안 지움) · 오늘 0시대 결제도 오늘', /앞 요청 1건과 같이/.test(r.p.card) && JSON.stringify((await V('kakao_notify_pick_request')).order_keys) === '["2026120300000001","2026120300000002"]', r.p);
        ok('같은 번호 다시 = 이미 그 값', (await C.plan(db, 'kakao_notify_pick_request', ['order_keys=2026120300000001'])).changed === false);
        // 서버가 읽는 꼴(server.js 같은 줄 판정을 그대로)
        const pick = await V('kakao_notify_pick_request'), ps = new Set();
        for (const k of (Array.isArray(pick.order_keys) ? pick.order_keys : []).slice(0, 5)) { const s = String(k || '').replace(/\D/g, ''); if (s.length >= 10) ps.add(s); }
        ok('서버 받기 줄 꼴이 지금 server.js 와 같음', SV.includes(`for (const k of (Array.isArray(pick.order_keys) ? pick.order_keys : []).slice(0, 5)) { const s = String(k || '').replace(/\\D/g, ''); if (s.length >= 10) pickSet.add(s); }`) && SV.includes(`if (pickSet.has(k) && seenSet.has(k))`) === false && /for \(const k of pickSet\) if \(seenSet\.has\(k\)\) pickNote\[k\] = '이력 있음 — 보내지 않음\(중복 막이\)'/.test(SV));
        ok('서버가 받는 번호 = 넣은 2건', ps.size === 2 && ps.has('2026120300000001') && ps.has('2026120300000002'));
        const hp = (await H.list(db, { unread: true })).items.filter(x => /다시 집기/.test(x.what)).pop();
        await db.query(`DELETE FROM agent_office_config WHERE key = 'kakao_notify_pick_request'`);   // 서버가 집고 지운 꼴
        r = await C.revert(db, hp.ref, 2);
        ok('서버가 지운 뒤 revert = 「이미 처리」 · 줄 안 되살림', r.changed === false && /이미 서버가 집어/.test(r.card) && (await V('kakao_notify_pick_request')) === undefined, r);
        await put('kakao_notify_pick_result', { at: 'x', items: [{ key: '2026120300000001', note: null, log: { status: 'sent' } }] });
        const sh = await C.show(db, 'kakao_notify_pick_request');
        ok('show 에 서버의 마지막 결과', sh.config.kakao_notify_pick_request.now.last_result.items[0].key === '2026120300000001');

        console.log('② 쿠팡 문자 머리 줄(notify_name_tail)');
        await put('notify_name_tail', { until: '2026-11-26', has: ['산하홍'], not: [], tail: ' (행사)', note: '옛 줄', memo: '다른 칸' });
        await bad('없는 날짜 거절', () => C.plan(db, 'notify_name_tail', ['until=2026-02-30']), /없는 날짜/);
        await bad('날짜 꼴 거절', () => C.plan(db, 'notify_name_tail', ['until=12/10']), /YYYY-MM-DD/);
        await bad('note 이모지 거절(문자)', () => C.plan(db, 'notify_name_tail', ['note=당첨 안내 🎁']), /이모지/);
        await bad('tail 31자 거절', () => C.plan(db, 'notify_name_tail', ['tail=' + '가'.repeat(31)]), /1~30자/);
        await bad('note 주소 거절', () => C.plan(db, 'notify_name_tail', ['note=https://x.kr 확인']), /주소/);
        await bad('목록 밖 칸(memo) 거절', () => C.plan(db, 'notify_name_tail', ['memo=x']), /못 바꿔요/);
        const until = kst(5);
        let p = await C.plan(db, 'notify_name_tail', [`until=${until}`, 'note=12월 행사 주문 고객님께 드리는 안내']);
        ok('plan 카드에 「응모 대상 마지막 발송일」 경고 늘', /응모 대상 마지막 발송일/.test(p.card) && /11\/27/.test(p.card), p.card);
        r = await flow('notify_name_tail', [`until=${until}`, 'note=12월 행사 주문 고객님께 드리는 안내']);
        let v = await V('notify_name_tail');
        ok('apply = 그 칸만 · 다른 칸(memo·has·tail) 그대로', v.until === until && v.note === '12월 행사 주문 고객님께 드리는 안내' && v.memo === '다른 칸' && v.has[0] === '산하홍' && v.tail === ' (행사)', v);
        // 서버 판정 그대로 돌려 봄
        const nt = SV.slice(SV.indexOf('function notifyNameTailCfg('), SV.indexOf('function notifyNameWithTail('));
        const cfgFn = new Function('_nameTail', nt + '\nreturn notifyNameTailCfg;')({ v });
        ok('서버 판정 = 켜짐(산하홍 옵션) · 다른 품목 꺼짐', !!cfgFn('산하홍 로얄과 3kg') && !cfgFn('노지감귤 10kg'));
        p = await C.plan(db, 'notify_name_tail', ['until=없음']);
        ok('until=없음 = 끔 경고', /빼면 꺼져요/.test(p.card));
        await C.apply(db, 'notify_name_tail', 2, p.check, ['until=없음']);
        ok('서버 판정 = 꺼짐', !new Function('_nameTail', nt + '\nreturn notifyNameTailCfg;')({ v: await V('notify_name_tail') })('산하홍 로얄과 3kg'));
        p = await C.plan(db, 'notify_name_tail', ['has=']);
        ok('has 비우면 🔴 아무 주문에도 안 붙음 경고', /🔴 낱말이 없으면/.test(p.card));
        const hn = (await H.list(db, { unread: true })).items.filter(x => /쿠팡 발송 문자/.test(x.what))[0];   // 최신 = until=없음
        await bad('그 뒤 또 바뀌었으면 revert 멈춤', () => C.revert(db, (r.a || {}).ref, 2), /또 바뀌었/);
        r = await C.revert(db, hn.ref, 2);
        ok('revert(끔 → 앞 날짜)', r.changed && (await V('notify_name_tail')).until === until);

        console.log('③ 이벤트 카드(guide_event_card)');
        await bad('줄 없으면 안 만듦', () => C.plan(db, 'guide_event_card', ['enabled=끔']), /설정 줄이 없어요/);
        await put('guide_event_card', { enabled: true, title: '이벤트', lines: ['a'], btn: 'b', url: 'https://event.akkome.com/lucky.html', start: '2026-12-10', end: '2026-12-20' });
        for (const a of ['title=x', 'url=https://x.kr', 'lines=x', 'btn=x']) await bad('글·주소 칸 거절: ' + a, () => C.plan(db, 'guide_event_card', [a]), /못 바꿔요/);
        p = await C.plan(db, 'guide_event_card', ['start=2026-12-21']);
        ok('시작 > 끝 🔴 경고 · 회차 없음 = 회차 경고 없음', /🔴 시작이 끝보다 뒤/.test(p.card) && !/이벤트 관리 회차/.test(p.card), p.card);
        await db.query(`INSERT INTO lucky_events (title, data, is_current) VALUES ('겨울 이벤트', $1::jsonb, TRUE)`, [JSON.stringify({ event: { start: '2026-12-10', end: '2026-12-15', announce: '2026-12-17', guide_card: { enabled: true } } })]);
        p = await C.plan(db, 'guide_event_card', ['end=2026-12-25']);
        ok('회차 끝(발표 +3 = 12-20)과 다르면 경고 · 이벤트 관리 저장 때 덮인다', /회차 「겨울 이벤트」 값과 달라요\(회차 = 끝 2026-12-20\)/.test(p.card) && /다시 써져요/.test(p.card), p.card);
        p = await C.plan(db, 'guide_event_card', ['end=2026-12-20', 'enabled=끔']);
        ok('회차 값과 같으면 회차 경고 없음', p.changed === true && !/회차/.test(p.card), p);
        r = await flow('guide_event_card', ['enabled=끔']);
        v = await V('guide_event_card');
        ok('끔 apply = enabled 만 · 글·주소 그대로', v.enabled === false && v.title === '이벤트' && v.url.startsWith('https://') && v.lines.length === 1, v);
        const gh = SV.slice(SV.indexOf('function guideEventCardHtml('), SV.indexOf('const title = guideEsc(cfg.title'));
        const ghFn = new Function('cfg', 'nowMs', 'opt', gh.replace(/^function guideEventCardHtml\(cfg, nowMs, opt\) \{/, '') + '\nreturn "SHOW";');
        ok('서버 판정 = 끔이면 카드 없음', ghFn(v, Date.parse('2026-12-12T03:00:00Z')) === '');
        ok('켬 + 기간 안이면 카드 보임(같은 판정)', ghFn(Object.assign({}, v, { enabled: true }), Date.parse('2026-12-12T03:00:00Z')) === 'SHOW');
        ok('revert = 다시 켬', (await C.revert(db, r.a.ref, 2)).changed && (await V('guide_event_card')).enabled === true);

        console.log('④ 텔레그램 켬·끔(telegram_alert_settings)');
        await put('telegram_alert_settings', { order: false, claim: true, settlement: false, autodone: true, staffneed: true, reminder: true, briefing: false, office: false, kakaosend: true, ccbox: false, confirmneed: true });
        await bad('모르는 종류 거절', () => C.plan(db, 'telegram_alert_settings', ['inquiry=끔']), /못 바꿔요/);
        await bad('켬/끔 아닌 값', () => C.plan(db, 'telegram_alert_settings', ['claim=가끔']), /켬\/끔/);
        p = await C.plan(db, 'telegram_alert_settings', ['claim=끔']);
        ok('끄면 못 받는 알림 이름', /끄면 못 받음: 반품·교환 알림/.test(p.card), p.card);
        p = await C.plan(db, 'telegram_alert_settings', ['kakaosend=끔', 'order=켬']);
        ok('order 켬 = 다시 받음 · kakaosend 끔 = 못 받음', /다시 받음: 신규 주문/.test(p.card) && /끄면 못 받음: 주문 안내 알림톡/.test(p.card), p.card);
        p = await C.plan(db, 'telegram_alert_settings', ['confirmneed=켬']);
        ok('같은 값 = 이미 그 값', p.changed === false);
        await put('telegram_alert_settings', { order: true, briefing: true });
        p = await C.plan(db, 'telegram_alert_settings', ['order=끔', 'briefing=끔']);
        ok('order 끔 → kakaosend 도 안 옴 · briefing 끔 → 밤 알림 화면에만', /kakaosend\)도 이 알림 글에 붙어/.test(p.card) && /아침 묶음이 없어/.test(p.card), p.card);
        r = await flow('telegram_alert_settings', ['claim=끔']);
        v = await V('telegram_alert_settings');
        // 서버 병합(telegramAlertSettings) 그대로
        const keys = JSON.parse(SV.match(/const TELEGRAM_ALERT_KEYS = (\[[^\]]+\])/)[1].replace(/'/g, '"')), off = JSON.parse(SV.match(/const TELEGRAM_ALERT_DEFAULT_OFF = (\[[^\]]+\])/)[1].replace(/'/g, '"'));
        const eff = {}; for (const k of keys) eff[k] = !off.includes(k); for (const k of keys) if (typeof v[k] === 'boolean') eff[k] = v[k];
        ok('도구 종류 11개 = server.js 키·기본 꺼짐과 같음', JSON.stringify(Object.keys(C.ALLOW.telegram_alert_settings.fields)) === JSON.stringify(keys) && JSON.stringify(off) === '["office","kakaosend","ccbox"]');
        ok('서버 병합 = claim 꺼짐 · 나머지 그대로', eff.claim === false && eff.order === true && eff.briefing === true && eff.office === false);
        p = await C.plan(db, 'telegram_alert_settings', ['office=없음']);
        ok('「없음」 = 기본값(office 기본 꺼짐) → 바뀜 없음이면 경고 없음', p.changed === false || !/office/.test(p.card.split('\n').slice(1).join('')), p);
        ok('revert = claim 켬', (await C.revert(db, r.a.ref, 2)).changed && (await V('telegram_alert_settings')).claim === undefined);

        console.log('⑤ 밤 쉼(alert_quiet)');
        await put('alert_quiet', { night_start: '21:30', night_end: '07:30', briefing_time: '07:30', reminder_min: 30, night_pass: ['talk', 'inquiry', 'qna', 'claim'] });
        for (const a of ['night_start=25:00', 'night_end=7:30', 'reminder_min=5', 'reminder_min=721', 'night_pass=talk,order', 'night_start=없음x']) await bad('값 거절: ' + a, () => C.plan(db, 'alert_quiet', [a]));
        p = await C.plan(db, 'alert_quiet', ['night_pass=talk,inquiry', 'night_start=22:00']);
        ok('night_pass 빼면 「밤엔 아침까지 쉼」 · 체험 쉼은 따로라는 안내', /밤엔 아침까지 쉼: qna, claim/.test(p.card) && /privacy_quiet/.test(p.card), p.card);
        r = await flow('alert_quiet', ['night_pass=talk,inquiry', 'night_start=22:00']);
        v = await V('alert_quiet');
        ok('apply = 두 칸만 · 다른 칸 그대로', v.night_start === '22:00' && v.night_end === '07:30' && v.reminder_min === 30 && v.night_pass.join() === 'talk,inquiry', v);
        ok('night_pass= (빈 목록) = 밤엔 다 쉼', (await C.plan(db, 'alert_quiet', ['night_pass='])).card.includes('밤엔 아침까지 쉼: talk, inquiry'));
        ok('revert', (await C.revert(db, r.a.ref, 2)).changed && (await V('alert_quiet')).night_pass.length === 4 && (await V('alert_quiet')).night_start === '21:30');

        console.log('⑦ 보완(워커2 점검)');
        // 1 tail 앞 공백 한 칸 살림 · 없으면 경고
        p = await C.plan(db, 'notify_name_tail', ['tail= (특가)']);
        ok('tail=" (특가)" = 앞 공백 한 칸 살림(카드 「→  (특가)」) · 붙음 경고 없음', p.changed && p.card.includes('→  (특가)') && !/띄어쓰기 없이/.test(p.card), p);
        await put('notify_name_tail', { has: ['산하홍'] });
        r = await flow('notify_name_tail', ['tail=   (행사) ']);
        ok('앞 공백 여러 칸·뒤 공백 = 앞 한 칸만 남김', (await V('notify_name_tail')).tail === ' (행사)', await V('notify_name_tail'));
        p = await C.plan(db, 'notify_name_tail', ['tail=(행사)']);
        ok('앞 공백 없으면 「띄어쓰기 없이 붙어요」 경고', /띄어쓰기 없이 바로 붙어요/.test(p.card), p.card);
        await bad('공백만 꼬리 거절', () => C.plan(db, 'notify_name_tail', ['tail=   ']));
        // 2 until 14일 넘음 🔴 · has 없이 until·tail
        p = await C.plan(db, 'notify_name_tail', [`until=${kst(15)}`]);
        ok('until 오늘+15일 = 🔴 14일 경고(막지 않음)', p.changed && /🔴 오늘부터 14일이 넘는/.test(p.card), p.card);
        p = await C.plan(db, 'notify_name_tail', [`until=${kst(14)}`]);
        ok('until 오늘+14일 = 14일 경고 없음', p.changed && !/14일이 넘는/.test(p.card), p.card);
        await db.query(`DELETE FROM agent_office_config WHERE key = 'notify_name_tail'`);
        p = await C.plan(db, 'notify_name_tail', [`until=${kst(3)}`, 'tail= (행사)']);
        ok('줄 없을 때 has 없이 until·tail = 「has 가 없어 꺼진 채」 🔴', /🔴 has\(붙일 주문 낱말\)가 없어 꺼진 채예요/.test(p.card), p.card);
        p = await C.plan(db, 'notify_name_tail', [`until=${kst(3)}`, 'has=산하홍']);
        ok('has 같이 넣으면 그 경고 없음', !/꺼진 채예요/.test(p.card), p.card);
        // 3 텔레그램 놓치면 안 되는 4종
        await put('telegram_alert_settings', {});
        p = await C.plan(db, 'telegram_alert_settings', ['claim=끔', 'staffneed=끔', 'confirmneed=끔', 'reminder=끔', 'autodone=끔']);
        ok('claim·staffneed·confirmneed·reminder 끄기 = 🔴 + 「화면을 안 보면 놓쳐요」 4줄', (p.card.match(/🔴 끄면 못 받음: .*화면을 안 보면 놓쳐요/g) || []).length === 4 && /수기 발주확인/.test(p.card) && /직원 답이 필요한 문의/.test(p.card) && /반품·교환\)/.test(p.card), p.card);
        ok('autodone 끄기 = 🔴 없음(일반)', /\n  ⚠ 끄면 못 받음: 문의 답변완료 알림/.test(p.card), p.card);
        // 4 밤 쉼 조합
        await put('alert_quiet', { night_start: '21:30', night_end: '07:30', briefing_time: '07:30', reminder_min: 30 });
        p = await C.plan(db, 'alert_quiet', ['night_end=21:30']);
        ok('시작 = 끝 = 🔴 밤 쉼 통째로 꺼짐', /🔴 밤 쉼 시작과 끝이 같아\(21:30\)/.test(p.card), p.card);
        p = await C.plan(db, 'alert_quiet', ['briefing_time=07:00']);
        ok('아침 묶음 07:00 < 끝 07:30 = 🔴 묶음이 쉼 안', /🔴 아침 묶음\(07:00\)이 밤 쉼\(21:30~07:30\) 안/.test(p.card), p.card);
        p = await C.plan(db, 'alert_quiet', ['briefing_time=08:00']);
        ok('아침 묶음 08:00 = 경고 없음', p.changed && !/🔴/.test(p.card), p.card);
        p = await C.plan(db, 'alert_quiet', ['night_end=09:00']);
        ok('끝만 늦춰 묶음(07:30)이 쉼 안으로 = 🔴', /🔴 아침 묶음\(07:30\)/.test(p.card), p.card);
        await db.query(`DELETE FROM agent_office_config WHERE key = 'alert_quiet'`);
        p = await C.plan(db, 'alert_quiet', ['reminder_min=60']);
        ok('줄 없을 때 = 서버 기본값(21:30~07:30 · 07:30)으로 봄 = 경고 없음', p.changed && !/🔴/.test(p.card), p.card);

        console.log('⑥ 공통');
        const L = await H.list(db, { unread: true });
        ok('apply·revert 마다 handover 한 줄(요청한 분 · 전 값)', L.items.length >= 10 && L.items.filter(x => x.by === '영희').length >= 6 && L.items.every(x => x.before !== undefined));
        for (const k of ['order_memo_desk', 'naver_product_write', 'kakao_notify_pick_result', 'alert_night_acc', 'telegram_alert_templates', 'kakao_notify_checkpoint']) await bad('목록 밖 거절: ' + k, () => C.plan(db, k, ['enabled=true']), /창구에서 바꾸는 설정이 아니/);
        const sa = JSON.stringify(await C.show(db));
        ok('show 전체가 돔(새 열쇠 5개 포함)', ['kakao_notify_pick_request', 'notify_name_tail', 'guide_event_card', 'telegram_alert_settings', 'alert_quiet'].every(k => sa.includes(`"${k}"`)));
    } finally {
        for (const p of pools) try { await p.end(); } catch (e) { /* 끝 */ }
        ctl('-m', 'immediate', '-w', 'stop');
        if (/pg1372-\d+$/.test(DIR)) fs.rmSync(DIR, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
    }
    console.log(`\n결과: 통과 ${pass} · 실패 ${fail}`); process.exit(fail ? 1 : 0);
})().catch(e => { console.error('멈춤:', e.stack || e.message); process.exit(1); });
