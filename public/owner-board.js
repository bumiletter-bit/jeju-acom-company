/* #1454 대표 전용 화면 틀(메뉴 「신호판」) — 공개 저장소라 이 파일엔 화면 내용·규칙·글이 없다.
   화면(html)·자료는 서버 GET /api/owner/board(대표만 · 그 밖 403)에서 받아 sandbox iframe(srcdoc · allow-scripts 만)에 넣는다.
   - 열 때만 부름 · 실패해도 이 칸에만 안내(다른 메뉴 무영향)
   - iframe 이 부탁하는 것 4가지만 대신 부름(로그인 토큰은 iframe 에 안 줌): search · quote · vsums · vsum-make
   - postMessage 는 우리 iframe 에서 온 것만 받음 · 링크 열기는 유튜브 주소만
   - 로그인 화면이 뜨면(로그아웃·만료) 내용을 지움 */
(function () {
    'use strict';
    const PAGE_ID = 'page-owner-board';
    let ifr = null, loading = false, loadedAt = 0;
    const page = () => document.getElementById(PAGE_ID);
    const isOwner = () => { try { const u = (typeof currentUser !== 'undefined' && currentUser) || JSON.parse(localStorage.getItem('jwt_user') || 'null'); return !!u && u.role === 'admin' && u.position === '대표'; } catch (_) { return false; } };
    /* 야간 = 사람이 고른 값(akm_ao_theme) · ao-desk.js 는 목록에 있는 메뉴에서만 html 속성을 붙이므로 저장값을 같이 봄 */
    const theme = () => { try { if (localStorage.getItem('akm_ao_theme') === 'dark') return 'dark'; } catch (_) {} return document.documentElement.getAttribute('data-ao-theme') === 'dark' ? 'dark' : 'light'; };
    const jsonIn = v => (v == null ? 'null' : JSON.stringify(v).replace(/</g, '\\u003c').split(String.fromCharCode(0x2028)).join('\\u2028').split(String.fromCharCode(0x2029)).join('\\u2029'));

    function box() {
        const p = page(); if (!p) return null;
        let b = p.querySelector('.ob-box');
        if (!b) { b = document.createElement('div'); b.className = 'ob-box'; p.appendChild(b); }
        return b;
    }
    function msg(text, retry) {
        const b = box(); if (!b) return;
        b.textContent = '';
        const m = document.createElement('div'); m.className = 'ob-msg'; m.setAttribute('role', 'status');
        const t = document.createElement('p'); t.textContent = text; m.appendChild(t);
        if (retry) { const r = document.createElement('button'); r.type = 'button'; r.className = 'btn btn-secondary'; r.textContent = '다시 불러오기'; r.addEventListener('click', () => open(true)); m.appendChild(r); }
        b.appendChild(m);
        ifr = null;
    }
    function clear() { const b = page() && page().querySelector('.ob-box'); if (b) b.textContent = ''; ifr = null; loadedAt = 0; }
    function fit() {
        if (!ifr) return;
        const top = ifr.getBoundingClientRect().top;
        const h = Math.max(360, Math.floor((window.visualViewport ? window.visualViewport.height : window.innerHeight) - Math.max(0, top) - 4));
        ifr.style.height = h + 'px';
    }

    async function open(force) {
        if (!isOwner()) { clear(); return; }
        if (loading) return;
        if (ifr && !force && Date.now() - loadedAt < 10 * 60 * 1000) { fit(); sendTheme(); return; }   // 10분 안에 다시 열면 그대로
        loading = true;
        msg('불러오는 중이에요…', false);
        try {
            const d = await api('/api/owner/board', 'GET', null, { timeoutMs: 20000 });
            if (!page() || !page().classList.contains('active') || !isOwner()) return;
            const html = d && typeof d.html === 'string' ? d.html : '';
            if (!html) { msg('아직 화면이 올라오지 않았어요. 노트북에서 올리면 여기에 보여요.', true); return; }
            const asof = (d.meta && d.meta.signals && d.meta.signals.updated_at) || '';
            const extra = { experts: d.experts || null, videos: d.videos || null, stocks: d.stocks || null };
            const doc = html
                .replace('/*__BOARD_DATA__*/null', () => jsonIn(d.signals || null))
                .replace("/*__BOARD_THEME__*/''", () => JSON.stringify(theme()))
                .replace("/*__BOARD_ASOF__*/''", () => JSON.stringify(String(asof)))
                .replace('/*__BOARD_EXTRA__*/null', () => jsonIn(extra));
            const b = box(); b.textContent = '';
            ifr = document.createElement('iframe');
            ifr.className = 'ob-frame';
            ifr.title = '신호판';
            ifr.setAttribute('sandbox', 'allow-scripts');
            ifr.setAttribute('referrerpolicy', 'no-referrer');
            ifr.srcdoc = doc;
            b.appendChild(ifr);
            loadedAt = Date.now();
            requestAnimationFrame(fit);
        } catch (e) {
            if (e && e.status === 403) { msg('대표만 볼 수 있는 화면이에요.', false); return; }
            msg('불러오지 못했어요. ' + String((e && e.message) || '').slice(0, 80), true);
        } finally { loading = false; }
    }

    /* iframe 부탁 대신 부르기 · 우리 iframe 에서 온 것만 */
    const KINDS = {
        search: d => '/api/owner/stock/search?q=' + encodeURIComponent(String(d.q || '').slice(0, 40)),
        quote: d => (/^[0-9][0-9A-Z]{5}$/.test(String(d.code || '')) ? '/api/owner/stock?code=' + d.code : null),
        vsums: () => '/api/owner/video/summaries'
    };
    window.addEventListener('message', async e => {
        if (!ifr || e.source !== ifr.contentWindow) return;
        const d = e.data; if (!d || typeof d !== 'object') return;
        if (d.type === 'akm-board-open') {
            const u = String(d.url || '');
            if ((/^https:\/\/(www\.youtube\.com\/watch\?v=|youtu\.be\/)[A-Za-z0-9_-]{11}$/.test(u) || /^https:\/\/www\.youtube\.com\/watch\?v=[A-Za-z0-9_-]{11}&t=\d{1,6}s$/.test(u))) { const w = window.open(u, '_blank', 'noopener,noreferrer'); if (w) try { w.opener = null; } catch (_) {} }
            return;
        }
        if (d.type !== 'akm-board-req' || typeof d.id !== 'string' || d.id.length > 40) return;
        const src = ifr.contentWindow;
        const reply = o => { try { src.postMessage(Object.assign({ type: 'akm-board-res', id: d.id }, o), '*'); } catch (_) {} };
        if (!isOwner()) return reply({ ok: false, error: '대표만 쓸 수 있어요.' });
        try {
            let data;
            if (d.kind === 'vsum-make') {
                const vid = String(d.vid || '');
                if (!/^[A-Za-z0-9_-]{11}$/.test(vid)) return reply({ ok: false, error: '영상 번호가 이상해요.' });
                data = await api('/api/owner/video/summary', 'POST', { id: vid }, { timeoutMs: 20000 });
            } else {
                const f = KINDS[d.kind]; const url = f && f(d);
                if (!url) return reply({ ok: false, error: '종목 코드 6자리를 넣어 주세요' });
                data = await api(url, 'GET', null, { timeoutMs: 20000 });
            }
            reply({ ok: true, data });
        } catch (err) { reply({ ok: false, error: String((err && err.message) || '불러오지 못했어요.').slice(0, 120) }); }
    });

    /* 야간 바뀜 → iframe 에 알림 */
    function sendTheme() { if (ifr && ifr.contentWindow) try { ifr.contentWindow.postMessage({ type: 'akm-board-theme', theme: theme() }, '*'); } catch (_) {} }
    new MutationObserver(sendTheme).observe(document.documentElement, { attributes: true, attributeFilter: ['data-ao-theme'] });
    document.addEventListener('akm-ao-theme', sendTheme);
    window.addEventListener('storage', e => { if (e.key === 'akm_ao_theme') sendTheme(); });
    window.addEventListener('resize', fit);
    if (window.visualViewport) window.visualViewport.addEventListener('resize', fit);

    /* 이 화면이 켜지면 열기(메뉴 누름·새로고침 복원 모두) · 로그인 화면이 뜨면 지우기 */
    function watch() {
        const p = page(); if (!p) return;
        new MutationObserver(() => { if (p.classList.contains('active')) open(false); }).observe(p, { attributes: true, attributeFilter: ['class'] });
        if (p.classList.contains('active')) open(false);
        const lp = document.getElementById('login-page');
        if (lp) new MutationObserver(() => { if (lp.style.display !== 'none') clear(); }).observe(lp, { attributes: true, attributeFilter: ['style'] });
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', watch); else watch();
    window.AkmOwnerBoard = { open: () => open(true), clear };
})();
