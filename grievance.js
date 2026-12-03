// #1366(대표 12/3 「ESG 제출용 · 간단한 틀」) 고충·제보 창구 — 서버(내 정보 > 고충·제보 · 화면 = public/grievance.js)
//   · 접수 = 로그인한 전 직원. 「익명으로 접수」가 기본. 처리(목록·상세·조치·회신·상태·엑셀) = 대표 계정만(ownerOnly · 다른 관리자 계정도 403).
//   🔴 익명성(이 파일의 핵심 — 고칠 때 깨지 말 것)
//     - 익명 접수 줄: user_id·user_name = NULL · IP·User-Agent 는 어디에도 저장하지 않는다 · audit 은 actor 없이 출처(source 'grievance')와 접수번호만.
//     - 조회 코드는 sha256 해시로만 저장(원문은 접수 응답에 1회) · 틀린 코드 반복은 메모리 카운터로 막는다(계정 번호는 메모리에만 · 저장·로그 0).
//     - 대표 화면·엑셀에 내려가는 접수일·처리일은 날짜까지만(created_at 은 저장하되 API 가 KST 날짜만 준다).
//     - 이 파일은 요청한 사람을 console 에 찍지 않는다(오류 로그 = 오류 글만). 접수자 추적·역조회 기능은 만들지 않는다.
//     - 공용 계정(발주컴퓨터 = 사용자 10)은 익명 접수만(서버가 실명 접수를 거절).
//   · 새 표 한 개(additive) · 물리 삭제·자동 삭제 없음 · 접수 글(분류·내용)은 대표도 못 고친다(조치 내용·회신·상태만).
//   · 알림 = 새 접수 때 대표 텔레그램 「고충·제보 새 접수 1건」 한 줄(내용·분류·작성자 없음).
//   계약:
//     GET  /api/grievance/mine              전 직원 · { anon_only, items:[{ no, date, category, status, reply, closed_date }] } (실명으로 낸 내 접수만)
//     POST /api/grievance                   전 직원 · { category, content, anonymous } → { ok, no, anonymous, code? }  (code = 익명일 때만 · 이때 1회)
//     POST /api/grievance/lookup            전 직원 · { no, code } → { item:{ no, date, category, status, reply, closed_date } }
//     GET  /api/grievance/admin             대표 · { items:[{ id, no, date, category, anonymous, name, status, days, over, closed_date }] }
//     GET  /api/grievance/admin/:id         대표 · 위 + content · action_note · reply · history
//     PUT  /api/grievance/admin/:id         대표 · { status?, action_note?, reply? }
//     GET  /api/grievance/admin/export      대표 · 처리대장 xlsx(접수번호·접수일·분류·상태·처리일·조치 요약 — 내용 원문·실명 없음)
'use strict';
const crypto = require('crypto');
const CATEGORIES = ['근로조건', '차별', '괴롭힘·성희롱', '안전보건', '윤리 위반(금품·청탁 등)', '기타'];
const STATUSES = ['접수', '확인중', '처리완료'];
const OVER_DAYS = 10;                 // 접수 뒤 10일 넘게 안 끝난 줄 = 강조
const MAX_CONTENT = 5000, MAX_NOTE = 3000;
const CODE_ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';   // 헷갈리는 글자(0·O·1·I) 뺀 32자 · 12자 = 60비트
const FAIL_MAX = 5, FAIL_WINDOW_MS = 10 * 60 * 1000;      // 틀린 코드 5번 → 10분 쉼
const NO_RE = /^G-(20\d{2})-(\d{1,6})$/;

const newCode = () => { const b = crypto.randomBytes(12); let s = ''; for (let i = 0; i < 12; i++) s += CODE_ALPHA[b[i] & 31]; return s.slice(0, 4) + '-' + s.slice(4, 8) + '-' + s.slice(8); };
const normCode = c => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const hashCode = c => crypto.createHash('sha256').update('grv1366:' + normCode(c)).digest('hex');
const noOf = (yr, seq) => `G-${yr}-${String(seq).padStart(3, '0')}`;
const kstDay = () => new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);   // 이력·익명 줄에는 시각을 남기지 않는다(날짜만)
const clean = (s, max) => String(s == null ? '' : s).replace(/\r\n?/g, '\n').replace(/\0/g, '').trim().slice(0, max);

