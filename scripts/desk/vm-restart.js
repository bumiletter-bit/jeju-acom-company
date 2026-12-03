// #1376 나스 VM(akkome-aside) 다시 켜기 · 어사이드만 다시 열기 — 창구 도구(대표 계정만)
//   node scripts/desk/vm-restart.js plan <지시 id>                   지금 VM 신호·메모리·센터·마지막 재시작·쿨다운 카드 + 권하는 것(쓰기 0)
//   node scripts/desk/vm-restart.js recycle <지시 id>                어사이드만 다시 열기 = VM 정해진 일 aside_recycle(설정 vm_jobs.aside_recycle 이 켜져 있을 때 · VM 이 살아 있을 때 먼저)
//   node scripts/desk/vm-restart.js request <지시 id> --check <pid>  VM 통째 다시 켜기 요청(plan 카드를 되묻기 1회 보여 준 뒤 · check = plan 의 vm pid · 「없음」 = 신호 없음)
//   node scripts/desk/vm-restart.js wait <지시 id> [--max-min 10]    호스트 결과 파일 → vm_heartbeat 새 pid 까지 기다려 결과 카드
//   길 = 이 컨테이너의 ~/.akkome/vm-ctl/restart.req 에 {"id":<지시 id>,"at":"…"} 만 씀 → 나스 호스트 systemd akm-vmctl.path 가 보고
//        /usr/local/sbin/akm-vm-restart.sh(root · 대상 VM 고정 · 쿨다운 30분 · shutdown → 120초 → destroy → start)를 부름 → result-<id>.json
//   🔴 대표 판정 = 서버 isOwnerUser 와 같은 근거(users.role 'admin' + position '대표') · desk_subscription_users 를 쓰지 않음(발주컴퓨터가 들어 있음)
//   🔴 창구는 restart.req 를 Bash·Write 로 직접 쓰지 않는다(대표 판정·pid 대조를 건너뜀 · 그때 남는 막이는 호스트 쿨다운 30분뿐) · 판정 = 그 지시가 지금 「처리중」 + 삭제 안 된 대표 계정
//   🔴 재부팅 뒤 2분은 [VM] 지시를 넣지 않는다(11/22 · 실행 창에 직전 명령이 남아 재부팅 2번) · 08:00~09:00 은 막음(직원 발주 시간)
//   호스트 부품·설치·되돌리기 = docs/914/vmctl/(install.sh · README.md)
'use strict';
const fs = require('fs'), os = require('os'), path = require('path');
const DIR = () => process.env.AKM_VMCTL_DIR || path.join(os.homedir(), '.akkome', 'vm-ctl');
const COOL_MIN = 30, ALIVE_MIN = 3, DEAD_MIN = 10;

const num = v => { if (!/^\d{1,9}$/.test(String(v || ''))) throw new Error('지시 id 는 숫자예요: ' + v); return Number(v); };
const minAgo = (iso, now) => { const t = Date.parse(iso || ''); return Number.isFinite(t) ? Math.floor((now - t) / 60000) : null; };
const kstHM = now => { const d = new Date(now + 9 * 3600e3); return d.getUTCHours() * 60 + d.getUTCMinutes(); };
const busy = now => { const m = kstHM(now); return m >= 8 * 60 && m < 9 * 60; };

