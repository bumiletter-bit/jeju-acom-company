// #1334-C3 검증 — scripts/desk/mall-home.js(refresh · rollback · 한 줄 단언)를 가짜 서버·임시 폴더로 실행
//   실DB·카페24 올리기 0(가짜 M · 임시 폴더) · 실행: node scripts/verify-1334-mall-home.js
'use strict';
const path = require('path'), fs = require('fs'), os = require('os'), crypto = require('crypto');
const T = require(path.join(__dirname, 'desk', 'mall-home.js'));
let pass = 0, fail = 0; const ok = (name, c) => { if (c) pass++; else { fail++; console.log('  ✗ ' + name); } };
const throws = (name, fn, re) => { try { fn(); ok(name, false); } catch (e) { ok(name, !re || re.test(e.message)); } };
const rejects = async (name, p, re) => { try { await p; ok(name, false); } catch (e) { ok(name, !re || re.test(e.message)); } };
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
const HEAD = '<script>window.STORE_DATA = ';
const doc = (D, extra = '') => Buffer.from(['<html>', '<head></head>', HEAD + JSON.stringify(D) + ';</script>', '<script>var timer = 5000;' + extra + '</script>', '</html>'].join('\n'), 'utf8');
const D0 = { at: 'a', items: [{ no: '1', name: 'A', stock: 5 }, { no: '2', name: 'B', stock: 7 }], detailImages: { 1: { blocks: [1] } }, guides: [{ text: 'g' }], galleries: {}, videos: {} };
const D1 = { ...D0, at: 'b', items: [{ no: '1', name: 'A', stock: 4 }, { no: '2', name: 'B', stock: 7 }] };

