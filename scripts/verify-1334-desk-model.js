// #1334-A2 검증 — 창구 모델 고르기 서버 길 2개(GET·PUT /api/agent-office/desk-model)를 실제 server.js 에서 잘라 가짜 pool 로 실행
//   실DB·서버 기동 0 · 실행: node scripts/verify-1334-desk-model.js
'use strict';
const fs = require('fs'), path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
const A = '// #1334-A2(대표 12/1) 창구 모델 고르기', B = '// 내 지시·전체 지시 목록 (창구 화면';
const a = src.indexOf(A), b = src.indexOf(B);
if (a < 0 || b < a || src.indexOf(A, a + 1) >= 0) { console.log('구간을 못 찾음'); process.exit(1); }
const code = src.slice(a, b);
let pass = 0, fail = 0; const ok = (name, c) => { if (c) pass++; else { fail++; console.log('  ✗ ' + name); } };

function world(cfg, users) {
    const audits = [], sql = [];
    const pool = { query: async (q, p) => {
        sql.push(q);
        if (/FROM agent_office_config WHERE key IN/.test(q)) return { rows: Object.keys(cfg).filter(k => ['desk_fast', 'desk_subscription_users', 'desk_model'].includes(k)).map(k => ({ key: k, value: cfg[k] })) };
        if (/FROM users WHERE username = 'admin'/.test(q)) return { rows: users.filter(u => u.username === 'admin' && !u.deleted_at).map(u => ({ id: u.id })) };
        if (/INSERT INTO agent_office_config/.test(q)) {   // jsonb || 합치기 흉내(있는 열쇠는 덮고 나머지는 남김)
            if (!/VALUES \('desk_model', jsonb_build_object\(\$1::text, \$2::text\)\)/.test(q) || !/value = \(CASE WHEN jsonb_typeof\(agent_office_config\.value\) = 'object' THEN agent_office_config\.value ELSE '\{\}'::jsonb END\) \|\| EXCLUDED\.value/.test(q)) throw new Error('저장 SQL 꼴이 다름');
            const cur = cfg.desk_model, isObj = cur && typeof cur === 'object' && !Array.isArray(cur);   // CASE 흉내: 객체가 아니면 빈 객체에서 시작
            cfg.desk_model = Object.assign({}, isObj ? cur : {}, { [p[0]]: p[1] }); return { rows: [] };
        }
        throw new Error('모르는 SQL: ' + q.slice(0, 60));
    } };
    const routes = {}; const app = { get: (u, _m, h) => { routes['GET ' + u] = h; }, put: (u, _m, h) => { routes['PUT ' + u] = h; } };
    const handleAdminErr = (res, err) => { res.statusCode = err && err.status || 500; res.body = { message: err && err.message }; };
    const writeAudit = async x => { audits.push(x); }, adminActor = req => ({ id: req.user.id, name: req.user.name });
    new Function('app', 'pool', 'authMiddleware', 'handleAdminErr', 'writeAudit', 'adminActor', code)(app, pool, 'AUTH', handleAdminErr, writeAudit, adminActor);
    const call = async (key, user, body) => { const res = { statusCode: 200, body: null, json(v) { this.body = v; } }; await routes[key]({ user, body }, res); return res; };
    return { routes, call, audits, sql, cfg };
}
const U = { owner: { id: 1, username: 'admin', name: '대표' }, pc: { id: 10, username: 'order', name: '발주컴퓨터' }, staff: { id: 5, username: 'staff', name: '직원' } };
const USERS = [U.owner, U.pc, U.staff];
const G = 'GET /api/agent-office/desk-model', P = 'PUT /api/agent-office/desk-model';

