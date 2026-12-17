// #1403 검증 — 계산서 발행현황 「확인 전」 알약 → 통장 거래 짝 맞추기 판(public/tax-all.js·tax-all.css) · 화면만
//   서버 = 이 스크립트의 가짜 /api(실DB·실서버 0 · 자료 전부 지어냄) · 응답 꼴 = 워커3 확정 꼴(GET …/:id/bank-candidates · POST/DELETE …/:id/match)
//   폭 390·884·1280 + 390 야간 · 터치(touchscreen.tap) · Esc · 폰 뒤로가기 · 누름 44 · 가로 넘침 · 꾸민 글 이스케이프 · tax-all.js 화면 오류 0
//   실행: node scripts/verify-1403-ui.js   (포트 = PORT1403 또는 3461)
'use strict';
const path = require('path'), http = require('http');
const ROOT = path.join(__dirname, '..');
const express = require(path.join(ROOT, 'node_modules', 'express'));
const PORT = Number(process.env.PORT1403) || 3461;
let pass = 0, failN = 0;
const ok = (c, name, extra) => { if (c) { pass++; console.log('  ✅', name); } else { failN++; console.log('  ❌', name, extra !== undefined ? JSON.stringify(extra).slice(0, 600) : ''); } };

// 가짜 자료(지어낸 이름·금액)
const base = () => ([
    { id: 11, supplier: 'other', direction: 'purchase', party_key: 'b:1111111111', party_name: '시험거래처A', party_bizno: '111-11-11111', issue_date: '2026-12-03', kind: 'tax', taxation: 'NORMAL', supply_amount: 100000, vat_amount: 10000, total_amount: 110000, item_summary: '시험 품목', status: 'unpaid', confirm: null },
    { id: 12, supplier: 'other', direction: 'purchase', party_key: 'b:2222222222', party_name: '시험거래처B', party_bizno: '222-22-22222', issue_date: '2026-12-05', kind: 'tax', taxation: 'NORMAL', supply_amount: 20000, vat_amount: 2000, total_amount: 22000, item_summary: '', status: 'unpaid', confirm: { k: 'out', by: 'manual', on: '2026-12-06', reason: null, tx_n: 1 } },
    { id: 13, supplier: 'other', direction: 'purchase', party_key: 'b:3333333333', party_name: '시험거래처C', party_bizno: '333-33-33333', issue_date: '2026-12-07', kind: 'tax', taxation: 'NORMAL', supply_amount: 30000, vat_amount: 3000, total_amount: 33000, item_summary: '', status: 'unpaid', confirm: { k: 'out', by: 'bank', on: '2026-12-08' } },
    { id: 14, supplier: 'other', direction: 'purchase', party_key: 'b:4444444444', party_name: '시험거래처D', party_bizno: '444-44-44444', issue_date: '2026-12-09', kind: 'tax', taxation: 'NORMAL', supply_amount: 40000, vat_amount: 0, total_amount: 40000, item_summary: '', status: 'hold', confirm: { k: 'hold' } },
    { id: 15, supplier: 'other', direction: 'purchase', party_key: 'b:5555555555', party_name: '시험거래처E', party_bizno: '555-55-55555', issue_date: '2026-12-10', kind: 'tax', taxation: 'NORMAL', supply_amount: 50000, vat_amount: 5000, total_amount: 55000, item_summary: '', status: 'unpaid', confirm: null },
    { id: 16, supplier: 'other', direction: 'purchase', party_key: 'b:7777777777', party_name: '시험거래처G', party_bizno: '777-77-77777', issue_date: '2026-12-11', kind: 'tax', taxation: 'NORMAL', supply_amount: 30000, vat_amount: 0, total_amount: 30000, item_summary: '', status: 'unpaid', confirm: null },
    { id: 17, supplier: 'other', direction: 'purchase', party_key: 'b:7777777777', party_name: '시험거래처G', party_bizno: '777-77-77777', issue_date: '2026-12-12', kind: 'tax', taxation: 'NORMAL', supply_amount: 20000, vat_amount: 0, total_amount: 20000, item_summary: '', status: 'unpaid', confirm: null },
    { id: 18, supplier: 'other', direction: 'purchase', party_key: 'b:8888888888', party_name: '시험거래처H', party_bizno: '888-88-88888', issue_date: '2026-12-13', kind: 'tax', taxation: 'NORMAL', supply_amount: 70000, vat_amount: 0, total_amount: 70000, item_summary: '', status: 'unpaid', confirm: null },
    { id: 19, supplier: 'other', direction: 'purchase', party_key: 'b:9999999999', party_name: '시험거래처I', party_bizno: '999-99-99999', issue_date: '2026-12-14', kind: 'cash', taxation: null, supply_amount: 9091, vat_amount: 909, total_amount: 10000, item_summary: '', status: 'unpaid', approval_no: 'cr:시험1', confirm: { k: 'out', by: 'bank', on: '2026-12-14', reason: null } },
    { id: 20, supplier: 'other', direction: 'purchase', party_key: 'b:9999999999', party_name: '시험거래처I', party_bizno: '999-99-99999', issue_date: '2026-12-15', kind: 'cash', taxation: null, supply_amount: -9091, vat_amount: -909, total_amount: -10000, item_summary: '', status: 'unpaid', approval_no: 'cr:시험2', confirm: { k: 'cancel' } },
]);
const sales = () => ([
    { id: 21, supplier: 'other', direction: 'sales', party_key: 'b:6666666666', party_name: '시험상점F', party_bizno: '666-66-66666', issue_date: '2026-12-04', kind: 'free', taxation: 'TAX_FREE', supply_amount: 50000, vat_amount: 0, total_amount: 50000, item_summary: '귤', status: 'unpaid', confirm: null },
]);
let P = base(), S = sales();
const calls = [];
const CANDS = {
    11: [{ tx_id: 901, date: '2026-12-04', time: '10:12', memo: '시험 출금 다른 금액', counterparty: null, account_last4: '1234', amount: 50000, same: false, name_hit: false, day_diff: 1, used: false, used_up: false },
         { tx_id: 902, date: '2026-12-05', time: null, memo: '<img src=x data-x="1">시험거래처A', counterparty: null, account_last4: '1234', amount: 110000, same: true, name_hit: true, day_diff: 2, used: false, used_up: false },
         { tx_id: 903, date: '2026-12-06', time: '09:00', memo: '시험 출금 일부', counterparty: null, account_last4: '1234', amount: 60000, same: false, name_hit: false, day_diff: 3, used: true, used_up: true }],
    15: [], 21: [],
    16: [{ tx_id: 950, date: '2026-12-13', time: null, memo: '시험 묶음 출금', counterparty: null, account_last4: null, amount: 50000, same: false, name_hit: false, day_diff: 2, used: false, used_up: false, diff: 20000, diff_pct: 66.7, group: { tx_id: 950, kind: 'month', invoice_ids: [16, 17], sum: 50000, invoices: [{ id: 16, issue_date: '2026-12-11', total_amount: 30000 }, { id: 17, issue_date: '2026-12-12', total_amount: 20000 }] } },
         { tx_id: 951, date: '2026-12-14', time: null, memo: '시험 작은 출금', counterparty: null, account_last4: null, amount: 5000, same: false, name_hit: false, day_diff: 3, used: false, used_up: false, diff: -25000, diff_pct: -83.3 }],   /* #1456 묶음 켠 채 더 고르기용 */
    18: [{ tx_id: 960, date: '2026-12-14', time: null, memo: '시험 같은 금액', counterparty: null, account_last4: null, amount: 70000, same: true, name_hit: false, day_diff: 1, used: false, used_up: false, diff: 0, diff_pct: 0 }]
        .concat(Array.from({ length: 20 }, (_, i) => ({ tx_id: 1000 + i, date: '2026-12-15', time: null, memo: '시험 다른 출금 ' + i, counterparty: null, account_last4: null, amount: 70000 + (i + 1) * 1100, same: false, name_hit: false, day_diff: 2, used: false, used_up: false, diff: (i + 1) * 1100, diff_pct: Math.round((i + 1) * 1100 / 70000 * 1000) / 10 }))),
};
const WIDE_ONLY = { 18: [{ tx_id: 970, date: '2026-09-20', time: null, memo: '시험 넓힌 기간 거래', counterparty: null, account_last4: null, amount: 69000, same: false, name_hit: false, day_diff: -84, used: false, used_up: false, diff: -1000, diff_pct: -1.4 }] };
const GROUP = { 16: { tx_id: 950, invoice_ids: [16, 17], sum: 50000, invoices: [{ id: 16, issue_date: '2026-12-11', total_amount: 30000 }, { id: 17, issue_date: '2026-12-12', total_amount: 20000 }] } };
const MATCH = { 12: { tx_ids: [904], txs: [{ tx_id: 904, date: '2026-12-06', memo: '시험 출금 짝', amount: 22000 }], reason: null, memo: null, by_name: '대표', at: '2026-12-09T03:00:00Z' } };
function rowsOf(dir) { return dir === 'sales' ? S : P; }
function totals(rows) { return { count: rows.length, total: rows.reduce((a, r) => a + (r.status === 'hold' ? 0 : r.total_amount), 0), supply: 0, vat: 0, unconfirmed: rows.filter(r => !r.confirm && r.status !== 'hold').length }; }
function parties(rows) { const m = new Map(); for (const r of rows) { const p = m.get(r.party_key) || { key: r.party_key, name: r.party_name, bizno: r.party_bizno, count: 0, total: 0, unconfirmed: 0 }; p.count++; p.total += r.total_amount; m.set(r.party_key, p); } return [...m.values()]; }

