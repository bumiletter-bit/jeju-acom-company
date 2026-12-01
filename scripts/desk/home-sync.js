// #1334-C2 노트북용 — 자사몰 홈 정본 세 곳(카페24 서버 · 나스 정본 · 노트북 정본) 맞추기
//   구도(대표 12/1 · 총괄 확정) = 「나스가 정본 · 노트북은 받아 쓰기」. 창구(나스)가 홈을 올리면 노트북 정본은 낡는다 →
//   노트북에서 홈을 고치기 전에 pull, 노트북에서 올린 뒤에는 push-nas.
//   node scripts/desk/home-sync.js status                 세 곳 sha 비교만(읽기)
//   node scripts/desk/home-sync.js pull [--go]            서버본 → 노트북 정본(옛 것은 index_pre<꼬리표>_backup.html 로 보관) + 상세 매핑(c24-map-new-246.json)은 나스 것 → 노트북
//   node scripts/desk/home-sync.js push-nas [--go] [--map] 노트북 정본 → 나스 정본(나스 옛 것 보관) · 노트북 정본 = 서버본일 때만 · --map = 상세 매핑도 노트북 → 나스
//   --go 가 없으면 계획만(쓰기 0). --tag <글> = 보관 파일 꼬리표(기본 sync-월일시분).
//   🔴 노트북에서만 돌린다(나스 비번 ~/.akkome/nas.txt · 찍지 않음). 카페24 서버에는 쓰지 않는다(받기만). 나스 쓰기 = 정본 폴더의 두 파일뿐.
'use strict';
const path = require('path'), fs = require('fs'), crypto = require('crypto');
const ROOT = path.join(__dirname, '..', '..');
require(path.join(ROOT, 'node_modules', 'dotenv')).config({ path: path.join(ROOT, '.env') });
const REL = ['_참고자료', '카페24스킨백업', 'scripts'];
const L_DIR = path.join(ROOT, ...REL), L_HOME = path.join(L_DIR, 'skin6-work-final', 'index.html'), L_MAP = path.join(L_DIR, 'c24-map-new-246.json');
const N_DIR = '/volume1/docker/akkome/home/.akkome/skin-1200/정본/카페24스킨백업/scripts';
const N_HOME = N_DIR + '/skin6-work-final/index.html', N_MAP = N_DIR + '/c24-map-new-246.json';
const REMOTE = '/sde_design/skin6/index.html', OWNER = '1001:100';
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
const s12 = h => (h ? h.slice(0, 12) : null);
const args = process.argv.slice(2), cmd = args[0], GO = args.includes('--go'), MAP = args.includes('--map');
const tagAt = args.indexOf('--tag');
const kst = new Date(Date.now() + 9 * 3600000).toISOString();
const TAG = (tagAt >= 0 && args[tagAt + 1] ? String(args[tagAt + 1]) : 'sync-' + kst.slice(5, 7) + kst.slice(8, 10) + kst.slice(11, 13) + kst.slice(14, 16)).replace(/[^0-9A-Za-z_-]/g, '');

async function serverGet() {
    const e = process.env;
    if (!e.CAFE24_FTP_HOST || !e.CAFE24_FTP_USER || !e.CAFE24_FTP_PASS) throw new Error('스킨 서버 접속 값(.env CAFE24_FTP_*)이 없어요');
    const Client = require(path.join(ROOT, 'node_modules', 'ssh2-sftp-client')); const c = new Client();
    await c.connect({ host: e.CAFE24_FTP_HOST, port: parseInt(e.CAFE24_FTP_PORT || '3822', 10), username: e.CAFE24_FTP_USER, password: e.CAFE24_FTP_PASS, readyTimeout: 20000 });
    try { return await c.get(REMOTE); } finally { await c.end().catch(() => { }); }
}
const nas = () => require('./pack-keys.js').nasExec;
/* 나스 명령은 sh -c '…' 한 겹만(작은따옴표를 겹치면 나스 쪽에서 깨진다 · #1334 실측) — 경로는 큰따옴표로 */
async function nasSha(file) {
    const o = await nas()(`sh -c 'if [ -f "${file}" ]; then sha256sum "${file}" | cut -c1-64; else echo none; fi'`, true);
    const h = String(o).trim().split(/\s+/).pop();
    return h === 'none' ? null : h;
}
async function nasGet(file) { return nas()(`sh -c 'cat "${file}"'`, true, true); }
/* 나스 한 파일 쓰기 — 쓰는 명령 안에서: ①지금 나스 sha 가 아까 읽은 값(expect · 없었으면 null)과 같은지 다시 봄 ②보관 파일이 이미 있으면 멈춤(덮지 않음)
   ③옛 것 보관(실패하면 멈춤) ④같은 폴더 임시 이름에 쓰고 sha 확인 뒤 mv(반쯤 쓴 파일이 정본 자리에 놓이지 않게). 어디서 멈추든 임시 파일은 치운다. */