function world(o = {}) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'akm-vh-')), FILE = path.join(dir, 'index.html');
    fs.writeFileSync(FILE, doc(D0));
    const st = { server: o.serverOther ? doc({ ...D0, at: 'x' }) : doc(D0), puts: 0, audits: [], cfg: {}, ho: [], putThenThrow: !!o.putThenThrow, putGarbageThrow: !!o.putGarbageThrow, putFail: !!o.putFail, putCorrupt: !!o.putCorrupt };
    const M = {
        ROOT: dir, SKIN_DIR: dir, FILE,
        readLocal: () => fs.readFileSync(FILE),
        serverMatches: async () => { const l = fs.readFileSync(FILE); return { same: sha(l) === sha(st.server), local: { size: l.length, sha: sha(l).slice(0, 12) }, server: { size: st.server.length, sha: sha(st.server).slice(0, 12) } }; },
        serverPut: async buf => { st.puts++; if (st.putFail) throw new Error('연결 끊김'); if (st.putThenThrow) { st.server = Buffer.from(buf); throw new Error('응답 끊김'); } if (st.putGarbageThrow) { st.server = Buffer.from('반쯤'); throw new Error('응답 끊김'); } st.server = st.putCorrupt ? Buffer.concat([buf, Buffer.from('x')]) : Buffer.from(buf); return { size: st.server.length, same: sha(st.server) === sha(buf) }; },
        backupTo: tag => { const f = path.join(dir, `index_pre${tag}_backup.html`); if (fs.existsSync(f)) throw new Error('백업 파일이 이미 있어요'); fs.copyFileSync(FILE, f); return f; },
        who: async id => { if (!id) throw new Error('지시 id 가 필요합니다'); return '클코(창구) · 시험'; },
        audit: async (...a) => { st.audits.push(a); }, stepLog: async () => { }, cfgSet: async (k, v) => { st.cfg[k] = v; }, cfgGet: async k => (st.cfg[k] === undefined ? null : st.cfg[k]),
        handover: async (pool, id, item) => { if (o.hoFail) throw new Error('적기 실패'); st.ho.push({ id, item }); return { ok: true, ref: 'h' + st.ho.length }; },
        storeData: src => { const L = src.split('\n').find(l => l.startsWith(HEAD)); return { D: JSON.parse(L.slice(L.indexOf('{'), L.lastIndexOf('}') + 1)) }; },
    };
    const deps = { now: () => Date.parse(o.busy ? '2026-12-01T08:30:00+09:00' : '2026-12-01T15:00:00+09:00'), build: (root, base) => { st.base = base; if (o.buildThrows) throw new Error('조립이 멈췄어요: 정본이 다름'); return { out: o.out || doc(D1), rep: { snap_at: 's', snap_age_min: 3, hit: 2, at: ['a', 'b'], items: ['1 A: stock 5 → 4'], bytes: [1, 2] } }; },
        liveRead: async () => { if (o.liveThrows) throw new Error('timeout'); return { rows: 3, errs: o.pageErrs || [] }; } };
    return { M, st, dir, FILE, deps, done: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

(async () => {
    // ── 한 줄 단언
    ok('단언: 같은 문서 = changed false', T.checkOnlyStoreData(doc(D0), doc(D0)).changed === false);
    const c = T.checkOnlyStoreData(doc(D0), doc(D1));
    ok('단언: STORE_DATA 한 줄만 = 통과', c.changed === true && c.line === 3 && c.items === 2);
    throws('단언: 다른 줄도 바뀜 = 거절', () => T.checkOnlyStoreData(doc(D0), doc(D1, 'alert(1)')), /바뀐 줄이 2개/);
    throws('단언: STORE_DATA 아닌 줄만 바뀜 = 거절', () => T.checkOnlyStoreData(doc(D0), doc(D0, 'x')), /STORE_DATA 줄이 아니/);
    throws('단언: 줄 수 다름 = 거절', () => T.checkOnlyStoreData(doc(D0), Buffer.concat([doc(D1), Buffer.from('\n<!-- x -->')])), /줄 수/);
    throws('단언: 상품이 늘면 거절', () => T.checkOnlyStoreData(doc(D0), doc({ ...D1, items: D1.items.concat([{ no: '3', name: 'C' }]) })), /상품 목록/);
    throws('단언: 상품 순서 바뀌면 거절', () => T.checkOnlyStoreData(doc(D0), doc({ ...D1, items: D1.items.slice().reverse() })), /상품 목록/);
    throws('단언: 상세 자료가 바뀌면 거절', () => T.checkOnlyStoreData(doc(D0), doc({ ...D1, detailImages: { 1: { blocks: [1, 2] } } })), /detailImages/);
    throws('단언: 안내 글이 바뀌면 거절', () => T.checkOnlyStoreData(doc(D0), doc({ ...D1, guides: [{ text: 'h' }] })), /guides/);
    throws('단언: 줄 꼬리에 스크립트가 붙으면 거절', () => T.checkOnlyStoreData(doc(D0), Buffer.from(doc(D1).toString('utf8').replace(';</script>\n<script>var', ';alert(1)</script>\n<script>var'))), /꼬리/);
    ok('조립 도구 해시 상수 64자', /^[0-9a-f]{64}$/.test(T.BUILD_SHA));

    {   // 계획 = 쓰기 0
        const w = world(); const r = await T.refresh(w.M, null, w.deps);
        ok('계획: 올리기·정본·보관·기록 0', w.st.puts === 0 && sha(fs.readFileSync(w.FILE)) === sha(doc(D0)) && fs.readdirSync(w.dir).length === 1 && w.st.audits.length === 0);
        ok('계획: 바뀌는 것 보임 · 조립에 정본 sha 넘김', r.changed === true && r.changes.length === 1 && w.st.base === sha(doc(D0)).slice(0, 12) && /계획만/.test(r.note));
        w.done();
    }
    {   // 실행
        const w = world(); const r = await T.refresh(w.M, 3001, w.deps);
        ok('실행: 올림 1번 · 서버 = 새 판 = 정본', w.st.puts === 1 && sha(w.st.server) === sha(doc(D1)) && sha(fs.readFileSync(w.FILE)) === sha(doc(D1)));
        ok('실행: 보관본 = 옛 판', sha(fs.readFileSync(path.join(w.dir, 'index_predesk3001h_backup.html'))) === sha(doc(D0)) && r.backup === 'index_predesk3001h_backup.html');
        ok('실행: ok · 되돌리기 안내 · 기록 · 마지막 줄', r.ok === true && /rollback 3001/.test(r.undo) && w.st.audits.length === 1 && w.st.cfg.mall_home_last.order_id === 3001);
        await rejects('같은 지시로 두 번 = 보관 파일에서 멈춤', T.refresh(w.M, 3001, { ...w.deps, build: () => ({ out: doc({ ...D1, at: 'c' }), rep: { items: [] } }) }), /이미 있어요/);
        ok('그때 올리기 추가 0', w.st.puts === 1);
        const rb = await T.rollback(w.M, 3001, w.deps);
        ok('되돌리기: 서버·정본 = 옛 판 · 새 판은 따로 보관', rb.ok === true && sha(w.st.server) === sha(doc(D0)) && sha(fs.readFileSync(w.FILE)) === sha(doc(D0)) && sha(fs.readFileSync(path.join(w.dir, 'index_predesk3001h_undone.html'))) === sha(doc(D1)));
        await rejects('되돌리기: 보관 파일 없으면 멈춤', T.rollback(w.M, 3999, w.deps), /보관 파일이 없/);
        w.done();
    }
    {   // 멈춤
        const w = world({ serverOther: true }); const r = await T.refresh(w.M, 3001, w.deps);
        ok('서버본 ≠ 정본 = 멈춤 · 조립도 안 함', r.ok === false && /서버 원본 대조/.test(r.stopped_at) && w.st.puts === 0 && w.st.base === undefined && fs.readdirSync(w.dir).length === 1); w.done();
        const w2 = world({ buildThrows: true });
        await rejects('조립 멈춤 = 그대로 멈춤', T.refresh(w2.M, 3001, w2.deps), /조립이 멈췄/); ok('그때 올리기·보관 0', w2.st.puts === 0 && fs.readdirSync(w2.dir).length === 1); w2.done();
        const w3 = world({ out: doc(D1, 'alert(1)') });
        await rejects('조립 결과에 다른 줄 변화 = 멈춤', T.refresh(w3.M, 3001, w3.deps), /바뀐 줄이 2개/); ok('그때 올리기·정본 변경 0', w3.st.puts === 0 && sha(fs.readFileSync(w3.FILE)) === sha(doc(D0))); w3.done();
        const w4 = world({ out: doc(D0) }); const r4 = await T.refresh(w4.M, 3001, w4.deps);
        ok('바뀔 것 없음 = 올리지 않음 · 보관 0', r4.ok === true && w4.st.puts === 0 && fs.readdirSync(w4.dir).length === 1); w4.done();
        const w5 = world({ putFail: true }); const r5 = await T.refresh(w5.M, 3001, w5.deps);
        ok('올리기 실패 = 정본을 옛 판으로 되돌림', r5.ok === false && sha(fs.readFileSync(w5.FILE)) === sha(doc(D0)) && sha(w5.st.server) === sha(doc(D0))); w5.done();
        const w6 = world({ putCorrupt: true }); const r6 = await T.refresh(w6.M, 3001, w6.deps);
        ok('올린 뒤 대조 다름 = ok false · 총괄에게', r6.ok === false && /올린 뒤 대조/.test(r6.stopped_at) && !!r6.backup); w6.done();
        const w7 = world({ pageErrs: ['x is not defined'] }); const r7 = await T.refresh(w7.M, 3001, w7.deps);
        ok('실화면 오류 = ok false · rollback 안내', r7.ok === false && r7.uploaded === true && /rollback/.test(r7.note)); w7.done();
        const w8 = world({ liveThrows: true }); const r8 = await T.refresh(w8.M, 3001, w8.deps);
        ok('실화면 못 엶 = ok false', r8.ok === false && r8.live.opened === false); w8.done();
        const w9 = world(); await T.refresh(w9.M, 3001, w9.deps); w9.st.server = doc({ ...D0, at: 'z' });
        await rejects('되돌리기: 그 뒤 서버가 또 바뀌었으면 멈춤', T.rollback(w9.M, 3001, w9.deps), /정본과 달라요/); w9.done();
    }
    // ── 점검3 반영
    {
        throws('단언: 다른 최상위 칸(buyBadges)이 바뀌면 거절', () => T.checkOnlyStoreData(doc({ ...D0, buyBadges: { a: 1 } }), doc({ ...D1, buyBadges: { a: 2 } })), /buyBadges/);
        throws('단언: 새 최상위 칸이 생기면 거절', () => T.checkOnlyStoreData(doc(D0), doc({ ...D1, extra: 1 })), /칸 이름·순서/);
        throws('단언: 칸 순서가 바뀌면 거절', () => T.checkOnlyStoreData(doc(D0), doc({ items: D1.items, at: 'b', detailImages: D0.detailImages, guides: D0.guides, galleries: {}, videos: {} })), /칸 이름·순서/);
        ok('단언: 바뀌어도 되는 칸 목록 = 6개', T.MAY_CHANGE.join() === 'at,store,items,reviews,prodReviews,reviewsFreshAt');
        ok('발주 시간 판정(#1345 매일 08:00~09:00): 화 08:30·토 08:00·일 08:59 = 막음 · 07:59·09:00 = 안 막음', T.busyWindow(Date.parse('2026-12-01T08:30:00+09:00')) && T.busyWindow(Date.parse('2026-12-05T08:00:00+09:00')) && T.busyWindow(Date.parse('2026-12-06T08:59:00+09:00')) && !T.busyWindow(Date.parse('2026-12-01T07:59:00+09:00')) && !T.busyWindow(Date.parse('2026-12-01T09:00:00+09:00')));
        const w = world({ busy: true }); const r = await T.refresh(w.M, 3001, w.deps);
        ok('08:30 refresh = 멈춤 · 올리기·보관 0', r.stopped === true && w.st.puts === 0 && fs.readdirSync(w.dir).length === 1);
        const p = await T.refresh(w.M, null, w.deps); ok('08:30에도 계획은 됨', p.changed === true && w.st.puts === 0);
        w.done();
        const w1 = world(); const r1 = await T.refresh(w1.M, 3001, w1.deps);
        ok('인수인계 한 줄 = 전·후 sha · 되돌리기 명령', r1.handover === 'h1' && w1.st.ho.length === 1 && /rollback 3001/.test(w1.st.ho[0].item.revert) && Object.keys(w1.st.ho[0].item).every(k => ['what', 'where', 'before', 'after', 'backup', 'revert', 'left', 'by'].includes(k)));
        const wb = world({ busy: true }); wb.st.cfg.mall_home_last = w1.st.cfg.mall_home_last;
        ok('08:30 rollback = 멈춤', (await T.rollback(wb.M, 3001, wb.deps)).stopped === true && wb.st.puts === 0); wb.done();
        // 그 뒤 다른 반영이 올라간 뒤(서버 = 정본이지만 그 지시가 올린 판이 아님)
        const later = doc({ ...D1, at: 'later' }); fs.writeFileSync(w1.FILE, later); w1.st.server = Buffer.from(later);
        await rejects('rollback: 그 뒤 다른 반영이 있었으면 멈춤', T.rollback(w1.M, 3001, w1.deps), /그 지시가 올린 판이 아니/);
        ok('그때 올리기 추가 0 · 정본 그대로', w1.st.puts === 1 && sha(fs.readFileSync(w1.FILE)) === sha(later)); w1.done();
        const w2 = world({ hoFail: true }); const r2 = await T.refresh(w2.M, 3001, w2.deps);
        ok('인수인계를 못 적어도 본 일은 성공', r2.ok === true && /못 적음/.test(r2.handover)); w2.done();
        const w3 = world({ putThenThrow: true }); const r3 = await T.refresh(w3.M, 3001, w3.deps);
        ok('올리기가 오류로 끝났지만 서버에는 들어감 = 다시 받아 확인하고 성공으로', r3.ok === true && r3.uploaded === true && sha(w3.st.server) === sha(doc(D1)) && sha(fs.readFileSync(w3.FILE)) === sha(doc(D1))); w3.done();
        const w4 = world({ putGarbageThrow: true }); const r4 = await T.refresh(w4.M, 3001, w4.deps);
        ok('올리기 오류 + 서버가 옛 판도 새 판도 아님 = 「서버는 그대로」라고 안 씀 · 총괄에게', r4.ok === false && /옛 판도 새 판도 아니/.test(r4.why) && !/서버는 옛 판 그대로/.test(r4.why) && !!r4.backup); w4.done();
        const w5 = world({ putFail: true }); const r5 = await T.refresh(w5.M, 3001, w5.deps);
        ok('올리기 실패 + 서버 옛 판 확인 = 그렇게 적음', /서버는 옛 판 그대로\(다시 받아 확인\)/.test(r5.why)); w5.done();
        const w6 = world(); await T.refresh(w6.M, 3001, w6.deps); w6.st.putCorrupt = true; const r6 = await T.rollback(w6.M, 3001, w6.deps);
        ok('rollback: 올린 뒤 대조가 다르면 정본을 안 바꿈', r6.ok === false && sha(fs.readFileSync(w6.FILE)) === sha(doc(D1)) && r6.handover === null); w6.done();
        const w7 = world(); await T.refresh(w7.M, 3001, w7.deps); await T.rollback(w7.M, 3001, w7.deps);
        await rejects('rollback 두 번 = 멈춤', T.rollback(w7.M, 3001, w7.deps), /올린 판이 아니|이미 한 번/); w7.done();
    }
    console.log(`#1334-C3 mall-home: 통과 ${pass} · 실패 ${fail}`);
    process.exit(fail ? 1 : 0);
})().catch(e => { console.log('오류', e); process.exit(1); });
