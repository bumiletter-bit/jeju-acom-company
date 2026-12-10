// #498(대표 GO 10/2) 창구 빠르게 — 대기 프로그램(launcher.js)이 쓰는 순수 함수 모음(AI 호출·DB 접근 없음 → 단독 검증 가능)
//   ① route()         지시를 보고 길을 고른다: AI 없이 바로(중간발주) / 빠른 모델(Sonnet) / 종전 모델(Opus)
//   ② streamWatcher() claude -p --output-format stream-json 의 줄을 읽어 「지금 하는 일」·답변 미리 보기를 뽑는다
//   되돌리기: agent_office_config 'desk_fast' = {"off":true} → 전부 종전 방식(10초 확인·Opus·끝나야 보임)
//   낱개로 끄기: {"route":false} 처럼 항목만 false (poll·stream·prefetch·route·direct·lean·warm)
//   #598(대표 10/9): memo_reuse = 최종발주 메모 읽기에서 앞서 판정한 같은 메모는 다시 묻지 않기 · plan = 되묻기에 실어 둔 명령을 「[이대로 진행]」 답에 AI 없이 실행
//   #580(대표 10/8): inline = 최종발주 규칙 문서·자료를 지시문에 미리 넣기 · settlepar = 같은 사람의 정산 이미지 여러 장을 동시에
//   #1334(대표 12/1 「총괄 창과 대화하는 느낌」): thread = 같은 탭은 한 대화로 이어 감 · livetext = 본문 글도 쓰는 대로 보이기 · owner_opus = 대표 지시는 Opus 고정
//     🔴 이 셋은 thread_users 에 든 계정만(예 {"thread_users":[1]} · "all" = 전 계정 · 없음 = 꺼짐) · no_timeout = 총 시간 제한 없음 + 움직임 표시(전 계정) · quiet_min = 이 분 동안 움직임이 없으면 화면에 표시만(기본 20 · 저절로 끄지 않음)
//     model_pick = 대표 요금제 계정이 화면에서 고른 모델(설정 desk_model {계정 id: 'opus'|'fable'})을 씀 · 안 골랐으면 Opus(조회도)
const DEFAULTS = { off: false, poll: true, stream: true, prefetch: true, route: true, direct: true, lean: true, warm: true, inline: true, settlepar: true, memo_reuse: true, plan: true, thread: true, livetext: true, ctx1m: true, no_timeout: true, owner_opus: true, model_pick: true };
const KEYS = ['ctx1m', 'poll', 'stream', 'prefetch', 'route', 'direct', 'lean', 'warm', 'inline', 'settlepar', 'memo_reuse', 'plan', 'thread', 'livetext', 'no_timeout', 'owner_opus', 'model_pick'];
const QUIET_MIN = 20;   // 도구 하나(자사몰 반영 등)가 10분 넘게 조용할 수 있어 20분
const FABLE = 'claude-fable-5-2';
// #1408 문맥 창 100만 못 박기 — CLI 가 서버 쪽 기능 설정을 못 받은 채 뜨면 Fable 창이 20만으로 잡혀 자동 요약이 연달아 돈다(나스 실측 12/10 · 2.1.312)
//   공식 길 = 모델 이름 꼬리 [1m] · 대표 요금제 실행(keyed 아님)의 Fable·Opus 만 · 콘솔 키·다른 모델은 그대로 · 끄기 = desk_fast {"ctx1m":false}
//   비교·기록·탭 표에 쓰는 모델 이름(rt.model·FABLE)은 그대로 두고, claude 에 넘기는 인자에만 붙인다
const CTX_1M = 1000000;
const cliModel = (model, on, keyed) => { if (!on || keyed || typeof model !== 'string' || model.endsWith('[1m]')) return model; if (model === FABLE) return FABLE + '[1m]'; if (model === 'opus') return 'opus[1m]'; return model; };   /* 콘솔 키(keyed)로는 꼬리가 절대 안 나감 */
// 결과 줄(result.modelUsage)에서 가장 작은 문맥 창 — 여러 모델이 섞이면 작은 쪽
const usageWindow = mu => { if (!mu || typeof mu !== 'object') return null; let m = null; for (const v of Object.values(mu)) { const n = v && Number(v.contextWindow); if (n > 0 && (m == null || n < m)) m = n; } return m; };
// 로그 한 줄(없으면 null) — 요약이 돌았거나, 100만을 못 박았는데도 창이 100만 미만일 때만
const ctxNote = (info, want1m) => { const w = info && Number(info.ctx_window) || 0, k = info && Number(info.compacts) || 0; return k > 0 || (want1m && w > 0 && w < CTX_1M) ? `문맥 창 ${w || '모름'} · 요약 ${k}번` : null; };
// 고른 값 → 쓸 모델(안 골랐으면 Opus = 화면에 보이는 글과 같게) · 다시 시도는 Opus 로
const pickModel = (cfg, uid, retry) => { const v = cfg && typeof cfg === 'object' ? cfg[String(uid)] : null; return v === 'fable' && !retry ? FABLE : 'opus'; };
// Fable 을 못 쓰는 오류(모델 거절·한도·과부하)인가 — 도구를 한 번도 안 쓴 실행만(이미 한 일을 두 번 하지 않게)
const modelFail = i => !!(i && i.is_error && !i.tools && !i.no_session && ([400, 403, 404, 429, 500, 503, 529].includes(Number(i.api_status)) || /selected model|access to it|usage limit|limit reached|overloaded/i.test(i.result_text || '')));
// 이 계정에 탭 대화·본문 글·Opus 고정을 켰나
const threadOn = (f, uid) => !!f && (f.thread_users === 'all' || (Array.isArray(f.thread_users) && uid != null && f.thread_users.includes(Number(uid))));
function settings(cfg) {
    const c = cfg && typeof cfg === 'object' ? cfg : {};
    if (c.off === true) return { off: true, ctx1m: false, poll: false, stream: false, prefetch: false, route: false, direct: false, lean: false, warm: false, inline: false, settlepar: false, memo_reuse: false, plan: false, thread: false, livetext: false, no_timeout: false, owner_opus: false, model_pick: false };
    const o = Object.assign({}, DEFAULTS);
    for (const k of KEYS) if (c[k] === false) o[k] = false;
    o.quiet_min = Number.isFinite(c.quiet_min) && c.quiet_min >= 1 && c.quiet_min <= 600 ? c.quiet_min : QUIET_MIN;
    o.thread_users = c.thread_users === 'all' ? 'all' : Array.isArray(c.thread_users) ? c.thread_users.map(Number).filter(n => n > 0) : [];
    if (['low', 'medium', 'high', 'xhigh'].includes(c.effort)) o.effort = c.effort;   // 생각 깊이를 따로 줄 때만(없으면 창구 기본값)
    // #1378 slim = 큰 탭이 쉬면 쪽지로 갈아타기 · 칸이 없으면 꺼짐(종전 그대로) · off 면 위에서 이미 다 꺼짐
    o.slim = c.slim === true;
    o.slim_ctx = Number.isFinite(c.slim_ctx) && c.slim_ctx >= 50000 && c.slim_ctx <= 1000000 ? c.slim_ctx : SLIM.ctx;
    o.slim_idle_sec = Number.isFinite(c.slim_idle_sec) && c.slim_idle_sec >= 60 && c.slim_idle_sec <= SLIM.warmMaxSec - 20 ? c.slim_idle_sec : SLIM.idleSec;
    o.slim_gap_sec = Number.isFinite(c.slim_gap_sec) && c.slim_gap_sec >= 300 && c.slim_gap_sec <= 86400 ? c.slim_gap_sec : SLIM.gapSec;
    return o;
}