const PUT_WHY = { 3: '쓰려는 사이 나스 정본이 바뀌었어요(다른 창이 올린 것일 수 있음) — status 로 다시 확인', 4: '나스에 같은 이름의 보관 파일이 이미 있어요 — --tag 를 바꿔 주세요', 5: '나스 옛 정본 보관(cp)에 실패했어요 — 쓰지 않았어요', 6: '나스에 쓴 임시 파일의 sha 가 달라요 — 정본은 그대로' };
async function nasPut(file, buf, keepAs, expect) {
    const tmp = '/tmp/akm-home-sync.' + process.pid, want = sha(buf);
    await nas()(`sh -c 'umask 077; cat > ${tmp}'`, false, false, buf);
    const sh = `F="${file}"; K="${keepAs}"; T="${file}.sync-tmp"; cur=none; if [ -f "$F" ]; then cur=$(sha256sum "$F" | cut -c1-64); fi; `
        + `if [ "$cur" != "${expect || 'none'}" ]; then rm -f ${tmp}; exit 3; fi; `
        + `if [ -e "$K" ]; then rm -f ${tmp}; exit 4; fi; `
        + `if [ -f "$F" ]; then cp -p "$F" "$K" || { rm -f ${tmp}; exit 5; }; fi; `
        + `cp ${tmp} "$T" && chown ${OWNER} "$T" && chmod 600 "$T" || { rm -f ${tmp} "$T"; exit 6; }; `
        + `if [ "$(sha256sum "$T" | cut -c1-64)" != "${want}" ]; then rm -f ${tmp} "$T"; exit 6; fi; `
        + `mv -f "$T" "$F"; rc=$?; rm -f ${tmp} "$T"; exit $rc`;
    try { await nas()(`sh -c '${sh}'`, true); }
    catch (e) { await nas()(`sh -c 'rm -f ${tmp}'`, false).catch(() => { }); const m = /exit (\d+)/.exec(String(e && e.message)); throw new Error((m && PUT_WHY[m[1]]) || String(e && e.message || e)); }
    return nasSha(file);
}
const readL = f => (fs.existsSync(f) ? fs.readFileSync(f) : null);

async function state(withServer) {
    const lh = readL(L_HOME), lm = readL(L_MAP);
    let nasErr = null;   /* 나스에 못 닿아도 서버·노트북 쪽은 읽는다(pull 의 홈 받기는 나스 없이도 됨) */
    const nasBoth = (async () => { try { return [await nasSha(N_HOME), await nasSha(N_MAP)]; } catch (e) { nasErr = String(e && e.message || e).slice(0, 120); return [null, null]; } })();
    const [srv, [nh, nm]] = await Promise.all([withServer ? serverGet() : null, nasBoth]);
    return { srv, lh, lm, nasErr, home: { server: srv ? sha(srv) : null, nas: nh, notebook: lh ? sha(lh) : null }, map: { nas: nm, notebook: lm ? sha(lm) : null } };
}
const view = st => ({
    ...(st.nasErr ? { nas_error: '나스에 못 닿았어요: ' + st.nasErr } : {}),
    home: { server: s12(st.home.server), nas: s12(st.home.nas), notebook: s12(st.home.notebook), all_same: !!st.home.server && st.home.server === st.home.nas && st.home.nas === st.home.notebook },
    map: { nas: s12(st.map.nas), notebook: s12(st.map.notebook), same: !!st.map.nas && st.map.nas === st.map.notebook },
});

