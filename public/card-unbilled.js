// #1401-S 「결의서 없는 카드 사용」 — 지출결의서 작성 칸 「엑셀 일괄 업로드」 옆 단추 · 클로브에서 받은(또는 엑셀로 올린) 카드 줄 중 결의서가 안 붙은 것
//   보는 계정 = 카드이용내역과 같음(관리자·세무사 · 서버 GET /api/clobe/card-unbilled 가 재검증) · 결의서 만들기 = 기존 일괄 업로드 미리보기(showBulkExpensePreview) → /api/expense-reports/bulk
//   줄마다 card_tx_id 를 실어 보냄 → 서버가 카드 줄 잠금 → 결의서 → 잇기 · 비슷한 결의서(날짜+금액+거래처 · 종전 check-duplicates)가 있으면 표시하고 체크를 빼 둠(사람이 다시 켤 수 있음)
//   카드 구별 = 「신용 5384」·「체크 8236」 알약(옅은 바탕 + 굵은 글 · 대표 12/9) + 카드별 걸러 보기
(function () {
    'use strict';
    const $ = (s, r) => (r || document).querySelector(s);
    const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const allowed = () => { try { return !!currentUser && (currentUser.role === 'admin' || currentUser.role === 'accountant'); } catch (_) { return false; } };
    const KIND = { credit: 'k-credit', check: 'k-check' };
    const pill = it => it.card_label ? `<span class="cu-pill ${KIND[it.card_kind] || 'k-none'}">${esc(it.card_label)}</span>` : '';
    const won = n => Number(n || 0).toLocaleString('ko-KR');

    function ensureButton() {
        const anchor = document.getElementById('expense-bulk-btn');
        if (!anchor) return;
        let btn = document.getElementById('expense-card-unbilled-btn');
        if (!btn) {
            btn = document.createElement('button');
            btn.type = 'button'; btn.className = 'btn-outline'; btn.id = 'expense-card-unbilled-btn';
            btn.style.marginLeft = '6px'; btn.innerHTML = '<i data-ic=card></i> 결의서 없는 카드 사용';
            btn.addEventListener('click', () => openList().catch(e => (window.akmAlert || alert)('불러오기 실패: ' + e.message)));
            anchor.insertAdjacentElement('afterend', btn);
        }
        btn.style.display = allowed() ? '' : 'none';
    }

    async function openList() {
        if (!allowed()) return;
        const data = await api('/api/clobe/card-unbilled');
        const items = (data && data.items) || [];
        // 비슷한 결의서 표시(종전 check-duplicates 그대로 · 실패해도 목록은 뜸)
        let dupFlags = [];
        if (items.length) {
            try {
                const chk = await api('/api/expense-reports/check-duplicates', 'POST', { transactions: items.map(t => ({ useDate: t.transaction_date, note: t.merchant_name, amount: t.amount })) });
                dupFlags = (chk.results || []).map(r => !!r.isDuplicate);
            } catch (_) { /* 표시만 빠짐 */ }
        }
        items.forEach((t, i) => { t._dup = !!dupFlags[i]; t._maybe = t.match_how === 'clobe_new_dup'; t._on = !t._dup && !t._maybe; t._cat = classifyExpenseAuto('', t.merchant_name); });
        const labels = [...new Set(items.map(t => t.card_label || '').filter(Boolean))];
        let filter = '';

        const ov = document.createElement('div');
        ov.className = 'modal-overlay';
        const body = items.length ? `
                <div class="cu-summary" aria-live="polite">
                    <span class="cu-sum-item cu-sum-main">고른 합계 <b class="cu-sum-num cu-sum-amt">0</b>원</span>
                    <span class="cu-sum-item">고른 줄 <b class="cu-sum-num cu-sum-n">0</b>건</span>
                    <span class="cu-sum-all">전체 ${items.length}건 · ${won(items.reduce((s, t) => s + Number(t.amount), 0))}원</span>
                </div>
                <div class="cu-filters" role="group" aria-label="카드별 걸러 보기"></div>
                <div class="table-scroll-wrapper cu-wrap">
                    <table class="data-table cu-table">
                        <thead><tr>
                            <th class="cu-c-chk"><label class="cu-chk-lab"><input type="checkbox" class="cu-all" aria-label="보이는 줄 모두 고르기"></label></th>
                            <th class="cu-c-day">사용날짜</th><th class="cu-c-card">카드</th><th class="cu-c-merchant">가맹점</th><th class="cu-c-amt">금액</th><th class="cu-c-note">표시</th>
                        </tr></thead>
                        <tbody class="cu-body"></tbody>
                    </table>
                </div>` : `
                <div class="cu-empty">
                    <p class="cu-empty-h">가져온 카드 사용이 없어요</p>
                    <p class="cu-empty-p">클로브에서 받은 카드 사용 가운데 결의서가 안 붙은 것만 여기에 떠요. 이미 결의서를 올렸거나 취소된 사용은 보이지 않아요.</p>
                </div>`;
        ov.innerHTML = `
            <div class="modal cu-modal" role="dialog" aria-modal="true" aria-labelledby="cu-title">
                <button class="modal-close" type="button" aria-label="닫기">×</button>
                <h3 class="cu-title" id="cu-title">결의서 없는 카드 사용</h3>
                <p class="cu-sub">골라서 「결의서로 올리기」를 누르면 엑셀 일괄 업로드와 같은 미리보기로 넘어가요. 「비슷한 결의서 있음」·「엑셀과 겹칠 수 있음」 줄은 체크를 빼 두었어요.</p>
                ${body}
                <div class="cu-foot">
                    <button class="btn-outline cu-cancel" type="button">닫기</button>
                    ${items.length ? '<button class="btn-primary cu-go" type="button">결의서로 올리기</button>' : ''}
                </div>
            </div>`;
        const close = () => { ov.remove(); document.removeEventListener('keydown', onKey); };
        const onKey = e => { if (e.key === 'Escape') close(); };
        const shown = () => items.filter(t => !filter || t.card_label === filter);
        function drawFilters() {
            const f = $('.cu-filters', ov);
            if (!f) return;
            if (labels.length < 2) { f.style.display = 'none'; return; }
            const b = (v, txt) => `<button type="button" class="cu-f" data-v="${esc(v)}" aria-pressed="${filter === v}">${txt}</button>`;
            f.innerHTML = b('', '전체') + labels.map(l => b(l, esc(l))).join('');
        }
        function draw() {
            if (!items.length) return;
            const rows = shown();
            $('.cu-body', ov).innerHTML = rows.map(t => {
                const tags = (t._dup ? '<span class="cu-tag t-dup">비슷한 결의서 있음</span>' : '') + (t._maybe ? '<span class="cu-tag t-dup cu-maybe-pill">엑셀과 겹칠 수 있음</span>' : '') + (t.cancel_type && t.cancel_type !== 'NONE' ? '<span class="cu-tag t-cancel cu-cancel-pill">부분 취소</span>' : '');
                return `<tr class="${t._on ? '' : 'cu-off'}">
                <td class="cu-c-chk"><label class="cu-chk-lab"><input type="checkbox" class="cu-chk" data-id="${t.id}" ${t._on ? 'checked' : ''} aria-label="${esc(t.transaction_date + ' ' + t.merchant_name)} 고르기"></label></td>
                <td class="cu-c-day">${esc(t.transaction_date)}</td>
                <td class="cu-c-card">${pill(t)}</td>
                <td class="cu-c-merchant cu-merchant" data-day="${esc(t.transaction_date)}">${esc(t.merchant_name)}</td>
                <td class="cu-c-amt">${won(t.amount)}</td>
                <td class="cu-c-note"><span class="cu-tags">${tags}</span></td></tr>`;
            }).join('');
            const on = items.filter(t => t._on);
            $('.cu-sum-n', ov).textContent = on.length;
            $('.cu-sum-amt', ov).textContent = won(on.reduce((s, t) => s + Number(t.amount), 0));
            $('.cu-go', ov).disabled = !on.length;
            const all = $('.cu-all', ov); all.checked = rows.length > 0 && rows.every(t => t._on);
        }
        ov.addEventListener('click', e => {
            if (e.target === ov || e.target.closest('.modal-close') || e.target.closest('.cu-cancel')) { close(); return; }
            const f = e.target.closest('.cu-f'); if (f) { filter = f.dataset.v; drawFilters(); draw(); return; }
        });
        ov.addEventListener('change', e => {
            if (e.target.classList.contains('cu-chk')) { const t = items.find(x => x.id === Number(e.target.dataset.id)); if (t) t._on = e.target.checked; draw(); }
            else if (e.target.classList.contains('cu-all')) { shown().forEach(t => { t._on = e.target.checked; }); draw(); }
        });
        const go = $('.cu-go', ov);
        if (go) go.addEventListener('click', () => {
            try {
                const pickd = items.filter(t => t._on);
                if (!pickd.length) return;
                const txs = pickd.map(t => ({ useDate: t.transaction_date, category: t._cat, detail: (EXPENSE_CATEGORIES.find(c => c.name === t._cat) || {}).detail || '',
                    amount: Number(t.amount), note: t.merchant_name, purpose: t.memo || '', card_tx_id: t.id }));
                close();
                showBulkExpensePreview(txs);
            } catch (e) {   // 조용히 멈추지 않게 한 줄 알림(app.js showToast)
                try { showToast('결의서 미리보기를 열지 못했어요: ' + (e && e.message || e), 'error'); } catch (_) { console.error('[결의서 없는 카드 사용]', e); }
            }
        });
        document.addEventListener('keydown', onKey);
        document.body.appendChild(ov);
        drawFilters(); draw();
        const first = $('.cu-go', ov) || $('.cu-cancel', ov); if (first) first.focus({ preventScroll: true });
    }

    ensureButton();
    setInterval(ensureButton, 2000);   // 로그인·계정 바뀜 뒤 단추 보임 맞춤(가벼움 · DOM 한 곳만 봄)
    window.akmCardUnbilled = { open: () => openList() };
})();
