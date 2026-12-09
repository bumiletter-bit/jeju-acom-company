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
};
const MATCH = { 12: { tx_ids: [904], txs: [{ tx_id: 904, date: '2026-12-06', memo: '시험 출금 짝', amount: 22000 }], reason: null, memo: null, by_name: '대표', at: '2026-12-09T03:00:00Z' } };
function rowsOf(dir) { return dir === 'sales' ? S : P; }
function totals(rows) { return { count: rows.length, total: rows.reduce((a, r) => a + (r.status === 'hold' ? 0 : r.total_amount), 0), supply: 0, vat: 0, unconfirmed: rows.filter(r => !r.confirm && r.status !== 'hold').length }; }
function parties(rows) { const m = new Map(); for (const r of rows) { const p = m.get(r.party_key) || { key: r.party_key, name: r.party_name, bizno: r.party_bizno, count: 0, total: 0, unconfirmed: 0 }; p.count++; p.total += r.total_amount; m.set(r.party_key, p); } return [...m.values()]; }

const app = express(); app.use(express.json());
app.get('/api/auth/me', (req, res) => res.json({ id: 1, username: 'owner', name: '대표', position: '대표', color: '#4F46E5', role: 'admin', annualLeave: 0, hasSignature: false }));
app.get('/api/tax-invoices/all', (req, res) => { const rows = rowsOf(req.query.dir); res.json({ dir: req.query.dir, from: req.query.from, to: req.query.to, parties: (req.query.dir === 'sales' ? [] : ['sion', 'hyodon', 'cj'].map(k => ({ key: k, name: k, count: 0, total: 0, unconfirmed: 0, fixed: true }))).concat(parties(rows)), rows, more: false, totals: totals(rows) }); });
app.get('/api/tax-invoices/:id/bank-candidates', (req, res) => {
    const id = Number(req.params.id), r = P.concat(S).find(x => x.id === id); if (!r) return res.status(404).json({ error: '계산서 없음' });
    calls.push(['GET', id]);
    res.json({ invoice: { id, direction: r.direction, party_name: r.party_name, issue_date: r.issue_date, total_amount: r.total_amount }, window: { from: '2026-11-01', to: '2026-12-31' }, candidates: CANDS[id] || [], more: false, match: MATCH[id] || null });
});
app.post('/api/tax-invoices/:id/match', (req, res) => {
    const id = Number(req.params.id), r = P.concat(S).find(x => x.id === id), b = req.body || {};
    calls.push(['POST', id, b]);
    if (id === 15 && global.FAIL15) return res.status(409).json({ error: '방향이 다른 거래예요' });
    const ids = Array.isArray(b.tx_ids) ? b.tx_ids : [];
    if (!ids.length && !b.reason) return res.status(400).json({ error: '사유가 필요해요' });
    r.confirm = ids.length ? { k: r.direction === 'sales' ? 'in' : 'out', by: 'manual', on: '2026-12-05', reason: null, tx_n: ids.length } : { k: 'man', by: 'manual', on: null, reason: b.reason, memo: b.memo || null };
    MATCH[id] = { tx_ids: ids, txs: ids.map(t => ({ tx_id: t, date: '2026-12-05', memo: '시험', amount: 1 })), reason: ids.length ? null : b.reason, memo: b.memo || null, by_name: '대표', at: '2026-12-09T03:00:00Z' };
    res.json({ ok: true, confirm: r.confirm });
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
        for (const [w, h, dark] of [[390, 844, false], [884, 1000, false], [1280, 900, false], [390, 844, true]]) {
            const tag = `${w}${dark ? ' 야간' : ''}`;
            P = base(); S = sales(); calls.length = 0; delete MATCH[11]; delete MATCH[15]; delete MATCH[21];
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
            ok(S0.a === 'BUTTON:확인 전' && S0.b === 'BUTTON:출금 확인' && S0.c === 'SPAN:출금 확인' && S0.d === 'SPAN:보류' && S0.e === 'BUTTON:확인 전' && S0.only === '2',
                `${tag} 알약 = 확인 전·손 짝만 단추 · 자동 짝·보류는 글자 그대로 · 확인 전만 2`, S0);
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
            ok(A1.closed && A1.pill === '출금 확인' && A1.only === '1' && A1.state === 0 && post && JSON.stringify(post[2]) === '{"tx_ids":[902]}' && A1.focus === '11', `${tag} 저장 = POST {tx_ids:[902]} · 판 닫힘 · 그 줄 「출금 확인」 · 확인 전만 1 · 공통 창 기록 걷힘 · 포커스 그 줄`, { A1, post });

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
            ok(C3 && !C4.go && C4.focus && C4.v === '시험 메모' && C5.open && /방향이 다른/.test(C5.err) && C5.memo === '시험 메모' && C5.on === '그 밖' && C6.pill === '확인' && C6.only === '0' && post15 && post15[2].reason === 'etc' && post15[2].memo === '시험 메모' && post15[2].tx_ids.length === 0,
                `${tag} 그 밖 = 메모 칠 때까지 막힘 · 치는 중 포커스 유지 · 서버 오류 = 판 남고 글·고른 값 유지 · 저장 = 「확인」·확인 전만 0`, { C3, C4, C5, C6, post15 });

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
