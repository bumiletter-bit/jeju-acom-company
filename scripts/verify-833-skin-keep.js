// #833 verify — apply-428-skin.js applySkin 을 지금 스냅샷 + 로컬 스킨 정본으로 **메모리에서만** 돌림(파일 쓰기 0 · 업로드 0 · DB 읽기만)
//   A = 감귤 6400134206 하나만 지정(mall-sync run 6400134206 시뮬레이션) · B = 스킨 상세 전 상품 지정 · C = 버튼 자리 못 찾으면 멈추는지
//   node scripts/verify-833-skin-keep.js
const fs = require('fs'), crypto = require('crypto');
const M = require('./desk/_mall');
const { applySkin, keepButtons, ignoredOpt, KEEP_MAP_FILE, KEEP_RE } = require('./apply-428-skin.js');
const GAM = '6400134206', LEMON = '5531798664', EXP = '7673020911', BIG = '12957301776';
const BANNER_NEW = 'https://shop-phinf.pstatic.net/20261018_237/1792311810775hV0kL_GIF/46920627530533613_203719265.gif';   // #749 30,100
const BANNER_OLD = 'https://shop-phinf.pstatic.net/20260929_174/179066175096160EfG_GIF/';                                      // 33,500 (네이버 품절 상세)
const LIGHT832 = ['20261024_68/1792772187705EBASE_PNG', '20261024_294/17927721879150GjaK_PNG', '20261024_29/17927721880966Lq7L_GIF'];   // #832 꿀팁·먹는법·체험 GIF
const EXPECT = { btnA: 2, btnAll: 7, light832: 8, mappedAll: 34 };   // mappedAll = 새 블록 안 주소 치환 수(imgs 목록 안 셈)   // 스냅샷 #129 · 상세 스냅샷 10-23 19:42Z · 정본 9d45e060 기준 → #844(10/25) 스냅샷 #143 · 상세 08:10Z · 지킬 주소 31줄 · 정본 = run 3053~3056·레몬 고침 뒤 = 치환 34(정본이 바뀌면 이 숫자도 바뀜)
//   #1391(12/7 · 총괄 「②로」): A·B·E 와 맨 앞 정본 셈은 실자료(홈 정본·오늘 스냅샷·설정)에 숫자를 박아 둔 갈래라 자료가 바뀔 때마다 낡는다(EXPECT 는 10/23 정본 9d45e060 기준이었음)
//     → 그 갈래는 「참고」로만 찍고(맞음/다름·멈춘 까닭을 글로) 통과·실패 셈에서 뺀다 · 통과·실패로 세는 것 = C·D·F(keepButtons 규칙) + 끝의 「정본 파일 그대로(쓰기 0)」
let pass = 0, fail = 0, refN = 0, REF = false;
const ok = (c, m) => { if (REF) { refN++; console.log((c ? '  (참고 · 맞음) ' : '  (참고 · 다름) ') + m); return; } if (c) pass++; else fail++; console.log((c ? '  ✓ ' : '  ✗ ') + m); };
const J = x => JSON.stringify(x), clone = x => JSON.parse(J(x));
const occ = (s, w) => s.split(w).length - 1;
// 종전 옵션 규칙(#833 전 apply-428-skin.js ① 그대로 · 대조용)
function oldOpts(D, snap, targets) {
  const byNo = {}; for (const x of snap.items) byNo[String(x.no)] = x;
  const onorm = v => String(v || '').normalize('NFC').replace(/^\d+\.\s*/, '').replace(/\s+/g, ' ').trim();
  const okey = o => onorm(o.n1) + '|' + onorm(o.n2);
  for (const no of targets) {
    const it = D.items.find(x => String(x.no) === no); const s = byNo[no];
    if (s.salePrice != null) it.salePrice = s.salePrice; if (s.discPrice != null) it.discPrice = s.discPrice; if (s.stock != null) it.stock = s.stock;
    const oldByKey = {}; (it.opts || []).forEach(o => { oldByKey[okey(o)] = o; });
    it.opts = s.opts.filter(o => o && o.usable !== false).map(o => { const prev = oldByKey[okey(o)]; if (prev) { if (o.price != null) prev.price = o.price; if (o.stock != null) prev.stock = o.stock; if (o.n1 && prev.n1 !== o.n1) prev.nd = o.n1; else delete prev.nd; return prev; } return { n1: o.n1 || '', n2: o.n2 || '', price: o.price || 0, stock: (o.stock != null ? o.stock : 999) }; });
  }
  return D.items;
}
(async () => {
  const buf0 = M.readLocal(), h0 = crypto.createHash('sha1').update(buf0).digest('hex');
  const D0 = M.storeData(buf0.toString('utf8')).D;
  const snap = await M.latestSnapshot(), det = await M.cfgGet('product_detail_snapshot');
  const keepMap = JSON.parse(fs.readFileSync(KEEP_MAP_FILE, 'utf8')).map;
  const keys = Object.keys(D0.detailImages);
  console.log(`정본 sha1 ${h0.slice(0, 12)} (${buf0.length}b) · 스냅샷 #${snap.id} ${snap.kst} · 상세 스냅샷 ${det.at} · 스킨 상세 ${keys.length}종 · 지킬 주소 ${keepMap.length}줄`);
  REF = true;   // #1391 정본 셈·A·B = 실자료 갈래(참고)
  const localKeep = []; for (const k of keys) (D0.detailImages[k].blocks || []).forEach((b, i) => { if (b.t === 'x' && KEEP_RE.test(b.html || '')) localKeep.push({ k, i, b }); });
  ok(localKeep.length === EXPECT.btnAll, `정본 전용 버튼 블록 ${localKeep.length} = ${EXPECT.btnAll}`);
  const light832 = s => LIGHT832.reduce((n, w) => n + occ(s, w), 0);
  ok(light832(J(D0.detailImages)) === EXPECT.light832, `정본 #832 경량 주소 ${light832(J(D0.detailImages))}곳 = ${EXPECT.light832}`);

  console.log('A · 감귤만 지정');
  { const D = clone(D0), R = clone(D0); const r = applySkin(D, snap, det, [GAM], keepMap);
    console.log('   ' + J({ kept_btn802: r.kept_btn802, kept_products: r.kept_products, mapped: r.mapped, changed: r.dChanged }));
    ok(r.kept_btn802 === EXPECT.btnA, `감귤 전용 버튼 유지 ${r.kept_btn802} = ${EXPECT.btnA}`);
    ok(localKeep.filter(x => x.k === GAM).every(x => J(D.detailImages[GAM].blocks[x.i]) === J(x.b)), '감귤 버튼 블록 #23·#24 바이트 동일 · 같은 자리');
    ok(r.kept_products === keys.length - 1, `안 지정한 상품 그대로 ${r.kept_products} = ${keys.length - 1}`);
    ok(keys.filter(k => k !== GAM).every(k => J(D.detailImages[k]) === J(D0.detailImages[k])), '감귤 밖 상세 전부 바이트 동일');
    ok(J(D.detailImages[LEMON]) === J(D0.detailImages[LEMON]) && J(D.detailImages[EXP]) === J(D0.detailImages[EXP]), '레몬·체험 상세 바이트 동일');
    ok(J(D.detailImages[BIG]) === J(D0.detailImages[BIG]) && D.detailImages[BIG].imgs.includes(BANNER_NEW), '대용량 배너 30,100 주소 그대로');
    ok(light832(J(D.detailImages)) === EXPECT.light832, `#832 경량 주소 ${light832(J(D.detailImages))}곳 동일`);
    ok(J(D.detailImages[GAM]) === J(D0.detailImages[GAM]), '감귤 상세 = 정본(스냅샷과 다른 곳은 버튼 2칸뿐이었음)');
    ok(J(D.items) === J(oldOpts(R, snap, [GAM])), '옵션·가격 갱신 = 종전 규칙 결과와 같음');
    ok(J(Object.keys(D)) === J(Object.keys(D0)), 'STORE_DATA 키 순서 그대로'); }

  console.log('B · 스킨 상세 전 상품 지정');
  try { const all = keys.filter(k => D0.items.some(x => String(x.no) === k) && snap.items.some(x => String(x.no) === k));
    const D = clone(D0), R = clone(D0); const r = applySkin(D, snap, det, all, keepMap);
    console.log('   ' + J({ targets: all.length, kept_btn802: r.kept_btn802, kept_products: r.kept_products, mapped: r.mapped, changed: r.dChanged, missing: r.dMissing }));
    ok(all.length === keys.length, `지정 ${all.length} = 스킨 상세 ${keys.length}`);
    ok(r.kept_btn802 === EXPECT.btnAll, `전용 버튼 유지 ${r.kept_btn802} = ${EXPECT.btnAll}`);
    ok(localKeep.every(x => J(D.detailImages[x.k].blocks[x.i]) === J(x.b)), '버튼 7개 바이트 동일 · 같은 자리');
    let nk = 0; for (const k of keys) nk += (D.detailImages[k].blocks || []).filter(b => b.t === 'x' && KEEP_RE.test(b.html || '')).length;
    ok(nk === EXPECT.btnAll, `결과 전용 버튼 블록 수 ${nk} = ${EXPECT.btnAll}`);
    ok(D.detailImages[BIG].imgs.includes(BANNER_NEW) && occ(J(D.detailImages), BANNER_OLD) === 0, '대용량 배너 = 30,100 · 옛 33,500 주소 0');
    ok(D.detailImages[BIG].imgs.length === D0.detailImages[BIG].imgs.length && D.detailImages[BIG].imgs[3] === D0.detailImages[BIG].imgs[3], '대용량 그림 수 = 정본 · 배너 자리 같은 주소');
    let keep832 = 0, same832 = 0; for (const k of keys) { const s = J(D0.detailImages[k]); if (!LIGHT832.some(w => s.includes(w))) continue; (D0.detailImages[k].blocks || []).forEach((b, i) => { if (LIGHT832.some(w => J(b).includes(w))) { keep832++; if (J(D.detailImages[k].blocks[i]) === J(b)) same832++; } }); }
    ok(keep832 === EXPECT.light832 / 2 && same832 === keep832, `#832 경량 블록 ${same832}/${keep832} 바이트 동일(블록+그림 목록 = ${EXPECT.light832}곳)`);
    ok(light832(J(D.detailImages)) >= EXPECT.light832, `#832 경량 주소 ${light832(J(D.detailImages))}곳 ≥ ${EXPECT.light832}(품절 상품 옛 주소도 경량으로)`);
    ok(keepMap.every(m => occ(J(D.detailImages), m.from.split('?')[0]) === 0), '지킬 주소 표의 옛 주소 결과에 0');
    ok(r.mapped === EXPECT.mappedAll, `치환 ${r.mapped} = ${EXPECT.mappedAll}(블록 기준 · 스킨 상품 옛 주소 28 + 배너 1)`);
    console.log(`   (참고) 레몬·체험 상세 = 정본? ${J(D.detailImages[LEMON]) === J(D0.detailImages[LEMON])}·${J(D.detailImages[EXP]) === J(D0.detailImages[EXP])} — 네이버 상세가 바뀌면 false 가 정상(#844)`);
    ok(r.kept_products === 0 && r.mapped > 0, `kept_products 0 · mapped ${r.mapped} > 0`);
    ok(J(D.items) === J(oldOpts(R, snap, all)), '옵션·가격 갱신 = 종전 규칙 결과와 같음'); }
  catch (e) { refN++; console.log('  (참고 · 멈춤) B 를 끝까지 못 돎 — ' + String(e.message).slice(0, 160) + ' (12/7 기준 = 체험 7673020911 상세에 예약 버튼 칸이 없어 #833 이 일부러 멈춤 · #1369)'); }

  REF = false;   // #1391 C·D·F = 합성 자료(keepButtons 규칙) → 통과·실패로 셈
  console.log('C · 버튼 자리 못 찾으면 멈춤');
  { const old = clone(D0.detailImages[GAM].blocks), neo = clone(det.items[GAM].blocks).map(b => b);
    // #1369 버튼 앞 블록 자리를 고정 번호(종전 22)로 두지 않음 — 상세가 바뀌면 엉뚱한 블록을 지워 시험이 헛돎 → 실제로 찾은 버튼 자리 바로 앞을 지움
    const probe = clone(neo); let slot = -1; try { keepButtons(GAM, old, probe); slot = probe.findIndex((b, i) => J(b) !== J(neo[i])); } catch (_) { }
    ok(slot > 0, `감귤 버튼 자리 찾음(#${slot}) — 앞 블록을 지울 기준`);
    if (slot > 0) neo.splice(slot - 1, 1);   // 버튼 앞 블록을 없앰
    let threw = false; try { keepButtons(GAM, old, neo); } catch (e) { threw = /#833/.test(e.message); }
    ok(threw, '앞 블록이 없어진 새 상세 → 멈춤(오류)'); }

  console.log('D · #844 비교 열쇠(치환된 그림 옆 버튼 · 줄 나눈 글)');
  { const BTN = { t: 'x', html: '<div data-btn802="1">버튼</div>' }, OLDU = 'https://shop-phinf.pstatic.net/x/OLD_JPEG/a.jpg', NEWU = 'https://shop-phinf.pstatic.net/x/NEW_JPEG/b.jpg';
    const mapB = b => b.t === 'i' && b.src === OLDU ? { ...b, src: NEWU } : b;
    const old1 = [{ t: 'x', html: '<p>앞 글</p>' }, BTN, { t: 'i', src: OLDU }], neo1 = () => [{ t: 'x', html: '<p>앞 글</p>' }, { t: 'i', src: 'btn.png' }, { t: 'i', src: NEWU }];
    let n1 = neo1(), k1 = 0; try { k1 = keepButtons('T1', old1, n1, mapB); } catch (e) { k1 = -1; }
    ok(k1 === 1 && J(n1[1]) === J(BTN), '치환표로 주소 바뀐 그림 바로 앞 버튼 → 제자리 유지(mapB 비교)');
    let t1 = false; try { keepButtons('T1', old1, neo1()); } catch (e) { t1 = /#833/.test(e.message); }
    ok(t1, '같은 경우 mapB 없이 = 종전처럼 멈춤(대조 근거 확인)');
    const old2 = [{ t: 'x', html: '<p>👉 11월 1일(일) OPEN &middot; 지금 예약 받고 있어요</p>' }, BTN, { t: 'x', html: '<p>📅 방문 날짜&middot;시간은 예약 · 스토어 구매도 가능해요</p>' }];
    const n2 = [{ t: 'x', html: '<p>👉 11월 1일(일) OPEN</p>\n<p>지금 예약 받고 있어요</p>' }, { t: 'i', src: 'btn.png' }, { t: 'x', html: '<p>📅 방문 날짜·시간은 예약</p><p>스토어 구매도 가능해요</p>' }];
    let k2 = 0; try { k2 = keepButtons('T2', old2, n2, mapB); } catch (e) { k2 = -1; }
    ok(k2 === 1 && J(n2[1]) === J(BTN), '앞뒤 글을 줄 나눔(공백·「·」 빠짐) → 같은 블록으로 보고 버튼 유지');
    const n3 = [{ t: 'x', html: '<p>👉 11월 2일(월) OPEN</p>' }, { t: 'i', src: 'btn.png' }, old2[2]];
    let t3 = false; try { keepButtons('T3', old2, n3, mapB); } catch (e) { t3 = /#833/.test(e.message); }
    ok(t3, '앞 글 내용(글자)이 달라지면 → 여전히 멈춤'); }

  console.log('F · #1369 HTML 숫자 표기(네이버가 저장 뒤 👇 → &#x1f447; · &quot; → &#34; 로 다시 줌)');
  { const BTN = { t: 'x', html: '<p><a data-btn802="1">예약</a></p>' };
    const old4 = [{ t: 'x', html: '<p>&quot;와~!&quot; 구경 오세요!! ⭐지금 시작!⭐ 👇👇 A&amp;B &lt;새&gt;&nbsp;끝</p>' }, BTN, { t: 'i', src: 'next.gif' }];
    const n4 = () => [{ t: 'x', html: '<p>&#34;와~!&#34; 구경 오세요!! &#x2b50;지금 시작!&#11088; &#x1f447;&#X1F447; A&#38;B &#60;새&#62; 끝</p>' }, { t: 'i', src: 'btn.png' }, { t: 'i', src: 'next.gif' }];
    let n = n4(), k4 = 0; try { k4 = keepButtons('T4', old4, n); } catch (e) { k4 = -1; }
    ok(k4 === 1 && J(n[1]) === J(BTN), '같은 글의 숫자 표기·이름 표기(&#x1f447; &#34; &#38; &#60; &quot; &amp; &lt; &nbsp;) → 같은 블록으로 보고 버튼 유지');
    ok(n[0].html === n4()[0].html, '새 블록 글 자체는 그대로(열쇠에서만 풂)');
    const n5 = [{ t: 'x', html: '<p>&#34;와~!&#34; 구경 오세요!! &#x2b50;지금 시작!&#11088; &#x1f446;&#x1f446; A&#38;B &#60;새&#62; 끝</p>' }, { t: 'i', src: 'btn.png' }, { t: 'i', src: 'next.gif' }];
    let t5 = false; try { keepButtons('T5', old4, n5); } catch (e) { t5 = /#833/.test(e.message); }
    ok(t5, '푼 뒤 글자가 다르면(👇 ≠ 👆) → 여전히 멈춤');
    const old6 = [{ t: 'x', html: '<p>&lt;b&gt;굵게&lt;/b&gt;</p>' }, BTN, { t: 'i', src: 'next.gif' }], n6 = [{ t: 'x', html: '<p></p>' }, { t: 'i', src: 'btn.png' }, { t: 'i', src: 'next.gif' }];
    let t6 = false; try { keepButtons('T6', old6, n6); } catch (e) { t6 = /#833/.test(e.message); }
    ok(t6, '글로 쓴 &lt;b&gt; 는 풀어도 태그로 지워지지 않음(빈 블록과 다른 열쇠 → 멈춤)');
    const old7 = [{ t: 'x', html: '<p>A&amp;lt;B</p>' }, BTN, { t: 'i', src: 'next.gif' }], n7 = [{ t: 'x', html: '<p>A&lt;B</p>' }, { t: 'i', src: 'btn.png' }, { t: 'i', src: 'next.gif' }];
    let t7 = false; try { keepButtons('T7', old7, n7); } catch (e) { t7 = /#833/.test(e.message); }
    ok(t7, '두 번 풀지 않음(&amp;lt; = 글자 「&lt;」 ≠ 「<」 → 멈춤)'); }

  REF = true;   // #1391 E = 실자료(설정 cafe24_sync_ignore_opts·스냅샷) 갈래(참고)
  console.log('E · #844 네이버 전용 옵션(cafe24_sync_ignore_opts) 거름');
  { const ic = await M.cfgGet('cafe24_sync_ignore_opts'), mc = await M.cfgGet('cafe24_sync_map');
    const ign = { keys: new Set(((ic && ic.keys) || []).map(String)), mapped: new Set(Object.keys((mc && mc.map) || {})) };
    const sl = (snap.items.find(x => String(x.no) === LEMON) || {}).opts || [], ugly = sl.filter(o => o && o.usable !== false && ignoredOpt(LEMON, o, ign));
    const D1 = clone(D0), r1 = applySkin(D1, snap, det, [LEMON], keepMap, ign), D2 = clone(D0); applySkin(D2, snap, det, [LEMON], keepMap);
    const lo = D => D.items.find(x => String(x.no) === LEMON).opts;
    console.log(`   스냅샷 레몬 판매 옵션 ${sl.filter(o => o && o.usable !== false).length} · 전용 열쇠 해당 ${ugly.length} · 거름 결과 ${lo(D1).length} · 거름 없이 ${lo(D2).length}`);
    ok(ugly.length === 0 || (lo(D1).length === lo(D2).length - ugly.length && !lo(D1).some(o => ignoredOpt(LEMON, { ...o, usable: true, stock: o.stock }, ign))), '레몬 = 전용 옵션(못난이 5kg) 빠짐 · 나머지 그대로');
    ok(r1.ignored_opts.length === ugly.length, `결과 ignored_opts ${r1.ignored_opts.length} = ${ugly.length}`);
    const o0 = { n1: '제주 레몬', n2: '제주 그린레몬 못난이5kg(랜덤과)', usable: true, stock: 5 };
    ok(ignoredOpt(LEMON, o0, ign) && !ignoredOpt(LEMON, { ...o0, stock: 0 }, ign) && !ignoredOpt('99999', o0, ign) && !ignoredOpt(LEMON, o0, null), '거름 조건 = 연결표 상품 · 재고 > 0 · 열쇠 일치일 때만(서버 #689 와 같음)'); }

  REF = false;   // 쓰기 0 확인은 셈
  const h1 = crypto.createHash('sha1').update(M.readLocal()).digest('hex');
  ok(h1 === h0, '정본 파일 그대로(쓰기 0)');
  await M.pool.end().catch(() => {});
  console.log(`\n결과 ${pass}/${pass + fail}(셈 = C·D·F·쓰기 0) · 참고 ${refN}줄(실자료 갈래 · 셈 밖)`); process.exit(fail ? 1 : 0);
})().catch(async e => { console.error('ERR', e.stack || e.message); try { await M.pool.end(); } catch (_) { } process.exit(1); });
