'use strict';
// #1454-f 대표 화면의 영상 [요약하기] — 회사 서버는 바깥 AI 를 부르지 않는다. 요청 줄만 받아 두고, 나스 작업이 토큰으로 가져가 요약한 뒤 결과를 돌려준다
//   대표  POST /api/owner/video/summary { id }   = 로그인 + 대표만 · 새 영상 목록(표의 videos 줄)에 있는 영상 번호만 · 같은 영상은 한 번만(실패한 것만 다시) · 하루 10편
//         GET  /api/owner/video/summaries        = 요청한 영상들의 상태(wait 기다림 · run 요약 중 · hold 바깥 요약 쪽이 붐벼 다시 하려고 기다림(retry_at) · done 됨 · fail 실패 + 까닭 한 줄)와 결과
//         하루 10편 = 됨·진행 중인 것만 셈(실패로 끝난 것은 안 셈) · 따로 하루 누른 횟수 30번까지(되풀이 막이)
//   나스  POST /api/owner/video/next             = Bearer 토큰(owner-pages.js 와 같은 토큰 · 표에는 sha256 만) → 기다리는 요청 하나를 집어 감({ id, url } · 없으면 id null)
//         POST /api/owner/video/result { id, ok, result | error | busy } = 결과 넣기(집어 간 요청만) · busy:true = 붐빔 → 서버가 hold 로 두고 5분 뒤 · 그다음 15분 뒤에 다시 내줌(2번까지 · 넘으면 실패)
//         기다림은 표에 적혀 있어 나스가 다시 켜져도 이어지고, 그동안 다른 요청·나스의 다른 일을 막지 않음
//   저장 = owner-pages.js 의 표(owner_pages) 그대로 · key 'vjob:<영상 번호>' · meta = 상태·시각 · body = 결과 JSON → 창구 조회 거절·백업 제외가 같이 먹음 · 새 표 0
//   결과 글은 바깥 영상에서 나온 글 = 화면은 글자로만 보여 줄 것(html 로 넣지 말 것) · 감사 기록·로그에 영상 번호·결과를 남기지 않음 · 신호등·규칙 계산과 무관
const crypto = require('crypto');
const { TABLE, KEY_TOKEN, sha } = require('./owner-pages.js');
const ID_RE = /^[A-Za-z0-9_-]{11}$/, PRE = 'vjob:';
const DAY_CAP = 10, ASK_CAP = 30, HOLD_MS = [5 * 60000, 15 * 60000], RUN_STALE_MS = 10 * 60000, TRY_MAX = 3, RESULT_MAX = 16 * 1024, FAIL_MAX = 5, FAIL_WINDOW_MS = 15 * 60000, TOKEN_TTL_MS = 60000;
const CLIP = { gist: 1500, stance: 600, caution: 600, self_note: 200, model: 60, title: 200 };   // 결과 칸마다 글자 상한
const clip = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').slice(0, n);

