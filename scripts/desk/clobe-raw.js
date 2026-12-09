// #1401-D4 클로브 응답 원문 받아 두기 + 원문에서 줄 모으기 — AI 가 카드·계산서 줄을 손으로 옮겨 적지 않게(빠뜨림·금액 글자 바뀜 막이)
//   ① 훅으로 돌 때(Claude Code PostToolUse · 받기 실행에만 --settings 로 걸림 · matcher = get_card_approvals|get_tax_invoices)
//      stdin = { tool_name, tool_input, tool_response, … } → 환경 변수 CLOBE_RAW_DIR 폴더에 raw-<도구>-<시각>-<pid>.json 으로 그대로 저장. 폴더 변수가 없으면 아무것도 안 함. 늘 exit 0.
//      실측(12/9 · 가짜 MCP + 실제 claude -p) = tool_response 는 [{type:'text', text:'<JSON 글자>'}] · tool_input 은 { input:{ page … } }
//   ② collect(dir, kind, range) = 그 원문들에서 줄을 모음 → 전체 건수(totalElements)와 모은 줄 수·쪽 번호 빈틈·같은 id 겹침·마지막 쪽(hasNext false)·조회 기간을 대조
//      하나라도 어긋나거나 대조할 칸이 없으면 { ok:false, why } (닫힘 — 넣지 않는다). 쪽 칸 이름(content·totalElements·page·hasNext)은 클로브 견본 응답에서 읽은 것.
'use strict';
const fs = require('fs'), path = require('path');
// ok = 받기에서 써도 되는 안쪽 칸 · no = 실물 스키마에는 있으나 값이 있으면 일부만 걸러 오는 칸(null·빈 글은 괜찮음) · 그 밖 칸 = 실패(#1401-D5 · 실물 스키마 = {input:{…}} 한 겹)
const TOOLS = {
    card_approvals: { tool: 'get_card_approvals', key: 'approvalId', ok: ['companyId', 'startDate', 'endDate', 'page', 'size', 'sort', 'userQuery'], no: ['homeForeignType', 'paymentType', 'searchParam'], falseOnly: ['excludeCanceled'] },
    tax_invoices: { tool: 'get_tax_invoices', key: 'id', ok: ['companyId', 'startDate', 'endDate', 'page', 'size', 'userQuery'], no: ['searchParam', 'taxClientId'], type: ['PURCHASE'] },
    // #1404 매입 현금영수증만(type 은 없거나 PURCHASE · SALES = 실패 — 매출은 한 해 2만 건이 넘는 손님 건별 발행이라 줄로 안 받음) · 쪽 번호 넘김 · 실물 스키마 12/9 읽음
    cash_receipts: { tool: 'get_cash_receipts', key: 'id', ok: ['companyId', 'startDate', 'endDate', 'page', 'size', 'userQuery'], no: ['searchParam', 'taxClientId'], type: ['PURCHASE'], rowType: 'PURCHASE' },
    // #1403 통장 거래 = 쪽 번호가 아니라 커서로 넘김(첫 호출은 cursor 없음 → 다음부터 직전 응답의 nextCursor 를 그대로) · 실물 스키마 12/9 읽음
    bank_transactions: { tool: 'get_labeled_transactions', key: 'transactionId', cursor: true, ok: ['companyId', 'startDate', 'endDate', 'cursor', 'size', 'userQuery'], no: ['accountId', 'businessEntityIds', 'categoryId', 'direction', 'searchParam'], falseOnly: ['onlyUnclassified'] },
};
const empty = v => v == null || v === '' || (Array.isArray(v) && !v.length);
// 서버로 보내기 전에 줄을 줄임(#1403 ②) — 통장 줄은 아래 칸만 + 계좌번호는 끝 4자리(accountLast4)만 · 전체 계좌번호·별칭·잔액·메모·거래처 묶음 칸은 안 보냄 · 다른 종류는 그대로
const BANK_KEEP = ['transactionId', 'transactionAt', 'inAmount', 'outAmount', 'transactionType', 'transactionDescription', 'transactionName', 'category', 'bankName', 'accountId'];
const CASH_KEEP = ['id', 'type', 'usedDateTime', 'counterpartName', 'counterpartRegNo', 'totalAmount', 'supplyAmount', 'vatAmount', 'tipAmount', 'transactionType', 'businessType'];
function slim(kind, items) {
    if (kind === 'cash_receipts') return items.map(it => { const o = {}; for (const k of CASH_KEEP) if (it && it[k] !== undefined) o[k] = it[k]; return o; });
    if (kind !== 'bank_transactions') return items;
    return items.map(it => { const o = {}; for (const k of BANK_KEEP) if (it && it[k] !== undefined) o[k] = it[k]; const d = String(it && it.accountNumber != null ? it.accountNumber : '').replace(/[^0-9]/g, ''); if (d.length >= 4) o.accountLast4 = d.slice(-4); return o; });
}
// 조회 인자가 「기간 전체를 거름 없이」인지 → 어긋난 사유 글 | null
function argBad(ti, T, range) {
    const top = ti && typeof ti === 'object' && !Array.isArray(ti) ? Object.keys(ti) : null;
    if (!top || top.length !== 1 || top[0] !== 'input' || !ti.input || typeof ti.input !== 'object' || Array.isArray(ti.input)) return '조회 인자 꼴이 다름';
    const a = ti.input;
    for (const k of Object.keys(a)) {
        if (T.ok.includes(k)) continue;
        if (T.no.includes(k)) { if (!empty(a[k])) return `거름 칸이 섞임(${k})`; continue; }
        if ((T.falseOnly || []).includes(k)) { if (!(a[k] == null || a[k] === false)) return `거름 칸이 섞임(${k})`; continue; }
        if (T.type && k === 'type') { if (!(a[k] == null || T.type.includes(a[k]))) return '거름 칸이 섞임(type)'; continue; }
        return `모르는 칸(${String(k).slice(0, 20)})`;
    }
    if (a.startDate !== range.from || a.endDate !== range.to) return '기간이 시킨 것과 다름';
    return null;
}
const PREFIX = 'mcp__clobe__';
const MATCHER = PREFIX + '(get_card_approvals|get_tax_invoices|get_labeled_transactions|get_cash_receipts)$';

