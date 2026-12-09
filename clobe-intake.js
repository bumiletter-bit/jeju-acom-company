// #1401-S 클로브AI(은행·카드·홈택스 모음) 자료 받기 — 서버 쪽(대표 12/9 「가나다라 다 해줘」)
//   클로브는 Claude 에 MCP 로만 붙음 → 서버가 직접 못 부름 → 창구(scripts/desk/clobe-push.js · 워커1)가 읽어 이 길로 넣어 줌. 이 모듈은 클로브를 부르지 않는다.
//   길 = POST /api/clobe/ingest · 헤더 X-Desk-Token(설정 agent_office_config 'clobe_desk' {enabled:true, token_sha256:"<sha256 hex>"} · 원문 토큰은 어디에도 저장 안 함) · X-Desk-By(선택)
//     본문 { kind: 'card_approvals' | 'tax_invoices', items: [클로브 줄 원문 · 최대 200], dry?: true, fetched_at?, range? }
//     응답 { ok, kind, dry, received, inserted, updated, skipped, errors:[{i, why}], cancel_with_report?:[card_transactions id] }
//   카드 겹침(card_transactions) = ① clobe_approval_id → ② approval_no + 사용일 + card_last4(클로브 id 없는 줄) → ③ 옛 엑셀 줄(승인번호·클로브 id 없음) = 날짜 + 원 승인액 + 가맹점 글 포함(어느 쪽이든)
//     #1401-S5 ③ 을 넓힘 = planExcel(③a 종전 · ③b 정규화 · ③c 날짜+금액 유일 · ③d 해외 ±% · 양쪽 1:1 · 붙인 단계 match_how) · 못 붙은 새 줄이 엑셀과 겹칠 소지면 match_how clobe_new_dup(목록 체크 빠짐)
//     ③ 은 한 줄에 클로브 id 하나만(같은 날 같은 가게 같은 금액 2건이면 남는 쪽은 새 줄 · 총괄 덧붙임) · ③ 으로 붙인 엑셀 줄(source excel)의 금액은 몇 번째 받기든 손대지 않음(취소도 cancel_type 표시 + 응답 cancel_excel · 전액 취소 줄은 목록·결의서에서 빠짐)
//     전액 취소 = 같은 줄 amount 0 + cancel_type · 처음 보는 취소 줄은 넣지 않음(skipped) · 결의서가 붙은 줄이 취소되면 cancel_with_report 로 알림(결의서는 안 건드림)
//   계산서(tax_invoices) = 승인번호(id) 열쇠 · 이미 있으면 빈칸만 채움(사람이 누른 status·memo·메일·PDF 무접촉) · 없으면 tax_scope 'shown'(기본) = 설정 tax_invoice.suppliers 사업자번호 공급자만 새로
//     'purchase' = 매입 전부(그 밖 공급자는 supplier 'other' = 발행현황 3곳 화면엔 안 보임 · #1402 매입현황엔 보임) · #1402 'all' = 매출도(direction 'sales' · 늘 supplier 'other') · 그 밖 값 = 매출 건너뜀
//     #1402 새 칸 = direction·taxation·party_name/bizno(상대)·item_summary·bank_n/bank_last(통장 짝 건수·날짜만 · 받을 때마다 클로브 값으로) · 메일 수집 길(tax-invoices.js upsertRow)은 무접촉
//   화면 = GET /api/clobe/card-unbilled(결의서 없는 카드 사용 · 권한 = 카드 목록과 같은 adminOrAccountant) · 결의서 만들기 = 기존 /api/expense-reports/bulk(card_tx_id 가 든 줄만 이 모듈 cardTxToExpense 로)
//   🔴 개인정보(카드번호·가맹점·금액)는 console·audit 에 안 찍음(audit = 건수만)
'use strict';
const crypto = require('crypto');

const KEY = 'clobe_desk', MAX_ITEMS = 200;
const YMD = /^(\d{4})-(\d{2})-(\d{2})/;
const isDay = d => { const m = YMD.exec(d || ''); if (!m) return false; const s = m[0]; return new Date(s + 'T00:00:00Z').toISOString().slice(0, 10) === s; };
const digits = s => String(s == null ? '' : s).replace(/\D/g, '');
const txt = (s, max) => String(s == null ? '' : s).replace(/[\r\n\t]+/g, ' ').replace(/\0/g, '').trim().slice(0, max);
const intOf = v => { if (v == null || v === '') return null; const n = Number(String(v).replace(/,/g, '')); return Number.isFinite(n) && Number.isInteger(n) ? n : null; };
const pick = (o, keys) => { for (const k of keys) { const v = k.split('.').reduce((a, p) => (a && typeof a === 'object' ? a[p] : undefined), o); if (v != null && v !== '') return v; } return null; };
const fmtBiz = d => d.length === 10 ? `${d.slice(0, 3)}-${d.slice(3, 5)}-${d.slice(5)}` : d;
const TS_RE = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2})?/;   // #1403 통장 거래 시각
const APPROVAL_RE =/\b(\d{8}-?[0-9A-Za-z]{8}-?[0-9A-Za-z]{8})\b/;   // 국세청 승인번호 24자(하이픈 둘) · note 의 「당초 승인번호(…)」

// 점검 B = 승인번호는 우리 표 꼴(하이픈 없는 24자 · 영문 소문자 · 메일 길 invoice-month.js 와 같음)로 맞춘 뒤 비교·저장 · 24자가 아니면 null
const normAp = s => { const v = String(s == null ? '' : s).replace(/[^0-9A-Za-z]/g, '').toLowerCase(); return v.length === 24 ? v : null; };

