// #658(대표 10/11 「톡톡·상품·주문 문의도 에이전트 오피스에서 문자처럼 바로 답장」) — 문자 전용 창의 톡톡 | 상품문의 | 주문문의 탭
//   이 파일은 그 세 탭의 목록·대화·입력·보내기·읽음·초안만 맡는다. 탭 줄·기록(history)·Esc·창 닫기는 ao-desk.js 가 맡고, 아래 window.AkmInbox 로 만난다.
//   모양은 문자 창과 같은 class(.sms-cols · .sms-row · .sms-msg …)를 그대로 써서 2단·폰 전체 화면·야간이 같은 CSS 로 나온다(id 는 전부 inb- 로 시작).
//   서버 계약 = docs/inbox-threads-spec.md: GET /api/inbox/counts · GET /api/inbox/threads?ch=&scope=&q= · GET /api/inbox/threads/:ch/:id(?peek=1) · POST …/send { text, seen } · …/read · …/unread · …/draft(톡톡)
//   #660(대표 10/12 「이전 대화를 기본으로 · 미답변 건을 볼 수 있게 · 확인 누르면 0이 되게」): 기본 목록 = 전체 대화(scope=all) · [미처리 n](scope=open · 탭별 기억 · #664 이름 바꿈 — 종전 「답 안 한 것만」) · 대화 머리 [확인](POST /api/inbox/done { ch, id, undo } — 답할 필요 없는 글 · 다시 누르면 되돌림)
//   타이머를 따로 두지 않는다 — ao-desk.js 의 틱이 AkmInbox.refresh() 를 부르고, 간격은 여기서 지킨다.
//   #1453(대표 12/16 「열기만 해도 안 읽음이 0 이 돼 놓친다」): 열어도 안 읽음 숫자는 그대로 — 답을 보냄·[확인]·[읽음 표시]로만 없어진다
//     대화 머리 = 미처리면 종전 [확인] · 미처리는 아닌데 안 읽음만 있으면 [읽음 표시] · 목록 [선택] → 줄 체크·[전체 선택 n]·[읽음 표시 n](POST /api/inbox/read-many · 안 읽음 숫자만 없앰 = 답이 필요한 건은 미처리에 남음) · 토스트 [되돌리기](…/read-undo)
(function () {
    'use strict';
    const CH = {
        talk: { label: '톡톡', sub: '네이버 톡톡으로 온 대화', find: '이름·글로 찾기', send: '답 보내기', sendDraft: '이대로 보내기', sendEdit: '고쳐서 보내기', btn: '보내기',   /* #1439 단추 글 = btn(짧게) · 긴 뜻은 aria-label */ sent: '톡톡으로 답을 보냈어요', ph: '손님에게 보낼 톡톡 답을 적어 주세요', empty: '주고받은 글이 없어요.' },
        qna: { label: '상품문의', sub: '스마트스토어 상품 문의(공개 게시판)', find: '상품·글로 찾기', send: '답변 등록', sendDraft: '이대로 등록', sendEdit: '고쳐서 등록', btn: '등록', sent: '답변을 등록했어요', ph: '상품문의 답변을 적어 주세요', empty: '문의 글이 없어요.' },
        inquiry: { label: '주문문의', sub: '스마트스토어 고객 문의(주문)', find: '이름·글로 찾기', send: '답변 등록', sendDraft: '이대로 등록', sendEdit: '고쳐서 등록', btn: '등록', sent: '답변을 등록했어요', ph: '주문문의 답변을 적어 주세요', empty: '문의 글이 없어요.' },
    };
    const WHO = { customer: '손님', bot: '봇', staff: '직원' };
    const DONE_TEXT = '등록됨 · 수정은 스마트스토어 센터에서 해 주세요';
    const $ = id => document.getElementById(id);
    const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const nfmt = n => (Number(n) || 0).toLocaleString('ko-KR');
    const p2 = n => String(n).padStart(2, '0');
    const kd = t => { if (!t) return null; const d = new Date(t); return isNaN(d) ? null : new Date(d.getTime() + 9 * 3600e3); };   // KST 로 옮긴 시각(읽을 때는 getUTC*)
    const dayOf = t => { const d = kd(t); return d ? d.toISOString().slice(0, 10) : ''; };
    const today = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
    const when = t => { const d = kd(t); if (!d) return ''; const hm = p2(d.getUTCHours()) + ':' + p2(d.getUTCMinutes()); return dayOf(t) === today() ? hm : (d.getUTCMonth() + 1) + '/' + d.getUTCDate() + ' ' + hm; };
    const dayLabel = t => { const d = kd(t); if (!d) return ''; return dayOf(t) === today() ? '오늘' : (d.getUTCMonth() + 1) + '월 ' + d.getUTCDate() + '일 ' + '일월화수목금토'[d.getUTCDay()] + '요일'; };
    const toast = (m, ms) => { if (typeof window.showToast === 'function') window.showToast(m, '', ms); };
    const phone = () => window.matchMedia('(max-width: 720px)').matches;
    const key = (ch, id) => ch + ':' + id;
    const safeUrl = u => { try { const x = new URL(String(u), location.href); return x.protocol === 'https:' || x.protocol === 'http:' || x.protocol === 'blob:' ? x.href : ''; } catch (e) { return ''; } };

    const I = {
        host: null, ch: '', onThread: null, scope: 'all', q: '', items: null, itemsAt: 0, err: '', sig: '', lbusy: false, lseq: 0, listAt: 0,
        open: '', openRow: null, openAt: 0, thread: null, tsig: '', tseq: 0, tbusy: false, thAt: 0, readAt: 0, actAt: Date.now(), sending: false, drafting: false, doneBusy: false, noDone: false,
        filled: '', fillText: '', newDraft: '', lockUntil: 0, texts: new Map(), pick: false, mode: 'read', preAll: false, sel: new Map(), readBusy: false,   /* #1453 pick = 여럿 고르는 중 · sel = 고른 대화 id → 고른 순간 화면이 본 값(읽음 = read_upto · 미처리 지우기 = last_at) · #1455 mode = 'read'(안 읽음 → 읽음) | 'clear'(미처리 지우기) · preAll = 들어올 때 안 읽은 대화를 모두 체크(한 번만) */
        counts: null, cbs: new Set(), cAt: 0, cbusy: false, avail: null, vvSig: '', vvRaf: 0, qTimer: 0,
    };
    const away = () => document.hidden || (typeof document.hasFocus === 'function' && !document.hasFocus()) || Date.now() - I.actAt > 120000;
    const mounted = () => !!(I.host && I.host.isConnected && I.ch);
    // [미처리] 를 켜 둔 탭은 다음에 열 때도 켠 채로(이 기기에만 · 못 쓰는 브라우저면 늘 전체)
    const scopeGet = ch => { try { return localStorage.getItem('akm_inb_only_open_' + ch) === '1' ? 'open' : 'all'; } catch (e) { return 'all'; } };
    const scopePut = (ch, v) => { try { if (v === 'open') localStorage.setItem('akm_inb_only_open_' + ch, '1'); else localStorage.removeItem('akm_inb_only_open_' + ch); } catch (e) { /* 기억 못 해도 그대로 쓴다 */ } };
    const isConf = t => !!(t && t.done) && t.state !== 'done' && t.state !== 'staff';   // [확인]을 누른 대화(답은 없지만 볼 일이 끝남)
    const needsOf = t => !!t && !isConf(t) && (t.needs_reply != null ? !!t.needs_reply : !!t.why);   // 미처리 대화(아직 답도 [확인]도 안 한 것) — counts.open 이 세는 것

    // ── 서버 ─────────────────────────────────────────────
    // api() 는 오류 응답의 본문을 넘겨주지 않아(409 의 새 초안) 직접 부른다. 돌려주는 값 = { status, ok, body }
    async function call(url, method, body) {
        const r = await fetch(url, { method: method || 'GET', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (localStorage.getItem('jwt_token') || '') }, body: body ? JSON.stringify(body) : undefined });
        const j = await r.json().catch(() => ({}));
        if (r.status === 401 && typeof window.akmSessionExpired === 'function') window.akmSessionExpired();
        return { status: r.status, ok: r.ok, body: j || {} };
    }
    const errText = (res, fb) => { const b = res && res.body; return (b && (b.error_text || b.message || (typeof b.error === 'string' && /[가-힣]/.test(b.error) ? b.error : ''))) || fb || '다시 시도해 주세요'; };

    // 숫자 — 서버가 { talk: { unread, needs }, … } 로 주든 숫자만 주든 같은 꼴로 맞춘다
    function normCounts(c) {
        if (!c || typeof c !== 'object') return null;
        const one = v => (v && typeof v === 'object') ? { unread: Number(v.unread != null ? v.unread : v.unread_threads) || 0, needs: Number(v.needs != null ? v.needs : v.needs_staff != null ? v.needs_staff : v.open) || 0 } : { unread: Number(v) || 0, needs: 0 };
        return { talk: one(c.talk), qna: one(c.qna), inquiry: one(c.inquiry) };
    }
    function setCounts(c, avail) {
        const n = normCounts(c), was = JSON.stringify([I.counts, I.avail]);
        if (n) I.counts = n;
        if (avail != null) I.avail = avail;
        if (JSON.stringify([I.counts, I.avail]) !== was) { headSync(); I.cbs.forEach(cb => { try { cb(I.counts); } catch (e) { /* 듣는 쪽 오류는 넘긴다 */ } }); }
    }
    async function loadCounts() {
        if (I.cbusy) return; I.cbusy = true; I.cAt = Date.now();
        try {
            const r = await call('/api/inbox/counts');
            if (r.status === 404 || r.status === 503) setCounts(null, false);
            else if (r.ok) setCounts(r.body.counts, true);
        } catch (e) { /* 통신 끊김 — 다음 틱에 다시 */ }
        finally { I.cbusy = false; }
    }

    // ── 목록 ─────────────────────────────────────────────
    function skeleton() {
        const c = CH[I.ch];
        I.host.innerHTML = `<div class="sms-cols inb-cols" data-ch="${I.ch}"><div class="sms-left">`
            + `<div class="sms-bar"><label class="desk-sr" for="inb-q">${c.label} 찾기</label><input type="search" class="ship-q sms-q" id="inb-q" maxlength="40" autocomplete="off" placeholder="${esc(c.find)}">`
            + `<button type="button" class="desk-btn sm sms-done-btn sms-staff-btn" id="inb-open" aria-pressed="false" title="아직 답하거나 확인하지 않은 대화만 봐요. 다시 누르면 전체 대화">미처리 <b id="inb-open-n"></b></button>`
            + `<button type="button" class="desk-btn sm sms-done-btn sms-pick-btn" id="inb-pick" aria-pressed="false" title="안 읽은 대화를 한 번에 읽음으로 표시해요. 미처리 지우기도 여기서 해요">읽음 처리</button>`
            + `<span class="sms-count" id="inb-count" role="status"></span></div>`
            + `<div class="sms-pickbar" id="inb-pickbar" role="group" aria-label="여럿 골라 읽음 표시 · 미처리 지우기" hidden><button type="button" class="desk-btn sm" id="inb-pick-all">전체 선택</button><button type="button" class="desk-btn sm primary" id="inb-pick-read" disabled>읽음 표시</button><button type="button" class="desk-btn sm sms-pick-mode" id="inb-pick-mode">미처리 지우기</button><span class="sms-pick-note" id="inb-pick-note" role="status"></span><button type="button" class="desk-btn sm sms-pick-x" id="inb-pick-x" aria-label="고르기 끝내기">취소</button></div>`
            + `<ul class="sms-list" id="inb-list" aria-label="${c.label} 목록"></ul>`
            + `</div><div class="sms-pane" id="inb-pane"><div class="sms-pane-empty">왼쪽 목록에서 대화를 골라 주세요.</div></div></div>`
            + `<div class="sms-view" id="inb-view" role="dialog" aria-modal="true" aria-label="사진 크게 보기" hidden><button type="button" class="desk-btn sm sms-view-x" id="inb-view-x">닫기</button><img id="inb-view-img" alt="손님이 보낸 사진" referrerpolicy="no-referrer"></div>`;
    }
    const BIZ_PILL = ' <span class="pill pill-ch pill-ch-biz inb-biz">직영몰</span>';   // #1201 사업자몰 직영몰 톡톡 손님(문의 표 #1198 알약과 같은 색)
    function rowHtml(x) {
        const k = key(x.ch || I.ch, x.id), open = I.open === k, out = x.last_dir === 'out';
        const un = Number(x.unread) || 0;   // #1453 열어 둔 대화도 안 읽음 숫자 그대로(종전 = 연 줄은 0)
        const done = x.state === 'done' || x.state === 'staff', ai = x.state === 'ai', conf = isConf(x);
        const needs = needsOf(x);
        const pk = I.pick, can = pk && (I.mode === 'clear' ? needs : un > 0), on = can && I.sel.has(String(x.id));   // #1455 미처리 지우기 = 미처리 줄만 고름
        const why = conf ? '' : (x.why || (needs ? '답 필요' : ''));
        return `<li class="sms-item${open ? ' open' : ''}${un > 0 ? ' unread' : ''}${needs ? ' needs' : ''}${on ? ' picked' : ''}${pk && !can ? ' nopick' : ''}" data-id="${esc(x.id)}" data-un="${un}">`
            + (pk ? `<button type="button" class="sms-row" role="checkbox" aria-checked="${String(on)}"${can ? '' : ' aria-disabled="true"'}><i class="sms-ck" aria-hidden="true"></i>` : `<button type="button" class="sms-row" aria-expanded="${String(open)}" aria-controls="inb-thread">`)
            + `<span class="sms-tail inb-title">${needs ? '<i class="inb-need" aria-hidden="true"></i>' : ''}${esc(x.title || '(이름 없음)')}${x.store === 'biz' ? BIZ_PILL : ''}</span>`
            + (un > 0 ? `<i class="sms-n sms-un" aria-label="안 읽은 글 ${un}개">${un > 99 ? '99+' : un}</i>` : conf ? '<span class="desk-badge inb-conf" data-k="mute">확인함</span>' : done ? '<span class="desk-badge" data-k="done">답함</span>' : ai ? '<span class="desk-badge" data-k="mute">봇 답</span>' : '')
            + `<time class="sms-time">${esc(when(x.last_at))}</time>`
            + (x.sub ? `<span class="sms-hint">${esc(x.sub)}</span>` : '')
            + `<span class="sms-last">${out ? '<b class="sms-me">나:</b> ' : ''}${esc(x.last_text || '(글 없음)')}</span>`
            + ((why || (x.has_draft && !done && !conf)) ? `<span class="sms-tags">${why ? `<i class="sms-why">${esc(why)}</i>` : ''}${x.has_draft && !done && !conf ? '<i class="sms-tag">초안</i>' : ''}</span>` : '')
            + '</button></li>';
    }
    function renderList() {
        const ul = $('inb-list'); if (!ul) return;
        const items = (I.items || []).slice();
        if (I.open) {   // 열어 둔 대화는 답·[확인]으로 「미처리」 목록에서 빠져도 접기 전까지 제자리에 둔다
            const at = items.findIndex(x => key(x.ch || I.ch, x.id) === I.open);
            if (at >= 0) { I.openRow = items[at]; I.openAt = at; }
            else if (I.openRow) items.splice(Math.min(I.openAt, items.length), 0, I.openRow);
        }
        const cnt = $('inb-count'); if (cnt) cnt.textContent = I.err || I.items == null ? '' : (I.scope === 'open' ? '미처리 · ' : '') + (items.length >= 200 ? '최근 ' + nfmt(items.length) + '건까지 보여요. 이름이나 글로 찾아보세요.' : nfmt(items.length) + '건');
        pickSync();
        const sig = JSON.stringify([items, I.scope, I.q, I.open, I.err, I.items == null, I.pick, I.mode]);   // #1455 체크(sel)는 그림 열쇠에 넣지 않는다 — 체크는 pickPaint 가 그 줄의 표시만 바꿈(누를 때마다 200줄을 다시 그리지 않게)
        if (sig === I.sig && ul.firstChild) { pickPaint(); return; }
        I.sig = sig;
        let html = items.map(rowHtml).join('');
        if (!html) html = I.err ? `<li class="desk-empty ship-empty">${esc(I.err)}</li>`
            : I.items == null ? '<li class="desk-empty ship-empty">불러오는 중</li>'
            : I.q ? `<li class="desk-empty ship-empty">${esc(`「${I.q}」로 찾은 글이 없어요.`)}</li>`
            : I.scope === 'open' ? '<li class="desk-empty ship-empty sms-none"><span>미처리 대화가 없어요.</span><button type="button" class="desk-btn sm" id="inb-empty-go">전체 대화 보기</button></li>'
            : '<li class="desk-empty ship-empty">아직 들어온 글이 없어요.</li>';
        const top = ul.scrollTop; ul.innerHTML = html; ul.scrollTop = top;
        headSync();
    }
    // [미처리 n] 단추 — 숫자는 탭 숫자와 같은 counts(open)에서 · 열기만 해서는 안 줄고 답·[확인]으로 준다
    function headSync() {
        const ob = $('inb-open'); if (!ob) return;
        const n = (I.counts && I.counts[I.ch] && I.counts[I.ch].needs) || 0;
        ob.setAttribute('aria-pressed', String(I.scope === 'open')); $('inb-open-n').textContent = n > 0 ? nfmt(n) : '';
    }
    async function loadList(quiet) {
        if (!mounted()) return;
        const ch = I.ch, seq = ++I.lseq; I.lbusy = true; I.listAt = Date.now();
        let r, err = '';
        try { r = await call('/api/inbox/threads?ch=' + ch + '&scope=' + I.scope + (I.q ? '&q=' + encodeURIComponent(I.q) : '')); }
        catch (e) { err = '통신이 끊겼어요. 잠시 뒤 다시 불러올게요.'; }
        if (seq !== I.lseq || ch !== I.ch || !mounted()) return;
        I.lbusy = false;
        if (!err && !(r.ok && Array.isArray(r.body.threads))) err = r.status === 404 || r.status === 503 ? '이 서버에서는 아직 쓸 수 없어요.' : '목록을 불러오지 못했어요: ' + errText(r);
        if (err) { if (!quiet || I.items == null) { I.err = err; I.items = I.items || []; renderList(); } return; }
        I.err = ''; I.items = r.body.threads; I.itemsAt = Date.now();
        if (r.body.counts) { setCounts(r.body.counts, true); I.cAt = Date.now(); } else { setCounts(null, true); loadCounts(); }   // #1433 서버가 숫자 셈을 기다리지 않고 null 로 줄 수 있음 → 옛 숫자는 그대로 두고 /counts 로 바로 채움
        renderList();
    }
    function setScope(v) {
        v = v === 'open' ? 'open' : 'all';
        if (v === I.scope) return;
        I.scope = v; scopePut(I.ch, v); I.items = null; I.sig = ''; pickOff(); renderList(); loadList();
    }

    // ── 대화 ─────────────────────────────────────────────
    const curDraft = () => { const d = I.thread && I.thread.draft; return d == null ? '' : String(typeof d === 'object' ? (d.text || '') : d); };
    const isDone = d => { const t = d && d.thread; return !!t && I.ch !== 'talk' && (t.state === 'done' || (t.state === 'ai' && d.can_send === false)); };   // 문의 = 사람이 답함(done) 또는 봇이 등록함(ai) — 둘 다 「이미 답변」
    function threadOpen(id, silent, stay) {
        const k = key(I.ch, id);
        if (I.open === k) { if (phone() && !stay) threadClose(true); return; }   // stay = 알림·링크(openById)로 온 것 — 이미 펴 둔 대화를 접지 않는다   // PC 2단에서는 같은 줄을 또 눌러도 그대로 둔다
        const moved = !!I.open;
        threadClose(false, true);
        const x = (I.items || []).find(i => String(i.id) === String(id)) || (I.openRow && String(I.openRow.id) === String(id) ? I.openRow : null) || { id, ch: I.ch };
        const c = CH[I.ch];
        I.open = k; I.thread = null; I.tsig = ''; I.filled = ''; I.fillText = ''; I.newDraft = ''; I.lockUntil = 0; I.readAt = Date.now(); I.actAt = Date.now();
        I.openAt = Math.max(0, (I.items || []).findIndex(i => String(i.id) === String(id))); I.openRow = x;
        const th = document.createElement('div');
        th.className = 'sms-thread inb-thread'; th.id = 'inb-thread'; th.dataset.id = String(id); th.dataset.ch = I.ch; th.setAttribute('role', 'region'); th.setAttribute('aria-label', c.label + ' 대화');
        th.innerHTML = `<div class="sms-th-head"><button type="button" class="sms-th-back" id="inb-back" aria-label="목록으로 돌아가기">목록</button><i class="inb-dot" data-ch="${I.ch}" aria-hidden="true"></i><b class="inb-th-title" id="inb-th-title">${esc(x.title || c.label)}</b><span id="inb-th-badge"></span>`
            + `<span class="inb-acts"><button type="button" class="desk-btn sm inb-done" id="inb-done" aria-pressed="false" hidden>확인</button></span><button type="button" class="sms-th-x" id="inb-x" aria-label="이 대화 접기" title="접기 (Esc)">×</button></div>`
            + `<div class="sms-order inb-meta" id="inb-meta" hidden></div>`
            + `<div class="sms-msgs" id="inb-msgs" tabindex="0" aria-label="주고받은 글"><div class="desk-empty ship-empty">불러오는 중</div></div>`
            + `<form class="sms-reply" id="inb-reply" autocomplete="off"></form>`;
        document.querySelectorAll('#inb-list .sms-item.open').forEach(o => { o.classList.remove('open'); o.querySelector('.sms-row').setAttribute('aria-expanded', 'false'); });
        const li = document.querySelector('#inb-list .sms-item[data-id="' + (window.CSS && CSS.escape ? CSS.escape(String(id)) : String(id)) + '"]');
        if (li) { li.classList.add('open'); li.querySelector('.sms-row').setAttribute('aria-expanded', 'true'); }   // #1453 안 읽음 표시는 그대로 둔다
        $('inb-pane').replaceChildren(th);
        I.host.classList.add('inb-open');
        if (!moved && !silent && I.onThread) { try { I.onThread(true); } catch (e) { /* 기록 없이도 접기·Esc 로 닫힌다 */ } }
        vv(); I.sig = '';
        loadThread();
    }
    function threadClose(focusRow, keep) {
        const k = I.open; if (!k) return false;
        const id = k.slice(k.indexOf(':') + 1);
        const ta = $('inb-text');
        if (ta) { const v = ta.value; if (v.trim() && v.trim() !== curDraft().trim()) I.texts.set(k, v); else I.texts.delete(k); }
        I.open = ''; I.thread = null; I.tseq++; I.tbusy = false; I.openRow = null;
        if (I.scope === 'open' && !I.q && I.items) I.items = I.items.filter(i => String(i.id) !== id || needsOf(i));   // 「미처리」에서는 답했거나 [확인]한 대화가 접을 때 빠진다(전체 대화·찾기 중에는 그대로)
        const pane = $('inb-pane'); if (pane) pane.innerHTML = '<div class="sms-pane-empty">왼쪽 목록에서 대화를 골라 주세요.</div>';
        if (I.host) I.host.classList.remove('inb-open');
        if (!keep && I.onThread) { try { I.onThread(false); } catch (e) { /* 그대로 둔다 */ } }
        vv(); I.sig = ''; renderList();
        if (focusRow) { const r = document.querySelector('#inb-list .sms-item[data-id="' + (window.CSS && CSS.escape ? CSS.escape(id) : id) + '"] .sms-row') || document.querySelector('#inb-list .sms-row') || $('inb-empty-go') || $('inb-q'); if (r) r.focus({ preventScroll: true }); }
        return true;
    }
    // 입력 칸 — 보낼 수 있으면 글 칸 + 단추 · 못 보내면 그 사유(등록된 문의 · 카카오·자사몰 대화)
    function replyRender(d) {
        const f = $('inb-reply'); if (!f) return;
        const c = CH[I.ch], can = d.can_send !== false, done = isDone(d);
        const pub = d.limits && d.limits.public != null ? !!d.limits.public : I.ch === 'qna', mkd = I.ch === 'talk' ? d.can_draft !== false : d.can_draft === true;   // #1130 상품·주문문의 = 서버가 can_draft 줄 때만
        const mode = !can ? (done ? 'done' : 'lock') : 'write' + (mkd ? '+d' : '');
        if (f.dataset.mode === mode) { if (!can) { const p = f.querySelector('.inb-lock span'); const t = lockText(d, done); if (p && p.textContent !== t) p.textContent = t; } return; }
        f.dataset.mode = mode;
        if (!can) { f.innerHTML = `<div class="inb-lock" data-k="${mode}" role="status"><i aria-hidden="true"></i><span>${esc(lockText(d, done))}</span></div>`; return; }
        const max = Math.max(100, Math.min(5000, Number(d.limits && (d.limits.max_chars || d.limits.max)) || (I.ch === 'talk' ? 1000 : 1000)));
        const keep = ($('inb-text') || {}).value || '';
        f.innerHTML = (pub ? `<p class="inb-public" id="inb-public"><i aria-hidden="true"></i>${esc((d.limits && d.limits.pii_note) || '공개 게시판에 올라가요. 누구나 보니 이름·번호·주소는 적지 마세요.')}</p>` : '')
            + '<div class="sms-warn" id="inb-warn" role="status" hidden></div>'
            + '<div class="sms-draft" id="inb-draft" hidden></div>'
            + `<label class="desk-sr" for="inb-text">${esc(c.ph)}</label>`
            + `<textarea class="sms-text" id="inb-text" rows="3" maxlength="${max}" placeholder="${esc(c.ph)}"${pub ? ' aria-describedby="inb-public"' : ''}></textarea>`
            + '<p class="sms-invnote" id="inb-invnote" role="status" hidden></p>'
            + `<div class="sms-reply-row"><button type="button" class="desk-btn sms-clear" id="inb-clear" title="답 칸 글을 비워요(초안 그대로면 초안도 지워요)" disabled>지우기</button><span class="sms-len" id="inb-len"></span><button type="button" class="desk-btn sms-phrase" id="inb-phrase" aria-haspopup="dialog" aria-expanded="false" aria-label="자주 쓰는 문구(CS문구함)" title="자주 쓰는 문구를 골라 답 칸에 넣어요">CS문구함</button>${mkd ? '<button type="button" class="desk-btn sms-mkdraft" id="inb-mkdraft" aria-label="초안 만들기">초안</button>' : ''}<button type="submit" class="desk-btn primary" id="inb-send" aria-label="${esc(c.send)}" disabled>${esc(c.btn)}</button></div>`;
        const ta = $('inb-text'); if (keep) ta.value = keep; else if (I.texts.has(I.open)) ta.value = I.texts.get(I.open);
    }
    const lockText = (d, done) => String(d.cannot_why || (done ? DONE_TEXT : '이 대화는 여기서 답을 보낼 수 없어요.'));
    function sync() {
        const ta = $('inb-text'); if (!ta) return;
        const c = CH[I.ch], v = ta.value, has = !!v.trim(), dt = curDraft(), dr = !!dt, same = dr && v.trim() === dt.trim();
        const btn = $('inb-send');
        btn.disabled = !has || I.sending || I.drafting || !I.thread || Date.now() < I.lockUntil;
        { const lab = same ? c.sendDraft : dr && has ? c.sendEdit : c.send; if (btn.textContent !== c.btn) btn.textContent = c.btn; btn.setAttribute('aria-label', lab); btn.title = lab; }   // #1439 단추 글은 늘 「보내기」·「등록」(상태는 초안 띠가 알려 줌) · 긴 뜻은 읽기 프로그램·title
        const mk = $('inb-mkdraft'); if (mk) { mk.disabled = I.sending || I.drafting || !I.thread; mk.textContent = I.drafting ? '만드는 중…' : dr ? '초안 다시' : '초안'; mk.setAttribute('aria-label', I.drafting ? '초안 만드는 중' : dr ? '초안 다시 만들기' : '초안 만들기'); if (I.drafting) mk.setAttribute('aria-busy', 'true'); else mk.removeAttribute('aria-busy'); }
        { const ph = $('inb-phrase'); if (ph) ph.disabled = !!I.sending; }   // #1439 보내는 중에만 꺼짐
        { const cl = $('inb-clear'); if (cl) cl.disabled = !has; }   // #1109 [지우기] = 글이 있을 때만(칸만 비움 · 서버 초안 그대로)
        const band = $('inb-draft'), fresh = dr && I.newDraft && I.newDraft === dt && !same, k = fresh ? 'new' : 'std';
        band.hidden = !dr;
        if (band.dataset.k !== k) { band.dataset.k = k; band.innerHTML = fresh ? '<span>초안이 새로 만들어졌어요.</span><button type="button" class="desk-btn sm" id="inb-draft-new">새 초안으로 바꾸기</button>' : '봇이 만든 초안이에요. 그대로 보내거나 고쳐서 보낼 수 있어요.'; }
        { const n = $('inb-invnote'), x = I.invNote, on = !!(x && x.k === I.open && dr && x.draft.trim() === dt.trim()); if (n) { n.hidden = !on; if (n.textContent !== (on ? x.note : '')) n.textContent = on ? x.note : ''; } }   // #1151 [초안 만들기] 송장 찾은 안내(invoice_note) = 그 초안이 칸에 남아 있는 동안만 · 지우거나 보내면(초안 없어짐) 사라짐
        { const w = $('inb-warn'), pe = I.thread && I.thread.post_error; if (w) { w.hidden = !pe; w.textContent = pe ? '자동 등록이 실패했던 문의예요: ' + pe : ''; } }
        $('inb-len').textContent = has ? nfmt(v.length) + '자' : (window.matchMedia('(pointer: fine)').matches ? 'Ctrl+Enter 로 보내기' : '');
    }
    // 초안을 글 칸에 — 칸이 비었거나 우리가 채워 준 옛 초안 그대로면 채운다 · 사람이 적던 글은 안 덮는다([새 초안으로 바꾸기] 안내)
    function fillDraft() {
        const ta = $('inb-text'); if (!ta) return;
        const dt = curDraft(), fk = I.open + '|' + dt, cur = ta.value.trim();
        if (!dt) { I.filled = fk; I.newDraft = ''; return; }
        if (I.filled === fk) return;
        if (!cur || (I.fillText && cur === I.fillText.trim())) {
            const swapped = !!cur && cur !== dt.trim();
            ta.value = dt; I.fillText = dt; I.filled = fk; I.newDraft = '';
            if (swapped) { I.lockUntil = Date.now() + 800; ta.classList.add('sms-text-new'); setTimeout(() => { if (ta.isConnected) ta.classList.remove('sms-text-new'); }, 1600); setTimeout(sync, 820); }   // 누르는 순간 바뀌어 못 본 글이 나가지 않게 0.8초 잠금
        } else I.newDraft = dt;
    }
    async function loadThread(quiet) {
        const k = I.open; if (!k) return;
        const ch = I.ch, id = k.slice(k.indexOf(':') + 1), seq = ++I.tseq; I.tbusy = true; I.thAt = Date.now();
        const peek = !!quiet && away();   // 뒤에서 다시 받을 때 자리를 비운 것 같으면 읽음으로 바꾸지 않는다
        let r, err = '';
        try { r = await call('/api/inbox/threads/' + ch + '/' + encodeURIComponent(id) + (peek ? '?peek=1' : '')); } catch (e) { err = '통신이 끊겼어요'; }
        if (seq !== I.tseq || I.open !== k) return;
        I.tbusy = false;
        if (!err && !(r.ok && r.body.thread && Array.isArray(r.body.messages))) err = errText(r, '불러오지 못했어요');
        const box = $('inb-msgs'); if (!box) return;
        if (err) { if (!quiet || !I.thread) box.innerHTML = `<div class="desk-empty ship-empty">대화를 불러오지 못했어요: ${esc(err)}</div>`; return; }
        const d = r.body, first = !I.thread;
        I.thread = d;
        if (!peek) I.readAt = Date.now();
        { const it = (I.items || []).find(i => String(i.id) === id); if (it) Object.assign(it, d.thread); else I.openRow = Object.assign({}, I.openRow, d.thread); }   // #1453 서버가 준 안 읽음 수 그대로
        if (first) { I.cAt = 0; }   // 읽음이 됐으니 탭 숫자를 다음 틱에 새로
        const sig = JSON.stringify([d.thread, d.messages, d.draft, d.can_send, d.cannot_why, d.can_draft, d.post_error]);
        if (sig === I.tsig) return;
        const bottom = box.scrollHeight - box.scrollTop - box.clientHeight < 40, firstPaint = !I.tsig;
        I.tsig = sig;
        const t = d.thread;
        if (t.store === 'biz') $('inb-th-title').innerHTML = esc(t.title || CH[ch].label) + BIZ_PILL;   // #1201 직영몰 손님(서버가 store 'biz' 일 때만 줌)
        else $('inb-th-title').textContent = t.title || CH[ch].label;
        $('inb-th-badge').innerHTML = needsOf(t) ? `<i class="sms-why${t.why ? '' : ' inb-gen'}">${esc(t.why || '답 필요')}</i>` : isDone(d) ? '<span class="desk-badge" data-k="done">답함</span>' : '';
        doneSync();
        { const m = $('inb-meta'), rows = [t.sub, t.product, t.order_text].filter(Boolean); m.hidden = !rows.length; m.innerHTML = rows.map(x => `<span>${esc(x)}</span>`).join(''); }
        let day = '';
        box.innerHTML = d.messages.length ? d.messages.map(m => {
            const out = m.direction === 'out', dk = dayOf(m.at);
            const sep = dk && dk !== day ? `<div class="sms-day"><span>${esc(dayLabel(m.at))}</span></div>` : ''; day = dk || day;
            const u = m.image_url ? safeUrl(m.image_url) : '';
            const img = u ? `<div class="sms-pics"><button type="button" class="sms-thumb" data-view="${esc(u)}" aria-label="사진 크게 보기"><img src="${esc(u)}" alt="${out ? '보낸' : '손님이 보낸'} 사진" loading="lazy" referrerpolicy="no-referrer"></button></div>` : '';
            const meta = [out ? (WHO[m.sender] || '우리') + (m.sender === 'staff' && m.by ? ' ' + m.by : '') : '', out && m.via === 'center' ? '센터에서 답함' : '', when(m.at)].filter(Boolean).map(esc).join(' · ');
            return sep + `<div class="sms-msg ${out ? 'out' : 'in'}" data-who="${esc(m.sender || '')}">${img}${m.body ? `<div class="sms-bub">${esc(m.body)}</div>` : ''}<small>${meta}${!out && m.note ? ` <i class="sms-why inb-note">${esc(m.note)}</i>` : ''}</small></div>`;
        }).join('') + (d.limits && d.limits.time_note ? `<p class="inb-timenote">${esc(d.limits.time_note)}</p>` : '') : `<div class="desk-empty ship-empty">${esc(CH[ch].empty)}</div>`;
        if (firstPaint || bottom) box.scrollTop = box.scrollHeight;
        replyRender(d); fillDraft(); sync();
        I.sig = ''; renderList();
    }
    async function send() {
        const k = I.open; if (!k || I.sending || I.drafting || !I.thread || Date.now() < I.lockUntil) return;
        const ta = $('inb-text'); if (!ta) return;
        const text = ta.value.trim(); if (!text) return;
        const ch = I.ch, id = k.slice(k.indexOf(':') + 1), c = CH[ch];
        I.sending = true; sync();
        const btn = $('inb-send'); btn.setAttribute('aria-busy', 'true');
        let ok = false, changed = false, msg = '', code = '';
        try {
            const r = await call('/api/inbox/threads/' + ch + '/' + encodeURIComponent(id) + '/send', 'POST', { text, seen: curDraft() });   // seen = 화면이 본 초안(서버 초안과 다르면 409 — 못 본 글이 나가지 않게)
            code = String(r.body.code || '');
            if (r.status === 409 && (code === 'draft_changed' || r.body.error === 'draft_changed')) {
                const nd = String(r.body.draft != null ? (typeof r.body.draft === 'object' ? r.body.draft.text || '' : r.body.draft) : (r.body.draft_text || ''));
                if (I.open === k && I.thread) { I.thread.draft = nd || null; I.tsig = ''; if (ta.isConnected) fillDraft(); }   // 손 안 댄 옛 초안이면 새 초안으로 · 적던 글이면 그대로 두고 [새 초안으로 바꾸기] 띠만 · 빈 초안이면 칸을 비우지 않음
                changed = true;
            } else if (!r.ok || r.body.ok === false) msg = errText(r);
            else ok = true;
        } catch (e) { msg = '통신이 끊겼어요. 다시 눌러 주세요'; }
        finally { I.sending = false; if (btn.isConnected) btn.removeAttribute('aria-busy'); }
        if (changed) { toast(I.newDraft ? '초안이 바뀌었어요. 적던 글은 그대로 뒀어요. 확인하고 다시 눌러 주세요' : '초안이 바뀌었어요. 확인하고 다시 눌러 주세요', 5000); sync(); if (I.open === k) loadThread(true); return; }
        if (!ok) {   // already = 이미 답한 문의 · timeout_unknown = 나가는 중일 수 있음 → 대화를 새로 받아 실제 상태를 보여 준다(글은 칸에 그대로)
            toast((ch === 'talk' ? '답을 보내지 못했어요: ' : '답변을 등록하지 못했어요: ') + msg, code === 'timeout_unknown' ? 8000 : 5000); sync();
            if ((code === 'already' || code === 'busy' || code === 'timeout_unknown' || code === 'duplicate') && I.open === k) { I.tsig = ''; loadThread(true); loadList(true); }
            return; }
        if (I.open === k && ta.isConnected) ta.value = '';
        I.texts.delete(k); I.fillText = ''; toast(c.sent);
        if (ch === 'talk' && I.open === k && I.thread && window.AkmPoint) {   // #1108-③ 보낸 글에 포인트 금액이 있으면 지급 지시 띠(1회용)
            const th = I.thread, msgs = th.messages || [], lastIn = [...msgs].reverse().find(m => m.direction === 'in'), line = lastIn ? String(lastIn.id).replace(/^i/, '') : '';
            const sub = (th.thread && th.thread.sub) || '', pick = window.AkmPoint.pickLine(msgs);
            window.AkmPoint.show({ form: $('inb-reply'), ch: 'talk', key: id, sent: text, reason: window.AkmPoint.reasonOf(sub),
                build: (amt, why) => `[VM] 포인트 보상 지급 · 톡톡 #${line} · ${pick.at} 무렵 대화 · 톡톡 첫마디: ${pick.text} · 품목 ${sub || '-'} · 사유 ${why} · ${amt}원` });
        }
        sync();
        if (I.open !== k) return;
        I.tsig = ''; await loadThread(true);
        I.cAt = 0; loadList(true);
    }
    // #1109-b(대표 11/11 「지우면 없어져야 해」) 톡톡 [지우기] = 칸 글이 지금 서버 초안 그대로면 서버 초안도 지움(문자 smsClearManual 과 같은 뜻) · 사람이 친 글·고친 글은 칸만
    function clearServerDraft(v) {
        const k = I.open, dt = curDraft().trim(), ch = I.ch; if (!k || !CH[ch] || !dt || String(v || '').trim() !== dt) return;   // #1130 상품·주문문의도(서버 ai_draft)
        const id = k.slice(k.indexOf(':') + 1), seen = curDraft();
        call('/api/inbox/threads/' + ch + '/' + encodeURIComponent(id) + '/draft-clear', 'POST', { seen }).then(r => {
            if (!(r.ok && r.body && r.body.cleared) || I.open !== k || !I.thread) return;
            I.thread.draft = null; I.tsig = ''; I.filled = k + '|'; I.newDraft = ''; sync(); I.cAt = 0; loadList(true);
        }).catch(() => { });
    }
    async function makeDraft() {
        const k = I.open, ch = I.ch; if (!k || !(ch === 'talk' || (I.thread && I.thread.can_draft === true)) || I.sending || I.drafting || !I.thread) return;   // #1130 상품·주문문의 = 누를 때만 초안
        const id = k.slice(k.indexOf(':') + 1);
        I.drafting = true; sync();
        let msg = '', nd = '', note = '';
        try {
            const r = await call('/api/inbox/threads/' + ch + '/' + encodeURIComponent(id) + '/draft', 'POST', {});
            if (!r.ok || r.body.ok === false) msg = errText(r);
            else { nd = String(r.body.draft != null ? (typeof r.body.draft === 'object' ? r.body.draft.text || '' : r.body.draft) : (r.body.draft_text || r.body.text || '')); note = typeof r.body.invoice_note === 'string' ? r.body.invoice_note.trim() : ''; }
        } catch (e) { msg = '통신이 끊겼어요'; }
        finally { I.drafting = false; }
        if (I.open !== k) { sync(); return; }   // #1184 A12 만드는 중 다른 대화로 옮겼어도 단추 잠김을 풀어 둠(종전 = 다음 입력까지 잠김)
        if (msg || !nd) { toast('초안을 만들지 못했어요: ' + (msg || '봇이 답을 만들지 못했어요. 직접 적어 주세요'), 5000); sync(); return; }
        I.thread.draft = nd; I.tsig = ''; I.invNote = note ? { k, draft: nd, note } : null;
        fillDraft(); sync();
        const ta = $('inb-text'); if (ta && !I.newDraft) ta.focus({ preventScroll: true });
        toast(I.newDraft ? '초안을 만들었어요. 적던 글은 그대로 뒀어요' : '초안을 칸에 넣었어요. 읽어 보고 보내 주세요', 3500);
    }
    // [확인] — 답할 필요 없는 글·센터에서 이미 답한 글. 미처리 셈에서 빠지고, 다시 누르면 되돌린다
    function doneSync() {
        const b = $('inb-done'); if (!b) return;
        const t = I.thread && I.thread.thread, conf = isConf(t);
        const rd = !!t && !conf && !needsOf(t) && (Number(t.unread) || 0) > 0 && !I.noRead;   // #1453 미처리는 아닌데 안 읽음만 있는 대화 = [읽음 표시]
        b.dataset.act = rd ? 'read' : 'done';
        b.hidden = rd ? false : (I.noDone || !(conf || needsOf(t))); b.setAttribute('aria-pressed', String(!rd && conf)); b.disabled = rd ? I.readBusy : I.doneBusy;
        b.textContent = rd ? '읽음 표시' : conf ? '확인함' : '확인';
        b.title = rd ? '다 봤으면 눌러 주세요. 안 읽은 숫자가 없어져요' : conf ? '다시 누르면 미처리로 되돌려요' : '답할 필요가 없는 글이면 눌러 주세요. 미처리에서 빠져요';
    }
    async function markDone() {
        const k = I.open; if (!k || !I.thread || I.doneBusy) return;
        const ch = I.ch, id = k.slice(k.indexOf(':') + 1), undo = isConf(I.thread.thread);
        I.doneBusy = true; doneSync();
        let r, msg = '';
        try { r = await call('/api/inbox/done', 'POST', undo ? { ch, id, undo: true } : { ch, id }); if (!r.ok || r.body.ok === false) msg = errText(r); }
        catch (e) { msg = '통신이 끊겼어요. 다시 눌러 주세요'; }
        I.doneBusy = false;
        if (r && r.status === 404 && !(r.body && r.body.ok === false)) { I.noDone = true; doneSync(); toast('이 서버에서는 아직 [확인]을 쓸 수 없어요', 5000); return; }   // 옛 서버(라우트 없음) — 단추를 숨긴다(없는 대화의 404 는 { ok:false } 라 아래 안내로)
        if (msg) { doneSync(); toast((undo ? '되돌리지 못했어요: ' : '확인 처리를 하지 못했어요: ') + msg, 5000); return; }
        const now = r.body.done != null ? !!r.body.done : !undo;
        if (r.body.counts) { setCounts(r.body.counts, true); I.cAt = Date.now(); } else I.cAt = 0;
        toast(now ? '확인했어요. 미처리에서 뺐어요' : '확인을 되돌렸어요');
        if (I.open !== k || ch !== I.ch) { doneSync(); loadList(true); return; }
        if (I.thread) { const t = I.thread.thread; t.done = now; if (now) { t.needs_reply = false; t.unread = 0; } else if (r.body.needs_reply != null) t.needs_reply = !!r.body.needs_reply;
            const it = (I.items || []).find(i => String(i.id) === id); if (it) Object.assign(it, t); else I.openRow = Object.assign({}, I.openRow, t); }
        doneSync(); $('inb-th-badge').innerHTML = needsOf(I.thread && I.thread.thread) ? `<i class="sms-why${I.thread.thread.why ? '' : ' inb-gen'}">${esc(I.thread.thread.why || '답 필요')}</i>` : '';
        I.sig = ''; renderList();
        I.tsig = ''; await loadThread(true); loadList(true);
    }
    // ── #1453 여럿 골라 읽음 표시 · 대화 머리 [읽음 표시] ─────────────
    const unreadRows = () => (I.items || []).filter(x => (Number(x.unread) || 0) > 0);
    // #1455(대표 12/16 「두 번 누름으로 · 겹겹이 안 되게」): [읽음 처리]를 누르면 안 읽은 대화가 처음부터 모두 체크 → [읽음 표시 n] 한 번 · 같은 막대에서 [미처리 지우기]로 바꿔 타면 체크가 전부 풀리고 미처리 줄만 고름(미리 체크·[전체 선택] 없음)
    //   고르는 동안 막대는 찾기 줄 자리에 대신 선다(두 겹으로 쌓이지 않음 · ao-inbox.css .sms-left.pk) · 끝내기 = 막대의 [취소](창의 [닫기]와 헷갈리지 않게)
    const needRows = () => (I.items || []).filter(needsOf);
    const pickRows = () => I.mode === 'clear' ? needRows() : unreadRows();
    const stampOf = x => I.mode === 'clear' ? { seen: String(x.last_at || ''), sid: x.seen_id || null } : (x.read_upto || null);   // 고른 순간 화면이 본 값 — 그 뒤 온 새 글은 서버가 가려낸다
    function pickSync() {
        const bar = $('inb-pickbar'), pb = $('inb-pick'); if (!bar || !pb) return;
        if (I.pick && I.mode === 'clear' && I.noMany) I.mode = 'read';
        const clear = I.mode === 'clear', rows = pickRows(), ids = new Set(rows.map(x => String(x.id)));
        if (I.pick && I.preAll && I.items != null) { I.preAll = false; if (!clear) rows.forEach(x => I.sel.set(String(x.id), stampOf(x))); }   // 들어올 때 한 번만 — 뒤에 온 새 글·손으로 푼 줄은 다시 체크하지 않는다
        for (const k of [...I.sel.keys()]) if (!ids.has(k)) I.sel.delete(k);   // 그 사이 읽음·처리가 됐거나 목록에서 빠진 줄
        const n = I.sel.size, all = rows.length > 0 && n === rows.length, busy = I.readBusy;
        pb.hidden = !!I.noRead; pb.setAttribute('aria-pressed', String(I.pick)); bar.hidden = !I.pick; bar.dataset.mode = I.mode;
        const left = bar.parentNode; if (left) left.classList.toggle('pk', I.pick);
        const a = $('inb-pick-all'), r = $('inb-pick-read'), md = $('inb-pick-mode');
        a.hidden = clear; a.textContent = all ? '모두 풀기' : '전체 선택' + (rows.length ? ' ' + nfmt(rows.length) : ''); a.disabled = !rows.length || busy;
        r.textContent = (clear ? '미처리 지우기' : '읽음 표시') + (n ? ' ' + nfmt(n) : ''); r.disabled = !n || busy; if (busy) r.setAttribute('aria-busy', 'true'); else r.removeAttribute('aria-busy');
        md.hidden = !!I.noMany; md.textContent = clear ? '읽음 처리' : '미처리 지우기'; md.disabled = busy;
        md.title = clear ? '안 읽은 대화를 읽음으로 표시하는 쪽으로 돌아가요' : '답하지 않아도 되는 미처리 대화를 골라 미처리에서 빼요';
        $('inb-pick-note').textContent = I.items == null ? '' : clear ? (rows.length ? '뺄 미처리만 골라요' : '미처리 대화가 없어요') : (rows.length ? '남길 대화는 눌러서 빼요' : '안 읽은 대화가 없어요');
        const ul = $('inb-list'); if (ul) ul.classList.toggle('picking', I.pick);
    }
    function pickPaint() { if (!I.pick) return; for (const li of document.querySelectorAll('#inb-list > .sms-item')) { const on = I.sel.has(li.dataset.id); if (li.classList.contains('picked') !== on) { li.classList.toggle('picked', on); const r = li.firstElementChild; if (r) r.setAttribute('aria-checked', String(on)); } } }   // 바뀐 줄의 class·aria 만(다시 그리기 없음)
    function pickOff() { I.pick = false; I.mode = 'read'; I.preAll = false; I.sel.clear(); const l = $('inb-pickbar'); if (l && l.parentNode) l.parentNode.classList.remove('pk'); }
    function pickSet(on) { I.pick = !!on; I.mode = 'read'; I.preAll = !!on; I.sel.clear(); I.sig = ''; renderList(); const f = $(on ? 'inb-pick-read' : 'inb-pick'); if (f && !f.disabled && !f.hidden) f.focus({ preventScroll: true }); }
    function pickMode(m) { if (!I.pick || I.readBusy) return; I.mode = m === 'clear' ? 'clear' : 'read'; I.preAll = I.mode === 'read'; I.sel.clear(); I.sig = ''; renderList(); }   // 바꿔 탈 때 체크는 넘어가지 않는다
    function pickToggle(id) {
        const k = String(id), x = pickRows().find(i => String(i.id) === k);
        if (!x) { toast(I.mode === 'clear' ? '미처리가 아닌 대화예요' : '안 읽은 글이 없는 대화예요'); return; }
        if (I.sel.has(k)) I.sel.delete(k); else I.sel.set(k, stampOf(x));
        pickSync(); pickPaint();
    }
    function pickAll() {
        if (I.mode === 'clear') return;   // 미처리 지우기에는 [전체 선택]이 없다(답 못 한 손님을 통째로 지우는 실수 막이)
        const rows = unreadRows();
        if (rows.length && I.sel.size === rows.length) I.sel.clear(); else rows.forEach(x => { const k = String(x.id); if (!I.sel.has(k)) I.sel.set(k, stampOf(x)); });
        pickSync(); pickPaint();
    }
    // 미처리 여럿 지우기 = [확인] 여럿(서버 /api/inbox/done-many · 한 건 [확인]과 같은 처리) · 확인 창 없이 [되돌리기]
    async function doneMany(items) {   // items [{ id, seen }]
        if (I.readBusy || !items.length) return;
        const ch = I.ch; I.readBusy = true; pickSync();
        let n = 0, fresh = 0, ids = [], msg = '', counts = null;
        try {
            for (let i = 0; i < items.length; i += 200) {
                const r = await call('/api/inbox/done-many', 'POST', { ch, items: items.slice(i, i + 200) });
                if (r.status === 404 && !(r.body && r.body.ok === false)) { I.noMany = true; msg = '이 서버에서는 아직 여럿 지우기를 쓸 수 없어요'; break; }
                if (!r.ok || r.body.ok === false) { msg = errText(r); break; }
                n += Number(r.body.n) || 0; fresh += Number(r.body.skipped_new) || 0; ids = ids.concat(Array.isArray(r.body.ids) ? r.body.ids : []); counts = r.body.counts || null;
            }
        } catch (e) { msg = '통신이 끊겼어요. 다시 눌러 주세요'; }
        I.readBusy = false;
        const here = ch === I.ch && mounted();
        if (here) { if (counts) { setCounts(counts, true); I.cAt = Date.now(); } else I.cAt = 0; }
        if (msg && !n) { toast('미처리에서 빼지 못했어요: ' + msg, 5000); if (here) pickSync(); return; }
        const text = (n ? nfmt(n) + '건을 미처리에서 뺐어요' : '미처리에서 뺀 대화가 없어요') + (fresh ? ' · 그 사이 새 글이 온 ' + nfmt(fresh) + '건은 남겼어요' : '') + (msg ? ' · 나머지는 하지 못했어요' : '');
        undoToast(text, n && ids.length ? () => doneManyUndo(ch, ids) : null);
        if (!here) return;
        pickOff(); I.sig = ''; renderList(); doneSync();
        await loadList(true); if (I.open) { I.tsig = ''; loadThread(true); }
    }
    async function doneManyUndo(ch, ids) {
        let back = 0, err = false, counts = null;
        try { for (let i = 0; i < ids.length; i += 200) { const r = await call('/api/inbox/done-many', 'POST', { ch, undo: true, items: ids.slice(i, i + 200).map(id => ({ id })) }); if (!r.ok || r.body.ok === false) { err = true; break; } back += Number(r.body.n) || 0; counts = r.body.counts || null; } } catch (e) { err = true; }
        toast(err && !back ? '되돌리지 못했어요. 다시 해 주세요' : back < ids.length ? nfmt(back) + '건을 미처리로 되돌렸어요 · 그 사이 답한 대화는 그대로 뒀어요' : '미처리로 되돌렸어요', back < ids.length ? 5000 : undefined);
        if (ch !== I.ch || !mounted()) { I.cAt = 0; return; }
        if (counts) { setCounts(counts, true); I.cAt = Date.now(); } else I.cAt = 0;
        I.sig = ''; loadList(true); if (I.open) { I.tsig = ''; loadThread(true); }
    }
    const undoToast = (m, fn) => { if (fn && typeof window.AkmUndoToast === 'function') window.AkmUndoToast(m, fn); else toast(m, 4000); };
    async function readMark(items, many) {   // items [{ id, upto }]
        if (I.readBusy || !items.length) return;
        const ch = I.ch; I.readBusy = true; pickSync(); doneSync();
        let n = 0, needs = 0, undo = [], msg = '', counts = null;
        try {
            for (let i = 0; i < items.length; i += 200) {
                const r = await call('/api/inbox/read-many', 'POST', { ch, items: items.slice(i, i + 200) });
                if (r.status === 404 && !(r.body && r.body.ok === false)) { I.noRead = true; msg = '이 서버에서는 아직 [읽음 표시]를 쓸 수 없어요'; break; }
                if (!r.ok || r.body.ok === false) { msg = errText(r); break; }
                n += Number(r.body.n) || 0; needs += Number(r.body.needs) || 0; undo = undo.concat(Array.isArray(r.body.undo) ? r.body.undo : []); counts = r.body.counts || null;
            }
        } catch (e) { msg = '통신이 끊겼어요. 다시 눌러 주세요'; }
        I.readBusy = false;
        const here = ch === I.ch && mounted();
        if (here) { if (counts) { setCounts(counts, true); I.cAt = Date.now(); } else I.cAt = 0; }
        if (msg && !n) { toast('읽음으로 표시하지 못했어요: ' + msg, 5000); if (here) { pickSync(); doneSync(); } return; }
        const text = !n ? '이미 읽음으로 표시된 대화예요' : (many ? nfmt(n) + '건을 읽음으로 표시했어요' : '읽음으로 표시했어요') + (needs ? ' · 답이 필요한 ' + nfmt(needs) + '건은 미처리에 남아 있어요' : '') + (msg ? ' · 나머지는 하지 못했어요' : '');
        undoToast(text, n && undo.length ? () => readUndo(ch, undo) : null);
        if (!here) return;
        if (many) pickOff();
        I.sig = ''; renderList(); doneSync();
        await loadList(true); if (I.open) { I.tsig = ''; loadThread(true); }
    }
    async function readUndo(ch, undo) {
        let ok = true, counts = null;
        try { for (let i = 0; i < undo.length; i += 200) { const r = await call('/api/inbox/read-undo', 'POST', { ch, items: undo.slice(i, i + 200) }); if (!r.ok || r.body.ok === false) { ok = false; break; } counts = r.body.counts || null; } } catch (e) { ok = false; }
        toast(ok ? '안 읽음으로 되돌렸어요' : '되돌리지 못했어요. 다시 해 주세요', ok ? undefined : 5000);
        if (ch !== I.ch || !mounted()) { I.cAt = 0; return; }
        if (counts) { setCounts(counts, true); I.cAt = Date.now(); } else I.cAt = 0;
        I.sig = ''; loadList(true); if (I.open) { I.tsig = ''; loadThread(true); }
    }
    function viewOpen(u, from) { const v = $('inb-view'); if (!v) return; $('inb-view-img').src = u; v.hidden = false; v._from = from || null; $('inb-view-x').focus({ preventScroll: true }); if (I.onView) { try { I.onView(true); } catch (e) { /* 기록 없이도 닫힌다 */ } } }
    function viewClose() { const v = $('inb-view'); if (!v || v.hidden) return false; v.hidden = true; if (I.onView) { try { I.onView(false); } catch (e) { /* 그대로 */ } } $('inb-view-img').removeAttribute('src'); const f = v._from; v._from = null; if (f && f.isConnected) f.focus({ preventScroll: true }); return true; }

    // 폰 자판이 올라오면 대화 화면을 자판 위로(문자 창과 같은 변수 이름 · 값은 우리 칸에 따로 단다)
    function vvNow() {
        I.vvRaf = 0; const h = I.host; if (!h) return;
        const v = window.visualViewport;
        const want = (!v || !I.open) ? '' : [Math.round(v.height), Math.max(0, Math.round(window.innerHeight - v.height - v.offsetTop)), Math.max(0, Math.round(v.offsetTop))].join(',');
        if (want === I.vvSig) return;
        I.vvSig = want;
        if (!want) { ['--sms-vh', '--sms-kb', '--sms-vt'].forEach(p => h.style.removeProperty(p)); return; }
        const [a, b, c] = want.split(','); h.style.setProperty('--sms-vh', a + 'px'); h.style.setProperty('--sms-kb', b + 'px'); h.style.setProperty('--sms-vt', c + 'px');
    }
    function vv() { if (I.vvRaf) return; I.vvRaf = requestAnimationFrame(vvNow); }

    // ── 사건(칸 하나에 한 번만 건다) ─────────────────────────
    function bind(host) {
        if (host._inbBound) return; host._inbBound = true;
        host.addEventListener('click', e => {
            I.actAt = Date.now();
            const t = e.target;
            const row = t.closest('.sms-row'); if (row && host.contains(row)) { if (I.pick) pickToggle(row.parentNode.dataset.id); else threadOpen(row.parentNode.dataset.id); return; }   // #1453 고르는 중 = 줄 누름이 체크
            if (t.closest('#inb-pick')) { pickSet(!I.pick); return; }
            if (t.closest('#inb-pick-all')) { pickAll(); return; }
            if (t.closest('#inb-pick-read')) { if (I.mode === 'clear') doneMany([...I.sel].map(([id, v]) => ({ id, seen: v && v.seen, seen_id: (v && v.sid) || undefined }))); else readMark([...I.sel].map(([id, upto]) => ({ id, upto })), true); return; }
            if (t.closest('#inb-pick-mode')) { pickMode(I.mode === 'clear' ? 'read' : 'clear'); return; }
            if (t.closest('#inb-pick-x')) { pickSet(false); return; }
            if (t.closest('#inb-open')) { setScope(I.scope === 'open' ? 'all' : 'open'); return; }
            if (t.closest('#inb-empty-go')) { setScope('all'); return; }
            if (t.closest('#inb-back') || t.closest('#inb-x')) { threadClose(true); return; }
            if (t.closest('#inb-done')) { const th = I.thread && I.thread.thread; if ($('inb-done').dataset.act === 'read') { if (th) readMark([{ id: String(th.id), upto: th.read_upto || null }], false); } else markDone(); return; }
            if (t.closest('#inb-mkdraft')) { makeDraft(); return; }
            if (t.closest('#inb-phrase')) { if (window.AkmPhrases) window.AkmPhrases.open({ ta: $('inb-text'), from: $('inb-phrase'), ch: I.ch }); else toast('자주 쓰는 문구를 불러오지 못했어요. 새로고침 후 다시 눌러 주세요'); return; }   // #1439
            if (t.closest('#inb-clear')) { const ta = $('inb-text'); if (ta && ta.value) { clearServerDraft(ta.value); ta.value = ''; ta.dispatchEvent(new Event('input', { bubbles: true })); ta.focus({ preventScroll: true }); } return; }   // #1109 칸만 비움(문자 #853 과 같은 꼴)
            if (t.closest('#inb-draft-new')) { const ta = $('inb-text'), dt = curDraft(); if (ta && dt) { ta.value = dt; I.fillText = dt; I.filled = I.open + '|' + dt; I.newDraft = ''; sync(); ta.focus({ preventScroll: true }); } return; }
            const th = t.closest('.sms-thumb'); if (th && th.dataset.view) { viewOpen(th.dataset.view, th); return; }
            if (t.closest('#inb-view') && t.id !== 'inb-view-img') { viewClose(); return; }
        });
        host.addEventListener('submit', e => { if (e.target.id === 'inb-reply') { e.preventDefault(); send(); } });
        host.addEventListener('input', e => {
            I.actAt = Date.now();
            if (e.target.id === 'inb-text') { sync(); return; }
            if (e.target.id === 'inb-q') { clearTimeout(I.qTimer); I.qTimer = setTimeout(() => { const v = ($('inb-q') || {}).value || ''; if (v.trim() === I.q) return; I.q = v.trim(); I.items = null; I.sig = ''; pickOff(); renderList(); loadList(); }, 300); }
        });
        host.addEventListener('keydown', e => {
            I.actAt = Date.now();
            const ime = e.isComposing || e.keyCode === 229;   // 한글 조합 중 Enter 는 글자 확정 — 보내기·찾기로 읽지 않는다
            if (e.target.id === 'inb-text' && e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !ime) { e.preventDefault(); send(); }
            if (e.target.id === 'inb-q' && e.key === 'Enter' && !ime) { e.preventDefault(); clearTimeout(I.qTimer); I.q = e.target.value.trim(); I.items = null; I.sig = ''; pickOff(); renderList(); loadList(); }
        });
        host.addEventListener('error', e => { const im = e.target; if (im && im.tagName === 'IMG' && im.closest('.sms-thumb')) { const b = im.closest('.sms-thumb'); b.classList.add('fail'); b.disabled = true; b.removeAttribute('data-view'); b.textContent = '사진을 불러오지 못했어요'; } }, true);
        ['pointerdown', 'wheel', 'touchstart'].forEach(ev => host.addEventListener(ev, () => { I.actAt = Date.now(); }, { passive: true }));
    }
    if (window.visualViewport) { window.visualViewport.addEventListener('resize', vv); window.visualViewport.addEventListener('scroll', vv); }

    // ── 밖으로 내놓는 것 ───────────────────────────────────
    function mount(host, opt) {
        opt = opt || {};
        const ch = CH[opt.ch] ? opt.ch : 'talk';
        if (!host) return;
        if (I.host && I.host !== host) unmount();
        const same = I.host === host && I.ch === ch && host.firstChild;
        I.host = host; I.onThread = typeof opt.onThread === 'function' ? opt.onThread : I.onThread; I.onView = typeof opt.onView === 'function' ? opt.onView : I.onView;   /* #677 사진 크게 보기도 뒤로가기 한 칸(ao-desk 가 맡는다) */
        bind(host);
        if (!same) {
            if (I.open) threadClose(false, true);
            I.ch = ch; I.scope = scopeGet(ch); I.q = ''; I.items = null; I.err = ''; I.sig = ''; I.lseq++; pickOff();
            host.dataset.ch = ch; skeleton(); renderList(); loadList();
        }
        if (opt.openId != null && opt.openId !== '') openById(String(opt.openId));
    }
    // 알림·챙길 일에서 그 대화로 — 목록에 없으면(답한 대화·목록 건수 밖) 그 대화만 받아 맨 위에 두고 편다
    function openById(id) {
        if (!mounted()) return;
        if ((I.items || []).some(x => String(x.id) === id)) { threadOpen(id, false, true); return; }
        if (I.open === key(I.ch, id)) return;
        I.openRow = { id, ch: I.ch }; I.openAt = 0;
        threadOpen(id, false, true);
    }
    function unmount() {
        if (!I.host) return;
        viewClose(); if (I.open) threadClose(false, true);
        clearTimeout(I.qTimer);
        ['--sms-vh', '--sms-kb', '--sms-vt'].forEach(p => I.host.style.removeProperty(p)); I.vvSig = '';
        I.host.classList.remove('inb-open'); I.host.innerHTML = ''; I.lseq++; I.tseq++;
        I.host = null; I.ch = ''; I.items = null; I.sig = ''; I.onThread = null; I.onView = null; pickOff();
    }
    function back() { if (viewClose()) return true; if (I.open) { threadClose(true, true); return true; } return false; }   // 기록(history)에서 부르는 용 — onThread 는 안 부른다
    function refresh(now) {
        const t = Date.now();
        if (now) { I.cAt = 0; I.listAt = 0; I.thAt = 0; }
        if (I.avail === false) { if (t - I.cAt > 300000) loadCounts(); return; }   // 라우트가 없는 서버면 5분에 한 번만 다시 본다
        if (!mounted()) { if (t - I.cAt > 30000) loadCounts(); return; }
        if (document.hidden) return;
        if (!I.lbusy && t - I.listAt > 10000) loadList(true);
        else if (t - I.cAt > 30000 && !I.lbusy) loadCounts();
        if (I.open && !I.tbusy && !I.sending && !I.drafting && t - I.thAt > 5000) loadThread(true);
    }
    window.AkmInbox = {
        CH: Object.keys(CH).map(k => ({ ch: k, label: CH[k].label })),
        mount, unmount, back, refresh,
        isOpen: () => !!I.open,
        counts: () => I.counts,
        onCounts: cb => { if (typeof cb !== 'function') return () => { }; I.cbs.add(cb); return () => I.cbs.delete(cb); },
        available: () => I.avail === true,
        _state: I,
    };
})();

