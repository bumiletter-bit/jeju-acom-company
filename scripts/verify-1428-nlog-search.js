// #1428 검증 — 알림 발송 이력 검색: 이름(주문자·받는 분)·받는 분 번호(안심번호)로도 찾기 + 곁표 notify_who 채우기
//   🔴 실DB·실서버·네이버·카페24·쿠팡 0 · DB = 이 PC 메모리 PGlite · 가짜 이름·번호만 · 서버 기동 0
//   server.js 의 실코드를 떼어 돌림: ① 곁표 만들기 문장(initDB) ② nlogWhoRow·nlogWhoSave·nlogWhoSaveMany ③ GET /api/agent-office/notify-logs 처리기(지금 판 + HEAD 판)
//   실행: PGLITE_DIR=<@electric-sql/pglite 가 깔린 폴더> node scripts/verify-1428-nlog-search.js   (안 주면 ~/.akkome/pglite)
'use strict';
const fs = require('fs'), path = require('path'), os = require('os'), { execSync } = require('child_process');
const ROOT = path.join(__dirname, '..');
const PGDIR = process.env.PGLITE_DIR || path.join(os.homedir(), '.akkome', 'pglite');
if (!fs.existsSync(path.join(PGDIR, 'node_modules', '@electric-sql', 'pglite'))) { console.log('PGLITE_DIR 필요(@electric-sql/pglite 가 깔린 폴더) — ' + PGDIR); process.exit(2); }
const { PGlite } = require(path.join(PGDIR, 'node_modules', '@electric-sql', 'pglite'));
let pass = 0, fail = 0; const ok = (c, m, d) => { c ? pass++ : fail++; console.log((c ? '  ✅ ' : '  ❌ ') + m + (c || d == null ? '' : ' — ' + JSON.stringify(d).slice(0, 400))); };
const J = x => JSON.stringify(x);
const svNow = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8').replace(/\r\n/g, '\n');
const svHead = execSync('git show 1edb1a7:server.js'   /* #1431 「종전」 = #1428 직전 커밋으로 고정(HEAD 는 이제 #1428 을 품음) */, { cwd: ROOT, maxBuffer: 64 * 1024 * 1024 }).toString('utf8').replace(/\r\n/g, '\n');
const cut = (sv, a, b) => { const i = sv.indexOf(a), j = sv.indexOf(b, i + a.length); if (i < 0 || j < 0) throw new Error('server.js 에서 못 찾음: ' + a.slice(0, 40)); return sv.slice(i, j); };

