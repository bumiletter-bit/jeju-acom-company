// #1387-2 발송안내 [배송조회] 한진 갈래 검증 — 실DB·실서버·외부 0 · server.js 의 /track 라우트와 도우미를 글자 그대로 떼어 가짜 app·가짜 pool 로 실행
//   ① 택배사 글자 판정(HANJIN·한진 = hanjin · CJ·빈 값·모름 = 빈칸)
//   ② 발송안내 뒤 기록: 한진일 때만 UPDATE 1번(송장 숫자만) · CJ·송장 없음·주문 열쇠 없음 = 쓰기 0 · DB 오류여도 던지지 않음
//   ③ /track: 한진 줄 있음 = 200 HTML(한진 POST 양식·송장 숫자) / 표에 없음·옛 링크·CJ = 302 CJ / DB 오류 = 302 CJ / n 없음 = CJ 첫 화면 / n 에 글자·태그 = 숫자만
//   ④ 세 수집기 + 손 재발송에 기록 줄이 있고, 그 밖의 줄은 HEAD 와 같음 · 고치기 전 /track 과 CJ 넘김 주소가 같음
//   실행: node scripts/verify-1387-track.js
'use strict';
const path = require('path'), fs = require('fs');
const L = require('./verify-1184-lib.js');
const { ok, end } = L.counter('#1387-2 한진 배송조회 검증');
const src = L.norm(L.srcOf('server.js', 'after')), head = L.norm(L.srcOf('server.js', 'before'));
const a = src.indexOf("// 택배사 글자 → 'hanjin'"), b = src.indexOf("\n});", src.indexOf("app.get('/track', async (req, res) => {"));
if (a < 0 || b < a) throw new Error('구간 못 찾음');
const code = src.slice(a, b + 4);

function world(rows, opt) {
    const app = L.fakeApp(), q = [], o = opt || {};
    const pool = { query: async (sql, p) => { q.push([String(sql).replace(/\s+/g, ' ').trim(), p]); if (o.fail) throw new Error('가짜 DB 오류'); if (/^SELECT carrier FROM lms_guide_log WHERE track_no = \$1/.test(String(sql).trim())) return { rows: rows.filter(r => r.track_no === p[0] && r.carrier).slice(-1) }; return { rows: [], rowCount: 1 }; } };
    const api = L.load(['app', 'pool', 'console'], [app, pool, { error() { }, log() { } }], code + '\nreturn { guideCarrierKind, guideCarrierSave, TRACK_CJ };');
    const get = async url => { const out = { redirect: null, headers: {}, body: null, code: 200 }; await new Promise((resolve, reject) => { const [pth, qs] = url.split('?'), query = {}; (qs || '').split('&').filter(Boolean).forEach(kv => { const i = kv.indexOf('='); query[decodeURIComponent(kv.slice(0, i))] = decodeURIComponent(kv.slice(i + 1)); });
        const res = { set(k, v) { out.headers[k] = v; return res; }, send(x) { out.body = x; resolve(); return res; }, redirect(u) { out.redirect = u; out.code = 302; resolve(); return res; }, status(c) { out.code = c; return res; } };
        const r = app._routes && app._routes[pth]; Promise.resolve(H(app, pth)({ query }, res)).catch(reject); }); return out; };
    return { api, get, q };
}
// fakeApp 은 call() 이 json/send 만 받아 redirect 를 모름 → 라우트 핸들러를 직접 꺼내 부른다
const handlers = new Map();
const H = (app, p) => handlers.get(app);
const _fake = L.fakeApp;
L.fakeApp = () => { const app = { get: (p, ...h) => { if (p === '/track') handlers.set(app, h[h.length - 1]); }, post() { }, put() { }, delete() { }, use() { } }; return app; };

