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
        offset: ['수정으로 상쇄', 'mute'], mod: ['수정분', 'mute'], hold: ['보류', 'mute'],
    };
    const confOf = r => r.confirm && CONF[r.confirm.k] ? r.confirm : null;
    const kindText = r => {
        const tx = r.taxation === 'TAX_FREE' || (!r.taxation && r.kind === 'free') ? ['계산서', '면세'] : r.taxation === 'TAX_ZERO' ? ['세금계산서', '영세'] : r.taxation === 'NORMAL' || r.kind === 'tax' ? ['세금계산서', '과세'] : ['계산서', ''];
        return tx;
    };
    const st = () => window._siState || {};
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
        return d.rows.filter(r => (T.party === 'all' || r.party_key === T.party) && (!T.onlyOpen || (!confOf(r) && r.status !== 'hold')) && rowHit(r, q));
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
        const rowKeys = q && T.data ? new Set(T.data.rows.filter(r => rowHit(r, q)).map(r => r.party_key)) : null;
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
        const all = T.data.rows.filter(r => T.party === 'all' || r.party_key === T.party);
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
            const cl = c ? CONF[c.k] : ['확인 전', 'none'];
            const ctitle = c && c.on ? ` title="${esc((c.by === 'pay' ? '우리 입금 기록 ' : c.by === 'bank' ? '통장 ' : '') + c.on)}"` : '';
            return `<tr class="${kid ? 'ta-kid' : ''}${r.status === 'hold' ? ' ta-hold' : ''}" data-id="${esc(r.id)}">
                <td class="ta-c-day" data-label="작성일">${esc(md(r.issue_date))}</td>
                ${showParty ? `<td class="ta-c-party" data-label="거래처">${esc(r.party_name)}</td>` : ''}
                <td class="ta-c-kind" data-label="종류"><span class="ta-kind">${kid ? '↳ ' : ''}${esc(kn)}</span>${tx ? `<span class="ta-tx">${esc(tx)}</span>` : ''}${r.kind === 'modify' ? '<span class="ta-tag t-mod">수정</span>' : ''}${ks.length ? `<button type="button" class="ta-fold" data-ta="fold" data-v="${esc(r.id)}" aria-expanded="${openK}">수정 ${ks.length}건 ${openK ? '접기' : '보기'}</button>` : ''}</td>
                <td class="ta-c-item" data-label="품목">${esc(r.item_summary || '')}</td>
                <td class="ta-c-num" data-label="공급가액">${won(r.supply_amount)}</td>
                <td class="ta-c-num" data-label="세액">${won(r.vat_amount)}</td>
                <td class="ta-c-num ta-c-tot" data-label="합계">${won(r.total_amount)}</td>
                <td class="ta-c-conf" data-label="확인"><span class="ta-cf cf-${cl[1]}"${ctitle}>${esc(cl[0])}</span></td></tr>`;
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
        for (const r of rows) { const [kn, tx] = kindText(r), c = confOf(r); aoa.push([r.issue_date || '', r.party_name || '', r.party_bizno || '', kn, tx, r.kind === 'modify' ? '수정' : '', r.item_summary || '', r.supply_amount, r.vat_amount, r.total_amount, c ? CONF[c.k][0] : '확인 전', r.approval_no || '']); }
        const wb = XLSX.utils.book_new(), ws = XLSX.utils.aoa_to_sheet(aoa);
        ws['!cols'] = [{ wch: 11 }, { wch: 24 }, { wch: 13 }, { wch: 10 }, { wch: 6 }, { wch: 5 }, { wch: 24 }, { wch: 12 }, { wch: 10 }, { wch: 12 }, { wch: 12 }, { wch: 28 }];
        XLSX.utils.book_append_sheet(wb, ws, T.dir === 'sales' ? '매출' : '매입');
        const p = T.party === 'all' ? null : (T.data.parties.find(x => x.key === T.party) || {});
        const nm = (T.dir === 'sales' ? '매출현황' : '매입현황') + (p ? '_' + String(p.name || '').replace(/[\\/:*?"<>|]/g, '').slice(0, 30) : '') + `_${T.from}_${T.to}.xlsx`;
        XLSX.writeFile(wb, nm);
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
