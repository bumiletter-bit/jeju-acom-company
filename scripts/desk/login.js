// #1375(대표 12/3 「진행해」) 나스 창구의 대표 요금제(구독) 로그인이 만료됐을 때 에이전트 오피스에서 다시 로그인하기
//   흐름: 대표 「로그인 다시 해 줘」 → start(로그인 주소를 답에) → 대표가 폰에서 승인하고 받은 코드를 채팅에 → code(그 지시 줄에서 코드를 읽어 넣음) → 결과
//   node scripts/desk/login.js status                         지금 로그인 상태(claude auth status) · 진행 중인 로그인 창이 있는지
//   node scripts/desk/login.js start <지시 id> [--force]       대표(계정 id 1)가 넣은 · 지금 처리 중인 지시일 때만 · 이미 로그인돼 있으면 거절
//        --force      = 로그인돼 있다고 나와도 끝까지 다시 로그인(대표가 「만료 맞아 · 강제로」라고 분명히 한 때만)
//        --force-test = 총괄 시험 전용(주소가 집히는지만 보고 cancel · 끝난 지시 번호도 받음 · 창구는 쓰지 않는다)
//   node scripts/desk/login.js code <지시 id>                  코드가 적힌 지시 줄(대표가 넣은 · 지금 처리 중 · start 한 지시보다 뒤에 온 줄)에서 코드를 직접 읽음 = 명령 줄·출력에 코드가 안 남음 · 끝나면 그 줄의 코드를 가림
//   node scripts/desk/login.js cancel                         진행 중인 로그인 창 닫기(로그인 파일 무접촉)
//   🔴 누가 = 그 지시 줄의 created_by_id 가 대표(1)인지 DB 에서 직접 봄(요금제 계정 목록 desk_subscription_users 로 보지 않음 = 발주컴퓨터 10 이 들어 있음)
//   🔴 코드 = 출력·handover·로그에 0 · tmux 로는 버퍼(표준 입력)로 넘김(ps 에 안 보임) · 실패해도 로그인 파일(~/.claude/.credentials.json)은 그대로 = 종전처럼 콘솔 키로 대신 처리
//   나스 컨테이너(akkome-desk · tmux · claude)에서만 됨 · 노트북 창구는 tmux 가 없어 「여기서는 못 해요」
//   검증 = scripts/verify-1375-desk-login.js(가짜 tmux·가짜 claude · 실DB 0)
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), cp = require('child_process');
const OWNER_ID = 1, SESSION = 'desk-login', LIMIT_SEC = 900;
const MASK = '[로그인 코드 · 가림]';
const HOME = os.homedir();
const DEF = {
    credFile: process.env.DESK_CRED_FILE || path.join(HOME, '.claude', '.credentials.json'),
    stateFile: path.join(HOME, '.akkome', 'desk-login.json'),
    claude: process.env.DESK_CLAUDE_BIN || 'claude', tmux: process.env.DESK_TMUX_BIN || 'tmux',
    now: () => Date.now(), sleep: ms => new Promise(r => setTimeout(r, ms)),
    urlWaitMs: 25000, codeWaitMs: 60000, stepMs: 2000,
    // 명령 실행(시험에서 갈아끼움) — env 에서 콘솔 키를 뺀다(구독 로그인 상태를 봐야 함)
    sh: (cmd, args, input) => { const env = Object.assign({}, process.env); delete env.ANTHROPIC_API_KEY; const r = cp.spawnSync(cmd, args, { input: input == null ? undefined : input, env, encoding: 'utf8', timeout: 30000, windowsHide: true }); return { code: r.error ? -1 : r.status, out: String(r.stdout || '') + String(r.stderr || ''), err: r.error ? String(r.error.code || r.error.message) : '' }; },
    db: null,
};
const mtime = f => { try { return fs.statSync(f).mtimeMs; } catch (e) { return 0; } };
const stRead = d => { try { return JSON.parse(fs.readFileSync(d.stateFile, 'utf8')); } catch (e) { return null; } };
const stWrite = (d, v) => { try { fs.mkdirSync(path.dirname(d.stateFile), { recursive: true }); if (v) fs.writeFileSync(d.stateFile, JSON.stringify(v)); else fs.unlinkSync(d.stateFile); } catch (e) { /* 표식 실패는 무시 */ } };
const has = d => d.sh(d.tmux, ['has-session', '-t', SESSION]).code === 0;
const kill = d => { d.sh(d.tmux, ['kill-session', '-t', SESSION]); };
const pane = d => { const r = d.sh(d.tmux, ['capture-pane', '-p', '-J', '-t', SESSION, '-S', '-200']); return r.code === 0 ? r.out : ''; };
// claude auth status — JSON 의 loggedIn 만 본다(다른 칸은 읽지도 내놓지도 않음)
function authStatus(d) {
    for (const args of [['auth', 'status'], ['auth', 'status', '--json']]) {
        const r = d.sh(d.claude, args); const m = /"loggedIn"\s*:\s*(true|false)/.exec(r.out || '');
        if (m) return { known: true, loggedIn: m[1] === 'true' };
        if (r.code === -1) return { known: false, loggedIn: false, why: 'claude 를 못 띄움(' + r.err + ')' };
    }
    return { known: false, loggedIn: false, why: '로그인 상태를 못 읽음' };
}
// 화면 글에서 로그인 주소 집기 — https 주소만 · 여러 개면 로그인(oauth·authorize) 주소 먼저, 없으면 가장 긴 것
function pickUrl(text) {
    const all = (String(text || '').match(/https:\/\/[^\s"'<>]+/g) || []).map(u => u.replace(/[)\].,]+$/, ''));
    if (!all.length) return '';
    const auth = all.filter(u => /oauth|authorize/i.test(u));
    return (auth.length ? auth : all).sort((a, b) => b.length - a.length)[0];
}
// 지시 글에서 코드 집기 — 주소를 뺀 뒤, 영문과 숫자가 섞인 20자 이상 덩이(「#」 뒤 꼬리 포함) 중 가장 긴 것
//   숫자만으로 된 덩이(주문번호 16자리·전화번호 등)·영문만인 낱말은 코드로 안 봄 = 엉뚱한 글을 로그인 창에 넣거나 가리지 않게
function pickCode(content) {
    const t = String(content || '').replace(/https?:\/\/\S+/g, ' ');
    const all = (t.match(/[A-Za-z0-9_-]{20,}(?:#[A-Za-z0-9_-]{6,})?/g) || []).filter(x => { const h = x.split('#')[0]; return /[A-Za-z]/.test(h) && /[0-9]/.test(h); });
    return all.sort((a, b) => b.length - a.length)[0] || '';
}
const noCode = (s, code) => code ? String(s).split(code).join(MASK) : String(s);
async function orderOf(d, id, anyStatus) {
    const n = parseInt(id, 10); if (!n) throw new Error('지시 번호를 주세요');
    if (!d.db) throw new Error('DB 연결이 없어요');
    const o = (await d.db.query(`SELECT id, created_by_id, content, status FROM pending_orders WHERE id = $1 AND is_deleted = false`, [n])).rows[0];
    if (!o) throw new Error('없는 지시예요');
    if (Number(o.created_by_id) !== OWNER_ID) throw new Error('대표 계정으로 넣은 지시일 때만 돼요 — 「로그인은 대표에게 부탁해 주세요」로 답하세요');
    if (!anyStatus && o.status !== '처리중') throw new Error('지금 처리 중인 지시일 때만 돼요(끝난·옛 지시 번호는 안 받음) — 지금 받은 지시 번호로 다시');
    return o;
}
async function expiredFlag(d) { try { const v = ((await d.db.query(`SELECT value FROM agent_office_config WHERE key = 'desk_login_expired'`)).rows[0] || {}).value; return !!(v && v.done === false); } catch (e) { return false; } }
function status(d) {
    const a = authStatus(d), on = has(d), s = stRead(d);
    return { ok: true, logged_in: a.known ? a.loggedIn : null, ...(a.known ? {} : { why: a.why }), login_window: on, ...(on && s ? { started_min_ago: Math.round((d.now() - Date.parse(s.at)) / 60000), left_min: Math.max(0, Math.round((LIMIT_SEC * 1000 - (d.now() - Date.parse(s.at))) / 60000)) } : {}) };
}
async function start(d, orderId, force, test) {
    const o = await orderOf(d, orderId, test);   // --force-test(총괄 시험)만 끝난 지시 번호도 받음
    if (d.sh(d.tmux, ['-V']).code !== 0) return { ok: false, error: '여기서는 못 해요(tmux 없음) — 나스 창구에서만 됩니다 · 총괄에게' };
    const a = authStatus(d);
    if (!a.known) return { ok: false, error: a.why + ' — 총괄에게' };
    if (a.loggedIn && !force && !test && !(await expiredFlag(d))) return { ok: false, error: '이미 로그인돼 있어요 — 다시 로그인하지 않았습니다. 만료가 맞는데 이 글이 나오면 대표에게 그대로 전하세요(대표가 「만료 맞아 · 강제로」라고 분명히 하면 start <지시 id> --force · 그 밖엔 터미널 총괄에게)' };
    let again = false;
    if (has(d)) again = true;
    else {
        const cmd = `timeout ${LIMIT_SEC} env -u ANTHROPIC_API_KEY ${d.claude} auth login --claudeai`;   // 15분 뒤 저절로 끝남(창도 같이 닫힘)
        const r = d.sh(d.tmux, ['new-session', '-d', '-s', SESSION, '-x', '250', '-y', '50', cmd]);
        if (r.code !== 0) return { ok: false, error: '로그인 창을 못 띄웠어요 — 총괄에게' };
        stWrite(d, { at: new Date(d.now()).toISOString(), order_id: o.id, cred_mtime: mtime(d.credFile), test: !!test });
    }
    let url = '';
    for (let t = 0; t <= d.urlWaitMs && !url; t += d.stepMs) { url = pickUrl(pane(d)); if (!url) { if (!has(d)) break; await d.sleep(d.stepMs); } }
    if (!url) { kill(d); stWrite(d, null); return { ok: false, error: '로그인 주소가 화면에 안 나왔어요 — 로그인 창을 닫았습니다(로그인 파일은 그대로) · 총괄에게' }; }
    const s = stRead(d), left = s ? Math.max(1, Math.round((LIMIT_SEC * 1000 - (d.now() - Date.parse(s.at))) / 60000)) : 15;
    return { ok: true, again, url, left_min: left, say: `아래 주소를 폰에서 열어 로그인·승인한 뒤, 화면에 나오는 코드를 이 채팅에 그대로 보내 주세요(${left}분 안).\n${url}`, next: '대표가 코드를 보내면: node scripts/desk/login.js code <그 지시 id>  (코드를 명령 줄에 적지 않는다 · 답·인수인계에도 적지 않는다)' };
}
async function code(d, orderId) {
    const o = await orderOf(d, orderId);
    // 가림 = 코드 꼴 덩이를 실제로 로그인 창에 넣은 뒤에만(그 전에 멈춘 길은 지시 글을 건드리지 않는다)
    const hide = async c => { try { await d.db.query(`UPDATE pending_orders SET content = replace(content, $2::text, $3::text) WHERE id = $1`, [o.id, c, MASK]); return true; } catch (e) { return false; } };
    if (!has(d)) return { ok: false, error: '진행 중인 로그인 창이 없어요(15분이 지났거나 아직 시작 전) — 「로그인 다시 해 줘」부터 다시' };
    const s = stRead(d);
    if (!s || !Number(s.order_id)) return { ok: false, error: '로그인 창을 누가 띄웠는지 기록이 없어요 — cancel 뒤 「로그인 다시 해 줘」부터 다시' };
    if (!(Number(o.id) > Number(s.order_id))) return { ok: false, error: '로그인을 시작한 지시(#' + s.order_id + ')보다 뒤에 온 지시의 코드만 받아요 — 대표가 방금 보낸 코드 지시 번호로 다시' };
    const c = pickCode(o.content);
    if (!c) return { ok: false, error: '그 지시 글에서 코드를 못 찾았어요(영문·숫자가 섞인 긴 글) — 코드만 다시 보내 달라고 해 주세요' };
    const before = s.cred_mtime != null ? s.cred_mtime : mtime(d.credFile);
    // 코드는 tmux 버퍼로(표준 입력) → 붙여넣기 → Enter = 명령 줄(ps)에 코드가 안 보임
    const b = d.sh(d.tmux, ['load-buffer', '-b', SESSION, '-'], c);
    const p = b.code === 0 ? d.sh(d.tmux, ['paste-buffer', '-d', '-b', SESSION, '-t', SESSION]) : b;
    if (p.code !== 0) return { ok: false, error: '코드를 로그인 창에 못 넣었어요 — 로그인 파일은 그대로 · 총괄에게' };
    d.sh(d.tmux, ['send-keys', '-t', SESSION, 'Enter']);
    let done = false;
    for (let t = 0; t <= d.codeWaitMs && !done; t += d.stepMs) { await d.sleep(d.stepMs); if (mtime(d.credFile) !== before && mtime(d.credFile) > 0) { const a = authStatus(d); done = a.known && a.loggedIn; } else if (!has(d) && t >= d.stepMs * 2) break; }
    let hint = '';
    if (!done) hint = noCode(pane(d), c).split('\n').map(x => x.trim()).filter(Boolean).filter(x => !/https?:\/\//.test(x)).slice(-2).join(' / ').slice(0, 160);
    kill(d); stWrite(d, null);
    const hid = await hide(c);
    if (done) return { ok: true, logged_in: true, hidden: hid, say: '로그인됐어요. 다음 대표 지시부터 다시 대표 요금제로 돌아갑니다.' + (s.test ? ' (시험 표식이 있던 로그인 창)' : '') };
    return { ok: false, hidden: hid, error: '로그인이 안 됐어요(코드가 틀렸거나 시간이 지남) — 로그인 파일은 그대로라 종전처럼 콘솔 키로 대신 처리합니다 · 「로그인 다시 해 줘」부터 다시' + (hint ? ' · 화면 끝 글: ' + hint : '') };
}
function cancel(d) { const on = has(d); if (on) kill(d); stWrite(d, null); return { ok: true, closed: on, say: on ? '로그인 창을 닫았어요(로그인 파일은 그대로).' : '진행 중인 로그인 창이 없어요.' }; }
async function run(argv, deps) {
    const d = Object.assign({}, DEF, deps || {}), [cmd, a1, ...rest] = argv;
    if (cmd === 'status') return status(d);
    if (cmd === 'cancel') return cancel(d);
    if (cmd === 'start') { const bad = rest.filter(x => x !== '--force' && x !== '--force-test'); if (bad.length) throw new Error('모르는 인자: ' + bad.join(' ')); return start(d, a1, rest.includes('--force'), rest.includes('--force-test')); }
    if (cmd === 'code') { if (rest.length) throw new Error('코드는 명령 줄에 적지 않아요 — code <코드가 적힌 지시 id> 만'); return code(d, a1); }
    throw new Error('사용: login.js status | start <지시 id> | code <지시 id> | cancel');
}
if (require.main === module) {
    (async () => {
        const [cmd] = process.argv.slice(2); let pool = null;
        try {
            if (cmd === 'start' || cmd === 'code') pool = require('./_db').pool;
            const r = await run(process.argv.slice(2), { db: pool });
            console.log(JSON.stringify(r, null, 1)); process.exitCode = r.ok ? 0 : 1;
        } catch (e) { console.log(JSON.stringify({ ok: false, error: String(e && e.message || e).slice(0, 300) })); process.exitCode = 1; }
        finally { if (pool) try { await pool.end(); } catch (e) { /* 무시 */ } }
    })();
}
module.exports = { run, pickUrl, pickCode, authStatus, MASK, SESSION, OWNER_ID, LIMIT_SEC };
