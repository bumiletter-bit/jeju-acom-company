// #1401-D3 클로브 자동 받기 — 매일 09:00(KST) 뒤 하루 1번 · 나스 창구 launcher 가 스스로 돌림(대표 12/9 「매일 아침 9시에 가져오도록」)
//   하는 일 = 클로브를 받기 도구 묶음만 붙인 claude 실행 1번(카드 승인 최근 14일 · 계산서 이번 달 + 지난달 을 쪽 끝까지 읽기만 — 응답 원문은 훅 clobe-raw.js 가 받아 둠)
//             → 이 모듈이 그 원문에서 줄을 모아(전체 건수·쪽·겹침 대조) clobe-push.send 로 서버에 넣음(겹침·칸 대응은 서버 몫 · 계좌는 안 가져옴 · DB 직접 쓰기는 상태 줄·기록뿐)
//   스위치 = agent_office_config 'clobe_desk' { enabled:true, sync:{ enabled:true, hour:9, card_days:14 } } — 둘 중 하나라도 꺼지면 안 돎(기본 꺼짐)
//   하루 1번 막이 = agent_office_config 'clobe_sync_last' { day, at, status:'running'|'ok'|'fail', tries, why, counts } 를 비교 뒤 바꿔 끼움(창구 둘·재시작에도 한 번)
//   실패 = 30분 뒤 1번 더 → 또 실패면 인수인계 한 줄 남기고 그날은 멈춤(되풀이 없음) · 08~09시(직원 발주 · _busy.js)는 시작하지 않음
//   화면 지시 줄(pending_orders)은 만들지 않는다(직원 화면·종 알림에 안 뜸) · 요금 = 대표 요금제(콘솔 키 없이) · 기록에 금액·가맹점 글 0(건수만)
'use strict';
const fs = require('fs'), path = require('path');
const busy = require('./_busy');
const push = require('./clobe-push');
const raw = require('./clobe-raw');

const KEY_LAST = 'clobe_sync_last';
const RETRY_MS = 30 * 60000, STALE_MS = 45 * 60000, OFF_WAIT_MS = 30 * 60000, MIN_MS = 60000;
const kst = ms => new Date(Number(ms) + 9 * 3600e3);
const dayOf = ms => kst(ms).toISOString().slice(0, 10);
const intIn = (v, lo, hi, def) => { const n = typeof v === 'number' ? v : NaN; return Number.isInteger(n) && n >= lo && n <= hi ? n : def; };

// 설정 → { on, hour, card_days } (clobe_desk.enabled 와 sync.enabled 가 둘 다 참 값 true 일 때만 on)
function auto(cfg) {
    const c = cfg && typeof cfg === 'object' ? cfg : {}, s = c.sync && typeof c.sync === 'object' ? c.sync : {};
    return { on: c.enabled === true && s.enabled === true, hour: intIn(s.hour, 9, 23, 9), card_days: intIn(s.card_days, 1, 31, 14), bank_days: intIn(s.bank_days, 0, 31, 14), cash: s.cash !== false };   // cash false = 매입 현금영수증은 안 받음(#1404)   // bank_days 0 = 통장은 안 받음   // 9시 전으로는 못 당김(8~9시 = 직원 발주)
}
// 받을 기간(KST 날짜) — 카드 = 오늘 포함 n일 · 계산서 = 지난달 1일 ~ 오늘
function ranges(now, cardDays, bankDays, cash) {
    const k = kst(now), to = k.toISOString().slice(0, 10);
    const from = new Date(k.getTime() - (cardDays - 1) * 86400e3).toISOString().slice(0, 10);
    const pm = new Date(Date.UTC(k.getUTCFullYear(), k.getUTCMonth() - 1, 1)).toISOString().slice(0, 10);
    const out = { card: { from, to }, tax: { from: pm, to } };
    if (bankDays > 0) out.bank = { from: new Date(k.getTime() - (bankDays - 1) * 86400e3).toISOString().slice(0, 10), to };
    if (cash) out.cash = { from: pm, to };   // 계산서와 같은 기간(지난달 1일~오늘)
    return out;
}
// 지금 돌릴까 — last = clobe_sync_last 값(없으면 null) → { go, tries } | { final, close? } | { wait: ms }
function decide(last, now, a) {
    const today = dayOf(now), k = kst(now);
    if (!a || !a.on) return { wait: OFF_WAIT_MS, why: '꺼짐' };
    if (k.getUTCHours() < a.hour) return { wait: Math.max(MIN_MS, (a.hour * 60 - (k.getUTCHours() * 60 + k.getUTCMinutes())) * 60000), why: '시각 전' };
    if (busy.busyWindow(now)) return { wait: MIN_MS, why: '발주 시간' };
    const l = last && typeof last === 'object' && last.day === today ? last : null;
    if (!l) return { go: true, tries: 1 };
    const tries = intIn(l.tries, 1, 9, 1), at = Date.parse(l.at), age = Number.isFinite(at) ? now - at : Infinity;
    if (l.status === 'ok') return { final: true };
    if (l.status === 'running') {
        if (age < STALE_MS) return { wait: Math.max(MIN_MS, STALE_MS - age), why: '도는 중' };
        return tries >= 2 ? { final: true, close: '돌다가 끊김(결과 없음)', tries } : { go: true, tries: 2 };   // 돌다 죽은 것 = 실패 1번으로 침
    }
    if (tries >= 2) return { final: true };
    if (age < RETRY_MS) return { wait: Math.max(MIN_MS, RETRY_MS - age), why: '다시 시도 대기' };
    return { go: true, tries: 2 };
}

