// #1334-C3(대표 12/1) 창구용 — 자사몰 홈의 「고정 자료」(index.html 안 STORE_DATA 한 줄)를 지금 수집본으로 다시 찍기
//   왜: 홈은 느린 망에서 수집본을 5초 안에 못 받으면 문서 안 고정 자료로 그린다 → 가격·옵션·품절을 바꾼 뒤 고정 자료가 낡으면 옛 값이 잠깐 보인다(#1305).
//   node scripts/desk/mall-home.js refresh                 계획만 — 서버본 = 정본 확인 → 임시 폴더에서 조립 → 무엇이 바뀌는지(쓰기 0 · 올리기 0)
//   node scripts/desk/mall-home.js refresh <지시 id>       보관 → 조립 → 「STORE_DATA 한 줄만 바뀜」 단언 → 정본 갱신 → 올림 → 다시 받아 대조 → 실화면 확인
//   node scripts/desk/mall-home.js rollback <지시 id>      그 지시가 만든 보관 파일로 되돌림(서버본 = 정본일 때만)
//   조립 = ~/.akkome/skin-1200/tools/k64/build1305.js 그대로(정본 안의 mergeSnapshot 을 꺼내 돌리는 도구 · 합치기 규칙을 새로 만들지 않음).
//          그 도구는 결과를 고정 폴더(backup-1305·new-1305)에 쓰므로 여기서는 집 폴더를 임시 폴더로 바꿔 부른다(옮겨 둔 되돌리기 판을 덮지 않게).
//   하는 일의 한계: 수집본에 「이미 있는 상품」의 값(가격·옵션·품절·후기 수)만 다시 찍는다. 홈에 없던 새 상품의 자료 줄·담기 연결표(AKM_C24MAP)는 터미널(총괄) 몫.
//   🔴 서버 index.html 을 손으로 고치지 않는다 · build15(AKM_SRC_OLD)·build45 처럼 옛 원본에서 다시 조립하는 길은 쓰지 않는다(#1304~#1305 가 사라짐).
//   🔴 실제 올리기는 미검증(#1334 시공 = 계획 갈래·가짜 올리기 검증까지) — 첫 실제 사용 때 결과의 live 칸을 꼭 볼 것.
'use strict';
const path = require('path'), fs = require('fs'), os = require('os'), crypto = require('crypto');
const { spawnSync } = require('child_process');
const BUILD_SHA = '40b5cb25d93f171879bb5d9c3574425897dff52a43c8bf513697ca7654e95c0f';   // build1305.js(2026-11-27 판) — 도구가 바뀌었으면 멈춘다(저장소 밖 파일이라 해시로 묶음)
const HEAD = '<script>window.STORE_DATA = ';
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
const buildPath = () => path.join(os.homedir(), '.akkome', 'skin-1200', 'tools', 'k64', 'build1305.js');
const tagOf = id => 'desk' + id + 'h';

