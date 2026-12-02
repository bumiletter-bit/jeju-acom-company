// #1343(대표 12/2 「대표 사진 바꾸기 되도록」) 창구용 — 자사몰(카페24) 상품 대표 사진(목록·상세 위 큰 사진) 바꾸기
//   node scripts/desk/mall-image.js show   <상품>                                            지금 대표 사진 주소(상세·목록·작은 사진) · 쓰기 0
//   node scripts/desk/mall-image.js plan   <상품> --from-naver [<네이버 상품번호>] | --url <https 그림 주소> | --file <그림 파일>   새 사진을 받아 보고 전/후 카드(쓰기 0)
//   node scripts/desk/mall-image.js apply  <상품> <지시 id> (plan 과 같은 인자)                지금 사진 파일을 먼저 보관 → 카페24 에 새 사진(대표 · 자동 크기 맞춤 image_upload_type A) → 다시 읽어 확인 → 인수인계 한 줄
//   node scripts/desk/mall-image.js revert <상품> <지시 id> [--force]                       이 도구가 바꾼 마지막 것을 보관해 둔 옛 사진 파일로 다시 올림(그 뒤 사진이 또 바뀌었으면 멈춤 · --force 는 되묻기 뒤)
//   <상품> = 네이버 상품번호 · c109 같은 카페24 번호(연결표 · 이 도구들이 만든 상품 · 시험 상품 c120 = mall-product.js resolveC 와 같은 판정)
//   --from-naver 에 번호를 안 주면 연결된 네이버 상품의 대표 사진(네이버 상품 스냅샷 img) · 서버 bulk-image 러너(#246)와 같은 사진
//   카페24 길 = 서버 러너 raw(열쇠는 실서버에만) · 이 도구가 보내는 것은 guard() 가 허용한 둘뿐 = 상품 하나 GET(fields 칸) · POST /products/{no}/images { image_upload_type:'A', detail_image:<base64> }
//     근거 = 2026-08-07 bulk-image 19/19 실측(CLAUDE_ARCHIVE 「②목록 대표 이미지 이식」: 이 한 콜로 업로드+대표 지정+리사이즈 · 🔴 상품 PUT 에 base64 직접은 422 「extension」 거부 = 12/2 c120 에서 다시 확인
//     · 러너 결과가 오류로 보여도 실제 등록된 적 있음 → 성공 판정은 60초 뒤 다시 읽은 사진 주소로) · 공식 문서 페이지는 표가 스크립트로 그려져 못 읽음(12/2)
//   🔴 매일 08:00~09:00 = 실행 갈래(apply·revert) 멈춤 · 🔴 첫 실측은 시험 상품 c120(#1343 · 총괄 입회) · 홈 고정 자료(STORE_DATA)의 사진은 따로 = 홈에는 mall-home.js refresh 뒤에 보일 수 있음
'use strict';
const path = require('path'), fs = require('fs'), os = require('os');
const REQ_KEY = 'cafe24_product_request', PREV_KEY = 'mall_image_prev', MAX_BYTES = 5 * 1024 * 1024;
const P_PRODUCT = /^\/api\/v2\/admin\/products\/\d{1,7}$/, P_IMAGES = /^\/api\/v2\/admin\/products\/\d{1,7}\/images$/;
const FIELDS = 'product_no,product_name,detail_image,list_image,tiny_image,small_image,display,selling';
const B64 = /^[A-Za-z0-9+/]+={0,2}$/;
function guard(req) {
    const m = String(req && req.method || '').toUpperCase(), p = String(req && req.path || '');
    if (!req || req.action !== 'raw') throw new Error('가드: action 은 raw 만');
    if (m === 'GET') { if (!P_PRODUCT.test(p)) throw new Error('가드: 읽기는 상품 하나 경로만 — ' + p); if (!req.query || Object.keys(req.query).join() !== 'fields' || req.query.fields !== FIELDS) throw new Error('가드: 읽기는 정해 둔 칸만'); return req; }
    if (m !== 'POST' || !P_IMAGES.test(p)) throw new Error('가드: 쓰기는 POST /products/{번호}/images 하나만(' + m + ' ' + p + ')');
    const b = req.body, r = b && b.request;
    if (!b || b.shop_no !== 1 || !r || Object.keys(b).some(k => k !== 'shop_no' && k !== 'request')) throw new Error('가드: 본문 꼴이 { shop_no:1, request:{…} } 가 아니에요');
    if (Object.keys(r).sort().join() !== 'detail_image,image_upload_type' || r.image_upload_type !== 'A') throw new Error('가드: 사진 올리기는 image_upload_type A + detail_image 두 칸만');
    if (typeof r.detail_image !== 'string' || r.detail_image.length < 100 || r.detail_image.length > MAX_BYTES * 1.4 || !B64.test(r.detail_image)) throw new Error('가드: detail_image 는 base64 그림 글자만(주소 X)');
    return req;
}
async function send(M, req) {
    guard(req);
    for (let i = 0; i < 36; i++) { const cur = await M.cfgGet(REQ_KEY); if (!cur) break; if (i === 35) throw new Error('카페24 러너가 다른 요청을 3분째 들고 있어요 — 잠시 뒤 다시'); await M.sleep(5000); }
    const tag = 'mi' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    let r;
    try { r = await M.c24({ ...req, tag }); }
    catch (e) {   // 워커3 점검 B-2 러너 응답 없음 = 아직 안 집힌 내 요청 줄을 지워 나중에 깨어 실행되지 않게(이미 집혔으면 지울 것이 없음 = 실행됐는지 모름)
        let gone = false; try { gone = (await M.pool.query(`DELETE FROM agent_office_config WHERE key = $1 AND value->>'tag' = $2`, [REQ_KEY, tag])).rowCount > 0; } catch (_) { /* 지우기 실패 */ }
        const x = new Error(String(e.message || e) + (gone ? ' · 아직 실행 안 된 요청 줄을 지웠어요(나중에 실행되지 않음 · 바뀐 것 없음)' : ' · 요청 줄이 이미 집혀 실행됐는지 모릅니다 — 다시 하지 말고 show 로 확인')); x.runnerGone = gone; throw x;
    }
    const q = r && r.raw_req;
    if (q && (String(q.method) !== String(req.method).toUpperCase() || String(q.path) !== String(req.path) || q.tag !== tag)) { const e = new Error(`카페24 러너에서 다른 요청의 답이 섞여 왔어요 — 내 요청이 실행됐는지 모릅니다 · 다시 실행하지 말고 총괄에게`); e.mixed = true; throw e; }
    return r;
}
async function readImg(M, cno) {
    const r = await send(M, { action: 'raw', method: 'GET', path: `/api/v2/admin/products/${cno}`, query: { fields: FIELDS } });
    if (!M.c24Ok(r)) throw new Error(`카페24 c${cno} 조회 실패: ` + JSON.stringify(r).slice(0, 160));
    const p = r.raw.data.product || {};
    return { cno, name: String(p.product_name || ''), detail: p.detail_image || null, list: p.list_image || null, tiny: p.tiny_image || null, small: p.small_image || null, state: `판매 ${p.selling} · 진열 ${p.display}` };
}
// 그림 글자 판정(JPG·PNG·GIF·WEBP 머리) · 크기
function imgKind(buf) {
    if (!buf || buf.length < 12) return null;
    if (buf[0] === 0xFF && buf[1] === 0xD8 && buf[2] === 0xFF) return 'jpg';
    if (buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]))) return 'png';
    if (buf.slice(0, 4).toString('latin1') === 'GIF8') return 'gif';
    if (buf.slice(0, 4).toString('latin1') === 'RIFF' && buf.slice(8, 12).toString('latin1') === 'WEBP') return 'webp';
    return null;
}
async function fetchImg(M, url) {
    if (!/^https?:\/\/[^\s"'<>]+$/i.test(String(url || ''))) throw new Error('그림 주소가 아니에요: ' + String(url).slice(0, 80));
    const f = M.fetch || fetch, res = await f(url, { headers: { 'user-agent': 'Mozilla/5.0' } });
    if (!res.ok) throw new Error(`그림을 못 받았어요(HTTP ${res.status}) — ${String(url).slice(0, 80)}`);
    return Buffer.from(await res.arrayBuffer());
}
const BK_DIR = M => M.backupDir || path.join(os.homedir(), '.akkome', 'mall-image-backup');
async function source(M, R, o) {
    const n = [o.fromNaver != null, o.url != null, o.file != null].filter(Boolean).length;
    if (n !== 1) throw new Error('새 사진은 하나만: --from-naver [<네이버 번호>] | --url <https 주소> | --file <그림 파일>');
    if (o.fromNaver != null) {
        const nno = o.fromNaver === true || o.fromNaver === '' ? R.nno : String(o.fromNaver).replace(/\D/g, '');
        if (!nno) throw new Error('이 상품은 네이버와 연결돼 있지 않아요 — --from-naver <네이버 상품번호> 로 알려 주세요');
        const s = await M.latestSnapshot(), it = s.items.find(x => String(x.no) === String(nno));
        if (!it || !it.img) throw new Error(`네이버 ${nno} 대표 사진이 상품 스냅샷(${s.kst})에 없어요`);
        return { from: `네이버 ${nno} 대표 사진(스냅샷 ${s.kst} · ${s.ageMin}분 전)`, url: it.img, buf: await fetchImg(M, it.img) };
    }
    if (o.url != null) return { from: '주소 ' + String(o.url).slice(0, 80), url: String(o.url), buf: await fetchImg(M, o.url) };
    const p = String(o.file); let buf; try { buf = (M.readFile || fs.readFileSync)(p); } catch (e) { throw new Error('그림 파일을 못 읽었어요: ' + p); }
    return { from: '파일 ' + path.basename(p), url: null, buf };
}
function checkBuf(src) {
    const stops = [], kind = imgKind(src.buf);
    if (!kind) stops.push('받은 것이 그림(JPG·PNG·GIF·WEBP)이 아니에요');
    else if (kind === 'webp') stops.push('WEBP 그림은 카페24 가 안 받을 수 있어요 — JPG·PNG 로 주세요');
    if (src.buf.length > MAX_BYTES) stops.push(`그림이 ${(src.buf.length / 1048576).toFixed(1)}MB 예요 — 5MB 까지`);
    if (src.buf.length < 2000) stops.push('그림이 너무 작아요(2KB 미만) — 깨진 파일일 수 있어요');
    return { kind, stops };
}
const resolveC = (M, arg) => (M.resolveC || require('./mall-product.js').resolveC)(M, arg);
function busyWindow(ms) { return require('./_busy').busyWindow(ms); }   // #1345 매일 08:00~09:00(한 곳 = _busy.js)
const BUSY = { ok: false, stopped: true, why: '매일 08:00~09:00(직원 발주 시간)엔 바꾸지 않아요 — 9시 뒤에 같은 명령으로', note: '바꾼 것 없음' };
async function handover(M, orderId, item) { try { const r = await (M.handover || require('./handover.js').add)(M.pool, orderId, item); return (r && r.ref) || null; } catch (e) { return '못 적음(직접 handover.js add): ' + String(e && e.message || e).slice(0, 120); } }
const short = u => { const s = String(u || '(없음)'); return s.length > 80 ? s.slice(0, 45) + '…' + s.slice(-30) : s; };
// 지금 사진 파일 받아 두기(되돌리기 재료) — 카페24 는 사진을 바꾸면 옛 파일을 지울 수 있어 주소만으로는 못 되돌림
async function keepOld(M, cur, orderId) {
    if (!cur.detail) return { file: null, note: '지금 대표 사진이 없어요(되돌리기 = 사진 없음으로는 못 돌림)' };
    const buf = await fetchImg(M, cur.detail), kind = imgKind(buf);
    if (!kind) throw new Error('지금 대표 사진을 받아 둘 수 없어요(그림이 아님) — 되돌릴 길이 없어 바꾸지 않아요');
    const dir = BK_DIR(M); (M.mkdir || (d => fs.mkdirSync(d, { recursive: true })))(dir);
    const file = path.join(dir, `c${cur.cno}-${Date.now()}-${orderId}.${kind}`); (M.writeFile || fs.writeFileSync)(file, buf);
    return { file, bytes: buf.length };
}
// 다시 읽어 사진 주소가 바뀔 때까지(카페24 읽기는 저장 뒤 1~2분 늦음 · 12/2 c120 실측 = 60초엔 그대로 · 약 2분 뒤 바뀜) = 60초 뒤 첫 읽기 → 30초마다 최대 3분
async function readUntil(M, cno, was) { let aft = null; for (let t = 0; t < 5; t++) { await M.sleep(t ? 30000 : 60000); aft = await readImg(M, cno); if (aft.detail && aft.detail !== was) break; } return aft; }
async function putImg(M, cno, buf) { return send(M, { action: 'raw', method: 'POST', path: `/api/v2/admin/products/${cno}/images`, body: { shop_no: 1, request: { image_upload_type: 'A', detail_image: buf.toString('base64') } } }); }

async function show(M, arg) {
    const R = await resolveC(M, arg), cur = await readImg(M, R.cno);
    return { ok: true, cno: R.cno, nno: R.nno, name: cur.name, state: cur.state, now: { detail: cur.detail, list: cur.list, tiny: cur.tiny, small: cur.small },
        card: [`━━━ 자사몰 대표 사진 · c${R.cno} ${cur.name.slice(0, 40)} ━━━`, `상세 위 큰 사진: ${short(cur.detail)}`, `목록 사진: ${short(cur.list)}`, `상태: ${cur.state}`].join('\n'),
        note: '바꾸기 = plan <상품> --from-naver | --url <주소> | --file <파일>' };
}
async function plan(M, arg, orderId, o) {
    const R = await resolveC(M, arg), cur = await readImg(M, R.cno), src = await source(M, R, o), chk = checkBuf(src);
    const head = { cno: R.cno, nno: R.nno, name: cur.name, from: src.from, kind: chk.kind, kb: Math.round(src.buf.length / 1024), before: { detail: cur.detail, list: cur.list } };
    const notes = ['카페24 가 한 장으로 상세·목록·작은 사진 크기를 맞춰 만들어요(image_upload_type A)', '자사몰 홈(우리 스킨)의 상품 카드 사진은 홈 고정 자료라 따로 — 홈에도 바꾸려면 mall-home.js refresh'];
    if (R.test) notes.unshift('시험 상품이에요(손님 노출 0)');
    const card = [`━━━ 자사몰 대표 사진 바꾸기 계획(아직 안 바꿈) · c${R.cno} ${cur.name.slice(0, 40)} ━━━`, `· 지금: ${short(cur.detail)}`, `· 새 사진: ${src.from} · ${chk.kind || '?'} · ${head.kb}KB`]
        .concat(chk.stops.map(s => '🔴 ' + s), notes.map(s => '⚠ ' + s), ['되돌리기: revert <상품> <지시 id>(바꾸기 전에 지금 사진 파일을 보관해 둠)']).join('\n');
    if (!orderId) return { ok: !chk.stops.length, ...head, stops: chk.stops, can_apply: !chk.stops.length, card, note: '계획만 — 아직 아무것도 바꾸지 않았어요' };
    if (chk.stops.length) return { ok: false, stopped: true, ...head, stops: chk.stops, card, note: '멈췄어요 — 바꾼 것 없음' };
    if (busyWindow(M.now ? M.now() : Date.now())) return { ...BUSY, ...head };
    const actor = await M.who(orderId), kept = await keepOld(M, cur, orderId);
    const prev = (await M.cfgGet(PREV_KEY)) || {}, key = 'c' + R.cno, list = Array.isArray(prev[key]) ? prev[key] : [];
    const rec = { at: new Date().toISOString(), order_id: orderId, by: actor, before: { detail: cur.detail, list: cur.list }, file: kept.file, from: src.from };
    list.push(rec); prev[key] = list.slice(-5); await M.cfgSet(PREV_KEY, prev);
    const r = await putImg(M, R.cno, src.buf), okPut = M.c24Ok(r);
    await M.audit('cafe24_product_update', 'cafe24_product', R.cno, { tool: 'mall-image', mode: 'apply', order_id: orderId, naver_no: R.nno, from: src.from, before: rec.before, backup_file: kept.file, ok: okPut, err: okPut ? undefined : JSON.stringify(r).slice(0, 200) }, actor);
    await M.stepLog(orderId, '자사몰 대표 사진: 카페24 가 새 사진을 보여 줄 때까지 기다림(최대 3분)');
    const aft = await readUntil(M, R.cno, cur.detail), changed = !!aft.detail && aft.detail !== cur.detail;
    if (!changed && !okPut) {   // 워커3 점검 B-1 실패 = 기록을 빼서 나중 revert 가 검사 없이 덮지 않게(러너 답이 오류여도 실제로 바뀌었으면 아래 성공 길 · 8/7 실측)
        const p2 = (await M.cfgGet(PREV_KEY)) || {}, l2 = Array.isArray(p2[key]) ? p2[key] : []; p2[key] = l2.filter(y => y.at !== rec.at); await M.cfgSet(PREV_KEY, p2);
        return { ok: false, ...head, put_error: JSON.stringify(r).slice(0, 200), card, note: '카페24 가 받지 않았어요(3분 동안 다시 읽어도 그대로) — put_error 를 그대로 총괄에게 · 되돌리기 기록은 뺐어요' };
    }
    if (changed && !okPut) head.note_runner = '러너 답은 오류로 보였지만 다시 읽은 사진이 바뀌었어요(8/7 실측과 같은 꼴 · 등록됨)';
    { const p2 = (await M.cfgGet(PREV_KEY)) || {}, l2 = p2[key] || [], x = l2.find(y => y.at === rec.at); if (x) { x.after = aft.detail || null; await M.cfgSet(PREV_KEY, p2); } }   // 되돌리기 때 「그 뒤 또 바뀌었나」 대조
    const ho = await handover(M, orderId, { what: `자사몰 대표 사진 바꿈 · ${src.from}`.slice(0, 380), where: `카페24 c${R.cno} ${cur.name.slice(0, 30)}`, before: short(cur.detail), after: short(aft.detail), backup: kept.file || '(옛 사진 없음)', revert: `node scripts/desk/mall-image.js revert c${R.cno} <지시 id>`, left: changed ? '' : '다시 읽은 주소가 그대로 — 카페24 화면 확인' });
    return { ok: !!changed, changed: true, ...head, after: { detail: aft.detail, list: aft.list }, backup_file: kept.file, handover: ho,
        card: [`━━━ 자사몰 대표 사진 바꾸기 결과${changed ? '' : ' — 🔴 확인 필요'} · c${R.cno} ━━━`, `· 상세 위 큰 사진: ${short(cur.detail)} → ${short(aft.detail)}`, `· 목록 사진: ${short(cur.list)} → ${short(aft.list)}`, changed ? '' : '🔴 다시 읽은 사진 주소가 그대로예요 — 카페24 관리자 화면에서 확인(다시 보내지 않기)', `되돌리기: node scripts/desk/mall-image.js revert c${R.cno} <지시 id>`].filter(Boolean).join('\n'),
        note: changed ? '카드 그대로 · 홈 카드 사진은 따로(mall-home.js refresh)' : '🔴 줄을 답 맨 위에' };
}
async function revert(M, arg, orderId, o) {
    const R = await resolveC(M, arg), key = 'c' + R.cno, prev = (await M.cfgGet(PREV_KEY)) || {}, list = Array.isArray(prev[key]) ? prev[key] : [], last = list[list.length - 1];
    if (!last) throw new Error(`c${R.cno} 는 이 도구로 바꾼 기록이 없어요`);
    const cur = await readImg(M, R.cno), stops = [];
    if (last.after && cur.detail !== last.after && !o.force) stops.push(`대표 사진이 그 뒤 또 바뀌었어요(지금 ${short(cur.detail)} · 이 도구가 바꾼 뒤 ${short(last.after)}) — 되돌리지 않아요(덮으려면 되묻기 뒤 --force)`);
    if (!last.file) stops.push('바꾸기 전 사진 파일이 없어요(그때 대표 사진이 없었음) — 되돌릴 사진이 없어요');
    let buf = null; if (last.file) { try { buf = (M.readFile || fs.readFileSync)(last.file); } catch (e) { stops.push('보관한 사진 파일을 못 읽었어요: ' + last.file); } }
    const head = { cno: R.cno, record: { at: last.at, order_id: last.order_id, by: last.by, from: last.from }, file: last.file, now: cur.detail };
    if (!orderId) return { ok: !stops.length, ...head, stops, can_apply: !stops.length, note: '계획만 — 실행 = revert <상품> <지시 id>' };
    if (stops.length) return { ok: false, stopped: true, ...head, stops, note: '멈췄어요 — 바꾼 것 없음' };
    if (busyWindow(M.now ? M.now() : Date.now())) return { ...BUSY, ...head };
    const actor = await M.who(orderId), r = await putImg(M, R.cno, buf), okPut = M.c24Ok(r);
    await M.audit('cafe24_product_update', 'cafe24_product', R.cno, { tool: 'mall-image', mode: 'revert', order_id: orderId, restored: head.record, file: last.file, forced: !!o.force, ok: okPut }, actor);
    const aft = await readUntil(M, R.cno, cur.detail), changed = !!aft.detail && aft.detail !== cur.detail;
    if (!changed && !okPut) return { ok: false, ...head, put_error: JSON.stringify(r).slice(0, 200), note: '카페24 가 받지 않았어요(3분 동안 다시 읽어도 그대로) — 그대로 총괄에게' };
    if (changed) { const p2 = (await M.cfgGet(PREV_KEY)) || {}, l2 = p2[key] || []; if (l2.length && l2[l2.length - 1].at === last.at) { p2[key] = l2.slice(0, -1); await M.cfgSet(PREV_KEY, p2); } }
    const ho = await handover(M, orderId, { what: `자사몰 대표 사진 되돌림(지시 ${last.order_id} 바꾸기)`, where: `카페24 c${R.cno}`, before: short(cur.detail), after: short(aft.detail), backup: last.file, revert: '-', left: changed ? '' : '다시 읽은 주소가 그대로 — 화면 확인' });
    return { ok: !!changed, ...head, after: aft.detail, handover: ho, note: changed ? '옛 사진 파일로 다시 올렸어요(카페24 가 새 주소로 저장 · 사진은 같음)' : '🔴 다시 읽은 주소가 그대로예요 — 카페24 화면 확인' };
}
module.exports = { guard, imgKind, checkBuf, source, keepOld, show, plan, revert, busyWindow, FIELDS };

if (require.main === module) (async () => {
    const M = require('./_mall');
    const args = process.argv.slice(2), cmd = args.shift(), o = {};
    const fi = args.indexOf('--force'); if (fi >= 0) { o.force = true; args.splice(fi, 1); }
    for (const k of ['url', 'file']) { const i = args.indexOf('--' + k); if (i >= 0) { o[k] = args[i + 1] || ''; args.splice(i, 2); } }
    { const i = args.indexOf('--from-naver'); if (i >= 0) { const v = args[i + 1]; if (v && /^\d{6,}$/.test(v)) { o.fromNaver = v; args.splice(i, 2); } else { o.fromNaver = true; args.splice(i, 1); } } }
    const orderId = args[1] && /^\d{1,9}$/.test(args[1]) ? parseInt(args[1], 10) : null;
    try {
        let out;
        if (cmd === 'show' && args[0]) out = await show(M, args[0]);
        else if ((cmd === 'plan' || cmd === 'apply') && args[0]) { if (cmd === 'apply' && !orderId) throw new Error('apply <상품> <지시 id> …'); out = await plan(M, args[0], cmd === 'apply' ? orderId : null, o); }
        else if (cmd === 'revert' && args[0]) out = await revert(M, args[0], orderId, o);
        else throw new Error('사용: mall-image.js show <상품> | plan <상품> --from-naver [번호] | --url <주소> | --file <파일> | apply <상품> <지시 id> (같은 인자) | revert <상품> [지시 id] [--force]');
        console.log(JSON.stringify(out, null, 1));
    } catch (e) { console.log(JSON.stringify({ ok: false, error: e.message })); process.exitCode = 1; }
    try { await M.pool.end(); } catch (_) { }
})();