(async () => {
    {   // 길 2개 · 인증
        const w = world({}, USERS);
        ok('길 2개만 등록', Object.keys(w.routes).sort().join() === [G, P].sort().join());
        ok('구간에 다른 app. 길 없음', (code.match(/\bapp\.(get|put|post|delete)\(/g) || []).length === 2 && code.split('authMiddleware').length - 1 === 2);
    }
    {   // 목록 있음: 대표(1)·발주컴퓨터(10) allowed · 직원 X
        const w = world({ desk_subscription_users: { ids: [1, 10] } }, USERS);
        const o = await w.call(G, U.owner), p = await w.call(G, U.pc), s = await w.call(G, U.staff);
        ok('대표 allowed · 기본 opus', o.body.allowed === true && o.body.model === 'opus');
        ok('발주컴퓨터 allowed', p.body.allowed === true && p.body.model === 'opus');
        ok('직원 allowed false', s.body.allowed === false && s.body.model === 'opus');
        ok('GET 은 저장·기록 0', w.audits.length === 0 && !w.sql.some(q => /INSERT|UPDATE|DELETE/.test(q)));
        const s2 = await w.call(P, U.staff, { model: 'fable' });
        ok('직원 PUT 403 · 저장 0', s2.statusCode === 403 && !w.cfg.desk_model && w.audits.length === 0);
        for (const bad of [undefined, {}, { model: 'sonnet' }, { model: 'Fable' }, { model: '' }, { model: ['fable'] }]) { const r = await w.call(P, U.owner, bad); ok('값 검증 400: ' + JSON.stringify(bad), r.statusCode === 400 && !w.cfg.desk_model); }
        const o2 = await w.call(P, U.owner, { model: 'fable' });
        ok('대표 PUT fable = 200 { model }', o2.statusCode === 200 && o2.body.model === 'fable' && Object.keys(o2.body).length === 1);
        ok('저장 = { "1": "fable" }', JSON.stringify(w.cfg.desk_model) === '{"1":"fable"}');
        ok('기록 1건(desk_model · opus → fable)', w.audits.length === 1 && w.audits[0].changes.key === 'desk_model' && w.audits[0].changes.before === 'opus' && w.audits[0].changes.after === 'fable' && w.audits[0].actor.id === 1);
        const p2 = await w.call(P, U.pc, { model: 'opus' });
        ok('발주컴퓨터 PUT opus = 200', p2.statusCode === 200 && p2.body.model === 'opus');
        ok('두 계정이 서로 안 덮음', JSON.stringify(w.cfg.desk_model) === '{"1":"fable","10":"opus"}');
        ok('다시 읽기: 대표 fable · 발주컴퓨터 opus · 직원 opus', (await w.call(G, U.owner)).body.model === 'fable' && (await w.call(G, U.pc)).body.model === 'opus' && (await w.call(G, U.staff)).body.model === 'opus');
        await w.call(P, U.owner, { model: 'opus' });
        ok('대표가 다시 opus · 발주컴퓨터 값 그대로', JSON.stringify(w.cfg.desk_model) === '{"1":"opus","10":"opus"}');
    }
    {   // 목록 없음 = username admin 한 명
        const w = world({}, USERS);
        ok('목록 없음: 대표 allowed', (await w.call(G, U.owner)).body.allowed === true);
        ok('목록 없음: 발주컴퓨터 X', (await w.call(G, U.pc)).body.allowed === false);
        const w2 = world({ desk_subscription_users: { ids: [] } }, USERS);
        ok('빈 목록 = 없음과 같음', (await w2.call(G, U.owner)).body.allowed === true && (await w2.call(G, U.pc)).body.allowed === false);
        const w3 = world({}, [{ id: 1, username: 'admin', deleted_at: '2026-01-01' }]);
        ok('지워진 admin 은 X', (await w3.call(G, U.owner)).body.allowed === false);
    }
    {   // 스위치
        const w = world({ desk_subscription_users: { ids: [1, 10] }, desk_fast: { model_pick: false }, desk_model: { 1: 'fable' } }, USERS);
        const g = await w.call(G, U.owner);
        ok('model_pick false = allowed false(값은 그대로 보임)', g.body.allowed === false && g.body.model === 'fable');
        ok('model_pick false = PUT 403', (await w.call(P, U.owner, { model: 'opus' })).statusCode === 403 && w.cfg.desk_model[1] === 'fable');
        const w2 = world({ desk_subscription_users: { ids: [1] }, desk_fast: { off: true } }, USERS);
        ok('desk_fast off = allowed false', (await w2.call(G, U.owner)).body.allowed === false);
        const w3 = world({ desk_subscription_users: { ids: [1] }, desk_fast: { warm: false } }, USERS);
        ok('다른 desk_fast 칸만 있으면 allowed', (await w3.call(G, U.owner)).body.allowed === true);
        const w4 = world({ desk_subscription_users: { ids: ['1'] }, desk_model: { 1: 'gpt' } }, USERS);
        const g4 = await w4.call(G, U.owner);
        ok('ids 가 글자여도 됨 · 모르는 값은 opus', g4.body.allowed === true && g4.body.model === 'opus');
    }
    {   // 점검 반영(워커2): 값이 객체가 아닐 때 · 계정 id 가 정수가 아닐 때
        const w = world({ desk_subscription_users: { ids: [1] }, desk_model: ['x'] }, USERS);
        ok('desk_model 이 배열이어도 읽기 = opus', (await w.call(G, U.owner)).body.model === 'opus');
        await w.call(P, U.owner, { model: 'fable' });
        ok('desk_model 이 배열이었으면 객체로 새로 시작', JSON.stringify(w.cfg.desk_model) === '{"1":"fable"}');
        const w2 = world({ desk_subscription_users: { ids: [1] }, desk_model: 'opus' }, USERS);
        await w2.call(P, U.owner, { model: 'fable' });
        ok('desk_model 이 글이었어도 객체로', JSON.stringify(w2.cfg.desk_model) === '{"1":"fable"}');
        const w3 = world({ desk_subscription_users: { ids: [1, null] } }, USERS);
        for (const bad of [undefined, null, 'abc', 1.5, {}]) { const g = await w3.call(G, { id: bad, username: 'admin' }); ok('계정 id 가 정수 아님 = allowed false: ' + JSON.stringify(bad), g.body.allowed === false && g.body.model === 'opus'); }
        ok('그때 PUT 403 · 저장 0', (await w3.call(P, { id: null, username: 'admin' }, { model: 'fable' })).statusCode === 403 && !w3.cfg.desk_model);
        ok('글자 숫자 id "1" 은 됨', (await w3.call(G, { id: '1', username: 'admin' })).body.allowed === true);
    }
    console.log(`#1334-A2 desk-model: 통과 ${pass} · 실패 ${fail}`);
    process.exit(fail ? 1 : 0);
})().catch(e => { console.log('오류', e); process.exit(1); });
