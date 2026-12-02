// #1347(대표 12/2 「이벤트 관리는 말로 세팅되도록 해야 해」) 창구용 — 이벤트 관리(#708 · 손님 페이지 event.akkome.com/lucky.html · /guide 안내 카드 · 봇 #59)를 말로 세팅
//   길 = 서버 관리 API 를 그대로 부름(lucky-event.js 창구 문 · 헤더 X-Desk-Token · 설정 event_desk) — 🔴 DB 직접 쓰기 없음(서버가 메모리 캐시·잠금·카드·봇 동기화를 쥠)
//   node scripts/desk/event.js show                                   지금 회차 · 상태 · 빠진 칸 · 날짜 · 경품 · 안내 카드·봇 글(서버 미리 보기 그대로) · 쓰기 0
//   node scripts/desk/event.js plan  <바꿀 칸…>                       전 → 후 카드(서버 bot-preview = 저장 0) · 끝에 「apply … --expect <updatedAt>」
//   node scripts/desk/event.js apply <지시 id> <바꿀 칸…> --expect <plan 의 updatedAt>   서버 POST event(base_updated_at = expect · 그 사이 바뀌었으면 409 STALE = 멈춤) → 다시 읽기 → 보관 파일 → 인수인계 한 줄
//   node scripts/desk/event.js revert <지시 id> [--force]             이 도구로 바꾼 마지막 것을 보관한 전 값으로(그 뒤 또 바뀌었으면 멈춤 · --force 는 되묻기 뒤)
//   node scripts/desk/event.js live  <지시 id> --mode live|scheduled|down|draft --expect <updatedAt>   열기(지금)·예약 열기(응모 시작일 0시)·내리기·준비 중으로 · 빠진 칸이 있으면 서버가 거절(NOT_READY + 목록)
//   node scripts/desk/event.js copy  <지시 id> --from <회차 id> [--title "<이름>"]   지난 회차 설정·문구·그림을 새 초안으로(날짜·주문·당첨 비움) · 진행 중 회차가 있으면 서버가 거절
//   node scripts/desk/event.js new   <지시 id> [--title "<이름>"]     빈 새 회차(초안) · 진행 중 회차가 있으면 서버가 거절(그건 화면에서 두 번 확인)
//   node scripts/desk/event.js asset <지시 id> --slot hero|winner|result|prize|brand --file <png·jpg·webp> [--label "<이름>"]   그림 올리기 → 번호(그 뒤 plan/apply --hero-image <번호> 등)
//   node scripts/desk/event.js rounds | products | preview         지난 회차 목록 · 응모 제외 품목 묶음 · 손님 페이지 미리보기 주소(1시간)
//   node scripts/desk/event.js end-plan                              종료 때 할 일 카드(읽기만) — 이벤트 안 것(내리는 날·카드·봇) + 밖 것(쿠팡 문자 머리 notify_name_tail · 시기 지식 · 시나리오) 지금 값
//   바꿀 칸: --title · --display-title · --start · --end · --announce · --page-until (YYYY-MM-DD · 빈 글 = 비움) · --prize "<이름>=<인원>[=<설명>]"(여러 번 = 경품 목록 통째)
//            --exclude "청귤,레몬"(응모 제외 품목 통째 · 빈 글 = 없음) · --coupon "<한 줄>" · --text <칸>="<글>"(손님 페이지 문구 · 빈 글 = 기본값)
//            --card on|off · --card-title · --card-line(여러 번 = 3줄까지 · 손으로 쓴 카드) · --card-btn · --card-auto(손으로 쓴 카드 → 자동 글로)
//            --bot on|off · --bot-text-file <파일>(손으로 쓴 봇 글 · 대표 글자 확인 뒤만) · --bot-auto · --hero-image · --winner-image · --result-image <그림 번호|none> · --prize-image <n>=<그림 번호|none>
//   🔴 화면에 남김(창구 안 함 · 서버가 403) = 송장 올리기·빼기 · 추첨 · 발표 · 초기화 · 복원 · 그림 지우기 · 진행 중 회차 닫기(새 회차·복사)
//   🔴 11/27 교훈 = 안내 카드는 「내리는 날」까지 손님에게 보임 → 응모 마감 뒤 주문 손님도 봄 · plan 카드가 ⚠ 로 알리고 end-plan 이 「마감일에 --card off」를 냄
//   환경 = EVENT_DESK_API(없으면 https://event.akkome.com) · EVENT_DESK_TOKEN(없으면 ~/.akkome/event-desk-token.txt) — 토큰은 출력하지 않음
'use strict';
const fs = require('fs'), path = require('path'), os = require('os');
const A = '/api/agent-office/lucky';
const TEXT_KEYS = ['prize_head_hand', 'corner_hand', 'search_hand', 'winner_hand', 'winner_foot', 'noitem_products', 'preparing_title', 'preparing_line', 'closed_title', 'closed_line'];
const SLOTS = ['hero', 'winner', 'result', 'prize', 'brand'];
const MODE_KO = { live: '지금 열기', scheduled: '응모 시작일 0시에 예약 열기', down: '내리기(손님 페이지 「끝났어요」 · 카드·봇 꺼짐)', draft: '준비 중으로(손님에게 「준비 중」)' };
const STATE_KO = { preparing: '준비 중(손님에게 안 보임)', live: '열림(응모 중)', published: '열림(발표함)', down: '내려감' };
const isDate = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
const addDays = (d, n) => { if (!isDate(d)) return ''; const t = new Date(d + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
const untilOf = e => isDate(e.page_until) ? e.page_until : addDays(e.announce, 3);
const BK_DIR = () => process.env.EVENT_DESK_BACKUP || path.join(os.homedir(), '.akkome', 'event-desk-backup');

function token(env) { const e = env || process.env; if (e.EVENT_DESK_TOKEN) return String(e.EVENT_DESK_TOKEN).trim(); try { return fs.readFileSync(path.join(os.homedir(), '.akkome', 'event-desk-token.txt'), 'utf8').trim(); } catch (_) { return ''; } }
// 서버 부르기 — 실패 = { ok:false, status, error }(던지지 않음) · 토큰은 머리에만
function makeApi(deps) {
    const base = String((deps.env || process.env).EVENT_DESK_API || 'https://event.akkome.com').replace(/\/+$/, ''), f = deps.fetch || fetch, tok = deps.token != null ? deps.token : token(deps.env);
    return async (method, p, body, by) => {
        if (!tok) return { ok: false, status: 0, error: '창구 토큰이 없어요(EVENT_DESK_TOKEN 또는 ~/.akkome/event-desk-token.txt) — 총괄에게' };
        let r, j;
        try { r = await f(base + A + p, { method, headers: Object.assign({ 'Content-Type': 'application/json', 'X-Desk-Token': tok }, by ? { 'X-Desk-By': encodeURIComponent(by) } : {}), body: body == null ? undefined : JSON.stringify(body) }); j = await r.json().catch(() => ({})); }
        catch (e) { return { ok: false, status: 0, error: '서버에 닿지 못했어요: ' + String(e && e.message || e).slice(0, 120) }; }
        if (!r.ok) return Object.assign({ ok: false, status: r.status }, j, { error: j.message || j.error || ('서버 응답 ' + r.status) });
        return Object.assign({ ok: true, status: r.status }, j);
    };
}
// 인자 → { o, rest }
function parse(argv) {
    const o = { prize: [], cardLine: [], text: [], prizeImage: [] }, rest = [];
    const V = { '--title': 'title', '--display-title': 'display_title', '--start': 'start', '--end': 'end', '--announce': 'announce', '--page-until': 'page_until', '--exclude': 'exclude', '--coupon': 'coupon',
        '--card': 'card', '--card-title': 'cardTitle', '--card-btn': 'cardBtn', '--bot': 'bot', '--bot-text-file': 'botFile', '--hero-image': 'hero', '--winner-image': 'winner', '--result-image': 'result',
        '--expect': 'expect', '--mode': 'mode', '--from': 'from', '--slot': 'slot', '--file': 'file', '--label': 'label', '--by': 'by' };
    for (let i = 0; i < argv.length; i++) {
        const a = argv[i];
        if (V[a]) { o[V[a]] = argv[i + 1] == null ? '' : String(argv[++i]); }
        else if (a === '--prize') o.prize.push(String(argv[++i] || ''));
        else if (a === '--card-line') o.cardLine.push(String(argv[++i] || ''));
        else if (a === '--text') o.text.push(String(argv[++i] || ''));
        else if (a === '--prize-image') o.prizeImage.push(String(argv[++i] || ''));
        else if (a === '--card-auto') o.cardAuto = true;
        else if (a === '--bot-auto') o.botAuto = true;
        else if (a === '--force') o.force = true;
        else if (a === '--live-ok') o.liveOk = true;   // 진행 중 이벤트 내리기 확인(되묻기 뒤만)
        else rest.push(a);
    }
    return { o, rest };
}
const imgId = v => { const s = String(v == null ? '' : v).trim(); if (/^(none|없음|-)$/i.test(s)) return null; if (/^\d{1,9}$/.test(s)) return Number(s); throw new Error('그림 번호는 숫자(asset 결과) 또는 none'); };
// 인자 → 서버 event patch(화이트리스트 칸만) · 지금 값(cur)을 바탕으로 경품 그림 등 묶음 칸을 통째로 만든다 · errs = 사람 글
function buildPatch(o, cur, readFile) {
    const e = {}, errs = [];
    for (const k of ['title', 'display_title']) if (o[k] != null) { if (o[k].length > (k === 'title' ? 80 : 60)) errs.push(`${k} 가 너무 길어요`); else e[k] = o[k].trim(); }
    for (const k of ['start', 'end', 'announce', 'page_until']) if (o[k] != null) { const v = o[k].trim(); if (v && !isDate(v)) errs.push(`--${k.replace('_', '-')} 은 YYYY-MM-DD(빈 글 = 비움)`); else e[k] = v; }
    if (o.prize.length) {
        const list = [];
        for (const raw of o.prize) { const p = raw.split('='); const name = (p[0] || '').trim(), n = Number((p[1] || '').trim());
            if (!name || !(Number.isInteger(n) && n > 0)) { errs.push(`--prize 「${raw}」: "<이름>=<인원>[=<설명>]"`); continue; }
            const old = (cur.prizes || []).find(x => x.name === name) || {};
            list.push({ name: name.slice(0, 60), count: n, desc: (p.slice(2).join('=') || old.desc || '').slice(0, 120), note: old.note || '', image_id: old.image_id == null ? null : old.image_id }); }
        if (list.length > 10) errs.push('경품은 10가지까지');
        e.prizes = list;
    }
    if (o.prizeImage.length) {
        const list = (e.prizes || (cur.prizes || []).map(p => Object.assign({}, p)));
        for (const raw of o.prizeImage) { const m = raw.match(/^(\d{1,2})=(.+)$/); if (!m) { errs.push(`--prize-image 「${raw}」: <경품 번호>=<그림 번호|none>`); continue; }
            const i = Number(m[1]) - 1; if (!list[i]) { errs.push(`--prize-image: 경품 ${m[1]} 이 없어요`); continue; }
            try { list[i].image_id = imgId(m[2]); } catch (x) { errs.push(x.message); } }
        e.prizes = list;
    }
    if (o.exclude != null) e.excludeProducts = o.exclude.split(',').map(x => x.trim()).filter(Boolean);
    if (o.coupon != null) e.coupon_text = o.coupon.trim().slice(0, 80);
    if (o.text.length) { e.texts = {}; for (const raw of o.text) { const i = raw.indexOf('='), k = i > 0 ? raw.slice(0, i).trim() : ''; if (!TEXT_KEYS.includes(k)) { errs.push(`--text 칸은 ${TEXT_KEYS.join('·')} 중 하나`); continue; } e.texts[k] = raw.slice(i + 1); } }
    for (const [flag, k] of [['hero', 'hero_image_id'], ['winner', 'winner_image_id'], ['result', 'result_image_id']]) if (o[flag] != null) { try { e[k] = imgId(o[flag]); } catch (x) { errs.push(x.message); } }
    const gc0 = cur.guide_card || {};
    if (o.card != null || o.cardTitle != null || o.cardLine.length || o.cardBtn != null || o.cardAuto) {
        const g = { enabled: gc0.enabled !== false, title: gc0.title || '', lines: gc0.lines || [], btn: gc0.btn || '', custom: !!gc0.custom };
        if (o.card != null) { if (!/^(on|off)$/.test(o.card)) errs.push('--card 는 on|off'); else g.enabled = o.card === 'on'; }
        if (o.cardTitle != null || o.cardLine.length || o.cardBtn != null) { g.custom = true; if (o.cardTitle != null) g.title = o.cardTitle.slice(0, 60); if (o.cardLine.length) { if (o.cardLine.length > 3) errs.push('카드 글은 3줄까지'); g.lines = o.cardLine.slice(0, 3).map(l => l.slice(0, 120)); } if (o.cardBtn != null) g.btn = o.cardBtn.slice(0, 30); }
        if (o.cardAuto) g.custom = false;
        e.guide_card = g;
    }
    const br0 = cur.bot_reply || {};
    if (o.bot != null || o.botFile != null || o.botAuto) {
        const b = { enabled: br0.enabled !== false, keywords: br0.keywords || [], response: br0.response || '', custom: !!br0.custom };
        if (o.bot != null) { if (!/^(on|off)$/.test(o.bot)) errs.push('--bot 는 on|off'); else b.enabled = o.bot === 'on'; }
        if (o.botFile != null) { let t = ''; try { t = readFile(o.botFile); } catch (_) { errs.push('--bot-text-file 을 못 읽었어요'); } if (t && t.trim()) { b.custom = true; b.response = t.trim().slice(0, 1500); } }
        if (o.botAuto) b.custom = false;
        e.bot_reply = b;
    }
    return { e, errs };
}
const short = (v, n = 60) => { const s = v == null || v === '' ? '(없음)' : (typeof v === 'string' ? v : JSON.stringify(v)); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
const prizeTxt = ps => (ps || []).length ? ps.map((p, i) => `${i + 1}. ${p.name} ${p.count}명${p.image_id ? ` · 그림 ${p.image_id}` : ''}`).join(' / ') : '(없음)';
// 전/후 줄
function diffRows(cur, e) {
    const rows = [], put = (f, b, a) => { if (JSON.stringify(b) !== JSON.stringify(a)) rows.push(`· ${f}: ${short(b)} → ${short(a)}`); };
    for (const [k, f] of [['title', '이름(관리용)'], ['display_title', '손님 제목'], ['start', '응모 시작'], ['end', '응모 마감'], ['announce', '발표일'], ['page_until', '내리는 날'], ['coupon_text', '쿠폰 줄']]) if (k in e) put(f, cur[k] || '', e[k]);
    if ('prizes' in e) { const b = prizeTxt(cur.prizes), a = prizeTxt(e.prizes); if (b !== a) rows.push(`· 경품: ${b} → ${a}`); }
    if ('excludeProducts' in e) put('응모 제외 품목', (cur.excludeProducts || []).join(',') || '(없음)', e.excludeProducts.join(',') || '(없음)');
    if (e.texts) for (const k of Object.keys(e.texts)) put('문구 ' + k, (cur.texts || {})[k] || '(기본)', e.texts[k] || '(기본)');
    for (const [k, f] of [['hero_image_id', '배너 그림'], ['winner_image_id', '발표 창 그림'], ['result_image_id', '결과 그림']]) if (k in e) put(f, cur[k] == null ? '(기본)' : cur[k], e[k] == null ? '(기본)' : e[k]);
    if (e.guide_card) { const g0 = cur.guide_card || {}, g = e.guide_card; put('안내 카드', `${g0.enabled !== false ? '켬' : '끔'}${g0.custom ? ' · 손으로 쓴 글' : ' · 자동 글'}`, `${g.enabled ? '켬' : '끔'}${g.custom ? ' · 손으로 쓴 글' : ' · 자동 글'}`); }
    if (e.bot_reply) { const b0 = cur.bot_reply || {}, b = e.bot_reply; put('봇 답(#59)', `${b0.enabled !== false ? '켬' : '끔'}${b0.custom ? ' · 손으로 쓴 글' : ' · 자동 글'}`, `${b.enabled ? '켬' : '끔'}${b.custom ? ' · 손으로 쓴 글' : ' · 자동 글'}`); }
    return rows;
}
// 11/23~27 교훈 경고
function warnsOf(after, state) {
    const w = [], u = untilOf(after);
    if (isDate(after.start) && isDate(after.end) && after.start > after.end) w.push('🔴 응모 시작이 마감보다 뒤예요');
    if (isDate(after.end) && isDate(after.announce) && after.end > after.announce) w.push('🔴 발표일이 응모 마감보다 앞이에요');
    if (isDate(after.end) && isDate(u) && u > after.end && (after.guide_card || {}).enabled !== false) w.push(`⚠ 알림톡 안내 카드는 내리는 날(${u})까지 손님에게 보여요 — 응모 마감(${after.end}) 뒤 주문 손님도 봄(11/27 교훈) · 마감일에 「event.js apply … --card off」(end-plan 이 알려 줌)`);
    if (!isDate(after.page_until) && isDate(after.announce)) w.push(`ⓘ 내리는 날을 비워 두면 발표일 + 3일(${addDays(after.announce, 3)})로 계산돼요`);
    if ((after.bot_reply || {}).custom) w.push('⚠ 봇 답이 손으로 쓴 글이에요 — 종료·발표 상태가 바뀌어도 저절로 안 바뀜(자동 글로 = --bot-auto) · 새 안내 문장은 대표 글자 확인 뒤만');
    if (state === 'live' || state === 'published') w.push('ⓘ 열린 회차라 저장하면 손님 페이지·안내 카드·봇 답(#59)이 바로 바뀌어요');
    return w;
}
const cnt = (d, k) => d && d.counts && d.counts[k] != null ? d.counts[k] : ((d && d[k]) || []).length;   // 창구 응답은 건수만(counts)
const busyOf = s => { const e = s.db.event || {}; return s.state === 'live' || s.state === 'published' || e.live_mode === 'scheduled' || cnt(s.db, 'orders') > 0 || (cnt(s.db, 'winners') > 0 && !e.published); };
const mergeE = (cur, e) => { const a = JSON.parse(JSON.stringify(cur)); for (const k of Object.keys(e)) { if (k === 'texts') a.texts = Object.assign({}, a.texts || {}, e.texts); else a[k] = e[k]; } return a; };

async function main(argv, deps) {
    deps = deps || {};
    const out = deps.out || (o => console.log(JSON.stringify(o, null, 1)));
    const api = makeApi(deps), readFile = deps.readFile || (p => fs.readFileSync(p, 'utf8'));
    const cmd = argv[0], { o, rest } = parse(argv.slice(1));
    const oid = v => { const n = parseInt(v, 10); if (!(n > 0)) throw new Error('지시 id 가 필요해요(누가 시켰는지 기록)'); return n; };
    const by = async id => { if (!id || !deps.pool) return o.by || ''; try { const r = await deps.pool.query(`SELECT created_by FROM pending_orders WHERE id = $1`, [id]); return ((r.rows[0] || {}).created_by || '') + ' #' + id; } catch (_) { return '#' + id; } };
    const handover = async (id, item) => { try { const r = await (deps.handover || require('./handover.js').add)(deps.pool, id, item); return (r && r.ref) || null; } catch (e) { return '못 적음(직접 handover.js add): ' + String(e && e.message || e).slice(0, 100); } };
    const state = async () => { const s = await api('GET', '/state'); if (!s.ok) throw new Error('지금 회차를 못 읽었어요: ' + s.error); return s; };
    const head = s => { const e = s.db.event; return [`회차 = ${s.db && s.db.updatedAt ? '현재' : '(저장 전 기본값)'} · ${STATE_KO[s.state] || s.state} · ${e.display_title || e.title}`, `응모 ${e.start || '?'} ~ ${e.end || '?'} · 발표 ${e.announce || '?'} · 내리는 날 ${untilOf(e) || '?'}`, `경품: ${prizeTxt(e.prizes)}`, `응모 제외: ${(e.excludeProducts || []).join(', ') || '(없음)'} · 접수 ${cnt(s.db, 'orders')}건 · 당첨 ${cnt(s.db, 'winners')}명${e.published ? ' · 발표함' : ''}`, s.checklist && s.checklist.missing.length ? `열기 전 빠진 칸: ${s.checklist.missing.join(' · ')}` : '열기 준비 = 다 됨']; };

    if (cmd === 'show') {
        const s = await state(), pv = await api('POST', '/bot-preview', { event: {} });
        return out({ ok: true, state: s.state, updatedAt: s.db.updatedAt, missing: (s.checklist || {}).missing || [], card: ['━━━ 이벤트 관리 지금 ━━━'].concat(head(s), pv.ok ? [`안내 카드(${pv.card.enabled ? '켬' : '끔'}${pv.card.custom ? ' · 손으로 쓴 글' : ''}): ${pv.card.title} / ${pv.card.lines.join(' / ')}`, `봇 답 #59(${pv.bot.enabled ? '켬' : '끔'}${pv.bot.custom ? ' · 손으로 쓴 글' : ''}): ${short(pv.bot.text.replace(/\n+/g, ' '), 160)}`] : ['(카드·봇 미리 보기 못 읽음)']).join('\n'), note: '바꾸기 = plan <칸…> → 되묻기 → apply <지시 id> <같은 칸…> --expect ' + s.db.updatedAt });
    }
    if (cmd === 'rounds') { const r = await api('GET', '/rounds'); if (!r.ok) throw new Error(r.error); return out({ ok: true, table: (r.rounds || []).map(x => `${x.id}${x.is_current ? ' (현재)' : ''} · ${x.title} · ${x.start || '?'}~${x.end || '?'} · ${STATE_KO[x.state] || x.state} · 접수 ${x.orders} · 당첨 ${x.winners}`).join('\n'), note: '복사 = copy <지시 id> --from <회차 id>' }); }
    if (cmd === 'products') { const r = await api('GET', '/products'); if (!r.ok) throw new Error(r.error); return out({ ok: true, groups: (r.groups || []).map(g => `${g.name}${g.selling ? '' : '(판매 안 함)'}`).join(', '), note: '응모 제외 = plan --exclude "<묶음 이름,…>"' }); }
    if (cmd === 'preview') { const r = await api('GET', '/preview-key'); if (!r.ok) throw new Error(r.error); return out({ ok: true, url: String((deps.env || process.env).EVENT_DESK_API || 'https://event.akkome.com').replace(/\/+$/, '') + r.url, expires_at: r.expires_at, note: '1시간 동안 준비 중 회차도 손님 화면 그대로 볼 수 있는 주소 — 직원에게만' }); }

    if (cmd === 'plan' || cmd === 'apply') {
        const id = cmd === 'apply' ? oid(rest[0]) : null;
        const s = await state(), cur = s.db.event;
        const { e, errs } = buildPatch(o, cur, readFile);
        if (errs.length) return out({ ok: false, stopped: true, stops: errs, note: '보낸 것 없음' });
        if (!Object.keys(e).length) throw new Error('바꿀 칸을 주세요(머리 주석) — 지금 값은 show');
        const rows = diffRows(cur, e);
        if (!rows.length) return out({ ok: false, stopped: true, stops: ['지금 값과 같아요'], note: '보낸 것 없음' });
        const after = mergeE(cur, e), warns = warnsOf(after, s.state), pv = await api('POST', '/bot-preview', { event: e });
        const red = warns.filter(w => w.startsWith('🔴'));
        const card = ['━━━ 이벤트 고치기 ' + (cmd === 'plan' ? '계획(아직 안 바꿈)' : '') + ' ━━━', `지금 = ${STATE_KO[s.state] || s.state} · ${cur.display_title || cur.title}`].concat(rows, warns, pv.ok ? [`바뀐 뒤 안내 카드(${pv.card.enabled ? '켬' : '끔'}): ${pv.card.title} / ${pv.card.lines.join(' / ')}${pv.card.dropped.length ? ` · 뺀 줄(할인·쿠폰·금액 글자) ${pv.card.dropped.length}` : ''}`, `바뀐 뒤 봇 답 #59: ${short(pv.bot.text.replace(/\n+/g, ' '), 200)}`] : []).join('\n');
        if (cmd === 'plan') return out({ ok: !red.length, can_apply: !red.length, expect: s.db.updatedAt, patch: e, card, next: `apply <지시 id> ${argv.slice(1).join(' ')} --expect ${s.db.updatedAt}` });
        if (red.length) return out({ ok: false, stopped: true, stops: red, card, note: '보낸 것 없음' });
        if (!o.expect) throw new Error('--expect <plan 의 updatedAt> 를 주세요(되묻기에 보여 준 값 그대로 · 그 사이 바뀌면 멈추게)');
        if (o.expect !== String(s.db.updatedAt)) return out({ ok: false, stopped: true, stops: [`되묻기 뒤 이벤트 설정이 또 바뀌었어요(${o.expect} → ${s.db.updatedAt}) — plan 부터 다시`], note: '보낸 것 없음' });
        const before = {}; for (const k of Object.keys(e)) before[k] = k === 'texts' ? Object.fromEntries(Object.keys(e.texts).map(t => [t, (cur.texts || {})[t] || ''])) : (cur[k] === undefined ? null : JSON.parse(JSON.stringify(cur[k])));
        const r = await api('POST', '/event', { event: e, base_updated_at: s.db.updatedAt }, await by(id));
        if (!r.ok) return out({ ok: false, error: /내리는 날을 지난 날짜/.test(String(r.error || '')) ? '진행 중 이벤트는 내리는 날을 지난 날짜로 못 바꿔요 — 내리려면 live --mode down' : r.error === 'DESK_LOCKED_FIELDS' || (r.fields && r.fields.length) ?'열렸거나 응모·추첨이 있는 회차라 응모 기간·발표일·경품·응모 제외 품목은 창구가 못 바꿔요 — 이벤트 관리 화면에서(바꿀 수 있는 것 = 문구·안내 카드·봇 글·그림·내리는 날)' : r.status === 409 ? '그 사이 다른 곳에서 저장했어요(STALE) — plan 부터 다시' : r.error, fields: r.fields, note: '바뀐 것 없음' });
        const file = path.join(BK_DIR(), `event-${Date.now()}-${id}.json`);
        (deps.mkdir || (d => fs.mkdirSync(d, { recursive: true })))(BK_DIR());
        (deps.writeFile || fs.writeFileSync)(file, JSON.stringify({ at: new Date().toISOString(), order_id: id, before, patch: e, after_updated_at: r.db.updatedAt }, null, 1));
        const ho = await handover(id, { what: ('이벤트 관리 고침: ' + rows.map(x => x.replace(/^· /, '').split(':')[0]).join(' · ')).slice(0, 380), where: '이벤트 관리(lucky_events 현재 회차)', before: rows.map(x => x.split(' → ')[0].replace(/^· /, '')).join(' / ').slice(0, 380), after: rows.map(x => x.split(':')[0].replace(/^· /, '') + ' → ' + (x.split(' → ')[1] || '')).join(' / ').slice(0, 380), backup: file, revert: 'node scripts/desk/event.js revert <지시 id>', left: r.synced && (r.synced.card || r.synced.bot) ? '' : (r.state === 'live' || r.state === 'published' ? '카드·봇 동기화 확인 필요' : '준비 중 회차 = 열 때 카드·봇이 켜짐') });
        return out({ ok: true, state: r.state, updatedAt: r.db.updatedAt, synced: r.synced || null, missing: (r.checklist || {}).missing || [], backup_file: file, handover: ho,
            card: ['━━━ 이벤트 고치기 결과 ━━━'].concat(rows, [`상태 = ${STATE_KO[r.state] || r.state}${r.synced && (r.synced.card || r.synced.bot) ? ' · 안내 카드·봇 답 같이 바뀜' : ''}`, (r.checklist || {}).missing && r.checklist.missing.length ? `열기 전 빠진 칸: ${r.checklist.missing.join(' · ')}` : '열기 준비 = 다 됨', '되돌리기: node scripts/desk/event.js revert <지시 id>']).join('\n') });
    }
    if (cmd === 'revert') {
        const id = oid(rest[0]), dir = BK_DIR();
        const list = (deps.readdir || (d => { try { return fs.readdirSync(d); } catch (_) { return []; } }))(dir).filter(f => /^event-\d+-\d+\.json$/.test(f)).sort();
        if (!list.length) throw new Error('이 도구로 바꾼 기록(보관 파일)이 없어요');
        const last = list[list.length - 1], rec = JSON.parse(readFile(path.join(dir, last)));
        const s = await state();
        if (String(s.db.updatedAt) !== String(rec.after_updated_at) && !o.force) return out({ ok: false, stopped: true, stops: [`그 뒤 이벤트 설정이 또 바뀌었어요(이 도구가 바꾼 뒤 ${rec.after_updated_at} · 지금 ${s.db.updatedAt}) — 되돌리지 않아요(덮으려면 되묻기 뒤 --force)`], note: '바꾼 것 없음' });
        const e = JSON.parse(JSON.stringify(rec.before));
        if (e.texts) for (const k of Object.keys(e.texts)) if (!e.texts[k]) e.texts[k] = '';
        const r = await api('POST', '/event', { event: e, base_updated_at: s.db.updatedAt }, await by(id));
        if (!r.ok) return out({ ok: false, error: r.status === 409 ? '그 사이 다른 곳에서 저장했어요(STALE) — 다시' : r.error, note: '바뀐 것 없음' });
        (deps.rename || fs.renameSync)(path.join(dir, last), path.join(dir, last.replace(/\.json$/, '.reverted.json')));
        const ho = await handover(id, { what: `이벤트 관리 되돌림(지시 ${rec.order_id} 고침)`, where: '이벤트 관리', before: '지시 ' + rec.order_id + ' 뒤 값', after: '그 전 값', backup: last, revert: '-', left: '' });
        return out({ ok: true, state: r.state, updatedAt: r.db.updatedAt, handover: ho, note: `지시 ${rec.order_id} 로 바꾼 칸을 그 전 값으로 되돌렸어요` });
    }
    if (cmd === 'live') {
        const id = oid(rest[0]), mode = String(o.mode || '');
        if (!MODE_KO[mode]) throw new Error('--mode live|scheduled|down|draft');
        const s = await state();
        if (!o.expect) return out({ ok: true, plan: true, mode, expect: s.db.updatedAt, card: ['━━━ 이벤트 ' + MODE_KO[mode] + ' 계획(아직 안 바꿈) ━━━'].concat(head(s), mode === 'live' || mode === 'scheduled' ? [(s.checklist || {}).ready ? '열기 준비 = 다 됨' : '🔴 빠진 칸이 있어 서버가 거절해요: ' + ((s.checklist || {}).missing || []).join(' · '), '열면 손님 페이지 · 알림톡 [맛있게 드시는 법] 버튼 /guide 맨 위 카드 · 봇 답 #59 가 같이 켜져요'] : mode === 'down' ? ['내리면 손님 페이지 「끝났어요」 · 카드·봇 꺼짐' + (isDate(s.db.event.page_until) ? '' : ' · 내리는 날 = 오늘로 적힘')] : ['준비 중으로 = 손님 페이지 「준비 중」 · 카드·봇 꺼짐']).concat((mode === 'down' || mode === 'draft') && busyOf(s) ? ['🔴 지금 열려 있는(진행 중) 이벤트를 내려요 = 손님 페이지·안내 카드·봇 답이 꺼져요 — 되묻기 뒤 실행 때 --live-ok 를 붙여요'] : []).join('\n'), next: `live <지시 id> --mode ${mode} --expect ${s.db.updatedAt}${(mode === 'down' || mode === 'draft') && busyOf(s) ? ' --live-ok' : ''}` });
        if (o.expect !== String(s.db.updatedAt)) return out({ ok: false, stopped: true, stops: [`되묻기 뒤 이벤트 설정이 또 바뀌었어요 — live 계획부터 다시`], note: '바꾼 것 없음' });
        const r = await api('POST', '/go-live', Object.assign({ mode }, o.liveOk ? { live_down_ok: 'LIVE' } : {}), await by(id));
        if (!r.ok) return out({ ok: false, error: r.error === 'NOT_READY' ? '빠진 칸이 있어 못 열어요: ' + (r.missing || []).join(' · ') : r.status === 409 && (mode === 'down' || mode === 'draft') ? '진행 중인 이벤트라 내리려면 되묻기 뒤 --live-ok 를 붙여야 해요' : r.error, missing: r.missing, note: '바뀐 것 없음' });
        const ho = await handover(id, { what: `이벤트 ${MODE_KO[mode]}`, where: '이벤트 관리', before: STATE_KO[s.state] || s.state, after: STATE_KO[r.state] || r.state, backup: '-', revert: mode === 'live' || mode === 'scheduled' ? 'node scripts/desk/event.js live <지시 id> --mode draft --expect <updatedAt>' : 'live --mode live(되묻기 뒤)', left: '' });
        return out({ ok: true, state: r.state, updatedAt: r.db.updatedAt, synced: r.synced || null, handover: ho, card: `이벤트 ${MODE_KO[mode]} — 지금 ${STATE_KO[r.state] || r.state}${r.synced && (r.synced.card || r.synced.bot) ? ' · 안내 카드·봇 답 같이 바뀜' : ''}` });
    }
    if (cmd === 'copy' || cmd === 'new') {
        const id = oid(rest[0]);
        const r = cmd === 'copy' ? await api('POST', '/copy-round', Object.assign({ from_id: Number(o.from) }, o.title ? { title: o.title } : {}), await by(id)) : await api('POST', '/new-round', Object.assign({ confirm: 'NEW' }, o.title ? { title: o.title } : {}), await by(id));
        if (!r.ok) return out({ ok: false, error: r.error === 'LIVE' || r.error === 'LIVE_ROUND' ? '진행 중 회차(열림·예약·응모 있음·발표 전 당첨)가 있어요 — 그 회차를 닫는 일은 이벤트 관리 화면에서 두 번 확인하고 해요' : r.error, note: '바뀐 것 없음' });
        const ho = await handover(id, { what: cmd === 'copy' ? `이벤트 회차 ${o.from} 을 새 초안으로 복사` : '이벤트 새 회차(초안)', where: '이벤트 관리', before: '-', after: '새 회차 ' + (r.id || '') + ' · 준비 중', backup: '옛 회차는 보관(지우지 않음)', revert: '-', left: '날짜·경품 넣기 → 열기' });
        return out({ ok: true, round_id: r.id || null, state: r.state, updatedAt: r.db && r.db.updatedAt, missing: (r.checklist || {}).missing || [], handover: ho, note: '새 초안(손님에게 안 보임) — 날짜·경품을 plan/apply 로 넣고 live 로 열기' });
    }
    if (cmd === 'asset') {
        const id = oid(rest[0]);
        if (!SLOTS.includes(o.slot || '')) throw new Error('--slot hero|winner|result|prize|brand');
        const buf = (deps.readBin || fs.readFileSync)(o.file), ext = String(o.file || '').toLowerCase().split('.').pop();
        const mime = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' }[ext];
        if (!mime) throw new Error('그림은 png·jpg·webp');
        if (buf.length > 1.5 * 1024 * 1024) throw new Error('그림은 1.5MB 까지(webp 로 줄여 주세요)');
        const r = await api('POST', '/assets', { slot: o.slot, mime, data: buf.toString('base64'), label: o.label || path.basename(o.file), source: 'desk' }, await by(id));
        if (!r.ok) return out({ ok: false, error: r.error, note: '올린 것 없음' });
        return out({ ok: true, asset_id: r.asset.id, url: r.asset.url, note: `그림 번호 ${r.asset.id} — 넣기 = plan --${o.slot === 'prize' ? 'prize-image <경품 번호>=' + r.asset.id : o.slot + '-image ' + r.asset.id}` });
    }
    if (cmd === 'end-plan') {
        const s = await state(), e = s.db.event, pool = deps.pool;
        const L = ['━━━ 이벤트 종료 때 할 일(읽기만 · 각 줄은 따로 되묻기) ━━━'].concat(head(s));
        L.push(`1. 응모 마감(${e.end || '?'}) 지나면 = 안내 카드 끄기: event.js apply <지시 id> --card off --expect <updatedAt>(카드는 응모 대상 손님만 · 11/27 교훈)`);
        L.push(`2. 발표(${e.announce || '?'}) = 화면에서 추첨 → 발표(창구 안 함) · 봇 답 #59 가 ${(e.bot_reply || {}).custom ? '손으로 쓴 글이라 저절로 안 바뀜 → --bot-auto 또는 새 글(대표 확인)' : '자동 글이라 발표 상태로 저절로 바뀜'}`);
        L.push(`3. 내리는 날(${untilOf(e) || '?'}) = 서버가 저절로 내림(1시간 틱) · 일찍 내리려면 event.js live <지시 id> --mode down`);
        if (pool) {
            const q = async (sql, p) => { try { return (await pool.query(sql, p)).rows; } catch (_) { return []; } };
            const t = (await q(`SELECT value FROM agent_office_config WHERE key = 'notify_name_tail'`))[0];
            if (t && t.value) L.push(`4. 쿠팡 발송 문자 맨 위 줄(notify_name_tail) = until ${t.value.until || '?'} — 응모 대상 마지막 발송일보다 뒤면 줄이기(총괄 · 설정)`);
            const gc = (await q(`SELECT value FROM agent_office_config WHERE key = 'guide_event_card'`))[0];
            if (gc && gc.value) L.push(`5. /guide 카드 지금 = ${gc.value.enabled ? '켬' : '끔'} · 끝 ${gc.value.end || '?'}(이벤트 관리가 씀 · 손으로 고치지 않음)`);
            const words = ['이벤트', '추첨', '1+1', '증정', '행사', String(e.display_title || e.title || '').slice(0, 10)].filter(Boolean);
            const like = words.map((_, i) => `knowledge ILIKE $${i + 1}`).join(' OR ');
            const sk = await q(`SELECT id, label, start_md, end_md FROM product_season_knowledge WHERE deleted_at IS NULL AND enabled = true AND (${like}) ORDER BY id`, words.map(w => '%' + w + '%'));
            if (sk.length) L.push('6. 켜져 있는 시기 지식 중 이벤트 낱말 든 줄 = ' + sk.map(x => `#${x.id} ${x.label}(${x.start_md}~${x.end_md})`).join(' · ') + ' — 끝나면 끄기(MM-DD 라 내년에 다시 켜짐)');
            const sc = await q(`SELECT scenario_no, name FROM inquiry_scenarios WHERE deleted_at IS NULL AND enabled = true AND scenario_no <> 59 AND (${words.map((_, i) => `response ILIKE $${i + 1}`).join(' OR ')}) ORDER BY scenario_no`, words.map(w => '%' + w + '%'));
            if (sc.length) L.push('7. 켜져 있는 시나리오 중 이벤트 낱말 든 것 = ' + sc.map(x => `#${x.scenario_no} ${x.name}`).join(' · ') + ' — 행사 문구면 끄거나 고치기(scenario-edit.js)');
        }
        L.push('8. 그 밖 = 카카오 카나나 「행사 기간」 답변 · 상세 행사 덩이 · 행사 옵션(있으면) — 각 도구로');
        return out({ ok: true, card: L.join('\n'), note: '읽기만 — 바꾼 것 없음' });
    }
    throw new Error('명령: show · plan · apply · revert · live · copy · new · asset · rounds · products · preview · end-plan');
}
module.exports = { main, parse, buildPatch, diffRows, warnsOf, makeApi, untilOf };
if (require.main === module) {
    let pool = null; try { pool = require('./_db').pool; } catch (_) { pool = null; }
    main(process.argv.slice(2), { pool }).catch(e => { console.log(JSON.stringify({ ok: false, error: e.message }, null, 1)); process.exitCode = 1; }).finally(() => { if (pool) pool.end().catch(() => {}); });
}
