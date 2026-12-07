// #1383 「안성 = 체크 + [확인](기본 꺼짐)」 서버·창구 쪽 — 실제 invoice-auto.js 라우트를 가짜 app + pglite 에 달아 실행(실DB·네트워크 없음)
//   ① 예정 저장: on 일 때만 plan + 켜짐 표식 · on 이 아니면(체크 풀고 확인 · 옛 화면 요청) 예정 지움 ② 읽기: 켠 날만 plan·planOn ③ 이월·실적(items·keys) 무접촉
//   ④ 창구 중간발주 도구(qty-image splitExceptMap): 켜지 않은 거래처는 이월이 있어도 안 가름
//   실행: PGLITE_DIR=$HOME/.akkome/pglite node scripts/verify-1383-optin.js
'use strict';
const path = require('path'), fs = require('fs');
const L = require('./verify-1184-lib.js'), ROOT = path.join(__dirname, '..');
let pass = 0, fail = 0; const ok = (c, m, d) => { c ? pass++ : fail++; console.log((c ? '  ✅ ' : '  ❌ ') + m + (c || d === undefined ? '' : ' — ' + JSON.stringify(d).slice(0, 600))); };
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const HY = '효돈농협', P4 = '고당도 타이벡감귤 / 상품 및 과수: 가정용 - 4kg(로얄과 2S~M)', P8 = '고당도 타이벡감귤 / 상품 및 과수: 가정용 - 8kg(중대과 L이상)';
const STAFF = { id: 3, role: 'staff', name: '직원' };

