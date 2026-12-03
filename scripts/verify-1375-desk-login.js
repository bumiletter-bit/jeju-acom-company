// #1375 검증 — scripts/desk/login.js(나스 창구 구독 로그인 다시 하기) + launcher.js 보강(로그인 파일이 새로 써지면 30분 안 기다림)
//   가짜 tmux·가짜 claude(메모리) · 가짜 DB(메모리) · 임시 폴더의 가짜 로그인 파일 → 실DB 0 · 실제 tmux·claude·로그인 0
//   실행: node scripts/verify-1375-desk-login.js
'use strict';
const fs = require('fs'), os = require('os'), path = require('path');
const T = fs.mkdtempSync(path.join(os.tmpdir(), 'v1375-'));
const CRED = path.join(T, 'cred.json'), STATE = path.join(T, 'desk-login.json');
process.env.DESK_CRED_FILE = CRED; process.env.DESK_LOG = path.join(T, 'launcher.log'); process.env.DESK_LOG_FILE = path.join(T, 'db.log');
const L = require('./desk/login.js');
let pass = 0, fail = 0;
const ok = (n, c, x) => { c ? pass++ : fail++; console.log((c ? '  ✓ ' : '  ✗ ') + n + (c || x === undefined ? '' : '  → ' + JSON.stringify(x).slice(0, 400))); };
const GOOD = 'Ab3dEf9hIjKlMnOpQrStUvWxYz012345#stAte_9876543210', BAD = 'ZZZZzzzz1111222233334444#nope99887766';
const URL = 'https://claude.ai/oauth/authorize?code=true&client_id=11111111-2222&response_type=code&redirect_uri=https%3A%2F%2Fconsole.example%2Fcb&scope=user%3Ainference&state=S1';
// ── 가짜 세계 ──
function world(opt) {
    const w = Object.assign({ tmux: true, loggedIn: false, session: false, text: '', buf: '', typed: '', calls: [], urlAfter: 0, looks: 0, noUrl: false, statusBroken: false, now: Date.parse('2026-12-03T09:00:00Z'), slept: 0, orders: {}, cfg: {}, sql: [] }, opt || {});
    let tick = 1;
    const touch = () => { fs.writeFileSync(CRED, JSON.stringify({ n: tick })); const t = new Date(1700000000000 + (tick++) * 60000); fs.utimesSync(CRED, t, t); };
    touch();
    w.touch = touch;
    w.sh = (cmd, args, input) => {
        w.calls.push({ cmd, args: args.slice(), input: input == null ? null : '(표준 입력 ' + String(input).length + '자)' });
        if (cmd === 'claude') { if (args[0] === 'auth' && args[1] === 'status') return w.statusBroken ? { code: 1, out: 'boom', err: '' } : { code: 0, out: JSON.stringify({ loggedIn: w.loggedIn, authMethod: 'claude.ai', email: 'x@example.com' }), err: '' }; return { code: 1, out: '', err: '' }; }
        if (cmd !== 'tmux') return { code: -1, out: '', err: 'ENOENT' };
        if (!w.tmux) return { code: -1, out: '', err: 'ENOENT' };
        const a = args[0];
        if (a === '-V') return { code: 0, out: 'tmux 3.3a', err: '' };
        if (a === 'has-session') return { code: w.session ? 0 : 1, out: '', err: '' };
        if (a === 'new-session') { w.session = true; w.cmdline = args[args.length - 1]; w.text = 'Opening browser to sign in…\n'; w.looks = 0; return { code: 0, out: '', err: '' }; }
        if (a === 'capture-pane') { if (!w.session) return { code: 1, out: '', err: '' }; w.looks++; if (!w.noUrl && w.looks > w.urlAfter && !/authorize/.test(w.text)) w.text += "Browser didn't open? Use the url below to sign in (c to copy)\n\n" + URL + '\n\nPaste code here if prompted > '; return { code: 0, out: w.text, err: '' }; }
        if (a === 'load-buffer') { if (w.loadFail) return { code: 1, out: '', err: '' }; w.buf = String(input || ''); return { code: 0, out: '', err: '' }; }
        if (a === 'paste-buffer') { w.typed = w.buf; w.buf = ''; w.text += w.typed; return { code: 0, out: '', err: '' }; }
        if (a === 'send-keys') { if (w.typed === GOOD) { touch(); w.loggedIn = true; w.session = false; w.text += '\nLogin successful.'; } else { w.text += '\nInvalid code. Please try again.\nPaste code here if prompted > '; } return { code: 0, out: '', err: '' }; }
        if (a === 'kill-session') { w.session = false; return { code: 0, out: '', err: '' }; }
        return { code: 1, out: '', err: '' };
    };
    w.db = { query: async (sql, p) => {
        w.sql.push({ sql, p: (p || []).slice() });
        if (/FROM pending_orders/.test(sql)) { const o = w.orders[p[0]]; return { rows: o && !o.is_deleted ? [{ id: p[0], created_by_id: o.by, content: o.content, status: o.status || '처리중' }] : [] }; }
        if (/desk_login_expired/.test(sql)) return { rows: w.cfg.desk_login_expired ? [{ value: w.cfg.desk_login_expired }] : [] };
        if (/^UPDATE pending_orders SET content = replace/.test(sql)) { if (w.updFail) throw new Error('db down'); const o = w.orders[p[0]]; o.content = o.content.split(p[1]).join(p[2]); return { rowCount: 1 }; }
        throw new Error('모르는 SQL: ' + sql.slice(0, 60));
    } };
    w.deps = { sh: w.sh, db: w.db, credFile: CRED, stateFile: STATE, claude: 'claude', tmux: 'tmux', now: () => w.now, sleep: async ms => { w.slept += ms; w.now += ms; }, urlWaitMs: 25000, codeWaitMs: 60000, stepMs: 2000 };
    try { fs.unlinkSync(STATE); } catch (e) { /* 없음 */ }
    return w;
}
const run = async (w, ...argv) => { try { return await L.run(argv, w.deps); } catch (e) { return { ok: false, threw: true, error: e.message }; } };
const dump = w => JSON.stringify([w.calls.map(c => [c.cmd, c.args]), w.sql]);
const hash = () => require('crypto').createHash('sha1').update(fs.readFileSync(CRED)).digest('hex') + ':' + fs.statSync(CRED).mtimeMs;

