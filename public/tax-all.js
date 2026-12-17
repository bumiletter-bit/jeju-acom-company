// #1402 정산관리 › 계산서 발행현황 = 「매입현황 / 매출현황」 + 거래처별 전부(대표 12/9 「매출 계산서도 넣고 다 뜨도록 · 거래처 이름별로 · 누르면 그 기간 그 거래처 계산서 다 · 결의서는 확인 표시만」)
//   기존 화면(app.js #814 si · 시온·효돈·CJ 묶음 · 입금 짝·미발행·월 잔액)은 한 글자도 안 바꿈 — 이 파일이 탭 머리 위에 줄 둘(탭·거래처)을 더하고
//   매입에서 시온·효돈·CJ 를 고르면 = 기존 화면 그대로(기존 거래처 단추를 눌러 줌) / 그 밖(전체·다른 거래처·매출) = 기존 몸통을 가리고 이 파일의 목록
//   기간 = 기존 시작일~종료일·‹ › 칸을 같이 씀(window._siState) · 서버 = GET /api/tax-invoices/all(tax-invoices.js · 읽기만 · 관리자)
//   확인 표시 = 서버가 정함(통장 짝 · 우리 입금 기록 짝 · CJ 대조 확인 · 결의서 딱 하나) · 이 화면은 그리기만
(function () {
    'use strict';
    const SHOWN = ['sion', 'hyodon', 'cj'];
    const CHIP_MAX = 8;
    const T = { dir: 'purchase', party: 'all', from: '', to: '', data: null, loading: false, err: '', seq: 0, onlyOpen: false, more: false, q: '', open: {} };
    const $ = (s, r) => (r || document).querySelector(s);
    const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const won = n => (n == null || isNaN(Number(n))) ? '—' : Number(n).toLocaleString('ko-KR');
    const md = d => d ? `${+String(d).slice(5, 7)}/${+String(d).slice(8, 10)}` : '';
    const CONF = {
        out: ['출금 확인', 'ok'], in: ['입금 확인', 'ok'], check: ['대조 확인', 'ok'], report: ['결의서 확인', 'pri'],
        offset: ['수정으로 상쇄', 'mute'], mod: ['수정분', 'mute'], hold: ['보류', 'mute'], man: ['사유 확인', 'ok'], cancel: ['취소', 'mute'],   /* #1404 현금영수증 취소거래(음수) = 확인 전으로 안 셈 · 누름 아님 */
    };
    /* #1403 손 짝 맞추기 — 서버(워커3 · tax-invoices.js) 경로·이름은 여기 한 곳 */
    /* #1407-2 pf·pt = 화면에서 고른 조회 기간(T.from~T.to) → 서버가 후보 기간에 합침(1년을 골랐으면 그 1년의 통장 거래가 후보) */
    const MATCH_API = { cand: (id, q, wide) => { const p = [q ? 'q=' + encodeURIComponent(q) : '', wide ? 'wide=1' : '', /^\d{4}-\d{2}-\d{2}$/.test(T.from) && /^\d{4}-\d{2}-\d{2}$/.test(T.to) ? 'pf=' + T.from + '&pt=' + T.to : ''].filter(Boolean); return `/api/tax-invoices/${id}/bank-candidates` + (p.length ? '?' + p.join('&') : ''); }, save: id => `/api/tax-invoices/${id}/match`, undo: id => `/api/tax-invoices/${id}/match` };
    const REASONS = [['settle_fee', '정산에서 빼고 받음'], ['card', '카드·자동결제'], ['etc', '그 밖']];
    const reasonText = k => (REASONS.find(x => x[0] === k) || [k, k ? '사유 확인' : ''])[1];
    const MAN_LABEL = { settle_fee: '상계 확인', card: '카드 확인', etc: '확인' };   /* 사유 확인 알약 글(총괄 지시) */
    const confLabel = c => c.k === 'man' ? [MAN_LABEL[c.reason] || '확인', 'ok'] : CONF[c.k];
    const canMatch = r => r.status !== 'hold' && !r.parent_id && (!confOf(r) || r.confirm.by === 'manual');
    const confOf = r => r.confirm && CONF[r.confirm.k] ? r.confirm : null;
    const kindText = r => {
        if (r.kind === 'cash') return ['현금영수증', ''];   /* #1404 매입 현금영수증(taxation 없음) */
        const tx = r.taxation === 'TAX_FREE' || (!r.taxation && r.kind === 'free') ? ['계산서', '면세'] : r.taxation === 'TAX_ZERO' ? ['세금계산서', '영세'] : r.taxation === 'NORMAL' || r.kind === 'tax' ? ['세금계산서', '과세'] : ['계산서', ''];
        return tx;
    };
    const st = () => window._siState || {};
    const inParty = r => T.party === 'all' || r.party_key === T.party || (r.sub_key != null && r.sub_key === T.party);   /* #1405 묶음 안 다른 사업자 알약 = sub_key */
    const oldMode = () => T.dir === 'purchase' && SHOWN.includes(T.party);
    const qNorm = () => T.q.trim().replace(/\s/g, '').toLowerCase();
    const rowHit = (r, q) => {
        if (!q) return true;
        const d = q.replace(/[^0-9]/g, '');
        const t = [r.party_name, r.item_summary, r.memo].map(x => String(x || '').replace(/\s/g, '').toLowerCase()).join('|');
        return t.includes(q) || (d.length >= 3 && (String(r.approval_no || '').includes(d) || String(r.party_bizno || '').replace(/\D/g, '').includes(d) || String(Math.abs(r.total_amount || 0)) === d || String(Math.abs(r.supply_amount || 0)) === d));
    };
    const visibleRows = () => {
        const d = T.data; if (!d) return [];
        const q = qNorm();
        return d.rows.filter(r => inParty(r) && (!T.onlyOpen || (!confOf(r) && r.status !== 'hold')) && rowHit(r, q));
    };

    function mount() {
        const root = document.getElementById('settlement-invoice');
        if (!root || !root.dataset.si || root.dataset.ta) return false;
        const head = root.querySelector('.si-head'); if (!head) return false;
        root.dataset.ta = '1';
        const bar = document.createElement('div');
        bar.className = 'card ta-bar'; bar.id = 'ta-bar';
        bar.innerHTML = `<div class="ta-tabs" role="tablist" aria-label="매입 · 매출">
                <button type="button" role="tab" class="ta-tab" data-ta="dir" data-v="purchase" aria-selected="true">매입현황</button>
                <button type="button" role="tab" class="ta-tab" data-ta="dir" data-v="sales" aria-selected="false">매출현황</button>
            </div>
            <div class="ta-prow"><div class="ta-chips" id="ta-chips" role="group" aria-label="거래처"></div></div>`;
        root.insertBefore(bar, head);
        const body = document.createElement('div');
        body.id = 'ta-body'; body.className = 'ta-body'; body.setAttribute('aria-live', 'polite');
        head.insertAdjacentElement('afterend', body);
        bar.addEventListener('click', onClick);
        body.addEventListener('click', onClick);
        bar.addEventListener('input', e => { if (e.target.id === 'ta-pq') { T.q = e.target.value; draw(); } });
        root.addEventListener('click', e => { const b = e.target.closest('[data-si]'); if (b && /^(prev|next|go)$/.test(b.dataset.si)) setTimeout(syncPeriod, 0); }, false);
        root.addEventListener('change', e => { if (e.target.id === 'si-from' || e.target.id === 'si-to') setTimeout(syncPeriod, 0); });
        applyMode();
        syncPeriod(true);
        return true;
    }
    function syncPeriod(force) {
        const s = st();
        if (!s.from || !s.to || s.from > s.to) return;
        if (!force && s.from === T.from && s.to === T.to) return;
        T.from = s.from; T.to = s.to;
        if (oldMode()) { T.stale = true; drawChips(); return; }   /* 시온·효돈·CJ 기존 화면을 보는 중 = 새 목록은 안 부름(돌아올 때 부름 · 점검 ③) */
        load();
    }
    const go = () => { if (!oldMode() && T.stale) load(); else draw(); };
    async function load() {
        const my = ++T.seq;
        T.stale = false; T.loading = true; T.err = ''; draw();
        try {
            const r = await api(`/api/tax-invoices/all?dir=${T.dir}&from=${T.from}&to=${T.to}`);
            if (my !== T.seq) return;
            T.data = { rows: Array.isArray(r.rows) ? r.rows : [], parties: Array.isArray(r.parties) ? r.parties : [], totals: r.totals || {}, more: !!r.more };
            if (T.party !== 'all' && !T.data.parties.some(p => p.key === T.party)) T.party = 'all';
        } catch (e) { if (my !== T.seq) return; T.data = null; T.err = e && e.message ? e.message : '불러오지 못했어요'; }
        T.loading = false; draw();
        if (T.refocus) { const id = T.refocus; T.refocus = ''; const b = document.querySelector(`#ta-body tr[data-id="${CSS.escape(id)}"] [data-ta="match"], #ta-body tr[data-id="${CSS.escape(id)}"] .ta-cf`); if (b) { if (!b.matches('button')) b.setAttribute('tabindex', '-1'); b.focus({ preventScroll: true }); } }
    }
    function applyMode() {
        const root = document.getElementById('settlement-invoice'); if (!root) return;
        const old = oldMode();
        root.classList.toggle('ta-new', !old);
        document.querySelectorAll('#ta-bar .ta-tab').forEach(b => { const on = b.dataset.v === T.dir; b.setAttribute('aria-selected', String(on)); b.classList.toggle('on', on); b.tabIndex = on ? 0 : -1; });
        if (old) {
            const s = st();
            if (s.group !== T.party) { const ob = root.querySelector(`#si-groups [data-si="group"][data-v="${T.party}"]`); if (ob) ob.click(); }
        }
    }
    function drawChips(keepFocus) {
        const box = document.getElementById('ta-chips'); if (!box) return;
        const ps = T.data ? T.data.parties : (T.dir === 'purchase' ? SHOWN.map(k => ({ key: k, name: { sion: '시온(조천감귤농협)', hyodon: '효돈농협유통', cj: 'CJ대한통운(택배비)' }[k], count: 0, fixed: true })) : []);
        const total = T.data ? T.data.rows.length : 0;
        const q = T.q.trim().replace(/\s/g, '').toLowerCase();
        const rowKeys = q && T.data ? new Set(T.data.rows.filter(r => rowHit(r, q)).flatMap(r => r.sub_key ? [r.party_key, r.sub_key] : [r.party_key])) : null;
        const hit = p => !q || p.key === T.party || String(p.name).replace(/\s/g, '').toLowerCase().includes(q) || String(p.bizno || '').replace(/\D/g, '').includes(q.replace(/\D/g, '') || '\u0000') || (rowKeys && rowKeys.has(p.key));
        let list = ps.filter(hit);
        const cut = !q && !T.more && list.length > CHIP_MAX;
        if (cut) { const sel = list.find(p => p.key === T.party); list = list.slice(0, CHIP_MAX); if (sel && !list.includes(sel)) list.push(sel); }
        const chip = (k, name, n, fixed) => `<button type="button" class="ta-chip${T.party === k ? ' on' : ''}${fixed ? ' ta-fixed ta-c-' + esc(k) : ''}" data-ta="party" data-v="${esc(k)}" aria-pressed="${T.party === k}"><span class="ta-cn">${esc(name)}</span>${T.stale ? '' : `<b class="ta-cc">${n}</b>`}</button>`;   /* 기간을 바꾼 뒤 아직 안 부른 숫자는 감춤 */
        let html = chip('all', '전체', total, false) + list.map(p => chip(p.key, p.name, p.count, p.fixed)).join('');
        if (cut) html += `<button type="button" class="ta-more" data-ta="more" aria-expanded="false">더 보기 <b>${ps.length - CHIP_MAX}</b></button>`;
        else if (T.more && !q && ps.length > CHIP_MAX) html += `<button type="button" class="ta-more" data-ta="more" aria-expanded="true">접기</button>`;
        if (q && !list.length) html += `<span class="ta-none">「${esc(T.q.trim())}」 찾은 것 없음</span>`;
        box.innerHTML = html;
        const prow = box.parentElement;
        let qi = document.getElementById('ta-pq');
        /* 찾기 칸 = 새 목록 화면이면 늘(점검 ④ · 옛 「3곳 합친 전체 찾기」 대신) · 거래처 알약 + 목록 줄(이름·품목·메모·승인번호·사업자번호·금액) 함께 거름 */
        if (!oldMode()) {
            if (!qi) { prow.insertAdjacentHTML('beforeend', `<label class="ta-pqw"><span class="ta-sr">거래처·품목 찾기</span><input type="search" id="ta-pq" class="ta-pq" placeholder="거래처·품목·금액 찾기" autocomplete="off"></label>`); qi = document.getElementById('ta-pq'); qi.value = T.q; }
        } else if (qi) { qi.parentElement.remove(); T.q = ''; }
        if (keepFocus && qi) qi.focus();
    }
    function draw() {
        drawChips(false);
        applyMode();
        const body = document.getElementById('ta-body'); if (!body) return;
        if (oldMode()) { body.innerHTML = ''; return; }
        const s = st();
        if (s.from && s.to && s.from > s.to) { body.innerHTML = ''; return; }
        if (T.loading && !T.data) { body.innerHTML = `<div class="card ta-card"><div class="skel-line"></div><div class="skel-line"></div><div class="skel-line"></div></div>`; return; }
        if (T.err) { body.innerHTML = `<div class="card ta-card"><p class="ta-empty">계산서를 불러오지 못했어요 — ${esc(T.err)} <button type="button" class="btn-outline ta-btn" data-ta="reload">다시 불러오기</button></p></div>`; return; }
        if (!T.data) { body.innerHTML = ''; return; }
        const all = T.data.rows.filter(inParty);
        const rows = visibleRows();
        const live = all.filter(r => r.status !== 'hold');
        const sum = live.reduce((a, r) => a + (r.total_amount || 0), 0), sup = live.reduce((a, r) => a + (r.supply_amount || 0), 0), vat = live.reduce((a, r) => a + (r.vat_amount || 0), 0);
        const nOpen = all.filter(r => !confOf(r) && r.status !== 'hold').length;
        const p = T.party === 'all' ? null : T.data.parties.find(x => x.key === T.party);
        const ttl = (p ? p.name : (T.dir === 'sales' ? '매출 계산서 전체' : '매입 계산서 전체'));
        const head = `<div class="ta-sum">
                <div class="ta-sh"><h3 class="ta-st">${esc(ttl)}</h3>${p && p.bizno ? `<span class="ta-biz">${esc(p.bizno)}</span>` : ''}</div>
                <div class="ta-nums">
                    <div class="ta-n ta-nmain"><span class="ta-nl">합계</span><span class="ta-nv">${won(sum)}<small>원</small></span></div>
                    <div class="ta-n"><span class="ta-nl">건수</span><span class="ta-nv2">${all.length}<small>건</small></span></div>
                    <div class="ta-n"><span class="ta-nl">공급가액 · 세액</span><span class="ta-nv3">${won(sup)} · ${won(vat)}</span></div>
                </div>
                <div class="ta-tools">
                    <button type="button" class="ta-open${T.onlyOpen ? ' on' : ''}" data-ta="only" aria-pressed="${T.onlyOpen}">확인 전만 <b>${nOpen}</b></button>
                    <button type="button" class="btn-outline ta-btn" data-ta="xlsx"${rows.length ? '' : ' disabled'}>엑셀 내려받기</button>
                </div>
                ${T.data.more ? '<p class="ta-note">이 기간이 너무 길어 앞 2,000건만 보여요 — 기간을 줄여 주세요.</p>' : ''}
            </div>`;
        if (!rows.length) {
            const why = qNorm() && all.length ? '「' + T.q.trim() + '」 에 맞는 계산서가 없어요.'   /* 아래 esc(why) 로 나감 */
                : T.onlyOpen && all.length ? '확인 전 계산서가 없어요 — 모두 확인 표시가 붙었어요.'
                : T.dir === 'sales' ? '이 기간 매출 계산서가 없어요. 매출 계산서는 클로브에서 받아 오면 여기에 떠요.'
                : `이 기간 ${p ? '이 거래처 ' : ''}매입 계산서가 없어요.`;
            body.innerHTML = `<div class="card ta-card">${head}<p class="ta-empty">${esc(why)}</p></div>`; return;
        }
        const showParty = T.party === 'all';
        const ids = new Set(rows.map(r => r.id));
        const kidsOf = new Map();
        for (const r of rows) if (r.parent_id && ids.has(r.parent_id)) (kidsOf.get(r.parent_id) || kidsOf.set(r.parent_id, []).get(r.parent_id)).push(r);
        const top = rows.filter(r => !(r.parent_id && ids.has(r.parent_id)));
        const months = [];
        for (const r of top) { const m = String(r.issue_date || '').slice(0, 7); let g = months[months.length - 1]; if (!g || g.m !== m) months.push(g = { m, list: [] }); g.list.push(r); }
        const rowHtml = (r, kid) => {
            const [kn, tx] = kindText(r), c = confOf(r), ks = kidsOf.get(r.id) || [], openK = !!T.open[r.id];
            const cl = c ? confLabel(c) : ['확인 전', 'none'];
            const ctitle = c && c.by === 'manual' ? ` title="${esc('손으로 확인' + (c.reason ? ' · ' + reasonText(c.reason) : '') + (c.on ? ' · ' + c.on : ''))}"` : c && c.on ? ` title="${esc((c.by === 'pay' ? '우리 입금 기록 ' : c.by === 'bank' ? '통장 ' : '') + c.on)}"` : '';
            const pillHtml = canMatch(r) && !kid
                ? `<button type="button" class="ta-cf ta-cfb cf-${cl[1]}" data-ta="match" data-v="${esc(r.id)}"${ctitle} aria-haspopup="dialog" aria-label="${esc(cl[0] + ' — ' + (c ? '짝 보기·되돌리기' : '통장 거래와 짝 맞추기'))}">${esc(cl[0])}</button>`
                : `<span class="ta-cf cf-${cl[1]}"${ctitle}>${esc(cl[0])}</span>`;
            return `<tr class="${kid ? 'ta-kid' : ''}${r.status === 'hold' ? ' ta-hold' : ''}" data-id="${esc(r.id)}">
                <td class="ta-c-day" data-label="작성일">${esc(md(r.issue_date))}</td>
                ${showParty ? `<td class="ta-c-party" data-label="거래처">${esc(r.party_name)}</td>` : ''}
                <td class="ta-c-kind" data-label="종류"><span class="ta-kind">${kid ? '↳ ' : ''}${esc(kn)}</span>${tx ? `<span class="ta-tx">${esc(tx)}</span>` : ''}${r.kind === 'modify' ? '<span class="ta-tag t-mod">수정</span>' : ''}${ks.length ? `<button type="button" class="ta-fold" data-ta="fold" data-v="${esc(r.id)}" aria-expanded="${openK}">수정 ${ks.length}건 ${openK ? '접기' : '보기'}</button>` : ''}</td>
                <td class="ta-c-item" data-label="품목">${esc(r.item_summary || '')}</td>
                <td class="ta-c-num" data-label="공급가액">${won(r.supply_amount)}</td>
                <td class="ta-c-num" data-label="세액">${won(r.vat_amount)}</td>
                <td class="ta-c-num ta-c-tot" data-label="합계">${won(r.total_amount)}</td>
                <td class="ta-c-conf" data-label="확인">${pillHtml}</td></tr>`;
        };
        const cols = showParty ? 8 : 7;
        const tb = months.map(g => {
            const gl = g.list.concat(...g.list.map(r => kidsOf.get(r.id) || [])).filter(r => r.status !== 'hold');
            const gs = gl.reduce((a, r) => a + (r.total_amount || 0), 0);
            const mh = `<tr class="ta-mh"><th colspan="${cols}" scope="rowgroup"><span class="ta-mm">${g.m ? +g.m.slice(5, 7) + '월' : '날짜 없음'}</span><span class="ta-ms">${g.list.length}건 · 소계 <b>${won(gs)}</b>원</span></th></tr>`;
            return mh + g.list.map(r => rowHtml(r, false) + (T.open[r.id] ? (kidsOf.get(r.id) || []).map(k => rowHtml(k, true)).join('') : '')).join('');
        }).join('');
        body.innerHTML = `<div class="card ta-card">${head}
            <div class="table-scroll-wrapper ta-tw"><table class="data-table ta-table"><thead><tr><th class="ta-c-day">작성일</th>${showParty ? '<th class="ta-c-party">거래처</th>' : ''}<th class="ta-c-kind">종류</th><th class="ta-c-item">품목</th><th class="ta-c-num">공급가액</th><th class="ta-c-num">세액</th><th class="ta-c-num">합계</th><th class="ta-c-conf">확인</th></tr></thead><tbody>${tb}</tbody></table></div></div>`;
    }
    function xlsx() {
        if (typeof XLSX === 'undefined') { showToast('엑셀 도구를 불러오지 못했어요 — 새로고침 뒤 다시', 'error'); return; }
        const rows = visibleRows();
        const aoa = [['작성일', '거래처', '사업자번호', '종류', '과세', '수정', '품목', '공급가액', '세액', '합계', '확인', '승인번호']];
        for (const r of rows) { const [kn, tx] = kindText(r), c = confOf(r); aoa.push([r.issue_date || '', r.party_name || '', r.party_bizno || '', kn, tx, r.kind === 'modify' ? '수정' : '', r.item_summary || '', r.supply_amount, r.vat_amount, r.total_amount, c ? confLabel(c)[0] : '확인 전', r.approval_no || '']); }
        const wb = XLSX.utils.book_new(), ws = XLSX.utils.aoa_to_sheet(aoa);
        ws['!cols'] = [{ wch: 11 }, { wch: 24 }, { wch: 13 }, { wch: 10 }, { wch: 6 }, { wch: 5 }, { wch: 24 }, { wch: 12 }, { wch: 10 }, { wch: 12 }, { wch: 12 }, { wch: 28 }];
        XLSX.utils.book_append_sheet(wb, ws, T.dir === 'sales' ? '매출' : '매입');
        const p = T.party === 'all' ? null : (T.data.parties.find(x => x.key === T.party) || {});
        const nm = (T.dir === 'sales' ? '매출현황' : '매입현황') + (p ? '_' + String(p.name || '').replace(/[\\/:*?"<>|]/g, '').slice(0, 30) : '') + `_${T.from}_${T.to}.xlsx`;
        XLSX.writeFile(wb, nm);
    }
    /* ===== #1403 짝 맞추기 판(대표 12/9 「확인 전 눌러서 입금내역과 매칭 · 매칭하면 확인된 걸로 · 수수료는 네이버가 빼고 줘서」) =====
       판 = 기존 .modal-overlay/.modal 꼴 · 640 이하 = 아래에서 올라오는 판 · 닫기 = × · 닫기 단추 · 바깥 · Esc · 폰 뒤로가기
       뒤로가기 = app.js #678 공통 창 기록(akmM)이 .modal-overlay 를 알아서 맡음(폰 뒤로가기 → 이 판의 × 를 누름) · 이 파일은 기록을 만지지 않음 */
    const M = { ov: null, row: null, data: null, err: '', loading: false, pick: new Set(), mode: 'tx', reason: '', memo: '', busy: false, seq: 0, ret: null, edit: false, drawn: false };
    function mOpen(r, btn) {
        if (M.ov) mClose();
        M.row = r; M.data = null; M.err = ''; M.pick = new Set(); M.mode = 'tx'; M.reason = ''; M.memo = ''; M.busy = false; M.ret = btn || null; M.q = ''; M.wide = false; M.all = false; M.grpOn = false; clearTimeout(M.qt);
        const ov = document.createElement('div');
        ov.className = 'modal-overlay ta-mo';
        ov.innerHTML = `<div class="modal ta-mm" role="dialog" aria-modal="true" aria-labelledby="ta-mt"><button class="modal-close ta-mx" type="button" aria-label="닫기">×</button><div class="ta-mbody"></div></div>`;
        ov.addEventListener('click', mClick); ov.addEventListener('change', mChange); ov.addEventListener('input', mInput);
        document.body.appendChild(ov); M.ov = ov;
        window.addEventListener('keydown', mKey, true);   /* window 가 먼저 = app.js 공통 Esc(document) 보다 앞에서 찾기 칸 Esc 를 가로챔 */
        mLoad();
    }
    function mClose() {
        if (!M.ov) return;
        M.ov.remove(); M.ov = null; M.seq++; clearTimeout(M.qt);
        window.removeEventListener('keydown', mKey, true);
        const back = M.ret && document.body.contains(M.ret) ? M.ret : (M.row ? document.querySelector(`#ta-body [data-ta="match"][data-v="${CSS.escape(String(M.row.id))}"]`) : null);
        if (back) back.focus({ preventScroll: true });
    }
    function mKey(e) {
        if (e.key !== 'Escape' || !M.ov) return;
        if (e.target && e.target.classList && e.target.classList.contains('ta-mq') && e.target.value) { e.preventDefault(); e.stopPropagation(); e.target.value = ''; M.q = ''; clearTimeout(M.qt); mLoad(true); return; }   /* 찾기 칸에 글이 있으면 Esc = 글만 지움 */
        const cal = document.querySelector('.akm-cal'); if (cal && cal.style.display !== 'none') return;
        e.preventDefault(); e.stopPropagation(); mClose();
    }
    async function mLoad(again) {   /* again = 판 안 찾기·기간 넓히기로 다시 부름(고른 것·모드 유지 · 목록은 그대로 두고 「찾는 중」만) */
        const my = ++M.seq; M.loading = true; M.err = '';
        const keep = mFocusKeep(); mDraw(keep);
        try {
            const d = await api(MATCH_API.cand(M.row.id, M.q.trim(), M.wide));
            if (my !== M.seq) return;
            const prev = M.data ? M.data.cands : [];
            const cands = Array.isArray(d.candidates) ? d.candidates : [];
            for (const c of prev) if (M.pick.has(c.tx_id) && !cands.some(x => x.tx_id === c.tx_id)) cands.push(Object.assign({}, c, { _kept: true }));   /* 고른 거래는 찾기로 좁혀도 남김 */
            M.data = { inv: d.invoice || {}, cands, more: !!d.more, match: d.match || null, window: d.window || null, split: d.split && Array.isArray(d.split.tx_ids) ? d.split : null };
            if (!again) {
                for (const c of M.data.cands) if (M.data.match && (M.data.match.tx_ids || []).includes(c.tx_id)) M.pick.add(c.tx_id);
                if (M.data.match && M.data.match.reason) { M.mode = 'reason'; M.reason = M.data.match.reason; M.memo = M.data.match.memo || ''; }
            }
        } catch (e) { if (my !== M.seq) return; M.err = e && e.message ? e.message : '불러오지 못했어요'; }
        M.loading = false; mDraw(mFocusKeep());
    }
    function mFocusKeep() {   /* 다시 그릴 때 포커스·글자 자리 이어 가기(판 안 찾기 칸) */
        const a = document.activeElement;
        if (!M.ov || !a || !M.ov.contains(a)) return null;
        if (a.classList.contains('ta-mq')) return { sel: '.ta-mq', pos: a.selectionStart };
        if (a.dataset && a.dataset.tm) return { sel: `[data-tm="${a.dataset.tm}"]` };
        return null;
    }
    /* 묶음 힌트 = 후보 줄의 group(이 거래 금액 = 같은 거래처 확인 전 계산서 묶음 합 · 워커3 서버) · 서버 순서상 맨 앞 묶음 하나만 */
    function mGroup() {
        const d = M.data; if (!d) return null;
        const g = (d.cands.find(c => c.group) || {}).group || null;
        if (!g || !Array.isArray(g.invoice_ids) || g.invoice_ids.length < 2) return null;
        const tx = g.tx_id != null ? g.tx_id : (d.cands.find(c => c.group === g) || {}).tx_id;
        const all = T.data ? T.data.rows : [];
        const invs = (Array.isArray(g.invoices) && g.invoices.length ? g.invoices : g.invoice_ids.map(id => { const r = all.find(x => x.id === id); return r ? { id, issue_date: r.issue_date, total_amount: r.total_amount } : { id, issue_date: '', total_amount: null }; }));
        return { tx, ids: g.invoice_ids.map(Number), sum: g.sum, invs };
    }
    const amtDiff = (c, total) => { const df = c.diff != null ? Number(c.diff) : Number(c.amount || 0) - Number(total || 0); const pct = c.diff_pct != null ? Number(c.diff_pct) : (total ? Math.round(df / Number(total) * 1000) / 10 : null); return { df, pct }; };
    const sgn = n => (n > 0 ? '+' : n < 0 ? '−' : '');
    const STRONG_MAX = 10;
    const isSales = () => (M.data && M.data.inv.direction === 'sales') || (M.row && M.row.direction === 'sales');
    function mDraw(focusSel) {
        if (!M.ov) return;
        const box = M.ov.querySelector('.ta-mbody'), r = M.row, inv = (M.data && M.data.inv) || {};
        const sales = isSales(), flow = sales ? '입금' : '출금';
        const total = inv.total_amount != null ? inv.total_amount : r.total_amount;
        const head = `<h3 class="ta-mt" id="ta-mt">통장 거래와 짝 맞추기</h3>
            <div class="ta-mhd"><b class="ta-mpn">${esc(inv.party_name || r.party_name || '')}</b><span class="ta-mmeta">${esc(sales ? '매출' : '매입')} · 작성일 ${esc(inv.issue_date || r.issue_date || '')}</span><span class="ta-mtot">합계 <b>${won(total)}</b>원</span></div>`;
        if (M.loading && !M.data) { box.innerHTML = head + '<div class="ta-mload"><div class="skel-line"></div><div class="skel-line"></div><div class="skel-line"></div></div>'; return; }
        if (M.err && !M.data) { box.innerHTML = head + `<p class="ta-empty">통장 거래를 불러오지 못했어요 — ${esc(M.err)}</p><div class="ta-mfoot"><button type="button" class="btn-outline ta-btn" data-tm="close">닫기</button><button type="button" class="btn-outline ta-btn" data-tm="reload">다시 불러오기</button></div>`; return; }
        const d = M.data, mt = d.match;
        /* 이미 손으로 확인한 줄 = 무엇과 짝인지 + 되돌리기 */
        if (mt && !M.edit) {
            const txs = Array.isArray(mt.txs) ? mt.txs : [];
            const sumT = txs.reduce((a, t) => a + Number(t.amount || 0), 0);
            /* #1456 같은 통장 거래로 함께 확인한 계산서(mates · 서버 #1456) = 작은 목록 + 묶음 합계 ↔ 통장 합계 · 얽힘(mates_clean false)이면 비교 글 없이 목록만 · 없으면 종전 */
            const mates = txs.length && Array.isArray(mt.mates) ? mt.mates.filter(v => v && v.id !== r.id) : [];
            let mhtml = '', dline = mDiffText(sumT, total, flow);
            if (mates.length) {
                const all = [{ id: r.id, issue_date: inv.issue_date || r.issue_date || '', total_amount: total }].concat(mates).sort((a, b) => (String(a.issue_date) < String(b.issue_date) ? -1 : String(a.issue_date) > String(b.issue_date) ? 1 : a.id - b.id));
                const sumI = all.reduce((a, v) => a + Number(v.total_amount || 0), 0);
                mhtml = `<div class="ta-mgrp ta-mmates"><p class="ta-mglab" style="cursor:default;min-height:0;margin:0">이 계산서와 함께 묶인 계산서 <b>${all.length}건</b></p>
                    <ul class="ta-mginv" style="margin-left:0">${all.map(v => `<li${v.id === r.id ? ' class="me"' : ''}><span>${esc(md(v.issue_date))}${v.id === r.id ? ' (이 계산서)' : ''}</span><span>${won(v.total_amount)}원</span></li>`).join('')}</ul></div>`;
                const amtOk = all.every(v => v.total_amount != null && v.total_amount !== '' && isFinite(Number(v.total_amount)));   /* 합계 빈 계산서가 있으면 얽힘과 같게 = 목록만 */
                dline = mt.mates_clean !== true || !amtOk ? '' : sumI === sumT ? `계산서 ${all.length}건 합계 <b>${won(sumI)}</b>원 = 통장 ${esc(flow)} ${txs.length}건 합계와 같아요`
                    : `계산서 ${all.length}건 합계 <b>${won(sumI)}</b>원 · 통장 ${esc(flow)} ${txs.length}건 합계 <b>${won(sumT)}</b>원 · ${mDiffText(sumT, sumI, flow)}`;
            }
            const what = txs.length
                ? `<ul class="ta-mlist ta-mdone">${txs.map(t => `<li class="ta-mli"><span class="ta-mday">${esc(md(t.date))}</span><span class="ta-mmemo">${esc(t.memo || '')}</span><span class="ta-mamt">${won(t.amount)}</span></li>`).join('')}</ul>
                   ${mhtml}${dline ? `<p class="ta-mdiff">${dline}</p>` : ''}`
                : `<p class="ta-mwhy">통장 거래 없이 확인 · <b>${esc(reasonText(mt.reason))}</b>${mt.memo ? ` — ${esc(mt.memo)}` : ''}</p>`;
            box.innerHTML = head + `<p class="ta-msub">${txs.length ? `이 계산서는 아래 통장 ${esc(flow)} ${txs.length}건과 짝이에요.` : '이 계산서는 사유를 남겨 확인했어요.'}</p>${what}
                <p class="ta-mby">${esc([mt.by_name, mt.at ? String(mt.at).slice(0, 10) : ''].filter(Boolean).join(' · '))}</p>
                ${M.err ? `<p class="ta-merr" role="alert">${esc(M.err)}</p>` : ''}
                <div class="ta-mfoot"><button type="button" class="btn-outline ta-btn" data-tm="close">닫기</button><button type="button" class="btn-outline ta-btn" data-tm="edit">다시 고르기</button><button type="button" class="btn-outline ta-btn ta-mundo" data-tm="undo"${M.busy ? ' disabled' : ''}>되돌리기</button></div>`;
            if (focusSel) { const f = box.querySelector(focusSel); if (f) f.focus({ preventScroll: true }); }
            return;
        }
        const grp = mGroup();
        const isStrong = c => c.same || c.name_hit || (grp && grp.tx === c.tx_id) || !!c.group || !!c.part;   /* #1407-3 나눠 냄 후보도 강한 줄(서버 순서 그대로) */
        const cands = d.cands.filter(isStrong).concat(d.cands.filter(c => !isStrong(c)));   /* 줄 순서 = 서버 순서(금액 같음 → 묶음 → 이름 → 금액 차이) · 강한 줄을 앞으로만 · 고르는 사이 순서는 안 바뀜 */
        const picked = cands.filter(c => M.pick.has(c.tx_id)), sumP = picked.reduce((a, c) => a + Number(c.amount || 0), 0);
        /* #1456 묶음 [함께 확인]이 켜져 있으면 견줄 값 = 묶음 합계(grp.sum) · 저장 단추 글 = 계산서 n건 · 끄거나 sum 이 없으면 종전 그대로 */
        const gSave = M.mode === 'tx' && M.grpOn && grp ? grp : null;
        const hasAmt = v => v != null && v !== '' && isFinite(Number(v));
        /* 묶음 안 계산서 하나라도 합계가 비면(이 계산서 포함) 합계·차이 글을 안 씀 = gOn 없음 · gSave 만(「계산서 n건을 함께 확인해요」) */
        const gOn = gSave && hasAmt(gSave.sum) && hasAmt(total) && gSave.invs.every(v => hasAmt(v.total_amount)) ? gSave : null;
        let mid;
        if (M.mode === 'reason') {
            mid = `<div class="ta-mrs" role="radiogroup" aria-label="확인 사유">${REASONS.map(([k, t]) => `<button type="button" class="ta-mr${M.reason === k ? ' on' : ''}" role="radio" aria-checked="${M.reason === k}" data-tm="reason" data-v="${k}">${esc(t)}</button>`).join('')}</div>
                <label class="ta-mml"><span class="ta-mmlt">메모${M.reason === 'etc' ? ' (꼭 적어 주세요)' : ' (선택)'}</span><input type="text" class="ta-mmemo-in" maxlength="500" value="${esc(M.memo)}" placeholder="${M.reason === 'settle_fee' ? '예: 네이버 정산에서 빼고 받음' : M.reason === 'card' ? '예: 카드 자동결제' : '무엇으로 확인했는지 한 줄'}" autocomplete="off"></label>`;
        } else if (!cands.length) {
            mid = mSearchBar(d) + (M.q.trim() || M.wide ? `<div class="ta-mempty"><p class="ta-mempty-h">「${esc(M.q.trim() || '넓힌 기간')}」에 맞는 통장 거래가 없어요</p><p class="ta-mempty-p">글을 바꾸거나 지워 보세요.${M.loading ? ' 찾는 중…' : ''}</p></div>` : '') + (M.q.trim() || M.wide ? '' : `<div class="ta-mempty"><p class="ta-mempty-h">가져온 통장 거래가 없어요</p><p class="ta-mempty-p">클로브에서 받은 통장 ${esc(flow)} 가운데 이 계산서 무렵 것이 아직 없어요. 통장 거래 없이 확인하려면 아래 「통장 거래 없이 확인」을 눌러 사유를 남겨 주세요.</p></div>`);
        } else {
            const nStrong = cands.filter(isStrong).length, cut = !M.all && !M.q.trim() && cands.length > nStrong + STRONG_MAX;
            const shown = cut ? cands.filter((c, i) => i < nStrong + STRONG_MAX || M.pick.has(c.tx_id)) : cands;   /* 접혀도 고른 줄은 보임 */
            const gsel = grp && grp.ids.filter(id => id !== M.row.id);
            const ghtml = grp ? `<div class="ta-mgrp${M.grpOn ? ' on' : ''}"><label class="ta-mglab"><input type="checkbox" class="ta-mgchk"${M.grpOn ? ' checked' : ''}><span>같은 거래처 계산서 <b>${grp.ids.length}건</b> 합계${grp.sum != null ? ` <b>${won(grp.sum)}</b>원` : ''} = 이 거래와 같아요 · <b>함께 확인</b></span></label>
                    <ul class="ta-mginv">${grp.invs.map(v => `<li${v.id === M.row.id ? ' class="me"' : ''}><span>${esc(md(v.issue_date))}${v.id === M.row.id ? ' (이 계산서)' : ''}</span><span>${won(v.total_amount)}원</span></li>`).join('')}</ul></div>` : '';
            mid = mSearchBar(d) + `<p class="ta-msub">통장 ${esc(flow)} 후보 ${cands.length}건${d.more ? ' · 더 있어요(찾기로 좁혀 보세요)' : ''} · 여러 개 고를 수 있어요${M.loading ? ' · <span class="ta-mbusy">찾는 중…</span>' : ''}</p>
                ${d.split && d.split.tx_ids.filter(i => cands.some(c => c.tx_id === i)).length === d.split.tx_ids.length ? `<p class="ta-msub ta-msplit"><b>「나눠 냄 후보」 ${d.split.tx_ids.length}줄을 함께 고르면 합계와 같아요</b></p>` : ''}
                ${ghtml}
                <ul class="ta-mlist">${shown.map(c => { const on = M.pick.has(c.tx_id), dim = c.used_up && !on;
                    const ad = amtDiff(c, total);
                    const dtx = gSave && gSave.tx === c.tx_id ? '' : ad.df ? `<small class="ta-mdf">${sgn(ad.df)}${won(Math.abs(ad.df))}${ad.pct != null && isFinite(ad.pct) ? ` · ${sgn(ad.pct)}${Math.abs(ad.pct)}%` : ''}</small>` : '';
                    const tags = (c.same ? '<span class="ta-mtag t-same">금액 같음</span>' : '') + ((grp && grp.tx === c.tx_id) || c.group ? '<span class="ta-mtag t-grp">묶음 같음</span>' : '') + (c.name_hit && !c.same ? '<span class="ta-mtag t-name">이름 맞음</span>' : '') + (c.part ? '<span class="ta-mtag t-name t-part">나눠 냄 후보</span>' : '') + (c.used ? `<span class="ta-mtag t-used">${c.used_up ? '다른 계산서와 짝' : '다른 계산서와 일부 짝'}</span>` : '');
                    return `<li class="ta-mli${on ? ' on' : ''}${dim ? ' dim' : ''}"><label class="ta-mlab"><input type="checkbox" class="ta-mchk" data-v="${esc(c.tx_id)}"${on ? ' checked' : ''} aria-label="${esc(md(c.date) + ' ' + (c.memo || '') + ' ' + won(c.amount) + '원')}">
                        <span class="ta-mday">${esc(md(c.date))}${c.time ? `<small>${esc(c.time)}</small>` : ''}</span><span class="ta-mmemo">${esc(c.memo || c.counterparty || '')}${tags}</span><span class="ta-mamt">${won(c.amount)}${dtx}</span></label></li>`; }).join('')}</ul>
                ${cut ? `<button type="button" class="ta-mmore" data-tm="morec">더 보기 <b>${cands.length - shown.length}</b></button>` : ''}
                <p class="ta-mdiff" aria-live="polite">${!picked.length ? '짝이 되는 통장 거래를 골라 주세요.'
                    : gOn ? (Number(sumP) === Number(gOn.sum) ? `계산서 ${gOn.ids.length}건 합계 <b>${won(gOn.sum)}</b>원 = 고른 통장 ${picked.length}건 합계와 같아요`
                        : `계산서 ${gOn.ids.length}건 합계 <b>${won(gOn.sum)}</b>원 · 고른 통장 ${picked.length}건 합계 <b>${won(sumP)}</b>원 · ${mDiffText(sumP, gOn.sum, flow)}`)
                    : gSave ? `계산서 ${gSave.ids.length}건을 함께 확인해요 · 고른 통장 ${picked.length}건 합계 <b>${won(sumP)}</b>원`
                    : `고른 ${picked.length}건 합계 <b>${won(sumP)}</b>원 · ${mDiffText(sumP, total, flow)}`}</p>`;
        }
        const canSave = !M.busy && (M.mode === 'reason' ? (M.reason && (M.reason !== 'etc' || M.memo.trim())) : picked.length > 0);
        box.innerHTML = head + mid + (M.err ? `<p class="ta-merr" role="alert">${esc(M.err)}</p>` : '') + `<div class="ta-mfoot">
                <button type="button" class="btn-outline ta-btn" data-tm="${M.mode === 'reason' ? 'tx' : 'noTx'}">${M.mode === 'reason' ? '통장 거래 고르기' : '통장 거래 없이 확인'}</button>
                <button type="button" class="btn-primary ta-mgo" data-tm="save"${canSave ? '' : ' disabled'}>${M.busy ? '저장 중…' : gSave ? `계산서 ${gSave.ids.length}건 확인으로 표시` : '확인으로 표시'}</button></div>`;
        if (focusSel && typeof focusSel === 'object') { const f = box.querySelector(focusSel.sel); if (f) { f.focus({ preventScroll: true }); if (focusSel.pos != null) { try { f.setSelectionRange(focusSel.pos, focusSel.pos); } catch (_) { /* */ } } } }
        else if (focusSel) { const f = box.querySelector(focusSel); if (f) { f.focus({ preventScroll: true }); if (f.tagName === 'INPUT' && f.type === 'text') { const n = f.value.length; try { f.setSelectionRange(n, n); } catch (_) { /* */ } } } }
        else if (!M.drawn) { const f = box.querySelector('.ta-mchk, .ta-mr, .ta-mgo:not([disabled]), [data-tm="noTx"]'); if (f) f.focus({ preventScroll: true }); }
        M.drawn = true;
    }
    /* 판 기간 글 = 해를 넘으면 두 끝 다 연도(2026/11/20 ~ 2027/2/8) · 같은 해면 종전 꼴 */
    function winText(f, t) {
        const fy = String(f).slice(0, 4), ty = String(t).slice(0, 4);
        if (fy === ty) return `${md(f)} ~ ${md(t)}`;
        const ymd = x => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(x)); return m ? `${m[1]}/${+m[2]}/${+m[3]}` : String(x); };
        return `${ymd(f)} ~ ${ymd(t)}`;
    }
    function mSearchBar(d) {
        const w = d && d.window;
        const fix = !!(w && w.can_wide === false);   /* #1407-2 찾기 중·화면에서 고른 기간이 이미 더 넓음 = 눌러도 기간이 안 바뀜 → 눌 수 없는 꼴(옛 서버 응답엔 칸이 없어 종전 그대로) */
        return `<div class="ta-mqrow"><label class="ta-mqw"><span class="ta-sr">통장 거래 찾기</span><input type="search" class="ta-mq" value="${esc(M.q)}" placeholder="금액·적요 찾기" autocomplete="off" inputmode="search"></label>
            <button type="button" class="ta-mwide${M.wide && !fix ? ' on' : ''}" data-tm="wide" aria-pressed="${M.wide && !fix}"${fix ? ' disabled title="이미 넓은 기간에서 찾고 있어요"' : ''}>${fix ? '넓은 기간' : M.wide ? '기간 넓힘' : '기간 넓혀 보기'}</button></div>${w && w.from && w.to ? `<p class="ta-mwin">${esc(winText(w.from, w.to))} 거래</p>` : ''}`;
    }
    function mDiffText(sumP, total, flow) {
        const df = Number(sumP) - Number(total || 0);
        if (!df) return '계산서 합계와 같아요';
        return df < 0 ? `계산서보다 <b>${won(-df)}</b>원 덜 ${flow === '입금' ? '들어왔어요(수수료를 빼고 받은 경우 그대로 확인해도 돼요)' : '나갔어요'}` : `계산서보다 <b>${won(df)}</b>원 더 ${flow === '입금' ? '들어왔어요' : '나갔어요'}`;
    }
    async function mSave() {
        if (M.busy) return;
        const grp = M.mode === 'tx' && M.grpOn ? mGroup() : null, others = grp ? grp.ids.filter(id => id !== M.row.id) : [];
        const body = M.mode === 'reason' ? { tx_ids: [], reason: M.reason, memo: M.memo.trim() || undefined } : Object.assign({ tx_ids: [...M.pick] }, others.length ? { invoice_ids: others } : {});
        M.busy = true; M.err = ''; mDraw();
        try {
            const res = await api(MATCH_API.save(M.row.id), 'POST', body);
            const r = M.row;
            r.confirm = res && res.confirm ? res.confirm : (M.mode === 'reason' ? { k: 'man', by: 'manual', on: null, reason: M.reason, memo: M.memo } : { k: isSales() ? 'in' : 'out', by: 'manual', on: null, reason: null });
            for (const id of others) { const o = T.data && T.data.rows.find(x => x.id === id); if (o) o.confirm = (res && res.confirms && res.confirms[id]) || Object.assign({}, r.confirm); }   /* 묶음으로 같이 확인된 계산서 */
            M.busy = false; mClose(); draw();
            try { showToast('확인으로 표시했어요', 'success'); } catch (_) { /* */ }
            const b = document.querySelector(`#ta-body [data-ta="match"][data-v="${CSS.escape(String(r.id))}"]`) || document.querySelector('#ta-body [data-ta="only"]'); if (b) b.focus({ preventScroll: true });
        } catch (e) { M.busy = false; M.err = '저장하지 못했어요 — ' + (e && e.message ? e.message : '다시 해 주세요'); mDraw('.ta-mgo'); }
    }
    async function mUndo() {
        if (M.busy) return;
        M.busy = true; M.err = ''; mDraw();
        try {
            await api(MATCH_API.undo(M.row.id), 'DELETE');
            const r = M.row; r.confirm = null;
            M.busy = false; mClose(); draw();
            try { showToast('확인 표시를 되돌렸어요', 'success'); } catch (_) { /* */ }
            T.refocus = String(r.id); load();   /* 손 짝 밑에 통장 자동 짝 등이 있었으면 서버 값으로 다시(그 줄로 포커스) */
        } catch (e) { M.busy = false; M.err = '되돌리지 못했어요 — ' + (e && e.message ? e.message : '다시 해 주세요'); mDraw('.ta-mundo'); }
    }
    function mClick(e) {
        if (e.target === M.ov || e.target.closest('.ta-mx')) { mClose(); return; }
        const b = e.target.closest('[data-tm]'); if (!b || b.disabled) return;
        const k = b.dataset.tm;
        if (k === 'close') mClose();
        else if (k === 'reload') mLoad();
        else if (k === 'noTx') { M.mode = 'reason'; M.err = ''; mDraw('.ta-mr'); }
        else if (k === 'tx') { M.mode = 'tx'; M.err = ''; mDraw('[data-tm="noTx"]'); }
        else if (k === 'reason') { M.reason = b.dataset.v; mDraw(`.ta-mr[data-v="${b.dataset.v}"]`); }
        else if (k === 'save') mSave();
        else if (k === 'undo') mUndo();
        else if (k === 'edit') { M.edit = true; M.err = ''; mDraw(); }
        else if (k === 'morec') { M.all = true; mDraw('.ta-mli .ta-mchk'); }
        else if (k === 'wide') { M.wide = !M.wide; mLoad(true); }
    }
    function mChange(e) {
        if (e.target.classList.contains('ta-mgchk')) {
            const g = mGroup(); M.grpOn = e.target.checked;
            if (g && g.tx != null) { if (M.grpOn) M.pick.add(g.tx); }   /* 묶음 켜면 그 거래도 고름(끌 때는 사람이 고른 것 그대로) */
            mDraw('.ta-mgchk'); return;
        }
        if (!e.target.classList.contains('ta-mchk')) return;
        const v = e.target.dataset.v, c = M.data && M.data.cands.find(x => String(x.tx_id) === v);
        if (!c) return;
        if (e.target.checked) M.pick.add(c.tx_id); else M.pick.delete(c.tx_id);
        mDraw(`.ta-mchk[data-v="${CSS.escape(v)}"]`);
    }
    function mInput(e) {
        if (e.target.classList.contains('ta-mq')) { M.q = e.target.value; clearTimeout(M.qt); M.qt = setTimeout(() => { if (M.ov) mLoad(true); }, 300); return; }   /* 치고 0.3초 뒤 서버 찾기 · 치는 중 다시 그리지 않음 */
        if (!e.target.classList.contains('ta-mmemo-in')) return;
        M.memo = e.target.value;   /* 치는 중 칸을 다시 그리지 않음 — 단추 막힘만 바꿈 */
        const go = M.ov.querySelector('.ta-mgo'); if (go) go.disabled = !(M.reason && (M.reason !== 'etc' || M.memo.trim()));
    }
    function onClick(e) {
        const b = e.target.closest('[data-ta]'); if (!b) return;
        const k = b.dataset.ta;
        if (k === 'dir') { if (T.dir === b.dataset.v) return; T.dir = b.dataset.v; T.party = 'all'; T.data = null; T.onlyOpen = false; T.more = false; T.q = ''; T.open = {}; const qi = document.getElementById('ta-pq'); if (qi) qi.value = ''; load(); }
        else if (k === 'party') { T.party = b.dataset.v; T.open = {}; go(); const nb = document.querySelector(`#ta-chips [data-v="${CSS.escape(T.party)}"]`); if (nb) nb.focus({ preventScroll: true }); }
        else if (k === 'more') { T.more = !T.more; drawChips(false); }
        else if (k === 'only') { T.onlyOpen = !T.onlyOpen; draw(); const nb = document.querySelector('#ta-body [data-ta="only"]'); if (nb) nb.focus({ preventScroll: true }); }
        else if (k === 'fold') { T.open[b.dataset.v] = !T.open[b.dataset.v]; draw(); const nb = document.querySelector(`#ta-body [data-ta="fold"][data-v="${CSS.escape(b.dataset.v)}"]`); if (nb) nb.focus({ preventScroll: true }); }
        else if (k === 'xlsx') xlsx();
        else if (k === 'match') { const r = T.data && T.data.rows.find(x => String(x.id) === b.dataset.v); if (r && canMatch(r)) { M.edit = false; M.drawn = false; mOpen(r, b); } }
        else if (k === 'reload') load();
    }
    function hook() {
        if (typeof window.siOpen !== 'function' || window.siOpen._ta) return false;
        const orig = window.siOpen;
        const wrapped = function () { const r = orig.apply(this, arguments); try { mount(); } catch (e) { console.error('[#1402 계산서 전체]', e && e.message); } return r; };
        wrapped._ta = true; window.siOpen = wrapped;
        return true;
    }
    if (!hook()) document.addEventListener('DOMContentLoaded', hook);
    window._taState = T;   /* 검증용 */
})();
