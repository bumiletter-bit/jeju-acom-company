// #1458 체험 예약 해외 번호 넣기 실클릭(verify-804-ui 틀 그대로 · 가짜 fetch · 서버·실DB·발송 0)
// (틀 원문) #804 체험 예약 창 실클릭 — 시험 페이지(가짜 fetch · 서버·실DB·발송 0) · 폰 390 · 폴드 900 · (PC 1280 · 야간 1)
//   볼 것: 출처 띠(스토어/플레이스) · 보냄 띠·배지 · 달력 「번호 미입력 n건」 알약 → 그 판에서 이름·번호 바로 넣기 → PATCH(name·phone) → 「접수 알림톡 보냈어요」 · 「*」 이름 막기
//          고치기 = 플레이스만 이름·번호 칸 · 「메일 원문」·「예약 취소로」·「확정으로 되돌리기」 없음 · 폰 칸 점(출처 색)
const path = require('path'), fs = require('fs'), os = require('os');
const ROOT = path.join(__dirname, '..'), PUB = path.join(ROOT, 'public').split(path.sep).join('/');
const { chromium } = require(path.join(ROOT, 'node_modules', 'playwright'));
let pass = 0, fail = 0; const ok = (c, m, x) => { c ? pass++ : fail++; console.log((c ? '  ✅ ' : '  ❌ ') + m + (x !== undefined && !c ? ' — ' + JSON.stringify(x).slice(0, 200) : '')); };
const t0 = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10), add = n => new Date(Date.parse(t0 + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const D1 = add(2);
const items = [
    { id: 1, source: 'store', order_no: '2026102038638821', name: '홍길동', phone: '01011112222', visit_date: D1, visit_time: '10:00', exp_count: 2, entry_count: 0, infant_count: 0, status: 'confirmed', date_ok: true, sms_recv_at: '2026-10-21T00:00:00Z', has_raw: false },
    { id: 2, source: 'place', order_no: '1384820445', name: '박*현', phone: null, visit_date: D1, visit_time: '11:00', exp_count: 2, entry_count: 1, infant_count: 0, status: 'confirmed', date_ok: true, has_raw: true },
    { id: 3, source: 'place', order_no: '1384820446', name: '최*리', phone: null, visit_date: D1, visit_time: '13:30', exp_count: 1, entry_count: 0, infant_count: 0, status: 'confirmed', date_ok: true, has_raw: true },
    { id: 5, source: 'place', order_no: '1384820447', name: '박*현', phone: null, visit_date: add(5), visit_time: '10:30', exp_count: 1, entry_count: 0, infant_count: 0, status: 'confirmed', date_ok: true, has_raw: true },   // #806 동명이인(다른 날)
    { id: 4, source: 'place', name: '정하늘', phone: '01033334444', contact_at: '2026-10-21T00:00:00Z', sms_recv_at: '2026-10-21T00:00:00Z', visit_date: D1, visit_time: '15:00', exp_count: 1, entry_count: 0, infant_count: 0, status: 'confirmed', date_ok: true, has_raw: true },
];
const html = `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="file:///${PUB}/theme.css"><link rel="stylesheet" href="file:///${PUB}/ao-dark.css"><link rel="stylesheet" href="file:///${PUB}/ao-exp.css">
<style>body{margin:0;font-family:"Pretendard","Malgun Gothic",sans-serif;background:#EEF0F4}</style></head><body>
<script>
window.__calls = []; window.__toasts = [];
const DATA = ${JSON.stringify({ items })};
localStorage.setItem('jwt_token', 'x'); localStorage.setItem('jwt_user', JSON.stringify({ role: 'user', name: '직원' }));
window.showToast = m => { window.__toasts.push(m); };
window.fetch = async (url, o) => {
  o = o || {}; window.__calls.push((o.method || 'GET') + ' ' + url + (o.body ? ' ' + o.body : ''));
  const J = (b, s) => new Response(JSON.stringify(b), { status: s || 200, headers: { 'Content-Type': 'application/json' } });
  const u = new URL(url, 'http://x/'), p = u.pathname;
  if (p === '/api/agent-office/experience') return J({ from: u.searchParams.get('from'), to: u.searchParams.get('to'), items: DATA.items, summary: { today: 0, tomorrow: 0, need_check: 0 }, settings_view: { sms_enabled: true, alimtalk: true } });
  const m = /^\\/api\\/agent-office\\/experience\\/(\\d+)$/.exec(p);
  if (m && o.method === 'PATCH') { const it = DATA.items.find(x => x.id == m[1]); const b = JSON.parse(o.body);
    if (('name' in b || 'phone' in b) && it.source !== 'place') return J({ error: '스토어 예약의 이름·번호는 주문 정보 그대로예요' }, 400);
    const nm = 'name' in b ? b.name : it.name; if (/\\*/.test(nm || '') && (b.phone || it.phone)) return J({ error: '이름에 *' }, 400);
    Object.assign(it, b); let sent = null; if (b.phone && it.source === 'place') { it.contact_at = 'now'; if (b.phone[0] === '+') { it.sms_skip = 'foreign'; sent = 'skip:foreign'; } else { it.sms_recv_at = 'now'; sent = 'sent'; } }
    return J({ ok: true, item: it, sent }); }
  return J({ error: 'no mock ' + p }, 404);
};
</script><script src="file:///${PUB}/ao-exp.js"></script></body></html>`;
const OUT = fs.mkdtempSync(path.join(os.tmpdir(), 'v1458-')); const page = path.join(OUT, 'ui1458.html'); fs.writeFileSync(page, html);
(async () => {
    const br = await chromium.launch();
    try {
        for (const [w, h, mob] of [[390, 844, true], [1280, 900, false]]) {
            const tag = String(w);
            const ctx = await br.newContext({ viewport: { width: w, height: h }, isMobile: mob, hasTouch: mob });
            const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', e => errs.push(String(e).slice(0, 140)));
            await pg.goto('file:///' + page.split(path.sep).join('/'));
            await pg.evaluate(() => window.AkmExp.open()); await pg.waitForSelector('.xp-cell', { timeout: 5000 }); await pg.waitForTimeout(500);
            const pill = pg.locator('#xp-nophone'); if (mob) await pill.tap(); else await pill.click();
            await pg.waitForSelector('#xp-panel:not([hidden]) .xp-quick', { timeout: 5000 });
            const ph = pg.locator('#xp-q-phone-2');
            // 숫자 자판으로 한 글자씩(대표 폰 화면 = 886… 으로 침)
            await ph.click(); await pg.keyboard.type('886909559377', { delay: 20 });
            ok(await ph.inputValue() === '+886909559377', `[${tag}] 886… 으로 치면 칸에 +886909559377(잘리지 않음)`, await ph.inputValue());
            await pg.fill('#xp-q-name-2', 'Leon chen');
            await pg.locator('#xp-panel .xp-row[data-id="2"] [data-act="qsave"]').click(); await pg.waitForTimeout(800);
            const call = await pg.evaluate(() => window.__calls.filter(c => c.startsWith('PATCH')).slice(-1)[0]);
            ok(/experience\/2 /.test(call || '') && /"phone":"\+886909559377"/.test(call || '') && /"name":"Leon chen"/.test(call || ''), `[${tag}] PATCH = 이름 + 번호 「+886…」`, call);
            ok((await pg.evaluate(() => window.__toasts.slice(-1)[0])) === '저장했어요 · 해외 번호라 안내 문자는 안 나가요', `[${tag}] 토스트 = 해외 번호라 안내 문자 안 나감`, await pg.evaluate(() => window.__toasts.slice(-1)[0]));
            ok(await pg.locator('#xp-panel .xp-row').count() === 2 && /번호 미입력 2건/.test(await pill.textContent()), `[${tag}] 넣은 건은 「번호 미입력」에서 빠짐(2건 남음)`);
            // 틀린 꼴은 종전대로 막음(요청 0) · 국내 번호는 종전 그대로
            const c0 = await pg.evaluate(() => window.__calls.filter(c => c.startsWith('PATCH')).length);
            await pg.fill('#xp-q-name-3', '최유리'); await pg.locator('#xp-q-phone-3').click(); await pg.keyboard.type('1012345678', { delay: 10 });
            await pg.locator('#xp-panel .xp-row[data-id="3"] [data-act="qsave"]').click(); await pg.waitForTimeout(300);
            { const n1 = await pg.evaluate(() => window.__calls.filter(c => c.startsWith('PATCH')).length), t1 = await pg.evaluate(() => window.__toasts.slice(-1)[0]), er = await pg.locator('#xp-q-phone-3-err').isVisible().catch(() => false); ok(n1 === c0 && (er || /010 으로 시작/.test(t1)), `[${tag}] 0 빠뜨린 국내 번호 꼴(10…) = 막음(저장 요청 0 · 칸 밑 안내 또는 토스트)`, [n1, c0, er, t1]); }   // 칸을 떠날 때 칸 밑 안내가 먼저 떠 단추가 밀리면 토스트 없이 칸 밑 안내만(종전 국내 번호 오타 때와 같은 동작)
            await pg.fill('#xp-q-phone-3', ''); await pg.locator('#xp-q-phone-3').click(); await pg.keyboard.type('01055556666', { delay: 10 });
            ok(await pg.locator('#xp-q-phone-3').inputValue() === '010-5555-6666', `[${tag}] 국내 번호 = 종전 꼴 010-5555-6666`, await pg.locator('#xp-q-phone-3').inputValue());
            await pg.locator('#xp-panel .xp-row[data-id="3"] [data-act="qsave"]').click(); await pg.waitForTimeout(800);
            const call3 = await pg.evaluate(() => window.__calls.filter(c => c.startsWith('PATCH')).slice(-1)[0]);
            ok(/experience\/3 /.test(call3 || '') && /"phone":"01055556666"/.test(call3 || ''), `[${tag}] 국내 번호 PATCH = 숫자만(종전)`, call3);
            // 날짜 판 = 해외 번호 배지 · 번호 글
            await pg.evaluate(() => { const c = document.querySelector('[data-act="close-panel"]'); if (c) c.click(); }); await pg.waitForTimeout(300);
            const cell = pg.locator(`.xp-cell[data-day="${D1}"]`); if (mob) await cell.tap(); else await cell.click();
            await pg.waitForSelector('#xp-panel:not([hidden]) .xp-row', { timeout: 5000 });
            const t2 = await pg.locator('#xp-panel .xp-row[data-id="2"]').textContent();
            ok(/해외 번호/.test(t2) && /\+886909559377/.test(t2) && !/번호 미입력/.test(t2), `[${tag}] 줄 = 「해외 번호」 배지 + 번호 그대로`, t2.replace(/\s+/g, ' ').slice(0, 120));
            ok(await pg.locator('#xp-panel .xp-row[data-id="2"] a.xp-tel').getAttribute('href') === 'tel:+886909559377', `[${tag}] 전화 걸기 링크 = tel:+886…`);
            const ov = await pg.locator('#xp-panel .xp-panel-b').evaluate(e => e.scrollWidth - e.clientWidth); ok(ov <= 0, `[${tag}] 판 가로 넘침 0`, ov);
            ok(errs.length === 0, `[${tag}] 화면 오류 0`, errs);
            await ctx.close();
        }
    } finally { await br.close(); }
    console.log(`\n결과 ${pass}/${pass + fail}`); process.exit(fail ? 1 : 0);
})().catch(e => { console.error('ERR', e); process.exit(1); });
