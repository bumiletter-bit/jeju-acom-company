// #1454 대표만 보는 화면 저장소 검증 — owner-pages.js 를 가짜 app·가짜 DB 로 돌린다 · 실DB·실서버·네트워크 0
//   권한 판정(ownerOnly·isOwnerUser)은 server.js 의 진짜 줄을 떼어 씀 · 토큰은 이 검증이 그때 만든 가짜 값
//   돌리기 = node scripts/verify-1454-owner-pages.js   (마지막 줄 = 합계 n/n)
'use strict';
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const ROOT = path.join(__dirname, '..');
const rd = f => fs.readFileSync(path.join(ROOT, f), 'utf8').split('\r\n').join('\n');
const mount = require(path.join(ROOT, 'owner-pages.js'));
let pass = 0, fail = 0;
const ok = (c, name) => { if (c) pass++; else { fail++; console.log('  ✗ ' + name); } };
const sec = t => console.log('\n■ ' + t);

const S = rd('server.js');
const oi = S.indexOf('function ownerOnly(req, res, next) {');
const own = new Function(S.match(/const isOwnerUser = [^\n]+/)[0] + '\n' + S.slice(oi, S.indexOf('\n}\n', oi) + 2) + '\nreturn ownerOnly;')();

function world() {
    const w = { rows: new Map(), sql: [], t: Date.parse('2026-12-16T05:00:00Z'), logs: [], routes: {} };
    const pool = { query: async (text, params) => {
        const q = String(text).replace(/\s+/g, ' ').trim(); w.sql.push(q.slice(0, 60));
        if (w.dbDown) throw new Error('db down');
        if (/^CREATE TABLE IF NOT EXISTS owner_pages/.test(q)) return { rows: [] };
        if (/^SELECT key, body, meta, updated_at FROM owner_pages WHERE key = ANY/.test(q)) return { rows: [...w.rows.values()].filter(r => params[0].includes(r.key)).map(r => ({ ...r })) };
        if (/^SELECT body FROM owner_pages WHERE key = \$1/.test(q)) { const r = w.rows.get(params[0]); return { rows: r ? [{ body: r.body }] : [] }; }
        if (/^SELECT meta->>'sha' AS sha FROM owner_pages WHERE key = \$1/.test(q)) { const r = w.rows.get(params[0]); return { rows: r ? [{ sha: r.meta.sha }] : [] }; }
        if (/^INSERT INTO owner_pages/.test(q)) { w.rows.set(params[0], { key: params[0], body: params[1], meta: JSON.parse(params[2]), updated_at: new Date(w.t).toISOString() }); w.writes = (w.writes || 0) + 1; return { rows: [], rowCount: 1 }; }
        throw new Error('가짜 DB 가 모르는 문장: ' + q.slice(0, 80));
    } };
    const app = { get: (p, ...f) => { w.routes['GET ' + p] = f; }, post: (p, ...f) => { w.routes['POST ' + p] = f; } };
    const authMiddleware = (req, res, next) => { if (!req.user) return res.status(401).json({ error: '인증이 필요합니다' }); next(); };
    w.api = mount(app, { pool, authMiddleware, ownerOnly: own, now: () => w.t, log: (...a) => w.logs.push(a.join(' ')) });
    w.call = async (route, req) => {
        const res = { code: 200, headers: {}, body: undefined, set(k, v) { this.headers[k.toLowerCase()] = v; return this; }, status(c) { this.code = c; return this; }, json(o) { this.body = o; this.done = true; return this; } };
        req = Object.assign({ headers: {}, body: {}, ip: '10.0.0.1' }, req || {});
        const chain = w.routes[route]; let i = 0;
        const next = async () => { const f = chain[i++]; if (f) await f(req, res, next); };
        await next(); return res;
    };
    return w;
}
const OWNER = { id: 1, role: 'admin', position: '대표' }, ADMIN = { id: 2, role: 'admin', position: '과장' }, STAFF = { id: 3, role: 'staff', position: '사원' };
const TOKEN = crypto.randomBytes(32).toString('hex'), auth = t => ({ authorization: 'Bearer ' + t });
const seedToken = w => w.rows.set('push_token_hash', { key: 'push_token_hash', body: mount.sha(TOKEN), meta: {}, updated_at: 'x' });