(async () => {
    console.log('① 택배사 글자');
    const w0 = world([]), K = w0.api.guideCarrierKind;
    ok(K('HANJIN') === 'hanjin' && K('hanjin') === 'hanjin' && K('한진택배') === 'hanjin' && K('(주)한진') === 'hanjin', 'HANJIN·한진택배·(주)한진 = hanjin');
    ok(K('CJGLS') === '' && K('CJ대한통운') === '' && K('') === '' && K(null) === '' && K(undefined) === '' && K('롯데택배') === '' && K('EPOST') === '', 'CJGLS·CJ대한통운·빈 값·롯데·우체국 = 빈칸(종전 CJ 조회)');

    console.log('② 발송안내 뒤 기록');
    { const w = world([]); await w.api.guideCarrierSave('2026120812345', '5123-4567-8901', 'HANJIN');
      ok(w.q.length === 1 && /^UPDATE lms_guide_log SET track_no = \$2, carrier = \$3 WHERE order_key = \$1$/.test(w.q[0][0]) && JSON.stringify(w.q[0][1]) === JSON.stringify(['2026120812345', '512345678901', 'hanjin']), '한진 = UPDATE 1번(주문 열쇠 · 송장 숫자만 · hanjin)', w.q); }
    for (const [t, args] of [['CJ', ['K1', '123456789012', 'CJGLS']], ['택배사 빈 값', ['K1', '123456789012', '']], ['송장 없음', ['K1', '', '한진택배']], ['송장에 숫자 없음', ['K1', 'abc', '한진택배']], ['주문 열쇠 없음', ['', '123456789012', '한진택배']]]) { const w = world([]); await w.api.guideCarrierSave(...args); ok(w.q.length === 0, `${t} = 쓰기 0`, w.q); }
    { const w = world([], { fail: true }); let threw = false; try { await w.api.guideCarrierSave('K1', '123456789012', '한진택배'); } catch (e) { threw = true; } ok(!threw && w.q.length === 1, 'DB 오류여도 던지지 않음(발송·기록 흐름은 그대로)'); }

    console.log('③ /track');
    const ROWS = [{ track_no: '512345678901', carrier: 'hanjin' }, { track_no: '600000000001', carrier: null }];
    { const w = world(ROWS), r = await w.get('/track?n=512345678901');
      ok(r.code === 200 && r.redirect === null && /text\/html/.test(r.headers['Content-Type']) && r.headers['Cache-Control'] === 'no-store', '한진 줄 있음 = 200 HTML(저장 안 함 머리)', [r.code, r.headers]);
      ok(/<form id="f" method="post" action="https:\/\/www\.hanjin\.com\/kor\/CMS\/DeliveryMgr\/WaybillResult\.do">/.test(r.body) && /name="mCode" value="MN038"/.test(r.body) && /name="schLang" value="KR"/.test(r.body) && /name="wblnum" value="512345678901"/.test(r.body) && /document\.getElementById\('f'\)\.submit\(\)/.test(r.body), '한진 POST 양식(mCode MN038 · schLang KR · wblnum = 송장) + 자동 제출');
      ok(/<button type="submit" style="min-height:44px/.test(r.body) && /한진택배 배송조회 열기/.test(r.body) && /lang="ko"/.test(r.body) && /name="viewport"/.test(r.body), '자동 제출이 막힌 폰을 위한 단추(44px) · 한글·폰 폭'); }
    for (const [t, url, want] of [['표에 없는 송장(CJ·옛 알림)', '/track?n=123456789012', 'https://www.cjlogistics.com/ko/tool/parcel/tracking?gnbInvcNo=123456789012'], ['택배사 칸이 빈 줄', '/track?n=600000000001', 'https://www.cjlogistics.com/ko/tool/parcel/tracking?gnbInvcNo=600000000001'], ['n 없음', '/track', 'https://www.cjlogistics.com/ko/tool/parcel/tracking'], ['n 빈 값', '/track?n=', 'https://www.cjlogistics.com/ko/tool/parcel/tracking'], ['n 에 하이픈', '/track?n=1234-5678-9012', 'https://www.cjlogistics.com/ko/tool/parcel/tracking?gnbInvcNo=123456789012']]) { const w = world(ROWS), r = await w.get(url); ok(r.code === 302 && r.redirect === want && r.body === null, `${t} = CJ 로 넘김(종전 주소 그대로)`, r.redirect); }
    { const w = world(ROWS, { fail: true }), r = await w.get('/track?n=512345678901'); ok(r.code === 302 && r.redirect === 'https://www.cjlogistics.com/ko/tool/parcel/tracking?gnbInvcNo=512345678901', 'DB 오류 = CJ 로 넘김(막히지 않음)', r.redirect); }
    { const w = world(ROWS), r = await w.get('/track?n=' + encodeURIComponent('51234<script>alert(x)</script>5678901')); ok(r.code === 200 && /value="512345678901"/.test(r.body) && !/alert/.test(r.body) && (r.body.match(/<script>/g) || []).length === 1, 'n 에 태그·글자가 섞여도 숫자만 남음(HTML 에 다른 글자 0)'); }
    { const w = world(ROWS), r = await w.get('/track?n=' + '5'.repeat(40)); ok(r.code === 302 && r.redirect.endsWith('gnbInvcNo=' + '5'.repeat(20)) && w.q[0][1][0].length === 20, '긴 값 = 20자리까지만'); }
    { const w = world(ROWS); await w.get('/track'); ok(w.q.length === 0, 'n 이 없으면 DB 를 안 읽음'); }
    // 고치기 전 라우트와 CJ 넘김 주소 견줌
    { const hb = head.slice(head.indexOf("app.get('/track', (req, res) => {"), head.indexOf("\n});", head.indexOf("app.get('/track', (req, res) => {")) + 4); const app = L.fakeApp(); L.load(['app'], [app], hb + '\nreturn null;'); const oldH = handlers.get(app);
      const old = n => { let u = null; oldH({ query: n == null ? {} : { n } }, { redirect(x) { u = x; } }); return u; };
      const w = world([]); let same = true; for (const n of [null, '', '123456789012', '1234-5678-9012', 'abc', '5'.repeat(40)]) { const r = await w.get('/track' + (n == null ? '' : '?n=' + encodeURIComponent(n))); if (r.redirect !== old(n)) same = false; }
      ok(same, '한진 줄이 없는 DB = 고치기 전 /track 과 넘김 주소가 전부 같음(6가지 입력)'); }

    console.log('④ 연결 줄');
    const calls = src.split('\n').filter(l => /await guideCarrierSave\(/.test(l));
    ok(calls.length === 4 && calls.filter(l => /c\.delivery && c\.delivery\.deliveryCompany/.test(l)).length === 2 && calls.some(l => /it0\.tracking_no, it0\.shipping_company_name \|\| it0\.shipping_company_code/.test(l)) && calls.some(l => /s\.deliveryCompanyName \|\| first\.deliveryCompanyName \|\| s\.deliveryCompanyCode/.test(l)), '기록 줄 4곳 = 네이버 수집·네이버 손 재발송·자사몰·쿠팡', calls.map(l => l.trim().slice(0, 90)));
    ok(/ADD COLUMN IF NOT EXISTS track_no VARCHAR\(30\), ADD COLUMN IF NOT EXISTS carrier VARCHAR\(20\)/.test(src) && /CREATE INDEX IF NOT EXISTS lms_guide_log_track_idx ON lms_guide_log \(track_no\) WHERE track_no IS NOT NULL/.test(src), '기동 때 칸 2개·부분 색인(IF NOT EXISTS)');
    const tpl = fs.readFileSync(path.join(L.ROOT, 'scripts/alimtalk-templates.json'), 'utf8');
    ok(require('child_process').execFileSync('git', ['status', '--short', 'scripts/alimtalk-templates.json', 'kakao-notify.js'], { cwd: L.ROOT }).toString().trim() === '' && /track\?n=/.test(tpl), '알림톡 템플릿·발송 모듈 무변경(버튼 주소 /track?n= 그대로)');
    end();
})().catch(e => { console.error('검증 실패:', e); process.exit(1); });