(async () => {
    console.log('── ① 주소·코드 집기');
    ok('주소 = 화면 글의 https 로그인 주소 한 개', L.pickUrl('Opening…\nhttps://docs.example.com/help\n' + URL + '\nPaste code >') === URL);
    ok('주소 없음 = 빈 글 · http 주소는 안 집음', L.pickUrl('아직 준비 중 http://x.example/a') === '');
    ok('코드 = 지시 글에서 가장 긴 덩이(「#」 꼬리 포함) · 앞뒤 글 무시', L.pickCode('코드 보내요\n' + GOOD + '\n입니다') === GOOD);
    ok('코드 = 글 속 주소는 코드로 안 봄 · 짧은 글은 코드 아님', L.pickCode('여기 ' + URL + ' 로 들어갔어요 abc123') === '');
    ok('코드 아님 = 숫자만(주문번호 16자리·긴 숫자)·영문만인 긴 낱말·전화번호', L.pickCode('주문번호 2026120312345671 이고 20261203123456712026 · abcdefghijklmnopqrstuvwxyz · 010-1234-5678') === '');
    ok('코드 = 주문번호와 같이 있어도 영문·숫자 섞인 덩이만 집음', L.pickCode('2026120312345671 ' + GOOD) === GOOD);

    console.log('── ② 누가');
    let w = world({ orders: { 5: { by: 10, content: '로그인 다시 해 줘' }, 6: { by: 3, content: GOOD }, 7: { by: 1, content: '로그인 다시 해 줘', is_deleted: true } } });
    let r = await run(w, 'start', '5');
    ok('발주컴퓨터(10)가 넣은 지시 = 거절 · tmux·claude 0번', !r.ok && /대표 계정으로 넣은 지시일 때만/.test(r.error) && w.calls.length === 0, r);
    r = await run(w, 'code', '6');
    ok('직원(3)이 넣은 코드 줄 = 거절 · tmux 0번 · 글 안 바꿈', !r.ok && /대표 계정/.test(r.error) && w.calls.length === 0 && w.orders[6].content === GOOD, r);
    w.orders[8] = { by: 1, content: '로그인 다시 해 줘', status: '완료' }; r = await run(w, 'start', '8');
    ok('옛 대표 지시(끝난 지시 번호) = start 거절 · tmux 0번', !r.ok && /지금 처리 중인 지시일 때만/.test(r.error) && w.calls.length === 0, r);
    w.orders[9] = { by: 1, content: GOOD, status: '완료' }; r = await run(w, 'code', '9');
    ok('옛 대표 지시(끝난 지시 번호) = code 거절 · 글 안 바꿈', !r.ok && /지금 처리 중인 지시일 때만/.test(r.error) && w.orders[9].content === GOOD && w.calls.length === 0, r);
    r = await run(w, 'start', '7'); ok('지운 지시·없는 지시·번호 없음 = 거절', !r.ok && /없는 지시/.test(r.error) && !(await run(w, 'start', '99')).ok && !(await run(w, 'start')).ok);
    ok('판정에 desk_subscription_users 를 안 읽음', !w.sql.some(q => /desk_subscription_users/.test(q.sql)));

    console.log('── ③ start');
    w = world({ loggedIn: true, orders: { 1: { by: 1, content: '로그인 다시 해 줘' } } });
    r = await run(w, 'start', '1');
    ok('이미 로그인됨(만료 표시 없음) = 거절 · 로그인 창 안 띄움 · 글에 대표에게·--force 안내', !r.ok && /이미 로그인돼 있어요/.test(r.error) && /대표에게/.test(r.error) && /--force/.test(r.error) && !w.calls.some(c => c.args[0] === 'new-session'), r);
    r = await run(w, 'start', '1', '--force');
    ok('--force(대표가 「만료 맞아 · 강제로」) = 로그인돼 있다고 나와도 끝까지 가는 길 · 시험 표식 아님', r.ok && r.url === URL && JSON.parse(fs.readFileSync(STATE, 'utf8')).test === false, r);
    ok('모르는 인자는 거절', !(await run(w, 'start', '1', '--forse')).ok);
    { const w2 = world({ loggedIn: true, orders: { 1: { by: 10, content: 'x' }, 2: { by: 1, content: 'x', status: '완료' } } }); ok('--force 여도 대표 판정·처리 중 판정은 그대로', !(await run(w2, 'start', '1', '--force')).ok && !(await run(w2, 'start', '2', '--force')).ok && w2.calls.length === 0); }
    w = world({ loggedIn: true, orders: { 1: { by: 1, content: '로그인 다시 해 줘' } }, cfg: { desk_login_expired: { done: false } } });
    r = await run(w, 'start', '1');
    ok('status 는 로그인이라는데 만료 표시(desk_login_expired done:false)가 있으면 = 진행', r.ok && r.url === URL, r);
    w = world({ loggedIn: false, urlAfter: 2, orders: { 1: { by: 1, content: '로그인 다시 해 줘' } } });
    const h0 = hash(); r = await run(w, 'start', '1');
    ok('만료 = 로그인 창 띄움 → 주소 집힘(화면에 늦게 떠도 기다림) · 답 글에 주소·남은 시간', r.ok && r.url === URL && r.say.includes(URL) && /15분 안/.test(r.say) && w.session && w.slept >= 4000, r);
    ok('띄운 명령 = 15분 뒤 저절로 끝 + 콘솔 키 뺌 + auth login --claudeai', w.cmdline === 'timeout 900 env -u ANTHROPIC_API_KEY claude auth login --claudeai');
    ok('start 는 로그인 파일을 안 건드림', hash() === h0);
    const n1 = w.calls.filter(c => c.args[0] === 'new-session').length; r = await run(w, 'start', '1');
    ok('진행 중 다시 start = 새 창 안 띄우고 같은 주소 다시', r.ok && r.again === true && r.url === URL && w.calls.filter(c => c.args[0] === 'new-session').length === n1, r);
    let s = await run(w, 'status'); ok('status = 로그인 안 됨 · 로그인 창 있음 · 남은 분', s.ok && s.logged_in === false && s.login_window === true && s.left_min > 0 && !JSON.stringify(s).includes('example.com'), s);
    r = await run(w, 'cancel'); ok('cancel = 창 닫음 · 로그인 파일 그대로 · 표식 지움', r.ok && r.closed && !w.session && hash() === h0 && !fs.existsSync(STATE));
    w = world({ loggedIn: true, orders: { 1: { by: 1, content: '시험', status: '완료' } } }); const h1 = hash();
    r = await run(w, 'start', '1', '--force-test'); const c1 = await run(w, 'cancel');
    ok('--force-test(총괄 시험 · 끝난 지시 번호도 받음) = 로그인돼 있어도 주소까지 → cancel → 로그인 파일 해시·시각 그대로', r.ok && r.url === URL && c1.closed && hash() === h1 && w.loggedIn === true, r);
    w = world({ noUrl: true, orders: { 1: { by: 1, content: 'x' } } }); r = await run(w, 'start', '1');
    ok('주소가 끝내 안 나옴 = 창 닫고 실패 · 로그인 파일 그대로', !r.ok && /주소가 화면에 안 나왔어요/.test(r.error) && !w.session && !fs.existsSync(STATE), r);
    w = world({ tmux: false, orders: { 1: { by: 1, content: 'x' } } }); r = await run(w, 'start', '1');
    ok('tmux 없는 곳(노트북 창구) = 「여기서는 못 해요」', !r.ok && /tmux 없음/.test(r.error), r);
    w = world({ statusBroken: true, orders: { 1: { by: 1, content: 'x' } } }); r = await run(w, 'start', '1');
    ok('로그인 상태를 못 읽음 = 안 띄우고 멈춤', !r.ok && /못 읽음/.test(r.error) && !w.calls.some(c => c.args[0] === 'new-session'), r);

    console.log('── ④ code');
    w = world({ orders: { 1: { by: 1, content: '로그인 다시 해 줘' }, 2: { by: 1, content: '코드 ' + GOOD + ' 입니다' } } });
    await run(w, 'start', '1'); const h2 = hash(); w.calls.length = 0;
    r = await run(w, 'code', '2');
    ok('맞는 코드 = 로그인됨(로그인 파일 새로 써짐 + auth status true) · 창 닫음 · 표식 지움', r.ok && r.logged_in === true && hash() !== h2 && !w.session && !fs.existsSync(STATE), r);
    ok('그 지시 줄의 코드가 가려짐', w.orders[2].content === '코드 ' + L.MASK + ' 입니다' && r.hidden === true, w.orders[2].content);
    ok('코드는 tmux 버퍼(표준 입력)로만 = 명령 인자에 코드 0', w.calls.some(c => c.args[0] === 'load-buffer' && c.input) && !JSON.stringify(w.calls.map(c => c.args)).includes(GOOD) && !JSON.stringify(w.calls.map(c => c.args)).includes(GOOD.slice(0, 12)));
    ok('도구 출력에 코드 0', !JSON.stringify(r).includes(GOOD) && !JSON.stringify(r).includes(GOOD.slice(0, 12)));
    r = await run(w, 'code', '2', GOOD);
    ok('명령 줄에 코드를 붙이면 거절', !r.ok && /명령 줄에 적지 않아요/.test(r.error));
    w = world({ orders: { 1: { by: 1, content: 'x' }, 2: { by: 1, content: BAD } } });
    await run(w, 'start', '1'); const h3 = hash(); r = await run(w, 'code', '2');
    ok('틀린 코드 = 실패 · 로그인 파일 그대로 · 창 닫음 · 그 줄 코드 가림 · 출력에 코드 0', !r.ok && /로그인이 안 됐어요/.test(r.error) && hash() === h3 && !w.session && w.orders[2].content === L.MASK && !JSON.stringify(r).includes(BAD.slice(0, 12)), r);
    ok('틀린 코드 = 60초쯤 기다린 뒤 포기(끝없이 안 기다림)', w.slept >= 60000 && w.slept <= 100000, w.slept);
    w = world({ orders: { 2: { by: 1, content: GOOD } } }); const h4 = hash(); r = await run(w, 'code', '2');
    ok('로그인 창 없음(15분 지남·시작 전) = 실패 · 지시 글 안 건드림 · 로그인 파일 그대로', !r.ok && /진행 중인 로그인 창이 없어요/.test(r.error) && w.orders[2].content === GOOD && hash() === h4 && !w.sql.some(q => /^UPDATE/.test(q.sql)), r);
    w = world({ orders: { 3: { by: 1, content: '옛 글 ' + GOOD }, 5: { by: 1, content: '로그인 다시 해 줘' }, 6: { by: 1, content: '주문번호 2026120312345671 손님 확인해줘' }, 7: { by: 1, content: '로그인 다시 해 줘 12345678901234567890' } } });
    await run(w, 'start', '5'); w.calls.length = 0; r = await run(w, 'code', '3');
    ok('로그인을 시작한 지시보다 앞 번호의 대표 지시(옛 글의 코드) = 거절 · 창에 안 넣음 · 글 안 바꿈', !r.ok && /뒤에 온 지시의 코드만/.test(r.error) && !w.calls.some(c => c.args[0] === 'load-buffer') && w.orders[3].content === '옛 글 ' + GOOD, r);
    r = await run(w, 'code', '5'); ok('start 한 그 지시 자체를 code 로 주면 거절', !r.ok && /뒤에 온 지시의 코드만/.test(r.error));
    r = await run(w, 'code', '6');
    ok('주문번호만 든 글 = 코드 없음으로 거절 · 창에 안 넣음 · 주문번호 안 가림 · 창은 그대로', !r.ok && /코드를 못 찾았어요/.test(r.error) && !w.calls.some(c => c.args[0] === 'load-buffer') && w.orders[6].content === '주문번호 2026120312345671 손님 확인해줘' && w.session === true, r);
    r = await run(w, 'code', '7');
    ok('코드 없이 「로그인 다시 해 줘」 + 긴 숫자 = 거절 · 글 안 바꿈', !r.ok && /코드를 못 찾았어요/.test(r.error) && w.orders[7].content === '로그인 다시 해 줘 12345678901234567890' && !w.sql.some(q => /^UPDATE/.test(q.sql)), r);
    fs.unlinkSync(STATE); w.orders[9] = { by: 1, content: GOOD }; r = await run(w, 'code', '9');
    ok('창은 있는데 시작 기록이 없음 = 거절(누가 띄웠는지 모름)', !r.ok && /기록이 없어요/.test(r.error) && w.orders[9].content === GOOD, r);
    w = world({ orders: { 1: { by: 1, content: 'x' }, 2: { by: 1, content: '코드가 뭐였더라' } } }); await run(w, 'start', '1'); r = await run(w, 'code', '2');
    ok('글에 코드가 없음 = 창은 그대로 두고 다시 보내 달라', !r.ok && /코드를 못 찾았어요/.test(r.error) && w.session === true, r);
    w = world({ updFail: true, orders: { 1: { by: 1, content: 'x' }, 2: { by: 1, content: GOOD } } }); await run(w, 'start', '1'); r = await run(w, 'code', '2');
    ok('가리기 UPDATE 가 실패해도 로그인은 성공 처리(hidden false)', r.ok && r.logged_in === true && r.hidden === false, r);
    w = world({ loadFail: true, orders: { 1: { by: 1, content: 'x' }, 2: { by: 1, content: GOOD } } }); await run(w, 'start', '1'); const h5 = hash(); r = await run(w, 'code', '2');
    ok('코드를 창에 못 넣음 = 실패 · 로그인 파일 그대로 · 지시 글 안 건드림', !r.ok && /못 넣었어요/.test(r.error) && hash() === h5 && w.orders[2].content === GOOD, r);
    ok('SQL 쓰기 = 그 지시 줄 content 의 replace 하나뿐(다른 표·줄 0)', w.sql.filter(q => /^\s*(UPDATE|INSERT|DELETE)/i.test(q.sql)).every(q => /^UPDATE pending_orders SET content = replace\(content, \$2::text, \$3::text\) WHERE id = \$1$/.test(q.sql) && q.p[0] === 2));

    console.log('── ⑤ launcher 보강');
    const LA = require('./desk/launcher.js')._t1375, st = LA.st, keep = st.subAuthFailAt;
    ok('launcher 가 같은 로그인 파일을 봄(env DESK_CRED_FILE)', LA.CRED_FILE === CRED && LA.SUB_RETRY_MS === 30 * 60000);
    st.subAuthFailAt = 0; ok('만료를 본 적 없음 = 구독 그대로(종전)', !LA.subAuthDown());
    const set = ms => { const t = new Date(ms); fs.utimesSync(CRED, t, t); };
    st.subAuthFailAt = Date.now() - 60000; set(Date.now() - 3600000);
    ok('만료 1분 전에 봄 · 로그인 파일은 그 전 것 = 30분 동안 구독 건너뜀(종전)', !!LA.subAuthDown() && !LA.credFresh());
    set(Date.now() - 5000);
    ok('만료 뒤 로그인 파일이 새로 써짐 = 바로 구독으로 되돌림', !LA.subAuthDown() && LA.credFresh());
    st.subAuthFailAt = Date.now() - 31 * 60000; set(Date.now() - 3600000);
    ok('30분 지남 = 종전대로 다시 써 봄', !LA.subAuthDown());
    st.subAuthFailAt = Date.now() - 60000; fs.unlinkSync(CRED);
    ok('로그인 파일이 없음 = 종전(30분 건너뜀) · 던지지 않음', !!LA.subAuthDown());
    st.subAuthFailAt = keep;

    console.log(`\n합계 ${pass}/${pass + fail}${fail ? ' · 실패 ' + fail : ''}`);
    try { fs.rmSync(T, { recursive: true, force: true }); } catch (e) { /* 임시 폴더 */ }
    process.exit(fail ? 1 : 0);
})().catch(e => { console.log('ERR', e && e.stack || e); process.exit(1); });
