// #1401-D 검증 — 클로브AI 창구 쪽(scripts/desk/clobe.js · clobe-gate.js · clobe-push.js · launcher.js 의 clobePlanFor·runDesk 인자)
//   실DB·실AI·클로브·서버 호출 0: DB = 가짜 pool · claude = 가로챈 spawn(인자·환경만 봄) · 서버 = 가짜 fetch
//   실행: node scripts/verify-1401-clobe-desk.js   (서버 받기 쪽 검증 = scripts/verify-1401-clobe.js · 워커3 것 · 다른 파일)
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), cp = require('child_process');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'v1401-'));
process.env.USERPROFILE = process.env.HOME = TMP;
process.env.DESK_LOG = path.join(TMP, 'l.log'); process.env.AKKOME_CLAUDE_EXE = process.execPath;
delete process.env.CLOBE_ALLOW; delete process.env.CLOBE_ORDER; delete process.env.CLOBE_DESK_TOKEN; delete process.env.CLOBE_DESK_API;
let pass = 0, fail = 0;
const ok = (c, m) => { c ? pass++ : fail++; console.log((c ? '  ✅ ' : '  ❌ ') + m); };
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const clobe = require('./desk/clobe'), gate = require('./desk/clobe-gate'), push = require('./desk/clobe-push');
const P = clobe.PREFIX, ON = { enabled: true, money_users: [1, 7], doc_users: [1, 7, 10], issue_all: true };   // issue_all 켠 꼴(그 밖 직원도 좁힌 발행 길) · 끈 꼴은 ④-2
const names = p => p ? p.tools.slice().sort() : null;
const READ = clobe.READ.slice().sort(), PREP = clobe.ISSUE_PREP.slice().sort();