// 클로브 실행에 주는 글(사람 지시 아님) — 쪽을 끝까지 읽기만 한다. 줄을 옮겨 적지 않는다(응답 원문은 훅 clobe-raw.js 가 받아 둠 · #1401-D4)
function prompt(dir, r) {
    const st = path.join(dir, 'status.json').replace(/\\/g, '/');
    return [
        '[클로브 받기 · 자동] 사람이 넣은 지시가 아니라 대기 프로그램의 정해진 일입니다. get.js·respond.js·handover.js·clobe-push.js 를 부르지 않고, 되묻지 않고, 아래만 합니다.',
        `1. get_my_context(회사 id) → get_scraping_status. 인증·로그인이 필요하다는 오류면 ${st} 에 {"ok":false,"login":true} 만 쓰고 끝냅니다.`,
        `2. get_card_approvals 를 ${r.card.from} ~ ${r.card.to} 로 page 0 부터 hasNext 가 false 일 때까지 한 쪽도 빼지 않고 차례로 부릅니다(size 100 · 쪽마다 기간·size 를 똑같이 · 인자는 companyId·startDate·endDate·page·size 만 — searchParam·paymentType·excludeCanceled 같은 거름 칸은 넣지 않습니다).`,
        `3. get_tax_invoices 를 ${r.tax.from} ~ ${r.tax.to} 로 같은 방법으로 끝 쪽까지 부릅니다(🔴 계산서는 한 줄이 커서 size 20 — 100 으로 부르면 응답이 잘려 버려집니다 · type·searchParam·taxClientId 를 넣지 않습니다 — 매출·매입 가르기는 서버가 합니다).`,
        ...(r.bank ? [`3-2. get_labeled_transactions(통장 거래)를 startDate ${r.bank.from} · endDate ${r.bank.to} · size 100 으로 부릅니다. 첫 호출은 cursor 없이, 다음부터는 직전 응답의 nextCursor 를 cursor 에 그대로 넣어 hasNext 가 false 일 때까지(인자는 companyId·startDate·endDate·size·cursor 만 — accountId·direction·searchParam·categoryId 같은 거름 칸 금지). 계좌 목록·잔액 도구는 부르지 않습니다.`] : []),
        ...(r.cash ? [`3-3. get_cash_receipts(매입 현금영수증)를 type PURCHASE · startDate ${r.cash.from} · endDate ${r.cash.to} · size 100 으로 page 0 부터 hasNext 가 false 일 때까지 부릅니다(인자는 companyId·type·startDate·endDate·page·size 만 · type SALES 는 부르지 않습니다).`] : []),
        '4. 받은 줄을 파일로 옮겨 적지 않습니다(응답은 프로그램이 따로 받아 둡니다). 도구가 오류를 내면 그 쪽을 한 번만 다시 부르고, 그래도 안 되면 ' + st + ' 에 {"ok":false,"why":"<어느 단계 · 20자 안>"} 만 쓰고 끝냅니다.',
        (r.bank ? '통장은 위 거래 조회만 하고 계좌 목록·잔액은 읽지 않습니다.' : '계좌·통장·잔액은 읽지 않습니다.') + ' 답 글에는 읽은 쪽 수만 적고 가맹점·금액·거래처 이름을 적지 않습니다. 다른 파일·DB·설정은 건드리지 않습니다.', '',
    ].join('\n');
}

