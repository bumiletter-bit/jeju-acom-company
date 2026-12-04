// #1377 검증 — 자사몰 공개 스냅샷 후기에서 별점 4 미만 빼기(storeReviewsForMall · 설정 mall_review_min_score)
//   ① 함수 단위: server.js 에서 MALL_REVIEW_MIN_DEFAULT ~ storeReviewsForMall 원문을 떼어 실행(가짜 자료 + 실DB 최신 후기 SELECT 만 · 쓰기 0)
//   ② 라우트: 로컬 실서버(ro-preload-711 = 실DB 읽기 전용 · 타이머 0 · 포트 3458) GET /api/public/store-snapshot 1회
//      = 3점 이하 0건 · 4점 이상 수 = 실DB 의 4·5점 수 · items·store·at·total 칸 = 실서버(배포 전 옛 코드) 응답과 같음
//   실행: node scripts/verify-1377-review-min.js   (PORT1377 로 포트 변경 · NO1377SRV=1 = ② 건너뜀)
require('dotenv').config();
const fs = require('fs'), path = require('path'), { spawn } = require('child_process'); const { Pool } = require('pg');
const ROOT = path.join(__dirname, '..'), PORT = Number(process.env.PORT1377) || 3458, BASE = 'http://localhost:' + PORT;
const LIVE = 'https://jeju-acom-company.onrender.com/api/public/store-snapshot';
let pass = 0, fail = 0; const ok = (c, m, d) => { c ? pass++ : fail++; console.log((c ? '  ✅ ' : '  ❌ ') + m + (c || d == null ? '' : ' — ' + String(d).slice(0, 300))); return !!c; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const J = x => JSON.stringify(x);
const count = (rv, f) => Object.values(rv || {}).reduce((s, a) => s + (Array.isArray(a) ? a.filter(f).length : 0), 0);

(async () => {
    const src = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
    const a = src.indexOf('const MALL_REVIEW_MIN_DEFAULT'), b = src.indexOf('// #689(대표 「고」 10/14 · 워커1 설계)');
    if (a < 0 || b < 0 || b <= a) throw new Error('server.js 에서 함수 경계를 못 찾음');
    const F = new Function(src.slice(a, b) + '\nreturn { storeReviewsForMall, mallReviewMinScore };')();
    // 라우트 줄이 원본이 아니라 거른 값을 내보내는지(원문 대조)
    const route = src.slice(src.indexOf("app.get('/api/public/store-snapshot'"), src.indexOf("app.get('/api/public/store-snapshot'") + 4000);
    ok(/reviews: mallReviews,/.test(route) && !/reviews: r\.rows\[0\]\.reviews \|\| null,/.test(route), '라우트 응답의 reviews = mallReviews(거른 값)');
    ok(/naverCfgGet\('mall_review_min_score'\)/.test(route) && /storeReviewsForMall\(r\.rows\[0\]\.reviews \|\| null, null\)/.test(route), '설정 키 mall_review_min_score · 설정 못 읽으면 기본값으로 거름');

    console.log('① 함수 단위 — 가짜 자료');
    const fake = {
        '1': [{ score: 5, text: 'a' }, { score: 4, text: 'b' }, { score: 3, text: 'c' }, { score: 2, text: 'd' }, { score: 1, text: 'e' }],
        '2': [{ score: '5', text: 'f' }, { score: '3', text: 'g' }, { score: 3.5, text: 'h' }, { score: 4.0, text: 'i' }],
        '3': [{ text: '별점 없음' }, { score: null, text: 'n' }, { score: '', text: 'blank' }, { score: 'abc', text: 'x' }, null, { score: true, text: 't' }],
        '4': [], '5': 'not-array', '6': null,
    };
    const raw = J(fake);
    const o4 = F.storeReviewsForMall(fake, null);
    ok(J(fake) === raw && o4 !== fake, '원본은 안 바뀜 · 새 객체');
    ok(J(o4['1'].map(x => x.score)) === '[5,4]', '숫자 5·4 남고 3·2·1 빠짐', J(o4['1']));
    ok(J(o4['2'].map(x => x.text)) === '["f","i"]', '문자 "5"·4.0 남고 "3"·3.5 빠짐', J(o4['2']));
    ok(o4['3'].length === 6, '별점을 숫자로 못 읽는 줄(없음·null·빈 글·글자·null 줄·true)은 남김', J(o4['3']));
    ok(J(o4['4']) === '[]' && o4['5'] === 'not-array' && o4['6'] === null, '빈 배열·배열 아닌 값은 그대로');
    ok(J(Object.keys(o4)) === J(Object.keys(fake)), '상품 열쇠 순서·수 그대로');
    ok(J(F.storeReviewsForMall(fake, { min: 4 })) === J(o4), '{min:4} = 기본과 같음');
    ok(F.storeReviewsForMall(fake, { min: 0 }) === fake, '{min:0} = 끔(원본 그대로)');
    ok(F.storeReviewsForMall(fake, { min: -1 }) === fake, '{min:-1} = 끔');
    ok(J(F.storeReviewsForMall(fake, { min: 3 })['1'].map(x => x.score)) === '[5,4,3]', '{min:3} = 3점부터 남김');
    ok(J(F.storeReviewsForMall(fake, { min: '5' })['1'].map(x => x.score)) === '[5]', '{min:"5"} 글자도 읽음');
    for (const bad of [{}, { min: null }, { min: 'abc' }, { min: '' }, [], 'x', undefined])
        ok(J(F.storeReviewsForMall(fake, bad)) === J(o4), '설정 꼴 틀림 ' + J(bad) + ' = 기본 4');
    for (const v of [null, undefined, [], 'str', 0])
        ok(F.storeReviewsForMall(v, null) === v, '후기 값 ' + J(v) + ' = 그대로');

    const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false }, max: 1 });
    let srv = null, code = 1;
    try {
        const snap = (await pool.query(`SELECT id, reviews FROM naver_product_snapshot ORDER BY id DESC LIMIT 1`)).rows[0];
        const cfg = ((await pool.query(`SELECT value FROM agent_office_config WHERE key = 'mall_review_min_score'`)).rows[0] || {}).value || null;
        const rv = snap.reviews, all = count(rv, () => true), lo = count(rv, x => x && Number(x.score) < 4), hi = count(rv, x => x && Number(x.score) >= 4);
        console.log(`① 실자료 — 스냅샷 #${snap.id} 후기 ${all}건(3점 이하 ${lo} · 4점 이상 ${hi}) · 설정 mall_review_min_score = ${J(cfg)}`);
        const out = F.storeReviewsForMall(rv, cfg);
        ok(count(out, () => true) === hi && count(out, x => Number(x.score) < 4) === 0, `실자료 거른 뒤 ${hi}건 · 3점 이하 0`, count(out, () => true));
        ok(J(Object.keys(out)) === J(Object.keys(rv)), '상품 열쇠 ' + Object.keys(rv).length + '개 그대로');
        const keptSame = Object.keys(rv).every(k => J(out[k]) === J(rv[k].filter(x => Number(x.score) >= 4)));
        ok(keptSame, '남은 줄 = 원본 4·5점 줄 그대로(순서·칸 무변경)');
        ok(Object.values(out).some(a2 => Array.isArray(a2) && a2.length && a2[0] && typeof a2[0].text === 'string' && a2[0].text.length > 0), '스킨 교체 조건(#312-b 본문 있는 상품 1개 이상) 충족');
        const empt = Object.keys(out).filter(k => !out[k].length);
        console.log(`   다 빠져 빈 상품 ${empt.length}개${empt.length ? ' ' + J(empt) : ''}`);

        if (process.env.NO1377SRV === '1') { console.log('② 건너뜀(NO1377SRV=1)'); }
        else {
            console.log(`② 라우트 — 로컬 읽기 전용 서버 포트 ${PORT}`);
            srv = spawn(process.execPath, ['-r', './scripts/ro-preload-711.js', 'server.js'], { cwd: ROOT, env: { ...process.env, PORT: String(PORT), JWT_SECRET: 'local1377', LUCKY_TABLE: 'lucky_events_vui' }, stdio: ['ignore', 'pipe', 'pipe'] });
            let log = ''; srv.stdout.on('data', d => { log += d; }); srv.stderr.on('data', d => { log += d; });
            let up = false; for (let i = 0; i < 90 && !up; i++) { await sleep(1000); try { up = (await fetch(BASE + '/api/public/version')).ok; } catch (_) { } }
            if (!ok(up, '로컬 서버 기동', log.slice(-400))) throw new Error('기동 실패');
            const [loc, live] = await Promise.all([fetch(BASE + '/api/public/store-snapshot'), fetch(LIVE + '?v=' + Date.now(), { headers: { 'cache-control': 'no-cache' } })]);
            const L = await loc.json(), R = await live.json();
            ok(loc.status === 200 && loc.headers.get('access-control-allow-origin') === '*', '로컬 200 · CORS *');
            ok(count(L.reviews, x => Number(x.score) < 4) === 0, '로컬 응답 3점 이하 0건', count(L.reviews, x => Number(x.score) < 4));
            ok(count(L.reviews, () => true) === hi, `로컬 응답 후기 ${hi}건(4점 이상)`, count(L.reviews, () => true));
            console.log(`   실서버(옛 코드) 응답 후기 ${count(R.reviews, () => true)}건 · 3점 이하 ${count(R.reviews, x => Number(x.score) < 4)}`);
            ok(J(L.items) === J(R.items), 'items = 실서버 응답과 바이트 같음');
            ok(J(L.store) === J(R.store), 'store(관심고객·누적 리뷰·평점) = 실서버 응답과 같음');
            ok(L.at === R.at && L.total === R.total && L.reviews_fresh_at === R.reviews_fresh_at, 'at·total·reviews_fresh_at 같음');
            ok(J(Object.keys(L)) === J(Object.keys(R)), '응답 칸 이름·순서 같음', J(Object.keys(L)));
            const blk = (log.match(/쓰기 차단 #\d+/g) || []).length;
            console.log(`   ro-preload 쓰기 차단 줄(기동 복구 등) ${blk}종`);
        }
        code = fail ? 1 : 0;
    } catch (e) { fail++; console.log('  ❌ 예외 — ' + String(e.message || e).slice(0, 300)); }
    finally { if (srv) srv.kill(); await pool.end().catch(() => { }); }
    console.log(`\n#1377 결과: ${pass}/${pass + fail}`);
    process.exit(code);
})().catch(e => { console.error(e); process.exit(1); });