module.exports = function mountOwnerVideos(app, deps) {
    const { pool, authMiddleware, ownerOnly } = deps;
    const now = () => (typeof deps.now === 'function' ? deps.now() : Date.now());
    const iso = () => new Date(now()).toISOString();
    const kstDay = ms => new Date(ms + 9 * 3600000).toISOString().slice(0, 10);
    const logErr = (...a) => { try { (deps.log || console.error)('[#1454-f 영상 요약]', ...a); } catch (_) { /* 무시 */ } };
    const noStore = res => { res.set('Cache-Control', 'no-store, private'); res.set('Pragma', 'no-cache'); };
    let _ready = null;
    const ensure = () => (_ready || (_ready = pool.query(`CREATE TABLE IF NOT EXISTS ${TABLE} (
            key TEXT PRIMARY KEY, body TEXT NOT NULL DEFAULT '', meta JSONB NOT NULL DEFAULT '{}'::jsonb, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`)
        .catch(e => { _ready = null; throw e; })));
    // withBody = 결과 글까지(대표 화면 읽기만) · 그 밖(하루 셈·나스 집기·결과 넣기)은 상태 칸만 읽음
    const jobs = async withBody => (await pool.query(withBody ? `SELECT key, body, meta FROM ${TABLE} WHERE key LIKE 'vjob:%' ORDER BY updated_at DESC LIMIT 300` : `SELECT key, meta FROM ${TABLE} WHERE key LIKE 'vjob:%' ORDER BY updated_at DESC LIMIT 300`)).rows
        .map(r => ({ id: String(r.key).slice(PRE.length), body: r.body || '', meta: (r.meta && typeof r.meta === 'object') ? r.meta : {} }));
    // 새 영상 목록(videos 줄)에 든 영상 번호 → 제목 · 꼴 = { people: { 누구: [{ id?, url, title }] } }
    async function listed() {
        const r = await pool.query(`SELECT body FROM ${TABLE} WHERE key = $1`, ['videos']); const m = new Map();
        let o = null; try { o = r.rows.length ? JSON.parse(r.rows[0].body) : null; } catch (_) { o = null; }
        const people = o && o.people && typeof o.people === 'object' ? o.people : {};
        for (const k of Object.keys(people)) for (const v of (Array.isArray(people[k]) ? people[k] : [])) {
            const id = v && ID_RE.test(String(v.id || '')) ? String(v.id) : ((String((v && v.url) || '').match(/(?:[?&]v=|youtu\.be\/)([A-Za-z0-9_-]{11})(?![A-Za-z0-9_-])/) || [])[1] || '');
            if (id) m.set(id, clip(v.title, CLIP.title));
        }
        return m;
    }
    const pub = j => { let result = null; if (j.meta.status === 'done') { try { result = JSON.parse(j.body); } catch (_) { result = null; } }
        return { status: j.meta.status || 'wait', requested_at: j.meta.requested_at || null, done_at: j.meta.done_at || null, retry_at: j.meta.status === 'hold' ? (j.meta.retry_at || null) : null, error: j.meta.status === 'fail' ? (j.meta.error || '요약하지 못했어요') : '', result }; };
    const counted = (all, day) => all.filter(j => j.meta.day === day && j.meta.status !== 'fail').length;   // 하루 편수 = 됨·진행 중(기다림·요약 중·붐벼 기다림)만
    const asked = (all, day) => all.filter(j => j.meta.day === day).reduce((n, j) => n + (Number(j.meta.asks) || 1), 0);   // 누른 횟수(실패 포함)
    let hasWork = true;   // 기다리는 요청이 있을 수 있음(기동 직후 = 모름 → 한 번 봄) · 없다고 확인되면 나스의 30초 물음에 DB 를 안 읽음

    app.post('/api/owner/video/summary', authMiddleware, ownerOnly, async (req, res) => {
        noStore(res);
        try {
            const id = String((req.body && req.body.id) || '');
            if (!ID_RE.test(id)) return res.status(400).json({ error: '영상 번호가 아니에요' });
            await ensure();
            const list = await listed();
            if (!list.has(id)) return res.status(400).json({ error: '새 영상 목록에 있는 영상만 요약할 수 있어요' });
            // 그 영상 줄은 따로 한 줄 읽음(최근 300줄 묶음에서 밀려난 옛 요약도 다시 돌리지 않게)
            const one = (await pool.query(`SELECT body, meta FROM ${TABLE} WHERE key = $1`, [PRE + id])).rows[0];
            const cur = one ? { id, body: one.body || '', meta: (one.meta && typeof one.meta === 'object') ? one.meta : {} } : null;
            if (cur && cur.meta.status !== 'fail') return res.json({ ok: true, again: true, ...pub(cur) });
            const all = await jobs();   // 같은 영상은 한 번만(기다림·요약 중·됨 = 그 상태 그대로)
            const today = kstDay(now()), used = counted(all, today);
            if (used >= DAY_CAP) return res.status(429).json({ error: `하루 ${DAY_CAP}편까지 요약할 수 있어요 — 내일 다시 눌러 주세요` });
            if (asked(all, today) >= ASK_CAP) return res.status(429).json({ error: '오늘은 너무 여러 번 눌렀어요 — 내일 다시 눌러 주세요' });
            const meta = { status: 'wait', requested_at: iso(), day: today, asks: cur && cur.meta.day === today ? (Number(cur.meta.asks) || 1) + 1 : 1, tries: 0, title: list.get(id) };
            await pool.query(`INSERT INTO ${TABLE} (key, body, meta, updated_at) VALUES ($1, '', $2::jsonb, NOW())
                ON CONFLICT (key) DO UPDATE SET body = '', meta = EXCLUDED.meta, updated_at = NOW()`, [PRE + id, JSON.stringify(meta)]);
            hasWork = true;
            res.json({ ok: true, again: false, status: 'wait', requested_at: meta.requested_at, done_at: null, retry_at: null, error: '', result: null, left: DAY_CAP - used - 1 });
        } catch (e) { logErr('요청 실패:', String((e && e.message) || e).slice(0, 120)); res.status(500).json({ error: '요청하지 못했어요' }); }
    });
    app.get('/api/owner/video/summaries', authMiddleware, ownerOnly, async (req, res) => {
        noStore(res);
        try {
            await ensure();
            const all = await jobs(true), items = {}, today = kstDay(now());
            for (const j of all) items[j.id] = pub(j);
            res.json({ items, left: Math.max(0, DAY_CAP - counted(all, today)), cap: DAY_CAP });
        } catch (e) { logErr('읽기 실패:', String((e && e.message) || e).slice(0, 120)); res.status(500).json({ error: '불러오지 못했어요' }); }
    });

    // ── 나스 쪽(토큰) ── 토큰 해시는 1분 기억(30초마다 묻는 길이라 DB 를 덜 읽게) · 틀림 5번 = 그 주소 15분 쉼
    const fails = new Map(); let tok = { at: 0, hash: '' };
    const ipOf = req => String((req.headers && req.headers['x-forwarded-for']) || req.ip || '').split(',').pop().trim().slice(0, 60) || '?';   // 마지막 값 = 우리 앞단이 붙인 주소(앞쪽 값은 보내는 쪽이 지어낼 수 있음)
    const blocked = ip => { const f = fails.get(ip); if (!f) return false; if (now() - f.at > FAIL_WINDOW_MS) { fails.delete(ip); return false; } return f.n >= FAIL_MAX; };
    const failed = ip => { const f = fails.get(ip); if (!f || now() - f.at > FAIL_WINDOW_MS) fails.set(ip, { n: 1, at: now() }); else f.n++; if (fails.size > 500) fails.clear(); };
    async function tokenOk(req) {
        const m = /^Bearer\s+([A-Za-z0-9_\-]{32,200})$/.exec(String((req.headers && req.headers.authorization) || ''));
        if (!m) return false;
        if (!tok.hash || now() - tok.at > TOKEN_TTL_MS) { const r = await pool.query(`SELECT body FROM ${TABLE} WHERE key = $1`, [KEY_TOKEN]); tok = { at: now(), hash: r.rows.length ? String(r.rows[0].body || '') : '' }; }
        if (!/^[0-9a-f]{64}$/.test(tok.hash)) return null;
        const a = Buffer.from(sha(m[1]), 'hex'), b = Buffer.from(tok.hash, 'hex');
        return a.length === b.length && crypto.timingSafeEqual(a, b);
    }
    const gate = fn => async (req, res) => {
        noStore(res); const ip = ipOf(req);
        try {
            if (blocked(ip)) return res.status(429).json({ error: '잠시 뒤 다시' });
            await ensure();
            const okTok = await tokenOk(req);
            if (okTok === null) return res.status(503).json({ error: '받기 준비 전' });
            if (!okTok) { failed(ip); return res.status(401).json({ error: '인증 실패' }); }
            await fn(req, res);
        } catch (e) { logErr('나스 길 실패:', String((e && e.message) || e).slice(0, 120)); res.status(500).json({ error: '처리하지 못했어요' }); }
    };
    // 상태가 그대로일 때만 바꿈(둘이 같은 요청을 집지 않게)
    const cas = async (id, from, meta, body) => (await pool.query(`UPDATE ${TABLE} SET meta = $2::jsonb, body = COALESCE($4, body), updated_at = NOW() WHERE key = $1 AND meta->>'status' = $3 RETURNING key`,
        [PRE + id, JSON.stringify(meta), from, body == null ? null : body])).rowCount > 0;
    app.post('/api/owner/video/next', gate(async (req, res) => {
        if (!hasWork) return res.json({ id: null });
        const all = await jobs(), t = now();
        // 집어 간 뒤 10분 넘게 결과가 없는 것 = 다시 기다림으로(3번까지 · 넘으면 실패)
        for (const j of all.filter(x => x.meta.status === 'run' && t - Date.parse(x.meta.taken_at || 0) > RUN_STALE_MS)) {
            if ((Number(j.meta.tries) || 0) >= TRY_MAX) { await cas(j.id, 'run', { ...j.meta, status: 'fail', error: '요약이 끝나지 않았어요', done_at: iso() }, null); j.meta.status = 'fail'; }
            else { await cas(j.id, 'run', { ...j.meta, status: 'wait' }, null); j.meta.status = 'wait'; }
        }
        const wait = all.filter(x => x.meta.status === 'wait' || (x.meta.status === 'hold' && t >= Date.parse(x.meta.retry_at || 0))).sort((a, b) => String(a.meta.requested_at).localeCompare(String(b.meta.requested_at)));
        for (const j of wait) {
            if (await cas(j.id, j.meta.status, { ...j.meta, status: 'run', taken_at: iso(), tries: (Number(j.meta.tries) || 0) + 1 }, null)) return res.json({ id: j.id, url: 'https://www.youtube.com/watch?v=' + j.id, title: j.meta.title || '' });
        }
        hasWork = all.some(x => x.meta.status === 'run' || x.meta.status === 'hold');   // 요약 중·붐벼 기다리는 것이 있으면 다음 물음에도 봄
        res.json({ id: null });
    }));
    app.post('/api/owner/video/result', gate(async (req, res) => {
        const b = req.body || {}, id = String(b.id || '');
        if (!ID_RE.test(id)) return res.status(400).json({ error: '영상 번호가 아니에요' });
        const cur = (await jobs()).find(j => j.id === id);
        if (!cur || cur.meta.status !== 'run') return res.status(409).json({ error: '집어 간 요청이 아니에요' });
        if (b.ok === true && b.result && typeof b.result === 'object' && !Array.isArray(b.result)) {
            const r = b.result, out = { gist: clip(r.gist, CLIP.gist), stance: clip(r.stance, CLIP.stance), caution: clip(r.caution, CLIP.caution), is_self: r.is_self === true ? true : r.is_self === false ? false : null, self_note: clip(r.self_note, CLIP.self_note), model: clip(r.model, CLIP.model) };
            if (!out.gist) return res.status(400).json({ error: '요지가 비었어요' });
            const body = JSON.stringify(out); if (Buffer.byteLength(body, 'utf8') > RESULT_MAX) return res.status(413).json({ error: '너무 큼' });
            const done = await cas(id, 'run', { ...cur.meta, status: 'done', done_at: iso(), error: '' }, body);
            return res.json({ ok: done });
        }
        const holds = Number(cur.meta.holds) || 0;
        if (b.busy === true && holds < HOLD_MS.length) {   // 붐빔 = 기다렸다 다시(5분 · 15분) · 집은 횟수(tries)는 붐빔 탓이면 안 올림
            const held = await cas(id, 'run', { ...cur.meta, status: 'hold', holds: holds + 1, tries: Math.max(0, (Number(cur.meta.tries) || 1) - 1), retry_at: new Date(now() + HOLD_MS[holds]).toISOString() }, null);
            hasWork = true; return res.json({ ok: held, hold: true, retry_after_sec: HOLD_MS[holds] / 1000 });
        }
        const done = await cas(id, 'run', { ...cur.meta, status: 'fail', done_at: iso(), error: clip(b.error, 120) || '요약하지 못했어요' }, null);
        res.json({ ok: done });
    }));
    return { _fails: fails, _reset: () => { hasWork = true; tok = { at: 0, hash: '' }; } };
};
module.exports.DAY_CAP = DAY_CAP; module.exports.ASK_CAP = ASK_CAP; module.exports.HOLD_MS = HOLD_MS; module.exports.ID_RE = ID_RE;