// ── #1108-③(대표 11/11) 포인트 지급 지시 띠 — 톡톡·문자 답을 보낸 직후, 보낸 글에 「포인트 n,nnn원」(n천원·n만원)이 있으면 답 칸 위에 1회용 띠
//   금액(보낸 글에서 읽어 미리 채움 · 고칠 수 있음) · 사유(15자 · 미리 채움) 확인 → [지시 만들기] = 에이전트 오피스 지시 1건(POST /api/agent-office/orders {content} · 서버 변경 0 · 「[VM]」 머리 = 승인 없이 VM 러너)
//   금액을 못 읽으면(「소정의 포인트」·「0,000원」) 안 뜸 · 같은 대화·같은 보낸 글로는 다시 안 뜸(sessionStorage) · 보내기·초안·지우기 동작 무접촉 · ao-desk.js(문자)도 이것을 부름
window.AkmPoint = (function () {
    const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const comma = n => (Number(n) || 0).toLocaleString('ko-KR');
    const KN = { 일: 1, 이: 2, 삼: 3, 사: 4, 오: 5, 육: 6, 칠: 7, 팔: 8, 구: 9 };
    // 보낸 글 → 포인트 금액(원) · 「포인트」가 든 문장(또는 앞뒤 20자 안)의 첫 금액 · 0·자리표면 0
    function amountOf(text) {
        const t = String(text || ''); if (!/포인트/.test(t)) return 0;
        const parts = t.replace(/([.!?\n])/g, '$1\u0000').split('\u0000').filter(s => /포인트/.test(s));   // 뒤보기 정규식 안 씀(옛 iOS 사파리)
        const RE = /(\d{1,3}(?:,\d{3})+|\d+)\s*(만|천)?\s*(?:원|포인트)|([일이삼사오육칠팔구])?\s*(만|천)\s*원/g;
        for (const s of parts) {   // 한 문장에 금액이 여럿이면(「배송비 4,500원 · 포인트 2,000원」) 「포인트」 낱말에 가장 가까운 금액
            const pts = [...s.matchAll(/포인트/g)].map(x => x.index); let best = null;
            for (const m of s.matchAll(RE)) {
                let v = 0;
                if (m[1]) v = Number(m[1].replace(/,/g, '')) * (m[2] === '만' ? 10000 : m[2] === '천' ? 1000 : 1);
                else if (m[4]) v = (m[3] ? KN[m[3]] : 1) * (m[4] === '만' ? 10000 : 1000);
                if (!(v > 0 && v <= 1000000)) continue;
                const dist = Math.min(...pts.map(p => Math.abs(p - m.index)));
                if (!best || dist < best.dist) best = { v, dist };
            }
            if (best) return best.v;
        }
        return 0;
    }
    const ITEM_RE = /타이벡|노지감귤|하우스감귤|황금향|레몬|한라봉|레드향|천혜향|카라향|키위|감귤|귤/;
    const reasonOf = sub => { const m = String(sub || '').match(ITEM_RE); return ((m ? (m[0] === '귤' ? '감귤' : m[0]) : '감귤') + ' 보상처리').slice(0, 15); };
    const DONE_KEY = 'akm-point-done';
    const doneSet = () => { try { return new Set(JSON.parse(sessionStorage.getItem(DONE_KEY) || '[]')); } catch (e) { return new Set(); } };
    const markDone = k => { try { const s = doneSet(); s.add(k); sessionStorage.setItem(DONE_KEY, JSON.stringify([...s].slice(-200))); } catch (e) { /* 저장 못 해도 이 화면 동안은 띠가 닫힘 */ } };
    const hash = s => { let h = 0; for (const ch of String(s)) h = (h * 31 + ch.charCodeAt(0)) | 0; return (h >>> 0).toString(36); };
    // show({ form, ch:'talk'|'sms', key, sent, reason, note, build(amount, reason) → content })
    // #1118(대표 11/11 「우선 베타로 전승범 계정만 · 다른 모두 안 나오게」) 대표 계정(관리자 + 직급 대표 = ao-desk.js isOwner 와 같은 뜻)만 띠 · 톡톡·문자 두 호출 모두 여기서 막힘 · 손으로 쓰는 지시는 종전 그대로
    const isOwner = () => typeof currentUser !== 'undefined' && !!currentUser && currentUser.role === 'admin' && currentUser.position === '대표';
    function show(o) {
        if (!isOwner()) return false;
        const amount = amountOf(o.sent); if (!amount || !o.form || !o.form.isConnected) return false;
        const dk = o.ch + ':' + o.key + ':' + hash(o.sent); if (doneSet().has(dk)) return false;
        const old = o.form.querySelector('.akm-point'); if (old) old.remove();
        const box = document.createElement('div'); box.className = 'akm-point'; box.setAttribute('role', 'group'); box.setAttribute('aria-label', '포인트 지급 지시 만들기');
        box.innerHTML = '<b class="akm-point-t">포인트 지급 지시</b>'
            + '<label class="akm-point-f akm-point-fa">금액 <input class="akm-point-amt" inputmode="numeric" autocomplete="off" value="' + esc(comma(amount)) + '" aria-label="지급 금액(원)"> 원</label>'
            + '<label class="akm-point-f akm-point-fw">사유 <input class="akm-point-why" maxlength="15" autocomplete="off" value="' + esc(String(o.reason || '감귤 보상처리').slice(0, 15)) + '" aria-label="지급 사유(15자)"></label>'
            + '<span class="akm-point-b"><button type="button" class="desk-btn akm-point-go">지시 만들기</button><button type="button" class="desk-btn akm-point-x">닫기</button></span>'
            + (o.note ? '<small class="akm-point-n">' + esc(o.note) + '</small>' : '') + '<small class="akm-point-msg" role="status" aria-live="polite"></small>';
        const ta = o.form.querySelector('textarea'); o.form.insertBefore(box, ta || o.form.firstChild);
        const amtEl = box.querySelector('.akm-point-amt'), whyEl = box.querySelector('.akm-point-why'), go = box.querySelector('.akm-point-go'), msg = box.querySelector('.akm-point-msg');
        amtEl.addEventListener('blur', () => { const n = Number(String(amtEl.value).replace(/[^\d]/g, '')); if (n) amtEl.value = comma(n); });
        box.querySelector('.akm-point-x').addEventListener('click', () => { markDone(dk); box.remove(); });
        go.addEventListener('click', async () => {
            const n = Number(String(amtEl.value).replace(/[^\d]/g, '')), why = String(whyEl.value || '').trim().slice(0, 15);
            if (!(n > 0)) { msg.textContent = '금액을 적어 주세요'; amtEl.focus(); return; }
            if (!why) { msg.textContent = '사유를 적어 주세요'; whyEl.focus(); return; }
            go.disabled = true; go.setAttribute('aria-busy', 'true'); msg.textContent = '지시를 만드는 중…';
            try {
                const r = await fetch('/api/agent-office/orders', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (localStorage.getItem('jwt_token') || '') }, body: JSON.stringify({ content: o.build(comma(n), why) }) });
                const j = await r.json().catch(() => ({}));
                if (!r.ok || !j || !j.order) throw new Error((j && (j.error || j.message)) || '다시 눌러 주세요');
                markDone(dk); box.classList.add('done');
                box.innerHTML = '<span class="akm-point-ok" role="status">지시를 만들었어요(#' + esc(j.order.id) + ') · 에이전트 오피스에서 결과를 확인해 주세요</span>';
                setTimeout(() => { if (box.isConnected) box.remove(); }, 3000);
            } catch (e) { go.disabled = false; go.removeAttribute('aria-busy'); msg.textContent = '지시를 만들지 못했어요: ' + ((e && e.message) || '다시 눌러 주세요'); }
        });
        return true;
    }
    const kst = t => { const d = new Date(t); if (isNaN(d)) return ''; const k = new Date(d.getTime() + 9 * 3600e3); return (k.getUTCMonth() + 1) + '/' + k.getUTCDate() + ' ' + String(k.getUTCHours()).padStart(2, '0') + ':' + String(k.getUTCMinutes()).padStart(2, '0'); };
    // 톡톡: 최근 7일 손님 글 중 가장 특징 있는 글(인사·한두 낱말 빼고 가장 긴 글) 앞 12자 + 그 시각 · 없으면 마지막 손님 글
    const SHORT_RE = /^(안녕하세요|감사합니다|감사해요|고맙습니다|네|넵|예|ㅇㅇ|보상해\s*주세요|보상\s*부탁드려요)[\s.!~^ㅠㅜ]*$/;
    function pickLine(msgs) {
        const ins = (msgs || []).filter(m => m && m.direction === 'in' && String(m.body || '').trim()), wk = Date.now() - 7 * 86400e3;
        const recent = ins.filter(m => { const t = Date.parse(m.at); return !Number.isFinite(t) || t >= wk; });
        const good = recent.filter(m => { const b = String(m.body).replace(/\s+/g, ' ').trim(); return b.length >= 6 && !SHORT_RE.test(b); });
        const best = good.sort((a, b) => String(b.body).trim().length - String(a.body).trim().length)[0] || ins[ins.length - 1] || null;
        return best ? { text: String(best.body).replace(/\s+/g, ' ').trim().slice(0, 12), at: kst(best.at) } : { text: '', at: '' };
    }
    return { show, amountOf, reasonOf, pickLine };
})();

