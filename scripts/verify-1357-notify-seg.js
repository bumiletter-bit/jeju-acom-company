// #1357 검증 — kakao-notify.js matchNotifyProductLoose 「마지막 쉼표 뒤 칸 먼저」 · 실DB·네트워크 0
//   종전 함수(git HEAD 의 kakao-notify.js 를 떼어 읽음)와 새 함수를 같은 판매현황 목록으로 돌려 대조
//   ① 쿠팡 산하홍 옵션 글(제목에 3kg 5kg 10kg 가 실림) = 그 무게 줄로 ② 쉼표 없는 글 · 마지막 칸이 「1박스」·수량 · 자사몰·네이버 꼴 = 종전과 같음
//   ③ (있으면) 스크래치 opts1357.json = 최근 45일 실제 옵션 글(guide_opt) 전수 대조 — 달라지는 것은 쿠팡 산하홍 줄뿐이어야 함
//   실행: node scripts/verify-1357-notify-seg.js [opts1357.json 경로]
'use strict';
const path = require('path'), fs = require('fs'), { execSync } = require('child_process');
const ROOT = path.resolve(__dirname, '..');
let pass = 0, fail = 0;
const ok = (c, name, x) => { if (c) { pass++; console.log('  ✅ ' + name); } else { fail++; console.log('  ❌ ' + name + (x !== undefined ? ' — ' + JSON.stringify(x).slice(0, 300) : '')); } };
const NEW = require(path.join(ROOT, 'kakao-notify.js'));
function loadOld() {   // HEAD 판 kakao-notify.js 를 임시 파일로 받아 require(종전 함수)
    const src = execSync('git show HEAD:kakao-notify.js', { cwd: ROOT, encoding: 'utf8', maxBuffer: 20 * 1024 * 1024 });
    const tmp = path.join(ROOT, 'scripts', '.verify-1357-old-kakao-notify.js');
    fs.writeFileSync(tmp, src.split("require('./").join("require('../"));
    try { return require(tmp); } finally { try { fs.unlinkSync(tmp); } catch (_) { } }
}
const OLD = loadOld();
const BOTS = [
    { id: 1, name: '산하홍 로얄과 - 3kg' }, { id: 2, name: '산하홍 로얄과 - 5kg' }, { id: 3, name: '산하홍 로얄과 - 10kg' },
    { id: 4, name: '산하홍 못난이 - 5kg(랜덤과)' }, { id: 5, name: '산하홍 못난이 - 10kg(랜덤과)' },
    { id: 6, name: '노지감귤 가정용 로얄과 - 5kg' }, { id: 7, name: '노지감귤 가정용 로얄과 - 10kg' },
    { id: 8, name: '타이벡감귤 가정용 로얄과 - 5kg' }, { id: 9, name: '그린레몬 - 5kg' }, { id: 10, name: '노지 황금향 가정용 - 5kg' }, { id: 11, name: '노지 황금향 가정용 - 10kg' },
];
const nm = r => r ? r.name : null;
console.log('① 쿠팡 산하홍(제목 무게 섞임) = 실제 옵션 무게로');
const SAN = '제주 홍귤 산하홍 고당도 3kg 5kg 10kg, 1박스';
for (const [opt, want] of [[SAN + ', 산하홍 못난이 - 5kg(랜덤과)', '산하홍 못난이 - 5kg(랜덤과)'], [SAN + ', 홍귤 산하홍 못난이 - 5kg(랜덤과)', '산하홍 못난이 - 5kg(랜덤과)'], [SAN + ', 산하홍 로얄과 - 3kg', '산하홍 로얄과 - 3kg'], [SAN + ', 산하홍 로얄과 - 5kg', '산하홍 로얄과 - 5kg']]) {
    ok(nm(NEW.matchNotifyProductLoose(opt, BOTS)) === want, `「…, ${opt.split(', ').pop()}」 → ${want}`, { old: nm(OLD.matchNotifyProductLoose(opt, BOTS)), now: nm(NEW.matchNotifyProductLoose(opt, BOTS)) });
}
console.log('② 종전과 같아야 하는 꼴');
const SAME = ['산하홍 로얄과 - 5kg', '상품 선택=노지감귤 가정용 로얄과 - 10kg', '아꼼이네 상품선택: 1. (제철) 타이벡감귤 가정용 로얄과 - 5kg', '제주 노지감귤 5kg 10kg, 1박스', '제주 그린레몬 5kg, 2개',
    '제주 노지감귤 로얄과 5kg 10kg, 노지감귤 가정용 로얄과 - 10kg', '제주 황금향 5kg 10kg, 노지 황금향 가정용 - 5kg', '', '그린레몬 - 5kg, 사이즈=무관', '제주 감귤, 노지감귤'];
for (const opt of SAME) {
    const o = nm(OLD.matchNotifyProductLoose(opt, BOTS)), n = nm(NEW.matchNotifyProductLoose(opt, BOTS));
    ok(o === n, `「${opt.slice(0, 40)}」 종전 ${o} = 지금 ${n}`, { o, n });
}
ok(NEW.matchNotifyProduct === OLD.matchNotifyProduct || String(NEW.matchNotifyProduct) === String(OLD.matchNotifyProduct), '네이버 길 matchNotifyProduct 무변경(함수 글자 같음)');
const ap = process.argv[2] || '';   // 실제 옵션 글 파일(저장소 밖 · 손님 정보 없음)은 인자로만
if (ap && fs.existsSync(ap)) {
    console.log('③ 실제 옵션 글 전수(' + ap.split(/[\\/]/).pop() + ')');
    const J = JSON.parse(fs.readFileSync(ap, 'utf8')), bots = J.bots, diff = [];
    for (const x of J.opts) {
        const o = nm(OLD.matchNotifyProductLoose(x.opt, bots)), n = nm(NEW.matchNotifyProductLoose(x.opt, bots));
        if (o !== n) diff.push({ ch: x.ch, n: x.n, opt: x.opt.slice(-50), old: o, now: n });
    }
    const nonSan = diff.filter(d => !(d.ch === 'cp' && /산하홍/.test(d.opt + d.old + d.now)));
    ok(nonSan.length === 0, `달라지는 것 = 쿠팡 산하홍 줄뿐(달라짐 ${diff.length}종 · ${diff.reduce((s, d) => s + d.n, 0)}건)`, nonSan.slice(0, 5));
    ok(diff.every(d => d.now && d.opt.includes(String(d.now).replace(/\s*-\s*/g, ' - ').split(' - ').pop().split('(')[0])), '달라진 줄은 옵션 글의 무게와 같은 줄로', diff.slice(0, 8));
    console.log(JSON.stringify(diff.map(d => `${d.n}건 「…${d.opt}」 ${d.old} → ${d.now}`), null, 1));
} else console.log('③ 실제 옵션 글 파일 없음 — 건너뜀');
console.log(`\n결과 ${pass}/${pass + fail}`); process.exitCode = fail ? 1 : 0;