const cnt = t => ({ received: t.received || 0, inserted: t.inserted || 0, updated: t.updated || 0, skipped: t.skipped || 0, errors: t.errors || 0,
    cancel_with_report: Array.isArray(t.cancel_with_report) ? t.cancel_with_report.length : 0, cancel_excel: Array.isArray(t.cancel_excel) ? t.cancel_excel.length : Number(t.cancel_excel) || 0 });
const line = c => `받음 ${c.received} · 새로 ${c.inserted} · 고침 ${c.updated} · 건너뜀 ${c.skipped} · 오류 ${c.errors}`;

// 한 번 돌리기 → { ok, why?, login?, counts? } · d = { planFor, subDown, spawnRun, dir, send, fs, now, log }
//   줄 = 훅이 받아 둔 응답 원문에서만 모은다(raw.collect — 전체 건수·쪽 빈틈·같은 id·기간 대조 · 어긋나면 아무것도 안 넣음)
async function run(d, a) {
    const F = d.fs || fs, r = ranges(d.now(), a.card_days, a.bank_days, a.cash), stf = path.join(d.dir, 'status.json');
    const wipe = () => { raw.wipe(d.dir, F); try { F.unlinkSync(stf); } catch (e) { /* 없음 */ } };
    try {
        if (d.subDown && d.subDown()) return { ok: false, why: '대표 요금제 로그인 만료 — 대표에게' };
        const at = await d.planFor();
        if (!at) return { ok: false, why: '클로브가 안 붙음(설정 꺼짐·clobe-mcp.json 없음)' };
        if (at.fail) return { ok: false, why: '클로브 문지기 확인 실패 — 대표에게' };
        F.mkdirSync(d.dir, { recursive: true }); wipe();
        const sp = await d.spawnRun(prompt(d.dir, r), at);
        let stt = null; try { stt = JSON.parse(String(F.readFileSync(stf, 'utf8')).replace(/^\uFEFF/, '')); } catch (e) { stt = null; }
        if (stt && stt.login === true) return { ok: false, login: true, why: '클로브 로그인 다시 필요 — 대표에게' };
        const said = stt && stt.ok === false && typeof stt.why === 'string' ? `(${stt.why.replace(/[\r\n]+/g, ' ').slice(0, 20)})` : '';
        const packs = [];
        for (const [name, kind, rg] of [['card', 'card_approvals', r.card], ['tax', 'tax_invoices', r.tax], ...(r.bank ? [['bank', 'bank_transactions', r.bank]] : []), ...(r.cash ? [['cash', 'cash_receipts', r.cash]] : [])]) {   // 전부 대조가 맞은 뒤에만 넣기 시작
            const c = raw.collect(d.dir, kind, rg, F);
            if (!c.ok) return { ok: false, why: c.none ? (said ? '클로브 읽기 실패' + said : `받기 실행이 ${name} 응답을 안 남김(exit ${sp && sp.code})`) : `${name} ${c.why}` + said };
            packs.push({ name, kind, rg, items: c.items, as_of: c.as_of });
        }
        const counts = {};
        for (const p of packs) {
            if (!p.items.length) { counts[p.name] = cnt({}); continue; }
            const s = await d.send({ kind: p.kind, range: p.rg, items: raw.slim(p.kind, p.items) });
            if (!s || s.ok !== true) return { ok: false, why: `서버로 넣기 실패(${p.name}${s && s.status ? ' · ' + s.status : ''})` + (s && s.status === 401 ? ' — 받기 토큰·설정 확인' : ''), counts };
            counts[p.name] = cnt((s.result && s.result[0]) || {});
        }
        return { ok: true, counts, scraping_at: packs[0].as_of || '' };
    } finally { wipe(); }   // 받은 원문(가맹점·금액)은 넣은 뒤 바로 지움
}

