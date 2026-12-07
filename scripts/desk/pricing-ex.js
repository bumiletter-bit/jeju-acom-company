// #1383(대표 12/7) 택배예외 단가(효돈 안성센터 등) 넣기·빼기 — 품목별 금액 표(pricing)의 따로 칸 ex_items·ex_label 만 바꿈(품목 줄 items 는 안 건드림)
//   node scripts/desk/pricing-ex.js show [YYYY-MM-DD]                                              그 날짜를 덮는 표의 예외 단가 · 쓰기 0
//   node scripts/desk/pricing-ex.js dry   <YYYY-MM-DD> --partner "<거래처>" --label 안성 --set "<품목 이름>=<단가>" [--set …]   바뀔 내용만 · 쓰기 0
//   node scripts/desk/pricing-ex.js apply <YYYY-MM-DD> --partner "<거래처>" --label 안성 --set "<품목 이름>=<단가>" [--set …]   그 날짜를 덮는 그 거래처 표(하나여야 함)에 통째로 넣음
//     [--format jogong] = 예외 파일을 조공 발주서 양식(16칸)으로도 같이 냄 · 안 주면 우리 13칸 양식만(이미 jogong 인 표에 --format 없이 apply 하면 13칸으로 돌아감)
//   node scripts/desk/pricing-ex.js clear <YYYY-MM-DD> --partner "<거래처>"                          예외 단가를 비움(= 최종발주 「택배예외수량」 칸이 사라짐)
//   node scripts/desk/pricing-ex.js revert                                                          마지막 apply·clear 를 그 전 값으로(그 뒤 또 바뀌었으면 멈춤)
//   🔴 품목 이름은 그 표 items 에 글자 그대로 있는 이름만(없으면 멈춤) · 단가 = 택배비 포함 값(정산에서 택배비 3,100 을 더하지 않는 줄) · 지어내지 않음 = 사람이 준 값만
//   🔴 끝난 주의 예외 단가는 지우지 말 것(clear·revert 금지) — 그 주 정산 줄 「품목 [라벨]」이 이 단가로 다시 값 매겨짐 · 지우면 그 줄들이 일반 단가로 덮임
//   🔴 표를 다음 주로 복사해도 예외 단가는 안 따라감(그 주에 다시 apply) · 매일 08:00~09:00(직원 발주 시간) = 쓰기 멈춤
//   기록 = audit_logs 'pricing_ex'(전·후 값 · 표 번호)
'use strict';
const path = require('path');
const ROOT = path.resolve(__dirname, '..', '..');
const isDay = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) && !isNaN(Date.parse(s + 'T00:00:00Z'));

function parseSets(list) {
    const sets = [], errs = [];
    for (const raw of (list || [])) {
        const s = String(raw == null ? '' : raw), i = s.lastIndexOf('=');
        if (i <= 0) { errs.push(`--set 「${s.slice(0, 60)}」: "<품목 이름>=<단가>" 꼴`); continue; }
        const name = s.slice(0, i).trim().normalize('NFC'), price = Number(s.slice(i + 1).replace(/[,원\s]/g, ''));
        if (!name) errs.push('품목 이름이 비었어요');
        if (!Number.isInteger(price) || price <= 0 || price > 10000000) errs.push(`「${name.slice(0, 40)}」 단가는 1원 이상 정수(「${s.slice(i + 1)}」)`);
        if (sets.some(x => x.name === name)) errs.push(`「${name.slice(0, 40)}」를 두 번 줬어요`);
        sets.push({ name, price });
    }
    return { sets, errs };
}
// 순수: 표 한 줄(row = { id, items, ex_items, ex_label }) + 넣을 값 → { ok, stops, before, after }
function plan(row, sets, label, format) {
    const stops = [], names = new Set((row.items || []).map(it => it && String(it.name)));
    const lab = String(label || '').trim();
    if (sets.length && !/^[가-힣A-Za-z0-9]{1,10}$/.test(lab)) stops.push('--label 은 한글·영문·숫자 1~10자(예: 안성)');
    const fmt = format == null || format === '' ? null : String(format);
    if (fmt && fmt !== 'jogong') stops.push('--format 은 jogong 만(안 주면 우리 13칸 양식)');
    sets.forEach(x => { if (!names.has(x.name)) stops.push(`이 표에 없는 품목 이름: 「${x.name}」(글자 그대로 있어야 해요)`); });
    const before = { ex_items: Array.isArray(row.ex_items) ? row.ex_items : [], ex_label: row.ex_label || null, ex_format: row.ex_format || null };
    const after = { ex_items: sets.map(x => ({ name: x.name, price: x.price })), ex_label: sets.length ? lab : null, ex_format: sets.length ? fmt : null };
    return { ok: !stops.length, stops, before, after, same: JSON.stringify(before) === JSON.stringify(after) };
}

