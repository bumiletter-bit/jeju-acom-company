// #1401-D 창구 → 서버 넣기 — 창구가 클로브 MCP 로 읽은 카드 승인·계산서 JSON 을 서버 받기 API 로 보낸다
//   길 = 서버 API 그대로(헤더 X-Desk-Token · 이벤트 창구 문 #1347 과 같은 방식) — 🔴 DB 직접 쓰기 없음 · 겹침 판정·칸 대응·금액 계산은 서버 몫(창구는 줄을 그대로 나름)
//   쓰는 법:
//     node scripts/desk/clobe-push.js check <파일.json>                         (보내지 않고 꼴만 확인 · 쓰기 0)
//     node scripts/desk/clobe-push.js send  <파일.json> <지시 id> [--dry]       (--dry = 서버가 저장 없이 셈만)
//   파일 = {"kind":"card_approvals"|"tax_invoices","range":{"from":"YYYY-MM-DD","to":"YYYY-MM-DD"},"items":[클로브 줄 원문 그대로]}
//          또는 그런 묶음의 배열(카드 + 계산서를 한 파일에)
//   환경 = CLOBE_DESK_API(없으면 https://event.akkome.com) · CLOBE_DESK_TOKEN(없으면 ~/.akkome/clobe-desk-token.txt) — 토큰은 출력하지 않음
//   결과 = JSON 한 덩이(건수만 · 가맹점·금액·승인번호는 찍지 않음)
'use strict';
const fs = require('fs'), os = require('os'), path = require('path');

const KINDS = { card_approvals: { key: 'approvalId' }, tax_invoices: { key: 'id' }, bank_transactions: { key: 'transactionId' }, cash_receipts: { key: 'id' } };
const CHUNK = 200, API_PATH = '/api/clobe/ingest';
const DAY = /^\d{4}-\d{2}-\d{2}$/;

function token(env) { const e = env || process.env; if (e.CLOBE_DESK_TOKEN) return String(e.CLOBE_DESK_TOKEN).trim(); try { return fs.readFileSync(path.join(os.homedir(), '.akkome', 'clobe-desk-token.txt'), 'utf8').trim(); } catch (_) { return ''; } }

// 꼴 확인 — 틀리면 보내지 않는다(돈이 걸린 자료에 짐작 금지)
function check(doc) {
    const packs = Array.isArray(doc) ? doc : [doc];
    const out = [], errs = [];
    if (!packs.length) errs.push('빈 파일');
    packs.forEach((p, pi) => {
        const at = `묶음 ${pi + 1}`;
        if (!p || typeof p !== 'object') return errs.push(`${at}: 객체가 아님`);
        const k = KINDS[p.kind];
        if (!k) return errs.push(`${at}: kind 는 ${Object.keys(KINDS).join(' / ')} 중 하나`);
        if (!Array.isArray(p.items)) return errs.push(`${at}: items 배열 없음`);
        const r = p.range || {};
        if (!DAY.test(String(r.from || '')) || !DAY.test(String(r.to || '')) || r.from > r.to) errs.push(`${at}: range.from/to(YYYY-MM-DD) 필요`);
        const seen = new Set(); let bad = 0, dup = 0;
        p.items.forEach(it => { const id = it && typeof it === 'object' ? it[k.key] : null; if (id == null || id === '') bad++; else if (seen.has(String(id))) dup++; else seen.add(String(id)); });
        if (bad) errs.push(`${at}: ${k.key} 없는 줄 ${bad}개(클로브 줄을 그대로 옮기지 않음)`);
        if (dup) errs.push(`${at}: 같은 ${k.key} 가 ${dup}번 겹침(쪽을 두 번 넣음)`);
        out.push({ kind: p.kind, range: { from: r.from, to: r.to }, n: p.items.length });
    });
    return { ok: !errs.length, packs: out, errors: errs };
}
const chunks = (arr, n) => { const o = []; for (let i = 0; i < arr.length; i += n) o.push(arr.slice(i, i + n)); return o; };

