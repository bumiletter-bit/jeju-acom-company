// #1332 검증 — 톡톡봇이 「받은 상품」을 되물은 답 = 🟥 확인 필요 1통(talkPick·talkBlock)
//   실행: node scripts/verify-1332-ask-received.js [message_logs.json]   (DB·네트워크·서버 기동·발송 0)
//   옛 판 = git show <BASE_SV|c781a6a>:server.js · JSON = [{ id, message, bot_response, response_source, scenario_name, sr, staff_at, k }] 를 주면 전 줄 옛/새 판정 대조
const path = require('path'), fs = require('fs'), { execSync } = require('child_process');
const ROOT = path.join(__dirname, '..');
let pass = 0, fail = 0;
const ok = (c, n) => { c ? pass++ : fail++; console.log((c ? '  ✅ ' : '  ❌ ') + n); };
function region(src) {
    const s = src.replace(/\r\n/g, '\n'), a = s.indexOf('const TALKTALK_REQUEST_RE'), b0 = s.indexOf('function talkBlock(', a), b = s.indexOf('\n}\n', b0) + 2;
    if (a < 0 || b0 < 0) throw new Error('구간 없음');
    return new Function('tgEsc', 'tgBlock', s.slice(a, b) + '\nreturn { talkPick, talkBlock };')(t => String(t), (h, f, tail, sub) => [h.html, sub, ...f.map(x => x.join(': ')), tail].filter(Boolean).join('\n'));
}
const O = region(execSync('git show ' + (process.env.BASE_SV || 'c781a6a') + ':server.js', { cwd: ROOT, maxBuffer: 64 << 20 }).toString('utf8'));
const N = region(fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8'));
const J = JSON.stringify, row = (bot, o) => Object.assign({ id: 1, user_id: 'u', message: '사장님 제가 받아본게 과즙은 좋은데 좀 밍밍하더라구요 더 진한건 어떤건가요?', bot_response: bot, response_source: 'ai', staff_response: null, staff_at: null }, o);

const ASK = ['더 진한 상품을 추천드리려면 먼저 알아야 정확히 안내드릴 수 있을 것 같아요!\n이번에 받아보신 상품(품목·옵션)이 어떤 것인지 알려주시겠어요? 😊',
    '더 진한 맛으로 추천드리고 싶은데, 이번에 받아보신 상품(품목·옵션)이 어떤 것인지 알려주시겠어요?\n확인해주시면 바로 안내 도와드리겠습니다 😊',
    '받아보신 상품이 어떤 품목·옵션이었는지 알려주시겠어요? 확인해서 더 진한 맛으로 추천 도와드리겠습니다!',
    '정확히 안내드리려면 이번에 받아보신 귤이 어떤 품목·옵션(예: 노지감귤, 타이벡감귤, 산하홍 등)이었는지 알려주시겠어요?',
    '이번에 받아보신 상품(품목·옵션)을 알려주시겠어요?', '어떤 상품을 받아보셨는지 알려주실 수 있을까요?'];
console.log('① 되묻기 답 = 🟥 1통(옛 = 0통)');
for (const t of ASK) { const x = row('안녕하세요 고객님 제주아꼼이네입니다 🍊\n' + t), p = N.talkPick(x); ok(O.talkPick(x) === null && p && p.mode === 'staff' && p.askItem === true, t.slice(-50)); }
{ const x = row(ASK[0]), h = N.talkBlock('톡톡', N.talkPick(x), x.message, x.bot_response, { id: 7684, at: '11/30 10:17' }); console.log(h.split('\n').map(l => '     ' + l).join('\n')); ok(h.startsWith('🟥 <b>확인 필요</b> · 톡톡(봇이 받은 상품을 여쭤봄 — 손님 답은 직원이 이어 주세요)') && h.includes('<b>봇:</b> ') && h.includes('톡톡 #7684'), '머리·손님·봇 줄'); }
console.log('② 되묻기 아님 = 0통');
for (const t of ['받으신 상품 중 어떤 부분이 아쉬우셨는지 알려주시겠어요?', '어떤 부분이 다르신지 말씀해주시면 확인 후 연락드리겠습니다.', '받아보신 상품에 문제가 있거나 궁금한 점이 있으시면 언제든 알려주세요', '주문하신 상품이 가정용 로얄과면 S사이즈로 지정해드릴게요!', '받으신 상품 상태를 사진으로 알려주시겠어요?', '주문하신 성함과 연락처를 알려주시겠어요?', '더 진한 맛은 산하홍을 추천드려요!'])
    ok(N.talkPick(row(t)) === null, t);
for (const [n, o] of [['직원 답 달림', { staff_response: '네' }], ['직원 답 시각', { staff_at: 'x' }], ['자사몰', { user_id: 'mall:1' }], ['AI 답 아님', { response_source: 'price_direct' }], ['쿨다운', { bot_response: '[쿨다운-무응답]' }], ['1회응대', { bot_response: '[1회응대-무응답]' }]]) ok(N.talkPick(row(ASK[0], o)) === null, n);
console.log('③ 종전 갈래 그대로(옛 = 새 · 글자까지)');
for (const [m, b, s] of [['배송지 변경해 주세요', '네', 'ai'], ['취소해 주세요', ASK[0], 'ai'], ['S사이즈로 보내 주세요', ASK[0], 'ai'], ['송장번호 알려주세요', '[SKIP-무응답]', null], ['당도 어때요', '[SKIP-무응답]', null], ['당도 어때요', '[AI에러] x', null], ['당도 어때요', '달아요', 'ai'], ['환불해 주세요', '[1회응대-무응답]', null], ['노지감귤이요', '[쿨다운-무응답]', null], ['노지감귤이요', '[1회응대-무응답]', null], ['사진', '[이미지-무응답]', null], ['송장 보내 주세요', '안내', 'invoice_auto'], ['송장 보내 주세요', '없음', 'invoice_fail'], ['송장이요', '번호를 남겨 주세요', 'invoice_ask'], ['x', '[직원응답]', null]]) {
    const x = row(b, { message: m, response_source: s, scenario_name: '송장(2건)' }), a = O.talkPick(x), c = N.talkPick(x);
    ok(J(a) === J(c) && (!a || O.talkBlock('톡톡', a, m, b, { id: 1 }) === N.talkBlock('톡톡', c, m, b, { id: 1 })), `${m} / ${b.slice(0, 14)} → ${a ? a.mode : '-'}`);
}
console.log('④ 속도');
{ const t0 = Date.now(); for (const s of ['받아보신 상품이 어떤 ', '어떤 상품을 받아보셨 ', '받으신 상품( ']) N.talkPick(row(s.repeat(3000))); ok(Date.now() - t0 < 500, (Date.now() - t0) + 'ms'); }
if (process.argv[2]) {
    const D = JSON.parse(fs.readFileSync(process.argv[2], 'utf8')); let diff = [], ans = 0;
    for (const r of D) for (const st of [false, true]) {   // st = 직원 답을 없던 것으로 친 판정까지(알림 나갈 때 기준)
        const x = Object.assign({}, r, { user_id: r.k ? 'kakao:1' : 'u', staff_response: !st && r.sr ? 'x' : null, staff_at: st ? null : r.staff_at });
        if (st && r.bot_response && !r.bot_response.startsWith('[')) ans++;
        if (J(O.talkPick(x)) !== J(N.talkPick(x))) diff.push(r.id);
    }
    console.log(`⑤ 실자료 ${D.length}줄(봇이 글로 답한 줄 ${ans}) · 판정 달라진 줄 ${diff.length} ${diff.join(',')}`); ok(diff.length === 0, '30일 새 알림 0');
}
console.log(`\n결과: 통과 ${pass} · 실패 ${fail}`); process.exit(fail ? 1 : 0);