// 조립 결과가 「STORE_DATA 한 줄만 바뀐 것」인지 — build1305 도 스스로 단언하지만 올리는 쪽에서 한 번 더(순수 함수 · 검증이 그대로 부름)
function checkOnlyStoreData(oldBuf, newBuf) {
    const a = oldBuf.toString('utf8').split('\n'), b = newBuf.toString('utf8').split('\n');
    if (a.length !== b.length) throw new Error(`줄 수가 달라요(${a.length} → ${b.length}) — 올리지 않아요`);
    const diff = []; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) diff.push(i);
    if (!diff.length) return { changed: false, line: null };
    if (diff.length !== 1) throw new Error(`바뀐 줄이 ${diff.length}개예요(1개여야 함 · 줄 ${diff.slice(0, 5).map(i => i + 1).join(',')}) — 올리지 않아요`);
    const i = diff[0];
    if (!a[i].startsWith(HEAD) || !b[i].startsWith(HEAD)) throw new Error('바뀐 줄이 STORE_DATA 줄이 아니에요 — 올리지 않아요');
    const parse = L => JSON.parse(L.slice(L.indexOf('{'), L.lastIndexOf('}') + 1));
    const A = parse(a[i]), B = parse(b[i]);
    if (a[i].slice(L_END(a[i])) !== b[i].slice(L_END(b[i]))) throw new Error('STORE_DATA 줄 꼬리가 달라요 — 올리지 않아요');
    if (A.items.length !== B.items.length || A.items.some((it, k) => String(it.no) !== String(B.items[k].no))) throw new Error('상품 목록(번호·순서)이 달라요 — 올리지 않아요');
    // 최상위 칸 = 이름·순서가 같고, 수집본이 채우는 칸(MAY_CHANGE) 말고는 글자까지 같아야 한다(새 칸이 생기거나 다른 칸이 바뀌면 멈춤)
    if (Object.keys(A).join(',') !== Object.keys(B).join(',')) throw new Error('고정 자료의 칸 이름·순서가 달라요 — 올리지 않아요');
    for (const k of Object.keys(A)) if (!MAY_CHANGE.includes(k) && JSON.stringify(A[k]) !== JSON.stringify(B[k])) throw new Error('건드리면 안 되는 칸이 바뀌었어요: ' + k);
    return { changed: true, line: i + 1, items: B.items.length };
}
const MAY_CHANGE = ['at', 'store', 'items', 'reviews', 'prodReviews', 'reviewsFreshAt'];   // build1305(mergeSnapshot)가 수집본 값으로 채우는 칸(2026-12-01 실측) — 그 밖(source·guides·buyBadges·detailImages·galleries·videos …)은 무접촉
// 평일 08:30~10:30(직원 발주·발송 직전)에는 손님 화면이 바뀌는 쓰기를 하지 않는다(계획 갈래는 됨)
function busyWindow(ms) { const k = new Date(ms + 9 * 3600e3), dow = k.getUTCDay(), hm = k.getUTCHours() * 60 + k.getUTCMinutes(); return dow >= 1 && dow <= 5 && hm >= 8 * 60 + 30 && hm < 10 * 60 + 30; }
const BUSY = { ok: false, stopped: true, why: '평일 08:30~10:30(발송 직전)엔 바꾸지 않아요 — 10:30 뒤에 같은 명령으로', note: '바꾼 것 없음' };
// 인수인계 한 줄(#1334 handover.js) — 못 적어도 본 일은 그대로
async function handover(M, orderId, item) { try { const r = await (M.handover || require('./handover.js').add)(M.pool, orderId, item); return (r && r.ref) || null; } catch (e) { return '못 적음(직접 handover.js add): ' + String(e && e.message || e).slice(0, 120); } }
function L_END(L) { return L.lastIndexOf('}') + 1; }

// 임시 집 폴더에서 build1305 실행 → { rep, out(Buffer) } · 임시 폴더는 여기서 지운다
function build(ROOT, baseSha12, run = spawnSync) {
    const tool = buildPath();
    if (!fs.existsSync(tool)) throw new Error('조립 도구가 없어요: ' + tool + ' — 총괄에게(skin-1200 도구를 옮겨야 해요)');
    if (sha(fs.readFileSync(tool)) !== BUILD_SHA) throw new Error('조립 도구(build1305.js)가 알고 있는 판과 달라요 — 총괄에게 알려 주세요(도구가 바뀌었으면 이 명령의 해시도 같이 바꿔야 해요)');
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'akm-home-'));
    try {
        fs.mkdirSync(path.join(tmp, '.akkome', 'skin-1200'), { recursive: true });
        const r = run(process.execPath, [tool, ROOT], { cwd: ROOT, encoding: 'utf8', timeout: 120000, windowsHide: true, maxBuffer: 32 * 1024 * 1024, env: { ...process.env, HOME: tmp, USERPROFILE: tmp, AKM_BASE: baseSha12, AKM_TAG: 'r' } });
        const outText = String(r.stdout || '') + (r.stderr ? '\n' + r.stderr : '');
        if (r.status !== 0) throw new Error('조립이 멈췄어요: ' + outText.trim().split(/\r?\n/).slice(-2).join(' / ').slice(0, 240));
        const nf = path.join(tmp, '.akkome', 'skin-1200', 'new-r', 'index.html'), rf = path.join(tmp, '.akkome', 'skin-1200', 'new-r', 'report.json');
        if (!fs.existsSync(nf) || !fs.existsSync(rf)) throw new Error('조립 결과 파일이 없어요');
        return { out: fs.readFileSync(nf), rep: JSON.parse(fs.readFileSync(rf, 'utf8')) };
    } finally { try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (_) { } }
}
const summary = rep => ({ snapshot_at: rep.snap_at, snapshot_age_min: rep.snap_age_min, products_hit: rep.hit, fixed_data_was: Array.isArray(rep.at) ? rep.at[0] : null, changes: (rep.items || []).map(s => String(s).slice(0, 160)), bytes: rep.bytes });