// 응답 원문 → 본문 객체(못 읽으면 null) — 글 덩이 하나에 JSON 글자 / 이미 객체 / JSON 글자
function body(resp) {
    let v = resp;
    if (Array.isArray(v)) { const t = v.filter(x => x && x.type === 'text' && typeof x.text === 'string'); if (t.length !== 1 || t.length !== v.length) return null; v = t[0].text; }
    if (typeof v === 'string') { try { v = JSON.parse(v); } catch (e) { return null; } }
    return v && typeof v === 'object' && !Array.isArray(v) && Array.isArray(v.content) ? v : null;
}
const stable = v => v && typeof v === 'object' && !Array.isArray(v) ? '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + stable(v[k])).join(',') + '}' : JSON.stringify(v === undefined ? null : v);

function collect(dir, kind, range, F) {
    F = F || fs;
    const T = TOOLS[kind]; if (!T) return { ok: false, why: '모르는 종류' };
    let names; try { names = F.readdirSync(dir).filter(n => n.startsWith(`raw-${T.tool}-`) && n.endsWith('.json')).sort(); } catch (e) { names = []; }
    if (!names.length) return { ok: false, why: '받은 원문 없음', none: true };
    const groups = new Map();   // 쪽 번호만 뺀 인자가 같은 조회끼리
    for (const n of names) {
        let j; try { j = JSON.parse(String(F.readFileSync(path.join(dir, n), 'utf8'))); } catch (e) { return { ok: false, why: '원문 파일을 못 읽음' }; }
        if (!j || j.tool_name !== PREFIX + T.tool) return { ok: false, why: '원문 파일의 도구 이름이 다름' };
        const ti = j.tool_input && typeof j.tool_input === 'object' ? j.tool_input : {}, a = ti.input && typeof ti.input === 'object' && !Array.isArray(ti.input) ? ti.input : {};
        const rest = Object.assign({}, a); delete rest.page; if (T.cursor) delete rest.cursor;
        const pk = T.cursor ? (a.cursor == null ? '' : typeof a.cursor === 'string' ? a.cursor : '\u0000bad') : (a.page == null ? 0 : a.page);
        const k = stable(rest), g = groups.get(k) || { arg: stable(rest), from: a.startDate, to: a.endDate, bad: argBad(ti, T, range), pages: new Map() };
        g.pages.set(pk, body(j.tool_response)); groups.delete(k); groups.set(k, g);   // 같은 쪽을 두 번 읽었으면 뒤 것 · 뒤에 읽은 조회가 뒤로
    }
    const fit = [...groups.values()].filter(g => g.from === range.from && g.to === range.to).reverse();   // 기간은 글자가 똑같아야(포함 비교 아님)
    if (!fit.length) return { ok: false, why: '시킨 기간으로 읽은 조회가 없음' };
    let last = null;
    for (const g of fit) { last = g.bad ? { ok: false, why: g.bad } : T.cursor ? chain(g, T) : one(g, T); if (last.ok) return last; }
    return last;
}
function one(g, T) {
    const nums = [...g.pages.keys()];
    if (nums.some(p => !Number.isInteger(p) || p < 0)) return { ok: false, why: '쪽 번호 꼴이 다름' };
    nums.sort((a, b) => a - b);
    if (nums[0] !== 0 || nums.some((p, i) => p !== i)) return { ok: false, why: `쪽 빈틈(읽은 쪽 ${nums.join(',')})` };
    const items = []; let total = null, asOf = '';
    for (const p of nums) {
        const b = g.pages.get(p);
        if (!b) return { ok: false, why: `응답 꼴이 다름(${p}쪽)` };
        if (!Number.isInteger(b.totalElements) || b.totalElements < 0) return { ok: false, why: '전체 건수 칸이 없어 대조 못 함' };
        if (total == null) total = b.totalElements; else if (total !== b.totalElements) return { ok: false, why: '건수 어긋남(읽는 사이 전체 건수가 바뀜)' };
        if (b.page != null && b.page !== p) return { ok: false, why: `쪽 번호가 응답과 다름(${p}쪽)` };
        const lastPage = p === nums[nums.length - 1];
        if (typeof b.hasNext !== 'boolean') return { ok: false, why: '다음 쪽 칸이 없어 대조 못 함' };
        if (b.hasNext !== !lastPage) return { ok: false, why: lastPage ? '쪽 빈틈(마지막 쪽까지 안 읽음)' : `쪽 빈틈(${p}쪽이 끝이라는데 뒤 쪽이 있음)` };
        if (typeof b.dataAsOf === 'string') asOf = b.dataAsOf.slice(0, 40);
        items.push(...b.content);
    }
    if (items.length !== total) return { ok: false, why: `건수 어긋남(전체 ${total} · 모은 줄 ${items.length})` };
    const seen = new Set();
    for (const it of items) { const id = it && typeof it === 'object' ? it[T.key] : null; if (id == null || id === '') return { ok: false, why: `${T.key} 없는 줄이 있음` }; if (seen.has(String(id))) return { ok: false, why: '같은 id 가 겹침' }; seen.add(String(id)); }
    if (T.rowType && items.some(it => it.type !== T.rowType)) return { ok: false, why: '다른 종류 줄이 섞임(type)' };   // 응답 줄에도 매출이 섞이면 안 받음
    return { ok: true, items, total, pages: nums.length, as_of: asOf };
}
// 커서 넘김 — 첫 쪽(cursor 없음)에서 시작해 응답의 nextCursor 로 다음 쪽을 찾아 끝(hasNext false)까지 · 사슬이 끊기거나 남는 쪽이 있으면 실패
function chain(g, T) {
    if (g.pages.has('\u0000bad')) return { ok: false, why: '커서 꼴이 다름' };
    const items = []; let total = null, asOf = '', cur = '', n = 0; const seenCur = new Set();
    for (;;) {
        if (!g.pages.has(cur)) return { ok: false, why: n ? `쪽 빈틈(${n + 1}번째 쪽을 안 읽음)` : '쪽 빈틈(첫 쪽을 안 읽음)' };
        if (seenCur.has(cur)) return { ok: false, why: '커서가 되풀이됨' };
        seenCur.add(cur); n++;
        const b = g.pages.get(cur);
        if (!b) return { ok: false, why: `응답 꼴이 다름(${n}번째 쪽)` };
        if (!Number.isInteger(b.totalElements) || b.totalElements < 0) return { ok: false, why: '전체 건수 칸이 없어 대조 못 함' };
        if (total == null) total = b.totalElements; else if (total !== b.totalElements) return { ok: false, why: '건수 어긋남(읽는 사이 전체 건수가 바뀜)' };
        if (typeof b.hasNext !== 'boolean') return { ok: false, why: '다음 쪽 칸이 없어 대조 못 함' };
        if (typeof b.dataAsOf === 'string') asOf = b.dataAsOf.slice(0, 40);
        items.push(...b.content);
        if (!b.hasNext) break;
        if (typeof b.nextCursor !== 'string' || !b.nextCursor) return { ok: false, why: '다음 커서가 없어 대조 못 함' };
        cur = b.nextCursor;
    }
    if (seenCur.size !== g.pages.size) return { ok: false, why: '사슬 밖 쪽이 섞임(커서가 안 이어지는 호출)' };
    // 실물(12/9) = 한 거래를 분류 둘 이상으로 나눠 두면 같은 거래 id 가 줄 여럿으로 옴(분류·금액 나눔 칸만 다름 · 전체 건수는 거래 기준) → 거래 칸(SAME)이 똑같을 때만 한 줄로 합침 · 다르면 실패
    const SAME = ['transactionAt', 'inAmount', 'outAmount', 'accountNumber', 'accountId', 'transactionType', 'transactionDescription', 'transactionName', 'bankName'];
    const seen = new Map(), out = []; let merged = 0;
    for (const it of items) {
        const id = it && typeof it === 'object' ? it[T.key] : null; if (id == null || id === '') return { ok: false, why: `${T.key} 없는 줄이 있음` };
        const p = seen.get(String(id));
        if (!p) { seen.set(String(id), it); out.push(it); continue; }
        if (SAME.some(k => stable(p[k]) !== stable(it[k]))) return { ok: false, why: '같은 id 인데 거래 내용이 다름' };
        merged++;
    }
    if (out.length !== total) return { ok: false, why: `건수 어긋남(전체 ${total} · 모은 거래 ${out.length})` };
    return { ok: true, items: out, total, pages: n, as_of: asOf, merged };
}
// 원문 지우기(가맹점·금액이 든 파일 — 넣은 뒤 바로)
function wipe(dir, F, tool) { F = F || fs; let n = []; try { n = F.readdirSync(dir); } catch (e) { return; } for (const f of n) if (/^raw-.*\.json$/.test(f) && (!tool || f.startsWith(`raw-${tool}-`))) { try { F.unlinkSync(path.join(dir, f)); } catch (e) { /* 없음 */ } } }

function hook() {
    let buf = ''; process.stdin.setEncoding('utf8');
    process.stdin.on('data', d => { buf += d; });
    process.stdin.on('end', () => {
        try {
            const dir = process.env.CLOBE_RAW_DIR; if (!dir) return process.exit(0);
            const j = JSON.parse(buf.replace(/^﻿/, '')), m = /^mcp__clobe__(get_card_approvals|get_tax_invoices|get_labeled_transactions|get_cash_receipts)$/.exec(String(j.tool_name || ''));
            if (!m) return process.exit(0);
            fs.mkdirSync(dir, { recursive: true });
            fs.writeFileSync(path.join(dir, `raw-${m[1]}-${String(Date.now()).padStart(15, '0')}-${process.pid}.json`), JSON.stringify({ tool_name: j.tool_name, tool_input: j.tool_input, tool_response: j.tool_response }));
        } catch (e) { /* 못 적으면 그 쪽이 비어 collect 가 실패로 닫음 */ }
        process.exit(0);
    });
}
if (require.main === module) hook();
module.exports = { collect, body, wipe, slim, TOOLS, MATCHER, BANK_KEEP, CASH_KEEP };