// ── #1378(대표 12/4 「2번으로 고쳐」) 길어지고 쉰 채팅은 쪽지로 가볍게 잇기 ─────────────────────
//   원인(실측) = 5분 넘게 쉬면 임시 저장(5분)이 풀려 --resume 이 대화 전체(43~53만 토큰)를 다시 써서 한 줄 지시도 $2.3~2.9.
//   길: 실행이 끝나고 slim_idle_sec(4분) 동안 그 탭에 지시가 없으면, 임시 저장이 살아 있을 때 옛 세션 갈래(--fork-session)에게 「채팅 기억 쪽지」를 쓰게 한다.
//       그 뒤 slim_gap_sec(5분) 넘게 쉬고 지시가 오면 쪽지 + 직전 답으로 새 세션을 연다 · 5분 안이면 종전대로 --resume.
//   대상 = 콘솔 키로 도는 실행(직원)만 · 대표 요금제(키 없이)는 안 함 · 쪽지가 없거나 깨졌으면 종전 --resume(회귀 없음).
const SLIM = { ctx: 300000, idleSec: 240, gapSec: 300, warmMaxSec: 290 };   // warmMaxSec = 임시 저장 5분 안전선(이보다 늦게 깨면 쪽지 실행 안 함 = 캐시가 풀려 제값)
const NOTE_HEADS = ['## 1. 확정 규칙', '## 2. 확정 문구', '## 3. 반려된 안', '## 4. 결과물', '## 5. 진행 상태'];
// 쪽지를 만들어 둘 탭인가(실행이 끝난 직후 · 타이머를 걸지 정함) — ent = 방금 저장한 탭 기록
const slimNoteDue = (f, ent, keyed) => !!(f && f.slim && !f.off && keyed && ent && ent.sid && Number(ent.ctx) >= f.slim_ctx);
// 타이머가 깼을 때 지금 쪽지를 써도 되나 — 캐시가 살아 있고(끝난 뒤 warmMaxSec 안) 그 사이 새 실행이 없을 때만
const slimNoteNow = (f, ent, sid, now) => !!(slimNoteDue(f, ent, !!(ent && ent.keyed)) && ent.sid === sid && Number.isFinite(Date.parse(ent.end)) && now - Date.parse(ent.end) <= SLIM.warmMaxSec * 1000);
// 쪽지 글이 쓸 만한가 — 다섯 칸 머리가 다 있고 길이가 맞을 때만(아니면 쪽지 없음 = 종전 --resume)
function noteCheck(t) {
    const s = String(t || '').trim();
    if (s.length < 150 || s.length > 30000) return false;
    return NOTE_HEADS.every(h => s.includes(h));
}
// 지시가 왔을 때 길 고르기 → 'note'(쪽지로 새 세션) | 'resume'(종전)
function slimPlan(f, ent, opt) {
    const o = opt || {};
    if (!f || !f.slim || f.off || !ent || !ent.sid) return 'resume';
    if (!(o.keyed || o.force)) return 'resume';
    if (!(Number(ent.ctx) >= f.slim_ctx)) return 'resume';
    if (ent.noteFor !== ent.sid || !noteCheck(o.noteText)) return 'resume';
    const end = Date.parse(ent.end), na = Date.parse(ent.noteAt);
    const last = Number.isFinite(na) ? Math.max(end, na) : end;   // 쪽지 실행도 임시 저장 수명을 다시 늘린다 → 둘 중 늦은 때부터 잼
    if (!Number.isFinite(last) || (o.now || Date.now()) - last < f.slim_gap_sec * 1000) return 'resume';   // 5분 안 = 임시 저장이 살아 있어 이어 쓰는 게 싸다
    return 'note';
}
// 결과 줄(result.usage)에서 지금 문맥 크기 — 마지막 요청이 읽은(캐시 읽기 + 새로 쓰기 + 새 입력) 토큰
function usageCtx(u) {
    if (!u || typeof u !== 'object') return null;
    const it = Array.isArray(u.iterations) && u.iterations.length ? u.iterations[u.iterations.length - 1] : null;
    const src = it || u;
    const n = (Number(src.cache_read_input_tokens) || 0) + (Number(src.cache_creation_input_tokens) || 0) + (Number(src.input_tokens) || 0);
    return n > 0 ? n : null;
}
// 옛 세션 갈래에게 주는 쪽지 지시문(지시 처리 아님 · 아무것도 바꾸지 않음)
function notePrompt() {
    return `[채팅 기억 쪽지 — 지시 처리 아님] 이 대화는 곧 새 대화로 옮겨 이어집니다. 새 대화는 이 쪽지와 바로 앞 지시·답만 보고 일을 이어 가야 합니다.\n`
        + `지금까지의 대화를 보고 아래 다섯 칸으로 쪽지를 써서 답 글로만 내세요. 도구를 쓰지 말고, 파일·DB·화면을 바꾸지 말고, respond.js 도 부르지 마세요.\n`
        + NOTE_HEADS.map((h, i) => h + ['  (글꼴·색·크기·캐릭터·차림·말투·형식처럼 사람이 정했거나 고정하라고 한 규칙 · 사람이 쓴 말 그대로)', '  (확정되어 쓰기로 한 문구 원문 그대로 · 고치는 중인 마지막 판도)', '  (사람이 반려하거나 「이건 아니다」 한 안과 그 까닭)', '  (만든 그림·영상·문서·파일마다 한 줄: 무엇인지 · 경로·파일 이름(.scratch<번호> 폴더 · /share-ao · 답에 붙인 첨부 이름) · 몇 번째 시안인지)', '  (지금 어디까지 했는지 · 사람이 다음에 시킬 것으로 보이는 일 · 아직 답을 기다리는 질문)'][i]).join('\n') + '\n'
        + `규칙: 짐작으로 채우지 말 것(대화에 없으면 그 칸에 「없음」) · 손님 이름·전화번호·주문번호는 일에 꼭 필요한 것만 · 결과물은 반드시 경로·파일 이름으로 · 비밀값은 적지 않음 · 다섯 칸 머리 줄(## 1. … ## 5.)은 그대로 둠.`;
}
// 쪽지로 새 세션을 열 때 지시 앞에 붙이는 안내
function slimIntro(noteText, oldPath, prevId) {
    return `이 지시는 오래 이어 온 채팅의 다음 지시입니다(앞 지시 #${prevId}). 앞 대화가 길어 새 대화로 옮겼고, 앞 내용은 아래 「채팅 기억 쪽지」에 정리돼 있습니다 — 쪽지의 확정 규칙·확정 문구·반려된 안을 그대로 따르고, 결과물은 적힌 경로에서 다시 열어 이어서 고칩니다.\n`
        + (oldPath ? `쪽지에 없는 앞 내용이 꼭 필요하면 옛 대화 기록 파일 ${oldPath} 을 Grep 으로 필요한 줄만 찾아 읽으세요(통째로 읽지 말 것).\n` : '')
        + `권한(from_role)은 이번 지시에 적힌 것만 따르고, 재고·주문·가격처럼 바뀔 수 있는 값은 다시 조회합니다.\n<채팅 기억 쪽지>\n${String(noteText).trim()}\n</채팅 기억 쪽지>\n`;
}

