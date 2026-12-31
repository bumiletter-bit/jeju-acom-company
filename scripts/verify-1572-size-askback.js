// #1572 검증 — 봇이 「사이즈 지정」 시나리오로 되물은 뒤(「…해드릴까요?」) 손님이 30분 안에 다시 보낸 글([쿨다운-무응답]) = askbackPick 🟥 메모 필요 한 통
//   실행: node scripts/verify-1572-size-askback.js [--rows 파일.json] [--show]
//     기본 = 실DB message_logs 최근 45일 쿨다운 줄 가운데 「맨 끝 쿨다운 아닌 앞 줄 = 사이즈 지정 ai 답」인 줄만 SELECT(읽기 전용 · 쓰기 0 · 발송 0)
//       (그 밖 쿨다운 줄은 askbackPick 이 앞 답 조건에서 늘 null = 볼 필요 없음) · 줄마다 그 손님 앞 40분 줄을 같이 받음(틱 SQL 과 같은 범위)
//     --rows = q.js 출력 JSON 을 대신 씀 · --show = 새로 잡힌 줄 번호와 봇의 되물음 문장(손님 글은 안 찍음)
//   지금 server.js 의 「const TALKTALK_REQUEST_RE」 ~ talkBlock 끝 구간을 떼어 씀 · 직원 답 칸은 비우고 넣음(틱이 집는 순간과 같게)
const path = require('path'); const fs = require('fs'); const { execSync } = require('child_process');
const ROOT = path.join(__dirname, '..');
let pass = 0, fail = 0;
const ok = (c, n, d) => { c ? pass++ : fail++; console.log((c ? '  ✅ ' : '  ❌ ') + n + (d != null && !c ? ' — ' + String(d).slice(0, 600) : '')); };
const J = x => JSON.stringify(x);
function region(src) {
    const s = src.replace(/\r\n/g, '\n'); const a = s.indexOf('const TALKTALK_REQUEST_RE'); const b0 = s.indexOf('function talkBlock(', a); const b = s.indexOf('\n}\n', b0) + 2;
    if (a < 0 || b0 < 0) throw new Error('구간 없음');
    return new Function('notifyTelegram', s.slice(a, b) + '\nreturn { talkPick, talkBlock, askbackPick: typeof askbackPick === "function" ? askbackPick : null };')(async () => 'sent');
}
const SQL = `SELECT c.id, c.user_id, c.message, c.bot_response, c.response_source, c.scenario_name,
  (SELECT json_agg(json_build_object('id', p.id, 'user_id', p.user_id, 'message', p.message, 'bot_response', p.bot_response, 'response_source', p.response_source, 'scenario_name', p.scenario_name) ORDER BY p.id)
     FROM message_logs p WHERE p.user_id = c.user_id AND p.id < c.id AND p.received_at >= c.received_at - interval '40 minutes') AS prior
FROM message_logs c
JOIN LATERAL (SELECT q.response_source, q.scenario_name FROM message_logs q WHERE q.user_id = c.user_id AND q.id < c.id AND q.bot_response IS DISTINCT FROM '[쿨다운-무응답]' ORDER BY q.id DESC LIMIT 1) a ON true
WHERE c.received_at > now() - interval '45 days' AND c.bot_response = '[쿨다운-무응답]' AND a.response_source = 'ai' AND a.scenario_name LIKE '%사이즈 지정%'
ORDER BY c.id`;
function loadRows() {
    const i = process.argv.indexOf('--rows');
    if (i > 0) return JSON.parse(fs.readFileSync(process.argv[i + 1], 'utf8')).data;
    const tmp = path.join(require('os').tmpdir(), 'v1572-' + process.pid + '.sql'); fs.writeFileSync(tmp, SQL);
    try { const j = JSON.parse(execSync(`node scripts/desk/q.js --file "${tmp}"`, { cwd: ROOT, maxBuffer: 64 << 20 }).toString('utf8')); if (j.cut) throw new Error('300줄 넘음 — 기간을 나눠 다시'); return j.data; }
    finally { try { fs.unlinkSync(tmp); } catch (e) { } }
}
(() => {
    const N = region(fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8'));
    ok(typeof N.askbackPick === 'function', 'askbackPick 이 talkPick 구간 안에 있음');
    const memo = { mode: 'memo', botLine: true, memo: true };
    const ASK = '요청해주신대로 2S와 S를 섞어서(M 제외) 담아 발송해드리는 걸로 진행해드릴까요? 편하게 답변 주시면 확인 후 처리해드리겠습니다!';
    const A = (o) => Object.assign({ id: 100, user_id: 'u1', message: '사이즈 섞어 주세요', bot_response: ASK, response_source: 'ai', scenario_name: '사이즈 지정(감귤 전용)' }, o || {});
    const C = (id, msg, o) => Object.assign({ id, user_id: 'u1', message: msg, bot_response: '[쿨다운-무응답]' }, o || {});
    const P = (h, prior) => N.askbackPick(h, prior);

    console.log('① 꼴 단위(가짜 줄)');
    for (const m of ['네, 감사합니다.', '넵', '그렇게 해주세요', 'S로요', '2s로 부탁 드립니다^^', 'S.M혼합으로 해주시면 감사드리겠습니다'])
        { const r = P(C(101, m), [A()]); ok(r && J(r.pick) === J(memo) && r.botAnswer === ASK, '되물음 뒤 답 = memo · 봇 = 앞 답: ' + m); }
    for (const m of ['감사합니다', '이 상품을 문의합니다.', '언제 도착하나요?'])
        ok(P(C(101, m), [A()]) === null, '사이즈와 무관한 글 = null: ' + m);
    ok(P(C(102, '넵, 감사합니다.'), [A(), C(101, '네, 감사합니다.')]) === null, '같은 되물음 뒤 두 번째 답 = null(한 통만)');
    ok(J((P(C(102, '네 S로요'), [A(), C(101, '감사합니다')]) || {}).pick) === J(memo), '앞 쿨다운 줄이 안 걸렸으면 다음 답이 잡힘');
    ok(P(C(101, '네'), [A({ bot_response: '요청하신 S사이즈로 지정해드릴게요! 다른 문의 있으실까요?' })]) === null, '앞 답이 이미 알림(#1571 약속) = null(두 번 안 감)');
    ok(P(C(101, '네'), [A({ bot_response: '사이즈(2S·S·M) 지정은 가정용 귤 로얄과만 가능해요.' })]) === null, '앞 답에 되물음 없음 = null');
    ok(P(C(101, '네'), [A({ scenario_name: '배송 문의' })]) === null && P(C(101, '네'), [A({ response_source: 'scenario' })]) === null, '앞 답이 사이즈 지정 ai 답 아님 = null');
    ok(P(C(101, '네'), [A({ staff_at: '2026-12-22T13:00:00Z' })]) === null && P(C(102, '네'), [A(), C(101, '감사', { staff_response: '네' })]) === null && P(C(102, '네'), [A(), { id: 101, user_id: 'u1', message: '', bot_response: '[직원응답]' }]) === null, '직원이 이미 답함 = null');
    ok(P(C(101, '네', { staff_at: 'x' }), [A()]) === null, '이 줄에 직원 답 = null');
    ok(P(C(101, '네', { user_id: 'mall:u1' }), [A({ user_id: 'mall:u1' })]) === null, '자사몰 챗 = null');
    ok(P(C(101, '네'), []) === null && P(C(101, '네'), [C(99, 'S요')]) === null, '40분 안에 앞 답 없음 = null');
    ok(P(Object.assign(C(101, '네'), { bot_response: '[SKIP-무응답]' }), [A()]) === null, '쿨다운 줄이 아니면 askbackPick 은 null(종전 talkPick 몫)');
    ok(N.talkPick(C(101, '네')) === null, 'talkPick 자체는 쿨다운 줄에 종전대로 null');
    { const r = P(C(101, '네, 감사합니다.'), [A()]); const b = N.talkBlock('톡톡', r.pick, '네, 감사합니다.', r.botAnswer, { id: 101, at: '12/22 13:01' });
      ok(b.startsWith('🟥 <b>메모 필요</b> · 톡톡 답변완료\n톡톡 #101 · 12/22 13:01') && b.includes('<b>손님:</b>') && b.includes('<b>봇:</b>') && b.includes('진행해드릴까요') && b.endsWith('<b>→ 에이전트 오피스 › 발주 메모함에 넣기</b>'), '알림 글 = 손님 새 글 + 봇 앞 답 + 꼬리', b); }

    console.log('② 실자료(최근 45일 · 사이즈 지정 ai 답 뒤 쿨다운 줄)');
    const rows = loadRows(); const blank = x => Object.assign({}, x, { staff_response: null, staff_at: null });
    const hit = [];
    for (const r of rows) { const ab = N.askbackPick(blank(r), (r.prior || []).map(blank)); if (ab) hit.push({ r, ab }); }
    console.log(`  후보 쿨다운 줄 ${rows.length}건 → 새로 알림 ${hit.length}건: ${hit.map(x => x.r.id).join(', ')}`);
    ok(hit.every(x => J(x.ab.pick) === J(memo)), '새로 잡힌 건 전부 { mode:memo, botLine, memo }');
    const ids = new Set(hit.map(x => Number(x.r.id)));
    const inRange = id => rows.some(r => Number(r.id) === id);
    for (const [yes, no] of [[7263, [7264, 7265]], [10938, [10939]], [11138, [11172]]]) {
        if (!inRange(yes)) { console.log(`  (· ${yes} 은 45일 밖 · 건너뜀)`); continue; }
        ok(ids.has(yes) && no.every(n => !ids.has(n)), `실례 ${yes} 잡힘 · ${no.join('·')} 안 잡힘(중복 0)`);
    }
    const perAnchor = new Map(); for (const x of hit) { const k = x.ab.botAnswer; perAnchor.set(k, (perAnchor.get(k) || 0) + 1); }
    ok([...perAnchor.values()].every(n => n === 1), '봇 앞 답 하나에 알림 한 통');
    if (process.argv.includes('--show')) for (const x of hit) console.log('   #' + x.r.id + ' | ' + String(x.ab.botAnswer).split(/(?<=[.!?])\s+|\n+/).filter(s => /\?/.test(s)).join(' / ').slice(0, 200));
    console.log(`\n${pass}/${pass + fail} 통과`);
    process.exit(fail ? 1 : 0);
})();
