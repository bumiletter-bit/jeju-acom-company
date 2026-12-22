// #1509 검증 — [문자 보내기](새 문자 판) 보내기 옆 CS문구함 단추
//   🔴 실DB·실서버·문자 발송 0 · 가짜 서버(scripts/_mock-610.js · 진짜 index.html·앱 공통 CSS 전부) + Playwright · 문구는 지어낸 글 · [보내기]는 누르지 않음(/api/sms/send 호출 0 확인)
//   실행: node scripts/verify-1509-new-sms-phrase.js   (포트 PORT1509 또는 3462 · 다른 Playwright 검증과 동시에 돌리지 말 것)
'use strict';
const path = require('path');
const { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..');
let pass = 0, fail = 0;
const ok = (c, m, d) => { c ? pass++ : fail++; console.log((c ? '  ✅ ' : '  ❌ ') + m + (!c && d !== undefined ? ' — ' + String(typeof d === 'string' ? d : JSON.stringify(d)).slice(0, 500) : '')); };
const P1 = Number(process.env.PORT1509 || 3462), B1 = 'http://localhost:' + P1;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const post = (b, p, body) => fetch(b + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) }).then(r => r.json());
const VW = [{ w: 390, h: 844, phone: true }, { w: 720, h: 900, phone: true }, { w: 1280, h: 800, phone: false }];
const FAKE = { cats: [{ id: 'ca', name: '맛·반품', order: 0 }, { id: 'cb', name: '감사 인사', order: 1 }], items: [{ id: 'pa', cat: 'ca', order: 0, title: '시험 회수', text: '시험 문구 가나다' }, { id: 'pb', cat: 'cb', order: 1, title: '', text: '시험 감사 글' }] };
const NO = '010-5555-0199';   // 지어낸 번호(가짜 서버에만)