// ── ① 길 고르기 ─────────────────────────────────────────────────────────────
//   대표 방침(10/2): 회사프로그램 틀 안의 단순 일(정산 이미지·조회) = Sonnet · 영상·시나리오·추천 문구·아이디어 = Opus.
//   총괄 보탬: 값을 바꾸는 일(쿠폰·가격·발송·등록·수정)과 이어서 지시는 Opus · 헷갈리면 Opus(안전한 쪽).
const DIRECT_QTY = /^(\[검증469\]\s*)?(\[바로\]\s*)?중간\s*발주\s*(수량|집계|표|이미지|현황)?\s*(좀\s*)?(해\s*줘|뽑아\s*줘|줘|부탁|부탁해|부탁해요|부탁합니다|확인|확인해\s*줘|알려\s*줘|보여\s*줘|해\s*주세요|뽑아\s*주세요)?[\s.!~요]*$/;
const OPUS_WORDS = /문구|카피|시나리오|추천|아이디어|영상|릴스|그림|이미지\s*(만들|생성|제작)|배너|썸네일|쿠폰|초안|작성|보고서|수정|고쳐|고치|바꿔|바꾸|변경|등록|추가|삭제|지워|발송\s*(해|할|예정|하)|보내|인상|인하|분석|원인|왜|비교|기획|이벤트|힉스|톡톡|문자|답변|응대|정리해|만들어|써\s*줘|제안|검토|판단|어떻게|전략|상세페이지|소개/;
const LOOKUP_WORDS = /알려\s*줘|알려\s*주세요|조회|몇\s*건|몇\s*개|몇\s*박스|얼마|재고|단가|일정|현황|확인해|보여\s*줘|찾아\s*줘|언제|있어\?|있나|됐어|나갔어|들어왔어/;
const SETTLE_WORDS = /정산|발주\s*수량|발송\s*목록|올려\s*줘|올려\s*주세요/;
function route(o, forcedModel) {
    const raw = String(o.content || '').trim();
    // 「보고만 · 아무것도 바꾸지 말 것」 같은 당부는 일의 종류가 아니므로 떼고 본다
    const text = raw.replace(/(아무\s*것도\s*)?(바꾸|수정하|고치|변경하|등록하|삭제하|보내|발송하)지\s*(말|마)(고|것|라|세요|아\s*줘|아요)?/g, ' ').replace(/보고만/g, ' ')
        // 「등록된 품목」「발송된 건」처럼 이미 된 일을 가리키는 말은 시키는 말이 아니다
        .replace(/(등록|변경|수정|추가|삭제|발송|작성)(된|되어|돼|됐|되었|되는)/g, ' ').trim();
    const parent = String(o.parent_content || '').trim();
    if (!o.has_image && !o.reply_to && o.status === '대기' && raw.length <= 40 && DIRECT_QTY.test(raw)) return { lane: 'direct_qty', model: null, why: '중간발주 — AI 없이 바로' };
    if (forcedModel) return { lane: 'ai', model: forcedModel, why: '모델 지정(AKKOME_MODEL)' };
    if (o.status === '승인됨') return { lane: 'ai', model: 'opus', why: '승인된 실행' };
    if (o.reply_to) return { lane: 'ai', model: 'opus', why: '이어서 지시·되묻기 답' };
    if (o.has_image && SETTLE_WORDS.test(text) && text.length <= 120) return { lane: 'ai', model: 'sonnet', why: '정산 이미지 판독' };
    if (o.has_image) return { lane: 'ai', model: 'opus', why: '이미지 + 정산 외 지시' };
    if (o.owner) return { lane: 'ai', model: 'opus', why: '대표 지시' };   // #1334
    if (text.length <= 160 && LOOKUP_WORDS.test(text) && !OPUS_WORDS.test(text)) return { lane: 'ai', model: 'sonnet', why: '조회' };
    return { lane: 'ai', model: 'opus', why: parent ? '이어서' : '판단·창작·변경' };
}

