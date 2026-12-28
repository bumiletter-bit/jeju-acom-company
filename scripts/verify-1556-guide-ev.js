// #1556-A 안내 화면 카드 보임·누름 수 세기 검증 = node scripts/verify-1556-guide-ev.js
//   server.js 에서 함수만 떼어 돌림(서버 기동 X) · 세는 SQL 은 실DB 접속 한 개 안의 임시 표(pg_temp.agent_office_config)에만 실행 = 운영 표 쓰기 0
require('dotenv').config(); const fs = require('fs'), path = require('path'), { Client } = require('pg');
const SV = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8').replace(/\r\n/g, '\n'); let pass = 0, fail = 0;
const ok = (n, c, v) => { console.log((c ? '✓ ' : '✗ ') + n + (v !== undefined ? ' → ' + JSON.stringify(v) : '')); c ? pass++ : fail++; };
const cut = (a, b) => { const i = SV.indexOf(a), j = SV.indexOf(b, i); if (i < 0 || j < 0) throw new Error('못 찾음: ' + a); return SV.slice(i, j); };
(async () => {
  const q = []; const fakePool = { query: (sql, args) => { q.push({ sql, args }); return Promise.resolve({ rows: [] }); } };
  const src = cut('const GUIDE_EV_BOT_RE', "app.post('/guide/ev'");
  const M = new Function('pool', src + '; return { guideEvStatKey, guideEvCount, guideEvRate, GUIDE_EV_BOT_RE };')(fakePool);
  const T = Date.UTC(2026, 11, 28, 16, 30);   // KST 12/29 01:30
  const PHONE = 'Mozilla/5.0 (Linux; Android 14; SM-F956N) AppleWebKit/537.36 Chrome/131 Mobile Safari/537.36;KAKAOTALK 11.2.0';
  ok('키: KST 날짜로 끊음 · 카카오톡 인앱(손님)은 사람', M.guideEvStatKey('v', PHONE, T) === '2026-12-29|v' && M.guideEvStatKey('c', PHONE, T) === '2026-12-29|c', M.guideEvStatKey('v', PHONE, T));
  ok('키: 링크 미리보기·봇·빈 UA 는 따로(b)', ['kakaotalk-scrap/1.0', 'facebookexternalhit/1.1', 'Mozilla/5.0 (compatible; Yeti/1.1; +naver bot)', 'curl/8', ''].every(u => M.guideEvStatKey('v', u, T) === '2026-12-29|vb'));
  ok('키: 모르는 종류는 보임으로', M.guideEvStatKey('x', PHONE, T) === '2026-12-29|v');
  M.guideEvCount('c', PHONE, T); ok('세기: 쿼리 1번 · 인자 = 키 하나(손님 정보 없음)', q.length === 1 && q[0].args.length === 1 && q[0].args[0] === '2026-12-29|c', q[0].args);
  let n = 0; for (let i = 0; i < 400; i++) if (M.guideEvCount('v', PHONE, T)) n++; ok('분당 300건 넘으면 버림', n === 300 && q.length === 301, { n, q: q.length });
  ok('한도는 보임·누름 따로(보임이 넘쳐도 누름은 셈) · CUBOT 폰은 사람', M.guideEvCount('c', PHONE, T) === true && M.guideEvStatKey('v', 'Mozilla/5.0 (Linux; Android 13; CUBOT P80) Chrome/120 Mobile', T) === '2026-12-29|v');
  ok('다음 분에는 다시 셈', M.guideEvCount('v', PHONE, T + 60000) === true);
  const bad = new Function('pool', src + '; return guideEvCount;')({ query: () => { throw new Error('db down'); } }); ok('DB 가 던져도 밖으로 안 나감', bad('v', PHONE, T) === false);
  const rej = new Function('pool', src + '; return guideEvCount;')({ query: () => Promise.reject(new Error('x')) }); rej('v', PHONE, T); await new Promise(r => setTimeout(r, 30)); ok('DB 거절도 삼킴(unhandledRejection 없음)', true);
  // 카드 글: 세는 판에만 onclick · 주소·글은 같음
  const gE = cut('function guideEsc(', '\n}\n') + '\n}\n', gH = cut('function guideEventCardHtml(', '\n}\n') + '\n}\n';
  const card = new Function(gE + gH + '; return guideEventCardHtml;')(); const cfg = { enabled: true, title: '지금 제철 과일 보러 가기', lines: ['a'], btn: '보러 가기', url: 'https://brand.naver.com/jejuakkome?nt_detail=home' };
  const h0 = card(cfg, T, { preview: false }), h1 = card(cfg, T, { preview: false, count: true });
  ok('카드: count 없으면 종전과 같은 글(onclick 없음)', !/onclick/.test(h0) && /href="https:\/\/brand\.naver\.com\/jejuakkome\?nt_detail=home"/.test(h0));
  ok('카드: count 면 링크 그대로 + sendBeacon 한 줄만 더함', h1.replace(` onclick="try{navigator.sendBeacon('/guide/ev')}catch(e){}"`, '') === h0 && /target="_blank"/.test(h1));
  ok('장착: /guide 가 미리보기 아닐 때만 보임을 셈 · POST /guide/ev 는 204', /if \(evCard && !evPrev && req\.method === 'GET'\) guideEvCount\('v'/.test(SV) && /app\.post\('\/guide\/ev', \(req, res\) => \{\n    guideEvCount\('c', req\.get\('user-agent'\)\);\n    res\.status\(204\)\.end\(\);/.test(SV));
  // #1556-C 게임 설정 기본값 = 운영 값(실DB 읽기만)
  const D = new Function(cut('const MALL_GAME_CONFIG_DEFAULT = {', '\n};\n') + '\n};\nreturn MALL_GAME_CONFIG_DEFAULT;')();
  const MA = fs.readFileSync(path.join(__dirname, '..', 'mall-api.js'), 'utf8');
  // SQL 을 임시 표에 실제로 돌림
  const c = new Client({ connectionString: process.env.DATABASE_URL, ssl: /render\.com|sslmode/.test(process.env.DATABASE_URL || '') ? { rejectUnauthorized: false } : undefined }); await c.connect();
  try { const live = (await c.query("SELECT value FROM agent_office_config WHERE key='mall_game_config'")).rows[0].value; let same = true; try { require('assert').deepStrictEqual(JSON.parse(JSON.stringify(D)), live); } catch (e) { same = String(e.message).slice(0, 200); }
    ok('C: 코드 기본값(MALL_GAME_CONFIG_DEFAULT) = 실DB mall_game_config 실값(deep-equal)', same === true, same);
    const boxL = live.probabilities.find(p => p.key === 'box').label; ok('C: mall-api.js 폴백 box 글도 운영 글과 같음 · 옛 글 0', MA.includes("label: '" + boxL + "'") && !/하우스귤 3kg 선물용 1박스/.test(SV + MA) && !/제주 감귤 1박스/.test(MA), boxL);
    await c.query('CREATE TEMP TABLE agent_office_config (key VARCHAR(50) PRIMARY KEY, value JSONB NOT NULL, updated_at TIMESTAMP DEFAULT NOW())');
    const where = (await c.query("SELECT n.nspname FROM pg_class k JOIN pg_namespace n ON n.oid = k.relnamespace WHERE k.oid = 'agent_office_config'::regclass")).rows[0].nspname;
    ok('임시 표가 운영 표를 가림(이 접속에서만)', /^pg_temp/.test(where), where);
    if (/^pg_temp/.test(where)) { const sql = q[0].sql; for (const k of ['2026-12-29|v', '2026-12-29|v', '2026-12-29|c', '2026-12-30|v', '2026-12-29|v']) await c.query(sql, [k]);
      const v = (await c.query("SELECT value FROM agent_office_config WHERE key='guide_event_card_stats'")).rows[0].value;
      ok('SQL: 첫 건은 만들고 뒤는 그 키만 +1(다른 날짜 키 보존)', v['2026-12-29|v'] === 3 && v['2026-12-29|c'] === 1 && v['2026-12-30|v'] === 1 && Object.keys(v).length === 3, v); }
  } finally { await c.end(); }
  console.log('통과 ' + pass + '/' + (pass + fail)); process.exit(fail ? 1 : 0);
})().catch(e => { console.error('검증 오류', e.message); process.exit(1); });
