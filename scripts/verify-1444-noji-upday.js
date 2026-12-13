// #1444 노지귤 Up 데이 손님 화면(public/lucky.html PROMOS ③) 검증
//   node scripts/verify-1444-noji-upday.js
//   · 서버·DB 무접촉: 자체 express(포트 3462)가 lucky.html·그림 + 가짜 /api/lucky/* 를 낸다(실DB 읽기·쓰기 0)
//   · /old.html = git HEAD 의 lucky.html · /lucky.html = 디스크 본 · /fill.html = 디스크 본의 UP3 한 줄에 품목 글을 채운 것(시험 글)
//   · ① 지난 회차(11/23 · 타이벡 · 묶음 없는 회차)는 HEAD 와 화면(DOM·html 클래스·주소창 색)이 같아야 함 ② ③ 묶음이 PC·폰 390·펼친 폭에서 뜸
//   · 날짜 = Date 를 2026-12-13(타이벡 판이 아직 켜진 날)·12-16(행사 중)에 고정해 돌림(오늘 날짜에 안 기댐)
'use strict';
const path = require('path'), fs = require('fs'), { execSync } = require('child_process');
const express = require('express');
const { chromium } = require('playwright');
const ROOT = path.join(__dirname, '..');
const PORT = 3462, BASE = `http://127.0.0.1:${PORT}`;
let pass = 0, failN = 0;
const ok = (m, c, d) => { if (c) { pass++; console.log('  ✅', m); } else { failN++; console.log('  ❌', m, d !== undefined ? '→ ' + (typeof d === 'string' ? d : JSON.stringify(d)).slice(0, 500) : ''); } };
const OLD_HTML = execSync('git show HEAD:public/lucky.html', { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 26 });
const NEW_HTML = fs.readFileSync(path.join(ROOT, 'public', 'lucky.html'), 'utf8');
const UP3_LINE = (NEW_HTML.match(/^const UP3=.*$/m) || [''])[0].replace(/\r$/, '');
const HERO_ON = "heroImg:'img/ev_noji_hero.webp', heroFull:true,";
const TEXT_HTML = NEW_HTML.split(HERO_ON).join("heroImg:'', heroFull:false,");   /* 글 간판 판(간판 그림 칸 비움) */
const UP3_PLAIN = "const UP3={ item:'', weight:'', coupon:'', url:'', win:'50분', eyebrow:'', badge:'', title:'', lead:'', lead2:'', unit:'', heroImg:'', heroFull:false, heroWH:null, artImg:'', heroAlt:'', noUnit:'', noImgs:[], punch:'', rows:[], big:'', q:'', sub:'', rankLab:'' };";   /* 글 칸을 다 비운 꼴 = 종전 추첨 카드(한 박스 더! 주인공은?) */
const PLAIN_HTML = NEW_HTML.split(UP3_LINE).join(UP3_PLAIN);
const FILL_HTML = NEW_HTML.split(UP3_LINE).join("const UP3={ item:'시험 품목 가정용 5kg', weight:'시험 중량 글', coupon:'시험 쿠폰 줄 글', url:'https://brand.naver.com/jejuakkome/products/1', win:'50분', eyebrow:'시험 머리 한 줄', badge:'', title:'', lead:'', lead2:'', rows:[], big:'', q:'', sub:'시험 등수 아래 한 줄', rankLab:'' };");
const HERO_HTML = NEW_HTML.split(HERO_ON).join("heroImg:'img/lucky_hero_full.webp', heroFull:false,"), HERO_BAD_HTML = NEW_HTML.split(HERO_ON).join("heroImg:'img/__none__.webp', heroFull:true,");   /* 간판 그림 자리 시험(있는 그림 · 없는 그림) */
const NOIMG_HTML = TEXT_HTML.split("noImgs:['','','']").join("noImgs:['img/ev_coupon_2000.webp','img/__none__.webp','']");   /* 번호 딱지 그림 자리 시험(있는 그림 · 없는 그림 · 빈 칸) */
const NIGHT_HTML = TEXT_HTML.split('--nj-bg:#0B0F19').join('--nj-bg:#18223C');   /* 밝은 판 = 바탕 변수 한 값만 바꾼 것 */

const TEXTS = { prize_head_hand: '제주의 좋은 마음을 선물합니다! ♡', corner_hand: '늘 함께해 주셔서\n감사합니다! ♡', search_hand: '성함·번호로 확인해보세요! ♡', winner_hand: '함께해 주신 모든 분께 감사드립니다! ♡', winner_foot: '당첨되신 분께는 개별 문자로 안내드립니다 🍊', noitem_products: '감귤·황금향 등' };
const EV = (o) => ({ event: Object.assign({ title: '고객 감사 이벤트', prizes: [{ name: '한 박스 더', count: 50, desc: '', note: '', image: null }], published: false, excludeProducts: [], display_title: '', state: 'live', images: { hero: null, winner: null, result: null }, texts: Object.assign({}, TEXTS), store_url: 'https://brand.naver.com/jejuakkome' }, o), counts: { orders: 30, customers: 21 } });
const WINNERS = n => ({ published: true, announce: '2026-12-11', total: n, groups: [{ rank: 1, prize: '한 박스 더', winners: Array.from({ length: n }, (_, i) => ({ name: '시*' + (i % 10), phone: '010-****-' + String(1000 + i) })) }] });
let EVENT_RES = null, WIN_RES = WINNERS(50);
const app = express();
app.use(express.json());
app.get('/old.html', (_q, r) => r.type('html').send(OLD_HTML));
app.get('/lucky.html', (_q, r) => r.type('html').send(NEW_HTML));
app.get('/fill.html', (_q, r) => r.type('html').send(FILL_HTML));
app.get('/plain.html', (_q, r) => r.type('html').send(PLAIN_HTML));
app.get('/hero.html', (_q, r) => r.type('html').send(HERO_HTML));
app.get('/herobad.html', (_q, r) => r.type('html').send(HERO_BAD_HTML));
app.get('/noimg.html', (_q, r) => r.type('html').send(NOIMG_HTML));
app.get('/text.html', (_q, r) => r.type('html').send(TEXT_HTML));
app.get('/bright.html', (_q, r) => r.type('html').send(NEW_HTML.split('--nj-bg:#0B0F19').join('--nj-bg:#18223C')));
app.get('/art.html', (_q, r) => r.type('html').send(TEXT_HTML.split("artImg:'',").join("artImg:'img/ev_akkome_winter.webp',")));
app.get('/night.html', (_q, r) => r.type('html').send(NIGHT_HTML));
app.use('/img', express.static(path.join(ROOT, 'public', 'img')));
app.get('/api/lucky/event', (_q, r) => r.json(JSON.parse(JSON.stringify(EVENT_RES))));
app.get('/api/lucky/winners', (_q, r) => r.json(WIN_RES));
let LOOK = { inRange: false, status: 'outside', prize: null };
app.post('/api/lucky/lookup', (_q, r) => r.json({ ok: true, mode: 'name', by: 'buyer', event: EVENT_RES.event, results: [{ by: 'buyer', inRange: LOOK.inRange, noitem: false, status: LOOK.status, prize: LOOK.prize, date: '2026-12-01', vendor: '효돈', product: '시험 상품', qty: 1, buyer: '시*', buyerPhone: '010-****-0000', recv: '시*', recvPhone: '010-****-0000', addr: '시험 주소 …', tracking: '****0000' }] }));

