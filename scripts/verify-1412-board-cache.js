#!/usr/bin/env node
// #1412 검증 — desk/board 사람 무관 부분 30초 캐시 + initDB 색인 3줄
//   실DB·서버 기동 없음 · server.js 에서 그 구간 글을 떼어 가짜 pool 로 실행(HEAD 판도 같은 가짜로 돌려 응답 칸 대조)
//   ⓐ30초 안 두 번째 = 조회 0 ⓑ동시 5요청 = 조회 1벌 ⓒ30초 뒤 다시 ⓓ사람별 부분은 그 사람 것 ⓔ실패 때 직전 값·캐시 오염 없음 ⓕ끄면 종전 ⓖ응답 칸 이름·순서·값 = HEAD 판
'use strict';
const fs = require('fs'), path = require('path'), { execSync } = require('child_process');
const ROOT = path.resolve(__dirname, '..');
const NOW_SRC = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
const HEAD_SRC = execSync('git show HEAD:server.js', { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 << 20 });
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ✓ ' + m); } else { fail++; console.log('  ✗ ' + m); } };

function cut(src, startMark) {
    const a = src.indexOf(startMark); if (a < 0) throw new Error('못 찾음: ' + startMark);
    const r = src.indexOf("app.get('/api/agent-office/desk/board'", a); if (r < 0) throw new Error('라우트 못 찾음');
    const e = src.indexOf('\n});', r); if (e < 0) throw new Error('라우트 끝 못 찾음');
    return src.slice(a, e + 4);
}
const NOW_CODE = cut(NOW_SRC, '/* #1412 BOARD-CACHE START */');
const HEAD_CODE = cut(HEAD_SRC, "app.get('/api/agent-office/desk/board'");