// #580 C: 같은 사람의 지시는 한 번에 하나가 원칙(이어서 지시가 앞 답을 받아야 하므로)이지만,
//   「정산 이미지 판독」은 장마다 따로 끝나는 일(품목·수량만 읽어 올림 · 앞 답을 안 봄)이라 여러 장이 연달아 오면 같이 돌려도 된다.
//   조건 = route() 가 정산 이미지 판독으로 고른 새 지시(대기 · 이어서 아님) + 그림(엑셀 같은 파일 첨부 제외)
function settleImage(o) {
    if (!o || !o.has_image || o.file_name || o.reply_to || o.status !== '대기') return false;
    return route(o, null).why === '정산 이미지 판독';
}

// #580 B: 최종발주 화면이 보낸 일(메모 읽기·대화)은 규칙 문서와 자료 파일을 읽는 데 호출 1~2번을 쓴다 → 대기 프로그램이 미리 읽어 지시문에 넣는다.
//   read(path) = 파일 글(없으면 null) — 순수 함수로 두려고 읽는 길을 받아 쓴다. 돌려주는 값이 null 이면 종전 방식(창구가 직접 읽음).
const INLINE_RULES_MAX = 60000, INLINE_DATA_MAX = 200000;
function inlineFinalOrder(got, read) {
    const fm = got && got.final_order_memo;
    if (!fm || !fm.rules || !fm.how) return null;
    const rules = read(fm.rules);
    if (!rules || !String(rules).trim() || rules.length > INLINE_RULES_MAX) return null;
    // 「규칙 문서를 먼저 읽고」「끝나면 파일을 지웁니다」 두 마디를 떼어 낸다 — 둘 다 못 떼면(문구가 바뀌었으면) 말이 엇갈리므로 미리 넣지 않는다
    const A = 'rules 문서를 먼저 읽고, ', B = ' 끝나면 payload_path 파일을 지웁니다.';
    if (fm.how.split(A).length !== 2 || fm.how.split(B).length !== 2) return null;
    const data = fm.payload_path ? read(fm.payload_path) : null;
    const withData = !!data && data.length <= INLINE_DATA_MAX;
    const name = String(fm.rules).split(/[\\/]/).pop();
    const fm2 = Object.assign({}, fm, { how: fm.how.split(A).join('아래 <규칙 문서> 대로, ').split(B).join('') });
    delete fm2.rules;
    if (withData) { fm2.how = fm2.how.split('payload_path 의 ').join('아래 <자료> 의 '); delete fm2.payload_path; }
    const text = `<규칙 문서 ${name}>\n${rules}\n</규칙 문서>\n`
        + (withData ? `<자료>\n${data}\n</자료>\n` : '')
        + `위 규칙 문서${withData ? '와 자료' : ''}는 대기 프로그램이 파일을 미리 읽어 그대로 넣은 것입니다 — 그 파일을 다시 읽지 말고 바로 판정하세요.`
        + (withData ? '' : ' 자료는 payload_path 파일에 있습니다(이것만 읽습니다).')
        + ' 받은 자료 파일은 대기 프로그램이 지우므로 지우는 명령은 하지 않습니다.\n';
    return { got: Object.assign({}, got, { final_order_memo: fm2 }), text, name, withData, cleanup: fm.payload_path || null };
}

