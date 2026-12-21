// #1499 검증 — 메모함 현금 줄: 사람이 후보를 고르거나 [도로명으로 바꾸기]·건물명 넣기를 누른 뒤 저장한 주소 = 서버 addr_ok 로 남아 새 로드에 「주소 확인함」
//   🔴 실DB·server.js·네트워크 0 — 가짜 서버(가짜 /api/* · 줄 상태를 메모리에 기억 · addr-ok 는 실서버와 같게 raw ≠ 지금 주소면 409)에
//   public/ao-ordermemo.js·css + 앱 공통 CSS + order-organizer.js 주소 나누기(파일에서 떼어 그대로)를 얹어 Playwright(헤드리스 1개 · 1280)
//   juso 가짜 = multi(같은 번지 건물 둘 + 비슷한 번호) · none · one 세 갈래
//   사용: node scripts/verify-1499-addr-ok.js   (PORT1499 · 기본 3458)
'use strict';
const path = require('path'), http = require('http'), fs = require('fs');
const ROOT = path.join(__dirname, '..');
const { chromium } = require('playwright');
let pass = 0, failN = 0;
const ok = (c, name, extra) => { if (c) { pass++; console.log('  ✅', name); } else { failN++; console.log('  ❌', name, extra !== undefined ? JSON.stringify(extra).slice(0, 500) : ''); } };
const OOJ = fs.readFileSync(path.join(ROOT, 'public', 'order-organizer.js'), 'utf8');
const ooPart = (() => { const i = OOJ.indexOf('function tidyDetail(d){'), j = OOJ.indexOf('const RE_APT', i); return OOJ.slice(i, j); })();
const JS = fs.readFileSync(path.join(ROOT, 'public', 'ao-ordermemo.js'), 'utf8'), CSS = fs.readFileSync(path.join(ROOT, 'public', 'ao-ordermemo.css'), 'utf8');
const CAT = ['타이벡감귤 5kg'];
const J = (p1, bdNm, bdKdcd, det, zip) => ({ roadAddrPart1: p1, bdNm: bdNm || '', bdKdcd: String(bdKdcd), detBdNmList: det || '', zipNo: zip || '11400', jibunAddr: '' });
const EH = '경기도 양주시 은현면 은현로 57';
const JUSO = [
    [/은현로\s*57/, [J(EH, '은현농협', 0, '본점'), J(EH, '은현농협창고', 0, ''), J('경기도 양주시 은현면 은현로 57-1', '', 0, '')]],   // multi = 같은 번지 둘 + 비슷한 번호
    [/진황도로\s*72/, [J('서울특별시 강동구 진황도로 72', '동신중학교', 0, '본관', '05300')]],                                                 // one(도로명 = 손님 글과 다름 → [도로명으로 바꾸기])
    [/광양9길\s*10/, [J('제주특별자치도 제주시 광양9길 10', '제주시청', 0, '본관')]],                                                       // one + 건물명 넣기
];
const ROWS = [
    ['M 후보 고름', '은현로 57, 은현농협 본점 1층'],
    ['K 닫음', '은현로 57, 은현농협 2층'],
    ['R 바꾸기', '진황도로 72 동신중학교'],
    ['B 건물명', '광양9길 10, 본관 2층'],
    ['N 이대로', '없는로 999, 1층'],
];
const S = { rows: ROWS.map(([nm, addr], i) => ({ id: 700 + i, kind: 'cash', state: 'open', sure: true, check_why: [], addr_ok: null, indiv: false, service: false, cells: ['보내는분', '010-3300-000' + i, '제주시 연삼로 1066-31', '손님' + nm, CAT[0], '1', '010-5500-000' + i, '', addr, '', '010-5500-000' + i, '', ''] })), addrOk: [], puts: 0 };
const byNm = nm => S.rows[ROWS.findIndex(x => x[0] === nm)];
const list = () => ({ ok: true, ship_date: '2026-12-22', keep_days: 15, counts: {}, entries: [{ id: 1, created_at: new Date().toISOString(), source: 'manual', rows: S.rows.map(r => JSON.parse(JSON.stringify(r))) }] });
const page0 = () => `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>body{margin:0;background:#EEF0F4;font-family:system-ui,"Malgun Gothic",sans-serif}*{animation:none!important;transition:none!important}</style>
<link rel="stylesheet" href="/app/styles.css"><link rel="stylesheet" href="/app/theme.css"><link rel="stylesheet" href="/app/ao-desk.css"><link rel="stylesheet" href="/om.css"></head><body>
<script>localStorage.setItem('jwt_token','x');window.showToast=function(m){(window.__toasts=window.__toasts||[]).push(m)};</script>
<script src="/oo.js"></script><script src="/om.js"></script></body></html>`;
const body = req => new Promise(r => { let b = ''; req.on('data', d => b += d); req.on('end', () => { try { r(JSON.parse(b || '{}')); } catch (e) { r({}); } }); });
function serve(port) {
    const srv = http.createServer(async (req, res) => {
        const u = new URL(req.url, 'http://x'), send = (code, b, type) => { res.writeHead(code, { 'Content-Type': type || 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(typeof b === 'string' || Buffer.isBuffer(b) ? b : JSON.stringify(b)); };
        if (u.pathname === '/') return send(200, page0(), 'text/html; charset=utf-8');
        if (u.pathname === '/om.js') return send(200, JS, 'text/javascript; charset=utf-8');
        if (u.pathname === '/oo.js') return send(200, ooPart + '\nwindow.__ooTest = { splitAddr, tidyDetail, searchBody, exactMatches };', 'text/javascript; charset=utf-8');
        if (/^\/app\/(styles|theme|ao-desk)\.css$/.test(u.pathname)) return send(200, fs.readFileSync(path.join(ROOT, 'public', path.basename(u.pathname))), 'text/css; charset=utf-8');
        if (u.pathname === '/om.css') return send(200, CSS, 'text/css; charset=utf-8');
        if (u.pathname === '/api/order-memo' && req.method === 'GET') return send(200, u.searchParams.get('state') === 'cleared' ? { ok: true, entries: [] } : list());
        if (u.pathname === '/api/order-memo/for-ship') return send(200, { ok: true, cash_ids: [], lines: [] });
        if (u.pathname === '/api/invoice/catalog') return send(200, { byPartner: { a: CAT } });
        if (u.pathname === '/api/agent-office/juso') { const kw = u.searchParams.get('keyword') || ''; const hit = JUSO.find(([re]) => re.test(kw)); return send(200, { results: { common: { errorCode: '0' }, juso: hit ? hit[1] : [] } }); }
        let m = u.pathname.match(/^\/api\/order-memo\/rows\/(\d+)\/addr-ok$/);
        if (m && req.method === 'POST') { const b = await body(req), r = S.rows.find(x => x.id === Number(m[1])); const raw = String(b.raw || '').trim(); S.addrOk.push({ id: r.id, raw });
            if (raw !== String(r.cells[8] || '').trim()) return send(409, { ok: false, error: '그사이 주소가 바뀌었어요' });
            r.addr_ok = { raw, at: new Date().toISOString(), by_name: '시험' }; return send(200, { ok: true, row: r }); }
        m = u.pathname.match(/^\/api\/order-memo\/rows\/(\d+)$/);
        if (m && req.method === 'PUT') { const b = await body(req), r = S.rows.find(x => x.id === Number(m[1])); S.puts++; if (Array.isArray(b.cells)) r.cells = b.cells.map(x => String(x == null ? '' : x).replace(/\s+/g, ' ')); return send(200, { ok: true, row: r }); }
        if (req.method !== 'GET') return send(200, { ok: true });
        return send(404, { ok: false });
    });
    return new Promise(r => srv.listen(port, '127.0.0.1', () => r(srv)));
}
const until = async (fn, ms = 10000) => { const t0 = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t0 > ms) return null; await new Promise(r => setTimeout(r, 40)); } };
(async () => {
    const PORT = Number(process.env.PORT1499 || 3458), srv = await serve(PORT), base = `http://127.0.0.1:${PORT}/`;
    const browser = await chromium.launch();
    try {
        const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
        const p = await ctx.newPage(); const pe = []; p.on('pageerror', e => pe.push(String(e))); p.on('console', m => { if (m.type() === 'error' && !/status of (404|409)/.test(m.text())) pe.push('console ' + m.text()); });
        const load = async () => { await p.goto(base); await p.evaluate(() => window.AkmOrderMemo.open({ noFocus: true })); await p.waitForSelector('#om-ctw tbody tr', { state: 'attached' }); if (await p.isVisible('#om-prev-open')) await p.click('#om-prev-open'); await p.waitForSelector('#om-ctw tbody tr');
            await until(() => p.evaluate(() => { const b = document.getElementById('om-cneed'); return b && !b.hidden; }), 6000); await p.waitForTimeout(500); };
        const rowState = nm => p.evaluate(nm => { const tr = [...document.querySelectorAll('#om-ctw tbody tr')].find(t => t.textContent.includes(nm)); return tr ? (tr.querySelector('.om-ct-ok') ? 'ok' : tr.querySelector('.om-pill.k-addrchk') ? 'need' : 'none') : 'missing'; }, nm);
        const needN = () => p.evaluate(() => { const b = document.getElementById('om-cneed'); return b && !b.hidden ? Number((b.textContent.match(/(\d+)줄/) || [])[1] || 0) : 0; });
        const closeCard = async () => { if (await p.evaluate(() => !document.getElementById('om-card').hidden)) { await p.locator('#om-card [data-cact="cancel"]').first().click(); await p.waitForTimeout(200); const dz = p.locator('#om-card [data-cact="discard"]'); if (await dz.count()) { await dz.first().click(); await p.waitForTimeout(200); } } };
        const openRow = async nm => { await p.waitForTimeout(300); await closeCard(); await p.locator('#om-ctw tbody tr', { hasText: nm }).locator('.om-ct-open').click(); await p.waitForSelector('#om-card:not([hidden]) .om-rowcard'); await until(() => p.evaluate(() => { const a = document.querySelector('#om-card .om-addr'); return a && !/확인 중/.test(a.textContent) && a.textContent.trim(); })); await p.waitForTimeout(120); };
        const val = () => p.evaluate(() => document.querySelector('#om-card textarea[data-fi="8"]').value);
        const save = async () => { const n = S.puts; await p.click('#om-card-save'); await until(() => S.puts > n); await until(() => p.evaluate(() => document.getElementById('om-card').hidden), 5000); await p.waitForTimeout(400); };

        console.log('── 처음 로드');
        await load();
        ok((await rowState('M 후보 고름')) === 'need' && (await rowState('K 닫음')) === 'need' && (await rowState('N 이대로')) === 'need', '처음 = multi 2줄·none 1줄 「주소 확인 필요」', [await rowState('M 후보 고름'), await rowState('K 닫음'), await rowState('N 이대로')]);
        ok(await needN() === 3, '처음 「주소 확인 필요 3줄」', await needN());

        console.log('── M = 후보 고름 → 저장');
        await openRow('M 후보 고름');
        ok(await p.locator('#om-card [data-cact="addrset"][data-v="0"]').count() === 1, 'M 고치기 판에 후보 단추');
        await p.click('#om-card [data-cact="addrset"][data-v="0"]'); await p.waitForTimeout(150);
        const mRoad = await val(); ok(mRoad.startsWith(EH) && mRoad !== ROWS[0][1], 'M 후보 고름 = 칸이 도로명 글로', mRoad);
        ok(!S.addrOk.some(x => x.id === byNm('M 후보 고름').id), 'M 저장 전 = addr-ok 안 보냄(주소를 고친 줄)');
        await save();
        const mOk = S.addrOk.filter(x => x.id === byNm('M 후보 고름').id);
        ok(mOk.length === 1 && byNm('M 후보 고름').addr_ok && byNm('M 후보 고름').addr_ok.raw === byNm('M 후보 고름').cells[8].trim(), 'M 저장 뒤 = addr_ok 1번 · 저장된 주소 글과 같음', { mOk, row: byNm('M 후보 고름').addr_ok });

        console.log('── K = 후보 고름 → 저장 안 하고 닫음');
        await openRow('K 닫음'); await p.click('#om-card [data-cact="addrset"][data-v="1"]'); await p.waitForTimeout(150); await closeCard();
        ok(!S.addrOk.some(x => x.id === byNm('K 닫음').id) && !byNm('K 닫음').addr_ok && byNm('K 닫음').cells[8] === ROWS[1][1], 'K 닫음 = addr-ok 0 · 주소 그대로');

        console.log('── R = [도로명으로 바꾸기] → 저장');
        await openRow('R 바꾸기'); ok(await p.locator('#om-card [data-cact="addrset"][data-v="one"]').count() === 1, 'R [도로명으로 바꾸기] 단추');
        await p.click('#om-card [data-cact="addrset"][data-v="one"]'); await p.waitForTimeout(150); const rRoad = await val(); await save();
        ok(byNm('R 바꾸기').addr_ok && byNm('R 바꾸기').addr_ok.raw === rRoad.trim(), 'R 저장 뒤 addr_ok = 바꾼 도로명 글', { rRoad, ok: byNm('R 바꾸기').addr_ok });

        console.log('── B = 건물명 넣기 → 저장');
        await openRow('B 건물명'); await p.click('#om-card [data-cact="addrbd"][data-v="0"]'); await p.waitForTimeout(150); const bRoad = await val(); await save();
        ok(/제주시청 본관 2층$/.test(bRoad) && byNm('B 건물명').addr_ok && byNm('B 건물명').addr_ok.raw === bRoad.trim(), 'B 저장 뒤 addr_ok = 건물명 넣은 글', { bRoad, ok: byNm('B 건물명').addr_ok });

        console.log('── N = 「이대로 둘게요」(종전)');
        await openRow('N 이대로'); const nBefore = S.addrOk.length; await p.click('#om-card [data-cact="addrkeep"]'); await until(() => S.addrOk.length > nBefore, 4000); await p.waitForTimeout(300);
        ok(byNm('N 이대로').addr_ok && byNm('N 이대로').addr_ok.raw === ROWS[4][1], 'N 이대로 둘게요 = 바로 addr_ok(종전 길)', byNm('N 이대로').addr_ok);
        await closeCard();

        console.log('── 새 로드');
        await load();
        ok((await rowState('M 후보 고름')) === 'ok', 'M 새 로드 = 「주소 확인함」', await rowState('M 후보 고름'));
        ok((await rowState('N 이대로')) === 'ok', 'N 새 로드 = 「주소 확인함」(종전)', await rowState('N 이대로'));
        ok((await rowState('R 바꾸기')) === 'ok' && (await rowState('B 건물명')) === 'ok', 'R·B 새 로드 = 「주소 확인함」', [await rowState('R 바꾸기'), await rowState('B 건물명')]);
        ok((await rowState('K 닫음')) === 'need', 'K(닫음) 새 로드 = 그대로 「주소 확인 필요」', await rowState('K 닫음'));
        ok(await needN() === 1, '새 로드 「주소 확인 필요 1줄」(K 만)', await needN());

        console.log('── M 손으로 한 글자 고침 → 저장 → 다시 뜸');
        await openRow('M 후보 고름');
        await p.fill('#om-card textarea[data-fi="8"]', byNm('M 후보 고름').cells[8] + '호'); await p.dispatchEvent('#om-card textarea[data-fi="8"]', 'input'); await p.waitForTimeout(200);
        const nA = S.addrOk.length; await save();
        ok(S.addrOk.length === nA && byNm('M 후보 고름').addr_ok.raw !== byNm('M 후보 고름').cells[8].trim(), 'M 손으로 고쳐 저장 = addr-ok 안 보냄 · 옛 addr_ok 는 글이 달라 무효', { n: S.addrOk.length - nA, ok: byNm('M 후보 고름').addr_ok.raw, now: byNm('M 후보 고름').cells[8] });
        await load();
        ok((await rowState('M 후보 고름')) === 'need' && await needN() === 2, 'M 새 로드 = 다시 「주소 확인 필요」 · 2줄', [await rowState('M 후보 고름'), await needN()]);

        console.log('── 손으로 고친 뒤 다시 후보 고름 → 저장 = 다시 확인함');
        await openRow('M 후보 고름'); await p.click('#om-card [data-cact="addrset"][data-v="0"]'); await p.waitForTimeout(150); await save();
        ok(byNm('M 후보 고름').addr_ok.raw === byNm('M 후보 고름').cells[8].trim(), 'M 다시 후보 고름·저장 = 다시 확인함', byNm('M 후보 고름').addr_ok);
        ok(pe.length === 0, 'pageerror·콘솔 오류 0', pe);
        await ctx.close();
    } catch (e) { failN++; console.log('  ❌ 실행 오류', e && e.stack || e); }
    await browser.close(); srv.close();
    console.log(`\n합계 ${pass}/${pass + failN}`); process.exit(failN ? 1 : 0);
})();