// launcher 가 1분마다 부름 → { waitMs } · d = { now, cfg(), cfgGet(k), claim(old, next), cfgSet(k, v), record(kind, changes), state:{read(),write(v)}, log, …run 용 }
async function maybe(d) {
    const now = d.now(), today = dayOf(now);
    if (kst(now).getUTCHours() < 9) return { waitMs: MIN_MS * 5 };                    // 9시 전 = 설정도 안 읽음
    const stf = d.state.read();
    if (stf && stf.day === today && stf.final) return { waitMs: OFF_WAIT_MS };         // 오늘 끝남 = 설정도 안 읽음
    const a = auto(await d.cfg());
    if (!a.on) return { waitMs: OFF_WAIT_MS };
    if (d.ready && !d.ready()) return { waitMs: OFF_WAIT_MS };                         // clobe-mcp.json 없는 기기(노트북 창구) = 집지 않음(나스 몫을 태우지 않게)
    const last = await d.cfgGet(KEY_LAST);
    const dec = decide(last, now, a);
    if (dec.wait) return { waitMs: Math.min(dec.wait, OFF_WAIT_MS) };
    if (dec.final) {
        if (dec.close) {   // 두 번째도 돌다 끊김 = 실패로 닫고 한 줄
            const closed = Object.assign({}, last, { status: 'fail', why: dec.close, at: new Date(now).toISOString() });
            if (await d.claim(last, closed)) await d.record('fail', { what: '클로브 자동 받기 실패(오늘은 멈춤)', where: '나스 창구 launcher', after: dec.close, left: '내일 09시에 다시 · 급하면 대표 계정으로 「[클로브 받기]」', by: '창구 자동' });
        }
        d.state.write({ day: today, final: true }); return { waitMs: OFF_WAIT_MS };
    }
    const mine = { day: today, at: new Date(now).toISOString(), status: 'running', tries: dec.tries };
    if (!(await d.claim(last && typeof last === 'object' ? last : null, mine))) return { waitMs: MIN_MS };   // 다른 창구가 먼저 집음
    d.log(`클로브 자동 받기 시작(${today} · ${dec.tries}번째)`);
    let res; try { res = await run(d, a); } catch (e) { res = { ok: false, why: '오류: ' + String(e && e.message || e).slice(0, 80) }; }
    const done = { day: today, at: new Date(d.now()).toISOString(), status: res.ok ? 'ok' : 'fail', tries: dec.tries, counts: res.counts || null };
    if (!res.ok) done.why = String(res.why || '').slice(0, 120);
    await d.cfgSet(KEY_LAST, done);
    if (res.ok) {
        const c = res.counts, cwr = c.card.cancel_with_report, cex = c.card.cancel_excel;
        const bankLine = (c.bank ? ` / 통장 ${line(c.bank)}` : '') + (c.cash ? ` / 현금영수증 ${line(c.cash)}` : '');
        d.log(`클로브 자동 받기 끝 — 카드 ${line(c.card)} / 계산서 ${line(c.tax)}${bankLine}`);
        await d.record(cwr ? 'handover' : 'ok', { what: '클로브 자동 받기(09시)', where: 'card_transactions · tax_invoices(서버 받기 길)', after: `카드 ${line(c.card)} / 계산서 ${line(c.tax)}${bankLine}` + (cex ? ` / 엑셀 줄 취소 ${cex}건` : ''),
            left: cwr ? `결의서 붙은 카드 줄이 취소됨 ${cwr}건 — 지출결의서에서 확인` : '', by: '창구 자동' });
        d.state.write({ day: today, final: true }); return { waitMs: OFF_WAIT_MS };
    }
    d.log(`클로브 자동 받기 실패(${dec.tries}번째) — ${done.why}`);
    if (dec.tries >= 2) {
        await d.record('fail', { what: '클로브 자동 받기 실패(오늘은 멈춤)', where: '나스 창구 launcher', after: done.why, left: (res.login ? '클로브 로그인 다시 필요 — 대표에게 · ' : '') + '내일 09시에 다시 · 급하면 대표 계정으로 「[클로브 받기]」', by: '창구 자동' });
        d.state.write({ day: today, final: true }); return { waitMs: OFF_WAIT_MS };
    }
    return { waitMs: RETRY_MS };
}

// 받기 실행 한 번의 세션 폴더 지우기 — ~/.claude/projects/<작업 폴더>/<세션 번호>(/tool-results = 상한을 넘은 응답 사본) 와 <세션 번호>.jsonl 만 · 번호 꼴이 아니면 아무것도 안 함
function wipeSession(sid, home, F) {
    F = F || fs; if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(String(sid || ''))) return 0;
    const base = path.join(home || require('os').homedir(), '.claude', 'projects'); let n = 0, ps = [];
    try { ps = F.readdirSync(base); } catch (e) { return 0; }
    for (const p of ps) for (const t of [sid, sid + '.jsonl']) { const x = path.join(base, p, t); try { if (F.existsSync(x)) { F.rmSync(x, { recursive: true, force: true }); n++; } } catch (e) { /* 둠 */ } }
    return n;
}

module.exports = { wipeSession, auto, ranges, decide, prompt, run, maybe, KEY_LAST, RETRY_MS, STALE_MS, OFF_WAIT_MS, dayOf, send: doc => push.send(doc, 0, {}, {}) };
