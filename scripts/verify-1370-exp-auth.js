// #1370 검증 — scripts/vm/vm-watch.js 체험 예약 인증 갈래(isExpAuth · expAuthPrompt · doExpAuth 5분 막이)
//   실DB 0 · 어사이드 0 · claude 0 · 네트워크 0 · 임시 홈 폴더 · HEAD 판과 포인트·배송지·보통 갈래 지시문 글자 대조
//   사용: node scripts/verify-1370-exp-auth.js
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), cp = require('child_process');
const T = fs.mkdtempSync(path.join(os.tmpdir(), 'v1370-'));
const HOMED = path.join(T, 'home'); fs.mkdirSync(path.join(HOMED, '.akkome'), { recursive: true });
process.env.USERPROFILE = HOMED; process.env.HOME = HOMED;   // require 전에
delete process.env.EXP_AUTO_API; delete process.env.EXP_AUTO_TOKEN;
const ROOT = path.join(__dirname, '..');
const W = require('./vm/vm-watch.js');
let pass = 0, fail = 0;
const ok = (name, cond, extra) => { if (cond) { pass++; console.log('  ✓ ' + name); } else { fail++; console.log('  ✗ ' + name + (extra ? ' · ' + extra : '')); } };
// HEAD 판(글자 대조용) — 임시 폴더에 복사해 같은 홈으로 require(verify-1082 와 같은 방식)
let H = null;
try {
    const HD = path.join(T, 'head', 'scripts', 'vm'); fs.mkdirSync(HD, { recursive: true });
    const base = process.env.BASE_1370 || 'HEAD';
    let src = cp.execFileSync('git', ['show', base + ':scripts/vm/vm-watch.js'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
    src = src.replace(/require\('\.\/exp-phone-auto\.js'\)/g, `require(${JSON.stringify(path.join(ROOT, 'scripts', 'vm', 'exp-phone-auto.js'))})`).replace(/path\.join\(__dirname, '\.\.', '\.\.'\)/g, JSON.stringify(ROOT));
    fs.writeFileSync(path.join(HD, 'vm-watch.js'), src); H = require(path.join(HD, 'vm-watch.js'));
} catch (e) { console.log('  (HEAD 판 못 읽음: ' + String(e.message).slice(0, 200) + ')'); }

(async () => {
    console.log('── ① 갈래 판정');
    const YES = ['[VM] 체험 예약 인증(네이버 예약 「개인정보 조회」)', '[VM] 체험예약 인증 풀렸어 인증해줘', '[VM] 체험 번호 인증 해줘', '[VM] 개인정보 조회 인증해 줘', '[VM] 네이버 예약 인증 풀림 · 개인정보 조회 다시 눌러줘', '[VM] 체험 예약 인증 풀렸어', '[VM] 체험 인증 됐는지 보고 안 됐으면 인증해줘', '[VM] 체험예약 인증 풀렸어? 인증해 줘'];
    const NO = ['[VM] 체험 예약 번호 넣어줘', '[VM] 개인정보 수정해줘', '[VM] (읽기만) 개인정보 조회 단추 글자만 읽어 · 인증 상태만 · 누르지 마', '[VM] 체험 예약 목록 읽어줘', '[VM] 센터 로그인 2단계 인증 확인 필요한지 봐줘',
        '[VM] 아이디 abc123 포인트 보상 5,000 · 사유 체험 인증 지연 보상처리', '[VM] 순위 확인', '체험 예약 번호 = 나스 VM 이 자동 저장', '[VM] 체험 예약 인증 됐는지 봐줘', '[VM] 체험 인증 살아 있어?', '[VM] 체험 예약 인증 상태 알려줘', '[VM] 체험 인증 상태 좀 봐줘', '[VM] 체험 예약 인증 풀렸어?', '[VM] 체험 인증 풀렸나', '[VM] 개인정보 조회 인증 풀렸는지', '[VM] 체험 예약 인증 확인해 줘', '[VM] 개인정보 조회 인증 확인해줘', '[VM] 체험 예약 인증 지금 되나요?'];
    for (const c of YES) ok('걸림 = ' + c.slice(5, 40), W.isExpAuth(c) === true);
    for (const c of NO) ok('안 걸림 = ' + c.slice(0, 40), W.isExpAuth(c) === false);
    ok('인증 갈래 글은 포인트·배송지·순위 갈래가 아님', YES.every(c => !W.isPoint(c) && !W.isAddr(c) && !W.isRank(c) && !W.isFast(c)));
    if (H) ok('HEAD 의 순위·포인트·배송지 판정과 같음(걸림·안 걸림 26글)', [...YES, ...NO].every(c => W.isRank(c) === H.isRank(c) && W.isPoint(c) === H.isPoint(c) && W.isAddr(c) === H.isAddr(c)));

    console.log('── ② 지시문');
    const E = W.promptFor({ id: 7, content: YES[0] });
    ok('인증 지시문 = expAuthPrompt 그대로', E === W.expAuthPrompt({ id: 7, content: YES[0] }));
    ok('누를 단추 2개 = 「개인정보 조회」·[네이버 인증서]', /누를 수 있는 단추는 딱 2개/.test(E) && /「개인정보 조회」 단추 1번/.test(E) && /\[네이버 인증서\] 1번/.test(E));
    ok('금지 = [휴대폰]·인증번호·약관·알림 다시 받기·저장·설정', ['[휴대폰] 인증', '인증번호', '약관 동의', '알림 다시 받기', '저장·설정 변경 단추 전부 금지'].every(x => E.includes(x)));
    ok('이미 「개인정보 조회 중」이면 누르지 않고 「이미 인증됨」', /「개인정보 조회 중」이면 아무것도 누르지 않고 「이미 인증됨/.test(E));
    ok('좌표 누름(page.mouse.click) · element.click 안 씀 · 누름과 새 창 찾기를 나눔', /page\.mouse\.click\(x, y\)/.test(E) && /element\.click\(\)·locator\.click\(\) 은 새 창이 막히니 쓰지 않는다/.test(E) && /누르는 호출과 새 창을 찾는 호출을 나눈다/.test(E));
    ok('창이 안 뜨면 더 누르지 않고 「인증 창이 안 떠요 — 총괄에게」 · 두 번 누르지 않음', /「인증 창이 안 떠요 — 총괄에게」/.test(E) && /두 번 누르지 않는다/.test(E));
    ok('기다림 최대 7분 · 이 갈래 상한 12분 · 인증 창은 닫지 않음', W.EXPAUTH_WAIT_MIN === 7 && W.EXPAUTH_LIMIT_MS === 12 * 60000 && /최대 7분 기다린다/.test(E) && /지시당 12분 안/.test(E) && /인증 창은 닫지 않는다/.test(E));
    ok('끝말 3가지 = 인증됨 / 대표 폰 승인 대기 중 / 화면이 달라요', /「인증됨 · 다음 10분 틱에 번호 빈 예약이 채워져요」/.test(E) && /「대표 폰 승인 대기 중 — 네이버 앱 알림을 눌러 주세요/.test(E) && /「네이버 인증서 화면이 달라요 — 총괄에게」/.test(E));
    ok('보통 갈래 규칙 ②의 「폰 승인 화면이면 멈춤」 문장이 없음 · 알림 화면은 멈출 까닭이 아니라고 적음', !/2단계 인증·보안 확인·폰 승인 화면이 나오면 그 탭을 그대로 두고/.test(E) && /멈출 까닭이 아니다/.test(E));
    ok('손님 이름·번호 답에 안 적음 · 첨부 0 · 주소 = 예약자관리', /손님 이름·전화번호는 답에 적지 않는다/.test(E) && /「ATTACH:」 줄 0/.test(E) && E.includes('partner.booking.naver.com/bizes/1258756/booking-list-view'));
    ok('지시 본문이 끝에 실림(머리 뗌)', E.endsWith('[지시]\n' + YES[0].replace('[VM] ', '')));
    if (H) {
        const SAME = [
            [{ id: 1, content: '[VM] 아이디 abc123 포인트 보상 5,000 · 사유 타이벡 파손 보상처리' }, undefined],
            [{ id: 1, content: '[VM] 포인트 지급 3000' }, { limitMs: 1200000, retry: true }],
            [{ id: 2, content: '[VM] 배송지 변경 주문번호 2026110170868221 → 제주시 서흘길 9, 3층' }, { sentToday: false }],
            [{ id: 2, content: '[VM] 주소 변경 홍길동 010-1234-5678 → 서울 강남구 테헤란로 1 101동 1001호' }, { sentToday: true, retry: true, limitMs: 600000 }],
            [{ id: 3, content: '[VM] 센터 로그인 상태만 확인해 주세요' }, undefined],
            [{ id: 3, content: NO[2] }, undefined], [{ id: 3, content: NO[0] }, undefined], [{ id: 3, content: NO[4] }, undefined],
            [{ id: 4, content: '[VM] 톡톡 상담 목록 첫 줄 읽어줘' }, undefined],
        ];
        SAME.forEach(([o, op], i) => ok('포인트·배송지·보통 갈래 지시문 HEAD 와 글자 같음 ' + (i + 1) + ' = ' + o.content.slice(5, 28), W.promptFor(o, op) === H.promptFor(o, op)));
        ok('HEAD 는 인증 글을 보통 갈래(읽기만)로 봄 = 이번에 새로 갈린 것', /읽고 조회하는 일만 한다/.test(H.promptFor({ id: 7, content: YES[0] })) && !/읽고 조회하는 일만 한다/.test(E));
        ok('JS_KEEP·JS_KEEP_QUIET·JS_KEEP_RO 글 HEAD 와 같음(센터 로그인 유지 무접촉)', W.JS_KEEP === H.JS_KEEP && W.JS_KEEP_QUIET === H.JS_KEEP_QUIET && W.JS_KEEP_RO === H.JS_KEEP_RO && W.ASIDE_KILL_PS === H.ASIDE_KILL_PS);
    } else ok('HEAD 판 읽기', false, 'git show 실패');

    console.log('── ③ doExpAuth(5분 막이 · 가짜 실행)');
    const calls = []; let next = { ok: true, answer: '대표 폰 승인 대기 중 — 네이버 앱 알림을 눌러 주세요', files: [] };
    W._setExpAuthRun(async (db, o, model, limit, input) => { calls.push({ id: o.id, model, limit, input }); return next; });
    const O = id => ({ id, content: YES[1] });
    try { fs.unlinkSync(W.EXPAUTH_FILE); } catch (e) { /* 없음 */ }
    let r = await W.doExpAuth(null, O(11));
    ok('첫 실행 = claude 1번(Opus · 12분 상한 · 인증 지시문) · 「승인 대기 중」 답 = 표식 남음', calls.length === 1 && calls[0].model === W.MODEL && calls[0].limit === 12 * 60000 && calls[0].input === W.expAuthPrompt(O(11)) && r.ok && fs.existsSync(W.EXPAUTH_FILE) && W.expAuthRecent());
    r = await W.doExpAuth(null, O(12));
    ok('5분 안 재실행 = claude 0번 · 「방금 요청했어요」 답', calls.length === 1 && r.ok && r.answer === W.EXPAUTH_SOON && /방금 요청했어요/.test(r.answer) && /대표 폰/.test(r.answer));
    fs.writeFileSync(W.EXPAUTH_FILE, JSON.stringify({ at: new Date(Date.now() - W.EXPAUTH_AGAIN_MS - 1000).toISOString() }));
    ok('5분 지난 표식 = 막지 않음', W.expAuthRecent() === false && W.EXPAUTH_AGAIN_MS === 5 * 60000);
    next = { ok: true, answer: '인증됨 · 다음 10분 틱에 번호 빈 예약이 채워져요', files: [] }; r = await W.doExpAuth(null, O(13));
    ok('「인증됨」 답 = 표식 지움(바로 다시 지시해도 안 막음 · 그땐 「조회 중」이라 누름 0)', calls.length === 2 && r.ok && !fs.existsSync(W.EXPAUTH_FILE));
    next = { ok: true, answer: '이미 인증됨 · 누른 것 없음', files: [] }; r = await W.doExpAuth(null, O(14));
    ok('「이미 인증됨」 답 = 표식 지움', calls.length === 3 && !fs.existsSync(W.EXPAUTH_FILE));
    next = { ok: false, why: '12분 넘어 끔' }; r = await W.doExpAuth(null, O(15));
    ok('시간 초과 = 다시 돌리지 않음(noRetry) · 표식 남김 · 까닭에 5분 안내', calls.length === 4 && !r.ok && r.noRetry === true && /5분 뒤 다시 지시/.test(r.why) && /12분 넘어 끔/.test(r.why) && fs.existsSync(W.EXPAUTH_FILE));
    r = await W.doExpAuth(null, O(16));
    ok('시간 초과 직후 재지시 = 5분 막이로 누르지 않음', calls.length === 4 && r.ok && r.answer === W.EXPAUTH_SOON);
    for (const [nm, nx] of [['로그인 필요', { ok: true, answer: 'VM 어사이드에서 네이버 로그인 필요', files: [] }], ['인증 창 안 뜸', { ok: true, answer: '인증 창이 안 떠요 — 총괄에게', files: [] }], ['화면 다름', { ok: true, answer: '네이버 인증서 화면이 달라요 — 총괄에게', files: [] }], ['claude 오류', { ok: false, why: 'claude 실패: exit 1' }]]) {
        try { fs.unlinkSync(W.EXPAUTH_FILE); } catch (e) { /* 없음 */ }
        const n0 = calls.length; next = nx; r = await W.doExpAuth(null, O(20)); const gone = !fs.existsSync(W.EXPAUTH_FILE);
        const r2 = await W.doExpAuth(null, O(21));
        ok('「' + nm + '」 = 표식 지움 → 바로 다시 지시하면 다시 실행' + (nx.ok ? '' : ' · 저절로는 안 돌림(noRetry)'), gone && calls.length === n0 + 2 && r2.answer !== W.EXPAUTH_SOON && (nx.ok || (r.noRetry === true && /바로 다시 지시할 수 있어요/.test(r.why))));
    }
    try { fs.unlinkSync(W.EXPAUTH_FILE); } catch (e) { /* 없음 */ }
    fs.writeFileSync(W.EXPAUTH_FILE, '깨진 글'); ok('표식 파일이 깨져도 막지 않음(던지지 않음)', W.expAuthRecent() === false);
    fs.writeFileSync(W.EXPAUTH_FILE, JSON.stringify({ at: new Date(Date.now() + 3600e3).toISOString() })); ok('표식 시각이 앞날이면 막지 않음(시계 어긋남)', W.expAuthRecent() === false);
    W._setExpAuthRun(null);

    console.log(`\n합계 ${pass}/${pass + fail}${fail ? ' · 실패 ' + fail : ''}`);
    try { fs.rmSync(T, { recursive: true, force: true }); } catch (e) { /* 임시 폴더 */ }
    process.exit(fail ? 1 : 0);
})().catch(e => { console.log('ERR', e && e.stack || e); process.exit(1); });