// ── #598 A: 최종발주 메모 읽기 — 앞서 판정한 같은 메모는 다시 묻지 않는다 ─────────────────
//   10/8 실측: 12회 550건 중 486건(88%)이 앞 회차와 손님·받는 분·메모 글이 같았다([다시 판정]을 누를 때마다 전부 다시 읽음).
//   「같은 메모」 = 판정에 들어가는 값이 전부 같은 것: 구매자·받는 분·메모 원문·동호수·프로그램 힌트·수량·카드 종류 + 기준 발송일·오늘·발송 가능일 + 규칙 문서.
//   하나라도 다르면 새 메모다(애매하면 다시 읽는다). 앞 판정은 대표 PC 의 ~/.akkome/memo-reuse.json 에 7일(열쇠는 해시 — 메모 원문은 안 남긴다).
const crypto = require('crypto');
const MEMO_REUSE_DAYS = 7;
const sha = t => crypto.createHash('sha256').update(String(t), 'utf8').digest('hex');
const SHIP_OK = ['go', 'hold', 'ask'];
// ctx = { shipDate, realToday, shipDays, rules(규칙 문서 글) }
function memoKey(it, ctx) {
    const c = ctx || {}, x = it || {};
    return sha(JSON.stringify([String(x.buyer || ''), String(x.recv || ''), String(x.memo || ''), String(x.unit || ''), String(x.hint || ''), Number(x.qty) || 0,
        Array.isArray(x.cards) ? x.cards.map(String) : [], String(c.shipDate || ''), String(c.realToday || ''), Array.isArray(c.shipDays) ? c.shipDays.map(String) : [], sha(c.rules || '')]));
}
// 받은 묶음을 「앞 판정을 다시 쓸 것 / 새로 읽을 것」으로 가른다. cache = { items: { 열쇠: { at, r } } }
function memoPlan(payload, cache, rules, now) {
    const p = payload || {}, items = Array.isArray(p.items) ? p.items : [], store = (cache && cache.items) || {};
    const t = now || Date.now(), ctx = { shipDate: p.shipDate, realToday: p.realToday, shipDays: p.shipDays, rules };
    const keys = {}, reused = [], fresh = [], seen = new Set();
    for (const it of items) {
        const i = Number(it && it.i);
        // 번호가 이상하거나 겹치면 건드리지 않고 그대로 AI 에게(판정을 엉뚱한 주문에 붙이지 않게)
        if (!Number.isInteger(i) || i < 0 || seen.has(i)) { fresh.push(it); continue; }
        seen.add(i);
        const k = memoKey(it, ctx); keys[i] = k;
        const c = store[k];
        if (c && c.r && SHIP_OK.includes(c.r.ship) && t - Number(c.at) >= 0 && t - Number(c.at) < MEMO_REUSE_DAYS * 86400e3) reused.push(Object.assign({ i }, c.r));
        else fresh.push(it);
    }
    return { keys, reused, fresh, total: items.length, order: items.map(it => Number(it && it.i)) };
}
function memoSummary(items) {
    const n = v => items.filter(x => x && x.ship === v).length;
    return `오늘 발송 ${n('go')} · 오늘 안 나감 ${n('hold')} · 사람 확인 ${n('ask')}`;
}
// AI 가 새 메모만 판정해 올린 결과(j)에 앞 판정(side.reused)을 합친다 — 받은 순서(side.order)대로 · 모양은 종전과 같다
function memoMerge(j, side) {
    const ai = (j && j.data && Array.isArray(j.data.items)) ? j.data.items : [];
    const re = (side && Array.isArray(side.reused)) ? side.reused : [];
    const total = Number(side && side.total) || 0;
    // 받은 메모 수와 판정 수가 다르면 요약 글에 적는다(규칙 5 「한 건도 빠뜨리지 않는다」 — 빠진 건은 화면에서 사람이 확인)
    const miss = n => (total && n < total) ? ` · ⚠️ 메모 ${total}건 중 ${total - n}건 판정 못 받음` : '';
    if (!re.length) return miss(ai.length) ? Object.assign({}, j, { answer: String(j.answer || '') + miss(ai.length) }) : j;
    const by = new Map();
    for (const x of re) by.set(Number(x.i), x);
    for (const x of ai) if (x && Number.isInteger(Number(x.i))) by.set(Number(x.i), x);   // 같은 번호가 둘 다 있으면 이번에 읽은 것
    const order = (side.order || []).filter(i => by.has(i)), rest = [...by.keys()].filter(i => !order.includes(i));
    const items = order.concat(rest).map(i => by.get(i));
    return Object.assign({}, j, { title: `메모 ${items.length}건 읽음`, answer: `${memoSummary(items)} (앞 판정 재사용 ${re.length}건)${miss(items.length)}`, data: Object.assign({}, j.data, { items }) });
}
// 이번에 AI 가 읽은 판정을 보관함에 넣는다(7일 지난 것은 덜어 낸다). items = AI 가 올린 것만 · keys = { i: 열쇠 }
function memoCachePut(cache, keys, items, now) {
    const t = now || Date.now(), out = { v: 1, items: {} };
    for (const [k, v] of Object.entries((cache && cache.items) || {})) if (v && t - Number(v.at) < MEMO_REUSE_DAYS * 86400e3) out.items[k] = v;
    for (const x of (Array.isArray(items) ? items : [])) {
        const k = x && keys && keys[Number(x.i)];
        if (!k || !SHIP_OK.includes(x.ship)) continue;
        const r = Object.assign({}, x); delete r.i;
        out.items[k] = { at: t, r };
    }
    return out;
}