const lum = hex => { const c = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(v => v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const rgbHex = s => { const m = String(s).match(/\d+/g) || []; return '#' + m.slice(0, 3).map(n => (+n).toString(16).padStart(2, '0')).join('').toUpperCase(); };

(async () => {
  ok('UP3 한 줄이 파일에 정확히 1번', UP3_LINE.length > 20 && NEW_HTML.split(UP3_LINE).length === 2);
  ok('바탕 색 변수 --nj-bg 선언이 정확히 1번', NEW_HTML.split('--nj-bg:#0B0F19').length === 2 && NIGHT_HTML !== NEW_HTML);
  ok('간판 그림 칸이 파일에 정확히 1번 · 그림 파일 있음(200KB 아래)', NEW_HTML.split(HERO_ON).length === 2 && fs.statSync(path.join(ROOT, 'public', 'img', 'ev_noji_hero.webp')).size < 200000);
  ok('채운 판 = UP3 줄이 바뀜', FILL_HTML !== NEW_HTML && FILL_HTML.includes('시험 품목 가정용 5kg'));
  const srv = await new Promise(res => { const s = app.listen(PORT, '127.0.0.1', () => res(s)); });
  const browser = await chromium.launch();
  const errs = [];
  async function open(url, width, day, touch) {
    const ctx = await browser.newContext({ viewport: { width, height: 900 }, hasTouch: !!touch, isMobile: !!touch });
    await ctx.addInitScript(`(()=>{ const T=new Date('${day}T03:00:00Z').getTime(), R=Date; const D=class extends R{ constructor(...a){ if(a.length) super(...a); else super(T); } static now(){ return T; } }; window.Date=D; })();`);
    const pg = await ctx.newPage();
    pg.on('pageerror', e => errs.push(url + ' pageerror ' + e.message));
    pg.on('console', m => { if (m.type() === 'error') errs.push(url + ' console ' + m.text()); });
    await pg.goto(BASE + url, { waitUntil: 'networkidle' });
    await pg.waitForTimeout(300);
    return { ctx, pg };
  }
  const snap = pg => pg.evaluate(() => { const b = document.body.cloneNode(true); b.querySelectorAll('script').forEach(s => s.remove());
    return { html: b.innerHTML.replace(/\s+/g, ' ').trim(), hc: document.documentElement.className, bc: document.body.className, tc: document.querySelector('meta[name="theme-color"]').content, title: document.title,
      bg: getComputedStyle(document.body).backgroundColor, sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }; });

  /* ① 지난 회차·묶음 없는 회차 = HEAD 와 같음 */
  console.log('① 지난 회차 무변경(HEAD ↔ 디스크)');
  const PAST = [
    ['타이벡 응모 중(12/13 · 빨강 틀)', EV({ start: '2026-12-08', end: '2026-12-11', announce: '2026-12-11' }), '2026-12-13'],
    ['타이벡 발표 뒤(명단 판)', EV({ start: '2026-12-08', end: '2026-12-11', announce: '2026-12-11', published: true, state: 'published', page_until: '2026-12-20' }), '2026-12-13'],
    ['타이벡 판 끝난 뒤(12/22 · 종전 꼴)', EV({ start: '2026-12-08', end: '2026-12-11', announce: '2026-12-11' }), '2026-12-22'],
    ['타이벡 닫힘(down)', EV({ start: '2026-12-08', end: '2026-12-11', announce: '2026-12-11', published: true, state: 'down' }), '2026-12-13'],
    ['11/23 트리플 발표 뒤', EV({ start: '2026-11-24', end: '2026-11-27', announce: '2026-11-27', published: true, state: 'published', page_until: '2026-12-31' }), '2026-12-13'],
    ['11/23 트리플 응모 중(11/25)', EV({ start: '2026-11-24', end: '2026-11-27', announce: '2026-11-27' }), '2026-11-25'],
    ['묶음 없는 회차(10월)', EV({ start: '2026-10-20', end: '2026-10-31', announce: '2026-11-02' }), '2026-12-13'],
  ];
  for (const [name, ev, day] of PAST) {
    EVENT_RES = ev;
    for (const w of [1280, 820, 390]) {
      const a = await open('/old.html', w, day), b = await open('/lucky.html', w, day);
      const sa = await snap(a.pg), sb = await snap(b.pg);
      const same = ['html', 'hc', 'bc', 'tc', 'title', 'bg', 'sw'].filter(k => sa[k] !== sb[k]);
      ok(`${name} · ${w} = HEAD 와 같음(DOM·클래스·주소창 색·바탕·폭)`, same.length === 0, same.map(k => k + ': ' + String(sa[k]).slice(0, 80) + ' ↔ ' + String(sb[k]).slice(0, 80)));
      if (w === 390) { ok(`${name} · noji 클래스 없음`, !/noji/.test(sb.hc + ' ' + sb.bc)); ok(`${name} · 가로 넘침 없음`, sb.sw <= sb.cw, sb.sw + '>' + sb.cw); }
      await a.ctx.close(); await b.ctx.close();
    }
  }
  { EVENT_RES = PAST[0][1]; const b = await open('/lucky.html', 390, '2026-12-13'); const s = await snap(b.pg);
    ok('타이벡 응모 중 = upday·winter 켜짐 · 주소창 색 #B3121D · 간판 「타이벡」', /upday/.test(s.hc) && /winter/.test(s.hc) && s.tc === '#B3121D' && await b.pg.locator('#evSign .tag').innerText() === '타이벡', [s.hc, s.tc]);
    ok('타이벡 [행사 상품 보러 가기] 주소 그대로', await b.pg.locator('#storeBtn').getAttribute('href') === 'https://brand.naver.com/jejuakkome/products/6400134206');
    await b.ctx.close(); }

  /* ② ③ 노지귤 묶음 */
  console.log('② 노지귤 Up 데이 묶음(품목 글 비움)');
  const NOJI = (o) => EV(Object.assign({ start: '2026-12-15', end: '2026-12-18', announce: '2026-12-18' }, o));
  for (const [w, touch, label] of [[1280, false, 'PC 1280'], [820, true, '펼친 폭 820'], [690, true, '펼친 폭 690'], [390, true, '폰 390'], [344, true, '접은 폭 344']]) {
    EVENT_RES = NOJI();
    const { ctx, pg } = await open('/plain.html', w, '2026-12-16', touch); const s = await snap(pg);
    ok(`${label} · html·body = winter upday noji`, ['winter', 'upday', 'noji'].every(c => s.hc.split(' ').includes(c) && s.bc.split(' ').includes(c)), [s.hc, s.bc]);
    ok(`${label} · 주소창 색 #0B0F19 · 바탕 눈 밤 남빛`, s.tc === '#0B0F19' && rgbHex(s.bg) === '#0B0F19', [s.tc, s.bg]);
    ok(`${label} · 간판 「노지귤 / Up 데이」 보임`, await pg.locator('#evSign').isVisible() && await pg.locator('#evSign .tag').innerText() === '노지귤' && await pg.locator('#evSign .tx').innerText() === 'Up 데이');
    ok(`${label} · 기간 알약 「12.14 (월) ~ 12.18 (금)」`, /12\.14 \(월\) ~ 12\.18 \(금\)/.test(await pg.locator('#evWhen').innerText()));
    ok(`${label} · 추첨 카드 보임(한 박스 더 · 50분 · 자동 응모 · 다른 주소)`, await pg.locator('#promo .bcard.star').isVisible() && /한 박스 더!/.test(await pg.locator('#promo .star').innerText()) && /50분/.test(await pg.locator('#promo .star .bsub').innerText()) && /다른 주소로도/.test(await pg.locator('#promo .star .bgift').innerText()));
    ok(`${label} · 품목 글 비움 = 「행사 상품」 줄 없음`, await pg.locator('#promo .bitem').count() === 0);
    ok(`${label} · 아래 알약 「12/15 발송분부터 응모 · 발표 12/18(금) · 12/20(일) 발송」`, (await pg.locator('#promo .fpill').innerText()).trim() === '12/15 발송분부터 응모 · 발표 12/18(금) · 12/20(일) 발송');
    ok(`${label} · 가로 넘침 없음`, s.sw <= s.cw, s.sw + '>' + s.cw);
    const fit = await pg.evaluate(() => [...document.querySelectorAll('#promo .star p, #promo .fpill, #evSign, #evWhen')].filter(el => el.scrollWidth > el.clientWidth + 1 || el.getBoundingClientRect().right > document.documentElement.clientWidth + 0.5).map(el => el.className || el.id));
    ok(`${label} · 카드·간판·알약 글 안 잘림`, fit.length === 0, fit);
    const img = await pg.evaluate(() => { const i = document.querySelector('#promo .wak'); i.scrollIntoView(); return new Promise(r => setTimeout(() => r({ nw: i.naturalWidth, vis: i.getBoundingClientRect().width > 40 }), 400)); });
    ok(`${label} · 아꼼이 그림 실제로 그려짐`, img.nw > 0 && img.vis, img);
    const col = await pg.evaluate(() => ({ h1: getComputedStyle(document.querySelector('.evh h1')).color, top: getComputedStyle(document.querySelector('.top')).backgroundColor, foot: getComputedStyle(document.querySelector('.foot')).color, fp: getComputedStyle(document.querySelector('.fpill')).color, fpb: getComputedStyle(document.querySelector('.fpill')).backgroundColor, gift: getComputedStyle(document.querySelector('.bgift')).color, giftb: getComputedStyle(document.querySelector('.bgift')).backgroundColor, sign: getComputedStyle(document.querySelector('.sign')).borderTopColor }));
    if (w === 390 || w === 1280) {
      ok(`${label} · 제목 글 대비 ≥ 4.5(크림 ↔ 머리 판)`, ratio(rgbHex(col.h1), rgbHex(col.top)) >= 4.5, ratio(rgbHex(col.h1), rgbHex(col.top)).toFixed(2));
      ok(`${label} · 맨 아래 글 대비 ≥ 4.5`, ratio(rgbHex(col.foot), '#0B0F19') >= 4.5, ratio(rgbHex(col.foot), '#0B0F19').toFixed(2));
      ok(`${label} · 알약·선물 줄 글 대비 ≥ 4.5`, ratio(rgbHex(col.fp), rgbHex(col.fpb)) >= 4.5 && ratio(rgbHex(col.gift), rgbHex(col.giftb)) >= 4.5, [ratio(rgbHex(col.fp), rgbHex(col.fpb)).toFixed(2), ratio(rgbHex(col.gift), rgbHex(col.giftb)).toFixed(2)]);
      ok(`${label} · 간판 = 틀 없는 글(바탕·테두리 없음)`, await pg.evaluate(() => { const c = getComputedStyle(document.querySelector('.sign')); return c.backgroundImage === 'none' && c.borderTopWidth === '0px'; }));
    }
    ok(`${label} · 안내 줄 = 12/20(일) 발송 · 응모 1번 · 다른 주소`, await pg.locator('#guideList li').evaluateAll(l => l.map(x => x.textContent)).then(t => t.some(x => /12\/20\(일\)에 보내드려요/.test(x)) && t.some(x => /주문 1건마다 응모 1번/.test(x)) && t.some(x => /다른 주소로도/.test(x))));
    ok(`${label} · 기간 줄 = 12/14(월) ~ 12/18(금) 오전 8시 주문까지`, /12\/14\(월\) ~ 12\/18\(금\) 오전 8시 주문까지 · 12\/15 발송분부터 응모 · 12\/18 당첨 발표/.test(await pg.locator('#evPeriod').textContent()));
    ok(`${label} · [행사 상품 보러 가기] = 주소 비움 → 스토어 첫 화면`, await pg.locator('#storeBtn').getAttribute('href') === 'https://brand.naver.com/jejuakkome' && /행사 상품 보러 가기/.test(await pg.locator('#storeBtn').innerText()));
    if (w === 390) {   /* 기간 밖 주문 조회 글(실제 칸에 치고 누름) */
      await pg.locator('#q').fill('시험'); await pg.locator('#q').press('Enter'); await pg.waitForTimeout(500);
      ok('폰 390 · 기간 밖 조회 글 = 「12/15 발송분부터 12/18 오전 8시 주문까지」', /12\/15 발송분부터 12\/18 오전 8시 주문까지/.test(await pg.locator('#result').innerText()), (await pg.locator('#result').innerText()).slice(0, 200));
    }
    await ctx.close();
  }
  console.log('③ 노지귤 발표 뒤·닫힘·판 끝난 뒤');
  for (const w of [1280, 390]) {
    EVENT_RES = NOJI({ published: true, state: 'published', page_until: '2026-12-24' }); WIN_RES = WINNERS(50); WIN_RES.announce = '2026-12-18';
    const { ctx, pg } = await open('/plain.html', w, '2026-12-19', w === 390); const s = await snap(pg);
    ok(`${w} · 발표 뒤 = 귤빛 틀 유지 · 「아꼼이네 노지귤 Up 데이 당첨자 발표」 · 간판 접힘`, /noji/.test(s.hc) && await pg.locator('#evEyebrow').innerText() === '아꼼이네 노지귤 Up 데이 당첨자 발표' && !(await pg.locator('#evSign').isVisible()));
    ok(`${w} · 발표 뒤 명단 50줄 · 감사 카드 「12/20(일)」「다른 주소로도」`, await pg.locator('#pubList .w').count() === 50 && /12\/20\(일\)에 보내드려요/.test(await pg.locator('.pthx').innerText()) && /다른 주소로도/.test(await pg.locator('.pthx').innerText()));
    ok(`${w} · 발표 뒤 가로 넘침 없음`, s.sw <= s.cw, s.sw + '>' + s.cw);
    await ctx.close();
  }
  { EVENT_RES = NOJI({ published: true, state: 'down' }); const { ctx, pg } = await open('/plain.html', 390, '2026-12-19', true); const s = await snap(pg);
    ok('닫힘(down) = 귤빛·빨강·겨울 틀 모두 꺼짐', !/noji|upday|winter/.test(s.hc + s.bc) && s.tc === '#FFE9D2', [s.hc, s.tc]); await ctx.close(); }
  { EVENT_RES = NOJI(); const { ctx, pg } = await open('/plain.html', 390, '2026-12-22', true); const s = await snap(pg);
    ok('판 끝난 뒤(12/22 · 발표 안 함) = 종전 꼴 + 「발송분 응모」 글', !/noji|upday|winter/.test(s.hc + s.bc) && /발송분 응모/.test(await pg.locator('#evWhen').innerText()), [s.hc, await pg.locator('#evWhen').innerText()]); await ctx.close(); }
  { EVENT_RES = NOJI({ state: 'preparing' }); const { ctx, pg } = await open('/plain.html', 390, '2026-12-13', true);
    ok('준비 중(preparing) = 준비 장 한 장(혜택 판 안 보임)', await pg.locator('#stCard').isVisible() && !(await pg.locator('#promo').isVisible())); await ctx.close(); }

  console.log('⑤ 등수 회차(경품 3줄 · 시험 이름)');
  const P3 = [{ name: '시험 일등 묶음 가나다 5kg + 라마바 5kg + 사아자 3kg', count: 2, desc: '', note: '', image: null }, { name: '시험 이등 묶음 가나다 3kg + 라마바 3kg + 사아자 5kg', count: 3, desc: '시험 설명 한 줄', note: '', image: null }, { name: '시험 삼등 한 박스 더', count: 50, desc: '', note: '', image: null }];
  const WIN3 = () => { let k = 0; const mk = n => Array.from({ length: n }, () => ({ name: '시*' + (k % 10), phone: '010-****-' + String(1000 + k++) })); return { published: true, announce: '2026-12-18', total: 55, groups: P3.map((p, i) => ({ rank: i + 1, prize: p.name, count: p.count, winners: mk(p.count) })) }; };
  for (const [w, touch, label] of [[1280, false, 'PC 1280'], [820, true, '펼친 폭 820'], [390, true, '폰 390'], [344, true, '접은 폭 344']]) {
    EVENT_RES = NOJI({ prizes: P3 });
    const { ctx, pg } = await open('/plain.html', w, '2026-12-16', touch); const s = await snap(pg);
    const li = await pg.locator('#promo .ranks .rlist li').evaluateAll(l => l.map(x => ({ rk: x.querySelector('.rk').textContent, b: x.querySelector('b').textContent, sm: (x.querySelector('small') || {}).textContent || '', em: x.querySelector('em').textContent })));
    ok(`${label} · 등수 카드 3줄 = 1등·2등·3등 + 설정의 경품 이름·인원`, li.length === 3 && li.map(x => x.rk).join() === '1등,2등,3등' && li.every((x, i) => x.b === P3[i].name && x.em === P3[i].count + '명') && li[1].sm === '시험 설명 한 줄' && li[0].sm === '', li);
    ok(`${label} · 등수 꼴 = 「50분을 추첨해 한 박스 더」 한 줄 없음 · 큰 글·자동 응모·다른 주소 줄은 그대로`, await pg.locator('#promo .star .bsub').count() === 0 && /한 박스 더!/.test(await pg.locator('#promo .star .bnum').innerText()) && await pg.locator('#promo .star .bok').isVisible() && await pg.locator('#promo .star .bgift').isVisible());
    ok(`${label} · 등수 카드 머리 딱지 보임 · 가로 넘침 없음`, await pg.locator('#promo .ranks .blab').isVisible() && s.sw <= s.cw, [s.sw, s.cw]);
    const cut = await pg.evaluate(() => [...document.querySelectorAll('#promo .ranks li, #promo .ranks li b, #promo .ranks li em, #promo .ranks .blab, #prizes .prize')].filter(el => el.scrollWidth > el.clientWidth + 1 || el.getBoundingClientRect().right > document.documentElement.clientWidth + 0.5 || el.getBoundingClientRect().left < -0.5).map(el => el.tagName + '.' + el.className));
    ok(`${label} · 긴 경품 이름이 안 잘리고 줄바꿈`, cut.length === 0, cut);
    const pz = await pg.evaluate(() => ({ n: document.querySelectorAll('#prizes .prize').length, img: document.querySelectorAll('#prizes .pimg img').length, rk: [...document.querySelectorAll('#prizes .rank')].map(x => x.textContent.replace(/[^0-9등]/g, '')), cnt: [...document.querySelectorAll('#prizes .cnt')].map(x => x.textContent) }));
    ok(`${label} · 아래 경품 안내 = 3줄 · 등수·인원 · 그림 없음(옛 기본 그림 안 뜸)`, pz.n === 3 && pz.img === 0 && pz.rk.join() === '1등,2등,3등' && pz.cnt.join() === '2명,3명,50명', pz);
    ok(`${label} · 접수 줄 「총 55분 추첨」`, /총\s*55분\s*추첨/.test(await pg.locator('#evInfo').innerText()));
    await ctx.close();
  }
  { EVENT_RES = NOJI({ prizes: P3.map((p, i) => Object.assign({}, p, { image: i === 0 ? 'img/ev_coupon_2000.webp' : null })) }); const { ctx, pg } = await open('/plain.html', 390, '2026-12-16', true);
    const im = await pg.evaluate(() => [...document.querySelectorAll('#prizes .prize')].map(p => { const i = p.querySelector('.pimg img'); return i ? i.getAttribute('src') : null; }));
    ok('경품 그림을 넣은 줄만 그림이 뜸(1등 = 넣은 그림 · 2·3등 = 없음)', im[0] === 'img/ev_coupon_2000.webp' && im[1] === null && im[2] === null, im); await ctx.close(); }
  { EVENT_RES = EV({ start: '2026-12-08', end: '2026-12-11', announce: '2026-12-11', prizes: P3 }); const { ctx, pg } = await open('/plain.html', 390, '2026-12-13', true);
    const im = await pg.evaluate(() => [...document.querySelectorAll('#prizes .pimg img')].map(i => i.getAttribute('src')));
    ok('다른 회차(타이벡 날짜)에 경품 3줄 = 종전 기본 그림 3장 그대로 · 등수 카드 없음', im.join() === 'img/lucky_box1.webp,img/lucky_box2.webp,img/lucky_box3.webp' && await pg.locator('#promo .ranks').count() === 0, im); await ctx.close(); }
  for (const [w, touch, label] of [[1280, false, 'PC 1280'], [820, true, '펼친 폭 820'], [390, true, '폰 390'], [344, true, '접은 폭 344']]) {
    EVENT_RES = NOJI({ prizes: P3, published: true, state: 'published', page_until: '2026-12-24' }); WIN_RES = WIN3();
    const { ctx, pg } = await open('/plain.html', w, '2026-12-19', touch); const s = await snap(pg);
    const gh = await pg.locator('#pubList .gh').evaluateAll(l => l.map(x => ({ rk: x.querySelector('.rank').textContent.replace(/[^0-9등]/g, ''), n: x.querySelector('.n').textContent, c: x.querySelector('.cnt').textContent, full: getComputedStyle(x).gridColumnStart + '/' + getComputedStyle(x).gridColumnEnd })));
    ok(`${label} · 발표 명단 = 등수 머리 3개(1등·2등·3등 + 경품 이름 + 인원) · 한 줄 통째`, gh.length === 3 && gh.map(x => x.rk).join() === '1등,2등,3등' && gh.every((x, i) => x.n === P3[i].name && x.c === P3[i].count + '명' && x.full === '1/-1'), gh);
    const order = await pg.evaluate(() => [...document.querySelectorAll('#pubList > *')].map(x => x.classList.contains('gh') ? 'H' : 'w').join(''));
    ok(`${label} · 순서 = 머리·2명·머리·3명·머리·50명`, order === 'H' + 'w'.repeat(2) + 'H' + 'w'.repeat(3) + 'H' + 'w'.repeat(50), order.slice(0, 20));
    const vis = () => pg.evaluate(() => ({ w: [...document.querySelectorAll('#pubList .w')].filter(x => x.offsetParent).length, h: [...document.querySelectorAll('#pubList .gh')].filter(x => x.offsetParent).length }));
    const v0 = await vis();
    ok(`${label} · 접힌 꼴 = 머리 3개 다 보임 · 이름은 앞쪽만(${v0.w}명) · [명단 전체 보기 (55명)]`, v0.h === 3 && v0.w >= 6 && v0.w < 55 && /명단 전체 보기 \(55명\)/.test(await pg.locator('#pubMore').innerText()), v0);
    if (touch) await pg.locator('#pubMore').tap(); else await pg.locator('#pubMore').click();
    const v1 = await vis();
    ok(`${label} · 펼치면 55명 전부 · 가로 넘침 없음`, v1.w === 55 && v1.h === 3 && (await snap(pg)).sw <= s.cw, v1);
    const cut = await pg.evaluate(() => [...document.querySelectorAll('#pubList .gh, #pubList .gh .n')].filter(el => el.getBoundingClientRect().right > document.documentElement.clientWidth + 0.5).map(el => el.className));
    ok(`${label} · 등수 머리의 긴 경품 이름 안 넘침`, cut.length === 0, cut);
    if (w === 390) {
      LOOK = { inRange: true, status: 'win', prize: P3[0].name };
      await pg.locator('#q').fill('시험'); await pg.locator('#q').press('Enter'); await pg.waitForTimeout(500);
      const t = await pg.locator('#result').innerText();
      ok('폰 390 · 당첨 조회 = 「축하합니다」 + 그 사람의 경품 이름(1등 묶음)', /축하합니다/.test(t) && t.includes(P3[0].name), t.slice(0, 200));
      LOOK = { inRange: false, status: 'outside', prize: null };
    }
    await ctx.close();
  }
  WIN_RES = WINNERS(50);
  { EVENT_RES = NOJI({ published: true, state: 'published', page_until: '2026-12-24' }); const { ctx, pg } = await open('/plain.html', 390, '2026-12-19', true);
    ok('경품 1종 발표 = 등수 머리 없음(종전 한 목록 50줄)', await pg.locator('#pubList .gh').count() === 0 && await pg.locator('#pubList .w').count() === 50); await ctx.close(); }
  { EVENT_RES = NOJI({ prizes: P3 }); const { ctx, pg } = await open('/fill.html', 390, '2026-12-16', true); const s = await snap(pg);
    const st = await pg.locator('#promo .star').innerText();
    ok('채운 판 + 등수 = 머리 한 줄·등수 아래 한 줄·행사 상품 줄·쿠폰 줄 모두 뜸 · 넘침 없음', await pg.locator('#evEyebrow').innerText() === '시험 머리 한 줄' && /시험 등수 아래 한 줄/.test(st) && /시험 품목 가정용 5kg/.test(st) && /시험 쿠폰 줄 글/.test(st) && s.sw <= s.cw, st.slice(0, 200)); await ctx.close(); }
  { EVENT_RES = NOJI(); const { ctx, pg } = await open('/plain.html', 390, '2026-12-16', true);
    ok('칸 비움 + 경품 1종 = 쿠폰 줄·등수 카드 없음 · 머리 「아꼼이네가 준비한」', await pg.locator('#promo .bitem').count() === 0 && await pg.locator('#promo .ranks').count() === 0 && await pg.locator('#evEyebrow').innerText() === '아꼼이네가 준비한'); await ctx.close(); }

  console.log('④ 품목 글을 채웠을 때(UP3 한 줄 · 시험 글)');
  for (const [w, label] of [[1280, 'PC 1280'], [820, '펼친 폭 820'], [390, '폰 390'], [344, '접은 폭 344']]) {
    EVENT_RES = NOJI();
    const { ctx, pg } = await open('/fill.html', w, '2026-12-16', w < 1000); const s = await snap(pg);
    const t = await pg.locator('#promo .bitem').first().innerText().catch(() => '');   /* 첫 줄 = 행사 상품 · 둘째 줄 = 쿠폰 */
    ok(`${label} · 쿠폰 줄이 따로 한 줄로 보임`, await pg.locator('#promo .bitem').count() === 2 && (await pg.locator('#promo .bitem').nth(1).innerText()).trim() === '시험 쿠폰 줄 글');
    ok(`${label} · 「행사 상품 시험 품목 가정용 5kg 시험 중량 글」 줄 보임`, /행사 상품/.test(t) && /시험 품목 가정용 5kg/.test(t) && /시험 중량 글/.test(t), t);
    ok(`${label} · [행사 상품 보러 가기] = 넣은 주소`, await pg.locator('#storeBtn').getAttribute('href') === 'https://brand.naver.com/jejuakkome/products/1');
    const fit = await pg.evaluate(() => [...document.querySelectorAll('#promo .star p')].filter(el => el.scrollWidth > el.clientWidth + 1).map(el => el.className));
    ok(`${label} · 가로 넘침·잘림 없음`, s.sw <= s.cw && fit.length === 0, [s.sw, s.cw, fit]);
    await ctx.close();
  }
  /* ⑥ 밤 판(디스크 본 · 글 칸 = 후보 글) */
  console.log('⑥ 밤 판 · 혜택 세 줄(디스크 본)');
  const AUD = () => {
    const P = c => { const m = String(c).match(/[\d.]+/g) || []; return { r: +m[0], g: +m[1], b: +m[2], a: m.length > 3 ? +m[3] : 1 }; };
    const lin = v => { v /= 255; return v <= .03928 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4); }, L = c => .2126 * lin(c.r) + .7152 * lin(c.g) + .0722 * lin(c.b);
    const over = (t, b) => ({ r: t.r * t.a + b.r * (1 - t.a), g: t.g * t.a + b.g * (1 - t.a), b: t.b * t.a + b.b * (1 - t.a), a: 1 });
    const bgOf = el => { const ls = []; for (let e = el; e; e = e.parentElement) { const c = P(getComputedStyle(e).backgroundColor); if (c.a > 0) { ls.push(c); if (c.a >= 1) break; } } let base = P(getComputedStyle(document.documentElement).backgroundColor); if (!(base.a > 0)) base = { r: 255, g: 255, b: 255, a: 1 }; for (let i = ls.length - 1; i >= 0; i--) base = over(ls[i], base); return base; };
    const bad = []; let n = 0;
    document.querySelectorAll('#evTop .evh *, #promo .njb *, #promo .fpill, .foot').forEach(el => { if (!el.offsetParent || el.closest('.sr')) return; const own = [...el.childNodes].some(x => x.nodeType === 3 && x.textContent.trim()); if (!own) return; n++;
      const bg = bgOf(el), fg = over(P(getComputedStyle(el).color), bg), a = L(fg), b = L(bg), r = (Math.max(a, b) + .05) / (Math.min(a, b) + .05); if (r < 4.5) bad.push((el.className || el.tagName) + ' ' + r.toFixed(2)); });
    const eb = document.querySelector('#evEyebrow'), bs = getComputedStyle(eb, '::before'); let badge = null;
    if (bs.content && bs.content !== 'none') { const bg = P(bs.backgroundColor), fg = P(bs.color), a = L(fg), b = L(bg); badge = { text: bs.content.replace(/"/g, ''), bg: bs.backgroundColor, r: (Math.max(a, b) + .05) / (Math.min(a, b) + .05) }; }
    return { n, bad, badge };
  };
  for (const [w, touch, label] of [[1280, false, 'PC 1280'], [820, true, '펼친 폭 820'], [690, true, '펼친 폭 690'], [390, true, '폰 390'], [344, true, '접은 폭 344']]) {
    EVENT_RES = NOJI({ prizes: [{ name: '시험 경품 한 박스 더', count: 100, desc: '', note: '', image: null }] });
    const { ctx, pg } = await open('/text.html', w, '2026-12-16', touch); const s = await snap(pg);
    ok(`${label} · 밤 판 = winter upday noji · 주소창·바탕 #0B0F19`, ['winter', 'upday', 'noji'].every(c => s.bc.split(' ').includes(c)) && s.tc === '#0B0F19' && rgbHex(s.bg) === '#0B0F19', [s.bc, s.tc, s.bg]);
    const hd = await pg.evaluate(() => ({ h1: document.querySelector('#evTitleV').innerText.replace(/\s+/g, ' ').trim(), em: (document.querySelector('#evTitleV em') || {}).textContent || '', emc: getComputedStyle(document.querySelector('#evTitleV em') || document.body).color, eb: document.querySelector('#evEyebrow').textContent, sign: document.querySelector('#evSign').innerText.replace(/\s+/g, ' ').trim(), when: document.querySelector('#evWhen').innerText.replace(/\s+/g, ' ').trim(), ta: getComputedStyle(document.querySelector('.evh')).textAlign }));
    ok(`${label} · 머리 = 「아직 한 발… 아니, 3발!」(3발! = 귤색) · 「2026 아꼼이네 마지막 행사」 · 「노지귤 Up 데이」 · 기간 줄 · 왼쪽 맞춤`, hd.h1 === '아직 한 발… 아니, 3발!' && hd.em === '3발!' && rgbHex(hd.emc) === '#FF8A18' && hd.eb === '2026 아꼼이네 마지막 행사' && hd.sign === '노지귤 Up 데이' && /12\.14 \(월\) ~ 12\.18 \(금\)/.test(hd.when) && (hd.ta === 'left' || hd.ta === 'start'), hd);
    const rows = await pg.locator('#promo .njl li').evaluateAll(l => l.map(x => ({ no: x.querySelector('.no').textContent, k: (x.querySelector('.tx small') || {}).textContent || '', t: x.querySelector('.tx b').textContent, v: x.querySelector('.v strong').textContent, sub: (x.querySelector('.v small') || {}).textContent || '', vs: getComputedStyle(x.querySelector('.v strong')).fontSize, ts: getComputedStyle(x.querySelector('.tx b')).fontSize, noc: getComputedStyle(x.querySelector('.no')).color, vc: getComputedStyle(x.querySelector('.v strong')).color })));
    ok(`${label} · 혜택 세 줄(1발·2발·3발) · 순서(대표 확정) = 4kg · 추첨 100명(win 칸) · 쿠폰 2,000원`, rows.length === 3 && rows.map(r => r.no).join() === '1발,2발,3발' && rows.map(r => r.v).join('|') === '4kg|100명|2,000원' && rows.map(r => r.sub).join('|') === '3kg 값 그대로|12.18 발표|할인' && rows.map(r => r.t).join('|') === '3kg 값에|주문하신 상품과 같은 상품 한 박스 더|할인 쿠폰' && rows.map(r => r.k).join('|') === '노지귤 로얄과|전 상품 구매자 중 추첨|전 상품', rows.map(r => [r.no, r.k, r.t, r.v]));
    ok(`${label} · 세 줄이 같은 무게(글·값 크기 같음) · 번호 금빛 · 값 귤색`, new Set(rows.map(r => r.vs)).size === 1 && new Set(rows.map(r => r.ts)).size === 1 && rows.every(r => rgbHex(r.noc) === '#D6B26A' && rgbHex(r.vc) === '#FF8A18'), rows.map(r => [r.vs, r.ts, r.noc, r.vc]));
    ok(`${label} · 옛 추첨 카드(.star)·등수 카드 없음 · 「주문하면 자동 응모」·「다른 주소로도」·아래 날짜 줄 보임`, await pg.locator('#promo .star').count() === 0 && await pg.locator('#promo .ranks').count() === 0 && /주문하면 자동 응모/.test(await pg.locator('#promo .ok').innerText()) && /다른 주소로도/.test(await pg.locator('#promo .ok').innerText()) && (await pg.locator('#promo .fpill').innerText()).trim() === '12/15 발송분부터 응모 · 발표 12/18(금) · 12/20(일) 발송');
    const a = await pg.evaluate(AUD);
    ok(`${label} · 머리·혜택 판 글 대비 4.5 미달 0(글 ${a.n}개)`, a.n >= 12 && a.bad.length === 0, a.bad);
    ok(`${label} · 빨강 = 머리 딱지 한 곳(「LAST」 · 흰 글 대비 ≥ 4.5)`, !!a.badge && a.badge.text === 'LAST' && a.badge.r >= 4.5 && await pg.evaluate(() => [...document.querySelectorAll('#evTop *')].filter(el => /rgb\(2[0-9]{2}, ?[0-5]?[0-9], ?[0-6]?[0-9]\)/.test(getComputedStyle(el).backgroundColor + getComputedStyle(el).color)).length) === 0, a.badge);
    const fit = await pg.evaluate(() => { const cw = document.documentElement.clientWidth; return [...document.querySelectorAll('#evTop .evh > *:not(.sr), #promo .njl li, #promo .njl li *, #promo .ok, #promo .fpill')].filter(el => el.offsetParent && (el.getBoundingClientRect().right > cw + .5 || el.getBoundingClientRect().left < -.5 || el.scrollWidth > el.clientWidth + 1)).map(el => el.className || el.tagName); });
    ok(`${label} · 가로 넘침 0 · 글 잘림 0`, s.sw <= s.cw && fit.length === 0, [s.sw, s.cw, fit]);
    const ov = await pg.evaluate(() => { const li = [...document.querySelectorAll('#promo .njl li')]; return li.filter(x => { const t = x.querySelector('.tx').getBoundingClientRect(), v = x.querySelector('.v').getBoundingClientRect(), n = x.querySelector('.no').getBoundingClientRect(); return t.right > v.left + .5 || n.right > t.left + .5; }).length; });
    ok(`${label} · 줄 안에서 번호·글·값이 안 겹침`, ov === 0, ov);
    const h1r = await pg.evaluate(() => { const h = document.querySelector('#evTitleV'), e = document.querySelector('.evh').getBoundingClientRect(), r = h.getBoundingClientRect(); const lh = parseFloat(getComputedStyle(h).lineHeight); return { lines: Math.round(r.height / lh), right: r.right, evRight: e.right, w: e.width }; });
    ok(`${label} · 큰 제목 2줄 · 오른쪽 그림 자리(머리 폭의 35% 이상)를 안 침범`, h1r.lines === 2 && (h1r.evRight - h1r.right) >= h1r.w * 0.35, h1r);
    const pz = await pg.evaluate(() => ({ n: document.querySelectorAll('#prizes .prize').length, img: document.querySelectorAll('#prizes .pimg img').length, info: document.querySelector('#evInfo').innerText }));
    ok(`${label} · 아래 경품 안내 1줄 · 그림 없음 · 「총 100명 추첨」(이 회차만 「명」)`, pz.n === 1 && pz.img === 0 && /총\s*100명\s*추첨/.test(pz.info) && !/100분/.test(pz.info), pz);
    await ctx.close();
  }
  { EVENT_RES = NOJI(); const { ctx, pg } = await open('/night.html', 390, '2026-12-16', true); const s = await snap(pg); const a = await pg.evaluate(AUD);
    ok('밝은 값으로 바꾸면(변수 한 값 #18223C) = 주소창·바탕이 따라 바뀜 · 글 대비 미달 0', s.tc === '#18223C' && rgbHex(s.bg) === '#18223C' && a.bad.length === 0 && a.badge.r >= 4.5, [s.tc, s.bg, a.bad]); await ctx.close(); }
  { EVENT_RES = NOJI({ published: true, state: 'published', page_until: '2026-12-24' }); WIN_RES = WINNERS(50);
    for (const w of [1280, 390, 344]) { const { ctx, pg } = await open('/text.html', w, '2026-12-19', w < 1000); const s = await snap(pg);
      const d = await pg.evaluate(() => ({ h1: document.querySelector('#evTitleV').textContent, em: !!document.querySelector('#evTitleV em'), badge: document.querySelector('#evEyebrow').hasAttribute('data-badge'), ta: getComputedStyle(document.querySelector('.evh')).textAlign, bgi: getComputedStyle(document.querySelector('.evh')).backgroundImage, fs: parseFloat(getComputedStyle(document.querySelector('#evTitleV')).fontSize), njb: document.querySelectorAll('#promo .njb').length, lab: document.querySelector('#promo .pubc .blab').textContent, w: document.querySelectorAll('#pubList .w').length }));
      const a = await pg.evaluate(AUD);
      ok(`발표 뒤 ${w} · 감사 머리(가운데 · 딱지·그림·큰 제목 없음) · 명단 50줄 · 혜택 줄 없음 · 넘침 0 · 대비 미달 0`, d.h1 === '참여해 주셔서 감사합니다' && !d.em && !d.badge && d.ta === 'center' && d.bgi === 'none' && d.fs <= 30 && d.njb === 0 && d.w === 50 && d.lab === '당첨자 발표 · 총 50명' && s.sw <= s.cw && a.bad.length === 0 && s.tc === '#0B0F19', [d, a.bad]);
      await ctx.close(); } }
  { EVENT_RES = NOJI({ prizes: P3 }); const { ctx, pg } = await open('/text.html', 390, '2026-12-16', true); const s = await snap(pg);
    ok('밤 판 + 경품 3줄(등수) = 혜택 세 줄 아래에 등수 카드 3줄 · 넘침 0', await pg.locator('#promo .njl li').count() === 3 && await pg.locator('#promo .ranks .rlist li').count() === 3 && s.sw <= s.cw); await ctx.close(); }
  { EVENT_RES = NOJI(); const { ctx, pg } = await open('/text.html', 390, '2026-12-22', true); const s = await snap(pg);
    ok('판 끝난 뒤(12/22) = 밤 판 꺼짐 · 제목에 태그 글 안 남음 · 딱지 없음', !/noji|upday|winter/.test(s.hc + s.bc) && !/[<>]/.test(await pg.locator('#evTitleV').innerText()) && await pg.locator('#evTitleV em').count() === 0 && !(await pg.locator('#evEyebrow').getAttribute('data-badge'))); await ctx.close(); }

  { const eb = await (async () => { EVENT_RES = NOJI(); const { ctx, pg } = await open('/text.html', 390, '2026-12-16', true); const v = await pg.evaluate(() => [parseFloat(getComputedStyle(document.querySelector('#evEyebrow')).fontSize), parseFloat(getComputedStyle(document.querySelector('#evSign .tx')).fontSize)]); await ctx.close(); return v; })();
    ok('「2026 마지막 행사」 글 크기 20px 이상(폰 390)', eb[0] >= 20, eb); }
  for (const w of [1280, 390, 344]) { EVENT_RES = NOJI(); const { ctx, pg } = await open('/hero.html', w, '2026-12-16', w < 1000); const s = await snap(pg);
    const d = await pg.evaluate(() => { const i = document.querySelector('#njHero'), r = i && i.getBoundingClientRect(), h = document.querySelector('#evTitleV').getBoundingClientRect(); return { img: !!i, nw: i ? i.naturalWidth : 0, w: r ? r.width : 0, alt: i ? i.alt : '', h1w: h.width, when: document.querySelector('#evWhen').offsetParent !== null, cls: document.body.classList.contains('njimg'), first: document.querySelector('.evh').firstElementChild.id }; });
    ok(`간판 그림을 채우면 ${w} · 그림 한 장이 머리 맨 위에 뜸 · 글 간판은 화면에서 숨김(읽기 도구용으로 남음) · 기간 줄·혜택 세 줄 그대로 · 넘침 0`, d.img && d.nw > 0 && d.w > 200 && d.alt.length > 5 && d.h1w <= 2 && d.when && d.cls && d.first === 'njHero' && await pg.locator('#promo .njl li').count() === 3 && s.sw <= s.cw, d);
    await ctx.close(); }
  { EVENT_RES = NOJI(); const before = errs.length; const { ctx, pg } = await open('/herobad.html', 390, '2026-12-16', true); await pg.waitForTimeout(300);
    const d = await pg.evaluate(() => ({ img: !!document.querySelector('#njHero'), cls: document.body.classList.contains('njimg'), h1: document.querySelector('#evTitleV').getBoundingClientRect().width }));
    errs.splice(before);   /* 없는 그림 404 콘솔 줄은 이 시험의 의도 */
    ok('간판 그림이 안 뜨면 = 글 간판으로 돌아감', !d.img && !d.cls && d.h1 > 100, d); await ctx.close(); }
  { EVENT_RES = NOJI({ published: true, state: 'published', page_until: '2026-12-24' }); const { ctx, pg } = await open('/hero.html', 390, '2026-12-19', true);
    ok('간판 그림 + 발표 뒤 = 그림 없음 · 감사 머리 글 보임', await pg.locator('#njHero').count() === 0 && await pg.locator('#evTitleV').isVisible()); await ctx.close(); }
  { EVENT_RES = EV({ start: '2026-12-08', end: '2026-12-11', announce: '2026-12-11' }); const { ctx, pg } = await open('/text.html', 390, '2026-12-13', true);
    ok('타이벡 회차 인원 글 = 「분」 그대로(「총 50분 추첨 · 현재 접수 n분」)', /총\s*50분\s*추첨/.test(await pg.locator('#evInfo').innerText()) && /현재 접수 \d+분/.test(await pg.locator('#evInfo').innerText())); await ctx.close(); }

  for (const w of [1280, 820, 390, 344]) { EVENT_RES = NOJI(); const { ctx, pg } = await open('/text.html', w, '2026-12-16', w < 1000); const s = await snap(pg);
    const d = await pg.evaluate(() => { const p = document.querySelector('#promo .punch'), r = p.getBoundingClientRect(), cs = getComputedStyle(p), ok = document.querySelector('#promo .ok').getBoundingClientRect(), last = document.querySelector('#promo .njl li:last-child').getBoundingClientRect(), b = document.querySelector('#promo .njl .tx b'); const h1 = document.querySelector('#evTitleV'), rg = document.createRange(); rg.selectNodeContents(h1.firstChild); const l1 = rg.getBoundingClientRect(), ev = document.querySelector('.evh').getBoundingClientRect();
      return { t: p.innerText.replace(/\s+/g, ' ').trim(), em: p.querySelector('em').textContent, emc: getComputedStyle(p.querySelector('em')).color, fs: parseFloat(cs.fontSize), bfs: parseFloat(getComputedStyle(b).fontSize), right: r.right, cw: document.documentElement.clientWidth, after: r.top >= last.bottom - 1, before: r.bottom <= ok.top + 1, lines: Math.round(r.height / parseFloat(cs.lineHeight)), l1: document.querySelector('#evTitleV').firstChild.textContent, l1right: l1.right, l1h: l1.height, h1lh: parseFloat(getComputedStyle(h1).lineHeight), artLeft: ev.right - ev.width * 0.35 }; });
    ok(`${w} · 큰 한 줄 「올해 마지막, 세 발 다 쏩니다」(「세 발 다」 귤색) = 혜택 세 줄과 응모 안내 사이 · 줄 글보다 큼(${d.fs}px) · 2줄 안 · 넘침 0`, d.t === '올해 마지막, 세 발 다 쏩니다' && d.em === '세 발 다' && rgbHex(d.emc) === '#FF8A18' && d.fs >= 23 && d.fs > d.bfs * 1.3 && d.after && d.before && d.lines <= 2 && d.right <= d.cw + .5 && s.sw <= s.cw, d);
    ok(`${w} · 큰 제목 첫 줄 「아직 한 발…」이 한 줄에 들어가고 그림 자리를 안 넘음`, d.l1 === '아직 한 발…' && d.l1h <= d.h1lh * 1.2 && d.l1right <= d.artLeft + .5, [d.l1, d.l1h, d.h1lh, d.l1right, d.artLeft]);
    ok(`${w} · [행사 상품 보러 가기] = 스토어 귤 페이지(6400134206)`, await pg.locator('#storeBtn').getAttribute('href') === 'https://brand.naver.com/jejuakkome/products/6400134206' && /행사 상품 보러 가기/.test(await pg.locator('#storeBtn').innerText()));
    if (w === 390) ok('이 회차 = 「현재 접수 n명」(「분」 안 섞임)', /현재 접수 \d+명/.test(await pg.locator('#evInfo').innerText()) && !/\d분/.test(await pg.locator('#evInfo').innerText()), await pg.locator('#evInfo').innerText());
    await ctx.close(); }
  for (const w of [1280, 390, 344]) { EVENT_RES = NOJI(); const before = errs.length; const { ctx, pg } = await open('/noimg.html', w, '2026-12-16', w < 1000); await pg.waitForTimeout(300); const s = await snap(pg);
    const d = await pg.evaluate(() => [...document.querySelectorAll('#promo .njl .no')].map(n => { const i = n.querySelector('img'); return { img: !!i, nw: i ? i.naturalWidth : 0, w: i ? i.getBoundingClientRect().width : 0, alt: i ? i.alt : '', t: n.textContent }; }));
    errs.splice(before);   /* 없는 그림 404 콘솔 줄은 이 시험의 의도 */
    const ov = await pg.evaluate(() => [...document.querySelectorAll('#promo .njl li')].filter(x => x.querySelector('.no').getBoundingClientRect().right > x.querySelector('.tx').getBoundingClientRect().left + .5 || x.querySelector('.tx').getBoundingClientRect().right > x.querySelector('.v').getBoundingClientRect().left + .5).length);
    ok(`번호 딱지 그림 ${w} · 채운 줄 = 그림(설명 글 「1발」) · 안 뜨는 그림 = 글 딱지 「2발」로 돌아감 · 빈 칸 = 글 딱지 「3발」 · 겹침·넘침 0`, d[0].img && d[0].nw > 0 && d[0].w >= 30 && d[0].alt === '1발' && !d[1].img && d[1].t === '2발' && !d[2].img && d[2].t === '3발' && ov === 0 && s.sw <= s.cw, d);
    await ctx.close(); }

  /* ⑦ 눈 귤밭 간판 그림 판(디스크 본) */
  console.log('⑦ 눈 귤밭 간판 그림 판(디스크 본)');
  const HID = el => { const r = el.getBoundingClientRect(); return r.width <= 2 && r.height <= 2; };
  for (const [url, bg, label] of [['/lucky.html', '#0B0F19', '어두운 값'], ['/bright.html', '#18223C', '밝은 값']]) for (const w of [1280, 820, 390, 344]) {
    EVENT_RES = NOJI({ prizes: [{ name: '시험 경품 한 박스 더', count: 100, desc: '', note: '', image: null }] });
    const { ctx, pg } = await open(url, w, '2026-12-16', w < 1000); const s = await snap(pg);
    const d = await pg.evaluate(() => { const hid = el => { const r = el.getBoundingClientRect(); return r.width <= 2 && r.height <= 2; }; const i = document.querySelector('#njHero'), r = i.getBoundingClientRect(), top = document.querySelector('.top').getBoundingClientRect(), cw = document.documentElement.clientWidth;
      return { nw: i.naturalWidth, l: r.left, rr: r.right, t: r.top + scrollY, w: r.width, ratio: r.height / r.width, topL: top.left, topR: top.right, cw, alt: i.alt, first: document.querySelector('.evh').firstElementChild.id,
        hidden: ['#evTitleV', '#evEyebrow', '#evSign', '#evWhen', '#promo .njl', '#promo .punch'].filter(q => !hid(document.querySelector(q))), li: document.querySelectorAll('#promo .njl li').length,
        okv: document.querySelector('#promo .ok').getBoundingClientRect().height > 20, fp: document.querySelector('#promo .fpill').getBoundingClientRect().height > 10, okTop: document.querySelector('#promo .ok').getBoundingClientRect().top, imgBottom: r.bottom, cls: document.body.className }; });
    ok(`${label} ${w} · 간판 그림이 머리 맨 위·판 폭 가득(좌우 틈 0)·비율 그대로 · 주소창·바탕 ${bg}`, d.nw === 860 && d.first === 'njHero' && Math.abs(d.l - d.topL) <= 1 && Math.abs(d.rr - d.topR) <= 1 && d.t <= 1 && Math.abs(d.ratio - 1720 / 860) < 0.01 && s.tc === bg && rgbHex(s.bg) === bg, d);
    ok(`${label} ${w} · 그림에 든 내용의 글(제목·기간·혜택 세 줄·큰 한 줄)은 화면에서 숨김 · 읽기 도구용으로 남음(혜택 3줄) · 그림 설명 글 있음`, d.hidden.length === 0 && d.li === 3 && d.alt.length > 20, d.hidden);
    ok(`${label} ${w} · 그림 아래 = 「주문하면 자동 응모·다른 주소로도」 + 날짜 줄만 보임 · 그림과 안 겹침 · 가로 넘침 0`, d.okv && d.fp && d.okTop >= d.imgBottom && s.sw <= s.cw, [d.okTop, d.imgBottom, s.sw, s.cw]);
    const a = await pg.evaluate(AUD);
    ok(`${label} ${w} · 그림 아래 글 대비 4.5 미달 0`, a.bad.length === 0, a.bad);
    ok(`${label} ${w} · 그림 아래 날짜 줄 = 「12/15 발송분부터 응모」만(발표·발송은 그림에)`, (await pg.locator('#promo .fpill').innerText()).trim() === '12/15 발송분부터 응모');
    if (w >= 600) { const m = await pg.evaluate(() => { const c = getComputedStyle(document.querySelector('#njHero')); return (c.maskImage || c.webkitMaskImage || '') + ' | ' + getComputedStyle(document.querySelector('.top')).backgroundImage; }); ok(`${label} ${w} · 넓은 화면 = 그림 좌우·아래 가장자리가 바탕으로 번짐(가림막 그라데이션 2겹) · 머리 판 바탕은 한 색`, (m.match(/linear-gradient/g) || []).length === 2 && / \| none$/.test(m), m.slice(0, 160)); }
    else { const m = await pg.evaluate(() => { const c = getComputedStyle(document.querySelector('#njHero')); return c.maskImage || c.webkitMaskImage || 'none'; }); ok(`${label} ${w} · 폰 = 그림 가림막 없음(가득 그대로)`, m === 'none', m); }
    if (w === 390) { const g = await pg.evaluate(() => getComputedStyle(document.querySelector('.top')).backgroundImage); ok(`${label} 390 · 그림 아래쪽 색(#0B0F19)에서 바탕 색으로 번지는 바탕`, /gradient/.test(g) && /11, 15, 25/.test(g), g.slice(0, 120));
      ok(`${label} 390 · 아래 흰 카드 3장(내 접수 확인·경품 안내·꼭 알아 두세요) 그대로 보임 · [행사 상품 보러 가기] 주소`, await pg.locator('#q').isVisible() && await pg.locator('#prizes .prize').count() === 1 && await pg.locator('#guideList li').count() >= 3 && await pg.locator('#storeBtn').getAttribute('href') === 'https://brand.naver.com/jejuakkome/products/6400134206'); }
    await ctx.close();
  }
  for (const w of [1280, 390, 344]) { EVENT_RES = NOJI({ published: true, state: 'published', page_until: '2026-12-24' }); WIN_RES = WINNERS(50); const { ctx, pg } = await open('/lucky.html', w, '2026-12-19', w < 1000); const s = await snap(pg); const a = await pg.evaluate(AUD);
    ok(`발표 뒤 ${w}(눈 밤 바탕) · 간판 그림 없음 · 감사 머리 글 보임 · 명단 50줄 · 대비 미달 0 · 넘침 0`, await pg.locator('#njHero').count() === 0 && !/njimg|njfull/.test(s.bc) && await pg.locator('#evTitleV').isVisible() && await pg.locator('#pubList .w').count() === 50 && a.bad.length === 0 && s.tc === '#0B0F19' && s.sw <= s.cw, [s.bc, a.bad]); await ctx.close(); }
  { EVENT_RES = NOJI(); const before = errs.length; const { ctx, pg } = await open('/herobad.html', 390, '2026-12-16', true); await pg.waitForTimeout(300); errs.splice(before);
    const d = await pg.evaluate(() => ({ cls: document.body.className, li: document.querySelector('#promo .njl li').getBoundingClientRect().height, h1: document.querySelector('#evTitleV').getBoundingClientRect().width }));
    ok('가득 판 그림이 안 뜨면 = 글 간판·혜택 세 줄이 다시 보임 · 날짜 줄도 전체 글로', !/njimg|njfull/.test(d.cls) && d.li > 30 && d.h1 > 100 && (await pg.locator('#promo .fpill').innerText()).trim() === '12/15 발송분부터 응모 · 발표 12/18(금) · 12/20(일) 발송', d); await ctx.close(); }
  { EVENT_RES = NOJI(); const { ctx, pg } = await open('/art.html', 390, '2026-12-16', true);
    ok('글 간판의 아꼼이 그림 칸(artImg)을 채우면 그 그림으로 바뀜', /ev_akkome_winter\.webp/.test(await pg.evaluate(() => getComputedStyle(document.querySelector('.evh')).backgroundImage))); await ctx.close(); }
  { EVENT_RES = PAST[0][1]; const { ctx, pg } = await open('/lucky.html', 390, '2026-12-13', true);
    ok('타이벡 회차 = 간판 그림·눈 판 클래스 없음', await pg.locator('#njHero').count() === 0 && !/njimg|njfull|noji/.test(await pg.evaluate(() => document.body.className)) && await pg.evaluate(() => document.querySelector('.evh').style.backgroundImage) === ''); await ctx.close(); }

  { EVENT_RES = NOJI(); const { ctx, pg } = await open('/lucky.html', 390, '2026-12-16', true);
    const d = await pg.evaluate(() => { const b = getComputedStyle(document.body), dot = getComputedStyle(document.querySelector('.card .dot')), f = getComputedStyle(document.querySelector('.foot'), '::before'), go = getComputedStyle(document.querySelector('.search button.go')), anim = [...document.querySelectorAll('body, body *')].filter(el => getComputedStyle(el).animationName !== 'none' && el.offsetParent).length;
      return { dots: (b.backgroundImage.match(/radial-gradient/g) || []).length, dot: dot.backgroundColor, star: f.content, go: go.backgroundColor, anim }; });
    ok('크리스마스 살짝 = 바탕 눈 점 4겹(멈춤) · 카드 머리 점 솔잎 초록 · 맨 아래 금빛 별 줄 · 조회 단추 귤색 그대로 · 움직이는 것 0', d.dots === 4 && rgbHex(d.dot) === '#2F6B4F' && /✦/.test(d.star) && rgbHex(d.go) === '#EE6418' && d.anim === 0, d); await ctx.close(); }
  { EVENT_RES = PAST[0][1]; const { ctx, pg } = await open('/lucky.html', 390, '2026-12-13', true);
    const d = await pg.evaluate(() => ({ dot: getComputedStyle(document.querySelector('.card .dot')).backgroundColor, star: getComputedStyle(document.querySelector('.foot'), '::before').content, bg: getComputedStyle(document.body).backgroundImage }));
    ok('타이벡 회차 = 눈 점·초록 점·별 줄 없음', !/radial/.test(d.bg) && rgbHex(d.dot) !== '#2F6B4F' && (d.star === 'none' || d.star === 'normal'), d); await ctx.close(); }

  ok('콘솔·화면 오류 0', errs.length === 0, errs.slice(0, 5));
  await browser.close(); await new Promise(r => srv.close(r));
  console.log(`\n${pass}/${pass + failN}`);
  process.exit(failN ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
