// #1401-D 클로브AI(clobe MCP) — 창구가 지시마다 「어느 클로브 도구를 열지」 정하는 곳(순수 계산 · DB·파일·네트워크 0)
//   대표 12/9 낮 결정(#1401-D2): 카드·계좌·자금 조회 = money_users(대표·조가영) / 계산서·현금영수증 조회 + 계산서 발행 = doc_users(대표·조가영·발주컴퓨터)
//     그 밖 직원의 발행 = issue_all(기본 false) 가 true 일 때만(좁힌 발행 길) / 현금영수증 발행 = 클로브에 도구 없음(누구든 「홈택스에서」)
//   구도: 클로브 MCP 는 평소 창구에 붙지 않는다(도구 약 400개 · 대부분 세무대리인용 쓰기).
//     launcher 가 지시마다 plan() 을 물어 null 이 아니면 그 실행 한 번에만 --mcp-config 로 붙이고,
//     허용 도구 이름은 환경 변수 CLOBE_ALLOW 로 넘긴다 → PreToolUse 훅(clobe-gate.js)이 그 이름만 통과·나머지 전부 거절.
//   🔴 이름을 하나씩 적은 목록만 통과(get_ 접두어 통째 허용 금지 · preview_*·download_*·validate_* 도 기본 거절).
//   끄기: agent_office_config 'clobe_desk' {"enabled":false} 또는 줄 없음 = plan() 이 늘 null = launcher 는 종전과 글자 그대로.
'use strict';

const SERVER = 'clobe';   // --mcp-config 에 적는 서버 이름(도구 이름 머리 = mcp__clobe__)
const URL = 'https://api.clobe.ai/mcp';
const PREFIX = 'mcp__' + SERVER + '__';

// 조회 20개(실물 조사 #1401-1 · 우리에게 쓸모 있는 것만 · 환율은 뺌)
const READ = [
    'get_my_context', 'get_scraping_status',
    'get_bank_accounts', 'get_labeled_transactions', 'summarize_bank_transactions', 'get_account_balance_trend',
    'get_card_approvals', 'summarize_card_approvals', 'get_card_purchases', 'get_hometax_card_purchases',
    'get_labeled_card_billing_items', 'summarize_card_billing_items',
    'get_tax_invoices', 'get_tax_invoice_issuances', 'get_cash_receipts',
    'get_monthly_revenue', 'get_cash_flow_statement', 'get_daily_fund_report',
    'get_labels', 'search_business_entities',
];
// 서류 묶음(doc_users): 계산서·발급 내역·현금영수증 조회 + 거래처 찾기 — 카드·계좌·자금 도구는 없음(🔴 get_tax_invoices 응답의 matchedTransactions = 통장 짝 → 서류만 열린 계정 답에 싣지 않기 = 규칙 문장)
const DOC = ['get_my_context', 'get_tax_invoices', 'get_tax_invoice_issuances', 'get_cash_receipts', 'search_business_entities'];
const DOC_RE = /계산서|현금\s*영수증/;
// 발행 길: 미리보기 + (거래처 id 찾기 · 발급 결과 확인 = 발행에 꼭 필요한 조회 2개 · 계좌·카드는 안 열림)
const ISSUE_PREP = ['preview_issue_tax_invoice', 'search_business_entities', 'get_tax_invoice_issuances'];
const ISSUE_GO = 'issue_tax_invoice';   // 「발급」 답이 온 지시에서만
// 받기(하루 1~2번 서버로 넣기): 수집 상태 + 카드 승인 + 계산서
const SYNC = ['get_my_context', 'get_scraping_status', 'get_card_approvals', 'get_tax_invoices', 'get_labeled_transactions', 'get_cash_receipts'];   // #1403 통장 거래(계산서 「확인 전」 손 매칭용 · 잔액·계좌 목록 도구는 안 엶)   // get_my_context = 회사 id(다른 도구의 필수 인자)
const SYNC_HEAD = /^\s*\[클로브 받기\]/;