module.exports = { nasPut, nasSha };   /* 검증용(시험 파일로 쓰기 명령 꼴 확인) */
if (require.main === module) (async () => {
    if (cmd === 'status') {
        const st = await state(true), v = view(st), todo = [];
        if (st.home.server !== st.home.notebook) todo.push('노트북 정본이 서버본과 달라요 → 노트북에서 홈을 고치기 전에 pull');
        if (st.nasErr) return console.log(JSON.stringify({ ok: false, ...v, todo: todo.concat(['나스 쪽은 못 읽었어요 — 나스가 켜져 있는지·같은 망인지 확인 뒤 다시']) }, null, 1));
        if (st.home.server !== st.home.nas) todo.push('나스 정본이 서버본과 달라요 → 노트북에서 올린 직후라면 push-nas · 아니면 누가 서버를 바꿨는지 먼저 확인');
        if (!v.map.same) todo.push('상세 매핑(c24-map-new-246.json)이 달라요 → 창구가 연결을 더했으면 pull · 노트북에서 더했으면 push-nas --map');
        return console.log(JSON.stringify({ ok: true, ...v, todo }, null, 1));
    }
    if (cmd === 'pull') {
        const st = await state(true), plan = [];
        const homeDiff = st.home.server !== st.home.notebook, mapDiff = !!st.map.nas && st.map.nas !== st.map.notebook;
        const keepH = path.join(path.dirname(L_HOME), `index_pre${TAG}_backup.html`), keepM = path.join(L_DIR, `c24-map-new-246_pre${TAG}_backup.json`);
        if (homeDiff) plan.push(`서버본(${s12(st.home.server)} · ${st.srv.length}b) → 노트북 정본(지금 ${s12(st.home.notebook)}) · 옛 것 보관 ${path.basename(keepH)}`);
        if (mapDiff) plan.push(`나스 상세 매핑(${s12(st.map.nas)}) → 노트북(지금 ${s12(st.map.notebook)}) · 옛 것 보관 ${path.basename(keepM)}`);
        if (st.nasErr) plan.push('⚠ 나스에 못 닿아 상세 매핑은 건너뜁니다(홈 정본 받기는 그대로) — ' + st.nasErr);
        else if (st.home.server !== st.home.nas) plan.push(`⚠ 나스 정본(${s12(st.home.nas)})도 서버본과 달라요 — 이 명령은 나스를 바꾸지 않아요`);
        if (!GO || (!homeDiff && !mapDiff)) return console.log(JSON.stringify({ ok: true, dry: !GO, changed: false, plan: plan.length ? plan : ['바꿀 것 없음(노트북 = 서버 · 매핑 같음)'], ...view(st) }, null, 1));
        /* 검사는 전부 쓰기 앞에서(홈만 쓰고 매핑에서 멈추는 반쪽 상태를 만들지 않게) */
        if (homeDiff && fs.existsSync(keepH)) throw new Error('보관 파일이 이미 있어요: ' + path.basename(keepH) + ' — --tag 를 바꿔 주세요(아무것도 쓰지 않았어요)');
        if (mapDiff && fs.existsSync(keepM)) throw new Error('보관 파일이 이미 있어요: ' + path.basename(keepM) + ' — --tag 를 바꿔 주세요(아무것도 쓰지 않았어요)');
        let mapBuf = null;
        if (mapDiff) { mapBuf = await nasGet(N_MAP); if (sha(mapBuf) !== st.map.nas) throw new Error('나스 매핑을 받는 사이 바뀌었어요 — 다시 실행(아무것도 쓰지 않았어요)'); try { JSON.parse(mapBuf.toString('utf8')); } catch (e) { throw new Error('나스 매핑이 JSON 이 아니에요 — 아무것도 쓰지 않았어요'); } }
        if (homeDiff) { if (st.lh) fs.copyFileSync(L_HOME, keepH); fs.mkdirSync(path.dirname(L_HOME), { recursive: true }); fs.writeFileSync(L_HOME, st.srv); }
        if (mapDiff) { if (st.lm) fs.copyFileSync(L_MAP, keepM); fs.writeFileSync(L_MAP, mapBuf); }
        const after = await state(false);
        return console.log(JSON.stringify({ ok: true, changed: true, done: plan, notebook_home: s12(after.home.notebook), equals_server: after.home.notebook === st.home.server, map_same: after.nasErr ? null : after.map.nas === after.map.notebook, revert: [homeDiff && st.lh ? `${path.basename(keepH)} 를 index.html 로 복사` : null, mapDiff && st.lm ? `${path.basename(keepM)} 를 c24-map-new-246.json 으로 복사` : null].filter(Boolean) }, null, 1));
    }
    if (cmd === 'push-nas') {
        const st = await state(true), plan = [];
        if (!st.lh) throw new Error('노트북 정본이 없어요: ' + L_HOME);
        if (st.nasErr) throw new Error('나스에 못 닿았어요 — ' + st.nasErr);
        if (st.home.notebook !== st.home.server) return console.log(JSON.stringify({ ok: false, error: '노트북 정본이 서버본과 달라요 — 나스에 맞추는 것은 「서버에 올린 그 파일」뿐이에요(먼저 올리거나 pull)', ...view(st) }, null, 1));
        const homeDiff = st.home.nas !== st.home.notebook, mapDiff = MAP && st.map.nas !== st.map.notebook;
        const keepH = N_DIR + `/skin6-work-final/index_pre${TAG}_backup.html`, keepM = N_DIR + `/c24-map-new-246_pre${TAG}_backup.json`;
        if (homeDiff) plan.push(`노트북 정본(${s12(st.home.notebook)}) → 나스 정본(지금 ${s12(st.home.nas)}) · 나스 옛 것 보관 index_pre${TAG}_backup.html`);
        if (mapDiff) plan.push(`노트북 상세 매핑(${s12(st.map.notebook)}) → 나스(지금 ${s12(st.map.nas)}) · 나스 옛 것 보관`);
        if (!MAP && st.map.nas !== st.map.notebook) plan.push('ℹ 상세 매핑이 달라요 — 노트북 것을 나스에 넣으려면 --map(창구가 더한 연결이 있으면 지워지니 먼저 pull)');
        if (!GO || (!homeDiff && !mapDiff)) return console.log(JSON.stringify({ ok: true, dry: !GO, changed: false, plan: plan.length ? plan : ['바꿀 것 없음(나스 = 노트북 = 서버)'], ...view(st) }, null, 1));
        const out = {};
        if (mapDiff) { try { JSON.parse(st.lm.toString('utf8')); } catch (e) { throw new Error('노트북 매핑이 JSON 이 아니에요 — 아무것도 쓰지 않았어요'); } }
        if (homeDiff) { out.nas_home = await nasPut(N_HOME, st.lh, keepH, st.home.nas); if (out.nas_home !== st.home.notebook) throw new Error('나스에 쓴 뒤 sha 가 달라요 — 나스 보관본 index_pre' + TAG + '_backup.html 확인'); }
        if (mapDiff) { out.nas_map = await nasPut(N_MAP, st.lm, keepM, st.map.nas); if (out.nas_map !== st.map.notebook) throw new Error('나스 매핑을 쓴 뒤 sha 가 달라요'); }
        return console.log(JSON.stringify({ ok: true, changed: true, done: plan, nas_home: s12(out.nas_home || st.home.nas), nas_map: s12(out.nas_map || st.map.nas), revert: '나스 정본 폴더의 index_pre' + TAG + '_backup.html(매핑은 c24-map-new-246_pre' + TAG + '_backup.json)을 제자리 이름으로 복사' }, null, 1));
    }
    console.log('사용: node scripts/desk/home-sync.js status | pull [--go] [--tag 글] | push-nas [--go] [--map] [--tag 글]');
    process.exitCode = 1;
})().catch(e => { console.log(JSON.stringify({ ok: false, error: String(e && e.message || e).slice(0, 300) })); process.exitCode = 1; });