// #1403 클로브 통장 거래 줄(get_labeled_transactions content) → 우리 꼴 · 잔액·계좌번호 전체·별칭은 안 읽음(끝 4자리만)
function normBank(it) {
    if (!it || typeof it !== 'object') return { why: '줄 꼴 아님' };
    const tid = digits(it.transactionId);
    if (!tid || tid.length > 18) return { why: 'transactionId 없음' };
    const at = String(it.transactionAt || '');
    if (!isDay(at)) return { why: 'transactionAt 날짜 아님' };
    const inA = it.inAmount == null || it.inAmount === '' ? 0 : intOf(it.inAmount), outA = it.outAmount == null || it.outAmount === '' ? 0 : intOf(it.outAmount);
    if (inA == null || outA == null || inA < 0 || outA < 0) return { why: '금액 숫자 아님' };
    if (inA === 0 && outA === 0) return { why: '금액 0', skip: true };   // 점검 C = 둘 다 0 = 건너뜀(오류 아님)
    if (inA > 0 && outA > 0) return { why: 'inAmount·outAmount 중 하나만' };
    const l4 = digits(it.accountLast4 != null ? it.accountLast4 : it.accountNumber).slice(-4);
    const ts = TS_RE.exec(at);
    return { tid, day: at.slice(0, 10), at: ts ? ts[0].replace(' ', 'T') : null, dir: inA > 0 ? 'in' : 'out', amount: inA > 0 ? inA : outA, last4: l4.length === 4 ? l4 : null,
        bank: txt(it.bankName, 40) || null, type: txt(it.transactionType, 40) || null, desc: txt(it.transactionDescription, 200) || null, cp: txt(it.transactionName, 200) || null, cat: txt(it.category, 40) || null };
}

// ── #1404 클로브 현금영수증(get_cash_receipts) 줄 → 우리 꼴 · 매입(PURCHASE)만 · 매출은 건너뜀(손님 주문별 자동 발행 = 줄로 안 받음) ──
//   열쇠 = id 글 · 취소거래 = 금액을 음수로(합계에서 빠짐) · tipAmount 는 합계에 그대로(클로브 totalAmount 값)
function normCash(it) {
    if (!it || typeof it !== 'object') return { why: '줄 꼴 아님' };
    const type = txt(it.type, 20).toUpperCase();
    if (type !== 'PURCHASE') return { why: type === 'SALES' ? 'sales' : 'type 모름', skip: true };
    const id = txt(it.id, 40);
    if (!id || !/^[0-9A-Za-z@_\-]+$/.test(id)) return { why: 'id 없음' };
    const at = String(it.usedDateTime || '');
    if (!isDay(at)) return { why: 'usedDateTime 날짜 아님' };
    const total = intOf(it.totalAmount);
    if (total == null) return { why: 'totalAmount 숫자 아님' };
    const cancel = /취소/.test(String(it.transactionType || ''));
    const neg = v => v == null ? null : (cancel ? -Math.abs(v) : v);
    const reg = digits(it.counterpartRegNo);
    return { id, day: at.slice(0, 10), cancel, total: neg(total), supply: neg(intOf(it.supplyAmount)), vat: neg(intOf(it.vatAmount)), tip: intOf(it.tipAmount) || 0,
        name: txt(it.counterpartName, 200) || null, biz: reg.length === 10 ? fmtBiz(reg) : null, btype: txt(it.businessType, 200) || null };
}

// 클로브 카드 승인 줄 → 우리 꼴 · 잘못이면 { why }
function normCard(it) {
    if (!it || typeof it !== 'object') return { why: '줄 꼴 아님' };
    const cid = digits(it.approvalId);
    if (!cid || cid.length > 18) return { why: 'approvalId 없음' };
    const used = String(it.usedAt || '');
    if (!isDay(used)) return { why: 'usedAt 날짜 아님' };
    const day = used.slice(0, 10);
    const merchant = txt(it.memberStoreName, 200);
    if (!merchant) return { why: '가맹점 없음' };
    const orig = intOf(it.usedAmountKrw), remain0 = intOf(it.remainingUsedAmountKrw);
    if (orig == null) return { why: 'usedAmountKrw 숫자 아님' };
    const cancel = txt(it.cancelType || 'NONE', 30).toUpperCase() || 'NONE';
    let amount = remain0 == null ? orig : remain0;
    if (cancel === 'FULL_CANCEL') amount = 0;
    const last4 = digits(it.cardNo).slice(-4);
    const ts = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2})?/.exec(used);
    return { cid, day, merchant, orig, amount, cancel, last4: last4.length === 4 ? last4 : null, kind: kindOf(it.card_kind || it.cardKind), foreign: String(it.homeForeignType || '').toUpperCase() === 'FOREIGN',
        approval_no: txt(it.approvalNo, 30) || null, used_at: ts ? ts[0].replace(' ', 'T') : null };
}
// 카드 종류(대표 12/9 「신용·체크 구별 보기 편하게」) = 줄의 card_kind → 없으면 설정 clobe_desk.cards {끝4자리:{kind,label}} → 모르면 종류 없이 「카드 8236」
const kindOf = v => { const s = String(v == null ? '' : v).trim().toLowerCase(); return /^(credit|신용)/.test(s) ? 'credit' : /^(check|debit|체크)/.test(s) ? 'check' : null; };
const KIND_KO = { credit: '신용', check: '체크' };
function cardLabel(last4, kind, cfg) {
    const c = (cfg && cfg.cards && last4 && cfg.cards[last4]) || {};
    const lab = txt(c.label, 30);
    if (lab) return lab;
    const k = kind || kindOf(c.kind);
    return last4 ? `${k ? KIND_KO[k] : '카드'} ${last4}` : '';
}
// #1401-S5 가맹점 글 비교용(공백·기호·(주) 뗌 · 소문자) · 빈 글이면 '' = 짝 안 됨
const normM = s => String(s == null ? '' : s).toLowerCase().replace(/\(주\)|㈜|주식회사|\(유\)|유한회사/g, '').replace(/[^0-9a-z가-힣]/g, '');
const sameM = (a, b) => { a = normM(a); b = normM(b); return !!a && !!b && (a === b || a.includes(b) || b.includes(a)); };
const dayDiff = (a, b) => Math.round((Date.parse(a + 'T00:00:00Z') - Date.parse(b + 'T00:00:00Z')) / 864e5);
const cardKindFinal = (last4, kind, cfg) => kind || kindOf((cfg && cfg.cards && last4 && cfg.cards[last4] || {}).kind) || null;

