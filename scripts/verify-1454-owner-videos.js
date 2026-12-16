// #1454-f 영상 [요약하기] 길 검증 — owner-videos.js 를 가짜 app·가짜 DB 로 · 실DB·실서버·바깥 호출 0
//   돌리기 = node scripts/verify-1454-owner-videos.js   (마지막 줄 = 합계 n/n)
'use strict';
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const ROOT = path.join(__dirname, '..');
const mount = require(path.join(ROOT, 'owner-videos.js')), pages = require(path.join(ROOT, 'owner-pages.js'));
let pass = 0, fail = 0;
const ok = (c, name) => { if (c) pass++; else { fail++; console.log('  ✗ ' + name); } };
const sec = t => console.log('\n■ ' + t);
const OWNER = { id: 1, position: '대표' }, ADMIN = { id: 2, role: 'admin', position: '과장' }, STAFF = { id: 3, position: '사원' };
const TOKEN = crypto.randomBytes(32).toString('hex'), auth = t => ({ authorization: 'Bearer ' + t });
const V = n => ('vid' + n + '________').slice(0, 11);   // 11자 가짜 영상 번호

function world(opts) {
    opts = opts || {};
    const w = { rows: new Map(), t: Date.parse('2026-12-16T05:00:00Z'), logs: [], routes: {}, q: 0, metaReads: 0, bodyReads: 0 };
    const pool = { query: async (text, p) => {
        const q = String(text).replace(/\s+/g, ' ').trim(); w.q++;
        if (/^CREATE TABLE IF NOT EXISTS owner_pages/.test(q)) return { rows: [] };
        if (/^SELECT body, meta FROM owner_pages WHERE key = \$1/.test(q)) { const r = w.rows.get(p[0]); return { rows: r ? [{ body: r.body, meta: JSON.parse(JSON.stringify(r.meta)) }] : [] }; }
        if (/^SELECT body FROM owner_pages WHERE key = \$1/.test(q)) { const r = w.rows.get(p[0]); return { rows: r ? [{ body: r.body }] : [] }; }
        if (/^SELECT key, meta FROM owner_pages WHERE key LIKE 'vjob:%' ORDER BY updated_at DESC LIMIT 300/.test(q)) { w.metaReads++; return { rows: (w.jobLimit === 0 ? [] : [...w.rows.values()]).filter(r => r.key.startsWith('vjob:')).map(r => ({ key: r.key, meta: JSON.parse(JSON.stringify(r.meta)) })) }; }
        if (/^SELECT key, body, meta FROM owner_pages WHERE key LIKE 'vjob:%' ORDER BY updated_at DESC LIMIT 300/.test(q)) { w.bodyReads++; } if (/^SELECT key, body, meta FROM owner_pages WHERE key LIKE 'vjob:%' ORDER BY updated_at DESC LIMIT 300/.test(q)) return { rows: [...w.rows.values()].filter(r => r.key.startsWith('vjob:')).map(r => ({ key: r.key, body: r.body, meta: JSON.parse(JSON.stringify(r.meta)) })) };
        if (/^INSERT INTO owner_pages \(key, body, meta, updated_at\) VALUES \(\$1, '', \$2::jsonb, NOW\(\)\) ON CONFLICT \(key\) DO UPDATE SET body = '', meta = EXCLUDED.meta/.test(q)) { w.rows.set(p[0], { key: p[0], body: '', meta: JSON.parse(p[1]) }); return { rowCount: 1, rows: [] }; }
        if (/^UPDATE owner_pages SET meta = \$2::jsonb, body = COALESCE\(\$4, body\), updated_at = NOW\(\) WHERE key = \$1 AND meta->>'status' = \$3 RETURNING key/.test(q)) { const r = w.rows.get(p[0]); if (!r || r.meta.status !== p[2]) return { rowCount: 0, rows: [] }; r.meta = JSON.parse(p[1]); if (p[3] != null) r.body = p[3]; return { rowCount: 1, rows: [{ key: r.key }] }; }
        throw new Error('가짜 DB 가 모르는 문장: ' + q.slice(0, 90));
    } };
    const app = { get: (p, ...f) => { w.routes['GET ' + p] = f; }, post: (p, ...f) => { w.routes['POST ' + p] = f; } };
    const authMiddleware = (req, res, next) => { if (!req.user) return res.status(401).json({ error: '인증' }); return next(); };
    const ownerOnly = (req, res, next) => { if (!(req.user && req.user.position === '대표')) return res.status(403).json({ error: '대표만' }); return next(); };
    w.api = mount(app, { pool, authMiddleware, ownerOnly, now: () => w.t, log: (...a) => w.logs.push(a.join(' ')) });
    w.call = async (route, req) => {
        const res = { code: 200, headers: {}, set(k, v) { this.headers[k.toLowerCase()] = v; return this; }, status(c) { this.code = c; return this; }, json(o) { this.body = o; return this; } };
        req = Object.assign({ headers: {}, body: {}, query: {}, ip: '10.0.0.1' }, req || {});
        const ch = w.routes[route]; let i = 0; const next = async () => { const f = ch[i++]; if (f) await f(req, res, next); }; await next(); return res;
    };
    if (!opts.noToken) w.rows.set('push_token_hash', { key: 'push_token_hash', body: pages.sha(TOKEN), meta: {} });
    const vids = Array.from({ length: 14 }, (_, i) => ({ title: '영상 ' + i, date: '2026-12-1' + (i % 6), channel: '채널', url: 'https://www.youtube.com/watch?v=' + V(i) }));
    w.rows.set('videos', { key: 'videos', body: JSON.stringify({ checked_at: 'x', people: { kim: vids.slice(0, 7), lee: vids.slice(7).concat([{ id: 'idfield_abc', title: 'id 칸', url: '' }, { title: '짧은 주소', url: 'https://youtu.be/shortlink01?t=3' }, { title: '이상한 주소', url: 'https://example.com/watch?v=TOOLONGVIDEOID' }]) } }), meta: {} });
    w.ask = id => w.call('POST /api/owner/video/summary', { user: OWNER, body: { id } });
    w.next = (h, ip) => w.call('POST /api/owner/video/next', { headers: h || auth(TOKEN), ip: ip || '10.0.0.1' });
    w.result = (b, h) => w.call('POST /api/owner/video/result', { headers: h || auth(TOKEN), body: b });
    w.list = () => w.call('GET /api/owner/video/summaries', { user: OWNER });
    return w;
}
const GOOD = { gist: '요지', stance: '비중을 줄이라고 함', caution: '금리', is_self: true, self_note: '본인 출연', model: 'm' };