async function owner(M, orderId) {
    const r = (await M.q(`SELECT p.id, p.status, p.created_by_id, u.role, u.position, (u.id IS NOT NULL AND u.deleted_at IS NULL) AS alive FROM pending_orders p LEFT JOIN users u ON u.id = p.created_by_id WHERE p.id = $1 AND p.is_deleted = false`, [orderId])).rows[0];
    if (!r) throw new Error('없는 지시입니다: ' + orderId);
    if (r.status !== '처리중') return { ok: false, stopped: true, stops: [`지금 처리 중인 지시 번호로만 해요(그 지시는 「${r.status}」)`], note: '바꾼 것 없음' };   // #1376 점검 7 = 끝난 옛 대표 지시 번호를 빌려 쓰지 않게
    if (!(r.alive && r.role === 'admin' && r.position === '대표')) return { ok: false, stopped: true, stops: ['VM 재시작·어사이드 재시작은 대표 계정 지시만 해요 — 대표님께 말씀해 주세요'], note: '바꾼 것 없음' };
    return null;
}
async function hb(M) { const r = (await M.q(`SELECT value FROM agent_office_config WHERE key = 'vm_heartbeat'`)).rows[0]; return (r && r.value) || null; }
function results(dir) {
    let names = []; try { names = fs.readdirSync(dir).filter(n => /^result-(\d{1,9}|bad-\d+)\.json$/.test(n)); } catch (e) { return []; }
    return names.map(n => { try { return JSON.parse(fs.readFileSync(path.join(dir, n), 'utf8')); } catch (e) { return null; } }).filter(Boolean).sort((a, b) => String(b.at).localeCompare(String(a.at)));
}
// 쿨다운에 세는 것(#1376 실물 12/3 = DRY 요청을 한 번으로 세어 2분 뒤 실물 요청을 「28분 남음」으로 거절했음)
//   = ①호스트 결과가 있고 dry 가 아니며 실제로 손댄 것(ok 또는 how 있음) ②보낸 기록(sent-<id>.json)은 있는데 결과를 못 읽은 것(안전하게 셈 · at = 보낸 시각)
//   · 호스트 결과가 dry:true 로 확인된 것과 「꼴·쿨다운·이름 다름·낡음」 거절(how 없음)은 안 셈
function sents(dir) {
    let names = []; try { names = fs.readdirSync(dir).filter(n => /^sent-\d{1,9}\.json$/.test(n)); } catch (e) { return []; }
    return names.map(n => { try { const j = JSON.parse(fs.readFileSync(path.join(dir, n), 'utf8')); return { id: n.slice(5, -5), at: j.at }; } catch (e) { return null; } }).filter(x => x && x.at);
}
function lastTry(list, sentList) {
    const done = list.filter(r => /^\d+$/.test(String(r.id)) && r.dry !== true && (r.ok || (r.how && r.how !== ''))).map(r => Object.assign({ kind: 'result' }, r));
    const ids = new Set(list.map(r => String(r.id)));
    const unknown = (sentList || []).filter(x => !ids.has(String(x.id))).map(x => ({ id: x.id, at: x.at, kind: 'no_result' }));
    return done.concat(unknown).sort((a, b) => String(b.at).localeCompare(String(a.at)))[0] || null;
}
async function state(M) {
    const now = M.now(), dir = DIR(), v = await hb(M), list = results(dir), last = lastTry(list, sents(dir));
    const age = v ? minAgo(v.at, now) : null, coolLeft = last ? Math.max(0, COOL_MIN - (minAgo(last.at, now) ?? COOL_MIN)) : 0;
    let ready = true; try { fs.accessSync(dir, fs.constants.W_OK); } catch (e) { ready = false; }
    return { now, dir, v, age, last, coolLeft, ready, pending: fs.existsSync(path.join(dir, 'restart.req')) };
}
function advise(s) {
    if (!s.ready) return { kind: 'none', why: '호스트 준비가 안 돼 있어요(요청 폴더 없음) — 총괄에게(docs/914/vmctl/install.sh)' };
    if (s.pending) return { kind: 'none', why: '앞 재시작 요청이 아직 처리 전이에요 — wait 로 기다리기' };
    if (s.age == null) return { kind: 'restart', why: 'VM 신호가 없어요 → VM 재시작' };
    if (s.age <= ALIVE_MIN) return { kind: 'recycle', why: `VM 은 살아 있어요(신호 ${s.age}분 전) → 먼저 어사이드만 다시 열기(recycle) · 그래도 안 되면 재시작` };
    if (s.age >= DEAD_MIN) return { kind: 'restart', why: `VM 신호가 ${s.age}분째 없어요 → VM 재시작` };
    return { kind: 'wait', why: `VM 신호가 ${s.age}분 전이에요 — 처리 중일 수 있어요 · ${DEAD_MIN}분 넘게 끊기면 재시작` };
}
function card(s, a) {
    const v = s.v || {}, c = v.center || {}, r = v.recycle || {};
    return [
        '━━━ 나스 VM 지금 ━━━',
        `VM 신호 ${s.age == null ? '없음' : s.age + '분 전'} · pid ${v.pid || '없음'} · 상태 ${v.state || '-'}`,
        `커밋 여유 ${v.commit_free_mb != null ? v.commit_free_mb + 'MB' : '모름'} · 센터 ${c.state || '-'}${c.store ? ' · ' + c.store : ''}`,
        `어사이드 마지막 다시 열기 ${r.at ? minAgo(r.at, s.now) + '분 전(' + (r.why || '') + ')' : '모름'}`,
        `마지막 VM 재시작 ${s.last ? minAgo(s.last.at, s.now) + '분 전 · ' + (s.last.kind === 'no_result' ? '결과 못 읽음(재시작으로 셈)' : s.last.ok ? '됨' : '실패') : '기록 없음'}${s.coolLeft ? ` · 🔴 쿨다운 ${s.coolLeft}분 남음` : ''}`,
        `권함: ${a.why}`,
        '재시작 = VM 을 끄고 다시 켬(2~5분 · 그동안 [VM] 지시·체험 번호·키워드 멈춤 · 센터 로그인은 러너가 스스로 간편 로그인 · 되돌리기 없음 · 끝난 뒤 2분은 [VM] 지시 금지)',
    ].join('\n');
}
async function plan(M, orderId) {
    const st = await owner(M, orderId); if (st) return st;
    const s = await state(M), a = advise(s);
    return { ok: true, advise: a.kind, check: String((s.v && s.v.pid) || '없음'), cool_left_min: s.coolLeft, card: card(s, a), note: '쓰기 0 · 재시작은 이 카드를 되묻기 1회 보여 준 뒤 request <지시> --check <check>' };
}
async function recycle(M, orderId, add) {
    const st = await owner(M, orderId); if (st) return st;
    const sw = (await M.q(`SELECT value FROM agent_office_config WHERE key = 'vm_jobs'`)).rows[0], on = !!(sw && sw.value && sw.value.aside_recycle === true);
    if (!on) return { ok: false, stopped: true, stops: ['어사이드 재시작 일이 꺼져 있어요(설정 vm_jobs.aside_recycle) — 총괄에게'], note: 'VM 지시를 만들지 않았어요' };
    const od = (await M.q(`SELECT id, created_by_id FROM pending_orders WHERE id = $1`, [orderId])).rows[0];
    const r = await M.q(`INSERT INTO pending_orders (content, created_by, created_by_id, status, reply_to, payload)
        SELECT $1::text, '창구 → VM', $2::int, '대기', $3::int, $4::jsonb WHERE pg_try_advisory_xact_lock(1376, 1) AND NOT EXISTS (SELECT 1 FROM pending_orders x WHERE x.is_deleted = false AND x.status IN ('대기', '처리중') AND x.content LIKE '[VM]%' AND x.payload->>'type' = 'vm_job' AND x.payload->>'job' = 'aside_recycle') RETURNING id`,
        ['[VM] 어사이드 다시 열기(정해진 일)', od.created_by_id, od.id, JSON.stringify({ type: 'vm_job', job: 'aside_recycle', order_id: orderId })]);
    if (!r.rows.length) return { ok: false, stopped: true, stops: ['어사이드 재시작이 이미 대기·처리 중이에요'], note: 'VM 지시를 만들지 않았어요' };
    const vm = r.rows[0].id, ho = await hand(add, M, orderId, { what: '나스 VM 어사이드 다시 열기 요청', where: '나스 VM akkome-aside', after: `VM 지시 #${vm}(정해진 일 aside_recycle)`, revert: '없음(다음에 쓸 때 저절로 켜짐)' });
    return { ok: true, vm_order: vm, handover: ho, next: `VM 지시 #${vm} 이 끝나면(보통 1분 안) 결과가 그 카드에 붙어요 · 2분쯤 뒤 plan 으로 신호·센터 확인`, note: '바꾼 것 = 어사이드 앱만 껐다 켬(VM·러너 그대로)' };
}
async function request(M, orderId, check, add) {
    const st = await owner(M, orderId); if (st) return st;
    if (busy(M.now())) return { ok: false, stopped: true, stops: ['매일 08:00~09:00(직원 발주 시간)엔 VM 재시작을 하지 않아요 — 9시 뒤에 다시'], note: '요청 안 함' };
    const s = await state(M);
    if (!s.ready) return { ok: false, stopped: true, stops: [advise(s).why], note: '요청 안 함' };
    if (s.pending) return { ok: false, stopped: true, stops: ['앞 재시작 요청이 아직 처리 전이에요 — wait 로 기다리기'], note: '요청 안 함' };
    if (s.coolLeft) return { ok: false, stopped: true, stops: [`마지막 재시작${s.last && s.last.kind === 'no_result' ? ' 요청(결과를 못 읽어 재시작한 것으로 셈)' : ''} 뒤 30분이 안 됐어요(${s.coolLeft}분 남음) — 두 번 재부팅 사고 막이 · DRY(시험)로 끝난 요청은 세지 않음`], note: '요청 안 함' };
    const pid = String((s.v && s.v.pid) || '없음');
    if (String(check) !== pid) return { ok: false, stopped: true, stops: [`plan 뒤 VM 이 바뀌었어요(pid ${check} → ${pid}) — plan 을 다시 보여 주고 물어 주세요`], note: '요청 안 함' };
    const body = JSON.stringify({ id: orderId, at: new Date(s.now).toISOString() }), f = path.join(s.dir, 'restart.req'), tmp = path.join(s.dir, '.req-' + process.pid + '.tmp');
    fs.writeFileSync(path.join(s.dir, `sent-${orderId}.json`), JSON.stringify({ pid: (s.v && s.v.pid) || null, at: new Date(s.now).toISOString() }));
    fs.writeFileSync(tmp, body); fs.renameSync(tmp, f);   // 한 번에 나타나게(호스트가 반쯤 쓴 파일을 읽지 않게)
    await M.audit('vm_restart_request', orderId, { pid, age_min: s.age, free_mb: s.v ? s.v.commit_free_mb : null });
    const ho = await hand(add, M, orderId, { what: '나스 VM 재시작 요청', where: '나스 VM akkome-aside(호스트 akm-vmctl)', before: `VM 신호 ${s.age == null ? '없음' : s.age + '분 전'} · pid ${pid}`, after: '결과는 wait', revert: '없음(다시 켜기만 · 쿨다운 30분)' });
    return { ok: true, requested: orderId, handover: ho, next: `wait ${orderId}`, note: '원 지시에는 「VM 을 다시 켜고 있어요(2~5분)」로 먼저 답하고 wait 로 기다리기 · 끝난 뒤 2분은 [VM] 지시를 넣지 않음' };
}
async function wait(M, orderId, maxMin, add) {
    const dir = DIR(), f = path.join(dir, `result-${orderId}.json`), t0 = M.now();
    let sent = null; try { sent = JSON.parse(fs.readFileSync(path.join(dir, `sent-${orderId}.json`), 'utf8')); } catch (e) { sent = null; }
    let res = null;
    while (!res) {
        try { res = JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { res = null; }
        if (res) break;
        if (M.now() - t0 > Math.min(maxMin, 5) * 60000) return { ok: false, status: 'no_result', note: fs.existsSync(path.join(dir, 'restart.req')) ? '호스트가 요청을 아직 안 집었어요(감시 akm-vmctl.path 가 꺼졌을 수 있음) — 총괄에게 · 요청 파일은 그대로 둠' : '호스트 결과가 아직 없어요 — 나중에 다시 wait · 그래도 없으면 총괄에게' };
        await M.sleep(5000);
    }
    const base = { result: { ok: res.ok, dry: res.dry, how: res.how, before: res.before, after: res.after, sec: res.sec, why: res.why } };
    if (!res.ok) { const ho = await hand(add, M, orderId, { what: '나스 VM 재시작 결과', after: '안 됨: ' + String(res.why || '').slice(0, 120) }); return { ok: false, status: 'host_refused', ...base, handover: ho, card: `━━━ VM 재시작 안 됨 ━━━\n${res.why}` }; }
    if (res.dry) return { ok: true, status: 'dry', ...base, card: '━━━ VM 재시작 시험(DRY) ━━━\n호스트가 요청을 받아 명령만 기록했어요 — VM 은 그대로예요' };
    let v = null, fresh = false;
    while (M.now() - t0 < maxMin * 60000) {
        v = await hb(M);
        fresh = !!(v && v.pid && String(v.pid) !== String(sent && sent.pid) && Date.parse(v.at) > Date.parse(res.at || 0));
        if (fresh) break;
        await M.sleep(15000);
    }
    const ho = await hand(add, M, orderId, { what: '나스 VM 재시작 결과', after: `${res.how} · ${res.sec}초 · 새 러너 ${fresh ? 'pid ' + v.pid : '아직 신호 없음'}` });
    return { ok: fresh, status: fresh ? 'back' : 'no_heartbeat', ...base, new_pid: fresh ? v.pid : null, handover: ho,
        card: `━━━ VM 재시작 ━━━\n${res.how === 'forced' ? '정상 종료가 안 돼 강제로 끄고' : '끄고'} 다시 켰어요(${res.sec}초) · ${fresh ? `러너 다시 돎(pid ${v.pid})` : `러너 신호가 ${maxMin}분 안에 안 왔어요 — 몇 분 뒤 plan 으로 다시 보기 · 계속 없으면 총괄에게`}\n🔴 지금부터 2분은 [VM] 지시를 넣지 마세요 · 센터 로그인은 러너가 스스로 간편 로그인(폰 승인 화면이면 대표 폰)` };
}
async function hand(add, M, orderId, item) { try { return (await add(M.db, orderId, item)).ref; } catch (e) { return '못 적음(직접 handover.js add): ' + String(e.message).slice(0, 120); } }

module.exports = { plan, recycle, request, wait, advise, state, results, sents, lastTry, card, busy, DIR, COOL_MIN, ALIVE_MIN, DEAD_MIN };

if (require.main === module) (async () => {
    const { pool } = require('./_db'), H = require('./handover.js');
    const M = { db: pool, q: (s, p) => pool.query(s, p), now: () => Date.now(), sleep: ms => new Promise(r => setTimeout(r, ms)),
        audit: (action, id, changes) => pool.query(`INSERT INTO audit_logs (action, target_type, target_id, changes, source, actor_name) VALUES ($1, 'pending_order', $2, $3, 'desk', '클코(창구)')`, [action, id, JSON.stringify(changes)]).catch(() => {}) };
    const [cmd, ...a] = process.argv.slice(2), opt = k => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : undefined; };
    try {
        let out;
        if (cmd === 'plan' && a.length === 1) out = await plan(M, num(a[0]));
        else if (cmd === 'recycle' && a.length === 1) out = await recycle(M, num(a[0]), H.add);
        else if (cmd === 'request' && a.length === 3 && a[1] === '--check') out = await request(M, num(a[0]), a[2], H.add);
        else if (cmd === 'wait' && (a.length === 1 || (a.length === 3 && a[1] === '--max-min'))) out = await wait(M, num(a[0]), Math.min(15, Math.max(1, Number(opt('--max-min')) || 10)), H.add);
        else throw new Error('사용: vm-restart.js plan <지시> | recycle <지시> | request <지시> --check <pid> | wait <지시> [--max-min 10]');
        console.log(JSON.stringify(out, null, 1)); if (out.ok === false) process.exitCode = 1;
    } catch (e) { console.log(JSON.stringify({ ok: false, error: e.message })); process.exitCode = 1; }
    try { await pool.end(); } catch (_) { /* 무시 */ }
})();