(async () => {
    process.env.MARKS_LOCAL_WRITE = '1';   // 로컬 쓰기 건너뛰기 막이를 품(여기 DB 는 pglite 가짜 = 실DB 아님)
    const db = await L.makeDb(`CREATE TABLE ship_except (ship_date DATE NOT NULL, partner TEXT NOT NULL, label TEXT, items JSONB NOT NULL DEFAULT '[]', keys JSONB NOT NULL DEFAULT '[]', plan JSONB NOT NULL DEFAULT '{}', updated_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_by TEXT, PRIMARY KEY (ship_date, partner));`);
    const pool = db.pool || db, app = L.fakeApp();
    require(path.join(ROOT, 'invoice-auto.js'))(app, { pool, authMiddleware: (q, s, n) => n(), adminOnly: (q, s, n) => n(), writeAudit: async () => {}, adminActor: () => ({ name: '직원' }), ExcelJS: null, lois: null, fetchers: {}, kstToday: () => '2026-12-08' });
    const get = async d => (await app.call('GET', '/api/agent-office/final-order/except', { user: STAFF, query: { date: d } }));
    const plan = async body => (await app.call('POST', '/api/agent-office/final-order/except-plan', { user: STAFF, body }));
    const save = async body => (await app.call('POST', '/api/agent-office/final-order/except', { user: STAFF, body }));
    const raw = async d => (await pool.query(`SELECT items, keys, plan FROM ship_except WHERE ship_date = $1::date AND partner = $2`, [d, HY])).rows[0] || null;
    const body = r => r.body || r.json || r[1] || r;

    console.log('① 예정 저장 = 켠 날만');
    { const g0 = body(await get('2026-12-09')); ok(g0.ok === true && eq(g0.plan, {}) && eq(g0.planOn, {}) && eq(g0.rows, []), '줄 없는 날 읽기 = plan·planOn 빈 값', g0);
      const r1 = body(await plan({ date: '2026-12-09', partner: HY, label: '안성', plan: { [P4]: 584, [P8]: 888 } }));
      const g1 = body(await get('2026-12-09'));
      ok(r1.ok === true && r1.on === false && eq(g1.plan, {}) && eq(g1.planOn, {}) && eq((await raw('2026-12-09')).plan, {}), 'on 없이 온 예정(칸에 수만 넣은 옛 화면 요청 = 12/7 대표 사례 584·888) = 저장 안 됨(예정 빈 값) → 최종발주 칸에 안 채워짐', [r1, g1.plan]);
      const r2 = body(await plan({ date: '2026-12-09', partner: HY, label: '안성', plan: { [P4]: 584, [P8]: 0 }, on: true })), g2 = body(await get('2026-12-09'));
      ok(r2.ok === true && r2.on === true && eq(g2.plan, { [HY]: { [P4]: 584 } }) && eq(g2.planOn, { [HY]: true }) && eq(g2.carry, {}), 'on:true = 예정 저장 + planOn(읽기 응답의 plan 에는 표식 열쇠가 안 섞임)', g2);
      const r3 = body(await plan({ date: '2026-12-09', partner: HY, label: '안성', plan: { [P4]: 0, [P8]: 0 }, on: true })), g3 = body(await get('2026-12-09'));
      ok(r3.on === true && eq(g3.plan, {}) && eq(g3.planOn, { [HY]: true }), '수 0 으로 켬(이월 잔여만 보내는 날) = planOn 만 켜짐', g3);
      const r4 = body(await plan({ date: '2026-12-09', partner: HY, label: '안성', plan: { [P4]: 0, [P8]: 0 }, on: false })), g4 = body(await get('2026-12-09'));
      ok(r4.on === false && eq(g4.plan, {}) && eq(g4.planOn, {}), '체크 풀고 [확인](on:false) = 예정·켜짐 지움', g4);
      for (const [t, b] of [['on 이 글자 "true"', { on: 'true' }], ['on 이 1', { on: 1 }]]) { await plan(Object.assign({ date: '2026-12-09', partner: HY, label: '안성', plan: { [P4]: 5 } }, b)); ok(eq(body(await get('2026-12-09')).planOn, {}), t + ' = 켜지지 않음(불리언 true 만)'); }
      const bad = await plan({ date: '2026-12-09', partner: HY, label: '안성', plan: { [P4]: -1 }, on: true }); ok((bad.code || bad.status) === 400, '틀린 수 = 400(종전)', bad.code || bad.status); }

    console.log('② 이월·실적 무접촉');
    { await save({ date: '2026-12-09', partner: HY, label: '안성', items: [{ name: P4, add: 1100, carry: 0, want: 1100, got: 300, over: 0 }], keys: ['naver:1'] });
      const before = await raw('2026-12-09');
      await plan({ date: '2026-12-09', partner: HY, label: '안성', plan: { [P4]: 50 }, on: true }); const mid = await raw('2026-12-09');
      await plan({ date: '2026-12-09', partner: HY, label: '안성', plan: {}, on: false }); const after = await raw('2026-12-09');
      ok(eq(before.items, mid.items) && eq(before.keys, mid.keys) && eq(before.items, after.items) && eq(before.keys, after.keys) && mid.plan._on === 1 && mid.plan[P4] === 50 && Object.keys(mid.plan).length === 2 && eq(after.plan, {}), '예정을 켜고 꺼도 그날 올린 수·나간 박스·주문 열쇠는 그대로', [mid.plan, after.plan]);
      const g = body(await get('2026-12-10')); ok(eq(g.carry, { [HY]: { [P4]: 800 } }) && eq(g.planOn, {}), '다음 발송일 이월 = 800(예정과 무관) · 그날은 꺼짐', g.carry);
      await plan({ date: '2026-12-10', partner: HY, label: '안성', plan: { [P4]: 999 }, on: true });
      ok(eq(body(await get('2026-12-11')).carry, { [HY]: { [P4]: 800 } }), '예정만 켠 날은 이월에 0(재고가 불어나지 않음)');
      await save({ date: '2026-12-10', partner: HY, label: '안성', items: [{ name: P4, add: 0, carry: 800, want: 800, got: 0, over: 0, off: true }], keys: [] });
      ok(eq(body(await get('2026-12-11')).carry, { [HY]: { [P4]: 800 } }) && (p => p._on === 1 && p[P4] === 999)((await raw('2026-12-10')).plan), '끄고 다시 만든 날의 0 줄(올린 수 0·나감 0) = 이월 그대로 800 · 예정 칸은 실적 저장이 안 건드림'); }

    console.log('③ 창구 중간발주 도구 = 켠 거래처만 가름');
    { const QI = require(path.join(ROOT, 'scripts/desk/qty-image.js')), core = require(path.join(ROOT, 'public/final-order-core.js'));
      const BYS = { [HY]: new Set([P4, P8]) }, pOf = n => (BYS[HY].has(n) ? HY : null), mapOf = () => new Map([[P4, 10], [P8, 4]]);
      const ctx = on => ({ FC: core, cfg: { [HY]: { label: '안성', names: [P4, P8] } }, date: '2026-12-09', sizeOk: false, on, want: { [HY]: { [P4]: { add: 5, carry: 1, saved: false }, [P8]: { add: 0, carry: 400, saved: false } } } });
      const m0 = mapOf(), o0 = QI.splitExceptMap(m0, ctx({ [HY]: false }), pOf, BYS);
      ok(eq([...m0], [...mapOf()]) && o0.list.length === 0 && o0.lines.length === 0, '꺼진 날 = 이월 400·예정 5 가 있어도 표 그대로(안성 표 없음)', [...m0]);
      const m1 = mapOf(), o1 = QI.splitExceptMap(m1, ctx({ [HY]: true }), pOf, BYS);
      ok(o1.list.length === 1 && o1.list[0].title === HY + ' 안성' && m1.get(P4) === 4 && m1.get(P8) === 0 && o1.list[0].map.get(P4) === 6 && o1.list[0].map.get(P8) === 4, '켠 날 = 종전처럼 가름(4kg 6 · 8kg 4)', [[...m1], [...o1.list[0].map]]);
      const m2 = mapOf(), o2 = QI.splitExceptMap(m2, Object.assign(ctx(), { on: undefined }), pOf, BYS);
      ok(o2.list.length === 1, 'on 칸이 없는 재료(옛 꼴) = 종전 동작(가름)');
      const q = L.norm(fs.readFileSync(path.join(ROOT, 'scripts/desk/qty-image.js'), 'utf8'));
      ok(/on\[p\] = Number\(plan\._on\) === 1 \|\| items\.some\(/.test(q) && /add = saved > 0 \? saved : \(on\[p\] \? /.test(q) && /return \{ FC, cfg, date: next, want, sizeOk, on \};/.test(q), '재료 읽기 = 켜짐 판정(예정 표식 또는 그날 이미 안성으로 만든 줄) · 꺼진 날은 예정 수를 안 씀'); }

    console.log('④ 화면 코드 줄');
    { const fo = L.norm(fs.readFileSync(path.join(ROOT, 'public/final-order.js'), 'utf8')), ad = L.norm(fs.readFileSync(path.join(ROOT, 'public/ao-desk.js'), 'utf8'));
      ok(!/exOff|data-ex-off|안 보냄」을 체크/.test(fo) && /off: !\(st\.exOn \|\| \{\}\)\[p\]/.test(fo) && /const add = \(st\.exOn \|\| \{\}\)\[p\] \? exNum\(/.test(fo) && /const ps = Object\.keys\(cfg\)\.filter\(p => \(st\.exOn \|\| \{\}\)\[p\]\); if \(!ps\.length\) return;/.test(fo), '최종발주 = 「안 보냄」 체크 없음 · 꺼짐이 기본(가름·올린 수·이월 다시 읽기 모두 켠 거래처만)');
      ok(!/qtyExSavePlan/.test(ad) && /if \(x\.on\[p\] && \(x\.cfg\[p\]\.names/.test(ad) && /const ex = x\.on\[p\] \? C\.exceptOf\(/.test(ad) && /plan, on \}\); if \(!r \|\| !r\.ok\) throw new Error\('save'\);/.test(ad) && !/el\.onchange = async/.test(ad), '중간발주 = 칸 입력만으로는 저장·가름 없음(저장 길은 [확인] 하나 · 가름은 켠 거래처만)'); }
    console.log(`\n결과 ${pass}/${pass + fail}`); process.exit(fail ? 1 : 0);
})().catch(e => { console.error('ERR', e && e.stack || e); process.exit(1); });