(async () => {
    sec('1. 요청 = 대표만 · 목록에 있는 영상만 · 같은 영상 한 번');
    { const w = world();
      ok(Object.keys(w.routes).sort().join() === 'GET /api/owner/video/summaries,POST /api/owner/video/next,POST /api/owner/video/result,POST /api/owner/video/summary', '길 4개뿐');
      for (const [who, u, code] of [['로그인 없음', undefined, 401], ['직원', STAFF, 403], ['관리자(대표 아님)', ADMIN, 403]]) {
          let r = await w.call('POST /api/owner/video/summary', { user: u, body: { id: V(0) } }); ok(r.code === code, who + ' 요청 = ' + code);
          r = await w.call('GET /api/owner/video/summaries', { user: u }); ok(r.code === code, who + ' 읽기 = ' + code); }
      ok(![...w.rows.keys()].some(k => k.startsWith('vjob:')), '막힌 요청은 줄 0');
      for (const id of ['', 'short', V(0) + 'x', '../../etc/pw', 'vid0____ __', "vid0'--____"]) { const r = await w.ask(id); ok(r.code === 400, '영상 번호 꼴 아님 「' + id + '」 = 400'); }
      let r = await w.ask('notlisted01'); ok(r.code === 400 && /목록/.test(r.body.error), '목록에 없는 영상 = 400');
      r = await w.ask('TOOLONGVIDE'); ok(r.code === 400, '11자를 넘는 번호의 앞 11자는 목록으로 안 침');
      r = await w.ask(V(0)); ok(r.code === 200 && r.body.status === 'wait' && r.body.again === false && r.body.left === 9 && /no-store/.test(r.headers['cache-control']), '요청 = 기다림 · 남은 9 · no-store');
      ok(w.rows.get('vjob:' + V(0)).meta.title === '영상 0' && w.rows.get('vjob:' + V(0)).body === '', '줄 = key vjob:<번호> · 제목은 목록에서');
      r = await w.ask(V(0)); ok(r.code === 200 && r.body.again === true && r.body.status === 'wait', '같은 영상 다시 = 새 줄 없이 그 상태');
      r = await w.ask('idfield_abc'); ok(r.code === 200, '목록의 id 칸으로도 인정');
      r = await w.ask('shortlink01'); ok(r.code === 200, 'youtu.be 주소로도 인정');
      r = await w.list(); ok(r.code === 200 && Object.keys(r.body.items).length === 3 && r.body.items[V(0)].status === 'wait' && r.body.left === 7 && r.body.cap === 10 && /no-store/.test(r.headers['cache-control']), '읽기 = 상태 묶음 · 남은 7'); }

    sec('2. 하루 10편 · 날이 바뀌면 다시');
    { const w = world(); let r;
      for (let i = 0; i < 10; i++) { r = await w.ask(V(i)); ok(r.code === 200, (i + 1) + '번째 = 됨'); }
      r = await w.ask(V(10)); ok(r.code === 429 && /10편/.test(r.body.error), '11번째 = 429 안내');
      r = await w.ask(V(3)); ok(r.code === 200 && r.body.again === true, '상한 뒤에도 이미 요청한 영상의 상태는 보임');
      w.t += 86400000; r = await w.ask(V(10)); ok(r.code === 200 && r.body.left === 9, '다음 날(KST) = 다시 됨');
      const w2 = world(); w2.t = Date.parse('2026-12-16T14:59:00Z'); for (let i = 0; i < 10; i++) await w2.ask(V(i));
      w2.t = Date.parse('2026-12-16T15:01:00Z'); r = await w2.ask(V(11)); ok(r.code === 200, '날짜 경계 = 한국 자정(UTC 15:00)'); }

    sec('3. 나스 = 토큰 · 집기 · 결과');
    { const w = world(); let r;
      r = await w.next({}); ok(r.code === 401, '토큰 없음 = 401');
      r = await w.call('POST /api/owner/video/next', { user: OWNER }); ok(r.code === 401, '대표 로그인만으로는 안 됨');
      r = await w.next(auth(pages.sha(TOKEN))); ok(r.code === 401, '해시를 토큰으로 내도 401');
      r = await w.next(); ok(r.code === 200 && r.body.id === null, '요청 없음 = id null');
      const q0 = w.q; r = await w.next(); ok(r.body.id === null && w.q === q0, '없다고 확인된 뒤의 물음 = DB 0번(토큰은 1분 기억)');
      await w.ask(V(1)); w.t += 1000; await w.ask(V(2));
      r = await w.next(); ok(r.body.id === V(1) && r.body.url === 'https://www.youtube.com/watch?v=' + V(1) && r.body.title === '영상 1', '먼저 요청한 것부터 · 주소·제목');
      ok(w.rows.get('vjob:' + V(1)).meta.status === 'run' && w.rows.get('vjob:' + V(1)).meta.tries === 1, '집으면 요약 중');
      r = await w.list(); ok(r.body.items[V(1)].status === 'run' && r.body.items[V(2)].status === 'wait', '대표 화면 상태 = 요약 중 / 기다림');
      r = await w.result({ id: V(2), ok: true, result: GOOD }); ok(r.code === 409, '안 집은 요청에 결과 = 409');
      r = await w.result({ id: 'notlisted01', ok: true, result: GOOD }); ok(r.code === 409, '없는 요청에 결과 = 409');
      r = await w.result({ id: V(1), ok: true, result: { gist: '' } }); ok(r.code === 400, '요지 빈 결과 = 400');
      r = await w.result({ id: V(1), ok: true, result: GOOD }, {}); ok(r.code === 401, '결과도 토큰 필요');
      r = await w.result({ id: V(1), ok: true, result: { ...GOOD, gist: '가'.repeat(5000), extra: '<script>', is_self: 'yes', stance: 123 } });
      ok(r.code === 200 && r.body.ok === true, '결과 넣기');
      r = await w.list(); const it = r.body.items[V(1)];
      ok(it.status === 'done' && it.result.gist.length === 1500 && it.result.extra === undefined && it.result.is_self === null && it.result.stance === '123' && it.done_at, '결과 = 정해진 칸만 · 글자 상한 · 꼴 안 맞는 값은 null·글자로');
      r = await w.result({ id: V(1), ok: true, result: GOOD }); ok(r.code === 409, '끝난 요청에 다시 결과 = 409');
      r = await w.ask(V(1)); ok(r.body.again === true && r.body.status === 'done' && r.body.result.caution === '금리', '됨인 영상을 다시 누르면 결과 그대로(다시 요약 안 함)');
      { const before = JSON.stringify(w.rows.get('vjob:' + V(1))), l0 = (await w.list()).body.left; for (let i = 0; i < 5; i++) await w.ask(V(1)); ok(JSON.stringify(w.rows.get('vjob:' + V(1))) === before && (await w.list()).body.left === l0, '끝난 영상을 여러 번 눌러도 줄·하루 셈·누른 횟수 그대로(새로 안 만듦)'); }
      r = await w.next(); ok(r.body.id === V(2), '다음 것 집기');
      r = await w.result({ id: V(2), ok: false, error: '비공개 영상이에요' + 'x'.repeat(300) }); ok(r.body.ok === true, '실패 넣기');
      r = await w.list(); ok(r.body.items[V(2)].status === 'fail' && r.body.items[V(2)].error.length === 120 && r.body.items[V(2)].result === null, '실패 = 까닭 한 줄(120자)');
      r = await w.ask(V(2)); ok(r.code === 200 && r.body.again === false && r.body.status === 'wait', '실패한 영상만 다시 요청 됨');
      r = await w.list(); ok(r.body.left === 8, '하루 편수 = 됨 1 + 다시 기다리는 1(실패로 끝났던 것은 안 셈)');
      ok(!w.logs.join(' ').includes(TOKEN) && !w.logs.join(' ').match(/vid1|vid2|요지/), '로그에 토큰·영상 번호·결과 없음');
      const b0 = w.bodyReads; await w.next(); await w.ask(V(6)); await w.next(); await w.result({ id: V(6), ok: true, result: GOOD }); await w.ask(V(7));
      ok(w.bodyReads === b0 && w.metaReads > 0, '나스 집기·결과 넣기·새 요청의 하루 셈 = 결과 글을 안 읽음(상태 칸만)');
      await w.list(); ok(w.bodyReads === b0 + 1, '결과 글 묶음은 대표 화면 읽기에서만'); }

    sec('4. 늦어진 요청 되돌리기 · 토큰 틀림 · 준비 전');
    { const w = world(); let r; await w.ask(V(5));
      r = await w.next(); ok(r.body.id === V(5), '집음(1번째)');
      w.t += 5 * 60000; r = await w.next(); ok(r.body.id === null, '10분 안 = 아직 요약 중으로 둠');
      w.t += 6 * 60000; r = await w.next(); ok(r.body.id === V(5) && w.rows.get('vjob:' + V(5)).meta.tries === 2, '10분 넘음 = 다시 내줌(2번째)');
      w.t += 11 * 60000; r = await w.next(); ok(r.body.id === V(5) && w.rows.get('vjob:' + V(5)).meta.tries === 3, '3번째');
      w.t += 11 * 60000; r = await w.next(); ok(r.body.id === null && w.rows.get('vjob:' + V(5)).meta.status === 'fail', '3번 넘으면 실패로 끝');
      r = await w.list(); ok(r.body.items[V(5)].status === 'fail' && /끝나지/.test(r.body.items[V(5)].error), '화면 = 실패 + 까닭'); }
    { const w = world(); let r; const bad = auth('x'.repeat(40));
      for (let i = 0; i < 5; i++) { r = await w.next(bad); ok(r.code === 401, '틀림 ' + (i + 1) + ' = 401'); }
      r = await w.next(bad); ok(r.code === 429, '6번째 = 429');
      r = await w.next(auth(TOKEN), '10.0.0.9'); ok(r.code === 200, '다른 곳은 됨');
      w.t += 16 * 60000; r = await w.next(); ok(r.code === 200, '15분 뒤 풀림'); }
    { const w = world({ noToken: true }); const r = await w.next(); ok(r.code === 503, '토큰을 안 심은 서버 = 503'); }

    sec('4-2. 붐빔 = 기다렸다 다시(5분 · 15분) · 하루 셈');
    { const w = world(); let r; await w.ask(V(1)); await w.ask(V(2));
      r = await w.next(); ok(r.body.id === V(1), '집음');
      r = await w.result({ id: V(1), busy: true, error: '붐빔' }); ok(r.code === 200 && r.body.hold === true && r.body.retry_after_sec === 300, '붐빔 1번째 = hold · 5분 뒤');
      r = await w.list(); ok(r.body.items[V(1)].status === 'hold' && r.body.items[V(1)].retry_at === new Date(w.t + 300000).toISOString() && r.body.items[V(1)].error === '' && r.body.left === 8, '화면 상태 hold + retry_at · 하루 셈에는 들어 있음');
      r = await w.ask(V(1)); ok(r.body.again === true && r.body.status === 'hold', '기다리는 중에 다시 눌러도 그 상태 그대로');
      r = await w.next(); ok(r.body.id === V(2), '붐벼 기다리는 동안 다른 요청은 바로 집힘(안 막음)');
      await w.result({ id: V(2), ok: true, result: GOOD });
      r = await w.next(); ok(r.body.id === null, '5분 전 = 안 내줌');
      const q0 = w.q; r = await w.next(); ok(w.q > q0, '기다리는 것이 있으면 다음 물음에도 표를 봄');
      w.t += 5 * 60000 + 1000; r = await w.next(); ok(r.body.id === V(1) && w.rows.get('vjob:' + V(1)).meta.tries === 1, '5분 뒤 = 다시 내줌 · 집은 횟수는 붐빔 탓이면 안 늘어남');
      r = await w.result({ id: V(1), busy: true }); ok(r.body.hold === true && r.body.retry_after_sec === 900, '붐빔 2번째 = 15분 뒤');
      w.t += 14 * 60000; r = await w.next(); ok(r.body.id === null, '15분 전 = 안 내줌');
      w.t += 2 * 60000; r = await w.next(); ok(r.body.id === V(1), '15분 뒤 = 다시 내줌');
      r = await w.result({ id: V(1), busy: true, error: '지금 요약 쪽이 붐벼요' }); ok(r.body.ok === true && !r.body.hold, '붐빔 3번째 = 더 안 기다리고 실패');
      r = await w.list(); ok(r.body.items[V(1)].status === 'fail' && /붐벼/.test(r.body.items[V(1)].error) && r.body.items[V(1)].retry_at === null && r.body.left === 9, '실패로 끝남 = 까닭 글 · 하루 셈에서 빠짐(남은 9)'); }
    { const w = world(); let r; await w.ask(V(3)); await w.next(); await w.result({ id: V(3), busy: true });
      const w2rows = w.rows; w.api._reset();   // 서버가 다시 켜진 꼴(기억 비움)
      w.t += 6 * 60000; r = await w.next(); ok(r.body.id === V(3) && w2rows === w.rows, '서버·나스가 다시 켜져도 기다림은 표에 있어 이어짐');
      w.t += 11 * 60000; r = await w.next(); ok(r.body.id === V(3), '나스가 집은 채 죽으면 10분 뒤 다시 내줌(영영 요약 중에 안 걸림)'); }
    { const w = world(); let r;
      for (let i = 0; i < 12; i++) { await w.ask(V(i)); r = await w.next(); await w.result({ id: r.body.id, ok: false, error: 'x' }); }
      r = await w.ask(V(12)); ok(r.code === 200 && r.body.left === 9, '실패로 끝난 12편은 하루 10편 셈에 안 들어감');
      for (let k = 0; k < 20; k++) { r = await w.ask(V(0)); if (r.code !== 200) break; const n = await w.next(); if (n.body.id) await w.result({ id: n.body.id, ok: false, error: 'x' }); }
      ok(r.code === 429 && /여러 번/.test(r.body.error), '되풀이 막이 = 하루 누른 횟수 30번에서 멈춤'); }

    { const w = world(); let r; w.jobLimit = 0;   // 묶음 조회가 그 줄을 못 보는 꼴(300줄 밖으로 밀려남)
      w.rows.set('vjob:' + V(4), { key: 'vjob:' + V(4), body: JSON.stringify(GOOD), meta: { status: 'done', day: '2026-01-01', asks: 1, done_at: 'x' } });
      r = await w.ask(V(4)); ok(r.code === 200 && r.body.again === true && r.body.status === 'done' && r.body.result.gist === '요지' && w.rows.get('vjob:' + V(4)).body !== '', '묶음에서 밀려난 옛 요약을 눌러도 다시 안 돌리고 결과 그대로(앞 요약을 안 비움)'); }

    sec('5. 글자 확인');
    const M = fs.readFileSync(path.join(ROOT, 'owner-videos.js'), 'utf8');
    ok(!/writeAudit|notifyTelegram|createNotification|process\.env|console\.log|fetch\(|https\.request|anthropic|generativelanguage/i.test(M), '모듈 = 감사 기록·알림·환경변수·본문 로그·바깥 호출 없음');
    ok(/timingSafeEqual/.test(M) && M.includes("require('./owner-pages.js')") && M.includes("key LIKE 'vjob:%'"), '토큰 비교 timingSafeEqual · 같은 표(owner_pages) 재사용');
    const q = require(path.join(ROOT, 'scripts/desk/q.js')); let denied = false; try { q.ownerDeny("SELECT * FROM owner_pages WHERE key LIKE 'vjob:%'"); } catch (_) { denied = true; }
    ok(denied, '창구 조회 도구는 요청·결과 줄도 못 읽음(같은 표)');
    ok(fs.readFileSync(path.join(ROOT, 'scripts/db-backup.js'), 'utf8').includes("t.table_name !== 'owner_pages'"), '백업 제외도 같은 표라 같이 먹음');
    ok(!/GET \/api\/owner\/board[\s\S]{0,400}vjob/.test(fs.readFileSync(path.join(ROOT, 'owner-pages.js'), 'utf8').split('#1454-c 종목')[1] || ''), 'owner-pages.js 는 손대지 않음(요약 줄은 board 응답에 안 섞임)');

    console.log(`\n합계 ${pass}/${pass + fail}${fail ? ' · 실패 ' + fail : ''}`);
    process.exit(fail ? 1 : 0);
})().catch(e => { console.error('검증 오류:', e); process.exit(2); });
