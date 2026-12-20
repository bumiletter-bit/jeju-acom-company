// #1335-B(대표 12/1) 창구용 — 스마트스토어 홈 큰 배너(프로모션 관리)·쇼핑 스토리 · 센터 화면 누름은 나스 VM(scripts/vm/store-home.js)이 함
//   node scripts/desk/store-home.js read banner|story <지시 id>                        VM 에 「지금 값 읽기」(저장 0) → wait
//   node scripts/desk/store-home.js wait <VM 지시 id>                                  끝날 때까지(15분까지) · 읽기면 지금 값 표
//   node scripts/desk/store-home.js banner-plan <읽기 VM id> <칸 번호> show|hide       보이기/숨기기
//                                   banner-plan <읽기 VM id> <칸 번호> text [--title "첫줄\n둘째줄"] [--desc "…"]
//                                   banner-plan <읽기 VM id> <칸 번호> image [--mobile <그림 파일>] [--pc <그림 파일>]   #1349 그림 바꾸기(모바일 750×1308 · PC 1920×860 · jpg·png · 10MB · 한쪽만도 됨 · 저장 1번)
//                                     request 때 지금 그림을 받아 report_files 에 보관(못 받으면 안 함) + 새 그림을 report_files 에 → VM 이 받아 올림 · 되돌리기 = 보관한 옛 그림을 다시 올림(그림은 같고 주소는 새것)
//                                   banner-plan <읽기 VM id> restore <되돌릴 VM id>     그 일이 바꾼 값을 그 전 값으로 · banner-plan <읽기 VM id> noop(무변경 저장 · 총괄 시험)
//   node scripts/desk/store-home.js story-plan <읽기 VM id> <글 번호> hide|show        내리기(지금 시가 지나면 내려감)/다시 올리기
//   node scripts/desk/store-home.js request <지시 id> --check <값> [--dry] banner|story <plan 과 같은 인자>   VM 지시 만들기(매일 08:00~09:00 안 함 · --dry = 적용 없이 연습)
//   node scripts/desk/store-home.js verify <VM 지시 id> <지시 id> [새로 읽은 VM id]              설정 전체를 글자까지 대조 → 인수인계 · 배너 확정 = VM 이 끝난 뒤 2분 30초 지나 read 한 번호로(센터 값은 늦게 보일 수 있음) · 스토리는 늘 새 번호
//   읽은 값은 15분 안에만 · 한 번에 칸 하나 · 원문(설정 전체)은 VM 이 누르기 전에 audit_logs(store_home_snapshot · 안 지워짐)에 남김
//   순서 규칙(대표 · #1477 설정 store_home_order · 기본 = 레드향 → 타이벡 → 한라봉 → 감귤체험장 → 노지감귤 → 산하홍 → 레몬 → 선물세트 → 당일발송) · 보이는 1번이 그 순서의 첫 품목이 아니게 되면 멈춤(대표 계정 지시이고 그 글에 순서를 직접 적은 때만 되묻기 뒤 --owner-order)
//   🔴 배너 일을 맡긴 동안 사람은 센터 「브랜드스토어 관리 › 홈」 을 만지지 않는다([적용하기]가 홈 전체를 저장)
'use strict';
const crypto = require('crypto'), fs = require('fs');
const V = require('../vm/store-home.js');
const sha = s => crypto.createHash('sha256').update(String(s)).digest('hex');
const one = s => String(s || '').replace(/\n/g, ' / ') || '(제목 없음)';
// #1349 그림 파일 = 머리 바이트로 꼴·가로세로(확장자 글자를 믿지 않음) → { ext, w, h } | null
function imgInfo(b) {
    if (!Buffer.isBuffer(b) || b.length < 26) return null;
    if (b.readUInt32BE(0) === 0x89504e47 && b.readUInt32BE(4) === 0x0d0a1a0a && b.toString('latin1', 12, 16) === 'IHDR') return { ext: 'png', w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
    if (b[0] === 0xff && b[1] === 0xd8) { let i = 2; while (i + 9 < b.length) { if (b[i] !== 0xff) return null; const m = b[i + 1]; if (m === 0xff) { i++; continue; } if (m === 0xd8 || (m >= 0xd0 && m <= 0xd7) || m === 0x01) { i += 2; continue; } const len = b.readUInt16BE(i + 2); if (len < 2) return null; if ((m >= 0xc0 && m <= 0xcf) && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { ext: 'jpg', w: b.readUInt16BE(i + 7), h: b.readUInt16BE(i + 5) }; i += 2 + len; } }
    return null;
}
const shaBuf = b => crypto.createHash('sha256').update(b).digest('hex');
const imgName = (h, sd, ext) => `akm-bn-${h.slice(0, 12)}-${sd.tag}.${ext}`;
async function fetchBuf(u) { if (!/^https:\/\/shop-phinf\.pstatic\.net\//.test(String(u))) throw new Error('우리 그림 주소가 아니에요'); const r = await fetch(u, { signal: AbortSignal.timeout(20000) }); if (!r.ok) throw new Error('HTTP ' + r.status); return Buffer.from(await r.arrayBuffer()); }
const busy = now => require('./_busy').busyWindow(now);   // #1345 매일 08:00~09:00(한 곳 = _busy.js)
const OWNER_ID = 1, SETTLE_SEC = 150;   // 대표 계정 · 저장 뒤 이만큼 지나 읽은 값으로만 확정(#1334-D6 에서 25초 만에 「같음」 오판)
// #1477(대표 12/20) 배너 순서 = 한 곳. 기본값은 지금 대표 지정 순서(12/20 레드향을 맨 위로) · 철이 바뀌면 설정 agent_office_config 'store_home_order'(이름 배열 · 아래 KINDS 의 이름만)로 바꾸면 코드 수정 없이 따라감 · 설정이 없거나 꼴이 틀리면 이 기본값
const ORDER_DEFAULT = ['레드향', '타이벡', '한라봉', '감귤체험장', '노지감귤', '산하홍', '레몬', '선물세트', '당일발송'];
const KINDS = [['레드향', x => /레드향/.test(x.t)], ['한라봉', x => /한라봉/.test(x.t)], ['타이벡', x => /타이벡/.test(x.t)], ['황금향', x => /황금향/.test(x.t)], ['감귤체험장', x => /체험/.test(x.t) || x.p === '7673020911'], ['노지감귤', x => /노지/.test(x.t)], ['산하홍', x => /산하홍|홍귤/.test(x.t)], ['레몬', x => /레몬/.test(x.t)], ['선물세트', x => /선물/.test(x.t)], ['당일발송', x => x.id === 4 && !x.t]];   /* 칸 종류 판정(위에서부터 첫 것) · 순서 목록에 없는 종류 = -1(순서 판정에서 빠짐) */
let ORDER = ORDER_DEFAULT.slice();
function setOrder(names) { const ok = Array.isArray(names) && names.length > 0 && names.every(n => typeof n === 'string' && KINDS.some(k => k[0] === n)) && new Set(names).size === names.length; ORDER = ok ? names.slice() : ORDER_DEFAULT.slice(); return ok; }
const kindOf = x => { const c = { t: String(x.title || ''), p: String(x.productNo || ''), id: x.id }, k = KINDS.find(k => k[1](c)); return k ? ORDER.indexOf(k[0]) : -1; };
function orderCheck(setting) {   // 보이는 칸만
    const vis = V.itemsOf(setting).filter(x => x.visible), k = vis.map(kindOf).filter(i => i >= 0), warns = [];
    const bad = k.findIndex((x, i) => i && x < k[i - 1]); if (bad > 0) warns.push(`순서가 대표 지정과 달라요: 「${ORDER[k[bad - 1]]}」 다음에 「${ORDER[k[bad]]}」`);
    return { first: !vis.length || kindOf(vis[0]) !== 0, warns };
}
const view = setting => V.itemsOf(setting).map((x, i) => `${i + 1}. ${x.visible ? '보임' : '숨김'} · ${one(x.title)} · ${one(x.description).slice(0, 60)}`).join('\n');
async function vmRow(M, id) {
    const r = (await M.pool.query(`SELECT id, status, result, payload, EXTRACT(EPOCH FROM (NOW() - processed_at)) AS age FROM pending_orders WHERE id = $1 AND is_deleted = false`, [id])).rows[0];
    if (!r || !r.payload || r.payload.type !== 'vm_job' || !['store_banner', 'store_story'].includes(r.payload.job)) throw new Error('스토어 홈 VM 지시가 아니에요: ' + id); return r;
}
const snaps = async (M, id) => (await M.pool.query(`SELECT id, changes, EXTRACT(EPOCH FROM (NOW() - created_at)) AS age FROM audit_logs WHERE action = 'store_home_snapshot' AND target_id = $1::int ORDER BY id`, [id])).rows;
async function snapOf(M, id, phase) { const r = (await snaps(M, id)).filter(x => x.changes && x.changes.phase === phase).pop(); return r ? { ref: 'a' + r.id, age: Number(r.age), setting: r.changes.setting, list: r.changes.list, sha: r.changes.sha } : null; }
async function readSnap(M, id, job) {
    const r = await vmRow(M, id); if (r.payload.job !== job || r.payload.op !== 'read') throw new Error('읽기 지시 번호가 아니에요(read 부터)');
    const s = await snapOf(M, id, 'read'); if (!s) throw new Error('읽은 값이 없어요 — read 부터 다시');
    if (!(s.age <= 900)) throw new Error('읽은 지 15분이 넘었어요 — read 부터 다시'); return s;
}
const argN = (a, n) => { const i = a.indexOf(n); if (i < 0) return undefined; const v = a[i + 1]; if (v === undefined || /^--/.test(v)) throw new Error(n + ' 값이 없어요'); a.splice(i, 2); return v; };
const flag = (a, n) => { const i = a.indexOf(n); if (i < 0) return false; a.splice(i, 1); return true; };
const nl = s => String(s).replace(/\\n/g, '\n').replace(/\r/g, '').normalize('NFC');

async function makeBanner(M, args0) {
    const a = args0.slice(), owner = flag(a, '--owner-order'), title = argN(a, '--title'), desc = argN(a, '--desc'), mob = argN(a, '--mobile'), pcf = argN(a, '--pc'), [rid, x, act] = a;
    try { const o1477 = await M.cfgGet('store_home_order'); if (o1477 !== undefined && o1477 !== null) setOrder(o1477); } catch (e) { /* #1477 설정을 못 읽으면 기본 순서 그대로 */ }
    const s = await readSnap(M, Number(rid), 'store_banner'), base = s.setting, its = V.itemsOf(base), stops = [], warns = [];
    if (V.shaOf(base) !== s.sha) throw new Error('보관한 읽기 값이 깨졌어요 — read 부터 다시');
    let item = null, set = null, what = '', image = null; const files = {}, imgLines = [], curUrl = {};   // #1349 image = 그림 계획 · files = 새 그림 내용(request 가 올림) · curUrl = 지금 그림 주소(보관용)
    if ((mob !== undefined || pcf !== undefined) && act !== 'image') throw new Error('--mobile · --pc 는 image 에서만');
    if (x === 'noop') what = '아무것도 안 고치고 [적용하기] 1번(무변경 저장 시험)';
    else if (x === 'restore') {
        const r = await vmRow(M, Number(act)), p = r.payload.plan, b = await snapOf(M, Number(act), 'before');
        if (r.payload.op !== 'apply' || !p || !p.item || !b) throw new Error('되돌릴 수 있는 배너 일이 아니에요: ' + act);
        const was = V.itemsOf(b.setting).find(y => y.id === p.item.id), i = its.findIndex(y => y.id === p.item.id); if (!was || i < 0) throw new Error('그 칸이 지금은 없어요 — 총괄에게');
        if (p.image) {   // #1349 그림 일 되돌리기 = 그때 보관한 옛 그림 파일을 다시 올림(지금 그림이 그 일이 넣은 그림일 때만)
            image = {};
            for (const k of V.imgSides(p)) { const sd = V.IMG_SIDES[k], pv = p.image[k].prev, nowU = its[i][sd.key] && its[i][sd.key].url, nowB = V.baseName(nowU);
                if (!pv || !Number.isInteger(pv.file_id) || !pv.name) { stops.push(sd.tab + ' 옛 그림 보관이 없어요 — 총괄에게'); continue; }
                if (nowB === V.baseName(pv.url) || nowB === pv.name) continue;
                if (nowB !== p.image[k].name) { stops.push('지금 ' + sd.tab + ' 그림이 그 일이 넣은 그림이 아니에요(그 뒤 누가 다시 바꿈) — 되돌리면 그 그림을 덮어요 · 총괄에게'); continue; }
                image[k] = { file_id: pv.file_id, sha: pv.sha, bytes: pv.bytes, ext: pv.ext, name: pv.name }; curUrl[k] = nowU; imgLines.push(`${sd.tab} 그림: ${nowB} → 옛 그림(${V.baseName(pv.url)})`); }
            if (!Object.keys(image).length && !stops.length) stops.push('이미 그 전 그림이에요');
            item = { id: its[i].id, index: i, title: String(its[i].title || '') }; what = `VM ${act} 전 그림으로 되돌리기`;
        } else {
        const nv = (y, k) => k === 'visible' ? !!y[k] : String(y[k] == null ? '' : y[k]);
        if (Object.keys(p.set).some(k => nv(its[i], k) !== p.set[k] && nv(its[i], k) !== nv(was, k))) stops.push('지금 값이 그 일이 넣은 값이 아니에요(그 뒤 누가 다시 고침) — 되돌리면 그 글을 덮어요 · 총괄에게');
        set = {}; for (const k of Object.keys(p.set)) if (nv(its[i], k) !== nv(was, k)) set[k] = nv(was, k);
        if (!Object.keys(set).length) stops.push('이미 그 전 값이에요'); item = { id: its[i].id, index: i, title: String(its[i].title || '') }; what = `VM ${act} 전 값으로 되돌리기`; }
    } else {
        const i = Number(x) - 1; if (!/^\d{1,2}$/.test(String(x)) || !its[i]) throw new Error(`칸 번호는 1~${its.length}`);
        item = { id: its[i].id, index: i, title: String(its[i].title || '') };
        if (act === 'show' || act === 'hide') { set = { visible: act === 'show' }; what = act === 'show' ? '보이기' : '숨기기'; if (its[i].visible === set.visible) stops.push('이미 ' + (set.visible ? '보이는' : '숨긴') + ' 칸이에요'); if (title !== undefined || desc !== undefined) throw new Error('문구는 text 로 따로'); }
        else if (act === 'text') { set = {}; if (title !== undefined) set.title = nl(title); if (desc !== undefined) set.description = nl(desc); if (!Object.keys(set).length) throw new Error('--title 이나 --desc 를 주세요'); for (const k of Object.keys(set)) if (String(its[i][k] || '') === set[k]) delete set[k]; if (!Object.keys(set).length) stops.push('지금 글과 같아요'); what = '문구 바꾸기'; }
        else if (act === 'image') {   // #1349 그림 바꾸기 — 파일을 읽어 꼴·크기·가로세로를 여기서 봄(VM 이 한 번 더)
            if (title !== undefined || desc !== undefined) throw new Error('그림과 문구는 따로');
            const src = { mobile: mob, pc: pcf }; if (mob === undefined && pcf === undefined) throw new Error('--mobile <그림 파일> 이나 --pc <그림 파일> 을 주세요');
            image = {}; const cur = its[i];
            if (cur.imageRegistrationType !== 'NORMAL') stops.push('이 칸은 모바일·PC 그림을 따로 넣는 꼴이 아니에요 — 총괄에게');
            for (const k of Object.keys(V.IMG_SIDES)) { if (src[k] === undefined) continue; const sd = V.IMG_SIDES[k]; let buf;
                try { buf = (M.readFile || fs.readFileSync)(src[k]); } catch (e) { throw new Error(sd.tab + ' 그림 파일을 못 읽었어요: ' + src[k]); }
                const inf = imgInfo(buf); if (!inf) { stops.push(sd.tab + ' 그림은 jpg·png 파일만'); continue; }
                if (buf.length > V.IMG_MAX) stops.push(sd.tab + ' 그림이 10MB 를 넘어요');
                if (inf.w !== sd.w || inf.h !== sd.h) stops.push(`${sd.tab} 그림은 ${sd.w}×${sd.h} 이어야 해요(지금 ${inf.w}×${inf.h})`);
                const h = shaBuf(buf), nowU = cur[sd.key] && cur[sd.key].url; image[k] = { sha: h, bytes: buf.length, ext: inf.ext, name: imgName(h, sd, inf.ext), w: inf.w, h: inf.h }; files[k] = buf; curUrl[k] = nowU;
                if (!nowU) stops.push('이 칸엔 지금 ' + sd.tab + ' 그림이 없어요 — 총괄에게'); else if (V.baseName(nowU) === image[k].name) stops.push(sd.tab + ' 그림이 이미 그 파일이에요');
                imgLines.push(`${sd.tab} 그림: ${V.baseName(nowU) || '(없음)'} → 새 그림 ${inf.w}×${inf.h} · ${Math.max(1, Math.round(buf.length / 1024))}KB`); }
            what = '그림 바꾸기'; warns.push('손님 홈 맨 위 큰 배너 그림이 바뀌어요(숨긴 칸이면 손님에겐 안 보임) · 되돌리기 = 지금 그림을 보관해 두었다가 다시 올림(그림은 같고 주소는 새것)');
        }
        else throw new Error('show · hide · text · image · restore · noop 중 하나');
    }
    if (set) {
        stops.push(...(x === 'restore' ? [] : V.textBad(set)));
        const big = /(\d)$/.exec((its[item.index] || {}).titleTextSize || ''); if (set.title && big && Number(big[1]) >= 4 && set.title.split('\n').some(l => [...l].reduce((n, c) => n + (/[ -~]/.test(c) ? 0.55 : 1), 0) > 7)) warns.push(`제목 크기 ${big[1]}단계에서 한 줄이 길면 폰에서 꺾일 수 있어요(한 줄 7자 안쪽 권함)`);
    }
    const plan = { base_sha: s.sha, ...(item && image ? { item, image } : item && set ? { item, set } : {}), ...(x === 'restore' ? { restore: true } : {}) };
    if (!stops.length && item) { const w = V.expectOf(base, plan), o = orderCheck(w), o0 = orderCheck(base); if (o.first && !o0.first && !owner && x !== 'restore') stops.push('보이는 첫 칸이 ' + ORDER[0] + '이 아니게 돼요 — 대표가 그 지시 글에 순서를 직접 적은 때만(되묻기 뒤 --owner-order)'); if (o.first && (owner || o0.first || x === 'restore')) warns.push('🔴 보이는 첫 칸이 ' + ORDER[0] + '이 아니에요' + (o0.first ? '(지금도 그래요)' : owner ? '(대표 지시로 진행)' : '')); for (const t of o.warns) if (!o0.warns.includes(t)) warns.push('🔴 ' + t); if (V.itemsOf(w).filter(y => y.visible).length === 0) stops.push('보이는 칸이 0개가 돼요'); }
    const planChk = image ? { ...plan, image: Object.fromEntries(Object.entries(image).map(([k, v]) => [k, { file_id: 1, ...v }])) } : plan;   /* 파일 번호는 request 가 붙임 */
    const op = x === 'noop' ? 'noop' : 'apply', chk = V.checkReq({ job: 'store_banner', op, plan: planChk }); if (!stops.length) stops.push(...chk.filter(z => !stops.includes(z)));
    const lines = image ? imgLines : item && set ? Object.keys(set).map(k => `${{ visible: '보이기', title: '제목', description: '내용' }[k]}: ${k === 'visible' ? (its[item.index].visible ? '보임' : '숨김') : one(its[item.index][k])} → ${k === 'visible' ? (set[k] ? '보임' : '숨김') : one(set[k])}`) : [];
    const ownerUsed = !!(owner && item && !stops.length && orderCheck(V.expectOf(base, plan)).first && !orderCheck(base).first);
    return { job: 'store_banner', op, plan, files, curUrl, ownerUsed, stops, warns, check: sha(JSON.stringify(['b', op, plan])).slice(0, 10), card: `━━━ 스토어 홈 배너 계획(아직 안 누름) ━━━\n${item ? `${item.index + 1}번 칸 「${one(item.title)}」 · ` : ''}${what}\n${lines.join('\n')}${warns.length ? '\n' + warns.map(w => '⚠ ' + w).join('\n') : ''}\n다른 칸·다른 홈 설정은 그대로 · 나스 VM 이 [적용하기]를 한 번 눌러요(4~6분) · 그동안 센터 「홈」 화면은 만지지 않기\n이대로 할까요?` };
}
async function makeStory(M, args0, now) {
    const [rid, id, act] = args0, s = await readSnap(M, Number(rid), 'store_story'), stops = [];
    const x = (s.list || []).filter(y => y.id === String(id)); if (x.length !== 1) throw new Error('그 글 번호가 목록에 없어요: ' + id);
    if (act !== 'hide' && act !== 'show') throw new Error('hide(내리기) 또는 show(다시 올리기)');
    const p = x[0], kst = new Date(now + 9 * 3600e3).toISOString(), plan = { id: p.id, title: p.t, ...(act === 'hide' ? { hour: kst.slice(0, 13).replace('T', ' ') } : {}) };
    if (act === 'hide' && p.st !== 'ON') stops.push('이미 내려간 글이에요(' + p.st + ')'); if (act === 'show' && p.st === 'ON' && !p.ds && !p.de) stops.push('이미 올라가 있는 글이에요');
    if (act === 'hide' && Number(kst.slice(14, 16)) >= 45) stops.push('시가 바뀌기 15분 전이라 — 정각 뒤에 다시');
    if (!stops.length) stops.push(...V.checkReq({ job: 'store_story', op: act, plan }));
    return { job: 'store_story', op: act, plan, stops, warns: [], check: sha(JSON.stringify(['s', act, plan])).slice(0, 10), card: `━━━ 쇼핑 스토리 계획(아직 안 누름) ━━━\n「${p.t}」(${p.id} · ${p.reg} · 지금 ${p.st === 'ON' ? '전시중' : '전시중지'}${p.de ? ' · 기간 있음' : ''})\n${act === 'hide' ? `내리기 = 전시기간을 오늘 ${plan.hour.slice(11)}:00~${plan.hour.slice(11)}:59 로 → ${Number(plan.hour.slice(11)) + 1}시에 내려감(글은 안 지움)` : '다시 올리기 = 전시기간 「설정안함」'}\n글·그림·관련상품은 그대로\n이대로 할까요?` };
}
async function plan(M, kind, args, now) {
    const P = kind === 'banner' ? await makeBanner(M, args) : await makeStory(M, args, now);
    if (P.stops.length) return { ok: false, stopped: true, stops: P.stops, warnings: P.warns, note: '누른 것 없음 — 멈춘 글 그대로 전하기' };
    const on = ((await M.cfgGet('vm_jobs')) || {})[P.job] === true;
    return { ok: true, check: P.check, card: P.card, warnings: P.warns, ...(on ? {} : { off: `VM 스위치가 꺼져 있어요(설정 vm_jobs.${P.job}) — 총괄에게` }), next: `되묻기 → request <지시 id> --check ${P.check} ${kind} (plan 과 같은 인자)` };
}
// VM 지시 한 줄(같은 종류가 대기·처리 중이면 안 만듦)
async function enqueue(M, orderId, body, text) {
    const od = (await M.pool.query(`SELECT id, created_by_id FROM pending_orders WHERE id = $1 AND is_deleted = false`, [orderId])).rows[0]; if (!od) throw new Error('없는 지시입니다: ' + orderId);
    const ins = await M.pool.query(`INSERT INTO pending_orders (content, created_by, created_by_id, status, reply_to, payload)
        SELECT $1::text, '창구 → VM', $2::int, '대기', $3::int, $4::jsonb WHERE pg_try_advisory_xact_lock(1335, 1) AND NOT EXISTS (SELECT 1 FROM pending_orders x WHERE x.is_deleted = false AND x.status IN ('대기', '처리중') AND x.content LIKE '[VM]%' AND x.payload->>'type' = 'vm_job' AND x.payload->>'job' IN ('store_banner', 'store_story')) RETURNING id`,
        [('[VM] ' + text).slice(0, 400), od.created_by_id, orderId, JSON.stringify({ type: 'vm_job', order_id: orderId, ...body })]);
    if (!ins.rows.length) return null;
    await M.audit('desk_order_create', 'pending_order', ins.rows[0].id, { from: orderId, to: 'vm', job: body.job, op: body.op, ...(body.owner_order ? { owner_order: true } : {}) }, await M.who(orderId));
    return ins.rows[0].id;
}
const no = stops => ({ ok: false, stopped: true, stops, note: 'VM 지시를 만들지 않았어요 — 누른 것 없음' });
async function read(M, kind, orderId) {
    const job = kind === 'banner' ? 'store_banner' : kind === 'story' ? 'store_story' : null; if (!job) throw new Error('read banner|story <지시 id>');
    if (((await M.cfgGet('vm_jobs')) || {})[job] !== true) return no([`VM 스위치가 꺼져 있어요(설정 vm_jobs.${job}) — 총괄에게`]);
    const vm = await enqueue(M, orderId, { job, op: 'read' }, kind === 'banner' ? '스토어 홈 배너 · 지금 값 읽기(저장 0)' : '쇼핑 스토리 · 목록 읽기(저장 0)'); if (!vm) return no(['스토어 홈 일이 이미 대기·처리 중이에요 — 그것부터 wait']);
    return { ok: true, vm_order: vm, next: 'wait ' + vm };
}
async function request(M, args0, now) {
    const a = args0.slice(), chk = argN(a, '--check'), dry = flag(a, '--dry'), orderId = /^\d{1,9}$/.test(a[0] || '') ? Number(a[0]) : 0, kind = a[1];
    if (!orderId || !['banner', 'story'].includes(kind) || !/^[0-9a-f]{10}$/.test(String(chk || ''))) throw new Error('사용: request <지시 id> --check <값> [--dry] banner|story <plan 과 같은 인자>');
    if (busy(now)) return no(['매일 08:00~09:00(직원 발주 시간)엔 하지 않아요 — 9시 뒤에']);
    const P = kind === 'banner' ? await makeBanner(M, a.slice(2)) : await makeStory(M, a.slice(2), now);
    if (P.stops.length) return no(P.stops); if (P.check !== chk) return no(['plan 때와 지금이 달라요 — plan 부터 다시']);
    if (dry && (kind !== 'banner' || P.op !== 'apply')) return no(['--dry 는 배너 칸 바꾸기에만']);
    if (((await M.cfgGet('vm_jobs')) || {})[P.job] !== true) return no([`VM 스위치가 꺼져 있어요(설정 vm_jobs.${P.job}) — 총괄에게`]);
    const od = (await M.pool.query(`SELECT id, created_by, created_by_id FROM pending_orders WHERE id = $1 AND is_deleted = false`, [orderId])).rows[0]; if (!od) throw new Error('없는 지시입니다: ' + orderId);
    if (P.ownerUsed && Number(od.created_by_id) !== OWNER_ID) return no(['--owner-order 는 대표 계정이 보낸 지시에서만 — 그 지시 번호로']);
    if (P.op === 'noop' && !(Number(od.created_by_id) >= 990000 || /^클코\(/.test(String(od.created_by || '')))) return no(['무변경 저장(noop)은 총괄 시험에만']);
    const made = [];   // #1349 그림 = ①지금 그림을 받아 보관(못 받으면 안 함 = 되돌릴 수 없음) ②새 그림을 report_files 에 → 계획에 파일 번호
    if (P.plan.image) {
        const put = async (name, buf) => { const id = (await M.pool.query(`INSERT INTO report_files (filename, run_id, data, size_bytes) VALUES ($1::text, NULL, $2, $3::int) RETURNING id`, [name, buf, buf.length])).rows[0].id; made.push(id); return id; };
        const undo = async () => { if (made.length) await M.pool.query(`UPDATE report_files SET is_deleted = true WHERE id = ANY($1::int[])`, [made]).catch(() => { }); };
        try {
            for (const k of Object.keys(P.plan.image)) { const sd = V.IMG_SIDES[k], x = P.plan.image[k], u = P.curUrl[k];
                let ob; try { ob = await (M.fetchBuf || fetchBuf)(u); } catch (e) { await undo(); return no([`지금 ${sd.tab} 그림을 보관하지 못했어요(${String(e && e.message || e).slice(0, 60)}) — 되돌릴 수 없어 하지 않았어요`]); }
                const oi = imgInfo(ob); if (!oi || ob.length > V.IMG_MAX) { await undo(); return no([`지금 ${sd.tab} 그림 파일 꼴을 못 읽어 보관하지 못했어요 — 총괄에게`]); }
                const oh = shaBuf(ob), on = imgName(oh, sd, oi.ext); x.prev = { file_id: await put(on, ob), sha: oh, bytes: ob.length, ext: oi.ext, name: on, w: oi.w, h: oi.h, url: String(u).split('?')[0] };
                if (!Number.isInteger(x.file_id)) x.file_id = await put(x.name, P.files[k]); }
        } catch (e) { await undo(); return no(['그림 파일을 올리지 못했어요: ' + String(e && e.message || e).slice(0, 80)]); }
    }
    const op = dry ? 'dry' : P.op, vm = await enqueue(M, orderId, { job: P.job, op, plan: P.plan, ...(P.ownerUsed ? { owner_order: true } : {}) }, kind === 'banner' ? `스토어 홈 배너 · ${{ apply: '칸 바꾸기', noop: '무변경 저장', dry: '연습(적용 안 함)' }[op]}${P.plan.item ? ' · ' + one(P.plan.item.title) : ''}` : `쇼핑 스토리 ${op === 'hide' ? '내리기' : '다시 올리기'} · ${P.plan.title}`);
    if (!vm) { if (made.length) await M.pool.query(`UPDATE report_files SET is_deleted = true WHERE id = ANY($1::int[])`, [made]).catch(() => { }); return no(['스토어 홈 일이 이미 대기·처리 중이에요 — 그것부터 wait']); }
    return { ok: true, vm_order: vm, card: P.card, warnings: P.warns, next: `wait ${vm} → ` + (op === 'dry' ? '연습 결과 확인' : kind === 'banner' ? `verify ${vm} <지시 id> → 2분 30초 뒤 read banner → verify ${vm} <지시 id> <읽은 VM id>` : `read story <지시 id> → verify ${vm} <지시 id> <읽은 VM id>`) };
}
async function wait(M, id, now) {
    const t0 = now();
    for (;;) {
        const r = await vmRow(M, id);
        if (!['대기', '처리중'].includes(r.status)) { const out = { ok: r.status === '완료', vm_order: id, status: r.status, vm_says: String((r.result && (r.result.answer || r.result.error)) || '').slice(0, 900) }; if (r.payload.op === 'read' && r.status === '완료') { const s = await snapOf(M, id, 'read'); if (s && s.setting) out.now = view(s.setting); if (s && s.list) out.now = s.list.map(x => `${x.id} · ${x.st === 'ON' ? '전시중' : '전시중지'}${x.de ? '(기간)' : ''} · ${x.reg} · ${x.t}`).join('\n'); } return out; }
        if (now() - t0 > 15 * 60e3) return { ok: false, vm_order: id, status: r.status, note: 'VM 이 15분 안에 안 끝났어요 — 새 지시를 만들지 말고 나중에 다시 wait' };
        await M.sleep(10000);
    }
}
function diffPaths(a, b, p, out) {   // 달라진 자리 목록(최대 30)
    out = out || []; p = p || ''; if (out.length >= 30) return out;
    if (V.canon(a) === V.canon(b)) return out;
    if (a && b && typeof a === 'object' && typeof b === 'object' && Array.isArray(a) === Array.isArray(b)) { for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) diffPaths(a[k], b[k], p + '/' + k, out); return out; }
    out.push(`${p}: ${JSON.stringify(a === undefined ? null : a).slice(0, 80)} → ${JSON.stringify(b === undefined ? null : b).slice(0, 80)}`); return out;
}
// 네이버가 저장하며 위젯 순번의 빈 번호를 당김(12/1 무변경 저장 실측: 19·20·21 → 18·19·20 · 앞뒤 차례는 같음) — 위젯 이름이 같고 차례가 그대로이며 order 숫자만 다를 때만 알림으로 · 그 밖은 그대로 차이로 봄
function renumber(a, b) {
    const wa = (a && a.widgets) || {}, wb = (b && b.widgets) || {}, ks = Object.keys(wa).sort(), num = v => v && Number.isInteger(v.order);
    if (ks.join() !== Object.keys(wb).sort().join()) return { cur: b, notes: [] };
    const has = ks.filter(k => num(wa[k]) || num(wb[k])); if (has.some(k => !num(wa[k]) || !num(wb[k]))) return { cur: b, notes: [] };
    const seq = w => has.slice().sort((x, y) => w[x].order - w[y].order), uniq = w => new Set(has.map(k => w[k].order)).size === has.length;
    if (!uniq(wa) || !uniq(wb) || seq(wa).join() !== seq(wb).join()) return { cur: b, notes: [] };
    const ch = has.filter(k => wa[k].order !== wb[k].order); if (!ch.length) return { cur: b, notes: [] };
    const cur = JSON.parse(JSON.stringify(b)); for (const k of ch) cur.widgets[k].order = wa[k].order;
    return { cur, notes: ['네이버가 순번을 다시 매겼어요(앞뒤 차례는 같음): ' + ch.sort((x, y) => wa[x].order - wa[y].order).map(k => `${k} ${wa[k].order}→${wb[k].order}`).join(' · ')] };
}
async function verify(M, id, orderId, rid, add, now) {
    const r = await vmRow(M, id), p = r.payload.plan, op = r.payload.op, actor = await M.who(orderId);
    if (['대기', '처리중'].includes(r.status)) return { ok: false, note: 'VM 이 아직 안 끝났어요 — wait 먼저' };
    if (op === 'read' || op === 'dry') throw new Error('읽기·연습은 verify 대상이 아니에요');
    let state, lines = [], backup = '', before = '';
    if (r.payload.job === 'store_banner') {
        const b = await snapOf(M, id, 'before'), a = await snapOf(M, id, 'after');
        if (!b) return { ok: false, state: 'none', note: '누르기 전 원문이 없어요 = 누르지 않고 멈춘 것(VM 글 확인)' };
        backup = `audit ${b.ref}${a ? ' → ' + a.ref : ''}`;
        const notPressed = r.status !== '완료' && /저장은 누르지 않았어요/.test(String((r.result && r.result.error) || ''));
        if (notPressed && !a) return { ok: false, state: 'none', backup, note: '누르지 않고 멈췄어요 — 바뀐 것 없음' };
        let late = null; if (rid !== undefined && rid !== '') { if (!(Number(rid) > id)) throw new Error('VM 이 끝난 뒤에 새로 읽은 번호를 주세요(read banner)'); late = await readSnap(M, Number(rid), 'store_banner'); backup += ' → ' + late.ref; if (Number(r.age) - Number(late.age) < SETTLE_SEC) throw new Error('저장이 끝나고 2분 30초 지난 뒤에 읽은 번호로(센터 값이 늦게 보일 수 있음) — 조금 뒤 read banner 다시'); }
        const cur = late || a, again = `read banner <지시> → verify ${id} <지시> <읽은 VM id>(VM 이 끝나고 2분 30초 뒤)`;
        if (!cur) { state = 'unknown'; lines = ['눌렀을 수 있는데 뒤 값을 못 읽었어요 — ' + again]; }
        else if (p && p.image) {   // #1349 그림 = 그 칸의 계획한 쪽 그림 칸만 달라지고(새 주소는 네이버가 매김) 그 끝 파일 이름이 올린 파일 · 그 밖은 글자까지 그대로
            const idx = (V.itemsOf(b.setting) || []).findIndex(y => y.id === p.item.id), rn = renumber(b.setting, cur.setting), all = diffPaths(V.strip(b.setting), V.strip(rn.cur)), sides = V.imgSides(p);
            const pre = k => `/widgets/promotionManageWidget/generalPromotion/items/${idx}/${V.IMG_SIDES[k].key}`, out = all.filter(d => !sides.some(k => d.startsWith(pre(k) + '/') || d.startsWith(pre(k) + ':')));
            const urlOf = (st, k) => { const it = (V.itemsOf(st) || [])[idx] || {}, im = it[V.IMG_SIDES[k].key]; return String((im && im.url) || ''); }, good = k => /^https:\/\/shop-phinf\.pstatic\.net\//.test(urlOf(rn.cur, k)) && V.baseName(urlOf(rn.cur, k)) === p.image[k].name;
            if (idx < 0 || out.length) { state = 'danger'; lines = ['계획과 다른 자리:', ...out]; }
            else if (sides.every(good)) { state = late ? 'applied' : 'checking'; lines = sides.map(k => `${V.IMG_SIDES[k].tab} 그림: ${V.baseName(urlOf(b.setting, k))} → ${V.baseName(urlOf(rn.cur, k))}`); lines.push(...rn.notes); if (!late) lines.push('확정 = ' + again); }
            else if (!all.length) { state = late ? 'nochange' : 'unknown'; lines = [late ? '눌렀는데 바뀌지 않았어요' : '아직 안 보여요(늦게 보일 수 있음) — ' + again]; }
            else { state = 'danger'; lines = ['그림 칸이 계획과 달라요:', ...all]; }
        }
        else {
            const want = V.expectOf(b.setting, p), rn = renumber(want, cur.setting), gap = diffPaths(V.strip(want), V.strip(rn.cur)), moved = diffPaths(V.strip(b.setting), V.strip(rn.cur));
            if (gap.length && moved.length) { state = 'danger'; lines = ['계획과 다른 자리:', ...gap]; }
            else if (!gap.length) { state = late ? 'applied' : 'checking'; lines = op === 'noop' ? [rn.notes.length ? '순번 말고는 글자까지 그대로' : '설정 전체가 글자까지 그대로'] : moved.slice(); lines.push(...rn.notes); if (!late) lines.push('확정 = ' + again); }
            else { state = late ? 'nochange' : 'unknown'; lines = [late ? '눌렀는데 바뀌지 않았어요' : '아직 안 보여요(늦게 보일 수 있음) — ' + again]; }
        }
    } else {
        const s = await readSnap(M, Number(rid), 'store_story'), r0 = await vmRow(M, Number(rid)); if (!(Number(rid) > id)) throw new Error('VM 이 끝난 뒤에 새로 읽은 번호를 주세요(read story)'); void r0;
        const x = (s.list || []).find(y => y.id === p.id), h = op === 'hide' ? [`${p.hour.slice(0, 10)}T${p.hour.slice(11)}:00:00.000+09:00`, `${p.hour.slice(0, 10)}T${p.hour.slice(11)}:59:59.999+09:00`].map(Date.parse) : null;
        if (!x || x.t !== p.title) { state = 'danger'; lines = ['글이 목록에 없거나 제목이 달라요']; }
        else if (op === 'show') { state = x.st === 'ON' && !x.ds && !x.de ? 'applied' : 'none'; lines = [`지금 ${x.st}${x.de ? ' · 기간 있음' : ''}`]; }
        else if (Date.parse(x.ds) === h[0] && Date.parse(x.de) === h[1]) { const over = now > h[1]; state = over ? (x.st !== 'ON' ? 'applied' : 'waiting') : 'reserved'; lines = [over ? `지금 ${x.st}` : `${Number(p.hour.slice(11)) + 1}시에 내려가요(지금은 아직 보임) — 그 뒤 read story → verify 한 번 더`]; }
        else { state = 'none'; lines = [`지금 ${x.st} · 기간 ${x.ds || '-'} ~ ${x.de || '-'}`]; }
        const b = await snapOf(M, id, 'before'), bx = b && (b.list || []).find(y => y.id === p.id); before = bx ? `${bx.st} · 전시기간 ${bx.ds || '없음'} ~ ${bx.de || '없음'}` : '';
        backup = `audit ${b ? b.ref + ' → ' : ''}${s.ref}`;
    }
    const KO = { applied: '됐어요', checking: '보기엔 됐어요 — 확정 전', unknown: '아직 몰라요 — 다시 request 하지 말고 새로 읽어 확인', nochange: '눌렀는데 바뀌지 않았어요 — 총괄에게', reserved: '기간이 들어갔어요(아직 안 내려감)', waiting: '시가 지났는데 아직 전시중이에요 — 몇 분 뒤 다시', none: '바뀐 것이 없어요', danger: '🔴 계획과 다른 것이 바뀌었어요 — 바로 총괄에게(되돌리기는 묻기)' };
    let ho = null; if (state !== 'none') { try { ho = (await add(M.pool, orderId, { what: `${r.payload.job === 'store_banner' ? '스토어 홈 배너' : '쇼핑 스토리'} ${KO[state]}`, where: `${r.payload.owner_order ? '[대표 지시 순서] ' : ''}${p.item ? p.item.index + 1 + '번 칸 ' + one(p.item.title) : p.title || '무변경 저장'} · VM 지시 ${id}`, before, after: lines.join(' | ').slice(0, 2500), backup, revert: r.payload.job === 'store_banner' ? `read banner → banner-plan <읽기> restore ${id}` : op === 'hide' ? `story-plan <읽기> ${p.id} show(전시기간 「설정안함」으로 · 원래 기간이 있었으면 그 기간으로는 안 돌아감 = before 칸)` : `story-plan <읽기> ${p.id} hide(지금 시로 · 원래 기간 그대로는 안 돌아감 = before 칸)`, left: state === 'applied' ? '' : KO[state] })).ref; } catch (e) { ho = '못 적음(직접 handover.js add): ' + String(e.message).slice(0, 120); } }
    try { await M.audit('store_home_change', 'pending_order', id, { tool: 'store-home', order_id: orderId, job: r.payload.job, op, state, ...(r.payload.owner_order ? { owner_order: true } : {}), lines: lines.slice(0, 20) }, actor); } catch (e) { /* 기록 실패 무시 */ }
    return { ok: state === 'applied' || state === 'reserved' || state === 'checking', confirmed: state === 'applied', state, vm_status: r.status, backup, handover: ho, card: `━━━ ${r.payload.job === 'store_banner' ? '스토어 홈 배너' : '쇼핑 스토리'} 결과 ━━━\n${KO[state]}\n${lines.join('\n')}` };
}
module.exports = { makeBanner, makeStory, plan, read, request, wait, verify, orderCheck, kindOf, setOrder, diffPaths, renumber, busy, view, imgInfo };

if (require.main === module) (async () => {
    const M = require('./_mall'), [cmd, ...a] = process.argv.slice(2), n = s => /^\d{1,9}$/.test(s || '');
    try {
        let out;
        if (cmd === 'read' && n(a[1])) out = await read(M, a[0], Number(a[1]));
        else if (cmd === 'wait' && n(a[0])) out = await wait(M, Number(a[0]), () => Date.now());
        else if (cmd === 'banner-plan' && n(a[0])) out = await plan(M, 'banner', a, Date.now());
        else if (cmd === 'story-plan' && n(a[0])) out = await plan(M, 'story', a, Date.now());
        else if (cmd === 'request') out = await request(M, a, Date.now());
        else if (cmd === 'verify' && n(a[0]) && n(a[1])) out = await verify(M, Number(a[0]), Number(a[1]), a[2], require('./handover.js').add, Date.now());
        else throw new Error('사용: store-home.js read banner|story <지시> | wait <VM> | banner-plan <읽기> <칸> show|hide|text…|image --mobile <파일> --pc <파일> | story-plan <읽기> <글> hide|show | request <지시> --check <값> banner|story … | verify <VM> <지시>');
        console.log(JSON.stringify(out, null, 1)); if (out.ok === false) process.exitCode = 1;
    } catch (e) { console.log(JSON.stringify({ ok: false, error: e.message })); process.exitCode = 1; }
    try { await M.pool.end(); } catch (_) { /* 무시 */ }
})();
