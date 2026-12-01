// #1334-D2(대표 12/1) 창구용 — 자사몰(카페24) 기존 상품에 품목(옵션값) 더하기 · API 로 안 되는 [품목추가]만 나스 VM 어사이드가 누름(scripts/vm/c24-option-add.js)
//   node scripts/desk/mall-option-add.js plan <상품> "<네이버 옵션 글자>" […3개까지]                    지금 품목·더할 줄(추가금 = 네이버 결제가 − 기본가) 카드 + check(쓰기 0)
//   node scripts/desk/mall-option-add.js plan c120 --test "<글자>=<추가금>" …                           시험 상품(설정 cafe24_test_products · 진열·판매 F)만
//   node scripts/desk/mall-option-add.js request <지시 id> --check <plan 의 check> <plan 과 같은 인자>    다시 읽어 같으면 VM 지시를 만듦(평일 08:30~10:30 안 함)
//   node scripts/desk/mall-option-add.js wait <VM 지시 id>                                            VM 이 끝날 때까지 기다림(12분까지)
//   node scripts/desk/mall-option-add.js verify <VM 지시 id> <지시 id>                                 API 로 판정(옛 품목 그대로 + 새 줄 F/F + 상품·모바일 설명·이름·기본가 같음) → 인수인계 한 줄 → 다음 안내
//   node scripts/desk/mall-option-add.js restore <VM 지시 id> <지시 id> [--go]                         request 때 보관한 원문과 지금을 견줘 다른 칸만 되돌림(--go 없으면 보기만) — 상품·모바일 설명 · 옛 품목 추가금·진열·판매 · 재고사용·품절표시(재고 수량은 팔려서 달라지므로 안 되돌림 · 값만 보여 줌)
//   보관 = ~/.akkome/mall-option-backup/<파일>(설명 원문·품목 전부·재고 칸) · 새로 생긴 줄은 지우지 않음
//   <상품> = 네이버 상품번호 또는 c109(동기화 연결표에 있는 상품만) · 옵션 글자 = 네이버 옵션 글자 그대로(n1 · n2)
//   더한 줄은 진열 F·판매 F 로만 생김 → 여는 것은 mall-product.js after-add · 지우기는 없음(안 보이게 둠)
'use strict';
const crypto = require('crypto'), path = require('path'), fs = require('fs'), os = require('os');
const J = require('../vm/c24-option-add.js');
const nrm = s => String(s || '').normalize('NFC').replace(/\s+/g, ' ').trim(), noNum = s => nrm(s).replace(/^\d+\.\s*/, '');
const nText = o => (o.n1 && o.n2) ? `${o.n1} · ${o.n2}` : (o.n2 || o.n1 || '');
const won = n => Number(n).toLocaleString('ko-KR');
const sha = s => crypto.createHash('sha256').update(String(s == null ? '' : s)).digest('hex');
const TEXT_OK = /^[가-힣A-Za-z0-9 ().·\-+/%★:~&_]{1,100}$/;   // 카페24 옵션값이 나뉘거나 깨지는 글자(쉼표·따옴표·부등호·역슬래시·줄바꿈 등)는 안 받음
const busy = now => { const d = new Date(now + 9 * 3600e3), m = d.getUTCHours() * 60 + d.getUTCMinutes(), w = d.getUTCDay(); return w >= 1 && w <= 5 && m >= 510 && m < 630; };