async function send(doc, orderId, opt, deps) {
    deps = deps || {}; opt = opt || {};
    const c = check(doc);
    if (!c.ok) return { ok: false, stopped: '꼴이 맞지 않아 보내지 않았어요', errors: c.errors };
    const env = deps.env || process.env, f = deps.fetch || fetch;
    const tok = deps.token != null ? deps.token : token(env);
    if (!tok) return { ok: false, stopped: '창구 토큰이 없어요(~/.akkome/clobe-desk-token.txt) — 총괄에게' };
    const base = String(env.CLOBE_DESK_API || 'https://event.akkome.com').replace(/\/+$/, '');
    const packs = Array.isArray(doc) ? doc : [doc];
    const fetchedAt = new Date().toISOString(), res = [];
    for (const p of packs) {
        const tot = { kind: p.kind, received: 0, inserted: 0, updated: 0, skipped: 0, errors: 0 };
        for (const part of (p.items.length ? chunks(p.items, CHUNK) : [[]])) {
            let r, j;
            try {
                r = await f(base + API_PATH, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Desk-Token': tok, 'X-Desk-Order': String(orderId || '') }, body: JSON.stringify({ kind: p.kind, fetched_at: fetchedAt, range: p.range, items: part, dry: !!opt.dry }), signal: AbortSignal.timeout(deps.timeoutMs || 60000) });   // 60초 넘으면 실패(매달려 있지 않음)
                j = await r.json().catch(() => ({}));
            } catch (e) { return { ok: false, stopped: '서버에 닿지 못했어요: ' + String(e.message || e).slice(0, 120), done: res, partial: tot }; }
            if (!r.ok || !j || j.ok !== true) return { ok: false, status: r.status, stopped: (j && j.error) || `서버가 거절했어요(${r.status})`, done: res, partial: tot };   // 🔴 불확실하면 멈춤(같은 묶음을 다시 보내도 서버가 겹침을 거름)
            for (const k of ['received', 'inserted', 'updated', 'skipped']) tot[k] += Number(j[k]) || 0;
            tot.errors += Array.isArray(j.errors) ? j.errors.length : 0;
            if (j.matched_by && typeof j.matched_by === 'object') { tot.matched_by = tot.matched_by || {}; for (const [k, v] of Object.entries(j.matched_by)) if (/^[a-z_]{1,20}$/.test(k) && Number.isFinite(Number(v))) tot.matched_by[k] = (tot.matched_by[k] || 0) + Number(v); }   // 옛 엑셀 줄 붙임 단계별 건수(#1401-D8 · 서버가 줄 때만)
            if (Number.isFinite(Number(j.maybe_dup)) && j.maybe_dup != null) tot.maybe_dup = (tot.maybe_dup || 0) + Number(j.maybe_dup);
            if (typeof j.scope === 'string') tot.scope = j.scope.slice(0, 20);
            if (Array.isArray(j.cancel_excel) && j.cancel_excel.length) tot.cancel_excel = (tot.cancel_excel || []).concat(j.cancel_excel.map(Number).filter(Number.isFinite));   // 서버가 주면 id 만 실음(#1401-D3 · 없으면 무변화)
            if (Array.isArray(j.cancel_with_report) && j.cancel_with_report.length) tot.cancel_with_report = (tot.cancel_with_report || []).concat(j.cancel_with_report.map(Number).filter(Number.isFinite));   // 전액 취소됐는데 결의서가 붙은 줄(card_transactions id 만 · 사람이 볼 것)
        }
        res.push(tot);
    }
    return { ok: true, dry: !!opt.dry, order: orderId || null, result: res };
}

async function main(argv) {
    const [cmd, file, ...rest] = argv;
    const flags = new Set(rest.filter(a => a.startsWith('--'))), pos = rest.filter(a => !a.startsWith('--'));
    if (cmd === 'raw') {   // 훅이 받아 둔 응답 원문에서 줄을 모아 보냄(AI 가 옮겨 적지 않음 · 건수·쪽·겹침 대조가 어긋나면 안 보냄)
        const [id, kind, from, to] = pos, raw = require('./clobe-raw');
        if (!file || !/^\d+$/.test(String(id || '')) || !raw.TOOLS[kind] || !DAY.test(String(from || '')) || !DAY.test(String(to || ''))) return { ok: false, error: '쓰는 법: clobe-push.js raw <원문 폴더> <지시 id> <card_approvals|tax_invoices|bank_transactions|cash_receipts> <from> <to> [--dry]' };
        const dry = flags.has('--dry'), c = raw.collect(file, kind, { from, to });
        const clean = () => { if (dry) return; raw.wipe(file, null, raw.TOOLS[kind].tool); try { fs.rmdirSync(file); } catch (e) { /* 다른 종류 원문이 남아 있음 */ } };   // 진짜 보내기는 성공·실패 모두 그 종류 원문을 지움(--dry 는 남김)
        if (!c.ok) { clean(); return { ok: false, stopped: '원문 대조 실패 — 보내지 않았어요: ' + c.why + (dry ? '' : ' (원문은 지웠어요 · 다시 읽어야 해요)') }; }
        const r = c.items.length ? await send({ kind, range: { from, to }, items: raw.slim(kind, c.items) }, Number(id), { dry: flags.has('--dry') }) : { ok: true, dry: flags.has('--dry'), order: Number(id), result: [{ kind, received: 0, inserted: 0, updated: 0, skipped: 0, errors: 0 }] };
        clean();
        return Object.assign(r, { collected: { total: c.total, pages: c.pages, as_of: c.as_of } });
    }
    if (!['check', 'send'].includes(cmd) || !file) return { ok: false, error: '쓰는 법: clobe-push.js check <파일.json> | send <파일.json> <지시 id> [--dry] | raw <원문 폴더> <지시 id> <종류> <from> <to> [--dry]' };
    let doc; try { doc = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, '')); } catch (e) { return { ok: false, error: '파일을 못 읽었어요: ' + String(e.message).slice(0, 120) }; }
    if (cmd === 'check') return check(doc);
    if (!/^\d+$/.test(String(pos[0] || ''))) return { ok: false, error: '지시 id 가 필요해요(send <파일> <지시 id>)' };
    return send(doc, Number(pos[0]), { dry: flags.has('--dry') });
}
// 끝낼 때 process.exit 를 부르지 않는다 — 윈도우에서 fetch 연결이 닫히는 중에 exit 하면 「Assertion failed … async.c」·exit 127(12/9 실측) · 종료 코드 뜻은 그대로(성공 0 · 실패 1)
if (require.main === module) main(process.argv.slice(2)).then(r => { console.log(JSON.stringify(r, null, 2)); process.exitCode = r.ok ? 0 : 1; }).catch(e => { console.log(JSON.stringify({ ok: false, error: String(e.message || e) })); process.exitCode = 1; });
module.exports = { check, send, main, KINDS, CHUNK, API_PATH };