(async () => {
    sec('1. 읽기 = 대표만 · no-store');
    { const w = world(); seedToken(w);
      w.rows.set('board_html', { key: 'board_html', body: '<p>화면</p>', meta: { sha: 'a', bytes: 9 }, updated_at: '2026-12-16T00:00:00Z' });
      w.rows.set('signals', { key: 'signals', body: JSON.stringify({ meta: { base_month: '2026-11' } }), meta: { sha: 'b', fetched_at: '2026-12-16 06:30' }, updated_at: '2026-12-16T00:00:00Z' });
      ok(Object.keys(w.routes).sort().join() === 'GET /api/owner/board,GET /api/owner/stock,GET /api/owner/stock/search,POST /api/owner/push', '길 = 읽기 1 · 받기 1 · 종목 찾기·보기(#1454-c)뿐');
      ok(w.routes['GET /api/owner/board'].length === 3, '읽기 = 로그인 → 대표만 → 처리 순서');
      let r = await w.call('GET /api/owner/board', {}); ok(r.code === 401, '로그인 없음 = 401');
      r = await w.call('GET /api/owner/board', { user: STAFF }); ok(r.code === 403 && !JSON.stringify(r.body).includes('화면'), '직원 = 403 · 본문 0');
      r = await w.call('GET /api/owner/board', { user: ADMIN }); ok(r.code === 403 && !JSON.stringify(r.body).includes('화면'), '관리자(대표 아님) = 403 · 본문 0');
      r = await w.call('GET /api/owner/board', { user: OWNER });
      ok(r.code === 200 && r.body.html === '<p>화면</p>' && r.body.signals.meta.base_month === '2026-11', '대표 = 화면·자료');
      ok(/no-store/.test(r.headers['cache-control'] || ''), 'Cache-Control no-store');
      ok(r.body.meta.signals.fetched_at === '2026-12-16 06:30' && r.body.meta.signals.updated_at && r.body.meta.board_html.bytes === 9, '「언제 자료인지」 = meta(받은 시각·저장 시각)');
      ok(!JSON.stringify(r.body).includes(mount.sha(TOKEN)) && !JSON.stringify(r.body).includes('push_token'), '토큰 해시 줄은 응답에 없음'); }
    { const w = world(); const r = await w.call('GET /api/owner/board', { user: OWNER }); ok(r.code === 200 && r.body.html === '' && r.body.signals === null && r.body.experts === null && r.body.meta.signals === null && r.body.meta.experts === null, '아직 자료 없음 = 빈 값(오류 아님)'); }
    { const w = world(); w.rows.set('signals', { key: 'signals', body: '{깨짐', meta: {}, updated_at: 'x' }); const r = await w.call('GET /api/owner/board', { user: OWNER }); ok(r.code === 200 && r.body.signals === null, '깨진 자료 = null(화면이 「자료 대기」)'); }
    { const w = world(); w.dbDown = true; const r = await w.call('GET /api/owner/board', { user: OWNER }); ok(r.code === 500 && /no-store/.test(r.headers['cache-control']), 'DB 오류 = 500 · no-store'); w.dbDown = false; const r2 = await w.call('GET /api/owner/board', { user: OWNER }); ok(r2.code === 200, '그 뒤 다시 됨(표 만들기 재시도)'); }

    sec('2. 받기 = 나스 토큰 · 허용 key · 크기 · 같은 내용');
    { const w = world();
      let r = await w.call('POST /api/owner/push', { headers: auth(TOKEN), body: { key: 'signals', body: '{}' } }); ok(r.code === 503 && !w.writes, '토큰을 안 심은 서버 = 503(받기 닫힘)');
      seedToken(w);
      r = await w.call('POST /api/owner/push', { body: { key: 'signals', body: '{}' } }); ok(r.code === 401, '토큰 없음 = 401');
      r = await w.call('POST /api/owner/push', { user: OWNER, body: { key: 'signals', body: '{}' } }); ok(r.code === 401, '대표 로그인만으로는 못 넣음(토큰 길 전용)');
      r = await w.call('POST /api/owner/push', { headers: auth(mount.sha(TOKEN)), body: { key: 'signals', body: '{}' } }); ok(r.code === 401, '해시 값을 토큰으로 내도 401');
      ok(!w.writes, '여기까지 쓰기 0'); }
    { const w = world(); seedToken(w); const body = JSON.stringify({ meta: { base_month: '2026-11' }, now: {} });
      let r = await w.call('POST /api/owner/push', { headers: auth(TOKEN), body: { key: 'signals', body, meta: { fetched_at: '2026-12-16 06:30', base_month: '2026-11', ok: true, evil: 'x', note: 'n'.repeat(500) } } });
      ok(r.code === 200 && r.body.ok && r.body.same === false && w.writes === 1 && /no-store/.test(r.headers['cache-control']), '맞는 토큰 = 저장 1번 · no-store');
      const m = w.rows.get('signals').meta; ok(m.sha === mount.sha(body) && m.bytes === Buffer.byteLength(body) && m.fetched_at === '2026-12-16 06:30' && m.ok === true && m.evil === undefined && m.note.length === 200 && m.pushed_at, 'meta = 해시·크기·받은 시각 + 허용 칸만(긴 글 자름)');
      r = await w.call('POST /api/owner/push', { headers: auth(TOKEN), body: { key: 'signals', body } }); ok(r.body.same === true && w.writes === 1, '같은 내용 = 안 씀');
      r = await w.call('POST /api/owner/push', { headers: auth(TOKEN), body: { key: 'signals', body: body + ' ' } }); ok(r.body.same === false && w.writes === 2, '달라지면 씀');
      for (const key of ['push_token_hash', 'owner_sms', '', 'SIGNALS', '__proto__', 'constructor']) { r = await w.call('POST /api/owner/push', { headers: auth(TOKEN), body: { key, body: 'x' } }); ok(r.code === 400, '받지 않는 key 「' + key + '」 = 400'); }
      ok(w.rows.get('push_token_hash').body === mount.sha(TOKEN) && w.writes === 2, '토큰 줄은 이 길로 못 바꿈');
      r = await w.call('POST /api/owner/push', { headers: auth(TOKEN), body: { key: 'signals', body: '[1]' } }); ok(r.code === 400, 'signals 가 JSON 객체 아님 = 400');
      r = await w.call('POST /api/owner/push', { headers: auth(TOKEN), body: { key: 'signals', body: '{깨짐' } }); ok(r.code === 400, 'signals 깨진 JSON = 400');
      r = await w.call('POST /api/owner/push', { headers: auth(TOKEN), body: { key: 'board_html', body: '' } }); ok(r.code === 400, '빈 본문 = 400');
      r = await w.call('POST /api/owner/push', { headers: auth(TOKEN), body: { key: 'board_html', body: { a: 1 } } }); ok(r.code === 400, '글이 아닌 본문 = 400');
      r = await w.call('POST /api/owner/push', { headers: auth(TOKEN), body: { key: 'board_html', body: 'a'.repeat(mount.PUSH_KEYS.board_html + 1) } }); ok(r.code === 413, '상한 넘음 = 413');
      r = await w.call('POST /api/owner/push', { headers: auth(TOKEN), body: { key: 'board_html', body: '<html>가</html>' } }); ok(r.code === 200 && w.rows.get('board_html').body === '<html>가</html>', '화면 html 저장');
      ok(w.writes === 3, '거절된 것은 쓰기 0');
      // #1454-f experts
      r = await w.call('POST /api/owner/push', { headers: auth(TOKEN), body: { key: 'experts', body: '[]' } }); ok(r.code === 400, 'experts 가 JSON 객체 아님 = 400');
      r = await w.call('POST /api/owner/push', { headers: auth(TOKEN), body: { key: 'experts', body: JSON.stringify({ pad: 'a'.repeat(mount.PUSH_KEYS.experts) }) } }); ok(r.code === 413 && mount.PUSH_KEYS.experts === 256 * 1024, 'experts 상한 256KB 넘음 = 413');
      r = await w.call('POST /api/owner/push', { headers: auth(TOKEN), body: { key: 'experts', body: JSON.stringify({ updated: '2026-12-16', people: [] }), meta: { fetched_at: '2026-12-16 05:30' } } }); ok(r.code === 200 && w.writes === 4, 'experts 저장');
      r = await w.call('GET /api/owner/board', { user: OWNER }); ok(r.body.experts && r.body.experts.updated === '2026-12-16' && r.body.meta.experts.fetched_at === '2026-12-16 05:30' && r.body.html === '<html>가</html>', '대표 읽기에 experts 와 그 meta 같이');
      r = await w.call('GET /api/owner/board', { user: STAFF }); ok(r.code === 403, '직원은 여전히 403');
      r = await w.call('POST /api/owner/push', { headers: auth(TOKEN), body: { key: 'videos', body: JSON.stringify({ checked_at: '2026-12-17 06:30', people: {} }) } }); ok(r.code === 200 && w.writes === 5 && mount.PUSH_KEYS.videos === 64 * 1024, 'videos 저장(64KB 상한)');
      r = await w.call('GET /api/owner/board', { user: OWNER }); ok(r.body.videos.checked_at === '2026-12-17 06:30' && r.body.experts.updated === '2026-12-16' && r.body.meta.videos.bytes > 0, 'videos 를 넣어도 experts 는 그대로(key 따로)');
      r = await w.call('POST /api/owner/push', { headers: auth(TOKEN), body: { key: 'videos', body: '"글"' } }); ok(r.code === 400, 'videos 가 JSON 객체 아님 = 400'); }

    sec('3. 토큰 틀림 되풀이 = 15분 쉼');
    { const w = world(); seedToken(w); const bad = auth('x'.repeat(40));
      for (let i = 0; i < 5; i++) { const r = await w.call('POST /api/owner/push', { headers: bad, body: { key: 'signals', body: '{}' } }); ok(r.code === 401, '틀림 ' + (i + 1) + '번째 = 401'); }
      let r = await w.call('POST /api/owner/push', { headers: bad, body: { key: 'signals', body: '{}' } }); ok(r.code === 429, '6번째 = 429');
      r = await w.call('POST /api/owner/push', { headers: auth(TOKEN), body: { key: 'signals', body: '{}' } }); ok(r.code === 429 && !w.writes, '막힌 동안은 맞는 토큰도 429(같은 곳)');
      r = await w.call('POST /api/owner/push', { headers: auth(TOKEN), ip: '10.0.0.9', body: { key: 'signals', body: '{}' } }); ok(r.code === 200, '다른 곳에서는 됨');
      w.t += 16 * 60000; r = await w.call('POST /api/owner/push', { headers: auth(TOKEN), body: { key: 'signals', body: '{"a":1}' } }); ok(r.code === 200, '15분 뒤 풀림');
      ok(!w.logs.join(' ').includes(TOKEN) && !w.logs.join(' ').includes(mount.sha(TOKEN)), '로그에 토큰·해시 없음'); }
    { const w = world(); seedToken(w); const bad = i => ({ authorization: 'Bearer ' + 'x'.repeat(40), 'x-forwarded-for': '1.2.3.' + i + ', 172.16.0.7' }); let r;
      for (let i = 0; i < 5; i++) r = await w.call('POST /api/owner/push', { headers: bad(i), body: { key: 'signals', body: '{}' } });
      r = await w.call('POST /api/owner/push', { headers: bad(99), body: { key: 'signals', body: '{}' } }); ok(r.code === 429, '앞쪽 주소를 바꿔 가며 보내도 마지막 값으로 셈 = 429');
      const n0 = w.sql.filter(q => q.startsWith('SELECT body FROM owner_pages')).length;
      for (let i = 0; i < 3; i++) await w.call('POST /api/owner/push', { headers: auth(TOKEN), ip: '10.9.9.9', body: { key: 'signals', body: '{"a":' + i + '}' } });
      ok(w.sql.filter(q => q.startsWith('SELECT body FROM owner_pages')).length - n0 <= 1, '토큰 해시는 1분 기억(3번 넣어도 해시 조회 1번까지)');
      w.rows.get('push_token_hash').body = mount.sha('z'.repeat(64)); w.t += 61000; r = await w.call('POST /api/owner/push', { headers: auth(TOKEN), ip: '10.9.9.9', body: { key: 'signals', body: '{"b":1}' } }); ok(r.code === 401, '토큰을 바꿔 심으면 1분 뒤 옛 토큰 거절'); }

    sec('4. 새는 길 — 글자 확인');
    const M = rd('owner-pages.js'), Q = rd('scripts/desk/q.js'), B = rd('scripts/db-backup.js');
    ok(S.split("require('./owner-pages.js')(app, { pool, authMiddleware, ownerOnly });").length === 2, 'server.js 장착 1곳(넘기는 것 = pool·로그인·대표만)');
    ok(!/writeAudit|notifyTelegram|createNotification|agent_office_config|console\.log/.test(M), '모듈 = 감사 기록·알림·설정 표·본문 로그 없음');
    ok(/timingSafeEqual/.test(M) && !/process\.env/.test(M), '토큰 비교 = timingSafeEqual · 환경변수 안 씀');
    ok(!/<html|<!DOCTYPE|신호등|이은택|김영익|재고율|외통수/i.test(M) && !/신호등|이은택|김영익/.test(S.slice(S.indexOf("require('./owner-pages.js')") - 200, S.indexOf("require('./owner-pages.js')") + 400)), '저장소 코드에 화면·규칙·해설 글 없음');
    ok(S.split('owner_pages').length === 1, 'server.js 의 다른 곳은 이 표를 모름(설정 API·통계 SQL 에 이름 없음)');
    const q = require(path.join(ROOT, 'scripts/desk/q.js'));
    const denied = s => { try { q.ownerDeny(s); return false; } catch (_) { return true; } };
    for (const s of ['SELECT * FROM owner_pages', 'select body from "owner_pages" where key = \'signals\'', 'WITH x AS (SELECT 1) SELECT * FROM public.Owner_Pages', "SELECT query_to_xml('select * from own'||'er_pages', true, false, '')", 'SELECT * FROM U&"owner\\005Fpages"', "SELECT table_to_xml('x'::regclass, true, false, '')", "SELECT * FROM dblink('x','y')", "SELECT * FROM ts_stat('select to_tsvector(body) from own'||'er_pages')", "SELECT ts_rewrite('a'::tsquery, 'select 1')"]) ok(denied(s), '창구 조회 거절: ' + s.slice(0, 50));
    for (const s of ['SELECT 1', 'SELECT * FROM pending_orders LIMIT 1', "SELECT key FROM agent_office_config WHERE key = 'owner_sms'", 'SELECT owner, pages FROM t']) ok(!denied(s), '그 밖 조회는 그대로: ' + s.slice(0, 40));
    ok(Q.includes('async function runOne(c, sql) {\n    ownerDeny(sql);') && Q.includes('sql = clean(P.sqls[0]); ownerDeny(sql);'), 'q.js = 한 문장 길·여러 문장 길 둘 다 돌리기 직전에 거절');
    // 실제로 돌려 봄(가짜 DB) — 934 에서 한 문장 꼴이 거절 없이 돌던 것의 재발 막이
    { const mk = () => { const sent = []; const c = { query: async q => { sent.push(typeof q === 'string' ? q : q.text); return { rows: [{ key: 'x' }], rowCount: 1 }; }, release() {} }; return { sent, io: { pool: { connect: async () => c }, log: () => {}, err: () => {}, readFile: () => 'SELECT 1; SELECT key FROM owner_pages' } }; };
      const hit = w => w.sent.some(x => /owner/i.test(x));
      let w = mk(), code = await q.run(['SELECT key FROM owner_pages'], w.io); ok(code === 1 && !hit(w), '실행: 한 문장 꼴 = 거절·DB 로 안 감');
      w = mk(); code = await q.run(['SELECT 1', 'SELECT key FROM owner_pages'], w.io); ok(!hit(w), '실행: 여러 문장 꼴 = 그 문장만 DB 로 안 감');
      w = mk(); code = await q.run(['--cols', 'owner_pages'], w.io); ok(code === 1 && !hit(w), '실행: --cols owner_pages = 거절');
      w = mk(); code = await q.run(['--file', 'x.sql'], w.io); ok(!hit(w), '실행: --file 묶음 = 그 문장만 DB 로 안 감');
      w = mk(); code = await q.run(['SELECT 1'], w.io); ok(code === 0 && w.sent.includes('SELECT 1'), '실행: 보통 조회는 그대로'); }
    ok(B.includes("tables = tables.filter(t => t.table_name !== 'owner_pages');"), '백업 = 이 표는 안 담음');

    sec('종목 목록(stock_list) = 나스가 넣고 board 가 stocks 로 실어 줌');
    { const w = world(); seedToken(w); const items = n => Array.from({ length: n }, (_, i) => [String(100000 + i), 'Corp' + i, i % 2 ? 'KQ' : 'KS']);
      const push = o => w.call('POST /api/owner/push', { headers: auth(TOKEN), body: { key: 'stock_list', body: typeof o === 'string' ? o : JSON.stringify(o), meta: { fetched_at: '2026-12-16 18:00', ok: true } } });
      let r = await w.call('GET /api/owner/board', { user: OWNER }); ok(r.code === 200 && r.body.stocks === null && r.body.meta.stock_list === null, '목록 넣기 전 = stocks null');
      r = await push({ at: 'x', items: items(1999) }); ok(r.code === 400, '2,000줄 아래 = 안 받음(앞 것 유지)');
      r = await push('[["100000","a","KS"]]'); ok(r.code === 400, '배열만 보낸 꼴 = 안 받음');
      { const o = { at: 'x', items: items(2100) }; o.items[5] = ['12', 'bad', 'KS']; r = await push(o); ok(r.code === 400, '틀린 줄이 섞임 = 안 받음'); }
      ok(!w.rows.has('stock_list'), '거절된 목록은 줄 0');
      r = await push({ at: '2026-12-16 18:00', items: items(2100).concat([['069500', 'KODEX 200', 'ETF']]) }); ok(r.code === 200 && r.body.same === false, '바른 목록 = 받음(ETF 시장 칸 허용)');
      r = await w.call('GET /api/owner/board', { user: OWNER }); ok(Array.isArray(r.body.stocks) && r.body.stocks.length === 2101 && r.body.stocks[1].join() === '100001,Corp1,KQ' && r.body.meta.stock_list.count === 2101 && r.body.meta.stock_list.fetched_at === '2026-12-16 18:00', 'board = stocks [[코드, 이름, 시장]] · meta.stock_list.count');
      r = await push({ at: 'y', items: items(10) }); ok(r.code === 400 && JSON.parse(w.rows.get('stock_list').body).items.length === 2101, '짧은 새 목록은 앞 것을 안 덮음');
      ok(mount.PUSH_KEYS.stock_list === 512 * 1024, '크기 상한 512KB');
      w.rows.get('stock_list').body = JSON.stringify({ at: 'x', items: [['12', '<b>', 'KS']] }); r = await w.call('GET /api/owner/board', { user: OWNER }); ok(r.code === 200 && r.body.stocks === null, '표의 목록 줄이 꼴에 안 맞으면 board 는 stocks null(그대로 내보내지 않음)'); }

    console.log(`\n합계 ${pass}/${pass + fail}${fail ? ' · 실패 ' + fail : ''}`);
    process.exit(fail ? 1 : 0);
})().catch(e => { console.error('검증 오류:', e); process.exit(2); });
