// #1580 검증 — 자사몰 상세 쓰기(bulk-detail)가 상세 끝 「네이버 톡톡으로 문의하기」 그림을 자사몰 카카오 채널 버튼(data-btn802)으로 바꾸는지
//   읽기만: server.js 의 변환 구간을 글자로 떼어 실제 상세 스냅샷(product_detail_snapshot · SELECT 1회) 블록으로 돌린다. DB 쓰기 0 · 카페24 호출 0 · 서버 기동 0.
//   비교 대상 = HEAD 의 같은 구간(git show HEAD:server.js) → replace 없는 요청은 종전과 글자 하나 안 다름(무회귀).
//   사용: node scripts/verify-1580-c24detail-btn.js
require('dotenv').config();
const fs = require('fs'), path = require('path'), { execSync } = require('child_process');
const { Client } = require('pg');
const ROOT = path.join(__dirname, '..');
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('  ❌ ' + m); } };
const cut = (src, a, b) => { const i = src.indexOf(a); if (i < 0) throw new Error('자리 못 찾음: ' + a); const j = src.indexOf(b, i); if (j < 0) throw new Error('끝 못 찾음: ' + b); return src.slice(i, j + b.length); };
const NOW = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
const HEAD = execSync('git show HEAD:server.js', { cwd: ROOT, maxBuffer: 64 * 1024 * 1024 }).toString('utf8');
const region = src => { const s = src.slice(src.indexOf("req.action === 'bulk-detail'")); return cut(s, 'const style = ', "}).join('\\n') + '</div>';"); };
const mk = code => new Function('d', 'req', 'c24no', 'c24DetailReplMap', code + "\nreturn { html, replaced: typeof replaced === 'number' ? replaced : 0 };");
const helperSrc = cut(NOW, 'const C24_DETAIL_REPL_RE = ', '    return m;\n}');
const c24DetailReplMap = new Function(helperSrc + '\nreturn c24DetailReplMap;')();
const runNow = mk(region(NOW)), runHead = mk(region(HEAD));
const KEEP = JSON.parse(fs.readFileSync(path.join(__dirname, 'desk', 'skin-keep-map.json'), 'utf8'));
const REPL = (KEEP.replace || []).map(r => ({ from: String(r.from || '').split('?')[0], html: r.html }));
const ALL = JSON.parse(fs.readFileSync(path.join(ROOT, '_참고자료/카페24스킨백업/scripts/c24-map-new-246.json'), 'utf8')).map;
const TARGET = ['5128078653', '4787044506', '4840212264', '6400134206', '5531798664', '10801253976'];
(async () => {
    // ① 꼴 확인(받은 replace 를 그대로 믿지 않음)
    const good = REPL[0];
    const passed = c24DetailReplMap(REPL);   /* #1580-c 정본 규칙에 스킨 길 전용 블로그 버튼 줄이 더해짐 = 서버 틀은 카카오 줄만 받고 나머지는 버림(의도) */
    ok(REPL.length >= 1 && passed.size === 1 && /https:\/\/pf\.kakao\.com\//.test([...passed.values()][0]) && REPL.filter(r => !/pf\.kakao\.com/.test(r.html)).every(r => !passed.has(r.from)), `정본 규칙(skin-keep-map.json replace ${REPL.length}줄) = 카카오 줄 1개만 꼴 확인 통과 · 그 밖 ${REPL.length - 1}줄은 버림`);
    const bad = [
        { from: good.from, html: good.html.replace('https://pf.kakao.com/', 'https://evil.example.com/') },
        { from: good.from, html: good.html.replace('https://pf.kakao.com/_lbJLs/chat', 'javascript:alert(1)') },
        { from: good.from, html: good.html + '<script>alert(1)</script>' },
        { from: good.from, html: good.html.replace(' data-btn802="1"', '') },
        { from: good.from, html: good.html.replace('›</a>', '<img src=x onerror=1>›</a>') },
        { from: good.from, html: good.html.replace('padding:14px 30px', 'padding:14px 30px" onclick="x') },
        { from: 'https://evil.example.com/a.png', html: good.html },
        { from: good.from + '"><script>', html: good.html },
        { from: good.from, html: good.html.replace('text-align:center', 'x'.repeat(700)) },
        { from: good.from }, null, 'x',
    ];
    for (let i = 0; i < bad.length; i++) ok(c24DetailReplMap([bad[i]]).size === 0, '나쁜 꼴 ' + i + ' 은 버림');
    ok(c24DetailReplMap(undefined).size === 0 && c24DetailReplMap('x').size === 0 && c24DetailReplMap({}).size === 0, 'replace 없음·배열 아님 = 빈 표');
    ok(c24DetailReplMap(Array.from({ length: 9 }, (_, i) => ({ from: good.from + i, html: good.html }))).size === 5, '5줄까지만');
    // ② 요청 스크립트가 같은 파일 한 곳에서 읽어 싣는지
    const AP = fs.readFileSync(path.join(__dirname, 'apply-428-c24detail.js'), 'utf8'), ML = fs.readFileSync(path.join(__dirname, 'desk', 'mall-link.js'), 'utf8');
    const RQ = require('./desk/c24-detail-req.js'), rq = RQ.bulkDetailReq({ 5128078653: 106 });   // #1580-b 요청 본문은 한 곳(desk/c24-detail-req.js)에서
    ok(/JSON\.stringify\(bulkDetailReq\(MAP\)\)/.test(AP) && /bulkDetailReq\(\{ \[K\.nno\]: K\.cno \}\)/.test(ML) && !/action: 'bulk-detail'/.test(AP + ML), 'apply-428-c24detail.js · mall-link.js 둘 다 같은 도우미로 요청을 만듦');
    ok(rq.action === 'bulk-detail' && JSON.stringify(rq.replace) === JSON.stringify(REPL) && c24DetailReplMap(rq.replace).size === 1 && String(rq.links['5128078653']) === '106' && Object.keys(rq.links).length >= 19 && JSON.stringify(rq.map) === '{"5128078653":106}', '도우미 요청 = map 그대로 · links 짝 전체 · replace = skin-keep-map.json 그대로');
    ok(String(RQ.bulkDetailReq({ 99999999999: 777 }).links['99999999999']) === '777', '매핑 파일에 없는 새 상품도 links 에 자기 짝이 실림');
    ok(!/pf\.kakao\.com/.test(AP + ML + fs.readFileSync(path.join(__dirname, 'desk', 'c24-detail-req.js'), 'utf8')) && !/pf\.kakao\.com\/_lbJLs/.test(NOW.slice(NOW.indexOf('const C24_DETAIL_REPL_RE'), NOW.indexOf('async function c24DetailPut'))), '버튼 글(채널 주소)을 스크립트·서버에 복사하지 않음');
    // ③ 실제 스냅샷 블록으로
    const c = new Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
    await c.connect();
    const snap = (await c.query(`SELECT value FROM agent_office_config WHERE key='product_detail_snapshot'`)).rows[0].value;
    await c.end();
    for (const nno of TARGET) {
        const d = snap.items[nno], c24no = ALL[nno];
        if (!d || !c24no) { ok(false, nno + ' 스냅샷·짝 없음'); continue; }
        const reqOld = { action: 'bulk-detail', map: { [nno]: c24no }, links: ALL }, reqNew = Object.assign({}, reqOld, { replace: REPL });
        const h0 = runHead(d, reqOld, c24no, c24DetailReplMap).html;                 // 배포 전 코드
        const n0 = runNow(d, reqOld, c24no, c24DetailReplMap);                       // 새 코드 · replace 없는 옛 요청
        const n1 = runNow(d, reqNew, c24no, c24DetailReplMap);                       // 새 코드 · 새 요청
        const nb = runNow(d, Object.assign({}, reqOld, { replace: [bad[0]] }), c24no, c24DetailReplMap);
        ok(n0.html === h0 && n0.replaced === 0, `c${c24no} replace 없는 요청 = 종전과 같은 글(${h0.length}자)`);
        ok(nb.html === h0, `c${c24no} 꼴이 나쁜 replace = 종전과 같은 글`);
        const cnt = (s, re) => (s.match(re) || []).length;
        ok(cnt(h0, /1844039894/g) === 1 && cnt(h0, /data-btn802/g) === 0, `c${c24no} 종전 = 톡톡 그림 1 · 버튼 0`);
        ok(cnt(n1.html, /1844039894/g) === 0 && cnt(n1.html, /data-btn802/g) === 1 && n1.replaced === 1, `c${c24no} 새 = 톡톡 그림 0 · 버튼 1`);
        const L0 = h0.split('\n'), L1 = n1.html.split('\n');
        const diff = L0.map((l, i) => l !== L1[i] ? i : -1).filter(i => i >= 0);
        ok(L0.length === L1.length && diff.length === 1 && /1844039894/.test(L0[diff[0]]) && L1[diff[0]] === good.html, `c${c24no} 다른 블록 ${L0.length - 1}개는 글자·순서 그대로(바뀐 줄 ${diff.length})`);
        ok(cnt(n1.html, /pf\.kakao\.com\/_lbJLs\/chat/g) === 1 && cnt(n1.html, /<img /g) === cnt(h0, /<img /g) - 1, `c${c24no} 카카오 채널 주소 1 · 그림 수 −1`);
    }
    console.log(`\n${fail ? '❌' : '✅'} verify-1580-c24detail-btn ${pass}/${pass + fail}`);
    process.exit(fail ? 1 : 0);
})().catch(e => { console.error('ERR', e.message); process.exit(2); });