const squash = s => String(s == null ? '' : s).replace(/\s+/g, '');
// 발행 요청 = 「계산서」 + 발행·발급·끊다 (조회 말투 「발행 내역·발행됐어?」는 뺌)
const ISSUE_RE = /(세금)?계산서.{0,12}(발행|발급|끊어|끊을|떼어|떼줘)|(발행|발급).{0,8}(세금)?계산서/;
const ISSUE_ASK_RE = /(발행|발급)\s*(내역|현황|목록|이력|됐|되었|했|한\s*거|상태|확인)/;
// 조회 = 계좌·카드·계산서·현금영수증·자금 낱말
const READ_RE = /클로브|입금|출금|통장|계좌|잔액|이체\s*내역|카드\s*(내역|승인|매입|사용|결제|청구)|법인\s*카드|계산서|현금\s*영수증|자금|매출\s*(현황|추이)|현금\s*흐름/;
// 확정 답 = 딱 「발급」 한마디(앞뒤 군말 조금) — 긴 글·다른 요청이 섞이면 확정으로 안 본다
const CONFIRM_RE = /^(\[이대로진행\])?(네|예|응|넵)?[,.]?발급(해|해줘|해주세요|합니다|할게요|진행)?[.!~]*$/;

const isIssueAsk = t => { const s = squash(t); return ISSUE_RE.test(s) && !ISSUE_ASK_RE.test(String(t || '')); };
const isReadAsk = t => READ_RE.test(String(t || ''));
const isDocAsk = t => DOC_RE.test(String(t || ''));
const isConfirm = t => CONFIRM_RE.test(squash(t));
// 받기 말 = (카드|계산서|클로브) + (가져와|가져오|받아 와|받기) · 보는 말(보여·알려·조회·확인·얼마·몇)이 섞이면 받기가 아님(애매하면 조회 길)
const SYNC_ASK_RE = /(카드|계산서|클로브).{0,20}(가져와|가져오|받아와|받기)/, SYNC_NOT_RE = /보여|알려|조회|확인|얼마|몇|찾아|통장|계좌|입금|출금|잔액/;
const isSyncAsk = t => { const q = squash(t); return q.length <= 60 && SYNC_ASK_RE.test(q) && !SYNC_NOT_RE.test(q); };

// 계정 번호 = 숫자형이거나 숫자만 든 글자이고 양의 정수일 때만(아니면 0 = 어느 목록에도 안 맞음)
const idOf = v => { const ok = typeof v === 'number' || (typeof v === 'string' && /^[0-9]+$/.test(v)); const n = ok ? Number(v) : 0; return Number.isInteger(n) && n > 0 ? n : 0; };
function settings(cfg) {
    const c = cfg && typeof cfg === 'object' ? cfg : {};
    const idsOf = v => Array.isArray(v) ? v.map(idOf).filter(n => n > 0) : null;   // null·""·true·소수·음수는 버림(0·1 로 바뀌어 섞이지 않게)
    const money = idsOf(c.money_users) || idsOf(c.read_users) || [1];   // 안 적으면 대표(id 1)만 · 옛 이름 read_users 도 읽음
    const doc = idsOf(c.doc_users) || [1];
    return {
        enabled: c.enabled === true,            // 기본 꺼짐(줄 없음 = 꺼짐)
        read: c.read !== false,                 // 조회 길
        issue: c.issue !== false,               // 발행 길
        sync: c.sync !== false,                 // 받기 길
        money_users: new Set(money),            // 조회 20개 전부(카드·계좌·자금 포함)
        doc_users: new Set([...doc, ...money]), // 서류 묶음 + 발행(money 계정은 늘 포함)
        issue_all: c.issue_all === true,        // 그 밖 직원도 발행 길(좁힌 것) — 기본 false
        mcp_config: typeof c.mcp_config === 'string' && c.mcp_config ? c.mcp_config : null,   // 나스의 --mcp-config 파일 경로(없으면 launcher 기본값)
    };
}

