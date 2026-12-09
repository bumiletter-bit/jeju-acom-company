// #1334-B2(대표 12/1 「나스에도 총괄 md 처럼 받아 적고 총괄이 알도록」) 창구 → 총괄 인수인계 — 창구가 바꾼 것을 한 줄씩 적고, 노트북 총괄이 읽고 확인 표시
//   node scripts/desk/handover.js add <지시 id> <파일.json>     {what, where?, before?, after?, backup?, revert?, left?, by?} · what 필수 · before/after 는 글이나 객체
//   node scripts/desk/handover.js list [--unread] [--md] [--days 14]   --unread = 총괄이 아직 확인 안 한 것만 · 「적지 않은 변경」(보관본·변경 기록과 대조)도 함께 · --md = 인수인계 줄에 옮길 글
//   node scripts/desk/handover.js ack <번호…>                  확인 표시(h12 = 적은 줄 · n502 = 네이버 보관본 · c420 = 쿠팡 보관본 · a31000 = 변경 기록) · 지우지 않음
//   쌓는 자리 = audit_logs 한 줄씩(INSERT 만 · target_type 'desk_handover') — 설정 한 열쇠의 배열이 아니라서 창구 4개가 동시에 적어도 줄이 안 사라지고, 총괄의 확인 표시와도 안 부딪힘 · 새 표·서버 배포 없음 · audit_logs 를 지우는 코드 없음
//   「적지 않은 변경」 = 사람 지시(created_by_id < 990000 또는 빈칸 · 총괄·워커 기록은 뺌)로 네이버·쿠팡 보관본이 적용/되돌림/새로 등록됐거나 source 'desk' 변경 기록이 생겼는데, 그 뒤 같은 지시 번호로 적은 줄에 그 보관본 번호·대상이 없는 것(변경 줄마다 따로)
//   보는 범위 = --days(기본 14 · 90까지) 안 · 안 읽은 줄도 이 범위만(더 오래된 것은 --days 를 늘려서) · 안 잡히는 것 = 기록이 source 'desk' 가 아닌 변경(단가표·정산·판매현황 화면 저장 등) → 창구가 적어야 앎
//   손님 전화는 끝 4자리만 남김(회사 번호는 그대로) · 비밀번호·열쇠 글자는 거절 · 손님 이름은 적지 않는다(글로 가려낼 수 없어 규칙)
// 검증 = scripts/verify-1334-handover.js(로컬 임시 PostgreSQL · 실DB 0)
'use strict';
const fs = require('fs');
const REC = 990000;   // 총괄·워커가 남긴 기록 지시의 계정 번호 시작(사람 아님)
const FIELDS = ['what', 'where', 'before', 'after', 'backup', 'revert', 'left', 'by'];
const COMPANY = new Set(['01066874031', '0648059181', '0648059182', '0648059183', '0648059184']);
// 비밀 글 거절 — 「토큰/token」 은 뒤에 값 꼴(: 또는 =)이 올 때만(설명 글은 통과)
const SECRET = /비밀번호|비번|암호(?!화)|패스워드|시크릿|인증\s*번호|password|passwd|(?<![a-z])pw(?![a-z])|secret|api[_ -]?key|sk-ant-|bearer\s+\S|authorization|(?:token|토큰)["'」』\s]*[:=：＝]\s*\S/i;
// 전화 꼴만 가림 — 앞뒤에 숫자가 붙으면(주문번호 16자리·상품/옵션 번호 10~11자리) 건드리지 않음 · 사이 글자 = 빈칸·점·괄호·하이픈·긴 줄표 3자까지 · 전각 숫자는 반각으로 바꿔 봄
const SEP = '[\\s.()·~/\\-\\u2010-\\u2015\\u2212\\u30FC\\uFE58\\uFE63\\uFF0D]{0,3}';
const PHONE = new RegExp('(?<!\\d)\\(?(?:\\+?82' + SEP + '(?:10|2|[3-6]\\d)|01[016789]|050\\d|070|080|02|0(?:3[1-3]|4[1-4]|5[1-5]|6[1-4]))' + SEP + '\\d{3,4}' + SEP + '\\d{4}(?!\\d)', 'g');
const half = s => String(s).replace(/[０-９]/g, d => String.fromCharCode(d.charCodeAt(0) - 0xFEE0)).replace(/（/g, '(').replace(/）/g, ')');
const maskPhone = s => half(s).replace(PHONE, m => { const d = m.replace(/\D/g, '').replace(/^82(?=10|2|[3-6]\d)/, '0'); return COMPANY.has(d) ? m : '…' + d.slice(-4); });
const text = v => v == null ? '' : (typeof v === 'string' ? v : JSON.stringify(v));
function clean(item) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) throw new Error('파일은 {"what":"…", …} 꼴이어야 해요');
    const bad = Object.keys(item).filter(k => !FIELDS.includes(k)); if (bad.length) throw new Error('모르는 칸: ' + bad.join(', ') + ' — 쓸 수 있는 칸 = ' + FIELDS.join(' · '));
    const out = {};
    for (const k of FIELDS) {
        const s = maskPhone(text(item[k]).trim()); if (!s) continue;
        if (SECRET.test(s)) throw new Error(`비밀번호·열쇠로 보이는 글은 적지 않아요(${k} 칸)`);
        const max = k === 'what' || k === 'where' || k === 'by' ? 400 : 3000; if (s.length > max) throw new Error(`${k} 칸은 ${max}자까지예요(지금 ${s.length}자) — 긴 전 값은 보관본 번호로`);
        out[k] = s;
    }
    if (!out.what) throw new Error('what(무엇을 바꿨는지) 칸이 비었어요');
    return out;
}
const oid = v => { const s = String(v == null ? '' : v); if (!/^\d{1,9}$/.test(s) || !Number(s)) throw new Error('지시 번호(숫자)를 주세요'); return Number(s); };
async function orderOf(db, id) {
    const o = (await db.query(`SELECT id, created_by, created_by_id FROM pending_orders WHERE id = $1 AND is_deleted = false`, [id])).rows[0];
    if (!o) throw new Error('없는 지시입니다: ' + id); return o;
}
// 한 줄 적기 — db = pool 또는 트랜잭션 client · extra = 도구가 되돌릴 때 쓰는 자료(config-set 만)
async function add(db, orderId, item, extra) {
    const id = oid(orderId), o = await orderOf(db, id), it = clean(item);
    const r = await db.query(`INSERT INTO audit_logs (action, target_type, target_id, changes, source, actor_name) VALUES ('desk_handover', 'desk_handover', $1::int, $2::jsonb, 'desk_handover', $3) RETURNING id`,
        [id, JSON.stringify(Object.assign({}, it, extra ? { tool: extra } : {})), ('클코(창구) · ' + (it.by ? (o.created_by || '') + '(' + it.by + ')' : (o.created_by || '요청자 미상'))).slice(0, 100)]);
    return { ok: true, ref: 'h' + r.rows[0].id };
}
const REF = /^[hnca]\d{1,9}$/;
async function ack(db, refs) {
    const list = [...new Set(refs.flatMap(x => String(x).split(',')).map(x => x.trim()).filter(Boolean))];
    if (!list.length) throw new Error('확인할 번호를 주세요(예: h123 n502)');
    const bad = list.filter(x => !REF.test(x)); if (bad.length) throw new Error('번호 꼴이 아니에요: ' + bad.join(' '));
    const miss = [];
    for (const x of list) {
        const n = Number(x.slice(1)), q = x[0] === 'n' ? `SELECT 1 FROM naver_product_backups WHERE id = $1` : x[0] === 'c' ? `SELECT 1 FROM coupang_item_backups WHERE id = $1`
            : x[0] === 'h' ? `SELECT 1 FROM audit_logs WHERE id = $1 AND action = 'desk_handover'` : `SELECT 1 FROM audit_logs WHERE id = $1 AND source IN ('desk', 'coupang-item-write')`;
        if (!(await db.query(q, [n])).rows.length) miss.push(x);
    }
    if (miss.length) throw new Error('없는 번호: ' + miss.join(' ') + ' — 아무것도 표시하지 않았어요');
    await db.query(`INSERT INTO audit_logs (action, target_type, target_id, changes, source, actor_name) VALUES ('desk_handover_ack', 'desk_handover', NULL, $1::jsonb, 'desk_handover', '총괄')`, [JSON.stringify({ refs: list })]);
    return { ok: true, acked: list };
}
// 확인 표시 = 보는 기간 안의 변경·줄만 문제라 기간을 먼저 좁힌다(확인은 늘 그 줄보다 뒤에 생김)
const ACKED = `SELECT x.ref, max(a.created_at) AS at FROM audit_logs a CROSS JOIN LATERAL jsonb_array_elements_text(a.changes->'refs') AS x(ref)
    WHERE a.created_at > NOW() - make_interval(days => $1::int) AND a.action = 'desk_handover_ack' GROUP BY 1`;