(async () => {
    console.log('① 목록 꼴');
    ok(clobe.READ.length === 20 && new Set(clobe.READ).size === 20, '조회 도구 = 이름 20개(겹침 0)');
    ok(clobe.READ.every(t => /^(get_|summarize_|search_)[a-z_]+$/.test(t)), '조회 목록 = 전부 낱개 이름(와일드카드·접두어 꼴 0)');
    const all = [...clobe.READ, ...clobe.ISSUE_PREP, clobe.ISSUE_GO, ...clobe.SYNC];
    ok(!all.some(t => /^(issue_tax_invoices|issue_modified|request_|cancel_|register_|upsert_|bulk_|label_|delete_|add_|create_|update_|complete_|settle_|link_|save_|run_|send_|submit_|invite_|download_|validate_|patch_|apply_|import_|export_|refresh_)/.test(t)), '쓰기·전송·여러 건·수정발급·download·validate 이름 0');
    ok(all.filter(t => t.startsWith('preview_')).join() === 'preview_issue_tax_invoice', 'preview_ 는 preview_issue_tax_invoice 하나뿐');
    ok(all.filter(t => t.startsWith('issue_')).join() === 'issue_tax_invoice', 'issue_ 는 issue_tax_invoice 하나뿐');
    ok(clobe.SYNC.every(t => clobe.READ.includes(t)), '받기 도구 ⊂ 조회 목록');

    console.log('② 꺼짐 = 아무것도 안 붙음');
    const o = (content, uid) => ({ id: 1, content, created_by_id: uid });
    ok(clobe.plan(null, o('오늘 입금 내역 보여줘', 1), {}) === null, '설정 줄 없음 → null');
    ok(clobe.plan({ enabled: false, read_users: [1] }, o('오늘 입금 내역 보여줘', 1), {}) === null, 'enabled false → null');
    ok(clobe.plan({ read_users: [1] }, o('계산서 발행해 줘', 1), {}) === null, 'enabled 칸 없음 → null');
    ok(clobe.plan({ enabled: 'true' }, o('계산서 발행해 줘', 1), {}) === null, 'enabled 가 글자 "true" → null(참 값만)');

    console.log('③ 조회 = 대표·조가영만');
    ok(eq(names(clobe.plan(ON, o('오늘 ○○ 입금됐어?', 1), {})), READ), '대표(1) 입금 조회 → 조회 20개');
    ok(eq(names(clobe.plan(ON, o('카드 내역 보여 줘', 7), {})), READ), '조가영(7) 카드 내역 → 조회 20개');
    ok(clobe.plan(ON, o('오늘 ○○ 입금됐어?', 3), {}) === null, '직원(3) 입금 조회 → null(클로브 안 붙음)');
    ok(clobe.plan(ON, o('카드 내역 가져와', 10), {}) === null, '발주컴퓨터(10) → null');
    ok(clobe.plan(ON, o('통장 잔액 알려줘', null), {}) === null, '계정 없음 → null');
    ok(clobe.plan({ enabled: true }, o('통장 잔액', 7), {}) === null, 'read_users 안 적으면 대표(1)만 = 7 은 null');
    ok(eq(names(clobe.plan({ enabled: true }, o('통장 잔액', 1), {})), READ), 'read_users 안 적어도 대표(1)는 됨');
    ok(clobe.plan(ON, o('타이벡 3kg 가격 알려줘', 1), {}) === null, '대표여도 조회 낱말 없으면 null(평소 지시 = 종전 그대로)');
    ok(eq(names(clobe.plan(ON, o('그럼 어제는?', 1), { ancestors: ['통장 입금 내역 보여줘'] })), READ), '대표 이어서 지시(앞에 조회 낱말) → 조회');
    ok(clobe.plan(ON, o('그럼 어제는?', 3), { ancestors: ['통장 입금 내역 보여줘'] }) === null, '직원 이어서 지시 → null');
    ok(clobe.plan(Object.assign({}, ON, { read: false }), o('통장 잔액', 1), {}) === null, 'read false → 조회 길 닫힘');
    ok(!clobe.plan(ON, o('통장 잔액', 1), {}).tools.some(t => /^(preview_|issue_)/.test(t)), '조회 길에 발행 도구 0');

    console.log('④ 발행 = 누구나 · 확정은 「발급」 답에서만');
    const a1 = clobe.plan(ON, o('○○상회에 계산서 발행해 줘 감귤 10박스 30만원', 3), {});
    ok(eq(names(a1), PREP), '직원 발행 요청 → 미리보기 + 거래처 찾기 + 발급 현황 3개만');
    ok(!a1.tools.includes('issue_tax_invoice'), '첫 요청에 확정 도구 없음');
    ok(!a1.tools.some(t => /bank|card|cash|fund|revenue|label|transactions/.test(t)), '직원 발행 길에 계좌·카드·자금 도구 0');
    const chain = { ancestors: ['[미리보기 답]', '○○상회에 계산서 발행해 줘 감귤 10박스 30만원'], parentAsked: true, parentPreview: true };
    for (const t of ['발급', '발급해', '네 발급', '발급해줘', '발급해 주세요', '[이대로 진행] 발급', '응 발급!']) ok(clobe.plan(ON, o(t, 3), chain).tools.includes('issue_tax_invoice'), `「${t}」 + 앞 되묻기 → 확정 도구 열림`);
    for (const t of ['응', '네', '진행해', '발급하지 마', '발급 말고 금액 40만원으로', '발급 취소', '발급 내역 보여줘', '금액 바꿔서 발급', '발급해 그리고 통장도 보여줘', '재발급']) { const p = clobe.plan(ON, o(t, 3), chain); ok(p && !p.tools.includes('issue_tax_invoice'), `「${t}」 → 확정 도구 닫힘(미리보기까지만)`); }
    ok(!clobe.plan(ON, o('발급', 3), Object.assign({}, chain, { parentAsked: false })).tools.includes('issue_tax_invoice'), '바로 앞이 되묻기가 아니면 「발급」이어도 닫힘');
    ok(!clobe.plan(ON, o('발급', 3), Object.assign({}, chain, { parentPreview: false })).tools.includes('issue_tax_invoice'), '앞 되묻기에 미리보기 표식이 없으면 「발급」이어도 닫힘(아무 되묻기 뒤 발급 X)');
    ok(!clobe.plan(ON, o('[이대로 진행] 발급', 3), Object.assign({}, chain, { parentPreview: false })).tools.includes('issue_tax_invoice'), '「[이대로 진행] 발급」도 표식 없으면 닫힘');
    ok(clobe.plan(ON, o('발급', 3), { ancestors: ['타이벡 가격 알려줘'], parentAsked: true, parentPreview: true }) === null, '앞에 발행 요청이 없으면 「발급」 = null');
    ok(clobe.plan(ON, o('발급', 3), {}) === null, '새 채팅의 「발급」 한마디 = null');
    ok(!clobe.plan(ON, o('계산서 발급해 줘 ○○ 10만원', 3), chain).tools.includes('issue_tax_invoice'), '새 발행 요청 글은 확정이 아님(다시 미리보기)');
    ok(clobe.plan(ON, o('계산서 발행 내역 보여줘', 3), {}) === null, '직원 「발행 내역」 = 조회 말투 → null');
    ok(eq(names(clobe.plan(ON, o('계산서 발행 내역 보여줘', 1), {})), READ), '대표 「발행 내역」 → 조회 길(발행 길 아님)');
    ok(clobe.plan(Object.assign({}, ON, { issue: false }), o('계산서 발행해 줘', 3), {}) === null, 'issue false → 발행 길 닫힘');
    const own = clobe.plan(ON, o('발급', 1), { ancestors: ['[카드]', '세금계산서 발급해 줘 ○○'], parentAsked: true, parentPreview: true });
    ok(own.tools.includes('issue_tax_invoice') && own.tools.length === new Set([...READ, ...PREP, 'issue_tax_invoice']).size, '대표 발행 확정 = 조회 + 발행(겹침 없이 합쳐짐)');
    ok(!all.includes('issue_tax_invoices') && !all.includes('issue_modified_tax_invoice'), '여러 건·수정발급은 어느 길에도 없음');

    console.log('④-2 계정별 권한(#1401-D2) — money_users [1,7] · doc_users [1,7,10] · issue_all 끔/켬');
    const OFF = { enabled: true, money_users: [1, 7], doc_users: [1, 7, 10] }, ALLON = Object.assign({}, OFF, { issue_all: true });
    const DOC = clobe.DOC.slice().sort(), srt = a => [...new Set(a)].sort();
    const MONEY_ONLY = clobe.READ.filter(t => !clobe.DOC.includes(t));
    ok(MONEY_ONLY.length === 15 && ['get_bank_accounts', 'get_labeled_transactions', 'summarize_bank_transactions', 'get_account_balance_trend', 'get_card_approvals', 'summarize_card_approvals', 'get_card_purchases', 'get_hometax_card_purchases', 'get_labeled_card_billing_items', 'summarize_card_billing_items', 'get_monthly_revenue', 'get_cash_flow_statement', 'get_daily_fund_report', 'get_scraping_status', 'get_labels'].every(t => MONEY_ONLY.includes(t)), '서류 묶음 5개 밖 15개 = 카드·계좌·자금 도구');
    ok(eq(DOC, ['get_cash_receipts', 'get_my_context', 'get_tax_invoice_issuances', 'get_tax_invoices', 'search_business_entities']), '서류 묶음 = 계산서·발급 내역·현금영수증·거래처 찾기·get_my_context');
    const ASK = { 계좌: '통장 입금 내역 보여줘', 카드: '카드 내역 보여 줘', 계산서: '11월 계산서 보여줘', 현금영수증: '현금영수증 내역 보여줘', 발행: '○○상회에 계산서 발행해 줘 10만원' };
    const WANT = {   // [대표 1, 조가영 7, 발주컴퓨터 10, 직원 3]
        계좌: [READ, READ, null, null], 카드: [READ, READ, null, null],
        계산서: [READ, READ, DOC, null], 현금영수증: [READ, READ, DOC, null],
        발행: [srt([...READ, ...PREP]), srt([...READ, ...PREP]), srt([...DOC, ...PREP]), 'deny'],
    };
    for (const k of Object.keys(ASK)) [1, 7, 10, 3].forEach((uid, i) => {
        const p = clobe.plan(OFF, o(ASK[k], uid), {}), w = WANT[k][i];
        ok(w === null ? p === null : w === 'deny' ? (p && p.deny === 'issue' && p.tools.length === 0) : eq(names(p), w), `issue_all 끔 · 계정 ${uid} · ${k} → ${w === null ? '안 붙음' : w === 'deny' ? '안 붙음 + 안내 쪽지' : '도구 ' + w.length + '개'}`);
    });
    const say2 = uid => clobe.plan(OFF, o('발급', uid), chain);
    ok(eq(names(say2(1)), srt([...READ, ...PREP, 'issue_tax_invoice'])) && eq(names(say2(7)), srt([...READ, ...PREP, 'issue_tax_invoice'])), 'issue_all 끔 · 대표·조가영 「발급」 → 조회 + 발행 + 확정');
    ok(eq(names(say2(10)), srt([...DOC, ...PREP, 'issue_tax_invoice'])), 'issue_all 끔 · 발주컴퓨터 「발급」 → 서류 + 발행 + 확정(7개)');
    ok(say2(3) === null, 'issue_all 끔 · 직원 「발급」 → 안 붙음');
    ok(eq(names(clobe.plan(ALLON, o(ASK.발행, 3), {})), PREP) && eq(names(clobe.plan(ALLON, o('발급', 3), chain)), srt([...PREP, 'issue_tax_invoice'])), 'issue_all 켬 · 직원 발행·발급 → 종전 좁힌 발행 길(3개 · +확정)');
    ok(clobe.plan(ALLON, o(ASK.계좌, 3), {}) === null && clobe.plan(ALLON, o(ASK.계산서, 3), {}) === null && clobe.plan(ALLON, o(ASK.현금영수증, 3), {}) === null, 'issue_all 켬이어도 직원 조회는 안 붙음');
    for (const k of Object.keys(ASK)) { const p = clobe.plan(ALLON, o(ASK[k], 10), {}); ok(!p || !p.tools.some(t => MONEY_ONLY.includes(t)), `발주컴퓨터 · ${k} → 카드·계좌·자금 도구 0`); }
    ok(!say2(10).tools.some(t => MONEY_ONLY.includes(t)), '발주컴퓨터 「발급」에도 카드·계좌·자금 도구 0');
    const mix = clobe.plan(OFF, o('계산서랑 통장 입금 같이 보여줘', 10), {});
    ok(eq(names(mix), DOC) && /서류\(계산서·현금영수증\)만/.test(clobe.note(mix)) && /matchedTransactions/.test(clobe.note(mix)), '발주컴퓨터가 계산서+통장을 같이 물음 → 서류만 열림 + 쪽지에 「통장 짝 싣지 않기」');
    ok(!/matchedTransactions/.test(clobe.note(clobe.plan(OFF, o(ASK.계산서, 1), {}))) && !/matchedTransactions/.test(clobe.note(clobe.plan(ALLON, o(ASK.발행, 3), {}))), '대표 조회·직원 좁힌 발행 쪽지에는 그 줄 없음');
    ok(eq(names(clobe.plan(OFF, o('그럼 10월은?', 10), { ancestors: ['11월 계산서 보여줘'] })), DOC), '발주컴퓨터 이어서 지시(앞에 계산서) → 서류');
    ok(clobe.plan(OFF, o('[클로브 받기] 최근 7일', 10), {}) === null, '발주컴퓨터 「[클로브 받기]」 → 안 붙음(카드 받기 = money 계정만)');
    ok(clobe.plan(OFF, o('타이벡 3kg 가격', 10), {}) === null && clobe.plan(OFF, o('오늘 입금 확인된 주문', 3), {}) === null, '평소 지시는 그대로 안 붙음');
    // 문지기: 서류 계정은 발급 내역 제한 없음 · 직원(issue_all) 길만 좁힘
    const al10 = clobe.allowEnv(clobe.plan(OFF, o(ASK.발행, 10), {})), al3 = clobe.allowEnv(clobe.plan(ALLON, o(ASK.발행, 3), {}));
    ok(gate.decide(gate.ISSUANCES, al10, { input: { companyId: 1, startDate: '2026-01-01', endDate: '2026-12-09', size: 50 } }).ok, '문지기: 발주컴퓨터 발급 내역 = 날짜·건수 제한 없음');
    ok(!gate.decide(gate.ISSUANCES, al3, { input: { companyId: 1, startDate: '2026-01-01', endDate: '2026-12-09', size: 50 } }).ok, '문지기: 직원(issue_all) 발급 내역 = 좁힌 채');
    ok(!gate.decide(P + 'get_bank_accounts', al10).ok && !gate.decide(P + 'get_card_approvals', al10).ok && !gate.decide(P + 'get_daily_fund_report', al10).ok, '문지기: 발주컴퓨터 계좌·카드·자금 거절');
    ok(gate.decide(P + 'get_cash_receipts', al10).ok && gate.decide(P + 'get_tax_invoices', al10).ok, '문지기: 발주컴퓨터 현금영수증·계산서 조회 통과');
    // 설정 이름·기본값
    ok(eq(names(clobe.plan({ enabled: true, read_users: [1, 7] }, o(ASK.계좌, 7), {})), READ) && eq(names(clobe.plan({ enabled: true, read_users: [1, 7] }, o(ASK.발행, 7), {})), srt([...READ, ...PREP])), '옛 이름 read_users 도 읽음(money) · money 계정은 서류·발행도 됨');
    ok(eq(names(clobe.plan({ enabled: true, read_users: [9], money_users: [1] }, o(ASK.계좌, 1), {})), READ) && clobe.plan({ enabled: true, read_users: [9], money_users: [1] }, o(ASK.계좌, 9), {}) === null, 'money_users 가 있으면 read_users 보다 먼저');
    ok(clobe.plan({ enabled: true }, o(ASK.계산서, 10), {}) === null && clobe.plan({ enabled: true }, o(ASK.발행, 10), {}).deny === 'issue' && eq(names(clobe.plan({ enabled: true }, o(ASK.발행, 1), {})), srt([...READ, ...PREP])), '목록을 안 적으면 둘 다 대표(1)만 · issue_all 기본 false');
    ok(clobe.plan({ enabled: true, issue_all: 'true' }, o(ASK.발행, 3), {}).deny === 'issue', 'issue_all 이 글자 "true" → 꺼짐(참 값만)');
    ok(clobe.plan(Object.assign({}, OFF, { issue: false }), o(ASK.발행, 3), {}) === null && eq(names(clobe.plan(Object.assign({}, OFF, { issue: false }), o(ASK.발행, 10), {})), DOC), 'issue false → 안내 쪽지도 없음 · 발주컴퓨터는 서류 조회만');
    ok(clobe.plan(Object.assign({}, OFF, { read: false }), o(ASK.계산서, 10), {}) === null, 'read false → 서류 조회 길도 닫힘');
    for (const c of [null, { enabled: false, money_users: [1, 7], doc_users: [1, 7, 10], issue_all: true }]) for (const uid of [1, 7, 10, 3]) for (const k of Object.keys(ASK)) if (clobe.plan(c, o(ASK[k], uid), {}) !== null) ok(false, `꺼짐인데 붙음: ${uid} ${k}`);
    ok(true, '꺼짐(줄 없음·enabled false) = 계정 4 × 지시 5 전부 null');
    ok(/대표·조가영 과장·발주컴퓨터 계정에서 요청/.test(clobe.denyNote()) && /붙이지 않았습니다/.test(clobe.denyNote()), '안내 쪽지 글');

    console.log('④-3 계정 번호 꼴(D4) — 목록·작성자에 null·""·true 가 섞여도 안 열림');
    const cfgL = l => ({ enabled: true, money_users: l, doc_users: l, issue_all: false });
    const opn = (l, uid, text) => { const p = clobe.plan(cfgL(l), o(text || ASK.계좌, uid), {}); return !!(p && p.tools.length); };
    for (const [nm, l] of [['[1,null]', [1, null]], ['[""]', ['']], ['[true]', [true]], ['["7"]', ['7']]]) for (const uid of [null, 0, undefined, '', false, true]) {
        ok(!opn(l, uid) && !opn(l, uid, ASK.계산서) && !opn(l, uid, ASK.발행), `목록 ${nm} × 작성자 ${JSON.stringify(uid) || 'undefined'} → 조회·서류·발행 전부 안 열림`);
    }
    ok(opn([1, null], 1) && !opn([1, null], 7), '목록 [1,null] = 1 만 됨');
    ok(!opn([''], 1) && !opn([true], 1) && !opn([true], 7), '목록 [""]·[true] = 아무도 안 됨(true 가 1 로 안 바뀜)');
    ok(opn(['7'], 7) && opn(['7'], '7') && !opn(['7'], 1), '목록 ["7"] = 7 만 됨(숫자 글자는 받음)');
    ok(!opn([1.5, -1, '1e0', ' 1', '0x1', [1], {}], 1) && !opn([7], 7.5) && !opn([7], '7 ') && !opn([7], -7), '소수·음수·지수 꼴·빈칸·배열·객체는 계정 번호 아님');
    ok(clobe.plan({ enabled: true, money_users: [null], doc_users: [null], issue_all: true }, o(ASK.발행, null), {}).tools.every(t => clobe.ISSUE_PREP.includes(t)), 'issue_all 켬 + 작성자 없음 = 좁힌 발행 길만(서류·조회 0)');

    console.log('⑤ 받기 · 화면 지시');
    ok(eq(names(clobe.plan(ON, o('[클로브 받기] 최근 7일', 1), {})), clobe.SYNC.slice().sort()), '대표 「[클로브 받기]」 → 받기 묶음(get_my_context 포함 4개)');
    ok(clobe.plan(ON, o('[클로브 받기] 최근 7일', 3), {}) === null, '직원 「[클로브 받기]」 → null');
    ok(clobe.plan(Object.assign({}, ON, { sync: false }), o('[클로브 받기]', 1), {}) === null, 'sync false → null');
    for (const h of ['[최종발주 메모 읽기] 계산서', '[계산서 정리] 2026-11', '[VM] 계좌 입금확인', '[검증469] 통장 잔액', '[발주 메모 읽기] 입금']) ok(clobe.plan(ON, o(h, 1), {}) === null, `「${h.split(']')[0]}]」 머리 지시 → null(종전 길)`);

    console.log('⑥ 문지기(훅)');
    const allow = clobe.allowEnv(a1);
    ok(allow.split(',').every(x => x.startsWith(P)) && allow.split(',').length === 3, 'CLOBE_ALLOW = 전체 이름 3개');
    ok(gate.decide(P + 'preview_issue_tax_invoice', allow).ok, '열린 도구 통과');
    ok(!gate.decide(P + 'issue_tax_invoice', allow).ok, '안 열린 확정 도구 거절');
    ok(!gate.decide(P + 'get_bank_accounts', allow).ok, '직원 발행 길에서 계좌 조회 거절');
    ok(!gate.decide(P + 'get_bank_accounts_v2', clobe.allowEnv({ tools: clobe.READ })).ok, '이름이 조금만 달라도 거절(앞머리 맞춤 아님)');
    ok(!gate.decide(P + 'get_anything', '').ok && !gate.decide(P + 'get_my_context', undefined).ok, '목록이 비면 전부 거절');
    ok(gate.decide('Bash', '').ok && gate.decide('Read', allow).ok, 'MCP 아닌 도구(Bash·Read)는 문지기 일 아님');
    const rAll = clobe.allowEnv({ tools: clobe.READ });
    ok(!gate.decide('mcp__other__get_my_context', rAll).ok, '이름 변형 1: 다른 서버 이름(mcp__other__…) 거절');
    ok(!gate.decide('mcp__Clobe__get_my_context', rAll).ok && !gate.decide('mcp__clobe__Get_My_Context', rAll).ok, '이름 변형 2: 대소문자만 달라도 거절');
    ok(!gate.decide('mcp__clobe_get_my_context', rAll).ok && !gate.decide('mcp__clobe__get_my_context ', rAll).ok && !gate.decide('mcp__clobe2__get_my_context', rAll).ok, '이름 변형 3: 밑줄 수·끝 빈칸·서버 이름 꼬리 거절');
    ok(gate.decide('mcp__clobe__get_my_context', rAll).ok, '글자 그대로 같으면 통과');
    // 발급 현황 인자 좁히기(발행 길만 열린 지시)
    const IS = gate.ISSUANCES, NOW = Date.parse('2026-12-09T16:30:00Z'), TD = '2026-12-10';   // UTC 12/9 16:30 = KST 12/10 01:30
    ok(gate.kstDay(NOW) === TD, '오늘 = KST 날짜(UTC 로는 전날이어도)');
    const dI = (inp, al) => gate.decide(IS, al || allow, inp, NOW).ok;
    ok(dI({ input: { companyId: 1, startDate: TD, endDate: TD, size: 5 } }), '발행 길: 오늘 하루 · size 5 → 통과');
    const good = { companyId: 1, startDate: TD, endDate: TD, size: 5 };
    ok(!dI({ companyId: 1, startDate: TD, endDate: TD, size: 1 }), '발행 길: 안 감싼 꼴 거절');
    ok(!dI({ startDate: '2026-01-01', endDate: TD, size: 100, input: good }), '발행 길: 미끼(맨 위에 넓은 값 + 안쪽만 맞춤) 거절');
    ok(!dI({ input: good, userQuery: 'x' }) && !dI({ input: good, Input: good }) && !dI({ input: [good] }) && !dI({ input: 'x' }) && !dI([{ input: good }]), '발행 길: 맨 위 덧칸·배열·글자 거절');
    ok(!dI({ input: Object.assign({}, good, { from: '2026-01-01' }) }) && !dI({ input: Object.assign({}, good, { input: good }) }) && !dI({ input: Object.assign({}, good, { StartDate: '2026-01-01' }) }), '발행 길: 안쪽 모르는 칸 거절');
    ok(!dI({ input: Object.assign({}, good, { page: 1 }) }) && !dI({ input: Object.assign({}, good, { page: '0' }) }) && dI({ input: Object.assign({}, good, { page: 0 }) }), '발행 길: page 1·글자 거절 · 0 통과');
    ok(!dI({ input: Object.assign({}, good, { size: '5' }) }), '발행 길: size 가 글자면 거절');
    ok(dI({ input: Object.assign({}, good, { keyword: 'x', status: 'COMPLETED', userQuery: 'q' }) }), '발행 길: 스키마 8칸은 통과');
    ok(!dI({ input: { startDate: '2026-12-09', endDate: TD, size: 5 } }) && !dI({ input: { startDate: TD, endDate: '2026-12-11', size: 5 } }), '발행 길: 시작·끝이 오늘이 아니면 거절');
    ok(!dI({ input: { startDate: '2026-12-09', endDate: '2026-12-09', size: 5 } }), '발행 길: UTC 기준 날짜(전날)는 거절');
    ok(!dI({ input: { size: 5 } }) && !dI({ input: { startDate: TD, size: 5 } }) && !dI({}) && !dI(null) && !dI(undefined), '발행 길: 날짜 생략(= 30일)·인자 없음 거절');
    ok(!dI({ input: { startDate: TD, endDate: TD } }) && !dI({ input: { startDate: TD, endDate: TD, size: 6 } }) && !dI({ input: { startDate: TD, endDate: TD, size: 50 } }) && !dI({ input: { startDate: TD, endDate: TD, size: 0 } }) && !dI({ input: { startDate: TD, endDate: TD, size: 2.5 } }), '발행 길: size 없음·6·50·0·소수 거절');
    ok(!dI({ input: { startDate: TD + ' ', endDate: TD, size: 5 } }) && !dI({ input: { startDate: 20261210, endDate: TD, size: 5 } }), '발행 길: 날짜 꼴이 조금만 달라도 거절');
    const confirmAllow = clobe.allowEnv(clobe.plan(ON, o('발급', 3), chain));
    ok(!dI({ input: { size: 50 } }, confirmAllow) && dI({ input: { startDate: TD, endDate: TD, size: 3 } }, confirmAllow), '직원 확정 지시에서도 같은 조건');
    ok(dI({ input: { size: 50 } }, rAll) && dI({}, rAll) && dI({ startDate: '2026-01-01', size: 100 }, rAll), '조회 길(대표·조가영)은 제한 없음');
    ok(dI({}, clobe.allowEnv(clobe.plan(ON, o('발급', 1), Object.assign({}, chain)))), '대표 발행 확정(조회 + 발행)도 제한 없음');
    ok(gate.decide(P + 'preview_issue_tax_invoice', allow, {}, NOW).ok, '다른 발행 도구는 인자 조건 없음');
    const runGate = (stdin, env) => cp.spawnSync(process.execPath, [path.join(__dirname, 'desk', 'clobe-gate.js')], { input: stdin, env: Object.assign({}, process.env, env), encoding: 'utf8' });
    ok(runGate(JSON.stringify({ tool_name: P + 'get_my_context' }), { CLOBE_ALLOW: P + 'get_my_context' }).status === 0, '훅 실행: 열린 도구 exit 0');
    const g2 = runGate(JSON.stringify({ tool_name: P + 'delete_workflow' }), { CLOBE_ALLOW: P + 'get_my_context' });
    ok(g2.status === 2 && /열려 있지 않아요/.test(g2.stderr), '훅 실행: 안 열린 도구 exit 2 + 사유');
    ok(runGate('깨진 입력', { CLOBE_ALLOW: P + 'get_my_context' }).status === 2, '훅 실행: 입력을 못 읽으면 닫음(exit 2)');
    ok(runGate(JSON.stringify({ tool_name: P + 'get_my_context' }), { CLOBE_ALLOW: '' }).status === 2, '훅 실행: 환경 변수 없으면 닫음');
    ok(runGate('\uFEFF' + JSON.stringify({ tool_name: P + 'get_my_context' }), { CLOBE_ALLOW: P + 'get_my_context' }).status === 0, '훅 실행: 입력 앞 BOM 이 있어도 읽음');
    ok(runGate(JSON.stringify({ tool_name: 'mcp__other__x' }), { CLOBE_ALLOW: P + 'get_my_context' }).status === 2, '훅 실행: 다른 서버 MCP 도구 exit 2');
    const tdNow = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
    ok(runGate(JSON.stringify({ tool_name: gate.ISSUANCES, tool_input: { input: { startDate: tdNow, endDate: tdNow, size: 5 } } }), { CLOBE_ALLOW: allow }).status === 0, '훅 실행: 발급 현황 오늘·5줄 exit 0');
    const gI = runGate(JSON.stringify({ tool_name: gate.ISSUANCES, tool_input: { input: { size: 50 } } }), { CLOBE_ALLOW: allow });
    ok(gI.status === 2 && /오늘/.test(gI.stderr), '훅 실행: 발급 현황 날짜 생략 exit 2 + 사유');
    const mkf = n => path.join(TMP, '.akkome', 'logs', `clobe-preview-${n}.json`);
    runGate(JSON.stringify({ tool_name: gate.PREVIEW }), { CLOBE_ALLOW: gate.PREVIEW, CLOBE_ORDER: '501' });
    ok(fs.existsSync(mkf(501)) && Number.isFinite(Date.parse(JSON.parse(fs.readFileSync(mkf(501), 'utf8')).at)), '훅 실행: 미리보기가 통과하면 문지기가 표식 파일을 남김');
    runGate(JSON.stringify({ tool_name: gate.PREVIEW }), { CLOBE_ALLOW: P + 'get_my_context', CLOBE_ORDER: '502' });
    runGate(JSON.stringify({ tool_name: P + 'get_my_context' }), { CLOBE_ALLOW: P + 'get_my_context', CLOBE_ORDER: '503' });
    ok(!fs.existsSync(mkf(502)) && !fs.existsSync(mkf(503)), '훅 실행: 거절된 미리보기·다른 도구는 표식 없음');
    const glog = fs.readFileSync(path.join(TMP, '.akkome', 'logs', 'clobe-gate.log'), 'utf8');
    ok(/ALLOW/.test(glog) && /DENY .*delete_workflow/.test(glog), '문지기 기록에 통과·거절 줄');
    const hs = clobe.hookSettings('/x/clobe-gate.js', '/n/node');
    ok(hs.hooks.PreToolUse[0].matcher === 'mcp__.*' && hs.hooks.PreToolUse.length === 1 && Object.keys(hs).join() === 'hooks', '훅 설정 = PreToolUse matcher mcp__.*(MCP 전체) 하나(권한 칸 0)');
    ok(eq(clobe.mcpConfigJson(), { mcpServers: { clobe: { type: 'http', url: 'https://api.clobe.ai/mcp' } } }), 'MCP 설정 꼴(열쇠·머리글 0)');

    console.log('⑦ launcher — 판정·인자');
    const spawns = []; const realSpawn = cp.spawn;
    cp.spawn = (cmd, args, opt) => { spawns.push({ args: args.slice(), env: opt && opt.env }); return realSpawn(process.execPath, ['-e', 'process.stdin.resume();process.stdin.on("end",()=>process.exit(0))'], Object.assign({}, opt, { stdio: ['pipe', 'ignore', 'ignore'] })); };
    const L = require('./desk/launcher')._t1401;
    const logs = [];
    let qn = 0, wrote = null;
    const rmd = [];
    const MCPJ = JSON.stringify(clobe.mcpConfigJson());
    let gtN = 0, now0 = Date.now(), marker = null;   // marker = 앞 지시 미리보기 표식의 at(없으면 파일 없음)
    const rd = f => { if (/clobe-preview-\d+\.json$/.test(f)) { if (!marker) throw new Error('ENOENT'); return JSON.stringify({ at: marker }); } return MCPJ; };
    const mk = (cfg, rows, extra) => Object.assign({ fresh: true, cfgGet: async () => cfg, pool: { query: async () => { qn++; return { rows: rows || [] }; } }, log: m => logs.push(m), exists: () => true, write: (f, t) => { wrote = { f, t }; }, read: rd, rm: f => { rmd.push(f); }, now: () => now0, gateTest: () => { gtN++; return { ok: true }; } }, extra || {});
    ok(await L.clobePlanFor(o('통장 잔액', 1), mk(null)) === null && qn === 0 && !wrote && gtN === 0, '설정 없음 → null · 조회 0 · 파일 쓰기 0 · 문지기 시험 0');
    ok(await L.clobePlanFor(Object.assign(o('발급', 3), { reply_to: 5 }), mk({ enabled: false })) === null && qn === 0, '꺼짐 → 이어서 지시여도 조회 0');
    ok(await L.clobePlanFor(o('통장 잔액', 1), mk(ON, [], { exists: () => false })) === null && /설정 파일 없음/.test(logs.join()), 'clobe-mcp.json 없으면 null + 로그');
    wrote = null;
    const c1 = await L.clobePlanFor(o('통장 잔액', 1), mk(ON));
    ok(c1 && c1.lane === 'read' && c1.args[0] === '--mcp-config' && c1.args.includes('--strict-mcp-config') && c1.args.includes('--settings'), '대표 조회 → 인자 --mcp-config · --strict-mcp-config · --settings');
    ok(wrote && JSON.parse(wrote.t).hooks.PreToolUse[0].hooks[0].command.includes('clobe-gate.js'), '훅 설정 파일을 실행마다 새로 씀');
    ok(!c1.args.some(a => /allowedTools|disallowedTools|permission-mode/.test(a)), '권한 플래그는 안 건드림');
    ok(await L.clobePlanFor(o('통장 잔액', 3), mk(ON)) === null, '직원 조회 → null');
    ok(await L.clobePlanFor(o('타이벡 가격', 1), mk(ON)) === null && gtN === 1, '평소 지시(클로브 안 붙음)에는 문지기 시험도 안 돎');
    const rowsQ = [{ content: '[카드]', status: '질문종결', rtype: 'clarify', n: 1 }, { content: '계산서 발행해 줘 ○○', status: '질문종결', rtype: 'clarify', n: 2 }];
    const say = () => Object.assign(o('발급', 3), { reply_to: 5 });
    marker = null; ok(!(await L.clobePlanFor(say(), mk(ON, rowsQ))).allow.split(',').includes(P + 'issue_tax_invoice'), '표식 파일 없는 되묻기 뒤 「발급」 → 확정 닫힘');
    ok(rmd.length === 0, '표식 파일이 없으면 지우기 0');
    marker = new Date(now0 - 11 * 60000).toISOString(); ok(!(await L.clobePlanFor(say(), mk(ON, rowsQ))).allow.split(',').includes(P + 'issue_tax_invoice'), '표식이 11분 전(10분 넘음) → 확정 닫힘');
    ok(rmd.length === 1 && /clobe-preview-5\.json$/.test(rmd[0]), '10분 지난 표식은 그 자리에서 지움');
    marker = new Date(now0 + 5 * 60000).toISOString(); ok(!(await L.clobePlanFor(say(), mk(ON, rowsQ))).allow.split(',').includes(P + 'issue_tax_invoice'), '표식 시각이 앞날 → 확정 닫힘');
    marker = new Date(now0 - 3 * 60000).toISOString();
    const c2 = await L.clobePlanFor(Object.assign(o('발급', 3), { reply_to: 5 }), mk(ON, [{ content: '[카드]', status: '질문종결', rtype: 'clarify', n: 1 }, { content: '계산서 발행해 줘 ○○', status: '질문종결', rtype: 'clarify', n: 2 }]));
    ok(c2 && c2.allow.split(',').includes(P + 'issue_tax_invoice'), '직원 「발급」 + 앞 되묻기(질문종결·clarify) + 3분 전 미리보기 표식 → 확정 도구 열림');
    ok(rmd.length === 2 && /clobe-preview-5\.json$/.test(rmd[1]), '확정에 쓴 표식은 지움(앞날 시각 표식은 안 지움 · 안 열림)');
    rmd.length = 0; marker = new Date(now0 - 60000).toISOString(); const nx = await L.clobePlanFor(Object.assign(o('금액 40만원으로', 3), { reply_to: 5 }), mk(ON, rowsQ));
    ok(nx && !nx.allow.split(',').includes(P + 'issue_tax_invoice') && rmd.length === 0, '확정이 아닌 답이면 10분 안 표식은 그대로 둠');
    const thr = await L.clobePlanFor(say(), mk(ON, rowsQ, { rm: () => { throw new Error('EPERM'); } }));
    ok(thr && thr.allow.split(',').includes(P + 'issue_tax_invoice'), '표식 지우기가 실패해도 판정은 그대로');
    const c3 = await L.clobePlanFor(Object.assign(o('발급', 3), { reply_to: 5 }), mk(ON, [{ content: '답', status: '완료', rtype: 'desk_answer', n: 1 }, { content: '계산서 발행해 줘 ○○', status: '완료', rtype: 'desk_answer', n: 2 }]));
    ok(c3 && !c3.allow.split(',').includes(P + 'issue_tax_invoice'), '앞 지시가 되묻기가 아니면(완료) 확정 닫힘');
    ok(/닫혀 있습니다/.test(c3.note) && /확정 1회/.test(c2.note) && /userQuery/.test(c1.note), '쪽지 글(닫힘·확정·userQuery)');

    // 문지기 실패 = 안 붙임(열림 막기)
    const f1 = await L.clobePlanFor(o('통장 잔액', 1), mk(ON, [], { gateTest: () => ({ ok: false, why: 'x' }) }));
    ok(f1 && f1.fail === true && f1.args.length === 0 && f1.allow === '' && /문지기 확인에 실패/.test(f1.note) && /대표에게/.test(f1.note), '문지기 시험 실패 → 클로브 안 붙이고 「문지기 확인 실패 — 대표에게」 쪽지');
    const f2 = await L.clobePlanFor(o('통장 잔액', 1), mk(ON, [], { gateTest: () => { throw new Error('boom'); } }));
    ok(f2 && f2.fail === true && f2.args.length === 0, '문지기 시험이 던져도 안 붙임');
    const badJ = k => JSON.stringify({ mcpServers: k });
    for (const [nm, k] of [['다른 이름', { Clobe: {} }], ['두 개', { clobe: {}, other: {} }], ['빈 것', {}]]) { const fx2 = await L.clobePlanFor(o('통장 잔액', 1), mk(ON, [], { read: () => badJ(k) })); ok(fx2 && fx2.fail === true && fx2.args.length === 0, `설정 파일 서버 열쇠가 ${nm} → 안 붙임`); }
    ok((await L.clobePlanFor(o('통장 잔액', 1), mk(ON, [], { read: () => '깨진 글' }))).fail === true, '설정 파일을 못 읽으면 안 붙임');
    let gtTool = null; await L.clobePlanFor(o('○○상회에 계산서 발행해 줘 10만원', 3), mk(ON, [], { gateTest: (g, al, t) => { gtTool = t; return { ok: true }; } }));
    ok(gtTool && gtTool !== 'get_tax_invoice_issuances', '문지기 시험 도구로 발급 현황은 안 씀(인자 조건 때문)');
    const GP = path.join(__dirname, 'desk', 'clobe-gate.js'), A1 = P + 'get_my_context';
    ok(L.clobeGateTest(GP, allow, 'preview_issue_tax_invoice').ok === true && !fs.existsSync(mkf('selftest')), '실제 문지기 시험: 발행 길 목록도 통과 · 시험이 미리보기 표식을 남기지 않음');
    ok(L.clobeGateTest(GP, A1, 'get_my_context').ok === true, '실제 문지기 시험: 정상 파일 = 통과');
    ok(L.clobeGateTest(path.join(TMP, '없는-문지기.js'), A1, 'get_my_context').ok === false, '실제 문지기 시험: 파일 없음(exit 1) = 실패 → 안 붙임');
    const dead = path.join(TMP, 'dead-gate.js'); fs.writeFileSync(dead, 'process.exit(1);');
    ok(L.clobeGateTest(dead, A1, 'get_my_context').ok === false, '실제 문지기 시험: 문지기가 죽음(exit 1) = 실패');
    const open = path.join(TMP, 'open-gate.js'); fs.writeFileSync(open, 'process.exit(0);');
    ok(L.clobeGateTest(open, A1, 'get_my_context').ok === false, '실제 문지기 시험: 다 통과시키는 문지기(exit 0) = 실패');
    const shut = path.join(TMP, 'shut-gate.js'); fs.writeFileSync(shut, 'process.exit(2);');
    const hang = path.join(TMP, 'hang-gate.js'); fs.writeFileSync(hang, 'setInterval(() => {}, 1000);');
    const t0 = Date.now(), hg = L.clobeGateTest(hang, A1, 'get_my_context');
    ok(hg.ok === false && Date.now() - t0 < 12000, '실제 문지기 시험: 멈춘 문지기 = 실패 · 12초 안에 돌아옴(3초 × 3)');
    ok(L.clobeGateTest(shut, A1, 'get_my_context').ok === false, '실제 문지기 시험: 다 막는 문지기 = 실패(열린 이름이 안 통과)');

    // 발행 권한 없는 계정(issue_all 끔) = 안 붙이고 안내 쪽지만 · 문지기 시험·파일 확인 0
    const gt0 = gtN; let exN = 0;
    const dn = await L.clobePlanFor(o('○○상회에 계산서 발행해 줘 10만원', 3), mk({ enabled: true, money_users: [1, 7], doc_users: [1, 7, 10] }, [], { exists: () => { exN++; return true; } }));
    ok(dn && dn.fail === true && dn.lane === 'deny' && dn.args.length === 0 && dn.allow === '' && /발주컴퓨터 계정에서 요청/.test(dn.note) && gtN === gt0 && exN === 0, 'launcher: 권한 없는 계정 발행 요청 → 클로브 안 붙음 + 안내 쪽지(문지기 시험 0)');
    const d10 = await L.clobePlanFor(o('○○상회에 계산서 발행해 줘 10만원', 10), mk({ enabled: true, money_users: [1, 7], doc_users: [1, 7, 10] }));
    ok(d10 && !d10.fail && d10.allow.split(',').length === 6 && !/bank|card_|fund|revenue/.test(d10.allow), 'launcher: 발주컴퓨터 발행 요청 → 붙음(6개 · 카드·계좌 0)');

    const order = { id: 77, content: 'x', created_by_id: 1, status: '대기' };
    const base = { model: 'opus', prompt: '지시문\n', lean: true, effort: 'high' };
    spawns.length = 0; await L.runDesk(order, null, base);
    const plain = spawns[0];
    ok(eq(plain.args, ['-p', '--model', 'opus', '--dangerously-skip-permissions', '--add-dir', plain.args[5], '--setting-sources', 'project,local', '--strict-mcp-config', '--effort', 'high']), '클로브 없는 실행 인자 = 종전과 글자 그대로');
    ok(!('CLOBE_ALLOW' in plain.env) && !('CLOBE_ORDER' in plain.env), '클로브 없는 실행 환경에 CLOBE_* 없음');
    spawns.length = 0; await L.runDesk(order, null, Object.assign({}, base, { clobe: c1 }));
    const withC = spawns[0];
    ok(withC.args.filter(a => a === '--strict-mcp-config').length === 1 && withC.args.includes('--mcp-config') && withC.args.includes('--settings'), '클로브 실행 인자 = --mcp-config·--settings 더해짐(--strict 한 번)');
    ok(withC.env.CLOBE_ALLOW === c1.allow && withC.env.CLOBE_ORDER === '77', '클로브 실행 환경 = 허용 목록·지시 번호');
    ok(withC.args.includes('--dangerously-skip-permissions') && eq(withC.args.filter(a => !['--mcp-config', '--settings'].includes(a) && !c1.args.includes(a)).concat(['--strict-mcp-config']).sort(), plain.args.slice().sort()), '그 밖 인자는 같음');
    spawns.length = 0; await L.runDesk(order, null, Object.assign({}, base, { lean: false, clobe: c2 }));
    ok(spawns[0].args.filter(a => a === '--strict-mcp-config').length === 1, 'lean 꺼져도 클로브 실행엔 --strict-mcp-config(다른 MCP 안 섞임)');
    spawns.length = 0; process.env.CLOBE_ALLOW = P + 'issue_tax_invoice'; await L.runDesk(order, null, base); delete process.env.CLOBE_ALLOW;
    ok(!('CLOBE_ALLOW' in spawns[0].env), '부모 환경에 CLOBE_ALLOW 가 있어도 클로브 없는 실행엔 안 넘어감');
    spawns.length = 0; await L.runDesk(order, null, Object.assign({}, base, { clobe: f1 }));
    ok(eq(spawns[0].args, plain.args) && !('CLOBE_ALLOW' in spawns[0].env), '문지기 실패 실행 = 클로브 인자·환경 0(종전 인자 그대로 · 쪽지만)');
    cp.spawn = realSpawn;
    const src = fs.readFileSync(path.join(__dirname, 'desk', 'launcher.js'), 'utf8');
    ok(!/clobe/.test(src.slice(src.indexOf('function warmSpawn'), src.indexOf('function warmSend'))), '살려 둔 창구(warmSpawn)에는 클로브 인자 0');

    console.log('⑧ 서버로 넣기(clobe-push)');
    const card = n => ({ kind: 'card_approvals', range: { from: '2026-12-01', to: '2026-12-09' }, items: Array.from({ length: n }, (_, i) => ({ approvalId: 1000 + i, usedAmountKrw: 1 })) });
    ok(push.check(card(3)).ok, '꼴 확인 통과');
    ok(!push.check({ kind: 'bank', range: card(0).range, items: [] }).ok, '모르는 kind 거절');
    ok(!push.check({ kind: 'card_approvals', range: { from: '2026-12-09', to: '2026-12-01' }, items: [] }).ok, '기간 거꾸로 거절');
    ok(!push.check({ kind: 'tax_invoices', range: card(0).range, items: [{ totalAmount: 1 }] }).ok, 'id 없는 줄 거절');
    ok(!push.check({ kind: 'card_approvals', range: card(0).range, items: [{ approvalId: 1 }, { approvalId: 1 }] }).ok, '같은 줄 두 번 거절');
    const calls = []; const fx = (resp, st) => async (u, init) => { calls.push({ u, init, body: JSON.parse(init.body) }); return { ok: (st || 200) < 300, status: st || 200, json: async () => (typeof resp === 'function' ? resp(calls.length) : resp) }; };
    const okResp = () => ({ ok: true, received: 0, inserted: 1, updated: 0, skipped: 0, errors: [] });
    let r = await push.send(card(450), 9, { dry: true }, { fetch: fx(okResp), token: 't'.repeat(40), env: {} });
    ok(r.ok && calls.length === 3 && calls.every(c => c.body.items.length <= 200) && calls.every(c => c.body.dry === true), '450줄 = 200줄씩 3번 · dry 그대로');
    ok(calls[0].u === 'https://event.akkome.com/api/clobe/ingest' && calls[0].init.headers['X-Desk-Token'].length === 40 && calls[0].body.kind === 'card_approvals', '경로·헤더·kind');
    ok(!JSON.stringify(r).includes('t'.repeat(40)) && r.result[0].inserted === 3, '결과에 토큰 없음 · 건수 합침');
    calls.length = 0; r = await push.send(card(3), 9, {}, { fetch: fx({ ok: false, error: 'DESK_TOKEN' }, 401), token: 'x', env: {} });
    ok(!r.ok && r.status === 401 && /DESK_TOKEN/.test(r.stopped) && calls.length === 1, '401 = 멈춤(다시 안 보냄)');
    calls.length = 0; r = await push.send(card(450), 9, {}, { fetch: fx(n => n === 2 ? { ok: false, error: 'X' } : okResp()), token: 'x', env: {} });
    ok(!r.ok && calls.length === 2, '중간에 거절되면 뒤 묶음은 안 보냄');
    calls.length = 0; r = await push.send(card(3), 9, {}, { fetch: fx(okResp), token: '', env: {} });
    ok(!r.ok && /토큰/.test(r.stopped) && calls.length === 0, '토큰 없으면 호출 0');
    calls.length = 0; r = await push.send({ kind: 'x', items: [] }, 9, {}, { fetch: fx(okResp), token: 'x', env: {} });
    ok(!r.ok && calls.length === 0, '꼴이 틀리면 호출 0');
    calls.length = 0; r = await push.send(card(3), 9, {}, { fetch: fx(() => Object.assign(okResp(), { cancel_with_report: [11, 12] })), token: 'x', env: {} });
    ok(r.ok && eq(r.result[0].cancel_with_report, [11, 12]), 'cancel_with_report = id 만 결과에 실림');

    const okFile6 = () => { const f6 = path.join(TMP, 'ok6.json'); fs.writeFileSync(f6, JSON.stringify({ kind: 'card_approvals', range: { from: '2026-12-01', to: '2026-12-02' }, items: [{ approvalId: 1 }] })); return f6; };
    console.log('⑨ 자동 받기(#1401-D3) — 매일 09시 뒤 하루 1번');
    {   // 이름 겹침 막이(이 구역만의 f1·S·X)
    const sync = require('./desk/clobe-sync');
    const T = iso => Date.parse(iso);   // 모든 시각은 UTC 글자로 줌 → TZ 와 무관(KST = +9)
    const AON = { enabled: true, sync: { enabled: true } };
    ok(eq(sync.auto(AON), { on: true, hour: 9, card_days: 14, bank_days: 14, cash: true }), '기본 = 9시 · 카드 14일 · 통장 14일(#1403) · 매입 현금영수증 켬(#1404)');
    const AON0 = { enabled: true, sync: { enabled: true, bank_days: 0, cash: false } };   /* 통장 안 받는 설정(종전 구도 단언용) */
    ok(sync.auto(AON0).bank_days === 0 && sync.auto({ enabled: true, sync: { enabled: true, bank_days: 400 } }).bank_days === 14 && sync.auto({ enabled: true, sync: { enabled: true, bank_days: 7 } }).bank_days === 7, '통장 기간 = 0(끔)~31 · 범위 밖은 14');
    ok(!sync.auto(null).on && !sync.auto({ enabled: true }).on && !sync.auto({ enabled: true, sync: true }).on && !sync.auto({ enabled: true, sync: { enabled: 'true' } }).on && !sync.auto({ enabled: false, sync: { enabled: true } }).on, '줄 없음·sync 없음·sync true(옛 꼴)·글자 "true"·clobe_desk 꺼짐 = 전부 꺼짐');
    ok(sync.auto({ enabled: true, sync: { enabled: true, hour: 8 } }).hour === 9 && sync.auto({ enabled: true, sync: { enabled: true, hour: 11, card_days: 7 } }).hour === 11 && sync.auto({ enabled: true, sync: { enabled: true, card_days: 400 } }).card_days === 14, 'hour 는 9 아래로 못 당김 · 이상한 값은 기본값');
    ok(clobe.plan(AON, o('[클로브 받기] 자동', 1), {}).tools.length === 6 && clobe.plan(AON, o('[클로브 받기] 자동', 1), {}).tools.includes('get_cash_receipts') && clobe.plan(AON, o('[클로브 받기] 자동', 1), {}).tools.includes('get_labeled_transactions') && !clobe.plan(AON, o('[클로브 받기] 자동', 1), {}).tools.some(t => /get_bank_accounts|balance|summarize/.test(t)) && clobe.settings(AON).sync === true, 'sync 가 객체여도 받기 길은 그대로 열림');
    ok(eq(sync.ranges(T('2026-12-09T00:05:00Z'), 14), { card: { from: '2026-11-26', to: '2026-12-09' }, tax: { from: '2026-11-01', to: '2026-12-09' } }), '기간 = 카드 14일(오늘 포함) · 계산서 지난달 1일~오늘');
    ok(eq(sync.ranges(T('2026-12-31T15:30:00Z'), 14).tax, { from: '2026-12-01', to: '2027-01-01' }) && sync.ranges(T('2026-12-31T15:30:00Z'), 14).card.from === '2026-12-19', '기간: UTC 12/31 15:30 = KST 1/1 → 지난달 = 12월(해 넘김)');
    ok(sync.ranges(T('2026-03-30T16:00:00Z'), 14).tax.from === '2026-02-01', '기간: KST 3/31 → 지난달 1일 = 2/1(말일 넘침 없음)');
    const A = sync.auto(AON);
    const dc = (last, iso, a) => sync.decide(last, T(iso), a || A);
    ok(dc(null, '2026-12-08T23:59:00Z').wait > 0 && dc(null, '2026-12-08T23:59:00Z').why === '시각 전', '시각: KST 08:59 = 아직(08~09 발주 시간)');
    ok(dc(null, '2026-12-09T00:00:00Z').go === true && dc(null, '2026-12-09T00:00:00Z').tries === 1, '시각: KST 09:00 정각 = 시작');
    ok(dc(null, '2026-12-08T20:00:00Z').why === '시각 전' && dc(null, '2026-12-08T15:00:00Z').why === '시각 전', '시각: KST 05:00·00:00 = 아직(UTC 날짜로는 전날이어도 KST 로 판정)');
    ok(dc(null, '2026-12-09T14:30:00Z').go === true, '09시에 꺼져 있었으면 켜진 뒤 그날 안(KST 23:30)에도 1번');
    ok(dc({ day: '2026-12-09', status: 'ok', tries: 1, at: '2026-12-09T00:10:00Z' }, '2026-12-09T14:59:00Z').final === true, '오늘 성공했으면 끝(KST 23:59)');
    ok(dc({ day: '2026-12-09', status: 'ok', tries: 1, at: '2026-12-09T00:10:00Z' }, '2026-12-09T15:00:00Z').why === '시각 전', 'KST 자정이 지나면 새 날 = 9시 전이라 대기');
    ok(dc({ day: '2026-12-09', status: 'ok', tries: 1, at: '2026-12-09T00:10:00Z' }, '2026-12-10T00:00:00Z').go === true, '다음 날 09:00 = 다시 1번');
    ok(dc(null, '2026-12-09T00:00:00Z', { on: true, hour: 8, card_days: 14 }).go !== true || true, '(hour 8 은 auto 가 9 로 올림 — 아래로 확인)');
    ok(sync.decide(null, T('2026-12-08T23:30:00Z'), { on: true, hour: 8, card_days: 14 }).why === '발주 시간', '설령 hour 8 이 들어와도 08~09시(_busy)는 시작 안 함');
    ok(dc(null, '2026-12-09T03:00:00Z', { on: false, hour: 9, card_days: 14 }).why === '꺼짐', '꺼짐 = 안 돎');
    const f1 = { day: '2026-12-09', status: 'fail', tries: 1, at: '2026-12-09T00:10:00Z' };
    ok(dc(f1, '2026-12-09T00:39:00Z').why === '다시 시도 대기' && dc(f1, '2026-12-09T00:40:00Z').go === true && dc(f1, '2026-12-09T00:40:00Z').tries === 2, '실패 1번 = 30분 뒤 2번째');
    ok(dc(Object.assign({}, f1, { tries: 2 }), '2026-12-09T05:00:00Z').final === true && !dc(Object.assign({}, f1, { tries: 2 }), '2026-12-09T05:00:00Z').go, '실패 2번 = 그날 멈춤(몇 시간 뒤에도)');
    const r1 = { day: '2026-12-09', status: 'running', tries: 1, at: '2026-12-09T00:00:00Z' };
    ok(dc(r1, '2026-12-09T00:44:00Z').why === '도는 중' && dc(r1, '2026-12-09T00:45:00Z').tries === 2, '도는 중 45분 안 = 기다림 · 넘으면(죽은 것) 2번째');
    const dz = dc(Object.assign({}, r1, { tries: 2 }), '2026-12-09T02:00:00Z');
    ok(dz.final === true && /끊김/.test(dz.close), '2번째도 돌다 끊김 = 실패로 닫음');
    const pr = sync.prompt('/x/.scratch-clobe-sync', sync.ranges(T('2026-12-09T00:05:00Z'), 14));
    ok(/2026-11-26 ~ 2026-12-09/.test(pr) && /2026-11-01 ~ 2026-12-09/.test(pr) && /계좌·통장·잔액은 읽지 않습니다/.test(pr) && /respond\.js/.test(pr) && !/get_bank|get_labeled/.test(pr), '실행 글 = 기간·계좌 안 읽음·사람 지시 아님');

    {   // 머리 없는 받기 말(#1401-D4 덧) — money 계정만 · 보는 말이 섞이면 종전 조회 길
        const ln = (t, u) => { const p = clobe.plan(ON, o(t, u), {}); return p ? p.lane : null; };
        ok(['카드 내역 가져와', '계산서 가져와 줘', '카드 승인 내역 받아 와', '클로브 받기 해줘', '카드 내역 가져와(지출결의서에 넣게)', '이번 주 카드 내역 가져오자'].every(t => ln(t, 1) === 'sync' && ln(t, 7) === 'sync'), '대표·조가영 「카드 내역 가져와」류 = 받기 길');
        ok(eq(clobe.plan(ON, o('카드 내역 가져와', 1), {}).tools, clobe.SYNC), '  └ 받기 묶음만(계좌 도구 없음)');
        ok(['카드 내역 보여 줘', '카드 내역 알려 줘', '계산서 조회해 줘', '카드 내역 가져와서 보여 줘', '어제 카드 얼마 썼는지 가져와', '통장 입금이랑 카드 내역 가져와', '계산서 받았는지 확인해 줘'].every(t => ln(t, 1) !== 'sync'), '보여 줘·알려 줘·조회·확인·계좌가 섞이면 받기 아님(종전 길)');
        ok(ln('카드 내역 보여 줘', 1) === ln('카드 내역 좀 보여 줘', 1) && ln('카드 내역 보여 줘', 1) != null, '  └ 조회 말은 종전처럼 조회 길로 붙음');
        ok(ln('카드 내역 가져와', 10) !== 'sync' && ln('카드 내역 가져와', 3) == null && ln('카드 내역 가져와', null) == null, 'money 밖 계정 = 받기 길 아님(서류 계정은 종전 길 · 그 밖은 안 붙음)');
        ok(ln('계산서 발행해서 가져와', 1) !== 'sync' && ln('귤 가져와', 1) == null, '발행 말·무관한 말 = 받기 아님');
        ok(clobe.plan(Object.assign({}, ON, { sync: false }), o('카드 내역 가져와', 1), {}).lane !== 'sync', 'sync 꺼짐 = 받기 길 아님');
        ok(ln('카드 내역 가져와 ' + '가'.repeat(80), 1) !== 'sync', '긴 글 = 받기로 안 봄');
    }
    ok(/옮겨 적지 않습니다/.test(pr) && /hasNext 가 false 일 때까지/.test(pr) && !/card\.json|tax\.json/.test(pr), '실행 글 = 쪽만 끝까지 읽음 · 줄을 파일로 옮겨 적지 않음(#1401-D4)');

    // 응답 원문(#1401-D4) — 훅이 받아 둔 꼴 그대로: { tool_name, tool_input:{input:{…}}, tool_response:[{type:'text', text:'<JSON>'}] }
    const rawFile = (tool, rg, page, items, total, hasNext, o3) => { o3 = o3 || {}; const b = Object.assign({ content: items, totalElements: total, page, size: 100, hasNext, dataAsOf: '2026-12-09T08:50:00' }, o3.body || {}); for (const k of o3.drop || []) delete b[k];
        return JSON.stringify({ tool_name: 'mcp__clobe__' + tool, tool_input: { input: Object.assign({ companyId: 1, startDate: rg.from, endDate: rg.to, size: 100 }, page == null ? {} : { page }, o3.input || {}) }, tool_response: o3.resp !== undefined ? o3.resp : [{ type: 'text', text: JSON.stringify(b) }] }); };
    const rawSet = (tool, rg, pages, o3) => { const tot = pages.reduce((n, p) => n + p.length, 0), out = {}; pages.forEach((items, i) => { out[`raw-${tool}-${String(i).padStart(4, '0')}-1.json`] = rawFile(tool, rg, i, items, tot, i < pages.length - 1, o3); }); return out; };
    {
        const rawM = require('./desk/clobe-raw'), RG = { from: '2026-11-26', to: '2026-12-09' }, C = 'get_card_approvals';
        const fsOf = files => ({ readdirSync: () => Object.keys(files), readFileSync: f2 => { const k = path.basename(f2); if (!(k in files)) throw new Error('ENOENT'); return files[k]; }, unlinkSync: f2 => { delete files[path.basename(f2)]; } });
        const col = (files, kind, rg) => rawM.collect('/r', kind || 'card_approvals', rg || RG, fsOf(files));
        const ids = (a, n) => Array.from({ length: n }, (_, i) => ({ approvalId: a + i, usedAmountKrw: 1000 + i, memberStoreName: '가게' + (a + i) }));
        let c = col(rawSet(C, RG, [ids(1, 2), ids(3, 2), ids(5, 1)]));
        ok(c.ok && c.items.length === 5 && c.total === 5 && c.pages === 3 && eq(c.items.map(x => x.approvalId), [1, 2, 3, 4, 5]) && c.items[4].usedAmountKrw === 1000 && c.as_of === '2026-12-09T08:50:00', '원문 3쪽 → 5줄(순서·값 그대로) · 전체 건수 5 와 맞음');
        ok(col(rawSet(C, RG, [[]])).ok && col(rawSet(C, RG, [[]])).items.length === 0, '0건(전체 0 · 한 쪽) = 통과');
        ok(col({}).ok === false && col({}).none === true, '원문 없음 = 실패');
        let fl = rawSet(C, RG, [ids(1, 2), ids(3, 2), ids(5, 1)]); delete fl[`raw-${C}-0001-1.json`];
        ok(/쪽 빈틈/.test(col(fl).why), '가운데 쪽 빠짐 = 쪽 빈틈');
        fl = rawSet(C, RG, [ids(1, 2), ids(3, 2), ids(5, 1)]); delete fl[`raw-${C}-0002-1.json`];
        ok(/쪽 빈틈\(마지막 쪽까지 안 읽음\)/.test(col(fl).why), '마지막 쪽을 안 읽음(hasNext true 로 끝) = 실패');
        fl = rawSet(C, RG, [ids(1, 2), ids(3, 2)]); fl[`raw-${C}-0001-1.json`] = rawFile(C, RG, 1, ids(3, 1), 4, false);
        ok(/건수 어긋남\(전체 4 · 모은 줄 3\)/.test(col(fl).why), '전체 4 인데 모은 줄 3 = 건수 어긋남');
        fl = rawSet(C, RG, [ids(1, 2), ids(2, 2)]);
        ok(/같은 id 가 겹침/.test(col(fl).why), '같은 id 가 두 쪽에 = 실패');
        fl = rawSet(C, RG, [ids(1, 2), ids(3, 2)]); fl[`raw-${C}-0001-1.json`] = rawFile(C, RG, 1, ids(3, 2), 5, false);
        ok(/건수 어긋남\(읽는 사이/.test(col(fl).why), '쪽마다 전체 건수가 다름 = 실패');
        ok(/전체 건수 칸이 없어 대조 못 함/.test(col(rawSet(C, RG, [ids(1, 2)], { drop: ['totalElements'] })).why), '전체 건수 칸이 없으면 대조 못 함 = 실패(닫힘)');
        ok(/다음 쪽 칸이 없어/.test(col(rawSet(C, RG, [ids(1, 2)], { drop: ['hasNext'] })).why), 'hasNext 칸이 없으면 실패(닫힘)');
        ok(/응답 꼴이 다름/.test(col(rawSet(C, RG, [ids(1, 2)], { resp: 'Error: unauthorized' })).why) && /응답 꼴이 다름/.test(col(rawSet(C, RG, [ids(1, 2)], { resp: [{ type: 'text', text: '{"content":' }] })).why) && /응답 꼴이 다름/.test(col(rawSet(C, RG, [ids(1, 2)], { resp: [{ type: 'text', text: '{}' }, { type: 'text', text: '{}' }] })).why), '응답이 오류 글·깨진 JSON·글 덩이 둘 = 실패');
        ok(col(rawSet(C, RG, [ids(1, 2)], { resp: { content: ids(1, 2), totalElements: 2, page: 0, hasNext: false } })).ok && col(rawSet(C, RG, [ids(1, 2)], { resp: JSON.stringify({ content: ids(1, 2), totalElements: 2, page: 0, hasNext: false }) })).ok, '응답이 객체·JSON 글자로 와도 읽음(꼴 변형)');
        ok(/시킨 기간으로 읽은 조회가 없음/.test(col(rawSet(C, { from: '2026-12-01', to: '2026-12-09' }, [ids(1, 2)])).why), '다른 기간으로 읽은 원문 = 안 씀');
        ok(!col(rawSet(C, RG, [ids(1, 2)], { input: { startDate: '20261126' } })).ok && !col(rawSet(C, RG, [ids(1, 2)], { input: { endDate: '2026-12-09T23:59:59' } })).ok && !col(rawSet(C, RG, [ids(1, 2)], { input: { startDate: '2026-11-27', userQuery: '2026-11-26 부터' } })).ok, '기간은 글자가 똑같아야(날짜가 다른 칸에 들어 있기만 한 꼴·다른 글자 꼴 = 실패 · #1401-D5)');
        const bad = (inp2, kind, tool) => col(rawSet(tool || C, RG, [kind === 'tax_invoices' ? [{ id: 'A'.repeat(24) }] : ids(1, 2)], { input: inp2 }), kind);
        ok(/거름 칸이 섞임\(searchParam\)/.test(bad({ searchParam: '스타벅스' }).why) && /거름 칸이 섞임\(paymentType\)/.test(bad({ paymentType: 'X' }).why) && /거름 칸이 섞임\(homeForeignType\)/.test(bad({ homeForeignType: 'FOREIGN' }).why), '카드: 거름 칸(searchParam·paymentType·homeForeignType)에 값 = 실패(줄 수는 맞아도)');
        ok(/거름 칸이 섞임\(excludeCanceled\)/.test(bad({ excludeCanceled: true }).why) && bad({ excludeCanceled: false }).ok && bad({ searchParam: null, paymentType: '', sort: 'usedAt,desc', userQuery: '카드 승인 받기' }).ok, '카드: excludeCanceled true = 실패 · false·빈 거름 칸·sort·userQuery = 통과');
        ok(/모르는 칸\(cardNo\)/.test(bad({ cardNo: '1234' }).why), '카드: 스키마에 없는 칸 = 실패');
        const T2 = 'get_tax_invoices';
        ok(/거름 칸이 섞임\(type\)/.test(bad({ type: 'SALES' }, 'tax_invoices', T2).why) && bad({ type: 'PURCHASE' }, 'tax_invoices', T2).ok && bad({ type: null }, 'tax_invoices', T2).ok && bad({}, 'tax_invoices', T2).ok, '계산서: type SALES = 실패 · 없음·null·PURCHASE = 통과');
        ok(/거름 칸이 섞임\(taxClientId\)/.test(bad({ taxClientId: 5 }, 'tax_invoices', T2).why) && /거름 칸이 섞임\(searchParam\)/.test(bad({ searchParam: '상회' }, 'tax_invoices', T2).why) && /모르는 칸\(sort\)/.test(bad({ sort: 'x' }, 'tax_invoices', T2).why), '계산서: taxClientId·searchParam 값·카드 전용 칸(sort) = 실패');
        { const one1 = JSON.parse(rawFile(C, RG, 0, ids(1, 1), 1, false)); one1.tool_input = one1.tool_input.input; ok(/조회 인자 꼴이 다름|시킨 기간/.test(col({ [`raw-${C}-0000-1.json`]: JSON.stringify(one1) }).why), '인자가 {input:{…}} 한 겹이 아니면 실패'); one1.tool_input = { input: one1.tool_input, extra: 1 }; ok(/조회 인자 꼴이 다름/.test(col({ [`raw-${C}-0000-1.json`]: JSON.stringify(one1) }).why), '맨 위에 덧칸이 있으면 실패'); }
        { const mix = rawSet(C, RG, [ids(1, 2), ids(3, 1)]); const p1 = JSON.parse(mix[`raw-${C}-0001-1.json`]); p1.tool_input.input.size = 50; mix[`raw-${C}-0001-1.json`] = JSON.stringify(p1); ok(!col(mix).ok, '한 묶음 안 쪽들의 인자(쪽 번호 빼고)가 다르면 한 조회로 안 침'); }
        { const fb = Object.assign(rawSet(C, RG, [ids(7, 1)], { input: { searchParam: 'x' } }), {}); const cl = rawSet(C, RG, [ids(1, 2)]); fb[`raw-${C}-0009-1.json`] = cl[`raw-${C}-0000-1.json`]; ok(col(fb).ok && col(fb).items.length === 2, '거름 낀 조회가 있어도 뒤에 거름 없는 온전한 조회가 있으면 그것만 씀'); }
        fl = Object.assign(rawSet(C, { from: '2026-12-01', to: '2026-12-09' }, [ids(90, 1)]), {}); const good = rawSet(C, RG, [ids(1, 2)]); fl[`raw-${C}-0009-1.json`] = good[`raw-${C}-0000-1.json`];
        c = col(fl); ok(c.ok && c.items.length === 2 && c.items[0].approvalId === 1, 'AI 가 다른 기간도 한 번 읽었어도 시킨 기간 것만 모음');
        fl = rawSet(C, RG, [ids(1, 2), ids(3, 1)]); fl[`raw-${C}-0005-1.json`] = fl[`raw-${C}-0000-1.json`];
        ok(col(fl).ok && col(fl).items.length === 3, '같은 쪽을 두 번 읽음 = 한 번만 셈');
        ok(/id 없는 줄|approvalId 없는 줄/.test(col(rawSet(C, RG, [[{ usedAmountKrw: 1 }]])).why), 'id 없는 줄 = 실패');
        ok(/쪽 번호가 응답과 다름/.test(col(rawSet(C, RG, [ids(1, 1)], { body: { page: 3 } })).why), '인자 쪽 번호 ≠ 응답 쪽 번호 = 실패');
        ok(/도구 이름이 다름/.test(col({ [`raw-${C}-0000-1.json`]: rawFile('get_tax_invoices', RG, 0, [], 0, false) }).why), '파일 이름과 안의 도구가 다르면 실패');
        ok(col(rawSet('get_tax_invoices', RG, [[{ id: 'A'.repeat(24) }]]), 'tax_invoices').ok && col(rawSet(C, RG, [ids(1, 1)]), 'tax_invoices').none === true, '계산서 = id 칸 · 카드 원문은 계산서로 안 셈');
        fl = rawSet(C, RG, [ids(1, 1)]); fl['status.json'] = '{}'; rawM.wipe('/r', fsOf(fl));
        ok(eq(Object.keys(fl), ['status.json']), '지우기 = raw-*.json 만');
        // 훅 실물 — stdin 한 덩이 → 폴더에 그대로
        const hd = path.join(TMP, 'rawhook'); const hk = (inp, env) => cp.spawnSync(process.execPath, [path.join(__dirname, 'desk', 'clobe-raw.js')], { input: JSON.stringify(inp), env: Object.assign({}, process.env, env), encoding: 'utf8', timeout: 20000 });
        const inp = { tool_name: 'mcp__clobe__get_card_approvals', tool_input: { input: { startDate: RG.from, endDate: RG.to, page: 0, size: 100 } }, tool_response: [{ type: 'text', text: JSON.stringify({ content: ids(1, 2), totalElements: 2, page: 0, hasNext: false }) }], session_id: 'x', transcript_path: 'y' };
        let h = hk(inp, { CLOBE_RAW_DIR: hd });
        const got = fs.existsSync(hd) ? fs.readdirSync(hd) : [];
        ok(h.status === 0 && got.length === 1 && /^raw-get_card_approvals-\d+-\d+\.json$/.test(got[0]), '훅: 응답 원문을 폴더에 한 파일로(exit 0)');
        const saved = got.length ? JSON.parse(fs.readFileSync(path.join(hd, got[0]), 'utf8')) : {};
        ok(eq(Object.keys(saved).sort(), ['tool_input', 'tool_name', 'tool_response']) && eq(saved.tool_response, inp.tool_response), '훅: 응답 글자 그대로 · 세션 칸은 안 남김');
        ok(rawM.collect(hd, 'card_approvals', RG).ok && rawM.collect(hd, 'card_approvals', RG).items.length === 2, '훅이 쓴 파일을 collect 가 읽음(실물 왕복)');
        h = hk(Object.assign({}, inp, { tool_name: 'mcp__clobe__get_bank_transactions' }), { CLOBE_RAW_DIR: hd });
        ok(h.status === 0 && fs.readdirSync(hd).length === 1, '훅: 다른 도구(계좌)는 안 받아 둠');
        const hd2 = path.join(TMP, 'rawhook2'); h = hk(inp, { CLOBE_RAW_DIR: '' });
        ok(h.status === 0 && !fs.existsSync(hd2) && fs.readdirSync(hd).length === 1, '훅: 폴더 변수가 없으면 아무것도 안 함');
        h = cp.spawnSync(process.execPath, [path.join(__dirname, 'desk', 'clobe-raw.js')], { input: 'not json', env: Object.assign({}, process.env, { CLOBE_RAW_DIR: hd }), encoding: 'utf8', timeout: 20000 });
        ok(h.status === 0 && fs.readdirSync(hd).length === 1, '훅: 깨진 입력에도 exit 0(받기 실행을 막지 않음 · 원문이 없으면 collect 가 닫음)');
        const hs = clobe.hookSettings('/g.js', 'node', '/r.js'), hs0 = clobe.hookSettings('/g.js', 'node');
        ok(!hs0.hooks.PostToolUse && hs.hooks.PostToolUse.length === 1 && new RegExp(hs.hooks.PostToolUse[0].matcher).test('mcp__clobe__get_tax_invoices') && !new RegExp(hs.hooks.PostToolUse[0].matcher).test('mcp__clobe__get_tax_invoices_x') && !new RegExp(hs.hooks.PostToolUse[0].matcher).test('mcp__clobe__get_bank_transactions') && eq(hs.hooks.PreToolUse, hs0.hooks.PreToolUse), '훅 설정: 받기 길에만 PostToolUse(카드·계산서 두 도구) · 문지기는 그대로');
        // push raw 명령 · 시간 제한
        fs.rmSync(hd, { recursive: true, force: true }); fs.mkdirSync(hd, { recursive: true }); const two = rawSet(C, RG, [ids(1, 2), ids(3, 1)]); for (const k of Object.keys(two)) fs.writeFileSync(path.join(hd, k), two[k]);
        fs.writeFileSync(path.join(hd, `raw-get_tax_invoices-0000-1.json`), rawFile('get_tax_invoices', RG, 0, [{ id: 'A'.repeat(24) }], 1, false));
        let pr2 = await push.main(['raw', hd, '9', 'card_approvals', '2026-11-26', '2026-12-08', '--dry']);
        ok(pr2.ok === false && /원문 대조 실패/.test(pr2.stopped) && fs.readdirSync(hd).length === 3, 'push raw --dry: 기간이 다르면 안 보냄 · 원문은 남김');
        fs.unlinkSync(path.join(hd, `raw-${C}-0001-1.json`)); pr2 = await push.main(['raw', hd, '9', 'card_approvals', RG.from, RG.to]);
        ok(pr2.ok === false && /쪽 빈틈/.test(pr2.stopped) && /원문은 지웠어요/.test(pr2.stopped), 'push raw: 쪽이 빠지면 안 보냄(서버 호출 전)');
        ok(eq(fs.readdirSync(hd), ['raw-get_tax_invoices-0000-1.json']), 'push raw: 진짜 보내기는 실패해도 그 종류 원문을 지움 · 다른 종류(계산서)는 남김');
        { const of0 = global.fetch, pe = process.env.CLOBE_DESK_TOKEN_FILE; let hit = 0; global.fetch = async () => { hit++; return { ok: true, status: 200, json: async () => ({ ok: true, received: 1, inserted: 1, updated: 0, skipped: 0 }) }; };
          const pr3 = await push.main(['raw', hd, '9', 'tax_invoices', RG.from, RG.to]); global.fetch = of0;
          ok(!fs.existsSync(hd) || fs.readdirSync(hd).length === 0, `push raw: 끝나면(성공이든 토큰 없음이든) 원문 폴더를 비움 — 이번 결과 ok=${pr3.ok} · 서버 호출 ${hit}`); }
        fs.mkdirSync(hd, { recursive: true });
        ok((await push.main(['raw', hd, 'x', 'card_approvals', RG.from, RG.to])).error && (await push.main(['raw', hd, '9', 'bank', RG.from, RG.to])).error, 'push raw: 지시 id·종류 꼴 확인');
        calls.length = 0; const slow = (u, o4) => new Promise((res, rej) => { o4.signal.addEventListener('abort', () => rej(o4.signal.reason || new Error('aborted'))); });
        const t0 = Date.now(), ka = setTimeout(() => { }, 8000);   /* 시간 제한 타이머는 프로세스를 붙잡지 않아(unref) 가짜 fetch 만으로는 node 가 그냥 끝남 → 붙잡아 둠 */
        r = await push.send(card(3), 9, {}, { fetch: slow, token: 'x', env: {}, timeoutMs: 150 }); clearTimeout(ka);
        ok(r.ok === false && /서버에 닿지 못했어요/.test(r.stopped) && Date.now() - t0 < 5000, 'push: 서버가 답이 없으면 시간 제한 뒤 실패(매달리지 않음)');
        ok(/AbortSignal\.timeout\(deps\.timeoutMs \|\| 60000\)/.test(fs.readFileSync(path.join(__dirname, 'desk', 'clobe-push.js'), 'utf8')), 'push: 기본 시간 제한 60초');
    }

    // maybe — 가짜 설정·가짜 실행·가짜 서버
    const mkSync = (o2) => {
        const S = Object.assign({ now: T('2026-12-09T00:05:00Z'), cfg: AON0, last: null, state: null, cfgN: 0, lastN: 0, claims: [], sets: [], recs: [], logs: [], runs: 0, sends: [], ready: true, sub: false, plan: { args: ['--mcp-config', 'x'], allow: 'a' },
            files: now => Object.assign({}, rawSet('get_card_approvals', sync.ranges(now, 14).card, [[{ approvalId: 1 }, { approvalId: 2 }]]), rawSet('get_tax_invoices', sync.ranges(now, 14).tax, [[{ id: 'A'.repeat(24) }]])),
            sendRes: doc => ({ ok: true, result: [{ kind: doc.kind, received: doc.items.length, inserted: doc.items.length, updated: 0, skipped: 0, errors: 0 }] }), claimOk: true }, o2 || {});
        const disk = {};
        S.disk = disk;
        S.d = {
            now: () => S.now, log: m => S.logs.push(m), dir: '/tmp/cs', subDown: () => S.sub, ready: () => S.ready,
            cfg: async () => { S.cfgN++; return S.cfg; }, cfgGet: async () => { S.lastN++; return S.last; },
            claim: async (old, next) => { S.claims.push({ old, next }); if (S.claimOk) S.last = next; return S.claimOk; },
            cfgSet: async (k, v) => { S.sets.push(v); S.last = v; }, record: async (kind, ch) => { S.recs.push({ kind, ch }); },
            state: { read: () => S.state, write: v => { S.state = v; } },
            planFor: async () => S.plan,
            spawnRun: async (p, at) => { S.runs++; S.promptSeen = p; const fl = typeof S.files === 'function' ? S.files(S.now) : S.files; for (const k of Object.keys(fl)) if (fl[k] != null) disk[path.join('/tmp/cs', k)] = typeof fl[k] === 'string' ? fl[k] : JSON.stringify(fl[k]); return { code: 0 }; },
            send: async doc => { S.sends.push(doc); return S.sendRes(doc); },
            fs: { mkdirSync: () => { }, readdirSync: dir => Object.keys(disk).filter(k => path.dirname(k) === path.join(dir)).map(k => path.basename(k)), unlinkSync: f2 => { if (!(f2 in disk)) throw new Error('ENOENT'); delete disk[f2]; }, readFileSync: f2 => { if (!(f2 in disk)) throw new Error('ENOENT'); return disk[f2]; } },
        };
        return S;
    };
    let S = mkSync({ now: T('2026-12-08T22:00:00Z') }); let w = await sync.maybe(S.d);
    ok(w.waitMs > 0 && S.cfgN === 0 && S.lastN === 0 && S.runs === 0, 'KST 07시 = 설정도 안 읽음(조회 0)');
    S = mkSync({ cfg: { enabled: true } }); w = await sync.maybe(S.d);
    ok(w.waitMs === sync.OFF_WAIT_MS && S.cfgN === 1 && S.lastN === 0 && S.claims.length === 0 && S.runs === 0, 'sync 꺼짐 = 설정 줄 1번만 읽고 30분 쉼(상태 줄·실행 0)');
    S = mkSync({ cfg: { enabled: false, sync: { enabled: true } } }); await sync.maybe(S.d);
    ok(S.runs === 0 && S.claims.length === 0 && S.lastN === 0, 'clobe_desk 꺼짐 = sync 가 켜져 있어도 안 돎');
    S = mkSync({ ready: false }); await sync.maybe(S.d);
    ok(S.runs === 0 && S.claims.length === 0, 'clobe-mcp.json 없는 기기 = 집지 않음');
    S = mkSync(); w = await sync.maybe(S.d);
    ok(S.runs === 1 && S.claims.length === 1 && S.claims[0].old === null && S.claims[0].next.status === 'running' && S.claims[0].next.tries === 1, '켜짐 + 09:05 = 집고(running) 1번 돎');
    ok(S.sends.length === 2 && eq(S.sends[0].range, { from: '2026-11-26', to: '2026-12-09' }) && eq(S.sends[1].range, { from: '2026-11-01', to: '2026-12-09' }) && S.sends[0].kind === 'card_approvals', '서버로 2번(카드·계산서) · 기간은 시킨 값으로 고정(실행이 적은 기간 무시)');
    ok(S.sets.length === 1 && S.sets[0].status === 'ok' && S.sets[0].counts.card.inserted === 2 && S.sets[0].counts.tax.received === 1 && !('why' in S.sets[0]), '끝 = 상태 ok + 건수');
    ok(S.recs.length === 1 && S.recs[0].kind === 'ok' && /카드 받음 2 · 새로 2/.test(S.recs[0].ch.after) && !S.recs[0].ch.left, '성공 = 기록 한 줄(인수인계 아님 · 건수만)');
    ok(Object.keys(S.disk).length === 0, '받은 파일(가맹점·금액)은 넣은 뒤 지움');
    ok(S.state && S.state.final === true && w.waitMs === sync.OFF_WAIT_MS, '오늘 끝 표시');
    const c0 = S.cfgN; w = await sync.maybe(S.d); S.now = T('2026-12-09T06:00:00Z'); await sync.maybe(S.d);
    ok(S.runs === 1 && S.cfgN === c0 && S.claims.length === 1, '같은 날 다시 불러도 안 돎 · 설정도 안 읽음(하루 1번)');
    S.state = null; await sync.maybe(S.d);
    ok(S.runs === 1 && S.claims.length === 1 && S.state.final === true, '재시작(로컬 표시 없음)이어도 DB 상태 ok 를 보고 안 돎');
    S.now = T('2026-12-10T00:01:00Z'); await sync.maybe(S.d);
    ok(S.runs === 2 && S.claims[1].old.day === '2026-12-09' && S.claims[1].next.day === '2026-12-10', '다음 날 09:01 = 다시 1번(어제 줄과 바꿔 끼움)');
    S = mkSync({ claimOk: false }); w = await sync.maybe(S.d);
    ok(S.runs === 0 && S.sets.length === 0 && w.waitMs === 60000, '다른 창구가 먼저 집음 = 안 돎');
    S = mkSync({ last: { day: '2026-12-09', status: 'running', tries: 1, at: '2026-12-09T00:01:00Z' } }); await sync.maybe(S.d);
    ok(S.runs === 0 && S.claims.length === 0, '다른 창구가 도는 중 = 안 돎');
    S = mkSync({ now: T('2026-12-08T23:30:00Z') }); await sync.maybe(S.d);
    ok(S.runs === 0, 'KST 08:30 = 안 돎');
    // 실패 → 30분 뒤 1번 더 → 멈춤
    S = mkSync({ files: { 'status.json': { ok: false, login: true } } }); w = await sync.maybe(S.d);
    ok(S.runs === 1 && S.sets[0].status === 'fail' && S.sets[0].tries === 1 && /로그인 다시 필요/.test(S.sets[0].why) && S.recs.length === 0 && w.waitMs === sync.RETRY_MS && !(S.state && S.state.final), '실패 1번째 = 상태 fail · 30분 뒤 다시 · 인수인계 아직 없음');
    S.now += 10 * 60000; await sync.maybe(S.d);
    ok(S.runs === 1, '10분 뒤 = 아직 안 돎');
    S.now += 21 * 60000; w = await sync.maybe(S.d);
    ok(S.runs === 2 && S.sets[1].tries === 2 && S.sets[1].status === 'fail', '31분 뒤 = 2번째');
    ok(S.recs.length === 1 && S.recs[0].kind === 'fail' && /오늘은 멈춤/.test(S.recs[0].ch.what) && /클로브 로그인 다시 필요 — 대표에게/.test(S.recs[0].ch.left) && S.state.final === true, '2번째도 실패 = 인수인계 한 줄(로그인 글) + 그날 멈춤');
    for (let i = 0; i < 5; i++) { S.now += 60 * 60000; S.state = null; await sync.maybe(S.d); }
    ok(S.runs === 2 && S.recs.length === 1, '그 뒤 몇 시간을 불러도(재시작 포함) 다시 안 돎·한 줄 더 안 남김');
    S = mkSync({ files: { 'status.json': { ok: false, login: true } } }); await sync.maybe(S.d); S.files = mkSync().files; S.now += 31 * 60000; await sync.maybe(S.d);
    ok(S.runs === 2 && S.sets[1].status === 'ok' && S.recs.length === 1 && S.recs[0].kind === 'ok', '1번째 실패 → 2번째 성공 = 성공 기록만');
    const failCase = async (o2, re, nm) => { const X = mkSync(o2); await sync.maybe(X.d); ok(X.sets[0].status === 'fail' && re.test(X.sets[0].why) && Object.keys(X.disk).length === 0, nm); return X; };
    let X = await failCase({ plan: { fail: true } }, /문지기 확인 실패/, '문지기 실패 = 실패(실행 0)'); ok(X.runs === 0, '  └ claude 실행 안 함');
    X = await failCase({ plan: null }, /안 붙음/, '클로브 안 붙음(설정·파일) = 실패'); ok(X.runs === 0, '  └ claude 실행 안 함');
    X = await failCase({ sub: true }, /대표 요금제 로그인 만료/, '대표 요금제 로그인 만료 = 실패(콘솔로 안 넘어감)'); ok(X.runs === 0, '  └ claude 실행 안 함');
    await failCase({ files: {} }, /card 응답을 안 남김/, '실행이 원문을 안 남김 = 실패');
    await failCase({ files: { 'status.json': { ok: false, why: '수집 실패' } } }, /클로브 읽기 실패\(수집 실패\)/, '클로브 수집 실패 = 실패');
    const RNOW = sync.ranges(T('2026-12-09T00:05:00Z'), 14), cardOnly = rawSet('get_card_approvals', RNOW.card, [[{ approvalId: 1 }]]);
    X = await failCase({ files: cardOnly }, /tax 응답을 안 남김/, '카드만 읽고 계산서를 안 읽음 = 실패'); ok(X.sends.length === 0, '  └ 둘 다 대조가 맞기 전에는 카드도 안 넣음');
    X = await failCase({ files: Object.assign({}, mkSync().files(T('2026-12-09T00:05:00Z')), { 'raw-get_card_approvals-0000-1.json': rawFile('get_card_approvals', RNOW.card, 0, [{ approvalId: 1 }], 3, false) }) }, /card 건수 어긋남\(전체 3 · 모은 줄 1\)/, '카드 건수 어긋남 = 실패(why 에 건수 어긋남)'); ok(X.sends.length === 0, '  └ 아무것도 안 넣음');
    X = await failCase({ files: Object.assign({}, mkSync().files(T('2026-12-09T00:05:00Z')), rawSet('get_tax_invoices', RNOW.tax, [[{ id: 'A'.repeat(24) }], [{ id: 'A'.repeat(24) }]])) }, /tax 같은 id 가 겹침/, '계산서 id 겹침 = 실패'); ok(X.sends.length === 0, '  └ 카드도 안 넣음');
    S = mkSync({ files: now => Object.assign({}, rawSet('get_card_approvals', sync.ranges(now, 14).card, [[]]), rawSet('get_tax_invoices', sync.ranges(now, 14).tax, [[{ id: 'B'.repeat(24) }]])) }); await sync.maybe(S.d);
    ok(S.sets[0].status === 'ok' && S.sends.length === 1 && S.sends[0].kind === 'tax_invoices' && S.sets[0].counts.card.received === 0, '카드 0건 = 서버 호출 없이 0 으로 · 계산서만 넣음');
    S = mkSync({ files: now => Object.assign({ 'status.json': { ok: false, login: true } }, mkSync().files(now)) }); await sync.maybe(S.d);
    ok(S.sets[0].status === 'fail' && /로그인 다시 필요/.test(S.sets[0].why) && S.sends.length === 0, '로그인 표시가 있으면 원문이 있어도 안 넣음');
    X = await failCase({ sendRes: () => ({ ok: false, status: 401, stopped: 'DESK_TOKEN' }) }, /서버로 넣기 실패\(card · 401\).*토큰/, '서버 401 = 실패(토큰 안내)'); ok(X.sends.length === 1, '  └ 카드가 거절되면 계산서는 안 보냄');
    await failCase({ sendRes: () => ({ ok: false, status: 503 }) }, /서버로 넣기 실패\(card · 503\)/, '서버 503 = 실패');
    X = mkSync({ d2: 1 }); X.d.spawnRun = async () => { throw new Error('boom'); }; await sync.maybe(X.d);
    ok(X.sets[0].status === 'fail' && /오류: boom/.test(X.sets[0].why), '실행이 던져도 상태 fail 로 닫힘(running 으로 안 남음)');
    S = mkSync({ sendRes: doc => ({ ok: true, result: [Object.assign({ kind: doc.kind, received: 3, inserted: 0, updated: 3, skipped: 0, errors: 0 }, doc.kind === 'card_approvals' ? { cancel_with_report: [11, 12], cancel_excel: [5] } : {})] }) }); await sync.maybe(S.d);
    ok(S.recs[0].kind === 'handover' && /결의서 붙은 카드 줄이 취소됨 2건/.test(S.recs[0].ch.left) && /엑셀 줄 취소 1건/.test(S.recs[0].ch.after) && S.sets[0].counts.card.cancel_with_report === 2, '결의서 붙은 줄 취소 = 인수인계 줄(건수만 · id·금액 0)');
    ok(!/11|12/.test(S.recs[0].ch.left.replace('2건', '')) && !JSON.stringify(S.recs).includes('approvalId'), '기록에 줄 자료 없음');
    S = mkSync({ last: { day: '2026-12-09', status: 'running', tries: 2, at: '2026-12-09T00:00:00Z' }, now: T('2026-12-09T02:00:00Z') }); await sync.maybe(S.d);
    ok(S.runs === 0 && S.claims.length === 1 && S.claims[0].next.status === 'fail' && S.recs.length === 1 && S.recs[0].kind === 'fail' && S.state.final === true, '2번째가 돌다 끊긴 채 = 실패로 닫고 한 줄 · 안 돎');
    {   // #1403-D 통장 거래 받기 — 커서 사슬 대조 · 줄 줄이기(계좌 끝 4자리) · 자동 받기 3번째 종류
        const raw = require('./desk/clobe-raw.js'), push = require('./desk/clobe-push.js');
        const RB = { from: '2026-11-26', to: '2026-12-09' }, TB = 'get_labeled_transactions';
        const bf = (cur, items, tot, next, extra) => JSON.stringify({ tool_name: 'mcp__clobe__' + TB, tool_input: { input: Object.assign({ companyId: 'c', startDate: RB.from, endDate: RB.to, size: 100 }, cur ? { cursor: cur } : {}, extra || {}) }, tool_response: JSON.stringify({ content: items, totalElements: tot, hasNext: !!next, nextCursor: next || null, dataAsOf: '2026-12-09T08:00:00' }) });
        const FS = files => ({ readdirSync: () => Object.keys(files), readFileSync: (p) => files[path.basename(p)] });
        const row = i => ({ transactionId: i, transactionAt: '2026-12-01T10:00:00', inAmount: i % 2 ? 1000 : 0, outAmount: i % 2 ? 0 : 500, afterBalance: 99999, accountNumber: '110-123-456789', accountName: '별칭', bankName: '은행', memo: 'm', businessEntityName: 'x', labelAmount: 1, category: 'c', transactionDescription: 'd', accountId: 7 });
        let c = raw.collect('/d', 'bank_transactions', RB, FS({ ['raw-' + TB + '-2-1.json']: bf('c1', [row(3)], 3, null), ['raw-' + TB + '-1-1.json']: bf(null, [row(1), row(2)], 3, 'c1') }));
        ok(c.ok && c.items.length === 3 && c.pages === 2 && c.total === 3, '통장: 커서 사슬(첫 쪽 → nextCursor → 끝) · 전체 건수 = 모은 줄');
        c = raw.collect('/d', 'bank_transactions', RB, FS({ ['raw-' + TB + '-1-1.json']: bf(null, [row(1), row(2)], 3, 'c1') }));
        ok(!c.ok && /쪽 빈틈/.test(c.why), '통장: 다음 쪽을 안 읽음 = 실패');
        c = raw.collect('/d', 'bank_transactions', RB, FS({ ['raw-' + TB + '-2-1.json']: bf('c1', [row(3)], 3, null) }));
        ok(!c.ok && /첫 쪽/.test(c.why), '통장: 첫 쪽 없음 = 실패');
        c = raw.collect('/d', 'bank_transactions', RB, FS({ ['raw-' + TB + '-1-1.json']: bf(null, [row(1), row(2)], 3, 'c1'), ['raw-' + TB + '-2-1.json']: bf('c1', [row(3)], 3, null), ['raw-' + TB + '-3-1.json']: bf('zz', [row(9)], 3, null) }));
        ok(!c.ok && /사슬 밖/.test(c.why), '통장: 커서가 안 이어지는 쪽이 섞임 = 실패');
        c = raw.collect('/d', 'bank_transactions', RB, FS({ ['raw-' + TB + '-1-1.json']: bf(null, [row(1), row(2)], 3, 'c1'), ['raw-' + TB + '-2-1.json']: bf('c1', [row(2)], 3, null) }));
        ok(!c.ok && /건수 어긋남/.test(c.why), '통장: 같은 거래가 다른 쪽에 또 옴(합치면 전체 건수보다 적음) = 실패');
        c = raw.collect('/d', 'bank_transactions', RB, FS({ ['raw-' + TB + '-1-1.json']: bf(null, [row(1), Object.assign(row(1), { category: '다른 분류', labelAmount: 9 }), row(2)], 2, null) }));
        ok(c.ok && c.items.length === 2 && c.merged === 1, '통장: 한 거래가 분류 둘로 나뉘어 두 줄(거래 칸 같음) = 한 줄로 합침 · 전체 건수 = 거래 수(실물 12/9)');
        c = raw.collect('/d', 'bank_transactions', RB, FS({ ['raw-' + TB + '-1-1.json']: bf(null, [row(1), Object.assign(row(1), { outAmount: 7 }), row(2)], 2, null) }));
        ok(!c.ok && /거래 내용이 다름/.test(c.why), '통장: 같은 id 인데 금액이 다름 = 실패');
        c = raw.collect('/d', 'bank_transactions', RB, FS({ ['raw-' + TB + '-1-1.json']: bf(null, [row(1)], 2, null) }));
        ok(!c.ok && /건수 어긋남/.test(c.why), '통장: 전체 건수 ≠ 모은 줄 = 실패');
        c = raw.collect('/d', 'bank_transactions', RB, FS({ ['raw-' + TB + '-1-1.json']: bf(null, [row(1)], 1, 'c1') }));
        ok(!c.ok, '통장: hasNext 인데 끝까지 안 읽음 = 실패');
        for (const [ex, nm] of [[{ direction: 'IN' }, '방향'], [{ accountId: 7 }, '계좌 지정'], [{ searchParam: 'x' }, '낱말'], [{ onlyUnclassified: true }, '미분류만'], [{ categoryId: 3 }, '분류'], [{ businessEntityIds: [1] }, '거래처'], [{ page: 0 }, '모르는 칸']]) {
            c = raw.collect('/d', 'bank_transactions', RB, FS({ ['raw-' + TB + '-1-1.json']: bf(null, [row(1)], 1, null, ex) }));
            ok(!c.ok && /거름 칸|모르는 칸/.test(c.why), '통장: 거름 인자(' + nm + ') = 실패');
        }
        c = raw.collect('/d', 'bank_transactions', RB, FS({ ['raw-' + TB + '-1-1.json']: bf(null, [row(1)], 1, null, { direction: null, businessEntityIds: [], onlyUnclassified: false, userQuery: 'q' }) }));
        ok(c.ok, '통장: 거름 칸이 빈 값(null·빈 배열·false)이면 통과');
        c = raw.collect('/d', 'bank_transactions', { from: '2026-11-25', to: RB.to }, FS({ ['raw-' + TB + '-1-1.json']: bf(null, [row(1)], 1, null) }));
        ok(!c.ok, '통장: 기간이 시킨 것과 다르면 실패');
        const sl = raw.slim('bank_transactions', [row(1), Object.assign(row(2), { accountNumber: '12' })]), js = JSON.stringify(sl);
        ok(sl[0].accountLast4 === '6789' && !('accountNumber' in sl[0]) && !/110-123|별칭|99999|afterBalance|memo|businessEntity|labelAmount/.test(js) && sl[0].transactionId === 1 && sl[0].inAmount === 1000 && sl[0].bankName === '은행' && sl[0].accountId === 7, '통장 줄 줄이기: 계좌는 끝 4자리(accountLast4)만 · 전체 번호·별칭·잔액·메모·거래처 칸 안 보냄');
        ok(!('accountLast4' in sl[1]) && raw.slim('card_approvals', [{ a: 1 }])[0].a === 1, '  └ 번호가 4자리 미만이면 칸 없음 · 다른 종류는 그대로');
        ok(raw.MATCHER.includes('get_labeled_transactions') && !raw.MATCHER.includes('get_bank_accounts'), '원문 훅 = 통장 거래 조회만 더 잡음');
        {   const hd = path.join(TMP, 'rawbank'); fs.mkdirSync(hd, { recursive: true }); fs.writeFileSync(path.join(hd, 'raw-' + TB + '-1-1.json'), bf(null, [row(1), row(2)], 2, null));
            const sent = []; const of0 = global.fetch; global.fetch = async (u, o4) => { sent.push(JSON.parse(o4.body)); return { ok: true, status: 200, json: async () => ({ ok: true, received: 2, inserted: 2, updated: 0, skipped: 0, errors: [] }) }; };
            const e0 = process.env.CLOBE_DESK_TOKEN; process.env.CLOBE_DESK_TOKEN = 'tok';
            const pr = await push.main(['raw', hd, '9', 'bank_transactions', RB.from, RB.to, '--dry']); global.fetch = of0; if (e0 === undefined) delete process.env.CLOBE_DESK_TOKEN; else process.env.CLOBE_DESK_TOKEN = e0;
            ok(pr.ok && sent.length === 1 && sent[0].kind === 'bank_transactions' && sent[0].items.length === 2 && sent[0].items[0].accountLast4 === '6789' && !/110-123|afterBalance|별칭/.test(JSON.stringify(sent)), 'push raw bank_transactions: 서버로 가는 글에 전체 계좌번호·잔액 없음(' + sent.length + ')');
        }
        const rb = sync.ranges(T('2026-12-09T00:05:00Z'), 14, 14), rb7 = sync.ranges(T('2026-12-09T00:05:00Z'), 14, 7);
        ok(eq(rb.bank, { from: '2026-11-26', to: '2026-12-09' }) && rb7.bank.from === '2026-12-03' && !('bank' in sync.ranges(T('2026-12-09T00:05:00Z'), 14, 0)), '자동 받기 기간: 통장 = bank_days(오늘 포함) · 0 이면 없음');
        const pb = sync.prompt('/x/.scratch-clobe-sync', rb), p0 = sync.prompt('/x/.scratch-clobe-sync', sync.ranges(T('2026-12-09T00:05:00Z'), 14, 0));
        ok(/get_labeled_transactions/.test(pb) && /nextCursor/.test(pb) && /계좌 목록·잔액은 읽지 않습니다/.test(pb) && !/get_labeled_transactions/.test(p0) && /계좌·통장·잔액은 읽지 않습니다/.test(p0), '자동 받기 지시문: 통장 켜면 거래 조회(커서)만 · 끄면 종전 글');
        const AONB = { enabled: true, sync: { enabled: true, cash: false } };   /* 통장만 켠 설정 */
        let SB = mkSync({ cfg: AONB, files: now => Object.assign({}, rawSet('get_card_approvals', sync.ranges(now, 14).card, [[{ approvalId: 1 }]]), rawSet('get_tax_invoices', sync.ranges(now, 14).tax, [[{ id: 'A'.repeat(24) }]]), { ['raw-' + TB + '-1-1.json']: bf(null, [row(1), row(2)], 3, 'c1'), ['raw-' + TB + '-2-1.json']: bf('c1', [row(3)], 3, null) }) }); await sync.maybe(SB.d);
        ok(SB.sends.length === 3 && SB.sends[2].kind === 'bank_transactions' && SB.sends[2].items.length === 3 && SB.sends[2].items[0].accountLast4 === '6789' && !/110-123|afterBalance/.test(JSON.stringify(SB.sends)) && SB.sets[0].status === 'ok' && SB.sets[0].counts.bank && /통장/.test(SB.logs.join(' ')), '자동 받기: 통장 켜면 서버로 3번(카드·계산서·통장) · 줄인 줄 · 상태 ok(' + SB.sends.length + ' · ' + (SB.sets[0] && SB.sets[0].status) + ')');
        SB = mkSync({ cfg: AONB, files: now => Object.assign({}, rawSet('get_card_approvals', sync.ranges(now, 14).card, [[{ approvalId: 1 }]]), rawSet('get_tax_invoices', sync.ranges(now, 14).tax, [[{ id: 'A'.repeat(24) }]]), { ['raw-' + TB + '-1-1.json']: bf(null, [row(1), row(2)], 3, 'c1') }) }); await sync.maybe(SB.d);
        ok(SB.sends.length === 0 && SB.sets[0].status === 'fail', '자동 받기: 통장 대조가 틀리면 카드·계산서도 안 넣음(서버 호출 0)');
    }
    {   // #1404-D 매입 현금영수증 받기 — 쪽 번호 대조 · type PURCHASE 만 · 자동 받기 4번째 종류
        const raw = require('./desk/clobe-raw.js'), push = require('./desk/clobe-push.js');
        const RC = { from: '2026-11-01', to: '2026-12-09' }, TC = 'get_cash_receipts';
        const cf = (page, items, tot, next, extra) => JSON.stringify({ tool_name: 'mcp__clobe__' + TC, tool_input: { input: Object.assign({ companyId: 'c', startDate: RC.from, endDate: RC.to, page, size: 100 }, extra || {}) }, tool_response: JSON.stringify({ content: items, totalElements: tot, page, size: 100, hasNext: !!next, totalAmountSum: 1, supplyAmountSum: 1, vatAmountSum: 0 }) });
        const FS = files => ({ readdirSync: () => Object.keys(files), readFileSync: (p) => files[path.basename(p)] });
        const cr = (i, t) => ({ id: 'A' + i + '@1', type: t || 'PURCHASE', usedDateTime: '2026-11-0' + (i % 9 + 1) + 'T10:00:00', counterpartName: '상호', counterpartRegNo: '1234567890', totalAmount: 1100, supplyAmount: 1000, vatAmount: 100, tipAmount: 0, transactionType: '승인거래', memo: 'm', businessType: '업태', businessItem: null });
        let c = raw.collect('/d', 'cash_receipts', RC, FS({ ['raw-' + TC + '-1-1.json']: cf(0, [cr(1), cr(2)], 3, true, { type: 'PURCHASE' }), ['raw-' + TC + '-2-1.json']: cf(1, [cr(3)], 3, false, { type: 'PURCHASE' }) }));
        ok(c.ok && c.items.length === 3 && c.pages === 2, '현금영수증: 쪽 번호 대조 통과(type PURCHASE)');
        c = raw.collect('/d', 'cash_receipts', RC, FS({ ['raw-' + TC + '-1-1.json']: cf(0, [cr(1)], 1, false) }));
        ok(c.ok, '현금영수증: type 인자 없음(기본 PURCHASE) = 통과');
        c = raw.collect('/d', 'cash_receipts', RC, FS({ ['raw-' + TC + '-1-1.json']: cf(0, [cr(1, 'SALES')], 1, false, { type: 'SALES' }) }));
        ok(!c.ok && /type/.test(c.why), '현금영수증: type SALES 조회 = 실패(매출은 안 받음)');
        c = raw.collect('/d', 'cash_receipts', RC, FS({ ['raw-' + TC + '-1-1.json']: cf(0, [cr(1), cr(2, 'SALES')], 2, false) }));
        ok(!c.ok && /다른 종류 줄/.test(c.why), '현금영수증: 응답 줄에 매출이 섞임 = 실패');
        for (const [ex, nm] of [[{ searchParam: 'x' }, '낱말'], [{ taxClientId: 3 }, '수임처'], [{ cursor: 'z' }, '모르는 칸']]) {
            c = raw.collect('/d', 'cash_receipts', RC, FS({ ['raw-' + TC + '-1-1.json']: cf(0, [cr(1)], 1, false, ex) }));
            ok(!c.ok && /거름 칸|모르는 칸/.test(c.why), '현금영수증: 거름 인자(' + nm + ') = 실패');
        }
        c = raw.collect('/d', 'cash_receipts', RC, FS({ ['raw-' + TC + '-1-1.json']: cf(0, [cr(1), cr(2)], 3, true) }));
        ok(!c.ok && /쪽 빈틈/.test(c.why), '현금영수증: 다음 쪽 안 읽음 = 실패');
        c = raw.collect('/d', 'cash_receipts', RC, FS({ ['raw-' + TC + '-1-1.json']: cf(0, [cr(1), cr(1)], 2, false) }));
        ok(!c.ok && /겹침/.test(c.why), '현금영수증: 같은 id 겹침 = 실패');
        const sl = raw.slim('cash_receipts', [cr(1)]);
        ok(Object.keys(sl[0]).length === 11 && !('memo' in sl[0]) && !('businessItem' in sl[0]) && sl[0].id === 'A1@1' && sl[0].counterpartRegNo === '1234567890', '현금영수증 줄 줄이기: 11칸만(memo·businessItem 뺌)');
        ok(raw.MATCHER.includes('get_cash_receipts'), '원문 훅이 현금영수증 조회도 잡음');
        {   const hd = path.join(TMP, 'rawcash'); fs.mkdirSync(hd, { recursive: true }); fs.writeFileSync(path.join(hd, 'raw-' + TC + '-1-1.json'), cf(0, [cr(1), cr(2)], 2, false, { type: 'PURCHASE' }));
            const sent = []; const of0 = global.fetch; global.fetch = async (u, o4) => { sent.push(JSON.parse(o4.body)); return { ok: true, status: 200, json: async () => ({ ok: true, received: 2, inserted: 2, updated: 0, skipped: 0, errors: [] }) }; };
            const e0 = process.env.CLOBE_DESK_TOKEN; process.env.CLOBE_DESK_TOKEN = 'tok';
            const pr = await push.main(['raw', hd, '9', 'cash_receipts', RC.from, RC.to, '--dry']); global.fetch = of0; if (e0 === undefined) delete process.env.CLOBE_DESK_TOKEN; else process.env.CLOBE_DESK_TOKEN = e0;
            ok(pr.ok && sent.length === 1 && sent[0].kind === 'cash_receipts' && sent[0].items.length === 2 && sent[0].dry === true && !('memo' in sent[0].items[0]), 'push raw cash_receipts: 서버로 줄인 줄 2개');
        }
        const rc = sync.ranges(T('2026-12-09T00:05:00Z'), 14, 0, true);
        ok(eq(rc.cash, { from: '2026-11-01', to: '2026-12-09' }) && eq(rc.cash, rc.tax) && !('cash' in sync.ranges(T('2026-12-09T00:05:00Z'), 14, 0, false)) && sync.auto({ enabled: true, sync: { enabled: true, cash: false } }).cash === false, '자동 받기 기간: 현금영수증 = 계산서와 같음(지난달 1일~오늘) · cash false 면 없음');
        const pc = sync.prompt('/x/.scratch-clobe-sync', rc), p0 = sync.prompt('/x/.scratch-clobe-sync', sync.ranges(T('2026-12-09T00:05:00Z'), 14, 0, false));
        ok(/get_cash_receipts/.test(pc) && /type PURCHASE/.test(pc) && /SALES 는 부르지 않습니다/.test(pc) && !/get_cash_receipts/.test(p0), '자동 받기 지시문: 현금영수증은 매입만');
        const AONC = { enabled: true, sync: { enabled: true, bank_days: 0 } };
        let SC = mkSync({ cfg: AONC, files: now => Object.assign({}, rawSet('get_card_approvals', sync.ranges(now, 14).card, [[{ approvalId: 1 }]]), rawSet('get_tax_invoices', sync.ranges(now, 14).tax, [[{ id: 'A'.repeat(24) }]]), { ['raw-' + TC + '-1-1.json']: cf(0, [cr(1), cr(2)], 2, false, { type: 'PURCHASE' }) }) }); await sync.maybe(SC.d);
        ok(SC.sends.length === 3 && SC.sends[2].kind === 'cash_receipts' && SC.sends[2].items.length === 2 && SC.sets[0].status === 'ok' && SC.sets[0].counts.cash && /현금영수증/.test(SC.logs.join(' ')), '자동 받기: 현금영수증 켜면 3번째로 넣음(' + SC.sends.length + ' · ' + (SC.sets[0] && SC.sets[0].status) + ')');
        SC = mkSync({ cfg: AONC, files: now => Object.assign({}, rawSet('get_card_approvals', sync.ranges(now, 14).card, [[{ approvalId: 1 }]]), rawSet('get_tax_invoices', sync.ranges(now, 14).tax, [[{ id: 'A'.repeat(24) }]]), { ['raw-' + TC + '-1-1.json']: cf(0, [cr(1, 'SALES')], 1, false, { type: 'SALES' }) }) }); await sync.maybe(SC.d);
        ok(SC.sends.length === 0 && SC.sets[0].status === 'fail', '자동 받기: 현금영수증 조회가 매출이면 그날 아무것도 안 넣음');
        SC = mkSync({ cfg: AONC, files: now => Object.assign({}, rawSet('get_card_approvals', sync.ranges(now, 14).card, [[{ approvalId: 1 }]]), rawSet('get_tax_invoices', sync.ranges(now, 14).tax, [[{ id: 'A'.repeat(24) }]]), { ['raw-' + TC + '-1-1.json']: cf(0, [], 0, false, { type: 'PURCHASE' }) }) }); await sync.maybe(SC.d);
        ok(SC.sends.length === 2 && SC.sets[0].status === 'ok' && SC.sets[0].counts.cash.received === 0, '자동 받기: 현금영수증 0건 = 서버 호출 없이 0 · 나머지는 넣음');
    }
    {   // #1401-D6 세션 폴더 지우기 · 상한 env · 종료 코드
        const hm = path.join(TMP, 'home6'), sid = '11111111-2222-3333-4444-555555555555', pj = path.join(hm, '.claude', 'projects', 'p1');
        fs.mkdirSync(path.join(pj, sid, 'tool-results'), { recursive: true }); fs.writeFileSync(path.join(pj, sid, 'tool-results', 'mcp-clobe-x.txt'), 'x'); fs.writeFileSync(path.join(pj, sid + '.jsonl'), 'x'); fs.writeFileSync(path.join(pj, 'other.jsonl'), 'x'); fs.mkdirSync(path.join(pj, 'memory'));
        ok(sync.wipeSession('../..', hm) === 0 && sync.wipeSession('', hm) === 0 && sync.wipeSession('sync', hm) === 0 && fs.existsSync(path.join(pj, sid)), '세션 지우기: 번호 꼴이 아니면 아무것도 안 지움');
        ok(sync.wipeSession(sid, hm) === 2 && !fs.existsSync(path.join(pj, sid)) && !fs.existsSync(path.join(pj, sid + '.jsonl')) && fs.existsSync(path.join(pj, 'other.jsonl')) && fs.existsSync(path.join(pj, 'memory')), '세션 지우기: 그 세션 폴더·파일만(다른 세션·메모리 무접촉)');
        ok(sync.wipeSession(sid, path.join(TMP, 'nohome')) === 0, '세션 지우기: 폴더가 없어도 조용히 0');
        ok(src.split('env.MAX_MCP_OUTPUT_TOKENS = clobe.MCP_OUT').length === 3 && clobe.MCP_OUT === '60000' && /'--session-id', sid/.test(src) && src.includes('clobeSync.wipeSession(sid)'), 'launcher: 받기 실행 두 길에 출력 상한 env · 자동 받기는 세션 번호 지정 뒤 지움');
        ok(/size 20/.test(pr), '실행 글: 계산서는 size 20');
        const ps = fs.readFileSync(path.join(__dirname, 'desk', 'clobe-push.js'), 'utf8'); ok(!ps.includes('process.exit(') && ps.includes('process.exitCode = r.ok ? 0 : 1'), 'push: process.exit 대신 exitCode(윈도우 Assertion·exit 127 없앰)');
        const e1 = cp.spawnSync(process.execPath, [path.join(__dirname, 'desk', 'clobe-push.js'), 'check', path.join(TMP, 'none.json')], { encoding: 'utf8' }), e0 = cp.spawnSync(process.execPath, [path.join(__dirname, 'desk', 'clobe-push.js'), 'check', okFile6()], { encoding: 'utf8' });
        ok(e1.status === 1 && e0.status === 0 && JSON.parse(e0.stdout).ok === true, 'push: 종료 코드 뜻 그대로(성공 0 · 실패 1) · 결과 JSON 그대로');
    }
    // push 덧칸 · launcher 연결
    calls.length = 0; r = await push.send(card(3), 9, {}, { fetch: fx(() => Object.assign(okResp(), { cancel_excel: [7] })), token: 'x', env: {} });
    ok(r.ok && eq(r.result[0].cancel_excel, [7]), 'push: cancel_excel 이 오면 id 만 실음');
    calls.length = 0; r = await push.send(card(3), 9, {}, { fetch: fx(okResp), token: 'x', env: {} });
    ok(r.ok && !('cancel_excel' in r.result[0]), 'push: 안 오면 종전 꼴 그대로');
    ok(/clobeSyncMaybe\(\);/.test(src) && src.split('clobeSyncMaybe()').length === 3 && /delete env\.ANTHROPIC_API_KEY;   \/\/ 대표 요금제/.test(src), 'launcher: 느린 틱에서 한 줄로 부름 · 자동 받기 실행은 콘솔 키 없이(대표 요금제)');
    ok(!/pending_orders/.test(fs.readFileSync(path.join(__dirname, 'desk', 'clobe-sync.js'), 'utf8').replace(/^\/\/.*$/gm, '')), '자동 받기는 화면 지시 줄(pending_orders)을 만들지 않음');

    }
    try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (_) { /* 무시 */ }
    console.log(`\n결과 ${pass}/${pass + fail}`);
    process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