// order = { content, created_by_id } · ctx = { ancestors: [앞 지시 글(가까운 것부터)], parentAsked: 바로 앞 지시가 되묻기(질문)로 끝났나, parentPreview: 바로 앞 지시에서 발행 미리보기를 실제로 불렀고 10분 안인가(문지기 표식) }
// → null(클로브 안 붙임 = 종전 그대로) | { lane, tools:[도구 짧은 이름], why }
function plan(cfg, order, ctx) {
    const s = settings(cfg);
    if (!s.enabled || !order) return null;
    const text = String(order.content || '');
    if (/^\s*\[(?!클로브 받기\]|이대로 진행\])/.test(text)) return null;   // 화면이 만든 지시(「[최종발주 메모 읽기]」 등)·[VM]·[검증469] 에는 안 붙임
    const anc = (ctx && Array.isArray(ctx.ancestors) ? ctx.ancestors : []).map(String);
    const uid = idOf(order.created_by_id);   // 작성자 없음·0·이상한 값 = 계정 판정 전부 false
    const canRead = uid > 0 && s.money_users.has(uid), canDoc = uid > 0 && s.doc_users.has(uid);
    const set = new Set(); const lanes = [];

    if (SYNC_HEAD.test(text)) {
        if (!s.sync || !canRead) return null;
        return { lane: 'sync', tools: SYNC.slice(), why: '클로브 받기' };
    }
    // 머리 없이 「카드 내역 가져와」「계산서 받아 와」(money 계정) = 받기 길(응답 원문 훅이 걸려야 넣을 수 있음 · #1401-D4) — 보여 줘·알려 줘·조회·발행이 섞이면 종전 길
    if (s.sync && canRead && isSyncAsk(text) && !isIssueAsk(text)) return { lane: 'sync', tools: SYNC.slice(), why: '클로브 받기(말로)' };
    // 발행 길 — 이 지시가 발행 요청이거나, 같은 채팅 앞쪽에 발행 요청이 있었음
    const issueNow = isIssueAsk(text), issueBefore = anc.some(isIssueAsk);
    if (s.issue && issueNow && !canDoc && !s.issue_all) return { lane: 'deny', tools: [], deny: 'issue', why: '발행 권한 없는 계정' };   // 클로브 안 붙임 + 안내 쪽지만
    if (s.issue && (issueNow || issueBefore) && (canDoc || s.issue_all)) {
        ISSUE_PREP.forEach(t => set.add(t)); lanes.push('issue');
        if (canDoc) DOC.forEach(t => set.add(t));   // 서류 계정 = 발급 내역 제한 없음(get_my_context 가 열려 문지기가 안 좁힘) · 그 밖 직원(issue_all) = 좁힌 길
        // 확정 도구 = 「발급」 한마디 답 + 앞쪽에 발행 요청 + 바로 앞 지시가 되묻기였고 + 그 지시에서 미리보기를 실제로 부른 표식이 10분 안일 때만(아무 되묻기 뒤 「발급」은 닫힘)
        if (!issueNow && issueBefore && isConfirm(text) && ctx && ctx.parentAsked === true && ctx.parentPreview === true) { set.add(ISSUE_GO); lanes.push('go'); }
    }
    // 조회 길 — 허용 계정만 · 이 지시나 같은 채팅 앞쪽에 조회 낱말
    if (s.read && canRead && (isReadAsk(text) || anc.some(isReadAsk))) { READ.forEach(t => set.add(t)); lanes.push('read'); }
    // 서류 조회 길 — 서류 계정(카드·계좌 권한 없는 계정)이 계산서·현금영수증을 물을 때
    else if (s.read && canDoc && !canRead && (isDocAsk(text) || anc.some(isDocAsk))) { DOC.forEach(t => set.add(t)); lanes.push('doc'); }
    if (!set.size) return null;
    return { lane: lanes.join('+'), tools: [...set], why: '클로브 ' + lanes.join('+') };
}

