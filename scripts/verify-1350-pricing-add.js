// #1350 검증 — scripts/desk/pricing-add.js(품목별 금액 줄 더하기 · 앞주 복사)를 메모리 가짜 DB 로 · 실DB·네트워크 0
//   ① 계획(쓰기 0) ② apply = 표에 줄 더함 · 판매현황 준비중(있으면 안 건드림 · 지운 줄 안 살림) · 기록 ③ 앞주 복사 새 표 ④ 멈춤(이미 있음·다른 거래처·박스 값·check 다름·08~09시·표 없음) ⑤ revert(더한 줄만 · 그 뒤 바뀌면 멈춤 · 새 표는 안 지움)
//   실행: node scripts/verify-1350-pricing-add.js
'use strict';
const path = require('path');
const PA = require(path.join(__dirname, 'desk', 'pricing-add.js'));
let pass = 0, fail = 0; const ok = (c, m, d) => { c ? pass++ : fail++; console.log((c ? '  ✅ ' : '  ❌ ') + m + (c || d == null ? '' : ' — ' + JSON.stringify(d).slice(0, 400))); };
const clone = x => JSON.parse(JSON.stringify(x));

function fakeDb() {
    const st = { pricing: [
        { id: 124, partner: '대성(시온)', s: '2026-11-30', e: '2026-12-06', items: [{ name: '홍귤 산하홍 / 상품 및 과수: 로얄과 - 5kg(가정용 2S~M)', price: 15000, boxType: '귤 박스 5kg' }] },
        { id: 125, partner: '효돈농협', s: '2026-11-30', e: '2026-12-06', items: [{ name: '하우스감귤 가정용 - 3kg', price: 9000, boxType: '귤 박스 3kg' }] } ],
        bots: [{ id: 1, name: '홍귤 산하홍 / 상품 및 과수: 로얄과 - 5kg(가정용 2S~M)', status: '판매중', deleted_at: null }, { id: 2, name: '옛 품목(지움)', status: '시즌종료', deleted_at: '2026-01-01' }],
        audit: [], orders: [{ id: 501, created_by: '조가영', is_deleted: false }], seq: 200, tx: 0, writes: 0 };
    const pr = r => ({ id: r.id, partner: r.partner, s: r.s, e: r.e, items: clone(r.items) });
    const db = { st, async query(sql, p = []) {
        const q = sql.replace(/\s+/g, ' ').trim();
        if (q === 'BEGIN') { st.tx++; st.snap = clone({ pricing: st.pricing, bots: st.bots, audit: st.audit }); return { rows: [] }; }
        if (q === 'COMMIT') { st.snap = null; return { rows: [] }; }
        if (q === 'ROLLBACK') { if (st.snap) Object.assign(st, clone(st.snap)); return { rows: [] }; }
        if (/^SELECT id, partner, start_date::text AS s, end_date::text AS e, items FROM pricing WHERE start_date <= \$1::date AND end_date >= \$1::date/.test(q)) return { rows: st.pricing.filter(r => r.s <= p[0] && r.e >= p[0]).map(pr) };
        if (/WHERE partner = \$1 AND end_date < \$2::date ORDER BY end_date DESC/.test(q)) return { rows: st.pricing.filter(r => r.partner === p[0] && r.e < p[1]).sort((a, b) => b.e.localeCompare(a.e) || b.id - a.id).slice(0, 1).map(pr) };
        if (/^SELECT id FROM pricing WHERE partner = \$1 AND start_date <= \$3::date AND end_date >= \$2::date/.test(q)) return { rows: st.pricing.filter(r => r.partner === p[0] && r.s <= p[2] && r.e >= p[1]).map(r => ({ id: r.id })) };
        if (/^SELECT id FROM pricing WHERE id IN \(SELECT id FROM pricing WHERE partner = \$1/.test(q)) return { rows: st.pricing.filter(r => r.partner === p[0] && r.s <= p[1] && r.e >= p[1]).map(r => ({ id: r.id })) };
        if (/^SELECT id, created_by FROM pending_orders/.test(q)) return { rows: st.orders.filter(o => o.id === Number(p[0])) };
        if (/^UPDATE pricing SET items = \$2 WHERE id = \$1/.test(q)) { st.writes++; const r = st.pricing.find(x => x.id === p[0]); r.items = JSON.parse(p[1]); return { rows: [] }; }
        if (/^INSERT INTO pricing/.test(q)) { st.writes++; const r = { id: ++st.seq, s: p[0], e: p[1], partner: p[2], items: JSON.parse(p[3]) }; st.pricing.push(r); return { rows: [{ id: r.id }] }; }
        if (/^INSERT INTO bot_products/.test(q)) { if (st.bots.some(b => b.name === p[0])) return { rows: [] }; const b = { id: ++st.seq, name: p[0], status: '준비중', price: '', updated_by: p[1], deleted_at: null }; st.bots.push(b); return { rows: [b] }; }
        if (/^INSERT INTO audit_logs/.test(q)) { const a = { id: ++st.seq, action: (q.match(/VALUES \('([a-z_]+)'/) || [])[1], target_id: p[0], changes: JSON.parse(p[1]) }; st.audit.push(a); return { rows: [{ id: a.id }] }; }
        if (/^SELECT id, target_id, changes FROM audit_logs WHERE action = 'pricing_add'/.test(q)) return { rows: st.audit.filter(a => a.action === 'pricing_add' && Number(a.changes.order_id) === p[0]).slice(-1) };
        if (/^SELECT id, items FROM pricing WHERE id = \$1 FOR UPDATE/.test(q)) return { rows: st.pricing.filter(r => r.id === p[0]).map(r => ({ id: r.id, items: clone(r.items) })) };
        if (/^UPDATE audit_logs SET changes = changes \|\| \$2::jsonb/.test(q)) { const a = st.audit.find(x => x.id === p[0]); Object.assign(a.changes, JSON.parse(p[1])); return { rows: [] }; }
        throw new Error('가짜 DB 가 모르는 SQL: ' + q.slice(0, 90));
    } };
    return db;
}
const NEW5 = '홍귤 산하홍 / 상품 및 과수: 못난이 - 5kg(랜덤과)', NEW10 = '홍귤 산하홍 / 상품 및 과수: 못난이 - 10kg(랜덤과)';
const T15 = Date.parse('2026-12-02T15:00:00+09:00'), T0830 = Date.parse('2026-12-02T08:30:00+09:00');
const deps = (db, now) => ({ pool: db, now: () => now || T15, handover: async (pool, id, item) => { db.st.ho = item; return { ref: 'h1' }; } });

(async () => {
    console.log('① 계획 = 쓰기 0 · 카드');
    {
        const db = fakeDb(), o = { partner: '대성(시온)', add: [`${NEW5}=11000=귤 박스 5kg`, `${NEW10}=21000=귤 박스 10kg`] };
        const P = await PA.makePlan(db, '2026-12-02', o);
        ok(P.ok && P.plan.mode === 'update' && P.plan.target_id === 124 && P.after.length === 3 && db.st.writes === 0 && /30줄|1줄 → 3줄/.test(P.card) && /준비중/.test(P.card), '그 주 표에 2줄 더할 계획 · 쓰기 0', [P.stops, P.card]);
        const P2 = await PA.makePlan(db, '2026-12-02', o);
        ok(P2.check === P.check && P.check.length === 10, '같은 인자 = 같은 check');
        const pe = PA.parseAdds([`${NEW5}=11,000원=귤 박스 5kg`]);
        ok(pe.adds[0].price === 11000 && !pe.errs.length, '단가 「11,000원」 꼴 = 11000');
    }
    console.log('② apply = 표에 더함 · 판매현황 준비중 · 기록 · 인수인계');
    {
        const db = fakeDb(), o = { partner: '대성(시온)', add: [`${NEW5}=11000=귤 박스 5kg`, `홍귤 산하홍 / 상품 및 과수: 로얄과 - 3kg(가정용 2S~M)=9000=귤 박스 3kg`] };
        const P = await PA.makePlan(db, '2026-12-02', o);
        const r = await PA.apply(deps(db), '2026-12-02', 501, { ...o, check: P.check });
        const t = db.st.pricing.find(x => x.id === 124);
        ok(r.ok && t.items.length === 3 && t.items[1].name === NEW5 && t.items[1].price === 11000 && t.items[1].boxType === '귤 박스 5kg' && t.items[0].price === 15000, '표 #124 = 있던 줄 그대로 + 2줄(단가·박스 그대로)', [r, t.items]);
        ok(r.bot_new.length === 2 && db.st.bots.filter(b => b.status === '준비중').length === 2 && db.st.bots.find(b => b.id === 1).status === '판매중', '판매현황 = 새 이름만 준비중 · 있던 줄(판매중) 그대로', db.st.bots);
        const rec = db.st.audit.find(a => a.action === 'pricing_add');
        ok(rec && rec.changes.order_id === 501 && rec.changes.before.length === 1 && rec.changes.after.length === 3 && db.st.audit.filter(a => a.action === 'auto_add').length === 2 && db.st.ho && /revert 501/.test(db.st.ho.revert), '기록 pricing_add(전/후) · auto_add 2 · 인수인계 되돌리기 명령', [rec && rec.changes.mode, db.st.ho]);
        // ⑤ revert
        const rv = await PA.revert(deps(db), 501);
        ok(rv.ok && t.items.length === 1 && t.items[0].price === 15000 && db.st.bots.length === 4, 'revert = 더한 줄만 뺌 · 판매현황 줄은 그대로', [rv, t.items]);
        const rv2 = await PA.revert(deps(db), 501);
        ok(!rv2.ok && /이미 되돌렸어요/.test(rv2.stops[0]), '두 번 revert = 멈춤');
    }
    console.log('③ 앞주 복사 새 표(--copy)');
    {
        const db = fakeDb(), o = { partner: '대성(시온)', add: [`${NEW5}=11000=귤 박스 5kg`], copy: true };
        const P = await PA.makePlan(db, '2026-12-09', o);
        ok(P.ok && P.plan.mode === 'create' && P.plan.src_id === 124 && P.plan.week.start === '2026-12-07' && P.plan.week.end === '2026-12-13' && P.after.length === 2, '12/9 = 새 표 12/7(월)~12/13(일) · 앞주 #124 복사 + 1줄', P.plan);
        const r = await PA.apply(deps(db), '2026-12-09', 501, { ...o, check: P.check });
        const nt = db.st.pricing.find(x => x.id === r.pricing_id);
        ok(r.ok && r.mode === 'create' && nt && nt.s === '2026-12-07' && nt.e === '2026-12-13' && nt.partner === '대성(시온)' && nt.items.length === 2 && db.st.pricing.find(x => x.id === 124).items.length === 1, '새 표 만듦 · 앞주 표 무변경', [r, nt]);
        const rv = await PA.revert(deps(db), 501);
        ok(rv.ok && nt.items.length === 1 && db.st.pricing.some(x => x.id === nt.id) && /총괄에게/.test(rv.note), 'revert = 더한 줄만 · 새 표 자체는 안 지움(총괄에게)', rv);
        const P3 = await PA.makePlan(db, '2026-12-09', { partner: '대성(시온)', add: [`${NEW10}=21000=귤 박스 10kg`], copy: true });
        ok(P3.plan.mode === 'update' && P3.warns.some(w => /복사는 안 하고/.test(w)), '이미 그 주 표가 있으면 --copy 여도 그 표에 더함(경고)', P3.warns);
    }
    console.log('④ 멈춤');
    {
        const db = fakeDb();
        const s = async (o, d, re, name) => { const P = await PA.makePlan(db, d || '2026-12-02', o); ok(!P.ok && P.stops.some(x => re.test(x)) && db.st.writes === 0, name, P.stops); };
        await s({ partner: '대성(시온)', add: ['홍귤 산하홍 / 상품 및 과수: 로얄과 - 5kg(가정용 2S~M)=16000=귤 박스 5kg'] }, null, /이미 그 표에 있어요/, '이미 있는 줄(단가 바꾸기) = 멈춤');
        await s({ partner: '대성(시온)', add: ['하우스감귤 가정용 - 3kg=9000=귤 박스 3kg'] }, null, /다른 거래처 표/, '같은 주 다른 거래처 표에 같은 이름 = 멈춤');
        await s({ partner: '대성(시온)', add: [`${NEW5}=11000=귤박스 5kg`] }, null, /박스/, '박스 값이 화면 값과 다름 = 멈춤');
        await s({ partner: '대성(시온)', add: [`${NEW5}=0=귤 박스 5kg`] }, null, /1원 이상/, '단가 0 = 멈춤');
        await s({ partner: '대성(시온)', add: [`${NEW5}=11000`] }, null, /꼴/, '박스 빠짐 = 멈춤');
        await s({ partner: '없는거래처', add: [`${NEW5}=11000=귤 박스 5kg`] }, null, /표가 없어요/, '그 거래처 표 없음(--copy 없이) = 멈춤');
        await s({ partner: '없는거래처', add: [`${NEW5}=11000=귤 박스 5kg`], copy: true }, '2026-12-09', /앞주 표가 없어요/, '복사할 앞주 표 없음 = 멈춤');
        let e = null; try { await PA.makePlan(db, '12/2', { partner: '대성(시온)', add: [] }); } catch (x) { e = x.message; } ok(/YYYY-MM-DD/.test(e || ''), '날짜 꼴 = 멈춤', e);
        const o = { partner: '대성(시온)', add: [`${NEW5}=11000=귤 박스 5kg`] }, P = await PA.makePlan(db, '2026-12-02', o);
        const r1 = await PA.apply(deps(db), '2026-12-02', 501, { ...o, check: 'abcdef1234' });
        ok(!r1.ok && /check 다름/.test(r1.stops[0]) && db.st.writes === 0, 'check 다름 = 안 씀', r1);
        const r2 = await PA.apply(deps(db, T0830), '2026-12-02', 501, { ...o, check: P.check });
        ok(!r2.ok && /08:00~09:00/.test(r2.why) && db.st.writes === 0, '08:30 = 안 씀(직원 발주 시간)', r2);
        db.st.pricing.find(x => x.id === 124).items.push({ name: '사람이 화면에서 더한 줄', price: 1, boxType: '해당없음' });
        const r3 = await PA.apply(deps(db), '2026-12-02', 501, { ...o, check: P.check });
        ok(!r3.ok && /check 다름/.test(r3.stops[0]), '계획 뒤 화면에서 표가 바뀜 = 안 씀', r3);
        let e2 = null; try { await PA.apply(deps(db), '2026-12-02', 999, { ...o, check: P.check }); } catch (x) { e2 = x.message; } ok(/없는 지시/.test(e2 || ''), '없는 지시 = 멈춤', e2);
        // revert: 그 뒤 바뀜
        const db2 = fakeDb(), o2 = { partner: '대성(시온)', add: [`${NEW5}=11000=귤 박스 5kg`] }, P2 = await PA.makePlan(db2, '2026-12-02', o2);
        await PA.apply(deps(db2), '2026-12-02', 501, { ...o2, check: P2.check });
        db2.st.pricing.find(x => x.id === 124).items[0].price = 15500;
        const rv = await PA.revert(deps(db2), 501);
        ok(!rv.ok && /또 바뀌었어요/.test(rv.stops[0]) && db2.st.pricing.find(x => x.id === 124).items.length === 2, 'revert: 그 뒤 표가 바뀜 = 멈춤(덮지 않음)', rv);
        const rv3 = await PA.revert(deps(db2, T0830), 501);
        ok(!rv3.ok && /08:00~09:00/.test(rv3.why), 'revert 도 08:30 = 멈춤');
        const rv4 = await PA.revert(deps(db2), 777);
        ok(!rv4.ok && /기록이 없어요/.test(rv4.stops[0]), '기록 없는 지시 revert = 멈춤');
    }
    console.log(`\n결과 ${pass}/${pass + fail}`);
    process.exit(fail ? 1 : 0);
})().catch(e => { console.error('검증 중단:', e); process.exit(1); });
