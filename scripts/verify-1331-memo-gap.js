// #1331 검증 — 「메모 필요」 판정(needsMemo)에서 사이즈와 부탁 말 사이에 짧은 말이 낀 글
//   실행: node scripts/verify-1331-memo-gap.js [손님글.json]   (DB·네트워크·서버 기동 0)
//   옛 판 = git show <BASE_SV|v5.9.865 커밋 b97f0d8>:server.js · 새 판 = 지금 server.js · 손님글.json = { a:[{id,message,bot_response,sr,staff_at,response_source}], b:[{id,message}], c:[…] } 를 주면 새로 잡히는 글 목록도 찍음
const path = require('path'), fs = require('fs'), { execSync } = require('child_process');
const ROOT = path.join(__dirname, '..');
let pass = 0, fail = 0;
const ok = (c, n) => { c ? pass++ : fail++; console.log((c ? '  ✅ ' : '  ❌ ') + n); };
const norm = s => s.replace(/\r\n/g, '\n');
function region(src) {
    const s = norm(src), a = s.indexOf('const TALKTALK_REQUEST_RE'), b0 = s.indexOf('function talkBlock(', a), b = s.indexOf('\n}\n', b0) + 2;
    if (a < 0 || b0 < 0) throw new Error('구간 없음');
    return new Function('notifyTelegram', s.slice(a, b) + '\nreturn { needsMemo, talkPick, qnaDoneBlock };')(async () => 'sent');
}
const O = region(execSync('git show ' + (process.env.BASE_SV || 'b97f0d8') + ':server.js', { cwd: ROOT, maxBuffer: 64 << 20 }).toString('utf8'));
const N = region(fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8'));

console.log('① 새로 잡혀야 할 것(옛 = 안 잡힘)');
for (const m of ['방금 주문했는데 M 사이즈로 너무 작지 않게 부탁드립니다', 'm사이즈로 배송 부탁드립니다!', '사이즈 2s로만 부탁드려요~~', 's사이즈로 안터지게 부탁드립니다', '2s로 꼭 보내주세요!!!', 'M사이즈로 귤 상한거없이 당도 높은걸로 안전하게 배송 부탁드려요', 'S 로 꼼꼼하게 확인후 발송 부탁드립니다', 'm사이즈로 배송해주세용', '2s사이즈로 2박스 모두보내주세요', '소과로 사이즈 부탁드려요', '젤 작은사이즈로 선별된걸로 보내주세용'])
    ok(!O.needsMemo(m) && N.needsMemo(m), m);
console.log('② 안 잡혀야 할 것');
for (const m of ['S사이즈로 몇 개 들어가요?', 'S사이즈로 몇 개 들어가는지 알려주세요', 'S사이즈로 몇 개인지 답변 부탁드려요', 'M사이즈로 오나요?', 'M사이즈로 주문했는데 작은 게 왔어요', 'M사이즈로 주문했는데 작은 게 왔어요 확인 부탁드려요', 'M사이즈로 온 것 같아요 확인 부탁드립니다', 'M으로 주문했어요. 맛난 상품 발송 부탁드립니다', 'M사이즈로 주문했습니다\n맛있게 부탁드려요', 'S사이즈로 가능한지 확인 좀 부탁드려요', 'S사이즈로 잘 보내주셔서 감사합니다', 'M사이즈로 꼭 부탁드렸는데 2S가 왔네요', 'S사이즈로 하려면 말씀해 주면 되나요?', 'M사이즈로 잘못 왔으니 교환 부탁드려요', 'M사이즈로 가격이 얼마인지 문의 부탁', 'A/S로 처리 좀 해주세요', '로얄과로 다시 주문 드렸어요 맛있는 걸로 부탁드릴게요!', '작은거로만 와서요 이번에는 잘 부탁드릴게요~', '큰 걸로 다시 보내주세요', '큰사이즈로 사먹지 않는데 전체반품해주세요', '로얄과로 맛있게 부탁드려요', 'S사이즈로 맛있을까요? 잘 부탁드려요', '2s 사이즈로만 넣어주실 수 있나요~?'])
    ok(!N.needsMemo(m), JSON.stringify(m));
console.log('③ 종전 그대로(옛 = 새)');
for (const m of ['S사이즈로 보내 주세요', '로얄과로 부탁해요', '큰 걸로 보내주세요', '13과로 부탁해요', '12일 발송해 주세요', '금요일 도착으로 부탁해요', '철수 드림으로 보내주세요', '배송지 변경해 주세요', '당도 어때요', '로얄과 가능한가요', '송장번호 알려주세요'])
    ok(O.needsMemo(m) === N.needsMemo(m), m);
console.log('④ 알림 판정·글');
{ const x = { id: 7653, message: '방금 주문했는데 M 사이즈로 너무 작지 않게 부탁드립니다', bot_response: '네 M사이즈로 반영해 드리겠습니다', staff_response: null, staff_at: null }; const p = N.talkPick(x);
  ok(O.talkPick(x) === null && p && p.mode === 'memo' && p.memo === true, '7653 = 종전 0통 → 🟥 메모 필요'); }
{ const t = N.qnaDoneBlock('상품문의', 'p', 'M사이즈로만 부탁드려요', 'a'); ok(t.startsWith('🟥 <b>메모 필요</b> · 상품문의 답변완료') && t.endsWith('<b>→ 에이전트 오피스 › 발주 메모함에 넣기</b>'), '상품문의 = 🟥 + 꼬리'); }
ok(O.qnaDoneBlock('상품문의', 'p', '당도 어때요', 'a') === N.qnaDoneBlock('상품문의', 'p', '당도 어때요', 'a'), '해당 없는 🟩 = 바이트 같음');
console.log('⑤ 속도');
{ const t0 = process.hrtime.bigint(); N.needsMemo('S사이즈로 '.repeat(2000)); N.needsMemo('가'.repeat(20000)); const ms = Number(process.hrtime.bigint() - t0) / 1e6; ok(ms < 500, '긴 글 ' + ms.toFixed(0) + 'ms'); }

if (process.argv[2]) {
    const D = JSON.parse(fs.readFileSync(process.argv[2], 'utf8')), all = [...D.a, ...D.b, ...D.c];
    const add = all.filter(x => !O.needsMemo(x.message) && N.needsMemo(x.message)), lost = all.filter(x => O.needsMemo(x.message) && !N.needsMemo(x.message));
    console.log(`⑥ 실자료 ${all.length}글(톡톡 ${D.a.length} · 상품문의 ${D.b.length} · 고객문의 ${D.c.length}) · 종전 잡힘 ${all.filter(x => O.needsMemo(x.message)).length} · 새로 잡힘 ${add.length} · 빠짐 ${lost.length}`);
    for (const x of add) {
        let al = '';
        if (typeof x.id === 'number' && x.bot_response != null) { const r = Object.assign({}, x, { staff_response: x.sr ? 'x' : null }); const a = O.talkPick(r), b = N.talkPick(r); al = ` (알림 ${a ? a.mode : '-'}→${b ? b.mode : '-'})`; }
        console.log('   ' + x.id + al + ' ' + String(x.message).replace(/\s+/g, ' ').slice(0, 110));
    }
    ok(lost.length === 0, '종전에 잡히던 글이 빠진 것 0');
}
console.log(`\n결과: 통과 ${pass} · 실패 ${fail}`); process.exit(fail ? 1 : 0);
