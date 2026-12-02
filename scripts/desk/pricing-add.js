// #1350(대표 12/2 「새 품목 한 번에 올리기」의 빈칸) 창구용 품목별 금액(단가표) 줄 더하기 · 앞주 표 복사 — 화면 저장(server.js POST·PUT /api/pricing)과 같은 표·같은 꼴
//   node scripts/desk/pricing-add.js show [YYYY-MM-DD]                                    그 날짜를 덮는 표 + 다음 주 표(거래처·줄 수·품목) · 쓰기 0
//   node scripts/desk/pricing-add.js plan <YYYY-MM-DD> --partner "<거래처>" --add "<품목 글자>=<단가>=<박스>" [--add …] [--copy]
//                                    날짜 = 그 주(월~일) · 그 거래처 표가 있으면 그 표에 줄 더하기 · 없으면 --copy 일 때만 앞주 그 거래처 표를 복사한 새 표(+ 더할 줄) · 쓰기 0 · 카드 + check
//   node scripts/desk/pricing-add.js apply <YYYY-MM-DD> <지시 id> --check <check> (plan 과 같은 인자)   다시 계산해 check 가 같을 때만 저장 → 판매현황 「준비중」 자동 등록(화면 저장과 같음) → 기록·인수인계
//   node scripts/desk/pricing-add.js revert <지시 id>                                       그 지시가 더한 줄을 뺌(지금 표가 그 지시가 남긴 그대로일 때만) · 새로 만든 표는 지우지 않음(삭제 = 창구 금지 → 총괄에게)
//   🔴 지어내지 않음 = 품목 글자·단가·박스는 사람이 준 값만(박스 = 화면 BOX_OPTIONS 값 그대로) · 이미 있는 줄의 단가는 안 바꿈(정산에 걸림 → 화면에서) · 같은 주 다른 거래처 표에 같은 이름이 있으면 멈춤(거래처 판정이 갈림)
//   🔴 매일 08:00~09:00(직원 발주 시간) = apply·revert 멈춤(그 시간 최종발주가 이 표를 읽음)
//   판매현황 연동 = 서버 syncPricingToBotProducts 와 같은 SQL(이름만 · 「준비중」 · 있으면 안 건드림 · 지운 줄도 안 살림) · 기록 = audit_logs 'pricing_add'(전/후 줄 · 표 번호) + 판매현황 'auto_add'
'use strict';
const crypto = require('crypto');
const BOX = ['해당없음', '귤 박스 3kg', '귤 박스 5kg', '귤 박스 10kg', '만감 박스 3kg', '만감 박스 5kg', '만감 박스 10kg', '선물용 박스 3kg', '선물용 박스 5kg'];   // = public/app.js BOX_OPTIONS 값
const NAME_MAX = 200, PRICE_MAX = 10000000;
const isDay = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) && !isNaN(Date.parse(s + 'T00:00:00Z'));
const addDays = (d, n) => { const t = new Date(d + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
const weekOf = d => { const w = new Date(d + 'T00:00:00Z').getUTCDay(), mon = addDays(d, -((w + 6) % 7)); return { start: mon, end: addDays(mon, 6) }; };   // 월~일(지금 표 꼴 · 11-30 월 ~ 12-06 일)
const kstNow = now => new Date(now + 9 * 3600e3).toISOString().slice(0, 10);
const sha = s => crypto.createHash('sha256').update(String(s)).digest('hex');
const busy = now => require('./_busy').busyWindow(now);

function parseAdds(list) {
    const adds = [], errs = [];
    for (const raw of (list || [])) {
        const s = String(raw == null ? '' : raw), i2 = s.lastIndexOf('='), i1 = i2 > 0 ? s.lastIndexOf('=', i2 - 1) : -1;
        if (i1 <= 0) { errs.push(`--add 「${s.slice(0, 60)}」: "<품목 글자>=<단가>=<박스>" 꼴(박스는 ${BOX.join(' · ')})`); continue; }
        const name = s.slice(0, i1).trim().normalize('NFC'), price = Number(s.slice(i1 + 1, i2).replace(/[,원\s]/g, '')), box = s.slice(i2 + 1).trim();
        if (!name || name.length > NAME_MAX) errs.push(`품목 글자는 1~${NAME_MAX}자(「${name.slice(0, 40)}」)`);
        if (!Number.isInteger(price) || price <= 0 || price > PRICE_MAX) errs.push(`「${name.slice(0, 40)}」 단가는 1원 이상 정수(「${s.slice(i1 + 1, i2)}」)`);
        if (!BOX.includes(box)) errs.push(`「${name.slice(0, 40)}」 박스 「${box}」 — ${BOX.join(' · ')} 중 하나(화면 값 그대로)`);
        if (adds.some(a => a.name === name)) errs.push(`「${name.slice(0, 40)}」를 두 번 줬어요`);
        adds.push({ name, price, boxType: box });
    }
    if (!adds.length && !errs.length) errs.push('--add "<품목 글자>=<단가>=<박스>" 를 하나 이상 주세요');
    return { adds, errs };
}
async function tablesOn(db, d) { return (await db.query(`SELECT id, partner, start_date::text AS s, end_date::text AS e, items FROM pricing WHERE start_date <= $1::date AND end_date >= $1::date ORDER BY id`, [d])).rows; }
async function prevOf(db, partner, start) { return (await db.query(`SELECT id, partner, start_date::text AS s, end_date::text AS e, items FROM pricing WHERE partner = $1 AND end_date < $2::date ORDER BY end_date DESC, id DESC LIMIT 1`, [partner, start])).rows[0] || null; }
const line = it => `${it.name} · ${Number(it.price).toLocaleString('ko-KR')}원 · ${it.boxType || '해당없음'}`;

// 계획(쓰기 0) — db = pool 또는 트랜잭션 클라이언트
async function makePlan(db, date, o) {
    if (!isDay(date)) throw new Error('날짜는 YYYY-MM-DD');
    const partner = String(o.partner || '').trim(); if (!partner) throw new Error('--partner "<거래처>" 를 주세요(품목별 금액 화면의 거래처 이름 그대로)');
    const { adds, errs } = parseAdds(o.add), stops = [...errs], warns = [];
    const wk = weekOf(date), on = await tablesOn(db, date), mine = on.filter(r => r.partner === partner);
    if (mine.length > 1) stops.push(`${date} 를 덮는 「${partner}」 표가 ${mine.length}개(${mine.map(r => '#' + r.id).join(', ')}) — 화면에서 정리 뒤`);
    let mode, target = null, src = null, before = [];
    if (mine.length === 1) { mode = 'update'; target = mine[0]; before = target.items || []; if (o.copy) warns.push(`이미 그 주 표(#${target.id})가 있어 복사는 안 하고 그 표에 더해요`); }
    else if (!o.copy) { mode = 'none'; stops.push(`${date} 를 덮는 「${partner}」 표가 없어요 — 앞주 표를 복사해 만들려면 --copy(${wk.start}~${wk.end})`); }
    else {
        mode = 'create';
        const ov = (await db.query(`SELECT id FROM pricing WHERE partner = $1 AND start_date <= $3::date AND end_date >= $2::date`, [partner, wk.start, wk.end])).rows;
        if (ov.length) stops.push(`${wk.start}~${wk.end} 에 걸친 「${partner}」 표가 이미 있어요(${ov.map(r => '#' + r.id).join(', ')}) — 그 날짜로 plan`);
        src = await prevOf(db, partner, wk.start); if (!src) stops.push(`「${partner}」 앞주 표가 없어요 — 거래처 이름을 확인하거나 화면에서 처음 표를 만들어 주세요`); else before = src.items || [];
    }
    for (const a of adds) {
        if (before.some(it => it && String(it.name).trim() === a.name)) stops.push(`「${a.name.slice(0, 50)}」는 이미 ${mode === 'create' ? '복사할 앞주 표' : '그 표'}에 있어요(단가 바꾸기는 정산에 걸려 화면에서)`);
        const other = on.filter(r => r.partner !== partner && (r.items || []).some(it => it && String(it.name).trim() === a.name));
        if (other.length) stops.push(`「${a.name.slice(0, 50)}」가 같은 주 다른 거래처 표(${other.map(r => r.partner + ' #' + r.id).join(', ')})에 있어요 — 거래처가 갈려요`);
    }
    if (on.length && !on.some(r => r.partner === partner) && mode !== 'create') warns.push('이 날짜 표의 거래처 = ' + [...new Set(on.map(r => r.partner))].join(' · '));
    const after = before.concat(adds);
    const plan = { mode, date, partner, week: wk, target_id: target ? target.id : null, src_id: src ? src.id : null, before_sha: sha(JSON.stringify(before)), adds };
    const check = sha(JSON.stringify(plan)).slice(0, 10);
    const head = mode === 'create' ? `새 표 ${wk.start}~${wk.end} 「${partner}」 = 앞주 #${src && src.id}(${src && src.s}~${src && src.e} · ${before.length}줄) 복사 + 더할 줄 ${adds.length}` : mode === 'update' ? `표 #${target.id} 「${partner}」 ${target.s}~${target.e} · ${before.length}줄 → ${after.length}줄` : '표 없음';
    const card = [`━━━ 품목별 금액 계획(아직 안 바꿈) ━━━`, head, ...adds.map(a => '+ ' + line(a)), ...warns.map(w => '⚠ ' + w), ...stops.map(s => '🔴 ' + s),
        '저장하면 판매현황에 같은 이름 「준비중」 줄이 생겨요(판매가는 비어 있음 · 판매중 전환은 따로) · 되돌리기 = revert <지시 id>(더한 줄만 뺌' + (mode === 'create' ? ' · 새로 만든 표 자체는 총괄에게' : '') + ')'].join('\n');
    return { ok: !stops.length, can_apply: !stops.length, plan, before, after, stops, warns, check, card };
}

async function withTx(pool, fn) {
    const c = typeof pool.connect === 'function' ? await pool.connect() : null, db = c || pool;
    try { await db.query('BEGIN'); const r = await fn(db); await db.query('COMMIT'); return r; }
    catch (e) { try { await db.query('ROLLBACK'); } catch (_) { } throw e; }
    finally { if (c) c.release(); }
}
async function apply(deps, date, orderId, o) {
    const { pool, now } = deps;
    if (!(Number(orderId) > 0)) throw new Error('apply <날짜> <지시 id> --check <check> …');
    if (busy(now())) return { ok: false, stopped: true, why: '매일 08:00~09:00(직원 발주 시간)엔 단가표를 안 바꿔요 — 9시 뒤에 같은 명령으로', note: '바꾼 것 없음' };
    const od = (await pool.query(`SELECT id, created_by FROM pending_orders WHERE id = $1 AND COALESCE(is_deleted, false) = false`, [orderId])).rows[0]; if (!od) throw new Error('없는 지시입니다: ' + orderId);
    const actor = '클코(창구) · ' + (od.created_by || '요청자 미상');
    const res = await withTx(pool, async db => {
        if (o.copy !== true) await db.query(`SELECT id FROM pricing WHERE id IN (SELECT id FROM pricing WHERE partner = $1 AND start_date <= $2::date AND end_date >= $2::date) FOR UPDATE`, [String(o.partner || '').trim(), date]);
        const P = await makePlan(db, date, o);
        if (!P.ok) return { ok: false, stopped: true, stops: P.stops, card: P.card, note: '멈췄어요 — 바꾼 것 없음' };
        if (String(o.check || '') !== P.check) return { ok: false, stopped: true, stops: ['계획 때와 표가 달라졌거나 인자가 달라요(check 다름) — plan 부터 다시'], note: '바꾼 것 없음' };
        let id;
        if (P.plan.mode === 'update') { await db.query(`UPDATE pricing SET items = $2 WHERE id = $1`, [P.plan.target_id, JSON.stringify(P.after)]); id = P.plan.target_id; }
        else id = (await db.query(`INSERT INTO pricing (start_date, end_date, partner, items) VALUES ($1, $2, $3, $4) RETURNING id`, [P.plan.week.start, P.plan.week.end, P.plan.partner, JSON.stringify(P.after)])).rows[0].id;
        // 판매현황 연동 = server.js syncPricingToBotProducts 와 같은 SQL(이름만 · 준비중 · 있으면 그대로)
        const botNew = [];
        for (const nm of [...new Set(P.after.map(it => String(it && it.name || '').trim()).filter(Boolean))]) {
            const r = await db.query(`INSERT INTO bot_products (name, status, price, updated_by) VALUES ($1, '준비중', '', $2) ON CONFLICT (name) DO NOTHING RETURNING *`, [nm, actor.slice(0, 100)]);
            if (r.rows.length) { botNew.push({ id: r.rows[0].id, name: nm }); await db.query(`INSERT INTO audit_logs (action, target_type, target_id, changes, source, actor_name) VALUES ('auto_add', 'bot_product', $1, $2, 'pricing-sync', $3)`, [r.rows[0].id, JSON.stringify({ after: r.rows[0], note: '품목별 금액 저장 시 자동 등록 (준비중 · 판매가 미세팅 · 봇 미노출) · 창구 pricing-add' }), actor.slice(0, 100)]); }
        }
        const rec = (await db.query(`INSERT INTO audit_logs (action, target_type, target_id, changes, source, actor_name) VALUES ('pricing_add', 'pricing', $1, $2, 'desk', $3) RETURNING id`,
            [id, JSON.stringify({ tool: 'pricing-add', order_id: Number(orderId), mode: P.plan.mode, partner: P.plan.partner, week: P.plan.week, src_id: P.plan.src_id, adds: P.plan.adds, before: P.before, after: P.after, bot_new: botNew }), actor.slice(0, 100)])).rows[0].id;
        return { ok: true, id, rec, P, botNew };
    });
    if (!res.ok) return res;
    let ho = null;
    try { ho = (await (deps.handover || require('./handover.js').add)(pool, Number(orderId), { what: `품목별 금액 ${res.P.plan.mode === 'create' ? '새 표(앞주 복사)' : '줄 더하기'} · 「${res.P.plan.partner}」 +${res.P.plan.adds.length}줄`, where: `pricing #${res.id} ${res.P.plan.week.start}~${res.P.plan.week.end}`,
        before: `${res.P.before.length}줄`, after: res.P.plan.adds.map(line).join(' / ').slice(0, 2000), backup: `audit_logs #${res.rec}(전/후 줄 전부)`, revert: `node scripts/desk/pricing-add.js revert ${orderId}` + (res.P.plan.mode === 'create' ? ' · 새 표 자체 삭제는 총괄(DELETE FROM pricing WHERE id = ' + res.id + ')' : ''), left: res.botNew.length ? `판매현황 준비중 ${res.botNew.length}줄 생김(#${res.botNew.map(b => b.id).join(', #')}) — 판매가·판매중은 따로` : '' }) || {}).ref; } catch (e) { ho = '못 적음: ' + String(e && e.message || e).slice(0, 80); }
    return { ok: true, pricing_id: res.id, record: res.rec, mode: res.P.plan.mode, added: res.P.plan.adds.length, bot_new: res.botNew, handover: ho,
        card: [`━━━ 품목별 금액 결과 ━━━`, `${res.P.plan.mode === 'create' ? '새 표' : '표'} #${res.id} 「${res.P.plan.partner}」 ${res.P.plan.week.start}~${res.P.plan.week.end} · ${res.P.before.length}줄 → ${res.P.after.length}줄`, ...res.P.plan.adds.map(a => '+ ' + line(a)),
            res.botNew.length ? `판매현황 준비중 ${res.botNew.length}줄 생김 — 판매가·판매중 전환은 따로` : '판매현황 = 이미 있는 이름(새 줄 없음)', '다음 = node scripts/desk/match-check.js --opt "<네이버 옵션 글>" 로 매칭 확인', `되돌리기: node scripts/desk/pricing-add.js revert ${orderId}`].join('\n') };
}
async function revert(deps, orderId) {
    const { pool, now } = deps;
    if (busy(now())) return { ok: false, stopped: true, why: '매일 08:00~09:00(직원 발주 시간)엔 단가표를 안 바꿔요 — 9시 뒤에', note: '바꾼 것 없음' };
    return withTx(pool, async db => {
        const rec = (await db.query(`SELECT id, target_id, changes FROM audit_logs WHERE action = 'pricing_add' AND (changes->>'order_id')::int = $1 ORDER BY id DESC LIMIT 1`, [Number(orderId)])).rows[0];
        if (!rec) return { ok: false, stopped: true, stops: ['그 지시로 더한 단가표 기록이 없어요'] };
        const ch = typeof rec.changes === 'string' ? JSON.parse(rec.changes) : rec.changes;
        if (ch.reverted) return { ok: false, stopped: true, stops: ['이미 되돌렸어요'] };
        const row = (await db.query(`SELECT id, items FROM pricing WHERE id = $1 FOR UPDATE`, [rec.target_id])).rows[0];
        if (!row) return { ok: false, stopped: true, stops: ['그 표가 지금 없어요 — 총괄에게'] };
        if (JSON.stringify(row.items) !== JSON.stringify(ch.after)) return { ok: false, stopped: true, stops: ['그 뒤 표가 또 바뀌었어요(화면에서 고쳤을 수 있음) — 덮지 않아요 · 화면에서 직접 빼거나 총괄에게'] };
        const names = new Set((ch.adds || []).map(a => a.name)), back = (row.items || []).filter(it => !(it && names.has(String(it.name).trim())));
        await db.query(`UPDATE pricing SET items = $2 WHERE id = $1`, [row.id, JSON.stringify(back)]);
        await db.query(`UPDATE audit_logs SET changes = changes || $2::jsonb WHERE id = $1`, [rec.id, JSON.stringify({ reverted: new Date(now()).toISOString() })]);
        await db.query(`INSERT INTO audit_logs (action, target_type, target_id, changes, source, actor_name) VALUES ('pricing_add_revert', 'pricing', $1, $2, 'desk', '클코(창구)')`, [row.id, JSON.stringify({ order_id: Number(orderId), of: rec.id, removed: [...names], mode: ch.mode })]);
        return { ok: true, pricing_id: row.id, removed: [...names], left_rows: back.length,
            note: (ch.mode === 'create' ? `더한 줄은 뺐어요 · 새로 만든 표 #${row.id}(앞주 복사본)는 남아 있어요 — 표를 아예 없애려면 총괄에게(창구는 삭제 안 함)` : '더한 줄만 뺐어요') + ' · 판매현황 준비중 줄은 그대로(화면 저장과 같은 규칙 · 필요하면 판매현황에서)' };
    });
}
async function show(pool, date) {
    const d = date || kstNow(Date.now()); if (!isDay(d)) throw new Error('날짜는 YYYY-MM-DD');
    const nx = addDays(weekOf(d).end, 1), a = await tablesOn(pool, d), b = await tablesOn(pool, nx);
    const fmt = (t, r) => r.length ? r.map(x => `#${x.id} ${x.partner} ${x.s}~${x.e} · ${(x.items || []).length}줄`).join('\n') : `(${t} 표 없음)`;
    return { ok: true, date: d, tables: a.map(x => ({ id: x.id, partner: x.partner, start: x.s, end: x.e, items: x.items })), next: b.map(x => ({ id: x.id, partner: x.partner, start: x.s, end: x.e, n: (x.items || []).length })),
        card: `━━━ 품목별 금액 · ${d} ━━━\n${fmt('이 주', a)}\n── 다음 주(${nx}~) ──\n${fmt('다음 주', b)}` };
}
module.exports = { makePlan, apply, revert, show, parseAdds, weekOf, BOX };

if (require.main === module) {
    const args = process.argv.slice(2), cmd = args.shift(), o = { add: [] }, rest = [];
    for (let i = 0; i < args.length; i++) { const a = args[i]; if (a === '--partner') o.partner = args[++i]; else if (a === '--add') o.add.push(args[++i]); else if (a === '--copy') o.copy = true; else if (a === '--check') o.check = args[++i]; else rest.push(a); }
    const { pool } = require('./_db'), deps = { pool, now: () => Date.now() };
    (async () => {
        if (cmd === 'show') return show(pool, rest[0]);
        if (cmd === 'plan' && rest[0]) { const P = await makePlan(pool, rest[0], o); return { ok: P.ok, can_apply: P.can_apply, mode: P.plan.mode, check: P.check, stops: P.stops, warnings: P.warns, card: P.card, note: P.ok ? `되묻기 1회 뒤 apply ${rest[0]} <지시 id> --check ${P.check} (같은 인자)` : '멈췄어요 — 바꾼 것 없음' }; }
        if (cmd === 'apply' && rest[0] && rest[1]) return apply(deps, rest[0], rest[1], o);
        if (cmd === 'revert' && rest[0]) return revert(deps, rest[0]);
        throw new Error('사용: pricing-add.js show [날짜] | plan <날짜> --partner "<거래처>" --add "<품목>=<단가>=<박스>" [--copy] | apply <날짜> <지시 id> --check <값> (같은 인자) | revert <지시 id>');
    })().then(r => console.log(JSON.stringify(r, null, 1))).catch(e => { console.log(JSON.stringify({ ok: false, error: e.message })); process.exitCode = 1; }).finally(() => pool.end().catch(() => {}));
}
