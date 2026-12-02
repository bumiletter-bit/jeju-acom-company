// #1364 검증 — 에이전트 오피스 채팅 이름(뿌리 줄 thread_name) · 이름 고치기 · 찾기 · 끊긴 채팅 안내 한 줄 · 탭 기억 90일
//   ① 순수·pglite: respond.js 이름 고르기·뿌리 채우기(한 번만 · 사람 이름 안 덮음) · server.js PUT /orders/:id/name(본인·대표 · 뿌리만 · 40자) · launcher prevIsOld
//   ② respond.js 를 실제로 돌림(가짜 pool preload · 임시 HOME) = 끊긴 채팅 쪽지 → 답 첫머리 한 줄 · 쪽지 지움 · 이름 칸 실패해도 답은 올라감
//   ③ 화면(Playwright · 로컬 서버 = 실DB 읽기 전용 ro-preload · 목록·쓰기 전부 page.route 가짜) = 390·884 에서 이름 보임·✎ 고치기·쓰는 중 값 유지·저장 때 40자·Esc·Enter·이력 찾기
//   실DB 쓰기 0 · 창구·외부 0
//   실행: PGLITE_DIR=<pglite 폴더> node scripts/verify-1364-chat-name.js [스크린샷 폴더]   (PGLITE_DIR 없으면 ① 의 DB 부분 건너뜀 · PORT1364 기본 3458)
'use strict';
require('dotenv').config();
const fs = require('fs'), os = require('os'), path = require('path');
const { spawn, spawnSync } = require('child_process');
const ROOT = path.join(__dirname, '..');
const PORT = Number(process.env.PORT1364) || 3458;
const SHOT = process.argv[2] || null;
let pass = 0, fail = 0;
const ok = (c, m, x) => { if (c) { pass++; console.log('  ✅ ' + m); } else { fail++; console.log('  ❌ ' + m + (x !== undefined ? ' — ' + JSON.stringify(x).slice(0, 300) : '')); } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'v1364-'));
const SV = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
const LA = fs.readFileSync(path.join(ROOT, 'scripts', 'desk', 'launcher.js'), 'utf8');
const cut = (src, a, b) => { const i = src.indexOf(a), j = src.indexOf(b, i + 1); if (i < 0 || j < 0) throw new Error('구간 못 찾음: ' + a.slice(0, 40)); return src.slice(i, j); };

