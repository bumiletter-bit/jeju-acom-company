// #1334-B2(대표 12/1 「직원도 동일」) 창구용 운영값 켬·끔 — 아래 허용 목록의 칸만 · 그 밖의 열쇠·칸은 전부 거절
//   node scripts/desk/config-set.js show [열쇠]                                   고칠 수 있는 칸과 지금 값(다른 칸은 읽지도 내지도 않음)
//   node scripts/desk/config-set.js plan <열쇠> <칸>=<값> [<칸>=<값> …]              전/후 카드 + check(쓰기 0) · 「없음」 = 그 칸을 빼서 프로그램 기본값으로
//   node scripts/desk/config-set.js apply <열쇠> <지시 id> --check <plan 의 check> [--by "<요청한 분>"] <칸>=<값> …   plan 과 같은 인자 · 그 사이 값이 바뀌었으면 멈춤 · 전 값은 handover 에 저절로 적힘
//   node scripts/desk/config-set.js revert <h번호> <지시 id> [--force]              apply 가 적은 줄의 전 값으로 · 그 뒤 또 바뀌었으면 멈춤(--force 는 되묻기 뒤)
//   고침 = 그 칸만 jsonb 로 바꿈(줄 통째로 다시 쓰지 않음 → 토큰·note 같은 다른 칸은 읽히지도 바뀌지도 않음) · 값 고침 + audit + handover 가 한 트랜잭션
// 검증 = scripts/verify-1334-handover.js(로컬 임시 PostgreSQL · 실DB 0)
'use strict';
const crypto = require('crypto');
const H = require('./handover.js');
const bool = s => { if (/^(true|켬|켜기|on)$/i.test(s)) return true; if (/^(false|끔|끄기|off)$/i.test(s)) return false; throw new Error('켬/끔(true/false)만 돼요'); };
const int = (s, lo, hi) => { if (!/^-?\d{1,6}$/.test(s)) throw new Error('숫자(정수)만 돼요'); const n = Number(s); if (n < lo || n > hi) throw new Error(`${lo}~${hi} 사이만 돼요`); return n; };
const pair = (s, lo, hi) => { const m = /^\[?\s*(\d{1,2})\s*[,~-]\s*(\d{1,2})\s*\]?$/.exec(s); if (!m) throw new Error('「시작,끝」 꼴로 주세요(예: 8,21)'); return [int(m[1], lo, hi), int(m[2], lo, hi)]; };
const words = s => { const a = [...new Set(s.split(',').map(x => x.trim()).filter(Boolean))]; if (!a.length) throw new Error('낱말이 하나도 없어요'); if (a.length > 100) throw new Error('100개까지예요'); const b = a.filter(x => x.length < 2 || x.length > 20 || /[<>"'`\\{}[\]]|https?:/.test(x)); if (b.length) throw new Error('낱말은 2~20자예요: ' + b.join(', ')); return a; };
// 옵션 열쇠 = price-check.js cafe24OptKey 와 같은 꼴(과일|용도|중량|등급[|행사])
const OPTKEY = /^([가-힣]{0,12})\|(가정용|선물용|못난이|특품|프리미엄|한입|)\|(\d+\.?\d*kg|\d+\+\d+개|)\|(로얄과|중소과|중대과|소과|대과|랜덤과|)(\|행사)?$/;
const optkeys = s => { const a = [...new Set(s.split(',').map(x => x.trim()).filter(Boolean))]; if (a.length > 50) throw new Error('50개까지예요'); const b = a.filter(x => { const m = OPTKEY.exec(x); return !m || !(m[1] || m[2] || m[3]); }); if (b.length) throw new Error('「과일|용도|중량|등급」 꼴이 아니에요: ' + b.join(' , ')); return a; };
const ALLOW = {
    bot_biz_store: { title: '직영몰 손님 가격 자동 답 막이', when: '톡톡봇 5분 · 상품문의 1분 안', init: {}, fields: {
        enabled: { parse: bool, warn: (b, v) => v === false ? '끄면 직영몰 손님에게도 스토어 가격이 자동으로 나가요' : null },
        telegram: { parse: bool, warn: (b, v) => v === false ? '끄면 직영몰 무응답·금액 답을 텔레그램으로 안 알려요' : null },
        missing_words: { parse: words, warn: (b, v) => { const gone = (Array.isArray(b) ? b : []).filter(x => !Array.isArray(v) || !v.includes(x)); return gone.length ? '빠지는 낱말: ' + gone.join(', ') : null; } } } },   // price_reply(손님에게 나가는 글)는 대표 확인 몫이라 일부러 뺌
    today_summary: { title: '일정 띠·메뉴 숫자 배지', when: '바로', init: {}, fields: { enabled: { parse: bool } } },
    experience_auto: { title: '체험 번호 자동 입력 시간·알림', when: '다음 틱(10분)', init: null, fields: {   // init null = 줄이 없으면 만들지 않음(토큰 없는 줄이 생기면 안 됨) · token·enabled·daily_max 는 목록 밖
        hours: { parse: s => { const p = pair(s, 0, 24); if (p[0] >= p[1]) throw new Error('시작이 끝보다 앞이어야 해요'); return p; }, warn: (b, v) => v && v[1] - v[0] < 13 ? '이 시간 밖에는 체험 번호·접수 알림톡이 안 나가요' : null },
        privacy_repeat_min: { parse: s => int(s, 10, 1440) },
        privacy_quiet: { parse: s => { const p = pair(s, 0, 23); if (p[0] === p[1]) throw new Error('시작과 끝이 같아요'); return p; } } } },
    naver_discount_over: { title: '네이버 상품별 즉시할인 상한 예외', when: '바로', init: { by: {} }, dyn: { re: /^by\.(\d{9,12})$/, parse: s => { if (!/^0\.\d{1,3}$/.test(s)) throw new Error('0.51 ~ 0.7 꼴로 주세요(0.6 = 60%)'); const n = Number(s); if (n <= 0.5 || n > 0.7) throw new Error('0.5 초과 ~ 0.7 이하만 돼요'); return n; }, warn: (b, v) => v == null ? '빼면 이 상품은 다시 50% 까지만' : `이 상품은 즉시할인을 ${Math.round(v * 1000) / 10}% 까지 걸 수 있게 돼요(할인을 거는 것은 아님)` } },
    cafe24_sync_ignore_opts: { title: '자사몰에서 가릴 네이버 전용 옵션', when: '홈 1~5분 안', init: { keys: [] }, fields: { keys: { parse: optkeys, empty: [], warn: (b, v) => { const w = []; const was = Array.isArray(b) ? b : [], now = Array.isArray(v) ? v : []; const add = now.filter(x => !was.includes(x)), del = was.filter(x => !now.includes(x)); if (add.length) w.push('자사몰 화면에서 안 보이게 됨: ' + add.join(' , ')); if (del.length) w.push('다시 보이게 됨: ' + del.join(' , ')); const blank = add.filter(x => x.startsWith('|')); if (blank.length) w.push('🔴 과일 칸이 빈 열쇠는 여러 상품의 옵션이 같이 가려질 수 있어요: ' + blank.join(' , ')); return w.join(' · ') || null; } } } },
};
const NONE = /^(없음|기본값)$/;
function spec(key) { if (!Object.prototype.hasOwnProperty.call(ALLOW, key)) throw new Error(`「${key}」 는 창구에서 바꾸는 설정이 아니에요(바꿀 수 있는 것: ${Object.keys(ALLOW).join(' · ')}) — 총괄에게`); return ALLOW[key]; }
function field(S, name) {
    const f = S.fields && Object.prototype.hasOwnProperty.call(S.fields, name) ? S.fields[name] : null; if (f) return { path: [name], f };
    const m = S.dyn && S.dyn.re.exec(name); if (m) return { path: name.split('.'), f: S.dyn };
    throw new Error(`「${name}」 칸은 여기서 못 바꿔요`);
}
function parseArgs(key, args) {
    const S = spec(key), out = [];
    for (const a of args) {
        const i = a.indexOf('='); if (i < 1) throw new Error(`「칸=값」 꼴이 아니에요: ${a}`);
        const name = a.slice(0, i).trim(), raw = a.slice(i + 1).trim(), { path, f } = field(S, name);
        if (out.some(x => x.name === name)) throw new Error('같은 칸이 두 번이에요: ' + name);
        let value; try { value = NONE.test(raw) ? undefined : (raw === '' && f.empty !== undefined ? f.empty : f.parse(raw)); } catch (e) { throw new Error(`${name}: ${e.message}`); }
        out.push({ name, path, f, value });
    }
    if (!out.length) throw new Error('바꿀 칸을 주세요(칸=값)');
    return { S, sets: out };
}
const J = v => v === undefined ? null : JSON.stringify(v), same = (a, b) => J(a) === J(b);
const chk = (key, rows) => crypto.createHash('sha256').update(JSON.stringify([key, rows.map(r => [r.name, J(r.before), J(r.after)])])).digest('hex').slice(0, 10);
// 그 칸만 읽는다(줄 통째로 가져오지 않음 → 비밀 칸이 프로그램에도 안 들어옴) · 값이 없으면 undefined · exists = 줄 있음
async function readField(db, key, path, lock) {
    const r = await db.query(`SELECT value #> $2::text[] AS v, jsonb_typeof(value) AS ty FROM agent_office_config WHERE key = $1::text${lock ? ' FOR UPDATE' : ''}`, [key, path]);
    if (!r.rows.length) return { exists: false, v: undefined };
    if (r.rows[0].ty !== 'object') throw new Error(`「${key}」 설정 꼴이 이상해요 — 총괄에게`);
    return { exists: true, v: r.rows[0].v === null ? undefined : r.rows[0].v };
}
async function rowsOf(db, key, S, sets, lock) {
    const rows = []; let exists = true;
    for (const s of sets) { const c = await readField(db, key, s.path, lock); exists = c.exists; rows.push({ name: s.name, path: s.path, before: c.v, after: s.value, warn: s.f.warn ? s.f.warn(c.v, s.value) : null }); }
    if (!exists && !S.init) throw new Error(`「${key}」 설정 줄이 없어요 — 총괄에게`);
    return rows.filter(r => !same(r.before, r.after));
}
const say = v => v === undefined ? '(없음 = 기본값)' : typeof v === 'boolean' ? (v ? '켬' : '끔') : Array.isArray(v) ? (v.length ? v.join(', ') : '(빈 목록)') : String(v);
const card = (key, S, rows) => `${S.title}(${key})\n` + rows.map(r => `· ${r.name}: ${say(r.before)} → ${say(r.after)}${r.warn ? '\n  ⚠ ' + r.warn : ''}`).join('\n') + `\n반영 = ${S.when}`;
async function show(db, only) {
    const out = {};
    for (const key of only ? [only] : Object.keys(ALLOW)) {
        const S = spec(key), o = {};
        for (const n of Object.keys(S.fields || {})) o[n] = (await readField(db, key, [n])).v;
        if (S.dyn) { const c = await readField(db, key, ['by']); for (const [k, v] of Object.entries(c.v && typeof c.v === 'object' ? c.v : {})) if (S.dyn.re.test('by.' + k)) o['by.' + k] = v; }
        out[key] = { title: S.title, now: Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v === undefined ? '(없음 = 기본값)' : v])) };
    }
    return { ok: true, config: out };
}
async function plan(db, key, args) {
    const { S, sets } = parseArgs(key, args), rows = await rowsOf(db, key, S, sets);
    if (!rows.length) return { ok: true, changed: false, card: '이미 그 값이에요' };
    return { ok: true, changed: true, check: chk(key, rows), card: card(key, S, rows), next: '되묻기 1회 → 「응」 뒤 apply(같은 칸=값 · --check ' + chk(key, rows) + ')' };
}
async function writeField(c, key, S, r) {
    if (r.after === undefined) return c.query(`UPDATE agent_office_config SET value = value #- $2::text[], updated_at = NOW() WHERE key = $1::text`, [key, r.path]);
    if (r.path.length === 2) await c.query(`UPDATE agent_office_config SET value = jsonb_set(value, $2::text[], '{}'::jsonb, true) WHERE key = $1::text AND jsonb_typeof(value #> $2::text[]) IS DISTINCT FROM 'object'`, [key, r.path.slice(0, 1)]);
    return c.query(`UPDATE agent_office_config SET value = jsonb_set(value, $2::text[], $3::jsonb, true), updated_at = NOW() WHERE key = $1::text`, [key, r.path, JSON.stringify(r.after)]);
}
async function tx(pool, fn) { const c = await pool.connect(); try { await c.query('BEGIN'); const r = await fn(c); await c.query('COMMIT'); return r; } catch (e) { try { await c.query('ROLLBACK'); } catch (_) { /* 끊김 */ } throw e; } finally { c.release(); } }
async function write(c, key, S, rows, orderId, what, by, tool) {
    for (const r of rows) await writeField(c, key, S, r);
    for (const r of rows) { const now = await readField(c, key, r.path); if (!same(now.v, r.after) && !(now.v && typeof now.v === 'object' && require('util').isDeepStrictEqual(now.v, r.after))) throw new Error(`${r.name} 이 바뀌지 않았어요 — 아무것도 바꾸지 않았어요`); }
    const obj = k => Object.fromEntries(rows.map(r => [r.name, r[k] === undefined ? '(없음 = 기본값)' : r[k]]));
    const h = await H.add(c, orderId, Object.assign({ what, where: '설정 ' + key, before: obj('before'), after: obj('after'), revert: 'node scripts/desk/config-set.js revert <이 줄 번호> <지시 id>' }, by ? { by } : {}),
        Object.assign({ name: 'config-set', key, rows: rows.map(r => ({ name: r.name, before: r.before === undefined ? null : r.before, had: r.before !== undefined, after: r.after === undefined ? null : r.after, set: r.after !== undefined })) }, tool || {}));
    return h;
}
async function apply(pool, key, orderId, check, args, by) {
    const { S, sets } = parseArgs(key, args), id = H.oid(orderId);
    if (!/^[0-9a-f]{10}$/.test(String(check || ''))) throw new Error('plan 이 준 --check 값을 주세요(먼저 plan → 되묻기)');
    return tx(pool, async c => {
        let rows = await rowsOf(c, key, S, sets, true);
        if (rows.length && S.init) { await c.query(`INSERT INTO agent_office_config (key, value) VALUES ($1::text, $2::jsonb) ON CONFLICT (key) DO NOTHING`, [key, JSON.stringify(S.init)]); rows = await rowsOf(c, key, S, sets, true); }   // 바꿀 것이 있을 때만 줄을 만든다
        if (!rows.length) return { ok: true, changed: false, card: '이미 그 값이에요' };
        if (chk(key, rows) !== check) throw new Error('plan 때와 지금 값이 달라요(그 사이 바뀜) — 바꾸지 않았어요 · plan 부터 다시');
        const h = await write(c, key, S, rows, id, `운영값 「${S.title}」 바꿈`, by);
        return { ok: true, changed: true, ref: h.ref, card: card(key, S, rows), revert: `node scripts/desk/config-set.js revert ${h.ref} <지시 id>` };
    });
}
async function revert(pool, ref, orderId, force) {
    const m = /^h(\d{1,9})$/.exec(String(ref || '')); if (!m) throw new Error('되돌릴 줄 번호(h숫자)를 주세요');
    const id = H.oid(orderId);
    return tx(pool, async c => {
        const src = (await c.query(`SELECT changes->'tool' AS t FROM audit_logs WHERE id = $1 AND action = 'desk_handover'`, [Number(m[1])])).rows[0], t = src && src.t;
        if (!t || t.name !== 'config-set') throw new Error('config-set 이 적은 줄이 아니에요');
        const S = spec(t.key), rows = [];
        for (const r of t.rows) {
            const { path, f } = field(S, r.name), now = (await readField(c, t.key, path, true)), was = r.set ? r.after : undefined, to = r.had ? r.before : undefined;
            if (!now.exists) throw new Error('설정 줄이 없어요 — 총괄에게');
            if (!require('util').isDeepStrictEqual(now.v, was) && !force) { if (require('util').isDeepStrictEqual(now.v, to)) continue; throw new Error(`적용한 뒤 ${r.name} 이 또 바뀌었어요(그 뒤 다른 변경이 있음 · 적용 ${say(was)} → 지금 ${say(now.v)} · 되돌릴 값 ${say(to)}) — 되돌리지 않았어요`); }
            if (!require('util').isDeepStrictEqual(now.v, to)) rows.push({ name: r.name, path, before: now.v, after: to, warn: f.warn ? f.warn(now.v, to) : null });
        }
        if (!rows.length) return { ok: true, changed: false, card: '이미 되돌아가 있어요' };
        const later = (await c.query(`SELECT id, target_id, actor_name, to_char(created_at + interval '9 hours', 'MM/DD HH24:MI') AS at FROM audit_logs WHERE id > $1 AND action = 'desk_handover' AND changes->'tool'->>'name' = 'config-set' AND changes->'tool'->>'key' = $2 ORDER BY id DESC LIMIT 5`, [Number(m[1]), t.key])).rows;
        const h = await write(c, t.key, S, rows, id, `운영값 「${S.title}」 되돌림(${ref})`, null, { reverts: ref });
        return { ok: true, changed: true, ref: h.ref, card: card(t.key, S, rows) + (later.length ? `\n⚠ 그 뒤 다른 변경이 있음(이 설정): ` + later.map(x => `h${x.id} ${x.at} 지시 ${x.target_id} ${x.actor_name || ''}`).join(' · ') : ''), ...(later.length ? { later: later.map(x => 'h' + x.id) } : {}) };
    });
}
module.exports = { ALLOW, show, plan, apply, revert, parseArgs };
if (require.main === module) {
    const { pool } = require('./_db');
    (async () => {
        const a = process.argv.slice(2), take = f => { const i = a.indexOf(f); if (i < 0) return undefined; const v = a[i + 1]; a.splice(i, 2); return v; };
        const check = take('--check'), by = take('--by'), fi = a.indexOf('--force'), force = fi >= 0; if (force) a.splice(fi, 1);
        const [cmd, x, ...rest] = a; let r;
        if (cmd === 'show') r = await show(pool, x);
        else if (cmd === 'plan') r = await plan(pool, x, rest);
        else if (cmd === 'apply') r = await apply(pool, x, rest[0], check, rest.slice(1), by);
        else if (cmd === 'revert') r = await revert(pool, x, rest[0], force);
        else throw new Error('사용: config-set.js show [열쇠] | plan <열쇠> <칸>=<값>… | apply <열쇠> <지시 id> --check <값> <칸>=<값>… | revert <h번호> <지시 id> [--force]');
        console.log(JSON.stringify(r, null, 1)); await pool.end();
    })().catch(async e => { console.log(JSON.stringify({ ok: false, error: e.message })); try { await pool.end(); } catch (_) { } process.exit(1); });
}
