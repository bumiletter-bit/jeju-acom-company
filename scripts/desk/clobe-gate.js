// #1401-D 클로브 도구 문지기 — Claude Code PreToolUse 훅(launcher 가 클로브를 붙인 실행에만 --settings 로 걸림)
//   stdin = 훅 입력 JSON({tool_name, …}) · 환경 변수 CLOBE_ALLOW = 이번 지시에 열린 도구 전체 이름(쉼표)
//   통과 = exit 0 · 거절 = exit 2 + stderr 한 줄(모델에게 전달됨) · 🔴 모르면 닫는다(입력을 못 읽음·목록 없음 = 거절)
//   기록 = ~/.akkome/logs/clobe-gate.log (시각 · 지시 번호 · 도구 이름 · 통과/거절 — 인자·응답은 적지 않음)
'use strict';
const fs = require('fs'), os = require('os'), path = require('path');
const PREFIX = 'mcp__clobe__', ANY = 'mcp__';   // 훅은 MCP 도구 전체(mcp__*)에 걸린다 — 서버 이름이 달라져도(설정 파일 열쇠 변형) 목록 밖이면 닫힘
const PREVIEW = PREFIX + 'preview_issue_tax_invoice';
const ISSUANCES = PREFIX + 'get_tax_invoice_issuances', READ_MARK = PREFIX + 'get_my_context';   // 조회 길(대표·조가영)에만 열리는 도구 — 목록에 없으면 발행 길만 열린 지시
const kstDay = now => new Date((now == null ? Date.now() : now) + 9 * 3600000).toISOString().slice(0, 10);

// 발행 길만 열린 지시에서 발급 현황 = 오늘(KST) 하루 · 5줄 이하일 때만(방금 그 건 확인용 — 지난 발급 목록을 훑지 못하게) · 조회 길이 열린 지시는 제한 없음
const ISS_KEYS = ['companyId', 'startDate', 'endDate', 'keyword', 'page', 'size', 'status', 'userQuery'];   // 실물 스키마의 안쪽 칸(그 밖 칸 = 거절)
function narrowIssuances(ti, now) {
    // 실물 꼴 = { input: { … } } 한 겹 — 맨 위 열쇠가 정확히 input 하나일 때만(안 감싼 꼴·맨 위 덧칸 = 거절 · 미끼로 안쪽만 맞추는 길 막음)
    const top = ti && typeof ti === 'object' && !Array.isArray(ti) ? Object.keys(ti) : null;
    if (!top || top.length !== 1 || top[0] !== 'input') return '발급 현황 인자는 { input: { … } } 꼴 하나여야 해요';
    const a = ti.input;
    if (!a || typeof a !== 'object' || Array.isArray(a)) return '발급 현황 인자는 { input: { … } } 꼴 하나여야 해요';
    const bad = Object.keys(a).find(k => !ISS_KEYS.includes(k));
    if (bad) return '발급 현황에 모르는 칸이 있어요';
    const today = kstDay(now);
    if (a.startDate !== today || a.endDate !== today) return `발급 현황은 오늘(${today}) 하루만 볼 수 있어요(startDate = endDate = 오늘)`;
    if (typeof a.size !== 'number' || !Number.isInteger(a.size) || a.size < 1 || a.size > 5) return '발급 현황은 size 5 이하로만 볼 수 있어요';
    if (a.page !== undefined && a.page !== 0) return '발급 현황은 첫 쪽만 볼 수 있어요(page 는 빼거나 0)';
    return null;
}
function decide(toolName, allowCsv, toolInput, now) {
    const name = String(toolName || '');
    if (!name.startsWith(ANY)) return { ok: true, why: 'not-mcp' };   // MCP 가 아닌 도구(Bash·Read 등)는 이 훅의 일이 아님
    const allow = new Set(String(allowCsv || '').split(',').map(s => s.trim()).filter(Boolean));
    if (!allow.size) return { ok: false, why: '이 지시에는 클로브 도구가 열려 있지 않아요' };
    if (allow.has(name) && name === ISSUANCES && !allow.has(READ_MARK)) { const why = narrowIssuances(toolInput, now); if (why) return { ok: false, why }; }
    if (allow.has(name)) return { ok: true, why: 'allow' };
    return { ok: false, why: `클로브 도구 「${name.startsWith(PREFIX) ? name.slice(PREFIX.length) : name}」는 이 지시에 열려 있지 않아요(열린 것만 쓰고, 다른 길로 돌아가지 않습니다)` };   // 이름은 글자 그대로(대소문자·밑줄) 같아야 통과
}
function logLine(name, ok) {
    try {
        const dir = path.join(os.homedir(), '.akkome', 'logs'); fs.mkdirSync(dir, { recursive: true });
        fs.appendFileSync(path.join(dir, 'clobe-gate.log'), `${new Date().toISOString()} #${process.env.CLOBE_ORDER || '-'} ${ok ? 'ALLOW' : 'DENY'} ${name}\n`);
    } catch (_) { /* 기록 실패는 판정에 영향 없음 */ }
}
// 발행 미리보기를 실제로 부른 지시라는 표식(모델이 아니라 문지기가 남김) — launcher 가 「발급」 답을 받을 때 이 표식이 10분 안의 것인지 본다
function markPreview() {
    const id = String(process.env.CLOBE_ORDER || '');
    if (!/^\d+$/.test(id)) return;
    try { const dir = path.join(os.homedir(), '.akkome', 'logs'); fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, `clobe-preview-${id}.json`), JSON.stringify({ at: new Date().toISOString() })); } catch (_) { /* 표식 실패 = 확정이 안 열릴 뿐(닫히는 쪽) */ }
}
if (require.main === module) {
    let buf = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', d => { buf += d; });
    process.stdin.on('end', () => {
        let name = '', input = null;
        try { const j = JSON.parse(buf.replace(/^\uFEFF/, '')); name = String(j.tool_name || ''); input = j.tool_input || null; } catch (_) { name = ''; }   // 앞 BOM 벗김
        if (!name) { logLine('(입력 못 읽음)', false); process.stderr.write('클로브 문지기: 도구 이름을 못 읽어 거절했어요\n'); process.exit(2); }
        const d = decide(name, process.env.CLOBE_ALLOW, input);
        logLine(name, d.ok);
        if (d.ok && name === PREVIEW) markPreview();
        if (d.ok) process.exit(0);
        process.stderr.write(d.why + '\n'); process.exit(2);
    });
}
module.exports = { decide, PREFIX, PREVIEW, ISSUANCES, kstDay };