const app = express(); app.use(express.json());
app.get('/api/auth/me', (req, res) => res.json({ id: 1, username: 'owner', name: '대표', position: '대표', color: '#4F46E5', role: 'admin', annualLeave: 0, hasSignature: false }));
app.get('/api/tax-invoices/all', (req, res) => { const rows = rowsOf(req.query.dir); res.json({ dir: req.query.dir, from: req.query.from, to: req.query.to, parties: (req.query.dir === 'sales' ? [] : ['sion', 'hyodon', 'cj'].map(k => ({ key: k, name: k, count: 0, total: 0, unconfirmed: 0, fixed: true }))).concat(parties(rows)), rows, more: false, totals: totals(rows) }); });
app.get('/api/tax-invoices/:id/bank-candidates', (req, res) => {
    const id = Number(req.params.id), r = P.concat(S).find(x => x.id === id); if (!r) return res.status(404).json({ error: '계산서 없음' });
    const q = String(req.query.q || ''), wide = req.query.wide === '1';
    calls.push(['GET', id, q, wide]);
    let list = (CANDS[id] || []).concat(wide ? (WIDE_ONLY[id] || []) : []);
    if (q) list = list.filter(c => String(c.memo).includes(q) || String(c.amount).includes(q.replace(/\D/g, '') || '\u0000'));
    res.json({ invoice: { id, direction: r.direction, party_name: r.party_name, issue_date: r.issue_date, total_amount: r.total_amount }, window: wide ? { from: '2026-09-01', to: '2027-01-31', wide: true } : { from: '2026-11-01', to: '2026-12-31', wide: false }, candidates: list, more: false, match: MATCH[id] || null, groups: GROUP[id] ? [Object.assign({ kind: 'month' }, GROUP[id])] : [] });
});
app.post('/api/tax-invoices/:id/match', (req, res) => {
    const id = Number(req.params.id), r = P.concat(S).find(x => x.id === id), b = req.body || {};
    calls.push(['POST', id, b]);
    if (id === 15 && global.FAIL15) return res.status(409).json({ error: '방향이 다른 거래예요' });
    const ids = Array.isArray(b.tx_ids) ? b.tx_ids : [];
    if (!ids.length && !b.reason) return res.status(400).json({ error: '사유가 필요해요' });
    r.confirm = ids.length ? { k: r.direction === 'sales' ? 'in' : 'out', by: 'manual', on: '2026-12-05', reason: null, tx_n: ids.length } : { k: 'man', by: 'manual', on: null, reason: b.reason, memo: b.memo || null };
    const confirms = {}; for (const o of (Array.isArray(b.invoice_ids) ? b.invoice_ids : [])) { const x = P.concat(S).find(y => y.id === o); if (x) { x.confirm = Object.assign({}, r.confirm); confirms[o] = x.confirm; } }
    MATCH[id] = { tx_ids: ids, txs: ids.map(t => ({ tx_id: t, date: '2026-12-05', memo: '시험', amount: 1 })), reason: ids.length ? null : b.reason, memo: b.memo || null, by_name: '대표', at: '2026-12-09T03:00:00Z' };
    res.json({ ok: true, confirm: r.confirm, confirms });
});
app.delete('/api/tax-invoices/:id/match', (req, res) => {
    const id = Number(req.params.id), r = P.concat(S).find(x => x.id === id);
    calls.push(['DELETE', id]); delete MATCH[id];
    r.confirm = id === 12 ? { k: 'out', by: 'bank', on: '2026-12-06' } : null;   // 손 짝 밑에 통장 자동 짝이 있던 경우 = 되돌린 뒤 서버 값
    res.json({ ok: true, removed: 1 });
});
app.use('/api', (req, res) => res.json({}));
app.use(express.static(path.join(ROOT, 'public')));