// 클로브 계산서 줄 → 우리 꼴(칸 이름은 견본 대기 = 흔한 이름 여럿을 받음)
function normInvoice(it) {
    if (!it || typeof it !== 'object') return { why: '줄 꼴 아님' };
    const ap = normAp(pick(it, ['id', 'approvalNo', 'ntsApprovalNo']));
    if (!ap) return { why: '승인번호(id) 없음' };
    const type = txt(it.type, 20).toUpperCase();
    if (type && type !== 'PURCHASE' && type !== 'SALES') return { why: 'type 모름', skip: true };
    const sales = type === 'SALES';   // #1402 매출도 읽음 · 넣을지는 invoiceOne 이 tax_scope 로(종전 'shown'·'purchase' = 매출 건너뜀)
    const day = String(pick(it, ['reportingDate', 'writeDate', 'issueDate']) || '');
    const bizD = digits(pick(it, ['supplierRegNumber', 'supplierCorpNum', 'supplierRegNo']));   // 견본 sample-taxinvoice.json = supplierRegNumber(하이픈 없음)
    const name = txt(pick(it, ['supplierCompanyName', 'supplierCorpName']), 200) || null;   // 🔴 supplierName 은 대표자 이름(상호 아님)
    const tt = txt(it.taxationType, 20).toUpperCase(), ik = txt(it.invoiceKind, 40);
    const kind = /수정/.test(ik) || txt(it.modificationReason, 10) ? 'modify' : tt === 'TAX_FREE' ? 'free' : tt === 'NORMAL' ? 'tax' : null;
    const om = APPROVAL_RE.exec(String(it.note || '')), o2 = om ? normAp(om[1]) : null, orig = o2 && o2 !== ap ? o2 : null;
    const supply = intOf(it.supplyValue), vat = intOf(it.taxAmount), total = intOf(it.totalAmount);
    // #1402 상대(매입 = 공급자 · 매출 = 공급받는자 contractor*) · 과세 유형 · 품목 요약 · 통장 짝 = 건수·마지막 날짜만(금액·적요 안 담음 · 칸이 없으면 null = 안 바꿈)
    const pD = sales ? digits(pick(it, ['contractorRegNumber', 'contractorCorpNum', 'buyerRegNumber'])) : bizD;
    const pName = sales ? (txt(pick(it, ['contractorCompanyName', 'contractorCorpName', 'buyerCompanyName']), 200) || null) : name;
    const firstItem = Array.isArray(it.items) && it.items[0] && typeof it.items[0] === 'object' ? it.items[0].name : null;
    const mt = Array.isArray(it.matchedTransactions) ? it.matchedTransactions : null;
    const mtDays = mt ? mt.map(x => String((x && x.transactionAt) || '').slice(0, 10)).filter(isDay).sort() : [];
    return { ap, day: isDay(day) ? day.slice(0, 10) : null, biz: bizD.length === 10 ? fmtBiz(bizD) : null, bizD, name, kind, orig,
        supply, vat: vat == null && tt === 'TAX_FREE' ? 0 : vat, total,
        dir: sales ? 'sales' : 'purchase', taxation: /^(NORMAL|TAX_FREE|TAX_ZERO|ZERO_RATE|ZERO)$/.test(tt) ? (tt.startsWith('ZERO') ? 'TAX_ZERO' : tt) : null,
        pName, pBiz: pD.length === 10 ? fmtBiz(pD) : null, items: txt(pick(it, ['itemSummary', 'repItems']) || firstItem, 200) || null,
        bankN: mt ? mt.length : null, bankLast: mtDays.length ? mtDays[mtDays.length - 1] : null };
}