(async () => {
    // ══ ① 순수 ══════════════════════════════════════════════════════════════════════════
    console.log('① 순수·pglite');
    const R = require('./desk/respond.js');
    ok(R.pickThreadName({ chat_name: ' 스토어 옵션·상세\n수정 ', title: '다른 제목' }) === '스토어 옵션·상세 수정', 'chat_name 이 먼저 · 줄바꿈·여백 한 칸으로');
    ok(R.pickThreadName({ title: '노지감귤 10kg 가격 확인 결과 세 채널 모두 같음' }) === '노지감귤 10kg 가격 확인 결과 세', 'chat_name 없으면 title 20자');
    ok(R.pickThreadName({ chat_name: '가'.repeat(55) }).length === 40, 'chat_name 은 40자까지');
    ok(R.pickThreadName({ answer: '답만' }) === null && R.pickThreadName(null) === null, '둘 다 없으면 null(화면이 첫 글)');
    ok(/THREAD_DAYS = 90;/.test(LA), 'launcher 탭 기억 90일');
    ok(/ADD COLUMN IF NOT EXISTS thread_name TEXT/.test(SV) && /ADD COLUMN IF NOT EXISTS thread_name_set BOOLEAN DEFAULT false/.test(SV), 'initDB 칸 2개(추가만)');
    ok(/o\.thread_name, COALESCE\(o\.thread_name_set, false\) AS thread_name_set/.test(SV), '목록이 이름 칸을 내려줌');
    ok(/COALESCE\(o\.thread_name,''\) ILIKE \$\$\{params\.length\}/.test(SV), '이력 찾기(q)가 이름도 뒤짐');
    // go() 안: 끊긴 채팅 쪽지는 run 앞에 놓고 뒤에 지움 · 두 번째 시도·승인됨은 안내 없음
    const goSrc = cut(LA, 'const retry = !!st.tries.get(order.id);', 'if (x.info && x.info.session_id && x.code === 0)');
    ok(/staleSet\(order\.id, true\); try \{ x = await run\(order, k, ropt\); \} finally \{ staleSet\(order\.id, false\); \}/.test(goSrc) && /오래된 채팅 — 답 첫머리에 안내 한 줄`\); staleSet\(order\.id, true\); \}\s*try \{ x = await run\(order, k, ropt\); \} finally \{ if \(stale\) staleSet\(order\.id, false\); \}/.test(goSrc), '쪽지 = 새로 돌리기 직전에 놓고 끝나면(예외여도) 지움(세션 없음 · 오래된 채팅 두 길)');
    ok(/"chat_name" 도 적습니다/.test(LA), '창구 결과 형식 안내에 chat_name 한 줄');
    ok((fs.readFileSync(path.join(ROOT, 'public', 'ao-desk.js'), 'utf8').match(/liveLen\(o\) \+ ':' \+ \(o\.thread_name \|\| ''\)\)\.join/g) || []).length === 2, '목록 새로고침 비교(sig 2곳)에 이름 = 다른 기기에서 고친 이름도 바로');
    ok(/!retry && order\.reply_to && order\.status !== '승인됨'/.test(goSrc), '두 번째 시도·승인됨 실행·새 탭 첫 지시는 안내 없음');

    const PGD = process.env.PGLITE_DIR;
    if (PGD) {
        const { PGlite } = require(path.join(PGD, 'node_modules', '@electric-sql', 'pglite'));
        const pg = new PGlite();
        const pool = { query: async (t, p) => { const r = await pg.query(t, p || []); return { rows: r.rows, rowCount: r.affectedRows != null ? r.affectedRows : r.rows.length }; } };
        await pg.exec(`CREATE TABLE pending_orders (id SERIAL PRIMARY KEY, content TEXT, status TEXT, created_by_id INT, reply_to INT, is_deleted BOOLEAN DEFAULT false, created_at TIMESTAMP DEFAULT NOW(), processed_at TIMESTAMP, thread_name TEXT, thread_name_set BOOLEAN DEFAULT false)`);
        const mk = async (uid, reply, extra) => (await pool.query(`INSERT INTO pending_orders (content, status, created_by_id, reply_to, processed_at) VALUES ('글', '완료', $1, $2, $3) RETURNING id`, [uid, reply || null, (extra && extra.processed_at) || null])).rows[0].id;
        const nameOf = async id => (await pool.query(`SELECT thread_name, thread_name_set FROM pending_orders WHERE id=$1`, [id])).rows[0];
        // respond.fillThreadName — _db pool 을 pglite 로 갈아 끼움
        const db = require('./desk/_db.js'); db.pool.query = pool.query;
        const a = await mk(7), a2 = await mk(7, a), a3 = await mk(7, a2);
        ok(await R.fillThreadName(a, '스토어 옵션 수정') === 1 && (await nameOf(a)).thread_name === '스토어 옵션 수정', '뿌리 첫 답 → 이름 채움');
        ok(await R.fillThreadName(a3, '다른 이름') === 0 && (await nameOf(a)).thread_name === '스토어 옵션 수정', '이미 이름 있으면 뒤 차례가 안 덮음');
        const b = await mk(7), b2 = await mk(7, b), b3 = await mk(7, b2);
        ok(await R.fillThreadName(b3, '세 번째 차례 이름') === 1 && (await nameOf(b)).thread_name === '세 번째 차례 이름' && (await nameOf(b3)).thread_name === null, '첫 답이 되묻기라 비어 있으면 뒤 차례가 뿌리에 채움(뿌리에만)');
        const c = await mk(7); await pool.query(`UPDATE pending_orders SET thread_name = NULL, thread_name_set = true WHERE id = $1`, [c]);
        ok(await R.fillThreadName(c, '자동') === 0, '사람이 고친 채팅(set=true)은 자동이 안 채움');
        ok(await R.fillThreadName(a, null) === 0, '이름 후보 없으면 아무것도 안 함');
        const d = await mk(7), d2 = await mk(7, d); await pool.query(`UPDATE pending_orders SET is_deleted = true WHERE id = $1`, [d]);
        ok(await R.fillThreadName(d2, '이름') === 0 && (await nameOf(d)).thread_name === null, '지운 뿌리 위로는 안 거슬러 감(뿌리 아닌 줄엔 안 씀)');

        // server.js PUT /api/agent-office/orders/:id/name
        const src = cut(SV, 'const deskThreadName = ', '\n// 대표 확인함');
        let handler = null; const audits = [];
        const app = { put: (p, ...h) => { if (p === '/api/agent-office/orders/:id/name') handler = h[h.length - 1]; } };
        new Function('app', 'authMiddleware', 'pool', 'isOwnerUser', 'writeAudit', 'adminActor', 'handleAdminErr', src)(app, null, pool, u => u.position === '대표', async x => audits.push(x), () => 'v', (res, e) => res.status(e.status || 500).json({ error: e.message }));
        const call = async (user, id, body) => { const out = {}; const res = { status(s) { out.s = s; return this; }, json(j) { out.j = j; out.s = out.s || 200; return this; } }; await handler({ params: { id: String(id) }, body, user }, res); return out; };
        const STAFF = { id: 7, position: '사원' }, OTHER = { id: 8, position: '사원' }, BOSS = { id: 1, position: '대표' };
        let r = await call(STAFF, a, { name: '  산하홍\t영상 ' });
        ok(r.s === 200 && r.j.thread_name === '산하홍 영상' && r.j.thread_name_set === true && (await nameOf(a)).thread_name_set === true, '본인 채팅 고치기 · 저장 때 한 줄로 정리 · set=true', r);
        r = await call(OTHER, a, { name: '남의 것' });
        ok(r.s === 400 && (await nameOf(a)).thread_name === '산하홍 영상', '다른 직원은 못 고침(400 · 안 바뀜)', r);
        r = await call(BOSS, a, { name: '대표가 고침' });
        ok(r.s === 200 && (await nameOf(a)).thread_name === '대표가 고침', '대표는 남의 채팅도 고침');
        r = await call(STAFF, a2, { name: '뿌리 아님' });
        ok(r.s === 400 && (await nameOf(a2)).thread_name === null, '이어진 차례(뿌리 아님)는 400');
        r = await call(STAFF, a, { name: '가'.repeat(60) });
        ok(r.s === 200 && r.j.thread_name.length === 40, '40자에서 자름');
        r = await call(STAFF, a, { name: '   ' });
        ok(r.s === 200 && r.j.thread_name === null && r.j.thread_name_set === false, '비우면 이름 지움 + 자동으로 되돌림(set=false)');
        ok(await R.fillThreadName(a2, '다시 자동') === 1, '비운 뒤에는 다음 답이 다시 자동으로 채움');
        r = await call(STAFF, 'x', { name: '이름' });
        ok(r.s === 400, '이상한 번호 400');
        ok(audits.length >= 4 && audits.every(x => x.targetType === 'pending_order'), '바꿀 때마다 audit');

        // launcher prevIsOld
        const lsrc = cut(LA, "const THREAD_SINCE = ", '\n// ── #1334 움직임 표시');
        const L = new Function('fs', 'path', 'os', 'pool', 'THREAD_DAYS', lsrc + '\nreturn { prevIsOld, staleSet, staleMark };')(fs, path, os, pool, 90);
        const old100 = await mk(7, null, { processed_at: new Date(Date.now() - 100 * 86400e3).toISOString().replace('T', ' ').slice(0, 19) });
        const fresh = await mk(7, null, { processed_at: new Date(Date.now() - 3600e3).toISOString().replace('T', ' ').slice(0, 19) });
        const pre = await mk(7, null, { processed_at: '2026-11-30 10:00:00' });
        ok(await L.prevIsOld({ reply_to: null }) === false, '새 탭 첫 지시 = 안내 없음');
        ok(await L.prevIsOld({ reply_to: old100 }) === true, '앞 지시가 90일 넘음 = 오래된 채팅');
        ok(await L.prevIsOld({ reply_to: fresh }) === false, '앞 지시가 최근(탭 대화 뒤) = 안내 없음');
        ok(await L.prevIsOld({ reply_to: pre }) === true, '탭 대화 시작(12/1) 전 채팅 = 오래된 채팅');
        await pg.close();
    } else console.log('  (PGLITE_DIR 없음 — DB 부분 건너뜀)');

    // ══ ② respond.js 실제 실행(가짜 pool · 임시 HOME) ═══════════════════════════════════
    console.log('② respond.js 실행 — 끊긴 채팅 안내 한 줄');
    const HOME = path.join(TMP, 'home'); fs.mkdirSync(path.join(HOME, '.akkome', 'logs'), { recursive: true });
    const PRE = path.join(TMP, 'pre.js'), OUT = path.join(TMP, 'out.json');
    fs.writeFileSync(PRE, `
const fs=require('fs');const db=require(${JSON.stringify(path.join(ROOT, 'scripts', 'desk', '_db.js'))});const OUT=${JSON.stringify(OUT)};
const st={names:[]};const save=()=>fs.writeFileSync(OUT,JSON.stringify(st));
db.pool.query=async(t,p)=>{const s=String(t).replace(/\\s+/g,' ').trim();
 if(/^SELECT id, status, run_id/.test(s))return{rows:[{id:Number(p[0]),status:'처리중',run_id:null,created_by_id:990001,content:'[검증469] 이어서',no_payload:true}],rowCount:1};
 if(/^UPDATE pending_orders SET status/.test(s)){st.result=JSON.parse(p[2]);save();return{rows:[],rowCount:1}}
 if(/^WITH RECURSIVE/.test(s)){st.names.push(p[1]);save();if(process.env.V1364_NAMEFAIL)throw new Error('column "thread_name" does not exist');return{rows:[],rowCount:1}}
 return{rows:[],rowCount:0}};db.pool.end=async()=>{};`);
    const runRespond = (id, j, extraEnv) => {
        const f = path.join(TMP, 'res-' + id + '.json'); fs.writeFileSync(f, JSON.stringify(j)); try { fs.unlinkSync(OUT); } catch (e) { }
        const rr = spawnSync(process.execPath, ['-r', PRE, path.join(ROOT, 'scripts', 'desk', 'respond.js'), String(id), f], { encoding: 'utf8', cwd: ROOT, env: Object.assign({}, process.env, { HOME, USERPROFILE: HOME }, extraEnv || {}) });
        let o = {}; try { o = JSON.parse(fs.readFileSync(OUT, 'utf8')); } catch (e) { }
        return Object.assign(o, { code: rr.status, err: rr.stderr });
    };
    const mark = id => path.join(HOME, '.akkome', 'logs', 'thread-stale-' + id + '.json');
    fs.writeFileSync(mark(501), '{}');
    let x = runRespond(501, { kind: 'answer', title: '산하홍 영상 만들기', answer: '영상을 만들었어요.' });
    ok(x.code === 0 && x.result.answer.startsWith(R.STALE_NOTE + '\n\n영상을 만들었어요.'), '쪽지 있으면 답 첫머리에 「' + R.STALE_NOTE + '」', x.err);
    ok(!fs.existsSync(mark(501)), '쪽지는 한 번 쓰고 지움');
    ok(x.names[0] === '산하홍 영상 만들기', 'chat_name 없으면 title 로 뿌리 이름 요청');
    x = runRespond(502, { kind: 'answer', chat_name: '스토어 옵션·상세 수정', title: '긴 제목', answer: '고쳤어요.' });
    ok(x.code === 0 && x.result.answer === '고쳤어요.' && x.names[0] === '스토어 옵션·상세 수정', '쪽지 없으면 답 그대로 · chat_name 으로 이름');
    fs.writeFileSync(mark(503), '{}');
    x = runRespond(503, { kind: 'question', question: '어느 상품인가요?', chat_name: '옵션 확인' });
    ok(x.code === 0 && x.result.question.startsWith(R.STALE_NOTE) && x.names[0] === '옵션 확인', '되묻기에도 첫머리 한 줄 · 되묻기의 chat_name 도 이름으로');
    x = runRespond(504, { kind: 'answer', title: '제목', answer: '답' }, { V1364_NAMEFAIL: '1' });
    ok(x.code === 0 && x.result && x.result.answer === '답' && /채팅 이름 기록 실패\(무시\)/.test(x.err), '이름 칸이 아직 없어도(배포 순서) 답은 올라감', x.err);
    x = runRespond(505, { kind: 'error', error: '실패' });
    ok(x.code === 0 && (!x.names || !x.names.length), '오류 답은 이름 안 붙임');

    // ══ ③ 화면 ══════════════════════════════════════════════════════════════════════════
    console.log('③ 화면(390·884)');
    let srv = null, browser = null;
    try {
        const jwt = require('jsonwebtoken');
        const env = { ...process.env, JWT_SECRET: 'verify1364', PORT: String(PORT), LUCKY_TABLE: 'lucky_events_v1364' };
        delete env.ANTHROPIC_API_KEY; delete env.RENDER;
        srv = spawn(process.execPath, ['-r', './scripts/ro-preload-711.js', '-e', `process.env.ANTHROPIC_API_KEY=''; require('./server.js');`],
            { cwd: ROOT, env, stdio: ['ignore', fs.openSync(path.join(TMP, 'server.log'), 'w'), fs.openSync(path.join(TMP, 'server.err'), 'w')] });
        let up = false;
        for (let i = 0; i < 60; i++) { await sleep(1000); try { const r = await fetch(`http://localhost:${PORT}/api/public/version`); if (r.status === 200) { up = true; break; } } catch (_) { } }
        ok(up, '로컬 서버 읽기 전용 기동(' + PORT + ') · /api/public/version 200');
        if (!up) throw new Error('server not up');
        const { Client } = require('pg');
        const db = new Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } }); await db.connect();
        const ceo = (await db.query(`SELECT id, name FROM users WHERE position='대표' AND deleted_at IS NULL LIMIT 1`)).rows[0];
        const stf = (await db.query(`SELECT id, name, position FROM users WHERE role <> 'admin' AND deleted_at IS NULL ORDER BY id LIMIT 1`)).rows[0];
        await db.end();
        const admin = { id: ceo.id, name: ceo.name, position: '대표', role: 'admin' };
        const staff = { id: stf.id, name: stf.name, position: stf.position || '사원', role: 'user' };
        const NAME1 = '스토어 옵션·상세 수정', NAME_OLD = '산하홍 영상', NAME_OTHER = '다른 직원 채팅';
        const mkSeed = (me, other) => {
            const now = Date.now(), DAY = 86400e3;
            const O = (id, ago, content, extra) => Object.assign({ id, content, status: '완료', created_at: new Date(now - ago).toISOString(), processed_at: new Date(now - ago + 30e3).toISOString(), created_by: '검증1364', created_by_id: me, mine_hidden: false, has_image: false, reply_to: null, followed_by: null, thread_name: null, thread_name_set: false, steps: [], result: { type: 'desk_answer', answer: `${id}번 답변입니다.` } }, extra || {});
            return [
                O(900, 5 * 60e3, '스토어 노지감귤 옵션 상세 고쳐줘', { thread_name: NAME1 }), O(901, 4 * 60e3, '사진도 바꿔줘', { reply_to: 900 }),
                O(880, 20 * 60e3, '산하홍 상품 영상 만들어 줄래? 30초짜리로'),
                O(700, 40 * DAY, '지난달 산하홍 홍보 영상 만들어줘', { mine_hidden: true, thread_name: NAME_OLD }),
                O(790, DAY, '다른 직원의 문의', { created_by: '다른직원', created_by_id: other, thread_name: NAME_OTHER }),
                O(600, 50 * DAY, '이름 없는 옛 채팅의 첫 지시 글', { mine_hidden: true }),   // #1365 이름 없는 이력 줄 = 첫 글
            ];
        };
        const { chromium } = require('playwright');
        browser = await chromium.launch();
        const open = async (user, vw) => {
            const other = user.id === admin.id ? staff.id : admin.id;
            const st = { orders: mkSeed(user.id, other), writes: [] };
            const ctx = await browser.newContext({ viewport: vw, hasTouch: vw.width < 700 });
            const pg = await ctx.newPage(); const errors = [];
            pg.on('pageerror', e => errors.push(String(e)));
            pg.on('dialog', d => d.dismiss());
            const json = (route, body, status) => route.fulfill({ status: status || 200, contentType: 'application/json', body: JSON.stringify(body) });
            await pg.route('**/api/**', route => {
                const rq = route.request();
                if (rq.method() === 'GET') return route.continue();
                const p = new URL(rq.url()).pathname; let body = null; try { body = JSON.parse(rq.postData() || 'null'); } catch (_) { }
                st.writes.push({ m: rq.method(), p, body });
                let m;
                if ((m = /\/orders\/(\d+)\/name$/.exec(p)) && rq.method() === 'PUT') {
                    const o = st.orders.find(x => x.id === Number(m[1]) && !x.reply_to);
                    if (!o || (user.role !== 'admin' && o.created_by_id !== user.id)) return json(route, { error: '내 채팅의 첫 지시에만 이름을 붙일 수 있어요' }, 400);
                    const n = String(body.name || '').replace(/\s+/g, ' ').trim().slice(0, 40).trim();
                    o.thread_name = n || null; o.thread_name_set = !!n;
                    return json(route, { id: o.id, thread_name: o.thread_name, thread_name_set: o.thread_name_set });
                }
                if ((m = /\/orders\/(\d+)\/hide-mine$/.exec(p))) { const o = st.orders.find(x => x.id === Number(m[1])); if (o) o.mine_hidden = !(body && body.hide === false); return json(route, { ok: true }); }
                return json(route, { ok: true });
            });
            await pg.route('**/api/agent-office/desk/orders*', route => {
                if (route.request().method() !== 'GET') return route.fallback();
                const sp = new URL(route.request().url()).searchParams; let rows = st.orders.slice().sort((a, b) => b.id - a.id);
                if (sp.get('ids')) return json(route, { orders: [], light: true });
                if (sp.get('history') === '1') {
                    if (user.role !== 'admin') rows = rows.filter(o => o.created_by_id === user.id);
                    const q = sp.get('q'); if (q) rows = rows.filter(o => [o.content, o.thread_name, o.result && o.result.answer].some(v => String(v || '').includes(q)));
                } else rows = rows.filter(o => o.created_by_id === user.id && !o.mine_hidden);
                return json(route, { orders: rows.map(o => Object.assign({}, o)).slice(0, Number(sp.get('limit')) || 40) });
            });
            const tok = jwt.sign(user, 'verify1364', { expiresIn: '30m' });
            await pg.goto(`http://localhost:${PORT}/`, { waitUntil: 'domcontentloaded' });
            await pg.evaluate(([t, u]) => { localStorage.setItem('jwt_token', t); localStorage.setItem('jwt_user', JSON.stringify(u)); localStorage.setItem('akm_last_page', 'agent-office'); localStorage.removeItem('akm_desk_view'); }, [tok, user]);
            await pg.reload({ waitUntil: 'networkidle' }); await pg.waitForTimeout(2500);
            await pg.evaluate(() => { const n = document.querySelector('.nav-item[data-page="agent-office"]'); if (n) n.click(); else if (typeof switchPage === 'function') switchPage('agent-office'); });
            await pg.waitForSelector('#desk-list .desk-thread-box, #desk-list .desk-empty', { timeout: 20000 }); await pg.waitForTimeout(900);
            return { pg, st, errors, ctx };
        };
        const shot = async (pg, name) => { if (!SHOT) return; try { fs.mkdirSync(SHOT, { recursive: true }); await pg.screenshot({ path: path.join(SHOT, name + '.png'), fullPage: false }); } catch (_) { } };
        const overflow = pg => pg.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
        const tap = async (pg, sel) => { const el = await pg.$(sel); if (!el) return false; await el.scrollIntoViewIfNeeded().catch(() => { }); const b = await el.boundingBox(); if (!b) return false; if (pg.viewportSize().width < 700) await pg.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2); else await el.click(); return true; };
        // ✎ 누름 영역 44 — 보이는 단추 둘레 8px 바깥을 눌러도 그 단추가 잡히는지(elementFromPoint)
        const hit44 = (pg, sel) => pg.evaluate(s => { const b = document.querySelector(s); if (!b) return null; const r = b.getBoundingClientRect(); const at = (x, y) => { const e = document.elementFromPoint(x, y); return !!(e && e.closest('.desk-name-btn') === b); };
            return { w: r.width, h: r.height, edges: [at(r.left - 7, r.top + r.height / 2), at(r.right + 7, r.top + r.height / 2), at(r.left + r.width / 2, r.top - 7), at(r.left + r.width / 2, r.bottom + 7)] }; }, sel);

        for (const vw of [{ width: 390, height: 844 }, { width: 884, height: 1000 }]) {
            const W = vw.width;
            const S = await open(staff, vw);
            const pg = S.pg;
            const head = id => pg.evaluate(i => { const h = document.querySelector(`#desk-list .desk-thread-box[data-th="${i}"] .desk-th-head`); if (!h) return null; const nm = h.querySelector('.desk-th-name'), sum = h.querySelector('.desk-th-sum'), bt = h.querySelector('.desk-name-btn'), ed = h.querySelector('.desk-name-in');
                const r = x => x ? x.getBoundingClientRect() : null; return { name: nm ? nm.textContent : null, sum: sum ? sum.textContent : null, btn: !!bt, edit: ed ? { v: ed.value, focus: document.activeElement === ed } : null, sumR: r(sum), btnR: r(bt) }; }, id);
            let h = await head(900);
            ok(h && h.name === NAME1, `[${W}] 이름 있는 채팅 = 머리에 이름`, h);
            h = await head(880);
            ok(h && h.name === null && /산하홍 상품 영상/.test(h.sum), `[${W}] 이름 없는 채팅 = 종전처럼 첫 글`, h);
            ok(h && h.btn, `[${W}] 본인 채팅에 ✎`);
            if (W === 390 && h && h.sumR && h.btnR) ok(Math.abs((h.sumR.top + h.sumR.height / 2) - (h.btnR.top + h.btnR.height / 2)) < 12, `[390] ✎ 가 이름과 같은 줄(따로 떨어지지 않음)`, { s: h.sumR, b: h.btnR });
            const hb = await hit44(pg, '#desk-list .desk-thread-box[data-th="900"] .desk-name-btn');
            ok(hb && hb.edges.every(Boolean), `[${W}] ✎ 누름 영역 44(보이는 ${hb && Math.round(hb.w)}px · 둘레 7px 바깥도 잡힘)`, hb);
            ok(!(await overflow(pg)), `[${W}] 가로 넘침 없음`);
            await shot(pg, `1364-${W}-chat`);

            // ✎ → 칸 · 쓰는 중 값 그대로 · 목록 새로고침(12초)이 와도 유지 · 저장 때 40자
            await tap(pg, '#desk-list .desk-thread-box[data-th="900"] .desk-name-btn'); await pg.waitForTimeout(300);
            h = await head(900);
            ok(h && h.edit && h.edit.v === NAME1 && h.edit.focus, `[${W}] ✎ → 지금 이름이 든 칸에 커서`, h);
            const LONG = '노지감귤 가정용 로얄과 옵션 상세 사진 교체와 태그 정리까지 한 번에 하는 채팅 이름 아주 길게';
            await pg.keyboard.press('Control+A'); await pg.keyboard.type(LONG, { delay: 5 });
            h = await head(900);
            ok(h && h.edit && h.edit.v === LONG, `[${W}] 쓰는 중에는 칸 값을 안 바꿈(${LONG.length}자 그대로)`, h && h.edit);
            if (W === 390) {
                await pg.waitForTimeout(13500);   // 목록 새로고침 한 번 지나감
                h = await head(900);
                ok(h && h.edit && h.edit.v === LONG && h.edit.focus, '[390] 목록 새로고침이 와도 쓰던 이름·커서 유지', h && h.edit);
            }
            await shot(pg, `1364-${W}-edit`);
            await tap(pg, '#desk-list .desk-thread-box[data-th="900"] [data-act="namesave"]'); await pg.waitForTimeout(500);
            const put = S.st.writes.filter(w => w.m === 'PUT' && /\/orders\/900\/name$/.test(w.p)).pop();
            ok(put && put.body.name === LONG.slice(0, 40).trim() && put.body.name.length <= 40, `[${W}] 저장 = 한 번 정리해 40자로 보냄`, put && put.body);
            h = await head(900);
            ok(h && !h.edit && h.name === LONG.slice(0, 40).trim(), `[${W}] 저장 뒤 머리에 새 이름`, h);
            ok(await pg.evaluate(() => { const a = document.activeElement; return !!(a && a.classList.contains('desk-name-btn')); }), `[${W}] 저장 뒤 커서가 ✎ 로 돌아옴`);
            // Esc = 취소(보내지 않음)
            const nPut = S.st.writes.filter(w => w.m === 'PUT').length;
            await tap(pg, '#desk-list .desk-thread-box[data-th="900"] .desk-name-btn'); await pg.waitForTimeout(200);
            await pg.keyboard.type('취소할 이름'); await pg.keyboard.press('Escape'); await pg.waitForTimeout(300);
            h = await head(900);
            ok(h && !h.edit && S.st.writes.filter(w => w.m === 'PUT').length === nPut && h.name === LONG.slice(0, 40).trim(), `[${W}] Esc = 칸 닫힘·보내지 않음`, h);
            // 이름 없던 채팅 = Enter 로 저장
            await tap(pg, '#desk-list .desk-thread-box[data-th="880"] .desk-name-btn'); await pg.waitForTimeout(200);
            h = await head(880);
            ok(h && h.edit && h.edit.v === '', `[${W}] 이름 없던 채팅 = 빈 칸(첫 글을 미리 넣지 않음)`, h && h.edit);
            await pg.keyboard.type('산하홍 영상 30초'); await pg.keyboard.press('Enter'); await pg.waitForTimeout(500);
            h = await head(880);
            ok(h && h.name === '산하홍 영상 30초' && !h.edit, `[${W}] Enter = 저장`, h);
            ok(!(await overflow(pg)), `[${W}] 고친 뒤에도 가로 넘침 없음`);

            const chatSum = await pg.evaluate(() => Array.from(document.querySelectorAll('#desk-list .desk-th-sum')).map(e => ({ t: e.textContent, named: !!e.querySelector('.desk-th-name') })));
            ok(chatSum.length >= 2 && chatSum.some(s => s.named) && chatSum.every(s => !s.named || !/스토어 노지감귤|산하홍 상품 영상/.test(s.t)), `[${W}] #1365 채팅 머리 = 이름만(첫 글 안 붙음)`, chatSum);
            // 이전 채팅 이력 = 줄에 이름 · 이름으로 찾기 · 펼친 머리에 이름·✎
            await pg.click('#desk-tabs .desk-tab[data-tab="all"]'); await pg.waitForSelector('#desk-list .desk-h-item', { timeout: 15000 }); await pg.waitForTimeout(500);
            const row = id => pg.evaluate(i => { const it = document.querySelector(`#desk-list .desk-h-item[data-th="${i}"]`); if (!it) return null; const n = it.querySelector('.desk-h-row .desk-h-name'); return { name: n ? n.textContent : null, text: it.querySelector('.desk-h-text').textContent }; }, id);
            let rw = await row(700);
            ok(rw && rw.name === NAME_OLD && rw.text === NAME_OLD && !/지난달 산하홍/.test(rw.text), `[${W}] #1365 이력 줄 = 이름만(첫 글 안 붙음)`, rw);
            const rw0 = await row(600);
            ok(rw0 && rw0.name === null && rw0.text === '이름 없는 옛 채팅의 첫 지시 글', `[${W}] #1365 이름 없는 이력 줄 = 첫 글`, rw0);
            await shot(pg, `1365-${W}-hist-rows`);
            await pg.fill('#desk-hist-q', NAME_OLD); await pg.waitForTimeout(1500);
            const ids = await pg.evaluate(() => Array.from(document.querySelectorAll('#desk-list .desk-h-item')).map(e => Number(e.dataset.th)));
            ok(ids.includes(700) && !ids.includes(900), `[${W}] 이름으로 찾기`, ids);
            await tap(pg, '#desk-list .desk-h-item[data-th="700"] .desk-h-row'); await pg.waitForTimeout(500);
            const bh = await pg.evaluate(() => { const h = document.querySelector('#desk-list .desk-h-item[data-th="700"] .desk-h-head'); return h ? { name: (h.querySelector('.desk-h-name') || {}).textContent || null, btn: !!h.querySelector('.desk-name-btn') } : null; });
            ok(bh && bh.name === NAME_OLD && bh.btn, `[${W}] 펼친 대화 머리에 이름·✎`, bh);
            await tap(pg, '#desk-list .desk-h-item[data-th="700"] .desk-h-head .desk-name-btn'); await pg.waitForTimeout(300);
            const stillOpen = await pg.evaluate(() => { const it = document.querySelector('#desk-list .desk-h-item[data-th="700"]'); const i = it && it.querySelector('.desk-name-in'); return { open: !!(it && it.classList.contains('open')), edit: !!i, focus: document.activeElement === i }; });
            ok(stillOpen.open && stillOpen.edit && stillOpen.focus, `[${W}] 이력에서 ✎ = 대화가 접히지 않고 칸이 열림`, stillOpen);
            await pg.keyboard.press('Escape'); await pg.waitForTimeout(200);
            ok(!(await overflow(pg)), `[${W}] 이력 가로 넘침 없음`);
            await shot(pg, `1364-${W}-hist`);
            ok(S.errors.length === 0, `[${W}] 화면 오류 0`, S.errors);
            await S.ctx.close();
        }
        // 대표 = 이력에서 남의 채팅도 ✎ · 직원 PUT 거절 안내
        const A = await open(admin, { width: 884, height: 1000 });
        await A.pg.click('#desk-tabs .desk-tab[data-tab="all"]'); await A.pg.waitForSelector('#desk-list .desk-h-item[data-th="790"]', { timeout: 15000 });
        await A.pg.click('#desk-list .desk-h-item[data-th="790"] .desk-h-row'); await A.pg.waitForTimeout(400);
        ok(await A.pg.evaluate(() => !!document.querySelector('#desk-list .desk-h-item[data-th="790"] .desk-h-head .desk-name-btn')), '[대표] 남의 채팅에도 ✎');
        ok(A.errors.length === 0, '[대표] 화면 오류 0', A.errors);
        await A.ctx.close();
    } catch (e) { ok(false, '화면 검증 중 오류', String(e && e.stack || e).slice(0, 400)); }
    finally { if (browser) await browser.close().catch(() => { }); if (srv) srv.kill(); }

    console.log(`\n#1364 결과 ${pass}/${pass + fail}`);
    process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