// ── #1453 [되돌리기]가 달린 토스트 — 톡톡·문의·문자의 [읽음 표시] 뒤(잘못 눌렀을 때) · 7초 · 한 번에 하나
window.AkmUndoToast = function (msg, onUndo, ms) {
    const old = document.querySelector('.akm-undo'); if (old) old.remove();
    const box = document.createElement('div'); box.className = 'toast-message akm-undo'; box.setAttribute('role', 'status');
    const sp = document.createElement('span'); sp.textContent = String(msg == null ? '' : msg);
    const b = document.createElement('button'); b.type = 'button'; b.className = 'akm-undo-btn'; b.textContent = '되돌리기';
    box.append(sp, b); document.body.appendChild(box);
    // 자리 = 답 칸·보내기 단추를 가리지 않게(총괄 12/16) — 목록이 옆에 같이 보이는 넓은 화면 = 목록 칸 아래쪽 · 한 칸 화면에서 답 칸이 보이면 답 칸 바로 위 · 아니면 기본(화면 아래)
    try {
        const vis = el => { if (!el) return null; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < innerHeight ? r : null; };
        const side = [...document.querySelectorAll('.sms-left')].map(vis).find(r => r && r.width < innerWidth * 0.75);
        const form = [...document.querySelectorAll('#sms-reply, #inb-reply')].map(vis).find(Boolean);
        if (side) { box.style.left = Math.round(side.left + side.width / 2) + 'px'; box.style.bottom = Math.round(innerHeight - Math.min(side.bottom, innerHeight) + 16) + 'px'; box.style.maxWidth = Math.round(side.width - 16) + 'px'; }
        else if (form) box.style.bottom = Math.round(innerHeight - form.top + 8) + 'px';
    } catch (e) { /* 자리 계산 실패 = 기본 자리 */ }
    requestAnimationFrame(() => box.classList.add('show'));
    const close = () => { clearTimeout(tm); box.classList.remove('show'); setTimeout(() => box.remove(), 300); };
    const tm = setTimeout(close, ms || 7000);
    b.addEventListener('click', () => { b.disabled = true; close(); try { onUndo(); } catch (e) { /* 되돌리기 쪽 오류는 그쪽 안내로 */ } });
    return close;
};