module.exports = function mountClobe(app, deps) {
    const { pool, authMiddleware, adminOrAccountant, writeAudit } = deps;
    const CT = deps.cardTable || 'card_transactions', ER = deps.expenseTable || 'expense_reports', TI = deps.invoiceTable || 'tax_invoices', BT = deps.bankTable || 'bank_transactions';
    // 표 이름이 틀리면(CLOBE_*_TABLE 오타 등) 운영 표로 떨어지지 않고 이 모듈만 꺼짐 — 서버는 그대로 뜸(throw 하지 않음 · 재점검 덧) · 받기·목록 = 503 · 결의서 갈래 = 'fail'
    const bad = [CT, ER, TI, BT].find(t => !/^[a-z][a-z0-9_]{2,40}$/.test(String(t)));
    if (bad !== undefined) {
        console.error('[클로브] 표 이름이 맞지 않아 클로브 받기를 끕니다');
        const off = (_req, res) => res.status(503).json({ ok: false, error: 'CLOBE_OFF', message: '클로브 받기가 꺼져 있어요(서버 설정 확인)' });
        app.post('/api/clobe/ingest', off); app.get('/api/clobe/card-unbilled', off);
        return { disabled: true, ready: Promise.resolve(), cardTxToExpense: async () => 'fail', _key: KEY };
    }
    const cfgGet = deps.cfgGet || (async k => { const r = await pool.query(`SELECT value FROM agent_office_config WHERE key = $1`, [k]); return r.rows.length ? r.rows[0].value : null; });
    const ready = (async () => {
        for (const c of ['approval_no TEXT', 'card_last4 TEXT', 'used_at TIMESTAMP', 'cancel_type TEXT', 'orig_amount NUMERIC', 'source TEXT', 'clobe_approval_id BIGINT', 'card_kind TEXT', 'match_how TEXT'])
            await pool.query(`ALTER TABLE ${CT} ADD COLUMN IF NOT EXISTS ${c}`);
        await pool.query(`CREATE UNIQUE INDEX IF NOT EXISTS ${CT}_clobe_uq ON ${CT} (clobe_approval_id) WHERE clobe_approval_id IS NOT NULL`);
        await pool.query(`CREATE INDEX IF NOT EXISTS ${CT}_apno ON ${CT} (approval_no) WHERE approval_no IS NOT NULL`);
    })();
    ready.catch(e => console.error('[클로브] 칸 만들기 실패:', e.message));

    // ── 창구 문(토큰 sha256 대조 · 32자 이상) ──
    async function deskOk(req) {
        const got = String((req.headers && req.headers['x-desk-token']) || '');
        if (got.length < 32) return false;
        let c = null; try { c = await cfgGet(KEY); } catch (_) { return false; }
        if (!c || c.enabled !== true || typeof c.token_sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(c.token_sha256)) return false;
        const a = crypto.createHash('sha256').update(got).digest(), b = Buffer.from(c.token_sha256, 'hex');
        return crypto.timingSafeEqual(a, b);
    }
    const byOf = req => {   // 점검 ④ = 창구 push 는 X-Desk-Order(지시 번호)를 보냄 → 둘 다 받음
        let by = String(req.headers['x-desk-by'] || ''); try { by = decodeURIComponent(by); } catch (_) { }
        by = by.replace(/[\r\n\t]+/g, ' ').trim().slice(0, 40);
        const ord = String(req.headers['x-desk-order'] || '').replace(/[^0-9]/g, '').slice(0, 12);
        return [by, ord ? '지시 ' + ord : ''].filter(Boolean).join(' · ');
    };

    // ── #1401-S5 옛 엑셀 줄 짝 계획(한 번 받은 묶음 전체를 보고 정함 · 읽기만) ── 돌려줌 Map(묶음 안 순번 → { row, how }) + dupIdx(Set · 새 줄 중 「엑셀과 겹칠 수 있음」)
    //   대상 = ①(클로브 id)·②(승인번호+날짜+끝4) 로 이미 잡히는 줄 빼고 · 엑셀 후보 = 클로브 id·승인번호 없음 · 가맹점 글 있음 · 묶음 날짜 ±3일
    //   ③a = 종전 그대로(같은 날 · 원 승인액 같음 · 가맹점 글 포함 · 받은 순서대로 먼저 온 쪽 · 1:1)
    //   ③b 국내 · 같은 날 · 같은 금액 · 가맹점 정규화(공백·기호·(주) 뗌) 포함
    //   ③c 국내 · 같은 날 · 같은 금액 · 가맹점 글 무관 = 그날 그 금액 후보가 하나뿐일 때만
    //   ③d 해외(homeForeignType FOREIGN) · 엑셀 날짜 = 클로브 날짜 ~ +2일 · 가맹점 정규화 포함(양쪽 정규화 글 3자 이상일 때만) · 엑셀 금액이 클로브의 −3% ~ +5%(해외 수수료) · 후보 여럿 = 가장 가까운 날 → 가장 가까운 금액 · 동률이면 안 붙임
    //   ③b~d 는 양쪽 1:1(후보 둘 이상 = 안 붙임 · 그 엑셀 줄을 노리는 클로브 줄이 둘 이상 = 안 붙임) · 오매칭 > 미매칭 · 전액 취소 줄은 ③a·③b 만(같은 날 같은 금액)
    //   붙인 단계는 match_how(excel_a~d) 에 남김 · 엑셀 줄 금액은 무접촉(apply 의 excel 갈래)
    async function planExcel(ns) {
        const plan = new Map(), dupIdx = new Set();
        const live = ns.filter(x => x && !x.n.why);
        if (!live.length) return { plan, dupIdx };
        const known = new Set((await pool.query(`SELECT clobe_approval_id::text AS c FROM ${CT} WHERE clobe_approval_id = ANY($1::bigint[])`, [live.map(x => x.n.cid)])).rows.map(r => r.c));
        const apRows = (await pool.query(`SELECT approval_no, to_char(transaction_date, 'YYYY-MM-DD') AS d, card_last4 FROM ${CT} WHERE clobe_approval_id IS NULL AND approval_no = ANY($1::text[])`,
            [live.map(x => x.n.approval_no).filter(Boolean)])).rows;
        const apKey = new Set(apRows.map(r => `${r.approval_no}|${r.d}|${r.card_last4}`));
        const todo = live.filter(x => !known.has(String(x.n.cid)) && !(x.n.approval_no && x.n.last4 && apKey.has(`${x.n.approval_no}|${x.n.day}|${x.n.last4}`)));
        if (!todo.length) return { plan, dupIdx };
        const days = todo.map(x => x.n.day).sort();
        const ex = (await pool.query(`SELECT * , to_char(transaction_date, 'YYYY-MM-DD') AS _d FROM ${CT} WHERE clobe_approval_id IS NULL AND approval_no IS NULL AND btrim(COALESCE(merchant_name, '')) <> ''
                AND transaction_date >= $1::date - 3 AND transaction_date <= $2::date + 3 ORDER BY id`, [days[0], days[days.length - 1]])).rows;
        const used = new Set();
        const take = (x, e, how) => { used.add(e.id); x.done = true; plan.set(x.i, { row: e, how }); };
        for (const x of todo) {   // ③a 종전 그대로
            const n = x.n, e = ex.find(e => !used.has(e.id) && e._d === n.day && Number(e.amount) === n.orig && (e.merchant_name === n.merchant || n.merchant.includes(e.merchant_name) || e.merchant_name.includes(n.merchant)));
            if (e) take(x, e, 'excel_a');
        }
        const step = (how, cands) => {
            const open = () => todo.filter(x => !x.done);
            const pick = new Map();
            for (const x of open()) { const cs = cands(x.n).filter(e => !used.has(e.id)); if (cs.length === 1) pick.set(x, cs[0]); }
            for (const [x, e] of pick) {
                const rivals = open().filter(y => y !== x && cands(y.n).some(z => z.id === e.id && !used.has(z.id)));
                if (!rivals.length && !used.has(e.id)) take(x, e, how);
            }
        };
        const notFull = n => n.cancel !== 'FULL_CANCEL';
        step('excel_b', n => n.foreign ? [] : ex.filter(e => e._d === n.day && Number(e.amount) === n.orig && sameM(e.merchant_name, n.merchant)));
        step('excel_c', n => (n.foreign || !notFull(n)) ? [] : ex.filter(e => e._d === n.day && Number(e.amount) === n.orig));
        step('excel_d', n => {
            if (!n.foreign || !notFull(n) || !(n.orig > 0)) return [];
            const cs = ex.filter(e => { const d = dayDiff(e._d, n.day), r = (Number(e.amount) - n.orig) / n.orig; return !used.has(e.id) && d >= 0 && d <= 2 && normM(n.merchant).length >= 3 && normM(e.merchant_name).length >= 3 && sameM(e.merchant_name, n.merchant) && r >= -0.03 && r <= 0.05; });   // 점검 S5 ② = 정규화 글 3자 이상만
            if (cs.length <= 1) return cs;
            const md = Math.min(...cs.map(e => dayDiff(e._d, n.day))), c2 = cs.filter(e => dayDiff(e._d, n.day) === md);
            if (c2.length <= 1) return c2;
            const mb = Math.min(...c2.map(e => Math.abs(Number(e.amount) - n.orig)));
            return c2.filter(e => Math.abs(Number(e.amount) - n.orig) === mb);
        });
        // 못 붙은 새 줄 = ±3일 안에 짝 안 된 엑셀 줄이 같은 가맹점(정규화)이거나 금액 ±5% 면 「엑셀과 겹칠 수 있음」
        const left = ex.filter(e => !used.has(e.id));
        for (const x of todo) if (!x.done && notFull(x.n) && left.some(e => Math.abs(dayDiff(e._d, x.n.day)) <= 3 && (sameM(e.merchant_name, x.n.merchant) || (x.n.orig > 0 && Math.abs(Number(e.amount) - x.n.orig) / x.n.orig <= 0.05)))) dupIdx.add(x.i);
        return { plan, dupIdx };
    }

    // ── 카드 줄 하나 넣기 ── 돌려줌 'inserted' | 'updated' | 'skipped' (+ cancelReport id) · pl = planExcel 결과 중 이 줄 몫({ row, how } | { dup:true } | null)
    async function cardOne(n, cfg, dry, pl) {
        const ck = cardKindFinal(n.last4, n.kind, cfg), lab = cardLabel(n.last4, ck, cfg);
        const cardName = `${txt(cfg.card_name, 80) || '제주은행 법인카드'}${lab ? ' ' + lab : ''}`.slice(0, 100);
        const q = (s, p) => pool.query(s, p);
        const apply = async (row, how0, mh) => {   // 이미 있는 줄 갱신(①·②·③) · mh = 붙인 단계(excel_a~d · ①② 는 null = 그대로)
            // 점검 C = 옛 엑셀 줄(source excel)은 몇 번째 받기든 금액 무접촉(전액·부분 취소도 금액 그대로 · cancel_type 표시 + 응답 cancel_excel 로 알림)
            const how = row.source === 'excel' ? 'excel' : how0;
            const want = { amount: how === 'excel' ? Number(row.amount) : n.amount };
            const cancelNew = (row.cancel_type || 'NONE') !== n.cancel;
            const changed = row.clobe_approval_id == null || Number(row.amount) !== want.amount || cancelNew
                || (row.approval_no == null && n.approval_no) || (row.card_last4 == null && n.last4) || (row.used_at == null && n.used_at)
                || (row.orig_amount == null && n.orig != null) || (row.card_kind == null && ck);   // 점검 ② = 채울 값이 있을 때만 바뀜으로 셈
            if (!changed) return { r: 'skipped' };
            const reduced = how === 'excel' ? (cancelNew && n.amount < n.orig) : n.amount < Number(row.amount);   // 점검 ④ = 전액·부분 취소 둘 다
            const cancelReport = reduced && row.expense_report_id != null ? row.id : null;
            const cancelExcel = how === 'excel' && cancelNew && n.amount < n.orig ? row.id : null;
            const up = dry ? null : await q(`UPDATE ${CT} SET clobe_approval_id = $2, amount = $3, cancel_type = $4, orig_amount = $5,
                    approval_no = COALESCE(approval_no, $6), card_last4 = COALESCE(card_last4, $7), used_at = COALESCE(used_at, $8::timestamp),
                    source = COALESCE(source, $9), card_kind = COALESCE($10, card_kind), match_how = COALESCE(match_how, $11) WHERE id = $1${mh ? ' AND clobe_approval_id IS NULL' : ''}`,
                [row.id, n.cid, want.amount, n.cancel, n.orig, n.approval_no, n.last4, n.used_at, how === 'excel' ? 'excel' : 'clobe', ck, mh || null]);
            if (mh && up && up.rowCount === 0) return null;   // 점검 S5 ① = 엑셀 붙임은 그 사이 다른 받기가 먼저 붙였으면 0줄 → 안 붙이고 새 줄 갈래로(클로브 id 덮임 막이)
            return { r: 'updated', cancelReport, cancelExcel };
        };
        let row = (await q(`SELECT * FROM ${CT} WHERE clobe_approval_id = $1`, [n.cid])).rows[0];
        if (row) return apply(row, 'clobe');
        if (n.approval_no && n.last4) {
            row = (await q(`SELECT * FROM ${CT} WHERE clobe_approval_id IS NULL AND approval_no = $1 AND transaction_date = $2::date AND card_last4 = $3 ORDER BY id LIMIT 1`,
                [n.approval_no, n.day, n.last4])).rows[0];
            if (row) return apply(row, 'clobe');
        }
        let lost = false;
        if (pl && pl.row) {   // ③ = planExcel 이 정한 옛 엑셀 줄(점검 ⑥ 빈 가맹점 제외 · 1:1) · 계획 뒤 다른 받기가 먼저 붙였으면 다시 읽어 확인
            row = (await q(`SELECT * FROM ${CT} WHERE id = $1 AND clobe_approval_id IS NULL`, [pl.row.id])).rows[0];
            const ar = row ? await apply(row, 'excel', pl.how) : null;
            if (ar) return ar;
            lost = true;   // 짝이던 엑셀 줄을 다른 받기가 가져감 = 새 줄은 「엑셀과 겹칠 수 있음」으로
        }
        if (n.amount === 0) return { r: 'skipped', why: '처음 보는 취소 줄' };
        const mh = (pl && pl.dup) || lost ? 'clobe_new_dup' : 'clobe_new';
        if (dry) return { r: 'inserted', dup: mh === 'clobe_new_dup' };
        const ins = await q(`INSERT INTO ${CT} (transaction_date, merchant_name, amount, category, memo, card_name, created_by,
                approval_no, card_last4, used_at, cancel_type, orig_amount, source, clobe_approval_id, card_kind, match_how)
            VALUES ($1::date, $2, $3, '기타', '', $4, NULL, $5, $6, $7::timestamp, $8, $9, 'clobe', $10, $11, $12)
            ON CONFLICT (clobe_approval_id) WHERE clobe_approval_id IS NOT NULL DO NOTHING RETURNING id`,
            [n.day, n.merchant, n.amount, cardName, n.approval_no, n.last4, n.used_at, n.cancel, n.orig, n.cid, ck, mh]);
        return { r: ins.rows.length ? 'inserted' : 'skipped', dup: ins.rows.length > 0 && mh === 'clobe_new_dup' };
    }

    // ── 계산서 줄 하나 ──
    // #1402 새 칸(tax-invoices.js ensureTable 과 같은 글 · 어느 쪽이 먼저 떠도 되게 여기서도 · 한 번만)
    let tiP = null;   // 성공하면 그 약속을 계속 씀 · 실패하면 비워 다음 받기에서 다시(한 번 실패로 굳지 않게 · 점검 ①)
    const tiReady = () => tiP || (tiP = (async () => { for (const c of ['direction TEXT', 'taxation TEXT', 'party_name TEXT', 'party_bizno TEXT', 'item_summary TEXT', 'bank_n INTEGER', 'bank_last DATE']) await pool.query(`ALTER TABLE ${TI} ADD COLUMN IF NOT EXISTS ${c}`); })()
        .catch(e => { tiP = null; console.error('[클로브] 계산서 칸 만들기 실패:', e.message); throw e; }));
    tiReady().catch(() => { });
    // #1403 통장 거래 넣기 ── 같은 거래 id = 바뀐 칸만 고침 · 표는 tax-invoices.js 와 같은 글(bankDDL)
    // 점검 B = 표 만들기가 실패하면(두 모듈 동시 CREATE 등) 다음 받기에서 다시
    let btP = null;
    const btReady = () => (btP = btP || (async () => { for (const s of require('./tax-invoices.js').bankDDL(BT)) await pool.query(s); })().catch(e => { btP = null; console.error('[클로브] 통장 표 만들기 실패:', e.message); throw e; }));
    btReady().catch(() => { });
    async function bankOne(n, dry) {
        await btReady();
        const want = { account_last4: n.last4, bank_name: n.bank, tx_at: n.at, tx_day: n.day, direction: n.dir, amount: n.amount, tx_type: n.type, description: n.desc, counterparty: n.cp, category: n.cat };
        const have = (await pool.query(`SELECT id, account_last4, bank_name, to_char(tx_at, 'YYYY-MM-DD"T"HH24:MI:SS') AS tx_at, to_char(tx_day, 'YYYY-MM-DD') AS tx_day, direction, amount, tx_type, description, counterparty, category
            FROM ${BT} WHERE clobe_tx_id = $1`, [n.tid])).rows[0];
        if (have) {
            const norm = (k, v) => v == null ? null : k === 'amount' ? Number(v) : k === 'tx_at' ? (String(v).length === 16 ? v + ':00' : String(v).slice(0, 19)) : String(v);
            const sets = [], vals = [have.id];
            for (const [k, v] of Object.entries(want)) {
                if (norm(k, have[k]) !== norm(k, v)) { vals.push(v); sets.push(`${k} = $${vals.length}${k === 'tx_at' ? '::timestamp' : k === 'tx_day' ? '::date' : ''}`); }
            }
            if (!sets.length) return { r: 'skipped' };
            if (!dry) await pool.query(`UPDATE ${BT} SET ${sets.join(', ')}, updated_at = NOW() WHERE id = $1`, vals);
            return { r: 'updated' };
        }
        if (dry) return { r: 'inserted' };
        const ins = await pool.query(`INSERT INTO ${BT} (clobe_tx_id, account_last4, bank_name, tx_at, tx_day, direction, amount, tx_type, description, counterparty, category)
            VALUES ($1, $2, $3, $4::timestamp, $5::date, $6, $7, $8, $9, $10, $11) ON CONFLICT (clobe_tx_id) DO NOTHING RETURNING id`,
            [n.tid, n.last4, n.bank, n.at, n.day, n.dir, n.amount, n.type, n.desc, n.cp, n.cat]);
        return { r: ins.rows.length ? 'inserted' : 'skipped' };
    }

    // ── #1404 현금영수증 넣기 ── tax_invoices 에 kind 'cash' · supplier 'other'(3공급자 계산·메일 길과 안 섞임) · direction purchase · approval_no·dedup_key = 'cr:'+id(계산서 24자 번호와 안 부딪힘)
    //   같은 id 다시 = 클로브 값 칸(날짜·금액·상대·업태)만 바뀐 것 고침 · 사람이 누른 status·memo 무접촉
    async function cashOne(n, dry) {
        await tiReady();
        const key = 'cr:' + n.id;
        const want = { issue_date: n.day, total_amount: n.total, supply_amount: n.supply, vat_amount: n.vat, supplier_name: n.name, supplier_bizno: n.biz, party_name: n.name, party_bizno: n.biz,
            item_summary: n.btype, read_note: (n.cancel ? '클로브 현금영수증 · 취소거래' : '클로브 현금영수증') + (n.tip ? ` · 봉사료 ${n.tip}` : '') };
        const have = (await pool.query(`SELECT id, to_char(issue_date, 'YYYY-MM-DD') AS issue_date, total_amount, supply_amount, vat_amount, supplier_name, supplier_bizno, party_name, party_bizno, item_summary, read_note
            FROM ${TI} WHERE dedup_key = $1`, [key])).rows[0];
        if (have) {
            const sets = [], vals = [have.id];
            for (const [k, v] of Object.entries(want)) {
                const a = have[k] == null ? null : String(have[k]), b = v == null ? null : String(v);
                if (a !== b) { vals.push(v); sets.push(`${k} = $${vals.length}${k === 'issue_date' ? '::date' : ''}`); }
            }
            if (!sets.length) return { r: 'skipped' };
            if (!dry) await pool.query(`UPDATE ${TI} SET ${sets.join(', ')}, updated_at = NOW() WHERE id = $1`, vals);
            return { r: 'updated' };
        }
        if (dry) return { r: 'inserted' };
        const ins = await pool.query(`INSERT INTO ${TI} (supplier, supplier_name, supplier_bizno, approval_no, kind, issue_date, supply_amount, vat_amount, total_amount,
                read_status, read_note, dedup_key, direction, party_name, party_bizno, item_summary)
            VALUES ('other', $1, $2, $3, 'cash', $4::date, $5, $6, $7, 'read', $8, $3, 'purchase', $1, $2, $9) ON CONFLICT DO NOTHING RETURNING id`,
            [n.name, n.biz, key, n.day, n.supply, n.vat, n.total, want.read_note, n.btype]);
        return { r: ins.rows.length ? 'inserted' : 'skipped' };
    }

    async function invoiceOne(n, scope, supMap, dry) {
        await tiReady();
        if (n.dir === 'sales' && scope !== 'all') return { r: 'skipped', why: 'sales' };   // 종전 = 매출 건너뜀(설정 tax_scope 'all' 일 때만 넣음)
        const have = (await pool.query(`SELECT id, supplier_name, supplier_bizno, kind, orig_approval_no, issue_date, supply_amount, vat_amount, total_amount,
                direction, taxation, party_name, party_bizno, item_summary, bank_n, to_char(bank_last, 'YYYY-MM-DD') AS bank_last FROM ${TI} WHERE approval_no = $1 OR lower(replace(approval_no, '-', '')) = $1 ORDER BY id LIMIT 1`, [n.ap])).rows[0];
        if (have) {
            const fill = { supplier_name: n.name, supplier_bizno: n.biz, kind: n.kind, orig_approval_no: n.orig, issue_date: n.day, supply_amount: n.supply, vat_amount: n.vat, total_amount: n.total,
                direction: n.dir, taxation: n.taxation, party_name: n.pName, party_bizno: n.pBiz, item_summary: n.items };
            const sets = [], vals = [have.id];
            for (const [k, v] of Object.entries(fill)) if ((have[k] == null || have[k] === '') && v != null && v !== '') { vals.push(v); sets.push(`${k} = $${vals.length}${k === 'issue_date' ? '::date' : ''}`); }
            if (n.bankN != null && (Number(have.bank_n) !== n.bankN || (have.bank_last || null) !== n.bankLast)) {   // 통장 짝은 클로브 값으로 따라감(빈칸만이 아님)
                vals.push(n.bankN); sets.push(`bank_n = $${vals.length}`); vals.push(n.bankLast); sets.push(`bank_last = $${vals.length}::date`);
            }
            if (!sets.length) return { r: 'skipped' };
            if (!dry) await pool.query(`UPDATE ${TI} SET ${sets.join(', ')}, updated_at = NOW() WHERE id = $1`, vals);
            return { r: 'updated' };
        }
        let sup = null;
        if (n.dir !== 'sales') for (const k of ['cj', 'sion', 'hyodon']) if (n.bizD && (supMap[k] || []).some(x => digits(x) === n.bizD)) { sup = k; break; }   // 매출 줄은 늘 'other'(3공급자 계산에 안 섞임)
        if (!sup && scope !== 'purchase' && scope !== 'all') return { r: 'skipped', why: '지금 모으는 공급자 아님' };
        if (!n.day || n.total == null) return { r: 'skipped', why: '작성일·합계 없음' };
        if (dry) return { r: 'inserted' };
        const ins = await pool.query(`INSERT INTO ${TI} (supplier, supplier_name, supplier_bizno, approval_no, kind, orig_approval_no, issue_date, supply_amount, vat_amount, total_amount,
                read_status, read_note, dedup_key, direction, taxation, party_name, party_bizno, item_summary, bank_n, bank_last)
            VALUES ($1, $2, $3, $4, $5, $6, $7::date, $8, $9, $10, 'read', '클로브에서 받음(#1401)', $11, $12, $13, $14, $15, $16, $17, $18::date)
            ON CONFLICT DO NOTHING RETURNING id`, [sup || 'other', n.name, n.biz, n.ap, n.kind, n.orig, n.day, n.supply, n.vat, n.total, 'a:' + n.ap,
                n.dir, n.taxation, n.pName, n.pBiz, n.items, n.bankN, n.bankLast]);
        return { r: ins.rows.length ? 'inserted' : 'skipped' };
    }

    app.post('/api/clobe/ingest', async (req, res) => {
        try {
            if (!(await deskOk(req))) return res.status(401).json({ ok: false, error: 'DESK_TOKEN', message: '클로브 창구 문이 꺼져 있거나 토큰이 틀렸어요(설정 clobe_desk)' });
            await ready;
            const b = req.body || {}, kind = String(b.kind || ''), dry = b.dry === true, items = b.items;
            if (kind !== 'card_approvals' && kind !== 'tax_invoices' && kind !== 'bank_transactions' && kind !== 'cash_receipts') return res.status(400).json({ ok: false, error: 'KIND', message: "kind 는 card_approvals · tax_invoices · bank_transactions · cash_receipts" });
            if (!Array.isArray(items)) return res.status(400).json({ ok: false, error: 'ITEMS', message: 'items 배열이 필요해요' });
            if (items.length > MAX_ITEMS) return res.status(400).json({ ok: false, error: 'TOO_MANY', message: `한 번에 ${MAX_ITEMS}줄까지` });
            const cfg = (await cfgGet(KEY)) || {};
            const out = { ok: true, kind, dry, received: items.length, inserted: 0, updated: 0, skipped: 0, errors: [] };
            let scope = 'shown', supMap = {};
            let cardPlan = null;
            if (kind === 'card_approvals') {
                out.cancel_with_report = []; out.cancel_excel = []; out.matched_by = {}; out.maybe_dup = 0;
                cardPlan = await planExcel(items.map((it, i) => ({ i, n: normCard(it) })));   // #1401-S5 묶음 전체로 옛 엑셀 짝을 먼저 정함(읽기만)
            }
            else if (kind === 'tax_invoices') { scope = cfg.tax_scope === 'all' ? 'all' : cfg.tax_scope === 'purchase' ? 'purchase' : 'shown'; /* #1402 'all' = 매입·매출 전부 */ supMap =(((await cfgGet('tax_invoice')) || {}).suppliers) || {}; out.scope = scope; }
            for (let i = 0; i < items.length; i++) {
                try {
                    const n = kind === 'card_approvals' ? normCard(items[i]) : kind === 'bank_transactions' ? normBank(items[i]) : kind === 'cash_receipts' ? normCash(items[i]) : normInvoice(items[i]);
                    if (n.why) { if (n.skip) out.skipped++; else out.errors.push({ i, why: n.why }); continue; }
                    const pl = cardPlan ? (cardPlan.plan.get(i) || (cardPlan.dupIdx.has(i) ? { dup: true } : null)) : null;
                    const r = kind === 'card_approvals' ? await cardOne(n, cfg, dry, pl) : kind === 'bank_transactions' ? await bankOne(n, dry) : kind === 'cash_receipts' ? await cashOne(n, dry) : await invoiceOne(n, scope, supMap, dry);
                    out[r.r]++;
                    if (cardPlan && r.r === 'updated' && pl && pl.how) out.matched_by[pl.how] = (out.matched_by[pl.how] || 0) + 1;
                    if (r.dup) out.maybe_dup++;
                    if (r.cancelReport) out.cancel_with_report.push(r.cancelReport);
                    if (r.cancelExcel) out.cancel_excel.push(r.cancelExcel);
                } catch (e) { out.errors.push({ i, why: '저장 오류' }); console.error('[클로브] 줄 저장 오류:', e.message); }
            }
            if (!dry && (out.inserted || out.updated)) {
                try { await writeAudit({ action: kind === 'card_approvals' ? 'clobe_card_ingest' : kind === 'bank_transactions' ? 'clobe_bank_ingest' : kind === 'cash_receipts' ? 'clobe_cash_ingest' : 'clobe_invoice_ingest', targetType: kind === 'card_approvals' ? CT : kind === 'bank_transactions' ? BT : TI, targetId: null,
                    changes: { received: out.received, inserted: out.inserted, updated: out.updated, skipped: out.skipped, errors: out.errors.length, range: b.range || null }, source: 'clobe',
                    actor: { id: null, name: '클코(창구)' + (byOf(req) ? ' · ' + byOf(req) : '') } }); } catch (_) { }
            }
            res.json(out);
        } catch (e) { console.error('[클로브] ingest 오류:', e.message); res.status(500).json({ ok: false, error: 'SERVER' }); }
    });

    // 결의서 없는 카드 사용(가져온 줄 중 결의서 안 붙음·미입력·금액 있음) — 보는 권한 = 카드 목록과 같음
    app.get('/api/clobe/card-unbilled', authMiddleware, adminOrAccountant, async (req, res) => {
        try {
            await ready;
            const from = isDay(req.query.from) ? req.query.from : null, to = isDay(req.query.to) ? req.query.to : null;
            const p = [], w = [`ct.expense_report_id IS NULL`, `COALESCE(ct.is_processed, false) = false`, `ct.amount > 0`, `COALESCE(ct.cancel_type, 'NONE') <> 'FULL_CANCEL'`];   // 재점검 = 전액 취소된 엑셀 줄(금액은 그대로)은 목록 밖
            if (from) { p.push(from); w.push(`ct.transaction_date >= $${p.length}::date`); }
            if (to) { p.push(to); w.push(`ct.transaction_date <= $${p.length}::date`); }
            const r = await pool.query(`SELECT ct.id, to_char(ct.transaction_date, 'YYYY-MM-DD') AS transaction_date, ct.merchant_name, ct.amount, ct.category, ct.memo, ct.card_name,
                    ct.approval_no, ct.card_last4, ct.card_kind, ct.cancel_type, ct.source, ct.match_how FROM ${CT} ct WHERE ${w.join(' AND ')} ORDER BY ct.transaction_date DESC, ct.id DESC LIMIT 500`, p);
            let cfg = {}; try { cfg = (await cfgGet(KEY)) || {}; } catch (_) { }
            const safe = { cards: cfg.cards && typeof cfg.cards === 'object' ? cfg.cards : undefined };   // 토큰 해시는 화면에 안 내림
            res.json({ ok: true, items: r.rows.map(x => { const k = cardKindFinal(x.card_last4, kindOf(x.card_kind), safe);
                return { ...x, amount: Number(x.amount), card_kind: k, card_label: cardLabel(x.card_last4, k, safe) || '' }; }) });
        } catch (e) { res.status(500).json({ error: e.message }); }
    });

    // /api/expense-reports/bulk 의 card_tx_id 줄 — 카드 줄 잠금 → 결의서 → 잇기(한 트랜잭션) · 돌려줌 'ok' | 'skip' | 'fail'
    //   점검 A = 카드 줄을 결의서로 만드는 것은 카드 목록을 볼 수 있는 계정(관리자·세무사)만 · 그 밖 계정이 card_tx_id 를 실으면 그 줄 거절('fail' = 일괄 업로드 실패 수)
    async function cardTxToExpense(tx, user, managerId, ceoId) {
        if (!user || (user.role !== 'admin' && user.role !== 'accountant')) return 'fail';
        const userId = user.id;
        await ready;
        const id = Number(tx.card_tx_id);
        if (!Number.isInteger(id) || id <= 0 || !tx.category) return 'fail';
        const c = await pool.connect();
        try {
            await c.query('BEGIN');
            const row = (await c.query(`SELECT id, to_char(transaction_date, 'YYYY-MM-DD') AS d, merchant_name, amount, approval_no, card_last4, cancel_type, expense_report_id FROM ${CT} WHERE id = $1 FOR UPDATE`, [id])).rows[0];
            if (!row || row.expense_report_id != null || !(Number(row.amount) > 0) || row.cancel_type === 'FULL_CANCEL') { await c.query('ROLLBACK'); return 'skip'; }   // 전액 취소 줄 = 결의서 거절
            if (row.approval_no) {   // 새 열쇠 = 승인번호 + 끝4자리 + 사용일(이미 그 승인으로 만든 결의서가 있으면 건너뜀)
                const key = [{ approval_no: row.approval_no, ...(row.card_last4 ? { card_last4: row.card_last4 } : {}) }];
                const dup = await c.query(`SELECT id FROM ${ER} WHERE use_date = $1::date AND items @> $2::jsonb LIMIT 1`, [row.d, JSON.stringify(key)]);
                if (dup.rows.length) { await c.query('ROLLBACK'); return 'skip'; }
            }
            const amount = Number(row.amount);
            const items = [{ category: tx.category, detail: tx.detail || '', amount, note: row.merchant_name, card_tx_id: row.id,
                ...(row.approval_no ? { approval_no: row.approval_no } : {}), ...(row.card_last4 ? { card_last4: row.card_last4 } : {}) }];
            const er = await c.query(`INSERT INTO ${ER} (title, applicant_id, total_amount, purpose, items, manager_id, ceo_id, use_date)
                VALUES ($1, $2, $3, $4, $5, $6, $7, $8::date) RETURNING id`, [tx.category, userId, amount, tx.purpose || '', JSON.stringify(items), managerId, ceoId, row.d]);
            await c.query(`UPDATE ${CT} SET expense_report_id = $1 WHERE id = $2`, [er.rows[0].id, row.id]);
            await c.query('COMMIT');
            return 'ok';
        } catch (e) { try { await c.query('ROLLBACK'); } catch (_) { } console.error('[클로브] 카드 → 결의서 오류:', e.message); return 'fail'; }
        finally { c.release(); }
    }

    return { ready, cardTxToExpense, _normCard: normCard, _normInvoice: normInvoice, _normBank: normBank, _normCash: normCash, _key: KEY };
};
