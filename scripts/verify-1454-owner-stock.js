// #1454-c 종목 「검색해서 보기」 검증 — owner-pages.js 의 두 길을 가짜 app·가짜 fetch 로 · 실DB·실서버 0
//   기본 = 네트워크 0(가짜 목록 줄·가짜 차트) · `--live` 를 붙이면 끝에 실제 차트 2번을 받아 꼴만 확인(목록은 나스가 넣는 줄이라 서버는 거래소를 안 부름)
//   돌리기 = node scripts/verify-1454-owner-stock.js [--live]   (마지막 줄 = 합계 n/n)
'use strict';
const path = require('path');
const mount = require(path.join(__dirname, '..', 'owner-pages.js'));
let pass = 0, fail = 0;
const ok = (c, name) => { if (c) pass++; else { fail++; console.log('  ✗ ' + name); } };
const sec = t => console.log('\n■ ' + t);
const OWNER = { id: 1, role: 'admin', position: '대표' }, ADMIN = { id: 2, role: 'admin', position: '과장' }, STAFF = { id: 3, role: 'staff', position: '사원' };
const isOwner = u => !!u && u.position === '대표';

// 가짜 목록(표 꼴) — euc-kr 대신 utf-8 바이트를 주고 TextDecoder 를 그대로 지나게 영문·숫자 줄 + 한글 줄은 parseKind 직접 검증으로
const row = (name, code) => `<tr><td>${name}</td><td> 유가 </td><td style="mso-number-format:'@';text-align:center;">${code}</td><td>x</td></tr>`;
// 가짜 차트 — 2년 일별(평일만) · 값은 날마다 +1
function fakeChart(endSec, opts) {
    opts = opts || {};
    const ts = [], cl = [];
    for (let t = endSec - 730 * 86400, v = 1000; t <= endSec; t += 86400) { const wd = new Date(t * 1000 + 9 * 3600000).getUTCDay(); if (wd === 0 || wd === 6) continue; ts.push(t); cl.push(opts.hole && ts.length % 50 === 0 ? null : v); v += 1; }
    const last = cl[cl.length - 1];
    return { chart: { result: [{ meta: { currency: 'KRW', regularMarketPrice: opts.price || last, regularMarketTime: opts.at || ts[ts.length - 1] }, timestamp: ts, indicators: { quote: [{ close: cl }] } }] } };
}
function world() {
    const w = { t: Date.parse('2026-12-16T05:00:00Z'), routes: {}, logs: [], calls: [], sql: [], chartFail: {}, listN: 2500, listBody: undefined };
    w.items = () => Array.from({ length: w.listN }, (_, i) => [String(100000 + i), 'Corp' + i, i % 2 ? 'KQ' : 'KS']).concat([['0220W0', 'Alpha & Beta', 'KS'], ['069500', 'KODEX 200', 'ETF']]);
    const app = { get: (p, ...f) => { w.routes['GET ' + p] = f; }, post: (p, ...f) => { w.routes['POST ' + p] = f; } };
    const pool = { query: async (text, p) => { const q = String(text).replace(/\s+/g, ' ').trim(); w.sql.push(q);
        if (/^SELECT body FROM owner_pages WHERE key = \$1/.test(q) && p[0] === 'stock_list') { const b = w.listBody !== undefined ? w.listBody : JSON.stringify({ at: '2026-12-16 06:31', items: w.items() }); return { rows: b === null ? [] : [{ body: b }] }; }
        return { rows: [] }; } };
    const authMiddleware = (req, res, next) => { if (!req.user) return res.status(401).json({ error: '인증' }); return next(); };
    const ownerOnly = (req, res, next) => { if (!isOwner(req.user)) return res.status(403).json({ error: '대표만' }); return next(); };
    const fetchFake = async url => {
        w.calls.push(url);
        const sym = decodeURIComponent(url.split('/chart/')[1].split('?')[0]);
        if (w.chartFail[sym]) return { ok: false, status: 404 };
        return { ok: true, status: 200, json: async () => fakeChart(Math.floor(w.t / 1000) - 600) };
    };
    w.api = mount(app, { pool, authMiddleware, ownerOnly, now: () => w.t, log: (...a) => w.logs.push(a.join(' ')), fetch: fetchFake });
    w.call = async (route, req) => {
        const res = { code: 200, headers: {}, set(k, v) { this.headers[k.toLowerCase()] = v; return this; }, status(c) { this.code = c; return this; }, json(o) { this.body = o; return this; } };
        req = Object.assign({ headers: {}, query: {}, body: {} }, req || {});
        const chain = w.routes[route]; let i = 0; const next = async () => { const f = chain[i++]; if (f) await f(req, res, next); };
        await next(); return res;
    };
    return w;
}

