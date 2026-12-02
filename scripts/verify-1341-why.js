// #1341 검증 — 에이전트 오피스 맨 위 까닭 띠(#ao-why-bar · 메뉴 배지가 무엇 때문인지) · 가짜 서버 · 실DB 0 · 외부 호출 0
//   가짜 서버·자료 = verify-1235-today.js 의 것(실제 today-summary.js 모듈 + public/ 그대로)을 떼어 씀 · 메모함 자료만 갈아 끼움(S.memoFn)
//   ① 순수: today-rules.js memoBadgeText·memoLbText = 옮기기 전 식(HEAD ao-ordermemo.js 에서 떼어 실행) — 모든 조합 같은 글
//   ② 서버: why.memo 길이 = counts.memo · 번호는 끝 4자리만(전체 번호·이름·주소 글 없음) · 0줄·서버 실패 null · 30줄 상한
//   ③ 화면: 띠 줄 수 = 배지의 메모함 몫 · 띠 글 = 메모함 줄 위 배지 글 · 누르면 그 줄 · 승인 한 줄(대표만) · 6줄 이상 접기 · 메모함에서 다시 읽으면 띠 바로 맞음
//      390(tap)·760(tap)·1280 · 넘침·누름 44·pageerror · 야간 그림 1장 → ~/.akkome/wip-1341/shots/(저장소 밖)
//   사용: node scripts/verify-1341-why.js   (PORT1341 로 포트 · 기본 3461)
'use strict';
const path = require('path'), fs = require('fs'), { execSync } = require('child_process');
const ROOT = path.join(__dirname, '..');
const express = require(path.join(ROOT, 'node_modules/express'));
const { chromium } = require(path.join(ROOT, 'node_modules/playwright'));
const R = require(path.join(ROOT, 'public/today-rules.js'));
const OUT = path.join(require('os').homedir(), '.akkome', 'wip-1341', 'shots'); fs.mkdirSync(OUT, { recursive: true });
const PORT = Number(process.env.PORT1341 || 3461), B = 'http://127.0.0.1:' + PORT;
let pass = 0, fail = 0; const ok = (c, t, d) => { c ? pass++ : fail++; console.log((c ? '  ✅ ' : '  ❌ ') + t + (c || d == null ? '' : ' — ' + (typeof d === 'string' ? d : JSON.stringify(d)).slice(0, 700))); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const today = R.kstToday(), addD = n => new Date(Date.parse(today + 'T00:00:00Z') + n * 86400e3).toISOString().slice(0, 10);

// ── verify-1235-today.js 의 가짜 서버 구간을 떼어 씀(메모함 자료만 갈아 끼울 수 있게 한 줄 덧댐)
let SRC = fs.readFileSync(path.join(__dirname, 'verify-1235-today.js'), 'utf8').split('\r\n').join('\n');
SRC = SRC.slice(SRC.indexOf('// ── 가짜 서버'), SRC.indexOf('async function apiCheck()'));
if (SRC.split('function memoEntries() {').length !== 2) throw new Error('verify-1235 구조가 바뀜');
SRC = SRC.replace('function memoEntries() {', 'function memoEntries() { if (S.memoFn) return S.memoFn();');
const F = new Function('require', 'path', 'ROOT', 'express', 'PORT', 'today', 'addD', 'R', SRC + '\nreturn { USERS, S, setMode, startServer, memoEntries };')(require, path, ROOT, express, PORT, today, addD, R);
const { USERS, S, setMode, startServer } = F;

// ── 가짜 메모함 자료(이름·번호 전부 가짜) : 분기 한 벌
const TEL = id => '010-2696-' + String(4000 + id);
const L = (id, badge, more) => Object.assign({ id, entry_id: 1, kind: 'line', key: TEL(id), line: TEL(id) + ' S사이즈로 네이버', note: 'S사이즈로', plat: '네이버', sure: true, state: 'open', check_why: [], missing: [], ship_date: null, boxes: null, checked: null }, badge ? { badge } : {}, more || {});
const IND = (id, badge, more) => L(id, badge, Object.assign({ line: TEL(id) + ' 입력o삭제x 네이버', note: '입력o삭제x' }, more || {}));
const ENT = rows => [{ id: 1, created_at: new Date().toISOString(), created_by: '시험', source: 'manual', tags: [], raw: '', rows }];
const SETS = {
    one: () => ENT([IND(1, { state: 'short', n: 0, m: 41 }), L(2, { kind: 'line', state: 'ok', t: '매칭완료' }), L(3, null)]),   // 대표 사례 꼴 = 입력삭제 0/41
    mix: () => ENT([
        IND(1, { state: 'short', n: 0, m: 41 }),
        L(2, { kind: 'line', state: 'fail', why: '귤 로얄과 주문 없음' }),
        IND(3, { state: 'over', n: 3, m: 2 }),
        IND(4, { state: 'ok', n: 2, m: 2, unsure: 1 }),
        L(5, { kind: 'line', state: 'ok', t: '매칭완료' }),
        IND(6, { state: 'personal', n: 1, m: 1 }),
        IND(7, { state: 'unknown', n: 1 }),
        L(8, { kind: 'line', state: 'fail', why: '주문 01026964008 그 주문이 발송 전 주문에 없어요' }, { checked: { buyer: '010-7777-1234', plat: '네이버' } }),   // 사유 글 안 긴 숫자 = 가림 · 끝 4자리 = 구매자 번호
    ]),
    many: () => ENT(Array.from({ length: 8 }, (_, i) => IND(i + 1, { state: 'short', n: i, m: 10 }))),
    huge: () => ENT(Array.from({ length: 34 }, (_, i) => IND(i + 1, { state: 'short', n: 0, m: 2 }))),
    zero: () => ENT([L(2, { kind: 'line', state: 'ok', t: '매칭완료' }), IND(6, { state: 'ok', n: 1, m: 1 })]),
};
const use = name => { S.memoFn = SETS[name]; setMode('normal'); };

// ── ① 순수: 옮기기 전 식(HEAD ao-ordermemo.js)과 같은 글
function pure() {
    console.log('\n① 공용 배지 글 = 옮기기 전 식(HEAD ao-ordermemo.js 에서 떼어 실행)');
    const H = execSync('git show HEAD:public/ao-ordermemo.js', { cwd: ROOT, maxBuffer: 64 << 20 }).toString().split('\r\n').join('\n');
    const a = H.indexOf('    function badgeText(b) {'), b = H.indexOf('    const badgeK = b =>', a), mdL = H.split('\n').find(l => l.trim().startsWith('const md = d =>')), lbT = H.split('\n').find(l => l.trim().startsWith('const LB_K = ')), lbF = H.split('\n').find(l => l.trim().startsWith('const lbText = lb =>'));
    if (a < 0 || b < 0 || !mdL || !lbT || !lbF) throw new Error('HEAD ao-ordermemo.js 에서 옛 식을 못 찾음');
    const OLD = new Function(mdL + '\n' + H.slice(a, b) + '\n' + lbT + '\n' + lbF + '\nreturn { badgeText, lbText };')();
    const states = ['allnormal', 'normal_later', 'normal_split', 'sent_split', 'personal', 'unknown', 'pre', 'ok', 'split', 'short', 'over', 'weird', undefined];
    let n = 0, bad = 0, first = null;
    for (const state of states) for (const later of [0, 2, undefined]) for (const later_date of [null, '2026-12-04']) for (const unsure of [0, 1]) for (const normal of [0, 2, undefined]) for (const fl of [0, 1, 2, 3]) {
        const x = { state, n: 3, m: 5, later, later_date, unsure, normal, ship_now: fl === 1, service: fl === 2 ? 1 : 0, item_diff: fl === 3 };
        n++; if (R.memoBadgeText(x) !== OLD.badgeText(x)) { bad++; first = first || [x, R.memoBadgeText(x), OLD.badgeText(x)]; }
    }
    ok(bad === 0 && R.memoBadgeText(null) === OLD.badgeText(null), `입력삭제 배지 글 ${n}조합 같음`, first);
    let m = 0, bad2 = 0;
    for (const state of ['ok', 'fail', 'unknown', 'x', undefined]) for (const t of [undefined, '', '네이버 2박스']) { const lb = { kind: 'line', state, t }; m++; if (R.memoLbText(lb) !== OLD.lbText(lb)) bad2++; }
    ok(bad2 === 0, `줄 배지 글 ${m}조합 같음`);
    const rows = SETS.mix()[0].rows, w = R.memoWhyList(SETS.mix());
    ok(w.n === rows.filter(R.memoRowBad).length && w.n === 5 && w.list.length === 5, '까닭 줄 수 = 빨강 줄 수(같은 걸음) · 섞인 자료 5줄(모자람·줄 실패·초과·확인 줄 있는 완료·줄 실패)', w);
    ok(w.list[0].text === '입력삭제 0/41 · 41박스 모자람' && w.list[0].tail === '4001' && w.list[1].text === '확인필요 · 귤 로얄과 주문 없음', '글 꼴 = 「입력삭제 0/41 · 41박스 모자람」 · 「확인필요 · 사유」 · 끝 4자리', w.list.slice(0, 2));
    ok(w.list[4].tail === '1234' && !/\d{7,}/.test(w.list[4].text) && /…/.test(w.list[4].text), '고객정보수정 줄 = 구매자 번호 끝 4자리 · 사유 글 안 긴 숫자 가림', w.list[4]);
    ok(JSON.stringify(Object.keys(w.list[0]).sort()) === '["id","kind","tail","text"]', '줄에 담는 것 = id·kind·text·tail 뿐(번호 전체·이름·주소 없음)');
    const h = R.memoWhyList(SETS.huge()); ok(h.n === 34 && h.list.length === 30, '34줄 = 숫자 34 · 까닭 줄은 30줄까지');
}

async function apiCheck() {
    console.log('\n② 서버(실제 today-summary.js)');
    const get = tok => new Promise(r => require('http').get({ host: '127.0.0.1', port: PORT, path: '/api/today-summary', headers: { authorization: 'Bearer ' + tok } }, s => { let b = ''; s.on('data', d => b += d); s.on('end', () => r({ raw: b, j: JSON.parse(b) })); }));
    use('mix'); let d = await get('owner');
    ok(d.j.ok && d.j.counts.memo === 5 && Array.isArray(d.j.why.memo) && d.j.why.memo.length === 5, 'why.memo 줄 수 = counts.memo(5)', d.j.why);
    ok(!/010-?2696|01026964|7777/.test(d.raw) && !/S사이즈로|입력o삭제x/.test(d.raw), '응답 글에 번호 전체·메모 원문 없음(끝 4자리만)');
    d = await get('staff'); ok(d.j.counts.memo === 5 && d.j.why.memo.length === 5 && d.j.counts.appr === null, '직원 = 메모함 까닭 같음 · 승인 null');
    d = await get('acct'); ok(JSON.stringify(d.j.counts) === '{}' && !d.j.why, '세무사 = 빈 값(까닭 없음)');
    use('zero'); d = await get('owner'); ok(d.j.counts.memo === 0 && Array.isArray(d.j.why.memo) && d.j.why.memo.length === 0, '빨강 줄 0 = 0 · 빈 목록');
    use('huge'); d = await get('owner'); ok(d.j.counts.memo === 34 && d.j.why.memo.length === 30, '34줄 = counts 34 · why 30줄');
    S.memoFn = null; setMode('normal', false, true); d = await get('owner'); ok(d.j.counts.memo === null && d.j.why.memo === null, '메모함 못 읽음 = memo null · why null(0 과 구분)'); setMode('normal');
    S.mode = 'off'; d = await get('owner'); ok(d.j.off === true && !d.j.why, '끔 = { off:true }'); setMode('normal');
}

async function main() {
    pure();
    const srv = await startServer();
    await apiCheck();
    const br = await chromium.launch(), errs = [];
    const page = async (who, w, theme) => {
        const touch = w < 900, cx = await br.newContext({ viewport: { width: w, height: 900 }, ...(touch ? { isMobile: w < 500, hasTouch: true } : {}) });
        await cx.addInitScript(([u, th]) => { localStorage.setItem('jwt_token', u.k); localStorage.setItem('jwt_user', JSON.stringify(u.u)); localStorage.setItem('akm_ao_theme', th); }, [{ k: who, u: USERS[who] }, theme || 'light']);
        const pg = await cx.newPage(); pg.on('pageerror', e => errs.push(who + '/' + w + ' ' + e.message));
        await pg.goto(B + '/', { waitUntil: 'load' }); await sleep(2500);
        await pg.evaluate(() => switchPage('agent-office')); await sleep(900);
        return { cx, pg, touch, hit: async sel => { const l = pg.locator(sel).first(); await l.scrollIntoViewIfNeeded(); if (touch) await l.tap(); else await l.click(); } };
    };
    const bar = pg => pg.evaluate(() => { const b = document.getElementById('ao-why-bar'); if (!b) return null; const R = e => e.getBoundingClientRect();
        return { before: b.nextElementSibling && b.nextElementSibling.id, rows: [...b.querySelectorAll('.ao-why')].map(x => ({ k: x.dataset.aowhy, id: x.dataset.id, t: x.querySelector('.ss-why-t').textContent, s: x.querySelector('.ss-why-go').textContent, h: Math.round(R(x).height), right: Math.round(R(x).right) })), more: (b.querySelector('.ao-why-more') || {}).textContent || null, moreH: b.querySelector('.ao-why-more') ? Math.round(R(b.querySelector('.ao-why-more')).height) : null, sw: document.documentElement.scrollWidth, iw: innerWidth, vis: !!b.offsetParent }; });
    const badge = pg => pg.evaluate(() => { const b = document.querySelector('.nav-item[data-page="agent-office"] .nav-badge'); return b ? b.textContent : null; });
    const memoRed = pg => pg.evaluate(() => [...document.querySelectorAll('#om-list .om-ml')].filter(li => li.querySelector('.om-ml-l.c-bad')).map(li => ({ id: li.dataset.id, pills: [...li.querySelectorAll('.om-ml-h .om-pill')].map(x => x.textContent.trim()), aria: (li.querySelector('.om-badge') || { getAttribute: () => '' }).getAttribute('aria-label') || '', flash: li.classList.contains('om-flash'), inView: (() => { const r = li.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; })() })));
    const closeMemo = async pg => { await pg.evaluate(() => { if (window.AkmOrderMemo && window.AkmOrderMemo.isOpen()) window.AkmOrderMemo.close(); }); await sleep(500); };
    try {
        for (const w of [390, 760, 1280]) {
            console.log(`\n③ 화면 · 폭 ${w} · 대표 · 섞인 자료(빨강 5 + 승인 2)`);
            use('mix'); let X = await page('owner', w); let b = await bar(X.pg), bg = await badge(X.pg);
            ok(b && b.vis && b.before === 'ao-desk-root', '띠가 에이전트 오피스 맨 위(창구 화면 바로 앞)에 보임', b);
            const memoRows = b ? b.rows.filter(x => x.k === 'memo') : [];
            ok(memoRows[0].t === '발주 메모함 · 입력삭제 0/41 · 41박스 모자람' && /번호 끝 4001 · 눌러서 그 줄로/.test(memoRows[0].s), '첫 줄 글 = 「발주 메모함 · 입력삭제 0/41 · 41박스 모자람」 · 「번호 끝 4001 · 눌러서 그 줄로」', memoRows[0]);
            ok(b.more === '1줄 더 보기' && b.rows.length === 5 && b.rows[0].k === 'appr' && b.rows[0].t === '승인 대기 2건', '6줄(승인 1 + 메모 5) = 5줄 + 「1줄 더 보기」 · 접힌 채로도 승인 줄이 맨 위에 보임', { n: b.rows.length, more: b.more, first: b.rows[0] });
            ok(b.rows.every(x => x.h >= 44) && b.moreH >= 44 && b.sw <= b.iw && b.rows.every(x => x.right <= b.iw), '누름 44 이상 · 가로 넘침 없음', { h: b.rows.map(x => x.h), moreH: b.moreH, sw: b.sw, iw: b.iw });
            await X.hit('#ao-why-bar .ao-why-more'); await sleep(200); b = await bar(X.pg);
            ok(b.rows.length === 6 && b.more === '접기', '더 보기 = 6줄 다 · 「접기」', { n: b.rows.length, more: b.more });
            { const mr = b.rows.filter(x => x.k === 'memo'), ar = b.rows.filter(x => x.k === 'appr'); ok(bg === '7' && mr.length === 5 && ar.length === 1 && ar[0].t === '승인 대기 2건' && b.rows[0].k === 'appr', '배지 7 = 띠의 메모함 줄 5 + 승인 2건(한 줄 · 맨 위)', { bg, t: b.rows.map(x => x.t) }); }
            if (w === 390) await X.pg.screenshot({ path: path.join(OUT, 'why-390.png') });
            // 띠 글 = 메모함 줄 위 배지 글 · 누르면 그 줄
            await X.hit('#ao-why-bar .ao-why[data-id="3"]'); await sleep(1900);
            const red = await memoRed(X.pg);
            ok(red.length === 5 && red.map(x => x.id).join() === b.rows.filter(x => x.k === 'memo').map(x => x.id).sort((p, q) => red.findIndex(z => z.id === p) - red.findIndex(z => z.id === q)).join(), '메모함 빨강 줄 = 띠의 메모함 줄(같은 줄 번호 5개)', { red: red.map(x => x.id), bar: b.rows.map(x => x.id) });
            const t3 = red.find(x => x.id === '3');
            ok(t3 && t3.flash && t3.inView, '누른 줄(3번)이 화면 안 + 테두리 표시', t3);
            const txt = id => (b.rows.find(x => x.id === id) || {}).t.replace('발주 메모함 · ', '').replace(/^입력삭제 /, '');
            ok(red.filter(x => x.aria).every(x => x.aria.includes(txt(x.id))), '입력삭제 줄 = 띠 글이 메모함 배지 글(aria) 안에 그대로', red.filter(x => x.aria).map(x => [txt(x.id), x.aria]));
            // 메모함이 다시 읽으면(고친 뒤) 띠·배지 바로 맞음 — 서버 60초 한 벌은 안 비움
            S.memoFn = SETS.one; await X.pg.evaluate(() => { window.AkmOrderMemo.close(); }); await sleep(300);
            await X.pg.evaluate(() => window.AkmOrderMemo.open({ noFocus: true })); await sleep(1600);
            b = await bar(X.pg); bg = await badge(X.pg);
            ok(b && b.rows.filter(x => x.k === 'memo').length === 1 && bg === '3', '메모함 줄을 고친 뒤(빨강 5 → 1) 다시 읽자마자 띠 1줄 · 배지 3(서버 캐시 안 기다림)', { bg, t: b && b.rows.map(x => x.t) });
            await closeMemo(X.pg); await sleep(900); b = await bar(X.pg); bg = await badge(X.pg);
            ok(b && b.rows.filter(x => x.k === 'memo').length === 1 && bg === '3', '닫으며 한 번 더 조회해도(서버 옛 값) 화면이 방금 센 값 유지', { bg, n: b && b.rows.length });
            // 승인 줄 → 승인 카드 탭
            await X.hit('#ao-why-bar .ao-why[data-aowhy="appr"]'); await sleep(1500);
            const tab = await X.pg.evaluate(() => { const t = document.querySelector('#desk-tabs .desk-tab[data-tab="all"]'); return t ? t.getAttribute('aria-selected') : null; });
            ok(tab === 'true', '승인 줄 누름 = 「이전 채팅 이력」(승인 카드) 탭', tab);
            await X.cx.close();
        }
        console.log('\n④ 그 밖(390)');
        use('one'); let X = await page('staff', 390); let b = await bar(X.pg);
        ok(b && b.rows.length === 1 && b.rows[0].k === 'memo' && !b.more && await badge(X.pg) === '1', '직원 = 메모함 줄만(승인 줄 없음) · 배지 1 = 띠 1줄', b && b.rows);
        // 일정 띠 「메모함 빨강 줄」 칸 → 첫 빨강 줄로
        await X.pg.evaluate(() => switchPage('schedule')); await sleep(700); await X.hit('#today-band .tb-item[data-ts="memo"]'); await sleep(1900);
        let red = await memoRed(X.pg); ok(red.length === 1 && red[0].flash, '일정 띠 「메모함 빨강 줄」 누름 = 메모함 열림 + 첫 빨강 줄 테두리', red); await X.cx.close();
        use('zero'); S.mode = 'zero'; X = await page('owner', 390); b = await bar(X.pg); ok(b === null && await badge(X.pg) === null, '빨강 0 · 승인 0 = 띠 없음 · 배지 없음'); await X.cx.close(); setMode('normal');
        use('huge'); X = await page('staff', 390); b = await bar(X.pg);
        ok(b && b.rows.length === 5 && b.more === '26줄 더 보기' && await badge(X.pg) === '34', '34줄 = 5줄 + 「26줄 더 보기」(30줄 + 「그 밖 4줄」) · 배지 34', b && { n: b.rows.length, more: b.more });
        await X.hit('#ao-why-bar .ao-why-more'); await sleep(200); b = await bar(X.pg); ok(b.rows.length === 31 && b.rows[30].t === '발주 메모함 · 그 밖 빨강 줄 4줄', '펼침 = 30줄 + 「그 밖 빨강 줄 4줄」', b.rows[30]); await X.cx.close();
        S.memoFn = null; setMode('normal', false, true); X = await page('staff', 390); b = await bar(X.pg); ok(b === null, '메모함 못 읽음(null) = 띠 없음'); await X.cx.close(); setMode('normal');
        S.mode = 'off'; X = await page('owner', 390); b = await bar(X.pg); ok(b === null, '끔(today_summary off) = 띠 없음'); await X.cx.close(); setMode('normal');
        use('mix'); X = await page('acct', 390); b = await bar(X.pg); ok(b === null, '세무사 = 띠 없음'); await X.cx.close();
        use('mix'); X = await page('owner', 390, 'dark'); await sleep(300); await X.pg.screenshot({ path: path.join(OUT, 'why-390-dark.png') });
        const dk = await X.pg.evaluate(() => { const e = document.querySelector('#ao-why-bar .ao-why'), cs = getComputedStyle(e), t = getComputedStyle(e.querySelector('.ss-why-t')); return { bg: cs.backgroundColor, ink: t.color, theme: document.documentElement.getAttribute('data-ao-theme') }; });
        ok(dk.theme === 'dark' && dk.bg !== 'rgb(254, 243, 242)' && !/^rgb\(2[0-9]{2}, 2[0-9]{2}, 2[0-9]{2}\)$/.test(dk.bg), '야간 = 띠 바탕이 어두운 값(밝은 바탕 아님) · 그림 저장', dk); await X.cx.close();
        ok(errs.length === 0, 'pageerror 0', errs);
    } finally { await br.close(); srv.close(); }
    console.log(`\n#1341 까닭 띠: ${pass}/${pass + fail}${fail ? ' · 실패 ' + fail : ''} · 그림 ${OUT}`);
    process.exit(fail ? 1 : 0);
}
main().catch(e => { console.error('멈춤:', e.stack || e); process.exit(2); });
