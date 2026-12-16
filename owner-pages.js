'use strict';
// #1454 대표만 보는 화면 저장소 — 표 owner_pages(key, body, meta, updated_at)
//   🔴 이 저장소는 PUBLIC = 화면(html)·자료(json)·규칙·해설은 여기에 두지 않는다. 코드에는 「읽는 길·받는 길」만 있고 내용은 DB 에만.
//   읽기  GET  /api/owner/board  = 로그인 + 대표만 · Cache-Control no-store · 감사 기록·로그에 본문을 남기지 않음
//   받기  POST /api/owner/push   = 나스 작업 전용 · Authorization: Bearer <토큰> · 서버에는 토큰의 sha256 만 있음(표의 push_token_hash 줄 · 원문은 나스 파일에만)
//         key 허용 목록(board_html·signals·experts·videos) · 크기 상한 · 내용이 같으면 안 씀 · 토큰 틀림이 되풀이되면 15분 쉼
//   설정 표(에이전트 오피스 설정)를 쓰지 않는 까닭 = 그 표는 관리자(대표 아님)에게도 열려 있음
//   #1454-c 종목 「검색해서 보기」 = GET /api/owner/stock/search?q= (상장법인 목록 = 나스가 하루 1번 넣어 주는 stock_list 줄 · 서버는 거래소를 직접 부르지 않음) · GET /api/owner/stock?code= (공개 시세 차트 · 5분 기억)
//         둘 다 대표만 · no-store · 무엇을 찾았는지 로그·감사 기록에 안 남김 · DB 쓰기 0 · 저장·보유·산 값 없음 · 사라/팔아라 판정·점수 없음
//   지금 본문은 공개 통계와 해설뿐이라 평문 저장 · 🔴 나중에 개인 자산(종목·산 값·수량)을 넣게 되면 그 전에 본문 암호화부터(창구 조회 도구·DB 백업이 표를 읽을 수 있음)
const crypto = require('crypto');
const TABLE = 'owner_pages', KEY_TOKEN = 'push_token_hash';
const PUSH_KEYS = { board_html: 2 * 1024 * 1024, signals: 3 * 1024 * 1024, experts: 256 * 1024, videos: 64 * 1024, stock_list: 512 * 1024 };   // stock_list = 상장 목록 { at, items: [[코드, 이름, 시장]] }(이 서버에서는 거래소 목록이 안 받아져 나스가 넣음)
const STOCK_MIN = 2000, STOCK_MARKETS = ['KS', 'KQ', 'ETF'];   // #1454-f experts = 손으로 넣는 요약 묶음 · videos = 나스가 날마다 넣는 새 영상 목록(제목·날짜·채널·링크) — 서로 덮지 않게 key 를 나눔 · 둘 다 JSON 객체
const JSON_KEYS = ['signals', 'experts', 'videos', 'stock_list'];   // key → 본문 상한(바이트)
const META_KEYS = ['fetched_at', 'base_month', 'ok', 'note', 'src'];   // 나스가 같이 보내도 되는 덧글 칸(짧은 글만)
const FAIL_MAX = 5, FAIL_WINDOW_MS = 15 * 60000;
const sha = s => crypto.createHash('sha256').update(String(s), 'utf8').digest('hex');

