// #1366 고충·제보 검증 — ① 서버 라우트(진짜 server.js 를 「실DB 읽기 전용 + 가짜 표만 쓰기」로 기동 = 읽기전용 기동 겸함) ② audit·알림(모듈 따로 장착 · 가짜 함수) ③ 화면(Playwright 실클릭·터치)
//   실행: node scripts/verify-1366-grievance.js   (포트 3461 · PORT1366 로 바꿈 · JWT_SECRET=local1366 · setInterval 차단 · TELEGRAM_NOTIFY=off)
//   실DB 에 남기는 것: 없음 — 가짜 표 grv_t1366 만 만들고 끝에 DROP. 운영 표 grievances 는 건드리지 않는다(시작·끝에 있는지·줄 수를 견줘 단언).
//   그림: SHOT1366=<폴더> 를 주면 직원 접수 화면·대표 처리 화면(0건) PNG 를 그 폴더에 남긴다.
require('dotenv').config();
const path = require('path'), { spawn } = require('child_process'); const jwt = require('jsonwebtoken'); const { Pool } = require('pg'); const ExcelJS = require('exceljs');
const PORT = Number(process.env.PORT1366) || 3461, BASE = 'http://localhost:' + PORT, ROOT = path.join(__dirname, '..'), SECRET = 'local1366', T = 'grv_t1366', SHOT = process.env.SHOT1366 || '';
let pass = 0, fail = 0; const ok = (c, m, d) => { c ? pass++ : fail++; console.log((c ? '  ✅ ' : '  ❌ ') + m + (c || d == null ? '' : ' — ' + String(d).slice(0, 500))); return !!c; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const U = { a: { id: 990701, username: 't1366a', name: '시험직원가', role: 'user', position: '사원' }, b: { id: 990702, username: 't1366b', name: '시험직원나', role: 'user', position: '사원' }, c: { id: 990705, username: 't1366c', name: '시험직원다', role: 'user', position: '사원' },
    admin: { id: 990703, username: 't1366m', name: '시험경리', role: 'admin', position: '과장' }, owner: { id: 990704, username: 't1366o', name: '시험대표', role: 'admin', position: '대표' }, pc: { id: 10, username: 'pc', name: 'pc', role: 'user', position: '' } };
const tok = u => jwt.sign(u, SECRET, { expiresIn: '1h' });
const call = async (u, url, method, body) => { const r = await fetch(BASE + url, { method: method || 'GET', headers: Object.assign(u ? { Authorization: 'Bearer ' + tok(u) } : {}, body ? { 'Content-Type': 'application/json' } : {}), body: body ? JSON.stringify(body) : undefined });
    const ct = r.headers.get('content-type') || ''; if (/spreadsheet/.test(ct)) return { status: r.status, ct, cd: r.headers.get('content-disposition') || '', buf: Buffer.from(await r.arrayBuffer()) }; let j = null; try { j = await r.json(); } catch (_) { } return { status: r.status, body: j || {} }; };
const sub = (u, o) => call(u, '/api/grievance', 'POST', Object.assign({ category: '괴롭힘·성희롱', content: '시험 접수 글 — 원문비밀표식1366', anonymous: true }, o));
// 진짜 server.js 앞에 끼우는 막이: 읽기만 통과 · 쓰기는 가짜 표 이름이 든 것만(그 밖은 빈 결과로 삼킴) · 타이머 0
const PRELOAD = `global.setInterval=()=>({unref(){},ref(){},hasRef(){return false},refresh(){return this}});process.env.ANTHROPIC_API_KEY='';const pg=require('pg'),o=pg.Client.prototype.query,RE=/^\\s*(SELECT|WITH|SHOW|EXPLAIN|BEGIN|COMMIT|ROLLBACK|SET\\s+(?!ROLE)|SAVEPOINT|RELEASE)/i;
pg.Client.prototype.query=function(a,b,c){const t=typeof a==='string'?a:(a&&a.text)||'';const rd=RE.test(t)&&!/\\b(INTO|FOR\\s+UPDATE)\\b/i.test(t.replace(/\\s+/g,' ').slice(0,400));if(rd||t.includes('${T}'))return o.apply(this,arguments);
const f={rows:[],rowCount:0,command:'',fields:[]},cb=typeof c==='function'?c:typeof b==='function'?b:(a&&typeof a.callback==='function'?a.callback:null);if(cb){process.nextTick(()=>cb(null,f));return;}return Promise.resolve(f);};require('./server.js');`;

(async () => {
    const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false }, max: 3 });
    const q = async (s, p) => (await pool.query(s, p)).rows;
    const realState = async () => { const e = (await q(`SELECT to_regclass('public.grievances') IS NOT NULL AS e`))[0].e; return e ? 'rows=' + (await q(`SELECT count(*)::int AS n FROM grievances`))[0].n : 'none'; };
    const real0 = await realState();
    await pool.query(`DROP TABLE IF EXISTS ${T}`);
    const srv = spawn(process.execPath, ['-e', PRELOAD], { cwd: ROOT, env: { ...process.env, JWT_SECRET: SECRET, PORT: String(PORT), GRV_TABLE: T, TELEGRAM_NOTIFY: 'off' }, stdio: ['ignore', 'ignore', 'ignore'] });
    let br, code = 1;
    try {
        let upOk = false; for (let i = 0; i < 90 && !upOk; i++) { await sleep(1000); try { upOk = (await fetch(BASE + '/api/grievance/mine', { headers: { Authorization: 'Bearer ' + tok(U.a) } })).status === 200; } catch (_) { } }
        if (!upOk) throw new Error('서버가 안 떴거나 /api/grievance/mine 이 200 이 아님');
        console.log('⓪ 기동 · 가짜 표');
        ok((await call(U.admin, '/api/version')).status === 200, 'server.js 읽기 전용 기동 → /api/version 200');
        const t0 = await q(`SELECT count(*)::int AS n FROM ${T}`); ok(t0[0].n === 0 && (await realState()) === real0, `가짜 표 ${T} 생김·0줄 · 운영 표 grievances 는 그대로(${real0})`);
        const cols = (await q(`SELECT column_name FROM information_schema.columns WHERE table_name = $1 ORDER BY ordinal_position`, [T])).map(x => x.column_name);
        ok(cols.join(',') === 'id,yr,seq,category,content,anonymous,user_id,user_name,code_hash,status,action_note,reply,history,created_at,closed_at', '표 칸 = 15개 · IP·User-Agent·기기 칸 없음', cols.join(','));

        console.log('① 화면(0건) — 대표 처리 화면 · 직원 접수 화면');
        const { chromium } = require('playwright'); br = await chromium.launch();
        const openPg = async (u, vp, mobile, dark) => { const ctx = await br.newContext(Object.assign({ viewport: vp, serviceWorkers: 'block', reducedMotion: 'reduce', acceptDownloads: true }, mobile ? { isMobile: true, hasTouch: true } : {})); const pg = await ctx.newPage(); const errs = [];
            pg.on('pageerror', e => errs.push(String(e).slice(0, 200))); pg.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|ERR_/.test(m.text())) errs.push('console: ' + m.text().slice(0, 200)); });
            await pg.route('**/api/**', r => { const rq = r.request(), p = new URL(rq.url()).pathname; if (p === '/api/auth/me') return r.fulfill({ json: { id: u.id, username: u.username, name: u.name, position: u.position, color: '#4F46E5', role: u.role, annualLeave: 0, hasSignature: false } });
                if (rq.method() !== 'GET' && !/\/api\/grievance/.test(p)) return r.fulfill({ json: { ok: true } }); return r.continue(); });
            await pg.goto(BASE + '/', { waitUntil: 'domcontentloaded' }); await pg.evaluate(([t, usr, d]) => { localStorage.setItem('jwt_token', t); localStorage.setItem('jwt_user', JSON.stringify(usr)); localStorage.setItem('akm_last_page', 'myinfo'); if (d) localStorage.setItem('akm_ao_theme', 'dark'); else localStorage.removeItem('akm_ao_theme'); }, [tok(u), u, !!dark]);
            await pg.reload({ waitUntil: 'domcontentloaded' }); await pg.waitForFunction(() => window.AkmGrievance && window.AkmRules && window.AkmPayslip && document.querySelector('.page.active'), null, { timeout: 30000 }); await pg.waitForTimeout(1200);
            await pg.evaluate(() => { if (!document.getElementById('page-myinfo').classList.contains('active')) switchPage('myinfo'); }); await pg.waitForTimeout(500);
            return { ctx, pg, errs }; };
        const goTab = async (s, tap) => { const l = s.pg.locator('#myinfo-tabs .ps-tab[data-pstab="grv"]'); if (tap) await l.tap(); else await l.click(); await s.pg.waitForSelector('#grv-send', { timeout: 10000 }); await s.pg.waitForFunction(() => !/불러오는 중/.test(document.getElementById('grv-root').textContent), null, { timeout: 10000 }); await s.pg.waitForTimeout(200); };
        const audit = pg => pg.evaluate(() => { const W = window.innerWidth, root = document.getElementById('page-myinfo'), vis = e => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden'; const all = [...root.querySelectorAll('*')].filter(vis);
            const off = all.filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && (r.right > W + 1 || r.left < -1); }).map(e => e.id || e.className || e.tagName).slice(0, 5);
            const small = [...root.querySelectorAll('#myinfo-tabs button, #myinfo-pane-grv button, #myinfo-pane-grv select, #myinfo-pane-grv input[type="text"], #myinfo-pane-grv textarea, #myinfo-pane-grv label.ps-check')].filter(e => vis(e) && !e.disabled).map(e => [e.id || e.className || e.tagName, Math.round(e.getBoundingClientRect().height)]).filter(x => x[1] < 44);
            const tabs = [...document.querySelectorAll('#myinfo-tabs .ps-tab')].map(b => Math.round(b.getBoundingClientRect().height));
            return { doc: document.documentElement.scrollWidth - W, off, small, tabs }; });
        const clean = a => a.doc <= 0 && a.off.length === 0 && a.small.length === 0 && a.tabs.every(h => h === a.tabs[0]);
        {   // 대표 0건 — PC 1440
            const s = await openPg(U.owner, { width: 1440, height: 1000 });
            const t0 = await s.pg.evaluate(() => [...document.querySelectorAll('#myinfo-tabs .ps-tab')].map(b => b.textContent + (b.classList.contains('active') ? '*' : '')).join('|'));
            ok(t0 === '내 정보*|급여명세서|회사 규정|고충·제보', '탭 [내 정보|급여명세서|회사 규정|고충·제보] · 처음은 내 정보', t0);
            await goTab(s);
            const z = await s.pg.evaluate(() => ({ zero: (document.getElementById('grv-adm-zero') || {}).textContent, exp: !!document.getElementById('grv-export'), panes: ['info', 'pay', 'rules', 'grv'].map(k => !document.getElementById('myinfo-pane-' + k).hidden).join(), notice: document.getElementById('grv-notice').textContent }));
            ok(z.zero === '접수 0건' && z.exp && z.panes === 'false,false,false,true', '대표: 「고충·제보 처리」 칸 = 「접수 0건」 · 엑셀 단추 · 그 판만 보임', JSON.stringify(z).slice(0, 200));
            ok(z.notice === '근로조건, 차별, 괴롭힘·성희롱, 안전, 금품·청탁 등 무엇이든 알려주세요. 익명으로 접수할 수 있고, 회사는 제보한 사람을 찾지 않습니다. 접수나 제보를 이유로 불이익을 주지 않습니다(인사규정 제33조의2). 대표가 당사자인 일은 고용노동부(☎ 1350)에 직접 신고할 수 있습니다.', '맨 위 안내문 = 지시문 글자 그대로');
            const a = await audit(s.pg); ok(clean(a) && s.errs.length === 0, 'PC 1440 대표 0건: 넘침 0 · 틀 밖 0 · 44px · 오류 0', JSON.stringify([a, s.errs]));
            if (SHOT) await s.pg.screenshot({ path: path.join(SHOT, '1366-owner-zero-1440.png'), fullPage: true });
            const ex = await call(U.owner, '/api/grievance/admin/export'); const wb = new ExcelJS.Workbook(); await wb.xlsx.load(ex.buf); const ws = wb.worksheets[0];
            ok(ex.status === 200 && ws.rowCount === 2 && ws.getRow(1).values.slice(1).join('|') === '접수번호|접수일|분류|상태|처리일|조치 요약' && ws.getRow(2).getCell(1).value === '접수 0건', '0건 엑셀 = 머리글 + 「접수 0건」 한 줄');
            await s.ctx.close();
        }
        {   // 직원 접수 화면 — 폰 390
            const s = await openPg(U.a, { width: 390, height: 844 }, true); await goTab(s, true);
            const g = await s.pg.evaluate(() => ({ anon: document.getElementById('grv-anon').checked, dis: document.getElementById('grv-anon').disabled, cats: [...document.querySelectorAll('#grv-cat option')].map(o => o.textContent).join('|'), adm: !!document.getElementById('grv-adm-h') }));
            ok(g.anon && !g.dis && g.cats === '분류 고르기|근로조건|차별|괴롭힘·성희롱|안전보건|윤리 위반(금품·청탁 등)|기타' && !g.adm, '직원 390: 「익명으로 접수」 기본 체크 · 분류 6개 · 대표 처리 칸 없음', JSON.stringify(g));
            const a = await audit(s.pg); ok(clean(a) && s.errs.length === 0, '폰 390 직원: 넘침 0 · 틀 밖 0 · 44px · 탭 한 줄 · 오류 0', JSON.stringify([a, s.errs]));
            if (SHOT) await s.pg.screenshot({ path: path.join(SHOT, '1366-staff-form-390.png'), fullPage: true });
            await s.ctx.close();
        }

        console.log('② 서버 — 접수·조회·권한·처리·엑셀');
        ok((await call(null, '/api/grievance/mine')).status === 401 && (await call(null, '/api/grievance', 'POST', { category: '기타', content: 'x' })).status === 401, '토큰 없이 → 401');
        const m0 = await call(U.a, '/api/grievance/mine'), mp = await call(U.pc, '/api/grievance/mine');
        ok(m0.body.items.length === 0 && m0.body.anon_only === false && mp.status === 200 && mp.body.anon_only === true, '내 접수 0건 · 발주컴퓨터(사용자 10) = anon_only', JSON.stringify([m0.body.anon_only, mp.status, mp.body.anon_only]));
        const pcRow = await q(`SELECT name FROM users WHERE id = 10`); ok(pcRow.length === 1 && /발주/.test(pcRow[0].name), '사용자 10 = 발주컴퓨터 계정(실DB 읽기)', JSON.stringify(pcRow));
        const bads = [[{ category: '' }, /분류/], [{ category: '없는분류' }, /분류/], [{ content: '   ' }, /내용을 적어/], [{ content: 'x'.repeat(5001) }, /너무 길어요/]];
        let badOk = 0; for (const [o, re] of bads) { const r = await sub(U.a, o); if (r.status === 400 && re.test(r.body.error)) badOk++; else console.log('     어긋남', r.status, r.body.error); }
        ok(badOk === bads.length && (await q(`SELECT count(*)::int AS n FROM ${T}`))[0].n === 0, `잘못된 접수 ${bads.length}종 → 400 + 안내 · 줄 0`);
        const yr = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 4);
        const s1 = await sub(U.a); const CODE = s1.body.code;
        ok(s1.status === 200 && s1.body.no === `G-${yr}-001` && s1.body.anonymous === true && /^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/.test(CODE || ''), `직원 익명 접수 → 접수번호 G-${yr}-001 + 조회 코드(4-4-4)`, JSON.stringify(Object.assign({}, s1.body, { code: CODE ? '(' + CODE.length + '자)' : null })));
        const r1 = (await q(`SELECT * FROM ${T} WHERE seq = 1`))[0];
        ok(r1 && r1.user_id === null && r1.user_name === null && r1.anonymous === true && /^[0-9a-f]{64}$/.test(r1.code_hash) && !JSON.stringify(r1).includes(CODE) && !JSON.stringify(r1).includes(String(U.a.id)) && !JSON.stringify(r1).includes(U.a.name), 'DB 그 줄: user_id·user_name NULL · 코드는 해시만(원문 없음) · 줄 어디에도 계정 번호·이름 없음', JSON.stringify(Object.assign({}, r1, { content: '…' })));
        const tm = (await q(`SELECT to_char(created_at AT TIME ZONE 'Asia/Seoul', 'HH24:MI:SS.US') AS t, history::text AS h FROM ${T} WHERE seq = 1`))[0];
        ok(tm.t === '00:00:00.000000' && /^\[\{"at": ?"\d{4}-\d{2}-\d{2}", ?"what": ?"접수"\}\]$/.test(tm.h), '익명 줄: created_at = 그날 00:00(KST) · 이력 시각도 날짜만 저장(정밀 시각 없음)', JSON.stringify(tm));
        const l1 = await call(U.b, '/api/grievance/lookup', 'POST', { no: s1.body.no, code: CODE });
        ok(l1.status === 200 && l1.body.item.status === '접수' && l1.body.item.reply === '' && l1.body.item.no === s1.body.no && /^\d{4}-\d{2}-\d{2}$/.test(l1.body.item.date) && Object.keys(l1.body.item).sort().join() === 'category,closed_date,date,no,reply,status', '접수번호 + 코드 조회 → 「접수」 · 회신 없음 · 내려오는 칸 6개(내용·시각 없음)', JSON.stringify(l1.body));
        ok((await call(U.b, '/api/grievance/lookup', 'POST', { no: s1.body.no.toLowerCase(), code: CODE.toLowerCase().replace(/-/g, ' ') })).status === 200, '소문자·띄어 쓴 코드도 조회됨');
        const w1 = await call(U.b, '/api/grievance/lookup', 'POST', { no: s1.body.no, code: 'AAAA-AAAA-AAAA' }), w2 = await call(U.b, '/api/grievance/lookup', 'POST', { no: `G-${yr}-999`, code: CODE });
        ok(w1.status === 404 && w2.status === 404 && w1.body.error === w2.body.error && !w1.body.item, '틀린 코드·없는 번호 → 404 · 같은 안내(어느 쪽이 틀렸는지 안 알려 줌)', JSON.stringify([w1.status, w2.status, w1.body.error]));
        const s2 = await sub(U.a, { anonymous: false, category: '근로조건', content: '실명 시험 글 — 원문비밀표식1366' });
        ok(s2.status === 200 && s2.body.no === `G-${yr}-002` && s2.body.anonymous === false && !('code' in s2.body), '실명 접수 → 002 · 코드 없음', JSON.stringify(s2.body));
        const ma = await call(U.a, '/api/grievance/mine'), mb = await call(U.b, '/api/grievance/mine');
        ok(ma.body.items.length === 1 && ma.body.items[0].no === s2.body.no && ma.body.items[0].status === '접수' && mb.body.items.length === 0, '실명 접수 = 내 접수에 1건(익명 건은 안 보임) · 다른 직원에겐 0건', JSON.stringify([ma.body.items, mb.body.items]));
        ok((await call(U.b, '/api/grievance/lookup', 'POST', { no: s2.body.no, code: CODE })).status === 404, '실명 건은 코드 조회 길로 안 열림');
        const p1 = await sub(U.pc, { anonymous: false }), p2 = await sub(U.pc, { anonymous: true });
        ok(p1.status === 400 && /익명으로만/.test(p1.body.error) && p2.status === 200 && p2.body.no === `G-${yr}-003` && !!p2.body.code && (await q(`SELECT user_id FROM ${T} WHERE seq = 3`))[0].user_id === null, '발주컴퓨터 계정: 실명 접수 서버에서 거절(400) · 익명은 됨(003 · user_id NULL)', JSON.stringify([p1.status, p1.body.error, p2.status]));
        const five = await Promise.all([0, 1, 2, 3, 4].map(() => sub(U.b))); const nos = five.map(x => x.body.no).sort();
        ok(five.every(x => x.status === 200) && new Set(nos).size === 5 && nos[0] === `G-${yr}-004` && nos[4] === `G-${yr}-008`, '동시에 5건 → 연번 안 겹침(004~008)', JSON.stringify(nos));
        let blocked = 0; for (const [u, name] of [[U.a, '직원'], [U.admin, '경리(관리자·대표 아님)'], [U.pc, '발주컴퓨터']]) { const rs = [await call(u, '/api/grievance/admin'), await call(u, '/api/grievance/admin/' + r1.id), await call(u, '/api/grievance/admin/' + r1.id, 'PUT', { status: '처리완료' }), await call(u, '/api/grievance/admin/export')]; if (rs.every(x => x.status === 403 && !x.body.items && !x.body.item && !x.buf)) blocked++; else console.log('     뚫림', name, rs.map(x => x.status)); }
        ok(blocked === 3 && (await q(`SELECT status FROM ${T} WHERE id = $1`, [r1.id]))[0].status === '접수', '직원·경리·발주컴퓨터가 대표 API 4종 직접 호출 → 전부 403 · 줄 그대로');
        const al = await call(U.owner, '/api/grievance/admin'); const A1 = al.body.items.find(x => x.no === s1.body.no), A2 = al.body.items.find(x => x.no === s2.body.no);
        ok(al.status === 200 && al.body.items.length === 8 && al.body.items.every(x => Object.keys(x).sort().join() === 'anonymous,category,closed_date,date,days,id,name,no,over,status' && /^\d{4}-\d{2}-\d{2}$/.test(x.date)) && !/T\d\d:\d\d|created_at|user_id|code/.test(JSON.stringify(al.body.items)), '대표 목록 8건 · 접수일은 날짜만(시각·계정 번호·코드 칸 없음)', JSON.stringify(al.body.items[0]));
        ok(A1.anonymous === true && A1.name === null && A2.anonymous === false && A2.name === U.a.name && A1.days === 0 && A1.over === false, '목록: 익명 건 이름 없음 · 실명 건 이름 · 경과 0일');
        const d1 = await call(U.owner, '/api/grievance/admin/' + r1.id);
        ok(d1.status === 200 && d1.body.item.content === '시험 접수 글 — 원문비밀표식1366' && d1.body.item.history.length === 1 && d1.body.item.history[0].what === '접수' && /^\d{4}-\d{2}-\d{2}$/.test(d1.body.item.history[0].date) && !/T\d\d:\d\d|user_id|code_hash/.test(JSON.stringify(d1.body)), '대표 상세: 내용 · 이력 1줄(날짜만)');
        const u1 = await call(U.owner, '/api/grievance/admin/' + r1.id, 'PUT', { status: '확인중', action_note: '담당자 면담 예정', reply: '확인하고 있습니다.', content: '바꿔치기', category: '기타', user_id: 5 });
        const rr = (await q(`SELECT content, category, user_id, status, closed_at FROM ${T} WHERE id = $1`, [r1.id]))[0];
        ok(u1.status === 200 && u1.body.changed && u1.body.item.status === '확인중' && u1.body.item.history.length === 2 && /상태 접수 → 확인중 · 조치 내용 고침 · 회신 고침/.test(u1.body.item.history[1].what) && rr.content === '시험 접수 글 — 원문비밀표식1366' && rr.category === '괴롭힘·성희롱' && rr.user_id === null && rr.closed_at === null, '대표 조치·회신·확인중 → 이력 덧붙음 · 접수 글·분류는 보내도 안 바뀜', JSON.stringify([u1.body.item && u1.body.item.history, rr.category]));
        ok((await call(U.owner, '/api/grievance/admin/' + r1.id, 'PUT', { status: '삭제' })).status === 400 && (await call(U.owner, '/api/grievance/admin/' + r1.id, 'PUT', { status: '확인중' })).body.changed === false && (await call(U.owner, '/api/grievance/admin/999999')).status === 404, '없는 상태 400 · 같은 값 = 바뀐 것 없음(이력 안 늘어남) · 없는 번호 404');
        const del = await call(U.owner, '/api/grievance/admin/' + r1.id, 'DELETE'); ok(del.status !== 200 || !del.body.ok, '지우는 길 없음(DELETE → ' + del.status + ')'); ok((await q(`SELECT count(*)::int AS n FROM ${T}`))[0].n === 8, '줄 수 그대로 8');
        const u2 = await call(U.owner, '/api/grievance/admin/' + r1.id, 'PUT', { status: '처리완료', reply: '조치를 마쳤습니다.\n감사합니다.' });
        ok(u2.body.item.status === '처리완료' && /^\d{4}-\d{2}-\d{2}$/.test(u2.body.item.closed_date) && u2.body.item.history.length === 3, '처리완료 → 처리일(날짜) · 이력 3줄');
        const l2 = await call(U.a, '/api/grievance/lookup', 'POST', { no: s1.body.no, code: CODE });
        ok(l2.status === 200 && l2.body.item.status === '처리완료' && l2.body.item.reply === '조치를 마쳤습니다.\n감사합니다.' && !('action_note' in l2.body.item), '직원: 같은 코드로 「처리완료」 + 회신 보임(조치 내용은 안 내려감)', JSON.stringify(l2.body));
        await call(U.owner, '/api/grievance/admin/' + A2.id, 'PUT', { status: '확인중', reply: '실명 건 회신' });
        ok((await call(U.a, '/api/grievance/mine')).body.items[0].reply === '실명 건 회신', '실명 건 회신 = 내 접수에 보임');
        await pool.query(`UPDATE ${T} SET created_at = NOW() - INTERVAL '12 days' WHERE seq IN (2, 3)`); await pool.query(`UPDATE ${T} SET created_at = NOW() - INTERVAL '12 days' WHERE seq = 1`);
        const al2 = (await call(U.owner, '/api/grievance/admin')).body.items; const by = n => al2.find(x => x.no === `G-${yr}-00${n}`);
        ok(by(2).days === 12 && by(2).over === true && by(3).over === true && by(1).over === false && by(1).days === 12 && by(4).over === false, '12일 지난 안 끝난 건 = 강조(over) · 끝난 건·새 건은 아님', JSON.stringify([by(1), by(2)]));
        const hs = (await q(`SELECT history::text AS h FROM ${T}`)).map(x => x.h).join(''); ok(!/T\d\d:\d\d/.test(hs) && al2.map(x => x.no).join() === al2.map(x => x.no).slice().sort().reverse().join(), '이력 전체에 시각 없음(대표 처리분도 날짜만) · 목록 순서 = 접수번호 내림차순(날짜를 바꿔도 안 흔들림)', al2.map(x => x.no).join());
        const ex = await call(U.owner, '/api/grievance/admin/export'); const wb = new ExcelJS.Workbook(); await wb.xlsx.load(ex.buf); const ws = wb.worksheets[0]; const cells = []; ws.eachRow(r => r.eachCell(c => cells.push(String(c.value))));
        ok(ex.status === 200 && /attachment/.test(ex.cd) && ws.rowCount === 9 && cells.includes(s1.body.no) && cells.includes('담당자 면담 예정') && cells.includes('처리완료') && !cells.join('\n').includes('원문비밀표식1366') && !cells.join('\n').includes(U.a.name) && !cells.join('\n').includes('익명') && !cells.join('\n').includes('실명'), '엑셀 처리대장 9줄(머리 + 8) · 조치 요약 있음 · 내용 원문·실명·익명 구분 없음');
        let codes = []; for (let i = 0; i < 6; i++) codes.push((await call(U.c, '/api/grievance/lookup', 'POST', { no: s1.body.no, code: i < 5 ? 'BBBB-BBBB-BBB' + 'BCDEF'[i] : CODE })).status);
        ok(codes.join() === '404,404,404,404,404,429' && (await call(U.a, '/api/grievance/lookup', 'POST', { no: s1.body.no, code: CODE })).status === 200, '틀린 코드 5번 → 그 계정은 맞는 코드도 429(10분) · 다른 계정은 그대로', codes.join());

        console.log('③ audit·알림 — 모듈 따로 장착(가짜 audit · 가짜 텔레그램)');
        {
            const audits = [], tgs = []; const dummy = { get() { }, post() { }, put() { }, delete() { } };
            let threw = false; try { require('../grievance.js')(dummy, { pool, table: 'Bad Name;', writeAudit: async () => { } }); } catch (e) { threw = true; } ok(threw, '표 이름이 틀리면 던짐(운영 표로 조용히 안 떨어짐)');
            const mod = require('../grievance.js')(dummy, { pool, table: T, authMiddleware: null, ownerOnly: null, writeAudit: async a => { audits.push(a); }, notifyTelegram: async t => { tgs.push(t); }, ExcelJS });
            await mod.ready; ok(mod.table === T, '따로 장착한 모듈도 가짜 표');
            const x1 = await mod.submit({ category: '차별', content: '알림 시험 글', anonymous: true, user: U.a });
            ok(x1.code === 200 && audits.length === 1 && audits[0].actor === null && audits[0].source === 'grievance' && audits[0].action === 'grievance_submit' && JSON.stringify(Object.keys(audits[0].changes).sort()) === '["anonymous","no"]' && !JSON.stringify(audits[0]).includes(String(U.a.id)) && !JSON.stringify(audits[0]).includes(U.a.name), '익명 접수 audit: actor 없음 · 출처 grievance · 접수번호·익명 여부만(작성자·분류·내용 없음)', JSON.stringify(audits[0]));
            ok(tgs.length === 1 && tgs[0] === '고충·제보 새 접수 1건', '텔레그램 = 「고충·제보 새 접수 1건」 한 줄(내용·분류·작성자 없음)', JSON.stringify(tgs));
            const x2 = await mod.submit({ category: '기타', content: '실명 알림 시험', anonymous: false, user: U.a });
            ok(x2.code === 200 && audits[1].actor && audits[1].actor.id === U.a.id && tgs.length === 2 && tgs[1] === '고충·제보 새 접수 1건', '실명 접수 audit = 본인 actor · 텔레그램 글은 같음');
            const x3 = await mod.submit({ category: '기타', content: '공용', anonymous: false, user: { id: 10, name: 'pc' } }); ok(x3.code === 400, '모듈 단: 공용 계정 실명 거절');
            await pool.query(`DELETE FROM ${T} WHERE content IN ('알림 시험 글', '실명 알림 시험')`);
        }

        console.log('④ 화면 — 직원 접수 → 코드 → 조회 · 대표 처리');
        let uiNo = '', uiCode = '';
        {   // 직원 폰 390 터치: 접수 → 번호·코드 1회 → 조회
            const s = await openPg(U.b, { width: 390, height: 844 }, true); await goTab(s, true);
            await s.pg.locator('#grv-send').tap(); await s.pg.waitForTimeout(200); ok(/분류를 골라 주세요/.test(await s.pg.textContent('#grv-msg')), '분류 없이 [접수하기] → 안내(요청 안 감)');
            await s.pg.selectOption('#grv-cat', '안전보건'); await s.pg.fill('#grv-content', '화면 시험 글 — 원문비밀표식1366'); await s.pg.locator('#grv-send').tap(); await s.pg.waitForSelector('#grv-done-code', { timeout: 15000 });
            uiNo = await s.pg.textContent('#grv-done-no'); uiCode = await s.pg.textContent('#grv-done-code'); const dn = await s.pg.textContent('#grv-done');
            ok(/^G-\d{4}-\d{3}$/.test(uiNo) && /^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(uiCode) && dn.includes('이 코드를 적어 두세요. 다시 볼 수 없습니다') && !(await s.pg.$('#grv-send')), '터치 접수 → 접수번호 + 조회 코드 + 「이 코드를 적어 두세요. 다시 볼 수 없습니다」', uiNo);
            const a1 = await audit(s.pg); ok(clean(a1), '코드 판 390: 넘침 0 · 44px', JSON.stringify(a1));
            const st = await s.pg.evaluate(c => JSON.stringify(localStorage).includes(c) || location.href.includes(c), uiCode); ok(!st, '조회 코드는 localStorage·주소에 안 남음');
            await s.pg.locator('[data-grv="done-ok"]').tap(); await s.pg.waitForSelector('#grv-send', { timeout: 5000 });
            ok(!(await s.pg.content()).includes(uiCode) && await s.pg.evaluate(() => document.getElementById('grv-content').value === '' && document.getElementById('grv-anon').checked), '[적어 뒀어요] → 코드가 화면에서 사라짐 · 칸 비움 · 익명 체크 기본');
            await s.pg.fill('#grv-look-no', uiNo); await s.pg.fill('#grv-look-code', 'ZZZZ-ZZZZ-ZZZZ'); await s.pg.locator('#grv-look-go').tap(); await s.pg.waitForFunction(() => /맞지 않아요/.test(document.getElementById('grv-look-msg').textContent), null, { timeout: 10000 });
            ok(!(await s.pg.$('#grv-look-res')), '틀린 코드 → 「접수번호나 조회 코드가 맞지 않아요」 · 결과 없음');
            await s.pg.fill('#grv-look-code', uiCode); await s.pg.locator('#grv-look-go').tap(); await s.pg.waitForSelector('#grv-look-res', { timeout: 10000 });
            const lr = await s.pg.textContent('#grv-look-res'); ok(lr.includes(uiNo) && lr.includes('안전보건') && lr.includes('접수') && lr.includes('아직 회신이 없어요'), '맞는 코드 → 상태 「접수」 · 아직 회신 없음', lr);
            const a2 = await audit(s.pg); ok(clean(a2) && s.errs.length === 0, '조회 결과 390: 넘침 0 · 44px · 오류 0', JSON.stringify([a2, s.errs]));
            await s.pg.fill('#grv-content', '쓰다 만 글'); await s.pg.locator('#myinfo-tabs .ps-tab[data-pstab="rules"]').tap(); await s.pg.waitForTimeout(400); const gone = !(await s.pg.content()).includes(uiCode); await goTab(s, true);
            const rs = await s.pg.evaluate(() => ({ no: document.getElementById('grv-look-no').value, code: document.getElementById('grv-look-code').value, res: !!document.getElementById('grv-look-res'), txt: document.getElementById('grv-content').value }));
            ok(gone && rs.no === '' && rs.code === '' && !rs.res && rs.txt === '', '탭을 떠났다 오면 조회 번호·코드·결과·쓰던 글이 비워짐(공용 PC)', JSON.stringify(rs));
            await s.pg.selectOption('#grv-cat', '기타'); await s.pg.fill('#grv-content', '코드 판 시험'); await s.pg.locator('#grv-send').tap(); await s.pg.waitForSelector('#grv-done-code', { timeout: 15000 }); const code2 = await s.pg.textContent('#grv-done-code'); await s.pg.fill('#grv-look-no', 'G-2026-001');
            await s.pg.evaluate(() => document.getElementById('btn-logout').click()); await s.pg.waitForTimeout(500);
            const lo = await s.pg.evaluate(c => ({ done: window.AkmGrievance._state.done, no: window.AkmGrievance._state.look.no, html: document.documentElement.innerHTML.includes(c) }), code2);
            ok(lo.done === null && lo.no === '' && !lo.html, '로그아웃 → 조회 코드 판·입력이 화면 기억에서 사라짐', JSON.stringify(lo));
            await pool.query(`DELETE FROM ${T} WHERE content = '코드 판 시험'`);
            await s.ctx.close();
        }
        {   // 발주컴퓨터 — 익명 체크 고정 · 야간 390
            const s = await openPg(U.pc, { width: 390, height: 844 }, true, true); await goTab(s, true);
            const g = await s.pg.evaluate(() => ({ c: document.getElementById('grv-anon').checked, d: document.getElementById('grv-anon').disabled, t: document.querySelector('.grv-anon-note').textContent, th: document.documentElement.getAttribute('data-ao-theme') || '' }));
            const a = await audit(s.pg); ok(g.c && g.d && /익명으로만/.test(g.t) && g.th === 'dark' && clean(a) && s.errs.length === 0, '발주컴퓨터 계정(야간 390): 익명 체크 고정·풀 수 없음 · 넘침 0 · 44px · 오류 0', JSON.stringify([g, a, s.errs]));
            await s.ctx.close();
        }
        {   // 대표 — 폴드 900: 목록 → 열기 → 조치·회신·처리완료 → Esc
            const s = await openPg(U.owner, { width: 900, height: 1000 }, true); await goTab(s, true); await s.pg.waitForSelector('#grv-adm .grv-row', { timeout: 10000 });
            const L = await s.pg.evaluate(() => ({ n: document.querySelectorAll('#grv-adm .grv-row').length, count: document.getElementById('grv-adm-count').textContent, over: [...document.querySelectorAll('#grv-adm .grv-row.new')].map(r => r.querySelector('b').textContent.slice(0, 10)), txt: document.getElementById('grv-adm').textContent }));
            ok(L.n === 9 && /접수 9건 · 안 끝난 것 8건/.test(L.count) && L.over.length === 2 && /10일 넘음/.test(L.txt) && !/\d\d:\d\d/.test(L.txt), '대표 목록 9건 · 10일 넘은 2건 강조 · 시각 글자 없음', JSON.stringify([L.n, L.count, L.over]));
            const row = s.pg.locator('#grv-adm .grv-row', { hasText: uiNo }); await row.locator('[data-grv="open"]').tap(); await s.pg.waitForSelector('#grv-d-save', { timeout: 10000 });
            ok((await s.pg.textContent('#grv-d-content')) === '화면 시험 글 — 원문비밀표식1366' && !(await s.pg.$('#grv-d-content[contenteditable], #grv-detail textarea#grv-d-content')), '[열기] → 접수 내용(글 칸 아님 = 못 고침) · 조치·회신·상태 칸');
            await s.pg.fill('#grv-d-note', '현장 점검함'); await s.pg.fill('#grv-d-reply', '점검을 마쳤습니다.'); await s.pg.selectOption('#grv-d-status', '처리완료'); await s.pg.locator('#grv-d-save').tap();
            await s.pg.waitForFunction(() => /저장했어요/.test((document.getElementById('grv-d-msg') || {}).textContent || ''), null, { timeout: 15000 });
            const af = await s.pg.evaluate(no => { const r = [...document.querySelectorAll('#grv-adm .grv-row')].find(x => x.textContent.includes(no)); return { badge: r.querySelector('.ps-badge').textContent, hist: document.querySelectorAll('.grv-hist li').length, note: document.getElementById('grv-d-note').value, count: document.getElementById('grv-adm-count').textContent }; }, uiNo);
            ok(af.badge === '처리완료' && af.hist === 2 && af.note === '현장 점검함' && /안 끝난 것 7건/.test(af.count), '[저장] → 줄 배지 처리완료 · 이력 2줄 · 안 끝난 것 7건', JSON.stringify(af));
            const a = await audit(s.pg); ok(clean(a) && s.errs.length === 0, '폴드 900 대표 상세: 넘침 0 · 틀 밖 0 · 44px · 오류 0', JSON.stringify([a, s.errs]));
            await s.pg.focus('#grv-d-reply'); await s.pg.keyboard.press('Escape'); await s.pg.waitForTimeout(250);
            ok(await s.pg.evaluate(() => !document.getElementById('grv-detail') && (document.activeElement.dataset || {}).grv === 'open'), 'Esc → 상세 닫힘 · 초점이 누른 [열기]로');
            const [dl] = await Promise.all([s.pg.waitForEvent('download', { timeout: 15000 }).catch(() => null), s.pg.locator('#grv-export').tap()]); ok(!!dl && /^고충·제보_처리대장_\d{4}-\d{2}-\d{2}\.xlsx$/.test(dl.suggestedFilename()), '[처리대장 엑셀 내려받기] → 파일 저장', dl && dl.suggestedFilename());
            await s.ctx.close();
            const l3 = await call(U.a, '/api/grievance/lookup', 'POST', { no: uiNo, code: uiCode }); ok(l3.body.item && l3.body.item.status === '처리완료' && l3.body.item.reply === '점검을 마쳤습니다.', '직원: 화면에서 받은 코드로 회신 보임');
        }
        {   // 경리(관리자·대표 아님) — 처리 칸 없음 + 기존 메뉴 스모크
            const s = await openPg(U.admin, { width: 1440, height: 900 }); await goTab(s);
            ok(!(await s.pg.$('#grv-adm-h')) && !(await s.pg.$('#grv-export')), '경리(관리자) 화면: 대표 처리 칸 없음');
            await s.pg.click('#myinfo-tabs .ps-tab[data-pstab="rules"]'); await s.pg.waitForTimeout(700); const p = await s.pg.evaluate(() => ['info', 'pay', 'rules', 'grv'].map(k => !document.getElementById('myinfo-pane-' + k).hidden).join());
            await s.pg.focus('#myinfo-tabs .ps-tab.active'); await s.pg.keyboard.press('ArrowRight'); await s.pg.waitForTimeout(200); const k1 = await s.pg.evaluate(() => document.querySelector('#myinfo-tabs .ps-tab.active').dataset.pstab); await s.pg.keyboard.press('ArrowRight'); await s.pg.waitForTimeout(200); const k2 = await s.pg.evaluate(() => document.querySelector('#myinfo-tabs .ps-tab.active').dataset.pstab);
            ok(p === 'false,false,true,false' && k1 === 'grv' && k2 === 'info' && !!(await s.pg.$('#rules-root .ps-card')), '회사 규정 탭 무회귀(그 판만 보임) · 화살표: 회사 규정 → 고충·제보 → 내 정보', [p, k1, k2].join(' '));
            const seen = []; for (const pgName of ['invoice', 'settlement', 'inquiry', 'organizer', 'myinfo']) { await s.pg.evaluate(n => switchPage(n), pgName); await s.pg.waitForTimeout(1500); seen.push(await s.pg.evaluate(() => (document.querySelector('.page.active') || {}).id)); }
            ok(seen.join() === 'page-invoice,page-settlement,page-inquiry,page-organizer,page-myinfo' && s.errs.length === 0, '기존 메뉴 스모크(송장변환·정산관리·문의 관리·주문 정리기·내 정보): 열림 · 콘솔 오류 0', JSON.stringify([seen, s.errs]));
            await s.ctx.close();
        }
        code = fail ? 1 : 0;
    } catch (e) { console.error('ERR', e.stack || e.message); code = 1; }
    finally { if (br) await br.close().catch(() => { }); srv.kill(); await sleep(500); await pool.query(`DROP TABLE IF EXISTS ${T}`).catch(e => console.log('  DROP 실패', e.message));
        const left = (await pool.query(`SELECT to_regclass('public.${T}') IS NOT NULL AS e`).catch(() => ({ rows: [{ e: '?' }] }))).rows[0].e; const real1 = await realState().catch(() => '?');
        console.log(`  정리: 가짜 표 남음 = ${left} · 운영 표 grievances 시작 ${real0} → 끝 ${real1}`); if (left !== false || real1 !== real0) code = 1; await pool.end().catch(() => { }); }
    console.log(`\n결과: ${pass}/${pass + fail}`); setTimeout(() => process.exit(code), 300);
})();