module.exports = function mountGrievance(app, deps) {
    const { pool, authMiddleware, ownerOnly, writeAudit, notifyTelegram, ExcelJS } = deps;
    const T = deps.table || process.env.GRV_TABLE || 'grievances';
    if (!/^[a-z][a-z0-9_]{2,40}$/.test(T)) throw new Error('[고충·제보] 표 이름이 맞지 않습니다: ' + T);   // 가짜 표 이름이 틀리면 조용히 운영 표로 떨어지지 않고 멈춘다
    const SHARED = new Set((deps.sharedIds || [10]).map(Number));   // 공용 계정 = 익명만
    const audit = (action, id, changes, actor) => { try { return writeAudit({ action, targetType: 'grievance', targetId: id, changes, source: 'grievance', actor: actor || null }); } catch (e) { return null; } };
    const ready = (async () => {
        await pool.query(`CREATE TABLE IF NOT EXISTS ${T} (
            id SERIAL PRIMARY KEY,
            yr INTEGER NOT NULL,
            seq INTEGER NOT NULL,
            category VARCHAR(40) NOT NULL,
            content TEXT NOT NULL,
            anonymous BOOLEAN NOT NULL DEFAULT TRUE,
            user_id INTEGER,
            user_name VARCHAR(60),
            code_hash VARCHAR(64),
            status VARCHAR(12) NOT NULL DEFAULT '접수',
            action_note TEXT NOT NULL DEFAULT '',
            reply TEXT NOT NULL DEFAULT '',
            history JSONB NOT NULL DEFAULT '[]'::jsonb,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            closed_at TIMESTAMPTZ,
            UNIQUE (yr, seq)
        )`);
    })().catch(e => { console.error('[고충·제보] 표 준비 실패:', e.message); throw e; });
    ready.catch(() => { });
    const fail = (res, code, error, extra) => res.status(code).json(Object.assign({ ok: false, error }, extra || {}));
    const wrap = fn => async (req, res) => { try { await ready; await fn(req, res); } catch (e) { console.error('[고충·제보]', e.message); if (!res.headersSent) fail(res, 500, '처리하지 못했어요. 잠시 뒤 다시 해 주세요.'); } };   // 요청한 사람은 찍지 않는다
    const DATE = col => `to_char(${col} AT TIME ZONE 'Asia/Seoul', 'YYYY-MM-DD')`;
    const PUB = `yr, seq, ${DATE('created_at')} AS date, category, status, reply, ${DATE('closed_at')} AS closed_date`;
    const pub = r => ({ no: noOf(r.yr, r.seq), date: r.date, category: r.category, status: r.status, reply: r.reply || '', closed_date: r.closed_date || null });
    // 경과일 = 접수일 → (끝났으면 처리일 · 아니면 오늘) · KST 날짜 차
    const ADM = `id, yr, seq, ${DATE('created_at')} AS date, category, anonymous, CASE WHEN anonymous THEN NULL ELSE user_name END AS name, status, ${DATE('closed_at')} AS closed_date,
        ((COALESCE(closed_at, NOW()) AT TIME ZONE 'Asia/Seoul')::date - (created_at AT TIME ZONE 'Asia/Seoul')::date) AS days`;
    const adm = r => ({ id: r.id, no: noOf(r.yr, r.seq), date: r.date, category: r.category, anonymous: !!r.anonymous, name: r.name || null, status: r.status, days: Number(r.days) || 0,
        over: r.status !== '처리완료' && Number(r.days) > OVER_DAYS, closed_date: r.closed_date || null });

    // ── 접수(전 직원) ────────────────────────────────────────
    async function submit({ category, content, anonymous, user }) {
        const bad = (code, error) => ({ code, body: { ok: false, error } });
        category = String(category || '').trim(); content = clean(content, MAX_CONTENT + 1);
        if (!CATEGORIES.includes(category)) return bad(400, '분류를 골라 주세요.');
        if (!content) return bad(400, '내용을 적어 주세요.');
        if (content.length > MAX_CONTENT) return bad(400, `내용이 너무 길어요(${MAX_CONTENT.toLocaleString()}자까지).`);
        const anon = anonymous !== false;
        if (!anon && SHARED.has(Number(user && user.id))) return bad(400, '여럿이 같이 쓰는 계정은 익명으로만 접수할 수 있어요.');
        const code = anon ? newCode() : null;
        const yr = Number(new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 4));
        const first = [{ at: kstDay(), what: '접수' }];
        let row = null;
        for (let i = 0; i < 4 && !row; i++) {   // 연번 = 그 해 마지막 + 1 · 동시에 들어와 겹치면(UNIQUE) 다시
            try {
                row = (await pool.query(`INSERT INTO ${T} (yr, seq, category, content, anonymous, user_id, user_name, code_hash, history, created_at)
                    SELECT $1::int, COALESCE(MAX(seq), 0) + 1, $2::text, $3::text, $4::boolean, $5::int, $6::text, $7::text, $8::jsonb,
                        CASE WHEN $4::boolean THEN date_trunc('day', NOW() AT TIME ZONE 'Asia/Seoul') AT TIME ZONE 'Asia/Seoul' ELSE NOW() END FROM ${T} WHERE yr = $1::int
                    RETURNING id, yr, seq`, [yr, category, content, anon, anon ? null : Number(user.id), anon ? null : String(user.name || '').slice(0, 60), anon ? hashCode(code) : null, JSON.stringify(first)])).rows[0];
            } catch (e) { if (e && e.code === '23505' && i < 3) continue; throw e; }
        }
        if (!row) throw new Error('접수번호를 만들지 못했습니다');
        const no = noOf(row.yr, row.seq);
        await audit('grievance_submit', row.id, { no, anonymous: anon }, anon ? null : user);   // 익명 = actor 없음(출처·접수번호만)
        if (typeof notifyTelegram === 'function') { try { Promise.resolve(notifyTelegram('고충·제보 새 접수 1건')).catch(() => { }); } catch (e) { /* 알림 실패가 접수를 막지 않는다 */ } }
        return { code: 200, body: Object.assign({ ok: true, no, anonymous: anon }, anon ? { code } : {}) };
    }
    app.post('/api/grievance', authMiddleware, wrap(async (req, res) => {
        const b = req.body || {};
        const r = await submit({ category: b.category, content: b.content, anonymous: b.anonymous, user: req.user });
        res.status(r.code).json(r.body);
    }));

    // ── 내 접수(실명으로 낸 것만) ─────────────────────────────
    app.get('/api/grievance/mine', authMiddleware, wrap(async (req, res) => {
        const r = await pool.query(`SELECT ${PUB} FROM ${T} WHERE anonymous = FALSE AND user_id = $1::int ORDER BY yr DESC, seq DESC`, [Number(req.user.id)]);
        res.json({ ok: true, anon_only: SHARED.has(Number(req.user.id)), categories: CATEGORIES, items: r.rows.map(pub) });
    }));

    // ── 익명 접수 결과 조회(접수번호 + 조회 코드) ───────────────
    const fails = new Map();   // 계정 번호 → [틀린 시각…] · 메모리에만(저장·로그 0)
    const failsOf = uid => { const now = Date.now(), a = (fails.get(uid) || []).filter(t => now - t < FAIL_WINDOW_MS); if (a.length) fails.set(uid, a); else fails.delete(uid); return a; };
    app.post('/api/grievance/lookup', authMiddleware, wrap(async (req, res) => {
        const uid = Number(req.user.id), b = req.body || {};
        if (failsOf(uid).length >= FAIL_MAX) return fail(res, 429, '여러 번 맞지 않았어요. 10분 뒤에 다시 해 주세요.');
        const m = NO_RE.exec(String(b.no || '').trim().toUpperCase()), code = normCode(b.code);
        let row = null;
        if (m && code.length === 12) row = (await pool.query(`SELECT ${PUB} FROM ${T} WHERE yr = $1::int AND seq = $2::int AND anonymous = TRUE AND code_hash = $3::text`, [Number(m[1]), Number(m[2]), hashCode(code)])).rows[0] || null;
        if (!row) { const a = failsOf(uid); a.push(Date.now()); fails.set(uid, a); return fail(res, 404, '접수번호나 조회 코드가 맞지 않아요.'); }   // 번호가 없는지 코드가 틀렸는지는 알려 주지 않는다
        res.json({ ok: true, item: pub(row) });
    }));

    // ── 처리(대표 계정만) ────────────────────────────────────
    app.get('/api/grievance/admin', authMiddleware, ownerOnly, wrap(async (req, res) => {
        const r = await pool.query(`SELECT ${ADM} FROM ${T} ORDER BY yr DESC, seq DESC`);
        res.json({ ok: true, statuses: STATUSES, over_days: OVER_DAYS, items: r.rows.map(adm) });
    }));
    const histOut = h => (Array.isArray(h) ? h : []).map(x => ({ date: String(x.at || '').slice(0, 10), what: String(x.what || '') }));   // 이력은 날짜(KST)만 저장한다
    async function exportRows() { return (await pool.query(`SELECT ${ADM}, action_note FROM ${T} ORDER BY yr, seq`)).rows; }
    app.get('/api/grievance/admin/export', authMiddleware, ownerOnly, wrap(async (req, res) => {
        const rows = await exportRows();
        const wb = new ExcelJS.Workbook(), ws = wb.addWorksheet('고충·제보 처리대장');
        ws.columns = [{ header: '접수번호', key: 'no', width: 14 }, { header: '접수일', key: 'date', width: 12 }, { header: '분류', key: 'category', width: 24 }, { header: '상태', key: 'status', width: 10 }, { header: '처리일', key: 'closed', width: 12 }, { header: '조치 요약', key: 'note', width: 60 }];
        ws.getRow(1).font = { bold: true };
        rows.forEach(r => ws.addRow({ no: noOf(r.yr, r.seq), date: r.date, category: r.category, status: r.status, closed: r.closed_date || '', note: String(r.action_note || '').replace(/\s+/g, ' ').trim().slice(0, 200) }));
        if (!rows.length) ws.addRow({ no: '접수 0건' });
        ws.getColumn('note').alignment = { wrapText: true, vertical: 'top' };
        const buf = Buffer.from(await wb.xlsx.writeBuffer());
        const day = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.setHeader('Content-Disposition', `attachment; filename="grievance-${day}.xlsx"; filename*=UTF-8''${encodeURIComponent('고충·제보_처리대장_' + day + '.xlsx')}`);
        res.setHeader('Cache-Control', 'private, no-store');
        res.end(buf);
    }));
    const detailOf = async id => { const r = (await pool.query(`SELECT ${ADM}, content, action_note, reply, history FROM ${T} WHERE id = $1::int`, [id])).rows[0]; return r ? Object.assign(adm(r), { content: r.content, action_note: r.action_note || '', reply: r.reply || '', history: histOut(r.history) }) : null; };
    app.get('/api/grievance/admin/:id', authMiddleware, ownerOnly, wrap(async (req, res) => {
        const id = parseInt(req.params.id, 10); if (!(id > 0)) return fail(res, 400, '번호가 맞지 않아요.');
        const item = await detailOf(id); if (!item) return fail(res, 404, '그 접수를 찾지 못했어요.');
        res.json({ ok: true, item });
    }));
    // 조치 내용·회신·상태만 바꾼다(분류·내용은 바꾸는 길이 없다) · 바뀐 것만 이력에 덧붙임
    app.put('/api/grievance/admin/:id', authMiddleware, ownerOnly, wrap(async (req, res) => {
        const id = parseInt(req.params.id, 10); if (!(id > 0)) return fail(res, 400, '번호가 맞지 않아요.');
        const b = req.body || {};
        const cur = (await pool.query(`SELECT status, action_note, reply FROM ${T} WHERE id = $1::int`, [id])).rows[0]; if (!cur) return fail(res, 404, '그 접수를 찾지 못했어요.');
        const status = b.status == null ? cur.status : String(b.status);
        if (!STATUSES.includes(status)) return fail(res, 400, '상태는 접수·확인중·처리완료 가운데 하나예요.');
        const note = b.action_note == null ? cur.action_note : clean(b.action_note, MAX_NOTE), reply = b.reply == null ? cur.reply : clean(b.reply, MAX_NOTE);
        const what = [];
        if (status !== cur.status) what.push(`상태 ${cur.status} → ${status}`);
        if (note !== (cur.action_note || '')) what.push('조치 내용 고침');
        if (reply !== (cur.reply || '')) what.push('회신 고침');
        if (!what.length) return res.json({ ok: true, changed: false, item: await detailOf(id) });
        await pool.query(`UPDATE ${T} SET status = $2::text, action_note = $3::text, reply = $4::text,
                closed_at = CASE WHEN $2::text = '처리완료' THEN COALESCE(closed_at, NOW()) ELSE NULL END,
                history = history || $5::jsonb WHERE id = $1::int`, [id, status, note, reply, JSON.stringify([{ at: kstDay(), what: what.join(' · ') }])]);
        await audit('grievance_update', id, { what }, req.user);   // 처리한 사람(대표)은 남긴다 · 접수자 정보는 없다
        res.json({ ok: true, changed: true, item: await detailOf(id) });
    }));

    return { ready, submit, table: T, CATEGORIES, STATUSES, _hashCode: hashCode };
};
