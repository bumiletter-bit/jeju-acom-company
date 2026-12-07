// #1390 후기 수집 합치기 — 일부 상품만 받아진 날 못 받은 상품은 직전 수집본 값 유지(실코드를 떼어 실행 · DB·네트워크 없음)
//   ① reviewsMergePrev 단독 ② 수집 구간(server.js 「let reviews = null」 ~ 구 경로 앞)을 떼어 가짜 중계·가짜 DB 로 실행 ③ #1377 내보내기 거름과 무충돌 ④ 고친 줄 범위
//   실행: node scripts/verify-1390-review-merge.js
'use strict';
const path = require('path'), fs = require('fs'), vm = require('vm'), { execSync } = require('child_process');
const L = require('./verify-1184-lib.js'), ROOT = path.join(__dirname, '..');
const src = L.norm(fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8'));
let pass = 0, fail = 0; const ok = (c, m, d) => { c ? pass++ : fail++; console.log((c ? '  ✅ ' : '  ❌ ') + m + (c || d === undefined ? '' : ' — ' + JSON.stringify(d).slice(0, 600))); };
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const fnSrc = L.fn(src, 'reviewsMergePrev'); if (!fnSrc) throw new Error('reviewsMergePrev 없음');
const a0 = src.indexOf("    let reviews = null, reviewNote = '';"), a1 = src.indexOf('    // ── (보존) 구 직접 호출 경로', a0);
if (a0 < 0 || a1 < a0) throw new Error('수집 구간을 못 찾음');
const mall = ['const MALL_REVIEW_MIN_DEFAULT = 4;', L.fn(src, 'mallReviewNum'), L.fn(src, 'mallReviewMinScore'), L.fn(src, 'storeReviewsForMall')].join('\n');
const ctx = vm.createContext({ console });
vm.runInContext(fnSrc + '\n' + mall + '\nasync function collectBlock(items, pool, naverRelay) {\n' + src.slice(a0, a1) + '\n    return { reviews, reviewNote };\n}\nthis.M = reviewsMergePrev; this.B = collectBlock; this.F = storeReviewsForMall;', ctx);
const M = (...a) => JSON.parse(JSON.stringify(ctx.M(...a))), F = ctx.F;
const rv = (n, tag, score) => Array.from({ length: n }, (_, i) => ({ score: score || 5, labels: [], text: tag + i, date: '2026-12-01', writer: 'ab***', opt: '', source: 'nstore' }));
const NOS = Array.from({ length: 21 }, (_, i) => String(1000 + i));
const PREV = Object.fromEntries(NOS.map(n => [n, rv(20, 'old' + n + '-')]));
const raw = (nos, tag) => Object.fromEntries(nos.map(n => [n, rv(20, tag + n + '-').map(x => ({ score: x.score, labels: [], text: x.text, date: x.date, writer: x.writer, opt: '' }))]));
const items = nos => nos.map(n => ({ no: n, originNo: 'o' + n }));
const run = async (itemNos, got, prev, opt) => { const calls = []; const pool = { query: async q => { calls.push(q); if (opt && opt.dbFail) throw new Error('db down'); return { rows: prev ? [{ reviews: prev }] : [] }; } }; const relay = { callNaverPublic: async () => { if (opt && opt.relayFail) throw new Error('relay_unreachable'); return { reviews: got, fails: [] }; } }; const r = await ctx.B(items(itemNos), pool, relay); return { reviews: JSON.parse(JSON.stringify(r.reviews)), note: r.reviewNote, calls }; };
const cnt = o => Object.values(o || {}).reduce((s, a) => s + a.length, 0);

(async () => {
    console.log('① reviewsMergePrev');
    { const all = Object.fromEntries(NOS.map(n => [n, rv(20, 'new' + n + '-')]));
      const m = M(all, PREV, NOS); ok(eq(m.reviews, all) && m.fresh === 21 && m.kept === 0 && m.dropped === 0, '받음 21 + 직전 21 = 새 값 그대로(유지 0)');
      const three = Object.fromEntries(NOS.slice(0, 3).map(n => [n, rv(20, 'new' + n + '-')]));
      const m3 = M(three, PREV, NOS); ok(Object.keys(m3.reviews).length === 21 && cnt(m3.reviews) === 420 && m3.fresh === 3 && m3.kept === 18 && NOS.slice(0, 3).every(n => m3.reviews[n][0].text.startsWith('new')) && NOS.slice(3).every(n => eq(m3.reviews[n], PREV[n])) && eq(Object.keys(m3.reviews), NOS), '받음 3 + 직전 21 = 21종 420건(3종 새 값 · 18종 직전 값 글자 그대로 · 열쇠 순서 유지)', [m3.fresh, m3.kept]);
      const m0 = M(three, null, NOS); ok(eq(m0.reviews, three) && m0.kept === 0, '직전 없음 = 받은 것만');
      const gone = M(three, PREV, NOS.slice(0, 10)); ok(Object.keys(gone.reviews).length === 10 && gone.kept === 7 && gone.dropped === 11 && !('1015' in gone.reviews), '상품 목록에서 빠진 상품은 안 남김(유지 7 · 뺀 11)', gone);
      const emp = M({ [NOS[0]]: [], [NOS[1]]: rv(2, 'n') }, PREV, NOS); ok(eq(emp.reviews[NOS[0]], PREV[NOS[0]]) && emp.reviews[NOS[1]].length === 2 && emp.fresh === 1 && emp.kept === 20, '빈 배열로 온 상품 = 못 받은 것으로 보고 직전 값 유지');
      const neu = M({ '9999': rv(3, 'x') }, PREV, NOS.concat('9999')); ok(neu.reviews['9999'].length === 3 && Object.keys(neu.reviews).pop() === '9999' && neu.kept === 21, '직전에 없던 새 상품 = 뒤에 붙음');
      const before = JSON.stringify(PREV); M(three, PREV, NOS); ok(JSON.stringify(PREV) === before, '직전 객체를 바꾸지 않음');
      ok(eq(M(null, null, null), { reviews: {}, fresh: 0, kept: 0, dropped: 0 }) && eq(M([1], 'x', 'y').reviews, {}) && eq(M({ a: rv(1, 'q') }, [1, 2], undefined).reviews, { a: rv(1, 'q') }), '틀린 꼴 입력(null·배열·글자)에도 안 죽음'); }

    console.log('② 수집 구간(실코드)');
    { const r21 = await run(NOS, raw(NOS, 'new'), PREV);
      ok(Object.keys(r21.reviews).length === 21 && cnt(r21.reviews) === 420 && Object.values(r21.reviews).every(a => a[0].text.startsWith('new') && a[0].source === 'nstore') && r21.note === ' | 리뷰 420건 (21종, 브라우저 경유)', '받음 21 = 새 값 그대로 · 메모 글 종전과 같음', r21.note);
      const r3 = await run(NOS, raw(NOS.slice(0, 3), 'new'), PREV);
      ok(Object.keys(r3.reviews).length === 21 && cnt(r3.reviews) === 420 && r3.reviews[NOS[0]][0].text.startsWith('new') && eq(r3.reviews[NOS[20]], PREV[NOS[20]]) && r3.note === ' | 리뷰 420건 (3종 새로 · 18종 직전 유지, 브라우저 경유)', '받음 3 + 직전 21 = 21종 · 메모 「3종 새로 · 18종 직전 유지」', r3.note);
      ok(!/리뷰 갱신 실패|리뷰 갱신 중단/.test(r3.note), '합친 날 메모에는 「갱신 실패·중단」 글 없음(신선도 판정 reviews_fresh_at 이 새 수집으로 셈)');
      const r0 = await run(NOS, {}, PREV);
      ok(eq(r0.reviews, PREV) && /^ \| 리뷰 갱신 실패→직전분 유지: 리뷰 0건/.test(r0.note), '받음 0 = 직전분 통째 유지(종전)', r0.note);
      const rf = await run(NOS, null, PREV, { relayFail: true });
      ok(eq(rf.reviews, PREV) && /리뷰 갱신 실패→직전분 유지: relay_unreachable/.test(rf.note), '중계 실패 = 직전분 통째 유지(종전)', rf.note);
      const rn = await run(NOS, raw(NOS.slice(0, 3), 'new'), null);
      ok(Object.keys(rn.reviews).length === 3 && rn.note === ' | 리뷰 60건 (3종, 브라우저 경유)', '직전 없음 = 받은 것만 · 메모 종전', rn.note);
      const rg = await run(NOS.slice(0, 10), raw(NOS.slice(0, 3), 'new'), PREV);
      ok(Object.keys(rg.reviews).length === 10 && rg.note === ' | 리뷰 200건 (3종 새로 · 7종 직전 유지, 브라우저 경유)', '상품 목록에서 빠진 11종은 안 남김', rg.note);
      const rd = await run(NOS, raw(NOS.slice(0, 3), 'new'), PREV, { dbFail: true });
      ok(Object.keys(rd.reviews).length === 3 && /리뷰 60건 \(3종, 브라우저 경유\) \(직전분 합치기 실패: db down\)/.test(rd.note), '직전분 읽기 실패 = 받은 것만 저장(종전) + 메모에 까닭 · 수집은 안 죽음', rd.note);
      ok(r3.calls.length === 1 && /SELECT reviews FROM naver_product_snapshot WHERE reviews IS NOT NULL ORDER BY id DESC LIMIT 1/.test(r3.calls[0]), 'DB = 직전 줄 읽기 1번뿐(쓰기 없음)'); }

    console.log('③ #1377 내보내기 거름과 무충돌');
    { const prevMixed = Object.assign({}, PREV, { [NOS[5]]: rv(3, 'low', 2).concat(rv(4, 'hi', 5)) });
      const r = await run(NOS, raw(NOS.slice(0, 3), 'new'), prevMixed);
      ok(r.reviews[NOS[5]].length === 7, '저장분 = 별점과 무관하게 직전 값 그대로(거르지 않음)');
      const out = JSON.parse(JSON.stringify(F(r.reviews, { min: 4 })));
      ok(Object.keys(out).length === 21 && out[NOS[5]].length === 4 && out[NOS[5]].every(x => x.score >= 4) && out[NOS[0]].length === 20, '내보낼 때 4점 이상만 = 합친 뒤에도 그대로 작동(21종)'); }

    console.log('④ 고친 줄 범위');
    { const head = L.norm(execSync('git show HEAD:server.js', { cwd: ROOT, maxBuffer: 1 << 28 }).toString());
      const strip = t => { const i = t.indexOf('// #1390(12/7): 후기 수집이'), j = t.indexOf('// #1377(대표 12/4', i); let o = i < 0 ? t : t.slice(0, i) + t.slice(j); const p = o.indexOf('        // #1390: 일부 상품만 받아진 날'), q = o.indexOf("    } catch (e) {\n        const prev = await pool.query(`SELECT reviews FROM naver_product_snapshot", p); return p < 0 ? o : o.slice(0, p) + o.slice(q); };
      const hA = head.indexOf("    let reviews = null, reviewNote = '';"), hB = head.indexOf('    // ── (보존) 구 직접 호출 경로', hA);
      ok(strip(src).slice(strip(src).indexOf("    let reviews = null, reviewNote = '';"), strip(src).indexOf('    // ── (보존) 구 직접 호출 경로')) === head.slice(hA, hB), '수집 구간 = #1390 덩이를 빼면 배포판과 글자 같음(받기·정규화·실패 갈래 무접촉)');
      ok(L.fn(src, 'storeReviewsForMall') === L.fn(head, 'storeReviewsForMall') && L.route(src, 'get', '/api/public/store-snapshot') === L.route(head, 'get', '/api/public/store-snapshot'), '#1377 거름 함수·공개 수집본 라우트 = 배포판과 같음'); }
    console.log(`\n결과 ${pass}/${pass + fail}`); process.exit(fail ? 1 : 0);
})().catch(e => { console.error('ERR', e && e.stack || e); process.exit(1); });
