// #883 검증 — 메모 칸 과수 줄 「번호 13과로」(최종발주 core.gwaLines · 메모함 서버 ruleLine/checkLine) · 실DB·실AI·네트워크 0
//   실행: PGLITE_DIR=<@electric-sql/pglite 가 깔린 폴더> node scripts/verify-883-gwa.js
//   ① core gwaLines(받는 꼴·못 읽는 꼴·안 읽는 꼴·사이즈 줄 뒤) ② 메모함 ruleLine·checkRow ③ API(pglite) 미리보기 = 규칙 줄 · AI 0 · 저장 · for-ship 메모 칸 글 그대로
//   최종발주 화면 쪽(만감류만 꼬리 · 카드 · 파일 · 자동 송장 짝)은 실렌더 시험(스크래치 ui883.js) · 무회귀는 508-ui A·B 와 과수 줄 없을 때 결과 파일 바이트 비교
'use strict';
const path = require('path'), http = require('http');
const ROOT = path.join(__dirname, '..');
let pass = 0, failN = 0;
const ok = (c, name, extra) => { if (c) { pass++; console.log('  ✅', name); } else { failN++; console.log('  ❌', name, extra !== undefined ? JSON.stringify(extra).slice(0, 600) : ''); } };
const core = require(path.join(ROOT, 'public', 'final-order-core.js'));
const OM = require(path.join(ROOT, 'order-memo.js'));
(async () => {
    console.log('① core gwaLines');
    const G = t => core.gwaLines(t);
    const one = t => { const g = G(t); return g.gwas[0] || null; };
    ok(['010-1234-5678 13과로', '010-1234-5678 13과로!', '010-1234-5678 13과', '010-1234-5678 13과!', '010-1234-5678 과수 13', '010-1234-5678 과수13', '010-1234-5678 13과로 네이버', '010-1234-5678 13과로 부탁드려요'].every(t => { const g = G(t); return g.gwas.length === 1 && g.gwas[0].tail === '13과로!' && g.text === ''; }), '받는 꼴 8가지 = 「13과로!」 · 줄은 빈 줄(판매처·부탁 말만 남음)');
    const p2 = one('010-1234-5678 13과로 1건 15과로 2건');
    ok(p2 && JSON.stringify(p2.parts) === JSON.stringify([{ size: '13과로!', n: 1 }, { size: '15과로!', n: 2 }]) && JSON.stringify(core.boxTails(p2.parts, 3, x => x)) === JSON.stringify({ ok: true, boxes: [{ tail: '13과로!', qty: 1 }, { tail: '15과로!', qty: 2 }] }), '박스마다 = parts → boxTails 그대로(13과로! 1 · 15과로! 2)', p2);
    ok(one('010-1234-5678 15과로 2건').expect === 2, '「15과로 2건」 = 건수 2(사이즈 줄과 같게)');
    const b1 = G('010-1234-5678 13과로 15과로'), b2 = G('010-1234-5678 99과로');
    ok(!b1.gwas.length && b1.bad.length === 1 && b1.text === '010-1234-5678 13과로 15과로' && !b2.gwas.length && /1~40/.test(b2.bad[0].why), '못 읽는 꼴(건수 없는 박스별 · 41 이상) = bad · 줄 그대로', [b1, b2]);
    ok(['010-1234-5678 13과로 문앞', '010-1234-5678 13과 이상 큰걸로', '그냥 13과로 글', '010-1234-5678 S사이즈로'].every(t => { const g = G(t); return !g.gwas.length && !g.bad.length && g.text === t; }), '안 읽는 꼴(다른 한글 낱말 · 번호 없음 · 과수 아님) = 줄 그대로(오매칭 막기)');
    const d = G('010-1234-5678 13과로 10/30 발송');
    ok(d.gwas.length === 1 && d.text === '010-1234-5678 10/30 발송', '날짜 말은 남겨 v2 가 읽음(「번호 10/30 발송」)', d);
    const t = G('10/30\t010-1234-5678\t13과로\t네이버');
    ok(t.gwas.length === 1 && t.text === '10/30\t010-1234-5678\t\t네이버', '탭 줄 = 비고 칸만 비움(사이즈 줄과 같게)', t);
    const both = core.sizeLines('010-1234-5678 S사이즈로 13과로'), g2 = G(both.text);
    ok(both.sizes.length === 1 && g2.gwas.length === 1 && g2.text === '', '한 줄에 사이즈+과수 = 사이즈 줄이 먼저 떼고 과수 줄이 나머지를 읽음', [both, g2]);
    const none = '010-1234-5678 S사이즈로 네이버\n010-2222-3333 보내는이 홍길동\n10/30\t010-4444-5555\t입력o삭제x\t네이버\n010-6666-7777 오늘 발송';
    ok(G(none).text === none && !G(none).gwas.length, '과수 줄 없는 메모 칸 = 글 바이트 그대로');

    console.log('①-b #1336 과수 범위 · 머리글 L칸 · 꼬리 떼기');
    const TEL = '010-1234-5678 ', good = ['16~18과로', '16-18과로', '16~18과로!', '과수 16~18', '16 ~ 18과로', '과수16-18', '16~18과로 네이버', '과수 16 - 18', '16～18과로', '16~18과로!!', '과수 16 - 18과로', '과수 16-18과로'];
    good.forEach(x => { const g = G(TEL + x); ok(g.gwas.length === 1 && g.gwas[0].tail === '16~18과로!' && g.text === '' && g.gwas[0].raw === TEL + x, `읽힘 「${x}」`, g); });
    ['16~18과 이상', '16~18', '16-18 발송', '16~18과로 문앞', '16~18일 발송', '2.5kg 16~18'].forEach(x => { const g = G(TEL + x); ok(!g.gwas.length && !g.bad.length && g.text === TEL + x, `안 읽힘 「${x}」 = 글 그대로`, g); });
    ['18~16과로', '16~16과로', '30~41과로', '0~5과로', '2~13과로', '18-16과로', '과수 2-13'].forEach(x => { const g = G(TEL + x); ok(!g.gwas.length && g.bad.length === 1 && g.text === TEL + x, `확인(bad) 「${x}」`, g); });
    { const old = t => core.gwaLines(t); const a = old(TEL + '1 -13과로'), b = old(TEL + '2 - 13과로'), d = old(TEL + '2-13과로'), e2 = old(TEL + '16-18과로 2건');
      ok(a.gwas.length === 1 && a.gwas[0].tail === '13과로!' && a.text === TEL + '1' && b.gwas.length === 1 && b.gwas[0].tail === '13과로!' && b.text === TEL + '2 -' && !d.gwas.length && !d.bad.length && d.text === TEL + '2-13과로' && e2.gwas[0].tail === '16~18과로!' && e2.gwas[0].expect === 2, '수량 + 하이픈 = 종전 그대로(13과로! · 13과로! · 안 읽음)', [a, b, d, e2]); }
    const rp = one(TEL + '16~18과로 2건 13과로 1건');
    ok(rp && JSON.stringify(rp.parts) === JSON.stringify([{ size: '16~18과로!', n: 2 }, { size: '13과로!', n: 1 }]), '박스별 범위', rp);
    const rs = one(TEL + '16~18과로 1건 16-18과로 1건'); ok(rs && !rs.parts && rs.tail === '16~18과로!' && rs.n === 16 && rs.expect === 2, '같은 범위 두 번 = 하나로 합침', rs);
    const rd = G(TEL + '16~18과로 12/5 발송'); ok(rd.gwas.length === 1 && rd.text === TEL + '12/5 발송', '날짜 말은 남김', rd);
    const rt = G('12/5\t010-1234-5678\t16~18과로\t네이버'); ok(rt.gwas.length === 1 && rt.text === '12/5\t010-1234-5678\t\t네이버', '탭 줄', rt);
    const H = core.HEADERS, NM = '과즙팡팡 황금향 / 상품 및 과수: 황금향 선물용 - 5kg(중대과 13~25과)', row = ['가나다', '010-1111-2222', '출고지', '라마바', NM + ' 16~18과로!!', '1', '010-3333-4444', '', '배송지', '', '010-1111-2222', 'L값', ''];
    const hd = l => H.map((h, i) => i === 11 ? l : h), P = h => core.parseCash([h, row]);
    ok(P(hd('주문경로')).ok && P(hd('주문경로')).rows[0].cells[11] === '', 'L 머리글 다른 글 + M 변경주소 = 받음 · L 값 빈 칸');
    ok(P(H).ok && P(H).rows[0].cells[11] === 'L값', 'L 박스타입 = 종전 그대로');
    ok(!P(hd('주문경로').slice(0, 12)).ok && !P(hd('주문경로').map((h, i) => i === 12 ? '딴글' : h)).ok && !P(hd('주문경로').map((h, i) => i === 4 ? '딴글' : h)).ok, 'M 없음·M 다름·A~K 다름 = 종전대로 거절');
    const has = n => n === NM; ok(['16~18과로!', '16-18과로!', '16~18과로!!', '13과로!', '16 ~ 18과로!'].every(x => core.stripTail(NM + ' ' + x, has) === NM && OM.itemKeyOf(NM + ' ' + x) === OM.itemKeyOf(NM)), '꼬리 떼기 = 품목 이름 그대로(stripTail · itemKeyOf)');
    const ck = OM.checkCash({ cells: row.slice() }, '2026-10-27', new Set([NM]), '출고지'); ok(!ck.check_why.some(w => /단가표/.test(w)) && ck.cells[4] === NM + ' 16~18과로!!', '현금 줄 검사 = 「단가표 이름과 달라요」 없음 · 옵션 글 그대로', ck.check_why);
    {   // 화면 코드를 떼어 실행(파일 올리기 optMatch · 칸 값 · 다시 열 때 값)
        const src = require('fs').readFileSync(path.join(ROOT, 'public', 'ao-ordermemo.js'), 'utf8'), cut = (a, b) => { const i = src.indexOf(a), j = src.indexOf(b, i); if (i < 0 || j < 0) throw new Error('못 찾음 ' + a); return src.slice(i, j); };
        const code = cut('    const OPT_TAIL =', '    function gwaBadIn') + cut('    const optBase =', '    function tailHtml') + cut('    function optMatch', '    function fileRows') + cut('    const boxTail0 =', '    const boxKindOf');
        const ui = new Function('OM', 'window', code + '; return { gwaDraft, gwaBad, gwaV, gwaVal, gwaShow, optMatch, optTail, optBase, boxTail0, tailFromNote };')({ catalog: [NM] }, { FinalOrderCore: core });
        ok(['16~18과로!', '16-18과로!', '16~18과로!!', '13과로!'].every(x => ui.optMatch(NM + ' ' + x) === NM + ' ' + x), '메모함 파일 올리기 = 꼬리 그대로 남음');
        ok(ui.optMatch(NM.replace(/ /g, '  ') + ' 16~18과로!') === NM + ' 16~18과로!', '띄어쓰기만 다른 이름 = 단가표 이름 + 꼬리');
        ok(ui.gwaVal('16~18') === '16~18' && ui.gwaVal('16-18') === '16~18' && ui.gwaVal('13과') === '13' && ['16~', '18~16', '16~41', '0', '~'].every(x => ui.gwaVal(x) === '') && ui.gwaVal('50', 40) === '' && ui.gwaVal('50') === '50' && ui.gwaVal('2~13') === '' && ui.gwaVal('16 ~ 18') === '16~18', '칸 값 판정');
        { const x = {}, at = new Set(), el = { setAttribute: k => at.add(k), removeAttribute: k => at.delete(k) }; ui.gwaDraft(x, el, '16~', ''); const held = x._gwaDraft === '16~' && at.has('data-gwabad') && ui.gwaV(x, '') === '16~' && ui.gwaBad(x) === ' data-gwabad'; ui.gwaDraft(x, el, '16~18', '16~18'); ok(held && x._gwaDraft === undefined && !at.size && ui.gwaBad({ t: '41~45과로!' }) === '' && ui.gwaV(x, '9') === '9', '못 읽는 글 = 들고 있다가 막음 · 고치면 풀림 · 안 건드린 옛 값은 안 막음'); }
        { const os = require('fs').readFileSync(path.join(ROOT, 'order-memo.js'), 'utf8'), i = os.indexOf("if (it.type === 'gwa') { const z ="), dn = new Function('it', 'v', os.slice(i, os.indexOf('\n', i)) + '; return "?";'), D = v => dn({ type: 'gwa' }, v);
          ok(D('16~18') === '16~18과로!' && D('16-18과') === '16~18과로!' && D('13') === '13과로!' && D('130') === '13과로!' && D('16~') === '16과로!' && D('16-') === '16과로!' && D('16~180') === '16과로!' && D('16~스무') === '16과로!' && D('18~16') === '' && D('2~13') === '', '창구 값(종전 결과 유지)', ['16~', '16~180', '130'].map(D)); }
        ok(ui.gwaShow('16~18과로!!') === '16~18' && ui.gwaShow('13과로!') === '13' && ui.boxTail0('16~18과로') === '16~18과로!' && ui.boxTail0('13과로') === '13과로!' && ui.boxTail0('18~16과로') === '', '다시 열 때 값');
        const tf = note => { const r = { kind: 'cash', cells: ['', '', '', '', NM, '1', '', '', '', note] }; ui.tailFromNote(r); return [ui.optTail(r.cells[4]), r.cells[9]]; };
        ok(JSON.stringify([tf('16~18과로 부탁'), tf('15과로'), tf('18~16과로')]) === JSON.stringify([['16~18과로!', '부탁'], ['15과로!', ''], ['', '18~16과로']]), '손님 글에서 미리 고름', [tf('16~18과로 부탁'), tf('15과로'), tf('18~16과로')]);
        const fo = require('fs').readFileSync(path.join(ROOT, 'public', 'final-order.js'), 'utf8'), fc = (a, b) => { const i = fo.indexOf(a), j = fo.indexOf(b, i); return fo.slice(i, j); };
        const tn = new Function(fc('    const TAIL_SIZE_IN', '    const MANGAM') + fc('    const normTail =', '    const withTail') + fc('    function tailNorm', '    const tailIsSize') + '; return tailNorm;')();
        ok(tn('16-18') === '16~18과로!' && tn('16~18과로') === '16~18과로!' && tn('15') === '15과로!' && tn('2s') === '2S사이즈로!', '최종발주 꼬리 칸', [tn('16-18'), tn('15')]);
    }
    { const z = ['16~18과로', '16-18과로'].map(x => { const r = OM.ruleLine(TEL + x, '2026-10-27'); return r && OM.checkRow(Object.assign({}, r), { today: '2026-10-27', catalog: new Set() }); }); ok(z.every(r => r && r.sure && r.src === 'rule' && !r.ship_date), '메모함 규칙 줄 = 확인 없음 · 날짜로 안 읽음', z);
      const w = OM.ruleLine(TEL + '18~16과로', '2026-10-27'); ok(w && !OM.checkRow(Object.assign({}, w), { today: '2026-10-27', catalog: new Set() }).sure, '거꾸로 범위 = 확인', w); }

    console.log('② 메모함 ruleLine · checkRow');
    const ctx = { today: '2026-10-27', catalog: new Set() };
    const rl = t => { const r = OM.ruleLine(t, ctx.today); return r && OM.checkRow(Object.assign({}, r), ctx); };
    const r1 = rl('010-1234-5678 13과로');
    ok(r1 && r1.kind === 'line' && r1.sure && r1.src === 'rule' && r1.line === '010-1234-5678 13과로' && r1.key === '010-1234-5678', '「번호 13과로」 = 규칙 줄 ✅(확인 없음) · 원문 그대로', r1);
    const r2 = rl('010-1234-5678 13과로 네이버');
    ok(r2 && r2.sure && r2.plat === '네이버' && r2.line === '010-1234-5678 13과로 네이버', '판매처 붙은 꼴도 ✅', r2);
    const r3 = rl('10/30\t010-1234-5678\t13과로\t네이버');
    ok(r3 && r3.sure && r3.ship_date === '2026-10-30' && r3.src === 'rule' && r3.line === '10/30\t010-1234-5678\t13과로\t네이버', '탭·날짜 줄 = 날짜 10/30 · 원문 그대로', r3);
    const r4 = rl('010-1234-5678 13과로 15과로'), r5 = rl('010-1234-5678 99과로');
    ok(r4 && !r4.sure && /건수를 같이/.test(r4.check_why.join()) && r5 && !r5.sure && /1~40/.test(r5.check_why.join()), '못 읽는 과수 줄 = 🟠 확인(이유 그대로)', [r4.check_why, r5.check_why]);
    ok(OM.ruleLine('010-1234-5678 13과로 문앞', ctx.today) === null, '다른 낱말 섞인 과수 줄 = AI 몫(null · 종전)');
    const ed = OM.checkRow({ kind: 'line', key: '010-1234-5678', note: '13과로 15과로', plat: '', src: 'edit', _bad: [] }, ctx);
    ok(!ed.sure && /건수를 같이/.test(ed.check_why.join()), '사람이 고친 줄도 checkLine 이 과수 bad 를 「확인」');
    ok(['010-1234-5678 S사이즈로', '010-1111-2222 보내는이 홍길동', '010-2222-3333 30일 발송'].every(x => JSON.stringify(OM.ruleLine(x, ctx.today)) === JSON.stringify(OM.ruleLine(x, ctx.today)) && OM.ruleLine(x, ctx.today) && OM.ruleLine(x, ctx.today).src === 'rule'), '사이즈·보내는이·날짜 줄 = 종전대로 규칙 줄');

    console.log('③ API(pglite) 미리보기 · 저장 · for-ship');
    const PGL = process.env.PGLITE_DIR;
    if (!PGL) { console.log('  (PGLITE_DIR 없음 — ③ 건너뜀)'); }
    else {
        const { PGlite } = require(path.join(PGL, 'node_modules', '@electric-sql', 'pglite'));
        const express = require(path.join(ROOT, 'node_modules', 'express'));
        const arr = v => '{' + v.map(x => x == null ? 'NULL' : '"' + String(x).replace(/["\\]/g, '\\$&') + '"').join(',') + '}';
        const db = new PGlite();
        const conv = v => Array.isArray(v) ? arr(v) : (v && typeof v === 'object' && !(v instanceof Date)) ? JSON.stringify(v) : v;
        const q = async (sql, p = []) => { const r = await db.query(sql, p.map(conv)); return { rows: r.rows, rowCount: r.affectedRows != null ? r.affectedRows : r.rows.length }; };
        const pool = { query: q, connect: async () => ({ query: q, release() {} }) };
        await db.query(`CREATE TABLE pricing (id SERIAL PRIMARY KEY, partner TEXT, start_date DATE, end_date DATE, items JSONB)`);
        await db.query(`CREATE TABLE pending_orders (id SERIAL PRIMARY KEY, content TEXT, payload JSONB, created_by TEXT, created_by_id INTEGER, status TEXT, mine_hidden BOOLEAN DEFAULT false, result JSONB, processed_at TIMESTAMPTZ, is_deleted BOOLEAN NOT NULL DEFAULT false, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
        await db.query(`CREATE TABLE sms_threads (id SERIAL PRIMARY KEY, phone_digits TEXT UNIQUE NOT NULL)`);
        for (const x of require(path.join(ROOT, 'sms', 'preorders.js')).DDL) await db.query(x);
        let aiCalls = 0;
        const app = express(); app.use(express.json());
        const auth = (req, res, next) => { req.user = { id: 990883, name: '검증', position: '', role: 'staff' }; next(); };
        const api = OM.mount(app, { pool, authMiddleware: auth, writeAudit: async () => {}, adminActor: req => ({ id: req.user.id }), handleErr: (res, e) => res.status(e.status || 500).json({ error: e.message }),
            cfgGet: async k => (k === 'order_memo' ? { ai: { direct: true } } : null), deskAlive: async () => false, kstToday: () => '2026-10-27', noTimers: true,
            anthropic: { messages: { create: async () => { aiCalls++; return { stop_reason: 'end_turn', usage: {}, content: [{ type: 'text', text: JSON.stringify({ lines: [], cash: [], unsure: [], sms_draft: '' }) }] }; } } },
            shipCal: async () => ({ realToday: '2026-10-27', shipDays: ['2026-10-27', '2026-10-28'], suggested: '2026-10-27' }) });
        const PORT = Number(process.env.PORT883) || 3474;
        const srv = await new Promise(r => { const s = http.createServer(app).listen(PORT, () => r(s)); });
        const call = async (m, u, b) => { const r = await fetch('http://127.0.0.1:' + PORT + u, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined }); return { s: r.status, j: await r.json() }; };
        try {
            await api.ensure();
            const pv = await call('POST', '/api/order-memo/preview', { raw: '010-1234-5678 13과로\n010-2222-3333 S사이즈로 네이버' });
            ok(pv.s === 200 && pv.j.rule_count === 2 && aiCalls === 0 && pv.j.rows.every(r => r.kind === 'line' && r.sure), '미리보기 = 과수 줄·사이즈 줄 둘 다 규칙 ✅ · AI 0', pv.j);
            const sv = await call('POST', '/api/order-memo', { raw: 'x', rows: pv.j.rows });
            const fs1 = (await call('GET', '/api/order-memo/for-ship?date=2026-10-27')).j;
            ok(sv.s === 200 && fs1.memo_text === '010-1234-5678 13과로\n010-2222-3333 S사이즈로 네이버' && fs1.lines.every(l => l.state === 'nodate'), 'for-ship 메모 칸 = 적은 그대로 두 줄(최종발주가 과수·사이즈를 읽음)', fs1);
            const fo = core.gwaLines(core.sizeLines(fs1.memo_text).text);
            ok(fo.gwas.length === 1 && fo.gwas[0].tail === '13과로!' && fo.text === '\n', '그 메모 칸을 최종발주 core 가 = 과수 1 · 사이즈 1 · 남는 글 없음');
            const pv2 = await call('POST', '/api/order-memo/preview', { raw: '010-1234-5678 13과로 문앞' });
            ok(pv2.j.rule_count === 0 && aiCalls === 1, '다른 낱말 섞인 과수 줄 = 미리보기에서 AI 로(종전 길)');
        } finally { srv.close(); }
    }
    console.log(`\n결과 ${pass}/${pass + failN}`);
    process.exit(failN ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