async function refresh(M, orderId, deps = {}) {
    const doBuild = deps.build || build, live = deps.liveRead || M.liveRead;
    if (orderId && busyWindow(deps.now ? deps.now() : Date.now())) return { ...BUSY };
    const m = await M.serverMatches();
    if (!m.same) return { ok: false, stopped_at: '① 서버 원본 대조', why: `서버 화면 파일이 정본과 달라요(서버 ${m.server.sha} · 정본 ${m.local.sha}) — 다른 창이 더 새 것을 올렸을 수 있어 덮지 않고 멈춥니다(총괄에게)` };
    const oldBuf = M.readLocal(); const b = doBuild(M.ROOT, sha(oldBuf).slice(0, 12));
    const chk = checkOnlyStoreData(oldBuf, b.out), sum = summary(b.rep);
    const head = { base: m.local.sha, new_sha: sha(b.out).slice(0, 12), only_store_data_line: true, changed: chk.changed, ...sum };
    if (!orderId) return { ...head, note: chk.changed ? '계획만 — 아직 아무것도 바꾸지 않았어요(실행하려면 끝에 지시 id) · 바뀌는 것은 홈 문서 안 고정 자료 한 줄뿐이에요' : '고정 자료가 이미 지금 수집본과 같아요 — 바꿀 것 없음' };
    if (!chk.changed) return { ok: true, ...head, note: '고정 자료가 이미 지금 수집본과 같아요 — 올리지 않았어요' };
    const actor = await M.who(orderId), tag = tagOf(orderId);
    const backup = M.backupTo(tag);   // 같은 지시로 두 번이면 여기서 멈춤(보관 파일이 이미 있음)
    await M.stepLog(orderId, '자사몰 홈 고정 자료: 정본 갱신 → 올리는 중');
    fs.writeFileSync(M.FILE, b.out);
    let up;
    try { up = await M.serverPut(b.out); }
    catch (e) {
        // 올리기가 오류로 끝나도 서버에는 들어갔을 수 있다 → 서버본을 다시 받아 본 대로 적는다(짐작으로 「서버는 그대로」라고 쓰지 않음)
        const why = String(e.message).slice(0, 120); let now = null; try { now = await M.serverMatches(); } catch (_) { now = null; }
        if (now && now.same) up = { size: b.out.length, same: true, after_error: why };   // 정본(새 판) = 서버본 → 올라간 것
        else {
            const srvOld = !!now && now.server.sha === head.base;
            if (srvOld) fs.copyFileSync(backup, M.FILE);   // 서버가 옛 판 그대로일 때만 정본도 옛 판으로
            await M.audit('update', 'mall_home', orderId, { order_id: orderId, stopped_at: '올리기', why, server_now: now ? now.server.sha : '못 읽음', local_restored: srvOld }, actor);
            return { ok: false, stopped_at: '③ 올리기', why: srvOld ? '올리기 실패 — 서버는 옛 판 그대로(다시 받아 확인) · 정본도 보관본으로 되돌렸어요: ' + why
                : `올리기 실패 — 서버본을 ${now ? '다시 받아 보니 옛 판도 새 판도 아니에요(' + now.server.sha + ')' : '다시 못 받았어요'} · 정본은 새 판 그대로 뒀어요 → 총괄에게 바로(보관본 ${path.basename(backup)}): ` + why, backup: path.basename(backup), ...head };
        }
    }
    if (!up.same) { await M.audit('update', 'mall_home', orderId, { order_id: orderId, stopped_at: '올린 뒤 대조', backup: path.basename(backup) }, actor); return { ok: false, stopped_at: '④ 올린 뒤 대조', why: '올린 뒤 다시 받은 파일이 달라요 — 총괄에게 바로 알려 주세요', backup: path.basename(backup), ...head }; }
    await M.stepLog(orderId, '자사몰 홈 고정 자료: 실화면 확인');
    const no = String((M.storeData(b.out.toString('utf8')).D.items[0] || {}).no || ''); let lv;
    try { const r = await live(no); lv = { no, opened: true, rows_on_screen: r.rows, page_errors: (r.errs || []).length }; } catch (e) { lv = { no, opened: false, err: String(e.message).slice(0, 80) }; }
    await M.cfgSet('mall_home_last', { at: new Date().toISOString(), order_id: orderId, by: actor, backup: path.basename(backup), from: head.base, to: head.new_sha });
    await M.audit('update', 'mall_home', orderId, { order_id: orderId, changed: true, from: head.base, to: head.new_sha, backup: path.basename(backup), summary: sum, live: lv }, actor);
    const ho = await handover(M, orderId, { what: '자사몰 홈 고정 자료 다시 찍어 올림(가격·옵션·품절·후기 수를 지금 수집본으로)', where: '카페24 skin6 index.html · 나스 정본', before: '정본 ' + head.base, after: '정본 ' + head.new_sha + (lv.opened && lv.page_errors === 0 ? '' : ' · 실화면 확인 안 됨'), backup: path.basename(backup), revert: `node scripts/desk/mall-home.js rollback ${orderId}`, left: '노트북(터미널) 정본은 낡음 → 터미널에서 홈을 고치기 전에 home-sync.js pull' });
    return { ok: lv.opened && lv.page_errors === 0, uploaded: true, ...head, backup: path.basename(backup), live: lv, handover: ho, undo: `node scripts/desk/mall-home.js rollback ${orderId}`,
        note: (lv.opened && lv.page_errors === 0 ? '홈 고정 자료를 다시 찍어 올렸어요 · 실화면이 오류 없이 열려요' : '올리기는 됐는데 실화면 확인이 안 됐어요 — 몇 분 뒤 mall-sync.js check 로 다시 보고, 화면 오류면 바로 rollback') + ' · 손님 화면은 카페24 캐시로 5~10분 뒤 바뀌어요 · 노트북(터미널) 정본은 낡았으니 터미널에서 홈을 고치기 전에 home-sync.js pull' };
}
async function rollback(M, orderId, deps = {}) {
    if (busyWindow(deps.now ? deps.now() : Date.now())) return { ...BUSY };
    const actor = await M.who(orderId), backup = path.join(M.SKIN_DIR, `index_pre${tagOf(orderId)}_backup.html`);
    if (!fs.existsSync(backup)) throw new Error('그 지시가 만든 보관 파일이 없어요: ' + path.basename(backup));
    const m = await M.serverMatches(); if (!m.same) throw new Error('서버 화면 파일이 지금 정본과 달라요 — 그 뒤에 다른 반영이 있었을 수 있어 되돌리지 않고 멈춥니다(총괄에게)');
    // 그 지시가 올린 판이 「지금 판」일 때만 되돌린다 — 그 뒤 mall-sync·mall-guide·다른 refresh 가 올렸으면 그 반영까지 같이 사라지므로 멈춤
    const last = M.cfgGet ? await M.cfgGet('mall_home_last') : null;
    if (!last || Number(last.order_id) !== Number(orderId) || last.to !== m.local.sha) throw new Error(`지금 홈은 그 지시가 올린 판이 아니에요(지금 ${m.local.sha} · 그 지시가 올린 판 ${last && Number(last.order_id) === Number(orderId) ? last.to : '기록 없음'}) — 그 뒤 다른 반영이 있었어요 · 되돌리지 않았어요(총괄에게)`);
    const keep = path.join(M.SKIN_DIR, `index_pre${tagOf(orderId)}_undone.html`); if (fs.existsSync(keep)) throw new Error('이미 한 번 되돌린 지시예요(' + path.basename(keep) + ' 가 있음) — 총괄에게');
    fs.copyFileSync(M.FILE, keep);
    const buf = fs.readFileSync(backup); let up; try { up = await M.serverPut(buf); } catch (e) { throw new Error('되돌리기 올리기가 오류로 끝났어요 — 서버에 들어갔는지 모름 · 정본은 그대로 뒀어요 → 총괄에게 바로: ' + e.message); }
    if (up.same) fs.copyFileSync(backup, M.FILE);   // 서버가 보관본과 같아진 것을 확인했을 때만 정본도 바꾼다
    await M.audit('update', 'mall_home', orderId, { mode: 'rollback', order_id: orderId, backup: path.basename(backup), kept: path.basename(keep), upload: up }, actor);
    const ho = up.same ? await handover(M, orderId, { what: '자사몰 홈 고정 자료 되돌림(다시 찍기 전 판으로)', where: '카페24 skin6 index.html · 나스 정본', before: '정본 ' + m.local.sha, after: '보관본 ' + path.basename(backup), backup: path.basename(keep), left: '노트북(터미널) 정본은 home-sync.js pull 로 맞추기' }) : null;
    return { ok: up.same, rolled_back_to: path.basename(backup), kept_new_as: path.basename(keep), upload: up, handover: ho, note: up.same ? '홈을 다시 찍기 전 파일로 되돌렸어요(실화면은 5~10분 안에 바뀜)' : '올린 뒤 다시 받은 파일이 보관본과 달라요 — 정본은 안 바꿨어요 → 총괄에게 바로' };
}

module.exports = { checkOnlyStoreData, build, refresh, rollback, busyWindow, BUILD_SHA, MAY_CHANGE };

if (require.main === module) (async () => {
    const M = require('./_mall');
    const args = process.argv.slice(2), cmd = args.shift(), orderId = /^\d{1,9}$/.test(String(args[0] || '')) ? parseInt(args[0], 10) : null;
    try {
        let out;
        if (cmd === 'refresh') out = await refresh(M, orderId);
        else if (cmd === 'rollback' && orderId) out = await rollback(M, orderId);
        else throw new Error('사용: mall-home.js refresh [지시 id] | rollback <지시 id>  (지시 id 를 빼면 계획만)');
        console.log(JSON.stringify(out, null, 1));
    } catch (e) { console.log(JSON.stringify({ ok: false, error: e.message })); process.exitCode = 1; }
    try { await M.pool.end(); } catch (_) { }
})();
