// #1335-C(대표 12/1) 창구용 — 카카오 채널 「카나나 상담매니저」 답변 정보 한 항목 읽기·글 바꾸기·사용 켬/끔(화면은 나스 VM 어사이드가 누름 · scripts/vm/kanana-edit.js · 공식 API 없음)
//   node scripts/desk/kanana.js items                                   우리 항목 번호·제목(docs/685 정본 · 화면 안 봄)
//   node scripts/desk/kanana.js list <지시 id>                          VM 이 목록(켜짐/꺼짐·고친 때)을 읽음 → wait
//   node scripts/desk/kanana.js read <지시 id> <번호 또는 제목>          VM 이 그 항목 글 전문·켬/끔을 읽음([수정] 열고 [취소]) → wait
//   node scripts/desk/kanana.js plan <read 의 VM id> text <파일> | on | off     지금 글 ↔ 바꿀 글 카드 + check(쓰기 0)
//   node scripts/desk/kanana.js apply <지시 id> <read 의 VM id> --check <값> text <파일> | on | off     원문 보관 → VM 지시(저장 1번)
//   node scripts/desk/kanana.js wait <VM id>                            VM 이 끝날 때까지(12분까지)
//   node scripts/desk/kanana.js verify <apply 의 VM id> <지시 id>        VM 이 저장 뒤 새로 열어 읽은 값으로 판정 → 인수인계 한 줄(정본 docs/685 고칠 것)
//   node scripts/desk/kanana.js restore <apply 의 VM id> <지시 id> <새 read 의 VM id> [--go] [--force]     보관한 글·켬/끔으로 되돌리는 apply(--go 없으면 보기만 · 그 뒤 누가 고쳤으면 멈춤 · --force 는 되묻기 뒤)
//   verify·restore 의 <지시 id> = 그 apply 를 만든 지시(다르면 멈춤)
//   한 번에 한 항목 · 글과 켬/끔은 따로 · 첫 줄(제목) 그대로 · 600자까지 · 새 항목 추가·삭제·카카오가 만든 항목·전체 켬/끔·메시지 발송은 없음
//   보관 = ~/.akkome/kanana-backup/<파일> · 켜기 = 설정 vm_jobs {kanana:true}(기본 꺼짐)
'use strict';
const crypto = require('crypto'), path = require('path'), fs = require('fs'), os = require('os');
const J = require('../vm/kanana-edit.js'), H = require('./handover.js');
const BKDIR = process.env.KANANA_BACKUP_DIR || path.join(os.homedir(), '.akkome', 'kanana-backup');
const sha = s => crypto.createHash('sha256').update(String(s)).digest('hex');
const num = v => { if (!/^\d{1,9}$/.test(String(v || '')) || !Number(v)) throw new Error('지시 번호(숫자)를 주세요'); return Number(v); };
const onKo = b => b ? '켜짐' : '꺼짐';
function pick(arg) {
    const L = J.ours(), s = String(arg || '').trim(), h = /^\d{1,2}$/.test(s) ? L.filter(x => x.no === Number(s)) : L.filter(x => x.title === s);
    if (h.length !== 1) throw new Error(`우리 항목에 「${s}」 가 ${h.length}개예요 — items 로 번호·제목을 보세요(카카오가 만든 예약·픽업·입금 항목은 안 고침)`);
    return h[0];
}
async function onOff(M) { const v = (await M.cfgGet('vm_jobs')) || {}; return v.kanana === true; }
const OFF = { ok: false, stopped: true, stops: ['카나나 답변 정보 일이 꺼져 있어요(설정 vm_jobs) — 총괄에게'], note: 'VM 지시를 만들지 않았어요' };
async function order(M, id) { const od = (await M.pool.query(`SELECT id, created_by_id FROM pending_orders WHERE id = $1 AND is_deleted = false`, [id])).rows[0]; if (!od) throw new Error('없는 지시입니다: ' + id); return od; }
// VM 지시 만들기 — 안 끝난 카나나 일이 있으면 안 만듦(동시에 둘이 만들어도 하나만)
async function push(M, od, title, body) {
    const r = await M.pool.query(`INSERT INTO pending_orders (content, created_by, created_by_id, status, reply_to, payload)
        SELECT $1::text, '창구 → VM', $2::int, '대기', $3::int, $4::jsonb WHERE pg_try_advisory_xact_lock(1335, 10) AND NOT EXISTS (SELECT 1 FROM pending_orders x WHERE x.is_deleted = false AND x.status IN ('대기', '처리중') AND x.content LIKE '[VM]%' AND x.payload->>'type' = 'vm_job' AND x.payload->>'job' = 'kanana') RETURNING id`,
        [title.slice(0, 400), od.created_by_id, od.id, JSON.stringify(body)]);
    return r.rows.length ? r.rows[0].id : null;
}
const BUSY = { ok: false, stopped: true, stops: ['카나나 일이 이미 대기·처리 중이에요 — 그것부터 wait'], note: 'VM 지시를 만들지 않았어요' };
async function look(M, op, orderId, arg) {
    const it = op === 'read' ? pick(arg) : null; if (!(await onOff(M))) return OFF;
    const od = await order(M, orderId), vm = await push(M, od, op === 'read' ? `[VM] 카나나 답변 정보 읽기 · ${it.title}` : '[VM] 카나나 답변 정보 목록 읽기', { type: 'vm_job', job: 'kanana', order_id: orderId, plan: op === 'read' ? { op, title: it.title } : { op } });
    return vm ? { ok: true, vm_order: vm, next: `wait ${vm}`, note: '저장 0 — 읽기만' } : BUSY;
}
async function row(M, id, op) {
    const r = (await M.pool.query(`SELECT id, status, result, payload FROM pending_orders WHERE id = $1 AND is_deleted = false`, [id])).rows[0];
    if (!r || !r.payload || r.payload.type !== 'vm_job' || r.payload.job !== 'kanana' || (op && (r.payload.plan || {}).op !== op)) throw new Error(`카나나 ${op || ''} VM 지시가 아니에요: ` + id);
    return r;
}
const says = r => String((r.result && (r.result.answer || r.result.error)) || '').slice(0, 500);
async function wait(M, id, now) {
    const t0 = now();
    for (;;) {
        const r = await row(M, id), op = r.payload.plan.op, o = r.payload.out || null;
        if (!['대기', '처리중'].includes(r.status)) return { ok: r.status === '완료', vm_order: id, op, status: r.status, vm_says: says(r), ...(o && o.state === 'list' ? { list: o.rows.map(x => `${onKo(x.on)} · ${x.title} · ${x.stamp}`), total: o.total } : {}), ...(o && o.state === 'read' ? { title: o.title, on: o.on, text: o.text } : {}), next: op === 'apply' ? `verify ${id} ${r.payload.order_id}` : op === 'read' && o && o.state === 'read' ? `plan ${id} text <파일> | on | off` : '' };
        if (now() - t0 > 12 * 60e3) return { ok: false, vm_order: id, status: r.status, note: 'VM 이 12분 안에 안 끝났어요 — 새 지시를 만들지 말고 나중에 다시 wait(VM 이 꺼져 있을 수 있음 · 총괄에게)' };
        await M.sleep(10000);
    }
}
async function readOf(M, id) { const r = await row(M, id, 'read'), o = r.payload.out; if (r.status !== '완료' || !o || o.state !== 'read' || typeof o.text !== 'string' || typeof o.on !== 'boolean') throw new Error('그 read 는 값을 못 읽었어요 — read 부터 다시: ' + says(r)); return o; }
const norm = s => String(s).replace(/^﻿/, '').replace(/\r\n?/g, '\n').normalize('NFC').trim();
function afterOf(cur, a) {
    if (a.length === 1 && (a[0] === 'on' || a[0] === 'off')) return { text: cur.text, on: a[0] === 'on' };
    if (a.length === 2 && a[0] === 'text') return { text: norm(fs.readFileSync(a[1], 'utf8')), on: cur.on };
    throw new Error('바꿀 것 = text <파일> 또는 on 또는 off');
}
// 손님 전화 막이 — 바꾸기 전 글에 없던 전화 꼴이 새로 생기면 멈춤(회사 번호는 통과 · 판정 = handover.js maskPhone) · 손님 이름은 글로 못 가려 규칙 문장으로
const telOf = s => String(s).split('\n').filter(l => H.maskPhone(l) !== l);
const telKey = l => (String(l).match(/\d/g) || []).join('');
function telBad(p) { const had = telOf(p.before.text).map(telKey), nw = telOf(p.after.text).filter(l => !had.includes(telKey(l))); return nw.length ? ['회사 번호가 아닌 전화번호가 새로 들어가요(손님 번호를 손님 답에 넣지 않아요): ' + H.maskPhone(nw[0]).slice(0, 60)] : []; }
function shrink(p) { const a = p.before.text, b = p.after.text, w = []; if (a === b) return w; if (!b.includes('\n')) w.push('🔴 글이 제목 한 줄만 남아요 — 통째로 비우는 것이 맞는지 꼭 확인'); else if (b.length * 2 < a.length) w.push(`🔴 글이 절반 아래로 줄어요(${a.length}자 → ${b.length}자) — 빠진 줄이 맞는지 확인`); return w; }
const planOf = (cur, after) => ({ op: 'apply', title: cur.title, before: { text: cur.text, on: cur.on }, after });
// 줄 단위 다른 곳(되묻기 카드용)
function diff(a, b) {   // 줄 순서 바뀜·겹친 줄 삭제도 보이게(가장 긴 같은 줄 짝)
    const A = a.split('\n'), B = b.split('\n'), n = A.length, m = B.length, T = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0)), out = [];
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) T[i][j] = A[i] === B[j] ? T[i + 1][j + 1] + 1 : Math.max(T[i + 1][j], T[i][j + 1]);
    for (let i = 0, j = 0; i < n || j < m;) { if (i < n && j < m && A[i] === B[j]) { i++; j++; } else if (i < n && (j >= m || T[i + 1][j] >= T[i][j + 1])) out.push('－ ' + A[i++]); else out.push('＋ ' + B[j++]); }
    return out;
}
function card(p) {
    const t = p.before.text !== p.after.text;
    return `━━━ 카나나 답변 정보 ${t ? '글 바꾸기' : p.after.on ? '켜기' : '끄기'} 계획(아직 안 누름) ━━━\n항목: ${p.title} · 지금 ${onKo(p.before.on)}${t && !p.before.on ? '(꺼진 항목이라 손님 답에 안 쓰임)' : ''}\n` + (t ? `다른 줄\n${diff(p.before.text, p.after.text).join('\n')}\n\n바꿀 글 전문(${p.after.text.length}/${J.MAX_LEN}자)\n${p.after.text}\n` : `${onKo(p.before.on)} → ${onKo(p.after.on)}(글은 그대로 ${p.before.text.length}자)\n`) + shrink(p).map(w => w + '\n').join('') + '\n저장하면 카카오 채팅 손님 답에 바로 쓰여요 · 새 안내·정책 문장은 대표가 글자를 확인한 뒤에만 · 원문은 보관하고 되돌릴 수 있어요\n이대로 바꿀까요?';
}
const checkOf = p => sha(JSON.stringify(p)).slice(0, 10);
const titles = () => J.ours().map(x => x.title);
async function plan(M, readId, a) {
    const cur = await readOf(M, readId), p = planOf(cur, afterOf(cur, a)), bad = J.checkPlan(p, titles());
    if (!bad.length) bad.push(...telBad(p));
    if (!p.after.on && p.before.on && Number(cur.onCount) < 2) bad.push('켜진 항목이 하나뿐이라 끌 수 없어요');
    if (bad.length) return { ok: false, stopped: true, stops: bad, note: '누른 것 없음' };
    return { ok: true, check: checkOf(p), card: card(p), ...(shrink(p).length ? { warnings: shrink(p) } : {}), next: `되묻기(글 전문을 보여 주고) → apply <지시 id> ${readId} --check ${checkOf(p)} (같은 인자)` };
}
async function apply(M, args, now, add, restoreOf) {
    const a = args.slice(), i = a.indexOf('--check'), chk = i >= 0 ? a[i + 1] : ''; if (i >= 0) a.splice(i, 2);
    const orderId = num(a[0]), readId = num(a[1]);
    if (!/^[0-9a-f]{10}$/.test(chk)) throw new Error('plan 이 준 --check 값을 주세요(먼저 plan → 되묻기)');
    if (!(await onOff(M))) return OFF;
    const od = await order(M, orderId), cur = await readOf(M, readId), p = planOf(cur, restoreOf || afterOf(cur, a.slice(2))), bad = J.checkPlan(p, titles());
    if (!bad.length && !restoreOf) bad.push(...telBad(p));   // 되돌리기는 보관 원문 그대로라 안 봄
    if (bad.length) return { ok: false, stopped: true, stops: bad, note: 'VM 지시를 만들지 않았어요' };
    if (checkOf(p) !== chk) return { ok: false, stopped: true, stops: ['plan 때와 바꿀 값이 달라요 — plan 부터 다시'], note: 'VM 지시를 만들지 않았어요' };
    const bf = `${orderId}-${readId}-${new Date(now).toISOString().replace(/[^0-9]/g, '').slice(0, 17)}.json`;
    try { fs.mkdirSync(BKDIR, { recursive: true }); const t = JSON.stringify({ at: new Date(now).toISOString(), order_id: orderId, title: p.title, ...p.before }); fs.writeFileSync(path.join(BKDIR, bf), t, { flag: 'wx' }); if (fs.readFileSync(path.join(BKDIR, bf), 'utf8') !== t) throw new Error('다시 읽은 글이 다름'); } catch (e) { return { ok: false, stopped: true, stops: ['누르기 전 원문을 보관하지 못했어요: ' + String(e.message).slice(0, 100)], note: 'VM 지시를 만들지 않았어요' }; }
    const what = p.before.text !== p.after.text ? '글 바꾸기' : p.after.on ? '켜기' : '끄기';
    const vm = await push(M, od, `[VM] 카나나 답변 정보 ${what} · ${p.title}`, { type: 'vm_job', job: 'kanana', order_id: orderId, plan: p, backup: bf, ...(restoreOf ? { restore: true } : {}) });
    if (!vm) { try { fs.unlinkSync(path.join(BKDIR, bf)); } catch (e) { /* 남아도 무해 */ } return BUSY; }
    const actor = await M.who(orderId);
    await M.audit('desk_order_create', 'pending_order', vm, { from: orderId, to: 'vm', job: 'kanana', title: p.title, what, backup: bf }, actor);
    const ho = await hand(add, M, orderId, { what: `카나나 답변 정보 ${what}를 VM 에 맡김(누르기 전 원문 보관)`, where: `카카오 채널 · ${p.title} · VM 지시 ${vm}`, before: `${onKo(p.before.on)} · ${p.before.text.length}자`, after: `${onKo(p.after.on)} · ${p.after.text.length}자`, backup: '~/.akkome/kanana-backup/' + bf, revert: revert(vm, orderId, p.title), left: `verify ${vm} ${orderId}` });
    return { ok: true, vm_order: vm, backup: bf, handover: ho, next: `wait ${vm} → verify ${vm} ${orderId}`, note: '원 지시에는 「카카오 답변을 바꾸고 있어요(2~5분)」로 답하고 wait 로 기다리기' };
}
const revert = (vm, orderId, title) => `kanana.js read ${orderId} "${title}" → wait → restore ${vm} ${orderId} <그 read 의 VM id> (보기) → --go`;
async function hand(add, M, orderId, item) { try { return (await add(M.pool, orderId, item)).ref; } catch (e) { return '못 적음(직접 handover.js add): ' + String(e.message).slice(0, 120); } }
const mine = (r, orderId) => { if (Number(r.payload.order_id) !== Number(orderId)) throw new Error(`그 VM 일은 지시 ${r.payload.order_id} 것이에요(준 번호 ${orderId}) — 지시 번호를 확인하세요`); };
async function verify(M, id, orderId, add) {
    const r = await row(M, id, 'apply'); mine(r, orderId);
    const p = r.payload.plan, o = r.payload.out || {};
    if (['대기', '처리중'].includes(r.status)) return { ok: false, vm_order: id, status: r.status, note: 'VM 이 아직 안 끝났어요 — wait 먼저' };
    const actor = await M.who(orderId), t = p.before.text !== p.after.text;
    const state = o.state === 'saved' && o.text === p.after.text && o.on === p.after.on ? 'saved' : ['same', 'other', 'unknown', 'stopped'].includes(o.state) ? o.state : 'unknown';
    const KO = { saved: '바뀌었어요(저장 뒤 새로 열어 읽은 값이 같음)', same: '[저장]을 눌렀지만 옛 값 그대로예요', other: '🔴 저장 뒤 값이 바꿀 값과 달라요 — 총괄에게', unknown: '🔴 눌렀을 수 있는데 확인을 못 했어요 — read 로 지금 값을 보고 총괄에게(다시 apply 하지 않기)', stopped: '누르기 전에 멈췄어요(바뀐 것 없음)' };
    const doc = J.ours().find(x => x.title === p.title), off = t && state === 'saved' && (!doc || doc.text !== p.after.text);
    const done = (await M.pool.query(`SELECT 1 FROM audit_logs WHERE action = 'kanana_edit' AND changes->>'vm_order' = $1::text AND changes->>'state' = $2::text LIMIT 1`, [String(id), state])).rows.length > 0;   // 같은 판정을 또 보면 인수인계·기록을 다시 안 적음
    const ho = state === 'stopped' ? null : done ? '이미 적음' : await hand(add, M, orderId, { what: `카나나 「${p.title}」 ${KO[state]}`, where: `카카오 채널 답변 정보 · VM 지시 ${id}`, before: `${onKo(p.before.on)}${t ? '\n' + p.before.text : ''}`, after: `${onKo(p.after.on)}${t ? '\n' + p.after.text : ''}`, backup: '~/.akkome/kanana-backup/' + r.payload.backup, revert: revert(id, orderId, p.title), left: off ? `정본 고칠 것 = docs/685-kakao-kanana-answers-600.md 의 ${doc ? doc.no + '번' : ''} 「${p.title}」(총괄) + 업무지식 같은 말이 있으면 같이` : state === 'saved' ? '' : '총괄 확인 필요' });
    if (!done) await M.audit('kanana_edit', 'kakao_kanana', p.title, { tool: 'kanana', order_id: orderId, vm_order: id, state, text: t, on: p.after.on, backup: r.payload.backup }, actor);
    return { ok: state === 'saved', state, vm_order: id, handover: ho, card: `━━━ 카나나 답변 정보 결과 ━━━\n${p.title} · ${KO[state]}` + (off ? '\n· 정본 문서(docs/685)는 총괄이 고쳐요(인수인계에 적음)' : '') + (state === 'saved' ? '' : '\nVM: ' + says(r)), next: state === 'same' ? '다시 하려면 read 부터' : state === 'stopped' ? 'VM 글을 그대로 전하기 · 다시 하려면 read 부터' : '' };
}
async function restore(M, id, orderId, readId, go, now, add, force) {
    const r = await row(M, id, 'apply'); mine(r, orderId);
    const bf = String(r.payload.backup || ''), cur = await readOf(M, readId);
    if (['대기', '처리중'].includes(r.status)) return { ok: false, note: 'VM 이 아직 안 끝났어요 — wait 먼저' };
    if (!/^\d+-\d+-\d+\.json$/.test(bf) || !fs.existsSync(path.join(BKDIR, bf))) throw new Error('보관 파일이 없어요: ' + (bf || '(없음)') + ' — apply 를 돌린 곳(나스 창구)에서 해야 해요');
    if (Number(readId) <= Number(id)) throw new Error('되돌리기 전에 새로 read 한 VM 지시 번호를 주세요');
    const bk = JSON.parse(fs.readFileSync(path.join(BKDIR, bf), 'utf8')); if (bk.title !== r.payload.plan.title || cur.title !== bk.title) throw new Error('보관 파일·read 의 항목이 달라요');
    const b = { text: bk.text, on: bk.on }; if (cur.text === b.text && cur.on === b.on) return { ok: true, nothing: true, note: '이미 옛 값이에요' };
    const put = r.payload.plan.after;
    if ((cur.text !== put.text || cur.on !== put.on) && !force) return { ok: false, stopped: true, stops: ['그 뒤 누가 고쳤어요(지금 값이 이 일이 넣은 값이 아님) — 되돌리면 그 고침이 사라져요'], now: { on: cur.on, text: cur.text }, note: '바꾼 것 없음 — 지금 글을 보여 주고 되묻기 뒤에만 --force' };
    // 글과 켬끔이 둘 다 다르면 글부터(한 번에 하나) — 끝나면 다시 read → restore
    const after = cur.text !== b.text ? { text: b.text, on: cur.on } : { text: cur.text, on: b.on }, p = planOf(cur, after), left = cur.text !== b.text && cur.on !== b.on;
    const bad = J.checkPlan(p, titles()); if (bad.length) return { ok: false, stopped: true, stops: bad };
    if (!go) return { ok: true, dry: true, card: card(p), ...(left ? { left: '글을 되돌린 뒤 read → restore 를 한 번 더(켬·끔)' } : {}), next: `되묻기 → restore ${id} ${orderId} ${readId} --go` };
    return apply(M, [String(orderId), String(readId), '--check', checkOf(p)], now, add, after);
}
module.exports = { items: () => J.ours().map(x => `${x.no} · ${x.title} · ${x.text.length}자`), look, wait, plan, apply, verify, restore, pick, diff, card, checkOf, BKDIR };

