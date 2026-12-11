// #469 검증: 클코 창구 — 서버 전환(AI 호출 0)·창구 스크립트 왕복·승인 흐름·정산 판독값→확인표(기존 계산과 동일)·실렌더·다른 메뉴 무회귀
//   로컬 실서버(3457 · 5초 이하 주기만 살리고 나머지 setInterval 무력화) + 실DB. 시험 지시는 끝에 soft-delete, 시험 알림은 삭제.
//   🔴 ANTHROPIC_API_KEY를 비워 기동 → AI 경로가 불리면 오류가 나므로 "AI 호출 0"이 기계적으로 증명된다.
require('dotenv').config();
delete process.env.DESK_TEST_NOTIFY;   // #636: 시험 지시는 알림을 만들지 않는다(respond.js 기본) — 켜면 승인 요청 알림이 실제 관리자 종에 뜬다
const { spawn, execFileSync } = require('child_process');
const fs = require('fs'), os = require('os'), path = require('path');
const jwt = require('jsonwebtoken');
const PORT = 3457, ROOT = path.join(__dirname, '..');
const results = [];
const ok = (name, pass, note) => { results.push({ name, pass }); console.log((pass ? '✅' : '❌') + ' ' + name + (note ? ' — ' + note : '')); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const desk = (script, ...args) => execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'desk', script), ...args.map(String)], { cwd: ROOT, encoding: 'utf8' });
const tmpJson = obj => { const f = path.join(os.tmpdir(), 'desk469-' + Date.now() + '-' + Math.random().toString(36).slice(2) + '.json'); fs.writeFileSync(f, JSON.stringify(obj)); return f; };

