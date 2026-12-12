// #1439(대표 12/12) 손님 연락 창 답 칸 [자주 쓰는 문구] — 문자(ao-desk.js)·톡톡·상품문의·주문문의(ao-inbox.js) 네 탭이 같이 쓰는 판
//   고르면 답 칸에 들어간다(바로 보내지 않음 · 칸이 비면 그대로 · 글이 있으면 지우지 않고 끝에 줄 바꿔 이어 붙임 · 첫 「○○」를 골라 둔 채 직원이 고쳐 씀)
//   폰(≤720) = 아래에서 올라오는 판 · PC = 단추 위로 펼침 목록 · 종류 칩으로 거르기 · 관리자(대표·조가영)는 같은 판에서 [문구 편집](추가·고치기·순서·지우기)
//   문구 = 서버 GET/PUT /api/agent-office/reply-phrases(agent_office_config 'reply_phrases' = { cats:[{id,name,order}], items:[{id,cat,order,title,text}] } · 코드에 문구 0) · 60초 기억 · 편집 저장 뒤 바로 비움
//   title = 문구 위 작은 제목(고르기 쉬우라고 · 없으면 미리보기만) · 순서는 서버가 order 순으로 내려 준 배열 순서 그대로
//   뒤로가기: ao-desk.js 가 AkmPhrases.setHistory({ push, drop }) 로 겹 하나를 맡긴다(없으면 Esc·덮개·×로만 닫힘) · 화면에서 닫을 때 history.back 을 부르지 않는다(drop 이 칸을 되돌림)
//   색 = --d-* 토큰만(--d-ph-1~6 종류 점 · 야간 값은 ao-desk.css #568 블록) · 모양 = ao-desk.css 「#1439」 블록
(function () {
    'use strict';
    const URL_ = '/api/agent-office/reply-phrases', TTL = 60000, ORDER_PAD = '○○';
    const P = { data: null, at: 0, loading: null, el: null, ta: null, from: null, cat: '', edit: null, delArm: '', hist: null, saving: false, err: '', conflict: false, reloadArm: false, closeArm: false, full: false, drag: null, dragAt: 0, animT: 0 };
    const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const toast = (m, ms) => { if (typeof window.showToast === 'function') window.showToast(m, '', ms || 2600); };
    const phone = () => window.matchMedia('(max-width: 720px)').matches;
    const admin = () => { if (P.data && typeof P.data.can_edit === 'boolean') return P.data.can_edit; try { const u = JSON.parse(localStorage.getItem('jwt_user') || '{}'); return !!u && u.role === 'admin'; } catch (e) { return false; } };
    const newId = p => p + Date.now().toString(36).slice(-5) + Math.random().toString(36).slice(2, 6);
    async function call(method, body) {
        const r = await fetch(URL_, { method, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (localStorage.getItem('jwt_token') || '') }, body: body ? JSON.stringify(body) : undefined });
        const j = await r.json().catch(() => ({}));
        if (r.status === 401 && typeof window.akmSessionExpired === 'function') window.akmSessionExpired();
        return { status: r.status, ok: r.ok, body: j || {} };
    }
    const errOf = (r, fb) => (r && r.body && typeof r.body.error === 'string' && /[가-힣]/.test(r.body.error)) ? r.body.error : fb;
    const byOrder = a => a.map((x, i) => ({ x, i, o: x && x.order != null && x.order !== '' && Number.isFinite(Number(x.order)) ? Number(x.order) : Infinity })).sort((p, q) => p.o - q.o || p.i - q.i).map(p => p.x);
    function norm(b) {
        const cats = byOrder(Array.isArray(b && b.cats) ? b.cats : []).filter(c => c && c.id && c.name).map(c => ({ id: String(c.id), name: String(c.name) }));
        const ids = new Set(cats.map(c => c.id));
        const items = byOrder(Array.isArray(b && b.items) ? b.items : []).filter(x => x && x.id && ids.has(String(x.cat)) && String(x.text || '').trim()).map(x => ({ id: String(x.id), cat: String(x.cat), title: String(x.title || ''), text: String(x.text) }));
        return { cats, items, updated_at: String((b && b.updated_at) || ''), can_edit: !!(b && b.can_edit) };
    }
    function load(force) {
        if (!force && P.data && Date.now() - P.at < TTL) return Promise.resolve(P.data);
        if (P.loading) return P.loading;
        P.loading = call('GET').then(r => { P.loading = null; if (!r.ok) throw new Error(errOf(r, '문구를 불러오지 못했어요')); P.data = norm(r.body); P.at = Date.now(); P.err = ''; return P.data; })
            .catch(e => { P.loading = null; P.err = (e && e.message) || '문구를 불러오지 못했어요'; throw e; });
        return P.loading;
    }

    // ── 편집 상태(고친 게 있는지 · 409 뒤 다시 불러오기) ──
    const editKey = E => JSON.stringify({ c: E.cats.map(c => [c.id, String(c.name || '')]), i: E.items.map(x => [x.id, x.cat, String(x.title || ''), String(x.text || '')]) });
    function mkEdit() { const E = { cats: P.data.cats.map(c => Object.assign({}, c)), items: P.data.items.map(x => Object.assign({}, x)), base: P.data.updated_at }; E.orig = editKey(E); return E; }
    function dirty() { if (!P.edit) return false; readEdit(); return editKey(P.edit) !== P.edit.orig; }
    // 같은 종류 안에서만 순서를 옮기므로, 종류 순서대로 다시 늘어놓은 배열을 저장한다(보이는 순서 = 저장 순서)
    const grouped = E => E.cats.flatMap(c => E.items.filter(x => x.cat === c.id));

    // ── 답 칸에 넣기 ──
    function insert(text) {
        const ta = P.ta; if (!ta || !ta.isConnected) { toast('답 칸을 찾지 못했어요. 대화를 다시 열어 주세요'); return false; }
        const add = String(text || '').trim(); if (!add) return false;
        const cur = ta.value, head = cur.trim() ? cur.replace(/\s+$/, '') + '\n' : '', next = head + add;
        const max = ta.maxLength > 0 ? ta.maxLength : Infinity;
        if (next.length > max) { toast('글자 수가 넘어요 — 답 칸 글을 줄인 뒤 넣어 주세요'); return false; }
        ta.value = next;
        ta.dispatchEvent(new Event('input', { bubbles: true }));   // 글자 수·보내기 단추·초안 띠는 각 탭의 종전 sync 가 따라간다
        const at = next.indexOf(ORDER_PAD, head.length);
        try { ta.focus({ preventScroll: true }); if (at >= 0) ta.setSelectionRange(at, at + ORDER_PAD.length); else ta.setSelectionRange(next.length, next.length); } catch (e) { /* 선택을 못 해도 글은 들어갔다 */ }
        return true;
    }

    // ── 판 그리기 ──
    function root() {
        if (P.el && P.el.isConnected) return P.el;
        const el = document.createElement('div');
        el.className = 'akm-ph'; el.id = 'akm-ph'; el.hidden = true;
        el.innerHTML = '<div class="akm-ph-back" data-ph-x="1"></div>'
            + '<section class="akm-ph-card" role="dialog" aria-modal="true" aria-labelledby="akm-ph-h" tabindex="-1">'
            + '<button type="button" class="akm-ph-grip" aria-label="판 크게(화면 가득)" aria-pressed="false"><i aria-hidden="true"></i></button>'   // #1439-2 폰 손잡이(끌기·톡) · PC 는 숨김
            + '<header class="akm-ph-head"><h2 class="akm-ph-h" id="akm-ph-h">자주 쓰는 문구</h2><span class="akm-ph-hact" id="akm-ph-hact"></span>'
            + '<button type="button" class="akm-ph-x" data-ph-x="1" aria-label="닫기">×</button></header>'
            + '<div class="akm-ph-body" id="akm-ph-body"></div></section>';
        document.body.appendChild(el);
        el.addEventListener('click', onClick);
        el.addEventListener('keydown', onKey);
        el.addEventListener('change', onChange);
        el.addEventListener('input', e => { if (e.target && e.target.matches && e.target.matches('[data-itext]')) grow(e.target); });   // #1439-3 칠 때 높이만 따라 늚(값은 안 건드림)
        el.addEventListener('focusin', e => { const n = e.target; if (n && n.matches && n.matches('input, select, textarea') && n.closest('.akm-ph-body')) requestAnimationFrame(() => { try { n.scrollIntoView({ block: 'nearest' }); } catch (x) { /* 그대로 */ } }); });
        el.addEventListener('pointerdown', onDown); el.addEventListener('pointermove', onMove, { passive: false }); el.addEventListener('pointerup', onUp); el.addEventListener('pointercancel', onUp);   // #1439-2 판 높이 끌기(위임 · 처음 한 번만)   // 편집판 종류 고르기 = 그 종류 묶음으로 옮겨 다시 그림(위임 · 처음 한 번만 묶음)
        P.el = el; return el;
    }
    const catOf = (d, id) => d.cats.find(c => c.id === id);
    const dotOf = (d, id) => (Math.max(0, d.cats.findIndex(c => c.id === id)) % 6) + 1;
    function draw() {
        const el = root(), body = el.querySelector('#akm-ph-body'), hact = el.querySelector('#akm-ph-hact');
        const scroll = body.scrollTop;
        if (P.edit) { drawEdit(body, hact); body.scrollTop = scroll; return; }
        hact.innerHTML = admin() && P.data ? '<button type="button" class="desk-btn sm akm-ph-edit" id="akm-ph-edit">문구 편집</button>' : '';
        if (!P.data) { body.innerHTML = P.err ? `<div class="akm-ph-empty">${esc(P.err)}<button type="button" class="desk-btn sm" id="akm-ph-retry">다시 불러오기</button></div>` : '<div class="akm-ph-empty">불러오는 중…</div>'; return; }
        const d = P.data;
        if (!d.items.length) { body.innerHTML = '<div class="akm-ph-empty">아직 문구가 없어요.' + (admin() ? ' [문구 편집]으로 넣어 주세요.' : ' 관리자에게 문구를 넣어 달라고 해 주세요.') + '</div>'; return; }
        if (P.cat && !catOf(d, P.cat)) P.cat = '';
        const used = d.cats.filter(c => d.items.some(x => x.cat === c.id));
        const chips = '<div class="akm-ph-chips" role="group" aria-label="종류">'
            + `<button type="button" class="akm-ph-chip" data-cat="" aria-pressed="${P.cat ? 'false' : 'true'}">전체</button>`
            + used.map(c => `<button type="button" class="akm-ph-chip" data-cat="${esc(c.id)}" aria-pressed="${P.cat === c.id ? 'true' : 'false'}"><i class="akm-ph-dot" data-c="${dotOf(d, c.id)}" aria-hidden="true"></i>${esc(c.name)}</button>`).join('') + '</div>';
        const groups = used.filter(c => !P.cat || c.id === P.cat).map(c => `<div class="akm-ph-group"><h3 class="akm-ph-cat"><i class="akm-ph-dot" data-c="${dotOf(d, c.id)}" aria-hidden="true"></i>${esc(c.name)}</h3>`
            + d.items.filter(x => x.cat === c.id).map(x => `<button type="button" class="akm-ph-item" data-id="${esc(x.id)}">${x.title.trim() ? `<b class="akm-ph-ttl">${esc(x.title)}</b>` : ''}<span class="akm-ph-txt">${esc(x.text)}</span></button>`).join('') + '</div>').join('');
        body.innerHTML = chips + '<div class="akm-ph-list">' + groups + '</div>';
        body.scrollTop = scroll;
    }
    function grow(t) { const b = t.closest('.akm-ph-body'), y = b ? b.scrollTop : 0; t.style.height = 'auto'; t.style.height = (t.scrollHeight + 2) + 'px'; if (b && b.scrollTop !== y) b.scrollTop = y; }   // 높이를 잠깐 auto 로 둘 때 목록이 튀지 않게 스크롤 자리 되돌림   // #1439-3 편집 글 칸 = 내용 전체 높이(테두리 2)
    // #1439-3 대화 칸·머리·답 칸 크기가 바뀌면(자판·구매이력·새 문자·창 돌림) 판 자리를 다시 잼 · 창 resize 가 안 오는 폴드 자판(시각 화면만 줄어듦)도
    function placeSoon() { if (P.placeRaf) return; P.placeRaf = requestAnimationFrame(() => { P.placeRaf = 0; if (P.el && !P.el.hidden) place(); }); }
    function watch(th) {
        if (th && P.watchEl === th) return;
        if (P.ro) { P.ro.disconnect(); P.ro = null; } P.watchEl = null;
        if (P.vvOn && window.visualViewport) { window.visualViewport.removeEventListener('resize', placeSoon); window.visualViewport.removeEventListener('scroll', placeSoon); } P.vvOn = false;
        if (!th) return;
        P.watchEl = th;
        if (typeof ResizeObserver === 'function') { P.ro = new ResizeObserver(placeSoon); P.ro.observe(th); th.querySelectorAll(':scope > .sms-th-head, .sms-reply').forEach(n => P.ro.observe(n)); }
        if (window.visualViewport) { window.visualViewport.addEventListener('resize', placeSoon); window.visualViewport.addEventListener('scroll', placeSoon); P.vvOn = true; }
    }
    function drawEdit(body, hact) {
        const E = P.edit;
        hact.innerHTML = '';
        const catOpts = sel => E.cats.map(c => `<option value="${esc(c.id)}"${c.id === sel ? ' selected' : ''}>${esc(c.name || '(이름 없음)')}</option>`).join('');
        // k = c(종류)·i(문구) · i = 배열 자리 · pos/n = 묶음 안 자리·개수(처음·끝이면 꺼짐) · id = 다시 그린 뒤 포커스 되돌릴 표식
        const ud = (k, i, pos, n, id) => `<button type="button" class="akm-ph-mv" data-mv="${k}" data-i="${i}" data-id="${esc(id)}" data-d="-1" aria-label="위로"${pos === 0 ? ' disabled' : ''}>▲</button><button type="button" class="akm-ph-mv" data-mv="${k}" data-i="${i}" data-id="${esc(id)}" data-d="1" aria-label="아래로"${pos === n - 1 ? ' disabled' : ''}>▼</button>`;
        const catRows = E.cats.map((c, i) => {
            const n = E.items.filter(x => x.cat === c.id).length, arm = P.delArm === 'c:' + c.id;
            return `<div class="akm-ph-erow"><i class="akm-ph-dot" data-c="${(i % 6) + 1}" aria-hidden="true"></i><label class="desk-sr" for="akm-ph-c-${i}">종류 이름</label>`
                + `<input class="akm-ph-in" id="akm-ph-c-${i}" data-cname="${i}" maxlength="20" value="${esc(c.name)}" placeholder="종류 이름">`
                + ud('c', i, i, E.cats.length, c.id) + `<button type="button" class="akm-ph-del${arm ? ' arm' : ''}" data-delc="${esc(c.id)}">${arm ? (n ? `문구 ${n}개도 지워져요 · 한 번 더` : '한 번 더 누르면 지움') : '지우기'}</button></div>`;
        }).join('');
        const itemRow = (x, i, pos, n) => {
            const arm = P.delArm === 'i:' + x.id;
            return `<div class="akm-ph-eitem"><div class="akm-ph-erow"><label class="desk-sr" for="akm-ph-s-${i}">종류</label><select class="akm-ph-in akm-ph-sel" id="akm-ph-s-${i}" data-icat="${i}" data-id="${esc(x.id)}">${catOpts(x.cat)}</select>`
                + ud('i', i, pos, n, x.id) + `<button type="button" class="akm-ph-del${arm ? ' arm' : ''}" data-deli="${esc(x.id)}">${arm ? '한 번 더 누르면 지움' : '지우기'}</button></div>`
                + `<label class="desk-sr" for="akm-ph-n-${i}">문구 제목(없어도 됨)</label><input class="akm-ph-in akm-ph-tin" id="akm-ph-n-${i}" data-ititle="${i}" maxlength="30" value="${esc(x.title || '')}" placeholder="짧은 제목(없어도 됨) · 예: 반품 회수">`
                + `<label class="desk-sr" for="akm-ph-t-${i}">문구</label><textarea class="akm-ph-in akm-ph-ta" id="akm-ph-t-${i}" data-itext="${i}" rows="3" maxlength="1000" placeholder="손님에게 보낼 문구 · ○○ 자리는 넣은 뒤 직원이 고쳐 써요">${esc(x.text)}</textarea></div>`;
        };
        const itemRows = E.cats.map((c, ci) => {   // 종류별로 묶어 보임(대표 문구 꼴 = 종류 안 순서)
            const list = E.items.map((x, i) => [x, i]).filter(p => p[0].cat === c.id);
            return `<div class="akm-ph-egroup"><h4 class="akm-ph-egh"><i class="akm-ph-dot" data-c="${(ci % 6) + 1}" aria-hidden="true"></i>${esc(c.name || '(이름 없음)')}<span class="akm-ph-egn">문구 ${list.length}개</span></h4>`
                + (list.length ? list.map((p, k) => itemRow(p[0], p[1], k, list.length)).join('') : '<p class="akm-ph-note">이 종류엔 문구가 없어요.</p>') + '</div>';
        }).join('');
        body.innerHTML = '<div class="akm-ph-edit-wrap">'
            + '<h3 class="akm-ph-cat">종류</h3>' + (catRows || '<p class="akm-ph-note">종류가 없어요. 먼저 종류를 추가해 주세요.</p>')
            + `<button type="button" class="desk-btn sm akm-ph-add" id="akm-ph-addc"${E.cats.length >= 20 ? ' disabled' : ''}>+ 종류 추가</button>`
            + '<h3 class="akm-ph-cat">문구</h3>' + (itemRows || '<p class="akm-ph-note">문구가 없어요.</p>')
            + `<button type="button" class="desk-btn sm akm-ph-add" id="akm-ph-addi"${!E.cats.length || E.items.length >= 200 ? ' disabled' : ''}>+ 문구 추가</button>`
            + '<p class="akm-ph-note">「○○」 자리는 답 칸에 넣은 뒤 직원이 고쳐 써요. [취소]를 누르면 저장 전 상태로 돌아가요.</p>'
            + (P.conflict ? `<div class="akm-ph-warn" role="alert"><span>다른 분이 먼저 고쳤어요 — 최신 문구를 다시 불러와 주세요.${P.reloadArm ? ' 지금 친 고침은 버려져요.' : ''}</span><button type="button" class="desk-btn sm${P.reloadArm ? ' arm' : ''}" id="akm-ph-reload">${P.reloadArm ? '한 번 더 누르면 다시 불러옴' : '다시 불러오기'}</button></div>` : '')
            + (P.closeArm ? '<div class="akm-ph-warn" role="alert" id="akm-ph-closewarn"><span>저장 안 한 고침이 사라져요 — 한 번 더 닫으면 닫혀요.</span></div>' : '')
            + `<div class="akm-ph-foot"><button type="button" class="desk-btn" id="akm-ph-cancel">취소</button><button type="button" class="desk-btn primary" id="akm-ph-save"${P.saving ? ' disabled aria-busy="true"' : ''}>${P.saving ? '저장하는 중…' : '저장'}</button></div></div>`;
        body.querySelectorAll('[data-itext]').forEach(grow);   // #1439-3 문구 글 칸 = 내용 전체(펼쳐 다 보며 고침)
    }
    function place() {
        const el = P.el; if (!el) return;
        const card = el.querySelector('.akm-ph-card');
        el.classList.toggle('is-sheet', phone()); el.classList.toggle('is-pop', !phone());
        ['left', 'top', 'bottom', 'right', 'width'].forEach(k => { card.style[k] = ''; });
        if (phone()) { watch(null); sheetApply(card); return; }   // #1439-3 폰 판 = 대화 칸 지켜보기 뗌(펼친 채 열고 접어도 끌기 중 높이가 안 튐)
        P.full = false; card.style.height = ''; card.style.maxHeight = '';
        if ((!P.from || !P.from.isConnected) && P.fromId) { const n = document.getElementById(P.fromId); if (n) { P.from = n; n.setAttribute('aria-expanded', 'true'); } }   // #1439-3 대화가 다시 그려져 단추가 바뀌어도 같은 자리
        if (!P.from || !P.from.isConnected) return;
        // #1439-2 폴드 펼침·PC = 대화 칸(.sms-thread · 답 칸이 든 오른쪽 칸) 안에 담김 · 왼쪽 선·폭 = 그 칸 · 답 칸 바로 위 · 높이 = 칸 머리 아래 ~ 답 칸 위
        const th = P.from.closest('.sms-thread'), rp = P.from.closest('.sms-reply') || P.from;
        if (th) {
            const t = th.getBoundingClientRect(), r = rp.getBoundingClientRect(), hd = th.querySelector('.sms-th-head');
            const top = Math.max(0, hd && hd.offsetParent ? hd.getBoundingClientRect().bottom : t.top);
            const left = Math.max(0, t.left), right = Math.min(innerWidth, t.right);
            card.style.left = left + 'px'; card.style.right = 'auto'; card.style.width = Math.max(0, right - left) + 'px';
            card.style.top = 'auto'; card.style.bottom = (innerHeight - r.top + 4) + 'px';
            const hh = Math.max(160, r.top - 4 - top - 4); card.style.maxHeight = hh + 'px'; card.style.height = hh + 'px';   // #1439-3 머리 아래 ~ 답 칸 위를 꽉(목록·편집 같음 · 안쪽만 스크롤)
            watch(th);
            return;
        }
        const r = P.from.getBoundingClientRect(), w = Math.min(360, innerWidth - 16), up = r.top - 8, down = innerHeight - r.bottom - 8;
        const left = Math.max(8, Math.min(r.right - w, innerWidth - w - 8));
        card.style.left = left + 'px'; card.style.right = 'auto';
        if (up >= 240 || up >= down) { card.style.top = 'auto'; card.style.bottom = (innerHeight - r.top + 6) + 'px'; card.style.maxHeight = Math.min(420, up - 6) + 'px'; }
        else { card.style.bottom = 'auto'; card.style.top = (r.bottom + 6) + 'px'; card.style.maxHeight = Math.min(420, down - 6) + 'px'; }
    }
    // ── #1439-2 폰 판 높이: 72%(기본) ↔ 화면 가득 · 손잡이·머리 줄만 끌기(목록 스크롤과 안 부딪힘) · 손잡이 톡 = 바꿈 · 72%에서 더 내리면 닫힘 ──
    const reduceMo = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    function gripLabel() { const g = P.el && P.el.querySelector('.akm-ph-grip'); if (g) { g.setAttribute('aria-label', P.full ? '판 작게(화면 72%)' : '판 크게(화면 가득)'); g.setAttribute('aria-pressed', P.full ? 'true' : 'false'); } }
    function sheetApply(card) {   // 지금 상태 그대로 높이만 맞춤(열 때·화면 돌림)
        card.classList.remove('is-anim');
        if (P.full) { card.style.maxHeight = 'none'; card.style.height = innerHeight + 'px'; } else { card.style.height = ''; card.style.maxHeight = ''; }
        gripLabel();
    }
    function setFull(full, fromH) {
        const el = P.el; if (!el || !el.classList.contains('is-sheet')) return;
        const card = el.querySelector('.akm-ph-card'); P.full = !!full; gripLabel();
        const cur = fromH != null ? fromH : card.getBoundingClientRect().height;
        card.classList.remove('is-anim'); clearTimeout(P.animT);
        card.style.height = ''; card.style.maxHeight = '';
        const target = P.full ? innerHeight : card.getBoundingClientRect().height;   // 72% = 종전 꼴(내용이 적으면 더 낮음)
        if (reduceMo()) { sheetApply(card); return; }
        card.style.maxHeight = 'none'; card.style.height = cur + 'px'; void card.offsetHeight;
        card.classList.add('is-anim'); card.style.height = target + 'px';
        P.animT = setTimeout(() => { card.classList.remove('is-anim'); if (!P.full) { card.style.height = ''; card.style.maxHeight = ''; } }, 240);
    }
    function onDown(e) {
        const el = P.el; if (!el || el.hidden || !el.classList.contains('is-sheet') || P.edit) return;
        const grip = e.target.closest('.akm-ph-grip'), head = e.target.closest('.akm-ph-head');
        if (!grip && !head) return;
        if (!grip && e.target.closest('button, input, select, textarea, a')) return;   // 머리 줄의 ×·[문구 편집]은 그대로 누름
        if (e.button != null && e.button > 0) return;
        const card = el.querySelector('.akm-ph-card');
        P.drag = { y: e.clientY, h: card.getBoundingClientRect().height, id: e.pointerId, moved: false, last: 0, full: !!P.full };
        try { (grip || head).setPointerCapture(e.pointerId); } catch (x) { /* 손 떼기는 판에서 받음 */ }
    }
    function onMove(e) {
        const D = P.drag; if (!D || e.pointerId !== D.id) return;
        const dy = e.clientY - D.y; if (!D.moved && Math.abs(dy) < 6) return;
        if (!D.moved) { D.moved = true; const card = P.el.querySelector('.akm-ph-card'); card.classList.remove('is-anim'); clearTimeout(P.animT); card.style.maxHeight = 'none'; }
        e.preventDefault();
        D.last = Math.max(60, Math.min(innerHeight, D.h - dy));
        P.el.querySelector('.akm-ph-card').style.height = D.last + 'px';
    }
    function onUp(e) {
        const D = P.drag; if (!D || e.pointerId !== D.id) return;
        P.drag = null; if (!D.moved) return;   // 톡 = click 이 맡음(손잡이만)
        P.dragAt = Date.now();
        const h72 = innerHeight * 0.72, h = D.last || D.h;
        if (e.type !== 'pointercancel' && !D.full && h < Math.min(h72, D.h) - 80) { P.full = false; close(); return; }   // 72%에서 시작한 끌기만 닫힘(가득에서 크게 내려도 먼저 72% · 대표 「내리면 72% · 더 내리면 닫힘」)
        setFull(h > (h72 + innerHeight) / 2, h);
    }

    // ── 열기·닫기 ──
    function open(opt) {
        opt = opt || {};
        const ta = opt.ta && opt.ta.nodeType === 1 ? opt.ta : null; if (!ta) return false;
        if (P.el && !P.el.hidden) { close(); return false; }   // 같은 단추를 다시 누름 = 닫기
        P.ta = ta; P.from = opt.from || null; P.edit = null; P.delArm = ''; P.cat = ''; P.conflict = P.reloadArm = P.closeArm = false; P.full = false; P.drag = null;   /* 다시 열면 72%부터 */   // 열 때마다 「전체」(대표 12/12)
        P.fromId = (P.from && P.from.id) || '';
        const el = root(); draw(); el.hidden = false; place();
        if (phone() && document.activeElement === ta) ta.blur();   // 자판이 판을 가리지 않게
        if (P.from) P.from.setAttribute('aria-expanded', 'true');
        window.addEventListener('keydown', onWinKey, true);
        window.addEventListener('resize', place);
        if (P.hist && typeof P.hist.push === 'function') { try { P.hist.push(() => close(true)); } catch (e) { /* 기록 없이도 닫힌다 */ } }
        requestAnimationFrame(() => { const f = el.querySelector('.akm-ph-chip[aria-pressed="true"], .akm-ph-item, #akm-ph-edit, .akm-ph-x'); if (f) f.focus({ preventScroll: true }); });
        load(false).then(() => { if (!el.hidden && !P.edit) draw(); }).catch(() => { if (!el.hidden && !P.edit) draw(); });
        return true;
    }
    // fromPop = 뒤로가기로 닫힘(기록은 이미 빠짐) · put = 문구를 넣고 닫음(포커스는 답 칸이 이미 가짐)
    function close(fromPop, put) {
        const el = P.el; if (!el || el.hidden) return false;
        if (!fromPop && P.edit && !P.closeArm && dirty()) { P.closeArm = true; draw(); const w = el.querySelector('#akm-ph-closewarn'); if (w) w.scrollIntoView({ block: 'nearest' }); const s = el.querySelector('#akm-ph-save'); if (s) s.focus({ preventScroll: true }); return false; }   // 저장 안 한 고침 = 한 번 더 닫아야 닫힘
        el.hidden = true; P.edit = null; P.delArm = ''; P.saving = false; P.conflict = P.reloadArm = P.closeArm = false;
        P.full = false; P.drag = null; clearTimeout(P.animT); { const c = el.querySelector('.akm-ph-card'); if (c) { c.classList.remove('is-anim'); c.style.height = ''; c.style.maxHeight = ''; } }
        window.removeEventListener('keydown', onWinKey, true);
        window.removeEventListener('resize', place); watch(null);
        const from = P.from; if (from) from.setAttribute('aria-expanded', 'false');
        if (!fromPop && P.hist && typeof P.hist.drop === 'function') { try { P.hist.drop(); } catch (e) { /* 그대로 */ } }
        if (!put && from && from.isConnected) from.focus({ preventScroll: true });
        return true;
    }
    function onWinKey(e) {
        if (!P.el || P.el.hidden) return;
        if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); close(); return; }   // 판만 닫힘(대화·창은 그대로)
        if (e.key === 'Tab') {   // 판 안에서만 돎
            const f = [...P.el.querySelectorAll('button:not([disabled]), input, select, textarea')].filter(n => n.offsetParent !== null);
            if (!f.length) return;
            const a = f[0], z = f[f.length - 1];
            if (e.shiftKey && (document.activeElement === a || !P.el.contains(document.activeElement))) { e.preventDefault(); z.focus(); }
            else if (!e.shiftKey && (document.activeElement === z || !P.el.contains(document.activeElement))) { e.preventDefault(); a.focus(); }
        }
    }
    function onKey(e) { if (e.target && e.target.matches && e.target.matches('textarea') && e.key === 'Enter') e.stopPropagation(); }   // 편집 칸 Enter 는 줄바꿈만(답 보내기로 안 샘)

    // ── 누름 ──
    function onClick(e) {
        const t = e.target;
        if (t.closest('.akm-ph-grip')) { if (Date.now() - P.dragAt > 350) setFull(!P.full); return; }   // 손잡이 톡 = 72% ↔ 화면 가득(끈 직후의 click 은 무시)
        if (t.closest('[data-ph-x]')) { close(); return; }
        const chip = t.closest('.akm-ph-chip'); if (chip) { P.cat = chip.dataset.cat || ''; draw(); const c = P.el.querySelector(`.akm-ph-chip[data-cat="${CSS && CSS.escape ? CSS.escape(P.cat) : P.cat}"]`); if (c) c.focus({ preventScroll: true }); return; }
        const it = t.closest('.akm-ph-item'); if (it && P.data) { const x = P.data.items.find(i => i.id === it.dataset.id); if (x && insert(x.text)) close(false, true); return; }
        if (t.closest('#akm-ph-retry')) { P.err = ''; draw(); load(true).then(draw).catch(draw); return; }
        if (t.closest('#akm-ph-edit')) { if (!P.data) return; P.edit = mkEdit(); P.delArm = ''; P.conflict = P.reloadArm = P.closeArm = false; draw(); return; }
        if (!P.edit) return;
        const E = P.edit; readEdit();
        if (!t.closest('#akm-ph-reload')) P.reloadArm = false;
        if (t.closest('button, select, input, textarea')) P.closeArm = false;   // 편집판을 다시 만지면 닫기 확인은 처음부터
        if (t.closest('#akm-ph-reload')) {
            if (!P.reloadArm && dirty()) { P.reloadArm = true; draw(); const b = P.el.querySelector('#akm-ph-reload'); if (b) b.focus({ preventScroll: true }); return; }
            P.reloadArm = false; load(true).then(() => { if (!P.edit) return; P.edit = mkEdit(); P.conflict = false; P.delArm = ''; draw(); toast('최신 문구를 불러왔어요'); }).catch(() => toast(P.err || '문구를 불러오지 못했어요'));
            return;
        }
        if (t.closest('#akm-ph-cancel')) { P.edit = null; P.delArm = ''; draw(); return; }
        if (t.closest('#akm-ph-addc')) { if (E.cats.length < 20) E.cats.push({ id: newId('c'), name: '' }); P.delArm = ''; draw(); focusLast('[data-cname]'); return; }
        if (t.closest('#akm-ph-addi')) { if (E.cats.length && E.items.length < 200) { const nx = { id: newId('p'), cat: (P.cat && E.cats.some(c => c.id === P.cat)) ? P.cat : E.cats[0].id, title: '', text: '' }; E.items.push(nx); E.items = grouped(E); P.delArm = ''; draw(); const n = P.el.querySelector(`[data-itext][id="akm-ph-t-${E.items.indexOf(nx)}"]`); if (n) { n.focus(); n.scrollIntoView({ block: 'nearest' }); } } return; }
        const mv = t.closest('.akm-ph-mv'); if (mv) {
            const k = mv.dataset.mv, a = k === 'c' ? E.cats : E.items, i = Number(mv.dataset.i), d = Number(mv.dataset.d), id = mv.dataset.id;
            let j = i + d; if (k === 'i') { const cat = a[i] && a[i].cat; while (j >= 0 && j < a.length && a[j].cat !== cat) j += d; }   // 문구는 같은 종류 안에서만
            if (a[i] && j >= 0 && j < a.length) { const x = a[i]; a[i] = a[j]; a[j] = x; }
            P.delArm = ''; draw();
            const q = dd => P.el.querySelector(`.akm-ph-mv[data-mv="${k}"][data-id="${CSS && CSS.escape ? CSS.escape(id) : id}"][data-d="${dd}"]`);
            const f = q(d) && !q(d).disabled ? q(d) : q(-d); if (f) f.focus({ preventScroll: true });   // 누른 단추로 포커스 되돌림(끝에 닿으면 반대쪽)
            return;
        }
        const dc = t.closest('[data-delc]'); if (dc) { const id = dc.dataset.delc; if (P.delArm !== 'c:' + id) P.delArm = 'c:' + id; else { E.cats = E.cats.filter(c => c.id !== id); E.items = E.items.filter(x => x.cat !== id); P.delArm = ''; } draw(); return; }
        const di = t.closest('[data-deli]'); if (di) { const id = di.dataset.deli; if (P.delArm !== 'i:' + id) P.delArm = 'i:' + id; else { E.items = E.items.filter(x => x.id !== id); P.delArm = ''; } draw(); return; }
        if (t.closest('#akm-ph-save')) save();
    }
    function onChange(e) {   // 문구 종류를 바꾸면 그 종류 묶음 끝으로 옮겨 다시 그림 · 포커스는 그 칸으로
        const s = e.target; if (!P.edit || !s.matches || !s.matches('[data-icat]')) return;
        readEdit(); const E = P.edit, id = s.dataset.id, x = E.items.find(i => i.id === id); if (!x) return;
        E.items = E.items.filter(i => i !== x); E.items.push(x); E.items = grouped(E); P.delArm = ''; P.closeArm = false; draw();
        const n = P.el.querySelector(`[data-icat][data-id="${CSS && CSS.escape ? CSS.escape(id) : id}"]`); if (n) { n.focus({ preventScroll: true }); n.scrollIntoView({ block: 'nearest' }); }
    }
    function focusLast(sel) { const a = P.el.querySelectorAll(sel); if (a.length) a[a.length - 1].focus(); }
    function readEdit() {   // 칸에 친 값을 판 다시 그리기 전에 모은다(치는 중에는 값을 건드리지 않음)
        const E = P.edit; if (!E || !P.el) return;
        P.el.querySelectorAll('[data-cname]').forEach(n => { const c = E.cats[Number(n.dataset.cname)]; if (c) c.name = n.value; });
        P.el.querySelectorAll('[data-icat]').forEach(n => { const x = E.items[Number(n.dataset.icat)]; if (x) x.cat = n.value; });
        P.el.querySelectorAll('[data-ititle]').forEach(n => { const x = E.items[Number(n.dataset.ititle)]; if (x) x.title = n.value; });
        P.el.querySelectorAll('[data-itext]').forEach(n => { const x = E.items[Number(n.dataset.itext)]; if (x) x.text = n.value; });
    }
    async function save() {
        const E = P.edit; if (!E || P.saving) return;
        if (E.cats.some(c => !String(c.name || '').trim())) { toast('종류 이름을 적어 주세요'); return; }
        if (E.items.some(x => !String(x.text || '').trim())) { toast('빈 문구가 있어요 — 적거나 지워 주세요'); return; }
        P.saving = true; P.closeArm = false; E.items = grouped(E); draw();
        let r; try { r = await call('PUT', { cats: E.cats.map((c, i) => ({ id: c.id, name: c.name.trim(), order: i })), items: E.items.map((x, i) => ({ id: x.id, cat: x.cat, order: i, title: String(x.title || '').trim(), text: x.text.trim() })), base: E.base }); } catch (e) { r = null; }
        P.saving = false;
        if (!P.edit) return;   // 저장 중에 판을 닫음
        if (!r || !r.ok) { toast(r ? errOf(r, '저장하지 못했어요') : '통신이 끊겼어요 — 다시 눌러 주세요', 3600); if (r && r.status === 409) { P.at = 0; P.conflict = true; P.reloadArm = false; } draw(); if (P.conflict) { const b = P.el.querySelector('#akm-ph-reload'); if (b) b.focus({ preventScroll: true }); } return; }
        P.data = norm(r.body); P.at = Date.now(); P.edit = null; P.delArm = '';
        toast('문구를 저장했어요'); draw();
    }

    window.AkmPhrases = {
        open, close,
        isOpen: () => !!(P.el && !P.el.hidden),
        setHistory: h => { P.hist = h && typeof h === 'object' ? h : null; },
        refresh: () => { P.at = 0; },
        _insert: insert,   // 검증용(실화면은 판에서 누름)
        _watching: () => !!(P.watchEl || P.ro || P.vvOn),   // 검증용(대화 칸 지켜보기가 걸려 있는지)
    };
})();
