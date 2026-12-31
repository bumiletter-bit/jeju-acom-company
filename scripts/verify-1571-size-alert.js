// #1571 검증 — 톡톡봇이 「사이즈 지정」 시나리오로 지정을 약속한 답 = talkPick 🟥 메모 필요(봇 줄 + 「→ 발주 메모함에 넣기」)
//   실행: node scripts/verify-1571-size-alert.js [--rows 파일.json] [--show]
//     기본 = 실DB message_logs 최근 45일 · scenario_name LIKE '%사이즈 지정%' 를 SELECT 만(읽기 전용 · 쓰기 0 · 발송 0)
//     --rows = q.js 출력 JSON(data 배열)을 대신 씀 · --show = 새로 잡힌 줄의 봇 약속 문장(손님 글은 안 찍음)
//   #1571 배포 직전(97fe213~1 · 고정 = HEAD 가 #1571 을 품은 뒤에도 같은 비교)의 server.js 와 지금 server.js 에서 「const TALKTALK_REQUEST_RE」 ~ talkBlock 끝 구간을 떼어 같은 입력으로 비교한다.
//   직원 답 칸(staff_response·staff_at)은 비우고 넣는다 = 알림 틱이 그 줄을 집는 순간(직원 답 전)과 같게.
const path = require('path'); const fs = require('fs'); const { execSync } = require('child_process');
const ROOT = path.join(__dirname, '..');
let pass = 0, fail = 0;
const ok = (c, n, d) => { c ? pass++ : fail++; console.log((c ? '  ✅ ' : '  ❌ ') + n + (d != null && !c ? ' — ' + String(d).slice(0, 600) : '')); };
const norm = s => s.replace(/\r\n/g, '\n');
function region(src) {
    const s = norm(src); const a = s.indexOf('const TALKTALK_REQUEST_RE'); const b0 = s.indexOf('function talkBlock(', a); const b = s.indexOf('\n}\n', b0) + 2;
    if (a < 0 || b0 < 0) throw new Error('구간 없음');
    return new Function('notifyTelegram', s.slice(a, b) + '\nreturn { talkPick, talkBlock, sizePromise: typeof sizePromise === "function" ? sizePromise : null };')(async () => 'sent');
}
async function loadRows() {
    const i = process.argv.indexOf('--rows');
    if (i > 0) return JSON.parse(fs.readFileSync(process.argv[i + 1], 'utf8')).data;
    const out = execSync(`node scripts/desk/q.js "SELECT id, user_id, message, bot_response, item, response_source, scenario_name FROM message_logs WHERE received_at > now() - interval '45 days' AND scenario_name LIKE '%사이즈 지정%' ORDER BY id"`, { cwd: ROOT, maxBuffer: 64 << 20 }).toString('utf8');
    return JSON.parse(out).data;
}
(async () => {
    const O = region(execSync('git show 97fe213~1:server.js', { cwd: ROOT, maxBuffer: 64 << 20 }).toString('utf8'));
    const N = region(fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8'));
    const show = process.argv.includes('--show');

    console.log('① 꼴 단위(가짜 줄)');
    const row = (br, o) => Object.assign({ id: 1, user_id: 'u1', message: '안녕하세요', bot_response: br, response_source: 'ai', scenario_name: '사이즈 지정(감귤·만감류 전용)' }, o || {});
    const memoPick = { mode: 'memo', botLine: true, memo: true };
    const J = x => JSON.stringify(x);
    for (const br of ['요청하신 사이즈로 지정해드릴게요! 다만 사이즈(2S·S·M) 지정은 가정용 귤 로얄과에서만 가능해요.',
        '주문하신 상품이 가정용 로얄과라면 요청하신 M사이즈로 지정해 발송 전에 반영해드릴게요!',
        '요청하신 2S사이즈(골프공 전후 크기, 고당도 선호 시 추천)로 지정해드릴게요!',
        '요청하신 대로 로얄과 M사이즈(종이컵 위에 걸리는 크기) 위주로 지정해서 보내드리겠습니다!',
        '로얄과(2S~M) 구매하신 거라면 요청하신 M사이즈로 맞춰서 보내드릴게요!',
        '주문하신(또는 주문하실) 상품이 가정용 로얄과라면 2S사이즈로 지정해 꼼꼼히 선별해서 보내드릴게요!',
        '가정용 로얄과(2S~M)라면 요청하신 S사이즈로 균일하게 담아 발송해드릴게요!'])
        ok(J(N.talkPick(row(br))) === J(memoPick) && O.talkPick(row(br)) === null, '약속 = 새 memo · 옛 null: ' + br.slice(0, 40));
    for (const br of ['🍊 사이즈(2S·S·M) 지정은 가정용 귤 로얄과만 가능해요. ※ 소과·중대과·못난이·선물용 귤은 사이즈 지정이 어려운 점 양해 부탁드려요.',
        '✏️ 가정용 로얄과는 사이즈 지정이 가능하니, 주문하실 때 배송메세지에 "예시) M사이즈로"처럼 남겨주시면 요청하신 사이즈로 맞춰 보내드릴게요.',
        '작은 귤(2S)은 빼고 좀 더 큰 사이즈로 받으시려면 M사이즈로 지정해드릴게요.',
        '그 안에서 더 작은 크기를 추가 지정해드리기는 어려운 점 양해 부탁드려요.',
        '이대로 가정용 로얄과 기준으로 2S 지정해서 진행해드릴까요?',
        '별도 요청이 없으면 2S·S·M 중 한 사이즈로 균일하게 담아 보내드릴게요.'])
        ok(N.talkPick(row(br)) === null, '안내·거절·구매 전·물음 = null: ' + br.slice(0, 40));
    const P = '요청하신 S사이즈로 지정해드릴게요!';
    ok(N.talkPick(row(P, { user_id: 'mall:abc' })) === null, '자사몰 챗 = 알림 없음 그대로');
    ok(N.talkPick(row(P, { scenario_name: '맛/품질 불만' })) === null, '시나리오에 「사이즈 지정」 없음 = 안 잡음');
    ok(N.talkPick(row(P, { response_source: 'scenario' })) === null, 'response_source ai 아님 = 안 잡음');
    ok(N.talkPick(row(P, { staff_response: '네' })) === null && N.talkPick(row('[SKIP-무응답]')) === null, '직원 답 달린 줄·봇 미답변 줄 = 종전대로 null');
    { const b = N.talkBlock('톡톡', N.talkPick(row(P)), '사이즈 S로 보내주세요', P, { id: 9, at: '12/31 21:46' });
      ok(b.startsWith('🟥 <b>메모 필요</b> · 톡톡 답변완료\n톡톡 #9 · 12/31 21:46') && b.endsWith('<b>→ 에이전트 오피스 › 발주 메모함에 넣기</b>') && b.includes('<b>봇:</b>'), '알림 글 = 🟥 메모 필요 · 봇 줄 · 꼬리', b); }

    console.log('② 실자료(최근 45일 · 「사이즈 지정」 시나리오)');
    const rows = await loadRows();
    let same = 0, diff = 0, newly = [], stillNull = 0, changedOld = [];
    for (const r0 of rows) {
        const r = Object.assign({}, r0, { staff_response: null, staff_at: null });
        const a = O.talkPick(r), b = N.talkPick(r);
        if (a) { if (J(a) === J(b)) same++; else changedOld.push(r.id); continue; }
        if (b) { newly.push(r); diff++; } else stillNull++;
    }
    console.log(`  실자료 ${rows.length}건 · 옛 알림 ${same + changedOld.length}건 · 옛 없음 ${newly.length + stillNull}건 → 새로 알림 ${newly.length}건 / 그대로 없음 ${stillNull}건`);
    ok(changedOld.length === 0, `옛에 알림이던 ${same + changedOld.length}건 = 판정 객체 글자 같음`, changedOld.join(','));
    ok(newly.every(r => J(N.talkPick(Object.assign({}, r, { staff_response: null, staff_at: null }))) === J(memoPick)), '새로 잡힌 건 전부 { mode:memo, botLine, memo }');
    const has12033 = rows.some(r => Number(r.id) === 12033);
    ok(!has12033 || newly.some(r => Number(r.id) === 12033), '12033(12/31 21:46) = memo 로 잡힘' + (has12033 ? '' : ' (기간 밖 · 건너뜀)'));
    console.log('  새로 알림 줄 번호: ' + newly.map(r => r.id).join(', '));
    if (show) for (const r of newly) {
        const s = String(r.bot_response).split(/(?<=[.!?])\s+|\n+/).filter(x => /(?:지정|맞춰)/.test(x) && /드릴게요|드리겠습니다/.test(x));
        console.log('   #' + r.id + ' | ' + s.join(' / ').replace(/\d{10,}/g, '…').slice(0, 200));
    }
    console.log(`\n${pass}/${pass + fail} 통과`);
    process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
