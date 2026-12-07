// ==========================================
// 제주아꼼이네 농업회사법인 (주) - 회사 프로그램
// ==========================================

// ---- PWA 설치 ----
let deferredInstallPrompt = null;
const isStandalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone;
const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent);

// beforeinstallprompt 이벤트 저장 (Android Chrome)
window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    showInstallButton();
    showInstallBannerIfNeeded();
});

// 설치 완료 시 버튼 숨김
window.addEventListener('appinstalled', () => {
    deferredInstallPrompt = null;
    hideInstallButton();
    const banner = document.getElementById('pwa-install-banner');
    if (banner) banner.style.display = 'none';
});

function showInstallButton() {
    const btn = document.getElementById('btn-install-app');
    if (btn && !isStandalone) btn.style.display = '';
}
function hideInstallButton() {
    const btn = document.getElementById('btn-install-app');
    if (btn) btn.style.display = 'none';
}

window.handleInstallClick = function() {
    if (deferredInstallPrompt) {
        // Android Chrome: 설치 팝업
        deferredInstallPrompt.prompt();
        deferredInstallPrompt.userChoice.then(result => {
            if (result.outcome === 'accepted') hideInstallButton();
            deferredInstallPrompt = null;
        });
    } else if (isIOS) {
        // iOS Safari: 안내 모달
        document.getElementById('ios-install-modal').style.display = '';
    } else {
        // 기타 (PC 등): 안내 모달
        document.getElementById('pc-install-modal').style.display = '';
    }
};

function showInstallBannerIfNeeded() {
    if (isStandalone) return;
    const dismissed = localStorage.getItem('pwa_banner_dismissed');
    if (dismissed && Date.now() - parseInt(dismissed) < 7 * 24 * 60 * 60 * 1000) return;
    const banner = document.getElementById('pwa-install-banner');
    if (banner) banner.style.display = '';
}
window.dismissInstallBanner = function() {
    const banner = document.getElementById('pwa-install-banner');
    if (banner) banner.style.display = 'none';
    localStorage.setItem('pwa_banner_dismissed', Date.now().toString());
};

// iOS/기타 브라우저: beforeinstallprompt 미지원 → 직접 버튼/배너 표시
if (!isStandalone) {
    document.addEventListener('DOMContentLoaded', () => {
        if (isIOS) {
            showInstallButton();
            showInstallBannerIfNeeded();
        }
    });
}

// ---- API Helper (JWT 자동 첨부) ----
// 대표 7/27: 자동 로그아웃 '이용' 판정 — 실제 사용자 행동(클릭·입력·터치·스크롤) 후 30초 이내의 요청에만
//   X-User-Active 헤더를 붙인다. 알림 30초 폴링 같은 자동 요청은 헤더가 없어 세션을 연장하지 못한다.
let _lastUserAct = Date.now();
['click', 'keydown', 'touchstart', 'scroll'].forEach(ev =>
    window.addEventListener(ev, () => { _lastUserAct = Date.now(); }, { passive: true, capture: true }));
// #631(대표 10/11 「정산 달력 입금 체크가 버퍼링」): 같은 GET 이 **아직 끝나지 않았을 때** 또 부르면(달력·목록·주간이 같은 달 자료를 동시에 청함) 한 번만 보내고 같은 답을 나눠 쓴다.
//   #637 로 범위 축소: 끝난 요청(성공·실패 모두)은 바로 지운다 — 사람이 [다시 확인]을 눌러 다시 부르면 반드시 서버에 간다(종전 「끝난 뒤 1.2초 안 재사용」이 옛 답을 돌려줘 실패 안내가 안 떴음).
//   쓰기(GET 아님)가 나가면 걸려 있던 것도 비운다 → 저장 직후 다시 읽을 때 저장 전에 떠난 요청의 답을 나눠 쓰지 않는다.
const _apiInflight = new Map();   // url → 아직 안 끝난 요청
// #738(대표 10/18 「답이 6분 안 보이다 새로고침하니 되어 있었음」): 배포로 서버가 갈아타는 순간 GET 하나가 응답도 실패도 없이 걸리면
//   폴링이 그 약속을 계속 물고 멈췄다 → 4번째 인자 { timeoutMs } 를 주면 그 시간 뒤 끊고 AKM_NET_ERR 로 실패(걸려 있던 약속도 위 합침에서 빠짐).
//   옵션을 안 주는 호출은 종전과 같다(송장변환 등 오래 걸리는 GET 무변경).
async function api(url, method = 'GET', body = null, opt = null) {
    if (method === 'GET' && !body) {
        const hit = _apiInflight.get(url);
        if (hit) return hit;
        const p = _apiRaw(url, method, body, opt); _apiInflight.set(url, p);
        const done = () => { if (_apiInflight.get(url) === p) _apiInflight.delete(url); };
        p.then(done, done);
        return p;
    }
    _apiInflight.clear();
    return _apiRaw(url, method, body, opt);
}
async function _apiRaw(url, method = 'GET', body = null, opt = null) {
    const ms = opt && opt.timeoutMs > 0 ? opt.timeoutMs : 0;
    if (!ms) return _apiFetch(url, method, body, null);
    const ac = new AbortController(), timer = setTimeout(() => ac.abort(), ms);
    try { return await _apiFetch(url, method, body, ac.signal); }
    catch (e) { if (ac.signal.aborted) throw new Error(AKM_NET_ERR); throw e; }   // 시간 초과 = 통신 끊김과 같은 글
    finally { clearTimeout(timer); }
}
async function _apiFetch(url, method, body, signal) {
    const options = { method, headers: {} };
    if (signal) options.signal = signal;
    const token = localStorage.getItem('jwt_token');
    if (token) options.headers['Authorization'] = `Bearer ${token}`;
    if (Date.now() - _lastUserAct < 30000) options.headers['X-User-Active'] = '1';
    if (body) {
        options.headers['Content-Type'] = 'application/json';
        options.body = JSON.stringify(body);
    }
    let res;
    try { res = await fetch(url, options); }
    catch (_) { throw new Error(AKM_NET_ERR); }   // #578 브라우저의 영어 오류 글(Failed to fetch) 대신
    if (res.status === 401) {
        akmSessionExpired();
        throw new Error('로그인이 만료됐어요. 다시 로그인해 주세요.');
    }
    if (!res.ok) {
        const err = await res.json().catch(() => ({ error: '서버 오류' }));
        const e = new Error(akmErrText(err.error, res.status)); e.status = res.status; e.body = err;   // #829 부르는 쪽이 409 { dup } 같은 칸을 읽을 수 있게(글은 종전 그대로)
        throw e;
    }
    return res.json();
}

// #578 오류 글을 사람 말로 — 통신 끊김 · 서버가 영어로만 준 5xx
const AKM_NET_ERR = '통신이 끊겼습니다. 인터넷 연결을 확인한 뒤 다시 해 주세요.';
function akmErrText(msg, status) {
    msg = msg == null ? '' : String(msg);
    if (/Failed to fetch|NetworkError|Load failed|network error/i.test(msg)) return AKM_NET_ERR;
    if (status >= 500 && !/[가-힣]/.test(msg)) return '서버에 잠시 문제가 생겼습니다. 잠시 뒤 다시 해 주세요.';
    return msg || '서버 오류';
}
// #578 로그인 만료 — 떠 있던 창을 걷고 로그인 화면에 이유를 적는다(송장변환 iframe 도 이 함수를 부른다)
function akmSessionExpired() {
    const had = !!localStorage.getItem('jwt_token') || !!currentUser;
    localStorage.removeItem('jwt_token');
    localStorage.removeItem('jwt_user');
    document.querySelectorAll('.modal-overlay').forEach(ov => { if (ov.hasAttribute('data-akm-static')) ov.style.display = 'none'; else ov.remove(); });
    document.body.classList.remove('fo-open', 'desk-full-open');
    document.body.classList.add('akm-expired');
    showLoginPage();
    if (had) { const el = document.getElementById('login-error'); if (el) { el.textContent = '로그인이 만료됐어요 · 다시 로그인해 주세요'; el.style.display = 'block'; } }
}
window.akmSessionExpired = akmSessionExpired;

// 캐시
let settlementsCache = [];
let pricingCache = [];
let currentUser = null;

// =============================================
// 인증 (로그인 / 로그아웃)
// =============================================

function showLoginPage() {
    document.getElementById('login-page').style.display = 'flex';
    document.querySelector('.app').style.display = 'none';
    currentUser = null;
    stopNotiPolling();
    smsAppCacheClear();   // #1062-e 로그인 화면 = 문자 앱 기기 캐시 지움(로그아웃·만료·계정 바꿈 · 본 앱은 그 키를 안 씀)
    // #578 PC 에서는 아이디 칸에 커서(폰은 자판이 화면을 가리므로 그대로)
    try { if (window.matchMedia('(pointer: fine)').matches) { const u = document.getElementById('login-username'); if (u && !u.value) u.focus(); } } catch (_) { }
}

function showAppPage() {
    document.getElementById('login-page').style.display = 'none';
    document.querySelector('.app').style.display = 'flex';
}

document.getElementById('login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const username = document.getElementById('login-username').value.trim();
    const password = document.getElementById('login-password').value;
    const errorEl = document.getElementById('login-error');

    if (!username || !password) {
        errorEl.textContent = '아이디와 비밀번호를 입력해주세요.';
        errorEl.style.display = 'block';
        return;
    }

    try {
        const res = await fetch('/api/auth/login', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username, password })
        });
        const data = await res.json().catch(() => ({}));

        if (!res.ok) {
            errorEl.textContent = akmErrText(data.error, res.status) || '로그인 실패';
            errorEl.style.display = 'block';
            return;
        }

        localStorage.setItem('jwt_token', data.token);
        localStorage.setItem('jwt_user', JSON.stringify(data.user));
        try { localStorage.removeItem('akm_last_page'); } catch (_) {}   // 지시 #407: 수동 로그인은 종전대로 메인에서 시작(복원은 새로고침 자동 로그인만)
        currentUser = data.user;
        errorEl.style.display = 'none';
        document.getElementById('login-username').value = '';
        document.getElementById('login-password').value = '';
        // #440(대표 9/14 "재로그인 후 중간발주에 옛 것이 뜬다"): 수동 로그인은 종전엔 화면만 다시 그려 이전 세션의 메모리 상태(중간발주 집계·불러온 주문·단가표 품목명 캐시)가 남았다.
        //   → 토큰 저장 후 **페이지를 새로 불러와** 상태를 전면 초기화한다(새로고침 자동 로그인 경로 checkAuth → onLoginSuccess로 이어짐 · #407 규칙대로 메인에서 시작).
        location.reload();
        return;
    } catch (err) {
        errorEl.textContent = AKM_NET_ERR;
        errorEl.style.display = 'block';
    }
});

function onLoginSuccess() {
    showAppPage();
    updateUserUI();
    if (akmIsSmsApp()) { setTimeout(startNotiPolling, 5000); } else {   // #1062-e 문자 앱 = 일정·정산 첫 읽기 안 함 · 알림 종은 5초 뒤(문자 목록 먼저)
    init();
    startNotiPolling();
    tsStart();   // #1235 오늘 챙길 일 띠·메뉴 배지
    }
    if (akmIsSmsApp()) smsAppStart();   // #1062 「아꼼이 문자」 앱 = 문자 창만
    notiApplyHash();   // #576 푸시 알림으로 열린 경우 그 알림의 창으로
}

function updateUserUI() {
    if (!currentUser) return;
    document.getElementById('welcome-message').textContent =
        `${currentUser.position} ${currentUser.name}님 안녕하세요`;
    document.getElementById('annual-leave-count').textContent = formatLeave(currentUser.annualLeave);
    document.getElementById('sidebar-user-name').textContent = `${currentUser.position} ${currentUser.name}`;
    document.getElementById('sidebar-user-dot').style.backgroundColor = currentUser.color;

    const userCard = document.getElementById('user-management-card');
    if (userCard) userCard.style.display = currentUser.role === 'admin' ? '' : 'none';
    const naverCard = document.getElementById('naver-connect-card'); // 대표 7/24: 네이버 연동(관리자만)
    if (naverCard) naverCard.style.display = currentUser.role === 'admin' ? '' : 'none';
    const naverTimerCard = document.getElementById('naver-timer-card'); // 자동수집 타이머(관리자만)
    if (naverTimerCard) naverTimerCard.style.display = currentUser.role === 'admin' ? '' : 'none';
    const coupangCard = document.getElementById('coupang-connect-card'); // 대표 7/26: 쿠팡 연동(관리자만)
    if (coupangCard) coupangCard.style.display = currentUser.role === 'admin' ? '' : 'none';
    const cafe24Card = document.getElementById('cafe24-connect-card'); // 대표 7/26: 카페24 연동(관리자만)
    if (cafe24Card) cafe24Card.style.display = currentUser.role === 'admin' ? '' : 'none';
    const inqHistCard = document.getElementById('inquiry-history-card'); // 대표 7/26: 문의 관리 수정 이력(관리자만)
    if (inqHistCard) inqHistCard.style.display = (currentUser?.role === 'admin' && currentUser?.position === '대표') ? '' : 'none';

    // 관리자 전용 메뉴 숨김 (정산관리, 품목별 금액, 데이터관리, AGENT OFFICE)
    const adminOnlyPages = ['settlement', 'pricing', 'data']; // 대표 7/26 A: agent-office 직원 개방 (관리 기능은 화면 안에서 대표 전용)
    adminOnlyPages.forEach(page => {
        const navEl = document.querySelector(`.nav-item[data-page="${page}"]`);
        if (navEl) navEl.style.display = currentUser.role === 'admin' ? '' : 'none';
    });
    // #561(대표 10/6): 데이터관리는 대표만(관리자 계정이라도 대표가 아니면 메뉴를 숨긴다)
    const dataNavEl = document.querySelector('.nav-item[data-page="data"]');
    if (dataNavEl && currentUser.position !== '대표') dataNavEl.style.display = 'none';

    // 세무사(accountant): 지출결의서만 노출, 나머지 메뉴 모두 숨김
    if (currentUser.role === 'accountant') {
        const allowed = ['expense'];
        document.querySelectorAll('.nav-item[data-page]').forEach(nav => {
            nav.style.display = allowed.includes(nav.dataset.page) ? '' : 'none';
        });
    }

    // 관리자 전용 📢 지시사항 버튼
    const announcementBtn = document.getElementById('announcement-btn');
    if (announcementBtn) announcementBtn.style.display = currentUser.role === 'admin' ? '' : 'none';

    // 버전 칩 (0단계 버전 시스템) — AGENT OFFICE 제목 옆, 조회 API가 관리자 전용이라 관리자에게만 표시
    const versionEl = document.getElementById('app-version');
    if (versionEl) {
        versionEl.textContent = '';
        if (currentUser.role === 'admin') {
            api('/api/version').then(d => { versionEl.textContent = d.version; }).catch(() => {});
        }
    }
}

document.getElementById('btn-logout').addEventListener('click', () => {
    localStorage.removeItem('jwt_token');
    localStorage.removeItem('jwt_user');
    try { localStorage.removeItem('akm_last_page'); } catch (_) {}   // 지시 #407: 로그아웃 후 재로그인은 종전대로 메인에서 시작
    currentUser = null;
    // #441(대표 9/14 "나갔다 오면 화면 자체가 초기화돼야"): 로그아웃 즉시 페이지 새로 불러오기 — 로그인 화면 뒤에 이전 세션 표(중간발주 집계 등)가 남지 않게.
    //   토큰은 이미 지웠으므로 재로드 후 checkAuth가 로그인 화면을 띄운다(#440 로그인 재로드와 짝).
    location.reload();
});

function checkAuth() {
    const token = localStorage.getItem('jwt_token');
    const userStr = localStorage.getItem('jwt_user');
    if (token && userStr) {
        currentUser = JSON.parse(userStr);
        const fast = akmIsSmsApp() && !!smsAppBoot.cache;   // #1062-e 문자 앱 + 이 계정 캐시 있음 = 로그인 확인을 기다리지 않고 문자 창부터(확인은 뒤에서)
        if (fast) { try { onLoginSuccess(); } catch (e) { console.error(e); } try { if (window.akmNavInit) window.akmNavInit(); } catch (_) { /* #678 */ } }
        api('/api/auth/me').then(user => {
            if (fast) {   // 확인 끝 = 사용자 정보만 새로(계정이 바뀌었으면 캐시 지우고 새로 고침)
                if (!user || String(user.id) !== String(currentUser && currentUser.id)) { smsAppCacheClear(); location.reload(); return; }
                currentUser = user; localStorage.setItem('jwt_user', JSON.stringify(user)); updateUserUI(); return;
            }
            currentUser = user;
            localStorage.setItem('jwt_user', JSON.stringify(user));
            onLoginSuccess();
            // 지시 #407(대표 8/24 · 확장): 새로고침하면 「지금 보던 메뉴」로 복원 — 전 메뉴 공통.
            //   문의 관리는 내부 탭(알림 이력·휴무일 등)까지 복원. 자동 로그인(새로고침) 경로에서만 —
            //   수동 로그인·로그아웃 후 재로그인은 종전대로 메인에서 시작. 권한 밖 메뉴는 switchPage의 기존 가드가 처리.
            try {
                const savedPage = localStorage.getItem('akm_last_page');
                if (savedPage && !akmIsSmsApp() && document.getElementById('page-' + savedPage)) {   // #1062 문자 앱은 복원 없이 문자 창
                    switchPage(savedPage);
                    if (savedPage === 'inquiry') {
                        const t = localStorage.getItem('akm_inq_tab');
                        if (t && document.getElementById('inquiry-tab-btn-' + t)) switchInquiryTab(t);
                    }
                }
            } catch (_) { /* 복원 실패 = 종전 동작(메인) */ }
            try { if (window.akmNavInit) window.akmNavInit(); } catch (_) { /* #678 뒤로가기 기록 — 못 써도 화면은 그대로 */ }
        }).catch(() => {
            if (fast) smsAppCacheClear();
            showLoginPage();
        });
    } else {
        showLoginPage();
    }
}

// =============================================
// Navigation
// =============================================
const navItems = document.querySelectorAll('.nav-item');
const pages = document.querySelectorAll('.page');

navItems.forEach(item => {
    item.addEventListener('click', (e) => {
        if (!item.dataset.page) return;   // #471 바깥 페이지 링크(이벤트 관리 등)는 브라우저가 그대로 연다
        e.preventDefault();
        const page = item.dataset.page;
        switchPage(page);
        closeMobileSidebar();
    });
});

// 모바일 사이드바 토글
window.toggleMobileSidebar = function() {
    document.querySelector('.sidebar').classList.toggle('mobile-open');
    document.querySelector('.mobile-overlay').classList.toggle('show');
};
window.closeMobileSidebar = function() {
    document.querySelector('.sidebar').classList.remove('mobile-open');
    document.querySelector('.mobile-overlay').classList.remove('show');
};

function switchPage(pageName) {
    // 관리자 전용 페이지 접근 차단
    const adminOnlyPages = ['settlement', 'pricing', 'data']; // 대표 7/26 A: agent-office 직원 개방 (관리 기능은 화면 안에서 대표 전용)
    if (adminOnlyPages.includes(pageName) && currentUser?.role !== 'admin') {
        pageName = 'schedule';
    }
    if (pageName === 'data' && currentUser?.position !== '대표') pageName = 'schedule';   // #561: 데이터관리는 대표만
    if (pageName === 'cs-room') pageName = 'schedule';   // #563(대표 10/6): CS처리방 메뉴 제거 — 저장된 마지막 화면 등으로 들어와도 일정표로(서버 라우트·자료·숨긴 마크업은 그대로)
    // 세무사: 지출결의서 외엔 모두 expense로
    if (currentUser?.role === 'accountant' && pageName !== 'expense') {
        pageName = 'expense';
    }

    navItems.forEach(n => n.classList.remove('active'));
    pages.forEach(p => p.classList.remove('active'));

    document.querySelector(`[data-page="${pageName}"]`).classList.add('active');
    document.getElementById(`page-${pageName}`).classList.add('active');

    // 지시 #407(대표 확장 지시): 새로고침 시 「지금 보던 메뉴」로 복원 — 전 메뉴 공통(문의 관리는 내부 탭까지)
    if (!akmIsSmsApp()) try { localStorage.setItem('akm_last_page', pageName); } catch (_) {}   // #1062 문자 앱은 본 앱의 「보던 메뉴」를 안 덮음(같은 로그인 저장소)

    if (pageName === 'schedule') renderScheduleCalendar().catch(console.error);
    if (pageName === 'rankings') renderRankingsPage().catch(console.error);
    if (pageName === 'document') {
        loadApprovers().catch(console.error);
        renderDocList().catch(console.error);
        renderMyApprovedList().catch(console.error);
        document.getElementById('approval-pending-card').style.display = currentUser?.role === 'admin' ? '' : 'none';
        document.getElementById('doc-main-tabs').style.display = currentUser?.role === 'admin' ? '' : 'none';
        if (currentUser?.role === 'admin') renderApprovalList().catch(console.error);
        if (currentUser) document.getElementById('doc-applicant').value = `${currentUser.position} ${currentUser.name}`;
        updateDocEndDateVisibility();
        // 항상 신청목록 탭으로 초기화
        document.querySelectorAll('.doc-main-tab').forEach(t => t.classList.toggle('active', t.dataset.docMain === 'list'));
        document.getElementById('doc-section-list').style.display = '';
        document.getElementById('doc-section-history').style.display = 'none';
    }
    if (pageName === 'expense') {
        initExpensePage();
    }
    if (pageName === 'settlement') {
        /* #394 이중 안전: 어떤 경로로든 탭 본문 active가 전부 꺼진 채 진입하면 기본 탭 복구(빈 화면 방지) */
        if (!document.querySelector('.settlement-tab-content.active')) {
            document.querySelectorAll('.settlement-tab[data-tab]').forEach(t => t.classList.toggle('active', t.dataset.tab === 'settlement-main'));
            document.getElementById('settlement-main')?.classList.add('active');
        }
        renderSettlementCalendar().catch(console.error);
        renderSettlementList().catch(console.error);
        renderWeeklySettlement().catch(console.error);
        renderPrepaymentCard().catch(console.error);
    }
    if (pageName === 'worklog') renderWorklogPage().catch(console.error);
    if (pageName === 'pricing') renderPricingList().catch(console.error);
    if (pageName === 'organizer') window.ooInitOrganizer?.();   // 지시 #395: 주문 정리기 — 첫 진입 시 공용 설정 로드
    if (pageName === 'planner') renderPlannerPage().catch(console.error);
    if (pageName === 'inventory') renderBoxInventory().catch(console.error);
    if (pageName === 'inquiry') {
        renderInquiryPage().catch(console.error);
        if (inquiryActiveTab === 'products') renderBotProducts().catch(console.error);
        inqMatHeadLoad();   // #1110: 답변 재료 머리 — 자동 등록 스위치 상태 · 기간 있는 글 수(#1110-4 = 숫자 API 한 번)
        if (inquiryActiveTab === 'overview') rvEnter();   // #1110-4 응대 현황(기본 탭)
    }
    if (pageName === 'data' && currentUser?.role === 'admin') {
        renderUserList().catch(console.error);
        renderNaverTimers().catch(console.error);
        renderMallGameConfig().catch(console.error);   // 지시 #85 STEP3 — 게임 운영 설정
    }
    if (pageName === 'myinfo') { renderMyInfoPage(); if (window.AkmPayslip) window.AkmPayslip.render(); }   // #674 급여명세서 탭(payslip.js)
    if (pageName === 'event' && window.AkmEvent) window.AkmEvent.enter();   // #708-B 이벤트 관리(event-admin.js)
    // #469: 에이전트 오피스 = 클코 창구 화면(ao-desk.js). 파일이 없으면 종전 화면으로
    if (pageName === 'agent-office') Promise.resolve(window.aoDeskEnter ? window.aoDeskEnter() : renderAgentOffice()).catch(console.error);
}

// =============================================
// 일정 캘린더 (메인화면)
// =============================================
let scheduleYear = new Date().getFullYear();
let scheduleMonth = new Date().getMonth();
let scheduleView = 'month';                 // 'week' | 'month' | 'year'
let scheduleWeekAnchor = new Date();        // 주간 뷰 기준 날짜

// < > 이동 — 현재 뷰에 따라 주/월/년 단위
function schedNav(dir) {
    if (scheduleView === 'week') {
        scheduleWeekAnchor = new Date(scheduleWeekAnchor.getTime() + dir * 7 * 86400000);
    } else if (scheduleView === 'year') {
        scheduleYear += dir;
    } else {
        scheduleMonth += dir;
        if (scheduleMonth < 0) { scheduleMonth = 11; scheduleYear--; }
        if (scheduleMonth > 11) { scheduleMonth = 0; scheduleYear++; }
    }
    renderScheduleCalendar().catch(console.error);
}
document.getElementById('schedule-prev-month').addEventListener('click', () => schedNav(-1));
document.getElementById('schedule-next-month').addEventListener('click', () => schedNav(1));

// 주간|월간|연간 토글
document.querySelectorAll('#schedule-view-toggle button').forEach(btn => {
    btn.addEventListener('click', () => {
        if (scheduleView === btn.dataset.view) return;
        scheduleView = btn.dataset.view;
        if (scheduleView === 'week') scheduleWeekAnchor = new Date();
        document.querySelectorAll('#schedule-view-toggle button').forEach(b => b.classList.toggle('on', b.dataset.view === scheduleView));
        renderScheduleCalendar().catch(console.error);
    });
});

// [오늘] — 어떤 뷰에서든 오늘 위치로 복귀
document.getElementById('schedule-today-btn')?.addEventListener('click', () => {
    const t = new Date();
    scheduleYear = t.getFullYear(); scheduleMonth = t.getMonth(); scheduleWeekAnchor = t;
    renderScheduleCalendar().catch(console.error);
});

document.getElementById('schedule-refresh-btn').addEventListener('click', async () => {
    const btn = document.getElementById('schedule-refresh-btn');
    btn.classList.add('spinning');
    try {
        await renderScheduleCalendar();
        const now = new Date();
        const h = String(now.getHours()).padStart(2, '0');
        const m = String(now.getMinutes()).padStart(2, '0');
        document.getElementById('schedule-refresh-time').textContent = `${h}:${m} 업데이트됨`;
    } catch (err) {
        console.error('새로고침 오류:', err);
    }
    btn.classList.remove('spinning');
});

// 일정 유형 필터 (다중 토글) + 순위관리 페이지 진입 버튼
// 직원 색상 범례를 대체. 필터 상태는 window._scheduleTypeFilter (Set).
function renderScheduleTypeFilter() {
    const wrap = document.getElementById('schedule-legend');
    if (!wrap) return;
    if (!window._scheduleTypeFilter) {
        window._scheduleTypeFilter = new Set(['event','product','duty','normal','vacation','attendance']);
    }
    const f = window._scheduleTypeFilter;
    const isAll = ['event','product','duty','normal','vacation','attendance'].every(t => f.has(t));
    const types = [
        { key: 'all',     label: '전체', cls: 'sch-flt-all' },
        { key: 'event',   label: '🎉 행사', cls: 'sch-flt-event' },
        { key: 'product', label: '📦 상품', cls: 'sch-flt-product' },
        { key: 'duty',    label: '🌙 당직', cls: 'sch-flt-duty' },
        { key: 'normal',  label: '일반', cls: 'sch-flt-normal' }
    ];
    wrap.innerHTML = types.map(t => {
        let active;
        if (t.key === 'all') active = isAll;
        else active = f.has(t.key);
        return `<button class="sch-flt-btn ${t.cls}${active ? ' active' : ''}" data-type="${t.key}">${t.label}</button>`;
    }).join('') +
    `<button class="sch-flt-btn sch-flt-rank" data-type="__rank__" title="순위관리 화면으로 이동">📊 순위</button>`;

    wrap.querySelectorAll('.sch-flt-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            const k = btn.dataset.type;
            if (k === '__rank__') { switchPage('rankings'); return; }
            if (k === 'all') {
                if (isAll) {
                    // 전체 → 행사만
                    window._scheduleTypeFilter = new Set(['event']);
                } else {
                    window._scheduleTypeFilter = new Set(['event','product','duty','normal','vacation','attendance']);
                }
            } else {
                // 토글
                if (f.has(k)) f.delete(k); else f.add(k);
                if (f.size === 0) f.add(k); // 빈 상태 방지
                // 휴가/근태는 normal과 함께 묶어서 처리
                if (k === 'normal') {
                    if (f.has('normal')) { f.add('vacation'); f.add('attendance'); }
                    else { f.delete('vacation'); f.delete('attendance'); }
                }
            }
            renderScheduleCalendar().catch(console.error);
        });
    });
}

// 뷰 디스패처 — 기존 호출부(저장·새로고침·필터 등)는 전부 이 함수를 부르므로 현재 뷰가 다시 그려짐
async function renderScheduleCalendar() {
    const mv = document.getElementById('schedule-month-view');
    const wv = document.getElementById('schedule-week-view');
    const yv = document.getElementById('schedule-year-view');
    if (mv) mv.style.display = scheduleView === 'month' ? '' : 'none';
    if (wv) wv.style.display = scheduleView === 'week' ? '' : 'none';
    if (yv) yv.style.display = scheduleView === 'year' ? '' : 'none';
    renderScheduleBrief().catch(() => {});
    if (scheduleView === 'week' && wv) return renderScheduleWeek();
    if (scheduleView === 'year' && yv) return renderScheduleYear();
    return renderScheduleMonth();
}

async function renderScheduleMonth() {
    const monthNames = ['1월','2월','3월','4월','5월','6월','7월','8월','9월','10월','11월','12월'];
    document.getElementById('schedule-calendar-title').textContent = `${scheduleYear}년 ${monthNames[scheduleMonth]}`;

    const monthStr = `${scheduleYear}-${String(scheduleMonth + 1).padStart(2, '0')}`;
    const schedules = await api(`/api/schedules?month=${monthStr}`);

    // 당직일수 계산 (본인의 당직 중 오늘 이전 날짜만 카운트)
    if (currentUser) {
        const todayStr = new Date().toISOString().slice(0, 10);
        const dutyCount = schedules.filter(s =>
            s.type === 'duty' && s.userId === currentUser.id && s.date < todayStr
        ).length;
        document.getElementById('duty-count').textContent = dutyCount;
    }

    // 유형 필터 + 순위 버튼 (직원별 범례를 대체)
    renderScheduleTypeFilter();

    // 필터 상태에 따라 일정 필터링 (vacation/attendance는 항상 표시)
    const activeTypes = window._scheduleTypeFilter || new Set(['event','product','duty','normal','vacation','attendance']);
    const filteredSchedules = schedules.filter(s => activeTypes.has(s.type));
    // 3단계 일정 카테고리 아이콘·색상 (일반은 기존 담당자 색 유지)
    window.SCHED_CAT_ICON = window.SCHED_CAT_ICON || { '휴가': '🏖️ ', '톡톡발송': '💬 ', '문자발송': '📩 ', '할인·이벤트': '🏷️ ' };
    window.SCHED_CAT_COLOR = window.SCHED_CAT_COLOR || { '휴가': '#1098AD', '톡톡발송': '#2F9E44', '문자발송': '#E8590C', '할인·이벤트': '#D6336C' };
    const SCHED_CAT_ICON = window.SCHED_CAT_ICON, SCHED_CAT_COLOR = window.SCHED_CAT_COLOR;

    // 일별 일정 — 기간형 일정(endDate, 3단계 할인·이벤트)은 기간 내 매일 표시
    const dailySchedules = {};
    filteredSchedules.forEach(s => {
        const dates = [];
        if (s.endDate && s.endDate > s.date) {
            let d = new Date(s.date + 'T00:00:00Z');
            const end = new Date(s.endDate + 'T00:00:00Z');
            let guard = 0;
            while (d <= end && guard++ < 62) {
                dates.push(d.toISOString().slice(0, 10));
                d = new Date(d.getTime() + 86400000);
            }
        } else dates.push(s.date);
        dates.forEach(ds => {
            if (!dailySchedules[ds]) dailySchedules[ds] = [];
            dailySchedules[ds].push(s);
        });
    });

    // 정렬 우선순위: 행사 > 상품 > 당직 > 휴가 > 근태 > 일반
    const typeOrder = { event: 0, product: 1, duty: 2, vacation: 3, attendance: 4, normal: 5 };
    Object.keys(dailySchedules).forEach(d => {
        dailySchedules[d].sort((a, b) => {
            const oa = typeOrder[a.type] ?? 99;
            const ob = typeOrder[b.type] ?? 99;
            if (oa !== ob) return oa - ob;
            return (a.id || 0) - (b.id || 0); // 같은 유형은 기존 순서 유지
        });
    });

    const firstDay = new Date(scheduleYear, scheduleMonth, 1).getDay();
    const daysInMonth = new Date(scheduleYear, scheduleMonth + 1, 0).getDate();
    const today = new Date();

    let html = '';
    let day = 1;
    let started = false;

    for (let week = 0; week < 6; week++) {
        if (day > daysInMonth) break;
        html += '<tr>';
        for (let dow = 0; dow < 7; dow++) {
            if (!started && dow < firstDay) {
                html += '<td></td>';
            } else if (day > daysInMonth) {
                html += '<td></td>';
            } else {
                started = true;
                const dateStr = `${scheduleYear}-${String(scheduleMonth + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
                const isToday = (scheduleYear === today.getFullYear() && scheduleMonth === today.getMonth() && day === today.getDate());

                let classes = ['clickable-day'];
                if (dow === 0) classes.push('sun');
                if (dow === 6) classes.push('sat');
                if (isToday) classes.push('today');

                const daySchedules = dailySchedules[dateStr] || [];
                // 당직과 일반 일정 분리
                const dutySchedules = daySchedules.filter(s => s.type === 'duty');
                const normalSchedules = daySchedules.filter(s => s.type !== 'duty');

                let dutyHtml = '';
                if (dutySchedules.length > 0) {
                    dutyHtml = dutySchedules.map(s => {
                        const shortName = s.userName.length > 2 ? s.userName.slice(-2) : s.userName;
                        return `<span class="duty-badge" title="${s.userName} 당직"><span class="duty-label"><span class="duty-full">당직</span><span class="duty-short"></span>🌙</span><span class="duty-name">${shortName}</span></span>`;
                    }).join('');
                }

                let scheduleHtml = '';
                if (normalSchedules.length > 0) {
                    const MAX_VISIBLE = 4;   // 넘치면 +N건 (셀 클릭 시 기존 모달에서 전체 확인)
                    const visibleSchedules = normalSchedules.slice(0, MAX_VISIBLE);
                    scheduleHtml = '<div class="day-schedules">';
                    visibleSchedules.forEach(s => {
                        const typeIcon =
                            s.type === 'event' ? '🎉 ' :
                            s.type === 'product' ? '📦 ' :
                            s.type === 'vacation' ? '🏖️ ' :
                            s.type === 'attendance' ? '📌 ' : '';
                        // 3단계: 카테고리 아이콘·색상 구분 (일반은 기존 표시 유지)
                        const catIco = SCHED_CAT_ICON[s.category] || '';
                        const bcol = SCHED_CAT_COLOR[s.category] || s.userColor;
                        const typeClass = ` type-${s.type}`;
                        if (s.type === 'normal') {
                            const checked = s.isCompleted ? 'checked' : '';
                            const completedClass = s.isCompleted ? ' schedule-completed' : '';
                            scheduleHtml += `<div class="day-schedule-item${typeClass}${completedClass}" style="border-left:3px solid ${bcol};" title="${s.userName}: ${s.title}"><label class="schedule-check" onclick="event.stopPropagation();"><input type="checkbox" ${checked} onchange="toggleScheduleComplete(${s.id}, this)"><span class="schedule-checkmark"></span></label><span class="schedule-text">${catIco}${s.title}</span></div>`;
                        } else {
                            scheduleHtml += `<div class="day-schedule-item${typeClass}" style="border-left:3px solid ${bcol};" title="${s.userName}: ${s.title}">${catIco || typeIcon}${s.title}</div>`;
                        }
                    });
                    if (normalSchedules.length > MAX_VISIBLE) {
                        scheduleHtml += `<div class="day-more" title="클릭해서 전체 보기">+${normalSchedules.length - MAX_VISIBLE}건 더보기</div>`;
                    }
                    scheduleHtml += '</div>';
                }

                html += `<td class="${classes.join(' ')}" data-date="${dateStr}" onclick="openScheduleModal('${dateStr}')">
                    <div class="day-header"><span class="day-number">${isToday ? '오늘' : day}</span>${dutyHtml}</div>
                    ${scheduleHtml}
                </td>`;
                day++;
            }
        }
        html += '</tr>';
    }

    document.getElementById('schedule-calendar-body').innerHTML = html;
}

// ---------- 공통 헬퍼 (주간·연간·브리핑) ----------
const SCHED_TYPE_ORDER = { event: 0, product: 1, duty: 2, vacation: 3, attendance: 4, normal: 5 };

function schedFmtDate(d) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// 기간형 일정(endDate) → 날짜 배열 (월간 렌더러와 동일 로직·62일 가드)
function schedExpandDates(s) {
    const dates = [];
    if (s.endDate && s.endDate > s.date) {
        let d = new Date(s.date + 'T00:00:00Z');
        const end = new Date(s.endDate + 'T00:00:00Z');
        let guard = 0;
        while (d <= end && guard++ < 62) {
            dates.push(d.toISOString().slice(0, 10));
            d = new Date(d.getTime() + 86400000);
        }
    } else dates.push(s.date);
    return dates;
}

// 여러 달 일정을 중복 없이 합쳐서 조회
async function schedFetchMonths(monthStrs) {
    const lists = await Promise.all(monthStrs.map(m => api(`/api/schedules?month=${m}`).catch(() => [])));
    const seen = new Set();
    const all = [];
    lists.flat().forEach(s => { if (!seen.has(s.id)) { seen.add(s.id); all.push(s); } });
    return all;
}

// ---------- 오늘 브리핑 스트립 ----------
let _schedBriefAt = 0;
async function renderScheduleBrief() {
    const box = document.getElementById('schedule-brief');
    if (!box) return;
    if (Date.now() - _schedBriefAt < 60000 && box.innerHTML) { box.style.display = 'flex'; return; }
    const t = new Date();
    const todayStr = schedFmtDate(t);
    const ws = new Date(t); ws.setDate(t.getDate() - t.getDay());       // 이번 주 일요일
    const we = new Date(ws); we.setDate(ws.getDate() + 6);              // 이번 주 토요일
    const wsStr = schedFmtDate(ws), weStr = schedFmtDate(we);
    const months = [...new Set([todayStr.slice(0, 7), wsStr.slice(0, 7), weStr.slice(0, 7)])];
    const all = await schedFetchMonths(months);
    const inRange = (s, from, to) => {
        const ed = (s.endDate && s.endDate > s.date) ? s.endDate : s.date;
        return s.date <= to && ed >= from;
    };
    const todayList = all.filter(s => inRange(s, todayStr, todayStr));
    const todayCnt = todayList.filter(s => s.type !== 'duty').length;
    const dutyNames = todayList.filter(s => s.type === 'duty').map(s => s.userName).filter(Boolean);
    const weekEvents = all.filter(s => s.type === 'event' && inRange(s, wsStr, weStr)).length;
    box.innerHTML =
        `<span class="sch-b-chip">📌 오늘 일정 <b>${todayCnt}건</b></span>` +
        `<span class="sch-b-chip">🎉 이번 주 행사 <b>${weekEvents}건</b></span>` +
        (dutyNames.length ? `<span class="sch-b-chip">🌙 오늘 당직 <b>${dutyNames.join('·')}</b></span>` : '');
    box.style.display = 'flex';
    _schedBriefAt = Date.now();
    window._tsTodayCnt = todayCnt; tsRender();   // #1235 띠 「오늘 일정」 = 이 칩과 같은 셈
}

// ---------- #1235 오늘 챙길 일 띠(일정 맨 위) · 메뉴 숫자 배지 ----------
//   숫자 = 서버 /api/today-summary(그 메뉴 화면 API 를 같은 계정으로 다시 불러 화면과 같은 판정 · today-rules.js) · 오늘 일정만 위 칩 셈
//   2분마다 + 화면 돌아올 때 · 실패·끔(설정 today_summary {enabled:false}) = 띠·배지 조용히 숨김 · 세무사 = 안 돎
const TS = { d: null, at: 0, busy: false, timer: null, readSeq: 0, why: null, ml: null, whyOpen: false };   /* #1341 why = 배지 까닭 줄 · ml = 메모함 화면이 방금 센 값 { n, list, at } */
const tsIsOwner = () => !!currentUser && currentUser.role === 'admin' && currentUser.position === '대표';
const tsN = v => (typeof v === 'number' && v > 0) ? v : 0;
async function tsLoad(force) {
    if (!currentUser || TS.busy || (!force && Date.now() - TS.at < 55000)) return;
    TS.busy = true; const seq = TS.readSeq;
    try { const r = await api('/api/today-summary'); TS.d = (r && r.ok && !r.off) ? (r.counts || {}) : null; TS.why = TS.d ? ((r.why && r.why.memo) || null) : null; }
    catch (e) { TS.d = null; TS.why = null; }
    finally { TS.busy = false; TS.at = Date.now(); }
    if (TS.d && TS.ml && Date.now() - TS.ml.at < 70000) { TS.d.memo = TS.ml.n; TS.why = TS.ml.list; }   /* #1341 메모함 화면이 방금 센 값이 서버 60초 한 벌보다 새로움 */
    if (seq !== TS.readSeq && TS.d && TS.d.recon) TS.d.recon = { status: 'read' };   /* #1333 읽음 저장 전에 떠난 조회 = 옛 값 */
    tsRender();
}
function tsStart() {
    if (TS.timer || !currentUser || currentUser.role === 'accountant') return;
    tsLoad(true);
    TS.timer = setInterval(() => { if (!document.hidden) tsLoad(); }, 120000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) tsLoad(); });
}
function tsItems() {
    const c = TS.d; if (!c) return null;
    const srv = tsIsOwner() ? ['inq', 'memo', 'exp', 'appr', 'recon'] : ['inq', 'memo', 'exp'];
    const allFail = srv.every(k => c[k] === null || c[k] === undefined);   /* 서버 항목이 전부 실패 = 0건과 다름 → 「없음 ✓」 대신 일정 칸만(없으면 띠 숨김) */
    if (allFail) return tsN(window._tsTodayCnt) ? [{ k: 'today', label: '오늘 일정', text: tsN(window._tsTodayCnt) + '건' }] : null;
    const md = s => s ? `${Number(String(s).slice(5, 7))}/${Number(String(s).slice(8, 10))}` : '';
    const rc = c.recon && (c.recon.status === 'warn' || c.recon.status === 'unpaid') ? c.recon : null;
    const it = {
        recon: rc ? { label: `정산 대조 · ${rc.basis_start === rc.basis_end ? md(rc.basis_start) : md(rc.basis_start) + '~' + md(rc.basis_end)} 발송분`, text: rc.status === 'warn' ? '차이 큼' : '미입금', urgent: true } : null,
        appr: tsN(c.appr) ? { label: '승인 대기', text: tsN(c.appr) + '건' } : null,
        inq: tsN(c.inq) ? { label: '미답 문의', text: tsN(c.inq) + '건' } : null,
        memo: tsN(c.memo) ? { label: '메모함 빨강 줄', text: tsN(c.memo) + '줄', urgent: true } : null,
        exp: tsN(c.exp) ? { label: '체험 번호 미입력', text: tsN(c.exp) + '건' } : null,
        today: tsN(window._tsTodayCnt) ? { label: '오늘 일정', text: tsN(window._tsTodayCnt) + '건' } : null,
    };
    const order = tsIsOwner() ? ['recon', 'appr', 'inq', 'memo', 'exp', 'today'] : ['memo', 'inq', 'exp', 'today'];
    return order.filter(k => it[k]).map(k => Object.assign({ k }, it[k]));
}
function tsBadge(page, val, urgent, title) {
    const nav = document.querySelector(`.nav-item[data-page="${page}"]`); if (!nav) return;
    let b = nav.querySelector('.nav-badge');
    if (!val) { if (b) { b.remove(); nav.removeAttribute('aria-label'); } return; }
    if (!b) { b = document.createElement('span'); b.className = 'nav-badge'; b.setAttribute('aria-hidden', 'true'); nav.appendChild(b); }
    b.textContent = typeof val === 'number' ? (val > 99 ? '99+' : String(val)) : String(val);
    b.classList.toggle('is-urgent', !!urgent); b.title = title;
    const name = ((nav.querySelector('.nav-text') || {}).textContent || '').trim();
    nav.setAttribute('aria-label', `${name} (${typeof val === 'number' ? val + '건' : '확인 필요'})`);   /* 읽기 프로그램 = 「문의 관리 (5건)」 */
}
function tsRender() {
    const items = tsItems(), box = document.getElementById('today-band');
    if (box) {
        if (!items) { box.hidden = true; box.innerHTML = ''; }
        else {
            const fill = items.findIndex(x => x.urgent);   /* 채움은 가장 급한 1칸만 */
            box.innerHTML = items.length ? items.map((x, i) => `<button type="button" class="tb-item${i === fill ? ' is-fill' : x.urgent ? ' is-urgent' : ''}" data-ts="${x.k}" aria-label="${escapeHtml(x.label + ' ' + x.text + ' — 눌러서 열기')}"><span class="tb-l">${escapeHtml(x.label)}</span><span class="tb-n">${escapeHtml(x.text)}</span></button>`).join('') : '<p class="tb-none">오늘 챙길 일 없음 ✓</p>';
            box.hidden = false;
        }
    }
    const c = TS.d, memo = c ? tsN(c.memo) : 0, appr = c && tsIsOwner() ? tsN(c.appr) : 0;
    tsBadge('agent-office', memo + appr, memo > 0, [memo ? `메모함 빨강 줄 ${memo}줄` : '', appr ? `승인 대기 ${appr}건` : ''].filter(Boolean).join(' · '));
    tsBadge('inquiry', c ? tsN(c.inq) : 0, false, c ? `미답 문의 ${tsN(c.inq)}건` : '');
    tsBadge('settlement', c && c.recon && (c.recon.status === 'warn' || c.recon.status === 'unpaid') ? '!' : 0, true, '네이버 정산 대조 확인 필요');
    ssReconMarkRender();   /* #1333 */
    aoWhyRender();   /* #1341 */
}
// ---------- #1341(대표 12/2 「에이전트 오피스 배지가 무엇 때문에 1인지」) 에이전트 오피스 맨 위 까닭 띠 ----------
//   줄 = 승인 대기 한 줄(대표만 · 맨 위) + 메모함 빨강 줄 하나씩(서버 why.memo · today-rules.js memoWhyList = 배지 숫자와 같은 걸음) · 누르면 메모함 그 줄 / 승인 카드 탭
//   꼴 = 정산 까닭 띠(.ss-why) 그대로 · 읽음 없음(줄을 고쳐야 꺼짐 · 배지 셈 무변경) · 5줄 넘으면 접음 · 서버 실패·끔 = 띠 없음
const AO_WHY_MAX = 5;
function aoWhyItems() {
    const c = TS.d; if (!c) return [];
    const memo = tsN(c.memo), appr = tsIsOwner() ? tsN(c.appr) : 0, out = [];
    const list = Array.isArray(TS.why) ? TS.why : null;
    if (appr) out.push({ k: 'appr', id: '', t: `승인 대기 ${appr}건`, s: '눌러서 승인 카드 보기' });   /* 맨 위 = 빨강 줄이 많아 접혀도 항상 보임 */
    if (memo && list && list.length) {
        list.forEach(w => out.push({ k: 'memo', id: w.id, t: '발주 메모함 · ' + w.text, s: (w.tail ? '번호 끝 ' + w.tail + ' · ' : '') + '눌러서 그 줄로' }));
        if (memo > list.length) out.push({ k: 'memo', id: '', t: `발주 메모함 · 그 밖 빨강 줄 ${memo - list.length}줄`, s: '눌러서 메모함 열기' });
    } else if (memo) out.push({ k: 'memo', id: '', t: `발주 메모함 · 빨강 줄 ${memo}줄`, s: '눌러서 메모함 열기' });   /* 까닭 줄을 못 받은 때(옛 서버) = 숫자만 */
    return out;
}
function aoWhyRender() {
    const root = document.getElementById('ao-desk-root'); if (!root) return;
    let bar = document.getElementById('ao-why-bar');
    const items = aoWhyItems();
    if (!items.length) { if (bar) bar.remove(); TS.whyOpen = false; return; }
    const fold = items.length > AO_WHY_MAX && !TS.whyOpen, show = fold ? items.slice(0, AO_WHY_MAX) : items;
    const html = show.map(x => `<button type="button" class="ss-why ao-why" data-aowhy="${x.k}" data-id="${escapeHtml(String(x.id == null ? '' : x.id))}"><span class="ss-why-t">${escapeHtml(x.t)}</span><span class="ss-why-go">${escapeHtml(x.s)}</span></button>`).join('')
        + (items.length > AO_WHY_MAX ? `<button type="button" class="ao-why-more" data-aowhy="more" aria-expanded="${fold ? 'false' : 'true'}">${fold ? (items.length - AO_WHY_MAX) + '줄 더 보기' : '접기'}</button>` : '');
    if (!bar) { bar = document.createElement('div'); bar.id = 'ao-why-bar'; bar.setAttribute('role', 'group'); bar.setAttribute('aria-label', '메뉴 숫자 배지의 까닭'); root.insertAdjacentElement('beforebegin', bar); }
    if (bar._html !== html) { bar._html = html; bar.innerHTML = html; }   /* 바뀐 때만 다시 그림(2분마다 도는 조회가 누르는 중인 단추를 갈아치우지 않게) */
}
/* 메모함 화면이 목록을 읽을 때마다 부름(ao-ordermemo.js load) = 저장·고침 직후 띠·배지를 바로 맞춤 · 같은 함수(memoWhyList)·같은 자료(/api/order-memo) */
function tsMemoLocal(entries) {
    if (!TS.d || !window.AKMToday || !AKMToday.memoWhyList) return;
    const m = AKMToday.memoWhyList(entries); TS.ml = { n: m.n, list: m.list, at: Date.now() }; TS.d.memo = m.n; TS.why = m.list; tsRender();
}
window.tsMemoLocal = tsMemoLocal;
const tsMemoOpen = id => { const until = fn => { let w = 0; const t = () => { try { if (fn()) return; } catch (_) { return; } if ((w += 100) <= 5000) setTimeout(t, 100); }; t(); }; until(() => { if (!window.AkmOrderMemo) return false; window.AkmOrderMemo.open(id ? { focusId: id, noFocus: true } : undefined); return true; }); };
document.addEventListener('click', e => {
    const b = e.target && e.target.closest ? e.target.closest('#ao-why-bar [data-aowhy]') : null; if (!b) return;
    const k = b.dataset.aowhy;
    if (k === 'more') { TS.whyOpen = !TS.whyOpen; aoWhyRender(); const f = document.querySelector('#ao-why-bar .ao-why-more'); if (f) f.focus({ preventScroll: true }); return; }
    if (k === 'appr') return tsGo('appr');
    tsMemoOpen(b.dataset.id);
});
function tsGo(k) {
    const until = fn => { let w = 0; const t = () => { try { if (fn()) return; } catch (_) { return; } if ((w += 100) <= 5000) setTimeout(t, 100); }; t(); };
    if (k === 'recon') return notiGo('settlement:settlement-status');
    if (k === 'appr') { notiGo('agent-office'); return until(() => { const t = document.querySelector('#desk-tabs .desk-tab[data-tab="all"]'); if (!t || !t.offsetParent) return false; t.click(); return true; }); }   /* 승인 카드가 보이는 「이전 채팅 이력」(모두) 탭 — 옛 「대표 확인함」 탭은 #566 에서 없어짐 */
    if (k === 'inq') return notiGo('inquiry');
    if (k === 'today') { const td = document.querySelector('#schedule-calendar-body td.today'); if (td) td.scrollIntoView({ block: 'center' }); return; }
    if (k === 'memo') return tsMemoOpen(Array.isArray(TS.why) && TS.why[0] ? TS.why[0].id : '');   /* #1341 첫 빨강 줄로(까닭 줄을 못 받았으면 종전처럼 열기만) */
    if (k === 'exp') return until(() => { if (!window.AkmExp) return false; if (!window.AkmExp.isOpen()) window.AkmExp.open(); const p = document.getElementById('xp-nophone'); if (p && !p.hidden && !p.classList.contains('none')) { p.click(); return true; } return false; });
}
document.addEventListener('click', e => { const b = e.target && e.target.closest ? e.target.closest('#today-band .tb-item') : null; if (b) tsGo(b.dataset.ts); });

// ---------- 주간 뷰 ----------
async function renderScheduleWeek() {
    const wrap = document.getElementById('schedule-week-view');
    if (!wrap) return;
    const ws = new Date(scheduleWeekAnchor); ws.setHours(0, 0, 0, 0);
    ws.setDate(ws.getDate() - ws.getDay());                             // 일요일 시작
    const days = Array.from({ length: 7 }, (_, i) => new Date(ws.getTime() + i * 86400000));
    const we = days[6];
    document.getElementById('schedule-calendar-title').textContent =
        `${ws.getFullYear()}년 ${ws.getMonth() + 1}월 ${ws.getDate()}일 ~ ${we.getMonth() + 1}월 ${we.getDate()}일`;
    renderScheduleTypeFilter();

    const months = [...new Set(days.map(d => schedFmtDate(d).slice(0, 7)))];
    const schedules = await schedFetchMonths(months);
    const activeTypes = window._scheduleTypeFilter || new Set(['event', 'product', 'duty', 'normal', 'vacation', 'attendance']);
    const daily = {};
    schedules.filter(s => activeTypes.has(s.type)).forEach(s => {
        schedExpandDates(s).forEach(ds => {
            if (!daily[ds]) daily[ds] = [];
            daily[ds].push(s);
        });
    });

    const CAT_ICO = window.SCHED_CAT_ICON || {};
    const CAT_COL = window.SCHED_CAT_COLOR || {};
    const todayStr = schedFmtDate(new Date());
    const wnames = ['일', '월', '화', '수', '목', '금', '토'];
    wrap.innerHTML = days.map((d, i) => {
        const ds = schedFmtDate(d);
        const items = (daily[ds] || []).slice().sort((a, b) =>
            ((SCHED_TYPE_ORDER[a.type] ?? 99) - (SCHED_TYPE_ORDER[b.type] ?? 99)) || ((a.id || 0) - (b.id || 0)));
        const isToday = ds === todayStr;
        const chips = items.map(s => {
            if (s.type === 'duty') {
                return `<span class="sch-wchip type-duty" title="${s.userName} 당직">🌙 당직 — ${s.userName}</span>`;
            }
            const ico = CAT_ICO[s.category] ||
                (s.type === 'event' ? '🎉 ' : s.type === 'product' ? '📦 ' : s.type === 'vacation' ? '🏖️ ' : s.type === 'attendance' ? '📌 ' : '');
            const bcol = CAT_COL[s.category] || s.userColor || '#C7CBD4';
            if (s.type === 'normal') {
                const checked = s.isCompleted ? 'checked' : '';
                const doneCls = s.isCompleted ? ' schedule-completed' : '';
                return `<span class="sch-wchip type-normal${doneCls}" style="border-left-color:${bcol};" title="${s.userName}: ${s.title}">` +
                    `<label class="schedule-check" onclick="event.stopPropagation();"><input type="checkbox" ${checked} onchange="toggleScheduleComplete(${s.id}, this)"><span class="schedule-checkmark"></span></label>` +
                    `<span class="schedule-text">${ico}${s.title}</span></span>`;
            }
            return `<span class="sch-wchip type-${s.type}" title="${s.userName}: ${s.title}">${ico}${s.title}</span>`;
        }).join('');
        return `<div class="sch-wday${isToday ? ' today' : ''}" onclick="openScheduleModal('${ds}')">` +
            `<div class="sch-wdate ${i === 0 ? 'su' : i === 6 ? 'sa' : ''}"><div class="n">${d.getDate()}</div><div class="w">${wnames[i]}${isToday ? ' · 오늘' : ''}</div></div>` +
            `<div class="sch-witems">${chips || '<span class="sch-wempty">일정 없음</span>'}</div></div>`;
    }).join('');
}

// ---------- 연간 뷰 ----------
async function renderScheduleYear() {
    const wrap = document.getElementById('schedule-year-view');
    if (!wrap) return;
    document.getElementById('schedule-calendar-title').textContent = `${scheduleYear}년`;
    renderScheduleTypeFilter();
    if (!wrap.innerHTML) {
        wrap.innerHTML = '<div style="grid-column:1/-1;">' +
            '<div class="skel-line" style="width:38%;"></div>' +
            '<div class="skel-line"></div><div class="skel-line"></div>' +
            '<div class="skel-line" style="width:72%;"></div></div>';
    }

    const monthStrs = Array.from({ length: 12 }, (_, i) => `${scheduleYear}-${String(i + 1).padStart(2, '0')}`);
    const lists = await Promise.all(monthStrs.map(m => api(`/api/schedules?month=${m}`).catch(() => [])));
    const activeTypes = window._scheduleTypeFilter || new Set(['event', 'product', 'duty', 'normal', 'vacation', 'attendance']);
    const t = new Date();

    let html = '';
    for (let m = 0; m < 12; m++) {
        const filtered = lists[m].filter(s => activeTypes.has(s.type));
        const dayType = {};
        const idSet = new Set();
        filtered.forEach(s => {
            idSet.add(s.id);
            schedExpandDates(s).forEach(ds => {
                if (ds.slice(0, 7) !== monthStrs[m]) return;
                const cur = dayType[ds];
                if (cur == null || (SCHED_TYPE_ORDER[s.type] ?? 99) < (SCHED_TYPE_ORDER[cur] ?? 99)) dayType[ds] = s.type;
            });
        });
        const dim = new Date(scheduleYear, m + 1, 0).getDate();
        let grid = '';
        for (let d = 1; d <= dim; d++) {
            const ds = `${monthStrs[m]}-${String(d).padStart(2, '0')}`;
            const tp = dayType[ds];
            const isT = scheduleYear === t.getFullYear() && m === t.getMonth() && d === t.getDate();
            grid += `<span class="sch-yd${isT ? ' td' : ''}">${d}${tp ? `<i class="dt-${tp}"></i>` : ''}</span>`;
        }
        const cur = scheduleYear === t.getFullYear() && m === t.getMonth();
        html += `<div class="sch-ymon${cur ? ' cur' : ''}" onclick="schedGotoMonth(${m})" title="${m + 1}월 월간 보기">` +
            `<h5>${m + 1}월<span>${idSet.size ? idSet.size + '건' : ''}</span></h5><div class="sch-ygrid">${grid}</div></div>`;
    }
    wrap.innerHTML = html;
}

// 연간 뷰에서 월 클릭 → 해당 월 월간 뷰로
window.schedGotoMonth = function (m) {
    scheduleMonth = m;
    scheduleView = 'month';
    document.querySelectorAll('#schedule-view-toggle button').forEach(b => b.classList.toggle('on', b.dataset.view === 'month'));
    renderScheduleCalendar().catch(console.error);
};

// 일정 추가 모달
window.openScheduleModal = function(dateStr) {
    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay';
    overlay.innerHTML = `
        <div class="modal">
            <button class="modal-close" onclick="this.closest('.modal-overlay').remove()">×</button>
            <h3>${dateStr} 일정</h3>
            <div id="modal-schedule-list" style="margin-bottom:16px;"><p style="color:var(--text-mid);">로딩 중...</p></div>
            <hr style="margin:16px 0;border:none;border-top:1px solid #e2e8f0;">
            <h4>새 일정 추가</h4>
            <div class="form-group">
                <label>일정 내용</label>
                <input type="text" id="modal-schedule-title" class="form-input" placeholder="일정을 입력하세요">
            </div>
            <div class="form-group">
                <label>유형</label>
                <div class="btn-group" id="modal-schedule-type-group">
                    <button class="btn-toggle active" data-value="normal">일반</button>
                    <button class="btn-toggle" data-value="duty" style="background:#fef2f2;border-color:#fca5a5;color:#dc2626;">당직</button>
                    <button class="btn-toggle" data-value="product" style="background:#ecfdf5;border-color:#86efac;color:#047857;">상품</button>
                    <button class="btn-toggle" data-value="event" style="background:#faf5ff;border-color:#d8b4fe;color:#7c3aed;">행사</button>
                </div>
            </div>
            <div style="display:flex;gap:12px;">
                <div class="form-group" style="flex:1;">
                    <label>시작일</label>
                    <input type="text" id="modal-schedule-start" class="form-input akm-date" value="${dateStr}" readonly autocomplete="off" placeholder="날짜 선택">
                </div>
                <div class="form-group" style="flex:1;">
                    <label>종료일</label>
                    <input type="text" id="modal-schedule-end" class="form-input akm-date" value="${dateStr}" readonly autocomplete="off" placeholder="날짜 선택">
                </div>
            </div>
            <button class="btn-primary" id="modal-schedule-save" style="width:100%;">저장</button>
        </div>
    `;

    overlay.addEventListener('click', (e) => { if (e.target === overlay) overlay.remove(); });
    document.body.appendChild(overlay);

    let selectedType = 'normal';
    overlay.querySelector('#modal-schedule-type-group').addEventListener('click', (e) => {
        const btn = e.target.closest('.btn-toggle');
        if (!btn) return;
        overlay.querySelectorAll('#modal-schedule-type-group .btn-toggle').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        selectedType = btn.dataset.value;
    });

    loadDaySchedules(dateStr, overlay);

    overlay.querySelector('#modal-schedule-save').addEventListener('click', async () => {
        const title = overlay.querySelector('#modal-schedule-title').value.trim();
        if (!title) return akmAlert('일정 내용을 입력해주세요.');
        const startDate = overlay.querySelector('#modal-schedule-start').value;
        const endDate = overlay.querySelector('#modal-schedule-end').value;
        if (!startDate || !endDate) return akmAlert('시작일과 종료일을 입력해주세요.');
        if (endDate < startDate) return akmAlert('종료일은 시작일 이후여야 합니다.');

        try {
            await api('/api/schedules', 'POST', { startDate, endDate, title, type: selectedType });
            overlay.remove();
            await renderScheduleCalendar();
        } catch (err) {
            akmAlert('저장 실패: ' + err.message);
        }
    });
};

async function loadDaySchedules(dateStr, overlay) {
    try {
        const monthStr = dateStr.substring(0, 7);
        const schedules = await api(`/api/schedules?month=${monthStr}`);
        const daySchedules = schedules.filter(s => s.date === dateStr);

        const listEl = overlay.querySelector('#modal-schedule-list');
        if (daySchedules.length === 0) {
            listEl.innerHTML = '<p style="color:var(--text-mid);">등록된 일정이 없습니다.</p>';
        } else {
            listEl.innerHTML = daySchedules.map(s => {
                const typeLabel = s.type === 'vacation' ? ' (휴가)' : s.type === 'attendance' ? ' (근태)' : s.type === 'duty' ? ' (당직)' : '';
                const canDelete = currentUser && (currentUser.id === s.userId || currentUser.role === 'admin') && !s.documentId;
                const nameStyle = s.type === 'duty' ? ' style="color:#000"' : '';
                const completedClass = (s.type === 'normal' && s.isCompleted) ? ' schedule-completed' : '';
                let checkboxHtml = '';
                if (s.type === 'normal') {
                    const checked = s.isCompleted ? 'checked' : '';
                    checkboxHtml = `<label class="schedule-check" style="margin-right:8px;"><input type="checkbox" ${checked} onchange="toggleScheduleComplete(${s.id}, this)"><span class="schedule-checkmark"></span></label>`;
                }
                return `<div class="schedule-detail-item${completedClass}" style="border-left:3px solid ${s.userColor};">
                    <div style="display:flex;align-items:center;">${checkboxHtml}<span${nameStyle}><strong>${s.userName}</strong>${typeLabel}: ${s.title}</span></div>
                    ${canDelete ? `<button class="btn-danger btn-sm" onclick="deleteSchedule(${s.id}, this)">삭제</button>` : ''}
                </div>`;
            }).join('');
        }
    } catch (err) {
        console.error('loadDaySchedules error:', err);
    }
}

window.deleteSchedule = async function(id, btn) {
    if (!confirm('일정을 삭제하시겠습니까?')) return;
    try {
        await api(`/api/schedules/${id}`, 'DELETE');
        const overlay = btn.closest('.modal-overlay');
        if (overlay) overlay.remove();
        await renderScheduleCalendar();
        const me = await api('/api/auth/me');
        currentUser = me;
        localStorage.setItem('jwt_user', JSON.stringify(me));
        document.getElementById('annual-leave-count').textContent = formatLeave(me.annualLeave);
    } catch (err) {
        akmAlert('삭제 실패: ' + err.message);
    }
};

// 일정 완료 토글
window.toggleScheduleComplete = async function(id, checkbox) {
    try {
        const res = await api(`/api/schedules/${id}/toggle-complete`, 'PUT');
        const item = checkbox.closest('.day-schedule-item');
        if (res.isCompleted) {
            if (item) item.classList.add('schedule-completed');
            showToast('미션 성공! 🎉');
        } else {
            if (item) item.classList.remove('schedule-completed');
        }
    } catch (err) {
        checkbox.checked = !checkbox.checked;
        console.error('일정 상태 변경 실패:', err);
    }
};

function showToast(msg, type, ms) {
    // type 'lime' = 저장·완료 성공 표기 (대표 7/27 — 문의 관리·판매현황 등 변경 성공 시 라임 토스트)
    const toast = document.createElement('div');
    toast.className = 'toast-message' + (type ? ' toast-' + type : '');
    toast.textContent = msg;
    document.body.appendChild(toast);
    requestAnimationFrame(() => toast.classList.add('show'));
    setTimeout(() => { toast.classList.remove('show'); setTimeout(() => toast.remove(), 300); }, ms || 2000);
}

// #578 안내 방식 통일 — 브라우저 기본 alert/prompt 대신 화면 안에서
//  · akmAlert(글): 한 줄(60자 이하)이면 토스트, 길거나 여러 줄이면 [확인] 안내 창
//  · akmPrompt(글, 기본값): 입력 창 — 값(문자열) 또는 취소 시 null 을 돌려주는 Promise
function akmAlert(msg) {
    msg = msg == null ? '' : String(msg).replace(/Failed to fetch|Load failed|NetworkError when attempting to fetch resource.?/g, AKM_NET_ERR);
    if (!msg.trim()) return;
    if (msg.length <= 60 && !/[\r\n]/.test(msg)) { showToast(msg, undefined, Math.min(4200, 2200 + msg.length * 45)); return; }
    const ov = document.createElement('div');
    ov.className = 'modal-overlay akm-notice';
    ov.innerHTML = '<div class="modal" role="alertdialog" aria-modal="true"><p class="akm-notice-msg"></p><div class="akm-notice-foot"><button type="button" class="btn-primary akm-notice-ok">확인</button></div></div>';
    ov.querySelector('.akm-notice-msg').textContent = msg;
    ov.querySelector('.akm-notice-ok').onclick = () => ov.remove();
    document.body.appendChild(ov);
    ov.querySelector('.akm-notice-ok').focus();
}
function akmPrompt(msg, def) {
    return new Promise(resolve => {
        const ov = document.createElement('div');
        ov.className = 'modal-overlay akm-notice akm-ask';
        ov.innerHTML = '<div class="modal" role="dialog" aria-modal="true"><p class="akm-notice-msg"></p><input type="text" class="form-input akm-ask-input" autocomplete="off"><div class="akm-notice-foot"><button type="button" class="btn-outline akm-ask-cancel">취소</button><button type="button" class="btn-primary akm-notice-ok">확인</button></div></div>';
        ov.querySelector('.akm-notice-msg').textContent = String(msg || '');
        const inp = ov.querySelector('.akm-ask-input'); inp.value = def == null ? '' : String(def);
        let done = false; const end = v => { if (done) return; done = true; mo.disconnect(); ov.remove(); resolve(v); };
        const mo = new MutationObserver(() => { if (!ov.isConnected) end(null); });   // Esc·바깥 누름으로 닫혀도 취소로 끝난다
        ov.querySelector('.akm-ask-cancel').onclick = () => end(null);
        ov.querySelector('.akm-notice-ok').onclick = () => end(inp.value);
        inp.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); end(inp.value); } });
        document.body.appendChild(ov); mo.observe(document.body, { childList: true });
        inp.focus(); inp.select();
    });
}

// =============================================
// #578 떠 있는 창(.modal-overlay) 공용 닫기 — Esc · 어두운 바탕 누름
//  · 창마다 가진 닫기 길(× · 자기 바깥 누름 처리 · [취소]/[닫기])을 그대로 눌러 정리 로직을 보존한다
//  · 바깥 누름은 그 창에 글을 쓰던 중이면 닫지 않는다(잘못 눌러 쓴 글이 날아가지 않게) — Esc 는 닫는다
// =============================================
(function () {
    const shown = ov => ov && ov.isConnected && getComputedStyle(ov).display !== 'none';
    let busy = false, downOn = null;
    function closeOverlay(ov) {
        if (!shown(ov) || busy) return;
        busy = true;
        try {
            const x = ov.querySelector('.modal-close');
            if (x) x.click();
            if (shown(ov)) ov.click();   // 창이 가진 바깥 누름 처리(업무일지 · 정산 입력 창)
            if (shown(ov)) { const b = [...ov.querySelectorAll('button')].find(e => /^(닫기|취소)$/.test(e.textContent.trim())); if (b) b.click(); }
            if (shown(ov)) { if (ov.hasAttribute('data-akm-static')) ov.style.display = 'none'; else ov.remove(); }
        } finally { busy = false; }
        ov.removeAttribute('data-akm-dirty');
    }
    const topOverlay = () => [...document.querySelectorAll('.modal-overlay')].filter(shown).pop();
    document.addEventListener('DOMContentLoaded', () => document.querySelectorAll('.modal-overlay').forEach(ov => ov.setAttribute('data-akm-static', '1')));
    document.addEventListener('keydown', e => {
        if (e.key !== 'Escape' || e.isComposing) return;
        if ([...document.querySelectorAll('.akm-cal')].some(c => c.getClientRects().length)) return;   // 달력이 떠 있으면 달력만 닫힌다
        const ov = topOverlay(); if (!ov) return;
        e.stopImmediatePropagation();   // 창 아래의 다른 화면(최종발주 창 등)까지 같이 닫히지 않게
        closeOverlay(ov);
    }, true);
    document.addEventListener('input', e => { const ov = e.target.closest && e.target.closest('.modal-overlay'); if (ov) ov.setAttribute('data-akm-dirty', '1'); }, true);
    document.addEventListener('mousedown', e => { downOn = e.target; }, true);
    // 글을 쓰던 창은 바깥을 눌러도 그대로(창이 따로 가진 바깥 누름 처리도 여기서 막는다)
    document.addEventListener('click', e => { const ov = e.target; if (!busy && ov.classList && ov.classList.contains('modal-overlay') && ov.hasAttribute('data-akm-dirty')) e.stopImmediatePropagation(); }, true);
    document.addEventListener('click', e => {
        const ov = e.target;
        document.querySelectorAll('.modal-overlay[data-akm-dirty]').forEach(o => { if (!shown(o)) o.removeAttribute('data-akm-dirty'); });
        if (busy || !ov.classList || !ov.classList.contains('modal-overlay') || downOn !== ov) return;   // 창 안에서 끌다가 바깥에서 뗀 것은 누름이 아니다
        if (ov.hasAttribute('data-akm-dirty')) return;
        closeOverlay(ov);
    });
    window.akmCloseOverlay = closeOverlay;
})();

// =============================================
// 알림 시스템
// =============================================
let notiPollingTimer = null;
let lastUnreadCount = 0;

function timeAgo(dateStr) {
    const now = new Date();
    const d = new Date(dateStr);
    const diff = Math.floor((now - d) / 1000);
    if (diff < 60) return '방금 전';
    if (diff < 3600) return `${Math.floor(diff / 60)}분 전`;
    if (diff < 86400) return `${Math.floor(diff / 3600)}시간 전`;
    if (diff < 172800) return '어제';
    if (diff < 2592000) return `${Math.floor(diff / 86400)}일 전`;
    return akmDate(d);
}

async function fetchUnreadCount() {
    try {
        const data = await api('/api/notifications/unread-count');
        const badges = [document.getElementById('bell-badge'), document.getElementById('mobile-bell-badge')];
        badges.forEach(badge => {
            if (!badge) return;
            if (data.count > 0) {
                badge.textContent = data.count > 99 ? '99+' : data.count;
                badge.style.display = 'flex';
            } else {
                badge.style.display = 'none';
            }
        });
        // 새 알림 감지 시 토스트
        if (data.count > lastUnreadCount && lastUnreadCount >= 0) {
            const notis = await api('/api/notifications');
            const newest = notis.find(n => !n.isRead);
            if (newest && lastUnreadCount > 0) {
                if (newest.type === 'announcement') {
                    showNotificationToast('📢 새 지시사항이 있습니다', true);
                } else {
                    showNotificationToast(newest.message);
                }
            }
        }
        lastUnreadCount = data.count;
    } catch (err) { /* ignore */ }
}

function showNotificationToast(msg, isAnnouncement) {
    const toast = document.createElement('div');
    toast.className = 'noti-toast' + (isAnnouncement ? ' noti-toast-announcement' : '');
    toast.textContent = isAnnouncement ? msg : ('🔔 ' + msg);
    toast.onclick = () => {
        toast.remove();
        toggleNotificationDropdown(new Event('click'));
    };
    document.body.appendChild(toast);
    requestAnimationFrame(() => toast.classList.add('show'));
    setTimeout(() => { toast.classList.remove('show'); setTimeout(() => toast.remove(), 300); }, 3000);
}

function startNotiPolling() {
    if (notiPollingTimer) clearInterval(notiPollingTimer);
    lastUnreadCount = -1;
    fetchUnreadCount();
    notiPollingTimer = setInterval(fetchUnreadCount, 30000);
}

function stopNotiPolling() {
    if (notiPollingTimer) { clearInterval(notiPollingTimer); notiPollingTimer = null; }
}

window.toggleNotificationDropdown = async function(e) {
    e.stopPropagation();
    const dropdown = document.getElementById('notification-dropdown');
    if (dropdown.style.display === 'none') {
        dropdown.style.display = 'flex';
        if (typeof akPushRefresh === "function") akPushRefresh();   // #473 폰 알림 상태 갱신
        await renderNotificationList();
    } else {
        dropdown.style.display = 'none';
    }
};

// 외부 클릭 시 닫기
document.addEventListener('click', (e) => {
    const dropdown = document.getElementById('notification-dropdown');
    const bell = document.getElementById('notification-bell');
    const mobileBell = document.getElementById('mobile-noti-btn');
    if (dropdown && dropdown.style.display !== 'none') {
        const clickedBell = (bell && bell.contains(e.target)) || (mobileBell && mobileBell.contains(e.target));
        if (!clickedBell && !dropdown.contains(e.target)) {
            dropdown.style.display = 'none';
        }
    }
});
// #829 Esc 로도 닫기 — 판이 맨 위일 때만(이전 알림 창·공통 창·달력이 떠 있으면 그쪽이 먼저) · 붙잡기 단계에서 멈춰 아래 화면(자세히 보기·[+] 메뉴 등)이 같이 닫히지 않게
//   닫힌 뒤 뒤로가기 칸은 바깥 클릭으로 닫을 때와 같은 길(akmNav sync 가 화면 변화로 알아채 되돌린다)
document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || e.isComposing) return;
    const dropdown = document.getElementById('notification-dropdown');
    if (!dropdown || dropdown.style.display === 'none' || !dropdown.getClientRects().length) return;
    const nh = document.getElementById('noti-hist'); if (nh && !nh.hidden) return;
    if ([...document.querySelectorAll('.modal-overlay')].some(ov => ov.isConnected && getComputedStyle(ov).display !== 'none')) return;
    if ([...document.querySelectorAll('.akm-cal')].some(c => c.getClientRects().length)) return;
    e.stopImmediatePropagation(); e.preventDefault();
    dropdown.style.display = 'none';
}, true);

async function renderNotificationList() {
    const listEl = document.getElementById('noti-list');
    try {
        const notis = await api('/api/notifications');
        // 알림 목록을 저장해두고 클릭 시 참조
        window._notiCache = notis;
        const nhAlert = n => n.level === 'alert' || /^\s*🟥/.test(String(n.title || ''));   // #1111-B 서버 level 칸(없는 옛 알림은 제목 머리로)
        const unreadNotis = notis.filter(n => !n.isRead).map((n, i) => [n, i]).sort((a, b) => (nhAlert(b[0]) - nhAlert(a[0])) || (a[1] - b[1])).map(x => x[0]);   // 확인 필요 먼저 · 그 안과 나머지는 종전 순서
        if (unreadNotis.length === 0) {
            listEl.innerHTML = '<div class="noti-empty">새로운 알림이 없습니다.</div>';
            return;
        }
        // #706 줄 구도 = 「이전 알림」(nhRender)과 같게 — 아이콘 · 굵은 제목 · 글 한 줄 · HH:MM · 안 읽음 · 왼쪽 띠 · × (모양은 noti-history.css 의 .noti-hist-item/.nh-* 그대로)
        listEl.innerHTML = unreadNotis.map(n => {
            const isAnnouncement = n.type === 'announcement';
            const clickAction = isAnnouncement
                ? `showAnnouncementDetail(${n.id})`
                : `clickNotification(${n.id}, '${nhEsc(String(n.link || 'documents').replace(/['\\]/g, ''))}')`;
            const title = String(n.title || '').trim(), msg = String(n.message || '').trim();
            const showMsg = msg && msg !== title && !(isAnnouncement && title.indexOf(msg.slice(0, 30)) >= 0 && msg.length <= 30);
            const d = new Date(n.createdAt);
            const hm = isNaN(d) ? '' : `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
            const time = isNaN(d) || nhDayKey(d) === nhDayKey(new Date()) ? hm : `${d.getMonth() + 1}/${d.getDate()} ${hm}`;   // 이 판엔 날짜 머리줄이 없어 오늘이 아니면 날짜를 붙임
            return `<div class="noti-hist-item unread${nhAlert(n) ? ' nh-alert' : ''}" data-id="${n.id}" role="button" tabindex="0" aria-label="${nhEsc(title || msg)}" onclick="${clickAction}" onkeydown="if(event.target===this&&(event.key==='Enter'||event.key===' ')){event.preventDefault();this.click();}">
                <span class="nh-ic" aria-hidden="true">${nhIcon(n.type)}</span>
                <div class="nh-body">
                    <div class="nh-title">${nhEsc(title || msg)}</div>
                    ${showMsg ? `<div class="nh-msg">${nhEsc(msg)}</div>` : ''}
                    <div class="nh-time">${time} · 안 읽음</div>
                </div>
                <button type="button" class="nh-del" onclick="readNotification(event, ${n.id})" aria-label="이 알림 읽음으로" title="읽음">×</button>
            </div>`;
        }).join('');
        nhClampMore(listEl);   // #707-A
    } catch (err) {
        listEl.innerHTML = '<div class="noti-empty">알림을 불러올 수 없습니다.</div>';
    }
}

// #576 알림 링크 = page[:tab][?k=v] — 메뉴로 간 뒤 그 창까지: agent-office?o=지시번호 → 그 채팅(ao-desk.js AkmAoDesk.open) · expense?id= → 그 결의서 · documents?id= → 그 서류 · settlement:settlement-status → 그 탭(#468)
function notiGo(link) {
    const raw = String(link || '');
    const [pathPart, qs] = raw.split('?');
    const [pageRaw, tabKey] = String(pathPart || '').split(':');
    const page = (pageRaw === 'documents' || !pageRaw) ? 'document' : pageRaw;
    const prm = new URLSearchParams(qs || '');
    const navItem = document.querySelector(`.nav-item[data-page="${page}"]`);
    if (navItem) navItem.click();
    if (tabKey) setTimeout(() => { const tb = document.querySelector(`.settlement-tab[data-tab="${tabKey}"]`); if (tb) tb.click(); }, 150);
    if (page === 'myinfo' && prm.get('pay')) setTimeout(() => { if (window.AkmPayslip) window.AkmPayslip.open(); }, 200);   // #674 급여명세서 알림 → 내 정보 > 급여명세서
    if (page === 'myinfo' && prm.get('leave')) setTimeout(() => { if (window.AkmPayslip && window.AkmPayslip.setTab) window.AkmPayslip.setTab('info'); const c = document.getElementById('myinfo-leave'); if (c) c.scrollIntoView({ block: 'nearest' }); }, 200);   // #945 연차 조정 알림 → 내 정보 > 연차 칸
    if (page === 'myinfo' && prm.get('rules')) setTimeout(() => { if (window.AkmRules) window.AkmRules.open(); }, 200);   // #687 회사 규정 알림 → 내 정보 > 회사 규정
    if (page === 'event' && prm.get('step')) setTimeout(() => { if (window.AkmEvent) window.AkmEvent.open(prm.get('step')); }, 200);   // #708-B 「아꼼이 그림 왔어요」 알림 → 이벤트 관리 그 단계 카드
    // #1111-B 알림 링크 2개 더: agent-office?price=1 → 「전체 가격 확인하기」 · agent-office?inbox=open → 손님 연락 창(안 읽음·미처리가 있는 탭) — ao-desk.js 가 실릴 때까지 최대 5초 기다림(#620 과 같은 꼴)
    if (page === 'agent-office' && (prm.get('price') || prm.get('inbox'))) {
        let w = 0; const wantPrice = !!prm.get('price');
        const open2 = () => {
            try {
                if (wantPrice) { const b = document.getElementById('desk-price-now'); if (b) return b.click(); }
                else if (window.AkmAoDesk && typeof window.AkmAoDesk.openInbox === 'function') { const b = document.querySelector('#desk-plus [data-mk="inb"]:not([hidden])'); if (b) return b.click(); return window.AkmAoDesk.openInbox('talk'); }
            } catch (_) { return; }
            if ((w += 100) <= 5000) setTimeout(open2, 100);
        };
        setTimeout(open2, 300);
        return;
    }
    const oid = parseInt(prm.get('o'), 10), rid = parseInt(prm.get('id'), 10), sid = parseInt(prm.get('sms'), 10);   // #610 ?sms=대화번호 → 문자 카드 그 대화
    if (!(oid > 0) && !(rid > 0) && !(sid > 0)) return;
    // #620: 새로고침 직후 알림 해시로 올 때 ao-desk.js(258KB)가 아직 안 내려왔을 수 있다 → agent-office 갈래는 AkmAoDesk 가 생길 때까지 100ms 간격 최대 5초 기다렸다 연다(워커4 원인 조사 · 화면 자체는 ao-desk.js 끝 한 줄이 그림)
    let waited = 0;
    const go = () => {
        try {
            if (page === 'agent-office' && (oid > 0 || sid > 0) && !(window.AkmAoDesk && typeof window.AkmAoDesk.open === 'function')) { if ((waited += 100) <= 5000) return setTimeout(go, 100); return; }
            if (page === 'agent-office' && oid > 0 && window.AkmAoDesk && typeof window.AkmAoDesk.open === 'function') window.AkmAoDesk.open(oid);
            else if (page === 'agent-office' && sid > 0 && window.AkmAoDesk && typeof window.AkmAoDesk.openSms === 'function') window.AkmAoDesk.openSms(sid);
            else if (page === 'expense' && rid > 0 && typeof window.viewExpenseDetail === 'function') window.viewExpenseDetail(rid);
            else if (page === 'document' && rid > 0 && typeof window.viewDocDetail === 'function') window.viewDocDetail(rid);
        } catch (_) { /* 그 창을 못 열어도 메뉴까지는 간다 */ }
    };
    setTimeout(go, 300);
}
window.notiGo = notiGo;

// #576 폰 푸시 알림(sw.js)이 '/#<link>' 로 열면 로그인 뒤 그 알림의 창으로(해시는 바로 지운다 — 새로고침 때 또 가지 않게)
function notiApplyHash() {
    let h = location.hash ? location.hash.slice(1) : '';
    if (!h) return;
    try { h = decodeURIComponent(h); } catch (_) { /* 그대로 */ }
    if (!/^[a-z][a-z-]*(?::[a-z-]+)?(?:\?[\w=&%-]*)?$/.test(h)) return;
    try { history.replaceState(history.state, '', location.pathname + location.search); } catch (_) { /* 무시 */ }   // #678: 지금 칸의 표식(메뉴·탭·겹)은 그대로
    const page = h.split('?')[0].split(':')[0];
    if (!document.getElementById('page-' + (page === 'documents' ? 'document' : page))) return;
    setTimeout(() => notiGo(h), 400);   // 자동 로그인의 「보던 메뉴 복원」(#407) 뒤에
}
// 앱이 이미 열려 있을 때 푸시를 누르면 sw.js 가 해시만 바꾼다(새로고침 없음) → 그때도 같은 길로
window.addEventListener('hashchange', () => { if (currentUser) notiApplyHash(); });

// ── #1062 「아꼼이 문자」 앱(/sms/) — 서버가 <html data-app="sms"> 를 붙여 index.html 을 보냄(워커2 계약) ──
//   화면만 바꿈(권한·API 그대로) = 에이전트 오피스 › 손님 연락 › 문자 창을 바로 열고 늘 열어 둠(닫기·뒤로가기로 닫히면 다시 엶) · 메뉴·채널 탭 숨김(css)
//   첫 줄 안내 + 「알림 받기」 단추(종 판의 #noti-push 단추를 그대로 누름 → 구독 body 에 label 'sms-app')
function akmIsSmsApp() { return document.documentElement.dataset.app === 'sms'; }
function smsAppStart() {
    if (smsAppStart.on) return; smsAppStart.on = true;
    document.body.classList.add('akm-sms-app');
    const hashSms = /[?&]sms=\d+/.test(location.hash);   // 알림으로 열림 = notiApplyHash 가 그 대화를 엶(이 길은 창만 지킴)
    if (document.getElementById('page-agent-office') && !document.getElementById('page-agent-office').classList.contains('active')) { try { switchPage('agent-office'); } catch (_) { /* 메뉴 못 바꿔도 아래에서 다시 */ } }
    let tries = 0;
    const open = () => {
        if (document.body.classList.contains('sms-win-open')) { smsAppNote(); return; }
        const d = window.AkmAoDesk;
        if (!(d && typeof d.openInbox === 'function' && d.openInbox('sms'))) { if (++tries <= 120) setTimeout(open, 150); else smsAppFail(); return; }   // ao-desk.js·문자 요약이 늦게 와도(최대 18초) · 그래도 못 열면 안내 띠
        tries = 0; smsAppNote(); const f = document.getElementById('sms-app-fail'); if (f) f.remove();
    };
    setTimeout(open, hashSms ? 1500 : 60);
    smsAppBadge();
    new MutationObserver(() => { if (!document.body.classList.contains('sms-win-open')) setTimeout(() => { if (!document.body.classList.contains('sms-win-open')) open(); }, 120); })
        .observe(document.body, { attributes: true, attributeFilter: ['class'] });   // 뒤로가기·닫기로 문자 창이 닫히면 다시(문자 밖 화면으로 안 나감)
}
// #1062-e(대표 「문자 앱 불러오는 게 늦다 · 색인 같은 걸로」) 문자 앱만 = ①문자 요약·목록을 app.js 가 실리자마자 미리 받음(에이전트 오피스 fetch 들 뒤에 줄 서지 않게)
//   ②기기 캐시 'sms-app-cache'(마지막 요약 + 목록 첫 50건 + 받은 시각 + 계정 id · 이 기기 localStorage 안에서만 · 서버 전송 0 · 담는 범위 = 화면에 이미 보이는 목록과 같음)
//     → 다음에 열 때 그 값을 먼저 그림(「새로 고치는 중…」) → 미리 받은 서버 값이 오면 AkmAoDesk.smsRefresh 로 바꿔치기 · 7일 지난 캐시·다른 계정·토큰 없음 = 안 씀(지움)
//   ③캐시가 있으면 로그인 확인(/api/auth/me)을 기다리지 않고 문자 창부터(뒤에서 확인 · 실패 = 캐시 지우고 로그인 화면 · 계정 다름 = 지우고 새로 고침)
//   ④문자 목록이 보일 때까지(최대 4초) 문자 밖 /api 요청(에이전트 오피스·톡톡·일정·알림)을 잠깐 미룸 · 본 앱(/)은 이 함수가 안 불림
var SMS_APP_CK = 'sms-app-cache', SMS_APP_SUM = '/api/sms/summary', SMS_APP_THR = '/api/sms/threads?scope=all&q=&limit=50', SMS_APP_DAY7 = 7 * 864e5;
function smsAppCacheRead(user) {
    try { const c = JSON.parse(localStorage.getItem(SMS_APP_CK) || 'null'); if (!c || !user || String(c.uid) !== String(user.id) || !(Date.now() - Number(c.at) < SMS_APP_DAY7) || !c.sum || !c.thr || !Array.isArray(c.thr.items)) return null; return c; } catch (_) { return null; }
}
function smsAppCacheClear() { try { localStorage.removeItem(SMS_APP_CK); } catch (_) { /* 저장소 막힘 */ } }
function smsAppBoot() {
    if (smsAppBoot.on || typeof window.fetch !== 'function') return; smsAppBoot.on = true;
    const token = localStorage.getItem('jwt_token'); let user = null; try { user = JSON.parse(localStorage.getItem('jwt_user') || 'null'); } catch (_) { user = null; }
    if (!token || !user) { smsAppCacheClear(); return; }
    const C = smsAppCacheRead(user); if (!C) smsAppCacheClear(); smsAppBoot.cache = C;
    const raw = window.fetch.bind(window), hdr = () => ({ headers: { Authorization: 'Bearer ' + (localStorage.getItem('jwt_token') || '') } });
    const keep = { sum: C ? C.sum : null, thr: C ? C.thr : null }, save = () => { if (!keep.sum || !keep.thr) return; try { localStorage.setItem(SMS_APP_CK, JSON.stringify({ uid: user.id, at: Date.now(), sum: keep.sum, thr: { items: (keep.thr.items || []).slice(0, 50), more: keep.thr.more } })); } catch (_) { /* 꽉 참 = 캐시 없이 */ } };
    const tee = (k, p) => p.then(r => { if (r && r.ok) r.clone().json().then(d => { if (d && typeof d === 'object' && (k === 'sum' ? ('mode' in d || 'enabled' in d) : Array.isArray(d.items))) { keep[k] = d; save(); } }).catch(() => {}); return r; });
    const pre = { sum: tee('sum', raw(SMS_APP_SUM, hdr())), thr: tee('thr', raw(SMS_APP_THR, hdr())) }, used = { sum: false, thr: false }, served = { sum: false, thr: false };
    const json = d => new Response(JSON.stringify(d), { status: 200, headers: { 'Content-Type': 'application/json; charset=utf-8' } });
    let gateOpen = false, gateRes; const gate = new Promise(r => { gateRes = r; }); const openGate = () => { if (!gateOpen) { gateOpen = true; gateRes(); } };
    setTimeout(openGate, 4000); (function chk() { if (gateOpen) return; if (document.querySelector('#sms-list .sms-row, #sms-list .desk-empty:not(.ship-empty)')) openGate(); else setTimeout(chk, 80); })();
    window.fetch = function (input, init) {
        try {
            const u = String(typeof input === 'string' ? input : (input && input.url) || ''), path = u.replace(/^https?:\/\/[^/]+/, ''), m = String((init && init.method) || (input && input.method) || 'GET').toUpperCase();
            const k = m !== 'GET' ? '' : path === SMS_APP_SUM ? 'sum' : path === SMS_APP_THR ? 'thr' : '';
            if (k) {
                if (C && !served[k]) { served[k] = true; smsAppStale(true); if (served.sum && served.thr) Promise.all([pre.sum, pre.thr]).then(() => { const d = window.AkmAoDesk; if (d && typeof d.smsRefresh === 'function' && d.smsRefresh()) setTimeout(() => smsAppStale(false), 400); else setTimeout(() => smsAppStale(false), 400); }, () => smsAppStale(false)); return Promise.resolve(json(C[k])); }   // 캐시 먼저(네트워크 0) → 미리 받은 값이 오면 다시 받기(아래 미리 받은 응답을 씀)
                if (!used[k]) { used[k] = true; return pre[k].then(r => r.clone(), () => raw(input, init)); }
                return tee(k, raw(input, init));   // 그 뒤 주기 새로 고침도 캐시에 담음
            }
            if (!gateOpen && /^\/api\//.test(path) && !/^\/api\/(sms|auth|push|version)\b/.test(path)) return gate.then(() => raw(input, init));
        } catch (_) { /* 종전 그대로 */ }
        return raw(input, init);
    };
}
function smsAppStale(on) {
    let n = document.getElementById('sms-app-stale');
    if (!on) { if (n) n.remove(); return; }
    if (n || !document.body) return;
    n = document.createElement('div'); n.id = 'sms-app-stale'; n.className = 'sms-app-stale'; n.setAttribute('role', 'status'); n.textContent = '새로 고치는 중…';
    document.body.appendChild(n); setTimeout(() => { if (n.isConnected) n.remove(); }, 15000);
}
// #1062-d 문자 앱 아이콘 숫자 = 안 읽은 손님 대화 수(워커2 계약 GET /api/sms/unread-count {ok,n} = summary.unread_threads 와 같은 정의) · 문자 앱에서만
//   문자 창이 이미 받는 요약(/api/sms/summary)의 unread_threads 를 먼저 씀 → 대화 열기(읽음)·답 보냄·[처리함] 뒤엔 unread-count 한 번(0.6초 묶음) · 화면 다시 켤 때도
//   대화를 열면 그 손님 알림(tag 'sms-<대화id>')을 닫음 = 안드로이드 런처 숫자(떠 있는 알림 수)도 줄어듦 · setAppBadge 없는 브라우저 = 조용히 넘어감 · ao-desk.js 0 변경(fetch 를 지켜봄)
function smsAppBadgeSet(n) {
    n = Math.max(0, Math.floor(Number(n) || 0)); smsAppBadgeSet.last = n;
    try { const p = n ? (navigator.setAppBadge && navigator.setAppBadge(n)) : (navigator.clearAppBadge ? navigator.clearAppBadge() : navigator.setAppBadge && navigator.setAppBadge(0)); if (p && p.catch) p.catch(() => {}); } catch (_) { /* 지원 안 함 */ }
}
// #1062-f 폰 아이콘 숫자 = 떠 있는 알림 수 → 안 읽은 대화(unread-count 의 unread[{id,t,b}] · 최대 30 · 인증·광고 포함)와 알림을 맞춤
//   안 읽었는데 알림이 없음(밀어서 지움·다른 기기에서 읽음 표시 뒤 새 글 등) = 조용히 다시 띄움(tag sms-<id> · 소리 0) · 알림은 있는데 읽음 = 닫음
//   목록이 n 전부가 아니면(unread_full false · 워커2 계약) 닫기는 안 함 · 알림 권한 없음·sw 없음 = 건너뜀 · 본 앱은 안 불림
function smsAppNotiSync(list, n, full, sentAt) {
    try {
        if (!("Notification" in window) || Notification.permission !== "granted" || !navigator.serviceWorker || !navigator.serviceWorker.ready) return;
        if (typeof full !== "boolean") full = !(Number(n) > list.length);   // 옛 서버(칸 없음) = 숫자로 판단
        // #1062-h 글 단위 = unread[{id:글, tid:대화, t, b}] · tag sms-<tid>-<id> (tid 없는 옛 서버 = 대화 단위 sms-<id>)
        const want = new Map(list.filter(x => x && x.id != null).map(x => [x.tid != null ? "sms-" + x.tid + "-" + x.id : "sms-" + x.id, x]));
        navigator.serviceWorker.ready.then(reg => reg.getNotifications().then(ns => {
            const have = new Map(); (ns || []).forEach(x => { const tg = String(x.tag || ""); if (/^sms-\d+(-\d+)?$/.test(tg)) have.set(tg, x); });   // 옛 sms-<tid> 꼴도 잡아 full 때 닫음
            want.forEach((x, tg) => { if (!have.has(tg)) { const p = reg.showNotification(String(x.t || "문자"), { body: String(x.b || ""), tag: tg, silent: true, renotify: false, icon: "/sms/icon-192.png", badge: "/sms/badge-96.png", data: { link: "agent-office?sms=" + (x.tid != null ? x.tid : x.id) } }); if (p && p.catch) p.catch(() => {}); } });
            if (full) have.forEach((x, tg) => { if (!want.has(tg) && !(sentAt && Number(x.timestamp) >= sentAt)) x.close(); });   // 요청 보낸 뒤 뜬 알림(방금 온 새 글)은 목록에 아직 없어도 안 닫음
        })).catch(() => {});
    } catch (_) { /* 알림 못 맞춤 = 숫자만 */ }
}
function smsAppBadge() {
    if (smsAppBadge.on || typeof window.fetch !== 'function') return; smsAppBadge.on = true;
    const raw = window.fetch.bind(window); let tm = null;
    const pull = () => { clearTimeout(tm); tm = setTimeout(() => { const sentAt = Date.now(); raw('/api/sms/unread-count', { headers: { Authorization: 'Bearer ' + (localStorage.getItem('jwt_token') || '') } }).then(r => r.ok ? r.json() : null).then(d => { if (d && d.ok && d.n != null) { smsAppBadgeSet(d.n); if (Array.isArray(d.unread)) smsAppNotiSync(d.unread, d.n, d.unread_full, sentAt); } }).catch(() => {}); }, 600); };
    const closeNoti = id => { try { if (navigator.serviceWorker) navigator.serviceWorker.ready.then(r => r.getNotifications()).then(ns => (ns || []).forEach(x => { const tg = String(x.tag || ''); if (tg === 'sms-' + id || tg.indexOf('sms-' + id + '-') === 0) x.close(); })).catch(() => {}); } catch (_) { /* 없음 */ } };   // #1062-h 그 대화 글 알림 전부(sms-<tid>-*) + 옛 sms-<tid>
    window.fetch = function (input, init) {
        const p = raw(input, init);
        try {
            const u = String(typeof input === 'string' ? input : (input && input.url) || ''), path = u.replace(/^https?:\/\/[^/]+/, ''), m = String((init && init.method) || (input && input.method) || 'GET').toUpperCase();
            if (/^\/api\/sms\/summary(\?|$)/.test(path)) p.then(r => { if (r && r.ok) pull(); }).catch(() => {});   // #1062-f 요약(30초마다)이 올 때도 unread-count 로(무시 대화 포함 n · 알림 맞추기 같이) — 요약 unread_threads 와 정의가 달라 숫자가 오락가락하지 않게
            else { const t = path.match(/^\/api\/sms\/threads\/(\d+)(\?[^#]*)?$/);
                if (t && m === 'GET' && !/[?&]peek=1/.test(t[2] || '')) { closeNoti(t[1]); p.then(r => { if (r && r.ok) pull(); }).catch(() => {}); }   // 대화 펼침 = 읽음(peek 은 읽음 아님)
                else if (m === 'POST' && /^\/api\/sms\/(threads\/\d+\/(reply|send-draft|done|handled)|send)(\?|$)/.test(path)) p.then(r => { if (r && r.ok) pull(); }).catch(() => {}); }
        } catch (_) { /* 숫자만 못 고침 */ }
        return p;
    };
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') pull(); });
    pull();
}
function smsAppFail() {   // #1062 문자 창을 18초 안에 못 엶 = 메뉴 숨긴 빈 화면에서 멈추지 않게 안내 + [새로고침]
    if (document.getElementById('sms-app-fail')) return;
    const n = document.createElement('div'); n.id = 'sms-app-fail'; n.className = 'sms-app-note'; n.setAttribute('role', 'alert');
    n.style.cssText = 'position:fixed;left:12px;right:12px;top:12px;z-index:9999;margin:0';
    n.innerHTML = '<span class="sms-app-note-t">문자 창을 못 열었어요 · 새로고침해 주세요</span><button type="button" class="desk-btn sm sms-app-push">새로고침</button>';
    n.querySelector('button').addEventListener('click', () => location.reload());
    document.body.appendChild(n);
}
function smsAppNote() {
    // #1062-i(대표) 안내 띠 없앰 → 머리 줄(손님 연락 · …) 맨 오른쪽 끝에 아이콘 2개 = 🔔/🔕 알림(종 판 #noti-push-btn 을 그대로 누름) · ☾/☀ 야간(ao-desk.js AkmAoTheme · 저장 키 akm_ao_theme · 다음 열기는 index.html 머리 스크립트가 유지)
    const head = document.querySelector('#desk-sms .sms-win .desk-tool-head'); if (!head || document.getElementById('sms-app-icons')) return;
    const n = document.createElement('div'); n.className = 'sms-app-icons'; n.id = 'sms-app-icons';
    n.innerHTML = '<button type="button" class="desk-btn sm sms-app-ico" id="sms-app-push"></button><button type="button" class="desk-btn sm sms-app-ico" id="sms-app-theme"></button>';
    head.appendChild(n);
    // #1062-j 제목 옆 [문자 보내기] = 숨겨 둔 #sms-new(새 문자 판 · ao-desk.js #688)를 그대로 누름 · 보일지는 #sms-new 의 hidden(보내기 길 있는 서버만)을 따름
    const nb = document.getElementById('sms-new'), sb = document.createElement('button');
    sb.type = 'button'; sb.className = 'desk-btn sm sms-app-send'; sb.id = 'sms-app-send'; sb.textContent = '문자 보내기'; sb.title = '번호를 적어 손님에게 먼저 문자를 보내요';
    const ttl = document.getElementById('sms-title'); if (ttl && ttl.parentNode === head) ttl.after(sb); else head.prepend(sb);
    const sMirror = () => { sb.hidden = !nb || nb.hidden; };
    if (nb) new MutationObserver(sMirror).observe(nb, { attributes: true, attributeFilter: ['hidden'] });
    sb.addEventListener('click', () => { if (nb && !nb.hidden) nb.click(); });
    sMirror();
    const src = document.getElementById('noti-push-btn'), b = document.getElementById('sms-app-push'), tb = document.getElementById('sms-app-theme');
    let asked = false, last = '';
    const mirror = () => {
        if (!src) { b.hidden = true; return; }
        const t = src.textContent.trim(), on = t === '끄기', no = t === '안 됨';
        b.textContent = on ? '🔔' : no ? '🔕' : t === '잠시만' ? '⏳' : '🔕'; b.disabled = src.disabled || no || t === '잠시만';
        const lab = on ? '알림 켜짐 · 누르면 끄기' : no ? '이 기기에서는 알림을 쓸 수 없어요' : '알림 꺼짐 · 누르면 켜기';
        b.setAttribute('aria-label', lab); b.title = lab; b.setAttribute('aria-pressed', String(on));
        const sub = document.getElementById('noti-push-sub'), msg = sub ? sub.textContent.trim() : '';
        if (asked && t !== '잠시만' && msg && msg !== last && typeof showToast === 'function') { asked = false; showToast(msg, '', 3500); }   // 상태 글은 누른 뒤 한 번만 토스트
        last = t !== '잠시만' ? msg : last;
    };
    if (src) new MutationObserver(mirror).observe(document.getElementById('noti-push') || src, { subtree: true, childList: true, characterData: true, attributes: true });
    b.addEventListener('click', () => { if (src && !src.disabled) { asked = true; last = ''; src.click(); } });
    const tPaint = () => { const T = window.AkmAoTheme, on = !!(T && T.isDark()); tb.hidden = !T; tb.textContent = on ? '☀' : '☾'; const lab = on ? '밝은 화면으로 바꾸기' : '야간 화면으로 바꾸기'; tb.setAttribute('aria-pressed', String(on)); tb.setAttribute('aria-label', lab); tb.title = lab; };
    tb.addEventListener('click', () => { if (window.AkmAoTheme) window.AkmAoTheme.toggle(); tPaint(); });
    document.addEventListener('akm-ao-theme', tPaint); tPaint();
    mirror(); if (typeof akPushRefresh === 'function') akPushRefresh();
}

// ── #678(대표 10/12 「정산관리 누르고 정산현황이든 하나 누르고 다음 탭 누를 경우도 다 뒤로가기로」) 폰 뒤로가기 = 바로 전 화면 ──
//   메뉴 이동·메뉴 안 탭 전환을 기록(history)에 쌓는다 → 뒤로가기 1번 = 직전 탭/직전 메뉴(앞으로가기도) · 떠 있는 공통 창(.modal-overlay · 알림 종 판 · 이전 알림 · 달력 · 폰 사이드바)이 있으면 그 창만 닫힌다.
//   기록 칸 = history.state.akmNav { p: 메뉴, t: [켜진 탭 키] } + akmM(열린 공통 창 수). 화면이 바뀐 것은 class/style 변화로 알아챈다(누르는 곳마다 줄을 넣지 않는다 — 탭 처리기는 종전 그대로).
//   워커5(ao-desk.js #677)와의 약속: 기록 칸은 서로의 키를 이어 싣는다(ao-desk = aoDesk 겹 수 · app.js = akmNav·akmM) · 메뉴가 바뀌는 칸만 새 객체 · popstate 는 각자 자기 키가 줄었을 때만 닫는다 ·
//   에이전트 오피스에서 app.js 의 pushState·back 은 AkmAoDesk.histIdle 로 감싼다 · 확인표 창은 에이전트 오피스에서는 ao-desk 가, 그 밖 공통 창은 app.js 가 맡는다 · 최종발주 창이 맨 위일 때는 둘 다 칸을 쌓지 않는다.
(function () {
    const TABSEL = '.settlement-tab, .doc-main-tab, .doc-tab, .ps-tab, #schedule-view-toggle button';
    const N = { ready: false, cur: null, busy: false, bt: 0, at: 0, queued: false, hold: 0, gest: true };
    const st = () => { try { return history.state || {}; } catch (_) { return {}; } };
    const pageEl = () => document.querySelector('.page.active');
    const pageName = () => { const p = pageEl(); return p ? p.id.replace(/^page-/, '') : ''; };
    const isAo = () => pageName() === 'agent-office';
    const tabKey = b => b.id || ['tab', 'docMain', 'docType', 'expenseTab', 'pstab', 'view'].map(k => b.dataset[k] ? k + '=' + b.dataset[k] : '').find(Boolean) || '';
    const tabOn = b => b.classList.contains('active') || b.classList.contains('on');
    const tabBtns = () => { const p = pageEl(); return (!p || p.id === 'page-agent-office') ? [] : [...p.querySelectorAll(TABSEL)].filter(tabKey); };   // 에이전트 오피스 안쪽 탭은 ao-desk 의 겹
    const readNav = () => ({ p: pageName(), t: tabBtns().filter(tabOn).map(tabKey) });
    const same = (a, b) => !!a && !!b && a.p === b.p && a.t.length === b.t.length && a.t.every(k => b.t.includes(k));
    const shown = el => !!el && el.isConnected && getComputedStyle(el).display !== 'none';
    // 지금 떠 있는 공통 창 — 뒤쪽이 위(뒤로가기는 맨 뒤 것부터 닫는다)
    function layers() {
        const L = [], ao = isAo();
        const sb = document.querySelector('.sidebar.mobile-open'); if (sb) L.push({ k: 'side', close: () => window.closeMobileSidebar() });
        const dd = document.getElementById('notification-dropdown'); if (dd && dd.style.display !== 'none' && shown(dd)) L.push({ k: 'noti', close: () => { dd.style.display = 'none'; } });
        const nh = document.getElementById('noti-hist'); if (nh && !nh.hidden) L.push({ k: 'hist', close: () => window.closeNotiHistory() });
        document.querySelectorAll('.modal-overlay').forEach(ov => {
            if (!shown(ov)) return;
            if (ao && ov.classList.contains('ao-settle-overlay') && ov.parentNode === document.body) return;   // 확인표 창: 에이전트 오피스에서는 ao-desk 의 'confirm' 겹
            L.push({ k: 'modal', close: () => window.akmCloseOverlay(ov) });
        });
        if ([...document.querySelectorAll('.akm-cal')].some(c => c.getClientRects().length)) L.push({ k: 'cal', close: () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })) });
        return L;
    }
    // 에이전트 오피스에서는 ao-desk 가 기록을 되돌리는 중일 수 있다 → 끝난 뒤에(방금 쌓은 칸이 빠지지 않게)
    const hist = fn => { const d = window.AkmAoDesk; if (isAo() && d && typeof d.histIdle === 'function') d.histIdle(fn); else fn(); };
    const wait = () => { N.busy = true; clearTimeout(N.bt); N.bt = setTimeout(() => { N.busy = false; sync(); }, 700); };
    function applyTabs(keys) { tabBtns().forEach(b => { if (keys.includes(tabKey(b)) && !tabOn(b)) b.click(); }); }   // 손으로 누른 것과 같은 길(자료도 그때처럼 다시 읽는다)
    function sync() {
        N.queued = false;
        if (!N.ready || N.busy || !currentUser) return;
        let S = st();
        const now = readNav();
        if (!now.p) return;
        try {
            if (!same(now, N.cur)) {
                const open = layers().length, fresh = !N.cur || now.p !== N.cur.p;
                const next = Object.assign(fresh ? {} : Object.assign({}, S), { akmNav: now, akmM: 0 });   // 메뉴가 바뀌는 칸만 새 객체(ao-desk 키를 싣지 않는다)
                // 방금(0.35초 안) 쌓은 칸에 이어 바뀐 것(알림 → 메뉴 → 탭 · 새로고침 복원) · 닫히면서 메뉴가 바뀐 창의 칸(사이드바·알림 종 판) = 그 칸을 갈아 쓴다
                const mine = !S.aoDesk && !S.foPanel, reuse = mine && (Date.now() - N.at < 350 || (!N.gest && Date.now() < N.hold) || (S.akmM | 0) > open || !S.akmNav);   // 표식 없는 칸(알림 해시로 생긴 칸)도 갈아 쓴다
                N.cur = now; N.at = Date.now();
                if (reuse) history.replaceState(next, ''); else hist(() => history.pushState(next, ''));
                S = st();
            }
            const open = layers().length, m = S.akmM | 0;
            if (open > m) { if (!S.foPanel) hist(() => { if ((st().akmM | 0) < open) history.pushState(Object.assign({}, st(), { akmM: open }), ''); }); }
            else if (open < m) { wait(); hist(() => history.back()); }   // 화면에서 닫은 창의 칸을 되돌린다(popstate 뒤 다시 맞춘다)
        } catch (_) { /* 기록을 못 써도 화면은 그대로 쓴다 */ }
    }
    ['pointerdown', 'keydown', 'click'].forEach(t => document.addEventListener(t, () => { N.gest = true; }, true));   // 사람이 누른 뒤의 변화는 언제나 새 칸
    const queue = () => { if (N.queued) return; N.queued = true; Promise.resolve().then(sync); };
    window.addEventListener('popstate', () => {
        if (!N.ready || !currentUser) return;
        N.busy = false; clearTimeout(N.bt);
        const S = st(), m = S.akmM | 0;
        // 자기 키(akmM)가 줄었을 때만 닫는다 — ao-desk 의 겹 칸은 akmM 을 그대로 이어 싣는다
        for (let i = 0; i < 12; i++) { const L = layers(); if (L.length <= m) break; try { L[L.length - 1].close(); } catch (e) { console.error(e); } if (layers().length >= L.length) break; }
        if (S.akmNav && S.akmNav.p && Array.isArray(S.akmNav.t) && !same(S.akmNav, readNav())) {
            try {
                if (S.akmNav.p !== pageName() && document.getElementById('page-' + S.akmNav.p)) switchPage(S.akmNav.p);
                if (S.akmNav.p === pageName()) applyTabs(S.akmNav.t);
            } catch (e) { console.error(e); }
            N.cur = readNav(); N.hold = Date.now() + 1500; N.gest = false;   // 옮긴 직후 사람이 누르지 않았는데 화면이 스스로 탭을 고쳐 잡으면(늦게 끝나는 초기화) 새 칸을 쌓지 않고 이 칸을 갈아 쓴다(뒤로가기가 제자리에서 돌지 않게)
            if (!same(N.cur, S.akmNav)) { try { history.replaceState(Object.assign({}, S, { akmNav: N.cur }), ''); } catch (_) { /* 그대로 */ } }   // 권한 밖 메뉴 등으로 다른 곳에 선 경우
        } else if (S.akmNav) N.cur = readNav();
        queue();
    });
    // 로그인(새로고침) 뒤 한 번 — 지금 칸에 메뉴·탭을 적는다. 새로고침 전 칸의 탭이 남아 있으면 그 탭으로(같은 메뉴일 때만)
    window.akmNavInit = function () {
        if (N.ready) return;
        try {
            const S = st();
            if (S.akmNav && Array.isArray(S.akmNav.t) && S.akmNav.p === pageName()) applyTabs(S.akmNav.t);
            N.cur = readNav(); N.at = Date.now();
            history.replaceState(Object.assign({}, S, { akmNav: N.cur, akmM: S.akmM | 0 }), '');
        } catch (_) { N.cur = readNav(); }
        N.ready = true;
        try {
            new MutationObserver(queue).observe(document.body, { attributes: true, subtree: true, attributeFilter: ['class', 'style', 'hidden'] });
            new MutationObserver(queue).observe(document.body, { childList: true });
        } catch (_) { document.addEventListener('click', () => setTimeout(sync, 0), true); }
        queue();
    };
})();

window.clickNotification = async function(id, link) {
    try {
        await api(`/api/notifications/${id}/read`, 'PUT');
        fetchUnreadCount();
    } catch (err) { /* ignore */ }
    document.getElementById('notification-dropdown').style.display = 'none';
    notiGo(link);
};

window.showAnnouncementDetail = async function(id) {
    const noti = (window._notiCache || []).find(n => n.id === id) || (window._notiHistCache || []).find(n => n.id === id);
    const message = noti ? noti.message : '';

    try {
        await api(`/api/notifications/${id}/read`, 'PUT');
        fetchUnreadCount();
        await renderNotificationList();
    } catch (err) { /* ignore */ }
    document.getElementById('notification-dropdown').style.display = 'none';

    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay';
    const msgDiv = document.createElement('div');
    msgDiv.style.cssText = 'padding:16px;background:#FFF8E1;border-radius:8px;border:1px solid #FFE082;line-height:1.7;white-space:pre-wrap;word-break:break-word;';
    msgDiv.textContent = message;

    overlay.innerHTML = `
        <div class="modal" style="max-width:480px;">
            <button class="modal-close" onclick="this.closest('.modal-overlay').remove()">×</button>
            <h3 style="margin-bottom:16px;">📢 지시사항</h3>
            <div id="announcement-detail-body"></div>
            <div style="display:flex;justify-content:flex-end;margin-top:16px;">
                <button class="btn-outline" onclick="this.closest('.modal-overlay').remove()">닫기</button>
            </div>
        </div>
    `;
    overlay.querySelector('#announcement-detail-body').appendChild(msgDiv);
    overlay.addEventListener('click', (e) => { if (e.target === overlay) overlay.remove(); });
    document.body.appendChild(overlay);
};

window.markAllNotificationsRead = async function(e) {
    e.stopPropagation();
    try {
        await api('/api/notifications/read-all', 'PUT');
        fetchUnreadCount();
        await renderNotificationList();
    } catch (err) { akmAlert('실패: ' + err.message); }
};

// #719 × = 읽음 처리(삭제 아님 · 대표 「× 눌러도 사라지는 게 아니야」) → 이 판(안 읽음만)에서 빠지고 「이전 알림」엔 읽은 줄로 남아 검색됨 · DELETE 라우트는 서버에 남겨 두되 화면에선 안 부름
window.readNotification = async function(e, id) {
    e.stopPropagation();
    try {
        await api(`/api/notifications/${id}/read`, 'PUT');
        fetchUnreadCount();
        await renderNotificationList();
    } catch (err) { akmAlert('읽음 처리 실패: ' + err.message); }
};

// =============================================
// #576 이전 알림 보기 — 읽은 것까지 90일 · 검색 · 더 보기 · 누르면 그 창으로 (대표 10/7)
//   서버 GET /api/notifications/history?q&before&limit · 모양은 noti-history.css(야간 규칙 포함)
// =============================================
const NH = { q: '', items: [], hasMore: false, busy: false, timer: null, seq: 0 };
const nhEsc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const NH_ICON = { announcement: '📢', desk: '🤖', expense: '🧾', settle_recon: '📊' };
// #707-A 본문이 3줄(.nh-msg line-clamp)을 넘으면 줄 아래 「더보기」 — 그 자리에서 펼침·접기만(줄 이동·읽음 없음) · 「알림」 판·「이전 알림」 창 공용 · 펼침은 다시 그리면 접힘
function nhClampMore(root) {
    if (!root) return;
    root.querySelectorAll('.nh-msg').forEach(m => {
        if (m.nextElementSibling && m.nextElementSibling.classList.contains('nh-msg-more')) return;
        if (!(m.scrollHeight > m.clientHeight + 1)) return;
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'nh-msg-more'; b.textContent = '더보기'; b.setAttribute('aria-expanded', 'false');
        b.addEventListener('click', e => { e.stopPropagation(); const open = m.classList.toggle('nh-msg-open'); b.textContent = open ? '접기' : '더보기'; b.setAttribute('aria-expanded', open ? 'true' : 'false'); });
        b.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') e.stopPropagation(); });
        m.insertAdjacentElement('afterend', b);
    });
}
function nhIcon(t) { return NH_ICON[t] || (/^(document_|modification_)/.test(String(t)) ? '📄' : '🔔'); }
function nhDayKey(d) { return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
function nhDayLabel(d) {
    const now = new Date(), today = nhDayKey(now), y = new Date(now); y.setDate(y.getDate() - 1);
    const k = nhDayKey(d);
    const base = `${d.getMonth() + 1}월 ${d.getDate()}일 (${'일월화수목금토'[d.getDay()]})`;
    if (k === today) return '오늘 · ' + base;
    if (k === nhDayKey(y)) return '어제 · ' + base;
    return (d.getFullYear() !== now.getFullYear() ? d.getFullYear() + '년 ' : '') + base;
}
function nhBuild() {
    if (document.getElementById('noti-hist')) return;
    const ov = document.createElement('div');
    ov.className = 'noti-hist-overlay'; ov.id = 'noti-hist'; ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-modal', 'true'); ov.setAttribute('aria-label', '이전 알림'); ov.hidden = true;
    ov.innerHTML = `<div class="noti-hist">
        <div class="nh-head"><span class="nh-head-title">이전 알림</span>
            <button type="button" class="nh-link" id="noti-hist-readall">모두 읽음</button>
            <button type="button" class="nh-close" id="noti-hist-close" aria-label="닫기">×</button></div>
        <div class="nh-search"><input id="noti-hist-q" type="search" placeholder="알림 내용으로 찾기" autocomplete="off" aria-label="알림 내용으로 찾기">
            <button type="button" class="nh-x" id="noti-hist-x" aria-label="검색어 지우기" hidden>×</button></div>
        <div class="nh-list" id="noti-hist-list"><div class="noti-hist-empty">불러오는 중</div></div>
        <div class="nh-foot"><button type="button" class="nh-more" id="noti-hist-more" hidden>더 보기</button></div>
    </div>`;
    document.body.appendChild(ov);
    ov.addEventListener('click', e => { if (e.target === ov) closeNotiHistory(); });
    ov.querySelector('#noti-hist-close').addEventListener('click', closeNotiHistory);
    ov.querySelector('#noti-hist-more').addEventListener('click', () => nhLoad(true));
    ov.querySelector('#noti-hist-readall').addEventListener('click', async () => {
        try { await api('/api/notifications/read-all', 'PUT'); NH.items.forEach(n => { n.isRead = true; }); nhRender(); fetchUnreadCount(); } catch (err) { akmAlert('실패: ' + err.message); }
    });
    const q = ov.querySelector('#noti-hist-q');
    q.addEventListener('input', () => { clearTimeout(NH.timer); NH.timer = setTimeout(() => { NH.q = q.value.trim(); ov.querySelector('#noti-hist-x').hidden = !q.value; nhLoad(false); }, 250); });
    q.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); clearTimeout(NH.timer); NH.q = q.value.trim(); nhLoad(false); } });
    ov.querySelector('#noti-hist-x').addEventListener('click', () => { q.value = ''; NH.q = ''; ov.querySelector('#noti-hist-x').hidden = true; nhLoad(false); q.focus(); });
    ov.querySelector('#noti-hist-list').addEventListener('click', e => {
        const del = e.target.closest('.nh-del');
        const item = e.target.closest('.noti-hist-item');
        if (!item) return;
        const id = Number(item.dataset.id);
        if (del) { e.stopPropagation(); nhMarkRead(id); return; }
        nhOpen(id);
    });
    ov.querySelector('#noti-hist-list').addEventListener('keydown', e => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        const item = e.target.closest('.noti-hist-item'); if (!item || e.target.closest('.nh-del')) return;
        e.preventDefault(); nhOpen(Number(item.dataset.id));
    });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && !ov.hidden) closeNotiHistory(); });
}
window.openNotiHistory = function(e) {
    if (e && e.stopPropagation) e.stopPropagation();
    const dd = document.getElementById('notification-dropdown'); if (dd) dd.style.display = 'none';
    nhBuild();
    const ov = document.getElementById('noti-hist');
    ov.hidden = false;
    document.body.classList.add('noti-hist-open');
    const q = ov.querySelector('#noti-hist-q');
    if (window.innerWidth > 640) q.focus();   // 폰은 자판이 올라오지 않게
    nhLoad(false);
};
window.closeNotiHistory = function() {
    const ov = document.getElementById('noti-hist'); if (!ov) return;
    ov.hidden = true;
    document.body.classList.remove('noti-hist-open');
};
async function nhLoad(more) {
    const ov = document.getElementById('noti-hist'); if (!ov) return;
    const list = ov.querySelector('#noti-hist-list'), moreBtn = ov.querySelector('#noti-hist-more');
    const seq = ++NH.seq;
    if (!more) { NH.items = []; NH.hasMore = false; list.innerHTML = '<div class="noti-hist-empty">불러오는 중</div>'; }
    moreBtn.disabled = true;
    try {
        const prm = new URLSearchParams();
        if (NH.q) prm.set('q', NH.q);
        if (more && NH.items.length) prm.set('before', String(NH.items[NH.items.length - 1].id));
        prm.set('limit', '50');
        const d = await api('/api/notifications/history?' + prm.toString());
        if (seq !== NH.seq) return;   // 그 사이 다른 검색이 시작됨
        const items = Array.isArray(d.items) ? d.items : [];
        NH.items = more ? NH.items.concat(items) : items;
        NH.hasMore = !!d.has_more;
        window._notiHistCache = NH.items;
        nhRender();
    } catch (err) {
        if (seq !== NH.seq) return;
        list.innerHTML = '<div class="noti-hist-empty">알림을 불러올 수 없어요. 잠시 뒤 다시 열어 주세요.</div>';
        moreBtn.hidden = true;
    } finally { moreBtn.disabled = false; }
}
function nhRender() {
    const ov = document.getElementById('noti-hist'); if (!ov) return;
    const list = ov.querySelector('#noti-hist-list'), moreBtn = ov.querySelector('#noti-hist-more');
    if (!NH.items.length) {
        list.innerHTML = `<div class="noti-hist-empty">${NH.q ? '「' + nhEsc(NH.q) + '」이 든 알림이 없어요.' : '지난 알림이 없어요. 알림은 90일 동안 남아요.'}</div>`;
        moreBtn.hidden = true; return;
    }
    let lastDay = '', html = '';
    for (const n of NH.items) {
        const d = new Date(n.createdAt);
        const key = isNaN(d) ? '' : nhDayKey(d);
        if (key !== lastDay) { lastDay = key; html += `<div class="noti-hist-day">${isNaN(d) ? '날짜 없음' : nhDayLabel(d)}</div>`; }
        const title = String(n.title || '').trim(), msg = String(n.message || '').trim();
        const showMsg = msg && msg !== title && !(n.type === 'announcement' && title.indexOf(msg.slice(0, 30)) >= 0 && msg.length <= 30);
        const time = isNaN(d) ? '' : `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
        html += `<div class="noti-hist-item${n.isRead ? '' : ' unread'}" data-id="${n.id}" role="button" tabindex="0" aria-label="${nhEsc(title || msg)}">
            <span class="nh-ic" aria-hidden="true">${nhIcon(n.type)}</span>
            <div class="nh-body">
                <div class="nh-title">${nhEsc(title || msg)}</div>
                ${showMsg ? `<div class="nh-msg">${nhEsc(msg)}</div>` : ''}
                <div class="nh-time">${time}${n.isRead ? '' : ' · 안 읽음'}</div>
            </div>
            ${n.isRead ? '' : '<button type="button" class="nh-del" aria-label="이 알림 읽음으로" title="읽음">×</button>'}
        </div>`;   // #719 × = 안 읽은 줄에만(읽음 처리 · 줄은 남음)
    }
    list.innerHTML = html;
    nhClampMore(list);   // #707-A
    moreBtn.hidden = !NH.hasMore;
}
async function nhOpen(id) {
    const n = NH.items.find(x => x.id === id); if (!n) return;
    closeNotiHistory();
    if (n.type === 'announcement') { n.isRead = true; return showAnnouncementDetail(id); }
    n.isRead = true;
    return clickNotification(id, n.link || 'documents');
}
// #719 이전 알림 × = 삭제 아님 → 읽음 처리만(줄은 남고 안 읽음 표식·띠만 사라짐)
async function nhMarkRead(id) {
    const n = NH.items.find(x => x.id === id); if (!n || n.isRead) return;
    try {
        await api(`/api/notifications/${id}/read`, 'PUT');
        n.isRead = true; nhRender(); fetchUnreadCount();
    } catch (err) { akmAlert('읽음 처리 실패: ' + err.message); }
}

// =============================================
// 📢 지시사항 전달 (관리자 전용)
// =============================================
window.openAnnouncementModal = async function() {
    let userListHtml = '';
    try {
        const users = await api('/api/users/names');
        const others = users.filter(u => u.id !== currentUser.id);
        userListHtml = others.map(u => `<label class="announcement-user-check"><input type="checkbox" value="${u.id}" checked> ${u.name}</label>`).join('');
    } catch (err) { console.error(err); }

    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay';
    overlay.id = 'announcement-modal';
    overlay.innerHTML = `
        <div class="modal" style="max-width:480px;">
            <button class="modal-close" onclick="closeAnnouncementModal()">×</button>
            <h3 style="margin-bottom:16px;">📢 지시사항 전달하기</h3>
            <div class="form-group">
                <label>전달 내용</label>
                <textarea id="announcement-message" class="form-input" rows="5" placeholder="지시사항을 입력하세요..."></textarea>
            </div>
            <div class="form-group">
                <label>대상</label>
                <div class="btn-group" id="announcement-target-group">
                    <button class="btn-toggle active" data-value="all" onclick="selectAnnouncementTarget(this)">전체 직원</button>
                    <button class="btn-toggle" data-value="select" onclick="selectAnnouncementTarget(this)">직원 선택</button>
                </div>
            </div>
            <div class="form-group" id="announcement-user-list" style="display:none;">
                <div class="announcement-users-grid">${userListHtml}</div>
            </div>
            <div style="display:flex;gap:10px;margin-top:8px;">
                <button class="btn-primary" style="flex:1;" onclick="submitAnnouncement()">전달하기</button>
                <button class="btn-outline" onclick="closeAnnouncementModal()">취소</button>
            </div>
        </div>
    `;
    overlay.addEventListener('click', (e) => { if (e.target === overlay) closeAnnouncementModal(); });
    document.body.appendChild(overlay);
};

window.selectAnnouncementTarget = function(btn) {
    btn.parentElement.querySelectorAll('.btn-toggle').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    const userList = document.getElementById('announcement-user-list');
    userList.style.display = btn.dataset.value === 'select' ? '' : 'none';
};

window.closeAnnouncementModal = function() {
    const modal = document.getElementById('announcement-modal');
    if (modal) modal.remove();
};

window.submitAnnouncement = async function() {
    const message = document.getElementById('announcement-message').value.trim();
    if (!message) return akmAlert('전달 내용을 입력해주세요.');

    const targetBtn = document.querySelector('#announcement-target-group .btn-toggle.active');
    const target = targetBtn ? targetBtn.dataset.value : 'all';

    let body = { message };
    if (target === 'all') {
        body.target = 'all';
    } else {
        const checked = document.querySelectorAll('#announcement-user-list input[type="checkbox"]:checked');
        const ids = Array.from(checked).map(c => Number(c.value));
        if (ids.length === 0) return akmAlert('최소 한 명의 직원을 선택해주세요.');
        body.user_ids = ids;
    }

    if (!confirm(`지시사항을 전달하시겠습니까?`)) return;

    try {
        const result = await api('/api/notifications/announcement', 'POST', body);
        closeAnnouncementModal();
        showAnnouncementToast(`전달 완료! (${result.count}명)`);
    } catch (err) { akmAlert('전달 실패: ' + err.message); }
};

function showAnnouncementToast(msg) {
    const toast = document.createElement('div');
    toast.className = 'noti-toast';
    toast.textContent = '📢 ' + msg;
    document.body.appendChild(toast);
    requestAnimationFrame(() => toast.classList.add('show'));
    setTimeout(() => { toast.classList.remove('show'); setTimeout(() => toast.remove(), 300); }, 3000);
}

// =============================================
// 정산관리 캘린더 (기존 홈에서 이동)
// =============================================
let settlementCalYear = new Date().getFullYear();
let settlementCalMonth = new Date().getMonth();
let settlementDailyData = {};

document.getElementById('settlement-prev-month').addEventListener('click', () => {
    settlementCalMonth--;
    if (settlementCalMonth < 0) { settlementCalMonth = 11; settlementCalYear--; }
    renderSettlementCalendar().catch(console.error);
    renderWeeklySettlement().catch(console.error);
});

document.getElementById('settlement-next-month').addEventListener('click', () => {
    settlementCalMonth++;
    if (settlementCalMonth > 11) { settlementCalMonth = 0; settlementCalYear++; }
    renderSettlementCalendar().catch(console.error);
    renderWeeklySettlement().catch(console.error);
});

document.getElementById('settlement-refresh-btn').addEventListener('click', async () => {
    const btn = document.getElementById('settlement-refresh-btn');
    btn.classList.add('spinning');
    try {
        await Promise.all([renderSettlementCalendar(), renderWeeklySettlement()]);
        const now = new Date();
        const h = String(now.getHours()).padStart(2, '0');
        const m = String(now.getMinutes()).padStart(2, '0');
        document.getElementById('settlement-refresh-time').textContent = `${h}:${m} 업데이트됨`;
    } catch (err) {
        console.error('새로고침 오류:', err);
    }
    btn.classList.remove('spinning');
});

async function renderSettlementCalendar() {
    const monthNames = ['1월','2월','3월','4월','5월','6월','7월','8월','9월','10월','11월','12월'];
    document.getElementById('settlement-calendar-title').textContent = `${settlementCalYear}년 ${monthNames[settlementCalMonth]}`;

    const monthNum = settlementCalMonth + 1;
    document.getElementById('expected-payment-label').textContent = '총 결제예정금액';
    document.getElementById('daesung-payment-label').textContent = '대성(시온)';
    document.getElementById('hyodon-payment-label').textContent = '효돈농협';
    document.getElementById('aewol-payment-label').textContent = '기타거래처';
    document.getElementById('cj-payment-label').textContent = 'CJ택배';

    const monthStr = `${settlementCalYear}-${String(monthNum).padStart(2, '0')}`;
    const [settlements, prepayments, cjCarryoverData, cjDailyPayments, totalUnpaidP] = await Promise.all([
        api(`/api/settlements?month=${monthStr}`),
        api('/api/prepayments'),
        api(`/api/cj-carryover?month=${monthStr}`).catch(() => ({ amount: 0, note: '' })),
        api(`/api/cj-daily-payments?month=${monthStr}`).catch(() => []),
        api('/api/settlements/total-unpaid').catch(e => e)   // #631: 미입금 합계도 같이 청함(아래에서 종전 자리에 그대로 씀 · 실패는 종전처럼 아래 try 로)
    ]);
    // CJ 일별 결제완료 맵
    const cjPaidMap = {};
    cjDailyPayments.forEach(c => { cjPaidMap[c.date] = c.isPaid || false; });
    const cjCarryover = cjCarryoverData.amount || 0;
    const cjCarryoverStart = cjCarryoverData.start_date || '';
    const cjCarryoverEnd = cjCarryoverData.end_date || '';

    let daesungPayment = 0, hyodonPayment = 0, aewolPayment = 0, cjPayment = 0;
    const dailyPayments = {};

    settlements.forEach(s => {
        const amount = s.amount || 0;
        const isPaid = s.isPaid || false;

        if (!dailyPayments[s.date]) dailyPayments[s.date] = {
            daesung: 0, hyodon: 0, aewol: 0, cj: 0,
            daesungPaid: 0, hyodonPaid: 0, aewolPaid: 0, cjPaid: 0,
            entries: []
        };

        dailyPayments[s.date].entries.push({ id: s.id, partner: s.partner, amount, isPaid, items: s.items, paidAmount: s.paidAmount });

        if (s.partner === '대성(시온)') {
            dailyPayments[s.date].daesung += amount;
            if (isPaid) dailyPayments[s.date].daesungPaid += amount;
            else daesungPayment += amount;
        }
        if (s.partner === '효돈농협') {
            dailyPayments[s.date].hyodon += amount;
            if (isPaid) dailyPayments[s.date].hyodonPaid += amount;
            else hyodonPayment += amount;
        }
        if (s.partner === '기타거래처') {
            dailyPayments[s.date].aewol += amount;
            if (isPaid) dailyPayments[s.date].aewolPaid += amount;
            else aewolPayment += amount;
        }

        // CJ택배비 자동 계산: 대성/효돈/애월 정산의 items 수량 합계 × 3,100원
        // CJ 결제완료는 대성/효돈/애월과 독립적으로 cjPaidMap에서 관리
        if (s.partner === '대성(시온)' || s.partner === '효돈농협' || s.partner === '기타거래처') {
            const items = s.items || [];
            const boxCount = cjBoxQty(items);   // #1383 택배예외 줄(이름 끝 「 [안성]」 · 택배비 포함 단가)은 안 셈
            const cjCost = boxCount * 3100;
            dailyPayments[s.date].cj += cjCost;
        }
    });

    // CJ 결제완료 상태 독립 적용
    Object.keys(dailyPayments).forEach(date => {
        const dp = dailyPayments[date];
        const cjIsPaid = cjPaidMap[date] || false;
        if (cjIsPaid) {
            dp.cjPaid = dp.cj;
        }
        if (!cjIsPaid) {
            cjPayment += dp.cj;
        }
    });

    settlementDailyData = dailyPayments;

    // 월별 총 결제금액 배지 (해당 월 전체 금액 합산: 결제완료+미결제 모두)
    let monthlyTotal = 0;
    settlements.forEach(s => { monthlyTotal += (s.amount || 0); });
    // CJ택배비도 합산
    Object.keys(dailyPayments).forEach(date => { monthlyTotal += dailyPayments[date].cj; });
    // CJ 이월금액 합산
    monthlyTotal += cjCarryover;
    document.getElementById('monthly-total-badge').textContent = `${monthNum}월 전체(결제완료 포함): ${monthlyTotal.toLocaleString()}원`;   // #1185 옆 큰 카드(미결제만)와 헷갈리지 않게

    // CJ 카드: 이월금액 반영
    const cjTotal = cjCarryover + cjPayment;
    document.getElementById('cj-payment').textContent = `${cjTotal.toLocaleString()} 원`;
    const cjCarryoverDetail = document.getElementById('cj-carryover-detail');
    const cjMonthlyLine = document.getElementById('cj-monthly-line');
    if (cjCarryover > 0) {
        cjCarryoverDetail.style.display = '';
        cjMonthlyLine.style.display = '';
        // 기간 표시 (M/D~M/D 형식)
        let periodStr = '';
        if (cjCarryoverStart && cjCarryoverEnd) {
            const s = new Date(cjCarryoverStart + 'T00:00:00');
            const e = new Date(cjCarryoverEnd + 'T00:00:00');
            periodStr = ` (${s.getMonth()+1}/${s.getDate()}~${e.getMonth()+1}/${e.getDate()})`;
        }
        document.getElementById('cj-carryover-line').textContent = `이월 ${cjCarryover.toLocaleString()}원${periodStr}`;
        cjMonthlyLine.textContent = `당월 ${cjPayment.toLocaleString()}원`;
    } else {
        cjCarryoverDetail.style.display = '';
        cjMonthlyLine.style.display = 'none';
        document.getElementById('cj-carryover-line').textContent = '이월 없음';
    }

    // 전체 미정산 합계 API 호출 (모든 월 합산)
    try {
        const totalUnpaid = totalUnpaidP instanceof Error ? await api('/api/settlements/total-unpaid') : totalUnpaidP;   // #631
        document.getElementById('daesung-payment').textContent = `${(totalUnpaid.daesung || 0).toLocaleString()} 원`;
        document.getElementById('hyodon-payment').textContent = `${(totalUnpaid.hyodon || 0).toLocaleString()} 원`;
        document.getElementById('aewol-payment').textContent = `${(totalUnpaid.aewol || 0).toLocaleString()} 원`;
        { const cjv = totalUnpaid.cj || 0; document.getElementById('cj-payment').textContent = cjv < 0 ? `선결제 잔액 ${Math.abs(cjv).toLocaleString()} 원` : `${cjv.toLocaleString()} 원`; }   /* #1257 CJ 선결제가 쌓인 택배비보다 많으면 남은 선결제로 보임(총 결제예정 합계는 다른 거래처처럼 마이너스 그대로) */
        document.getElementById('expected-payment').textContent = `${(totalUnpaid.total || 0).toLocaleString()} 원`;

        // 선결제 라인 숨김 (총합에 이미 반영됨)
        document.getElementById('daesung-prepay-line').style.display = 'none';
        document.getElementById('hyodon-prepay-line').style.display = 'none';
        document.getElementById('aewol-prepay-line').style.display = 'none';
    } catch (err) {
        console.error('전체 미정산 합계 로드 오류:', err);
        // 폴백: 현재 월 데이터만 표시
        document.getElementById('daesung-payment').textContent = `${daesungPayment.toLocaleString()} 원`;
        document.getElementById('hyodon-payment').textContent = `${hyodonPayment.toLocaleString()} 원`;
        document.getElementById('aewol-payment').textContent = `${aewolPayment.toLocaleString()} 원`;
        document.getElementById('expected-payment').textContent = `${(daesungPayment + hyodonPayment + aewolPayment + cjTotal).toLocaleString()} 원`;
    }

    // 달력용 선결제 내역 (해당 월)
    const dailyPrepayments = {};
    prepayments.forEach(p => {
        if (p.date && p.date.startsWith(monthStr)) {
            if (!dailyPrepayments[p.date]) dailyPrepayments[p.date] = [];
            const shortName = p.partner === '대성(시온)' ? '대성' : (p.partner === '효돈농협' ? '효돈' : (p.partner === '기타거래처' ? '기타' : (p.partner === 'CJ택배' ? 'CJ' : p.partner)));   /* #1257 CJ택배 = CJ */
            dailyPrepayments[p.date].push({ name: shortName, amount: p.amount });
        }
    });

    const firstDay = new Date(settlementCalYear, settlementCalMonth, 1).getDay();
    const daysInMonth = new Date(settlementCalYear, settlementCalMonth + 1, 0).getDate();
    const today = new Date();

    let html = '';
    let day = 1;
    let started = false;

    for (let week = 0; week < 6; week++) {
        if (day > daysInMonth) break;
        html += '<tr>';
        for (let dow = 0; dow < 7; dow++) {
            if (!started && dow < firstDay) {
                html += '<td></td>';
            } else if (day > daysInMonth) {
                html += '<td></td>';
            } else {
                started = true;
                const dateStr = `${settlementCalYear}-${String(settlementCalMonth + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
                const isToday = (settlementCalYear === today.getFullYear() && settlementCalMonth === today.getMonth() && day === today.getDate());

                let classes = [];
                if (dow === 0) classes.push('sun');
                if (dow === 6) classes.push('sat');
                if (isToday) classes.push('today');

                let contentHtml = '';

                // 선결제 표시
                const pp = dailyPrepayments[dateStr];
                if (pp) {
                    pp.forEach(item => {
                        contentHtml += `<div class="day-prepay-item">${item.name} 지급결제 ${item.amount.toLocaleString()}원</div>`;
                    });
                }

                // 정산금액 표시
                const dp = dailyPayments[dateStr];
                if (dp) {
                    contentHtml += '<div class="day-payments">';
                    if (dp.daesung) {
                        const allPaid = dp.daesungPaid === dp.daesung;
                        const cls = allPaid ? 'day-payment-item daesung paid' : 'day-payment-item daesung';
                        contentHtml += `<div class="${cls}"><span class="pay-label">대성</span><span class="pay-amount">${dp.daesung.toLocaleString()}원</span></div>`;
                    }
                    if (dp.hyodon) {
                        const allPaid = dp.hyodonPaid === dp.hyodon;
                        const cls = allPaid ? 'day-payment-item hyodon paid' : 'day-payment-item hyodon';
                        contentHtml += `<div class="${cls}"><span class="pay-label">효돈</span><span class="pay-amount">${dp.hyodon.toLocaleString()}원</span></div>`;
                    }
                    if (dp.aewol) {
                        const allPaid = dp.aewolPaid === dp.aewol;
                        const cls = allPaid ? 'day-payment-item aewol paid' : 'day-payment-item aewol';
                        contentHtml += `<div class="${cls}"><span class="pay-label">기타</span><span class="pay-amount">${dp.aewol.toLocaleString()}원</span></div>`;
                    }
                    if (dp.cj) {
                        const allPaid = dp.cjPaid === dp.cj;
                        const cls = allPaid ? 'day-payment-item cj paid' : 'day-payment-item cj';
                        contentHtml += `<div class="${cls}"><span class="pay-label">CJ</span><span class="pay-amount">${dp.cj.toLocaleString()}원</span></div>`;
                    }
                    const dayTotal = (dp.daesung || 0) + (dp.hyodon || 0) + (dp.aewol || 0) + (dp.cj || 0);
                    const dayTotalPaid = (dp.daesungPaid || 0) + (dp.hyodonPaid || 0) + (dp.aewolPaid || 0) + (dp.cjPaid || 0);
                    if (dayTotal > 0) {
                        const allPaid = dayTotalPaid === dayTotal;
                        const cls = allPaid ? 'day-total paid' : 'day-total';
                        contentHtml += `<div class="${cls}"><span class="pay-label">합계</span><span class="pay-amount">${dayTotal.toLocaleString()}원</span></div>`;
                    }
                    contentHtml += '</div>';
                }

                html += `<td class="${classes.join(' ')}" onclick="showSettlementDayModal('${dateStr}')" style="cursor:pointer;">
                    <span class="day-number">${isToday ? '오늘' : day}</span>
                    ${contentHtml}
                </td>`;
                day++;
            }
        }
        html += '</tr>';
    }

    document.getElementById('settlement-calendar-body').innerHTML = html;
}

window.showSettlementDayModal = function(dateStr) {
    const dp = settlementDailyData[dateStr];
    if (!dp || !dp.entries || dp.entries.length === 0) return;

    let entriesHtml = '';
    let total = 0;

    // 대성, 효돈 entries — 거래처명 클릭 시 품목 상세 모달
    ['대성(시온)', '효돈농협', '기타거래처'].forEach(partner => {
        const entries = dp.entries.filter(e => e.partner === partner);
        if (!entries.length) return;
        entries.forEach(e => {
            total += e.amount;
            const paidClass = e.isPaid ? 'settlement-day-entry paid' : 'settlement-day-entry';
            const btnText = e.isPaid ? '✅ 완료' : '☐ 결제완료';
            const btnClass = e.isPaid ? 'btn-paid active' : 'btn-paid';
            entriesHtml += `<div class="${paidClass}">
                <span class="entry-partner" onclick="showSettlementItemsModal(${e.id})" title="클릭: 상품/수량 상세 (수량 수정 가능)" style="cursor:pointer;color:#0066CC;text-decoration:underline;">${partner}</span>
                <span class="entry-amount">${e.amount.toLocaleString()}원</span>
                <button class="${btnClass}" onclick="toggleSettlementPaid(${e.id})">${btnText}</button>
            </div>${settlePaidDiffNote(e) ? `<div class="settle-paid-diff-row">${settlePaidDiffNote(e)}</div>` : ''}`;   // 입금 줄은 흐리게(opacity) 그려지므로 차이 글은 그 줄 밖 바로 아래(또렷하게)
        });
    });

    // CJ 택배비 (독립 결제완료 토글)
    if (dp.cj > 0) {
        total += dp.cj;
        const cjIsPaid = dp.cjPaid === dp.cj && dp.cj > 0;
        const paidClass = cjIsPaid ? 'settlement-day-entry paid' : 'settlement-day-entry';
        const btnText = cjIsPaid ? '✅ 완료' : '☐ 결제완료';
        const btnClass = cjIsPaid ? 'btn-paid active' : 'btn-paid';
        entriesHtml += `<div class="${paidClass}">
            <span class="entry-partner">CJ택배</span>
            <span class="entry-amount">${dp.cj.toLocaleString()}원</span>
            <button class="${btnClass}" onclick="toggleCjDailyPaid('${dateStr}', ${dp.cj})">${btnText}</button>
        </div>`;
    }

    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay';
    overlay.id = 'settlement-day-modal';
    overlay.dataset.date = dateStr;
    overlay.innerHTML = `
        <div class="modal" style="max-width:480px;">
            <button class="modal-close" onclick="this.closest('.modal-overlay').remove()">×</button>
            <h3 style="margin-bottom:16px;">${dateStr} 정산 내역</h3>
            <div class="settlement-day-entries">${entriesHtml}</div>
            <div class="settlement-day-total">
                <span>합계</span>
                <span>${total.toLocaleString()}원</span>
            </div>
            <div style="text-align:right; margin-top:16px;">
                <button class="btn-outline" onclick="this.closest('.modal-overlay').remove()">닫기</button>
            </div>
        </div>
    `;
    overlay.addEventListener('click', (e) => { if (e.target === overlay) overlay.remove(); });
    document.body.appendChild(overlay);
};

// #1185-2(서버 #1184 B6): 입금 표시한 때 금액(paidAmount)과 지금 단가로 계산한 금액이 다르면 작은 주황 글 · null(그 전 입금 건)·미입금·같으면 아무것도 없음
function settlePaidDiffNote(it) {
    if (!it || !it.isPaid || it.paidAmount == null) return '';
    const paid = Math.round(Number(it.paidAmount)), now = Math.round(Number(it.amount || 0));
    if (!isFinite(paid) || paid === now) return '';
    return `<span class="settle-paid-diff" title="입금 표시할 때 금액 ${paid.toLocaleString()}원 · 지금 단가표로 계산 ${now.toLocaleString()}원">단가표 바뀜 · 입금액 ${paid.toLocaleString()}원과 ${Math.abs(now - paid).toLocaleString()}원 차이</span>`;
}

window.toggleSettlementPaid = async function(id) {
    try {
        await api(`/api/settlements/${id}/toggle-paid`, 'PUT');
        const modal = document.getElementById('settlement-day-modal');
        const dateStr = modal ? modal.dataset.date : null;
        await Promise.all([renderSettlementCalendar(), renderSettlementList(), renderWeeklySettlement()]);   // #631: 셋을 동시에(차례로 기다리던 것 · 같은 달 자료는 api() 가 한 번만 청함)
        // 창 유지(대표 지시): 갱신된 데이터로 같은 날짜 모달을 다시 그림 — 여러 건 연속 체크 후 닫기 가능
        if (modal) { modal.remove(); if (dateStr) showSettlementDayModal(dateStr); }
    } catch (err) {
        if (err && err.status === 409) {   // #1185-2 다른 사람(창)이 막 바꾼 줄 = 오류 창 없이 목록만 새로(서버 #1184 겹친 누름 409)
            const modal = document.getElementById('settlement-day-modal'); const dateStr = modal ? modal.dataset.date : null;
            await Promise.all([renderSettlementCalendar(), renderSettlementList(), renderWeeklySettlement()]).catch(() => {});
            if (modal) { modal.remove(); if (dateStr) showSettlementDayModal(dateStr); }
            return;
        }
        akmAlert('결제완료 처리 실패: ' + err.message);
    }
};

window.toggleCjDailyPaid = async function(date, amount) {
    try {
        await api('/api/cj-daily-payments/toggle-paid', 'POST', { date, amount });
        const modal = document.getElementById('settlement-day-modal');
        await Promise.all([renderSettlementCalendar(), renderWeeklySettlement()]);   // #631
        // 창 유지(대표 지시): 갱신된 데이터로 같은 날짜 모달을 다시 그림
        if (modal) { modal.remove(); showSettlementDayModal(date); }
    } catch (err) {
        akmAlert('CJ 결제완료 처리 실패: ' + err.message);
    }
};

// 일자 모달에서 거래처명 클릭 시 → 해당 settlement의 품목 상세 + 수량 수정
window.showSettlementItemsModal = function(settlementId) {
    let entry = null;
    Object.values(settlementDailyData).forEach(dp => {
        const found = (dp.entries || []).find(e => e.id === settlementId);
        if (found) entry = found;
    });
    if (!entry) { akmAlert('정산 데이터를 찾을 수 없습니다'); return; }

    const items = (entry.items || []).map(it => ({
        name: it.name || '',
        qty: Number(it.qty) || 0,
        price: Number(it.price) || 0
    }));
    if (items.length === 0) { akmAlert('등록된 품목이 없습니다'); return; }

    const escapeHtml = (s) => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

    const initialTotal = items.reduce((s, it) => s + it.qty * it.price, 0);
    const rowsHtml = items.map((it, idx) => `
        <tr>
            <td>${escapeHtml(it.name)}</td>
            <td style="text-align:center;">
                <input type="number" class="si-qty-input" data-idx="${idx}" value="${it.qty}" min="0"
                    style="width:80px;text-align:center;padding:5px 6px;border:1px solid #d1d5db;border-radius:4px;">
            </td>
            <td style="text-align:right;">${it.price.toLocaleString()}원</td>
            <td class="si-subtotal" data-idx="${idx}" style="text-align:right;font-weight:600;">${(it.qty * it.price).toLocaleString()}원</td>
        </tr>
    `).join('');

    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay';
    overlay.innerHTML = `
        <div class="modal" style="max-width:680px;">
            <button class="modal-close" onclick="this.closest('.modal-overlay').remove()">×</button>
            <h3 style="margin-bottom:6px;">${entry.partner} — 정산 품목</h3>
            <div style="font-size:12px;color:#6b7280;margin-bottom:12px;">💡 수량 입력 시 합계가 자동 갱신됩니다. 저장하면 달력 금액이 반영돼요.</div>
            <table class="data-table" style="width:100%;font-size:13px;">
                <thead>
                    <tr>
                        <th>상품명</th>
                        <th style="width:90px;">수량</th>
                        <th style="width:110px;">단가</th>
                        <th style="width:140px;">합계</th>
                    </tr>
                </thead>
                <tbody>${rowsHtml}</tbody>
                <tfoot>
                    <tr style="background:#FFF8E1;font-weight:700;">
                        <td style="text-align:right;">총 합계</td>
                        <td id="si-qty-total" style="text-align:center;color:#0066CC;"></td>
                        <td></td>
                        <td id="si-total" style="text-align:right;color:#0066CC;">${initialTotal.toLocaleString()}원</td>
                    </tr>
                </tfoot>
            </table>
            <div style="text-align:right;margin-top:16px;">
                <button class="btn-outline" onclick="this.closest('.modal-overlay').remove()" style="margin-right:8px;">취소</button>
                <button class="btn-primary" id="si-save">💾 저장</button>
            </div>
        </div>
    `;

    const recalc = () => {
        let total = 0, qtyTotal = 0;
        overlay.querySelectorAll('.si-qty-input').forEach(inp => {
            const idx = Number(inp.dataset.idx);
            const qty = Number(inp.value) || 0;
            const price = items[idx].price;
            const sub = qty * price;
            overlay.querySelector(`.si-subtotal[data-idx="${idx}"]`).textContent = sub.toLocaleString() + '원';
            total += sub;
            qtyTotal += qty;
        });
        overlay.querySelector('#si-total').textContent = total.toLocaleString() + '원';
        const qtyCell = overlay.querySelector('#si-qty-total'); // 대표 7/20: 박스 수량 총합계 표시
        if (qtyCell) qtyCell.textContent = qtyTotal + '박스';
        return total;
    };
    overlay.querySelectorAll('.si-qty-input').forEach(inp => inp.addEventListener('input', recalc));
    recalc(); // 초기 박스 수량 총합계 표시 (대표 7/20)

    overlay.querySelector('#si-save').addEventListener('click', async () => {
        const btn = overlay.querySelector('#si-save');
        btn.disabled = true;
        btn.textContent = '저장 중...';
        try {
            const updatedItems = items.map((it, idx) => {
                const qty = Number(overlay.querySelector(`.si-qty-input[data-idx="${idx}"]`).value) || 0;
                return { name: it.name, qty, price: it.price, subtotal: qty * it.price };
            });
            const amount = updatedItems.reduce((s, it) => s + it.subtotal, 0);
            await api(`/api/settlements/${settlementId}/items`, 'PUT', { items: updatedItems, amount });
            overlay.remove();
            // 일자 모달 닫고 달력/목록/주간 새로고침
            const parent = document.getElementById('settlement-day-modal');
            if (parent) parent.remove();
            await renderSettlementCalendar();
            await renderSettlementList();
            await renderWeeklySettlement();
        } catch (err) {
            akmAlert('저장 실패: ' + err.message);
            btn.disabled = false;
            btn.textContent = '💾 저장';
        }
    });

    overlay.addEventListener('click', (e) => { if (e.target === overlay) overlay.remove(); });
    document.body.appendChild(overlay);
};

// =============================================
// 정산관리 (기존 기능 유지)
// =============================================
let selectedSettlementPartner = null;

// 오늘 날짜를 로컬 기준으로 설정 (UTC 차이 방지)
document.getElementById('settlement-date').value = new Date().toLocaleDateString('en-CA');

const now = new Date();
document.getElementById('settlement-month-filter').value = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

document.getElementById('settlement-partner-group').addEventListener('click', (e) => {
    const btn = e.target.closest('.btn-toggle');
    if (!btn) return;
    document.querySelectorAll('#settlement-partner-group .btn-toggle').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    selectedSettlementPartner = btn.dataset.value;
    toggleCjMode(selectedSettlementPartner === 'CJ대한통운');
});

function toggleCjMode(isCj) {
    document.getElementById('cj-input-section').style.display = isCj ? '' : 'none';
    document.getElementById('sales-upload-section').style.display = isCj ? 'none' : '';
    document.getElementById('settlement-amount-section').style.display = isCj ? 'none' : '';
    if (isCj) {
        document.getElementById('cj-parcel-qty').value = '';
        document.getElementById('cj-calc-amount').textContent = '0 원';
        document.getElementById('settlement-amount').value = '';
        document.getElementById('settlement-rows').innerHTML = '';
        resetSettlementPaste();
    }
}

document.getElementById('cj-parcel-qty').addEventListener('input', () => {
    const qty = Number(document.getElementById('cj-parcel-qty').value) || 0;
    const amount = qty * 3100;
    document.getElementById('cj-calc-amount').textContent = amount.toLocaleString() + ' 원';
    document.getElementById('settlement-amount').value = amount;
});

// CJ 자동 계산 버튼
document.getElementById('cj-auto-calc-btn').addEventListener('click', async () => {
    const date = document.getElementById('settlement-date').value;
    if (!date) return akmAlert('먼저 날짜를 선택해주세요.');

    try {
        const data = await api(`/api/settlements/box-count?date=${date}`);
        document.getElementById('cj-parcel-qty').value = data.totalBoxes;

        // 상세 표시
        const detailEl = document.getElementById('cj-auto-detail');
        if (data.totalBoxes > 0) {
            detailEl.innerHTML = `대성(시온) <strong>${data.daesung}건</strong> + 효돈농협 <strong>${data.hyodon}건</strong> + 기타거래처 <strong>${data.aewol}건</strong> = 총 <strong>${data.totalBoxes}건</strong>`;
            detailEl.style.display = '';
        } else {
            detailEl.innerHTML = '해당 날짜에 대성/효돈 정산 데이터가 없습니다.';
            detailEl.style.display = '';
        }

        // 금액 자동 계산 트리거
        const amount = data.totalBoxes * 3100;
        document.getElementById('cj-calc-amount').textContent = amount.toLocaleString() + ' 원';
        document.getElementById('settlement-amount').value = amount;
    } catch (err) {
        akmAlert('자동 계산 실패: ' + err.message);
    }
});

document.getElementById('settlement-reset-btn').addEventListener('click', () => {
    document.getElementById('settlement-date').value = '';
    document.querySelectorAll('#settlement-partner-group .btn-toggle').forEach(b => b.classList.remove('active'));
    selectedSettlementPartner = '';
    document.getElementById('settlement-amount').value = '';
    document.getElementById('settlement-rows').innerHTML = '';
    resetSettlementPaste();
    document.getElementById('sales-unmatched-container').style.display = 'none';
    document.getElementById('sales-upload-area').style.display = '';
    document.getElementById('cj-auto-detail').style.display = 'none';
    toggleCjMode(false);
});

// ---- 판매현황 엑셀 업로드 ----
const salesUploadArea = document.getElementById('sales-upload-area');
const salesExcelFile = document.getElementById('sales-excel-file');

salesUploadArea.addEventListener('click', () => salesExcelFile.click());
salesExcelFile.addEventListener('change', () => {
    if (salesExcelFile.files.length > 0) { handleSalesExcel(salesExcelFile.files[0]); salesExcelFile.value = ''; }
});
salesUploadArea.addEventListener('dragover', (e) => { e.preventDefault(); salesUploadArea.classList.add('dragover'); });
salesUploadArea.addEventListener('dragleave', () => { salesUploadArea.classList.remove('dragover'); });
salesUploadArea.addEventListener('drop', (e) => {
    e.preventDefault(); salesUploadArea.classList.remove('dragover');
    if (e.dataTransfer.files.length > 0) {
        const file = e.dataTransfer.files[0];
        if (file.name.match(/\.(xls|xlsx)$/i)) handleSalesExcel(file);
    }
});

function handleSalesExcel(file) {
    if (!selectedSettlementPartner) { akmAlert('먼저 거래처를 선택해주세요.'); return; }
    const settlementDate = document.getElementById('settlement-date').value;
    if (!settlementDate) { akmAlert('먼저 날짜를 선택해주세요.'); return; }

    const reader = new FileReader();
    reader.onload = async (e) => {
        try {
            const data = new Uint8Array(e.target.result);
            const workbook = XLSX.read(data, { type: 'array' });
            const sheetName = workbook.SheetNames[0];
            const sheet = workbook.Sheets[sheetName];
            const jsonData = XLSX.utils.sheet_to_json(sheet, { header: 1 });

            if (jsonData.length === 0) return akmAlert('엑셀에 데이터가 없습니다.');

            // 헤더 행 탐색: 첫 번째 행부터 검사하여 품목명+수량 헤더가 있는 행을 찾음
            let headerRowIdx = 0;
            let nameCol = -1, qtyCol = -1;
            for (let r = 0; r < Math.min(jsonData.length, 10); r++) {
                const row = jsonData[r];
                if (!row) continue;
                const testHeader = row.map(h => String(h || '').trim().toLowerCase());
                let nc = -1, qc = -1;
                testHeader.forEach((h, i) => {
                    if (h.includes('옵션명') || h.includes('품목명') || h.includes('상품명') || h.includes('품목') || h.includes('옵션')) nc = i;
                    if (h.includes('수량') || h.includes('판매수량') || h.includes('주문수량') || h.includes('qty')) qc = i;
                });
                if (nc !== -1 && qc !== -1) { headerRowIdx = r; nameCol = nc; qtyCol = qc; break; }
            }
            // 헤더를 못 찾으면 첫 번째 행을 헤더로 간주
            if (nameCol === -1) {
                const header = jsonData[0].map(h => String(h || '').trim());
                header.forEach((h, i) => {
                    const lower = h.toLowerCase();
                    if (lower.includes('옵션명') || lower.includes('품목명') || lower.includes('상품명') || lower.includes('품목') || lower.includes('옵션')) nameCol = i;
                    if (lower.includes('수량') || lower.includes('판매수량') || lower.includes('주문수량') || lower.includes('qty')) qtyCol = i;
                });
            }
            if (nameCol === -1) nameCol = 0;
            if (qtyCol === -1) qtyCol = jsonData[0].length >= 2 ? jsonData[0].length - 1 : 1;
            console.log('[정산 엑셀] 헤더 행:', headerRowIdx, '품목 열:', nameCol, '수량 열:', qtyCol);

            const salesItems = [];
            for (let i = headerRowIdx + 1; i < jsonData.length; i++) {
                const row = jsonData[i];
                if (!row || row.length === 0) continue;
                const name = String(row[nameCol] || '').trim();
                const qty = parseInt(String(row[qtyCol] || '0').replace(/[,\s]/g, ''), 10) || 0;
                // 헤더 행이 중간에 반복되면 건너뛰기 (데이터 중복 방지)
                const nameLower = name.toLowerCase();
                if (nameLower.includes('옵션명') || nameLower.includes('품목명') || nameLower.includes('상품명') || nameLower === '품목' || nameLower === '옵션' || nameLower === '상품명') continue;
                if (name && qty > 0) { salesItems.push({ name, qty }); console.log(`[정산 엑셀] 행${i}: "${name}" → ${qty}개`); }
            }

            if (salesItems.length === 0) { akmAlert('엑셀에서 품목/수량 데이터를 찾을 수 없습니다.'); return; }
            console.log('[정산 엑셀] 파싱된 품목 수:', salesItems.length, '총 수량:', salesItems.reduce((s, i) => s + i.qty, 0));

            const pricingItems = await getPricingForDate(selectedSettlementPartner, settlementDate);
            if (pricingItems.length === 0) {
                akmAlert('해당 날짜(' + settlementDate + ') / 거래처(' + selectedSettlementPartner + ')의 품목별 금액이 등록되지 않았습니다.\n먼저 품목별 금액에서 단가를 등록해주세요.');
                return;
            }

            // DB 매핑 조회
            let mappings = [];
            try { mappings = await api(`/api/product-mappings?partner=${selectedSettlementPartner}`); } catch(e) {}
            const mappingMap = {};
            mappings.forEach(m => { mappingMap[m.sales_name] = m.pricing_name; });

            // 현재 pricing items를 전역에 저장 (매칭 기억하기에서 사용)
            window._currentPricingItems = pricingItems;

            const matched = [], unmatched = [];
            for (const item of salesItems) {
                // 1차: DB 매핑 확인
                if (mappingMap[item.name]) {
                    const p = pricingItems.find(pi => pi.name === mappingMap[item.name]);
                    if (p) { matched.push({ pricingName: p.name, price: p.price, qty: item.qty, originalName: item.name }); continue; }
                }
                // 2차: 키워드 매칭
                const result = matchSalesToPricing(item.name, pricingItems);
                if (result) { matched.push({ pricingName: result.name, price: result.price, qty: item.qty, originalName: item.name }); continue; }
                // 미매칭
                unmatched.push(item);
            }

            const grouped = {};
            for (const item of matched) {
                const key = item.pricingName;
                if (!grouped[key]) grouped[key] = { name: item.pricingName, price: item.price, qty: 0 };
                grouped[key].qty += item.qty;
            }
            const groupedList = Object.values(grouped).sort((a, b) => a.name.localeCompare(b.name, 'ko'));
            console.log('[정산 엑셀] 매칭 성공:', matched.length, '실패:', unmatched.length);
            console.log('[정산 엑셀] 그룹핑 결과:', groupedList.map(g => `${g.name} (${g.qty})`).join(', '));

            document.getElementById('settlement-rows').innerHTML = '';
            for (const item of groupedList) addSettlementRow(item.name, item.price, item.qty);
            for (const item of unmatched) addSettlementRow(item.name, 0, item.qty);

            if (groupedList.length > 0 || unmatched.length > 0) { showSettlementRows(); updateSettlementTotal(); }

            const unmatchedContainer = document.getElementById('sales-unmatched-container');
            if (unmatched.length > 0) {
                const optionsHtml = pricingItems.map(p =>
                    '<option value="' + p.name.replace(/"/g, '&quot;') + '">' + p.name + ' (' + p.price.toLocaleString() + '원)</option>'
                ).join('');
                document.getElementById('sales-unmatched-list').innerHTML = unmatched.map(item =>
                    '<div class="ocr-unmatched-item">' +
                    '<span class="unmatched-name" title="' + item.name.replace(/"/g, '&quot;') + '">' + item.name + '</span>' +
                    '<span class="unmatched-qty">' + item.qty + '개</span>' +
                    '<select class="unmatched-select" data-sales-name="' + item.name.replace(/"/g, '&quot;') + '" data-qty="' + item.qty + '">' +
                    '<option value="">-- 품목 선택 --</option>' + optionsHtml + '</select></div>'
                ).join('');
                unmatchedContainer.style.display = 'block';
            } else { unmatchedContainer.style.display = 'none'; }

            let msg = '=== 매칭 결과 ===\n매칭 성공: ' + matched.length + '개 품목 / 실패: ' + unmatched.length + '개\n';
            if (groupedList.length > 0) { msg += '\n[매칭 성공 (그룹핑)]\n'; groupedList.forEach(g => { msg += '  ' + g.name + ' (' + g.price.toLocaleString() + '원 x ' + g.qty + ')\n'; }); }
            if (unmatched.length > 0) { msg += '\n[매칭 실패 - 드롭다운에서 수동 선택 가능]\n'; unmatched.forEach(u => { msg += '  ' + u.name + '\n'; }); }
            akmAlert(msg);
        } catch (err) {
            akmAlert('엑셀 파일을 읽는데 실패했습니다: ' + err.message);
            console.error('Sales Excel Error:', err);
        }
    };
    reader.readAsArrayBuffer(file);
}

// 품목명에서 과일명/용도/중량 3가지 특징 추출
function extractFeatures(text) {
    const t = (text || '');

    // 재배방식/접두사 추출 (노지, 하우스, 비가림, 블러드 등)
    let growType = '';
    if (/노지/.test(t)) growType = '노지';
    else if (/하우스/.test(t)) growType = '하우스';
    else if (/비가림/.test(t)) growType = '비가림';
    else if (/블러드/.test(t)) growType = '블러드';

    // 과일명 추출 (3종세트 우선, 접두사 포함 품목은 접두사+과일명)
    let fruit = null;
    if (/3종세트/.test(t)) fruit = '3종세트';
    else if (/2종세트/.test(t)) fruit = '2종세트';
    else if (/블러드오렌지|블러드/.test(t)) fruit = '블러드오렌지';
    else if (/비가림|감귤/.test(t)) fruit = '비가림귤';
    else if (/수라향/.test(t)) fruit = '수라향';
    else if (/자몽/.test(t)) fruit = '자몽';
    else if (/천혜향/.test(t)) fruit = '천혜향';
    else if (/레드향/.test(t)) fruit = '레드향';
    else if (/한라봉/.test(t)) fruit = '한라봉';
    else if (/레몬/.test(t)) fruit = '레몬';
    else if (/카라향/.test(t)) fruit = '카라향';
    else if (/하귤/.test(t)) fruit = '하귤';

    // 용도/등급 추출
    let grade = null;
    if (/프리미엄\s*로얄/.test(t)) grade = '선물용';
    else if (/로얄과/.test(t)) grade = '로얄과';
    else if (/소과/.test(t)) grade = '소과';
    else if (/중대과/.test(t)) grade = '중대과';
    else if (/못난이/.test(t)) grade = '못난이';
    else if (/선물용/.test(t)) grade = '선물용';
    else if (/프리미엄/.test(t)) grade = '선물용';
    else if (/가정용/.test(t)) grade = '가정용';

    // 꼬마 여부 추출
    let size = '';
    if (/꼬마/.test(t)) size = '꼬마';

    // 중량 추출 (소수점 포함: 2.5kg, 4.5kg 등)
    let weight = null;
    const wMatch = t.match(/(\d+(?:\.\d+)?)\s*kg/i);
    if (wMatch) weight = wMatch[1] + 'kg';

    return { fruit, grade, weight, growType, size };
}

function matchSalesToPricing(salesName, pricingItems) {
    // 1차: 정확한 이름 매칭
    for (const p of pricingItems) { if (p.name === salesName) return p; }

    // 2차: 특징 기반 매칭 (과일명 + 재배방식 + 용도 + 중량)
    const sf = extractFeatures(salesName);
    if (!sf.fruit) return null;

    let bestMatch = null, bestScore = 0;
    for (const p of pricingItems) {
        const pf = extractFeatures(p.name);
        if (!pf.fruit || sf.fruit !== pf.fruit) continue;

        let score = 1; // 과일명 일치
        let mismatch = false;

        // 꼬마 여부(size): 불일치 시 절대 매칭 안됨
        if (sf.size !== pf.size) mismatch = true;
        if (sf.size && pf.size && sf.size === pf.size) score += 3;

        // 재배방식(growType): 불일치 시 절대 매칭 안됨
        if (sf.growType || pf.growType) {
            if (sf.growType === pf.growType) score += 3;
            else mismatch = true;
        }

        // 중량: 둘 다 있으면 일치해야 함
        if (sf.weight && pf.weight) {
            if (sf.weight === pf.weight) score += 2;
            else mismatch = true;
        }

        // 등급: 둘 다 있으면 일치해야 함
        if (sf.grade && pf.grade) {
            if (sf.grade === pf.grade) score += 2;
            else mismatch = true;
        }

        if (mismatch) continue;
        if (score > bestScore) { bestScore = score; bestMatch = p; }
    }

    return bestMatch;
}

async function getPricingForDate(partner, dateStr) {
    // 서버에서 SQL로 직접 날짜 기간 필터링 (timezone 문제 방지)
    const applicable = await api(`/api/pricing/for-date?partner=${encodeURIComponent(partner)}&date=${dateStr}`);

    if (applicable.length > 0) {
        console.log(`[정산 매칭] 정산날짜: ${dateStr}, 매칭된 pricing 기간: ${applicable[0].startDate} ~ ${applicable[0].endDate}, 품목 수: ${applicable.reduce((sum, p) => sum + (p.items || []).length, 0)}`);
    } else {
        console.log(`[정산 매칭] 정산날짜: ${dateStr}, 거래처: ${partner} - 매칭되는 pricing 없음`);
    }

    if (applicable.length === 0) return [];
    const itemMap = {};
    applicable.sort((a, b) => a.id - b.id);
    applicable.forEach(p => { (p.items || []).forEach(item => { itemMap[item.name] = item.price; }); });
    const result = Object.entries(itemMap).map(([name, price]) => ({ name, price }));
    console.log(`[정산 매칭] 사용 가능한 품목:`, result.map(r => r.name).join(', '));
    return result;
}

function showSettlementRows() {
    document.getElementById('settlement-rows-header').style.display = 'flex';
    document.getElementById('settlement-add-row').style.display = '';
}
function resetSettlementPaste() {
    document.getElementById('settlement-rows-header').style.display = 'none';
    document.getElementById('settlement-add-row').style.display = 'none';
}

document.getElementById('settlement-add-row').addEventListener('click', () => addSettlementRow());

// 매칭 기억하기 버튼
document.getElementById('save-mappings-btn').addEventListener('click', async () => {
    const selects = document.querySelectorAll('.unmatched-select');
    let savedCount = 0;
    const pricingItems = window._currentPricingItems || [];

    for (const sel of selects) {
        if (!sel.value) continue;
        const salesName = sel.dataset.salesName;
        const qty = Number(sel.dataset.qty) || 1;

        try {
            await api('/api/product-mappings', 'POST', {
                salesName, pricingName: sel.value, partner: selectedSettlementPartner
            });
            savedCount++;

            // 정산 행에서 해당 미매칭 항목 찾아 가격 업데이트
            const price = pricingItems.find(p => p.name === sel.value)?.price || 0;
            const rows = document.querySelectorAll('#settlement-rows .settlement-row');
            for (const row of rows) {
                const nameInput = row.querySelector('.s-item-name');
                if (nameInput && nameInput.value === salesName) {
                    nameInput.value = sel.value;
                    row.querySelector('.s-item-price').value = price;
                    const q = Number(row.querySelector('.s-item-qty').value) || 0;
                    row.querySelector('.s-item-subtotal').textContent = (price * q).toLocaleString() + ' 원';
                    break;
                }
            }
        } catch (err) {
            console.error('매핑 저장 실패:', err);
        }
    }

    if (savedCount > 0) {
        updateSettlementTotal();
        document.getElementById('sales-unmatched-container').style.display = 'none';
        akmAlert(savedCount + '개 매칭이 저장되었습니다. 다음부터 자동 매칭됩니다.');
    } else {
        akmAlert('매칭할 품목을 드롭다운에서 선택해주세요.');
    }
});

function addSettlementRow(name, price, qty) {
    name = name || ''; price = price || ''; qty = qty || 1;
    const subtotal = (Number(price) || 0) * (Number(qty) || 0);
    const container = document.getElementById('settlement-rows');
    const div = document.createElement('div');
    div.className = 'settlement-row';
    div.innerHTML = `
        <input type="text" placeholder="품목명" class="s-item-name" value="${name}">
        <input type="number" placeholder="단가" class="s-item-price" value="${price}">
        <input type="number" placeholder="수량" class="s-item-qty" value="${qty}">
        <span class="s-item-subtotal">${subtotal.toLocaleString()} 원</span>
        <button class="btn-remove-row" onclick="removeSettlementRow(this)">×</button>
    `;
    container.appendChild(div);
    showSettlementRows();
    const priceInput = div.querySelector('.s-item-price');
    const qtyInput = div.querySelector('.s-item-qty');
    const calc = () => {
        const p = Number(priceInput.value) || 0;
        const q = Number(qtyInput.value) || 0;
        div.querySelector('.s-item-subtotal').textContent = `${(p * q).toLocaleString()} 원`;
        updateSettlementTotal();
    };
    priceInput.addEventListener('input', calc);
    qtyInput.addEventListener('input', calc);
}

window.removeSettlementRow = function(btn) { btn.closest('.settlement-row').remove(); updateSettlementTotal(); };

function updateSettlementTotal() {
    let total = 0;
    document.querySelectorAll('#settlement-rows .settlement-row').forEach(row => {
        total += (Number(row.querySelector('.s-item-price').value) || 0) * (Number(row.querySelector('.s-item-qty').value) || 0);
    });
    document.getElementById('settlement-amount').value = total;
}

document.getElementById('settlement-month-filter').addEventListener('change', () => { renderSettlementList().catch(console.error); });

document.getElementById('settlement-save').addEventListener('click', async () => {
    try {
        const date = document.getElementById('settlement-date').value;
        if (!date) return akmAlert('날짜를 선택해주세요.');
        if (!selectedSettlementPartner) return akmAlert('거래처를 선택해주세요.');

        let items = [], amount = 0;
        if (selectedSettlementPartner === 'CJ대한통운') {
            const parcelQty = Number(document.getElementById('cj-parcel-qty').value) || 0;
            if (parcelQty <= 0) return akmAlert('택배수량을 입력해주세요.');
            amount = parcelQty * 3100;
            items = [{ name: 'CJ택배', price: 3100, qty: parcelQty, subtotal: amount }];
        } else {
            document.querySelectorAll('#settlement-rows .settlement-row').forEach(row => {
                const name = row.querySelector('.s-item-name').value.trim();
                const price = Number(row.querySelector('.s-item-price').value) || 0;
                const qty = Number(row.querySelector('.s-item-qty').value) || 0;
                if (name) items.push({ name, price, qty, subtotal: price * qty });
            });
            amount = Number(document.getElementById('settlement-amount').value) || 0;
        }

        // 같은 날짜+거래처 중복 저장 방지 확인
        if (settlementsCache && settlementsCache.length > 0) {
            const duplicate = settlementsCache.find(s => s.date === date && s.partner === selectedSettlementPartner);
            if (duplicate) {
                if (!confirm(`⚠️ ${date} ${selectedSettlementPartner} 정산이 이미 존재합니다.\n중복 저장하시겠습니까?`)) return;
            }
        }

        await api('/api/settlements', 'POST', { date, partner: selectedSettlementPartner, amount, items });

        selectedSettlementPartner = null;
        document.getElementById('settlement-amount').value = '';
        document.querySelectorAll('#settlement-partner-group .btn-toggle').forEach(b => b.classList.remove('active'));
        document.getElementById('settlement-rows').innerHTML = '';
        resetSettlementPaste();
        document.getElementById('cj-auto-detail').style.display = 'none';
        toggleCjMode(false);
        await renderSettlementList();
        await renderSettlementCalendar();
        akmAlert('저장되었습니다.');
    } catch (err) { akmAlert('저장 실패: ' + err.message); }
});

async function renderSettlementList() {
    const monthVal = document.getElementById('settlement-month-filter').value;
    const url = monthVal ? `/api/settlements?month=${monthVal}` : '/api/settlements';
    const data = await api(url);
    settlementsCache = data;

    const tbody = document.getElementById('settlement-list');
    let totalAmount = 0;

    if (data.length === 0) {
        tbody.innerHTML = '<tr class="empty-row"><td colspan="4">데이터가 없습니다.</td></tr>';
    } else {
        tbody.innerHTML = data.map(item => {
            totalAmount += (item.amount || 0);
            const fromPricingBadge = item.fromPricing ? '<span class="badge-pricing">품목별금액</span>' : '';
            const paidBadge = item.isPaid ? '<span class="badge-paid">✅</span>' : '<span class="badge-unpaid">☐</span>';
            return `<tr>
                <td>${item.date}</td>
                <td>${item.partner} ${fromPricingBadge}${settlePaidDiffNote(item)}</td>
                <td>${(item.amount || 0).toLocaleString()} 원 ${paidBadge}</td>
                <td>
                    ${item.items && item.items.length > 0 ? `<button class="btn-view-items" onclick="viewSettlementItems(${item.id})">상세</button>` : ''}
                    <button class="btn-danger" onclick="deleteSettlement(${item.id})">삭제</button>
                </td>
            </tr>`;
        }).join('');
    }
    document.getElementById('settlement-total-amount').innerHTML = `<strong>${totalAmount.toLocaleString()} 원</strong>`;
}

window.deleteSettlement = async function(id) {
    if (!confirm('삭제하시겠습니까?')) return;
    try { await api(`/api/settlements/${id}`, 'DELETE'); await renderSettlementList(); await renderSettlementCalendar(); } catch (err) { akmAlert('삭제 실패: ' + err.message); }
};

window.viewSettlementItems = function(id) {
    const item = settlementsCache.find(d => d.id === id);
    if (!item || !item.items || item.items.length === 0) return;

    let isEditMode = false;
    const originalItems = JSON.parse(JSON.stringify(item.items));
    let editItems = JSON.parse(JSON.stringify(item.items));

    function renderModal(overlay) {
        const displayItems = isEditMode ? editItems : item.items;
        const rows = displayItems.map((i, idx) => {
            const price = i.price || 0;
            const qty = i.qty || 1;
            const subtotal = price * qty;
            if (isEditMode) {
                return `<tr>
                    <td>${i.name}</td>
                    <td style="text-align:right">${price.toLocaleString()} 원</td>
                    <td style="text-align:center"><input type="number" class="settlement-qty-input" data-idx="${idx}" value="${qty}" min="0" style="width:70px;text-align:center;padding:4px 6px;border:1px solid #4F46E5;border-radius:4px;font-size:14px;"></td>
                    <td style="text-align:right" class="settlement-subtotal" data-idx="${idx}">${subtotal.toLocaleString()} 원</td>
                </tr>`;
            }
            return `<tr><td>${i.name}</td><td style="text-align:right">${price.toLocaleString()} 원</td><td style="text-align:center">${qty}</td><td style="text-align:right">${(i.subtotal || price).toLocaleString()} 원</td></tr>`;
        }).join('');

        const total = displayItems.reduce((sum, i) => sum + (i.price || 0) * (i.qty || 1), 0);
        const totalQty = displayItems.reduce((sum, i) => sum + (Number(i.qty) || 1), 0);

        const editBtn = isEditMode
            ? `<div style="display:flex;gap:8px;justify-content:center;margin-top:16px;">
                <button class="btn-primary" id="settlement-save-btn" style="padding:8px 24px;">저장</button>
                <button class="btn-secondary" id="settlement-cancel-btn" style="padding:8px 24px;">취소</button>
               </div>`
            : `<div style="display:flex;gap:8px;justify-content:center;margin-top:16px;">
                <button class="btn-secondary" id="settlement-edit-btn" style="padding:8px 24px;">수정</button>
                <button class="btn-secondary" id="settlement-close-btn" style="padding:8px 24px;">닫기</button>
               </div>`;

        overlay.querySelector('.modal').innerHTML = `
            <button class="modal-close" id="settlement-x-btn">×</button>
            <h3>${item.date} - ${item.partner} 상세${isEditMode ? ' <span style="color:#4F46E5;font-size:14px;">[수정모드]</span>' : ''}</h3>
            <table class="data-table">
                <thead><tr><th>품목명</th><th style="text-align:right">단가</th><th style="text-align:center">수량</th><th style="text-align:right">소계</th></tr></thead>
                <tbody>${rows}</tbody>
                <tfoot><tr><td colspan="2"><strong>합계</strong></td><td style="text-align:center" id="settlement-total-qty"><strong>${totalQty.toLocaleString()}</strong></td><td style="text-align:right" id="settlement-total"><strong>${total.toLocaleString()} 원</strong></td></tr></tfoot>
            </table>
            ${editBtn}
        `;

        // 버튼 이벤트 바인딩
        const xBtnEl = overlay.querySelector('#settlement-x-btn');
        if (xBtnEl) {
            xBtnEl.addEventListener('click', () => { restoreAndClose(overlay); });
        }
        const editBtnEl = overlay.querySelector('#settlement-edit-btn');
        if (editBtnEl) {
            editBtnEl.addEventListener('click', () => { editItems = JSON.parse(JSON.stringify(item.items)); isEditMode = true; renderModal(overlay); });
        }
        const closeBtnEl = overlay.querySelector('#settlement-close-btn');
        if (closeBtnEl) {
            closeBtnEl.addEventListener('click', () => { restoreAndClose(overlay); });
        }
        const cancelBtnEl = overlay.querySelector('#settlement-cancel-btn');
        if (cancelBtnEl) {
            cancelBtnEl.addEventListener('click', () => {
                editItems = JSON.parse(JSON.stringify(originalItems));
                isEditMode = false;
                renderModal(overlay);
            });
        }
        const saveBtnEl = overlay.querySelector('#settlement-save-btn');
        if (saveBtnEl) {
            saveBtnEl.addEventListener('click', async () => {
                const newTotal = editItems.reduce((sum, i) => sum + (i.price || 0) * (i.qty || 1), 0);
                const updatedItems = editItems.map(i => ({ ...i, subtotal: (i.price || 0) * (i.qty || 1) }));
                try {
                    await api(`/api/settlements/${id}/items`, 'PUT', { items: updatedItems, amount: newTotal });
                    item.items = updatedItems;
                    item.amount = newTotal;
                    isEditMode = false;
                    renderModal(overlay);
                    showToast('수정 완료');
                    await renderSettlementList();
                    await renderSettlementCalendar();
                } catch (err) {
                    akmAlert('수정 실패: ' + (err.message || err));
                }
            });
        }

        // 수량 input 실시간 계산 (editItems 임시 배열만 수정, 원본은 저장 시에만 변경)
        overlay.querySelectorAll('.settlement-qty-input').forEach(input => {
            input.addEventListener('input', () => {
                const idx = parseInt(input.dataset.idx);
                const newQty = parseInt(input.value) || 0;
                editItems[idx].qty = newQty;
                const subtotal = (editItems[idx].price || 0) * newQty;
                overlay.querySelector(`.settlement-subtotal[data-idx="${idx}"]`).textContent = subtotal.toLocaleString() + ' 원';
                const total = editItems.reduce((sum, i) => sum + (i.price || 0) * (i.qty || 1), 0);
                overlay.querySelector('#settlement-total').innerHTML = `<strong>${total.toLocaleString()} 원</strong>`;
                const liveQty = editItems.reduce((sum, i) => sum + (Number(i.qty) || 1), 0);
                const qtyEl = overlay.querySelector('#settlement-total-qty');
                if (qtyEl) qtyEl.innerHTML = `<strong>${liveQty.toLocaleString()}</strong>`;
            });
        });
    }

    // 모달 닫힐 때 원본 복원하는 함수
    function restoreAndClose(overlay) {
        item.items = JSON.parse(JSON.stringify(originalItems));
        overlay.remove();
    }

    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay';
    overlay.innerHTML = '<div class="modal"></div>';
    overlay.addEventListener('click', (e) => { if (e.target === overlay) restoreAndClose(overlay); });
    document.body.appendChild(overlay);
    renderModal(overlay);
};

// =============================================
// 품목별 금액 (기존 기능 유지)
// =============================================
let selectedPricingPartner = null;

const startOfWeek = new Date();
const dayOfWeek = startOfWeek.getDay();
const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
startOfWeek.setDate(startOfWeek.getDate() + diffToMonday);
const endOfWeek = new Date(startOfWeek);
endOfWeek.setDate(endOfWeek.getDate() + 6);

document.getElementById('pricing-start-date').value = formatDate(startOfWeek);
document.getElementById('pricing-end-date').value = formatDate(endOfWeek);

document.getElementById('pricing-partner-group').addEventListener('click', (e) => {
    const btn = e.target.closest('.btn-toggle');
    if (!btn) return;
    document.querySelectorAll('#pricing-partner-group .btn-toggle').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    selectedPricingPartner = btn.dataset.value;
});

const pricingPasteArea = document.getElementById('pricing-paste-area');
const pricingExcelInput = document.getElementById('pricing-excel-file');

pricingPasteArea.addEventListener('click', () => pricingExcelInput.click());
pricingExcelInput.addEventListener('change', () => { if (pricingExcelInput.files.length > 0) { parsePricingExcel(pricingExcelInput.files[0]); pricingExcelInput.value = ''; } });
pricingPasteArea.addEventListener('dragover', (e) => { e.preventDefault(); pricingPasteArea.classList.add('dragover'); });
pricingPasteArea.addEventListener('dragleave', () => { pricingPasteArea.classList.remove('dragover'); });
pricingPasteArea.addEventListener('drop', (e) => {
    e.preventDefault(); pricingPasteArea.classList.remove('dragover');
    if (e.dataTransfer.files.length > 0) { const file = e.dataTransfer.files[0]; if (file.name.match(/\.(xls|xlsx)$/i)) { parsePricingExcel(file); return; } }
    const text = e.dataTransfer.getData('text'); if (text) parsePricingText(text);
});
pricingPasteArea.addEventListener('paste', (e) => { e.preventDefault(); const text = e.clipboardData.getData('text'); if (text) parsePricingText(text); });
document.getElementById('page-pricing').addEventListener('paste', (e) => {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
    e.preventDefault(); const text = e.clipboardData.getData('text'); if (text) parsePricingText(text);
});

function parsePricingExcel(file) {
    const reader = new FileReader();
    reader.onload = (e) => {
        try {
            const data = new Uint8Array(e.target.result);
            const workbook = XLSX.read(data, { type: 'array' });
            const sheet = workbook.Sheets[workbook.SheetNames[0]];
            const jsonData = XLSX.utils.sheet_to_json(sheet, { header: 1 });
            if (jsonData.length === 0) return akmAlert('엑셀에 데이터가 없습니다.');

            const header = jsonData[0].map(h => String(h || '').trim());
            let nameCol = -1, priceCol = -1;
            header.forEach((h, i) => {
                const lower = h.toLowerCase();
                if (lower.includes('옵션명') || lower.includes('품목명') || lower.includes('상품명') || lower.includes('품목')) nameCol = i;
                if (lower.includes('단가') || lower.includes('가격') || lower.includes('금액')) priceCol = i;
            });
            if (nameCol === -1) nameCol = 0;
            if (priceCol === -1) priceCol = header.length >= 2 ? 1 : -1;

            document.getElementById('pricing-rows').innerHTML = '';
            const inheritMap = getInheritedBoxTypeMap();
            for (let i = 1; i < jsonData.length; i++) {
                const row = jsonData[i]; if (!row || row.length === 0) continue;
                const name = String(row[nameCol] || '').trim();
                let price = 0;
                if (priceCol >= 0 && row[priceCol] != null) price = Number(String(row[priceCol]).replace(/[,원\s]/g, '')) || 0;
                if (name) addPricingRow(name, price, inheritMap[name]);
            }
            showPricingRows();
        } catch (err) { akmAlert('엑셀 파일을 읽는데 실패했습니다: ' + err.message); }
    };
    reader.readAsArrayBuffer(file);
}

function parsePricingText(text) {
    const lines = text.trim().split('\n').filter(l => l.trim());
    if (lines.length === 0) return;
    document.getElementById('pricing-rows').innerHTML = '';
    const inheritMap = getInheritedBoxTypeMap();
    lines.forEach(line => {
        const parts = line.split(/\t/).map(s => s.trim()).filter(s => s);
        let name = '', price = 0;
        if (parts.length >= 2) { price = Number(parts[parts.length - 1].replace(/[,원\s]/g, '')) || 0; name = parts.slice(0, parts.length - 1).join(' '); }
        else { const match = line.match(/^(.+?)\s{2,}([\d,]+)/); if (match) { name = match[1].trim(); price = Number(match[2].replace(/,/g, '')) || 0; } else { name = line.trim(); } }
        if (name && !name.match(/^(옵션명|품목명|상품명|단가|가격)$/)) addPricingRow(name, price, inheritMap[name]);
    });
    showPricingRows();
}

function showPricingRows() { document.getElementById('pricing-rows-header').style.display = 'flex'; document.getElementById('pricing-add-row').style.display = ''; document.getElementById('pricing-paste-area').style.display = 'none'; }
function resetPricingPaste() { document.getElementById('pricing-rows-header').style.display = 'none'; document.getElementById('pricing-add-row').style.display = 'none'; document.getElementById('pricing-paste-area').style.display = ''; }

document.getElementById('pricing-add-row').addEventListener('click', () => addPricingRow());

// 품목별 금액 초기화 버튼
document.getElementById('pricing-reset-btn').addEventListener('click', () => {
    selectedPricingPartner = null;
    document.querySelectorAll('#pricing-partner-group .btn-toggle').forEach(b => b.classList.remove('active'));
    document.getElementById('pricing-rows').innerHTML = '';
    resetPricingPaste();
    // 날짜를 현재 주로 리셋
    const sow = new Date();
    const dow2 = sow.getDay();
    const diff2 = dow2 === 0 ? -6 : 1 - dow2;
    sow.setDate(sow.getDate() + diff2);
    const eow = new Date(sow);
    eow.setDate(eow.getDate() + 6);
    document.getElementById('pricing-start-date').value = formatDate(sow);
    document.getElementById('pricing-end-date').value = formatDate(eow);
});

// 박스 옵션 (값은 box_inventory.product_name과 정확히 일치 — 추후 차감 매칭용)
const BOX_OPTIONS = [
    { value: '해당없음', label: '해당없음' },
    { value: '귤 박스 3kg', label: '귤박스 3kg' },
    { value: '귤 박스 5kg', label: '귤박스 5kg' },
    { value: '귤 박스 10kg', label: '귤박스 10kg' },
    { value: '만감 박스 3kg', label: '만감박스 3kg' },
    { value: '만감 박스 5kg', label: '만감박스 5kg' },
    { value: '만감 박스 10kg', label: '만감박스 10kg' },
    { value: '선물용 박스 3kg', label: '선물용박스 3kg' },   /* #420(대표 8/31): 선물용 2종 추가 — 값은 box_inventory.product_name과 일치 */
    { value: '선물용 박스 5kg', label: '선물용박스 5kg' }
];
let _pricingRowUid = 0;

// 엑셀/붙여넣기로 단가표를 채울 때, 같은 거래처의 가장 최근 단가표에서
// 품목명이 일치하는 boxType(박스 매핑)을 자동 상속한다.
// (매주 새 표를 만들 때 박스 라디오를 수동 재설정하다 빠뜨리는 실수 방지)
function getInheritedBoxTypeMap() {
    if (!selectedPricingPartner || !Array.isArray(pricingCache)) return {};
    // 박스 매핑이 하나라도 있는 같은 거래처 단가표만 후보 (매핑이 텅 빈 표는 기준에서 제외)
    const same = pricingCache.filter(p => p.partner === selectedPricingPartner
        && (p.items || []).some(it => it.boxType && it.boxType !== '해당없음'));
    if (same.length === 0) return {};
    // 종료일 최신 → 동일 시 id 최신 순으로 가장 최근 표 선택
    same.sort((a, b) => {
        const ae = a.endDate || '', be = b.endDate || '';
        if (ae !== be) return ae < be ? 1 : -1;
        return (b.id || 0) - (a.id || 0);
    });
    const map = {};
    (same[0].items || []).forEach(it => {
        if (it.boxType && it.boxType !== '해당없음') map[it.name] = it.boxType;
    });
    return map;
}

// #1383 택배비를 세는 박스 수 = 택배예외 줄(이름이 「 [글자]」로 끝남 = 택배비 포함 단가)을 뺀 수량 합 · 그런 줄이 없으면 종전 합과 같음(서버 ship-except.js cjQty 와 같은 규칙)
function cjBoxQty(items) { return (items || []).reduce((sum, item) => sum + (item && /\s\[[^\[\]]{1,10}\]$/.test(String(item.name || '')) ? 0 : ((item && item.qty) || 0)), 0); }
function addPricingRow(name, price, boxType) {
    name = name || ''; price = price || ''; boxType = boxType || '해당없음';
    const container = document.getElementById('pricing-rows');
    const div = document.createElement('div');
    div.className = 'pricing-row pricing-row-v2';
    const uid = ++_pricingRowUid;
    const boxHtml = BOX_OPTIONS.map(o =>
        `<label class="pricing-box-opt"><input type="radio" name="pricing-box-${uid}" value="${o.value}" ${o.value === boxType ? 'checked' : ''}><span>${o.label}</span></label>`
    ).join('');
    div.innerHTML = `
        <div class="pricing-row-main">
            <input type="text" placeholder="품목명" class="pricing-item-name" value="${name}">
            <input type="number" placeholder="단가 (원)" class="pricing-item-price" value="${price}">
            <button class="btn-remove-row" onclick="removePricingRow(this)">×</button>
        </div>
        <div class="pricing-row-box-line">
            <span class="pricing-box-label">📦 박스:</span>
            ${boxHtml}
        </div>
    `;
    container.appendChild(div);
    showPricingRows();
}
window.removePricingRow = function(btn) { btn.closest('.pricing-row').remove(); };

document.getElementById('pricing-save').addEventListener('click', async () => {
    try {
        const startDate = document.getElementById('pricing-start-date').value;
        const endDate = document.getElementById('pricing-end-date').value;
        if (!startDate || !endDate) return akmAlert('기간을 선택해주세요.');
        if (!selectedPricingPartner) return akmAlert('거래처를 선택해주세요.');

        const rows = [];
        document.querySelectorAll('#pricing-rows .pricing-row').forEach(row => {
            const name = row.querySelector('.pricing-item-name').value.trim();
            const price = row.querySelector('.pricing-item-price').value;
            const boxChecked = row.querySelector('input[type="radio"]:checked');
            const boxType = boxChecked ? boxChecked.value : '해당없음';
            if (name) rows.push({ name, price: Number(price) || 0, boxType });
        });
        if (rows.length === 0) return akmAlert('품목을 입력해주세요.');

        await api('/api/pricing', 'POST', { startDate, endDate, partner: selectedPricingPartner, items: rows });

        selectedPricingPartner = null;
        document.querySelectorAll('#pricing-partner-group .btn-toggle').forEach(b => b.classList.remove('active'));
        document.getElementById('pricing-rows').innerHTML = '';
        resetPricingPaste();
        await renderPricingList();
        akmAlert('저장되었습니다.');
    } catch (err) { akmAlert('저장 실패: ' + err.message); }
});

// 박스 표시용 짧은 라벨 + 색상
function pricingBoxBadge(boxType) {
    if (!boxType || boxType === '해당없음') return '<span style="color:#9ca3af;font-size:12px;white-space:nowrap;">해당없음</span>';
    const opt = BOX_OPTIONS.find(o => o.value === boxType);
    const label = opt ? opt.label : boxType;
    // 귤박스=주황, 만감박스=초록, 선물용=보라 톤 (#420)
    const isGyul = boxType.indexOf('귤') === 0;
    const isGift = boxType.indexOf('선물') === 0;
    const bg = isGyul ? '#FFF3E0' : (isGift ? '#EDE7F6' : '#E8F5E9');
    const color = isGyul ? '#E65100' : (isGift ? '#4527A0' : '#2E7D32');
    return `<span style="background:${bg};color:${color};padding:2px 8px;border-radius:10px;font-size:12px;font-weight:600;white-space:nowrap;">📦 ${label}</span>`;
}

async function renderPricingList() {
    const data = await api('/api/pricing');
    pricingCache = data;
    const tbody = document.getElementById('pricing-list');

    if (data.length === 0) {
        tbody.innerHTML = '<tr class="empty-row"><td colspan="5">설정된 금액이 없습니다.</td></tr>';
    } else {
        let rows = '';
        data.forEach(item => {
            const items = item.items || [];
            if (items.length === 0) {
                rows += `<tr><td>${item.startDate} ~ ${item.endDate}</td><td>${item.partner}</td><td>-</td><td>-</td><td>-</td></tr>`;
            } else {
                const colorClass = item.partner === '대성(시온)' ? 'pricing-daesung' : (item.partner === '효돈농협' ? 'pricing-hyodon' : 'pricing-aewol');
                items.forEach((it, idx) => {
                    rows += `<tr class="${colorClass}">
                        ${idx === 0 ? `<td rowspan="${items.length}">${item.startDate} ~ ${item.endDate}<br><button class="btn-outline" style="margin-top:6px" onclick="editPricing(${item.id})">✏️ 수정</button><br><button class="btn-danger" style="margin-top:6px" onclick="deletePricing(${item.id})">삭제</button></td>` : ''}
                        ${idx === 0 ? `<td rowspan="${items.length}">${item.partner}</td>` : ''}
                        <td>${it.name}</td>
                        <td style="white-space:nowrap;">${(it.price || 0).toLocaleString()} 원</td>
                        <td style="white-space:nowrap;">${pricingBoxBadge(it.boxType)}</td>
                    </tr>`;
                });
                if (Array.isArray(item.exItems) && item.exItems.length) rows += `<tr class="${colorClass} pricing-ex"><td colspan="5" style="font-size:13px;"><strong>택배예외(${aoEsc(item.exLabel || '예외')}) 단가</strong> · ${item.exItems.map(x => `${aoEsc(String(x.name || '').split(' - ').pop())} ${(Number(x.price) || 0).toLocaleString()}원`).join(' · ')} <span style="color:var(--text-mid);">— 택배비 포함 · 최종발주 「택배예외수량」으로 나간 박스에만 · 고치기는 총괄·에이전트 오피스에</span></td></tr>`;   // #1383 읽기 줄(있을 때만)
            }
        });
        tbody.innerHTML = rows;
    }
}

window.deletePricing = async function(id) {
    if (!confirm('삭제하시겠습니까?')) return;
    try { await api(`/api/pricing/${id}`, 'DELETE'); await renderPricingList(); } catch (err) { akmAlert('삭제 실패: ' + err.message); }
};

// 품목별 금액 수정 (대표 7/20): 품목명·단가·박스 편집 모달
window.editPricing = function(id) {
    const entry = (pricingCache || []).find(p => p.id === id);
    if (!entry) return akmAlert('항목을 찾을 수 없습니다');
    document.querySelectorAll('.ao-pricing-edit-overlay').forEach(e => e.remove());
    const boxOpts = (cur) => BOX_OPTIONS.map(o => `<option value="${aoEsc(o.value)}"${o.value === (cur || '해당없음') ? ' selected' : ''}>${aoEsc(o.label)}</option>`).join('');
    const rowHtml = (it, i) => `<tr data-prow="${i}">
        <td><input class="form-input pe-name" value="${aoEsc(it.name || '')}" style="width:100%;min-width:200px;font-size:13px;"></td>
        <td><input class="form-input pe-price" type="number" value="${Number(it.price) || 0}" style="width:100px;font-size:13px;text-align:right;"></td>
        <td><select class="form-input pe-box" style="font-size:13px;">${boxOpts(it.boxType)}</select></td>
        <td><button class="btn-danger" style="padding:4px 8px;font-size:12px;" onclick="this.closest('tr').remove()">✕</button></td>
    </tr>`;
    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay ao-pricing-edit-overlay';
    overlay.innerHTML = `<div class="modal" style="max-width:720px;width:96vw;">
        <button class="modal-close" onclick="this.closest('.modal-overlay').remove()">×</button>
        <h3 style="margin:0 0 4px;">✏️ 품목별 금액 수정</h3>
        <div style="color:#666;font-size:13px;margin-bottom:12px;">${aoEsc(entry.startDate)} ~ ${aoEsc(entry.endDate)} · <strong>${aoEsc(entry.partner)}</strong></div>
        <div style="overflow-x:auto;-webkit-overflow-scrolling:touch;">
        <table style="width:100%;border-collapse:collapse;font-size:13px;">
            <thead><tr style="background:#f7f7f7;"><th style="padding:6px;text-align:left;">품목명</th><th style="padding:6px;">단가(원)</th><th style="padding:6px;">박스</th><th style="padding:6px;"></th></tr></thead>
            <tbody id="pe-rows">${(entry.items || []).map(rowHtml).join('')}</tbody>
        </table>
        </div>
        <button class="btn-outline" style="margin-top:10px;font-size:13px;" onclick="aoPricingAddRow()">+ 품목 추가</button>
        <div style="display:flex;gap:8px;margin-top:16px;">
            <button class="btn-primary" style="flex:1;padding:12px;" onclick="aoPricingSaveEdit(${id})">💾 저장</button>
            <button class="btn-outline" style="flex:1;padding:12px;" onclick="this.closest('.modal-overlay').remove()">취소</button>
        </div>
    </div>`;
    overlay._boxOpts = boxOpts;
    overlay.addEventListener('click', e => { if (e.target === overlay) overlay.remove(); });
    document.body.appendChild(overlay);
};
window.aoPricingAddRow = function() {
    const tbody = document.getElementById('pe-rows');
    const boxOpts = BOX_OPTIONS.map(o => `<option value="${aoEsc(o.value)}"${o.value === '해당없음' ? ' selected' : ''}>${aoEsc(o.label)}</option>`).join('');
    const tr = document.createElement('tr');
    tr.innerHTML = `<td><input class="form-input pe-name" value="" style="width:100%;min-width:200px;font-size:13px;"></td>
        <td><input class="form-input pe-price" type="number" value="0" style="width:100px;font-size:13px;text-align:right;"></td>
        <td><select class="form-input pe-box" style="font-size:13px;">${boxOpts}</select></td>
        <td><button class="btn-danger" style="padding:4px 8px;font-size:12px;" onclick="this.closest('tr').remove()">✕</button></td>`;
    tbody.appendChild(tr);
};
window.aoPricingSaveEdit = async function(id) {
    const entry = (pricingCache || []).find(p => p.id === id);
    if (!entry) return;
    const items = [];
    document.querySelectorAll('#pe-rows tr').forEach(tr => {
        const name = tr.querySelector('.pe-name').value.trim();
        const price = Number(tr.querySelector('.pe-price').value) || 0;
        const boxType = tr.querySelector('.pe-box').value;
        if (name) items.push({ name, price, boxType });
    });
    if (!items.length) return akmAlert('품목이 하나 이상 필요합니다');
    try {
        await api(`/api/pricing/${id}`, 'PUT', { startDate: entry.startDate, endDate: entry.endDate, partner: entry.partner, items });
        document.querySelectorAll('.ao-pricing-edit-overlay').forEach(e => e.remove());
        await renderPricingList();
        showToast('✅ 품목별 금액이 수정되었습니다');
    } catch (err) { akmAlert('저장 실패: ' + err.message); }
};

// =============================================
// 사용자 관리 (관리자 전용)
// =============================================

async function renderUserList() {
    try {
        // 대표 7/26 C: 퇴사자 포함 조회 — 재직자는 [퇴사 처리], 퇴사자는 회색 표시 + [재입사]
        const users = await api('/api/users?include_retired=1');
        const tbody = document.getElementById('user-list');
        if (users.length === 0) {
            tbody.innerHTML = '<tr class="empty-row"><td colspan="7">사용자가 없습니다.</td></tr>';
        } else {
            tbody.innerHTML = users.map(u => `<tr${u.retired ? ' style="opacity:.55;"' : ''}>
                <td>${u.username}</td>
                <td>${u.name}${u.retired ? ' <span class="pill pill-off">퇴사</span>' : ''}${u.idleHours ? ` <span class="pill pill-wait" style="font-size:11px;" title="자동 로그아웃 예외 — 전체 설정 대신 이 시간 적용">🔒 ${u.idleHours}h</span>` : ''}</td>
                <td>${u.position || '-'}</td>
                <td><span class="user-color-dot" style="background:${u.color};display:inline-block;"></span> ${u.color}</td>
                <td>${u.role === 'admin' ? '관리자' : u.role === 'accountant' ? '세무사' : '직원'}</td>
                <td title="${u.annualLeave}일" style="white-space:nowrap;">${formatLeave(u.annualLeave)}</td>
                <td>
                    ${u.retired
                        ? `<button class="btn-view-items" onclick="restoreUser(${u.id})">재입사</button>`
                        : `<button class="btn-view-items" onclick="openUserModal(${u.id})">수정</button>
                    ${u.username !== 'admin' ? `<button class="btn-danger" onclick="deleteUser(${u.id})">퇴사 처리</button>` : ''}`}
                </td>
            </tr>`).join('');
        }
    } catch (err) { console.error('renderUserList error:', err); }
}
window.restoreUser = async function(id) {
    if (!confirm('이 계정을 재입사 처리할까요? (다시 로그인 가능해집니다)')) return;
    try { const r = await api(`/api/users/${id}/restore`, 'POST'); akmAlert(r.message || '복구 완료'); await renderUserList(); }
    catch (err) { akmAlert('복구 실패: ' + err.message); }
};

document.getElementById('btn-add-user').addEventListener('click', () => openUserModal());

// 대표 7/24: 네이버 커머스API 중계서버 연결 테스트 (2단계)
(function () {
    const btn = document.getElementById('btn-naver-test');
    if (!btn) return;
    btn.addEventListener('click', async () => {
        const box = document.getElementById('naver-test-result');
        btn.disabled = true;
        if (box) box.innerHTML = '⏳ 확인 중... (중계서버 → 네이버 왕복)';
        try {
            const r = await api('/api/agent-office/naver/test');
            const ok = r.ok;
            const line = (label, good, detail) =>
                `<div>${good ? '✅' : '❌'} <strong>${label}</strong>${detail ? ' — ' + aoEsc(String(detail)) : ''}</div>`;
            let html = '';
            html += line('중계서버 도달', r.relay_reachable, r.relay_reachable ? ('101.79.16.213:4000 · 중계버전 ' + (r.relay_version || '?')) : '연결 안 됨');
            html += line('네이버 토큰 발급', r.naver_token === 'success', r.naver_token);
            const c = r.chain || {};
            html += line('네이버 왕복(Bearer 인증)', c.reached, c.reached ? (c.note || '도달·인증 정상') : (c.reason || c.error || '실패'));
            html += `<div style="margin-top:8px;font-weight:700;color:${ok ? '#12B76A' : '#F04438'};">${ok ? '🎉 전체 연결 정상! 3단계(정산 조회) 준비 완료' : '⚠️ 위 항목 확인 필요 — 결과를 클로드에게 알려주세요'}</div>`;
            if (box) box.innerHTML = html;
        } catch (e) {
            if (box) box.innerHTML = '❌ 테스트 실패: ' + aoEsc(e.message || String(e));
        } finally { btn.disabled = false; }
    });
})();

// 대표 7/26: 쿠팡 OPEN API 중계서버 연결 테스트
(function () {
    const btn = document.getElementById('btn-coupang-test');
    if (!btn) return;
    btn.addEventListener('click', async () => {
        const box = document.getElementById('coupang-test-result');
        btn.disabled = true;
        if (box) box.innerHTML = '⏳ 확인 중...';
        try {
            const r = await api('/api/agent-office/coupang/test');
            const line = (ok, label, extra) => `<div>${ok ? '🟢' : '🔴'} ${label}${extra ? ' — ' + aoEsc(String(extra)) : ''}</div>`;
            let html = line(r.relay_reachable, '중계서버 연결', r.relay_version || '');
            html += line(r.coupang_keys_set, '쿠팡 키 설정(NCP)', r.coupang_keys_set ? '' : '키 미입력 — 절차서 참고');
            html += line(r.chain && r.chain.ok, '쿠팡 API 왕복', r.chain ? (r.chain.note || r.chain.reason || '') : '');
            if (box) box.innerHTML = html;
        } catch (e) { if (box) box.innerHTML = '❌ ' + aoEsc(e.message || String(e)); }
        finally { btn.disabled = false; }
    });
})();

// 카페24 연동 카드 (승인 새 창 + 연결 테스트 — 토큰 값은 표시하지 않음, 상태·만료시각만)
(function () {
    const authBtn = document.getElementById('btn-cafe24-auth');
    const testBtn = document.getElementById('btn-cafe24-test');
    if (!authBtn || !testBtn) return;
    authBtn.addEventListener('click', async () => {
        const box = document.getElementById('cafe24-test-result');
        try {
            const r = await api('/api/cafe24/auth-url');
            window.open(r.url, '_blank');
            if (box) box.innerHTML = '🔑 새 창에서 카페24 로그인 후 <strong>[동의]</strong>를 눌러주세요. "연동 완료" 창이 뜨면 [연결 테스트]로 확인하세요.';
        } catch (e) { if (box) box.innerHTML = '❌ ' + aoEsc(e.message || String(e)); }
    });
    testBtn.addEventListener('click', async () => {
        const box = document.getElementById('cafe24-test-result');
        testBtn.disabled = true;
        if (box) box.innerHTML = '⏳ 확인 중...';
        try {
            const r = await api('/api/agent-office/cafe24/test');
            const line = (ok, label, extra) => `<div>${ok ? '🟢' : '🔴'} ${label}${extra ? ' — ' + aoEsc(String(extra)) : ''}</div>`;
            const stateKo = { ok: '정상', expiring: '만료 임박(재승인 권장)', reauth_required: '재승인 필요 — [연동 승인] 클릭', none: '미연동 — [연동 승인] 클릭' }[r.token_state] || r.token_state;
            let html = line(r.secret_set, 'Secret 설정(Render)', r.secret_set ? '' : 'CAFE24_CLIENT_SECRET 입력 필요');
            html += line(r.token_state === 'ok', '토큰 상태', stateKo + (r.expires_at ? ` (access 만료 ${akmDateTime(r.expires_at)})` : ''));
            html += line(r.chain && r.chain.ok, '주문 API 왕복', r.chain ? (r.chain.note || r.chain.reason || '') : '');
            if (box) box.innerHTML = html;
        } catch (e) { if (box) box.innerHTML = '❌ ' + aoEsc(e.message || String(e)); }
        finally { testBtn.disabled = false; }
    });
})();

// 대표 7/24: 네이버 일별 정산 조회 (3단계) — 세미와 별개 '네이버 정산' 영역
(function () {
    const btn = document.getElementById('btn-naver-settle');
    if (!btn) return;
    // 기본값: 이번 달 1일 ~ 오늘 (KST)
    const kst = new Date(Date.now() + 9 * 3600 * 1000);
    const ymd = d => d.toISOString().slice(0, 10);
    const fromEl = document.getElementById('naver-settle-from');
    const toEl = document.getElementById('naver-settle-to');
    if (fromEl && !fromEl.value) fromEl.value = ymd(new Date(Date.UTC(kst.getUTCFullYear(), kst.getUTCMonth(), 1)));
    if (toEl && !toEl.value) toEl.value = ymd(kst);
    // 당일/일주일/한달 빠른 조회 (대표 지시) — 기간 채우고 바로 조회
    document.querySelectorAll('#naver-settle-quick .btn-toggle').forEach(qb => {
        qb.addEventListener('click', () => {
            document.querySelectorAll('#naver-settle-quick .btn-toggle').forEach(b => b.classList.remove('active'));
            qb.classList.add('active');
            const now = new Date(Date.now() + 9 * 3600 * 1000);
            const start = new Date(now);
            if (qb.dataset.range === 'week') start.setUTCDate(start.getUTCDate() - 6);
            if (qb.dataset.range === 'month') { start.setUTCMonth(start.getUTCMonth() - 1); start.setUTCDate(start.getUTCDate() + 1); }
            if (fromEl) fromEl.value = ymd(start);
            if (toEl) toEl.value = ymd(now);
            btn.click();
        });
    });
    const won = n => (Number(n) || 0).toLocaleString('ko-KR') + '원';
    // 대표 7/26: 정산 응답 필드명 한글 표기 — 공식 문서(find-daily-settle) title 전체 매핑. 모르는 필드는 원문 폴백.
    const SETTLE_KO = {
        settleBasisStartDate: '정산 기준 시작일', settleBasisEndDate: '정산 기준 종료일',
        settleExpectDate: '정산 예정일', settleCompleteDate: '정산 완료일',
        settleAmount: '정산 금액', paySettleAmount: '결제 정산 금액',
        commissionSettleAmount: '수수료 정산 금액', benefitSettleAmount: '혜택 정산 금액',
        deductionRestoreSettleAmount: '공제 환급 정산 금액', payHoldbackAmount: '지급 보류 금액',
        minusChargeAmount: '마이너스 충전금 상계', differenceSettleAmount: '차액 정산 금액',
        returnCareSettleAmount: '반품안심케어 정산', normalSettleAmount: '일반 정산 금액',
        quickSettleAmount: '빠른정산 금액', preferentialCommissionAmount: '우대 수수료 환급',
        settlementLimitAmount: '한도 보류/해제 금액', settleMethodType: '정산 방법', bankType: '은행',
        depositorName: '예금주', accountNo: '계좌번호', merchantId: '가맹점 ID', merchantName: '가맹점명',
    };
    // 대표 7/26: 안 쓰는 칸 숨김 (정산 예정일·가맹점/계좌/예금주/은행/정산방법 — 매 행 동일한 우리 정보. 필요 시 여기서 빼면 다시 표시)
    const SETTLE_HIDE = ['settleExpectDate', 'merchantId', 'accountNo', 'merchantName', 'depositorName', 'bankType', 'settleMethodType'];
    const colKo = c => SETTLE_KO[c] || c;
    const SETTLE_VAL_KO = { ACCOUNT: '계좌 이체', CHARGE_AMT: '충전금' };
    const BANK_KO = { NH: 'NH농협', LNH: '지역농·축협', KB: 'KB국민', SHINHAN: '신한', WOORI: '우리', KEB_HANA: '하나',
        IBK: '기업', SC: 'SC제일', CITI: '씨티', POST: '우체국', KKOBANK: '카카오뱅크', TOSS: '토스뱅크', KBANK: '케이뱅크',
        BUSAN: '부산', JEJU: '제주', SAEMAUL: '새마을금고', SHINHYUP: '신협', KDB: '산업', SUHYUP: '수협' };
    const valKo = (c, v) => c === 'settleMethodType' ? (SETTLE_VAL_KO[v] || v) : c === 'bankType' ? (BANK_KO[v] || v) : v;
    btn.addEventListener('click', async () => {
        const box = document.getElementById('naver-settle-result');
        const from = fromEl.value, to = toEl.value;
        if (!from || !to) { if (box) box.innerHTML = '⚠️ 시작·종료일을 선택하세요'; return; }
        btn.disabled = true;
        if (box) box.innerHTML = '⏳ 네이버에서 정산 내역을 가져오는 중...';
        try {
            const r = await api(`/api/agent-office/naver/settlements?from=${from}&to=${to}`);
            if (!r.ok) { if (box) box.innerHTML = '⚠️ ' + aoEsc(r.message || '조회 실패'); return; }
            if (!r.count) {
                if (box) box.innerHTML = `📭 ${aoEsc(from)} ~ ${aoEsc(to)} 정산 내역이 없습니다 (응답 필드: ${(r.raw_keys || []).join(', ') || '-'})`;
                return;
            }
            const cols = r.columns || [];
            // 금액으로 보이는 컬럼은 원화 포맷
            const isAmt = c => /amount|금액|amt/i.test(c);
            const shown = (r.elements || []).slice(0, 100);
            // 대표 7/26: 값이 전부 0원/빈값인 칸 자동 숨김 + 지정 칸(예정일·가맹점/계좌) 숨김
            const isEmptyCol = c => shown.every(row => {
                const v = row[c];
                return v == null || v === '' || (isAmt(c) && Number(v) === 0);
            });
            let visCols = cols.filter(c => !SETTLE_HIDE.includes(c) && !isEmptyCol(c));
            // 정산 기준 시작일=종료일(일별)이면 한 칸으로 병합해 '정산 기준일'로 표시
            const mergeBasis = visCols.includes('settleBasisStartDate') && visCols.includes('settleBasisEndDate')
                && shown.every(row => row.settleBasisStartDate === row.settleBasisEndDate);
            if (mergeBasis) visCols = visCols.filter(c => c !== 'settleBasisEndDate');
            const headKo = c => (mergeBasis && c === 'settleBasisStartDate') ? '정산 기준일' : colKo(c);
            const hiddenCnt = cols.length - visCols.length - (mergeBasis ? 1 : 0);
            // 합계 행 (금액 칸만)
            const sums = {};
            for (const c of visCols) if (isAmt(c)) sums[c] = shown.reduce((s, row) => s + (Number(row[c]) || 0), 0);
            const amtCell = (v, strong) => {
                const n = Number(v) || 0;
                return `<td style="text-align:right; white-space:nowrap;${n < 0 ? ' color:#dc2626;' : ''}${strong ? ' font-weight:700;' : ''}">${won(n)}</td>`;
            };
            let html = `<div style="margin-bottom:6px;font-weight:600;">📅 ${aoEsc(from)} ~ ${aoEsc(to)} · ${r.count}건</div>`;
            html += '<div style="overflow-x:auto; border:1px solid var(--border,#e5e7eb); border-radius:12px;">'
                + '<table class="data-table" style="font-size:12px; min-width:600px; border-collapse:collapse; width:100%;"><thead><tr>'
                + visCols.map(c => `<th style="background:var(--bg-soft,#eef2ff); white-space:nowrap; position:sticky; top:0;${isAmt(c) ? ' text-align:right;' : ''}">${aoEsc(headKo(c))}</th>`).join('')
                + '</tr></thead><tbody>';
            html += shown.map((row, i) =>
                `<tr${i % 2 ? ' style="background:var(--bg-soft,#fafafa);"' : ''}>` + visCols.map(c =>
                    isAmt(c) ? amtCell(row[c], c === 'settleAmount')
                        : `<td style="white-space:nowrap;">${aoEsc(String(valKo(c, row[c] == null ? '' : row[c])))}</td>`
                ).join('') + '</tr>'
            ).join('');
            // 합계 행
            html += '<tr style="border-top:2px solid var(--border,#c7d2fe); background:var(--bg-soft,#eef2ff);">'
                + visCols.map((c, idx) => idx === 0 ? '<td style="font-weight:700;">합계</td>'
                    : isAmt(c) ? amtCell(sums[c], c === 'settleAmount') : '<td></td>').join('') + '</tr>';
            html += '</tbody></table></div>';
            html += `<div class="text-muted" style="margin-top:6px;font-size:12px;">네이버 실입금 기준 집계 · 거래처 결제가(세미)와 별개 · 최대 100행 표시${hiddenCnt > 0 ? ` · 숨긴 항목 ${hiddenCnt}개(0원·가맹점 정보 등)` : ''}</div>`;
            if (box) box.innerHTML = html;
        } catch (e) {
            if (box) box.innerHTML = '❌ 조회 실패: ' + aoEsc(e.message || String(e));
        } finally { btn.disabled = false; }
    });
})();

window.openUserModal = async function(userId) {
    let user = null;
    if (userId) {
        try {
            const users = await api('/api/users');
            user = users.find(u => u.id === userId);
        } catch (err) { return; }
    }

    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay';
    overlay.innerHTML = `
        <div class="modal">
            <button class="modal-close" onclick="this.closest('.modal-overlay').remove()">×</button>
            <h3>${user ? '직원 수정' : '직원 추가'}</h3>
            <div class="form-group">
                <label>아이디</label>
                <input type="text" id="modal-user-username" class="form-input" value="${user ? user.username : ''}" ${user ? 'readonly style="background:#f3f4f6;"' : 'placeholder="아이디"'}>
            </div>
            <div class="form-group">
                <label>${user ? '비밀번호 (변경 시에만 입력)' : '비밀번호'}</label>
                <input type="password" id="modal-user-password" class="form-input" placeholder="비밀번호">
            </div>
            <div class="form-group">
                <label>이름</label>
                <input type="text" id="modal-user-name" class="form-input" value="${user ? user.name : ''}" placeholder="이름">
            </div>
            <div class="form-group">
                <label>직급</label>
                <input type="text" id="modal-user-position" class="form-input" value="${user ? user.position : ''}" placeholder="직급 (예: 대표, 이사, 사원)">
            </div>
            <div class="form-group">
                <label>달력 색상</label>
                <input type="color" id="modal-user-color" class="form-input" value="${user ? user.color : '#3b82f6'}" style="height:40px;padding:4px;">
            </div>
            <div class="form-group">
                <label>역할</label>
                <select id="modal-user-role" class="form-input">
                    <option value="user" ${user && user.role === 'user' ? 'selected' : ''}>직원</option>
                    <option value="admin" ${user && user.role === 'admin' ? 'selected' : ''}>관리자</option>
                    <option value="accountant" ${user && user.role === 'accountant' ? 'selected' : ''}>세무사 (조회 전용)</option>
                </select>
            </div>
            <div class="form-group">
                <label>잔여연차</label>
                <input type="number" id="modal-user-annual" class="form-input" value="${user ? user.annualLeave : 15}" min="0">
            </div>
            <div class="form-group">
                <label>자동 로그아웃 예외 (시간) <span style="color:#98a2b3; font-weight:400;">— 비우면 전체 설정을 따름 · 예: 발주컴퓨터 12</span></label>
                <input type="number" id="modal-user-idle" class="form-input" value="${user && user.idleHours != null ? user.idleHours : ''}" min="0.5" max="24" step="0.5" placeholder="비움 = 전체 설정">
            </div>
            <button class="btn-primary" id="modal-user-save" style="width:100%;">저장</button>
        </div>
    `;

    overlay.addEventListener('click', (e) => { if (e.target === overlay) overlay.remove(); });
    document.body.appendChild(overlay);

    overlay.querySelector('#modal-user-save').addEventListener('click', async () => {
        try {
            const data = {
                name: overlay.querySelector('#modal-user-name').value.trim(),
                position: overlay.querySelector('#modal-user-position').value.trim(),
                color: overlay.querySelector('#modal-user-color').value,
                role: overlay.querySelector('#modal-user-role').value,
                annualLeave: Number(overlay.querySelector('#modal-user-annual').value) || 0,
                idleHours: (() => { const v = overlay.querySelector('#modal-user-idle').value.trim(); return v === '' ? null : Number(v); })()
            };
            const pw = overlay.querySelector('#modal-user-password').value;

            if (user) {
                if (pw) data.password = pw;
                await api(`/api/users/${user.id}`, 'PUT', data);
            } else {
                data.username = overlay.querySelector('#modal-user-username').value.trim();
                data.password = pw;
                if (!data.username || !data.password || !data.name) return akmAlert('아이디, 비밀번호, 이름은 필수입니다.');
                await api('/api/users', 'POST', data);
            }

            overlay.remove();
            await renderUserList();
            akmAlert('저장되었습니다.');
        } catch (err) { akmAlert('저장 실패: ' + err.message); }
    });
};

window.deleteUser = async function(id) {
    if (!confirm('이 직원을 퇴사 처리할까요?\n· 로그인 불가 + 목록·조직도에서 숨김\n· 과거 기안서류·기록의 이름은 그대로 보존\n· [재입사]로 복구 가능')) return;
    try { const r = await api(`/api/users/${id}`, 'DELETE'); akmAlert(r.message || '퇴사 처리 완료'); await renderUserList(); }
    catch (err) { akmAlert('퇴사 처리 실패: ' + err.message); }
};

// =============================================
// 기안서류
// =============================================
let currentDocType = 'vacation';
let selectedDocSubType = '연차';
let approverList = [];

// 상위 탭 전환 (신청목록 / 승인 이력)
document.querySelectorAll('.doc-main-tab').forEach(tab => {
    tab.addEventListener('click', () => {
        document.querySelectorAll('.doc-main-tab').forEach(t => t.classList.remove('active'));
        tab.classList.add('active');
        const section = tab.dataset.docMain;
        document.getElementById('doc-section-list').style.display = section === 'list' ? '' : 'none';
        document.getElementById('doc-section-history').style.display = section === 'history' ? '' : 'none';
        if (section === 'history') {
            selectedLeaveEmpId = null;
            document.getElementById('history-employee').value = '';
            loadHistoryFilters();
            renderLeaveSummary();
            searchDocHistory();
            loadLeaveAdjustments();
        }
    });
});

// 하위 탭 전환 (휴가/근태/시말서)
document.querySelectorAll('.doc-tab').forEach(tab => {
    tab.addEventListener('click', () => {
        document.querySelectorAll('.doc-tab').forEach(t => t.classList.remove('active'));
        tab.classList.add('active');
        currentDocType = tab.dataset.docType;
        updateDocForm();
        renderDocList().catch(console.error);
    });
});

function updateDocForm() {
    const typeLabels = { vacation: '휴가신청서', attendance: '근태신청서', reason: '시말서', employment: '재직증명서' };
    document.getElementById('doc-form-title').textContent = typeLabels[currentDocType] + ' 작성';

    document.getElementById('doc-vacation-type-group').style.display = currentDocType === 'vacation' ? '' : 'none';
    document.getElementById('doc-attendance-type-group').style.display = currentDocType === 'attendance' ? '' : 'none';
    document.getElementById('doc-reason-type-group').style.display = currentDocType === 'reason' ? '' : 'none';
    document.getElementById('doc-employment-type-group').style.display = currentDocType === 'employment' ? '' : 'none';
    document.getElementById('doc-employment-count-group').style.display = currentDocType === 'employment' ? '' : 'none';
    document.getElementById('doc-employment-notice').style.display = currentDocType === 'employment' ? '' : 'none';

    if (currentDocType === 'vacation') selectedDocSubType = '연차';
    else if (currentDocType === 'attendance') selectedDocSubType = '휴직';
    else if (currentDocType === 'reason') selectedDocSubType = '지각';
    else if (currentDocType === 'employment') selectedDocSubType = '은행 제출용';

    const activeGroup = document.getElementById(`doc-${currentDocType}-type-group`);
    if (activeGroup) {
        activeGroup.querySelectorAll('.btn-toggle').forEach((b, i) => b.classList.toggle('active', i === 0));
    }

    updateDocEndDateVisibility();
    // 재직증명서는 결재라인을 대표 단독으로 갱신
    loadApprovers().catch(console.error);
    document.getElementById('doc-list-title').textContent = typeLabels[currentDocType] + ' 목록';
}

function resetDocForm() {
    document.getElementById('doc-start-date').value = '';
    document.getElementById('doc-end-date').value = '';
    document.getElementById('doc-reason').value = '';
    // 결재라인은 자동 표시이므로 초기화 불필요
    const startTime = document.getElementById('doc-start-time');
    const endTime = document.getElementById('doc-end-time');
    if (startTime) startTime.value = '';
    if (endTime) endTime.value = '';
    const hoursDisplay = document.getElementById('doc-time-hours');
    if (hoursDisplay) hoursDisplay.textContent = '';
    updateDocForm();
}
window.resetDocForm = resetDocForm;

function updateDocEndDateVisibility() {
    setTimeout(updateDocDeductPreview, 0);   // #1185-2 종류를 바꾸면 차감 미리 보기도
    const isTime = (currentDocType === 'vacation' && selectedDocSubType === '시간차') ||
                   (currentDocType === 'attendance' && selectedDocSubType === '기타');
    const showEndDate = currentDocType === 'vacation' || currentDocType === 'attendance';
    document.getElementById('doc-end-date-group').style.display = showEndDate ? '' : 'none';
    document.getElementById('doc-start-time-group').style.display = isTime ? '' : 'none';
    document.getElementById('doc-end-time-group').style.display = isTime ? '' : 'none';
    document.getElementById('doc-time-hours-group').style.display = isTime ? '' : 'none';
    // 휴가신청서 연차/시간차, 재직증명서는 사유란 숨김
    const hideReason = (currentDocType === 'vacation' && (selectedDocSubType === '연차' || selectedDocSubType === '시간차'))
                     || currentDocType === 'employment';
    document.getElementById('doc-reason-group').style.display = hideReason ? 'none' : '';
    if (hideReason) document.getElementById('doc-reason').value = '';
    // 재직증명서: 시작일 라벨을 '필요일'로 변경, 종료일 숨김
    const startLabel = document.querySelector('label[for=""]');
    const startDateLabel = document.getElementById('doc-start-date')?.previousElementSibling;
    if (startDateLabel && startDateLabel.tagName === 'LABEL') {
        startDateLabel.textContent = currentDocType === 'employment' ? '필요일' : '시작일';
    }
    if (isTime) initTimeSelects();
}

function initTimeSelects() {
    const startSel = document.getElementById('doc-start-time');
    const endSel = document.getElementById('doc-end-time');
    if (startSel.options.length > 1) return;
    const options = ['<option value="">선택</option>'];
    for (let h = 8; h <= 18; h++) {
        for (let m = 0; m < 60; m += 30) {
            if (h === 18 && m > 0) break;
            const t = `${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}`;
            options.push(`<option value="${t}">${t}</option>`);
        }
    }
    startSel.innerHTML = options.join('');
    endSel.innerHTML = options.join('');
}

// 소수점 연차를 "일 + 시간" 형식으로 변환 (1일 = 8시간, 30분 단위 반올림)
function formatLeave(val) {
    const n = Number(val);
    if (isNaN(n) || n === 0) return '0';
    const days = Math.floor(Math.abs(n));
    const fracHours = (Math.abs(n) - days) * 8;
    // 30분 단위로 반올림: 0, 0.5, 1, 1.5, ...
    const roundedHours = Math.round(fracHours * 2) / 2;
    const wholeH = Math.floor(roundedHours);
    const hasHalf = roundedHours % 1 !== 0;

    let result = '';
    if (days > 0) result += days + '일';
    if (wholeH > 0 || hasHalf) {
        if (result) result += ' ';
        if (hasHalf && wholeH > 0) result += wholeH + '시간 30분';
        else if (hasHalf) result += '30분';
        else result += wholeH + '시간';
    }
    if (!result) result = '0';
    return result;
}

// 차감/추가일수 표시 헬퍼
function formatDeductedLeave(d) {
    const val = d.deductedLeave;
    if (!val || val === 0) return '-';
    if (val < 0) {
        // 추가일수
        return `+${parseFloat(Math.abs(val).toFixed(2))}일`;
    }
    // 차감일수
    if (d.subType === '시간차' && d.startTime && d.endTime) {
        const hrs = calcWorkHoursClient(d.startTime, d.endTime);
        return `${hrs}시간 (-${parseFloat(val.toFixed(2))}일)`;
    }
    return `-${parseFloat(val.toFixed(2))}일`;
}

function calcWorkHoursClient(startTimeStr, endTimeStr) {
    const toMin = t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
    const s = toMin(startTimeStr);
    const e = toMin(endTimeStr);
    const total = (e - s) / 60;
    const lunchStart = 720, lunchEnd = 780;
    let lunchOverlap = 0;
    if (s < lunchEnd && e > lunchStart) {
        lunchOverlap = (Math.min(e, lunchEnd) - Math.max(s, lunchStart)) / 60;
    }
    return Math.max(total - lunchOverlap, 0);
}

// #1185-2 「차감될 연차」 미리 보기 — 서버 식을 그대로 옮김(바꾸면 server.js 의 POST /api/documents · PUT /api/documents/:id 차감 계산과 calcWorkHours 도 같이)
//   연차 = 달력 날수(끝−시작 +1 · 주말 포함) · 시간차 = 점심(12~13시) 뺀 시간 ÷ 8(소수 4자리) · 시간 없으면 0.5 · 병가·그 밖 = 0
function docDeductDays(subType, startDate, endDate, startTime, endTime) {
    if (subType === '연차') {
        if (!startDate) return null;
        const s = new Date(startDate), e = new Date(endDate || startDate);
        if (isNaN(s) || isNaN(e)) return null;
        return Math.round((e - s) / (1000 * 60 * 60 * 24)) + 1;
    }
    if (subType === '시간차') {
        if (startTime && endTime) return parseFloat((calcWorkHoursClient(startTime, endTime) / 8).toFixed(4));
        return 0.5;
    }
    return 0;
}
function docDeductText(days) {
    if (days == null) return '';
    if (days <= 0) return '차감될 연차 없음';
    const f = formatLeave(days);
    return '차감될 연차 ' + f + (Number.isInteger(days) ? '' : ` (${parseFloat(days.toFixed(4))}일)`);
}
function updateDocDeductPreview() {
    const el = document.getElementById('doc-deduct-preview');
    if (!el) return;
    if (currentDocType !== 'vacation' || selectedDocSubType === '시간차') { el.textContent = ''; el.hidden = true; return; }   // 시간차는 바로 위 「차감 연차: n시간 (n일 차감)」 줄이 이미 같은 값
    const s = document.getElementById('doc-start-date').value, e = document.getElementById('doc-end-date').value;
    const st = document.getElementById('doc-start-time')?.value, et = document.getElementById('doc-end-time')?.value;
    if (selectedDocSubType === '연차' && docRangeBad(s, e)) { el.textContent = DOC_RANGE_MSG; el.hidden = false; return; }
    const d = docDeductDays(selectedDocSubType, s, e, st, et);
    el.textContent = selectedDocSubType === '연차' && !s ? '' : docDeductText(d);
    el.hidden = !el.textContent;
}
document.addEventListener('change', (ev) => {
    const id = ev.target && ev.target.id;
    if (id === 'doc-start-date' || id === 'doc-end-date' || id === 'doc-start-time' || id === 'doc-end-time') updateDocDeductPreview();
    if (id === 'edit-doc-start' || id === 'edit-doc-end') updateEditDeductPreview();
});

function calcTimeLeave() {
    const startTime = document.getElementById('doc-start-time').value;
    const endTime = document.getElementById('doc-end-time').value;
    const display = document.getElementById('doc-time-hours');
    if (!startTime || !endTime) { display.textContent = ''; return; }
    const hours = calcWorkHoursClient(startTime, endTime);
    if (hours <= 0) { display.textContent = '시간을 확인해주세요'; return; }
    const days = parseFloat((hours / 8).toFixed(4));
    display.textContent = `차감 연차: ${hours}시간 (${days}일 차감) *점심시간 제외`;
    updateDocDeductPreview();
}
window.calcTimeLeave = calcTimeLeave;

// 서류 하위 유형 선택
['vacation', 'attendance', 'reason', 'employment'].forEach(type => {
    const group = document.getElementById(`doc-${type}-type-group`);
    if (!group) return;
    group.addEventListener('click', (e) => {
        const btn = e.target.closest('.btn-toggle');
        if (!btn) return;
        group.querySelectorAll('.btn-toggle').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        selectedDocSubType = btn.dataset.value;
        updateDocEndDateVisibility();
    });
});

// 결재자 목록 로드 → 결재라인 카드 UI 표시
async function loadApprovers() {
    try {
        // 재직증명서는 항상 대표 단독 결재
        if (currentDocType === 'employment') {
            const ceo = await api('/api/users/ceo');
            approverList = [ceo];
        } else {
            approverList = await api('/api/users/approvers');
        }
        const container = document.getElementById('doc-approval-line');
        if (!container) return;

        // 신청자(현재 로그인 사용자) + 결재자 카드
        let html = `<div class="expense-approval-step">
            <span class="step-label">신청자</span>
            <span class="step-name">${currentUser.name}</span>
            <span class="step-position">${currentUser.position || ''}</span>
        </div>`;

        if (approverList.length > 0) {
            const approver = approverList[0];
            html += `<span class="expense-approval-arrow">→</span>`;
            html += `<div class="expense-approval-step">
                <span class="step-label">결재</span>
                <span class="step-name">${approver.name}</span>
                <span class="step-position">${approver.position || ''}</span>
            </div>`;
        }
        container.innerHTML = html;
    } catch (err) {
        console.error('loadApprovers error:', err);
    }
}

// #1185 기안서류 공통 — 종료일이 시작일보다 앞이면 막기(서버 400 과 같은 뜻 · 날짜 글은 YYYY-MM-DD 라 글자 비교로 충분) · 제출 단추 잠금(두 번 눌림 방지 · 끝나면 풀림)
const DOC_RANGE_MSG = '끝나는 날이 시작일보다 빨라요 · 날짜를 다시 골라 주세요';   // 서버 docRangeError 와 같은 글(#1184 A9)
const DOC_TIME_MSG = '끝나는 시각이 시작 시각보다 늦어야 해요';
function docRangeBad(start, end) { return !!(start && end && String(end) < String(start)); }
function docLockBtn(btn) {
    if (!btn || btn.disabled) return null;
    btn.disabled = true; btn.setAttribute('aria-busy', 'true');
    return () => { btn.disabled = false; btn.removeAttribute('aria-busy'); };
}

// 서류 제출
document.getElementById('doc-submit').addEventListener('click', async () => {
    const approverId = approverList.length > 0 ? approverList[0].id : null;
    const startDate = document.getElementById('doc-start-date').value;
    const endDate = document.getElementById('doc-end-date').value;
    let reason = document.getElementById('doc-reason').value.trim();

    if (!startDate) return akmAlert('날짜를 선택해주세요.');
    if (!approverId) return akmAlert('결재자 정보를 불러올 수 없습니다. 페이지를 새로고침해주세요.');

    const isTime = (currentDocType === 'vacation' && selectedDocSubType === '시간차') ||
                   (currentDocType === 'attendance' && selectedDocSubType === '기타');
    const hasEndDate = currentDocType === 'vacation' || currentDocType === 'attendance';
    if (hasEndDate && docRangeBad(startDate, endDate)) return akmAlert(DOC_RANGE_MSG);
    if (selectedDocSubType === '시간차') { const st0 = document.getElementById('doc-start-time').value, et0 = document.getElementById('doc-end-time').value; if (st0 && et0 && et0 <= st0) return akmAlert(DOC_TIME_MSG); }

    if (isTime) {
        const st = document.getElementById('doc-start-time').value;
        const et = document.getElementById('doc-end-time').value;
        if (!st || !et) return akmAlert('시작시간과 종료시간을 선택해주세요.');
    }

    // 재직증명서: 매수를 reason에 자동 기록
    if (currentDocType === 'employment') {
        const count = Number(document.getElementById('doc-employment-count').value) || 1;
        reason = `발급 매수: ${count}부`;
    }

    const body = {
        type: currentDocType,
        subType: selectedDocSubType,
        approverId: Number(approverId),
        startDate,
        endDate: hasEndDate ? endDate || startDate : startDate,
        reason
    };
    if (isTime) {
        body.startTime = document.getElementById('doc-start-time').value;
        body.endTime = document.getElementById('doc-end-time').value;
    }

    const unlockDoc = docLockBtn(document.getElementById('doc-submit'));
    if (!unlockDoc) return;   // 이미 보내는 중(두 번 눌림)
    try {
        await api('/api/documents', 'POST', body);
        unlockDoc();
        akmAlert('서류가 제출되었습니다.');

        document.getElementById('doc-start-date').value = '';
        document.getElementById('doc-end-date').value = '';
        document.getElementById('doc-reason').value = '';
        if (isTime) {
            document.getElementById('doc-start-time').value = '';
            document.getElementById('doc-end-time').value = '';
            document.getElementById('doc-time-hours').textContent = '';
        }

        const me = await api('/api/auth/me');
        currentUser = me;
        localStorage.setItem('jwt_user', JSON.stringify(me));
        document.getElementById('annual-leave-count').textContent = formatLeave(me.annualLeave);

        await renderDocList();
        if (currentUser.role === 'admin') await renderApprovalList();
    } catch (err) {
        unlockDoc();
        akmAlert('제출 실패: ' + err.message);
    }
});

// 서류 목록 렌더링
async function renderDocList() {
    try {
        const docs = await api(`/api/documents?type=${currentDocType}&mine=true`);
        const tbody = document.getElementById('doc-list');

        if (docs.length === 0) {
            tbody.innerHTML = '<tr class="empty-row"><td colspan="6">서류가 없습니다.</td></tr>';
            return;
        }

        const isAdmin = currentUser?.role === 'admin';

        tbody.innerHTML = docs.map(d => {
            const isCancelled = d.status === 'cancelled';   // #1172 취소 승인된 서류 = 회색 「취소」(종전 「대기중」으로 찍힘) · 관리 칸 빈칸
            const statusClass = d.status === 'approved' ? 'status-approved' : d.status === 'rejected' ? 'status-rejected' : isCancelled ? 'status-cancelled' : 'status-pending';
            const statusLabel = d.status === 'approved' ? '승인' : d.status === 'rejected' ? '반려' : isCancelled ? '취소' : '대기중';
            let dateStr = d.startDate === d.endDate ? d.startDate : `${d.startDate} ~ ${d.endDate}`;
            if (d.subType === '시간차' && d.startTime && d.endTime) {
                dateStr += ` (${d.startTime}~${d.endTime})`;
            }

            const isMine = d.applicantId === currentUser?.id;
            const isMyApproval = d.approverId === currentUser?.id;
            // 수정: 대기중/반려 → 본인, 승인 → 결재자
            const canEdit = (d.status === 'pending' && isMine) || (d.status === 'rejected' && isMine) || (d.status === 'approved' && isMyApproval);
            // 삭제: 대기중/반려 → 본인 또는 결재자, 승인 → 결재자만
            // #1172 취소된 서류 = 삭제 단추 없음(서버 삭제가 반려 아니면 연차를 또 돌려줌 · 취소 때 이미 복구)
            const canDelete = !isCancelled && ((d.status === 'approved' && isMyApproval) || (d.status !== 'approved' && (isMine || isMyApproval)));

            let actions = '';
            if (canEdit) actions += `<button class="btn-view" onclick="openEditDocument(${d.id})">${d.status === 'rejected' ? '재제출' : '수정'}</button>`;
            if (canDelete) actions += `<button class="btn-danger" onclick="deleteDocument(${d.id})">삭제</button>`;

            return `<tr>
                <td>${d.subType}</td>
                <td>${dateStr}</td>
                <td>${d.reason || '-'}</td>
                <td>${d.approverName || '-'}</td>
                <td><span class="status-badge ${statusClass}">${statusLabel}</span></td>
                <td>${actions}</td>
            </tr>`;
        }).join('');
    } catch (err) {
        console.error('renderDocList error:', err);
    }
}

// 결재 대기 목록 (관리자) - pending + modification_pending
async function renderApprovalList() {
    try {
        const docs = await api('/api/documents?status=pending');
        const tbody = document.getElementById('approval-pending-list');

        if (docs.length === 0) {
            tbody.innerHTML = '<tr class="empty-row"><td colspan="5">대기 중인 결재가 없습니다.</td></tr>';
            return;
        }

        const typeLabels = { vacation: '휴가', attendance: '근태', reason: '시말서', employment: '재직증명서' };

        tbody.innerHTML = docs.map(d => {
            let dateStr = d.startDate === d.endDate ? d.startDate : `${d.startDate} ~ ${d.endDate}`;
            // 시간차 휴가: 시간 표기 추가
            if (d.subType === '시간차' && d.startTime && d.endTime) {
                dateStr += ` (${d.startTime}~${d.endTime})`;
            }
            const isMod = d.status === 'modification_pending';
            let modBadge = '';
            if (isMod) {
                const badgeClass = d.modificationType === 'cancel' ? 'mod-badge-cancel' : 'mod-badge-modify';
                const badgeLabel = d.modificationType === 'cancel' ? '취소요청' : '수정요청';
                modBadge = ` <span class="${badgeClass}">${badgeLabel}</span>`;
            }

            let infoHtml = d.reason || '-';
            if (isMod) {
                infoHtml = `<div style="font-size:12px;">${d.modificationReason || '-'}</div>`;
                if (d.modificationType === 'modify') {
                    let newDate = d.newStartDate === d.newEndDate ? d.newStartDate : `${d.newStartDate} ~ ${d.newEndDate}`;
                    if (d.subType === '시간차' && d.newStartTime && d.newEndTime) {
                        newDate += ` (${d.newStartTime}~${d.newEndTime})`;
                    }
                    infoHtml += `<div style="font-size:11px; color:var(--primary); margin-top:2px;">변경: ${newDate}</div>`;
                }
            }

            const approveFunc = isMod ? `approveModification(${d.id})` : `approveDocument(${d.id})`;
            const rejectFunc = isMod ? `rejectModification(${d.id})` : `rejectDocument(${d.id})`;

            return `<tr>
                <td>${typeLabels[d.type] || d.type} - ${d.subType}${modBadge}</td>
                <td>${d.applicantPosition ? d.applicantPosition + ' ' : ''}${d.applicantName}</td>
                <td>${dateStr}</td>
                <td>${infoHtml}</td>
                <td>
                    <button class="btn-approve" onclick="${approveFunc}">승인</button>
                    <button class="btn-reject" onclick="${rejectFunc}">반려</button>
                </td>
            </tr>`;
        }).join('');
    } catch (err) {
        console.error('renderApprovalList error:', err);
    }
}

// 내 승인 완료 목록
async function renderMyApprovedList() {
    try {
        const docs = await api('/api/documents?mine=true');
        const approved = docs.filter(d => d.status === 'approved' || d.status === 'modification_pending');
        const tbody = document.getElementById('my-approved-list');

        if (approved.length === 0) {
            tbody.innerHTML = '<tr class="empty-row"><td colspan="6">승인 완료된 서류가 없습니다.</td></tr>';
            return;
        }

        const typeLabels = { vacation: '휴가', attendance: '근태', reason: '시말서', employment: '재직증명서' };

        tbody.innerHTML = approved.map(d => {
            let dateStr = d.startDate === d.endDate ? d.startDate : `${d.startDate} ~ ${d.endDate}`;
            if (d.subType === '시간차' && d.startTime && d.endTime) {
                dateStr += ` (${d.startTime}~${d.endTime})`;
            }
            const processedDate = d.processedAt ? akmDate(d.processedAt) : '-';

            let statusHtml = '<span class="status-badge status-approved">승인</span>';
            let actionHtml = `<button class="btn-mod-request" onclick="openModRequestModal(${d.id})">수정요청</button>`;
            if (d.status === 'modification_pending') {
                const badgeClass = d.modificationType === 'cancel' ? 'mod-badge-cancel' : 'mod-badge-modify';
                const badgeLabel = d.modificationType === 'cancel' ? '취소대기' : '수정대기';
                statusHtml = `<span class="${badgeClass}">${badgeLabel}</span>`;
                actionHtml = '<span style="font-size:12px; color:var(--text-light);">대기중</span>';
            }

            return `<tr>
                <td>${typeLabels[d.type] || d.type} - ${d.subType}</td>
                <td>${dateStr}</td>
                <td>${d.reason || '-'}</td>
                <td>${processedDate}</td>
                <td>${statusHtml}</td>
                <td>${actionHtml}</td>
            </tr>`;
        }).join('');
    } catch (err) {
        console.error('renderMyApprovedList error:', err);
    }
}

// 서류 삭제
window.deleteDocument = async function(id) {
    if (!confirm('정말 삭제하시겠습니까?\n연차가 차감된 경우 자동 복구됩니다.')) return;
    try {
        await api(`/api/documents/${id}`, 'DELETE');
        const me = await api('/api/auth/me');
        currentUser = me;
        localStorage.setItem('jwt_user', JSON.stringify(me));
        document.getElementById('annual-leave-count').textContent = formatLeave(me.annualLeave);
        await renderDocList();
        if (currentUser.role === 'admin') await renderApprovalList();
    } catch (err) {
        akmAlert('삭제 실패: ' + err.message);
    }
};

// 서류 수정 모달
window.openEditDocument = async function(id) {
    try {
        const docs = await api(`/api/documents?type=${currentDocType}&mine=true`);
        const doc = docs.find(d => d.id === id);
        if (!doc) {
            // 관리자가 다른 사람 서류 수정 시
            const allDocs = await api('/api/documents');
            const found = allDocs.find(d => d.id === id);
            if (!found) return akmAlert('서류를 찾을 수 없습니다.');
            showEditDocModal(found);
        } else {
            showEditDocModal(doc);
        }
    } catch (err) {
        akmAlert('서류 정보 로드 실패: ' + err.message);
    }
};

async function showEditDocModal(doc) {
    const approvers = await api('/api/users/approvers');
    const editApprover = approvers.length > 0 ? approvers[0] : null;

    const typeMap = {
        vacation: { label: '휴가종류', options: ['연차','시간차','병가'] },
        attendance: { label: '종류', options: ['휴직','예비군','병가','기타'] },
        reason: { label: '종류', options: ['지각','미출근','조퇴','기타'] }
    };
    const typeInfo = typeMap[doc.type] || { label: '종류', options: [doc.subType] };

    const showEndDate = doc.type === 'vacation' && (doc.subType === '연차' || doc.subType === '병가' || doc.subType === '시간차');

    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay';
    overlay.id = 'edit-doc-modal';
    overlay.dataset.docType = doc.type || ''; overlay.dataset.st = doc.startTime || ''; overlay.dataset.et = doc.endTime || ''; overlay.dataset.ded = String(doc.deductedLeave ?? '');   // #1185-2 미리 보기 재료(서버 PUT 은 시간을 옛 서류 값으로 씀)
    overlay.innerHTML = `
        <div class="modal" style="max-width:480px;">
            <button class="modal-close" onclick="closeEditDocModal()">&times;</button>
            <h3>${doc.status === 'rejected' ? '서류 재제출' : '서류 수정'}</h3>
            <div class="form-group">
                <label>${typeInfo.label}</label>
                <div class="btn-group" id="edit-doc-subtype-group">
                    ${typeInfo.options.map(o => `<button class="btn-toggle ${o === doc.subType ? 'active' : ''}" data-value="${o}" onclick="selectEditSubType(this)">${o}</button>`).join('')}
                </div>
            </div>
            <div class="form-row" style="gap:12px;">
                <div class="form-group">
                    <label>시작일</label>
                    <input type="text" id="edit-doc-start" class="form-input akm-date" value="${doc.startDate}" readonly autocomplete="off" placeholder="날짜 선택">
                </div>
                <div class="form-group" id="edit-doc-end-group" style="${showEndDate ? '' : 'display:none;'}">
                    <label>종료일</label>
                    <input type="text" id="edit-doc-end" class="form-input akm-date" value="${doc.endDate || doc.startDate}" readonly autocomplete="off" placeholder="날짜 선택">
                </div>
            </div>
            <p id="edit-doc-deduct-preview" class="doc-deduct-preview" hidden aria-live="polite"></p>
            <div class="form-group">
                <label>사유</label>
                <textarea id="edit-doc-reason" class="form-input" rows="3">${doc.reason || ''}</textarea>
            </div>
            <div class="form-group">
                <label>결재라인</label>
                <div class="expense-approval-line" id="edit-doc-approval-line">
                    <div class="expense-approval-step">
                        <span class="step-label">신청자</span>
                        <span class="step-name">${currentUser.name}</span>
                        <span class="step-position">${currentUser.position || ''}</span>
                    </div>
                    ${editApprover ? `<span class="expense-approval-arrow">→</span>
                    <div class="expense-approval-step">
                        <span class="step-label">결재</span>
                        <span class="step-name">${editApprover.name}</span>
                        <span class="step-position">${editApprover.position || ''}</span>
                    </div>` : ''}
                </div>
            </div>
            <button class="btn-primary" style="width:100%;" onclick="submitEditDocument(${doc.id}, '${doc.type}')">${doc.status === 'rejected' ? '재제출' : '수정 저장'}</button>
        </div>
    `;
    document.body.appendChild(overlay);
    overlay.addEventListener('click', (e) => { if (e.target === overlay) closeEditDocModal(); });

    // 종류 변경 시 종료일 표시 토글 (휴가만)
    if (doc.type === 'vacation') {
        updateEditEndDateVisibility();
    }
    updateEditDeductPreview();
}

// #1185-2 수정 창 「차감될 연차」 — 서버 PUT /api/documents/:id 식(수기 이력 = 음수 차감은 다시 계산 안 함 → 표시 안 함)
function updateEditDeductPreview() {
    const ov = document.getElementById('edit-doc-modal'), el = document.getElementById('edit-doc-deduct-preview');
    if (!ov || !el) return;
    const sub = document.querySelector('#edit-doc-subtype-group .btn-toggle.active')?.dataset.value;
    if (!sub || ov.dataset.docType !== 'vacation' || Number(ov.dataset.ded) < 0) { el.hidden = true; el.textContent = ''; return; }
    const s = document.getElementById('edit-doc-start').value, e = document.getElementById('edit-doc-end').value || s;
    if (sub === '연차' && docRangeBad(s, e)) { el.textContent = DOC_RANGE_MSG; el.hidden = false; return; }
    el.textContent = docDeductText(docDeductDays(sub, s, e, ov.dataset.st, ov.dataset.et));
    el.hidden = !el.textContent;
}

window.selectEditSubType = function(btn) {
    btn.parentElement.querySelectorAll('.btn-toggle').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    updateEditEndDateVisibility();
    updateEditDeductPreview();
};

function updateEditEndDateVisibility() {
    const activeBtn = document.querySelector('#edit-doc-subtype-group .btn-toggle.active');
    const endGroup = document.getElementById('edit-doc-end-group');
    if (activeBtn && endGroup) {
        const val = activeBtn.dataset.value;
        endGroup.style.display = (val === '연차' || val === '병가' || val === '시간차') ? '' : 'none';
    }
}

window.closeEditDocModal = function() {
    const modal = document.getElementById('edit-doc-modal');
    if (modal) modal.remove();
};

window.submitEditDocument = async function(id, type) {
    const subType = document.querySelector('#edit-doc-subtype-group .btn-toggle.active')?.dataset.value;
    const startDate = document.getElementById('edit-doc-start').value;
    const endDate = document.getElementById('edit-doc-end').value || startDate;
    const reason = document.getElementById('edit-doc-reason').value;
    if (!startDate) return akmAlert('시작일을 입력하세요.');
    const editEndGroup = document.getElementById('edit-doc-end-group');
    if ((!editEndGroup || editEndGroup.style.display !== 'none') && docRangeBad(startDate, endDate)) return akmAlert(DOC_RANGE_MSG);   // #1185
    const editBtn = document.querySelector('#edit-doc-modal [onclick^="submitEditDocument"]');
    const unlockEdit = editBtn ? docLockBtn(editBtn) : () => {};
    if (!unlockEdit) return;   // 이미 보내는 중(두 번 눌림)
    let editApprovers = [];
    try { editApprovers = await api('/api/users/approvers'); } catch (e) { unlockEdit(); return akmAlert('수정 실패: ' + e.message); }
    const approverId = editApprovers.length > 0 ? editApprovers[0].id : null;

    if (!approverId) { unlockEdit(); return akmAlert('결재자 정보를 불러올 수 없습니다.'); }

    try {
        await api(`/api/documents/${id}`, 'PUT', { subType, startDate, endDate, reason, approverId: Number(approverId) });
        unlockEdit();
        closeEditDocModal();
        const me = await api('/api/auth/me');
        currentUser = me;
        localStorage.setItem('jwt_user', JSON.stringify(me));
        document.getElementById('annual-leave-count').textContent = formatLeave(me.annualLeave);
        await renderDocList();
        if (currentUser.role === 'admin') await renderApprovalList();
        akmAlert(type === 'rejected' ? '재제출되었습니다.' : '수정되었습니다.');
    } catch (err) {
        unlockEdit();
        akmAlert('수정 실패: ' + err.message);
    }
};

// 수정요청 모달
window.openModRequestModal = function(id) {
    const docs = [];
    // mine 데이터에서 찾기
    const tbody = document.getElementById('my-approved-list');
    // API에서 다시 가져옴
    api('/api/documents?mine=true').then(allDocs => {
        const doc = allDocs.find(d => d.id === id);
        if (!doc) return akmAlert('서류를 찾을 수 없습니다.');

        document.getElementById('mod-doc-id').value = id;
        const typeLabels = { vacation: '휴가', attendance: '근태', reason: '시말서', employment: '재직증명서' };
        let dateStr = doc.startDate === doc.endDate ? doc.startDate : `${doc.startDate} ~ ${doc.endDate}`;
        if (doc.subType === '시간차' && doc.startTime && doc.endTime) dateStr += ` (${doc.startTime}~${doc.endTime})`;

        document.getElementById('mod-original-info').innerHTML =
            `<strong>기존 내용</strong><br>유형: ${typeLabels[doc.type] || doc.type} - ${doc.subType}<br>기간: ${dateStr}<br>사유: ${doc.reason || '-'}`;

        document.getElementById('mod-start-date').value = doc.startDate;
        document.getElementById('mod-end-date').value = doc.endDate;
        document.getElementById('mod-start-time').value = doc.startTime || '';
        document.getElementById('mod-end-time').value = doc.endTime || '';
        document.getElementById('mod-reason').value = '';
        document.querySelector('input[name="mod-type"][value="modify"]').checked = true;

        // 시간차면 시간 필드 표시
        document.getElementById('mod-time-fields').style.display = doc.subType === '시간차' ? '' : 'none';
        document.getElementById('mod-date-fields').style.display = '';

        document.getElementById('mod-request-modal').style.display = '';
    });
};

window.toggleModFields = function() {
    const type = document.querySelector('input[name="mod-type"]:checked').value;
    document.getElementById('mod-date-fields').style.display = type === 'modify' ? '' : 'none';
};

window.submitModRequest = async function() {
    const id = document.getElementById('mod-doc-id').value;
    const modificationType = document.querySelector('input[name="mod-type"]:checked').value;
    const modificationReason = document.getElementById('mod-reason').value.trim();
    if (!modificationReason) { akmAlert('사유를 입력해주세요.'); return; }

    const body = { modification_type: modificationType, modification_reason: modificationReason };
    if (modificationType === 'modify') {
        body.new_start_date = document.getElementById('mod-start-date').value;
        body.new_end_date = document.getElementById('mod-end-date').value;
        body.new_start_time = document.getElementById('mod-start-time').value || null;
        body.new_end_time = document.getElementById('mod-end-time').value || null;
        if (docRangeBad(body.new_start_date, body.new_end_date)) return akmAlert(DOC_RANGE_MSG);   // #1185
    }
    const unlockMod = docLockBtn(document.querySelector('#mod-request-modal [onclick^="submitModRequest"]')) || (document.querySelector('#mod-request-modal [onclick^="submitModRequest"]') ? null : () => {});
    if (!unlockMod) return;   // 이미 보내는 중(두 번 눌림)

    try {
        await api(`/api/documents/${id}/request-modification`, 'PUT', body);
        unlockMod();
        document.getElementById('mod-request-modal').style.display = 'none';
        await renderMyApprovedList();
        if (currentUser.role === 'admin') await renderApprovalList();
        akmAlert('수정 요청이 제출되었습니다.');
    } catch (err) { unlockMod(); akmAlert('요청 실패: ' + err.message); }
};

// 수정 요청 승인/반려
window.approveModification = async function(id) {
    if (!confirm('수정/취소 요청을 승인하시겠습니까?')) return;
    try {
        await api(`/api/documents/${id}/approve-modification`, 'PUT');
        await renderApprovalList();
        await renderMyApprovedList();
        await renderDocList();
        const me = await api('/api/auth/me');
        currentUser = me;
        localStorage.setItem('jwt_user', JSON.stringify(me));
        document.getElementById('annual-leave-count').textContent = formatLeave(me.annualLeave);
        akmAlert('수정 요청이 승인되었습니다.');
    } catch (err) { akmAlert('승인 실패: ' + err.message); }
};

window.rejectModification = async function(id) {
    if (!confirm('수정/취소 요청을 반려하시겠습니까?\n기존 승인 내용이 유지됩니다.')) return;
    try {
        await api(`/api/documents/${id}/reject-modification`, 'PUT');
        await renderApprovalList();
        await renderMyApprovedList();
        akmAlert('수정 요청이 반려되었습니다. 기존 승인 내용이 유지됩니다.');
    } catch (err) { akmAlert('반려 실패: ' + err.message); }
};

// 결재 승인
window.approveDocument = async function(id) {
    if (!confirm('승인하시겠습니까?')) return;
    try {
        await api(`/api/documents/${id}/approve`, 'PUT');
        await renderApprovalList();
        await renderDocList();
        akmAlert('승인되었습니다.');
    } catch (err) {
        akmAlert('승인 실패: ' + err.message);
    }
};

// 결재 반려
window.rejectDocument = async function(id) {
    if (!confirm('반려하시겠습니까?\n연차가 차감된 경우 복구됩니다.')) return;
    try {
        await api(`/api/documents/${id}/reject`, 'PUT');
        await renderApprovalList();
        await renderDocList();
        const me = await api('/api/auth/me');
        currentUser = me;
        localStorage.setItem('jwt_user', JSON.stringify(me));
        document.getElementById('annual-leave-count').textContent = formatLeave(me.annualLeave);
        akmAlert('반려되었습니다.');
    } catch (err) {
        akmAlert('반려 실패: ' + err.message);
    }
};

// =============================================
// 승인 이력 (관리자 전용)
// =============================================

async function loadHistoryFilters() {
    try {
        const users = await api('/api/users');
        const select = document.getElementById('history-employee');
        select.innerHTML = '<option value="">전체</option>' +
            users.map(u =>
                `<option value="${u.id}">${u.position ? u.position + ' ' : ''}${u.name}</option>`
            ).join('');
    } catch (err) {
        console.error('loadHistoryFilters error:', err);
    }
}

let selectedLeaveEmpId = null;

async function renderLeaveSummary() {
    try {
        const data = await api('/api/users/leave-summary');
        const grid = document.getElementById('leave-summary-grid');

        if (data.length === 0) {
            grid.innerHTML = '<p style="color:var(--text-light);">직원 데이터가 없습니다.</p>';
            return;
        }

        grid.innerHTML = data.map(emp => {
            const total = emp.annualLeave + emp.usedLeave + emp.pendingLeave;
            const isSelected = selectedLeaveEmpId === emp.id;
            return `
                <div class="leave-summary-card ${isSelected ? 'selected' : ''}" onclick="clickLeaveCard(${emp.id})" style="cursor:pointer;">
                    <div class="emp-name">${emp.name}</div>
                    <div class="emp-position">${emp.position || ''}</div>
                    <div class="leave-numbers">
                        <div>총<span class="num">${formatLeave(total)}</span></div>
                        <div>사용<span class="num used">${formatLeave(emp.usedLeave)}</span></div>
                        <div>잔여<span class="num remaining">${formatLeave(emp.annualLeave)}</span></div>
                        <div>대기<span class="num pending">${formatLeave(emp.pendingLeave)}</span></div>
                    </div>
                </div>
            `;
        }).join('');
    } catch (err) {
        console.error('renderLeaveSummary error:', err);
    }
}

window.clickLeaveCard = function(empId) {
    if (selectedLeaveEmpId === empId) {
        // 같은 카드 다시 클릭 → 해제 (전체 보기)
        selectedLeaveEmpId = null;
        document.getElementById('history-employee').value = '';
    } else {
        selectedLeaveEmpId = empId;
        document.getElementById('history-employee').value = empId;
    }
    // 카드 선택 상태 업데이트
    document.querySelectorAll('.leave-summary-card').forEach(card => {
        card.classList.toggle('selected', card.onclick.toString().includes(selectedLeaveEmpId));
    });
    renderLeaveSummary();
    searchDocHistory();
};

window.searchDocHistory = async function() {
    try {
        const employeeId = document.getElementById('history-employee').value;
        const startDate = document.getElementById('history-start-date').value;
        const endDate = document.getElementById('history-end-date').value;
        const type = document.getElementById('history-type').value;

        let url = '/api/documents/history?';
        const params = [];
        if (employeeId) params.push(`employeeId=${employeeId}`);
        if (startDate) params.push(`startDate=${startDate}`);
        if (endDate) params.push(`endDate=${endDate}`);
        if (type) params.push(`type=${type}`);
        url += params.join('&');

        const docs = await api(url);
        renderDocHistory(docs);
    } catch (err) {
        console.error('searchDocHistory error:', err);
    }
};

function renderDocHistory(docs) {
    window._lastDocHistory = docs || [];
    const tbody = document.getElementById('doc-history-list');
    const typeLabels = { vacation: '휴가', attendance: '근태', reason: '시말서', employment: '재직증명서', leave_adjustment: '연차 조정' };

    if (!docs || docs.length === 0) {
        tbody.innerHTML = '<tr class="empty-row"><td colspan="9">검색 결과가 없습니다.</td></tr>';
        return;
    }

    tbody.innerHTML = docs.map(d => {
        // 연차 조정 타입 특별 처리
        if (d.isLeaveAdjustment || d.type === 'leave_adjustment') {
            const adj = d.deductedLeave;
            const adjSign = adj > 0 ? '+' : '';
            const processedDate = d.processedAt ? akmDate(d.processedAt) : '-';
            return `<tr>
                <td>연차 조정 ${adjSign}${adj}일</td>
                <td>${d.applicantPosition ? d.applicantPosition + ' ' : ''}${d.applicantName}</td>
                <td>-</td>
                <td>${d.reason || '-'}</td>
                <td>${adjSign}${adj}일</td>
                <td>${d.approverName || '-'}</td>
                <td><span class="status-badge status-approved">완료</span></td>
                <td>${processedDate}</td>
                <td></td>
            </tr>`;
        }

        const statusClass = d.status === 'approved' ? 'status-approved' : 'status-rejected';
        const statusLabel = d.status === 'approved' ? '승인' : '반려';
        const sd = d.startDate ? akmDate(d.startDate) : '';
        const ed = d.endDate ? akmDate(d.endDate) : '';
        let dateStr = sd === ed || !ed ? sd : `${sd} ~ ${ed}`;
        if (d.subType === '시간차' && d.startTime && d.endTime) {
            dateStr += ` (${d.startTime}~${d.endTime})`;
        }
        const processedDate = d.processedAt ? akmDate(d.processedAt) : '-';
        const deducted = formatDeductedLeave(d);

        return `<tr>
            <td>${typeLabels[d.type] || d.type} - ${d.subType}</td>
            <td>${d.applicantPosition ? d.applicantPosition + ' ' : ''}${d.applicantName}</td>
            <td>${dateStr}</td>
            <td>${d.reason || '-'}</td>
            <td>${deducted}</td>
            <td>${d.approverName || '-'}</td>
            <td><span class="status-badge ${statusClass}">${statusLabel}</span></td>
            <td>${processedDate}</td>
            <td>
                <button class="btn-view-items" onclick="viewDocDetail(${d.id})">상세</button>
                ${currentUser.position === '대표' ? `<button class="btn-view-items" onclick="deleteDocHistory(${d.id})" style="color:#dc2626; margin-left:4px;">삭제</button>` : ''}
            </td>
        </tr>`;
    }).join('');
}

// 승인이력 삭제 (대표 전용)
window.deleteDocHistory = async function(id) {
    if (!confirm('이 승인 이력을 삭제하시겠습니까?\n차감된 연차도 복구됩니다.')) return;
    try {
        await api(`/api/documents/${id}`, 'DELETE');
        showToast('이력이 삭제되었습니다');
        searchDocHistory();
        renderLeaveSummary();
    } catch (err) {
        akmAlert('삭제 실패: ' + err.message);
    }
};

// #577: 서류 한 건 찾기 — 관리자는 이력(history · adminOnly) · 직원은 본인 서류(mine)에서(승인·반려된 것만)
async function docFindOne(id) {
    const docs = (currentUser && currentUser.role === 'admin')
        ? await api('/api/documents/history?')
        : (await api('/api/documents?mine=true')).filter(x => x.status === 'approved' || x.status === 'rejected');
    return docs.find(doc => doc.id === id);
}

// 기안서류 개별 상세 모달
window.viewDocDetail = async function(id) {
    try {
        const d = await docFindOne(id);
        if (!d) { akmAlert('문서를 찾을 수 없습니다.'); return; }

        const typeLabels = { vacation: '휴가', attendance: '근태', reason: '시말서', employment: '재직증명서' };
        const typeLabel = `${typeLabels[d.type] || d.type} - ${d.subType}`;

        // 날짜 포맷
        const sd = d.startDate ? akmDate(d.startDate) : '';
        const ed = d.endDate ? akmDate(d.endDate) : '';
        let dateStr = sd === ed || !ed ? sd : `${sd} ~ ${ed}`;
        if (d.subType === '시간차' && d.startTime && d.endTime) dateStr += ` (${d.startTime}~${d.endTime})`;

        const deducted = formatDeductedLeave(d);

        const statusClass = d.status === 'approved' ? 'status-approved' : 'status-rejected';
        const statusLabel = d.status === 'approved' ? '승인' : '반려';
        const processedDate = d.processedAt ? akmDate(d.processedAt) : '-';

        // 결재란 도장 이미지 조회
        const sigIds = [d.applicantId];
        if (d.approverId) sigIds.push(d.approverId);
        const sigResults = await Promise.all(
            [...new Set(sigIds)].map(uid => api(`/api/users/${uid}/signature`).catch(() => ({ signatureImage: null })))
        );
        const sigMap = {};
        [...new Set(sigIds)].forEach((uid, i) => { sigMap[uid] = sigResults[i].signatureImage; });

        function stampBox(label, userId, name, isApproved, fallbackText) {
            const sig = sigMap[userId];
            let stampContent;
            if (isApproved && sig) stampContent = `<img src="${sig}" style="width:45px;height:45px;object-fit:contain;" alt="도장">`;
            else if (isApproved) stampContent = `<div class="stamp-area approved">${fallbackText}</div>`;
            else stampContent = `<div class="stamp-area">${fallbackText}</div>`;
            return `<div class="expense-stamp-box"><div class="stamp-label">${label}</div>${stampContent}<div class="stamp-name">${name}</div></div>`;
        }

        const approvalHtml = `<div class="expense-detail-approval">
            ${stampBox('신청자', d.applicantId, `${d.applicantPosition || ''} ${d.applicantName}`, true, '신청')}
            ${d.approverId ? stampBox('결재', d.approverId, d.approverName || '', d.status === 'approved', statusLabel) : ''}
        </div>`;

        const overlay = document.createElement('div');
        overlay.className = 'modal-overlay';
        overlay.innerHTML = `
            <div class="modal" style="max-width:520px;">
                <button class="modal-close" onclick="this.closest('.modal-overlay').remove()">×</button>
                <h3 style="text-align:center;margin-bottom:12px;">기안서류 상세</h3>
                ${d.status === 'approved'
                    ? '<div class="doc-steps"><span class="dstep done"><i>✓</i>작성</span><span class="dline done"></span><span class="dstep done"><i>✓</i>대표 승인</span><span class="dline done"></span><span class="dstep done"><i>✓</i>완료</span></div>'
                    : '<div class="doc-steps"><span class="dstep done"><i>✓</i>작성</span><span class="dline done"></span><span class="dstep rejected"><i>✕</i>반려</span></div>'}
                ${approvalHtml}
                <div style="margin:16px 0;line-height:2;">
                    <div><strong>유형:</strong> ${typeLabel}</div>
                    <div><strong>신청자:</strong> ${d.applicantPosition ? d.applicantPosition + ' ' : ''}${d.applicantName}</div>
                    <div><strong>기간:</strong> ${dateStr}</div>
                    <div><strong>사유:</strong> ${d.reason || '-'}</div>
                    <div><strong>차감일수:</strong> ${deducted}</div>
                    <div><strong>상태:</strong> <span class="status-badge ${statusClass}">${statusLabel}</span></div>
                    <div><strong>처리일:</strong> ${processedDate}</div>
                </div>
                <div style="display:flex;justify-content:center;gap:8px;margin-top:16px;">
                    <button class="btn-primary" onclick="downloadDocPDF(${d.id})" style="padding:8px 16px;">PDF 다운로드</button>
                    <button class="btn-secondary" onclick="downloadDocExcel(${d.id})" style="padding:8px 16px;">엑셀 다운로드</button>
                    <button class="btn-outline" onclick="this.closest('.modal-overlay').remove()" style="padding:8px 16px;">닫기</button>
                </div>
            </div>
        `;
        overlay.addEventListener('click', (e) => { if (e.target === overlay) overlay.remove(); });
        document.body.appendChild(overlay);
    } catch (err) { akmAlert('상세 조회 실패: ' + err.message); }
};

// 재직증명서 전용 PDF 양식 (표준 양식)
async function renderEmploymentCertPDF(d) {
    // 발급일자: 처리일 우선, 없으면 오늘
    const issueDate = d.processedAt ? new Date(d.processedAt) : new Date();
    const issueDateStr = `${issueDate.getFullYear()}년 ${String(issueDate.getMonth() + 1).padStart(2, '0')}월 ${String(issueDate.getDate()).padStart(2, '0')}일`;

    // 발급 매수 파싱 (reason에 "발급 매수: N부"로 저장됨)
    const countMatch = (d.reason || '').match(/(\d+)\s*부/);
    const issueCount = countMatch ? countMatch[1] : '1';
    const purpose = d.subType || '-';

    const container = document.createElement('div');
    container.style.cssText = 'position:fixed;left:-9999px;top:0;width:794px;background:#fff;padding:50px 60px;box-sizing:border-box;font-family:"Malgun Gothic","맑은 고딕","Apple SD Gothic Neo",sans-serif;color:#000;';
    container.innerHTML = `
        <div style="min-height:1000px;position:relative;padding:30px 0;">
            <h1 style="text-align:center;font-size:34px;letter-spacing:18px;margin:30px 0 60px 0;font-weight:bold;">재 직 증 명 서</h1>

            <table style="width:100%;border-collapse:collapse;border-top:2px solid #000;border-bottom:2px solid #000;margin-bottom:50px;font-size:16px;">
                <tr style="border-bottom:1px solid #999;">
                    <td style="width:140px;padding:14px 18px;background:#f5f5f5;font-weight:bold;text-align:center;border-right:1px solid #999;">성       명</td>
                    <td style="padding:14px 20px;">${d.applicantName || ''}</td>
                </tr>
                <tr style="border-bottom:1px solid #999;">
                    <td style="padding:14px 18px;background:#f5f5f5;font-weight:bold;text-align:center;border-right:1px solid #999;">소       속</td>
                    <td style="padding:14px 20px;">제주아꼼이네 농업회사법인(주)</td>
                </tr>
                <tr style="border-bottom:1px solid #999;">
                    <td style="padding:14px 18px;background:#f5f5f5;font-weight:bold;text-align:center;border-right:1px solid #999;">직       급</td>
                    <td style="padding:14px 20px;">${d.applicantPosition || '-'}</td>
                </tr>
                <tr style="border-bottom:1px solid #999;">
                    <td style="padding:14px 18px;background:#f5f5f5;font-weight:bold;text-align:center;border-right:1px solid #999;">발 급 용 도</td>
                    <td style="padding:14px 20px;">${purpose}</td>
                </tr>
                <tr>
                    <td style="padding:14px 18px;background:#f5f5f5;font-weight:bold;text-align:center;border-right:1px solid #999;">발 급 매 수</td>
                    <td style="padding:14px 20px;">${issueCount} 부</td>
                </tr>
            </table>

            <p style="font-size:17px;line-height:2;margin:40px 0;text-align:center;">위 사람은 본사에 위와 같이 재직 중임을 증명합니다.</p>

            <p style="font-size:18px;text-align:center;margin-top:80px;letter-spacing:2px;">${issueDateStr}</p>

            <div style="margin-top:80px;text-align:center;font-size:22px;font-weight:bold;letter-spacing:3px;display:flex;align-items:center;justify-content:center;gap:24px;">
                <span>제주아꼼이네 농업회사법인(주)</span>
                <span style="display:inline-flex;align-items:center;justify-content:center;width:95px;height:95px;border:1.5px dashed #9ca3af;border-radius:50%;background:#fff;color:#9ca3af;font-size:13px;font-weight:normal;letter-spacing:1px;">
                    (법인인감)
                </span>
            </div>

            <div style="position:absolute;bottom:0;left:0;right:0;text-align:center;color:#9ca3af;font-size:11px;padding-top:30px;border-top:1px solid #e5e7eb;margin-top:60px;">
                ※ 법인 인감도장 직인은 따로 법인직인대장에 기록 후 사용
            </div>
        </div>
    `;
    document.body.appendChild(container);

    const canvas = await html2canvas(container, { scale: 2, useCORS: true, backgroundColor: '#ffffff' });
    document.body.removeChild(container);

    const { jsPDF } = window.jspdf;
    const pdf = new jsPDF('p', 'mm', 'a4');
    const imgData = canvas.toDataURL('image/png');
    const pdfW = 210;
    const pdfH = (canvas.height * pdfW) / canvas.width;
    pdf.addImage(imgData, 'PNG', 0, 0, pdfW, pdfH);

    const dateForFile = `${issueDate.getFullYear()}${String(issueDate.getMonth() + 1).padStart(2, '0')}${String(issueDate.getDate()).padStart(2, '0')}`;
    pdf.save(`재직증명서_${d.applicantName}_${dateForFile}.pdf`);
}

// 기안서류 개별 PDF 다운로드
window.downloadDocPDF = async function(id) {
    try {
        const d = await docFindOne(id);
        if (!d) { akmAlert('문서를 찾을 수 없습니다.'); return; }

        // 재직증명서: 표준 양식으로 별도 처리
        if (d.type === 'employment') {
            await renderEmploymentCertPDF(d);
            return;
        }

        const typeLabels = { vacation: '휴가', attendance: '근태', reason: '시말서', employment: '재직증명서' };
        const docTitle = d.type === 'vacation' ? '휴가신청서' : d.type === 'attendance' ? '근태신청서' : '시말서';

        // 날짜 포맷
        const sd = d.startDate ? new Date(d.startDate) : null;
        const ed = d.endDate ? new Date(d.endDate) : null;
        let dateStr = '';
        if (sd) {
            dateStr = `${sd.getFullYear()}년 ${sd.getMonth() + 1}월 ${sd.getDate()}일`;
            if (ed && sd.getTime() !== ed.getTime()) dateStr += ` ~ ${ed.getFullYear()}년 ${ed.getMonth() + 1}월 ${ed.getDate()}일`;
            if (d.subType === '시간차' && d.startTime && d.endTime) dateStr += ` ${d.startTime} ~ ${d.endTime}`;
        }

        const deducted = formatDeductedLeave(d);

        const statusLabel = d.status === 'approved' ? '승인' : '반려';
        const processedDate = d.processedAt ? new Date(d.processedAt) : null;
        const processedStr = processedDate ? `${processedDate.getFullYear()}년 ${processedDate.getMonth() + 1}월 ${processedDate.getDate()}일` : '-';

        // 도장 이미지 조회
        const stamps = [];
        const sigIds = [d.applicantId];
        stamps.push({ label: '신청자', name: `${d.applicantPosition || ''} ${d.applicantName}`, status: '신청', userId: d.applicantId });
        if (d.approverId) {
            stamps.push({ label: '결재자', name: d.approverName || '', status: d.status === 'approved' ? '승인' : (d.status === 'rejected' ? '반려' : ''), userId: d.approverId });
            sigIds.push(d.approverId);
        }
        const sigResults = await Promise.all(
            [...new Set(sigIds)].map(uid => api(`/api/users/${uid}/signature`).catch(() => ({ signatureImage: null })))
        );
        const sigMap = {};
        [...new Set(sigIds)].forEach((uid, i) => { sigMap[uid] = sigResults[i].signatureImage; });

        const stampHtml = stamps.map(s => {
            const sig = sigMap[s.userId];
            let stampContent;
            if (s.status && sig) stampContent = `<img src="${sig}" style="width:50px;height:50px;object-fit:contain;" alt="도장">`;
            else if (s.status) stampContent = `<span style="font-size:16px;font-weight:bold;color:#dc2626;">${s.status}</span>`;
            else stampContent = '';
            return `<td style="width:90px;border:1px solid #000;padding:0;text-align:center;vertical-align:top;">
                <div style="background:#f3f4f6;padding:4px;font-size:12px;font-weight:bold;border-bottom:1px solid #000;">${s.label}</div>
                <div style="height:55px;display:flex;align-items:center;justify-content:center;">${stampContent}</div>
                <div style="padding:4px;font-size:12px;border-top:1px solid #000;background:#f9fafb;">${s.name}</div></td>`;
        }).join('');

        const container = document.createElement('div');
        container.style.cssText = 'position:fixed;left:-9999px;top:0;width:794px;background:#fff;padding:40px;box-sizing:border-box;font-family:"Malgun Gothic","맑은 고딕","Apple SD Gothic Neo",sans-serif;';
        container.innerHTML = `
            <div style="border:2px solid #000;padding:30px;min-height:1050px;position:relative;">
                <h1 style="text-align:center;font-size:26px;letter-spacing:12px;margin:0 0 20px 0;">${docTitle}</h1>
                <table style="border-collapse:collapse;margin-left:auto;margin-bottom:24px;">
                    <tr>${stampHtml}</tr>
                </table>
                <table style="width:100%;border-collapse:collapse;margin-bottom:20px;">
                    <tr><td style="padding:10px 0;font-weight:bold;width:100px;border-bottom:1px solid #ddd;">유형</td><td style="padding:10px 0;border-bottom:1px solid #ddd;">${typeLabels[d.type] || d.type} - ${d.subType}</td></tr>
                    <tr><td style="padding:10px 0;font-weight:bold;border-bottom:1px solid #ddd;">신청자</td><td style="padding:10px 0;border-bottom:1px solid #ddd;">${d.applicantPosition ? d.applicantPosition + ' ' : ''}${d.applicantName}</td></tr>
                    <tr><td style="padding:10px 0;font-weight:bold;border-bottom:1px solid #ddd;">기간</td><td style="padding:10px 0;border-bottom:1px solid #ddd;">${dateStr}</td></tr>
                    <tr><td style="padding:10px 0;font-weight:bold;border-bottom:1px solid #ddd;">사유</td><td style="padding:10px 0;border-bottom:1px solid #ddd;">${d.reason || '-'}</td></tr>
                    <tr><td style="padding:10px 0;font-weight:bold;border-bottom:1px solid #ddd;">차감일수</td><td style="padding:10px 0;border-bottom:1px solid #ddd;">${deducted}</td></tr>
                    <tr><td style="padding:10px 0;font-weight:bold;border-bottom:1px solid #ddd;">상태</td><td style="padding:10px 0;border-bottom:1px solid #ddd;">${statusLabel}</td></tr>
                    <tr><td style="padding:10px 0;font-weight:bold;">처리일</td><td style="padding:10px 0;">${processedStr}</td></tr>
                </table>
                <div style="position:absolute;bottom:20px;left:0;right:0;text-align:center;color:#6b7280;font-size:14px;">제주아꼼이네 농업회사법인(주)</div>
            </div>
        `;
        document.body.appendChild(container);

        const canvas = await html2canvas(container, { scale: 2, useCORS: true, backgroundColor: '#ffffff' });
        document.body.removeChild(container);

        const { jsPDF } = window.jspdf;
        const pdf = new jsPDF('p', 'mm', 'a4');
        const imgData = canvas.toDataURL('image/png');
        const pdfW = 210;
        const pdfH = (canvas.height * pdfW) / canvas.width;
        pdf.addImage(imgData, 'PNG', 0, 0, pdfW, pdfH);

        const dateForFile = d.startDate ? d.startDate.replace(/-/g, '').slice(0, 8) : '';
        pdf.save(`${docTitle}_${d.applicantName}_${d.subType}_${dateForFile}.pdf`);
    } catch (err) { akmAlert('PDF 다운로드 실패: ' + err.message); }
};

// 기안서류 개별 엑셀 다운로드
window.downloadDocExcel = function(id) {
    try {
        const docs = window._lastDocHistory || [];
        const d = docs.find(doc => doc.id === id);
        if (!d) { akmAlert('문서를 찾을 수 없습니다.'); return; }

        const typeLabels = { vacation: '휴가', attendance: '근태', reason: '시말서', employment: '재직증명서' };
        const typeLabel = `${typeLabels[d.type] || d.type} - ${d.subType}`;
        const docTitle = d.type === 'vacation' ? '휴가신청서' : d.type === 'attendance' ? '근태신청서' : d.type === 'employment' ? '재직증명서' : '시말서';

        const sd = d.startDate ? new Date(d.startDate).toLocaleDateString('ko-KR') : '';
        const ed = d.endDate ? new Date(d.endDate).toLocaleDateString('ko-KR') : '';
        let dateStr = sd === ed || !ed ? sd : `${sd} ~ ${ed}`;
        if (d.subType === '시간차' && d.startTime && d.endTime) dateStr += ` (${d.startTime}~${d.endTime})`;

        const deducted = formatDeductedLeave(d);

        const statusLabel = d.status === 'approved' ? '승인' : '반려';
        const processedDate = d.processedAt ? new Date(d.processedAt).toLocaleDateString('ko-KR') : '-';

        const rows = [
            [docTitle],
            [],
            ['항목', '내용'],
            ['유형', typeLabel],
            ['신청자', `${d.applicantPosition ? d.applicantPosition + ' ' : ''}${d.applicantName}`],
            ['기간', dateStr],
            ['사유', d.reason || '-'],
            ['차감일수', deducted],
            ['결재자', d.approverName || '-'],
            ['상태', statusLabel],
            ['처리일', processedDate]
        ];

        const wb = XLSX.utils.book_new();
        const ws = XLSX.utils.aoa_to_sheet(rows);
        ws['!merges'] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: 1 } }];
        ws['!cols'] = [{ wch: 14 }, { wch: 36 }];
        XLSX.utils.book_append_sheet(wb, ws, docTitle);

        const dateForFile = d.startDate ? d.startDate.replace(/-/g, '').slice(0, 8) : '';
        XLSX.writeFile(wb, `기안서류_${d.applicantName}_${d.subType}_${dateForFile}.xlsx`);
    } catch (err) { akmAlert('엑셀 다운로드 실패: ' + err.message); }
};

// 기안서류 승인이력 엑셀 다운로드
// 직원별 연차 현황 다운로드
window.downloadLeaveSummary = async function() {
    if (currentUser?.role !== 'admin') { akmAlert('관리자만 다운로드할 수 있습니다.'); return; }
    try {
        const leaveData = await api('/api/users/leave-summary');
        const now = new Date();
        const monthLabel = `${now.getFullYear()}년 ${now.getMonth() + 1}월`;
        const leaveRows = [
            [`직원별 연차 현황 (${monthLabel} 기준)`],
            [],
            ['이름', '직급', '총', '사용', '잔여', '대기']
        ];
        leaveData.forEach(emp => {
            const total = emp.annualLeave + emp.usedLeave + emp.pendingLeave;
            leaveRows.push([emp.name, emp.position || '', formatLeave(total), formatLeave(emp.usedLeave), formatLeave(emp.annualLeave), formatLeave(emp.pendingLeave)]);
        });
        const wb = XLSX.utils.book_new();
        const ws = XLSX.utils.aoa_to_sheet(leaveRows);
        ws['!merges'] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: 5 } }];
        ws['!cols'] = [{ wch: 12 }, { wch: 12 }, { wch: 18 }, { wch: 18 }, { wch: 18 }, { wch: 10 }];
        if (ws['A1']) ws['A1'].s = { font: { bold: true, sz: 14 }, alignment: { horizontal: 'center' } };
        ['A3','B3','C3','D3','E3','F3'].forEach(cell => {
            if (ws[cell]) ws[cell].s = { font: { bold: true }, fill: { fgColor: { rgb: 'F3F4F6' } }, alignment: { horizontal: 'center' } };
        });
        XLSX.utils.book_append_sheet(wb, ws, '직원별 연차 현황');
        XLSX.writeFile(wb, `직원별_연차현황_${now.getFullYear()}년${now.getMonth() + 1}월.xlsx`);
    } catch (err) { akmAlert('다운로드 실패: ' + err.message); }
};

// 승인/반려 이력 다운로드
window.downloadDocHistory = async function() {
    if (currentUser?.role !== 'admin') { akmAlert('관리자만 다운로드할 수 있습니다.'); return; }
    try {
        const employeeId = document.getElementById('history-employee').value;
        const startDate = document.getElementById('history-start-date').value;
        const endDate = document.getElementById('history-end-date').value;
        const type = document.getElementById('history-type').value;
        let url = '/api/documents/history?';
        const params = [];
        if (employeeId) params.push(`employeeId=${employeeId}`);
        if (startDate) params.push(`startDate=${startDate}`);
        if (endDate) params.push(`endDate=${endDate}`);
        if (type) params.push(`type=${type}`);
        url += params.join('&');
        const [docs, leaveData] = await Promise.all([api(url), api('/api/users/leave-summary')]);
        // 직원별 잔여연차 맵 (id → annualLeave)
        const leaveMap = {};
        leaveData.forEach(emp => { leaveMap[emp.id] = emp.annualLeave; });
        const typeLabels = { vacation: '휴가', attendance: '근태', reason: '시말서', employment: '재직증명서', leave_adjustment: '연차 조정' };
        const historyRows = [['유형', '신청자', '기간/날짜', '사유', '차감일수', '잔여연차', '결재자', '상태', '처리일']];
        docs.forEach(d => {
            const remainLeave = leaveMap[d.applicantId] !== undefined ? formatLeave(leaveMap[d.applicantId]) : '';
            // 연차 조정 타입 특별 처리
            if (d.isLeaveAdjustment || d.type === 'leave_adjustment') {
                const adj = d.deductedLeave;
                const adjSign = adj > 0 ? '+' : '';
                const processedDate = d.processedAt ? new Date(d.processedAt).toLocaleDateString('ko-KR') : '';
                historyRows.push([
                    `연차 조정 ${adjSign}${adj}일`,
                    `${d.applicantPosition ? d.applicantPosition + ' ' : ''}${d.applicantName}`,
                    '-', d.reason || '', `${adjSign}${adj}일`, remainLeave, d.approverName || '', '완료', processedDate
                ]);
                return;
            }
            const sd = d.startDate ? new Date(d.startDate).toLocaleDateString('ko-KR') : '';
            const ed = d.endDate ? new Date(d.endDate).toLocaleDateString('ko-KR') : '';
            let dateStr = sd === ed || !ed ? sd : `${sd} ~ ${ed}`;
            if (d.subType === '시간차' && d.startTime && d.endTime) dateStr += ` (${d.startTime}~${d.endTime})`;
            const processedDate = d.processedAt ? new Date(d.processedAt).toLocaleDateString('ko-KR') : '';
            const deducted = formatDeductedLeave(d) === '-' ? '' : formatDeductedLeave(d);
            historyRows.push([
                `${typeLabels[d.type] || d.type} - ${d.subType}`,
                `${d.applicantPosition ? d.applicantPosition + ' ' : ''}${d.applicantName}`,
                dateStr, d.reason || '', deducted, remainLeave, d.approverName || '',
                d.status === 'approved' ? '승인' : '반려', processedDate
            ]);
        });
        const now = new Date();
        const wb = XLSX.utils.book_new();
        const ws = XLSX.utils.aoa_to_sheet(historyRows);
        ws['!cols'] = [{ wch: 16 }, { wch: 14 }, { wch: 28 }, { wch: 24 }, { wch: 18 }, { wch: 18 }, { wch: 12 }, { wch: 8 }, { wch: 14 }];
        ['A1','B1','C1','D1','E1','F1','G1','H1','I1'].forEach(cell => {
            if (ws[cell]) ws[cell].s = { font: { bold: true }, fill: { fgColor: { rgb: 'F3F4F6' } }, alignment: { horizontal: 'center' } };
        });
        XLSX.utils.book_append_sheet(wb, ws, '승인반려 이력');
        XLSX.writeFile(wb, `승인반려_이력_${now.getFullYear()}년${now.getMonth() + 1}월.xlsx`);
    } catch (err) { akmAlert('다운로드 실패: ' + err.message); }
};

// =============================================
// 연차 조정 내역 (부장 전용 등록/삭제, 관리자 조회)
// =============================================

async function loadLeaveAdjustments() {
    const section = document.getElementById('leave-adjustment-section');
    if (!section) return;
    if (currentUser?.role !== 'admin') {
        section.style.display = 'none';
        return;
    }
    section.style.display = '';

    // 관리자만 연차 조정 버튼 표시
    const addBtn = document.getElementById('btn-add-leave-adj');
    if (addBtn) {
        addBtn.style.display = (currentUser.role === 'admin') ? '' : 'none';
    }

    try {
        const data = await api('/api/leave-adjustments');
        const tbody = document.getElementById('leave-adj-list');
        if (!data || data.length === 0) {
            tbody.innerHTML = '<tr class="empty-row"><td colspan="6">연차 조정 내역이 없습니다.</td></tr>';
            return;
        }
        const canAdjust = currentUser.role === 'admin';
        tbody.innerHTML = data.map(d => {
            const date = akmDate(d.createdAt);
            const adjSign = d.adjustment > 0 ? '+' : '';
            const isDoc = d.source === 'document';   // 수기 이력에서 넘어온 추가일수
            const actionCell = isDoc
                ? '<span style="color:#9ca3af; font-size:12px;">승인이력에서 관리</span>'
                : (canAdjust ? `<button class="btn-view-items" onclick="deleteLeaveAdj(${d.id})" style="color:#dc2626;">취소</button>` : '');
            return `<tr>
                <td>${date}</td>
                <td>${d.userPosition ? d.userPosition + ' ' : ''}${d.userName}</td>
                <td style="font-weight:600; color:${d.adjustment > 0 ? '#2563eb' : '#dc2626'};">${adjSign}${d.adjustment}일</td>
                <td>${d.reason}${isDoc ? ' <span style="color:#16a34a; font-size:11px;">(수기 이력)</span>' : ''}</td>
                <td>${d.adjustedByName}</td>
                <td>${actionCell}</td>
            </tr>`;
        }).join('');
    } catch (err) {
        console.error('loadLeaveAdjustments error:', err);
    }
}

window.openLeaveAdjModal = async function() {
    document.getElementById('leave-adj-modal').style.display = '';
    try {
        const users = await api('/api/users');
        const select = document.getElementById('adj-employee');
        select.innerHTML = users
            .filter(u => u.id !== currentUser.id) // 본인 제외 가능, 필요 시 제거
            .map(u => `<option value="${u.id}">${u.position ? u.position + ' ' : ''}${u.name}</option>`)
            .join('');
    } catch (err) {
        console.error('openLeaveAdjModal error:', err);
    }
    // 초기화
    document.getElementById('adj-days').value = '1';
    document.getElementById('adj-reason').value = '';
    document.querySelector('input[name="adj-type"][value="add"]').checked = true;
};

window.closeLeaveAdjModal = function() {
    document.getElementById('leave-adj-modal').style.display = 'none';
};

window.saveLeaveAdj = async function() {
    const userId = document.getElementById('adj-employee').value;
    const days = parseFloat(document.getElementById('adj-days').value);
    const reason = document.getElementById('adj-reason').value.trim();
    const isAdd = document.querySelector('input[name="adj-type"]:checked').value === 'add';

    if (!userId) { akmAlert('대상 직원을 선택해주세요.'); return; }
    if (!days || days <= 0) { akmAlert('일수를 입력해주세요.'); return; }
    if (!Number.isInteger(days * 8)) { akmAlert('일수는 0.125일(1시간) 단위로 넣어 주세요. 예: 3시간 = 0.375'); return; }   // #945
    if (!reason) { akmAlert('사유를 입력해주세요.'); return; }

    const adjustment = isAdd ? days : -days;

    try {
        await api('/api/leave-adjustments', 'POST', { user_id: Number(userId), adjustment, reason });
        closeLeaveAdjModal();
        showToast('연차 조정 완료');
        loadLeaveAdjustments();
        renderLeaveSummary();
    } catch (err) {
        akmAlert('연차 조정 실패: ' + err.message);
    }
};

window.deleteLeaveAdj = async function(id) {
    if (!confirm('이 연차 조정을 취소하시겠습니까? 연차가 원복됩니다.')) return;
    try {
        await api(`/api/leave-adjustments/${id}`, 'DELETE');
        showToast('연차 조정이 취소되었습니다');
        loadLeaveAdjustments();
        renderLeaveSummary();
    } catch (err) {
        akmAlert('취소 실패: ' + err.message);
    }
};

// =============================================
// 수기 이력 추가 (관리자 전용)
// =============================================

window.openManualDocModal = async function() {
    document.getElementById('manual-doc-modal').style.display = '';
    // 직원 목록 로드
    try {
        const users = await api('/api/users');
        const sel = document.getElementById('manual-employee');
        sel.innerHTML = users.map(u =>
            `<option value="${u.id}">${u.position ? u.position + ' ' : ''}${u.name}</option>`
        ).join('');
    } catch (err) { console.error(err); }
    // 초기화
    document.getElementById('manual-doc-type').value = 'vacation';
    onManualDocTypeChange();
    document.getElementById('manual-start-date').value = '';
    document.getElementById('manual-end-date').value = '';
    document.getElementById('manual-reason').value = '';
    document.getElementById('manual-deducted').value = '0';
    document.getElementById('manual-added').value = '0';
};

window.closeManualDocModal = function() {
    document.getElementById('manual-doc-modal').style.display = 'none';
};

window.onManualDocTypeChange = function() {
    const type = document.getElementById('manual-doc-type').value;
    const subGroup = document.getElementById('manual-subtype-group');
    const subSel = document.getElementById('manual-subtype');

    if (type === 'vacation') {
        subGroup.style.display = '';
        subSel.innerHTML = '<option value="연차">연차</option><option value="시간차">시간차</option>';
    } else if (type === 'attendance') {
        subGroup.style.display = '';
        subSel.innerHTML = '<option value="휴직">휴직</option><option value="예비군">예비군</option><option value="병가">병가</option><option value="기타">기타</option>';
    } else {
        subGroup.style.display = 'none';
        subSel.innerHTML = '<option value="지각">지각</option><option value="미출근">미출근</option><option value="조퇴">조퇴</option><option value="기타">기타</option>';
    }
    onManualSubTypeChange();
};

window.onManualSubTypeChange = function() {
    const type = document.getElementById('manual-doc-type').value;
    const sub = document.getElementById('manual-subtype').value;
    const isTime = type === 'vacation' && sub === '시간차';
    document.getElementById('manual-time-group').style.display = isTime ? '' : 'none';
    if (isTime) {
        const opts = [];
        for (let h = 8; h <= 18; h++) {
            opts.push(`<option value="${String(h).padStart(2,'0')}:00">${String(h).padStart(2,'0')}:00</option>`);
            if (h < 18) opts.push(`<option value="${String(h).padStart(2,'0')}:30">${String(h).padStart(2,'0')}:30</option>`);
        }
        document.getElementById('manual-start-time').innerHTML = opts.join('');
        document.getElementById('manual-end-time').innerHTML = opts.join('');
    }
    calcManualDeducted();
};

window.calcManualDeducted = function() {
    const type = document.getElementById('manual-doc-type').value;
    const sub = document.getElementById('manual-subtype').value;
    const startDate = document.getElementById('manual-start-date').value;
    const endDate = document.getElementById('manual-end-date').value;

    if (type === 'vacation' && sub === '시간차') {
        const st = document.getElementById('manual-start-time').value;
        const et = document.getElementById('manual-end-time').value;
        if (st && et) {
            const s = new Date(`2000-01-01T${st}`);
            const e = new Date(`2000-01-01T${et}`);
            const hours = (e - s) / (1000 * 60 * 60);
            document.getElementById('manual-deducted').value = hours > 0 ? (Math.round(hours / 8 * 10) / 10) : 0;
        }
        document.getElementById('manual-added').value = '0';
    } else if (type === 'vacation' && sub === '연차' && startDate && endDate) {
        const days = Math.round((new Date(endDate) - new Date(startDate)) / (1000 * 60 * 60 * 24)) + 1;
        document.getElementById('manual-deducted').value = days > 0 ? days : 0;
        document.getElementById('manual-added').value = '0';
    } else {
        document.getElementById('manual-deducted').value = '0';
        document.getElementById('manual-added').value = '0';
    }
};

// 차감일수/추가일수 상호 배타 입력
window.onManualDeductInput = function(which) {
    if (which === 'deduct') {
        const val = parseFloat(document.getElementById('manual-deducted').value) || 0;
        if (val > 0) document.getElementById('manual-added').value = '0';
    } else {
        const val = parseFloat(document.getElementById('manual-added').value) || 0;
        if (val > 0) document.getElementById('manual-deducted').value = '0';
    }
};

window.saveManualDoc = async function() {
    const employeeId = document.getElementById('manual-employee').value;
    const type = document.getElementById('manual-doc-type').value;
    const subType = document.getElementById('manual-subtype').value;
    const startDate = document.getElementById('manual-start-date').value;
    const endDate = document.getElementById('manual-end-date').value;
    const reason = document.getElementById('manual-reason').value;
    const deductDays = parseFloat(document.getElementById('manual-deducted').value) || 0;
    const addDays = parseFloat(document.getElementById('manual-added').value) || 0;

    if (deductDays > 0 && addDays > 0) {
        akmAlert('차감일수와 추가일수는 동시에 입력할 수 없습니다.');
        return;
    }

    if (!employeeId || !startDate) {
        akmAlert('직원과 시작일을 선택해주세요.');
        return;
    }

    // 차감: 양수, 추가: 음수로 전달
    const deductedLeave = addDays > 0 ? -addDays : deductDays;

    const body = { employeeId: Number(employeeId), type, subType, startDate, endDate: endDate || startDate, reason, deductedLeave };

    const isTime = type === 'vacation' && subType === '시간차';
    if (isTime) {
        body.startTime = document.getElementById('manual-start-time').value;
        body.endTime = document.getElementById('manual-end-time').value;
    }

    try {
        await api('/api/documents/manual', 'POST', body);
        closeManualDocModal();
        akmAlert('추가 완료되었습니다.');
        renderLeaveSummary();
        searchDocHistory();
    } catch (err) {
        akmAlert('저장 실패: ' + err.message);
    }
};

// =============================================
// CS처리방
// =============================================

let csCurrentCategory = '전체';
let csTemplatesData = [];
let csCategoriesData = [];

async function loadCsCategories() {
    try {
        csCategoriesData = await api('/api/cs-categories');
    } catch (err) { csCategoriesData = []; }
}

function getCsCategoryColor(catName) {
    const cat = csCategoriesData.find(c => c.name === catName);
    return cat ? cat.color : '#9E9E9E';
}

function renderCsTabs() {
    const container = document.getElementById('cs-tabs-container');
    if (!container) return;
    container.innerHTML = `<button class="cs-tab ${csCurrentCategory === '전체' ? 'active' : ''}" onclick="filterCsCategory('전체')">전체</button>` +
        csCategoriesData.map(c =>
            `<button class="cs-tab ${csCurrentCategory === c.name ? 'active' : ''}" onclick="filterCsCategory('${c.name.replace(/'/g, "\\'")}')">${c.name}</button>`
        ).join('');
}

function renderCsCategoryDropdown() {
    const sel = document.getElementById('cs-template-category');
    if (!sel) return;
    sel.innerHTML = csCategoriesData.map(c =>
        `<option value="${c.name}">${c.name}</option>`
    ).join('');
}

async function renderCsTemplates() {
    await loadCsCategories();
    renderCsTabs();
    renderCsCategoryDropdown();

    try {
        csTemplatesData = await api('/api/cs-templates');
    } catch (err) { csTemplatesData = []; }

    const search = (document.getElementById('cs-search-input')?.value || '').trim().toLowerCase();
    let filtered = csTemplatesData;

    if (csCurrentCategory !== '전체') {
        filtered = filtered.filter(t => t.category === csCurrentCategory);
    }
    if (search) {
        filtered = filtered.filter(t => t.title.toLowerCase().includes(search) || t.content.toLowerCase().includes(search));
    }

    const list = document.getElementById('cs-template-list');
    if (!list) return;

    if (filtered.length === 0) {
        list.innerHTML = '<p style="color:var(--text-light); font-size:14px; text-align:center; padding:40px 0;">등록된 문구가 없습니다</p>';
        return;
    }

    list.innerHTML = filtered.map(t => {
        const bgColor = getCsCategoryColor(t.category);
        const lightBg = bgColor + '22';
        return `
        <div class="cs-card" onclick="copyCsTemplate(event, ${t.id})">
            <div class="cs-card-header">
                <span class="cs-badge" style="background:${lightBg}; color:${bgColor};">${t.category}</span>
                <span class="cs-card-title">${t.title}</span>
                <div class="cs-card-actions">
                    <button onclick="event.stopPropagation(); editCsTemplate(${t.id})">수정</button>
                    <button onclick="event.stopPropagation(); deleteCsTemplate(${t.id})">삭제</button>
                </div>
            </div>
            <div class="cs-card-content">${t.content}</div>
        </div>`;
    }).join('');
}

window.filterCsCategory = function(cat) {
    csCurrentCategory = cat;
    document.querySelectorAll('.cs-tab').forEach(tab => {
        tab.classList.toggle('active', tab.textContent === cat);
    });
    // 탭 클릭 시 목록만 재필터링 (카테고리 재로드 불필요)
    (async () => {
        const search = (document.getElementById('cs-search-input')?.value || '').trim().toLowerCase();
        let filtered = csTemplatesData;
        if (csCurrentCategory !== '전체') filtered = filtered.filter(t => t.category === csCurrentCategory);
        if (search) filtered = filtered.filter(t => t.title.toLowerCase().includes(search) || t.content.toLowerCase().includes(search));
        const list = document.getElementById('cs-template-list');
        if (!list) return;
        if (filtered.length === 0) {
            list.innerHTML = '<p style="color:var(--text-light); font-size:14px; text-align:center; padding:40px 0;">등록된 문구가 없습니다</p>';
            return;
        }
        list.innerHTML = filtered.map(t => {
            const bgColor = getCsCategoryColor(t.category);
            const lightBg = bgColor + '22';
            return `<div class="cs-card" onclick="copyCsTemplate(event, ${t.id})">
                <div class="cs-card-header">
                    <span class="cs-badge" style="background:${lightBg}; color:${bgColor};">${t.category}</span>
                    <span class="cs-card-title">${t.title}</span>
                    <div class="cs-card-actions">
                        <button onclick="event.stopPropagation(); editCsTemplate(${t.id})">수정</button>
                        <button onclick="event.stopPropagation(); deleteCsTemplate(${t.id})">삭제</button>
                    </div>
                </div>
                <div class="cs-card-content">${t.content}</div>
            </div>`;
        }).join('');
    })();
};

window.copyCsTemplate = async function(event, id) {
    const tpl = csTemplatesData.find(t => t.id === id);
    if (!tpl) return;
    try {
        await navigator.clipboard.writeText(tpl.content);
        const toast = document.getElementById('cs-copy-toast');
        toast.style.display = '';
        setTimeout(() => { toast.style.display = 'none'; }, 2000);
    } catch (err) {
        // fallback
        const ta = document.createElement('textarea');
        ta.value = tpl.content;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
        const toast = document.getElementById('cs-copy-toast');
        toast.style.display = '';
        setTimeout(() => { toast.style.display = 'none'; }, 2000);
    }
};

window.openCsTemplateModal = function() {
    document.getElementById('cs-modal-title').textContent = '문구 추가';
    document.getElementById('cs-edit-id').value = '';
    renderCsCategoryDropdown();
    const sel = document.getElementById('cs-template-category');
    if (sel.options.length > 0) sel.selectedIndex = 0;
    document.getElementById('cs-template-title-input').value = '';
    document.getElementById('cs-template-content').value = '';
    document.getElementById('cs-template-modal').style.display = '';
};

window.editCsTemplate = function(id) {
    const tpl = csTemplatesData.find(t => t.id === id);
    if (!tpl) return;
    document.getElementById('cs-modal-title').textContent = '문구 수정';
    document.getElementById('cs-edit-id').value = id;
    document.getElementById('cs-template-category').value = tpl.category;
    document.getElementById('cs-template-title-input').value = tpl.title;
    document.getElementById('cs-template-content').value = tpl.content;
    document.getElementById('cs-template-modal').style.display = '';
};

window.saveCsTemplate = async function() {
    const id = document.getElementById('cs-edit-id').value;
    const category = document.getElementById('cs-template-category').value;
    const title = document.getElementById('cs-template-title-input').value.trim();
    const content = document.getElementById('cs-template-content').value.trim();
    if (!title || !content) { akmAlert('제목과 내용을 입력해주세요.'); return; }
    try {
        if (id) {
            await api(`/api/cs-templates/${id}`, 'PUT', { category, title, content });
        } else {
            await api('/api/cs-templates', 'POST', { category, title, content });
        }
        document.getElementById('cs-template-modal').style.display = 'none';
        await renderCsTemplates();
    } catch (err) { akmAlert('저장 실패: ' + err.message); }
};

window.deleteCsTemplate = async function(id) {
    if (!confirm('이 문구를 삭제하시겠습니까?')) return;
    try {
        await api(`/api/cs-templates/${id}`, 'DELETE');
        await renderCsTemplates();
    } catch (err) { akmAlert('삭제 실패: ' + err.message); }
};

// --- CS 카테고리 관리 ---
window.openCsCategoryModal = async function() {
    await loadCsCategories();
    renderCsCategoryList();
    document.getElementById('cs-new-cat-name').value = '';
    document.getElementById('cs-new-cat-color').value = '#9E9E9E';
    document.getElementById('cs-category-modal').style.display = '';
};

function renderCsCategoryList() {
    const container = document.getElementById('cs-category-list');
    if (!container) return;
    if (csCategoriesData.length === 0) {
        container.innerHTML = '<p style="color:var(--text-light); font-size:13px; text-align:center; padding:12px;">등록된 카테고리가 없습니다</p>';
        return;
    }
    container.innerHTML = csCategoriesData.map(c => `
        <div class="cs-cat-item" data-id="${c.id}">
            <span class="cs-cat-color-dot" style="background:${c.color};"></span>
            <span class="cs-cat-name">${c.name}</span>
            <div class="cs-cat-actions">
                <button onclick="editCsCategory(${c.id})">수정</button>
                <button onclick="deleteCsCategory(${c.id})">삭제</button>
            </div>
        </div>
    `).join('');
}

window.addCsCategory = async function() {
    const name = document.getElementById('cs-new-cat-name').value.trim();
    const color = document.getElementById('cs-new-cat-color').value;
    if (!name) { akmAlert('카테고리 이름을 입력해주세요.'); return; }
    try {
        await api('/api/cs-categories', 'POST', { name, color });
        document.getElementById('cs-new-cat-name').value = '';
        document.getElementById('cs-new-cat-color').value = '#9E9E9E';
        await loadCsCategories();
        renderCsCategoryList();
        renderCsTabs();
        renderCsCategoryDropdown();
    } catch (err) { akmAlert('추가 실패: ' + err.message); }
};

window.editCsCategory = function(id) {
    const cat = csCategoriesData.find(c => c.id === id);
    if (!cat) return;
    const item = document.querySelector(`.cs-cat-item[data-id="${id}"]`);
    if (!item) return;
    item.innerHTML = `
        <input type="color" value="${cat.color}" style="width:32px; height:32px; border:none; cursor:pointer;" id="cs-edit-cat-color-${id}">
        <input type="text" value="${cat.name}" class="form-input" style="flex:1; padding:4px 8px; font-size:13px;" id="cs-edit-cat-name-${id}">
        <div class="cs-cat-actions">
            <button onclick="saveCsCategory(${id})">저장</button>
            <button onclick="renderCsCategoryList()">취소</button>
        </div>
    `;
};

window.saveCsCategory = async function(id) {
    const name = document.getElementById(`cs-edit-cat-name-${id}`).value.trim();
    const color = document.getElementById(`cs-edit-cat-color-${id}`).value;
    if (!name) { akmAlert('카테고리 이름을 입력해주세요.'); return; }
    try {
        await api(`/api/cs-categories/${id}`, 'PUT', { name, color });
        await loadCsCategories();
        renderCsCategoryList();
        renderCsTabs();
        renderCsCategoryDropdown();
    } catch (err) { akmAlert('수정 실패: ' + err.message); }
};

window.deleteCsCategory = async function(id) {
    const cat = csCategoriesData.find(c => c.id === id);
    if (!cat) return;
    if (!confirm(`"${cat.name}" 카테고리를 삭제하시겠습니까?\n해당 카테고리의 문구는 "미분류"로 이동됩니다.`)) return;
    try {
        await api(`/api/cs-categories/${id}`, 'DELETE');
        await loadCsCategories();
        renderCsCategoryList();
        renderCsTabs();
        renderCsCategoryDropdown();
        // 삭제된 카테고리를 보고 있었다면 전체로 돌아가기
        if (csCurrentCategory === cat.name) {
            csCurrentCategory = '전체';
        }
        await renderCsTemplates();
    } catch (err) { akmAlert('삭제 실패: ' + err.message); }
};

// =============================================
// 마이 플래너
// =============================================

let plannerYear = new Date().getFullYear();
let plannerMonth = new Date().getMonth();
let plannerSelectedDate = new Date().toISOString().split('T')[0];
let plannerCalDots = { todoDates: [], memoDates: [] };

async function renderPlannerPage() {
    // 환영 카드
    const welcome = document.getElementById('planner-welcome');
    if (localStorage.getItem('planner_welcome_hidden') === 'true') {
        welcome.style.display = 'none';
    } else {
        welcome.style.display = '';
    }
    await renderPlannerCalendar();
    await renderPlannerTodos();
    await renderPlannerMemo();
    await renderPlannerDdays();
    await renderPlannerHabits();
}

window.hidePlannerWelcome = function(permanent) {
    document.getElementById('planner-welcome').style.display = 'none';
    if (permanent) localStorage.setItem('planner_welcome_hidden', 'true');
};

// -- 미니 달력 --
window.plannerPrevMonth = function() {
    plannerMonth--;
    if (plannerMonth < 0) { plannerMonth = 11; plannerYear--; }
    renderPlannerCalendar();
};
window.plannerNextMonth = function() {
    plannerMonth++;
    if (plannerMonth > 11) { plannerMonth = 0; plannerYear++; }
    renderPlannerCalendar();
};

async function renderPlannerCalendar() {
    const monthNames = ['1월','2월','3월','4월','5월','6월','7월','8월','9월','10월','11월','12월'];
    document.getElementById('planner-cal-title').textContent = `${plannerYear}년 ${monthNames[plannerMonth]}`;

    const mm = String(plannerMonth + 1).padStart(2, '0');
    try {
        plannerCalDots = await api(`/api/planner/calendar-dots?month=${plannerYear}-${mm}`);
    } catch (e) { plannerCalDots = { todoDates: [], memoDates: [], todosByDate: {}, memosByDate: {}, ddaysByDate: {} }; }

    const daysInMonth = new Date(plannerYear, plannerMonth + 1, 0).getDate();
    const firstDay = new Date(plannerYear, plannerMonth, 1).getDay();
    const todayStr = new Date().toISOString().split('T')[0];

    // D-day 당일 알림
    const alertDiv = document.getElementById('planner-dday-alert');
    const todayDdays = plannerCalDots.ddaysByDate?.[todayStr];
    if (todayDdays && todayDdays.length > 0) {
        alertDiv.style.display = '';
        alertDiv.innerHTML = todayDdays.map(title =>
            `<div class="planner-dday-alert-item">🎉 오늘이 <strong>${title}</strong>의 날입니다!</div>`
        ).join('');
    } else {
        alertDiv.style.display = 'none';
        alertDiv.innerHTML = '';
    }

    let html = '';
    let day = 1;
    for (let week = 0; week < 6; week++) {
        if (day > daysInMonth) break;
        html += '<tr>';
        for (let dow = 0; dow < 7; dow++) {
            if ((week === 0 && dow < firstDay) || day > daysInMonth) {
                html += '<td class="empty"></td>';
            } else {
                const dateStr = `${plannerYear}-${mm}-${String(day).padStart(2, '0')}`;
                const cls = [];
                if (dow === 0) cls.push('sun');
                if (dow === 6) cls.push('sat');
                if (dateStr === todayStr) cls.push('today');
                if (dateStr === plannerSelectedDate) cls.push('selected');

                // 셀 안에 이벤트 내용 표시
                let events = '<div class="planner-cal-events">';
                // D-day
                const ddays = plannerCalDots.ddaysByDate?.[dateStr];
                if (ddays) {
                    ddays.forEach(title => { events += `<div class="cal-evt-dday">${title}</div>`; });
                }
                // 할일 (최대 2개 + 나머지 개수)
                const todos = plannerCalDots.todosByDate?.[dateStr];
                if (todos) {
                    todos.slice(0, 2).forEach(t => {
                        events += `<div class="cal-evt-todo">${t.done ? '✓' : '·'} ${t.content}</div>`;
                    });
                    if (todos.length > 2) events += `<div class="cal-evt-todo" style="color:var(--text-light);">+${todos.length - 2}개</div>`;
                }
                // 메모
                const memo = plannerCalDots.memosByDate?.[dateStr];
                if (memo) {
                    const short = memo.length > 8 ? memo.substring(0, 8) + '…' : memo;
                    events += `<div class="cal-evt-memo">📝 ${short}</div>`;
                }
                events += '</div>';

                html += `<td class="${cls.join(' ')}" onclick="selectPlannerDate('${dateStr}')"><span class="planner-day-num">${day}</span>${events}</td>`;
                day++;
            }
        }
        html += '</tr>';
    }
    document.getElementById('planner-cal-body').innerHTML = html;
}

window.selectPlannerDate = function(dateStr) {
    plannerSelectedDate = dateStr;
    renderPlannerCalendar();
    renderPlannerTodos();
    renderPlannerMemo();
};

// -- 할일 --
async function renderPlannerTodos() {
    const d = new Date(plannerSelectedDate);
    const todayStr = new Date().toISOString().split('T')[0];
    const isToday = plannerSelectedDate === todayStr;
    const label = isToday ? '오늘의 할일' : `${d.getMonth()+1}/${d.getDate()} 할일`;
    document.getElementById('planner-todo-title').textContent = `✅ ${label}`;

    try {
        const todos = await api(`/api/planner/todos?date=${plannerSelectedDate}`);
        const list = document.getElementById('planner-todo-list');
        if (todos.length === 0) {
            list.innerHTML = '<p style="color:var(--text-light); font-size:13px; text-align:center; padding:16px 0;">할일이 없습니다</p>';
            return;
        }
        list.innerHTML = todos.map(t => `
            <div class="planner-todo-item">
                <input type="checkbox" ${t.isCompleted ? 'checked' : ''} onchange="togglePlannerTodo(${t.id}, this.checked)">
                <span class="todo-text ${t.isCompleted ? 'completed' : ''}">${t.content}</span>
                <div class="todo-actions">
                    <button onclick="postponePlannerTodo(${t.id})" title="내일로 미루기">→</button>
                    <button onclick="deletePlannerTodo(${t.id})" title="삭제">×</button>
                </div>
            </div>
        `).join('');
    } catch (err) { console.error(err); }
}

window.addPlannerTodo = async function() {
    const input = document.getElementById('planner-todo-input');
    const content = input.value.trim();
    if (!content) return;
    try {
        await api('/api/planner/todos', 'POST', { date: plannerSelectedDate, content });
        input.value = '';
        await renderPlannerTodos();
        await renderPlannerCalendar();
    } catch (err) { akmAlert('추가 실패: ' + err.message); }
};

window.togglePlannerTodo = async function(id, checked) {
    try {
        await api(`/api/planner/todos/${id}`, 'PUT', { isCompleted: checked });
        await renderPlannerTodos();
    } catch (err) { console.error(err); }
};

window.postponePlannerTodo = async function(id) {
    const next = new Date(plannerSelectedDate);
    next.setDate(next.getDate() + 1);
    const nextStr = next.toISOString().split('T')[0];
    try {
        await api(`/api/planner/todos/${id}`, 'PUT', { date: nextStr });
        await renderPlannerTodos();
        await renderPlannerCalendar();
    } catch (err) { console.error(err); }
};

window.deletePlannerTodo = async function(id) {
    if (!confirm('삭제하시겠습니까?')) return;
    try {
        await api(`/api/planner/todos/${id}`, 'DELETE');
        await renderPlannerTodos();
        await renderPlannerCalendar();
    } catch (err) { console.error(err); }
};

// -- 메모 --
async function renderPlannerMemo() {
    const d = new Date(plannerSelectedDate);
    const todayStr = new Date().toISOString().split('T')[0];
    const isToday = plannerSelectedDate === todayStr;
    const label = isToday ? '한줄 메모' : `${d.getMonth()+1}/${d.getDate()} 메모`;
    document.getElementById('planner-memo-title').textContent = `📝 ${label}`;

    try {
        const memo = await api(`/api/planner/memos?date=${plannerSelectedDate}`);
        document.getElementById('planner-memo-input').value = memo?.content || '';
    } catch (err) { console.error(err); }
}

window.savePlannerMemo = async function() {
    const content = document.getElementById('planner-memo-input').value.trim();
    if (!content) return;
    try {
        await api('/api/planner/memos', 'POST', { date: plannerSelectedDate, content });
        await renderPlannerCalendar();
    } catch (err) { console.error(err); }
};

// -- D-day --
async function renderPlannerDdays() {
    try {
        const ddays = await api('/api/planner/ddays');
        const list = document.getElementById('planner-dday-list');
        if (ddays.length === 0) {
            list.innerHTML = '<p style="color:var(--text-light); font-size:13px; text-align:center; padding:12px 0;">D-day를 추가해보세요</p>';
            return;
        }
        const today = new Date(); today.setHours(0,0,0,0);
        list.innerHTML = ddays.map(d => {
            const target = new Date(d.targetDate); target.setHours(0,0,0,0);
            const diff = Math.round((target - today) / (1000*60*60*24));
            let label;
            if (diff === 0) label = '<span class="dday-today">D-DAY 🎉</span>';
            else if (diff > 0) label = `<span class="dday-label">D-${diff}</span>`;
            else label = `<span class="dday-label" style="color:var(--text-light);">D+${Math.abs(diff)}</span>`;
            return `<div class="planner-dday-item">
                <div><span style="margin-right:8px;">${d.title}</span>${label}</div>
                <button class="habit-del" onclick="deletePlannerDday(${d.id})">×</button>
            </div>`;
        }).join('');
    } catch (err) { console.error(err); }
}

window.openDdayModal = function() {
    document.getElementById('dday-title').value = '';
    document.getElementById('dday-date').value = '';
    document.getElementById('dday-modal').style.display = '';
};

window.saveDday = async function() {
    const title = document.getElementById('dday-title').value.trim();
    const targetDate = document.getElementById('dday-date').value;
    if (!title || !targetDate) { akmAlert('제목과 날짜를 입력해주세요.'); return; }
    try {
        await api('/api/planner/ddays', 'POST', { title, targetDate });
        document.getElementById('dday-modal').style.display = 'none';
        await renderPlannerDdays();
        await renderPlannerCalendar();
    } catch (err) { akmAlert('저장 실패: ' + err.message); }
};

window.deletePlannerDday = async function(id) {
    if (!confirm('삭제하시겠습니까?')) return;
    try {
        await api(`/api/planner/ddays/${id}`, 'DELETE');
        await renderPlannerDdays();
        await renderPlannerCalendar();
    } catch (err) { console.error(err); }
};

// -- 습관 트래커 --
async function renderPlannerHabits() {
    try {
        const habits = await api('/api/planner/habits');
        const today = new Date();
        const mm = `${today.getFullYear()}-${String(today.getMonth()+1).padStart(2,'0')}`;
        const logs = await api(`/api/planner/habit-logs?month=${mm}`);

        // 이번 주 월~일 날짜 계산
        const todayDay = today.getDay();
        const monday = new Date(today);
        monday.setDate(today.getDate() - ((todayDay === 0 ? 7 : todayDay) - 1));
        const weekDates = [];
        for (let i = 0; i < 7; i++) {
            const d = new Date(monday);
            d.setDate(monday.getDate() + i);
            weekDates.push(d.toISOString().split('T')[0]);
        }
        const todayStr = today.toISOString().split('T')[0];

        const list = document.getElementById('planner-habit-list');
        if (habits.length === 0) {
            list.innerHTML = '<p style="color:var(--text-light); font-size:13px; text-align:center; padding:12px 0;">습관을 추가해보세요</p>';
            return;
        }

        const dayLabels = ['월','화','수','목','금','토','일'];
        list.innerHTML = habits.map(h => {
            const habitLogs = logs.filter(l => l.habitId === h.id).map(l => l.date?.split('T')[0] || l.date);
            let doneCount = 0;
            const dots = weekDates.map((date, i) => {
                const done = habitLogs.includes(date);
                if (done) doneCount++;
                const isToday = date === todayStr;
                const cls = ['habit-dot'];
                if (done) cls.push('done');
                if (isToday) cls.push('today-dot', 'clickable');
                return `<span class="${cls.join(' ')}" ${isToday ? `onclick="toggleHabitLog(${h.id},'${date}',${done})"` : ''}>${dayLabels[i]}</span>`;
            }).join('');
            const scoreText = doneCount === 7 ? '잘 하셨어요! 🎉' : `${doneCount}/7`;
            return `<div class="planner-habit-item">
                <div class="habit-dots">${dots}</div>
                <span class="habit-name">${h.title}</span>
                <span class="habit-score ${doneCount === 7 ? 'habit-perfect' : ''}">${scoreText}</span>
                <button class="habit-del" onclick="deletePlannerHabit(${h.id})">×</button>
            </div>`;
        }).join('');
    } catch (err) { console.error(err); }
}

window.addPlannerHabit = async function() {
    const title = await akmPrompt('습관명을 입력하세요');
    if (!title || !title.trim()) return;
    try {
        await api('/api/planner/habits', 'POST', { title: title.trim() });
        await renderPlannerHabits();
    } catch (err) { akmAlert('추가 실패: ' + err.message); }
};

window.toggleHabitLog = async function(habitId, date, isDone) {
    try {
        if (isDone) {
            await api('/api/planner/habit-logs', 'DELETE', { habitId, date });
        } else {
            await api('/api/planner/habit-logs', 'POST', { habitId, date });
        }
        await renderPlannerHabits();
    } catch (err) { console.error(err); }
};

window.deletePlannerHabit = async function(id) {
    if (!confirm('이 습관을 삭제하시겠습니까?')) return;
    try {
        await api(`/api/planner/habits/${id}`, 'DELETE');
        await renderPlannerHabits();
    } catch (err) { console.error(err); }
};

// =============================================
// 박스재고
// =============================================

let boxInventoryData = [];

async function renderBoxInventory() {
    try {
        const data = await api('/api/box-inventory');
        boxInventoryData = data;
        const grid = document.getElementById('box-inventory-grid');
        const isAdmin = currentUser?.role === 'admin';

        grid.innerHTML = data.map(item => {
            const hyodon = item.hyodonStock || 0;
            const total = item.companyStock + item.daesongStock + hyodon;
            return `
                <div class="leave-summary-card box-card-clickable" onclick="showBoxHistoryModal('${item.productName.replace(/'/g, "\\'")}')">
                    <div class="emp-name">${item.productName} <span style="color:#9ca3af;font-size:11px;font-weight:400;">📊 클릭하면 차감 이력</span></div>
                    <div class="leave-numbers" style="margin-top:12px;">
                        <div>총 재고<span class="num">${total}</span></div>
                        <div>업체재고<span class="num used ${isAdmin ? 'box-editable' : ''}" ${isAdmin ? `onclick="event.stopPropagation();editBoxStock(${item.id},'company')"` : ''} data-box-id="${item.id}" data-box-field="company">${item.companyStock}</span></div>
                        <div>대성(시온)<span class="num remaining ${isAdmin ? 'box-editable' : ''}" ${isAdmin ? `onclick="event.stopPropagation();editBoxStock(${item.id},'daesong')"` : ''} data-box-id="${item.id}" data-box-field="daesong">${item.daesongStock}</span></div>
                        <div>효돈<span class="num remaining ${isAdmin ? 'box-editable' : ''}" ${isAdmin ? `onclick="event.stopPropagation();editBoxStock(${item.id},'hyodon')"` : ''} data-box-id="${item.id}" data-box-field="hyodon">${hyodon}</span></div>
                    </div>
                    ${total > 0 ? `<div class="bx-bar" title="업체 ${item.companyStock} · 대성(시온) ${item.daesongStock} · 효돈 ${hyodon}">${
                        [[item.companyStock, 'c'], [item.daesongStock, 'd'], [hyodon, 'h']]
                            .filter(([v]) => v > 0)
                            .map(([v, cls]) => `<i class="bx-seg ${cls}" style="width:${(v / total * 100).toFixed(1)}%"></i>`).join('')
                    }</div>
                    <div class="bx-legend"><span><i class="bx-dot c"></i>업체</span><span><i class="bx-dot d"></i>대성(시온)</span><span><i class="bx-dot h"></i>효돈</span></div>` : ''}
                </div>
            `;
        }).join('');

        document.getElementById('box-inventory-save-row').style.display = 'none';

        // 전체 입출고 현황 — 박스 종류 필터 옵션 채우기 + 기간 기본값 + 조회
        const histSel = document.getElementById('box-hist-product');
        if (histSel) {
            const prev = histSel.value;
            histSel.innerHTML = '<option value="">전체</option>' +
                data.map(b => `<option value="${b.productName.replace(/"/g,'&quot;')}">${b.productName}</option>`).join('');
            histSel.value = prev;
        }
        const histStart = document.getElementById('box-hist-start');
        const histEnd = document.getElementById('box-hist-end');
        if (histStart && histEnd && !histStart.value) {
            const now = new Date();
            histStart.value = `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-01`;
            histEnd.value = `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')}`;
        }
        loadBoxHistoryAll();
    } catch (err) {
        console.error('renderBoxInventory error:', err);
    }
}

// 전체 입출고 현황 조회 (모든 박스 통합)
let _boxHistAllCache = null;
async function loadBoxHistoryAll() {
    const tableEl = document.getElementById('box-hist-table');
    const summaryEl = document.getElementById('box-hist-summary');
    if (!tableEl) return;
    const startDate = document.getElementById('box-hist-start')?.value || '';
    const endDate = document.getElementById('box-hist-end')?.value || '';
    const product = document.getElementById('box-hist-product')?.value || '';
    const typeFilter = document.getElementById('box-hist-type')?.value || '';

    try {
        const qs = new URLSearchParams();
        if (product) qs.set('productName', product);
        if (startDate) qs.set('startDate', startDate);
        if (endDate) qs.set('endDate', endDate);
        const r = await api(`/api/box-inventory/history?${qs.toString()}`);
        let events = r.events || [];
        if (typeFilter) events = events.filter(e => e.type === typeFilter);

        const typeMeta = {
            order:    { label: '📥 업체 입고', color: '#16a34a' },
            transfer: { label: '🚚 시온 이동', color: '#0066CC' },
            transfer_hyodon: { label: '🚚 효돈 이동', color: '#F5A623' }, // 대표 7/20
            consume:  { label: '📤 정산 차감', color: '#dc2626' }
        };

        // 요약 (필터 반영)
        let sOrder = 0, sTransfer = 0, sHyodon = 0, sConsume = 0;
        events.forEach(e => {
            if (e.type === 'order') sOrder += e.qty;
            else if (e.type === 'transfer') sTransfer += e.qty;
            else if (e.type === 'transfer_hyodon') sHyodon += e.qty;
            else if (e.type === 'consume') sConsume += e.qty;
        });
        summaryEl.innerHTML = `<div style="background:#F0F7FF;padding:10px 14px;border-radius:6px;display:flex;gap:18px;flex-wrap:wrap;font-size:13px;">
            <span><strong style="color:#16a34a;">📥 업체 입고:</strong> +${sOrder}</span>
            <span><strong style="color:#0066CC;">🚚 시온 이동:</strong> ${sTransfer}</span>
            <span><strong style="color:#F5A623;">🚚 효돈 이동:</strong> ${sHyodon}</span>
            <span><strong style="color:#dc2626;">📤 정산 차감:</strong> −${sConsume}</span>
            <span style="color:#9ca3af;">건수: ${events.length}</span>
        </div>`;

        const esc = s => String(s||'').replace(/</g,'&lt;').replace(/>/g,'&gt;');
        if (events.length === 0) {
            tableEl.innerHTML = '<div style="padding:20px;text-align:center;color:#9ca3af;">해당 기간/조건의 입출고 기록이 없습니다.</div>';
        } else {
            const rows = events.map(e => {
                const meta = typeMeta[e.type] || { label: e.type, color: '#6b7280' };
                const qtyDisplay = e.sign > 0 ? `+${e.qty}` : (e.sign < 0 ? `−${e.qty}` : `${e.qty}`);
                const qtyColor = e.sign > 0 ? '#16a34a' : (e.sign < 0 ? '#dc2626' : '#0066CC');
                return `<tr>
                    <td style="white-space:nowrap;">${e.date}</td>
                    <td style="font-weight:600;white-space:nowrap;">${esc(e.productName)}</td>
                    <td style="color:${meta.color};font-weight:600;white-space:nowrap;">${meta.label}</td>
                    <td style="text-align:right;font-weight:700;color:${qtyColor};white-space:nowrap;">${qtyDisplay}</td>
                    <td class="bh-note" style="font-size:12px;color:#6b7280;">${esc(e.note)}</td>
                </tr>`;
            }).join('');
            tableEl.innerHTML = `<table class="data-table bh-table" style="font-size:13px;width:100%;">
                <thead><tr><th style="white-space:nowrap;">날짜</th><th style="white-space:nowrap;">박스 종류</th><th style="white-space:nowrap;">구분</th><th style="text-align:right;white-space:nowrap;">수량</th><th>비고/품목</th></tr></thead>
                <tbody>${rows}</tbody>
            </table>`;
        }
        _boxHistAllCache = { events, startDate, endDate };
    } catch (err) {
        tableEl.innerHTML = `<div style="padding:20px;text-align:center;color:#dc2626;">조회 실패: ${err.message}</div>`;
    }
}

// 전체 입출고 현황 엑셀 다운로드
function downloadBoxHistoryAllExcel() {
    if (!_boxHistAllCache || !_boxHistAllCache.events.length) { akmAlert('다운로드할 데이터가 없습니다. 먼저 조회해주세요.'); return; }
    const { events, startDate, endDate } = _boxHistAllCache;
    const typeLabel = { order: '업체 입고', transfer: '시온 이동', consume: '정산 차감' };

    let sOrder = 0, sTransfer = 0, sConsume = 0;
    events.forEach(e => {
        if (e.type === 'order') sOrder += e.qty;
        else if (e.type === 'transfer') sTransfer += e.qty;
        else if (e.type === 'consume') sConsume += e.qty;
    });

    const rows = [[`박스 전체 입출고 현황 (${startDate || ''} ~ ${endDate || ''})`]];
    rows.push([]);
    rows.push(['📥 업체 입고', sOrder, '🚚 시온 이동', sTransfer, '📤 정산 차감', sConsume]);
    rows.push([]);
    rows.push(['날짜', '박스 종류', '구분', '수량', '비고/품목']);
    events.forEach(e => {
        rows.push([
            e.date,
            e.productName || '',
            typeLabel[e.type] || e.type,
            e.sign > 0 ? e.qty : (e.sign < 0 ? -e.qty : e.qty),
            e.note || ''
        ]);
    });

    const ws = XLSX.utils.aoa_to_sheet(rows);
    ws['!cols'] = [{ wch: 13 }, { wch: 16 }, { wch: 14 }, { wch: 10 }, { wch: 50 }];
    ws['!merges'] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: 4 } }];

    if (XLSX.utils && ws['!ref']) {
        const range = XLSX.utils.decode_range(ws['!ref']);
        const border = { top:{style:'thin',color:{rgb:'999999'}}, bottom:{style:'thin',color:{rgb:'999999'}}, left:{style:'thin',color:{rgb:'999999'}}, right:{style:'thin',color:{rgb:'999999'}} };
        for (let R = range.s.r; R <= range.e.r; R++) {
            for (let C = range.s.c; C <= range.e.c; C++) {
                const ref = XLSX.utils.encode_cell({ r: R, c: C });
                if (!ws[ref]) ws[ref] = { t: 's', v: '' };
                const st = { border, alignment: { vertical: 'center' } };
                if (R === 0) { st.font = { bold: true, sz: 14 }; st.alignment = { horizontal: 'center', vertical: 'center' }; st.fill = { fgColor: { rgb: 'FFE0B2' } }; }
                if (R === 2) { st.font = { bold: true }; st.fill = { fgColor: { rgb: 'F0F7FF' } }; }
                if (R === 4) { st.font = { bold: true }; st.fill = { fgColor: { rgb: 'E6F0FA' } }; st.alignment = { horizontal: 'center' }; }
                if (R >= 5 && C === 3) { st.alignment = { ...st.alignment, horizontal: 'right' }; st.numFmt = '#,##0'; if (typeof ws[ref].v === 'number') ws[ref].t = 'n'; }
                ws[ref].s = st;
            }
        }
    }

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, '입출고현황');
    const today = new Date();
    const fname = `박스_입출고현황_${today.getFullYear()}-${String(today.getMonth()+1).padStart(2,'0')}-${String(today.getDate()).padStart(2,'0')}.xlsx`;
    XLSX.writeFile(wb, fname);
}

document.getElementById('box-hist-search-btn')?.addEventListener('click', loadBoxHistoryAll);
document.getElementById('box-hist-type')?.addEventListener('change', loadBoxHistoryAll);
document.getElementById('box-hist-product')?.addEventListener('change', loadBoxHistoryAll);
document.getElementById('box-hist-excel-btn')?.addEventListener('click', downloadBoxHistoryAllExcel);

window.editBoxStock = async function(id, field) {
    const item = boxInventoryData.find(i => i.id === id);
    if (!item) return;
    const label = field === 'company' ? '업체재고' : field === 'daesong' ? '대성(시온)재고' : '효돈재고';
    const current = field === 'company' ? item.companyStock : field === 'daesong' ? item.daesongStock : (item.hyodonStock || 0);
    const val = await akmPrompt(`${item.productName} - ${label} 실재고 입력\n(오늘 기준 실제 재고 수량 → 내일부터 입출고 자동 반영)`, current);
    if (val === null) return;
    const num = parseInt(val);
    if (isNaN(num) || num < 0) { akmAlert('올바른 숫자를 입력해주세요.'); return; }

    if (field === 'company') item.companyStock = num;
    else if (field === 'daesong') item.daesongStock = num;
    else item.hyodonStock = num;

    // UI 즉시 반영
    const total = item.companyStock + item.daesongStock + (item.hyodonStock || 0);
    const card = document.querySelector(`[data-box-id="${id}"][data-box-field="company"]`).closest('.leave-summary-card');
    card.querySelector('.num:first-of-type').textContent = total;
    card.querySelector('[data-box-field="company"]').textContent = item.companyStock;
    card.querySelector('[data-box-field="daesong"]').textContent = item.daesongStock;
    const hyoCell = card.querySelector('[data-box-field="hyodon"]');
    if (hyoCell) hyoCell.textContent = item.hyodonStock || 0;

    document.getElementById('box-inventory-save-row').style.display = '';
};

window.saveBoxInventory = async function() {
    try {
        for (const item of boxInventoryData) {
            await api(`/api/box-inventory/${item.id}`, 'PUT', {
                companyStock: item.companyStock,
                daesongStock: item.daesongStock,
                hyodonStock: item.hyodonStock || 0
            });
        }
        akmAlert('저장되었습니다.');
        document.getElementById('box-inventory-save-row').style.display = 'none';
    } catch (err) {
        akmAlert('저장 실패: ' + err.message);
    }
};

// 새로고침 버튼
document.getElementById('inventory-refresh-btn')?.addEventListener('click', async () => {
    const btn = document.getElementById('inventory-refresh-btn');
    btn.classList.add('spinning');
    try {
        await renderBoxInventory();
        const now = new Date();
        document.getElementById('inventory-refresh-time').textContent =
            `${String(now.getHours()).padStart(2,'0')}:${String(now.getMinutes()).padStart(2,'0')} 업데이트됨`;
    } catch (err) {
        console.error(err);
    } finally {
        btn.classList.remove('spinning');
    }
});

// 박스 통합 이력 모달 (자동차감 + 업체 입고 + 시온 이동) — 박스 카드 클릭 시
window.showBoxHistoryModal = async function(productName) {
    try {
        const r = await api(`/api/box-inventory/history?productName=${encodeURIComponent(productName)}`);
        const events = r.events || [];
        const s = r.summary || { consumed:0, ordered:0, transferred:0, count:0 };

        const typeMeta = {
            order:    { label: '📥 업체 입고',  color: '#16a34a' },
            transfer: { label: '🚚 시온 이동',  color: '#0066CC' },
            consume:  { label: '📤 정산 차감',  color: '#dc2626' }
        };

        const rows = events.map(e => {
            const meta = typeMeta[e.type] || { label: e.type, color: '#6b7280' };
            const qtyDisplay = e.sign > 0 ? `+${e.qty}` : (e.sign < 0 ? `−${e.qty}` : `${e.qty}`);
            const qtyColor = e.sign > 0 ? '#16a34a' : (e.sign < 0 ? '#dc2626' : '#0066CC');
            const noteText = (e.note || '').replace(/</g,'&lt;').replace(/>/g,'&gt;');
            const delBtn = (e.type === 'order' || e.type === 'transfer')
                ? `<button class="btn-danger" style="padding:2px 8px;font-size:11px;" onclick="deleteBoxMovement(${e.refId}, '${productName.replace(/'/g,"\\'")}')">삭제</button>`
                : (e.isAdjusted === false ? '<span style="color:#f59e0b;font-size:11px;">⏳ 미차감</span>' : '<span style="color:#16a34a;font-size:11px;">✅</span>');
            return `<tr>
                <td>${e.date}</td>
                <td style="color:${meta.color};font-weight:600;">${meta.label}</td>
                <td style="text-align:right;font-weight:700;color:${qtyColor};">${qtyDisplay}</td>
                <td style="font-size:12px;color:#6b7280;">${noteText}</td>
                <td style="text-align:center;">${delBtn}</td>
            </tr>`;
        }).join('');

        const bodyHtml = events.length === 0
            ? '<div style="padding:20px;text-align:center;color:#9ca3af;">아직 기록된 이력이 없습니다.</div>'
            : `<table class="data-table" style="font-size:13px;width:100%;">
                <thead><tr><th>날짜</th><th>구분</th><th style="text-align:right;">수량</th><th>비고/품목</th><th style="text-align:center;">관리</th></tr></thead>
                <tbody>${rows}</tbody>
            </table>`;

        const overlay = document.createElement('div');
        overlay.className = 'modal-overlay';
        overlay.innerHTML = `
            <div class="modal" style="max-width:820px;">
                <button class="modal-close" onclick="this.closest('.modal-overlay').remove()">×</button>
                <h3 style="margin-bottom:12px;">📊 ${productName} — 박스 이력</h3>
                <div style="background:#F0F7FF;padding:12px;border-radius:6px;margin-bottom:12px;display:flex;gap:14px;flex-wrap:wrap;font-size:13px;">
                    <span><strong style="color:#16a34a;">📥 업체 입고:</strong> +${s.ordered}</span>
                    <span><strong style="color:#0066CC;">🚚 시온 이동:</strong> ${s.transferred}</span>
                    <span><strong style="color:#dc2626;">📤 정산 차감:</strong> −${s.consumed}</span>
                </div>
                ${bodyHtml}
                <div style="display:flex;justify-content:space-between;margin-top:16px;">
                    <button class="btn-outline" onclick="downloadBoxHistoryExcel('${productName.replace(/'/g,"\\'")}')">📄 거래처 자료 (엑셀)</button>
                    <button class="btn-outline" onclick="this.closest('.modal-overlay').remove()">닫기</button>
                </div>
            </div>
        `;
        overlay.addEventListener('click', e => { if (e.target === overlay) overlay.remove(); });
        document.body.appendChild(overlay);

        // 다운로드용 캐시
        window._lastBoxHistory = { productName, events, summary: s };
    } catch (err) {
        akmAlert('이력 조회 실패: ' + err.message);
    }
};

// 박스 이동 기록 삭제
window.deleteBoxMovement = async function(id, productName) {
    if (!confirm('이 기록을 삭제하시겠습니까?\n박스재고가 등록 전 상태로 자동 복구됩니다.')) return;
    try {
        await api(`/api/box-movements/${id}`, 'DELETE');
        document.querySelectorAll('.modal-overlay').forEach(m => m.remove());
        await renderBoxInventory();
        showBoxHistoryModal(productName);
    } catch (err) { akmAlert('삭제 실패: ' + err.message); }
};

// 박스 이력 엑셀 다운로드 (거래처 제출용)
window.downloadBoxHistoryExcel = function(productName) {
    const cache = window._lastBoxHistory;
    if (!cache || cache.productName !== productName) { akmAlert('이력을 다시 조회해주세요.'); return; }
    const { events, summary } = cache;
    const typeLabel = { order: '업체 입고', transfer: '시온 이동', consume: '정산 차감' };

    const rows = [[`${productName} — 박스 이력 자료`]];
    rows.push([]);
    rows.push(['📥 업체 입고', summary.ordered, '🚚 시온 이동', summary.transferred, '📤 정산 차감', summary.consumed]);
    rows.push([]);
    rows.push(['날짜', '구분', '수량', '비고/품목']);
    events.forEach(e => {
        rows.push([
            e.date,
            typeLabel[e.type] || e.type,
            e.sign > 0 ? e.qty : (e.sign < 0 ? -e.qty : e.qty),
            e.note || ''
        ]);
    });

    const ws = XLSX.utils.aoa_to_sheet(rows);
    ws['!cols'] = [{ wch: 13 }, { wch: 14 }, { wch: 10 }, { wch: 50 }];
    ws['!merges'] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: 3 } }];

    // 스타일링 — 헤더/합계 강조
    if (XLSX.utils && ws['!ref']) {
        const range = XLSX.utils.decode_range(ws['!ref']);
        const border = { top:{style:'thin',color:{rgb:'999999'}}, bottom:{style:'thin',color:{rgb:'999999'}}, left:{style:'thin',color:{rgb:'999999'}}, right:{style:'thin',color:{rgb:'999999'}} };
        for (let R = range.s.r; R <= range.e.r; R++) {
            for (let C = range.s.c; C <= range.e.c; C++) {
                const ref = XLSX.utils.encode_cell({ r: R, c: C });
                if (!ws[ref]) ws[ref] = { t: 's', v: '' };
                const st = { border, alignment: { vertical: 'center' } };
                if (R === 0) { st.font = { bold: true, sz: 14 }; st.alignment = { horizontal: 'center', vertical: 'center' }; st.fill = { fgColor: { rgb: 'FFE0B2' } }; }
                if (R === 2) { st.font = { bold: true }; st.fill = { fgColor: { rgb: 'F0F7FF' } }; }
                if (R === 4) { st.font = { bold: true }; st.fill = { fgColor: { rgb: 'E6F0FA' } }; st.alignment = { horizontal: 'center' }; }
                if (R >= 5 && C === 2) { st.alignment = { ...st.alignment, horizontal: 'right' }; st.numFmt = '#,##0'; if (typeof ws[ref].v === 'number') ws[ref].t = 'n'; }
                ws[ref].s = st;
            }
        }
    }

    const wb = XLSX.utils.book_new();
    const sheetName = productName.length > 28 ? productName.substring(0, 28) : productName;
    XLSX.utils.book_append_sheet(wb, ws, sheetName);
    const today = new Date();
    const fname = `${productName}_박스이력_${today.getFullYear()}-${String(today.getMonth()+1).padStart(2,'0')}-${String(today.getDate()).padStart(2,'0')}.xlsx`;
    XLSX.writeFile(wb, fname);
};

// 박스 입고/이동 등록 모달
document.getElementById('box-movement-btn')?.addEventListener('click', () => {
    const optionsHtml = (boxInventoryData || []).map(b => `<option value="${b.productName}">${b.productName}</option>`).join('');
    const today = new Date();
    const todayStr = `${today.getFullYear()}-${String(today.getMonth()+1).padStart(2,'0')}-${String(today.getDate()).padStart(2,'0')}`;

    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay';
    overlay.innerHTML = `
        <div class="modal" style="max-width:480px;">
            <button class="modal-close" onclick="this.closest('.modal-overlay').remove()">×</button>
            <h3 style="margin-bottom:14px;">📥 박스 입고/이동 등록</h3>
            <div style="font-size:12px;color:#6b7280;margin-bottom:12px;line-height:1.5;">
                💡 <strong>업체 입고</strong>: 제작 업체에서 박스가 들어옴 → <strong>업체재고 +</strong><br>
                💡 <strong>시온 이동</strong>: 업체재고에서 대성으로 배달 → <strong>업체재고 - / 대성재고 +</strong><br>
                💡 <strong>효돈 이동</strong>: 업체재고에서 효돈으로 배달 → <strong>업체재고 - / 효돈재고 +</strong>
            </div>
            <div style="display:flex;flex-direction:column;gap:10px;">
                <div>
                    <label style="font-size:13px;font-weight:600;display:block;margin-bottom:4px;">구분</label>
                    <div style="display:flex;gap:8px;flex-wrap:wrap;">
                        <label style="flex:1;min-width:120px;padding:10px;border:2px solid #16a34a;border-radius:6px;cursor:pointer;text-align:center;background:#f0fdf4;">
                            <input type="radio" name="mov-type" value="order" checked style="margin-right:6px;">📥 업체 입고
                        </label>
                        <label style="flex:1;min-width:120px;padding:10px;border:2px solid #0066CC;border-radius:6px;cursor:pointer;text-align:center;background:#F0F7FF;">
                            <input type="radio" name="mov-type" value="transfer" style="margin-right:6px;">🚚 시온 이동
                        </label>
                        <label style="flex:1;min-width:120px;padding:10px;border:2px solid #4F46E5;border-radius:6px;cursor:pointer;text-align:center;background:#EEF0FF;">
                            <input type="radio" name="mov-type" value="transfer_hyodon" style="margin-right:6px;">🚚 효돈 이동
                        </label>
                    </div>
                </div>
                <div>
                    <label style="font-size:13px;font-weight:600;display:block;margin-bottom:4px;">박스 종류</label>
                    <select id="mov-product" class="form-input" style="width:100%;">${optionsHtml}</select>
                </div>
                <div style="display:flex;gap:10px;">
                    <div style="flex:1;">
                        <label style="font-size:13px;font-weight:600;display:block;margin-bottom:4px;">수량</label>
                        <input type="number" id="mov-qty" class="form-input" placeholder="예: 100" min="1" style="width:100%;">
                    </div>
                    <div style="flex:1;">
                        <label style="font-size:13px;font-weight:600;display:block;margin-bottom:4px;">날짜</label>
                        <input type="text" id="mov-date" class="form-input akm-date" value="${todayStr}" style="width:100%;" readonly autocomplete="off" placeholder="날짜 선택">
                    </div>
                </div>
                <div>
                    <label style="font-size:13px;font-weight:600;display:block;margin-bottom:4px;">비고 (선택)</label>
                    <input type="text" id="mov-note" class="form-input" placeholder="예: 한라포장 주문분 / 시온 1차 배달" style="width:100%;">
                </div>
            </div>
            <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:18px;">
                <button class="btn-outline" onclick="this.closest('.modal-overlay').remove()">취소</button>
                <button class="btn-primary" id="mov-save">💾 저장</button>
            </div>
        </div>
    `;
    overlay.querySelector('#mov-save').addEventListener('click', async () => {
        const movementType = overlay.querySelector('input[name="mov-type"]:checked').value;
        const productName = overlay.querySelector('#mov-product').value;
        const qty = Number(overlay.querySelector('#mov-qty').value) || 0;
        const date = overlay.querySelector('#mov-date').value;
        const note = overlay.querySelector('#mov-note').value.trim();
        if (qty <= 0) { akmAlert('수량을 입력해주세요.'); return; }
        if (!date) { akmAlert('날짜를 선택해주세요.'); return; }
        const btn = overlay.querySelector('#mov-save');
        btn.disabled = true; btn.textContent = '저장 중...';
        try {
            await api('/api/box-movements', 'POST', { productName, movementType, qty, date, note });
            overlay.remove();
            await renderBoxInventory();
            akmAlert('등록 완료');
        } catch (err) {
            akmAlert('등록 실패: ' + err.message);
            btn.disabled = false; btn.textContent = '💾 저장';
        }
    });
    overlay.addEventListener('click', e => { if (e.target === overlay) overlay.remove(); });
    document.body.appendChild(overlay);
});

// =============================================
// 송장변환
// =============================================
// #463(대표 GO 9/21): 구버전 송장변환 화면 코드(업로드·불러오기·통합 변환·미리보기) 제거 — 메뉴는 /invoice-v2.html(iframe).
//   ⚠️ 아래 「detectSize ~ 채널 초기화 표식」·「qtyAggregated ~ resetInvoiceQty」 두 구간은 v2(invoice-v2.js)가 그대로 잘라 실행한다 — 표식 줄·함수 이름을 바꾸지 말 것.

// 사이즈 감지
// #1140(대표 11/13 실사고 「크기는 “S싸이즈“로 … 지난번 2s는 작아서 불편」 → 2S 로 나감): 오매칭보다 미매칭 — 애매하면 자동으로 정하지 않는다(null)
//   ①「싸이즈」 = 「사이즈」 ②서로 다른 사이즈 낱말(2S·S·M · 투에스·에스·엠 등)이 둘 이상이면 null ③사이즈 낱말 바로 뒤(10자 안)에 부정·비교 말(말고·빼고·아닌·싫·작아·커서·불편 …)이 붙으면 null
//   한글 낱말을 먼저 찾아 그 자리를 지운 뒤 영문을 찾는다(「투에스」 안의 「에스」를 S 로 또 세지 않게)
function detectSize(msg) {
    if (!msg) return null;
    const r = sizeScan(msg.trim());
    if (r.sizes.length !== 1 || r.neg) return null;
    return r.sizes[0];
}
const SIZE_NEG_AFTER = /말고|빼고|아닌|아니|싫|작아|작았|작더|작던|커서|컸|크더|크던|불편|별로/;
function sizeScan(msg) {
    const low = String(msg || '').toLowerCase().replace(/싸이즈/g, '사이즈');
    let s = low; const hits = [];
    const take = (re, f) => { s = s.replace(re, function (m) { const a = arguments, off = a[a.length - 2]; hits.push({ size: f(a), end: off + m.length }); return ' '.repeat(m.length); }); };
    take(/투에스|2에스/g, () => '2S');
    take(/에스|스몰/g, () => 'S');
    take(/엠|미디엄|미듐/g, () => 'M');
    take(/(2s|s|m)\s*사이즈/g, a => a[1].toUpperCase());
    take(/\b(2s|s|m)\b/g, a => a[1].toUpperCase());
    return { low, hits, sizes: [...new Set(hits.map(h => h.size))], neg: hits.some(h => SIZE_NEG_AFTER.test(low.slice(h.end, h.end + 10))) };
}
// #1140: 손님 메모의 사이즈 말이 애매한가(사이즈 둘 이상 · 사이즈 뒤 부정·비교 말 · 사이즈 낱말 없이 「소과·작은」 말에 부정·비교 말) — 참이면 꼬리를 붙이지 않는다(최종발주가 확인 카드로)
function sizeAmbig(msg) {
    if (!msg) return false;
    const r = sizeScan(msg.trim());
    if (r.sizes.length > 1 || (r.sizes.length === 1 && r.neg)) return true;
    return !r.sizes.length && /작은|작게|작다|작아|소과/.test(r.low) && /말고|빼고|싫|아닌|아니|작아서|작았|작더|작던|불편|별로/.test(r.low);
}

// 품목명 카탈로그 (품목명 추가(03.03).xlsx 기준)
const PRODUCT_CATALOG = new Set([
    '★추천 선물세트 / 상품 및 과수: 한라봉&카라향 3kg(2종세트)',
    '★추천 선물세트 / 상품 및 과수: 한라봉&카라향 5kg(2종세트)',
    '과수 및 크기: 제주 레몬3kg(혼합과)',
    '과수 및 크기: 제주 레몬5kg(혼합과)',
    '과수 및 크기: 제주 레몬10kg(혼합과)',
    '과수 및 크기: 제주 못난이 레몬5kg(랜덤과)',
    '과수 및 크기: 제주 못난이 레몬10kg(랜덤과)',
    '과즙팡팡 황금향 / 상품 및 과수: 황금향 가정용 - 3kg(중소과 17과 전후)',
    '과즙팡팡 황금향 / 상품 및 과수: 황금향 가정용 - 5kg(중소과 27과 전후)',
    '과즙팡팡 황금향 / 상품 및 과수: 황금향 선물용 - 3kg(중대과 7~15과)',    /* 지시 #428(9/7): 네이버 옵션명 대과→중대과 · 5kg 13~23과→13~25과 */
    '과즙팡팡 황금향 / 상품 및 과수: 황금향 선물용 - 5kg(중대과 13~25과)',   /* 지시 #428 */
    '과즙팡팡 황금향 / 상품 및 과수: 황금향 못난이 - 5kg(랜덤과)',    /* 지시 #406: 8월 신규 옵션 — 누락으로 가정용 오매칭됐던 것 */
    '과즙팡팡 황금향 / 상품 및 과수: 황금향 못난이 - 10kg(랜덤과)',   /* 지시 #406 */
    '과즙팡팡 황금향 / 상품 및 과수: 노지 황금향 가정용 - 5kg(혼합과)',   /* #972(대표 11/2 노지 황금향 오픈 · 단가표 이름과 글자 같게) */
    '과즙팡팡 황금향 / 상품 및 과수: 노지 황금향 가정용 - 10kg(혼합과)',
    '과즙팡팡 황금향 / 상품 및 과수: 노지 황금향 못난이 - 5kg(혼합과)',
    '과즙팡팡 황금향 / 상품 및 과수: 노지 황금향 못난이 - 10kg(혼합과)',
    '하우스 한라봉 / 상품 및 과수: 한라봉 가정용 - 3kg(중소과 18과 전후)',
    '하우스 한라봉 / 상품 및 과수: 한라봉 가정용 - 5kg(중소과 28과 전후)',
    '하우스 한라봉 / 상품 및 과수: 한라봉 가정용 - 10kg(중소과 55과 전후)',
    '하우스 한라봉 / 상품 및 과수: 한라봉 선물용 - 3kg(대과 7~13과)',
    '하우스 한라봉 / 상품 및 과수: 한라봉 선물용 - 5kg(대과 12~22과)',
    '하우스 한라봉 / 상품 및 과수: 한라봉 못난이 - 5kg(랜덤과)',
    '하우스 한라봉 / 상품 및 과수: 한라봉 못난이 - 10kg(랜덤과)',
    '제주자몽 / 상품 및 과수: 제주자몽 가정용 3kg(10과전후)',
    '제주자몽 / 상품 및 과수: 제주자몽 가정용 5kg(17과전후)',
    '제주자몽 / 상품 및 과수: 제주자몽 선물용 3kg(10과전후)',
    '제주자몽 / 상품 및 과수: 제주자몽 선물용 5kg(17과전후)',
    '제주자몽 / 상품 및 과수: 제주자몽 못난이 5kg(랜덤과)',
    '제주자몽 / 상품 및 과수: 제주자몽 못난이 10kg(랜덤과)',
    '블러드오렌지 / 상품 및 과수: 블러드오렌지 가정용 5kg(랜덤과)',
    '블러드오렌지 / 상품 및 과수: 블러드오렌지 가정용 3kg(랜덤과)',
    '블러드오렌지 / 상품 및 과수: 블러드오렌지 못난이 5kg(랜덤과)',
    '살살녹는 수라향 / 상품 및 과수: 수라향 가정용 - 5kg(랜덤과)',
    '살살녹는 수라향 / 상품 및 과수: 수라향 가정용 - 3kg(랜덤과)',
    '살살녹는 수라향 / 상품 및 과수: 수라향 못난이 - 5kg(랜덤과)',
    '제주 하귤 / 상품 및 과수: 하귤 가정용 4.5kg(랜덤과)',
    '제주 하귤 / 상품 및 과수: 하귤 가정용 9kg(랜덤과)',
    '새콤달콤 카라향 / 상품 및 과수: 카라향 가정용 - 3kg(24과 전후)',
    '새콤달콤 카라향 / 상품 및 과수: 카라향 가정용 - 5kg(40과 전후)',
    '새콤달콤 카라향 / 상품 및 과수: 카라향 가정용 - 9kg(72과 전후)',
    '새콤달콤 카라향 / 상품 및 과수: 카라향 선물용 - 2kg(10~17과)',
    '맛이진한 세미놀귤 / 세미놀귤 가정용 - 3kg(랜덤과)',
    '맛이진한 세미놀귤 / 세미놀귤 가정용 - 5kg(랜덤과)',
    '맛이진한 세미놀귤 / 세미놀귤 가정용 - 10kg(랜덤과)',
    '맛이진한 세미놀귤 / 세미놀귤 못난이 - 5kg(랜덤과)',
    '고당도 하우스감귤 / 상품 및 과수: 하우스감귤 가정용 - 2.5kg(로얄과)',
    '고당도 하우스감귤 / 상품 및 과수: 하우스감귤 가정용 - 2.5kg(소과)',
    '고당도 하우스감귤 / 상품 및 과수: 하우스감귤 가정용 - 4.5kg(로얄과)',
    '고당도 하우스감귤 / 상품 및 과수: 하우스감귤 가정용 - 4.5kg(중대과)',
    '고당도 하우스감귤 / 상품 및 과수: 하우스감귤 가정용 - 4.5kg(소과)',
    '고당도 하우스감귤 / 상품 및 과수: 하우스감귤 가정용 - 4kg(소과)',   /* #424(대표 9/2): 행사★소과 2.5→중량up 4kg — 중량up 파서가 4kg(소과)를 만들 수 있게 (행사 종료 후에도 무해 — 이 이름의 옵션이 없으면 절대 안 걸림) */
    '고당도 하우스감귤 / 상품 및 과수: 하우스감귤 가정용 - 4kg(로얄과)',   /* #534(대표 10/5): 행사★로얄과 2.5→중량up 4kg — 중량up 파서가 4kg(로얄과)를 만들 수 있게(#424 소과 행사와 같은 한 줄 · 행사가 끝나도 무해) */
    '고당도 하우스감귤 / 상품 및 과수: 하우스감귤 가정용 - 10kg(로얄과)',
    '고당도 하우스감귤 / 상품 및 과수: 하우스감귤 선물용 - 3kg(로얄과)',
    '미니밤호박 특품최상급 / 상품 및 과수: 특품 3kg(6~12개)',
    '미니밤호박 특품최상급 / 상품 및 과수: 특품 5kg(10~20개)',
    '미니밤호박 특품최상급 / 상품 및 과수: 특품 10kg(20~40개)',
    '미니밤호박 중품못난이 / 상품 및 과수: 못난이 3kg(랜덤과)',
    '미니밤호박 중품못난이 / 상품 및 과수: 못난이 5kg(랜덤과)',
    '미니밤호박 중품못난이 / 상품 및 과수: 못난이 10kg(랜덤과)',
    '미니밤호박 꼬마 / 상품 및 과수: 한입밤호박 3kg(15과 전후)',
    '미니밤호박 꼬마 / 상품 및 과수: 한입밤호박 5kg(25과 전후)',
    '미니밤호박 꼬마 / 상품 및 과수: 한입밤호박 10kg(50과 전후)',
    '초당옥수수 / 중품 10+1개입',
    '초당옥수수 / 중품 20+2개입',
    '최상품 청귤(풋귤) 5kg',
    '최상품 청귤(풋귤) 10kg',
    /* #497(10/1 오픈): 그린레몬·레드키위·유라조생 표준명(규칙 파서 결과 검증용 — pricing 이름과 글자 동일) */
    '과수 및 크기: 제주 그린레몬3kg(중소과)',
    '과수 및 크기: 제주 그린레몬5kg(중소과)',
    '과수 및 크기: 제주 그린레몬10kg(중소과)',
    '과수 및 크기: 제주 그린레몬 못난이5kg(랜덤과)',   /* #686(10/14): 네이버 전용 신규 옵션 — 네이버 옵션 글자 그대로(「못난이5kg」 붙여 씀) */
    '과수 및 크기: 제주산 레드키위 3kg(로얄과)',
    '과수 및 크기: 제주산 레드키위 5kg(로얄과)',
    '과수 및 크기: 제주산 레드키위 10kg(로얄과)',
    '유라품종 노지감귤 / 상품 및 과수: 가정용 - 3kg(로얄과 2S~M)',
    '유라품종 노지감귤 / 상품 및 과수: 가정용 - 3kg(소과 2S미만)',
    '유라품종 노지감귤 / 상품 및 과수: 가정용 - 3kg(중대과 L이상)',
    '유라품종 노지감귤 / 상품 및 과수: 가정용 - 5kg(로얄과 2S~M)',
    '유라품종 노지감귤 / 상품 및 과수: 가정용 - 5kg(소과 2S미만)',
    '유라품종 노지감귤 / 상품 및 과수: 가정용 - 5kg(중대과 L이상)',
    '유라품종 노지감귤 / 상품 및 과수: 가정용 - 10kg(로얄과 2S~M)',
    '유라품종 노지감귤 / 상품 및 과수: 가정용 - 10kg(소과 2S미만)',
    '유라품종 노지감귤 / 상품 및 과수: 가정용 - 10kg(중대과 L이상)',
    /* #972(대표 11/2 노지귤 오픈 · 유라 후속) */
    '새콤달콤 노지감귤 / 상품 및 과수: 가정용 - 3kg(로얄과 2S~M)',
    '새콤달콤 노지감귤 / 상품 및 과수: 가정용 - 3kg(소과 2S미만)',
    '새콤달콤 노지감귤 / 상품 및 과수: 가정용 - 3kg(중대과 L이상)',
    '새콤달콤 노지감귤 / 상품 및 과수: 가정용 - 5kg(로얄과 2S~M)',
    '새콤달콤 노지감귤 / 상품 및 과수: 가정용 - 5kg(소과 2S미만)',
    '새콤달콤 노지감귤 / 상품 및 과수: 가정용 - 5kg(중대과 L이상)',
    '새콤달콤 노지감귤 / 상품 및 과수: 가정용 - 10kg(로얄과 2S~M)',
    '새콤달콤 노지감귤 / 상품 및 과수: 가정용 - 10kg(소과 2S미만)',
    '새콤달콤 노지감귤 / 상품 및 과수: 가정용 - 10kg(중대과 L이상)',
    '고당도 타이벡감귤 / 상품 및 과수: 가정용 - 3kg(소과 2S미만)',   /* #842(대표 10/25 타이벡 오픈 · 단가표 #115 이름 그대로 = 유라 꼴) */
    '고당도 타이벡감귤 / 상품 및 과수: 가정용 - 3kg(로얄과 2S~M)',
    '고당도 타이벡감귤 / 상품 및 과수: 가정용 - 4kg(로얄과 2S~M)',   /* #1381(대표 12/6): 행사★타이벡귤 3kg로얄과→중량up 4kg — 중량up 파서가 4kg(로얄과 2S~M)를 만들 수 있게(#424·#534 하우스 행사와 같은 한 줄 · 행사가 끝나도 무해) */
    '고당도 타이벡감귤 / 상품 및 과수: 가정용 - 5kg(로얄과 2S~M)',
    '고당도 타이벡감귤 / 상품 및 과수: 가정용 - 10kg(로얄과 2S~M)',
    '고당도 타이벡감귤 / 상품 및 과수: 가정용 - 5kg(중대과 L이상)',
    '고당도 타이벡감귤 / 상품 및 과수: 가정용 - 8kg(중대과 L이상)',   /* #1381-E(대표 12/6): 행사★타이벡귤 5kg중대과→중량up 8kg — 중량up 파서가 8kg(중대과 L이상)를 만들 수 있게(4kg 로얄과 줄과 같은 한 줄 · 행사가 끝나도 무해) */
    '고당도 타이벡감귤 / 상품 및 과수: 선물용 - 3kg(로얄과 2S~M)',
]);

// 송장변환 품목 매칭 = 오늘 품목별 금액(pricing) 기반 (대표 7/20)
// matchProductRaw(정교한 옵션 파서)로 표준 품목명 생성 → 오늘 pricing 품목과 특징 매칭 →
// pricing에 있으면 그 품목명, 없으면 [미매칭]. pricing 미로드 시 표준명 폴백. 중간발주도 공유.
let aoInvoicePricingNames = []; // 오늘 유효 pricing 품목명 (전체)
let aoInvoicePricingByPartner = {}; // 거래처별 품목명 Set (대표 7/21 — 중간발주 필터·엑셀 색상)
async function aoLoadInvoicePricing() {
    try {
        // 대표 7/21: 직원도 쓸 수 있는 경량 카탈로그 API (품목명·거래처만, 단가 제외) — 권한(adminOnly) 문제로 직원 화면에 매칭·색상·필터 안 되던 것 수정
        const data = await api('/api/invoice/catalog');
        const names = new Set();
        aoInvoicePricingByPartner = {};
        Object.entries(data.byPartner || {}).forEach(([partner, arr]) => {
            const set = aoInvoicePricingByPartner[partner] = new Set();
            (arr || []).forEach(n => { if (n) { names.add(n); set.add(n); } });
        });
        aoInvoicePricingNames = [...names];
    } catch (e) { aoInvoicePricingNames = []; aoInvoicePricingByPartner = {}; console.error('송장변환 카탈로그 로드 실패:', e); }
}
// 품목명 → 거래처 판정 (매칭된 pricing 이름 기준, 미매칭이면 null) — 대표 7/21
function aoItemPartner(name) {
    if (!name || String(name).startsWith('[미매칭]')) return null;
    for (const [partner, set] of Object.entries(aoInvoicePricingByPartner)) {
        if (set.has(name)) return partner;
    }
    return null;
}
// 품목명 → 특징(과일·용도·중량·등급) 추출 (정산 matchItemToPricing과 같은 개념, 송장변환용 프론트 판)
function aoInvoiceFeat(name) {
    const t = String(name || '').replace(/\s/g, '');
    const fruit = (t.match(/하우스감귤|미니밤호박|한입밤호박|황금향|한라봉|천혜향|새콤달콤카라향|카라향|레드향|세미놀귤|자몽|그린레몬|레드키위|유라품종|새콤달콤노지감귤|타이벡감귤|레몬|블러드오렌지|수라향|하귤|청귤|풋귤|초당옥수수|취나물/) || [])[0] || '';   /* #497: 그린레몬·레드키위·유라품종 추가 — 그린레몬은 레몬보다 앞(옛 「레몬」 이름과 구분) */
    const use = (t.match(/특품|못난이|한입|가정용|선물용|프리미엄/) || [])[0] || '';
    const weight = ((t.match(/(\d+(?:\.\d+)?)kg/) || [])[1]) || '';
    const grade = (t.match(/로얄과|중대과|소과|랜덤과|중소과|대과/) || [])[0] || '';
    return { fruit, use, weight, grade };
}
function aoMatchToPricing(standardName, pricingNames) {
    const s = aoInvoiceFeat(standardName);
    if (!s.fruit || !s.weight) return null;
    for (const pn of pricingNames) {
        const p = aoInvoiceFeat(pn);
        if (p.fruit === s.fruit && p.weight === s.weight
            && (p.use === s.use || (!s.use && !p.use))
            && (p.grade === s.grade || (!s.grade && !p.grade))) return pn;
    }
    return null;
}
// 송장변환 화면: 오늘 판매 품목 목록 로드·표시 (읽기 전용 — 품목별 금액과 동일)
async function aoRenderInvoiceCatalog() {
    await aoLoadInvoicePricing();
    const box = document.getElementById('invoice-catalog-list');
    if (!box) return;
    if (!aoInvoicePricingNames.length) {
        box.innerHTML = '<div style="color:#9ca3af;font-size:13px;">오늘 기준 품목별 금액이 없습니다 — 품목별 금액 메뉴에서 이번 기간을 등록하세요.</div>';
        return;
    }
    box.innerHTML = `<div style="color:#666;font-size:13px;margin-bottom:8px;">총 <strong>${aoInvoicePricingNames.length}</strong>개 품목</div>`
        + '<div style="display:flex;flex-direction:column;gap:4px;">'
        + aoInvoicePricingNames.map(n => `<div style="padding:6px 10px;background:#f7f9fc;border-radius:6px;font-size:13px;">${aoEsc(n)}</div>`).join('')
        + '</div>';
}
// #497: 옵션 문자열 ↔ pricing 품목명 「통째 포함」 대조용 정규화 키 — 공백·구분 기호·칸 이름만 제거(글자 자체는 안 바꿈)
function aoMatchKey(s) {
    return String(s || '')
        .replace(/(?:아꼼이네\s*)?상품\s*선택\s*[:=]|상품\s*및\s*과수\s*:|과수\s*및\s*크기\s*:/g, '')
        .replace(/[\s\/·]/g, '');
}
function matchProduct(rawText) {
    /* 지시 #406(대표 8/24): pricing(품목별 금액) 정식 품목명이 옵션 문자열에 「통째로」 들어 있으면 최우선 채택.
       — 대표 운용 모델 그대로: 신규 네이버 옵션은 품목별 금액에 등록만 하면 송장변환·중간발주 매칭이 자동 연동(규칙 파서 수정 불요).
       전체 이름 일치만 인정(부분·토큰 매칭 아님·복수 후보면 긴 이름)이라 오매칭>미매칭 원칙에 안전.
       실사고: 황금향 못난이 5kg(신규 옵션)가 규칙 파서에 분기가 없어 「가정용 5kg」로 조용히 오매칭 집계.
       ⚠️ 중량up 행사 옵션은 원래 중량 이름이 문자열에 통째로 남아 옛 중량을 집을 수 있어 종전 규칙 경로 우선. */
    const raw = String(rawText || '');
    if (aoInvoicePricingNames.length && !/중량\s*(?:up|업)/i.test(raw)) {
        let hit = null;
        for (const nm of aoInvoicePricingNames) { if (nm && raw.includes(nm) && (!hit || nm.length > hit.length)) hit = nm; }
        if (hit) return hit;
        /* 지시 #497(대표 실물 10/1): 자사몰(카페24) 주문은 같은 옵션을 「제주 감귤 상품 선택=2. (제철)유라품종 노지감귤 · 가정용 - 3kg(로얄과 2S~M)」처럼
           「 / 상품 및 과수: 」 대신 「 · 」로 잇고, 레몬·키위는 「상품 선택=」 뒤에 옵션만 와서 pricing 이름이 통째로 안 들어 있어 [미매칭]이 됐다.
           → 띄어쓰기·구분 기호(/ ·)·칸 이름(「상품 및 과수:」「과수 및 크기:」「상품선택:」「상품 선택=」)만 벗긴 뒤 다시 「통째 포함」 대조.
           여전히 전체 이름(품목·용도·중량·등급 전부) 일치만 인정 — 토큰·부분 매칭 아님(오매칭>미매칭 원칙 그대로). */
        const rawKey = aoMatchKey(raw);
        for (const nm of aoInvoicePricingNames) { const k = aoMatchKey(nm); if (k && rawKey.includes(k) && (!hit || nm.length > hit.length)) hit = nm; }
        if (hit) return hit;
    }
    const std = matchProductRaw(rawText);
    if (typeof std !== 'string' || std.startsWith('[미매칭]')) return std;
    if (!aoInvoicePricingNames.length) return std; // pricing 미로드 시 표준명 폴백 (안전)
    const matched = aoMatchToPricing(std, aoInvoicePricingNames);
    return matched || ('[미매칭] ' + String(rawText || '').trim());
}

// 상품 카탈로그 매칭 (정교한 옵션정보 파서 → 표준 품목명)
function matchProductRaw(rawText) {
    const t = rawText || '';
    // 초당옥수수: kg가 아닌 '개입(개수)' 단위라 중량 매칭 전에 처리
    if (/옥수수/.test(t)) {
        // 초당옥수수(07.06 시작): 'N+M개입' 형식 (중품, 예: 10+1개입 / 20+2개입)
        const cm2 = t.match(/(\d+)\s*\+\s*(\d+)\s*개/);
        if (cm2) {
            const result = '초당옥수수 / 중품 ' + cm2[1] + '+' + cm2[2] + '개입';
            if (PRODUCT_CATALOG.has(result)) return result;
            return '[미매칭] ' + t.trim();
        }
        // 애플초당옥수수(종료): 'N개입' 단위 — 카탈로그 제거로 [미매칭] 처리됨
        const cm = t.match(/(\d+)\s*개/);
        const result = cm ? ('애플초당옥수수 미니 / ' + cm[1] + '개입') : null;
        if (result && PRODUCT_CATALOG.has(result)) return result;
        return '[미매칭] ' + t.trim();
    }
    // 중량up 행사: "3kg→중량up 5kg" 등 패턴에서 업그레이드된 중량 추출
    const weightUpMatch = t.match(/중량\s*(?:up|업|UP)\s*(\d+\.?\d*)\s*kg/i);
    const wm = weightUpMatch ? weightUpMatch : t.match(/(\d+\.?\d*)\s*kg/i);
    if (!wm) return '[미매칭] ' + t.trim();
    const w = parseFloat(wm[1]);
    const wStr = w + 'kg';

    let result = null;

    if (/수라향.*한라봉.*카라향|한라봉.*카라향.*수라향|수라향.*카라향.*한라봉|카라향.*수라향.*한라봉|카라향.*한라봉.*수라향|한라봉.*수라향.*카라향/.test(t)) {
        result = '★추천 선물세트 / 상품 및 과수: 수라향&한라봉&카라향 ' + wStr + '(3종세트)';
    } else if (/2종세트|한라봉.*카라향|카라향.*한라봉/.test(t)) {
        result = '★추천 선물세트 / 상품 및 과수: 한라봉&카라향 ' + wStr + '(2종세트)';
    } else if (/3종세트|레드향.*한라봉.*천혜향|한라봉.*천혜향.*레드향/.test(t)) {
        result = '★추천 선물세트 / 상품 및 과수: 레드향&한라봉&천혜향 ' + wStr + '(3종세트)';
    } else if (/블러드오렌지|블러드\s*오렌지/.test(t)) {
        if (/못난이/.test(t)) {
            result = '블러드오렌지 / 상품 및 과수: 블러드오렌지 못난이 ' + wStr + '(랜덤과)';
        } else {
            result = '블러드오렌지 / 상품 및 과수: 블러드오렌지 가정용 ' + wStr + '(랜덤과)';
        }
    } else if (/수라향/.test(t)) {
        if (/선물/.test(t)) {
            const detail = w === 3 ? '중대과 10~16과' : '중대과 15~25과';
            result = '살살녹는 수라향 / 상품 및 과수: 수라향 선물용 - ' + wStr + '(' + detail + ')';
        } else if (/못난이/.test(t)) {
            result = '살살녹는 수라향 / 상품 및 과수: 수라향 못난이 - ' + wStr + '(랜덤과)';
        } else {
            result = '살살녹는 수라향 / 상품 및 과수: 수라향 가정용 - ' + wStr + '(랜덤과)';
        }
    /* 지시 #497(10/1 오픈 3품목): 쿠팡 옵션(「제주아꼼이네 제철 제주레몬 출하, 1박스, 그린레몬 중소과 10kg」)처럼 단어 순서가 다른 문자열은
       통째 포함 대조로 못 잡으므로 표준명 규칙 분기를 둔다(#406 못난이·#428 중대과와 같은 계열). 그린레몬·레드키위는 「레몬」·「감귤」보다 먼저 본다.
       🔴 「레몬」만 있고 「그린」이 없는 옵션(옛 이름 「제주 레몬3kg(중소과)」)은 종전대로 혼합과 표준명 → 등급 불일치 → [미매칭](대표 확인 10/1 "수기로"). */
    } else if (/그린\s*레몬/.test(t)) {
        /* #686(대표 10/14 신규 · 네이버 전용): 「제주 그린레몬 못난이5kg(랜덤과)」 — 못난이 갈래가 없으면 단가표에 이름이 빠진 날 「5kg(중소과)」로 조용히 오매칭된다(#406 황금향 못난이와 같은 꼴) → 표준명을 따로 둔다. 단가표에 이름이 있으면 위 「통째 포함」이 먼저 잡는다. */
        if (/못난이/.test(t)) result = '과수 및 크기: 제주 그린레몬 못난이' + wStr + '(랜덤과)';
        else result = '과수 및 크기: 제주 그린레몬' + wStr + '(중소과)';
    } else if (/레드\s*키위|키위/.test(t)) {
        result = '과수 및 크기: 제주산 레드키위 ' + wStr + '(로얄과)';
    /* #972(대표 11/2 노지귤·노지 황금향 오픈 · 오매칭>미매칭 · #406 과 같은 계열): 단가표 이름과 글자가 다른 옵션(랜덤과·쿠팡 짧은 글)이 기존 황금향·감귤 분기로 조용히 떨어지지 않게 유라 분기보다 먼저 본다.
       쿠팡 옛 유라 상품명 「…새콤달콤 유라품종 노지감귤」은 상품명이 옵션 글 앞에 붙어 오므로 그 글자를 지운 나머지로 노지를 가른다(옛 유라 주문은 종전 유라 분기 그대로).
       노지 황금향 = 선물용·하우스 황금향 글이 같이 있거나 다른 만감이 같이 있으면 짐작하지 않고 [미매칭](카탈로그에 없는 중량도 [미매칭]).
       노지귤 = 등급 글자가 없거나 타이벡·하우스·비가림·선물 글이 같이 있으면 [미매칭] · 「유라」가 남아 있으면 종전 유라 분기. */
    } else if (/황금향/.test(t) && /노지/.test(t.replace(/유라\s*품종\s*노지\s*감귤/g, ''))) {
        if (!/선물|하우스\s*황금향|한라봉|천혜향|레드향|세미놀|카라향|자몽|하귤/.test(t)) result = '과즙팡팡 황금향 / 상품 및 과수: 노지 황금향 ' + (/못난이/.test(t) ? '못난이' : '가정용') + ' - ' + wStr + '(혼합과)';
    } else if (/노지\s*감?귤/.test(t.replace(/유라\s*품종\s*노지\s*감귤/g, '')) && !/유라/.test(t.replace(/유라\s*품종\s*노지\s*감귤/g, '')) && !/한라봉|천혜향|레드향|세미놀|카라향|자몽|하귤|취나물/.test(t)) {
        const grade = /소과|2S\s*미만/.test(t) ? '소과 2S미만' : /중대과|L\s*이상/.test(t) ? '중대과 L이상' : /로얄과|2S\s*~\s*M/.test(t) ? '로얄과 2S~M' : null;
        if (grade && !/선물|타이벡|하우스|비가림/.test(t)) result = '새콤달콤 노지감귤 / 상품 및 과수: 가정용 - ' + wStr + '(' + grade + ')';
    } else if (/유라/.test(t)) {
        const grade = /소과|2S\s*미만/.test(t) ? '소과 2S미만' : /중대과|L\s*이상/.test(t) ? '중대과 L이상' : '로얄과 2S~M';
        result = '유라품종 노지감귤 / 상품 및 과수: 가정용 - ' + wStr + '(' + grade + ')';
    } else if (/레몬/.test(t)) {
        if (/못난이/.test(t)) result = '과수 및 크기: 제주 못난이 레몬' + wStr + '(랜덤과)';
        else result = '과수 및 크기: 제주 레몬' + wStr + '(혼합과)';
    } else if (/미니밤호박|밤호박|호박/.test(t)) {
        if (/꼬마|한입/.test(t)) {
            const detail = w === 3 ? '15과 전후' : w === 5 ? '25과 전후' : w === 10 ? '50과 전후' : '';
            result = '미니밤호박 꼬마 / 상품 및 과수: 한입밤호박 ' + wStr + '(' + detail + ')';
        } else if (/못난이/.test(t)) {
            result = '미니밤호박 중품못난이 / 상품 및 과수: 못난이 ' + wStr + '(랜덤과)';
        } else {
            const detail = w === 3 ? '6~12개' : w === 5 ? '10~20개' : w === 10 ? '20~40개' : '';
            result = '미니밤호박 특품최상급 / 상품 및 과수: 특품 ' + wStr + '(' + detail + ')';
        }
    /* #842(대표 10/25 타이벡 오픈): 쿠팡 주문은 상품명 「…고당도 하우스감귤」(상품명은 안 바꿈)이 옵션 글 앞에 붙어 와, 타이벡 옵션이 아래 하우스감귤 분기로
       떨어져 「타이벡 선물용 3kg → 하우스 선물용 3kg」으로 조용히 오매칭됐다(실코드로 확인). → 「타이벡」 글자가 있으면 하우스보다 먼저 타이벡 표준명(단가표 이름 꼴 = 유라와 같은
       「용도 - 중량(등급 크기)」)으로. 만감류 이름이 함께 있으면 양보(#350 과 같은 방어). 「타이벡」 글자가 없는 옵션은 종전과 완전히 같다(좁히는 규칙 · 오매칭>미매칭). */
    } else if (/타이벡/.test(t) && !/황금향|한라봉|천혜향|레드향|세미놀|카라향|자몽|하귤|취나물/.test(t)) {
        // 등급 글자가 없으면 짐작하지 않는다(로얄과로 채우지 않음 → result null → [미매칭] · 워커3 점검 · 오매칭>미매칭)
        const grade = /소과|2S\s*미만/.test(t) ? '소과 2S미만' : /중대과|L\s*이상/.test(t) ? '중대과 L이상' : /로얄과|2S\s*~\s*M/.test(t) ? '로얄과 2S~M' : null;
        if (grade) result = '고당도 타이벡감귤 / 상품 및 과수: ' + (/선물/.test(t) ? '선물용' : '가정용') + ' - ' + wStr + '(' + grade + ')';
    } else if (/하우스감귤/.test(t)) {
        if (/선물/.test(t)) {
            result = '고당도 하우스감귤 / 상품 및 과수: 하우스감귤 선물용 - ' + wStr + '(로얄과)';
        } else if (/중대과/.test(t)) {
            result = '고당도 하우스감귤 / 상품 및 과수: 하우스감귤 가정용 - ' + wStr + '(중대과)';
        } else if (/소과/.test(t)) {
            result = '고당도 하우스감귤 / 상품 및 과수: 하우스감귤 가정용 - ' + wStr + '(소과)';
        } else {
            result = '고당도 하우스감귤 / 상품 및 과수: 하우스감귤 가정용 - ' + wStr + '(로얄과)';
        }
    } else if (/청귤|풋귤/.test(t)) {
        result = '최상품 청귤(풋귤) ' + wStr;
    /* 🔴 #350(대표 실물 2026-08-10): 자사몰(카페24) 주문의 옵션 그룹명이 「제주 감귤 상품 선택=…」이라
       황금향·한라봉·자몽·하귤·카라향 등이 이 분기에 먼저 걸려 **비가림귤로 오분류 → [미매칭]** 됐다.
       실측: 카탈로그 60건 중 27건이 이 접두어 하나로 깨졌다. 네이버 옵션명엔 '감귤'이 없어 자사몰 건만 터진 것.
       → **아래에서 따로 처리하는 품목명이 함께 있으면 양보**한다(그 품목의 전용 분기가 정확히 처리한다).
         그 이름이 없으면 조건이 종전과 완전히 같아 비가림귤 매칭은 무변동(전수 대조로 증명). */
    } else if (/비가림|감귤/.test(t) && !/황금향|한라봉|천혜향|레드향|세미놀|카라향|자몽|하귤|취나물/.test(t)) {
        if (/소과|2S미만/.test(t)) result = '고당도 비가림귤 / 상품 및 과수: 소과 - ' + wStr + '(가정용 2S미만)';
        else if (/선물용|프리미엄\s*로얄/.test(t)) result = '고당도 비가림귤 / 상품 및 과수: 프리미엄 로얄과 - ' + wStr + '(선물용 2S~M)';
        else if (/중대과|[lL]이상|대과/.test(t)) result = '고당도 비가림귤 / 상품 및 과수: 중대과 - ' + wStr + '(가정용 L이상)';
        else result = '고당도 비가림귤 / 상품 및 과수: 로얄과 - ' + wStr + '(가정용 2S~M)';
    } else if (/자몽/.test(t)) {
        if (/못난이/.test(t)) {
            result = '제주자몽 / 상품 및 과수: 제주자몽 못난이 ' + wStr + '(랜덤과)';
        } else {
            const type = /선물/.test(t) ? '선물용' : '가정용';
            const detail = w === 3 ? '10과전후' : w === 5 ? '17과전후' : '';
            result = '제주자몽 / 상품 및 과수: 제주자몽 ' + type + ' ' + wStr + '(' + detail + ')';
        }
    } else if (/카라향/.test(t)) {
        if (/선물/.test(t)) {
            result = '새콤달콤 카라향 / 상품 및 과수: 카라향 선물용 - ' + wStr + '(10~17과)';
        } else {
            const detail = w === 3 ? '24과 전후' : w === 5 ? '40과 전후' : w === 9 ? '72과 전후' : '';
            result = '새콤달콤 카라향 / 상품 및 과수: 카라향 가정용 - ' + wStr + '(' + detail + ')';
        }
    } else if (/취나물/.test(t)) {
        result = '제주 취나물 / 상품 및 과수: 제주 취나물 - ' + wStr;
    } else if (/하귤/.test(t)) {
        result = '제주 하귤 / 상품 및 과수: 하귤 가정용 ' + wStr + '(랜덤과)';
    } else if (/세미놀/.test(t)) {
        if (/못난이/.test(t)) {
            result = '맛이진한 세미놀귤 / 세미놀귤 못난이 - ' + wStr + '(랜덤과)';
        } else {
            result = '맛이진한 세미놀귤 / 세미놀귤 가정용 - ' + wStr + '(랜덤과)';
        }
    } else if (/황금향/.test(t)) {
        if (/못난이/.test(t)) {   /* 지시 #406: 못난이 분기 부재로 아래 else(가정용)에 조용히 오매칭되던 실사고(8/24 대표 발견) */
            result = '과즙팡팡 황금향 / 상품 및 과수: 황금향 못난이 - ' + wStr + '(랜덤과)';
        } else if (/선물/.test(t)) {
            /* 지시 #428(9/7): 네이버 옵션명 「대과 7~15과 / 대과 13~23과」→「중대과 7~15과 / 중대과 13~25과」.
               옛 문구 주문(변경 전 결제분)도 이 규칙 경로로 같은 표준명에 수렴 → pricing 「중대과」 품목에 매칭(aoMatchToPricing grade=중대과 일치). */
            const detail = w === 3 ? '중대과 7~15과' : w === 5 ? '중대과 13~25과' : '';
            result = '과즙팡팡 황금향 / 상품 및 과수: 황금향 선물용 - ' + wStr + '(' + detail + ')';
        } else {
            const detail = w === 3 ? '중소과 17과 전후' : w === 5 ? '중소과 27과 전후' : '';
            result = '과즙팡팡 황금향 / 상품 및 과수: 황금향 가정용 - ' + wStr + '(' + detail + ')';
        }
    } else {
        let fruit;
        if (/레드향/.test(t)) fruit = '레드향';
        else if (/한라봉/.test(t)) fruit = '한라봉';
        else if (/천혜향/.test(t)) fruit = '천혜향';

        if (!fruit) return '[미매칭] ' + t.trim();

        if (/꼬마/.test(t) && fruit === '천혜향') {
            const detail = w === 5 ? '30과 전후' : w === 9 ? '55과 전후' : '';
            result = '과즙팡팡 천혜향 / 상품 및 과수: 꼬마 천혜향 가정용 - ' + wStr + '(' + detail + ')';
        } else if (/꼬마/.test(t) && fruit === '한라봉') {
            const detail = w === 5 ? '30과 전후' : w === 9 ? '54과 전후' : '';
            result = '하우스 한라봉 / 상품 및 과수: 꼬마 한라봉 - ' + wStr + '(' + detail + ')';
        } else if (w === 2 && /프리미엄/.test(t)) {
            result = '프리미엄 선물용 / 상품 및 과수: 프리미엄 선물용 ' + fruit + ' - 2kg';
        } else {
            let type;
            if (/못난이/.test(t)) type = '못난이';
            else if (/선물용/.test(t)) type = '선물용';
            else type = '가정용';

            let category;
            if (fruit === '레드향') category = '알알톡톡 레드향';
            else if (fruit === '천혜향') category = /프리미엄/.test(t) ? '프리미엄 천혜향' : '과즙팡팡 천혜향';
            else {
                const isNoji = /노지/.test(t) || (type === '가정용' && /랜덤/.test(t));
                category = isNoji ? '노지 한라봉' : '하우스 한라봉';
            }

            let detail;
            if (type === '못난이') detail = '랜덤과';
            else if (type === '선물용') detail = w === 3 ? '대과 7~13과' : w === 5 ? '대과 12~22과' : '';
            else {
                if (category === '노지 한라봉') detail = '랜덤과';
                else if (w === 9) detail = '중과 45과 전후';
                else if (fruit === '천혜향') detail = w === 3 ? '중소과 15과 전후' : w === 5 ? '중소과 25과 전후' : '';
                else detail = w === 3 ? '중소과 18과 전후' : w === 5 ? '중소과 28과 전후' : w === 10 ? '중소과 55과 전후' : '';
            }
            result = category + ' / 상품 및 과수: ' + fruit + ' ' + type + ' - ' + wStr + '(' + detail + ')';
        }
    }

    // 카탈로그 검증: 생성된 품목명이 카탈로그에 없으면 원본 그대로 + [미매칭]
    if (result && PRODUCT_CATALOG.has(result)) return result;
    return '[미매칭] ' + t.trim();
}

function addSizeSuffix(optionInfo, msg) {
    // #554(대표 확정 10/6): 사이즈(2S·S·M) 지정은 「귤 로얄과」만 — 선물용 제외 · 소과·중대과·황금향·레몬·키위는 손님 메모에 사이즈 말이 있어도 꼬리를 붙이지 않는다(그대로 나감)
    const sizeOk = /귤/.test(optionInfo) && /로얄과/.test(optionInfo) && !/선물용/.test(optionInfo);
    let detectedSize = sizeOk ? detectSize(msg) : null;
    // #623(대표 확정 10/10): 로얄과 주문의 「소과」「작은·작게·작다·작아」 = 2S(로얄과에서 가장 작은 사이즈 · 종전 S)
    if (sizeOk && !detectedSize && !sizeAmbig(msg) && /작은|작게|작다|작아|소과/.test(msg)) detectedSize = '2S';   // #1140: 애매한 메모는 2S 길도 안 탐
    if (detectedSize) optionInfo = optionInfo.trim() + ' ' + detectedSize + '사이즈로!';
    return optionInfo;
}

// 보내는사람연락처: 마스킹(*) 또는 더미번호(010-0000-0000) → 대표 번호로 대체
function senderTel(tel) {
    const t = (tel || '').trim();
    if (t.includes('*') || t.replace(/[^0-9]/g, '') === '01000000000') return '010-6687-4031';
    return t;
}

// 스마트스토어 변환
function convertDataSmart(data) {
    const addr = document.getElementById('invoice-sender-address').value.trim();
    return data.map(row => {
        const buyer = (row['구매자명'] || '').trim();
        let opt = matchProduct(row['옵션정보'] || '');
        opt = addSizeSuffix(opt, (row['배송메세지'] || '').trim());
        return {
            '보내는사람': buyer ? buyer + '(제주아꼼이네)' : '',
            '보내는사람연락처': senderTel(row['구매자연락처']),
            '출고지': addr,
            '수취인명': ((row['수취인명'] || '').trim().length === 1) ? row['수취인명'].trim() + '*' : (row['수취인명'] || ''),
            '옵션정보': opt, '수량': parseInt(row['수량']) || 1,
            '수취인연락처1': row['수취인연락처1'] || '', '수취인연락처2': row['수취인연락처2'] || '',
            '배송지': row['통합배송지'] || '', '배송메세지': row['배송메세지'] || '', '구매자연락처': row['구매자연락처'] || ''
        };
    });
}

// 자사몰 변환
function convertDataJasamol(data) {
    const addr = document.getElementById('invoice-sender-address').value.trim();
    return data.map(row => {
        const buyer = (row['주문자명'] || '').trim();
        let opt = matchProduct(row['주문상품명(세트상품 포함)'] || '');
        opt = addSizeSuffix(opt, (row['배송메시지'] || '').trim());
        const recip = (row['수령인'] || '').trim();
        return {
            '보내는사람': buyer ? buyer + '(제주아꼼이네 자사몰)' : '',
            '보내는사람연락처': senderTel(row['주문자 휴대전화']),
            '출고지': addr,
            '수취인명': (recip.length === 1) ? recip + '*' : recip,
            '옵션정보': opt, '수량': parseInt(row['수량']) || 1,
            '수취인연락처1': row['수령인 휴대전화'] || '', '수취인연락처2': '',
            '배송지': row['수령인 주소(전체)'] || '', '배송메세지': row['배송메시지'] || '', '구매자연락처': row['주문자 휴대전화'] || ''
        };
    });
}

// 쿠팡 변환
function convertDataCoupang(data) {
    const addr = document.getElementById('invoice-sender-address').value.trim();
    return data.map(row => {
        const buyer = (row['구매자'] || '').trim();
        const raw = (row['등록상품명'] || '') + ' ' + (row['노출상품명(옵션명)'] || '');
        let opt = matchProduct(raw);
        opt = addSizeSuffix(opt, (row['배송메세지'] || '').trim());
        const recip = (row['수취인이름'] || '').trim();
        return {
            '보내는사람': buyer ? buyer + '(제주아꼼이네 쿠팡)' : '',
            '보내는사람연락처': senderTel(row['구매자전화번호']),
            '출고지': addr,
            '수취인명': (recip.length === 1) ? recip + '*' : recip,
            '옵션정보': opt, '수량': parseInt(row['구매수(수량)']) || 1,
            '수취인연락처1': row['수취인전화번호'] || '', '수취인연락처2': '',
            '배송지': row['수취인 주소'] || '', '배송메세지': row['배송메세지'] || '', '구매자연락처': row['구매자전화번호'] || ''
        };
    });
}

// 엑셀 내보내기 (스타일 포함)
function exportInvoiceExcel(converted) {
    const wb = XLSX.utils.book_new();
    const headers = ['보내는사람', '보내는사람연락처', '출고지', '수취인명', '옵션정보', '수량', '수취인연락처1', '수취인연락처2', '배송지', '배송메세지', '구매자연락처'];
    const ws = XLSX.utils.json_to_sheet(converted, { header: headers });
    ws['!cols'] = [
        { wch: 18.5 }, { wch: 14.25 }, { wch: 50.75 }, { wch: 13.75 },
        { wch: 60.25 }, { wch: 5.5 }, { wch: 14.75 }, { wch: 14.75 },
        { wch: 73.25 }, { wch: 51 }, { wch: 13 },
    ];

    const thinBorder = { top: { style: 'thin' }, bottom: { style: 'thin' }, left: { style: 'thin' }, right: { style: 'thin' } };
    const hGreen = { fill: { fgColor: { rgb: '92D050' } }, font: { bold: true, name: '맑은 고딕', sz: 11 }, border: thinBorder, alignment: { horizontal: 'center', vertical: 'center' } };
    const hYellow = { fill: { fgColor: { rgb: 'FFFF00' } }, font: { bold: true, name: '맑은 고딕', sz: 11 }, border: thinBorder, alignment: { horizontal: 'center', vertical: 'center' } };
    const dStyle = { border: thinBorder, font: { name: '맑은 고딕', sz: 11 }, alignment: { vertical: 'center' } };
    const dRed = { border: thinBorder, font: { name: '맑은 고딕', sz: 11, color: { rgb: 'FF0000' }, bold: true }, fill: { fgColor: { rgb: 'FFC7CE' } }, alignment: { vertical: 'center' } };
    const dYellow = { border: thinBorder, font: { name: '맑은 고딕', sz: 11 }, fill: { fgColor: { rgb: 'FFFF00' } }, alignment: { vertical: 'center' } };
    // 거래처별 색상 (대표 7/21 — 품목명 셀 E열): 효돈=아주 연한 파랑, 시온=아주 연한 보라, 기타=아주 연한 갈색
    const mkPartnerStyle = rgb => ({ border: thinBorder, font: { name: '맑은 고딕', sz: 11 }, fill: { fgColor: { rgb } }, alignment: { vertical: 'center' } });
    const AO_PARTNER_XLS = { '효돈농협': mkPartnerStyle('E8F1FB'), '대성(시온)': mkPartnerStyle('F0EAF8'), '기타거래처': mkPartnerStyle('F2EBE3') };

    function hasDateRequest(msg) {
        if (!msg) return false;
        return /다음\s*주|다음\s*날|내일|모레|글피|\d+일|\d+월|\d+\/\d+|월요|화요|수요|목요|금요|토요|일요|주말|평일|다다음|이번\s*주|일주일|[이삼사오육칠팔]\s*일\s*뒤|[이삼사오육칠팔]\s*일\s*후|\d+\s*일\s*뒤|\d+\s*일\s*후|며칠|몇\s*일/.test(msg);
    }

    const cols = ['A','B','C','D','E','F','G','H','I','J','K'];
    cols.forEach((col, i) => { const ref = col + '1'; if (ws[ref]) ws[ref].s = i < 3 ? hGreen : hYellow; });

    for (let r = 2; r <= converted.length + 1; r++) {
        const msgVal = ws['J' + r] ? String(ws['J' + r].v || '') : '';
        const isDateReq = hasDateRequest(msgVal);
        const addrVal = ws['I' + r] ? String(ws['I' + r].v || '') : '';
        const isJeju = /제주/.test(addrVal);
        const optVal = ws['E' + r] ? String(ws['E' + r].v || '') : '';
        const isUnmatched = optVal.startsWith('[미매칭]');
        const partnerStyle = isUnmatched ? null : AO_PARTNER_XLS[aoItemPartner(optVal)]; // 거래처별 품목 셀 색상 (대표 7/21)
        cols.forEach(col => {
            const ref = col + r;
            let style = dStyle;
            if (isUnmatched && col === 'E') style = dRed;
            else if (col === 'E' && partnerStyle) style = partnerStyle; // 매칭 품목 = 거래처 색
            else if (isDateReq && col === 'J') style = dRed;
            else if (isJeju && col === 'I') style = dYellow;
            if (ws[ref]) ws[ref].s = style;
            else ws[ref] = { v: '', t: 's', s: style };
        });
    }

    XLSX.utils.book_append_sheet(wb, ws, 'Sheet1');
    const today = new Date();
    const dateStr = today.getFullYear() + String(today.getMonth() + 1).padStart(2, '0') + String(today.getDate()).padStart(2, '0');
    XLSX.writeFile(wb, `송장_${dateStr}.xlsx`);
    document.getElementById('invoice-success-msg').style.display = '';
}

// 채널 초기화 — ⚠️ 지우지 말 것: v2가 app.js를 잘라 쓰는 첫 구간의 끝 표식(#463에서 구버전 초기화 코드는 제거)

// 진행바 헬퍼 (대표 7/26): 미소 이미지 생성 진행바와 같은 스타일 — 예상 소요시간 기반 %.
//   서버가 페이지 순회를 한 요청으로 처리해 실제 진행률은 알 수 없음 → 추정치로 95%까지 차오르고, 완료되면 결과 문구로 교체.
//   extraFn(s)이 있으면 게이지 아래 한 줄 추가(중간발주 채널별 상태용). 표시만 — 처리 로직 무수정.
function aoProgressBarTicker(el, estSec, label, extraFn) {
    if (!el) return () => {};
    const t0 = Date.now();
    const render = () => {
        const s = Math.round((Date.now() - t0) / 1000);
        const pct = Math.min(95, Math.round((s / Math.max(estSec, 3)) * 100));
        el.innerHTML = `<div style="font-size:13px;color:#e67700;font-weight:600;">⏳ ${label} <strong>${pct}%</strong> <span style="color:var(--text-mid);font-weight:400;">(${s}초 경과)</span></div>
            <div style="height:10px;background:#eee;border-radius:6px;overflow:hidden;margin-top:4px;">
              <div style="height:100%;width:${pct}%;background:linear-gradient(90deg,#F5C800,#e67700);transition:width .5s ease;"></div>
            </div>`
            + (extraFn ? `<div style="font-size:12px;color:var(--text-mid,#667085);margin-top:4px;">${extraFn(s)}</div>` : '')
            + `<div style="font-size:11px;color:var(--text-mid);margin-top:2px;">잠시만요 — 완료되면 여기 바로 표시됩니다 (나가지 않으셔도 돼요)</div>`;
    };
    render();
    const iv = setInterval(render, 1000);
    return () => clearInterval(iv);
}

// =============================================
// 송장변환 - 현재까지 수량 (모바일 중간발주표)
// =============================================
let qtyAggregated = [];   // [{ name, qty, cat, checked }]
let qtyRowsMain = [];     // 발주(스마트스토어) 파일 행
let qtyManual = [];       // 수기로 직접 추가한 품목 [{ name, qty }]
let qtyImageCounter = 1;

// 과일별 색상 분류 (사진 기준)
function qtyCategory(name) {
    /* #502(대표 확정 10/3 — 거래처에 보내던 색 그대로 · 색만 바뀌고 수량·매칭은 무접촉):
       주황 = 사이즈 지정 요청 행(S·M·2S사이즈로!) · 분홍 = 황금향 선물용 · 파랑 = 중대과·못난이 10kg · 초록 = 소과·못난이 5kg · 노랑 = 로얄과·가정용(중소과) 등 나머지.
       종전 품목(밤호박 주황·블러드오렌지 파랑·자몽 초록)은 그대로 둔다. */
    if (name.startsWith('[미매칭]')) return 'none';
    if (/사이즈로!/.test(name)) return 'orange';
    if (/미니밤호박|밤호박|호박/.test(name)) return 'orange';
    if (/블러드오렌지/.test(name)) return 'blue';
    if (/자몽/.test(name)) return 'green';
    if (/황금향/.test(name) && /선물용/.test(name)) return 'pink';
    if (/중대과/.test(name) || (/못난이/.test(name) && /10\s*kg/i.test(name))) return 'blue';
    if (/소과/.test(name) && !/중소과/.test(name)) return 'green';
    if (/못난이/.test(name)) return 'green';
    return 'yellow';
}

function arrayBufferToBase64(buf) {
    let binary = '';
    const bytes = new Uint8Array(buf);
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
        binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(binary);
}
function base64ToArrayBuffer(b64) {
    const binary = atob(b64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes.buffer;
}

// 엑셀 버퍼 → 행 배열 (헤더행 자동 감지: '옵션정보' 포함 행). 암호화 등 실패 시 null
function parseInvoiceRows(data) {
    let wb;
    try { wb = XLSX.read(data, { type: 'array' }); } catch (e) { return null; }
    const ws = wb.Sheets[wb.SheetNames[0]];
    if (!ws) return [];
    const aoa = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });
    let hdrIdx = -1;
    for (let i = 0; i < Math.min(aoa.length, 10); i++) {
        if ((aoa[i] || []).some(c => String(c).trim() === '옵션정보')) { hdrIdx = i; break; }
    }
    if (hdrIdx < 0) return [];
    return XLSX.utils.sheet_to_json(ws, { range: hdrIdx, defval: '' });
}

// 대표 7/25: 중간발주 — 파일 업로드(비번 4031) 대신 네이버 배송준비 전체를 API로 바로 불러옴.
//   API rows가 이미 옵션정보·수량 키라 기존 합산(recomputeQtyAggregate)·거래처필터·이미지저장 그대로 동작.
// 대표 7/26: 3채널 확장 — 쿠팡·자사몰 배송준비도 같은 API(자동 불러오기와 동일·실행 시점 조회·읽기 전용)로
//   불러와 옵션정보·수량 키로 변환해 합산에 합침. 네이버 호출·합산·매칭 로직은 무수정.
//   한 채널이 실패해도 나머지로 진행(실패 채널은 ⚠️ 표시) — 전 채널 실패 시에만 중단.
(function setupQtyStart() {
    const btn = document.getElementById('invoice-qty-start');
    if (!btn) return;
    btn.addEventListener('click', async () => {
        const msg = document.getElementById('invoice-qty-msg');
        const daysEl = document.getElementById('invoice-qty-days');
        const days = Math.min(Math.max(parseInt(daysEl && daysEl.value) || 50, 1), 180);
        const daysCp = Math.min(days, 31);  // 쿠팡 API 상한(31일) — 임의 초과 호출 금지
        const daysCf = Math.min(days, 90);  // 카페24 상한(3개월)
        btn.disabled = true;
        // 채널별 진행 표시 (대표 7/26): 세 채널 동시 조회 — 각 채널이 끝나는 즉시 ✅/⚠️로 갱신 (표시만, 조회 로직 무수정)
        const chState = { nv: '⏳ 조회 중', cp: '⏳ 조회 중', cf: '⏳ 조회 중' };
        const stopTick = aoProgressBarTicker(msg, days * 1.3 + 10, `3채널 배송준비 조회 중... (최근 ${days}일)`,
            () => `🛰️ 네이버: ${chState.nv} · 🛒 쿠팡: ${chState.cp} · 🏠 자사몰: ${chState.cf}`);
        const track = (p, key) => p.then(
            v => { chState[key] = (v && v.ok) ? `✅ ${v.count || 0}건` : '⚠️ 실패'; return v; },
            e => { chState[key] = '⚠️ 실패'; throw e; });
        try {
            await aoLoadInvoicePricing();   // #440: 중간발주도 매 클릭 단가표 품목명 새로 읽기(주중 이름 변경·주 바뀜·재로그인 뒤 낡은 캐시로 매칭되던 것)
            const [rvNaver, rvCp, rvCf] = await Promise.allSettled([
                track(api('/api/agent-office/naver/invoice-orders?days=' + days), 'nv'),
                track(api('/api/agent-office/coupang/invoice-orders?days=' + daysCp), 'cp'),
                track(api('/api/agent-office/cafe24/invoice-orders?days=' + daysCf), 'cf'),
            ]);
            stopTick();
            if (msg) msg.innerHTML = '🔄 <b>2/2 변환·합산 중...</b>';
            const chan = (rv) => rv.status === 'fulfilled' && rv.value && rv.value.ok ? rv.value
                : { ok: false, message: rv.status === 'fulfilled' ? (rv.value && rv.value.message) || '불러오기 실패' : (rv.reason && rv.reason.message) || String(rv.reason) };
            const nv = chan(rvNaver), cp = chan(rvCp), cf = chan(rvCf);
            if (!nv.ok && !cp.ok && !cf.ok) {
                if (msg) msg.textContent = '⚠️ 3채널 모두 불러오기 실패 — 네이버: ' + nv.message + ' / 쿠팡: ' + cp.message + ' / 자사몰: ' + cf.message;
                return;
            }
            // 채널별 rows → 합산이 읽는 공통 키(옵션정보·수량)로 변환. 네이버는 원래 그 키라 그대로.
            const rows = [];
            if (nv.ok) rows.push(...(nv.rows || []));
            if (cp.ok) (cp.rows || []).forEach(r => rows.push({
                '옵션정보': r['노출상품명(옵션명)'] || r['등록상품명'] || '',
                '수량': r['구매수(수량)'],
            }));
            if (cf.ok) (cf.rows || []).forEach(r => rows.push({
                '옵션정보': r['주문상품명(세트상품 포함)'] || '',
                '수량': r['수량'],
            }));
            if (!rows.length) { if (msg) msg.textContent = `📭 3채널 모두 배송준비 주문이 없습니다. 조회 기간을 늘려보세요.`; return; }
            qtyRowsMain = rows;                 // 기존 합산 로직이 그대로 처리(matchProduct가 옵션정보 파싱)
            recomputeQtyAggregate();
            document.getElementById('invoice-qty-result').style.display = '';
            const cnt = (r) => r.ok ? `<strong>${r.count || 0}건</strong>` : '<span style="color:var(--danger,#F04438);">⚠️ 실패</span>';
            const partialSum = (nv.ok ? nv.partial_adjusted || 0 : 0) + (cp.ok ? cp.partial_adjusted || 0 : 0) + (cf.ok ? cf.partial_adjusted || 0 : 0);
            const partial = partialSum ? ` · 부분취소 수량 반영 <strong>${partialSum}건</strong>` : '';
            const failNote = [!nv.ok && `네이버: ${aoEsc(nv.message)}`, !cp.ok && `쿠팡: ${aoEsc(cp.message)}`, !cf.ok && `자사몰: ${aoEsc(cf.message)}`].filter(Boolean).join(' / ');
            if (msg) msg.innerHTML = `✅ <strong style="font-size:15px;">준비 완료되었습니다!</strong> 배송준비 <strong>${rows.length}건</strong> 집계 — 네이버 ${cnt(nv)} · 쿠팡 ${cnt(cp)} · 자사몰 ${cnt(cf)} (최근 ${days}일${partial})`
                + (failNote ? `<br><span style="color:var(--danger,#F04438);">⚠️ 실패 채널 제외하고 집계됨 — ${failNote}</span>` : '');
        } catch (e) {
            if (msg) msg.textContent = '❌ 실패: ' + (e.message || String(e));
        } finally { stopTick(); btn.disabled = false; }
    });
})();

// 발주 파일 + 수기 추가 품목을 합쳐 품목별 합산 (수기 수정은 재합산 시 초기화됨)
function recomputeQtyAggregate() {
    const map = new Map();
    qtyRowsMain.forEach(row => {
        const name = matchProduct(row['옵션정보'] || '');
        const q = parseInt(row['수량']) || 1;
        map.set(name, (map.get(name) || 0) + q);
    });
    qtyManual.forEach(it => {
        map.set(it.name, (map.get(it.name) || 0) + it.qty);
    });
    qtyAggregated = Array.from(map.entries())
        .map(([name, qty]) => ({ name, qty, cat: qtyCategory(name), checked: true }))
        .sort((a, b) => a.name.localeCompare(b.name, 'ko'));
    renderQtyList();
}

// 품목추가 폼 토글
function toggleAddItemForm() {
    const form = document.getElementById('invoice-qty-addform');
    const show = form.style.display === 'none';
    form.style.display = show ? 'flex' : 'none';
    if (show) { document.getElementById('qty-add-name').value = ''; document.getElementById('qty-add-qty').value = ''; document.getElementById('qty-add-name').focus(); }
}
window.toggleAddItemForm = toggleAddItemForm;

// 수기 품목 추가 → 합산 목록에 반영
function confirmAddItem() {
    const name = document.getElementById('qty-add-name').value.trim();
    const qty = parseInt(document.getElementById('qty-add-qty').value);
    if (!name) { akmAlert('품목명을 입력해주세요.'); return; }
    if (isNaN(qty) || qty <= 0) { akmAlert('수량을 1 이상 입력해주세요.'); return; }
    qtyManual.push({ name, qty });
    recomputeQtyAggregate();
    document.getElementById('invoice-qty-result').style.display = '';
    toggleAddItemForm();
}
window.confirmAddItem = confirmAddItem;

// 중간발주 거래처 필터 (대표 7/21): 품목추가 옆 — 전체보기/효돈농협/대성(시온)/기타거래처
let aoQtyPartnerFilter = '전체';
const AO_QTY_PARTNERS = ['전체', '효돈농협', '대성(시온)', '기타거래처'];
function aoRenderQtyPartnerFilter() {
    const box = document.getElementById('qty-partner-filter');
    if (!box) return;
    box.innerHTML = AO_QTY_PARTNERS.map(p =>
        `<button class="btn-sm ${p === aoQtyPartnerFilter ? 'btn-primary' : 'btn-outline'}" style="margin-right:4px;" onclick="aoSetQtyPartnerFilter('${p === '전체' ? '전체' : p.replace(/'/g,"\\'")}')">${p === '전체' ? '전체보기' : p}</button>`
    ).join('');
}
window.aoSetQtyPartnerFilter = function(p) { aoQtyPartnerFilter = p; renderQtyList(); };
function renderQtyList() {
    aoRenderQtyPartnerFilter();
    const list = document.getElementById('invoice-qty-list');
    list.innerHTML = qtyAggregated.map((it, i) => {
        // 거래처 필터 (전체보기면 전부, 아니면 해당 거래처 품목만)
        if (aoQtyPartnerFilter !== '전체' && aoItemPartner(it.name) !== aoQtyPartnerFilter) return '';
        return `
        <div class="qty-row qty-cat-${it.cat} ${it.checked ? '' : 'unchecked'} ${it.cat === 'none' ? 'unmatched' : ''}" onclick="toggleQtyRow(${i})">
            <input type="checkbox" ${it.checked ? 'checked' : ''} onclick="event.stopPropagation(); toggleQtyRow(${i})">
            <span class="qty-name">${it.name}</span>
            <input type="number" class="qty-num-input" value="${it.qty}" min="0" onclick="event.stopPropagation()" onchange="editQtyNum(${i}, this.value)">
        </div>`;
    }).join('');
    updateQtySummary();
}

// 수량 수기 수정 (다운로드 이미지에 그대로 반영)
function editQtyNum(i, val) {
    const n = parseInt(val);
    qtyAggregated[i].qty = isNaN(n) || n < 0 ? 0 : n;
    updateQtySummary();
}
window.editQtyNum = editQtyNum;

function toggleQtyRow(i) {
    qtyAggregated[i].checked = !qtyAggregated[i].checked;
    renderQtyList();
}
window.toggleQtyRow = toggleQtyRow;

function qtySelectAll(val) {
    qtyAggregated.forEach(it => it.checked = val);
    renderQtyList();
}
window.qtySelectAll = qtySelectAll;

function updateQtySummary() {
    const sel = qtyAggregated.filter(it => it.checked);
    document.getElementById('invoice-qty-sel-count').textContent = sel.length;
    document.getElementById('invoice-qty-sel-total').textContent = sel.reduce((s, it) => s + it.qty, 0);
}

// 선택된 품목으로 중간발주표 이미지 생성 → 자동 다운로드
async function saveQtyImage() {
    // 거래처 필터 적용 (대표 7/21): 화면에 보이는 것만 저장 — 거래처 선택 시 미매칭·타 거래처 제외
    const sel = qtyAggregated.filter(it => it.checked && (aoQtyPartnerFilter === '전체' || aoItemPartner(it.name) === aoQtyPartnerFilter));
    if (sel.length === 0) { akmAlert('선택된 품목이 없습니다.'); return; }
    const total = sel.reduce((s, it) => s + it.qty, 0);

    const cap = document.createElement('div');
    cap.id = 'invoice-qty-capture';
    let html = '<table><tbody>';
    sel.forEach(it => {
        html += `<tr><td class="cap-name qty-cat-${it.cat}">${it.name}</td><td class="cap-num">${it.qty}</td></tr>`;
    });
    html += `<tr class="cap-total"><td class="cap-name qty-cat-yellow"></td><td class="cap-num qty-cat-yellow">${total}</td></tr>`;
    html += '</tbody></table>';
    cap.innerHTML = html;
    document.body.appendChild(cap);

    try {
        const canvas = await html2canvas(cap, { scale: 2, backgroundColor: '#ffffff' });
        const fileName = `중간발주${qtyImageCounter}.png`;
        await new Promise(resolve => {
            canvas.toBlob(blob => {
                const a = document.createElement('a');
                a.href = URL.createObjectURL(blob);
                a.download = fileName;
                a.click();
                setTimeout(() => URL.revokeObjectURL(a.href), 1000);
                resolve();
            }, 'image/png');
        });
        qtyImageCounter++;
    } catch (err) {
        akmAlert('이미지 생성 오류: ' + err.message);
    } finally {
        document.body.removeChild(cap);
    }
}
window.saveQtyImage = saveQtyImage;

// 초기화 (목록/결과/수기품목 비우기)
function resetInvoiceQty() {
    qtyAggregated = []; qtyRowsMain = []; qtyManual = [];
    const msg = document.getElementById('invoice-qty-msg'); if (msg) msg.textContent = '';
    document.getElementById('invoice-qty-result').style.display = 'none';
    document.getElementById('invoice-qty-list').innerHTML = '';
    const addform = document.getElementById('invoice-qty-addform');
    if (addform) addform.style.display = 'none';
}
window.resetInvoiceQty = resetInvoiceQty;

// =============================================
// Utility
// =============================================
// #578 화면에 보이는 날짜 표기 한 가지 — 날짜 = 2026-10-08 · 날짜+시각 = 2026-10-08 14:05 (내려받는 파일·PDF 는 종전 표기 그대로)
function akmDate(v) {
    const d = v instanceof Date ? v : new Date(v);
    if (!v || isNaN(d)) return '-';
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function akmDateTime(v) {
    const d = v instanceof Date ? v : new Date(v);
    if (!v || isNaN(d)) return '-';
    return akmDate(d) + ' ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
}
function formatDate(date) {
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

// =============================================
// Init
// =============================================
async function init() {
    try {
        // 세무사: 일정 페이지 대신 지출결의서로 자동 이동
        if (currentUser?.role === 'accountant') {
            switchPage('expense');
            return;
        }
        await renderScheduleCalendar();
        if (currentUser?.role === 'admin') {   // #673: 관리자만 — 직원은 /api/settlements 가 403 이라 매번 「초기화 오류」가 찍혔다(종전에도 직원에게는 아래 줄들이 돌지 않았다)
            await renderSettlementList();
            await renderPricingList();
            await renderUserList();
        }
    } catch (err) {
        console.error('초기화 오류:', err);
    }
}

if (akmIsSmsApp()) smsAppBoot();   // #1062-e 문자 앱만 = 미리 받기·기기 캐시(로그인 확인보다 먼저)
checkAuth();

// =============================================
// 선결제 관리
// =============================================

async function renderPrepaymentCard() {
    const card = document.getElementById('prepayment-card');
    if (!card) return;
    card.style.display = currentUser?.role === 'admin' ? '' : 'none';
    if (currentUser?.role === 'admin') {
        await renderPrepaymentList();
    }
}

async function renderPrepaymentList() {
    try {
        const data = await api('/api/prepayments');
        const tbody = document.getElementById('prepayment-list');
        if (data.length === 0) {
            tbody.innerHTML = '<tr class="empty-row"><td colspan="5">지급결제 내역이 없습니다.</td></tr>';
        } else {
            tbody.innerHTML = data.map(item => `<tr>
                <td>${item.date}</td>
                <td>${item.partner}</td>
                <td>${item.amount.toLocaleString()} 원</td>
                <td>${item.note || '-'}</td>
                <td><button class="btn-danger" onclick="deletePrepayment(${item.id})">삭제</button></td>
            </tr>`).join('');
        }
    } catch (err) {
        console.error('선결제 목록 오류:', err);
    }
}

// #1257 CJ택배를 고르면 두 번 빠짐 안내 한 줄(막지는 않음)
{ const pp = document.getElementById('prepay-partner'); if (pp) pp.addEventListener('change', e => { const h = document.getElementById('prepay-cj-hint'); if (h) h.hidden = e.target.value !== 'CJ택배'; }); }
// 지급결제 금액 입력 시 천 단위 콤마 자동 표시 (마이너스 지원)
document.getElementById('prepay-amount').addEventListener('input', function(e) {
    const raw = e.target.value;
    const isNegative = raw.startsWith('-');
    const digits = raw.replace(/[^0-9]/g, '');
    if (digits) {
        e.target.value = (isNegative ? '-' : '') + Number(digits).toLocaleString();
    } else {
        e.target.value = isNegative ? '-' : '';
    }
});

document.getElementById('prepay-save').addEventListener('click', async () => {
    const partner = document.getElementById('prepay-partner').value;
    const amount = Number(document.getElementById('prepay-amount').value.replace(/,/g, ''));
    const date = document.getElementById('prepay-date').value;
    const note = document.getElementById('prepay-note').value.trim();

    if (!partner) return akmAlert('거래처를 선택해주세요.');
    if (!amount) return akmAlert('금액을 입력해주세요.');
    if (!date) return akmAlert('날짜를 선택해주세요.');

    try {
        await api('/api/prepayments', 'POST', { partner, amount, date, note });
        document.getElementById('prepay-partner').value = '';
        { const h = document.getElementById('prepay-cj-hint'); if (h) h.hidden = true; }
        document.getElementById('prepay-amount').value = '';
        document.getElementById('prepay-date').value = '';
        document.getElementById('prepay-note').value = '';
        await renderPrepaymentList();
        await renderSettlementCalendar();
        akmAlert('지급결제가 추가되었습니다.');
    } catch (err) {
        akmAlert('추가 실패: ' + err.message);
    }
});

window.deletePrepayment = async function(id) {
    if (!confirm('이 지급결제 내역을 삭제하시겠습니까?')) return;
    try {
        await api(`/api/prepayments/${id}`, 'DELETE');
        await renderPrepaymentList();
        await renderSettlementCalendar();
    } catch (err) {
        akmAlert('삭제 실패: ' + err.message);
    }
};

// =============================================
// 주간 정산 현황
// =============================================

// -- CJ 이월금액 모달 --
window.openCjCarryoverModal = async function() {
    const monthStr = `${settlementCalYear}-${String(settlementCalMonth + 1).padStart(2, '0')}`;
    document.getElementById('cj-carryover-month').value = monthStr;
    try {
        const data = await api(`/api/cj-carryover?month=${monthStr}`);
        document.getElementById('cj-carryover-start').value = data.start_date || '';
        document.getElementById('cj-carryover-end').value = data.end_date || '';
        document.getElementById('cj-carryover-amount').value = data.amount || '';
        document.getElementById('cj-carryover-note').value = data.note || '';
    } catch (e) {
        document.getElementById('cj-carryover-start').value = '';
        document.getElementById('cj-carryover-end').value = '';
        document.getElementById('cj-carryover-amount').value = '';
        document.getElementById('cj-carryover-note').value = '';
    }
    document.getElementById('cj-carryover-modal').style.display = '';
};

// 종료일 변경 시 month 자동 설정
window.updateCjCarryoverMonth = function() {
    const endDate = document.getElementById('cj-carryover-end').value;
    if (endDate) {
        document.getElementById('cj-carryover-month').value = endDate.substring(0, 7);
    }
};

window.saveCjCarryover = async function() {
    const startDate = document.getElementById('cj-carryover-start').value;
    const endDate = document.getElementById('cj-carryover-end').value;
    if (!startDate || !endDate) { akmAlert('시작일과 종료일을 입력해주세요.'); return; }
    const month = endDate.substring(0, 7);
    const amount = Number(document.getElementById('cj-carryover-amount').value) || 0;
    const note = document.getElementById('cj-carryover-note').value.trim();
    try {
        await api('/api/cj-carryover', 'POST', { month, amount, note, startDate, endDate });
        document.getElementById('cj-carryover-modal').style.display = 'none';
        await renderSettlementCalendar();
    } catch (err) { akmAlert('저장 실패: ' + err.message); }
};

async function renderWeeklySettlement() {
    const tbody = document.getElementById('weekly-settlement-list');
    if (!tbody) return;

    const monthStr = `${settlementCalYear}-${String(settlementCalMonth + 1).padStart(2, '0')}`;

    try {
        // 주차가 이전/다음 달에 걸칠 수 있으므로 전후 월 데이터도 가져옴
        const prevMonth = settlementCalMonth === 0 ? 12 : settlementCalMonth;
        const prevYear = settlementCalMonth === 0 ? settlementCalYear - 1 : settlementCalYear;
        const nextMonth = settlementCalMonth === 11 ? 1 : settlementCalMonth + 2;
        const nextYear = settlementCalMonth === 11 ? settlementCalYear + 1 : settlementCalYear;
        const prevMonthStr = `${prevYear}-${String(prevMonth).padStart(2, '0')}`;
        const nextMonthStr = `${nextYear}-${String(nextMonth).padStart(2, '0')}`;

        const [settCurr, settPrev, settNext, prepayments, cjDailyAll] = await Promise.all([
            api(`/api/settlements?month=${monthStr}`),
            api(`/api/settlements?month=${prevMonthStr}`),
            api(`/api/settlements?month=${nextMonthStr}`),
            api('/api/prepayments'),
            Promise.all([
                api(`/api/cj-daily-payments?month=${monthStr}`).catch(() => []),
                api(`/api/cj-daily-payments?month=${prevMonthStr}`).catch(() => []),
                api(`/api/cj-daily-payments?month=${nextMonthStr}`).catch(() => [])
            ]).then(arr => [...arr[0], ...arr[1], ...arr[2]])
        ]);
        const settlements = [...settPrev, ...settCurr, ...settNext];
        const weeklyCjPaidMap = {};
        cjDailyAll.forEach(c => { weeklyCjPaidMap[c.date] = c.isPaid || false; });

        const weeks = getWeeksInMonth(settlementCalYear, settlementCalMonth);

        if (weeks.length === 0) {
            tbody.innerHTML = '<tr class="empty-row"><td colspan="6">데이터가 없습니다.</td></tr>';
            return;
        }

        let html = '';
        weeks.forEach((week, idx) => {
            let daesungTotal = 0, hyodonTotal = 0, aewolTotal = 0, cjTotal = 0;

            // CJ 일별 금액을 날짜별로 모아서 결제완료 여부 확인
            const cjByDate = {};

            settlements.forEach(s => {
                if (s.date >= week.start && s.date <= week.end) {
                    if (s.partner === '대성(시온)') {
                        daesungTotal += (s.amount || 0);
                        const items = s.items || [];
                        const cjCost = cjBoxQty(items) * 3100;
                        if (!cjByDate[s.date]) cjByDate[s.date] = 0;
                        cjByDate[s.date] += cjCost;
                    }
                    if (s.partner === '효돈농협') {
                        hyodonTotal += (s.amount || 0);
                        const items = s.items || [];
                        const cjCost = cjBoxQty(items) * 3100;
                        if (!cjByDate[s.date]) cjByDate[s.date] = 0;
                        cjByDate[s.date] += cjCost;
                    }
                    if (s.partner === '기타거래처') {
                        aewolTotal += (s.amount || 0);
                        const items = s.items || [];
                        const cjCost = cjBoxQty(items) * 3100;
                        if (!cjByDate[s.date]) cjByDate[s.date] = 0;
                        cjByDate[s.date] += cjCost;
                    }
                }
            });

            // CJ: 모든 날짜 금액 합산 (달력과 동일하게)
            Object.keys(cjByDate).forEach(date => {
                cjTotal += cjByDate[date];
            });

            // 해당 주차 선결제 합계
            let weekPrepay = 0;
            prepayments.forEach(p => {
                if (p.date >= week.start && p.date <= week.end) {
                    weekPrepay += (p.amount || 0);
                }
            });

            const weekTotal = daesungTotal + hyodonTotal + aewolTotal + cjTotal - weekPrepay;

            // 날짜 라벨: M/D 형태
            const sDate = new Date(week.start + 'T00:00:00');
            const eDate = new Date(week.end + 'T00:00:00');
            const startLabel = `${sDate.getMonth() + 1}/${sDate.getDate()}`;
            const endLabel = `${eDate.getMonth() + 1}/${eDate.getDate()}`;
            const weekLabel = `${idx + 1}주차<br><span style="font-size:11px; color:#6b7280;">${startLabel} ~ ${endLabel}</span>`;

            // 클릭 가능한 거래처 금액 셀 (해당 주차 결제금액 엑셀 다운로드)
            const partnerLink = (partner, total) => total > 0
                ? `<a href="#" onclick="downloadPartnerWeeklySettlement('${partner}','${week.start}','${week.end}');return false;" title="해당 주차 결제금액 엑셀 다운로드" style="color:#0066CC;text-decoration:underline;cursor:pointer;font-weight:600;">${total.toLocaleString()} 원 📥</a>`
                : '-';

            html += `<tr>
                <td>${weekLabel}</td>
                <td>${partnerLink('대성(시온)', daesungTotal)}</td>
                <td>${partnerLink('효돈농협', hyodonTotal)}</td>
                <td>${partnerLink('기타거래처', aewolTotal)}</td>
                <td>${cjTotal > 0 ? cjTotal.toLocaleString() + ' 원' : '-'}</td>
                <td>${weekPrepay !== 0 ? '<span style="color:#8b5cf6;">' + (weekPrepay > 0 ? '-' : '') + Math.abs(weekPrepay).toLocaleString() + ' 원</span>' : '-'}</td>
                <td><strong>${weekTotal !== 0 ? weekTotal.toLocaleString() + ' 원' : '-'}</strong></td>
            </tr>`;
        });

        tbody.innerHTML = html;
    } catch (err) {
        console.error('주간 정산 현황 오류:', err);
        tbody.innerHTML = '<tr class="empty-row"><td colspan="6">로드 실패</td></tr>';
    }
}

// 주간 거래처별 결제금액 엑셀 다운로드
// 양식: 옵션명 | 단가 | 요일별수량(월~일) | 총수량 | 금액 | 차감수량 | 차감금액 | 총 입금금액
// 차감수량만 입력하면 차감금액·총입금금액은 엑셀 수식으로 자동 계산
window.downloadPartnerWeeklySettlement = async function(partner, weekStart, weekEnd) {
    try {
        // 주차가 월 경계에 걸칠 수 있어 전후 월 모두 조회
        const startMonth = weekStart.substring(0, 7);
        const endMonth = weekEnd.substring(0, 7);
        const months = [...new Set([startMonth, endMonth])];
        const settsByMonth = await Promise.all(months.map(m => api(`/api/settlements?month=${m}`).catch(() => [])));
        const all = settsByMonth.flat();
        const target = all.filter(s => s.partner === partner && s.date >= weekStart && s.date <= weekEnd);

        if (target.length === 0) { akmAlert('해당 주차에 정산 데이터가 없습니다.'); return; }

        // 주차의 7일 날짜 배열 (월~일)
        const days = [];
        const sD = new Date(weekStart + 'T00:00:00');
        const eD = new Date(weekEnd + 'T00:00:00');
        for (let d = new Date(sD); d <= eD; d.setDate(d.getDate() + 1)) {
            const y = d.getFullYear(), m = String(d.getMonth() + 1).padStart(2, '0'), dd = String(d.getDate()).padStart(2, '0');
            days.push(`${y}-${m}-${dd}`);
        }
        const dowLabels = ['일','월','화','수','목','금','토'];

        // 품목별 요일별 집계
        const byItem = {};
        target.forEach(s => {
            (s.items || []).forEach(it => {
                const name = it.name || '(미입력)';
                if (!byItem[name]) byItem[name] = { price: 0, qtyByDate: {}, totalQty: 0 };
                byItem[name].qtyByDate[s.date] = (byItem[name].qtyByDate[s.date] || 0) + (Number(it.qty) || 0);
                byItem[name].totalQty += (Number(it.qty) || 0);
                if (Number(it.price) > 0) byItem[name].price = Number(it.price);
            });
        });
        const itemNames = Object.keys(byItem).sort((a, b) => a.localeCompare(b, 'ko'));

        // 요일 헤더 (예: "월\n5/25")
        const dayHeaders = days.map(d => {
            const dt = new Date(d + 'T00:00:00');
            return `${dowLabels[dt.getDay()]}\n${dt.getMonth() + 1}/${dt.getDate()}`;
        });

        // 시트 데이터 (AoA)
        const rows = [];
        rows.push([`${partner} — 결제금액 (${weekStart} ~ ${weekEnd})`]);
        rows.push([]);
        // 컬럼 헤더 (14개): 옵션명/단가/요일7개/총수량/금액/차감수량/차감금액/총입금금액
        rows.push(['옵션명', '단가', ...dayHeaders, '총수량', '금액', '차감수량', '차감금액', '총 입금금액']);

        const dayQtyTotals = days.map(() => 0);
        let grandQty = 0, grandAmount = 0;
        itemNames.forEach(name => {
            const info = byItem[name];
            const qtys = days.map(d => info.qtyByDate[d] || 0);
            qtys.forEach((q, i) => { dayQtyTotals[i] += q; });
            const amt = info.price * info.totalQty;
            grandQty += info.totalQty;
            grandAmount += amt;
            // 차감수량은 기본 0 (사용자가 직접 수량을 입력하면 차감금액·총입금금액 자동 계산)
            rows.push([name, info.price, ...qtys, info.totalQty, amt, 0, 0, amt]);
        });
        // 합계 행 — 차감수량/차감금액/총입금금액은 합계 수식 주입
        const totalRowIdx = rows.length;
        rows.push(['합계', '', ...dayQtyTotals, grandQty, grandAmount, 0, 0, grandAmount]);

        const ws = XLSX.utils.aoa_to_sheet(rows);

        // 컬럼 인덱스 (0-based) 정리
        const PRICE_C = 1;
        const DAY_START = 2;
        const DAY_END = 2 + days.length - 1;
        const QTY_TOTAL_C = 2 + days.length;       // 총수량
        const AMOUNT_C = QTY_TOTAL_C + 1;          // 금액
        const DEDUCT_QTY_C = AMOUNT_C + 1;         // 차감수량
        const DEDUCT_AMT_C = DEDUCT_QTY_C + 1;     // 차감금액
        const FINAL_C = DEDUCT_AMT_C + 1;          // 총 입금금액
        const LAST_C = FINAL_C;
        const dataStart = 3;
        const dataEnd = 2 + itemNames.length;

        // ── 수식 주입: 데이터 행 ──
        // 차감금액 = 단가 × 차감수량  (차감수량 빈칸이면 Excel이 0으로 계산)
        // 총 입금금액 = 금액 - 차감금액
        for (let r = dataStart; r <= dataEnd; r++) {
            const excelRow = r + 1; // 1-based
            const priceRef = XLSX.utils.encode_col(PRICE_C) + excelRow;
            const amountRef = XLSX.utils.encode_col(AMOUNT_C) + excelRow;
            const deductQtyRef = XLSX.utils.encode_col(DEDUCT_QTY_C) + excelRow;
            const deductAmtRef = XLSX.utils.encode_col(DEDUCT_AMT_C) + excelRow;

            // 차감금액 셀
            const damtCell = XLSX.utils.encode_cell({ r, c: DEDUCT_AMT_C });
            ws[damtCell] = { t: 'n', v: 0, f: `${priceRef}*${deductQtyRef}` };
            // 총 입금금액 셀
            const finalCell = XLSX.utils.encode_cell({ r, c: FINAL_C });
            const initialFinal = Number(ws[finalCell] && ws[finalCell].v) || 0;
            ws[finalCell] = { t: 'n', v: initialFinal, f: `${amountRef}-${deductAmtRef}` };
        }

        // ── 수식 주입: 합계 행 ──
        const sumRowExcel = totalRowIdx + 1;
        const dataStartExcel = dataStart + 1;
        const dataEndExcel = dataEnd + 1;
        const sumRange = (col) => `SUM(${XLSX.utils.encode_col(col)}${dataStartExcel}:${XLSX.utils.encode_col(col)}${dataEndExcel})`;
        // 차감수량 합계
        ws[XLSX.utils.encode_cell({ r: totalRowIdx, c: DEDUCT_QTY_C })] = { t: 'n', v: 0, f: sumRange(DEDUCT_QTY_C) };
        // 차감금액 합계
        ws[XLSX.utils.encode_cell({ r: totalRowIdx, c: DEDUCT_AMT_C })] = { t: 'n', v: 0, f: sumRange(DEDUCT_AMT_C) };
        // 총 입금금액 합계
        ws[XLSX.utils.encode_cell({ r: totalRowIdx, c: FINAL_C })] = { t: 'n', v: grandAmount, f: sumRange(FINAL_C) };

        // 컬럼 너비
        ws['!cols'] = [
            { wch: 32 },                            // 옵션명
            { wch: 11 },                            // 단가
            ...days.map(() => ({ wch: 9 })),        // 요일별 7개
            { wch: 10 },                            // 총수량
            { wch: 13 },                            // 금액
            { wch: 11 },                            // 차감수량
            { wch: 13 },                            // 차감금액
            { wch: 14 }                             // 총 입금금액
        ];

        // 머지 (메인 타이틀 행)
        ws['!merges'] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: LAST_C } }];

        // 행 높이 (요일 헤더 줄바꿈 + 메인 헤더)
        ws['!rows'] = [{ hpt: 28 }, {}, { hpt: 32 }];

        // 스타일
        styleSettlementWeeklySheet(ws, {
            mainHeaderRow: 0,
            colHeaderRow: 2,
            dataStart, dataEnd,
            totalRow: totalRowIdx,
            amountCols: [PRICE_C, AMOUNT_C, DEDUCT_AMT_C, FINAL_C],
            qtyCols: [...Array.from({ length: days.length }, (_, i) => DAY_START + i), QTY_TOTAL_C, DEDUCT_QTY_C]
        });

        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, partner.substring(0, 30));
        const fname = `${partner}_결제금액_${weekStart}~${weekEnd}.xlsx`;
        XLSX.writeFile(wb, fname);
    } catch (err) {
        akmAlert('엑셀 다운로드 실패: ' + err.message);
        console.error(err);
    }
};

// 주간 정산현황 엑셀 시트 스타일링 (테두리 + 색상 + 천단위 콤마)
function styleSettlementWeeklySheet(ws, opt) {
    if (!ws['!ref']) return;
    const range = XLSX.utils.decode_range(ws['!ref']);
    const border = {
        top: { style: 'thin', color: { rgb: '999999' } },
        bottom: { style: 'thin', color: { rgb: '999999' } },
        left: { style: 'thin', color: { rgb: '999999' } },
        right: { style: 'thin', color: { rgb: '999999' } }
    };
    const amountSet = new Set(opt.amountCols);
    const qtySet = new Set(opt.qtyCols);

    for (let R = range.s.r; R <= range.e.r; R++) {
        for (let C = range.s.c; C <= range.e.c; C++) {
            const ref = XLSX.utils.encode_cell({ r: R, c: C });
            if (!ws[ref]) ws[ref] = { t: 's', v: '' };
            const s = { border, alignment: { vertical: 'center', wrapText: true } };

            if (R === opt.mainHeaderRow) {
                s.font = { bold: true, sz: 14 };
                s.alignment = { horizontal: 'center', vertical: 'center' };
                s.fill = { fgColor: { rgb: 'FFE0B2' } };
            } else if (R === opt.colHeaderRow) {
                s.font = { bold: true, sz: 11 };
                s.fill = { fgColor: { rgb: 'E6F0FA' } };
                s.alignment = { horizontal: 'center', vertical: 'center', wrapText: true };
            } else if (R >= opt.dataStart && R <= opt.dataEnd) {
                if (amountSet.has(C)) {
                    s.numFmt = '#,##0';
                    s.alignment = { ...s.alignment, horizontal: 'right' };
                    if (typeof ws[ref].v === 'number') ws[ref].t = 'n';
                } else if (qtySet.has(C)) {
                    s.alignment = { ...s.alignment, horizontal: 'center' };
                    if (typeof ws[ref].v === 'number') ws[ref].t = 'n';
                }
            } else if (R === opt.totalRow) {
                s.font = { bold: true };
                s.fill = { fgColor: { rgb: 'FFF8E1' } };
                if (amountSet.has(C)) {
                    s.numFmt = '#,##0';
                    s.alignment = { ...s.alignment, horizontal: 'right' };
                    if (typeof ws[ref].v === 'number') ws[ref].t = 'n';
                } else if (qtySet.has(C)) {
                    s.alignment = { ...s.alignment, horizontal: 'center' };
                    if (typeof ws[ref].v === 'number') ws[ref].t = 'n';
                }
            }
            ws[ref].s = s;
        }
    }
}

function getWeeksInMonth(year, month) {
    const weeks = [];
    const firstOfMonth = new Date(year, month, 1);
    const lastOfMonth = new Date(year, month + 1, 0);
    const lastDate = lastOfMonth.getDate();

    // 1일이 속한 주의 월요일 찾기 (이전 달일 수 있음)
    const dow1 = firstOfMonth.getDay(); // 0=일,1=월,...
    let startMonday;
    if (dow1 === 1) {
        startMonday = new Date(year, month, 1);
    } else if (dow1 === 0) {
        // 일요일 → 그 주의 월요일은 6일 전
        startMonday = new Date(year, month, 1 - 6);
    } else {
        // 화~토 → 이전 월요일
        startMonday = new Date(year, month, 1 - (dow1 - 1));
    }

    // 주차 생성: startMonday부터 7일씩, 해당 월의 마지막 날을 포함하는 주까지
    let current = new Date(startMonday);
    while (true) {
        const weekStart = new Date(current);
        const weekEnd = new Date(current);
        weekEnd.setDate(weekEnd.getDate() + 6); // 일요일

        weeks.push({
            start: formatDate(weekStart),
            end: formatDate(weekEnd)
        });

        // 이 주의 일요일이 이번 달 마지막 날 이상이면 종료
        if (weekEnd >= lastOfMonth) break;

        current.setDate(current.getDate() + 7);
    }

    return weeks;
}

window.completeWeekSettlement = async function(weekStart, weekEnd, partner, amount) {
    if (!confirm(`${partner} ${weekStart} ~ ${weekEnd} 정산을 완료 처리하시겠습니까?\n금액: ${amount.toLocaleString()} 원`)) return;
    try {
        await api('/api/settlement-completions', 'POST', {
            partner, weekStart, weekEnd, totalAmount: amount
        });
        await renderWeeklySettlement();
        await renderSettlementCalendar();
    } catch (err) {
        akmAlert('정산 완료 처리 실패: ' + err.message);
    }
};

window.cancelWeekSettlement = async function(id) {
    if (!confirm('정산 완료를 취소하시겠습니까?')) return;
    try {
        await api(`/api/settlement-completions/${id}`, 'DELETE');
        await renderWeeklySettlement();
        await renderSettlementCalendar();
    } catch (err) {
        akmAlert('취소 실패: ' + err.message);
    }
};

// 업무일지 월 이동 버튼
document.addEventListener('DOMContentLoaded', () => {
    document.getElementById('worklog-prev-month').addEventListener('click', () => {
        worklogMonth--;
        if (worklogMonth < 0) { worklogMonth = 11; worklogYear--; }
        loadWorkLogs();
    });
    document.getElementById('worklog-next-month').addEventListener('click', () => {
        worklogMonth++;
        if (worklogMonth > 11) { worklogMonth = 0; worklogYear++; }
        loadWorkLogs();
    });
});

// =============================================
// 업무일지
// =============================================

let worklogYear = new Date().getFullYear();
let worklogMonth = new Date().getMonth();
let worklogData = []; // 현재 월의 업무일지 데이터
let worklogEditId = null; // 수정 중인 업무일지 ID
let worklogEditDate = null; // 현재 모달에 열려있는 날짜

async function renderWorklogPage() {
    // 대표만 직원 선택 드롭다운 표시 (다른 직원 업무일지는 대표 전용)
    const adminCard = document.getElementById('worklog-admin-card');
    if (currentUser?.position === '대표') {
        adminCard.style.display = '';
        await loadWorklogUsers();
    } else {
        adminCard.style.display = 'none';
    }
    await loadWorkLogs();
}

async function loadWorklogUsers() {
    try {
        const users = await api('/api/users');
        const select = document.getElementById('worklog-user-select');
        const currentVal = select.value;
        select.innerHTML = `<option value="">내 업무일지</option>` +
            users.map(u => `<option value="${u.id}">${u.name} (${u.position})</option>`).join('');
        if (currentVal) select.value = currentVal;
    } catch (err) {
        console.error('직원 목록 로드 오류:', err);
    }
}

async function loadWorkLogs() {
    const monthStr = `${worklogYear}-${String(worklogMonth + 1).padStart(2, '0')}`;
    document.getElementById('worklog-calendar-title').textContent = `${worklogYear}년 ${worklogMonth + 1}월`;

    try {
        const selectedUser = document.getElementById('worklog-user-select')?.value;
        if (currentUser?.position === '대표' && selectedUser) {
            worklogData = await api(`/api/work-logs/admin?month=${monthStr}&user_id=${selectedUser}`);
        } else {
            worklogData = await api(`/api/work-logs?month=${monthStr}`);
        }
    } catch (err) {
        console.error('업무일지 로드 오류:', err);
        worklogData = [];
    }

    renderWorklogCalendar();
}
window.loadWorkLogs = loadWorkLogs;

function renderWorklogCalendar() {
    const body = document.getElementById('worklog-calendar-body');
    const firstDay = new Date(worklogYear, worklogMonth, 1).getDay();
    const lastDate = new Date(worklogYear, worklogMonth + 1, 0).getDate();

    const today = new Date();
    const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;

    // 업무일지 데이터를 날짜별 맵으로
    const logMap = {};
    worklogData.forEach(log => {
        logMap[log.date] = log;
    });

    const isViewingOther = currentUser?.position === '대표' && document.getElementById('worklog-user-select')?.value;

    let html = '';
    let day = 1;
    for (let row = 0; row < 6; row++) {
        if (day > lastDate) break;
        html += '<tr>';
        for (let col = 0; col < 7; col++) {
            if ((row === 0 && col < firstDay) || day > lastDate) {
                html += '<td class="empty"></td>';
            } else {
                const dateStr = `${worklogYear}-${String(worklogMonth + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
                const isToday = dateStr === todayStr;
                const hasLog = !!logMap[dateStr];
                const log = logMap[dateStr];

                let cellClass = '';
                if (col === 0) cellClass = 'sun';
                if (col === 6) cellClass = 'sat';
                if (isToday) cellClass += ' today';

                html += `<td class="${cellClass}">`;
                html += `<div class="calendar-day">${day}`;
                if (hasLog) {
                    html += `<span class="worklog-dot" title="작성완료"></span>`;
                    // 관리자: 회의록 작성 여부 표시
                    if (currentUser?.role === 'admin' && log) {
                        const parsed = parseWorklogContent(log.content);
                        if (parsed.meeting) {
                            html += `<span class="worklog-meeting-dot" title="회의록 있음">📋</span>`;
                        }
                    }
                }
                html += `</div>`;

                if (isViewingOther) {
                    // 관리자가 다른 직원 보기: 클릭하면 내용 보기만
                    if (hasLog) {
                        html += `<button class="worklog-view-btn" onclick="viewWorkLog('${dateStr}')">보기</button>`;
                    }
                } else {
                    // 자기 업무일지
                    if (isToday && !hasLog) {
                        html += `<button class="worklog-write-btn" onclick="openWorklogModal('${dateStr}')" aria-label="업무일지 작성"><span class="wl-long">업무일지 </span>작성</button>`;
                    } else if (hasLog) {
                        html += `<button class="worklog-view-btn" onclick="openWorklogModal('${dateStr}')">보기/수정</button>`;
                    } else {
                        // 과거 날짜에도 작성 가능
                        const dateObj = new Date(worklogYear, worklogMonth, day);
                        if (dateObj <= today) {
                            html += `<button class="worklog-write-btn" onclick="openWorklogModal('${dateStr}')" style="background:#999;">작성</button>`;
                        }
                    }
                }

                html += `</td>`;
                day++;
            }
        }
        html += '</tr>';
    }
    body.innerHTML = html;
}

function parseWorklogContent(content) {
    try {
        const parsed = JSON.parse(content);
        if (parsed && typeof parsed.morning === 'string') return { morning: parsed.morning, afternoon: parsed.afternoon || '', meeting: parsed.meeting || '' };
    } catch (e) {}
    // 기존 단일 텍스트 호환: 전체를 오전에 넣기
    return { morning: content || '', afternoon: '', meeting: '' };
}

function openWorklogModal(dateStr) {
    worklogEditDate = dateStr;
    const [y, m, d] = dateStr.split('-');
    document.getElementById('worklog-modal-date-label').textContent = `${y}년 ${parseInt(m)}월 ${parseInt(d)}일`;

    const log = worklogData.find(l => l.date === dateStr);
    const morningEl = document.getElementById('worklog-morning');
    const afternoonEl = document.getElementById('worklog-afternoon');
    const deleteBtn = document.getElementById('worklog-delete-btn');
    const saveBtn = document.getElementById('worklog-save-btn');
    const titleEl = document.getElementById('worklog-modal-title');

    const meetingEl = document.getElementById('worklog-meeting');
    const meetingGroup = document.getElementById('worklog-meeting-group');

    if (log) {
        const parsed = parseWorklogContent(log.content);
        morningEl.value = parsed.morning;
        afternoonEl.value = parsed.afternoon;
        meetingEl.value = parsed.meeting;
        worklogEditId = log.id;
        deleteBtn.style.display = '';
        titleEl.textContent = '업무일지 수정';
        saveBtn.textContent = '수정';
    } else {
        morningEl.value = '';
        afternoonEl.value = '';
        meetingEl.value = '';
        worklogEditId = null;
        deleteBtn.style.display = 'none';
        titleEl.textContent = '업무일지 작성';
        saveBtn.textContent = '저장';
    }

    // 관리자가 다른 직원 것 보는 경우 읽기 전용
    const isViewingOther = currentUser?.position === '대표' && document.getElementById('worklog-user-select')?.value;
    morningEl.readOnly = !!isViewingOther;
    afternoonEl.readOnly = !!isViewingOther;
    meetingEl.readOnly = !!isViewingOther;
    saveBtn.style.display = isViewingOther ? 'none' : '';
    deleteBtn.style.display = isViewingOther ? 'none' : (log ? '' : 'none');

    // 회의록: 관리자가 다른 직원 것 볼 때만 표시 (일반 직원은 항상 표시 - 작성용)
    // 관리자가 자기 업무일지 볼 때도 표시
    meetingGroup.style.display = '';
    // 관리자가 다른 직원 조회 시: 회의록 있으면 표시, 없으면 숨김
    if (isViewingOther && !meetingEl.value) {
        meetingGroup.style.display = 'none';
    }

    document.getElementById('worklog-modal').style.display = 'flex';
    if (!isViewingOther) morningEl.focus();
}
window.openWorklogModal = openWorklogModal;

function viewWorkLog(dateStr) {
    openWorklogModal(dateStr);
}
window.viewWorkLog = viewWorkLog;

function closeWorklogModal() {
    document.getElementById('worklog-modal').style.display = 'none';
    worklogEditId = null;
    worklogEditDate = null;
}
window.closeWorklogModal = closeWorklogModal;

async function saveWorkLog() {
    const morning = document.getElementById('worklog-morning').value.trim();
    const afternoon = document.getElementById('worklog-afternoon').value.trim();
    const meeting = document.getElementById('worklog-meeting').value.trim();
    if (!morning && !afternoon) {
        akmAlert('오전 또는 오후 업무 내용을 입력해주세요.');
        return;
    }
    const content = JSON.stringify({ morning, afternoon, meeting });

    try {
        if (worklogEditId) {
            await api(`/api/work-logs/${worklogEditId}`, 'PUT', { content });
        } else {
            await api('/api/work-logs', 'POST', { date: worklogEditDate, content });
        }

        closeWorklogModal();
        await loadWorkLogs();

        // 토스트 메시지 표시
        const toast = document.getElementById('worklog-toast');
        toast.style.display = 'block';
        setTimeout(() => { toast.style.display = 'none'; }, 3000);
    } catch (err) {
        akmAlert('저장 실패: ' + (err.message || '오류'));
    }
}
window.saveWorkLog = saveWorkLog;

async function deleteWorkLog() {
    if (!worklogEditId) return;
    if (!confirm('이 업무일지를 삭제하시겠습니까?')) return;

    try {
        await api(`/api/work-logs/${worklogEditId}`, 'DELETE');
        closeWorklogModal();
        await loadWorkLogs();
    } catch (err) {
        akmAlert('삭제 실패: ' + (err.message || '오류'));
    }
}
window.deleteWorkLog = deleteWorkLog;

// =============================================
// 내 정보 페이지
// =============================================
// #945 내 정보 > 연차 칸 = 잔여연차 + 최근 조정 내역 3줄(본인 것만) · 옛 서버·실패 = 칸 글만 안내
async function renderMyLeave() {
    const left = document.getElementById('myinfo-leave-left'), ul = document.getElementById('myinfo-leave-adj'); if (!left || !ul) return;
    try {
        const d = await api('/api/leave-adjustments/mine');
        if (d.annualLeave != null) left.textContent = formatLeave(d.annualLeave);
        const items = Array.isArray(d.items) ? d.items : [];
        ul.innerHTML = items.length ? items.map(x => `<li><span class="d">${aoEsc(akmDate(x.at))}</span><b class="${x.adjustment > 0 ? 'p' : 'm'}">${x.adjustment > 0 ? '+' : ''}${x.adjustment}일</b><span class="r">${aoEsc(x.reason)}</span></li>`).join('') : '<li class="e">최근 조정 내역이 없어요</li>';
    } catch (e) { ul.innerHTML = '<li class="e">조정 내역을 불러오지 못했어요</li>'; }
}
async function renderMyInfoPage() {
    if (!currentUser) return;
    document.getElementById('myinfo-username').textContent = currentUser.username;
    document.getElementById('myinfo-name').textContent = currentUser.name;
    document.getElementById('myinfo-position').textContent = currentUser.position || '-';
    document.getElementById('myinfo-color').style.backgroundColor = currentUser.color || '#3b82f6';
    renderMyLeave();   // #945
    // 도장 미리보기 로드
    try {
        const sig = await api(`/api/users/${currentUser.id}/signature`);
        updateSignaturePreview(sig.signatureImage);
    } catch (err) { updateSignaturePreview(null); }
}

function updateSignaturePreview(imgData) {
    const emptyEl = document.getElementById('signature-preview-empty');
    const imgEl = document.getElementById('signature-preview-img');
    const delBtn = document.getElementById('signature-delete-btn');
    if (imgData) {
        emptyEl.style.display = 'none';
        imgEl.style.display = '';
        imgEl.src = imgData;
        delBtn.style.display = '';
    } else {
        emptyEl.style.display = '';
        imgEl.style.display = 'none';
        imgEl.src = '';
        delBtn.style.display = 'none';
    }
}

document.getElementById('signature-file-input').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) { akmAlert('파일 크기가 2MB를 초과합니다.'); e.target.value = ''; return; }
    if (!['image/png', 'image/jpeg', 'image/jpg'].includes(file.type)) { akmAlert('PNG 또는 JPG 파일만 업로드 가능합니다.'); e.target.value = ''; return; }
    const reader = new FileReader();
    reader.onload = async (ev) => {
        const base64 = ev.target.result;
        try {
            await api('/api/users/signature', 'PUT', { signatureImage: base64 });
            updateSignaturePreview(base64);
            akmAlert('도장 이미지가 등록되었습니다.');
        } catch (err) { akmAlert('업로드 실패: ' + err.message); }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
});

document.getElementById('signature-delete-btn').addEventListener('click', async () => {
    if (!confirm('등록된 도장 이미지를 삭제하시겠습니까?')) return;
    try {
        await api('/api/users/signature', 'DELETE');
        updateSignaturePreview(null);
        akmAlert('도장 이미지가 삭제되었습니다.');
    } catch (err) { akmAlert('삭제 실패: ' + err.message); }
});

document.getElementById('form-change-password').addEventListener('submit', async (e) => {
    e.preventDefault();
    const currentPw = document.getElementById('pw-current').value;
    const newPw = document.getElementById('pw-new').value;
    const confirmPw = document.getElementById('pw-confirm').value;

    if (newPw !== confirmPw) {
        akmAlert('새 비밀번호가 일치하지 않습니다.');
        return;
    }
    if (newPw.length < 4) {
        akmAlert('새 비밀번호는 4자 이상이어야 합니다.');
        return;
    }

    try {
        await api('/api/auth/change-password', 'PUT', { currentPassword: currentPw, newPassword: newPw });
        akmAlert('비밀번호가 변경되었습니다. 다시 로그인해주세요.');
        document.getElementById('form-change-password').reset();
        // 로그아웃 처리
        localStorage.removeItem('jwt_token');
        localStorage.removeItem('jwt_user');
        currentUser = null;
        showLoginPage();
    } catch (err) {
        akmAlert(err.message || '비밀번호 변경에 실패했습니다.');
    }
});

// =============================================
// 지출결의서
// =============================================

function initExpensePage() {
    if (!currentUser) return;
    const isAdmin = currentUser.role === 'admin';
    const isAccountant = currentUser.role === 'accountant';
    // 세무사는 작성/내신청/결재대기 탭 숨김
    document.getElementById('expense-tab-write').style.display = isAccountant ? 'none' : '';
    document.getElementById('expense-tab-my').style.display = isAccountant ? 'none' : '';
    document.getElementById('expense-tab-pending').style.display = isAdmin ? '' : 'none';
    document.getElementById('expense-tab-history').style.display = (isAdmin || isAccountant) ? '' : 'none';
    document.getElementById('expense-tab-card').style.display = (isAdmin || isAccountant) ? '' : 'none';

    if (!isAccountant) {
        document.getElementById('expense-applicant').value = `${currentUser.position} ${currentUser.name}`;
        renderExpenseApprovalLine();
        const itemsEl = document.getElementById('expense-items');
        if (itemsEl.children.length === 0) addExpenseItem();
        // 사용날짜 기본값: 오늘 (비어있을 때만)
        const useDateEl = document.getElementById('expense-use-date');
        if (useDateEl && !useDateEl.value) {
            const t = new Date();
            useDateEl.value = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
        }
        renderExpenseMyList().catch(console.error);
    }

    // 초기 탭: 세무사는 카드이용내역, 그 외는 작성
    switchExpenseTab(isAccountant ? 'card' : 'write');

    if (isAdmin) renderExpensePendingList().catch(console.error);
    if (isAdmin || isAccountant) {
        loadExpenseUserFilter().catch(console.error);
        renderExpenseHistoryList().catch(console.error);
    }
}

// 탭 전환
document.querySelectorAll('[data-expense-tab]').forEach(tab => {
    tab.addEventListener('click', () => {
        switchExpenseTab(tab.dataset.expenseTab);
    });
});

function switchExpenseTab(tabName) {
    document.querySelectorAll('[data-expense-tab]').forEach(t => t.classList.toggle('active', t.dataset.expenseTab === tabName));
    ['write', 'pending', 'my', 'history', 'card'].forEach(s => {
        const el = document.getElementById(`expense-section-${s}`);
        if (el) el.style.display = s === tabName ? '' : 'none';
    });
    if (tabName === 'my') renderExpenseMyList().catch(console.error);
    if (tabName === 'pending') renderExpensePendingList().catch(console.error);
    if (tabName === 'history') renderExpenseHistoryList().catch(console.error);
    if (tabName === 'card') initCardTransactionsTab();
}

// 결재라인 표시
function renderExpenseApprovalLine() {
    const el = document.getElementById('expense-approval-line');
    let steps = [];
    steps.push({ label: '신청자', name: `${currentUser.position} ${currentUser.name}` });

    if (currentUser.position === '대표') {
        steps.push({ label: '최종결재', name: `${currentUser.name} (자체)` });
    } else {
        // 부장 퇴사로 모든 결재를 대표가 단독 처리
        steps.push({ label: '최종결재', name: '전승범 대표' });
    }

    el.innerHTML = steps.map((s, i) => {
        const arrow = i < steps.length - 1 ? '<span class="expense-approval-arrow">→</span>' : '';
        return `<div class="expense-approval-step"><span class="step-label">${s.label}</span><span class="step-name">${s.name}</span></div>${arrow}`;
    }).join('');
}

// 지출 항목 추가/삭제
const EXPENSE_CATEGORIES = [
    { name: '거래처 정산', detail: '거래선 정산대금 (대성, 효돈, 택배비 등)' },
    { name: '복리후생비', detail: '직원 식대, 간식, 음료, 경조사비, 야근 식비' },
    { name: '업무차 교통비', detail: '출장비, 택시비, 주차비, 톨비, 항공/기차비, 숙박비' },
    { name: '업무차 접대비', detail: '거래처 식사, 선물, 경조사(외부)' },
    { name: '소모품비', detail: '사무용품, 프린터 잉크/토너, 문구류, 청소용품' },
    { name: '공과금', detail: '임대료, 관리비, 전화요금, 인터넷, 우편, 전기세 등' },
    { name: '광고선전비', detail: '온라인 광고, 인쇄물, 촬영비, 홍보물 제작, 플랫폼 이용료' },
    { name: '수선유지비', detail: '사무실 수리, 장비 수리, 시설 보수' },
    { name: '차량유지비', detail: '사무차량 유류비, 차량 수리, 보험료' },
    { name: '교육훈련비', detail: '직원 교육, 세미나, 자격증, 도서 구입' },
    { name: '급여', detail: '직원 급여, 상여, 수당, 퇴직금' },   // #493(대표 10/1): 제목 항목란에 급여 추가
    { name: '기타', detail: '' }
];

document.getElementById('expense-add-item').addEventListener('click', () => addExpenseItem());

function addExpenseItem() {
    const container = document.getElementById('expense-items');
    const row = document.createElement('div');
    row.className = 'expense-item-row';
    const options = EXPENSE_CATEGORIES.map(c => `<option value="${c.name}">${c.name}</option>`).join('');
    row.innerHTML = `
        <select class="expense-item-category"><option value="">선택</option>${options}</select>
        <div class="expense-item-detail">카테고리를 선택하세요</div>
        <input type="number" placeholder="금액" class="expense-item-amount" min="0">
        <input type="text" placeholder="비고" class="expense-item-note">
        <button type="button" class="expense-item-remove" onclick="this.closest('.expense-item-row').remove(); updateExpenseTotal();">×</button>
    `;
    const sel = row.querySelector('.expense-item-category');
    const detailEl = row.querySelector('.expense-item-detail');
    sel.addEventListener('change', () => {
        const cat = EXPENSE_CATEGORIES.find(c => c.name === sel.value);
        if (!cat) { detailEl.innerHTML = '카테고리를 선택하세요'; detailEl.contentEditable = 'false'; return; }
        if (cat.name === '기타') {
            detailEl.innerHTML = '';
            detailEl.contentEditable = 'true';
            detailEl.style.color = '#333';
            detailEl.style.fontStyle = 'normal';
            detailEl.style.background = '#fff';
            detailEl.focus();
        } else {
            detailEl.textContent = cat.detail;
            detailEl.contentEditable = 'false';
            detailEl.style.color = '';
            detailEl.style.fontStyle = '';
            detailEl.style.background = '';
        }
    });
    row.querySelector('.expense-item-amount').addEventListener('input', updateExpenseTotal);
    container.appendChild(row);
}

function updateExpenseTotal() {
    let total = 0;
    document.querySelectorAll('.expense-item-amount').forEach(input => {
        total += Number(input.value) || 0;
    });
    document.getElementById('expense-total').textContent = `${total.toLocaleString()} 원`;
}

// 제출
document.getElementById('expense-submit').addEventListener('click', async () => {
    const purpose = document.getElementById('expense-purpose').value.trim();
    // 사용날짜: 비워두면 오늘 날짜로 자동 채움
    const useDateInput = document.getElementById('expense-use-date');
    let useDate = useDateInput.value;
    if (!useDate) {
        const t = new Date();
        useDate = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
    }

    const items = [];
    document.querySelectorAll('.expense-item-row').forEach(row => {
        const category = row.querySelector('.expense-item-category').value;
        const detail = row.querySelector('.expense-item-detail').textContent.trim();
        const amount = Number(row.querySelector('.expense-item-amount').value) || 0;
        const note = row.querySelector('.expense-item-note').value.trim();
        if (category && amount > 0) items.push({ category, detail, amount, note });
    });
    if (items.length === 0) { akmAlert('지출 항목을 하나 이상 추가해주세요.'); return; }

    // 제목은 첫 번째 항목 카테고리로 자동 생성
    const title = items.map(i => i.category).join(', ');

    // #493: 수정 모드(승인 전 결의서를 작성 탭에 불러온 상태)면 PUT으로 덮어쓴다
    const editId = window._expenseEditId || null;
    const total = items.reduce((s, i) => s + i.amount, 0).toLocaleString();
    if (!confirm(editId ? `지출결의서 #${editId}를 수정 저장하시겠습니까?\n사용날짜: ${useDate}\n합계: ${total} 원`
                        : `지출결의서를 제출하시겠습니까?\n사용날짜: ${useDate}\n합계: ${total} 원`)) return;

    try {
        if (editId) await api(`/api/expense-reports/${editId}`, 'PUT', { title, purpose, items, useDate });
        else await api('/api/expense-reports', 'POST', { title, purpose, items, useDate });
        akmAlert(editId ? '지출결의서가 수정되었습니다.' : '지출결의서가 제출되었습니다.');
        resetExpenseForm();
        switchExpenseTab('my');
    } catch (err) { akmAlert((editId ? '수정' : '제출') + ' 실패: ' + err.message); }
});

// #493: 작성 폼 초기화(수정 모드 해제 포함)
function resetExpenseForm() {
    window._expenseEditId = null;
    document.getElementById('expense-purpose').value = '';
    document.getElementById('expense-use-date').value = '';
    document.getElementById('expense-items').innerHTML = '';
    addExpenseItem();
    updateExpenseTotal();
    const bar = document.getElementById('expense-edit-bar'); if (bar) bar.style.display = 'none';
    const btn = document.getElementById('expense-submit'); if (btn) btn.textContent = '제출';
}
window.cancelExpenseEdit = function() { resetExpenseForm(); switchExpenseTab('my'); };

// #493(대표 10/1 "승인 전 수정할 수 있도록"): 결재 대기 결의서를 작성 탭에 불러와 고친 뒤 [수정 저장]
window.editExpense = async function(id) {
    try {
        const d = await api(`/api/expense-reports/${id}`);
        if (d.status !== 'pending') { akmAlert('승인 전(결재 대기) 결의서만 수정할 수 있습니다.'); return; }
        const items = typeof d.items === 'string' ? JSON.parse(d.items) : (d.items || []);
        document.querySelector('.modal-overlay')?.remove();
        switchExpenseTab('write');
        window._expenseEditId = id;
        document.getElementById('expense-purpose').value = d.purpose || '';
        document.getElementById('expense-use-date').value = d.use_date ? String(d.use_date).slice(0, 10) : '';
        const container = document.getElementById('expense-items');
        container.innerHTML = '';
        (items.length ? items : [{}]).forEach(it => {
            addExpenseItem();
            const row = container.lastElementChild;
            const sel = row.querySelector('.expense-item-category');
            const name = it.category || it.item || '';
            if (name && !EXPENSE_CATEGORIES.some(c => c.name === name)) sel.insertAdjacentHTML('beforeend', `<option value="${name}">${name}</option>`);
            sel.value = name;
            sel.dispatchEvent(new Event('change'));
            if (name === '기타' && it.detail) row.querySelector('.expense-item-detail').textContent = it.detail;
            row.querySelector('.expense-item-amount').value = it.amount || '';
            row.querySelector('.expense-item-note').value = it.note || '';
        });
        updateExpenseTotal();
        const bar = document.getElementById('expense-edit-bar');
        if (bar) { bar.style.display = ''; bar.querySelector('b').textContent = `#${id} 수정 중`; }
        const btn = document.getElementById('expense-submit'); if (btn) btn.textContent = '수정 저장';
        document.getElementById('expense-section-write')?.scrollIntoView({ block: 'start' });
    } catch (err) { akmAlert('불러오기 실패: ' + err.message); }
};

// #493(대표 10/1 "잘못된 건 한번에 체크 삭제"): 결재 대기·이력 탭 선택 일괄 삭제(대표만 — 서버 DELETE가 재검증)
async function batchDeleteExpenses(listSelector, checkClass) {
    const checked = Array.from(document.querySelectorAll(`${listSelector} .${checkClass}:checked`)).map(cb => Number(cb.value));
    if (checked.length === 0) { akmAlert('삭제할 항목을 선택해주세요.'); return; }
    if (!confirm(`선택한 ${checked.length}건을 삭제하시겠습니까?\n이 작업은 되돌릴 수 없습니다.`)) return;
    let ok = 0, fail = 0;
    const errs = [];
    for (const id of checked) {
        try { await api(`/api/expense-reports/${id}`, 'DELETE'); ok++; }
        catch (err) { fail++; errs.push(`#${id}: ${err.message}`); }
    }
    let msg = `삭제 완료: ${ok}건`;
    if (fail > 0) msg += `\n실패: ${fail}건\n${errs.slice(0, 5).join('\n')}`;
    akmAlert(msg);
    renderExpensePendingList().catch(console.error);
    renderExpenseHistoryList().catch(console.error);
    renderExpenseMyList().catch(console.error);
}
document.getElementById('expense-pending-batch-delete')?.addEventListener('click', () => batchDeleteExpenses('#expense-pending-list', 'expense-pending-check'));
document.getElementById('expense-history-batch-delete')?.addEventListener('click', () => batchDeleteExpenses('#expense-history-list', 'expense-history-check'));

// ============================================================
//  지출결의서 엑셀 일괄 업로드 (제주은행 통장 거래내역)
// ============================================================

// 일괄 업로드 공통 처리: 파일 → 파싱 → 사전 중복 체크 → 미리보기
async function handleExpenseBulkUpload(file) {
    const txs = await parseBankExcelFile(file);
    if (txs.length === 0) { akmAlert('유효한 거래를 찾을 수 없습니다. 엑셀 양식을 확인해주세요.'); return; }

    // 사전 중복 체크: 이미 등록된 거래는 미리보기에서 즉시 제외
    let skippedDup = 0;
    let newTxs = txs;
    try {
        const check = await api('/api/expense-reports/check-duplicates', 'POST', {
            transactions: txs.map(t => ({ useDate: t.useDate, note: t.note, amount: t.amount }))
        });
        const dupFlags = (check.results || []).map(r => !!r.isDuplicate);
        skippedDup = dupFlags.filter(Boolean).length;
        newTxs = txs.filter((_, i) => !dupFlags[i]);
    } catch (err) {
        console.warn('중복 사전 체크 실패 (서버 응답 후 스킵으로 폴백):', err.message);
    }

    newTxs._skippedDuplicate = skippedDup;

    if (newTxs.length === 0) {
        akmAlert(`업로드할 신규 거래가 없습니다.\n중복: ${skippedDup}건`);
        return;
    }
    showBulkExpensePreview(newTxs);
}

document.getElementById('expense-bulk-btn')?.addEventListener('click', () => {
    document.getElementById('expense-bulk-file').click();
});
document.getElementById('expense-bulk-file')?.addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try { await handleExpenseBulkUpload(file); }
    catch (err) { akmAlert('파일 읽기 실패: ' + err.message); }
    finally { e.target.value = ''; }
});

// 지출조회/이력 다운로드 탭의 일괄 업로드
document.getElementById('expense-history-bulk-btn')?.addEventListener('click', () => {
    document.getElementById('expense-history-bulk-file').click();
});
document.getElementById('expense-history-bulk-file')?.addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try { await handleExpenseBulkUpload(file); }
    catch (err) { akmAlert('파일 읽기 실패: ' + err.message); }
    finally { e.target.value = ''; }
});

function classifyExpenseAuto(note, merchant) {
    const t = (note || '') + ' ' + (merchant || '');
    if (/광고|네이버 보상|안내문자|GFA/i.test(t)) return '광고선전비';
    if (/대성|효돈|애월|취나물|박스구입|한라포장|택배비|씨제이대한통운|조기만/i.test(t)) return '거래처 정산';
    if (/인터넷|통신비|cctv 통신|전기세|전기료|렌탈|복합기 임대|관리비|임대료|보증금|중개사|4대보험|등기|법무|인증|수수료|토스페이먼츠|pg사|세금/i.test(t)) return '공과금';
    if (/화한|결혼|식대|간식|복리|경조사|지원금/i.test(t)) return '복리후생비';
    if (/사무용품|책상|파티션|컴퓨터|cctv 구입|아성다이소|소모품/i.test(t)) return '소모품비';
    if (/인테리어|간판|블라인드|수선|수리|보수/i.test(t)) return '수선유지비';
    if (/차량|타스만|취득세/i.test(t)) return '차량유지비';
    return '기타';
}

async function parseBankExcelFile(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = (ev) => {
            try {
                const data = new Uint8Array(ev.target.result);
                const wb = XLSX.read(data, { type: 'array', cellDates: true });
                const ws = wb.Sheets[wb.SheetNames[0]];
                const rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '', raw: false });

                // 헤더 인식: 거래일자/출금금액 필수. 가맹점/메모는 양식별로 다름
                // 지원 양식: ① 거래일자/통장인자/출금금액/출금내용  ② 거래일시/적요/거래내용/출금금액/.../메모
                let headerIdx = -1, dateCol = -1, merchantCol = -1, amountCol = -1, noteCol = -1;
                for (let i = 0; i < Math.min(rows.length, 10); i++) {
                    const r = rows[i].map(c => String(c).trim());
                    const di = r.findIndex(c => /(거래일자|거래일시|거래일|사용일|이용일|날짜|일자)$|^날짜|^일자/.test(c));
                    const mi = r.findIndex(c => /(통장인자|거래내용|가맹점|상대처|상호)/.test(c));
                    // '입출금구분' 같은 헤더 제외 — 정확히 금액 컬럼만
                    const ai = r.findIndex(c => /(출금금액|이용금액|사용금액|승인금액)/.test(c) && !/(합계|총액|구분)/.test(c));
                    // '통장인자내용' 같은 헤더 제외 — '내용' 단독 매치 방지
                    // 우선순위: 출금내용(기존양식) > 메모(새양식 사용자 직접입력) > 적요(거래채널)
                    const ni = r.findIndex((c, idx) => idx !== mi && /(출금내용|메모|적요내용|적요|용도)/.test(c));
                    if (di >= 0 && ai >= 0) {
                        headerIdx = i; dateCol = di; merchantCol = mi; amountCol = ai; noteCol = ni;
                        break;
                    }
                }
                if (headerIdx < 0) return reject(new Error('엑셀 양식을 인식할 수 없습니다 (거래일자/출금금액 컬럼 필요)'));

                const txs = [];
                for (let i = headerIdx + 1; i < rows.length; i++) {
                    const r = rows[i];
                    const dateRaw = r[dateCol];
                    const merchant = String(merchantCol >= 0 ? (r[merchantCol] || '') : '').trim();
                    const amount = Number(String(r[amountCol] || '').replace(/[^\d.-]/g, '')) || 0;
                    const note = String(noteCol >= 0 ? (r[noteCol] || '') : '').trim();
                    if (!dateRaw || !amount) continue;
                    if (!note && !merchant) continue;

                    let dateStr;
                    if (dateRaw instanceof Date) {
                        dateStr = `${dateRaw.getFullYear()}-${String(dateRaw.getMonth() + 1).padStart(2, '0')}-${String(dateRaw.getDate()).padStart(2, '0')}`;
                    } else {
                        const s = String(dateRaw).trim().replace(/\./g, '-').replace(/\//g, '-');
                        const m = s.match(/(\d{4})-?(\d{1,2})-?(\d{1,2})/);
                        if (!m) continue;
                        dateStr = `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
                    }

                    const category = classifyExpenseAuto(note, merchant);
                    const detail = (EXPENSE_CATEGORIES.find(c => c.name === category) || {}).detail || '';

                    txs.push({
                        useDate: dateStr,
                        category,
                        detail,
                        amount,
                        note: merchant,
                        purpose: note
                    });
                }
                resolve(txs);
            } catch (err) { reject(err); }
        };
        reader.onerror = () => reject(new Error('파일 읽기 실패'));
        reader.readAsArrayBuffer(file);
    });
}

function showBulkExpensePreview(txs) {
    const byCat = {};
    txs.forEach(t => { byCat[t.category] = (byCat[t.category] || 0) + t.amount; });
    const total = txs.reduce((s, t) => s + t.amount, 0);
    const skippedDup = txs._skippedDuplicate || 0;

    const slug = name => (name || '기타').replace(/\s+/g, '');
    const noticeHtml = skippedDup > 0
        ? `<span style="color:#9ca3af;font-size:13px;margin-left:8px;">(중복 ${skippedDup}건 자동 제외)</span>`
        : '';

    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay';
    overlay.innerHTML = `
        <div class="modal" style="max-width:1080px;max-height:90vh;display:flex;flex-direction:column;">
            <button class="modal-close" onclick="this.closest('.modal-overlay').remove()">×</button>
            <h3 style="margin:0 0 12px 0;">지출결의서 일괄 업로드 미리보기</h3>
            <div style="background:#F0F7FF;padding:14px;border-radius:8px;margin-bottom:12px;">
                <div style="font-size:15px;margin-bottom:8px;">
                    <strong>총 ${txs.length}건</strong> · 합계 <strong style="color:#0066CC;">${total.toLocaleString()}원</strong>
                    ${noticeHtml}
                </div>
                <div style="font-size:12px;color:#6b7280;margin-bottom:6px;">💡 <strong>카테고리</strong>는 자동 분류된 결과예요. <strong>메모</strong>에 실제 사용 내역을 직접 적으면 결재 시 명확해져요.</div>
                <div>
                    ${Object.entries(byCat).sort((a, b) => b[1] - a[1]).map(([cat, sum]) =>
                        `<span class="card-category-summary cat-${slug(cat)}" style="margin:2px 4px 2px 0;">${cat}: ${sum.toLocaleString()}원</span>`
                    ).join('')}
                </div>
            </div>
            <div style="flex:1;overflow-y:auto;border:1px solid #e5e7eb;border-radius:6px;">
                <table class="data-table" style="font-size:12px;margin:0;">
                    <thead style="position:sticky;top:0;background:#f9fafb;z-index:1;">
                        <tr>
                            <th style="width:90px;">사용날짜</th>
                            <th style="width:140px;">카테고리</th>
                            <th style="width:160px;">거래처</th>
                            <th>메모 (직접 입력)</th>
                            <th style="width:110px;">금액</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${txs.map((t, idx) => `<tr>
                            <td>${t.useDate}</td>
                            <td>
                                <select class="bulk-cat-select" data-idx="${idx}" style="padding:3px 6px;font-size:11px;border:1px solid #d1d5db;border-radius:4px;">
                                    ${EXPENSE_CATEGORIES.map(c => `<option value="${c.name}" ${c.name === t.category ? 'selected' : ''}>${c.name}</option>`).join('')}
                                </select>
                            </td>
                            <td>${escapeHtml(t.note)}</td>
                            <td>
                                <input type="text" class="bulk-memo-input" data-idx="${idx}"
                                    value="${escapeHtml(t.purpose || '')}"
                                    placeholder="예: 5월 효돈 정산 / 사무용품 구입 등"
                                    style="width:100%;padding:3px 6px;font-size:12px;border:1px solid #d1d5db;border-radius:4px;">
                            </td>
                            <td style="text-align:right;font-weight:600;">${t.amount.toLocaleString()}</td>
                        </tr>`).join('')}
                    </tbody>
                </table>
            </div>
            <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:16px;">
                <button class="btn-outline" onclick="this.closest('.modal-overlay').remove()">취소</button>
                <button class="btn-primary" id="bulk-expense-confirm">${txs.length}건 등록</button>
            </div>
        </div>
    `;

    // 카테고리 변경 이벤트
    overlay.querySelectorAll('.bulk-cat-select').forEach(sel => {
        sel.addEventListener('change', () => {
            const idx = Number(sel.dataset.idx);
            txs[idx].category = sel.value;
            txs[idx].detail = (EXPENSE_CATEGORIES.find(c => c.name === sel.value) || {}).detail || '';
        });
    });

    // 메모(=지출 목적) 직접 입력 이벤트 — purpose 필드를 사용자 입력으로 덮어씀
    overlay.querySelectorAll('.bulk-memo-input').forEach(inp => {
        inp.addEventListener('input', () => {
            const idx = Number(inp.dataset.idx);
            txs[idx].purpose = inp.value;
        });
    });

    overlay.querySelector('#bulk-expense-confirm').addEventListener('click', async () => {
        const btn = overlay.querySelector('#bulk-expense-confirm');
        btn.disabled = true;
        btn.textContent = '등록 중...';
        try {
            const result = await api('/api/expense-reports/bulk', 'POST', { transactions: txs });
            const skippedTxt = (result.skipped > 0) ? `\n중복 스킵: ${result.skipped}건` : '';
            akmAlert(`등록 완료\n성공: ${result.inserted}건${skippedTxt}\n실패: ${result.failed}건`);
            overlay.remove();
            // 현재 활성 탭에 맞춰 새로고침. 조회/이력 탭에서 호출한 경우 history 갱신.
            const activeTab = document.querySelector('[data-expense-tab].active')?.dataset.expenseTab;
            if (activeTab === 'history') {
                renderExpenseHistoryList().catch(console.error);
            } else {
                renderExpenseMyList().catch(console.error);
                switchExpenseTab('my');
            }
        } catch (err) {
            akmAlert('등록 실패: ' + err.message);
            btn.disabled = false;
            btn.textContent = `${txs.length}건 등록`;
        }
    });

    overlay.addEventListener('click', (e) => { if (e.target === overlay) overlay.remove(); });
    document.body.appendChild(overlay);
}

// 내 신청 목록
async function renderExpenseMyList() {
    try {
        const data = await api('/api/expense-reports/my');
        const tbody = document.getElementById('expense-my-list');
        if (data.length === 0) {
            tbody.innerHTML = '<tr class="empty-row"><td colspan="5">신청 내역이 없습니다.</td></tr>';
            return;
        }
        tbody.innerHTML = data.map(d => `<tr>
            <td>${d.title}</td>
            <td>${Number(d.total_amount).toLocaleString()} 원</td>
            <td>${akmDate(d.created_at)}</td>
            <td>${getExpenseStatusBadge(d.status)}</td>
            <td><button class="btn-view" onclick="viewExpenseDetail(${d.id})">상세</button>${d.status === 'pending' ? ` <button class="btn-outline expense-edit-btn" onclick="editExpense(${d.id})" style="margin-left:4px;padding:4px 10px;font-size:12px;">✏️ 수정</button>` : ''}${d.status !== 'approved' ? ` <button class="btn-danger expense-del-btn" onclick="deleteExpense(${d.id})" style="margin-left:4px;padding:4px 10px;font-size:12px;">삭제</button>` : ''}</td>
        </tr>`).join('');
    } catch (err) { console.error('내 신청 목록 로드 오류:', err); }
}

// 결재 대기 목록
async function renderExpensePendingList() {
    try {
        const data = await api('/api/expense-reports/pending');
        const tbody = document.getElementById('expense-pending-list');
        // #423(대표 9/2): 체크박스 일괄 승인 — 이력 탭(expense-history-batch-approve)과 동일 패턴.
        //   /pending은 서버가 "지금 이 사용자가 결재할 차례인 건"만 주므로 전 행 체크 가능(권한은 승인 API가 재검증).
        const batchBtn = document.getElementById('expense-pending-batch-approve');
        const checkAll = document.getElementById('expense-pending-check-all');
        const delBtn = document.getElementById('expense-pending-batch-delete');   // #493 선택 삭제(대표만)
        if (data.length === 0) {
            tbody.innerHTML = '<tr class="empty-row"><td colspan="7">결재 대기 건이 없습니다.</td></tr>';
            if (batchBtn) batchBtn.style.display = 'none';
            if (checkAll) checkAll.style.display = 'none';
            if (delBtn) delBtn.style.display = 'none';
            return;
        }
        if (delBtn) delBtn.style.display = currentUser.position === '대표' ? '' : 'none';
        tbody.innerHTML = data.map(d => `<tr>
            <td style="text-align:center;"><input type="checkbox" class="expense-pending-check" value="${d.id}"></td>
            <td>${d.title}</td>
            <td>${d.applicant_position} ${d.applicant_name}</td>
            <td>${Number(d.total_amount).toLocaleString()} 원</td>
            <td>${akmDate(d.created_at)}</td>
            <td>${getExpenseStatusBadge(d.status)}</td>
            <td>
                <button class="btn-view" onclick="viewExpenseDetail(${d.id})" style="margin-right:4px;">상세</button>
                <button class="btn-primary" onclick="approveExpense(${d.id})" style="padding:4px 12px;font-size:12px;margin-right:4px;">승인</button>
                <button class="btn-danger" onclick="rejectExpense(${d.id})">반려</button>
            </td>
        </tr>`).join('');
        if (batchBtn) batchBtn.style.display = '';
        if (checkAll) {
            checkAll.style.display = '';
            checkAll.checked = false;
            checkAll.onchange = () => {
                tbody.querySelectorAll('.expense-pending-check').forEach(cb => { cb.checked = checkAll.checked; });
            };
        }
    } catch (err) { console.error('결재 대기 목록 로드 오류:', err); }
}

// #423: 결재 대기 탭 선택 일괄 승인 — 이력 탭 핸들러와 동일 방식(건별 순차 승인·실패 건 개별 보고)
document.getElementById('expense-pending-batch-approve')?.addEventListener('click', async () => {
    const checked = Array.from(document.querySelectorAll('#expense-pending-list .expense-pending-check:checked')).map(cb => Number(cb.value));
    if (checked.length === 0) { akmAlert('승인할 항목을 선택해주세요.'); return; }
    if (!confirm(`선택한 ${checked.length}건을 승인하시겠습니까?`)) return;
    let ok = 0, fail = 0;
    const errs = [];
    for (const id of checked) {
        try { await api(`/api/expense-reports/${id}/approve`, 'PUT'); ok++; }
        catch (err) { fail++; errs.push(`#${id}: ${err.message}`); }
    }
    let msg = `승인 완료: ${ok}건`;
    if (fail > 0) msg += `\n실패: ${fail}건\n${errs.slice(0, 5).join('\n')}`;
    akmAlert(msg);
    renderExpensePendingList().catch(console.error);
    renderExpenseHistoryList().catch(console.error);
});

// 전체 이력
async function renderExpenseHistoryList() {
    try {
        const filterEl = document.getElementById('expense-history-filter');
        const selectedUser = filterEl ? filterEl.value : '';
        const startDate = document.getElementById('expense-history-start')?.value || '';
        const endDate = document.getElementById('expense-history-end')?.value || '';
        const queryParams = new URLSearchParams();
        if (selectedUser) queryParams.set('applicant_id', selectedUser);
        if (startDate) queryParams.set('start_date', startDate);
        if (endDate) queryParams.set('end_date', endDate);
        const qs = queryParams.toString();
        const url = `/api/expense-reports/history${qs ? '?' + qs : ''}`;
        const data = await api(url);
        window._lastExpenseHistory = data; // 엑셀 다운로드용 캐시
        const tbody = document.getElementById('expense-history-list');
        const summaryEl = document.getElementById('expense-history-summary');
        // 합계 계산 (반려 제외하지 않음 — 전체 결과 기준)
        const totalEl = document.getElementById('expense-history-total');
        const countEl = document.getElementById('expense-history-count');
        const sum = data.reduce((s, d) => s + (Number(d.total_amount) || 0), 0);
        if (totalEl) totalEl.textContent = sum.toLocaleString() + ' 원';
        if (countEl) countEl.textContent = data.length > 0 ? `${data.length}건` : '-';

        // 검색 영역 바로 아래 합계 요약 카드 (카드내역 스타일)
        if (summaryEl) {
            if (data.length === 0) {
                summaryEl.innerHTML = '';
            } else {
                // 카테고리별 합계 (items 펼쳐서 카테고리별 누적)
                const byCategory = {};
                data.forEach(d => {
                    try {
                        const items = typeof d.items === 'string' ? JSON.parse(d.items) : (d.items || []);
                        if (items.length === 0) {
                            const cat = d.title || '기타';
                            byCategory[cat] = (byCategory[cat] || 0) + (Number(d.total_amount) || 0);
                        } else {
                            items.forEach(it => {
                                const cat = it.category || it.item || '기타';
                                byCategory[cat] = (byCategory[cat] || 0) + (Number(it.amount) || 0);
                            });
                        }
                    } catch {}
                });
                const slug = name => (name || '기타').replace(/\s+/g, '');
                const totalCard = `<span class="card-category-summary" style="background:#0066CC;color:#fff;font-size:14px;font-weight:700;">총 합계: ${sum.toLocaleString()}원 (${data.length}건)</span>`;
                const catCards = Object.entries(byCategory)
                    .sort((a, b) => b[1] - a[1])
                    .map(([cat, amt]) => `<span class="card-category-summary cat-${slug(cat)}">${cat}: ${amt.toLocaleString()}원</span>`)
                    .join('');
                summaryEl.innerHTML = totalCard + catCards;
            }
        }

        const isAdmin = currentUser.role === 'admin';
        const isCeo = currentUser.position === '대표';   // #493: 선택 삭제는 대표만(모든 행 체크 가능)
        const delBtnH = document.getElementById('expense-history-batch-delete');
        if (data.length === 0) {
            tbody.innerHTML = '<tr class="empty-row"><td colspan="8">지출결의서가 없습니다.</td></tr>';
            const batchBtn0 = document.getElementById('expense-history-batch-approve');
            if (batchBtn0) batchBtn0.style.display = 'none';
            const checkAll0 = document.getElementById('expense-history-check-all');
            if (checkAll0) checkAll0.style.display = 'none';
            if (delBtnH) delBtnH.style.display = 'none';
            return;
        }
        // (#493-b) 선택 삭제 버튼 표시는 아래 hasDeletable에서 결정
        const escapeHtml = (s) => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
        tbody.innerHTML = data.map(d => {
            // #493-b: 승인된 건은 삭제 불가(대표 포함) — 승인 전 건만 삭제 버튼
            const deleteBtn = (currentUser.position === '대표' && d.status !== 'approved') ? `<button class="btn-danger" onclick="deleteExpense(${d.id})" style="margin-left:4px;">삭제</button>` : '';
            const pdfBtn = d.status === 'approved' ? `<button class="btn-view" onclick="downloadExpensePDF(${d.id})" style="margin-left:4px;color:#7c3aed;border-color:#7c3aed;">PDF</button>` : '';
            // 비고: items의 note들을 합쳐서 표시 (어디에 쓰였는지 식별용)
            let noteText = '';
            try {
                const items = typeof d.items === 'string' ? JSON.parse(d.items) : (d.items || []);
                noteText = items.map(it => (it.note || '').trim()).filter(Boolean).join(', ');
            } catch {}
            const noteCell = noteText ? escapeHtml(noteText) : '<span style="color:#9ca3af;">-</span>';
            // 사용날짜 우선 (없으면 작성일 fallback)
            const useDateStr = d.use_date
                ? akmDate(d.use_date)
                : `<span style="color:#9ca3af;">${akmDate(d.created_at)}</span>`;
            // 승인 전(결재대기) 상태만 체크박스 표시 (admin만) — #493: 대표는 전 행(선택 삭제용). 승인 핸들러는 승인 가능 건만 골라 보낸다
            const approvable = d.status === 'pending' || d.status === 'manager_approved';
            const checkCell = ((isAdmin && approvable) || (isCeo && d.status !== 'approved'))   // #493-b: 승인된 건은 삭제 불가 → 체크박스 없음
                ? `<td style="text-align:center;"><input type="checkbox" class="expense-history-check" value="${d.id}" data-approvable="${approvable ? 1 : 0}"></td>`
                : '<td></td>';
            return `<tr>
                ${checkCell}
                <td>${d.title}</td>
                <td>${d.applicant_position} ${d.applicant_name}</td>
                <td>${Number(d.total_amount).toLocaleString()} 원</td>
                <td>${useDateStr}</td>
                <td style="max-width:280px;white-space:normal;word-break:break-word;font-size:13px;color:#374151;" title="${noteText ? escapeHtml(noteText) : ''}">${noteCell}</td>
                <td>${getExpenseStatusBadge(d.status)}</td>
                <td>
                    <button class="btn-view" onclick="viewExpenseDetail(${d.id})">상세</button>
                    ${pdfBtn}
                    ${deleteBtn}
                </td>
            </tr>`;
        }).join('');

        // 일괄 승인 UI: 결재대기 항목이 있고 admin일 때만 노출 (#493-b: 전체선택·선택 삭제는 대표 + 승인 전 행이 있을 때 — 선택 삭제용)
        const hasApprovable = isAdmin && data.some(d => d.status === 'pending' || d.status === 'manager_approved');
        const hasDeletable = isCeo && data.some(d => d.status !== 'approved');
        const batchBtn = document.getElementById('expense-history-batch-approve');
        const checkAll = document.getElementById('expense-history-check-all');
        if (batchBtn) batchBtn.style.display = hasApprovable ? '' : 'none';
        if (delBtnH) delBtnH.style.display = hasDeletable ? '' : 'none';
        if (checkAll) {
            checkAll.style.display = (hasApprovable || hasDeletable) ? '' : 'none';
            checkAll.checked = false;
            checkAll.onchange = () => {
                tbody.querySelectorAll('.expense-history-check').forEach(cb => { cb.checked = checkAll.checked; });
            };
        }
    } catch (err) { console.error('전체 이력 로드 오류:', err); }
}

// 선택 일괄 승인
document.getElementById('expense-history-batch-approve')?.addEventListener('click', async () => {
    // #493: 대표는 승인된 행도 체크할 수 있으므로(선택 삭제) 승인 대상은 결재 대기 행만
    const checked = Array.from(document.querySelectorAll('#expense-history-list .expense-history-check:checked')).filter(cb => cb.dataset.approvable !== '0').map(cb => Number(cb.value));
    if (checked.length === 0) { akmAlert('승인할 항목을 선택해주세요.'); return; }
    if (!confirm(`선택한 ${checked.length}건을 승인하시겠습니까?`)) return;
    let ok = 0, fail = 0;
    const errs = [];
    for (const id of checked) {
        try { await api(`/api/expense-reports/${id}/approve`, 'PUT'); ok++; }
        catch (err) { fail++; errs.push(`#${id}: ${err.message}`); }
    }
    let msg = `승인 완료: ${ok}건`;
    if (fail > 0) msg += `\n실패: ${fail}건\n${errs.slice(0, 5).join('\n')}`;
    akmAlert(msg);
    renderExpenseHistoryList().catch(console.error);
    renderExpensePendingList().catch(console.error);
});

// 직원 필터 로드
async function loadExpenseUserFilter() {
    try {
        const users = await api('/api/users/names');
        const filterEl = document.getElementById('expense-history-filter');
        if (!filterEl) return;
        const current = filterEl.value;
        filterEl.innerHTML = '<option value="">전체</option>' + users.map(u => `<option value="${u.id}">${u.position ? u.position + ' ' : ''}${u.name}</option>`).join('');
        if (current) filterEl.value = current;
    } catch (err) { console.error('직원 필터 로드 오류:', err); }
}

document.getElementById('expense-history-search')?.addEventListener('click', () => {
    renderExpenseHistoryList().catch(console.error);
});

// 지출결의서 조회 결과 엑셀 일괄 다운로드 (세무사 검토용)
document.getElementById('expense-history-download')?.addEventListener('click', () => {
    const data = window._lastExpenseHistory || [];
    if (data.length === 0) { akmAlert('다운로드할 데이터가 없습니다. 먼저 검색을 실행해주세요.'); return; }

    const fmt = v => v ? new Date(v).toISOString().slice(0, 10) : '';
    const statusLabel = s => ({pending:'대기중', manager_approved:'1차 승인', approved:'최종 승인', rejected:'반려'}[s] || s);

    // 헤더
    const rows = [['사용날짜', '작성일', '신청자', '항목', '세부내용', '금액(원)', '비고', '상태']];

    let grandTotal = 0;
    // 각 결의서 → items 배열을 펼쳐서 항목별 행으로
    data.forEach(d => {
        const items = (() => {
            try { return typeof d.items === 'string' ? JSON.parse(d.items) : (d.items || []); }
            catch { return []; }
        })();
        const applicant = `${d.applicant_position || ''} ${d.applicant_name || ''}`.trim();
        const useDate = fmt(d.use_date);
        const createdDate = fmt(d.created_at);
        const status = statusLabel(d.status);

        if (items.length === 0) {
            // 항목 없는 결의서도 1행
            const amount = Number(d.total_amount) || 0;
            grandTotal += amount;
            rows.push([useDate, createdDate, applicant, d.title || '', '', amount, '', status]);
        } else {
            items.forEach(it => {
                const category = it.category || it.item || '';
                const detail = it.detail || '';
                const amount = Number(it.amount) || 0;
                const note = it.note || '';
                grandTotal += amount;
                rows.push([useDate, createdDate, applicant, category, detail, amount, note, status]);
            });
        }
    });

    // 합계 행 (빈 행 제거, 바로 합계로)
    rows.push(['', '', '', '', '총 합계', grandTotal, '', `${data.length}건`]);
    const totalRowIdx = rows.length - 1;

    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet(rows);
    ws['!cols'] = [
        { wch: 12 }, { wch: 12 }, { wch: 14 }, { wch: 14 },
        { wch: 40 }, { wch: 14 }, { wch: 26 }, { wch: 12 }
    ];
    // 스타일 적용 (금액 컬럼=5, 합계 행)
    styleExcelSheet(ws, [5], [totalRowIdx]);
    XLSX.utils.book_append_sheet(wb, ws, '지출결의서');

    const start = document.getElementById('expense-history-start')?.value || '';
    const end = document.getElementById('expense-history-end')?.value || '';
    const range = (start || end) ? `${start || ''}~${end || ''}` : 'all';
    XLSX.writeFile(wb, `지출결의서_${range}.xlsx`);
});

function getExpenseStatusBadge(status) {
    const map = {
        'pending': '<span class="expense-status-badge pending">대기중</span>',
        'manager_approved': '<span class="expense-status-badge manager_approved">1차 승인</span>',
        'approved': '<span class="expense-status-badge approved">최종 승인</span>',
        'rejected': '<span class="expense-status-badge rejected">반려</span>'
    };
    return map[status] || status;
}

// 상세 보기 모달
window.viewExpenseDetail = async function(id) {
    try {
        const d = await api(`/api/expense-reports/${id}`);
        const items = typeof d.items === 'string' ? JSON.parse(d.items) : (d.items || []);

        // 결재란 + 도장 이미지 조회
        const detailSigIds = [d.applicant_id];
        if (d.manager_id) detailSigIds.push(d.manager_id);
        detailSigIds.push(d.ceo_id);
        const detailSigResults = await Promise.all(
            [...new Set(detailSigIds)].map(uid => api(`/api/users/${uid}/signature`).catch(() => ({ signatureImage: null })))
        );
        const detailSigMap = {};
        [...new Set(detailSigIds)].forEach((uid, i) => { detailSigMap[uid] = detailSigResults[i].signatureImage; });

        function stampAreaHtml(userId, status, fallbackText) {
            const sig = detailSigMap[userId];
            if (status && sig) return `<div class="stamp-area"><img src="${sig}" style="width:45px;height:45px;object-fit:contain;" alt="도장"></div>`;
            if (status) return `<div class="stamp-area approved">${fallbackText}</div>`;
            return `<div class="stamp-area">${fallbackText}</div>`;
        }

        let stampHtml = '<div class="expense-detail-approval">';
        stampHtml += `<div class="expense-stamp-box">
            <div class="stamp-label">신청자</div>
            ${stampAreaHtml(d.applicant_id, true, '신청')}
            <div class="stamp-name">${d.applicant_name}</div>
        </div>`;
        if (d.manager_id) {
            const mApproved = d.manager_status === 'approved';
            const mText = mApproved ? '승인' : (d.status === 'rejected' && d.rejected_by === d.manager_id ? '반려' : '대기');
            stampHtml += `<div class="expense-stamp-box">
                <div class="stamp-label">부장</div>
                ${stampAreaHtml(d.manager_id, mApproved, mText)}
                <div class="stamp-name">${d.manager_name || ''}</div>
            </div>`;
        }
        const cApproved = d.ceo_status === 'approved';
        const cText = cApproved ? '승인' : (d.status === 'rejected' && d.rejected_by === d.ceo_id ? '반려' : '대기');
        stampHtml += `<div class="expense-stamp-box">
            <div class="stamp-label">대표</div>
            ${stampAreaHtml(d.ceo_id, cApproved, cText)}
            <div class="stamp-name">${d.ceo_name || ''}</div>
        </div>`;
        stampHtml += '</div>';

        // 항목 테이블
        const itemRows = items.map(i => {
            const name = i.category || i.item || '';
            const detail = i.detail ? `<div style="font-size:12px;color:#6b7280;">${i.detail}</div>` : '';
            return `<tr><td>${name}${detail}</td><td style="text-align:right">${Number(i.amount).toLocaleString()} 원</td><td>${i.note || ''}</td></tr>`;
        }).join('');

        // 반려 사유
        const rejectHtml = d.status === 'rejected' ? `<div style="margin-top:12px;padding:12px;background:#fee2e2;border-radius:8px;"><strong>반려 사유:</strong> ${d.reject_reason || '(사유 없음)'}<br><small>반려자: ${d.rejected_by_name || ''}</small></div>` : '';

        // PDF 다운로드 버튼 (승인완료 + 관리자만)
        const pdfBtn = d.status === 'approved' && currentUser.role === 'admin'
            ? `<button class="btn-primary" onclick="downloadExpensePDF(${d.id})" style="margin-right:8px;">PDF 다운로드</button>`
            : '';

        // 재요청 버튼 (반려된 결의서 + 신청자 본인일 때만)
        const resubmitBtn = d.status === 'rejected' && d.applicant_id === currentUser.id
            ? `<button class="btn-primary" onclick="resubmitExpense(${d.id})" style="margin-right:8px;background:#0066CC;border-color:#0066CC;">🔄 재요청</button>`
            : '';
        // #493: 승인 전(결재 대기) + 신청자 본인 또는 대표 → 수정 · #493-b: 승인 전이면 삭제도(승인된 건은 누구도 삭제 불가)
        const mine = d.applicant_id === currentUser.id || currentUser.position === '대표';
        const editBtn = d.status === 'pending' && mine
            ? `<button class="btn-outline expense-edit-btn" onclick="editExpense(${d.id})" style="margin-right:8px;">✏️ 수정</button>`
            : '';
        const delBtn = d.status !== 'approved' && mine
            ? `<button class="btn-danger expense-del-btn" onclick="deleteExpense(${d.id})" style="margin-right:8px;">삭제</button>`
            : '';

        const overlay = document.createElement('div');
        overlay.className = 'modal-overlay';
        overlay.innerHTML = `
            <div class="modal" style="max-width:560px;">
                <button class="modal-close" onclick="this.closest('.modal-overlay').remove()">×</button>
                <h3 style="text-align:center;margin-bottom:8px;">지출결의서</h3>
                ${stampHtml}
                <div style="margin-bottom:8px;"><strong>제목:</strong> ${d.title}</div>
                <div style="margin-bottom:8px;"><strong>작성일:</strong> ${akmDate(d.created_at)}</div>
                <div style="margin-bottom:8px;"><strong>사용날짜:</strong> ${d.use_date ? akmDate(d.use_date) : '-'}</div>
                <div style="margin-bottom:12px;"><strong>지출목적:</strong> ${d.purpose || '-'}</div>
                <table class="data-table">
                    <thead><tr><th>항목</th><th style="text-align:right">금액(원)</th><th>비고</th></tr></thead>
                    <tbody>${itemRows}</tbody>
                    <tfoot><tr><td><strong>합계</strong></td><td style="text-align:right"><strong>${Number(d.total_amount).toLocaleString()} 원</strong></td><td></td></tr></tfoot>
                </table>
                ${rejectHtml}
                <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:16px;">
                    ${pdfBtn}
                    ${resubmitBtn}
                    ${editBtn}
                    ${delBtn}
                    <button class="btn-outline" onclick="this.closest('.modal-overlay').remove()">닫기</button>
                </div>
            </div>
        `;
        overlay.addEventListener('click', (e) => { if (e.target === overlay) overlay.remove(); });
        document.body.appendChild(overlay);
    } catch (err) { akmAlert('상세 조회 실패: ' + err.message); }
};

// 재요청 (반려된 결의서를 다시 결재대기로 — 신청자 본인만)
window.resubmitExpense = async function(id) {
    if (!confirm('이 지출결의서를 다시 결재 요청하시겠습니까?\n반려 사유는 초기화되며 결재라인이 처음부터 다시 진행됩니다.')) return;
    try {
        await api(`/api/expense-reports/${id}/resubmit`, 'PUT');
        akmAlert('재요청 완료');
        document.querySelectorAll('.modal-overlay').forEach(m => m.remove());
        renderExpenseMyList().catch(console.error);
        renderExpenseHistoryList().catch(console.error);
    } catch (err) { akmAlert('재요청 실패: ' + err.message); }
};

// 승인
window.approveExpense = async function(id) {
    if (!confirm('이 지출결의서를 승인하시겠습니까?')) return;
    try {
        await api(`/api/expense-reports/${id}/approve`, 'PUT');
        akmAlert('승인 완료');
        renderExpensePendingList().catch(console.error);
        renderExpenseHistoryList().catch(console.error);
    } catch (err) { akmAlert('승인 실패: ' + err.message); }
};

// 반려
window.rejectExpense = async function(id) {
    const reason = await akmPrompt('반려 사유를 입력해주세요');
    if (reason === null) return;
    try {
        await api(`/api/expense-reports/${id}/reject`, 'PUT', { reason });
        akmAlert('반려 완료');
        renderExpensePendingList().catch(console.error);
        renderExpenseHistoryList().catch(console.error);
    } catch (err) { akmAlert('반려 실패: ' + err.message); }
};

// 삭제 (대표만)
window.deleteExpense = async function(id) {
    if (!confirm('이 지출결의서를 삭제하시겠습니까? 이 작업은 되돌릴 수 없습니다.')) return;
    try {
        await api(`/api/expense-reports/${id}`, 'DELETE');
        akmAlert('삭제 완료');
        document.querySelector('.modal-overlay')?.remove();
        renderExpenseHistoryList().catch(console.error);
        renderExpenseMyList().catch(console.error);
        renderExpensePendingList().catch(console.error);
    } catch (err) { akmAlert('삭제 실패: ' + err.message); }
};

// PDF 다운로드
window.downloadExpensePDF = async function(id) {
    try {
        const d = await api(`/api/expense-reports/${id}`);
        const items = typeof d.items === 'string' ? JSON.parse(d.items) : (d.items || []);

        // 결재란 데이터 + 도장 이미지 조회
        const stamps = [];
        const sigIds = [d.applicant_id];
        stamps.push({ label: '신청자', name: d.applicant_name, status: '신청', userId: d.applicant_id });
        if (d.manager_id) {
            stamps.push({ label: '부장', name: d.manager_name || '', status: d.manager_status === 'approved' ? '승인' : '', userId: d.manager_id });
            sigIds.push(d.manager_id);
        }
        stamps.push({ label: '대표', name: d.ceo_name || '', status: d.ceo_status === 'approved' ? '승인' : '', userId: d.ceo_id });
        sigIds.push(d.ceo_id);

        // 도장 이미지 병렬 조회
        const sigResults = await Promise.all(
            [...new Set(sigIds)].map(uid => api(`/api/users/${uid}/signature`).catch(() => ({ signatureImage: null })))
        );
        const sigMap = {};
        [...new Set(sigIds)].forEach((uid, i) => { sigMap[uid] = sigResults[i].signatureImage; });

        // 항목 행 HTML
        const itemRows = items.map(i => {
            const name = i.category || i.item || '';
            const detail = i.detail ? `<div style="font-size:11px;color:#6b7280;">${i.detail}</div>` : '';
            return `<tr><td style="padding:8px 12px;border:1px solid #000;text-align:left;">${name}${detail}</td>` +
                `<td style="padding:8px 12px;border:1px solid #000;text-align:right;">${Number(i.amount).toLocaleString()}</td>` +
                `<td style="padding:8px 12px;border:1px solid #000;text-align:left;">${i.note || ''}</td></tr>`;
        }).join('');

        // 결재란 HTML (도장 이미지 있으면 이미지, 없으면 텍스트)
        const stampHtml = stamps.map(s => {
            const sig = sigMap[s.userId];
            let stampContent;
            if (s.status && sig) {
                stampContent = `<img src="${sig}" style="width:50px;height:50px;object-fit:contain;" alt="도장">`;
            } else if (s.status) {
                stampContent = `<span style="font-size:16px;font-weight:bold;color:#dc2626;">${s.status}</span>`;
            } else {
                stampContent = '';
            }
            return `<td style="width:90px;border:1px solid #000;padding:0;text-align:center;vertical-align:top;">` +
                `<div style="background:#f3f4f6;padding:4px;font-size:12px;font-weight:bold;border-bottom:1px solid #000;">${s.label}</div>` +
                `<div style="height:55px;display:flex;align-items:center;justify-content:center;">${stampContent}</div>` +
                `<div style="padding:4px;font-size:12px;border-top:1px solid #000;background:#f9fafb;">${s.name}</div></td>`;
        }).join('');

        // 숨겨진 HTML 요소 생성
        const container = document.createElement('div');
        container.style.cssText = 'position:fixed;left:-9999px;top:0;width:794px;background:#fff;padding:40px;box-sizing:border-box;font-family:"Malgun Gothic","맑은 고딕","Apple SD Gothic Neo",sans-serif;';
        container.innerHTML = `
            <div style="border:2px solid #000;padding:30px;min-height:1050px;position:relative;">
                <h1 style="text-align:center;font-size:26px;letter-spacing:12px;margin:0 0 20px 0;">지출결의서</h1>
                <table style="border-collapse:collapse;margin-left:auto;margin-bottom:24px;">
                    <tr>${stampHtml}</tr>
                </table>
                <table style="width:100%;border-collapse:collapse;margin-bottom:20px;">
                    <tr><td style="padding:8px 0;font-weight:bold;width:80px;">제목</td><td style="padding:8px 0;">${d.title}</td></tr>
                    <tr><td style="padding:8px 0;font-weight:bold;">사용날짜</td><td style="padding:8px 0;">${new Date(d.use_date || d.created_at).toLocaleDateString()}</td></tr>
                    <tr><td style="padding:8px 0;font-weight:bold;">지출목적</td><td style="padding:8px 0;">${d.purpose || '-'}</td></tr>
                </table>
                <table style="width:100%;border-collapse:collapse;">
                    <thead>
                        <tr style="background:#f3f4f6;">
                            <th style="padding:8px 12px;border:1px solid #000;text-align:center;width:40%;">항목</th>
                            <th style="padding:8px 12px;border:1px solid #000;text-align:center;width:30%;">금액(원)</th>
                            <th style="padding:8px 12px;border:1px solid #000;text-align:center;width:30%;">비고</th>
                        </tr>
                    </thead>
                    <tbody>${itemRows}</tbody>
                    <tfoot>
                        <tr style="background:#f9fafb;">
                            <td style="padding:8px 12px;border:1px solid #000;text-align:center;font-weight:bold;">합계</td>
                            <td style="padding:8px 12px;border:1px solid #000;text-align:right;font-weight:bold;">${Number(d.total_amount).toLocaleString()} 원</td>
                            <td style="padding:8px 12px;border:1px solid #000;"></td>
                        </tr>
                    </tfoot>
                </table>
                <div style="position:absolute;bottom:20px;left:0;right:0;text-align:center;color:#6b7280;font-size:14px;">제주아꼼이네 농업회사법인(주)</div>
            </div>
        `;
        document.body.appendChild(container);

        // html2canvas로 렌더링
        const canvas = await html2canvas(container, { scale: 2, useCORS: true, backgroundColor: '#ffffff' });
        document.body.removeChild(container);

        // jsPDF로 PDF 생성
        const { jsPDF } = window.jspdf;
        const pdf = new jsPDF('p', 'mm', 'a4');
        const imgData = canvas.toDataURL('image/png');
        const pdfW = 210;
        const pdfH = (canvas.height * pdfW) / canvas.width;
        pdf.addImage(imgData, 'PNG', 0, 0, pdfW, pdfH);
        pdf.save(`지출결의서_${d.title}.pdf`);
    } catch (err) { akmAlert('PDF 다운로드 실패: ' + err.message); }
};

// ============================================================
//  카드이용내역 (지출결의서 페이지 내부 탭)
// ============================================================

// 카드내역 카테고리는 지출결의서(EXPENSE_CATEGORIES)와 동일하게 사용
// 옛 카테고리 → 새 카테고리 자동 매핑 (기존 데이터 호환)
const CARD_CATEGORY_MIGRATION = {
    '식비': '복리후생비',
    '교통': '업무차 교통비',
    '접대': '업무차 접대비',
    '소모품': '소모품비'
};
function normalizeCardCategory(cat) {
    return CARD_CATEGORY_MIGRATION[cat] || cat || '기타';
}
function getCardCategoryDetail(name) {
    const c = EXPENSE_CATEGORIES.find(c => c.name === name);
    return c ? c.detail : '';
}
function categorySlug(name) {
    return (name || '기타').replace(/\s+/g, '');
}
let cardTxAll = [];

// 엑셀 시트 스타일 일괄 적용 (테두리 + 천단위 콤마 + 헤더/합계 강조)
// amountCols: 천단위 콤마 적용할 0-based 컬럼 인덱스 배열
// totalRows: 합계 행으로 강조할 0-based 행 인덱스 배열 (옵션)
function styleExcelSheet(ws, amountCols = [], totalRows = []) {
    if (!ws['!ref']) return;
    const range = XLSX.utils.decode_range(ws['!ref']);
    const border = {
        top: { style: 'thin', color: { rgb: '999999' } },
        bottom: { style: 'thin', color: { rgb: '999999' } },
        left: { style: 'thin', color: { rgb: '999999' } },
        right: { style: 'thin', color: { rgb: '999999' } }
    };
    for (let R = range.s.r; R <= range.e.r; R++) {
        for (let C = range.s.c; C <= range.e.c; C++) {
            const ref = XLSX.utils.encode_cell({ r: R, c: C });
            if (!ws[ref]) ws[ref] = { t: 's', v: '' };
            const isHeader = R === 0;
            const isTotal = totalRows.includes(R);
            const isAmount = amountCols.includes(C);
            const s = { border, alignment: { vertical: 'center', wrapText: true } };
            if (isHeader) {
                s.font = { bold: true, sz: 11 };
                s.fill = { fgColor: { rgb: 'E6F0FA' } };
                s.alignment = { horizontal: 'center', vertical: 'center' };
            } else if (isTotal) {
                s.font = { bold: true };
                s.fill = { fgColor: { rgb: 'FFF8E1' } };
            }
            if (isAmount && !isHeader) {
                s.numFmt = '#,##0';
                s.alignment = { ...s.alignment, horizontal: 'right' };
                // 숫자 셀로 명시
                if (typeof ws[ref].v === 'number') ws[ref].t = 'n';
            }
            ws[ref].s = s;
        }
    }
}

function initCardTransactionsTab() {
    if (!currentUser) return;
    const isAccountant = currentUser.role === 'accountant';

    // 세무사: 업로드/수정/삭제 버튼 숨김
    const actionsEl = document.getElementById('card-bank-actions');
    const readonlyBadge = document.getElementById('card-readonly-badge');
    if (isAccountant) {
        if (actionsEl) {
            // 다운로드 버튼만 남김
            const uploadBtn = document.getElementById('card-upload-btn');
            if (uploadBtn) uploadBtn.style.display = 'none';
        }
        if (readonlyBadge) readonlyBadge.style.display = '';
    } else {
        const uploadBtn = document.getElementById('card-upload-btn');
        if (uploadBtn) uploadBtn.style.display = '';
        if (readonlyBadge) readonlyBadge.style.display = 'none';
    }

    // 기본값: 이번 달 1일 ~ 오늘
    const startEl = document.getElementById('card-filter-start');
    const endEl = document.getElementById('card-filter-end');
    if (startEl && !startEl.value) {
        const now = new Date();
        const ymd = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        startEl.value = ymd(new Date(now.getFullYear(), now.getMonth(), 1));
        endEl.value = ymd(now);
    }

    loadCardTransactions().catch(console.error);
}

async function loadCardTransactions() {
    try {
        const start = document.getElementById('card-filter-start').value;
        const end = document.getElementById('card-filter-end').value;
        const params = [];
        if (start) params.push(`start_date=${start}`);
        if (end) params.push(`end_date=${end}`);
        const qs = params.length ? '?' + params.join('&') : '';
        cardTxAll = await api('/api/card-transactions' + qs);
        renderCardTransactions();
    } catch (err) {
        console.error('카드내역 로드 실패:', err);
        document.getElementById('card-tx-list').innerHTML =
            `<tr class="empty-row"><td colspan="7">불러오기 실패: ${err.message}</td></tr>`;
    }
}

function renderCardTransactions() {
    const tbody = document.getElementById('card-tx-list');
    const isAccountant = currentUser.role === 'accountant';

    if (cardTxAll.length === 0) {
        tbody.innerHTML = '<tr class="empty-row"><td colspan="7">카드 이용내역이 없습니다.</td></tr>';
        document.getElementById('card-tx-total').textContent = '0 원';
        document.getElementById('card-tx-count').textContent = '-';
        document.getElementById('card-bank-summary').innerHTML = '';
        return;
    }

    let total = 0;
    const byCategory = {};
    tbody.innerHTML = cardTxAll.map(tx => {
        const amount = Number(tx.amount) || 0;
        total += amount;
        const catName = normalizeCardCategory(tx.category);
        byCategory[catName] = (byCategory[catName] || 0) + amount;
        const catDetail = getCardCategoryDetail(catName);
        const catSlug = categorySlug(catName);
        const dateStr = (tx.transaction_date || '').toString().split('T')[0];
        const categoryOptions = EXPENSE_CATEGORIES.map(c =>
            `<option value="${c.name}" ${c.name === catName ? 'selected' : ''}>${c.name}</option>`
        ).join('');

        const categoryCell = isAccountant
            ? `<div class="card-category-cell">
                 <span class="card-category-badge cat-${catSlug}">${catName}</span>
                 ${catDetail ? `<div class="card-tx-cat-detail">${escapeHtml(catDetail)}</div>` : ''}
               </div>`
            : `<div class="card-category-cell">
                 <select class="card-tx-category" data-id="${tx.id}">${categoryOptions}</select>
                 <div class="card-tx-cat-detail">${escapeHtml(catDetail)}</div>
               </div>`;

        const memoCell = isAccountant
            ? `<span>${escapeHtml(tx.memo || '')}</span>`
            : `<input type="text" class="card-tx-memo" data-id="${tx.id}" value="${escapeHtml(tx.memo || '')}" placeholder="메모">`;

        const processed = !!tx.is_processed;
        const statusCell = isAccountant
            ? `<span class="card-status-badge ${processed ? 'status-done' : 'status-todo'}">${processed ? '입력' : '미입력'}</span>`
            : `<button class="card-status-btn ${processed ? 'status-done' : 'status-todo'}" onclick="toggleCardProcessed(${tx.id}, ${!processed})">${processed ? '입력' : '미입력'}</button>`;

        const actionCell = isAccountant
            ? ''
            : `<button class="btn-icon-delete" onclick="deleteCardTransaction(${tx.id})" title="삭제">🗑</button>`;

        return `<tr>
            <td>${dateStr}</td>
            <td>${escapeHtml(tx.merchant_name)}</td>
            <td style="text-align:right;font-weight:600;">${amount.toLocaleString()}</td>
            <td>${categoryCell}</td>
            <td>${memoCell}</td>
            <td>${statusCell}</td>
            <td class="card-action-col">${actionCell}</td>
        </tr>`;
    }).join('');

    document.getElementById('card-tx-total').textContent = total.toLocaleString() + ' 원';
    document.getElementById('card-tx-count').textContent = `${cardTxAll.length}건`;

    // 카테고리별 소계
    const summaryEl = document.getElementById('card-bank-summary');
    summaryEl.innerHTML = Object.entries(byCategory)
        .sort((a, b) => b[1] - a[1])
        .map(([cat, sum]) => `<span class="card-category-summary cat-${categorySlug(cat)}">${cat}: ${sum.toLocaleString()}원</span>`)
        .join('');

    // 이벤트 바인딩 (수정 가능 모드만)
    if (!isAccountant) {
        tbody.querySelectorAll('.card-tx-category').forEach(sel => {
            sel.addEventListener('change', async () => {
                const newCat = sel.value;
                // 세부내용 즉시 반영
                const detailEl = sel.closest('.card-category-cell')?.querySelector('.card-tx-cat-detail');
                if (detailEl) detailEl.textContent = getCardCategoryDetail(newCat);
                try {
                    await api(`/api/card-transactions/${sel.dataset.id}`, 'PUT', { category: newCat });
                    const tx = cardTxAll.find(t => t.id === Number(sel.dataset.id));
                    if (tx) tx.category = newCat;
                    renderCardTransactions(); // 소계 갱신용 전체 재렌더
                } catch (err) { akmAlert('수정 실패: ' + err.message); }
            });
        });
        tbody.querySelectorAll('.card-tx-memo').forEach(input => {
            input.addEventListener('blur', async () => {
                try {
                    await api(`/api/card-transactions/${input.dataset.id}`, 'PUT', { memo: input.value });
                    const tx = cardTxAll.find(t => t.id === Number(input.dataset.id));
                    if (tx) tx.memo = input.value;
                } catch (err) { akmAlert('메모 저장 실패: ' + err.message); }
            });
        });
    }
}

function escapeHtml(s) {
    return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// 필터 이벤트
document.getElementById('card-filter-apply')?.addEventListener('click', () => loadCardTransactions());
document.getElementById('card-filter-reset')?.addEventListener('click', () => {
    document.getElementById('card-filter-start').value = '';
    document.getElementById('card-filter-end').value = '';
    loadCardTransactions();
});

// 업로드
document.getElementById('card-upload-btn')?.addEventListener('click', () => {
    document.getElementById('card-upload-file').click();
});
document.getElementById('card-upload-file')?.addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
        const transactions = await parseCardFile(file);
        if (transactions.length === 0) { akmAlert('파일에서 유효한 카드내역을 찾을 수 없습니다.'); return; }
        if (!confirm(`${transactions.length}건을 업로드하시겠습니까?\n(같은 날짜+가맹점+금액은 자동 스킵)`)) return;
        const result = await api('/api/card-transactions/bulk', 'POST', { transactions });
        akmAlert(`업로드 완료\n신규: ${result.inserted}건 / 중복 스킵: ${result.skipped}건`);
        loadCardTransactions();
    } catch (err) {
        akmAlert('업로드 실패: ' + err.message);
    } finally {
        e.target.value = '';
    }
});

async function parseCardFile(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = (ev) => {
            try {
                const data = new Uint8Array(ev.target.result);
                const workbook = XLSX.read(data, { type: 'array', cellDates: true });
                const sheet = workbook.Sheets[workbook.SheetNames[0]];
                const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '', raw: false });
                if (rows.length === 0) return resolve([]);
                // 헤더 인식: 날짜/가맹점/금액 키워드 찾기 (최대 30행까지 스캔)
                let headerIdx = -1, dateCol = -1, merchantCol = -1, amountCol = -1;
                // 금액 키워드는 "합계"가 들어간 셀(요약행)은 제외
                const isAmountHeader = c => /(금액|amount)/i.test(c) && !/합계|총액|total/i.test(c);
                for (let i = 0; i < Math.min(rows.length, 30); i++) {
                    const r = rows[i].map(c => String(c).trim());
                    const di = r.findIndex(c => /(사용일|이용일|거래일|승인일|날짜|일자|date)/i.test(c));
                    const mi = r.findIndex(c => /(가맹점|상호|merchant|store)/i.test(c));
                    const ai = r.findIndex(c => isAmountHeader(c));
                    if (di >= 0 && mi >= 0 && ai >= 0) {
                        headerIdx = i; dateCol = di; merchantCol = mi; amountCol = ai;
                        break;
                    }
                }
                if (headerIdx < 0) {
                    // 기본 가정: 0=날짜, 1=가맹점, 2=금액
                    headerIdx = -1; dateCol = 0; merchantCol = 1; amountCol = 2;
                }
                const transactions = [];
                for (let i = headerIdx + 1; i < rows.length; i++) {
                    const r = rows[i];
                    const dateRaw = r[dateCol];
                    const merchant = String(r[merchantCol] || '').trim();
                    let amountRaw = r[amountCol];
                    if (!dateRaw || !merchant) continue;
                    // 금액 파싱: 쉼표/공백/원 제거
                    const amount = Number(String(amountRaw).replace(/[^\d.-]/g, '')) || 0;
                    if (amount === 0) continue;
                    // 날짜 파싱
                    let dateStr;
                    if (dateRaw instanceof Date) {
                        dateStr = `${dateRaw.getFullYear()}-${String(dateRaw.getMonth() + 1).padStart(2, '0')}-${String(dateRaw.getDate()).padStart(2, '0')}`;
                    } else {
                        const s = String(dateRaw).trim().replace(/\./g, '-').replace(/\//g, '-');
                        const m = s.match(/(\d{4})-?(\d{1,2})-?(\d{1,2})/);
                        if (!m) continue;
                        dateStr = `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
                    }
                    transactions.push({ transaction_date: dateStr, merchant_name: merchant, amount });
                }
                resolve(transactions);
            } catch (err) { reject(err); }
        };
        reader.onerror = () => reject(new Error('파일 읽기 실패'));
        reader.readAsArrayBuffer(file);
    });
}

// 엑셀 다운로드
document.getElementById('card-download-btn')?.addEventListener('click', () => {
    if (cardTxAll.length === 0) { akmAlert('다운로드할 데이터가 없습니다.'); return; }
    const rows = [['날짜', '가맹점명', '금액', '카테고리', '세부내용', '메모', '처리상태']];
    let cardTotal = 0;
    cardTxAll.forEach(tx => {
        const dateStr = (tx.transaction_date || '').toString().split('T')[0];
        const catName = normalizeCardCategory(tx.category);
        const amt = Number(tx.amount) || 0;
        cardTotal += amt;
        rows.push([
            dateStr,
            tx.merchant_name,
            amt,
            catName,
            getCardCategoryDetail(catName),
            tx.memo || '',
            tx.is_processed ? '입력' : '미입력'
        ]);
    });
    // 합계 행
    rows.push(['', '총 합계', cardTotal, '', '', `${cardTxAll.length}건`, '']);
    const totalRowIdx = rows.length - 1;
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet(rows);
    ws['!cols'] = [{ wch: 12 }, { wch: 30 }, { wch: 14 }, { wch: 14 }, { wch: 40 }, { wch: 30 }, { wch: 10 }];
    // 스타일 적용 (금액 컬럼=2, 합계 행)
    styleExcelSheet(ws, [2], [totalRowIdx]);
    XLSX.utils.book_append_sheet(wb, ws, '카드이용내역');
    const start = document.getElementById('card-filter-start').value;
    const end = document.getElementById('card-filter-end').value;
    const range = (start || end) ? `${start || ''}~${end || ''}` : 'all';
    XLSX.writeFile(wb, `카드이용내역_${range}.xlsx`);
});

// 삭제
window.deleteCardTransaction = async function(id) {
    if (!confirm('이 카드내역을 삭제하시겠습니까?')) return;
    try {
        await api(`/api/card-transactions/${id}`, 'DELETE');
        loadCardTransactions();
    } catch (err) { akmAlert('삭제 실패: ' + err.message); }
};

// 처리상태 토글 (미입력 ↔ 입력) - 같은 행의 메모도 함께 저장
window.toggleCardProcessed = async function(id, nextValue) {
    try {
        const payload = { is_processed: nextValue };
        // 같은 행의 메모 input 현재값도 같이 전송 (blur보다 click이 먼저 발생해 메모 유실 방지)
        const memoInput = document.querySelector(`.card-tx-memo[data-id="${id}"]`);
        if (memoInput) payload.memo = memoInput.value;
        await api(`/api/card-transactions/${id}`, 'PUT', payload);
        const tx = cardTxAll.find(t => t.id === id);
        if (tx) {
            tx.is_processed = nextValue;
            if (memoInput) tx.memo = memoInput.value;
        }
        renderCardTransactions();
    } catch (err) { akmAlert('상태 변경 실패: ' + err.message); }
};

// ============================================================
//  정산관리/정산현황 탭 전환
// ============================================================
document.querySelectorAll('.settlement-tab').forEach(tab => {
    tab.addEventListener('click', () => {
        /* 🔴 #394(대표 실물 8/21 "정산관리가 가끔 빈 창"): 문의 관리 탭·서브탭이 .settlement-tab 클래스를
           스타일로 재사용하는데 data-tab이 없다 — 이 핸들러가 정산 본문 active를 전부 꺼놓고(아래 두 줄)
           아무것도 다시 켜지 못해, 다음 정산관리 진입이 빈 화면이 됐다(#179는 TypeError만 막았던 것).
           data-tab 없는 버튼은 정산 탭이 아니므로 여기서 끝낸다(각자의 onclick이 전담). */
        if (!tab.dataset.tab) return;
        document.querySelectorAll('.settlement-tab[data-tab]').forEach(t => t.classList.remove('active'));   // #678: 정산 탭만(종전에는 문의 관리 탭·서브탭의 켜짐 표시까지 꺼져 그 메뉴에 가면 어느 탭인지 안 보였다)
        document.querySelectorAll('.settlement-tab-content').forEach(c => c.classList.remove('active'));
        tab.classList.add('active');
        document.getElementById(tab.dataset.tab)?.classList.add('active');
        // 정산현황 탭 처음 열 때 초기화
        if (tab.dataset.tab === 'settlement-invoice' && window.siOpen) window.siOpen();   // #814 계산서 발행현황(처음 열 때 불러옴)
        if (tab.dataset.tab === 'settlement-status' && !window._ssInitialized) {
            ssInit();
            window._ssInitialized = true;
        }
    });
});

// ============================================================
//  정산현황 (Settlement Status) - 서버 DB 기반
//  모든 함수/변수명은 ss 접두사로 충돌 방지
// ============================================================

function ssBlank() {
    return {
        settlement_scheduled: 0, unsettled: 0, current_cash: 0,
        ad_naver: 0, ad_gfa: 0,
        card_fee: 0, corp_card: 0,
        hyodong: 0, daesong: 0, aewol: 0, delivery: 0,
        coupang_unpaid: 0, selfmall_unpaid: 0,
        memo: ''
    };
}

function ssCompute(r) {
    const n = k => ssToNum(r[k]);
    const subtotal = n('current_cash')
        + n('settlement_scheduled') + n('unsettled')
        + n('coupang_unpaid') + n('selfmall_unpaid')
        + n('ad_naver') + n('ad_gfa')
        - n('card_fee') - n('corp_card');
    const total = subtotal - n('delivery') - n('hyodong') - n('daesong') - n('aewol');
    return { subtotal, total };
}

let ssAll = [];
let ssCur = null;
let ssCalYear = new Date().getFullYear();
let ssCalMonth = new Date().getMonth(); // 0-based

// ── #468: 네이버 정산 대조(회차별 넣은 값 ↔ 실입금) — 정산현황 값은 무접촉·표시만
let ssRecon = { rows: [], byDate: {}, today: '' };
async function ssLoadRecon() {
    try {
        const d = await api('/api/agent-office/settle-recon');
        const byDate = {};
        for (const r of (d.rows || [])) {
            // 기준 기간(발송일 범위)의 모든 날짜에 회차를 매핑 — 금·토·일 묶음 정산은 여러 날짜가 같은 회차
            let t = new Date(r.basis_start + 'T00:00:00Z').getTime(); const end = new Date(r.basis_end + 'T00:00:00Z').getTime();
            for (; t <= end; t += 86400000) byDate[new Date(t).toISOString().slice(0, 10)] = r;
        }
        ssRecon = { rows: d.rows || [], byDate, today: d.today || '' };
    } catch (_) { ssRecon = { rows: [], byDate: {}, today: '' }; }
}
async function ssRefreshRecon() {
    await ssLoadRecon();
    ssReconPaint();
}
// #1333(대표 11/30 「해당건도 표시 나게 · 왜 표시났는지 강조 · 누르면 없어지도록」): 메뉴 「!」를 띄운 회차 = 달력 칸·대조 카드·맨 위 띠로 강조 → 띠를 누르면 읽음(계정별 · 서버 저장)
//   대상·판정 = 메뉴 「!」와 같은 값(TS.d.recon) · 숫자 = 아래 대조 카드와 같은 값(새 계산 없음) · 읽어도 카드의 판정·까닭 줄은 종전 그대로
let _ssMarkKey = '', _ssMarkTry = 0, _ssReading = false;
function ssReconMark() {
    const c = TS.d && TS.d.recon; if (!c || (c.status !== 'warn' && c.status !== 'unpaid')) return null;
    const r = ssRecon.rows.find(x => x.expect_date === c.expect_date);
    return r && r.status === c.status ? r : null;
}
const ssReconKey = (r) => r ? r.expect_date + '|' + r.status : '';
function ssReconWhyHtml(r) {
    const f = (n) => { const v = Math.round(Number(n) || 0); return (v < 0 ? '−' : '') + Math.abs(v).toLocaleString(); };
    const md = (s) => s ? `${Number(String(s).slice(5, 7))}/${Number(String(s).slice(8, 10))}` : '';
    const period = r.basis_start === r.basis_end ? `${md(r.basis_start)} 발송분` : `${md(r.basis_start)}~${md(r.basis_end)} 발송분`;
    const nums = `${r.input_sum == null ? '' : `넣은 값 ${f(r.input_sum)} · `}네이버 정산 ${f(r.settle_amount)}`;
    const why = r.status === 'unpaid' ? `입금 예정일 ${md(r.expect_date)}이 지났는데 입금 완료 기록이 없어요`
        : `발주 후 취소·집화 이월 ${f(-Number(r.diff1 || 0))}원 = 허용(0.5%·10만원)을 넘었어요`;
    const head = r.status === 'unpaid' ? '미입금' : `차이 ${f(Math.abs((Number(r.settle_amount) || 0) - Number(r.input_sum)))}원 (차이 큼)`;
    return `<button type="button" class="ss-why" data-recon-read="${escapeHtml(ssReconKey(r))}"><span class="ss-why-t">${period} · ${head}</span><span class="ss-why-n">${nums}</span><span class="ss-why-d">${why}</span><span class="ss-why-go">눌러서 읽음 — 메뉴 「!」가 꺼져요</span></button>`;
}
function ssReconPaint() {   // 대조 카드 · 달력 · 맨 위 띠 한 번에
    const r = ssReconMark(); _ssMarkKey = ssReconKey(r);
    const card = document.getElementById('ss-recon-card');
    if (card && ssCur) card.outerHTML = ssReconCardHtml(ssCur);
    ssRenderCalendar();
    const wrap = document.getElementById('ss-cal-wrap'); let bar = document.getElementById('ss-why-bar');
    if (!r) { if (bar) bar.remove(); return; }
    if (!bar) { bar = document.createElement('div'); bar.id = 'ss-why-bar'; wrap.insertAdjacentElement('beforebegin', bar); }
    bar.innerHTML = ssReconWhyHtml(r);
}
function ssReconMarkRender() {   // tsRender 끝에서 — 정산현황을 연 적 있을 때만 · 바뀐 때만 다시 그림
    if (!window._ssInitialized) return;
    const c = TS.d && TS.d.recon, want = c && (c.status === 'warn' || c.status === 'unpaid'), r = ssReconMark();
    if (want && !r && Date.now() - _ssMarkTry > 60000) { _ssMarkTry = Date.now(); ssRefreshRecon().catch(() => {}); return; }   /* 화면이 들고 있는 회차가 낡음 → 한 번 다시 읽기 */
    if (ssReconKey(r) !== _ssMarkKey) ssReconPaint();
}
async function ssReconRead(v) {
    if (_ssReading) return; _ssReading = true;
    const [expect_date, status] = String(v || '').split('|');
    try {
        await api('/api/today-summary/recon-read', 'POST', { expect_date, status });
        TS.readSeq++; if (TS.d && TS.d.recon) TS.d.recon = { status: 'read' };
        tsRender();
        showToast('읽음 처리했어요 · 까닭은 달력 ⚠️ 날짜의 「네이버 정산 대조」에 남아 있어요', 'lime', 3500);
    } catch (e) { showToast('읽음 저장을 못 했어요 — 잠시 뒤 다시 눌러 주세요', 'error', 3500); }
    finally { _ssReading = false; }
}
document.addEventListener('click', e => { const b = e.target && e.target.closest ? e.target.closest('.ss-why[data-recon-read]') : null; if (b) ssReconRead(b.dataset.reconRead); });
const ssReconIcon = (st) => st === 'ok' ? '✅' : (st === 'warn' || st === 'unpaid') ? '⚠️' : st === 'no-input' ? '📝' : '';
function ssReconCardHtml(dateStr) {
    // #468-c(대표 9/24 "결과값을 제일 잘 보이게, 세부는 밑으로 · 다른 사람이 봐도 실제와의 차이인 걸 알게"):
    //   구조 = ① 「실제와의 차이」 큰 숫자 타일(총 합계 타일과 같은 인디고 타일) → ② 그 차이를 채우는 항목표(결과값 크게·세부는 작은 줄) → ③ 검산 합계.
    const r = ssRecon.byDate[dateStr];
    const f = (n) => { const v = Math.round(Number(n) || 0); return (v < 0 ? '−' : '') + Math.abs(v).toLocaleString(); };
    const fs = (n) => { const v = Math.round(Number(n) || 0); return (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toLocaleString(); };   // 부호 항상 표시
    const md = (s) => s ? `${Number(String(s).slice(5, 7))}/${Number(String(s).slice(8, 10))}` : '';
    const dow = (s) => s ? ['일', '월', '화', '수', '목', '금', '토'][new Date(s + 'T00:00:00').getDay()] : '';
    const entry = ssAll.find(e => e.date === dateStr);
    const inputHere = entry ? (Number(entry.record.settlement_scheduled) || 0) + (Number(entry.record.unsettled) || 0) : 0;
    const head = (right) => `<div class="ss-ch ss-recon-ch"><span class="ss-recon-ch-t">🛰️ 네이버 정산 대조</span>${right ? `<span class="ss-recon-head-r">${right}</span>` : ''}</div>`;
    if (!r) {
        const note = inputHere > 0
            ? `⏳ ${md(dateStr)}(${dow(dateStr)}) 발송분은 다음 영업일에 네이버 정산이 잡히면(매일 09:30) 여기서 실입금과 비교됩니다.`
            : `이 날짜에 넣은 정산예정이 없어 비교할 네이버 정산이 없습니다(발주 없는 날).`;
        return `<div class="ss-card" id="ss-recon-card">${head(inputHere > 0 ? '<span class="ss-badge ss-recon-badge wait">⏳ 입금 전</span>' : '')}<div class="ss-recon-note${inputHere > 0 ? '' : ' text-muted'}">${note}</div></div>`;
    }
    const input = r.input_sum == null ? null : Number(r.input_sum);
    const settle = Number(r.settle_amount) || 0;
    const adj = Number(r.benefit) + Number(r.return_care) + Number(r.deduction);
    const period = r.basis_start === r.basis_end ? `${md(r.basis_start)}(${dow(r.basis_start)}) 발송분` : `${md(r.basis_start)}~${md(r.basis_end)} 발송분 묶음`;
    const paid = r.complete_date ? `${md(r.complete_date)}(${dow(r.complete_date)}) 입금` : (r.expect_date < ssRecon.today ? '입금 확인 안 됨' : `${md(r.expect_date)}(${dow(r.expect_date)}) 입금 예정`);
    const badge = r.status === 'ok' ? '<span class="ss-badge ss-recon-badge ok">✅ 일치</span>'
        : r.status === 'warn' ? '<span class="ss-badge ss-recon-badge warn">⚠️ 차이 큼</span>'
        : r.status === 'unpaid' ? '<span class="ss-badge ss-recon-badge warn">⚠️ 미입금</span>'
        : '<span class="ss-badge ss-recon-badge wait">📝 미입력</span>';
    const usedInp = (r.input_dates || []).find(x => x.used) || (r.input_dates || [])[(r.input_dates || []).length - 1];
    const inputNote = usedInp && (r.input_dates || []).length > 1 ? `<br>넣은 값 = ${md(usedInp.date)} 기록(정산예정 ${f(usedInp.scheduled)} + 미정산 ${f(usedInp.unsettled)})` : '';

    // ① 큰 숫자 타일 — 실제와의 차이(실입금 − 넣은 값). 미입력이면 실입금만.
    let hero;
    if (input == null) {
        hero = `<div class="ss-sc total ss-recon-hero"><div class="ss-total-left"><div class="ss-sc-lbl">네이버 실입금</div><div class="ss-sc-sub">${period} → ${paid} · 정산현황이 비어 있어 차이를 계산하지 못했습니다</div></div>
            <div class="ss-total-right"><div class="ss-sc-val-total">${f(settle)}</div><div class="ss-sc-sub">입력·저장하면 자동으로 비교됩니다</div></div></div>`;
    } else {
        const diff = settle - input;
        const pct = input ? (100 * diff / input).toFixed(1) : '0.0';
        hero = `<div class="ss-sc total ss-recon-hero"><div class="ss-total-left"><div class="ss-sc-lbl">실제와의 차이</div><div class="ss-sc-sub">넣은 값 ${f(input)} → 실입금 ${f(settle)}</div></div>
            <div class="ss-total-right"><div class="ss-sc-val-total ${diff < 0 ? 'r' : ''}">${fs(diff)}</div><div class="ss-sc-sub">${diff === 0 ? '넣은 값 그대로 들어왔습니다' : diff < 0 ? `넣은 값보다 ${f(Math.abs(diff))}원 적게 들어옴 (${pct}%)` : `넣은 값보다 ${f(diff)}원 더 들어옴 (+${pct}%)`}</div></div></div>`;
    }

    // ② 차이를 채우는 항목표 — 결과값(오른쪽 큰 숫자) + 세부(아래 작은 줄)
    const row = (label, val, sub, opt = {}) => `<tr${opt.cls ? ` class="${opt.cls}"` : ''}><th>${label}</th><td><div class="ss-recon-val ${Number(val) < 0 ? 'ss-neg' : Number(val) > 0 ? 'ss-pos' : ''}">${opt.raw != null ? opt.raw : fs(val)}${opt.flag ? ' ' + opt.flag : ''}</div>${sub ? `<div class="ss-recon-sub">${sub}</div>` : ''}</td></tr>`;
    const rows = [];
    if (input != null) {
        const d1 = -Number(r.diff1 || 0);   // 실입금 관점 부호(넣은 값보다 적게 정산되면 마이너스)
        // #468-f: 넣은 값 해석 = none(발송분만) / other(+주문 무관 항목) / all(판매자센터 예정액 통째 = 유입·회수·조정·추가 지급 포함)
        const inc = (r.other_detail || {}).input_includes || ((r.other_detail || {}).input_includes_other ? 'other' : 'none');
        const allExtra = Number(r.other_adj || 0) + Number(r.carried_in || 0) + Number(r.reversal || 0) + adj;
        const inclTxt = inc === 'all' ? ` − 판매자센터 예정분 ${f(allExtra)}(미정산 칸에 옮겨 적은 금액)` : inc === 'other' ? ` − 네이버 추가 지급 ${f(r.other_adj)}` : '';
        rows.push(row('발주 후 취소·집화 이월', d1, `넣은 값 ${f(input)}${inclTxt} − 실제 정산 ${f(r.in_period)}(${r.in_period_count}건)${inputNote}`, { flag: r.status === 'warn' ? '⚠️' : '' }));
    }
    rows.push(row('네이버 조정 (정산예정에 없는 사후 차감)', adj, `리뷰 적립·등급 쿠폰 등 혜택 ${f(r.benefit)} · 반품안심케어 ${f(r.return_care)} · 공제 환급 ${f(r.deduction)}`));
    if (Number(r.reversal_count) > 0) rows.push(row('앞서 정산된 주문의 취소·회수', r.reversal, `${r.reversal_count}건 · 이미 들어온 돈을 이번 회차에서 되가져감`));
    if (Number(r.carried_in_count) > 0) rows.push(row('전날 집화 지연분 유입', r.carried_in, `${r.carried_in_count}건 · 전날 발송인데 집화가 늦어 이번 회차에 들어옴`));
    if (Number(r.unknown_count) > 0) rows.push(row('발송일 확인 안 되는 주문', r.unknown_amount, `${r.unknown_count}건`));
    // #468-e: 우대수수료 환급·차액·보류/해제·한도·상계 = 주문과 무관한 회차 항목(9/30 우대수수료 환급 1,572만 실측)
    const od = r.other_detail || {};
    const OTHER_LABEL = { preferential_commission: '우대수수료 환급', difference: '차액 정산', holdback: '지급 보류', limit: '한도 보류/해제', minus_charge: '마이너스 충전금 상계' };
    if (Number(r.other_adj)) rows.push(row('네이버 추가 지급·차감 (주문과 무관)', r.other_adj, Object.entries(OTHER_LABEL).filter(([k]) => Number(od[k])).map(([k, l]) => `${l} ${fs(od[k])}`).join(' · ') + (od.input_includes_other ? ' · 넣은 값에 이 금액이 포함돼 있어 ①에서 뺐습니다' : '')));
    if (Number(r.pending_out_count) > 0) rows.push(row('집화 대기 (다음 정산으로 넘어감)', 0, `이 기간 발송인데 집화 미처리 · 금액은 다음 회차에서 「유입」으로 표시`, { raw: `${r.pending_out_count}건` }));
    let sumRow = '';
    if (input != null) {
        const incK = (r.other_detail || {}).input_includes || ((r.other_detail || {}).input_includes_other ? 'other' : 'none');
        // 넣은 값에 이미 들어 있는 항목은 합계에서 다시 더하지 않는다(all = 유입·회수·조정·추가 지급 전부 포함 · other = 추가 지급만 포함)
        const explained = -Number(r.diff1 || 0) + Number(r.unknown_amount || 0)
            + (incK === 'all' ? 0 : Number(r.carried_in || 0) + Number(r.reversal || 0) + adj + (incK === 'other' ? 0 : Number(r.other_adj || 0)));   /* #468-e·f */
        const residual = Math.round((settle - input) - explained);
        if (residual !== 0) rows.push(row('기타 (분류 안 됨)', residual, '네이버 회차 총액과 건별 합의 차이'));
        sumRow = row('합계 = 실제와의 차이', settle - input, '위 항목을 모두 더한 값 · 큰 숫자와 같습니다', { cls: 'ss-tr' });
    }
    const warnNote = r.status === 'warn' ? `<div class="ss-recon-note ss-recon-neg">⚠️ 취소·이월 차이가 큽니다(허용 0.5%·10만원 초과). 발주 시트에 취소 주문이 섞였거나 집화가 다음날로 넘어갔는지 확인하세요.</div>`
        : r.status === 'unpaid' ? `<div class="ss-recon-note ss-recon-neg">⚠️ 정산 예정일이 지났는데 완료 기록이 없습니다. 스마트스토어 정산 관리에서 확인하세요.</div>` : '';
    const foot = `${warnNote}<div class="ss-recon-foot">결제 ${f(r.pay_amount)} · 수수료 ${f(r.commission)} · 실입금 = 결제 − 수수료 − 네이버 조정</div>`;
    return `<div class="ss-card" id="ss-recon-card">${head(`${period} → ${paid} ${badge}`)}
      <div class="ss-recon-body">${ssReconMark() === r ? ssReconWhyHtml(r) : ''}${hero}
        <div class="ss-recon-sub-title">차이 내역</div>
        <table class="ss-tbl ss-recon-tbl">${rows.join('')}${sumRow}</table>
        ${foot}
      </div></div>`;
}

async function ssInit() {
    try {
        await ssLoadRecon();   /* #468 */
        const data = await api('/api/settlement-status');
        ssAll = data.map(row => ({
            date: row.date.split('T')[0],
            record: {
                current_cash: Number(row.current_cash) || 0,
                settlement_scheduled: Number(row.settlement_scheduled) || 0,
                unsettled: Number(row.unsettled) || 0,
                coupang_unpaid: Number(row.coupang_unpaid) || 0,
                selfmall_unpaid: Number(row.selfmall_unpaid) || 0,
                ad_naver: Number(row.ad_naver) || 0,
                ad_gfa: Number(row.ad_gfa) || 0,
                card_fee: Number(row.card_fee) || 0,
                corp_card: Number(row.corp_card) || 0,
                hyodong: Number(row.hyodong) || 0,
                daesong: Number(row.daesong) || 0,
                aewol: Number(row.aewol) || 0,
                delivery: Number(row.delivery) || 0,
                memo: row.memo || ''
            }
        }));
        if (ssAll.length) ssCur = ssAll[0].date;
    } catch (err) {
        console.error('ssInit error:', err);
        ssAll = [];
        ssCur = null;
    }
    const t = new Date();
    const todayStr = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
    document.getElementById('ss-newDate').value = todayStr;
    document.getElementById('ss-date-input').value = ssCur || todayStr;
    // 선택된 날짜가 있으면 해당 월로 달력 이동
    if (ssCur) {
        const [y, m] = ssCur.split('-');
        ssCalYear = parseInt(y);
        ssCalMonth = parseInt(m) - 1;
    }
    ssRenderCalendar();
    ssRenderMain();
    if (ssReconMark()) ssReconPaint(); else ssReconMarkRender();   /* #1333 */
}

// 날짜 선택 시 호출
async function ssSelectDate(dateStr) {
    if (!dateStr) return;
    const existing = ssAll.find(e => e.date === dateStr);
    if (existing) {
        ssCur = dateStr;
        ssRenderCalendar();
        ssRenderMain();
        return;
    }
    const rec = ssBlank();
    ssAll.push({ date: dateStr, record: rec, _temp: true });
    ssAll.sort((a, b) => b.date.localeCompare(a.date));
    ssCur = dateStr;
    ssRenderCalendar();
    ssRenderMain();
}

function ssCalPrev() { ssCalMonth--; if (ssCalMonth < 0) { ssCalMonth = 11; ssCalYear--; } ssRenderCalendar(); }
function ssCalNext() { ssCalMonth++; if (ssCalMonth > 11) { ssCalMonth = 0; ssCalYear++; } ssRenderCalendar(); }

function ssRenderCalendar() {
    const wrap = document.getElementById('ss-cal-wrap');
    const year = ssCalYear, month = ssCalMonth;
    const firstDay = new Date(year, month, 1).getDay(); // 0=일
    const lastDate = new Date(year, month + 1, 0).getDate();
    const days = ['일', '월', '화', '수', '목', '금', '토'];
    const mm = String(month + 1).padStart(2, '0');

    // 이 달에 데이터가 있는 날짜들의 금액 맵
    const amountMap = {};
    ssAll.forEach(({ date, record }) => {
        if (date.startsWith(`${year}-${mm}`)) {
            const day = parseInt(date.split('-')[2]);
            const { total } = ssCompute(record);
            amountMap[day] = total;
        }
    });

    // 전일대비 계산: 해당 날짜 기준 직전 데이터 날짜와의 차이
    const diffMap = {};
    // ssAll을 날짜 오름차순 정렬하여 전체에서 직전 데이터 찾기
    const sortedAll = [...ssAll].sort((a, b) => a.date.localeCompare(b.date));
    for (let d = 1; d <= lastDate; d++) {
        if (!amountMap.hasOwnProperty(d)) continue;
        const dateStr2 = `${year}-${mm}-${String(d).padStart(2, '0')}`;
        const idx = sortedAll.findIndex(s => s.date === dateStr2);
        if (idx > 0) {
            const prevRec = sortedAll[idx - 1].record;
            const { total: prevTotal } = ssCompute(prevRec);
            diffMap[d] = amountMap[d] - prevTotal;
        }
    }

    let html = `
    <div class="ss-cal-header">
      <button class="ss-cal-nav" onclick="ssCalPrev()">◀</button>
      <div class="ss-cal-title">${year}년 ${month + 1}월</div>
      <button class="ss-cal-nav" onclick="ssCalNext()">▶</button>
    </div>
    <div class="ss-cal-grid">`;

    // 요일 헤더
    days.forEach((d, i) => {
        const cls = i === 0 ? ' ss-cal-sun' : i === 6 ? ' ss-cal-sat' : '';
        html += `<div class="ss-cal-dayname${cls}">${d}</div>`;
    });

    // 빈 칸
    for (let i = 0; i < firstDay; i++) html += `<div class="ss-cal-cell ss-cal-empty"></div>`;

    // 날짜 칸
    const markR = ssReconMark();
    for (let d = 1; d <= lastDate; d++) {
        const dateStr = `${year}-${mm}-${String(d).padStart(2, '0')}`;
        const hasData = amountMap.hasOwnProperty(d);
        const isSelected = dateStr === ssCur;
        const dayOfWeek = new Date(year, month, d).getDay();
        let cls = 'ss-cal-cell';
        if (isSelected) cls += ' ss-cal-sel';
        if (hasData) cls += ' ss-cal-has';
        if (dayOfWeek === 0) cls += ' ss-cal-sun';
        if (dayOfWeek === 6) cls += ' ss-cal-sat';

        let amtHtml = '';
        if (hasData) {
            const amt = amountMap[d];
            const amtCls = amt >= 0 ? 'ss-cal-amt-pos' : 'ss-cal-amt-neg';
            const display = Math.abs(amt) >= 10000
                ? (amt >= 0 ? '' : '-') + Math.round(Math.abs(amt) / 10000).toLocaleString() + '만'
                : amt.toLocaleString();
            amtHtml = `<div class="ss-cal-amt ${amtCls}">${display}</div>`;

            if (diffMap.hasOwnProperty(d)) {
                const diff = diffMap[d];
                const sign = diff > 0 ? '+' : '';
                const diffDisplay = Math.abs(diff) >= 10000
                    ? sign + Math.round(diff / 10000).toLocaleString() + '만'
                    : sign + diff.toLocaleString();
                const diffCls = diff > 0 ? 'ss-cal-diff-up' : diff < 0 ? 'ss-cal-diff-down' : 'ss-cal-diff-zero';
                amtHtml += `<div class="ss-cal-diff ${diffCls}">${diffDisplay}</div>`;
            }
        }

        // #468: 네이버 정산 대조 표시(✅ 일치 · ⚠️ 차이/미입금 · 📝 미입력) — 넣은 정산예정이 있는데 회차가 아직 없으면 ⏳
        const rr = ssRecon.byDate[dateStr];
        const entryR = hasData ? ssAll.find(e => e.date === dateStr) : null;
        const inpR = entryR ? (Number(entryR.record.settlement_scheduled) || 0) + (Number(entryR.record.unsettled) || 0) : 0;
        // 정산현황 행이 있는 날(또는 미입력 회차)만 표시 — 묶음 기간의 토요일처럼 행 없는 날엔 표시 안 함
        const reconIc = rr ? ((hasData || rr.status === 'no-input') ? ssReconIcon(rr.status) : '') : (inpR > 0 && dateStr >= (ssRecon.today ? new Date(new Date(ssRecon.today).getTime() - 7 * 86400000).toISOString().slice(0, 10) : '9999') ? '⏳' : '');
        if (reconIc) amtHtml += `<div class="ss-cal-recon" title="네이버 정산 대조">${reconIc}</div>`;
        if (reconIc && rr && rr === markR) cls += ' ss-cal-why';   /* #1333 메뉴 「!」를 띄운 회차 */

        html += `<div class="${cls}" onclick="ssCalClick('${dateStr}', ${hasData})">
          <div class="ss-cal-num">${d}</div>
          ${amtHtml}
        </div>`;
    }

    html += `</div>`;
    wrap.innerHTML = html;
}

function ssCalClick(dateStr, hasData) {
    if (hasData) {
        ssCur = dateStr;
        document.getElementById('ss-date-input').value = dateStr;
        ssRenderCalendar();
        ssRenderMain();
        // 상세 영역으로 스크롤
        setTimeout(() => {
            document.getElementById('ss-wrap').scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 100);
    } else {
        // 데이터 없는 날짜 → 새로 추가할지 물어봄
        if (confirm(`${dateStr} 에 정산 데이터를 추가할까요?`)) {
            ssSelectDate(dateStr);
        }
    }
}

// 기존 호환용
function ssRenderTabs() { ssRenderCalendar(); }

function ssLbl(d) { const [y, m, day] = d.split('-'); return `${y.slice(2)}.${m}.${day}`; }

async function ssRenderMain() {
    const wrap = document.getElementById('ss-wrap');
    if (!ssCur) {
        wrap.innerHTML = `<div class="ss-empty"><div class="ss-ico">📋</div><p>위에서 <b>날짜를 선택</b>하면 정산 현황을 확인할 수 있습니다.</p></div>`;
        return;
    }
    document.getElementById('ss-date-input').value = ssCur;
    const entry = ssAll.find(e => e.date === ssCur);
    const r = entry.record;

    // 정산관리 전체 미결제 금액 자동 매칭 (새 날짜에만 적용, 저장된 날짜는 DB값 유지)
    if (entry._temp) {
        try {
            const totalUnpaid = await api('/api/settlements/total-unpaid');
            r.daesong = totalUnpaid.daesung || 0;
            r.hyodong = totalUnpaid.hyodon || 0;
            r.aewol = totalUnpaid.aewol || 0;
            r.delivery = totalUnpaid.cj || 0;
        } catch (err) {
            console.error('정산항목 자동매칭 실패:', err);
        }
    }

    const { subtotal, total } = ssCompute(r);
    const n = k => parseFloat(r[k] || 0);

    wrap.innerHTML = `
    <div class="ss-date-banner">
      <div class="ss-date-banner-left">
        <div class="ss-date-banner-co">제주아꼼이네 농업회사법인(주)</div>
        <div class="ss-date-banner-title">${ssCur.split('-')[0].slice(2)}년 ${parseInt(ssCur.split('-')[1])}월 ${parseInt(ssCur.split('-')[2])}일 <span>현황</span></div>
      </div>
      <div class="ss-date-banner-right">
        <div class="ss-date-banner-day">정산일</div>
        <div class="ss-date-banner-badge">${ssCur}</div>
      </div>
    </div>
    <div class="ss-slbl">📊 요약</div>
    <div class="ss-sc-total-wrap">
      <div class="ss-sc total">
        <div class="ss-total-left">
          <div class="ss-sc-lbl">총 합계</div>
          <div class="ss-sc-sub">최종 정산 합계</div>
        </div>
        <div class="ss-total-right">
          <div class="ss-sc-val-total ${total < 0 ? 'r' : ''}" id="ss_sc_tot">${ssFmt(total)}</div>
        </div>
      </div>
    </div>
    <div class="ss-sg">
      <div class="ss-sc y ss-sc-click" onclick="document.getElementById('ss-sec-settle').scrollIntoView({behavior:'smooth'})">
        <div class="ss-sc-lbl">정산현황</div>
        <div class="ss-sc-val" id="ss_sc_settle">${ssFmt(n('current_cash') + n('settlement_scheduled') + n('unsettled') + n('coupang_unpaid') + n('selfmall_unpaid'))}</div>
        <div class="ss-sc-sub">현재현금+스토어+쿠팡+자사몰</div>
      </div>
      <div class="ss-sc ss-sc-click" onclick="document.getElementById('ss-sec-ad').scrollIntoView({behavior:'smooth'})">
        <div class="ss-sc-lbl">광고비</div>
        <div class="ss-sc-val g" id="ss_sc_ad">+${ssFmt(n('ad_naver') + n('ad_gfa'))}</div>
        <div class="ss-sc-sub">네이버 + GFA</div>
      </div>
      <div class="ss-sc r ss-sc-click" onclick="document.getElementById('ss-sec-card').scrollIntoView({behavior:'smooth'})">
        <div class="ss-sc-lbl">카드비용</div>
        <div class="ss-sc-val r" id="ss_sc_card">-${ssFmt(n('card_fee') + n('corp_card'))}</div>
        <div class="ss-sc-sub">카드이용금액 + 법인카드</div>
      </div>
      <div class="ss-sc ss-sc-click" onclick="document.getElementById('ss-sec-items').scrollIntoView({behavior:'smooth'})">
        <div class="ss-sc-lbl">정산항목</div>
        <div class="ss-sc-val ${(-n('daesong') - n('hyodong') - n('aewol') - n('delivery')) >= 0 ? 'g' : 'r'}" id="ss_sc_items">${ssFmt(-n('daesong') - n('hyodong') - n('aewol') - n('delivery'))}</div>
        <div class="ss-sc-sub">－ 대성 / 효돈 / 애월 / 택배</div>
      </div>
    </div>

    <div class="ss-slbl" id="ss-sec-settle">💰 정산 현황</div>
    <div class="ss-card">
      <div class="ss-ch">📑 정산 내역 <a class="ss-ch-link" href="https://sell.smartstore.naver.com/#/home/dashboard" target="_blank">스마트스토어 확인하기 </a></div>
      <table class="ss-tbl">
        <tr class="ss-hl"><th>현재 현금 (계좌내역) <span class="ss-badge ss-badge-plus">＋</span></th>
          <td><input class="ss-ni ss-pos" type="text" inputmode="numeric" value="${ssAddComma(r.current_cash)}" placeholder="0" onfocus="ssOnFocusNi(this)" oninput="ssOnInputNi(this,'current_cash')" onblur="ssOnBlurNi(this,'current_cash')"></td></tr>
        <tr><th>스토어 정산예정 <span class="ss-badge ss-badge-plus">＋</span></th>
          <td><input class="ss-ni ss-pos" type="text" inputmode="numeric" value="${ssAddComma(r.settlement_scheduled)}" placeholder="0" onfocus="ssOnFocusNi(this)" oninput="ssOnInputNi(this,'settlement_scheduled')" onblur="ssOnBlurNi(this,'settlement_scheduled')"></td></tr>
        <tr><th>스토어 미정산 <span class="ss-badge ss-badge-plus">＋</span></th>
          <td><input class="ss-ni ss-pos" type="text" inputmode="numeric" value="${ssAddComma(r.unsettled)}" placeholder="0" onfocus="ssOnFocusNi(this)" oninput="ssOnInputNi(this,'unsettled')" onblur="ssOnBlurNi(this,'unsettled')"></td></tr>
        <tr><th>쿠팡 미정산 <span class="ss-badge ss-badge-plus">＋</span></th>
          <td><input class="ss-ni ss-pos" type="text" inputmode="numeric" value="${ssAddComma(r.coupang_unpaid)}" placeholder="0" onfocus="ssOnFocusNi(this)" oninput="ssOnInputNi(this,'coupang_unpaid')" onblur="ssOnBlurNi(this,'coupang_unpaid')"></td></tr>
        <tr><th>자사몰 미정산 <span class="ss-badge ss-badge-plus">＋</span></th>
          <td><input class="ss-ni ss-pos" type="text" inputmode="numeric" value="${ssAddComma(r.selfmall_unpaid)}" placeholder="0" onfocus="ssOnFocusNi(this)" oninput="ssOnInputNi(this,'selfmall_unpaid')" onblur="ssOnBlurNi(this,'selfmall_unpaid')"></td></tr>
        <tr class="ss-tr"><th>정산현황 합계</th>
          <td><div class="ss-cmp ss-pos" id="ss_f_settle_tot">${ssFmt(n('current_cash') + n('settlement_scheduled') + n('unsettled') + n('coupang_unpaid') + n('selfmall_unpaid'))}</div></td></tr>
      </table>
    </div>
    ${ssReconCardHtml(ssCur)}

    <div class="ss-slbl" id="ss-sec-ad">📢 광고비 <span class="ss-badge ss-badge-plus">+ 자산</span></div>
    <div class="ss-card">
      <div class="ss-ch">📈 광고비 (수취 예정 자산) <a class="ss-ch-link" href="https://ads.naver.com/manage/" target="_blank">광고 확인하기 </a></div>
      <table class="ss-tbl">
        <tr><th>네이버 광고 <span class="ss-badge ss-badge-plus">+</span></th>
          <td><input class="ss-ni ss-pos" type="text" inputmode="numeric" value="${ssAddComma(r.ad_naver)}" placeholder="0" onfocus="ssOnFocusNi(this)" oninput="ssOnInputNi(this,'ad_naver')" onblur="ssOnBlurNi(this,'ad_naver')"></td></tr>
        <tr><th>GFA 광고 <span class="ss-badge ss-badge-plus">+</span></th>
          <td><input class="ss-ni ss-pos" type="text" inputmode="numeric" value="${ssAddComma(r.ad_gfa)}" placeholder="0" onfocus="ssOnFocusNi(this)" oninput="ssOnInputNi(this,'ad_gfa')" onblur="ssOnBlurNi(this,'ad_gfa')"></td></tr>
        <tr class="ss-hl"><th>광고비 합계</th>
          <td><div class="ss-cmp ss-pos" id="ss_f_ad_tot">${ssFmt(n('ad_naver') + n('ad_gfa'))}</div></td></tr>
      </table>
    </div>

    <div class="ss-slbl" id="ss-sec-card">💳 카드 비용 <span class="ss-badge ss-badge-minus">- 비용</span></div>
    <div class="ss-card">
      <div class="ss-ch">💳 카드 비용 (차감 금액)</div>
      <table class="ss-tbl">
        <tr><th>카드이용금액 <span class="ss-badge ss-badge-minus">－</span></th>
          <td><input class="ss-ni ss-neg" type="text" inputmode="numeric" value="${ssAddComma(r.card_fee)}" placeholder="0" onfocus="ssOnFocusNi(this)" oninput="ssOnInputNi(this,'card_fee')" onblur="ssOnBlurNi(this,'card_fee')"></td></tr>
        <tr><th>법인카드 (제주) <span class="ss-badge ss-badge-minus">－</span></th>
          <td><input class="ss-ni ss-neg" type="text" inputmode="numeric" value="${ssAddComma(r.corp_card)}" placeholder="0" onfocus="ssOnFocusNi(this)" oninput="ssOnInputNi(this,'corp_card')" onblur="ssOnBlurNi(this,'corp_card')"></td></tr>
        <tr class="ss-hl"><th>카드 비용 합계</th>
          <td><div class="ss-cmp ss-neg" id="ss_f_card_tot">${ssFmt(n('card_fee') + n('corp_card'))}</div></td></tr>
      </table>
    </div>

    <div class="ss-slbl" id="ss-sec-items">📦 정산항목</div>
    <div class="ss-card">
      <div class="ss-ch">🗂️ 정산항목 <a class="ss-ch-link" href="https://jeju-acom-company.onrender.com/" target="_blank">회사 관리 확인하기 </a></div>
      <table class="ss-tbl">
        <tr><th>대성 정산예정금액 <span class="ss-badge ss-badge-minus">－</span></th>
          <td><input class="ss-ni ss-neg" type="text" inputmode="numeric" value="${ssAddComma(r.daesong)}" placeholder="0" onfocus="ssOnFocusNi(this)" oninput="ssOnInputNi(this,'daesong')" onblur="ssOnBlurNi(this,'daesong')"></td></tr>
        <tr><th>효돈 정산예정금액 <span class="ss-badge ss-badge-minus">－</span></th>
          <td><input class="ss-ni ss-neg" type="text" inputmode="numeric" value="${ssAddComma(r.hyodong)}" placeholder="0" onfocus="ssOnFocusNi(this)" oninput="ssOnInputNi(this,'hyodong')" onblur="ssOnBlurNi(this,'hyodong')"></td></tr>
        <tr><th>애월 정산예정금액 <span class="ss-badge ss-badge-minus">－</span></th>
          <td><input class="ss-ni ss-neg" type="text" inputmode="numeric" value="${ssAddComma(r.aewol)}" placeholder="0" onfocus="ssOnFocusNi(this)" oninput="ssOnInputNi(this,'aewol')" onblur="ssOnBlurNi(this,'aewol')"></td></tr>
        <tr><th>택배 정산예정금액 <span class="ss-badge ss-badge-minus">－</span></th>
          <td><input class="ss-ni ss-neg" type="text" inputmode="numeric" value="${ssAddComma(r.delivery)}" placeholder="0" onfocus="ssOnFocusNi(this)" oninput="ssOnInputNi(this,'delivery')" onblur="ssOnBlurNi(this,'delivery')"></td></tr>
      </table>
    </div>

    <div class="ss-card" style="margin-top:8px">
      <table class="ss-tbl">
        <tr class="ss-spacer-row"><td colspan="2"></td></tr>
        <tr class="ss-tr"><th>합 계</th>
          <td><div class="ss-cmp ${subtotal < 0 ? 'ss-neg' : subtotal > 0 ? 'ss-pos' : 'ss-zer'}" id="ss_f_sub">${ssFmt(subtotal)}</div></td></tr>
        <tr class="ss-deduct-row ss-ref-row" title="위 합계에 이미 빠져 있는 금액이에요(참고 · 아래 총 합계에서 다시 빼지 않음)"><th>카드비용 <span class="ss-ref-note">위 합계에 이미 반영</span></th>
          <td><div class="ss-cmp ss-ref" id="ss_f_deduct_card">-${ssFmt(n('card_fee') + n('corp_card'))}</div></td></tr>
        <tr class="ss-spacer-row"><td colspan="2"></td></tr>
        <tr class="ss-deduct-row"><th>정산항목 차감</th>
          <td><div class="ss-cmp ss-neg" id="ss_f_deduct_items">-${ssFmt(n('daesong') + n('hyodong') + n('aewol') + n('delivery'))}</div></td></tr>
        <tr class="ss-spacer-row"><td colspan="2"></td></tr>
        <tr class="ss-total-final"><th>총 합계</th>
          <td><div class="ss-cmp ss-total-yellow" id="ss_f_tot">${ssFmt(total)}</div></td></tr>
      </table>
    </div>

    <div style="text-align:center;margin:16px 0;display:flex;justify-content:center;gap:12px;">
      <button class="ss-btn ss-by" style="padding:12px 40px;font-size:15px;font-weight:700;" onclick="ssSaveNow()">💾 저장</button>
      <button class="ss-btn ss-br" style="padding:12px 40px;font-size:15px;font-weight:700;" onclick="ssDeleteDate('${ssCur}')">🗑️ 삭제</button>
    </div>

    <div class="ss-slbl">📝 비고</div>
    <div class="ss-card">
      <textarea class="ss-memo" placeholder="비고 (예: 대성사오 21일 86만, 23일 95만 등)"
        oninput="ssInp('memo',this.value)">${r.memo || ''}</textarea>
    </div>

  `;
}

// 유틸 함수들
function ssToNum(v) { return parseFloat(String(v).replace(/,/g, '')) || 0; }
function ssAddComma(v) { const n = ssToNum(v); return n === 0 ? '' : n.toLocaleString('ko-KR'); }
function ssFmt(v) { const n = parseFloat(v) || 0; if (n === 0) return '-'; return n.toLocaleString('ko-KR'); }

function ssOnFocusNi(el) { const v = el.value; el.value = ''; el.value = v; }
function ssOnInputNi(el, field) {
    const pos = el.selectionStart;
    const raw = ssToNum(el.value);
    if (raw === 0) { el.value = ''; return; }
    const formatted = raw.toLocaleString('ko-KR');
    const oldLen = el.value.length;
    el.value = formatted;
    const newLen = formatted.length;
    const newPos = pos + (newLen - oldLen);
    try { el.setSelectionRange(newPos, newPos); } catch (e) { }
    ssInp(field, raw);
}
function ssOnBlurNi(el, field) {
    const raw = ssToNum(el.value);
    el.value = ssAddComma(raw);
    ssInp(field, raw);
}

let _ssSaveTimer;
function ssInp(field, val) {
    const entry = ssAll.find(e => e.date === ssCur);
    entry.record[field] = field === 'memo' ? val : (ssToNum(val) || 0);
    const r = entry.record;
    const n = k => ssToNum(r[k]);
    const adTot = n('ad_naver') + n('ad_gfa');
    const cardTot = n('card_fee') + n('corp_card');
    const { subtotal, total } = ssCompute(r);

    ssSetC('ss_f_ad_tot', adTot, 'ss-pos');
    ssSetC('ss_f_card_tot', cardTot, 'ss-neg');
    ssSetC('ss_f_sub', subtotal, subtotal > 0 ? 'ss-pos' : subtotal < 0 ? 'ss-neg' : 'ss-zer');
    ssSetC('ss_f_tot', total, 'ss-total-yellow');

    const settleTot = n('current_cash') + n('settlement_scheduled') + n('unsettled') + n('coupang_unpaid') + n('selfmall_unpaid');
    const ss = document.getElementById('ss_sc_settle');
    const sa = document.getElementById('ss_sc_ad');
    const scd = document.getElementById('ss_sc_card');
    const st = document.getElementById('ss_sc_tot');
    if (ss) ss.textContent = ssFmt(settleTot);
    if (sa) { sa.textContent = '+' + ssFmt(adTot); sa.className = 'ss-sc-val g'; }
    if (scd) scd.textContent = '-' + ssFmt(cardTot);
    if (st) { st.textContent = ssFmt(total); st.className = 'ss-sc-val-total ' + (total < 0 ? 'r' : ''); }
    ssSetC('ss_f_settle_tot', settleTot, 'ss-pos');
    const deductCard = n('card_fee') + n('corp_card');
    const deductItems = n('daesong') + n('hyodong') + n('aewol') + n('delivery');
    const dc = document.getElementById('ss_f_deduct_card');
    const di = document.getElementById('ss_f_deduct_items');
    if (dc) dc.textContent = '-' + ssFmt(deductCard);
    if (di) di.textContent = '-' + ssFmt(deductItems);
    const itemsTot = -n('daesong') - n('hyodong') - n('aewol') - n('delivery');
    const si = document.getElementById('ss_sc_items');
    if (si) { si.textContent = ssFmt(itemsTot); si.className = 'ss-sc-val ' + (itemsTot >= 0 ? 'g' : 'r'); }

    // #397(대표 8/23): 달력도 입력 즉시 갱신 — 종전엔 날짜 선택/새로고침 때만 그려져 금액·전일대비가 낡아 보였다.
    // 달력은 #ss-cal-wrap 순수 재생성이라 입력 폼(#ss-wrap) 포커스에 영향 없음.
    ssRenderCalendar();

    clearTimeout(_ssSaveTimer);
    _ssSaveTimer = setTimeout(ssPersist, 600);
}

function ssSetC(id, val, cls) {
    const el = document.getElementById(id);
    if (el) { el.textContent = ssFmt(val); el.className = 'ss-cmp ' + cls; }
}

async function ssPersist() {
    const entry = ssAll.find(e => e.date === ssCur);
    if (!entry) return;
    try {
        await api('/api/settlement-status', 'POST', {
            date: entry.date,
            ...entry.record
        });
        ssRefreshRecon().catch(() => {});   /* #468 */
    } catch (err) {
        console.error('ssPersist error:', err);
    }
}

// 저장 버튼 클릭
async function ssSaveNow() {
    const entry = ssAll.find(e => e.date === ssCur);
    if (!entry) return;
    try {
        await api('/api/settlement-status', 'POST', {
            date: entry.date,
            ...entry.record
        });
        if (entry._temp) delete entry._temp;
        ssShowToast('✅ 저장 완료');
        ssRefreshRecon().catch(() => {});   /* #468: 저장 뒤 서버가 회차 대조를 재계산 → 카드·달력 표시 갱신 */
    } catch (err) {
        ssShowToast('저장 실패: ' + err.message);
    }
}

// 날짜 추가
let _ssCpRec = null;
function ssOpenAddModal() { _ssCpRec = null; document.getElementById('ss-moAdd').classList.add('open'); }
function ssCloseModal(id) { document.getElementById(id).classList.remove('open'); }
async function ssConfirmAdd() {
    const d = document.getElementById('ss-newDate').value;
    if (!d) { ssShowToast('날짜를 선택하세요'); return; }
    if (ssAll.find(e => e.date === d)) { ssShowToast('이미 존재하는 날짜입니다'); return; }
    const rec = _ssCpRec ? JSON.parse(JSON.stringify(_ssCpRec)) : ssBlank();
    try {
        await api('/api/settlement-status', 'POST', { date: d, ...rec });
        ssAll.push({ date: d, record: rec });
        ssAll.sort((a, b) => b.date.localeCompare(a.date));
        ssCur = d;
        ssCloseModal('ss-moAdd');
        ssRenderCalendar();
        ssRenderMain();
        ssShowToast(_ssCpRec ? '📋 복사 완료' : '📅 날짜 추가됨');
        _ssCpRec = null;
    } catch (err) {
        ssShowToast('저장 실패: ' + err.message);
    }
}
function ssCopyDate() {
    const entry = ssAll.find(e => e.date === ssCur);
    _ssCpRec = JSON.parse(JSON.stringify(entry.record));
    const t = new Date();
    document.getElementById('ss-newDate').value =
        `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
    document.getElementById('ss-moAdd').classList.add('open');
}

// 삭제
async function ssConfirmDel() {
    try {
        await api(`/api/settlement-status/${ssCur}`, 'DELETE');
        ssAll = ssAll.filter(e => e.date !== ssCur);
        ssCur = ssAll.length ? ssAll[0].date : null;
        ssCloseModal('ss-moDel');
        ssRenderCalendar();
        ssRenderMain();
        ssShowToast('🗑️ 삭제됨');
    } catch (err) {
        ssShowToast('삭제 실패: ' + err.message);
    }
}

// 날짜 탭 X 버튼으로 삭제
async function ssDeleteDate(date) {
    if (!confirm(`${date} 정산 데이터를 삭제할까요?`)) return;
    const entry = ssAll.find(e => e.date === date);
    try {
        if (!entry._temp) {
            await api(`/api/settlement-status/${date}`, 'DELETE');
        }
        ssAll = ssAll.filter(e => e.date !== date);
        if (ssCur === date) ssCur = ssAll.length ? ssAll[0].date : null;
        ssRenderCalendar();
        ssRenderMain();
        ssShowToast('🗑️ 삭제됨');
    } catch (err) {
        ssShowToast('삭제 실패: ' + err.message);
    }
}

// CSV 내보내기
function ssExportCSV() {
    const rows = [['날짜', '정산예정', '미정산', '현재현금', '네이버광고(+)', 'GFA광고(+)', '카드이용금액(-)', '법인카드(-)',
        '효돈정산예정(-)', '대성정산예정(-)', '애월정산예정(-)', '택배정산예정(-)', '쿠팡미입금(+)', '자사몰미입금(+)', '합계', '총합계', '비고']];
    ssAll.forEach(({ date, record: r }) => {
        const n = k => parseFloat(r[k] || 0);
        const { subtotal, total } = ssCompute(r);
        rows.push([date,
            n('settlement_scheduled'), n('unsettled'), n('current_cash'),
            n('ad_naver'), n('ad_gfa'), n('card_fee'), n('corp_card'),
            n('hyodong'), n('daesong'), n('aewol'), n('delivery'),
            n('coupang_unpaid'), n('selfmall_unpaid'),
            subtotal, total, r.memo || ''
        ]);
    });
    const csv = '\uFEFF' + rows.map(r => r.map(c => `"${c}"`).join(',')).join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = `제주아꼼이네_정산_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    ssShowToast('📤 CSV 파일 다운로드 완료');
}

// 캡처
async function ssCaptureScreen() {
    const btn = document.getElementById('ss-captureBtn');
    const origText = btn.innerHTML;
    btn.innerHTML = '⏳ 캡처 중...';
    btn.disabled = true;
    try {
        const target = document.getElementById('ss-wrap');
        const canvas = await html2canvas(target, {
            backgroundColor: '#EEF2F9',
            scale: 2,
            useCORS: true,
            scrollY: -window.scrollY,
            windowWidth: document.documentElement.scrollWidth,
            onclone: (doc) => {
                const wrap = doc.getElementById('ss-wrap');
                const header = doc.createElement('div');
                header.style.cssText = 'background:#1B3A6B;color:#fff;padding:14px 24px;font-family:sans-serif;font-size:15px;font-weight:700;';
                header.textContent = '🍊 제주아꼼이네 정산 내역  |  ' + (ssCur || '');
                wrap.prepend(header);
                const abar = wrap.querySelector('.ss-abar');
                if (abar) abar.style.display = 'none';
            }
        });
        canvas.toBlob(async (blob) => {
            try {
                await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
                ssShowToast('✅ 캡처 완료! 붙여넣기(Ctrl+V) 하세요');
            } catch (e) {
                const a = document.createElement('a');
                a.href = canvas.toDataURL('image/png');
                a.download = '아꼼이네_정산_' + (ssCur || '날짜없음') + '.png';
                a.click();
                ssShowToast('📥 PNG 이미지로 저장됐어요');
            }
            btn.innerHTML = origText;
            btn.disabled = false;
        }, 'image/png');
    } catch (err) {
        ssShowToast('캡처 실패: ' + err.message);
        btn.innerHTML = origText;
        btn.disabled = false;
    }
}

// 토스트
let _ssTt;
function ssShowToast(msg) {
    const t = document.getElementById('ss-toast');
    t.textContent = msg;
    t.classList.add('on');
    clearTimeout(_ssTt);
    _ssTt = setTimeout(() => t.classList.remove('on'), 2400);
}

// 모달 바깥 클릭 닫기
document.querySelectorAll('.ss-mo').forEach(el => {
    el.addEventListener('click', e => { if (e.target === el) el.classList.remove('open'); });
});

// =============================================
// 순위관리 (네이버 쇼핑/광고/파워링크 추이)
// =============================================

let _rankParsed = null;       // 미리보기 직전 파싱 결과: { date, rows }
let _rankChart = null;        // Chart.js 인스턴스
let _rankData = [];           // 화면에 표시할 기간 내 데이터 캐시

function _rankFmtToday() {
    const t = new Date();
    return `${t.getFullYear()}-${String(t.getMonth()+1).padStart(2,'0')}-${String(t.getDate()).padStart(2,'0')}`;
}

async function renderRankingsPage() {
    // 기본값 — 날짜 입력 오늘, 기간 시작=오늘-1개월, 종료=오늘
    const inp = document.getElementById('rank-input-date');
    if (inp && !inp.value) inp.value = _rankFmtToday();

    const startEl = document.getElementById('rank-range-start');
    const endEl = document.getElementById('rank-range-end');
    if (endEl && !endEl.value) endEl.value = _rankFmtToday();
    if (startEl && !startEl.value) {
        const t = new Date();
        t.setMonth(t.getMonth() - 1);
        startEl.value = `${t.getFullYear()}-${String(t.getMonth()+1).padStart(2,'0')}-${String(t.getDate()).padStart(2,'0')}`;
    }

    await Promise.all([loadRankings(), loadRankKeywords()]);
}

// #910 자동 수집 키워드 목록 — GET/PUT /api/rankings/keywords (전 직원 · PUT 응답 {success, keywords} · 1~20개) · 옛 서버(없는 길)면 칸·안내 줄 숨김
let _rankKw = null;           // 화면에서 고치는 중인 목록
let _rankKwSaved = '';        // 마지막으로 서버에서 받은 목록(JSON) = 저장 단추 켜짐 판정
const _rankKwEsc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function renderRankKw(msg, err) {
    const box = document.getElementById('rank-kw-chips'); if (!box || !_rankKw) return;
    box.innerHTML = _rankKw.length
        ? _rankKw.map((k, i) => `<span class="rank-kw-chip">${_rankKwEsc(k)}<button type="button" data-kw-del="${i}" aria-label="${_rankKwEsc(k)} 빼기" title="빼기">×</button></span>`).join('')
        : '<span class="rank-kw-empty">키워드가 없어요 · 아래에서 추가해 주세요</span>';
    const dirty = JSON.stringify(_rankKw) !== _rankKwSaved;
    const save = document.getElementById('rank-kw-save-btn'); if (save) save.disabled = !dirty || !_rankKw.length;   // 0개는 서버가 400 → 단추부터 꺼 둠
    const m = document.getElementById('rank-kw-msg');
    if (m) { m.textContent = msg != null ? msg : (dirty && !_rankKw.length ? '키워드가 1개 이상 있어야 저장돼요' : dirty ? '바꾼 것이 있어요 · [저장]을 눌러야 다음 09:30 부터 반영돼요' : ''); m.classList.toggle('err', !!err); }
}
// #1001 판매 중 자동 키워드(수집기가 적은 keyword_rank_last.auto · 읽기만 · × 없음) + 짝 없는 상품·상한·막힘 안내 — 자동 설정 전·옛 자료면 안 보임
function renderRankAuto(last) {
    const chips = document.getElementById('rank-kw-chips'); if (!chips) return;
    let box = document.getElementById('rank-kw-auto');
    const a = last && last.auto && typeof last.auto === 'object' ? last.auto : null, b = last && last.blocked && typeof last.blocked === 'object' ? last.blocked : null;
    if (!a && !b) { if (box) box.remove(); return; }
    if (!box) { box = document.createElement('div'); box.id = 'rank-kw-auto'; box.style.margin = '0 0 10px'; chips.after(box); }
    const fixed = _rankKw || [], list = (a && Array.isArray(a.keywords) ? a.keywords : []).map(String).filter(k => !fixed.includes(k));
    const warn = t => `<div style="margin-top:6px;font-size:12px;color:#B54708">${_rankKwEsc(t)}</div>`;
    const md = /^\d{4}-\d{2}-\d{2}$/.test(String(last.date || '')) ? `${Number(last.date.slice(5, 7))}/${Number(last.date.slice(8, 10))} 기준 · ` : '';
    let h = '';
    if (a) h += `<div style="margin-bottom:6px;font-size:12px;color:#667085">판매 중 자동 · ${md}상품 판매 상태로 저절로 들어오고 빠져요</div>`
        + `<div class="rank-kw-chips" style="margin-bottom:0">${list.length ? list.map(k => `<span class="rank-kw-chip" style="padding-right:12px;background:#F2F4F7;color:#344054">${_rankKwEsc(k)}</span>`).join('') : '<span class="rank-kw-empty">지금은 없어요</span>'}</div>`;
    if (b) h += warn(b.kind === 'list_missing' ? '네이버 쇼핑 목록을 못 읽어 수집이 멈췄어요 · 보안 확인일 수 있어요' : '네이버 보안 확인에 막혀 수집이 멈췄어요 · 어사이드 창에서 풀어 주세요');
    const um = a && Array.isArray(a.unmapped) ? a.unmapped : [];
    if (um.length) h += warn('키워드 없는 판매 상품: ' + um.map(u => String(u && u.name || '') + (u && u.opt ? '/' + u.opt : '')).join(', '));
    if (a && Array.isArray(a.cut) && a.cut.length) h += warn('상한 넘어 못 모음: ' + a.cut.join(', '));
    if (a && a.stale) h += warn('상품 스냅샷이 없거나 낡아 어제 자동 목록으로 모았어요');
    box.innerHTML = h;
}
async function loadRankKeywords() {
    const card = document.getElementById('rank-kw-card'), note = document.getElementById('rank-auto-note');
    if (!card) return;
    try {
        const r = await api('/api/rankings/keywords');
        if (!r || !Array.isArray(r.keywords)) throw new Error('no keywords');
        _rankKw = r.keywords.map(k => String(k)); _rankKwSaved = JSON.stringify(_rankKw);
        card.hidden = false; if (note) note.hidden = false;
        renderRankKw();
        renderRankAuto(r.last);
    } catch (e) {
        _rankKw = null; card.hidden = true; if (note) note.hidden = true;   // 옛 서버 = 종전 화면 그대로
    }
}
function rankKwAdd() {
    const inp = document.getElementById('rank-kw-input'); if (!inp || !_rankKw) return;
    const k = inp.value.replace(/\s+/g, ' ').trim();
    if (!k) { inp.focus(); return; }
    if (_rankKw.some(x => x.replace(/\s+/g, '') === k.replace(/\s+/g, ''))) { renderRankKw(`「${k}」은(는) 이미 있어요`, true); inp.select(); return; }
    if (_rankKw.length >= 20) { renderRankKw('키워드는 최대 20개까지예요', true); return; }
    _rankKw.push(k); inp.value = ''; renderRankKw(); inp.focus();
}
document.getElementById('rank-kw-add-btn')?.addEventListener('click', rankKwAdd);
document.getElementById('rank-kw-input')?.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); rankKwAdd(); } });
document.getElementById('rank-kw-chips')?.addEventListener('click', e => {
    const b = e.target.closest('[data-kw-del]'); if (!b || !_rankKw) return;
    const i = +b.dataset.kwDel; _rankKw.splice(i, 1); renderRankKw();
    const next = document.querySelector(`#rank-kw-chips [data-kw-del="${Math.min(i, _rankKw.length - 1)}"]`) || document.getElementById('rank-kw-input'); if (next) next.focus();
});
document.getElementById('rank-kw-save-btn')?.addEventListener('click', async () => {
    if (!_rankKw) return;
    const btn = document.getElementById('rank-kw-save-btn'); btn.disabled = true; btn.textContent = '저장 중…';
    try {
        const r = await api('/api/rankings/keywords', 'PUT', { keywords: _rankKw });
        if (r && Array.isArray(r.keywords)) _rankKw = r.keywords.map(k => String(k));
        _rankKwSaved = JSON.stringify(_rankKw);
        renderRankKw(`저장했어요 · 키워드 ${_rankKw.length}개 · 다음 09:30 부터 이 목록으로 모아요`);
    } catch (err) {
        renderRankKw('저장 못 했어요 · ' + err.message, true);
    } finally { btn.textContent = '저장'; if (JSON.stringify(_rankKw) !== _rankKwSaved && _rankKw.length) btn.disabled = false; }
});

// 카톡 텍스트 파싱
// "(26.06.02. 10:16 기준)" → 날짜 추출
// "키워드(N위) 광고N위 파워링크N위" → 행 추출
function _parseRankText(text) {
    const lines = (text || '').split(/\r?\n/);
    const rows = [];
    let extractedDate = null;

    const dateRe = /\((\d{2,4})\.\s*(\d{1,2})\.\s*(\d{1,2})\.\s*\d{1,2}:\d{2}\s*기준\)/;
    const rowRe = /^(.+?)\((\d+)위\)\s*광고\s*(\d+)위\s*파워링크\s*(\d+)위/;

    for (const raw of lines) {
        const line = raw.trim();
        if (!line) continue;

        // 날짜 추출
        const dm = line.match(dateRe);
        if (dm && !extractedDate) {
            let y = parseInt(dm[1], 10);
            if (y < 100) y += 2000;
            const mo = String(parseInt(dm[2], 10)).padStart(2, '0');
            const d = String(parseInt(dm[3], 10)).padStart(2, '0');
            extractedDate = `${y}-${mo}-${d}`;
            continue;
        }

        // 키워드 행 추출
        const rm = line.match(rowRe);
        if (rm) {
            rows.push({
                keyword: rm[1].trim(),
                shoppingRank: parseInt(rm[2], 10),
                adRank: parseInt(rm[3], 10),
                powerlinkRank: parseInt(rm[4], 10)
            });
        }
    }
    return { date: extractedDate, rows };
}

document.getElementById('rank-parse-btn')?.addEventListener('click', () => {
    const text = document.getElementById('rank-input-text').value;
    const parsed = _parseRankText(text);
    if (parsed.rows.length === 0) {
        akmAlert('파싱 가능한 키워드 행을 찾지 못했어요.\n예: 귤(16위) 광고2위 파워링크1위');
        return;
    }
    if (parsed.date) document.getElementById('rank-input-date').value = parsed.date;
    _rankParsed = parsed;

    // 미리보기 표 생성
    const wrap = document.getElementById('rank-preview-table');
    const escape = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
    const rowsHtml = parsed.rows.map((r, i) => `<tr>
        <td>${escape(r.keyword)}</td>
        <td style="text-align:center;font-weight:600;">${r.shoppingRank}위</td>
        <td style="text-align:center;color:#6b7280;">${r.adRank}위</td>
        <td style="text-align:center;color:#6b7280;">${r.powerlinkRank}위</td>
    </tr>`).join('');
    wrap.innerHTML = `<table class="data-table" style="font-size:13px;">
        <thead><tr><th>키워드</th><th>쇼핑</th><th>광고</th><th>파워링크</th></tr></thead>
        <tbody>${rowsHtml}</tbody>
    </table>`;
    document.getElementById('rank-preview-wrap').style.display = '';
});

document.getElementById('rank-clear-btn')?.addEventListener('click', () => {
    document.getElementById('rank-input-text').value = '';
    document.getElementById('rank-preview-wrap').style.display = 'none';
    _rankParsed = null;
});

document.getElementById('rank-save-btn')?.addEventListener('click', async () => {
    if (!_rankParsed || _rankParsed.rows.length === 0) { akmAlert('먼저 정리 버튼을 눌러주세요.'); return; }
    const date = document.getElementById('rank-input-date').value;
    if (!date) { akmAlert('날짜를 입력해주세요.'); return; }
    const btn = document.getElementById('rank-save-btn');
    btn.disabled = true; btn.textContent = '저장 중...';
    try {
        const r = await api('/api/rankings/bulk', 'POST', { date, rows: _rankParsed.rows });
        akmAlert(`저장 완료\n신규: ${r.inserted}건 / 덮어쓰기: ${r.updated}건`);
        document.getElementById('rank-input-text').value = '';
        document.getElementById('rank-preview-wrap').style.display = 'none';
        _rankParsed = null;
        await loadRankings();
    } catch (err) {
        akmAlert('저장 실패: ' + err.message);
    } finally {
        btn.disabled = false; btn.textContent = '💾 저장';
    }
});

// 기간 단축 버튼
document.querySelectorAll('#rank-range-quick .btn-toggle').forEach(btn => {
    btn.addEventListener('click', () => {
        document.querySelectorAll('#rank-range-quick .btn-toggle').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        const months = parseInt(btn.dataset.months, 10);
        const end = new Date();
        const start = new Date();
        start.setMonth(start.getMonth() - months);
        document.getElementById('rank-range-start').value = `${start.getFullYear()}-${String(start.getMonth()+1).padStart(2,'0')}-${String(start.getDate()).padStart(2,'0')}`;
        document.getElementById('rank-range-end').value = `${end.getFullYear()}-${String(end.getMonth()+1).padStart(2,'0')}-${String(end.getDate()).padStart(2,'0')}`;
        loadRankings();
    });
});

document.getElementById('rank-range-apply')?.addEventListener('click', () => {
    document.querySelectorAll('#rank-range-quick .btn-toggle').forEach(b => b.classList.remove('active'));
    loadRankings();
});

document.getElementById('rank-keyword-select')?.addEventListener('change', () => drawRankChart());

async function loadRankings() {
    const startDate = document.getElementById('rank-range-start').value;
    const endDate = document.getElementById('rank-range-end').value;
    try {
        const qs = new URLSearchParams();
        if (startDate) qs.set('startDate', startDate);
        if (endDate) qs.set('endDate', endDate);
        _rankData = await api(`/api/rankings?${qs.toString()}`);
        // 키워드 드롭다운 갱신
        const sel = document.getElementById('rank-keyword-select');
        const prev = sel.value;
        const keywords = [...new Set(_rankData.map(r => r.keyword))].sort((a,b) => a.localeCompare(b, 'ko'));
        sel.innerHTML = keywords.length === 0
            ? '<option value="">(없음)</option>'
            : keywords.map(k => `<option value="${_rankKwEsc(k)}">${_rankKwEsc(k)}</option>`).join('');
        if (prev && keywords.includes(prev)) sel.value = prev;
        renderRankTable();
        drawRankChart();
    } catch (err) {
        console.error('rankings load error:', err);
    }
}

function renderRankTable() {
    const tbody = document.getElementById('rank-table-body');
    if (!tbody) return;
    if (_rankData.length === 0) {
        tbody.innerHTML = '<tr class="empty-row"><td colspan="6">기록이 없습니다.</td></tr>';
        return;
    }
    // 키워드별 시간순 정렬 (증감 계산용)
    const byKw = {};
    _rankData.slice().sort((a,b) => a.date < b.date ? -1 : 1).forEach(r => {
        if (!byKw[r.keyword]) byKw[r.keyword] = [];
        byKw[r.keyword].push(r);
    });
    // 화면에 보여줄 순서는 최신순
    const sorted = _rankData.slice().sort((a,b) => a.date < b.date ? 1 : -1);
    const diffHtml = (cur, prev) => {
        if (cur == null || prev == null) return '<span class="rank-diff"></span>';
        if (cur === prev) return '<span class="rank-diff same">−</span>';
        if (cur < prev) return `<span class="rank-diff up">▲${prev - cur}</span>`;
        return `<span class="rank-diff down">▼${cur - prev}</span>`;
    };
    // 순위 셀: 숫자(오른쪽 정렬)·증감(왼쪽 정렬) 폭을 고정해 행마다 밀리지 않게
    const rankCell = (cur, prevRow, key, sub) => {
        const val = cur == null ? '<span class="rank-none">-</span>' : `${cur}위`;
        return `<span class="rank-cell${sub ? ' rank-sub' : ''}"><span class="rank-val">${val}</span>${diffHtml(cur, prevRow ? prevRow[key] : null)}</span>`;
    };
    tbody.innerHTML = sorted.map(r => {
        const list = byKw[r.keyword] || [];
        const idx = list.findIndex(x => x.id === r.id);
        const prev = idx > 0 ? list[idx - 1] : null;
        return `<tr>
            <td>${r.date}</td>
            <td><strong>${_rankKwEsc(r.keyword)}</strong>${r.source === 'auto' ? '<span class="rank-auto-badge" title="09:30 자동 수집">자동</span>' : ''}</td>
            <td>${rankCell(r.shoppingRank, prev, 'shoppingRank', false)}</td>
            <td>${rankCell(r.adRank, prev, 'adRank', true)}</td>
            <td>${rankCell(r.powerlinkRank, prev, 'powerlinkRank', true)}</td>
            <td><button class="btn-danger rank-del-btn" onclick="deleteRanking(${r.id})">삭제</button></td>
        </tr>`;
    }).join('');
}

window.deleteRanking = async function(id) {
    if (!confirm('이 기록을 삭제하시겠습니까?')) return;
    try {
        await api(`/api/rankings/${id}`, 'DELETE');
        await loadRankings();
    } catch (err) { akmAlert('삭제 실패: ' + err.message); }
};

function drawRankChart() {
    const canvas = document.getElementById('rank-chart');
    if (!canvas || typeof Chart === 'undefined') return;
    const keyword = document.getElementById('rank-keyword-select').value;
    if (!keyword) {
        if (_rankChart) { _rankChart.destroy(); _rankChart = null; }
        return;
    }
    const points = _rankData.filter(r => r.keyword === keyword).slice().sort((a,b) => a.date < b.date ? -1 : 1);
    const labels = points.map(p => p.date);
    const dsShopping = points.map(p => p.shoppingRank);
    const dsAd = points.map(p => p.adRank);
    const dsPl = points.map(p => p.powerlinkRank);

    if (_rankChart) _rankChart.destroy();
    _rankChart = new Chart(canvas, {
        type: 'line',
        data: {
            labels,
            datasets: [
                { label: '쇼핑 순위', data: dsShopping, borderColor: '#0066CC', backgroundColor: 'rgba(0,102,204,0.1)', tension: 0.25, fill: false, spanGaps: true, pointRadius: 4, pointHoverRadius: 6 },
                { label: '광고 순위', data: dsAd,       borderColor: '#16a34a', backgroundColor: 'rgba(22,163,74,0.1)', tension: 0.25, fill: false, spanGaps: true, pointRadius: 4, pointHoverRadius: 6 },
                { label: '파워링크',  data: dsPl,       borderColor: '#f59e0b', backgroundColor: 'rgba(245,158,11,0.1)', tension: 0.25, fill: false, spanGaps: true, pointRadius: 4, pointHoverRadius: 6 }
            ]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                title: { display: true, text: `${keyword} — 순위 추이` },
                tooltip: { callbacks: { label: ctx => `${ctx.dataset.label}: ${ctx.parsed.y}위` } }
            },
            scales: {
                y: {
                    reverse: true,           // 1위가 맨 위 (Y축 반전)
                    beginAtZero: false,
                    ticks: { stepSize: 1, callback: v => `${v}위` },
                    title: { display: true, text: '순위 (작을수록 상위)' }
                },
                x: { title: { display: true, text: '날짜' } }
            }
        }
    });
}



// =============================================
// 📅 커스텀 달력 (순위관리 날짜 입력 — 브라우저 기본 달력 대체)
// 값은 기존과 동일한 YYYY-MM-DD 문자열 → 저장/조회 로직 무수정
// =============================================
const AkmCal = (() => {
    let pop = null, curInput = null, viewY = 0, viewM = 0;
    const pad = n => String(n).padStart(2, '0');
    const isoOf = (y, m, d) => `${y}-${pad(m + 1)}-${pad(d)}`;

    function ensurePop() {
        if (pop) return;
        pop = document.createElement('div');
        pop.className = 'akm-cal';
        pop.style.display = 'none';
        document.body.appendChild(pop);
        pop.addEventListener('click', e => {
            const nav = e.target.closest('[data-nav]');
            if (nav) {
                viewM += parseInt(nav.dataset.nav, 10);
                while (viewM < 0) { viewM += 12; viewY--; }
                while (viewM > 11) { viewM -= 12; viewY++; }
                render();
                return;
            }
            if (e.target.closest('[data-today]')) { pick(_rankFmtToday()); return; }
            const day = e.target.closest('[data-date]');
            if (day) pick(day.dataset.date);
        });
        document.addEventListener('mousedown', e => {
            if (!isOpen()) return;
            if (pop.contains(e.target) || e.target === curInput) return;
            close();
        });
        document.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
        window.addEventListener('resize', close);
        window.addEventListener('scroll', e => { if (isOpen() && !pop.contains(e.target)) close(); }, true);
    }

    function render() {
        const t = new Date();
        const todayIso = isoOf(t.getFullYear(), t.getMonth(), t.getDate());
        const sel = (curInput && curInput.value) || '';
        const startDow = new Date(viewY, viewM, 1).getDay();
        let cells = '';
        for (let i = 0; i < 42; i++) {
            const dt = new Date(viewY, viewM, i - startDow + 1);
            const dIso = isoOf(dt.getFullYear(), dt.getMonth(), dt.getDate());
            const cls = ['akm-cal-day'];
            if (dt.getMonth() !== viewM) cls.push('out');
            const dow = i % 7;
            if (dow === 0) cls.push('sun'); else if (dow === 6) cls.push('sat');
            if (dIso === todayIso) cls.push('today');
            if (dIso === sel) cls.push('sel');
            cells += `<button type="button" class="${cls.join(' ')}" data-date="${dIso}">${dt.getDate()}</button>`;
        }
        pop.innerHTML = `
            <div class="akm-cal-head">
                <button type="button" class="akm-cal-nav" data-nav="-12" title="이전 해">«</button>
                <button type="button" class="akm-cal-nav" data-nav="-1" title="이전 달">‹</button>
                <div class="akm-cal-title">${viewY}년 ${viewM + 1}월</div>
                <button type="button" class="akm-cal-nav" data-nav="1" title="다음 달">›</button>
                <button type="button" class="akm-cal-nav" data-nav="12" title="다음 해">»</button>
            </div>
            <div class="akm-cal-week"><span>일</span><span>월</span><span>화</span><span>수</span><span>목</span><span>금</span><span>토</span></div>
            <div class="akm-cal-grid">${cells}</div>
            <div class="akm-cal-foot"><button type="button" class="akm-cal-today-btn" data-today="1">오늘</button></div>`;
    }

    function pick(d) {
        if (curInput) {
            curInput.value = d;
            curInput.dispatchEvent(new Event('change', { bubbles: true }));
        }
        close();
    }
    function isOpen() { return !!pop && pop.style.display !== 'none'; }
    function close() { if (pop) pop.style.display = 'none'; curInput = null; }

    function open(input) {
        ensurePop();
        if (curInput === input && isOpen()) { close(); return; }
        curInput = input;
        const v = /^(\d{4})-(\d{2})-(\d{2})$/.exec(input.value || '');
        const base = v ? new Date(+v[1], +v[2] - 1, +v[3]) : new Date();
        viewY = base.getFullYear(); viewM = base.getMonth();
        render();
        // 화면 밖으로 나가지 않게 위치 계산 (기본: 입력칸 아래, 부족하면 위)
        pop.style.visibility = 'hidden';
        pop.style.display = 'block';
        const r = input.getBoundingClientRect();
        const pw = pop.offsetWidth, ph = pop.offsetHeight;
        let left = r.left;
        let top = r.bottom + 6;
        if (left + pw > window.innerWidth - 8) left = Math.max(8, window.innerWidth - pw - 8);
        if (top + ph > window.innerHeight - 8 && r.top - ph - 6 > 0) top = r.top - ph - 6;
        pop.style.left = `${left + window.scrollX}px`;
        pop.style.top = `${top + window.scrollY}px`;
        pop.style.visibility = 'visible';
    }

    // 문서 전체 위임 — class="akm-date" 입력이면 정적/동적(모달 포함) 어디든 자동 작동
    document.addEventListener('click', e => {
        const el = e.target.closest && e.target.closest('input.akm-date');
        if (el) open(el);
    });
    document.addEventListener('keydown', e => {
        if ((e.key === 'Enter' || e.key === ' ') && e.target && e.target.matches && e.target.matches('input.akm-date')) {
            e.preventDefault();
            open(e.target);
        }
    });
    return { open, close };
})();

// =============================================
// 📅 월-일 전용 달력 픽커 (지시 #114 — 시기별 상품 지식용. 매년 반복이라 연도 없음)
// class="akm-md" 입력에 자동 작동 · 값 "MM/DD" · akm-cal 디자인 토큰 재사용 · 직접 타이핑도 허용(readonly 아님)
// =============================================
const AkmMdCal = (() => {
    let pop = null, curInput = null, viewM = 0;   // viewM: 0~11
    const pad = n => String(n).padStart(2, '0');
    const DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];   // 평년 기준(2/29 제외 — 매년 반복 안전)

    function ensurePop() {
        if (pop) return;
        pop = document.createElement('div');
        pop.className = 'akm-cal';
        pop.style.display = 'none';
        document.body.appendChild(pop);
        pop.addEventListener('click', e => {
            const nav = e.target.closest('[data-nav]');
            if (nav) { viewM = (viewM + parseInt(nav.dataset.nav, 10) + 12) % 12; render(); return; }
            const day = e.target.closest('[data-md]');
            if (day) {
                if (curInput) {
                    curInput.value = day.dataset.md;
                    curInput.dispatchEvent(new Event('change', { bubbles: true }));
                }
                close();
            }
        });
        document.addEventListener('mousedown', e => {
            if (!isOpen()) return;
            if (pop.contains(e.target) || e.target === curInput) return;
            close();
        });
        document.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
        window.addEventListener('resize', close);
        window.addEventListener('scroll', e => { if (isOpen() && !pop.contains(e.target)) close(); }, true);
    }
    function render() {
        const sel = (curInput && curInput.value) || '';
        const startDow = new Date(2001, viewM, 1).getDay();   // 요일 배치용 기준 연도(표시 안 함)
        let cells = '';
        for (let i = 0; i < startDow; i++) cells += '<span class="akm-cal-day out"></span>';
        for (let d = 1; d <= DAYS[viewM]; d++) {
            const md = pad(viewM + 1) + '/' + pad(d);
            const dow = (startDow + d - 1) % 7;
            const cls = ['akm-cal-day'];
            if (dow === 0) cls.push('sun'); else if (dow === 6) cls.push('sat');
            if (md === sel) cls.push('sel');
            cells += `<button type="button" class="${cls.join(' ')}" data-md="${md}">${d}</button>`;
        }
        pop.innerHTML = `
            <div class="akm-cal-head">
                <button type="button" class="akm-cal-nav" data-nav="-1" title="이전 달">‹</button>
                <div class="akm-cal-title">${viewM + 1}월 <span style="font-size:11px; color:var(--text-mid,#888); font-weight:600;">(매년 반복)</span></div>
                <button type="button" class="akm-cal-nav" data-nav="1" title="다음 달">›</button>
            </div>
            <div class="akm-cal-week"><span>일</span><span>월</span><span>화</span><span>수</span><span>목</span><span>금</span><span>토</span></div>
            <div class="akm-cal-grid">${cells}</div>`;
    }
    function isOpen() { return !!pop && pop.style.display !== 'none'; }
    function close() { if (pop) pop.style.display = 'none'; curInput = null; }
    function open(input) {
        ensurePop();
        if (curInput === input && isOpen()) { close(); return; }
        curInput = input;
        const v = /^(\d{2})\/(\d{2})$/.exec(input.value || '');
        viewM = v ? (+v[1] - 1) : new Date().getMonth();
        render();
        pop.style.visibility = 'hidden';
        pop.style.display = 'block';
        const r = input.getBoundingClientRect();
        const pw = pop.offsetWidth, ph = pop.offsetHeight;
        let left = r.left, top = r.bottom + 6;
        if (left + pw > window.innerWidth - 8) left = Math.max(8, window.innerWidth - pw - 8);
        if (top + ph > window.innerHeight - 8 && r.top - ph - 6 > 0) top = r.top - ph - 6;
        pop.style.left = `${left + window.scrollX}px`;
        pop.style.top = `${top + window.scrollY}px`;
        pop.style.visibility = 'visible';
    }
    document.addEventListener('click', e => {
        const el = e.target.closest && e.target.closest('input.akm-md');
        if (el) open(el);
    });
    return { open, close };
})();

// =============================================
// 🎮 AGENT OFFICE (대표 전용) — 픽셀 사무실 + 실행/로그
// =============================================
let aoAgents = [];
let aoBiz = '전체';
let aoActiveRun = null;      // { runId, agentId, stepCount }
let aoRunPollTimer = null;
let aoLogPollTimer = null;
let aoEventsBound = false;

const AO_TEAMS = [
    { name: '마케팅팀', emoji: '📣' },
    { name: '재무팀', emoji: '💰' },
    { name: '법무팀', emoji: '⚖️' },
    { name: '개발부서', emoji: '💡' },
];
const AO_COLORS = {
    maru: '#F5C800', hangyeol: '#E8590C', miso: '#D6336C', geulsaem: '#7048E8', yeri: '#1098AD',
    hansu: '#2F9E44', semi: '#74B816', jiyul: '#1B3A6B', mirae: '#F76707', gian: '#0CA678',
};
const AO_ROLE_LABEL = { chief: '기획팀 실장', manager: '팀장', worker: '요원' };
const AO_STATUS_LABEL = { idle: '대기', running: '실행중', done: '완료', error: '오류' };

function aoPageActive() {
    return document.getElementById('page-agent-office')?.classList.contains('active');
}

async function renderAgentOffice() {
    aoBindEventsOnce();
    await aoRefreshAgents();
    await aoRefreshGrowth();
    await aoRefreshLog();
    aoStartLogPolling();
}

function aoBindEventsOnce() {
    if (aoEventsBound) return;
    aoEventsBound = true;
    // 사업장 필터
    document.getElementById('ao-biz-filter').addEventListener('click', (e) => {
        const btn = e.target.closest('.ao-biz-btn');
        if (!btn) return;
        document.querySelectorAll('.ao-biz-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        aoBiz = btn.dataset.biz;
        aoRenderOffice();
    });
    // 사무실/보고서함 탭
    document.querySelectorAll('.ao-view-tab').forEach(tab => {
        tab.addEventListener('click', () => {
            document.querySelectorAll('.ao-view-tab').forEach(t => t.classList.remove('active'));
            tab.classList.add('active');
            const isOffice = tab.dataset.view === 'office';
            document.getElementById('ao-office-view').style.display = isOffice ? '' : 'none';
            document.getElementById('ao-reports-view').style.display = isOffice ? 'none' : '';
            if (!isOffice) {
                // 보고서함 열람 = 읽음 처리 → 보고함 뱃지 리셋 (9차)
                localStorage.setItem('ao_inbox_seen', String(Date.now()));
                aoSetInboxBadge(0);
                aoLoadReports();
            }
        });
    });
    document.getElementById('ao-report-search').addEventListener('click', aoLoadReports);
    const archToggle = document.getElementById('ao-report-archived');
    if (archToggle) archToggle.addEventListener('change', aoLoadReports);
    // LIVE 로그 항목 클릭 → 보고서 모달 (8차 — 모바일 동일)
    document.getElementById('ao-live-log').addEventListener('click', (e) => {
        const item = e.target.closest('[data-run-id]');
        if (item) aoOpenReport(Number(item.dataset.runId));
    });
    // v5.0 UI: [전체 보기] 토글 — 확인 완료 건 포함 표시 (기본 꺼짐 = 정리된 화면)
    const showAllToggle = document.getElementById('ao-log-showall');
    if (showAllToggle) showAllToggle.addEventListener('change', aoRefreshLog);
    // 대표 7/22: [🧹 로그 비우기] — 완료·오류 실행을 한 번에 확인 처리 (soft-delete, 전체 보기서 복구 가능)
    const clearBtn = document.getElementById('ao-log-clear');
    if (clearBtn) clearBtn.addEventListener('click', aoClearLog);
    // 상시 지시 입력바 (1.5차)
    const orderInput = document.getElementById('ao-order-input');
    document.getElementById('ao-order-send').addEventListener('click', aoSendOrder);
    aoSetupOrderImage(); // 정산관리 이미지 첨부 (대표 7/20)
    orderInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); aoSendOrder(); }
    });
}

// ---- 상시 지시 입력바 (3차: 마루 AI가 즉시 분석·배정) ----
let aoOrderPollTimer = null;
let aoWeekLessons = 0;

// 정산관리 확인표 캐시 + 모달 (대표 7/20 — 거래처 드롭다운 수정, 다중 이미지 큐, 모바일·PC 반응형)
const aoSettleCache = {};
const AO_SETTLE_PARTNERS = ['효돈농협', '대성(시온)', '기타거래처'];
let aoSettleModalData = null; // 현재 열린 확인표
const aoSettleQueue = []; // 다중 이미지 — 확인표 순차 표시
window.aoOpenSettleCache = id => { if (aoSettleCache[id]) aoShowSettlementConfirm(aoSettleCache[id]); };

// 선택 거래처의 표+합계 HTML (candidates 있으면 그걸, 없으면 구버전 r 직접)
function aoSettleBodyHtml(r, partner) {
    const c = (r.candidates && r.candidates[partner]) ? r.candidates[partner] : r;
    // 대표 7/20: 미매칭 품목은 소계 클릭 시 pricing 상품 선택(수동 매칭). 매칭된 것도 소계 클릭으로 변경 가능
    const rows = (c.rows || []).map((x, i) => {
        const unmatched = x.price == null;
        const subCell = unmatched
            ? `<span class="ao-settle-pick" style="color:#e00;font-weight:700;cursor:pointer;text-decoration:underline;" onclick="aoSettlePickItem(${i})">🔗 매칭하기</span>`
            : `<span class="ao-settle-pick" style="cursor:pointer;" onclick="aoSettlePickItem(${i})">${x.subtotal.toLocaleString()}원 ✏️</span>`;
        return `<tr>
        <td style="padding:6px 8px;border-bottom:1px solid #eee;">${aoEsc(x.matched || x.name)}</td>
        <td style="padding:6px 8px;border-bottom:1px solid #eee;text-align:right;white-space:nowrap;">${x.qty}박스</td>
        <td style="padding:6px 8px;border-bottom:1px solid #eee;text-align:right;white-space:nowrap;">${x.price != null ? x.price.toLocaleString() + '원' : '<span style="color:#e00;">가격없음</span>'}</td>
        <td style="padding:6px 8px;border-bottom:1px solid #eee;text-align:right;white-space:nowrap;font-weight:600;">${subCell}</td>
    </tr>`; }).join('');
    const warn = (c.unmatched || []).length
        ? `<div style="margin:8px 0;padding:8px 10px;background:#fff3f3;border:1px solid #f5b5b5;border-radius:8px;color:#c00;font-size:13px;">⚠️ 이 거래처 가격표에 없는 품목 ${c.unmatched.length}건 (0원 처리) — 거래처가 맞는지 확인하거나 정산관리 화면에서 수정하세요.</div>`
        : '';
    // #1383 정산 이미지 창 2개: 저장 = 올린 종류(일반 / 택배예외 줄)만 바꿔 넣음 → 이미 있는 정산 안내 글을 그 뜻대로(예외 줄이 얽히지 않은 날은 종전 글 그대로)
    const exOnly = !!(c.except && c.except.only), hasExRow = (c.rows || []).some(x => /\s\[[^\[\]]{1,10}\]$/.test(String(x.matched || ''))), exLab = c.except ? aoEsc(c.except.label) : '';
    const dupHow = !c.existing ? '' : exOnly ? `저장하면 <strong>${exLab} 줄만 바꿔 넣고 일반 줄${c.existing.normal_rows ? '(' + c.existing.normal_rows + '개)' : ''}은 그대로 둡니다</strong>.` : (c.existing.ex_rows > 0 && !hasExRow) ? `저장하면 <strong>일반 줄만 바꿔 넣고 택배예외 줄 ${c.existing.ex_rows}개는 그대로 둡니다</strong>.` : '<strong>저장하면 덮어씁니다</strong>.';
    const dupWarn = c.existing
        ? `<div style="margin:8px 0;padding:8px 10px;background:#fffbe6;border:1px solid #f0d060;border-radius:8px;color:#a67c00;font-size:13px;">🔁 <strong>${aoEsc(partner)} ${aoEsc(r.date||'')}</strong> 정산이 이미 있습니다 (${c.existing.amount.toLocaleString()}원). ${dupHow}</div>`
        : '';
    const paidNote = c.existing && c.existing.paid ? `<div id="ao-settle-expaid" style="margin:8px 0;padding:8px 10px;background:#fff4e5;border:1px solid #f5c16c;border-radius:8px;color:#93370d;font-size:13px;">⚠️ 이 날 ${aoEsc(partner)} 정산은 <strong>이미 입금 표시</strong>가 있어요. 저장하면 줄이 바뀌어 금액이 달라져요(입금 표시는 그대로 둡니다 · 정산 달력에서 입금 금액을 확인해 주세요).</div>` : '';   // #1383 돈 상태는 조용히 안 바꿈 = 알리기만
    const exShort = n => aoEsc(String(n).split(' - ').pop()), exImg = c.except && (c.except.mode === 'image' || c.except.mode === 'tail');
    const exDiff = exImg && (c.except.applied || []).some(a => a.got !== a.moved);
    const exNote = c.except && (exImg || (Array.isArray(c.except.applied) && c.except.applied.length))
        ? `<div id="ao-settle-exnote" style="margin:8px 0;padding:8px 10px;background:${exDiff ? '#fff4e5' : '#eef4ff'};border:1px solid ${exDiff ? '#f5c16c' : '#c7d7fe'};border-radius:8px;color:${exDiff ? '#93370d' : '#1e3a8a'};font-size:13px;">${exImg
            ? `<strong>택배예외(${exLab}) 그림</strong>${c.except.only ? '' : ' 줄이 섞여 있어요'} — ${(c.except.applied || []).length ? c.except.applied.map(a => `${exShort(a.name)} 그림 ${a.moved}박스 · 최종발주 실적 ${a.got}박스${a.got !== a.moved ? ' ⚠ 다름' : ''}`).join(' / ') : '맞는 품목을 못 찾았어요 · 아래에서 매칭해 주세요'}. 「[${exLab}]」 줄은 택배비 포함 단가이고 택배비(박스 × 3,100)에는 안 들어가요.${exDiff ? ' 실적과 그림 수가 달라요 — 저장 전에 확인해 주세요(저장은 그림 수대로 됩니다).' : ''}`
            : `택배예외(${exLab}) 반영: ${c.except.applied.map(a => `${exShort(a.name)} ${a.moved}박스`).join(' · ')} — 최종발주에 넣은 택배예외수량으로 나간 박스예요. 아래 「[${exLab}]」 줄은 택배비 포함 단가이고 택배비(박스 × 3,100)에는 안 들어가요.`}</div>`
        : '';   // #1383
    const exMiss = c.except_missing && Array.isArray(c.except_missing.got) && c.except_missing.got.length
        ? `<div id="ao-settle-exmiss" style="margin:8px 0;padding:8px 10px;background:#fff4e5;border:1px solid #f5c16c;border-radius:8px;color:#93370d;font-size:13px;">⚠️ <strong>${aoEsc(c.except_missing.label)} 그림이 아직 안 올라왔어요</strong> — 이 날 최종발주 실적: ${c.except_missing.got.map(g => `${exShort(g.name)} ${g.got}박스`).join(' · ')}. [+] › 「정산 이미지(${aoEsc(partner).replace('농협', '')} ${aoEsc(c.except_missing.label)})」로 그 수량 그림을 따로 올려 주세요(이 확인표는 그대로 저장해도 됩니다 · 서로 덮지 않아요).</div>`
        : '';
    return `${dupWarn}${paidNote}${warn}${exNote}${exMiss}
        <div style="overflow-x:auto;-webkit-overflow-scrolling:touch;">
        <table style="width:100%;border-collapse:collapse;font-size:13px;min-width:420px;">
            <thead><tr style="background:#f7f7f7;">
                <th style="padding:8px;text-align:left;">품목</th><th style="padding:8px;text-align:right;">수량</th>
                <th style="padding:8px;text-align:right;">단가</th><th style="padding:8px;text-align:right;">소계</th>
            </tr></thead><tbody>${rows}</tbody>
            <tfoot><tr style="border-top:2px solid #333;">
                <td colspan="3" style="padding:8px;text-align:right;font-weight:700;">합계</td>
                <td style="padding:8px;text-align:right;font-weight:700;font-size:15px;color:#0a6;">${(c.total||0).toLocaleString()}원</td>
            </tr></tfoot>
        </table></div>`;
}
function aoShowSettlementConfirm(r) {
    document.querySelectorAll('.ao-settle-overlay').forEach(e => e.remove());
    aoSettleModalData = r;
    const partner = r.partner;
    const hasCand = !!r.candidates;
    // 거래처 드롭다운 (자동 인식된 값 기본 선택, 대표가 수정 가능)
    const partnerSelect = hasCand
        ? `<select id="ao-settle-partner-sel" onchange="aoSettleChangePartner(this.value)" style="font-size:15px;font-weight:600;padding:6px 10px;border-radius:8px;border:1.5px solid #4F46E5;background:#EEF0FF;">
            ${AO_SETTLE_PARTNERS.map(p => `<option value="${aoEsc(p)}"${p===partner?' selected':''}>${aoEsc(p)}${r.candidates[p] && r.candidates[p].matched ? ` (품목 ${r.candidates[p].matched}개 일치)` : ' (일치 없음)'}</option>`).join('')}
        </select>${r.auto_detected ? ' <span style="font-size:12px;color:#4F46E5;">🔍 품목으로 자동 인식 — 다르면 바꿔주세요</span>' : ''}`
        : `<strong style="color:#333;font-size:16px;">${aoEsc(partner)}</strong>`;
    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay ao-settle-overlay';
    overlay.innerHTML = `<div class="modal" style="max-width:560px;width:94vw;">
        <button class="modal-close" onclick="this.closest('.modal-overlay').remove()">×</button>
        <h3 style="margin:0 0 8px;">📋 정산관리 입력 확인</h3>
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:6px;">거래처: ${partnerSelect}</div>
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:10px;">
            날짜: <input class="akm-date" type="text" id="ao-settle-date" value="${aoEsc(r.date||'')}" onchange="aoSettleChangeDate(this.value)" style="font-size:14px;padding:5px 8px;border-radius:8px;border:1.5px solid #4F46E5;background:#EEF0FF;" readonly autocomplete="off" placeholder="날짜 선택">
            <span style="color:var(--text-mid);font-size:12px;">틀리면 바꿔주세요</span> · <span style="color:#666;font-size:13px;">총 ${r.box_total}박스</span>
        </div>
        <div id="ao-settle-body">${aoSettleBodyHtml(r, partner)}</div>
        <div style="display:flex;gap:8px;margin-top:16px;">
            <button class="btn-primary" id="ao-settle-save" style="flex:1;padding:12px;font-size:15px;" onclick="aoSettleSaveOcr()">✅ 저장하기</button>
            <button class="btn-secondary" style="flex:1;padding:12px;font-size:15px;" onclick="aoSettleCloseModal()">취소</button>
        </div>
    </div>`;
    overlay.addEventListener('click', e => { if (e.target === overlay) aoSettleCloseModal(); });
    document.body.appendChild(overlay);
    aoSettleUpdateSaveLabel(partner);
}
window.aoSettleChangePartner = function(partner) {
    if (!aoSettleModalData) return;
    aoSettleModalData.partner = partner;
    document.getElementById('ao-settle-body').innerHTML = aoSettleBodyHtml(aoSettleModalData, partner);
    aoSettleUpdateSaveLabel(partner);
};
// 수동 매칭 (대표 7/20): 소계 클릭 → 해당 거래처 pricing 품목 선택 → 행 갱신
window.aoSettlePickItem = function(rowIdx) {
    const r = aoSettleModalData;
    if (!r) return;
    const partner = r.partner;
    const c = (r.candidates && r.candidates[partner]) ? r.candidates[partner] : r;
    const catalog = c.catalog || [];
    const row = c.rows[rowIdx];
    if (!catalog.length) return akmAlert('이 거래처의 품목별 금액이 없습니다 — 품목별 금액을 먼저 등록하세요.');
    document.querySelectorAll('.ao-pick-overlay').forEach(e => e.remove());
    const opts = catalog.map(p => `<button class="ao-manage-item" onclick="aoSettleApplyPick(${rowIdx}, ${JSON.stringify(p.name).replace(/"/g,'&quot;')}, ${p.price})">${aoEsc(p.name)} <small>(${p.price.toLocaleString()}원)</small></button>`).join('');
    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay ao-pick-overlay';
    overlay.innerHTML = `<div class="modal" style="max-width:520px;width:94vw;">
        <button class="modal-close" onclick="this.closest('.modal-overlay').remove()">×</button>
        <h3 style="margin:0 0 4px;">🔗 품목 매칭</h3>
        <div style="color:#666;font-size:13px;margin-bottom:6px;">읽은 품목: <strong>${aoEsc(row.name)}</strong> (${row.qty}박스)</div>
        <div style="color:var(--text-mid);font-size:12px;margin-bottom:12px;">아래 품목별 금액 상품 중 맞는 것을 누르세요</div>
        <div style="display:flex;flex-direction:column;gap:6px;max-height:50vh;overflow-y:auto;">${opts}</div>
    </div>`;
    overlay.addEventListener('click', e => { if (e.target === overlay) overlay.remove(); });
    document.body.appendChild(overlay);
};
window.aoSettleApplyPick = function(rowIdx, name, price) {
    const r = aoSettleModalData;
    const partner = r.partner;
    const c = (r.candidates && r.candidates[partner]) ? r.candidates[partner] : r;
    const row = c.rows[rowIdx];
    row.matched = name;
    row.price = price;
    row.subtotal = price * (row.qty || 0);
    // 미매칭 목록에서 제거 + 합계 재계산
    c.unmatched = (c.unmatched || []).filter(n => n !== row.name);
    c.total = c.rows.reduce((s, x) => s + (x.subtotal || 0), 0);
    document.querySelectorAll('.ao-pick-overlay').forEach(e => e.remove());
    document.getElementById('ao-settle-body').innerHTML = aoSettleBodyHtml(r, partner);
    aoSettleUpdateSaveLabel(partner);
};
// 날짜 수정 (대표 7/20 — 잘못 인식된 날짜 교정, 실수 방지)
window.aoSettleChangeDate = function(date) {
    if (!aoSettleModalData || !date) return;
    aoSettleModalData.date = date; // 저장 시 이 날짜 사용 (같은 주 가격 동일 — 저장은 항상 덮어쓰기라 안전)
};
function aoSettleUpdateSaveLabel(partner) {
    const btn = document.getElementById('ao-settle-save');
    if (!btn) return;
    const c = (aoSettleModalData.candidates && aoSettleModalData.candidates[partner]) ? aoSettleModalData.candidates[partner] : aoSettleModalData;
    btn.textContent = c.existing ? '🔁 덮어쓰기 저장' : '✅ 저장하기';
}
window.aoSettleCloseModal = function() {
    document.querySelectorAll('.ao-settle-overlay').forEach(e => e.remove());
    aoSettleModalData = null;
    aoSettleShowNextInQueue(); // 다중 이미지 — 다음 확인표
};
// 확인표 저장 → 전용 API (선택 거래처 반영, 중복 덮어쓰기)
window.aoSettleSaveOcr = async function() {
    const r = aoSettleModalData;
    if (!r) return;
    const btn = document.getElementById('ao-settle-save');
    if (btn) btn.disabled = true;
    try {
        // candidates 있으면 전용 API, 없으면 구버전 "응" 경로. 수동 매칭한 rows도 함께 전송 (대표 7/20)
        if (r.candidates && r.order_id) {
            const c = r.candidates[r.partner] || {};
            const res = await api('/api/agent-office/settlement-ocr-save', 'POST', { order_id: r.order_id, partner: r.partner, date: r.date, rows: c.rows || [] });
            showToast('✅ ' + res.message);
        } else {
            const res = await api('/api/agent-office/orders', 'POST', { content: '응' });
            aoPollOrder(res.order.id);
        }
        aoRefreshLog();
        aoSettleCloseModal();
    } catch (err) { akmAlert(err.message); if (btn) btn.disabled = false; }
};
function aoSettleShowNextInQueue() {
    if (aoSettleQueue.length) { const next = aoSettleQueue.shift(); setTimeout(() => aoShowSettlementConfirm(next), 300); }
}

// 정산관리 이미지 첨부 (대표 7/20 — 여러 장 가능, 각 장이 독립 거래처로 처리)
let aoOrderImages = []; // [{ data, mime, name }]
function aoSetupOrderImage() {
    const fileInput = document.getElementById('ao-order-image');
    const pickBtn = document.getElementById('ao-order-image-btn');
    const preview = document.getElementById('ao-order-image-preview');
    if (!fileInput || !pickBtn) return;
    pickBtn.addEventListener('click', () => fileInput.click());
    fileInput.addEventListener('change', () => {
        const files = Array.from(fileInput.files || []);
        if (!files.length) return;
        aoOrderImages = [];
        aoAddImageFiles(files);
    });
    // 대표 7/21: 입력란에 이미지 복사→붙여넣기(Ctrl+V) 첨부 지원
    const orderInput = document.getElementById('ao-order-input');
    if (orderInput) {
        orderInput.addEventListener('paste', (e) => {
            const items = (e.clipboardData && e.clipboardData.items) || [];
            const imgs = [];
            for (const it of items) { if (it.type && it.type.indexOf('image') === 0) { const f = it.getAsFile(); if (f) imgs.push(f); } }
            if (imgs.length) { e.preventDefault(); aoAddImageFiles(imgs); showToast(`📷 이미지 ${imgs.length}장 붙여넣기 — 전송하면 마루가 판독합니다`); }
        });
    }
}
// 파일 목록을 aoOrderImages에 추가 (파일 선택·붙여넣기 공용) — 대표 7/21
function aoAddImageFiles(files) {
    let pending = files.length;
    if (!pending) return;
    files.forEach((f, i) => {
        if (f.size > 10 * 1024 * 1024) { akmAlert(`이미지가 너무 큽니다 (10MB 이내)`); if (--pending <= 0) aoRenderImagePreview(); return; }
        const reader = new FileReader();
        reader.onload = () => { aoOrderImages.push({ data: reader.result, mime: f.type || 'image/png', name: f.name || `붙여넣기_${Date.now()}_${i}.png` }); if (--pending <= 0) aoRenderImagePreview(); };
        reader.readAsDataURL(f);
    });
}
function aoRenderImagePreview() {
    const pv = document.getElementById('ao-order-image-preview');
    if (!pv) return;
    if (!aoOrderImages.length) { pv.style.display = 'none'; pv.innerHTML = ''; return; }
    pv.style.display = '';
    const names = aoOrderImages.map(x => aoEsc(x.name)).join(', ');
    pv.innerHTML = `📷 <strong>${aoOrderImages.length}장</strong> 첨부됨 (${names}) — 각 이미지의 품목으로 거래처를 자동 인식합니다. "정산관리 올려줘" 지시하거나 바로 전송 <button class="ao-fb-btn" id="ao-order-image-clear">✕ 제거</button>`;
    document.getElementById('ao-order-image-clear').addEventListener('click', aoClearOrderImage);
}
function aoClearOrderImage() {
    aoOrderImages = [];
    const fi = document.getElementById('ao-order-image'); if (fi) fi.value = '';
    const pv = document.getElementById('ao-order-image-preview'); if (pv) { pv.style.display = 'none'; pv.innerHTML = ''; }
}

async function aoSendOrder() {
    const input = document.getElementById('ao-order-input');
    const content = input.value.trim();
    if (!content && !aoOrderImages.length) return;
    const btn = document.getElementById('ao-order-send');
    btn.disabled = true;
    try {
        if (aoOrderImages.length) {
            // 이미지 여러 장 → 각각 독립 order (각자 판독·거래처 자동 인식·확인표). 지시문(날짜 등)은 공통 적용
            const imgs = aoOrderImages.slice();
            input.value = '';
            aoClearOrderImage();
            for (const img of imgs) {
                const res = await api('/api/agent-office/orders', 'POST', { content: content || '정산관리에 올려줘', image_data: img.data, image_mime: img.mime });
                aoAppendLiveLogHtml(aoOrderLogLine(res.order));
                aoPollOrder(res.order.id);
            }
            aoSayThinking('마루', '💭', `이미지 ${imgs.length}장 판독 중`);
        } else {
            const res = await api('/api/agent-office/orders', 'POST', { content });
            input.value = '';
            aoAppendLiveLogHtml(aoOrderLogLine(res.order));
            aoSay('대표', '📢 내 오더: ' + aoTrunc(content, 24), 0); // 대표 머리말 — 답변/작업 시작까지 유지 (7/20)
            aoSayThinking('마루', '💭', '생각 중');
            aoPollOrder(res.order.id);
        }
    } catch (err) {
        akmAlert(err.message);
    } finally {
        btn.disabled = false;
        input.focus();
    }
}

// 마루 질문 답변 모달 (대표 7/20 — 마루 클릭 시): 질문 전문 + 네/아니오
window.aoOpenMaruQuestion = function() {
    if (!aoPendingMaruQ) return;
    const q = (aoPendingMaruQ.result && aoPendingMaruQ.result.question) || '확인이 필요합니다';
    // 대표 7/22: 선택지가 있으면 각 선택지를 버튼으로 (없으면 네/아니오). 자유 입력도 가능.
    const choices = (aoPendingMaruQ.result && Array.isArray(aoPendingMaruQ.result.choices)) ? aoPendingMaruQ.result.choices.filter(Boolean) : [];
    const btnsHtml = choices.length
        ? `<div style="font-size:12px;color:#e67700;margin:14px 0 6px;">선택지 — 눌러서 고르거나 입력창에 말로 답해도 됩니다</div>
           <div style="display:flex;flex-direction:column;gap:8px;">${choices.map((c, i) => `<button class="btn-primary" style="padding:12px;font-size:15px;text-align:left;" onclick="this.closest('.modal-overlay').remove(); aoAnswerChoice(decodeURIComponent('${encodeURIComponent(c)}'))">${i + 1}. ${aoEsc(c)}</button>`).join('')}</div>`
        : `<div style="display:flex;gap:8px;margin-top:16px;">
            <button class="btn-primary" style="flex:1;padding:12px;font-size:15px;" onclick="this.closest('.modal-overlay').remove(); aoQuickAnswer(true)">✅ 네, 진행</button>
            <button class="btn-outline" style="flex:1;padding:12px;font-size:15px;" onclick="this.closest('.modal-overlay').remove(); aoQuickAnswer(false)">✕ 아니오</button>
        </div>`;
    document.querySelectorAll('.ao-maruq-overlay').forEach(e => e.remove());
    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay ao-maruq-overlay';
    overlay.innerHTML = `<div class="modal" style="max-width:440px;">
        <button class="modal-close" onclick="this.closest('.modal-overlay').remove()">×</button>
        <h3 style="margin:0 0 10px;">🤔 마루의 질문</h3>
        <div style="background:#EEF0FF;border:2px solid #4F46E5;border-radius:10px;padding:14px;font-size:14px;line-height:1.6;white-space:pre-wrap;">${aoEsc(q)}</div>
        ${btnsHtml}
    </div>`;
    overlay.addEventListener('click', e => { if (e.target === overlay) overlay.remove(); });
    document.body.appendChild(overlay);
};

// 마루 질문에 네/아니오 빠른 답변 (대표 7/20 — 로그 버튼·마루 클릭으로 진행)
const aoAnsweredQ = new Set(); // 답변한 질문 order id — 폴링 재표시 억제
window.aoQuickAnswer = async function(yes) {
    if (!aoPendingMaruQ) return; // 대표 7/21: 중복 클릭 방어 — 버튼이 즉시 안 사라져 두 번 눌려 '네'가 2번 전송되던 것 차단
    // 즉시 정리 (대표 7/20): 마루·대표 머리말, LIVE 네/아니오 버튼 동시 제거 + 재표시 억제
    aoAnsweredQ.add(aoPendingMaruQ.id);
    aoPendingMaruQ = null;
    aoClearSay('마루');
    aoClearSay('대표');
    document.querySelectorAll('.ao-maruq-btns').forEach(e => e.remove());
    try {
        const res = await api('/api/agent-office/orders', 'POST', { content: yes ? '네' : '아니오' });
        aoAppendLiveLogHtml(aoOrderLogLine(res.order));
        aoSayThinking('마루', '💭', '처리 중');
        aoPollOrder(res.order.id);
    } catch (err) { akmAlert(err.message); }
};

// 대표 7/22: 선택지 버튼 답변 — 고른 선택지 텍스트를 그대로 답으로 전송 (자유 입력과 동일 경로)
window.aoAnswerChoice = async function(text) {
    if (!aoPendingMaruQ) return; // 중복 클릭 방어
    aoAnsweredQ.add(aoPendingMaruQ.id);
    aoPendingMaruQ = null;
    aoClearSay('마루');
    aoClearSay('대표');
    document.querySelectorAll('.ao-maruq-btns').forEach(e => e.remove());
    document.querySelectorAll('.ao-maruq-overlay').forEach(e => e.remove());
    try {
        const res = await api('/api/agent-office/orders', 'POST', { content: String(text || '').trim() });
        aoAppendLiveLogHtml(aoOrderLogLine(res.order));
        aoSayThinking('마루', '💭', '처리 중');
        aoPollOrder(res.order.id);
    } catch (err) { akmAlert(err.message); }
};

// 마루 처리 결과 폴링 (질문/완료/안내/오류가 될 때까지)
// 대표 7/20: order마다 독립 타이머 — 다중 이미지처럼 여러 order를 동시에 폴링해도 서로 죽이지 않음
// (기존엔 aoOrderPollTimer 하나를 공유해 2번째 폴링이 1번째를 clearInterval로 꺼버려 대성 확인표가 안 떴음)
function aoPollOrder(orderId) {
    let tries = 0;
    const timer = setInterval(async () => {
        if (++tries > 40) { clearInterval(timer); return; }
        try {
            const data = await api('/api/agent-office/orders/' + orderId);
            const order = data.order;
            if (order.status === '대기' || order.status === '처리중') return;
            clearInterval(timer);
            aoHandleOrderResult(order);
        } catch (e) { console.error('지시 폴링 실패:', e); }
    }, 1500);
}

// 대표 7/22: 마루 직접 답변 모달 (개념·설명·이미지 뜻 등 — 읽기 좋게 표시)
window.aoShowMaruAnswer = function(text) {
    document.querySelectorAll('.ao-answer-overlay').forEach(e => e.remove());
    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay ao-answer-overlay';
    overlay.innerHTML = `<div class="modal" style="max-width:520px;">
        <button class="modal-close" onclick="this.closest('.modal-overlay').remove()">×</button>
        <h3 style="margin:0 0 10px;">💬 마루</h3>
        <div style="white-space:pre-wrap;word-break:break-word;line-height:1.65;font-size:14px;max-height:70vh;overflow-y:auto;">${aoEsc(text || '')}</div>
    </div>`;
    overlay.addEventListener('click', e => { if (e.target === overlay) overlay.remove(); });
    document.body.appendChild(overlay);
};
function aoHandleOrderResult(order) {
    const r = order.result || {};
    aoClearSay('마루'); // '분석 중...' 상시 말풍선 제거
    // 대표 7/20: 질문이 아니면(작업 시작·완료) 대표 머리말 제거. 질문이면 답변까지 유지
    if (order.status !== '질문') aoClearSay('대표');
    if (order.status === '질문' && r.type === 'settlement_ocr_confirm') {
        // 정산관리 확인표 → 모달 (다중 이미지면 이미 열린 모달 뒤로 큐잉)
        if (aoSettleModalData) aoSettleQueue.push(r);
        else aoShowSettlementConfirm(r);
        showToast('정산관리 확인표 — 거래처 확인 후 저장');
    } else if (order.status === '질문') {
        // 애매한 지시 → 마루가 되묻기 (추측 실행 금지 원칙)
        aoSay('마루', '🤔 ' + (r.question || '확인이 필요합니다'), 9000);
        showToast('마루의 확인 질문 — 입력바로 답해주세요');
    } else if (order.status === '완료' && r.type === 'answer') {
        // 대표 7/22: 마루 직접 답변 (개념·설명·이미지 뜻) — 읽기 좋게 모달
        aoClearSay('마루');
        aoShowMaruAnswer(r.text || '');
        showToast('💬 마루 답변');
    } else if (order.status === '완료' && r.type === 'settlement_saved_ocr') {
        aoSay('마루', `✅ ${r.partner} 정산관리 저장 완료 (${r.box_total}박스 · ${(r.total||0).toLocaleString()}원)`, 9000);
        showToast('✅ 정산관리 저장 완료');
    } else if (order.status === '완료' && r.type === 'schedule_list') {
        // 마루 직접 처리: 일정 조회 즉답
        const preview = (r.items || []).slice(0, 3).join(' / ');
        aoSay('마루', r.count > 0 ? `📅 일정 ${r.count}건 — ${preview}` : '📅 해당 기간 일정이 없습니다', 10000);
        showToast(r.count > 0 ? `일정 ${r.count}건 조회 완료 (보고서함에서 전체 확인)` : '해당 기간 일정 없음');
    } else if (order.status === '완료' && r.type === 'schedule_created') {
        aoSay('마루', `✅ 일정 ${r.count}건 등록 완료!`, 8000);
        showToast(`✅ 일정 ${r.count}건 등록 완료`);
    } else if (order.status === '완료' && r.type === 'schedule_cancelled') {
        aoSay('마루', 'ℹ️ 일정 등록을 취소했어요', 5000);
        showToast('일정 등록 취소');
    } else if (order.status === '완료' && r.type === 'settlement_saved') {
        aoSay('마루', `✅ 저장 완료 — 총 합계 ${Math.round(r.total || 0).toLocaleString()}원`, 9000);
        showToast('✅ 정산현황 저장 — 정산관리 화면에서 수정 가능');
    } else if (order.status === '완료' && r.type === 'settlement_cancelled') {
        aoSay('마루', 'ℹ️ 정산현황 저장을 취소했어요', 5000);
        showToast('정산현황 저장 취소');
    } else if (order.status === '완료') {
        aoSay('마루', `📋 ${r.team || ''} ${r.assignee || ''} 배정 → 실행!`, 5000);
        showToast(`마루: ${r.assignee}에게 배정 · 실행 시작`);
        // 실행 추적 시작 → 서류 이동 애니메이션 + 진행 로그 재생
        const agent = aoAgents.find(a => a.name === r.assignee);
        if (r.run_id && agent) {
            aoActiveRun = { runId: r.run_id, agentId: agent.id, stepCount: 0 };
            aoSetAgentStatus(agent.id, 'running');
            aoStartRunPolling();
        }
    } else if (order.status === '피드백') {
        // 마루가 피드백으로 분류 → 해당 요원에게 전달 + 교훈 추출
        aoSay('마루', `📚 ${r.target}에게 전달했어요 — 교훈으로 정리 중입니다`, 7000);
        if (r.target) aoSay(r.target, '피드백 감사합니다! 교훈으로 정리해서 다음 작업부터 반영할게요 📚', 6000);
        showToast(`마루: ${r.target}에게 피드백 전달 (${r.kind || '코멘트'})`);
    } else if (order.status === '안내') {
        aoSay('마루', 'ℹ️ ' + (r.notice || '안내'), 9000);
        showToast(`마루: ${r.assignee || ''} 배정 기록 (실전 연결 전)`);
    } else if (order.status === '오류') {
        // 정직한 오류 표시 (허위 응답 금지)
        aoSay('마루', '⚠️ 처리 오류 — 로그 확인', 7000);
        showToast('마루 처리 오류: ' + (r.error || '알 수 없는 오류'));
    }
    aoRefreshLog();
}

// 쌓인 지시 재처리 (마루 상세 패널)
window.aoProcessOrder = async function(orderId) {
    try {
        await api('/api/agent-office/orders/' + orderId + '/process', 'POST');
        showToast('마루가 분석을 시작했습니다');
        const overlay = document.getElementById('ao-detail-overlay');
        if (overlay) overlay.remove();
        aoSayThinking('마루', '💭', '생각 중');
        aoPollOrder(orderId);
    } catch (err) { akmAlert(err.message); }
};

// 마루 패널: 처리 대기/오류 지시 목록
async function aoLoadMaruOrders() {
    const box = document.getElementById('ao-maru-orders');
    if (!box) return;
    try {
        const data = await api('/api/agent-office/orders?limit=30');
        const pending = data.orders.filter(o => o.status === '대기' || o.status === '오류');
        if (!pending.length) { box.innerHTML = '📭 처리 대기 중인 지시가 없습니다'; return;
        }
        box.innerHTML = '<div style="font-weight:600;color:#1B3A6B;margin-bottom:4px;">📥 쌓인 지시 ' + pending.length + '건 — 마루에게 처리시킬 수 있어요</div>' +
            pending.map(o => `<div class="ao-maru-order-item">
                <span class="ao-ord-badge ao-ord-${o.status === '오류' ? 'err' : 'wait'}">[${o.status}]</span>
                <span class="ao-maru-order-text">${aoEsc(o.content)}</span>
                ${currentUser?.role === 'admin' ? `<button class="ao-fb-btn ao-maru-order-btn" onclick="aoProcessOrder(${o.id})">▶ 처리</button>` : ''}
            </div>`).join('');
    } catch (e) { box.textContent = '지시 목록 조회 실패: ' + e.message; }
}

async function aoRefreshAgents() {
    const data = await api('/api/agent-office/agents');
    aoAgents = data.agents;
    aoRenderOffice();
    // 보고서함 에이전트 필터 옵션 (1회 채움)
    const sel = document.getElementById('ao-report-agent');
    if (sel && sel.options.length <= 1) {
        aoAgents.forEach(a => {
            const opt = document.createElement('option');
            opt.value = a.id;
            opt.textContent = a.name + ' (' + a.team + ')';
            sel.appendChild(opt);
        });
    }
}

async function aoRefreshGrowth() {
    // 대표 7/26 A: ⚙️ 관리(성장·교훈·실패수집함)는 대표 전용 — 직원에겐 칩 자체를 표시하지 않음
    if (currentUser?.role !== 'admin') {
        const w = document.getElementById('ao-growth-widget');
        if (w) w.innerHTML = '';
        return;
    }
    try {
        const [g, m] = await Promise.all([
            api('/api/agent-office/growth'),
            api('/api/agent-office/misroute-stats').catch(() => null), // 구버전 서버 호환
        ]);
        aoWeekLessons = g.lessons.this_week; // 지식 노트 모달 상단 표시용
        // 화면 정리 (대표 7/21): 실패 수집함을 ⚙️ 관리 안으로 이동 (바깥 칩은 관리 1개). 실패가 쌓이면 관리 칩에 건수 배지 표시
        aoManageStats = { lessons: g.lessons.total, misroute: m ? m.misroute_feedback : null, fails: (g.feedback && g.feedback.fails) || 0 };
        const failBadge = aoManageStats.fails > 0 ? ` <strong style="color:#e03131;">🧰${aoManageStats.fails}</strong>` : '';
        document.getElementById('ao-growth-widget').innerHTML =
            '<span class="ao-growth-chip ao-chip-click" onclick="aoOpenManageMenu()">⚙️ 관리' + failBadge + '</span>';
    } catch (e) { console.error('growth 조회 실패:', e); }
}
let aoManageStats = {};
// ⚙️ 관리 메뉴 — 가끔 쓰는 관리 기능 모음 (대표 7/20 화면 정리)
window.aoOpenManageMenu = function() {
    document.querySelectorAll('.ao-manage-overlay').forEach(e => e.remove());
    const misLine = aoManageStats.misroute != null
        ? `<button class="ao-manage-item" onclick="this.closest('.modal-overlay').remove();aoOpenMisrouteModal()">🚧 마루 오배정 <small>(주간 ${aoManageStats.misroute}건)</small></button>` : '';
    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay ao-manage-overlay';
    overlay.innerHTML = `<div class="modal" style="max-width:360px;">
        <button class="modal-close" onclick="this.closest('.modal-overlay').remove()">×</button>
        <h3 style="margin:0 0 12px;">⚙️ 관리</h3>
        <div style="display:flex;flex-direction:column;gap:8px;">
            <button class="ao-manage-item" onclick="this.closest('.modal-overlay').remove();aoOpenFeedbackModal()">🧰 실패 수집함 <small>(${aoManageStats.fails || 0}건)</small></button>
            <button class="ao-manage-item" onclick="this.closest('.modal-overlay').remove();aoOpenLessonsModal(false)">📚 지식 노트 <small>(${aoManageStats.lessons || 0}건)</small></button>
            ${misLine}
            <button class="ao-manage-item" onclick="this.closest('.modal-overlay').remove();aoOpenArchiveModal()">🗂 통합본 아카이브</button>
            <button class="ao-manage-item" onclick="this.closest('.modal-overlay').remove();aoTelegramTest()">🔔 텔레그램 알림 테스트</button>
        </div>
    </div>`;
    overlay.addEventListener('click', e => { if (e.target === overlay) overlay.remove(); });
    document.body.appendChild(overlay);
};

// 지시 #47: 표시 시각 KST 통일 — 서버 기록(UTC)은 유지, 표시 레이어에서만 변환.
// tz 표기 없는 문자열(naive UTC)은 Z를 붙여 UTC로 해석 (브라우저 TZ 오해석 방지)
function aoKst(ts, opts) {
    if (!ts) return '';
    let s = ts;
    if (typeof s === 'string' && !/Z$|[+-]\d{2}:?\d{2}$/.test(s)) s = s.replace(' ', 'T') + 'Z';
    return new Date(s).toLocaleString('ko-KR', Object.assign({ timeZone: 'Asia/Seoul' },
        opts || { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }));
}

// 지시 #36: 통합본 아카이브 — 목록 모달 + 다운로드 (대표 전용)
window.aoOpenArchiveModal = async function() {
    let data;
    try { data = await api('/api/agent-office/archive'); }
    catch (e) { return akmAlert(e.message); }
    const files = data.files || [];
    const body = files.length
        ? '<div class="ao-run-history">' + files.map(f => {
            const dt = aoKst(f.mtime);
            const kb = Math.round((f.size || 0) / 1024 * 10) / 10;
            return '<div class="ao-run-item">📄 ' + aoEsc(f.name) + ' <small style="color:var(--text-mid);">(' + kb + 'KB · ' + dt + ')</small> '
                + '<button class="ao-fb-btn" onclick="aoDownloadArchive(\'' + encodeURIComponent(f.name) + '\')">다운로드</button></div>';
        }).join('') + '</div>'
        : '<div class="ao-empty-note">아카이브가 비어 있습니다</div>';
    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay';
    overlay.innerHTML = `<div class="modal ao-detail-modal">
        <button class="modal-close" onclick="this.closest('.modal-overlay').remove()">×</button>
        <h3 style="margin:0 0 8px;">📚 통합본 아카이브 <small style="color:var(--text-mid);">(${files.length}건 · 영구 보관 — 언제든 재다운로드)</small></h3>
        ${body}
    </div>`;
    overlay.addEventListener('click', e => { if (e.target === overlay) overlay.remove(); });
    document.body.appendChild(overlay);
};
window.aoDownloadArchive = async function(encName) {
    try {
        const token = localStorage.getItem('jwt_token');
        const res = await fetch('/api/agent-office/archive/' + encName + '/download', {
            headers: { 'Authorization': 'Bearer ' + token },
        });
        if (!res.ok) { const err = await res.json().catch(() => ({})); throw new Error(err.error || '다운로드 실패 (' + res.status + ')'); }
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = decodeURIComponent(encName);
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 4000);
    } catch (e) { akmAlert(e.message); }
};

// 지시 #33: 이미지 미리보기 — 인증 fetch → blob URL (캐시), 썸네일 로드 + 탭하면 크게 보기
const _aoMediaUrlCache = {};
async function aoMediaBlobUrl(fileId) {
    if (_aoMediaUrlCache[fileId]) return _aoMediaUrlCache[fileId];
    const token = localStorage.getItem('jwt_token');
    const res = await fetch('/api/agent-office/files/' + fileId + '/download', {
        headers: { 'Authorization': 'Bearer ' + token },
    });
    if (!res.ok) throw new Error('이미지 로드 실패 (' + res.status + ')');
    _aoMediaUrlCache[fileId] = URL.createObjectURL(await res.blob());
    return _aoMediaUrlCache[fileId];
}
window.aoLoadThumb = async function(fileId) {
    const img = document.getElementById('ao-thumb-' + fileId);
    if (!img || img.src) return;
    try { img.src = await aoMediaBlobUrl(fileId); } catch (e) { img.alt = '미리보기 실패'; }
};
window.aoPreviewImage = async function(fileId) {
    try {
        const url = await aoMediaBlobUrl(fileId);
        let ov = document.getElementById('ao-media-overlay');
        if (!ov) {
            ov = document.createElement('div');
            ov.id = 'ao-media-overlay';
            ov.className = 'ao-media-overlay';
            ov.onclick = () => { ov.style.display = 'none'; };
            ov.innerHTML = '<img id="ao-media-overlay-img" alt="생성 이미지 크게 보기">';
            document.body.appendChild(ov);
        }
        document.getElementById('ao-media-overlay-img').src = url;
        ov.style.display = 'flex';
    } catch (e) { akmAlert(e.message); }
};

// 지시 #26·#27: 미소 생성 승인 — 건별 비용 확인 후 서버 호출 (승인 없이 생성 불가)
window.aoGenerateMedia = async function(runId, outputIndex, grade, media, costLabel) {
    if (!confirm(`${media} ${grade} 생성을 승인할까요?\n예상 비용: ${costLabel} (승인 시에만 과금)`)) return;
    try {
        const r = await api(`/api/agent-office/runs/${runId}/generate`, 'POST', { output_index: outputIndex, grade });
        showToast('✅ ' + r.message);
        aoOpenReport(runId); // 생성 중 상태 + 진행바로 즉시 재렌더 (모달이 자동으로 폴링 시작 → 완료 시 이미지 자동 표시)
    } catch (e) { akmAlert('생성 요청 실패: ' + e.message); }
};

// 대표 7/21: 미소 생성 진행률 + 완료 자동 표시 — 생성 중이면 진행바를 0→85% 크리핑,
//   완료(서버가 media_generating 해제)되면 모달을 자동 재렌더해 이미지/영상을 그 자리에 바로 표시 (나갔다 다시 클릭 불필요).
window._aoMediaTimers = window._aoMediaTimers || {};
window.aoPollMediaGen = function(runId, outputIndex, media) {
    if (window._aoMediaTimers[runId]) return; // 이미 폴링 중이면 중복 시작 안 함 (진행바 연속성 유지)
    const expected = media === '영상' ? 180000 : 14000; // 예상 소요(ms) — 진행바 속도 기준(실제 완료는 서버 폴링으로 확정)
    const maxMs = media === '영상' ? 7 * 60 * 1000 : 90 * 1000; // 안전 타임아웃
    const t0 = Date.now();
    let lastFetch = 0, done = false;
    const timer = setInterval(async () => {
        const elapsed = Date.now() - t0;
        const fill = document.getElementById('ao-mgfill-' + outputIndex);
        const pct = document.getElementById('ao-mgpct-' + outputIndex);
        if (fill && !done) { // 진행바 크리핑 (완료 전엔 85% 상한)
            const p = Math.min(85, Math.round((elapsed / expected) * 85));
            fill.style.width = p + '%';
            if (pct) pct.textContent = p + '%';
        }
        if (Date.now() - lastFetch >= 2000) { // 서버 폴링 2초마다
            lastFetch = Date.now();
            try {
                const run = (await api('/api/agent-office/runs/' + runId)).run;
                const rep = (run.result && run.result.report) || {};
                const stillGen = rep.media_generating && rep.media_generating.output_index === outputIndex;
                if (!stillGen) { // 완료(성공/실패) — 서버가 플래그 해제함
                    done = true;
                    clearInterval(timer); delete window._aoMediaTimers[runId];
                    if (fill) { fill.style.width = '100%'; if (pct) pct.textContent = '100%'; }
                    setTimeout(() => {
                        // 이 생성 보고 모달이 아직 열려 있으면(진행바 존재) 완료 상태로 재렌더 → 이미지/영상 그 자리에 표시
                        if (document.getElementById('ao-mgfill-' + outputIndex)) aoOpenReport(runId);
                        showToast(rep.media_error ? '⚠️ 생성 실패 — 보고서 확인' : '✅ 생성 완료!');
                    }, 400);
                }
            } catch (e) { /* 폴링 실패는 다음 회차 재시도 */ }
        }
        if (elapsed > maxMs) { clearInterval(timer); delete window._aoMediaTimers[runId]; } // 안전 중단
    }, 700);
    window._aoMediaTimers[runId] = timer;
};

// 지시 #11: 텔레그램 테스트 알림 (대표 폰 수신 확인용)
window.aoTelegramTest = async function() {
    try {
        const res = await api('/api/agent-office/telegram-test', 'POST');
        const d = res.diag || {};
        showToast('🔔 ' + res.message);
        if (!d.token_set) akmAlert('⚠️ TELEGRAM_BOT_TOKEN이 서버에 설정되어 있지 않습니다 (Render 환경변수 확인)');
        else if (!d.chat_resolved) akmAlert('⚠️ 수신처(chat_id)를 아직 확보하지 못했습니다 — 봇에게 아무 메시지나 1개 보낸 뒤 다시 눌러주세요' + (d.getupdates && d.getupdates.error ? '\n(오류: ' + d.getupdates.error + ')' : ''));
    } catch (e) { akmAlert(e.message); }
};

// 4단계: 보고서 파일 다운로드 — 인증 토큰 포함 fetch → blob 저장 (adminOnly API)
window.aoDownloadFile = async function(fileId) {
    try {
        const token = localStorage.getItem('jwt_token');
        // 지시 #33·#34: ?download=1 — 이미지도 저장 동작 유지 (미리보기는 aoPreviewImage 담당)
        const res = await fetch('/api/agent-office/files/' + fileId + '/download?download=1', {
            headers: { 'Authorization': 'Bearer ' + token },
        });
        if (!res.ok) {
            const err = await res.json().catch(() => ({}));
            throw new Error(err.error || '다운로드 실패 (' + res.status + ')');
        }
        const disposition = res.headers.get('Content-Disposition') || '';
        const m = disposition.match(/filename\*=UTF-8''(.+)$/);
        const filename = m ? decodeURIComponent(m[1]) : ('보고서_' + fileId + '.xlsx');
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 5000);
        showToast('📎 ' + filename + ' 다운로드');
    } catch (e) { akmAlert(e.message); }
};

// 오류 지시 확인 종결 (대표 실사용 지적 — LIVE 오류 잔존 정리, soft-close)
window.aoAckOrderError = async function(orderId) {
    try {
        const res = await api('/api/agent-office/orders/' + orderId + '/ack-error', 'POST');
        showToast('✔ ' + res.message);
        aoRefreshLog();
    } catch (e) { akmAlert(e.message); }
};

// 지시 #4-1: 미응답 질문 수동 종결 (soft-close — 전체 보기에서 계속 조회 가능)
window.aoCloseQuestion = async function(orderId) {
    try {
        const res = await api('/api/agent-office/orders/' + orderId + '/close', 'POST');
        showToast('✔ ' + res.message);
        aoRefreshLog();
    } catch (e) { akmAlert(e.message); }
};

// ---- v5.0 1단계: 오배정 카운트 모달 (감이 아닌 숫자로) ----
window.aoOpenMisrouteModal = async function() {
    let m;
    try { m = await api('/api/agent-office/misroute-stats?days=7'); }
    catch (e) { return akmAlert(e.message); }
    const row = (label, val, desc) =>
        `<div class="ao-lesson-row"><strong>${label}: ${val}건</strong><span class="ao-lesson-meta">${desc}</span></div>`;
    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay';
    overlay.innerHTML = `<div class="modal ao-detail-modal">
        <button class="modal-close" onclick="this.closest('.modal-overlay').remove()">×</button>
        <h3 style="margin:0 0 8px;">🚧 마루 오배정 카운트 <small style="color:var(--text-mid);">(최근 ${m.days}일 · 지시 ${m.orders_total}건)</small></h3>
        ${row('오배정 지적', m.misroute_feedback, '마루에게 준 👎/✏️ 피드백 수')}
        ${row('응답 오염 감지', m.pollution_retries, '응답에 태그 파편이 섞여 정화기가 걸러낸 호출 수 (평시 재호출 없이 정화만)')}
        ${row('복창 후 정정', m.confirm_cancels, '확인 질문에 "아니"로 취소한 횟수')}
        <div class="ao-empty-note">이 숫자는 모델 승급/복귀 판단 근거로 사용됩니다 (v5.0 2단계)</div>
    </div>`;
    overlay.addEventListener('click', e => { if (e.target === overlay) overlay.remove(); });
    document.body.appendChild(overlay);
};

// ---- v5.0 1단계: 역량 테스트 성적표 모달 (테스트 실행분은 보고서함에 없고 여기서만 조회) ----
window.aoOpenTestResultsModal = async function() {
    let data;
    try { data = await api('/api/agent-office/runs?only_test=true&limit=20'); }
    catch (e) { return akmAlert(e.message); }
    const runs = data.runs || [];
    const body = runs.length
        ? '<div class="ao-run-history">' + runs.map(r => {
            const dt = aoKst(r.started_at);
            const stIcon = r.status === 'done' ? '✅' : r.status === 'error' ? '❗' : '⏳';
            return '<div class="ao-run-item ao-chip-click" onclick="aoOpenReport(' + r.id + ')">' + stIcon + ' ' + dt + ' · '
                + aoEsc((r.result && r.result.summary) || '진행 중') + '</div>';
        }).join('') + '</div>'
        : '<div class="ao-empty-note">아직 역량 테스트 기록이 없습니다 — 마루 상세에서 🧪 역량 점검을 실행해보세요</div>';
    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay';
    overlay.innerHTML = `<div class="modal ao-detail-modal">
        <button class="modal-close" onclick="this.closest('.modal-overlay').remove()">×</button>
        <h3 style="margin:0 0 8px;">🧪 역량 테스트 성적표 <small style="color:var(--text-mid);">(${runs.length}건 · 보고서함과 분리 보관)</small></h3>
        ${body}
    </div>`;
    overlay.addEventListener('click', e => { if (e.target === overlay) overlay.remove(); });
    document.body.appendChild(overlay);
};

// ---- 픽셀 사무실 렌더 (1.5차: 조직도형 레이아웃 + 연결선) ----
function aoRenderOffice() {
    const office = document.getElementById('ao-office');
    if (!office) return;
    const chief = aoAgents.find(a => a.role === 'chief');
    const visible = a => aoBiz === '전체' || a.workplace === aoBiz || a.workplace === '공통';
    office.innerHTML = `
        <div class="ao-inbox" id="ao-inbox" onclick="aoGoReports()" title="보고서함 열기">📥
            <span class="ao-inbox-badge" id="ao-inbox-badge" style="display:none;">0</span>
            <div class="ao-inbox-label">보고함</div>
        </div>
        <div class="ao-org">
            ${aoCeoHtml()}
            <div class="ao-vline"></div>
            <div class="ao-team-tag ao-team-tag-hq">🏢 기획팀</div>
            ${chief ? aoCharHtml(chief, visible(chief)) : ''}
            <div class="ao-vline"></div>
            <div class="ao-org-teams">
                ${AO_TEAMS.map(t => {
                    const mgr = aoAgents.find(a => a.team === t.name && a.role === 'manager');
                    const members = aoAgents.filter(a => a.team === t.name && a.role === 'worker');
                    return `
                    <div class="ao-org-branch">
                        <div class="ao-team-tag" data-team="${t.name}">${t.emoji} ${t.name}</div>
                        ${mgr ? aoCharHtml(mgr, visible(mgr)) : ''}
                        ${members.length ? `
                        <div class="ao-vline ao-vline-sm"></div>
                        <div class="ao-org-members">
                            ${members.map(m => `<div class="ao-org-member">${aoCharHtml(m, visible(m))}</div>`).join('')}
                        </div>` : ''}
                    </div>`;
                }).join('')}
            </div>
        </div>
        <div class="ao-doc-fly" id="ao-doc-fly" style="display:none;">📋</div>`;
    aoRefreshOrgFlow(); // 재렌더 후 실행 중 요원의 배정 흐름 모션 복원
}

// 대표 노드 (실제 사람 — AI 배지 없음, 왕관 표시)
function aoCeoHtml() {
    return `
    <div class="ao-agent ao-ceo" id="ao-ceo-node">
        <div class="ao-bubbles"><span class="ao-crown">👑</span></div>
        <div class="ao-sprite">
            <div class="ao-hair" style="background:#2b2b2b;"></div>
            <div class="ao-face"><span class="ao-eye"></span><span class="ao-eye"></span></div>
            <div class="ao-body" style="background:#1B3A6B;"></div>
            <div class="ao-arms"><span class="ao-arm"></span><span class="ao-arm"></span></div>
            <div class="ao-desk"><span class="ao-monitor"></span></div>
        </div>
        <div class="ao-nametag">${aoEsc((typeof currentUser === 'object' && currentUser && currentUser.name) || '전승범')}</div>
        <div class="ao-roletag">${aoEsc((typeof currentUser === 'object' && currentUser && currentUser.position) || '대표')}</div>
    </div>`;
}

function aoCharHtml(a, vis) {
    const color = AO_COLORS[a.code] || '#1B3A6B';
    const dutyLabel = a.role === 'worker' && a.duty ? '·' + a.duty : '';
    return `
    <div class="ao-agent st-${a.status || 'idle'} ${vis ? '' : 'ao-dimmed'}" data-agent-id="${a.id}" onclick="openAoDetail(${a.id})">
        <div class="ao-bubbles">
            <span class="ao-bub ao-bub-run">💼</span>
            <span class="ao-bub ao-bub-done">✅</span>
            <span class="ao-bub ao-bub-err">❗</span>
        </div>
        <div class="ao-sprite">
            <div class="ao-hair" style="background:${color};"></div>
            <div class="ao-face"><span class="ao-eye"></span><span class="ao-eye"></span></div>
            <div class="ao-body" style="background:${color};"></div>
            <div class="ao-arms"><span class="ao-arm"></span><span class="ao-arm"></span></div>
            <div class="ao-desk"><span class="ao-monitor"></span></div>
        </div>
        <div class="ao-nametag"><span class="ao-ai-badge">🤖AI</span> ${a.name}</div>
        <div class="ao-roletag">${AO_ROLE_LABEL[a.role] || a.role}${dutyLabel}</div>
        <div class="ao-progress"><div class="ao-progress-fill"></div></div>
    </div>`;
}

function aoSetAgentStatus(agentId, status) {
    const agent = aoAgents.find(a => a.id === agentId);
    if (agent) agent.status = status;
    const el = document.querySelector(`.ao-agent[data-agent-id="${agentId}"]`);
    if (el) {
        el.classList.remove('st-idle', 'st-running', 'st-done', 'st-error');
        el.classList.add('st-' + status);
    }
    aoRefreshOrgFlow(); // 대표 7/22: 배정 흐름 모션 갱신
}

// 대표 7/22: 지시 → 담당 요원까지 조직도 연결선을 진한 보라색으로 흐르게 (작업 중에만).
//   현재 running인 요원들의 경로(상단 세로선 + 해당 팀 브랜치 + 요원 멤버선)에 .ao-flow 부여,
//   나머지는 제거 → 작업이 끝나면(running 해제) 모션 자동 소멸.
// 대표 7/22 v2: 마루→담당 요원까지 '하나의 연속 실선'을 좌표로 계산해 SVG로 그림.
//   가짜요소(::after) 조각 방식의 넘침·이음새 잘림 문제 해소. 스프라이트는 선 위에 그려져 깔끔.
//   경로: 마루 스프라이트 하단 → 가로 버스 Y → 담당 팀 X → 담당 요원 스프라이트 상단.
//   작업(running)이 끝나면 오버레이 제거로 모션 사라짐.
function aoRefreshOrgFlow() {
    const office = document.getElementById('ao-office');
    if (!office) return;
    const oldSvg = office.querySelector('.ao-flow-svg');
    if (oldSvg) oldSvg.remove();
    const running = Array.from(office.querySelectorAll('.ao-agent.st-running'));
    if (!running.length) return;
    const chief = aoAgents.find(a => a.role === 'chief');
    const maruEl = chief ? office.querySelector(`.ao-agent[data-agent-id="${chief.id}"]`) : null;
    if (!maruEl) return;
    const orect = office.getBoundingClientRect();
    const spr = el => el.querySelector('.ao-sprite') || el;
    const cx = el => { const r = spr(el).getBoundingClientRect(); return Math.round(r.left + r.width / 2 - orect.left); };
    const topY = el => Math.round(spr(el).getBoundingClientRect().top - orect.top);
    const botY = el => Math.round(spr(el).getBoundingClientRect().bottom - orect.top);
    const mX = cx(maruEl), mBot = botY(maruEl);
    // 가로 버스 Y = 마루 하단과 팀 상단의 중간 (팀 컨테이너 상단 근처)
    const teams = office.querySelector('.ao-org-teams');
    const busY = teams ? Math.round(teams.getBoundingClientRect().top - orect.top) : mBot + 22;
    let paths = '';
    running.forEach(el => {
        if (el === maruEl) return; // 마루 자신 실행이면 상단만 (경로 없음)
        const tX = cx(el), tTop = topY(el);
        // 마루 아래 → 버스Y → 담당팀 X로 가로 이동 → 담당 요원 위로 세로 (요원이 팀장 아래면 팀장 뒤로 지나감)
        const pts = `${mX},${mBot} ${mX},${busY} ${tX},${busY} ${tX},${tTop}`;
        paths += `<polyline class="ao-flow-base" points="${pts}"></polyline>`
              +  `<polyline class="ao-flow-pulse" points="${pts}"></polyline>`;
    });
    if (!paths) return;
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'ao-flow-svg');
    svg.innerHTML = paths;
    office.appendChild(svg);
}
// 창 크기 변경 시 흐름선 좌표 재계산 (한 번만 바인딩)
if (!window.__aoFlowResizeBound) {
    window.__aoFlowResizeBound = true;
    window.addEventListener('resize', () => { try { aoRefreshOrgFlow(); } catch (e) { /* 무시 */ } });
}

function aoAgentElByName(name) {
    if (name === '대표' || name === '전승범' || (currentUser && name === currentUser.name)) return document.getElementById('ao-ceo-node'); // 상단 인물 = 로그인 사용자 (대표 7/26 A)
    const agent = aoAgents.find(a => a.name === name);
    return agent ? document.querySelector(`.ao-agent[data-agent-id="${agent.id}"]`) : null;
}

// 말풍선 (ms=0이면 지울 때까지 상시 표시)
function aoSay(name, text, ms = 2500) {
    const el = aoAgentElByName(name);
    if (!el) return;
    el.querySelectorAll('.ao-say').forEach(s => s.remove());
    const say = document.createElement('div');
    say.className = 'ao-say' + (ms === 0 ? ' ao-say-persist' : '');
    say.textContent = text;
    el.appendChild(say);
    if (ms > 0) setTimeout(() => say.remove(), ms);
}

function aoClearSay(name) {
    const el = aoAgentElByName(name);
    if (el) el.querySelectorAll('.ao-say').forEach(s => s.remove());
}

// 생각 중 말풍선 (💭 + 점 3개 통통 애니메이션) — 지울 때까지 상시 표시 (v5.0 UI)
function aoSayThinking(name, icon, label) {
    const el = aoAgentElByName(name);
    if (!el) return;
    el.querySelectorAll('.ao-say').forEach(s => s.remove());
    const say = document.createElement('div');
    say.className = 'ao-say ao-say-persist ao-say-think';
    say.innerHTML = icon + ' ' + aoEsc(label) + ' <span class="ao-think-dots"><span>·</span><span>·</span><span>·</span></span>';
    el.appendChild(say);
}

// 실행 진행률 바 (작업 단계 n/total)
function aoSetProgress(agentId, done, total) {
    const el = document.querySelector(`.ao-agent[data-agent-id="${agentId}"] .ao-progress-fill`);
    if (!el) return;
    const pct = total > 0 ? Math.min(100, Math.round(done / total * 100)) : 0;
    el.style.width = pct + '%';
}

// 보고함 뱃지 (오늘 완료 보고 수)
function aoSetInboxBadge(count) {
    const badge = document.getElementById('ao-inbox-badge');
    if (!badge) return;
    if (count > 0) { badge.textContent = count > 99 ? '99+' : count; badge.style.display = ''; }
    else badge.style.display = 'none';
}

// 서류/보고서 아이콘 이동 애니메이션 (1.5차: 조직도 연결선을 따라 직각 경로)
function aoFlyDoc(fromEl, toEl, icon = '📋') {
    const fly = document.getElementById('ao-doc-fly');
    const office = document.getElementById('ao-office');
    if (!fly || !office || !fromEl || !toEl) return;
    const oRect = office.getBoundingClientRect();
    const f = fromEl.getBoundingClientRect();
    const t = toEl.getBoundingClientRect();
    const fx = f.left - oRect.left + f.width / 2 - 11;
    const fy = f.top - oRect.top - 6;
    const tx = t.left - oRect.left + t.width / 2 - 11;
    const ty = t.top - oRect.top - 6;
    const midY = (fy + ty) / 2; // 두 계층 사이 연결선 높이
    fly.textContent = icon;
    fly.style.transition = 'none';
    fly.style.display = 'block';
    fly.style.left = fx + 'px';
    fly.style.top = fy + 'px';
    const seg = (x, y) => {
        fly.style.transition = 'left .3s ease-in-out, top .3s ease-in-out';
        fly.style.left = x + 'px';
        fly.style.top = y + 'px';
    };
    requestAnimationFrame(() => {
        seg(fx, midY);                        // │ 세로 (연결선 진입)
        setTimeout(() => seg(tx, midY), 320); // ─ 가로 (연결선 따라 이동)
        setTimeout(() => seg(tx, ty), 640);   // │ 세로 (도착)
    });
}

// ---- 실행 ----
window.aoRunAgent = async function(agentId) {
    try {
        // 현재 사업장 필터를 함께 전달 (세미: 법인 정산 조회 / 오션라운지는 데이터 없음 안내)
        const res = await api('/api/agent-office/agents/' + agentId + '/run', 'POST', { workplace: aoBiz });
        showToast(res.message);
        aoActiveRun = { runId: res.run.id, agentId, stepCount: 0 };
        aoSetAgentStatus(agentId, 'running');
        aoStartRunPolling();
        // 모달 진행 영역 초기화
        const prog = document.getElementById('ao-detail-progress');
        if (prog) { prog.style.display = ''; prog.querySelector('.ao-prog-list').innerHTML = ''; }
        const runBtn = document.getElementById('ao-detail-run-btn');
        if (runBtn) { runBtn.disabled = true; runBtn.textContent = '⏳ 실행 중...'; }
    } catch (err) {
        akmAlert(err.message);
    }
};

function aoStartRunPolling() {
    clearInterval(aoRunPollTimer);
    aoRunPollTimer = setInterval(async () => {
        if (!aoActiveRun) { clearInterval(aoRunPollTimer); return; }
        try {
            const data = await api('/api/agent-office/runs/' + aoActiveRun.runId);
            const run = data.run;
            aoHandleRunUpdate(run);
            if (run.status !== 'running') {
                clearInterval(aoRunPollTimer);
                aoAppendLiveLogHtml(aoRunPreviewLine(run)); // 결과 미리보기 라인 (클릭 → 보고서)
                const finishedAgentId = aoActiveRun.agentId;
                aoActiveRun = null;
                // 마루(기획팀 실장) 시험 중/생각 중 말풍선 정리
                const finishedAgent = aoAgents.find(a => a.id === finishedAgentId);
                if (finishedAgent && finishedAgent.role === 'chief') aoClearSay(finishedAgent.name);
                aoSetAgentStatus(finishedAgentId, run.status === 'done' ? 'done' : 'error');
                // 대표 7/22: 완료·오류 모두 잠시 표시 후 대기(idle)로 복귀 — 오류 마크가 조직도에 계속 남던 것 해소
                setTimeout(() => aoSetAgentStatus(finishedAgentId, 'idle'), run.status === 'done' ? 3000 : 6000);
                aoSetProgress(finishedAgentId, 0, 3); // 진행률 초기화 (다음 실행 대비)
                aoRefreshGrowth();
                aoFinishDetailProgress(run);
            }
        } catch (e) { console.error('run 폴링 실패:', e); }
    }, 1000);
}

function aoHandleRunUpdate(run) {
    if (!aoActiveRun) return;
    const steps = run.steps || [];
    const fresh = steps.slice(aoActiveRun.stepCount);
    aoActiveRun.stepCount = steps.length;
    fresh.forEach(step => {
        aoAppendLiveLog(step);
        aoAppendDetailProgress(step);
        aoAnimateStep(step, run);
    });
}

// 지시 전달 흐름 애니메이션 (마스터 지시문 2절 ②~⑤)
function aoAnimateStep(step, run) {
    const workerName = run.agent_name;
    const worker = aoAgents.find(a => a.name === workerName);
    const mgr = worker ? aoAgents.find(a => a.team === worker.team && a.role === 'manager') : null;
    const managerEl = mgr ? aoAgentElByName(mgr.name) : null;
    const maruEl = aoAgentElByName('마루');
    const workerEl = aoAgentElByName(workerName);
    const inboxEl = document.getElementById('ao-inbox');

    switch (step.kind) {
        case 'order': {
            const ceoEl = document.getElementById('ao-ceo-node');
            if (ceoEl && maruEl) aoFlyDoc(ceoEl, maruEl, '📋');
            aoSay('마루', '📋 오더 접수');
            break;
        }
        case 'route':
            aoSay('마루', step.text);
            if (maruEl && (managerEl || workerEl)) aoFlyDoc(maruEl, managerEl || workerEl, '📋');
            break;
        case 'assign':
            aoSay(step.actor, '검토 중...');
            if (managerEl && workerEl) aoFlyDoc(managerEl, workerEl, '📋');
            break;
        case 'work':
            aoSay(workerName, step.text, 2600);
            if (aoActiveRun) {
                aoActiveRun.workCount = (aoActiveRun.workCount || 0) + 1;
                if (worker) aoSetProgress(worker.id, aoActiveRun.workCount, 3);
            }
            break;
        case 'report':
            aoSay(workerName, '✅ 완료 보고');
            if (worker) aoSetProgress(worker.id, 3, 3);
            if (workerEl) aoFlyDoc(workerEl, managerEl || maruEl || workerEl, '✅');
            break;
        case 'review':
            aoSay(step.actor, '검수 완료');
            if (managerEl && maruEl) aoFlyDoc(managerEl, maruEl, '✅');
            break;
        case 'done':
            aoSay('마루', '보고 등록');
            if (maruEl && inboxEl) aoFlyDoc(maruEl, inboxEl, '✅');
            setTimeout(() => {
                const fly = document.getElementById('ao-doc-fly');
                if (fly) fly.style.display = 'none';
                // 보고함 뱃지 +1 (도착 연출)
                const badge = document.getElementById('ao-inbox-badge');
                if (badge) {
                    const cur = badge.style.display === 'none' ? 0 : (parseInt(badge.textContent) || 0);
                    aoSetInboxBadge(cur + 1);
                    const inbox = document.getElementById('ao-inbox');
                    if (inbox) { inbox.classList.remove('ao-inbox-pop'); void inbox.offsetWidth; inbox.classList.add('ao-inbox-pop'); }
                }
            }, 1100);
            break;
    }
}

// ---- LIVE 로그 (9차: 보고서 있는 항목만 클릭 가능·📄 배지, 중간 진행 로그는 클릭 불가) ----
function aoStepLogLine(step) {
    const time = new Date(step.t).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', hour12: false });
    return `<div class="ao-log-item"><span class="ao-log-time">${time}</span> <strong>${step.actor}</strong> → ${step.text}</div>`;
}

// 완료된 실행의 결과 미리보기 라인 (클릭 → 보고서)
function aoRunPreviewLine(r) {
    const t = r.finished_at || r.started_at;
    const time = new Date(t).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', hour12: false });
    const res = r.result || {};
    const first = Array.isArray(res.lines) && res.lines.length ? res.lines[0] : '';
    const icon = r.status === 'done' ? '✅' : '❗';
    const text = aoTrunc(`${res.summary || (r.status === 'done' ? '완료' : '오류')}${first ? ' — ' + first : ''}`);
    const archived = r.is_deleted ? ' ao-log-archived' : '';
    // v5.0 UI: 완료·미확인 건은 눈에 띄는 "완료 카드" — 카드에서 바로 [✔확인] 가능 (받은편지함 사양)
    // 대표 7/22: 오류(error) 실행도 ✔확인으로 로그에서 치울 수 있게 (전엔 완료만 확인 가능 → 오류 로그가 영영 안 지워짐)
    const isDoneCard = r.status === 'done' && !r.is_deleted;
    const canArchive = (r.status === 'done' || r.status === 'error') && !r.is_deleted; // ✔ 확인 — 직원 가능 (누가 확인했는지 기록, 대표 7/26)
    const confirmBtn = canArchive
        ? `<button class="ao-fb-btn ao-card-confirm" onclick="event.stopPropagation(); aoArchiveRun(${r.id})">✔ 확인</button>` : '';
    return `<div class="ao-log-item ao-log-click ao-log-preview${archived}${isDoneCard ? ' ao-log-donecard' : ''}" data-run-id="${r.id}">
        ${confirmBtn}<span class="ao-log-time">${time}</span> ${icon} <strong>${aoEsc(r.agent_name || '')}</strong> ${aoEsc(text)}
        ${r.is_deleted ? '<span class="ao-arch-badge">확인함</span> ' : ''}<span class="ao-log-open">📄 보기</span></div>`;
}

function aoAppendLiveLogHtml(html) {
    const log = document.getElementById('ao-live-log');
    if (!log) return;
    const empty = log.querySelector('.ao-log-empty');
    if (empty) empty.remove();
    log.insertAdjacentHTML('afterbegin', html);
    while (log.children.length > 60) log.lastChild.remove();
}

function aoAppendLiveLog(step) {
    aoAppendLiveLogHtml(aoStepLogLine(step));
}

function aoEsc(s) {
    return String(s).replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));
}

/* #283(대표 실물): 문의 표 「일시」가 잘려 분이 안 보이던 문제 —
   ko-KR toLocaleString은 "08. 08. 오후 01:23"(17자)라 좁은 열에서 넘친다.
   3개 문의 표(톡톡·상품문의·고객문의) 공용 짧은 표기로 통일: "08-08 13:23"(11자·24시간·정렬 일관) */
function aoFmtDtShort(s) {
    const t = s ? new Date(s) : null;
    if (!t || isNaN(t)) return '-';
    const p = n => String(n).padStart(2, '0');
    return `${p(t.getMonth() + 1)}-${p(t.getDate())} ${p(t.getHours())}:${p(t.getMinutes())}`;
}

function aoTrunc(s, n = 95) {
    s = String(s || '');
    return s.length > n ? s.slice(0, n) + '...' : s;
}

// 대표 7/22: LIVE 로그에 대표 지시를 '원문 그대로' 깔끔하게 — 서브태스크/멀티 래퍼 문구 제거
// 대표 7/26: 멀티 배정 건은 배정 요약("톡톡 이미지(미소)")이 아니라 원지시(첫 질문)를 보여줌
function aoOriginalQuestion(s) {
    const m = String(s || '').match(/\[상세\s*조건은?\s*원지시\s*참조:\s*([\s\S]*?)\]\s*(?=\[멀티|$)/);
    return m ? m[1].trim() : aoCleanContent(s);
}
// 대표 7/26: 보고서함 질문 열 — 길면 잘라 보여주고 클릭하면 전체 펼침
window.aoToggleRunQ = function(el) {
    const full = el.getAttribute('data-full');
    if (!full) return;
    const open = el.getAttribute('data-open') === '1';
    el.textContent = open ? full.slice(0, 30) + '…' : full;
    el.setAttribute('data-open', open ? '0' : '1');
};
function aoCleanContent(s) {
    return String(s || '')
        .replace(/\s*\[상세\s*조건[\s\S]*$/, '')      // "[상세 조건은 원지시 참조: ...]" 및 그 뒤 전부
        .replace(/\s*\[멀티\s*\d+\s*\/\s*\d+[\s\S]*$/, '') // "[멀티 1/3 — 원지시 #N]"
        .trim();
}

// 접수 지시 로그 라인 (🕐 대표 → 마루: 내용 + 마루 처리 결과)
function aoOrderLogLine(o) {
    const time = aoKst(o.created_at, { hour: '2-digit', minute: '2-digit', hour12: false });
    const st = o.status || '대기';
    const stCls = st === '완료' ? 'done' : st === '오류' ? 'err' : st === '질문' ? 'ask'
        : (st === '안내' || st === '피드백' || st === '대체됨' || st === '질문종결' || st === '응답됨') ? 'info' : 'wait';
    const r = o.result || {};
    let extra = '';
    if (st === '피드백' && r.target) extra = `<div class="ao-log-sub">📚 마루 → ${aoEsc(r.target)} 피드백 전달 (${aoEsc(r.kind || '코멘트')})</div>`;
    else if (st === '완료' && r.type === 'schedule_list') extra = `<div class="ao-log-sub">📅 마루 → 대표: 일정 ${r.count}건${(r.items && r.items.length) ? ' — ' + r.items.slice(0, 3).map(aoEsc).join(' / ') + (r.count > 3 ? ' 외' : '') : ''}</div>`;
    else if (st === '완료' && r.type === 'schedule_created') extra = `<div class="ao-log-sub">✅ 마루 → 일정 ${r.count}건 등록: ${(r.items || []).slice(0, 3).map(aoEsc).join(' / ')}</div>`;
    else if (st === '완료' && r.type === 'schedule_cancelled') extra = `<div class="ao-log-sub">ℹ️ 일정 등록 취소</div>`;
    else if (st === '완료' && r.type === 'settlement_saved') extra = `<div class="ao-log-sub">💾 마루 → 정산현황 저장 (${aoEsc(r.date || '')}) · 총 합계 ${Math.round(r.total || 0).toLocaleString()}원 — ${(r.items || []).slice(0, 3).map(aoEsc).join(' / ')}</div>`;
    else if (st === '완료' && r.type === 'settlement_cancelled') extra = `<div class="ao-log-sub">ℹ️ 정산현황 저장 취소</div>`;
    else if (st === '완료' && r.type === 'multi_dispatch') extra = `<div class="ao-log-sub">🔀 마루 → 멀티 분산 ${(r.subtasks || []).length}건 동시 배정: ${(r.subtasks || []).map((s2, i2) => '①②③④⑤'[i2] + ' ' + aoEsc(aoTrunc(s2, 40))).join(' / ')}</div>`;
    else if (st === '완료' && r.type === 'answer') extra = `<div class="ao-log-sub">💬 마루: ${aoEsc(aoTrunc(r.text || '', 140))}</div>`;
    else if (st === '질문' && r.type === 'settlement_ocr_confirm') { aoSettleCache[o.id] = r; extra = `<div class="ao-log-sub">📋 <strong>${aoEsc(r.partner)}</strong> 정산관리 입력 확인 (${r.box_total}박스 · ${(r.total||0).toLocaleString()}원) <button class="ao-fb-btn" onclick="event.stopPropagation(); aoOpenSettleCache(${o.id})">확인표 열기</button></div>`; }
    else if (st === '완료' && r.type === 'settlement_saved_ocr') extra = `<div class="ao-log-sub">✅ 마루 → ${aoEsc(r.partner)} 정산관리 저장 완료 (${r.box_total}박스 · ${(r.total||0).toLocaleString()}원)</div>`;
    else if (st === '질문' && r.type === 'settlement_ocr_need_partner') extra = `<div class="ao-log-sub">📦 품목 읽음 — 거래처만 확인 필요: "효돈농협 / 대성(시온) / 기타거래처" 중 답해주세요</div>`;
    else if (r.question && (st === '질문' || st === '응답됨' || st === '대체됨' || st === '질문종결')) {
        // 마루 질문 — 튀는 테두리로 대표 질문과 구분 (대표 7/20). 미응답(질문)이면 네/아니오 버튼
        // 대표 7/21: 이미 답변한 질문(aoAnsweredQ)은 버튼 재표시 억제 — 답변 후 폴링에 버튼이 다시 그려져 "안 사라짐"·중복 클릭 유발하던 것
        // 대표 7/22: 선택지가 2개 이상이면 [1. …][2. …] 버튼으로, 아니면 네/아니오
        const choices = Array.isArray(r.choices) ? r.choices.filter(Boolean) : [];
        const btns = (st === '질문' && !aoAnsweredQ.has(o.id))
            ? (choices.length
                ? `<div class="ao-maruq-btns">${choices.map((c, i) => `<button class="ao-maruq-choice" onclick="event.stopPropagation(); aoAnswerChoice(decodeURIComponent('${encodeURIComponent(c)}'))">${i + 1}. ${aoEsc(c)}</button>`).join('')}</div>`
                : `<div class="ao-maruq-btns"><button class="ao-maruq-yes" onclick="event.stopPropagation(); aoQuickAnswer(true)">✅ 네</button><button class="ao-maruq-no" onclick="event.stopPropagation(); aoQuickAnswer(false)">✕ 아니오</button></div>`)
            : '';
        const choiceLabel = (st === '질문' && choices.length) ? ' <span style="color:#e67700;font-size:12px;">(선택지 — 눌러서 고르거나 말로 답해도 됩니다)</span>' : '';
        extra = `<div class="ao-log-sub ao-log-maruq">🤔 <strong>마루의 질문</strong>: ${aoEsc(r.question)}${choiceLabel}${btns}</div>`;
    }
    else if (st === '완료' && r.type === 'route' && r.assignee) {
        // 대표 7/22: 흐름 한눈에 — 마루 → 팀 → 요원 배정 (짧게)
        const cond = r.conditions ? [r.conditions.item_keyword, r.conditions.period].filter(Boolean).join(' · ') : '';
        extra = `<div class="ao-log-sub">🔧 마루 → ${aoEsc(r.team || '팀')} → <strong>${aoEsc(r.assignee)}</strong> 배정${cond ? ' [' + aoEsc(cond) + ']' : ''}</div>`;
    }
    else if (st === '안내' && r.notice) extra = `<div class="ao-log-sub">ℹ️ ${aoEsc(r.notice)}</div>`;
    else if (st === '오류' && r.error) extra = `<div class="ao-log-sub ao-log-suberr">⚠️ ${aoEsc(r.error)} <button class="ao-fb-btn" onclick="event.stopPropagation(); aoAckOrderError(${o.id})">✔ 확인</button></div>`;
    const runId = o.run_id || (r && r.run_id) || null;
    // 지시 #4·#6: 종결된 질문(대체됨/질문종결/응답됨)은 흐림+배지, 미응답 질문 카드엔 [✔확인] 종결 버튼
    const closed = st === '대체됨' || st === '질문종결' || st === '응답됨';
    const archivedCls = (o.run_archived || closed) ? ' ao-log-archived' : '';
    const closeBtn = (st === '질문' && !aoAnsweredQ.has(o.id))
        ? `<button class="ao-fb-btn ao-card-confirm" onclick="event.stopPropagation(); aoCloseQuestion(${o.id})">✔ 확인</button>` : '';
    // 대표 7/21: 마루/요원 답변이 이상하면 이 지시를 실패 수집함에 담기 (처리 끝난 건만 — 대기·처리중 제외)
    const failBtn = (st !== '대기' && st !== '처리중')
        ? `<button class="ao-fb-btn ao-fail-btn" title="이 답변을 실패 수집함에 담기" onclick="event.stopPropagation(); aoMarkOrderFail(${o.id}, this)">❌ 실패</button>` : '';
    const clickAttr = runId ? ` ao-log-click" data-run-id="${runId}` : '';
    return `<div class="ao-log-item ao-log-order${archivedCls}${clickAttr}">${closeBtn}${failBtn}<span class="ao-log-time">${time}</span> 🕐 <strong>${aoEsc(o.created_by || '대표')}</strong> → 마루: ${aoEsc(aoCleanContent(o.content))} <span class="ao-ord-badge ao-ord-${stCls}">[${st}]</span>${o.run_archived ? ' <span class="ao-arch-badge">확인함</span>' : ''}${closed ? ' <span class="ao-arch-badge">' + (st === '대체됨' ? '새 지시로 대체' : st === '응답됨' ? '답변으로 이어짐' : '미응답 종결') + '</span>' : ''}${extra}</div>`;
}

async function aoRefreshLog() {
    try {
        // [전체 보기] 켜면 확인(✔) 완료 건까지 포함 — 숨김이지 삭제 아님 (soft-delete 표시 원칙)
        const showAll = !!document.getElementById('ao-log-showall')?.checked;
        const [data, orderData, remData] = await Promise.all([
            api('/api/agent-office/runs?limit=30' + (showAll ? '&include_archived=true' : '')),
            api('/api/agent-office/orders?limit=15' + (showAll ? '&include_hidden=true' : '')),
            api('/api/agent-office/today-reminders').catch(() => null), // 구버전 서버 호환
        ]);
        // 3단계: 발송·할인 일정 당일/전날 리마인드 배너 (표시만 — 실제 발송은 대표 수동)
        const remBox = document.getElementById('ao-reminders');
        if (remBox) {
            const rems = (remData && remData.reminders) || [];
            if (rems.length) {
                remBox.innerHTML = rems.map(r =>
                    `<div class="ao-reminder-item">📣 <strong>${aoEsc(r.when)} 예정</strong> ${aoEsc(r.line)}</div>`).join('');
                remBox.style.display = '';
            } else remBox.style.display = 'none';
        }
        // 보고함 뱃지: 마지막으로 보고서함을 연 이후 도착한 신규 보고만 카운트 (9차)
        const seenAt = Number(localStorage.getItem('ao_inbox_seen') || 0);
        aoSetInboxBadge(data.runs.filter(r =>
            r.status === 'done' && new Date(r.finished_at || r.started_at).getTime() > seenAt).length);
        const log = document.getElementById('ao-live-log');
        if (!log) return;
        const lines = [];
        data.runs.forEach(r => {
            // 대표 7/22: 스텝 도배 제거 — 진행중이면 최신 1줄만(작업중), 완료/오류면 미리보기(클릭→보고서)
            if (r.status === 'running') {
                const steps = r.steps || [];
                const last = steps[steps.length - 1];
                if (last) lines.push({ t: last.t, html: aoStepLogLine(last) });
            } else if (r.status === 'done' || r.status === 'error') {
                lines.push({ t: r.finished_at || r.started_at, html: aoRunPreviewLine(r) });
            }
        });
        // 대표 7/22: 완료 문서 클릭 시 '나의 질문 원본'을 함께 띄우기 위한 run_id→지시 매핑
        aoOrderByRun = {};
        orderData.orders.forEach(o => {
            if (o.run_id) aoOrderByRun[o.run_id] = o.content;
            lines.push({ t: o.created_at, html: aoOrderLogLine(o) });
        });
        lines.sort((a, b) => new Date(b.t) - new Date(a.t));
        log.innerHTML = lines.length
            ? lines.slice(0, 60).map(l => l.html).join('')
            : '<div class="ao-log-empty">아직 실행 로그가 없습니다</div>';
        // ③ 마루 머리 위 질문 말풍선 (대표 7/20): 미응답 질문이 있으면 마루가 "❓ 확인해주세요!" 표시
        //    답변한 질문(aoAnsweredQ)은 서버 반영 전이라도 재표시하지 않음 (즉시 사라짐 유지)
        aoPendingMaruQ = (orderData.orders || []).find(o => o.status === '질문' && o.result && o.result.question && !aoAnsweredQ.has(o.id)) || null;
        if (aoPendingMaruQ) aoSay('마루', '❓ 확인해주세요! (눌러서 답변)', 0);
        else if (!aoActiveRun) aoClearSay('마루'); // 실행 중이면 '생각 중' 유지
    } catch (e) { console.error('로그 조회 실패:', e); }
}
let aoPendingMaruQ = null;
let aoOrderByRun = {}; // run_id → 대표 지시 원문 (보고서 모달에서 원본 질문 표시용)

function aoStartLogPolling() {
    clearInterval(aoLogPollTimer);
    aoLogPollTimer = setInterval(() => {
        if (!aoPageActive()) { clearInterval(aoLogPollTimer); return; }
        if (aoActiveRun) return; // 실행 중엔 run 폴링이 로그를 채움
        aoRefreshLog();
        aoRefreshAgentsStatusOnly();
    }, 8000);
}

async function aoRefreshAgentsStatusOnly() {
    try {
        const data = await api('/api/agent-office/agents');
        data.agents.forEach(fresh => {
            const cur = aoAgents.find(a => a.id === fresh.id);
            if (cur && cur.status !== fresh.status) aoSetAgentStatus(fresh.id, fresh.status);
            if (cur) { cur.last_run = fresh.last_run; cur.last_run_at = fresh.last_run_at; }
        });
    } catch (e) { /* 무시 */ }
}

// ---- 에이전트 상세 패널 ----
// 대표 7/21: 직원별 특징을 같은 형식으로. 큐레이션 1줄 (요원 성격·강점)
const AO_TRAIT = {
    maru: '지시를 정확히 이해해 담당 요원에게 배정하는 AI 실장. 애매하면 추측하지 않고 되물으며, 확인 안 된 답변엔 대화를 이어 배정합니다.',
    semi: '정산현황·품목별 금액·매출을 0원 코드로 정확히 집계하는 회계 조회 담당. 없는 데이터는 지어내지 않습니다.',
    hansu: '세미의 집계를 다시 검산하고 마진을 따지는 재무팀장. 오차는 자동 보정 없이 있는 그대로 🧮로 보고합니다.',
    geulsaem: '문자·톡톡·상세페이지 카피를 쓰는 카피라이터. 대표 지시가 최우선 근거이며, "다시 써줘"에 새 안을 재생성합니다.',
    miso: '이미지·영상 시안과 프롬프트를 만들고 Gemini로 직접 생성하는 디자이너. 생성은 건별 대표 승인 후에만.',
    yeri: '인스타그램 전담 — 계정 아이디 추천·첫 영상 방향·릴스 대본·게시물 문구·해시태그를 만듭니다. 성과 분석은 대표가 준 데이터가 있을 때만 (수치는 지어내지 않음). 실제 이미지·영상 생성은 미소.',
    jiyul: '노무·법률을 노무지침만 근거로 자문하는 법무팀장. 법인(5인↑)/오션라운지(5인↓)를 구분하고, 지침 밖은 노무사 확인을 안내합니다.',
    gian: '대표 미팅 내용을 7항목 기획 보고서로 정리하는 기획자. 실물 산출물을 함께 냅니다.',
    mirae: '개발 백로그와 버전 변경사항을 관리하는 개발팀장.',
    hangyeol: '(보관) 마케팅 검수 팀장 — 현재 비활성입니다. 최종 검토는 대표가 직접 합니다.',
};
// 실제로 연결된(작동하는) 도구만 표기 — 없으면 도구 섹션 미표기 (대표 7/21)
const AO_LIVE_TOOLS = {
    miso: ['🎨 Gemini 이미지 생성', '🎬 Veo 영상 생성'],
};
window.openAoDetail = async function(agentId) {
    // ④ 마루 클릭 시 미응답 질문이 있으면 답변 모달 먼저 (대표 7/20)
    const clicked = aoAgents.find(a => a.id === agentId);
    if (clicked && clicked.role === 'chief' && aoPendingMaruQ) { aoOpenMaruQuestion(); return; }
    let data;
    try {
        data = await api('/api/agent-office/agents/' + agentId);
    } catch (err) { return akmAlert(err.message); }
    const agent = data.agent, tools = data.tools, lessons = data.lessons, runs = data.runs;
    const feedbackList = data.feedback || [];
    const lessonProposals = lessons.filter(l => l.status === '제안');
    const activeLessons = lessons.filter(l => l.status === 'active');
    const color = AO_COLORS[agent.code] || '#1B3A6B';
    const lastDone = runs.find(r => r.status === 'done');
    const resultLines = (lastDone && lastDone.result && lastDone.result.lines) ||
        (lastDone && lastDone.result && lastDone.result.summary ? [lastDone.result.summary] : []);
    const isRunning = agent.status === 'running' || (aoActiveRun && aoActiveRun.agentId === agent.id);

    // 대표 7/21: 역량 점검·지금 실행·"팀장 실행 예정"·미팅 입력 제거 (불필요). 마루만 지시 안내 박스, 나머지는 배정 안내 1줄
    const actionHtml = agent.role === 'chief'
        ? `<div class="ao-placeholder-box">
                <div style="font-weight:600;font-size:13px;">💬 하단 입력바로 지시하면 마루가 즉시 분석·배정합니다 <span class="ao-soon-badge" style="background:#2F9E44;color:#fff;">🤖 AI 연결됨</span></div>
                <div id="ao-maru-orders" style="font-size:12px;color:var(--text-mid);margin-top:4px;">대기 지시 확인 중...</div>
            </div>`
        : `<div class="ao-placeholder-box ao-soon-note">💬 대표가 지시하면 마루가 이 요원에게 배정합니다</div>`;

    const knowledge = agent.knowledge_files || [];
    const liveTools = AO_LIVE_TOOLS[agent.code] || [];
    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay';
    overlay.id = 'ao-detail-overlay';
    overlay.innerHTML = `
        <div class="modal ao-detail-modal">
            <button class="modal-close" onclick="this.closest('.modal-overlay').remove()">×</button>
            <div class="ao-detail-head">
                <div class="ao-detail-avatar" style="background:${color};">${agent.name.charAt(0)}</div>
                <div>
                    <h3 style="margin:0;"><span class="ao-ai-badge">🤖AI</span> ${agent.name} <small style="color:var(--text-mid);">${AO_ROLE_LABEL[agent.role]}${agent.duty ? ' · ' + agent.duty : ''}</small></h3>
                    <div class="ao-detail-meta">${agent.team} · ${agent.workplace} · 상태: <strong class="ao-status-${agent.status}">${AO_STATUS_LABEL[agent.status] || agent.status}</strong>
                    ${agent.last_run_at ? ' · 마지막 실행 ' + aoKst(agent.last_run_at) : ''}</div>
                </div>
            </div>
            <h4 class="ao-sec-title">🧑‍💼 특징</h4>
            <div class="ao-result-box">${aoEsc(AO_TRAIT[agent.code] || agent.description || '')}</div>
            ${knowledge.length ? `<h4 class="ao-sec-title">📖 지식 문서</h4>
            <div class="ao-tool-list">${knowledge.map(k => '<span class="ao-knowledge-badge">' + aoEsc(k) + '</span>').join('')}</div>` : ''}
            ${liveTools.length ? `<h4 class="ao-sec-title">🛠 도구</h4>
            <div class="ao-tool-list">${liveTools.map(t => '<span class="ao-tool-badge">' + aoEsc(t) + '</span>').join('')}</div>` : ''}
            ${actionHtml}
            <div id="ao-detail-progress" style="display:${isRunning ? '' : 'none'};">
                <h4 class="ao-sec-title">⚙️ 진행상황</h4>
                <div class="ao-prog-list"></div>
            </div>
            <h4 class="ao-sec-title">📚 학습 노트 <small style="color:#aaa;">(활성 ${activeLessons.length} · 제안 ${lessonProposals.length})</small></h4>
            ${lessonProposals.length ? lessonProposals.map(l => `
                <div class="ao-lesson-prop">
                    <span class="ao-lesson-prop-text">🌱 [${aoEsc(l.category || '일반')}] ${aoEsc(l.lesson)}</span>
                    <span class="ao-lesson-btns">
                        <button class="ao-fb-btn ao-lesson-ok" onclick="aoApproveLesson(${l.id}, ${agent.id})">✔ 승인</button>
                        <button class="ao-fb-btn ao-lesson-no" onclick="aoDiscardLesson(${l.id}, ${agent.id})">✖ 폐기</button>
                    </span>
                </div>`).join('') : ''}
            ${activeLessons.length
                ? '<ul class="ao-lesson-list">' + activeLessons.map(l => '<li>[' + aoEsc(l.category || '일반') + '] ' + aoEsc(l.lesson) + '</li>').join('') + '</ul>'
                : (lessonProposals.length ? '' : '<div class="ao-empty-note">아직 학습 노트가 없습니다 — 실패 수집함을 함께 정리하면 교훈이 등록됩니다</div>')}
            <h4 class="ao-sec-title">🕘 최근 실행 이력</h4>
            ${runs.length
                ? '<div class="ao-run-history">' + runs.map(r => {
                    const dt = aoKst(r.started_at);
                    const dur = r.finished_at ? Math.round((new Date(r.finished_at) - new Date(r.started_at)) / 1000) + '초' : '-';
                    const stIcon = r.status === 'done' ? '✅' : r.status === 'error' ? '❗' : '⏳';
                    return '<div class="ao-run-item">' + stIcon + ' ' + dt + ' · ' + aoEsc((r.result && r.result.summary) || '진행 중') + ' <span style="color:#aaa;">(' + dur + ')</span>' + (r.is_deleted ? ' <span class="ao-arch-badge">확인함</span>' : '') + '</div>';
                }).join('') + '</div>'
                : '<div class="ao-empty-note">아직 실행 이력이 없습니다</div>'}
        </div>`;
    overlay.addEventListener('click', (e) => { if (e.target === overlay) overlay.remove(); });
    document.body.appendChild(overlay);
    if (agent.role === 'chief') aoLoadMaruOrders();
};

function aoAppendDetailProgress(step) {
    const prog = document.getElementById('ao-detail-progress');
    if (!prog) return;
    prog.style.display = '';
    const list = prog.querySelector('.ao-prog-list');
    const time = new Date(step.t).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
    list.insertAdjacentHTML('beforeend', `<div class="ao-prog-item ao-prog-${step.kind}"><span class="ao-log-time">${time}</span> ${step.actor} — ${step.text}</div>`);
    list.scrollTop = list.scrollHeight;
}

function aoFinishDetailProgress(run) {
    const runBtn = document.getElementById('ao-detail-run-btn');
    if (runBtn) {
        runBtn.disabled = false;
        runBtn.textContent = '▶ 지금 실행';
    }
    const prog = document.getElementById('ao-detail-progress');
    if (prog && run.result && run.result.summary) {
        prog.querySelector('.ao-prog-list').insertAdjacentHTML('beforeend',
            '<div class="ao-prog-item ao-prog-final">🏁 ' + run.result.summary + '</div>');
    }
}

// 피드백 한 줄 렌더 (9.5차: 종류 라벨 + 대상 보고서 + 보기 링크)
const AO_FB_LABEL = { good: '👍 좋음', edited: '✏️ 수정', bad: '👎 다시', comment: '💬 코멘트', fail: '❌ 실패' };
function aoFbLine(f, withAgent) {
    const dt = aoKst(f.created_at);
    const label = AO_FB_LABEL[f.feedback_type] || '💬';
    const text = f.comment || f.corrected_output || '';
    const target = f.run_id
        ? ` <span class="ao-fb-target">— 대상: "${aoEsc(aoTrunc(f.run_summary || '실행 #' + f.run_id, 40))}"
            <button class="ao-fb-btn ao-fb-view" onclick="aoOpenReport(${f.run_id})">📄 보고서 보기</button></span>`
        : '';
    return `<div class="ao-fb-hist-item"><strong>${label}</strong>${withAgent ? ' <strong>' + aoEsc(f.agent_name) + '</strong>' : ''}
        <span class="ao-log-time">${dt}</span>${text ? ' ' + aoEsc(aoTrunc(text, 120)) : ''}${target}</div>`;
}

// ---- 9차: 성장 위젯 상세 모달 ----
// 지식 노트 / 이번 주 학습 모달 (요원별 그룹, 제안은 바로 승인/폐기)
window.aoOpenLessonsModal = async function(weekOnly) {
    let data;
    try { data = await api('/api/agent-office/lessons' + (weekOnly ? '?week=1' : '')); }
    catch (e) { return akmAlert(e.message); }
    const lessons = data.lessons || [];
    const groups = {};
    lessons.forEach(l => { (groups[l.agent_name] = groups[l.agent_name] || []).push(l); });
    const fmtD = d => d ? new Date(d).toLocaleDateString('ko-KR', { month: 'numeric', day: 'numeric' }) : '-';
    const bodyHtml = lessons.length ? Object.entries(groups).map(([name, ls]) => `
        <h4 class="ao-sec-title">🤖 ${aoEsc(name)} <small style="color:#aaa;">(${ls.length}건)</small></h4>
        ${ls.map(l => {
            // 9.5차: 교훈 출처 (원본 피드백) 표시
            const srcText = l.src_type ? (l.src_comment || l.src_corrected || '') : '';
            const src = l.src_type
                ? `<div class="ao-lesson-src">출처: ${AO_FB_LABEL[l.src_type] || '💬'}${srcText ? ' "' + aoEsc(aoTrunc(srcText, 60)) + '"' : ''}${l.src_run_id ? ` <button class="ao-fb-btn ao-fb-view" onclick="aoOpenReport(${l.src_run_id})">📄 보고서</button>` : ''}</div>`
                : '';
            return l.status === '제안' ? `
            <div class="ao-lesson-prop">
                <span class="ao-lesson-prop-text">🌱 [${aoEsc(l.category || '일반')}] ${aoEsc(l.lesson)}${src}</span>
                <span class="ao-lesson-btns">
                    <button class="ao-fb-btn ao-lesson-ok" onclick="aoModalLessonAct(${l.id}, 'approve', ${weekOnly})">✔ 승인</button>
                    <button class="ao-fb-btn ao-lesson-no" onclick="aoModalLessonAct(${l.id}, 'discard', ${weekOnly})">✖ 폐기</button>
                </span>
            </div>` : `
            <div class="ao-lesson-row">✅ [${aoEsc(l.category || '일반')}] ${aoEsc(l.lesson)}
                <span class="ao-lesson-meta">활성 · 승인 ${fmtD(l.approved_at)}</span>${src}</div>`;
        }).join('')}`).join('')
        : `<div class="ao-empty-note">${weekOnly ? '이번 주 활성화된 교훈이 없습니다' : '등록된 교훈이 없습니다 — 피드백이 쌓이면 제안이 올라옵니다'}</div>`;
    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay';
    overlay.id = 'ao-lessons-overlay';
    overlay.innerHTML = `<div class="modal ao-detail-modal">
        <button class="modal-close" onclick="this.closest('.modal-overlay').remove()">×</button>
        <h3 style="margin:0 0 8px;">${weekOnly ? '🌱 이번 주 학습' : '📚 지식 노트 전체'} <small style="color:var(--text-mid);">(${lessons.length}건)</small></h3>
        ${weekOnly ? '' : `<div class="ao-week-line">🌱 이번 주 +${aoWeekLessons}건</div>`}
        ${bodyHtml}
    </div>`;
    overlay.addEventListener('click', e => { if (e.target === overlay) overlay.remove(); });
    document.body.appendChild(overlay);
};

window.aoModalLessonAct = async function(id, act, weekOnly) {
    if (act === 'discard' && !confirm('이 교훈 제안을 폐기할까요?')) return;
    try {
        const res = await api('/api/agent-office/lessons/' + id + '/' + act, 'POST');
        showToast(res.message);
        const ov = document.getElementById('ao-lessons-overlay');
        if (ov) ov.remove();
        aoOpenLessonsModal(weekOnly);
        aoRefreshGrowth();
    } catch (e) { akmAlert(e.message); }
};

// 실패 수집함 모달 (대표 7/21 전면 개편): 실패(fail)만 표시 — 내 질문 + 마루/요원 답변, 길면 …+클릭 전체보기, 항목별 삭제.
//   피드백 이력(칭찬·수정·코멘트)은 제거 (현재 불필요). 쌓이면 대표가 "실패수집함 정리하자"로 함께 학습.
let aoFailData = {};
window.aoExtractAnswer = function(orig) {
    if (!orig) return '';
    const s = String(orig);
    if (s[0] === '{') { // 구버전은 run 결과 JSON일 수 있음 — 요약만 추출
        try { const o = JSON.parse(s); return (o.report && (o.report.conclusion || o.summary)) || o.summary || (Array.isArray(o.lines) ? o.lines.join(' / ') : '') || ''; }
        catch (e) { return s; }
    }
    return s;
};
window.aoOpenFeedbackModal = async function() {
    let data;
    try { data = await api('/api/agent-office/feedback'); }
    catch (e) { return akmAlert(e.message); }
    const fails = (data.feedback || []).filter(f => f.feedback_type === 'fail');
    aoFailData = {};
    const itemHtml = f => {
        const q = (f.comment || '').trim();
        const a = (aoExtractAnswer(f.original_output) || f.run_summary || '').trim();
        aoFailData[f.id] = { q, a };
        const full = `Q. ${q || '(질문 기록 없음)'}\nA. ${a || '(답변 기록 없음)'}`;
        const isLong = full.length > 90;
        const short = isLong ? full.slice(0, 90) + ' …' : full;
        return `<div class="ao-fb-hist-item" style="display:flex;gap:8px;align-items:flex-start;">
            <span style="flex:1;min-width:0;">
                ❌ <span class="ao-log-time">${aoKst(f.created_at)}</span> <strong>${aoEsc(f.agent_name)}</strong>${f.created_by ? ` <span class="text-muted" style="font-size:11px;">표시: ${aoEsc(f.created_by)}</span>` : ''}
                <div id="ao-failtxt-${f.id}" style="white-space:pre-wrap;word-break:break-word;margin-top:2px;${isLong ? 'cursor:pointer;' : ''}" data-open="0" ${isLong ? `onclick="aoToggleFailText(${f.id}, this)"` : ''}>${aoEsc(short)}${isLong ? ' <span style="color:#3b82f6;font-size:12px;">[전체보기]</span>' : ''}</div>
            </span>
            <button class="ao-fb-btn" style="flex-shrink:0;" title="이 실패 항목 삭제" onclick="aoDeleteFail(${f.id})">🗑</button>
        </div>`;
    };
    const body = fails.length
        ? fails.map(itemHtml).join('')
        : '<div class="ao-empty-note">수집된 실패가 없습니다 — 마루 답변이 이상하면 라이브 로그의 [❌ 실패] 또는 보고서의 [❌ 실패 표시]를 눌러주세요</div>';
    document.querySelectorAll('.ao-feedback-overlay').forEach(e => e.remove());
    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay ao-feedback-overlay';
    overlay.innerHTML = `<div class="modal ao-detail-modal">
        <button class="modal-close" onclick="this.closest('.modal-overlay').remove()">×</button>
        <h3 style="margin:0 0 8px;">🧰 실패 수집함 <small style="color:var(--text-mid);">(${fails.length}건 — 쌓이면 "실패수집함 정리하자"로 함께 학습)</small></h3>
        <div style="max-height:64vh;overflow-y:auto;">${body}</div>
    </div>`;
    overlay.addEventListener('click', e => { if (e.target === overlay) overlay.remove(); });
    document.body.appendChild(overlay);
};
// 길면 …접힘 ↔ 전체보기 토글 (대표 7/21)
window.aoToggleFailText = function(id, el) {
    const d = aoFailData[id]; if (!d) return;
    const full = `Q. ${d.q || '(질문 기록 없음)'}\nA. ${d.a || '(답변 기록 없음)'}`;
    if (el.dataset.open === '1') {
        const short = full.length > 90 ? full.slice(0, 90) + ' …' : full;
        el.innerHTML = aoEsc(short) + ' <span style="color:#3b82f6;font-size:12px;">[전체보기]</span>';
        el.dataset.open = '0';
    } else {
        el.innerHTML = aoEsc(full) + ' <span style="color:var(--text-mid);font-size:12px;">[접기]</span>';
        el.dataset.open = '1';
    }
};
// 실패 항목 삭제 (대표 7/21: 잘못 눌렸거나 필요 없어진 건 제거)
window.aoDeleteFail = async function(id) {
    if (!confirm('이 실패 항목을 삭제할까요?')) return;
    try {
        await api('/api/agent-office/feedback/' + id + '/delete', 'POST');
        showToast('🗑 삭제했습니다');
        aoOpenFeedbackModal();
        aoRefreshGrowth();
    } catch (e) { akmAlert(e.message); }
};

// ---- 9차: 보고서 보관/복원 (soft-delete — 피드백·학습 노트 무영향) ----
window.aoArchiveRun = async function(runId) {
    try {
        const res = await api('/api/agent-office/runs/' + runId + '/archive', 'POST');
        showToast('✔ ' + res.message);
        aoLoadReports();
        aoRefreshLog();
    } catch (e) { akmAlert(e.message); }
};
// 대표 7/22: LIVE 로그 일괄 정리 — 현재 로그의 완료·오류 실행을 모두 확인 처리(숨김, 삭제 아님)
window.aoClearLog = async function() {
    try {
        const data = await api('/api/agent-office/runs?limit=100');
        const targets = (data.runs || []).filter(r => (r.status === 'done' || r.status === 'error') && !r.is_deleted);
        if (!targets.length) { showToast('정리할 완료·오류 기록이 없습니다'); return; }
        if (!confirm(`완료·오류 기록 ${targets.length}건을 로그에서 치울까요?\n(삭제가 아니라 숨김입니다 — "전체 보기"에서 다시 볼 수 있어요)`)) return;
        // 순차 처리 (서버 부담 최소화). 실패 건은 건너뜀
        let ok = 0;
        for (const r of targets) {
            try { await api('/api/agent-office/runs/' + r.id + '/archive', 'POST'); ok++; } catch (e) { /* 개별 실패 무시 */ }
        }
        showToast(`🧹 ${ok}건 정리 완료`);
        aoLoadReports();
        aoRefreshLog();
    } catch (e) { akmAlert(e.message); }
};
window.aoRestoreRun = async function(runId) {
    try {
        const res = await api('/api/agent-office/runs/' + runId + '/unarchive', 'POST');
        showToast('↩️ ' + res.message);
        aoLoadReports();
        aoRefreshLog();
    } catch (e) { akmAlert(e.message); }
};

// 10차: 역량 점검 실행 (자동 수정 없음 — 보고서만 등록)
window.aoRunCapabilityTest = async function() {
    if (!confirm('전 요원 역량 점검을 시작할까요? (약 2~3분 소요, AI 호출 비용 발생)')) return;
    try {
        const res = await api('/api/agent-office/capability-test', 'POST');
        showToast('🧪 ' + res.message);
        const overlay = document.getElementById('ao-detail-overlay');
        if (overlay) overlay.remove();
        const maru = aoAgents.find(a => a.role === 'chief');
        if (maru && res.run) {
            aoActiveRun = { runId: res.run.id, agentId: maru.id, stepCount: 0 };
            aoSetAgentStatus(maru.id, 'running');
            aoSayThinking(maru.name, '📝', '시험 중'); // 점검 완료까지 상시 표시
            aoStartRunPolling();
        }
    } catch (err) { akmAlert(err.message); }
};

// 보고함 클릭 → 보고서함 탭으로 이동
window.aoGoReports = function() {
    const tab = document.querySelector('.ao-view-tab[data-view="reports"]');
    if (tab) tab.click();
};

// 카피 본문 복사 (알리고 붙여넣기용)
window.aoCopyText = async function(elId) {
    const el = document.getElementById(elId);
    if (!el) return;
    const text = el.textContent;
    try {
        await navigator.clipboard.writeText(text);
        showToast('📋 카피 복사 완료 — 알리고에 붙여넣으세요');
    } catch (e) {
        // 구형 브라우저 폴백
        const ta = document.createElement('textarea');
        ta.value = text;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
        showToast('📋 카피 복사 완료');
    }
};

// ---- 피드백 (👍 / ✏️수정 / 👎 / 💬) ----
window.aoSendFeedback = async function(agentId, runId, type) {
    let comment = '', corrected = '';
    if (type === 'bad') {
        comment = prompt('어떤 점이 아쉬웠나요? (교훈 기록을 위해 필수)');
        if (!comment || !comment.trim()) return;
    }
    if (type === 'comment') {
        comment = prompt('코멘트를 입력해주세요');
        if (!comment || !comment.trim()) return;
    }
    if (type === 'edited') {
        corrected = prompt('대표님 수정본을 붙여넣어 주세요 (원본과 비교해 교훈 추출용)');
        if (corrected === null) return;
    }
    try {
        await api('/api/agent-office/feedback', 'POST', {
            agent_id: agentId, run_id: runId, feedback_type: type, comment: comment, corrected_output: corrected,
        });
        const agentName = (aoAgents.find(a => a.id === agentId) || {}).name;
        if (agentName) {
            aoSay(agentName, type === 'good'
                ? '감사합니다! 😊'
                : '피드백 감사합니다! 교훈으로 정리해서 다음 작업부터 반영할게요 📚', 6000);
        }
        showToast(type === 'good' ? '피드백이 기록되었습니다 👍' : '피드백 기록 — 교훈 후보 정리 중 📚 (마루 패널에서 승인)');
        aoRefreshGrowth();
    } catch (err) { akmAlert(err.message); }
};

// [❌ 실패 표시] 원탭 — 실패 수집함 적재 (대표 7/21: 사유 프롬프트 제거, 질문+답변 자동 캡처. 나중에 함께 정리·학습)
window.aoMarkFail = async function(agentId, runId, btnEl) {
    try {
        const res = await api('/api/agent-office/feedback', 'POST', {
            agent_id: agentId, run_id: runId, feedback_type: 'fail',
        });
        showToast('🧰 ' + res.message);
        if (btnEl) { btnEl.disabled = true; btnEl.textContent = '❌ 수집됨'; }
        aoRefreshGrowth();
    } catch (err) { akmAlert(err.message); }
};
// [❌ 실패] 라이브 로그용 — 마루/요원 답변(오더)을 질문+답변째 실패 수집함에 담기 (대표 7/21)
window.aoMarkOrderFail = async function(orderId, btnEl) {
    try {
        const res = await api('/api/agent-office/feedback', 'POST', { order_id: orderId, feedback_type: 'fail' });
        showToast('🧰 ' + res.message);
        if (btnEl) { btnEl.disabled = true; btnEl.textContent = '❌ 담김'; }
        aoRefreshGrowth();
    } catch (err) { akmAlert(err.message); }
};

// 교훈 승인/폐기 (성장시스템 3절 — 대표 승인 시에만 활성)
window.aoApproveLesson = async function(lessonId, agentId) {
    try {
        const res = await api('/api/agent-office/lessons/' + lessonId + '/approve', 'POST');
        showToast('✔ ' + res.message);
        const overlay = document.getElementById('ao-detail-overlay');
        if (overlay) overlay.remove();
        openAoDetail(agentId);
        aoRefreshGrowth();
    } catch (err) { akmAlert(err.message); }
};
window.aoDiscardLesson = async function(lessonId, agentId) {
    if (!confirm('이 교훈 제안을 폐기할까요?')) return;
    try {
        const res = await api('/api/agent-office/lessons/' + lessonId + '/discard', 'POST');
        showToast('✖ ' + res.message);
        const overlay = document.getElementById('ao-detail-overlay');
        if (overlay) overlay.remove();
        openAoDetail(agentId);
        aoRefreshGrowth();
    } catch (err) { akmAlert(err.message); }
};

// ---- 보고서함 ----
// #469: 창구(클코)가 처리한 실행은 첫 단계의 행위자가 '클코' — 보고서함 표기용
function aoRunIsDesk(r) { const s = r && Array.isArray(r.steps) ? r.steps[0] : null; return !!(s && s.actor === '클코'); }
function aoRunWho(r) { return aoRunIsDesk(r) ? '클코' : (r.agent_name || ''); }
async function aoLoadReports() {
    const team = document.getElementById('ao-report-team').value;
    const agentId = document.getElementById('ao-report-agent').value;
    const from = document.getElementById('ao-report-from').value;
    const to = document.getElementById('ao-report-to').value;
    const includeArchived = document.getElementById('ao-report-archived')?.checked;
    const params = new URLSearchParams({ limit: 100 });
    if (team) params.set('team', team);
    if (agentId) params.set('agent_id', agentId);
    if (from) params.set('from', from);
    if (to) params.set('to', to);
    if (includeArchived) params.set('include_archived', 'true');
    try {
        const data = await api('/api/agent-office/runs?' + params.toString());
        const tbody = document.getElementById('ao-report-tbody');
        if (!data.runs.length) {
            tbody.innerHTML = '<tr><td colspan="9" class="ao-log-empty">조회된 실행 이력이 없습니다</td></tr>';
            return;
        }
        tbody.innerHTML = data.runs.map(r => {
            const dt = aoKst(r.started_at, { year: '2-digit', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
            const dur = r.finished_at ? Math.round((new Date(r.finished_at) - new Date(r.started_at)) / 1000) + '초' : '-';
            const stBadge = r.status === 'done' ? '<span class="ao-st-badge ao-st-badge-done">완료</span>'
                : r.status === 'error' ? '<span class="ao-st-badge ao-st-badge-err">오류</span>'
                : '<span class="ao-st-badge ao-st-badge-run">실행중</span>';
            const hasReport = r.result && r.result.report;
            const archived = !!r.is_deleted;
            const archBtn = archived
                ? (currentUser?.role === 'admin' ? '<button class="ao-fb-btn" onclick="aoRestoreRun(' + r.id + ')">↩️ 다시 보기</button>' : '-')
                : '<button class="ao-fb-btn" onclick="aoArchiveRun(' + r.id + ')">✔ 확인</button>';
            // 대표 7/26: 질문 열 — 30자 넘으면 잘라 표시, 클릭하면 전체 펼침
            const q = aoOriginalQuestion(r.question || '');
            const qCell = !q ? '-'
                : q.length <= 30 ? aoEsc(q)
                : '<span style="cursor:pointer;" title="클릭하면 전체 질문 표시" data-full="' + aoEsc(q) + '" data-open="0" onclick="aoToggleRunQ(this)">' + aoEsc(q.slice(0, 30)) + '…</span>';
            return '<tr class="' + (archived ? 'ao-run-archived' : '') + '">' +
                '<td>' + dt + (archived ? ' <span class="ao-arch-badge">확인함' + (r.archived_by ? '·' + aoEsc(r.archived_by) : '') + '</span>' : '') + '</td>' +
                '<td><span class="ao-ai-badge">🤖AI</span> ' + aoEsc(aoRunWho(r)) + '</td>' +
                '<td>' + (aoRunIsDesk(r) ? '창구' : r.agent_team) + '</td>' +
                '<td>' + stBadge + '</td>' +
                '<td style="max-width:220px;white-space:pre-wrap;word-break:break-word;">' + qCell + '</td>' +
                '<td>' + ((r.result && r.result.summary) || '-') + '</td>' +
                '<td>' + dur + '</td>' +
                '<td>' + (hasReport ? '<button class="ao-fb-btn" onclick="aoOpenReport(' + r.id + ')">📄 보고서</button>' : '-')
                    + (r.result && r.result.report && r.result.report.file_id
                        ? ' <button class="ao-fb-btn" onclick="aoDownloadFile(' + r.result.report.file_id + ')">📎 다운로드</button>' : '') + '</td>' +
                '<td>' + archBtn + '</td>' +
                '</tr>';
        }).join('');
    } catch (err) { akmAlert(err.message); }
}

// ---- 상세 보고서 모달 (2차: 세미 정산 보고서 — 표 형태) ----
window.aoOpenReport = async function(runId) {
    let run;
    try {
        run = (await api('/api/agent-office/runs/' + runId)).run;
    } catch (err) { return akmAlert(err.message); }
    const rep = (run.result && run.result.report) || null;
    if (!run.result) return akmAlert('아직 결과가 없는 실행입니다 (진행 중이거나 기록 없음)');

    const dt = aoKst(run.started_at, { year: 'numeric', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' });
    // v5.2 (지시 #38) + 지시 #44: 팀장 검수 블록 (검수 4문) — ⚠️보완이어도 숨기지 않고 표시 (최종 판단은 대표)
    const aoReviewBlock = rev => {
        if (!rev) return '';
        const who = aoEsc(rev.reviewer || '한결');
        if (rev.error) return `<div class="ao-review-box ao-review-warn">🔍 ${who} 검수: ${aoEsc(rev.error)}</div>`;
        const pass = rev.verdict === '통과';
        return `<div class="ao-review-box ${pass ? 'ao-review-ok' : 'ao-review-warn'}">
            <div class="ao-review-head">🔍 ${who} 검수: ${pass ? '✅ 통과' : '⚠️ 보완 의견'} <small style="color:var(--text-mid);">(최종 판단은 대표님)</small></div>
            ${rev.comment ? `<div class="ao-review-item">💬 ${aoEsc(rev.comment)}</div>` : ''}
            ${(rev.items || []).map(it => `<div class="ao-review-item">${it.ok ? '✅' : '⚠️'} <strong>${aoEsc(it.name)}</strong> — ${aoEsc(it.comment || '')}</div>`).join('')}
            ${(rev.fill_items || []).length ? `<div class="ao-review-item">✏️ <strong>대표가 채울 항목:</strong> ${rev.fill_items.map(aoEsc).join(', ')}</div>` : ''}
            ${rev.suggestion ? `<div class="ao-review-sug">💡 수정 제안: ${aoEsc(rev.suggestion)}<br><small style="color:var(--text-mid);">반영하려면 지시 입력바에 "수정 반영해줘"라고 지시해주세요 (1회 재작성)</small></div>` : ''}
        </div>`;
    };
    // 지시 #44: 한수 검산 블록 (0원 코드 검산 — 자동 보정 없음, 오차 있는 그대로)
    const aoAuditBlock = ac => {
        if (!ac) return '';
        return `<div class="ao-review-box ${ac.ok ? 'ao-review-ok' : 'ao-review-warn'}">
            <div class="ao-review-head">🧮 한수 검산: ${ac.ok ? '✅ 일치' : `⚠️ 오차 ${Math.round(ac.diff_won || 0).toLocaleString()}원`} <small style="color:var(--text-mid);">(순수 코드 재검산 — 자동 보정 없음)</small></div>
            ${(ac.checks || []).map(c => `<div class="ao-review-item">${c.ok ? '✅' : '⚠️'} ${aoEsc(c.name)}${c.note ? ' — ' + aoEsc(c.note) : ''}</div>`).join('')}
        </div>`;
    };
    let body = '';
    if (!rep) {
        // 상세 report가 없는 실행 — 요약·결과 줄만 표시 (로그 클릭으로도 열리게)
        body = `<div class="ao-result-box">${((run.result && run.result.lines) || []).map(l => '<div>· ' + aoEsc(l) + '</div>').join('') || '<div>· 결과 요약 없음</div>'}</div>`;
    } else

    if (rep.no_data) {
        body = `<div class="ao-placeholder-box ao-soon-note">📭 ${aoEsc(rep.note || '데이터 없음')}</div>`;
    } else if (rep.type === 'geulsaem_copy') {
        // 4차: 글샘 카피 보고서 — [복사] 버튼으로 알리고에 바로 붙여넣기
        const missing = rep.missing_fields || [];
        body = `
        ${aoReviewBlock(rep.review)}
        ${rep.date_warning ? `<div class="ao-review-box ao-review-warn">${aoEsc(rep.date_warning)}</div>` : ''}
        ${missing.length ? `<div class="ao-missing-box">✏️ <strong>채워야 할 항목:</strong> ${missing.map(aoEsc).join(', ')}
            <span style="color:var(--text-mid);font-size:11px;">— 본문의 [ ] 자리표시를 채운 뒤 발송하세요</span></div>` : ''}
        ${rep.title_error ? `<div class="ao-soon-note" style="margin-bottom:6px;">⚠️ ${aoEsc(rep.title_error)}</div>` : ''}
        <h4 class="ao-sec-title">✍️ ${aoEsc(rep.channel)} 카피${(() => {
            // 지시 #39: 구 저장분(run #60 등) 방어 — 제목에 파편 흔적이 있으면 노출하지 않고 사유 표시
            const t = String(rep.title || '');
            if (!t) return '';
            if (/[<>{}[\]]|antml|parameter/i.test(t)) return ' · <small style="color:#b45309;">제목 추출 실패 (오염 파편 — 본문은 정상)</small>';
            return ` · 제목안 "${aoEsc(t)}"`;
        })()}</h4>
        ${(rep.versions || []).map((v, i) => `
            <div class="ao-copy-head"><strong>${aoEsc(v.label || ('버전 ' + (i + 1)))}</strong>
                <button class="ao-fb-btn" onclick="aoCopyText('ao-copy-${run.id}-${i}')">📋 복사</button></div>
            <pre class="ao-copy-body" id="ao-copy-${run.id}-${i}">${aoEsc(v.text)}</pre>`).join('')}
        ${rep.send_tip ? `<div class="ao-result-box" style="margin-top:10px;">💡 ${aoEsc(rep.send_tip)}</div>` : ''}
        <p class="ao-rep-note">ℹ️ ${aoEsc(rep.note || '')}${rep.char_counts ? ' · ' + aoEsc(rep.char_counts) : ''} · 모델 ${aoEsc(rep.model || '')}</p>`;
    } else if (rep.type === 'capability_test') {
        // 10차: 역량 점검 보고서
        const t = rep.totals || {};
        const fails = (rep.sections || []).flatMap(s => (s.results || []).filter(r => !r.pass).map(r => ({ agent: s.agent, ...r })));
        body = `
        <h4 class="ao-sec-title">🧪 요원별 통과율 <small style="color:var(--text-mid);">(소요 ${rep.duration_s || '-'}초)</small></h4>
        <div class="ao-report-table-wrap"><table class="ao-report-table">
            <thead><tr><th>요원</th><th>통과</th><th>통과율</th></tr></thead>
            <tbody>
                ${(t.by_agent || []).map(a => {
                    const pct = a.total ? Math.round(a.pass / a.total * 100) : 0;
                    return `<tr><td><span class="ao-ai-badge">🤖AI</span> ${aoEsc(a.agent)}</td><td>${a.pass}/${a.total}</td>
                        <td><span class="${pct === 100 ? 'ao-up' : 'ao-down'}">${pct}%</span></td></tr>`;
                }).join('')}
                <tr class="ao-partner-sum"><td><strong>전체</strong></td><td><strong>${t.pass}/${t.total}</strong></td>
                    <td><strong>${t.total ? Math.round(t.pass / t.total * 100) : 0}%</strong></td></tr>
            </tbody>
        </table></div>
        ${fails.length ? `
        <h4 class="ao-sec-title">❌ 실패 상세 (${fails.length}건)</h4>
        <div class="ao-report-table-wrap"><table class="ao-report-table">
            <thead><tr><th>요원</th><th>항목</th><th>기대</th><th>실제</th></tr></thead>
            <tbody>${fails.map(f => `<tr><td>${aoEsc(f.agent)}</td><td>${aoEsc(f.name)}${f.note ? '<br><small style="color:var(--text-mid);">' + aoEsc(f.note) + '</small>' : ''}</td>
                <td>${aoEsc(f.expected)}</td><td class="ao-down">${aoEsc(f.actual)}</td></tr>`).join('')}</tbody>
        </table></div>` : '<div class="ao-result-box">✅ 전 항목 통과</div>'}
        <h4 class="ao-sec-title">📋 전체 결과</h4>
        ${(rep.sections || []).map(s => `
            <div class="ao-copy-head"><strong>🤖 ${aoEsc(s.agent)} (${s.pass}/${s.total})</strong></div>
            <div class="ao-fb-history" style="max-height:200px;">${(s.results || []).map(r =>
                `<div class="ao-fb-hist-item">${r.pass ? '✅' : '❌'} ${aoEsc(r.name)} — ${aoEsc(r.actual)}</div>`).join('')}</div>`).join('')}
        ${(rep.artifacts || []).length ? `
        <h4 class="ao-sec-title">📝 생성물 원문 (글샘·미소)</h4>
        ${rep.artifacts.map((a, i) => `
            <div class="ao-copy-head"><strong>${aoEsc(a.agent)} · ${aoEsc(a.title)}</strong>
                <button class="ao-fb-btn" onclick="aoCopyText('ao-cap-${run.id}-${i}')">📋 복사</button></div>
            <pre class="ao-copy-body" id="ao-cap-${run.id}-${i}">${aoEsc(a.text)}</pre>`).join('')}` : ''}
        <h4 class="ao-sec-title">💡 개선 제안</h4>
        <div class="ao-result-box">${(rep.suggestions || []).map(s => '<div>· ' + aoEsc(s) + '</div>').join('')}</div>
        <p class="ao-rep-note">ℹ️ ${aoEsc(rep.note || '')}</p>`;
    } else if (rep.type === 'semi_day') {
        // 8차 보강: 특정 일자 통합 보고 — 일별 정산(캘린더 기준) + 정산현황 기록
        const won = n => Math.round(n || 0).toLocaleString() + '원';
        const sd = rep.settlements || {};
        const st = rep.status || {};
        let settBody;
        if (sd.has) {
            settBody = `
            <div class="ao-report-table-wrap"><table class="ao-report-table">
                <thead><tr><th>거래처</th><th>금액</th></tr></thead>
                <tbody>
                    ${(sd.partners || []).map(p => `<tr><td>🏢 ${aoEsc(p.partner)}</td><td>${won(p.amount)}</td></tr>`).join('')}
                    <tr><td>🚚 CJ택배 (박스 ${(sd.box_count || 0).toLocaleString()}개 × 3,100원)</td><td>${won(sd.cj_fee)}</td></tr>
                    <tr class="ao-partner-sum"><td><strong>합계 (캘린더 셀과 동일)</strong></td><td><strong>${won(sd.total)}</strong></td></tr>
                </tbody>
            </table></div>`;
        } else {
            settBody = `<div class="ao-empty-note">해당 날짜 일별 정산 기록이 없습니다${sd.nearest ? ` — 가장 가까운 정산: ${aoEsc(sd.nearest)}` : ''}</div>`;
        }
        let stBody;
        if (st.no_data) {
            stBody = `<div class="ao-empty-note">정산현황(현금·광고·카드) 기록 없음${st.nearest ? ` — 가장 가까운 기록: ${aoEsc(st.nearest)}` : ''}</div>`;
        } else {
            const t = st.totals || {};
            const diffCell = st.prev
                ? `<span class="${st.prev.diff >= 0 ? 'ao-up' : 'ao-down'}">${st.prev.diff >= 0 ? '▲' : '▼'} ${Math.abs(Math.round(st.prev.diff)).toLocaleString()}원</span> <small style="color:var(--text-mid);">(직전 ${aoEsc(st.prev.label || '')} ${won(st.prev.total)})</small>`
                : '<span style="color:var(--text-mid);">이전 기록 없음</span>';
            stBody = `
            <div class="ao-report-table-wrap"><table class="ao-report-table">
                <thead><tr><th>구분</th><th>금액</th></tr></thead>
                <tbody>
                    <tr><td>정산현황 합계 (＋)</td><td>${won(t.settle)}</td></tr>
                    <tr><td>광고비 (＋)</td><td>${won(t.ad)}</td></tr>
                    <tr><td>카드비용 (－)</td><td>${won(t.card)}</td></tr>
                    <tr><td>정산항목 (－)</td><td>${won(t.items)}</td></tr>
                    <tr class="ao-partner-sum"><td><strong>총 합계</strong></td><td><strong>${won(t.total)}</strong></td></tr>
                    <tr><td>직전 기록 대비</td><td>${diffCell}</td></tr>
                </tbody>
            </table></div>`;
        }
        body = `
        <h4 class="ao-sec-title">📅 ${aoEsc(rep.date_label || rep.date)} 일별 정산 <small style="color:var(--text-mid);">(정산관리 캘린더 기준)</small></h4>
        ${settBody}
        <h4 class="ao-sec-title">📒 정산현황 기록 <small style="color:var(--text-mid);">(재무현황 입력 탭 기준)</small></h4>
        ${stBody}
        <p class="ao-rep-note">ℹ️ ${aoEsc(rep.note || '')}</p>`;
    } else if (rep.type === 'semi_status') {
        // 8차: 특정 일자 정산현황 조회 보고서
        const won = n => Math.round(n || 0).toLocaleString() + '원';
        if (rep.no_data) {
            body = `
            <h4 class="ao-sec-title">📒 정산현황 ${aoEsc(rep.date_label || rep.date)}</h4>
            <div class="ao-placeholder-box ao-soon-note">📭 해당 날짜에는 정산현황 기록이 없습니다${rep.nearest ? `<br><span style="font-size:12px;color:#666;">가장 가까운 기록: <strong>${aoEsc(rep.nearest)}</strong></span>` : ''}</div>
            <p class="ao-rep-note">ℹ️ ${aoEsc(rep.note || '')}</p>`;
        } else {
            const t = rep.totals || {};
            const diffCell = rep.prev
                ? `<span class="${rep.prev.diff >= 0 ? 'ao-up' : 'ao-down'}">${rep.prev.diff >= 0 ? '▲' : '▼'} ${Math.abs(Math.round(rep.prev.diff)).toLocaleString()}원</span> <small style="color:var(--text-mid);">(직전 ${aoEsc(rep.prev.label)} ${won(rep.prev.total)})</small>`
                : '<span style="color:var(--text-mid);">이전 기록 없음</span>';
            body = `
            <h4 class="ao-sec-title">📒 정산현황 ${aoEsc(rep.date_label || rep.date)}</h4>
            <div class="ao-report-table-wrap"><table class="ao-report-table">
                <thead><tr><th>구분</th><th>금액</th></tr></thead>
                <tbody>
                    <tr><td>정산현황 합계 (＋)</td><td>${won(t.settle)}</td></tr>
                    <tr><td>광고비 (＋)</td><td>${won(t.ad)}</td></tr>
                    <tr><td>카드비용 (－)</td><td>${won(t.card)}</td></tr>
                    <tr><td>정산항목 (－)</td><td>${won(t.items)}</td></tr>
                    <tr class="ao-partner-sum"><td><strong>총 합계</strong></td><td><strong>${won(t.total)}</strong></td></tr>
                    <tr><td>직전 기록 대비</td><td>${diffCell}</td></tr>
                </tbody>
            </table></div>
            ${(rep.fields || []).length ? `
            <h4 class="ao-sec-title">항목별 입력값</h4>
            <div class="ao-report-table-wrap"><table class="ao-report-table">
                <thead><tr><th>항목</th><th>금액</th></tr></thead>
                <tbody>${rep.fields.map(f => `<tr><td>${aoEsc(f.label)}</td><td>${won(f.value)}</td></tr>`).join('')}</tbody>
            </table></div>` : ''}
            ${rep.memo ? `<div class="ao-result-box" style="margin-top:8px;">📝 ${aoEsc(rep.memo)}</div>` : ''}
            <p class="ao-rep-note">ℹ️ ${aoEsc(rep.note || '')}</p>`;
        }
    } else if (rep.type === 'maru_settlement') {
        // 8차: 마루 정산현황 입력 보고서
        const won = n => Math.round(n || 0).toLocaleString() + '원';
        body = `
        <h4 class="ao-sec-title">💾 정산현황 입력 ${aoEsc(rep.date_label || rep.date)}${rep.overwrote ? ' <small style="color:#e67700;">(기존 기록 부분 덮어씀)</small>' : ''}</h4>
        <div class="ao-result-box">${(rep.saved || []).map(s => '<div>· ' + aoEsc(s) + '</div>').join('')}</div>
        <div class="ao-grand-total">총 합계 <strong>${won(rep.total)}</strong>${rep.prev_total != null ? ` <small style="color:#ccc;">(저장 전 ${won(rep.prev_total)})</small>` : ''}</div>
        <p class="ao-rep-note">ℹ️ 말씀하신 항목만 저장 (나머지 무변경) · 정산관리 → 정산현황 화면에서 수정 가능</p>`;
    } else if (rep.type === 'maru_schedule') {
        // 7차: 마루 일정 직접 처리 보고서
        body = `
        <h4 class="ao-sec-title">📅 일정 ${aoEsc(rep.op || '조회')}${rep.from ? ` <small style="color:var(--text-mid);">(${rep.from} ~ ${rep.to})</small>` : ''}</h4>
        ${(rep.items || []).length
            ? `<div class="ao-result-box">${rep.items.map(i => '<div>· ' + aoEsc(i) + '</div>').join('')}</div>`
            : '<div class="ao-empty-note">해당 기간 등록된 일정이 없습니다</div>'}
        <p class="ao-rep-note">ℹ️ 표기: 날짜(요일) 시간 — 내용 (담당자) · 담당자 미지정=대표 · 삭제·수정은 프로그램 일정 화면에서 직접</p>`;
    } else if (rep.type === 'miso_prompt') {
        // 5차: 미소 프롬프트 보고서 — 영문 프롬프트(코드블록) + 한글 해석 + 비율/사용처 + [복사]
        // 지시 #26·#27: 승인 게이트 생성 버튼 (건별 비용 표기) + 생성물 📎 + 생성 중/실패 표시
        const genBtns = (o, i) => {
            if (!rep.generation_available) return '';
            if (rep.media_generating) {
                // 대표 7/21: '생성 중' 텍스트 → 진행바(0→85% 크리핑, 완료 시 100%+이미지 자동 표시). 폴링은 aoPollMediaGen이 담당
                return rep.media_generating.output_index === i
                    ? `<div class="ao-gen-row" style="flex-direction:column;align-items:stretch;gap:6px;margin-top:6px;">
                         <div style="font-size:13px;color:#e67700;font-weight:600;">⏳ ${aoEsc(o.media)} 생성 중... <span id="ao-mgpct-${i}">0%</span></div>
                         <div style="height:10px;background:#eee;border-radius:6px;overflow:hidden;">
                           <div id="ao-mgfill-${i}" style="height:100%;width:0%;background:linear-gradient(90deg,#F5C800,#e67700);transition:width .5s ease;"></div>
                         </div>
                         <div style="font-size:11px;color:var(--text-mid);">${o.media === '영상' ? '영상은 최대 6분 걸려요 — 완료되면 여기 바로 나옵니다 (나가지 않으셔도 돼요)' : '잠시만요 — 완료되면 이미지가 여기 바로 나옵니다 (나가지 않으셔도 돼요)'}</div>
                       </div>` : '';
            }
            const c = o.media === '영상' ? { b: '약 1,100원', g: '약 4,400원', ico: '🎬' } : { b: '약 92원', g: '약 185원', ico: '🎨' };
            return `<div class="ao-gen-row">
                <button class="ao-fb-btn" onclick="aoGenerateMedia(${run.id}, ${i}, '기본', '${o.media}', '${c.b}')">${c.ico} 생성 (${c.b})</button>
                <!-- 대표 7/26: [고급 생성] 버튼 제거(비활성) — 기본급과 품질 차이 체감 안 됨. 재활성 시 아래 주석 해제 + 서버 generate의 고급 차단 줄 제거
                <button class="ao-fb-btn" onclick="aoGenerateMedia(${run.id}, ${i}, '고급', '${o.media}', '${c.g}')">✨ 고급 생성 (${c.g})</button> -->
            </div>`;
        };
        // 지시 #33: 이미지 파일은 카드 내 썸네일(탭하면 크게 보기) — 문서·영상은 기존 다운로드 유지
        const isImg = f => /\.(png|jpe?g|gif|webp)$/i.test(f.file_name || '');
        const files = (rep.media_files || []).map(f =>
            `<div class="ao-gen-file${isImg(f) ? ' ao-gen-file-img' : ''}">
             ${isImg(f) ? `<img id="ao-thumb-${f.file_id}" class="ao-media-thumb" alt="생성 이미지 (탭하면 크게)" onclick="aoPreviewImage(${f.file_id})">` : ''}
             <span>📎 ${aoEsc(f.file_name)} <small style="color:var(--text-mid);">(${aoEsc(f.grade)} · 약 ${(f.est_krw || 0).toLocaleString()}원)</small></span>
             <button class="ao-fb-btn" onclick="aoDownloadFile(${f.file_id})">다운로드</button></div>`).join('');
        // 썸네일은 모달 삽입 직후 인증 fetch로 로드 (blob URL 캐시)
        const imgIds = (rep.media_files || []).filter(isImg).map(f => f.file_id);
        if (imgIds.length) setTimeout(() => imgIds.forEach(id => aoLoadThumb(id)), 80);
        // 대표 7/21: 생성 중 상태로 모달이 열리면(생성 시작 직후 or 재열기) 진행률 폴러 자동 가동 — 완료 시 이미지 자동 표시
        if (rep.media_generating) {
            const gi = rep.media_generating.output_index;
            const gmedia = ((rep.outputs || [])[gi] || {}).media || '이미지';
            setTimeout(() => aoPollMediaGen(run.id, gi, gmedia), 120);
        }
        body = `
        ${aoReviewBlock(rep.review)}
        ${rep.concept_note ? `<div class="ao-result-box">🎨 ${aoEsc(rep.concept_note)}</div>` : ''}
        ${rep.media_error ? `<div class="ao-placeholder-box ao-soon-note">⚠️ ${aoEsc(rep.media_error)}</div>` : ''}
        ${(rep.outputs || []).map((o, i) => `
            <div class="ao-copy-head">
                <strong>${aoEsc(o.label || ('시안 ' + (i + 1)))}</strong>
                <span>
                    <span class="ao-media-badge">${o.media === '영상' ? '🎬 영상 (Veo 3.1)' : '🖼️ 이미지 (Nano Banana)'}</span>
                    <button class="ao-fb-btn" onclick="aoCopyText('ao-miso-${run.id}-${i}')">📋 프롬프트 복사</button>
                </span>
            </div>
            <pre class="ao-copy-body ao-prompt-en" id="ao-miso-${run.id}-${i}">${aoEsc(o.prompt_en)}</pre>
            <div class="ao-prompt-ko">🇰🇷 ${aoEsc(o.prompt_ko || '')}</div>
            <div class="ao-prompt-meta">비율 <strong>${aoEsc(o.ratio || '-')}</strong> · 사용처 ${aoEsc(o.usage || '-')}</div>
            ${genBtns(o, i)}`).join('')}
        ${files ? `<h4 class="ao-sec-title">📎 생성물</h4>${files}` : ''}
        <p class="ao-rep-note">ℹ️ ${aoEsc(rep.note || '')} · 모델 ${aoEsc(rep.model || '')}</p>`;
    } else if (rep.type === 'semi_compare') {
        // 4.5단계 ⑤: 기간 비교 보고서
        const won = n => Math.round(n || 0).toLocaleString() + '원';
        const pcell = (diff, pct) => pct === null || pct === undefined
            ? '<span style="color:var(--text-mid);">데이터 없음</span>'
            : `<span class="${diff >= 0 ? 'ao-up' : 'ao-down'}">${diff >= 0 ? '▲' : '▼'} ${Math.abs(pct)}% (${diff >= 0 ? '+' : ''}${Math.round(diff).toLocaleString()}원)</span>`;
        if (rep.zero_result) {
            body = `<div class="ao-placeholder-box ao-soon-note">📭 ${aoEsc(rep.a.label)} · ${aoEsc(rep.b.label)} 모두 정산 데이터가 없습니다</div>`;
        } else {
            body = `
            <h4 class="ao-sec-title">📊 총액 비교 <small style="color:var(--text-mid);">(증감 = ${aoEsc(rep.a.label)} 대비 ${aoEsc(rep.b.label)})</small></h4>
            <div class="ao-report-table-wrap"><table class="ao-report-table">
                <thead><tr><th>구분</th><th>${aoEsc(rep.a.label)}</th><th>${aoEsc(rep.b.label)}</th><th>증감</th></tr></thead>
                <tbody>
                    <tr><td>상품 매출</td><td>${won(rep.a.product_total)}</td><td>${won(rep.b.product_total)}</td><td>${pcell(rep.diff.product, rep.diff.product_pct)}</td></tr>
                    <tr><td>택배(+이월)</td><td>${won(rep.a.cj_fee + rep.a.cj_carryover)}</td><td>${won(rep.b.cj_fee + rep.b.cj_carryover)}</td><td></td></tr>
                    <tr class="ao-partner-sum"><td><strong>총 결제금액</strong></td><td><strong>${won(rep.a.payment_total)}</strong></td><td><strong>${won(rep.b.payment_total)}</strong></td><td>${pcell(rep.diff.payment, rep.diff.payment_pct)}</td></tr>
                    <tr><td>정산 건수 · 박스</td><td>${rep.a.count}건 · ${rep.a.box_count}박스</td><td>${rep.b.count}건 · ${rep.b.box_count}박스</td><td>${rep.diff.count >= 0 ? '+' : ''}${rep.diff.count}건 · ${rep.diff.boxes >= 0 ? '+' : ''}${rep.diff.boxes}박스</td></tr>
                </tbody>
            </table></div>
            <h4 class="ao-sec-title">🏪 거래처별 (상품 기준)</h4>
            <div class="ao-report-table-wrap"><table class="ao-report-table">
                <thead><tr><th>거래처</th><th>${aoEsc(rep.a.label)}</th><th>${aoEsc(rep.b.label)}</th><th>증감</th></tr></thead>
                <tbody>${(rep.partners || []).map(p =>
                    `<tr><td>${aoEsc(p.partner)}</td><td>${won(p.a)}</td><td>${won(p.b)}</td><td>${pcell(p.diff, p.pct)}</td></tr>`).join('')}
                </tbody>
            </table></div>
            <h4 class="ao-sec-title">📦 품목 TOP ${(rep.items || []).length} <small style="color:var(--text-mid);">(합집합 ${rep.items_total}종 중)</small></h4>
            <div class="ao-report-table-wrap"><table class="ao-report-table">
                <thead><tr><th>품목</th><th>${aoEsc(rep.a.label)}</th><th>${aoEsc(rep.b.label)}</th><th>증감</th></tr></thead>
                <tbody>${(rep.items || []).map(i =>
                    `<tr><td>${aoEsc(i.name)}${i.tag ? ' <span class="ao-arch-badge">' + i.tag + '</span>' : ''}</td><td>${won(i.a_amount)}</td><td>${won(i.b_amount)}</td><td>${pcell(i.diff, i.pct)}</td></tr>`).join('')}
                </tbody>
            </table></div>
            <p class="ao-rep-note">ℹ️ ${aoEsc(rep.note || '')}</p>`;
        }
    } else if (rep.type === 'semi_rank') {
        // 4.5단계 ⑥: 품목 매출 기여 순위
        const won = n => Math.round(n || 0).toLocaleString() + '원';
        if (rep.zero_result) {
            body = `<div class="ao-placeholder-box ao-soon-note">📭 ${aoEsc(rep.period.label)} 정산 데이터가 없습니다${rep.nearest_month ? ' — 가장 가까운 달: ' + aoEsc(rep.nearest_month) : ''}</div>`;
        } else {
            body = `
            <h4 class="ao-sec-title">🏆 ${aoEsc(rep.period.label)} 품목 기여 순위 <small style="color:var(--text-mid);">(${rep.period.from} ~ ${rep.period.to} · 상품 총액 ${won(rep.product_total)})</small></h4>
            <div class="ao-report-table-wrap"><table class="ao-report-table">
                <thead><tr><th>순위</th><th>품목</th><th>수량</th><th>매출액</th><th>비중</th></tr></thead>
                <tbody>${(rep.rows || []).map(r =>
                    `<tr><td>${r.rank}</td><td>${aoEsc(r.name)}</td><td>${(r.qty || 0).toLocaleString()}</td><td>${won(r.amount)}</td><td>${r.share}%</td></tr>`).join('')}
                ${rep.shown_all || (rep.rows || []).length >= rep.rows_total ? '' : `<tr><td colspan="5" style="color:var(--text-mid);">… 전체 ${rep.rows_total}종 중 TOP ${(rep.rows || []).length} 표시 — "전부"라고 지시하면 전 품목</td></tr>`}
                </tbody>
            </table></div>
            ${(rep.series || []).length ? `
            <h4 class="ao-sec-title">🧺 계열 합계 <small style="color:var(--text-mid);">(규격 2종 이상)</small></h4>
            <div class="ao-report-table-wrap"><table class="ao-report-table">
                <thead><tr><th>계열</th><th>수량</th><th>매출액</th><th>비중</th></tr></thead>
                <tbody>${rep.series.map(s =>
                    `<tr><td>${aoEsc(s.name)} <small style="color:var(--text-mid);">(${s.members}종)</small></td><td>${(s.qty || 0).toLocaleString()}</td><td>${won(s.amount)}</td><td>${s.share}%</td></tr>`).join('')}
                </tbody>
            </table></div>` : ''}
            <p class="ao-rep-note">ℹ️ ${aoEsc(rep.note || '')}</p>`;
        }
    } else if (rep.type === 'gian_plan') {
        // 지시 #49: 기안 기획안 — 7항목 (미래 검수 블록은 상단 공통)
        body = `
        ${aoReviewBlock(rep.review)}
        <div class="ao-result-box">📋 <strong>${aoEsc(rep.summary || '')}</strong></div>
        <h4 class="ao-sec-title">🎯 목적 (철학 4축·로드맵 매핑)</h4><div class="ao-result-box">${aoEsc(rep.purpose || '')}</div>
        <div class="ao-prompt-meta">대상: ${aoEsc(rep.target || '-')}</div>
        <h4 class="ao-sec-title">🗂 실행 단계 (누가·뭘·언제)</h4>
        <div class="ao-report-table-wrap"><table class="ao-report-table">
            <thead><tr><th>누가</th><th>뭘</th><th>언제</th></tr></thead>
            <tbody>${(rep.steps || []).map(s => `<tr><td>${aoEsc(s.who)}</td><td>${aoEsc(s.what)}</td><td>${aoEsc(s.when)}</td></tr>`).join('')}</tbody>
        </table></div>
        <div class="ao-prompt-meta">💰 비용: ${aoEsc(rep.cost || '-')} · 📈 지표: ${aoEsc(rep.metrics || '-')}</div>
        ${(rep.deliverables || []).length ? `<h4 class="ao-sec-title">📦 산출물 (후보·시안)</h4>${rep.deliverables.map((d2, i2) => `<pre class="ao-copy-body" id="ao-gian-d-${run.id}-${i2}">${aoEsc(d2)}</pre>`).join('')}` : ''}
        ${rep.deliverables_error ? `<div class="ao-review-box ao-review-warn">📦 ${aoEsc(rep.deliverables_error)}</div>` : ''}
        ${(rep.risks || []).length ? `<h4 class="ao-sec-title">⚠️ 리스크</h4>${rep.risks.map(r2 => `<div class="ao-review-item">⚠️ ${aoEsc(r2)}</div>`).join('')}` : ''}
        ${rep.date_warning ? `<div class="ao-review-box ao-review-warn">${aoEsc(rep.date_warning)}</div>` : ''}
        <p class="ao-rep-note">ℹ️ ${aoEsc(rep.note || '')}</p>`;
    } else if (rep.type === 'yeri_analysis') {
        // 지시 #49: 예리 분석 — 데이터 없음 정직 / 표본 병기
        body = rep.no_data
            ? `<div class="ao-placeholder-box ao-soon-note">📭 데이터 없음 — 분석 불가 (감으로 채우지 않습니다)</div>
               <p class="ao-rep-note">ℹ️ ${aoEsc(rep.note || '')}</p>`
            : `<div class="ao-result-box">📊 표본 ${rep.sample_n}건 · 상위: ${(rep.top || []).map(aoEsc).join(', ')}</div>
               <p class="ao-rep-note">ℹ️ ${aoEsc(rep.note || '')}</p>`;
    } else if (rep.type === 'yeri_insta') {
        // 대표 7/22: 예리 인스타 결과물 (아이디·영상방향·대본·문구·분석)
        const kindLabel = { 아이디추천: '📛 계정 아이디 추천', 영상방향: '🎬 영상 방향·컨셉', 대본: '📝 릴스 대본', 게시물문구: '✍️ 게시물 문구', 성과분석: '📊 성과 분석' }[rep.kind] || '📱 인스타';
        body = `
        <h4 class="ao-sec-title">${kindLabel}${rep.business && rep.business !== '미정' ? ` <small style="color:var(--text-mid);">(${aoEsc(rep.business)})</small>` : ''}</h4>
        <pre class="ao-copy-body" id="ao-yeri-${run.id}" style="white-space:pre-wrap;word-break:break-word;">${aoEsc(rep.body || '')}</pre>
        <button class="ao-fb-btn" onclick="aoCopyText('ao-yeri-${run.id}')">📋 복사</button>
        ${rep.hashtags ? `<h4 class="ao-sec-title">🏷 해시태그</h4><div class="ao-result-box" style="word-break:break-word;">${aoEsc(rep.hashtags)}</div>` : ''}
        <p class="ao-rep-note">ℹ️ ${aoEsc(rep.note || '')}</p>`;
    } else if (rep.type === 'jiyul_labor') {
        // 지시 #45: 지율 노무 자문 — 템플릿 섹션 표시 (✅결론 ⚖️근거 💰계산 ⚠️체크 ✅액션)
        body = `
        ${rep.pending_guide ? `<div class="ao-placeholder-box ao-soon-note">📭 지침서 대기 중 — 범위 밖 (구 기록)</div>` : `
        <div class="ao-result-box">✅ <strong>${aoEsc(rep.conclusion || '')}</strong></div>
        ${rep.mode === '소속확인' ? `<div class="ao-review-box ao-review-warn">❓ ${aoEsc(rep.question_back || '')} — 지시 입력바에 답해주세요</div>` : ''}
        ${rep.legal_basis ? `<h4 class="ao-sec-title">⚖️ 법적 근거</h4><div class="ao-result-box">${aoEsc(rep.legal_basis)}</div>` : ''}
        ${rep.calculation ? `<h4 class="ao-sec-title">💰 계산·표</h4><pre class="ao-copy-body">${aoEsc(rep.calculation)}</pre>` : ''}
        ${(rep.checkpoints || []).length ? `<h4 class="ao-sec-title">⚠️ 노무사 체크포인트</h4>${rep.checkpoints.map(c => `<div class="ao-review-item">· ${aoEsc(c)}</div>`).join('')}` : ''}
        ${(rep.actions || []).length ? `<h4 class="ao-sec-title">✅ 액션 아이템</h4>${rep.actions.map(c => `<div class="ao-review-item">✅ ${aoEsc(c)}</div>`).join('')}` : ''}`}
        <p class="ao-rep-note">ℹ️ ${aoEsc(rep.note || '')}</p>`;
    } else if (rep.type === 'semi_partner_week') {
        // 지시 #15: 주차×거래처 정산 (주간 정산 현황 화면과 동일 계산)
        const won = n => Math.round(n || 0).toLocaleString() + '원';
        if (rep.zero_result) {
            body = `<div class="ao-placeholder-box ao-soon-note">📭 ${aoEsc(rep.label)} ${aoEsc(rep.partner)} 정산 기록이 없습니다${rep.hint ? '<br><span style="font-size:11px;color:var(--text-mid);">' + aoEsc(rep.hint) + '</span>' : ''}</div>`;
        } else if (rep.cj) {
            body = `
            <h4 class="ao-sec-title">🚚 ${aoEsc(rep.label)} CJ대한통운 택배비 <small style="color:var(--text-mid);">(${rep.from} ~ ${rep.to})</small></h4>
            <div class="ao-report-table-wrap"><table class="ao-report-table">
                <tbody>
                <tr><td>박스 수 (대성·효돈·기타 합산)</td><td>${(rep.boxes || 0).toLocaleString()}개</td></tr>
                <tr><td>택배비 (박스 × 3,100원)</td><td><strong>${won(rep.total)}</strong></td></tr>
                </tbody>
            </table></div>
            ${rep.no_file ? `<p class="ao-rep-note">ℹ️ ${aoEsc(rep.no_file)}</p>` : ''}
            <p class="ao-rep-note">ℹ️ 주간 정산 현황 화면과 동일 계산</p>`;
        } else {
            body = `
            <h4 class="ao-sec-title">📅 ${aoEsc(rep.label)} ${aoEsc(rep.partner)} 정산 <small style="color:var(--text-mid);">(${rep.from} ~ ${rep.to})</small></h4>
            <div class="ao-report-table-wrap"><table class="ao-report-table">
                <tbody>
                <tr><td>정산 건수</td><td>${rep.count || 0}건</td></tr>
                <tr><td>결제금액 합계</td><td><strong>${won(rep.total)}</strong></td></tr>
                </tbody>
            </table></div>
            ${rep.file_error ? `<p class="ao-rep-note">⚠️ ${aoEsc(rep.file_error)}</p>` : ''}
            <p class="ao-rep-note">ℹ️ 주간 정산 현황 화면의 거래처 셀과 동일 계산·동일 양식${rep.file_name ? ' — 📎 ' + aoEsc(rep.file_name) : ''}</p>`;
        }
    } else if (rep.type === 'semi_price_history') {
        // 대표 7/22: 품목별 결제가(단가) 이력 — 거래처별 · 주(날짜범위)별 단가 그리드 (매출 아님)
        const wonCell = n => (n === null || n === undefined) ? '<span style="color:#bbb;">—</span>' : `${Math.round(n).toLocaleString()}원`;
        if (rep.zero_result) {
            body = `<div class="ao-placeholder-box ao-soon-note">📭 ${aoEsc(rep.period.label)}${rep.partner ? ' · ' + aoEsc(rep.partner) : ''} 품목별 결제가(단가) 이력이 없습니다${rep.nearest_month ? '<br><span style="font-size:11px;color:var(--text-mid);">단가가 등록된 가장 가까운 달: ' + aoEsc(rep.nearest_month) + '</span>' : ''}</div>`;
        } else {
            body = `
            <div class="ao-result-box" style="background:#f0f7ff;border-left:3px solid #4c6ef5;">💰 <strong>결제가(단가) 이력</strong> — 매출액이 아니라 그 시기의 <strong>단가</strong>입니다. 결제가는 주마다 변동돼요.</div>
            ${(rep.partners || []).map(p => `
                <h4 class="ao-sec-title" style="margin-top:14px;">🏪 ${aoEsc(p.partner)} <small style="color:var(--text-mid);">(${p.weeks.length}주)</small></h4>
                <div class="ao-report-table-wrap"><table class="ao-report-table">
                    <thead><tr><th>품목</th>${p.weeks.map(w => `<th>${aoEsc(w.label)}</th>`).join('')}</tr></thead>
                    <tbody>
                    ${p.items.map(it => `<tr><td>${aoEsc(it.name)}</td>${it.prices.map(pr => `<td>${wonCell(pr)}</td>`).join('')}</tr>`).join('')}
                    </tbody>
                </table></div>
                ${p.items_omitted ? `<div class="ao-empty-note">… 외 ${p.items_omitted}종 생략</div>` : ''}`).join('')}
            <p class="ao-rep-note">ℹ️ ${aoEsc(rep.note || '')}</p>`;
        }
    } else if (rep.type === 'semi_settlement_filtered') {
        // 3.5차: 조건 필터 보고서 (품목 키워드 · 기간)
        const won = n => Math.round(n || 0).toLocaleString() + '원';
        if (rep.no_match) {
            body = `
            <h4 class="ao-sec-title">🔍 ${aoEsc(rep.title)}</h4>
            <div class="ao-placeholder-box ao-soon-note">📭 "${aoEsc(rep.keyword)}" 품목을 찾을 수 없습니다<br>
            <span style="font-size:11px;color:var(--text-mid);">(조회 기간: ${rep.period.from} ~ ${rep.period.to})</span></div>
            ${rep.available_items && rep.available_items.length ? `
            <h4 class="ao-sec-title">📦 해당 기간 등록 품목 (${rep.available_items.length}종)</h4>
            <div class="ao-tool-list">${rep.available_items.map(n => '<span class="ao-knowledge-badge">' + aoEsc(n) + '</span>').join('')}</div>`
            : '<div class="ao-empty-note">해당 기간에는 정산 데이터가 없습니다</div>'}
            <p class="ao-rep-note">ℹ️ ${aoEsc(rep.note || '')}</p>`;
        } else {
            body = `
            <h4 class="ao-sec-title">🔍 ${aoEsc(rep.title)} <small style="color:var(--text-mid);">(${rep.period.from} ~ ${rep.period.to})</small></h4>
            <div class="ao-report-table-wrap"><table class="ao-report-table">
                <thead><tr><th>품목 (규격별)</th><th>수량</th><th>금액</th></tr></thead>
                <tbody>
                ${(rep.items || []).map(i =>
                    `<tr><td>${aoEsc(i.name)}</td><td>${(i.qty || 0).toLocaleString()}</td><td>${won(i.amount)}</td></tr>`).join('')}
                <tr class="ao-partner-sum"><td><strong>합계</strong></td><td><strong>${(rep.total_qty || 0).toLocaleString()}개</strong></td><td><strong>${won(rep.product_total)}</strong></td></tr>
                </tbody>
            </table></div>
            ${rep.payment_total != null ? `
            <div class="ao-grand-total">상품 ${won(rep.product_total)} + 택배비 ${won((rep.cj_fee || 0) + (rep.cj_carryover || 0))} = 총 결제금액 <strong>${won(rep.payment_total)}</strong></div>` : ''}
            <p class="ao-rep-note">ℹ️ ${aoEsc(rep.note || '')}</p>`;
        }
    } else if (rep.type === 'semi_settlement') {
        const pctCell = (pct, diff) => {
            if (pct === null || pct === undefined) return '<span style="color:var(--text-mid);">전년 데이터 없음</span>';
            const cls = diff >= 0 ? 'ao-up' : 'ao-down';
            return `<span class="${cls}">${diff >= 0 ? '▲' : '▼'} ${Math.abs(pct)}% (${diff >= 0 ? '+' : ''}${Math.round(diff).toLocaleString()}원)</span>`;
        };
        const won = n => Math.round(n || 0).toLocaleString() + '원';
        const yoyTable = `
        <h4 class="ao-sec-title">📈 전년 동기대비 품목별 증감 (상품 기준)</h4>
        ${rep.yoy_items && rep.yoy_items.length ? `
        <div class="ao-report-table-wrap"><table class="ao-report-table">
            <thead><tr><th>품목</th><th>올해</th><th>작년</th><th>증감</th></tr></thead>
            <tbody>${rep.yoy_items.map(i =>
                `<tr><td>${aoEsc(i.name)}</td><td>${won(i.cur_amount)}</td><td>${won(i.prev_amount)}</td><td>${pctCell(i.pct, i.diff)}</td></tr>`).join('')}
            </tbody>
        </table></div>` : '<div class="ao-empty-note">비교할 품목 데이터가 없습니다</div>'}`;

        if (rep.partners) {
            // 신형 보고서: 결제 요약(상품+택배) + 거래처별 그룹 + 총 합계
            const m = rep.month, w = rep.week;
            const cjMonthTotal = (m.cj_fee || 0) + (m.cj_carryover || 0);
            body = `
            <h4 class="ao-sec-title">📊 결제 요약 (${aoEsc(rep.workplace)})</h4>
            <div class="ao-report-table-wrap"><table class="ao-report-table">
                <thead><tr><th>구분</th><th>기간</th><th>상품 매출</th><th>택배비</th><th>총 결제금액</th></tr></thead>
                <tbody>
                    <tr><td>이번 주</td><td>${w.from} ~ ${w.to}</td><td>${won(w.product_total)}</td><td>${won(w.cj_fee)}</td><td><strong>${won(w.payment_total)}</strong></td></tr>
                    <tr><td>이번 달</td><td>${m.from} ~ ${m.to}</td><td>${won(m.product_total)}</td>
                        <td>${won(cjMonthTotal)}${m.cj_carryover ? `<br><small style="color:var(--text-mid);">(당월 ${won(m.cj_fee)} + 이월 ${won(m.cj_carryover)})</small>` : ''}</td>
                        <td><strong>${won(m.payment_total)}</strong></td></tr>
                    <tr><td>전년 동기<br><small>(상품 기준)</small></td><td>${rep.prev.from} ~ ${rep.prev.to}</td><td>${won(rep.prev.total)}</td><td>—</td><td>${pctCell(rep.total_pct, rep.total_diff)}</td></tr>
                </tbody>
            </table></div>
            <h4 class="ao-sec-title">🧾 거래처별 품목 금액 (이번 달)</h4>
            <div class="ao-report-table-wrap"><table class="ao-report-table">
                <thead><tr><th>품목</th><th>수량</th><th>금액</th></tr></thead>
                <tbody>
                ${rep.partners.map(p =>
                    `<tr class="ao-partner-head"><td colspan="3">🏢 ${aoEsc(p.partner)}</td></tr>` +
                    (p.items.length
                        ? p.items.map(i => `<tr><td>${aoEsc(i.name)}</td><td>${(i.qty || 0).toLocaleString()}</td><td>${won(i.amount)}</td></tr>`).join('')
                        : '<tr><td colspan="3" style="color:var(--text-mid);">품목 정보 없음</td></tr>') +
                    `<tr class="ao-partner-sum"><td><strong>거래처 합계 (${p.count}건)</strong></td><td></td><td><strong>${won(p.total)}</strong></td></tr>`
                ).join('')}
                <tr class="ao-partner-head"><td colspan="3">🚚 CJ택배</td></tr>
                <tr><td>택배비 (박스 ${(m.box_count || 0).toLocaleString()}개 × 3,100원)</td><td>${(m.box_count || 0).toLocaleString()}</td><td>${won(m.cj_fee)}</td></tr>
                ${m.cj_carryover ? `<tr><td>이월금액</td><td>—</td><td>${won(m.cj_carryover)}</td></tr>` : ''}
                <tr class="ao-partner-sum"><td><strong>CJ택배 합계</strong></td><td></td><td><strong>${won(cjMonthTotal)}</strong></td></tr>
                </tbody>
            </table></div>
            <div class="ao-grand-total">상품 정산 ${won(m.product_total)} + 택배비 ${won(cjMonthTotal)} = 총 결제금액 <strong>${won(m.payment_total)}</strong></div>
            ${yoyTable}
            <p class="ao-rep-note">ℹ️ ${aoEsc(rep.note || '')}</p>`;
        } else {
            // 구형 보고서 호환 (거래처 그룹 도입 전 실행 기록)
            body = `
            <h4 class="ao-sec-title">📊 매출 요약 (${aoEsc(rep.workplace)})</h4>
            <div class="ao-report-table-wrap"><table class="ao-report-table">
                <thead><tr><th>구분</th><th>기간</th><th>매출 합계</th><th>정산 건수</th></tr></thead>
                <tbody>
                    <tr><td>이번 주</td><td>${rep.week.from} ~ ${rep.week.to}</td><td><strong>${won(rep.week.total)}</strong></td><td>${rep.week.count}건</td></tr>
                    <tr><td>이번 달</td><td>${rep.month.from} ~ ${rep.month.to}</td><td><strong>${won(rep.month.total)}</strong></td><td>${rep.month.count}건</td></tr>
                    <tr><td>전년 동기</td><td>${rep.prev.from} ~ ${rep.prev.to}</td><td>${won(rep.prev.total)}</td><td>${rep.prev.count}건</td></tr>
                    <tr><td>증감</td><td>—</td><td colspan="2">${pctCell(rep.total_pct, rep.total_diff)}</td></tr>
                </tbody>
            </table></div>
            <h4 class="ao-sec-title">🧾 품목별 금액 (이번 달)</h4>
            ${rep.month_items && rep.month_items.length ? `
            <div class="ao-report-table-wrap"><table class="ao-report-table">
                <thead><tr><th>품목</th><th>수량</th><th>금액</th></tr></thead>
                <tbody>${rep.month_items.map(i =>
                    `<tr><td>${aoEsc(i.name)}</td><td>${i.qty.toLocaleString()}</td><td>${won(i.amount)}</td></tr>`).join('')}
                </tbody>
            </table></div>` : '<div class="ao-empty-note">이번 달 품목 데이터가 없습니다</div>'}
            ${yoyTable}
            <p class="ao-rep-note">ℹ️ ${aoEsc(rep.note || '')}</p>`;
        }
    } else {
        body = `<div class="ao-result-box">${((run.result && run.result.lines) || []).map(l => '<div>· ' + aoEsc(l) + '</div>').join('')}</div>`;
    }

    // 대표 7/21: 재렌더 시 보고서 모달이 겹겹이 쌓여 확인을 여러 번 눌러야 하던 것 — 기존 보고서 모달을 먼저 제거(전용 클래스, 다른 모달 무영향)
    document.querySelectorAll('.ao-report-overlay').forEach(e => e.remove());
    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay ao-report-overlay';
    overlay.innerHTML = `
        <div class="modal ao-detail-modal" style="max-width:680px;">
            <button class="modal-close" onclick="this.closest('.modal-overlay').remove()">×</button>
            <h3 style="margin:0 0 4px;">📄 ${aoEsc(aoRunWho(run))} 보고서
                ${(!run.is_deleted && !run.is_test && run.status === 'done')
                    ? `<button class="ao-fb-btn ao-modal-confirm" onclick="aoArchiveRun(${run.id}); this.closest('.modal-overlay').remove();">✔ 확인</button>` : ''}
                ${(!run.is_test && run.agent_id)
                    ? `<button class="ao-fb-btn ao-fail-btn" title="실패 수집함에 담기 (지시 #62 — 쌓이면 일괄 보강)" onclick="aoMarkFail(${run.agent_id}, ${run.id}, this)">❌ 실패 표시</button>` : ''}
                ${rep && rep.file_id ? `<button class="ao-fb-btn ao-modal-confirm" style="margin-right:6px;" onclick="aoDownloadFile(${rep.file_id})">📎 엑셀 다운로드</button>` : ''}
            </h3>
            <div class="ao-detail-meta">${aoEsc(run.agent_team)} · 실행 ${dt}</div>
            ${(run.question || aoOrderByRun[run.id]) ? `<div class="ao-result-box" style="margin-top:8px;background:#f5f7fb;border-left:3px solid #4c6ef5;">🕐 <strong>대표님 질문</strong>: ${aoEsc(aoOriginalQuestion(run.question || aoOrderByRun[run.id]))}</div>` : ''}
            <div class="ao-result-box" style="margin-top:8px;"><strong>${aoEsc((run.result && run.result.summary) || '')}</strong></div>
            ${aoAuditBlock(rep && rep.audit_check)}
            ${body}
        </div>`;
    overlay.addEventListener('click', (e) => { if (e.target === overlay) overlay.remove(); });
    document.body.appendChild(overlay);
}

// =============================================
// 문의 관리 (문의시나리오 DB 통합 2026-07-25)
// 직원: 추가·수정·개별 ON/OFF / 대표만: 삭제·전체 자동응답 스위치
// =============================================
let inquiryScenarios = [];
// 대표 7/27 작업B: 답변의 재료 시나리오를 번호로 표시 + 클릭 시 편집 화면으로 (계절 문구 즉시 수정 동선)
let _scenNoMap = null;   // 시나리오 이름 → {id, no} (지연 로드 캐시 — 시나리오 저장 시 무효화)
async function scenNoMap() {
    if (_scenNoMap) return _scenNoMap;
    try {
        const d = await api('/api/agent-office/scenarios');
        inquiryScenarios = d.scenarios || inquiryScenarios;
        _scenNoMap = {};
        for (const s of (d.scenarios || [])) {
            _scenNoMap[s.name] = { id: s.id, no: s.scenario_no, name: s.name };
            _scenNoMap['#' + s.scenario_no] = { id: s.id, no: s.scenario_no, name: s.name };   // 번호 인덱스 (개명 안전 — 대표 7/27)
        }
    } catch (_) { _scenNoMap = {}; }
    return _scenNoMap;
}
// 재료 시나리오 → 번호 링크. nosStr('40+50', 봇 신규 기록)이 있으면 번호로 연결(개명 안전),
// 없으면 이름('a + b') 매칭 폴백 — 둘 다 안 되면 이름 그대로/기록 없음 (과거 건)
function scenLinksFromNames(nameStr, map, nosStr) {
    const link = (m, label, tip) => `<a href="javascript:void(0)" onclick="gotoScenario(${m.id})" style="color:var(--primary,#4f46e5); font-weight:600; text-decoration:underline;" title="${aoEsc(tip)} — 클릭하면 시나리오 편집으로 이동">${label}</a>`;
    const nos = String(nosStr || '').split(/\s*\+\s*/).map(s => s.trim()).filter(Boolean);
    if (nos.length) {
        return nos.map(no => {
            const m = map && map['#' + no];
            return m ? link(m, `시나리오 ${no}`, m.name) : `<span title="삭제된 시나리오일 수 있음">시나리오 ${aoEsc(no)}</span>`;
        }).join(', ');
    }
    const names = String(nameStr || '').split(/\s*\+\s*/).map(s => s.trim()).filter(Boolean);
    if (!names.length) return null;
    return names.map(n => {
        const m = map && map[n];
        return m ? link(m, `시나리오 ${m.no}`, n)
            : `<span title="현재 시나리오 목록에 없음 (개명·삭제됐을 수 있음)">${aoEsc(n)}</span>`;
    }).join(', ');
}
window.gotoScenario = async function(id) {
    switchInquiryTab('scenario');
    try {
        if (!Array.isArray(inquiryScenarios) || !inquiryScenarios.find(s => s.id === id)) await renderInquiryPage();
    } catch (_) { /* 목록 갱신 실패해도 아래에서 처리 */ }
    if (Array.isArray(inquiryScenarios) && inquiryScenarios.find(s => s.id === id)) openScenarioEdit(id);
    else showToast('⚠️ 해당 시나리오를 찾을 수 없습니다 (삭제되었을 수 있음)');
};
async function renderInquiryPage() {
    const d = await api('/api/agent-office/scenarios');
    inquiryScenarios = d.scenarios || [];
    _scenNoMap = null;   // 이름→번호 캐시 무효화 (저장·삭제 후 최신 반영)
    const isAdmin = (currentUser?.role === 'admin' && currentUser?.position === '대표');
    const wrap = document.getElementById('inquiry-auto-reply-wrap');
    wrap.style.display = isAdmin ? 'inline-flex' : 'none';
    document.getElementById('inquiry-auto-reply-toggle').checked = d.auto_reply !== 'off';
    drawInquiryList();
    renderInquiryLogs().catch(console.error);
}
// #1110: 목록 그리기만(찾기 칸 = 이름·키워드·본문 · 화면 안 필터 — 서버 호출 없음)
function drawInquiryList() {
    const q = inqMatQ();
    const list = q ? inquiryScenarios.filter(s => inqMatHit(q, [s.name, (s.keywords || []).join(' '), s.response, '#' + s.scenario_no])) : inquiryScenarios;
    document.getElementById('inquiry-count').textContent = q ? `(${list.length} / ${inquiryScenarios.length}건)` : `(${inquiryScenarios.length}건)`;
    inqMatHeadSync();
    // 대표 7/27: 행 아무 데나 눌러도 수정 화면이 열리게 (하나하나 보기 편하도록) — 사용 토글 칸만 행 클릭과 분리
    const rows = list.map(s => `
        <tr onclick="openScenarioEdit(${s.id})" style="cursor:pointer;" title="누르면 이 시나리오의 수정 화면이 열립니다">
            <td>${s.scenario_no}</td>
            <td>${escapeHtml(s.name)}</td>
            <td>${escapeHtml(s.channel)}</td>
            <td>${escapeHtml(s.action)}</td>
            <td style="white-space:nowrap;" onclick="event.stopPropagation()"><input type="checkbox" class="ui-switch" ${s.enabled ? 'checked' : ''} onchange="toggleScenario(${s.id}, this.checked)">
                ${s.enabled
                    ? '<span class="pill pill-ok">🟢 사용중</span>'
                    : '<span class="pill pill-off">⏸ 꺼짐</span>'}</td>
            <td><button class="btn-sm btn-outline" onclick="event.stopPropagation(); openScenarioEdit(${s.id})">수정</button></td>
        </tr>`).join('');
    document.getElementById('inquiry-list').innerHTML = `
        <table class="data-table"><thead><tr><th>번호</th><th>시나리오명</th><th>채널</th><th>동작</th><th>사용</th><th></th></tr></thead>
        <tbody>${rows || `<tr class="empty-row"><td colspan="6">${q ? '찾는 글이 든 시나리오가 없어요.' : '등록된 시나리오가 없습니다.'}</td></tr>`}</tbody></table>`;
}
window.toggleScenario = async function(id, enabled) {
    try { await api(`/api/agent-office/scenarios/${id}`, 'PUT', { enabled }); showToast(enabled ? '✅ 사용 켬 완료' : '⏸ 사용 끔 완료', 'lime'); }
    catch (e) { akmAlert(e.message); }
    renderInquiryPage().catch(console.error);
};
window.openScenarioEdit = function(id) {
    const s = inquiryScenarios.find(x => x.id === id);
    if (!s) return;
    document.getElementById('inquiry-edit-card').style.display = '';
    document.getElementById('inquiry-edit-title').textContent = `시나리오 수정 — #${s.scenario_no} ${s.name}`;
    document.getElementById('inquiry-edit-id').value = s.id;
    document.getElementById('inquiry-edit-name').value = s.name;
    document.getElementById('inquiry-edit-keywords').value = (s.keywords || []).join(', ');
    document.getElementById('inquiry-edit-response').value = s.response;
    document.getElementById('inquiry-edit-action').value = s.action;
    document.getElementById('inquiry-edit-channel').value = s.channel;
    document.getElementById('inquiry-edit-enabled').checked = !!s.enabled;
    document.getElementById('btn-inquiry-delete').style.display = (currentUser?.role === 'admin' && currentUser?.position === '대표') ? '' : 'none';
    updateInquiryPreview();
    document.getElementById('inquiry-edit-card').scrollIntoView({ behavior: 'smooth' });
};
function updateInquiryPreview() {
    document.getElementById('inquiry-preview').textContent = document.getElementById('inquiry-edit-response').value;
}
function setupInquiryPage() {
    document.getElementById('btn-inquiry-add').addEventListener('click', () => {
        document.getElementById('inquiry-edit-card').style.display = '';
        document.getElementById('inquiry-edit-title').textContent = '새 시나리오';
        document.getElementById('inquiry-edit-id').value = '';
        ['inquiry-edit-name', 'inquiry-edit-keywords', 'inquiry-edit-response'].forEach(i => document.getElementById(i).value = '');
        document.getElementById('inquiry-edit-action').value = '자동응답';
        document.getElementById('inquiry-edit-channel').value = '톡톡';
        document.getElementById('inquiry-edit-enabled').checked = true;
        document.getElementById('btn-inquiry-delete').style.display = 'none';
        updateInquiryPreview();
    });
    document.getElementById('inquiry-edit-response').addEventListener('input', updateInquiryPreview);
    document.getElementById('btn-inquiry-cancel').addEventListener('click', () => {
        document.getElementById('inquiry-edit-card').style.display = 'none';
    });
    document.getElementById('btn-inquiry-save').addEventListener('click', async () => {
        const id = document.getElementById('inquiry-edit-id').value;
        const body = {
            name: document.getElementById('inquiry-edit-name').value.trim(),
            keywords: document.getElementById('inquiry-edit-keywords').value.split(',').map(s => s.trim()).filter(Boolean),
            response: document.getElementById('inquiry-edit-response').value,
            action: document.getElementById('inquiry-edit-action').value,
            channel: document.getElementById('inquiry-edit-channel').value,
            enabled: document.getElementById('inquiry-edit-enabled').checked,
        };
        try {
            if (id) await api(`/api/agent-office/scenarios/${id}`, 'PUT', body);
            else await api('/api/agent-office/scenarios', 'POST', body);
            document.getElementById('inquiry-edit-card').style.display = 'none';
            showToast(id ? '✅ 수정 완료 — 톡톡봇에 5분 내 반영됩니다' : '✅ 시나리오 등록 완료', 'lime');
            renderInquiryPage().catch(console.error);
        } catch (e) { akmAlert(e.message); }
    });
    document.getElementById('btn-inquiry-delete').addEventListener('click', async () => {
        const id = document.getElementById('inquiry-edit-id').value;
        if (!id || !confirm('이 시나리오를 삭제할까요? (복구는 대표에게 요청)')) return;
        try {
            await api(`/api/agent-office/scenarios/${id}`, 'DELETE', { confirm: true });
            document.getElementById('inquiry-edit-card').style.display = 'none';
            showToast('🗑 삭제 완료 (복구는 대표에게)', 'lime');
            renderInquiryPage().catch(console.error);
        } catch (e) { akmAlert(e.message); }
    });
    document.getElementById('inquiry-auto-reply-toggle').addEventListener('change', async (e) => {
        try {
            await api('/api/agent-office/scenarios-auto-reply', 'PUT', { value: e.target.checked ? 'on' : 'off' });
            showToast(e.target.checked ? '✅ 전체 자동응답 켬 완료' : '⏸ 전체 자동응답 끔 완료', 'lime');
        } catch (err) { akmAlert(err.message); e.target.checked = !e.target.checked; }
    });
}
async function renderInquiryLogs(range) {
    if (!(currentUser?.role === 'admin' && currentUser?.position === '대표')) return; // 수정 이력은 관리자만 (대표 7/26)
    if (!range) return showInqLogPrompt();   // #178-2: 기본 비표시 — 기간 선택 후 [조회]
    const seq = inqLogBegin(range);
    const d = await api('/api/agent-office/scenario-logs?from=' + range.from + '&to=' + range.to);
    if (inquiryActiveTab !== 'scenario') return; // 이력 카드 공용 — 활성 탭 이력만 표시(늦게 온 응답이 덮어쓰는 경합 방지)
    if (!inqLogFinish(seq, (d.logs || []).length, range)) return;
    const rows = (d.logs || []).map(l => {
        const name = l.changes?.after?.name || l.changes?.before?.name || (l.action.startsWith('auto_reply') ? '전체 자동응답' : '');
        const act = { create: '추가', update: '수정', delete: '삭제', auto_reply_on: '전체 ON', auto_reply_off: '전체 OFF' }[l.action] || l.action;
        return `<tr><td>${akmDateTime(l.created_at)}</td><td>${escapeHtml(l.actor_name || '-')}</td><td>${escapeHtml(act)}</td><td>${escapeHtml(name)}</td></tr>`;
    }).join('');
    document.getElementById('inquiry-logs').innerHTML = rows
        ? `<table class="data-table"><thead><tr><th>일시</th><th>수정자</th><th>작업</th><th>대상</th></tr></thead><tbody>${rows}</tbody></table>`
        : inqLogEmptyHtml(range);
}
// --- 판매현황·가격 탭 (bot_products — 스마트스토어 판매가, 봇 1분 캐시 자동 반영) ---
let botProducts = [];
let inquiryActiveTab = 'overview';   // #1110-4 기본 탭 = 응대 현황(새로고침 복원값이 있으면 그 탭)
// #1110(대표 11/11): 톡톡·상품문의·고객문의 탭은 숨김(에이전트 오피스 › 손님 연락) — 옛 복원값·옛 링크로 들어오면 기본 탭(답변 재료)으로
const INQ_HIDDEN_TABS = ['unanswered', 'qna', 'userinq'];
window.switchInquiryTab = function(name) {
    if (INQ_HIDDEN_TABS.includes(name) || !document.getElementById('inquiry-tab-' + name)) name = 'scenario';
    inquiryActiveTab = name;
    try { localStorage.setItem('akm_inq_tab', name); } catch (_) {}   // 지시 #407: 새로고침 복원용(문의 관리 한정)
    for (const t of ['overview', 'scenario', 'products', 'notify', 'holiday', 'season', 'unanswered', 'qna', 'userinq', 'reward']) {   /* #407: 알림 이력·발송 휴무일 독립 탭 */
        document.getElementById('inquiry-tab-' + t).style.display = name === t ? '' : 'none';
        document.getElementById('inquiry-tab-btn-' + t).className = name === t ? 'settlement-tab active' : 'settlement-tab';
    }
    {   // #1110: 「답변 재료」 = 시나리오(늘 쓰는 글) + 시기 지식(기간 있는 글) 두 칸 — 탭 단추는 하나, 머리(사용 설정·세그먼트·찾기)는 두 칸에서만
        const mat = name === 'scenario' || name === 'season';
        document.getElementById('inquiry-tab-btn-scenario').className = mat ? 'settlement-tab active' : 'settlement-tab';
        const head = document.getElementById('inquiry-mat-head'); if (head) head.style.display = mat ? '' : 'none';
        for (const k of ['scenario', 'season']) { const b = document.getElementById('inq-mat-seg-' + k); if (b) b.className = name === k ? 'settlement-tab active' : 'settlement-tab'; }
        if (name === 'scenario') drawInquiryList();   // 찾기 글이 바뀐 채 넘어왔을 수 있음
    }
    syncInqLogCard();   // 지시 #181-1: 이력 카드 대상 전환·초기화(이전 탭 이력 잔류 차단) — 조회는 [조회] 눌렀을 때만
    if (name === 'overview') rvEnter();   // #1110-4
    else if (name === 'products') renderBotProducts().catch(console.error);
    else if (name === 'notify') {                                                    // 지시 #407 — 판매현황 탭에서 분리
        /* #412: 기본 기간 = 오늘(첫 진입 1회만 자동 세팅) — 성수기에 데이터가 쌓여도 기본 화면이 가볍게.
           과거 조회 = 기간 버튼/[초기화] 그대로. 사용자가 이미 기간·검색을 만졌으면 건드리지 않는다. */
        if (!window._nlogDefTodayDone) {
            window._nlogDefTodayDone = true;
            const f = document.getElementById('notify-log-from'), t2 = document.getElementById('notify-log-to');
            if (f && t2 && !f.value && !t2.value) {
                const ymd = new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
                f.value = ymd; t2.value = ymd;
            }
        }
        renderNotifyLogs().catch(console.error);
    }
    else if (name === 'holiday') renderShippingHolidays().catch(console.error);     // 지시 #407 — 판매현황 탭에서 분리
    else if (name === 'season') { renderSeasonKnowledge().catch(console.error); renderSeasonWaitlist().catch(console.error); }   // 지시 #112 — 독립 탭 승격
    else if (name === 'unanswered') renderUnansweredLogs().catch(console.error);
    else if (name === 'qna') renderQnaTab().catch(console.error);
    else if (name === 'userinq') renderUserInqTab().catch(console.error);
    else if (name === 'reward') renderRewardTab().catch(console.error);
};
// --- #340/#342: 룰렛 실물 당첨 지급 관리 ---
//   쿠폰·귤박스·업그레이드권은 자동 발급 수단이 없어(쿠폰 API 스코프 미보유) 사람이 직접 준다.
//   종전엔 목록 화면이 없어 텔레그램 알림에만 의존했고, 그 알림의 회원ID가 금액 마스킹에 걸려
//   누구인지 확인조차 못 했다(2026-08-10 대표 실사고). → 이 탭에서 조회·지급 처리한다.
//   디자인·필터 규격은 [톡톡 문의] 탭과 동일(기간 select + akm-date + 검색 + .data-table).
const REWARD_LABEL = { coupon5: '5% 할인 쿠폰', coupon10: '10% 할인 쿠폰', box: '제철 귤 4.5kg', upgrade: '업그레이드 이용권' };
let rewardFilter = { status: 'pending', period: '1m', date: '', q: '' };
let _rewardBound = false;

async function renderRewardTab() {
    const box = document.getElementById('inquiry-tab-reward');
    if (!box.querySelector('#reward-list')) {
        box.innerHTML = `
        <div class="card">
            <div class="card-header-row">
                <h2>🎁 룰렛 실물 당첨 지급 <span class="text-muted" style="font-size:13px; font-weight:400;">쿠폰(5%·10%)은 당첨 즉시 자동 발급·발급 안내 알림톡, 만료 7일 전 안내(#467). 귤박스·업그레이드권은 직접 드린 뒤 [지급완료]</span></h2>
                <div class="row" style="gap:6px;">
                    <button class="btn-sm btn-outline" id="btn-reward-refresh">🔄 새로고침</button>
                </div>
            </div>
            <div class="settlement-tab-bar inq-subtab-bar" style="margin:2px 0 10px;">
                <button class="settlement-tab active" id="reward-sub-btn-pending" onclick="switchRewardSub('pending')">⏳ 미지급</button>
                <button class="settlement-tab" id="reward-sub-btn-all" onclick="switchRewardSub('all')">📋 전체 이력</button>
            </div>
            <div id="reward-stats" style="font-size:13px; margin:4px 0 10px;"></div>
            <div style="display:flex; gap:10px; flex-wrap:wrap; align-items:center; font-size:13px; margin-bottom:10px;">
                <label>기간 <select id="reward-period" class="form-input" style="width:auto; padding:7px 10px; font-size:13px;">
                    <option value="1m" selected>최근 1개월</option>
                    <option value="3m">최근 3개월</option>
                    <option value="6m">최근 6개월</option>
                    <option value="1y">최근 1년</option>
                    <option value="all">전체</option>
                </select></label>
                <label>날짜 <input class="akm-date form-input" id="reward-date" placeholder="YYYY-MM-DD" readonly autocomplete="off" style="width:136px; padding:7px 10px; font-size:13px;"></label>
                <label>검색 <input type="text" id="reward-q" class="form-input" placeholder="회원ID·경품 검색" style="width:170px; padding:7px 10px; font-size:13px;"></label>
            </div>
            <div id="reward-list" class="table-scroll-wrapper"></div>
        </div>`;
        if (typeof initAkmDates === 'function') { try { initAkmDates(box); } catch (e) {} }
        if (!_rewardBound) {
            _rewardBound = true;
            box.addEventListener('change', (e) => {
                if (e.target.id === 'reward-period') { rewardFilter.period = e.target.value; rewardFilter.date = ''; const d = document.getElementById('reward-date'); if (d) d.value = ''; loadRewardList(); }
                if (e.target.id === 'reward-date') { rewardFilter.date = e.target.value; loadRewardList(); }
            });
            box.addEventListener('input', (e) => {
                if (e.target.id === 'reward-q') { rewardFilter.q = e.target.value; clearTimeout(window._rewardQT); window._rewardQT = setTimeout(loadRewardList, 250); }
            });
            box.addEventListener('click', (e) => {
                if (e.target.id === 'btn-reward-refresh') loadRewardList();
            });
        }
    }
    await loadRewardList();
}
window.switchRewardSub = function (v) {
    rewardFilter.status = v;
    for (const t of ['pending', 'all']) {
        const b = document.getElementById('reward-sub-btn-' + t);
        if (b) b.className = t === v ? 'settlement-tab active' : 'settlement-tab';
    }
    loadRewardList();
};
async function loadRewardList() {
    const list = document.getElementById('reward-list');
    if (!list) return;
    list.innerHTML = '<p class="text-muted" style="padding:14px">불러오는 중...</p>';
    let d;
    try { d = await api('/api/agent-office/reward-grants?status=' + encodeURIComponent(rewardFilter.status)); }
    catch (e) { list.innerHTML = `<p class="text-muted" style="padding:14px">목록을 불러오지 못했습니다 — ${aoEsc(e.message)}</p>`; return; }

    let rows = d.grants || [];
    // 기간·날짜·검색 필터 (톡톡 문의와 동일 규격)
    if (rewardFilter.date) {
        rows = rows.filter(g => aoKstDate(g.created_at) === rewardFilter.date);
    } else if (rewardFilter.period !== 'all') {
        const days = { '1m': 31, '3m': 92, '6m': 183, '1y': 366 }[rewardFilter.period] || 31;
        const from = Date.now() - days * 86400000;
        rows = rows.filter(g => new Date(g.created_at).getTime() >= from);
    }
    const q = (rewardFilter.q || '').trim().toLowerCase();
    if (q) rows = rows.filter(g => ((g.member_key || '') + ' ' + (g.nickname || '') + ' ' + (REWARD_LABEL[g.kind] || g.kind)).toLowerCase().includes(q));

    aoRewardBadge(d.pending);
    const stats = document.getElementById('reward-stats');
    if (stats) stats.innerHTML = `<span class="pill ${d.pending ? 'pill-wait' : 'pill-ok'}">⏳ 미지급 ${d.pending}건</span>
        <span class="pill" style="margin-left:6px">📋 조회 ${rows.length}건</span>`;

    // #467: 쿠폰 칸 — 발급 안내·만료·사용 여부를 건별로(발송 원장은 [알림 발송 이력] 채널 「룰렛」)
    const mmdd = (t) => { const s = aoKstDate(t); return s ? s.slice(5).replace('-', '/') : ''; };
    const nst = (s) => s === 'sent' ? '✅' : s === 'dry-run' ? '🧪 검수중' : s === 'no-tel' || s === 'bad-tel' ? '📵 번호 없음' : s ? '❌ ' + aoEsc(s) : '—';
    const couponCell = (g) => {
        if (!/^coupon/.test(g.kind || '')) return '<span class="text-muted">—</span>';
        const p = [];
        if (g.status !== 'granted') { if (g.grant_error) p.push(`<span style="color:#C0392B" title="${aoEsc(g.grant_error)}">⚠️ 자동 발급 실패 — ${aoEsc(String(g.grant_error).slice(0, 48))}</span>`); else p.push('<span class="text-muted">자동 발급 대기</span>'); return p.join(''); }
        if (g.expires_at) p.push(`만료 ${mmdd(g.expires_at)}`);
        p.push(`발급안내 ${nst(g.notify_issue_status)}`);
        if (g.used_at) p.push(`<b style="color:#1E8E4E">사용됨 ${mmdd(g.used_at)}</b>`);
        else if (g.expires_at && new Date(g.expires_at).getTime() < Date.now()) p.push('<span class="text-muted">만료·미사용</span>');
        else if (g.notify_expire_status) p.push(`만료안내 ${nst(g.notify_expire_status)}`);
        else if (!g.issue_no) p.push('<span class="text-muted">쿠폰번호 없음(수동 발급분)</span>');
        return `<span style="font-size:12px">${p.join(' · ')}</span>`;
    };
    const body = rows.length ? rows.map(g => {
        const done = g.status === 'granted';
        const isCoupon = /^coupon/.test(g.kind || '');
        const btns = done
            ? `<button class="btn-sm btn-outline" onclick="aoRewardMark(${g.id}, 'pending')">되돌리기</button>`
            : (isCoupon ? `<button class="btn-sm btn-primary" onclick="aoRewardGrant(${g.id})">🎫 발급+안내</button> <button class="btn-sm btn-outline" onclick="aoRewardMark(${g.id}, 'granted')" title="카페24에서 직접 발급한 경우만">수동 지급완료</button>`
                        : `<button class="btn-sm btn-primary" onclick="aoRewardMark(${g.id}, 'granted')">지급완료</button>`);
        return `<tr>
            <td class="cell-dt">${aoEsc(aoFmtDtShort(g.created_at))}</td>
            <td><span class="pill ${done ? 'pill-ok' : 'pill-wait'}">${done ? '지급완료' : '미지급'}</span></td>
            <td><b>${aoEsc(REWARD_LABEL[g.kind] || g.kind)}</b></td>
            <td style="font-variant-numeric:tabular-nums"><b>${aoEsc(g.member_key)}</b>${g.nickname ? ' <span class="text-muted">(' + aoEsc(g.nickname) + ')</span>' : ''}</td>
            <td class="text-muted">${done ? aoEsc(aoFmtDtShort(g.granted_at)) + (g.granted_by ? ' · ' + aoEsc(g.granted_by) : '') : '-'}</td>
            <td class="reward-coupon-cell">${couponCell(g)}</td>
            <td style="white-space:nowrap">${btns}</td>
        </tr>`;
    }).join('') : `<tr><td colspan="7" class="text-muted" style="text-align:center;padding:18px">${rewardFilter.status === 'pending' ? '미지급 당첨이 없습니다 🎉' : '조회된 당첨 기록이 없습니다'}</td></tr>`;

    list.innerHTML = `<table class="data-table" style="min-width:1060px">
        <thead><tr>
            <th style="width:100px">당첨 일시</th><th style="width:84px">상태</th><th style="width:130px">경품</th>
            <th>회원ID</th><th style="width:170px">지급 처리</th><th style="width:250px">쿠폰·알림</th><th style="width:190px"></th>
        </tr></thead>
        <tbody>${body}</tbody></table>`;
}
// KST 기준 YYYY-MM-DD (날짜 필터 대조용 — UTC 변환으로 하루 밀리는 함정 방지)
function aoKstDate(t) {
    return new Date(new Date(t).getTime() + 9 * 3600 * 1000).toISOString().slice(0, 10);
}
function aoRewardBadge(n) {
    const b = document.getElementById('rewardPendBadge');
    if (!b) return;
    if (n > 0) { b.textContent = n; b.style.display = ''; } else { b.style.display = 'none'; }
}
// #467: 쿠폰 발급+안내(자동 실패 시 재시도) — 서버는 즉시 응답, 발급·검산은 뒤에서(최대 3~4분) → 잠시 뒤 목록 재조회
window.aoRewardGrant = async function (id) {
    if (!confirm('카페24에 쿠폰을 발급하고 발급 안내 알림톡을 보냅니다. 진행할까요?')) return;
    try {
        const r = await api('/api/agent-office/reward-grants/' + id + '/grant', 'POST', {});
        showToast(r.message || '발급을 시작했습니다', 'lime');
        setTimeout(loadRewardList, 12000);
    } catch (e) { showToast('실패 — ' + e.message); }
};
window.aoRewardMark = async function (id, status) {
    try {
        // ⚠️ api(url, method, body) — 위치 인자다. 옵션 객체로 넘기면 method가 객체가 되어 실패한다(#342 오류 원인)
        const r = await api('/api/agent-office/reward-grants/' + id, 'PUT', { status });
        showToast(r.message || '처리되었습니다', 'lime');
        loadRewardList();
    } catch (e) { showToast('실패 — ' + e.message); }
};

// --- 고객문의(문의하기) 탭 (대표 7/27 — 상품문의 탭 구조 재사용. 1:1 비공개·반품/교환/환불은 무조건 직원) ---
async function renderUserInqTab() {
    const box = document.getElementById('inquiry-tab-userinq');
    box.innerHTML = '<div class="card"><p class="text-muted">불러오는 중...</p></div>';
    let d;
    try { d = await api('/api/agent-office/naver/inquiries'); }
    catch (e) {
        box.innerHTML = `<div class="card"><p class="text-muted">목록을 불러오지 못했습니다 — ${aoEsc(e.message)}</p></div>`;
        return;
    }
    if (inquiryActiveTab !== 'userinq') return;
    const scenMap = await scenNoMap();   // 작업B: 재료 시나리오 번호 링크용
    const rows = d.rows || [];
    const isAdmin = (currentUser?.role === 'admin' && currentUser?.position === '대표');
    const pending = rows.filter(r => !r.posted_at && !r.answered);
    const done = rows.filter(r => r.posted_at || r.answered);
    const fmtDt = aoFmtDtShort;   /* #283: "08-08 13:23" 짧은 표기 — 좁은 열에서 분이 잘리지 않게 */
    const toggle = isAdmin ? `
        <label style="white-space:nowrap; display:flex; align-items:center; gap:6px; font-size:13px;">
            <input type="checkbox" class="ui-switch" ${d.auto_post ? 'checked' : ''} onchange="toggleInquiryAutoPost(this.checked)">
            🤖 자동 답변 ${d.auto_post ? '<span class="pill pill-ok">ON</span>' : '<span class="pill pill-off">OFF (승인 모드)</span>'}
        </label>` : (d.auto_post ? '<span class="pill pill-ok">🤖 자동 답변 ON</span>' : '<span class="pill pill-off">🤖 자동 답변 OFF (승인 모드)</span>');
    const pendingHtml = pending.length ? pending.map(r => {
        const raw = r.raw || {};
        const badge = r.post_error ? '<span class="pill pill-off" style="color:#c0392b;">⚠️ 답변 실패</span>'
            : r.ai_status === 'claim' ? '<span class="pill pill-off">🧾 클레임 — 직원 처리</span>'
            : r.ai_status === 'draft' ? '<span class="pill pill-wait">🤖 AI 초안 (대기)</span>'
            : '<span class="pill pill-off">✍️ 직원 답변 필요</span>';
        return `
        <div style="border:1px solid var(--border,#e2e2e6); border-radius:10px; padding:12px; margin-bottom:10px;">
            <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap; font-size:13px;">
                ${badge}
                <span class="pill pill-wait" style="font-size:11px;">${aoEsc(raw.category || '기타')}</span>
                <b>${aoEsc(raw.product_name || '(상품 없음)')}</b>
                <span class="text-muted">${fmtDt(raw.registered_at)}</span>
                ${(() => { const l = scenLinksFromNames(r.scenario_name, scenMap); return l ? `<span class="text-muted">재료: ${l}</span>` : ''; })()}
            </div>
            <div style="white-space:pre-wrap; background:var(--bg-soft,#f7f7f9); border-radius:8px; padding:10px; margin:8px 0; font-size:13px;">${aoEsc([raw.title, raw.content].filter(Boolean).join('\n'))}</div>
            ${r.post_error ? `<div style="color:#c0392b; font-size:12px; margin-bottom:6px;">실패 사유: ${aoEsc(r.post_error)}</div>` : ''}
            <div class="text-muted" style="font-size:12px; margin-bottom:4px;">1:1 문의 답변입니다 — 고객 이름·연락처·주문번호를 넣지 마세요 (걸리면 차단됩니다)</div>
            <textarea id="inq-answer-${r.inquiry_id}" rows="5" class="form-input" style="font-size:13px;" placeholder="답변을 작성하세요">${aoEsc(r.ai_draft || '')}</textarea>
            <div style="margin-top:6px;"><button class="btn-primary" onclick="postInquiryAnswer('${r.inquiry_id}')">📤 답변 등록</button></div>
        </div>`;
    }).join('') : '<p class="text-muted">답변 대기 중인 문의가 없습니다 🎉</p>';
    // 대표 7/27 2차: 톡톡·상품문의와 동일 규격 (고정 열폭·상품 말줄임·min-width 가로 스크롤)
    const doneHtml = done.length ? `
        <table class="data-table" style="table-layout:fixed; width:100%; min-width:720px;">
        <colgroup><col style="width:96px"><col style="width:60px"><col style="width:130px"><col style="width:28%"><col><col style="width:110px"></colgroup>
        <thead><tr><th class="cell-dt">일시</th><th>유형</th><th>상품</th><th>질문</th><th>답변</th><th>게시</th></tr></thead><tbody>
        ${done.map(r => {
            const raw = r.raw || {};
            const by = r.posted_by === 'auto' ? '🤖 자동' : (r.posted_by ? '✍️ ' + aoEsc(r.posted_by) : '판매자센터');
            return `<tr>
                <td class="cell-dt">${fmtDt(r.posted_at || raw.registered_at)}</td>
                <td style="overflow:hidden;">${aoEsc(raw.category || '')}</td>
                <td style="overflow:hidden;"><div style="white-space:nowrap; overflow:hidden; text-overflow:ellipsis;" title="${aoEsc(raw.product_name || '')}">${aoEsc(raw.product_name || '')}</div></td>
                <td style="overflow:hidden;">${qnaClipHtml([raw.title, raw.content].filter(Boolean).join('\n'))}</td>
                <td style="overflow:hidden;">${qnaClipHtml(raw.answer_content || r.ai_draft || '(판매자센터에서 답변 — 답변 본문은 다음 수집 때 반영)')}</td>
                <td>${by}<div class="text-muted" style="font-size:11px;">${scenLinksFromNames(r.scenario_name, scenMap) || '기록 없음'}</div></td>
            </tr>`;
        }).join('')}</tbody></table>` : '<p class="text-muted">아직 답변된 문의가 없습니다</p>';
    box.innerHTML = `
        <div class="card">
            <div class="card-header-row">
                <h2>📮 고객문의 자동답변 <span class="text-muted" style="font-size:13px; font-weight:400;">30분마다 수집 · 1:1 비공개 답변 · 반품·교환·환불은 항상 직원 처리</span></h2>
                <div style="display:flex; gap:10px; align-items:center;">
                    ${toggle}
                    <button class="btn-sm btn-outline" onclick="renderUserInqTab()">🔄 새로고침</button>
                </div>
            </div>
            <div class="sch-brief" style="margin:4px 0 12px;">
                <span class="sch-b-chip">✍️ 대기 <b>${pending.length}건</b></span>
                <span class="sch-b-chip">✅ 답변됨 <b>${done.length}건</b></span>
                <span style="color:var(--text-mid,#667085); font-size:12px;">등록된 답변 수정은 판매자센터에서 해주세요</span>
            </div>
            <h3 style="font-size:14px; margin:6px 0;">✍️ 직원 답변 필요</h3>
            ${pendingHtml}
            <h3 style="font-size:14px; margin:14px 0 6px;">✅ 답변 완료 <span class="text-muted" style="font-size:12px; font-weight:400;">(자동 답변분을 확인해주세요)</span></h3>
            <div class="table-scroll-wrapper">${doneHtml}</div>
        </div>`;
}
window.postInquiryAnswer = async function(id) {
    const el = document.getElementById('inq-answer-' + id);
    const content = el ? el.value.trim() : '';
    if (!content) return showToast('⚠️ 답변 내용을 입력해주세요');
    if (!confirm('이 답변을 고객문의에 등록할까요? (문의 고객에게 바로 전달됩니다)')) return;
    try { await api('/api/agent-office/naver/inquiries/' + id + '/answer', 'POST', { content }); showToast('✅ 답변 등록 완료 — 고객에게 전달되었습니다', 'lime'); }
    catch (e) { showToast('❌ 답변 실패 — ' + String(e.message || '').slice(0, 80)); }
    renderUserInqTab().catch(console.error);
};
window.toggleInquiryAutoPost = async function(enabled) {
    try {
        await api('/api/agent-office/naver/inquiry-auto-post', 'PUT', { enabled });
        showToast(enabled ? '🤖 고객문의 자동 답변 켬 완료' : '⏸ 자동 답변 끔 완료 — 승인 모드', 'lime');
    } catch (e) { akmAlert(e.message); }
    renderUserInqTab().catch(console.error);
};
// --- 상품문의(Q&A) 탭 (STEP E v2 — 자동 게시·직원 폴백. 게시된 답변 수정은 판매자센터에서) ---
async function renderQnaTab() {
    const box = document.getElementById('inquiry-tab-qna');
    box.innerHTML = '<div class="card"><p class="text-muted">불러오는 중...</p></div>';
    let d;
    try { d = await api('/api/agent-office/naver/qnas'); }
    catch (e) {
        box.innerHTML = `<div class="card"><p class="text-muted">목록을 불러오지 못했습니다 — ${aoEsc(e.message)}</p></div>`;
        return;
    }
    if (inquiryActiveTab !== 'qna') return; // 늦게 온 응답이 다른 탭을 덮어쓰는 경합 방지
    const scenMap = await scenNoMap();   // 작업B: 재료 시나리오 번호 링크용
    const rows = d.rows || [];
    const isAdmin = (currentUser?.role === 'admin' && currentUser?.position === '대표');
    const pending = rows.filter(r => !r.posted_at && !r.answered);          // 직원 답변 필요 (SKIP·초안 대기·실패)
    const done = rows.filter(r => r.posted_at || r.answered);
    const fmtDt = aoFmtDtShort;   /* #283: "08-08 13:23" 짧은 표기 — 좁은 열에서 분이 잘리지 않게 */
    const toggle = isAdmin ? `
        <label style="white-space:nowrap; display:flex; align-items:center; gap:6px; font-size:13px;">
            <input type="checkbox" class="ui-switch" ${d.auto_post ? 'checked' : ''} onchange="toggleQnaAutoPost(this.checked)">
            🤖 자동 게시 ${d.auto_post ? '<span class="pill pill-ok">ON</span>' : '<span class="pill pill-off">OFF (승인 모드)</span>'}
        </label>` : (d.auto_post ? '<span class="pill pill-ok">🤖 자동 게시 ON</span>' : '<span class="pill pill-off">🤖 자동 게시 OFF (승인 모드)</span>');
    const pendingHtml = pending.length ? pending.map(r => {
        const raw = r.raw || {};
        const badge = r.post_error ? '<span class="pill pill-off" style="color:#c0392b;">⚠️ 게시 실패</span>'
            : r.ai_status === 'draft' ? '<span class="pill pill-wait">🤖 AI 초안 (게시 대기)</span>'
            : '<span class="pill pill-off">✍️ 직원 답변 필요</span>';
        return `
        <div style="border:1px solid var(--border,#e2e2e6); border-radius:10px; padding:12px; margin-bottom:10px;">
            <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap; font-size:13px;">
                ${badge}
                <b>${aoEsc(raw.product_name || '(상품명 없음)')}</b>
                <span class="text-muted">${aoEsc(raw.masked_writer_id || '')} · ${fmtDt(raw.create_date)}</span>
                ${(() => { const l = scenLinksFromNames(r.scenario_name, scenMap); return l ? `<span class="text-muted">재료: ${l}</span>` : ''; })()}
            </div>
            <div style="white-space:pre-wrap; background:var(--bg-soft,#f7f7f9); border-radius:8px; padding:10px; margin:8px 0; font-size:13px;">${aoEsc(raw.question || '')}</div>
            ${r.post_error ? `<div style="color:#c0392b; font-size:12px; margin-bottom:6px;">실패 사유: ${aoEsc(r.post_error)}</div>` : ''}
            <div class="text-muted" style="font-size:12px; margin-bottom:4px;">⚠️ 공개 게시판입니다 — 고객 이름·연락처·주문번호·주소를 넣지 마세요 (걸리면 게시가 차단됩니다)</div>
            <textarea id="qna-answer-${r.question_id}" rows="5" class="form-input" style="font-size:13px;" placeholder="답변을 작성하세요">${aoEsc(r.ai_draft || '')}</textarea>
            <div style="margin-top:6px;"><button class="btn-primary" onclick="postQnaAnswer('${r.question_id}')">📤 게시</button></div>
        </div>`;
    }).join('') : '<p class="text-muted">답변 대기 중인 문의가 없습니다 🎉</p>';
    // 대표 7/27 2차: 톡톡 문의와 동일 규격 — 고정 열폭·상품 말줄임·모바일은 표만 가로 스크롤(min-width)
    const doneHtml = done.length ? `
        <table class="data-table" style="table-layout:fixed; width:100%; min-width:680px;">
        <colgroup><col style="width:96px"><col style="width:140px"><col style="width:30%"><col><col style="width:110px"></colgroup>
        <thead><tr><th class="cell-dt">일시</th><th>상품</th><th>질문</th><th>답변</th><th>게시</th></tr></thead><tbody>
        ${done.map(r => {
            const raw = r.raw || {};
            const by = r.posted_by === 'auto' ? '🤖 자동' : (r.posted_by ? '✍️ ' + aoEsc(r.posted_by) : '판매자센터');
            const ans = r.ai_draft || raw.answer || '';
            return `<tr>
                <td class="cell-dt">${fmtDt(r.posted_at || raw.create_date)}</td>
                <td style="overflow:hidden;"><div style="white-space:nowrap; overflow:hidden; text-overflow:ellipsis;" title="${aoEsc(raw.product_name || '')}">${aoEsc(raw.product_name || '')}</div></td>
                <td style="overflow:hidden;">${qnaClipHtml(raw.question || '')}</td>
                <td style="overflow:hidden;">${qnaClipHtml(ans)}</td>
                <td>${by}<div class="text-muted" style="font-size:11px;">${scenLinksFromNames(r.scenario_name, scenMap) || '기록 없음'}</div></td>
            </tr>`;
        }).join('')}</tbody></table>` : '<p class="text-muted">아직 게시된 답변이 없습니다</p>';
    box.innerHTML = `
        <div class="card">
            <div class="card-header-row">
                <h2>🛰️ 상품문의 자동답변 <span class="text-muted" style="font-size:13px; font-weight:400;">30분마다 수집 · AI가 시나리오를 재료로 답변 작성(재료에 없는 내용은 SKIP) · 나머지는 아래에서 직접</span></h2>
                <div style="display:flex; gap:10px; align-items:center;">
                    ${toggle}
                    <button class="btn-sm btn-outline" onclick="renderQnaTab()">🔄 새로고침</button>
                </div>
            </div>
            <div class="sch-brief" style="margin:4px 0 12px;">
                <span class="sch-b-chip">✍️ 대기 <b>${pending.length}건</b></span>
                <span class="sch-b-chip">✅ 게시·답변됨 <b>${done.length}건</b></span>
                <span style="color:var(--text-mid,#667085); font-size:12px;">게시된 답변 수정·삭제는 판매자센터에서 해주세요</span>
            </div>
            <h3 style="font-size:14px; margin:6px 0;">✍️ 직원 답변 필요</h3>
            ${pendingHtml}
            <h3 style="font-size:14px; margin:14px 0 6px;">✅ 게시·답변 완료 <span class="text-muted" style="font-size:12px; font-weight:400;">(매일 자동 게시분을 확인해주세요)</span></h3>
            <div class="table-scroll-wrapper">${doneHtml}</div>
        </div>`;
}
// 긴 질문·답변 접기/펼치기 — 잘라 보여주지 않고 전체를 담되 접어둠, 누르면 전체 (대표 7/27)
// 기준 60자 (7/27 2차 — 모바일 좁은 칸에서 90자 질문이 15줄로 늘어지던 것 방지)
function qnaClipHtml(text) {
    const t = String(text || '');
    if (t.length <= 60) return `<div style="white-space:pre-wrap;">${aoEsc(t)}</div>`;
    return `<div onclick="qnaClipToggle(this)" style="cursor:pointer;" title="누르면 전체 보기/접기">
        <div class="qna-clip">${aoEsc(t)}</div>
        <div class="qna-clip-hint" style="color:var(--primary,#4f46e5); font-size:11px; margin-top:3px;">▼ 눌러서 전체 보기</div>
    </div>`;
}
window.qnaClipToggle = function(el) {
    const c = el.querySelector('.qna-clip'), h = el.querySelector('.qna-clip-hint');
    const open = c.classList.toggle('open');
    if (h) h.textContent = open ? '▲ 접기' : '▼ 눌러서 전체 보기';
};
window.postQnaAnswer = async function(id) {
    const el = document.getElementById('qna-answer-' + id);
    const content = el ? el.value.trim() : '';
    if (!content) return showToast('⚠️ 답변 내용을 입력해주세요');
    if (!confirm('이 답변을 네이버 상품문의에 게시할까요? (공개 게시판에 즉시 노출됩니다)')) return;
    // 디자인 가이드: 성공·실패 모두 토스트 (원시 브라우저 alert 금지 — 대표 7/27). 상세 사유는 목록의 실패 표시로
    try { await api('/api/agent-office/naver/qnas/' + id + '/answer', 'POST', { content }); showToast('✅ 게시 등록 완료 — 판매자센터에 반영되었습니다', 'lime'); }
    catch (e) { showToast('❌ 게시 실패 — ' + String(e.message || '').slice(0, 80)); }
    renderQnaTab().catch(console.error);
};
window.toggleQnaAutoPost = async function(enabled) {
    try {
        await api('/api/agent-office/naver/qna-auto-post', 'PUT', { enabled });
        showToast(enabled ? '🤖 자동 게시 켬 완료' : '⏸ 자동 게시 끔 완료 — 승인 모드 (초안이 대기 목록에 쌓입니다)', 'lime');
    } catch (e) { akmAlert(e.message); }
    renderQnaTab().catch(console.error);
};
// '준비중' = 봇 미노출 (판매가 세팅 전 상태 — 품목별 금액 연동으로 자동 등록된 신규 품목)
const BOTPROD_STATUSES = ['준비중', '판매중', '품절', '시즌종료'];
// #1110 ③ 판매현황 찾기·상태 알약(화면 안 필터) — 기본 = 전체(판매중이 맨 위 · 대표 11/11) · 찾기 글이 있으면 상태와 무관하게 전체에서
let bpFilter = '전체';
const bpQ = () => String(document.getElementById('botprod-q')?.value || '').trim().toLowerCase().replace(/\s+/g, ' ');
const bpDirty = () => !!document.querySelector('#botprod-list button[id^="botprod-save-"]:not([disabled])');
window.setBotProdFilter = function(f) {
    if (f === bpFilter) return;
    if (bpDirty()) return showToast('⚠️ 저장 안 한 줄이 있어요 — 먼저 [저장]을 눌러 주세요');
    bpFilter = f; drawBotProducts();
};
async function renderBotProducts() {
    const d = await api('/api/agent-office/bot-products');
    botProducts = d.products || [];
    drawBotProducts();
    renderBotProductLogs().catch(console.error);
    // (지시 #112) 시즌 대기·시기 지식은 독립 탭('season')으로 이동 — 여기서 렌더하지 않음
    // (지시 #407) 발송 휴무일·알림 발송 이력도 독립 탭으로 분리 — 각 탭 진입 시 switchInquiryTab이 렌더
}
function drawBotProducts() {
    const isAdmin = (currentUser?.role === 'admin' && currentUser?.position === '대표');
    const q = bpQ();
    const bpShown = q
        ? botProducts.filter(p => (String(p.name || '') + ' ' + String(p.price || '') + ' ' + String(p.naver_product_no || '')).toLowerCase().replace(/\s+/g, ' ').includes(q))
        : (bpFilter === '전체' ? botProducts : botProducts.filter(p => p.status === bpFilter));
    {   // 상태 알약(건수) — 찾는 중에는 어느 알약도 켜지 않는다(전체에서 찾는 중)
        const box = document.getElementById('botprod-filter');
        if (box) box.innerHTML = ['전체', '판매중', '품절', '준비중', '시즌종료'].map(s => {
            const n = s === '전체' ? botProducts.length : botProducts.filter(p => p.status === s).length;
            return `<button type="button" class="settlement-tab${!q && bpFilter === s ? ' active' : ''}" aria-pressed="${!q && bpFilter === s}" onclick="setBotProdFilter('${s}')">${s} ${n}</button>`;
        }).join('');
        const found = document.getElementById('botprod-found');
        if (found) found.textContent = q ? `전체 ${botProducts.length}개 중 ${bpShown.length}개` : '';
    }
    // #483(대표 9/30 「두서없이 나온다 — 품목별로라도 나와야 입력하기 쉽다」): 화면 표시만 품목별로 묶는다(서버 순서·저장·삭제 무변경).
    //   품목 = 이름의 「 / 」 앞(예: 고당도 하우스감귤 · 과즙팡팡 황금향). 파는 중인 품목 묶음이 위, 품절·시즌종료만 남은 묶음이 아래.
    //   묶음 안에서는 준비중(가격 입력할 것) → 판매중 → 품절 → 시즌종료, 같은 상태는 이름순.
    const BP_ST_ORD = { '판매중': 0, '품절': 1, '준비중': 2 };   // #1110(대표 11/11): 판매중 → 품절 → 준비중 → 시즌종료(종전 = 준비중이 맨 앞)
    //   「 / 」가 없는 이름(「과수 및 크기: 제주산 레드키위 10kg(로얄과)」·「최상품 청귤(풋귤) 10kg」)은 앞 머리말(「…:」)과 무게 이하를 떼어 묶는다.
    const bpGroupOf = p => {
        const nm = String(p.name || '').trim();
        if (nm.includes(' / ')) return nm.split(' / ')[0].trim();
        const g = nm.replace(/^[^:]{1,20}:\s*/, '').replace(/\s*\d+(\.\d+)?\s*kg.*$/i, '').trim();
        return g || nm;
    };
    const bpGroups = new Map();
    for (const p of bpShown) { const g = bpGroupOf(p); if (!bpGroups.has(g)) bpGroups.set(g, []); bpGroups.get(g).push(p); }
    const bpActive = list => -Math.min(...list.map(p => BP_ST_ORD[p.status] ?? 3));   // 묶음 자리 = 그 묶음에서 가장 앞선 상태(판매중이 든 묶음이 맨 위 · 큰 값이 앞)
    const bpOrdered = [...bpGroups.entries()]
        .sort((a, b) => (bpActive(b[1]) - bpActive(a[1])) || a[0].localeCompare(b[0], 'ko'))
        .map(([g, list]) => [g, list.slice().sort((x, y) => ((BP_ST_ORD[x.status] ?? 3) - (BP_ST_ORD[y.status] ?? 3)) || String(x.name).localeCompare(String(y.name), 'ko'))]);
    const bpHead = (g, list) => {
        const cnt = s => list.filter(p => p.status === s).length;
        const parts = [['준비중', '가격 입력 필요'], ['판매중', '판매중'], ['품절', '품절'], ['시즌종료', '시즌종료']]
            .filter(([s]) => cnt(s)).map(([s, l]) => `${l} ${cnt(s)}`);
        return `<tr class="bp-group"><td colspan="7" style="background:var(--bg,#F2F3F5); font-weight:700; padding:10px 12px;">${escapeHtml(g)} <span style="font-weight:500; color:var(--text-mid,#667085); font-size:12px; margin-left:6px;">${list.length}개 · ${parts.join(' · ')}</span></td></tr>`;
    };
    // 지시 #152: 행 일괄 저장(변경 행만 활성)·예약발송 토글(O일 때만 날짜칸)·안내문 펼치기
    const bpRow = p => `
        <tr id="botprod-row-${p.id}">
            <td>${escapeHtml(p.name)}${p.status === '준비중' ? ' <span class="pill pill-wait" style="font-size:11px;">가격 미세팅 · 봇 미노출</span>' : ''}${p.naver_product_no ? `<div style="font-size:11px; color:var(--text-muted,#888); margin-top:2px;">🛰️ 네이버 ${p.naver_product_no}</div>` : ''}</td>
            <td class="bp-st" style="white-space:nowrap;">${BOTPROD_STATUSES.map(s =>
                `<button class="btn-sm ${p.status === s ? 'btn-primary' : 'btn-outline'}" data-bp-status="${s}" onclick="pickBotProdStatus(${p.id}, '${s}')">${s}</button>`).join(' ')}</td>
            <td class="bp-price"><input type="text" id="botprod-price-${p.id}" value="${escapeHtml(p.price || '')}" placeholder="가격" oninput="markBotProdDirty(${p.id})" style="width:110px; padding:6px; border:1px solid var(--border,#ccc); border-radius:8px;"></td>
            <td style="white-space:nowrap;">${(() => {   /* 지시 #156→#160: 단계형 뱃지 — ✅ 전부 준비 / 🔵 주문톡 OK·발송안내문 필요(정상 중간 상태) / ⚠️ 실제 결함만 / 회색 발송 대상 아님 */
                const hasGuide = !!String(p.shipping_guide || '').trim();
                if (!BOTPROD_STATUSES.includes(p.status)) return `<span class="pill" style="background:#FDECEA; color:#C0392B; font-size:11px; cursor:help;" title="상태값 이상(${escapeHtml(String(p.status))}) — 주문 알림톡 처리 불가, 상태를 다시 지정해주세요">⚠️ 미설정</span>`;
                if (p.status !== '판매중') return `<span class="pill" style="background:#EEF0F4; color:#767A83; font-size:11px; cursor:help;" title="판매중이 아니라 주문·알림톡 발송 대상이 아닙니다 (판매중 전환 시 자동 판정)">— 발송 대상 아님</span>`;
                if (!hasGuide) return `<span class="pill" style="background:#EAF1FD; color:#1D5BBF; font-size:11px; cursor:help;" title="주문완료 알림톡(승인 템플릿)은 정상 발송되는 상태입니다. 발송 시점 안내문(LMS·발송안내 알림톡 재료)이 아직 없습니다${p.reserve_ship_start ? ' — 예약 상품은 시즌 전 정상, 발송 시작 전까지 안내문 입력 권장' : ''}">🔵 주문톡 OK · 발송안내문 필요</span>`;
                return `<span class="pill" style="background:#E8F8EF; color:#1E8E4E; font-size:11px;" title="주문·발송 알림톡 전부 준비 완료 (승인 템플릿 자동 발송)">✅ 알림톡 템플릿 설정완료</span>`;
            })()}</td>
            <td>
                <textarea id="botprod-guide-${p.id}" rows="2" placeholder="발송 안내문 (LMS 장문 — 먹는법·보관법. {{내일요일}}·{{모레요일}} = 발송 시 요일 자동 치환)" oninput="markBotProdDirty(${p.id})" style="width:230px; min-width:180px; padding:6px; border:1px solid var(--border,#ccc); border-radius:8px; font:inherit; font-size:12px; resize:vertical;">${escapeHtml(p.shipping_guide || '')}</textarea>
                <button class="btn-sm btn-outline" onclick="toggleBotProdMore('botprod-guide-${p.id}', this)" style="vertical-align:top; font-size:11px;">펼치기</button>
            </td>
            <td style="white-space:nowrap;">
                <label style="display:inline-flex; align-items:center; gap:4px; font-size:12px; cursor:pointer;">
                    <input type="checkbox" id="botprod-rsvon-${p.id}" ${p.reserve_ship_start ? 'checked' : ''} onchange="toggleBotProdReserve(${p.id})"> 예약발송
                </label>
                <input type="text" id="botprod-rss-${p.id}" class="akm-date" value="${escapeHtml(p.reserve_ship_start ? String(p.reserve_ship_start).slice(0, 10) : '')}" placeholder="날짜 선택" readonly autocomplete="off"
                    oninput="markBotProdDirty(${p.id})" onchange="markBotProdDirty(${p.id})"
                    style="width:105px; padding:6px; border:1px solid var(--border,#ccc); border-radius:8px; font-size:12px; cursor:pointer; ${p.reserve_ship_start ? '' : 'display:none;'}">
            </td>
            <td style="white-space:nowrap;">
                <button class="btn-sm btn-outline" id="botprod-save-${p.id}" onclick="saveBotProdRow(${p.id})" disabled style="opacity:.45;">저장</button>
                ${(isAdmin && p.deletable) ? `<button class="btn-sm btn-outline" style="color:#c0392b;" onclick="deleteBotProd(${p.id})">삭제</button>` : ''}
            </td>
        </tr>`;
    const rows = bpOrdered.map(([g, list]) => bpHead(g, list) + list.map(bpRow).join('')).join('');
    document.getElementById('botprod-list').innerHTML = `
        <table class="data-table"><thead><tr><th>품목명</th><th>상태</th><th>가격</th><th>📨 알림톡</th><th>📦 발송 안내문(LMS)</th><th>📅 예약발송 여부</th><th></th></tr></thead>
        <tbody>${rows || `<tr class="empty-row"><td colspan="7">${!botProducts.length ? '등록된 품목이 없습니다.' : q ? '찾는 품목이 없어요. 글자를 줄여서 다시 찾아 보세요.' : `「${escapeHtml(bpFilter)}」 품목이 없어요.`}</td></tr>`}</tbody></table>
        <p class="text-muted" style="font-size:12px; margin-top:6px;">📨 알림톡: 카카오 승인 템플릿(알리고)으로만 발송되므로 품목별 문구 입력이 아니라 준비 상태 뱃지로 표시 — ⚠️ 미설정에 마우스를 올리면 미비 항목이 보입니다. · 📦 발송 안내문: 발송 시점에 문자(LMS)로 나갈 장문 안내(먹는법·보관법 — {{내일요일}}·{{모레요일}}은 발송 시 요일로 자동 치환). · 📅 예약발송(#152): 체크하면 날짜칸이 열리고, 주문 알림톡에 "N월 N일부터 순차 발송 예정"으로 들어갑니다. 체크 해제 = 일반 자동 발송일 계산으로 복귀. · 변경한 행만 [저장] 버튼이 켜지며, 행의 상태·가격·안내문·예약발송이 한 번에 저장됩니다.</p>`;
}
// --- 📬 알림 발송 이력 통합 (지시 #176) — 한 줄 = 한 주문. 주문안내·발송안내 두 칸이 각각 채워짐 ---
//     구 2화면(#92 주문 알림톡·발주확인 이력 / #76 발송 안내 이력) 기능 전수 흡수: 발주확인 표기·수기 처리 필요만(→실패·보류 필터)·
//     문면 보기(종류+템플릿 코드)·수동 재발송(구 [발송 안내 보내기])·새로고침·건너뜀 표기·보류 [오늘]/[내일](#171).
// 지시 #180-A1: 100건씩 [더보기] 페이징 — 표시 상한(300) 폐지. 조건이 바뀌면 1페이지부터, [더보기]는 누적.
let notifyLogShown = 0;    // 현재 화면에 쌓인 행 수
let notifyLogTotal = 0;    // 조회 조건 전체 건수(요약 줄 기준 — 표시분과 분리)
let notifyLogSeq = 0;      // #204-2: 요청 순번 — 겹친 조회에서 늦게 온 응답을 버리기 위한 가드
const NOTIFY_PAGE = 100;
// 지시 #219: 유선번호(02~09권·070·15xx~18xx) 판정 — 재조회 번호가 마스킹(별표) 형태여도 앞자리로 판정 가능.
//   휴대폰(01x)만 알림톡 가능 → 그 외는 「번호 오류」(중립·조치 불요·재안내 없음).
function akmIsBadTelStr(s) { const t = String(s || '').replace(/[^0-9*]/g, ''); return t.length >= 4 && (/^0(?!1)/.test(t) || /^1[5-9]/.test(t)); }
// ── #412(대표 GO 8/26): 선표시·후채움 — 목록은 fast=1로 즉시 그리고(마스킹 번호), 풀번호·성함·선물하기 보정은
//    POST /notify-logs/enrich가 뒤에서 공급해 그 자리에서 채운다(굼뜬 느낌의 주범 = 응답 전 동기 재조회 대기 제거).
let _nlogRowByKey = {};      // 현재 화면 행 데이터(order_key → row) — 후채움 패치용
let _nlogSumCtx = null;      // 요약 줄 재렌더 재료
let _nlogFixSeq = -1;        // summary_fix 중복 적용 방지(조회 순번당 1회)
function nlogRecvHtml(r) {
    /* 지시 #409: 쿠팡 안심번호(050) — 유선 판정보다 먼저 검사(정상 수신처·중립 표기) */
    const cpSafeTel = String(r.order_key || '').startsWith('cp:') && r.k_status !== 'bad-tel' && r.l_status !== 'bad-tel'
        && /^050/.test(String(r.receiver_full || r.receiver_masked || '').replace(/[^0-9*]/g, ''))
        ? (r.receiver_full || r.receiver_masked) : null;
    /* 지시 #219: 유선번호 「번호 오류」 — 선물하기 판정보다 먼저 / 지시 #199: 선물하기 = 중립 표기 */
    const isBad = r.k_status === 'bad-tel' || r.l_status === 'bad-tel' || akmIsBadTelStr(r.receiver_full);
    const isGift = r.k_status === 'gift-masked' || r.l_status === 'gift-masked' || /[*]/.test(String(r.receiver_full || ''));
    const main = cpSafeTel
        ? `${escapeHtml(cpSafeTel)} <span class="pill" style="background:#EEF1F6; color:#5A616B; font-size:11px;">🛡️ 안심번호</span>`
        : isBad ? `<span class="pill" style="background:var(--bg,#F2F3F5); color:var(--text-mid,#667085); font-size:11px;">📵 번호 오류 (유선)</span>`
        : isGift ? `<span class="pill" style="background:var(--bg,#F2F3F5); color:var(--text-mid,#667085); font-size:11px;">🎁 선물하기 (번호 비공개)</span>`
        : escapeHtml(r.receiver_full || r.receiver_masked || '-');
    /* 지시 #193 C: *** 건 = 경고 뱃지 + [재조회] — 종전 조건 그대로 */
    const addon = (cpSafeTel || isBad || isGift) ? '' : (r.receiver_full ? '' : (r.receiver_masked === '***'
        ? `<div style="margin-top:3px;"><span class="pill" style="background:#FDECEA; color:var(--danger,#F04438); font-size:11px;">⚠️ 수동 연락 필요</span>
             <button class="btn-sm btn-outline" style="margin-left:4px; padding:2px 8px; font-size:11px;" onclick="retryReceiverTel('${escapeHtml(r.order_key || '')}', this)">재조회</button></div>`
        : ''));
    return main + addon;
}
function nlogRenderSummary() {
    const sumEl = document.getElementById('notify-log-summary');
    if (!sumEl || !_nlogSumCtx) return;
    const { s, cond, searched, ranged } = _nlogSumCtx;
    const tail = `주문안내 ${s.order_notice || 0} · 발송안내 ${s.ship_notice || 0} · 실패 ${s.failed || 0} · 보류 ${s.hold || 0}${Number(s.no_tel) > 0 ? " · ⚠️ 수동 연락 " + s.no_tel : ""}${Number(s.gift) > 0 ? " · 🎁 선물하기 " + s.gift : ""}${Number(s.bad_tel) > 0 ? " · 📵 번호 오류 " + s.bad_tel : ""}`;
    sumEl.textContent = ranged
        ? `조회 결과 ${notifyLogTotal}건 (${cond}${searched}) — 당일 집계: ${tail}`
        : `오늘: ${tail} · 건너뜀 ${s.skipped || 0}`;
}
function nlogApplyTels(tels, summaryFix, seq) {
    if (seq !== notifyLogSeq) return;   // 그 사이 새 조회가 시작됨 — 이 후채움은 폐기(#204-2 순번 가드와 동일)
    for (const k of Object.keys(tels || {})) {
        const r = _nlogRowByKey[k]; if (!r) continue;
        if (tels[k].tel) r.receiver_full = tels[k].tel;
        if (tels[k].name) r.buyer_name = tels[k].name;
        const tr = document.querySelector('#notify-log-list tr[data-okey="' + String(k).replace(/"/g, '\\"') + '"]');
        if (!tr) continue;
        const bt = tr.querySelector('td.nlog-buyer'); if (bt) { bt.textContent = r.buyer_name || '-'; bt.title = r.buyer_name || ''; }
        const rt = tr.querySelector('td.nlog-recv'); if (rt) rt.innerHTML = nlogRecvHtml(r);
    }
    if (summaryFix && _nlogSumCtx && _nlogFixSeq !== seq) {   // 절대값 교체(서버가 전체 재계산) — 이중 합산 없음
        _nlogFixSeq = seq;
        _nlogSumCtx.s.gift = summaryFix.gift; _nlogSumCtx.s.no_tel = summaryFix.no_tel; _nlogSumCtx.s.bad_tel = summaryFix.bad_tel;
        nlogRenderSummary();
    }
}
async function nlogEnrich(keys, seq) {
    if (!keys.length) return;
    try {
        const d = await api('/api/agent-office/notify-logs/enrich', 'POST', { orderKeys: keys });
        nlogApplyTels(d.tels || {}, d.summary_fix || null, seq);
    } catch (_) { /* 후채움 실패 = 마스킹 표시 유지(종전 재조회 실패 폴백과 동일) */ }
}
async function renderNotifyLogs(opts) {
    const append = !!(opts && opts.append);
    const el = document.getElementById('notify-log-list');
    if (!el) return;
    const filter = document.getElementById('notify-log-filter')?.value || 'all';
    const chSel = document.getElementById('notify-log-ch')?.value || 'all';   // 지시 #405: 채널(플랫폼) 필터
    // 지시 #178-3: 날짜 구간·검색어(연락처 뒷자리/품목) 파라미터
    const from = document.getElementById('notify-log-from')?.value.trim() || '';
    const to = document.getElementById('notify-log-to')?.value.trim() || '';
    const q = document.getElementById('notify-log-q')?.value.trim() || '';
    if (!append) notifyLogShown = 0;   // 조건 변경·재조회 = 1페이지부터
    if (!append) _nlogRowByKey = {};   // #412: 새 조회 = 후채움 행맵 리셋
    const qs = ['filter=' + encodeURIComponent(filter), 'ch=' + encodeURIComponent(chSel), 'fast=1', 'limit=' + NOTIFY_PAGE, 'offset=' + notifyLogShown];   /* #412: 선표시 모드 */
    if (from && to) qs.push('from=' + encodeURIComponent(from), 'to=' + encodeURIComponent(to));
    if (q) qs.push('q=' + encodeURIComponent(q));
    /* 🔴 지시 #204-2: "모두 표시됨 (60 / 30건)" — 분자가 분모를 넘던 원인.
       조회가 두 번 겹치면(필터 전환 직후 재조회, [재조회] 성공 후 자동 갱신 등)
       두 응답이 각각 notifyLogShown 에 더해져 표시분이 실제의 2배로 부풀었다(DB는 30/30 정상).
       늦게 도착한 응답은 폐기하고, 표시분은 누적이 아니라 append 여부로 확정한다. (#181 요청 순번 가드와 같은 방식) */
    const mySeq = ++notifyLogSeq;
    const d = await api('/api/agent-office/notify-logs?' + qs.join('&'));
    if (mySeq !== notifyLogSeq) return;   // 그 사이 새 조회가 시작됨 → 이 응답은 버린다(화면·카운터 오염 방지)
    notifyLogTotal = Number(d.total || 0);
    { const note = document.getElementById('notify-log-range-note'); if (note) { const days = Number(d.default_days) || 0; note.hidden = !(days > 0) || !!(from && to); if (days > 0) note.textContent = '최근 ' + days + '일 기록이에요 · 더 오래된 것은 날짜를 고르세요'; } }   // #578
    const s = d.summary || {};
    // #412: 요약 줄 재료를 보관하고 함수로 렌더 — 후채움(summary_fix)이 오면 같은 형식으로 다시 그린다(#180-A1 형식 유지)
    _nlogSumCtx = { s, cond: (from && to) ? `${from} ~ ${to}` : '오늘', searched: q ? ` · 검색 "${q}"` : '', ranged: !!((from && to) || q) };
    nlogRenderSummary();
    const DRY = { 'switch-off': 'dry-run (스위치 OFF)', 'keys-missing': 'dry-run (키 미설정)', 'dry-run': 'dry-run' };   /* #401-c: 새 채널 dry 상태값 — 없어서 ❌실패로 오표기됐던 것(대표 실물) */
    // 한 칸(주문안내/발송안내) 상태 표기 — 최종 경로 기준
    const cell = (row, kind) => {
        const st = kind === 'order' ? row.k_status : row.l_status;
        const mode = kind === 'order' ? row.k_mode : row.l_mode;
        const err = kind === 'order' ? row.k_error : row.l_error;
        const resend = (kind === 'order' ? row.k_resend : row.l_resend) || 0;
        const tip = err ? ` title="${escapeHtml(String(err).slice(0, 120))}"` : '';
        /* 지시 #221 (대표 확정): dry-run→실발송 소급 전환은 「소급 발송」 — 진짜 재발송(실발송 2회+)과 구분.
           소급 후 추가 재발송이 생기면 「소급 발송 · 재발송 N회」로 병기(카운터에서 소급 1회분 제외). */
        const resendLabel = !resend ? '' : ((kind === 'order' && row.k_backfill)
            ? (resend > 1 ? `소급 발송 · 재발송 ${resend - 1}회` : '소급 발송')
            : `재발송 ${resend}회`);
        const badge = (bg, color, text, extra) => `<span class="pill" style="background:${bg}; color:${color}; font-size:11px;"${tip}>${text}</span>${extra || ''}${resendLabel ? `<span class="text-muted" style="font-size:11px; margin-left:4px;">${resendLabel}</span>` : ''}`;
        if (!st) {   // 미도래 — 예약 상품이면 안내 문구로 구분
            if (kind === 'ship') {
                const reserve = /순차 발송|시즌 시작/.test(row.k_message || '');
                const when = (String(row.k_message || '').match(/(\d{1,2}월 \d{1,2}일)부터 순차/) || [])[1];
                return `<span class="text-muted" style="font-size:12px;">— ${reserve ? (when ? when + ' 발송 예정' : '시즌 발송 예정') : '발송 전'}</span>`;
            }
            return '<span class="text-muted" style="font-size:12px;">— 기록 없음</span>';
        }
        if (st === 'hold-0809') {
            // 지시 #198: 그 주문의 **발송안내가 이미 나갔으면** 주문안내는 보낼 이유가 없다
            //   (손님이 "발송했습니다"를 받은 뒤에 "오늘 발송 예정입니다"가 또 가는 상황 방지).
            //   → 버튼을 숨기고 자동 종결로 표기. 판정은 같은 행의 발송안내 상태로 자동 수행.
            //   판정 기준: **실제로 나간 것만** 종결로 본다. dry-run/switch-off(스위치 OFF 기록)는 아직 안 나간 것이므로
            //   버튼을 남긴다 — 그렇지 않으면 발사 전 dry-run 기록만으로 버튼이 사라져 대표가 안내를 못 보낸다.
            const shipDone = row.l_status === 'sent' || row.l_mode === 'real' || row.l_mode === 'sms';
            if (shipDone) return badge('#F1F2F5', '#767A83', '⏸ 보류 → 발송안내 완료 (주문안내 불요)');
            return badge('#FDF3E2', '#B26A00', '⏸ 보류 (8~9시)',
                `<div style="margin-top:5px; white-space:nowrap;"><button class="btn-sm btn-primary" onclick="manualSendHold(${row.k_id}, 'today', this)">오늘 발송으로 안내</button> <button class="btn-sm btn-outline" onclick="manualSendHold(${row.k_id}, 'tomorrow', this)">내일 발송으로 안내</button></div>`);
        }
        if (st === 'gift-masked') return badge('#F1F2F5', '#767A83', '🎁 선물하기 (번호 비공개)');   // #199
        if (st === 'bad-tel') return badge('#F1F2F5', '#767A83', '📵 번호 오류 (유선 — 재안내 없음)');   // #219: 중립 회색 — 조치 불요
        if (st === 'canceled-excluded') return badge('#F1F2F5', '#767A83', '🚫 취소·클레임 제외');
        if (st === 'experience') return badge('#F1F2F5', '#767A83', '🍊 체험 상품 (택배 안내·자동 발주확인 제외)');   // #775-A
        if (st === 'skip-no-guide') return badge('#F1F2F5', '#767A83', '건너뜀 (구버전 기록)');
        if (st === 'sent') return badge('#E8F8EF', '#1E8E4E', mode === 'sms' ? '🔁 문자(LMS) 대체' : (String(row.order_key || '').startsWith('cp:') ? '✅ 문자(LMS)' : '✅ 알림톡'));   /* #401: 쿠팡=안심번호라 LMS 직행 — 알림톡 오표기 방지 */
        if (DRY[st]) return badge('#EEF1F6', '#5A616B', /^(c24|cp|join|coupon|coupon-exp):/.test(String(row.order_key || '')) ? '🧪 검수중 (미발송 — 문면만 기록)' : DRY[st]);   /* #467 룰렛 */
        // 실패류 — 발송안내는 수동 재발송 제공(주문안내 재발송은 보류 버튼 경로로만)
        return badge('#FDECEA', '#C0392B', '❌ 실패',
            kind === 'ship' && row.order_key ? ` <button class="btn-sm btn-outline" onclick="sendLmsGuide('${escapeHtml(row.order_key)}')">수동 재발송</button>` : '');
    };
    const kindLabel = (row) => {
        if (String(row.order_key || '').startsWith('join:')) return row.k_id ? ['가입 환영', 'UK_5877'] : ['—', ''];   // #401 → #417 가입환영2 투입
        if (String(row.order_key || '').startsWith('coupon-exp:')) return row.k_id ? ['룰렛 쿠폰 만료 안내', ''] : ['—', ''];   // #467
        if (String(row.order_key || '').startsWith('coupon:')) return row.k_id ? ['룰렛 당첨 쿠폰 발급 안내', ''] : ['—', ''];   // #467
        const reserve = /순차 발송|시즌 시작/.test(row.k_message || '');
        return row.k_id ? (reserve ? ['주문완료·예약', 'UK_5755'] : ['주문완료·일반', 'UK_5754']) : ['—', ''];   /* #414: MD([문의하기]) 버튼판 투입 — 현행 설정 기준 표기 */
    };
    // #401→#405: 채널 표기 — 별도 [플랫폼] 컬럼으로 승격(네이버 포함 전 행 표기·#404 타이머 라벨과 동일 채널 아이콘)
    const chCell = (row) => {
        const k = String(row.order_key || '');
        const m = k.startsWith('c24:') ? ['🏠 자사몰', '#EEF2FF', '#4F46E5'] : k.startsWith('cp:') ? ['🛍️ 쿠팡', '#FDF3E2', '#B26A00'] : k.startsWith('join:') ? ['👋 가입', '#FDF2F8', '#BE185D']
            : /^coupon(-exp)?:/.test(k) ? ['🎡 룰렛', '#FFF7E6', '#B45309'] : row.store === 'biz' ? ['🛒 네이버 직영몰', '#E8F8EF', '#1E8E4E'] : ['🛒 네이버', '#E8F8EF', '#1E8E4E'];   /* #467 · #1198 직영몰 = 서버가 등록부로 붙인 store 'biz'(글로만 구분 · 필터는 「네이버」에 같이) */
        return `<span class="pill" style="background:${m[1]}; color:${m[2]}; font-size:11px; white-space:nowrap;">${m[0]}</span>`;
    };
    /* 지시 #405(대표): [발주확인] 컬럼 폐지 — 주문안내 발송 성공 = 발주확인 완료가 원칙이라 정상 건 표기는 불요.
       단, 예외(발주확인 실패·수기 필요)만은 놓치면 실물 사고라 주문안내 칸에 경고 뱃지로 유지(실패·보류 필터도 이 상태를 계속 잡는다). */
    const rows = (d.rows || []).map(r => {
        const kl = kindLabel(r);
        /* 지시 #405: 문면은 각 칸(주문안내/발송안내) 아래에서 바로 펼쳐본다 — 우측 [문면] 컬럼 폐지.
           구 [문면] 컬럼의 [발송안내 수동 재발송] 버튼은 기능 유지: 발송안내 문면이 있으면 그 안에,
           아직 발송 전이면(주문안내 문면 안에 '수동 발송'으로) — 기능 삭제 없음(confirm 가드는 sendLmsGuide 내장). */
        const msgDetails = (label, text, extraHtml) => `<details style="margin-top:4px;"><summary style="cursor:pointer; font-size:11.5px; color:var(--text-mid,#667085);">📄 문면 보기</summary><div class="text-muted" style="font-size:11px; margin:4px 0 2px;">${label}</div><pre style="white-space:pre-wrap; font:inherit; font-size:12px; margin:0; max-width:360px;">${escapeHtml(text)}</pre>${extraHtml || ''}</details>`;
        const resendBtn = (label) => r.order_key ? `<button class="btn-sm btn-outline" style="margin-top:6px;" onclick="sendLmsGuide('${escapeHtml(r.order_key)}')">${label}</button>` : '';
        const kMsg = r.k_message ? msgDetails(`${kl[0]}${kl[1] ? ' · 템플릿 ' + kl[1] : ''}`, r.k_message, r.l_message ? '' : resendBtn('발송안내 수동 발송')) : '';
        const lMsg = r.l_message ? msgDetails('발송안내 · 템플릿 UK_5756 (알림톡 우선 → 실패 시 문자 대체)', r.l_message, resendBtn('발송안내 수동 재발송')) : '';   /* #414 */
        const cfWarn = (r.confirm_status === 'failed' || r.confirm_status === 'manual-needed')
            ? `<div style="margin-top:3px;"><span class="pill" style="background:#FDECEA; color:#C0392B; font-size:11px;" title="${escapeHtml(String(r.confirm_error || '').slice(0, 120))}">✍️ 발주확인 수기 필요</span></div>` : '';
        /* #412: 수신 칸 로직은 nlogRecvHtml로 이동(후채움 패치가 같은 함수로 다시 그림 — #409 안심번호·#219·#199·#193 규칙 그대로) */
        _nlogRowByKey[r.order_key] = r;
        return `
        <tr data-okey="${escapeHtml(String(r.order_key || ''))}">
            <td style="width:30px; text-align:center;">${r.k_id ? `<input type="checkbox" class="nlog-chk" data-kid="${r.k_id}" data-kstatus="${escapeHtml(r.k_status || '')}" onchange="nlogUpdateBar()">` : ''}</td>
            <td style="white-space:nowrap;">${chCell(r)}</td>
            <td style="white-space:nowrap;">${new Date(r.at_main).toLocaleString('ko-KR', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })}</td>
            <td class="nlog-buyer" style="white-space:nowrap; max-width:90px; overflow:hidden; text-overflow:ellipsis;" title="${escapeHtml(r.buyer_name || '')}">${escapeHtml(r.buyer_name || '-')}</td>
            <td style="max-width:250px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;" title="${escapeHtml(r.product_name || '')}">${escapeHtml(r.product_name || '-')}${!r.k_id ? ('<div class="text-muted" style="font-size:11px;">' + (/^(c24|cp):/.test(String(r.order_key || '')) ? '알림톡 도입 전 주문 (발송 안내만)' : '주문 기록 밖 (발송만 감지)') + '</div>') : ''}</td>
            <td class="nlog-recv" style="white-space:nowrap;">${nlogRecvHtml(r)}</td>
            <td>${cell(r, 'order')}${cfWarn}${kMsg}</td>
            <td>${cell(r, 'ship')}${lMsg}</td>
        </tr>`;
    }).join('');
    // #180-A1: [더보기]는 기존 행을 유지한 채 tbody에만 이어 붙인다(화면 리셋 금지).
    const tbody = el.querySelector('tbody');
    if (append && tbody) tbody.insertAdjacentHTML('beforeend', rows);
    else {
        // #245-2: 액션 바는 스크롤 래퍼(overflow-x:auto — sticky 무효화) 바깥에 렌더해야 화면 스크롤에 고정된다.
        document.getElementById('nlogBulkBar')?.remove();
        if (rows) el.insertAdjacentHTML('beforebegin',
          `<div id="nlogBulkBar" style="display:none; align-items:center; gap:8px; margin:0 0 8px; padding:8px 12px; background:#fff; border:1px solid var(--border,#ECEDF1); border-radius:10px; flex-wrap:wrap; position:sticky; top:8px; z-index:30; box-shadow:0 2px 10px rgba(16,24,40,.10);">
             <b style="font-size:13px;">선택 <span id="nlogSelCnt">0</span>건</b>
             <button class="btn-sm btn-primary" onclick="nlogBulkSend('today', this)">보류 → 오늘 발송으로 안내</button>
             <button class="btn-sm btn-outline" onclick="nlogBulkSend('tomorrow', this)">보류 → 내일 발송으로 안내</button>
             <span class="text-muted" style="font-size:11.5px;">💡 일괄 발송은 <b>⏸ 보류(8~9시)</b> 건에만 적용돼요 — 보류가 아닌 건은 자동으로 건너뜁니다</span>
             <button class="btn-sm btn-outline" style="color:var(--danger,#F04438); border-color:var(--danger,#F04438); margin-left:auto;" onclick="nlogBulkDelete(this)">🗑 선택 삭제</button>
           </div>`);
        el.innerHTML = rows
        ? `<table class="data-table"><thead><tr><th style="width:30px; text-align:center;"><input type="checkbox" id="nlogChkAll" onchange="nlogToggleAll(this)"></th><th>플랫폼</th><th>일시(주문)</th><th>구매자</th><th>품목</th><th>수신</th><th>주문안내</th><th>발송안내</th></tr></thead><tbody>${rows}</tbody></table>`
        : '<p class="text-muted">기록이 없습니다 — [데이터관리] 타이머에서 "주문 안내 알림톡"·"문자 발송 안내"를 켜면 감지 시 dry-run 문면이 여기에 쌓입니다.</p>';
    }
    // #204-2: 누적(+=)이 아니라 append 여부로 확정 — 응답이 겹쳐도 표시분이 부풀지 않는다.
    notifyLogShown = append ? notifyLogShown + (d.rows || []).length : (d.rows || []).length;
    renderNotifyMoreBtn();
    // #412: 후채움 — 목록은 이미 떠 있고, 이 페이지 키의 풀번호·성함·선물하기 보정을 뒤에서 받아 그 자리에서 채움
    nlogEnrich((d.rows || []).map(r => r.order_key).filter(Boolean), mySeq);
}
// 지시 #193 C: 수신번호 미확보 건 그 자리에서 재조회 (성공 시 목록 갱신)
window.retryReceiverTel = async function(orderKey, btn) {
    if (!orderKey) return;
    const old = btn.textContent;
    btn.disabled = true; btn.textContent = '조회 중...';
    try {
        const r = await api('/api/agent-office/notify-logs/retry-tel', 'POST', { orderKey });
        if (r.ok) { showToast('✅ ' + (r.message || '연락처 확보'), 'lime'); renderNotifyLogs().catch(console.error); }
        else { showToast('⚠️ ' + (r.message || '아직 연락처가 없습니다')); btn.disabled = false; btn.textContent = old; }
    } catch (e) { showToast('❌ ' + String(e.message || '').slice(0, 60)); btn.disabled = false; btn.textContent = old; }
};
// #180-A1: [더보기] 버튼 — 남은 건수 표기, 전부 표시되면 안내로 대체
function renderNotifyMoreBtn() {
    const box = document.getElementById('notify-log-more');
    if (!box) return;
    if (!notifyLogTotal) { box.innerHTML = ''; return; }
    box.innerHTML = notifyLogShown < notifyLogTotal
        ? `<button class="btn-outline btn-sm" id="btn-notify-log-more">더보기 (${notifyLogShown} / ${notifyLogTotal}건)</button>`
        : `<span class="text-muted" style="font-size:12.5px;">모두 표시됨 (${notifyLogShown} / ${notifyLogTotal}건)</span>`;
    const b = document.getElementById('btn-notify-log-more');   // 매 렌더마다 새 노드 — 여기서 즉시 바인딩(detached 노드 참조 금지)
    if (b) b.addEventListener('click', () => {
        b.disabled = true; b.textContent = '불러오는 중...';
        renderNotifyLogs({ append: true }).catch(e => { console.error(e); renderNotifyMoreBtn(); });
    });
}
// 지시 #171: 보류 건 수기 발송 (오늘/내일 안내 선택 — 멱등·확인 1회)
window.manualSendHold = async function(id, day, btn) {
    if (!confirm(day === 'today' ? '이 건을 "오늘 발송" 안내로 알림톡 발송할까요?' : '이 건을 "내일 발송" 안내로 알림톡 발송할까요?')) return;
    btn.disabled = true;
    try { const r = await api('/api/agent-office/kakao-notify-logs/' + id + '/manual-send', 'POST', { day }); showToast('✅ ' + (r.message || '처리 완료'), 'lime'); }
    catch (e) { showToast('❌ ' + String(e.message || '').slice(0, 80)); btn.disabled = false; return; }
    renderNotifyLogs().catch(console.error);
};
// ── 지시 #245(대표, 8/6): 체크바 일괄 처리 — 보류 다건 오늘/내일 발송 + 취소 건 수기 삭제(soft-delete)
window.nlogToggleAll = function(box) {
    document.querySelectorAll('.nlog-chk').forEach(c => { c.checked = box.checked; });
    nlogUpdateBar();
};
window.nlogUpdateBar = function() {
    const n = document.querySelectorAll('.nlog-chk:checked').length;
    const bar = document.getElementById('nlogBulkBar');
    if (bar) bar.style.display = n ? 'flex' : 'none';
    const cnt = document.getElementById('nlogSelCnt');
    if (cnt) cnt.textContent = n;
};
window.nlogBulkSend = async function(day, btn) {
    const checked = [...document.querySelectorAll('.nlog-chk:checked')];
    const holds = checked.filter(c => c.dataset.kstatus === 'hold-0809');
    const skip = checked.length - holds.length;
    if (!holds.length) { showToast('보류(8~9시) 상태인 건이 선택되지 않았어요 — 일괄 발송은 보류 건만 대상이에요'); return; }
    if (!confirm(`보류 ${holds.length}건을 「${day === 'today' ? '오늘' : '내일'} 발송」 안내로 지금 발송할까요?` + (skip ? `\n(보류가 아닌 ${skip}건은 건너뜁니다)` : ''))) return;
    btn.disabled = true;
    let ok = 0, fail = 0;
    for (const c of holds) {
        try { await api('/api/agent-office/kakao-notify-logs/' + c.dataset.kid + '/manual-send', 'POST', { day }); ok++; }
        catch (e) { fail++; }
        await new Promise(r => setTimeout(r, 700));   // 발송 간격(#216 소급 패턴)
    }
    showToast(`✅ 발송 ${ok}건` + (fail ? ` · ❌ 실패 ${fail}건` : '') + (skip ? ` · 건너뜀 ${skip}건` : ''), fail ? undefined : 'lime');
    btn.disabled = false;
    renderNotifyLogs().catch(console.error);
};
window.nlogBulkDelete = async function(btn) {
    const ids = [...document.querySelectorAll('.nlog-chk:checked')].map(c => Number(c.dataset.kid)).filter(Boolean);
    if (!ids.length) { showToast('선택된 항목이 없어요'); return; }
    if (!confirm(`선택한 ${ids.length}건을 이력에서 삭제할까요?\n(취소된 주문 등 조치가 필요 없는 건 정리용 — 기록은 감사 로그에 남아요)`)) return;
    btn.disabled = true;
    try { const r = await api('/api/agent-office/kakao-notify-logs/delete', 'POST', { ids }); showToast('🗑 ' + (r.message || '삭제 완료'), 'lime'); }
    catch (e) { showToast('❌ ' + String(e.message || '').slice(0, 80)); }
    btn.disabled = false;
    renderNotifyLogs().catch(console.error);
};
window.sendLmsGuide = async function(orderKey) {
    if (!confirm('이 주문에 발송 안내를 다시 보낼까요? (알림톡 우선 → 실패 시 문자)\n(발송 기능이 꺼져 있으면 dry-run 문면만 다시 기록됩니다)')) return;
    try {
        const r = await api('/api/agent-office/lms-guide/' + encodeURIComponent(orderKey) + '/send', 'POST', {});
        showToast(r.mode === 'real' && r.status === 'sent' ? '✅ 발송 완료' : 'ℹ️ dry-run 기록 완료 (발송 기능 OFF)', 'lime');
    } catch (e) { akmAlert(e.message); }
    renderNotifyLogs().catch(console.error);
};
// --- 시즌 오픈 대기 신청 (지시 #68 C5) — 연락처는 서버가 마스킹해서 내려줌 ---
// 지시 #108·#114·#115: 시기별 상품 지식 — 오늘 구간 초록 표시·구간 선택형(초기~마감기)·월/일 픽커·행 상태(읽기↔편집)
const SK_PHASES = ['초기', '중기', '후기', '마감기', '시즌 전체', '공통'];
let skRows = [];
let skEditingId = null;   // 편집 모드인 행 id (한 번에 1행)
const skMdShow = (v) => String(v || '').replace('-', '/');                   // DB "05-01" → 표시 "05/01"
const skMdSave = (v) => String(v || '').trim().replace('/', '-');            // 입력 "05/01" → 저장 "05-01"
function skLabelParse(label) {   // "초기 (포슬 최적)" → { phase:'초기', extra:'포슬 최적' }
    const m = /^(\S+(?:\s전체)?)\s*(?:\((.+)\))?$/.exec(String(label || '').trim());
    const phase = m && SK_PHASES.includes(m[1]) ? m[1] : null;
    return phase ? { phase, extra: (m[2] || '').trim() } : { phase: null, extra: String(label || '') };
}
function skPhaseSelect(id, cur) {
    const opts = SK_PHASES.map(p => `<option value="${p}"${p === cur ? ' selected' : ''}>${p}</option>`).join('');
    return `<select id="${id}" style="padding:5px; border:1px solid var(--border,#ccc); border-radius:7px;">${opts}</select>`;
}
async function renderSeasonKnowledge() {
    const el = document.getElementById('season-knowledge-list');
    if (!el) return;
    const d = await api('/api/agent-office/season-knowledge');
    skRows = d.rows || [];
    drawSeasonKnowledge();
}
// #1110: 그리기만(찾기 칸 = 품목·구간·본문 · 화면 안 필터) · 오늘 적용 중인 줄을 앞에(같은 묶음 안 순서는 서버 순서 그대로)
function skTodayIn(r) {
    const t = new Date(), md = String(t.getMonth() + 1).padStart(2, '0') + '-' + String(t.getDate()).padStart(2, '0');
    return (r.start_md <= r.end_md) ? (md >= r.start_md && md <= r.end_md) : (md >= r.start_md || md <= r.end_md);
}
function drawSeasonKnowledge() {
    const el = document.getElementById('season-knowledge-list');
    if (!el) return;
    inqMatHeadSync();
    const mq = inqMatQ();
    const skShown = (mq ? skRows.filter(r => r.id === skEditingId || inqMatHit(mq, [r.item_key, r.label, r.knowledge, r.sell_match])) : skRows.slice())
        .map((r, i) => [r, i]).sort((a, b) => (skTodayIn(b[0]) - skTodayIn(a[0])) || (a[1] - b[1])).map(x => x[0]);
    const today = new Date();
    const md = String(today.getMonth() + 1).padStart(2, '0') + '-' + String(today.getDate()).padStart(2, '0');
    const inR = (m, s, e) => (s <= e) ? (m >= s && m <= e) : (m >= s || m <= e);
    /* #836 판매 연동 배지: 서버 GET 이 행마다 sell_now {match, words, hidden} 를 내려 줌(옛 서버 = 없음 → 규칙 글만) · 매칭 글 있는데 0건 = 주황 · 지금 빠짐 표시 · 매칭 글 = 낱말 목록(| 구분 · 글자 비교) */
    const skTouch = (typeof matchMedia === 'function' && matchMedia('(max-width:960px),(pointer:coarse)').matches) ? ' min-height:44px;' : '';   /* #836 폰·터치 = 닿는 영역 44px */
    const skRuleName = { hide_when_selling: '판매중이면 숨김', only_when_selling: '판매중일 때만' };
    const skSellBadge = r => {
        if (!r.sell_match && !r.sell_rule) return '';
        const sn = r.sell_now || null, n = (sn && typeof sn.match === 'number') ? sn.match : null;
        const color = (sn && n === 0) ? '#D97706' : '#5F9E1F';
        const txt = `판매 연동 · ${skRuleName[r.sell_rule] || '규칙 없음'} · ${(r.sell_match || '(매칭 글 없음)').split('|').join(' / ')}` + (n !== null ? ` · 판매중 매칭 ${n}건` : '') + ((sn && sn.hidden) ? ' · 지금 빠짐' : '');
        return `<div style="margin-top:4px;"><span class="pill" style="font-size:10.5px; background:${color}; color:#fff;" title="판매현황 「판매중」 상품 이름 기준(#836)">${escapeHtml(txt)}</span></div>`;
    };
    const skSellEdit = r => `
                <div style="display:flex; gap:6px; margin-top:6px; flex-wrap:wrap; align-items:center;" title="#836 판매 연동: 판매현황 「판매중」 상품 이름에 들어가는 낱말 · 여러 개는 | 로 · 예: 타이벡 / 노지황금향 · 비우면 연동 없음">
                    <span style="font-size:11.5px; font-weight:700; color:var(--text-mid,#667085);">판매 연동</span>
                    <input type="text" id="sk-sell-${r.id}" value="${escapeHtml(r.sell_match || '')}" placeholder="판매중 상품 이름 낱말(예: 타이벡 · 여러 개는 |)" autocomplete="off" style="width:190px; padding:5px; border:1px solid var(--border,#ccc); border-radius:7px; font-size:12px;${skTouch}">
                    <select id="sk-rule-${r.id}" style="padding:5px; border:1px solid var(--border,#ccc); border-radius:7px; font-size:12px;${skTouch}">
                        <option value=""${!r.sell_rule ? ' selected' : ''}>연동 없음</option>
                        <option value="hide_when_selling"${r.sell_rule === 'hide_when_selling' ? ' selected' : ''}>판매중이면 이 행 숨김</option>
                        <option value="only_when_selling"${r.sell_rule === 'only_when_selling' ? ' selected' : ''}>판매중일 때만 이 행 사용</option>
                    </select>
                </div>`;
    const rows = skShown.map(r => {
        const now = inR(md, r.start_md, r.end_md);
        const itemCell = `${now ? '<span class="pill" style="font-size:10px; background:#8CC63E; color:#fff;">오늘 적용 중</span> ' : ''}${escapeHtml(r.item_key)}`;
        if (skEditingId === r.id) {
            const p = skLabelParse(r.label);
            return `
        <tr style="background:#F5F6FB;">
            <td style="white-space:nowrap;">${itemCell}</td>
            <td style="white-space:nowrap;">${skPhaseSelect('sk-phase-' + r.id, p.phase || '초기')}</td>
            <td style="white-space:nowrap;">
                <input type="text" class="akm-md" id="sk-start-${r.id}" value="${skMdShow(r.start_md)}" autocomplete="off" style="width:66px; padding:5px; border:1px solid var(--border,#ccc); border-radius:7px;"> ~
                <input type="text" class="akm-md" id="sk-end-${r.id}" value="${skMdShow(r.end_md)}" autocomplete="off" style="width:66px; padding:5px; border:1px solid var(--border,#ccc); border-radius:7px;">
            </td>
            <td><textarea id="sk-know-${r.id}" rows="3" style="width:300px; min-width:220px; padding:6px; border:1px solid var(--border,#ccc); border-radius:8px; font:inherit; font-size:12px; resize:vertical;">${escapeHtml(r.knowledge)}</textarea>${skSellEdit(r)}</td>
            <td style="white-space:nowrap;">
                <button class="btn-sm btn-primary" onclick="saveSeasonKnow(${r.id})">저장</button>
                <button class="btn-sm btn-outline" onclick="cancelSeasonKnow()">취소</button>
            </td>
        </tr>`;
        }
        return `
        <tr${now ? ' style="background:#F3FAEA;"' : ''}>
            <td style="white-space:nowrap;">${itemCell}</td>
            <td style="white-space:nowrap;">${escapeHtml(r.label)}</td>
            <td style="white-space:nowrap;" class="num">${skMdShow(r.start_md)} ~ ${skMdShow(r.end_md)}</td>
            <td style="max-width:340px; font-size:12px; line-height:1.5;">${escapeHtml(r.knowledge)}${skSellBadge(r)}</td>
            <td style="white-space:nowrap;">
                <button class="btn-sm btn-outline" onclick="editSeasonKnow(${r.id})">수정</button>
                <button class="btn-sm btn-outline" style="color:#c0392b;" onclick="deleteSeasonKnow(${r.id})">삭제</button>
            </td>
        </tr>`;
    }).join('');
    el.innerHTML = rows
        ? `<table class="data-table"><thead><tr><th>품목</th><th>구간</th><th>기간(월/일 — 매년 반복)</th><th>이 시기의 맛·상태·안내</th><th></th></tr></thead><tbody>${rows}</tbody></table>
           <p class="text-muted" style="font-size:12px; margin-top:6px;">초록 행 = 오늘 날짜 구간 (지금 AI 답변에 들어가는 내용). [수정] → 날짜 칸 클릭 시 월/일 달력. 저장 즉시 3채널 반영(톡톡은 봇 캐시 최대 5분). 「판매 연동」 = 판매현황 판매중 상품 이름에 들어가는 낱말(여러 개는 | 로 · 예: 타이벡 / 노지황금향 · 공백 무시)이 맞으면 규칙대로 이 행을 넣거나 빼요(예: 타이벡 「오픈 예정」 행에 낱말 타이벡 + 판매중이면 숨김 → 타이벡 판매현황 행이 생기는 날 예정 글이 저절로 빠짐).</p>`
        : `<p class="text-muted">${mq && skRows.length ? '찾는 글이 든 기간 글이 없어요.' : '등록된 시기 지식이 없습니다.'}</p>`;
}
// ── #1110 답변 재료 머리: 찾기 · [늘 쓰는 글 n][기간 있는 글 n · 오늘 적용 n] · 사용 설정(자동 등록 스위치) ──
function inqMatQ() { return String(document.getElementById('inq-mat-q')?.value || '').trim().toLowerCase().replace(/\s+/g, ' '); }
function inqMatHit(q, parts) { return parts.map(x => String(x == null ? '' : x)).join('\n').toLowerCase().replace(/[ \t]+/g, ' ').includes(q); }
function inqMatHeadSync() {
    const q = inqMatQ();
    const nS = q ? inquiryScenarios.filter(s => inqMatHit(q, [s.name, (s.keywords || []).join(' '), s.response, '#' + s.scenario_no])).length : inquiryScenarios.length;
    const kHit = q ? skRows.filter(r => inqMatHit(q, [r.item_key, r.label, r.knowledge, r.sell_match])) : skRows;
    const a = document.getElementById('inq-mat-n-scenario'), b = document.getElementById('inq-mat-n-season'), f = document.getElementById('inq-mat-found');
    if (a) a.textContent = String(nS);
    if (b) b.textContent = kHit.length + ' · 오늘 적용 ' + kHit.filter(skTodayIn).length;
    if (f) f.textContent = q ? `찾은 글: 늘 쓰는 글 ${nS} · 기간 있는 글 ${kHit.length}` : '';
}
let _inqSetSeq = 0;
function inqSetDraw(kind, on, err) {   // kind = 'qna' | 'userinq' · 대표 = 스위치 · 그 밖 = 상태 알약만(종전 권한 그대로 — PUT 은 서버가 대표만 받음)
    const el = document.getElementById('inq-set-' + kind); if (!el) return;
    const label = kind === 'qna' ? '상품문의 자동 등록' : '고객문의 자동 등록';
    const isOwner = (currentUser?.role === 'admin' && currentUser?.position === '대표');
    if (err) { el.innerHTML = `${label} <span class="pill pill-off" title="${escapeHtml(String(err).slice(0, 80))}">상태를 못 읽었어요</span>`; return; }
    const pill = on ? '<span class="pill pill-ok">켜짐</span>' : '<span class="pill pill-off">꺼짐 · 승인 모드</span>';
    el.innerHTML = isOwner
        ? `<label style="display:inline-flex; gap:6px; align-items:center; cursor:pointer;"><input type="checkbox" class="ui-switch" ${on ? 'checked' : ''} onchange="inqSetAutoPost('${kind}', this.checked)"> ${label}</label> ${pill}`
        : `${label} ${pill}`;
}
async function inqMatHeadLoad() {
    if (!skRows.length) renderSeasonKnowledge().catch(console.error);   // 「기간 있는 글 n · 오늘 적용 n」 숫자용(가벼움)
    rvLoad();   // #1110-4: 자동 등록 스위치 상태 + 숫자 카드를 숫자 API 한 번으로(종전 = 상품문의·고객문의 목록 GET 2번)
}
function inqSetFallback() {   // 숫자 API 가 없는 서버(옛 판)·실패 = 종전 길(목록 GET 2번)로 스위치 상태만
    const seq = ++_inqSetSeq;
    for (const [kind, url] of [['qna', '/api/agent-office/naver/qnas'], ['userinq', '/api/agent-office/naver/inquiries']]) {
        api(url).then(d => { if (seq === _inqSetSeq) inqSetDraw(kind, !!d.auto_post); }).catch(e => { if (seq === _inqSetSeq) inqSetDraw(kind, false, e.message || '오류'); });
    }
}
// ── #1110-4 응대 현황(문의 관리 맨 앞 탭) — 숫자 카드 · 채팅 미리보기(생성만 · 발송·기록 0) · 「쓴 재료」 → 그 시나리오 편집 ──
const RV = { days: 7, ch: 'all', pch: 'talk', stats: null, statsErr: '', loading: false, log: [], busy: false, seq: 0, left: null, cap: null, inited: false };
const RV_CH = [['all', '전체'], ['talk', '톡톡'], ['qna', '상품문의'], ['inquiry', '고객문의'], ['sms', '문자']];
const RV_CHIPS = ['사이즈 지정 되나요?', '주소 바꿔 주세요', '오늘 주문하면 언제 받아요?', '귤이 물러서 왔어요', '체험 예약은 어떻게 해요?', '5kg 얼마예요?', '보관은 어떻게 해요?', '선물 포장 되나요?'];
const RV_PNOTE = { talk: '톡톡은 재료를 고친 뒤 최대 5분 뒤에 반영돼요. 30초 묶음·하루 1번 쉼·사진 판독은 미리보기에 없어요.', qna: '상품문의(공개 게시판)에 올라갈 답이에요.', inquiry: '고객문의(1:1)에 올라갈 답이에요.', sms: '문자는 주문 조회·정해 둔 글이 먼저라, 주문 확인이 필요한 물음은 실제와 다를 수 있어요.' };
const rvEl = id => document.getElementById(id);
const rvSeg = (id, list, cur, fn) => { const el = rvEl(id); if (el) el.innerHTML = list.map(([k, label]) => `<button type="button" class="settlement-tab${String(k) === String(cur) ? ' active' : ''}" aria-pressed="${String(k) === String(cur)}" onclick="${fn}('${k}')">${label}</button>`).join(''); };
function rvInit() {
    if (RV.inited) return; RV.inited = true;
    const chips = rvEl('rv-chips'); if (chips) chips.innerHTML = RV_CHIPS.map((t, i) => `<button type="button" class="rv-chip" data-rv-chip="${i}">${escapeHtml(t)}</button>`).join('');
    chips?.addEventListener('click', e => { const b = e.target.closest('[data-rv-chip]'); if (b && !RV.busy) rvAsk(RV_CHIPS[Number(b.dataset.rvChip)]); });
    rvEl('rv-form')?.addEventListener('submit', e => { e.preventDefault(); const ta = rvEl('rv-text'); const v = ta ? ta.value.trim() : ''; if (v && !RV.busy) { ta.value = ''; rvAsk(v); } });
    rvEl('rv-text')?.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); rvEl('rv-form')?.requestSubmit(); } });
    rvEl('rv-log')?.addEventListener('click', e => { const r = e.target.closest('[data-rv-retry]'); if (r && !RV.busy) { const q = RV.log[Number(r.dataset.rvRetry)]; if (q) rvAsk(q.text, true); } });
    // #1110-4e 미리보기 칸을 누르면 카드가 화면 위쪽에 맞춰짐 · 폰 자판이 올라와 보이는 높이가 줄면 카드도 같이 줄어 입력 줄·마지막 말풍선이 보임(입력 칸 값은 안 건드림)
    const chat = rvEl('rv-chat');
    chat?.addEventListener('click', e => { if (!e.target.closest('.rv-link')) rvAlign(); });
    chat?.addEventListener('focusin', () => rvAlign());
    const onVV = () => { if (!chat || !chat.offsetParent) return; rvFit(); if (chat.contains(document.activeElement)) { rvLogEnd(); rvAlign(true); } };
    window.addEventListener('resize', onVV);
    if (window.visualViewport) window.visualViewport.addEventListener('resize', onVV);
}
function rvTopGap() {   // 화면 위쪽에 떠 있는 것(머리 줄 · 왼쪽 메뉴 단추 · 오른쪽 종 단추) 아래 끝 — 없으면 0 · 미리보기 카드가 그 밑에 깔리지 않게
    const chat = rvEl('rv-chat'), W = window.innerWidth, lim = window.innerHeight * 0.4; let b = 0;
    for (const [x, y] of [[W / 2, 2], [34, 34], [W - 34, 34]]) {
        let e = document.elementFromPoint(Math.max(1, Math.min(W - 1, x)), y);
        if (chat && e && chat.contains(e)) continue;
        while (e && e !== document.body && e !== document.documentElement) {
            if (getComputedStyle(e).position === 'fixed') { const r = e.getBoundingClientRect(); if (r.bottom < lim && r.height < lim) b = Math.max(b, r.bottom); }
            e = e.parentElement;
        }
    }
    return Math.round(b);
}
function rvFit() {   // 미리보기 카드 높이(--rv-h) — 폰 = 지금 보이는 높이 − 고정 머리 − 여백
    const chat = rvEl('rv-chat'); if (!chat) return;
    const vh = (window.visualViewport && window.visualViewport.height) || window.innerHeight;
    if (window.matchMedia('(max-width: 860px)').matches) { chat.style.setProperty('--rv-h', Math.max(260, Math.round(vh - rvTopGap() - 16)) + 'px'); return; }
    const left = document.querySelector('#inquiry-tab-overview .rv-left');   // PC = 왼쪽 칸 높이만큼(화면보다 길어지지는 않게)
    const gap = rvTopGap(); chat.style.setProperty('--rv-top', (gap ? gap + 8 : 12) + 'px');   // PC 붙는 자리 = 떠 있는 종 단추 아래
    if (left && left.offsetHeight) chat.style.setProperty('--rv-h', Math.max(360, Math.min(left.offsetHeight, window.innerHeight - (gap ? gap + 8 : 12) - 12)) + 'px');
}
function rvLogEnd() { const el = rvEl('rv-log'); if (el) el.scrollTop = el.scrollHeight; }
function rvAlign(instant) {
    const chat = rvEl('rv-chat'); if (!chat || !chat.offsetParent) return;
    rvFit();
    const gap = rvTopGap() + 8;
    if (Math.abs(chat.getBoundingClientRect().top - gap) < 4) return;
    chat.style.scrollMarginTop = gap + 'px';   // PC 는 붙는 자리(--rv-top)와 같은 값
    const calm = instant || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    chat.scrollIntoView({ block: 'start', behavior: calm ? 'auto' : 'smooth' });
}
function rvEnter() { rvInit(); rvDraw(); rvDrawLog(); rvFit(); if (!RV.stats && !RV.loading) rvLoad(); }
window.rvSetDays = function(d) { d = Number(d) === 30 ? 30 : 7; if (d === RV.days) return; RV.days = d; RV.stats = null; rvDraw(); rvLoad(); };
window.rvSetCh = function(c) { RV.ch = c === 'sms' ? 'all' : c; rvDraw(); };   // #1122 문자 칸 없음
window.rvSetPch = function(c) { if (RV.busy) return; RV.pch = c; rvDraw(); };
async function rvLoad() {
    const hb = rvEl('rv-hist-btn'); if (hb) hb.hidden = !(currentUser?.role === 'admin' && currentUser?.position === '대표');   // #1110-5b 이력은 대표만(서버도 403)
    const seq = ++RV.seq; RV.loading = true; RV.statsErr = '';
    try {
        const d = await api('/api/agent-office/response-stats?days=' + RV.days);
        if (seq !== RV.seq) return;
        RV.stats = d; RV.loading = false;
        if (d.settings) { inqSetDraw('qna', !!d.settings.qna_auto_post); inqSetDraw('userinq', !!d.settings.inquiry_auto_post); } else inqSetFallback();
        if (d.preview) { RV.left = d.preview.left_today; RV.cap = d.preview.cap; }
    } catch (e) {
        if (seq !== RV.seq) return;
        RV.loading = false; RV.statsErr = String(e && e.message || '오류'); inqSetFallback();
    }
    rvDraw();
}
function rvAll(d) {   // #1122 「전체」 = 톡톡+상품문의+고객문의(화면에서 다시 합침 · 옛 서버 응답에 문자가 섞여 있어도 안 셈) · 채널 칸이 없으면 서버 합 그대로
    if (!d || !d.channels) return d ? d.all : null;
    const o = { total: 0, bot: 0, staff: 0, open: 0 }; for (const k of ['talk', 'qna', 'inquiry']) { const c = d.channels[k]; if (c) for (const f in o) o[f] += Number(c[f]) || 0; }
    return o;
}
// #1185-2(서버 #1184 A12): 손님 연락 창과 같은 14일 기준 「아직 안 답함」 · 「전체」 = 톡톡+상품문의+고객문의 합(rvAll 과 같게 문자 제외) · 옛 서버(open14 없음) = 표시 안 함
function rvOpen14(d) {
    const o = d && d.open14; if (!o) return null;
    if (RV.ch !== 'all') return o[RV.ch] == null ? null : Number(o[RV.ch]);
    const ks = ['talk', 'qna', 'inquiry']; if (ks.some(k => o[k] == null)) return o.all == null ? null : Number(o.all);
    return ks.reduce((t, k) => t + (Number(o[k]) || 0), 0);
}
function rvDraw() {
    rvInit();
    rvSeg('rv-days', [[7, '7일'], [30, '30일']], RV.days, 'rvSetDays');
    rvSeg('rv-ch', RV_CH.filter(([k]) => k !== 'sms'), RV.ch, 'rvSetCh');   // #1122(대표 11/11) 최근 응대 숫자는 문자 제외(초안만 · 자동 답 0) · 미리보기 탭(rv-pch)엔 문자 그대로
    rvSeg('rv-pch', RV_CH.slice(1), RV.pch, 'rvSetPch');
    const box = rvEl('rv-nums'), d = RV.stats; if (!box) return;
    const pct = (n, t) => t > 0 ? Math.round(n * 100 / t) : 0;
    if (!d) box.innerHTML = RV.statsErr ? '<p class="text-muted rv-note">숫자를 못 읽었어요. <button type="button" class="rv-link" onclick="rvLoad()">다시 읽기</button></p>' : '<p class="text-muted rv-note">숫자를 읽는 중이에요.</p>';
    else {
        const c = RV.ch === 'all' ? rvAll(d) : (d.channels || {})[RV.ch];
        if (!c) box.innerHTML = '<p class="text-muted rv-note">이 채널 숫자를 못 읽었어요.</p>';
        else if (!c.total) box.innerHTML = `<p class="text-muted rv-note">최근 ${d.days}일 손님 글이 없어요.</p>`;
        else box.innerHTML = `
            <div class="rv-num"><b>${pct(c.bot, c.total)}%</b><span>봇이 답함</span><small>${c.bot}건</small></div>
            <div class="rv-num"><b>${pct(c.staff, c.total)}%</b><span>직원이 답함</span><small>${c.staff}건</small></div>
            <button type="button" class="rv-num is-open" onclick="notiGo('agent-office?inbox=open')" title="에이전트 오피스 손님 연락에서 답해요"><b>${c.open}건</b><span>아직 안 답함</span>${rvOpen14(d) != null ? `<em class="rv-open14">14일 안 ${rvOpen14(d)}건</em>` : ''}<small>눌러서 답하러 가기</small></button>`;
    }
    const rg = rvEl('rv-range'); if (rg) rg.textContent = d ? `${String(d.from || '').slice(5).replace('-', '/')} ~ ${String(d.to || '').slice(5).replace('-', '/')} · 손님 대화 기준 · 봇 답 뒤 직원이 다시 답한 대화는 「직원이 답함」으로 세요. 문자는 초안만이라 안 세요.` : '';
    const more = rvEl('rv-set-more');
    if (more) {
        const st = d && d.settings, bits = [];
        if (st) {
            bits.push(`<span class="pill pill-off">문자 ${({ off: '꺼짐', record: '기록만', draft: '초안(사람이 보냄)', auto: '자동 답' })[st.sms_mode] || st.sms_mode}</span>`);
            if (st.talk_once_until_hour != null) bits.push(`<span class="pill pill-off">톡톡 하루 1번 답(매일 ${st.talk_once_until_hour}시 새로)</span>`);
            if (!st.auto_reply) bits.push('<span class="pill pill-wait">전체 자동응답 꺼짐</span>');
        }
        more.innerHTML = bits.join('');
    }
    const ml = rvEl('rv-mat-links');
    if (ml) {
        const m = d && d.materials, nS = m ? m.scenarios : inquiryScenarios.length, nK = m ? m.season : skRows.length, nT = m ? m.season_today : skRows.filter(skTodayIn).length;
        ml.innerHTML = `<button type="button" class="rv-link" onclick="switchInquiryTab('scenario')">늘 쓰는 글 ${nS}개 보기</button><button type="button" class="rv-link" onclick="switchInquiryTab('season')">기간 있는 글 ${nK}개 보기(오늘 적용 ${nT})</button>`;
    }
    const foot = rvEl('rv-foot');
    if (foot) foot.textContent = (RV.cap ? `오늘 남은 미리보기 ${RV.left == null ? RV.cap : RV.left}번 · ` : '') + '실제로 보내거나 기록하지 않아요. ' + (RV_PNOTE[RV.pch] || '');
    const send = rvEl('rv-send'), ta = rvEl('rv-text'); if (send) { send.disabled = RV.busy; send.textContent = RV.busy ? '만드는 중' : '물어보기'; if (RV.busy) send.setAttribute('aria-busy', 'true'); else send.removeAttribute('aria-busy'); } if (ta) ta.disabled = RV.busy;
    document.querySelectorAll('#rv-chips .rv-chip').forEach(b => { b.disabled = RV.busy; });
    rvFit();
}
function rvDrawLog() {
    const el = rvEl('rv-log'); if (!el) return;
    if (!RV.log.length) { el.innerHTML = '<p class="rv-empty">손님이 물어볼 만한 질문을 넣어 보세요.<br>봇이 실제로 뭐라고 답하는지 바로 보여 드려요.</p>'; return; }
    const map = _scenNoMap || {};
    const chName = Object.fromEntries(RV_CH);
    el.innerHTML = RV.log.map((m, i) => {
        if (m.who === 'me') return `<div class="rv-row me"><span class="rv-ava" aria-hidden="true"><svg viewBox="0 0 24 24" width="20" height="20"><circle cx="12" cy="9" r="4" fill="currentColor"/><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7" fill="currentColor"/></svg></span><div class="rv-col"><span class="rv-who">손님</span><div class="rv-msg me">${escapeHtml(m.text)}</div></div></div>`;   // #1110-4c 톡톡 대화방 꼴: 손님 = 왼쪽 흰 말풍선 · 봇 = 오른쪽 하늘색 · 재료·시간 줄은 말풍선 아래
        if (m.state === 'wait') return `<div class="rv-row bot"><div class="rv-msg bot wait" aria-busy="true">${m.slow ? '조금 더 걸리고 있어요…' : '답 만드는 중…'}</div></div>`;
        if (m.state === 'skip') return `<div class="rv-row sys"><div class="rv-msg skip"><b>봇이 답하지 않아요</b> · ${escapeHtml(m.text)}${m.why === 'no_material' ? `<div class="rv-meta"><button type="button" class="rv-link" onclick="switchInquiryTab('scenario')">답변 재료에서 글 추가하기</button></div>` : ''}</div></div>`;
        if (m.state === 'err') return `<div class="rv-row sys"><div class="rv-msg err">${escapeHtml(m.text)}${m.retry != null ? `<div class="rv-meta"><button type="button" class="rv-link" data-rv-retry="${m.retry}">다시 물어보기</button></div>` : ''}</div></div>`;
        const links = (m.nos || []).map((no, k) => { const s = map['#' + no]; const label = '시나리오 ' + escapeHtml(String(no)); return s ? `<button type="button" class="rv-link" onclick="gotoScenario(${s.id})" title="${escapeHtml(s.name)} · 누르면 이 글을 고쳐요">${label}</button>` : `<span title="${escapeHtml((m.names || [])[k] || '')}">${label}</span>`; });
        const meta = [chName[m.ch] || '', m.source === 'price_direct' ? '가격 바로 답(AI 없이)' : '', m.source === 'sms_rule' ? '정해 둔 글(AI 없이)' : links.length ? '쓴 재료: ' + links.join(' · ') : '쓴 재료 표시 없음', m.ms ? (Math.round(m.ms / 100) / 10) + '초' : ''].filter(Boolean).join(' · ');
        const note = m.note || (m.ch === 'talk' ? '실제 답과 조금 다를 수 있어요(사진 요청 줄 생략 등).' : '');   // #1110-4b
        return `<div class="rv-row bot"><div class="rv-msg bot">${escapeHtml(m.text)}</div><div class="rv-meta">${meta}</div>${note ? `<div class="rv-meta rv-note">${escapeHtml(note)}</div>` : ''}</div>`;
    }).join('');
    el.scrollTop = el.scrollHeight;
}
async function rvAsk(text, retry) {
    text = String(text || '').trim().slice(0, 1000); if (!text || RV.busy) return;
    rvInit();
    const ch = RV.pch;
    if (!retry) RV.log.push({ who: 'me', text });
    const qi = (() => { for (let i = RV.log.length - 1; i >= 0; i--) if (RV.log[i].who === 'me' && RV.log[i].text === text) return i; return RV.log.length - 1; })();
    if (retry) RV.log = RV.log.filter(m => !(m.state === 'err' && m.retry === qi));
    const slot = { who: 'bot', state: 'wait', ch }; RV.log.push(slot);
    if (RV.log.length > 20) RV.log = RV.log.slice(-20);
    RV.busy = true; rvDraw(); rvDrawLog(); rvAlign();
    const slowT = setTimeout(() => { if (slot.state === 'wait') { slot.slow = true; rvDrawLog(); } }, 15000);
    try { await scenNoMap(); } catch (_) { /* 번호 링크 없이도 답은 보인다 */ }
    let status = 0, j = null;
    try {
        const r = await fetch('/api/agent-office/response-preview', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (localStorage.getItem('jwt_token') || '') }, body: JSON.stringify({ channel: ch, text }) });
        status = r.status; j = await r.json().catch(() => null);
        if (status === 401 && typeof akmSessionExpired === 'function') akmSessionExpired();
    } catch (e) { status = 0; j = null; }
    clearTimeout(slowT);
    const myIdx = RV.log.indexOf(slot);
    const qIdx = (() => { for (let i = myIdx - 1; i >= 0; i--) if (RV.log[i].who === 'me') return i; return null; })();
    if (j && j.left_today !== undefined) { RV.left = j.left_today; RV.cap = j.cap; }
    if (status === 200 && j && j.ok && !j.skip) Object.assign(slot, { state: 'ok', text: String(j.answer || ''), nos: j.scenario_nos || [], names: j.scenario_names || [], source: j.source, ms: j.ms, note: j.note ? String(j.note).slice(0, 300) : '' });
    else if (status === 200 && j && j.ok && j.skip) Object.assign(slot, { state: 'skip', text: String(j.why_text || '봇이 답하지 않고 넘겨요 → 실제로는 직원 몫'), why: j.why });
    else {
        const code = j && j.code;
        const msg = status === 404 ? '미리보기가 아직 준비 중이에요(서버에 이 기능이 아직 없어요).' : status === 0 ? '통신이 끊겼어요. 다시 물어봐 주세요.' : (j && j.error) || '답을 만들지 못했어요. 잠시 뒤 다시 물어봐 주세요.';
        Object.assign(slot, { state: 'err', text: msg, retry: (code === 'day_cap' || code === 'bot_old' || status === 404) ? null : qIdx });
    }
    RV.busy = false; rvDraw(); rvDrawLog();
    const ta = rvEl('rv-text'); if (ta && window.matchMedia('(pointer: fine)').matches) ta.focus({ preventScroll: true });
}
window.rvLoad = rvLoad;
// ── #1110-5 미리보기 [초기화] + 「미리보기 이력」 창(누가 · 무엇을 물었고 · 무슨 답이 나왔나 · 읽기만) ──
//   대화(RV.log)는 메모리에만 둔다 → 새로고침·재로그인 뒤엔 빈 화면 · 다른 탭 갔다 오면 그대로 · 물어본 글은 서버 이력(90일)에 남는다
window.rvReset = function() {
    if (RV.busy) { showToast('답을 만드는 중이에요 — 끝난 뒤 눌러 주세요'); return; }
    if (!RV.log.length) { showToast('비울 대화가 없어요'); return; }
    RV.log = []; rvDrawLog();
    showToast('대화를 비웠어요 · 물어본 글은 「미리보기 이력」에 남아 있어요');
};
const PVL = { rows: [], users: [], more: false, user: '', ch: '', loading: false, err: '', open: new Set(), seq: 0, map: null, inited: false };
const PVL_SRC = { price_direct: '가격 바로 답(AI 없이)', sms_rule: '정해 둔 글(AI 없이)' };
function pvlWhen(iso) {
    const d = new Date(iso); if (isNaN(d)) return '';
    const p = Object.fromEntries(new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(d).map(x => [x.type, x.value]));
    return `${p.month}/${p.day} ${p.hour === '24' ? '00' : p.hour}:${p.minute}`;
}
function pvlInit() {
    if (PVL.inited) return; PVL.inited = true;
    const dlg = rvEl('pvl'); if (!dlg) return;
    rvEl('pvl-close')?.addEventListener('click', () => pvlClose());
    dlg.addEventListener('click', e => { if (e.target === dlg) pvlClose(); });   // 바깥(어두운 바탕) 누르면 닫힘
    rvEl('pvl-user')?.addEventListener('change', e => { PVL.user = e.target.value; pvlLoad(true); });
    rvEl('pvl-ch')?.addEventListener('change', e => { PVL.ch = e.target.value; pvlLoad(true); });
    rvEl('pvl-more')?.addEventListener('click', () => pvlLoad(false));
    rvEl('pvl-list')?.addEventListener('click', e => {
        const link = e.target.closest('[data-pvl-scen]');
        if (link) { const id = Number(link.dataset.pvlScen); pvlClose(); if (typeof switchPage === 'function' && !document.getElementById('page-inquiry')?.classList.contains('active')) switchPage('inquiry'); setTimeout(() => gotoScenario(id), 0); return; }
        if (e.target.closest('[data-pvl-retry]')) { pvlLoad(true); return; }
        const row = e.target.closest('[data-pvl]'); if (!row) return;
        const id = Number(row.dataset.pvl); if (PVL.open.has(id)) PVL.open.delete(id); else PVL.open.add(id);
        pvlDraw(); rvEl('pvl-list')?.querySelector(`[data-pvl="${id}"]`)?.focus({ preventScroll: true });
    });
}
function pvlClose() { const dlg = rvEl('pvl'); if (dlg && dlg.open) dlg.close(); }
function pvlOpen() {
    if (!(currentUser?.role === 'admin' && currentUser?.position === '대표')) return;   // #1110-5b 대표만
    const dlg = rvEl('pvl'); if (!dlg) return;
    pvlInit();
    if (!dlg.open) { if (typeof dlg.showModal === 'function') dlg.showModal(); else dlg.setAttribute('open', ''); }
    PVL.open.clear(); pvlLoad(true);
    scenNoMap().then(m => { PVL.map = m; pvlDraw(); }).catch(() => { /* 번호 링크 없이도 목록은 보인다 */ });
}
async function pvlLoad(reset) {
    if (PVL.loading && !reset) return;
    const seq = ++PVL.seq; PVL.loading = true; PVL.err = '';
    if (reset) { PVL.rows = []; PVL.more = false; }
    pvlDraw();
    const last = PVL.rows[PVL.rows.length - 1];
    const qs = ['limit=50', PVL.user ? 'user=' + encodeURIComponent(PVL.user) : '', PVL.ch ? 'channel=' + encodeURIComponent(PVL.ch) : '', !reset && last ? 'before=' + last.id : ''].filter(Boolean).join('&');
    try {
        const d = await api('/api/agent-office/response-preview-log?' + qs);
        if (seq !== PVL.seq) return;
        PVL.rows = PVL.rows.concat(d.rows || []); PVL.more = !!d.more;
        if (Array.isArray(d.users)) PVL.users = d.users;
    } catch (e) { if (seq !== PVL.seq) return; PVL.err = (e && e.message) || '이력을 읽지 못했어요'; }
    PVL.loading = false; pvlDraw();
}
function pvlDraw() {
    const list = rvEl('pvl-list'); if (!list) return;
    const chName = Object.fromEntries(RV_CH);
    const us = rvEl('pvl-user'), cs = rvEl('pvl-ch');
    if (us) { const want = '<option value="">전체</option>' + PVL.users.map(u => `<option value="${Number(u.id)}">${escapeHtml(u.name || '이름 없음')}</option>`).join(''); if (us.dataset.sig !== want) { us.innerHTML = want; us.dataset.sig = want; } us.value = PVL.user; if (us.value !== PVL.user) { us.insertAdjacentHTML('beforeend', `<option value="${escapeHtml(PVL.user)}">고른 사람</option>`); us.value = PVL.user; us.dataset.sig = ''; } }
    if (cs && !cs.options.length) cs.innerHTML = '<option value="">전체</option>' + RV_CH.filter(([k]) => k !== 'all').map(([k, label]) => `<option value="${k}">${label}</option>`).join('');
    const more = rvEl('pvl-more');
    if (more) { more.hidden = !(PVL.more && PVL.rows.length) || !!PVL.err; more.disabled = PVL.loading; more.textContent = PVL.loading ? '읽는 중' : '더 보기'; }
    if (PVL.err) { list.innerHTML = `<p class="pvl-empty">${escapeHtml(PVL.err)}<br><button type="button" class="pvl-btn" data-pvl-retry>다시 읽기</button></p>`; return; }
    if (!PVL.rows.length) { list.innerHTML = `<p class="pvl-empty">${PVL.loading ? '이력을 읽는 중이에요.' : (PVL.user || PVL.ch) ? '고른 조건에 맞는 미리보기가 없어요.' : '아직 미리 물어본 글이 없어요.<br>응대 현황의 미리보기에서 물어보면 여기에 쌓여요.'}</p>`; return; }
    const map = PVL.map || {};
    list.innerHTML = PVL.rows.map(r => {
        const id = Number(r.id), on = PVL.open.has(id);
        const state = r.source === 'skip' ? '<span class="pill pill-wait">봇이 넘김</span>' : r.source === 'error' ? '<span class="pill pvl-pill-err">오류</span>' : '';
        const first = String(r.answer || '').split('\n').find(x => x.trim()) || '';
        let full = '';
        if (on) {
            const links = (r.scenario_nos || []).map(no => { const s = map['#' + no]; const label = '시나리오 ' + escapeHtml(String(no)); return s ? `<button type="button" class="rv-link" data-pvl-scen="${Number(s.id)}" title="${escapeHtml(s.name)} · 누르면 이 글을 고쳐요">${label}</button>` : `<span>${label}</span>`; });
            const foot = [PVL_SRC[r.source] || (links.length ? '쓴 재료: ' + links.join(' · ') : r.source === 'ai' ? '쓴 재료 표시 없음' : ''), r.ms ? (Math.round(r.ms / 100) / 10) + '초' : ''].filter(Boolean).join(' · ');
            full = `<div class="pvl-full"><div class="pvl-lab">물은 글</div><div class="pvl-text">${escapeHtml(r.question)}</div><div class="pvl-lab">${r.source === 'skip' ? '봇이 답하지 않았어요' : r.source === 'error' ? '답을 만들지 못했어요' : '봇 답'}</div><div class="pvl-text">${escapeHtml(r.answer)}</div>${foot ? `<div class="pvl-foot">${foot}</div>` : ''}</div>`;
        }
        return `<div class="pvl-item${on ? ' on' : ''}"><button type="button" class="pvl-row" data-pvl="${id}" aria-expanded="${on}"><span class="pvl-meta"><span class="pvl-when">${escapeHtml(pvlWhen(r.created_at))}</span><span class="pvl-who">${escapeHtml(r.user_name || '이름 없음')}</span><span class="pill pvl-ch">${escapeHtml(chName[r.channel] || r.channel)}</span>${state}</span><span class="pvl-q">${escapeHtml(r.question)}</span>${on ? '' : `<span class="pvl-a">${escapeHtml(first)}</span>`}</button>${full}</div>`;
    }).join('');
}
window.AkmPreviewLog = { open: pvlOpen, close: pvlClose };   // 에이전트 오피스 「이전 채팅 이력」 옆 단추가 부르는 문(ao-desk.js)
window.inqSetAutoPost = async function(kind, enabled) {
    const url = kind === 'qna' ? '/api/agent-office/naver/qna-auto-post' : '/api/agent-office/naver/inquiry-auto-post';
    try {
        await api(url, 'PUT', { enabled });
        showToast((kind === 'qna' ? '상품문의' : '고객문의') + (enabled ? ' 자동 등록을 켰어요' : ' 자동 등록을 껐어요 — 승인 모드'), 'lime');
        inqSetDraw(kind, enabled);
    } catch (e) { akmAlert(e.message); inqMatHeadLoad(); }
};
(function inqMatBindOnce() {
    const bind = () => {
        // 폰·터치 = 찾기 칸 닿는 높이 44px(#836 skTouch 와 같은 기준) · PC 는 종전 높이
        if (typeof matchMedia === 'function' && matchMedia('(max-width:960px),(pointer:coarse)').matches) for (const id of ['inq-mat-q', 'botprod-q']) { const el = document.getElementById(id); if (el) el.style.minHeight = '44px'; }
        let t = null;
        document.getElementById('inq-mat-q')?.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { if (inquiryActiveTab === 'season') drawSeasonKnowledge(); else drawInquiryList(); }, 120); });
        let t2 = null;
        document.getElementById('botprod-q')?.addEventListener('input', (e) => {
            clearTimeout(t2);
            t2 = setTimeout(() => { if (bpDirty()) { showToast('⚠️ 저장 안 한 줄이 있어요 — 먼저 [저장]을 눌러 주세요'); return; } drawBotProducts(); }, 120);
        });
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind); else bind();
})();
window.editSeasonKnow = function(id) { skEditingId = id; renderSeasonKnowledge().catch(console.error); };
window.cancelSeasonKnow = function() { skEditingId = null; renderSeasonKnowledge().catch(console.error); };
window.saveSeasonKnow = async function(id) {
    const phase = document.getElementById('sk-phase-' + id).value;   // #116: 보조 설명 제거 — 구간은 선택값만
    const mdOk = (v) => /^\d{2}-\d{2}$/.test(v);
    const s = skMdSave(document.getElementById('sk-start-' + id).value);
    const e2 = skMdSave(document.getElementById('sk-end-' + id).value);
    if (!mdOk(s) || !mdOk(e2)) return showToast('기간은 월/일 형식(예: 05/01)으로 입력하세요', 'error');
    try {
        const sellEl = document.getElementById('sk-sell-' + id), ruleEl = document.getElementById('sk-rule-' + id);   // #836
        await api('/api/agent-office/season-knowledge/' + id, 'PUT', {
            label: phase,
            start_md: s, end_md: e2,
            knowledge: document.getElementById('sk-know-' + id).value,
            ...(sellEl ? { sell_match: sellEl.value.trim(), sell_rule: ruleEl ? ruleEl.value : '' } : {}),
        });
        showToast('✅ 시기 지식 저장 완료 — AI 답변에 반영됩니다', 'lime');
        skEditingId = null;
    } catch (e) { showToast('저장 실패: ' + e.message, 'error'); }
    renderSeasonKnowledge().catch(console.error);
};
window.deleteSeasonKnow = async function(id) {
    if (!confirm('이 구간을 삭제할까요? (soft delete — 복구는 대표에게 요청)')) return;
    try { await api('/api/agent-office/season-knowledge/' + id, 'DELETE'); showToast('🗑 삭제 완료', 'lime'); }
    catch (e) { showToast('삭제 실패: ' + e.message, 'error'); }
    renderSeasonKnowledge().catch(console.error);
};

async function renderSeasonWaitlist() {
    const el = document.getElementById('season-wait-list');
    if (!el) return;
    const d = await api('/api/agent-office/season-waitlist');
    const isAdmin = (currentUser?.role === 'admin' && currentUser?.position === '대표');   // 삭제 = 대표만(종전)
    const canNotify = currentUser?.role === 'admin';   // #832 오픈 알림 보내기 = 관리자(대표·경리)
    /* #356(대표): 전화번호는 하이픈을 넣어 읽기 쉽게 — 보고 바로 걸거나 옮겨 적는 용도라 한 줄로 붙여 보이면 실수가 난다.
       숫자 폭이 들쭉날쭉하지 않게 tabular-nums로 표시(표에서 자릿수가 흔들리지 않는다). */
    const fmtWaitTel = (t) => {
        const s = String(t || '').replace(/[^0-9]/g, '');
        if (s.length === 11) return s.slice(0, 3) + '-' + s.slice(3, 7) + '-' + s.slice(7);
        if (s.length === 10) return s.slice(0, 3) + '-' + s.slice(3, 6) + '-' + s.slice(6);
        return String(t || '');
    };
    // #832: 품목 묶음(신청 많은 순) · 묶음마다 「미발송 n · 발송 n」 + [미리보기](dry) · [오픈 알림 보내기](관리자만 · 확인 창 1번) · 줄마다 보낸 시각·결과
    const sentCell = (r) => {
        if (r.notify_result === 'sent' || (r.notified && r.notified_at)) return `<span class="pill pill-ok" title="${escapeHtml(r.notify_result || 'sent')}">발송 ${escapeHtml(akmDateTime(r.notified_at))}</span>`;
        if (r.notify_result === 'skip-refuse') return `<span class="pill pill-off" title="문자 봇에 「그만 보내」로 받은 번호">수신거부 · 안 보냄</span>`;
        if (r.notify_result === 'bad-tel') return `<span class="pill pill-off" title="휴대폰 번호 꼴이 아니라 보내지 않음">번호 확인</span>`;
        if (r.notify_result === 'dup') return `<span class="pill pill-off" title="같은 번호가 다른 품목에도 신청돼 있어 첫 건만 보냄(#834)">같은 번호 · 안 보냄</span>`;
        if (r.notify_result && /^failed/.test(r.notify_result)) return `<span class="pill pill-wait" title="${escapeHtml(r.notify_result)}">실패 · 다시 보내기 대상</span>`;
        if (r.notified) return '<span class="pill pill-ok">발송됨</span>';
        return '<span class="pill pill-wait">미발송</span>';
    };
    const groups = new Map();
    for (const r of (d.rows || [])) { const k = String(r.item || ''); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r); }
    /* #834: 설정 season_notify.groups 가 있으면 서버가 groups[](이름 · items · 합산)를 함께 준다 → 묶음 줄 하나(품목 글 작게 나열 · 표에 품목 칸) · 묶음에 없는 품목은 종전처럼 품목 줄.
       단추의 data-item = 묶음 이름(서버가 그 이름으로 묶음 품목 전부를 풀어 보냄) · 옛 서버(groups 없음)면 종전 화면 그대로. */
    const cfgGroups = (Array.isArray(d.groups) ? d.groups : []).filter(g => g && g.name && Array.isArray(g.items) && g.items.length);
    const groupedItems = new Set([].concat(...cfgGroups.map(g => g.items.map(String))));
    const block = ({ key, title, sub, rows, withItem }) => {
        const sent = rows.filter(r => r.notify_result === 'sent' || (r.notified && r.notified_at)).length;
        const skipped = rows.filter(r => r.notify_result === 'skip-refuse' || r.notify_result === 'bad-tel' || r.notify_result === 'dup').length;   /* dup = 같은 번호 두 번째 행(#834) */
        const pending = rows.length - sent - skipped;
        // 품목 글은 손님이 공개 POST 로 넣는 글(거름 0) → onclick 안 글자 인용 대신 data-item 속성으로(속성 안 &#39; 는 ' 로 되돌아가 JS 탈출이 됨 — 워커2 점검)
        const btns = canNotify ? `<button class="btn-sm btn-outline" data-item="${escapeHtml(key)}" onclick="seasonWaitPreview(this.dataset.item)">미리보기</button>
                <button class="btn-sm btn-primary" ${pending ? '' : 'disabled'} data-item="${escapeHtml(key)}" data-pending="${pending}" onclick="seasonWaitNotify(this.dataset.item, Number(this.dataset.pending))">오픈 알림 보내기</button>` : '';
        const trs = rows.map(r => `
            <tr>
                <td style="white-space:nowrap; font-variant-numeric:tabular-nums; padding-left:12px; padding-right:12px;">${escapeHtml(fmtWaitTel(r.contact))}</td>
                ${withItem ? `<td style="white-space:nowrap; max-width:180px; overflow:hidden; text-overflow:ellipsis; font-size:12px; color:var(--text-mid,#667085);" title="${escapeHtml(r.item || '')}">${escapeHtml(r.item || '')}</td>` : ''}
                <td style="white-space:nowrap; padding-left:10px; padding-right:10px;">${escapeHtml(r.memo || '')}</td>
                <td style="white-space:nowrap;">${sentCell(r)}</td>
                <td style="white-space:nowrap;">${akmDate(r.created_at)}</td>
                <td>${isAdmin ? `<button class="btn-sm btn-outline" style="color:#c0392b;" onclick="deleteSeasonWait(${r.id})">삭제</button>` : ''}</td>
            </tr>`).join('');
        return `<div class="season-wait-group" style="margin-bottom:14px; border:1px solid var(--card-border,#E4E7EC); border-radius:12px; overflow:hidden;">
            <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap; padding:10px 12px; background:var(--bg,#F5F6F8);">
                <strong style="flex:1 1 160px; min-width:0; word-break:keep-all;">${escapeHtml(title)}${sub ? `<span style="display:block; font-size:11.5px; font-weight:600; color:var(--text-mid,#667085); margin-top:2px; word-break:keep-all;">${escapeHtml(sub)}</span>` : ''}</strong>
                <span class="pill pill-wait">미발송 ${pending}</span><span class="pill pill-ok">발송 ${sent}</span>${skipped ? `<span class="pill pill-off">안 보냄 ${skipped}</span>` : ''}
                ${btns}
            </div>
            <div class="table-scroll-wrapper"><table class="data-table" style="margin:0;"><thead><tr><th>연락처</th>${withItem ? '<th>품목</th>' : ''}<th>메모</th><th>발송</th><th>신청일</th><th></th></tr></thead><tbody>${trs}</tbody></table></div>
        </div>`;
    };
    const groupBlocks = cfgGroups.map(g => { const rows = (d.rows || []).filter(r => g.items.map(String).includes(String(r.item || ''))); return { total: rows.length, html: block({ key: g.name, title: g.name, sub: '묶음: ' + g.items.join(' · '), rows, withItem: true }) }; })
        .filter(x => x.total > 0).sort((x, y) => y.total - x.total).map(x => x.html);
    const itemBlocks = [...groups.entries()].filter(([item]) => !groupedItems.has(item)).sort((x, y) => y[1].length - x[1].length).map(([item, rows]) => block({ key: item, title: item, sub: '', rows, withItem: false }));
    const html = groupBlocks.concat(itemBlocks).join('');
    el.innerHTML = html || '<p class="text-muted">대기 신청이 없습니다 — 품절·시즌 문의 손님을 등록해두면 오픈 때 한 번에 안내할 수 있습니다.</p>';
}
// #832 [미리보기] = dry(발송 0 · 쓰기 0) → 보낼 대상 수·문구·오늘 남은 상한 · #834 문구 출처(묶음·품목별·공통·기본) + 묶음이면 품목별 문구 전문
// #834 ④(대표): 미리보기 창 안에서 문구 수정 → [문구 저장](관리자 · PUT …/season-waitlist/template · 빈칸 = 기본 문구로) → dry 다시 불러 갱신 → [오픈 알림 보내기] 가 그 문구로 나감 · 옛 서버(template_source 없음)면 수정 칸 숨김
window.seasonWaitPreview = async function(item) {
    const dry = () => api('/api/agent-office/season-waitlist/notify', 'POST', { item, dry: true });
    let r; try { r = await dry(); } catch (e) { akmAlert(e.message); return; }
    const srcName = s => ({ group: '묶음 문구', item: '품목별 문구', global: '공통 문구(설정)', default: '기본 문구' })[s] || '문구';
    const canEdit = currentUser?.role === 'admin' && typeof r.template_source === 'string';
    const ov = document.createElement('div');
    ov.className = 'modal-overlay akm-notice akm-season-pv';
    ov.innerHTML = `<div class="modal" role="dialog" aria-modal="true" style="max-width:560px;">
        <h3 class="sw-pv-title" style="margin:0 0 8px; font-size:15px; word-break:keep-all;"></h3>
        <p class="akm-notice-msg sw-pv-head" style="white-space:pre-wrap; margin:0;"></p>
        <div class="sw-tpl" ${canEdit ? '' : 'hidden'}>
            <label style="display:block; font-size:12.5px; font-weight:800; margin:12px 0 4px;">문구 <span class="sw-tpl-src" style="font-weight:600; color:var(--text-mid,#667085);"></span></label>
            <textarea class="form-input sw-tpl-text" rows="7" style="width:100%; box-sizing:border-box; white-space:pre-wrap; line-height:1.5;"></textarea>
            <p style="font-size:12px; color:var(--text-mid,#667085); margin:6px 0 0; line-height:1.5;">문자(LMS)라 자유롭게 · 이모지는 자동 삭제 · {item} = 품목 이름 · 비우고 저장하면 기본 문구로 돌아가요</p>
            <p class="sw-tpl-more" style="font-size:12px; color:var(--text-mid,#667085); margin:6px 0 0; white-space:pre-wrap;" hidden></p>
        </div>
        <pre class="sw-pv-ro" ${canEdit ? 'hidden' : ''} style="white-space:pre-wrap; font:inherit; margin:10px 0 0; padding:10px 12px; background:var(--bg,#F5F6F8); border-radius:10px;"></pre>
        <div class="akm-notice-foot" style="display:flex; gap:8px; justify-content:flex-end; flex-wrap:wrap; margin-top:12px;">
            <button type="button" class="btn-outline sw-tpl-save" style="min-height:44px;" ${canEdit ? '' : 'hidden'}>문구 저장</button>
            <button type="button" class="btn-primary sw-pv-send" style="min-height:44px;">오픈 알림 보내기</button>
            <button type="button" class="btn-outline akm-notice-ok" style="min-height:44px;">닫기</button>
        </div></div>`;
    const q = c => ov.querySelector(c);
    const fill = () => {
        q('.sw-pv-title').textContent = `[${item}] 미리보기`;
        q('.sw-pv-head').textContent = `보낼 대상 ${r.will_send}명 (미발송 ${r.targets} · 수신거부 ${r.skip_refuse} · 번호 확인 ${r.bad_tel}${r.dup ? ` · 같은 번호 ${r.dup}` : ''} · 오늘 남은 상한 ${r.cap_left}/${r.cap})`
            + (Array.isArray(r.items) && r.items.length > 1 ? `\n묶음 품목: ${r.items.join(' · ')}` : '')
            + (r.live ? '' : '\n⚠️ 문자 스위치(KAKAO_NOTIFY)가 꺼져 있어 지금은 보낼 수 없어요');
        const others = (Array.isArray(r.messages) ? r.messages : []).slice(1);
        if (canEdit) {
            q('.sw-tpl-src').textContent = `(${srcName(r.template_source)} · 보이는 그대로 나감)`;
            q('.sw-tpl-text').value = String(r.template_raw || r.message || '');
            q('.sw-tpl-more').hidden = !others.length;
            q('.sw-tpl-more').textContent = others.length ? '품목별로 따로 둔 문구가 있어요(그 품목엔 이 문구로 나감):\n' + others.map(m => `· ${m.item} (${srcName(m.template_source)})\n${m.message}`).join('\n') : '';
        } else {
            q('.sw-pv-ro').textContent = (others.length ? `· ${r.messages[0].item} (${srcName(r.template_source)})\n${r.message}\n\n` + others.map(m => `· ${m.item} (${srcName(m.template_source)})\n${m.message}`).join('\n\n') : `(${srcName(r.template_source)})\n${r.message}`);
        }
        q('.sw-pv-send').disabled = !(r.will_send > 0);
    };
    fill();
    q('.akm-notice-ok').onclick = () => ov.remove();
    q('.sw-tpl-save').onclick = async () => {
        const btn = q('.sw-tpl-save');
        if (r.group === item && Array.isArray(r.messages) && r.messages.length > 1 && !confirm('이 묶음엔 품목별로 따로 둔 문구가 있어요.\n저장하면 묶음 전체가 이 문구로 나가요(품목별 문구보다 묶음 문구가 먼저).\n계속할까요?')) return;   /* #834 손질 ① */
        btn.disabled = true;
        try {
            const body = { text: q('.sw-tpl-text').value }; body[r.group === item ? 'group' : 'item'] = item;   // 열쇠 = 설정 묶음 이름이면 group · 아니면 품목 글
            const sv = await api('/api/agent-office/season-waitlist/template', 'PUT', body);
            showToast(sv.deleted ? '문구를 비워 기본 문구로 돌아갔어요' : `문구 저장 완료 (${sv.bytes}바이트)`, 'lime');
            r = await dry(); fill();
        } catch (e) { akmAlert(e.message); }
        btn.disabled = false;
    };
    q('.sw-pv-send').onclick = () => { ov.remove(); seasonWaitNotify(item, r.will_send); };
    document.body.appendChild(ov);
    (canEdit ? q('.sw-tpl-text') : q('.akm-notice-ok')).focus();
};
// #832 [오픈 알림 보내기] = 확인 창 1번 → 서버가 그 품목 미발송 전부에 문자(상한·수신거부·잠금은 서버)
window.seasonWaitNotify = async function(item, pending) {
    if (!confirm(`[${item}] ${pending}명에게 시즌 오픈 문자를 보낼까요?\n(한 번 보낸 분께는 다시 가지 않아요 · 미리보기로 문구를 먼저 확인하세요)`)) return;
    try {
        const r = await api('/api/agent-office/season-waitlist/notify', 'POST', { item });
        showToast(`✅ 보냄 ${r.sent} · 실패 ${r.failed} · 안 보냄 ${r.skipped}${r.capped ? ` · 상한으로 남김 ${r.capped}` : ''}`, r.failed ? 'error' : 'lime');
        if (r.failed && r.errors && r.errors.length) akmAlert('실패 사유: ' + r.errors.join('\n'));
    } catch (e) { akmAlert(e.message); }
    renderSeasonWaitlist().catch(console.error);
};
window.deleteSeasonWait = async function(id) {
    if (!confirm('이 대기 신청을 삭제할까요?')) return;
    try { await api('/api/agent-office/season-waitlist/' + id, 'DELETE', { confirm: true }); showToast('🗑 삭제 완료', 'lime'); }
    catch (e) { akmAlert(e.message); }
    renderSeasonWaitlist().catch(console.error);
};
// --- 발송 휴무일 관리 (지시 #69·#73) — 발송 불가일 + 명절 마감 기간·안내 문구 (직원 추가/삭제) ---
//   같은 사유·문구의 연속 날짜는 한 줄(기간)로 묶어 표시 (지시 #73 — 일자 분해 저장·기간 표시)
// ── 지시 #178-1: 발송 휴무일 = 월 달력 UI (날짜 클릭 → 휴무 지정/해제 · 기간은 시작→종료 클릭) ──
//     데이터·API·발송일 계산 엔진 무접촉 — 화면 계층만 교체. 하단에 등록 현황 요약표 유지.
let shipHolCursor = null;      // 표시 중인 달 (Date, KST 기준 1일)
let shipHolRows = [];          // 최근 조회분
let shipHolPick = null;        // 기간 선택 시작일(YYYY-MM-DD)
function shipHolKstToday() { const d = new Date(Date.now() + 9 * 3600 * 1000); return d.toISOString().slice(0, 10); }
async function renderShippingHolidays() {
    const cal = document.getElementById('ship-holiday-cal');
    if (!cal) return;
    const d = await api('/api/agent-office/shipping-holidays');
    shipHolRows = d.rows || [];
    const byDate = new Map(shipHolRows.map(r => [String(r.holiday_date).slice(0, 10), r]));
    const today = shipHolKstToday();
    if (!shipHolCursor) shipHolCursor = today.slice(0, 7) + '-01';
    const cur = new Date(shipHolCursor + 'T00:00:00Z');
    const y = cur.getUTCFullYear(), m = cur.getUTCMonth();
    const first = new Date(Date.UTC(y, m, 1)), last = new Date(Date.UTC(y, m + 1, 0));
    const lead = first.getUTCDay(), days = last.getUTCDate();
    const DAY_KO = ['일', '월', '화', '수', '목', '금', '토'];
    let cells = '';
    for (let i = 0; i < lead; i++) cells += '<div class="shcal-cell shcal-empty"></div>';
    for (let dd = 1; dd <= days; dd++) {
        const ymd = `${y}-${String(m + 1).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
        const hit = byDate.get(ymd);
        const dow = new Date(ymd + 'T00:00:00Z').getUTCDay();
        // #336: 한 날짜에 「발송휴무」와 「도착불가」가 독립으로 붙는다 (둘 다일 수도, 하나만일 수도)
        const noShip = hit ? hit.no_ship !== false : false;
        const noArr = hit ? hit.no_arrive === true : false;
        const cls = ['shcal-cell'];
        if (noShip) cls.push('shcal-off');
        if (noArr) cls.push('shcal-noarr');
        if (ymd === today) cls.push('shcal-today');
        if (dow === 6) cls.push('shcal-sat');          // 토요일 = 상시 발송 불가(규칙)
        if (shipHolPick === ymd) cls.push('shcal-pick');
        const state = hit ? (noShip && noArr ? '발송휴무 · 도착불가' : (noShip ? '발송휴무 (도착은 가능)' : '도착불가 (발송은 함)')) : '';
        /* 지시 #383(대표): 「누를 때마다 상태가 바뀌는」 순환 방식 폐지 — 누르면 편집 창이 열린다.
           사유까지 그 자리에서 고칠 수 있어야 한다(순환 방식은 사유를 못 고쳐 삭제→재등록해야 했고,
           그 과정에서 실제로 문구가 유실됐다 — 2026-08-12). */
        const tip = hit ? `${state}\n${hit.reason || ''}\n\n클릭하면 편집 창이 열립니다 (기간·구분·사유 수정)`
                        : (dow === 6 ? '토요일 — 상시 발송 불가\n\n클릭하면 편집 창이 열립니다'
                                     : '클릭하면 편집 창이 열립니다 (기간·구분·사유 지정)');
        const tags = hit ? `<span class="tg">${noShip ? '<i class="t-off">발송휴무</i>' : ''}${noArr ? '<i class="t-arr">도착불가</i>' : ''}</span>` : '';
        cells += `<div class="${cls.join(' ')}" data-shcal="${ymd}" title="${escapeHtml(tip)}">
            <span class="d">${dd}</span>${tags}${hit && hit.reason ? `<span class="r">${escapeHtml(String(hit.reason).slice(0, 18))}</span>` : ''}</div>`;
    }
    cal.innerHTML = `
    <div class="shcal-wrap">
      <div class="shcal-head">
        <button class="btn-sm btn-outline" data-shcal-mv="-1">◀</button>
        <b>${y}년 ${m + 1}월</b>
        <button class="btn-sm btn-outline" data-shcal-mv="1">▶</button>
        <button class="btn-sm btn-outline" data-shcal-mv="0" style="margin-left:6px;">오늘</button>
        <span class="shcal-hint" style="margin-left:auto;">👆 날짜를 누르면 편집 창이 열립니다 — 기간·구분(발송휴무·도착불가)·사유를 정해 저장하세요</span>
      </div>
      <div class="shcal-grid shcal-dow">${DAY_KO.map((x, i) => `<div class="shcal-dowc${i === 0 ? ' sun' : (i === 6 ? ' sat' : '')}">${x}</div>`).join('')}</div>
      <div class="shcal-grid">${cells}</div>
      <div class="shcal-legend">
        <span class="lg off"></span> 발송 휴무 <span class="lgx">우리가 출고하지 않는 날 (택배 배달은 됨)</span>
        <span class="lg arr"></span> 도착 불가 <span class="lgx">택배가 배달되지 않는 날 (명절·공휴일 등)</span>
        <span class="lg sat"></span> 토요일(상시 발송 불가) <span class="lg today"></span> 오늘
      </div>
    </div>`;
    if (!document.getElementById('shcal-style')) {
        const st = document.createElement('style'); st.id = 'shcal-style';
        st.textContent = `
        /* 지시 #179-5: 카드 폭 활용 · 셀/글자 확대(클릭 편의). 색은 디자인 가이드 토큰(인디고·토요일 파랑·danger·앰버)만 사용
           #336(대표): 780px 중앙 고정이라 카드 안에서 작아 보였다 → 카드 틀 전체를 쓰도록 폭 제한 해제 */
        .shcal-wrap{ border:1px solid var(--border,#ECEDF1); border-radius:14px; padding:16px 18px 18px; background:var(--card-bg,#fff);
                     width:100%; box-shadow:0 1px 3px rgba(16,24,40,.06); }
        .shcal-head{ display:flex; align-items:center; gap:8px; margin-bottom:10px; flex-wrap:wrap; }
        .shcal-head b{ font-size:17px; }
        /* 지시 #180-A2: 조작 안내를 한눈에 — danger 토큰 기반 포인트(임의 색 신설 없음) */
        .shcal-hint{ font-size:13.5px; font-weight:700; color:var(--danger,#F04438);
                     background:#FDECEA; border:1px solid #F6C9C4; border-radius:999px; padding:4px 11px; }
        /* minmax(0,1fr) + min-width:0 — 없으면 칸 안 긴 사유 텍스트가 grid 칸을 밀어 페이지 가로 넘침이 난다(디자인 가이드 §6) */
        .shcal-grid{ display:grid; grid-template-columns:repeat(7,minmax(0,1fr)); gap:5px; }
        .shcal-dow{ margin-bottom:5px; }
        .shcal-dowc{ text-align:center; font-size:13px; font-weight:700; color:var(--text-mid,#667085); padding:4px 0; }
        .shcal-dowc.sun{ color:var(--danger,#F04438); } .shcal-dowc.sat{ color:#3B82F6; }
        .shcal-cell{ position:relative; min-width:0; min-height:86px; border:1px solid var(--border,#ECEDF1); border-radius:10px; padding:7px 8px; cursor:pointer; background:#fff; transition:background .12s, border-color .12s; }
        .shcal-cell:hover{ border-color:var(--primary,#4F46E5); background:var(--primary-light,#EEF0FF); }
        .shcal-cell .d{ font-size:15px; font-weight:700; color:var(--text-dark,#101828); }
        /* 사유는 두 줄까지만 — 넘치면 …로 줄여 칸 폭을 침범하지 않게(전문은 칸 title에) */
        .shcal-cell .r{ display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden;
                        font-size:11px; line-height:1.3; color:var(--text-mid,#667085); margin-top:3px; word-break:break-all; }
        /* #336: 상태 배지 — 발송휴무(danger) / 도착불가(앰버). 한 칸에 둘 다 붙을 수 있다 */
        .shcal-cell .tg{ display:flex; flex-wrap:wrap; gap:3px; margin-top:3px; }
        .shcal-cell .tg i{ font-style:normal; font-size:10.5px; font-weight:700; line-height:1; padding:3px 6px; border-radius:999px; white-space:nowrap; }
        .shcal-cell .tg .t-off{ background:#FDECEA; color:#C0392B; border:1px solid #F6C9C4; }
        .shcal-cell .tg .t-arr{ background:#FEF3E2; color:#B4690E; border:1px solid #F7D9A8; }
        .shcal-empty{ border:none; background:transparent; cursor:default; }
        .shcal-off{ background:#FDECEA; border-color:#F6C9C4; }
        .shcal-noarr{ background:#FEF3E2; border-color:#F7D9A8; }
        .shcal-off.shcal-noarr{ background:linear-gradient(135deg,#FDECEA 0 50%,#FEF3E2 50% 100%); border-color:#F0BFA8; }
        .shcal-sat{ background:#F4F6FB; }
        .shcal-today{ box-shadow:inset 0 0 0 2px var(--primary,#4F46E5); }
        .shcal-pick{ box-shadow:inset 0 0 0 2px #3B82F6; }
        .shcal-legend{ margin-top:12px; font-size:12px; color:var(--text-mid,#667085); display:flex; align-items:center; gap:6px; flex-wrap:wrap; }
        .shcal-legend .lg{ width:12px; height:12px; border-radius:3px; display:inline-block; }
        .shcal-legend .lgx{ color:var(--text-light,#98A0AE); margin-right:10px; }
        .shcal-legend .lg.off{ background:#FDECEA; border:1px solid #F6C9C4; }
        .shcal-legend .lg.arr{ background:#FEF3E2; border:1px solid #F7D9A8; }
        .shcal-legend .lg.sat{ background:#F4F6FB; border:1px solid var(--border,#E4E7EE); }
        .shcal-legend .lg.today{ background:#fff; border:2px solid var(--primary,#4F46E5); }
        /* ── 지시 #383: 휴무 편집 창 (기존 .modal-overlay/.modal 위에 스코프 스타일만 얹음)
              색·모양은 디자인 가이드 토큰만 사용 — 새 색 발명 없음. 커스텀 달력(.akm-cal z-index:5000)이
              모달(z-index:1000) 위에 뜨므로 기간 선택이 가려지지 않는다(기존 일정 모달과 동일 구조). */
        .shcal-modal .shcal-md{ max-width:440px; padding:22px 24px 18px; border-radius:14px;
                                box-shadow:0 4px 16px -6px rgba(16,24,40,.12); }
        .shcal-modal .shcal-md h3{ font-size:17px; font-weight:700; margin-bottom:16px; color:var(--text-dark,#101828); }
        .shcal-modal .shm-sec{ margin-bottom:16px; }
        .shcal-modal .shm-lb{ display:block; font-size:13px; font-weight:700; color:var(--text-dark,#101828); margin-bottom:7px; }
        .shcal-modal .shm-req{ font-weight:600; font-size:11.5px; color:var(--text-light,#98A0AE); margin-left:5px; }
        .shcal-modal .shm-range{ display:flex; align-items:center; gap:8px; }
        .shcal-modal .shm-range input{ flex:1; min-width:0; text-align:center; cursor:pointer; }
        .shcal-modal .shm-tilde{ color:var(--text-light,#98A0AE); font-weight:700; }
        .shcal-modal .shm-days{ margin:7px 0 0; font-size:12px; color:var(--text-mid,#667085); }
        .shcal-modal .shm-days.bad{ color:var(--danger,#F04438); font-weight:700; }
        /* 체크 항목 = 터치 영역 44px 이상 (가이드 §6) */
        .shcal-modal .shm-ck{ display:flex; align-items:flex-start; gap:10px; min-height:44px; padding:9px 11px; cursor:pointer;
                              border:1px solid var(--border,#ECEDF1); border-radius:10px; margin-bottom:7px; transition:border-color .12s, background .12s; }
        .shcal-modal .shm-ck:hover{ border-color:var(--primary,#4F46E5); background:var(--primary-light,#EEF0FF); }
        .shcal-modal .shm-ck input{ width:18px; height:18px; margin-top:2px; accent-color:var(--primary,#4F46E5); cursor:pointer; flex:none; }
        .shcal-modal .shm-ck span{ display:flex; flex-direction:column; gap:2px; min-width:0; }
        .shcal-modal .shm-ck b{ font-size:13.5px; font-weight:700; color:var(--text-dark,#101828); }
        .shcal-modal .shm-ck i{ font-style:normal; font-size:11.5px; color:var(--text-mid,#667085); }
        .shcal-modal .shm-tip{ margin:6px 0 0; font-size:11.5px; color:var(--text-light,#98A0AE); }
        .shcal-modal .shm-ex{ margin:7px 0 0; font-size:11.5px; line-height:1.5; color:var(--text-mid,#667085); word-break:keep-all; }
        .shcal-modal .shm-foot{ display:flex; align-items:center; gap:8px; padding-top:14px; border-top:1px solid var(--border,#ECEDF1); }
        .shcal-modal .shm-foot button{ min-height:38px; padding:0 16px; border-radius:10px; font-size:13.5px; font-weight:700; }
        .shcal-modal .shm-del{ color:var(--danger,#F04438); border-color:#F6C9C4; }
        .shcal-modal .shm-del:hover{ background:#FDECEA; }
        @media (max-width:768px){   /* 모바일: 칸 우선 — 여백만 줄이고 터치 영역은 유지 */
            .shcal-wrap{ padding:10px 10px 12px; }
            .shcal-grid{ gap:3px; }
            .shcal-cell{ min-height:68px; padding:4px 5px; }
            .shcal-cell .d{ font-size:13px; }
            .shcal-cell .r{ display:none; }                       /* 좁은 화면에선 배지만 — 사유는 길게 눌러 title로 확인 */
            .shcal-cell .tg i{ font-size:9.5px; padding:2px 4px; }
            .shcal-modal .shcal-md{ padding:18px 16px 14px; }
            .shcal-modal .shm-range{ flex-wrap:nowrap; }
            .shcal-modal .shm-foot button{ min-height:44px; }      /* 터치 40px+ */
        }`;
        document.head.appendChild(st);
    }
    renderShipHolidaySummary();
}
// 하단 요약표(기존 목록 계승 — 연속일 묶음·안내 문구·삭제)
function renderShipHolidaySummary() {
    const el = document.getElementById('ship-holiday-list');
    if (!el) return;
    const DAY_KO = ['일', '월', '화', '수', '목', '금', '토'];
    const fmt = (s) => `${s.slice(5).replace('-', '/')} (${DAY_KO[new Date(s + 'T00:00:00Z').getUTCDay()]})`;
    const groups = [];
    for (const r of shipHolRows) {
        const ymd = String(r.holiday_date).slice(0, 10);
        const ns = r.no_ship !== false, na = r.no_arrive === true;
        const g = groups[groups.length - 1];
        const prevNext = g && new Date(new Date(g.end + 'T00:00:00Z').getTime() + 86400000).toISOString().slice(0, 10);
        // #336: 상태(발송휴무·도착불가)가 다르면 같은 사유여도 다른 묶음으로 — 표에서 구분되어야 하므로
        if (g && prevNext === ymd && g.reason === (r.reason || '') && g.ns === ns && g.na === na) { g.end = ymd; g.ids.push(r.id); }
        else groups.push({ start: ymd, end: ymd, reason: r.reason || '', ns, na, created_by: r.created_by, ids: [r.id] });
    }
    const badge = (g) => (g.ns ? '<span class="pill pill-off">발송휴무</span> ' : '')
        + (g.na ? '<span class="pill pill-wait">도착불가</span>' : (g.ns ? '<span class="pill pill-ok">도착 가능</span>' : ''));
    const rows = groups.map(g => `
        <tr>
            <td style="white-space:nowrap;">${fmt(g.start)}${g.end !== g.start ? ' ~ ' + fmt(g.end) : ''}</td>
            <td style="white-space:nowrap;">${badge(g)}</td>
            <td>${escapeHtml(g.reason)}</td>
            <td>${escapeHtml(g.created_by || '-')}</td>
            <td><button class="btn-sm btn-outline" style="color:#c0392b;" onclick="deleteShipHolidayGroup('${g.ids.join(',')}')">삭제</button></td>
        </tr>`).join('');
    el.innerHTML = rows
        ? `<details><summary style="cursor:pointer; font-size:13px; font-weight:700; margin-bottom:6px;">등록 현황 목록 (${groups.length}건)</summary>
           <table class="data-table"><thead><tr><th>기간</th><th>구분</th><th>사유 (고객 안내 문구)</th><th>등록자</th><th></th></tr></thead><tbody>${rows}</tbody></table>
           <p class="text-muted" style="font-size:12px; margin-top:6px;">발송이 휴무로 밀리면 알림톡 발송 안내 뒤에 이 <b>사유가 그대로 병기</b>됩니다 — 예: 「월요일(8/17) 오전 발송, 화~수 도착 예정 (택배사 휴무)」</p></details>`
        : '<p class="text-muted" style="font-size:13px;">등록된 휴무일이 없습니다 — 달력에서 날짜를 클릭해 지정하세요</p>';
}
// 달력 클릭 위임 (월 이동 · 날짜 토글/기간)
document.addEventListener('click', async (e) => {
    const mv = e.target.closest('[data-shcal-mv]');
    if (mv) {
        const step = Number(mv.getAttribute('data-shcal-mv'));
        if (step === 0) shipHolCursor = shipHolKstToday().slice(0, 7) + '-01';
        else { const d = new Date(shipHolCursor + 'T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() + step); shipHolCursor = d.toISOString().slice(0, 8) + '01'; }
        shipHolPick = null;
        renderShippingHolidays().catch(console.error);
        return;
    }
    const cell = e.target.closest('[data-shcal]');
    if (!cell) return;
    /* 지시 #383(대표 2026-08-12): 클릭 = 편집 창 열기. 클릭만으로 상태가 바뀌거나 삭제되는 경로는 전부 폐지.
       (종전 #336 상태 순환 · #178 「시작→종료」 2회 클릭 등록 방식을 대체)
       대표 원문: "한번씩 누르면 변경 되는식이 아니라! … 체크하여 한번에 입력할수 있게" */
    openShipHolidayModal(cell.getAttribute('data-shcal'));
});
/* ── 지시 #383: 발송 휴무 편집 창 ──────────────────────────────────────────────
   한 창에서 [기간] + [발송휴무·도착불가 체크] + [사유]를 함께 정한다.
   · 기존 지정일을 누르면 그 값이 채워진 채 열린다 → **사유만 고쳐 저장**이 가능해진다
     (종전엔 사유를 바꾸려면 삭제 후 재등록해야 했고, 그 과정에서 문구가 유실됐다 — 2026-08-12 실사고)
   · 저장 = 기존 POST 그대로(서버 무접촉). `ON CONFLICT (holiday_date) DO UPDATE`라
     기간 안에 기존·신규가 섞여 있어도 한 번에 통일 저장된다.
   · 디자인: 기존 .modal-overlay/.modal/.btn-primary/.btn-outline/.akm-date 재사용(가이드 §5 — 새 모양 발명 금지) */
function openShipHolidayModal(ymd) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(ymd || ''))) return;
    document.querySelectorAll('.shcal-modal').forEach(x => x.remove());   // 중복 생성 차단
    const hit = shipHolRows.find(r => String(r.holiday_date).slice(0, 10) === ymd);
    const noShip0 = hit ? hit.no_ship !== false : true;      // 새로 지정하면 기본 = 발송휴무만(#336 직원 판단 기준)
    const noArr0 = hit ? hit.no_arrive === true : false;
    const reason0 = hit ? String(hit.reason || '') : '';
    const DAY_KO = ['일', '월', '화', '수', '목', '금', '토'];
    const dowOf = s => DAY_KO[new Date(s + 'T00:00:00Z').getUTCDay()];

    const ov = document.createElement('div');
    ov.className = 'modal-overlay shcal-modal';
    ov.innerHTML = `
      <div class="modal shcal-md">
        <button class="modal-close" data-shm="cancel" aria-label="닫기">×</button>
        <h3>${hit ? '휴무 수정' : '발송 휴무 지정'}</h3>

        <div class="shm-sec">
          <label class="shm-lb">기간</label>
          <div class="shm-range">
            <input type="text" class="form-input akm-date" id="shm-start" value="${ymd}" readonly autocomplete="off" placeholder="시작일">
            <span class="shm-tilde">~</span>
            <input type="text" class="form-input akm-date" id="shm-end" value="${ymd}" readonly autocomplete="off" placeholder="종료일">
          </div>
          <p class="shm-days" id="shm-days"></p>
        </div>

        <div class="shm-sec">
          <label class="shm-lb">구분 <span class="shm-req">하나 이상</span></label>
          <label class="shm-ck"><input type="checkbox" id="shm-noship" ${noShip0 ? 'checked' : ''}>
            <span><b>발송 휴무</b><i>우리가 출고하지 않는 날 (택배 배달은 됨)</i></span></label>
          <label class="shm-ck"><input type="checkbox" id="shm-noarr" ${noArr0 ? 'checked' : ''}>
            <span><b>도착 불가</b><i>택배가 배달되지 않는 날 (명절·공휴일 등)</i></span></label>
          <p class="shm-tip">우리만 쉬는 날 = <b>발송 휴무</b>만 · 택배사도 쉬는 날 = <b>도착 불가</b>까지</p>
        </div>

        <div class="shm-sec">
          <label class="shm-lb">사유 <span class="shm-req">고객 알림톡에 그대로 안내됩니다</span></label>
          <input type="text" class="form-input" id="shm-reason" maxlength="200"
                 value="${escapeHtml(reason0)}" placeholder="예: 택배사 택배 없는날 및 공휴일(광복절) 휴무">
          <p class="shm-ex" id="shm-ex"></p>
        </div>

        <div class="shm-foot">
          <button class="btn-sm btn-outline shm-del" data-shm="del" ${hit ? '' : 'style="visibility:hidden;"'}>해제</button>
          <span style="flex:1;"></span>
          <button class="btn-sm btn-outline" data-shm="cancel">취소</button>
          <button class="btn-sm btn-primary" data-shm="save">저장</button>
        </div>
      </div>`;
    document.body.appendChild(ov);
    ov.addEventListener('click', ev => { if (ev.target === ov) ov.remove(); });

    const $ = id => ov.querySelector('#' + id);
    const startEl = $('shm-start'), endEl = $('shm-end');

    // 기간 일수·미리보기 문구 갱신 (akm-date는 값 선택 시 change를 bubbles로 쏜다)
    function refresh() {
        const s = startEl.value, e2 = endEl.value;
        const dEl = $('shm-days'), exEl = $('shm-ex');
        if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || !/^\d{4}-\d{2}-\d{2}$/.test(e2)) { dEl.textContent = ''; return; }
        if (e2 < s) { dEl.className = 'shm-days bad'; dEl.textContent = '⚠️ 종료일이 시작일보다 빠릅니다'; return; }
        const n = Math.round((Date.parse(e2 + 'T00:00:00Z') - Date.parse(s + 'T00:00:00Z')) / 86400000) + 1;
        dEl.className = 'shm-days' + (n > 31 ? ' bad' : '');
        dEl.textContent = n > 31 ? `⚠️ ${n}일 — 한 번에 31일까지만 지정할 수 있습니다`
            : (n === 1 ? `${s} (${dowOf(s)}) 하루` : `${s} (${dowOf(s)}) ~ ${e2} (${dowOf(e2)}) · ${n}일`)
              + (n > 1 ? ' — 이 기간 전체가 아래 설정으로 통일됩니다' : '');
        const r = $('shm-reason').value.trim();
        exEl.textContent = r ? `손님 문면 예시 → 「… 오전 발송, 화~수 도착 예정 (${r})」` : '';
    }
    startEl.addEventListener('change', () => { if (endEl.value < startEl.value) endEl.value = startEl.value; refresh(); });
    endEl.addEventListener('change', refresh);
    $('shm-reason').addEventListener('input', refresh);
    refresh();

    ov.addEventListener('click', async ev => {
        const btn = ev.target.closest('[data-shm]');
        if (!btn) return;
        const act = btn.getAttribute('data-shm');
        if (act === 'cancel') { ov.remove(); return; }

        const s = startEl.value, e2 = endEl.value;
        if (act === 'del') {
            // 기간 안에 실제로 등록된 날짜만 해제 (없는 날짜는 건너뜀)
            const ids = shipHolRows.filter(r => { const d = String(r.holiday_date).slice(0, 10); return d >= s && d <= e2; }).map(r => r.id);
            if (!ids.length) { showToast('해제할 지정이 없습니다'); return; }
            if (!confirm(`${s}${e2 !== s ? ' ~ ' + e2 : ''} 의 휴무 지정 ${ids.length}일을 해제할까요?\n(발송일 계산에 즉시 반영됩니다)`)) return;
            btn.disabled = true;
            try {
                for (const id of ids) await api('/api/agent-office/shipping-holidays/' + id, 'DELETE', { confirm: true });
                showToast(`🗑 ${ids.length}일 해제 완료`, 'lime');
                ov.remove();
            } catch (err) { btn.disabled = false; showToast('❌ ' + String(err.message || '').slice(0, 60)); }
            renderShippingHolidays().catch(console.error);
            return;
        }
        if (act === 'save') {
            const noShip = $('shm-noship').checked, noArr = $('shm-noarr').checked;
            const reason = $('shm-reason').value.trim();
            // 화면 단 검증 — 서버도 같은 조건으로 막지만, 여기서 걸러야 무엇이 잘못됐는지 바로 보인다
            if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || !/^\d{4}-\d{2}-\d{2}$/.test(e2)) { showToast('❌ 기간을 선택해 주세요'); return; }
            if (e2 < s) { showToast('❌ 종료일이 시작일보다 빠릅니다'); return; }
            const n = Math.round((Date.parse(e2 + 'T00:00:00Z') - Date.parse(s + 'T00:00:00Z')) / 86400000) + 1;
            if (n > 31) { showToast('❌ 한 번에 31일까지만 지정할 수 있습니다'); return; }
            if (!noShip && !noArr) { showToast('❌ 발송 휴무 또는 도착 불가 중 하나는 체크해 주세요'); return; }
            if (!reason) { showToast('❌ 사유를 입력해 주세요 (고객 알림톡에 안내됩니다)'); return; }
            btn.disabled = true;
            try {
                await api('/api/agent-office/shipping-holidays', 'POST',
                    { date: s, end: e2, reason, no_ship: noShip, no_arrive: noArr });
                showToast(`✅ ${n === 1 ? s : s + ' ~ ' + e2 + ' (' + n + '일)'} 저장 — ${noShip ? '발송휴무' : ''}${noShip && noArr ? ' · ' : ''}${noArr ? '도착불가' : ''}`, 'lime');
                ov.remove();
            } catch (err) { btn.disabled = false; showToast('❌ ' + String(err.message || '').slice(0, 60)); }
            renderShippingHolidays().catch(console.error);
        }
    });
    setTimeout(() => { const r = $('shm-reason'); if (r) r.focus(); }, 30);
}
window.deleteShipHolidayGroup = async function(idsCsv) {
    const ids = String(idsCsv).split(',').filter(Boolean);
    if (!confirm(`이 휴무 ${ids.length > 1 ? '기간(' + ids.length + '일)' : '일'}을 삭제할까요? (발송일 계산에 즉시 반영)`)) return;
    try {
        for (const id of ids) await api('/api/agent-office/shipping-holidays/' + id, 'DELETE', { confirm: true });
        showToast('🗑 휴무일 삭제 완료', 'lime');
    } catch (e) { akmAlert(e.message); }
    renderShippingHolidays().catch(console.error);
};
window.setBotProdStatus = async function(id, status) {
    try { await api('/api/agent-office/bot-products/' + id, 'PUT', { status }); showToast(`✅ '${status}' 변경 완료 — 봇 답변에 1분 내 반영`, 'lime'); }
    catch (e) { akmAlert(e.message); }
    renderBotProducts().catch(console.error);
};
// ── 지시 #152: 행 일괄 저장 체계 ──
window.markBotProdDirty = function(id) {
    const btn = document.getElementById('botprod-save-' + id);
    if (btn) { btn.disabled = false; btn.style.opacity = '1'; btn.classList.remove('btn-outline'); btn.classList.add('btn-primary'); }
};
window.pickBotProdStatus = function(id, status) {   // 로컬 선택만 — 저장은 행 [저장]에서 일괄
    const row = document.getElementById('botprod-row-' + id);
    if (!row) return;
    row.querySelectorAll('[data-bp-status]').forEach(b => {
        const on = b.getAttribute('data-bp-status') === status;
        b.classList.toggle('btn-primary', on); b.classList.toggle('btn-outline', !on);
    });
    row.dataset.pickedStatus = status;
    markBotProdDirty(id);
};
window.toggleBotProdReserve = function(id) {   // O→날짜칸 노출 / X→날짜 클리어(저장 시 일반 문면 복귀)
    const on = document.getElementById('botprod-rsvon-' + id).checked;
    const d = document.getElementById('botprod-rss-' + id);
    if (on) { d.style.display = ''; d.focus(); }
    else { d.value = ''; d.style.display = 'none'; }
    markBotProdDirty(id);
};
window.toggleBotProdMore = function(taId, btn) {   // 안내문 펼치기/접기 (크기만 — 값 무변경)
    const ta = document.getElementById(taId);
    if (!ta) return;
    const expanded = ta.rows > 2;
    ta.rows = expanded ? 2 : 14;
    btn.textContent = expanded ? '펼치기' : '접기';
};
window.saveBotProdRow = async function(id) {
    const row = document.getElementById('botprod-row-' + id);
    const rsvOn = document.getElementById('botprod-rsvon-' + id).checked;
    const rss = document.getElementById('botprod-rss-' + id).value.trim();
    if (rsvOn && !/^\d{4}-\d{2}-\d{2}$/.test(rss)) return showToast('⚠️ 예약발송이 켜져 있습니다 — 발송 시작일(YYYY-MM-DD)을 입력해주세요');
    const patch = {   // #156: notify_message 칸 제거 — 알림톡은 승인 템플릿으로만 (DB 값은 보존·미전송)
        price: document.getElementById('botprod-price-' + id).value,
        shipping_guide: document.getElementById('botprod-guide-' + id).value,
        reserve_ship_start: rsvOn ? rss : '',   // X = 빈값 저장 → 일반 발송일 계산 복귀
    };
    if (row && row.dataset.pickedStatus) patch.status = row.dataset.pickedStatus;
    try { await api('/api/agent-office/bot-products/' + id, 'PUT', patch); showToast('✅ 행 저장 완료 — 봇 답변에 1분 내 반영', 'lime'); }
    catch (e) { return showToast('❌ 저장 실패 — ' + String(e.message || '').slice(0, 80)); }
    renderBotProducts().catch(console.error);
};
window.saveBotProdPrice = async function(id) {
    try { await api('/api/agent-office/bot-products/' + id, 'PUT', { price: document.getElementById('botprod-price-' + id).value }); showToast('✅ 가격 저장 완료 — 봇 답변에 1분 내 반영', 'lime'); }
    catch (e) { akmAlert(e.message); }
    renderBotProducts().catch(console.error);
};
// 알림톡 품목별 안내문 저장 (지시 #68 C2) — 발송 기능 OFF 상태에서도 문구는 미리 관리
window.saveBotProdNotify = async function(id) {
    try { await api('/api/agent-office/bot-products/' + id, 'PUT', { notify_message: document.getElementById('botprod-notify-' + id).value }); showToast('✅ 알림톡 안내문 저장 완료', 'lime'); }
    catch (e) { akmAlert(e.message); }
    renderBotProducts().catch(console.error);
};
// 예약 발송 시작일 저장 (지시 #144)
window.saveBotProdReserveStart = async function(id) {
    try { await api('/api/agent-office/bot-products/' + id, 'PUT', { reserve_ship_start: document.getElementById('botprod-rss-' + id).value }); showToast('✅ 예약 발송 시작일 저장 완료', 'lime'); }
    catch (e) { akmAlert(e.message); }
    renderBotProducts().catch(console.error);
};
// 발송 안내문(LMS 장문) 저장 (지시 #74)
window.saveBotProdGuide = async function(id) {
    try { await api('/api/agent-office/bot-products/' + id, 'PUT', { shipping_guide: document.getElementById('botprod-guide-' + id).value }); showToast('✅ 발송 안내문 저장 완료', 'lime'); }
    catch (e) { akmAlert(e.message); }
    renderBotProducts().catch(console.error);
};
// 대표 7/25(2차): 삭제는 '예외·수동 추가 품목'만(대표 전용) — 품목별 금액 매칭(연동) 품목은 삭제 버튼 자체가 없음(상태로만 관리)
window.deleteBotProd = async function(id) {
    const p = botProducts.find(x => x.id === id);
    if (!p || !confirm(`"${p.name}" 품목을 삭제할까요? (예외 품목 — 복구 가능)`)) return;
    try { await api('/api/agent-office/bot-products/' + id, 'DELETE', { confirm: true }); showToast('🗑 품목 삭제 완료 (복구 가능)', 'lime'); }
    catch (e) { akmAlert(e.message); }
    renderBotProducts().catch(console.error);
};
async function renderBotProductLogs(range) {
    if (!(currentUser?.role === 'admin' && currentUser?.position === '대표')) return; // 수정 이력은 관리자만 (대표 7/26)
    if (!range) return showInqLogPrompt();   // #178-2: 기본 비표시
    const seq = inqLogBegin(range);
    const d = await api('/api/agent-office/bot-product-logs?from=' + range.from + '&to=' + range.to);
    if (inquiryActiveTab !== 'products') return; // 이력 카드 공용 — 활성 탭 이력만 표시(경합 방지)
    if (!inqLogFinish(seq, (d.logs || []).length, range)) return;
    const rows = (d.logs || []).map(l => {
        const name = l.changes?.after?.name || l.changes?.before?.name || '';
        const act = { create: '추가', restore: '복구', update: '수정', delete: '삭제' }[l.action] || l.action;
        return `<tr><td>${akmDateTime(l.created_at)}</td><td>${escapeHtml(l.actor_name || '-')}</td><td>${escapeHtml(act)}</td><td>${escapeHtml(name)}</td></tr>`;
    }).join('');
    document.getElementById('inquiry-logs').innerHTML = rows
        ? `<table class="data-table"><thead><tr><th>일시</th><th>수정자</th><th>작업</th><th>대상</th></tr></thead><tbody>${rows}</tbody></table>`
        : inqLogEmptyHtml(range);
}
// 지시 #181-2: 수정 이력 조회 — ①요청 순번으로 응답 경합 차단(늦게 온 이전 요청이 최신 화면을 덮지 않게)
//   ②조회가 실행된 사실을 요약 줄로 표기. 오늘·최근 7일은 실제로 0건인 날이 많아, 표시가 없으면 "재조회가 안 된다"고 보인다.
let inqLogSeq = 0;
function inqLogBegin(range) {
    const el = document.getElementById('inq-log-summary');
    if (el && range) el.textContent = `조회 중... (${range.from} ~ ${range.to})`;
    return ++inqLogSeq;
}
function inqLogFinish(seq, count, range) {
    if (seq !== inqLogSeq) return false;   // 더 최신 조회가 이미 나갔음 → 이 응답은 버림
    const el = document.getElementById('inq-log-summary');
    const t = INQ_LOG_TARGETS[inquiryActiveTab];
    if (el && range) el.textContent = `조회 결과 ${count}건 · ${range.from} ~ ${range.to}${t ? ' · ' + t.label : ''}`;
    return true;
}
function inqLogEmptyHtml(range) {
    return `<p class="text-muted">${range ? `${escapeHtml(range.from)} ~ ${escapeHtml(range.to)} 기간에는 수정 이력이 없습니다` : '이력이 없습니다'}</p>`;
}
// 지시 #181-1: 시기별 상품 지식 수정 이력 — 전용 라우트로 조회(이 탭에서 시나리오 이력이 나오던 혼입 교정)
async function renderSeasonKnowledgeLogs(range) {
    if (!(currentUser?.role === 'admin' && currentUser?.position === '대표')) return;
    if (!range) return showInqLogPrompt();
    const seq = inqLogBegin(range);
    const d = await api('/api/agent-office/season-knowledge-logs?from=' + range.from + '&to=' + range.to);
    if (inquiryActiveTab !== 'season') return;   // 응답 도착 전 탭이 바뀌었으면 그리지 않음(경합 방지)
    if (!inqLogFinish(seq, (d.logs || []).length, range)) return;
    const rows = (d.logs || []).map(l => {
        const a = l.changes?.after || {}, b = l.changes?.before || {};
        const name = a.item_key || b.item_key || a.fix || a.migration || Object.values(a)[0] || '-';
        const act = { create: '추가', restore: '복구', update: '수정', delete: '삭제' }[l.action] || l.action;
        return `<tr><td>${akmDateTime(l.created_at)}</td><td>${escapeHtml(l.actor_name || '-')}</td><td>${escapeHtml(act)}</td><td>${escapeHtml(String(name).slice(0, 60))}</td></tr>`;
    }).join('');
    document.getElementById('inquiry-logs').innerHTML = rows
        ? `<table class="data-table"><thead><tr><th>일시</th><th>수정자</th><th>작업</th><th>대상</th></tr></thead><tbody>${rows}</tbody></table>`
        : inqLogEmptyHtml(range);
}
// 지시 #178-2: 수정 이력 조회식 — 기본 안내 문구 + [조회] 실행기
// 지시 #181-1: 탭별 대상 매핑 — 이 표가 없어 season 탭에서도 시나리오 이력이 조회됐었음
const INQ_LOG_TARGETS = {
    scenario: { label: '문의 시나리오', render: (r) => renderInquiryLogs(r) },
    products: { label: '판매현황·가격', render: (r) => renderBotProductLogs(r) },
    season:   { label: '시기별 상품 지식', render: (r) => renderSeasonKnowledgeLogs(r) },
};
function showInqLogPrompt() {
    const el = document.getElementById('inquiry-logs');
    const t = INQ_LOG_TARGETS[inquiryActiveTab];
    if (el) el.innerHTML = `<p class="text-muted" style="font-size:13px;">📅 날짜를 선택하고 [조회]를 누르면 <b>${t ? escapeHtml(t.label) : '해당 탭'}</b>의 수정 이력이 표시됩니다.</p>`;
    const sum = document.getElementById('inq-log-summary');
    if (sum) sum.textContent = '';   // 탭 전환 시 이전 조회 요약도 함께 비움
    inqLogSeq++;                     // 진행 중이던 응답이 뒤늦게 그리는 것 차단
}
// 지시 #181-1: 탭 전환 시 이력 카드 초기화 + 지금 무엇의 이력인지 제목에 명시(이전 탭 결과가 남아 섞여 보이던 문제)
function syncInqLogCard() {
    const card = document.getElementById('inquiry-history-card');
    const t = INQ_LOG_TARGETS[inquiryActiveTab];
    if (!card) return;
    const canShow = !!t && (currentUser?.role === 'admin' && currentUser?.position === '대표');
    card.style.display = canShow ? '' : 'none';   // 이력 대상이 없는 탭(톡톡/상품문의/고객문의)에서는 카드 자체를 숨김
    const h = card.querySelector('h2');
    if (h && t) h.innerHTML = `🕓 ${escapeHtml(t.label)} 수정 이력 <span class="text-muted" style="font-size:13px; font-weight:400;">기간을 선택해 조회하세요</span>`;
    if (canShow) showInqLogPrompt();   // 이전 탭 결과 잔류 방지
}
function runInqLogSearch() {
    const from = document.getElementById('inq-log-from')?.value.trim();
    const to = document.getElementById('inq-log-to')?.value.trim();
    if (!from || !to) return showToast('⚠️ 시작일과 종료일을 선택해주세요');
    if (from > to) return showToast('⚠️ 시작일이 종료일보다 늦습니다');
    const t = INQ_LOG_TARGETS[inquiryActiveTab];
    if (!t) return showToast('⚠️ 이 탭에는 수정 이력이 없습니다');
    t.render({ from, to }).catch(console.error);
}
// 대표 7/25(2차): 예외 품목(사전예약특가 등 단가표에 없는 상품)용 [품목 추가] 부활 — 이렇게 추가한 것만 삭제 가능
function setupBotProductsTab() {
    document.getElementById('btn-botprod-add-toggle').addEventListener('click', () => {
        const f = document.getElementById('botprod-add-form');
        f.style.display = f.style.display === 'none' ? 'flex' : 'none';
    });
    document.getElementById('btn-botprod-add').addEventListener('click', async () => {
        const name = document.getElementById('botprod-add-name').value.trim();
        if (!name) return akmAlert('품목명을 입력하세요');
        try {
            await api('/api/agent-office/bot-products', 'POST', { name, price: document.getElementById('botprod-add-price').value });
            document.getElementById('botprod-add-name').value = '';
            document.getElementById('botprod-add-price').value = '';
            showToast('✅ 품목 추가 완료', 'lime');
            renderBotProducts().catch(console.error);
        } catch (e) { akmAlert(e.message); }
    });
    // 지시 #76: LMS 이력 새로고침
    document.getElementById('btn-notify-log-refresh')?.addEventListener('click', () => renderNotifyLogs().catch(console.error));   // 지시 #176 통합 이력
    document.getElementById('notify-log-filter')?.addEventListener('change', () => renderNotifyLogs().catch(console.error));
    document.getElementById('notify-log-ch')?.addEventListener('change', () => renderNotifyLogs().catch(console.error));   // 지시 #405: 채널(플랫폼) 필터
    // 지시 #178: 조회 버튼 바인딩 (수정 이력 조회식 · 발송 이력 검색) — 8/4 누락분 복구
    document.getElementById('btn-inq-log-search')?.addEventListener('click', runInqLogSearch);
    document.getElementById('btn-inq-log-today')?.addEventListener('click', () => {
        const t = new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
        document.getElementById('inq-log-from').value = t; document.getElementById('inq-log-to').value = t; runInqLogSearch();
    });
    document.getElementById('btn-inq-log-week')?.addEventListener('click', () => {
        const now = Date.now() + 9 * 3600 * 1000;
        document.getElementById('inq-log-from').value = new Date(now - 6 * 86400000).toISOString().slice(0, 10);
        document.getElementById('inq-log-to').value = new Date(now).toISOString().slice(0, 10);
        runInqLogSearch();
    });
    document.getElementById('btn-notify-log-search')?.addEventListener('click', () => renderNotifyLogs().catch(console.error));
    // 지시 #179-3: 빠른 기간 버튼 — 날짜 구간 자동 채움 + 즉시 조회 (KST 기준·오늘 포함 N일)
    const notifyQuickRange = (days) => {
        const now = Date.now() + 9 * 3600 * 1000;
        const ymd = (t) => new Date(t).toISOString().slice(0, 10);
        const f = document.getElementById('notify-log-from'), t2 = document.getElementById('notify-log-to');
        if (!f || !t2) return;
        f.value = ymd(now - (days - 1) * 86400000);
        t2.value = ymd(now);
        renderNotifyLogs().catch(console.error);
    };
    document.getElementById('btn-notify-log-today')?.addEventListener('click', () => notifyQuickRange(1));
    document.getElementById('btn-notify-log-week')?.addEventListener('click', () => notifyQuickRange(7));
    document.getElementById('btn-notify-log-month')?.addEventListener('click', () => notifyQuickRange(30));
    document.getElementById('btn-notify-log-reset')?.addEventListener('click', () => {
        ['notify-log-from', 'notify-log-to', 'notify-log-q'].forEach(id => { const el = document.getElementById(id); if (el) el.value = ''; });
        const chEl = document.getElementById('notify-log-ch'); if (chEl) chEl.value = 'all';   // 지시 #405: 초기화 시 채널 필터도 전체로
        renderNotifyLogs().catch(console.error);
    });
    document.getElementById('notify-log-q')?.addEventListener('keydown', (e) => { if (e.key === 'Enter') renderNotifyLogs().catch(console.error); });
    // 지시 #178-1: 휴무일 등록/해제는 달력 클릭 위임으로 대체 — 구 [추가] 폼 바인딩 제거(마크업도 제거됨)
    // 지시 #68 C5: 시즌 오픈 대기 신청 등록
    document.getElementById('btn-season-wait-add')?.addEventListener('click', async () => {
        const item = document.getElementById('season-wait-item').value.trim();
        const contact = document.getElementById('season-wait-contact').value.trim();
        if (!item || !contact) return akmAlert('품목과 연락처를 입력하세요');
        try {
            await api('/api/agent-office/season-waitlist', 'POST', { item, contact, memo: document.getElementById('season-wait-memo').value });
            document.getElementById('season-wait-item').value = '';
            document.getElementById('season-wait-contact').value = '';
            document.getElementById('season-wait-memo').value = '';
            showToast('✅ 대기 신청 등록 완료', 'lime');
            renderSeasonWaitlist().catch(console.error);
        } catch (e) { akmAlert(e.message); }
    });
    // 지시 #108·#114: 시기별 상품 지식 구간 추가 (선택형 구간 + 월/일 픽커)
    document.getElementById('btn-sk-add')?.addEventListener('click', async () => {
        const item_key = document.getElementById('sk-item').value.trim();
        const phase = document.getElementById('sk-phase').value;   // #116: 보조 설명 제거
        const start_md = skMdSave(document.getElementById('sk-start').value);
        const end_md = skMdSave(document.getElementById('sk-end').value);
        const knowledge = document.getElementById('sk-knowledge').value.trim();
        if (!item_key || !start_md || !end_md || !knowledge) return akmAlert('품목·기간(월/일)·내용을 모두 입력하세요');
        if (!/^\d{2}-\d{2}$/.test(start_md) || !/^\d{2}-\d{2}$/.test(end_md)) return akmAlert('기간은 달력에서 선택하거나 05/01 형식으로 입력하세요');
        try {
            await api('/api/agent-office/season-knowledge', 'POST', { item_key, label: phase, start_md, end_md, knowledge });
            ['sk-item', 'sk-start', 'sk-end', 'sk-knowledge'].forEach(id => document.getElementById(id).value = '');
            showToast('✅ 시기 지식 등록 완료 — AI 답변에 반영됩니다', 'lime');
            renderSeasonKnowledge().catch(console.error);
        } catch (e) { akmAlert(e.message); }
    });
}
// --- 무응답 현황 탭 (톡톡봇 /unmatched 이관 2026-07-26, 조회 전용) ---
let unansRows = [];
let unansPendRows = [];   // 미매칭·무응답 (엑셀 다운로드 대상)
// 대표 7/27 2차 개편: 상품문의 라임 — "🤖 자동답변 / 📭 미매칭·무응답" 2칸 서브탭
let unansSubTab = 'auto';
window.switchUnansSub = function(name) {
    unansSubTab = name;
    document.getElementById('unans-sub-btn-auto').className = name === 'auto' ? 'settlement-tab active' : 'settlement-tab';
    document.getElementById('unans-sub-btn-skip').className = name === 'skip' ? 'settlement-tab active' : 'settlement-tab';
    renderUnansweredLogs().catch(console.error);
};
async function renderUnansweredLogs() {
    const period = document.getElementById('unans-period').value;
    const date = document.getElementById('unans-date').value.trim();
    const item = document.getElementById('unans-item').value;
    const q = document.getElementById('unans-q').value.trim();
    const params = new URLSearchParams();   // 보기 필터 없이 전체 조회 → 클라이언트에서 답변/무응답 분리
    if (item) params.set('item', item);
    if (q) params.set('q', q);
    if (date) params.set('date', date);
    else params.set('period', period);
    const d = await api('/api/agent-office/inquiry-messages?' + params.toString());
    if (inquiryActiveTab !== 'unanswered') return; // 늦게 온 응답이 다른 탭을 덮어쓰는 경합 방지
    const scenMap = await scenNoMap();   // 작업B: 시나리오 번호 링크용 (톡톡 로그도 동일 동선)
    unansRows = d.rows || [];

    const w = d.week || {};
    const total = w.total || 0, wAnswered = w.answered || 0, skipped = w.skipped || 0;
    const rate = total ? Math.round(wAnswered / total * 100) : 0;
    // 디자인 가이드: 브리핑 스트립(sch-brief) + 칩(sch-b-chip) 재사용 — 서브탭별 맞춤 칩 (대표 7/27 2차)
    let statsHtml = `<div class="sch-brief" style="margin-bottom:10px;">`;
    if (unansSubTab === 'skip') {
        statsHtml += `<span class="sch-b-chip">📭 7일 미매칭 <b>${skipped}건</b></span>`;
        if ((d.top_unmatched || []).length) {
            statsHtml += `<span style="color:var(--text-mid,#667085);">TOP: ` + d.top_unmatched.map(t => `${aoEsc(t.item)} ${t.n}건`).join(' · ') + `</span>`;
        }
    } else {
        statsHtml += `<span class="sch-b-chip">📊 7일 문의 <b>${total}건</b></span>`
            + `<span class="sch-b-chip">자동응답률 <b>${rate}%</b></span>`
            + `<span class="sch-b-chip">🤖 봇 답변 <b>${wAnswered}건</b></span>`;
    }
    statsHtml += `</div>`;
    document.getElementById('unans-stats').innerHTML = statsHtml;

    const itemSel = document.getElementById('unans-item');
    const curItem = itemSel.value;
    itemSel.innerHTML = '<option value="">전체 품목</option>' + (d.items || []).map(it => `<option value="${aoEsc(it)}">${aoEsc(it)}</option>`).join('');
    itemSel.value = curItem;

    // 2섹션 분리: ✅ 봇 답변(answered=true) / 📭 무응답·미매칭(answered=false — SKIP·쿨다운 등 태그 표시)
    // 대표 7/27 규격 정리: table-layout:fixed + 열 너비 고정 — 긴 품목명 세로 꺾임·직원답변 열 화면 밖 밀림 해소
    const fmtDtS = aoFmtDtShort;   /* #283: "08-08 13:23" 짧은 표기 */
    // #275(대표): 3채널(네이버톡톡·카카오채널·자사몰)이 한 표에 모이므로 **채널 열**로 출처 표시 — user_id 프리픽스로 판별
    //   디자인 가이드의 .pill 컴포넌트 계승(인디고 테마 — 자사몰=주색상 인디고, 카카오=옐로, 톡톡=그린)
    const chanCell = (uid, store) => {
        const u = String(uid || '');
        if (u.startsWith('kakao:')) return `<td class="cell-ch"><span class="pill pill-ch pill-ch-kakao">카카오채널</span></td>`;
        if (u.startsWith('mall:')) return `<td class="cell-ch"><span class="pill pill-ch pill-ch-mall">자사몰</span></td>`;
        if (store === 'biz') return `<td class="cell-ch"><span class="pill pill-ch pill-ch-biz">직영몰 톡톡</span></td>`;   /* #1198 같은 톡톡 계정 · 사업자몰 직영몰 상품에서 들어온 손님(봇이 talk_store 'biz') */
        return `<td class="cell-ch"><span class="pill pill-ch pill-ch-talk">네이버톡톡</span></td>`;
    };
    const answeredRows = unansRows.filter(r => r.answered);
    const pendRows = unansRows.filter(r => !r.answered);
    const scenCell = (r) => (scenLinksFromNames(r.scenario_name, scenMap, r.scenario_nos) || '<span class="text-muted">기록 없음</span>')
        + (r.response_source === 'price_direct' ? ' <span class="text-muted" style="font-size:11px;">(가격즉답)</span>' : '');
    // 품목: 한 줄 말줄임 (전체 이름은 마우스오버 툴팁)
    const itemCell = (v) => `<td style="overflow:hidden;"><div style="white-space:nowrap; overflow:hidden; text-overflow:ellipsis;" title="${aoEsc(v || '-')}">${aoEsc(v || '-')}</div></td>`;
    // 대표 7/28: 고정 열폭 합계가 min-width(680px)를 초과해 auto(답변) 열이 모바일에서 0px로 압착되던 버그 수정 — 재배분+min-width 상향
    // #275: 채널 열 신설(일시 다음) — 폭은 기존 합계를 유지하도록 재배분
    const ansCols = '<colgroup><col style="width:100px"><col style="width:92px"><col style="width:124px"><col style="width:24%"><col><col style="width:100px"><col style="width:116px"></colgroup>';
    const ansThead = '<thead><tr><th class="cell-dt">일시</th><th class="cell-ch">채널</th><th>상품</th><th>질문</th><th>답변</th><th>재료</th><th>직원 답변</th></tr></thead>'; // 대표 7/28: 상품문의 라임으로 열 이름 통일
    const ansBody = answeredRows.length ? answeredRows.map(r => `<tr>
            <td class="cell-dt">${fmtDtS(r.received_at)}</td>
            ${chanCell(r.user_id, r.talk_store)}
            ${itemCell(r.item)}
            <td style="overflow:hidden;">${qnaClipHtml(r.message || '')}</td>
            <td style="overflow:hidden;">${qnaClipHtml(r.bot_response || '')}</td>
            <td>${scenCell(r)}</td>
            <td style="overflow:hidden;">${r.staff_response ? qnaClipHtml(r.staff_response) : '-'}</td>
        </tr>`).join('') : `<tr class="empty-row"><td colspan="7">봇 답변 기록이 없습니다</td></tr>`;
    const pendCols = '<colgroup><col style="width:100px"><col style="width:92px"><col style="width:126px"><col><col style="width:128px"><col style="width:146px"></colgroup>';
    const pendThead = '<thead><tr><th class="cell-dt">일시</th><th class="cell-ch">채널</th><th>상품</th><th>질문</th><th>상태</th><th>직원 답변</th></tr></thead>'; // 대표 7/28: 상품문의 라임으로 열 이름 통일
    const pendBody = pendRows.length ? pendRows.map(r => `<tr>
            <td class="cell-dt">${fmtDtS(r.received_at)}</td>
            ${chanCell(r.user_id, r.talk_store)}
            ${itemCell(r.item)}
            <td style="overflow:hidden;">${qnaClipHtml(r.message || '')}</td>
            <td><span style="color:#c0392b; font-size:12px;">${aoEsc(r.bot_response || '[무응답]')}</span></td>
            <td style="overflow:hidden;">${r.staff_response ? qnaClipHtml(r.staff_response) : '-'}</td>
        </tr>`).join('') : `<tr class="empty-row"><td colspan="6">무응답 문의가 없습니다 🎉</td></tr>`;
    const tbl = (cols, thead, body) =>
        `<div class="table-scroll-wrapper"><table class="data-table" style="table-layout:fixed; width:100%; min-width:940px;">${cols}${thead}<tbody>${body}</tbody></table></div>`;
    // 서브탭별 단일 목록 (대표 7/27 2차 — 상품문의 라임) + 미매칭 엑셀 버튼은 미매칭 서브탭에서만
    unansPendRows = pendRows;
    const excelBtn = document.getElementById('btn-unans-excel');
    if (excelBtn) excelBtn.style.display = unansSubTab === 'skip' ? '' : 'none';
    document.getElementById('unans-list').innerHTML = unansSubTab === 'skip'
        ? `<h3 style="font-size:14px; margin:6px 0;">📭 미매칭·무응답 <b>${pendRows.length}건</b> <span class="text-muted" style="font-size:12px; font-weight:400;">(직원 확인 필요 — 자주 나오는 유형은 시나리오로 등록 · 우측 상단 [📥 미매칭 엑셀]로 다운로드)</span></h3>${tbl(pendCols, pendThead, pendBody)}`
        : `<h3 style="font-size:14px; margin:6px 0;">🤖 봇 답변 <b>${answeredRows.length}건</b> <span class="text-muted" style="font-size:12px; font-weight:400;">(재료 번호 클릭 → 시나리오 편집)</span></h3>${tbl(ansCols, ansThead, ansBody)}`;
}
function setupUnansweredTab() {
    document.getElementById('btn-unans-refresh').addEventListener('click', () => renderUnansweredLogs().catch(console.error));
    ['unans-period', 'unans-item'].forEach(id => {   // 대표 7/27 개편: 보기 필터 제거 (2섹션 상시)
        document.getElementById(id).addEventListener('change', () => renderUnansweredLogs().catch(console.error));
    });
    document.getElementById('unans-date').addEventListener('change', () => renderUnansweredLogs().catch(console.error));
    document.getElementById('unans-q').addEventListener('keydown', e => {
        if (e.key === 'Enter') renderUnansweredLogs().catch(console.error);
    });
    document.getElementById('btn-unans-excel').addEventListener('click', () => {
        // 대표 7/27 2차: 엑셀 = 미매칭·무응답 목록 다운로드 (미매칭 서브탭 전용 버튼)
        if (!unansPendRows.length) return akmAlert('내보낼 미매칭·무응답 데이터가 없습니다');
        const data = unansPendRows.map(r => ({
            '시각': new Date(r.received_at).toLocaleString('ko-KR'),
            '답변여부': r.answered ? '봇 답변' : '무응답',
            '품목': r.item || '-',
            '고객 메시지': r.message || '',
            '봇 응답': r.bot_response || '',
            '시나리오': r.scenario_name ? r.scenario_name + (r.response_source === 'price_direct' ? ' (가격즉답)' : '') : '-',
            '직원 답변': r.staff_response || '-',
        }));
        const wb = XLSX.utils.book_new();
        const ws = XLSX.utils.json_to_sheet(data, { header: ['시각', '답변여부', '품목', '고객 메시지', '봇 응답', '시나리오', '직원 답변'] });
        XLSX.utils.book_append_sheet(wb, ws, 'Sheet1');
        const today = new Date();
        const dateStr = today.getFullYear() + String(today.getMonth() + 1).padStart(2, '0') + String(today.getDate()).padStart(2, '0');
        XLSX.writeFile(wb, `무응답현황_${dateStr}.xlsx`);
    });
}
setupInquiryPage();
setupBotProductsTab();
setupUnansweredTab();

// === 게임 운영 설정 (데이터관리, 지시 #85 STEP3) — 확률·한도는 전부 DB, 코드 수정 없이 조정 ===
async function renderMallGameConfig() {
    const card = document.getElementById('mall-game-card');
    const el = document.getElementById('mall-game-config');
    if (!card || !el) return;
    const d = await api('/api/agent-office/mall-game-config');
    card.style.display = '';
    const c = d.config;
    // 지시 #184: percent가 정본(합계 100% 필수). 물 개수·쿠폰율도 같은 표에서 관리 — 코드 수정 없이 대표·직원이 조정.
    const inp = 'padding:5px; border:1px solid var(--border,#ccc); border-radius:8px;';
    const probRows = (c.probabilities || []).map((p, i) => `
        <tr>
            <td><input type="text" id="mg-label-${i}" value="${escapeHtml(p.label || '')}" style="width:170px; ${inp}"></td>
            <td><input type="number" id="mg-percent-${i}" value="${Number(p.percent) || 0}" min="0" max="100" step="0.1" oninput="mgSumPercent(${(c.probabilities || []).length})" style="width:80px; ${inp}"> <span class="text-muted">%</span></td>
            <td><input type="number" id="mg-points-${i}" value="${Number(p.points) || 0}" min="0" step="1" style="width:64px; ${inp}"></td>
            <td><input type="number" id="mg-coupon-${i}" value="${Number(p.coupon_rate) || 0}" min="0" max="100" step="1" style="width:64px; ${inp}"> <span class="text-muted">%</span></td>
            <td class="text-muted" style="font-size:12px;">${escapeHtml(p.key || '')}</td>
        </tr>`).join('');
    // #563(대표 10/6): 「업그레이드 이용권 — 주문 중량 → 상향 발송 중량」 표 제거 — 저장만 되고 어디서도 읽지 않던 값. upgrade_map 은 받아 둔 값(_mgConfigBase)을 그대로 다시 보낸다
    el.innerHTML = `
        <p class="text-muted" style="margin:0 0 8px;">자사몰 API 상태: <b>${d.mall_api === 'on' ? '🟢 가동' : '⚪ 준비 중 (MALL_API=off)'}</b> — 꺼져 있는 동안은 설정만 미리 준비됩니다. 아래 값은 <b>전부 화면에서 수정</b>되며 배포가 필요 없습니다.</p>
        <h3 style="font-size:14px; margin:12px 0 6px;">🎰 룰렛 확률 <span class="text-muted" style="font-weight:400; font-size:12px;">— 꽝 없음 · 합계가 100.0%가 아니면 저장되지 않습니다</span></h3>
        <div class="table-scroll-wrapper" style="max-width:640px;"><table class="data-table"><thead><tr><th>룰렛 칸</th><th>확률</th><th>물 개수</th><th>쿠폰 할인</th><th>키</th></tr></thead><tbody>${probRows}</tbody></table></div>
        <div id="mg-sum" style="margin:8px 0 4px; font-weight:700;"></div>
        <h3 style="font-size:14px; margin:14px 0 6px;">🌳 감귤나무 · 물 획득</h3>
        <div style="display:flex; gap:14px; flex-wrap:wrap; align-items:center;">
            <label>나무 목표 물 개수 <input type="number" id="mg-tree-goal" value="${Number(c.tree_goal_water) || 100}" min="1" step="1" style="width:80px; ${inp}"> <span class="text-muted" style="font-size:12px;">개 = 하우스귤 3kg 선물용 1박스</span></label>
            <label>구매 <input type="number" id="mg-water-krw" value="${Number(c.water_per_krw) || 10000}" min="1" step="1000" style="width:100px; ${inp}"> 원당 물 <input type="number" id="mg-water-unit" value="${Number(c.water_per_unit) || 1}" min="1" step="1" style="width:64px; ${inp}"> 개</label>
            <label>출석 물 <input type="number" id="mg-water-att" value="${Number(c.water_attendance) || 0}" min="0" step="1" style="width:64px; ${inp}"> 개/일</label>
            <label>출석 누적 상한 <input type="number" id="mg-att-cap" value="${Number(c.attendance_cap) || 0}" min="0" step="1" style="width:80px; ${inp}"> <span class="text-muted" style="font-size:12px;">0 = 상한 없음</span></label>
        </div>
        <h3 style="font-size:14px; margin:14px 0 6px;">🎟 참여권 · 쿠폰</h3>
        <div style="display:flex; gap:14px; flex-wrap:wrap; align-items:center;">
            <label>주문 1건당 룰렛 <input type="number" id="mg-spin-order" value="${Number(c.spin_per_order) || 0}" min="0" step="1" style="width:64px; ${inp}"> 회</label>
            <label>쿠폰 유효기간 <input type="number" id="mg-coupon-days" value="${Number(c.coupon_valid_days) || 30}" min="1" step="1" style="width:70px; ${inp}"> 일</label>
            <label>실물 보상 월 한도 <input type="number" id="mg-phys-limit" value="${Number(c.physical_monthly_limit) || 30}" min="0" step="1" style="width:70px; ${inp}"></label>
        </div>
        <div style="display:flex; gap:10px; margin-top:14px; align-items:center;">
            <button class="btn-primary btn-sm" onclick="saveMallGameConfig(${(c.probabilities || []).length})">저장</button>
            <button class="btn-sm btn-outline" onclick="resetMallGameConfig()">대표 확정값으로 복원</button>
        </div>
        <p class="text-muted" style="font-size:12px; margin-top:6px;">저장은 수정 이력(audit)에 남습니다 — 누가·언제·무엇을 바꿨는지 기록됩니다.</p>`;
    mgSumPercent((c.probabilities || []).length);
    window._mgConfigBase = c;   // 저장 시 미노출 필드(level_thresholds 등) 보존용
}
// 지시 #184-3: 확률 합계를 입력 즉시 표시 — 100%가 아니면 저장 버튼을 눌러도 서버가 막지만, 그 전에 화면에서 알려준다
window.mgSumPercent = function(n) {
    let sum10 = 0;
    for (let i = 0; i < n; i++) {
        const el = document.getElementById('mg-percent-' + i);
        if (el) sum10 += Math.round((Number(el.value) || 0) * 10);
    }
    const box = document.getElementById('mg-sum');
    if (!box) return sum10;
    const ok = sum10 === 1000;
    box.innerHTML = ok
        ? `<span style="color:var(--success,#12B76A);">합계 100.0% ✅</span>`
        : `<span style="color:var(--danger,#F04438);">합계 ${(sum10 / 10).toFixed(1)}% — 100.0%가 되어야 저장됩니다 (${sum10 > 1000 ? '초과' : '미달'} ${Math.abs(sum10 - 1000) / 10}%)</span>`;
    return sum10;
};
window.saveMallGameConfig = async function(n) {
    try {
        const base = window._mgConfigBase || {};
        if (window.mgSumPercent(n) !== 1000) { akmAlert('확률 합계가 100.0%가 아닙니다 — 값을 조정한 뒤 저장해주세요.'); return; }
        const num = (id, def) => { const el = document.getElementById(id); const v = Number(el && el.value); return Number.isFinite(v) ? v : def; };
        const probabilities = [];
        for (let i = 0; i < n; i++) {
            const src = (base.probabilities || [])[i] || {};
            const cr = num('mg-coupon-' + i, 0);
            probabilities.push({ key: src.key || ('k' + i), label: document.getElementById('mg-label-' + i).value.trim(),
                points: num('mg-points-' + i, 0), percent: num('mg-percent-' + i, 0),
                ...(cr > 0 ? { coupon_rate: cr } : {}) });
        }
        // #563: upgrade_map 은 화면에서 읽지 않는다 — base(받아 둔 설정)에 든 값이 ...base 로 그대로 다시 나간다(안 보내면 서버가 기본값으로 되돌린다)
        const config = { ...base, probabilities,
            tree_goal_water: num('mg-tree-goal', 100),
            water_per_krw: num('mg-water-krw', 10000),
            water_per_unit: num('mg-water-unit', 1),
            water_attendance: num('mg-water-att', 1),
            attendance_cap: num('mg-att-cap', 0),
            spin_per_order: num('mg-spin-order', 1),
            coupon_valid_days: num('mg-coupon-days', 30),
            daily_spin_limit: 1,   // QA D3: 구조상 1 고정 — 참여권은 주문 연동(spin_per_order)으로 운용
            physical_monthly_limit: num('mg-phys-limit', 30) };
        await api('/api/agent-office/mall-game-config', 'PUT', { config });
        showToast('✅ 게임 설정 저장 완료', 'lime');
        renderMallGameConfig().catch(console.error);   // QA D5: 성공 시에만 재렌더 — 실패 시 입력값 보존
    } catch (e) { akmAlert(e.message); }
};
window.resetMallGameConfig = async function() {
    if (!confirm('게임 설정을 대표 확정값(지시 #184)으로 복원할까요?')) return;
    try {
        await api('/api/agent-office/mall-game-config', 'PUT', { reset: true });
        showToast('✅ 기본값 복원 완료', 'lime');
        renderMallGameConfig().catch(console.error);
    } catch (e) { akmAlert(e.message); }
};

// === 자동수집 타이머 (데이터관리) — 설정은 전부 DB, 기본 OFF ===
// #404: 채널(네이버🛒/자사몰🏠/쿠팡🛍️)별 그룹 정렬(o) + 발송 상태는 하드코딩하지 않고 서버 channel_mode로 자동 표기
//   live:true = 네이버 전역 실발송(KAKAO_NOTIFY on) · ch = notify_channel_mode 게이트 채널 · hide = 은퇴 타이머(화면 숨김)
const NAVER_TIMER_LABELS_UI = {
    order:            { o: 1,  t: '🛒 네이버 · 신규 주문 알림 (대표 폰 보고)' },
    kakao_notify:     { o: 2,  t: '🛒 네이버 · 주문 안내 알림톡', live: true },
    lms_guide:        { o: 3,  t: '🛒 네이버 · 발송 안내 문자 (발송처리 감지)', live: true },
    claim:            { o: 4,  t: '🛒 네이버 · 반품·교환 알림' },
    inquiry:          { o: 5,  t: '🛒 네이버 · 고객문의 수집' },
    qna:              { o: 6,  t: '🛒 네이버 · 상품문의 수집·자동 게시' },
    settlement:       { o: 7,  t: '🛒 네이버 · 정산 수집 (하루 1회)' },
    product_snapshot: { o: 8,  t: '🛒 네이버 · 상품 스냅샷 일일 수집 (새벽 04:30)' },
    cafe24_notify:    { o: 10, t: '🏠 자사몰 · 주문 안내 알림톡', ch: 'c24' },
    cafe24_guide:     { o: 11, t: '🏠 자사몰 · 발송 안내 알림톡', ch: 'c24' },
    cafe24_sync:      { o: 12, t: '🏠 자사몰 · 가격·품절 동기화 (05:10 · 네이버 기준)' },
    coupang_notify:   { o: 20, t: '🛍️ 쿠팡 · 주문 안내 문자(LMS)', ch: 'cp' },
    coupang_guide:    { o: 21, t: '🛍️ 쿠팡 · 발송 안내 문자(LMS)', ch: 'cp' },
    coupon_expire_notify: { o: 30, t: '🎡 룰렛 · 쿠폰 만료 7일 전 안내 (하루 1회 10:00 · 사용 여부 갱신)', ch: 'coupon' },   // #467
    welcome_notify:   { o: 90, t: '👋 가입 환영 (은퇴)', hide: true },   // #401-d 이벤트형 전환 — 가입완료 페이지가 자동 처리
};
async function renderNaverTimers() {
    const d = await api('/api/agent-office/naver/auto-collect');
    const cm = d.channel_mode || {};
    const rows = (d.timers || [])
        .filter(t => !(NAVER_TIMER_LABELS_UI[t.key] || {}).hide)
        .slice().sort((a, b) => (((NAVER_TIMER_LABELS_UI[a.key] || {}).o) || 50) - (((NAVER_TIMER_LABELS_UI[b.key] || {}).o) || 50))
        .map(t => {
        const meta = NAVER_TIMER_LABELS_UI[t.key];
        let label = meta ? meta.t : t.key;
        if (meta && meta.live) label += ' — 🚀 실발송 가동 중';
        else if (meta && meta.ch) label += (cm[meta.ch] === 'live' ? ' — 🚀 실발송 가동 중' : ' — 🧪 검수중 (문면만 기록)');
        const cycle = t.key === 'settlement'
            ? `실행시각 <input type="text" id="naver-timer-time-${t.key}" value="${escapeHtml(t.run_at_time || '09:30')}" style="width:64px; padding:5px; border:1px solid var(--border,#ccc); border-radius:8px;">`
            : `주기(분) <input type="number" min="3" max="1440" id="naver-timer-min-${t.key}" value="${Number(t.interval_min) || 60}" style="width:70px; padding:5px; border:1px solid var(--border,#ccc); border-radius:8px;">`;
        const last = t.last_run_at ? akmDateTime(t.last_run_at) : '-';
        const st = !t.last_status ? '-' : (t.last_status === 'ok' ? '✅ 성공' : `❌ 실패`);
        const err = (t.last_status === 'fail' && t.last_error) ? `<div class="text-muted" style="font-size:11px; max-width:260px;">${escapeHtml(String(t.last_error).slice(0, 120))}</div>` : '';
        return `<tr>
            <td>${escapeHtml(label)}</td>
            <td style="white-space:nowrap;"><input type="checkbox" class="ui-switch" ${t.enabled ? 'checked' : ''} onchange="toggleNaverTimer('${t.key}', this.checked)">
                ${t.enabled
                    ? '<span class="pill pill-ok">🟢 작동중</span>'
                    : '<span class="pill pill-off">⏸ 꺼짐</span>'}</td>
            <td style="white-space:nowrap;">${cycle} <button class="btn-sm btn-outline" onclick="saveNaverTimer('${t.key}')">저장</button></td>
            <td style="white-space:nowrap;">${last}</td>
            <td>${st}${err}</td>
        </tr>`;
    }).join('');
    // 대표 7/26 작업5: 텔레그램 알림 종류별 ON/OFF (수집과 별개로 알림만 제어, 오류 알림은 항상 ON)
    //   + 문구 템플릿 편집 (시나리오 답변문구와 같은 방식 — DB 저장, {{변수}} 치환, 빈칸 저장 = 기본 문구 복원)
    let alertData = null;
    try { alertData = await api('/api/agent-office/naver/alert-settings'); } catch (_) { /* 실패 시 블록 생략 */ }
    const alerts = alertData && alertData.settings;
    // 대표 7/27 알림 개선: 문의 알림을 상황별 4종으로 재편 (답변완료 확인 / 직접 처리 필요 / 미처리 리마인더 / 아침 브리핑)
    const ALERT_LABELS = [['order', '신규주문'], ['claim', '반품·교환'], ['settlement', '정산'],
        ['autodone', '문의 답변완료(확인)'], ['staffneed', '직접 처리 필요'], ['reminder', '미처리 리마인더'], ['briefing', '아침 브리핑'],
        ['office', '에이전트 오피스 완료·질문'], // 대표 7/27: 지시 처리 알림(요원·마루 완료, 되묻기, 미소 생성) — 기본 OFF, 문구 편집 없음
        ['kakaosend', '알림톡 발송 결과'], // 지시 #68 C6: 기본 OFF — 발송 기능 가동 전까지 알림 없음
        ['ccbox', '지시함 알림']]; // 지시 #84: 기본 OFF — CS폰 공유 소음 방지 (긴급 🚨 똑똑확인요청은 이 스위치와 무관하게 발송), 문구 편집 없음
    const tplEditors = alerts ? ALERT_LABELS.filter(([k]) => k !== 'office' && k !== 'ccbox').map(([k, label]) => {   // ccbox도 문구 편집 없음 (지시 #84 — 폴러가 자체 문구 생성)
        const tpl = (alertData.templates && alertData.templates[k]) || '';
        const vars = ((alertData.variables && alertData.variables[k]) || []).map(v => `{{${v}}}`).join(' ');
        return `<details style="margin-top:6px;">
            <summary style="cursor:pointer; font-size:12px; color:var(--text-mid,#667085);">✏️ ${label} 문구 편집</summary>
            <div style="margin:6px 0 2px;">
                <textarea id="alert-tpl-${k}" rows="2" class="form-input" style="font-size:12px;">${aoEsc(tpl)}</textarea>
                <div class="text-muted" style="font-size:11px; margin:3px 0;">사용 가능 변수: ${aoEsc(vars)} — 발송 시 실제 값으로 치환됩니다</div>
                <button class="btn-sm btn-outline" onclick="saveAlertTemplate('${k}', false)">저장</button>
                <button class="btn-sm btn-outline" onclick="saveAlertTemplate('${k}', true)">기본 문구로 복원</button>
            </div>
        </details>`;
    }).join('') : '';
    const alertBlock = alerts ? `
        <div style="margin-top:12px; padding-top:10px; border-top:1px solid var(--border,#eee); font-size:13px;">
            <b>🔔 텔레그램 알림 설정</b> <span class="text-muted" style="font-size:12px;">수집이 켜져 있어도 알림만 끌 수 있습니다 (설정·문구는 DB 저장)</span>
            <div style="display:flex; gap:16px; flex-wrap:wrap; margin-top:6px;">
                ${ALERT_LABELS.map(([k, label]) =>
                    `<label style="white-space:nowrap; display:flex; align-items:center; gap:5px;"><input type="checkbox" class="ui-switch" ${alerts[k] ? 'checked' : ''} onchange="saveAlertSetting('${k}', this.checked)"> ${label}</label>`).join('')}
                <label style="white-space:nowrap; display:flex; align-items:center; gap:5px; opacity:.6;" title="안전상 항상 발송됩니다"><input type="checkbox" class="ui-switch" checked disabled> 오류 <span class="text-muted" style="font-size:11px;">(항상 ON — 문구 편집 대상 아님)</span></label>
            </div>
            ${tplEditors}
            ${alertData.quiet ? `
            <div style="margin-top:10px; padding-top:8px; border-top:1px dashed var(--border,#eee); font-size:12px; display:flex; gap:10px; flex-wrap:wrap; align-items:center;">
                <b>🌙 야간 조용</b>
                <input type="text" id="alert-q-start" value="${aoEsc(alertData.quiet.night_start)}" style="width:52px; padding:4px; border:1px solid var(--border,#ccc); border-radius:6px; text-align:center;"> ~
                <input type="text" id="alert-q-end" value="${aoEsc(alertData.quiet.night_end)}" style="width:52px; padding:4px; border:1px solid var(--border,#ccc); border-radius:6px; text-align:center;">
                <b>🌅 브리핑</b>
                <input type="text" id="alert-q-brief" value="${aoEsc(alertData.quiet.briefing_time)}" style="width:52px; padding:4px; border:1px solid var(--border,#ccc); border-radius:6px; text-align:center;">
                <b>⏰ 리마인더 간격(분)</b>
                <input type="number" id="alert-q-remind" value="${Number(alertData.quiet.reminder_min) || 120}" min="15" max="720" style="width:60px; padding:4px; border:1px solid var(--border,#ccc); border-radius:6px; text-align:center;">
                <button class="btn-sm btn-outline" onclick="saveAlertQuiet()">저장</button>
                <span class="text-muted" style="font-size:11px;">야간엔 ON인 알림 전체 조용 → 아침 브리핑으로 종합 (수집·자동답변은 계속 · 오류 알림은 항상 발송)</span>
            </div>` : ''}
        </div>` : '';
    // 대표 7/26 B: 자동 로그아웃 유휴 시간 (기본 3시간 — 이용 중이면 자동 연장)
    let idleH = null;
    try { idleH = (await api('/api/agent-office/session-idle')).hours; } catch (_) {}
    const idleBlock = idleH !== null ? `
        <div style="margin-top:10px; padding-top:8px; border-top:1px solid var(--border,#eee); font-size:13px;">
            <b>🔒 자동 로그아웃</b> <span class="text-muted" style="font-size:12px;">아무 이용 없이 이 시간이 지나면 자동 로그아웃 (이용 중이면 자동 연장)</span>
            <input type="number" id="session-idle-hours" value="${idleH}" min="0.5" max="24" step="0.5" class="form-input" style="width:70px; padding:5px 6px; text-align:center; font-size:13px; margin:0 4px;">시간
            <button class="btn-sm btn-outline" onclick="saveSessionIdle()">저장</button>
        </div>` : '';
    // 지시 #118: 상세 다시 불러오기 — 판매중 상품 상세 이미지 재수집 (스냅샷 저장까지·v5 프로토타입 즉시 반영 아님을 정직 표기)
    let detailInfo = null;
    try { detailInfo = await api('/api/agent-office/naver/detail-snapshot-info'); } catch (_) {}
    const detailBlock = `
        <div style="margin-top:10px; padding-top:8px; border-top:1px dashed var(--border,#eee); font-size:13px; display:flex; gap:10px; align-items:center; flex-wrap:wrap;">
            <button class="btn-sm btn-outline" id="btn-refresh-details" onclick="refreshProductDetails()">🔄 상세 다시 불러오기</button>
            <span id="detail-refresh-status" class="text-muted" style="font-size:12px;">${detailInfo && detailInfo.at ? `마지막 갱신: ${new Date(detailInfo.at).toLocaleString('ko-KR', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })} · ${detailInfo.count}종` : '아직 갱신 이력 없음'}</span>
            <span class="text-muted" style="font-size:11px;">네이버에서 상세페이지 수정 후 클릭 — 자사몰 반영은 실서비스 연동 후 자동 (현재는 스냅샷 저장까지)</span>
        </div>`;
    document.getElementById('naver-timer-list').innerHTML = `
        <table class="data-table"><thead><tr><th>수집</th><th>ON</th><th>주기/시각</th><th>마지막 수집</th><th>상태</th></tr></thead>
        <tbody>${rows}</tbody></table>` + detailBlock + alertBlock + idleBlock;
}
window.refreshProductDetails = async function() {
    const btn = document.getElementById('btn-refresh-details');
    const st = document.getElementById('detail-refresh-status');
    if (btn.disabled) return;   // 중복 클릭 방지
    btn.disabled = true;
    const orig = btn.textContent;
    btn.textContent = '⏳ 불러오는 중...';
    st.textContent = '판매중 상품 상세를 다시 수집하고 있습니다 (10~30초)';
    try {
        const r = await api('/api/agent-office/naver/refresh-details', 'POST', {});
        const hhmm = new Date(r.at).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' });
        st.textContent = `✅ 상세 갱신 완료 — ${r.count}종 · ${hhmm}`;
        showToast(`✅ 상세 갱신 완료 — ${r.count}종`, 'lime');
    } catch (e) {
        st.textContent = `❌ 갱신 실패 — ${e.message}`;   // #113 규약: 실패를 성공으로 표기 금지
        showToast('❌ 상세 갱신 실패: ' + e.message, 'error');
    } finally { btn.disabled = false; btn.textContent = orig; }
};
window.saveSessionIdle = async function() {
    const el = document.getElementById('session-idle-hours');
    const hours = parseFloat(el && el.value);
    if (!Number.isFinite(hours) || hours < 0.5 || hours > 24) { akmAlert('0.5~24시간 사이로 입력해주세요'); return; }
    try { await api('/api/agent-office/session-idle', 'PUT', { hours }); akmAlert(`자동 로그아웃을 ${hours}시간으로 저장했습니다`); }
    catch (e) { akmAlert(e.message); }
};
window.saveAlertQuiet = async function() {
    const v = (id) => (document.getElementById(id) || {}).value || '';
    const hhmm = /^([01]\d|2[0-3]):[0-5]\d$/;
    if (!hhmm.test(v('alert-q-start')) || !hhmm.test(v('alert-q-end')) || !hhmm.test(v('alert-q-brief'))) {
        return showToast('⚠️ 시각은 HH:MM 형식으로 입력해주세요 (예: 21:30)');
    }
    try {
        await api('/api/agent-office/naver/alert-settings', 'PUT', { quiet: {
            night_start: v('alert-q-start'), night_end: v('alert-q-end'),
            briefing_time: v('alert-q-brief'), reminder_min: parseInt(v('alert-q-remind')) || 120,
        } });
        showToast('✅ 야간·브리핑·리마인더 설정 저장 완료', 'lime');
    } catch (e) { akmAlert(e.message); }
    renderNaverTimers().catch(console.error);
};
window.saveAlertSetting = async function(key, enabled) {
    try { await api('/api/agent-office/naver/alert-settings', 'PUT', { [key]: enabled }); showToast('✅ 알림 설정이 저장되었습니다'); }
    catch (e) { akmAlert(e.message); }
    renderNaverTimers().catch(console.error);
};
window.saveAlertTemplate = async function(key, reset) {
    const el = document.getElementById('alert-tpl-' + key);
    const value = reset ? '' : (el ? el.value.trim() : '');
    if (!reset && !value) { akmAlert('문구가 비어 있습니다. 기본 문구로 되돌리려면 [기본 문구로 복원]을 눌러주세요.'); return; }
    try {
        await api('/api/agent-office/naver/alert-settings', 'PUT', { templates: { [key]: value } });
        akmAlert(reset ? '기본 문구로 복원했습니다' : '알림 문구를 저장했습니다');
    } catch (e) { akmAlert(e.message); }
    renderNaverTimers().catch(console.error);
};
window.toggleNaverTimer = async function(key, enabled) {
    try { await api('/api/agent-office/naver/auto-collect/' + key, 'PUT', { enabled }); showToast(enabled ? '✅ 켰습니다 — 자동 수집 시작' : '⏸ 껐습니다'); }
    catch (e) { akmAlert(e.message); }
    renderNaverTimers().catch(console.error);
};
window.saveNaverTimer = async function(key) {
    const body = {};
    const timeEl = document.getElementById('naver-timer-time-' + key);
    const minEl = document.getElementById('naver-timer-min-' + key);
    if (timeEl) body.run_at_time = timeEl.value.trim();
    if (minEl) body.interval_min = parseInt(minEl.value);
    try { await api('/api/agent-office/naver/auto-collect/' + key, 'PUT', body); showToast('✅ 저장되었습니다'); }
    catch (e) { akmAlert(e.message); }
    renderNaverTimers().catch(console.error);
};
function setupNaverTimerCard() {
    const on = document.getElementById('btn-naver-timer-all-on'), off = document.getElementById('btn-naver-timer-all-off');
    if (!on || !off) return;
    on.addEventListener('click', async () => {
        if (!confirm('타이머 4종을 전부 켤까요?')) return;
        try { await api('/api/agent-office/naver/auto-collect-all', 'PUT', { enabled: true }); } catch (e) { akmAlert(e.message); }
        renderNaverTimers().catch(console.error);
    });
    off.addEventListener('click', async () => {
        try { await api('/api/agent-office/naver/auto-collect-all', 'PUT', { enabled: false }); } catch (e) { akmAlert(e.message); }
        renderNaverTimers().catch(console.error);
    });
}
setupNaverTimerCard();

// ===== #473 폰으로 알림 받기 (웹 푸시) =====
// 앱을 안 켜도 폰 화면에 알림이 뜬다. 켜기는 사람이 한 번 눌러야 한다(브라우저 규칙).
// 아이폰은 홈 화면에 추가한 뒤에만 된다(iOS 규칙).
(function () {
    let cached = null;
    const el = id => document.getElementById(id);
    const b64 = s => { const pad = "=".repeat((4 - s.length % 4) % 4); const raw = atob((s + pad).replace(/-/g, "+").replace(/_/g, "/")); return Uint8Array.from([...raw].map(c => c.charCodeAt(0))); };
    const can = () => ("serviceWorker" in navigator) && ("PushManager" in window) && ("Notification" in window);

    function paint(state, note) {
        const box = el("noti-push"), btn = el("noti-push-btn"), txt = el("noti-push-text"), sub = el("noti-push-sub");
        if (!box) return;
        box.style.display = "block";
        btn.disabled = state === "busy" || state === "no";
        btn.classList.toggle("off", state === "on");
        txt.textContent = "폰으로 알림 받기";
        if (state === "on") { btn.textContent = "끄기"; sub.textContent = note || "이 기기로 알림이 옵니다. 시험해 보려면 끄지 말고 그대로 두세요."; }
        else if (state === "busy") { btn.textContent = "잠시만"; sub.textContent = note || ""; }
        else if (state === "no") { btn.textContent = "안 됨"; sub.textContent = note || "이 브라우저에서는 폰 알림을 쓸 수 없어요."; }
        else { btn.textContent = "켜기"; sub.textContent = note || "켜면 앱을 열지 않아도 폰 화면에 알림이 떠요."; }
    }

    async function sub() { try { const r = await navigator.serviceWorker.ready; return await r.pushManager.getSubscription(); } catch (e) { return null; } }

    window.akPushRefresh = async function () {
        if (!el("noti-push")) return;
        if (!can()) return paint("no", "이 브라우저는 폰 알림을 지원하지 않아요. 아이폰이면 홈 화면에 추가한 뒤 다시 열어 주세요.");
        if (Notification.permission === "denied") return paint("no", "폰 설정에서 이 사이트의 알림이 막혀 있어요. 브라우저 설정에서 허용으로 바꿔 주세요.");
        const s = await sub();
        paint(s ? "on" : "off", s && akmIsSmsApp() ? "이 기기로 문자 알림이 와요." : undefined);   // #1062-c 문자 앱 글
    };

    async function turnOn() {
        paint("busy", "켜는 중이에요");
        try {
            const perm = await Notification.requestPermission();
            if (perm !== "granted") return paint("off", "알림을 허용해 주셔야 폰으로 보낼 수 있어요.");
            const { key } = await api(akmIsSmsApp() ? "/api/push/key?label=sms-app" : "/api/push/key");   // #1062 문자 앱 = 자기 구독만 셈(워커2 계약)
            if (!key) return paint("off", "알림 열쇠를 받지 못했어요. 잠시 뒤 다시 눌러 주세요.");
            const reg = await navigator.serviceWorker.ready;
            let s = await reg.pushManager.getSubscription();
            if (!s) s = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(key) });
            await api("/api/push/subscribe", "POST", akmIsSmsApp() ? Object.assign(s.toJSON(), { label: 'sms-app' }) : s.toJSON());   // #1062 문자 앱 구독 = label 'sms-app'(서버가 문자 알림만 보냄 · 본 앱은 종전 그대로)
            if (akmIsSmsApp()) {   // #1062-c 문자 앱 = 시험 푸시(/api/push/test)는 문자 앱 구독을 건너뛰어 「보낼 기기가 없습니다」가 떴음 → 문자 앱 구독 수를 다시 읽어 글만 갱신(본 앱 기기로 시험 알림 안 보냄)
                let k2 = null; try { k2 = await api("/api/push/key?label=sms-app"); } catch (_) { /* 아래 글 */ }
                return paint("on", k2 && k2.subscribed ? "이 기기로 문자 알림이 와요." : "켰어요. 문자 알림 등록을 확인하지 못했어요 · 잠시 뒤 다시 열어 주세요.");
            }
            paint("on", "켰습니다. 시험 알림을 보냅니다.");
            const t = await api("/api/push/test", "POST", {});
            paint("on", t.message || "시험 알림을 보냈어요.");
        } catch (e) {
            paint("off", "켜지 못했어요: " + ((e && e.message) || "다시 눌러 주세요"));
        }
    }
    async function turnOff() {
        paint("busy", "끄는 중이에요");
        try {
            const s = await sub();
            if (s) { await api("/api/push/unsubscribe", "POST", { endpoint: s.endpoint }); await s.unsubscribe(); }
            else await api("/api/push/unsubscribe", "POST", akmIsSmsApp() ? { label: 'sms-app' } : {});   // #1062 문자 앱 끄기 = 문자 앱 구독만
            paint("off", "이 기기 알림을 껐어요.");
        } catch (e) { paint("on", "끄지 못했어요. 다시 눌러 주세요."); }
    }

    document.addEventListener("click", async e => {
        const btn = e.target.closest("#noti-push-btn");
        if (!btn || btn.disabled) return;
        e.stopPropagation();
        const on = btn.textContent.indexOf("끄기") === 0;
        if (on) await turnOff(); else await turnOn();
    });
})();

// ============================================================
//  #814 정산관리 › 「계산서 발행현황」 탭 — 세금계산서 목록(시작일~종료일 · 월 ‹ › = 그 달 1일~말일 지름길 · #816) · 거래처별 보기(시온·택배비(CJ)·효돈 · 묶음 3개 늘 보임) · 전체 기간 찾기 · [확인]/[보류]/[되돌리기](대표·경리) · [PDF 열기]
//  거래처 머리 = 「우리 정산 월 합계 · 계산서 합계 · 차이」 표시만(서버 값 그대로 · 자동 맞춤·합계 섞기 0). 서버 계약 = docs/814-api.md(워커2). 접두사 si
// ============================================================
(function () {
    const SI_API = {
        list: (from, to) => `/api/tax-invoices?from=${from}&to=${to}`,
        search: q => `/api/tax-invoices/search?q=${encodeURIComponent(q)}`,
        act: (id, a) => `/api/tax-invoices/${encodeURIComponent(id)}/${a}`,   // confirm | hold | reset
        pdf: id => `/api/tax-invoices/${encodeURIComponent(id)}/pdf`,
    };
    const GROUPS = [['sion', '시온(조천감귤농협)'], ['hyodon', '효돈농협유통'], ['cj', 'CJ대한통운(택배비)']];   // #816 대표: 기타 없음 · 서버 groups 순서와 같게
    const ST = { draft: ['초안', 'pill-wait'], confirmed: ['확인', 'si-pill-done'], hold: ['보류', 'pill-off'] };
    const KIND = { free: '면세', modify: '수정' };
    const S = { from: '', to: '', months: [], rows: [], groups: [], totals: {}, group: 'all', q: '', found: null, more: false, loading: false, err: '', inited: false, seq: 0, payForm: null, payDraft: { day: '', amt: '', memo: '' }, payOpen: {}, delArm: '', imp: null, impK: '' };   // #824 입금(관리자)
    const $ = id => document.getElementById(id);
    const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const won = n => (n == null || n === '' || isNaN(Number(n))) ? '—' : Number(n).toLocaleString('ko-KR');
    const kstYm = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 7);
    const kstDay = t => { const d = new Date(t); return isNaN(d) ? '' : new Date(d.getTime() + 9 * 3600e3).toISOString().slice(0, 10); };
    const ymShift = (ym, k) => { const [y, m] = ym.split('-').map(Number); return new Date(Date.UTC(y, m - 1 + k, 1)).toISOString().slice(0, 7); };
    const lastDay = ym => { const [y, m] = ym.split('-').map(Number); return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10); };
    const setMonth = ym => { S.from = ym + '-01'; S.to = lastDay(ym); };
    const wholeMonths = () => !!S.from && S.from.slice(8) === '01' && S.to === lastDay(S.to.slice(0, 7));   // 달 단위로 딱 떨어짐(정산 합계와 같은 기간)
    const wholeMonth = () => !!S.from && S.from.slice(8) === '01' && S.to === lastDay(S.from.slice(0, 7));   // 기간이 딱 한 달이면 「YYYY년 M월」
    const okDay = d => /^\d{4}-\d{2}-\d{2}$/.test(d || '');
    const md = d => d ? `${+String(d).slice(5, 7)}/${+String(d).slice(8, 10)}` : '';
    const ymd = (d, withY) => withY ? `${String(d).slice(0, 4)}/${md(d)}` : md(d);
    const label = k => (GROUPS.find(g => g[0] === k) || [k, '그 밖'])[1];
    const canEdit = () => !!(currentUser && currentUser.role === 'admin');   // 대표·경리(관리자 계정) — 서버도 adminOnly
    function shell() {
        const root = $('settlement-invoice'); if (!root || root.dataset.si) return;
        root.dataset.si = '1';
        root.innerHTML = `<div class="card si-head">
            <div class="si-top"><h2 id="si-title">계산서 발행현황</h2><div class="si-sum" id="si-sum"></div></div>
            <div class="si-range" role="group" aria-label="기간"><label class="si-rl"><span>시작일</span><input type="text" id="si-from" class="form-input akm-date si-date" readonly autocomplete="off" placeholder="시작일"></label><span class="si-tilde" aria-hidden="true">~</span><label class="si-rl"><span>종료일</span><input type="text" id="si-to" class="form-input akm-date si-date" readonly autocomplete="off" placeholder="종료일"></label><div class="si-ctl"><button type="button" class="btn-primary si-go" id="si-go" data-si="go">조회</button><div class="month-nav"><button type="button" class="btn-nav" data-si="prev" aria-label="이전 달">&lt;</button><button type="button" class="btn-nav" data-si="next" aria-label="다음 달">&gt;</button></div></div></div>
            <p class="si-range-err" id="si-range-err" role="alert" hidden>시작일이 종료일보다 늦어요 — 날짜를 다시 골라 주세요.</p>
            <div class="si-search-row"><svg class="si-qi" viewBox="0 0 20 20" aria-hidden="true" focusable="false"><circle cx="9" cy="9" r="6" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M13.5 13.5 17 17" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg><input type="search" id="si-q" class="si-q" placeholder="공급자 · 승인번호 · 금액 · 메모 찾기(전체 기간)" aria-label="계산서 찾기(전체 기간)" autocomplete="off"></div>
            <div class="si-chips" id="si-groups" role="group" aria-label="거래처"></div>
        </div><div id="si-body" aria-live="polite"></div><input type="file" id="si-xl" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" hidden>`;
        root.addEventListener('click', onClick);
        let tm = null;
        $('si-q').addEventListener('input', e => { S.q = e.target.value; clearTimeout(tm); tm = setTimeout(search, 300); });
        root.addEventListener('change', e => {   // akm-date 는 날짜를 고르면 change(bubbles)를 쏜다 → 바로 조회
            if (e.target.id === 'si-from' || e.target.id === 'si-to') query();
            else if (e.target.id === 'si-pd') { S.payDraft.day = e.target.value; if (S.payDup) dupOff(); }   // #824 입금일
            else if (e.target.id === 'si-xl' && e.target.files && e.target.files[0]) readImport(e.target.files[0]);
        });
        root.addEventListener('input', e => {   // #824 금액 = 숫자만 · 콤마
            if (e.target.id === 'si-pa') { const v = e.target.value.replace(/\D/g, '').replace(/^0+(?=\d)/, '').slice(0, 10) /* 10억 = 10자리까지(서버 상한) */; e.target.value = v ? Number(v).toLocaleString('ko-KR') : ''; S.payDraft.amt = e.target.value; }
            else if (e.target.id === 'si-pm') S.payDraft.memo = e.target.value;
            if (S.payDup && (e.target.id === 'si-pa' || e.target.id === 'si-pm')) dupOff();   // #829 값이 바뀌면 「같은 입금」 물음은 거둔다
        });
        root.addEventListener('keydown', e => {
            if (e.key === 'Enter' && !e.isComposing && (e.target.id === 'si-pa' || e.target.id === 'si-pm')) { e.preventDefault(); const sv = root.querySelector('[data-si="paysave"]'); if (sv) sv.click(); }
        });
    }
    function query() {   // 기간 칸 값으로 조회 — 달력 고를 때 · [조회] 단추(#817) 같은 길
        const f = $('si-from').value.trim(), t = $('si-to').value.trim();
        if (!okDay(f) || !okDay(t)) return;
        S.from = f; S.to = t;
        if (f > t) { S.seq++; S.loading = false; render(); return; }   // 빨간 한 줄만 · 조회 안 함(가는 중인 응답도 버림)
        load();
    }
    async function load() {
        const my = ++S.seq;
        S.loading = true; S.err = ''; render();
        try {
            const r = await api(SI_API.list(S.from, S.to));
            if (my !== S.seq) return;
            S.rows = Array.isArray(r.rows) ? r.rows : []; S.groups = Array.isArray(r.groups) ? r.groups : []; S.totals = r.totals || {}; S.months = Array.isArray(r.months) ? r.months : [];
        } catch (e) { if (my !== S.seq) return; S.rows = []; S.groups = []; S.months = []; S.totals = {}; S.err = e && e.message ? e.message : '불러오지 못했어요'; }
        S.loading = false; render();
    }
    async function search() {
        const q = S.q.trim();
        if (!q) { S.found = null; S.more = false; render(); return; }
        const my = ++S.seq;
        S.loading = true; render();
        try { const r = await api(SI_API.search(q)); if (my !== S.seq) return; S.found = Array.isArray(r.rows) ? r.rows : []; S.more = !!r.more; S.err = ''; }
        catch (e) { if (my !== S.seq) return; S.found = []; S.err = e && e.message ? e.message : '찾지 못했어요'; }
        S.loading = false; render();
    }
    const visible = () => (S.found || S.rows).filter(r => S.group === 'all' || r.supplier === S.group);
    function render() {
        const finding = S.found !== null, bad = !finding && S.from > S.to, month = wholeMonth();
        const [y, m] = S.from.split('-'), crossY = S.from.slice(0, 4) !== S.to.slice(0, 4);
        $('si-title').textContent = finding ? '계산서 찾기 · 전체 기간' : month ? `${y}년 ${+m}월 계산서` : `${ymd(S.from, crossY)} ~ ${ymd(S.to, crossY)} 계산서`;
        if ($('si-from').value !== S.from) $('si-from').value = S.from;
        if ($('si-to').value !== S.to) $('si-to').value = S.to;
        $('si-from').disabled = $('si-to').disabled = finding;
        $('si-range-err').hidden = !bad;
        $('si-go').disabled = S.loading || finding; $('si-go').textContent = S.loading ? '조회 중…' : '조회';
        const base = finding ? S.found : S.rows;
        const nSt = k => base.filter(x => (x.status || 'draft') === k).length, nChk = base.filter(x => x.read_status === 'check' || x.read_status === 'error').length;
        $('si-sum').innerHTML = S.loading || bad ? '' : finding ? `<span class="si-sp"><b>${base.length}</b>건${S.more ? ' (앞 200건만)' : ''}</span>`
            : `<span class="si-sp"><b>${S.totals.count != null ? S.totals.count : base.length}</b>건</span><span class="si-sp">발행 합계 <b>${won(S.totals.issued_total)}원</b></span>`
            + `<span class="si-sp ok">확인 <b>${nSt('confirmed')}</b></span><span class="si-sp wait">초안 <b>${nSt('draft')}</b></span>`
            + (nSt('hold') ? `<span class="si-sp">보류 <b>${nSt('hold')}</b></span>` : '') + (nChk ? `<span class="si-sp err">원본 확인 <b>${nChk}</b></span>` : '');
        document.querySelectorAll('#settlement-invoice .month-nav .btn-nav').forEach(b => { b.disabled = finding; });
        const cnt = g => base.filter(x => g === 'all' || x.supplier === g).length;
        $('si-groups').innerHTML = [['all', '전체'], ...GROUPS].map(([k, l]) => `<button type="button" class="si-chip si-c-${k}${S.group === k ? ' on' : ''}" data-si="group" data-v="${k}" aria-pressed="${S.group === k}">${k === 'all' ? '' : '<i class="si-dot" aria-hidden="true"></i>'}${esc(k === 'all' ? l : ((S.groups.find(g => g.supplier === k) || {}).label || l))} <b>${cnt(k)}</b></button>`).join('');
        const body = $('si-body');
        if (bad) { body.innerHTML = ''; return; }
        if (S.loading) { body.innerHTML = `<div class="card si-group"><div class="skel-line"></div><div class="skel-line"></div><div class="skel-line"></div></div>`; return; }
        if (S.err) { body.innerHTML = `<div class="card si-group"><p class="si-empty">계산서 목록을 불러오지 못했어요 — ${esc(S.err)} <button type="button" class="btn-outline si-btn" data-si="reload">다시 불러오기</button></p></div>`; return; }
        if (finding && !base.length) { body.innerHTML = `<div class="card si-group"><p class="si-empty">찾는 계산서가 없어요.</p></div>`; return; }
        const vis = visible();
        const keys = S.group === 'all' ? (S.groups.length && !finding ? S.groups.map(g => g.supplier) : GROUPS.map(g => g[0])) : [S.group];   // 서버 groups 순서 그대로
        const mList = esc((S.months.length ? S.months : [S.from.slice(0, 7), S.to.slice(0, 7)].filter((v, i, a) => a.indexOf(v) === i)).map(x => +x.slice(5, 7) + '월').join('·'));
        const monthNote = finding || wholeMonths() ? '' : `<p class="si-month-note">우리 정산 합계는 달 단위 — ${mList} 통째로 더한 값이에요.</p>`;   // 옛 서버(stats 없음)일 때만
        const boxN = n => Number(n).toLocaleString('ko-KR', { maximumFractionDigits: 1 });
        if (finding && S.group === 'all') vis.forEach(r => { if (!keys.includes(r.supplier)) keys.push(r.supplier); });   // 찾기에 3곳 밖 공급자가 나오면 그 묶음도
        const html = keys.map(k => {
            const rows = vis.filter(x => x.supplier === k), g = S.groups.find(x => x.supplier === k) || {};
            if (!rows.length && finding) return '';   // 기간 보기 = 3곳 늘 보임(0건이면 「아직 없음」 · 정산 합계는 그대로)
            const stat = (l, v, c, sub) => `<div class="si-stat${c ? ' ' + c : ''}"><span class="si-sl">${l}</span><span class="si-sv">${v}</span>${sub ? `<span class="si-ss">${sub}</span>` : ''}</div>`;
            const st = !finding && g.stats && typeof g.stats === 'object' ? g.stats : null;   // #823 새 머리 · 없으면(옛 서버) 종전 3칸
            let cmp = '', note = '', ttl = g.settle_basis || '', mrows = '';
            const boxDiff = (d, okv) => d === 0 ? '<span class="pill pill-ok si-match">일치</span>'   // 0 = 일치 · 허용 안(ok) = 회색 · 넘으면 호박
                : `<span class="${okv ? 'si-ahead' : 'si-diffv'}">${d > 0 ? '+' : '−'}${boxN(Math.abs(d))}박스</span>`;
            const okWord = (d, okv) => d === 0 ? '' : okv ? '대략 일치' : '확인 필요';
            if (finding) { /* 찾기 = 머리 숫자 없음 */ }
            else if (st && st.mode === 'paid') {   // #824 시온·효돈 = 입금 기준(엑셀 「미발행」 = 이월 + 입금 − 계산서)
                const un = Number(st.unissued) || 0, carry = Number(st.carry) || 0, up = Number(st.unpaid) || 0;
                const base = st.start_date ? `기준 ${md(st.start_date)}${st.start_date === '2026-03-29' ? '(법인)' : ''} · ${carry ? `이월 ${carry < 0 ? '−' : ''}${won(Math.abs(carry))}원 포함` : '이월 없음'}` : '';
                cmp = stat('누적 입금', won(st.cum_paid) + '원') + stat('누적 계산서', won(st.cum_invoice) + '원')
                    + stat('미발행 잔액', un === 0 ? '<span class="pill pill-ok si-match">일치</span>' : un > 0 ? `<span class="si-diffv">${won(un)}원</span>` : `<span class="si-ahead">${won(-un)}원</span>`, 'si-diff',
                        un === 0 ? '' : un > 0 ? '<b class="si-diffv">계산서 아직 안 옴</b>' : '입금보다 계산서 많음');
                ttl = '미발행 잔액 = 이월 + 누적 입금 − 누적 계산서';
                const upw = up > 0 ? '아직 안 보낸 돈' : up < 0 ? '입금이 정산보다 많음' : '정산과 입금 같음';
                note = `<p class="si-month-note si-paynote">${esc(base)}${base ? ' · ' : ''}우리 정산 ${won(st.cum_settle)}원 · 입금과 차 ${won(Math.abs(up))}원(${upw})</p>`;
                const pd = st.period && typeof st.period === 'object' && st.period.from && st.period.to ? st.period : null;
                if (pd) {   // #826 머리 = 조회 기간 입금 · 계산서 · 차 한 줄(누적·이월·정산 줄 없음) · 옛 서버(period 없음) = 위 종전 줄
                    const pdf = Number(pd.diff) || 0;
                    cmp = stat(`${md(pd.from)}~${md(pd.to)} 입금`, won(pd.paid) + '원', '', `${Number(pd.paid_count) || 0}건`) + stat('계산서', won(pd.invoice) + '원')
                        + stat('차', pdf === 0 ? '<span class="pill pill-ok si-match">일치</span>' : `<span class="${pdf > 0 ? 'si-diffv' : 'si-ahead'}">${pdf > 0 ? '+' : '−'}${won(Math.abs(pdf))}원</span>`, 'si-diff',
                            pdf === 0 ? '' : pdf > 0 ? '입금이 계산서보다 많음' : '계산서가 많음');
                    ttl = '차 = 조회 기간 입금 − 계산서'; note = '';
                }
                const mr = Array.isArray(st.month_rows) ? st.month_rows.filter(x => x && /^\d{4}-\d{2}$/.test(x.month || '')) : [];
                const sgn = d => `${d > 0 ? '+' : d < 0 ? '−' : ''}${won(Math.abs(d))}`;
                const judge = d => d === 0 ? '<span class="pill pill-ok si-match">일치</span>' : `<span class="${d > 0 ? 'si-diffv' : 'si-ahead'}">${sgn(d)}</span>`;   // 0 = 일치 · + 호박 · − 회색
                const hasBal = mr.some(x => x.balance != null);   // 월말 누적 잔액이 오면 판정 = 월말 잔액 · 달 차는 숫자만
                const preNote = pl => {   // #825 작성일 달 ≠ 갚은 달 계산서 = 「월말 선발행 n건 m원 = 다음 달 입금과 짝 맞춤(작성일 → 입금 · 첫 3건 · 외 k건)」
                    const a = Array.isArray(pl) ? pl.filter(x => x && x.issue_date && x.paid_on) : [];
                    if (!a.length) return '';
                    const late = a.every(x => String(x.paid_on) > String(x.issue_date)), sum = a.reduce((s, x) => s + (Number(x.amount) || 0), 0);
                    const ex = a.slice(0, 3).map(x => `작성일 ${md(x.issue_date)} → 입금 ${md(x.paid_on)}`).join(' · ') + (a.length > 3 ? ` 외 ${a.length - 3}건` : '');
                    return `<p class="si-month-note si-prenote">${late ? '월말 선발행' : '달 넘긴 계산서'} ${a.length}건 ${won(sum)}원 = ${late ? '다음 달' : '갚은 달'} 입금과 짝 맞춤(${esc(ex)})</p>`;
                };
                if (mr.length) mrows = `<p class="si-mrcap">달 전체 기준</p><ul class="si-mrows" aria-label="달마다 입금 · 계산서">${mr.map(x => `<li class="si-mr" data-m="${esc(x.month)}"><span class="si-mm">${+x.month.slice(5, 7)}월${(Number(x.pre_issued_cnt) || 0) > 0 ? `<span class="si-kind si-prek">선발행 ${Number(x.pre_issued_cnt)}</span>` : ''}</span><span class="si-mn">입금 <b>${won(x.paid)}</b></span><span class="si-mn">계산서 <b>${won(x.invoice)}</b></span>`
                    + (hasBal ? `<span class="si-mn">달 차 <b>${sgn(Number(x.diff) || 0)}</b></span><span class="si-md si-mbal"><span class="si-mn">월말 잔액</span> ${x.balance == null ? '—' : judge(Number(x.balance) || 0)}</span>`
                        : `<span class="si-md">${(Number(x.diff) || 0) === 0 ? judge(0) : `<span class="si-mn">차</span> ${judge(Number(x.diff))}`}</span>`) + '</li>').join('')}</ul>`
                    + preNote(st.pre_issued);   // #825 계산서는 갚은 입금의 달에 붙음 · 옮긴 계산서 안내 한 줄(옛 서버 = 없음)
                if (canEdit()) mrows += payHtml(k, st);
            }
            else if (st && st.mode === 'balance') {
                const bal = Number(st.balance) || 0, carry = Number(st.carry) || 0;
                const base = st.start_date ? `기준 ${md(st.start_date)}${st.start_date === '2026-03-29' ? '(법인)' : ''} · ${carry ? `이월 ${carry < 0 ? '−' : ''}${won(Math.abs(carry))}원 포함` : '이월 없음'}` : '';
                cmp = stat('누적 정산', won(st.cum_settle) + '원') + stat('누적 계산서', won(st.cum_invoice) + '원')
                    + stat('미발행 잔액', bal === 0 ? '<span class="pill pill-ok si-match">없음</span>' : bal > 0 ? `<span class="si-diffv">${won(bal)}원</span>` : `<span class="si-ahead">계산서 앞섬 ${won(-bal)}원</span>`, 'si-diff', esc(base));
                ttl = base;
            } else if (st && st.mode === 'boxes') {
                const d = Number(st.diff_boxes) || 0, okv = st.ok !== false;
                cmp = stat('우리 박스', boxN(st.our_boxes) + '박스') + stat('계산서 박스', boxN(st.invoice_boxes) + '박스') + stat('차이', boxDiff(d, okv), 'si-diff', okv ? okWord(d, okv) : '<b class="si-diffv">' + okWord(d, okv) + '</b>');
                ttl = `계산서 합계 ÷ ${won(st.unit)}원 = 박스${st.tolerance != null ? ` · ±${boxN(st.tolerance)}박스까지 대략 일치` : ''}`;
                note = `<p class="si-month-note">${won(st.unit)}원/박스${st.vat_included === false ? '' : ' · 부가세 포함'}</p>`;
                const mr = Array.isArray(st.month_rows) ? st.month_rows.filter(x => x && /^\d{4}-\d{2}$/.test(x.month || '')) : [];
                const whole = ym => S.from <= ym + '-01' && S.to >= lastDay(ym);   // 그 달을 통째로 보는 조회에서만 [대조 확인]
                const done = c => `<span class="si-cjok">✓ ${esc(c.by || '')} · ${esc(md(kstDay(c.at)))} 대조 확인</span>`;
                const chkHtml = (ym, c) => !canEdit() ? (c ? done(c) : '')
                    : c ? done(c) + `<button type="button" class="si-undo" data-si="cjcheck" data-v="${ym}" data-undo="1">되돌리기</button>`
                    : !whole(ym) ? '<span class="si-cjnote">월 단위에서 확인</span>'
                    : `<button type="button" class="btn-outline si-btn" data-si="cjcheck" data-v="${ym}">${+ym.slice(5, 7)}월 대조 확인</button>`;
                if (mr.length) mrows = `<p class="si-mrcap">달 전체 기준</p><ul class="si-mrows" aria-label="달마다 박스 대조">${mr.map(x => {
                    const dd = Number(x.diff_boxes) || 0, ok2 = x.ok !== false, none = Number(x.invoice_boxes) === 0 && !x.check, w = none ? '' : okWord(dd, ok2);   // 계산서 0 = 대조할 것 없음
                    return `<li class="si-mr" data-m="${esc(x.month)}"><span class="si-mm">${+x.month.slice(5, 7)}월</span><span class="si-mn">우리 <b>${boxN(x.our_boxes)}</b></span><span class="si-mn">계산서 <b>${boxN(x.invoice_boxes)}</b></span><span class="si-md">${none ? '—' : boxDiff(dd, ok2)}${w ? ` <span class="si-ss${ok2 ? '' : ' si-diffv'}">${w}</span>` : ''}</span><span class="si-mc">${none ? '<span class="si-cjnote">계산서 아직 없음</span>' : chkHtml(x.month, x.check)}</span></li>`;
                }).join('')}</ul>`;
            } else {
                cmp = stat(`우리 정산 ${month ? '월 ' : ''}합계`, g.settle_total == null ? '—' : won(g.settle_total) + '원') + stat('계산서 합계', won(g.issued_total) + '원')
                    + stat('차이', g.diff == null ? '—' : Number(g.diff) === 0 ? '<span class="pill pill-ok si-match">일치</span>' : `<span class="si-diffv">${g.diff > 0 ? '+' : '−'}${won(Math.abs(g.diff))}원</span>`, 'si-diff');
                note = monthNote;
            }
            const gchk = !finding && g.check_count ? `<span class="pill si-pill-chk si-gchk">원본 확인 ${g.check_count}건</span>` : '';
            return `<section class="card si-group si-g-${esc(k)}" aria-label="${esc(g.label || label(k))}"><div class="si-gh"><div class="si-gn"><h3><i class="si-dot" aria-hidden="true"></i>${esc(g.label || label(k))}</h3>${gchk}</div>${cmp ? `<div class="si-cmp"${ttl ? ` title="${esc(ttl)}"` : ''}>${cmp}</div>` : ''}</div>${cmp ? note + mrows : ''}
                ${rows.length ? `<div class="table-scroll-wrapper si-tw"><table class="data-table si-table"><thead><tr><th>공급자</th><th>작성일</th><th>승인번호</th><th class="num">공급가액</th><th class="num">세액</th><th class="num">합계</th><th>받은 날</th><th>상태</th><th>할 일</th></tr></thead><tbody>${rows.map(rowHtml).join('')}</tbody></table></div>` : `<p class="si-empty si-none-yet">${month ? '이 달' : '이 기간'} 계산서 아직 없음</p>`}</section>`;
        }).join('');
        body.innerHTML = html || `<div class="card si-group"><p class="si-empty">조건에 맞는 계산서가 없어요.</p></div>`;
    }
    // #829 입금 보내기 — 409 { dup:true } (같은 날 같은 금액 이미 있음)면 칸 안에서 되묻는다 · 옛 서버(dup 없음)·다른 오류 = 종전처럼 글만
    async function sendPay(b, k, body) {
        b.disabled = true;
        try {
            await api('/api/tax-invoices/payments', 'POST', body);
            showToast(`${k === 'hyodon' ? '효돈' : '시온'} ${md(body.paid_on)} 입금 ${won(body.amount)}원 넣음`, 'success');
            S.payForm = null; S.payDup = null; S.payDupBody = null; load();
        } catch (err) {
            b.disabled = false;
            if (err && err.status === 409 && err.body && err.body.dup === true && body.force !== true) { S.payDup = k; S.payDupBody = body; render(); const f = document.querySelector('#si-pdup [data-si="payforce"]'); if (f) f.focus(); return; }
            showToast(err && err.message || '저장하지 못했어요', 'error');   // 409(옛 서버 · 같은 입금) = 서버 글 그대로
        }
    }
    function dupOff() { S.payDup = null; S.payDupBody = null; const q = $('si-pdup'); if (q) q.remove(); const fb = $('si-payfb'); if (fb) fb.hidden = false; }
    function payHtml(k, st) {   // #824 관리자만 — [+ 입금] · [엑셀 올리기] · 기간 안 입금 목록([삭제] 두 번 누름)
        const pays = Array.isArray(st.payments) ? st.payments : [], open = !!S.payOpen[k], d = S.payDraft;
        const bar = `<div class="si-paybar"><button type="button" class="btn-outline si-btn" data-si="payadd" data-v="${k}" aria-expanded="${S.payForm === k}">+ 입금</button><button type="button" class="btn-outline si-btn" data-si="payxl" data-v="${k}">엑셀 올리기</button>`
            + (pays.length ? `<button type="button" class="si-undo" data-si="paylist" data-v="${k}" aria-expanded="${open}">입금 ${pays.length}건 ${open ? '접기' : '보기'}</button>` : '<span class="si-cjnote">이 기간 입금 기록 없음</span>') + '</div>';
        const form = S.payForm !== k ? '' : `<div class="si-payf" role="group" aria-label="입금 넣기"><label class="si-rl"><span>입금일</span><input type="text" id="si-pd" class="form-input akm-date si-date" readonly autocomplete="off" value="${esc(d.day)}"></label>`
            + `<label class="si-rl si-pamt"><span>금액(원)</span><input type="text" id="si-pa" class="form-input si-pin" inputmode="numeric" autocomplete="off" placeholder="0" value="${esc(d.amt)}"></label>`
            + `<label class="si-rl si-pmemo"><span>메모</span><input type="text" id="si-pm" class="form-input si-pin" maxlength="200" autocomplete="off" placeholder="선택" value="${esc(d.memo)}"></label>`
            + (S.payDup === k ? `<div class="si-pdup" id="si-pdup" role="alert"><p class="si-pdupt si-diffv">같은 날 같은 금액 입금이 이미 있습니다. 그래도 넣을까요?</p><div class="si-payfb"><button type="button" class="btn-primary si-btn" data-si="payforce" data-v="${k}">그래도 넣기</button><button type="button" class="btn-outline si-btn" data-si="paydupno">아니오</button></div></div>` : '')   // #829 서버 409 { dup } = 사람이 확인하고 다시 보냄
            + `<div class="si-payfb" id="si-payfb"${S.payDup === k ? ' hidden' : ''}><button type="button" class="btn-primary si-btn" data-si="paysave" data-v="${k}">저장</button><button type="button" class="btn-outline si-btn" data-si="paycancel">취소</button></div></div>`;
        const n = v => Array.isArray(v) ? v.length : (Number(v) || 0);
        let imp = '';
        if (S.imp && S.imp.k === k) {
            const r = S.imp.res || {}, nw = Array.isArray(r.new) ? r.new : [];
            const by = [['sion', '시온'], ['hyodon', '효돈']].map(([g, l]) => [l, nw.filter(x => x.supplier === g).length]).filter(x => x[1]).map(x => `${esc(x[0])} ${x[1]}`).join(' · ');
            imp = `<div class="si-imp" role="status"><p class="si-impt"><b>${esc(S.imp.name)}</b> 미리보기</p><p class="si-impn">새 줄 <b>${n(r.new)}</b> · 이미 있음 <b>${n(r.dup)}</b> · 기준일 앞 <b>${n(r.before_start)}</b> · 못 읽음 <b>${n(r.unreadable)}</b>${by ? ` <span class="si-cjnote">(${by})</span>` : ''}</p>`
                + `<div class="si-payfb"><button type="button" class="btn-primary si-btn" data-si="payimp"${n(r.new) ? '' : ' disabled'}>넣기</button><button type="button" class="btn-outline si-btn" data-si="payimpx">취소</button></div></div>`;
        }
        const list = !open || !pays.length ? '' : `<ul class="si-payl" aria-label="입금 목록">${pays.map(p => `<li class="si-pi" data-pid="${esc(p.id)}"><span class="si-mm">${esc(md(p.paid_on))}</span><span class="si-pv">${won(p.amount)}원</span><span class="si-kind">${p.source === 'excel' ? '엑셀' : '직접'}</span><span class="si-pmeta">${esc(p.memo || '')}${p.memo && p.by ? ' · ' : ''}${esc(p.by || '')}</span><button type="button" class="si-undo si-pdel${S.delArm === String(p.id) ? ' on' : ''}" data-si="paydel" data-v="${esc(p.id)}">${S.delArm === String(p.id) ? '<span class="si-diffv">정말 삭제</span>' : '삭제'}</button></li>`).join('')}</ul>`;
        return `<div class="si-pay">${bar}${form}${imp}${list}</div>`;
    }
    function readImport(file) {   // #824 엑셀 → base64 → dry 미리보기
        const k = S.impK || 'sion';
        if (!/\.xlsx$/i.test(file.name)) { showToast('.xlsx 파일만 올릴 수 있어요', 'error'); return; }
        if (file.size > 5 * 1024 * 1024) { showToast('파일이 너무 커요(5MB까지)', 'error'); return; }
        const fr = new FileReader();
        fr.onload = async () => {
            const data = String(fr.result).split(',')[1] || '';
            try { const res = await api('/api/tax-invoices/payments/import', 'POST', { data, dry: true }); S.imp = { k, name: file.name, data, res }; render(); }
            catch (err) { showToast('엑셀을 읽지 못했어요 — ' + (err && err.message || ''), 'error'); }
        };
        fr.onerror = () => showToast('파일을 읽지 못했어요', 'error');
        fr.readAsDataURL(file);
    }
    function rowHtml(r) {
        const [lab, cls] = ST[r.status] || ST.draft, ed = canEdit(), chk = r.read_status === 'check' || r.read_status === 'error';
        const acts = (ed && r.status !== 'confirmed' ? `<button type="button" class="btn-primary si-btn" data-si="act" data-v="confirm">확인</button>` : '')
            + (ed && r.status !== 'hold' ? `<button type="button" class="btn-outline si-btn" data-si="act" data-v="hold">보류</button>` : '')
            + (ed && r.status !== 'draft' ? `<button type="button" class="btn-outline si-btn si-btn-q" data-si="act" data-v="reset">되돌리기</button>` : '')
            + (r.has_pdf ? `<button type="button" class="btn-outline si-btn" data-si="pdf">PDF 열기</button>` : '');
        return `<tr data-id="${esc(r.id)}"${r.status === 'confirmed' ? ' class="si-done"' : ''}><td data-label="공급자" class="si-sup"><i class="si-dot" aria-hidden="true"></i>${esc(r.supplier_name || r.supplier_label || label(r.supplier))}${KIND[r.kind] ? ` <span class="si-kind">${KIND[r.kind]}</span>` : ''}${r.memo ? `<div class="si-memo">${esc(r.memo)}</div>` : ''}${chk && r.read_note ? `<div class="si-memo">${esc(r.read_note)}</div>` : ''}</td>
            <td data-label="작성일">${esc(r.issue_date ? String(r.issue_date).slice(0, 10) : '—')}</td><td data-label="승인번호" class="si-apv">${esc(r.approval_no || '—')}</td>
            <td data-label="공급가액" class="num">${won(r.supply_amount)}</td><td data-label="세액" class="num">${won(r.vat_amount)}</td><td data-label="합계" class="num si-tot">${won(r.total_amount)}</td>
            <td data-label="받은 날">${esc(r.mail_at ? kstDay(r.mail_at) : '—')}</td>
            <td data-label="상태" class="si-st"><span class="pill ${cls}">${r.status === 'confirmed' ? '✓ ' : ''}${lab}</span>${chk ? ` <span class="pill si-pill-chk" title="${esc(r.read_note || '숫자를 다 못 읽었어요 — PDF 원본을 확인해 주세요')}">원본 확인</span>` : ''}</td>
            <td data-label="할 일" class="si-act">${acts || '<span class="si-none">—</span>'}</td></tr>`;
    }
    async function onClick(e) {
        const b = e.target.closest('[data-si]'); if (!b) return;
        const k = b.dataset.si;
        if (k === 'prev' || k === 'next') { setMonth(ymShift((S.from || kstYm() + '-01').slice(0, 7), k === 'prev' ? -1 : 1)); load(); }   // 시작일의 달 기준 앞뒤 달 1일~말일
        else if (k === 'go') { if (!S.loading) query(); }
        else if (k === 'group') { S.group = b.dataset.v; render(); }
        else if (k === 'cjcheck') {   // #823 CJ 달 단위 대조 확인 / 되돌리기
            if (!canEdit() || !/^\d{4}-\d{2}$/.test(b.dataset.v || '')) return;
            const undo = !!b.dataset.undo; b.disabled = true;
            try {
                await api('/api/tax-invoices/check', 'POST', undo ? { supplier: 'cj', month: b.dataset.v, undo: true } : { supplier: 'cj', month: b.dataset.v });
                showToast(`CJ ${+b.dataset.v.slice(5, 7)}월 ${undo ? '대조 확인 되돌림' : '대조 확인'}`, 'success');
                load();
            } catch (err) { b.disabled = false; showToast('저장하지 못했어요 — ' + (err && err.message || ''), 'error'); }
        }
        else if (k === 'payadd') {   // #824 입금 넣기 칸 열고 닫기
            if (!canEdit()) return;
            S.payForm = S.payForm === b.dataset.v ? null : b.dataset.v; S.payDup = null;
            if (S.payForm) S.payDraft = { day: kstDay(Date.now()), amt: '', memo: '' };
            render(); const a = $('si-pa'); if (a) a.focus();
        }
        else if (k === 'paycancel') { S.payForm = null; S.payDup = null; render(); }
        else if (k === 'paylist') { S.payOpen[b.dataset.v] = !S.payOpen[b.dataset.v]; render(); }
        else if (k === 'paysave') {
            if (!canEdit()) return;
            const day = ($('si-pd') || {}).value || '', amount = Number(String(($('si-pa') || {}).value || '').replace(/\D/g, '')), memo = String(($('si-pm') || {}).value || '').trim();
            if (!okDay(day)) { showToast('입금일을 골라 주세요', 'error'); return; }
            if (!(amount > 0)) { showToast('금액을 넣어 주세요', 'error'); const a = $('si-pa'); if (a) a.focus(); return; }
            await sendPay(b, b.dataset.v, memo ? { supplier: b.dataset.v, paid_on: day, amount, memo } : { supplier: b.dataset.v, paid_on: day, amount });
        }
        else if (k === 'payforce') {   // #829 「그래도 넣기」 = 막혔던 그 몸통 그대로 + force
            if (!canEdit() || !S.payDupBody) return;
            await sendPay(b, b.dataset.v, Object.assign({}, S.payDupBody, { force: true }));
        }
        else if (k === 'paydupno') { S.payDup = null; S.payDupBody = null; render(); const a = $('si-pa'); if (a) a.focus(); }   // #829 아니오 = 넣지 않고 칸 그대로
        else if (k === 'paydel') {   // 한 번 = 「정말 삭제」 · 4초 안 한 번 더 = 삭제
            if (!canEdit()) return;
            const id = b.dataset.v;
            if (S.delArm !== id) { S.delArm = id; render(); clearTimeout(S.delTm); S.delTm = setTimeout(() => {   // 그 단추 글만 되돌림(통째 render 면 입금 칸에 치던 초점이 빠짐)
                if (S.delArm !== id) return; S.delArm = '';
                const x = document.querySelector(`#settlement-invoice .si-pdel[data-v="${CSS.escape(id)}"]`); if (x) { x.classList.remove('on'); x.textContent = '삭제'; }
            }, 4000); return; }
            S.delArm = ''; clearTimeout(S.delTm); b.disabled = true;
            try { await api('/api/tax-invoices/payments/' + encodeURIComponent(id), 'DELETE'); showToast('입금 기록을 지웠어요', 'success'); load(); }
            catch (err) { b.disabled = false; showToast('지우지 못했어요 — ' + (err && err.message || ''), 'error'); }
        }
        else if (k === 'payxl') { if (!canEdit()) return; S.impK = b.dataset.v; const x = $('si-xl'); x.value = ''; x.click(); }
        else if (k === 'payimpx') { S.imp = null; render(); }
        else if (k === 'payimp') {
            if (!canEdit() || !S.imp) return;
            b.disabled = true;
            try {
                const res = await api('/api/tax-invoices/payments/import', 'POST', { data: S.imp.data, dry: false });
                const nIns = res && res.inserted != null ? (Array.isArray(res.inserted) ? res.inserted.length : Number(res.inserted) || 0) : (Array.isArray(res && res.new) ? res.new.length : 0);
                showToast(`엑셀 입금 ${nIns}줄 넣음`, 'success'); S.imp = null; load();
            } catch (err) { b.disabled = false; showToast('넣지 못했어요 — ' + (err && err.message || ''), 'error'); }
        }
        else if (k === 'reload') { if (S.found !== null) search(); else load(); }
        else if (k === 'pdf') openPdf(b.closest('tr').dataset.id, b);
        else if (k === 'act') {
            const id = b.closest('tr').dataset.id, list = S.found || S.rows, r = list.find(x => String(x.id) === id); if (!r || !canEdit()) return;
            const a = b.dataset.v; let body = {};
            if (a === 'hold') { const memo = await akmPrompt('보류하는 이유를 적어 주세요(필수 · 500자까지)', r.memo || ''); if (memo == null) return; if (!String(memo).trim()) { showToast('보류는 이유가 있어야 해요', 'error'); return; } body = { memo: String(memo).trim().slice(0, 500) }; }
            b.disabled = true;
            try {
                const res = await api(SI_API.act(id, a), 'POST', body);
                if (res && res.row) Object.assign(r, res.row); else r.status = a === 'confirm' ? 'confirmed' : a === 'hold' ? 'hold' : 'draft';
                showToast(`${r.supplier_name || label(r.supplier)} 계산서 「${(ST[r.status] || ST.draft)[0]}」`, 'success');
                if (S.found === null) load(); else render();   // 달 보기는 합계(발행 합계·차이)를 서버에서 다시
            } catch (err) { b.disabled = false; showToast('바꾸지 못했어요 — ' + (err && err.message || ''), 'error'); }
        }
    }
    async function openPdf(id, btn) {
        const w = window.open('', '_blank');   // 팝업 막힘 피하기 — 누른 순간 창부터 열고 파일이 오면 채움
        try {
            btn.disabled = true;
            const res = await fetch(SI_API.pdf(id), { headers: { Authorization: 'Bearer ' + localStorage.getItem('jwt_token') } });
            if (!res.ok) throw new Error(res.status === 404 ? 'PDF 가 없어요' : '파일을 열지 못했어요(' + res.status + ')');
            const url = URL.createObjectURL(new Blob([await res.blob()], { type: 'application/pdf' }));
            if (w) w.location.href = url; else window.open(url, '_blank');
            setTimeout(() => URL.revokeObjectURL(url), 60000);
        } catch (e) { if (w) w.close(); showToast(e.message, 'error'); }
        finally { btn.disabled = false; }
    }
    window.siOpen = function () { shell(); if (!S.inited) { S.inited = true; setMonth(kstYm()); load(); } };
    window._siState = S;   // 검증용
})();