const KST = e => `to_char(${e} + interval '9 hours', 'MM/DD HH24:MI')`, EP = e => `extract(epoch FROM ${e})::float8`;   // 시각 차이는 SQL 이 낸 초로만 견줌
const MISS_MAX = 200, LIST_MAX = 500;
const hasTok = (hay, k) => { const s = String(k); if (!s) return false; if (!/^\d+$/.test(s)) return hay.includes(s); return new RegExp('(?<!\\d)' + s + '(?!\\d)').test(hay); };
// 보관본·변경 기록 가운데 적지 않은 것 — 변경 줄마다 따로 본다: 같은 지시 번호로 그 뒤에 적은 줄 안에 그 보관본 번호나 대상(상품·옵션·시나리오 번호/이름)이 있어야 「적음」
//   확인 표시 뒤에 또 바뀌면(되돌림) 다시 뜬다 · 사람 지시만(총괄·워커 기록 지시 · actor 가 「클코(총괄…」「클코(워커…」 인 줄은 뺌)
async function missing(db, days) {
    const human = `(o.id IS NULL OR COALESCE(o.created_by_id, 0) < ${REC})`;
    const rows = [];
    const bk = async (t, tag, cols, created) => {
        const at = `GREATEST(b.applied_at, b.reverted_at, CASE WHEN b.created_at > NOW() - make_interval(days => $1::int) AND b.result_json->>'op' IN (${created}) THEN b.created_at END)`;
        const r = await db.query(`WITH k AS (${ACKED}) SELECT '${tag}' || b.id AS ref, b.order_id AS ord, ${KST(at)} AS at, ${EP(at)} AS t, COALESCE(o.created_by, b.created_by, '') AS who, b.id AS bid, b.reverted_at IS NOT NULL AS rev, b.result_json->>'op' AS op, ${cols}
            FROM ${t} b LEFT JOIN pending_orders o ON o.id = b.order_id LEFT JOIN k ON k.ref = '${tag}' || b.id
            WHERE ${at} > NOW() - make_interval(days => $1::int) AND ${human} AND (k.at IS NULL OR k.at < ${at}) ORDER BY ${at} DESC, b.id DESC LIMIT ${MISS_MAX + 1}`, [days]);
        rows.push(...r.rows);
        return r.rows.length > MISS_MAX;
    };
    let cutOff = await bk('naver_product_backups', 'n', `b.product_no, (SELECT string_agg(key, ',') FROM jsonb_object_keys(CASE WHEN jsonb_typeof(b.patch_json) = 'object' THEN b.patch_json ELSE '{}'::jsonb END) AS key) AS keys`, `'create', 'create_unknown'`);
    cutOff = (await bk('coupang_item_backups', 'c', 'b.seller_product_id, b.vendor_item_id', `'create_saved', 'create_unknown'`)) || cutOff;
    const au = await db.query(`WITH k AS (${ACKED}), au AS (SELECT a.id, a.action, a.target_type, a.target_id, a.actor_name, a.created_at, a.changes, COALESCE(CASE WHEN a.changes->>'order_id' ~ '^[0-9]{1,9}$' THEN (a.changes->>'order_id')::int END,
                CASE WHEN a.target_type IN ('mall_sync', 'mall_guide', 'mall_link', 'mall_home', 'coupang_item_map') THEN a.target_id END) AS ord
            FROM audit_logs a WHERE a.created_at > NOW() - make_interval(days => $1::int)
              AND ((a.source = 'desk' AND a.target_type NOT IN ('pending_order', 'owner_todo', 'keyword_rankings', 'desk_handover', 'clobe_sync')) OR (a.source = 'coupang-item-write' AND a.action IN ('coupang_product_request_approval', 'coupang_product_delete_saved'))))
        SELECT 'a' || a.id AS ref, a.ord, ${KST('a.created_at')} AS at, ${EP('a.created_at')} AS t, COALESCE(o.created_by, a.actor_name, '') AS who, a.action, a.target_type, a.target_id,
               jsonb_build_array(a.changes->>'naver_no', a.changes->>'cno', a.changes->>'nno', a.changes->>'seller_product_id', a.changes->>'product_no', a.changes->>'name', a.changes->>'target', a.changes->>'key') AS ks, a.changes->'targets' AS targets
        FROM au a LEFT JOIN pending_orders o ON o.id = a.ord LEFT JOIN k ON k.ref = 'a' || a.id
        WHERE ${human} AND k.ref IS NULL AND NOT (a.ord IS NULL AND COALESCE(a.actor_name, '') ~ '^클코\\((총괄|워커)') ORDER BY a.created_at DESC, a.id DESC LIMIT ${MISS_MAX + 1}`, [days]);
    rows.push(...au.rows); cutOff = cutOff || au.rows.length > MISS_MAX;
    const ords = [...new Set(rows.map(x => x.ord).filter(x => x != null))];
    const notes = ords.length ? (await db.query(`SELECT target_id AS ord, ${EP('created_at')} AS t, changes FROM audit_logs WHERE created_at > NOW() - make_interval(days => $1::int) AND action = 'desk_handover' AND target_id = ANY($2::int[])`, [days, ords])).rows : [];
    const out = [];
    for (const x of rows) {
        const keys = [], k0 = x.ref[0];
        if (k0 === 'n') keys.push(x.bid, x.product_no);
        else if (k0 === 'c') keys.push(x.bid, x.vendor_item_id, x.seller_product_id);
        else { if (x.target_id != null && Number(x.target_id) !== Number(x.ord)) keys.push(x.target_id); for (const v of [].concat(x.ks || [], Array.isArray(x.targets) ? x.targets : [])) if (v != null && String(v).trim().length >= 2) keys.push(v); }
        const mine = notes.filter(n => n.ord === x.ord && n.t >= x.t), ks = keys.filter(v => v != null && String(v) !== '');
        // 대상을 가릴 것이 하나도 없는 변경 기록만 「그 지시로 적은 줄이 있으면」 적은 것으로
        const noted = mine.some(n => { const c = n.changes || {}, hay = FIELDS.map(f => text(c[f])).join('\n'); return ks.length ? ks.some(v => hasTok(hay, v)) : true; });
        if (noted) continue;
        const what = k0 === 'n' ? `네이버 ${x.product_no}${x.op === 'create' || x.op === 'create_unknown' ? ' 새 상품 등록' : x.rev ? ' 되돌림' : ' 반영'} (${x.keys || (/^create/.test(x.op || '') ? '새 상품' : '칸 모름')}) · 보관본 ${x.bid}`
            : k0 === 'c' ? `쿠팡 ${x.seller_product_id || ''} ${x.vendor_item_id || '상품'}${/^create/.test(x.op || '') ? ' 임시저장 등록' : x.rev ? ' 되돌림' : ' 반영'} · 보관본 ${x.bid}`
            : `${x.target_type} ${x.action}${x.target_id != null ? ' #' + x.target_id : ''}`;
        out.push({ t: x.t, ref: x.ref, at: x.at, order: x.ord, who: x.who, what, ...(mine.length ? { note: '이 지시로 적은 줄은 있으나 이 대상이 안 적힘' } : {}) });
    }
    out.sort((a, b) => b.t - a.t || (a.ref < b.ref ? 1 : -1));
    const cutN = out.length > MISS_MAX; if (cutN) out.length = MISS_MAX;
    return { rows: out.map(({ t, ...r }) => r), cut: cutOff || cutN };
}
async function list(db, o) {
    const days = Math.min(90, Math.max(1, parseInt(o && o.days, 10) || 14));
    const r = await db.query(`WITH k AS (${ACKED}) SELECT a.id, a.target_id, a.changes, a.actor_name, ${KST('a.created_at')} AS at, (k.ref IS NOT NULL) AS read
        FROM audit_logs a LEFT JOIN k ON k.ref = 'h' || a.id WHERE a.created_at > NOW() - make_interval(days => $1::int) AND a.action = 'desk_handover'${o && o.unread ? ' AND k.ref IS NULL' : ''} ORDER BY a.id DESC LIMIT ${LIST_MAX + 1}`, [days]);
    const cutI = r.rows.length > LIST_MAX; if (cutI) r.rows.length = LIST_MAX;
    const items = r.rows.map(x => { const c = Object.assign({}, x.changes); delete c.tool; return Object.assign({ ref: 'h' + x.id, at: x.at, order: x.target_id, who: x.actor_name, read: x.read }, c); });
    const m = await missing(db, days);
    return { ok: true, days, items, missing: m.rows, ...(cutI ? { items_cut: true } : {}), ...(m.cut ? { missing_cut: true } : {}) };
}
function md(L) {
    const one = s => String(s == null ? '' : s).replace(/\s+/g, ' ').trim(), cut = s => { const t = one(s); return t.length > 300 ? t.slice(0, 300) + '…' : t; };
    const out = ['## 창구 인수인계(최근 ' + L.days + '일 · 안 읽은 것 ' + L.items.filter(x => !x.read).length + ' · 적지 않은 변경 ' + L.missing.length + ') — 최신부터'];
    if (L.items_cut) out.push(`⚠ 잘림 — 적은 줄이 ${LIST_MAX}개를 넘어 최신 것만 보여요(확인 표시 뒤 다시)`);
    if (L.missing_cut) out.push(`⚠ 잘림 — 적지 않은 변경이 ${MISS_MAX}개를 넘어 최신 것만 보여요(확인 표시 뒤 다시 · --days 를 줄여도 됨)`);
    for (const x of L.items) out.push(`- **${x.ref}** ${x.at} · 지시 ${x.order} · ${one(x.who).replace(/^클코\(창구\) · /, '')} — ${one(x.what)}`
        + [['where', '어디'], ['before', '전'], ['after', '후'], ['backup', '보관본'], ['revert', '되돌리기'], ['left', '남은 일']].map(([k, n]) => x[k] ? ` · ${n} = ${cut(x[k])}` : '').join('') + (x.read ? ' (확인함)' : ''));
    if (L.missing.length) { out.push('', '### 🔴 적지 않은 변경(보관본·변경 기록에는 있음)'); for (const x of L.missing) out.push(`- **${x.ref}** ${x.at} · 지시 ${x.order || '?'} · ${one(x.who)} — ${one(x.what)}${x.note ? ' · ' + x.note : ''}`); }
    const refs = L.items.filter(x => !x.read).map(x => x.ref).concat(L.missing.map(x => x.ref));
    if (refs.length) out.push('', '확인 표시 = `node scripts/desk/handover.js ack ' + refs.join(' ') + '`'); else out.push('- 없음');
    return out.join('\n');
}
module.exports = { add, ack, list, md, clean, maskPhone, oid };
if (require.main === module) {
    const { pool } = require('./_db');
    (async () => {
        const [cmd, ...a] = process.argv.slice(2);
        if (cmd === 'add') { if (!a[1]) throw new Error('사용: handover.js add <지시 id> <파일.json>'); console.log(JSON.stringify(await add(pool, a[0], JSON.parse(fs.readFileSync(a[1], 'utf8').replace(/^﻿/, ''))))); }
        else if (cmd === 'list') { const i = a.indexOf('--days'); const L = await list(pool, { unread: a.includes('--unread'), days: i >= 0 ? a[i + 1] : 14 }); console.log(a.includes('--md') ? md(L) : JSON.stringify(L, null, 1)); }
        else if (cmd === 'ack') console.log(JSON.stringify(await ack(pool, a)));
        else throw new Error('사용: handover.js add <지시 id> <파일.json> | list [--unread] [--md] [--days N] | ack <번호…>');
        await pool.end();
    })().catch(async e => { console.error('ERR', e.message); try { await pool.end(); } catch (_) { } process.exit(1); });
}