(async () => {
    sec('1. 목록 읽기·찾기(순수 함수)');
    const L = mount.parseKind('<tr><th>회사명</th></tr>' + row('삼성전자', '005930') + row('삼성전자우', '005935') + row('삼성 SDI', '006400') + row('한화머시너리', '0220W0') + row('깨진줄', '12') + '<tr><td>칸 부족</td></tr>', 'KS');
    ok(L.length === 4 && L[0].name === '삼성전자' && L[0].code === '005930' && L[0].market === 'KS', '표 줄 → 이름·코드·시장(코드 꼴 아닌 줄·칸 부족 줄은 버림)');
    ok(L[3].code === '0220W0', '새 코드 꼴(영문 섞임) 읽음');
    ok(mount.searchList(L, '삼성').map(x => x.code).join() === '006400,005930,005935' || mount.searchList(L, '삼성').length === 3, '이름 일부 = 3건');
    ok(mount.searchList(L, '삼성전자')[0].code === '005930', '이름이 같은 것이 맨 위');
    ok(mount.searchList(L, '삼성sdi')[0].code === '006400' && mount.searchList(L, ' 삼성 SDI ')[0].code === '006400', '빈칸·대소문자 무시');
    ok(mount.searchList(L, '0059').length === 2 && mount.searchList(L, '005930')[0].name === '삼성전자', '코드 앞자리·코드 전체');
    ok(mount.searchList(L, '').length === 0 && mount.searchList(L, '없는회사').length === 0, '빈 말·없는 이름 = 0건');
    ok(mount.searchList(Array.from({ length: 50 }, (_, i) => ({ name: '가나' + i, code: String(200000 + i), market: 'KQ' })), '가나').length === 20, '최대 20건');
    for (const c of ['005930', '0220W0']) ok(mount.CODE_RE.test(c), '코드 꼴 허용 ' + c);
    for (const c of ['', '5930', '0059301', '^KS11', '005930.KS', 'ABCDEF', '00593a', '../../x', '005 30']) ok(!mount.CODE_RE.test(c), '코드 꼴 거절 「' + c + '」');

    sec('2. 숫자 계산(순수 함수)');
    { const end = Math.floor(Date.parse('2026-12-16T06:30:00Z') / 1000), x = fakeChart(end).chart.result[0], v = mount.summarize(x, end * 1000 + 60000);
      const n = x.timestamp.length, last = x.indicators.quote[0].close[n - 1];
      ok(v.price === last && v.prev_close === last - 1 && v.day === '2026-12-16' && v.currency === 'KRW', '지금 값·앞 날 종가·날짜');
      ok(v.chg_day === Math.round((last / (last - 1) - 1) * 10000) / 100, '하루 변화 %');
      ok(v.high_1y === last && v.vs_high_1y === 0 && v.low_1y < last && v.vs_low_1y > 0, '1년 최고·최저 대비(오르기만 한 가짜 = 최고가가 지금)');
      ok(v.series[0][0] >= '2025-12-16' && v.series[v.series.length - 1][0] === '2026-12-16' && v.series.length > 240 && v.series.length < 270, '1년 일별 종가(차트용)');
      ok(v.chg_1m > 0 && v.chg_3m > v.chg_1m && v.chg_12m > v.chg_3m, '1·3·12개월 변화(가짜는 계속 오름)');
      const byDay = Object.fromEntries(x.timestamp.map((t, i) => [new Date(t * 1000 + 9 * 3600000).toISOString().slice(0, 10), x.indicators.quote[0].close[i]]));
      ok(v.chg_1m === Math.round((last / byDay['2026-11-16'] - 1) * 10000) / 100, '1개월 변화 = 한 달 전 같은 날 종가 기준(2026-11-16)');
      ok(v.ma6 < v.price && v.ma10 < v.ma6 && v.above_ma6 === true && v.above_ma10 === true, '6·10개월 이동평균과 위/아래');
      ok(v.live === true && v.as_of === new Date(end * 1000).toISOString(), '값의 시각 · 30분 안 = live');
      ok(mount.summarize(x, end * 1000 + 3600000).live === false, '30분 지난 값 = live 아님');
      ok(!('score' in v) && !('signal' in v) && !/매수|매도|사라|팔아/.test(JSON.stringify(v)), '판정·점수 칸 없음'); }
    { const end = Math.floor(Date.parse('2026-12-16T06:30:00Z') / 1000), x = fakeChart(end, { hole: true }).chart.result[0], v = mount.summarize(x, end * 1000);
      ok(v && v.series.every(p => typeof p[1] === 'number'), '빈 값(null) 낀 자료 = 건너뜀'); }
    { const end = Math.floor(Date.parse('2026-12-15T06:30:00Z') / 1000), x = fakeChart(end, { price: 5000, at: Math.floor(Date.parse('2026-12-16T01:00:00Z') / 1000) }).chart.result[0], v = mount.summarize(x, Date.parse('2026-12-16T01:05:00Z'));
      ok(v.day === '2026-12-16' && v.price === 5000 && v.prev_close === x.indicators.quote[0].close[x.timestamp.length - 1], '일별 줄에 오늘이 아직 없을 때 = 지금 값을 오늘 줄로 · 앞 날 종가는 어제 것'); }
    { const end = Math.floor(Date.parse('2026-12-16T06:30:00Z') / 1000), x = fakeChart(end, { price: 7777 }).chart.result[0], v = mount.summarize(x, end * 1000);
      ok(v.price === 7777 && v.series[v.series.length - 1][1] === 7777, '오늘 줄이 있으면 지금 값으로 바꿈(줄 수는 그대로)'); }
    ok(mount.summarize(null, 0) === null && mount.summarize({ meta: {}, timestamp: [1], indicators: { quote: [{ close: [1] }] } }, 0) === null, '빈 자료·한 줄뿐 = null');
    { const x = { meta: { currency: 'KRW', regularMarketPrice: 10, regularMarketTime: 1797400000 }, timestamp: [1797300000, 1797400000], indicators: { quote: [{ close: [9, 10] }] } }, v = mount.summarize(x, 1797400000000);
      ok(v.chg_12m === null && v.ma6 === null && v.above_ma6 === null && v.chg_day !== null, '갓 상장(자료 짧음) = 없는 칸은 null'); }

    sec('3. 길 = 대표만 · no-store · 기억 · 실패');
    { const w = world();
      ok(['GET /api/owner/stock', 'GET /api/owner/stock/search'].every(k => w.routes[k] && w.routes[k].length === 3), '두 길 = 로그인 → 대표만 → 처리');
      for (const [who, u, code] of [['로그인 없음', undefined, 401], ['직원', STAFF, 403], ['관리자(대표 아님)', ADMIN, 403]]) {
          let r = await w.call('GET /api/owner/stock/search', { user: u, query: { q: 'Corp1' } }); ok(r.code === code, who + ' 찾기 = ' + code);
          r = await w.call('GET /api/owner/stock', { user: u, query: { code: '100001' } }); ok(r.code === code, who + ' 보기 = ' + code); }
      ok(w.calls.length === 0, '막힌 요청은 밖으로 안 나감');
      ok(w.calls.length === 0 && w.sql.length === 0, '막힌 요청은 DB 도 안 읽음');
      let r = await w.call('GET /api/owner/stock/search', { user: OWNER, query: { q: 'corp12' } });
      ok(r.code === 200 && r.body.items.length === 20 && r.body.items[0].code === '100012' && r.body.count === 2502 && r.body.list_at === '2026-12-16 06:31' && /no-store/.test(r.headers['cache-control']), '대표 찾기 = 결과 20건까지 · 목록 받은 때 · no-store');
      const reads = () => w.sql.filter(q => q.startsWith('SELECT body FROM owner_pages')).length;
      ok(w.calls.length === 0 && reads() === 1, '목록 = 표에서 1번 읽음 · 바깥 호출 0(거래소를 안 부름)');
      r = await w.call('GET /api/owner/stock/search', { user: OWNER, query: { q: 'alpha&beta' } }); ok(r.body.items.length === 1 && r.body.items[0].name === 'Alpha & Beta' && reads() === 1, '두 번째 찾기 = 기억한 목록(다시 안 읽음)');
      r = await w.call('GET /api/owner/stock/search', { user: OWNER, query: { q: 'kodex' } }); ok(r.body.items.length === 1 && r.body.items[0].market === 'ETF', '목록에 ETF 줄이 있으면 이름으로 나옴');
      w.t += 11 * 60000; w.listN = 2600; r = await w.call('GET /api/owner/stock/search', { user: OWNER, query: { q: 'Corp7' } }); ok(reads() === 2 && r.body.count === 2602, '10분 뒤 = 표를 다시 읽어 새 목록');
      ok(!w.sql.some(q => /^(INSERT|UPDATE|DELETE)/i.test(q)), 'DB 쓰기 0'); }
    { const w = world(); w.listBody = null; const r = await w.call('GET /api/owner/stock/search', { user: OWNER, query: { q: 'a' } }); ok(r.code === 502 && /목록/.test(r.body.error) && w.calls.length === 0, '목록 줄이 아직 없음 = 502 안내 · 바깥 호출 0'); }
    { const w = world(); w.listN = 5; const r = await w.call('GET /api/owner/stock/search', { user: OWNER, query: { q: 'Corp' } }); ok(r.code === 502, '너무 짧은 목록 = 목록으로 안 삼음'); }
    { const w = world(); w.listBody = '{깨짐'; const r = await w.call('GET /api/owner/stock/search', { user: OWNER, query: { q: 'Corp' } }); ok(r.code === 502, '깨진 목록 줄 = 502'); }
    { const S = mount.stockRows, big = n => ({ items: Array.from({ length: n }, (_, i) => [String(100000 + i), 'C' + i, 'KS']) });
      ok(S(big(2000)) && !S(big(1999)) && !S(null) && !S({}) && !S({ items: 'x' }), '목록 꼴 = 2,000줄부터');
      for (const [bad, n] of [[['12', 'a', 'KS'], '코드 꼴'], [['100000', '', 'KS'], '빈 이름'], [['100000', 'a', 'XX'], '모르는 시장'], [['100000', 'a'], '칸 수'], [['100000', 'x'.repeat(61), 'KS'], '긴 이름'], [{ code: '1' }, '객체 줄']]) { const o = big(2000); o.items[777] = bad; ok(!S(o), '한 줄이라도 틀리면 거절: ' + n); } }
    { const w = world();
      let r = await w.call('GET /api/owner/stock', { user: OWNER, query: { code: '100001' } });
      ok(r.code === 200 && r.body.code === '100001' && r.body.name === 'Corp1' && r.body.market === 'KQ' && r.body.price > 0 && Array.isArray(r.body.series) && /no-store/.test(r.headers['cache-control']), '대표 보기 = 숫자·이름·시장 · no-store');
      ok(r.body.kospi && typeof r.body.kospi.chg_12m === 'number' && Array.isArray(r.body.kospi.series) && r.body.fetched_at, '같은 기간 KOSPI 변화 같이');
      const charts = () => w.calls.filter(u => u.includes('/chart/')).length; ok(charts() === 2, '차트 호출 = 종목 1 + KOSPI 1');
      r = await w.call('GET /api/owner/stock', { user: OWNER, query: { code: '100001' } }); ok(charts() === 2, '5분 안 다시 보기 = 기억한 값');
      w.t += 6 * 60000; r = await w.call('GET /api/owner/stock', { user: OWNER, query: { code: '100001' } }); ok(charts() === 4, '5분 지나면 다시 받음');
      for (const code of ['', '5930', '^KS11', '100001.KS', '../x', '1000011']) { r = await w.call('GET /api/owner/stock', { user: OWNER, query: { code } }); ok(r.code === 400, '코드 꼴 아님 「' + code + '」 = 400'); }
      ok(charts() === 4, '꼴 아닌 코드는 밖으로 안 나감');
      r = await w.call('GET /api/owner/stock', { user: OWNER, query: { code: '0220w0' } }); ok(r.code === 200 && r.body.code === '0220W0' && r.body.name === 'Alpha & Beta', '소문자 코드 = 대문자로');
      w.chartFail['999999.KS'] = true; r = await w.call('GET /api/owner/stock', { user: OWNER, query: { code: '999999' } }); ok(r.code === 200 && r.body.market === 'KQ' && r.body.name === '', '목록에 없는 코드 = 두 시장 차례로(이름은 빈 값)');
      w.chartFail['888888.KS'] = w.chartFail['888888.KQ'] = true; r = await w.call('GET /api/owner/stock', { user: OWNER, query: { code: '888888' } }); ok(r.code === 502 && r.body.error === '지금 자료를 못 받았어요', '둘 다 실패 = 「지금 자료를 못 받았어요」');
      const c = charts(); r = await w.call('GET /api/owner/stock', { user: OWNER, query: { code: '888888' } }); ok(r.code === 502 && charts() === c, '실패 직후 30초는 다시 안 두드림');
      w.t += 6 * 60000; w.chartFail['^KS11'] = true; r = await w.call('GET /api/owner/stock', { user: OWNER, query: { code: '100002' } }); ok(r.code === 200 && r.body.kospi === null, 'KOSPI 만 실패 = 종목 값은 답(kospi null)');
      r = await w.call('GET /api/owner/stock', { user: OWNER, query: { code: '069500' } }); ok(r.code === 200 && r.body.name === 'KODEX 200' && r.body.market === 'ETF', '목록의 ETF = 이름 채움 · 시장 칸 ETF(차트는 두 시장 차례로)');
      ok(!w.sql.some(q => /^(INSERT|UPDATE|DELETE)/i.test(q)), 'DB 쓰기 0');
      ok(!w.logs.join(' ').match(/100001|100002|888888|999999|Corp|0220W0/), '로그에 찾은 말·코드 없음'); }

    if (process.argv.includes('--live')) {
        sec('4. 실제 한 번(--live)');
        const routes = {}, app = { get: (p, ...f) => { routes[p] = f; }, post: () => { } };
        mount(app, { pool: { query: async () => ({ rows: [] }) }, authMiddleware: (q, s, n) => n(), ownerOnly: (q, s, n) => n(), log: (...a) => console.log('   로그:', a.join(' ')) });
        const call = async (p, query) => { const res = { set() { return this; }, status(c) { this.code = c; return this; }, json(o) { this.body = o; return this; }, code: 200 }; const ch = routes[p]; let i = 0; const next = async () => { const f = ch[i++]; if (f) await f({ query, headers: {} }, res, next); }; await next(); return res; };
        let r;
        r = await call('/api/owner/stock', { code: '005930' });
        ok(r.code === 200 && r.body.market === 'KS' && r.body.price > 0 && r.body.series.length > 200 && r.body.kospi && r.body.kospi.series.length > 200, '실제 차트(유가 종목) = 숫자·1년 줄·KOSPI');
        console.log('   꼴 = ' + JSON.stringify({ ...r.body, series: '[' + r.body.series.length + '줄]', kospi: { ...r.body.kospi, series: '[' + r.body.kospi.series.length + '줄]' } }).slice(0, 700));
        r = await call('/api/owner/stock', { code: '069500' }); ok(r.code === 200 && r.body.price > 0, '목록에 없는 ETF 코드(069500) = 코드로는 보임 · 이름 「' + (r.body && r.body.name) + '」');
    }
    console.log(`\n합계 ${pass}/${pass + fail}${fail ? ' · 실패 ' + fail : ''}`);
    process.exit(fail ? 1 : 0);
})().catch(e => { console.error('검증 오류:', e); process.exit(2); });
