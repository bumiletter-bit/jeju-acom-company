// #508 최종발주(대표 확정 10/4) — 에이전트 오피스 [최종발주] 버튼 → 숨은 송장변환 v2를 조종해 거래처별 택배사 양식 + 수량 표·이미지 + 스마트스토어 양식을 만든다.
//   설계서: docs/superpowers/specs/2026-10-04-final-order-design.md
//   무회귀: invoice-v2.js·invoice-sender.js·app.js 변환 구간·server.js 는 한 글자도 안 고친다. 판정·변환은 v2 실코드(iframe 안)가 하고,
//           이 파일은 조종(불러오기 클릭 · 줄 넣기 · download 가로채기)과 화면, final-order-core.js 는 새 규칙(메모 다듬기 · 현금 대조 · 거래처·정렬·제주 · 13칸 · 수량 표)을 맡는다.
//   개인정보: 주문·현금파일·결과 파일은 브라우저 메모리에서만 다루고 서버·DB에 올리지 않는다.
(() => {
    const $ = id => document.getElementById(id);
    const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const sleep = ms => new Promise(r => setTimeout(r, ms));
    const core = () => window.FinalOrderCore;
    const DEFAULT_MEMO = '고객님의 소중한 물건으로 파손주의 부탁드리겠습니다.!';
    const CH = ['naver', 'cafe24', 'coupang'];
    const CH_LABEL = { naver: '네이버', cafe24: '자사몰', coupang: '쿠팡' };
    const CAT_RGB = { yellow: 'FFFF00', orange: 'F4B183', blue: 'BDD7EE', green: 'C6E0B4', pink: 'F4CCCC' };   // = 중간발주 색표(#502 · styles.css .qty-cat-*)
    const WD = ['일', '월', '화', '수', '목', '금', '토'];
    const md = iso => iso ? `${+iso.slice(5, 7)}/${+iso.slice(8, 10)}` : '';
    const mdDot = iso => iso ? `${iso.slice(5, 7)}.${iso.slice(8, 10)}` : '';
    const dateLabel = iso => iso ? `${md(iso)} (${WD[new Date(iso + 'T00:00:00Z').getUTCDay()]})` : '';
    const digitsOf = v => String(v == null ? '' : v).replace(/\D/g, '');
    const IMG_EXT = /\.(png|jpe?g|gif|webp|bmp|heic|heif)$/i;
    const toast = (m, ms) => { if (typeof window.showToast === 'function') window.showToast(m, undefined, ms); };
    const sfx = k => { try { if (typeof window.akmSfxLine === 'function') window.akmSfxLine(k); } catch (_) { /* 소리가 안 돼도 화면은 그대로 */ } };   // #1553-C 끝 결과(파일 완성·오류)에만
    const fixFold = () => st.fixFold || (st.fixFold = new Set());   // #615: [적용]으로 접은 「직접 고치기」(카드 id) — 사람이 다시 펼치거나 [되돌리기]를 누르면 뺀다

    const st = {
        built: false, open: false, busy: false, phase: 'input',   // input → loading → review → result
        frame: null, ready: null, cal: null, byPartner: null,
        cash: null, cashName: '', cashNone: false,                  // cash = core.parseCash 결과
        prep: null, loaded: false, chState: {}, cards: [], info: [],
        dec: new Map(),                                              // 카드 id → 결정값(다시 판정해도 유지)
        draft: new Map(),                                            // 카드 id → 아직 확정 안 한 입력칸 글
        out: null, files: [], fetchCount: 0,
    };

    // ── 숨은 v2 ──────────────────────────────────────────────────────────────
    const W = () => st.frame && st.frame.contentWindow;
    const D = () => st.frame && st.frame.contentDocument;
    const IVT = () => W() && W().__ivt;
    const S = () => IVT().S;
    function ensureFrame() {
        if (st.ready) return st.ready;
        st.ready = (async () => {
            const f = document.createElement('iframe');
            f.id = 'fo-frame'; f.title = '최종발주 계산용(보이지 않음)'; f.setAttribute('aria-hidden', 'true'); f.tabIndex = -1; f.style.display = 'none';
            f.src = '/invoice-v2.html?fo=1';   // ?embed=1 을 붙이지 않는다 — 붙이면 높이 메시지가 송장변환 메뉴 iframe 높이를 바꾼다(워커1 실측)
            document.body.appendChild(f); st.frame = f;
            for (let i = 0; i < 300; i++) {   // 최대 60초
                const w = f.contentWindow, iv = w && w.__ivt;
                if (iv && iv.S && iv.S.calendar) { st.cal = iv.S.calendar; return true; }
                if (!localStorage.getItem('jwt_token')) throw new Error('로그인이 풀렸어요. 새로고침해서 다시 로그인한 뒤 눌러 주세요.');
                await sleep(200);
            }
            throw new Error('송장변환 화면을 준비하지 못했어요. 새로고침 후 다시 눌러 주세요.');
        })();
        st.ready.catch(() => { if (st.frame) { st.frame.remove(); st.frame = null; } st.ready = null; });
        return st.ready;
    }
    // 세션 만료 판정: v2의 #login-gate 는 스타일시트로 늘 숨겨져 있어 쓸 수 없다(워커1 실측). v2는 401이면 안내 칸에 「로그인 필요」를 적으므로 그 글과 토큰 유무로 본다.
    const sessionLost = () => {
        if (!localStorage.getItem('jwt_token')) return true;
        const d = D(); if (!d) return false;
        return ['msg-naver', 'msg-cafe24', 'msg-coupang', 'res-all', 'msg-dl'].some(id => { const el = d.getElementById(id); return !!(el && /로그인 필요/.test(el.textContent || '')); });
    };
    const rawRow = e => { const s = S(); return (e.ch === 'naver' ? (s.naver && s.naver.rows[e.i]) : (s[e.ch] || [])[e.i]) || null; };
    // #1197 네이버 직영몰(두 번째 네이버 스토어) = 서버가 주문 행에 _store:'biz' · 채널 키는 'naver' 그대로 · 사람이 보는 판매처 글만 가름(메모 줄에 써 넣는 글은 「네이버」 그대로 = 줄 읽기 무변)
    const isBiz = e => { const r = e && e.ch === 'naver' ? rawRow(e) : null; return !!(r && r._store === 'biz'); };
    const chLab = e => isBiz(e) ? '네이버 직영몰' : CH_LABEL[e.ch];
    const rawOf = e => rawRow(e) || {};
    // 주문 키 = 원본 행 객체에 붙인 고유값. `채널:순번`으로 하면 v2의 쿠팡 취소 재확인이 순번을 당길 때 카드 결정이 다른 주문에 걸린다(워커2 재현 B).
    const UID = new WeakMap(); let uidSeq = 0;
    const keyOf = e => { const r = rawRow(e); if (!r || typeof r !== 'object') return e.ch + '@' + e.i; let k = UID.get(r); if (!k) { k = e.ch + '#' + (++uidSeq); UID.set(r, k); } return k; };
    const kstToday = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
    const hm = ms => { const d = new Date(ms + 9 * 3600e3); return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`; };
    const buyerTel = e => digitsOf(e.conv['구매자연락처'] || rawOf(e)['구매자연락처'] || rawOf(e)['주문자 휴대전화'] || rawOf(e)['구매자전화번호']);   // = v2 telOf
    const idsOf = e => { const r = rawOf(e); return [r._orderId, r._pid, r['주문번호'], r['상품주문번호'], r._x && r._x.orderId, r._x && r._x.productOrderId].filter(Boolean).map(String); };   // = v2 idsOf
    const buyerName = e => { const r = rawOf(e); return e.conv['구매자명'] || r['구매자명'] || r['주문자명'] || r['구매자'] || String(e.conv['보내는사람'] || '').replace(/\(제주아꼼이네[^)]*\)\s*$/, '').trim(); };
    const qtyOf = e => parseInt(e.conv['수량'], 10) || 0;
    const goingOut = e => !e.individual && !e.excluded;

    // ── 화면 뼈대 ────────────────────────────────────────────────────────────
    function build() {
        if (st.built) return; st.built = true;
        const el = document.createElement('div');
        el.id = 'fo-panel'; el.className = 'fo'; el.hidden = true; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-labelledby', 'fo-title');
        el.innerHTML = `
        <div class="fo-box">
            <header class="fo-head">
                <div><h2 id="fo-title">최종발주</h2><p class="fo-sub">거래처별 택배사 양식, 수량 표, 스마트스토어 양식을 한 번에 만들어요. 송장변환 메뉴는 그대로 쓸 수 있어요.</p></div>
                <button type="button" class="fo-theme" id="fo-theme" aria-label="야간 화면 켜기·끄기" title="야간 화면 켜기·끄기"></button>
                <button type="button" class="fo-btn" id="fo-close">닫기</button>
            </header>
            <div class="fo-body">
                <section class="fo-sec" id="fo-in" aria-label="입력">
                    <div class="fo-grid">
                        <div class="fo-field">
                            <label for="fo-ship">기준 발송일</label>
                            <select id="fo-ship" disabled><option>달력을 불러오는 중</option></select>
                            <p class="fo-hint" id="fo-ship-note">토요일과 발송휴무일은 고를 수 없어요.</p>
                        </div>
                        <div class="fo-field">
                            <span class="fo-label" id="fo-cash-label">현금파일</span>
                            <div class="fo-cashrow" role="group" aria-labelledby="fo-cash-label">
                                <input type="file" id="fo-cash" accept=".xlsx,.xls" hidden>
                                <button type="button" class="fo-btn" id="fo-cash-pick">파일 고르기</button>
                                <button type="button" class="fo-btn sm" id="fo-cash-clear" hidden>파일 빼기</button>
                                <label class="fo-check"><input type="checkbox" id="fo-cash-none"> 오늘은 없음</label>
                            </div>
                            <p class="fo-hint" id="fo-cash-note">현금, 입력삭제 건의 주소 줄이 적힌 엑셀(13칸 양식)</p>
                        </div>
                    </div>
                    <div class="fo-field fo-ex" id="fo-ex" hidden></div>
                    <div class="fo-acts">
                        <button type="button" class="fo-btn primary" id="fo-start" disabled>주문 불러와 시작하기</button>
                        <button type="button" class="fo-btn" id="fo-reload" hidden>주문 다시 불러오기</button>
                        <span class="fo-msg" id="fo-in-msg" role="status"></span>
                        <button type="button" class="fo-btn fo-reset" id="fo-reset">초기화</button>
                    </div>
                    <div class="fo-reset-confirm" id="fo-reset-confirm" hidden role="alertdialog" aria-labelledby="fo-reset-q">
                        <p id="fo-reset-q"><b>전부 지우고 처음부터 할까요?</b> 메모 · 현금파일 · 확인 카드에서 고른 것 · 말로 바꾼 것 · 대화 · 만든 파일이 지워져요.</p>
                        <div class="fo-acts"><button type="button" class="fo-btn fo-reset solid" id="fo-reset-yes">초기화</button><button type="button" class="fo-btn" id="fo-reset-no">취소</button></div>
                    </div>
                </section>
                <section class="fo-sec" id="fo-progress" hidden aria-label="주문 불러오기" aria-live="polite"></section>
                <!-- #572(대표 10/7 「틀 순서를 불러오기 밑으로 · AI 가 인식 · 이미지도」): 메모 칸은 주문을 불러온 뒤에 — 규칙이 먼저 읽고, 못 읽은 줄만 클코가 틀로 고쳐 쓰고, 사진(폰 메모 캡처)은 클코가 틀 줄로 읽는다 -->
                <section class="fo-sec" id="fo-memo-sec" hidden aria-label="개별발송 처리 · 지정 발송일">
                    <div class="fo-om-bar" id="fo-om-bar"><button type="button" class="fo-om-link" id="fo-om-open">메모함 수정하기</button><button type="button" class="fo-om-link fo-om-apply" id="fo-om-apply">메모함 적용하기</button><span class="fo-om-band" id="fo-om-band" role="status" aria-live="polite" hidden></span></div>
                    <div class="fo-field">
                        <label for="fo-memo">개별발송 처리 · 지정 발송일</label>
                        <textarea id="fo-memo" rows="6" spellcheck="false" placeholder="10/5&#9;010-0000-0000&#9;입력o삭제x&#9;네이버&#10;010-0000-0000 금요일 발송&#10;010-0000-0000 2S사이즈&#10;10/5&#9;010-0000-0000&#9;보내는이 홍길동"></textarea>
                        <p class="fo-hint">정리 파일 줄을 그대로 붙여 넣어요(요청일자, 번호, 비고, 플랫폼 순서). 틀에 안 맞는 줄은 클코가 틀로 고쳐 쓰고, 폰 메모 캡처는 [사진으로 넣기]로 읽혀요. 박스마다 사이즈가 다르면 「010-1234-5678 S사이즈 1건 M사이즈 1건」처럼 적어요.</p>
                    </div>
                    <div class="fo-acts">
                        <button type="button" class="fo-btn primary" id="fo-rejudge">확인</button>
                        <input type="file" id="fo-memo-file" accept="image/*" hidden>
                        <button type="button" class="fo-btn" id="fo-memo-photo" title="폰 메모 캡처·사진을 클코가 읽어 정리 줄로 넣어요">사진으로 넣기</button>
                        <span class="fo-stale" id="fo-stale-msg" role="alert" hidden>내용이 바뀌었어요 · [다시 판정]을 눌러 주세요</span>
                        <span class="fo-msg" id="fo-memo-msg" role="status"></span>
                    </div>
                    <div class="fo-aiband" id="fo-memo-band" role="status" aria-live="polite" hidden></div>
                </section>
                <section class="fo-sec" id="fo-review" hidden aria-label="확인">
                    <div class="fo-aiband" id="fo-ai-band" role="status" aria-live="polite" hidden></div>
                    <div class="fo-aimiss" id="fo-ai-miss" role="status" aria-live="polite" hidden></div>
                    <div class="fo-sum" id="fo-sum"></div>
                    <div class="fo-ai" id="fo-ai" hidden><button type="button" class="fo-btn" id="fo-ai-read">AI에게 메모 읽히기</button><button type="button" class="fo-btn sm" id="fo-ai-stop" hidden>그만두기</button><span class="fo-msg" id="fo-ai-msg" role="status"></span></div>
                    <div class="fo-info" id="fo-info"></div>
                    <div class="fo-find" id="fo-find"><label class="fo-find-lab" for="fo-find-q">주문 찾아 고치기</label><div class="fo-find-box"><input type="text" id="fo-find-q" inputmode="search" placeholder="이름 · 번호 끝자리 · 옵션 · 주문번호" autocomplete="off" role="combobox" aria-expanded="false" aria-controls="fo-find-list"><div class="fo-find-list" id="fo-find-list" role="listbox" aria-label="찾은 주문" hidden></div></div></div>
                    <div class="fo-cards" id="fo-cards"></div>
                    <div class="fo-acts sticky">
                        <button type="button" class="fo-btn primary" id="fo-make" disabled>파일 만들기</button>
                        <span class="fo-msg" id="fo-make-msg" role="status"></span>
                    </div>
                </section>
                <section class="fo-sec" id="fo-result" hidden aria-label="결과"></section>
                <section class="fo-sec fo-chat" id="fo-chat" hidden aria-label="클코와 대화">
                    <div class="fo-cards-head"><h3>클코와 대화하는 칸</h3></div>
                    <div class="fo-patches" id="fo-patches"></div>
                    <div class="fo-thread" id="fo-chat-log" aria-live="polite"></div>
                    <div class="fo-compose">
                        <span class="fo-spark" aria-hidden="true">✦</span>
                        <textarea id="fo-chat-input" rows="2" maxlength="1500" aria-label="클코에게 말로 고칠 것 적기" placeholder="말로 고칠 것을 적어요 — 예: 김○○ 건 2박스로 · 김○○ 건 주소 ○○로 12, 301호로 바꿔줘 · 제주 건 있어?"></textarea>
                        <div class="fo-compose-row">
                            <input type="file" id="fo-chat-file" accept="image/*" hidden>
                            <button type="button" class="fo-icon" id="fo-chat-attach" aria-label="사진 첨부" title="사진 첨부 — 번호·사이즈 요청 목록을 찍어 보내면 클코가 읽어 정리 줄로 넣어요"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="12" cy="12" r="3.5"/><path d="M8 5l1.2-2h5.6L16 5"/></svg></button>
                            <span class="fo-tag" id="fo-chat-chip" hidden></span>
                            <span class="fo-grow" aria-hidden="true"></span>
                            <button type="button" class="fo-btn sm" id="fo-chat-stop" hidden>그만두기</button>
                            <button type="button" class="fo-icon primary" id="fo-chat-send" aria-label="보내기" title="보내기 (Enter) · 줄바꿈은 Shift+Enter"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 2 11 13"/><path d="M22 2 15 22l-4-9-9-4 20-7z"/></svg></button>
                        </div>
                    </div>
                    <p class="fo-hint">바뀔 내용을 먼저 보여 주고 [적용]을 눌러야 바뀌어요. 정리 파일 줄을 붙여도 돼요.</p>
                    <span class="fo-msg" id="fo-chat-msg" role="status"></span>
                </section>
            </div>
        </div>`;
        document.body.appendChild(el);
        $('fo-close').addEventListener('click', () => close());
        $('fo-theme').addEventListener('click', () => { if (window.AkmAoTheme && typeof window.AkmAoTheme.toggle === 'function') window.AkmAoTheme.toggle(); });   // #568: 야간 화면 전환(에이전트 오피스 본체의 버튼과 같은 동작 · 없으면 아무 일도 안 함)
        el.addEventListener('mousedown', e => { if (e.target === el && !st.busy) close(); });
        document.addEventListener('keydown', e => { if (e.key === 'Escape' && st.open && !st.busy) close(); });
        window.addEventListener('popstate', () => { if (st.skipPop) { st.skipPop = false; return; } if (st.open) close(true); });
        $('fo-cash-pick').addEventListener('click', () => $('fo-cash').click());
        $('fo-cash').addEventListener('change', e => { const f = (e.target.files || [])[0]; e.target.value = ''; if (f) readCash(f); });
        // #1186 [파일 빼기]·[오늘은 없음] 때 발주 메모함이 넣은 현금 줄이 말없이 같이 빠지던 것:
        //   올린 파일 + 메모함 줄 = 올린 파일만 빼고 메모함 현금 줄은 남김 · 메모함 줄뿐이었으면 빼되 띠에 「메모함 현금 n줄도 빠졌어요 [다시 넣기]」
        $('fo-cash-clear').addEventListener('click', () => { if (st.busy) return; const g = omCashGone(); st.cash = null; st.cashName = ''; $('fo-cash').value = ''; omCashAfter(g, true); markStale(); syncInput(); });
        $('fo-cash-none').addEventListener('change', e => { st.cashNone = e.target.checked; if (st.cashNone) { const g = omCashGone(); st.cash = null; st.cashName = ''; omCashAfter(g, false); } markStale(); syncInput(); });
        mountMemoEd();
        $('fo-memo').addEventListener('input', () => { markStale(); fitMemoEd(); if (st.memoEd && st.judged) st.memoEd.ed.classList.add('stale'); });
        $('fo-ship').addEventListener('change', markStale);
        $('fo-ship').addEventListener('change', () => exLoad());   // #1383 발송일을 바꾸면 그날 저장값·누계를 다시
        $('fo-ex').addEventListener('input', exInput); $('fo-ex').addEventListener('change', exInput);
        $('fo-start').addEventListener('click', () => run(start));
        $('fo-rejudge').addEventListener('click', () => run(judge, { jump: true }));   // #1051 판정 끝나면 ⚠·✕ 메모 줄 카드 → 없으면 참고의 메모 줄로
        $('fo-reload').addEventListener('click', () => run(start));
        $('fo-make').addEventListener('click', () => run(make));
        $('fo-cards').addEventListener('click', onCardClick);
        $('fo-cards').addEventListener('change', onCardChange);
        {   // #583-j: 떠 있는 버튼(오른쪽 아래 · [파일 만들기] 줄 위) — 「방금 보던 곳으로」(맨 위로 간 뒤 5초) · 「다음 확인 (N) →」 · 「↑ 맨 위」
            const fl = document.createElement('div'); fl.className = 'fo-float'; fl.id = 'fo-float'; fl.hidden = true;
            fl.innerHTML = '<button type="button" class="fo-fbtn back" id="fo-back" hidden>방금 보던 곳으로</button><button type="button" class="fo-fbtn next" id="fo-next" hidden></button><button type="button" class="fo-fbtn" id="fo-top" hidden aria-label="맨 위로">↑ 맨 위</button>';
            $('fo-panel').querySelector('.fo-box').appendChild(fl);
            fl.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; if (b.id === 'fo-top') { if (b.dataset.mode === 'bottom') floatBottom(); else floatTop(); } else if (b.id === 'fo-back') floatBack(); else if (b.id === 'fo-next') floatNext(); });
            let raf = 0; const kick = () => { if (raf) return; raf = requestAnimationFrame(() => { raf = 0; floatSync(); }); };
            foScroller().addEventListener('scroll', kick, { passive: true });
            // #600: 창 크기·폰 자판(visualViewport)·대화 입력 칸 높이가 바뀌면 떠 있는 묶음 자리를 다시 잡는다
            window.addEventListener('resize', kick);
            if (window.visualViewport && typeof window.visualViewport.addEventListener === 'function') { window.visualViewport.addEventListener('resize', kick); window.visualViewport.addEventListener('scroll', kick); }
            ['focus', 'blur', 'input'].forEach(ev => $('fo-chat-input').addEventListener(ev, kick));
        }
        $('fo-find-q').addEventListener('input', findDraw);   // #583-h
        $('fo-find-q').addEventListener('focus', () => { if ($('fo-find-q').value.trim()) findDraw(); });
        $('fo-find-q').addEventListener('keydown', e => {
            if (!FD.open) return; const n = FD.keys.length;
            if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && n) { e.preventDefault(); findAct(Math.max(0, Math.min(n - 1, FD.act + (e.key === 'ArrowDown' ? 1 : -1)))); }
            else if (e.key === 'Enter' && FD.act >= 0) { e.preventDefault(); findPick(FD.act); }
        });
        $('fo-find-list').addEventListener('click', e => { const b = e.target.closest('.fo-find-row'); if (b) findPick(Number(b.dataset.find)); });
        $('fo-ai-miss').addEventListener('click', e => {   // #583-f
            const b = e.target.closest('button'); if (!b || st.busy || !st.judged) return;
            if (b.dataset.aiRetry) return aiRead(false);
            if (b.dataset.missKeep) { st.missAsk = true; renderReview(); const y = $('fo-ai-miss').querySelector('[data-miss-keep-yes]'); if (y) y.focus({ preventScroll: true }); return; }   // 한 번 더 확인(「N건을 손님 글 그대로 둡니다」)
            if (b.dataset.missKeepNo) { st.missAsk = false; return renderReview(); }
            if (b.dataset.missKeepYes) { st.missAsk = false; pending().filter(cd => cd.type === 'ai-miss').forEach(cd => st.dec.set(cd.id, 'keep')); st.out = null; $('fo-result').hidden = true; renderSummaryOnly(); }
        });
        $('fo-cards').addEventListener('input', onFixInput);   // #583-g2
        $('fo-result').addEventListener('click', onResultClick);
        $('fo-info').addEventListener('click', e => { const nb = e.target.closest('button[data-info-omnorm]'); if (nb) { e.preventDefault(); if (!st.busy && st.judged) { const it = st.info[Number(nb.dataset.infoOmnorm)]; if (it && it.omNorm) { const off = st.omNormOff || (st.omNormOff = new Set()); if (it.omNorm.on) off.add(it.omNorm.k); else off.delete(it.omNorm.k); st.out = null; st.files = []; $('fo-result').hidden = true; clearMsg(); applyOrderDecisions(); buildCards(); applyOrderDecisions(); renderSummaryOnly(); } } return; } const fb = e.target.closest('button[data-info-flip]'); if (fb) { e.preventDefault(); if (!st.busy && st.judged) infoFlip(Number(fb.dataset.infoFlip)); return; } const li = e.target.closest('li[data-info]'); if (!li || !li.querySelector('[data-info-go]') || (() => { const sl = window.getSelection && window.getSelection(); return !!sl && !!String(sl).trim() && !!sl.anchorNode && $('fo-info').contains(sl.anchorNode); })()) return; e.preventDefault(); infoGo(Number(li.dataset.info)); });   // #583 ⑨ · #869: 글자 고름으로 막는 것은 참고 목록 안에서 끌어 고른 때만(메모 칸 줄 고름이 남아 있어도 [고치기]가 되게)
        // #583-A(워커2 조사): 캡처는 보통 클립보드 — 메모 구획에 붙여넣기(Ctrl+V)·끌어다 놓기로도 사진을 넣는다(종전엔 아무 일도 없었다)
        { const sec = $('fo-memo-sec'), pickImg = list => Array.from(list || []).find(x => /^image\//.test(x.type) || IMG_EXT.test(x.name || ''));
          sec.addEventListener('paste', e => { const f = pickImg(e.clipboardData && e.clipboardData.files); if (f) { e.preventDefault(); memoPhoto(f); } });
          sec.addEventListener('dragover', e => { if (e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files')) { e.preventDefault(); sec.classList.add('fo-drop'); } });
          sec.addEventListener('dragleave', () => sec.classList.remove('fo-drop'));
          sec.addEventListener('drop', e => { sec.classList.remove('fo-drop'); const f = pickImg(e.dataTransfer && e.dataTransfer.files); if (f) { e.preventDefault(); memoPhoto(f); } }); }
        $('fo-chat').addEventListener('click', onChatClick);
        $('fo-reset').addEventListener('click', () => { if (st.busy) return; $('fo-reset-confirm').hidden = false; $('fo-reset-yes').focus({ preventScroll: true }); });
        $('fo-reset-no').addEventListener('click', () => { $('fo-reset-confirm').hidden = true; $('fo-reset').focus({ preventScroll: true }); });
        $('fo-reset-yes').addEventListener('click', resetAll);
        $('fo-chat-input').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && window.matchMedia('(pointer: fine)').matches) { e.preventDefault(); chatSend(); } });
        // #570-b(대표 10/7 「사이즈 요청 이미지로 찍어서 보내도 되게」): 대화 칸에 사진 1장 — 클코가 읽어 「번호 사이즈」 정리 줄로 돌려주면 화면이 메모 칸에 넣는다
        $('fo-memo-photo').addEventListener('click', () => { if (!st.busy && !st.memoAsk) $('fo-memo-file').click(); });   // #572
        $('fo-memo-file').addEventListener('change', async e => { const f = (e.target.files || [])[0]; e.target.value = ''; if (f) await memoPhoto(f); });
        $('fo-chat-attach').addEventListener('click', () => { if (!st.chat.running) $('fo-chat-file').click(); });
        $('fo-chat-file').addEventListener('change', async e => { const f = (e.target.files || [])[0]; e.target.value = ''; if (f) await setChatImg(f); });
        $('fo-chat-chip').addEventListener('click', e => { if (e.target.closest('[data-chat="unimg"]')) { st.chat.img = null; renderChatChip(); } });
        $('fo-chat-input').addEventListener('paste', async e => { const f = Array.from((e.clipboardData && e.clipboardData.files) || []).find(x => /^image\//.test(x.type)); if (f) { e.preventDefault(); await setChatImg(f); } });
        $('fo-progress').addEventListener('click', e => { const b = e.target.closest('button[data-fo-load]'); if (b) run(() => b.dataset.foLoad === 'retry' ? loadChannels(CH.filter(c => st.chState[c] && st.chState[c].fail)).then(afterLoad) : skipFailed()); });
    }
    const LOCKS = ['fo-memo', 'fo-ship', 'fo-cash-pick', 'fo-cash-none'];
    async function run(fn, opt) {
        if (st.busy || (st.ai && st.ai.running)) return; st.busy = true; $('fo-panel').classList.add('busy');
        LOCKS.forEach(id => { $(id).disabled = true; });   // 실행 중에는 입력을 잠근다 — 판정이 도는 사이 메모를 고치면 낡은 판정으로 파일이 만들어진다(워커2 재현 E)
        try { await fn(); } catch (err) { showError(err); } finally { st.busy = false; $('fo-panel').classList.remove('busy'); LOCKS.forEach(id => { $(id).disabled = id === 'fo-ship' && !st.cal; }); syncInput(); syncMake(); syncAi(); syncChat(); }
        if (st.autoAi) { st.autoAi = false; if (st.judged && !st.stale) aiRead(true); }   // #520
        if (fn === judge && st.judged && !st.stale) lineFixAuto();   // #572 규칙이 못 읽은 메모 줄만 클코가 틀로 고쳐 쓰게(기다리지 않음)
        if (opt && opt.jump && fn === judge) judgeJump();   // #1051
    }
    // 실패한 채널 없이 계속: 주문은 받았는데 그 뒤 판정에서 실패한 채널이면 받은 주문도 비운다(안내 글 「결과 파일에 들어가지 않아요」와 맞게)
    async function skipFailed() {
        const s = S();
        CH.filter(c => st.chState[c] && st.chState[c].fail).forEach(c => { if (c === 'naver') s.naver = null; else s[c] = []; st.chState[c] = { fail: true, t: '이번에는 넣지 않음' }; });
        drawProgress(); st.loaded = true; st.loadedOn = kstToday(); st.loadedAt = Date.now();
        if (s.calendar) { st.cal = s.calendar; fillShip(); }
        await loadInsert();   // #1052
        await judge();
    }
    function showError(err) {
        const m = sessionLost() ? '로그인이 풀렸어요. 새로고침해서 다시 로그인한 뒤 처음부터 해 주세요.' : (err && err.message ? err.message : String(err));
        const where = st.phase === 'review' || st.phase === 'result' ? $('fo-make-msg') : $('fo-in-msg');
        where.textContent = '⚠ ' + m; where.classList.add('err'); sfx('error');
    }
    const clearMsg = () => ['fo-in-msg', 'fo-make-msg'].forEach(id => { $(id).textContent = ''; $(id).classList.remove('err'); });
    // 주문을 불러온 뒤 메모·현금파일·기준 발송일을 바꾸면 판정이 낡는다 → [다시 판정] 전에는 파일을 못 만든다
    function markStale() { if (!st.loaded || st.phase === 'loading') return; st.stale = true; st.out = null; $('fo-result').hidden = true; clearMsg(); syncMake(); syncAi(); syncRejudgeLabel(); }
    // ── #850 발주 메모함 → 메모 칸·현금 줄 ─────────────────────
    //   서버 GET /api/order-memo/for-ship?date=(docs/850-api.md 2-7) 의 memo_text·cash_aoa 를 사람이 치는 것과 똑같이 넣을 뿐 — 판정(prepLines·parseCash·cashCheck)은 그대로.
    //   메모 칸에 글이 있으면 뒤에 붙임 · 현금 = 파일이 없으면 메모함 줄만 · 엑셀을 고르면 엑셀 뒤에 합침 · [빼기] = 넣은 것만 되돌림 · 응답 없음·오류·옛 서버(404) = 지금처럼(아무것도 안 함).
    //   「넣었다」(used)는 넣은 순간 보내고, 사람이 메모 칸에서 지웠거나 현금이 빠진 줄(현금 [지우기]·「오늘은 없음」·엑셀 합치기 실패)은 비우기 전에 used 를 되돌린다 — 실제로 남은 것만 비워지게(워커3 점검 🔴1)
    //   AI 메모 읽기·판정이 도는 동안엔 넣지 않는다(LOCKS · 끝나면 syncInput 이 다시 부름)
    // #850-c 메모함에서 판매처를 확인했던 줄(for-ship lines[].checked)인데 배송준비에 주문이 없음 = 그 사이 취소됐을 수 있음 → 「주문 없음」 대신 주황 「확인 필요」
    //   짝 = 메모 칸 그 줄 글자가 메모함이 넣은 줄과 같을 때만(사람이 고쳤으면 종전대로 「주문 없음」)
    function omChecked(i) { if (OMF.removed || !OMF.lines.length) return null; const ta = document.getElementById('fo-memo'), t = ta ? String(ta.value.replace(/\r/g, '').split('\n')[i] || '').trim() : ''; if (!t) return null; const x = OMF.lines.find(y => y.checked && y.text.trim() === t); return x ? x.checked : null; }
    // #1121 첫날 발주에 넣었던 날짜 나눔 입력삭제 줄(lines[].split_sent) — 배송준비에 주문이 없을 때(= 첫날 발송처리 끝)만 「주문 없음·취소됐을 수 있어요」 대신 이 글 · 주문이 남아 있으면 이 함수까지 안 옴(종전 판정)
    function omSplitDone(i) { if (OMF.removed || !OMF.lines.length) return null; const ta = document.getElementById('fo-memo'), t = ta ? String(ta.value.replace(/\r/g, '').split('\n')[i] || '').trim() : ''; if (!t) return null; const x = OMF.lines.find(y => y.splitSent && y.text.trim() === t); return x ? x.splitSent : null; }
    const omCheckedTip = ck => `메모함에 넣을 때 ${ck.plat} 주문을 ${ck.as === 'recv' ? '받는 분 번호로 ' : ''}찾았던 번호인데 지금 배송준비에 없어요 — 취소·이미 발송인지 확인해 주세요`;
    const OMF = { date: '', busy: false, lines: [], cash: [], ids: [], removed: false, prevNone: false, pend: null, cleared: false, shipMemos: [], normal: [], boxRows: [] };   // #1021 boxRows = 메모함 박스별 줄(for-ship box_rows)   // pend = AI 읽기 중에 받은 응답(끝나면 다시 안 묻고 그대로 넣음)
    // #1460(대표 12/19) 메모함에서 넣은 현금 줄 중 2박스 이상 = 띠 아래에 이름·수량을 도드라지게(2~4 호박 · 5 이상 빨강 · 큰 수량 먼저 · 12줄까지) · 화면만
    const omBigQty = () => { const big = OMF.cash.map(r => ({ n: Number(r.qty) || 0, who: String((r.cells && r.cells[3]) || '').trim() })).filter(x => x.n >= 2).sort((a, b) => b.n - a.n); if (!big.length) return ''; return `<div class="fo-om-big"><span>2박스 이상 ${big.length}줄 · 수량 맞는지 봐 주세요</span>${big.slice(0, 12).map(x => `<b class="fo-bigq ${x.n >= 5 ? 'q5' : 'q2'}">${esc(x.who || '이름 없음')} ${x.n}박스</b>`).join('')}${big.length > 12 ? `<span>외 ${big.length - 12}줄</span>` : ''}</div>`; };
    const omBand = html => { const b = $('fo-om-band'); if (!b) return; b.hidden = !html; b.innerHTML = html || ''; };
    const omWarn = n => { const b = $('fo-om-band'); if (!b) return; b.querySelectorAll('.fo-om-warn').forEach(x => x.remove()); const d = document.createElement('div'); d.className = 'fo-om-warn'; d.textContent = `⚠ 메모함 ${n}줄은 「오늘 씀」 표시를 못 했어요 · 나간 줄은 메모함에서 확인하고 지워 주세요`; b.appendChild(d); b.hidden = false; };   // #900-2A 이중 발송 막기 = 표시 못 한 줄 수(성공이면 띠 그대로)
    const omPost = async (ids, undo) => { const date = OMF.date; let miss = 0; for (let i = 0; i < ids.length; i += 500) { const send = () => window.api('/api/order-memo/used', 'POST', Object.assign({ date, ids: ids.slice(i, i + 500) }, undo ? { undo: true } : {})); try { await send(); } catch (_) { await new Promise(r => setTimeout(r, 800)); try { await send(); } catch (_) { miss += Math.min(500, ids.length - i); } } } if (miss && !undo) omWarn(miss); return miss; };   // #900-2A 500줄씩 나눠 보냄(501줄째부터 「오늘 씀」이 안 찍히던 것) · 묶음 실패 = 1회 재시도 → 그래도 실패면 띠 한 줄
    // #894 F5(총괄 10/27 · 이중 발송 막기) 현금파일 엑셀 줄과 메모함 현금 줄에 같은 줄(받는 분 이름+번호+주소(빈칸·하이픈·쉼표 정리)+품목(끝 꼬리 뗌))이 둘 다 있으면 = 카드
    //   [메모함 줄 빼기](cdup 결정 'drop') = 그 메모함 줄만 대조·파일에서 뺌 · [둘 다 보냄] = 종전 · 한쪽만 쓰면 dup 0 = 종전 그대로(cashLive = st.cash.rows 그대로)
    const cdupKey = r => { const c = r.cells || []; return [String(c[3] || '').replace(/\s+/g, ''), digitsOf(c[6]), String(c[8] || '').replace(/[\s\-,]/g, ''), ((v) => (core().splitDong ? core().splitDong(v).base : v))(String(c[4] || '')).replace(/\s+(?:\d{1,2}\s*[~∼～〜-]\s*\d{1,2}과로|[^\s]*로)!+$/, '').replace(/\s+/g, '')].join('|'); };   // #1368 동봉물 꼬리도 뗌
    function cdupInfo() {
        const rows = st.cash && st.cash.ok ? st.cash.rows : []; if (!rows.some(r => r.om) || !rows.some(r => !r.om)) return null;
        const ex = new Set(rows.filter(r => !r.om).map(cdupKey)), dups = rows.filter(r => r.om && ex.has(cdupKey(r)));
        return dups.length ? { id: 'cdup:' + dups.map(r => r.omId != null ? r.omId : r.no).join('.'), dups } : null;
    }
    function cashLive() {
        const rows = st.cash && st.cash.ok ? st.cash.rows : [], d = cdupInfo();
        return d && st.dec.get(d.id) === 'drop' ? rows.filter(r => !d.dups.includes(r)) : rows;
    }
    function omMergeCash() {
        if (!OMF.cash.length || OMF.removed || !st.cash || !st.cash.ok) return;
        const base = st.cash.rows.filter(r => !r.om);
        st.cash = Object.assign({}, st.cash, { rows: base.concat(OMF.cash.map((r, i) => Object.assign({}, r, { no: base.length + i + 2, om: true }))) });
    }
    // #1186 현금 칸을 비우기 직전의 메모함 현금 줄 상태 → 비운 뒤 처리(keepOm = 올린 파일만 빼는 경우 메모함 줄은 다시 넣음)
    function omCashGone() { const has = !!(st.cash && st.cash.ok && st.cash.rows.some(r => r.om)) && !OMF.removed && OMF.cash.length > 0; return { has, onlyOm: st.cashName === '발주 메모함', n: has ? st.cash.rows.filter(r => r.om).length : 0 }; }
    function omCashNote(html) { const b = $('fo-om-band'); if (!b) return; const old = b.querySelector('.fo-om-cashgone'); if (old) old.remove(); if (!html) return; b.hidden = false; b.insertAdjacentHTML('beforeend', `<span class="fo-om-cashgone"> · ${html}</span>`); }
    function omCashAfter(g, keepOm) {
        if (!g || !g.has) return;
        if (keepOm && !g.onlyOm) { omApplyCash(); toast(`올린 현금파일만 뺐어요 · 발주 메모함 현금 ${g.n}줄은 그대로예요`, 3500); return; }
        omCashNote(`<b class="fo-om-fail" role="alert">발주 메모함 현금 ${g.n}줄도 빠졌어요</b>(양식에 안 들어가요) <button type="button" class="fo-om-link" data-om="cashback">다시 넣기</button>`);
    }
    function omApplyCash() {
        if (!OMF.cash.length) return;
        if (st.cash && st.cash.ok) { omMergeCash(); return; }
        if (st.cash && !st.cash.ok) return;   // 고른 엑셀이 잘못됨 — 그 카드가 먼저(메모함 줄은 엑셀을 고친 뒤 합쳐짐)
        OMF.prevNone = st.cashNone;
        st.cash = { ok: true, error: '', errors: [], rows: OMF.cash.map((r, i) => Object.assign({}, r, { no: i + 2, om: true })) }; st.cashName = '발주 메모함'; st.cashNone = false;
    }
    // 지금 실제로 남은 메모함 줄 id — 메모 칸에 그 글이 (넣은 만큼) 남아 있고 · 현금은 st.cash 에 그 행이 있을 때만
    function omLiveIds() {
        if (OMF.removed) return [];
        const ta = $('fo-memo'), have = new Map();
        (ta ? ta.value.split('\n') : []).forEach(l => have.set(l, (have.get(l) || 0) + 1));
        const out = [];
        OMF.lines.slice().reverse().forEach(x => { const n = have.get(x.text) || 0; if (n > 0) { have.set(x.text, n - 1); if (x.id != null) out.push(x.id); } });
        const cashIds = new Set((st.cash && st.cash.ok ? st.cash.rows : []).filter(r => r.om && r.omId != null).map(r => String(r.omId)));
        OMF.cash.forEach(r => { if (r.omId != null && cashIds.has(String(r.omId))) out.push(r.omId); });
        shipAppliedIds().forEach(id => out.push(id));   // #955 배송메모 줄 = 파일에 실제로 들어간 줄만
        return out;
    }
    async function omSyncUsed() {   // 넣었다가 빠진 줄은 used 를 되돌림(비우기 전)
        const live = new Set(omLiveIds().map(String)), gone = OMF.ids.filter(id => !live.has(String(id)));
        if (gone.length) { await omPost(gone, true); OMF.ids = OMF.ids.filter(id => live.has(String(id))); }
        return OMF.ids.length;
    }
    function omTake() {   // 넣은 것 빼기 — 넣은 줄은 메모 칸 끝에 붙였으므로 뒤에서부터 같은 글을 지운다(앞에 사람이 같은 글을 따로 적었어도 그 줄은 남김)
        const ta = $('fo-memo');
        if (ta && OMF.lines.length) { const left = ta.value.split('\n'); OMF.lines.slice().reverse().forEach(x => { const i = left.lastIndexOf(x.text); if (i >= 0) left.splice(i, 1); }); ta.value = left.join('\n').replace(/\n+$/, ''); }
        if (st.cash && st.cash.ok && st.cash.rows.some(r => r.om)) {
            const rest = st.cash.rows.filter(r => !r.om);
            if (!rest.length && st.cashName === '발주 메모함') { st.cash = null; st.cashName = ''; st.cashNone = OMF.prevNone; } else st.cash = Object.assign({}, st.cash, { rows: rest });
        }
    }
    function omReset() {   // 최종발주 [초기화] — 넣은 표시를 되돌리고 처음 상태로(다시 불러오면 다시 들어감)
        if (OMF.date && OMF.ids.length && !OMF.removed) omPost(OMF.ids.slice(), true);
        Object.assign(OMF, { date: '', busy: false, lines: [], cash: [], ids: [], removed: false, prevNone: false, pend: null, cleared: false, shipMemos: [], normal: [] }); omBand('');
    }
    async function omInsert(force, fromLoad) {   // #1052 fromLoad = 주문 불러오기 직후 run() 안(st.busy 막이만 넘김 · 판정 전에 메모함 줄을 넣어 첫 판정 1회로)
        const date = ($('fo-ship') || {}).value;
        if (!date || OMF.busy || (st.busy && !fromLoad) || (st.ai && st.ai.running) || (!force && (OMF.date === date || OMF.removed))) return;
        let r = OMF.pend && OMF.pend.date === date ? OMF.pend.r : null; OMF.pend = null;
        let omFail = false;
        if (!r) { OMF.busy = true; try { r = await window.api('/api/order-memo/for-ship?sm=1&date=' + encodeURIComponent(date)); } catch (e) { r = null; omFail = !(e && e.status === 404); } OMF.busy = false; }   // 404(옛 서버) = 지금처럼 조용히
        // #1186 불러오기 실패(통신 끊김·서버 오류)를 「받은 것」으로 치지 않는다 — 빨간 띠 + [다시 시도] · 다음 판정 때도 다시 시도(OMF.date 를 안 찍음)
        //   기준 발송일을 바꾼 뒤 실패했으면 앞 날짜 몫(입력삭제·현금 줄)은 빼 둔다(다른 날 줄이 남은 채 판정되지 않게)
        if (omFail) {
            if (($('fo-ship') || {}).value !== date) return;
            let tookPrev = false;
            if (OMF.date && OMF.date !== date && !OMF.removed && (OMF.lines.length || OMF.cash.length)) { const ids0 = OMF.ids.slice(); omTake(); if (ids0.length) omPost(ids0, true); Object.assign(OMF, { ids: [], lines: [], cash: [], shipMemos: [], normal: [], boxRows: [], date: '' }); tookPrev = true; markStale(); syncInput(); }
            omBand(`<b class="fo-om-fail" role="alert">발주 메모함을 불러오지 못했어요</b> · 메모함 줄(입력삭제 · 날짜 지정 · 현금 줄)이 안 들어간 채예요${tookPrev ? ' · 앞 날짜에 넣었던 줄은 뺐어요' : ''} · 파일을 만들기 전에 꼭 <button type="button" class="fo-om-link" data-om="again">다시 시도</button>`);
            return;
        }
        if (r && r.ok && ((st.busy && !fromLoad) || (st.ai && st.ai.running)) && ($('fo-ship') || {}).value === date) { OMF.pend = { date, r }; return; }   // 그사이 판정·AI 읽기가 시작됨 = 끝난 뒤 이 응답으로
        if (!r || !r.ok || ($('fo-ship') || {}).value !== date) { if (!r) OMF.date = date; return; }
        if (OMF.date && OMF.ids.length) { omTake(); omPost(OMF.ids.slice(), true); }   // 기준 발송일을 바꿈 = 앞 날짜 몫을 빼고 새로
        OMF.date = date; OMF.removed = false; OMF.cleared = false;
        const lines = Array.isArray(r.lines) ? r.lines : [];
        OMF.lines = lines.length ? lines.map(x => ({ id: x.id, text: String(x.line || ''), checked: x.checked || null, lstate: x.state || null, sd: x.ship_date || null, split: x.split && typeof x.split === 'object' ? x.split : null, splitSent: /^\d{4}-\d{2}-\d{2}$/.test(String(x.split_sent || '')) ? x.split_sent : null })).filter(x => x.text.trim()) : String(r.memo_text || '').split('\n').filter(l => l.trim()).map(l => ({ id: null, text: l }));
        const parsed = Array.isArray(r.cash_aoa) && r.cash_aoa.length > 1 ? core().parseCash(r.cash_aoa) : null, cids = Array.isArray(r.cash_ids) ? r.cash_ids : [];
        const svcIds = new Set((Array.isArray(r.cash_service) ? r.cash_service : []).map(String));   // #900 서비스 줄(A칸 「!」 꼴 · 대조·짝 밖)
        const couts = Array.isArray(r.cash_out) ? r.cash_out : [];   // #1146 양식에 찍을 B·K(옛 서버 = 없음 = 종전)
        OMF.cash = parsed && parsed.ok ? parsed.rows.map((x, i) => Object.assign({}, x, { omId: cids[i] != null ? cids[i] : null }, cids[i] != null && svcIds.has(String(cids[i])) ? { service: true } : {}, couts[i] && couts[i].b && couts[i].k ? { out: { b: String(couts[i].b), k: String(couts[i].k) } } : {})) : [];
        OMF.shipMemos = Array.isArray(r.ship_memos) ? r.ship_memos : [];   // #955
        OMF.boxRows = Array.isArray(r.box_rows) ? r.box_rows.filter(m => m && Array.isArray(m.boxes) && m.boxes.length >= 1) : [];   // #1021 메모함 박스별 줄(옛 서버 = 없음 = 아무 일 없음) · #1027 1박스 판도
        OMF.normal = Array.isArray(r.normal_orders) ? r.normal_orders : []; st.omNormOff = new Set();   // #970
        OMF.splitSent = Array.isArray(r.split_sent) ? r.split_sent : [];   // #1121 첫날 발송처리 끝난 입력삭제 번호(메모 칸 밖 · 참고 줄 글만)
        { const smIds = new Set(OMF.shipMemos.map(m => String(m.id))); OMF.ids = Array.isArray(r.ids) ? r.ids.filter(id => !smIds.has(String(id))) : []; }   // 배송메모 줄 「오늘 씀」 = 파일 만들 때 들어간 줄만(omMarkShip)
        const pastN = Array.isArray(r.held) ? r.held.filter(h => (h.why || []).includes('지난 날짜예요')).length : 0;   // #905 날짜 지정 현금 줄이 발주일보다 지남 = 「확인 안 된」과 따로(넣지 않음 = 종전)
        const held = (Array.isArray(r.held) ? r.held.length : 0) - pastN, wait = Array.isArray(r.waiting) ? r.waiting.length : 0;
        OMF.keepDays = Number.isInteger(r.keep_days) ? r.keep_days : null;
        const pastTxt = pastN ? `지난 날짜 ${pastN}줄 = 메모함에서 날짜 고치면 들어가요` : '';
        if (!OMF.lines.length && !OMF.cash.length && !OMF.shipMemos.length && !OMF.boxRows.length) { OMF.ids = []; omBand(held || pastN ? `발주 메모함: ${[held ? `확인 안 된 ${held}줄은 안 넣었어요` : '', pastTxt].filter(Boolean).join(' · ')} <button type="button" class="fo-om-link" data-om="open">메모함에서 보기</button>` : ''); return; }
        const ta = $('fo-memo');
        if (ta && OMF.lines.length) { const cur = ta.value.replace(/\s+$/, ''); ta.value = (cur ? cur + '\n' : '') + OMF.lines.map(x => x.text).join('\n'); }
        omApplyCash();
        omPost(OMF.ids.slice(), false);
        omBand(`<b>발주 메모함에서 메모 ${OMF.lines.length}줄 · 현금 ${OMF.cash.length}줄을 넣었어요</b>${held ? ` · 확인 안 된 ${held}줄은 안 넣음` : ''}${pastN ? ` · ${pastTxt}` : ''}${wait ? ` · 날짜 대기 현금 ${wait}줄은 그날` : ''}${OMF.shipMemos.length ? ` · 배송메모 ${OMF.shipMemos.length}건은 양식 배송메시지로` : ''}${OMF.boxRows.length ? ` · 박스별 ${OMF.boxRows.length}건은 그 주문 박스 줄로` : ''} <button type="button" class="fo-om-link" data-om="take">빼기</button>${omBigQty()}`);   // #1123(대표 11/11) [메모함 비우기] 단추 없앰 = 나간 줄은 사람이 메모함에서 확인하고 지움(서버 API·클릭 처리는 그대로 · 되돌리기 = 단추 글 다시)
        markStale(); syncInput();
    }
    // #861 [메모함 적용하기] = 메모함 오늘 몫(for-ship)을 지금 바로 넣고 판정까지 · 이미 넣었으면 뺀 뒤 새로(바꿔 넣기) · 길은 자동 넣기(omInsert)와 같음
    async function omApply(jump) {   // #1051 jump = [메모함 적용하기] 단추에서만(카드 단추 길 451·463 은 자리 그대로)
        if (!st.loaded) return;   // 주문을 불러오기 전엔 단추가 흐림(메모 칸도 아직 없음)
        if (st.busy || (st.ai && st.ai.running) || OMF.busy) { toast('판정·읽기가 끝난 뒤 눌러 주세요', 2500); return; }
        // 비운 뒤엔 for-ship 이 비운 줄을 안 줌 → 메모 칸 줄을 빼면 그대로 사라짐(워커2 점검) — 칸은 그대로 둔다
        if (OMF.cleared) { toast('메모함을 비운 뒤라 다시 넣을 줄이 없어요 · 메모 칸 그대로 둬요', 3000); return; }
        const b = $('fo-om-apply'); if (b) b.disabled = true;
        try {
            if (!OMF.removed && (OMF.lines.length || OMF.cash.length || OMF.shipMemos.length || OMF.boxRows.length)) { omTake(); if (OMF.ids.length) await omPost(OMF.ids.slice(), true); }   // 되돌리기가 끝난 뒤 새로 넣기(순서가 뒤집히면 used_on 이 NULL 로 남음)
            Object.assign(OMF, { ids: [], lines: [], cash: [], removed: false, pend: null, date: '', shipMemos: [], normal: [], boxRows: [] });
            await omInsert(true);
        } finally { if (b) b.disabled = false; }
        if (!OMF.lines.length && !OMF.cash.length && !OMF.shipMemos.length && !OMF.boxRows.length) { if (!$('fo-om-band').innerHTML) omBand('발주 메모함: 이번 발송일에 넣을 줄이 없어요'); markStale(); syncInput(); return; }
        await run(judge, { jump: !!jump });   // #1051 메모함 적용 뒤에도 같은 이동
    }
    function omResultNote(el) {
        const n = omLiveIds().length;
        if (!el || !n || OMF.removed || OMF.cleared) return;
        const box = document.createElement('p'); box.className = 'fo-note fo-om-done'; box.id = 'fo-om-done';
        box.innerHTML = `<span class="fo-note-k">발주 메모함:</span> 이번 발주에 ${n}줄을 넣었어요 <span class="fo-settle-note">나간 줄은 메모함에서 확인하고 지워 주세요 · 날짜 대기 줄 · 확인 안 된 줄은 남아요</span> <button type="button" class="fo-om-link" data-om="open">메모함 열기</button>`;
        const notes = el.querySelector('.fo-notes'); (notes || el).appendChild(box);
    }
    document.addEventListener('click', async e => {
        const b = e.target.closest('#fo-om-open, #fo-om-apply, [data-om]'); if (!b || !b.closest('#fo-panel, .fo')) return;
        if (b.id === 'fo-om-apply') { omApply(true); return; }
        if (b.id === 'fo-om-open' || b.dataset.om === 'open') { if (window.AkmOrderMemo) window.AkmOrderMemo.open(); else toast('발주 메모함을 불러오지 못했어요', 2500); return; }
        if (b.dataset.om === 'take') {
            if (st.busy) return;
            omTake(); omPost(OMF.ids.slice(), true); OMF.removed = true; OMF.ids = [];
            omBand(`발주 메모함 줄을 뺐어요 <button type="button" class="fo-om-link" data-om="again">다시 넣기</button>`);
            markStale(); syncInput(); return;
        }
        if (b.dataset.om === 'cashback') { if (st.busy) return; if (!st.cash) { $('fo-cash-none').checked = false; st.cashNone = false; } omApplyCash(); omCashNote(''); toast('발주 메모함 현금 줄을 다시 넣었어요', 2500); markStale(); syncInput(); return; }   /* #1186 */
        if (b.dataset.om === 'again') { if (!st.busy) { OMF.removed = false; OMF.date = ''; OMF.ids = []; OMF.lines = []; OMF.cash = []; OMF.boxRows = []; omInsert(true); } return; }
        if (b.dataset.om === 'clear') {
            if (b.dataset.arm !== '1') { omArm(b); return; }   // #859 두 번 눌러야 비움(첫 누름 = 주황 안내 · 3초 · 다른 데 누르면 되돌아감)
            omDisarm(); b.disabled = true;
            await omSyncUsed();   // 메모 칸에서 지웠거나 현금에서 빠진 줄은 「넣음」을 먼저 되돌림 → 서버는 실제로 들어간 줄만 비움
            let r = null; try { r = await window.api('/api/order-memo/clear', 'POST', { date: OMF.date }); } catch (er) { r = null; }
            const box = $('fo-om-done');
            if (!r || !r.ok) { b.disabled = false; toast('메모함을 비우지 못했어요 · 다시 눌러 주세요', 3000); return; }
            const left = r.left || {};
            const done = `${Number(r.cleared) || 0}줄 비웠어요${left.wait ? ` · 날짜 대기 ${left.wait}줄` : ''}${left.unsure ? ` · 확인 ${left.unsure}줄` : ''}${left.wait || left.unsure ? '은 남았어요' : ''}`;
            const kd = Number.isInteger(r.keep_days) ? r.keep_days : OMF.keepDays, kdTxt = Number.isInteger(kd) ? `${kd}일 동안 ` : '';   // #905 보관 날짜 = 서버 설정(keep_days)
            if (box) box.innerHTML = `<span class="fo-note-k">발주 메모함:</span> ${done} <span class="fo-settle-note">비운 줄은 ${kdTxt}되살릴 수 있어요</span>`;
            if (b.closest('#fo-om-band')) omBand(`<b>발주 메모함:</b> ${done} · 비운 줄은 ${kdTxt}메모함 「비운 것」에서 되살릴 수 있어요`);
            OMF.ids = []; OMF.cleared = true;
        }
    });
    // #900 1-A~E 입력삭제 박스 확인 카드 — 고른 것(일반발송 주문 열쇠 · 서비스 줄 id) · 품목별 남은 차이 · [적용] · [바꾸기](놓친 짝)
    // 박스 확인 카드 id = 박스 합이 다르면 cbox:번호:주문:입력 · 합이 같고 품목만 다르면 끝에 :i주문/입력(품목별) — table = [{o, c}]
    const cbxId = (d, oq, cq, table) => oq === cq && table && table.some(t => t.o !== t.c) ? `cbox:${d}:${oq}:${cq}:i${table.filter(t => t.o !== t.c).map(t => t.o + '/' + t.c).join(',')}` : `cbox:${d}:${oq}:${cq}`;
    const cbxSel = id => { st.cbxSel = st.cbxSel || new Map(); if (!st.cbxSel.has(id)) st.cbxSel.set(id, { ord: new Set(), svc: new Set() }); return st.cbxSel.get(id); };
    // 그 번호(K·B)의 짝 안 된 메모함 현금(「!」) 줄 · 서비스 줄 뺌(엑셀 줄은 서버에서 못 바꿔 뺌)
    function cbxPairCand(d) { return (st.cash && st.cash.ok ? cashLive() : []).filter(r => r.om && r.omId != null && r.bang && !r.service && d && (digitsOf(r.cells[10]) === d || digitsOf(r.cells[1]) === d)); }
    function cbxCalc(cd) {
        const b = cd.box, sel = cbxSel(cd.id), oSel = b.orders.filter(o => sel.ord.has(o.key)), rSel = b.rows.filter(r => r.id != null && sel.svc.has(String(r.id)));
        if (!b.table) { const o = b.oq - oSel.reduce((n, x) => n + x.qty, 0), c = b.cq - rSel.reduce((n, x) => n + x.qty, 0); return { rows: null, ok: o === c, left: o === c ? '' : `아직 ${Math.abs(o - c)}박스 차이(주문 ${o} / 입력 ${c})`, oSel, rSel }; }
        const rows = b.table.map(t => { const o = t.o - oSel.filter(x => x.it === t.it).reduce((n, x) => n + x.qty, 0), c = t.c - rSel.filter(x => x.it === t.it).reduce((n, x) => n + x.qty, 0); return Object.assign({}, t, { o2: o, c2: c }); });
        const bad = rows.filter(r => r.o2 !== r.c2);
        return { rows, ok: !bad.length, left: bad.map(r => `${r.lab} ${Math.abs(r.o2 - r.c2)}박스`).join(' · '), oSel, rSel };
    }
    function cbxPairHtml(cd) {
        const p = cd.pair || []; if (!p.length) return '';
        return `<div class="fo-line" data-cbx-pairbox="1"><span>놓친 짝</span><p>이 번호 현금 줄(「!」) ${p.length}줄이 메모함에 따로 있어요: ${p.slice(0, 6).map(r => esc(`${r.cells[3] || ''} ${String(r.opt || '').split(':').pop().trim()} ${r.qty}박스`)).join(' · ')}${p.length > 6 ? ' …' : ''} — 입력삭제 주소 줄을 놓친 것이면 <button type="button" class="fo-btn sm" data-cbx-pair="${esc(cd.id)}">이 줄들을 입력삭제 주소 줄로</button></p></div>`;
    }
    function cbxHtml(cd) {
        const b = cd.box, sel = cbxSel(cd.id), k = cbxCalc(cd);
        const tbl = k.rows ? `<table class="fo-cbx-t" style="border-collapse:collapse;margin:4px 0;font-variant-numeric:tabular-nums"><thead><tr><th style="text-align:left;padding:2px 10px 2px 0">품목</th><th style="padding:2px 8px">주문</th><th style="padding:2px 8px">입력</th><th style="padding:2px 8px">차이</th></tr></thead><tbody>${k.rows.map(r => `<tr data-cbx-it="${esc(r.it)}"><td style="padding:2px 10px 2px 0">${esc(r.lab)}</td><td style="text-align:right;padding:2px 8px">${r.o2}</td><td style="text-align:right;padding:2px 8px">${r.c2}</td><td style="text-align:right;padding:2px 8px;font-weight:${r.o2 !== r.c2 ? 700 : 400}">${r.o2 - r.c2 > 0 ? '−' + (r.o2 - r.c2) : r.o2 - r.c2 < 0 ? '+' + (r.c2 - r.o2) : '0'}</td></tr>`).join('')}</tbody></table>` : '';
        const ord = b.orders.map(o => `<label class="fo-check" style="display:flex;gap:6px;align-items:center;min-height:44px"><input type="checkbox" data-cbx-ord="${esc(o.key)}" data-cbx-id="${esc(cd.id)}"${sel.ord.has(o.key) ? ' checked' : ''}${o.block ? ' disabled' : ''}> 일반발송 · ${esc(o.lab)}${o.block ? ` <small>(${esc(o.block)})</small>` : ''}</label>`).join('');
        const rws = b.rows.map(r => r.id != null ? `<label class="fo-check" style="display:flex;gap:6px;align-items:center;min-height:44px"><input type="checkbox" data-cbx-svc="${esc(String(r.id))}" data-cbx-id="${esc(cd.id)}"${sel.svc.has(String(r.id)) ? ' checked' : ''}> 서비스 · ${esc(r.lab)}</label>` : `<p class="fo-hint">${esc(r.lab)} · 현금파일 엑셀 줄(서비스는 엑셀에서 「!」로)</p>`).join('');
        return `<div class="fo-cbx" data-cbx="${esc(cd.id)}">${tbl}<div class="fo-line"><span>입력삭제 주문</span><div>${ord || '(없음)'}</div></div><div class="fo-line"><span>주소 줄</span><div>${rws || '(없음)'}</div></div>${cbxPairHtml(cd)}<p class="fo-hint" data-cbx-left="1">${k.ok ? (k.oSel.length || k.rSel.length ? '차이 0 — [적용]을 누르세요' : '') : b.swap && !k.oSel.length && !k.rSel.length ? '품목만 바뀐 주문이면 [확인함 — 이대로]' : esc('아직 ' + k.left + ' 차이')}</p><button type="button" class="fo-btn sm primary" data-cbx-apply="${esc(cd.id)}"${k.ok && (k.oSel.length || k.rSel.length) ? '' : ' disabled'}>적용</button><button type="button" class="fo-btn sm" data-choice="ok" data-fo-act="ok" data-id="${esc(cd.id)}">확인함 — 이대로</button></div>`;
    }
    document.addEventListener('change', e => {
        const el = e.target.closest && e.target.closest('#fo-cards input[data-cbx-ord], #fo-cards input[data-cbx-svc]'); if (!el) return;
        const id = el.dataset.cbxId, cd = (st.cards || []).find(c => c.id === id); if (!cd || !cd.box) return;
        const sel = cbxSel(id), set = el.dataset.cbxOrd != null ? sel.ord : sel.svc, k = el.dataset.cbxOrd != null ? el.dataset.cbxOrd : el.dataset.cbxSvc;
        if (el.checked) set.add(k); else set.delete(k);
        const box = el.closest('.fo-cbx'), attr = el.dataset.cbxOrd != null ? 'data-cbx-ord' : 'data-cbx-svc';
        if (box) { box.outerHTML = cbxHtml(cd); const again = document.querySelector(`#fo-cards .fo-cbx[data-cbx="${CSS.escape(id)}"] input[${attr}="${CSS.escape(k)}"]`); if (again) again.focus(); }
    });
    document.addEventListener('click', async e => {
        const b = e.target.closest && e.target.closest('#fo-cards [data-cbx-apply], #fo-cards [data-cbx-pair]'); if (!b) return;
        const id = b.dataset.cbxApply || b.dataset.cbxPair, cd = (st.cards || []).find(c => c.id === id); if (!cd) return;
        if (st.busy || (st.ai && st.ai.running) || OMF.busy) { toast('판정·읽기가 끝난 뒤 눌러 주세요', 2500); return; }
        if (b.dataset.cbxPair) {   // 1-E 놓친 짝 = 서버 /pair(60줄씩) → 메모함 다시 넣고 판정
            const d = cd.box ? cd.box.digits : cd.id.split(':')[1], ids = (cd.pair || []).map(r => r.omId); if (!ids.length) return;
            b.disabled = true; let n = 0;
            try { for (let i = 0; i < ids.length; i += 60) { const r = await window.api('/api/order-memo/pair', 'POST', { key: d, ids: ids.slice(i, i + 60) }); n += Number(r && r.n) || 0; } }
            catch (er) { b.disabled = false; toast((er && er.message) || '바꾸지 못했어요 · 메모함에서 해 주세요', 3500); return; }
            toast(`${n}줄을 입력삭제 주소 줄로 바꿨어요 · 메모함을 다시 넣어 판정해요`, 3000);
            await omApply(); return;
        }
        const k = cbxCalc(cd); if (!k.ok || !(k.oSel.length || k.rSel.length)) return;
        const keys = k.oSel.map(o => o.key), svc = k.rSel.map(r => r.id);
        if (!svc.length) { st.cbxSel.delete(id); decide(id, 'norm:' + keys.join(',')); return; }
        b.disabled = true; let n = 0, q = 0;
        try { for (let i = 0; i < svc.length; i += 60) { const r = await window.api('/api/order-memo/service', 'POST', { ids: svc.slice(i, i + 60), on: true }); n += Number(r && r.n) || 0; } q = k.rSel.reduce((a, x) => a + x.qty, 0); }
        catch (er) { b.disabled = false; toast((er && er.message) || '서비스 표시를 못 했어요 · 다시 눌러 주세요', 3500); return; }
        if (n < svc.length) toast(`서비스 표시 ${n}/${svc.length}줄만 됐어요 — 카드를 다시 확인해 주세요`, 4000);
        // 서비스 줄이 빠지면 입력 박스가 줄어 카드 id 가 바뀜 → 일반발송 고른 주문은 바뀐 id 로 미리 적어 둠(판정 뒤 그 카드에 붙음)
        if (keys.length) st.dec.set(cbxId(cd.box.digits, cd.box.oq, cd.box.cq - q, k.rows && k.rows.map(r => ({ o: r.o, c: r.c2 }))), 'norm:' + keys.join(','));   // 일반발송 주문은 판정 때도 입력삭제로 셈(chkO) = 주문 수 그대로 · 입력만 서비스만큼 줄어듦
        st.cbxSel.delete(id);
        await omApply();
    });
    // #859 [메모함 비우기] 두 번 누르기 — 첫 누름 = 글이 「…한 번 더 누르세요」로 바뀌고 주황 · 3초 안 다시 = 실행 · 3초 지나거나 다른 데 누르면 되돌아감
    function omArm(b) {
        omDisarm(); const n = omLiveIds().length;
        b.dataset.arm = '1'; b.dataset.label = b.textContent; b.classList.add('fo-om-arm');
        b.textContent = `누르면 메모함에서 이번 발주 메모${n ? ' ' + n + '줄' : ''}이 지워져요 · 한 번 더 누르세요`;
        OMF.armB = b; OMF.armT = setTimeout(omDisarm, 3000);
    }
    function omDisarm() {
        clearTimeout(OMF.armT); const b = OMF.armB; OMF.armB = null;
        if (b && b.dataset.arm === '1') { b.dataset.arm = ''; b.classList.remove('fo-om-arm'); b.textContent = b.dataset.label || '메모함 비우기'; }
    }
    document.addEventListener('pointerdown', e => { if (OMF.armB && !OMF.armB.contains(e.target)) omDisarm(); }, true);
    // #575: 버튼 글은 낡음(stale) 상태와 늘 같이 간다 — markStale 에서도, syncInput 에서도 이 한 곳을 부른다(워커1 발견: 메모 입력·기준일 변경 때 글이 안 바뀜)
    function syncRejudgeLabel() { const b = $('fo-rejudge'); if (!b) return; const stale = !!(st.stale || !st.judged); b.textContent = stale ? '다시 판정' : '확인'; b.classList.toggle('stale', stale); const sm = $('fo-stale-msg'); if (sm) sm.hidden = !(st.stale && st.loaded); }   // #583 ④ 빨강 안내는 [확인]·[사진으로 넣기] 옆에

    // ── 열기·닫기 ────────────────────────────────────────────────────────────
    async function open() {
        build();
        if (st.open) return; st.open = true;
        $('fo-panel').hidden = false; document.body.classList.add('fo-open');
        try { history.pushState({ foPanel: 1 }, ''); } catch (_) { }
        $('fo-close').focus({ preventScroll: true });
        if (!core()) { $('fo-in-msg').textContent = '⚠ 최종발주 계산 파일을 불러오지 못했어요. 새로고침 후 다시 눌러 주세요.'; return; }
        try {
            await ensureFrame(); fillShip();
            if (!st.byPartner) { st.byPartner = await loadCatalog(); exRender(); exLoad(); }
            else swapRefresh();   // #1385 창을 다시 열 때마다 행사 품목 설정만 새로(단가표 이름은 종전대로 처음 한 번)
        } catch (err) { showError(err); }
        syncInput();
    }
    function close(fromPop) {
        optClose(false); findClose(true);
        if (!st.open) return; st.open = false;
        $('fo-panel').hidden = true; document.body.classList.remove('fo-open');
        if (!fromPop && history.state && history.state.foPanel) { st.skipPop = true; history.back(); }
        if (window.__aoDesk && typeof window.__aoDesk.plusFocus === 'function') window.__aoDesk.plusFocus('final');   // #653-나: 「최종발주」는 [+] 메뉴 안 → 그 일의 바로가기(없으면 [+])로
        else { const b = $('desk-final-now'); if (b) b.focus({ preventScroll: true }); }
    }
    // ── #1383(대표 12/7) 택배예외수량 — 거래처가 다른 곳(효돈 안성센터)에 미리 올려 둔 물량으로 나갈 박스 수를 날마다 사람이 넣음 ──
    //   칸은 그 주 단가표에 예외 단가(pricing.ex_items)가 든 거래처·품목만 · 빈칸·0 = 지금과 완전히 같은 파일 · 넣은 수만큼 「거래처 라벨」 파일이 따로(가르는 규칙 = core splitExcept)
    //   st.exWant = { '거래처\n품목': 친 글자 } · st.exCarry = 이월 잔여(그 발송일 전까지 올린 수 − 나간 박스 · 서버 계산) · 저장 = 파일을 만들 때 그날 값(넣은 수·실제 빠진 박스)
    //   🔴 기본 꺼짐(대표 12/7 「체크로 확인 누르면 반영 · 안 누르면 기본 효돈」): st.exOn[거래처] = 「오늘 안성으로 보냄」 체크 — 꺼져 있으면 이월 잔여가 있어도·칸에 수가 있어도 가르지 않고 저장도 안 함(= 예외 없는 날과 같은 파일)
    //   켜진 채 열리는 날 = 중간발주에서 체크 + [확인]으로 예정을 저장한 날(planOn) · 그날 이미 안성으로 파일을 만든 날
    const exKey = (p, n) => p + '\n' + n, exNum = v => { const n = parseInt(String(v == null ? '' : v).replace(/[^0-9]/g, ''), 10); return n > 0 ? n : 0; };
    const EX_MAX = 99999;   // 서버 저장 한도와 같은 값(invoice-auto.js EX_MAX)
    const exShort = n => { const s = String(n || ''), i = s.lastIndexOf(' - '); return i >= 0 ? s.slice(i + 3) : s; };
    // 상태 한 줄: 켠 날 = 오늘 나갈 수 있는 수(이월 + 오늘) · 끈 날 = 전부 원래 거래처 파일(이월 잔여가 있으면 잊히지 않게 알림)
    function exStateText(p) {
        const c = (st.exceptCfg || {})[p]; if (!c) return ''; const sp = core().shortPartner(p), lab = c.label, car = (st.exCarry || {})[p] || {};
        const carSum = (c.names || []).reduce((s, n) => s + Math.max(0, Math.floor(Number(car[n]) || 0)), 0), addSum = (c.names || []).reduce((s, n) => s + exNum((st.exWant || {})[exKey(p, n)]), 0);
        if ((st.exOn || {})[p]) return carSum + addSum > 0 ? `오늘 ${lab}으로 ${carSum + addSum}박스까지 나가요(이월 ${carSum} + 오늘 ${addSum}).` : `「오늘 ${lab}으로 보냄」을 체크했지만 이월 잔여도 오늘 올리는 수도 0이에요.`;
        if (carSum > 0) return `이월 잔여 ${carSum}박스 있음 · ${lab}으로 보내려면 「오늘 ${lab}으로 보냄」을 체크해 주세요.${addSum > 0 ? ' 넣은 수도 체크해야 쓰여요.' : ''} 체크하지 않으면 전부 ${sp} 파일로 나가요.`;
        return addSum > 0 ? `체크하지 않으면 넣은 수는 쓰이지 않고 전부 ${sp} 파일로 나가요.` : `오늘은 전부 ${sp} 파일로 나가요.`;
    }
    function exStatePaint() { const el = $('fo-ex'); if (!el) return; el.querySelectorAll('[data-ex-state]').forEach(n => { n.textContent = exStateText(n.dataset.exState); }); }
    function exRender() {
        const el = $('fo-ex'); if (!el) return; const cfg = st.exceptCfg;
        if (!cfg || !Object.keys(cfg).length) { el.hidden = true; el.innerHTML = ''; return; }
        st.exWant = st.exWant || {}; st.exOn = st.exOn || {}; const car = st.exCarry || {};
        el.innerHTML = Object.keys(cfg).map(p => { const c = cfg[p], sp = core().shortPartner(p), on = !!st.exOn[p], lab = esc(c.label);
            return `<span class="fo-label">택배예외수량(${lab}) · ${esc(sp)} <span class="fo-ex-sub">오늘 ${lab}에 올리는 수</span></span>
                <label class="fo-check fo-ex-on"><input type="checkbox" data-ex-on="${esc(p)}"${on ? ' checked' : ''}> 오늘 ${lab}으로 보냄</label>
                <div class="fo-ex-rows">${(c.names || []).map((n, i) => { const id = 'fo-ex-' + esc(sp) + '-' + i, t = (car[p] || {})[n] || 0;
                return `<div class="fo-ex-row"><label for="${id}">${esc(exShort(n))}</label><input type="text" inputmode="numeric" autocomplete="off" class="fo-ex-in" id="${id}" data-ex-p="${esc(p)}" data-ex-n="${esc(n)}" value="${esc(st.exWant[exKey(p, n)] || '')}" placeholder="0" aria-describedby="${id}-t"><span class="fo-ex-u">박스</span><span class="fo-ex-t" id="${id}-t">이월 잔여 ${t}박스${(st.exPlanned || {})[exKey(p, n)] && !(st.exTouched || {})[exKey(p, n)] ? ' · 중간발주 때 넣은 예정 수예요' : ''}</span></div>`; }).join('')}</div>
                <p class="fo-ex-carry${on ? '' : ' is-off'}" data-ex-state="${esc(p)}" role="status">${esc(exStateText(p))}</p>
                <p class="fo-hint">체크했을 때만 이월 잔여 + 오늘 올리는 수만큼 「${esc(sp)} ${lab}」 파일이 따로 나와요. 체크하지 않으면 전부 ${esc(sp)} 파일로 나가요. 주문이 더 적으면 남은 수는 다음 발송일로 넘어가고, 주문이 더 많으면 넘는 주문은 ${esc(sp)} 파일로 가요. 제주도·동봉물${c.sizeOk ? '' : '·사이즈 지정'} 줄은 ${esc(sp)} 파일에 남아요.</p>`; }).join('');
        el.hidden = false;
    }
    function exInput(e) {
        const t = e.target; if (!t || !t.dataset) return;
        st.exWant = st.exWant || {}; st.exTouched = st.exTouched || {}; st.exOn = st.exOn || {};
        if (t.dataset.exOn != null) { if (e.type !== 'change') return; st.exOn[t.dataset.exOn] = !!t.checked; st.exOnTouched = true; exRender(); }   // 체크는 칸을 다시 그림(친 글자는 st.exWant 에서 되살림)
        else if (t.classList && t.classList.contains('fo-ex-in')) { if (e.type !== 'input') return; const k = exKey(t.dataset.exP, t.dataset.exN); st.exWant[k] = t.value; st.exTouched[k] = true; exStatePaint(); }   // 치는 중인 글자는 건드리지 않음(숫자만 읽어 씀 · 아래 상태 글만 고침)
        else return;
        if (st.phase === 'result' && st.out) { st.out = null; $('fo-result').hidden = true; $('fo-make-msg').classList.remove('err'); $('fo-make-msg').textContent = '택배예외수량을 바꿨어요. [파일 만들기]를 다시 눌러 주세요.'; }
    }
    async function exLoad() {
        const cfg = st.exceptCfg, date = ($('fo-ship') || {}).value; if (!cfg || !/^\d{4}-\d{2}-\d{2}$/.test(date || '') || typeof window.api !== 'function') return;
        try {
            const r = await window.api('/api/agent-office/final-order/except?date=' + date); if (!r || !r.ok || ($('fo-ship') || {}).value !== date) return;
            if (st.exDate !== date) { st.exWant = {}; st.exTouched = {}; st.exOn = {}; st.exOnTouched = false; st.exDate = date; }   // 날짜가 바뀌면 친 값은 버리고 그날 저장값부터
            st.exCarry = r.carry || {}; st.exSaved = {};   // 이월 잔여 = 서버가 「그 발송일 전 줄만」으로 계산(올린 수 − 나간 박스)
            st.exPlanned = {}; if (!st.exOnTouched) st.exOn = {};   // 사람이 체크를 건드리기 전에는 서버 상태대로(중간발주에서 켠 날 · 이미 안성으로 만든 날만 켜짐)
            st.exPlanSrv = {}; Object.keys(r.planOn || {}).forEach(p => { if (r.planOn[p]) st.exPlanSrv[p] = true; if (r.planOn[p] && !st.exOnTouched) st.exOn[p] = true; });   // exPlanSrv = 서버에 켜짐 표식이 남아 있는 거래처(#1392 끄고 만든 날 지우는 데 씀)
            (r.rows || []).forEach(row => { if ((row.items || []).length) st.exSaved[row.partner] = true; const made = (row.items || []).some(x => x.off !== true && ((x.add != null ? x.add : x.want) > 0 || x.got > 0)); if (made && !st.exOnTouched) st.exOn[row.partner] = true;
                (row.items || []).forEach(x => { const k = exKey(row.partner, x.name), add = x.add != null ? x.add : x.want; if (!st.exTouched[k] && add > 0) st.exWant[k] = String(add); }); });
            // #1383 ㉮ 그날 저장된 올린 수가 없고 중간발주 때 넣은 예정 수가 있으면 칸에 미리 채움(사람이 그대로 두거나 고쳐서 파일을 만들 때 비로소 확정)
            Object.keys(r.plan || {}).forEach(p => Object.keys(r.plan[p] || {}).forEach(n => { const k = exKey(p, n), v = Math.floor(Number(r.plan[p][n]) || 0); if (v > 0 && !st.exTouched[k] && !exNum(st.exWant[k])) { st.exWant[k] = String(v); st.exPlanned[k] = true; } }));
            exRender();
        } catch (e) { /* 못 읽으면 = 빈칸·이월 0(옛 서버 포함) · 넣은 값으로 파일은 그대로 만들어짐 */ }
    }
    // 파일 만들기 직전: 서버 이월 잔여를 다시 읽어 화면이 갖고 있던 값과 견줌 — 다르면 칸의 이월 표시를 새 값으로 바꾸고 파일을 만들지 않음(친 「오늘 올리는 수」는 그대로)
    //   못 읽으면 = 파일을 만들지 않음(이월을 모른 채 가르면 재고보다 많이 나갈 수 있음) · 켠 거래처가 없으면 이월이 필요 없어 안 읽음(= 평소 날은 요청 0 · 종전과 같음)
    async function exRecheck(date) {
        const cfg = st.exceptCfg; if (!cfg || typeof window.api !== 'function') return;
        const ps = Object.keys(cfg).filter(p => (st.exOn || {})[p]); if (!ps.length) return;
        let r = null; try { r = await window.api('/api/agent-office/final-order/except?date=' + date); } catch (e) { r = null; }
        if (!r || !r.ok) throw new Error('이월 잔여를 읽지 못해 파일을 만들지 않았어요. [파일 만들기]를 다시 눌러 주세요. 계속 안 되면 「오늘 ' + cfg[ps[0]].label + '으로 보냄」 체크를 풀면 전부 ' + core().shortPartner(ps[0]) + ' 파일로 만들 수 있어요.');
        const now = r.carry || {}, old = st.exCarry || {}, diff = [];
        ps.forEach(p => (cfg[p].names || []).forEach(n => { const a = Math.floor(Number((old[p] || {})[n]) || 0), b = Math.floor(Number((now[p] || {})[n]) || 0); if (a !== b) diff.push(`${exShort(n)} ${a} → ${b}박스`); }));
        if (!diff.length) return;
        st.exCarry = now; exRender();
        throw new Error(`이월 잔여가 바뀌었어요(${diff.join(' · ')}). 숫자를 확인하고 [파일 만들기]를 다시 눌러 주세요.`);
    }
    // 그날 품목별 셈: add = 오늘 올리는 수 · carry = 이월 잔여 · want = 둘의 합(쓸 수 있는 수) · off = 「오늘 안성으로 보냄」 체크가 꺼짐(올린 수도 0 으로 봄 = 재고에 안 더함)
    function exPlan() {
        const cfg = st.exceptCfg; if (!cfg) return null; const car = st.exCarry || {};
        return Object.keys(cfg).map(p => ({ partner: p, label: cfg[p].label, off: !(st.exOn || {})[p], sizeOk: cfg[p].sizeOk === true, format: cfg[p].format === 'jogong' ? 'jogong' : null,
            items: (cfg[p].names || []).map(n => { const add = (st.exOn || {})[p] ? exNum((st.exWant || {})[exKey(p, n)]) : 0, carry = Math.max(0, Math.floor(Number((car[p] || {})[n]) || 0)); return { name: n, add, carry, want: carry + add }; }) }));
    }
    function exArg() {
        const plan = exPlan(); if (!plan) return null; const out = {}; let any = false;
        plan.forEach(P => P.items.forEach(x => { if (x.want > EX_MAX) throw new Error(`택배예외수량은 한 품목에 이월 잔여와 오늘 올리는 수를 더해 ${EX_MAX.toLocaleString('ko-KR')}박스까지 넣을 수 있어요. 「${exShort(x.name)}」 칸의 수를 고친 뒤 다시 눌러 주세요.`); }));   // 한도를 넘으면 조용히 깎지 않고 알림(친 글자는 그대로 둠)
        plan.forEach(P => { const items = {}; if (!P.off) P.items.forEach(x => { if (x.want > 0) { items[x.name] = x.want; any = true; } }); out[P.partner] = Object.assign({ label: P.label, items, sizeOk: P.sizeOk }, P.format ? { format: P.format } : {}); });
        return any ? out : null;
    }
    // 파일을 만든 뒤 그날 결과(나감 got · 수가 모자라 택배로 남은 over · 잔여 = want − got) — 결과 글과 저장이 같이 씀
    function exSummary(out) {
        const plan = exPlan(); if (!plan) return [];
        return plan.map(P => { const done = ((out.except || []).find(x => x.partner === P.partner) || {}).items || [];
            return Object.assign({}, P, { items: P.items.map(x => { const d = done.find(y => y.name === x.name) || {}, got = P.off ? 0 : (d.got || 0), over = P.off ? 0 : (d.over || 0); return Object.assign({}, x, { got, over, left: Math.max(0, x.want - got) }); }) }); });
    }
    // 예외로 간 주문의 「채널:주문 열쇠」(표식 저장과 같은 꼴 · 주문번호뿐 · 손님 정보 0) — 자동 송장이 그 주문을 건너뛰게(다른 택배사로 직접 발송처리하는 주문)
    function exOrderKeys(out) {
        const res = {}; if (!out || !Array.isArray(out.except)) return res;
        const ik = e => { const r = rawOf(e); return e.ch === 'naver' ? String(r._pid || '') : e.ch === 'coupang' ? String(r._shipmentBoxId || r._orderId || '') + '|' + String(r._vendorItemId || '') : String(r._orderId || '') + '|' + String(r._itemCode || ''); };
        out.except.forEach(x => { const set = new Set(x.keys || []); if (!set.size) return; res[x.partner] = S().merged.filter(e => set.has(keyOf(e))).map(e => e.ch + ':' + ik(e)).filter(k => !/:\|?$/.test(k)).slice(0, 5000); });
        return res;
    }
    function exSave(sum, date) {   // 그날 값 저장 — 올린 것도 나간 것도 없으면(전에 저장한 날이 아니면) 안 씀 = 꺼진 날은 저장 요청 0 · 그날 이미 안성으로 만들었다가 끄고 다시 만들면 그 줄을 0 으로 고쳐 씀(낡은 나간 수·주문 열쇠가 남지 않게) · 같은 날 다시 만들면 통째 교체 · 실패해도 파일 만들기는 성공
        if (!Array.isArray(sum) || typeof window.api !== 'function') return;
        sum.forEach(P => {
            // #1392 끄고 만든 날 = 중간발주가 남긴 켜짐 표식·예정 수도 지움(안 지우면 다시 열 때 켜진 채) · 표식이 있던 날·그날 이미 저장한 날에만 보냄 = 평소 꺼진 날은 요청 0
            if (P.off && ((st.exPlanSrv || {})[P.partner] || (st.exSaved || {})[P.partner])) { const plan = {}; P.items.forEach(x => { plan[x.name] = 0; }); if (st.exPlanSrv) delete st.exPlanSrv[P.partner]; window.api('/api/agent-office/final-order/except-plan', 'POST', { date, partner: P.partner, label: P.label, plan, on: false }).catch(() => {}); }
            if (!P.items.some(x => x.add > 0 || x.got > 0) && !(st.exSaved || {})[P.partner]) return;
            st.exSaved = st.exSaved || {}; st.exSaved[P.partner] = true;
            window.api('/api/agent-office/final-order/except', 'POST', { date, partner: P.partner, label: P.label, items: P.items.map(x => Object.assign({ name: x.name, add: x.add, carry: x.carry, want: x.want, got: x.got, over: x.over }, P.off ? { off: true } : {})), keys: P.off ? [] : (P.keys || []) }).catch(() => { toast('택배예외수량 저장에 실패했어요. 잔여 계산에 필요하니 [파일 만들기]를 한 번 더 눌러 주세요', 7000); });
        });
    }
    function exNoteHtml() {   // 결과 화면 한 줄(대표가 최종발주 뒤 보는 숫자 = 나감·잔여)
        const sum = (st.exLast || []).filter(P => P.items.some(x => x.want > 0)); if (!sum.length) return '';
        const one = P => { const sp = core().shortPartner(P.partner);
            if (P.off) return `${esc(sp)} ${esc(P.label)} 오늘은 안 보냄 · ` + P.items.filter(x => x.want > 0).map(x => `${esc(exShort(x.name))} 잔여 <b>${x.left}박스</b>(이월 ${x.carry} + 오늘 ${x.add})`).join(' · ');
            return `${esc(sp)} ${esc(P.label)} ` + P.items.filter(x => x.want > 0).map(x => `${esc(exShort(x.name))} 나감 <b>${x.got}박스</b> · 잔여 <b>${x.left}박스</b>(이월 ${x.carry} + 오늘 ${x.add})${x.over > 0 ? ` · ${x.over}박스는 ${esc(sp)} 택배로` : ''}`).join(' / '); };
        return `<p class="fo-jeju fo-note ink" id="fo-ex-result"><span class="fo-note-k">택배예외수량:</span> ${sum.map(one).join(' / ')} <span class="fo-settle-note">잔여는 다음 발송일로 넘어가요</span></p>`;
    }
    function swapRefresh() { try { if (typeof window.api !== 'function') return; window.api('/api/invoice/catalog').then(r => { if (r && r.byPartner) { st.swapCfg = r.swap || null; st.exceptCfg = r.except || null; exRender(); exLoad(); } }).catch(() => {}); } catch (e) { /* 못 읽으면 앞 값 그대로 */ } }
    async function loadCatalog() {
        const r = typeof window.api === 'function' ? await window.api('/api/invoice/catalog') : await (await fetch('/api/invoice/catalog', { headers: { Authorization: 'Bearer ' + localStorage.getItem('jwt_token') } })).json();
        if (!r || !r.byPartner) throw new Error('품목별 금액(단가표)을 불러오지 못했어요.');
        if (!Object.keys(r.byPartner).length) throw new Error('이번 주 품목별 금액이 등록돼 있지 않아요. 먼저 등록한 뒤 다시 눌러 주세요.');
        st.swapCfg = r.swap || null;   // #1385 행사 품목 바꿔 잡기 설정(없으면 null = 종전 그대로)
        st.exceptCfg = r.except || null;   // #1383 택배예외 단가가 든 거래처·품목(없으면 null = 칸이 안 뜸)
        return r.byPartner;
    }
    function fillShip() {
        const sel = $('fo-ship'), cal = st.cal; if (!cal) return;
        const cur = sel.dataset.filled && cal.shipDays.includes(sel.value) ? sel.value : cal.suggested;   // 고른 날이 새 달력에 없으면(날이 바뀜) 추천일로
        sel.innerHTML = cal.shipDays.map(d => `<option value="${d}"${d === cur ? ' selected' : ''}>${esc(dateLabel(d))}${d === cal.realToday ? ' · 오늘' : ''}${d === cal.suggested ? ' · 다음 발송일' : ''}</option>`).join('');
        sel.disabled = false; sel.dataset.filled = '1';
        $('fo-ship-note').textContent = cal.suggested === cal.realToday ? '오늘 발송분 기준이에요(정오 전). 바꿀 수 있어요.' : `오늘(${md(cal.realToday)}) 발송은 끝난 것으로 보고 ${md(cal.suggested)} 발송분 기준이에요. 바꿀 수 있어요.`;
    }
    function syncInput() {
        if (!st.built) return;
        const haveCash = !!st.cash || st.cashNone;
        const ready = !!st.cal && !!st.byPartner && haveCash && !st.busy;
        $('fo-start').disabled = !ready; $('fo-start').hidden = st.loaded;
        $('fo-memo-sec').hidden = !st.loaded;   // #572 메모 칸은 주문을 불러온 뒤에
        $('fo-rejudge').hidden = !st.loaded; $('fo-rejudge').disabled = !haveCash || st.busy || st.ai.running;
        { const ap = $('fo-om-apply'); if (ap) ap.disabled = !st.loaded || st.busy || st.ai.running || OMF.busy; }   // #861
        // #575(대표 10/7): 버튼 이름 = 평소 [확인] · 메모·현금파일·기준일이 바뀌어 판정이 낡으면 [다시 판정] — 판정하면 다시 [확인]
        syncRejudgeLabel();
        $('fo-memo-photo').disabled = !st.loaded || st.busy || !!st.memoAsk;
        $('fo-reload').hidden = !st.loaded; $('fo-reload').disabled = !ready || st.ai.running;
        $('fo-cash-none').checked = st.cashNone;
        // #548: 파일을 고른 뒤에는 「오늘은 없음」을 누를 수 없다(파일을 빼거나 초기화하면 다시 눌림) — 「없음」 상태에서 파일을 고르면 파일이 우선
        if (!st.busy) $('fo-cash-none').disabled = !!st.cash;
        $('fo-cash-none').closest('.fo-check').classList.toggle('off', !!st.cash);
        $('fo-cash-clear').hidden = !st.cash; $('fo-cash-clear').disabled = st.busy;
        const note = $('fo-cash-note');
        if (st.cash) note.textContent = st.cash.ok ? `${st.cashName} · ${st.cash.rows.length}행(현금 ${st.cash.rows.filter(r => r.bang).length}행 · 그 밖 ${st.cash.rows.filter(r => !r.bang).length}행)` : `${st.cashName} · ⚠ ${st.cash.error}`;
        else note.textContent = st.cashNone ? '현금파일 없이 진행해요.' : '현금, 입력삭제 건의 주소 줄이 적힌 엑셀(13칸 양식). 없으면 「오늘은 없음」을 체크해요.';
        note.classList.toggle('err', !!(st.cash && !st.cash.ok));
        if (st.loaded && !st.busy) omInsert();   // #850 메모 칸이 열린 뒤 = 발주 메모함 오늘 몫을 한 번 넣음(기준 발송일이 바뀌면 바꿔 넣음)
    }
    async function readCash(file) {
        try {
            const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
            const aoa = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: false, defval: '' });
            st.cash = core().parseCash(aoa); st.cashName = file.name; st.cashNone = false;
            omMergeCash();   // #850 엑셀을 (다시) 고르면 메모함 현금 줄을 뒤에 합침
        } catch (err) { st.cash = { ok: false, error: '엑셀을 읽지 못했어요(' + (err && err.message ? err.message : err) + ')', rows: [] }; st.cashName = file.name; st.cashNone = false; }
        markStale(); syncInput();
    }

    // ── ② 주문 불러오기 ─────────────────────────────────────────────────────
    function drawProgress(extra) {
        const row = c => { const s = st.chState[c] || { t: '기다리는 중' }; return `<li data-k="${s.fail ? 'err' : s.done ? 'done' : s.run ? 'work' : 'wait'}"><b>${CH_LABEL[c]}</b><span>${esc(s.t)}</span></li>`; };
        $('fo-progress').hidden = false;
        $('fo-progress').innerHTML = `<h3>주문 불러오기</h3><ul class="fo-ch">${CH.map(row).join('')}</ul>${extra || ''}`;
    }
    async function clickLoad(ch) {
        const doc = D(), btn = doc.getElementById('btn-' + ch), t0 = Date.now();
        st.chState[ch] = { run: true, t: '불러오는 중' }; drawProgress();
        btn.click(); st.fetchCount++;
        const tick = setInterval(() => { st.chState[ch].t = `불러오는 중 (${Math.round((Date.now() - t0) / 1000)}초)`; drawProgress(); }, 1000);
        try {
            for (let i = 0; i < 50 && !btn.disabled; i++) await sleep(20);          // 클릭 직후 disabled 가 걸린다
            while (btn.disabled) { if (Date.now() - t0 > 6 * 60e3) throw new Error(CH_LABEL[ch] + ' 조회가 6분 넘게 끝나지 않았어요.'); await sleep(200); }
        } finally { clearInterval(tick); }
        const msg = (doc.getElementById('msg-' + ch).textContent || '').trim();
        if (sessionLost()) throw new Error('로그인이 풀렸어요.');
        const n = ch === 'naver' ? (S().naver ? S().naver.rows.length : 0) : (S()[ch] || []).length;
        st.chState[ch] = /^⚠/.test(msg) || !msg ? { fail: true, t: msg ? msg.replace(/^⚠\uFE0F?\s*/, '') : '응답이 없었어요' } : { done: true, t: `${n}건${ch === 'naver' && S().naver ? (k => k ? `(직영몰 ${k}건)` : '')(S().naver.rows.filter(r => r && r._store === 'biz').length) : ''}` };
        drawProgress();
    }
    async function loadChannels(list) { for (const ch of list) await clickLoad(ch); }   // 하나씩(동시에 누르면 v2 재판정이 겹친다)
    async function start() {
        clearMsg(); st.phase = 'loading'; st.loaded = false; st.judged = false; st.dec = new Map([...st.dec].filter(([id]) => !/^(ord|split|samb|memo):/.test(id))); st.draft = new Map(); st.ai = newAi(); st.patch = new Map(); st.patchSrc = new Map(); st.recvFix = []; st.ordMemo = new Map(); st.chat.cand = []; st.chat.pending = null; st.out = null;   /* 주문에 묶인 결정만 지운다(메모 줄·현금파일·거래처 결정은 내용 기준이라 유지) */ st.files = []; $('fo-review').hidden = true; $('fo-result').hidden = true;
        await ensureFrame();
        st.chState = {}; drawProgress();
        await loadChannels(CH);
        await afterLoad();
    }
    async function afterLoad() {
        const failed = CH.filter(c => st.chState[c] && st.chState[c].fail);
        if (failed.length) {
            const all = failed.length === CH.length;
            drawProgress(`<div class="fo-acts"><button type="button" class="fo-btn primary" data-fo-load="retry">실패한 ${failed.map(c => CH_LABEL[c]).join('·')} 다시 불러오기</button>${all ? '' : `<button type="button" class="fo-btn" data-fo-load="skip">${failed.map(c => CH_LABEL[c]).join('·')} 없이 계속</button>`}</div><p class="fo-hint">실패한 채널의 주문은 결과 파일에 들어가지 않아요.</p>${all ? '' : `<p class="fo-hint">없이 계속하면 오늘 그 채널 주문은 내일 발주로 넘어가요.</p>`}`);   /* #1398 안내 한 줄(단추·판정 무접촉) */
            st.loaded = false; st.phase = 'loading'; return;   // 버튼(다시 불러오기 / 없이 계속)을 눌러야 넘어간다
        }
        st.loaded = true; st.loadedOn = kstToday(); st.loadedAt = Date.now();
        st.cal = S().calendar; fillShip();   // 다시 불러온 경우 달력(오늘·발송 가능일)을 새로
        await loadInsert();
        await judge();
    }
    // #1052(대표 11/8 「고」): 첫 흐름 = 메모함 오늘 몫 먼저 → 판정 1회 → AI 1회(종전 = 빈 메모로 판정 → 메모함 넣기 → [다시 판정] → AI 또) · 실패·404·0줄 = 종전처럼 판정만
    //   omInsert 끝 markStale 은 phase loading 이라 조용함 · 이미 넣은 날짜(다시 불러오기)는 종전 조건대로 no-op
    async function loadInsert() { try { await omInsert(false, true); } catch (e) { console.warn('[최종발주] 메모함 먼저 넣기 실패(판정만):', e && e.message); } }

    // ── ③ 판정 → 카드 ───────────────────────────────────────────────────────
    async function judge() {
        clearMsg();
        if (!st.loaded) throw new Error('먼저 주문을 불러와 주세요.');
        if (!st.cash && !st.cashNone) throw new Error('현금파일을 고르거나 「오늘은 없음」을 체크해 주세요.');
        const cal = st.cal, ship = $('fo-ship').value;
        if (!cal.shipDays.includes(ship)) throw new Error('기준 발송일을 다시 골라 주세요(토요일·발송휴무일은 안 돼요).');
        const sz = core().sizeLines($('fo-memo').value); st.sizeLines = sz.sizes; st.upLines = sz.ups || []; st.sizeBad = sz.bad || [];   // #548 「번호 + 사이즈」 줄 — 사이즈 낱말은 떼고 나머지만 종전 규칙으로
        // #570: 사이즈 말이 있는데 못 읽은 줄(「2S싸이즈」 「S size로」 같은 꼴) — 조용히 「오늘 발송」 줄로 읽히지 않게 줄별 표시와 대화 답에서 알린다
        { const got = new Set(sz.sizes.map(z => z.srcLine));
          st.sizeMiss = String($('fo-memo').value || '').split('\n').map((raw, i) => ({ srcLine: i, raw: raw.replace(/\r/g, '').trim() }))
              .filter(x => !got.has(x.srcLine) && LINEISH.test(x.raw) && SIZE_HINT.test(x.raw.replace(LINEISH, ' '))); }
        // #883 「번호 13과로」 과수 줄 — 사이즈 줄을 뗀 글에서 한 번 더(옛 core 면 없음 = 종전 그대로)
        const gw = typeof core().gwaLines === 'function' ? core().gwaLines(sz.text) : { text: sz.text, gwas: [], bad: [] }; st.gwaLines = gw.gwas; st.gwaBad = gw.bad || [];
        st.prep = core().prepLines(gw.text, { realToday: cal.realToday, shipDays: cal.shipDays, noShip: [...cal.noShip], shipDate: ship });
        dayGuard();
        st.judged = false; st.out = null; st.files = []; $('fo-result').hidden = true;
        const s = S();
        s.merged.forEach(e => { e.userTouched = false; });   // 카드 결정은 판정 뒤에 다시 건다 — 앞선 결정의 흔적(제외 체크)이 카드가 사라진 주문에 남지 않게(워커2 재현 C)
        s.shipDate = ship; D().getElementById('ln-all').value = st.prep.v2Text;
        // v2 saveLines 는 실패를 안에서 삼킨다(안내 칸에 글만 적음) → 판정 결과(today)가 새로 채워졌는지로 성공을 확인한다(워커2 재현 A)
        { const nk = omNormKeys(); s.merged.forEach(e => { if (nk.has(keyOf(e))) e.indivOff = true; }); }   // #970 점검 ① 첫 판정부터 v2 가 일반발송으로 보게(손님 메모 뒤 날짜 = 오늘 안 나감 · 두 번째 판정과 같음)
        const prevToday = s.today; s.today = null;
        await IVT().saveLines(s);
        if (sessionLost()) { s.today = prevToday; throw new Error('로그인이 풀렸어요.'); }
        if (!s.today) { s.today = prevToday; const why = (D().getElementById('res-all').textContent || '').replace(/^⚠\uFE0F?\s*/, '').trim(); throw new Error('판정을 끝내지 못했어요' + (why ? `(${why})` : '') + '. 잠시 뒤 [다시 판정]을 눌러 주세요.'); }
        if (s.shipDate !== ship) throw new Error(`기준 발송일이 ${s.shipDate}로 잡혔어요. 다시 골라 주세요.`);
        st.cal = s.calendar; st.phase = 'review'; st.stale = false; st.judged = true;
        s.merged.forEach(e => { e._indivOff = !!e.indivOff; });   // #886 v2 applyLines 가 e.indivOff 주문은 입력삭제로 안 셈(그 표시 그대로) · 결정은 applyOrderDecisions 가 다시 건다
        buildCards(); applyOrderDecisions(); if (st.ai.done) aiToCards(); else renderSummaryOnly();   // 결정을 건 뒤 상태로 카드를 한 번 더 만든다(현금파일 대조 문구가 결정 전 상태로 뜨지 않게)
        st.autoAi = true;   // #520: 판정이 끝나면 AI 읽기를 버튼 없이 1회 시작한다(run() 이 끝난 뒤 — 읽을 메모가 앞서 읽은 것과 같으면 다시 읽지 않는다)
    }
    // 주문을 불러온 날이 지나면 멈춘다 — v2의 날짜 가드는 [다시 판정] 때마다 기준이 오늘로 다시 적혀, 전날 불러온 주문으로 파일이 만들어질 수 있다(워커2 재현 D)
    function dayGuard() { if (st.loadedOn && st.loadedOn !== kstToday()) throw new Error(`주문을 ${md(st.loadedOn)}에 불러왔어요. [주문 다시 불러오기]를 눌러 오늘 주문으로 다시 해 주세요.`); }
    // 그 주문이 속한 보내는이 카드(묶음 카드일 수 있다)의 결정
    const sambDec = e => { const id = st.sambCard && st.sambCard.get(keyOf(e)); return id ? st.dec.get(id) : undefined; };
    function senderMap() {   // 직원 메모의 보내는이 지정(확실한 것 + 카드에서 사람이 확정한 것) → 주문 키별
        const list = [];
        (st.prep.senders || []).forEach(sd => {
            if (!sd.ambiguous) { list.push(sd); return; }
            const d = st.dec.get('samb-line:' + sd.srcLine + ':' + sd.raw);
            if (d && d.use && d.name) list.push({ ...sd, name: d.name, phone: d.phone || '', addr: d.addr || '', ambiguous: false });
        });
        const orders = S().merged.map(e => ({ key: keyOf(e), digits: buyerTel(e), ids: idsOf(e), recipient: String(e.conv['수취인명'] || '').trim() }));
        const res = core().applySenders(list, orders);
        res.line = new Set(res.byKey.keys());   // 메모 줄로 지정한 주문(이 주문은 보내는이 카드를 띄우지 않는다)
        // #509: 손님 메모가 애매해 v2가 안 바꾼 주문 — 카드에서 사람이 직접 적어 넣은 보내는이(메모 줄 지정이 있으면 그쪽이 우선)
        S().merged.forEach(e => { const k = keyOf(e), d = sambDec(e); if (d && d.use && d.name && !res.byKey.has(k)) res.byKey.set(k, { name: d.name, phone: d.phone || null, addr: d.addr || null }); });
        return res;
    }
    function reasonOf(e) {
        if (e.req) {
            const l = e.req;
            if (e.reqKind === 'past') return `메모 줄의 요청일(${md(l.date)})이 지난 날짜예요.`;
            if (e.reqKind === 'nodate') return '메모 줄에 날짜가 없어요.';
            if (e.reqKind === 'partial') return `메모 줄 「${l.note}」 — 일부만 지정돼 있어요.`;
        }
        const p = e.parse;
        if (p && p.kind === 'arrive') return `${p.reqDate} 도착 요청 — 기준일에 보내도 닿을 수 있어 확인이 필요해요.`;
        if (p && p.kind === 'ship') return `${p.reqDate} 발송 요청`;
        const ai = aiOf(e);
        return ai && ai.why ? 'AI가 읽음: ' + ai.why : '손님 메모에 날짜 표현이 있는데 뜻이 분명하지 않아요.';
    }
    // #548 받는 분 번호로 적힌 메모 줄 — 번호 전체가 「수취인연락처1/2」와 같은 주문(자리표시 번호·8자리 미만은 제외). 끝자리만 같은 것은 보지 않는다.
    const NO_TEL = new Set(['01000000000', '0000000000', '00000000000']);
    function recvMatches(l) {
        const d = String((l && l.digits) || ''); if (d.length < 8 || NO_TEL.has(d)) return [];
        return S().merged.filter(e => [e.conv['수취인연락처1'], e.conv['수취인연락처2'], rawOf(e)['수취인연락처1'], rawOf(e)['수취인연락처2']].some(v => digitsOf(v) === d));
    }
    // #548 「번호 + 사이즈」 줄: 그 번호(구매자 번호 또는 주문번호)의 주문 중 귤 품목(옵션 이름에 「귤」)에만 「2S사이즈로!」 꼬리. 황금향 같은 과수 지정 품목은 건드리지 않고 참고 목록에만.
    //   본 화면 실코드(app.js addSizeSuffix)는 손님 메모에 사이즈 말이 있으면 품목을 가리지 않고 붙인다 — 직원 줄은 대표 뜻대로 귤만.
    function sizeApply() {
        const s = S(), tails = new Map(), res = new Map(), info = [], boxes = new Map(), asks = new Map();
        // #850-f 같은 주문에 사이즈만 다른 메모 줄 둘(예 S · 2S) — 뒤 줄이 조용히 덮던 것 → 확인 카드에서 고른 것만 붙임(같은 사이즈 둘이면 한 번만)
        const szWant = new Map();   // 주문 키 → { e, sizes: Set, raws }
        (st.sizeLines || []).forEach(z => {
            if (z.parts) return;
            s.merged.filter(e => ((z.digits.length >= 8 && !NO_TEL.has(z.digits) && buyerTel(e) === z.digits) || idsOf(e).includes(z.key)) && sizeItem(e.conv['옵션정보'])).forEach(e => {
                const k = keyOf(e), w = szWant.get(k) || { e, sizes: new Set(), raws: [] }; w.sizes.add(String(z.size).toUpperCase()); if (!w.raws.includes(z.raw)) w.raws.push(z.raw); szWant.set(k, w);
            });
        });
        const szDup = new Map();   // 묶음 id → { id, keys, sizes, raws, e }(같은 줄 짝이면 한 카드)
        szWant.forEach((w, k) => { if (w.sizes.size < 2) return; const sz = [...w.sizes], id = 'lsz:' + w.raws.slice().sort().join('|'); const g = szDup.get(id) || { id, keys: [], sizes: sz, raws: w.raws, es: [] }; g.keys.push(k); g.es.push(w.e); szDup.set(id, g); });
        const szOf = k => { for (const g of szDup.values()) if (g.keys.includes(k)) { const d = st.dec.get(g.id); return { g, pick: d && d !== 'skip' && g.sizes.includes(d) ? d : null, done: st.dec.has(g.id) }; } return null; };
        st.sizeDup = [...szDup.values()];
        (st.sizeLines || []).forEach(z => {
            const hit = s.merged.filter(e => (z.digits.length >= 8 && !NO_TEL.has(z.digits) && buyerTel(e) === z.digits) || idsOf(e).includes(z.key));
            if (!hit.length) { const rv = recvMatches(z); res.set(z.srcLine, rv.length ? { k: 'warn', t: '받는 분 번호', rv } : { k: 'none', t: '주문 없음' }); return; }
            if (z.parts) {   // #601(대표 10/9 「1건 S · 1건 M」): 박스마다 다른 사이즈 — 귤 로얄과 주문의 박스 수에 맞춰 나눈다(안 맞으면 붙이지 않고 확인 카드)
                const okP = hit.filter(e => sizeItem(e.conv['옵션정보'])), txt = z.parts.map(p => p.size + '사이즈 ' + p.n + '박스').join(' · ');   // #607: 「S사이즈 1박스 · M사이즈 1박스」
                if (!okP.length) { res.set(z.srcLine, { k: 'warn', t: '귤 로얄과 주문 없음', tip: '사이즈를 붙일 귤 로얄과 주문이 없어요' }); return; }
                const sum = z.parts.reduce((a, p) => a + p.n, 0), qs = okP.map(qtyNow), T = qs.reduce((a, b) => a + b, 0);
                let done = [], why = '', note = '';
                if (okP.length === 1 || (T !== sum && qs.filter(q => q === sum).length === 1)) {   // 주문 한 줄(또는 박스 수가 맞는 한 줄)
                    const at = okP.length === 1 ? 0 : qs.indexOf(sum), r = core().boxTails(z.parts, qs[at]);
                    if (r.ok) { boxes.set(keyOf(okP[at]), r.boxes); done = [okP[at]]; note = r.note || ''; } else why = r.why;
                } else if (T === sum) {   // 같은 구매자 여러 줄 · 박스 합이 맞음 → 적은 순서대로 나눠 붙인다
                    const flat = z.parts.flatMap(p => Array(p.n).fill(p.size + '사이즈로!')); let at = 0;
                    okP.forEach((e, i) => { const g = boxGroup(flat.slice(at, at + qs[i])); at += qs[i]; if (g.length === 1) tails.set(keyOf(e), g[0].tail); else boxes.set(keyOf(e), g); }); done = okP;
                } else why = `메모 줄은 ${sum}건인데 이 손님의 귤 로얄과 주문은 ${okP.length}줄 ${T}박스예요`;
                if (done.length) info.push({ t: `메모 줄로 박스별 사이즈: ${z.raw} → 귤 로얄과 ${done.length > 1 ? done.length + '줄 ' : ''}${txt}${note ? ' · ' + note : ''}`, keys: done.map(keyOf), line: z.srcLine });
                if (why || note) asks.set(z.srcLine, { raw: z.raw, why, note });
                res.set(z.srcLine, why ? { k: 'warn', t: '박스 수 다름', tip: why, box: true } : note ? { k: 'warn', t: `박스별 사이즈 ${txt} · ${note}`, n: done.length, tip: note, box: true } : { k: 'ok', t: `박스별 사이즈 ${txt}`, n: done.length, box: true });
                return;
            }
            const okAll = hit.filter(e => sizeItem(e.conv['옵션정보'])), tail = z.size + '사이즈로!';
            const dupOpen = okAll.filter(e => { const x = szOf(keyOf(e)); return x && !x.done; });   // 아직 안 고른 겹침 = 이 줄로는 안 붙임
            const okE = okAll.filter(e => { const x = szOf(keyOf(e)); return !x || (x.pick && x.pick === String(z.size).toUpperCase()); });
            okE.forEach(e => tails.set(keyOf(e), tail));
            if (dupOpen.length) { res.set(z.srcLine, { k: 'warn', t: '사이즈 요청 둘 — 고르기', n: dupOpen.length, tip: '같은 손님에 다른 사이즈 줄이 또 있어요 — 아래 카드에서 하나를 골라 주세요' }); return; }
            if (okAll.length && !okE.length) { const sk = okAll.some(e => { const x = szOf(keyOf(e)); return x && x.done && !x.pick; }); res.set(z.srcLine, { k: 'ok', t: sk ? '사이즈 안 붙임' : '다른 사이즈로 정함', n: okAll.length, tip: '같은 손님의 사이즈 요청 둘 중 다른 쪽을 골랐어요' }); return; }
            const no = new Map(); hit.filter(e => !okE.includes(e)).forEach(e => { const o = core().stripTail(String(e.conv['옵션정보'] || ''), inCatalog); no.set(o, (no.get(o) || 0) + 1); });
            no.forEach((n, o) => info.push({ t: `사이즈 지정 대상 아님: ${o} ${n}건 (메모 줄 「${z.raw}」 — 귤 로얄과 주문에만 붙여요 · 선물용 제외)`, keys: hit.filter(e => !okE.includes(e) && core().stripTail(String(e.conv['옵션정보'] || ''), inCatalog) === o).map(keyOf), line: z.srcLine }));
            if (okE.length) info.push({ t: `메모 줄로 사이즈 지정: ${z.raw} → 귤 주문 ${okE.length}건에 「${tail}」`, keys: okE.map(keyOf), line: z.srcLine });
            // #570: 「s사이즈 2건」처럼 건수를 적었는데 실제 주문 수와 다르면 붙이되 표시로 알린다(v2 의 「건수 다름」과 같은 뜻)
            const cntOff = z.expect != null && z.expect !== hit.length;
            if (cntOff) info.push({ t: `건수 다름: ${z.raw} — 적은 건수 ${z.expect}건 · 실제 주문 ${hit.length}건(귤 로얄과 ${okE.length}건에 붙임)`, line: z.srcLine });
            res.set(z.srcLine, okE.length ? (cntOff ? { k: 'warn', t: `건수 다름 ${hit.length}건 · 사이즈 ${okE.length}건`, n: okE.length, tip: `적은 건수 ${z.expect}건인데 실제 주문 ${hit.length}건 — 귤 로얄과 ${okE.length}건에 붙였어요` } : { k: 'ok', t: `사이즈 지정 ${okE.length}건`, n: okE.length }) : { k: 'warn', t: '귤 로얄과 주문 없음', tip: '사이즈를 붙일 귤 로얄과 주문이 없어요' });
        });
        // #583 ⑥ 「번호 업그레이드」 줄: 카드에서 고른 사이즈(st.dec)를 그 손님의 귤 로얄과 주문에 붙인다
        const upRes = new Map();
        (st.upLines || []).forEach(u => {
            const id = 'lup:' + u.srcLine + ':' + u.raw, d = st.dec.get(id), size = /^(?:2S|S|M)$/.test(String(d || '')) ? d : null;
            const hit = s.merged.filter(e => (u.digits.length >= 8 && !NO_TEL.has(u.digits) && buyerTel(e) === u.digits) || idsOf(e).includes(u.key));
            const okE = hit.filter(e => sizeItem(e.conv['옵션정보']));
            if (size && okE.length) { okE.forEach(e => tails.set(keyOf(e), size + '사이즈로!')); info.push({ t: `메모 줄(업그레이드)로 사이즈 지정: ${u.raw} → 귤 로얄과 주문 ${okE.length}건에 「${size}사이즈로!」`, keys: okE.map(keyOf), line: u.srcLine }); }
            upRes.set(u.srcLine, { id, hit, okE, size, skip: d === 'skip' });
        });
        st.upRes = upRes;
        // #1140(대표 11/13 실사고 「S싸이즈로 … 지난번 2s는 작아서」 → 2S 로 나감): 손님 메모의 사이즈 말이 애매해 v2 가 꼬리를 안 붙인 귤 로얄과 주문 = 「사이즈 확인」 카드 한 장(같은 구매자·같은 메모 묶음)
        //   고르기 전엔 안 붙음 · 고른 사이즈만 꼬리 · 메모 줄(번호 + 사이즈)·박스별·직접 고침으로 이미 정해진 주문은 카드 없음(종전 길 우선) · 판정 = app.js sizeAmbig(전역 · 없으면 이 길 통째 건너뜀)
        const ambG = new Map();
        if (typeof sizeAmbig === 'function') s.merged.forEach(e => {
            const opt = String(e.conv['옵션정보'] || ''), k = keyOf(e), p = st.patch.get(k);
            if (!sizeItem(opt) || /사이즈로!\s*$/.test(opt) || e.individual || (e.excluded && !e.userTouched)) return;
            if (tails.has(k) || boxes.has(k) || szOf(k) || (p && (p.tail != null || p.boxes)) || (st.omBoxes && st.omBoxes.get(k))) return;
            const raw = rawOf(e), memo = String(raw['배송메세지'] || raw['배송메시지'] || e.conv['배송메세지'] || '').trim();
            if (!memo || !sizeAmbig(memo)) return;
            const id = 'lszm:' + e.ch + '|' + (buyerTel(e) || keyOf(e)) + '|' + memo, g = ambG.get(id) || { id, keys: [], es: [], memo };
            g.keys.push(k); g.es.push(e); ambG.set(id, g);
        });
        ambG.forEach(g => {
            const d = st.dec.get(g.id); if (!/^(?:2S|S|M)$/.test(String(d || ''))) return;
            g.keys.forEach(k => tails.set(k, d + '사이즈로!'));
            info.push({ t: `사이즈 확인(손님 메모)으로 정함: 「${g.memo}」 → 귤 로얄과 주문 ${g.keys.length}건에 「${d}사이즈로!」`, keys: g.keys });
        });
        st.sizeAmb = [...ambG.values()];
        gwaApply(s, tails, boxes, res, info);
        st.sizeTail = tails; st.sizeBoxes = boxes; st.boxAsk = asks; st.sizeRes = res; return info;
    }
    // #883(대표 10/27 「사이즈·과수」) 메모 칸 과수 줄(core gwaLines) — 그 번호(구매자 번호·주문번호) 주문 중 만감류만 옵션 끝에 「13과로!」(#856 꼬리 꼴 = 사이즈 꼬리와 같은 자리)
    //   만감류 = 황금향·한라봉·레드향·천혜향(🔴 카라향 제외 = 대표 10/27 · 「만감」 일반어는 옵션 이름에 없어 안 넣음) · 그 밖 품목 = 안 붙이고 카드 · 박스마다 = boxTails
    //   같은 주문에 과수만 다른 줄 둘 = 고르기 카드(고르기 전엔 안 붙음) · 같은 번호에 사이즈 줄과 과수 줄이 같이 있으면 확인 카드(각자 품목에 붙음)
    const GWA_ITEM = /황금향|한라봉|레드향|천혜향/, GWA_NOT = /카라향/;
    const gwaItem = o => { const b = core().stripTail(String(o || ''), inCatalog); return GWA_ITEM.test(b) && !GWA_NOT.test(b); };
    const GWA_WHY = '과수 지정은 만감류(황금향·한라봉·레드향·천혜향)만이에요';
    function gwaApply(s, tails, boxes, res, info) {
        const ask = [], zs = st.gwaLines || [];
        const hitOf = z => s.merged.filter(e => (z.digits.length >= 8 && !NO_TEL.has(z.digits) && buyerTel(e) === z.digits) || idsOf(e).includes(z.key));
        const want = new Map();
        zs.forEach(z => { if (z.parts) return; hitOf(z).filter(e => gwaItem(e.conv['옵션정보'])).forEach(e => { const k = keyOf(e), w = want.get(k) || { e, tails: new Set(), raws: [] }; w.tails.add(z.tail); if (!w.raws.includes(z.raw)) w.raws.push(z.raw); want.set(k, w); }); });
        const dup = new Map();
        want.forEach((w, k) => { if (w.tails.size < 2) return; const id = 'lgwad:' + w.raws.slice().sort().join('|'), g = dup.get(id) || { id, keys: [], tails: [...w.tails], raws: w.raws, es: [] }; g.keys.push(k); g.es.push(w.e); dup.set(id, g); });
        const dOf = k => { for (const g of dup.values()) if (g.keys.includes(k)) { const d = st.dec.get(g.id); return { pick: d && d !== 'skip' && g.tails.includes(d) ? d : null, done: st.dec.has(g.id) }; } return null; };
        dup.forEach(g => ask.push({ id: g.id, title: `같은 손님에 과수 요청이 둘이에요(${g.tails.join(' · ')})`, es: g.es, raws: g.raws, why: '과수만 다른 메모 줄이 둘이에요 — 하나를 골라 주세요', note: '고른 과수만 만감류 주문에 붙여요 · 「안 붙임」이면 과수 없이 나가요', choices: [...g.tails.map((t, i) => [t, t, i ? 0 : 1]), ['skip', '안 붙임']] }));
        zs.forEach(z => {
            const hit = hitOf(z);
            if (!hit.length) {
                const rv = recvMatches(z);
                if (rv.length) { res.set(z.srcLine, { k: 'warn', t: '받는 분 번호', tip: '구매자가 아니라 받는 분 번호예요 — 과수를 붙이지 않았어요' }); ask.push({ id: 'lgwa:' + z.srcLine + ':' + z.raw, title: z.raw, es: rv, why: '이 번호는 구매자가 아니라 받는 분 번호예요 — 과수를 붙이지 않았어요', note: '구매자 번호(또는 주문번호)로 메모 줄을 고쳐 [다시 판정]을 눌러 주세요' }); }
                else res.set(z.srcLine, { k: 'none', t: '주문 없음' });
                return;
            }
            const ok = hit.filter(e => gwaItem(e.conv['옵션정보'])), no = hit.filter(e => !ok.includes(e) && !tails.has(keyOf(e)) && !boxes.has(keyOf(e)));   // 사이즈 줄로 꼬리가 붙은 귤 주문은 묻지 않음(같은 손님 사이즈+과수 = 아래 카드 하나)
            if (no.length) ask.push({ id: 'lgwa:' + z.srcLine + ':' + z.raw, title: z.raw, es: no, why: GWA_WHY, note: ok.length ? `만감류 주문 ${ok.length}건에는 붙였어요 · 위 주문은 과수 없이 나가요` : '이 줄로는 과수를 붙이지 않았어요 — 위 주문은 과수 없이 나가요' });
            if (!ok.length) { res.set(z.srcLine, { k: 'warn', t: '만감류 주문 없음', tip: GWA_WHY }); return; }
            if (z.parts) {
                const txt = z.parts.map(p => p.size.replace(/로!$/, '') + ' ' + p.n + '박스').join(' · ');
                const r = ok.length === 1 ? core().boxTails(z.parts, qtyNow(ok[0]), x => x) : { ok: false, why: `박스별 과수는 주문 한 줄에만 붙여요 — 이 손님 만감류 주문이 ${ok.length}줄이에요` };
                if (!r.ok) { res.set(z.srcLine, { k: 'warn', t: '박스 수 다름', tip: r.why, box: true }); ask.push({ id: 'lgwab:' + z.srcLine + ':' + z.raw, title: z.raw, es: ok, why: r.why + ' — 박스별 과수를 붙이지 않았어요.', note: '메모 줄 건수를 주문 박스 수에 맞춰 고친 뒤 [다시 판정]을 눌러 주세요 · 아니면 아래 「확인함」으로 과수 없이' }); return; }
                const k = keyOf(ok[0]); boxes.set(k, r.boxes); tails.delete(k);
                info.push({ t: `메모 줄로 박스별 과수: ${z.raw} → 만감류 ${txt}${r.note ? ' · ' + r.note : ''}`, keys: [k], line: z.srcLine });
                if (r.note) ask.push({ id: 'lgwab:' + z.srcLine + ':' + z.raw, title: z.raw, es: ok, why: `주문 박스가 더 많아요 — ${r.note}개(그 박스는 과수 없이 나가요).`, note: '맞으면 「확인함」' });
                res.set(z.srcLine, r.note ? { k: 'warn', t: `박스별 과수 ${txt} · ${r.note}`, n: 1, tip: r.note, box: true } : { k: 'ok', t: `박스별 과수 ${txt}`, n: 1, box: true });
                return;
            }
            const open = ok.filter(e => { const x = dOf(keyOf(e)); return x && !x.done; });
            const okE = ok.filter(e => { const x = dOf(keyOf(e)); return !x || (x.pick && x.pick === z.tail); });
            okE.forEach(e => { if (!boxes.has(keyOf(e))) tails.set(keyOf(e), z.tail); });
            if (open.length) { res.set(z.srcLine, { k: 'warn', t: '과수 요청 둘 — 고르기', n: open.length, tip: '같은 손님에 다른 과수 줄이 또 있어요 — 아래 카드에서 하나를 골라 주세요' }); return; }
            if (!okE.length) { res.set(z.srcLine, { k: 'ok', t: '다른 과수로 정함', n: ok.length }); return; }
            info.push({ t: `메모 줄로 과수 지정: ${z.raw} → 만감류 주문 ${okE.length}건에 「${z.tail}」`, keys: okE.map(keyOf), line: z.srcLine });
            const cntOff = z.expect != null && z.expect !== hit.length;
            if (cntOff) info.push({ t: `건수 다름: ${z.raw} — 적은 건수 ${z.expect}건 · 실제 주문 ${hit.length}건(만감류 ${okE.length}건에 붙임)`, line: z.srcLine });
            res.set(z.srcLine, cntOff ? { k: 'warn', t: `건수 다름 ${hit.length}건 · 과수 ${okE.length}건`, n: okE.length, tip: `적은 건수 ${z.expect}건인데 실제 주문 ${hit.length}건` } : { k: 'ok', t: `과수 지정 ${okE.length}건`, n: okE.length });
        });
        // 같은 번호에 사이즈 줄과 과수 줄이 같이 = 확인(대표 10/27)
        const szD = new Set((st.sizeLines || []).concat(st.upLines || []).map(z => z.digits).filter(d => d && d.length >= 8));
        const both = new Map(); zs.forEach(z => { if (szD.has(z.digits)) { const b = both.get(z.digits) || []; b.push(z.raw); both.set(z.digits, b); } });
        both.forEach((raws, d) => { const sr = (st.sizeLines || []).concat(st.upLines || []).filter(z => z.digits === d).map(z => z.raw); ask.push({ id: 'lszgwa:' + d + ':' + sr.concat(raws).join('|'), title: '같은 손님에 사이즈 줄과 과수 줄이 같이 있어요', es: s.merged.filter(e => buyerTel(e) === d), raws: sr.concat(raws), why: '사이즈는 귤 로얄과에만 · 과수는 만감류에만 붙어요', note: '맞으면 「확인함」 · 아니면 메모 줄을 고쳐 [다시 판정]' }); });
        st.gwaAsk = ask;
    }
    // 그 주문만 가리키는 주문번호 열쇠(v2 가 찾을 수 있는 값 중 다른 주문과 겹치지 않는 것 · 없으면 첫 값)
    function uniqueId(e) {
        const mine = idsOf(e), others = new Set(); S().merged.forEach(x => { if (x !== e) idsOf(x).forEach(v => others.add(v)); });
        return mine.find(v => !others.has(v)) || mine[0] || '';
    }
    // 메모 칸의 그 줄에서 번호 자리만 주문번호로 바꾼다(여러 건이면 같은 줄을 건수만큼) → 다시 판정하면 v2 가 원래 규칙대로 처리한다
    async function applyRecv(id) {
        const cd = st.cards.find(c => c.id === id); if (!cd || !cd.recv || st.busy) return;
        const byKey = new Map(S().merged.map(e => [keyOf(e), e])), es = cd.recv.keys.map(k => byKey.get(k)).filter(Boolean);
        const memo = $('fo-memo'), lines = memo.value.replace(/\r/g, '').split('\n'), raw = lines[cd.recv.srcLine];
        const m = raw == null ? null : raw.match(/0\d{1,2}[-.\s]?\d{3,4}[-.\s]?\d{4}/g);
        const tok = (m || []).find(t => digitsOf(t) === cd.recv.digits);
        const made = es.map(e => { const key = uniqueId(e); if (!key || !tok) return null; let ln = raw.replace(tok, key);
            if (ln.includes('\t')) { const c = ln.split('\t'); while (c.length < 4) c.push(''); c[3] = CH_LABEL[e.ch] || '네이버'; ln = c.join('\t'); }
            else if (e.ch !== 'naver' && !/자사몰|카페|쿠팡/.test(ln)) ln += ' ' + CH_LABEL[e.ch];
            return ln; }).filter(Boolean);
        if (!made.length || made.length !== es.length) { $('fo-make-msg').textContent = '이 줄은 자동으로 바꾸지 못했어요. 메모 칸에서 번호를 구매자 번호로 고쳐 [다시 판정]을 눌러 주세요.'; return; }
        const had = st.phase === 'result' && st.files.length > 0;
        lines.splice(cd.recv.srcLine, 1, ...made); memo.value = lines.join('\n');
        (st.recvFix = st.recvFix || []).push({ raw: String(raw).trim(), n: made.length });
        st.out = null; st.files = []; $('fo-result').hidden = true; clearMsg();
        for (let i = 0; i < 1200 && st.ai.running; i++) await sleep(500);
        await run(judge);
        if (had) await remake();
    }
    // #548 메모 칸 줄별 확인 표시(송장변환 v2 #457 과 같은 뜻) — 왼쪽 표시 칸 · 줄 높이 24px 로 맞춤 · 스크롤 같이 · 입력이 바뀌면 흐리게
    const MEMO_LH = 24, MEMO_MIN = 5, MEMO_MAX = 14;
    function mountMemoEd() {
        const ta = $('fo-memo'); if (!ta || st.memoEd) return;
        const ed = document.createElement('div'); ed.className = 'fo-ed'; const gut = document.createElement('div'); gut.className = 'fo-gut'; gut.id = 'fo-memo-gut';
        ta.parentNode.insertBefore(ed, ta); ed.appendChild(gut); ed.appendChild(ta);
        const bar = document.createElement('div'); bar.className = 'fo-linebar'; bar.id = 'fo-memo-bar'; bar.setAttribute('role', 'status'); ed.parentNode.insertBefore(bar, ed.nextSibling);
        const sm = document.createElement('div'); sm.className = 'fo-sm-lines'; sm.id = 'fo-sm-lines'; sm.hidden = true; ed.parentNode.insertBefore(sm, bar);   // #959 메모함 배송메모 줄(표시 전용 · 메모 칸·v2 판정 밖)
        sm.addEventListener('click', e => { const r = e.target.closest('[data-smline]'); if (r) shipLineGo(Number(r.dataset.smline)); });
        sm.addEventListener('keydown', e => { if (e.key !== 'Enter' && e.key !== ' ') return; const r = e.target.closest('[data-smline]'); if (r) { e.preventDefault(); shipLineGo(Number(r.dataset.smline)); } });
        st.memoEd = { ed, gut, bar, ta, marks: [], sm };
        ta.addEventListener('scroll', () => { gut.scrollTop = ta.scrollTop; });
        gut.addEventListener('click', e => { const m = e.target.closest('.m[data-i]'); if (m) { selectMemoLine(Number(m.dataset.i)); memoGo(Number(m.dataset.i)); } });   // #869: 줄 고르기는 그대로 + 그 줄의 카드(없으면 참고 줄)로
        bar.addEventListener('click', e => { const b = e.target.closest('button[data-k]'); if (!b) return; const M = st.memoEd.marks, cur = st.memoEd.cur == null ? -1 : st.memoEd.cur; let i = M.findIndex((x, j) => j > cur && x && x.k === b.dataset.k); if (i < 0) i = M.findIndex(x => x && x.k === b.dataset.k); if (i >= 0) selectMemoLine(i); });
        fitMemoEd();
    }
    function fitMemoEd() {
        const E = st.memoEd; if (!E) return;
        const n = E.ta.value ? E.ta.value.split('\n').length : 0, rows = Math.max(MEMO_MIN, Math.min(MEMO_MAX, n));
        E.ta.style.height = (rows * MEMO_LH + 20) + 'px'; E.gut.style.height = E.ta.style.height; E.gut.scrollTop = E.ta.scrollTop;
    }
    function selectMemoLine(i) {
        const E = st.memoEd; if (!E) return; const lines = E.ta.value.split('\n'); if (i < 0 || i >= lines.length) return;
        const start = lines.slice(0, i).reduce((a, x) => a + x.length + 1, 0);
        E.cur = i; E.ta.focus(); E.ta.setSelectionRange(start, start + lines[i].length);
        E.ta.scrollTop = Math.max(0, i * MEMO_LH - E.ta.clientHeight / 2 + MEMO_LH); E.gut.scrollTop = E.ta.scrollTop;
        E.gut.querySelectorAll('.m.cur').forEach(x => x.classList.remove('cur')); const m = E.gut.querySelector('.m[data-i="' + i + '"]'); if (m) m.classList.add('cur');
    }
    // 줄 상태: ok 확인완료 / warn 확인 필요(지난 날짜·날짜 없음·일부만·건수 다름·받는 분 번호·형식) / none 주문 없음 / 빈칸(판정 전·빈 줄)
    function memoMarks() {
        const E = st.memoEd, s = S(); if (!E || !st.judged || !st.prep || !s) return [];
        const n = E.ta.value ? E.ta.value.split('\n').length : 0, marks = new Array(n).fill(null);
        const put = (i, st2) => { if (i == null || i < 0 || i >= n) return; const rank = { warn: 3, none: 2, ok: 1 }; if (!marks[i] || rank[st2.k] > rank[marks[i].k]) marks[i] = st2; };
        const kindTxt = { past: '지난 날짜', nodate: '날짜 없음', partial: '일부만 지정' };
        (s.allLines || []).forEach(l => {
            if (l.bad) return put(l.srcLine, { k: 'warn', t: '형식 확인', tip: '번호를 찾지 못했어요' });
            if (!l.hits) return put(l.srcLine, recvMatches(l).length && st.dec.get('lrecv:' + l.srcLine + ':' + l.line) !== 'ok' ? { k: 'warn', t: '받는 분 번호', tip: '구매자가 아니라 받는 분 번호예요 — 아래 카드에서 적용하거나 넘어가요' } : { k: 'none', t: '주문 없음', tip: l.date && l.date < s.today ? '지난 날짜 — 이미 처리된 듯' : '배송준비에 이 번호의 주문이 없어요' });
            const rows = l.hitRows || [], warn = rows.filter(e => e.req === l && kindTxt[e.reqKind]);
            if (warn.length) return put(l.srcLine, { k: 'warn', t: `확인 필요 ${warn.length}/${l.hits}건`, tip: [...new Set(warn.map(e => kindTxt[e.reqKind]))].join(' · ') });
            if (l.expect != null && l.expect !== l.hits) return put(l.srcLine, { k: 'warn', t: `건수 다름 ${l.hits}건`, tip: `비고는 ${l.expect}건인데 실제 ${l.hits}건` });
            put(l.srcLine, { k: 'ok', t: `확인완료 ${l.hits}건`, tip: '' });
        });
        (st.prep.notes || []).forEach(x => { if (['line-split', 'line-noship', 'indiv-nodate', 'line-baddate'].includes(x.type)) put(x.srcLine, { k: 'warn', t: '확인 필요', tip: x.detail || '' }); });
        (st.sizeRes || new Map()).forEach((r, i) => {
            if (i < 0 || i >= n) return;
            if (r.k === 'ok' && marks[i] && marks[i].k === 'ok') { marks[i] = { k: 'ok', t: marks[i].t + ' · 사이즈', tip: r.t }; return; }
            const z = (st.sizeLines || []).find(x => x.srcLine === i);
            if (r.rv && z && st.dec.get('lrecv:' + i + ':' + z.raw) === 'ok') return put(i, { k: 'none', t: '주문 없음', tip: '받는 분 번호 — 넘어감' });
            put(i, { k: r.k, t: r.t, tip: r.tip || (r.rv ? '구매자가 아니라 받는 분 번호예요 — 아래 카드에서 적용하거나 넘어가요' : '') });
        });
        // #570 사이즈 말이 있는데 못 읽은 줄 — 보통 줄로 먼저 「확인 필요」(같은 warn 등급)가 붙어 put() 으로는 못 덮으므로 직접 덮고 종전 표시는 뒤에 이어 적는다
        (st.sizeMiss || []).forEach(x => { if (x.srcLine < 0 || x.srcLine >= n) return; const prev = marks[x.srcLine]; marks[x.srcLine] = { k: 'warn', t: '사이즈 못 읽음' + (prev && prev.t ? ' · ' + prev.t : ''), tip: '사이즈 말이 있는데 읽지 못했어요 — 「번호 2S사이즈」처럼 다시 적어 주세요(지금은 사이즈 없이 보통 줄로 읽혔어요)' + (prev && prev.tip ? ' · ' + prev.tip : '') }; });
        (st.gwaBad || []).forEach(b => { if (b.srcLine < 0 || b.srcLine >= n) return; marks[b.srcLine] = { k: 'warn', t: '과수 못 읽음', tip: b.why }; });   // #883
        (st.sizeBad || []).forEach(b => { if (b.srcLine < 0 || b.srcLine >= n) return; marks[b.srcLine] = { k: 'warn', t: b.kind === 'size' ? '로얄과 사이즈 아님' : '박스별 사이즈 못 읽음', tip: BOX_BAD_TIP(b) }; });   // #601
        // #583 ⑥ 업그레이드 줄 — 사이즈를 고르기 전에는 확인 필요
        (st.upRes || new Map()).forEach((r, i) => {
            if (i < 0 || i >= n) return;
            if (r.size && r.okE.length) { marks[i] = marks[i] && marks[i].k !== 'ok' ? marks[i] : { k: 'ok', t: `사이즈 지정 ${r.okE.length}건`, tip: r.size + '사이즈로!' }; return; }
            if (r.skip) return put(i, { k: 'none', t: '넘어감', tip: '업그레이드 줄 — 넘어감' });
            put(i, !r.hit.length ? { k: 'none', t: '주문 없음', tip: '배송준비에 이 번호의 주문이 없어요' } : { k: 'warn', t: r.okE.length ? '사이즈 고르기' : '귤 로얄과 주문 없음', tip: r.okE.length ? '아래 「메모 재확인」 카드에서 사이즈를 눌러 주세요' : '사이즈를 붙일 귤 로얄과 주문이 없어요' });
        });
        const sm = senderMap(), nohit = new Set((sm.nohit || []).map(x => x.srcLine + ':' + x.raw));
        (st.prep.senders || []).forEach(sd => {
            if (nohit.has(sd.srcLine + ':' + sd.raw)) return put(sd.srcLine, { k: 'none', t: '주문 없음', tip: '보내는이를 넣을 주문이 배송준비에 없어요' });
            if (sd.ambiguous) { const d = st.dec.get('samb-line:' + sd.srcLine + ':' + sd.raw); return put(sd.srcLine, d ? { k: 'ok', t: d.use ? '보내는이 확인' : '넣지 않음', tip: '' } : { k: 'warn', t: '확인 필요', tip: '보내는이 이름·번호·주소를 아래 카드에서 확인해 주세요' }); }
            put(sd.srcLine, { k: 'ok', t: '보내는이 확인', tip: '' });
        });
        marks.forEach((m, i) => { if (m && m.k === 'none' && m.t === '주문 없음') { const sd0 = omSplitDone(i); if (sd0) { marks[i] = { k: 'ok', t: '발송처리 끝', tip: `첫날(${md(sd0)}) 발주에 넣어 주문을 발송처리한 입력삭제예요 · 남은 주소 줄은 날짜대로 나가요` }; return; } const ck = omChecked(i); if (ck) marks[i] = { k: 'warn', t: '취소됐을 수 있어요', tip: omCheckedTip(ck) }; } });   // #850-c
        return marks;
    }
    // #869(대표 10/26 「참고에 메모 목록 · 작업됐다는 걸 보이게 · 오류는 누르면 그 대상 건으로」): 표시가 붙은 메모 줄 가운데 참고 줄이 아직 없는 줄마다 참고 한 줄
    //   (한 메모 줄 = 참고 한 줄 — 그 줄에서 나온 참고 줄(line)이 이미 있으면 새로 만들지 않는다) · 확인할 것·[파일 만들기] 조건과 무관 · 결과 파일 무관
    function memoInfo() {
        const E = st.memoEd, s = S(); if (!E || !st.judged || st.stale || !s) return [];
        const marks = memoMarks(), lines = E.ta.value.replace(/\r/g, '').split('\n'), has = new Set();
        (st.infoBase || []).forEach(it => { if (it && typeof it === 'object' && it.line != null) has.add(it.line); });
        const head = { ok: '✓ 확인완료', warn: '⚠ 확인 필요', none: '✕ 주문 없음' }, out = [];
        marks.forEach((m, i) => {
            const raw = String(lines[i] || '').trim(); if (!m || has.has(i) || !raw) return;
            const l = (s.allLines || []).find(x => x.srcLine === i), rows = (l && l.hitRows) || [];
            const ind = rows.filter(e => e.individual).length, ex = rows.filter(e => !e.individual && e.excluded).length, go = rows.length - ind - ex;
            const did = [ind ? `입력삭제 ${ind}건` : '', go ? `오늘 발송 ${go}건` : '', ex ? `오늘 안 나감 ${ex}건` : ''].filter(Boolean);
            const what = did.length ? did.join(' · ') + (m.k === 'ok' ? '' : ' · ' + m.t) : m.k === 'none' ? (m.tip || '배송준비에 이 번호의 주문이 없어요') : m.t;
            out.push({ t: `메모 줄 ${head[m.k]}: ${raw} → ${what}${m.k === 'warn' && m.tip ? ' — ' + m.tip : ''}`, keys: rows.map(keyOf), line: i });
        });
        return out;
    }
    // #869: 메모 칸 표시를 누르면 — ⚠·✕ 줄은 그 줄의 확인 카드(카드 id 의 줄 번호 · 「메모 재확인」 주문 카드는 그 줄이 잡은 주문)로 · 카드가 없거나 ✓ 줄이면 그 줄의 참고 줄로
    const LINE_CARD = /^(l[a-z]+|samb-line|snohit):(\d+):/;
    function memoLineCard(i) {
        const s = S(), l = ((s && s.allLines) || []).find(x => x.srcLine === i), hk = new Set(((l && l.hitRows) || []).map(keyOf));
        const mine = cd => { const m = LINE_CARD.exec(String(cd.id)); return m ? Number(m[2]) === i : cd.recheck && (cd.keys || []).some(k => hk.has(k)); };
        return st.cards.find(cd => mine(cd) && !closed(cd)) || st.cards.find(mine) || null;
    }
    // #1051(대표 11/8 「확인 누르면 확인완료 되고 참고의 메모 줄로」): [확인]·[다시 판정]·[메모함 적용하기] 판정 뒤 화면 이동 — 카드에서 고치던 중(anchor)이면 안 움직임
    //   ⚠·✕ 메모 줄의 열린 확인 카드가 있으면 그 첫 카드(memoGo 와 같은 길) · 없으면 참고 목록의 첫 메모 줄(#869 line 줄 · 보이는 순서) · 그것도 없으면 토스트
    function judgeJump() {
        if (!st.judged || st.stale || anchorLive()) return;
        const E = st.memoEd, marks = (E && E.marks) || [];
        for (let i = 0; i < marks.length; i++) { const m = marks[i]; if (m && m.k !== 'ok') { const cd = memoLineCard(i); if (cd && !closed(cd)) { memoGo(i); return; } } }
        const lis = [...$('fo-info').querySelectorAll('li[data-info]')], li = lis.find(l => { const it = st.info[Number(l.dataset.info)]; return it && typeof it === 'object' && it.line != null; });
        if (!li) { toast('참고에 갈 메모 줄이 없어요', 2500); return; }
        const det = $('fo-info').querySelector('details'); if (det && !det.open) { det.open = true; st.infoClosed = false; }
        li.scrollIntoView({ block: 'center', behavior: smoothOk() ? 'smooth' : 'auto' }); li.classList.add('fo-flash'); setTimeout(() => li.classList.remove('fo-flash'), 1800); if (!li.hasAttribute('tabindex')) li.setAttribute('tabindex', '-1'); li.focus({ preventScroll: true });
    }
    function memoGo(i) {
        const E = st.memoEd, m = E && E.marks && E.marks[i]; if (!m || st.stale || !st.judged) return;
        const smooth = smoothOk() ? 'smooth' : 'auto', flash = el => { el.classList.add('fo-flash'); setTimeout(() => el.classList.remove('fo-flash'), 1800); };
        const cd = m.k !== 'ok' ? memoLineCard(i) : null;
        if (cd) {
            if (st.kindFilter) { st.kindFilter = ''; renderReview(); }
            const el = [...document.querySelectorAll('#fo-cards .fo-card')].find(c => c.dataset.id === cd.id);
            if (el) { st.anchor = null; el.scrollIntoView({ block: 'center', behavior: smooth }); document.querySelectorAll('#fo-cards .fo-card.fo-flash').forEach(x => x.classList.remove('fo-flash')); flash(el); if (!el.hasAttribute('tabindex')) el.setAttribute('tabindex', '-1'); el.focus({ preventScroll: true }); return; }   // 초점은 카드 자체(단추에 주면 Enter 한 번에 눌림)
        }
        const j = st.info.findIndex(it => it && typeof it === 'object' && it.line === i); if (j < 0) return;
        const det = $('fo-info').querySelector('details'); if (det && !det.open) { det.open = true; st.infoClosed = false; }
        const li = $('fo-info').querySelector(`li[data-info="${j}"]`); if (!li) return;
        li.scrollIntoView({ block: 'center', behavior: smooth }); flash(li); if (!li.hasAttribute('tabindex')) li.setAttribute('tabindex', '-1'); li.focus({ preventScroll: true });
    }
    function renderMemoGut() {
        const E = st.memoEd; if (!E) return; fitMemoEd();
        const marks = memoMarks(); E.marks = marks; E.cur = null; E.ed.classList.toggle('stale', !!st.stale);
        const ic = { ok: '✓', warn: '⚠', none: '✕' };
        E.gut.innerHTML = marks.map((m, i) => m ? `<div class="m ${m.k}" data-i="${i}" title="${esc(m.tip || '')}"><span>${ic[m.k]} ${esc(m.t)}</span></div>` : '<div class="m"></div>').join('');
        E.gut.scrollTop = E.ta.scrollTop;
        const cnt = { ok: 0, warn: 0, none: 0 }; marks.forEach(m => { if (m) cnt[m.k]++; });
        renderShipLines(E).forEach(m => { if (m) cnt[m.k]++; });   // #959
        const chip = (k, label) => cnt[k] ? `<button type="button" class="${k}" data-k="${k}" title="누르면 그 줄로 가요">${label} <b>${cnt[k]}</b>줄</button>` : '';
        E.bar.innerHTML = cnt.ok + cnt.warn + cnt.none ? chip('warn', '⚠ 확인 필요') + chip('none', '✕ 주문 없음') + chip('ok', '✓ 확인완료') + '<span class="stale-note">내용이 바뀌었어요. [다시 판정]을 누르면 표시가 새로 떠요.</span>' : '';
        omJudgeNote(E, marks);
    }
    // #858 발주 메모함 띠에 판정 결과 한 줄 — 「메모함 n줄 · 확인완료 n」(메모 칸에 남은 메모함 줄만 · 사람이 고친 줄은 안 셈 · 다시 판정 전엔 안 보임)
    function omJudgeNote(E, marks) {
        const b = $('fo-om-band'); if (!b) return;
        const old = b.querySelector('.fo-om-judge'); if (old) old.remove();
        if (b.hidden || OMF.removed || (!OMF.lines.length && !OMF.shipMemos.length && !OMF.boxRows.length) || !st.judged || st.stale) return;
        const want = new Map(); OMF.lines.forEach(x => { const t = x.text.trim(); want.set(t, (want.get(t) || 0) + 1); });
        const c = { n: 0, ok: 0, warn: 0, none: 0 };
        E.ta.value.replace(/\r/g, '').split('\n').forEach((l, i) => { const t = l.trim(), k = want.get(t); if (!t || !k) return; want.set(t, k - 1); c.n++; const m = marks[i]; if (m) c[m.k]++; });
        shipLineMarks().forEach(x => { c.n++; if (x.mark) c[x.mark.k]++; });   // #959
        (st.boxMarks || []).forEach(x => { c.n++; c[x.k]++; });   // #1021 박스별 줄(ok = 채움 · warn = 박스 수 다름·주문 여럿 · none = 주문 없음)
        if (!c.n) return;
        const sp = document.createElement('span'); sp.className = 'fo-om-judge';
        sp.textContent = ` · 판정: 메모함 ${c.n}줄 · 확인완료 ${c.ok}` + (c.warn ? ` · 확인 필요 ${c.warn}` : '') + (c.none ? ` · 주문 없음 ${c.none}` : '') + ' ';
        const btn = b.querySelector('[data-om="take"]'); b.insertBefore(sp, btn || null);
    }
    // #1021(대표 11/5) 메모함 박스별 줄(for-ship box_rows) → 그 주문의 박스별 값(st.omBoxes · key → { arr, g, id, line }) · 주문 1줄 + 박스 수 = 주문 수량일 때만 채움 · 아니면 참고 줄 + 확인 카드(「확인함」만 · 되묻기 0)
    //   우선순위 = 카드(st.patch.boxes) > 카드 꼬리 하나(st.patch.tail) > 메모함 박스별(omBoxes) > 메모 줄 글(st.sizeBoxes) — boxesOf 참조 · 입력삭제 주문엔 안 넣음(현금파일 줄이 나감) · 값 없으면 이 함수는 아무것도 안 함
    function boxPlan(cards, info) {
        st.omBoxes = new Map(); st.boxMarks = []; const s = S(), list = OMF.removed ? [] : OMF.boxRows; if (!list.length) return;
        const CH = { '네이버': 'naver', '쿠팡': 'coupang', '자사몰': 'cafe24' }, who = e => `${chLab(e)} · ${buyerName(e)} · ${e.conv['옵션정보']} · ${e.conv['수량']}박스`;
        list.forEach(m => {
            const key = String(m.key || '').trim(), d = digitsOf(key), phone = /^0\d{8,11}$/.test(d) && !/^\d{8}-\d{7}$/.test(key), ch = CH[m.plat] || null;
            const pno = String((m.checked && m.checked.pno) || '').trim(), line = String(m.line || key);
            const hit = s.merged.filter(e => (!ch || e.ch === ch) && (pno ? idsOf(e).includes(pno) : phone ? buyerTel(e) === d : idsOf(e).includes(key)));
            const mark = k => st.boxMarks.push({ id: m.id, k });
            if (!hit.length) { mark('none'); info.push({ t: `메모함 박스별 ✕ 주문 없음: ${line}${pno ? ` (고른 주문 ${pno})` : ''} → 취소·이미 발송인지 확인해 주세요` }); return; }
            if (hit.length > 1) { mark('warn'); cards.push({ id: 'boxm:' + m.id, keys: hit.map(keyOf), type: 'line', tag: '메모함 박스별', title: line, lines: [['이유', pno ? `이 주문이 ${hit.length}줄(한 주문 여러 줄)이에요 — 박스별 값은 주문 한 줄에만 넣어요 · 최종발주 카드에서 직접 고쳐 주세요` : `이 번호 주문이 ${hit.length}건이에요 — 메모함에서 주문을 골라 다시 저장해 주세요`], ...hit.slice(0, 6).map((e, i) => [`주문 ${i + 1}`, who(e)])], choices: [['skip', '확인함']] }); return; }
            const e = hit[0], k = keyOf(e), q = qtyNow(e);
            if (e.individual) { mark('warn'); info.push({ t: `메모함 박스별 ⚠ 입력삭제 주문이라 안 넣었어요(현금파일 줄이 나가요): ${line} · ${who(e)}`, keys: [k] }); return; }
            if (m.boxes.length !== q) { mark('warn'); cards.push({ id: 'boxq:' + m.id, keys: [k], type: 'line', tag: '메모함 박스별', title: line, lines: [['이유', `메모함은 ${m.boxes.length}박스인데 이 주문은 ${q}박스예요 — 박스별 값을 넣지 않았어요`], ['주문', who(e)], ['처리', '최종발주 카드에서 직접 고치거나, 메모함 줄을 고쳐 [다시 판정]을 눌러 주세요']], choices: [['skip', '확인함']] }); return; }
            const dropped = [];
            const arr = m.boxes.map(x => { const o = {}; BOX_F.forEach(f => { o[f] = String((x && x[f]) || '').replace(/[\r\n\t]+/g, ' ').trim(); }); o.t = tailNorm(o.t); o.s = o.s ? '1' : ''; if (o.o && !inCatalog(o.o)) { dropped.push(o.o); o.o = ''; } return o; });
            if (arr.every(b => b.s)) { mark('warn'); cards.push({ id: 'boxq:' + m.id, keys: [k], type: 'line', tag: '메모함 박스별', title: line, lines: [['이유', '박스 전부 「이번에 안 보냄」이에요 — 박스별 값을 넣지 않았어요'], ['주문', who(e)], ['처리', '오늘 안 보내려면 그 주문 카드에서 [오늘 발송 제외]를 눌러 주세요']], choices: [['skip', '확인함']] }); return; }
            const g = boxGroupX(arr); st.omBoxes.set(k, { arr, g, id: m.id, line }); mark('ok');
            if (st.sizeBoxes && st.sizeBoxes.get(k)) info.push({ t: `메모 줄 사이즈보다 메모함 박스별 카드가 먼저예요: ${line} · ${who(e)}`, keys: [k] });
            info.push({ t: `메모함 박스별: ${line} → ${boxText(g)}${boxHasX(g) ? ' · ' + boxExtraText(g) : ''}${dropped.length ? ` · 단가표에 없는 옵션명 「${dropped.join('·')}」은 안 썼어요` : ''} · ${who(e)}`, keys: [k] });
        });
    }
    // #955 메모함 배송메모 줄(for-ship ship_memos) → 주문별 후보 · 주문번호 키 = 그 주문 · 전화번호 키 2건↑ = 카드로 묻기 · 같은 주문에 글 둘 = 카드로 고르기 · 값 없으면 이 함수는 아무것도 안 함
    function shipMemoPlan(cards, info) {
        st.smPlan = new Map(); st.smRows = []; const s = S(), list = OMF.removed ? [] : OMF.shipMemos; if (!list.length) return;
        const CH = { '네이버': 'naver', '쿠팡': 'coupang', '자사몰': 'cafe24' }, who = e => `${chLab(e)} · ${buyerName(e)} · ${e.conv['옵션정보']} · ${e.conv['수량']}박스`;
        list.forEach(m => {
            const key = String(m.key || '').trim(), d = digitsOf(key), phone = /^0\d{8,11}$/.test(d) && !/^\d{8}-\d{7}$/.test(key), ch = CH[m.plat] || null;
            const pno = String((m.checked && m.checked.pno) || '').trim();   // #958 번호 키 + 고른 주문 = 그 주문에만(취소·발송돼 없으면 같은 번호 다른 주문으로 안 옮김)
            const hit = s.merged.filter(e => (!ch || e.ch === ch) && (pno ? idsOf(e).includes(pno) : phone ? buyerTel(e) === d : idsOf(e).includes(key)));
            if (!hit.length) { st.smRows.push({ m, keys: [], gate: null }); info.push({ t: `메모 줄 ✕ 주문 없음: ${m.line}${pno ? ` (고른 주문 ${pno})` : ''} → 취소·이미 발송인지 확인해 주세요`, shipLine: m.id }); return; }
            let gate = null;
            if (!pno && phone) { gate = 'shipm:' + m.id; cards.push({ id: gate, keys: hit.map(keyOf), type: 'line', tag: '메모 줄', title: m.line, lines: [['이유', hit.length > 1 ? `이 번호 주문이 ${hit.length}건이에요 — 어느 주문의 배송메시지인지 정해 주세요` : '고른 주문 정보가 없는 줄이에요 — 이 주문의 배송메시지가 맞는지 확인해 주세요'], ...hit.slice(0, 6).map((e, i) => [`주문 ${i + 1}`, who(e)]), ['처리', '한 주문만이면 메모함에서 [메모 수정]으로 주문을 골라 저장한 뒤 다시 판정해 주세요']], choices: [['all', hit.length > 1 ? `${hit.length}건 모두 이 글로` : '이 주문에 넣기'], ['skip', '안 넣음']] }); }
            st.smRows.push({ m, keys: hit.map(keyOf), gate });
            hit.forEach(e => { const k = keyOf(e); if (!st.smPlan.has(k)) st.smPlan.set(k, { e, opts: [], dup: null }); st.smPlan.get(k).opts.push({ id: m.id, text: m.text, gate, line: m.line }); });
        });
        st.smPlan.forEach((p, k) => {
            const texts = [...new Set(p.opts.map(o => o.text))];
            if (texts.length > 1) { p.dup = 'shipd:' + k; cards.push({ id: p.dup, keys: [k], type: 'line', tag: '메모 줄', title: '같은 주문에 배송메모가 둘이에요', lines: [['주문', who(p.e)], ...texts.map((t, i) => [`배송메모 ${i + 1}`, t])], choices: [...texts.map((t, i) => [String(i), `${i + 1}번 글로`]), ['skip', '안 넣음']] }); p.texts = texts; }
        });
        cards.forEach(cd => { if (/^ship[md]:/.test(String(cd.id))) return; const hit = (cd.keys || []).map(k => st.smPlan.get(k)).find(Boolean); if (hit) cd.lines = (cd.lines || []).concat([['메모함 배송메모', `「${[...new Set(hit.opts.map(o => o.text))].join(' / ')}」 — 이 카드에서 배송메세지를 고치면 고친 글이 나가요`]]); });
    }
    // #955 그 주문 양식 배송메시지의 최종 값 — make() 와 참고 줄이 이 함수 하나만 봄(둘이 어긋나지 않게) · 사람이 글을 실제로 고친 카드만 우선 · 미리 채운 글·AI 글 그대로면 배송메모 · 배송메모 없으면 null
    function shipOutcome(k) {
        const smv = shipMemoFor(k); if (smv == null) return null;
        const nz = v => String(v == null ? '' : v).replace(/\r/g, '').trim(), cardOf = id => st.cards.find(c => c.id === id), aiT = nz(st.ai && st.ai.byKey && st.ai.byKey.get(k) ? st.ai.byKey.get(k).memoText : '');
        const edited = (v, pre) => { const t = nz(v); return t !== nz(pre) && !(aiT && t === aiT); }, tagged = id => !!(st.ai && st.ai.tag && st.ai.tag.has(id));
        const p = st.patch && st.patch.get(k); if (p && p.memo != null) return { text: nz(p.memo), by: 'card', sm: smv };
        const oid = st.ordCard && st.ordCard.get(k); if (oid && st.ordMemo && st.ordMemo.has(oid) && st.dec.get(oid) === 'send' && !tagged(oid) && edited(st.ordMemo.get(oid), (cardOf(oid) || {}).memoPre)) return { text: nz(st.ordMemo.get(oid)), by: 'card', sm: smv };
        const mid = st.missCard && st.missCard.get(k); if (mid && st.dec.get(mid) === 'def') return { text: '', by: 'card', sm: smv };
        const sid = st.sambCard && st.sambCard.get(k), d0 = sid ? st.dec.get(sid) : undefined; if (d0 && d0.use && typeof d0.memo === 'string' && !tagged(sid) && edited(d0.memo, ((cardOf(sid) || {}).sender || {}).memo)) return { text: nz(d0.memo), by: 'card', sm: smv };
        const eid = st.memoCard && st.memoCard.get(k), m0 = eid ? st.dec.get(eid) : undefined; if (m0 && m0.use && typeof m0.memo === 'string' && !tagged(eid) && edited(m0.memo, ((cardOf(eid) || {}).memo || {}).rest)) return { text: nz(m0.memo), by: 'card', sm: smv };
        return { text: smv, by: 'memo', sm: smv };
    }
    function shipAppliedIds() {   // 파일에 배송메모 글이 실제로 들어가는 줄 id(오늘 안 나감·안 넣음·못 고른 글·카드 글이 이긴 줄 = 뺌)
        const out = new Set(); if (OMF.removed || !st.smPlan) return [];
        st.smPlan.forEach((p, k) => { if (!goingOut(p.e)) return; const o = shipOutcome(k); if (!o || o.by !== 'memo') return; p.opts.forEach(x => { if (x.text === o.text && (!x.gate || st.dec.get(x.gate) === 'all')) out.add(x.id); }); });
        return [...out];
    }
    function shipMemoInfo() {   // 참고 줄(파일 값과 같은 함수) · 값 없으면 빈 배열
        const out = []; if (!st.smPlan || !st.smPlan.size) return out;
        st.smPlan.forEach((p, k) => {
            const e = p.e, who = `${chLab(e)} · ${buyerName(e)} · ${e.conv['옵션정보']} · ${e.conv['수량']}박스`, orig = String(e.conv['배송메세지'] || '').trim(), o = shipOutcome(k), texts = [...new Set(p.opts.map(x => x.text))].join(' / ');
            const ln = (p.opts[0] && p.opts[0].line) || who, shipLine = p.opts[0] ? p.opts[0].id : undefined;
            if (!goingOut(e)) out.push({ t: `메모 줄 ⚠ 오늘 안 나감(양식에 안 들어가요): ${ln} → 「${texts}」 · ${who}`, keys: [k], shipLine });
            else if (!o) out.push({ t: `메모 줄 ✕ 안 넣음: ${ln} → 「${texts}」 · ${who}`, keys: [k], shipLine });
            else if (o.by === 'card') out.push({ t: `메모 줄 ⚠ 카드에서 고친 글이 나가요: ${ln} → 「${o.text || '기본 문구'}」 · 배송메모 「${o.sm}」 안 씀 · ${who}`, keys: [k], shipLine });
            else out.push({ t: `메모 줄로 배송메시지 지정: ${ln} → 「${o.text}」${orig ? ` · 손님 메모 「${orig}」 대신` : ''} · 판매처 주문 원본은 그대로 · ${who}`, keys: [k], shipLine });
        });
        return out;
    }
    // #959 줄별 판정(shipOutcome 과 같은 값) · 메모 칸 왼쪽 알약과 같은 꼴
    function shipLineMarks() {
        if (OMF.removed || !st.smRows || !st.judged) return (OMF.removed ? [] : OMF.shipMemos).map(m => ({ m, mark: null }));
        return st.smRows.map(r => {
            const { m, keys, gate } = r, gv = gate ? st.dec.get(gate) : undefined; let mark;
            if (!keys.length) mark = { k: 'none', t: '주문 없음', tip: '고른 주문이 배송준비에 없어요 — 취소·이미 발송인지 확인해 주세요' };
            else if (gate && gv === undefined) mark = { k: 'warn', t: '확인 필요', tip: '이 번호 주문이 여럿이에요 — 아래 카드에서 정해 주세요' };
            else if (gate && gv === 'skip') mark = { k: 'none', t: '안 넣음', tip: '카드에서 안 넣음으로 정했어요' };
            else { const go = keys.filter(k => { const p = st.smPlan.get(k); return p && goingOut(p.e); }), memoN = go.filter(k => { const o = shipOutcome(k); return o && o.by === 'memo' && o.text === m.text; }).length, cardN = go.filter(k => { const o = shipOutcome(k); return o && o.by === 'card'; }).length, dupW = go.some(k => { const p = st.smPlan.get(k); return p.dup && !st.dec.has(p.dup); });
                mark = !go.length ? { k: 'warn', t: '오늘 안 나감', tip: '이 주문은 오늘 양식에 안 나가요' } : dupW ? { k: 'warn', t: '확인 필요', tip: '같은 주문에 배송메모가 둘이에요 — 아래 카드에서 골라 주세요' } : memoN ? { k: 'ok', t: `확인완료 ${memoN}건`, tip: '택배 양식 배송메시지로 나가요 · 판매처 주문 원본은 그대로' } : cardN ? { k: 'warn', t: '카드 글로 나감', tip: '카드에서 고친 글이 나가요' } : { k: 'none', t: '안 넣음', tip: '이 글은 안 나가요' }; }
            return { m, mark };
        });
    }
    function renderShipLines(E) {   // 표시 전용 — 메모 칸(fo-memo)·ln-all 값은 그대로
        const box = E.sm; if (!box) return [];
        const rows = shipLineMarks(); box.hidden = !rows.length; const ic = { ok: '✓', warn: '⚠', none: '✕' };
        box.innerHTML = rows.map(x => `<div class="fo-sm-row" role="button" tabindex="0" data-smline="${esc(String(x.m.id))}"><div class="fo-gut"><div class="m${x.mark ? ' ' + x.mark.k : ''}" title="${esc(x.mark ? x.mark.tip || '' : '')}">${x.mark ? `<span>${ic[x.mark.k]} ${esc(x.mark.t)}</span>` : ''}</div></div><span class="fo-sm-t">${esc(x.m.line || '')}</span></div>`).join('');
        return rows.map(x => x.mark);
    }
    function shipLineGo(id) {
        if (!st.judged || st.stale) return; const j = st.info.findIndex(it => it && typeof it === 'object' && it.shipLine === id); if (j < 0) return;
        const det = $('fo-info').querySelector('details'); if (det && !det.open) { det.open = true; st.infoClosed = false; }
        const li = $('fo-info').querySelector(`li[data-info="${j}"]`); if (!li) return; li.scrollIntoView({ block: 'center', behavior: smoothOk() ? 'smooth' : 'auto' }); li.classList.add('fo-flash'); setTimeout(() => li.classList.remove('fo-flash'), 1800);
    }
    // #959 그 주문 양식 배송메시지의 지금 값(make 와 같은 순서) — 직접 고치기 칸을 이 값으로 미리 채움 · 그대로 [적용]이면 안 바뀜
    function memoOut(e) {
        const k = keyOf(e), p = st.patch.get(k); if (p && p.memo != null) return String(p.memo);
        const so = shipOutcome(k); if (so) return so.text;
        const nz = v => String(v == null ? '' : v).replace(/\r/g, '').trim(), base = e.reqKind === 'today' && !e.sender ? '' : nz(e.conv['배송메세지']);
        const oid = st.ordCard && st.ordCard.get(k); if (oid && st.ordMemo && st.ordMemo.has(oid) && st.dec.get(oid) === 'send') return nz(st.ordMemo.get(oid));
        const mid = st.missCard && st.missCard.get(k); if (mid && st.dec.get(mid) === 'def') return '';
        const d = sambDec(e); if (d) return d.use && typeof d.memo === 'string' ? nz(d.memo) : base;
        const md = st.memoCard && st.memoCard.get(k) ? st.dec.get(st.memoCard.get(k)) : undefined; if (md) return md.use && typeof md.memo === 'string' ? nz(md.memo) : nz(e.conv['배송메세지']);
        if (st.ai.memo && st.ai.memo.has(k)) return nz(st.ai.memo.get(k));
        if (st.memoAuto && st.memoAuto.get(k)) return '';
        return base;
    }
    function omMarkShip() {   // 파일을 만든 뒤 들어간 배송메모 줄만 「오늘 씀」(새로 들어간 줄만 · 빠진 줄은 비우기 전 omSyncUsed 가 되돌림)
        const have = new Set(OMF.ids.map(String)), fresh = shipAppliedIds().filter(id => !have.has(String(id))); if (!fresh.length) return;
        OMF.ids = OMF.ids.concat(fresh); omPost(fresh, false);
    }
    function shipMemoFor(k) {   // 파일 만들 때 그 주문의 배송메모(사람이 카드에서 정한 뒤 값) · 없으면 null
        const p = st.smPlan && st.smPlan.get(k); if (!p) return null;
        if (p.dup) { const dv = st.dec.get(p.dup); const t = dv != null && dv !== 'skip' ? p.texts[Number(dv)] : null; return t == null ? null : t; }
        const o = p.opts.find(x => !x.gate || st.dec.get(x.gate) === 'all'); return o ? o.text : null;
    }
    function buildCards() {
        const c = core(), s = S(), cards = [], info = [];
        const orderLine = e => `${chLab(e)} · ${buyerName(e)}${e.conv['수취인명'] && e.conv['수취인명'] !== buyerName(e) ? ' → ' + e.conv['수취인명'] : ''} · ${e.conv['옵션정보']} · ${e.conv['수량']}박스`;
        // #583-i(대표 실물 10/8): 카드 머리는 「지금 나갈 옵션」(고친 옵션명·꼬리 반영)으로 — 고쳐도 머리가 옛 꼬리(「S사이즈로!」)로 남아 안 바뀐 것처럼 보였다. 참고 줄 글은 종전대로 주문 원문.
        const orderLineNow = e => `${chLab(e)} · ${buyerName(e)}${e.conv['수취인명'] && e.conv['수취인명'] !== buyerName(e) ? ' → ' + e.conv['수취인명'] : ''} · ${boxesOf(e) ? core().stripTail(String(optOf(e)), inCatalog) + ' [' + boxText(boxesOf(e)) + ']' : optOf(e)} · ${e.conv['수량']}박스${boxSkipN(boxesOf(e)) ? ` 중 ${Number(e.conv['수량']) - boxSkipN(boxesOf(e))}박스만` : ''}${boxesOf(e) && boxHasX(boxesOf(e)) ? ' · ' + boxExtraText(boxesOf(e)) : ''}`;   // #601: 박스별 꼬리는 「S 1 · M 1」
        const memoOf = e => String(e.conv['배송메세지'] || '').trim();
        const sm = senderMap();
        // ① 주문 확인(v2 확인필요)
        // #510(대표 10/4 실물): 「배송 전에 미리 연락주세요」처럼 날짜가 없는 흔한 메모는 카드로 띄우지 않는다(그대로 발송 · 메모 글자 그대로).
        //   v2는 「전에·이전·이후·까지」만 있어도 확인필요로 표시한다(송장변환 화면은 그대로) — 여기서는 서버가 날짜를 못 읽었고(parse 없음) 날짜·요일·미루기 표현도 없으면 카드에서 뺀다.
        const DATEISH = /다음\s*주|다음\s*날|내일|모레|글피|\d+\s*일|\d+\s*월|\d+\s*\/\s*\d+|\d{1,2}\s*\.\s*\d{1,2}|월요|화요|수요|목요|금요|토요|일요|주말|평일|다다음|이번\s*주|일주일|추석\s*전|명절\s*전|연휴\s*전|늦게|천천히|나중/;
        // #512(실파일 시험): 같은 구매자가 같은 메모로 여러 건 주문하면 카드가 건수만큼 떴다 → 한 장으로 묶어 한 번에 정한다(구매자 번호 + 메모 + 이유가 같을 때만)
        const groupBy = (list, keyFn) => { const g = new Map(); list.forEach(e => { const k = keyFn(e) || 'solo|' + keyOf(e); (g.get(k) || g.set(k, []).get(k)).push(e); }); return [...g.values()]; };
        const sameBuyerMemo = e => { const t = buyerTel(e), m = memoOf(e); return t && m ? e.ch + '|' + t + '|' + m : null; };
        const groupLines = es => (es.length > 1 ? [['묶음', `같은 구매자 · 같은 메모 주문 ${es.length}건에 함께 적용돼요 — ${es.map(e => `${e.conv['수취인명'] || ''} ${e.conv['수량']}박스`).join(' · ')}`]] : []);
        const groupTitle = es => orderLineNow(es[0]) + (es.length > 1 ? ` 외 ${es.length - 1}건` : '');
        st.ordCard = new Map(); st.sambCard = new Map();
        // #583 ⑦: 카드에 손님 번호(메모 줄은 번호로 적는다) · ⑤: 메모 칸의 그 줄 원문
        const fmtTel = d => (d.length === 11 ? `${d.slice(0, 3)}-${d.slice(3, 7)}-${d.slice(7)}` : d.length === 10 ? `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}` : d);
        const telLine = e => { const b = buyerTel(e), r = [digitsOf(e.conv['수취인연락처1']), digitsOf(e.conv['수취인연락처2'])].filter(x => x && x !== b); return ['번호', (b ? '구매자 ' + fmtTel(b) : '구매자 번호 없음') + (r.length ? ' · 받는 분 ' + [...new Set(r)].map(fmtTel).join(', ') : '')]; };
        const memoLines = String($('fo-memo').value || '').replace(/\r/g, '').split('\n');
        const lineRaw = l => String(memoLines[l.srcLine] != null && memoLines[l.srcLine].trim() ? memoLines[l.srcLine] : l.line || '').trim();
        // #512: 메모의 날짜가 전부 기준 발송일이면(「15일(화)에 출고 부탁」) 그대로 보내면 되는 건이라 카드에서 뺀다 — 서버가 날짜를 못 읽은 주문에만 적용(실자료 8건 모두 그날 나감)
        //   #517(설날 실파일): 「2월 11일 배송 요청」처럼 「배송」이라고 적어 서버가 확인형(ack)으로 읽은 것도, 날짜가 전부 기준 발송일이면 그날 보내는 것이 최선이라 카드에서 뺀다(도착·범위 말이 있으면 sameDayOnly 가 거짓).
        const sameDay = e => !e.req && (!e.parse || e.parse.kind === 'ack') && typeof c.sameDayOnly === 'function' && c.sameDayOnly(memoOf(e), s.shipDate);
        //   #517: v2 가 표시하지 못하는 한 글자 요일 꼴(「14토까지」 「11수나 12목에 발송」 「목금 도착요망」)도 주문 확인 카드로
        //   (「2월」의 월 · 「11일」의 일 · 「금일」은 요일이 아니라서 글자 묶음에서 뺀다)
        const DAYCHAR = /\d{1,2}\s*[화수목금토](?:까지|에|나|이나|요일)|[월화수목금토]{2,3}\s*[ㅡ\-~]?\s*(?:에\s*)?(?:도착|발송|배송|받)/;
        //   날짜 글자 검사는 전화번호를 지운 글로(「010.1234.5678」의 점·숫자가 날짜로 읽혀 헛카드 — 설날 실자료 4건)
        const noTel = m => m.replace(/0\d{1,2}[-.\s]?\d{3,4}[-.\s]?\d{4}/g, ' ');
        const needsOrderCard = e => !(e.individual || e.reqKind === 'today' || (e.excluded && !e.userTouched))
            && ((e.flag === 'review' && (e.req || e.parse || DATEISH.test(noTel(memoOf(e))) || DAYCHAR.test(noTel(memoOf(e))))) || (!e.flag && !e.req && DAYCHAR.test(noTel(memoOf(e)))))
            && !sameDay(e);
        const needsOrderCardAi = e => needsOrderCard(e) || aiHold(e);   // #518: 규칙은 그냥 보내려던 주문인데 AI가 「오늘 안 나감/사람 확인」으로 읽은 것도 카드로
        groupBy(s.merged.filter(needsOrderCardAi), e => { const k = sameBuyerMemo(e); return k ? k + '|' + reasonOf(e) : null; }).forEach(es => {
            const id = 'ord:' + keyOf(es[0]); es.forEach(e => st.ordCard.set(keyOf(e), id));
            // #583 ⑤(대표 10/8): 직원이 메모 칸에 적은 줄 때문에 뜬 카드는 손님 메모 카드(주문 확인)와 다른 종류 「메모 재확인」(빨강)으로 — 그 줄 원문(클코가 고쳐 쓴 줄이면 원래 적은 줄도)을 같이 보여 준다
            const rq = es[0].req, rc = !!rq, rl = rc ? lineRaw(rq) : '', ro = rc && st.lineFix ? st.lineFix.get(rl) : null;
            cards.push({ id, keys: es.map(keyOf), fix: es.map(keyOf), fixF: ['name', 'phone', 'addr', 'opt'], type: 'order', tag: rc ? '메모 재확인' : '주문 확인', ...(rc ? { recheck: true } : {}), title: groupTitle(es), lines: [telLine(es[0]), ...(rc ? [...(ro ? [['원래 적은 줄', ro]] : []), [ro ? '클코가 고친 줄' : '직원 메모 줄', rl]] : []), ['손님 메모', memoOf(es[0]) || '(없음)'], ['이유', reasonOf(es[0])], ...groupLines(es)], choices: [['send', '오늘 발송', 1], ['excl', '제외']], memoOrig: memoOf(es[0]), memoPre: (() => { const o = memoOf(es[0]), r = aiOf(es[0]); if (!r || r.memo == null) return o; const t = aiMemoText(r, o); return t && t.safe ? t.text : o; })() });
        });
        // ② 나눠 보내기 신호(손님 메모)
        s.merged.forEach(e => {
            if (e.individual || (e.excluded && !e.userTouched)) return;   // v2가 스스로 뺀 주문(뒤 날짜)은 오늘 안 나가므로 대상 아님
            const sig = c.splitSignal({ memo: memoOf(e), qty: qtyOf(e), buyerDigits: buyerTel(e), recvDigits: [digitsOf(e.conv['수취인연락처1']), digitsOf(e.conv['수취인연락처2'])].filter(Boolean) });
            if (!sig) return;
            cards.push({ id: 'split:' + keyOf(e), fix: [keyOf(e)], fixF: ['name', 'phone', 'addr', 'memo', 'opt'], type: 'split', tag: '나눠 보내기', title: orderLineNow(e), lines: [telLine(e), ['손님 메모', memoOf(e)], ['이유', sig.why], ['처리', '따로 보낼 박스가 있으면 메모에 입력삭제 줄을 넣고 현금파일에 주소 줄을 적은 뒤 [다시 판정]을 눌러 주세요.']], choices: [['excl', '오늘은 제외(주소 받은 뒤 처리)', 1], ['all', '주문 주소로 전부 발송']] });   // #512 실자료: 이런 메모 10건 중 주문 주소로 그대로 다 나간 것은 0건 → 「제외」를 앞에
        });
        // ③ 손님 메모의 보내는이 — 애매해서 v2가 안 바꾼 건(직원 줄로 지정한 주문은 제외)
        //   v2가 스스로 뺀 주문(오늘 안 나감)은 대상 아님 · 같은 구매자·같은 메모는 한 장으로 묶음(#512)
        //   대상 = ⓐv2가 애매로 잡은 주문 ⓑv2가 보내는이 판정을 안 했는데 메모가 이름 한 덩어리뿐인 주문(#512 — 사람은 보내는이로 처리했다)
        const hintOf = e => (typeof c.senderHint === 'function' ? c.senderHint(memoOf(e), buyerName(e)) : null) || {};
        // 요청 글(보내는이 부탁 · 당일 발송 부탁)을 뺀 나머지 — core.memoRest 가 없으면 원문 그대로(아무것도 안 바꿈)
        const restOf = (e, sender, day) => (typeof c.memoRest === 'function' ? c.memoRest(memoOf(e), { sender: !!sender, sameDay: !!day, buyerName: buyerName(e) }) : null) || { rest: memoOf(e), removed: '', sure: false };
        const nameOnly = e => !e.sender && !!memoOf(e) && !!hintOf(e).nameOnly;
        //   #517(설날 실파일): ⓒ보내는이 낱말을 잘못 친 메모(「보낸는이 ○○○ 로 변경」 — v2 는 못 읽는다)도 카드로 · v2 가 「…부탁드림」의 「드림」 때문에 애매로 잡은 것(「박스옆에 보관부탁드림」)은 보내는이 글이 아니라 카드에서 뺀다
        const SENDER_TYPO = /보낸는\s*(?:이|분|사람)|보네는\s*(?:이|분|사람)|보내는\s*곳\s*[:：]/;
        const SENDER_WORD = /보내[시]?는\s*(?:이|분|사람)|보낸\s*(?:이|분|사람)|발신|발송인|보내는이/;
        const notSender = e => !!(e.sender && e.sender.ambiguous) && !SENDER_WORD.test(memoOf(e)) && !hintOf(e).name && /(?:부탁|요청|문의|연락|확인|전달|말씀|안내|보관|배송)\s*드림/.test(memoOf(e));
        //   core.senderCue = v2 가 판정하지 않았지만 사람은 보내는이로 처리한 꼴(「보내시는 분」 「FROM:」 · 메모에 구매자 이름이 서명처럼 든 것) — 자동이 아니라 카드로
        const typoSender = e => !e.sender && !!memoOf(e) && (SENDER_TYPO.test(memoOf(e)) || (typeof c.senderCue === 'function' && !!c.senderCue(memoOf(e), buyerName(e))));
        groupBy(s.merged.filter(e => !(e.individual || sm.line.has(keyOf(e)) || (e.excluded && !e.userTouched)) && (((e.sender && e.sender.ambiguous) && !notSender(e)) || nameOnly(e) || typoSender(e) || aiSender(e))), sameBuyerMemo).forEach(es => {
            const e = es[0], id = 'samb:' + keyOf(e); es.forEach(x => st.sambCard.set(keyOf(x), id));
            // #509(대표 10/4 실물): 손님 메모는 우리가 못 고친다 → 이 카드에서 보내는 분을 바로 적어 넣는다. 입력칸은 메모에서 읽어낸 값으로 미리 채움(사람이 확인·수정 — 자동 적용 아님)
            const buyer = buyerName(e), memo = memoOf(e), hint = hintOf(e), only = nameOnly(e);
            const guess = (hint.name && String(hint.name).trim()) || (e.sender && e.sender.name && String(e.sender.name).trim()) || (buyer && memo.replace(/\s/g, '').includes(buyer.replace(/\s/g, '')) ? buyer : '');
            // 번호 칸: 메모에 전화번호가 하나만 있고 구매자·수취인 번호가 아니면 미리 채움(같은 번호면 바꿀 것이 없어 빈칸)
            const known = [buyerTel(e), digitsOf(e.conv['수취인연락처1']), digitsOf(e.conv['수취인연락처2'])].filter(Boolean);
            const phone = (e.sender && e.sender.phone) || (hint.phone && !known.includes(digitsOf(hint.phone)) ? hint.phone : '');
            cards.push({ id, keys: es.map(keyOf), fix: es.map(keyOf), fixF: ['opt'], type: 'sender-order', tag: '보내는이', title: groupTitle(es), lines: [telLine(e), ['손님 메모', memo], ['처리', only ? '손님 메모가 이름뿐이에요. 보내는 분으로 넣으려면 확인하고 [이대로 넣기]를 눌러 주세요.' : '손님 메모가 분명하지 않아 자동으로 바꾸지 않았어요. 보내는 분을 여기에 적어 넣거나 그대로 둘 수 있어요.'], ...groupLines(es)], sender: { name: guess, phone, addr: '', memo: only ? '' : restOf(e, true, false).rest, orig: memo }, ...(st.ai.tailAsk.get(keyOf(e)) ? { tail: st.ai.tailAsk.get(keyOf(e)) } : {}) });   // 배송메세지 칸 = 보내는이 부탁 글을 뺀 나머지(#516 · 사람이 확인)
        });
        // ③-b 배송메세지 정리(#516 대표 10/4 「보내는이가 확인되면 기본 문구로 · 인사말 같은 글은 남겼다 · 당일 발송 요청도 정답은 기본 문구」)
        //   대상 = 보내는이를 바꾸는 주문(v2 자동 · 메모 줄 지정)과 당일 발송 요청 메모. 요청 글뿐이라고 확실할 때만(sure && rest==='') 자동으로 기본 문구,
        //   글이 남거나 확실하지 않으면 카드로(남길 글을 미리 채워 사람이 확인). 실자료 117건에서 「자동으로 비웠는데 수기본엔 글이 남은」 경우 0건.
        st.memoAuto = new Map(); st.memoCard = new Map();
        const memoTargets = s.merged.filter(e => {
            if (e.individual || (e.excluded && !e.userTouched) || !memoOf(e) || st.sambCard.has(keyOf(e))) return false;
            if (e.reqKind === 'today' && !e.sender) return false;                       // v2가 이미 메모를 비우는 주문(직원 줄로 그날 발송 확정)
            return (e.sender && !e.sender.ambiguous) || sm.line.has(keyOf(e)) || sameDay(e) || st.ai.memoAsk.has(keyOf(e)) || st.ai.tailAsk.has(keyOf(e));
        });
        const tailAskOf = es => { for (const x of es) { const t = st.ai.tailAsk.get(keyOf(x)); if (t) return t; } return null; };   // #525: AI가 손님 메모에서 읽은 「품목 뒤에 붙일 말」(자동으로 붙이지 않는다 — 카드에서 확인)
        groupBy(memoTargets, sameBuyerMemo).forEach(es => {
            const e = es[0];
            // #518: AI가 「남길 글」을 제안했지만 확신이 없다고 한 메모는 그 글을 미리 채워 카드로
            const r = st.ai.memoAsk.has(keyOf(e)) ? { rest: st.ai.memoAsk.get(keyOf(e)), removed: '', sure: false } : restOf(e, (e.sender && !e.sender.ambiguous) || sm.line.has(keyOf(e)), sameDay(e));
            const tail = tailAskOf(es);
            if (r.rest === memoOf(e) && !tail && !st.ai.memoAsk.has(keyOf(e))) return;   // 뺄 것이 없음 → 원문 그대로(종전과 같음) · #680: AI 가 「확실하지 않다」고 한 메모는 글이 같아도 카드로
            if (r.sure && r.rest === '' && !tail) { es.forEach(x => st.memoAuto.set(keyOf(x), true)); info.push({ t: `배송메세지를 기본 문구로: ${groupTitle(es)} — 손님 메모 「${memoOf(e)}」 → 「기본 문구」`, keys: es.map(keyOf) }); return; }
            const id = 'memo:' + keyOf(e); es.forEach(x => st.memoCard.set(keyOf(x), id));
            cards.push({ id, keys: es.map(keyOf), fix: es.map(keyOf), fixF: ['name', 'phone', 'addr', 'opt'], type: 'memo-edit', tag: '배송메세지', title: groupTitle(es), lines: [telLine(e), ['손님 메모', memoOf(e)], ['처리', '보내는이·발송일 부탁 글을 빼고 택배사 양식에 남길 글을 확인해 주세요. 비우면 기본 문구가 들어가요.'], ...groupLines(es)], memo: { rest: r.rest, orig: memoOf(e) }, ...(tail ? { tail } : {}) });
        });
        // #995(대표 11/2 「고」): 날짜 줄로 그날 발송 확정(today · 보내는이 없음)된 주문 = 손님 메모를 v2 가 통째로 비운다 → 날짜 글뿐이면 종전 그대로(카드·참고 줄 없음 · 쓰기 없음) · 다른 글이 남거나 확실치 않으면 메모 재확인 카드(남길 글 미리 채움)
        //   줄에 「메모무시」라고 직접 적으면 사람이 이미 정한 것 = 카드 없음(종전 그대로) · 사이즈 말뿐이고 옵션 꼬리가 이미 붙었으면 카드 없음(#623 · 종전 그대로)
        //   AI 는 안 태움(aiCollect today 거름 그대로 · recheck 라 AI 가 닫지도 않음) · 위 memoTargets 와 따로 돌려 다른 주문의 묶음·카드 무변경
        groupBy(s.merged.filter(e => e.reqKind === 'today' && !e.sender && !e.individual && !e.excluded && e.req && !!memoOf(e) && !st.sambCard.has(keyOf(e)) && !/메모\s*무시/.test(lineRaw(e.req)) && !(typeof c.sizeOnlyMemo === 'function' && /\s(?:2S|S|M)사이즈로!\s*$/.test(String(e.conv['옵션정보'] || '')) && c.sizeOnlyMemo(memoOf(e)))), e => { const k = sameBuyerMemo(e); return k ? k + '|' + e.req.srcLine : null; }).forEach(es => {
            const e = es[0], r = (typeof c.memoRest === 'function' ? c.memoRest(memoOf(e), { sender: sm.line.has(keyOf(e)) && (SENDER_WORD.test(memoOf(e)) || /드림|올림/.test(memoOf(e))), sameDay: true, buyerName: buyerName(e), clause: true }) : null) || { rest: memoOf(e), sure: false };
            if (r.sure && r.rest === '') return;
            const rl = lineRaw(e.req), fromBox = !OMF.removed && OMF.lines.some(y => y.text.trim() === rl), id = 'memo:' + keyOf(e);
            es.forEach(x => st.memoCard.set(keyOf(x), id));
            cards.push({ id, keys: es.map(keyOf), fix: es.map(keyOf), fixF: ['name', 'phone', 'addr', 'opt'], type: 'memo-edit', tag: '메모 재확인', recheck: true, title: groupTitle(es), lines: [telLine(e), [fromBox ? '메모함 줄' : '메모 줄', `${md(e.req.date)} 발송 · ${rl}`], ['손님 메모', memoOf(e)], ['처리', '메모 줄대로 발송돼요. 손님 메모에서 택배사 양식에 남길 글을 확인해 주세요. 날짜 글은 빼 주세요. 비우면 기본 문구가 들어가요.'], ...groupLines(es)], memo: { rest: r.rest, orig: memoOf(e) } });
        });
        // #623(대표 10/10): 손님 메모의 사이즈 요청이 이미 옵션 꼬리로 붙은 주문(v2 addSizeSuffix)인데 메모가 「사이즈 말 + 부탁 말씨」뿐이면 AI 에 보내지 않고 규칙으로 기본 문구.
        //   카드가 걸린 주문·보내는이·날짜 확인·AI 가 이미 물어본 메모는 건드리지 않는다(종전 길 그대로) · 기사님 말이 같이 있으면 sizeOnlyMemo 가 거짓 → 종전대로 AI.
        if (typeof c.sizeOnlyMemo === 'function') {
            const carded = new Set(); cards.forEach(cd => [...(cd.keys || []), ...(cd.fix || [])].forEach(k => carded.add(k)));
            groupBy(s.merged.filter(e => {
                const k = keyOf(e), tl = String(e.conv['옵션정보'] || '').match(/\s((?:2S|S|M)사이즈로!)\s*$/);
                if (!tl || e.individual || (e.excluded && !e.userTouched) || !memoOf(e) || e.sender || e.flag || e.req || e.reqKind) return false;
                if (carded.has(k) || st.sambCard.has(k) || st.memoAuto.get(k) || st.memoCard.has(k) || st.ai.memoAsk.has(k) || st.ai.tailAsk.has(k)) return false;
                return c.sizeOnlyMemo(memoOf(e));
            }), sameBuyerMemo).forEach(es => {
                const e = es[0], tl = String(e.conv['옵션정보'] || '').match(/\s((?:2S|S|M)사이즈로!)\s*$/)[1];
                es.forEach(x => st.memoAuto.set(keyOf(x), true));
                info.push({ t: `사이즈 지정(손님 메모): ${groupTitle(es)} — 손님 메모 「${memoOf(e)}」 → 「${tl}」 · 배송메세지 → 「기본 문구」`, keys: es.map(keyOf) });
            });
        }
        // #548 「번호 + 사이즈」 줄 — 귤 주문에만 자동으로 꼬리 · 받는 분 번호였으면 확인 카드
        info.push(...sizeApply());
        (st.sizeLines || []).forEach(z => {
            const r = st.sizeRes.get(z.srcLine); if (!r) return;
            if (r.box) {   // #601
                const a = st.boxAsk && st.boxAsk.get(z.srcLine);
                if (a) cards.push({ id: 'lbox:' + z.srcLine + ':' + z.raw, type: 'line', tag: '메모 줄', title: z.raw, lines: [['이유', a.why ? a.why + ' — 박스별 사이즈를 붙이지 않았어요.' : `주문 박스가 더 많아요 — ${a.note}개(그 박스는 사이즈 없이 나가요).`], ['처리', '맞으면 [확인함] · 아니면 메모 줄을 고쳐 [다시 판정]하거나 그 주문 카드의 「이 주문 직접 고치기 → 박스별로 다르게」에서 정해 주세요.']], choices: [['ok', '확인함', 1]] });
                return;
            }
            if (r.rv) {
                if ((s.allLines || []).some(l => l.srcLine === z.srcLine)) return;   // 날짜도 같이 적힌 줄은 아래 메모 줄 쪽 카드 하나로
                const rid = 'lrecv:' + z.srcLine + ':' + z.raw;
                if (st.dec.get(rid) !== 'ok') cards.push({ id: rid, type: 'line', tag: '메모 줄', title: z.raw, recv: { srcLine: z.srcLine, digits: z.digits, keys: r.rv.map(keyOf) },
                    lines: [['이유', '이 번호는 구매자가 아니라 받는 분 번호예요. 메모 줄은 구매자 번호(또는 주문번호)로 찾기 때문에 지금은 어느 주문에도 안 붙었어요.'], ...r.rv.slice(0, 8).map((e, i) => [r.rv.length > 1 ? `주문 ${i + 1}` : '주문', orderLine(e)]), ['처리', '적용하면 이 줄의 번호를 그 주문의 주문번호로 바꿔 다시 판정해요(사이즈는 귤 주문에만 붙어요).']],
                    choices: [['apply', r.rv.length > 1 ? `${r.rv.length}건 모두 적용` : '이 주문에 적용', 1], ['ok', '넘어감']] });
                else { cards.push({ id: rid, type: 'line', tag: '메모 줄', title: z.raw, lines: [['이유', '받는 분 번호로 적힌 줄이에요.']], choices: [['apply', '적용', 1], ['ok', '넘어감']] }); info.push(`주문 없음: ${z.raw} (받는 분 번호 — 넘어감)`); }
            } else if (r.k === 'none') info.push({ t: omChecked(z.srcLine) ? `취소됐을 수 있어요 · 확인 필요: ${z.raw}` : `주문 없음: ${z.raw}`, line: z.srcLine });
            else if (r.k === 'warn' && !r.n) info.push({ t: `사이즈를 붙일 귤 로얄과 주문이 없어요: ${z.raw}`, line: z.srcLine });
        });
        // #850-f 같은 주문에 사이즈만 다른 메모 줄 둘 — 하나 고르기(고르기 전엔 둘 다 안 붙음)
        (st.sizeDup || []).forEach(g => cards.push({ id: g.id, type: 'line', tag: '메모 줄', title: `같은 손님에 사이즈 요청이 둘이에요(${g.sizes.join(' · ')})`, keys: g.keys,
            lines: [...g.raws.map((r, i) => [`메모 줄 ${i + 1}`, r]), ...g.es.slice(0, 4).map((e, i) => [g.es.length > 1 ? `주문 ${i + 1}` : '주문', orderLine(e)]), ['처리', '고른 사이즈만 귤 로얄과 주문에 붙여요 · 「안 붙임」이면 사이즈 없이 나가요']],
            choices: [...g.sizes.map((z, i) => [z, z + '사이즈로!', i ? 0 : 1]), ['skip', '안 붙임']] }));
        // #1140 손님 메모 사이즈가 애매한 귤 로얄과 주문 — 고르기 전엔 안 붙음(sizeApply 가 고른 것만 붙임)
        (st.sizeAmb || []).forEach(g => cards.push({ id: g.id, type: 'line', tag: '사이즈 확인', title: groupTitle(g.es), keys: g.keys,
            lines: [telLine(g.es[0]), ['손님 메모', g.memo], ...g.es.slice(0, 4).map((e, i) => [g.es.length > 1 ? `주문 ${i + 1}` : '주문', orderLine(e)]), ['이유', '손님 메모에 사이즈 말이 둘 이상이거나 「말고·작아서」 같은 말이 붙어 자동으로 정하지 않았어요'], ['처리', '고른 사이즈만 귤 로얄과 주문 옵션 끝에 붙어요 · 「안 붙임」이면 사이즈 없이 나가요']],
            choices: [['2S', '2S사이즈로!'], ['S', 'S사이즈로!'], ['M', 'M사이즈로!'], ['skip', '안 붙임']] }));
        // #883 과수 줄 카드(만감류 아님 · 받는 분 번호 · 박스 수 · 과수 둘 · 사이즈+과수)
        (st.gwaAsk || []).forEach(a => cards.push({ id: a.id, type: 'line', tag: '메모 줄', title: a.title, keys: (a.es || []).map(keyOf), lines: [...(a.raws || []).map((r, i) => [`메모 줄 ${i + 1}`, r]), ['이유', a.why], ...(a.es || []).slice(0, 4).map((e, i) => [a.es.length > 1 ? `주문 ${i + 1}` : '주문', orderLine(e)]), ...(a.note ? [['처리', a.note]] : [])], choices: a.choices || [['ok', '확인함', 1]] }));
        // #583 ⑥ 「번호 업그레이드」 줄 — 사이즈를 카드에서 눌러 고른다(귤 로얄과만 · 아니면 이유)
        (st.upLines || []).forEach(u => {
            const r = st.upRes && st.upRes.get(u.srcLine); if (!r) return;
            const no = r.hit.filter(e => !r.okE.includes(e));
            const why = !r.hit.length ? '이 번호(구매자 번호·주문번호)의 주문이 배송준비에 없어요.' : !r.okE.length ? '사이즈(2S·S·M)는 귤 로얄과 주문에만 붙여요(선물용·소과·중대과·황금향 등은 제외). 이 손님 주문에는 해당 품목이 없어요.' : '';
            cards.push({ id: r.id, type: 'sizeup', tag: '메모 재확인', recheck: true, title: u.raw, keys: r.hit.map(keyOf), ...(r.hit.length ? { fix: r.hit.map(keyOf), fixF: ['name', 'phone', 'addr', 'memo', 'opt'] } : {}), sizes: r.okE.length ? ['2S', 'S', 'M'] : [], okN: r.okE.length,
                lines: [['직원 메모 줄', u.raw], ...(r.hit.length ? [telLine(r.hit[0])] : []), ...r.hit.slice(0, 6).map((e, i) => [r.hit.length > 1 ? `주문 ${i + 1}` : '주문', orderLine(e) + (r.okE.includes(e) ? '' : ' — 사이즈 지정 대상 아님')]), ...(r.hit.length > 6 ? [['', `그 밖에 ${r.hit.length - 6}건`]] : []),
                    why ? ['안 되는 이유', why] : ['처리', `사이즈를 누르면 귤 로얄과 주문 ${r.okE.length}건의 옵션 끝에 「○사이즈로!」가 붙어요${no.length ? ` (다른 품목 ${no.length}건은 그대로)` : ''}.`],
                    ...(u.expect != null && u.expect !== r.hit.length ? [['건수', `적은 건수 ${u.expect}건 · 실제 주문 ${r.hit.length}건`]] : [])],
                choices: [['skip', '넘어감']] });
        });
        // #583 ⑤ 클코가 틀로 고쳐 쓴 직원 메모 줄 — 원문과 고친 줄을 나란히 보여 주고 사람이 정한다(이대로 / 원문대로 = 고침을 버리고 규칙 판정으로 / 제외 = 그 줄 빼기)
        if (st.lineFix) st.lineFix.forEach((orig, fixed) => {
            if (!memoLines.some(x => x.trim() === fixed)) return;
            cards.push({ id: 'lfix:' + fixed, type: 'line', tag: '메모 재확인', recheck: true, title: fixed, lines: [['원래 적은 줄', orig], ['클코가 고친 줄', fixed], ['처리', '클코가 틀에 맞게 고쳐 쓴 줄이에요(번호는 그대로). 맞으면 [이대로], 아니면 [원문대로](고침을 버리고 적은 그대로 다시 판정) 또는 [제외](이 줄을 메모 칸에서 뺌).']], choices: [['ok', '이대로', 1], ['orig', '원문대로'], ['drop', '제외']] });
        });
        // ④ 메모 줄
        (s.allLines || []).forEach(l => {
            if (l.bad) { cards.push({ id: 'lbad:' + l.srcLine + ':' + l.line, type: 'line', tag: '메모 줄', title: l.line, lines: [['이유', '번호를 찾지 못했어요. 요청일자, 번호, 비고, 플랫폼 순으로 적어 주세요.']], choices: [['ok', '이 줄은 넘어감', 1]] }); return; }
            if (l.expect != null && l.hits && l.expect !== l.hits) cards.push({ id: 'lcnt:' + l.srcLine + ':' + l.line, type: 'line', tag: '메모 줄', title: l.line, lines: [['이유', `비고는 ${l.expect}건인데 실제 주문은 ${l.hits}건이에요.`]], choices: [['ok', '확인함', 1]] });
            if (!l.hits) {
                // #548(대표 10/6 실발주): 메모 줄의 번호가 구매자가 아니라 받는 분 번호였던 경우 — 번호가 통째로 같은 주문만 후보(끝 4자리만 같은 주문은 띄우지 않는다)
                const rv = recvMatches(l), rid = 'lrecv:' + l.srcLine + ':' + l.line;
                if (rv.length && st.dec.get(rid) !== 'ok') {
                    cards.push({ id: rid, type: 'line', tag: '메모 줄', title: l.line, recv: { srcLine: l.srcLine, digits: l.digits, keys: rv.map(keyOf) },
                        lines: [['이유', '이 번호는 구매자가 아니라 받는 분 번호예요. 메모 줄은 구매자 번호(또는 주문번호)로 찾기 때문에 지금은 어느 주문에도 안 붙었어요.'], ...rv.slice(0, 8).map((e, i) => [rv.length > 1 ? `주문 ${i + 1}` : '주문', orderLine(e)]), ...(rv.length > 8 ? [['', `그 밖에 ${rv.length - 8}건`]] : []), ['처리', '적용하면 이 줄의 번호를 그 주문의 주문번호로 바꿔 다시 판정해요.']],
                        choices: [['apply', rv.length > 1 ? `${rv.length}건 모두 적용` : '이 주문에 적용', 1], ['ok', '넘어감']] });
                } else {
                    if (rv.length) cards.push({ id: rid, type: 'line', tag: '메모 줄', title: l.line, lines: [['이유', '받는 분 번호로 적힌 줄이에요.']], choices: [['apply', '적용', 1], ['ok', '넘어감']] });   // 넘어간 카드(끝난 것으로 보임 · [바꾸기]로 다시)
                    const sd0 = !rv.length ? omSplitDone(l.srcLine) : null;   // #1121
                    info.push({ t: sd0 ? `입력삭제 첫날(${md(sd0)}) 발송처리 끝 · 남은 주소 줄은 날짜대로: ${l.line}` : omChecked(l.srcLine) ? `취소됐을 수 있어요 · 확인 필요: ${l.line}` : `주문 없음: ${l.line}${rv.length ? ' (받는 분 번호 — 넘어감)' : l.date && l.date < s.today ? ' (지난 날짜 — 이미 처리된 듯)' : ''}`, line: l.srcLine });
                }
            }
        });
        (st.recvFix || []).forEach(x => info.push(`받는 분 번호로 적은 줄을 주문번호로 바꿈: ${x.raw} → ${x.n}건`));
        (st.prep.notes || []).forEach(n => {
            if (n.type === 'line-split') cards.push({ id: 'lsplit:' + n.srcLine + ':' + n.raw, type: 'line', tag: '메모 줄', title: n.raw, lines: [['이유', '일부 박스만 따로 보내는 줄이에요. 프로그램이 박스를 나누지 않아요.'], ['처리', /입력\s*[oO○0]?\s*[·,]?\s*삭제|개별\s*발송/.test(n.raw) ? '이 줄은 입력삭제라 그 주문이 통째로 택배사 양식에서 빠져요. 현금파일에 그 주문의 박스를 전부(주문 주소로 가는 박스 포함) 적어 주세요. 박스 수가 다르면 「박스 수」 카드가 떠요.' : '따로 보낼 박스는 현금파일에 주소 줄을 적고, 이 구매자를 입력삭제로 적은 뒤 [다시 판정]을 눌러 주세요.']], choices: [['ok', '확인함', 1]] });
            else if (n.type === 'line-noship') cards.push({ id: 'lnoship:' + n.srcLine + ':' + n.raw, type: 'line', tag: '메모 줄', title: n.raw, lines: [['이유', n.detail || '요청한 날이 토요일이거나 발송휴무일이에요.']], choices: [['ok', '확인함', 1]] });
            else if (n.type === 'weekday') info.push({ t: `요일 풀이: ${n.raw} → ${n.detail}`, line: n.srcLine });
            else if (n.type === 'indiv-today') info.push({ t: `날짜 없는 개별발송 줄: ${n.raw} → ${n.detail || '기준 발송일 개별발송으로 읽었어요'}`, line: n.srcLine, indivRaw: n.raw });
            else if (n.type === 'line-baddate') cards.push({ id: 'lbaddate:' + n.srcLine + ':' + n.raw, type: 'line', tag: '메모 줄', title: n.raw, lines: [['이유', n.detail || '달력에 없는 날짜예요. 날짜를 고쳐 적고 [다시 판정]을 눌러 주세요.'], ['처리', '이 카드는 메모 칸에서 그 줄의 날짜를 고치면(또는 줄을 지우면) 사라져요 · 그 전에는 파일을 만들 수 없어요(날짜 없이 넘기면 오늘 나가요).']], choices: [] });   /* #1186-b 단추 없음 = 줄을 고쳐야만 넘어감 */
            else if (n.type === 'indiv-nodate') cards.push({ id: 'lnodate:' + n.srcLine + ':' + n.raw, type: 'line', tag: '메모 줄', title: n.raw, lines: [['이유', '개별발송 줄에 날짜가 없어요. 요청일자를 적고 [다시 판정]을 눌러 주세요.']], choices: [['ok', '확인함', 1]] });
        });
        (st.prep.senders || []).forEach(sd => {
            if (sd.ambiguous) cards.push({ id: 'samb-line:' + sd.srcLine + ':' + sd.raw, type: 'sender-edit', tag: '보내는이 메모', title: sd.raw, lines: [['이유', sd.why || '이름, 번호, 주소가 어디까지인지 분명하지 않아요.']], sender: sd });
        });
        sm.nohit.forEach(sd => { const rv = recvMatches({ digits: digitsOf(sd.key) });   // #956 받는 분 번호로 적은 보내는이 줄 = 안내만(자동 적용·새 단추 없음 · id·건수 그대로)
            cards.push({ id: 'snohit:' + sd.srcLine + ':' + sd.raw, type: 'line', tag: '보내는이 메모', title: sd.raw, lines: rv.length ? [['이유', '이 번호는 구매자가 아니라 받는 분 번호예요. 보내는이는 구매자 번호(또는 주문번호)로 찾아서 지금은 어느 주문에도 안 붙었어요.'], ...rv.slice(0, 6).map((e, i) => [rv.length > 1 ? `주문 ${i + 1}` : '주문', orderLine(e) + (e.individual ? ' · 입력삭제 주문(택배사 양식은 현금파일 줄로 나가요)' : '')]), ...rv.slice(0, 6).map((e, i) => [rv.length > 1 ? `구매자 번호 ${i + 1}` : '구매자 번호', buyerTel(e) ? fmtTel(buyerTel(e)) : '없음']), ...(rv.length > 6 ? [['', `그 밖에 ${rv.length - 6}건`]] : [])] : [['이유', '이 번호의 주문이 배송준비에 없어요. 보내는이를 넣을 주문이 없어요.']], choices: [['ok', '확인함', 1]] }); });
        // #866(대표 10/26 「메모 줄로 바꾼 보내는이가 안 보여」): 메모 줄 보내는이도 사이즈 줄처럼 참고 줄로(확인할 것에 안 셈) — 줄마다 그 줄이 잡은 주문(입력삭제 = 현금파일 줄이 나가므로 뺌)
        //   카드에서 확정한 애매한 메모 줄(samb-line)도 메모 줄이라 같이 보인다 · 손님 메모 카드(samb:)에서 적은 보내는이는 메모 줄이 아니라 뺀다 · 직접 고친 주문은 그 값이 나가므로 따로 센다
        { const ords = s.merged.filter(e => !e.individual).map(e => ({ key: keyOf(e), digits: buyerTel(e), ids: idsOf(e), recipient: String(e.conv['수취인명'] || '').trim() }));
          (st.prep.senders || []).forEach(sd => {
              const d = sd.ambiguous ? st.dec.get('samb-line:' + sd.srcLine + ':' + sd.raw) : null, x = !sd.ambiguous ? sd : d && d.use && d.name ? { ...sd, name: d.name, phone: d.phone || '', addr: d.addr || '', ambiguous: false } : null;
              if (!x || !x.name) return;
              const keys = [...c.applySenders([x], ords).byKey.keys()]; if (!keys.length) return;
              const nm = /드림$/.test(x.name) ? x.name : x.name + ' 드림', hand = keys.filter(k => { const p = st.patch.get(k); return !!(p && p.sender && p.sender.name); }).length;
              info.push({ t: `메모 줄로 보내는이 지정: ${sd.raw} → 주문 ${keys.length}건에 「${nm}」${hand ? ` · 그중 ${hand}건은 직접 고친 값으로 나가요` : ''}`, keys, line: sd.srcLine });
          }); }
        // ⑤ 현금파일 대조
        const orders = s.merged.map(e => ({ key: keyOf(e), digits: buyerTel(e), qty: qtyOf(e), individual: !!e.individual, excluded: !!e.excluded, buyer: buyerName(e), opt: String(optOf(e) || '') }));   // #894 opt = 품목별 대조(itemDiff)
        if (st.cash && !st.cash.ok) cards.push({ id: 'cashfmt', type: 'block', tag: '현금파일', title: st.cashName, lines: [['이유', st.cash.error], ['처리', '파일을 고쳐 다시 고른 뒤 [다시 판정]을 눌러 주세요. 현금파일 없이 하려면 「오늘은 없음」을 체크해요.']], choices: [] });
        { const d = cdupInfo(); if (d) cards.push({ id: d.id, type: 'cash', tag: '현금파일', title: `같은 줄이 현금파일과 메모함에 둘 다 있어요(${d.dups.length}줄)`,
            lines: d.dups.slice(0, 6).map(r => ['같은 줄', `${r.cells[3] || ''} · ${core().stripTail(String(r.opt || ''), inCatalog).split(':').pop().trim()} ${r.qty || ''}박스 · ${String(r.cells[8] || '').slice(0, 24)}`]).concat([['이유', '현금파일 엑셀에 이미 있는 줄을 메모함에서도 넣었어요. 이대로면 택배사 양식에 두 번 들어가 두 번 나가요.'], ['처리', '[메모함 줄 빼기] = 메모함 쪽 줄만 빼요(추천) · 정말 두 박스 보내는 것이면 [둘 다 보냄]']]),
            choices: [['drop', '메모함 줄 빼기', 1], ['both', '둘 다 보냄']] }); }   // #894 F5
        const chk = c.cashCheck({ orders, cash: cashLive() });
        // 현금파일 카드 id 에는 내용(박스·행 수)을 넣는다 — 파일을 고쳐 내용이 달라지면 다시 묻게(워커2 지적 G)
        chk.missing.forEach(m => cards.push({ id: `cmiss:${m.digits}:${m.qty}`, type: 'cash', tag: '현금파일', title: `${m.buyer} · 입력삭제 ${m.qty}박스`, lines: [['이유', '입력삭제로 적었는데 현금파일에 이 구매자의 주소 줄이 없어요. 이대로면 택배사 파일에 없어 발송이 빠져요.'], ['처리', '현금파일에 주소 줄을 적어 다시 고른 뒤 [다시 판정]을 눌러 주세요.']], choices: [['skip', '주소 줄 없이 진행(다른 방법으로 보냄)']] }));
        info.forEach(x => {   // #604(대표 10/9): 「날짜 없는 개별발송 줄」 참고 줄 가운데 현금파일에 주소 줄이 없는 손님 것은 글·배지를 달리하고 그 현금파일 카드로 가게
            if (!x || typeof x !== 'object' || !x.indivRaw) return;
            const ds = (x.indivRaw.match(/[\d-]{8,}/g) || []).map(v => v.replace(/\D/g, '')), es = s.merged.filter(e => e.individual && (ds.includes(buyerTel(e)) || idsOf(e).some(id => x.indivRaw.includes(id))));
            const m = chk.missing.find(q => es.some(e => buyerTel(e) === q.digits)); if (!m) return;
            x.t = `입력삭제 · 현금파일 미확인: ${x.indivRaw} → 입력삭제로 읽었는데 현금파일에 이 구매자(${m.buyer})의 주소 줄이 없어요 — 현금파일 카드에서 확인해 주세요`; x.card = `cmiss:${m.digits}:${m.qty}`;
        });
        // #1119(대표 11/11) 메모함에서 날짜를 나눠 둔 입력삭제(입력삭제 줄 = 뒤 날짜 · 주소 줄 일부 = 오늘) = 「현금파일 줄은 오늘 보내는 게 맞음」을 사람이 이미 메모함에서 고른 것 → 카드 대신 참고 줄 · 세 조건 모두일 때만(주문 전부 뒤 날짜 · 그 줄 전부 메모함 줄 · 그 번호 입력삭제 메모 줄이 뒤 날짜로 대기) · 그 밖 = 종전 카드
        st.omSplit = []; const omSplitOf = m => { if (!m.allExcluded || OMF.removed) return null; const nos = [].concat(m.cashRows), rs = cashLive().filter(r => nos.includes(r.no)); if (!rs.length || rs.length !== nos.length || !rs.every(r => r.om)) return null; const ln = OMF.lines.find(l => l.lstate === 'wait' && /입력\s*[oO○0]\s*[·,]?\s*삭제\s*[xX×]|입력\s*삭제/i.test(l.text) && [...(l.text.match(/0\d[\d-]{7,13}/g) || []), l.checked && l.checked.buyer || ''].map(v => String(v).replace(/\D/g, '')).includes(m.digits)); return ln ? { buyer: m.buyer, boxes: rs.reduce((t, r) => t + (Number(r.qty) || 0), 0), date: ln.sd } : null; };
        chk.notIndiv = chk.notIndiv.filter(m => { const x = omSplitOf(m); if (!x) return true; st.omSplit.push(x); info.push(`${x.buyer}: 메모함에서 날짜를 나눠 뒀어요 · 오늘 ${x.boxes}박스 · 주문은 ${x.date ? md(x.date) + ' 에' : '그날'} 입력삭제`); return false; });
        chk.notIndiv.forEach(m => cards.push({ id: `cnot:${m.digits}:${[].concat(m.cashRows).join('.')}:${m.allExcluded ? 'x' : 'o'}`, type: 'cash', tag: '현금파일', title: `${m.buyer} · 현금파일 ${[].concat(m.cashRows).length}행(엑셀 ${[].concat(m.cashRows).join(', ')}행)`, lines: [['이유', m.allExcluded ? '현금파일에 이 구매자의 줄이 있는데, 주문은 오늘 안 나가는 건(뒤 날짜)이에요. 이대로면 현금파일 주소로는 오늘 나가요.' : '현금파일에 이 구매자의 줄이 있는데 주문은 입력삭제가 아니에요. 이대로면 주문 주소로도 나가고 현금파일 주소로도 나가요.'], ['처리', '입력삭제가 맞으면 메모에 입력삭제 줄을 넣고 [다시 판정]을 눌러 주세요.']], choices: [['extra', m.allExcluded ? '현금파일 줄은 오늘 보내는 게 맞음' : '둘 다 보내는 게 맞음(추가 발송)']] }));
        (chk.mixed || []).forEach(m => info.push(`${m.buyer}: 입력삭제 주문과 주문 주소로 나가는 주문이 함께 있어요(주문 ${m.orderKeys.length}건은 택배사 양식에 그대로).`));
        // #886 박스 수 카드 = 「일반 발송으로」를 고른 주문도 원래 입력삭제로 셈(카드가 그대로 남아 [바꾸기]로 되돌림) · 그 밖 카드는 지금 상태로
        const omNk = omNormKeys();
        const chkO = s.merged.some(e => e._indivOff) ? c.cashCheck({ orders: s.merged.map(e => ({ key: keyOf(e), digits: buyerTel(e), qty: qtyOf(e), individual: !!(e.individual || (e._indivOff && !omNk.has(keyOf(e)))), excluded: !!e.excluded, buyer: buyerName(e) })), cash: cashLive() }) : chk;
        const bdList = chk.boxDiff.slice(); chkO.boxDiff.forEach(m => { const id = `cbox:${m.digits}:${m.orderQty}:${m.cashQty}`, v = st.dec.get(id); if (typeof v === 'string' && v.startsWith('norm:') && !bdList.some(x => x.digits === m.digits)) bdList.push(m); });
        const normAddr = t => String(t || '').replace(/\s+/g, '').replace(/[,()]/g, '');
        // #900 1-A~E·G(대표 10/27) 입력삭제 박스 확인 = 구매자마다 카드 하나 · 품목별 표(주문/입력/차이) + 입력삭제 주문(「일반발송」 체크) + 주소 줄(「서비스」 체크) + 놓친 짝([바꾸기])
        //   차이 0 이 되면 [적용] · [확인함 — 이대로] 그대로 · id = cbox:번호:주문:입력(합 같고 품목만 다르면 끝에 :i품목별) · 1-G 자사몰 개인결제창 꼴은 카드 대신 안내 한 줄
        const ik = o => String(o == null ? '' : o).replace(/\s+(?:\d{1,2}\s*[~∼～〜-]\s*\d{1,2}과로|[^\s]*로)!+$/, '').replace(/\s+/g, ' ').trim();
        const short3 = t => String(t || '').split(/\s+/).slice(0, 3).join(' ');
        const optLab = o => core().stripTail(String(o || ''), inCatalog).split(':').pop().trim() || String(o || '');
        const cbxD = new Map(); bdList.forEach(m => cbxD.set(m.digits, { m, sum: false })); (chk.itemDiff || []).forEach(m => { if (!cbxD.has(m.digits)) cbxD.set(m.digits, { m, sum: true }); });
        cbxD.forEach(({ m, sum }, d) => {
            const es = s.merged.filter(e => (e.individual || (e._indivOff && !omNk.has(keyOf(e)))) && !e.excluded && buyerTel(e) === d);   // #970 점검 ② 메모함에서 일반발송으로 고른 주문 = 입력삭제로 안 셈
            const crow = cashLive().filter(r => !r.bang && !r.service && r.digits === d);
            const buyer = m.buyer || (es[0] ? buyerName(es[0]) : '');
            // #1121(대표 11/11) 메모함에서 날짜를 나눈 입력삭제(서버가 오늘 줄로 내보냄 · lines[].split) = 오늘 주소 줄 + 뒤 날짜 주소 줄이 주문과 맞으면 카드 대신 참고 줄(주문은 오늘 발송처리) · 안 맞으면 종전 카드
            const spl = !OMF.removed && crow.length && crow.every(r => r.om) ? (OMF.lines.find(l => l.split && l.split.k === d) || {}).split || null : null;
            const splTail = spl ? ` · 주문은 오늘 발송처리 · 나머지 ${spl.later}박스는 ${spl.later_date ? md(spl.later_date) : '그날'}` : '';
            if (es.length && es.every(e => e.ch === 'cafe24' && qtyOf(e) === 1 && !inCatalog(core().stripTail(String(optOf(e) || ''), inCatalog)))) { info.push(`${buyer}: 개인결제창입니다! · 주소 줄 ${crow.length}줄${splTail}`); return; }   // 1-G
            const oq = es.reduce((n, e) => n + qtyOf(e), 0), cq = crow.reduce((n, r) => n + (Number(r.qty) || 0), 0);
            let table = null;
            if (es.every(e => ik(optOf(e))) && crow.every(r => ik(r.opt))) { const w = new Map(), h = new Map(); es.forEach(e => { const k = ik(optOf(e)); w.set(k, (w.get(k) || 0) + qtyOf(e)); }); crow.forEach(r => { const k = ik(r.opt); h.set(k, (h.get(k) || 0) + (Number(r.qty) || 0)); }); table = [...new Set([...w.keys(), ...h.keys()])].map(k => ({ it: k, lab: optLab(k), o: w.get(k) || 0, c: h.get(k) || 0 })); }
            if (spl && spl.later > 0 && oq === cq + spl.later && (!table || (() => { const lw = new Map(); (spl.later_items || []).forEach(x => { const k = ik(x.opt); lw.set(k, (lw.get(k) || 0) + (Number(x.qty) || 0)); }); return [...new Set([...table.map(t => t.it), ...lw.keys()])].every(k => { const t = table.find(y => y.it === k) || { o: 0, c: 0 }; return t.o === t.c + (lw.get(k) || 0); }); })())) { info.push(`${buyer}: 오늘 ${cq}박스${splTail}`); return; }
            const bn = String(buyer || '').replace(/\s+/g, ''), nmA = a => String(a || '').replace(/[!！]/g, '').replace(/\(제주아꼼이네\)/g, '').replace(/\s*(?:드림|올림)\s*$/, '').replace(/\s+/g, '');
            const pair = cbxPairCand(d), mineC = cashLive().filter(r => r.bang && !r.service && (digitsOf(r.cells[10]) === d || digitsOf(r.cells[1]) === d || (bn.length >= 2 && nmA(r.cells[0]) === bn)));
            const orders = es.map(e => { const ad = normAddr(addrOf(e)), dup = cashLive().filter(r => r.bang && !r.service && normAddr(r.addr) === ad).length;
                return { key: keyOf(e), qty: qtyOf(e), it: ik(optOf(e)), lab: `${chLab(e)} ${(idsOf(e)[0] || '').slice(-6)} · ${optLab(optOf(e))} ${qtyOf(e)}박스 · ${short3(addrOf(e))}`, block: dup ? `같은 주소 현금 줄(「!」) ${dup}줄이 이미 나가요 — 일반발송이면 그 집에 또 가요` : (mineC.length ? '이 구매자 현금 줄(「!」)이 따로 있어요 — 짝 안 된 주소 줄이면 아래 [바꾸기]' : null) }; });
            const rows = crow.map(r => ({ id: r.om && r.omId != null ? r.omId : null, qty: Number(r.qty) || 0, it: ik(r.opt), lab: `${r.cells[3] || ''} · ${optLab(r.opt)} ${r.qty}박스 · ${short3(r.addr)}` }));
            const id = cbxId(d, oq, cq, table);
            const v = st.dec.get(id), normKeys = typeof v === 'string' && v.startsWith('norm:') ? v.slice(5).split(',').filter(Boolean) : [];
            es.filter(e => normKeys.includes(keyOf(e))).forEach(e => info.push({ t: `입력삭제에서 뺌(일반발송): ${orderLine(e)} — 박스 확인 카드에서 고름 · 택배사 양식에 주문 주소로`, keys: [keyOf(e)] }));
            const shortN = table ? table.reduce((n, t) => n + Math.max(0, t.o - t.c), 0) : Math.max(0, oq - cq);
            // #1145(대표 11/14 「고치면 좋을 것 손질」) 박스 합은 같고 품목만 다름(손님이 품목을 바꿔 주소 줄 품목을 고친 꼴) = 「모자란 n박스」 글 대신 무엇이 나가는지 · 카드 조건·[확인함]·파일 만들기 막기는 그대로
            const swap = sum && oq === cq && table ? (() => { const part = k => table.filter(t => t[k] > 0).map(t => `${t.lab} ${t[k]}박스`).join(' · '); return { o: part('o'), c: part('c') }; })() : null;
            cards.push({ id, type: 'cashbox', tag: '박스 수', title: `${buyer} · 입력삭제 확인 필요 · 주문 ${oq}박스 / 입력 ${cq}박스`,
                lines: swap ? [['이유', '박스 합은 같은데 품목이 주문과 달라요(품목을 바꾼 주문일 수 있어요).'],
                    ['나가는 것', `주문 = ${swap.o} · 주소 줄 = ${swap.c} → 주소 줄 품목으로 ${cq}박스가 나가요`],
                    ['처리', '맞으면 [확인함 — 이대로] · 주문 품목으로 보내려면 메모함에서 주소 줄 품목을 고쳐 주세요']]
                  : [['이유', sum ? '박스 합은 같은데 품목별 박스가 달라요.' : oq > cq ? '입력(주소 줄)이 주문보다 적어요. 빠진 박스가 없는지, 새로 추가된 주문은 아닌지 확인해 주세요.' : '입력(주소 줄)이 주문보다 많아요(서비스·추가 발송일 수 있어요).'],
                    ['처리', '모자라면 주문을 「일반발송」(스토어 주소로) · 남으면 주소 줄을 「서비스」(주문과 별개 현금건 · 운송장 등록 안 함) · 품목별 차이가 0 이 되면 [적용]'],
                    ...(shortN ? [['확인함', `확인함 = 모자란 ${shortN}박스는 오늘 안 나가요 · 새로 추가된 주문이면 「일반발송」`]] : [])],
                box: { digits: d, buyer, oq, cq, table, orders, rows, pair, normKeys, swap: !!swap }, pair, choices: [['ok', '확인함 — 이대로', 1]] });
        });
        // #900 1-E 입력삭제인데 주소 줄 0(cmiss) = 그 번호 짝 안 된 현금 줄을 바로 [바꾸기]
        cards.forEach(cd => { if (/^cmiss:/.test(cd.id)) { const p = cbxPairCand(cd.id.split(':')[1]); if (p.length) cd.pair = p; } });
        (chk.strangers || []).forEach(x => { const ss = x.digits && !OMF.removed ? (OMF.splitSent || []).find(y => y && y.k === x.digits) : null;   // #1121 첫날 발송처리 끝난 날짜 나눔 입력삭제의 남은 주소 줄
            info.push(ss ? `입력삭제 구매자(끝 ${x.digits.slice(-4)}): 첫날(${md(ss.date)}) 발송처리 끝 · 오늘 ${cashLive().filter(r => r.digits === x.digits).reduce((t, r) => t + (Number(r.qty) || 0), 0)}박스(운송장은 주문에 안 붙음)` : `현금파일에만 있는 구매자(재발송 등): 엑셀 ${[].concat(x.rows).join(', ')}행`); });
        (chk.unchecked || []).forEach(x => info.push(`번호가 가려진 입력삭제 주문(선물하기 등)은 현금파일과 대조하지 못했어요: ${x.buyer || ''} ${x.qty || ''}박스`));
        // ⑥ 거래처를 못 정한 품목
        const opts = new Set();
        s.merged.forEach(e => { if (goingOut(e) || st.dec.has('ord:' + keyOf(e))) opts.add(optOf(e)); });   // #525: 대화 칸에서 품목 이름을 바꾼 주문은 새 이름으로
        (cashLive()).forEach(r => opts.add(r.opt));
        [...opts].filter(o => !c.partnerOf(o, st.byPartner)).sort().forEach(o => cards.push({ id: 'pick:' + o, type: 'pick', tag: '거래처', title: o || '(옵션정보 빈칸)', lines: [['이유', c.dongBad && c.dongBad(o) ? c.DONG_HINT + ' — 메모함·현금파일에서 고친 뒤 다시 판정해 주세요.' : '품목별 금액에 없는 이름이라 어느 거래처 파일에 넣을지 몰라요.']], picks: Object.keys(st.byPartner) }));
        // 오늘 안 나가는 주문(v2가 손님 메모·직원 줄의 뒤 날짜로 스스로 뺀 것) — 어느 주문인지 볼 수 있게 참고 목록에
        const handExcl = e => { const p = st.patch.get(keyOf(e)); return p && typeof p.excl === 'boolean' && !e.individual ? p : null; };
        s.merged.forEach(e => { if (!e.individual && e.excluded && !e.userTouched && !handExcl(e)) info.push({ t: `오늘 안 나감: ${orderLine(e)} — ${e.req ? `메모 줄 요청일 ${md(e.req.date)}` : `손님 메모 「${memoOf(e)}」`}`, keys: [keyOf(e)], flip: 'send', ...(e.req ? { line: e.req.srcLine } : {}) }); });
        // #583-c(대표 10/8 「오늘 안 나감을 오늘 발송으로 되살리는 길」): 사람이 버튼으로 발송일 판정을 뒤집은 주문 — 참고 줄에 남기고 반대 버튼을 둔다
        s.merged.forEach(e => { const p = handExcl(e); if (p && p.exclBy === 'card') info.push({ t: `${p.excl ? '오늘 발송 제외(사람)' : '오늘 발송으로 바꿈(사람)'}: ${orderLine(e)}${memoOf(e) ? ` — 손님 메모 「${memoOf(e)}」` : ''}`, keys: [keyOf(e)], flip: p.excl ? 'send' : 'excl' }); });
        s.merged.forEach(e => { const k = keyOf(e); if (st.ai.memo.has(k) && goingOut(e)) info.push(`AI가 배송메세지 정리: ${orderLine(e)} — 「${memoOf(e)}」 → 「${st.ai.memo.get(k) || '기본 문구'}」`); });
        // #583-f(대표 10/8): AI 읽기가 실패했거나 꺼져 있으면, AI 에 올렸던 메모 가운데 다른 확인 카드가 없는 것을 전부 「메모 확인」 카드로 — 사람이 [그대로 두기]/[기본 문구로]/[제외]를 정해야 파일을 만들 수 있다.
        //   기본 문구·기사님에게 하는 말뿐인 메모는 애초에 AI 에 안 올리므로 카드도 없다. AI 가 다시 읽어 성공하면 이 카드들은 사라지고 AI 결과(AI 처리 카드·확인 카드)로 바뀐다.
        st.missCard = new Map();
        if ((st.ai.failed || st.ai.partial) && !st.ai.running) {   /* #1186 일부만 읽은 경우도(byKey 에 없는 메모만 카드가 됨) */
            const byK = new Map(s.merged.map(e => [keyOf(e), e])), hasAiCard = k => cards.some(c => AI_KIND[c.type] && (c.keys || [c.id.slice(c.id.indexOf(':') + 1)]).includes(k));
            (st.ai.items || []).forEach(g => {
                const es = (g.keys || []).map(k => byK.get(k)).filter(e => e && !e.individual && (!(e.excluded && !e.userTouched) || e._missExcl) && memoOf(e) === g.memo && !st.ai.byKey.has(keyOf(e)) && !hasAiCard(keyOf(e)) && !st.missCard.has(keyOf(e)));
                if (!es.length) return; const id = 'aimiss:' + keyOf(es[0]); es.forEach(e => st.missCard.set(keyOf(e), id));
                cards.push({ id, keys: es.map(keyOf), fix: es.map(keyOf), fixF: ['name', 'phone', 'addr', 'opt'], type: 'ai-miss', tag: '메모 확인', title: groupTitle(es),
                    lines: [telLine(es[0]), ['손님 메모', g.memo], ['이유', st.ai.off ? 'AI 읽기가 꺼져 있어 사람이 확인해야 해요.' : 'AI가 이 메모를 읽지 못했어요.'], ['처리', '택배 기사님에게 전할 말이면 [그대로 두기], 우리(판매자)에게 한 부탁이면 [기본 문구로]를 눌러 주세요.'], ...groupLines(es)],
                    choices: [['keep', '그대로 두기'], ['def', '기본 문구로'], ['excl', '제외']] });
            });
        }
        s.merged.forEach(e => { const p = st.patch.get(keyOf(e)); if (p && p.tailBy === 'card' && p.tail != null) info.push({ t: p.tail ? `꼬리 지정(사람): ${orderLine(e)}에 「${p.tail}」` : `꼬리 뗌(사람): ${orderLine(e)}`, keys: [keyOf(e)] }); });   // #583-g2
        s.merged.forEach(e => { const p = st.patch.get(keyOf(e)); if (p && p.boxes && boxesOf(e)) info.push({ t: `박스별 꼬리(사람): ${orderLine(e)} → ${boxText(p.boxes)}`, keys: [keyOf(e)] }); });   // #601
        s.merged.forEach(e => { const p = st.patch.get(keyOf(e)); if (!p) return;   // #611
            if (p.boxes && boxesOf(e) && boxSkipN(p.boxes)) info.push({ t: `박스 ${boxSkipNos(p.boxes).join('·')} 다음 발송(사람): ${orderLine(e)} — ${qtyNow(e)}박스 중 ${qtyNow(e) - boxSkipN(p.boxes)}박스만 이번에 나가요`, keys: [keyOf(e)] });   // #618
            if (p.boxes && boxesOf(e) && boxHasX(p.boxes)) info.push({ t: `박스별 받는 분(사람): ${orderLine(e)} → ${boxExtraText(p.boxes)}`, keys: [keyOf(e)] });
            if (p.rcBy === 'card') info.push({ t: `받는 분 바꿈(사람): ${orderLine(e)} → ${[p.recv != null ? '받는 분 ' + p.recv : '', p.rtel != null || p.rtel2 != null ? '번호' : '', p.addr != null ? '주소' : ''].filter(Boolean).join('·')} 바꿈`, keys: [keyOf(e)] }); });
        // #583 ⑨: 참고 줄에서 연 「직접 고치기」 카드(카드가 없는 주문) — 확인할 것에 세지 않는다
        { const byK = new Map(s.merged.map(e => [keyOf(e), e])); [...st.fixOpen].forEach(k => { const e = byK.get(k); if (!e) { st.fixOpen.delete(k); return; } if (cards.some(c => c.fix && c.fix.includes(k))) return;
            // #583-h: 입력삭제 주문은 택배사 양식에서 빠지고 현금파일 주소 줄이 나간다 → 여기서는 옵션명 뒤 꼬리만(같은 구매자 번호의 현금파일 줄 옵션 끝에 붙는다)
            cards.push(e.individual ? { id: 'fix:' + k, type: 'fix', tag: '주문 열기', title: orderLineNow(e), keys: [k], fix: [k], fixF: ['opt'], tailOnly: true, lines: [telLine(e), ['손님 메모', memoOf(e) || '(없음)'], ['지금 옵션', optOf(e)], ['입력삭제', '이 주문은 현금파일의 주소 줄로 나가요. 주소·보내는 분·배송메세지는 현금파일에서 고치고, 여기서는 옵션명 뒤에 붙일 말만 넣어요(같은 구매자 번호의 현금파일 줄 옵션 끝에 붙어요).']], choices: [] }
                : { id: 'fix:' + k, type: 'fix', tag: '주문 열기', title: orderLineNow(e), keys: [k], fix: [k], fixF: ['name', 'phone', 'addr', 'memo', 'opt'], lines: [telLine(e), ['손님 메모', memoOf(e) || '(없음)'], ['지금 옵션', optOf(e)]], choices: [] }); }); }
        (st.gwaBad || []).forEach(b => {   // #883 과수 줄 못 읽음(숫자 범위 · 박스별 건수 없음) = 붙이지 않고 카드
            const msg = ['과수', b.why + ' — 과수를 붙이지 않았어요'], cd = cards.find(c => new RegExp('^l[a-z]+:' + b.srcLine + ':').test(c.id));
            if (cd) cd.lines = [msg].concat(cd.lines || []); else cards.push({ id: 'lgbad:' + b.srcLine + ':' + b.raw, type: 'line', tag: '메모 재확인', recheck: true, title: b.raw, lines: [msg], choices: [['ok', '확인함', 1]] });
        });
(st.sizeBad || []).forEach(b => {   // #601
            const msg = [b.kind === 'size' ? '사이즈' : '박스별 사이즈', BOX_BAD_TIP(b)], cd = cards.find(c => new RegExp('^l[a-z]+:' + b.srcLine + ':').test(c.id));
            if (cd) cd.lines = [msg].concat(cd.lines || []); else cards.push({ id: 'lpbad:' + b.srcLine + ':' + b.raw, type: 'line', tag: '메모 재확인', recheck: true, title: b.raw, lines: [msg], choices: [['ok', '확인함', 1]] });
        });
                shipMemoPlan(cards, info);   // #955
                boxPlan(cards, info);   // #1021
                st.cards = cards; st.info = info; st.infoBase = info;   // #869: 메모 줄 참고 줄은 그릴 때마다 infoBase 뒤에 붙인다(앞 자리 번호는 그대로)
        // 사라진 주문 카드의 옛 결정은 지운다(같은 카드가 나중에 다시 뜨면 새로 묻는다)
        const live = new Set(cards.map(cd => cd.id));
        [...st.dec.keys()].forEach(id => { if (/^(ord|split|samb|memo):/.test(id) && !live.has(id)) st.dec.delete(id); });
    }
    // 지금 떠 있는 카드의 결정만 인정한다(사라진 카드의 옛 결정이 주문을 빼지 않게 — 워커2 재현 C)
    const liveDec = id => (st.cards.some(cd => cd.id === id) ? st.dec.get(id) : undefined);
    // #970 메모함 「일반발송」 주문 → 입력삭제에서 뺌(#886 박스 카드 「일반발송」과 같은 표시 e.indivOff · 손님 메모 뒤 날짜 판정은 메모함 쪽만 판정 때 바로 반영) · 주문번호 + 구매자 번호가 같은 주문만 · 없어진 주문은 다른 주문으로 안 옮김 · 사람이 되돌리면(st.omNormOff) 입력삭제 그대로
    function omNormHits() {
        const out = []; if (OMF.removed || !OMF.normal.length) return out;
        const CH = { '네이버': 'naver', '쿠팡': 'coupang', '자사몰': 'cafe24' }, merged = S().merged;
        OMF.normal.forEach(m => { const ch = CH[m.plat] || null; (m.orders || []).forEach(id => { out.push({ m, id, es: merged.filter(e => (!ch || e.ch === ch) && idsOf(e).includes(String(id))) }); }); });   // 주문번호로만(쿠팡 안심번호도 같은 패턴)
        return out;
    }
    function omNormKeys() { const off = st.omNormOff || new Set(), keys = new Set(); omNormHits().forEach(h => { if (!off.has(String(h.id))) h.es.forEach(e => keys.add(keyOf(e))); }); return keys; }   // 되돌림 기억 = 주문번호(다시 불러와도 유지)
    function omNormInfo() {
        const out = [], off = st.omNormOff || new Set();
        omNormHits().forEach(h => { if (!h.es.length) { out.push({ t: `메모 줄 ✕ 주문 없음: ${h.m.line} (일반발송 주문 ${h.id}) → 취소·이미 발송인지 확인해 주세요` }); return; }
            h.es.forEach(e => { const k = keyOf(e), who = `${chLab(e)} · ${buyerName(e)} · ${e.conv['옵션정보']} · ${e.conv['수량']}박스`; out.push(off.has(String(h.id)) ? { t: `메모 줄 ⚠ 일반발송을 사람이 되돌림: ${h.m.line} → 「입력삭제로 처리」 · ${who}`, keys: [k], omNorm: { k: String(h.id), on: false } } : { t: `메모 줄로 일반발송: ${h.m.line} → 「주문 ${String(h.id).slice(-6)} 스토어 주소로」 · ${who}`, keys: [k], omNorm: { k: String(h.id), on: true } }); }); });
        return out;
    }
    function applyOrderDecisions() {   // 카드 결정 → v2 상태(제외 체크). 판정(saveLines) 뒤마다 다시 건다
        const byKey = new Map(S().merged.map(e => [keyOf(e), e]));
        // #886(대표 10/27 김병우) 박스 수 카드 「이 주문은 일반 발송으로」 = 그 주문만 입력삭제에서 빼서 일반 주문처럼(택배사 양식에 주문 그대로) · [바꾸기]로 결정을 지우면 원래대로
        { const off = new Set(), omK = omNormKeys(); omK.forEach(k => off.add(k)); st.dec.forEach((v, id) => { if (/^cbox:/.test(id) && typeof v === 'string' && v.startsWith('norm:') && (st.cards || []).some(cd => cd.id === id)) v.slice(5).split(',').forEach(k => { if (k) off.add(k); }); });   // #900 1-B 여러 주문   // 지금 떠 있는 박스 수 카드의 결정만(박스 수가 바뀌어 카드가 달라지면 원래대로)
          byKey.forEach((e, k) => { if (off.has(k)) { e.indivOff = true; if (e.individual) { e._indivOff = true; e.individual = false; e.reqKind = null; e.req = null; e.flag = e.memoFlag; if (!e.userTouched && omK.has(k)) e.excluded = (e.memoFlag === 'excl'); } }   // 메모함 일반발송만 손님 메모 판정대로 · #886 카드 길은 종전 그대로(뺀 뒤 카드 id 가 바뀌면 결정이 떨어짐)
              else if (e.indivOff) { e.indivOff = false; if (e._indivOff) { e._indivOff = false; e.individual = true; e.reqKind = 'indiv'; e.flag = null; e.excluded = false; } } }); }   // e.indivOff = v2 applyLines 가 보는 표시(파일 만들 때 v2 가 다시 판정해도 유지)
        // #583-f 「메모 확인」 카드의 [제외] — 카드가 사라졌거나 결정이 바뀌면 원래대로(오늘 발송)
        byKey.forEach((e, k) => { const id = st.missCard && st.missCard.get(k), ex = !!id && st.dec.get(id) === 'excl'; if (ex) { e.excluded = true; e.userTouched = true; e._missExcl = true; } else if (e._missExcl) { e.excluded = false; e.userTouched = false; e._missExcl = false; } });
        st.cards.forEach(cd => {
            if (cd.type !== 'order' && cd.type !== 'split') return;
            const v = st.dec.get(cd.id); if (!v) return;
            keysOf(cd).forEach(k => {
                const e = byKey.get(k); if (!e) return;
                // 같은 주문에 「주문 확인」과 「나눠 보내기」 카드가 둘 다 있으면 하나라도 제외면 제외
                e.excluded = v === 'excl' || otherDec(cd, k) === 'excl'; e.userTouched = true;
            });
        });
        // #525: 대화 칸에서 사람이 말로 시킨 제외·다시 넣기(카드 결정보다 뒤에 건다 — 가장 나중에 한 말)
        if (st.patch && st.patch.size) byKey.forEach((e, k) => { const p = st.patch.get(k); if (p && typeof p.excl === 'boolean' && !e.individual) { e.excluded = p.excl; e.userTouched = true; } });
    }
    // 카드가 맡은 주문 키들(주문 확인 카드는 같은 구매자·같은 메모 묶음일 수 있다) · 같은 주문의 다른 종류 카드 결정
    const keysOf = cd => cd.keys || [cd.id.slice(cd.id.indexOf(':') + 1)];
    const otherDec = (cd, k) => { const id = cd.type === 'order' ? 'split:' + k : st.ordCard && st.ordCard.get(k); return id ? liveDec(id) : undefined; };
    // #526(대표 10/5 「적용하면 이건 안 떠야 해」): 대화 칸에서 말로 정한 것이 그 카드가 묻던 것을 이미 정했으면 카드는 끝난 것으로 본다(묶음 카드는 묶인 주문 전부가 정해졌을 때만).
    //   결과 파일은 원래부터 말로 바꾼 것이 카드 결정보다 우선이다 — 여기서는 화면 표시와 「확인할 것」 건수만 그에 맞춘다. [바꾸기] = 그 말을 되돌린다.
    function patchDec(cd) {
        if (!st.patch || !st.patch.size) return undefined;
        const ps = keysOf(cd).map(k => st.patch.get(k)); if (!ps.length || ps.some(p => !p)) return undefined;
        const all = fn => ps.every(fn), p0 = ps[0];
        if (cd.type === 'order') return all(p => typeof p.excl === 'boolean' && p.excl === p0.excl) ? { byChat: true, v: p0.excl ? 'excl' : 'send' } : undefined;
        if (cd.type === 'split') return all(p => typeof p.excl === 'boolean' && p.excl === p0.excl) ? { byChat: true, v: p0.excl ? 'excl' : 'all' } : undefined;
        if (cd.type === 'sender-order') return all(p => p.sender && p.sender.name) ? { byChat: true, v: { use: true, name: p0.sender.name, phone: p0.sender.phone || '', addr: p0.sender.addr || '', ...(p0.memo != null ? { memo: p0.memo } : {}), ...(p0.tail ? { tail: p0.tail } : {}) } } : undefined;
        if (cd.type === 'memo-edit') {
            if (all(p => p.memo != null)) return { byChat: true, v: { use: true, memo: p0.memo, ...(p0.tail ? { tail: p0.tail } : {}) } };
            if (cd.tail && all(p => p.tail != null) && cd.memo.rest === cd.memo.orig) return { byChat: true, v: { use: true, memo: cd.memo.orig, ...(p0.tail ? { tail: p0.tail } : {}) } };   // 품목 뒤에 붙일 말만 묻던 카드
        }
        return undefined;
    }
    const closed = cd => cd.type === 'fix' || st.dec.has(cd.id) || !!patchDec(cd);
    const pending = () => st.cards.filter(cd => !closed(cd));
    // 검증·스타일용 카드 종류(data-fo-card) — 카드 id 머리말로 정한다
    const KIND = { aimiss: 'ai-miss', lup: 'size-up', lfix: 'line-fix', fix: 'fix', ord: 'order', split: 'split', samb: 'sender-memo', memo: 'memo-edit', 'samb-line': 'sender-line', lbad: 'line', lcnt: 'line', lbox: 'line', lsz: 'line', lszm: 'line', lgwa: 'line', lgwad: 'line', lgwab: 'line', lszgwa: 'line', lgbad: 'line', lpbad: 'line', lsplit: 'line', lnoship: 'line', lnodate: 'line', lrecv: 'line-recv', snohit: 'line', cashfmt: 'cash-format', cmiss: 'cash-missing', cdup: 'cash-dup', citem: 'cash-boxdiff', cnot: 'cash-notindiv', cbox: 'cash-boxdiff', pick: 'partner' };
    const kindOf = cd => KIND[cd.id.split(':')[0]] || cd.type;
    // #525: AI가 손님 메모에서 읽은 「품목 뒤에 붙일 말」 입력칸 — 사람이 [이대로 넣기]를 눌러야 옵션 칸 끝에 붙는다(비우면 안 붙임)
    const tailBoxHtml = (cd, d) => (cd.tail ? `<label class="wide">품목 뒤에 붙일 말(옵션 칸 끝에 붙어요 · 비우면 안 붙임)<input type="text" data-f="tail" value="${esc(d && d.tail != null ? d.tail : cd.tail)}" maxlength="80"></label>` : '');
    // #583 ①: AI가 닫은 카드에 적는 「무엇을 어떻게 바꿨는지」 한 줄
    function aiDid(cd, v) {
        const why = st.ai.tag.get(cd.id) || '', q = t => `「${t || '기본 문구'}」`; let t = '처리했어요';
        if (cd.type === 'order') t = v === 'send' ? '오늘 발송으로 정했어요' : '오늘은 보내지 않게 뺐어요';
        else if (cd.type === 'split') t = '주문 주소로 전부 발송으로 정했어요';
        else if (cd.type === 'sender-order') t = v && v.use ? `보내는 분을 「${/드림$/.test(v.name) ? v.name : v.name + ' 드림'}」으로 바꿨어요${typeof v.memo === 'string' && v.memo !== (cd.sender.orig || '') ? ` · 배송메세지 ${q(cd.sender.orig)} → ${q(v.memo)}` : ''}` : '보내는이는 바꾸지 않았어요';
        else if (cd.type === 'memo-edit') t = v && v.use ? `배송메세지 ${q(cd.memo.orig)} → ${q(v.memo)}` : '배송메세지는 그대로 뒀어요';
        return t + (why ? ' — ' + why : '');
    }
    // #583 ⑦(대표 10/8 「확인 카드에서 전부 고치기」): 카드 안 접이식 「이 주문 직접 고치기」 — 보내는 분 이름·번호·주소 · 배송메세지 · 옵션명.
    //   [적용] = 대화 칸에서 말로 바꾼 것과 같은 길(st.patch → 결과 파일의 연보라 칸 · 「말로 바꾼 것」 목록 · [되돌리기]). 그 카드에 이미 있는 입력칸(배송메세지·보내는이)은 겹쳐 두지 않는다(cd.fixF).
    st.fixDraft = new Map(); st.fixOpen = new Set(); st.fixFold = new Set();
    const FIX_LABEL = { name: '보내는 분 이름(바꿀 때만 · 「드림」 자동)', phone: '보내는 분 번호(바꿀 때만)', addr: '보내는이 주소(바꿀 때만)', memo: '배송메세지(비우면 기본 문구)', opt: '옵션명(품목별 금액에 있는 이름만)' };
    // #669(대표 10/12 「묶음 카드에 묶인 주문도 기본 카드처럼 주문마다 전부 따로」): 묶음 카드(같은 구매자·같은 메모 N건) 안에 주문마다 「직접 고치기」 한 벌.
    //   한 벌 = 주문 한 건짜리 가짜 카드({ id: 묶음 카드 id + '~sub~' + 주문 key · fix: [key] }) — st.cards 에는 넣지 않고 cardOf(id) 가 그때그때 만든다.
    //   그래서 한 건짜리 카드의 길(옵션명·꼬리·박스별·받는 분·주소·번호·배송메세지 · [적용] = 그 주문 key 의 st.patch · [되돌리기])을 그대로 탄다. 묶음 머리의 칸은 종전대로 「묶인 n건 모두」.
    const SUB_SEP = '~sub~';
    const subCard = (cd, k) => ({ id: cd.id + SUB_SEP + k, type: 'fixsub', parent: cd.id, keys: [k], fix: [k], fixF: ['opt', 'memo'] });
    function cardOf(id) {
        const c = st.cards.find(x => x.id === id); if (c) return c;
        const i = String(id || '').indexOf(SUB_SEP); if (i < 0) return undefined;
        const p = st.cards.find(x => x.id === id.slice(0, i)), k = id.slice(i + SUB_SEP.length);
        if (!p || !(p.fix || []).includes(k) || p.fix.length < 2) return undefined;
        const e = S().merged.find(x => keyOf(x) === k); if (!e) return undefined;
        return Object.assign(subCard(p, k), e.individual || p.tailOnly ? { tailOnly: true, fixF: ['opt'] } : {});
    }
    // #866(대표 10/26 「메모 줄로 바뀐 보내는이를 카드에서 모름」): 결과 파일 보내는사람 칸에 지금 들어갈 값과 출처 — make() 의 차례 그대로
    //   (직접 고침 st.patch → 메모 줄·보내는이 카드 senderMap → 손님 메모 v2 자동(senderOut) → 바꾸지 않음) · 표시만(결과 파일 무관)
    function senderNow(e, sm) {
        if (e.individual) return { t: '현금파일 줄 그대로', src: '입력삭제' };
        const k = keyOf(e), p = st.patch.get(k), nm = (n, ph) => (/드림$/.test(n) ? n : n + ' 드림') + (ph ? ' · ' + ph : '');
        if (p && p.sender && p.sender.name) return { t: nm(p.sender.name, p.sender.phone), src: '직접 고침' };
        const b = sm.byKey.get(k);
        if (b && b.name) return { t: nm(b.name, b.phone), src: sm.line.has(k) ? '메모 줄' : '보내는이 카드' };
        if (e.sender && !e.sender.ambiguous && e.sender.name) return { t: e.sender.name + ' 드림' + (e.sender.phone ? ' · ' + e.sender.phone : ''), src: '손님 메모' };
        return { t: '', src: '주문자 그대로' };
    }
    function sendNowHtml(cd) {
        if (!cd || !cd.fix || !cd.fixF) return '';
        const byK = new Map(S().merged.map(e => [keyOf(e), e])), es = cd.fix.map(k => byK.get(k)).filter(Boolean); if (!es.length) return '';
        const sm = senderMap(), ws = es.map(e => senderNow(e, sm)), one = w => (w.t ? `<b class="fo-em">${esc(w.t)}</b> · ${esc(w.src)}` : esc(w.src));
        const same = ws.every(w => w.t === ws[0].t && w.src === ws[0].src);
        const body = same ? one(ws[0]) + (es.length > 1 ? ` (묶인 ${es.length}건 모두)` : '') : '주문마다 달라요 — ' + ws.map((w, i) => `${esc(es[i].conv['수취인명'] || '')} ${one(w)}`).join(' / ');
        return `<div class="fo-line" data-send-now="1"><span>지금 보내는 분</span><p>${body}</p></div>`;
    }
    function fixCur(cd) {
        const byKey = new Map(S().merged.map(e => [keyOf(e), e])), es = (cd.fix || []).map(k => byKey.get(k)).filter(Boolean); if (!es.length) return null;
        const e = es[0], p = st.patch.get(keyOf(e)) || {}, sd = p.sender || {};
        return { es, sameOpt: es.every(x => baseName(x) === baseName(e)), byCard: es.some(x => (st.patch.get(keyOf(x)) || {}).by === 'card'),
            cur: { name: sd.name || '', phone: sd.phone || '', addr: sd.addr || '', memo: memoOut(e), opt: baseName(e), tail: (() => { const full = optOf(e), b0 = baseName(e); return full.length > b0.length && full.startsWith(b0) ? full.slice(b0.length).trim() : ''; })() } };
    }
    // #583-b(대표 10/8 「옵션명을 누르면 단가표 이름 목록이 펼쳐지게」): 옵션명 칸 = 고르는 목록(그 주문의 거래처 품목이 먼저 · 다른 거래처는 아래 묶음) · 품목이 많으면 위에 글자 거르기 칸
    function optGroups(cur) {
        const bp = st.byPartner || {}, c = core(), mine = c.partnerOf(cur, bp), ps = Object.keys(bp).sort((a, b) => (a === mine ? -1 : b === mine ? 1 : 0));
        return ps.map(p => ({ p: c.shortPartner(p) + (p === mine ? ' (이 주문의 거래처)' : ''), names: [...new Set(bp[p] || [])] })).filter(g => g.names.length);
    }
    // #583-g1(대표 10/8 「브라우저 기본 목록 말고 우리 디자인으로」): 옵션명 = 입력칸처럼 생긴 버튼 → 누르면 펼쳐지는 목록 창(거래처 묶음 머리 · 지금 값 체크 · 위에 글자 거르기 · ↑↓/Enter/Esc · 바깥 누름 닫기 · 폰은 아래에서 올라오는 시트).
    //   창은 카드 밖(#fo-panel 바로 아래)에 하나만 둔다 — 카드가 다시 그려져도(AI 결과 도착 등) 열린 채로 남고, 고를 때 그 카드의 숨은 칸([data-x="opt"])을 다시 찾아 값을 넣는다. 값은 종전처럼 단가표 이름만.
    const OP = { open: false, id: '', cur: '', sel: '', act: -1, n: 0 };
    const optBtn = () => [...document.querySelectorAll('#fo-cards [data-optbtn], #fo-cards [data-boptbtn]')].find(b => (b.dataset.optbtn || b.dataset.boptbtn) === OP.id) || null;   // #611: 박스 줄의 옵션명 버튼(data-boptbtn)도
    const optMobile = () => window.matchMedia('(max-width: 640px)').matches;
    function optEl() {
        let p = $('fo-optpanel'); if (p) return p;
        const host = $('fo-panel'), bk = document.createElement('div'); bk.className = 'fo-optback'; bk.id = 'fo-optback'; bk.hidden = true; host.appendChild(bk);
        p = document.createElement('div'); p.className = 'fo-optpanel'; p.id = 'fo-optpanel'; p.hidden = true; p.tabIndex = -1; p.setAttribute('role', 'dialog'); p.setAttribute('aria-label', '옵션명 고르기');
        p.innerHTML = '<div class="fo-optpanel-head"><b>옵션명 고르기</b><span class="fo-optpanel-n" data-optn aria-live="polite"></span><button type="button" class="fo-optpanel-x" data-optclose>닫기</button></div>'
            + '<div class="fo-optpanel-q"><input type="text" inputmode="search" id="fo-optq" placeholder="검색 (예: 2.5 · 로얄과 4kg)" aria-label="옵션명 검색" autocomplete="off" role="combobox" aria-expanded="true" aria-controls="fo-optrows"></div>'
            + '<div class="fo-optrows" id="fo-optrows" role="listbox" aria-label="품목별 금액에 있는 이름"></div>';
        host.appendChild(p);
        p.addEventListener('click', e => { if (e.target.closest('[data-optclose]')) return optClose(true); const r = e.target.closest('.fo-optrow'); if (r) optPick(r.dataset.v); });
        p.addEventListener('keydown', e => {
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (OP.n) optAct(OP.act < 0 ? (e.key === 'ArrowDown' ? 0 : OP.n - 1) : Math.max(0, Math.min(OP.n - 1, OP.act + (e.key === 'ArrowDown' ? 1 : -1)))); }
            else if (e.key === 'Home' && OP.n && e.target.id !== 'fo-optq') { e.preventDefault(); optAct(0); }
            else if (e.key === 'End' && OP.n && e.target.id !== 'fo-optq') { e.preventDefault(); optAct(OP.n - 1); }
            else if (e.key === 'Enter') { e.preventDefault(); const r = $('fo-optrows').querySelector('.fo-optrow.act'); if (r) optPick(r.dataset.v); }
            else if (e.key === 'Tab') { e.preventDefault(); optClose(true); }
        });
        $('fo-optq').addEventListener('input', () => optDraw());
        bk.addEventListener('click', () => optClose(false));
        return p;
    }
    function optDraw() {
        // 연관검색처럼(대표 10/8): 「2.5」만 쳐도 「2.5kg」가 든 품목 전부 · 띄어쓰기·괄호·「kg」 유무 무시 · 띄어 쓴 낱말은 모두 포함 · 맞는 글자 옅은 강조
        const sq = t => String(t || '').toLowerCase().replace(/kg/g, '').replace(/[\s()\[\]{}·:,\/\-_~*]/g, '');
        const raw = String($('fo-optq').value || '').toLowerCase().split(/\s+/).filter(Boolean), ws = raw.map(sq).filter(Boolean), hit = n => { const x = sq(n); return ws.every(w => x.includes(w)); }, gs = optGroups(OP.cur);
        const mark = n => {   // 원문에서 글자 그대로 찾아지는 낱말만 강조(「kg」를 뗀 꼴도)
            const low = n.toLowerCase(), rg = []; [...new Set(raw.concat(raw.map(w => w.replace(/kg/g, ''))))].filter(Boolean).forEach(w => { for (let k = low.indexOf(w); k >= 0; k = low.indexOf(w, k + w.length)) rg.push([k, k + w.length]); });
            if (!rg.length) return esc(n); rg.sort((a, b) => a[0] - b[0]); let out = '', at = 0;
            rg.forEach(([a, b]) => { if (b <= at) return; a = Math.max(a, at); out += esc(n.slice(at, a)) + '<mark class="fo-optmk">' + esc(n.slice(a, b)) + '</mark>'; at = b; });
            return out + esc(n.slice(at));
        };
        let i = 0, h = ''; const row = (n, extra) => `<button type="button" role="option" class="fo-optrow${n === OP.sel ? ' on' : ''}" id="fo-optrow-${i}" data-i="${i++}" data-v="${esc(n)}" aria-selected="${n === OP.sel}"><span class="fo-optrow-t">${mark(n)}${extra || ''}</span>${n === OP.sel ? '<span class="fo-optck" aria-hidden="true"></span>' : ''}</button>`;
        const lost = [...new Set([OP.cur, OP.sel])].filter(n => n && !gs.some(g => g.names.includes(n)) && hit(n));   // 단가표에 없는 지금 이름(거래처 미정)도 보이게
        if (lost.length) h += '<div class="fo-optgrp" role="presentation">지금 이름(단가표에 없음)</div>' + lost.map(n => row(n)).join('');
        gs.forEach(g => { const ns = g.names.filter(hit); if (ns.length) h += `<div class="fo-optgrp" role="presentation">${esc(g.p)}</div>` + ns.map(n => row(n)).join(''); });
        $('fo-optrows').innerHTML = h || '<p class="fo-optnone">없음 — 품목별 금액에 등록해 주세요.</p>';
        OP.n = i; const cnt = $('fo-optpanel').querySelector('[data-optn]'); cnt.textContent = ws.length ? `${i}개` : `전체 ${i}개`;
        const on = $('fo-optrows').querySelector('.fo-optrow.on'); optAct(on ? Number(on.dataset.i) : (ws.length && i ? 0 : -1));
    }
    function optAct(i) {
        OP.act = i; const rows = $('fo-optrows'); rows.querySelectorAll('.fo-optrow.act').forEach(r => r.classList.remove('act'));
        const r = i >= 0 ? rows.querySelector(`.fo-optrow[data-i="${i}"]`) : null;
        if (r) { r.classList.add('act'); $('fo-optq').setAttribute('aria-activedescendant', r.id); if (typeof r.scrollIntoView === 'function') r.scrollIntoView({ block: 'nearest' }); } else $('fo-optq').removeAttribute('aria-activedescendant');
    }
    // #602(대표 10/9 「휠을 내려도 모니터 그 자리」): follow = 화면이 움직일 때 — 연 방향·크기는 그대로 두고 버튼에 붙여 따라간다(버튼이 화면 밖으로 나가면 창도 같이 나간다)
    function optPlace(follow) {
        const p = $('fo-optpanel'), b = optBtn(); if (!p || !b) return;
        if (optMobile()) { ['left', 'top', 'width', 'maxHeight', 'bottom', 'visibility'].forEach(k => { p.style[k] = ''; }); return; }   // 폰 = 시트(자리·크기는 CSS)
        const r = b.getBoundingClientRect(), vh = window.innerHeight, vw = window.innerWidth, w = Math.max(300, Math.min(560, r.width)), below = vh - r.bottom - 12, above = r.top - 12, up = below < 280 && above > below;
        { const sc = foScroller(), sr = sc ? sc.getBoundingClientRect() : { top: 0, bottom: vh }; p.style.visibility = r.bottom < sr.top || r.top > sr.bottom ? 'hidden' : ''; }   // 버튼이 스크롤 칸 밖으로 나가 있는 동안은 창도 안 보인다(열린 채 · 돌아오면 제자리)
        if (follow && p.style.width) { if (p.dataset.up === '1') p.style.bottom = (vh - r.top + 6) + 'px'; else p.style.top = (r.bottom + 6) + 'px'; return; }
        p.style.width = w + 'px'; p.style.left = Math.max(8, Math.min(vw - w - 8, r.left)) + 'px'; p.style.maxHeight = Math.max(200, Math.min(440, up ? above : below)) + 'px';
        if (up) { p.style.top = ''; p.style.bottom = (vh - r.top + 6) + 'px'; } else { p.style.bottom = ''; p.style.top = (r.bottom + 6) + 'px'; }
        p.dataset.up = up ? '1' : '';
    }
    function optOpen(btn) {
        if (st.busy || btn.disabled) return; const box = btn.closest('.fo-optpick, .fo-boxopt'), hid = box && box.querySelector('[data-x="opt"], [data-bopt]'); if (!hid) return;
        const p = optEl(); OP.open = true; OP.id = btn.dataset.optbtn || btn.dataset.boptbtn; OP.cur = btn.dataset.cur || ''; OP.sel = hid.value; $('fo-optq').value = '';
        p.hidden = false; $('fo-optback').hidden = false; btn.setAttribute('aria-expanded', 'true'); optPlace(); optDraw();
        if (optMobile()) p.focus({ preventScroll: true }); else $('fo-optq').focus({ preventScroll: true });   // 폰은 자판이 시트를 가리지 않게 거르기 칸에 바로 커서를 두지 않는다
    }
    function optClose(focusBack) {
        if (!OP.open) return; OP.open = false; const p = $('fo-optpanel'), b = optBtn();
        if (p) p.hidden = true; if ($('fo-optback')) $('fo-optback').hidden = true;
        if (b) { b.setAttribute('aria-expanded', 'false'); if (focusBack) b.focus({ preventScroll: true }); }
    }
    function optPick(v) {
        const b = optBtn(); if (!b) return optClose(false);
        const box = b.closest('.fo-optpick, .fo-boxopt'), hid = box.querySelector('[data-x="opt"], [data-bopt]'); hid.value = v; box.querySelector('.fo-optbtn-t').textContent = v; b.setAttribute('aria-label', '옵션명 고르기 — 지금: ' + v);
        box.classList.toggle('changed', v !== (b.dataset.cur || ''));
        if (hid.hasAttribute('data-bopt')) { const fx = b.closest('.fo-fix'); boxRead(fx); boxDraw(fx); }   // #611 박스 줄의 옵션명 — 그 박스의 꼬리 칩 종류(사이즈/과수)가 바뀔 수 있어 다시 그린다
        else tailSync(b.closest('.fo-fix'));
        optClose(true);
    }
    document.addEventListener('pointerdown', e => { if (OP.open && !(e.target.closest && (e.target.closest('#fo-optpanel') || e.target.closest('[data-optbtn], [data-boptbtn]')))) optClose(false); }, true);
    document.addEventListener('keydown', e => { if (OP.open && e.key === 'Escape') { e.stopImmediatePropagation(); e.preventDefault(); optClose(true); } }, true);   // 창만 닫는다(최종발주 화면의 Esc 닫기보다 먼저)
    window.addEventListener('resize', () => { if (OP.open) optPlace(); });
    document.addEventListener('scroll', e => { if (OP.open && !optMobile() && !(e.target && e.target.closest && e.target.closest('#fo-optpanel'))) optPlace(true); }, { passive: true, capture: true });   // #602: 최종발주 창·바깥 화면 어느 쪽이 움직여도(목록 안 스크롤은 빼고)
    // #583-h(대표 「고」 10/8): 「주문 찾아 고치기」 — 카드도 참고 줄도 없는 평범한 주문에 「직접 고치기」를 여는 길. 이름·받는 분·번호 끝자리·옵션 낱말·주문번호로 찾는다(목록 창과 같은 정규화 · 치는 즉시 · 최대 8건).
    //   줄을 누르면 그 주문의 카드로 가거나(있으면) 「직접 고치기」 카드를 새로 띄운다(확인할 것에 안 셈 · [닫기]). 입력삭제 주문도 찾힌다(꼬리만 — 현금파일 줄에 붙는다).
    const FD = { open: false, act: -1, keys: [] }, FIND_MAX = 8;
    const findSq = t => String(t || '').toLowerCase().replace(/kg/g, '').replace(/[\s()\[\]{}·:,\/\-_~*]/g, '');
    function findOrders(q) {
        const ws = String(q || '').toLowerCase().split(/\s+/).filter(Boolean).map(w => ({ t: findSq(w), d: /^[\d\-]+$/.test(w) ? w.replace(/\D/g, '') : '' })).filter(w => w.t || w.d);
        if (!ws.length) return [];
        return S().merged.filter(e => {
            const hay = findSq([buyerName(e), e.conv['수취인명'], optOf(e), chLab(e)].join(' ')), nums = [buyerTel(e), digitsOf(e.conv['수취인연락처1']), digitsOf(e.conv['수취인연락처2'])].filter(Boolean), ids = idsOf(e).map(digitsOf).filter(Boolean);
            return ws.every(w => (w.d && w.d.length >= 3 ? nums.some(n => n.endsWith(w.d) || (w.d.length >= 7 && n.includes(w.d))) || ids.some(n => n === w.d || (w.d.length >= 6 && n.endsWith(w.d))) : false) || (!!w.t && hay.includes(w.t)));
        });
    }
    function findState(e) {
        const k = keyOf(e); if (e.individual) return ['입력삭제', 'indiv'];
        const cd = st.cards.find(c => c.type !== 'fix' && ((c.keys || [c.id.slice(c.id.indexOf(':') + 1)]).includes(k)));
        if (cd && !closed(cd)) return ['확인할 카드 있음', 'warn']; if (cd && isAiDone(cd)) return [e.excluded ? 'AI 처리 · 오늘 안 나감' : 'AI 처리', 'memo'];
        if (e.excluded) return ['오늘 안 나감', 'warn']; return [cd ? '오늘 발송 · 카드 있음' : '오늘 발송', 'size'];
    }
    function findDraw() {
        const inp = $('fo-find-q'), box = $('fo-find-list'), q = String(inp.value || '').trim();
        if (!q || !st.judged) { FD.open = false; FD.keys = []; box.hidden = true; box.innerHTML = ''; inp.setAttribute('aria-expanded', 'false'); inp.removeAttribute('aria-activedescendant'); return; }
        const all = findOrders(q), show = all.slice(0, FIND_MAX); FD.keys = show.map(keyOf); FD.open = true; box.hidden = false; inp.setAttribute('aria-expanded', 'true');
        const tel4 = e => { const d = buyerTel(e); return !d ? '' : d.length === 11 ? `${d.slice(0, 3)}-${d.slice(3, 7)}-${d.slice(7)}` : d.length === 10 ? (d.startsWith('02') ? `02-${d.slice(2, 6)}-${d.slice(6)}` : `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}`) : d; };   /* #1141 전체 번호(대표 11/14 「다 보이도록」 · 종전 「번호 끝 1234」) */
        box.innerHTML = show.length ? show.map((e, i) => { const stt = findState(e); return `<button type="button" role="option" class="fo-find-row" id="fo-find-row-${i}" data-find="${i}" aria-selected="false"><span class="fo-find-t"><b>${esc(whoOf(e))}</b><span>${esc(CH_LABEL[e.ch] || '')} · ${esc(optOf(e))} · ${esc(String(qtyNow(e)))}박스${tel4(e) ? ' · ' + esc(tel4(e)) : ''}</span></span><span class="fo-ibadge" data-k="${stt[1]}">${esc(stt[0])}</span></button>`; }).join('') + (all.length > show.length ? `<p class="fo-find-more">외 ${all.length - show.length}건 — 글자를 더 적어 좁혀 주세요.</p>` : '') : '<p class="fo-find-more" data-find-none="1">맞는 주문이 없어요 — 이름·번호 끝자리·옵션 낱말을 다시 확인해 주세요.</p>';
        findAct(show.length ? 0 : -1);
    }
    function findAct(i) {
        FD.act = i; const box = $('fo-find-list'); box.querySelectorAll('.fo-find-row').forEach(x => { const on = Number(x.dataset.find) === i; x.classList.toggle('act', on); x.setAttribute('aria-selected', on ? 'true' : 'false'); if (on && typeof x.scrollIntoView === 'function') x.scrollIntoView({ block: 'nearest' }); });
        if (i >= 0) $('fo-find-q').setAttribute('aria-activedescendant', 'fo-find-row-' + i); else $('fo-find-q').removeAttribute('aria-activedescendant');
    }
    function findClose(clear) { FD.open = false; FD.keys = []; const box = $('fo-find-list'), inp = $('fo-find-q'); if (!box) return; box.hidden = true; box.innerHTML = ''; inp.setAttribute('aria-expanded', 'false'); inp.removeAttribute('aria-activedescendant'); if (clear) inp.value = ''; }
    function findPick(i) { const k = FD.keys[i]; if (!k || st.busy || !st.judged) return; findClose(true); fixGo([k]); }
    document.addEventListener('pointerdown', e => { if (FD.open && !(e.target.closest && e.target.closest('#fo-find'))) findClose(false); }, true);
    document.addEventListener('keydown', e => { if (FD.open && e.key === 'Escape') { e.stopImmediatePropagation(); e.preventDefault(); findClose(false); } }, true);   // 목록만 닫는다(최종발주 화면의 Esc 닫기보다 먼저)
    // #583-g2(대표 10/8 「옵션명을 고른 뒤 그 뒤에 붙일 꼬리를 쓰는 칸」): 택배사 양식 옵션 칸에 「옵션명 + 꼬리」로 그대로 나간다. 꼴은 기존 꼬리와 같게 — 「2S사이즈로!」 「15과로!」(숫자·사이즈만 적으면 꼴을 맞춰 준다).
    //   사이즈 꼬리는 귤 로얄과만(#554) — 다른 품목에 쓰면 막지 않고 칸 아래에 안내만(직원이 알고 쓰는 것).
    document.addEventListener('toggle', e => { const d = e.target; if (d && d.matches && d.matches('#fo-cards details.fo-fix') && d.open) fixFold().delete(d.dataset.fix); }, true);   // #615: 사람이 다시 펼치면 접힘 기억을 지운다
    const TAIL_NOTROYAL = /^2?L\s*(?:사이즈)?\s*(?:로)?\s*!?$/i;   // #615: L·2L 은 로얄과 사이즈가 아니다 — 꼴을 맞춰 주지 않고(글 그대로) 빨강 안내만
    const TAIL_SIZE_IN = /^(2S|S|M)\s*(?:사이즈)?\s*(?:로)?\s*!?$/i, TAIL_GWA_IN = /^(\d{1,2})\s*과?\s*(?:로)?\s*!?$/, TAIL_GWR_IN = /^(\d{1,2})\s*[~∼～〜-]\s*(\d{1,2})\s*과?\s*(?:로)?\s*!{0,2}$/;   /* #1336 과수 범위 */
    const MANGAM = /황금향|한라봉|레드향|천혜향|카라향|만감/;
    function tailNorm(raw) {
        const t = String(raw == null ? '' : raw).replace(/\s+/g, ' ').trim(); if (!t) return '';
        let m = t.match(TAIL_SIZE_IN); if (m) return m[1].toUpperCase() + '사이즈로!';
        m = t.match(TAIL_GWA_IN); if (m) return Number(m[1]) + '과로!'; m = t.match(TAIL_GWR_IN); if (m && Number(m[1]) >= 1 && Number(m[1]) < Number(m[2]) && Number(m[2]) <= 40 && Number(m[2]) - Number(m[1]) <= 10) return Number(m[1]) + '~' + Number(m[2]) + '과로!';
        return normTail(t.slice(0, 40));
    }
    const tailIsSize = t => /^(?:2S|2L|S|M|L)사이즈로!$/.test(t);
    const TAIL_WARN_NS = '사이즈 지정은 귤 로얄과만 해요 · 황금향 같은 만감류는 과수(「15과로!」)로 적어 주세요.';
    const tailWarnMsg = (tv, opt) => { const t = String(tv == null ? '' : tv).trim(), notRoyal = TAIL_NOTROYAL.test(t);
        return sizeItem(opt) ? (notRoyal ? '로얄과 사이즈는 2S · S · M 이에요 — L 은 로얄과가 아니에요. 사이즈 칩에서 골라 주세요.' : '') : (tailIsSize(tailNorm(t)) || notRoyal ? TAIL_WARN_NS : ''); };
    function tailChips(opt, tv) {
        const on = tailNorm(tv), chip = (v, lab) => `<button type="button" class="fo-chip${on === v ? ' on' : ''}" data-tailset="${esc(v)}" aria-pressed="${on === v}">${esc(lab)}</button>`;
        let h = '';
        if (sizeItem(opt)) h = ['2S', 'S', 'M'].map(z => chip(z + '사이즈로!', z)).join('');
        else if (MANGAM.test(opt)) h = (st.tailRecent || []).map(v => chip(v, v.replace(/로!$/, ''))).join('') + '<span class="fo-chiphint">과수는 숫자만 적으면 돼요(15 → 「15과로!」)</span>';
        return h + '<button type="button" class="fo-chip clear" data-tailset=""' + (on ? '' : ' hidden') + '>꼬리 없음</button>';
    }
    // #611(대표 10/10 「수량 2 이상이면 토글 없이 박스마다 줄 · 택배사 양식 한 줄의 칸 전부」): 한 박스 = { t 꼬리 · o 옵션명 · n 받는 분 · p 번호1 · p2 번호2 · a 주소 · m 배송메세지 }
    //   o~m 은 주문 값과 다를 때만 채운다(빈 글 = 주문 그대로). 값은 숨은 칸(data-x="boxes" · 박스 수만큼의 배열 JSON)에 둔다 — 다시 그려도 적던 것이 남는다. 옛 꼴(꼬리 글자 배열)도 읽는다.
    const BOX_F = ['t', 'o', 'n', 'p', 'p2', 'a', 'm', 's', 'sn', 'sp'];   // s = 이번에 안 보냄(#618 · '1' 또는 빈 글) · #1021 sn·sp = 박스별 보내는 분 이름·번호(양식 보내는사람·연락처 칸 · 빈 글 = 주문 단위 보내는이 그대로)
    const BOX_RC = [['n', '받는 분', 20, ''], ['p', '받는 분 번호', 14, ''], ['p2', '받는 분 번호 2', 14, ''], ['a', '받는 분 주소', 200, 'wide'], ['m', '배송메세지', 300, 'wide']];
    const boxArr = (bv, q) => { try { const j = bv ? JSON.parse(bv) : null; return Array.isArray(j) && j.length === q ? j.map(x => { const o = {}; BOX_F.forEach(f => { o[f] = x && typeof x === 'object' ? String(x[f] || '') : (f === 't' ? String(x || '') : ''); }); return o; }) : null; } catch (e) { return null; } };
    const boxCtx = wrap => { let rc = null; try { rc = wrap.dataset.rc ? JSON.parse(wrap.dataset.rc) : null; } catch (e) { rc = null; } return { id: wrap.dataset.id || '', rc, sd: wrap.dataset.sd || '' }; };   // #1021 sd = 지금 보내는 분 이름(박스별 칸 자리 글)
    const rcFields = (rc, val, attr) => BOX_RC.map(([f, lab, max, cls]) => `<label${cls ? ' class="wide"' : ''}>${lab}<input type="text" ${attr(f)} value="${esc(val(f))}" maxlength="${max}"${f === 'p' || f === 'p2' ? ' inputmode="tel"' : ''} autocomplete="off"></label>`).join('');
    function boxesHtml(opt, bv, q, ctx) {
        const arr = boxArr(bv, q); if (!arr) return '';
        const rc = ctx && ctx.rc, id = (ctx && ctx.id) || '';
        return `<p class="fo-boxhead">박스 ${q}개 — 박스마다 따로 정할 수 있어요${rc ? '(안 바꾼 칸은 주문 그대로 나가요)' : ''}</p>` + arr.map((b, i) => {
            const eo = b.o || opt, size = sizeItem(eo), cands = size ? ['2S', 'S', 'M'].map(z => [z + '사이즈로!', z]) : MANGAM.test(eo) ? (st.tailRecent || []).map(v => [v, v.replace(/로!$/, '')]) : [], tn = tailNorm(b.t);
            const chips = cands.map(([v, lab]) => `<button type="button" class="fo-chip${tn === v ? ' on' : ''}" data-boxset="${esc(v)}" aria-pressed="${tn === v}">${esc(lab)}</button>`).join('')
                + (size ? '' : `<input type="text" class="fo-boxin" data-boxin value="${esc(b.t)}" maxlength="40" placeholder="예: 15" aria-label="박스 ${i + 1} 꼬리" autocomplete="off">`)
                + `<button type="button" class="fo-chip clear${tn ? '' : ' on'}" data-boxset="" aria-pressed="${!tn}">꼬리 없음</button>`
                + `<label class="fo-boxskip"><input type="checkbox" data-bskip${b.s ? ' checked' : ''} aria-label="박스 ${i + 1} 이번에 안 보냄"><span>이번에 안 보냄</span></label>`;   // #618(대표 10/10 「2건 주문인데 1건만 보내 달라」)
            const more = rc ? `<div class="fo-boxopt${b.o ? ' changed' : ''}"><span class="fo-optlab">옵션명</span><input type="hidden" data-bopt value="${esc(eo)}"><button type="button" class="fo-boptbtn" data-boptbtn="${esc(id)}#b${i}" data-cur="${esc(opt)}" aria-haspopup="listbox" aria-expanded="false" aria-label="박스 ${i + 1} 옵션명 고르기 — 지금: ${esc(eo)}"><span class="fo-optbtn-t">${esc(eo)}</span><span class="fo-optbtn-ar" aria-hidden="true"></span></button></div>`
                + `<div class="fo-boxrc">${rcFields(rc, f => b[f] || rc[f] || '', f => `data-brc="${f}" aria-label="박스 ${i + 1} ${BOX_RC.find(x => x[0] === f)[1]}"`)}</div>`
                + `<div class="fo-boxrc fo-boxsd"><label>보내는 분<input type="text" data-bsn value="${esc(b.sn || '')}" maxlength="20" placeholder="${esc((ctx && ctx.sd) || '주문 그대로')}" aria-label="박스 ${i + 1} 보내는 분" autocomplete="off"></label><label>보내는 분 번호<input type="text" data-bsp value="${esc(b.sp || '')}" maxlength="14" inputmode="tel" placeholder="비우면 주문 그대로" aria-label="박스 ${i + 1} 보내는 분 번호" autocomplete="off"></label></div>` : '';   // #1021 박스별 보내는 분(양식 보내는사람·연락처 칸만 · 변경주소는 주문 단위 그대로)
            return `<div class="fo-boxrow${rc ? ' full' : ''}${rc && BOX_F.some(f => f !== 't' && f !== 's' && b[f]) ? ' changed' : ''}${b.s ? ' skip' : ''}" data-box="${i}" role="group" aria-label="박스 ${i + 1}"><span class="fo-boxno">박스 ${i + 1}</span>${rc ? `<div class="fo-boxtail">${chips}</div>` : chips}${more}</div>`;
        }).join('') + '<p class="fo-chiphint">박스마다 고르고 [적용]을 누르면 택배사 양식에서 줄이 나뉘어 나가요. 「이번에 안 보냄」에 체크한 박스는 이번 양식에서 빠져요.</p>';
    }
    // 화면의 박스 줄(옵션명·받는 분 칸) → 숨은 칸. 주문 값과 같거나 비운 칸은 「안 바꿈」
    function boxRead(fx) {
        const wrap = fx && fx.querySelector('[data-boxes]'), hid = fx && fx.querySelector('[data-x="boxes"]'); if (!wrap || !hid) return null;
        const cur = boxArr(hid.value, Number(wrap.dataset.q)); if (!cur) return null;
        const rc = boxCtx(wrap).rc, opt0 = wrap.dataset.opt || '';
        wrap.querySelectorAll('[data-box]').forEach(row => { const b = cur[Number(row.dataset.box)], ck = row.querySelector('[data-bskip]'); if (b && ck) { b.s = ck.checked ? '1' : ''; row.classList.toggle('skip', ck.checked); } });   // #618
        if (rc) wrap.querySelectorAll('[data-box]').forEach(row => {
            const b = cur[Number(row.dataset.box)]; if (!b) return;
            const bo = row.querySelector('[data-bopt]'); if (bo) b.o = bo.value && bo.value !== opt0 ? bo.value : '';
            row.querySelectorAll('[data-brc]').forEach(el => { const f = el.dataset.brc, v = String(el.value || '').replace(/\r/g, '').trim(); b[f] = v && v !== String(rc[f] || '') ? v : ''; });
            { const sn = row.querySelector('[data-bsn]'), sp = row.querySelector('[data-bsp]'); b.sn = sn ? String(sn.value || '').replace(/\r/g, '').trim().replace(/\s*(드림|올림)$/, '') : ''; b.sp = sp ? String(sp.value || '').replace(/[^\d-]/g, '').trim() : ''; }   // #1021
            row.classList.toggle('changed', BOX_F.some(f => f !== 't' && f !== 's' && b[f]));
        });
        hid.value = JSON.stringify(cur); return cur;
    }
    function boxDraw(fx) {
        const wrap = fx.querySelector('[data-boxes]'), hid = fx.querySelector('[data-x="boxes"]'); if (!wrap || !hid) return;
        const opt = (fx.querySelector('[data-x="opt"]') || {}).value || '';
        wrap.innerHTML = boxesHtml(opt, hid.value, Number(wrap.dataset.q), boxCtx(wrap)); wrap.dataset.opt = opt;
    }
    // 위쪽 꼬리 칸 = 「모든 박스에 같은 꼬리」 — 박스 꼬리가 전부 같으면 그 값을 보여 주고, 다르면 비운다
    function boxTop(fx) {
        const hid = fx.querySelector('[data-x="boxes"]'), wrap = fx.querySelector('[data-boxes]'), ti = fx.querySelector('[data-x="tail"]'); if (!hid || !wrap || !ti) return;
        const arr = boxArr(hid.value, Number(wrap.dataset.q)); if (!arr) return;
        const same = arr.every(b => tailNorm(b.t) === tailNorm(arr[0].t)); ti.value = same ? tailNorm(arr[0].t) : ''; tailSync(fx);
    }
    function boxAll(fx) {
        const ti = fx && fx.querySelector('[data-x="tail"]'), arr = boxRead(fx); if (!ti || !arr) return;
        arr.forEach(b => { b.t = ti.value; }); fx.querySelector('[data-x="boxes"]').value = JSON.stringify(arr); boxDraw(fx);
    }
    function boxClick(b) {
        const fx = b.closest('.fo-fix'), row = b.closest('[data-box]'), arr = boxRead(fx); if (!arr || !row) return;
        const i = Number(row.dataset.box), v = b.dataset.boxset; arr[i].t = v; fx.querySelector('[data-x="boxes"]').value = JSON.stringify(arr);
        boxDraw(fx); boxTop(fx);
        const f = [...fx.querySelectorAll(`[data-box="${i}"] [data-boxset]`)].find(x => x.dataset.boxset === v); if (f) f.focus({ preventScroll: true });
    }
    function tailSync(fx) {
        const tb = fx && fx.querySelector('[data-tailbox]'); if (!tb) return;
        const opt = (fx.querySelector('[data-x="opt"]') || {}).value || '', ti = tb.querySelector('[data-x="tail"]');
        // #583-j(검증에서 발견): 칸에 글을 적은 뒤 칩을 바로 누르면, 누르는 순간 칸이 초점을 잃으며 칩 줄을 새로 그려 그 누름이 사라졌다 → 칩 종류가 같으면 새로 그리지 않고 켜짐 표시만 바꾼다
        const cb = tb.querySelector('[data-tailchips]'), on = tailNorm(ti.value), kind = sizeItem(opt) ? 'S' : MANGAM.test(opt) ? 'G:' + (st.tailRecent || []).join(',') : '-';
        if (cb.dataset.k !== kind) { cb.innerHTML = tailChips(opt, ti.value); cb.dataset.k = kind; }
        else cb.querySelectorAll('.fo-chip').forEach(c => { if (c.classList.contains('clear')) { c.hidden = !on; return; } const is = c.dataset.tailset === on; c.classList.toggle('on', is); c.setAttribute('aria-pressed', is ? 'true' : 'false'); });
        { const w = tb.querySelector('[data-tailwarn]'), m = tailWarnMsg(ti.value, opt); w.hidden = !m; if (m) w.textContent = m; }
        { const wrap = fx.querySelector('[data-boxes]'); if (wrap) { const redraw = wrap.dataset.opt !== opt || (wrap.dataset.k != null && wrap.dataset.k !== kind); wrap.dataset.k = kind; if (redraw) { boxRead(fx); boxDraw(fx); } } }   // #601·#611: 옵션명·칩 종류가 바뀌면 박스 줄을 다시 그린다(적던 칸은 먼저 떠 둔다)
    }
    function onFixInput(e) {
        const sk = e.target.closest && e.target.closest('input[data-bskip]'); if (sk) { boxRead(sk.closest('.fo-fix')); return; }   // #618 이번에 안 보냄
        const ti = e.target.closest && e.target.closest('input[data-x="tail"]'); if (ti) { const fx = ti.closest('.fo-fix'); tailSync(fx); boxAll(fx); return; }   // #611: 위쪽 꼬리 칸 = 모든 박스에
        const bi = e.target.closest && e.target.closest('input[data-boxin]');   // #601 박스별 꼬리 글 칸(만감류 과수 등)
        if (bi) { const fx = bi.closest('.fo-fix'), row = bi.closest('[data-box]'), arr = boxRead(fx); if (!arr) return;
            arr[Number(row.dataset.box)].t = bi.value; fx.querySelector('[data-x="boxes"]').value = JSON.stringify(arr); const tn = tailNorm(bi.value);
            row.querySelectorAll('[data-boxset]').forEach(c => { const on = c.dataset.boxset === tn; c.classList.toggle('on', on); c.setAttribute('aria-pressed', on ? 'true' : 'false'); }); return; }
        const rcIn = e.target.closest && e.target.closest('[data-brc],[data-bsn],[data-bsp]'); if (rcIn) boxRead(rcIn.closest('.fo-fix'));   // #611 박스별 받는 분·배송메세지 칸 · #1021 보내는 분 칸
    }
    const memoEdited = el => { if (!el) return false; const nz = v => String(v == null ? '' : v).replace(/\r/g, '').trim(); return nz(el.value) !== nz(el.dataset.m0); };   // #959
    function fixHtml(cd, opts) {
        if (!cd.fix || !cd.fixF) return ''; const F = fixCur(cd); if (!F) return '';
        // #959 어느 카드든 배송메세지 칸(지금 나갈 글) · 칸이 이미 있는 열린 카드(주문 확인·배송메세지·보내는이)만 겹쳐 두지 않음 · 입력삭제 주문 = 안내 글(현금파일 줄이 나감)
        const allInd = !!cd.tailOnly || F.es.every(e => e.individual), ownMemo = ['order', 'memo-edit', 'sender-order'].includes(cd.type) && !closed(cd), ff = allInd ? cd.fixF.filter(f => f !== 'memo') : cd.fixF.includes('memo') || ownMemo ? cd.fixF : cd.fixF.filter(f => f !== 'opt').concat('memo', cd.fixF.includes('opt') ? ['opt'] : []);
        const indNote = allInd ? '<p class="wide fo-flip-note" data-fix-indnote>입력삭제 주문 — 배송메세지는 현금파일 줄 글이 나가요(여기서는 안 고쳐요)</p>' : '';
        const fd = st.fixDraft.get(cd.id) || {}, val = f => esc(fd.vals && fd.vals[f] != null ? fd.vals[f] : F.cur[f]), wide = f => (f === 'name' || f === 'phone' ? '' : ' class="wide"');
        const optSel = fd.vals && fd.vals.opt != null ? fd.vals.opt : F.cur.opt;
        const dis = F.sameOpt ? '' : ' disabled', optDis = F.sameOpt && !cd.tailOnly ? '' : ' disabled', tv = fd.vals && fd.vals.tail != null ? fd.vals.tail : F.cur.tail;
        // #601: 주문 한 건 · 2박스 이상이면 「박스별로 다르게」 — 값은 숨은 칸(data-x="boxes" · 박스 수만큼의 꼬리 배열 JSON · 빈 글 = 끔)에 둔다(다시 그려도 적던 것이 남게)
        const e1 = F.es.length === 1 && F.sameOpt ? F.es[0] : null, pz1 = e1 ? (st.patch.get(keyOf(e1)) || {}) : {}, om1 = e1 && !pz1.boxes && pz1.tail == null && st.omBoxes && st.omBoxes.get(keyOf(e1)) || null;   // #1027 메모함 고객정보수정 값이 있는 1박스 주문도 박스 줄 UI 로(미리 채움)
        const boxQ = e1 && (qtyNow(e1) >= 2 || (om1 && qtyNow(e1) === 1 && !e1.individual && !cd.tailOnly)) && qtyNow(e1) <= 20 ? qtyNow(e1) : 0, bxCur = e1 ? boxesOf(e1) : null;
        // #611: 2박스 이상이면 처음부터 박스마다 줄(토글 없음) · 받는 분 칸은 주문 주소로 나가는 주문에만(입력삭제 = 현금파일 줄이 나가므로 꼬리만)
        const rc1 = e1 && !e1.individual && !cd.tailOnly ? rcptOf(e1) : null;
        const omx = boxQ ? om1 : null;   // #1021 메모함 박스별 = 저장된 박스 순서 그대로(묶음으로 펴면 순서가 바뀜)
        const bv = !boxQ ? '' : fd.vals && fd.vals.boxes != null && boxArr(fd.vals.boxes, boxQ) ? fd.vals.boxes : JSON.stringify(omx && omx.arr.length === boxQ ? omx.arr : bxCur ? boxExpand(bxCur) : Array(boxQ).fill(0).map(() => ({ t: tv })));
        const sdName = e1 ? String(((st.patch.get(keyOf(e1)) || {}).sender || {}).name || (e1.sender && !e1.sender.ambiguous && e1.sender.name) || buyerName(e1) || '') : '';   // #1021 박스별 보내는 분 칸 자리 글 = 지금 보내는 분
        const rcMain = rc1 && !boxQ ? `<div class="fo-rcbox" data-rcbox><p class="fo-boxhead">받는 분 — 택배사 양식에 그대로 나가요(안 바꾼 칸은 주문 그대로)</p><div class="fo-boxrc">${BOX_RC.filter(x => x[0] !== 'm').map(([f, lab, max, cls]) => { const x = { n: 'rname', p: 'rtel', p2: 'rtel2', a: 'raddr' }[f]; return `<label${cls ? ' class="wide"' : ''}>${lab}<input type="text" data-x="${x}" value="${esc(fd.vals && fd.vals[x] != null ? fd.vals[x] : rc1[f] || '')}" maxlength="${max}"${f === 'p' || f === 'p2' ? ' inputmode="tel"' : ''} autocomplete="off"></label>`; }).join('')}</div></div>` : '';
        const optBox = () => `<div class="wide fo-optpick${optSel !== F.cur.opt ? ' changed' : ''}" data-optpick><span class="fo-optlab">${cd.tailOnly ? '옵션명(입력삭제 주문 — 현금파일 줄 그대로)' : FIX_LABEL.opt}${F.sameOpt ? '' : ' — 묶인 주문의 품목이 달라 여기서는 못 바꿔요'}</span><input type="hidden" data-x="opt" value="${esc(optSel)}"${optDis}><button type="button" class="fo-optbtn" data-optbtn="${esc(cd.id)}" data-cur="${esc(F.cur.opt)}" aria-haspopup="listbox" aria-expanded="false" aria-label="옵션명 고르기 — 지금: ${esc(optSel)}"${optDis}><span class="fo-optbtn-t">${esc(optSel)}</span><span class="fo-optbtn-ar" aria-hidden="true"></span></button></div>`
            + `<div class="wide fo-tailbox" data-tailbox><label>옵션명 뒤에 붙일 말(비우면 안 붙임 · 택배사 양식 옵션 칸 끝에 그대로${boxQ ? ' · 여기 적으면 모든 박스에' : ''})<input type="text" data-x="tail" value="${esc(tv)}" maxlength="40" placeholder="예: 2S사이즈로! · 15과로!" autocomplete="off"${dis}></label><div class="fo-tailchips" data-tailchips>${F.sameOpt ? tailChips(optSel, tv) : ''}</div>${boxQ ? `<input type="hidden" data-x="boxes" value="${esc(bv)}"><div class="fo-boxes" data-boxes data-q="${boxQ}" data-id="${esc(cd.id)}" data-opt="${esc(optSel)}"${rc1 ? ` data-rc="${esc(JSON.stringify(rc1))}"` : ''} data-sd="${esc(sdName)}">${boxesHtml(optSel, bv, boxQ, { id: cd.id, rc: rc1, sd: sdName })}</div>` : ''}<p class="fo-tailwarn" data-tailwarn role="status"${tailWarnMsg(tv, optSel) ? '' : ' hidden'}>${esc(tailWarnMsg(tv, optSel) || TAIL_WARN_NS)}</p></div>`;
        const memo0 = fd.vals && fd.vals.memo != null && fd.m0 != null ? fd.m0 : F.cur.memo;   // #959 칸 기준값 = 이 글을 처음 채운 값 · 사람이 고쳤는지는 이것과 비교(사이에 memoOut 이 바뀌어도 안 고친 칸은 안 고친 것)
        const field = f => f === 'memo' ? `<label class="wide">${FIX_LABEL.memo}<textarea data-x="memo" data-m0="${esc(memo0)}" rows="2" maxlength="300">${val('memo')}</textarea></label>`
            : f === 'opt' ? optBox()
            : `<label${wide(f)}>${FIX_LABEL[f]}<input type="text" data-x="${f}" value="${val(f)}" maxlength="${f === 'name' ? 20 : f === 'phone' ? 14 : 120}"${f === 'phone' ? ' inputmode="tel"' : ''}></label>`;
        const sub = cd.type === 'fixsub';
        const open = !fixFold().has(cd.id) && (cd.type === 'fix' || fd.open || (sub ? (st.patch.get(cd.fix[0]) || {}).by === 'card' && !!subMine(cd.fix[0]) : F.byCard) || (opts && opts.open));   // 여기서 고친 것이 있으면 펼쳐 둔다([되돌리기]가 보이게)
        // #583-c: 발송일 판정 뒤집기 줄 — 참고 줄에서 연 카드와 사람이 뒤집은 주문 카드에만(열린 주문 확인 카드는 [오늘 발송]/[제외]가 이미 있다)
        // #618(대표 10/10 「오늘 발송인데 갑자기 연락 와서 빼야 할 때」): 오늘 나가는 주문이면 어느 카드의 직접 고치기에서든 [오늘 발송 제외] — 열린 주문 확인 카드만 빼고(그 카드엔 [제외]가 이미 있다)
        const exN = F.es.filter(e => e.excluded).length, flipOk = !sub && F.es.every(e => !e.individual) && (cd.type === 'fix' || (opts && opts.flip) || (exN === 0 && !((cd.type === 'order' || cd.type === 'split') && !closed(cd)))), hand = F.es.some(e => typeof (st.patch.get(keyOf(e)) || {}).excl === 'boolean');
        const flipRow = !flipOk || (exN && exN < F.es.length) ? '' : `<div class="fo-flip" data-flip-row="${exN ? 'excl' : 'send'}"><span class="fo-flip-now" data-k="${exN ? 'excl' : 'send'}">지금: ${exN ? (hand ? '오늘 발송 제외(사람)' : '오늘 안 나감') : '오늘 발송' + (hand ? ' (사람이 바꿈)' : '')}</span><button type="button" class="fo-btn ${exN ? 'sm primary' : 'fo-exclbtn'}" data-flip="${exN ? 'send' : 'excl'}" data-id="${esc(cd.id)}">${exN ? '오늘 발송으로' : '오늘 발송 제외'}</button><p class="fo-flip-note">${exN ? '배송메세지 칸은 택배사 양식 글만 바꿔요 · 발송일을 바꾸려면 [오늘 발송으로]를 눌러요(이번 발주 파일에 들어가요).' : '갑자기 연락이 와서 오늘 빼야 하면 [오늘 발송 제외]를 눌러요(이번 발주 파일에서 빠져요 · 되돌릴 수 있어요).'}</p></div>`;
        // #669: 묶음 카드면 묶인 주문마다 한 벌씩 뒤에 붙인다(품목이 서로 다르면 머리 칸으로는 옵션명·꼬리를 못 바꾸므로 처음부터 펼쳐 둔다)
        const subs = !sub && F.es.length > 1 ? `<div class="fo-fixsubs" data-fixsubs role="group" aria-label="묶인 주문마다 따로 고치기"><p class="fo-fixsubs-h">주문마다 따로 고치기 — 묶인 ${F.es.length}건(여기서 적은 것이 그 주문에만 들어가요)</p>${F.es.map(e => fixHtml(cardOf(cd.id + SUB_SEP + keyOf(e)) || { }, { open: !F.sameOpt })).join('')}</div>` : '';
        const subT = sub ? `${F.es[0].conv['수취인명'] || ''} · ${optOf(F.es[0])} · ${qtyNow(F.es[0])}박스` : '';
        if (sub) return `<details class="fo-fix fo-fixsub" data-compact data-fix="${esc(cd.id)}" data-subkey="${esc(cd.fix[0])}"${open ? ' open' : ''}><summary><span class="fo-fix-t">${esc(subT)}</span>${subMine(cd.fix[0]) ? ' <span class="fo-fix-ok">따로 고침</span>' : ''} <small>${cd.tailOnly ? '입력삭제 — 꼬리만' : '옵션명 · 꼬리 · 받는 분 · 배송메세지'}</small></summary><div class="fo-edit">${ff.map(field).join('')}${indNote}</div>${rcMain}<div class="fo-card-acts"><button type="button" class="fo-btn sm primary" data-fix-apply="${esc(cd.id)}">이 주문에 적용</button>${subMine(cd.fix[0]) ? `<button type="button" class="fo-btn sm" data-fix-undo="${esc(cd.id)}">되돌리기</button>` : ''}<span class="fo-msg" data-fix-msg role="status">${subMine(cd.fix[0]) ? '이 주문만 따로 고친 것이 있어요(결과 파일의 연보라 칸).' : ''}</span></div></details>`;
        return `<details class="fo-fix" data-compact data-fix="${esc(cd.id)}"${open ? ' open' : ''}><summary><span class="fo-fix-t">이 주문 직접 고치기</span>${F.byCard ? ' <span class="fo-fix-ok">적용됨</span>' : ''} <small>${ff.map(f => ({ name: '보내는 분', phone: '', addr: '보내는이 주소', memo: '배송메세지', opt: '옵션명' }[f])).filter(Boolean).concat(rc1 ? ['받는 분'] : []).join(' · ')}${F.es.length > 1 ? ` · 묶인 ${F.es.length}건 모두` : ''}</small></summary>${flipRow}<div class="fo-edit">${ff.map(field).join('')}${indNote}</div>${rcMain}<div class="fo-card-acts"><button type="button" class="fo-btn sm primary" data-fix-apply="${esc(cd.id)}">적용</button>${F.byCard ? `<button type="button" class="fo-btn sm" data-fix-undo="${esc(cd.id)}">되돌리기</button>` : ''}<span class="fo-msg" data-fix-msg role="status">${F.byCard ? '여기서 고친 것이 있어요(결과 파일의 연보라 칸).' : ''}</span></div></details>${subs}`;
    }
    // #669: 그 주문에 「주문별 벌」로 고친 것이 있는지(st.patch 의 subBy 표식 — 묶음 머리에서 고친 것과 구분)
    function subMine(k) { const p = st.patch.get(k); return !!(p && p.subBy); }
    async function fixApply(id, btn) {
        const cd = cardOf(id), box = btn.closest('.fo-fix'), F = cd && fixCur(cd); if (!cd || !box || !F || st.busy) return;
        const msg = box.querySelector('[data-fix-msg]'), say = t => { msg.textContent = t; msg.classList.add('err'); };
        const get = f => { const el = box.querySelector(`[data-x="${f}"]`); return el && !el.disabled ? String(el.value || '').replace(/\r/g, '').trim() : null; };
        const v = { name: get('name'), phone: get('phone'), addr: get('addr'), memo: get('memo'), opt: get('opt') }, set = {};
        if (v.name != null && (v.name !== F.cur.name || v.phone !== F.cur.phone || v.addr !== F.cur.addr)) {
            if (!v.name) { say(v.phone || v.addr ? '보내는 분 이름을 적어 주세요.' : '보내는 분을 지우려면 [되돌리기]를 눌러 주세요.'); box.querySelector('[data-x="name"]').focus(); return; }
            set.sender = { name: v.name.replace(/\s*(드림|올림)$/, ''), phone: v.phone || '', addr: v.addr || '' };
        }
        { const mEl = box.querySelector('[data-x="memo"]'); if (v.memo != null && memoEdited(mEl)) set.memo = v.memo; }
        if (v.opt != null && v.opt !== F.cur.opt) { if (!inCatalog(v.opt)) { say('품목별 금액(단가표)에 없는 이름이에요 — 목록에서 골라 주세요.'); (box.querySelector('[data-optbtn]') || box.querySelector('[data-x="opt"]')).focus(); return; } set.opt = v.opt; }
        const hasBoxUI = !!box.querySelector('[data-boxes] [data-box]');   // #611: 박스 줄이 있으면 꼬리·옵션·받는 분은 박스 줄이 정본(위쪽 꼬리 칸은 「모든 박스에」 지름길일 뿐)
        if (!hasBoxUI) { const tr = get('tail'); if (tr != null) { const tv = tailNorm(tr); if (tv !== F.cur.tail || F.es.some(e => String(optOf(e)).trim() !== withTail(set.opt != null ? set.opt : baseName(e), tv))) { set.tail = tv; set.tailBy = 'card'; }   // #583-i: 비교 기준 = 지금 실제로 나갈 옵션 글(옵션명 + 꼬리 · 손님 메모로 붙은 꼬리 포함) — 묶인 주문 가운데 하나라도 다르면 적용
            else if (set.opt != null && F.cur.tail && F.es.some(e => tailOf(e) === undefined)) { set.tail = F.cur.tail; set.tailBy = 'card'; }   // 옵션명만 바꿔도 손님 메모로 붙어 있던 꼬리는 칸에 보이는 그대로 남긴다
            if (set.tail && /^\d+(?:~\d+)?과로!$/.test(set.tail)) st.tailRecent = [set.tail].concat((st.tailRecent || []).filter(x => x !== set.tail)).slice(0, 4); } }
        const recent = t => { if (/^\d+(?:~\d+)?과로!$/.test(t)) st.tailRecent = [t].concat((st.tailRecent || []).filter(x => x !== t)).slice(0, 4); };
        {   // #611 받는 분(박스 줄이 없는 주문 한 건) — 주문 값과 다른 칸만
            const e1 = F.es.length === 1 ? F.es[0] : null;
            if (e1 && !hasBoxUI && get('rname') != null) { const rc = rcptOf(e1), pick = (x, f) => { const v = get(x); return v && v !== String(rc[f] || '') ? v : null; }, n = pick('rname', 'n'), p1 = pick('rtel', 'p'), p2 = pick('rtel2', 'p2'), a = pick('raddr', 'a');
                if (n) set.recv = n; if (p1) set.rtel = p1; if (p2) set.rtel2 = p2; if (a) set.addr = a; if (n || p1 || p2 || a) set.rcBy = 'card'; }
        }
        {   // #601 박스별 꼬리 · #611 박스별 옵션명·받는 분·배송메세지
            const e1 = F.es.length === 1 ? F.es[0] : null, arr0 = e1 && hasBoxUI ? boxRead(box) : null;
            if (arr0 && arr0.length === qtyNow(e1)) {
                const arr = arr0.map(b => Object.assign({}, b, { t: tailNorm(b.t) }));
                if (arr.some(b => b.o && !inCatalog(b.o))) { say('품목별 금액(단가표)에 없는 이름이에요 — 박스 옵션명을 목록에서 골라 주세요.'); return; }
                if (arr.every(b => b.s)) {   // #618: 전부 「이번에 안 보냄」 = 오늘 발송 제외와 같은 길
                    if (e1.individual) { say('입력삭제 주문은 현금파일 줄로 나가요 — 전부 안 보내려면 현금파일에서 그 줄을 빼 주세요.'); return; }
                    st.fixDraft.delete(id); box.dataset.skip = '1'; await exclFlip([keyOf(e1)], false); return;
                }
                const cur = boxesOf(e1), g = boxGroupX(arr), omz = st.omBoxes && st.omBoxes.get(keyOf(e1)), pz = st.patch.get(keyOf(e1)) || {};
                const base = !cur ? null : omz && !pz.boxes && pz.tail == null && omz.arr.length === arr.length ? omz.arr : boxExpand(cur);   // #1021 메모함 박스별이 지금 값이면 저장 순서 그대로와 비교(묶음은 순서가 바뀌어 같은 값도 「바꿈」이 됨)
                if (g.length > 1 || g.some(x => x.sender)) { if (!base || JSON.stringify(base) !== JSON.stringify(arr)) { set.boxes = g; set.boxesBy = 'card'; delete set.tail; delete set.tailBy; arr.forEach(b => recent(b.t)); } }   // #1021 묶음이 하나라도 보내는 분이 있으면 박스별 길(단일 값 분기는 보내는 분을 안 옮김)
                else {   // 전부 같게 골랐으면 보통 주문처럼 값 하나로(박스 나눔 없음)
                    const b = arr[0]; if (b.o) set.opt = b.o;
                    if (cur || String(optOf(e1)).trim() !== withTail(set.opt != null ? set.opt : baseName(e1), b.t)) { set.tail = b.t; set.tailBy = 'card'; set.boxes = null; recent(b.t); }
                    if (b.n) set.recv = b.n; if (b.p) set.rtel = b.p; if (b.p2) set.rtel2 = b.p2; if (b.a) set.addr = b.a; if (b.m && b.m !== F.cur.memo && b.m !== rcptOf(e1).m) set.memo = b.m; if (b.n || b.p || b.p2 || b.a) set.rcBy = 'card';
                }
            }
        }
                if (!Object.keys(set).length) { say(F.byCard ? '바꾼 것이 없어요 — 앞서 고친 내용은 이미 적용돼 있어요(위 카드 머리와 「말로 바꾼 것」 목록에서 볼 수 있어요).' : '바꾼 것이 없어요.'); return; }
        F.es.forEach(e => { const k = keyOf(e), np = Object.assign({}, st.patch.get(k) || {}, set, { by: 'card' }, cd.type === 'fixsub' ? { subBy: 1 } : {}); if (set.opt != null) delete np.optAll;
            if ('boxes' in set) { if (set.boxes) { delete np.tail; delete np.tailBy; } else { delete np.boxes; delete np.boxesBy; } } else if (set.tail != null) { delete np.boxes; delete np.boxesBy; }   // #601: 꼬리 하나 ↔ 박스별은 한쪽만
            st.patch.set(k, np); markSrc(k, Object.keys(set), 'card'); });   // #1059 출처 = 직접 수정
        st.fixDraft.delete(id); fixFold().add(id); box.dataset.skip = '1';   // #615(대표 10/10): [적용] 뒤에는 접는다(펼치면 [되돌리기])
        // #608(대표 10/9 「[적용]을 누르면 [이대로 넣기]처럼 — [적용] 누르고 또 [이대로 넣기]를 누르게 돼 있다」): 배송메세지·보내는이 카드가 아직 열려 있으면
        //   그 카드의 칸(배송메세지 · 보내는 분 이름·번호·주소)에 보이는 값 그대로 [이대로 넣기]를 누른 것과 같이 끝낸다(보내는 분 이름이 비어 있으면 [안 바꿈]/[넣지 않음]).
        //   꼬리는 직접 고치기 쪽(st.patch.tail·boxes)이 tailOf 에서 먼저이므로 카드 쪽 꼬리는 겹쳐 적지 않는다. 업그레이드 카드는 꼬리·박스별을 정했으면 끝(#601).
        //   #609(대표 10/9 「주문 확인·메모 확인 카드도 적용으로 끝내줘」): 주문 확인 카드 = 카드의 배송메세지 칸 그대로 [오늘 발송] · 메모 확인(AI 못 읽음) 카드 = [그대로 두기].
        //   「메모 재확인」(빨강 · 클코가 고친 줄을 다시 보라는 카드)은 날짜 오판 위험이 있어 그대로 열어 둔다(사람이 [오늘 발송]/[제외]).
        let ended = false;
        const endCard = v => { saveDrafts(); st.draft.delete(cd.id); st.ai.tag.delete(cd.id); st.dec.set(cd.id, v); (cd.fix || []).forEach(k => st.fixOpen.add(k)); ended = true; };
        if (!closed(cd) && cd.type === 'order' && !cd.recheck) {   // #609: [오늘 발송]을 누른 것과 같이(카드 배송메세지 칸 = 1428행 선택 처리와 같은 규칙)
            const card = box.closest('.fo-card'), el = card && card.querySelector('[data-f="memo"]'), val = el ? String(el.value || '').replace(/\r/g, '').trim() : null;
            st.ordMemo = st.ordMemo || new Map(); if (val != null && val !== (cd.memoOrig || '')) st.ordMemo.set(cd.id, val); else st.ordMemo.delete(cd.id);
            endCard('send');
        }
        if (!closed(cd) && cd.type === 'ai-miss') endCard('keep');   // #609: [그대로 두기]와 같이(손님 글 그대로 · 오늘 발송)
        if (!closed(cd) && (cd.type === 'memo-edit' || cd.type === 'sender-edit' || cd.type === 'sender-order')) {
            const card = box.closest('.fo-card'), gf = f => { const el = card && card.querySelector(`[data-f="${f}"]`); return el ? String(el.value || '').replace(/\r/g, '').trim() : null; };
            const tailSet = F.es.some(e => { const p = st.patch.get(keyOf(e)); return !!p && (p.tail != null || !!p.boxes); }), tl = tailSet ? '' : (gf('tail') || '');
            let v;
            if (cd.type === 'memo-edit') { const m = gf('memo'); v = { use: true, memo: m == null ? cd.memo.rest : m, ...(tl ? { tail: tl } : {}) }; }
            else { const name = gf('name') || ''; v = name ? { use: true, name, phone: gf('phone') || '', addr: gf('addr') || '', ...(gf('memo') != null ? { memo: gf('memo') } : {}), ...(tl ? { tail: tl } : {}) } : { use: false }; }
            endCard(v);
        }
        if (cd.type === 'sizeup' && st.dec.get(cd.id) === undefined && (set.boxes || set.tail)) { st.dec.set(cd.id, 'skip'); (cd.fix || []).forEach(k => st.fixOpen.add(k)); ended = true; }   // #601·#608: 업그레이드 카드에서 박스별·꼬리를 정했으면 그 카드는 끝난 것
        const had = st.phase === 'result' && st.files.length > 0;
        st.out = null; st.files = []; $('fo-result').hidden = true; clearMsg(); renderSummaryOnly(); syncChat(); toast('고친 내용이 적용되었습니다', 2500);
        if (had) await remake();
    }
    async function fixUndo(id) {
        const cd = cardOf(id), F = cd && fixCur(cd); if (!F || st.busy) return;
        F.es.forEach(e => { const k = keyOf(e), p = Object.assign({}, st.patch.get(k) || {}); if (p.by !== 'card') return; ['sender', 'memo', 'opt', 'optAll', 'by', 'subBy'].forEach(f => delete p[f]); if (p.tailBy === 'card') { delete p.tail; delete p.tailBy; } if (p.boxesBy === 'card') { delete p.boxes; delete p.boxesBy; } if (p.rcBy === 'card') ['recv', 'rtel', 'rtel2', 'addr', 'rcBy'].forEach(f => delete p[f]); if (Object.keys(p).length) st.patch.set(k, p); else st.patch.delete(k); });
        fixFold().delete(id); st.fixDraft.set(id, { open: true }); const box = document.querySelector(`#fo-cards .fo-fix[data-fix="${window.CSS && CSS.escape ? CSS.escape(id) : id}"]`); if (box) box.dataset.skip = '1';
        const had = st.phase === 'result' && st.files.length > 0;
        st.out = null; st.files = []; $('fo-result').hidden = true; clearMsg(); renderSummaryOnly(); syncChat();
        if (had) await remake();
    }
    // #583-c: 발송일 판정을 사람이 뒤집는다 — 대화 칸의 「오늘 발송으로/제외」와 같은 길(st.patch.excl → applyOrderDecisions → 결과 파일 · 「말로 바꾼 것」 목록 · [되돌리기]).
    //   앞서 뒤집은 것을 되돌릴 때는 그 말을 지우고 다시 판정한다(엔진 판정값으로). 배송메세지 칸에 적어 둔 글이 있으면 같이 넣는다(비우면 기본 문구).
    async function exclFlip(keys, toSend, memoVal) {
        if (st.busy || !keys.length) return false;
        const byKey = () => new Map(S().merged.map(e => [keyOf(e), e])); let m = byKey(), back = false;
        keys = keys.filter(k => m.get(k) && !m.get(k).individual); if (!keys.length) return false;
        keys.forEach(k => {
            const p = Object.assign({}, st.patch.get(k) || {});
            if (typeof p.excl === 'boolean' && p.excl === toSend) { delete p.excl; delete p.exclBy; back = true; } else { p.excl = !toSend; p.exclBy = 'card'; }
            if (toSend && memoVal != null) { p.memo = memoVal; p.by = 'card'; }
            markSrc(k, toSend && memoVal != null ? ['excl', 'memo'] : ['excl'], 'card');   // #1059
            if (Object.keys(p).length) st.patch.set(k, p); else st.patch.delete(k);
        });
        const had = st.phase === 'result' && st.files.length > 0;
        st.out = null; st.files = []; $('fo-result').hidden = true; clearMsg();
        if (back) {
            for (let i = 0; i < 1200 && st.ai.running; i++) await sleep(500);
            await run(judge); m = byKey();
            keys.forEach(k => { const e = m.get(k); if (e && !e.individual && !!e.excluded === toSend) { st.patch.set(k, Object.assign({}, st.patch.get(k) || {}, { excl: !toSend, exclBy: 'card' })); markSrc(k, ['excl'], 'card'); } });   // 엔진 판정이 바라는 쪽과 다르면 사람 결정으로 남긴다
        }
        applyOrderDecisions(); renderSummaryOnly(); syncChat(); toast(toSend ? '오늘 발송으로 바꿨어요' : '오늘 발송에서 뺐어요');
        if (had) await remake();
        return true;
    }
    async function onFlipClick(b) {
        const cd = cardOf(b.dataset.id), F = cd && fixCur(cd); if (!F) return;
        const toSend = b.dataset.flip === 'send', box = b.closest('.fo-fix'), el = box && box.querySelector('[data-x="memo"]'), mv = el ? String(el.value || '').replace(/\r/g, '').trim() : null;
        const keys = F.es.map(keyOf); keys.forEach(k => st.fixOpen.add(k)); fixFold().delete(cd.id); st.fixDraft.set(cd.id, { open: true }); if (box) box.dataset.skip = '1';
        await exclFlip(keys, toSend, toSend && mv != null && memoEdited(el) ? mv : null);   // #583-j: 카드 안에서 누른 것이라 자리 그대로(참고 줄의 버튼만 그 카드로 이동)
    }
    function goKeys(keys) { const i = st.info.findIndex(it => typeof it === 'object' && it.keys && it.keys.some(k => keys.includes(k))); if (i >= 0) return infoGo(i); const cd = st.cards.find(c => c.fix && keys.some(k => c.fix.includes(k))), el = cd && [...document.querySelectorAll('#fo-cards .fo-card')].find(c => c.dataset.id === cd.id); if (el) el.scrollIntoView({ block: 'center' }); }
    async function infoFlip(i) {
        const it = st.info[i]; if (!it || typeof it !== 'object' || !it.flip || !(it.keys || []).length) return;
        it.keys.forEach(k => st.fixOpen.add(k));
        if (await exclFlip(it.keys.slice(), it.flip === 'send', null)) goKeys(it.keys);
    }
    // #583 ⑤ 클코가 고쳐 쓴 줄을 [원문대로](고침을 버리고 적은 그대로 → 규칙 판정) 또는 [제외](그 줄을 뺌)
    async function lineFixBack(id, how) {
        const fixed = id.slice(5), orig = st.lineFix && st.lineFix.get(fixed); if (orig == null || st.busy) return;
        const memo = $('fo-memo'), lines = memo.value.replace(/\r/g, '').split('\n'), i = lines.findIndex(x => x.trim() === fixed); if (i < 0) return;
        if (how === 'orig') lines[i] = orig; else lines.splice(i, 1);
        memo.value = lines.join('\n'); st.lineFix.delete(fixed); st.dec.delete(id);
        (st.lineFixTried = st.lineFixTried || new Set()).add(orig);   // 같은 줄을 클코에게 다시 묻지 않는다
        const had = st.phase === 'result' && st.files.length > 0;
        st.out = null; st.files = []; $('fo-result').hidden = true; clearMsg();
        for (let k = 0; k < 1200 && st.ai.running; k++) await sleep(500);
        await run(judge);
        if (had) await remake();
    }
    // #583 ⑨: 「참고」 줄을 누르면 그 주문의 카드(없으면 「직접 고치기」 카드를 새로)로 가거나 메모 칸의 그 줄로 간다
    function infoGo(i) {
        const it = st.info[i]; if (!it || typeof it !== 'object') return;
        const keys = it.keys || [];
        if (it.card) {   // #604: 그 카드로 가서 잠깐 강조(카드가 걸러져 안 보이면 거르기를 푼다)
            if (st.kindFilter) { st.kindFilter = ''; renderReview(); }
            const el = [...document.querySelectorAll('#fo-cards .fo-card')].find(c => c.dataset.id === it.card);
            if (el) { st.anchor = null; el.scrollIntoView({ block: 'center', behavior: smoothOk() ? 'smooth' : 'auto' }); document.querySelectorAll('#fo-cards .fo-card.fo-flash').forEach(x => x.classList.remove('fo-flash')); el.classList.add('fo-flash'); setTimeout(() => el.classList.remove('fo-flash'), 1800); const b = el.querySelector('button:not([disabled])'); if (b) b.focus({ preventScroll: true }); return; }
        }
        if (keys.length) fixGo(keys);
        else if (it.line != null) { $('fo-memo-sec').scrollIntoView({ block: 'center' }); selectMemoLine(it.line); }
        else if (it.shipLine != null) { $('fo-memo-sec').scrollIntoView({ block: 'center' }); const el = document.querySelector(`#fo-sm-lines [data-smline="${it.shipLine}"]`); if (el) { el.classList.add('fo-flash'); setTimeout(() => el.classList.remove('fo-flash'), 1800); } }
    }
    // 그 주문의 카드(없으면 「직접 고치기」 카드를 새로)로 가서 펼친다 — 참고 줄 [고치기]와 「주문 찾아 고치기」(#583-h)가 같이 쓴다
    function fixGo(keys) {
        st.anchor = null;
        {
            let cd = st.cards.find(c => c.fix && keys.some(k => c.fix.includes(k)));
            if (!cd) { keys.slice(0, 1).forEach(k => st.fixOpen.add(k)); renderSummaryOnly(); cd = st.cards.find(c => c.id === 'fix:' + keys[0]); }
            if (!cd) return;
            if (st.kindFilter) { st.kindFilter = ''; renderReview(); }
            const find = () => [...document.querySelectorAll('#fo-cards .fo-card')].find(c => c.dataset.id === cd.id); let el = find(); if (!el) return;
            if (!el.querySelector('.fo-fix')) { st.fixOpen.add(keys.find(k => cd.fix.includes(k))); renderReview(); el = find(); if (!el) return; }   // 끝난 카드에도 「직접 고치기」를 띄운다
            fixFold().delete(cd.id); const d = el.querySelector('.fo-fix'); if (d) d.open = true;
            // #669: 묶음 카드에 한 주문을 집어 왔으면 그 주문의 벌을 펼치고 거기로 간다
            const sd = cd.fix.length > 1 && keys.length === 1 ? [...el.querySelectorAll('.fo-fixsub')].find(x => x.dataset.subkey === keys[0]) : null;
            if (sd) { fixFold().delete(sd.dataset.fix); sd.open = true; }
            (sd || el).scrollIntoView({ block: 'center', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
            el.classList.add('fo-flash'); setTimeout(() => el.classList.remove('fo-flash'), 1800);
            const f = sd ? sd.querySelector('[data-optbtn]:not([disabled]), [data-x]:not([disabled]):not([type="hidden"])') : el.querySelector('.fo-fix [data-x]:not([disabled]):not([type="hidden"])'); if (f) f.focus({ preventScroll: true });
            return true;
        }
    }
    function cardHtml(cd) {
        const pd = patchDec(cd), v = pd ? pd.v : st.dec.get(cd.id), done = v !== undefined;
        const byBtn = !!pd && keysOf(cd).every(k => (st.patch.get(k) || {}).exclBy === 'card');   // #583-c: 버튼으로 발송일 판정을 뒤집은 것
        if (pd) {   // 말로 정한 카드 — 무엇으로 정했는지와 [바꾸기](그 말을 되돌림)
            const lab = byBtn && v === 'excl' ? '오늘 발송 제외(사람)' : cd.type === 'order' || cd.type === 'split' ? ((cd.choices.find(c => c[0] === v) || [])[1] || (v === 'send' ? '오늘 발송' : '제외'))
                : cd.type === 'sender-order' ? `보내는이 ${/드림$/.test(v.name) ? v.name : v.name + ' 드림'}${v.phone ? ' · ' + v.phone : ''}${typeof v.memo === 'string' ? ` · 배송메세지 「${v.memo || '기본 문구'}」` : ''}${v.tail ? ` · 품목 뒤 「${v.tail}」` : ''}`
                : `배송메세지 「${v.memo || '기본 문구'}」${v.tail ? ` · 품목 뒤 「${v.tail}」` : ''}`;
            return `<article class="fo-card" data-id="${esc(cd.id)}" data-fo-card="${kindOf(cd)}" data-fo-done="1" data-by-chat="1" data-type="${cd.type}" data-state="done"><div class="fo-card-top"><span class="fo-tag" data-k="${cd.type}">${esc(cd.tag)}</span><b>${esc(cd.title)}</b><span class="fo-aibadge fo-chatbadge" data-chat-badge="1">${byBtn ? '사람이 정함' : '말로 정함'}</span></div><div class="fo-card-acts"><span class="fo-done">${esc(lab)} · ${byBtn ? '사람이 정함' : '말로 정함'}</span><button type="button" class="fo-btn sm" data-unpatch-card="${esc(cd.id)}">바꾸기</button></div>${cd.type === 'order' && (cd.fix || []).some(k => st.fixOpen.has(k)) ? `<div class="fo-card-body">${sendNowHtml(cd)}</div>` + fixHtml(Object.assign({}, cd, { fixF: ['name', 'phone', 'addr', 'memo', 'opt'] }), { flip: true, open: true }) : ''}</article>`;
        }
        // #520: AI가 입력칸을 채워 둔 열린 카드에는 그 사실과 이유를 한 줄로(사람이 눌러야 끝난다)
        const aiNote = !done && st.ai.hint && st.ai.hint.has(cd.id) ? `<div class="fo-line fo-ai-note" data-ai-note="1"><span>AI</span><p>${esc(st.ai.hint.get(cd.id))}</p></div>` : '';
        const aiDone = done && st.ai.tag.has(cd.id);   // #583 ①: AI가 닫은 카드는 접지 않는다 — 손님 메모(형광)와 「무엇을 어떻게 바꿨는지」 한 줄
        const showFix = !done || aiDone || cd.type === 'fix' || (cd.fix || []).some(k => st.fixOpen.has(k)), sn = showFix ? sendNowHtml(cd) : '';   // #866
        const lines = cd.lines.map(([k, t]) => `<div class="fo-line"${k === '손님 메모' ? ' data-memo-line="1"' : ''}><span>${esc(k)}</span><p>${lineMark(k, t)}</p></div>`).join('') + sn + aiNote + (aiDone ? `<div class="fo-line fo-ai-did" data-ai-did="1"><span>AI 처리</span><p>${textMark(esc(aiDid(cd, v)))}</p></div>` : '');
        let acts = '';
        if (cd.type === 'pick') {
            acts = `<label class="fo-pick">거래처 <select data-pick="${esc(cd.id)}"><option value="">고르기</option>${cd.picks.map(p => `<option value="${esc(p)}"${v === p ? ' selected' : ''}>${esc(p)}</option>`).join('')}</select></label>`;
        } else if (cd.type === 'memo-edit') {
            const d = v || st.draft.get(cd.id) || { memo: cd.memo.rest };
            const tailBox = tailBoxHtml(cd, d);
            acts = done ? `<span class="fo-done">${v.use ? `배송메세지 「${esc(v.memo || '기본 문구')}」${v.tail ? ` · 품목 뒤 「${esc(normTail(v.tail))}」` : ''}` : cd.tail ? '안 바꿈' : '원문 그대로'}${st.ai.tag.has(cd.id) ? ' · AI: ' + esc(st.ai.tag.get(cd.id)) : ''}</span><button type="button" class="fo-btn sm" data-undo="${esc(cd.id)}">바꾸기</button>`
                : `<div class="fo-edit"><label class="wide">택배사 양식에 들어갈 배송메세지(비우면 기본 문구)<textarea data-f="memo" rows="2" maxlength="300">${esc(d.memo == null ? cd.memo.rest : d.memo)}</textarea></label>${tailBox}</div>
                   <button type="button" class="fo-btn sm primary" data-memo="use" data-fo-act="use" data-id="${esc(cd.id)}">이대로 넣기</button><button type="button" class="fo-btn sm" data-memo="keep" data-fo-act="keep" data-id="${esc(cd.id)}">${cd.tail ? '안 바꿈' : '원문 그대로'}</button>`;
        } else if (cd.type === 'sender-edit' || cd.type === 'sender-order') {
            const ord = cd.type === 'sender-order';   // 주문 카드(손님 메모 애매) = [안 바꿈] · 메모 줄 카드 = [넣지 않음]
            const d = v || st.draft.get(cd.id) || { name: cd.sender.name || '', phone: cd.sender.phone || '', addr: cd.sender.addr || '', memo: cd.sender.memo || '' };   // draft = 아직 안 누른 카드에 적어 둔 글(다른 카드를 눌러 다시 그려도 유지)
            // #511(대표 10/4 「정답은 동호수만 남기고 김현정 드림」): 주문 카드에서는 택배사 양식에 들어갈 배송메세지도 사람이 고쳐 넣을 수 있다(프로그램이 지우지 않는다 · 비우면 기본 문구)
            const memoBox = ord ? `<label class="wide">택배사 양식에 들어갈 배송메세지(보내는이 부탁 글은 지우고 남길 것만 · 비우면 기본 문구)<textarea data-f="memo" rows="2" maxlength="300">${esc(d.memo == null ? cd.sender.memo || '' : d.memo)}</textarea></label>` : '';
            const memoDone = (ord && v && v.use && typeof v.memo === 'string' && v.memo !== (cd.sender.orig || '') ? ` · 배송메세지 「${esc(v.memo || '기본 문구')}」` : '') + (v && v.use && v.tail ? ` · 품목 뒤 「${esc(normTail(v.tail))}」` : '');
            acts = done ? `<span class="fo-done">${v.use ? `보내는이 ${esc(/드림$/.test(v.name) ? v.name : v.name + ' 드림')}${v.phone ? ' · ' + esc(v.phone) : ''}${v.addr ? ' · 주소 ' + esc(v.addr) : ''}${memoDone}` : ord ? '안 바꿈' : '이 줄은 넣지 않음'}${st.ai.tag.has(cd.id) ? ' · AI: ' + esc(st.ai.tag.get(cd.id)) : ''}</span><button type="button" class="fo-btn sm" data-undo="${esc(cd.id)}">바꾸기</button>`
                : `<div class="fo-edit"><label>보내는 분 이름(「드림」 자동)<input type="text" data-f="name" value="${esc(d.name)}" maxlength="20"></label><label>번호(바꿀 때만)<input type="text" data-f="phone" value="${esc(d.phone)}" inputmode="tel" maxlength="14"></label><label class="wide">보내는이 주소(바꿀 때만 · M칸에 그대로)<input type="text" data-f="addr" value="${esc(d.addr)}" maxlength="120"></label>${memoBox}${ord ? tailBoxHtml(cd, d) : ''}</div>
                   <button type="button" class="fo-btn sm primary" data-sender="use" data-fo-act="use" data-id="${esc(cd.id)}">이대로 넣기</button><button type="button" class="fo-btn sm" data-sender="skip" data-fo-act="${ord ? 'keep' : 'skip'}" data-id="${esc(cd.id)}">${ord ? '안 바꿈' : '넣지 않음'}</button>`;
        } else if (cd.type === 'fix') {
            acts = `<span class="fo-done">참고 목록에서 연 주문이에요 — 아래에서 고치고 [적용]을 눌러요.</span><button type="button" class="fo-btn sm" data-fix-close="${esc(cd.fix[0])}">닫기</button>`;
        } else if (cd.type === 'sizeup') {
            const Fz = cd.fix && cd.fix.length === 1 ? fixCur(cd) : null, ez = Fz && Fz.es.length === 1 ? Fz.es[0] : null, bz = ez ? boxesOf(ez) : null, boxBtn = ez && cd.okN === 1 && qtyNow(ez) >= 2 ? `<button type="button" class="fo-btn sm" data-boxopen="${esc(cd.id)}">박스별로 다르게</button>` : '';   // #601
            const tz = (() => { const p = cd.fix && cd.fix.length ? st.patch.get(cd.fix[0]) : null; return p && p.tailBy === 'card' && p.tail ? p.tail : ''; })();   // #608: 직접 고치기에서 꼬리를 정해 끝낸 카드
            acts = done ? `<span class="fo-done">${v === 'skip' ? (bz ? '박스별 꼬리 ' + esc(boxText(bz)) : tz ? esc(tz) + ' · 직접 고침' : '넘어감') : `${esc(v)}사이즈로! · 귤 로얄과 ${cd.okN}건`}</span><button type="button" class="fo-btn sm" data-undo="${esc(cd.id)}">바꾸기</button>`
                : (cd.sizes.length ? `<div class="fo-sizes" role="group" aria-label="사이즈 고르기">${cd.sizes.map(z => `<button type="button" class="fo-btn fo-size" data-size="${z}" data-fo-act="size-${z}" data-id="${esc(cd.id)}">${z}</button>`).join('')}</div>` : '') + boxBtn + `<button type="button" class="fo-btn sm" data-choice="skip" data-fo-act="skip" data-id="${esc(cd.id)}">넘어감</button>`;
        } else if (cd.type === 'cashbox' && done && typeof v === 'string' && v.startsWith('norm:')) {   // #900 1-B
            acts = `<span class="fo-done">일반발송 ${v.slice(5).split(',').filter(Boolean).length}건(스토어 주소로)</span><button type="button" class="fo-btn sm" data-undo="${esc(cd.id)}">바꾸기</button>`;
        } else if (cd.type === 'cashbox' && !done) {
            acts = cbxHtml(cd);
        } else if (done) {
            const om = cd.type === 'order' && v === 'send' && st.ordMemo && st.ordMemo.has(cd.id) ? ` · 배송메세지 「${st.ordMemo.get(cd.id) || '기본 문구'}」` : '';
            const lab = ((cd.choices.find(c => c[0] === v) || [])[1] || '확인함') + om + (st.ai.tag.has(cd.id) ? ' · AI: ' + st.ai.tag.get(cd.id) : '');
            const flipBtn = cd.type === 'order' && st.ai.tag.has(cd.id) && (v === 'excl' || v === 'send') ? `<button type="button" class="fo-btn sm${v === 'excl' ? ' primary' : ''}" data-choice="${v === 'excl' ? 'send' : 'excl'}" data-ai-flip="1" data-id="${esc(cd.id)}">${v === 'excl' ? '오늘 발송으로' : '오늘 안 나감으로'}</button>` : '';   // #583-c ③
            acts = `<span class="fo-done">${esc(lab)}</span>${flipBtn}<button type="button" class="fo-btn sm" data-undo="${esc(cd.id)}">바꾸기</button>`;
        } else {
            // #548: 주문 확인 카드에서도 택배사 양식에 들어갈 배송메세지를 고쳐 넣을 수 있다([오늘 발송]을 누를 때만 반영 · 원문과 같으면 종전대로)
            const od = cd.type === 'order' ? st.draft.get(cd.id) : null;
            const ordBox = cd.type === 'order' ? `<div class="fo-edit"><label class="wide">택배사 양식에 들어갈 배송메세지(오늘 발송일 때만 · 비우면 기본 문구)<textarea data-f="memo" rows="2" maxlength="300">${esc(od && od.memo != null ? od.memo : cd.memoPre || '')}</textarea></label></div>` : '';
            acts = (cd.pair && cd.pair.length ? cbxPairHtml(cd) : '') + ordBox + cd.choices.map(([val, lab, pri]) => `<button type="button" class="fo-btn sm${pri ? ' primary' : ''}" data-choice="${esc(val)}" data-fo-act="${esc(val)}" data-id="${esc(cd.id)}">${esc(lab)}</button>`).join('') || '<span class="fo-wait">고친 뒤 [다시 판정]을 눌러야 넘어가요</span>';
        }
        acts = acts.replace(/(<span class="fo-done">)([^<]*)(<\/span>)/g, (m0, a, t, c) => a + doneMark(t) + c);   // #604 끝난 카드의 결과 글
        return `<article class="fo-card" data-id="${esc(cd.id)}" data-fo-card="${kindOf(cd)}"${done ? ' data-fo-done="1"' : ''}${cd.recheck ? ' data-recheck="1"' : ''}${aiDone ? ' data-ai-done="1"' : ''} data-type="${cd.type}" data-state="${done || cd.type === 'fix' ? 'done' : 'open'}"><div class="fo-card-top"><span class="fo-tag" data-k="${cd.recheck ? 'recheck' : cd.type}">${esc(cd.tag)}</span>${memoCard(cd) ? SRC_BADGE : ''}${aiDone ? '<span class="fo-aibadge" data-ai-badge>AI가 처리</span>' : ''}<b>${cd.type === 'line' || cd.type === 'sizeup' ? `<mark class="fo-hl">${esc(cd.title)}</mark>` : esc(cd.title)}</b></div>${done && !aiDone && cd.type !== 'pick' && cd.type !== 'sender-edit' && cd.type !== 'sender-order' && cd.type !== 'fix' ? (sn ? `<div class="fo-card-body">${sn}</div>` : '') : `<div class="fo-card-body">${lines}</div>`}<div class="fo-card-acts">${acts}</div>${showFix ? fixHtml(cd) : ''}</article>`;
    }
    // 다시 그리기 전에, 아직 확정하지 않은 카드의 입력칸 글을 떠 둔다(워커1 관찰: 다른 카드를 누르면 적다 만 글이 사라졌다)
    function saveDrafts() {
        document.querySelectorAll('#fo-cards details.fo-fix').forEach(d => { if (d.dataset.skip) return; const vals = {}; let m0 = null; d.querySelectorAll('[data-x]').forEach(el => { if (el.disabled) return; if (el.dataset.x === 'memo') { if (el.closest('details.fo-fix') !== d || !memoEdited(el)) return; m0 = el.dataset.m0; } vals[el.dataset.x] = el.value; }); if (d.open) st.fixDraft.set(d.dataset.fix, { open: true, vals, ...(m0 != null ? { m0 } : {}) }); else st.fixDraft.delete(d.dataset.fix); });   // #583 ⑦ 적다 만 「직접 고치기」 글
        if (st.skipDraftSave) { st.skipDraftSave = false; return; }   // AI가 입력칸 미리 채움을 넣은 직후에는 화면의 옛 값을 떠 가지 않는다
        document.querySelectorAll('#fo-cards .fo-card[data-state="open"]').forEach(card => {
            const fs = card.querySelectorAll('[data-f]'); if (!fs.length) return;
            const d = {}; fs.forEach(el => { d[el.dataset.f] = el.value; }); st.draft.set(card.dataset.id, d);
        });
    }
    const isAiDone = cd => st.dec.has(cd.id) && st.ai.tag.has(cd.id) && !patchDec(cd);
    // #583 ⑨(대표 10/8): 참고 줄 — 종류 배지 · 손님 메모 원문 형광 · 바뀐 결과(「기본 문구」「2S사이즈로!」) 굵은 인디고 · 누르면 그 주문 카드·메모 줄로
    const INFO_KIND = [[/^메모 줄로 일반발송/, '일반발송', 'hand'], [/^메모 줄로 배송메시지 지정/, '배송메시지', 'hand'], [/^메모 줄 ✓/, '확인완료', 'hand'], [/^메모 줄 ⚠/, '확인 필요', 'warn'], [/^메모 줄 ✕/, '주문 없음', 'warn'], [/^메모 줄로 보내는이 지정/, '보내는이', 'plain'], [/^오늘 (?:발송|안 나감)으로 바꿈|^오늘 발송 제외\(사람\)|^박스 [\d·]+ 다음 발송\(사람\)|^박스별 받는 분\(사람\)|^받는 분 바꿈\(사람\)/, '사람이 바꿈', 'hand'], [/^꼬리 (?:지정|뗌)\(사람\)/, '사이즈·과수', 'size'], [/^AI가|^배송메세지를 기본 문구로/, '배송메세지', 'memo'], [/^사이즈 지정 대상 아님|^사이즈를 붙일|^건수 다름/, '사이즈 확인', 'warn'], [/사이즈 지정/, '사이즈', 'size'], [/^오늘 안 나감/, '오늘 안 나감', 'warn'], [/^주문 없음/, '주문 없음', 'warn'], [/^취소됐을 수 있어요/, '확인 필요', 'warn'], [/^입력삭제 · 현금파일 미확인/, '현금파일 미확인', 'warn'], [/개별발송|입력삭제/, '개별발송', 'indiv'], [/^요일 풀이/, '요일', 'plain'], [/현금파일/, '현금파일', 'plain'], [/받는 분 번호/, '메모 줄', 'plain']];
    // #604(대표 10/9 「메모 원문 강조 → 수정 강조 · 다른 배송메모처럼」): 확인 카드도 참고 줄과 같은 꼴 — 원문(손님 메모·직원 메모 줄) = 형광(mark.fo-hl) · 바뀌는 결과 = 굵게(b.fo-em). 글자는 바꾸지 않고 태그만 씌운다
    const SRC_KEYS = new Set(['손님 메모', '직원 메모 줄', '원래 적은 줄', '메모 줄', '메모함 줄']);
    const textMark = h => h.replace(/「([^」]*)」 → 「([^」]*)」/g, '「<mark class="fo-hl">$1</mark>」 → 「<b class="fo-em">$2</b>」').replace(/→ 「([^」<]*)」/g, '→ 「<b class="fo-em">$1</b>」').replace(/(손님 메모|메모 줄) 「([^」<]*)」/g, '$1 「<mark class="fo-hl">$2</mark>」');
    const lineMark = (k, t) => (SRC_KEYS.has(k) && t && t !== '(없음)' ? `<mark class="fo-hl">${esc(t)}</mark>` : k === '클코가 고친 줄' ? `<b class="fo-em">${esc(t)}</b>` : k === '이유' ? `<span class="fo-why">${textMark(esc(t))}</span>` : textMark(esc(t)));   // #606(대표 10/9 「이유 줄도 빨강」): 카드를 띄운 이유 글은 빨강
    const doneMark = t => t.replace(/「([^」]*)」/g, '「<b class="fo-em">$1</b>」').replace(/((?:2S|2L|S|M|L)사이즈로!|\d+(?:~\d+)?과로!|박스별 꼬리 [^·]+|보내는이 [^·]+?(?= ·|$)|오늘 발송|오늘 안 나감|제외)/g, x => (/fo-em/.test(x) ? x : '<b class="fo-em">' + x + '</b>'));
    const SRC_BADGE = '<span class="fo-isrc" data-src="memo" title="직원이 메모 칸에 적은 줄에서 나온 것이에요">메모</span>';
    const memoCard = cd => (cd.type === 'line' || cd.type === 'sizeup' || /^l[a-z]+:/.test(String(cd.id))) && cd.tag !== '메모 줄';   // 머리 알약이 이미 「메모 줄」이면 겹쳐 붙이지 않는다
    function infoHtml(it, i) {
        const t = typeof it === 'string' ? it : it.t, go = typeof it === 'object' && ((it.keys && it.keys.length) || it.line != null || !!it.card || it.shipLine != null);
        const kd = INFO_KIND.find(k => k[0].test(t)), body = t;   // 글은 줄이지 않는다(배지는 덧붙임)
        let h = esc(body).replace(/손님 메모 「([^」]*)」/g, '손님 메모 <mark class="fo-hl">$1</mark>').replace(/→ 「([^」]*)」/g, '→ <b class="fo-em">$1</b>').replace(/에 「([^」]*)」/g, '에 <b class="fo-em">$1</b>');
        // #603(대표 10/9): 직원 메모 줄에서 온 참고 줄도 같은 꼴 — 메모 줄 원문 = 형광 · 결과 = 굵게
        h = h.replace(/메모 줄 요청일 [^\s<]+/g, x => '<mark class="fo-hl">' + x + '</mark>').replace(/메모 줄 「([^」]*)」/g, '메모 줄 <mark class="fo-hl">$1</mark>')
            .replace(/^(메모 줄 [✓⚠✕] [^:]+: )(.+?)( → )/, '$1<mark class="fo-hl">$2</mark>$3')   // #869
            .replace(/^(메모 줄(?:\(업그레이드\))?로 (?:박스별 사이즈|사이즈 지정|보내는이 지정|배송메시지 지정): )(.+?)( → )/, '$1<mark class="fo-hl">$2</mark>$3')
            .replace(/^(메모 줄로 일반발송: )(.+?)( → )/, '$1<mark class="fo-hl">$2</mark>$3')
            .replace(/( → 귤 로얄과 (?:\d+줄 )?)([^<]+)$/, '$1<b class="fo-em">$2</b>')
            .replace(/^(건수 다름: )(.+?)( — )/, '$1<mark class="fo-hl">$2</mark>$3')
            .replace(/^(주문 없음: |취소됐을 수 있어요 · 확인 필요: |사이즈를 붙일 귤 로얄과 주문이 없어요: )(.+?)(?= \(받는 분 번호|$)/, '$1<mark class="fo-hl">$2</mark>');
        const fromMemo = (typeof it === 'object' && it.line != null) || /메모 줄/.test(t) || /^받는 분 번호로 적은 줄/.test(t);   // #611(대표 10/10): 직원이 메모 칸에 적은 줄에서 나온 참고 줄 — 손님 메모에서 온 줄과 구분
        const badge = (kd ? `<span class="fo-ibadge" data-k="${kd[2]}">${kd[1]}</span>` : '') + (fromMemo ? SRC_BADGE : '');
        return `<li data-info="${i}"${kd ? ` data-info-kind="${kd[2]}"` : ''}${fromMemo ? ' data-info-src="memo"' : ''}>${badge}<span class="fo-itext">${h}</span>${typeof it === 'object' && it.omNorm ? `<button type="button" class="fo-btn sm fo-igo" data-info-omnorm="${i}">${it.omNorm.on ? '입력삭제로 되돌리기' : '다시 일반발송'}</button>` : ''}${typeof it === 'object' && it.flip && it.keys && it.keys.length ? `<button type="button" class="fo-btn sm fo-igo fo-iflip" data-info-flip="${i}">${it.flip === 'send' ? '오늘 발송으로' : '오늘 발송 제외'}</button>` : ''}${go ? `<button type="button" class="fo-btn sm fo-igo" data-info-go="${i}">${typeof it === 'object' && it.card ? '카드 보기' : typeof it === 'object' && it.keys && it.keys.length ? '고치기' : '줄 보기'}</button>` : ''}</li>`;
    }
    function renderReview() {
        const peek = anchorLive() ? null : anchorPeek();   // #583-j
        saveDrafts();
        const s = S(), m = s.merged;
        const n = m.length, indiv = m.filter(e => e.individual).length, excl = m.filter(e => !e.individual && e.excluded).length;
        const cashRows = st.cash && st.cash.ok ? cashLive().length : 0;
        $('fo-review').hidden = false; syncAi(); syncChat();
        $('fo-sum').innerHTML = `<span>기준 발송일 <b>${esc(dateLabel(s.shipDate))}</b></span><span>주문 <b>${n}</b>건</span><span>택배사 양식 <b>${n - indiv - excl}</b>건</span><span>입력삭제 <b>${indiv}</b>건</span><span>오늘 안 나감 <b>${excl}</b>건</span><span>현금파일 <b>${cashRows}</b>행</span><span id="fo-jeju">제주도 배송 <b>${esc(jejuText())}</b></span>${st.loadedAt ? `<span>주문 불러온 시각 <b>${hm(st.loadedAt)}</b></span>` : ''}`;
        {   // #603(대표 10/9 「여기서 보내야 할 것을 안 보내는 경우가 많다」): 기본으로 펼쳐 두고(접으면 이 화면 동안 기억) · 「오늘 안 나감」 → 배송메세지 → 사이즈 → 그 밖 순(같은 종류 안은 종전 순) · data-info 는 st.info 의 원래 자리 그대로
          const cur = $('fo-info').querySelector('details'); if (cur) st.infoClosed = !cur.open;
          if (st.infoBase) st.info = st.infoBase.concat(memoInfo(), shipMemoInfo(), omNormInfo());   // #869
          const rank = it => { const t = typeof it === 'string' ? it : it.t, kd = INFO_KIND.find(k => k[0].test(t)); return /^오늘 안 나감|^오늘 발송 제외\(사람\)/.test(t) ? 0 : kd && kd[2] === 'memo' ? 1 : kd && (kd[2] === 'size' || kd[1] === '사이즈 확인') ? 2 : 3; };
          const order = st.info.map((it, i) => [rank(it), i]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
          $('fo-info').innerHTML = st.info.length ? `<details${st.infoClosed ? '' : ' open'}><summary>참고 ${st.info.length}건 (확인만 하면 돼요 · 줄을 누르면 그 주문·메모 줄로 가요 · 여기를 누르면 접혀요)</summary><ul>${order.map(([, i]) => infoHtml(st.info[i], i)).join('')}</ul></details>` : ''; }
        const open = pending(), ordOpen = open.filter(cd => cd.type === 'order' && !cd.recheck).length;   /* #1186 「메모 재확인」 카드는 일괄 단추가 안 닫는다(1831행과 같은 기준) */
        const aiDoneN = st.cards.filter(isAiDone).length, total = st.cards.filter(cd => cd.type !== 'fix').length;
        const head = total || st.cards.length ? `<div class="fo-cards-head"><h3>확인할 것 <b>${open.length}</b>건 <small>/ 전체 ${total}건${aiDoneN ? ` · AI 처리 ${aiDoneN}건` : ''}</small></h3>${ordOpen > 1 ? `<button type="button" class="fo-btn sm" data-bulk="send">남은 주문 확인 ${ordOpen}건 모두 오늘 발송</button>` : ''}</div>` : '<p class="fo-empty">확인할 것이 없어요. 바로 파일을 만들 수 있어요.</p>';
        // #517: 카드가 많을 때(설날 실파일 = 100장 안팎) 종류별로 걸러 본다 — 남은 건수가 있는 종류만 칩으로
        const kinds = {}; open.forEach(cd => { const k = cd.tag; kinds[k] = (kinds[k] || 0) + 1; });
        if (st.kindFilter && !(st.kindFilter === '@ai' ? aiDoneN : kinds[st.kindFilter])) st.kindFilter = '';
        const chips = Object.keys(kinds).length > 1 || aiDoneN ? `<div class="fo-kinds" role="group" aria-label="종류별로 보기"><button type="button" class="fo-kind${st.kindFilter ? '' : ' on'}" data-kind="">전체 ${open.length}</button>${Object.entries(kinds).map(([k, n]) => `<button type="button" class="fo-kind${k === '메모 재확인' ? ' recheck' : ''}${st.kindFilter === k ? ' on' : ''}" data-kind="${esc(k)}">${esc(k)} ${n}</button>`).join('')}${aiDoneN ? `<button type="button" class="fo-kind ai${st.kindFilter === '@ai' ? ' on' : ''}" data-kind="@ai">AI 처리 ${aiDoneN}</button>` : ''}</div>` : '';   // #583 ①: AI가 닫은 카드만 모아 보기
        const order = cd => (closed(cd) ? 1 : 0);
        const shown = st.cards.filter(cd => !st.kindFilter || (st.kindFilter === '@ai' ? isAiDone(cd) : cd.tag === st.kindFilter && !closed(cd)));
        $('fo-cards').innerHTML = head + chips + shown.slice().sort((a, b) => order(a) - order(b)).map(cardHtml).join('');
        { const mb = $('fo-ai-miss'), miss = st.cards.filter(cd => cd.type === 'ai-miss'), left = miss.filter(cd => !closed(cd)).length;   // #583-f
          mb.hidden = !miss.length;
          mb.innerHTML = miss.length ? `<b>${st.ai.off ? `AI 읽기가 꺼져 있어 손님 메모 ${miss.length}건을 사람이 확인해야 해요` : `AI가 메모 ${miss.length}건을 읽지 못했어요`}</b><span>${left ? `아래 「메모 확인」 카드 ${left}건을 정하거나 AI에게 다시 읽혀 주세요.` : '카드는 모두 정했어요 · AI에게 다시 읽힐 수도 있어요.'}</span><span class="fo-aimiss-acts"><button type="button" class="fo-btn sm primary" data-ai-retry="1">AI에게 다시 읽기</button>${left > 1 ? (st.missAsk ? `<span class="fo-aimiss-ask" data-miss-ask="1">${left}건을 손님 글 그대로 둡니다</span><button type="button" class="fo-btn sm" data-miss-keep-yes="1">그대로 두기</button><button type="button" class="fo-btn sm" data-miss-keep-no="1">취소</button>` : `<button type="button" class="fo-btn sm" data-miss-keep="1">남은 ${left}건 모두 그대로 두기</button>`) : ''}</span>` : '';
          if (left < 2) st.missAsk = false; }
        renderMemoGut();
        syncMake();
        if (FD.open) findDraw();   // #583-h
        if (anchorLive()) anchorApply(st.anchor, true); else if (peek) anchorApply(peek, false);   // #583-j: 조작하던 카드(없으면 보던 카드)를 같은 자리에
        floatSync();
        if (OP.open) { if (optBtn()) { optBtn().setAttribute('aria-expanded', 'true'); optPlace(); } else optClose(false); }   // #583-g1: 카드가 다시 그려져도 목록 창은 그대로
    }
    function syncMake() {
        setTimeout(floatSync, 0);   // #583-j: [파일 만들기]가 켜지고 꺼질 때 떠 있는 버튼도 맞춘다
        if (!st.built || st.phase === 'input' || st.phase === 'loading') return;
        const left = pending().length, btn = $('fo-make');
        btn.disabled = st.busy || left > 0 || !!st.stale || !st.judged || st.ai.running;
        if (!$('fo-make-msg').classList.contains('err')) $('fo-make-msg').textContent = st.stale || !st.judged ? '위의 [다시 판정]을 먼저 눌러 주세요.' : left ? `확인할 것이 ${left}건 남았어요.` : '';
    }
    function decide(id, v) {
        saveDrafts(); const prev = st.dec.get(id); st.draft.delete(id); st.ai.tag.delete(id);   // #583: 사람이 정하거나 [바꾸기]한 카드는 더는 「AI가 처리」가 아니다
        if (v === undefined) { st.dec.delete(id); if (prev && typeof prev === 'object' && prev.use) st.draft.set(id, prev); if (st.ordMemo && st.ordMemo.has(id)) st.draft.set(id, { memo: st.ordMemo.get(id) }); }   // [바꾸기] = 앞서 넣은 값에서 이어 고친다
        else st.dec.set(id, v);
        st.out = null; $('fo-result').hidden = true; clearMsg(); applyOrderDecisions(); if (v === undefined) resetOrder(id); renderSummaryOnly();
    }
    function resetOrder(id) {   // 결정을 되돌리면 v2 판정값으로
        if (!/^(ord|split):/.test(id)) return;
        const cd = st.cards.find(c => c.id === id); if (!cd) return;
        const byKey = new Map(S().merged.map(x => [keyOf(x), x]));
        keysOf(cd).forEach(k => { const e = byKey.get(k); if (!e) return; const other = otherDec(cd, k); e.excluded = other === 'excl'; e.userTouched = !!other; });
    }
    function renderSummaryOnly() { buildCards(); applyOrderDecisions(); renderReview(); }
    // #583-j(대표 실물 10/8 「적용하면 밑으로 가 버려 다시 올려야 한다 → 작업하던 칸으로」): 카드를 조작해 목록이 다시 그려질 때 그 카드를 화면의 같은 자리에 둔다.
    //   누를 때 그 카드의 화면 안 높이를 적어 두고(st.anchor), 다시 그린 뒤 같은 카드(같은 주문)를 찾아 그 높이로 맞춘다. 눌러서 끝난(열림 → 닫힘) 카드는 아래로 내려가므로 바로 다음 카드를 그 자리에 둔다.
    //   파일을 다시 만드는 동안(적용 → 다시 만들기)에도 유지한다 — 결과 파일 쪽으로 화면을 끌고 가지 않는다. 카드 밖을 누르거나 손으로 화면을 움직이면 그만둔다.
    st.anchor = null; const ANCHOR_MS = 20000;
    const ANCHOR_ATTRS = ['data-fix-apply', 'data-fix-undo', 'data-flip', 'data-tailset', 'data-choice', 'data-undo', 'data-size', 'data-memo', 'data-sender', 'data-optbtn', 'data-unpatch-card', 'data-fix-close', 'data-ai-flip'];
    const cardKeys = id => { const cd = st.cards.find(c => c.id === id); return cd ? (cd.fix || keysOf(cd)) : []; };
    const foScroller = () => document.querySelector('#fo-panel .fo-body');
    function anchorSet(card, btn) {
        if (!card) { st.anchor = null; return; }
        const nx = card.nextElementSibling, at = btn ? ANCHOR_ATTRS.find(a => btn.hasAttribute(a)) : '';
        st.anchor = { id: card.dataset.id, keys: cardKeys(card.dataset.id), top: card.getBoundingClientRect().top, wasOpen: card.dataset.state === 'open', nextId: nx && nx.classList.contains('fo-card') ? nx.dataset.id : '', attr: at || '', val: at ? btn.getAttribute(at) : '', t: Date.now() };
    }
    function anchorApply(a, focus) {
        if (!a) return false; const sc = foScroller(), all = [...document.querySelectorAll('#fo-cards .fo-card')]; if (!sc || !all.length) return false;
        const byId = id => (id ? all.find(c => c.dataset.id === id) : null);
        let el = byId(a.id) || all.find(c => cardKeys(c.dataset.id).some(k => a.keys.includes(k))), moved = false;
        if (!el || (a.wasOpen && el.dataset.state !== 'open')) { const nx = byId(a.nextId); if (nx) { el = nx; moved = true; a.id = nx.dataset.id; a.keys = cardKeys(a.id); a.wasOpen = nx.dataset.state === 'open'; a.attr = ''; const n2 = nx.nextElementSibling; a.nextId = n2 && n2.classList.contains('fo-card') ? n2.dataset.id : ''; } }
        if (!el) return false;
        a.wasOpen = el.dataset.state === 'open';
        sc.scrollTop += el.getBoundingClientRect().top - a.top;
        if (focus && !(document.activeElement && document.activeElement !== document.body && document.contains(document.activeElement) && document.activeElement.closest('#fo-panel'))) {
            const same = a.attr ? [...el.querySelectorAll('[' + a.attr + ']')].find(x => x.getAttribute(a.attr) === a.val && !x.disabled) : null;
            const t = same || (moved ? el.querySelector('[data-fo-act]') : null) || el.querySelector('.fo-fix[open] [data-x]:not([disabled]):not([type="hidden"])') || el.querySelector('button:not([disabled])');
            if (t) t.focus({ preventScroll: true });
        }
        return true;
    }
    const anchorLive = () => { const a = st.anchor; if (a && Date.now() - a.t > ANCHOR_MS) st.anchor = null; return st.anchor; };
    // 조작한 카드가 없을 때(AI 결과 도착 · 다시 판정)에도 보던 자리가 튀지 않게: 화면 맨 위에 걸친 카드를 잠깐 기준으로 삼는다
    function anchorPeek() {
        const sc = foScroller(); if (!sc || sc.scrollTop <= 0) return null; const top0 = sc.getBoundingClientRect().top;
        const c = [...document.querySelectorAll('#fo-cards .fo-card')].find(x => x.getBoundingClientRect().bottom > top0 + 8); if (!c) return null;
        return { id: c.dataset.id, keys: cardKeys(c.dataset.id), top: c.getBoundingClientRect().top, wasOpen: c.dataset.state === 'open', nextId: (c.nextElementSibling && c.nextElementSibling.classList.contains('fo-card') ? c.nextElementSibling.dataset.id : ''), attr: '', val: '', t: Date.now() };
    }
    document.addEventListener('pointerdown', e => { if (st.anchor && !(e.target.closest && e.target.closest('#fo-cards .fo-card'))) st.anchor = null; }, true);
    // 떠 있는 버튼: 한 화면 넘게 내려가면 「↑ 맨 위」(#600: 대화 칸이 있을 때는 위쪽 200px 안에서 「↓ 맨 아래」 · 그 아래에서 「↑ 맨 위」 — 버튼 하나가 바뀐다) · 아직 안 정한 카드가 있으면 「다음 확인 (N) →」(지금 보는 곳 다음 카드로 · 끝까지 가면 처음부터) · 다 정했으면 「확인 끝 · 파일 만들기」
    const FL = { back: null, timer: 0, up: 0, right: null }, FLOAT_NEAR = 200;
    const smoothOk = () => !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const scrollToY = (sc, y) => { if (typeof sc.scrollTo === 'function') sc.scrollTo({ top: Math.max(0, y), behavior: smoothOk() ? 'smooth' : 'auto' }); else sc.scrollTop = Math.max(0, y); };
    function floatSync() {
        const fl = $('fo-float'), sc = foScroller(); if (!fl || !sc) return;
        const rev = st.judged && (st.phase === 'review' || st.phase === 'result') && !$('fo-review').hidden, left = rev ? pending().length : 0, mk = $('fo-make');
        const top = $('fo-top'), nx = $('fo-next'), bk = $('fo-back');
        {   // #600
            const chat = $('fo-chat'), hasChat = !!chat && !chat.hidden, max = sc.scrollHeight - sc.clientHeight, y = sc.scrollTop;
            const mode = hasChat && max >= 2 * FLOAT_NEAR ? (y < FLOAT_NEAR ? 'bottom' : 'top') : (y > sc.clientHeight ? 'top' : '');
            top.hidden = !mode;
            if (mode && top.dataset.mode !== mode) { top.dataset.mode = mode; top.textContent = mode === 'bottom' ? '↓ 맨 아래' : '↑ 맨 위'; top.setAttribute('aria-label', mode === 'bottom' ? '맨 아래로' : '맨 위로'); }
        }
        if (rev && left > 0) { nx.hidden = false; nx.dataset.mode = 'next'; nx.textContent = '다음 확인 (' + left + ') →'; }
        else if (rev && st.phase === 'review' && st.cards.length && mk && !mk.disabled) { nx.hidden = false; nx.dataset.mode = 'make'; nx.textContent = '확인 끝 · 파일 만들기'; }
        else nx.hidden = true;
        bk.hidden = !FL.back;
        fl.hidden = top.hidden && nx.hidden && bk.hidden;
        floatPlace();
    }
    // #600 떠 있는 묶음의 자리 — 종전 자리(CSS bottom)에서 얼마나 올릴지(px)만 정한다.
    //   ① 폰 자판이 올라와 보이는 화면(visualViewport)이 창 아래 끝보다 위에서 끝나면 그만큼 ② 대화 입력 칸(.fo-compose)이 보이면 그 칸 바로 위(겹침 0 · 오른쪽 끝선 맞춤)
    //   m = { def 종전 bottom · flH 묶음 높이 · boxBottom · scTop · scBottom(스크롤 칸) · vvBottom(보이는 화면 아래 끝) · compTop · compBottom(입력 칸 · 없으면 null) } — 전부 화면 좌표
    function floatCalc(m) {
        const kb = Math.max(0, m.boxBottom - m.vvBottom), visBottom = Math.min(m.scBottom, m.vvBottom);
        let bottom = m.def + kb, onComp = false;
        if (m.compTop != null && m.compTop < visBottom && m.compBottom > m.scTop) {   // 입력 칸이 보인다
            const need = m.boxBottom - m.compTop + 8, room = m.boxBottom - m.scTop - m.flH - 8;   // room = 스크롤 칸 맨 위를 넘지 않는 한도
            if (need <= room) { onComp = true; if (need > bottom) bottom = need; }
        }
        return { up: Math.round(bottom - m.def), onComp };
    }
    function floatPlace() {
        const fl = $('fo-float'), sc = foScroller(); if (!fl || !sc || fl.hidden) return;
        const box = fl.parentElement.getBoundingClientRect(), fr = fl.getBoundingClientRect(), scR = sc.getBoundingClientRect(), vv = window.visualViewport;
        const cp = document.querySelector('#fo-chat:not([hidden]) .fo-compose'), cr = cp ? cp.getBoundingClientRect() : null;
        const vvBottom = vv && vv.height > 0 ? (vv.offsetTop || 0) + vv.height : Infinity;   // visualViewport 없는 브라우저 = 종전
        const r = floatCalc({ def: box.bottom - fr.bottom - (FL.up || 0), flH: fr.height, boxBottom: box.bottom, scTop: scR.top, scBottom: scR.bottom, vvBottom, compTop: cr ? cr.top : null, compBottom: cr ? cr.bottom : null });
        const right = r.onComp && r.up > 0 ? Math.max(0, Math.round(box.right - cr.right)) : null;
        if (r.up !== (FL.up || 0)) { FL.up = r.up; fl.style.setProperty('--fo-float-up', r.up + 'px'); }
        if (right !== FL.right) { FL.right = right; if (right == null) fl.style.removeProperty('right'); else fl.style.right = right + 'px'; }
    }
    function floatBottom() {   // 「↓ 맨 아래」 = 대화 입력 칸이 있는 맨 아래로
        const sc = foScroller(); if (!sc) return; st.anchor = null;
        scrollToY(sc, sc.scrollHeight); floatSync();
    }
    function floatTop() {
        const sc = foScroller(); if (!sc) return; st.anchor = null;
        FL.back = { y: sc.scrollTop }; clearTimeout(FL.timer); FL.timer = setTimeout(() => { FL.back = null; floatSync(); }, 5000);
        scrollToY(sc, 0); floatSync();
    }
    function floatBack() { const sc = foScroller(); if (!sc || !FL.back) return; const y = FL.back.y; FL.back = null; clearTimeout(FL.timer); scrollToY(sc, y); floatSync(); }
    function floatNext() {
        const sc = foScroller(), nx = $('fo-next'); if (!sc) return; st.anchor = null;
        if (nx.dataset.mode === 'make') { const mk = $('fo-make'); mk.scrollIntoView({ block: 'center', behavior: smoothOk() ? 'smooth' : 'auto' }); mk.focus({ preventScroll: true }); return; }
        if (st.kindFilter) { st.kindFilter = ''; renderReview(); }
        const open = [...document.querySelectorAll('#fo-cards .fo-card[data-state="open"]')]; if (!open.length) return;
        const t0 = sc.getBoundingClientRect().top, c = open.find(x => x.getBoundingClientRect().top > t0 + 24) || open[0];
        scrollToY(sc, sc.scrollTop + c.getBoundingClientRect().top - t0 - 12);
        document.querySelectorAll('#fo-cards .fo-card.fo-flash').forEach(x => x.classList.remove('fo-flash'));
        c.classList.add('fo-flash'); setTimeout(() => c.classList.remove('fo-flash'), 1800);
        const b = c.querySelector('[data-fo-act], .fo-edit input, .fo-edit textarea, button:not([disabled])'); if (b) b.focus({ preventScroll: true });
    }
    ['wheel', 'touchmove'].forEach(ev => document.addEventListener(ev, e => { if (st.anchor && e.target.closest && e.target.closest('#fo-panel')) st.anchor = null; }, { passive: true, capture: true }));
    function onCardClick(e) {
        if (st.busy || !st.judged) return;   // 판정이 실패한 뒤 남은 카드는 [다시 판정] 전까지 누를 수 없다 · #520: AI가 읽는 동안에도 카드는 누를 수 있다(사람이 정한 카드는 AI가 덮지 않는다)
        const b = e.target.closest('button'); if (!b) return;
        anchorSet(b.closest('.fo-card'), b);   // #583-j
        if (b.classList.contains('fo-kind')) { st.kindFilter = b.dataset.kind || ''; return renderReview(); }
        if (b.dataset.choice === 'apply' && /^lrecv:/.test(b.dataset.id)) return applyRecv(b.dataset.id);
        if (b.dataset.size) return decide(b.dataset.id, b.dataset.size);   // #583 ⑥
        if ((b.dataset.choice === 'orig' || b.dataset.choice === 'drop') && /^lfix:/.test(b.dataset.id)) return lineFixBack(b.dataset.id, b.dataset.choice);   // #583 ⑤
        if (b.dataset.optbtn) return OP.open && OP.id === b.dataset.optbtn ? optClose(true) : optOpen(b);   // #583-g1
        if (b.dataset.boptbtn) return OP.open && OP.id === b.dataset.boptbtn ? optClose(true) : optOpen(b);   // #611 박스 줄의 옵션명
        if ('boxset' in b.dataset) return boxClick(b);   // #601
        if (b.dataset.boxopen) { const d = b.closest('.fo-card').querySelector('details.fo-fix'); if (d) { d.open = true; const t = d.querySelector('[data-boxes] [data-boxset]'); if (t) t.focus({ preventScroll: true }); (d.querySelector('[data-boxes]') || d).scrollIntoView({ block: 'nearest' }); } return; }   // #611: 박스 줄은 처음부터 펼쳐져 있다(토글 없음)
        if ('tailset' in b.dataset) { const fx = b.closest('.fo-fix'), ti = fx && fx.querySelector('[data-x="tail"]'); if (ti && !ti.disabled) { ti.value = b.dataset.tailset; tailSync(fx); boxAll(fx); } return; }   // #583-g2
        if (b.dataset.flip) return onFlipClick(b);   // #583-c
        if (b.dataset.fixApply) return fixApply(b.dataset.fixApply, b);
        if (b.dataset.fixUndo) return fixUndo(b.dataset.fixUndo);
        if (b.dataset.fixClose) { fixFold().delete('fix:' + b.dataset.fixClose); st.fixOpen.delete(b.dataset.fixClose); return renderSummaryOnly(); }
        if (b.dataset.choice) { const ocd = st.cards.find(c => c.id === b.dataset.id); if (ocd && ocd.type === 'order') { const el = b.closest('.fo-card').querySelector('[data-f="memo"]'), val = el ? String(el.value || '').replace(/\r/g, '').trim() : null; st.ordMemo = st.ordMemo || new Map(); if (b.dataset.choice === 'send' && val != null && val !== (ocd.memoOrig || '')) st.ordMemo.set(ocd.id, val); else st.ordMemo.delete(ocd.id); } }
        if (b.dataset.choice) return decide(b.dataset.id, b.dataset.choice);
        if (b.dataset.undo) return decide(b.dataset.undo, undefined);
        if (b.dataset.unpatchCard) return unpatchCard(b.dataset.unpatchCard);
        if (b.dataset.bulk === 'send') {   /* #1186 재확인 카드는 남김 · 카드 배송메세지 칸에 고친 글은 낱개 [오늘 발송]과 같게 읽음 */
            st.ordMemo = st.ordMemo || new Map();
            pending().filter(cd => cd.type === 'order' && !cd.recheck).forEach(cd => {
                const btn = Array.from(document.querySelectorAll('.fo-card [data-choice="send"]')).find(x => x.dataset.id === cd.id), card = btn && btn.closest('.fo-card'), el = card && card.querySelector('[data-f="memo"]'), val = el ? String(el.value || '').replace(/\r/g, '').trim() : null;
                if (val != null && val !== (cd.memoOrig || '')) st.ordMemo.set(cd.id, val); else if (el) st.ordMemo.delete(cd.id);
                st.dec.set(cd.id, 'send');
            });
            st.out = null; $('fo-result').hidden = true; return renderSummaryOnly(); }
        if (b.dataset.memo) {
            if (b.dataset.memo === 'keep') return decide(b.dataset.id, { use: false });
            const el = b.closest('.fo-card').querySelector('[data-f="memo"]');
            const tl = b.closest('.fo-card').querySelector('[data-f="tail"]');
            return decide(b.dataset.id, { use: true, memo: String((el && el.value) || '').replace(/\r/g, '').trim(), ...(tl && tl.value.trim() ? { tail: tl.value.trim() } : {}) });
        }
        if (b.dataset.sender) {
            const card = b.closest('.fo-card'), get = f => (card.querySelector(`[data-f="${f}"]`).value || '').trim();
            if (b.dataset.sender === 'skip') return decide(b.dataset.id, { use: false });
            const name = get('name'); if (!name) { card.querySelector('[data-f="name"]').focus(); return; }
            const memoEl = card.querySelector('[data-f="memo"]'), tailEl = card.querySelector('[data-f="tail"]');
            return decide(b.dataset.id, { use: true, name, phone: get('phone'), addr: get('addr'), ...(memoEl ? { memo: String(memoEl.value || '').replace(/\r/g, '').trim() } : {}), ...(tailEl && tailEl.value.trim() ? { tail: tailEl.value.trim() } : {}) });
        }
    }
    // 말로 정한 카드의 [바꾸기]: 그 카드가 묻던 것에 해당하는 말만 되돌린다(제외를 되돌리면 엔진 판정값으로 돌아가야 하므로 다시 판정)
    async function unpatchCard(id) {
        const cd = st.cards.find(c => c.id === id); if (!cd) return;
        const drop = cd.type === 'order' || cd.type === 'split' ? ['excl'] : cd.type === 'sender-order' ? ['sender', 'memo', 'tail'] : ['memo', 'tail'];
        keysOf(cd).forEach(k => { const p = Object.assign({}, st.patch.get(k) || {}); drop.forEach(f => delete p[f]); if (Object.keys(p).length) st.patch.set(k, p); else st.patch.delete(k); });
        st.dec.delete(id);   // 앞서 카드에서 눌러 둔 결정도 함께 풀어 다시 묻는다
        const had = st.phase === 'result' && st.files.length > 0;
        st.out = null; st.files = []; $('fo-result').hidden = true; clearMsg();
        if (drop[0] === 'excl') { for (let i = 0; i < 1200 && st.ai.running; i++) await sleep(500); await run(judge); } else renderSummaryOnly();
        syncChat(); if (had) await remake();
    }
    function onCardChange(e) { if (e.target.closest('select[data-pick]')) anchorSet(e.target.closest('.fo-card'), null);   // #583-j
        const ti = e.target.closest('input[data-x="tail"]'); if (ti) { ti.value = tailNorm(ti.value); return tailSync(ti.closest('.fo-fix')); }   // #583-g2: 칸을 떠날 때 꼴을 맞춘다(「2s」 → 「2S사이즈로!」 · 「15」 → 「15과로!」)
        const sel = e.target.closest('select[data-pick]'); if (sel && !st.busy && st.judged) decide(sel.dataset.pick, sel.value || undefined); }

    // ── ④ 파일 만들기 ───────────────────────────────────────────────────────
    async function make() {
        clearMsg();
        st.out = null; st.files = []; $('fo-result').hidden = true;
        dayGuard();
        if (st.stale || !st.judged) throw new Error('내용이 바뀌었어요. [다시 판정]을 먼저 눌러 주세요.');
        if (pending().length) throw new Error('확인할 것이 남아 있어요.');
        const w = W(), orig = w.XLSX.writeFile; let wb;
        w.XLSX.writeFile = () => { };                                  // v2가 직접 저장하지 못하게 — 워크북만 받는다
        try { wb = await IVT().download(); } finally { w.XLSX.writeFile = orig; }
        if (sessionLost()) throw new Error('로그인이 풀렸어요.');
        if (!wb) throw new Error((D().getElementById('msg-dl').textContent || '내보낼 주문이 없어요.').replace(/^⚠\uFE0F?\s*/, ''));
        const s = S(), list = s.merged.filter(goingOut), ws1 = wb.Sheets.Sheet1;   // download 뒤에 계산(쿠팡 취소 재확인이 목록을 바꿀 수 있다)
        const rows1 = ws1 && ws1['!ref'] ? w.XLSX.utils.decode_range(ws1['!ref']).e.r : 0;
        if (rows1 !== list.length) throw new Error(`택배사 양식 행 수가 맞지 않아요(시트 ${rows1}행 / 주문 ${list.length}건). 다시 판정해 주세요.`);
        const program = list.map((e, i) => ({ key: keyOf(e), cells: 'ABCDEFGHIJK'.split('').map(col => { const x = ws1[col + (i + 2)]; return x ? { v: x.v == null ? '' : x.v, s: x.s, t: x.t } : { v: '' }; }) }));
        // #511: 보내는이 카드에서 사람이 고쳐 넣은 배송메세지(원문과 다를 때만) — 색 표시는 보통 칸 서식으로(사람이 처리한 칸). 비웠으면 core 가 기본 문구를 넣는다.
        //   #516: 배송메세지 카드에서 정한 글 · 요청 글뿐이라 자동으로 기본 문구가 되는 주문(st.memoAuto)도 여기서 덮는다.
        list.forEach((e, i) => {
            const k = keyOf(e), orig = String(e.conv['배송메세지'] || '').replace(/\r/g, '').trim();
            const put = text => { if (text !== orig) program[i].cells[9] = { v: text, t: 's', s: program[i].cells[3].s }; };
            { const so = shipOutcome(k); if (so) { if (String(program[i].cells[9].v == null ? '' : program[i].cells[9].v) !== so.text) program[i].cells[9] = { v: so.text, t: 's', s: program[i].cells[3].s }; return; } }   // #955 메모함 배송메모(지금 칸 값과 비교 · 오늘 줄이 비운 칸도 채움)
            const oid = st.ordCard && st.ordCard.get(k);   // #548 주문 확인 카드에서 고쳐 넣은 배송메세지([오늘 발송]으로 정한 것만)
            if (oid && st.ordMemo && st.ordMemo.has(oid) && st.dec.get(oid) === 'send') { put(st.ordMemo.get(oid)); return; }
            { const mid = st.missCard && st.missCard.get(k); if (mid && st.dec.get(mid) === 'def') { put(''); return; } }   // #583-f 「메모 확인」 카드에서 [기본 문구로]
            const d = sambDec(e);
            if (d) { if (d.use && typeof d.memo === 'string') put(d.memo); return; }   // 보내는이 카드가 있는 주문은 그 카드의 결정만 따른다([안 바꿈]이면 원문 그대로)
            const md2 = st.memoCard && st.memoCard.get(k) ? st.dec.get(st.memoCard.get(k)) : undefined;
            if (md2) { const mt = md2.use && typeof md2.memo === 'string' ? md2.memo : null;
                if (e.reqKind === 'today' && !e.sender) { program[i].cells[9] = { v: mt == null ? orig : mt, t: 's', s: program[i].cells[3].s }; return; }   // #995 v2 가 비운 칸 — put 은 원문과 같으면 안 써서 빈칸(기본 문구)으로 나감
                if (mt != null) put(mt); return; }
            if (st.ai.memo.has(k)) { put(st.ai.memo.get(k)); return; }                // #518: AI가 정리한 배송메세지(확실하다고 한 것만 · 카드 없는 주문)
            if (st.memoAuto && st.memoAuto.get(k)) put('');
        });
        // #525: 대화 칸에서 사람이 말로 시킨 주문만 덮는다(받는 분·옵션·수량·주소·배송메세지 · 연보라 칸). 다른 행은 엔진 결과 그대로.
        const sby = senderMap().byKey;
        list.forEach((e, i) => {
            const p = st.patch.get(keyOf(e)), tl = tailOf(e), c = program[i].cells, base = c[3].s, lilac = v => ({ v, t: typeof v === 'number' ? 'n' : 's', s: patchStyle(base) });
            if (tl !== undefined) c[4] = lilac(withTail(String(p && p.opt != null ? p.opt : c[4].v), tl));   // 품목 뒤 요청 꼬리(대화 또는 카드에서 사람이 확인)
            if (!p) return;
            if (p.opt != null && tl === undefined) c[4] = lilac(p.opt);
            if (p.recv != null) c[3] = lilac(p.recv);
            if (p.qty != null) c[5] = lilac(p.qty);
            if (p.addr != null) c[8] = lilac(p.addr);
            if (p.rtel != null) c[6] = lilac(p.rtel);     // #611 받는 분 번호(직접 고치기)
            if (p.rtel2 != null) c[7] = lilac(p.rtel2);
            if (p.memo != null) c[9] = lilac(p.memo);
            if (p.sender && p.sender.name) sby.set(keyOf(e), { name: p.sender.name, phone: p.sender.phone || null, addr: p.sender.addr || null });
        });
        const picks = {}; st.cards.forEach(cd => { if (cd.type === 'pick' && st.dec.get(cd.id)) picks[cd.id.slice(5)] = st.dec.get(cd.id); });
        // #601: 박스별 꼬리가 있는 주문은 양식 줄을 묶음 수만큼 나눈다(수량·옵션 칸만 다름 · 연보라) → 거래처 양식·수량 표가 꼬리별로 갈린다. 스토어 시트는 종전대로 한 줄.
        const program2 = [];
        list.forEach((e, i) => { const bx = boxesOf(e), row = program[i]; if (!bx) { program2.push(row); return; }
            const c = row.cells, base = core().stripTail(String(c[4].v), inCatalog), lil = v => ({ v, t: typeof v === 'number' ? 'n' : 's', s: patchStyle(c[3].s) });
            bx.forEach(b => { if (b.skip) return;   // #618 이번에 안 보내는 박스는 양식에 안 넣는다(스토어 시트는 한 줄 그대로)
                const cells = c.slice(), bo = b.opt || base, r = b.rcpt; cells[4] = lil(b.tail ? bo + ' ' + b.tail : bo); cells[5] = lil(b.qty);
                if (r) { if (r.name) cells[3] = lil(r.name); if (r.tel) cells[6] = lil(r.tel); if (r.tel2) cells[7] = lil(r.tel2); if (r.addr) cells[8] = lil(r.addr); if (r.memo) cells[9] = lil(r.memo); }   // #611: 바꾼 박스만 그 값으로(연보라) · 안 바꾼 칸은 주문 그대로
                let key = row.key;
                if (b.sender && (b.sender.name || b.sender.phone)) {   // #1021 박스별 보내는 분 = 보내는사람·연락처 칸(연보라) · 열쇠를 바꿔 core senderByKey(주문 단위)가 덮지 않게 · 변경주소(13번째)는 주문 단위 값 그대로 싣는다
                    const od = sby.get(row.key) || null, nm = b.sender.name || (od && od.name) || '';
                    if (nm) cells[0] = lil(/드림$/.test(nm) ? nm : nm + ' 드림'); else if (od && od.name) cells[0] = lil(/드림$/.test(od.name) ? od.name : od.name + ' 드림');
                    if (b.sender.phone) cells[1] = lil(b.sender.phone); else if (od && od.phone) cells[1] = lil(od.phone);
                    while (cells.length < 13) cells.push({ v: '', t: 's', s: c[3].s });
                    if (od && od.addr) cells[12] = lil(od.addr);
                    key = row.key + '\u0001b' + program2.length;
                }
                program2.push({ key, cells }); }); });
        // #1146(대표 11/14) 입력삭제에 묶인 메모함 주소 줄 = 택배 양식에는 처음 넣은 보내는 분 번호(B)·구매자 연락처(K) · 짝짓기·카드·수량은 위에서 끝남(열쇠 번호 그대로) · 여기서 양식 칸만 바꿔 끼움
        const cashOut = rows => rows.map(r => { if (!r || !r.om || !r.out) return r; const cells = r.cells.slice(); cells[1] = r.out.b; cells[10] = r.out.k; return Object.assign({}, r, { cells }); });
        await exRecheck(s.shipDate);   // #1383 파일 만들기 직전 이월 잔여 다시 읽기(바뀌었으면 멈춤 · 재고보다 많이 안성으로 가지 않게)
        const out = core().buildRows({ program: program2, cash: cashOut(cashRowsWithSize(cashLive())), byPartner: st.byPartner, picks, senderByKey: sby, defaultMemo: DEFAULT_MEMO, swap: st.swapCfg && core().swapActive ? core().swapActive(st.swapCfg, kstToday(), st.byPartner) : null, except: exArg() });   // #1385 swap = 오늘(파일 만드는 날 · KST)이 행사 기간 안일 때 쓸 짝(기간 밖·설정 없음 = null) · #1383 except = 넣은 택배예외수량(없으면 null)
        if (out.unknown && out.unknown.length) { buildCards(); applyOrderDecisions(); renderReview(); throw new Error('거래처를 못 정한 품목이 새로 생겼어요. 위에서 골라 주세요.'); }
        const dot = mdDot(s.shipDate), files = [];
        const colorOf = name0 => { const name = dongBase(name0); return (/!$/.test(name) && !inCatalog(name) && core().stripTail(name, inCatalog) !== name ? CAT_RGB.orange : CAT_RGB[typeof window.qtyCategory === 'function' ? window.qtyCategory(name) : '']) || null; };   // #1368 동봉물 줄은 꼬리 뗀 품목 색(사이즈 꼬리 줄 = 주황 그대로)   // #525: 요청 꼬리가 붙은 줄 = 사이즈 꼬리 줄과 같은 주황
        const shorts = out.partners.map(p => p.short);
        out.partners.forEach(p => {
            if (!p.rows.length) return;
            if (shorts.filter(x => x === p.short).length > 1) p.short = p.name.replace(/[\\/:*?"<>|]/g, '');   // 짧은 이름이 겹치면 온 이름으로(파일 이름 충돌 방지)
            const pw = XLSX.utils.book_new();
            XLSX.utils.book_append_sheet(pw, core().sheetOf(XLSX, p), 'Sheet1');
            XLSX.utils.book_append_sheet(pw, core().qtySheetOf(XLSX, p, colorOf), '수량');
            files.push({ kind: 'partner', short: p.short, name: `제주아꼼이네송장(${p.short})${dot}.xlsx`, wb: pw, partner: p, png: `수량(${p.short}) ${dot}.png` });
            if (p.except && p.except.format === 'jogong' && core().sheetOfJogong) {   // #1383 조공 발주서 양식(16칸)도 같이 — 조공에는 이 파일을 보냄 · 위 13칸 파일은 우리 보관·이벤트 송장 올리기용(같은 줄·같은 순서)
                const jw = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(jw, core().sheetOfJogong(XLSX, p), 'Sheet1'); XLSX.utils.book_append_sheet(jw, core().qtySheetOf(XLSX, p, colorOf), '수량');
                files.push({ kind: 'jogong', of: p.short, name: `발주서(${p.short})${dot}.xlsx`, wb: jw });
            }
            if (p.except) { try { nvBulkFiles(p, out, dot, wb).forEach(x => files.push(x)); } catch (e) { /* 일괄발송 양식을 못 만들어도 택배 양식은 그대로 */ } }
        });
        const store = wb.Sheets['발주발송관리'];
        if (store) { const sw = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(sw, store, '발주발송관리'); const rg = w.XLSX.utils.decode_range(store['!ref']); files.push({ kind: 'store', name: `스마트스토어 발주발송관리 ${dot}.xlsx`, wb: sw, rows: Math.max(rg.e.r - 1, 0), settle: storeSettle(store), indiv: s.merged.filter(e => e.ch === 'naver' && e.individual && !e.excluded && !isBiz(e)).length }); }
        const bizStore = wb.Sheets['직영몰 발주발송관리'];   // #1197 직영몰 행이 있을 때만 v2 가 만드는 시트(같은 양식) → 파일·정산예정을 따로
        if (bizStore) { const sw = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(sw, bizStore, '발주발송관리'); const rg = w.XLSX.utils.decode_range(bizStore['!ref']); files.push({ kind: 'store', biz: true, name: `네이버 직영몰 발주발송관리 ${dot}.xlsx`, wb: sw, rows: Math.max(rg.e.r - 1, 0), settle: storeSettle(bizStore), indiv: s.merged.filter(e => e.ch === 'naver' && e.individual && !e.excluded && isBiz(e)).length }); }
        try {   // #894 F2 입력삭제 주문 열쇠(invoice-auto normOrders 와 같은 꼴 · 주문번호뿐 · 손님 정보 0)
            const ik = e => { const r = rawOf(e); return e.ch === 'naver' ? String(r._pid || '') : e.ch === 'coupang' ? String(r._shipmentBoxId || r._orderId || '') + '|' + String(r._vendorItemId || '') : String(r._orderId || '') + '|' + String(r._itemCode || ''); };
            const mkKeys = f => S().merged.filter(f).map(e => e.ch + ':' + ik(e)).filter(k => !/:\|?$/.test(k)), mkI = mkKeys(e => e.individual && !e.excluded), mkH = mkKeys(e => e.excluded);
            localStorage.setItem('akm_fo_indiv', JSON.stringify({ date: S().shipDate, at: Date.now(), keys: mkI.slice(0, 500), hold: mkH.slice(0, 500) }));   // #938 hold = 오늘 안 나감 전부(입력삭제인데 짝 없음 카드에서 「제외」 고른 주문 포함 · 자동 송장에서 안 붙임)
            // #939 서버에도(자동 송장을 다른 PC 에서 해도 읽게 · 그날 것 통째 교체) · 실패·옛 서버 = 이 브라우저 값으로 종전대로 · 브라우저 저장 뒤(api 없는 화면에서 저장까지 건너뛰지 않게)
            if (typeof window.api === 'function') window.api('/api/agent-office/final-order/marks', 'POST', { date: S().shipDate, indiv: mkI, hold: mkH }).catch(() => {});
        } catch (e) { /* 저장 못 하면 = 종전대로(서버가 남은 박스 수로 가름) */ }
        st.out = out; st.files = files; st.colorOf = colorOf; st.phase = 'result'; omMarkShip(); sfx('ok');
        try { st.exLast = exSummary(out); const xk = exOrderKeys(out); st.exLast.forEach(P => { P.keys = xk[P.partner] || []; }); exSave(st.exLast, s.shipDate); } catch (e) { st.exLast = []; /* 저장 못 해도 파일은 만들어짐 */ }
        renderResult(D().getElementById('msg-coupang').textContent || '');
        sendLog();   // #525: 전체 지시에 남길 정리 기록 1건(다시 만들면 같은 기록을 고쳐 씀) — 실패해도 파일 만들기는 성공
    }
    function renderResult(cpMsg) {
        const el = $('fo-result'); el.hidden = false;
        const qtyTable = p => `<div class="fo-sr"><table class="fo-qty" id="fo-qty-${esc(p.short)}"><tbody>${p.qty.map(q => `<tr><td style="background:#${st.colorOf(q.name) || 'FFFFFF'}">${esc(q.name)}</td><td class="n">${q.qty}</td></tr>`).join('')}<tr class="tot"><td></td><td class="n">${p.total}</td></tr></tbody></table></div>`;
        // #656(대표 10/11 「중간발주처럼 그림 복사로」): 거래처별 수량 = 표 그림 + [그림 복사](카톡에 붙여넣기) + [내려받기] · 그림은 [내려받기]·정리 기록 첨부와 같은 qtyCanvas · 글자 표는 화면 낭독용으로만 남긴다
        const cvs = new Map(); st.qtyBlob = new Map();
        const qtyFig = f => { const p = f.partner, cv = qtyCanvas(f); cvs.set(f.short, cv); return `<figure class="fo-qfig" data-fo-qfig="${esc(f.short)}"><figcaption><span class="fo-qcap">수량 ${p.qty.length}종 · 합계 ${p.total}박스</span><span class="fo-qacts"><button type="button" class="fo-btn sm" data-fo-copy="${esc(f.short)}">그림 복사</button><button type="button" class="fo-btn sm" data-fo-png="${esc(f.short)}">내려받기</button></span></figcaption><div class="fo-qimg"><img src="${cv.toDataURL('image/png')}" width="${cv.width / 2}" height="${cv.height / 2}" alt="${esc(f.short)} 수량 표 ${p.qty.length}종 합계 ${p.total}박스"></div></figure>`; };
        const jogOf = f => st.files.find(x => x.kind === 'jogong' && x.of === f.short) || null;
        const nvHtml = f => { const bs = st.files.filter(x => x.kind === 'nvbulk' && x.of === f.short), ck = st.files.find(x => x.kind === 'nvcheck' && x.of === f.short); if (!bs.length && !ck) return '';
            const man = ck && ck.manual ? Object.keys(ck.manual).filter(k => ck.manual[k] > 0).map(k => `${esc(k)} ${ck.manual[k]}건`).join(' · ') : '';
            return `<div class="fo-nv"><p class="fo-hint"><b>네이버 엑셀 일괄발송(${esc(f.partner.except.label)}분)</b> — 송장번호 칸만 채워 센터에 올려요. 택배사 「${esc((bs[0] || ck).carrier)}」</p><div class="fo-acts">${bs.map(x => `<button type="button" class="fo-btn" data-fo-save="${esc(x.name)}">${x.biz ? '직영몰' : '스토어'} 일괄발송 양식 ${x.rows}건</button>`).join('')}${ck ? `<button type="button" class="fo-btn" data-fo-save="${esc(ck.name)}">대조용 파일</button>` : ''}</div>${man ? `<p class="fo-hint" id="fo-nv-manual-${esc(f.short)}">직접 확인: ${man} <span class="fo-settle-note">대조용 파일 「비고」 칸에 까닭</span></p>` : ''}</div>`; };   // #1383 그 묶음의 조공 발주서 파일(있을 때만)
        const partner = f => { const p = f.partner, cash = p.rows.filter(r => r.src === 'cash').length, jeju = p.rows.filter(r => r.jeju).length; return `<article class="fo-file" data-short="${esc(f.short)}"><header><h4>${esc(f.short)}</h4><p>${p.rows.length}행 · ${p.total}박스${cash ? ` · 현금파일 ${cash}행 포함` : ''}${jeju ? ` · 제주 ${jeju}행(맨 아래)` : ''}${p.except ? ` · 택배예외(${esc(p.except.label)}) 파일` : ''}${Array.isArray(p.dong) && p.dong.length ? ` · 동봉물 ${p.dong.map(d => `${esc(d.name)} ${d.qty}박스`).join(' · ')}(일반 다음 · 제주 위)` : ''}</p></header>${qtyFig(f)}${qtyTable(p)}${jogOf(f) ? `<div class="fo-acts"><button type="button" class="fo-btn primary" data-fo-save="${esc(jogOf(f).name)}">발주서 저장(조공 양식)</button><button type="button" class="fo-btn" data-fo-save="${esc(f.name)}">우리 양식 저장</button></div><p class="fo-fname">${esc(jogOf(f).name)} <span class="fo-settle-note">= 조공에 보내는 파일</span></p><p class="fo-fname">${esc(f.name)} <span class="fo-settle-note">= 우리 보관·이벤트 송장 올리기용(같은 줄)</span></p>` : `<div class="fo-acts"><button type="button" class="fo-btn primary" data-fo-save="${esc(f.name)}">택배사 양식 저장</button></div><p class="fo-fname">${esc(f.name)}</p>`}${p.except ? nvHtml(f) : ''}</article>`; };
        const store = f => `<article class="fo-file store"><header><h4>${f.biz ? '네이버 직영몰' : '스마트스토어'}</h4><p>${f.rows}행${f.indiv ? ` · 입력삭제 ${f.indiv}행은 노란 줄(맨 아래)` : ''}</p></header><div class="fo-acts"><button type="button" class="fo-btn primary" data-fo-save="${esc(f.name)}">${f.biz ? '직영몰 양식 저장' : '스토어 양식 저장'}</button></div><p class="fo-fname">${esc(f.name)}</p></article>`;
        const ps = st.files.filter(f => f.kind === 'partner'), ss = st.files.filter(f => f.kind === 'store');
        const pl = patchItems(), jejuN = [...jejuCount().values()].reduce((a, n) => a + n, 0);   // #840 제주 0건이면 카드를 옅게
        el.innerHTML = `<div class="fo-cards-head"><h3>결과 파일</h3><button type="button" class="fo-btn" id="fo-save-all" title="엑셀 파일만 받아요. 수량 이미지는 엑셀의 수량 시트에도 있고, 아래 버튼으로 따로 받을 수 있어요">파일 ${st.files.length}개 전부 저장</button></div>
            <div class="fo-notes">
            <p class="fo-jeju fo-note sea${jejuN ? '' : ' is-empty'}" id="fo-jeju-result"><span class="fo-note-k">제주도 배송:</span> <b>${esc(jejuText())}</b></p>
            ${settleText() ? `<p class="fo-jeju fo-note ink" id="fo-settle-result"><span class="fo-note-k">스토어 정산예정:</span> <b>${esc(settleText())}</b> <span class="fo-settle-note">네이버 스토어 양식 기준</span></p>` : ''}${bizSettleText() ? `<p class="fo-jeju fo-note ink" id="fo-settle-biz"><span class="fo-note-k">직영몰 정산예정:</span> <b>${esc(bizSettleText())}</b> <span class="fo-settle-note">네이버 직영몰 양식 기준 · 위 스토어 합계와 따로</span></p>` : ''}
            ${exNoteHtml()}
            ${Array.isArray(st.out.swap) && st.out.swap.length ? `<p class="fo-jeju fo-note ink" id="fo-swap-result"><span class="fo-note-k">행사 품목으로 바꿈:</span> <b>${esc(st.out.swap.map(x => `${swapShort(x.from)} → ${swapShort(x.to)} ${x.qty}박스`).join(' · '))}</b> <span class="fo-settle-note">행사 기간 설정 · 양식·수량표에 행사 품목으로 들어갔어요</span></p>` : ''}
            ${pl.length ? `<div class="fo-patched fo-note warn" id="fo-patched"><span class="fo-note-k">특이사항:</span> <b>${patchHead(pl)}</b> <span class="fo-settle-note">(바뀐 칸은 연보라색)</span><ul>${pl.map(x => `<li>${srcTag(pl, x)}${esc(x.screen)}</li>`).join('')}</ul></div>` : `<p class="fo-note warn is-empty" id="fo-patched-none"><span class="fo-note-k">특이사항:</span> 없음</p>`}
            </div>
            ${/재확인 실패/.test(cpMsg) ? `<p class="fo-hint err">${esc(cpMsg.replace(/^⚠\uFE0F?\s*/, ''))}</p>` : /취소/.test(cpMsg) && /자동 제외/.test(cpMsg) ? `<p class="fo-hint">${esc(cpMsg.replace(/^🛡️\s*/, ''))}</p>` : ''}
            <div class="fo-files">${ps.map(partner).join('')}${ss.map(store).join('')}</div>
            <p class="fo-hint">색이 칠해진 배송메세지 칸(보내는이·사이즈·날짜 요청)은 송장변환과 같아요. 확인하고 지워 주세요. 메모나 현금파일을 고치면 [다시 판정] 후 다시 만들어요.</p>`;
        cvs.forEach((cv, short) => { const m = st.qtyBlob; cv.toBlob(b => { if (b) m.set(short, b); }, 'image/png'); });   // [그림 복사]가 누르는 순간 바로 쓰게 미리 만들어 둔다
        if (anchorLive()) anchorApply(st.anchor, true);   // #583-j: 카드에서 고쳐서 다시 만든 파일 — 작업하던 카드 자리 그대로
        else el.scrollIntoView({ block: 'start', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
        omResultNote(el);   // #850 넣은 메모함 줄이 있으면 [메모함 비우기]
    }
    // ── #1383 ㉯ 네이버 엑셀 일괄발송 양식(택배예외분) — 다른 택배사(한진)로 나가는 주문을 센터 [엑셀 일괄발송]에 올릴 파일 · 송장번호 칸은 빈칸(조공이 준 송장을 붙여 넣음)
    //   #1392(대표 12/8) 올리는 파일 = 「스마트스토어 발주발송관리」 파일과 같은 꼴(.xlsx · 시트 「발주발송관리」 · 1행 안내 · 2행 머리글 27칸 · 그 시트의 그 주문 줄을 그대로 옮김) · 택배사 칸만 예외 택배사 · 송장번호 빈칸 · 스토어·직영몰 따로
    //   (그 시트가 없을 때만 옛 꼴 = .xls · 시트 「발송처리」 · 4칸)
    //   넣는 주문 = 줄이 전부 예외 묶음으로 간 네이버 주문(수량 2 이상도 넣음) · 한 주문이 박스별 줄 여럿이면 한 줄로 · 줄 순서 = 발주서(조공 양식) 줄 순서
    //   대조용 파일(.xlsx) = 예외 묶음 전 줄(발주서 줄 번호·수취인명·연락처·주소·상품명·수량 = 발주서 G·H·I·J·K 글자 그대로) + 구분·비고(직접 확인 까닭)
    // 스토어 시트(발주발송관리)에서 상품주문번호가 ids 인 줄만 ids 순서로 옮긴 새 시트 — 1·2행·칸 너비·병합은 원본 그대로 · 원본 시트는 안 건드림(셀을 새로 만듦) · 원본에 없는 번호는 앞 5칸만 채운 줄
    function nvStoreSheet(src, ids, carrier) {
        const U = XLSX.utils, rg = U.decode_range(src['!ref']), at = new Map(), ws = {}, W = Math.max(rg.e.c, 4);
        for (let r = 2; r <= rg.e.r; r++) { const c = src[U.encode_cell({ r, c: 0 })], v = c ? String(c.v == null ? '' : c.v).trim() : ''; if (v && !at.has(v)) at.set(v, r); }
        for (let r = 0; r < 2; r++) for (let c = 0; c <= W; c++) { const x = src[U.encode_cell({ r, c })]; if (x) ws[U.encode_cell({ r, c })] = Object.assign({}, x); }
        ids.forEach((id, n) => { const r = n + 2, from = at.get(String(id).trim()), put = (c, cell) => { ws[U.encode_cell({ r, c })] = cell; }, styleOf = c => { const x = from == null ? null : src[U.encode_cell({ r: from, c })]; return x && x.s ? { s: x.s } : {}; };
            if (from == null) { put(0, { t: 's', v: String(id) }); put(1, { t: 's', v: '택배,등기,소포' }); put(2, { t: 's', v: '택배,등기,소포' }); }
            else for (let c = 0; c <= W; c++) { const x = src[U.encode_cell({ r: from, c })]; if (x) put(c, Object.assign({}, x)); }
            put(3, Object.assign({ t: 's', v: carrier }, styleOf(3))); put(4, Object.assign({ t: 's', v: '' }, styleOf(4))); });
        ws['!ref'] = U.encode_range({ s: { r: 0, c: 0 }, e: { r: Math.max(ids.length + 1, 1), c: W } });
        if (src['!merges']) ws['!merges'] = src['!merges'].filter(m => m.e.r < 2).map(m => ({ s: Object.assign({}, m.s), e: Object.assign({}, m.e) }));
        if (src['!rows']) ws['!rows'] = src['!rows'].slice(0, 2); if (src['!cols']) ws['!cols'] = src['!cols'].slice();
        return ws;
    }
    function nvBulkFiles(p, out, dot, srcWb) {
        const keys = Array.isArray(p.rowKeys) ? p.rowKeys : null; if (!keys || !core().jogongRow) return [];
        const exInfo = (out.except || []).find(x => x.partner === p.except.of) || {}, full = new Set(exInfo.keys || []), byKey = new Map(); S().merged.forEach(e => byKey.set(keyOf(e), e));
        const carrier = ((st.exceptCfg || {})[p.except.of] || {}).carrier || '한진택배', HEAD = ['상품주문번호', '배송방법', '택배사', '송장번호'];
        const up = { store: [], biz: [] }, seen = new Set(), check = [['상품주문번호', '발주서 줄 번호', '수취인명', '수취인연락처', '수취인주소', '상품명(수집)', '수량', '구분', '비고']], manual = { '현금·입력삭제 줄': 0, '박스 일부만': 0, '쿠팡': 0, '자사몰': 0 };
        p.rows.forEach((row, i) => { const j = core().jogongRow(row.cells), k = keys[i], e = k ? byKey.get(k) : null; let pid = '', kind = '', note = '';
            if (!e) { kind = '현금·입력삭제'; note = '주문번호 없는 줄 — 직접 발송처리'; manual['현금·입력삭제 줄']++; }
            else if (e.ch !== 'naver') { kind = e.ch === 'coupang' ? '쿠팡' : '자사몰'; note = kind + ' 주문 — 그 판매처 화면에서 직접 발송처리'; manual[kind]++; }
            else { pid = String(rawOf(e)._pid || ''); kind = isBiz(e) ? '직영몰' : '스토어';
                if (!pid) { note = '상품주문번호를 못 읽음 — 직접 발송처리'; manual['박스 일부만']++; }
                else if (!full.has(k)) { note = '이 주문의 박스 일부만 ' + p.except.label + ' — 일괄발송 양식에 안 넣음 · 직접 확인'; if (!seen.has('m' + k)) { seen.add('m' + k); manual['박스 일부만']++; } }
                else { if (!seen.has(k)) { seen.add(k); up[isBiz(e) ? 'biz' : 'store'].push(pid); } else note = '같은 주문의 다른 박스 줄(양식에는 한 줄)'; if (Number(j[10]) > 1 && !note) note = '수량 ' + j[10] + ' · 송장이 여러 장이면 첫 장'; } }
            check.push([pid, i + 2, j[6], j[7], j[8], j[9], j[10], kind, note]); });
        const files = [], txt = aoa => { const ws = XLSX.utils.aoa_to_sheet(aoa); Object.keys(ws).forEach(a => { if (a[0] !== '!' && ws[a].t !== 'n') { ws[a].t = 's'; ws[a].v = String(ws[a].v == null ? '' : ws[a].v); } }); return ws; };
        [['store', false], ['biz', true]].forEach(([k, biz]) => { if (!up[k].length) return;
            const src = srcWb && srcWb.Sheets ? srcWb.Sheets[biz ? '직영몰 발주발송관리' : '발주발송관리'] : null;
            if (src && src['!ref']) { const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, nvStoreSheet(src, up[k], carrier), '발주발송관리'); files.push({ kind: 'nvbulk', of: p.short, biz, rows: up[k].length, carrier, name: `${biz ? '네이버 직영몰' : '스마트스토어'} 발주발송관리(${p.short}) ${dot}.xlsx`, wb }); return; }
            const wb = XLSX.utils.book_new(), ws = txt([HEAD].concat(up[k].map(id => [id, '택배,등기,소포', carrier, '']))); ws['!cols'] = [{ wch: 22 }, { wch: 16 }, { wch: 14 }, { wch: 18 }]; XLSX.utils.book_append_sheet(wb, ws, '발송처리');
            files.push({ kind: 'nvbulk', of: p.short, biz, rows: up[k].length, carrier, name: `네이버 일괄발송(${p.short}${biz ? ' 직영몰' : ''})${dot}.xls`, wb }); });
        if (check.length > 1) { const wb = XLSX.utils.book_new(), ws = txt(check); ws['!cols'] = [{ wch: 22 }, { wch: 8 }, { wch: 12 }, { wch: 15 }, { wch: 50 }, { wch: 50 }, { wch: 6 }, { wch: 12 }, { wch: 40 }]; XLSX.utils.book_append_sheet(wb, ws, '대조'); files.push({ kind: 'nvcheck', of: p.short, manual, carrier, name: `일괄발송 대조(${p.short})${dot}.xlsx`, wb }); }
        return files;
    }
    const swapShort = n => { const s = String(n || ''), i = s.lastIndexOf(' - '); return i >= 0 ? s.slice(i + 3) : s; };   // #1385 「… 가정용 - 3kg(로얄과 2S~M)」 → 「3kg(로얄과 2S~M)」
    function saveFile(name) { const f = st.files.find(x => x.name === name); if (!f) return; XLSX.writeFile(f.wb, f.name); }
    function savePng(short) {
        const f = st.files.find(x => x.short === short); if (!f) return;
        qtyCanvas(f).toBlob(blob => { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = f.png; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); }, 'image/png');
    }
    async function copyPng(short) {
        const f = st.files.find(x => x.short === short); if (!f) return;
        const FAIL = '이 브라우저는 그림 복사를 막고 있어요. 그림을 길게 눌러 복사하거나 [내려받기]를 눌러 주세요';
        if (!(navigator.clipboard && window.ClipboardItem)) return toast(FAIL, 5000);
        try {
            const blob = (st.qtyBlob && st.qtyBlob.get(short)) || await new Promise(res => qtyCanvas(f).toBlob(res, 'image/png'));
            await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]); toast('그림을 복사했어요. 카톡에 붙여 넣으세요');
        } catch (_) { toast(FAIL, 5000); }
    }
    // 수량 표 그림(거래처별) — 화면 그림·[그림 복사]·[내려받기] 와 정리 기록 첨부(#570)가 같은 그림을 쓴다. 화면 색과 무관하게 흰 바탕·검은 글자·품목 색을 직접 그린다
    function qtyCanvas(f) {
        const p = f.partner, dpr = 2, rowH = 34, padX = 12, font = '600 15px Pretendard, "Malgun Gothic", sans-serif';
        const cv = document.createElement('canvas'), g = cv.getContext('2d'); g.font = font;
        const nameW = Math.ceil(Math.max(260, ...p.qty.map(q => g.measureText(q.name).width)) + padX * 2), qtyW = 96, Wd = nameW + qtyW;
        // #1582 구분선(중간발주 그림과 같은 규칙 · app.js qtyGroupBreak): 같은 품목에서 무게·용도가 바뀌면 위 선 3px · 품목이 바뀌면 흰 틈 6px · 칸·색·글·순서 그대로
        const brk = i => (i > 0 && typeof window.qtyGroupBreak === 'function') ? window.qtyGroupBreak(p.qty[i - 1].name, p.qty[i].name) : 0;
        const ys = []; let yy = 0; for (let i = 0; i <= p.qty.length; i++) { if (i > 0) yy += rowH + (i < p.qty.length && brk(i) === 2 ? 6 : 0); ys.push(yy); }
        const H = ys[p.qty.length] + rowH;
        cv.width = Wd * dpr; cv.height = H * dpr; g.scale(dpr, dpr); g.font = font; g.textBaseline = 'middle';
        g.fillStyle = '#FFFFFF'; g.fillRect(0, 0, Wd, H);
        const cell = (x, y, wd, fill, text, right) => { if (fill) { g.fillStyle = fill; g.fillRect(x, y, wd, rowH); } g.strokeStyle = '#000000'; g.lineWidth = 1; g.strokeRect(x + .5, y + .5, wd - 1, rowH - 1); g.fillStyle = '#000000'; g.textAlign = right ? 'right' : 'left'; g.fillText(String(text), right ? x + wd - padX : x + padX, y + rowH / 2 + 1); };
        // 대표가 보내던 표와 같은 모양: 품목 칸만 색 · 수량 칸과 합계 줄은 흰색
        const pcol = n => { const c0 = st.colorOf(n); const c = c0 === CAT_RGB.yellow && typeof window.qtyProdColor === 'function' ? window.qtyProdColor(n) : null; return '#' + (c || c0 || 'FFFFFF'); };   // #1582-A 기본 줄(노랑)만 품목 색 · 엑셀 수량 시트(colorOf)는 그대로
        p.qty.forEach((q, i) => { cell(0, ys[i], nameW, pcol(q.name), q.name); cell(nameW, ys[i], qtyW, null, q.qty, true); if (i < p.qty.length && brk(i) === 1) { g.fillStyle = '#000000'; g.fillRect(0, ys[i] - 1, Wd, 3); } });
        cell(0, ys[p.qty.length], nameW, null, ''); cell(nameW, ys[p.qty.length], qtyW, null, p.total, true);
        return cv;
    }
    async function onResultClick(e) {
        const b = e.target.closest('button'); if (!b) return;
        if (b.dataset.foSave) { saveFile(b.dataset.foSave); toast('저장했어요: ' + b.dataset.foSave); return; }
        if (b.dataset.foCopy) { await copyPng(b.dataset.foCopy); return; }
        if (b.dataset.foPng) { savePng(b.dataset.foPng); return; }
        if (b.id === 'fo-save-all') { b.disabled = true; try { for (const f of st.files) { saveFile(f.name); await sleep(350); } toast(`파일 ${st.files.length}개를 저장했어요(수량 이미지는 아래 버튼으로 따로)`); /* #548(대표 10/6): 수량 이미지는 엑셀 수량 시트에 이미 있어 전부 저장에서는 뺀다 */ } finally { b.disabled = false; } }
    }

    // ── #518(대표 10/4 「AI가 배송메세지를 읽고 사람처럼 처리」) AI(창구)가 손님 메모를 읽는다 ─────────────────────────
    //   규칙이 확실히 처리한 것은 그대로 두고, 카드가 뜬 주문과 「기사에게 전하는 말만은 아닌」 메모를 창구에 보낸다(직원 = 콘솔 · 대표 = 대표 요금제 — 창구 대기 프로그램이 가른다).
    //   AI는 받는 분·주소·옵션·수량을 못 건드린다(메모 글과 구매자·수취인 이름·수량만 받는다). 돌아온 판정은 확실하다고 한 것만 카드 결정으로 넣고, 나머지는 입력칸에 미리 채워 사람이 확인한다.
    function newAi() { return { id: 0, running: false, gen: 0, t0: 0, items: [], byKey: new Map(), memo: new Map(), memoAsk: new Map(), tag: new Map(), hint: new Map(), tailAsk: new Map(), seen: new Set(), done: false, count: 0, sig: '' }; }
    st.ai = newAi();
    function aiOf(e) { return st.ai.byKey.get(keyOf(e)) || null; }
    function aiHold(e) { const r = aiOf(e); return !!r && r.ship !== 'go' && !e.individual && e.reqKind !== 'today' && !(e.excluded && !e.userTouched); }
    function aiSender(e) { const r = aiOf(e); return !e.sender && !!(r && r.sender && r.sender.name) && !!String(e.conv['배송메세지'] || '').trim(); }
    const AI_COURIER = /문\s*앞|현관|경비|비밀\s*번호|비번|부재|연락|전화|문자|택배함|보관|\d+\s*층|\d+\s*동|\d+\s*호|공동|초인종|벨|\d+\s*과/g;
    // #583-e(대표 10/8 효돈 파일 406행 — 「싱싱한 귤로 보내주세요」「빠르게 배송해 주세요」처럼 우리에게 한 말이 배송메세지에 그대로 실림): 종전엔 아래 낱말표에 걸리는 메모만 AI 에 보냈다 → 뒤집어서
    //   「기본 문구」와 「택배 기사님에게 하는 말뿐인 메모」만 빼고 전부 보낸다. 기사님 말 판정은 좁게: 기사님 낱말(문 앞·부재 시·경비실·공동현관 비번·배송 전 연락 …)과 부탁 말씨를 지우고 나면 글자가 남지 않을 때만.
    const AI_DRIVER_CORE = /문\s*앞|현관|대문|부재|경비실|관리실|관리\s*사무소|택배\s*(?:함|보관함|실)|무인\s*택배|공동\s*현관|비밀\s*번호|비번|(?:배송|배달|방문|도착|오시기)\s*전|연락|전화|문자|벨|초인종|노크/;
    const AI_DRIVER_WORDS = /현관\s*문?\s*앞?|대문\s*앞?|문\s*앞|부재\s*중|부재\s*시|집에\s*없으면|없으면|없을\s*(?:시|때|경우)|경비실|관리\s*사무소|관리실|무인\s*택배\s*(?:보관)?함|택배\s*(?:보관함|함|실)|공동\s*현관\s*문?|출입문|비밀\s*번호|비번|(?:배송|배달|방문|도착|오시기)\s*전|미리|먼저|꼭|연락|전화|문자|초인종|벨|노크|누르지\s*(?:말고|마시고|말아)?|누르고|눌러|놓아\s*두(?:고|세요)?|놓아|놓고|놔\s*두(?:고|세요)?|놔|두고|두세요|둬|맡겨|넣어|보관|해\s*주(?:세요|시면|십시오|셔요)?|주세요|주시면|주십시오|주셔요|부탁\s*(?:드립니다|드려요|드리겠습니다|합니다|해요)?|바랍니다|감사\s*(?:합니다|해요|드립니다)?|하세요|합니다|해요|됩니다|돼요|세요|에다가|에다|에서|으로|에|로|는|은|을|를|도|만|요/g;
    function aiDriverOnly(memoRaw) {
        const m = String(memoRaw || '').replace(/\s+/g, ' ').trim(); if (!m || m === DEFAULT_MEMO) return true;
        if (!AI_DRIVER_CORE.test(m)) return false;
        return !/[가-힣A-Za-z]/.test(m.replace(AI_DRIVER_WORDS, ' '));
    }
    const AI_PLAIN_SKIP = /배송자|발송자|송하인|보내는\s*자|\d+\s*과|과수|선물|좋은|예쁜|맛있|신선|꼼꼼|포장|빠른|빨리|사이즈|size|감사|수고|안녕|하자|상태|크기|보내는|보낸|드림|올림|주문자|발신|from|\d+\s*일|요일|도착|발송|출고|주소|리스트|명단|메일|톡톡/i;
    const aiSquash = s => String(s || '').replace(/\s+/g, '');
    // AI가 돌려준 「남길 글」 검사 — 원문에 있는 글자만으로 이루어졌는지 · 기사에게 전하는 낱말을 빠뜨리지 않았는지. 어긋나면 확실하지 않은 것으로 본다(사람이 카드로 확인)
    function aiMemoText(r, orig) {
        const m = String(r.memo == null ? '그대로' : r.memo).trim();
        if (m === '그대로') return { text: orig, safe: true };
        const courier = orig.replace(/주문자/g, '').match(AI_COURIER) || [];   // 「주문자」 안의 「문자」는 기사용 낱말이 아니다(실측 2건이 헛걸림)
        if (m === '기본' || m === '') return { text: '', safe: !courier.length };
        const o = aiSquash(orig);
        const partsOk = m.split(/\n+/).map(aiSquash).filter(Boolean).every(p => o.includes(p));
        const lost = courier.some(w => !aiSquash(m).includes(aiSquash(w)));
        return { text: partsOk ? m : orig, safe: partsOk && !lost };
    }
    const AI_KIND = { order: 'order', split: 'split', 'sender-order': 'sender', 'memo-edit': 'memo' };
    // #520: 그 주문 배송지의 동·호수 조각만(「115동402호」 「301호」 — 없으면 빈칸). 메모에 적힌 동·호수가 배송지와 다른지 AI가 견주게 한다. 주소 전체·전화는 보내지 않는다.
    function unitOf(e) {
        const a = String(e.conv['배송지'] || rawOf(e)['통합배송지'] || '');
        const m = a.match(/(\d{1,4}|[A-Za-z])\s*동\s*(\d{1,4})\s*호/); if (m) return `${m[1]}동${m[2]}호`;
        const h = a.match(/(\d{1,4})\s*호(?![가-힣])/); return h ? `${h[1]}호` : '';
    }
    // 메모에 동·호 숫자가 적혀 있으면 배송지 동·호수와 같아야 「확실」로 본다(AI가 확실하다고 답해도 화면에서 한 번 더 — 대표 10/4 「115동1202호 … 보내는사람」 · 배송지 115동402호 실사고).
    //   배송지에서 동·호수를 못 읽었으면(빈칸) 견줄 수 없어 통과.
    function unitOk(memo, unit) {
        const m = String(memo || ''); if (!/\d\s*(?:동|호)/.test(m) || !unit) return true;
        const u = unit.match(/^(?:(\w+)동)?(\d+)호$/); if (!u) return true;
        const full = [...m.matchAll(/(\d{1,4}|[A-Za-z])\s*동\s*(\d{1,4})\s*호/g)].map(x => [x[1], x[2]]);
        if (full.length) return full.every(([d, h]) => h === u[2] && (!u[1] || d === u[1]));
        const hos = [...m.matchAll(/(\d{1,4})\s*호(?![가-힣])/g)].map(x => x[1]), dongs = [...m.matchAll(/(\d{1,4})\s*동(?![가-힣])/g)].map(x => x[1]);
        return hos.every(h => h === u[2]) && dongs.every(d => !u[1] || d === u[1]);
    }
    const aiSig = groups => groups.map(g => [g.buyer, g.memo, g.qty, g.unit, g.keys.length].join('\u0001')).sort().join('\u0002');
    function aiCollect() {
        const s = S(), groups = new Map(), cardOf = new Map();
        st.cards.forEach(cd => { if (AI_KIND[cd.type]) keysOf(cd).forEach(k => { (cardOf.get(k) || cardOf.set(k, []).get(k)).push(cd); }); });
        s.merged.forEach(e => {
            const memo = String(e.conv['배송메세지'] || '').trim(); if (!memo || e.individual) return;
            if (e.excluded && !e.userTouched) return;                 // v2가 스스로 뺀 주문(날짜가 분명)
            if (e.reqKind === 'today' && !e.sender) return;           // 직원 줄로 그날 발송 확정(메모는 이미 비움)
            const k = keyOf(e), cds = cardOf.get(k) || [];
            const sized = /사이즈로!\s*$/.test(String(e.conv['옵션정보'] || ''));   // #523: v2가 메모의 사이즈 요청을 옵션에 붙인 주문(「…2S사이즈로!」) — 메모에 남은 사이즈 글을 AI가 정리하게 보낸다
            if (!cds.length) {
                if (st.memoAuto && st.memoAuto.get(k)) return;        // 규칙이 이미 기본 문구로 정함
                if (aiDriverOnly(memo) && !AI_PLAIN_SKIP.test(memo) && !sized) return;   // #583-e: 기본 문구 · 택배 기사님에게 하는 말뿐인 메모(「문 앞에 놔주세요」)만 안 보낸다(그대로 나감) — 그 밖의 메모는 전부 AI 가 읽는다
            }
            const unit = unitOf(e);
            // 메모에 동·호수가 적혀 있으면 배송지 동·호수가 다른 주문끼리는 묶지 않는다(견줄 값이 다르다)
            const gk = buyerName(e) + '|' + (cds.length ? buyerTel(e) : '') + '|' + memo + '|' + (qtyOf(e) >= 2 ? 'm' : 's') + (/\d\s*(?:동|호)/.test(memo) ? '|' + unit : '');
            let g = groups.get(gk);
            if (!g) {
                const hint = [e.sender ? (e.sender.ambiguous ? '보내는이 애매' : '보내는이 자동: ' + e.sender.name) : '', e.flag === 'review' ? '날짜 확인필요' : '', sized ? '사이즈 요청은 옵션에 반영됨' : ''].filter(Boolean).join(' · ');
                g = { keys: [], memo, buyer: buyerName(e), recv: String(e.conv['수취인명'] || ''), qty: qtyOf(e), cards: [...new Set(cds.map(c => AI_KIND[c.type]))], hint, unit };
                groups.set(gk, g);
            }
            g.keys.push(k);
        });
        return [...groups.values()];
    }
    // #583 ③(대표 10/8 「AI 읽는 중 강조」): AI·클코가 읽는 동안 큰 띠 — 손님 메모 읽기는 확인 구획 맨 위, 메모 줄 고쳐 쓰기·사진 읽기는 메모 구획. 초는 1초마다(시작 시각 기준 · #580 과 같은 꼴)
    const BAND = { ai: null, memo: null }; let bandTimer = 0;
    function bandDraw() {
        const draw = (el, b) => { if (!el) return; el.hidden = !b; if (!b) { el.innerHTML = ''; return; }
            const sec = Math.max(0, Math.round((Date.now() - b.t0) / 1000)), t = sec >= 90 ? `${Math.floor(sec / 60)}분 ${sec % 60}초` : `${sec}초`;
            if (el.dataset.t !== b.text || !el.firstChild) { el.dataset.t = b.text; el.innerHTML = `<span class="fo-aiband-dot" aria-hidden="true"></span><b>${esc(b.text)}</b><span class="fo-aiband-sub">작업 중입니다 · 기다려 주세요 · <span class="fo-aiband-sec">${t}</span></span>`; }
            else { const s2 = el.querySelector('.fo-aiband-sec'); if (s2) s2.textContent = t; } };
        draw($('fo-ai-band'), BAND.ai); draw($('fo-memo-band'), BAND.memo);
        if ((BAND.ai || BAND.memo) && !bandTimer) bandTimer = setInterval(bandDraw, 1000);
        if (!BAND.ai && !BAND.memo && bandTimer) { clearInterval(bandTimer); bandTimer = 0; }
    }
    function band(where, text) { BAND[where] = text ? { text, t0: (BAND[where] && BAND[where].t0) || Date.now() } : null; bandDraw(); }
    function syncAi() {
        const bar = $('fo-ai'); if (!bar) return; const A = st.ai, msg = $('fo-ai-msg');
        band('ai', A.running ? `AI가 손님 메모 ${A.items.length}건을 읽고 있어요` : '');
        bar.hidden = !(st.phase === 'review' || st.phase === 'result');
        const btn = $('fo-ai-read'); btn.disabled = A.running || st.busy || !st.judged || !!st.stale; btn.textContent = A.done ? 'AI에게 다시 읽히기' : 'AI에게 메모 읽히기';
        $('fo-ai-stop').hidden = !A.running;
        if (!A.running && A.done && !msg.classList.contains('err')) msg.textContent = (A.partial ? `AI가 메모 ${A.total}건 중 ${A.count}건만 읽었어요 · 못 읽은 ${A.total - A.count}건은 「메모 확인」 카드로 떴어요(직접 정해 주세요). ` : `AI가 메모 ${A.count}건을 읽었어요. `) + `확실한 것은 처리했고(보라색 「AI가 처리」 표시가 붙은 카드 · [바꾸기]로 고칠 수 있어요), 애매한 것은 입력칸에 채워 두었으니 남은 카드만 확인해 주세요.`;
        if (!A.running && !A.done && !msg.classList.contains('err')) msg.textContent = A.note || '판정이 끝나면 애매한 메모를 AI가 한 번 더 읽어 카드에 채워 줘요(대표 PC의 창구가 켜져 있어야 해요).';
    }
    // auto = 판정 직후 자동 시작(#520). 읽을 메모가 앞서 읽은 것과 같으면 다시 읽지 않는다(판정을 다시 해도 앞선 결과를 그대로 쓴다).
    async function aiRead(auto) {
        if (st.ai.running || st.busy || !st.judged || st.stale) return;
        const groups = aiCollect(), msg = $('fo-ai-msg'), sig = aiSig(groups), prev = st.ai;
        if (auto && (!groups.length || (prev.sig === sig && (prev.done || prev.failed)))) return;   // 같은 묶음이 실패했으면 자동으로는 다시 올리지 않는다(버튼으로)
        msg.classList.remove('err');
        if (!groups.length) { msg.textContent = 'AI가 읽을 메모가 없어요.'; return; }
        // 앞서 읽은 결과는 새 결과가 올 때까지 그대로 둔다(AI 때문에 뜬 카드와 그 카드의 사람 결정이 읽는 동안 사라지지 않게)
        st.ai = Object.assign(newAi(), { running: true, gen: (prev.gen || 0) + 1, items: groups, t0: Date.now(), sig, byKey: prev.byKey, memo: prev.memo, memoAsk: prev.memoAsk, tag: prev.tag, hint: prev.hint, tailAsk: prev.tailAsk, seen: auto ? prev.seen : new Set(), done: prev.done, count: prev.count });   // 버튼으로 다시 읽히면 아직 안 정한 카드는 새 결과로 다시 채운다
        const A = st.ai; let waitOnly = false; if (prev.failed && st.judged) renderSummaryOnly();   // #583-f: 다시 읽는 동안에는 「메모 확인」 카드를 걷는다
        syncAi(); syncMake(); syncInput(); msg.textContent = `메모 ${groups.length}건을 창구에 올리는 중이에요`;
        try {
            const s = S();
            const r = await window.api('/api/agent-office/final-order/memo-read', 'POST', { shipDate: s.shipDate, realToday: st.cal.realToday, shipDays: st.cal.shipDays, items: groups.map((g, i) => ({ i, memo: g.memo, buyer: g.buyer, recv: g.recv, qty: g.qty, cards: g.cards, hint: g.hint, unit: g.unit })) });
            if (!r || !r.ok || !r.id) throw new Error((r && (r.message || r.error)) || '요청을 올리지 못했어요');
            A.id = r.id;
            for (;;) {
                await sleep(3000);
                if (!A.running || st.ai !== A) return;
                const q = await window.api('/api/agent-office/final-order/memo-read/' + A.id), sec = Math.round((Date.now() - A.t0) / 1000);
                if (q && q.state === 'done') { A.running = false; aiApply(q.data); break; }
                if (q && q.state === 'fail') throw new Error(q.message || '창구가 처리하지 못했어요');
                waitOnly = !!(q && q.status === '대기');
                msg.textContent = (q && q.status === '대기' ? (sec > 40 ? '창구가 아직 집지 않았어요. 대표 PC가 꺼져 있으면 AI 읽기를 쓸 수 없어요([그만두기]를 누르고 카드로 확인해도 돼요)' : '창구에 올렸어요') : `AI가 메모 ${groups.length}건을 읽고 있어요`) + ` · ${sec}초`;
                if (sec > 900) throw new Error('15분이 지나도 끝나지 않았어요');
            }
        } catch (err) { A.failed = true; A.off = waitOnly; msg.textContent = '⚠ AI 읽기를 못 했어요: ' + (err && err.message ? err.message : err) + ' — 카드로 직접 확인해 주세요.'; msg.classList.add('err'); }
        finally {
            const id = A.id; A.running = false; A.id = 0;
            if (id) { try { await window.api('/api/agent-office/final-order/memo-read/' + id, 'DELETE'); } catch (_) { } }   // 손님 글을 서버에 남기지 않는다
            syncAi(); syncMake(); syncInput();
            if (A.failed && st.ai === A && st.judged && !st.busy && (st.phase === 'review' || st.phase === 'result')) renderSummaryOnly();   // #583-f: 못 읽은 메모를 카드로
        }
    }
    function aiApply(data) {
        const A = st.ai, byI = new Map(((data && Array.isArray(data.items)) ? data.items : []).map(r => [Number(r && r.i), r]));
        let n = 0;
        A.byKey = new Map();
        A.items.forEach((g, i) => {
            const r0 = byI.get(i); if (!r0) return; n++;
            const mt = aiMemoText(r0, g.memo), sd = r0.sender && String(r0.sender.name || '').trim() ? r0.sender : null;
            const r = { ship: ['go', 'hold', 'ask'].includes(r0.ship) ? r0.ship : 'ask', ship_date: /^\d{4}-\d{2}-\d{2}$/.test(String(r0.ship_date || '')) ? r0.ship_date : null,
                sender: sd ? { name: String(sd.name).trim().replace(/\s*(드림|올림)$/, '').slice(0, 20), phone: String(sd.phone || '').trim().slice(0, 14), addr: String(sd.addr || '').trim().slice(0, 120) } : null,
                split: !!r0.split, sure: r0.sure === true && mt.safe, why: String(r0.why || '').slice(0, 60), memoText: mt.text,
                tail: typeof r0.tail === 'string' && !/[\r\n]/.test(r0.tail) ? normTail(r0.tail) : '' };   // #525: 품목 뒤에 붙일 말(「17과로!」) — 자동으로 붙이지 않고 카드에서 사람이 확인
            if (r.split && r.ship === 'go') r.ship = 'ask';
            g.keys.forEach(k => A.byKey.set(k, r));
        });
        A.count = n; A.total = A.items.length; A.partial = n < A.items.length;   /* #1186 답이 일부만 온 경우 = 못 읽은 메모를 「메모 확인」 카드로(아래 st.ai.partial) */ A.done = true;
        aiToCards();
    }
    // AI 판정을 카드에 반영한다(판정을 다시 해 카드가 새로 생겨도 부른다). 사람이 이미 정했거나 [바꾸기]로 되돌린 카드는 건드리지 않는다.
    function aiToCards() {
        const A = st.ai; if (!A.done) return;
        // 사람이 적다 만 글을 먼저 떠 둔다(AI가 읽는 동안에도 카드를 고칠 수 있다) · 입력 중이던 칸은 다시 그린 뒤 되찾는다
        st.skipDraftSave = false; saveDrafts();
        const act = document.activeElement, actCard = act && act.closest ? act.closest('#fo-cards .fo-card') : null;
        const focus = actCard && act.dataset && act.dataset.f ? { id: actCard.dataset.id, f: act.dataset.f, a: act.selectionStart, b: act.selectionEnd } : null;
        const memoDec = new Map([...st.dec].filter(([id]) => /^memo:/.test(id)));   // #583 ①: AI 때문에 생긴 배송메세지 카드의 결정 — 아래 첫 buildCards(AI 값 비운 상태)가 「사라진 카드」로 보고 지우므로 떠 두었다가 되살린다
        A.memo = new Map(); A.memoAsk = new Map();
        A.tailAsk = new Map(); A.byKey.forEach((r, k) => { if (r.tail && r.ship === 'go') A.tailAsk.set(k, r.tail); });
        buildCards();
        const carded = new Set(); st.cards.forEach(cd => { if (AI_KIND[cd.type]) keysOf(cd).forEach(k => carded.add(k)); });
        const byKeyE = new Map(S().merged.map(e => [keyOf(e), e]));
        const memoRaw = e => String(e.conv['배송메세지'] || '').replace(/\r/g, '').trim();
        const unitFine = k => { const e = byKeyE.get(k); return !e || unitOk(memoRaw(e), unitOf(e)); };
        S().merged.forEach(e => {   // 카드가 없는 주문의 배송메세지: 확실하면 바로(동·호수가 배송지와 다르면 확실로 보지 않는다), 아니면 「남길 글」을 채운 카드로
            const k = keyOf(e), r = A.byKey.get(k); if (!r || carded.has(k) || r.ship !== 'go' || r.sender) return;
            const orig = memoRaw(e); if (r.memoText === orig && !r.tail && r.sure) return;   // #680(대표 10/13 선물용 + 사이즈 메모가 조용히 그대로 나감): 글이 원문과 같아도 AI 가 확실하지 않다고 하면 넘기지 않고 카드로(사람 확인)
            A.memoAsk.set(k, r.memoText);   // #583 ①(대표 10/8 「AI 수정 건은 다 볼 수 있게」): 확실한 것도 카드 없이 조용히 바꾸지 않고 「배송메세지」 카드로 만들어 아래에서 AI가 닫는다(결과 파일 값은 같다)   // 품목 뒤에 붙일 말이 있으면 늘 카드로(사람 확인)
        });
        buildCards(); memoDec.forEach((v, id) => { if (!st.dec.has(id) && st.cards.some(cd => cd.id === id)) st.dec.set(id, v); }); applyOrderDecisions();
        const same = (a, b) => ['name', 'phone', 'addr', 'memo'].every(f => String((a && a[f]) || '') === String((b && b[f]) || ''));
        st.cards.forEach(cd => {
            if (!AI_KIND[cd.type] || closed(cd) || A.seen.has(cd.id)) return;
            const r = A.byKey.get(keysOf(cd)[0]); if (!r) return; A.seen.add(cd.id);
            const tag = v => { st.dec.set(cd.id, v); A.tag.set(cd.id, r.why || 'AI 판단'); };
            // #520 절충(대표 10/4 밤 「AI가 확실한 건 알아서 처리 · 애매한 문구만 사람에게」): 보내는이·배송메세지 카드는 ①AI가 확실 ②안전장치 통과(r.sure 에 들어 있음) ③메모의 동·호수 = 배송지 일 때만 닫는다.
            //   그 밖에는 입력칸만 채우고 이유를 적어 사람이 누르게 한다. 사람이 이미 고쳐 적은 칸은 닫지도 덮지도 않는다.
            const unitBad = !keysOf(cd).every(unitFine), closable = r.sure && !unitBad && !r.tail && !cd.tail && !keysOf(cd).some(k => A.tailAsk.has(k));   // 품목 뒤에 붙일 말이 걸린 카드는 닫지 않는다(한 카드에 묶인 주문 중 하나라도)
            const note = t => A.hint.set(cd.id, t + (r.why ? ' · ' + r.why : '') + (unitBad ? ` · 메모의 동·호수가 배송지(${unitOf(byKeyE.get(keysOf(cd)[0]))})와 달라요 — 확인해 주세요` : r.sure ? '' : ' · AI도 확실하지 않대요'));
            if (cd.recheck) return;   // #583 ⑤: 직원 메모 줄 때문에 뜬 카드는 AI가 닫지 않는다(AI는 손님 메모만 본다)
            if (cd.type === 'order') { if (r.sure && r.ship === 'go') tag('send'); else if (r.sure && r.ship === 'hold') { tag('excl'); if (r.ship_date) A.tag.set(cd.id, (r.why || 'AI 판단') + ' · ' + md(r.ship_date) + ' 발송'); } }
            else if (cd.type === 'split') { if (r.sure && !r.split && r.ship === 'go') tag('all'); }
            else if (cd.type === 'sender-order') {
                const base = { name: cd.sender.name || '', phone: cd.sender.phone || '', addr: cd.sender.addr || '', memo: cd.sender.memo || '' }, cur = st.draft.get(cd.id);
                if (cur && !same(cur, base)) { note('AI가 읽은 값은 넣지 않았어요(직접 고쳐 적은 글이 있어요)'); return; }
                if (closable) { st.draft.delete(cd.id); tag(r.sender ? { use: true, name: r.sender.name, phone: r.sender.phone, addr: r.sender.addr, memo: r.memoText } : { use: false }); }
                else if (r.sender) { st.draft.set(cd.id, { name: r.sender.name, phone: r.sender.phone, addr: r.sender.addr, memo: r.memoText, ...(r.tail ? { tail: r.tail } : {}) }); note(r.tail ? 'AI가 읽은 값이에요(품목 뒤에 붙일 말 포함 — 확인해 주세요)' : 'AI가 읽은 값이에요'); }
                else note('AI는 보내는이를 바꿔 달라는 글이 아니라고 봤어요');
            } else if (cd.type === 'memo-edit') {
                const cur = st.draft.get(cd.id);
                if (cur && String(cur.memo || '') !== String(cd.memo.rest || '') && String(cur.memo || '') !== r.memoText) { note('AI가 읽은 값은 넣지 않았어요(직접 고쳐 적은 글이 있어요)'); return; }
                if (closable && keysOf(cd).every(k => { const x = A.byKey.get(k); return x && x.sure && x.memoText === r.memoText; })) { st.draft.delete(cd.id); tag({ use: true, memo: r.memoText }); }
                else { st.draft.set(cd.id, { memo: r.memoText, ...(r.tail ? { tail: r.tail } : {}) }); note(r.tail ? 'AI가 읽은 값이에요(품목 뒤에 붙일 말 포함 — 확인해 주세요)' : 'AI가 읽은 값이에요'); }
            }
        });
        st.out = null; $('fo-result').hidden = true; st.skipDraftSave = true; renderSummaryOnly();
        if (focus) { const el = [...document.querySelectorAll('#fo-cards .fo-card')].find(c => c.dataset.id === focus.id); const f = el && el.querySelector(`[data-f="${focus.f}"]`); if (f) { f.focus({ preventScroll: true }); try { f.setSelectionRange(focus.a, focus.b); } catch (_) { } } }
    }
    document.addEventListener('click', e => {
        const b = e.target.closest && e.target.closest('#fo-ai-read, #fo-ai-stop'); if (!b) return;
        if (b.id === 'fo-ai-read') aiRead(false); else { st.ai.running = false; st.ai.failed = true; st.ai.off = true; st.ai.note ='AI 읽기를 그만뒀어요. 카드로 직접 확인해 주세요.'; syncAi(); syncMake(); syncInput(); if (st.judged && !st.busy) renderSummaryOnly(); }
    });

    // ── #525(대표 GO 10/5) 클코와 대화하는 칸 — 말로 고치기 · 제주 건 · 정리 기록 ─────────────────────────
    //   직원이 대화 칸에 직접 적은 말만 주문을 바꾼다(받는 분·주소·수량·품목 이름 포함). AI가 손님 메모만 보고 스스로 그 칸들을 바꾸는 일은 없다.
    //   AI에게는 지시 글과 「후보 주문」의 이름·옵션·수량·메모·동호수·거래처·상태만 보낸다(주소 전체·전화는 보내지 않는다).
    //   돌아온 actions 는 화면이 검사한다(주소·받는 분 글자는 사람이 적은 글 안에 있어야 함 · 품목 이름은 단가표에 있는 이름만) → 「바뀔 내용」을 보여 주고 [적용]을 눌러야 바뀐다.
    st.patch = new Map(); st.patchSrc = new Map(); st.chat = { log: [], cand: [], pending: null, running: false, id: 0, t0: 0 }; st.logId = 0;
    const LILAC = 'E4DFEC';   // 말로 바꾼 칸(연보라) — 연파랑(보내는이)·연노랑(확인)·연주황(사이즈)·노랑(제주)과 겹치지 않게
    function patchStyle(base) { return Object.assign({}, base || {}, { fill: { patternType: 'solid', fgColor: { rgb: LILAC } } }); }
    // 품목 뒤 「요청 꼬리」(「 17과로!」 — v2 의 「 S사이즈로!」와 같은 꼴). 품목 이름은 그대로 두고 옵션 칸 끝에만 붙인다 → 거래처 찾기는 꼬리를 떼고, 수량 표에는 따로 한 줄(주황).
    //   tailOf: 대화로 시킨 것(st.patch.tail — '' = 꼬리 떼기)이 먼저, 없으면 카드에서 사람이 [이대로 넣기]로 확인한 것. undefined = 손대지 않음.
    const inCatalog = n => Object.values(st.byPartner || {}).some(a => (a || []).includes(n));
    // #554(대표 확정 10/6): 사이즈(2S·S·M) 지정 품목 = 귤 로얄과(선물용 제외) — app.js addSizeSuffix 와 같은 기준
    const sizeItem = s => { s = String(s || ''); return /귤/.test(s) && /로얄과/.test(s) && !/선물용/.test(s); };
    const normTail = t => { const x = String(t == null ? '' : t).replace(/\s+/g, ' ').trim().slice(0, 80); return x && !x.endsWith('!') ? x + '!' : x; };
    // #1368 동봉물 꼬리(「 -동봉물 이름」 · 맨 끝) = 떼고 꼬리 처리 → 끝에 다시(「동봉물」 글자 없으면 종전과 같은 값)
    const dongSp = s => (core().splitDong ? core().splitDong(String(s == null ? '' : s)) : { base: String(s == null ? '' : s), dong: '' });
    const dongBase = s => dongSp(s).base;
    const withTail = (name, t) => { const d = dongSp(name); return core().stripTail(d.dong ? d.base : name, inCatalog) + (t ? ' ' + t : '') + (d.dong ? ' -동봉물 ' + d.dong : ''); };
    // #601 박스별 꼬리 — boxes = [{ tail: '○사이즈로!' | null, qty }] · 합이 그 주문 박스 수와 같을 때만 쓴다(수량을 말로 바꿨으면 버린다).
    //   사람이 카드에서 정한 것(st.patch.boxes)이 먼저 · 사람이 꼬리 하나로 정했으면(st.patch.tail) 박스별은 없음 · 그다음 메모 줄(st.sizeBoxes)
    const boxLabel = t => (t ? String(t).replace(/사이즈로!$/, '').replace(/로!$/, '') : '꼬리 없음');
    const boxText = bx => bx.map(b => (b.skip ? '이번에 안 보냄' : b.tail ? String(b.tail).replace(/로!$/, '') : '꼬리 없음') + ' ' + b.qty + '박스').join(' · ');   // #607(대표 10/9 「직원도 알게」): 「S 1 · M 1」 → 「S사이즈 1박스 · M사이즈 1박스」(과수는 「15과 1박스」)
    const boxGroup = tails => { const out = []; tails.forEach(t => { t = t || null; const g = out.find(x => x.tail === t); if (g) g.qty++; else out.push({ tail: t, qty: 1 }); }); return out; };
    const boxFlat = bx => bx.flatMap(b => Array(b.qty).fill(b.tail || ''));
    // #611: 박스 묶음에 옵션명(opt)·받는 분(rcpt { name, tel, tel2, addr, memo })이 붙을 수 있다 — 없으면 종전 꼴({ tail, qty }) 그대로
    const boxGroupX = arr => { const out = []; arr.forEach(b => { const k = BOX_F.map(f => b[f] || '').join('\u0001'); let g = out.find(x => x.k === k); if (g) { g.qty++; return; } g = { k, tail: b.t || null, qty: 1 }; if (b.s) g.skip = true; if (b.o) g.opt = b.o;
        if (b.n || b.p || b.p2 || b.a || b.m) { g.rcpt = {}; if (b.n) g.rcpt.name = b.n; if (b.p) g.rcpt.tel = b.p; if (b.p2) g.rcpt.tel2 = b.p2; if (b.a) g.rcpt.addr = b.a; if (b.m) g.rcpt.memo = b.m; }
        if (b.sn || b.sp) { g.sender = {}; if (b.sn) g.sender.name = b.sn; if (b.sp) g.sender.phone = b.sp; }   // #1021 박스별 보내는 분
        out.push(g); }); out.forEach(g => { delete g.k; }); return out; };
    const boxExpand = bx => bx.flatMap(g => Array(g.qty).fill(0).map(() => { const r = g.rcpt || {}, sd = g.sender || {}; return { t: g.tail || '', o: g.opt || '', n: r.name || '', p: r.tel || '', p2: r.tel2 || '', a: r.addr || '', m: r.memo || '', s: g.skip ? '1' : '', sn: sd.name || '', sp: sd.phone || '' }; }));
    const boxHasX = bx => !!bx && bx.some(g => g.opt || g.rcpt || g.sender);
    const boxSkipN = bx => (bx ? bx.reduce((n, g) => n + (g.skip ? g.qty : 0), 0) : 0);   // #618 이번에 안 보내는 박스 수
    const boxSkipNos = bx => { let n = 0; const out = []; (bx || []).forEach(g => { for (let i = 0; i < g.qty; i++) { n++; if (g.skip) out.push(n); } }); return out; };
    // 박스별로 무엇을 바꿨는지(화면 글) — 주소·번호 글자는 싣지 않는다(결과 파일의 연보라 칸에서 본다)
    function boxExtraText(bx) { let n = 0; const out = []; bx.forEach(g => { const no = Array(g.qty).fill(0).map(() => ++n).join('·'), w = []; if (g.opt) w.push('옵션 ' + g.opt); const r = g.rcpt; if (r) { const x = [r.name ? '받는 분 ' + r.name : '', r.tel || r.tel2 ? '번호' : '', r.addr ? '주소' : '', r.memo ? '배송메세지' : ''].filter(Boolean); if (x.length) w.push(x.join('·') + ' 바꿈'); } const sd = g.sender; if (sd) w.push('보내는 분 ' + (sd.name || '') + (sd.phone ? (sd.name ? '·' : '') + '번호' : '') + ' 바꿈');   /* #1021 */ if (w.length) out.push('박스' + no + ' ' + w.join(' · ')); }); return out.join(' / '); }
    // 지금 나갈 받는 분(말·카드로 바꾼 값 포함) — 직접 고치기 칸의 기본값이자 「바꿨는가」의 기준
    const rcptOf = e => { const p = st.patch.get(keyOf(e)) || {}; return { n: String(p.recv != null ? p.recv : (e.conv['수취인명'] || '')), p: String(p.rtel != null ? p.rtel : (e.conv['수취인연락처1'] || '')), p2: String(p.rtel2 != null ? p.rtel2 : (e.conv['수취인연락처2'] || '')), a: addrOf(e), m: p.memo != null ? String(p.memo) : String(e.conv['배송메세지'] || '').replace(/\r/g, '').trim() }; };
    const BOX_BAD_TIP = b => b.kind === 'size' ? `로얄과 사이즈가 아니에요(2S·S·M) — 「${b.size}」 사이즈는 붙이지 않았어요. 2S·S·M 가운데 하나로 메모 줄을 고쳐 적어 주세요.` : `박스별 사이즈를 못 읽었어요(${b.why}) — 「번호 S사이즈 1건 M사이즈 1건」처럼 사이즈마다 건수를 붙여 적어 주세요. 지금은 사이즈를 하나도 붙이지 않았어요.`;
    function boxesOf(e) {
        const k = keyOf(e), p = st.patch.get(k); let bx = null;
        if (p && p.boxes) bx = p.boxes; else if (p && p.tail != null) return null; else bx = (st.omBoxes && st.omBoxes.get(k) && st.omBoxes.get(k).g) || (st.sizeBoxes && st.sizeBoxes.get(k)) || null;   // #1021 메모함 박스별 카드 > 메모 줄 글
        return bx && bx.length && bx.reduce((n, b) => n + b.qty, 0) === qtyNow(e) ? bx : null;
    }
    function tailOf(e) {
        if (boxesOf(e)) return undefined;   // #601: 박스별 꼬리는 파일 만들 때 줄을 나눠 붙인다
        const k = keyOf(e), p = st.patch.get(k); if (p && p.tail != null) return p.tail;
        if (st.sizeTail && st.sizeTail.has(k)) return st.sizeTail.get(k);   // #548 직원이 메모 줄에 적은 사이즈(손님 메모로 붙은 꼬리보다 먼저)
        for (const id of [st.memoCard && st.memoCard.get(k), st.sambCard && st.sambCard.get(k)]) { const d = id ? liveDec(id) : null; if (d && d.use && d.tail) return normTail(d.tail); }
        return undefined;
    }
    function optOf(e) { const p = st.patch.get(keyOf(e)), base = String((p && p.opt != null ? p.opt : e.conv['옵션정보']) || ''), t = tailOf(e); return t === undefined ? base : withTail(base, t); }
    const addrOf = e => { const p = st.patch.get(keyOf(e)); return String((p && p.addr != null ? p.addr : (e.conv['배송지'] || rawOf(e)['통합배송지'])) || ''); };
    const qtyNow = e => { const p = st.patch.get(keyOf(e)); return p && p.qty != null ? p.qty : qtyOf(e); };
    const whoOf = e => { const b = buyerName(e), r = String(e.conv['수취인명'] || ''); return b + (r && r !== b ? ' → ' + r : ''); };
    const partnerShort = opt => { const c = core(), p = c.partnerOf(opt, st.byPartner || {}) || st.dec.get('pick:' + opt) || null; return p ? c.shortPartner(p) : ''; };
    // 제주도 배송(주소가 「제주」로 시작 — 택배사 양식에서 맨 아래 노란 줄과 같은 기준) 거래처별 건수
    // #932: 박스 수도 같이 셈(주문 = qtyNow · 현금 줄 = qty — chatSummary 거래처별 집계와 같은 셈법)
    function jejuTally() {
        const c = core(), m = new Map(); if (!c || !st.byPartner) return m;
        Object.keys(st.byPartner).forEach(p => m.set(c.shortPartner(p), { n: 0, q: 0 }));
        const add = (opt, addr, q) => { if (!c.isJeju(addr)) return; const k = partnerShort(opt) || '거래처 미정'; const x = m.get(k) || { n: 0, q: 0 }; x.n++; x.q += q; m.set(k, x); };
        S().merged.forEach(e => { if (goingOut(e)) add(optOf(e), addrOf(e), qtyNow(e)); });
        (cashLive()).forEach(r => add(String(r.opt || ''), String((r.cells || [])[8] || ''), Number(r.qty) || 0));
        return m;
    }
    function jejuCount() { return new Map([...jejuTally()].map(([k, x]) => [k, x.n])); }
    // 건수 == 박스 수면 「2건」 · 다르면 「2건(3박스)」(대표 11/1)
    function jejuText() { const m = jejuTally(); return m.size ? [...m].map(([k, x]) => `${k} ${x.n ? x.n + '건' + (x.q !== x.n ? `(${x.q}박스)` : '') : '없음'}`).join(' · ') : '없음'; }
    // #839(대표 「스토어 양식 안 받아도 되게 · 그 파일에서 보던 정산예정금액을 띄워 줘」): 만든 스토어 시트의 「정산예정금액」 칸(U · 21번째)을 줄마다 더한다 = 파일과 1원까지 같음 · 네이버만(쿠팡·자사몰 칸 없음)
    function storeSettle(ws) {
        const XLSX = window.XLSX, out = { sum: 0, n: 0, none: 0 }; if (!ws || !ws['!ref']) return out;
        const rg = XLSX.utils.decode_range(ws['!ref']);
        for (let r = 2; r <= rg.e.r; r++) {
            out.n++; const c = ws[XLSX.utils.encode_cell({ r, c: 20 })];
            const v = !c ? NaN : c.t === 'n' ? Number(c.v) : String(c.v == null ? '' : c.v).trim() === '' ? NaN : Number(String(c.v).replace(/[^\d.-]/g, ''));
            if (Number.isFinite(v)) out.sum += v; else out.none++;
        }
        out.sum = Math.round(out.sum); return out;
    }
    function bizSettleText() { const f = (st.files || []).find(x => x.kind === 'store' && x.biz); if (!f || !f.settle) return ''; const x = f.settle; return `${x.sum.toLocaleString('ko-KR')}원 · ${x.n}건${x.none ? ` (값 없음 ${x.none}건)` : ''}`; }   // #1197 직영몰 정산예정 = 따로 한 줄(0건이면 안 보임)
    function settleText() { const f = (st.files || []).find(x => x.kind === 'store' && !x.biz); if (!f || !f.settle) return ''; const x = f.settle; return `${x.sum.toLocaleString('ko-KR')}원 · ${x.n}건${x.none ? ` (값 없음 ${x.none}건)` : ''}`; }
    // #1059(대표 11/9) 고친 칸마다 출처 — st.patchSrc: 주문 key → Map(칸 → 'chat' 대화 | 'card' 카드 [적용]·발송일 뒤집기) · 표식 없는 칸 = 종전 「말로」
    function markSrc(k, fields, src) { if (!st.patchSrc) st.patchSrc = new Map(); const m = st.patchSrc.get(k) || new Map(); fields.forEach(f => m.set(f, src)); st.patchSrc.set(k, m); }
    function srcOf(k, f) { const m = st.patchSrc && st.patchSrc.get(k); return m && m.get(f) === 'card' ? 'card' : 'chat'; }
    // 머리 글 = 「말로 바꾼 것 n건 · 직접 수정 m건」(0건 쪽 생략) · 꼬리표는 직접 수정이 하나라도 있을 때만(말로만 있으면 종전 글 그대로)
    function patchHead(items) { const c = items.filter(x => x.src !== 'card').length, d = items.length - c; return [c ? `말로 바꾼 것 ${c}건` : '', d ? `직접 수정 ${d}건` : ''].filter(Boolean).join(' · '); }
    const srcTag = (items, x) => items.some(y => y.src === 'card') ? `<i class="fo-src" data-src="${x.src}">${x.src === 'card' ? '직접' : '말'}</i>` : '';
    // 말로 바꾼 것 목록 — screen = 화면용(값 포함) · log = 정리 기록용(주소 글자는 넣지 않는다)
    function patchItems() {
        const byKey = new Map(S().merged.map(e => [keyOf(e), e])), out = [], groups = new Map();
        st.patch.forEach((p, k) => {
            const e = byKey.get(k); if (!e) return; const who = whoOf(e), b = buyerName(e);
            const add = (kind, screen, log, f) => out.push({ key: k, kind, screen: `${kind}: ${screen}`, log, src: srcOf(k, f) });
            if (p.addr != null) add('주소 변경', who, b, 'addr');   // 목록·정리 기록에는 이름만(주소 글자는 넣지 않는다 — 바뀐 주소는 결과 파일의 연보라 칸에서 본다)
            if (p.recv != null) add('받는 분 변경', `${who} → ${p.recv}`, `${b}: ${e.conv['수취인명'] || ''} → ${p.recv}`, 'recv');
            if (p.qty != null) add('수량 변경', `${who} — ${qtyOf(e)} → ${p.qty}박스`, `${b}: ${qtyOf(e)} → ${p.qty}박스`, 'qty');
            if (p.optAll) { const g = groups.get(p.optAll) || []; g.push(k); groups.set(p.optAll, g); }
            else if (p.opt != null) add('품목 이름 변경', `${who} — ${e.conv['옵션정보']} → ${p.opt}`, `${e.conv['옵션정보']} → ${p.opt}`, 'opt');
            if (p.tail != null) add('품목 뒤 요청', `${who} — ${p.tail ? '「' + p.tail + '」' : '꼬리 뗌'}`, `${b}: ${p.tail || '꼬리 뗌'}`, 'tail');
if (p.boxes && boxesOf(e)) add('박스별 꼬리', `${who} → ${boxText(p.boxes)}`, `${b}: ${boxText(p.boxes)}`, 'boxes');   // #601
            if (p.boxes && boxesOf(e) && boxHasX(p.boxes)) add('박스별', `${who} → ${boxExtraText(p.boxes)}`, `${b}: 박스별 받는 분·옵션 바꿈`, 'boxes');   // #611
            if (p.rtel != null || p.rtel2 != null) add('받는 분 번호 변경', who, b, p.rtel != null ? 'rtel' : 'rtel2');   // 번호 글자는 싣지 않는다
                        if (p.sender && p.sender.name) add('보내는이 변경', `${who} — ${p.sender.name} 드림`, `${b}: ${p.sender.name} 드림`, 'sender');
            if (p.memo != null) add('배송메세지 변경', `${who} — 「${p.memo || '기본 문구'}」`, b, 'memo');
            if (p.excl === true) add(p.exclBy === 'card' ? '오늘 발송 제외' : '오늘 제외', who, b, 'excl');
            if (p.excl === false) add('오늘 발송으로', who, b, 'excl');
        });
        // #535: 품목 통째로 바꾼 묶음은 한 줄로(되돌리기 = 그 묶음 전부)
        groups.forEach((ks, gid) => { const g = (st.optAll && st.optAll.get(gid)) || { from: '', to: '' }; out.push({ key: 'all:' + gid, kind: '품목 통째로 변경', screen: `품목 통째로 변경 ${ks.length}건: ${g.from} → ${g.to}`, log: `${g.from} → ${g.to} (${ks.length}건)`, src: 'chat' }); });
        return out;
    }
    const patchLines = () => patchItems().map(x => x.screen);
    function renderPatches() {
        const el = $('fo-patches'); if (!el) return; const items = patchItems();
        const keys = [...new Set(items.map(x => x.key))];
        el.innerHTML = items.length ? `<b>${patchHead(items)}</b><ul>${keys.map(k => `<li><span>${items.filter(x => x.key === k).map(x => srcTag(items, x) + esc(x.screen)).join(' · ')}</span><button type="button" class="fo-btn sm" data-unpatch="${esc(k)}">되돌리기</button></li>`).join('')}</ul>` : '';
    }
    // #526: 에이전트 오피스 「내 지시」 대화 보기와 같은 모양(시간 표시는 없음) — 내 말 = 오른쪽 연한 인디고 말풍선 · 클코 답 = 왼쪽 인디고 띠 카드(「클코 답변」 배지 · 본문 · 아래 버튼 띠)
    function renderChat() {
        const el = $('fo-chat-log'); if (!el) return; const C = st.chat;
        const ai = (inner, acts, attr) => `<div class="fo-bub ai"${attr || ''}><div class="fo-a${acts ? ' has-acts' : ''}"><span class="fo-a-label">클코 답변</span>${inner}</div>${acts || ''}</div>`;
        el.innerHTML = C.log.map((m, i) => {
            if (m.preview) {
                const live = C.pending && C.pending.at === i;
                // #528 주소 줄: 도로명 주소 검색 결과(확인됨 / 후보 고르기 / 못 찾음 → 그대로 넣을지 묻기)
                const addrHtml = (x, idx) => { const Q = x.addrQ; if (!Q) return ''; const on = v => (String(Q.sel) === String(v) ? ' on' : ''), btn = (v, t) => (live ? `<button type="button" class="fo-btn sm fo-addr-opt${on(v)}" data-addr-pick="${idx}:${v}" aria-pressed="${String(Q.sel) === String(v)}">${esc(t)}</button>` : '');
                    if (Q.sel === 'skip') return `<div class="fo-addr" data-addr-state="skip"><span class="fo-addr-note">이 주소는 넣지 않아요.</span></div>`;
                    if (Q.state === 'one') return `<div class="fo-addr" data-addr-state="one"><span class="fo-addr-ok">도로명 주소 확인됨</span></div>`;
                    if (Q.state === 'multi') return `<div class="fo-addr" data-addr-state="multi"><span class="fo-addr-note">비슷한 주소가 여러 개예요. 맞는 것을 골라 주세요.</span><div class="fo-addr-opts">${Q.cands.map((c, k) => btn(k, c.part + (c.bd ? ` (${c.bd})` : ''))).join('')}${btn('raw', '적은 그대로 넣기')}</div></div>`;
                    return `<div class="fo-addr" data-addr-state="${Q.state}"><span class="fo-addr-note">${Q.state === 'fail' ? `주소 검색을 하지 못했어요${Q.err ? `(${esc(Q.err)})` : ''}` : '주소를 찾지 못했어요'} — 적은 글자 그대로 넣을까요?</span><div class="fo-addr-opts">${btn('raw', '그대로 넣기')}${btn('skip', '취소')}</div></div>`; };
                const list = `<ul class="fo-a-list">${m.preview.map((x, idx) => `<li class="${x.ok ? '' : 'bad'}">${esc(x.line)}${x.ok || (x.addrQ && x.addrQ.sel === 'skip') ? '' : ' — ' + esc(x.why)}${addrHtml(x, idx)}</li>`).join('')}</ul>`;
                const need = live && m.preview.some(addrNeedsPick);
                const acts = `<div class="fo-a-acts">${live ? `<button type="button" class="fo-btn sm primary" data-chat="apply"${need ? ' disabled' : ''}>적용</button><button type="button" class="fo-btn sm" data-chat="cancel">취소</button>${need ? '<span class="fo-done">주소를 먼저 골라 주세요</span>' : ''}` : `<span class="fo-done">${esc(m.state || '')}</span>`}</div>`;
                return ai(`<p>${esc(m.text)}</p>${list}`, acts, ` data-chat-preview="${live ? 'open' : 'closed'}"`);
            }
            return m.who === 'me' ? `<div class="fo-bub me"><p>${esc(m.text)}</p></div>` : ai(`<p>${esc(m.text)}</p>`);
        }).join('') + (C.running ? `<div class="fo-bub ai live" data-chat-live="1"><div class="fo-a"><span class="fo-a-label">클코 답변 · 쓰는 중</span><p id="fo-chat-live">${esc(C.live || '클코에게 물어보는 중이에요')}</p></div></div>` : '');
        el.hidden = !el.innerHTML;
        const last = el.lastElementChild; if (last && typeof last.scrollIntoView === 'function' && C.log.length) { if (anchorLive()) el.scrollTop = el.scrollHeight; else last.scrollIntoView({ block: 'nearest' }); }   // #583-j: 카드에서 고치는 중이면 대화 칸으로 화면을 끌고 가지 않는다(검증에서 발견 — 「다시 만들었어요」 한 줄이 화면을 아래로 내렸다)
    }
    const chatLive = t => { st.chat.live = t; const el = $('fo-chat-live'); if (el) el.textContent = t; else renderChat(); };
    function syncChat() {
        const sec = $('fo-chat'); if (!sec) return; const C = st.chat;
        sec.hidden = !(st.loaded && (st.phase === 'review' || st.phase === 'result'));
        $('fo-chat-send').disabled = C.running || st.busy || !st.judged || !!C.pending;
        $('fo-chat-input').disabled = C.running;
        $('fo-chat-stop').hidden = !C.running;
        $('fo-chat-log').hidden = !C.log.length && !C.running;   // 대화가 없으면 빈 대화 틀을 보이지 않는다
        renderPatches();
    }
    // ── #572(대표 10/7) 메모 칸 = 규칙이 먼저, 틀 밖은 클코가 ───────────────────────────────────────────
    // 입력삭제 손님의 사이즈 지정(「번호 입력o삭제x 2S사이즈」): 입력삭제 주문은 택배사 양식에서 빠지고 현금파일 주소 줄이 나가므로 그 줄의 옵션에 꼬리를 붙인다(귤 로얄과만 · 이미 꼬리가 있으면 그대로)
    function cashRowsWithSize(rows) {
        const by = new Map(), pb = new Map(), hb = new Map(); (st.sizeLines || []).forEach(z => { if (!z.digits || z.digits.length < 8) return; if (z.parts) pb.set(z.digits, z.parts); else by.set(z.digits, z.size + '사이즈로!'); });   // #601: 박스별 줄은 pb 로 따로
        (st.upLines || []).forEach(u => { const r = st.upRes && st.upRes.get(u.srcLine); if (r && r.size && u.digits && u.digits.length >= 8) by.set(u.digits, r.size + '사이즈로!'); });   // #583 ⑥
        const hand = new Map(); S().merged.forEach(e => { const p = st.patch.get(keyOf(e)); if (e.individual && p && p.tailBy === 'card' && p.tail != null) { const d = buyerTel(e); if (d && d.length >= 8) hand.set(d, p.tail); } });   // #583-g2: 입력삭제 손님 주문에 사람이 넣은 꼬리(품목을 가리지 않는다 — 사람이 정한 것)
        S().merged.forEach(e => { const p = st.patch.get(keyOf(e)); if (e.individual && p && p.boxes) { const d = buyerTel(e); if (d && d.length >= 8) hb.set(d, p.boxes); } });   // #601: 입력삭제 손님 주문에 사람이 정한 박스별 꼬리
        if (!by.size && !hand.size && !pb.size && !hb.size) return rows;
        // #601: 그 번호의 현금파일 줄(박스 수가 맞는 줄)을 박스 묶음 수만큼 나눈다 — 사람이 정한 것이 먼저 · 메모 줄은 귤 로얄과 줄에만
        const cut = (r, bx) => bx.filter(b => !b.skip).map(b => { const o = withTail(String(r.opt || ''), b.tail || ''), cells = r.cells.slice(); cells[4] = o; cells[5] = String(b.qty); return Object.assign({}, r, { opt: o, qty: b.qty, cells }); });
        const plan = new Map();   // 현금 줄 → 박스 묶음
        hb.forEach((bx, dg) => { const sum = bx.reduce((n, b) => n + b.qty, 0), r = rows.find(x => String(x.digits || '') === dg && x.qty === sum); if (r) plan.set(r, bx); });
        pb.forEach((parts, dg) => { if (hb.has(dg) || hand.has(dg)) return; const rs = rows.filter(x => String(x.digits || '') === dg && sizeItem(dongBase(x.opt)) && !/사이즈로!$/.test(dongBase(x.opt))); if (!rs.length) return;   /* #1368 동봉물 줄도 꼬리 뗀 품목으로 */
            const sum = parts.reduce((n, p) => n + p.n, 0), T = rs.reduce((n, x) => n + x.qty, 0);
            if (rs.length > 1 && T === sum) { const flat = parts.flatMap(p => Array(p.n).fill(p.size + '사이즈로!')); let at = 0; rs.forEach(x => { plan.set(x, boxGroup(flat.slice(at, at + x.qty))); at += x.qty; }); return; }
            const x = rs.length === 1 ? rs[0] : rs.filter(y => y.qty === sum).length === 1 ? rs.find(y => y.qty === sum) : null, t = x ? core().boxTails(parts, x.qty) : null; if (t && t.ok) plan.set(x, t.boxes); });
        if (plan.size) rows = rows.flatMap(r => (plan.has(r) ? cut(r, plan.get(r)) : [r]));
        if (!by.size && !hand.size) return rows;
        return rows.map(r => { if (plan.size && [...plan.keys()].some(x => x.no === r.no)) return r; const opt = String(r.opt || ''), dg = String(r.digits || '');
            if (hand.has(dg)) { const o2 = withTail(opt, hand.get(dg)); if (o2 === opt) return r; const c2 = r.cells.slice(); c2[4] = o2; return Object.assign({}, r, { opt: o2, cells: c2 }); }
            const tail = by.get(dg); if (!tail || !sizeItem(dongBase(opt)) || /사이즈로!$/.test(dongBase(opt))) return r;   /* #1368 */
            const opt2 = withTail(opt, tail), cells = r.cells.slice(); cells[4] = opt2; return Object.assign({}, r, { opt: opt2, cells }); });
    }
    // 사진 1장을 긴 변 1600px JPEG data URL 로
    async function imgToDataUrl(file) {
        if (!/^image\//.test(file.type) && !IMG_EXT.test(file.name || '')) throw new Error('사진 파일만 붙일 수 있어요(캡처한 PNG·JPG).');   // #583-A: 종류 칸이 빈 파일은 확장자로
        const url = URL.createObjectURL(file); const im = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('이 사진 형식은 열 수 없어요 — 화면 캡처(PNG·JPG)로 다시 넣어 주세요')); i.src = url; });
        const k = Math.min(1, 1600 / Math.max(im.naturalWidth, im.naturalHeight)), cv = document.createElement('canvas'); cv.width = Math.max(1, Math.round(im.naturalWidth * k)); cv.height = Math.max(1, Math.round(im.naturalHeight * k));
        cv.getContext('2d').drawImage(im, 0, 0, cv.width, cv.height); URL.revokeObjectURL(url);
        return { name: String(file.name || '사진.jpg').slice(0, 60), data: cv.toDataURL('image/jpeg', 0.85), mime: 'image/jpeg' };
    }
    // 클코(창구)에게 묻고 결과 data({ reply, actions })를 받는다 — 대화 칸(chatAsk)과 같은 길 · 받은 뒤 서버 묶음은 지운다
    async function askDesk(ask, img, onTick) {
        const s = S();
        const body = Object.assign({ kind: 'chat', shipDate: s.shipDate, realToday: st.cal.realToday, shipDays: st.cal.shipDays, ask: String(ask).slice(0, 1500), orders: [], catalog: {}, summary: chatSummary(), history: [] }, img ? { image_data: img.data, image_mime: img.mime } : {});
        const r = await window.api('/api/agent-office/final-order/memo-read', 'POST', body);
        if (!r || !r.ok || !r.id) throw new Error((r && (r.message || r.error)) || '요청을 올리지 못했어요');
        const id = r.id, t0 = Date.now(); let idle0 = 0;   // #583-A: 창구는 같은 사람 지시를 하나씩 집는다 — 내 손님 메모 읽기가 도는 동안의 「대기」는 꺼진 것이 아니라 줄 선 것
        try {
            for (;;) {
                await sleep(2000);
                const q = await window.api('/api/agent-office/final-order/memo-read/' + id); let sec = Math.round((Date.now() - t0) / 1000);
                if (onTick) onTick(sec);
                if (q && q.status === '대기') { if (st.ai.running) { idle0 = 0; continue; } if (!idle0) idle0 = Date.now(); sec = Math.round((Date.now() - idle0) / 1000) + 0; if (sec <= 40) continue; }
                if (q && q.state === 'done') return q.data || {};
                if (q && q.state === 'fail') throw new Error(q.message || '클코가 처리하지 못했어요');
                if (q && q.status === '대기') throw new Error('지금은 클코를 쓸 수 없어요(대표 PC의 창구가 꺼져 있어요) — 줄을 직접 틀에 맞춰 적어 주세요');
                if (Date.now() - t0 > 900e3) throw new Error('15분이 지나도 답이 없어요');
            }
        } finally { try { await window.api('/api/agent-office/final-order/memo-read/' + id, 'DELETE'); } catch (_) { } }
    }
    const linesOf = data => [...new Set((Array.isArray(data && data.actions) ? data.actions : []).filter(a => a && a.op === 'lines').flatMap(a => String(a.text == null ? '' : a.text).replace(/\r/g, '').split('\n')).map(l => l.replace(/[ ]+$/, '')).filter(l => l.trim()))].slice(0, 80);
    const memoNote = (text, err) => { const m = $('fo-memo-msg'); if (!m) return; m.textContent = text || ''; m.classList.toggle('err', !!err); };
    // 폰 메모 캡처를 클코가 읽어 틀 줄로 → 메모 칸 끝에 넣고 다시 판정
    async function memoPhoto(file) {
        if (!st.loaded || st.busy || st.memoAsk) return;
        st.memoAsk = true; syncInput();
        try {
            memoNote('사진을 줄이는 중…');
            const img = await imgToDataUrl(file);
            memoNote('클코가 사진을 읽는 중이에요…'); band('memo', '클코가 사진을 읽고 있어요');
            const data = await askDesk('[사진 첨부] 폰 메모·목록 사진이에요. 한 줄에 하나씩 정리 줄 틀(요청일자<TAB>번호<TAB>비고<TAB>플랫폼 또는 「번호 요청말」)로 읽어 주세요.', img, sec => memoNote(`클코가 사진을 읽는 중이에요 · ${sec}초`));
            const lines = linesOf(data).filter(l => LINEISH.test(l));
            const reply = String(data.reply || '').trim();
            if (!lines.length) { memoNote(reply || '사진에서 번호가 든 줄을 읽지 못했어요 — 글로 적어 주세요.', true); chatSay('ai', reply || '사진에서 번호가 든 줄을 읽지 못했어요.'); return; }
            chatSay('me', `사진: ${img.name} (메모 칸에 사진으로 넣기)`);
            if (reply) chatSay('ai', reply);
            if (st.ai.running) { memoNote(`사진에서 ${lines.length}줄을 읽었어요 — AI가 손님 메모를 다 읽으면 메모 칸에 넣을게요.`); band('memo', `사진에서 읽은 ${lines.length}줄을 넣으려고 기다리고 있어요`); for (let i = 0; i < 1800 && st.ai.running; i++) await sleep(500); }
            st.memoAsk = false; band('memo', ''); syncInput();
            const put = await addRuleLines(lines, `사진에서 읽은 ${lines.length}줄을 메모 칸에 넣고`);
            if (put) memoNote(`사진에서 ${lines.length}줄을 넣었어요 — 왼쪽 줄별 표시와 아래 대화 답을 확인해 주세요.`);
            else memoNote(`⚠ 사진에서 읽은 ${lines.length}줄을 아직 못 넣었어요 — 대화 칸에 적어 둔 줄을 메모 칸에 붙여 넣어 주세요.`, true), chatSay('ai', '사진에서 읽은 줄이에요(메모 칸에 붙여 넣어 주세요):\n' + lines.join('\n'));
        } catch (err) { const m = (err && err.message ? err.message : String(err)); memoNote('⚠ ' + m, true); chatSay('ai', '⚠ 사진으로 넣기를 못 했어요: ' + m); }
        finally { st.memoAsk = false; band('memo', ''); syncInput(); }
    }
    // 규칙이 못 읽은 줄(형식 확인 · 사이즈 못 읽음)만 클코에게 보내 틀로 고쳐 받는다. 번호는 《번호n》 자리표로 바꿔 보내 숫자를 못 바꾸게 하고, 돌아온 줄의 자리표·숫자를 되맞춰 검사한 뒤 바꿔 넣는다.
    const FIX_RE = /^(?:⚠ )?(?:형식 확인|사이즈 못 읽음)/;
    const NUM_RE = /01\d[-.\s]?\d{3,4}[-.\s]?\d{4}|\d{8}-\d{7}|\d{10,}/g;
    async function lineFixAuto() {
        const E = st.memoEd; if (!E || !st.loaded || !st.judged || st.stale || st.memoAsk || st.busy) return;
        const lines = String(E.ta.value || '').split('\n'), tried = st.lineFixTried || (st.lineFixTried = new Set());
        const targets = lines.map((raw, i) => ({ i, raw: raw.replace(/\r/g, '') })).filter(x => x.raw.trim() && E.marks[x.i] && FIX_RE.test(E.marks[x.i].t || '') && !tried.has(x.raw.trim()));
        if (!targets.length) return;
        targets.forEach(x => tried.add(x.raw.trim()));
        const toks = new Map(); let k = 0;
        const masked = targets.map(x => x.raw.replace(NUM_RE, m => { k++; toks.set(`《번호${k}》`, m); return `《번호${k}》`; }));
        st.memoAsk = true; syncInput();
        try {
            memoNote(`틀에 안 맞는 줄 ${targets.length}줄을 클코가 틀로 고쳐 쓰는 중이에요…`); band('memo', `클코가 메모 줄 ${targets.length}줄을 읽고 있어요`);
            const data = await askDesk('[정리 줄 고쳐 쓰기]\n' + masked.join('\n'), null, sec => memoNote(`틀에 안 맞는 줄 ${targets.length}줄을 클코가 고쳐 쓰는 중 · ${sec}초`));
            const got = linesOf(data);
            const digitsOfLine = s => (String(s).match(NUM_RE) || []).map(v => v.replace(/\D/g, '')).join('|');
            const out = [], changed = [];
            targets.forEach((x, j) => {
                const myToks = [...toks.keys()].filter(t => masked[j].includes(t));
                const cand = got[j] && myToks.every(t => got[j].includes(t)) && myToks.length ? got[j] : got.find(l => myToks.length && myToks.every(t => l.includes(t)));
                if (!cand) return;
                let fixed = cand; toks.forEach((num, t) => { fixed = fixed.split(t).join(num); });
                if (/《번호\d+》/.test(fixed) || digitsOfLine(fixed) !== digitsOfLine(x.raw)) return;   // 자리표가 남거나 숫자가 달라지면 안 넣는다
                if (fixed.trim() === x.raw.trim()) return;   // 클코가 뜻을 몰라 원문 그대로 돌려준 줄
                out.push({ i: x.i, fixed }); changed.push(`· 「${x.raw.trim()}」 → 「${fixed.trim()}」`);
            });
            const reply = String(data.reply || '').trim();
            if (!out.length) { memoNote(reply || '클코도 그 줄들을 틀로 바꾸지 못했어요 — 직접 틀에 맞춰 적어 주세요.', true); return; }
            // #1186 기다리는 동안(최장 15분) 메모 칸에 사람이 적은 줄을 덮지 않는다 — 지금 메모 칸에서 그 원문 줄을 찾아 그 자리만 바꾼다(종전 = 묻기 전에 떠 둔 글로 통째 덮음)
            //   원문 줄이 그사이 고쳐졌거나 지워졌으면 그 줄은 안 바꾼다(lost). 메모 칸이 그대로면 종전과 같은 결과
            const curLines = String(E.ta.value || '').split('\n'), usedAt = new Set(); let lost = 0;
            out.forEach(o => {
                const raw = targets.find(x => x.i === o.i).raw, same = i => i >= 0 && i < curLines.length && !usedAt.has(i) && curLines[i].replace(/\r/g, '') === raw;
                let at = same(o.i) ? o.i : -1; if (at < 0) for (let i = 0; i < curLines.length; i++) if (same(i)) { at = i; break; }
                if (at < 0) { lost++; o.lost = true; return; }
                usedAt.add(at); curLines[at] = o.fixed; (st.lineFix = st.lineFix || new Map()).set(o.fixed.trim(), raw.trim());   // #583 ⑤ 고친 줄 → 원문(「메모 재확인」 카드)
            });
            st.memoAsk = false; syncInput();
            if (lost === out.length) { memoNote('클코가 고쳐 쓴 줄이 왔는데, 그사이 메모 칸의 그 줄이 바뀌어 넣지 않았어요 — 지금 적힌 대로 두었어요.', true); return; }
            E.ta.value = curLines.join('\n');
            if (lost) { const drop = new Set(out.filter(o => o.lost).map(o => targets.find(x => x.i === o.i).raw.trim())); for (let i = changed.length - 1; i >= 0; i--) if ([...drop].some(d => changed[i].startsWith('· 「' + d + '」'))) changed.splice(i, 1); }
            const nFix = out.length - lost;
            chatSay('ai', `틀에 안 맞던 줄 ${nFix}줄을 클코가 틀로 고쳐 썼어요(번호는 그대로):\n${changed.join('\n')}${targets.length > nFix ? `\n그대로 둔 줄 ${targets.length - nFix}줄은 직접 틀에 맞춰 적어 주세요.` : ''}${lost ? `\n(그사이 메모 칸에서 바뀐 ${lost}줄은 건드리지 않았어요)` : ''}`);
            // #1186 판정이 돌 수 없는 때(다른 판정·AI 읽기 중)는 「다시 판정했어요」라고 하지 않고 낡음 표시를 건다(파일 만들기 막힘 · [다시 판정])
            if (st.busy || (st.ai && st.ai.running)) { memoNote(`클코가 ${nFix}줄을 틀로 고쳐 썼어요 — 지금은 다른 작업 중이라 판정을 못 했어요 · [다시 판정]을 눌러 주세요.`, true); markStale(); return; }
            memoNote(`클코가 ${nFix}줄을 틀로 고쳐 썼어요 — 다시 판정했어요.`);
            await run(judge);
        } catch (err) { memoNote('⚠ ' + (err && err.message ? err.message : err), true); }
        finally { st.memoAsk = false; band('memo', ''); syncInput(); }
    }
    // #570-b 사진 첨부: 긴 변 1600px 로 줄여 JPEG 로(서버 한도 10MB · 창구가 읽기엔 충분) · 칩에 이름 표시
    async function setChatImg(file) {
        if (!/^image\//.test(file.type)) { $('fo-chat-msg').textContent = '사진 파일만 붙일 수 있어요.'; return; }
        try {
            const url = URL.createObjectURL(file); const im = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('사진을 읽지 못했어요')); i.src = url; });
            const k = Math.min(1, 1600 / Math.max(im.naturalWidth, im.naturalHeight)), cv = document.createElement('canvas'); cv.width = Math.max(1, Math.round(im.naturalWidth * k)); cv.height = Math.max(1, Math.round(im.naturalHeight * k));
            cv.getContext('2d').drawImage(im, 0, 0, cv.width, cv.height); URL.revokeObjectURL(url);
            const data = cv.toDataURL('image/jpeg', 0.85);
            st.chat.img = { name: String(file.name || '사진.jpg').slice(0, 60), data, mime: 'image/jpeg' }; renderChatChip(); $('fo-chat-msg').textContent = '';
        } catch (err) { $('fo-chat-msg').textContent = '⚠ ' + (err && err.message ? err.message : err); }
    }
    function renderChatChip() { const c = $('fo-chat-chip'), im = st.chat.img; if (!c) return; c.hidden = !im; c.innerHTML = im ? `<i data-ic=camera></i> <span class="fo-chip-name" title="${esc(im.name)}">${esc(im.name)}</span> <button type="button" class="fo-x" data-chat="unimg" aria-label="사진 빼기" title="사진 빼기">×</button>` : ''; }
    const chatSay = (who, text, extra) => { st.chat.log.push(Object.assign({ who, text: String(text || '') }, extra || {})); if (st.chat.log.length > 60) st.chat.log.splice(0, st.chat.log.length - 60); renderChat(); return st.chat.log.length - 1; };
    const sq = s => String(s == null ? '' : s).replace(/\s+/g, '');
    const meText = () => sq(st.chat.log.filter(m => m.who === 'me').map(m => m.text).join('\n'));
    // 정리 파일 줄로 읽히는 줄(휴대폰 번호 · 상품주문번호 · 자사몰 주문번호가 든 줄)은 규칙이 처리한다 — 메모 칸에 쌓고 다시 판정
    const LINEISH = /01\d[-.\s]?\d{3,4}[-.\s]?\d{4}|\d{16,}|\d{8}-\d{7}/;
    const CHAT_TALK = /해\s*줘|해\s*주세요|해\s*줄래|바꿔|변경해|수정|확인|표시|맞는지|맞아|됐어|되었|있어\s*\??|인지|빼\s*줘|넣어\s*줘|붙여|떼\s*줘|지워|알려|\d+\s*과\s*로|사이즈로|\?/;
    const CHAT_PHONE = /01\d[-.\s]?\d{3,4}[-.\s]?\d{4}/g;
    const SIZE_HINT = /사이즈|싸이즈|size|(?:^|[^a-z0-9가-힣])2?[sml](?:[^a-z0-9가-힣]|$)/i;   // #570 사이즈 말처럼 보이는 것(못 읽은 줄 알림용)
    const chatMask = s => String(s || '').replace(CHAT_PHONE, m => '(전화 끝 ' + m.replace(/\D/g, '').slice(-4) + ')');   // 클코에게 보내는 글에는 전화번호를 끝 4자리만 남긴다(주문은 화면이 찾는다)
    const CHAT_STOP = /^(건|주소|박스|수량|품목|이름|오늘|발송|제외|제주|바꿔줘|바꿔|변경|빼줘|있어|있나요|없어|으로|해줘|주문|고객|보내는이|받는|사람|배송|메세지|미매칭)$/;
    // 지시 글에서 후보 주문을 뽑는다: 구매자·수취인 이름 · 전화 끝 4자리 · 「미매칭」 · 품목 낱말
    function chatCandidates(text) {
        const s = S(), t = sq(text), out = [], seen = new Set();
        const push = e => { const k = keyOf(e); if (!seen.has(k)) { seen.add(k); out.push(e); } };
        // #533: 「끝 4자리」 대조는 전화번호를 통째로 적은 부분을 지운 글에서만 — 「010-2222-3333」의 가운데 2222 가 끝 번호 2222 인 다른 주문을 끌어오던 것
        const four = (String(text).replace(CHAT_PHONE, ' ').match(/(?<!\d)\d{4}(?!\d)/g) || []);
        const fullTels = (String(text).match(CHAT_PHONE) || []).map(x => x.replace(/\D/g, ''));
        s.merged.forEach(e => {
            const b = sq(buyerName(e)), r = sq(e.conv['수취인명']);
            if (fullTels.length && [buyerTel(e), digitsOf(e.conv['수취인연락처1']), digitsOf(e.conv['수취인연락처2'])].some(x => x && fullTels.includes(x))) return push(e);   // #527 번호를 통째로 적은 경우(하이픈 없이 붙여 적어도)
            if ((b.length >= 2 && t.includes(b)) || (r.length >= 2 && t.includes(r))) return push(e);
            const tails = [buyerTel(e), digitsOf(e.conv['수취인연락처1'])].filter(x => x.length >= 8).map(x => x.slice(-4));
            if (four.some(f => tails.includes(f))) push(e);
        });
        if (!out.length && /미매칭/.test(text)) s.merged.forEach(e => { const o = optOf(e); if (/^\[미매칭\]/.test(o) || !partnerShort(o)) push(e); });
        if (!out.length) {
            const words = String(text).split(/[\s,.:;!?「」"'()~]+/).map(w => w.replace(/(으로|로|을|를|이|가|은|는|에|도|만)$/, '')).filter(w => /^[가-힣A-Za-z0-9]{2,}$/.test(w) && /[가-힣]/.test(w) && !CHAT_STOP.test(w));
            const hit = s.merged.filter(e => words.some(w => optOf(e).includes(w)));
            if (hit.length && hit.length <= 80) hit.forEach(push);
        }
        return out.slice(0, 80).map((e, i) => ({ n: i + 1, key: keyOf(e) }));
    }
    // #535: 품목(꼬리 뗀 이름)별 건수 — 「○○ 전부 △△로」(optall)에서 클코가 from 을 고를 때 본다. 택배사 양식으로 나가는 주문만(현금파일 행은 빼고).
    const baseName = e => core().stripTail(optOf(e), inCatalog);
    function itemCounts() {
        const m = new Map(); S().merged.filter(goingOut).forEach(e => { const k = baseName(e), x = m.get(k) || { name: k, n: 0, q: 0 }; x.n++; x.q += qtyNow(e); m.set(k, x); });
        return [...m.values()].sort((a, b) => b.n - a.n);
    }
    // #535 「품목 통째로 바꾸기」: from 품목으로 나가는 주문 전부를 to 로(꼬리는 그대로). 주문을 클코에게 다 보내지 않고 화면이 직접 찾는다. 현금파일 행은 손대지 않는다.
    function optAllItem(a, names) {
        const c = core(), from = String((a && a.from) || '').trim(), to = String((a && a.to) || '').trim(), head = '품목 통째로 바꾸기';
        const bad = why => ({ ok: false, line: `${head}: ${from || '(이름 없음)'} → ${to || '(이름 없음)'}`, why });
        if (!names.has(from) || !names.has(to)) return bad('품목별 금액(단가표)에 없는 이름이에요');
        if (from === to) return bad('같은 품목이에요');
        const hit = S().merged.filter(e => goingOut(e) && baseName(e) === from);
        if (!hit.length) return bad('오늘 택배사 양식으로 나가는 주문 중에 그 품목이 없어요');
        const boxes = hit.reduce((t, e) => t + qtyNow(e), 0), pf = partnerShort(from), pt = partnerShort(to);
        const cashN = (cashLive()).filter(r => c.stripTail(String(r.opt || ''), inCatalog) === from).length;
        const sets = hit.map(e => { const cur = optOf(e); return { key: keyOf(e), opt: to + cur.slice(baseName(e).length) }; });   // 꼬리(「 S사이즈로!」 등)는 그대로 붙여 둔다
        return { ok: true, all: true, from, to, sets, line: `${head}: ${from} ${hit.length}건(${boxes}박스) → ${to}${pf !== pt ? ` · 거래처 ${pf || '미정'} → ${pt || '미정'}` : ''}${cashN ? ` · 현금파일에 같은 품목 ${cashN}행은 그대로예요` : ''}` };
    }
    // #570 메모 칸 「번호 + 사이즈」 줄의 결과를 글로(대화 답 · 클코에게 주는 요약 공용). from = 이 줄 번호부터만(없으면 전부).
    function sizeReport(from) {
        const res = st.sizeRes || new Map(), zs = (st.sizeLines || []).filter(z => from == null || z.srcLine >= from), miss = (st.sizeMiss || []).filter(x => from == null || x.srcLine >= from);
        if (!zs.length && !miss.length) return '';
        const okZ = zs.filter(z => { const r = res.get(z.srcLine); return r && r.n; }), okN = okZ.reduce((a, z) => a + (res.get(z.srcLine).n || 0), 0);
        const L = [];
        if (okZ.length) L.push(`사이즈 지정 ${okZ.length}줄 → 귤 로얄과 주문 ${okN}건에 사이즈 꼬리를 붙였어요(옵션 끝 「S사이즈로!」 — 파일에 그대로 나가요).`);
        zs.forEach(z => { const r = res.get(z.srcLine); if (!r || (r.k === 'ok')) return; L.push(`· 「${z.raw}」 — ${r.t}${r.tip ? ' · ' + r.tip : r.rv ? ' · 받는 분 번호 — 아래 카드에서 적용하거나 넘어가요' : ''}`); });
        miss.forEach(x => L.push(`· 「${x.raw}」 — 사이즈를 못 읽었어요 → 「번호 2S사이즈」처럼 다시 적어 주세요(지금은 사이즈 없이 보통 줄로 읽혔어요)`));
        return L.join('\n');
    }
    function chatSummary() {
        const s = S(), m = s.merged, going = m.filter(goingOut), c = core();
        const sizeSum = (() => { const zs = st.sizeLines || [], miss = st.sizeMiss || []; if (!zs.length && !miss.length) return '메모 칸 사이즈 지정 줄: 없음';
            const res = st.sizeRes || new Map(); let okL = 0, okN = 0, none = 0, warn = 0; zs.forEach(z => { const r = res.get(z.srcLine); if (!r) return; if (r.n) { okL++; okN += r.n; } else if (r.k === 'none') none++; else warn++; });
            return `메모 칸 사이즈 지정 줄 ${zs.length + miss.length}줄(화면이 이미 처리 — 다시 시킬 필요 없음): 붙임 ${okL}줄(귤 로얄과 주문 ${okN}건에 꼬리) · 귤 로얄과 주문 없음 등 확인 ${warn}줄 · 주문 없음 ${none}줄 · 사이즈 못 읽음 ${miss.length}줄(직원이 「번호 2S사이즈」 꼴로 다시 적어야 함)`; })();
        const by = new Map(); going.forEach(e => { const k = partnerShort(optOf(e)) || '거래처 미정'; const x = by.get(k) || { n: 0, q: 0 }; x.n++; x.q += qtyNow(e); by.set(k, x); });
        (cashLive()).forEach(r => { const k = partnerShort(String(r.opt || '')) || '거래처 미정'; const x = by.get(k) || { n: 0, q: 0 }; x.n++; x.q += Number(r.qty) || 0; by.set(k, x); });
        // #526: 「미매칭」 = 옵션 글자가 「[미매칭]」으로 시작(단가표에 없는 이름) 또는 거래처 미정. 카드에서 거래처를 골랐어도 이름은 여전히 미매칭이다(실사용에서 0건으로 세어 AI가 못 찾았다고 답함)
        const unAll = going.filter(e => /^\[미매칭\]/.test(optOf(e)) || !partnerShort(optOf(e))), un = unAll.length, unPicked = unAll.filter(e => !!partnerShort(optOf(e))).length;
        return [`기준 발송일 ${s.shipDate}`, `주문 ${m.length}건 · 택배사 양식 ${going.length}건 · 입력삭제 ${m.filter(e => e.individual).length}건 · 오늘 안 나감 ${m.filter(e => !e.individual && e.excluded).length}건 · 현금파일 ${st.cash && st.cash.ok ? cashLive().length : 0}행`,
            `거래처별: ${[...by].map(([k, x]) => `${k} ${x.n}건(${x.q}박스)`).join(' · ') || '없음'}`, `제주도 배송: ${jejuText()}`, settleText() ? `스토어 정산예정(네이버): ${settleText()}` : '', bizSettleText() ? `직영몰 정산예정(네이버 직영몰 · 따로): ${bizSettleText()}` : '', `단가표에 없는 품목 이름(미매칭) ${un}건${unPicked ? `(그중 ${unPicked}건은 거래처만 골라 둠 · 이름은 그대로 미매칭)` : ''}`, `남은 확인 카드 ${pending().length}건 · ${patchHead(patchItems()) || '말로 바꾼 것 0건'}`, `품목별(택배사 양식으로 나가는 주문 · 꼬리 뗀 이름): ${itemCounts().map(x => `「${x.name}」 ${x.n}건(${x.q}박스)`).join(' · ') || '없음'}`, sizeSum].filter(Boolean).join('\n').slice(0, 4000);
    }
    // #570(대표 10/7): 줄 끝·맨 아래의 「변경해줘」「다 해줘」 같은 시키는 말만 있는 것은 위 정리 줄들을 가리키는 말 — 그 줄들은 화면이 처리하므로 클코에게 보내지 않는다
    const CMD_TAIL = /\s+(?:다\s*|전부\s*|모두\s*|싹\s*)?(?:변경|수정|적용|반영|표시|처리)?\s*(?:해\s*줘요?|해\s*주세요|해\s*줄래|해\s*주라|부탁해요?|부탁드려요?|부탁)\s*[!.~]*$/;
    const CMD_ONLY = /^\s*(?:다|전부|모두|싹|이거|이것|위에?|위\s*줄들?|전체|전부\s*다|이대로)?\s*(?:변경|수정|적용|반영|표시|처리)?\s*(?:해\s*줘요?|해\s*주세요|해\s*줄래|해\s*주라|부탁해요?|부탁드려요?|부탁|해)\s*[!.~]*$/;
    // 정리 줄이면 그 글(시키는 말 꼬리를 뗀 것)을, 아니면 null. 번호가 든 줄의 「s사이즈로」는 시키는 말이 아니라 사이즈 지정(#548 sizeLines 가 읽는다)
    const ruleOf = l => { const l2 = l.replace(CMD_TAIL, '').trim(); return LINEISH.test(l) && !CHAT_TALK.test(l2.replace(/사이즈\s*로/g, '사이즈')) ? l2 : null; };
    // 정리 줄을 메모 칸에 넣고 다시 판정한 뒤 줄별 결과를 답한다(직원이 적은 줄 · 클코가 사진에서 읽은 줄 공용)
    async function addRuleLines(rule, head) {
        if (st.ai.running) { chatSay('ai', 'AI가 메모를 읽는 중이라 정리 줄을 아직 못 넣었어요. 읽기가 끝난 뒤 다시 보내 주세요.'); return false; }
        const had = st.phase === 'result' && st.files.length > 0, memo = $('fo-memo');
        const base = memo.value.trim() ? memo.value.replace(/\s+$/, '').split('\n').length : 0;   // #570 방금 넣은 줄의 시작 번호(줄별 결과를 이 줄들만 보여 준다)
        memo.value = (memo.value.trim() ? memo.value.replace(/\s+$/, '') + '\n' : '') + rule.join('\n');
        await run(judge);
        { const rc = chatCandidates(rule.join('\n')); if (rc.length) st.chat.cand = rc; }   // #527 바로 뒤에 「이건 …」이라고 하면 방금 정리 줄의 주문을 가리킨다
        // #570(대표 10/7 실사고 「연락처 옆에 요청 사이즈야 다 해줘」): 어느 줄이 붙었고 어느 줄을 못 읽었는지 바로 보여 준다(종전엔 「정리 줄 N줄을 넣었어요」뿐)
        const rep = sizeReport(base);
        chatSay('ai', `${head || `정리 줄 ${rule.length}줄을 메모 칸에 넣고`} 다시 판정했어요.${rep ? '\n' + rep : ''}${pending().length ? `\n확인할 카드가 ${pending().length}건 있어요.` : ''}`);
        if (had) await remake();
        return true;
    }
    async function chatSend() {
        const el = $('fo-chat-input'), msg = $('fo-chat-msg'), C = st.chat; let text = String(el.value || '').replace(/\r/g, '').trim();
        const img = C.img || null;
        if ((!text && !img) || C.running || st.busy || C.pending) return;
        if (!st.judged || st.stale) { msg.textContent = '위의 [다시 판정]을 먼저 눌러 주세요.'; return; }
        msg.textContent = ''; el.value = '';
        // #527(대표 실물 10/5 「010-… 주문건 황금향 3키로 선물용 맞는지 확인하고 10과로! 로 표시해줘」가 정리 줄로 읽혀 클코에게 안 갔다):
        //   번호가 든 줄이라도 「해줘·바꿔·수정·확인·표시·맞는지·○과로」 같은 시키는 말이 있으면 정리 줄이 아니라 말이다(번호는 그 주문을 찾는 데 쓴다).
        const lines = text.split('\n').filter(l => l.trim()), rule = lines.map(ruleOf).filter(Boolean);
        let talk = lines.filter(l => ruleOf(l) == null).join('\n').trim();
        if (rule.length && talk && CMD_ONLY.test(talk)) talk = '';   // #570 「…(번호 줄들)… 변경해줘」 = 위 줄들을 하라는 말 — 화면이 처리했으니 클코에게 묻지 않는다
        if (img && !talk) talk = '[사진 첨부] 사진에 적힌 번호와 요청(사이즈 등)을 정리 줄로 읽어 주세요.';
        chatSay('me', (text || '') + (img ? `${text ? '\n' : ''}사진: ${img.name}` : ''));
        C.img = null; renderChatChip();
        if (rule.length) await addRuleLines(rule);
        if (talk) await chatAsk(talk, img);
    }
    async function remake() {   // 파일이 이미 만들어져 있었으면 고친 내용으로 다시 만든다(남은 카드가 있거나 AI가 읽는 중이면 안내만)
        for (let i = 0; i < 1200 && st.ai.running; i++) await sleep(500);
        if (pending().length) { $('fo-chat-msg').textContent = '확인할 카드가 남아 있어요. 처리한 뒤 [파일 만들기]를 눌러 주세요.'; return; }
        await run(make);
        if (st.phase === 'result' && st.out) chatSay('ai', '고친 내용으로 파일을 다시 만들었어요.');
    }
    async function chatAsk(text, img) {
        const C = st.chat, msg = $('fo-chat-msg'), s = S();
        for (let i = 0; i < 1800 && st.ai.running; i++) { msg.textContent = 'AI가 손님 메모를 읽는 중이에요. 끝나면 이어서 물어볼게요.'; await sleep(500); }
        const cand = chatCandidates(text); if (cand.length) C.cand = cand;   // 후보를 못 찾으면 앞서 보여 준 번호를 그대로 쓴다(「2번으로」처럼 이어서 답할 때)
        const byKey = new Map(s.merged.map(e => [keyOf(e), e]));
        const orders = C.cand.map(c => { const e = byKey.get(c.key); return e ? { n: c.n, buyer: buyerName(e), recv: String(e.conv['수취인명'] || ''), opt: optOf(e), qty: qtyNow(e), memo: String(e.conv['배송메세지'] || '').trim().slice(0, 300), unit: unitOf(e), partner: partnerShort(optOf(e)) || '미정', state: e.individual ? '입력삭제' : e.excluded ? '오늘 안 나감' : '오늘 발송' } : null; }).filter(Boolean);
        const catalog = {}; let left = 200; Object.entries(st.byPartner || {}).forEach(([p, names]) => { const take = (names || []).slice(0, Math.max(left, 0)); left -= take.length; catalog[p] = take; });
        const history = C.log.slice(0, -1).filter(m => !m.preview).slice(-6).map(m => ({ who: m.who === 'me' ? 'me' : 'ai', text: chatMask(m.text).slice(0, 300) }));
        C.running = true; C.t0 = Date.now(); C.id = 0; C.live = '클코에게 물어보는 중이에요'; msg.textContent = ''; syncChat(); renderChat();
        try {
            const r = await window.api('/api/agent-office/final-order/memo-read', 'POST', Object.assign({ kind: 'chat', shipDate: s.shipDate, realToday: st.cal.realToday, shipDays: st.cal.shipDays, ask: chatMask(text).slice(0, 1500), orders, catalog, summary: chatSummary(), history }, img ? { image_data: img.data, image_mime: img.mime } : {}));
            if (!r || !r.ok || !r.id) throw new Error((r && (r.message || r.error)) || '요청을 올리지 못했어요');
            C.id = r.id;
            for (;;) {
                await sleep(2000);
                if (!C.running) return;
                const q = await window.api('/api/agent-office/final-order/memo-read/' + C.id), sec = Math.round((Date.now() - C.t0) / 1000);
                if (q && q.state === 'done') { await chatResult(q.data || {}); break; }
                if (q && q.state === 'fail') throw new Error(q.message || '클코가 처리하지 못했어요');
                if (q && q.status === '대기' && sec > 40) throw new Error('지금은 말로 고치기를 쓸 수 없어요(대표 PC의 창구가 꺼져 있어요) — 정리 줄과 카드로 진행하세요');
                if (sec > 600) throw new Error('10분이 지나도 답이 없어요');
                chatLive(`클코가 읽고 있어요 · ${sec}초`);
            }
            msg.textContent = '';
        } catch (err) { msg.textContent = ''; chatSay('ai', '⚠ ' + (err && err.message ? err.message : err)); }
        finally {
            const id = C.id; C.running = false; C.id = 0; renderChat();
            if (id) { try { await window.api('/api/agent-office/final-order/memo-read/' + id, 'DELETE'); } catch (_) { } }   // 대화 글을 서버에 남기지 않는다
            syncChat();
        }
        // #570-b 클코가 사진에서 읽은 「번호 + 요청」 줄(op lines) — 직원이 직접 적은 정리 줄과 같은 길로 메모 칸에 넣는다(적용 버튼 없이 · 결과는 줄별 표시와 답으로)
        if (C.linesToAdd && C.linesToAdd.length) { const L = C.linesToAdd; C.linesToAdd = null; await addRuleLines(L, `사진에서 읽은 ${L.length}줄을 메모 칸에 넣고`); }
    }
    // 돌아온 actions 검사 → 「바뀔 내용」 미리 보기(적용은 사람이 눌러야)
    async function chatResult(data) {
        const C = st.chat, s = S(), byKey = new Map(s.merged.map(e => [keyOf(e), e])), mine = meText();
        const names = new Set(); Object.values(st.byPartner || {}).forEach(a => (a || []).forEach(n => names.add(n)));
        const inMine = v => { const x = sq(v); return x.length >= 1 && mine.includes(x); };
        const rawActs = Array.isArray(data.actions) ? data.actions : [];
        // #570-b op lines = 사진에서 읽은 정리 줄 — 번호가 든 줄만 · 80줄까지 · 적용 미리 보기가 아니라 바로 메모 칸으로(chatAsk 끝에서)
        const readLines = [...new Set(rawActs.filter(a => a && a.op === 'lines').flatMap(a => String(a.text == null ? '' : a.text).replace(/\r/g, '').split('\n')).map(l => l.trim()).filter(l => l && l.length <= 200 && LINEISH.test(l)))].slice(0, 80);
        if (readLines.length) C.linesToAdd = readLines;
        const items = rawActs.filter(a => !(a && a.op === 'lines')).slice(0, 80).map(a => {
            if (a && a.op === 'optall') return optAllItem(a, names);
            const c = C.cand.find(x => x.n === Number(a && a.n)), e = c ? byKey.get(c.key) : null;
            if (!a || !e) return { ok: false, line: `${a && a.n != null ? a.n + '번' : '주문'}`, why: '어느 주문인지 찾지 못했어요' };
            const who = `${c.n}. ${whoOf(e)}`, bad = (line, why) => ({ ok: false, line: `${who} — ${line}`, why }), good = (line, set) => ({ ok: true, key: c.key, line: `${who} — ${line}`, set });
            const p = st.patch.get(c.key) || {};
            switch (a.op) {
                case 'exclude': return e.individual ? bad('오늘 제외', '입력삭제 주문이에요') : good('오늘 제외(택배사·스토어 파일에서 빠져요)', { excl: true });
                case 'include': return e.individual ? bad('오늘 발송으로', '입력삭제 주문이에요') : good('오늘 발송으로', { excl: false });
                case 'indiv': return buyerTel(e) ? good('입력삭제로(이 구매자의 주문이 택배사 양식에서 빠져요 · 현금파일에 주소 줄이 있어야 해요)', { indiv: true }) : bad('입력삭제로', '구매자 번호가 없어 정리 줄을 만들 수 없어요');
                // #528: 주소 글자는 이 대화에서 사람이 적은 글, 또는 그 주문의 손님 배송메세지 안에 그대로 있어야 한다(「메모에 적힌 주소로 바꿔줘」). 통과하면 도로명 주소 검색으로 확인한다(아래 addrLookup).
                case 'addr': { const t = String(a.text || '').trim(), inMemo = sq(t).length >= 5 && sq(e.conv['배송메세지']).includes(sq(t));
                    if (!(sq(t).length >= 5 && (inMine(t) || inMemo))) return bad(`주소 → 「${t}」`, '주소 글자를 다시 적어 주세요(적어 주신 글이나 손님 메모에 그대로 있는 주소만 넣어요)');
                    return Object.assign(good(`주소: 「${addrOf(e)}」 → 「${t}」`, { addr: t }), { addrQ: { raw: t, head: `${who} — 주소: 「${addrOf(e)}」 → `, state: 'wait', cands: [], sel: null } }); }
                case 'recv': { const t = String(a.name || '').trim(); return t && inMine(t) ? good(`받는 분: ${e.conv['수취인명'] || ''} → ${t}`, { recv: t }) : bad(`받는 분 → ${t}`, '받는 분 이름을 다시 적어 주세요'); }
                case 'qty': { const q = Number(a.qty); return Number.isInteger(q) && q >= 1 && q <= 999 ? good(`수량: ${qtyNow(e)} → ${q}박스`, { qty: q }) : bad(`수량 → ${a.qty}`, '수량은 1~999 사이 숫자여야 해요'); }
                case 'opt': { const t = String(a.name || '').trim(); return names.has(t) ? good(`품목 이름: ${optOf(e)} → ${t}`, { opt: t }) : bad(`품목 이름 → ${t}`, '품목별 금액(단가표)에 없는 이름이에요'); }
                case 'sender': { const t = String(a.name || '').trim().replace(/\s*(드림|올림)$/, ''), ph = String(a.phone || '').trim(), ad = String(a.addr || '').trim();
                    if (!t || !inMine(t)) return bad(`보내는이 → ${t}`, '보내는 분 이름을 다시 적어 주세요');
                    if ((ph && !sq(st.chat.log.filter(m => m.who === 'me').map(m => m.text).join(' ')).replace(/\D/g, '').includes(digitsOf(ph))) || (ad && !inMine(ad))) return bad(`보내는이 → ${t}`, '보내는 분 번호·주소를 다시 적어 주세요');
                    return good(`보내는이: ${t} 드림${ph ? ' · ' + ph : ''}${ad ? ' · 주소 ' + ad : ''}`, { sender: { name: t, phone: ph, addr: ad } }); }
                case 'memo': { const t = String(a.text == null ? '' : a.text).replace(/\r/g, '').trim(), orig = sq(e.conv['배송메세지']); return t === '' || inMine(t) || orig.includes(sq(t)) ? good(`배송메세지: 「${p.memo != null ? p.memo : String(e.conv['배송메세지'] || '').trim() || '(없음)'}」 → 「${t || '기본 문구'}」`, { memo: t }) : bad(`배송메세지 → 「${t}」`, '배송메세지 글을 다시 적어 주세요'); }
                case 'tail': { const raw = String(a.text == null ? '' : a.text); if (/[\r\n]/.test(raw) || raw.trim().length > 80) return bad('품목 뒤에 붙일 말', '한 줄 80자까지만 붙일 수 있어요');
                    const t = normTail(raw), cur = optOf(e);
                    // #553(대표 10/6 실사고): 사이즈(2S·S·M·L) 꼬리는 귤 품목에만 — 황금향·레몬·키위는 사이즈로 지정하지 않는다(황금향은 과수 지정). 같은 손님의 귤 + 황금향 두 주문에 한꺼번에 붙던 것을 화면에서 막는다
                    if (t && TAIL_NOTROYAL.test(t.replace(/\s/g, '')) && sizeItem(e.conv['옵션정보'])) return bad(`사이즈 지정: ${cur}`, '로얄과 사이즈가 아니에요(2S·S·M) — L 은 붙이지 않아요');   // #615
                    if (t && /^(?:[2-4]?[SML]|2?XL)\s*(?:사이즈)?(?:로)?!?$/i.test(t.replace(/\s/g, '')) && !sizeItem(e.conv['옵션정보'])) return bad(`사이즈 지정: ${cur}`, '이 품목은 사이즈(2S·S·M)로 지정하지 않아요 — 귤만 사이즈 지정이에요(로얄과만 · 선물용·소과·중대과 제외 · 황금향은 과수로)');
                    return t ? good(`품목 뒤에 붙일 말: ${cur} → ${withTail(cur, t)}`, { tail: t }) : good(`품목 뒤 꼬리 떼기: ${cur} → ${withTail(cur, '')}`, { tail: '' }); }
                default: return bad(String(a.op || ''), '모르는 지시예요');
            }
        });
        const reply = String(data.reply || '').trim();
        if (!items.length) { if (reply || !readLines.length) chatSay('ai', reply || '바꿀 것이 없어요.'); return; }
        // #528: 주소는 도로명 주소 검색으로 확인한 뒤에 미리 보기를 띄운다(1건 = 그 주소로 · 여러 건 = 고르기 · 못 찾음 = 물어봄 — 조용히 그대로 넣지 않는다)
        const qs = items.filter(x => x.ok && x.addrQ);
        if (qs.length) { chatLive('주소를 도로명 주소로 찾는 중이에요'); for (const x of qs) { await addrLookup(x); if (!C.running) return; } }
        const okN = items.filter(x => x.ok).length;
        const at = chatSay('ai', (reply ? reply + '\n' : '') + (okN ? `바뀔 내용 ${okN}건이에요. 맞으면 [적용]을 눌러 주세요.` : '바꿀 수 있는 것이 없어요.'), { preview: items, state: okN ? '' : '적용할 것 없음' });
        if (okN) { C.pending = { at, items }; renderChat(); }
    }
    // 도로명 주소 검색(주문 정리기 #395·#444 와 같은 통로·같은 규칙): 검색어/상세 나누기 → 원문 그대로 검색 → 정확히 1건(또는 검색한 도로명+번호와 정확히 같은 후보가 1건)일 때만 확정.
    //   넣는 글자 = 검색 결과의 도로명 주소(시·도 전체 이름) + 빈칸 + 상세(적은 그대로 — 정리·축약 없음). 우편번호는 넣지 않는다.
    const addrText = (j, detail) => String(j.roadAddrPart1 || '').trim() + (detail ? ' ' + detail : '');
    async function addrLookup(x) {
        const Q = x.addrQ, oo = window.__ooTest;
        const setOne = j => { Q.state = 'one'; Q.sel = 'one'; Q.road = addrText(j, Q.detail); x.set.addr = Q.road; x.line = Q.head + `「${Q.road}」`; };
        try {
            if (!oo || typeof oo.splitAddr !== 'function') throw new Error('주소 검색 도구를 불러오지 못했어요');
            const [body, detail] = oo.splitAddr(Q.raw); Q.detail = detail || '';
            const tries = [body]; const sb = oo.searchBody(body); if (sb && sb !== body) tries.push(sb);
            let list = null, fallback = false, err = '';
            for (let t = 0; t < tries.length && !list; t++) {
                const d = await window.api('/api/agent-office/juso?keyword=' + encodeURIComponent(tries[t]));
                if (d && d.error) { err = d.error === 'NOKEY' ? '주소 검색 승인키가 서버에 없어요' : String(d.error); continue; }
                const c = d && d.results && d.results.common; if (!c) continue;
                if (c.errorCode !== '0') { err = c.errorMessage || c.errorCode; continue; }
                const ls = d.results.juso || []; if (ls.length) { list = ls; fallback = t > 0; }
            }
            if (!list) { Q.state = err ? 'fail' : 'none'; Q.err = err; return; }
            const uniq = [...new Set(list.map(j => j.roadAddrPart1 + '|' + j.zipNo))];
            const ex = !fallback && uniq.length > 1 ? oo.exactMatches(tries[0], list, Q.detail) : [];
            if (!fallback && (list.length === 1 || uniq.length === 1)) setOne(list[0]);
            else if (ex.length === 1) setOne(ex[0]);
            else { Q.state = 'multi'; Q.cands = list.slice(0, 7).map(j => ({ road: addrText(j, Q.detail), part: String(j.roadAddrPart1 || ''), bd: String(j.bdNm || ''), jibun: String(j.jibunAddr || '') })); }
        } catch (e) { Q.state = 'fail'; Q.err = (e && e.message) || String(e); }
    }
    // 미리 보기에서 주소 고르기: 'raw' = 적은 그대로 · 'skip' = 이 주소는 넣지 않음 · 숫자 = 후보 번호
    function addrPick(i, v) {
        const P = st.chat.pending; if (!P) return; const x = P.items[i]; if (!x || !x.addrQ) return; const Q = x.addrQ;
        Q.sel = v; x.ok = v !== 'skip';
        const text = v === 'raw' ? Q.raw : v === 'skip' ? null : (Q.cands[Number(v)] || {}).road;
        if (text) { x.set.addr = text; x.line = Q.head + `「${text}」`; }
        if (!P.items.some(y => y.ok)) { st.chat.log[P.at].state = '취소함'; st.chat.pending = null; syncChat(); }
        renderChat();
    }
    const addrNeedsPick = x => !!(x.addrQ && x.ok && !x.addrQ.sel);
    async function chatApply() {
        const C = st.chat, P = C.pending; if (!P || st.busy) return;
        const had = st.phase === 'result' && st.files.length > 0, s = S(), byKey = new Map(s.merged.map(e => [keyOf(e), e])), indiv = [];
        P.items.filter(x => x.ok).forEach(x => {
            if (x.all) { const gid = 'g' + Date.now() + Math.random().toString(36).slice(2, 6); st.optAll = st.optAll || new Map(); st.optAll.set(gid, { from: x.from, to: x.to }); x.sets.forEach(z => { st.patch.set(z.key, Object.assign({}, st.patch.get(z.key) || {}, { opt: z.opt, optAll: gid })); markSrc(z.key, ['opt'], 'chat'); }); return; }
            if (x.set.indiv) { const e = byKey.get(x.key); if (e) indiv.push(`${md(s.shipDate)}\t${buyerTel(e)}\t입력o삭제x\t${CH_LABEL[e.ch] || '네이버'}`); return; }
            const np = Object.assign({}, st.patch.get(x.key) || {}, x.set); if (x.set.opt != null) delete np.optAll;   // 한 건만 따로 바꾸면 묶음에서 빠진다
            st.patch.set(x.key, np); markSrc(x.key, Object.keys(x.set), 'chat');   // #1059 출처 = 말로
        });
        C.log[P.at].state = '적용함'; C.pending = null;
        st.out = null; st.files = []; $('fo-result').hidden = true; clearMsg();
        if (indiv.length) { const memo = $('fo-memo'); memo.value = (memo.value.trim() ? memo.value.replace(/\s+$/, '') + '\n' : '') + [...new Set(indiv)].join('\n'); for (let i = 0; i < 1200 && st.ai.running; i++) await sleep(500); await run(judge); }
        else renderSummaryOnly();
        renderChat(); syncChat();
        if (had) await remake(); else $('fo-chat-msg').textContent = pending().length ? '적용했어요. 남은 카드를 처리하고 [파일 만들기]를 눌러 주세요.' : '적용했어요. [파일 만들기]를 눌러 주세요.';
    }
    async function onChatClick(e) {
        const b = e.target.closest('button'); if (!b) return; const C = st.chat;
        if (b.id === 'fo-chat-send') return chatSend();
        if (b.id === 'fo-chat-stop') { C.running = false; $('fo-chat-msg').textContent = '그만뒀어요.'; syncChat(); renderChat(); return; }
        if (b.dataset.addrPick) { const [i, v] = b.dataset.addrPick.split(':'); return addrPick(Number(i), v); }
        if (b.dataset.chat === 'apply') { if (C.pending && C.pending.items.some(addrNeedsPick)) return; return chatApply(); }
        if (b.dataset.chat === 'cancel' && C.pending) { C.log[C.pending.at].state = '취소함'; C.pending = null; renderChat(); syncChat(); return; }
        if (b.dataset.unpatch && !st.busy) {
            const had = st.phase === 'result' && st.files.length > 0, uk = b.dataset.unpatch;
            if (uk.startsWith('all:')) { const gid = uk.slice(4); [...st.patch].forEach(([k, p]) => { if (p.optAll !== gid) return; const np = Object.assign({}, p); delete np.opt; delete np.optAll; if (Object.keys(np).length) st.patch.set(k, np); else st.patch.delete(k); }); if (st.optAll) st.optAll.delete(gid); }
            else st.patch.delete(uk);
            st.cards.filter(c => (c.fix || []).includes(uk)).forEach(c => { fixFold().delete(c.id); st.fixDraft.set(c.id, { open: true }); const d = [...document.querySelectorAll('#fo-cards .fo-fix')].find(x => x.dataset.fix === c.id); if (d) d.dataset.skip = '1'; });   // #601: 되돌린 주문의 「직접 고치기」 칸은 되돌린 값으로 다시 그린다(적어 둔 옛 값·박스별 고름을 떠 가지 않는다)
            st.out = null; st.files = []; $('fo-result').hidden = true;
            for (let i = 0; i < 1200 && st.ai.running; i++) await sleep(500);
            await run(judge);   // 제외를 되돌리면 엔진 판정값으로 돌아가야 하므로 판정을 다시 한다
            if (had) await remake();
        }
    }
    // 전체 지시에 남길 정리 기록 1건 — [파일 만들기]가 끝날 때(다시 만들면 같은 기록을 고쳐 씀). 주소·전화 글자는 넣지 않는다.
    function logLines() {
        const s = S(), m = s.merged, out = st.out, L = [];
        L.push(out.partners.map(p => `${p.short} ${p.rows.length}건(${p.total}박스${Array.isArray(p.dong) && p.dong.length ? ' · 동봉물 ' + p.dong.map(d => d.name + ' ' + d.qty).join('·') : ''})`).join(' · ') || '택배사 양식 0건');   // #1368
        L.push(`제주도 배송: ${jejuText()}`);
        if (settleText()) L.push(`스토어 정산예정(네이버): ${settleText()}`);
        if (bizSettleText()) L.push(`직영몰 정산예정(네이버 직영몰): ${bizSettleText()}`);
        L.push(`현금파일 ${st.cash && st.cash.ok ? cashLive().length : 0}행 · 입력삭제 ${m.filter(e => e.individual).length}건 · 오늘 안 나감 ${m.filter(e => !e.individual && e.excluded).length}건`);
        { const sv = (st.cash && st.cash.ok ? cashLive() : []).filter(r => r.service), by = new Map(); sv.forEach(r => { const k = core().stripTail(String(r.opt || ''), inCatalog).split(':').pop().trim(); by.set(k, (by.get(k) || 0) + (Number(r.qty) || 0)); });   // #900 서비스·일반발송
          if (sv.length) L.push(`서비스 ${sv.reduce((n, r) => n + (Number(r.qty) || 0), 0)}박스(${[...by].map(([k, n]) => k + ' ' + n).join(' · ')})`);
          const nk = m.filter(e => e.indivOff).length; if (nk) L.push(`일반발송 ${nk}건(입력삭제에서 뺌 · 스토어 주소로)`); }
        const sp = [], items = patchItems(), kinds = ['주소 변경', '받는 분 변경', '수량 변경', '품목 통째로 변경', '품목 이름 변경', '품목 뒤 요청', '배송메세지 변경'];
        kinds.forEach(k => { const xs = items.filter(x => x.kind === k); if (xs.length) { const d = xs.filter(x => x.src === 'card').length; sp.push(`· ${k} ${xs.length}건${d ? (d === xs.length ? '(직접 수정)' : `(말로 ${xs.length - d} · 직접 수정 ${d})`) : ''}: ${[...new Set(xs.map(x => x.log))].slice(0, 6).join(', ')}${xs.length > 6 ? ' 외' : ''}`); } });
        const szN = m.filter(e => goingOut(e) && st.sizeTail && st.sizeTail.has(keyOf(e))).length; if (szN) sp.push(`· 메모 줄로 사이즈 지정 ${szN}건`);
        const cardTail = m.filter(e => goingOut(e) && !(st.patch.get(keyOf(e)) || {}).tail && !(st.sizeTail && st.sizeTail.has(keyOf(e))) && tailOf(e)); if (cardTail.length) sp.push(`· 품목 뒤 요청(손님 메모 · 카드에서 확인) ${cardTail.length}건: ${cardTail.slice(0, 6).map(e => `${buyerName(e)} ${tailOf(e)}`).join(', ')}`);
        const sm = senderMap().byKey; let rule = 0, ai = 0, hand = 0;
        m.filter(goingOut).forEach(e => { const k = keyOf(e), p = st.patch.get(k); if (p && p.sender && p.sender.name) hand++; else if (sm.has(k)) { const id = st.sambCard && st.sambCard.get(k); if (id && st.ai.tag.has(id)) ai++; else hand++; } else if (e.sender && !e.sender.ambiguous) rule++; });
        if (rule + ai + hand) sp.push(`· 보내는이 변경 ${rule + ai + hand}건 (규칙 ${rule} · AI가 처리 ${ai} · 직접 ${hand})`);
        const ex = m.filter(e => !e.individual && e.excluded);
        const why = e => { const p = st.patch.get(keyOf(e)); if (p && p.excl === true) return srcOf(keyOf(e), 'excl') === 'card' ? '직접 제외' : '말로 제외'; const id = st.ordCard && st.ordCard.get(keyOf(e)); if (id && st.dec.get(id) === 'excl') return st.ai.tag.has(id) ? 'AI: ' + st.ai.tag.get(id) : '카드에서 제외'; if (e.req) return `메모 줄 ${md(e.req.date)}`; if (e.parse && e.parse.reqDate) return `${e.parse.reqDate} ${e.parse.kind === 'arrive' ? '도착' : '발송'} 요청`; return '손님 메모'; };
        if (ex.length) { sp.push(`· 오늘 제외 ${ex.length}건${ex.length > 12 ? ' (앞 12건만 적음)' : ''}`); ex.slice(0, 12).forEach(e => sp.push(`   - ${buyerName(e)} (${why(e)})`)); }
        if ((st.omSplit || []).length) sp.push(`· 메모함에서 날짜 나눔(오늘 주소 줄만 · 주문은 뒤 날짜 입력삭제 · 카드 없이) ${st.omSplit.length}건: ${st.omSplit.slice(0, 6).map(x => `${x.buyer} 오늘 ${x.boxes}박스${x.date ? ' · ' + md(x.date) : ''}`).join(', ')}`);
        if ((st.recvFix || []).length) sp.push(`· 받는 분 번호로 적은 메모 줄을 주문번호로 바꿈 ${st.recvFix.reduce((a, x) => a + x.n, 0)}건`);
        if (sp.length) L.push('특이사항', ...sp);
        return L.map(t => String(t).replace(/0\d{1,2}[-.\s]?\d{3,4}[-.\s]?\d{4}/g, '(번호)').slice(0, 200)).slice(0, 40);
    }
    async function sendLog() {
        try {
            // #570(대표 10/7 「최종발주 이미지 안 들어가는 거 들어가게」): 거래처별 수량 표 그림을 정리 기록에 첨부 — 에이전트 오피스 기록에서 중간발주처럼 바로 보인다
            let images = [];
            try { images = st.files.filter(f => f.kind === 'partner' && f.partner && f.partner.qty && f.partner.qty.length).slice(0, 5).map(f => ({ name: f.png, data: qtyCanvas(f).toDataURL('image/png') })).filter(x => x.data.length < 2.5e6); } catch (_) { images = []; }
            const r = await window.api('/api/agent-office/final-order/log', 'POST', Object.assign({ shipDate: S().shipDate, lines: logLines(), images }, st.logId ? { id: st.logId } : {}));
            if (r && r.ok && r.id) st.logId = r.id;
        } catch (_) { /* 기록을 못 남겨도 파일은 만들어졌다 */ }
    }

    // ── #530(대표 10/5) [초기화] — 최종발주를 방금 연 상태로 ─────────────────────────────────────
    //   메모·현금파일·기준 발송일·카드 결정·적다 만 글·AI 결과·말로 바꾼 것·대화·결과 파일·정리 기록 번호를 비우고, 숨은 계산 화면(v2)도 새로 연다.
    //   돌고 있는 AI 읽기·대화 요청은 [그만두기]와 같게 정리한다(각 요청의 finally 가 서버 묶음을 DELETE).
    async function resetAll() {
        if (st.busy) return;
        $('fo-reset-confirm').hidden = true;
        st.ai.running = false; st.chat.running = false; st.autoAi = false;
        omReset();   // #850 넣은 메모함 줄 표시 되돌림(다시 불러오면 다시 들어감)
        st.busy = true; $('fo-panel').classList.add('busy'); $('fo-reset').disabled = true;
        try {
            $('fo-memo').value = ''; $('fo-chat-input').value = ''; st.lineFixTried = null; st.lineFix = null; st.fixDraft = new Map(); st.memoAsk = false; memoNote(''); band('memo', ''); band('ai', '');   // #572
            st.cash = null; st.cashName = ''; st.cashNone = false; $('fo-cash').value = '';
            st.prep = null; st.loaded = false; st.judged = false; st.stale = false; st.loadedOn = null; st.loadedAt = 0; st.chState = {}; st.cards = []; st.info = []; st.infoBase = null; st.kindFilter = '';
            st.dec = new Map(); st.draft = new Map(); st.ai = newAi(); st.patch = new Map(); st.patchSrc = new Map(); st.recvFix = []; st.ordMemo = new Map();
            st.chat = { log: [], cand: [], pending: null, running: false, id: 0, t0: 0 }; st.logId = 0;
            st.out = null; st.files = []; st.phase = 'input'; renderMemoGut();
            ['fo-review', 'fo-result', 'fo-progress', 'fo-chat'].forEach(id => { $(id).hidden = true; });
            $('fo-progress').innerHTML = ''; $('fo-cards').innerHTML = ''; $('fo-info').innerHTML = ''; $('fo-sum').innerHTML = ''; $('fo-result').innerHTML = '';
            clearMsg(); $('fo-chat-msg').textContent = ''; $('fo-ai-msg').textContent = ''; $('fo-ai-msg').classList.remove('err'); renderChat(); renderPatches();
            // 숨은 계산 화면도 새로(불러온 주문·줄·체크가 남지 않게) → 달력을 다시 받아 기준 발송일을 추천값으로
            if (st.frame) { st.frame.remove(); st.frame = null; } st.ready = null; st.cal = null;
            const sel = $('fo-ship'); sel.dataset.filled = ''; sel.innerHTML = '<option value="">달력을 불러오는 중</option>'; sel.disabled = true;
            await ensureFrame(); fillShip();
        } catch (err) { showError(err); }
        finally { st.busy = false; $('fo-panel').classList.remove('busy'); $('fo-reset').disabled = false; LOCKS.forEach(id => { $(id).disabled = id === 'fo-ship' && !st.cal; }); syncInput(); syncAi(); syncChat(); }
        toast('처음 상태로 돌렸어요');
    }

    window.AkmFinalOrder = { open, close, state: st };
})();

// #838-2(대표 「고」 10/24) 자동 송장 등록 — 최종발주 화면 맨 아래 새 묶음. 계약 = docs/838/838-api.md · 설계 = docs/838/838-자동송장등록-시공설계(정본).md 5절
//   무회귀: 위 최종발주(IIFE)의 함수·상태는 하나도 부르거나 바꾸지 않는다. 최종발주 창(#fo-panel)이 생기면 그 .fo-body 끝에 묶음을 붙일 뿐이다.
//   1단계 = 서버가 외부로 보내지 않는다(register 는 dry). 옛 서버(라우트 404)면 묶음을 숨긴다.
(() => {
    const $ = id => document.getElementById(id);
    const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const CH = ['naver', 'coupang', 'cafe24'];
    const CH_LABEL = { naver: '네이버', coupang: '쿠팡', cafe24: '자사몰' };
    // #1253 표시용 직영몰 갈래 — 짝 결과 줄의 store:'biz'(서버가 직영몰 주문에 단 표식)로만 가름 · 서버 칸(naver)은 직영몰 몫을 빼고 보임 · 직영몰 0 이면 줄·카드 없음(종전 화면 그대로)
    const DCH = ['naver', 'biz', 'coupang', 'cafe24'], DLABEL = { naver: '네이버', biz: '네이버 직영몰', coupang: '쿠팡', cafe24: '자사몰' };
    const bizIds = () => new Set(((ia.res && ia.res.rows) || []).filter(x => x.channel === 'naver' && x.store === 'biz').map(x => x.id));
    const dchOf = (x, biz) => (x && x.channel === 'naver' && (biz ? biz.has(x.id) : x.store === 'biz') ? 'biz' : x && x.channel);
    const labOf = (x, biz) => DLABEL[dchOf(x, biz)] || (x && x.channel) || '';
    const dchShow = biz => DCH.filter(c => c !== 'biz' || biz.size > 0);
    function splitCount(counts, items, state, biz) {   /* 서버 채널 수 → 표시 채널 수(직영몰 = 그 상태 줄 수 · 네이버 = 서버 수 − 직영몰) */
        const c = counts || {}, nb = biz.size ? (items || []).filter(it => it.channel === 'naver' && biz.has(it.id) && it.state === state).length : 0;
        return { naver: (c.naver || 0) - nb, biz: nb, coupang: c.coupang || 0, cafe24: c.cafe24 || 0 };
    }
    const RULE = {
        auto: '이름·번호·주소 일치', auto_multi: '이름·번호·주소 일치 · 박스 여러 개(첫 운송장 등록)', auto_qty_diff: '이름·번호·주소 일치 · 박스 수 다름',
        by_product: '같은 분 다른 품목 · 상품명으로 가름', same_item_any: '같은 분 같은 품목 · 하나씩 배정', indiv_store_addr: '개별 주소 · 스토어 주소 운송장', indiv_any: '개별 주소 · 그 구매자 운송장 하나',
        todo_product: '같은 분 여러 주문인데 상품명으로 못 가름', todo_pick: '짝이 안 맞아요 · 운송장을 골라 주세요', todo_indiv_none: '입력삭제 주문인데 운송장을 못 찾았어요',
    };
    const MAX_FILES = 4, MAX_BYTES = 5 * 1024 * 1024;
    const API = '/api/agent-office/invoice-auto/';
    const canReg = () => typeof currentUser !== 'undefined' && !!currentUser && currentUser.role !== 'accountant';   // #858 등록·보내기 = 직원 전부(서버 권한과 같게) · 세무사만 막음
    const call = (path, body) => window.api(API + path, 'POST', body, { timeoutMs: 180000 });
    const tno = v => { const s = String(v == null ? '' : v), d = s.replace(/\D/g, ''); return d.length === 12 ? d.replace(/(\d{4})(\d{4})(\d{4})/, '$1-$2-$3') : s; };   // 운송장 = 숫자 12자리(서버) → 4-4-4 로 끊어 보이기(값은 그대로)
    // #841 이름·연락처 전체(서버 recipient_name·recipient_tel) · 옛 서버면 마스킹 글
    const who = x => { if (!x) return ''; const n = String(x.recipient_name || '').trim(), p = String(x.recipient_tel || '').trim(); return n || p ? [n, p].filter(Boolean).join(' · ') : (x.recipient_masked || ''); };
    const ia = { probed: false, alive: false, busy: false, files: [], res: null, picks: new Map(), sugg: new Set(), reg: null, sent: false };

    function html() {
        return `
        <div class="fo-cards-head"><h3>자동 송장 등록 <small>CJ 운송장 파일을 올리면 그날 주문과 짝을 맞춰요</small></h3></div>
        <div class="fo-ia-drop" id="fo-ia-drop">
            <input type="file" id="fo-ia-file" accept=".xlsx,.xls" multiple hidden>
            <p>거래처 운송장 번호를 넣어주세요</p>
            <button type="button" class="fo-btn" id="fo-ia-pick">파일 고르기</button>
            <span class="fo-hint">최대 ${MAX_FILES}개 · 개당 5MB</span>
        </div>
        <ul class="fo-ia-files" id="fo-ia-files" hidden></ul>
        <div class="fo-acts">
            <label class="fo-pick fo-ia-datepick">발송일 <select id="fo-ia-date" aria-label="이 운송장을 보낸 날(발송일)"></select></label>
            <button type="button" class="fo-btn primary" id="fo-ia-match" disabled>짝 맞추기</button>
            <span class="fo-msg" id="fo-ia-msg" role="status" aria-live="polite"></span>
        </div>
        <div class="fo-ia-out" id="fo-ia-out" hidden></div>`;
    }
    function mount(panel) {
        const body = panel.querySelector('.fo-body'); if (!body || $('fo-ia')) return;
        const sec = document.createElement('section');
        sec.className = 'fo-sec fo-ia'; sec.id = 'fo-ia'; sec.hidden = true; sec.setAttribute('aria-label', '자동 송장 등록');
        sec.innerHTML = html();
        body.appendChild(sec);
        $('fo-ia-pick').addEventListener('click', () => { if (!ia.busy) $('fo-ia-file').click(); });
        $('fo-ia-file').addEventListener('change', e => { const l = Array.from(e.target.files || []); e.target.value = ''; addFiles(l); });
        const dz = $('fo-ia-drop');
        dz.addEventListener('dragover', e => { if (e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files')) { e.preventDefault(); dz.classList.add('on'); } });
        dz.addEventListener('dragleave', () => dz.classList.remove('on'));
        dz.addEventListener('drop', e => { dz.classList.remove('on'); if (!e.dataTransfer || !e.dataTransfer.files || !e.dataTransfer.files.length) return; e.preventDefault(); addFiles(Array.from(e.dataTransfer.files)); });
        $('fo-ia-files').addEventListener('click', e => { const b = e.target.closest('button[data-ia-rm]'); if (!b || ia.busy) return; ia.files.splice(Number(b.dataset.iaRm), 1); resetOut(); drawFiles(); });
        $('fo-ia-match').addEventListener('click', match);
        // #1186 발송일 칸 — 기본 「자동」(파일 이름의 월.일 · 없으면 오늘) · 사람이 고르면 그 날짜로 서버에 보냄(ship_date) · 결과가 나온 뒤 바꾸면 결과를 지우고 다시 [짝 맞추기]
        { const sel = $('fo-ia-date'), DOW = ['일', '월', '화', '수', '목', '금', '토'], t0 = Date.now() + 9 * 3600e3;
            sel.innerHTML = '<option value="">자동 · 파일 이름의 날짜(없으면 오늘)</option>' + [0, -1, -2, -3, -4, -5, -6, -7].map(n => { const d = new Date(t0 + n * 86400e3), iso = d.toISOString().slice(0, 10); return `<option value="${iso}">${d.getUTCMonth() + 1}/${d.getUTCDate()}(${DOW[d.getUTCDay()]})${n === 0 ? ' 오늘' : n === -1 ? ' 어제' : ''}</option>`; }).join('');
            sel.addEventListener('change', () => { if (ia.busy) return; if (ia.res) { resetOut(); say('발송일을 바꿨어요 · [짝 맞추기]를 다시 눌러 주세요'); } sync(); }); }
        $('fo-ia-out').addEventListener('change', onPick);
        $('fo-ia-out').addEventListener('click', onOutClick);
    }
    // 옛 서버 = 라우트 없음(404) → 묶음을 숨긴다. 빈 파일 목록은 새 서버가 400(파일 없음)으로 답한다(외부 조회 전 검사 · 계약 1절 오류).
    async function probe() {
        if (ia.probed || typeof window.api !== 'function') return; ia.probed = true;
        try { await call('match', { files: [] }); ia.alive = true; }
        catch (err) { ia.alive = !!(err && err.status && err.status !== 404); if (!err || !err.status) ia.probed = false; }   // 통신 끊김이면 다음에 창을 열 때 다시 물음
        const sec = $('fo-ia'); if (sec) sec.hidden = !ia.alive;
    }

    // ── 파일 ─────────────────────────────────────────────────────────────
    function addFiles(list) {
        const msg = []; let added = 0;
        for (const f of list) {
            if (!/\.xlsx?$/i.test(f.name)) { msg.push(`${f.name} = 엑셀이 아니에요`); continue; }
            if (f.size > MAX_BYTES) { msg.push(`${f.name} = 5MB를 넘어요`); continue; }
            if (ia.files.some(x => x.name === f.name && x.size === f.size)) continue;
            if (ia.files.length >= MAX_FILES) { msg.push(`파일은 ${MAX_FILES}개까지예요`); break; }
            ia.files.push(f); added++;
        }
        if (added) resetOut();
        drawFiles(); say(msg.join(' · '), !!msg.length);
    }
    function drawFiles() {
        const ul = $('fo-ia-files');
        ul.hidden = !ia.files.length;
        ul.innerHTML = ia.files.map((f, i) => { return `<li><span class="fo-ia-fname" title="${esc(f.name)}">${esc(f.name)}</span><button type="button" class="fo-x" data-ia-rm="${i}" aria-label="${esc(f.name)} 빼기" title="빼기">×</button></li>`; }).join('');
        sync();
    }
    const readB64 = f => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = () => no(new Error(f.name + ' 파일을 읽지 못했어요')); r.readAsDataURL(f); });
    const sfx = k => { try { if (typeof window.akmSfxLine === 'function') window.akmSfxLine(k); } catch (_) { /* 소리가 안 돼도 화면은 그대로 */ } };   // #1553-C 끝 결과(짝 맞추기 끝·채널 전송 끝·오류)에만 · 진행 초 안내는 안 울림
    function say(t, err) { const m = $('fo-ia-msg'); m.textContent = t ? (err ? '⚠ ' : '') + t : ''; m.classList.toggle('err', !!err); if (t && err) sfx('error'); }
    function sync() {
        $('fo-ia-match').disabled = ia.busy || !ia.files.length;
        $('fo-ia-pick').disabled = ia.busy;
        { const ds = $('fo-ia-date'); if (ds) ds.disabled = ia.busy || !!ia.reg; }   // #1186 준비·전송 뒤엔 발송일 잠금(바꾸려면 파일을 다시 올려 새로)
        const reg = $('fo-ia-reg'); if (reg) reg.disabled = ia.busy || !canReg() || todoLeft() > 0 || !!ia.reg;
        const sb = $('fo-ia-send'); if (sb) sb.disabled = ia.busy || ia.sent;
        $('fo-ia').classList.toggle('busy', ia.busy);
    }
    function resetOut() { ia.res = null; ia.picks = new Map(); ia.sugg = new Set(); ia.reg = null; ia.sent = false; closeModal(false); const o = $('fo-ia-out'); o.hidden = true; o.innerHTML = ''; $('fo-ia').classList.remove('has-out'); }

    // ── 짝 맞추기 ────────────────────────────────────────────────────────
    async function match() {
        if (ia.busy || !ia.files.length) return;
        ia.busy = true; resetOut(); sync();
        const t0 = Date.now(), tick = setInterval(() => say(`3채널 주문을 다시 불러와 짝을 맞추는 중 (${Math.round((Date.now() - t0) / 1000)}초)`), 1000);
        say('파일을 읽는 중');
        try {
            const files = []; for (const f of ia.files) files.push({ name: f.name, data: await readB64(f) });
            let indiv = null; try { const v = JSON.parse(localStorage.getItem('akm_fo_indiv') || 'null'); if (v && Array.isArray(v.keys) && Date.now() - Number(v.at || 0) < 3 * 86400e3) indiv = Object.assign({ date: v.date, at: v.at, keys: v.keys }, Array.isArray(v.hold) ? { hold: v.hold } : {}); } catch (e) { indiv = null; }   // #894 F2
            const pickedDate = /^\d{4}-\d{2}-\d{2}$/.test(($('fo-ia-date') || {}).value || '') ? $('fo-ia-date').value : '';   // #1186 사람이 고른 발송일(자동이면 안 보냄 = 서버가 파일 이름·오늘)
            const r = await call('match', Object.assign({ files }, indiv ? { indiv } : {}, pickedDate ? { ship_date: pickedDate } : {}));
            if (!r || !r.ok) throw new Error((r && r.error) || '짝 맞추기 결과를 받지 못했어요');
            ia.res = r; seedSuggest(); say(''); render(); showSec(); sfx('ok');
        } catch (err) { say(err && err.message ? err.message : String(err), true); showOut($('fo-ia-msg')); }
        finally { clearInterval(tick); ia.busy = false; sync(); }
    }
    // #1060(대표 11/9) 짝 맞추기 뒤 결과(또는 오류 글) 머리로 한 번 내림 · 머리가 이미 화면 안에 보이면 안 움직임
    function showOut(el) {
        if (!el || el.hidden || typeof el.scrollIntoView !== 'function') return;
        const box = el.closest('.fo-body'), r = box ? box.getBoundingClientRect() : { top: 0, bottom: window.innerHeight || document.documentElement.clientHeight }, t = el.getBoundingClientRect().top;   // 보이는 칸 = 최종발주 창 안 스크롤 칸(.fo-body)
        if (t >= r.top && t <= r.bottom - 80) return;
        el.scrollIntoView({ block: 'start', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    }
    // #1159(대표 11/15 「위로 잘려 있어」) 결과가 나오면 묶음 머리(제목)부터 보이게 — 종전은 결과 칸 머리를 판 맨 위에 붙여 제목·파일 줄이 위로 잘렸다
    //   제목과 요약 칩이 이미 보이면 안 움직임 · 움직일 때는 최종발주 스크롤 칸(.fo-body)만 움직임(바깥 틀은 그대로) · 묶음 위 8px 여유
    function showSec() {
        const sec = $('fo-ia'), sc = sec && sec.closest('.fo-body'), sum = sec && sec.querySelector('.fo-ia-sum'); if (!sc || !sum) return;
        const r = sc.getBoundingClientRect(), t = sec.getBoundingClientRect().top, sb = sum.getBoundingClientRect().bottom;
        if (t >= r.top && sb <= r.bottom) return;
        const y = Math.max(0, sc.scrollTop + t - r.top - 8), smooth = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        if (typeof sc.scrollTo === 'function') sc.scrollTo({ top: y, behavior: smooth ? 'smooth' : 'auto' }); else sc.scrollTop = y;
    }
    const todoRows = () => ((ia.res && ia.res.rows) || []).filter(r => r.status === 'todo');
    // #841 서버가 미리 고른 운송장(suggest · 고를 목록 안의 것만) = 선택해 두고 「확인 필요」 · 사람이 바꾸면 「고름」
    function seedSuggest() { todoRows().forEach(x => { const v = x.suggest == null ? '' : String(x.suggest); if (v && (x.pick_options || []).some(o => String(o.tracking) === v)) { ia.picks.set(x.id, v); ia.sugg.add(x.id); } else if (x.rule === 'todo_indiv_none' && !(x.pick_options || []).length) ia.picks.set(x.id, 'manual'); }); }   // #937 고를 운송장 0 = 등록 안 막음(수기 줄로)
    const todoLeft = () => todoRows().filter(r => !ia.picks.has(r.id)).length;

    function render() {
        const r = ia.res, out = $('fo-ia-out'); if (!r) return;
        const rows = r.rows || [], auto = rows.filter(x => x.status === 'auto'), todo = todoRows(), s = r.summary || {};
        const qty2 = rows.filter(x => (x.tracking_all || []).length > 1).length;
        const fetchErr = CH.filter(c => r.fetch && r.fetch[c] && !r.fetch[c].ok);
        const files = (r.files || []).map((f, i) => { const lb = f.partner_label || (f.partner && f.partner !== '?' ? f.partner : '') || ('파일' + (i + 1)); return `${esc(lb)} ${Number(f.rows) || 0}박스`; }).join(' · ');   // #1051 거래처 이름 + 박스(운송장 1줄 = 1박스) · 못 정하면 「파일n」
        const bz = r.by_biz || null, chB = c => { const bc = r.by_channel || {}; if (c === 'biz') return bz || {}; const b = bc[c] || {}; return c === 'naver' && bz ? { auto: (b.auto || 0) - (bz.auto || 0), todo: (b.todo || 0) - (bz.todo || 0), skipped: (b.skipped || 0) - (bz.skipped || 0) } : b; };   // #1253 직영몰 카드(있을 때만) · 네이버 = 직영몰 몫 뺌
        const chRow = c => { const b = chB(c); return `<li><b>${DLABEL[c]}</b><span>자동 <em>${b.auto || 0}</em> · 할 일 <em>${b.todo || 0}</em>${b.skipped ? ` · 등록 안 하는 박스 <em>${b.skipped}</em>` : ""}</span></li>`; };
        out.innerHTML = `
            ${r.marks && r.marks.source === 'none' ? `<p class="fo-hint fo-ia-warn" role="alert"><b>최종발주 표식 없음 · 날짜 확인</b> — ${esc(r.ship_date || '')} 날짜로 저장된 최종발주 표식(입력삭제 · 오늘 안 나감)이 없어요. 발송일이 맞는지 위 「발송일」 칸에서 확인해 주세요 · 그날 최종발주를 안 만들었다면 그대로 진행해도 돼요</p>` : ''}
            <p class="fo-hint"><b>${esc(r.ship_date || '')} 발송분</b>${r.ship_date_src === 'picked' ? '(고른 날짜)' : r.ship_date_src === 'file' ? '(파일 이름에서 읽음)' : r.ship_date_src === 'today' ? '(파일 이름에 날짜가 없어 오늘로)' : ''} · ${files || '파일 없음'} · 운송장 ${s.shipments || 0}개 · 금일 미발송건 ${Number(r.orders_without_tracking) || 0}건(지정일 안 보낸 줄)${Number(s.ship_except) > 0 ? ` · <b>택배예외 ${Number(s.ship_except)}건</b> = 다른 택배사로 직접 발송처리(이 짝 맞추기 대상 아님)` : ''}${r.marks && r.marks.source === 'server' && r.marks.differs ? ` · 서버 표식 사용(${r.marks.local === 'none' ? '이 브라우저엔 표식 없음' : '이 브라우저 값과 달라 마지막 저장 기준'}${marksWho(r.marks)})` : ''}</p>
            ${fetchErr.length ? `<p class="fo-hint err" role="alert">${fetchErr.map(c => `${CH_LABEL[c]} 주문을 못 불러왔어요(${esc(r.fetch[c].error || '오류')}) — 그 채널 운송장은 「주문 없음」으로 남아요`).join('<br>')}</p>` : ''}
            <div class="fo-sum fo-ia-sum">
                <span>자동 <b>${s.auto || 0}</b></span><span class="${todo.length ? 'warn' : ''}">할 일 <b>${todo.length}</b></span><span>현금(송장만) <b>${s.cash || 0}</b></span><span>수량2 <b>${qty2}</b></span><span>다른 주소 박스 <b>${s.extra || 0}</b></span><span${fetchErr.length && s.unmatched ? ' class="warn"' : ''}>주문 없음 <b>${s.unmatched || 0}</b></span>
            </div>
            <ul class="fo-ch fo-ia-ch">${DCH.filter(c => c !== 'biz' || bz).map(chRow).join('')}</ul>
            <div class="fo-ia-todo" id="fo-ia-todo">${todo.length ? todo.map(cardHtml).join('') : fetchErr.length ? '' : '<p class="fo-done">고를 것이 없어요 · 전부 자동으로 짝이 맞았어요</p>'}${fetchErr.length ? `<p class="fo-hint err fo-ia-fetchbad" role="alert"><b><i data-ic=warn></i> ${fetchErr.map(c => CH_LABEL[c]).join('·')} 주문을 못 불러와 운송장 ${Number(s.unmatched) || 0}개가 안 붙었어요</b> — 같은 파일로 [짝 맞추기]를 다시 눌러 주세요</p>` : ''}</div>
            ${listHtml(`자동 ${auto.length}`, auto, !todo.length, x => [labOf(x), who(x), `${x.option || ''}${x.qty > 1 ? ' × ' + x.qty : ''}`, trk(x), RULE[x.rule] || x.rule])}
            ${listHtml(`현금(송장만) ${(r.cash || []).length}`, r.cash || [], false, x => ['', who(x), x.product, tno(x.tracking), x.why])}
            ${listHtml(`다른 주소 박스 ${(r.extra || []).length}`, r.extra || [], false, x => ['', who(x), x.product || '', tno(x.tracking), x.why])}
            ${listHtml(`주문 없음 ${(r.unmatched || []).length}`, r.unmatched || [], false, x => ['', who(x), x.product, tno(x.tracking), x.why])}
            <div class="fo-acts fo-ia-regbar">
                <button type="button" class="fo-btn primary" id="fo-ia-reg">등록</button>
                <span class="fo-msg" id="fo-ia-reg-msg" role="status"></span>
            </div>
            <div class="fo-ia-result" id="fo-ia-result" hidden></div>
            <div class="fo-reset-confirm fo-ia-confirm send" id="fo-ia-confirm" role="alertdialog" aria-labelledby="fo-ia-q" hidden></div>`;
        out.hidden = false; $('fo-ia').classList.add('has-out'); regNote(); sync();
    }
    const trk = x => { const a = x.tracking_all || []; return tno(x.tracking || '') + (a.length > 1 ? ` 외 ${a.length - 1}` : ''); };
    function listHtml(title, list, open, cols) {   // #1159 open = 할 일 0 이면 자동 목록을 처음부터 펼쳐 남는 높이를 씀(누르면 접힘 · 종전 동작 그대로)
        if (!list.length) return '';
        return `<details class="fo-ia-list"${open ? ' open' : ''}><summary>${esc(title)}건 보기</summary><div class="fo-ia-scroll"><table><thead><tr><th>채널</th><th>받는 분</th><th>상품</th><th>운송장</th><th>근거</th></tr></thead><tbody>${list.map(x => `<tr>${cols(x).map(v => `<td>${esc(v)}</td>`).join('')}</tr>`).join('')}</tbody></table></div></details>`;
    }
    const marksWho = m => { const t = Date.parse(String(m.updated_at || '')), d = Number.isFinite(t) ? new Date(t + 9 * 3600e3).toISOString() : ''; return [d ? `${+d.slice(5, 7)}/${+d.slice(8, 10)} ${d.slice(11, 16)}` : '', m.updated_by ? esc(m.updated_by) : ''].filter(Boolean).map(x => ' · ' + x).join(''); };   // #939 표식 저장 시각·저장한 사람
    function cardHtml(x) {
        const v = ia.picks.get(x.id), noOpt = x.rule === 'todo_indiv_none' && !(x.pick_options || []).length, done = v != null && !noOpt, sg = done && ia.sugg.has(x.id);
        const opts = (x.pick_options || []).map(o => `<option value="${esc(o.tracking)}"${v === o.tracking ? ' selected' : ''}>${esc(tno(o.tracking))} · ${esc(who(o))} · ${esc(o.product || '')}</option>`).join('');
        return `<div class="fo-card" data-state="${sg ? 'open' : done ? 'done' : 'open'}" data-ia-id="${esc(x.id)}">
            <div class="fo-card-top"><span class="fo-tag" data-k="pick">${esc(labOf(x))}</span><b>${esc(who(x))} · ${esc(x.option || '')}${x.qty > 1 ? ' × ' + x.qty : ''}</b></div>
            <div class="fo-card-body"><div class="fo-line"><span>왜</span><p>${esc(x.why || RULE[x.rule] || x.rule)}</p></div><div class="fo-line"><span>주문번호</span><p>${esc(x.order_key)}</p></div></div>
            <div class="fo-card-acts">${noOpt ? '<span class="fo-wait">고를 운송장이 없어요 · 채널에서 직접 등록하거나 빠진 거래처 파일을 넣어 다시 짝 맞추기</span>' : `<label class="fo-pick">운송장 <select data-ia-pick="${esc(x.id)}" aria-label="${esc(who(x))} 주문에 붙일 운송장"><option value=""${done ? '' : ' selected'}>고르기</option>${opts}<option value="manual"${v === 'manual' ? ' selected' : ''}>수기로 둘게요(등록 안 함)</option></select></label>${sg ? `<span class="fo-ia-sg">${esc(x.suggest_why || '확인 필요 · 미리 고름')}</span>` : done ? `<span class="fo-done">${v === 'manual' ? '수기로 둠' : '고름'}</span>` : '<span class="fo-wait">아직 안 고름</span>'}`}</div>
        </div>`;
    }
    function onPick(e) {
        const sel = e.target.closest('select[data-ia-pick]'); if (!sel) return;
        const id = sel.dataset.iaPick;
        // #1186 화면 표시 = 실제 전송이 늘 같게: 보내는 중·이미 보낸 뒤 = 고른 값으로 되돌림(안 바뀜) · [등록](준비)만 한 상태에서 바꾸면 준비를 무르고 다시 [등록]
        if (ia.busy || ia.sent || (ia.reg && ia.reg.dry === false)) { const cur = ia.picks.get(id); sel.value = cur == null ? '' : cur; const m0 = $('fo-ia-reg-msg'); if (m0 && !ia.busy) { m0.classList.remove('err'); m0.textContent = '이미 채널에 보낸 뒤라 운송장을 바꿀 수 없어요'; } return; }
        let redo = false;
        if (ia.reg) { ia.reg = null; redo = true; const rb = $('fo-ia-result'); if (rb) { rb.hidden = true; rb.innerHTML = ''; } const cb = $('fo-ia-confirm'); if (cb) cb.hidden = true; }
        const v = sel.value;
        ia.sugg.delete(id); if (!v) ia.picks.delete(id); else ia.picks.set(id, v);
        const card = sel.closest('.fo-card'), row = todoRows().find(x => x.id === id);
        if (card && row) { card.outerHTML = cardHtml(row); const ns = document.querySelector(`select[data-ia-pick="${CSS.escape(id)}"]`); if (ns) ns.focus({ preventScroll: true }); }
        const sp = $('fo-ia-out').querySelector('.fo-ia-sum span:nth-child(2)'); if (sp) sp.classList.toggle('warn', todoLeft() > 0);
        regNote(); sync();
        if (redo) { const m1 = $('fo-ia-reg-msg'); if (m1 && !todoLeft()) m1.textContent = '운송장을 바꿨어요 · [등록]을 다시 눌러 주세요(앞의 준비는 지웠어요)'; }
    }
    function regNote() {
        const m = $('fo-ia-reg-msg'); if (!m) return;
        m.classList.remove('err');
        m.textContent = !canReg() ? '' : todoLeft() ? `할 일 ${todoLeft()}건을 먼저 골라 주세요` : ia.reg ? '' : (ia.sugg.size ? `미리 고른 ${ia.sugg.size}건(주황)을 확인해 주세요 · ` : '') + '[등록] = 준비만 해요 · 채널에 보내기 전에 한 번 더 물어요';
    }
    // #838-5 두 단계: [등록] = 준비(dry · 채널 전송 0 · 같은 실행에서 다시 해도 됨) → 서버 설정 send_enabled 가 켜져 있으면 [채널에 보내기] + 확인 한 번(되돌릴 수 없음)
    //   #841(대표 10/25): [등록]은 묻지 않고 바로 준비 조회 · 보내기 확인(주황)만 남김
    function askSend() {
        const box = $('fo-ia-confirm'), g = ia.reg, biz = bizIds(), rd0 = (g && g.ready) || {}, tot = CH.reduce((a, c) => a + (rd0[c] || 0), 0), rd = splitCount(rd0, g && g.items, 'ready', biz);   // #1253 직영몰 건수 따로(합계 = 서버 수 그대로)
        const fe = fetchBad();   // #1339 못 불러온 채널 = 이번에 안 나감(되묻기에 한 줄)
        box.innerHTML = `<p id="fo-ia-q"><b>채널에 실제로 보내요 · 되돌릴 수 없어요.</b> ${dchShow(biz).map(ch => `${DLABEL[ch]} ${rd[ch] || 0}건`).join(' · ')} = ${tot}건을 발송처리해요. 틀린 송장은 채널에서 취소할 수 없어요.${fe.length ? `<br><b class="fo-ia-fetchbad">${fe.map(c => CH_LABEL[c]).join('·')} 주문을 못 불러와 이번에 안 나가요</b> — 보낸 뒤 같은 파일로 [짝 맞추기]를 다시 눌러 주세요` : ''}</p>
            <div class="fo-acts"><button type="button" class="fo-btn primary" id="fo-ia-send-yes">보내기</button><button type="button" class="fo-btn" id="fo-ia-no">취소</button></div>`;
        $('fo-ia-send').closest('.fo-acts').after(box);
        box.hidden = false;
        box.scrollIntoView({ block: 'nearest' });   // #1253 [채널에 보내기]가 판 아래 끝이면 띠가 판 밖에 그려져 [보내기]·[취소]가 안 보였음(scroll-margin = 떠 있는 「↑ 맨 위」 자리 비움)
        $('fo-ia-send-yes').focus({ preventScroll: true });
    }
    const picksNow = () => { const p = {}; todoRows().forEach(x => { p[x.id] = ia.picks.get(x.id); }); return p; };
    async function register() {
        $('fo-ia-confirm').hidden = true;
        if (ia.busy || !ia.res || !canReg() || todoLeft()) return;
        ia.busy = true; sync(); const m = $('fo-ia-reg-msg'); m.classList.remove('err'); m.textContent = '준비하는 중';
        try {
            const r = await call('register', { run_id: ia.res.run_id, picks: picksNow(), skip: [], dry: true });
            if (!r || !r.ok) throw new Error((r && r.error) || '등록 결과를 받지 못했어요');
            ia.reg = r; m.textContent = ''; drawResult();
        } catch (err) { m.textContent = '⚠ ' + (err && err.message ? err.message : String(err)); m.classList.add('err'); sfx('error'); }
        finally { ia.busy = false; sync(); }
    }
    async function send() {
        $('fo-ia-confirm').hidden = true;
        if (ia.busy || !ia.reg || ia.sent || !canReg()) return;
        ia.busy = true; ia.sent = true; sync(); const m = $('fo-ia-send-msg'); m.classList.remove('err'); m.textContent = '채널에 보내는 중 — 창을 닫지 마세요';
        try {
            const r = await call('register', { run_id: ia.res.run_id, picks: picksNow(), skip: [], dry: false });
            if (!r || !r.ok) throw Object.assign(new Error((r && r.error) || '결과를 받지 못했어요'), { status: 0 });
            ia.reg = r; m.textContent = ''; drawResult(); openModal(); sfx('ok');
        } catch (err) {
            const st = err && err.status, b = (err && err.body) || {};
            if (st === 409 && b.dry === true && b.send_enabled === false) { ia.sent = false; ia.reg = Object.assign({}, ia.reg, b, { ok: true }); drawResult(); say2('전송이 꺼져 있어요 — 준비만 저장했어요(총괄이 켜면 다시 보낼 수 있어요)'); }
            else if (st === 409) say2((err && err.message) || '이미 보낸 실행이에요 — 실패 줄은 [짝 맞추기]를 새로 해서 보내세요');
            else if (st && st >= 400 && st < 500) { ia.sent = false; say2(err.message); }   // 403·404 = 보내기 전에 거절(전송 0)
            else say2('응답을 못 받았어요 — 보낸 줄이 있을 수 있으니 채널 화면을 먼저 확인해 주세요(다시 누르지 마세요)');
        } finally { ia.busy = false; sync(); }
    }
    function say2(t) { const m = $('fo-ia-send-msg'); if (!m) return; m.textContent = '⚠ ' + t; m.classList.add('err'); sfx('error'); }
    // 실패·수기 줄(화면에서 만들 때) = 등록 결과에서 준비·보냄·이미 등록·뺌이 아닌 줄 + 수기로 둔 줄(#961 주문에 안 붙은 운송장은 따로 = unmatchedRows)
    function failRows() {
        const r = ia.res, g = ia.reg, byId = new Map(((r && r.rows) || []).map(x => [x.id, x])), out = [], seen = new Set();
        const WHY = { failed: '실패(채널이 거절)', unknown: '모름 · 응답을 못 받았어요 · 다시 보내지 말고 채널 화면에서 확인', manual: '수기' }, NOWHY = '이유 미상 · 총괄 확인';
        ia.failExtra = false; const bz = bizIds();
        ((g && g.items) || []).filter(it => !/^(ready|already|sent|skipped)$/.test(it.state || '')).forEach(it => { const x = byId.get(it.id) || {}; seen.add(it.id); out.push([labOf(it, bz), it.order_key || x.order_key || '', who(x), x.option || '', it.tracking || '', (WHY[it.state] || '전송 안 됨(' + (it.state || '?') + ')') + (it.error ? ' · ' + it.error : it.state === 'manual' ? ' · 고르지 않았거나 수기로 골랐어요' : it.state === 'unknown' ? '' : ' · ' + NOWHY)]); });
        todoRows().filter(x => ia.picks.get(x.id) === 'manual' && !seen.has(x.id)).forEach(x => { ia.failExtra = true; out.push([labOf(x), x.order_key, who(x), x.option || '', '', '수기로 둠 · ' + (RULE[x.rule] || x.rule || NOWHY)]); });
        return out;
    }
    const fetchBad = () => { const r = ia.res; return r && r.fetch ? CH.filter(c => r.fetch[c] && !r.fetch[c].ok) : []; };   // #1339 짝 맞출 때 못 불러온 채널
    // #961 주문에 안 붙은 운송장 = 전송 실패 아님(확인만) · 이유 = 서버 판정 글
    const unmatchedRows = () => ((ia.res && ia.res.unmatched) || []).map(x => ({ x, why: x.why || '이유 미상 · 총괄 확인' }));
    function drawResult() {
        const g = ia.reg, box = $('fo-ia-result'); if (!g) return;
        const items = g.items || [], byId = new Map(((ia.res && ia.res.rows) || []).map(x => [x.id, x])), fails = failRows(), ums = unmatchedRows();
        const biz = bizIds(), shows = dchShow(biz), per = c => items.filter(it => dchOf(it, biz) === c), st = (c, s) => per(c).filter(it => it.state === s).length;   // #1253 표시 채널(직영몰 있으면 한 줄 더)
        const sum = k => CH.reduce((a, c) => a + ((g[k] || {})[c] || 0), 0), dc = k => splitCount(g[k], items, k, biz);
        const mk = (Number(g.manual) || 0) + (Number(g.skipped) || 0) ? `<p class="fo-hint fo-ia-note">안 됨 가운데 수기 <b>${Number(g.manual) || 0}</b> · 뺌 <b>${Number(g.skipped) || 0}</b></p>` : '';
        const held = items.filter(it => it.state === 'manual'), heldHtml = () => held.length ? `<ul class="fo-ia-bad">${held.map(it => { const x = byId.get(it.id) || {}; return `<li data-k="failed"><b>수기 · 등록 안 함</b><span>${esc(labOf(it, biz))} · ${esc(who(x))} · ${esc(it.order_key || x.order_key || '')}${it.tracking ? ' · ' + esc(tno(it.tracking)) : ''} · ${esc(it.error || '고르지 않았거나 수기로 골랐어요')}</span></li>`; }).join('')}</ul>` : '';   // #961 이유 없는 수기 줄도 보임
        // #1186 「이미 등록」으로 묶인 줄 가운데 앞 실행 결과를 모르는 것(전송 중 서버가 멈춤 등) = 따로 보여 줌(다시 안 보냄 · 채널 화면에서 확인)
        const unk = items.filter(it => it.state === 'already' && /^(unknown|sending)$/.test(it.prev_state || ''));
        const unkHtml = unk.length ? `<div class="fo-ia-um"><p class="fo-hint err" role="alert"><b>앞 실행에서 결과를 모르는 줄 ${unk.length}건</b> · 다시 보내지 않아요 · 채널 화면에서 발송처리가 됐는지 확인해 주세요</p><ul class="fo-ia-bad">${unk.map(it => { const x = byId.get(it.id) || {}; return `<li data-k="unknown"><b>모름 · 채널에서 확인</b><span>${esc(labOf(it, biz))} · ${esc(who(x))} · ${esc(it.order_key || x.order_key || '')}${it.tracking ? ' · ' + esc(tno(it.tracking)) : ''}</span></li>`; }).join('')}</ul></div>` : '';
        let head, table, extra = '';
        if (g.dry === false) {
            const cf = g.confirmed;
            head = `<h3>보낸 결과 <small>보냄 ${sum('sent')} · 실패 ${sum('failed')} · 모름 ${sum('unknown')}</small></h3>`;
            table = `<thead><tr><th>채널</th><th>보냄</th><th>실패</th><th>모름</th><th>이미 등록</th></tr></thead><tbody>
                ${(() => { const S = dc('sent'), F = dc('failed'), U = dc('unknown'); return shows.map(c => `<tr><td>${DLABEL[c]}</td><td>${S[c]}</td><td>${F[c]}</td><td class="${U[c] ? 'bad' : ''}">${U[c]}</td><td>${st(c, 'already')}</td></tr>`).join(''); })()}
                <tr class="tot"><td>합계</td><td>${sum('sent')}</td><td>${sum('failed')}</td><td>${sum('unknown')}</td><td>${Number(g.already) || 0}</td></tr></tbody>`;
            extra += mk;
            const bad = items.filter(it => it.state === 'failed' || it.state === 'unknown');
            if (cf && cf.checked) extra += `<p class="fo-hint">네이버 발송 상태 확인 ${Number(cf.naver) || 0}/${cf.checked}건</p>`;
            else if (cf && cf.error) extra += `<p class="fo-hint">네이버 발송 상태 확인을 못 했어요(${esc(cf.error)}) — 보낸 결과는 위 표 그대로예요</p>`;
            extra += heldHtml();
            if (bad.length) extra += `<ul class="fo-ia-bad">${bad.map(it => { const x = byId.get(it.id) || {}; return `<li data-k="${it.state}"><b>${it.state === 'unknown' ? '모름 · 다시 안 보냄 · 채널 화면에서 확인' : '실패 · 다음 [짝 맞추기] 때 다시 보낼 수 있어요'}</b><span>${esc(labOf(it, biz))} · ${esc(who(x))} · ${esc(it.order_key || '')} · ${esc(tno(it.tracking))}${it.error ? ' · ' + esc(it.error) : it.state === 'failed' ? ' · 이유 미상 · 총괄 확인' : ' · 응답을 못 받았어요'}</span></li>`; }).join('')}</ul>`;
        } else {
            head = `<h3>등록 준비 ${g.send_enabled ? '<small>아직 채널에 보내지 않았어요</small>' : '<small>시험 단계 · 채널로 보낸 것 0</small>'}</h3>`;
            table = `<thead><tr><th>채널</th><th>준비됨</th><th>이미 등록</th><th>안 됨</th></tr></thead><tbody>
                ${(() => { const R = dc('ready'); return shows.map(c => `<tr><td>${DLABEL[c]}</td><td>${R[c]}</td><td>${st(c, 'already')}</td><td>${per(c).length - st(c, 'ready') - st(c, 'already')}</td></tr>`).join(''); })()}
                <tr class="tot"><td>합계</td><td>${sum('ready')}</td><td>${Number(g.already) || 0}</td><td>${items.filter(it => CH.includes(it.channel) && it.state !== 'ready' && it.state !== 'already').length}</td></tr></tbody>`;
            const canSend = g.send_enabled === true && canReg() && !ia.sent && sum('ready') > 0;
            extra = g.send_enabled === true
                ? `<div class="fo-acts">${canSend ? `<button type="button" class="fo-btn primary" id="fo-ia-send">채널에 보내기 (${sum('ready')}건)</button>` : ''}<span class="fo-msg" id="fo-ia-send-msg" role="status"></span></div>`
                : `<div class="fo-acts"><span class="fo-msg" id="fo-ia-send-msg" role="status">${ia.sent ? '' : '지금은 채널 전송이 꺼져 있어요 — 준비만 저장했어요'}</span></div>`;
            extra = mk + heldHtml() + extra;
        }
        const cpUnk = items.some(it => it.channel === 'coupang' && (it.state === 'unknown' || (it.state === 'already' && it.prev_state === 'unknown')));   // #1339-2 · 다시 확인이 보는 줄(state unknown)과 같게(sending 은 10분 뒤 unknown 이 된 뒤에)
        const rcm = ia.recheckMsg && ia.res && ia.recheckMsg.run === ia.res.run_id ? ia.recheckMsg : null;   // #1339-2 다시 확인 결과 글 = 모름이 0 이 돼도 남김(단추만 모름 있을 때)
        if (cpUnk || rcm) extra += `<div class="fo-acts">${cpUnk ? '<button type="button" class="fo-btn" id="fo-ia-recheck">쿠팡 「모름」 다시 확인</button>' : ''}<span class="fo-msg${rcm && rcm.err ? ' err' : ''}" id="fo-ia-recheck-msg" role="status">${esc(rcm ? rcm.t : '쿠팡 발주서를 읽어 들어갔는지만 봐요(보내는 것 없음)')}</span></div>`;
        box.innerHTML = `${head}<div class="fo-ia-scroll fo-ia-ctab"><table>${table}</table></div>${unkHtml}${extra}
            <div class="fo-acts">${fails.length ? `<button type="button" class="fo-btn" id="fo-ia-dl">실패 줄 내려받기 (${fails.length})</button>` : '<span class="fo-done">실패·수기 줄 없음</span>'}${fetchBad().length ? `<span class="fo-hint err fo-ia-fetchbad">주문 없음 ${ums.length} · 못 불러온 채널 ${fetchBad().map(c => CH_LABEL[c]).join('·')}</span>` : ''}<span class="fo-msg" id="fo-ia-dl-msg" role="status"></span></div>
            ${ums.length ? `<div class="fo-ia-um" id="fo-ia-um"><p class="fo-hint"><b>주문에 안 붙은 운송장 ${ums.length} (확인만)</b> · 전송 실패가 아니에요</p><ul class="fo-ia-bad">${ums.map(u => `<li data-k="um"><b>${esc(u.why)}</b><span>${esc(who(u.x))} · ${esc(u.x.product || '')} · ${esc(tno(u.x.tracking))}</span></li>`).join('')}</ul><div class="fo-acts"><button type="button" class="fo-btn" id="fo-ia-dl-um">이 줄 내려받기 (${ums.length})</button></div></div>` : ''}`;
        box.hidden = false; regNote();
        box.scrollIntoView({ block: 'nearest' });
    }
    // 서버 수기 파일(manual_file · 네이버 일괄발송 시트 꼴)이 있으면 그것 · 없거나 못 받으면 화면에서 만든 표
    function downloadUm() {   // #961 주문에 안 붙은 운송장 파일(받는 분 = 전체 이름·번호 #1141 · 이유 칸)
        const rows = unmatchedRows(); if (!rows.length || typeof XLSX === 'undefined') return;
        const ws = XLSX.utils.aoa_to_sheet([['운송장', '받는 분', '상품', '이유'], ...rows.map(u => [u.x.tracking || '', who(u.x), u.x.product || '', u.why])]);   /* #1141 who = 전체 이름·번호(없으면 종전 가림 값) */
        ws['!cols'] = [{ wch: 16 }, { wch: 18 }, { wch: 36 }, { wch: 60 }];
        const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, '주문에 안 붙은 운송장');
        XLSX.writeFile(wb, `자동송장등록_안붙은운송장_${(ia.res && ia.res.ship_date) || ''}.xlsx`);
    }
    async function download() {
        const g = ia.reg, msg = $('fo-ia-dl-msg'); if (msg) { msg.textContent = ''; msg.classList.remove('err'); }
        const rows0 = failRows();
        if (!rows0.length) return;
        if (!ia.failExtra && g && g.manual_file && /^\/api\/agent-office\/invoice-auto\/manual\/\d+$/.test(g.manual_file)) {   // #961 수기로 고른 줄이 등록 결과 밖에 있으면 화면 표(숫자와 파일을 같게)
            try {
                const res = await fetch(g.manual_file, { headers: { Authorization: 'Bearer ' + (localStorage.getItem('jwt_token') || '') } });
                if (!res.ok) throw new Error('HTTP ' + res.status);
                const blob = await res.blob(), cd = res.headers.get('Content-Disposition') || '', m = /filename\*=UTF-8''([^;]+)/i.exec(cd) || /filename="?([^";]+)"?/i.exec(cd);
                let name = `자동송장등록_실패줄_${(ia.res && ia.res.ship_date) || ''}.xlsx`; if (m) { try { name = decodeURIComponent(m[1]); } catch (_) { name = m[1]; } }
                const a = document.createElement('a'), url = URL.createObjectURL(blob); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 4000);
                return;
            } catch (err) { if (msg) msg.textContent = '서버 파일을 못 받아 화면에서 만들었어요(' + (err && err.message ? err.message : err) + ')'; }
        }
        const rows = failRows(); if (!rows.length || typeof XLSX === 'undefined') return;
        const ws = XLSX.utils.aoa_to_sheet([['채널', '주문번호', '받는 분', '상품', '운송장', '사유'], ...rows]);
        ws['!cols'] = [{ wch: 8 }, { wch: 24 }, { wch: 16 }, { wch: 36 }, { wch: 16 }, { wch: 40 }];
        const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, '수기 등록');
        XLSX.writeFile(wb, `자동송장등록_실패줄_${(ia.res && ia.res.ship_date) || ''}.xlsx`);
    }
    function onOutClick(e) {
        const b = e.target.closest('button'); if (!b || ia.busy) return;
        if (b.id === 'fo-ia-reg') { if (!b.disabled) register(); }
        else if (b.id === 'fo-ia-send') askSend();
        else if (b.id === 'fo-ia-send-yes') send();
        else if (b.id === 'fo-ia-no') { $('fo-ia-confirm').hidden = true; const back = $('fo-ia-send') || $('fo-ia-reg'); if (back) back.focus({ preventScroll: true }); }
        else if (b.id === 'fo-ia-dl') download();
        else if (b.id === 'fo-ia-dl-um') downloadUm();
        else if (b.id === 'fo-ia-recheck') recheck(b);
    }
    // #1339-2 쿠팡 「모름」 다시 확인 — 서버가 쿠팡 발주서를 읽어 들어감(sent)·안 들어감(failed)으로 바꿈 · 쿠팡에 보내는 것 0
    async function recheck(btn) {
        if (ia.busy) return; ia.busy = true; sync(); const m = $('fo-ia-recheck-msg'); if (m) { m.classList.remove('err'); m.textContent = '쿠팡에서 다시 확인하는 중'; }
        try {
            const r = await call('recheck', {});
            if (!r || !r.ok) throw new Error((r && r.error) || '결과를 받지 못했어요');
            const by = new Map((r.items || []).map(x => [String(x.box_id), x]));
            ((ia.reg && ia.reg.items) || []).forEach(it => { const x = it.channel === 'coupang' ? by.get(String(it.box_id)) : null; if (!x || x.state === 'unknown') return; if (it.state === 'unknown') { it.state = x.state; it.error = x.why; } else if (it.state === 'already') it.prev_state = x.state; });
            if (ia.reg && ia.reg.dry === false) { const c = ia.reg.unknown || (ia.reg.unknown = {}); const k = (r.items || []).filter(x => x.state !== 'unknown' && ((ia.reg.items || []).some(it => it.channel === 'coupang' && String(it.box_id) === String(x.box_id) && it.state === x.state))).length; c.coupang = Math.max(0, (c.coupang || 0) - k); ['sent', 'failed'].forEach(s => { const o = ia.reg[s] || (ia.reg[s] = {}); o.coupang = (o.coupang || 0) + (r.items || []).filter(x => x.state === s && (ia.reg.items || []).some(it => it.channel === 'coupang' && String(it.box_id) === String(x.box_id) && it.state === s)).length; }); }
            const diff = (r.items || []).filter(x => x.diff).length;
            ia.recheckMsg = { run: ia.res && ia.res.run_id, t: r.checked ? `쿠팡에서 다시 확인했어요 — 들어감 ${r.sent} · 안 들어감 ${r.failed}${r.unknown ? ` · 그대로 모름 ${r.unknown}${diff ? `(운송장 다름 ${diff})` : ''}` : ''}${r.failed ? ' · 안 들어간 줄은 같은 파일로 [짝 맞추기]→[등록]→[채널에 보내기]' : ''}` : (r.note || '쿠팡 「모름」 줄이 없어요') };
            drawResult();   // 결과 글은 ia.recheckMsg 로 그려짐(모름이 다 풀려 단추가 없어져도)
        } catch (err) { ia.recheckMsg = { run: ia.res && ia.res.run_id, t: '⚠ ' + (err && err.message ? err.message : String(err)), err: true }; const m2 = $('fo-ia-recheck-msg'); if (m2) { m2.textContent = ia.recheckMsg.t; m2.classList.add('err'); } }
        finally { ia.busy = false; sync(); }
    }

    // #841 보낸 결과 팝업 — 전부 성공이면 한 줄 · 실패·모름이 있으면 성공 수 + 그 줄 목록 + [수기 파일 내려받기] · Esc·바깥·[닫기]로 닫힘
    let modalBack = null;
    function openModal() {
        const g = ia.reg; if (!g || g.dry !== false) return;
        closeModal(false);
        const byId = new Map(((ia.res && ia.res.rows) || []).map(x => [x.id, x])), items = g.items || [];
        const biz = bizIds(), S = splitCount(g.sent, items, 'sent', biz), okLine = dchShow(biz).map(c => `${DLABEL[c]} ${S[c]}`).join(' · ');   // #1253 직영몰 따로
        const bad = items.filter(it => it.state === 'failed' || it.state === 'unknown' || (it.state === 'manual' && it.error)), held = bad.filter(it => it.state === 'manual').length;
        const tot = k => CH.reduce((a, c) => a + ((g[k] || {})[c] || 0), 0), ok = !bad.length && !tot('failed') && !tot('unknown');
        const body = ok
            ? `<p class="fo-iam-big">오류 없음</p><p class="fo-iam-line">${esc(okLine)}</p>`
            : `<p class="fo-iam-line">보냄 <b>${tot('sent')}</b> · ${esc(okLine)}</p><p class="fo-iam-line warn">실패 <b>${tot('failed')}</b> · 모름 <b>${tot('unknown')}</b>${held ? ` · 수기 <b>${held}</b>` : ''} — 아래 줄은 채널 화면에서 확인하거나 수기로 넣어 주세요</p>
               <ul class="fo-iam-list">${bad.map(it => { const x = byId.get(it.id) || {}; return `<li data-k="${it.state}"><span class="fo-iam-k">${it.state === 'unknown' ? '모름' : it.state === 'manual' ? '수기' : '실패'}</span><span class="fo-iam-t">${esc(labOf(it, biz))} · ${esc(who(x))}${it.tracking ? ` · <span class="fo-iam-no">${esc(tno(it.tracking))}</span>` : ''}</span><span class="fo-iam-why">${esc(it.error || (it.state === 'unknown' ? '응답 없음 · 다시 안 보냄' : '채널이 거절'))}</span></li>`; }).join('')}</ul>`;
        const el = document.createElement('div'); el.className = 'fo-iam'; el.id = 'fo-ia-modal';
        el.innerHTML = `<div class="fo-iam-box" role="dialog" aria-modal="true" aria-labelledby="fo-iam-h" data-ok="${ok}"><h3 id="fo-iam-h">${ok ? '등록 완료' : '등록 결과 · 확인할 줄 있음'}</h3>${body}
            <div class="fo-acts">${ok ? '' : '<button type="button" class="fo-btn" data-iam="dl">수기 파일 내려받기</button>'}<button type="button" class="fo-btn primary" data-iam="close">닫기</button></div></div>`;
        modalBack = document.activeElement;
        ($('fo-panel') || document.body).appendChild(el); if ($('fo-panel')) $('fo-panel').classList.add('iam-open');
        el.addEventListener('click', e => { if (e.target === el) closeModal(true); const b = e.target.closest('button[data-iam]'); if (!b) return; if (b.dataset.iam === 'dl') download(); else closeModal(true); });
        el.querySelector('[data-iam="close"]').focus({ preventScroll: true });
    }
    function closeModal(focus) { const el = $('fo-ia-modal'); if (!el) return; el.remove(); if ($('fo-panel')) $('fo-panel').classList.remove('iam-open'); const back = modalBack; modalBack = null; if (focus && back && back.isConnected) back.focus({ preventScroll: true }); }
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && $('fo-ia-modal')) { e.stopImmediatePropagation(); e.preventDefault(); closeModal(true); } }, true);   // 팝업만 닫는다(최종발주 화면의 Esc 닫기보다 먼저)

    // 최종발주 창은 처음 열 때 만들어진다 → 생기면 붙이고, 열릴 때마다(아직 확인 못 했으면) 서버를 확인
    function watch(panel) {
        mount(panel);
        if (!panel.hidden) probe();
        new MutationObserver(() => { if (!panel.hidden) probe(); }).observe(panel, { attributes: true, attributeFilter: ['hidden'] });
    }
    const p0 = document.getElementById('fo-panel');
    if (p0) watch(p0);
    else { const mo = new MutationObserver(() => { const p = document.getElementById('fo-panel'); if (p) { mo.disconnect(); watch(p); } }); mo.observe(document.body, { childList: true }); }
    window.AkmInvoiceAuto = { state: ia };
})();