(async () => {
    const db = new PGlite();
    let last = null, boom = false;   // last = 목록 쿼리(LIMIT … OFFSET …) 결과 · boom = 곁표 쓰기를 일부러 실패시킴
    const pool = { query: async (sql, params) => {
        if (boom && /notify_who/.test(sql)) throw new Error('시험용 실패');
        const r = await db.query(sql, params || []);
        const out = { rows: r.rows || [], rowCount: r.affectedRows != null && !(r.rows || []).length ? r.affectedRows : (r.rows || []).length };
        if (/LIMIT \d+ OFFSET \d+/.test(sql)) last = out.rows;
        return out;
    } };
    // 가짜 표 — 이 메모리 DB 안에서만(이름 가드: 표가 이미 있으면 멈춤)
    const pre = await db.query(`SELECT count(*)::int n FROM information_schema.tables WHERE table_name IN ('kakao_notify_log','lms_guide_log','notify_who')`);
    if (pre.rows[0].n !== 0) throw new Error('빈 메모리 DB 가 아니에요 — 멈춤');
    await db.exec(`
      CREATE TABLE kakao_notify_log (id SERIAL PRIMARY KEY, order_key VARCHAR(50) UNIQUE, product_name TEXT, receiver_masked VARCHAR(20), message TEXT, mode VARCHAR(20), status VARCHAR(30), error TEXT,
        confirm_status VARCHAR(20), confirm_error TEXT, confirmed_at TIMESTAMP, created_at TIMESTAMP DEFAULT NOW(), resend_count INT DEFAULT 0, deleted_at TIMESTAMP, backfill BOOLEAN DEFAULT FALSE, order_at TIMESTAMP, cp_name VARCHAR(50), cp_tel VARCHAR(30));
      CREATE TABLE lms_guide_log (id SERIAL PRIMARY KEY, order_key VARCHAR(50) UNIQUE, product_name TEXT, receiver_masked VARCHAR(20), message TEXT, mode VARCHAR(20), status VARCHAR(30), error TEXT,
        created_at TIMESTAMP DEFAULT NOW(), resend_count INT DEFAULT 0, order_at TIMESTAMP, cp_name VARCHAR(50), cp_tel VARCHAR(30));`);

    console.log('① 곁표 만들기(initDB 실문장)');
    const ddl = cut(svNow, 'CREATE TABLE IF NOT EXISTS notify_who (', ')`);') + ')';
    await db.exec(ddl); await db.exec(ddl);
    const cols = (await db.query(`SELECT column_name c FROM information_schema.columns WHERE table_name='notify_who' ORDER BY ordinal_position`)).rows.map(r => r.c);
    ok(J(cols) === J(['order_key', 'buyer_name', 'recv_name', 'recv_masked', 'created_at']), '칸 = order_key·buyer_name·recv_name·recv_masked·created_at · 두 번 돌려도 됨', cols);
    ok(!/tel|phone/i.test(cols.join(',')), '원번호를 담을 칸 없음(가린 꼴 칸뿐)');

    console.log('② 채우기 함수(실코드)');
    const kakaoNotify = require(path.join(ROOT, 'kakao-notify.js'));
    const W = new Function('pool', 'kakaoNotify', cut(svNow, '// #1428 이력 검색용 곁표(notify_who) 채우기', '// #412(대표 GO 8/26)') + '\nreturn { nlogWhoRow, nlogWhoSave, nlogWhoSaveMany };')(pool, kakaoNotify);
    ok(J(W.nlogWhoRow('k1', ' 홍길동 ', '김받는', '0502-1234-3393')) === J(['k1', '홍길동', '김받는', '050****3393']), '줄 = 이름 다듬음 · 안심번호는 가린 꼴(050****3393)');
    ok(J(W.nlogWhoRow('k1', '', null, '12')) === J(['k1', null, null, null]) && W.nlogWhoRow('k1', 'a', 'b', '__MASKED__')[3] === null, '빈 이름·못 가리는 번호 = null');
    const NOWK = '2026120911111111', K2 = '2026120922222222', C24 = 'c24:20261209-0000011', CP = 'cp:900001', DEL = '2026120933333333', F = '2026120944444444';
    await db.exec(`
      INSERT INTO kakao_notify_log (order_key, product_name, receiver_masked, mode, status, confirm_status, created_at) VALUES
        ('${NOWK}','타이벡감귤 3kg','010****5552','real','sent','confirmed', NOW() - interval '1 hour'),
        ('${K2}','황금향 5kg','010****7777','real','sent','confirmed', NOW() - interval '2 hours'),
        ('${F}','감귤 10kg','010****3393','real','failed','manual-needed', NOW() - interval '4 hours'),
        ('${DEL}','지운 줄','010****0000','real','sent','confirmed', NOW() - interval '5 hours');
      UPDATE kakao_notify_log SET deleted_at = NOW() WHERE order_key = '${DEL}';
      INSERT INTO kakao_notify_log (order_key, product_name, receiver_masked, mode, status, confirm_status, created_at, cp_name) VALUES ('${CP}','쿠팡 감귤','050****4321','real','sent','none', NOW() - interval '6 hours','변학도');
      INSERT INTO lms_guide_log (order_key, product_name, receiver_masked, mode, status, created_at) VALUES
        ('${NOWK}','타이벡감귤 3kg','010****5552','real','sent', NOW() - interval '30 minutes'),
        ('${C24}','한라봉 3kg','010****1234','real','sent', NOW() - interval '3 hours');`);
    ok(await W.nlogWhoSave(NOWK, '홍길동', '김받는', '0502-1234-3393') === 1 && await W.nlogWhoSave(K2, '이몽룡', '이몽룡', '010-9999-8888') === 1 && await W.nlogWhoSave(C24, '성춘향', null, null) === 1 && await W.nlogWhoSave(DEL, '홍길동', null, null) === 1, '새 줄 4개 저장');
    ok(await W.nlogWhoSave(NOWK, '다른이름', '다른받는', '010-1111-2222') === 0, '이미 찬 줄 = 안 덮음(문장이 0줄)');
    ok(await W.nlogWhoSave(C24, '덮으면안됨', '월매', '010-2222-1234') === 1, '빈칸만 채움(받는 분 이름·번호)');
    let w = (await db.query(`SELECT * FROM notify_who ORDER BY order_key`)).rows;
    ok(w.find(r => r.order_key === NOWK).buyer_name === '홍길동' && w.find(r => r.order_key === C24).buyer_name === '성춘향' && w.find(r => r.order_key === C24).recv_name === '월매' && w.find(r => r.order_key === C24).recv_masked === '010****1234', '값 = 처음 것 유지 + 빈칸 채움', w);
    ok(await W.nlogWhoSave('', '가', '나', '01012345678') === 0 && await W.nlogWhoSave('k9', '', null, '') === 0 && w.length === 4, '주문번호 없음·넣을 것 없음 = 안 넣음');
    ok(await W.nlogWhoSaveMany([W.nlogWhoRow('m1', '가나다', null, null), W.nlogWhoRow('m1', '겹침', null, null), W.nlogWhoRow('m2', null, null, null), W.nlogWhoRow(K2, '덮기시도', null, null)]) === 1, '여러 줄 한 문장 = 같은 번호 겹침·빈 줄·이미 찬 줄 거름(1줄만)');
    boom = true;
    let threw = false, r1 = null, r2 = null; try { r1 = await W.nlogWhoSave('z1', '가', null, null); r2 = await W.nlogWhoSaveMany([W.nlogWhoRow('z2', '나', null, null)]); } catch (e) { threw = true; }
    boom = false;
    ok(!threw && r1 === 0 && r2 === 0, 'DB 가 실패해도 예외를 밖으로 안 냄(발송 흐름에 영향 0)');
    w = (await db.query(`SELECT * FROM notify_who`)).rows;
    ok(w.every(r => r.recv_masked == null || /^\d{3}\*{4}\d{4}$/.test(r.recv_masked)) && !/1234-3393|99998888|9999-8888/.test(J(w)), '저장된 번호는 전부 가린 꼴(원번호 0)', w);

    console.log('③ 검색(GET /api/agent-office/notify-logs 실처리기)');
    const handlerOf = (sv) => {
        const a = sv.indexOf("app.get('/api/agent-office/notify-logs',"), b = sv.indexOf('\napp.', a + 10);
        if (a < 0 || b < 0) throw new Error('처리기를 못 찾음');
        return new Function('pool', 'nlogFetchTels', '_telCache', 'nlogFmtTel', 'NLOG_DEFAULT_DAYS', 'handleAdminErr', 'authMiddleware', 'NLOG_WHO_PRE_MAX',
            'let H; const app = { get: (p, mw, fn) => { H = fn; } };\n' + sv.slice(a, b) + '\nreturn H;')(pool, async () => { }, new Map(), t => String(t), 90, () => { }, null, 5000);
    };
    const HN = handlerOf(svNow), HH = handlerOf(svHead);
    const kst = off => new Date(Date.now() + 9 * 3600 * 1000 + off * 86400000).toISOString().slice(0, 10);
    const run = async (H, query) => { last = null; await H({ query: { fast: '1', ...query }, user: { id: 1, name: 't' } }, { json() { }, status() { return this; } }); return last ? last.map(r => r.order_key) : null; };
    const RANGE = { from: kst(-2), to: kst(0) };
    const want = async (q, keys, m) => { for (const [nm, extra] of [['기간 고름', RANGE], ['기간 없음(최근 90일)', {}]]) { const got = await run(HN, { q, ...extra }); ok(got && J([...got].sort()) === J([...keys].sort()), `「${q}」 → ${m} · ${nm}`, got); } };
    await want('0502-1234-3393', [NOWK], '받는 분 안심번호(하이픈) = 그 주문');
    await want('050212343393', [NOWK], '받는 분 안심번호(숫자만)');
    await want('010-0000-5552', [NOWK], '주문자 번호(하이픈) = 종전처럼');
    await want('01000005552', [NOWK], '주문자 번호(숫자만)');
    await want('010-9999-8888', [K2], '받는 분 휴대폰 번호');
    await want('3393', [NOWK, F], '뒤 4자리 = 받는 분(3393) + 주문자(3393) 둘 다');
    await want('홍길동', [NOWK], '주문자 이름(지운 줄의 같은 이름은 안 나옴)');
    await want('김받는', [NOWK], '받는 분 이름');
    await want('춘향', [C24], '이름 일부 · 발송안내만 있는 자사몰 줄');
    await want('월매', [C24], '받는 분 이름(나중에 채운 칸)');
    await want('변학도', [CP], '쿠팡 주문자 이름(cp_name)');
    await want('황금향', [K2], '품목명 = 종전처럼');
    await want('없는이름', [], '없는 이름 = 0건');
    // 보류 줄(08~09시 hold-0809 · 주문안내만 · 발송 없음)도 이름·받는 분 번호로 — 대표 발단(12/9 08:38 직영몰 주문)이 이 꼴
    const HOLD = '2026120955555555';
    await db.query(`INSERT INTO kakao_notify_log (order_key, product_name, receiver_masked, mode, status, confirm_status, created_at) VALUES ($1,'산하홍 3kg','010****6661','hold','hold-0809','manual-needed', NOW() - interval '7 hours')`, [HOLD]);
    await W.nlogWhoSave(HOLD, '보류손님', '보류받는분', '0502-777-6662');
    await want('보류손님', [HOLD], '보류 줄 = 주문자 이름으로');
    await want('보류받는분', [HOLD], '보류 줄 = 받는 분 이름으로');
    await want('0502-777-6662', [HOLD], '보류 줄 = 받는 분 안심번호로');
    await db.query(`DELETE FROM kakao_notify_log WHERE order_key = $1`, [HOLD]); await db.query(`DELETE FROM notify_who WHERE order_key = $1`, [HOLD]);
    console.log('  — 종전 조회 = HEAD 처리기와 결과·순서 같음');
    for (const [m, query] of [['q 없음', {}], ['q 없음 · 기간', RANGE], ['품목명 「감귤」', { q: '감귤' }], ['품목명 · 기간', { q: '감귤', ...RANGE }], ['주문자 번호 뒤 4', { q: '7777', ...RANGE }], ['주문자 번호 온전히', { q: '010-1234-7777' }],
        ['실패·보류만', { filter: 'issue', ...RANGE }], ['미도래만', { filter: 'pending' }], ['쿠팡만', { ch: 'cp', ...RANGE }], ['네이버만', { ch: 'naver' }], ['자사몰만', { ch: 'c24', ...RANGE }], ['쪽 나눔(2줄 · 둘째 쪽)', { limit: '2', offset: '2', ...RANGE }]]) {
        const a = await run(HN, query), h = await run(HH, query);
        ok(a && h && J(a) === J(h), m, { now: a, head: h });
    }
    const hOld = await run(HH, { q: '홍길동' });
    ok(J(hOld) === J([]), '(대조) HEAD 는 이름으로 0건 = 이번에 새로 되는 것');

    console.log('④ 러너·수집 루프(정적)');
    const quiet = new Function(svNow.match(/function nlogWhoBackfillQuiet\(nowMs\) \{[^\n]*\}/)[0] + '\nreturn nlogWhoBackfillQuiet;')();
    ok(quiet(Date.UTC(2026, 11, 10, 23, 30)) === true && quiet(Date.UTC(2026, 11, 10, 22, 59)) === false && quiet(Date.UTC(2026, 11, 11, 0, 0)) === false, '러너 쉼 = KST 08시대만(07:59·09:00 은 돎)');
    const runner = cut(svNow, '// #1428 1회성 채우기 러너', '\n}, 60000);');
    ok(/naverCfgGet\('notify_who_backfill_request'\)/.test(runner) && /if \(req == null\) return;/.test(runner) && runner.indexOf('nlogWhoBackfillQuiet()) return') < runner.indexOf('DELETE FROM agent_office_config'), '러너 = 요청 칸이 있을 때만 · 08시대엔 요청을 지우지 않고 쉼');
    ok(!/sendTelegram|tgSend|audit_logs|console\.log/.test(runner) && !/buyer_name|recv_name/.test((runner.match(/naverCfgSet\('notify_who_backfill_result',[^\n]*/g) || []).join('')), '러너 결과·로그에 이름 없음(건수만) · 텔레그램·audit 0');
    ok(!/method: '(PUT|DELETE)'|apiReq\(/.test(runner) && (runner.match(/method: 'POST'/g) || []).length === 1 && /product-orders\/query/.test(runner), '러너의 바깥 호출 = 네이버 상세 조회(읽기)·카페24 GET 뿐');
    ok((svNow.match(/await nlogWhoSave\(/g) || []).length === 9 && (svHead.match(/nlogWhoSave/g) || []).length === 0, '수집 루프 9곳(끝 finally 6 + try 앞에서 기록만 남기고 넘어가는 갈래 3)');
    // 기록 INSERT 뒤 continue 로 넘어가는 갈래가 전부 저장을 거치는지: try 안 = 그 주문의 finally 가 받음 · try 밖 = 바로 앞줄에 nlogWhoSave
    for (const [fn, next, tryLine, finLine] of [['collectKakaoNotifyStore', 'lmsGuideBuildAndSend', '\n            try {', '\n            } finally {'], ['collectLmsGuideStore', '\n}\n', '\n            try {', '\n            } finally {'],
        ['collectCafe24Notify', '\n}\n', '\n        try {', '\n        } finally {'], ['collectCafe24Guide', '\n}\n', '\n        try {', '\n        } finally {'], ['collectCoupangNotify', '\n}\n', '\n        try {', '\n        } finally {'], ['collectCoupangGuide', '\n}\n', '\n        try {', '\n        } finally {']]) {
        const body = cut(svNow, 'async function ' + fn + '(', next), t = body.indexOf(tryLine), f = body.indexOf(finLine, t), fin = body.slice(f, f + 2500);
        const re = /INSERT INTO (kakao_notify_log|lms_guide_log) /g; let m, out = 0, bare = 0, inTry = 0;
        while ((m = re.exec(body))) { if (m.index > t && m.index < f) inTry++; else { out++; const seg = body.slice(m.index, body.indexOf('continue;', m.index)); if (!/nlogWhoSave\(/.test(seg)) bare++; } }
        ok(t > 0 && f > t && /await nlogWhoSave\(orderKey/.test(fin) && bare === 0 && inTry > 0, `${fn}: 기록 ${inTry + out}곳 = try 안 ${inTry}(finally 가 저장) · try 밖 ${out}(바로 저장) · 빠진 곳 0`, { t, f, bare });
    }
    ok(/'hold','hold-0809','manual-needed'/.test(cut(svNow, 'async function collectKakaoNotifyStore(', 'lmsGuideBuildAndSend').slice(cut(svNow, 'async function collectKakaoNotifyStore(', 'lmsGuideBuildAndSend').indexOf('\n            try {'))), '08~09 보류(hold-0809) 기록은 try 안 = continue 해도 finally 의 저장을 거침');
    const insNow = (svNow.match(/INSERT INTO (kakao_notify_log|lms_guide_log) [^\n]*/g) || []), insHead = (svHead.match(/INSERT INTO (kakao_notify_log|lms_guide_log) [^\n]*/g) || []);
    ok(J(insNow) === J(insHead) && insNow.length >= 30, `발송 기록 INSERT ${insNow.length}곳 = HEAD 와 글자 같음(무접촉)`);
    await db.close();
    console.log(`결과 ${pass}/${pass + fail}`);
    process.exit(fail ? 1 : 0);
})().catch(e => { console.error('ERR', e && e.stack || e); process.exit(1); });