(async () => {
    const srv = http.createServer(app); await new Promise(r => srv.listen(PORT, r));
    const { chromium } = require(path.join(ROOT, 'node_modules', 'playwright'));
    const br = await chromium.launch();
    try {
        const ONLY_W = String(process.env.W1403 || '').split(',').filter(Boolean).map(Number);   /* 예 W1403=390,1280 = 그 폭(낮)만 */
        for (const [w, h, dark] of [[390, 844, false], [884, 1000, false], [1280, 900, false], [390, 844, true]].filter(([w, , dk]) => !ONLY_W.length || (ONLY_W.includes(w) && !dk))) {
            const tag = `${w}${dark ? ' 야간' : ''}`;
            P = base(); S = sales(); calls.length = 0; delete MATCH[11]; delete MATCH[15]; delete MATCH[21]; delete MATCH[16]; delete MATCH[17]; delete MATCH[18];
            MATCH[12] = { tx_ids: [904], txs: [{ tx_id: 904, date: '2026-12-06', memo: '시험 출금 짝', amount: 22000 }], reason: null, memo: null, by_name: '대표', at: '2026-12-09T03:00:00Z' };
            const ctx = await br.newContext({ viewport: { width: w, height: h }, hasTouch: true, isMobile: w < 500 });
            const pg = await ctx.newPage(), errs = [];
            pg.on('pageerror', e => errs.push(String(e && (e.stack || e.message) || e)));
            await pg.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'domcontentloaded' });
            await pg.evaluate(([d]) => { localStorage.setItem('jwt_token', 'x.y.z'); localStorage.setItem('jwt_user', JSON.stringify({ id: 1, username: 'owner', name: '대표', role: 'admin' })); localStorage.setItem('akm_last_page', 'settlement'); if (d) localStorage.setItem('akm_ao_theme', 'dark'); else localStorage.removeItem('akm_ao_theme'); }, [dark]);
            await pg.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'load' }); await pg.waitForTimeout(2500);
            await pg.evaluate(() => { switchPage('settlement'); document.querySelector('.settlement-tab[data-tab="settlement-invoice"]').click(); });
            await pg.waitForSelector('#ta-bar', { timeout: 8000 });
            await pg.evaluate(() => { const f = document.getElementById('si-from'), t = document.getElementById('si-to'); f.value = '2026-12-01'; t.value = '2026-12-31'; f.dispatchEvent(new Event('change', { bubbles: true })); });
            await pg.waitForFunction(() => window._taState && window._taState.data && !window._taState.loading && window._taState.from === '2026-12-01', null, { timeout: 8000 });
            await pg.waitForTimeout(300);
            const tap = async (sel) => { const el = await pg.$(sel); if (!el) return false; await el.scrollIntoViewIfNeeded(); const b = await el.boundingBox(); await pg.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2); await pg.waitForTimeout(300); return true; };
            const pill = id => `#ta-body tr[data-id="${id}"] .ta-cf`;
            const S0 = await pg.evaluate(() => { const g = id => { const e = document.querySelector(`#ta-body tr[data-id="${id}"] .ta-cf`); return e ? e.tagName + ':' + e.textContent : '-'; }; return { a: g(11), b: g(12), c: g(13), d: g(14), e: g(15), only: (document.querySelector('#ta-body [data-ta="only"] b') || {}).textContent }; });
            ok(S0.a === 'BUTTON:확인 전' && S0.b === 'BUTTON:출금 확인' && S0.c === 'SPAN:출금 확인' && S0.d === 'SPAN:보류' && S0.e === 'BUTTON:확인 전' && S0.only === '5',
                `${tag} 알약 = 확인 전·손 짝만 단추 · 자동 짝·보류는 글자 그대로 · 확인 전만 5`, S0);
            const hitP = await pg.evaluate(() => { const e = document.querySelector('#ta-body tr[data-id="11"] .ta-cf'); const b = e.getBoundingClientRect(), s = getComputedStyle(e, '::before'); return { h: b.height, top: parseFloat(s.top), bot: parseFloat(s.bottom) }; });
            ok(hitP.h - hitP.top - hitP.bot >= 44, `${tag} 알약 누름 영역 44 이상(::before)`, hitP);

            // ① 확인 전 → 후보 → 고르기 → 확인으로 표시
            await tap(pill(11)); await pg.waitForSelector('.ta-mo .ta-mlist', { timeout: 5000 }).catch(() => { });
            const M1 = await pg.evaluate(() => { const ov = document.querySelector('.ta-mo'); const m = ov && ov.querySelector('.ta-mm'); const r = m && m.getBoundingClientRect();
                return { open: !!ov, modal: m && m.getAttribute('aria-modal'), title: (document.getElementById('ta-mt') || {}).textContent, first: (ov.querySelector('.ta-mli .ta-mmemo') || {}).textContent, same: ov.querySelectorAll('.t-same').length, used: ov.querySelectorAll('.ta-mli.dim').length,
                    go: ov.querySelector('.ta-mgo').disabled, imgs: ov.querySelectorAll('img[src="x"], [data-x]').length, bottom: r && Math.round(innerHeight - r.bottom), left: r && Math.round(r.left), over: document.documentElement.scrollWidth - innerWidth, state: (history.state && history.state.akmM) | 0,
                    hits: [...ov.querySelectorAll('.ta-mx, .ta-mlab, .ta-mfoot button')].map(e => Math.round(e.getBoundingClientRect().height)) }; });
            ok(M1.open && M1.modal === 'true' && /짝 맞추기/.test(M1.title) && /시험거래처A/.test(M1.first) && M1.same === 1 && M1.used === 1 && M1.go === true && M1.imgs === 0 && M1.over <= 1 && M1.state >= 1 && M1.hits.every(x => x >= 44),
                `${tag} 판 열림 = 금액 같음 줄이 맨 위 · 다른 짝 흐리게 · 고르기 전 주 단추 막힘 · 꾸민 적요 글자로만 · 누름 44 · 공통 창 기록 한 칸(app.js akmM)`, M1);
            if (w < 640) ok(M1.bottom === 0 && M1.left === 0, `${tag} 판 = 아래에서 올라오는 판(바닥·왼쪽 붙음)`, M1);
            await tap('.ta-mo .ta-mli:first-child .ta-mlab');
            const M2 = await pg.evaluate(() => ({ go: document.querySelector('.ta-mo .ta-mgo').disabled, diff: document.querySelector('.ta-mo .ta-mdiff').textContent, on: document.querySelectorAll('.ta-mo .ta-mli.on').length }));
            await tap('.ta-mo .ta-mli:nth-child(2) .ta-mlab');
            const M3 = await pg.evaluate(() => ({ diff: document.querySelector('.ta-mo .ta-mdiff').textContent, on: document.querySelectorAll('.ta-mo .ta-mli.on').length }));
            await tap('.ta-mo .ta-mli:nth-child(2) .ta-mlab');
            ok(!M2.go && M2.on === 1 && /계산서 합계와 같아요/.test(M2.diff) && M3.on === 2 && /더 나갔어요/.test(M3.diff), `${tag} 체크 = 여러 개 · 고른 합계와 차이 한 줄`, { M2, M3 });
            await tap('.ta-mo .ta-mgo');
            await pg.waitForFunction(() => !document.querySelector('.ta-mo'), null, { timeout: 5000 }).catch(() => { });
            await pg.waitForTimeout(900);   // app.js 가 공통 창 기록을 걷는 시간
            const A1 = await pg.evaluate(() => ({ closed: !document.querySelector('.ta-mo'), pill: document.querySelector('#ta-body tr[data-id="11"] .ta-cf').textContent, only: document.querySelector('#ta-body [data-ta="only"] b').textContent, state: (history.state && history.state.akmM) | 0, focus: document.activeElement && document.activeElement.closest('tr') && document.activeElement.closest('tr').dataset.id }));
            const post = calls.find(c => c[0] === 'POST' && c[1] === 11);
            ok(A1.closed && A1.pill === '출금 확인' && A1.only === '4' && A1.state === 0 && post && JSON.stringify(post[2]) === '{"tx_ids":[902]}' && A1.focus === '11', `${tag} 저장 = POST {tx_ids:[902]} · 판 닫힘 · 그 줄 「출금 확인」 · 확인 전만 4 · 공통 창 기록 걷힘 · 포커스 그 줄`, { A1, post });

            // ①-b #1456 확인 뒤 판 = 함께 묶인 계산서(mates) · 묶음 같음 / 차이 / 얽힘(비교 글 없음) / 단건(종전)
            const M12 = MATCH[12], mate = { id: 99, issue_date: '2026-12-04', total_amount: 28000, party_name: '시험거래처B' };
            const doneSnap = async () => { await tap(pill(12)); await pg.waitForSelector('.ta-mo .ta-mundo', { timeout: 5000 }).catch(() => { });
                const s = await pg.evaluate(() => ({ diff: (document.querySelector('.ta-mo .ta-mdiff') || {}).textContent || null, hd: (document.querySelector('.ta-mo .ta-mmates .ta-mglab') || {}).textContent || '', inv: [...document.querySelectorAll('.ta-mo .ta-mmates li')].map(l => l.textContent), over: document.documentElement.scrollWidth - innerWidth, undo: !!document.querySelector('.ta-mo .ta-mundo') }));
                await pg.keyboard.press('Escape'); await pg.waitForTimeout(400); return s; };
            MATCH[12] = Object.assign({}, M12, { txs: [{ tx_id: 904, date: '2026-12-06', memo: '시험 출금 짝', amount: 50000 }], mates: [mate], mates_clean: true });
            const N1 = await doneSnap();
            MATCH[12] = Object.assign({}, M12, { txs: [{ tx_id: 904, date: '2026-12-06', memo: '시험 출금 짝', amount: 55000 }], mates: [mate], mates_clean: true });
            const N2 = await doneSnap();
            MATCH[12] = Object.assign({}, M12, { txs: [{ tx_id: 904, date: '2026-12-06', memo: '시험 출금 짝', amount: 50000 }], mates: [mate], mates_clean: false });
            const N3 = await doneSnap();
            MATCH[12] = Object.assign({}, M12, { txs: [{ tx_id: 904, date: '2026-12-06', memo: '시험 출금 짝', amount: 50000 }], mates: [Object.assign({}, mate, { total_amount: null })], mates_clean: true });
            const N5 = await doneSnap();
            ok(N5.diff === null && N5.inv.length === 2 && /—/.test(N5.inv[0]), `${tag} 확인 뒤 묶음에 합계 빈 계산서 = 비교 글 없이 목록만`, N5);
            if (w === 390 || w === 1280) {   // 총괄 눈 확인용 캡처 = 5천만 출금 = 1천만(이 계산서) + 4천만
                const r12 = P.find(x => x.id === 12), t0 = r12.total_amount; r12.total_amount = 10000000;
                MATCH[12] = Object.assign({}, M12, { txs: [{ tx_id: 904, date: '2026-12-06', memo: '시험 출금 짝', amount: 50000000 }], mates: [Object.assign({}, mate, { total_amount: 40000000 })], mates_clean: true });
                await tap(pill(12)); await pg.waitForSelector('.ta-mo .ta-mundo', { timeout: 5000 }).catch(() => { }); await pg.waitForTimeout(300);
                const S5 = await pg.evaluate(() => (document.querySelector('.ta-mo .ta-mdiff') || {}).textContent || null);
                await pg.screenshot({ path: path.join(process.env.SHOT1403 || require('os').tmpdir(), `ta1456-done-${w}.png`) });
                await pg.keyboard.press('Escape'); await pg.waitForTimeout(400); r12.total_amount = t0;
                ok(S5 === '계산서 2건 합계 50,000,000원 = 통장 출금 1건 합계와 같아요', `${tag} 캡처 장면 = 5천만 = 1천만 + 4천만 같아요`, S5);
            }
            MATCH[12] = M12;
            const N4 = await doneSnap();
            ok(N1.diff === '계산서 2건 합계 50,000원 = 통장 출금 1건 합계와 같아요' && /함께 묶인 계산서 2건/.test(N1.hd) && N1.inv.length === 2 && /12\/4/.test(N1.inv[0]) && /이 계산서/.test(N1.inv[1]) && /22,000/.test(N1.inv[1]) && N1.undo && N1.over <= 1,
                `${tag} 확인 뒤 묶음 같음 = 「계산서 2건 합계 50,000원 = 통장 출금 1건 합계와 같아요」 + 묶인 계산서 2줄(이 계산서 표시)`, N1);
            ok(/계산서 2건 합계 50,000원 · 통장 출금 1건 합계 55,000원/.test(N2.diff) && /5,000원 더 나갔어요/.test(N2.diff) && !/22,000|33,000/.test(N2.diff), `${tag} 확인 뒤 차이 = 묶음 합계 기준(5,000 더)`, N2);
            ok(N3.diff === null && N3.inv.length === 2, `${tag} 확인 뒤 얽힘 = 비교 글 없이 목록만`, N3);
            ok(N4.diff === '계산서 합계와 같아요' && !N4.hd && N4.inv.length === 0, `${tag} 확인 뒤 단건 = 종전 글 그대로`, N4);

            // ② 손 짝 줄 = 무엇과 짝 + 되돌리기
            await tap(pill(12)); await pg.waitForSelector('.ta-mo .ta-mundo', { timeout: 5000 }).catch(() => { });
            const B1 = await pg.evaluate(() => ({ txt: document.querySelector('.ta-mo .ta-msub').textContent, n: document.querySelectorAll('.ta-mo .ta-mdone .ta-mli').length, by: (document.querySelector('.ta-mo .ta-mby') || {}).textContent }));
            ok(/통장 출금 1건과 짝/.test(B1.txt) && B1.n === 1 && /대표/.test(B1.by), `${tag} 손 짝 줄 = 짝 거래 1건 · 누가`, B1);
            await tap('.ta-mo .ta-mundo');
            await pg.waitForFunction(() => !document.querySelector('.ta-mo') && window._taState && !window._taState.loading, null, { timeout: 5000 }).catch(() => { });
            await pg.waitForTimeout(300);
            const B2 = await pg.evaluate(() => { const e = document.querySelector('#ta-body tr[data-id="12"] .ta-cf'); return { tag: e.tagName, txt: e.textContent, focus: document.activeElement === e }; });
            ok(calls.some(c => c[0] === 'DELETE' && c[1] === 12) && B2.tag === 'SPAN' && B2.txt === '출금 확인' && B2.focus, `${tag} 되돌리기 = DELETE · 다시 불러와 서버 값(통장 자동 짝)으로 · 포커스 그 줄`, B2);

            // ③ 후보 0 = 빈 상태 + 사유 확인(그 밖 = 메모 필수)
            await tap(pill(15)); await pg.waitForSelector('.ta-mo .ta-mempty', { timeout: 5000 }).catch(() => { });
            const C1 = await pg.evaluate(() => ({ h: (document.querySelector('.ta-mo .ta-mempty-h') || {}).textContent, go: document.querySelector('.ta-mo .ta-mgo').disabled }));
            ok(C1.h === '가져온 통장 거래가 없어요' && C1.go, `${tag} 후보 0 = 「가져온 통장 거래가 없어요」 · 주 단추 막힘`, C1);
            await tap('.ta-mo [data-tm="noTx"]');
            const C2 = await pg.evaluate(() => ({ rs: [...document.querySelectorAll('.ta-mo .ta-mr')].map(b => [b.textContent, Math.round(b.getBoundingClientRect().height)]), focus: document.activeElement && document.activeElement.classList.contains('ta-mr'), back: (document.querySelector('.ta-mo [data-tm="tx"]') || {}).textContent }));
            ok(C2.rs.map(x => x[0]).join() === '정산에서 빼고 받음,카드·자동결제,그 밖' && C2.rs.every(x => x[1] >= 44) && C2.focus && C2.back === '통장 거래 고르기', `${tag} 통장 거래 없이 확인 = 사유 알약 3 · 누름 44 · 되돌아가기 단추`, C2);
            await tap('.ta-mo .ta-mr[data-v="etc"]');
            const C3 = await pg.evaluate(() => document.querySelector('.ta-mo .ta-mgo').disabled);
            await tap('.ta-mo .ta-mmemo-in'); await pg.keyboard.type('시험 메모');
            const C4 = await pg.evaluate(() => ({ go: document.querySelector('.ta-mo .ta-mgo').disabled, focus: document.activeElement && document.activeElement.classList.contains('ta-mmemo-in'), v: document.querySelector('.ta-mo .ta-mmemo-in').value }));
            global.FAIL15 = true; await tap('.ta-mo .ta-mgo'); await pg.waitForTimeout(300);
            const C5 = await pg.evaluate(() => ({ open: !!document.querySelector('.ta-mo'), err: (document.querySelector('.ta-mo .ta-merr') || {}).textContent, memo: document.querySelector('.ta-mo .ta-mmemo-in').value, on: (document.querySelector('.ta-mo .ta-mr.on') || {}).textContent }));
            global.FAIL15 = false; await tap('.ta-mo .ta-mgo');
            await pg.waitForFunction(() => !document.querySelector('.ta-mo'), null, { timeout: 5000 }).catch(() => { });
            const C6 = await pg.evaluate(() => ({ pill: document.querySelector('#ta-body tr[data-id="15"] .ta-cf').textContent, only: document.querySelector('#ta-body [data-ta="only"] b').textContent }));
            const post15 = calls.filter(c => c[0] === 'POST' && c[1] === 15).pop();
            ok(C3 && !C4.go && C4.focus && C4.v === '시험 메모' && C5.open && /방향이 다른/.test(C5.err) && C5.memo === '시험 메모' && C5.on === '그 밖' && C6.pill === '확인' && C6.only === '3' && post15 && post15[2].reason === 'etc' && post15[2].memo === '시험 메모' && post15[2].tx_ids.length === 0,
                `${tag} 그 밖 = 메모 칠 때까지 막힘 · 치는 중 포커스 유지 · 서버 오류 = 판 남고 글·고른 값 유지 · 저장 = 「확인」·확인 전만 3`, { C3, C4, C5, C6, post15 });

            // ④ 닫는 길 = Esc · × · 바깥 · 폰 뒤로가기(판만 닫히고 화면 그대로)
            await tap(pill(15)); await pg.waitForSelector('.ta-mo', { timeout: 5000 });
            const D0 = await pg.evaluate(() => ({ why: (document.querySelector('.ta-mo .ta-mwhy') || {}).textContent, n: history.length }));
            await pg.keyboard.press('Escape'); await pg.waitForTimeout(200);
            const D1 = await pg.evaluate(() => ({ open: !!document.querySelector('.ta-mo'), focus: document.activeElement && document.activeElement.closest('tr') && document.activeElement.closest('tr').dataset.id }));
            await tap(pill(15)); await pg.waitForSelector('.ta-mo', { timeout: 5000 });
            await pg.goBack(); await pg.waitForTimeout(900);
            const D2 = await pg.evaluate(() => ({ open: !!document.querySelector('.ta-mo'), page: !!document.querySelector('#page-settlement.active, #page-settlement:not([hidden])') && getComputedStyle(document.getElementById('page-settlement')).display !== 'none', ta: !!document.querySelector('#ta-body tr[data-id="15"]') }));
            await tap(pill(15)); await pg.waitForSelector('.ta-mo', { timeout: 5000 });
            await tap('.ta-mo .ta-mx'); await pg.waitForTimeout(900);
            const D3 = await pg.evaluate(() => ({ open: !!document.querySelector('.ta-mo'), state: (history.state && history.state.akmM) | 0 }));
            await tap(pill(15)); await pg.waitForSelector('.ta-mo', { timeout: 5000 });
            await pg.touchscreen.tap(5, 5); await pg.waitForTimeout(200);
            const D4 = await pg.evaluate(() => !!document.querySelector('.ta-mo'));
            ok(/그 밖/.test(D0.why) && /시험 메모/.test(D0.why) && !D1.open && D1.focus === '15' && !D2.open && D2.page && D2.ta && !D3.open && D3.state === 0 && !D4, `${tag} 닫기 = Esc(포커스 그 줄) · 폰 뒤로가기(판만 · 화면 그대로) · ×(공통 창 기록 걷힘) · 바깥`, { D0, D1, D2, D3, D4 });

            // ⑥ #1403-2 = 판 안 찾기 · 기간 넓히기 · 금액 차이 · 더 보기 · 겹말 · 묶음 함께 확인
            await tap(pill(18)); await pg.waitForSelector('.ta-mo .ta-mlist', { timeout: 5000 }).catch(() => { });
            const F1 = await pg.evaluate(() => ({ li: document.querySelectorAll('.ta-mo .ta-mli').length, more: (document.querySelector('.ta-mo .ta-mmore') || {}).textContent || '', sub: document.querySelector('.ta-mo .ta-msub').textContent, df: [...document.querySelectorAll('.ta-mo .ta-mdf')].map(x => x.textContent).slice(0, 2), first: (document.querySelector('.ta-mo .ta-mli .ta-mmemo') || {}).textContent, win: (document.querySelector('.ta-mo .ta-mwin') || {}).textContent, hits: [...document.querySelectorAll('.ta-mo .ta-mq, .ta-mo .ta-mwide, .ta-mo .ta-mmore')].map(e => Math.round(e.getBoundingClientRect().height)), over: document.documentElement.scrollWidth - innerWidth }));
            ok(F1.li === 11 && /더 보기 10/.test(F1.more) && !/앞 50건/.test(F1.sub) && /후보 21건/.test(F1.sub) && F1.df[0] === '+1,100 · +1.6%' && /같은 금액/.test(F1.first) && F1.win === '11/1 ~ 12/31 거래' && F1.hits.every(x => x >= 44) && F1.over <= 1,
                `${tag} 약한 후보는 10줄 + 「더 보기 10」 · 금액 차이 옅게(+1,100 · +1.6%) · 겹말 없음 · 기간 글 · 누름 44`, F1);
            await tap('.ta-mo .ta-mmore');
            const F2 = await pg.evaluate(() => ({ li: document.querySelectorAll('.ta-mo .ta-mli').length, more: !!document.querySelector('.ta-mo .ta-mmore') }));
            await tap('.ta-mo .ta-mli:first-child .ta-mlab');   // 같은 금액 줄 고름
            const nGet0 = calls.filter(c => c[0] === 'GET' && c[1] === 18).length;
            await tap('.ta-mo .ta-mq'); await pg.keyboard.type('다른 출금 1', { delay: 40 });
            await pg.waitForTimeout(900);
            const F3 = await pg.evaluate(() => ({ focus: document.activeElement && document.activeElement.classList.contains('ta-mq'), v: document.querySelector('.ta-mo .ta-mq').value, li: [...document.querySelectorAll('.ta-mo .ta-mli')].map(l => l.querySelector('.ta-mmemo').textContent.replace(/금액 같음|이름 맞음|묶음 같음/g, '')), on: document.querySelectorAll('.ta-mo .ta-mli.on').length, diff: document.querySelector('.ta-mo .ta-mdiff').textContent }));
            const gets = calls.filter(c => c[0] === 'GET' && c[1] === 18).slice(nGet0);
            ok(F2.li === 21 && !F2.more && F3.focus && F3.v === '다른 출금 1' && gets.length >= 1 && gets.length <= 3 && gets[gets.length - 1][2] === '다른 출금 1' && F3.on === 1 && F3.li.includes('시험 같은 금액') && F3.li.filter(t => /다른 출금 1/.test(t)).length === 11 && /같아요/.test(F3.diff),
                `${tag} 더 보기 = 21줄 · 찾기 = 0.3초 뒤 서버 q(치는 동안 ${gets.length}번) · 포커스·글 유지 · 고른 줄은 좁혀도 남음`, { F2, F3, gets: gets.length });
            await pg.keyboard.press('Escape'); await pg.waitForTimeout(700);
            const F4 = await pg.evaluate(() => ({ open: !!document.querySelector('.ta-mo'), v: (document.querySelector('.ta-mo .ta-mq') || {}).value, li: document.querySelectorAll('.ta-mo .ta-mli').length }));
            await tap('.ta-mo .ta-mwide'); await pg.waitForTimeout(500);
            const F5 = await pg.evaluate(() => ({ p: document.querySelector('.ta-mo .ta-mwide').getAttribute('aria-pressed'), t: document.querySelector('.ta-mo .ta-mwide').textContent, win: (document.querySelector('.ta-mo .ta-mwin') || {}).textContent, wideRow: [...document.querySelectorAll('.ta-mo .ta-mmemo')].some(x => /넓힌 기간/.test(x.textContent)), df: [...document.querySelectorAll('.ta-mo .ta-mli')].filter(l => /넓힌 기간/.test(l.textContent)).map(l => (l.querySelector('.ta-mdf') || {}).textContent)[0] }));
            const lastGet = calls.filter(c => c[0] === 'GET' && c[1] === 18).pop();
            ok(F4.open && F4.v === '' && F4.li >= 11 && F5.p === 'true' && F5.t === '기간 넓힘' && F5.win === '2026/9/1 ~ 2027/1/31 거래' && F5.wideRow && F5.df === '−1,000 · −1.4%' && lastGet[3] === true,
                `${tag} 찾기 칸 Esc = 글만 지움(판 그대로) · 기간 넓혀 보기 = wide=1 · 넓힌 기간 거래 뜸 · −1,000 · −1.4%`, { F4, F5 });
            await pg.keyboard.press('Escape'); await pg.waitForTimeout(700);
            ok(!calls.some(c => c[0] === 'POST' && c[1] === 18), `${tag} 18번은 저장 안 함(찾기·넓히기만)`);
            await tap(pill(16)); await pg.waitForSelector('.ta-mo .ta-mgrp', { timeout: 5000 }).catch(() => { });
            const G1 = await pg.evaluate(() => ({ txt: (document.querySelector('.ta-mo .ta-mglab') || {}).textContent || '', inv: [...document.querySelectorAll('.ta-mo .ta-mginv li')].map(l => l.textContent), tag: !!document.querySelector('.ta-mo .t-grp'), on: document.querySelectorAll('.ta-mo .ta-mli.on').length, h: Math.round((document.querySelector('.ta-mo .ta-mglab') || { getBoundingClientRect: () => ({ height: 0 }) }).getBoundingClientRect().height) }));
            await tap('.ta-mo .ta-mglab');
            const G2 = await pg.evaluate(() => ({ chk: document.querySelector('.ta-mo .ta-mgchk').checked, on: document.querySelectorAll('.ta-mo .ta-mli.on').length, go: document.querySelector('.ta-mo .ta-mgo').disabled }));
            // #1456 묶음 켬 = 견줄 값이 묶음 합계 · 묶음 줄 차이 글 숨김 · 단추 「계산서 2건」 / 끄면 종전 / 켠 채 더 고르면 묶음 합계와의 차이
            const gSnap = () => pg.evaluate(() => { const row = [...document.querySelectorAll('.ta-mo .ta-mli')].find(l => /시험 묶음 출금/.test(l.textContent)); return { diff: document.querySelector('.ta-mo .ta-mdiff').textContent, df: row && row.querySelector('.ta-mdf') ? row.querySelector('.ta-mdf').textContent : '', go: document.querySelector('.ta-mo .ta-mgo').textContent.trim(), over: document.documentElement.scrollWidth - innerWidth }; });
            const K1 = await gSnap();
            await tap('.ta-mo .ta-mglab');
            const K2 = await gSnap();
            await tap('.ta-mo .ta-mglab');
            const K3 = await gSnap();
            await tap('.ta-mo .ta-mli:nth-child(2) .ta-mlab');
            const K4 = await gSnap();
            await tap('.ta-mo .ta-mli:nth-child(2) .ta-mlab');
            ok(K1.diff === '계산서 2건 합계 50,000원 = 고른 통장 1건 합계와 같아요' && K1.df === '' && K1.go === '계산서 2건 확인으로 표시' && !/더 나갔어요|%/.test(K1.diff) && K1.over <= 1,
                `${tag} 묶음 켬 = 「계산서 2건 합계 50,000원 = 고른 통장 1건 합계와 같아요」 · 묶음 줄 +% 숨김 · 단추 「계산서 2건 확인으로 표시」`, K1);
            ok(/고른 1건 합계 50,000원/.test(K2.diff) && /20,000원 더 나갔어요/.test(K2.diff) && K2.df === '+20,000 · +66.7%' && K2.go === '확인으로 표시',
                `${tag} 묶음 끔 = 종전 글 그대로(+20,000 · 더 나갔어요 · 확인으로 표시)`, K2);
            ok(K3.diff === K1.diff && /계산서 2건 합계 50,000원 · 고른 통장 2건 합계 55,000원/.test(K4.diff) && /5,000원 더 나갔어요/.test(K4.diff) && K4.go === '계산서 2건 확인으로 표시',
                `${tag} 다시 켬 = 같은 글 · 켠 채 더 고르면 묶음 합계와의 차이(5,000 더)`, { K3, K4 });
            // 묶음 안 계산서 합계가 비면 = 합계 비교 글 없이 「계산서 2건을 함께 확인해요」 · 묶음 줄 +% 숨김 · 단추 n건
            await pg.keyboard.press('Escape'); await pg.waitForTimeout(500);
            const gInv = CANDS[16][0].group.invoices[1]; gInv.total_amount = null;
            await tap(pill(16)); await pg.waitForSelector('.ta-mo .ta-mgrp', { timeout: 5000 }).catch(() => { });
            await tap('.ta-mo .ta-mglab');
            const K5 = await gSnap();
            await pg.keyboard.press('Escape'); await pg.waitForTimeout(500); gInv.total_amount = 20000;
            ok(/^계산서 2건을 함께 확인해요 · 고른 통장 1건 합계 50,000원$/.test(K5.diff) && !/같아요|나갔어요|%/.test(K5.diff) && K5.df === '' && K5.go === '계산서 2건 확인으로 표시',
                `${tag} 묶음에 합계 빈 계산서 = 비교 글 없이 「계산서 2건을 함께 확인해요」`, K5);
            await tap(pill(16)); await pg.waitForSelector('.ta-mo .ta-mgrp', { timeout: 5000 }).catch(() => { });
            await tap('.ta-mo .ta-mglab');
            await tap('.ta-mo .ta-mgo');
            await pg.waitForFunction(() => !document.querySelector('.ta-mo'), null, { timeout: 5000 }).catch(() => { });
            await pg.waitForTimeout(500);
            const G3 = await pg.evaluate(() => ({ a: document.querySelector('#ta-body tr[data-id="16"] .ta-cf').textContent, b: document.querySelector('#ta-body tr[data-id="17"] .ta-cf').textContent, only: document.querySelector('#ta-body [data-ta="only"] b').textContent }));
            const post16 = calls.filter(c => c[0] === 'POST' && c[1] === 16).pop();
            ok(/2건/.test(G1.txt) && /50,000/.test(G1.txt) && /함께 확인/.test(G1.txt) && G1.inv.length === 2 && /이 계산서/.test(G1.inv[0]) && G1.tag && G1.on === 0 && G1.h >= 44 && G2.chk && G2.on === 1 && !G2.go && post16 && JSON.stringify(post16[2]) === '{"tx_ids":[950],"invoice_ids":[17]}' && G3.a === '출금 확인' && G3.b === '출금 확인' && G3.only === '1',
                `${tag} 묶음 힌트 = 「같은 거래처 계산서 2건 합계 = 이 거래와 같아요 · 함께 확인」 + 작은 목록 · 켜면 그 거래 고름 · 저장 POST invoice_ids:[17] · 두 줄 다 출금 확인`, { G1, G2, G3, post16 });

            // ⑦ #1404 현금영수증 = 종류 글 · 취소 알약(누름 아님 · 확인 전으로 안 셈) · 엑셀 종류 칸
            const H1 = await pg.evaluate(() => { const g = id => document.querySelector(`#ta-body tr[data-id="${id}"]`); const a = g(19), b = g(20);
                return { k19: a && a.textContent.includes('현금영수증') && !a.textContent.includes('계산서'), k20: b && b.textContent.includes('현금영수증'), p20: b && b.querySelector('.ta-cf') && b.querySelector('.ta-cf').textContent, tag20: b && b.querySelector('.ta-cf') && b.querySelector('.ta-cf').tagName, mute: b && b.querySelector('.ta-cf').classList.contains('cf-mute'), btn20: !!(b && b.querySelector('[data-ta="match"]')), xl: (window._taXlsRows ? 1 : 0) }; });
            const H2 = await pg.evaluate(() => { const T = window._taState; const r = T && T.data && T.data.rows.filter(x => x.id === 19 || x.id === 20); return r ? r.length : -1; });
            ok(H1.k19 && H1.k20 && H1.p20 === '취소' && H1.tag20 === 'SPAN' && H1.mute && !H1.btn20 && H2 === 2, `${tag} 현금영수증 = 종류 글 「현금영수증」 · 취소 = 회색 「취소」 글자(단추 아님)`, H1);

            // ⑤ 매출 = 입금 글
            await tap('#ta-bar [data-v="sales"]');
            await pg.waitForFunction(() => window._taState.dir === 'sales' && window._taState.data && !window._taState.loading, null, { timeout: 5000 }).catch(() => { });
            await tap(pill(21)); await pg.waitForSelector('.ta-mo .ta-mempty', { timeout: 5000 }).catch(() => { });
            const E1 = await pg.evaluate(() => ({ meta: document.querySelector('.ta-mo .ta-mmeta').textContent, p: document.querySelector('.ta-mo .ta-mempty-p').textContent }));
            await pg.keyboard.press('Escape');
            ok(/매출/.test(E1.meta) && /통장 입금/.test(E1.p), `${tag} 매출 줄 = 「매출」 · 통장 입금 글`, E1);
            if (w === 390 || w === 1280) { await tap('#ta-bar [data-v="purchase"]'); await pg.waitForFunction(() => window._taState.dir === 'purchase' && window._taState.data && !window._taState.loading, null, { timeout: 5000 }).catch(() => { }); await tap(pill(15)); await pg.waitForTimeout(300); await tap('.ta-mo [data-tm="edit"]'); await pg.waitForTimeout(200); await pg.screenshot({ path: path.join(process.env.SHOT1403 || require('os').tmpdir(), `ta1403-${w}${dark ? 'd' : ''}.png`) }); }
            const mine = errs.filter(e => /tax-all\.js/.test(e));
            ok(!mine.length, `${tag} 화면 오류 0(tax-all.js)`, mine.slice(0, 3));
            await ctx.close();
        }
    } catch (e) { ok(false, '실행', String(e && e.stack || e).slice(0, 600)); }
    finally { await br.close(); srv.close(); }
    console.log(`\n결과 ${pass}/${pass + failN}`);
    process.exit(failN ? 1 : 0);
})();