// 가짜 pool — 조회 글로 갈래 · 사람 무관(shared) / 사람별(person) 횟수를 따로 셈
function makePool(st) {
    return {
        query: async (sql, params) => {
            const s = String(sql);
            const shared = (k) => { st.shared++; st.sharedKinds[k] = (st.sharedKinds[k] || 0) + 1; if (st.failKind === k) throw new Error('가짜 실패 ' + k); };
            if (/agent_office_config/.test(s)) { if (params[0] !== 'desk_board_cache') return { rows: [] }; st.cfgReads++; return { rows: st.cfg === undefined ? [] : [{ value: st.cfg }] }; }
            if (/GROUP BY 1/.test(s)) { shared('channels'); return { rows: [{ ch: 'naver', today: st.v, yesterday: 2 }] }; }
            if (/jsonb_array_elements/.test(s)) { shared('ship'); return { rows: [{ d: '2026-12-10', partner: '효돈', boxes: st.v }] }; }
            if (/naver_settle_recon/.test(s)) { shared('sales'); return { rows: [{ d: '2026-12-10', pay: 1000 * st.v, orders: 3 }] }; }
            if (/FILTER \(WHERE status='sent'\)/.test(s)) { shared('progress'); return { rows: [{ t: 10 + st.v, d: 5 }] }; }
            if (/FILTER \(WHERE answered\)/.test(s)) { shared('progress'); return { rows: [{ t: 4, d: 2 }] }; }
            if (/\(SELECT COUNT\(DISTINCT partner\)::int FROM pricing/.test(s)) { shared('progress'); return { rows: [{ t: 3, d: 1 }] }; }
            st.person++;
            if (/pending_orders/.test(s)) return { rows: [{ id: params[0] * 100, status: '완료', processed_at: null, text: '지시 ' + params[0] }] };
            if (/AS c FROM/.test(s)) return { rows: [{ c: /pricing/.test(s) ? 3 : 0 }] };
            if (/FROM schedules/.test(s)) return { rows: /LIMIT 6/.test(s) ? [{ id: 9, title: '일정' }] : [] };
            throw new Error('모르는 조회: ' + s.slice(0, 80));
        },
    };
}
function load(code, st) {
    let handler = null;
    const app = { get: (p, mw, h) => { handler = h; } };
    const pool = makePool(st);
    const naverCfgGet = async (key) => { const r = await pool.query('SELECT value FROM agent_office_config WHERE key=$1', [key]); return r.rows.length ? r.rows[0].value : null; };
    const fakeRequire = (m) => { if (/desk-inbox/.test(m)) return { hook: () => null }; return require(m); };
    const fn = new Function('app', 'pool', 'authMiddleware', 'naverCfgGet', 'NEEDS_STAFF_RE', 'EXPERIENCE', 'kstTodayStr', 'fmtScheduleLine', 'isOwnerUser', 'handleAdminErr', 'require', 'console',
        code + '\n;return typeof DESK_BOARD_CACHE !== "undefined" ? DESK_BOARD_CACHE : null;');
    const cache = fn(app, pool, null, naverCfgGet, /x/, { todoLine: async () => null }, () => '2026-12-10', () => '줄', (u) => u && u.id === 1,
        (res, err) => { res.status = 500; res.body = { error: String(err && err.message || err) }; }, fakeRequire, { error: () => {}, log: console.log });
    const call = async (user) => { const res = { json(o) { this.body = o; } }; await handler({ user }, res); return res.body; };
    return { call, cache };
}
const newSt = (o) => Object.assign({ shared: 0, person: 0, sharedKinds: {}, cfgReads: 0, v: 1, failKind: null, cfg: undefined }, o || {});

const OWNER = { id: 1, role: 'admin', name: '대표' }, STAFF = { id: 7, role: 'staff', name: '직원' };
const strip = (b) => { const o = Object.assign({}, b); delete o.at; return o; };

(async () => {
    const realNow = Date.now; let T = 1_800_000_000_000; Date.now = () => T;
    try {
        // 한 벌 조회 수 실측(꺼짐 상태)
        let st = newSt({ cfg: { enabled: false } }); let L = load(NOW_CODE, st); await L.call(OWNER);
        const ONE = st.shared; console.log('사람 무관 조회 한 벌 =', ONE, JSON.stringify(st.sharedKinds));

        console.log('ⓐ 30초 안 두 번째 요청');
        st = newSt(); L = load(NOW_CODE, st); await L.call(OWNER); const s1 = st.shared; T += 10_000; await L.call(STAFF);
        ok(s1 === ONE && st.shared === ONE, `첫 요청 ${s1} · 10초 뒤 두 번째 뒤 누적 ${st.shared}(더 늘지 않음)`);
        ok(st.cfgReads === 1, `설정 읽기 1번(두 요청 합) = ${st.cfgReads}`);

        console.log('ⓑ 동시 5요청');
        st = newSt(); L = load(NOW_CODE, st); T += 1;
        const bodies = await Promise.all([OWNER, STAFF, OWNER, STAFF, STAFF].map(u => L.call(u)));
        ok(st.shared === ONE, `사람 무관 조회 ${st.shared} = 한 벌 ${ONE}`);
        ok(bodies.every(b => b && Array.isArray(b.channels) && Array.isArray(b.progress)), '다섯 응답 모두 channels·progress 있음');
        ok(L.cache.inflight === null, '진행 중 표식 비워짐');

        console.log('ⓒ 30초 뒤 다시 조회');
        T += 31_000; st.v = 2; await L.call(OWNER);
        ok(st.shared === ONE * 2, `31초 뒤 누적 ${st.shared} = 두 벌`);
        T += 31_000; const b2 = await L.call(OWNER);
        ok(b2.channels[0].today === 2, '새 값 반영(today 2)');

        console.log('ⓓ 사람별 부분');
        st = newSt(); L = load(NOW_CODE, st); T += 1;
        const [bo, bs] = await Promise.all([L.call(OWNER), L.call(STAFF)]);
        ok(bo.live[0].id === 100 && bs.live[0].id === 700, `LIVE = 각자(대표 ${bo.live[0].id} · 직원 ${bs.live[0].id})`);
        ok(bo.is_admin === true && bs.is_admin === false && bo.me === '대표' && bs.me === '직원', 'is_admin·me 각자');
        ok(Array.isArray(bo.sales) && bs.sales === undefined, '매출 = 관리자만(직원 undefined)');
        T += 5_000; const bs2 = await L.call(STAFF); const bo2 = await L.call(OWNER);
        ok(bs2.sales === undefined && Array.isArray(bo2.sales), '캐시 적중 뒤에도 직원 매출 없음 · 대표 있음');
        ok(bs2.live[0].id === 700 && bo2.live[0].id === 100, '캐시 적중 뒤에도 LIVE 각자');
        const p0 = st.person; await L.call(STAFF);
        ok(st.person > p0, `사람별 조회는 매번 돎(${p0} → ${st.person})`);

        console.log('ⓔ 조회 실패');
        st = newSt(); L = load(NOW_CODE, st); T += 1; await L.call(OWNER);
        T += 31_000; st.failKind = 'channels'; st.v = 5;
        const bf = await L.call(OWNER);
        ok(bf.channels && bf.channels[0].today === 1, '실패 칸 = 2분 안 직전 성공 값(today 1)');
        ok(bf.progress[0].total === 15, '다른 칸은 새 값(15)');
        const nShared = st.shared; T += 1_000; st.failKind = null; await L.call(OWNER);
        ok(st.shared > nShared, '실패 결과는 캐시 안 됨 = 다음 요청이 다시 조회');
        ok(L.cache.data.channels[0].today === 5, '회복 뒤 캐시 = 새 값');
        st = newSt(); L = load(NOW_CODE, st); T += 1; await L.call(OWNER);
        T += 200_000; st.failKind = 'ship';
        const bf2 = await L.call(OWNER);
        ok(bf2.ship === null, '2분 넘은 직전 값은 안 씀(null = 종전과 같음)');
        st = newSt({ failKind: 'progress' }); L = load(NOW_CODE, st); T += 1;
        const bf3 = await L.call(OWNER);
        ok(bf3.progress === null && L.cache.data === null, '첫 조회 실패 = null · 캐시 비어 있음');

        console.log('ⓕ 끄기·초 설정');
        st = newSt({ cfg: { enabled: false } }); L = load(NOW_CODE, st); T += 1;
        await L.call(OWNER); T += 1_000; await L.call(OWNER);
        ok(st.shared === ONE * 2, `끔 = 매번 조회(${st.shared})`);
        ok(L.cache.data === null, '끔 = 캐시 안 채움');
        st = newSt({ cfg: { sec: 5 } }); L = load(NOW_CODE, st); T += 1;
        await L.call(OWNER); T += 6_000; await L.call(OWNER);
        ok(st.shared === ONE * 2, `sec 5 = 6초 뒤 다시(${st.shared})`);
        st = newSt({ cfg: { sec: 999 } }); L = load(NOW_CODE, st); T += 1;
        await L.call(OWNER); T += 31_000; await L.call(OWNER);
        ok(st.shared === ONE * 2, `sec 범위 밖(999) = 30초 기본(${st.shared})`);
        st = newSt({ cfg: { sec: 60 } }); L = load(NOW_CODE, st); T += 1;
        await L.call(OWNER); T += 50_000; await L.call(OWNER);
        ok(st.shared === ONE, `sec 60 = 50초 뒤도 캐시(${st.shared})`);
        st.cfg = { enabled: false }; T += 61_000; await L.call(OWNER); T += 1_000; await L.call(OWNER);
        ok(st.shared === ONE * 3, `설정 바꾸면 60초 안 반영(배포 없이) = 끈 뒤 매번(${st.shared})`);

        console.log('ⓖ 응답 칸 = HEAD 판');
        for (const u of [OWNER, STAFF]) {
            const sa = newSt(), sb = newSt();
            const A = load(HEAD_CODE, sa), B = load(NOW_CODE, sb);
            const ba = await A.call(u), bb = await B.call(u);
            ok(JSON.stringify(Object.keys(ba)) === JSON.stringify(Object.keys(bb)), `${u.name} 칸 이름·순서 같음 ${JSON.stringify(Object.keys(bb))}`);
            ok(JSON.stringify(strip(ba)) === JSON.stringify(strip(bb)), `${u.name} 값 같음(at 제외)`);
        }

        console.log('initDB 색인 3줄');
        const schema = fs.readFileSync(path.join(ROOT, 'scripts/db-schema.sql'), 'utf8');
        for (const [name, tbl] of [['idx_kakao_notify_log_kstday_1394', 'kakao_notify_log'], ['idx_lms_guide_log_kstday_1394', 'lms_guide_log'], ['idx_lms_guide_log_track_carrier_1394', 'lms_guide_log']]) {
            const line = NOW_SRC.split('\n').find(l => l.includes('CREATE INDEX IF NOT EXISTS ' + name + ' ON ' + tbl));
            ok(!!line && schema.includes('CREATE INDEX ' + name + ' ON public.' + tbl), `${name} = server.js·db-schema.sql 둘 다`);
        }
        const init = NOW_SRC.slice(NOW_SRC.indexOf('async function initDB'), NOW_SRC.indexOf('// ── 지시 #107'));
        ok(/kstday_1394[\s\S]*track_carrier_1394[\s\S]*try \{ await pool\.query\(sql\); \} catch/.test(init), '색인 3줄 = initDB 안 · 실패해도 기동 계속(try/catch)');
        ok(init.includes("(((COALESCE(order_at, created_at) + interval '9 hours')::date))") && init.includes('(track_no, id DESC) WHERE carrier IS NOT NULL'), '식·부분 조건 = 12/8 실DB 색인과 같은 꼴');
    } finally { Date.now = realNow; }
    console.log(`\n결과 ${pass}/${pass + fail}`);
    process.exit(fail ? 1 : 0);
})().catch(e => { console.error('검증 중단:', e); process.exit(1); });