async function main() {
    const argv = process.argv.slice(2), cmd = argv[0], date = argv[1];
    const one = k => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : null; }, many = k => argv.map((a, i) => (a === k ? argv[i + 1] : null)).filter(v => v != null);
    if (!['show', 'dry', 'apply', 'clear', 'revert'].includes(cmd)) { console.log('사용: show [날짜] | dry|apply <날짜> --partner "<거래처>" --label 안성 --set "<품목 이름>=<단가>" … | clear <날짜> --partner "<거래처>" | revert'); process.exit(2); }
    require(path.join(ROOT, 'node_modules', 'dotenv')).config({ path: path.join(ROOT, '.env') });
    const { Pool } = require(path.join(ROOT, 'node_modules', 'pg'));
    const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false }, max: 1 });
    pool.on('error', () => {});
    const SEL = `SELECT id, partner, start_date::text AS s, end_date::text AS e, items, to_jsonb(pricing.*)->'ex_items' AS ex_items, to_jsonb(pricing.*)->>'ex_label' AS ex_label, to_jsonb(pricing.*)->>'ex_format' AS ex_format FROM pricing`;
    try {
        if (cmd === 'show') {
            const d = isDay(date) ? date : new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
            const rows = (await pool.query(SEL + ` WHERE start_date <= $1::date AND end_date >= $1::date ORDER BY id`, [d])).rows;
            rows.forEach(r => console.log(`#${r.id} ${r.partner} ${r.s}~${r.e} · 품목 ${(r.items || []).length}줄 · 택배예외(${r.ex_label || '-'}${r.ex_format ? ' · 양식 ' + r.ex_format : ''}) ${Array.isArray(r.ex_items) && r.ex_items.length ? r.ex_items.map(x => `${x.name} = ${Number(x.price).toLocaleString('ko-KR')}`).join(' / ') : '없음'}`));
            if (!rows.length) console.log(d + ' 을 덮는 표가 없어요');
            return;
        }
        const busy = (() => { try { return require('./_busy').busyWindow(Date.now()); } catch (e) { return false; } })();
        if (cmd === 'revert') {
            if (busy) { console.log('매일 08:00~09:00(직원 발주 시간)엔 안 바꿔요 — 9시 뒤에'); process.exit(3); }
            const c = await pool.connect();
            try {
                await c.query('BEGIN');
                const rec = (await c.query(`SELECT id, target_id, changes FROM audit_logs WHERE action = 'pricing_ex' AND NOT (changes ? 'reverted') ORDER BY id DESC LIMIT 1`)).rows[0];
                if (!rec) throw new Error('되돌릴 기록이 없어요');
                const ch = typeof rec.changes === 'string' ? JSON.parse(rec.changes) : rec.changes;
                const row = (await c.query(SEL + ` WHERE id = $1 FOR UPDATE`, [rec.target_id])).rows[0];
                if (!row) throw new Error('그 표가 지금 없어요');
                if (JSON.stringify({ ex_items: row.ex_items || [], ex_label: row.ex_label || null, ex_format: row.ex_format || null }) !== JSON.stringify(Object.assign({ ex_format: null }, ch.after))) throw new Error('그 뒤 예외 단가가 또 바뀌었어요 — 덮지 않아요');
                await c.query(`UPDATE pricing SET ex_items = $2::jsonb, ex_label = $3, ex_format = $4 WHERE id = $1`, [row.id, JSON.stringify(ch.before.ex_items), ch.before.ex_label, ch.before.ex_format || null]);
                await c.query(`UPDATE audit_logs SET changes = changes || $2::jsonb WHERE id = $1`, [rec.id, JSON.stringify({ reverted: new Date().toISOString() })]);
                await c.query('COMMIT'); console.log(`되돌림: 표 #${row.id} 예외 단가 = ${ch.before.ex_items.length}줄(기록 #${rec.id})`);
            } catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; } finally { c.release(); }
            return;
        }
        const partner = String(one('--partner') || '').trim();
        if (!isDay(date) || !partner) throw new Error('날짜(YYYY-MM-DD)와 --partner 가 필요해요');
        const { sets, errs } = cmd === 'clear' ? { sets: [], errs: [] } : parseSets(many('--set'));
        if (cmd !== 'clear' && !sets.length) errs.push('--set "<품목 이름>=<단가>" 를 하나 이상 주세요');
        if (errs.length) throw new Error(errs.join(' / '));
        const c = await pool.connect();
        try {
            await c.query('BEGIN');
            const rows = (await c.query(SEL + ` WHERE partner = $1 AND start_date <= $2::date AND end_date >= $2::date ORDER BY id` + (cmd === 'dry' ? '' : ' FOR UPDATE'), [partner, date])).rows;
            if (rows.length !== 1) throw new Error(rows.length ? `그 날짜를 덮는 「${partner}」 표가 ${rows.length}개예요(#${rows.map(r => r.id).join('·#')}) — 하나일 때만` : `그 날짜를 덮는 「${partner}」 표가 없어요`);
            const row = rows[0], p = plan(row, sets, one('--label'), one('--format'));
            console.log(`표 #${row.id} ${row.partner} ${row.s}~${row.e}`);
            console.log('  양식: ' + (p.before.ex_format || '13칸') + ' → ' + (p.after.ex_format || '13칸'));
            console.log('  전: ' + (p.before.ex_items.length ? `(${p.before.ex_label}) ` + p.before.ex_items.map(x => `${x.name} = ${x.price}`).join(' / ') : '없음'));
            console.log('  후: ' + (p.after.ex_items.length ? `(${p.after.ex_label}) ` + p.after.ex_items.map(x => `${x.name} = ${x.price}`).join(' / ') : '없음'));
            if (!p.ok) { await c.query('ROLLBACK'); console.log('멈춤: ' + p.stops.join(' / ')); process.exitCode = 3; return; }
            if (cmd === 'dry' || p.same) { await c.query('ROLLBACK'); console.log(p.same ? '지금 값과 같아요 — 바꿀 것 없음' : '(dry = 쓰기 0)'); return; }
            if (busy) { await c.query('ROLLBACK'); console.log('매일 08:00~09:00(직원 발주 시간)엔 안 바꿔요 — 9시 뒤에'); process.exitCode = 3; return; }
            const has = (await c.query(`SELECT column_name FROM information_schema.columns WHERE table_name = 'pricing' AND column_name IN ('ex_items', 'ex_format')`)).rows.map(x => x.column_name);
            if (!has.includes('ex_items')) throw new Error('pricing 표에 ex_items 칸이 아직 없어요(#1383 배포 뒤에 생김)');
            if (p.after.ex_format && !has.includes('ex_format')) throw new Error('pricing 표에 ex_format 칸이 아직 없어요(조공 양식 배포 뒤에 생김) — --format 없이 넣거나 배포 뒤에');
            if (!has.includes('ex_format')) { await c.query(`UPDATE pricing SET ex_items = $2::jsonb, ex_label = $3 WHERE id = $1`, [row.id, JSON.stringify(p.after.ex_items), p.after.ex_label]); } else
            await c.query(`UPDATE pricing SET ex_items = $2::jsonb, ex_label = $3, ex_format = $4 WHERE id = $1`, [row.id, JSON.stringify(p.after.ex_items), p.after.ex_label, p.after.ex_format]);
            const a = await c.query(`INSERT INTO audit_logs (action, target_type, target_id, changes, source, actor_name) VALUES ('pricing_ex', 'pricing', $1, $2, 'desk', '클코(총괄·창구)') RETURNING id`, [row.id, JSON.stringify({ cmd, partner, date, before: p.before, after: p.after })]);
            await c.query('COMMIT'); console.log(`저장함(기록 #${a.rows[0].id}) · 되돌리기 = node scripts/desk/pricing-ex.js revert`);
        } catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; } finally { c.release(); }
    } finally { await pool.end().catch(() => {}); }
}
module.exports = { parseSets, plan };
if (require.main === module) main().catch(e => { console.error('실패: ' + (e && e.message || e)); process.exit(1); });
