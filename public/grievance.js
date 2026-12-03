// #1366(대표 12/3) 고충·제보 — 「내 정보」 메뉴의 [고충·제보] 탭
//   전 직원: 접수(분류 · 내용 · 「익명으로 접수」 기본 체크) → 접수번호(+ 익명이면 조회 코드 1회) · 결과 조회(실명 = 내 접수 · 익명 = 접수번호 + 조회 코드).
//   대표 계정만: 처리 목록(접수일은 날짜만 · 10일 넘으면 강조) → 상세(내용 · 조치 내용 · 회신 · 상태 · 이력) · 처리대장 엑셀.
//   탭 켜고 끄기는 payslip.js setTab 한 곳(TABS 에 'grv') — 이 파일은 자기 판(#grv-root)만 그린다. 서버 계약 = grievance.js(루트).
//   🔴 조회 코드는 화면 기억(S.done)에만 잠깐 둔다 — localStorage·주소·로그에 남기지 않는다.
(function () {
    'use strict';
    const $ = id => document.getElementById(id);
    const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const me = () => { try { return (typeof currentUser !== 'undefined' && currentUser) || JSON.parse(localStorage.getItem('jwt_user') || 'null') || {}; } catch (e) { return {}; } };
    const isOwner = () => me().role === 'admin' && me().position === '대표';
    const toast = (m, t, ms) => { if (typeof showToast === 'function') showToast(m, t, ms); };
    const tokenHdr = () => ({ Authorization: 'Bearer ' + (localStorage.getItem('jwt_token') || '') });
    const call = async (url, method, body) => {
        const h = tokenHdr(); if (body) h['Content-Type'] = 'application/json';
        const r = await fetch(url, { method: method || 'GET', headers: h, body: body ? JSON.stringify(body) : undefined }); let j = null; try { j = await r.json(); } catch (e) { j = null; }
        return { ok: r.ok && !!j && j.ok !== false, status: r.status, body: j || {} };
    };
    const NOTICE = '근로조건, 차별, 괴롭힘·성희롱, 안전, 금품·청탁 등 무엇이든 알려주세요. 익명으로 접수할 수 있고, 회사는 제보한 사람을 찾지 않습니다. 접수나 제보를 이유로 불이익을 주지 않습니다(인사규정 제33조의2). 대표가 당사자인 일은 고용노동부(☎ 1350)에 직접 신고할 수 있습니다.';
    const CATS = ['근로조건', '차별', '괴롭힘·성희롱', '안전보건', '윤리 위반(금품·청탁 등)', '기타'];
    const STS = ['접수', '확인중', '처리완료'];
    const S = { mine: null, anonOnly: false, err: '', busy: false, done: null, form: { category: '', content: '', anonymous: true }, look: { no: '', code: '' }, lookRes: null, lookBusy: false,
        adm: null, aerr: '', openId: 0, detail: null, dform: null, saving: false };

    const badge = st => `<span class="ps-badge${st === '처리완료' ? ' seen' : ''}">${esc(st)}</span>`;
    const replyHtml = x => x.reply ? `<p class="grv-reply"><b>회신</b>${esc(x.reply)}</p>` : `<p class="grv-reply none">${x.status === '처리완료' ? '회신 글이 없어요.' : '아직 회신이 없어요.'}</p>`;

    // ── 접수 ────────────────────────────────────────────────
    function keep() {   // 다시 그리기 전에 치던 값을 집어 둔다
        if ($('grv-cat')) S.form = { category: $('grv-cat').value, content: $('grv-content').value, anonymous: S.anonOnly ? true : $('grv-anon').checked };
        if ($('grv-look-no')) S.look = { no: $('grv-look-no').value, code: $('grv-look-code').value };
        if (S.openId && $('grv-d-note')) S.dform = { status: $('grv-d-status').value, action_note: $('grv-d-note').value, reply: $('grv-d-reply').value };
    }
    function formHtml() {
        if (S.done) {
            const d = S.done;
            return `<div class="grv-done" id="grv-done" role="status" tabindex="-1">
                <p class="grv-done-h">접수했어요</p>
                <dl class="grv-kv"><dt>접수번호</dt><dd id="grv-done-no">${esc(d.no)}</dd>${d.code ? `<dt>조회 코드</dt><dd id="grv-done-code">${esc(d.code)}</dd>` : ''}</dl>
                ${d.code ? '<p class="ps-msg err grv-warn">이 코드를 적어 두세요. 다시 볼 수 없습니다.</p><p class="ps-note">결과는 아래 「결과 조회」에서 접수번호와 이 코드로 볼 수 있어요.</p>'
                    : '<p class="ps-note">결과는 아래 「결과 조회 › 내 접수」에서 볼 수 있어요.</p>'}
                <div class="ps-acts"><button type="button" class="ps-btn primary" data-grv="done-ok">${d.code ? '적어 뒀어요' : '확인'}</button></div></div>`;
        }
        const f = S.form;
        return `<div class="grv-form">
                <label class="ps-f">분류<select class="ps-in" id="grv-cat"><option value="">분류 고르기</option>${CATS.map(c => `<option${f.category === c ? ' selected' : ''}>${esc(c)}</option>`).join('')}</select></label>
                <label class="ps-f">내용<textarea class="ps-in grv-ta" id="grv-content" maxlength="5000" rows="6" placeholder="언제, 어디서, 무슨 일이 있었는지 아는 만큼 적어 주세요.">${esc(f.content)}</textarea></label>
                <label class="ps-check"><input type="checkbox" id="grv-anon"${f.anonymous || S.anonOnly ? ' checked' : ''}${S.anonOnly ? ' disabled' : ''}> 익명으로 접수</label>
                <p class="ps-note grv-anon-note">${S.anonOnly ? '여럿이 같이 쓰는 계정이라 익명으로만 접수돼요.' : '체크를 풀면 이름과 함께 접수되고, 결과를 「내 접수」에서 바로 볼 수 있어요.'}</p>
            </div>
            <div class="ps-acts"><button type="button" class="ps-btn primary" id="grv-send"${S.busy ? ' disabled' : ''}>${S.busy ? '접수하는 중' : '접수하기'}</button><span class="ps-msg" id="grv-msg" role="status"></span></div>`;
    }
    // ── 결과 조회 ────────────────────────────────────────────
    function mineHtml() {
        if (S.err) return `<p class="ps-empty" role="alert">${esc(S.err)} <button type="button" class="ps-link" data-grv="reload">다시 불러오기</button></p>`;
        if (S.mine == null) return '<p class="ps-empty">불러오는 중</p>';
        if (!S.mine.length) return '<p class="ps-empty grv-empty">이름으로 접수한 것이 없어요.</p>';
        return '<ul class="ps-list grv-list">' + S.mine.map(x => `<li class="ps-row grv-row"><div class="ps-row-main"><b>${esc(x.no)} · ${esc(x.category)}</b><span class="ps-row-sub">접수 ${esc(x.date)}${x.closed_date ? ' · 처리 ' + esc(x.closed_date) : ''}</span>${replyHtml(x)}</div>${badge(x.status)}</li>`).join('') + '</ul>';
    }
    function lookHtml() {
        const r = S.lookRes;
        return `<div class="ps-form grv-look">
                <label class="ps-f">접수번호<input type="text" class="ps-in" id="grv-look-no" value="${esc(S.look.no)}" maxlength="14" placeholder="예: G-2026-001" autocomplete="off" autocapitalize="characters"></label>
                <label class="ps-f">조회 코드<input type="text" class="ps-in" id="grv-look-code" value="${esc(S.look.code)}" maxlength="20" placeholder="예: ABCD-EFGH-JKLM" autocomplete="off" autocapitalize="characters" spellcheck="false"></label>
                <button type="button" class="ps-btn" id="grv-look-go"${S.lookBusy ? ' disabled' : ''}>${S.lookBusy ? '찾는 중' : '조회'}</button>
            </div><span class="ps-msg" id="grv-look-msg" role="status"></span>
            ${r ? `<ul class="ps-list grv-list" id="grv-look-res"><li class="ps-row grv-row"><div class="ps-row-main"><b>${esc(r.no)} · ${esc(r.category)}</b><span class="ps-row-sub">접수 ${esc(r.date)}${r.closed_date ? ' · 처리 ' + esc(r.closed_date) : ''}</span>${replyHtml(r)}</div>${badge(r.status)}</li></ul>` : ''}`;
    }
    // ── 대표: 처리 ───────────────────────────────────────────
    function detailHtml() {
        const d = S.detail; if (!d) return '<li class="grv-detail"><p class="ps-empty">불러오는 중</p></li>';
        const f = S.dform || { status: d.status, action_note: d.action_note, reply: d.reply };
        return `<li class="grv-detail" id="grv-detail">
            <p class="grv-lab">접수 내용 <small>고칠 수 없어요</small></p><div class="grv-content" id="grv-d-content">${esc(d.content)}</div>
            <label class="ps-f">조치 내용<textarea class="ps-in grv-ta" id="grv-d-note" maxlength="3000" rows="4" placeholder="확인한 것·조치한 것을 적어 주세요(접수자에게는 안 보여요).">${esc(f.action_note)}</textarea></label>
            <label class="ps-f">접수자에게 보일 회신<textarea class="ps-in grv-ta" id="grv-d-reply" maxlength="3000" rows="3" placeholder="접수자가 결과 조회에서 보는 글이에요.">${esc(f.reply)}</textarea></label>
            <label class="ps-f grv-st">상태<select class="ps-in" id="grv-d-status">${STS.map(s => `<option${f.status === s ? ' selected' : ''}>${s}</option>`).join('')}</select></label>
            <div class="ps-acts"><button type="button" class="ps-btn primary" id="grv-d-save"${S.saving ? ' disabled' : ''}>${S.saving ? '저장하는 중' : '저장'}</button><button type="button" class="ps-btn" data-grv="close">닫기</button><span class="ps-msg" id="grv-d-msg" role="status"></span></div>
            <p class="grv-lab">변경 이력</p><ul class="grv-hist">${(d.history || []).map(h => `<li>${esc(h.date)} · ${esc(h.what)}</li>`).join('')}</ul></li>`;
    }
    function admHtml() {
        if (!isOwner()) return '';
        let body;
        if (S.aerr) body = `<p class="ps-empty" role="alert">${esc(S.aerr)} <button type="button" class="ps-link" data-grv="areload">다시 불러오기</button></p>`;
        else if (S.adm == null) body = '<p class="ps-empty">불러오는 중</p>';
        else if (!S.adm.length) body = '<p class="ps-empty" id="grv-adm-zero">접수 0건</p>';
        else body = `<p class="ps-note" id="grv-adm-count">접수 ${S.adm.length}건 · 안 끝난 것 ${S.adm.filter(x => x.status !== '처리완료').length}건</p><ul class="ps-list grv-list grv-adm">` + S.adm.map(x => `<li class="ps-row grv-row${x.over ? ' new' : ''}" data-id="${x.id}">
                <div class="ps-row-main"><b>${esc(x.no)} · ${esc(x.category)}</b><span class="ps-row-sub">접수 ${esc(x.date)} · ${x.anonymous ? '익명' : '실명 ' + esc(x.name || '')} · ${x.status === '처리완료' ? '처리 ' + esc(x.closed_date || '') + '(' + x.days + '일)' : '경과 ' + x.days + '일'}${x.over ? ' <span class="ps-msg err grv-over">10일 넘음</span>' : ''}</span></div>
                ${badge(x.status)}<button type="button" class="ps-btn${S.openId === x.id ? '' : ' primary'}" data-grv="open" data-id="${x.id}" aria-expanded="${S.openId === x.id}">${S.openId === x.id ? '닫기' : '열기'}</button></li>${S.openId === x.id ? detailHtml() : ''}`).join('') + '</ul>';
        return `<section class="card ps-card" aria-labelledby="grv-adm-h"><h2 id="grv-adm-h">고충·제보 처리 <small>대표</small></h2>
            <p class="ps-note">대표 계정에만 보여요. 접수일은 날짜까지만 보이고, 익명 접수는 누가 냈는지 남지 않아요. 접수 글은 고치거나 지울 수 없어요.</p>
            <div id="grv-adm">${body}</div>
            <div class="ps-acts"><button type="button" class="ps-btn" id="grv-export">처리대장 엑셀 내려받기</button><span class="ps-msg" id="grv-ex-msg" role="status"></span></div></section>`;
    }
    function draw() {
        const root = $('grv-root'); if (!root) return;
        keep();
        root.innerHTML = `<section class="card ps-card" aria-labelledby="grv-h"><h2 id="grv-h">고충·제보</h2>
                <div class="ps-row new grv-notice" id="grv-notice">${esc(NOTICE)}</div><div id="grv-form">${formHtml()}</div></section>
            <section class="card ps-card" aria-labelledby="grv-res-h"><h2 id="grv-res-h">결과 조회</h2>
                <p class="grv-lab">내 접수 <small>이름으로 접수한 것</small></p><div id="grv-mine">${mineHtml()}</div>
                <p class="grv-lab">익명 접수 조회</p>${lookHtml()}</section>` + admHtml();
    }
    const say = (id, t, bad) => { const m = $(id); if (m) { m.textContent = t; m.classList.toggle('err', !!bad); } };
    async function loadMine() { try { const r = await call('/api/grievance/mine'); if (!r.ok) throw new Error(r.body.error || '불러오지 못했어요.'); S.mine = r.body.items || []; S.anonOnly = !!r.body.anon_only; S.err = ''; } catch (e) { S.err = (e && e.message) || '불러오지 못했어요.'; } }
    async function loadAdm() { if (!isOwner()) return; try { const r = await call('/api/grievance/admin'); if (!r.ok) throw new Error(r.body.error || '불러오지 못했어요.'); S.adm = r.body.items || []; S.aerr = ''; } catch (e) { S.aerr = (e && e.message) || '불러오지 못했어요.'; } }
    // 여럿이 쓰는 PC 대비: 탭을 떠나거나(payslip.js setTab) 로그아웃·다른 로그인(토큰이 바뀜)이면 조회 코드 판·조회 입력·결과·쓰던 글을 화면 기억에서 비운다
    function reset() {
        S.done = null; S.look = { no: '', code: '' }; S.lookRes = null; S.form = { category: '', content: '', anonymous: true }; S.mine = null; S.adm = null; S.openId = 0; S.detail = null; S.dform = null; S.err = ''; S.aerr = '';
        const root = $('grv-root'); if (root) root.innerHTML = '';
    }
    async function load() { const tk = localStorage.getItem('jwt_token') || ''; if (S.tok !== tk) { if (S.tok != null) reset(); S.tok = tk; } draw(); await Promise.all([loadMine(), loadAdm()]); draw(); }

    async function send() {
        if (S.busy) return; keep(); const f = S.form;
        if (!f.category) { say('grv-msg', '분류를 골라 주세요.', true); $('grv-cat').focus(); return; }
        if (!f.content.trim()) { say('grv-msg', '내용을 적어 주세요.', true); $('grv-content').focus(); return; }
        S.busy = true; draw();
        try {
            const r = await call('/api/grievance', 'POST', { category: f.category, content: f.content, anonymous: f.anonymous });
            S.busy = false;
            if (!r.ok) { draw(); say('grv-msg', r.body.error || '접수하지 못했어요.', true); return; }
            S.done = { no: r.body.no, code: r.body.code || '' }; S.form = { category: '', content: '', anonymous: true };
            ['grv-cat', 'grv-content'].forEach(id => { if ($(id)) $(id).value = ''; });   // 칸을 먼저 비워야 draw() 가 옛 값을 다시 집지 않는다
            await Promise.all([loadMine(), loadAdm()]); draw(); const d = $('grv-done'); if (d) d.focus({ preventScroll: false });
        } catch (e) { S.busy = false; draw(); say('grv-msg', '통신이 끊겼어요. 다시 눌러 주세요.', true); }
    }
    async function lookup() {
        if (S.lookBusy) return; keep();
        if (!S.look.no.trim() || !S.look.code.trim()) { say('grv-look-msg', '접수번호와 조회 코드를 적어 주세요.', true); (S.look.no.trim() ? $('grv-look-code') : $('grv-look-no')).focus(); return; }
        S.lookBusy = true; S.lookRes = null; draw();
        try { const r = await call('/api/grievance/lookup', 'POST', { no: S.look.no, code: S.look.code }); S.lookBusy = false;
            if (!r.ok) { draw(); say('grv-look-msg', r.body.error || '찾지 못했어요.', true); return; }
            S.lookRes = r.body.item; draw();
        } catch (e) { S.lookBusy = false; draw(); say('grv-look-msg', '통신이 끊겼어요. 다시 눌러 주세요.', true); }
    }
    function closeDetail() { if (!S.openId) return false; const id = S.openId; S.openId = 0; S.detail = null; S.dform = null; draw(); const b = document.querySelector(`#grv-adm [data-grv="open"][data-id="${id}"]`); if (b) b.focus({ preventScroll: true }); return true; }
    async function openDetail(id) {
        id = Number(id); if (S.openId === id) return void closeDetail();
        const old = $('grv-detail'); if (old) old.remove();   // 다른 줄의 치던 값이 새 줄로 넘어가지 않게(draw 의 keep 이 집기 전에 뗀다)
        S.openId = id; S.detail = null; S.dform = null; draw();
        const r = await call('/api/grievance/admin/' + id).catch(() => ({ ok: false, body: {} }));
        if (S.openId !== id) return;
        if (!r.ok) { S.openId = 0; draw(); return toast(r.body.error || '열지 못했어요.', '', 4500); }
        S.detail = r.body.item; draw();
    }
    async function saveDetail() {
        if (S.saving || !S.openId || !S.detail) return; keep(); const id = S.openId, f = S.dform;
        S.saving = true; draw();
        const r = await call('/api/grievance/admin/' + id, 'PUT', f).catch(() => ({ ok: false, body: {} }));
        S.saving = false;
        if (!r.ok) { draw(); say('grv-d-msg', r.body.error || '저장하지 못했어요.', true); return; }
        S.detail = r.body.item; S.dform = null; ['grv-d-note', 'grv-d-reply', 'grv-d-status'].forEach(k => { const el = $(k); if (el) el.remove(); }); await loadAdm(); draw();
        say('grv-d-msg', r.body.changed ? '저장했어요' : '바뀐 것이 없어요'); if (r.body.changed) toast('저장했어요', 'lime');
    }
    async function exportXlsx(btn) {
        if (btn.disabled) return; btn.disabled = true; say('grv-ex-msg', '만드는 중');
        try {
            const r = await fetch('/api/grievance/admin/export', { headers: tokenHdr() }); if (!r.ok) { let e = ''; try { e = (await r.json()).error; } catch (_) { } throw new Error(e || '내려받지 못했어요.'); }
            const url = URL.createObjectURL(new Blob([await r.arrayBuffer()], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
            const d = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10), a = document.createElement('a'); a.href = url; a.download = `고충·제보_처리대장_${d}.xlsx`; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 60000);
            say('grv-ex-msg', '내려받았어요');
        } catch (e) { say('grv-ex-msg', (e && e.message) || '내려받지 못했어요.', true); }
        finally { if (btn.isConnected) btn.disabled = false; }
    }

    function bind() {
        if (document.body.dataset.grvBound) return; document.body.dataset.grvBound = '1';
        document.addEventListener('click', e => {
            const t = e.target; if (!t.closest) return;
            if (t.closest('#btn-logout')) return void reset();
            if (!t.closest('#grv-root')) return;
            const b = t.closest('[data-grv]');
            if (b) { const k = b.dataset.grv;
                if (k === 'done-ok') { S.done = null; draw(); const c = $('grv-cat'); if (c) c.focus({ preventScroll: true }); return; }
                if (k === 'reload' || k === 'areload') return void load();
                if (k === 'open') return void openDetail(b.dataset.id);
                if (k === 'close') return void closeDetail();
            }
            if (t.closest('#grv-send')) return void send();
            if (t.closest('#grv-look-go')) return void lookup();
            if (t.closest('#grv-d-save')) return void saveDetail();
            const ex = t.closest('#grv-export'); if (ex) return void exportXlsx(ex);
        });
        document.addEventListener('keydown', e => {
            const t = e.target; if (!t || !t.closest || !t.closest('#grv-root')) return;
            if (e.key === 'Escape' && t.closest('#grv-detail') && closeDetail()) { e.preventDefault(); return; }
            if (e.key === 'Enter' && (t.id === 'grv-look-no' || t.id === 'grv-look-code')) { e.preventDefault(); lookup(); }
        });
    }
    window.AkmGrievance = { load: () => { bind(); return load(); }, reset, _state: S };
    if (document.readyState !== 'loading') bind(); else document.addEventListener('DOMContentLoaded', bind);
})();