(async () => {
    let srv = null, browser = null, db = null;
    const made = [], madeFiles = [];
    let S_nid0 = null;
    // #636: Ctrl+C 로 끊겨도 시험 줄을 닫고 숨긴다(finally 는 신호로 죽으면 안 돈다) — 새 연결로 한 번에
    process.on('SIGINT', async () => {
        try {
            const { Client } = require('pg'); const k = new Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } }); await k.connect();
            await k.query(`UPDATE pending_orders SET status = CASE WHEN status IN ('대기','처리중','판독완료','확인표작성','질문','승인대기','승인됨') THEN '취소' ELSE status END, is_deleted=true, mine_hidden=true, hist_hidden=true
                           WHERE (id = ANY($1::int[]) OR created_by_id IN (990469, 990470, 990471)) AND is_deleted=false`, [made]);
            await k.end(); console.log('끊김 — 시험 지시 ' + made.length + '건 닫고 숨김');
        } catch (e) { console.error('끊김 정리 실패:', e.message); }
        if (browser) await browser.close().catch(() => { }); if (srv) srv.kill(); process.exit(130);
    });
    try {
        const env = { ...process.env, JWT_SECRET: 'verifytest', PORT: String(PORT) };
        delete env.ANTHROPIC_API_KEY;
        srv = spawn(process.execPath, ['-e', `const si=global.setInterval; global.setInterval=(f,ms,...a)=> (ms<=5000 ? si(f,ms,...a) : {unref(){},ref(){}}); process.env.ANTHROPIC_API_KEY=''; require('./server.js');`],
            { cwd: ROOT, env, stdio: ['ignore', fs.openSync(path.join(os.tmpdir(), 'desk469-server.log'), 'w'), fs.openSync(path.join(os.tmpdir(), 'desk469-server.err'), 'w')] });
        let up = false;
        for (let i = 0; i < 60; i++) { await sleep(1000); try { const r = await fetch(`http://localhost:${PORT}/`); if (r.status) { up = true; break; } } catch (_) { } }
        ok('로컬 실서버 기동', up);
        if (!up) throw new Error('server not up');
        const { Client } = require('pg');
        db = new Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
        await db.connect();
        // #636: 시험 지시는 **만들어지는 순간부터** 어느 실제 계정 화면에도 안 보여야 한다 → 대표·직원 대신 없는 시험 번호 이름으로 넣는다(권한·「내 것만」은 토큰의 role·id 로만 갈리므로 검증 뜻 그대로)
        const realIds = (await db.query(`SELECT id FROM users`)).rows.map(r => r.id);
        const ceo = { id: 990471, name: '시험469대표' };
        const staff = { id: 990470, name: '시험469직원', position: '사원' };
        if (realIds.includes(ceo.id) || realIds.includes(staff.id) || realIds.includes(990469)) throw new Error('시험 번호가 실제 계정과 겹침');
        // 실행 도중 실제 계정 화면에 보일 시험 줄 수(늘 0 이어야 함) — 구간마다 재서 끝에 한 항목으로
        const leaks = [];
        const leakCheck = async tag => { const r = (await db.query(`SELECT COUNT(*)::int c FROM pending_orders WHERE (content LIKE '[검증469]%' OR content = '아니오') AND (mine_hidden IS NOT TRUE) AND is_deleted = false AND created_by_id = ANY($1::int[]) AND id >= $2`, [realIds, id0])).rows[0].c; leaks.push(tag + ' ' + r); return r; };
        const tokA = jwt.sign({ id: ceo.id, name: ceo.name, position: '대표', role: 'admin' }, 'verifytest', { expiresIn: '20m' });
        const tokS = jwt.sign({ id: staff.id, name: staff.name, position: staff.position || '', role: 'staff' }, 'verifytest', { expiresIn: '20m' });
        // #636: 정산 이미지 시험은 없는 직원 번호(990469)로 넣는다 — 대표 이름으로 넣으면 대표가 열어 둔 실화면이 그 확인표를 「내 것」으로 보고 저장 확인 창을 띄운다
        const GHOST = { id: 990469, name: '시험469', position: '사원', role: 'user' };
        const tokG = jwt.sign(GHOST, 'verifytest', { expiresIn: '20m' });
        const call = async (tok, method, url, body) => {
            const opt = { method, headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json', Connection: 'close' }, body: body ? JSON.stringify(body) : undefined };
            let r; try { r = await fetch(`http://localhost:${PORT}${url}`, opt); } catch (e) { await sleep(300); r = await fetch(`http://localhost:${PORT}${url}`, opt); } // 끊긴 keep-alive 소켓 재시도
            let j = null; try { j = await r.json(); } catch (_) { }
            return { status: r.status, j };
        };
        const id0 = (await db.query(`SELECT COALESCE(MAX(id),0)::int + 1 AS m FROM pending_orders`)).rows[0].m;
        const nid0 = (await db.query(`SELECT COALESCE(MAX(id),0)::int m FROM notifications`)).rows[0].m;
        S_nid0 = nid0;
        const row = async id => (await db.query(`SELECT id, status, result, run_id, created_by_id FROM pending_orders WHERE id=$1`, [id])).rows[0];

        // ── 1. 접수: AI 없이 '대기'
        const runsBefore = (await db.query(`SELECT COALESCE(MAX(id),0)::int m FROM agent_runs`)).rows[0].m;
        const p1 = await call(tokS, 'POST', '/api/agent-office/orders', { content: '[검증469] 오늘 발송 박스 수 알려줘' });
        made.push(p1.j.order.id);
        ok('직원 지시 접수 200 · engine=desk · 상태 대기', p1.status === 200 && p1.j.engine === 'desk' && p1.j.order.status === '대기', `#${p1.j.order.id} ${p1.j.order.status}`);
        await sleep(1500);
        const r1 = await row(p1.j.order.id);
        const runsAfter = (await db.query(`SELECT COALESCE(MAX(id),0)::int m FROM agent_runs`)).rows[0].m;
        ok('접수 뒤에도 대기 유지 · 실행 기록 0 · 오류 아님(AI 키 없이 기동 = AI 경로 미호출)', r1.status === '대기' && r1.run_id == null && runsAfter === runsBefore && r1.created_by_id === staff.id);
        const long = await call(tokS, 'POST', '/api/agent-office/orders', { content: '가'.repeat(2001) });
        ok('2000자 초과 거절(400)', long.status === 400);
        const noAuth = await fetch(`http://localhost:${PORT}/api/agent-office/desk-status`);
        ok('창구 상태 API 인증 필요', noAuth.status === 401 || noAuth.status === 403);

        // ── 2. 창구 상태: heartbeat 전후
        await db.query(`DELETE FROM agent_office_config WHERE key='desk_heartbeat'`);
        const s0 = await call(tokS, 'GET', '/api/agent-office/desk-status');
        ok('heartbeat 없음 = 자리 비움 · 대기 1건 이상', s0.j.state === 'offline' && s0.j.online === false && s0.j.waiting >= 1);

        // ── 3. 창구 스크립트 왕복: 받기 → 단계 → 답변
        const got = JSON.parse(desk('get.js', p1.j.order.id));
        ok('get.js = 처리중으로 집음 · 실행 기록 생성 · 내용 전달', got.ok && got.content.includes('[검증469]') && !!got.run_id && (await row(p1.j.order.id)).status === '처리중');
        const got2 = JSON.parse(desk('get.js', p1.j.order.id));
        ok('같은 지시 두 번 집기 불가', got2.ok === false);
        // ⚠️ 대표 PC의 대기 프로그램이 돌고 있으면 30초마다 heartbeat(idle)를 덮어쓴다 → 한 번 더 확인한다(#472)
        let extraStep = 0;
        let s1 = await call(tokS, 'GET', '/api/agent-office/desk-status');
        if (!(s1.j.state === 'busy' && s1.j.order_id === p1.j.order.id)) {
            desk('step.js', p1.j.order.id, '검증', '중'); extraStep = 1;   // 이 길로 오면 단계가 한 줄 더 생긴다(아래 「단계 3줄」 기대에 반영)
            s1 = await call(tokS, 'GET', '/api/agent-office/desk-status');
        }
        ok('처리 중 상태 표시(busy · 지시 번호)', s1.j.state === 'busy' && s1.j.order_id === p1.j.order.id, s1.j.state + ' / ' + s1.j.order_id);
        desk('step.js', p1.j.order.id, '정산관리', '조회', '중');
        desk('respond.js', p1.j.order.id, tmpJson({ kind: 'answer', title: '오늘 발송 박스', answer: '검증용 답변입니다.\n둘째 줄' }));
        const r3 = await row(p1.j.order.id);
        const run3 = (await db.query(`SELECT status, steps, result FROM agent_runs WHERE id=$1`, [r3.run_id])).rows[0];
        ok('답변 저장 = 완료 · desk_answer · 실행 기록 done · 단계 3줄 · 행위자 클코', r3.status === '완료' && r3.result.type === 'desk_answer' && run3.status === 'done' && run3.steps.length === 3 + extraStep && run3.steps[0].actor === '클코' && run3.result.lines.length === 2);
        const n1 = (await db.query(`SELECT COUNT(*)::int c FROM notifications WHERE type='desk' AND id > $1 AND link = $2`, [nid0, 'agent-office?o=' + p1.j.order.id])).rows[0].c;
        ok('#636 시험 답변은 종 알림을 만들지 않음(실제 계정 알림 0)', n1 === 0, String(n1));
        let again = ''; try { desk('respond.js', p1.j.order.id, tmpJson({ kind: 'answer', answer: 'x' })); } catch (e) { again = String(e.stderr || e.message); }
        ok('완료된 지시에 다시 답 올리기 거부', /상태라 결과를 올릴 수 없습니다/.test(again));
        // #477 끝난 지시에 [이어서 지시] = 새 지시(reply_to) · 원 지시 상태 그대로 · 창구가 앞 답을 follow_of로 받음
        const fw = await call(tokS, 'POST', `/api/agent-office/orders/${p1.j.order.id}/reply`, { content: '[검증469] 이어서 — 둘째 줄만 고쳐줘' });
        if (fw.j && fw.j.order) made.push(fw.j.order.id);
        const fwRow = fw.j && fw.j.order ? (await db.query(`SELECT reply_to, status FROM pending_orders WHERE id=$1`, [fw.j.order.id])).rows[0] : null;
        const p1After = await row(p1.j.order.id);
        const fwGot = fw.j && fw.j.order ? JSON.parse(desk('get.js', fw.j.order.id)) : {};
        ok('#477 끝난 지시에 이어서 지시 = 새 지시(reply_to) · 원 지시는 완료 그대로 · 창구가 앞 지시·답을 follow_of로 받음',
            fw.status === 200 && fwRow && fwRow.reply_to === p1.j.order.id && p1After.status === '완료' && fwGot.follow_of && fwGot.follow_of.id === p1.j.order.id && /검증용 답변입니다/.test(fwGot.follow_of.answer || '') && /오늘 발송 박스/.test(fwGot.follow_of.content || ''), JSON.stringify({ st: fw.status, fwRow, p1: p1After.status, fo: fwGot.follow_of && fwGot.follow_of.id }));
        if (fw.j && fw.j.order) desk('respond.js', fw.j.order.id, tmpJson({ kind: 'answer', title: '검증 이어서', answer: '이어서 처리 끝' }));
        const fwOther = await call(tokA, 'POST', `/api/agent-office/orders/${p1.j.order.id}/reply`, { content: '[검증469] 관리자도 이어서' });
        if (fwOther.j && fwOther.j.order) { made.push(fwOther.j.order.id); desk('get.js', fwOther.j.order.id); desk('respond.js', fwOther.j.order.id, tmpJson({ kind: 'answer', title: 'x', answer: 'x' })); }
        const staffB = (await db.query(`SELECT id FROM users WHERE role <> 'admin' AND deleted_at IS NULL AND id <> $1 ORDER BY id LIMIT 1`, [staff.id])).rows[0];
        let fwDeny = { status: 'skip' };
        if (staffB) { const tokS2 = jwt.sign({ id: staffB.id, name: 'x', role: 'staff' }, 'verifytest', { expiresIn: '5m' }); fwDeny = await call(tokS2, 'POST', `/api/agent-office/orders/${p1.j.order.id}/reply`, { content: '[검증469] 남의 지시' }); }
        ok('#477 이어서 지시 권한 = 본인·관리자만(다른 직원 403)', fwOther.status === 200 && (fwDeny.status === 403 || fwDeny.status === 'skip'), String(fwDeny.status));
        const s2 = await call(tokS, 'GET', '/api/agent-office/desk-status');
        ok('답변 뒤 대기 중(idle)', s2.j.state === 'idle');

        // ── 4. 승인 흐름
        const p2 = await call(tokS, 'POST', '/api/agent-office/orders', { content: '[검증469] 회원 test 에게 5% 쿠폰 발급해줘' });
        made.push(p2.j.order.id);
        desk('get.js', p2.j.order.id);
        desk('respond.js', p2.j.order.id, tmpJson({ kind: 'approval', action: 'coupon', summary: '[검증469] 5% 쿠폰 1장 발급', impact: '회원 1명 · 쿠폰 1장', plan: '승인되면 발급 후 보유 확인' }));
        ok('승인 요청 = 승인대기', (await row(p2.j.order.id)).status === '승인대기');
        const nA = (await db.query(`SELECT COUNT(*)::int c FROM notifications WHERE type='desk' AND id > $1 AND link = $2`, [nid0, 'agent-office?o=' + p2.j.order.id])).rows[0].c;
        ok('#636 시험 승인 요청은 실제 관리자에게 알림을 만들지 않음(0)', nA === 0, String(nA));
        await leakCheck('승인');
        const ap0 = await call(tokS, 'POST', `/api/agent-office/orders/${p2.j.order.id}/approve`);
        ok('직원은 승인 불가(403)', ap0.status === 403 && (await row(p2.j.order.id)).status === '승인대기');
        const ap1 = await call(tokA, 'POST', `/api/agent-office/orders/${p2.j.order.id}/approve`);
        const r4 = await row(p2.j.order.id);
        ok('대표 승인 = 승인됨 · 승인자 기록', ap1.status === 200 && r4.status === '승인됨' && /대표/.test(r4.result.approved_by || ''));
        const ap2 = await call(tokA, 'POST', `/api/agent-office/orders/${p2.j.order.id}/approve`);
        ok('같은 요청 두 번 승인 불가(400)', ap2.status === 400);
        const got4 = JSON.parse(desk('get.js', p2.j.order.id));
        ok('승인된 지시를 창구가 다시 집음 · 승인 내용 전달', got4.ok && got4.approved_request && got4.approved_request.action === 'coupon');
        desk('respond.js', p2.j.order.id, tmpJson({ kind: 'answer', answer: '[검증469] 실행하지 않은 시험 답변' }));
        const p3 = await call(tokS, 'POST', '/api/agent-office/orders', { content: '[검증469] 가격 바꿔줘' });
        made.push(p3.j.order.id);
        desk('get.js', p3.j.order.id);
        desk('respond.js', p3.j.order.id, tmpJson({ kind: 'approval', action: 'price', summary: '[검증469] 가격 변경', impact: '-', plan: '-' }));
        const rj = await call(tokA, 'POST', `/api/agent-office/orders/${p3.j.order.id}/reject`, { reason: '시험 반려' });
        const r5 = await row(p3.j.order.id);
        ok('반려 = 반려 상태 · 사유 기록 · 창구가 집지 못함', rj.status === 200 && r5.status === '반려' && r5.result.reject_reason === '시험 반려' && JSON.parse(desk('get.js', p3.j.order.id)).ok === false);

        // ── 5. 정산 판독값 → 확인표: 기존 계산 함수와 같은 결과
        const pr = (await db.query(`SELECT partner, items FROM pricing WHERE (start_date IS NULL OR start_date <= (NOW()+interval '9 hours')::date) AND (end_date IS NULL OR end_date >= (NOW()+interval '9 hours')::date) AND partner='효돈농협' ORDER BY start_date DESC NULLS LAST, id DESC LIMIT 1`)).rows[0];
        if (!pr || !Array.isArray(pr.items) || pr.items.length < 2) ok('이번 주 효돈 단가표 있음(정산 판독 검증 전제)', false, '단가표 없음 — 이 절 생략');
        else {
            const a = pr.items[0], b = pr.items[1];
            const items = [{ name: '고당도 하우스감귤 / 상품 및 과수: ' + a.name, qty: 3 }, { name: '고당도 하우스감귤 / 상품 및 과수: ' + b.name, qty: 2 }, { name: '[검증469] 없는 품목', qty: 1 }];
            const expect = Number(a.price) * 3 + Number(b.price) * 2;
            const D = (await db.query(`SELECT to_char((NOW()+interval '9 hours')::date,'YYYY-MM-DD') d`)).rows[0].d; // 오늘(KST) — 단가표가 있는 날짜
            const stCount = async () => (await db.query(`SELECT COUNT(*)::int c, COALESCE(SUM(amount),0)::text a FROM settlements WHERE date::text=$1`, [D])).rows[0];
            const st0 = await stCount();
            const p4 = await call(tokG, 'POST', '/api/agent-office/orders', { content: '[검증469] 효돈 정산관리에 올려줘', image_data: 'data:image/png;base64,iVBORw0KGgo=', image_mime: 'image/png' });
            made.push(p4.j.order.id);
            ok('이미지 지시도 AI 없이 대기', p4.j.order.status === '대기');
            ok('#636 정산 시험 지시 = 시험 번호 이름(대표·실제 직원 화면의 확인표 창 조건 밖)', (await row(p4.j.order.id)).created_by_id === GHOST.id && GHOST.id !== ceo.id && GHOST.id !== staff.id);
            const g4 = JSON.parse(desk('get.js', p4.j.order.id));
            ok('첨부 이미지를 파일로 받음', !!g4.image_path && fs.existsSync(g4.image_path));
            try { fs.unlinkSync(g4.image_path); } catch (_) { }
            desk('respond.js', p4.j.order.id, tmpJson({ kind: 'ocr', partner: '효돈농협유통센터', items, date: D }));
            let r6 = null;
            for (let i = 0; i < 20; i++) { await sleep(1000); r6 = await row(p4.j.order.id); if (r6.status === '질문' || r6.status === '오류') break; }
            const c = r6.result || {};
            ok('서버가 확인표 생성(질문 · settlement_ocr_confirm)', r6.status === '질문' && c.type === 'settlement_ocr_confirm', r6.status + ' ' + (c.error || ''));
            ok('거래처 효돈농협 · 날짜 오늘 · 6박스', c.partner === '효돈농협' && c.date === D && c.box_total === 6, `${c.partner} ${c.date} ${c.box_total}`);
            ok('금액 = 단가표 단가 × 수량(직접 계산과 동일) · 미매칭 1건', Number(c.total) === expect && (c.unmatched || []).length === 1, `${c.total} vs ${expect}`);
            ok('거래처 후보 3곳 계산 보존(확인표 드롭다운용)', c.candidates && Object.keys(c.candidates).length === 3);
            const st1 = await stCount();
            ok('확인 전에는 정산관리에 저장되지 않음(오늘 정산 행·금액 무변동)', st1.c === st0.c && st1.a === st0.a);
            // "아니오" 즉답 = AI 없이 서버가 취소 처리
            // #636: 「아니오」는 최근 1시간 안 가장 새 확인표를 누구 것이든 취소한다 → 469 확인표가 실제로 생겼을 때만 보낸다(못 만들었으면 대표의 진짜 확인표를 취소할 수 있음)
            if (r6.status === '질문' && c.type === 'settlement_ocr_confirm') {
                const no = await call(tokG, 'POST', '/api/agent-office/orders', { content: '아니오' });
                made.push(no.j.order.id);
                const r7 = await row(p4.j.order.id);
                ok('"아니오" = 즉시 취소(창구 거치지 않음) · 저장 0', no.j.order.status === '안내' && r7.status === '취소' && (await stCount()).a === st0.a, `${no.j.order.status} / ${r7.status}`);
            } else ok('"아니오" = 즉시 취소(창구 거치지 않음) · 저장 0', false, '469 확인표가 안 생겨 「아니오」를 보내지 않음');
        }

        await leakCheck('정산');
        // ── 6. 현황판
        const bS = await call(tokS, 'GET', '/api/agent-office/desk/board');
        const bA = await call(tokA, 'GET', '/api/agent-office/desk/board');
        ok('현황판 200 · 채널·발송·할 일 배열', bS.status === 200 && Array.isArray(bS.j.channels) && Array.isArray(bS.j.ship) && Array.isArray(bS.j.todo));
        {   // #633 봇 실패 항목 — 실DB 값이라 건수는 못 박고 꼴만(0건이면 항목 없음 · 있으면 톡톡+문자 = 합)
            const bfT = (bS.j.todo || []).filter(t => t.key === 'botfail');
            ok('#633 현황판 「봇 실패」 항목 = 0건이면 없음 · 있으면 한 줄(톡톡+문자 = 합 · where 글)', bfT.length <= 1 && bfT.every(t => t.count > 0 && Number.isInteger(t.talk) && Number.isInteger(t.sms) && t.talk + t.sms === t.count && t.label === '봇 실패' && t.where === `톡톡 ${t.talk} · 문자 ${t.sms}`), JSON.stringify(bfT));
        }
        ok('매출(정산 회차)은 대표에게만', bS.j.sales === undefined && Array.isArray(bA.j.sales));
        const mine = await call(tokS, 'GET', '/api/agent-office/desk/orders?mine=1');
        ok('내 지시 목록 = 내 것만 · 이미지 원문 미포함', mine.j.orders.length >= 3 && mine.j.orders.every(o => o.created_by_id === staff.id && o.image_data === undefined));

        // ── 6-b. 내 지시에서 지우기(#469-c)
        const hA = await call(tokA, 'POST', `/api/agent-office/orders/${p1.j.order.id}/hide-mine`, { hide: true });
        ok('남의 지시는 지울 수 없음(400)', hA.status === 400);
        const pw = await call(tokS, 'POST', '/api/agent-office/orders', { content: '[검증469] 대기 중 지우기 시도' });
        made.push(pw.j.order.id);
        const hW = await call(tokS, 'POST', `/api/agent-office/orders/${pw.j.order.id}/hide-mine`, { hide: true });
        ok('처리 전(대기) 지시는 지울 수 없음(400)', hW.status === 400);
        const hS = await call(tokS, 'POST', `/api/agent-office/orders/${p3.j.order.id}/hide-mine`, { hide: true });
        const mine2 = await call(tokS, 'GET', '/api/agent-office/desk/orders?mine=1');
        const all2 = await call(tokA, 'GET', '/api/agent-office/desk/orders?limit=100');
        const staffAll = await call(tokS, 'GET', '/api/agent-office/desk/orders?limit=200');
        const staffLegacy = await call(tokS, 'GET', '/api/agent-office/orders?limit=200&include_hidden=true');
        const ownIds = new Set((await db.query(`SELECT id FROM pending_orders WHERE created_by_id=$1`, [staff.id])).rows.map(r => r.id));
        ok('#476 직원은 mine 없이 불러도 본인 지시만(새 화면·종전 경로 둘 다)', staffAll.status === 200 && staffAll.j.orders.length > 0 && staffAll.j.orders.every(o => o.created_by_id === staff.id) && staffLegacy.status === 200 && staffLegacy.j.orders.every(o => ownIds.has(o.id)), staffAll.j.orders.length + '건 / 종전 ' + staffLegacy.j.orders.length + '건');
        const rowH = (await db.query(`SELECT is_deleted, mine_hidden, status FROM pending_orders WHERE id=$1`, [p3.j.order.id])).rows[0];
        ok('끝난 내 지시 지우기 = 내 지시에서 빠짐 · 전체 지시엔 남음 · 삭제 아님 · 상태 무변경', hS.status === 200 && !mine2.j.orders.some(o => o.id === p3.j.order.id) && all2.j.orders.some(o => o.id === p3.j.order.id) && rowH.is_deleted === false && rowH.mine_hidden === true && rowH.status === '반려');
        const hU = await call(tokS, 'POST', `/api/agent-office/orders/${p3.j.order.id}/hide-mine`, { hide: false });
        ok('되돌리기 = 내 지시에 다시 보임', hU.status === 200 && (await call(tokS, 'GET', '/api/agent-office/desk/orders?mine=1')).j.orders.some(o => o.id === p3.j.order.id));

        // ── 6-c. 파일 첨부(#469-i): 창구가 만든 엑셀 → DB 보관 → 내려받기
        const ExcelJS = require('exceljs');
        const xlPath = path.join(os.tmpdir(), '검증469_이익률계산기.xlsx');
        { const wb = new ExcelJS.Workbook(); const ws = wb.addWorksheet('이익률'); ws.addRow(['품목', '판매가', '결제가', '이익']); ws.addRow(['시험', 62800, 47000, { formula: 'B2-C2' }]); await wb.xlsx.writeFile(xlPath); }
        const pf = await call(tokS, 'POST', '/api/agent-office/orders', { content: '[검증469] 이익률 계산기 만들어줘' });
        made.push(pf.j.order.id);
        desk('get.js', pf.j.order.id);
        desk('respond.js', pf.j.order.id, tmpJson({ kind: 'answer', title: '이익률 계산기', answer: '[검증469] 시험용 계산기입니다.', attachments: [xlPath] }));
        const rf = await row(pf.j.order.id);
        const fileId = ((rf.result.files || []).find(f => f.file_id) || {}).file_id;
        madeFiles.push(fileId);
        const frow = fileId ? (await db.query(`SELECT filename, size_bytes FROM report_files WHERE id=$1`, [fileId])).rows[0] : null;
        ok('첨부 = DB 보관 · 답변에 파일 번호', !!fileId && frow && frow.filename === '검증469_이익률계산기.xlsx' && frow.size_bytes === fs.statSync(xlPath).size);
        const dl = await fetch(`http://localhost:${PORT}/api/agent-office/files/${fileId}/download?download=1`, { headers: { Authorization: 'Bearer ' + tokS, Connection: 'close' } });
        const dlBuf = Buffer.from(await dl.arrayBuffer());
        ok('직원 계정으로 내려받기 200 · 엑셀 형식 · 내용 동일', dl.status === 200 && /spreadsheetml/.test(dl.headers.get('content-type') || '') && dlBuf.equals(fs.readFileSync(xlPath)));
        let badExt = ''; const pbad = path.join(os.tmpdir(), 'desk469-bad.exe'); fs.writeFileSync(pbad, 'x');
        const pb = await call(tokS, 'POST', '/api/agent-office/orders', { content: '[검증469] 형식 시험' }); made.push(pb.j.order.id); desk('get.js', pb.j.order.id);
        try { desk('respond.js', pb.j.order.id, tmpJson({ kind: 'answer', answer: 'x', attachments: [pbad] })); } catch (e) { badExt = String(e.stderr || e.message); }
        ok('허용하지 않는 형식은 거부 · 지시는 처리중 그대로', /올릴 수 없는 형식/.test(badExt) && (await row(pb.j.order.id)).status === '처리중');

        await leakCheck('목록·첨부');
        // ── 7. 실렌더
        const { chromium } = require('playwright');
        browser = await chromium.launch();
        const open = async (tok, user, vw) => {
            const ctx = await browser.newContext({ viewport: vw || { width: 1000, height: 900 } });   // 1024 미만 = 카드 보기(#472)
            const pg = await ctx.newPage();
            const errors = []; pg.on('pageerror', e => errors.push(String(e)));
            pg.on('dialog', d => d.accept());
            await pg.route('**/api/auth/me', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: user.id, username: 'test469', name: user.name, position: user.position || '', color: '#4F46E5', role: user.role === 'admin' ? 'admin' : 'user', annualLeave: 0, hasSignature: false }) }));   // #636: 없는 시험 번호라 실제 응답은 404(→ 로그인 화면)
            await pg.goto(`http://localhost:${PORT}/`, { waitUntil: 'domcontentloaded' });
            await pg.evaluate(([t, u]) => { localStorage.setItem('jwt_token', t); localStorage.setItem('jwt_user', JSON.stringify(u)); localStorage.setItem('akm_last_page', 'agent-office'); localStorage.setItem('akm_desk_view', 'table'); }, [tok, user]);
            await pg.reload({ waitUntil: 'networkidle' });
            await pg.waitForTimeout(2500);
            await pg.evaluate(() => { const n = document.querySelector('.nav-item[data-page="agent-office"]'); if (n) n.click(); else if (typeof switchPage === 'function') switchPage('agent-office'); });
            await pg.waitForSelector('#desk-list .desk-card, #desk-list .desk-table, #desk-list .desk-empty', { timeout: 20000 });
            await pg.waitForTimeout(800);
            return { pg, errors, ctx };
        };
        const A = await open(tokA, { id: ceo.id, name: ceo.name, position: '대표', role: 'admin' });
        const v = await A.pg.evaluate(() => {
            const vis = el => !!el && getComputedStyle(el).display !== 'none' && el.offsetParent !== null;
            return {
                root: vis(document.getElementById('ao-desk-root')), legacyOffice: vis(document.getElementById('ao-office')), legacyBar: vis(document.getElementById('ao-order-bar')),
                biz: vis(document.getElementById('ao-biz-filter')), title: (document.querySelector('#desk-ask label[for="desk-input"]') || {}).textContent, sendLabel: document.getElementById('desk-send').getAttribute('aria-label'), oneCard: !!document.querySelector('.desk-top1 #desk-clock') && !!document.querySelector('.desk-top1 #desk-input'),
                clock: document.getElementById('desk-clock').textContent, state: document.getElementById('desk-state-text').textContent,
                img: document.getElementById('desk-char').naturalWidth, panels: document.querySelectorAll('#desk-board .desk-panel').length,
                weather: /날씨/.test(document.getElementById('ao-desk-root').textContent), maru: /마루/.test(document.getElementById('ao-desk-root').textContent),
                approvalTab: !!document.getElementById('desk-tab-approval'), overflow: document.documentElement.scrollWidth > window.innerWidth + 2,
            };
        });
        ok('새 화면 표시 · 종전 조직도·입력바·법인/오션라운지 필터 숨김', v.root && !v.legacyOffice && !v.legacyBar && !v.biz);
        ok('#501 첫 칸 = 한 카드(시계 + 지시 입력칸 「지시 내용」 · [지시 보내기]) · 창구 상태 · 캐릭터 그림 로드', v.title === '지시 내용' && v.sendLabel === '지시 보내기' && v.oneCard && /\d\d:\d\d/.test(v.clock) && !!v.state && v.img > 0, `${v.clock} / ${v.state}`);
        ok('현황판 4칸(대표: 채널·발송·할 일·정산 회차 — #666 「지금 챙길 일」은 다시 현황판 셋째 칸) · 날씨 없음 · 「마루」 글자 없음', v.panels === 4 && !v.weather && !v.maru && await A.pg.evaluate((() => { const b = document.getElementById('desk-todo-box'), bd = document.getElementById('desk-board'); return !!b && b.parentNode === bd && bd.children[2] === b && !document.querySelector('#ao-desk-root .desk-side #desk-todo-box'); })));
        ok('#566 대표 = 승인 결재함 탭 없음 · 가로 넘침 없음', !v.approvalTab && !v.overflow);
        // 지시 보내기(실클릭) — POST는 가로채 실DB 무변경
        const posts = [];
        await A.pg.route('**/api/agent-office/orders', route => { if (route.request().method() === 'POST') { posts.push(route.request().postDataJSON()); return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ message: 'ok', engine: 'desk', order: { id: 0, status: '대기' } }) }); } return route.continue(); });
        await A.pg.fill('#desk-input', '화면 검증 지시');
        await A.pg.click('#desk-send');
        await A.pg.waitForTimeout(800);
        ok('입력 → [지시 보내기] 실클릭 = POST 1회 · 입력칸 비워짐', posts.length === 1 && posts[0].content === '화면 검증 지시' && (await A.pg.inputValue('#desk-input')) === '');
        const sendOff = await A.pg.evaluate(() => document.getElementById('desk-send').disabled);   // #550-b: 비어 있으면 보내기가 꺼져 있다(답 상자와 같게)
        await A.pg.focus('#desk-input'); await A.pg.keyboard.press('Enter');
        await A.pg.waitForTimeout(300);
        ok('빈 입력은 보내지 않음(보내기 버튼 꺼짐 · Enter 도 무시)', sendOff === true && posts.length === 1);
        await A.pg.unroute('**/api/agent-office/orders');
        // #538: 「전체 지시」 탭은 「이전 채팅 이력」(대화 한 줄씩)이 됐다 → 카드 보기 검사는 직원 본인 화면(채팅 탭 · 1000px 카드)에서 한다
        await A.pg.click('.desk-tab[data-tab="all"]'); await A.pg.waitForTimeout(1200);
        const histA = await A.pg.evaluate(() => ({ bar: document.getElementById('desk-histbar').offsetParent !== null, table: !!document.querySelector('#desk-list table'), cards: document.querySelectorAll('#desk-list .desk-card').length }));
        ok('#538 관리자 「이전 채팅 이력」 탭 = 검색칸 보임 · 표·카드 아님', histA.bar && !histA.table && histA.cards === 0, JSON.stringify(histA));
        await A.pg.click('.desk-tab[data-tab="mine"]'); await A.pg.waitForTimeout(800);
        const S2 = await open(tokS, { id: staff.id, name: staff.name, position: staff.position || '', role: 'staff' }, { width: 1000, height: 900 });
        await S2.pg.waitForSelector(`#desk-list .desk-card[data-oid="${p1.j.order.id}"]`, { state: 'attached', timeout: 10000 });
        // #476 미리보기 = 앞 5건(+답해야 하는 건) · 칸 순서 = 지시하기 → 지시 목록 → 확인 필요 문의 → 현황판
        const pv = await S2.pg.evaluate(() => {
            const vis = el => el.offsetParent !== null;
            const cards = Array.from(document.querySelectorAll('#desk-list .desk-card'));
            const shownPlain = cards.filter(c => vis(c) && !/확인 필요|승인 대기/.test(c.querySelector('.desk-badge').textContent)).length;
            const order = Array.from(document.querySelectorAll('#ao-desk-root .desk-main > section')).map(x => x.id || x.className.split(' ')[0]);
            const mb = document.getElementById('desk-list-more').getBoundingClientRect();
            return { total: cards.length, shownPlain, hidden: cards.filter(c => !vis(c)).length, more: document.getElementById('desk-list-more').textContent, moreH: Math.round(mb.height), order };
        });
        ok('#476 지시 목록 미리보기 = 답할 건 외 5건 이하 · 나머지 수 표시 · 칸 순서(지시 목록이 문의 위) · 버튼 44px 이상', pv.shownPlain <= 5 && (pv.hidden === 0 || pv.more.includes(pv.hidden + '건 더')) && ['desk-top,desk-ship,desk-qty,desk-listbox,desk-inbox,desk-board', 'desk-top,desk-ship,desk-qty,desk-sms,desk-listbox,desk-inbox,desk-board'].includes(pv.order.join(','))   /* #594·#595 도구 카드 2개(닫힌 채)가 입력 칸 아래에 · #610 문자 카드는 /api/sms/summary 가 있는 서버에서만 */ && pv.moreH >= 44, JSON.stringify(pv));
        await S2.pg.click('#desk-list-more');
        await S2.pg.waitForTimeout(400);
        const fv = await S2.pg.evaluate(() => { const b = document.getElementById('desk-listbox').getBoundingClientRect(); const cards = Array.from(document.querySelectorAll('#desk-list .desk-card')); return { full: document.getElementById('desk-listbox').classList.contains('is-full'), all: cards.every(c => c.offsetParent !== null), rect: [Math.round(b.top), Math.round(b.left), Math.round(b.width), Math.round(b.height)], vw: innerWidth, vh: innerHeight, lock: getComputedStyle(document.body).overflow, close: !!document.querySelector('#desk-listbox .desk-fullbar .desk-close'), moreHidden: document.getElementById('desk-list-more').offsetParent === null }; });
        ok('#476 [자세히 확인하기] = 화면 크게(전 건 보임 · 닫기 버튼 · 뒤 화면 스크롤 잠금)', fv.full && fv.all && fv.close && fv.lock === 'hidden' && fv.moreHidden && fv.rect[3] >= fv.vh - 60 && fv.rect[2] >= Math.min(fv.vw - 60, 1200), JSON.stringify(fv));
        const card = await S2.pg.evaluate(id => { const c = document.querySelector(`#desk-list .desk-card[data-oid="${id}"]`); return { badge: c.querySelector('.desk-badge').textContent, a: c.querySelector('.desk-a').textContent, copy: !!c.querySelector('[data-act="copy"]') }; }, p1.j.order.id);
        ok('답변 카드 = 완료 배지 · 제목·본문 · [답변 복사]', card.badge === '완료' && card.a.includes('오늘 발송 박스') && card.a.includes('검증용 답변입니다.') && card.copy);
        const rejCard = await S2.pg.evaluate(id => { const c = document.querySelector(`#desk-list .desk-card[data-oid="${id}"]`); return c ? c.textContent : ''; }, p3.j.order.id);
        const dlReq = [];
        S2.pg.on('request', rq => { if (rq.url().includes('/api/agent-office/files/' + fileId + '/download')) dlReq.push(rq.url()); });   // #504 첨부 사진은 화면이 알아서 받으므로(다른 파일 번호) 이 파일만 센다
        const fbtn = await S2.pg.evaluate(id => { const c = document.querySelector(`#desk-list .desk-card[data-oid="${id}"]`); const b = c && c.querySelector('[data-act="file"]'); return b ? { text: b.textContent, h: Math.round(b.getBoundingClientRect().height) } : null; }, pf.j.order.id);
        if (fbtn) { await S2.pg.click(`#desk-list .desk-card[data-oid="${pf.j.order.id}"] [data-act="file"]`); await S2.pg.waitForTimeout(1500); }
        ok('파일 카드 = [내려받기] 버튼 · 실클릭 = 내려받기 요청 1회', !!fbtn && /검증469_이익률계산기.xlsx 내려받기/.test(fbtn.text) && fbtn.h >= 40 && dlReq.length === 1 && dlReq[0].includes('/files/' + fileId + '/'), JSON.stringify(fbtn));
        ok('반려 카드 = 사유 표시 · 승인 버튼 없음', /시험 반려/.test(rejCard) && !/승인하고 실행/.test(rejCard));
        await S2.pg.keyboard.press('Escape');
        await S2.pg.waitForTimeout(300);
        const esc1 = await S2.pg.evaluate(() => ({ full: document.getElementById('desk-listbox').classList.contains('is-full'), lock: document.body.classList.contains('desk-full-open') }));
        await S2.ctx.close().catch(() => { });
        // #670(총검토): #673 뒤로 카드가 비면(실자료 대기 0) 「자세히 확인하기」가 숨는다 → 가짜 대기 줄 1건을 끼워 단추가 보이는 상태에서 크게 보기를 확인한다
        const ibFake = r => r.request().method() !== 'GET' ? r.fallback() : r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ days: 30, at: new Date().toISOString(), counts: { talk: { open: 1, ai: 0, staff: 0 }, qna: { open: 0 }, inquiry: { open: 0 } }, more: {}, sms: null, qna: [], inquiry: [], talk: [{ kind: 'talk', id: 'f670', tkey: 'f670', title: '톡톡 손님 f670', last_text: '시험 줄', last_dir: 'in', last_at: new Date().toISOString(), state: 'open', needs_reply: true, done: false }] }) });
        await A.pg.route('**/api/agent-office/desk/inbox*', ibFake);
        for (let i = 0; i < 12; i++) { await A.pg.evaluate(() => { __aoDesk.S.inboxAt = 0; return __aoDesk.loadInbox(); }); await A.pg.waitForTimeout(500); if (await A.pg.locator('#desk-inbox-list .desk-cu[data-id="f670"]').count()) break; }
        await A.pg.click('#desk-inbox-more');
        await A.pg.waitForTimeout(300);
        const ib1 = await A.pg.evaluate(() => ({ full: document.getElementById('desk-inbox').classList.contains('is-full'), close: document.querySelector('#desk-inbox .desk-close').offsetParent !== null }));
        await A.pg.goBack();
        await A.pg.waitForTimeout(500);
        const ib2 = await A.pg.evaluate(() => ({ full: document.getElementById('desk-inbox').classList.contains('is-full'), page: document.getElementById('page-agent-office').classList.contains('active') }));
        await A.pg.click('#desk-inbox-more'); await A.pg.waitForTimeout(300);
        await A.pg.click('#desk-inbox .desk-close'); await A.pg.waitForTimeout(500);
        const ib3 = await A.pg.evaluate(() => ({ full: document.getElementById('desk-inbox').classList.contains('is-full'), page: document.getElementById('page-agent-office').classList.contains('active'), lock: document.body.classList.contains('desk-full-open') }));
        await A.pg.unroute('**/api/agent-office/desk/inbox*', ibFake); await A.pg.evaluate(() => { __aoDesk.S.inboxAt = 0; return __aoDesk.loadInbox(); }); await A.pg.waitForTimeout(500);
        ok('#476 크게 보기 닫기 = Esc · 뒤로가기(화면은 그대로) · [닫기] 버튼 — 문의 칸도 같은 방식', !esc1.full && !esc1.lock && ib1.full && ib1.close && !ib2.full && ib2.page && !ib3.full && ib3.page && !ib3.lock, JSON.stringify({ esc1, ib1, ib2, ib3 }));
        // #469-b: 보고서함 탭 없음 — 탭 = 내 지시·전체 지시(+관리자 대표 확인함)
        const tabs = await A.pg.evaluate(() => {
            const vis = el => !!el && getComputedStyle(el).display !== 'none' && el.offsetParent !== null;
            return { names: Array.from(document.querySelectorAll('#desk-tabs .desk-tab')).filter(vis).map(t => t.dataset.tab), rep: vis(document.getElementById('ao-reports-view')), repExists: !!document.getElementById('ao-report-tbody'), text: /보고서함/.test(document.getElementById('ao-desk-root').textContent) };
        });
        ok('보고서함 탭·표 없음 · 탭 = 채팅·이전 채팅 이력(#566 승인 결재함 없음) · 옛 보고서함 마크업도 없음(#1418)', tabs.names.join(',') === 'mine,all' && !tabs.rep && !tabs.repExists && !tabs.text, tabs.names.join(','));
        // 오늘 할 일 알림 = 「지금 챙길 일」 칸 (일정표와 같은 조건)
        const rem = await call(tokS, 'GET', '/api/agent-office/today-reminders');
        const brd = await call(tokS, 'GET', '/api/agent-office/desk/board');
        const remTodo = (brd.j.todo || []).filter(t => t.key === 'remind');
        ok('현황판 할 일의 일정 줄 = 기존 오늘 할 일 알림과 같은 건수·같은 문구', remTodo.length === rem.j.reminders.length && remTodo.every((t, i) => t.label === rem.j.reminders[i].line && t.when === rem.j.reminders[i].when), `${remTodo.length}건`);
        await A.pg.route('**/api/agent-office/desk/board', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ channels: [], ship: [], sales: [], is_admin: true, todo: [{ key: 'remind', when: '내일', label: '9/30(수) 14:00 황금향 특가 문자 [문자발송]', count: 1, where: '일정 · 문자발송' }, { key: 'reward', label: '룰렛 당첨 미지급', count: 2, where: '문의 관리 · 당첨 지급' }] }) }));
        await A.pg.evaluate(() => __aoDesk.loadBoard());
        await A.pg.waitForTimeout(600);
        const todoTxt = await A.pg.evaluate(() => Array.from(document.querySelectorAll('#desk-todo-box .desk-todo li:not(.sms-todo)')).map(li => li.querySelector('span').textContent + '|' + li.querySelector('b').textContent + '|' + li.querySelector('small').textContent));
        ok('할 일 칸 표시 = 일정 줄은 「내일」 · 다른 항목은 건수', todoTxt.length === 2 && todoTxt[0] === '9/30(수) 14:00 황금향 특가 문자 [문자발송]|내일|일정 · 문자발송' && /\|2건\|/.test(todoTxt[1]), todoTxt.join(' / '));
        ok('#633 봇 실패 항목이 없으면 줄도 없음', await A.pg.evaluate(() => document.querySelectorAll('#desk-todo-box .bot-fail, #desk-todo-box .bf-go').length === 0));
        await A.pg.unroute('**/api/agent-office/desk/board');
        await A.pg.route('**/api/agent-office/desk/board', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ channels: [], ship: [], sales: [], is_admin: true, todo: [{ key: 'botfail', label: '봇 실패', count: 4, talk: 4, sms: 0, where: '톡톡 4 · 문자 0' }], live: [], today: [], progress: [] }) }));
        await A.pg.waitForTimeout(1400);   // (#631 의 1.2초 재사용 창은 #637 로 없어짐 — 이 대기는 이제 필요 없지만 무해해 그대로 둠)
        await A.pg.evaluate(() => __aoDesk.loadBoard());
        await A.pg.waitForTimeout(600);
        const bf633 = await A.pg.evaluate(() => { const li = document.querySelector('#desk-todo-box .bot-fail'); return li ? { t: li.querySelector('span').textContent + '|' + li.querySelector('b').textContent, bs: Array.from(li.querySelectorAll('.bf-go')).map(b => b.textContent + ':' + b.dataset.bf).join(','), note: li.querySelector('small i').textContent } : null; });
        ok('#633 봇 실패 줄 = 톡톡만 있으면 톡톡 알약 하나 · 문자 겹침 안내 글 없음', !!bf633 && bf633.t === '봇 실패|4건' && bf633.bs === '톡톡 4:talk' && !/문자/.test(bf633.note), JSON.stringify(bf633));
        await A.pg.unroute('**/api/agent-office/desk/board');
        // 확인표 창(기존 모달) 열기 — 가짜 확인표
        await A.pg.click('.desk-tab[data-tab="all"]');
        await A.pg.waitForSelector('#desk-list .desk-h-item, #desk-list .desk-empty', { timeout: 10000 });   // #538 이 탭은 이제 이전 채팅 이력
        const modalOk = await A.pg.evaluate(() => { try { aoShowSettlementConfirm({ type: 'settlement_ocr_confirm', order_id: 0, partner: '효돈농협', date: '2031-01-06', box_total: 1, rows: [{ name: 'x', matched: 'x', qty: 1, price: 1000, subtotal: 1000 }], total: 1000, unmatched: [], candidates: { '효돈농협': { rows: [{ name: 'x', matched: 'x', qty: 1, price: 1000, subtotal: 1000 }], total: 1000, unmatched: [], box_total: 1, catalog: [] } } }); return !!document.querySelector('.ao-settle-overlay'); } catch (e) { return String(e); } });
        ok('정산 확인표 창(기존)이 새 화면에서 열림', modalOk === true, String(modalOk));
        await A.pg.evaluate(() => { document.querySelectorAll('.ao-settle-overlay').forEach(e => e.remove()); aoSettleModalData = null; });
        ok('대표 화면 페이지 오류 0', A.errors.length === 0, A.errors.slice(0, 2).join(' | '));

        // 직원 화면 + 폰 폭
        const B = await open(tokS, { id: staff.id, name: staff.name, position: staff.position || '', role: 'staff' }, { width: 390, height: 844 });
        const w = await B.pg.evaluate(() => ({ approvalTab: !!document.getElementById('desk-tab-approval'), panels: document.querySelectorAll('#desk-board .desk-panel').length, overflow: document.documentElement.scrollWidth > window.innerWidth + 2,
            sendH: document.getElementById('desk-send').getBoundingClientRect().height, mineOnly: Array.from(document.querySelectorAll('#desk-list .desk-card')).length }));
        ok('직원(390px) = 대표 확인함 탭 없음 · 현황판 3칸(정산 회차 없음 · #666 챙길 일은 현황판 셋째 칸) · 가로 넘침 없음 · 버튼 44px 이상', !w.approvalTab && w.panels === 3 && !w.overflow && w.sendH >= 44 && await B.pg.evaluate((() => { const b = document.getElementById('desk-todo-box'), bd = document.getElementById('desk-board'); return !!b && b.parentNode === bd && bd.children[2] === b && !document.querySelector('#ao-desk-root .desk-side #desk-todo-box'); })), JSON.stringify(w));
        // 내 지시 × 실클릭(직원 · 390px)
        await B.pg.click('#desk-list-more'); await B.pg.waitForTimeout(400); // #476 오래된 카드는 크게 보기에서
        const xInfo = await B.pg.evaluate(ids => { const c = id => document.querySelector(`#desk-list .desk-card[data-oid="${id}"]`); const done = c(ids[0]), wait = c(ids[1]); const x = done && done.querySelector('.desk-x'); const r = x ? x.getBoundingClientRect() : null; return { doneX: !!x, size: r ? [Math.round(r.width), Math.round(r.height)] : null, waitX: !!(wait && wait.querySelector('.desk-x')), waitCard: !!wait }; }, [p1.j.order.id, pw.j.order.id]);
        ok('내 지시 카드: 끝난 지시에 × (44px) · 대기 중 지시엔 × 없음', xInfo.doneX && xInfo.size[0] >= 44 && xInfo.size[1] >= 44 && xInfo.waitCard && !xInfo.waitX, JSON.stringify(xInfo));
        await B.pg.click(`#desk-list .desk-card[data-oid="${p1.j.order.id}"] .desk-x`);
        await B.pg.waitForTimeout(900);
        const goneMine = await B.pg.evaluate(id => !document.querySelector(`#desk-list .desk-card[data-oid="${id}"]`), p1.j.order.id);
        const staffTabs = await B.pg.evaluate(() => Array.from(document.querySelectorAll('#desk-tabs .desk-tab')).filter(t => t.offsetParent !== null).map(t => t.dataset.tab).join(','));
        await B.pg.keyboard.press('Escape'); await B.pg.waitForTimeout(300);
        ok('#538 직원 탭 = 채팅 · 이전 채팅 이력(승인 결재함 없음)', staffTabs === 'mine,all', staffTabs);
        const allA = await call(tokA, 'GET', '/api/agent-office/desk/orders?limit=100');
        const inAll = { has: allA.j.orders.some(o => o.id === p1.j.order.id), x: false };
        await B.pg.evaluate(() => __aoDesk.loadOrders(true));
        await B.pg.waitForTimeout(1200);
        const stillGone = await B.pg.evaluate(id => !document.querySelector(`#desk-list .desk-card[data-oid="${id}"]`), p1.j.order.id);
        ok('× 실클릭 = 내 지시에서 사라짐 · 전체 지시(관리자)엔 그대로 · 다시 불러와도 안 보임', goneMine && inAll.has && !inAll.x && stillGone);
        // #476 보내면: 상태 고르개 = 전체로 · 새 카드로 이동 + 강조(POST는 가로채 기존 대기 지시 번호를 돌려준다)
        await B.pg.selectOption('#desk-fs', 'done');
        await B.pg.route('**/api/agent-office/orders', route => route.request().method() === 'POST' ? route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ message: 'ok', engine: 'desk', order: { id: pw.j.order.id, status: '대기' } }) }) : route.continue());
        await B.pg.evaluate(() => window.scrollTo(0, 0));
        await B.pg.fill('#desk-input', '화면 검증 지시(가로챔)');
        await B.pg.click('#desk-send');
        let rv = null;
        for (let i = 0; i < 12 && !(rv && rv.flash); i++) { await B.pg.waitForTimeout(250); rv = await B.pg.evaluate(id => { const c = document.querySelector(`#desk-list [data-oid="${id}"]`); return { fs: document.getElementById('desk-fs').value, flash: !!(c && c.classList.contains('desk-flash')) }; }, pw.j.order.id); }
        await B.pg.waitForTimeout(1000);
        const rv2 = await B.pg.evaluate(id => { const c = document.querySelector(`#desk-list [data-oid="${id}"]`); const r = c && c.getBoundingClientRect(); return r ? [Math.round(r.top), Math.round(r.bottom), innerHeight] : null; }, pw.j.order.id);
        await B.pg.unroute('**/api/agent-office/orders');
        ok('#476 [지시 보내기] 뒤 = 상태 고르개 전체 · 새 카드 강조 · 화면 안으로 이동(390px)', rv && rv.fs === 'all' && rv.flash && rv2 && rv2[0] >= 0 && rv2[0] < rv2[2], JSON.stringify({ rv, rv2 }));
        // #476 H1 되묻기 답 칸: 목록이 다시 그려져도 적던 글이 남는다
        const keep = await B.pg.evaluate(async () => {
            const o = __aoDesk.S.orders[0]; if (!o) return 'no-order';
            const saved = __aoDesk.S.orders.slice();
            __aoDesk.S.orders = [Object.assign({}, o, { id: 99999999, status: '질문', result: { question: '시험 질문' } })].concat(saved);
            __aoDesk.renderList();
            const ta = document.getElementById('reply-99999999'); ta.value = '적던 답'; ta.focus();
            __aoDesk.renderList();
            const ta2 = document.getElementById('reply-99999999');
            const r = { v: ta2 && ta2.value, focus: document.activeElement === ta2 };
            __aoDesk.S.orders = saved; __aoDesk.renderList();
            return r;
        });
        ok('#476 목록이 다시 그려져도 답 칸의 글·커서 유지', keep && keep.v === '적던 답' && keep.focus, JSON.stringify(keep));
        // #477 화면: 끝난 카드 [이어서 지시] → 답 칸 열림 → 취소로 닫힘 · 질문종결 카드 = 물은 것 + 몇 번으로 이어졌는지 · 이어진 지시에 「↳ n번에 이어서」
        const fwUi = await B.pg.evaluate(async () => {
            // #498 진행 중이면 2초마다 목록을 새로 받는다 → 이 블록이 넣은 가짜 지시가 실제 목록으로 바뀌어 [취소] 클릭이 헛돌던 타이밍 문제 — 블록 동안만 주기 새로고침을 멈춘다(검사 내용은 그대로)
            try { await __aoDesk.S.loadP; } catch (e) { }
            __aoDesk.S.loading = true;
            const D = __aoDesk, saved = D.S.orders.slice();
            const base = { created_by: '시험', created_at: new Date().toISOString(), steps: [] };
            D.S.orders = [
                Object.assign({}, base, { id: 99999901, status: '완료', content: '문구 만들어줘', result: { type: 'desk_answer', title: '문구', answer: '1번 문구\n2번 문구' } }),
                Object.assign({}, base, { id: 99999902, status: '질문종결', content: '쿠폰 보내줘', result: { question: '대상이 몇 명인가요?' }, followed_by: 99999903 }),
                Object.assign({}, base, { id: 99999903, status: '대기', content: '30명', reply_to: 99999902 }),
            ];
            D.S.fs = 'all'; D.renderList();
            const q = sel => document.querySelector(sel);
            const btn = q('#desk-list [data-oid="99999901"] [data-act="follow"]');
            const hadBtn = !!btn && btn.textContent.trim() === '이어서 지시';
            btn && btn.click();
            await new Promise(r => setTimeout(r, 50));
            const ta = q('#reply-99999901'), send = q('#desk-list [data-oid="99999901"] [data-act="sendreply"]');
            const opened = !!ta && !!send && document.activeElement === ta;
            const cancel = Array.from(document.querySelectorAll('#desk-list [data-oid="99999901"] [data-act="follow"]')).find(b => b.textContent.trim() === '취소');
            cancel && cancel.click();
            await new Promise(r => setTimeout(r, 50));
            const closed = !q('#reply-99999901');
            const qc = q('#desk-list [data-oid="99999902"]').textContent;
            const th = q('#desk-list [data-oid="99999903"]').textContent;
            D.S.orders = saved; D.S.loading = false; D.S.again = false; D.S.sig = ''; D.renderList();
            return { hadBtn, opened, closed, asked: /물은 것/.test(qc) && /대상이 몇 명인가요/.test(qc) && /99999903번 지시로 이어서/.test(qc), thread: /↳ 99999902번에 이어서/.test(th), noFollowOnWait: true };
        });
        ok('#477 [이어서 지시] 열기·취소 · 질문종결 카드에 물은 것·이어진 번호 · 이어진 지시에 「↳ n번에 이어서」', fwUi.hadBtn && fwUi.opened && fwUi.closed && fwUi.asked && fwUi.thread, JSON.stringify(fwUi));
        ok('직원 화면 페이지 오류 0', B.errors.length === 0, B.errors.slice(0, 2).join(' | '));

        // 다른 메뉴 무회귀
        const pages = ['main', 'schedule', 'settlement', 'pricing', 'invoice', 'inquiry', 'data'];
        const bad = [];
        for (const p of pages) {
            const r = await A.pg.evaluate(async name => { const n = document.querySelector(`.nav-item[data-page="${name}"]`); if (!n) return 'no-nav'; n.click(); await new Promise(r => setTimeout(r, 700)); const el = document.getElementById('page-' + name); return el && el.classList.contains('active') && el.offsetHeight > 50 ? 'ok' : 'blank'; }, p);
            if (r !== 'ok' && r !== 'no-nav') bad.push(p + ':' + r);
        }
        const dark = await A.pg.evaluate(() => { const el = document.getElementById('page-data'); return !!el.querySelector('.desk'); });
        ok('다른 메뉴 7곳 진입 정상 · 어두운 테마가 다른 메뉴에 새지 않음 · 오류 0', bad.length === 0 && !dark && A.errors.length === 0, bad.join(',') || A.errors.slice(0, 2).join(' | '));

        // #472 넓은 화면(PC) = 표 보기 · 오른쪽 칸(LIVE 로그·오늘 일정·업무 현황) · 상태 고르개
        const W = await open(tokA, { id: ceo.id, name: ceo.name, position: '대표', role: 'admin' }, { width: 1440, height: 950 });
        await W.pg.waitForSelector('#desk-list .desk-table, #desk-list .desk-empty', { timeout: 20000 });
        const wide = await W.pg.evaluate(() => {
            const q = sel => document.querySelector(sel);
            const th = Array.from(document.querySelectorAll('#desk-list .desk-table th')).map(e => e.textContent.trim());
            const side = ['desk-live', 'desk-today', 'desk-prog'].map(id => { const e = document.getElementById(id); return e ? e.textContent.trim().length > 0 : false; });
            return {
                table: !!q('#desk-list .desk-table'), card: !!q('#desk-list .desk-card'), th,
                side, quick: document.querySelectorAll('#desk-inbox-tabs button').length, inboxList: !!document.querySelector('#desk-inbox-list .desk-cu, #desk-inbox-list .desk-empty'), oldQuick: !!document.getElementById('desk-quick'),
                filter: !!q('#desk-fs'), weather: /날씨|구름|℃/.test(document.getElementById('ao-desk-root').textContent),
                light: getComputedStyle(q('.desk-panel')).backgroundColor,
                overflow: document.getElementById('ao-desk-root').scrollWidth > window.innerWidth + 2,
            };
        });
        ok('PC = 표 보기(카드 아님) · 머리글 6칸', wide.table && !wide.card && wide.th.length === 6, wide.th.join(' | '));
        ok('오른쪽 칸 3개가 내용을 그린다', wide.side.every(Boolean), JSON.stringify(wide.side));
        ok('#661 손님 연락 칸(전체 + 채널 4개 · 목록) · 빠른 실행 없음 · 상태 고르개 · 날씨 없음', wide.quick === 5 && wide.inboxList && !wide.oldQuick && wide.filter && !wide.weather, '채널 ' + wide.quick + '개');
        {   // #661(대표 10/12) 손님 연락 카드 = 전체 대화 한 목록(문자·톡톡·상품 Q&A·주문 문의 · 최근 대화순) · 칩 숫자 = 대기(서버 counts.open 그대로) · 대기 줄만 [확인]
            const at = m => new Date(Date.now() - m * 60000).toISOString(), posts = [];
            const body = () => ({ days: 30, at: at(0), counts: { sms: { open: 1 }, talk: { open: 5, ai: 0, staff: 0 }, qna: { open: 0, ai: 0, staff: 0 }, inquiry: { open: 1, ai: 0, staff: 0 } }, more: { sms: 0, talk: 3, qna: 0, inquiry: 0 },
                sms: [{ kind: 'sms', id: 901, phone_full: '01012345678', customer_hint: '효돈 · 10/9 발송', last_text: '언제 오나요', last_dir: 'in', last_at: at(1), unread: 1, needs_reply: true, done: false }],
                talk: [{ kind: 'talk', id: 'v1', tkey: 'k1', title: '톡톡 손님 711a', sub: '하우스감귤', last_text: '유라조생 언제부터 받을 수 있나요?', last_dir: 'in', last_at: at(2), state: 'open', needs_reply: true, done: false },
                    { kind: 'talk', id: 'v2', tkey: 'k2', title: '톡톡 손님 22bc', last_text: '그린레몬은 3kg·5kg로 준비돼 있어요', last_dir: 'out', last_at: at(3), state: 'ai', needs_reply: false, done: false },
                    { kind: 'talk', id: 'v3', tkey: 'k3', title: '톡톡 손님 9f01', last_text: '세 번째', last_dir: 'in', last_at: at(5), state: 'open', needs_reply: true, done: false },
                    { kind: 'talk', id: 'v4', tkey: 'k4', title: '톡톡 손님 4d2e', last_text: '네 번째(확인한 글)', last_dir: 'in', last_at: at(6), state: 'open', needs_reply: false, done: true, seen: true }],
                qna: [{ kind: 'qna', id: 7201, title: '황금향 가정용 3kg', sub: 'kim***', last_text: '안내드린 대로 내일 출고됩니다', last_dir: 'out', last_at: at(4), state: 'staff', needs_reply: false, done: false }],
                inquiry: [{ kind: 'inquiry', id: 8301, title: '미니밤호박 특품 5kg', sub: '박**', last_text: '주소 변경 부탁드려요', last_dir: 'in', last_at: at(7), state: 'open', needs_reply: true, done: false }] });
            await W.pg.route('**/api/agent-office/desk/inbox**', r => { if (r.request().method() === 'POST') { posts.push(r.request().postDataJSON()); return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, message: '확인했습니다' }) }); } return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body()) }); });
            // #637 뒤: 페이지가 먼저 보낸 실제 inbox 조회가 아직 가는 중이면 loadInbox 가 그 답(실제 자료)을 나눠 받는다 → 가짜 줄(v2)이 보일 때까지 다시 받는다
            for (let i = 0; i < 12; i++) { await W.pg.evaluate(() => { __aoDesk.S.inboxAt = 0; return __aoDesk.loadInbox(); }); await W.pg.waitForTimeout(600); if (await W.pg.locator('#desk-inbox-list .desk-cu[data-id="v2"]').count()) break; }
            const cu = () => W.pg.evaluate(() => { const rows = Array.from(document.querySelectorAll('#desk-inbox-list .desk-cu')), n = k => document.getElementById('inbox-n-' + k).textContent;
                return { title: document.querySelector('#desk-inbox .desk-inbox-head > b').textContent, chips: ['sms', 'talk', 'qna', 'inquiry'].map(n).join('|'), smsTab: !document.querySelector('#desk-inbox-tabs [data-k="sms"]').hidden, sel: (document.querySelector('#desk-inbox-tabs [aria-selected="true"]') || { dataset: {} }).dataset.k, seen: !!document.getElementById('desk-inbox-seen'),
                    ids: rows.map(r => r.dataset.kind + ':' + r.dataset.id).join(','), visible: rows.filter(r => r.offsetParent !== null).length, wait: rows.filter(r => r.classList.contains('wait')).map(r => r.dataset.id).join(','), dots: rows.filter(r => r.querySelector('.desk-cu-dot')).length,
                    btns: rows.map(r => { const b = r.querySelector('.desk-cu-ok'); return b ? b.textContent : '-'; }).join(','), me: rows.filter(r => r.querySelector('.desk-cu-last .sms-me')).map(r => r.dataset.id).join(','), who0: rows[0] ? rows[0].querySelector('.desk-cu-who b').textContent : '', ch: rows.map(r => r.querySelector('.desk-cu-ch').textContent).join(','), more: document.getElementById('desk-inbox-more').textContent, over: document.getElementById('desk-inbox').scrollWidth > document.getElementById('desk-inbox').clientWidth + 1 }; });
            const c1 = await cu();
            ok('#663 손님 연락 카드 = 미처리(대기) 줄만(네 채널 · 최근 대화순 4줄 — 받은 7줄 중) · 칩 = 서버 대기 수(문자 1 · 톡톡 5 · 상품 0 · 주문 1) · 못 실은 대기 3건 = 「n건 더」', c1.title === '손님 연락' && c1.chips === '1|5|0|1' && c1.smsTab && c1.sel === 'all' && !c1.seen && c1.ids === 'sms:901,talk:v1,talk:v3,inquiry:8301' && c1.visible === 4 && c1.who0 === '010-1234-5678' && c1.ch === '문자,톡톡,톡톡,주문문의' && /3건 더/.test(c1.more) && !c1.over, JSON.stringify(c1));
            ok('#663 줄마다 [확인](문자는 단추 없음) · 답한 줄·확인한 줄은 카드에 없음', c1.wait === '901,v1,v3,8301' && c1.btns === '-,확인,확인,확인' && c1.me === '', JSON.stringify(c1));
            await W.pg.click('#desk-inbox-tabs button[data-k="talk"]'); await W.pg.waitForTimeout(300); const c2 = await cu();
            await W.pg.click('#desk-inbox-tabs button[data-k="talk"]'); await W.pg.waitForTimeout(300); const c3 = await cu();
            ok('#663 칩을 누르면 그 채널 대기만(톡톡 2줄 · 못 실은 3건 「n건 더」) · 다시 누르면 전체', c2.sel === 'talk' && c2.ids === 'talk:v1,talk:v3' && /3건 더/.test(c2.more) && c3.sel === 'all' && c3.ids === c1.ids, JSON.stringify([c2.ids, c2.more, c3.sel]));
            await W.pg.click('#desk-inbox-list .desk-cu[data-id="v1"] .desk-cu-ok'); await W.pg.waitForTimeout(700);
            await W.pg.click('#desk-inbox-more'); await W.pg.waitForTimeout(300);
            await W.pg.click('#desk-inbox-list .desk-cu[data-id="v3"] .desk-cu-ok'); await W.pg.waitForTimeout(700);
            ok('#663 [확인] = review { kind, id, undo:false }(카드에 되돌리기 단추 없음)', posts.length === 2 && posts[0].kind === 'talk' && posts[0].id === 'v1' && posts[0].undo === false && posts[1].id === 'v3' && posts[1].undo === false && !(await W.pg.locator('#desk-inbox-list [data-ib="undo"]').count()), JSON.stringify(posts));
            await W.pg.keyboard.press('Escape'); await W.pg.waitForTimeout(300);
        }
        await W.pg.unroute('**/api/agent-office/desk/inbox**');
        ok('밝은 화면 · 가로 넘침 없음', /255, 255, 255/.test(wide.light) && !wide.overflow, wide.light);
        const more = await W.pg.$('#desk-list .desk-more');
        if (more) {
            await more.click(); await W.pg.waitForTimeout(600);
            const opened = await W.pg.evaluate(() => !!document.querySelector('#desk-list .detailrow'));
            ok('표에서 ⋯ 를 누르면 자세한 내용이 펼쳐진다', opened);
            // #484: 줄(지시 내용 칸)을 눌러도 열리고 · 펼친 칸 = 지시 내용 전문 + 「클코 답변」 표식 + 답변 줄이지 않음(전체 보기 버튼 없음)
            await W.pg.click('#desk-list .desk-more'); await W.pg.waitForTimeout(400);   // 일단 접고(재렌더 뒤라 selector 재질의)
            // 답변(완료)이 있는 줄을 골라 누른다 — 진행 중·되묻기 줄은 답변 칸이 없다
            const ansRow = await W.pg.evaluate(() => { const r = Array.from(document.querySelectorAll('#desk-list tr.row')).find(t => /^완료|답변함$/.test(t.querySelector('.desk-badge').textContent.trim())); return r ? r.dataset.oid : null; });
            await W.pg.click(ansRow ? '#desk-list tr.row[data-oid="' + ansRow + '"] .c-q' : '#desk-list tr.row .c-q'); await W.pg.waitForTimeout(600);
            const rc = await W.pg.evaluate(() => {
                const d = document.querySelector('#desk-list .detailrow td.detail'); if (!d) return null;
                const a = d.querySelector('.desk-a.answer');
                return { opened: true, qFull: !!d.querySelector('.desk-q-full'), label: a ? a.querySelector('.desk-a-label').textContent : null,
                    clamped: !!(a && (a.classList.contains('clamp') || a.classList.contains('pv'))), toggle: !!d.querySelector('[data-act="toggle"]'),
                    accent: a ? getComputedStyle(a).borderLeftWidth : null, acts: (() => { const x = d.querySelector('.desk-a-acts'); return x ? getComputedStyle(x).borderLeftWidth + '/' + !!x.querySelector('[data-act="copy"]') + '/' + !!x.querySelector('[data-act="follow"]') : null; })(), rowMarked: !!document.querySelector('#desk-list tr.row.opened') };
            });
            ok('#484 줄을 누르면 열림 · 지시 내용 전문 · 「클코 답변」 표식 · 줄임 없음 · 전체 보기 버튼 없음 · 왼쪽 띠', !!rc && rc.qFull && rc.label === '클코 답변' && !rc.clamped && !rc.toggle && rc.accent === '4px' && rc.acts === '4px/true/true' && rc.rowMarked, JSON.stringify(rc));
            await W.pg.click(ansRow ? '#desk-list tr.row[data-oid="' + ansRow + '"] .c-q' : '#desk-list tr.row .c-q'); await W.pg.waitForTimeout(400);
            ok('#484 다시 누르면 접힘', await W.pg.evaluate(() => !document.querySelector('#desk-list .detailrow')));
        } else ok('표에 펼칠 행이 없어 건너뜀', true);
        await W.pg.selectOption('#desk-fs', 'err');
        await W.pg.waitForTimeout(600);
        const filtered = await W.pg.evaluate(() => {
            const rows = Array.from(document.querySelectorAll('#desk-list .desk-table tr.row'));
            const bad = rows.filter(r => !/오류|반려/.test(r.querySelector('.desk-badge').textContent)).length;
            return { rows: rows.length, bad, empty: !!document.querySelector('#desk-list .desk-empty') };
        });
        ok('상태 고르개 = 고른 것만 남는다', filtered.bad === 0, JSON.stringify(filtered));
        ok('넓은 화면 페이지 오류 0', W.errors.length === 0, W.errors.slice(0, 2).join(' | '));
        await leakCheck('화면');
        ok('#636 실행 도중 실제 계정 화면에 보이는 시험 지시 0(승인·정산·목록·화면 구간마다)', leaks.length === 4 && leaks.every(x => / 0$/.test(x)), leaks.join(' · '));
    } catch (e) {
        ok('검증 중 예외 없음', false, e.message);
    } finally {
        try {
            if (db) {
                if (made.length) {
                    // #636: 숨기기만 하면 「처리중·대기」 상태가 그대로 남는다 → 안 끝난 줄은 취소로 닫고 내 지시·이력에서도 내린다
                    await db.query(`UPDATE pending_orders SET status='취소' WHERE id = ANY($1::int[]) AND status IN ('대기','처리중','판독완료','확인표작성','질문','승인대기','승인됨')`, [made]);
                    await db.query(`UPDATE pending_orders SET is_deleted=true, mine_hidden=true, hist_hidden=true WHERE id = ANY($1::int[])`, [made]);
                    await db.query(`UPDATE pending_orders SET is_deleted=true, mine_hidden=true, hist_hidden=true WHERE created_by_id IN (990469, 990470, 990471) AND is_deleted=false`);   // made 에 못 담긴 채 죽은 줄
                    await db.query(`UPDATE agent_runs SET is_deleted=true WHERE id IN (SELECT run_id FROM pending_orders WHERE id = ANY($1::int[]) AND run_id IS NOT NULL)`, [made]);
                }
                if (madeFiles.filter(Boolean).length) await db.query(`UPDATE report_files SET is_deleted=true WHERE id = ANY($1::int[])`, [madeFiles.filter(Boolean)]);
                if (S_nid0 != null && made.length) await db.query(`DELETE FROM notifications WHERE type='desk' AND id > $1 AND link = ANY($2::text[])`, [S_nid0, made.map(x => 'agent-office?o=' + x)]);   // #636: 시험 지시의 알림만(종전엔 그 사이 생긴 실제 창구 알림까지 지웠음)
                await db.query(`DELETE FROM agent_office_config WHERE key='desk_heartbeat'`);
                // 앞선 실행이 중간에 죽어 남긴 시험 줄도 같이 닫는다(시험 번호 이름이거나 [검증469] 머리말 · 안 끝난 것만)
                await db.query(`UPDATE pending_orders SET status='취소', mine_hidden=true, hist_hidden=true, is_deleted=true
                                 WHERE (content LIKE '[검증469]%' OR created_by_id IN (990469, 990470, 990471)) AND status IN ('대기','처리중','판독완료','확인표작성','질문','승인대기','승인됨')`);
                const left = (await db.query(`SELECT COUNT(*)::int c FROM pending_orders WHERE (content LIKE '[검증469]%' OR created_by_id IN (990469, 990470, 990471)) AND (is_deleted=false OR status IN ('대기','처리중','판독완료','확인표작성','질문','승인대기','승인됨'))`)).rows[0].c;
                ok('시험 지시 정리(숨김 처리) · 시험 알림 삭제', left === 0, `시험 지시 ${made.length}건`);
                await db.end();
            }
        } catch (e) { console.error('정리 실패:', e.message); }
        if (browser) await browser.close().catch(() => { });
        if (srv) srv.kill();
        const pass = results.filter(r => r.pass).length;
        console.log(`\n결과 ${pass}/${results.length}`);
        process.exit(pass === results.length ? 0 : 1);
    }
})();