// ── #598 B: 되묻기에 실어 둔 「정해 둔 명령」 — 화면 버튼 답 「[이대로 진행]」이면 AI 없이 그 명령만 실행 ───────────
//   되묻기 결과에 plan = { label, cmds: [['node', 'scripts/desk/talk-send.js', '{id}', '보낼글.json'], …] } 을 실어 둔다(배열 인자 · 셸 문자열 아님).
//   '{id}' 는 실행하는 지시(「[이대로 진행]」)의 번호로 바뀐다. 허용 목록 밖이거나 모양이 이상하면 실행하지 않는다(종전 AI 길).
const PLAN_GO = /^(\[검증469\]\s*)?\[이대로 진행\]$/;
const planGo = text => PLAN_GO.test(String(text || '').trim());
const PLAN_ALLOW = { 'talk-send.js': null, 'mall-guide.js': ['set'], 'mall-price.js': ['apply', 'hide', 'show'], 'mall-sync.js': ['run'], 'mall-link.js': ['link'] };
const PLAN_BAD_CHAR = /[;&|<>`$"\r\n\0]/;
function planCheck(plan) {
    const bad = why => ({ ok: false, why });
    if (!plan || typeof plan !== 'object' || Array.isArray(plan)) return bad('plan 없음');
    if (!Array.isArray(plan.cmds) || !plan.cmds.length) return bad('명령이 없음');
    if (plan.cmds.length > 5) return bad('명령이 5개를 넘음');
    const cmds = [];
    for (const c of plan.cmds) {
        if (!Array.isArray(c) || c.length < 2 || c.length > 22) return bad('명령 모양이 배열이 아님');
        if (!c.every(a => typeof a === 'string' && a.length <= 2000)) return bad('인자가 글자가 아님');
        if (c[0] !== 'node') return bad('node 명령만 됨');
        const m = /^scripts[\\/]desk[\\/]([a-z0-9-]+\.js)$/.exec(c[1]);
        if (!m) return bad('scripts/desk/ 안의 도구가 아님: ' + c[1].slice(0, 60));
        if (!Object.prototype.hasOwnProperty.call(PLAN_ALLOW, m[1])) return bad('허용 목록에 없는 도구: ' + m[1]);
        const subs = PLAN_ALLOW[m[1]], args = c.slice(2);
        if (subs && !subs.includes(args[0])) return bad(`${m[1]} 는 ${subs.join('·')} 만 됨`);
        if (!subs && !args.length) return bad('인자가 없음');
        const x = args.find(a => PLAN_BAD_CHAR.test(a));
        if (x != null) return bad('인자에 쓸 수 없는 문자가 있음');
        cmds.push({ script: m[1], args });
    }
    return { ok: true, label: String(plan.label || '').slice(0, 80) || cmds.map(c => c.script).join(' → '), cmds };
}
// respond.js 가 결과에 실을 때 모양만 다듬는다(허용 검사는 실행하는 쪽이 한다)
function planClean(plan) {
    if (!plan || typeof plan !== 'object' || !Array.isArray(plan.cmds)) return null;
    const cmds = plan.cmds.slice(0, 5).filter(Array.isArray).map(c => c.slice(0, 22).map(a => String(a).slice(0, 2000)));
    return cmds.length ? { label: String(plan.label || '').slice(0, 80), cmds } : null;
}
// 실행 기록 → 답변 글. runs = [{ script, args, code, out, err }] (실패하면 그 자리에서 멈춘 것)
function planAnswer(label, runs, total) {
    const failed = runs.find(r => r.code !== 0);
    const show = t => { const s = String(t || '').trim(); return s.length > 1800 ? '…' + s.slice(-1800) : s; };
    const body = runs.map((r, i) => `${'①②③④⑤'[i] || (i + 1)} ${r.script.replace(/\.js$/, '')} ${r.args.join(' ')}\n${r.code === 0 ? '→ 끝' : '→ 실패' + (r.code === -2 ? '(시간 초과)' : '')}\n${show(r.code === 0 ? r.out : (r.err || r.out))}`).join('\n\n');
    if (failed) return { kind: 'error', error: (`「${label}」 실행 중 ${runs.length}번째 명령에서 멈췄어요` + (runs.length < total ? `(남은 ${total - runs.length}개는 실행하지 않았어요)` : '') + ' — ' + show(failed.err || failed.out).split(/\r?\n/).filter(Boolean).slice(-1)[0]).slice(0, 900) };
    return { kind: 'answer', title: ('실행: ' + label).slice(0, 80), answer: `실행: ${label} (AI 없이 정해 둔 명령 그대로)\n\n${body}` };
}

// ── ② 진행 상황 읽기 ─────────────────────────────────────────────────────────
// 덜 끝난 JSON 문자열 조각을 읽을 수 있는 데까지 푼다(닫는 따옴표 전이거나 조각이 끝나면 멈춤)
function lenientString(s, from) {
    let out = '';
    for (let i = from; i < s.length; i++) {
        const ch = s[i];
        if (ch === '"') return { text: out, end: i, closed: true };
        if (ch !== '\\') { out += ch; continue; }
        const n = s[i + 1];
        if (n === undefined) break;
        if (n === 'n') out += '\n'; else if (n === 't') out += '\t'; else if (n === 'r') out += '';
        else if (n === 'u') { const h = s.slice(i + 2, i + 6); if (h.length < 4 || !/^[0-9a-fA-F]{4}$/.test(h)) break; out += String.fromCharCode(parseInt(h, 16)); i += 4; }
        else out += n;
        i++;
    }
    return { text: out, end: s.length, closed: false };
}
function fieldPartial(src, key) {
    const m = new RegExp('"' + key + '"\\s*:\\s*"').exec(src);
    if (!m) return null;
    return lenientString(src, m.index + m[0].length).text;
}
// Write 도구로 결과.json을 쓰는 중이면 그 안의 answer(또는 question)를 적힌 데까지 꺼낸다
function livePreview(partialInput) {
    let content = fieldPartial(partialInput, 'content');                    // Write 도구
    if (content == null) content = fieldPartial(partialInput, 'command');   // Bash로 결과 파일을 적는 경우
    if (content == null) return null;
    if (!/"(kind|type)"\s*:\s*"(answer|question)"/.test(content)) return null;
    const a = fieldPartial(content, 'answer');
    if (a != null) return a;
    return fieldPartial(content, 'question');
}
// 도구 호출 → 직원이 읽을 한 줄(없으면 null = 화면에 안 올림)
function stepText(name, input) {
    const i = input || {};
    if (name === 'Bash' || name === 'PowerShell') {
        const c = String(i.command || '');
        if (/respond\.js|step\.js|get\.js/.test(c)) return null;            // 결과 올리기·단계 기록은 그쪽이 스스로 적는다
        if (/qty-image/.test(c)) return '📦 중간발주 집계 중 (주문을 불러오느라 1~2분 걸려요)';
        if (/scenario-edit/.test(c)) return '🗂️ 시나리오 확인 중';
        if (/talk-pending/.test(c)) return '💬 처리 안 된 톡톡 문의 모으는 중';
        if (/talk-send/.test(c)) return '📨 톡톡 답변 보내는 중';
        if (/points\.js/.test(c)) return '👤 자사몰 회원 찾는 중';
        if (/higgsfield/i.test(c)) return '🎨 그림·영상 만드는 중 (몇 분 걸릴 수 있어요)';
        if (/ffmpeg|video-verify|whisper/i.test(c)) return '🎬 영상 다듬는 중';
        if (/xlsx|\.csv/i.test(c)) return '📊 표 파일 만드는 중';
        if (/pool\.query|SELECT |psql|pg['"]/i.test(c)) return '🔎 회사프로그램 자료 조회 중';
        return '⚙️ 자료 확인 중';   // 창구가 붙인 설명(description)은 내부 용어가 섞여 직원 화면에 올리지 않는다
    }
    if (name === 'Read') {
        const p = String(i.file_path || '');
        if (/\.(png|jpe?g|webp|gif)$/i.test(p)) return '🖼️ 이미지 읽는 중';
        if (/업무지식/.test(p)) return '📖 업무 기준 확인 중';
        if (/[1-6]_.*\.md$/.test(p) || /플레이북|카피/.test(p)) return '📖 문구 기준 확인 중';
        return null;
    }
    if (name === 'Write' || name === 'Edit') {
        const p = String(i.file_path || '');
        if (/\.json$/i.test(p)) return '✍️ 답변 정리 중';
        return '📝 파일 작성 중';
    }
    if (name === 'WebSearch' || name === 'WebFetch') return '🌐 자료 찾는 중';
    if (name === 'Grep' || name === 'Glob') return null;
    return null;
}
function streamWatcher(cb) {
    let say = '', preview = false, tools = 0, compacts = 0;   // #1408 compacts = 자동 요약(compact_boundary) 횟수   // #1334 본문 글(cb.text 일 때만) — 답 미리 보기가 한 번 뜨면 그 뒤 본문 글은 덮지 않는다
    const blocks = new Map();     // 쓰는 중인 도구 입력 조각(index → {name, json})
    let lastStep = '', lastLive = '', lastLiveAt = 0, pendingLive = null, liveTimer = null;
    const pushStep = t => { if (!t || t === lastStep) return; lastStep = t; try { cb.onStep && cb.onStep(t); } catch (e) { /* 무시 */ } };
    const flushLive = () => { liveTimer = null; if (pendingLive == null || pendingLive === lastLive) return; lastLive = pendingLive; lastLiveAt = Date.now(); try { cb.onLive && cb.onLive(lastLive); } catch (e) { /* 무시 */ } };
    const pushLive = t => {
        if (t == null || t.length < 8) return;
        pendingLive = t;
        const wait = 1200 - (Date.now() - lastLiveAt);
        if (wait <= 0) flushLive(); else if (!liveTimer) { liveTimer = setTimeout(flushLive, wait); if (liveTimer.unref) liveTimer.unref(); }
    };
    return {
        line(raw) {
            const s = String(raw).trim();
            if (!s || s[0] !== '{') return;
            const j = JSON.parse(s);
            if (j.type === 'stream_event' && j.event) {
                const e = j.event;
                if (cb.text && !preview && !j.parent_tool_use_id) {
                    if (e.type === 'content_block_start' && e.content_block && e.content_block.type === 'text') { if (say) say += '\n\n'; }
                    else if (e.type === 'content_block_delta' && e.delta && e.delta.type === 'text_delta') {
                        say += e.delta.text || '';
                        if (say.length > 19000) say = '…' + say.slice(-12000);
                        pushLive(say);
                    }
                }
                if (e.type === 'content_block_start' && e.content_block && e.content_block.type === 'tool_use') blocks.set(e.index, { name: e.content_block.name, json: '' });
                else if (e.type === 'content_block_delta' && e.delta && e.delta.type === 'input_json_delta') {
                    const b = blocks.get(e.index);
                    if (b) { b.json += e.delta.partial_json || ''; if (b.name === 'Write' || b.name === 'Bash') { const lv = livePreview(b.json); if (lv != null && lv.length >= 8) preview = true; pushLive(lv); } }
                } else if (e.type === 'content_block_stop') blocks.delete(e.index);
                else if (e.type === 'message_start') blocks.clear();
                return;
            }
            if (j.type === 'system' && j.subtype === 'compact_boundary') { compacts++; return; }   // #1408
            if (j.type === 'system' && j.subtype === 'init' && j.session_id) { try { cb.onSession && cb.onSession(j.session_id); } catch (e) { /* 무시 */ } return; }   // #1334
            if (j.type === 'assistant' && j.message && Array.isArray(j.message.content)) {
                for (const c of j.message.content) if (c.type === 'tool_use') { tools++; pushStep(stepText(c.name, c.input)); }
                return;
            }
            if (j.type === 'result') {
                // #798: error 열쇠(예 authentication_failed = 대표 요금제 로그인 만료)와 결과 글 앞부분도 넘긴다 — launcher 가 콘솔 키로 다시 돌릴지 판단
                try { cb.onResult && cb.onResult({ cost_usd: j.total_cost_usd, turns: j.num_turns, api_ms: j.duration_api_ms, is_error: !!j.is_error, tools, api_status: j.api_error_status || null, error: j.error || null, result_text: typeof j.result === 'string' ? j.result.slice(0, 300) : '', no_session: !!(j.is_error && Array.isArray(j.errors) && j.errors.some(x => /No conversation found/i.test(String(x)))), ctx: usageCtx(j.usage), ctx_window: usageWindow(j.modelUsage), compacts }); compacts = 0; } catch (e) { /* 무시 */ }   // #1378 ctx = 지금 문맥 크기   // #1334 no_session = 이어 갈 세션이 사라짐
            }
        },
    };
}

// 중간발주(AI 없이) — qty-image.js 출력에서 답변 글·첨부를 만든다
function qtyAnswer(stdout) {
    const lines = String(stdout).split(/\r?\n/);
    let meta = null;
    for (let i = lines.length - 1; i >= 0; i--) { const t = lines[i].trim(); if (t.startsWith('{') && t.endsWith('}')) { try { meta = JSON.parse(t); lines.splice(i); break; } catch (e) { /* 다음 */ } } }
    if (!meta) throw new Error('집계 결과를 읽지 못했습니다');
    const body = lines.filter(l => !/^파일 \d+개:/.test(l.trim())).join('\n').replace(/\n{3,}/g, '\n\n').trim();
    const um = Array.isArray(meta.unmatched) ? meta.unmatched : [];
    const umTotal = um.reduce((s, r) => s + (parseInt(r.qty, 10) || 0), 0);
    const tail = (um.length ? `\n\n⚠️ 미매칭 ${umTotal}박스는 품목별 금액에 없는 옵션이에요. 어느 거래처 품목인지 확인해 주세요.` : '')
        + ((meta.errors && meta.errors.length) ? `\n\n⚠️ 일부 채널을 불러오지 못했어요(${meta.errors.length}곳). 숫자가 모자랄 수 있으니 잠시 뒤 다시 받아 보세요.` : '')
        + '\n\n아래 그림은 회사프로그램 [중간발주 → 선택분 이미지 저장]과 같은 표예요.';
    const files = (Array.isArray(meta.files) ? meta.files : []).filter(f => /\.png$/i.test(f)).slice(0, 5);
    return { title: '중간발주 집계 (' + String(meta.at || '').slice(5) + ')', answer: body + tail, attachments: files };
}

module.exports = { CTX_1M, cliModel, usageWindow, ctxNote, SLIM, NOTE_HEADS, slimNoteDue, slimNoteNow, noteCheck, slimPlan, usageCtx, notePrompt, slimIntro, DEFAULTS, settings, threadOn, FABLE, pickModel, modelFail, route, settleImage, inlineFinalOrder, memoKey, memoPlan, memoSummary, memoMerge, memoCachePut, MEMO_REUSE_DAYS, PLAN_GO, planGo, planCheck, planClean, planAnswer, streamWatcher, livePreview, lenientString, stepText, qtyAnswer };