const allowEnv = p => (p && p.tools ? p.tools : []).map(t => PREFIX + t).join(',');
// 훅 설정(--settings 로 그 실행에만) — 클로브 도구를 부를 때마다 clobe-gate.js 가 허용 목록을 본다(권한 건너뛰기 모드에서도 훅은 돈다)
function hookSettings(gatePath, nodePath, rawPath) {
    const h = { PreToolUse: [{ matcher: 'mcp__.*', hooks: [{ type: 'command', command: `"${nodePath || 'node'}" "${gatePath}"`, timeout: 10 }] }] };
    if (rawPath) h.PostToolUse = [{ matcher: require('./clobe-raw').MATCHER, hooks: [{ type: 'command', command: `"${nodePath || 'node'}" "${rawPath}"`, timeout: 20 }] }];   // 받기 길만 — 응답 원문을 폴더에 받아 둠(#1401-D4)
    return { hooks: h };
}
// claude 실행 인자(그 실행 한 번) — 클로브만 붙이고(다른 MCP 0) 훅을 건다 · 훅 설정은 파일로 넘긴다(명령줄 따옴표 깨짐 방지 · launcher 가 hookSettings() 를 그 파일에 씀)
function cliArgs(p, opt) {
    if (!p) return [];
    return ['--mcp-config', opt.mcpConfig, '--strict-mcp-config', '--settings', opt.settingsFile];
}
const mcpConfigJson = () => ({ mcpServers: { [SERVER]: { type: 'http', url: URL } } });
const failNote = why => `<클로브>\n클로브 문지기 확인에 실패해(${why}) 이 지시에는 클로브AI 를 붙이지 않았습니다. 클로브 조회·발행은 하지 말고(다른 길로 돌아가지 않는다) 답에 「클로브 문지기 확인 실패 — 대표에게」 한 줄을 적습니다.\n</클로브>\n`;
const denyNote = () => '<클로브>\n이 계정에는 클로브AI 계산서 발행이 열려 있지 않아 클로브를 붙이지 않았습니다. 발행·조회를 다른 길로 하지 말고 답에 「계산서 발행은 대표·조가영 과장·발주컴퓨터 계정에서 요청해 주세요」 한 줄만 적습니다.\n</클로브>\n';
// 지시문 끝에 붙는 쪽지 — 창구가 무엇이 열렸는지 알게(나머지는 불러도 거절됨)
function note(p) {
    if (!p) return '';
    const go = p.tools.includes(ISSUE_GO);
    return `<클로브>\n이 지시에는 클로브AI 도구가 붙어 있습니다(lane ${p.lane}). 열린 도구(${PREFIX}…): ${p.tools.join(' · ')}\n`
        + '이 밖의 클로브 도구는 불러도 거절됩니다(다른 길로 돌아가지 않는다 · curl·토큰 파일 읽기 금지). 먼저 node scripts/desk/kb.js "클로브AI" 로 업무지식 그 절을 읽고 그대로.\n'
        + (p.lane.includes('issue') ? (go ? '요청한 분이 「발급」이라 답한 지시입니다 — 앞 카드와 같은 값으로 미리보기를 다시 받고 그 previewId 로 확정 1회.\n' : '발행 확정 도구는 아직 닫혀 있습니다 — 미리보기 카드로 되묻기까지만.\n') : '')
        + (!p.tools.includes('get_bank_accounts') && p.tools.includes('get_tax_invoices') ? '🔴 이 계정은 서류(계산서·현금영수증)만 열려 있습니다 — 계산서 응답의 matchedTransactions(통장 입출금 짝)·계좌·카드 자료는 답에 싣지 않습니다. 통장·카드 질문에는 「카드·계좌 조회는 대표·조가영 과장 계정에서만 됩니다」 한 줄.\n' : '')
        + 'userQuery 인자에는 손님·거래처 이름·번호를 넣지 않습니다(「계좌 조회」처럼 일의 종류만).\n</클로브>\n';
}

module.exports = { SERVER, URL, PREFIX, READ, DOC, denyNote, isDocAsk, ISSUE_PREP, ISSUE_GO, SYNC, SYNC_HEAD, settings, plan, isIssueAsk, isReadAsk, isConfirm, allowEnv, hookSettings, failNote, PREVIEW_MIN: 10, MCP_OUT: '60000', cliArgs, mcpConfigJson, note };
