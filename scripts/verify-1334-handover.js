// #1334-B2 검증 — scripts/desk/handover.js · config-set.js
//   실행: node scripts/verify-1334-handover.js   (로컬 임시 PostgreSQL 을 새로 만들어 켜고 끝에 끄고 지움 · 127.0.0.1:3461 · 실DB·서버·AI·발송 0)
//   PostgreSQL 실행 폴더 = env PG_BIN 또는 C:/pg1287/bin · ~/tools/pgsql18/bin(없으면 실패로 끝남 = 건너뛰지 않음)
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), { spawnSync, execFileSync } = require('child_process');
const { Pool } = require('pg');
const H = require('./desk/handover.js'), C = require('./desk/config-set.js');
const PORT = Number(process.env.PG_PORT) || 3461;
const BIN = [process.env.PG_BIN, 'C:/pg1287/bin', path.join(os.homedir(), 'tools', 'pgsql18', 'bin')].filter(Boolean).find(d => fs.existsSync(path.join(d, 'initdb.exe')) || fs.existsSync(path.join(d, 'initdb')));
let pass = 0, fail = 0;
const ok = (n, c, x) => { c ? pass++ : fail++; console.log((c ? '  ✅ ' : '  ❌ ') + n + (c || x === undefined ? '' : '  → ' + JSON.stringify(x).slice(0, 400))); };
const bad = async (n, p, re) => { let m = null; try { await p(); } catch (e) { m = e.message; } ok(n, m !== null && (!re || re.test(m)), m); };
const TOKEN = 'SECRETTOKENSECRETTOKENSECRETTOKEN1234';
(async () => {
    if (!BIN) throw new Error('PostgreSQL 실행 폴더를 못 찾음(PG_BIN)');
    const DIR = path.join(process.platform === 'win32' ? 'C:/Users/Public' : os.tmpdir(), 'pg1334-' + process.pid);
    const ctl = (...a) => spawnSync(path.join(BIN, 'pg_ctl'), ['-D', DIR, ...a], { stdio: 'ignore' });
    execFileSync(path.join(BIN, 'initdb'), ['-D', DIR, '-U', 'v', '-A', 'trust', '-E', 'UTF8', '--no-locale'], { stdio: 'ignore' });
    const mk = max => new Pool({ host: '127.0.0.1', port: PORT, user: 'v', database: 'postgres', max: max || 4 });
    const pools = []; const P = m => { const p = mk(m); p.on('error', () => { }); pools.push(p); return p; };
    try {
        if (ctl('-o', `-p ${PORT} -c listen_addresses=127.0.0.1 -c timezone=UTC -c fsync=off`, '-w', 'start').status !== 0) throw new Error('PostgreSQL 이 안 켜짐(포트 ' + PORT + ')');
        const db = P();
        const me = (await db.query(`SELECT host(inet_server_addr()) AS h, current_user AS u, (SELECT count(*)::int FROM information_schema.tables WHERE table_schema = 'public') AS n`)).rows[0];
        if (me.h !== '127.0.0.1' || me.u !== 'v' || me.n !== 0) throw new Error('빈 로컬 시험 DB 가 아님 — 멈춤');
        // 실DB 틀(scripts/db-schema.sql)에서 쓰는 표만 그대로
        const sql = fs.readFileSync(path.join(__dirname, 'db-schema.sql'), 'utf8').replace(/\r\n/g, '\n');
        for (const t of ['agent_office_config', 'audit_logs', 'pending_orders', 'naver_product_backups', 'coupang_item_backups']) {
            const i = sql.indexOf(`CREATE TABLE "${t}" (`); if (i < 0) throw new Error('틀 없음 ' + t);
            const body = sql.slice(i, sql.indexOf('\n);', i) + 3).split('\n').filter(l => !/FOREIGN KEY/.test(l)).join('\n').replace(/,(\n\);)$/, '$1');
            for (const m of body.matchAll(/nextval\('([a-z_]+)'/g)) await db.query(`CREATE SEQUENCE IF NOT EXISTS "${m[1]}"`);
            await db.query(body);
        }
        const N = async (q, a) => (await db.query(q, a)).rows;
        const addOrder = async (id, by, uid) => db.query(`INSERT INTO pending_orders (id, content, created_by, created_by_id, is_deleted) VALUES ($1, 'x', $2, $3, false)`, [id, by, uid]);
        for (const [i, b, u] of [[1, '전승범', 1], [2, '발주컴퓨터', 9], [3, '조가영', 2], [4, '직원', 5], [5, '조가영', 2], [6, '직원', 5], [900, '총괄 기록', 991117]]) await addOrder(i, b, u);

        console.log('① 동시에 적기');
        const four = [P(1), P(1), P(1), P(1)]; await Promise.all(four.map(p => p.query('SELECT 1')));
        const rs = await Promise.all(four.map((p, i) => H.add(p, i + 1, { what: '동시 ' + (i + 1) })));
        ok('연결 4개 동시 add → 줄 4개', new Set(rs.map(r => r.ref)).size === 4 && (await N(`SELECT count(*)::int n FROM audit_logs WHERE action='desk_handover'`))[0].n === 4);
        await Promise.all(Array.from({ length: 60 }, (_, i) => H.add(four[i % 4], 1, { what: '많이 ' + i })));
        ok('60개 더 → 64개 전부', (await H.list(db, { unread: true })).items.length === 64);
        const mix = await Promise.all([H.ack(four[0], [rs[0].ref]), H.add(four[1], 2, { what: 'ack 와 동시' }), H.ack(four[2], [rs[1].ref]), H.add(four[3], 2, { what: 'ack 와 동시2' })]);
        ok('ack 와 add 가 동시여도 둘 다 남음', mix.every(x => x.ok) && (await H.list(db, { unread: true })).items.length === 64);

        console.log('② 읽음');
        let L = await H.list(db, { unread: true });
        ok('md 에 ack 명령 한 줄', H.md(L).includes('handover.js ack ') && H.md(L).split('\n').length > 60);
        await H.ack(db, L.items.map(x => x.ref));
        L = await H.list(db, { unread: true });
        ok('ack 뒤 unread 0 · md 「없음」', L.items.length === 0 && L.missing.length === 0 && /없음/.test(H.md(L)), L);
        ok('전체 보기에는 확인함으로 남음(지우지 않음)', (await H.list(db, {})).items.filter(x => x.read).length === 66);
        await bad('없는 번호 ack 거절', () => H.ack(db, ['h999999']), /없는 번호/);
        await bad('번호 꼴 아님', () => H.ack(db, ["1; DROP"]), /꼴/);

        console.log('③ 적는 글 검사');
        const a1 = await H.add(db, 2, { what: '문의 010-1234-5678 건', where: '주문 2026112969464691 · 옵션 60606854319', before: { tel: '01098765432' }, after: '회사 010-6687-4031 · 064-805-9184', by: '영희' });
        const row = (await N(`SELECT changes, actor_name, target_id FROM audit_logs WHERE id=$1`, [Number(a1.ref.slice(1))]))[0];
        ok('전화 끝 4자리만', /…5678/.test(row.changes.what) && /…5432/.test(row.changes.before) && !/12345678|1234-5678|98765432/.test(JSON.stringify(row.changes)));
        ok('주문번호·옵션 번호·회사 번호는 그대로', row.changes.where === '주문 2026112969464691 · 옵션 60606854319' && /010-6687-4031 · 064-805-9184/.test(row.changes.after));
        ok('공용 계정 = 요청한 분 이름이 같이', row.actor_name === '클코(창구) · 발주컴퓨터(영희)' && row.target_id === 2);
        for (const t of ['비밀번호는 1234', 'sk-ant-abc', 'token: abc']) await bad('거절: ' + t, () => H.add(db, 1, { what: 'x', after: t }), /비밀번호|열쇠/);
        await bad('what 없음', () => H.add(db, 1, { where: 'x' }), /what/);
        await bad('모르는 칸', () => H.add(db, 1, { what: 'x', tool: { name: 'config-set' } }), /모르는 칸/);
        await bad('없는 지시', () => H.add(db, 777, { what: 'x' }), /없는 지시/);
        await bad('지시 번호 꼴', () => H.add(db, '1 OR 1=1', { what: 'x' }), /지시 번호/);
        await H.ack(db, [a1.ref]);

        for (const p of ['tel-010-1234-5678', '010)1234-5678', '(010)1234-5678', '(064)700-5678', '010 - 1234 - 5678', '010—1234—5678', '010–1234–5678', '０１０-１２３４-５６７８', '01012345678', '0647005678', '064-700-5678', '02-123-5678', '0212345678', '070-1234-5678', '0507-1234-5678', '+82-10-1234-5678', '+82 64 700 5678', '010.1234.5678', '번호010-1234-5678입니다', '010-123-5678'])
            { const m = H.maskPhone(p); ok('가림: ' + p, /…5678/.test(m) && m.replace(/\D/g, '') === '5678', m); }
        for (const p of ['2026112969464691', '60606854319', '13749954158', '6400134206', '96402811528', '20261129-0001234', '20261122_133/1795315903421F5il0', 'P00000EF000L', '2026-12-01 15:43', '32,800원 → 29,800원', '99999', 'h31475', '601331878612', '010-6687-4031', '0648059184', '064-805-9181'])
            ok('그대로: ' + p, H.maskPhone(p) === p, H.maskPhone(p));
        for (const t of ['비번 1234', '암호: 가나다', 'pw=abcd', 'PW abcd', '시크릿 값', '인증번호 123456', '인증 번호는 1', 'Authorization: x', 'Bearer abcdef', 'token = abc', '{"token":"abc"}', '토큰: abc', 'api key 1', 'client_secret']) await bad('비밀 글 거절: ' + t, () => H.add(db, 1, { what: 'x', after: t }), /비밀번호|열쇠/);
        for (const t of ['token 칸은 안 건드림', '토큰을 다시 받아야 함', 'experience_auto 의 token 무접촉', '암호화 방식', 'upward 배치', 'powder']) ok('설명 글 통과: ' + t, !!H.clean({ what: t }));

        console.log('④ 적지 않은 변경');
        const nb = async (id, ord, ago, rev) => db.query(`INSERT INTO naver_product_backups (id, product_no, order_id, before_json, patch_json, applied_at, reverted_at, created_by) VALUES ($1, '6400134206', $2, '{}', '{"detail_html":1}', NOW() - make_interval(mins => $3::int), CASE WHEN $4::int IS NULL THEN NULL ELSE NOW() - make_interval(mins => $4::int) END, 'x')`, [id, ord, ago, rev == null ? null : rev]);
        await nb(501, 5, 30); await nb(502, 900, 30); await db.query(`INSERT INTO naver_product_backups (id, product_no, order_id, before_json) VALUES (503, '1', 5, '{}')`);
        await nb(504, 5, 60 * 24 * 40);
        await db.query(`INSERT INTO coupang_item_backups (id, seller_product_id, vendor_item_id, order_id, before_json, applied_at) VALUES (420, '16', '96', 6, '{}', NOW() - interval '10 minutes')`);
        await db.query(`INSERT INTO audit_logs (action, target_type, target_id, changes, source, actor_name, created_at) VALUES ('update','inquiry_scenario',64,'{"order_id":"6"}','desk','클코(창구) · 직원', NOW() - interval '9 minutes'), ('update','mall_sync',900,'{"order_id":900}','desk','x', NOW()), ('desk_claim','pending_order',3,'{}','desk','x', NOW()), ('update','inquiry_scenario',65,'{"order_id":"9999999999999"}','desk','x', NOW()), ('update','order_memo',1,'{}','order_memo','x', NOW())`);
        L = await H.list(db, { unread: true });
        const refs = L.missing.map(x => x.ref), au = L.missing.filter(x => x.ref[0] === 'a');
        ok('사람 지시의 네이버·쿠팡·시나리오 변경이 뜸', refs.includes('n501') && refs.includes('c420') && au.length === 2, L.missing);
        ok('총괄 기록 지시·적용 안 한 보관본·오래된 것·창구 접수 줄은 안 뜸', !refs.includes('n502') && !refs.includes('n503') && !refs.includes('n504') && L.missing.length === 4, refs);
        ok('지시 번호·누구·무엇이 같이', L.missing.find(x => x.ref === 'n501').order === 5 && L.missing.find(x => x.ref === 'n501').who === '조가영' && /detail_html/.test(L.missing.find(x => x.ref === 'n501').what));
        const hx = await H.add(db, 5, { what: '다른 이야기' });
        L = await H.list(db, { unread: true }); ok('같은 지시로 다른 것만 적으면 그대로 뜸(안내 붙음)', L.missing.some(x => x.ref === 'n501' && /적힌|적힘/.test(x.note || '')), L.missing);
        const hy = await H.add(db, 5, { what: '번호가 든 큰 수', backup: '15012 · 5010' }); ok('번호 일부만 겹치면 안 지움', (await H.list(db, { unread: true })).missing.some(x => x.ref === 'n501'));
        const h3 = await H.add(db, 5, { what: '네이버 상세', backup: '501' });
        await H.ack(db, [hx.ref, hy.ref]);
        ok('적으면 빠짐', !(await H.list(db, { unread: true })).missing.some(x => x.ref === 'n501'));
        await new Promise(r => setTimeout(r, 30));
        await db.query(`UPDATE naver_product_backups SET reverted_at = NOW() WHERE id = 501`);
        ok('적은 뒤 되돌리면 다시 뜸', (await H.list(db, { unread: true })).missing.some(x => x.ref === 'n501' && /되돌림/.test(x.what)));
        await H.ack(db, ['n501', 'c420', ...au.map(x => x.ref), h3.ref]);
        L = await H.list(db, { unread: true });
        ok('모두 ack 뒤 0', L.items.length === 0 && L.missing.length === 0, L);
        await new Promise(r => setTimeout(r, 30));
        await db.query(`UPDATE coupang_item_backups SET reverted_at = NOW() WHERE id = 420`);
        ok('ack 뒤 되돌리면 또 뜸', (await H.list(db, { unread: true })).missing.some(x => x.ref === 'c420'));
        await H.ack(db, ['c420']);
        await nb(511, 5, 2); await nb(512, 5, 2); const h5 = await H.add(db, 5, { what: '둘 중 하나', backup: '511' });
        L = await H.list(db, { unread: true }); ok('한 지시 여러 변경 = 적은 것만 지워짐', L.missing.some(x => x.ref === 'n512') && !L.missing.some(x => x.ref === 'n511'), L.missing);
        ok('대상 번호(상품번호)로 적어도 됨', (await H.add(db, 5, { what: '상세', where: '네이버 6400134206' })).ok && !(await H.list(db, { unread: true })).missing.some(x => x.ref === 'n512'));
        await db.query(`INSERT INTO naver_product_backups (id, product_no, order_id, before_json, result_json) VALUES (520, '13999999999', 6, '{}', '{"op":"create"}'), (521, '13888888888', 6, '{}', '{"op":"create_failed"}'), (522, '13777777777', 900, '{}', '{"op":"create"}')`);
        await db.query(`INSERT INTO coupang_item_backups (id, kind, seller_product_id, order_id, before_json, result_json) VALUES (430, 'product', '777', 6, '{}', '{"op":"create_saved"}'), (431, 'product', '778', 6, '{}', NULL)`);
        await db.query(`INSERT INTO audit_logs (action, target_type, changes, source, actor_name) VALUES ('coupang_product_request_approval','coupang_item','{"order_id":6,"seller_product_id":"777"}','coupang-item-write','x'), ('coupang_product_backup','coupang_item','{"order_id":6}','coupang-item-write','x'), ('update','agent_office_config','{}','desk','클코(총괄) · 도구'), ('lms_guide_hold','lms_guide_log','{}','desk','클코(워커2 도구) · 총괄'), ('update','agent_office_config','{}','desk','클코(창구) · 직원')`);
        L = await H.list(db, { unread: true }); const R2 = L.missing.map(x => x.ref);
        ok('네이버 새 상품 등록 · 쿠팡 임시저장이 뜸', R2.includes('n520') && R2.includes('c430') && /새 상품 등록/.test(L.missing.find(x => x.ref === 'n520').what) && /임시저장 등록/.test(L.missing.find(x => x.ref === 'c430').what), L.missing);
        ok('실패한 등록·총괄 기록 등록·보관만 한 것은 안 뜸', !R2.includes('n521') && !R2.includes('n522') && !R2.includes('c431'));
        ok('쿠팡 승인 요청 기록이 뜸 · 쿠팡 보관 기록은 안 뜸', L.missing.filter(x => /request_approval/.test(x.what)).length === 1 && !L.missing.some(x => /product_backup/.test(x.what)));
        ok('지시 번호 없는 총괄·워커 기록은 빠지고 창구 것은 뜸', !L.missing.some(x => /lms_guide/.test(x.what)) && L.missing.filter(x => /agent_office_config/.test(x.what)).length === 1, L.missing);
        ok('최신부터', L.missing.every((x, i) => !i || x.at <= L.missing[i - 1].at));
        await H.ack(db, [...R2, h3.ref, h5.ref, ...L.items.map(x => x.ref)]);
        L = await H.list(db, { unread: true }); ok('모두 ack(쿠팡 승인 요청 a 포함) 뒤 0', !L.items.length && !L.missing.length, L);
        await db.query(`INSERT INTO audit_logs (action, target_type, target_id, changes, source, actor_name) SELECT 'desk_handover','desk_handover',1, jsonb_build_object('what','잘림 '||g),'desk_handover','x' FROM generate_series(1,510) g`);
        await db.query(`INSERT INTO naver_product_backups (id, product_no, order_id, before_json, applied_at) SELECT 1000+g, '99'||g, 6, '{}', NOW() FROM generate_series(1,230) g`);
        L = await H.list(db, { unread: true }); ok('넘치면 500·200 에서 자르고 표시(md 에도)', L.items.length === 500 && L.items_cut && L.missing.length === 200 && L.missing_cut && (H.md(L).match(/잘림/g) || []).length >= 2 && L.items[0].what === '잘림 510', [L.items.length, L.missing.length, L.items[0]]);
        await db.query(`DELETE FROM audit_logs WHERE changes->>'what' LIKE '잘림 %'`); await db.query(`DELETE FROM naver_product_backups WHERE id > 1000`);
        await db.query(`INSERT INTO audit_logs (action, target_type, target_id, changes, source, created_at) VALUES ('desk_handover','desk_handover',1,'{"what":"옛 줄"}','desk_handover', NOW() - interval '20 days')`);
        ok('범위 = --days(20일 전 줄은 14일엔 안 나오고 30일엔 나옴)', !(await H.list(db, { unread: true })).items.length && (await H.list(db, { unread: true, days: 30 })).items.length === 1);
        await db.query(`DELETE FROM audit_logs WHERE changes->>'what' = '옛 줄'`);

        console.log('⑤ 운영값 — 허용 목록');
        const put = (k, v) => db.query(`INSERT INTO agent_office_config (key, value) VALUES ($1, $2::jsonb)`, [k, JSON.stringify(v)]);
        await put('experience_auto', { token: TOKEN, hours: [0, 24], skip: [], enabled: true, daily_max: 30 });
        await put('bot_biz_store', { enabled: true, telegram: true, price_reply: '글', missing_words: ['한라봉', '키위'] });
        await put('naver_discount_over', { by: { 4773814370: 0.6 }, note: 'n' });
        await put('cafe24_sync_ignore_opts', { keys: [], note: 'n' });
        await put('naver_product_write', { put_enabled: true }); await put('order_memo_desk', { token: TOKEN });
        const V = async k => (await N(`SELECT value FROM agent_office_config WHERE key=$1`, [k]))[0];
        for (const k of ['naver_product_write', 'order_memo_desk', 'today_summary2', '__proto__', 'constructor', 'experience_auto_privacy', 'naver_biz_store']) { await bad('목록 밖 plan 거절: ' + k, () => C.plan(db, k, ['enabled=true']), /창구에서 바꾸는 설정이 아니/); await bad('목록 밖 show 거절: ' + k, () => C.show(db, k), /아니에요/); }
        for (const [k, a] of [['experience_auto', 'token=x'], ['experience_auto', 'enabled=false'], ['experience_auto', 'daily_max=1'], ['bot_biz_store', 'price_reply=x'], ['naver_discount_over', 'note=x'], ['naver_discount_over', 'by=x'], ['naver_discount_over', 'by.__proto__=0.6'], ['cafe24_sync_ignore_opts', 'note=x'], ['today_summary', 'toString=true']]) await bad(`칸 거절: ${k} ${a}`, () => C.plan(db, k, [a]), /못 바꿔요/);
        for (const [k, a] of [['today_summary', 'enabled=아마'], ['experience_auto', 'hours=21,8'], ['experience_auto', 'hours=0,25'], ['experience_auto', 'privacy_repeat_min=5'], ['experience_auto', 'privacy_quiet=7,7'], ['naver_discount_over', 'by.4773814370=0.71'], ['naver_discount_over', 'by.4773814370=0.5'], ['naver_discount_over', 'by.4773814370=60'], ['cafe24_sync_ignore_opts', 'keys=레몬'], ['cafe24_sync_ignore_opts', 'keys=|||'], ['cafe24_sync_ignore_opts', 'keys=레몬|이상|5kg|소과'], ['bot_biz_store', 'missing_words=귤'], ['bot_biz_store', 'missing_words='], ['bot_biz_store', 'enabled']]) await bad(`값 거절: ${k} ${a}`, () => C.plan(db, k, [a]));
        await bad('같은 칸 두 번', () => C.plan(db, 'today_summary', ['enabled=true', 'enabled=false']), /두 번/);

        console.log('⑥ 비밀 칸');
        const all = JSON.stringify([await C.show(db), await C.plan(db, 'experience_auto', ['hours=8,21'])]);
        { const sh = await C.show(db); delete sh.config.notify_name_tail;   // #1372 notify_name_tail 의 note(쿠팡 문자 머리 줄)는 허용 칸이라 뺌 · 숨은 note(naver_discount_over 등)는 그대로 봄
          const all2 = JSON.stringify([sh, await C.plan(db, 'experience_auto', ['hours=8,21'])]);
          ok('show·plan 에 토큰·다른 칸 0', !all.includes(TOKEN) && !/daily_max|price_reply|"note"/.test(all2)); }

        console.log('⑦ 반영·되돌리기');
        const tryIt = async (key, args, after) => {
            const before = await V(key), n0 = (await H.list(db, { unread: true })).items.length;
            const p = await C.plan(db, key, args); ok(`${key} plan 은 쓰기 0`, p.changed && JSON.stringify(await V(key)) === JSON.stringify(before));
            await bad(`${key} check 없이 apply 거절`, () => C.apply(db, key, 2, '', args), /check/);
            await bad(`${key} 다른 값으로 바꿔치기 거절`, () => C.apply(db, key, 2, '0123456789', args), /달라요/);
            const a = await C.apply(db, key, 2, p.check, args, '영희'); const v = (await V(key)).value;
            ok(`${key} apply`, a.changed && after(v), v);
            L = await H.list(db, { unread: true }); const h = L.items.find(x => x.ref === a.ref);
            ok(`${key} handover 저절로 1줄(전 값 · 요청한 분)`, L.items.length === n0 + 1 && h && h.before && h.by === '영희' && !JSON.stringify(L).includes(TOKEN) && !('tool' in h));
            await bad(`${key} 같은 check 재사용 거절 또는 변화 없음`, async () => { const x = await C.apply(db, key, 2, p.check, args); if (!x.changed) throw new Error('변화 없음'); }, /변화 없음/);
            const r = await C.revert(db, a.ref, 2); const back = await V(key);
            ok(`${key} revert = 전 값 복귀`, r.changed && require('util').isDeepStrictEqual(back.value, before ? before.value : {}), back);
            ok(`${key} 두 번 되돌려도 그대로`, (await C.revert(db, a.ref, 2)).changed === false);
        };
        await tryIt('experience_auto', ['hours=8,21', 'privacy_repeat_min=120', 'privacy_quiet=22,7'], v => v.token === TOKEN && v.hours[0] === 8 && v.privacy_repeat_min === 120 && v.privacy_quiet[1] === 7 && v.daily_max === 30 && v.enabled === true);
        await tryIt('bot_biz_store', ['missing_words=한라봉, 천혜향', 'telegram=끔'], v => v.missing_words.join() === '한라봉,천혜향' && v.telegram === false && v.price_reply === '글');
        await tryIt('naver_discount_over', ['by.13889784421=0.6', 'by.4773814370=없음'], v => v.by['13889784421'] === 0.6 && !('4773814370' in v.by) && v.note === 'n');
        await tryIt('cafe24_sync_ignore_opts', ['keys=레몬|못난이|5kg|랜덤과,|가정용|3kg|로얄과'], v => v.keys.length === 2 && v.note === 'n');
        await tryIt('today_summary', ['enabled=끔'], v => v.enabled === false);
        ok('과일 빈 열쇠는 🔴 경고', /🔴/.test((await C.plan(db, 'cafe24_sync_ignore_opts', ['keys=|가정용|3kg|로얄과'])).card));
        await db.query(`DELETE FROM agent_office_config WHERE key = 'today_summary'`);
        { const a = await C.apply(db, 'today_summary', 2, '0123456789', ['enabled=없음']); ok('이미 그 값이면 빈 줄을 만들지 않음', a.changed === false && !(await V('today_summary'))); }
        { const p1 = await C.plan(db, 'bot_biz_store', ['telegram=끔']), a1 = await C.apply(db, 'bot_biz_store', 2, p1.check, ['telegram=끔']), p2 = await C.plan(db, 'bot_biz_store', ['enabled=끔']), a2 = await C.apply(db, 'bot_biz_store', 3, p2.check, ['enabled=끔']);
          const r = await C.revert(db, a1.ref, 2); ok('revert 카드에 「그 뒤 다른 변경이 있음」', r.changed && /그 뒤 다른 변경이 있음/.test(r.card) && r.card.includes(a2.ref) && r.later.includes(a2.ref), r);
          const r2 = await C.revert(db, a2.ref, 2); ok('뒤 되돌림도 카드에 앞 변경 표시', r2.changed && /다른 변경/.test(r2.card)); }
        ok('keys= (빈 목록)으로 비우기 = 이미 같음', (await C.plan(db, 'cafe24_sync_ignore_opts', ['keys='])).changed === false);

        console.log('⑧ 겹침');
        const p1 = await C.plan(db, 'today_summary', ['enabled=끔']), p2 = await C.plan(db, 'today_summary', ['enabled=켬']);
        const rr = await Promise.allSettled([C.apply(four[0], 'today_summary', 1, p1.check, ['enabled=끔']), C.apply(four[1], 'today_summary', 2, p2.check, ['enabled=켬'])]);
        ok('둘이 동시에 바꾸면 하나만 되고 하나는 멈춤', rr.filter(x => x.status === 'fulfilled').length === 1 && rr.some(x => x.status === 'rejected' && /달라요/.test(x.reason.message)), rr.map(x => x.status));
        const win = rr.find(x => x.status === 'fulfilled').value;
        const cur = (await V('today_summary')).value.enabled, px = await C.plan(db, 'today_summary', ['enabled=' + !cur]); await C.apply(db, 'today_summary', 1, px.check, ['enabled=' + !cur]);
        await bad('적용 뒤 또 바뀌었으면 되돌리기 멈춤', () => C.revert(db, win.ref, 1), /또 바뀌었/);
        ok('--force 면 되돌림', (await C.revert(db, win.ref, 1, true)).changed === true && (await V('today_summary')).value.enabled === undefined);
        const mine = await H.add(db, 1, { what: '손으로 적은 줄' });
        await bad('config-set 줄이 아니면 되돌리기 거절', () => C.revert(db, mine.ref, 1), /아니에요/);
        const snap = JSON.stringify(await V('bot_biz_store')), pb = await C.plan(db, 'bot_biz_store', ['enabled=끔']);
        await bad('없는 지시 번호면 값도 안 바뀜(한 트랜잭션)', () => C.apply(db, 'bot_biz_store', 777, pb.check, ['enabled=끔']), /없는 지시/);
        ok('값 그대로', JSON.stringify(await V('bot_biz_store')) === snap);
        await db.query(`DELETE FROM agent_office_config WHERE key = 'experience_auto'`);
        await bad('experience_auto 줄이 없으면 만들지 않음', () => C.plan(db, 'experience_auto', ['hours=8,21']), /총괄/);
        ok('줄 안 생김 · 목록 밖 열쇠 무변경', !(await V('experience_auto')) && (await V('order_memo_desk')).value.token === TOKEN && (await V('naver_product_write')).value.put_enabled === true);
    } finally {
        for (const p of pools) try { await p.end(); } catch (e) { /* 끝 */ }
        ctl('-m', 'immediate', '-w', 'stop');
        if (/pg1334-\d+$/.test(DIR)) fs.rmSync(DIR, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
    }
    console.log(`\n결과: 통과 ${pass} · 실패 ${fail}`); process.exit(fail ? 1 : 0);
})().catch(e => { console.error('멈춤:', e.message); process.exit(1); });
