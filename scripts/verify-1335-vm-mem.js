// #1335-D 검증 — vm-watch.js 메모리 재기(지시 끝난 뒤)·어사이드 다시 열기 2단 · 브라우저·DB·실VM 0(가볍게)
//   실행: node scripts/verify-1335-vm-mem.js
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), cp = require('child_process');
if (!process.env.V1335D) {   // 설정(환경 변수)마다 새 프로세스로
    let bad = 0;
    for (const env of [{}, { VM_ASIDE_RECYCLE_SOFT_MB: '0' }, { VM_ASIDE_RECYCLE_MB: '0' }, { VM_ASIDE_SOFT_IDLE_MIN: '30', VM_ASIDE_RECYCLE_SOFT_MB: '8000', VM_MEM_AFTER_MS: '60000' }, { VM_MEM_MS: '0' }, { VM_ASIDE_RECYCLE_SOFT_MB: '2000' }]) { const T = fs.mkdtempSync(path.join(os.tmpdir(), 'v1335d-')); const r = cp.spawnSync(process.execPath, [__filename], { env: { ...process.env, VM_ASIDE_RECYCLE_SOFT_MB: '', VM_ASIDE_RECYCLE_MB: '', VM_ASIDE_SOFT_IDLE_MIN: '', VM_MEM_AFTER_MS: '', VM_MEM_MS: '', ...env, V1335D: JSON.stringify(env), USERPROFILE: T, HOME: T }, encoding: 'utf8' }); process.stdout.write(r.stdout); if (r.status) { bad++; process.stdout.write(r.stderr.slice(0, 1500)); } fs.rmSync(T, { recursive: true, force: true }); }
    console.log(bad ? `\n결과: 실패 묶음 ${bad}` : '\n결과: 여섯 묶음 전부 통과'); process.exit(bad ? 1 : 0);
}
const log0 = console.log; let pass = 0, fail = 0; const ok = (n, c, x) => { c ? pass++ : fail++; log0((c ? '  ✅ ' : '  ❌ ') + n + (c || x === undefined ? '' : ' → ' + JSON.stringify(x).slice(0, 300))); };
console.log = () => { };
const E = JSON.parse(process.env.V1335D), W = require('./vm/vm-watch.js'), st = () => { try { return JSON.parse(fs.readFileSync(W.KEEP_STATE, 'utf8')); } catch (e) { return {}; } }, wipe = () => { try { fs.unlinkSync(W.KEEP_STATE); } catch (e) { /* 없음 */ } };
let kills = 0, reads = 0, free = 9000; W._setAsideKill(() => { kills++; return true; }); W._setMem(() => { reads++; return { free_mb: free, total_mb: 15339 }; }); W._setKeep(() => ({}), async () => true); W._setRecycleAt('');
const T0 = Date.UTC(2026, 11, 1, 6), M = 60000, H = 60 * M;
const at = async (mb, t, opt) => { free = mb; await W.memMaybe(true); return W.asideRecycleMaybe(t, opt); };
(async () => {
    log0('— ' + JSON.stringify(E));
    if (!Object.keys(E).length) {
        W.RUN.done_at = T0; wipe();
        ok('5GB 아래라도 쉰 지 9분 = 안 끔', (await at(4500, T0 + 9 * M)) === null && kills === 0);
        let r = await at(4500, T0 + 10 * M); ok('쉰 지 10분 = 미리 다시 열기(soft) · 기록 · 유지 틱 당김', r && r.why === 'soft' && kills === 1 && st().aside_recycle_why === 'soft' && st().keep_retry === 1 && st().aside_since_n === 0, [r, st()]);
        ok('2시간 안엔 미리 또 안 끔', (await at(4500, T0 + 10 * M + 119 * M)) === null && kills === 1); ok('2시간 뒤 = 됨', (await at(4500, T0 + 10 * M + 121 * M)).why === 'soft' && kills === 2);
        wipe(); W._setRecycleAt('6:30'); const d = Date.UTC(2026, 11, 1, 21, 35); r = await at(9000, d); ok('하루 1번 종전', r && r.why === 'daily'); ok('하루 1번 뒤 1시간 = 미리 안 끔', (await at(4500, d + 65 * M)) === null); W._setRecycleAt('');
        wipe(); kills = 0; ok('여유 5,120MB = 안 끔', (await at(5120, T0 + H)) === null); ok('5,119MB = 끔', (await at(5119, T0 + H)).why === 'soft');
        wipe(); ok('대기 지시가 있으면 미리 안 끔', (await at(4500, T0 + H, { idle: false })) === null); ok('대기 지시가 있으면 3GB 아래도 그 지시부터', (await at(2500, T0 + H, { idle: false })) === null); ok('바닥 2배(2GB) 아래면 대기가 있어도 끔', (await at(2000, T0 + H, { idle: false })).why === 'low');
        wipe(); W.RUN.done_at = T0; ok('3GB 아래 = 쉰 시간 안 봄(종전)', (await at(3000, T0 + M, { idle: true })).why === 'low'); ok('막 다시 연 뒤 3GB 아래가 또 = 2시간 막이(종전)', (await at(3000, T0 + 30 * M)) === null);
        wipe(); r = await at(4500, T0 + H); ok('미리 연 뒤 3GB 아래로 떨어지면 막지 않음', r.why === 'soft' && (await at(2900, T0 + 2 * H - M)).why === 'low');
        wipe(); fs.mkdirSync(path.dirname(W.LOCK), { recursive: true }); fs.writeFileSync(W.LOCK, '99999'); kills = 0; ok('남의 잠금 = 미리도 안 끔', (await at(4500, T0 + H)) === null && kills === 0 && fs.existsSync(W.LOCK)); fs.unlinkSync(W.LOCK);
        W.MEM.at = 0; W.MEM.free_mb = null; ok('못 쟀으면 안 끔', (await W.asideRecycleMaybe(T0 + H)) === null);
        // 지시 끝난 뒤
        wipe(); free = 7000; const n0 = Date.now(); W.MEM.at = n0 - 4 * M; reads = 0; await W.afterOrder(n0); ok('4분 전에 쟀으면 안 잼 · 처리 수 1', reads === 0 && st().aside_since_n === 1 && W.RUN.done_at === n0); W.MEM.at = n0 - 5 * M; await W.afterOrder(n0); ok('5분 지났으면 바로 잼(1시간 안 기다림)', reads === 1 && W.MEM.free_mb === 7000 && st().aside_since_n === 2);
        const q = [], db = { query: async (s, a) => { if (/vm_heartbeat/.test(s)) q.push(JSON.parse(a[0])); return { rows: [] }; } }; await W.heartbeat(db, 'idle'); ok('heartbeat.recycle = 처리 수', q[0].recycle.since_n === 2 && q[0].recycle.at === null, q[0]); free = 2500; await W.memMaybe(true); await W.asideRecycleMaybe(T0 + H); await W.heartbeat(db, 'idle'); ok('다시 열면 시각·까닭 · 처리 수 0', q[1].recycle.why === 'low' && q[1].recycle.since_n === 0 && /T07:00/.test(q[1].recycle.at), q[1]); ok('이 칸에 손님·열쇠 글 없음', Object.keys(q[1].recycle).join() === 'at,why,since_n');
        wipe(); ok('기록이 없으면 칸 없음', !Object.keys(W.hbRecycle()).length);
        W._setMem(() => { throw new Error('x'); }); W.MEM.at = 0; let e = 0; try { await W.afterOrder(n0); } catch (x) { e = 1; } ok('재기 실패해도 안 죽음', !e);
        const s = fs.readFileSync(path.join(__dirname, 'vm', 'vm-watch.js'), 'utf8'); ok('본 루프 = 앞 보기의 대기 유무를 넘기고 · 끝난 뒤 afterOrder', /asideRecycleMaybe\(undefined, \{ idle \}\)/.test(s) && /if \(r\.did\) \{ lastBeat = Date\.now\(\); try \{ await afterOrder\(\); \}/.test(s) && /idle = r\.idle === true;/.test(s));
        ok('카나나 줄 = 스토어 줄 바로 아래 · 인자 꼴', /doStore\(db, o\);\r?\n    if \(p\.job === 'kanana'\) return require\('\.\/kanana-edit\.js'\)\.vmJob\(db, o, \{ run, claudeCwd, heartbeat, clean \}\);/.test(s));
    } else {
        W.RUN.done_at = T0; wipe();
        if (E.VM_ASIDE_RECYCLE_SOFT_MB === '0') { ok('미리만 끔 = 4.5GB 안 끔 · 3GB 아래는 종전', (await at(4500, T0 + H)) === null && (await at(2500, T0 + H)).why === 'low'); }
        else if (E.VM_ASIDE_RECYCLE_MB === '0') { ok('여유 갈래 둘 다 끔', (await at(4500, T0 + H)) === null && (await at(500, T0 + 2 * H)) === null && kills === 0); }
        else if (E.VM_ASIDE_RECYCLE_SOFT_MB === '8000') { ok('기준·쉰 시간·재기 간격을 바꿔 쓸 수 있음', (await at(7000, T0 + 29 * M)) === null && (await at(7000, T0 + 30 * M)).why === 'soft'); const n = Date.now(); W.MEM.at = n - 61000; reads = 0; await W.afterOrder(n); ok('재기 간격 1분', reads === 1); }
        else if (E.VM_MEM_MS === '0') { reads = 0; W.MEM.at = 0; await W.afterOrder(Date.now()); ok('메모리 감시를 끄면 지시 뒤에도 안 잼', reads === 0); }
        else ok('미리 기준이 3GB 기준보다 낮으면 미리 안 함(3GB 아래는 종전)', (await at(4500, T0 + H)) === null && (await at(1900, T0 + H)).why === 'low');
    }
    log0(`  통과 ${pass} · 실패 ${fail}`); process.exit(fail ? 1 : 0);
})().catch(e => { log0('멈춤: ' + e.stack); process.exit(1); });