// 러너 한 번 — 요청 줄이 한 칸이라 남의 요청이 비워질 때까지 기다리고, 결과에 raw_req(서버 v5.9.870 뒤)가 있으면 내 요청의 답인지 대조(없으면 종전 = 상품 번호·코드 대조만)
const BKDIR = process.env.MALL_OPT_BACKUP_DIR || path.join(os.homedir(), '.akkome', 'mall-option-backup');
async function send(M, req) {
    for (let i = 0; i < 36; i++) { if (!(await M.cfgGet('cafe24_product_request'))) break; if (i === 35) throw new Error('카페24 러너가 다른 요청을 3분째 들고 있어요 — 잠시 뒤 다시'); await M.sleep(5000); }
    const tag = 'oa' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8), r = await M.c24({ ...req, tag }), q = r && r.raw_req;
    if (q && (String(q.method) !== req.method || String(q.path) !== req.path || q.tag !== tag)) { const e = new Error(`카페24 러너에서 다른 요청의 답이 섞여 왔어요(${q.method} ${String(q.path).slice(0, 60)})` + (req.method === 'GET' ? ' — 잠시 뒤 다시' : ' — 내 요청이 실행됐는지 모릅니다 · 다시 실행하지 말고 총괄에게')); e.mixed = true; throw e; }
    return r;
}
async function readProduct(M, cno) {   // 상품 + 품목(옵션 묶음 수까지) — 읽기만
    const pr = await send(M, { action: 'raw', method: 'GET', path: `/api/v2/admin/products/${cno}`, query: { fields: 'product_no,product_name,price,selling,display,description,mobile_description' } });
    if (!M.c24Ok(pr)) throw new Error(`카페24 c${cno} 조회 실패: ` + JSON.stringify(pr).slice(0, 160));
    const p = pr.raw.data && pr.raw.data.product;
    if (!p || Number(p.product_no) !== Number(cno)) throw new Error('카페24 응답이 다른 상품이에요(다른 도구와 겹침) — 잠시 뒤 다시');
    const vr = await send(M, { action: 'raw', method: 'GET', path: `/api/v2/admin/products/${cno}/variants`, query: { limit: 100 } });
    if (!M.c24Ok(vr) || !Array.isArray(vr.raw.data && vr.raw.data.variants)) throw new Error(`카페24 c${cno} 품목 조회 실패(다른 도구와 겹쳤을 수 있음) — 잠시 뒤 다시`);
    const vs = vr.raw.data.variants, head = (vs[0] && String(vs[0].variant_code).slice(0, 8)) || '';
    if (vs.some(v => String(v.variant_code).slice(0, 8) !== head)) throw new Error('카페24 품목 응답이 섞였어요 — 잠시 뒤 다시');
    return { cno: Number(cno), name: String(p.product_name || ''), base: Math.round(Number(p.price)), selling: p.selling, display: p.display, desc: sha(p.description), mdesc: sha(p.mobile_description), groups: Math.max(0, ...vs.map(v => (v.options || []).length)), head, raw: { product: p, variants: vs },
        inv: Object.fromEntries(vs.map(v => [String(v.variant_code), { use: v.use_inventory == null ? null : v.use_inventory, sold: v.display_soldout == null ? null : v.display_soldout, qty: v.quantity == null ? null : Number(v.quantity) }])),   // 재고 칸 = 품목 목록에 같이 옴(공식 문서 「상품 품목 목록 조회」 12/1 확인)
        vars: vs.map(v => ({ code: String(v.variant_code), text: (v.options || []).map(o => o.value).join(' / '), add: Math.round(Number(v.additional_amount)), display: v.display, selling: v.selling })) };
}
function parse(args) {
    const a = args.slice(), o = { test: false }; let i = a.indexOf('--test'); if (i >= 0) { o.test = true; a.splice(i, 1); }
    i = a.indexOf('--check'); if (i >= 0) { o.check = a[i + 1]; a.splice(i, 2); }
    return { o, rest: a };
}
async function makePlan(M, arg, texts, test) {
    const s = String(arg || '').trim(), stops = [], warns = [], map = ((await M.cfgGet('cafe24_sync_map')) || {}).map || {};
    let nno = null, cno = null;
    if (test) {
        const tp = (((await M.cfgGet('cafe24_test_products')) || {}).products || []).map(p => String(p.product_no));
        if (!/^c\d+$/i.test(s) || !tp.includes(s.slice(1))) throw new Error('--test 는 시험 상품(설정 cafe24_test_products)만 돼요');
        cno = Number(s.slice(1));
    } else {
        if (/^\d{9,}$/.test(s)) nno = s; else if (/^c\d+$/i.test(s)) nno = (Object.entries(map).find(([, m]) => String(m.c24) === s.slice(1)) || [])[0];
        if (!nno || !map[nno]) throw new Error('자사몰과 연결된 상품이 아니에요(동기화 연결표에 없음): ' + s);
        cno = Number(map[nno].c24);
    }
    if (!texts.length || texts.length > J.MAX_NEW) throw new Error(`더할 옵션은 1~${J.MAX_NEW}개예요`);
    const c = await readProduct(M, cno);
    if (!c.vars.length) stops.push('이 상품엔 품목이 없어요(옵션을 처음 만드는 것은 관리자 화면)');
    if (c.groups !== 1) stops.push(`옵션 묶음이 ${c.groups}개예요 — 묶음 하나짜리 상품만 돼요`);
    if (c.vars.length >= 100) stops.push('품목이 100개 넘어 다 못 읽었을 수 있어요 — 관리자 화면에서');
    // #1334-D7 실측(c120): [상품수정]을 누르면 빈 설명 칸이 <p><br></p> 로 저장됨 → 모바일 칸이 빈 상품은 모바일 상세가 빈 화면이 될 수 있어 멈춤
    for (const [k, n] of [['description', '상품 설명'], ['mobile_description', '모바일 상품 설명']]) if (!String(c.raw.product[k] == null ? '' : c.raw.product[k]).trim()) (test ? warns : stops).push(`${n}이 빈칸이에요 — 저장하면 카페24가 빈 줄을 넣어 바뀌어요(총괄에게)`);
    if (test && (c.display !== 'F' || c.selling !== 'F')) stops.push('시험 상품이 진열·판매 F 가 아니에요');
    const add = [], rows = [];
    let nv = null;
    if (!test) {
        nv = (await M.naverLive([nno]))[nno];
        const usable = (nv.opts || []).filter(x => x.usable);
        if (!usable.length) stops.push('네이버에 판매 중인 옵션이 없어요');
        else { const base = nv.discPrice + Math.min(...usable.map(x => x.price)); if (base !== c.base) stops.push(`기본가가 네이버와 달라요(${won(c.base)} ≠ ${won(base)}) — 먼저 mall-price.js apply`); }
        for (const raw of texts) {
            const t = nrm(raw), hit = usable.filter(x => nrm(nText(x)) === t);
            if (hit.length !== 1) { stops.push(`네이버에서 지금 파는 옵션 중 「${t}」와 글자가 같은 것이 ${hit.length}개예요(네이버 글자 그대로)`); continue; }
            const pay = nv.discPrice + hit[0].price, amt = pay - c.base;
            if (amt < 0) stops.push(`「${t}」는 기본가보다 싸요(추가금 ${won(amt)}) — 먼저 기본가부터`);
            else { add.push({ text: t, add: amt }); rows.push(`${t} · 네이버 ${won(pay)}원 · 추가금 ${won(amt)}`); }
            if (Number(hit[0].stock) === 0) warns.push(`「${t}」 네이버 재고 0 — 더해도 after-add 가 열지 않아요`);
        }
    } else for (const raw of texts) { const m = /^(.+)=(\d{1,6})$/.exec(raw); if (!m) { stops.push('--test 는 "글자=추가금" 꼴이에요: ' + raw); continue; } add.push({ text: nrm(m[1]), add: Number(m[2]) }); rows.push(`${nrm(m[1])} · 추가금 ${won(m[2])}(시험)`); }
    for (const a of add) {
        if (!TEXT_OK.test(a.text)) stops.push(`「${a.text}」 에 카페24 옵션값으로 못 쓰는 글자가 있어요`);
        if (c.vars.some(v => noNum(v.text) === noNum(a.text))) stops.push(`「${a.text}」 품목이 카페24에 이미 있어요(미노출이면 mall-product.js after-add 로 여세요)`);
    }
    if (new Set(add.map(a => noNum(a.text))).size !== add.length) stops.push('같은 글자를 두 번 주셨어요');
    const plan = { cno, name: c.name, vars: c.vars, add }, keep = { base: c.base, desc: c.desc, mdesc: c.mdesc, selling: c.selling, display: c.display, head: c.head };
    const inv = c.inv, invKey = Object.keys(inv).map(k => [k, inv[k].use, inv[k].sold]);
    if (c.vars.length && Object.values(inv).some(x => !/^[TF]$/.test(String(x.use)) || !/^[TF]$/.test(String(x.sold)))) stops.push('품목 재고 칸(재고사용·품절표시)을 못 읽었어요 — 보관·대조를 못 하니 멈춤(총괄에게)');
    if (!stops.length) stops.push(...J.checkPlan(plan).map(x => 'plan 검사: ' + x));
    return { nno, cno, plan, keep, inv, raw: c.raw, stops, warns, check: sha(JSON.stringify([nno, plan, keep, invKey])).slice(0, 10),
        card: `━━━ 자사몰 품목 추가 계획(아직 안 누름) ━━━\n상품: ${c.name}(c${cno}${nno ? ' · 네이버 ' + nno : ' · 시험 상품'}) · 지금 품목 ${c.vars.length}개 · 기본가 ${won(c.base)}원\n` + rows.map(r => '＋ ' + r).join('\n') + (warns.length ? '\n' + warns.map(w => '⚠ ' + w).join('\n') : '') + '\n옛 품목 코드·추가금·진열·판매·상품 설명은 그대로 · 새 줄은 진열 F·판매 F(손님에게 안 보임)\n나스 VM 이 카페24 관리자에서 [상품수정]을 한 번 눌러요(5~10분) · 되돌리기 = 새 줄을 안 보이게 둠(삭제 없음)' + (test ? '' : '\n이대로 더할까요?') };
}
async function plan(M, args) {
    const { o, rest } = parse(args), P = await makePlan(M, rest[0], rest.slice(1), o.test);
    if (P.stops.length) return { ok: false, stopped: true, stops: P.stops, note: '누른 것 없음 — 멈춘 글 그대로 전하기' };
    const vj = (await M.cfgGet('vm_jobs')) || {};
    return { ok: true, check: P.check, codes: P.plan.vars.map(v => v.code), card: P.card, warnings: P.warns, ...(vj.c24_option_add === true ? {} : { off: 'VM 품목 추가가 꺼져 있어요(설정 vm_jobs) — request 는 안 돼요 · 총괄에게' }), next: `되묻기 → request <지시 id> --check ${P.check} (같은 인자)` };
}
async function request(M, args, now, add) {
    const { o, rest } = parse(args), orderId = parseInt(rest[0], 10);
    if (!/^\d{1,9}$/.test(String(rest[0] || '')) || !(orderId > 0)) throw new Error('사용: request <지시 id> --check <값> <plan 과 같은 인자>');
    if (!/^[0-9a-f]{10}$/.test(String(o.check || ''))) throw new Error('plan 이 준 --check 값을 주세요(먼저 plan → 되묻기)');
    const no = stops => ({ ok: false, stopped: true, stops, note: 'VM 지시를 만들지 않았어요 — 누른 것 없음' });
    if (busy(now)) return no(['평일 08:30~10:30(발송 직전)엔 하지 않아요 — 10:30 뒤에 같은 명령으로']);
    const vj = (await M.cfgGet('vm_jobs')) || {};
    if (vj.c24_option_add !== true) return no(['VM 품목 추가가 꺼져 있어요(설정 vm_jobs) — 총괄에게']);
    const od = (await M.pool.query(`SELECT id, created_by_id FROM pending_orders WHERE id = $1 AND is_deleted = false`, [orderId])).rows[0];
    if (!od) throw new Error('없는 지시입니다: ' + orderId);
    const P = await makePlan(M, rest[1], rest.slice(2), o.test);
    if (P.stops.length) return no(P.stops);
    if (P.check !== o.check) return no(['plan 때와 지금 값이 달라요(그 사이 바뀜) — plan 부터 다시']);
    // 같은 상품에 안 끝난 품목 추가 지시가 있으면 하나 더 만들지 않는다 + 만들기 = 한 문장(동시에 둘이 만들어도 하나만)
    // 누르기 전 원문 보관(설명 원문·품목 전부) — 못 남기면 지시를 만들지 않음
    const bf = `c${P.cno}-${orderId}-${new Date(now).toISOString().replace(/[^0-9]/g, '').slice(0, 17)}.json`;
    try { fs.mkdirSync(BKDIR, { recursive: true }); const t = JSON.stringify({ at: new Date(now).toISOString(), order_id: orderId, cno: P.cno, nno: P.nno, product: P.raw.product, variants: P.raw.variants }); fs.writeFileSync(path.join(BKDIR, bf), t, { flag: 'wx' }); if (fs.readFileSync(path.join(BKDIR, bf), 'utf8') !== t) throw new Error('다시 읽은 글이 다름'); } catch (e) { return no(['누르기 전 원문을 보관하지 못했어요: ' + String(e.message).slice(0, 100)]); }
    const body = { type: 'vm_job', job: 'c24_option_add', plan: P.plan, keep: { ...P.keep, inv: P.inv }, backup: bf, nno: P.nno, order_id: orderId, test: o.test || undefined };
    const ins = await M.pool.query(`INSERT INTO pending_orders (content, created_by, created_by_id, status, reply_to, payload)
        SELECT $1::text, '창구 → VM', $2::int, '대기', $3::int, $4::jsonb WHERE pg_try_advisory_xact_lock(1334, $5::int) AND NOT EXISTS (SELECT 1 FROM pending_orders x WHERE x.is_deleted = false AND x.status IN ('대기', '처리중') AND x.content LIKE '[VM]%' AND x.payload->>'type' = 'vm_job' AND x.payload->'plan'->>'cno' = $5::int::text) RETURNING id`,
        [`[VM] 카페24 품목 추가 · c${P.cno} ${P.plan.name} · ${P.plan.add.map(a => a.text).join(' / ')}`.slice(0, 400), od.created_by_id, orderId, JSON.stringify(body), P.cno]);
    if (!ins.rows.length) return no([`c${P.cno} 품목 추가 지시가 이미 대기·처리 중이에요 — 그것부터 wait`]);
    const vm = ins.rows[0].id, actor = await M.who(orderId);
    await M.audit('desk_order_create', 'pending_order', vm, { from: orderId, to: 'vm', job: 'c24_option_add', cno: P.cno, add: P.plan.add, backup: bf }, actor);
    let ho = null; try { ho = (await add(M.pool, orderId, { what: '자사몰 품목 추가를 VM 에 맡김(누르기 전 원문 보관)', where: `카페24 c${P.cno}${P.nno ? ' · 네이버 ' + P.nno : ''} · VM 지시 ${vm}`, before: `품목 ${P.plan.vars.length}개`, after: '더할 줄 ' + P.plan.add.map(a => a.text).join(' / '), backup: '~/.akkome/mall-option-backup/' + bf, revert: `node scripts/desk/mall-option-add.js restore ${vm} ${orderId} (보기) → --go`, left: `verify ${vm} ${orderId}` })).ref; } catch (e) { ho = '못 적음(직접 handover.js add): ' + String(e.message).slice(0, 120); }
    return { ok: true, vm_order: vm, backup: bf, handover: ho, card: P.card, next: `wait ${vm} → verify ${vm} ${orderId}`, note: '원 지시에는 「VM 이 카페24에 품목을 더하고 있어요(5~10분)」로 답하고 wait 로 기다리기' };
}
const vmRow = async (M, id) => { const r = (await M.pool.query(`SELECT id, status, result, payload, reply_to, EXTRACT(EPOCH FROM (NOW() - processed_at)) AS age FROM pending_orders WHERE id = $1 AND is_deleted = false`, [id])).rows[0]; if (!r || !r.payload || r.payload.type !== 'vm_job' || r.payload.job !== 'c24_option_add') throw new Error('품목 추가 VM 지시가 아니에요: ' + id); return r; };
async function wait(M, id, now) {
    const t0 = now();
    for (;;) {
        const r = await vmRow(M, id);
        if (!['대기', '처리중'].includes(r.status)) return { ok: true, vm_order: id, status: r.status, vm_says: String((r.result && (r.result.answer || r.result.error)) || '').slice(0, 400), next: `verify ${id} ${r.payload.order_id}` };
        if (now() - t0 > 12 * 60e3) return { ok: false, vm_order: id, status: r.status, note: 'VM 이 12분 안에 안 끝났어요 — 새 지시를 만들지 말고 나중에 다시 wait(VM 이 꺼져 있을 수 있음 · 총괄에게)' };
        await M.sleep(10000);
    }
}
// API 판정(순수) → { state: added | none | partial | danger, lines }
function judge(pl, keep, c) {
    const danger = [], lines = [];
    if (c.name !== pl.name) danger.push(`상품 이름이 바뀜: ${pl.name} → ${c.name}`);
    if (c.base !== keep.base) danger.push(`기본가가 바뀜: ${won(keep.base)} → ${won(c.base)}`);
    if (c.desc !== keep.desc) danger.push('상품 설명이 바뀜');
    if (c.mdesc !== keep.mdesc) danger.push('모바일 상품 설명이 바뀜');
    if (c.display !== keep.display || c.selling !== keep.selling) danger.push(`상품 진열·판매가 바뀜: ${keep.display}/${keep.selling} → ${c.display}/${c.selling}`);
    for (const v of pl.vars) { const x = c.vars.find(y => y.code === v.code); if (!x) { danger.push('옛 품목 코드가 사라짐: ' + v.code + ' ' + v.text); continue; } if (x.text !== v.text || x.add !== v.add || x.display !== v.display || x.selling !== v.selling) danger.push(`옛 품목이 바뀜: ${v.code} ${v.text}(${v.add} ${v.display}/${v.selling} → ${x.text === v.text ? '' : x.text + ' '}${x.add} ${x.display}/${x.selling})`); }
    const notes = [];
    for (const v of pl.vars) { const a = (keep.inv || {})[v.code], b = (c.inv || {})[v.code]; if (!a || !b) continue; if (a.use !== b.use || a.sold !== b.sold) danger.push(`옛 품목 재고 칸이 바뀜: ${v.code} ${v.text}(재고사용 ${a.use} → ${b.use} · 품절표시 ${a.sold} → ${b.sold})`); else if (a.qty !== b.qty) { if (a.use === 'T' && b.qty < a.qty) notes.push(`재고 수량 ${v.code}: ${a.qty} → ${b.qty}(그 사이 팔렸을 수 있음)`); else danger.push(`옛 품목 재고 수량이 바뀜: ${v.code} ${v.text}(${a.qty} → ${b.qty})`); } }
    const fresh = c.vars.filter(x => !pl.vars.some(v => v.code === x.code)), okN = [], badN = [];
    for (const a of pl.add) { const h = fresh.filter(x => x.text === a.text); if (h.length !== 1) { badN.push(`${a.text}: ${h.length}개`); continue; } (h[0].add === a.add && h[0].display === 'F' && h[0].selling === 'F' ? okN : badN).push(`${a.text} ${h[0].code} 추가금 ${h[0].add} ${h[0].display}/${h[0].selling}`); if (h[0].display !== 'F' || h[0].selling !== 'F') danger.push('새 줄이 보이게 생김: ' + a.text); }
    const extra = fresh.filter(x => !pl.add.some(a => a.text === x.text)); if (extra.length) danger.push('plan 에 없는 품목이 생김: ' + extra.map(x => x.code + ' ' + x.text).join(' · '));
    const state = danger.length ? 'danger' : okN.length === pl.add.length ? 'added' : !fresh.length ? 'none' : 'partial';
    lines.push(...danger.map(x => '🔴 ' + x), ...okN.map(x => '✓ ' + x), ...badN.map(x => '✗ ' + x), ...notes.map(x => '· ' + x));
    return { state, lines, danger };
}
const VERIFY_SEC = 150;   // 카페24 조회는 품목이 먼저, 설명이 1~2분 뒤에 바뀌어 보임(12/1 D6 에서 25초 만에 「설명 같음」 오판) → 저장 150초 뒤 값으로만 「더해졌어요」
async function verify(M, id, orderId, add) {
    const r = await vmRow(M, id), pl = r.payload.plan, keep = r.payload.keep;
    if (['대기', '처리중'].includes(r.status)) return { ok: false, vm_order: id, status: r.status, note: 'VM 이 아직 안 끝났어요 — wait 먼저' };
    const actor = await M.who(orderId);
    let v = null, c = null;
    const notPressed = r.status !== '완료' && /저장은 누르지 않았어요/.test(String((r.result && r.result.error) || ''));
    let age = Math.max(0, Number(r.age) || 0), mixed = 0;
    for (;;) {
        c = await readProduct(M, pl.cno);
        if (c.head && c.head !== keep.head) { if (++mixed > 3) throw new Error('카페24 품목 응답이 다른 상품이에요(다른 도구와 겹침) — 잠시 뒤 verify 다시'); await M.sleep(5000); continue; }
        v = judge(pl, keep, c);
        if (v.state === 'danger' || (notPressed && v.state === 'none') || (age >= VERIFY_SEC && (v.state === 'added' || age >= VERIFY_SEC + 60))) break;
        const z = age < VERIFY_SEC ? Math.max(10, Math.min(60, VERIFY_SEC - age)) : 30; await M.sleep(z * 1000); age += z;
    }
    const KO = { added: '더해졌어요(새 줄 진열 F·판매 F)', none: '더해진 품목이 없어요', partial: '일부만 더해졌거나 값이 달라요', danger: '🔴 옛 값이 바뀌었어요 — 바로 총괄에게' };
    let ho = null;
    if (v.state !== 'none') { try { ho = (await add(M.pool, orderId, { what: `자사몰 품목 추가 ${KO[v.state]}`, where: `카페24 c${pl.cno}${r.payload.nno ? ' · 네이버 ' + r.payload.nno : ''} · VM 지시 ${id}`, before: `품목 ${pl.vars.length}개`, after: `품목 ${c.vars.length}개 · ` + pl.add.map(a => a.text).join(' / '), backup: r.payload.backup ? '~/.akkome/mall-option-backup/' + r.payload.backup : '', revert: v.state === 'danger' ? `node scripts/desk/mall-option-add.js restore ${id} ${orderId} (보기) → --go` : '새 줄은 진열 F·판매 F 그대로 둠(삭제 없음)', left: v.state === 'added' ? 'mall-product.js after-add 로 열기' : '총괄 확인 필요' })).ref; } catch (e) { ho = '못 적음(직접 handover.js add): ' + String(e.message).slice(0, 120); } }
    try { await M.audit('cafe24_option_add', 'cafe24_product', pl.cno, { tool: 'mall-option-add', order_id: orderId, vm_order: id, cno: pl.cno, naver_no: r.payload.nno, state: v.state, lines: v.lines.slice(0, 20) }, actor); } catch (e) { /* 기록 실패는 무시 */ }
    return { ok: v.state === 'added', state: v.state, vm_order: id, vm_status: r.status, handover: ho,
        card: `━━━ 자사몰 품목 추가 결과 ━━━\n상품: ${pl.name}(c${pl.cno}) · ${KO[v.state]}\n` + v.lines.join('\n') + `\n옛 품목 ${pl.vars.length}개·재고 칸·이름·기본가·상품 설명·모바일 설명 ${v.danger.length ? '🔴 위를 보세요' : '그대로 ✓'}`,
        next: v.state === 'added' ? (r.payload.nno ? `node scripts/desk/mall-product.js after-add ${r.payload.nno} (계획) → 되묻기 → 지시 id 붙여 실행` : '시험 상품이라 열지 않음') : v.state === 'none' ? '아무것도 안 바뀌었어요 — VM 글을 전하고 다시 하려면 plan 부터(VM 이 [상품수정]을 눌렀다면 10분 뒤 verify 한 번 더)' : '다시 request 하지 말고 총괄에게' };
}
// 되돌리기 — 보관본과 다른 칸만(순수 계산 → 보낼 것 목록)
function restorePuts(bk, c) {
    const puts = [], see = [], P = `/api/v2/admin/products/${bk.cno}`, p0 = bk.product, p1 = c.raw.product, d = {};
    for (const k of ['description', 'mobile_description']) if (String(p0[k] == null ? '' : p0[k]) !== String(p1[k] == null ? '' : p1[k])) d[k] = p0[k] == null ? '' : p0[k];
    if (Object.keys(d).length) puts.push({ what: '상품 설명 되돌림: ' + Object.keys(d).map(k => `${k} ${String(p1[k] || '').length}자 → ${String(d[k]).length}자`).join(' · '), path: P, request: d });
    for (const k of ['product_name', 'price', 'display', 'selling']) if (String(p0[k]) !== String(p1[k])) see.push(`${k}: ${p0[k]} → ${p1[k]}(이 명령은 안 건드림 — 총괄)`);
    for (const v of bk.variants) {
        const x = c.raw.variants.find(y => y.variant_code === v.variant_code); if (!x) { see.push('품목이 사라짐: ' + v.variant_code + '(되살릴 수 없음 — 총괄)'); continue; }
        const r = {}; if (Number(v.additional_amount) !== Number(x.additional_amount)) r.additional_amount = String(v.additional_amount);
        if (v.display !== x.display || v.selling !== x.selling) { r.display = v.display; r.selling = v.selling; }
        if (Object.keys(r).length) puts.push({ what: `품목 ${v.variant_code} ${JSON.stringify(r)}`, path: `${P}/variants/${v.variant_code}`, request: r });
        if (v.use_inventory !== x.use_inventory || (v.use_inventory === 'T' && v.display_soldout !== x.display_soldout)) { const i = { use_inventory: v.use_inventory }; if (v.use_inventory === 'T') i.display_soldout = v.display_soldout; puts.push({ what: `품목 재고 칸 ${v.variant_code} ${JSON.stringify(i)}`, path: `${P}/variants/${v.variant_code}/inventories`, request: i }); }
        if (Number(v.quantity) !== Number(x.quantity)) see.push(`재고 수량 ${v.variant_code}: ${v.quantity} → ${x.quantity}(팔렸을 수 있어 안 되돌림)`);
    }
    return { puts, see };
}
async function restore(M, id, orderId, go, now, add) {
    const r = await vmRow(M, id), bf = String(r.payload.backup || '');
    if (['대기', '처리중'].includes(r.status)) return { ok: false, note: 'VM 이 아직 안 끝났어요 — wait 먼저' };
    if (!/^c\d+-\d+-\d+\.json$/.test(bf) || !fs.existsSync(path.join(BKDIR, bf))) throw new Error('보관 파일이 없어요: ' + (bf || '(없음)') + ' — request 를 돌린 곳(나스 창구)에서 해야 해요');
    const bk = JSON.parse(fs.readFileSync(path.join(BKDIR, bf), 'utf8')); if (Number(bk.cno) !== Number(r.payload.plan.cno)) throw new Error('보관 파일의 상품이 달라요');
    const actor = await M.who(orderId), c = await readProduct(M, bk.cno);
    if (c.head !== r.payload.keep.head) throw new Error('카페24 품목 응답이 다른 상품이에요 — 잠시 뒤 다시');
    const R = restorePuts(bk, c);
    if (!R.puts.length) return { ok: true, nothing: true, see: R.see, note: '되돌릴 칸이 없어요' };
    if (!go) return { ok: true, dry: true, puts: R.puts.map(x => x.what), see: R.see, next: `되묻기 → restore ${id} ${orderId} --go` };
    if (busy(now)) return { ok: false, stopped: true, note: '평일 08:30~10:30 엔 하지 않아요 — 10:30 뒤에 같은 명령으로' };
    const res = [];
    for (const p of R.puts) { let ok = false, err = ''; try { const q = await send(M, { action: 'raw', method: 'PUT', path: p.path, body: { shop_no: 1, request: p.request } }); ok = M.c24Ok(q); if (!ok) err = JSON.stringify(q).slice(0, 160); } catch (e) { err = String(e.message).slice(0, 160); } res.push({ what: p.what, ok, ...(err ? { err } : {}) }); if (!ok) break; }   // 하나라도 안 되면 거기서 멈춤(다시 안 보냄)
    let left = null; if (res.every(x => x.ok)) for (let i = 0; i < 4; i++) { await M.sleep(i ? 45000 : 20000); try { left = restorePuts(bk, await readProduct(M, bk.cno)).puts.map(x => x.what); } catch (e) { left = ['다시 읽기 실패: ' + String(e.message).slice(0, 80)]; } if (!left.length) break; }
    const ok = res.length === R.puts.length && res.every(x => x.ok) && !!left && !left.length;
    await M.audit('cafe24_option_add_restore', 'cafe24_product', bk.cno, { tool: 'mall-option-add', order_id: orderId, vm_order: id, backup: bf, res, left }, actor);
    let ho = null; try { ho = (await add(M.pool, orderId, { what: `자사몰 c${bk.cno} 보관본으로 되돌림 — ${ok ? '됨' : '🔴 다 안 됨'}`, where: `VM 지시 ${id}`, after: res.map(x => (x.ok ? '✓ ' : '✗ ') + x.what).join(' / ').slice(0, 2500), backup: '~/.akkome/mall-option-backup/' + bf, left: ok ? '' : '총괄 확인 필요' })).ref; } catch (e) { ho = '못 적음: ' + String(e.message).slice(0, 120); }
    return { ok, res, left: left || ['확인 전에 멈춤'], see: R.see, handover: ho };
}
module.exports = { makePlan, plan, request, wait, verify, judge, readProduct, busy, send, restorePuts, restore, BKDIR };