module.exports = function mountOwnerPages(app, deps) {
    const { pool, authMiddleware, ownerOnly } = deps;
    const now = () => (typeof deps.now === 'function' ? deps.now() : Date.now());
    const logErr = (...a) => { try { (deps.log || console.error)('[#1454 대표 화면]', ...a); } catch (_) { /* 무시 */ } };
    let _ready = null;
    const ensure = () => (_ready || (_ready = pool.query(`CREATE TABLE IF NOT EXISTS ${TABLE} (
            key TEXT PRIMARY KEY, body TEXT NOT NULL DEFAULT '', meta JSONB NOT NULL DEFAULT '{}'::jsonb, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`)
        .catch(e => { _ready = null; throw e; })));
    const noStore = res => { res.set('Cache-Control', 'no-store, private'); res.set('Pragma', 'no-cache'); };

    app.get('/api/owner/board', authMiddleware, ownerOnly, async (req, res) => {
        noStore(res);
        try {
            await ensure();
            const r = await pool.query(`SELECT key, body, meta, updated_at FROM ${TABLE} WHERE key = ANY($1::text[])`, [Object.keys(PUSH_KEYS)]);
            const by = Object.fromEntries(r.rows.map(x => [x.key, x]));
            const parsed = k => { if (!by[k] || !by[k].body) return null; try { return JSON.parse(by[k].body); } catch (_) { return null; } };
            const signals = parsed('signals'), experts = parsed('experts'), videos = parsed('videos'), sl = parsed('stock_list');
            const stocks = stockRows(sl);   // [[코드, 이름, 시장]] — 화면이 안에서 바로 거름
            const metaOf = x => (x ? { ...(x.meta && typeof x.meta === 'object' ? x.meta : {}), updated_at: x.updated_at } : null);
            res.json({ html: by.board_html ? by.board_html.body : '', signals, experts, videos, stocks, meta: { board_html: metaOf(by.board_html), signals: metaOf(by.signals), experts: metaOf(by.experts), videos: metaOf(by.videos), stock_list: by.stock_list ? { ...metaOf(by.stock_list), count: stocks ? stocks.length : 0 } : null } });
        } catch (e) { logErr('읽기 실패:', String((e && e.message) || e).slice(0, 120)); res.status(500).json({ error: '불러오지 못했어요' }); }
    });

    // 토큰 틀림 되풀이 막이 = 보낸 곳(IP)마다 15분에 5번까지 · 메모리(재시작하면 풀림)
    const fails = new Map();
    const ipOf = req => String((req.headers && req.headers['x-forwarded-for']) || req.ip || '').split(',').pop().trim().slice(0, 60) || '?';   // 마지막 값 = 우리 앞단이 붙인 주소(앞쪽 값은 보내는 쪽이 지어낼 수 있음)
    const blocked = ip => { const f = fails.get(ip); if (!f) return false; if (now() - f.at > FAIL_WINDOW_MS) { fails.delete(ip); return false; } return f.n >= FAIL_MAX; };
    const failed = ip => { const f = fails.get(ip); if (!f || now() - f.at > FAIL_WINDOW_MS) fails.set(ip, { n: 1, at: now() }); else f.n++; if (fails.size > 500) fails.clear(); };
    let tok = { at: 0, hash: '' };   // 토큰 해시 1분 기억(owner-videos.js 와 같은 방식 · 바꿔 심으면 1분 안에 따라감)
    async function tokenOk(req) {
        const m = /^Bearer\s+([A-Za-z0-9_\-]{32,200})$/.exec(String((req.headers && req.headers.authorization) || ''));
        if (!m) return false;
        if (!tok.hash || now() - tok.at > 60000) { const r = await pool.query(`SELECT body FROM ${TABLE} WHERE key = $1`, [KEY_TOKEN]); tok = { at: now(), hash: r.rows.length ? String(r.rows[0].body || '') : '' }; }
        const want = tok.hash;
        if (!/^[0-9a-f]{64}$/.test(want)) return null;   // 아직 토큰을 안 심음 = 받기 닫힘
        const a = Buffer.from(sha(m[1]), 'hex'), b = Buffer.from(want, 'hex');
        return a.length === b.length && crypto.timingSafeEqual(a, b);
    }
    app.post('/api/owner/push', async (req, res) => {
        noStore(res);
        const ip = ipOf(req);
        try {
            if (blocked(ip)) return res.status(429).json({ error: '잠시 뒤 다시' });
            await ensure();
            const okTok = await tokenOk(req);
            if (okTok === null) return res.status(503).json({ error: '받기 준비 전' });
            if (!okTok) { failed(ip); return res.status(401).json({ error: '인증 실패' }); }
            const b = req.body || {}, key = String(b.key || '');
            if (!Object.prototype.hasOwnProperty.call(PUSH_KEYS, key)) return res.status(400).json({ error: '받지 않는 key' });
            if (typeof b.body !== 'string' || !b.body.length) return res.status(400).json({ error: 'body 는 비지 않은 글' });
            const bytes = Buffer.byteLength(b.body, 'utf8');
            if (bytes > PUSH_KEYS[key]) return res.status(413).json({ error: '너무 큼', max: PUSH_KEYS[key] });
            let parsedBody = null;
            if (JSON_KEYS.includes(key)) { try { const o = JSON.parse(b.body); if (!o || typeof o !== 'object' || Array.isArray(o)) throw new Error('꼴'); parsedBody = o; } catch (_) { return res.status(400).json({ error: key + ' 는 JSON 객체' }); } }
            if (key === 'stock_list' && !stockRows(parsedBody)) return res.status(400).json({ error: '종목 목록 꼴이 아니거나 너무 짧음' });   // 짧은 목록으로 앞 것을 덮지 않음
            const hash = sha(b.body), meta = { bytes, sha: hash, pushed_at: new Date(now()).toISOString() };
            if (b.meta && typeof b.meta === 'object' && !Array.isArray(b.meta)) for (const k of META_KEYS) { const v = b.meta[k]; if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') meta[k] = typeof v === 'string' ? v.slice(0, 200) : v; }
            const cur = await pool.query(`SELECT meta->>'sha' AS sha FROM ${TABLE} WHERE key = $1`, [key]);
            if (cur.rows.length && cur.rows[0].sha === hash) return res.json({ ok: true, same: true });   // 내용이 같음 = 안 씀
            await pool.query(`INSERT INTO ${TABLE} (key, body, meta, updated_at) VALUES ($1, $2, $3::jsonb, NOW())
                ON CONFLICT (key) DO UPDATE SET body = EXCLUDED.body, meta = EXCLUDED.meta, updated_at = NOW()`, [key, b.body, JSON.stringify(meta)]);
            if (key === 'stock_list') st.listAt = 0;   // 새 목록 = 다음 물음에 바로 다시 읽음
            res.json({ ok: true, same: false, bytes });
        } catch (e) { logErr('받기 실패:', String((e && e.message) || e).slice(0, 120)); res.status(500).json({ error: '저장하지 못했어요' }); }
    });

    // ───────── #1454-c 종목 검색해서 보기(저장 없음) ─────────
    const F = (url, opt) => (deps.fetch || fetch)(url, opt);
    const st = { list: null, listAt: 0, listWhen: '', listBusy: null, charts: new Map() };
    // 상장 목록 = 표의 stock_list 줄(나스가 하루 1번 넣음) · 10분 기억 · 바깥을 부르지 않아 기다림 없음 · 아직 없으면 null
    async function loadList() {
        const t = now();
        if (st.listAt && t - st.listAt < LIST_TTL_MS) return st.list;
        if (st.listBusy) return st.listBusy;
        st.listBusy = (async () => {
            try {
                await ensure();
                const r = await pool.query(`SELECT body FROM ${TABLE} WHERE key = $1`, ['stock_list']);
                let o = null; try { o = r.rows.length ? JSON.parse(r.rows[0].body) : null; } catch (_) { o = null; }
                const rows = stockRows(o);
                st.list = rows ? rows.map(x => ({ code: x[0], name: x[1], market: x[2] })) : null; st.listWhen = o && typeof o.at === 'string' ? o.at.slice(0, 40) : ''; st.listAt = now();
            } catch (e) { logErr('종목 목록 읽기 실패:', String((e && e.message) || e).slice(0, 80)); }
            finally { st.listBusy = null; }
            return st.list;
        })();
        return st.listBusy;
    }
    async function chart(symbol) {
        const t = now(), c = st.charts.get(symbol);
        if (c && t - c.at < (c.err ? CHART_FAIL_MS : CHART_TTL_MS)) { if (c.err) throw new Error('최근 실패'); return c.v; }
        try {
            const r = await F(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&range=2y`, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(8000) });
            if (!r.ok) throw new Error('HTTP ' + r.status);
            const j = await r.json(), x = j && j.chart && j.chart.result && j.chart.result[0];
            const v = summarize(x, now());
            if (!v) throw new Error('빈 자료');
            if (st.charts.size > 200) st.charts.clear();
            st.charts.set(symbol, { at: now(), v });
            return v;
        } catch (e) { st.charts.set(symbol, { at: now(), err: true }); throw e; }
    }
    app.get('/api/owner/stock/search', authMiddleware, ownerOnly, async (req, res) => {
        noStore(res);
        try {
            const q = String((req.query && req.query.q) || '').slice(0, 40);
            const list = await loadList();
            if (!list) return res.status(502).json({ error: '종목 목록을 아직 못 받았어요 — 잠시 뒤 다시' });
            res.json({ items: searchList(list, q), count: list.length, list_at: st.listWhen });
        } catch (_) { res.status(500).json({ error: '찾지 못했어요' }); }
    });
    app.get('/api/owner/stock', authMiddleware, ownerOnly, async (req, res) => {
        noStore(res);
        const code = String((req.query && req.query.code) || '').trim().toUpperCase();
        if (!CODE_RE.test(code)) return res.status(400).json({ error: '종목 코드 6자리를 넣어 주세요' });
        try {
            let hit = null;
            try { const list = await loadList(); hit = list && list.find(x => x.code === code); } catch (_) { /* 목록 없이도 코드로는 봄 */ }
            const tries = hit && hit.market !== 'ETF' ? [hit.market] : ['KS', 'KQ'];   // 목록에 없는 코드(ETF 등) = 두 시장을 차례로
            let v = null, market = '';
            for (const m of tries) { try { v = await chart(code + '.' + m); market = m; break; } catch (_) { /* 다음 */ } }
            if (!v) return res.status(502).json({ error: '지금 자료를 못 받았어요' });
            let kospi = null;
            try { const k = await chart('^KS11'); kospi = { price: k.price, as_of: k.as_of, chg_day: k.chg_day, chg_1m: k.chg_1m, chg_3m: k.chg_3m, chg_12m: k.chg_12m, series: k.series }; } catch (_) { /* 비교 값 없이 */ }
            res.json({ code, name: hit ? hit.name : '', market: hit && hit.market === 'ETF' ? 'ETF' : market, ...v, kospi, fetched_at: new Date(now()).toISOString() });
        } catch (_) { res.status(502).json({ error: '지금 자료를 못 받았어요' }); }
    });
    return { ensure, _fails: fails, _stock: st };
};

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';
const LIST_TTL_MS = 10 * 60000, CHART_TTL_MS = 5 * 60000, CHART_FAIL_MS = 30000;
const CODE_RE = /^[0-9][0-9A-Z]{5}$/;   // 숫자 6자리 + 새 코드 꼴(영문 섞임)
// 나스가 넣은 목록 꼴 확인 → 줄 배열(아니면 null) · 줄 = [코드, 이름, 시장] · 2,000줄 아래 = 목록으로 안 삼음
function stockRows(o) {
    const it = o && Array.isArray(o.items) ? o.items : null;
    if (!it || it.length < STOCK_MIN || it.length > 20000) return null;
    for (const x of it) if (!Array.isArray(x) || x.length !== 3 || typeof x[0] !== 'string' || !CODE_RE.test(x[0]) || typeof x[1] !== 'string' || !x[1] || x[1].length > 60 || !STOCK_MARKETS.includes(x[2])) return null;
    return it;
}
// 상장법인 목록(표 꼴 html) → [{ name, code, market }] (지금은 나스 쪽이 받음 · 꼴 시험용으로 남김)
function parseKind(text, market) {
    const out = [];
    for (const tr of String(text || '').split(/<tr[^>]*>/i).slice(1)) {
        const td = [...tr.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map(m => m[1].replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim());
        if (td.length < 3 || !td[0] || !CODE_RE.test(td[2])) continue;
        out.push({ name: td[0].slice(0, 60), code: td[2], market });
    }
    return out;
}
// 이름 일부·코드로 찾기 — 같음 → 앞에서부터 맞음 → 안에 있음 순 · 최대 20
function searchList(list, q) {
    const k = String(q || '').replace(/\s+/g, '').toLowerCase();
    if (!k) return [];
    const hit = [];
    for (const x of list) {
        const n = x.name.replace(/\s+/g, '').toLowerCase(), c = x.code.toLowerCase();
        const rank = n === k || c === k ? 0 : n.startsWith(k) || c.startsWith(k) ? 1 : n.includes(k) ? 2 : -1;
        if (rank >= 0) hit.push({ rank, x });
    }
    hit.sort((a, b) => a.rank - b.rank || a.x.name.length - b.x.name.length || (a.x.name < b.x.name ? -1 : 1));
    return hit.slice(0, 20).map(h => ({ code: h.x.code, name: h.x.name, market: h.x.market }));
}
// 차트 응답 한 덩이 → 보여 줄 숫자(판정·점수 없음) · 날짜는 한국 날짜 · 변화는 % 소수 둘째 자리
function summarize(x, nowMs) {
    if (!x || !x.meta || !Array.isArray(x.timestamp)) return null;
    const kst = sec => new Date(sec * 1000 + 9 * 3600000).toISOString().slice(0, 10);
    const cl = (((x.indicators || {}).quote || [])[0] || {}).close || [];
    const pts = [];
    x.timestamp.forEach((t, i) => { const c = cl[i]; if (typeof c === 'number' && isFinite(c) && c > 0) pts.push([kst(t), c]); });
    const price = Number(x.meta.regularMarketPrice), at = Number(x.meta.regularMarketTime);
    if (isFinite(price) && price > 0 && isFinite(at) && at > 0) {
        const d = kst(at), last = pts[pts.length - 1];
        if (last && last[0] === d) last[1] = price; else if (!last || last[0] < d) pts.push([d, price]);
    }
    if (pts.length < 2) return null;
    const n = pts.length, cur = pts[n - 1][1], curDay = pts[n - 1][0];
    const pct = (a, b) => (typeof a === 'number' && typeof b === 'number' && b > 0 ? Math.round((a / b - 1) * 10000) / 100 : null);
    const back = months => { const d = new Date(curDay + 'T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() - months); const want = d.toISOString().slice(0, 10); let v = null; for (const p of pts) { if (p[0] <= want) v = p[1]; else break; } return v; };
    const yearAgo = (() => { const d = new Date(curDay + 'T00:00:00Z'); d.setUTCFullYear(d.getUTCFullYear() - 1); return d.toISOString().slice(0, 10); })();
    const series = pts.filter(p => p[0] >= yearAgo), vals = series.map(p => p[1]);
    const hi = Math.max(...vals), lo = Math.min(...vals);
    const monthEnd = []; for (const p of pts) { const m = p[0].slice(0, 7), l = monthEnd[monthEnd.length - 1]; if (l && l[0] === m) l[1] = p[1]; else monthEnd.push([m, p[1]]); }   // 달마다 마지막 값(이번 달 = 지금 값)
    const ma = k => (monthEnd.length >= k ? Math.round(monthEnd.slice(-k).reduce((s, p) => s + p[1], 0) / k * 100) / 100 : null);
    const ma6 = ma(6), ma10 = ma(10);
    return {
        currency: String(x.meta.currency || ''), price: cur, as_of: isFinite(at) && at > 0 ? new Date(at * 1000).toISOString() : null, day: curDay,
        live: isFinite(at) && at > 0 ? nowMs - at * 1000 < 30 * 60000 : false,   // 30분 안 값 = 장중 값일 수 있음
        prev_close: pts[n - 2][1], chg_day: pct(cur, pts[n - 2][1]),
        high_1y: hi, low_1y: lo, vs_high_1y: pct(cur, hi), vs_low_1y: pct(cur, lo),
        chg_1m: pct(cur, back(1)), chg_3m: pct(cur, back(3)), chg_12m: pct(cur, back(12)),
        ma6, ma10, above_ma6: ma6 === null ? null : cur >= ma6, above_ma10: ma10 === null ? null : cur >= ma10,
        basis: { high_low: '1년 일별 종가', ma: '월말 종가(이번 달은 지금 값)' },
        series: series.map(p => [p[0], Math.round(p[1] * 100) / 100])
    };
}
module.exports.stockRows = stockRows; module.exports.parseKind = parseKind; module.exports.searchList = searchList; module.exports.summarize = summarize; module.exports.CODE_RE = CODE_RE;
module.exports.TABLE = TABLE; module.exports.KEY_TOKEN = KEY_TOKEN; module.exports.PUSH_KEYS = PUSH_KEYS; module.exports.sha = sha;