(async () => {
    const s1 = spawn(process.execPath, [path.join(ROOT, 'scripts/_mock-610.js'), String(P1)], { stdio: ['ignore', 'ignore', 'inherit'] });
    let up = false; for (let i = 0; i < 40 && !up; i++) { await sleep(250); try { up = (await fetch(B1 + '/__mock/log')).ok; } catch (e) { /* 아직 */ } }
    const { chromium } = require(path.join(ROOT, 'node_modules', 'playwright')); const browser = await chromium.launch();
    try {
        if (!up) throw new Error('가짜 서버가 안 떴어요');
        for (const v of VW) {
            const L = `[${v.w}]`;
            const ctx = await browser.newContext(Object.assign({ viewport: { width: v.w, height: v.h }, serviceWorkers: 'block', reducedMotion: 'reduce' }, v.phone ? { isMobile: true, hasTouch: true } : {}));
            let sends = 0, admin = false;
            await ctx.route('**/api/agent-office/reply-phrases', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(Object.assign({ ok: true }, FAKE, { can_edit: admin })) }));
            await ctx.route('**/api/sms/send', route => { sends++; return route.fulfill({ status: 500, contentType: 'application/json', body: '{"ok":false,"error":"검증에서는 안 보냄"}' }); });
            const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', e => errs.push(String(e)));
            const act = sel => v.phone ? pg.tap(sel) : pg.click(sel);
            await pg.goto(B1 + '/', { waitUntil: 'domcontentloaded' });
            await pg.evaluate(() => { localStorage.setItem('jwt_token', 'mock.token.610'); localStorage.setItem('jwt_user', JSON.stringify({ id: 8, name: '시험직원', position: '대리', role: 'user' })); localStorage.setItem('akm_last_page', 'agent-office'); localStorage.removeItem('akm_ao_theme'); });
            await pg.reload({ waitUntil: 'networkidle' }).catch(() => { }); await pg.waitForTimeout(1600);
            await post(B1, '/__mock/reset'); await post(B1, '/__mock/set', { draftMs: 300, draftNo: false });
            await pg.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await pg.waitForTimeout(900);
            if (await pg.evaluate(() => { const m = document.getElementById('desk-plus'); return !!m && m.hidden; })) { await pg.click('#desk-plus-btn'); await pg.waitForTimeout(200); }
            await pg.click('#desk-sms-now'); await pg.waitForTimeout(900);

            // ── 종전 대화 답 칸 단추(무회귀 1종) ──
            await pg.locator('#sms-list .sms-item[data-id="6"] > .sms-row').click({ timeout: 5000 });
            await pg.waitForSelector('#sms-phrase', { timeout: 6000 }); await pg.waitForTimeout(400);
            const oldBtn = await pg.evaluate(() => { const b = document.getElementById('sms-phrase'), r = b.getBoundingClientRect(), c = getComputedStyle(b); return { w: Math.round(r.width), h: Math.round(r.height), bg: c.backgroundColor, col: c.color, bd: c.borderTopColor, txt: b.textContent, fs: c.fontSize }; });
            await pg.fill('#sms-text', ''); await act('#sms-phrase'); await pg.waitForSelector('#akm-ph:not([hidden]) .akm-ph-item');
            await act('#akm-ph .akm-ph-item[data-id="pb"]'); await pg.waitForTimeout(250);
            ok(await pg.inputValue('#sms-text') === '시험 감사 글' && await pg.evaluate(() => document.getElementById('akm-ph').hidden), `${L} 종전 답 칸 CS문구함 = 전과 같이 들어가고 닫힘`);
            await pg.fill('#sms-text', '');
            if (v.phone) { await pg.evaluate(() => document.getElementById('sms-th-back').click()); await pg.waitForTimeout(400); }

            // ── 새 문자 판 ──
            await pg.evaluate(() => document.getElementById('sms-new').click()); await pg.waitForSelector('#sms-newbox #sms-new-phrase', { timeout: 5000 }); await pg.waitForTimeout(300);
            const m = await pg.evaluate(() => {
                const box = id => { const n = document.getElementById(id), r = n.getBoundingClientRect(), c = getComputedStyle(n); return { x: Math.round(r.left), t: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height), r: Math.round(r.right), bg: c.backgroundColor, col: c.color, bd: c.borderTopColor, txt: n.textContent, fs: c.fontSize, over: n.scrollWidth - n.clientWidth, dis: n.disabled }; };
                const row = document.getElementById('sms-new-send').closest('.sms-reply-row');
                return { ph: box('sms-new-phrase'), send: box('sms-new-send'), rowOver: row.scrollWidth - row.clientWidth, page: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth), vw: innerWidth };
            });
            ok(m.ph.txt === 'CS문구함' && m.ph.r <= m.send.x && Math.abs(m.ph.t - m.send.t) <= 1 && Math.abs(m.ph.h - m.send.h) <= 1, `${L} 단추 = 「CS문구함」 · 보내기 왼쪽 · 같은 줄·같은 높이`, m);
            ok(m.ph.h >= 44 && m.ph.over <= 0 && m.rowOver <= 0 && m.page <= m.vw, `${L} 높이 44 이상 · 글 안 잘림 · 줄·화면 넘침 0`, m);
            ok(m.ph.bg === oldBtn.bg && m.ph.col === oldBtn.col && m.ph.bd === oldBtn.bd && m.ph.fs === oldBtn.fs, `${L} 모양 = 답 칸 단추와 같은 색·글 크기`, { new: m.ph, old: oldBtn });
            ok(m.send.dis === true && m.ph.dis === false, `${L} 처음 = 보내기 꺼짐 · CS문구함 켜짐`);

            await pg.fill('#sms-new-phone', NO); await pg.evaluate(() => document.getElementById('sms-new-text').focus()); await pg.waitForTimeout(200);
            await act('#sms-new-phrase'); await pg.waitForSelector('#akm-ph:not([hidden]) .akm-ph-item');
            const pos = await pg.evaluate(() => { const el = document.getElementById('akm-ph'), card = el.querySelector('.akm-ph-card'), r = card.getBoundingClientRect(), b = document.getElementById('sms-new-phrase').getBoundingClientRect(), bx = document.getElementById('sms-newbox').getBoundingClientRect();
                return { sheet: el.classList.contains('is-sheet'), pop: el.classList.contains('is-pop'), top: Math.round(r.top), bottom: Math.round(r.bottom), left: Math.round(r.left), right: Math.round(r.right), h: Math.round(r.height), btnTop: Math.round(b.top), boxL: Math.round(bx.left), boxR: Math.round(bx.right), vw: innerWidth, vh: innerHeight, exp: document.getElementById('sms-new-phrase').getAttribute('aria-expanded'), edit: !!document.getElementById('akm-ph-edit') }; });
            if (pos.sheet) ok(pos.bottom >= pos.vh - 1 && pos.left <= 1 && pos.right >= pos.vw - 1 && pos.h >= 200, `${L} 문구 판 = 아래에서 올라오는 판(폭 가득)`, pos);
            else ok(pos.pop && pos.bottom <= pos.btnTop && pos.top >= 0 && pos.left >= pos.boxL - 1 && pos.right <= pos.boxR + 1 && pos.h >= 160, `${L} 문구 판 = 단추 위로 펼침 · 새 문자 칸 안 · 화면 안`, pos);
            ok(pos.exp === 'true' && pos.edit === false, `${L} 열림 표시 · 직원 = [문구 편집] 없음`, pos);

            // Esc = 문구 판만 닫힘 · 새 문자 판·번호·글 그대로
            await pg.keyboard.press('Escape'); await pg.waitForTimeout(350);
            ok(await pg.evaluate(() => document.getElementById('akm-ph').hidden && !!document.getElementById('sms-newbox')) && await pg.inputValue('#sms-new-phone') === NO, `${L} Esc = 문구 판만 닫힘 · 새 문자 판·번호 그대로`);

            // 고르기 → 칸에 들어감 · 글자 수 · 보내기 켜짐 · 적던 글 기억
            await act('#sms-new-phrase'); await pg.waitForSelector('#akm-ph:not([hidden]) .akm-ph-item'); await act('#akm-ph .akm-ph-item[data-id="pa"]'); await pg.waitForTimeout(300);
            const a1 = await pg.evaluate(() => ({ v: document.getElementById('sms-new-text').value, len: document.getElementById('sms-new-len').textContent, dis: document.getElementById('sms-new-send').disabled, send: document.getElementById('sms-new-send').textContent, closed: document.getElementById('akm-ph').hidden, foc: document.activeElement && document.activeElement.id, exp: document.getElementById('sms-new-phrase').getAttribute('aria-expanded') }));
            ok(a1.v === '시험 문구 가나다' && a1.closed && a1.exp === 'false', `${L} 문구 고름 = 「보낼 글」에 들어가고 판 닫힘(바로 안 보냄)`, a1);
            ok(a1.dis === false && /로 보내기/.test(a1.send) && a1.len && !/Ctrl/.test(a1.len) && a1.foc === 'sms-new-text', `${L} 글자 수 갱신 · 보내기 켜짐 · 커서 = 보낼 글`, a1);
            await act('#sms-new-phrase'); await pg.waitForSelector('#akm-ph:not([hidden]) .akm-ph-item'); await act('#akm-ph .akm-ph-item[data-id="pb"]'); await pg.waitForTimeout(300);
            ok(await pg.inputValue('#sms-new-text') === '시험 문구 가나다\n시험 감사 글', `${L} 글이 있을 때 = 끝에 줄 바꿔 이어 붙음`, await pg.inputValue('#sms-new-text'));

            // 뒤로가기 = 문구 판만 닫힘
            await act('#sms-new-phrase'); await pg.waitForSelector('#akm-ph:not([hidden]) .akm-ph-item'); await pg.goBack().catch(() => { }); await pg.waitForTimeout(500);
            const b1 = await pg.evaluate(() => ({ closed: document.getElementById('akm-ph').hidden, box: !!document.getElementById('sms-newbox'), ph: (document.getElementById('sms-new-phone') || {}).value, ta: (document.getElementById('sms-new-text') || {}).value }));
            ok(b1.closed && b1.box && b1.ph === NO && b1.ta === '시험 문구 가나다\n시험 감사 글', `${L} 뒤로가기 = 문구 판만 닫힘 · 새 문자 판·번호·글 그대로`, b1);
            // 한 번 더 뒤로 = 새 문자 판이 닫힘(겹 순서) · 다시 열면 적던 것 기억
            await pg.goBack().catch(() => { }); await pg.waitForTimeout(500);
            ok(await pg.evaluate(() => !document.getElementById('sms-newbox') && !!document.getElementById('desk-sms')), `${L} 한 번 더 뒤로 = 새 문자 판만 닫힘(문자 창은 남음)`);
            await pg.evaluate(() => document.getElementById('sms-new').click()); await pg.waitForSelector('#sms-newbox'); await pg.waitForTimeout(200);
            ok(await pg.inputValue('#sms-new-text') === '시험 문구 가나다\n시험 감사 글' && await pg.inputValue('#sms-new-phone') === NO, `${L} 다시 열면 문구로 넣은 글·번호 기억(N.text)`);

            // 문구 판이 열린 채 새 문자 판 [×] → 둘 다 닫히고 뒤로가기 칸이 헛돌지 않음(워커1 점검)
            await act('#sms-new-phrase'); await pg.waitForSelector('#akm-ph:not([hidden]) .akm-ph-item');
            await pg.evaluate(() => document.getElementById('sms-new-x').click()); await pg.waitForTimeout(600);
            const c1 = await pg.evaluate(() => ({ ph: document.getElementById('akm-ph').hidden, box: !!document.getElementById('sms-newbox'), st: history.state && history.state.smsWin, k: history.state && history.state.k }));
            ok(c1.ph && !c1.box && c1.st !== 'th', `${L} 문구 판 열린 채 [×] = 문구 판·새 문자 판 둘 다 닫힘 · 기록 맨 위 = 대화 칸 아님`, c1);
            await pg.goBack().catch(() => { }); await pg.waitForTimeout(500);
            const c2 = await pg.evaluate(() => ({ win: (() => { const d = document.getElementById('desk-sms'); return !!d && !!d.offsetParent; })(), st: history.state && history.state.smsWin, url: location.pathname }));
            console.log('     [참고] 그 뒤 뒤로가기 1번 →', JSON.stringify(c2));
            // 관리자 = [문구 편집] 그대로
            admin = true; await pg.evaluate(() => { if (window.AkmPhrases && window.AkmPhrases.invalidate) window.AkmPhrases.invalidate(); });
            ok(sends === 0 && errs.length === 0, `${L} 문자 보내기 호출 0 · 화면 오류 0`, { sends, errs });
            await ctx.close();
        }
    } catch (e) { ok(false, '검증 중 오류', String(e && e.stack || e)); }
    finally { await browser.close().catch(() => { }); try { process.kill(s1.pid); } catch (e) { /* 이미 내려감 */ } }
    console.log(`\n합계 ${pass}/${pass + fail}`);
    process.exit(fail ? 1 : 0);
})();