if (require.main === module) (async () => {
    const M = require('./_mall'), [cmd, ...a] = process.argv.slice(2);
    try {
        let out;
        if (cmd === 'plan') out = await plan(M, a);
        else if (cmd === 'request') out = await request(M, a, Date.now(), require('./handover.js').add);
        else if (cmd === 'wait' && /^\d{1,9}$/.test(a[0] || '')) out = await wait(M, Number(a[0]), () => Date.now());
        else if (cmd === 'verify' && /^\d{1,9}$/.test(a[0] || '') && /^\d{1,9}$/.test(a[1] || '')) out = await verify(M, Number(a[0]), Number(a[1]), require('./handover.js').add);
        else if (cmd === 'restore' && /^\d{1,9}$/.test(a[0] || '') && /^\d{1,9}$/.test(a[1] || '') && (a.length === 2 || (a.length === 3 && a[2] === '--go'))) out = await restore(M, Number(a[0]), Number(a[1]), a[2] === '--go', Date.now(), require('./handover.js').add);
        else throw new Error('사용: mall-option-add.js plan <상품> "<네이버 옵션 글자>"… | request <지시 id> --check <값> <같은 인자> | wait <VM 지시 id> | verify <VM 지시 id> <지시 id> | restore <VM 지시 id> <지시 id> [--go]');
        console.log(JSON.stringify(out, null, 1)); if (out.ok === false) process.exitCode = 1;
    } catch (e) { console.log(JSON.stringify({ ok: false, error: e.message })); process.exitCode = 1; }
    try { await M.pool.end(); } catch (_) { /* 무시 */ }
})();