if (require.main === module) (async () => {
    const M = require('./_mall'), [cmd, ...a] = process.argv.slice(2), add = (...x) => require('./handover.js').add(...x);
    try {
        let out;
        if (cmd === 'items' && !a.length) out = { ok: true, items: module.exports.items() };
        else if (cmd === 'list' && a.length === 1) out = await look(M, 'list', num(a[0]));
        else if (cmd === 'read' && a.length === 2) out = await look(M, 'read', num(a[0]), a[1]);
        else if (cmd === 'wait' && a.length === 1) out = await wait(M, num(a[0]), () => Date.now());
        else if (cmd === 'plan' && a.length >= 2) out = await plan(M, num(a[0]), a.slice(1));
        else if (cmd === 'apply' && a.length >= 5) out = await apply(M, a, Date.now(), add);
        else if (cmd === 'verify' && a.length === 2) out = await verify(M, num(a[0]), num(a[1]), add);
        else if (cmd === 'restore' && (a.length >= 3 && a.slice(3).every(x => x === '--go' || x === '--force'))) out = await restore(M, num(a[0]), num(a[1]), num(a[2]), a.includes('--go'), Date.now(), add, a.includes('--force'));
        else throw new Error('사용: kanana.js items | list <지시> | read <지시> <번호|제목> | wait <VM> | plan <read VM> text <파일>|on|off | apply <지시> <read VM> --check <값> text <파일>|on|off | verify <VM> <지시> | restore <VM> <지시> <새 read VM> [--go] [--force]');
        console.log(JSON.stringify(out, null, 1)); if (out.ok === false) process.exitCode = 1;
    } catch (e) { console.log(JSON.stringify({ ok: false, error: e.message })); process.exitCode = 1; }
    try { await M.pool.end(); } catch (_) { /* 무시 */ }
})();
