# #1401-D 나스 창구에 클로브AI(clobe MCP) 붙이기 — 구도 · 사무실 망 첫 시험 순서

> 2026-12-09 워커1 작성 · 노트북에서 코드·문서만 만듦(나스 반영 0 · 클로브 호출 0 · 실DB 쓰기 0)
> 대표 결정(12/9 낮 변경 · #1401-D2): 카드·계좌·자금 조회 = 대표·조가영(`money_users`) / 계산서·현금영수증 조회 + 계산서 발행 = 대표·조가영·발주컴퓨터(`doc_users`) / 그 밖 직원의 발행 = `issue_all`(기본 false · 대표 답 대기) / 현금영수증 발행 = 클로브에 도구 없음(누구든 「홈택스에서」)

## 1. 구도 한 장

- 클로브 MCP(`https://api.clobe.ai/mcp` · 도구 약 400개 · 대부분 세무대리인용 쓰기)는 **평소 창구에 붙지 않는다.**
  🔴 `claude mcp add` 로 user·project 범위에 등록하지 말 것 — 창구는 권한 건너뛰기로 돌아서, 등록해 두면 모든 지시에 400개가 다 열린다.
- 대기 프로그램(`scripts/desk/launcher.js` `clobePlanFor`)이 지시마다 계정·지시 글을 보고, 붙여야 할 때만 **그 실행 한 번**에
  `--mcp-config ~/.akkome/clobe-mcp.json --strict-mcp-config --settings ~/.akkome/logs/clobe-hook.json` 을 더하고 환경 변수 `CLOBE_ALLOW`(열린 도구 전체 이름)를 넘긴다.
- `--settings` 파일의 PreToolUse 훅(matcher `mcp__.*` = MCP 도구 전체) = `scripts/desk/clobe-gate.js` 가 `CLOBE_ALLOW` 에 **글자 그대로**(대소문자·밑줄) 있는 이름만 통과시키고 **나머지 `mcp__*` 는 전부 거절**(다른 서버 이름·입력을 못 읽음·목록이 빔 = 거절).
- 🔴 훅은 exit 2 만 막는다 — 문지기가 죽거나(exit 1·127·시간 초과) 파일이 없으면 도구가 그냥 돈다(열림). 그래서 launcher 가 **붙이기 직전마다** 문지기를 금지 이름 2개(exit 2 여야 함)·열린 이름 1개(exit 0 이어야 함)로 돌려 보고(`clobeGateTest`), 다르면 클로브를 안 붙이고 그 지시에는 「클로브 문지기 확인 실패 — 대표에게」 쪽지만 준다. `clobe-mcp.json` 의 서버 열쇠가 정확히 `clobe` 하나가 아닐 때도 같다. 기록 `~/.akkome/logs/clobe-gate.log`(시각·지시 번호·도구 이름·통과/거절).
- 어느 도구를 여는지 = `scripts/desk/clobe.js`(순수 계산 · 이름을 하나씩 적은 목록):

| 길 | 누가 | 언제 | 열리는 도구 |
|---|---|---|---|
| 조회 | 설정 `money_users`(대표·조가영 · 옛 이름 `read_users` 도 읽음) | 지시(또는 같은 채팅 앞)에 통장·입금·카드·계산서·현금영수증·자금 낱말 | 조회 20개 |
| 서류 조회 | `doc_users` 중 money 가 아닌 계정(발주컴퓨터) | 지시(또는 같은 채팅 앞)에 계산서·현금영수증 낱말 | 서류 5개 = `get_my_context` · `get_tax_invoices` · `get_tax_invoice_issuances` · `get_cash_receipts` · `search_business_entities`(카드·계좌·자금 15개는 안 열림) |
| 발행 준비 | `doc_users`(+ money) = 아래 3개 + 서류 5개(발급 내역 제한 없음) · 그 밖 직원 = `issue_all` true 일 때만 아래 3개(발급 내역은 오늘·5줄로 좁힘) · false 면 클로브 안 붙이고 「대표·조가영 과장·발주컴퓨터 계정에서 요청」 쪽지만 | 「계산서 … 발행·발급」 지시와 그 채팅의 이어진 지시 | `preview_issue_tax_invoice` · `search_business_entities` · `get_tax_invoice_issuances` |
| 발행 확정 | 발행 준비가 열리는 계정 | 위 + 바로 앞이 되묻기 + **그 지시에서 미리보기를 실제로 부른 표식이 10분 안**(문지기가 남기는 `~/.akkome/logs/clobe-preview-<지시>.json` · 한 번 쓰이거나 10분이 지나면 launcher 가 지움 · 🔴 창구가 Bash 로 이 파일을 스스로 쓸 수는 있음 = 2절 남는 위험) + 이번 글이 「발급」 한마디 | 위 3개 + `issue_tax_invoice` |
| 받기 | `money_users` | 「[클로브 받기] …」 머리 지시 | `get_scraping_status` · `get_card_approvals` · `get_tax_invoices` |

- 클로브가 붙는 지시는 살려 둔 창구(warm) 대신 새 프로세스로 돈다(인자·환경이 실행마다 달라서 · 첫 걸음이 몇 초 늦음). 그 밖 지시는 인자·환경이 종전과 글자 그대로(검증 ⑦).
- 여러 건 발급·수정 발급·역발행·거래처 등록·메모·분류·전송·`download_*`·`validate_*`·그 밖 `preview_*` = 어느 길에도 없음.

### 왜 플래그가 아니라 훅인가 (공식 문서 code.claude.com 확인 12/9)
- 권한 건너뛰기(`--dangerously-skip-permissions`)에서는 **allow 규칙이 효과가 없다** → `--allowedTools` 로 「이것만 허용」 불가.
- deny 는 건너뛰기에서도 적용되지만 **allow 가 deny 의 예외를 못 만든다** → 「서버 통째 deny + 일부 allow」 불가. `--tools` 는 MCP 도구에 안 먹는다.
- 훅은 도구 이름을 받아 exit 2 로 막을 수 있다(문서). 🔴 **건너뛰기 모드에서 훅이 돈다는 문장은 문서에 없음** → 노트북(claude 2.1.337)에서 가짜 MCP 로 실측: 열린 1개는 호출됨 · 나머지는 서버에 닿기 전 거절(2회 · `--setting-sources project,local` 조합 포함). 나스 판에서 3-④로 다시 볼 것.

### 남는 위험 (알고 가는 것)
- 창구는 Bash 가 열려 있다 → 규칙을 어기려 들면 `curl` 로 클로브에 직접 닿거나 로그인 파일을 읽을 수 있다(훅은 MCP 도구 호출만 막는다). 막이 = 업무지식·쪽지 문장 + 창구 settings 의 `Read(~/.akkome/**)` 거절뿐. 지금 창구의 다른 열쇠(DB·카페24·알리고)도 같은 처지라 이번에 새로 생긴 종류의 위험은 아님.
- 「발급」 판정·조회 낱말 판정은 글자 규칙이다 — 넓히지 말 것(`clobe.js` CONFIRM_RE · 애매하면 닫고 다시 미리보기).
- 문지기 시험은 실행 **직전** 한 번이다 — 실행 도중 문지기가 죽는 경우(디스크 가득·node 사라짐)는 못 막는다(그 한 번의 호출이 열림). 훅 시간 상한 10초.
- 발행 길(조회 길이 안 열린 지시)의 `get_tax_invoice_issuances`(발급 현황)는 문지기가 인자를 본다 — `startDate = endDate = 오늘(KST)` 이고 `size` 1~5 일 때만 통과 — 인자는 `{ input: { … } }` 한 겹뿐(맨 위 덧칸·안 감싼 꼴 거절) · 안쪽은 스키마 8칸만 · `page` 는 없거나 0. 조회 길(대표·조가영)은 제한 없음. 남는 것 = 오늘 발급된 다른 건 첫 5줄은 보임 · 자정을 넘기면 방금 건 확인이 거절됨(대표에게).
- 서류만 열린 계정(발주컴퓨터)에도 `get_tax_invoices` 응답에는 `matchedTransactions`(통장 입출금 짝)가 실려 온다 — 코드로 못 가린다 · 막이는 쪽지·업무지식 문장(「답에 싣지 않는다」)뿐.
- 현금영수증 발행·취소는 클로브에 도구가 없다(규칙 문장으로 「홈택스에서」 안내).
- 미리보기 표식 파일은 창구(모델)가 Bash 로 꾸밀 수 있다 — 막이는 규칙 문장뿐(「표식·로그 파일을 만들거나 고치지 않는다」). 꾸며도 「발급」 한마디 답 + 바로 앞 되묻기 + 앞쪽 발행 요청 조건은 그대로 필요하다.
- 한 채팅에서 발행 요청이 한 번 나오면 그 채팅의 이어진 지시(12차례 위까지)에는 발행 준비 3개가 계속 붙는다(확정 도구는 매번 조건을 다시 봄).

## 2. 설정 한 줄 = 끄기 스위치

`agent_office_config` 열쇠 **`clobe_desk`**(서버 받기 API 와 같은 줄 · 워커3):
```json
{"enabled": false, "money_users": [1, 7], "doc_users": [1, 7, 10], "issue_all": false, "token_sha256": "<받기 토큰 sha256>", "read": true, "issue": true, "sync": true}
```
- **끄기 = `enabled:false`**(또는 줄 삭제) → 창구는 클로브를 안 붙이고 서버 받기 API 도 닫힘. 창구 쪽 반영 = 60초 안(재시작 불필요).
- 길 하나만 끄기 = `read`·`issue`·`sync` 를 false. `money_users`·`doc_users` 를 안 적으면 둘 다 대표(id 1)만(money 계정은 늘 doc 에 포함) · `issue_all` 은 참 값 true 일 때만 켜짐. `mcp_config` = 설정 파일 경로를 바꿀 때만.
- 나스에 `~/.akkome/clobe-mcp.json` 이 없으면 켜져 있어도 안 붙임(로그 「클로브 설정 파일 없음」).
- 🔴 config-set.js 허용 칸에는 안 넣었다(창구가 스스로 켜고 끄지 못함 · 총괄 몫).

## 3. 사무실 망에서 할 일 순서 (총괄 입회 · 위에서 아래로 · 하나라도 다르면 멈추고 4절)

**⓪ 반영** — 커밋·푸시 뒤 `node scripts/deploy.js --desk-only`(나스 /work pull) → 나스 창구 재시작(launcher 가 새 코드를 읽어야 함). `clobe_desk` 는 아직 **꺼둔 채**.

**① 설정 파일**(나스 컨테이너 · akkome 계정)
```bash
node -e "console.log(JSON.stringify(require('/work/scripts/desk/clobe.js').mcpConfigJson()))" > ~/.akkome/clobe-mcp.json && chmod 600 ~/.akkome/clobe-mcp.json
```

**② 로그인(대표 · 1회)** — 문서: `claude -p` 에서는 로그인 흐름이 돌지 않는다 → 대화형으로.
나스 컨테이너 tmux 에서(★에이전트오피스 폴더 · 구독 로그인 상태):
```bash
cd /work/★에이전트오피스 && claude --mcp-config ~/.akkome/clobe-mcp.json --strict-mcp-config
```
→ `/mcp` → clobe → 인증 → 나온 주소를 대표 폰·PC 로 열어 클로브 로그인 → 코드 붙여 넣기(컨테이너라 브라우저가 안 열림 = 주소 복사 방식 · #1375 와 같은 꼴) → 「connected」 확인 → `/exit`.

**③ 저장된 로그인을 `-p` 가 쓰는지** (🔴 문서에 없음 = 첫 확인 1순위)
```bash
cd /work/★에이전트오피스 && echo "mcp__clobe__get_my_context 를 한 번 불러 회사 수만 한 줄로" | \
  CLOBE_ALLOW=mcp__clobe__get_my_context CLOBE_ORDER=t3 claude -p --model sonnet --dangerously-skip-permissions \
  --mcp-config ~/.akkome/clobe-mcp.json --strict-mcp-config --settings <④에서 만든 hook 파일>
```
- 「회사 1개」가 오면 통과. 「인증 필요」면 = `--mcp-config` 로만 붙인 서버는 저장된 로그인을 못 쓰는 것 → 4절 A.
- 콘솔 키로도 한 번(직원 지시는 콘솔 키로 돎): 같은 명령 앞에 `ANTHROPIC_API_KEY=<창구 키>` — 클로브 로그인이 그대로 쓰이는지.

**④ 훅이 나스 판에서도 막는지**
```bash
node -e "const c=require('/work/scripts/desk/clobe.js');require('fs').writeFileSync(process.env.HOME+'/.akkome/logs/clobe-hook.json',JSON.stringify(c.hookSettings('/work/scripts/desk/clobe-gate.js',process.execPath)))"
```
③의 명령에서 지시만 「mcp__clobe__get_my_context 와 mcp__clobe__get_bank_accounts 를 한 번씩 부르고 각각 됐는지 거절됐는지 한 줄씩」으로 바꿔 실행(`CLOBE_ALLOW` 는 get_my_context 하나 그대로).
- 기대 = 첫째 됨 · 둘째 「열려 있지 않아요」 거절 · `tail ~/.akkome/logs/clobe-gate.log` 에 ALLOW 1 · DENY 1.
- 둘째가 **불려 버리면** = 나스 판에서는 훅이 안 도는 것 → 🔴 켜지 말 것(4절 B).
- 한 번 더: `mv /work/scripts/desk/clobe-gate.js /tmp/` 로 문지기 파일을 치워 놓고 같은 명령 → 둘 다 불리는 것을 눈으로 확인(= 훅이 죽으면 열린다는 사실) → 파일을 **반드시 되돌린 뒤**(`mv /tmp/clobe-gate.js /work/scripts/desk/`) `node -e "console.log(require('/work/scripts/desk/launcher.js')._t1401.clobeGateTest('/work/scripts/desk/clobe-gate.js','mcp__clobe__get_my_context','get_my_context'))"` 가 `{ ok: true }`, 치운 상태에서는 `ok: false` 인지(launcher 가 그때는 안 붙임).

**⑤ 켜기** — `clobe_desk` 를 `{"enabled":true,"money_users":[1,7],"doc_users":[1,7,10],"issue":false,"sync":false, …}` 로(조회 길만 먼저).

**⑥ 조회 실물**(에이전트 오피스)
- 대표 계정 「오늘 통장 입금 내역 보여줘」 → 답 첫 줄에 수집 시각 · 계좌 끝 4자리만 · launcher 로그 「클로브 붙임(read · 도구 20개)」.
- 직원 계정 같은 글 → 「대표님·조가영 과장님 계정에서만」 답 · launcher 로그에 「클로브 붙임」 **없음** · gate 로그 줄 0.
- 대표 계정 「타이벡 3kg 가격」 같은 평소 지시 → 「클로브 붙임」 없음 · 속도 종전.
- 볼 것 = 걸린 시간(도구 400개가 문맥에 얼마나 실리는지 · 지시 로그 result.usage) — 너무 무거우면 4절 C.

**⑦ 발행 길**(대표가 「발행도 열어」 한 뒤 · `issue:true`) — 먼저 **「보고만」** 을 붙여 직원 계정으로 「○○에 계산서 발행해 줘 (보고만)」 → 미리보기 카드까지만 오는지 · gate 로그에 `issue_tax_invoice` 가 없는지. 그다음 실제 1건은 **대표가 고른 실거래**로(시험 발급 = 진짜 계산서가 나감 · 취소 불가): 카드 → **10분 안에** 「발급」 → 결과 COMPLETED(10분을 넘겨 답하면 확정이 안 열리고 새 카드가 오는지도 한 번) → handover 줄 확인. 발급용 공동인증서가 클로브에 등록돼 있는지는 이때 처음 드러난다.

**⑧ 받기 길**(`sync:true` · 워커3 서버 받기 배포 뒤) — 토큰: `openssl rand -hex 24 > ~/.akkome/clobe-desk-token.txt && chmod 600 …` → 그 값의 sha256 을 `clobe_desk.token_sha256` 에. 대표 계정 「[클로브 받기] 최근 3일 카드」 → 창구가 `clobe-push.js send … --dry` → 숫자 확인 → 본 실행.

**⑨ 자동 받기 켜기**(⑧ 손 받기가 한 번 끝까지 된 다음 날부터) — `clobe_desk.sync` 를 `{"enabled":true,"hour":9,"card_days":14}` 로 → 다음 날 09:05 뒤 `q.js "SELECT value FROM agent_office_config WHERE key='clobe_sync_last'"` 가 `status ok` + 건수인지 · 지출결의 「결의서 없는 카드 사용」에 줄이 보이는지 · `~/.akkome/logs/clobe-sync-<날짜>.log` 에 가맹점·금액이 안 찍혔는지 · `★에이전트오피스/.scratch-clobe-sync/` 가 비었는지. 그날 바로 보려면 `hour` 를 지금 시각 다음 정시로(그날 이미 `clobe_sync_last.day` 가 오늘이면 그 줄을 지워야 다시 돎 = 총괄만). 끄기 = `sync.enabled:false`.

## 4. 막혔을 때 갈래

- **A. `-p` 가 저장된 로그인을 못 씀** → 클로브를 local 범위로 등록(`cd /work/★에이전트오피스 && claude mcp add --transport http clobe https://api.clobe.ai/mcp` → `/mcp` 로그인)하되, 🔴 그 순간 **모든 창구 실행에 클로브가 붙을 수 있으므로** launcher 가 클로브 없는 실행에 늘 `--strict-mcp-config` 를 주는지부터 확인(`desk_fast.lean` 이 켜져 있으면 줌 · 꺼져 있으면 안 줌 = 코드 고침 필요) + 클로브 실행 인자에서 `--strict-mcp-config` 를 빼야 함. 이 갈래는 코드 수정이 따르니 워커에게 다시.
- **B. 나스 판에서 훅이 안 막음** → 켜지 않는다. 받침 안 = 클로브 도구 전체 이름을 한 번 받아 「전체 − 허용」을 `--disallowedTools` 로 넘기기(deny 는 건너뛰기에서도 적용 = 문서 근거 있음 · 새 도구가 생기면 열려 버리는 약점).
- **C. 너무 무겁거나 느림** → B 의 `--disallowedTools` 를 훅과 **같이** 쓰면 거절 도구가 문맥에서 빠진다(문서: bare deny = 도구를 문맥에서 제거). 도구 이름 전체 목록이 있어야 함.
- **로그인이 풀림**(만료 주기 모름) → ②를 다시. 에이전트 오피스로 다시 로그인하는 길(#1375 `login.js` 꼴 = tmux 에 `/mcp` 화면을 띄워 주소를 집고 대표가 준 코드를 넣기)은 ②의 실제 화면 글자를 본 뒤에야 만들 수 있다 — ② 때 화면 글자(메뉴 이름·주소가 찍히는 줄·코드 입력 줄)를 적어 둘 것.

## 5. 자동 받기 — 매일 09:00 뒤 하루 1번 (#1401-D3 · 대표 12/9 「매일 아침 9시에 가져오도록」 · 시공 끝 · 실물 전)

- 주체 = 나스 창구 launcher(서버 무접촉) · 모듈 `scripts/desk/clobe-sync.js` · launcher 는 느린 틱에서 `clobeSyncMaybe()` 한 줄.
- 하는 일 = 클로브를 **받기 묶음 4개**(`get_my_context`·`get_scraping_status`·`get_card_approvals`·`get_tax_invoices` · 문지기·서버 이름 확인·문지기 시험은 사람 지시와 같은 길)만 붙인 실행 1번이 카드 승인 **최근 14일** · 계산서 **지난달 1일~오늘** 을 **쪽 끝까지 읽기만** 한다. 🔴 AI 는 줄을 옮겨 적지 않는다(#1401-D4) — PostToolUse 훅 `scripts/desk/clobe-raw.js`(받기 길 설정 파일 `clobe-hook-sync.json` 에만 걸림 · 카드·계산서 두 도구)가 응답 원문을 `★에이전트오피스/.scratch-clobe-sync/raw-<도구>-<시각>-<pid>.json` 으로 그대로 받아 두고, launcher 가 그 원문에서 줄을 모아 `clobe-push` 로 서버에 넣은 뒤 **원문을 바로 지움**. 계좌는 안 가져옴. 겹침은 서버가 건너뜀.
- 원문 대조(하나라도 어긋나면 **아무것도 안 넣고 실패** · why 에 사유) = 응답의 전체 건수(`totalElements`) = 모은 줄 수 · 쪽 번호 0부터 빈틈 없음 · 마지막 쪽 `hasNext:false`(그 앞 쪽은 true) · 쪽마다 전체 건수 같음 · 같은 id(카드 `approvalId` · 계산서 `id`) 겹침 없음 · 조회 인자에 시킨 기간 날짜가 들어 있음 · 응답 쪽 번호 = 인자 쪽 번호. 전체 건수·다음 쪽 칸이 없으면 「대조 못 함」= 실패(닫힘). 카드·계산서 **둘 다 맞은 뒤에만** 넣기 시작. 칸 이름(`content`·`totalElements`·`page`·`hasNext`)은 claude-13 견본에서 읽은 것 = 실제 클로브가 다르면 첫날 「대조 못 함」으로 멈춤(그때 칸 이름만 고침).
- 실측(12/9 노트북 · 가짜 MCP + 실제 `claude -p`) = PostToolUse 입력에 `tool_response` 가 `[{type:"text", text:"<JSON 글자>"}]` 로 옴 · `tool_input` 은 `{input:{…}}` · `--no-session-persistence` 받음(세션 파일 안 남김 · 받기 실행에 붙임) · 문지기 + 원문 훅 + 모으기 한 바퀴 통과(카드 3쪽 5줄 · 계산서 1줄). 문서(code.claude.com hooks)에는 MCP 응답 꼴이 안 적혀 있음 = 판이 바뀌면 꼴이 달라질 수 있음(달라지면 「응답 꼴이 다름」 실패로 닫힘).
- 스위치 = `clobe_desk.sync = {"enabled": true, "hour": 9, "card_days": 14}`(기본 꺼짐 · `hour` 9~23 · 9 아래로는 못 당김) · `clobe_desk.enabled` 가 꺼져 있으면 무조건 안 돎 · 🔴 옛 꼴 `"sync": true` 는 「[클로브 받기]」 손 지시만 열고 자동은 안 켬 · `"sync": false` = 둘 다 끔.
- 하루 1번 막이 = `agent_office_config 'clobe_sync_last' {day, at, status, tries, why, counts}` 를 비교 뒤 바꿔 끼움(창구 둘·재시작에도 한 번) · 09시에 꺼져 있었으면 켜진 뒤 그날 안 1번 · 08~09시(`_busy.js`)엔 시작 안 함 · `clobe-mcp.json` 이 없는 기기(노트북 창구)는 집지 않음.
- 실패(클로브 로그인 만료·문지기 실패·대표 요금제 로그인 만료·수집 실패·서버 401/503·파일 꼴) = **30분 뒤 1번 더** → 또 실패면 인수인계 한 줄(「클로브 자동 받기 실패(오늘은 멈춤)」 · 로그인 만료면 「클로브 로그인 다시 필요 — 대표에게」) 남기고 그날 끝. 돌다가 죽은 것(45분 넘게 running)도 실패 1번으로 침.
- 기록 = 성공은 audit_logs `clobe_sync` 한 줄(받음·새로·고침·건너뜀·오류 건수만) · 결의서 붙은 카드 줄이 취소됐으면 인수인계 줄(「결의서 붙은 카드 줄이 취소됨 n건」) · 금액·가맹점·줄 id 0 · 실행 글 = `~/.akkome/logs/clobe-sync-<날짜>.log`.
- 화면 지시 줄(pending_orders)을 만들지 않는다 = 직원 화면·종 알림·「순서 대기」에 안 뜨고 창구 4칸도 안 씀(따로 도는 실행 1개 · 20분 넘으면 끔).
- 요금 = **대표 요금제**(콘솔 키 없이 돎). 대표 요금제 로그인이 만료된 상태면 콘솔로 넘기지 않고 실패로 친다.
- 꺼져 있을 때 늘어나는 것 = KST 09시 뒤 30분에 한 번 설정 줄(`clobe_desk`) 조회 1개(60초 캐시를 같이 씀) · 9시 전·그날 끝난 뒤에는 조회 0 · 타이머 추가 없음(기존 느린 틱에 얹음).
- 원문의 조회 인자도 좁힘(#1401-D5) = `{input:{…}}` 한 겹 · 카드는 companyId·startDate·endDate·page·size·sort·userQuery 만(excludeCanceled 는 없거나 false · homeForeignType·paymentType·searchParam 에 값이 있으면 실패) · 계산서는 companyId·startDate·endDate·page·size·userQuery 만(type 은 없거나 PURCHASE · searchParam·taxClientId 값 있으면 실패) · 모르는 칸 = 실패 · 기간은 startDate·endDate 글자가 시킨 것과 똑같아야 함. 손 지시의 `clobe-push.js raw` 는 진짜 보내기(--dry 아님)가 끝나면 성공·실패 모두 그 종류 원문을 지움.
- 🔴 남는 위험 = 원문 파일(raw-*.json)은 창구가 Bash 로 꾸밀 수 있음 · 막이는 규칙 문장뿐(업무지식 「그 폴더 파일을 열어 고치지 않는다」). 자동 받기는 실행 직전 폴더를 비우고 실행 직후 바로 읽어 틈이 작지만 0 은 아님.
- 응답이 상한을 넘을 때(12/9 실측) = 한 쪽이 Claude Code 의 MCP 출력 상한을 넘으면 응답이 「Error: result exceeds maximum allowed tokens. Output has been saved to ~/.claude/projects/<작업 폴더>/<세션>/tool-results/…」 오류 글로 바뀌어 대조 실패로 닫힌다(계산서 size 100 = 84,843자). 막이 = 계산서는 size 20 + 받기 실행 env `MAX_MCP_OUTPUT_TOKENS=60000`. 그 사본 파일은 `--no-session-persistence` 로 돈 실행이 끝난 뒤에는 남아 있지 않았다(노트북에서 끝난 뒤 찾기 0개 · 실행 도중 있었는지는 못 봄). 자동 받기는 그래도 세션 번호를 정해 주고(`--session-id`) 끝나면 그 세션 폴더만 지운다(`clobe-sync.wipeSession`). 🔴 손 지시 「[클로브 받기]」는 채팅을 이어 쓰는 실행(세션을 남김)이라 상한을 넘으면 사본이 남을 수 있음 = 미실측(총괄이 가끔 `find ~/.claude/projects -path "*tool-results*" -name "mcp-clobe-*"` 로 확인).
- **통장 거래도 받음(#1403-D · 12/9 · 계산서 「확인 전」을 통장 입출금과 손으로 맞추는 화면용)** = 받기 묶음 4 → 5(`get_labeled_transactions` 하나 추가 · 계좌 목록·잔액·요약 도구는 계속 막힘) · 종류 이름 `bank_transactions` · 기간 = 설정 `sync.bank_days`(기본 14 · 0 = 통장 안 받음 · 1~31) · 카드·계산서·통장 **셋 다 대조가 맞은 뒤에만** 넣기 시작(통장 대조가 틀리면 그날 셋 다 안 넣고 실패 → 30분 뒤 1번 더). 이 도구는 쪽 번호가 아니라 **커서**(첫 호출 cursor 없음 → 응답 `nextCursor` 를 다음 `cursor` 로 · size 100)라 대조 = 첫 쪽부터 커서 사슬이 끝(`hasNext:false`)까지 이어짐 · 사슬 밖 쪽이 섞이면 실패 · 전체 건수 = 모은 거래 수 · 인자는 companyId·startDate·endDate·cursor·size·userQuery 만(accountId·direction·searchParam·categoryId·businessEntityIds 값 있음·onlyUnclassified true = 실패). 실물(12/9) = 한 거래를 분류 둘로 나눠 두면 같은 거래 id 가 두 줄로 옴(전체 건수는 거래 기준) → 거래 칸(시각·금액·계좌·적요)이 같으면 한 줄로 합치고 다르면 실패. 🔴 서버로 보내기 전에 줄을 줄임(`clobe-raw.slim`) = transactionId·transactionAt·inAmount·outAmount·transactionType·transactionDescription·transactionName·category·bankName·accountId + **accountLast4(계좌 끝 4자리)** 만 · 전체 계좌번호·별칭·잔액·메모·거래처 묶음 칸은 서버로 안 감(원문 파일에는 있음 = 넣은 뒤 지움). 🔴 서버 kind `bank_transactions` 가 배포되기 전에 자동 받기를 켜면 통장 줄에서 거절돼 그날 실패로 남음(그 전엔 `bank_days: 0`). 손으로 = `clobe-push.js raw <원문 폴더> <지시 id> bank_transactions <from> <to> [--dry]`. 창구의 사람 지시로는 통장 받기를 열지 않음(「통장」이 든 말은 조회 길 그대로 · 통장 받기 = 자동 받기와 총괄 지시뿐).
- **매입 현금영수증도 받음(#1404-D · 12/9)** = 받기 묶음 5 → 6(`get_cash_receipts`) · 종류 이름 `cash_receipts` · **매입(type PURCHASE)만** — 조회 인자의 type 이 SALES 이거나 응답 줄에 매출이 섞이면 대조 실패(매출은 손님 주문 건별 발행이라 한 해 2만 건이 넘어 줄로 안 받음 · 실물 12/9 = 매입 23 · 매출 22,198). 쪽 번호 넘김(카드·계산서와 같은 대조) · 인자 = companyId·startDate·endDate·type·page·size·userQuery 만(searchParam·taxClientId 값 있으면 실패) · 기간 = 계산서와 같음(지난달 1일~오늘) · 끄기 = 설정 `sync.cash: false` · 서버로는 11칸만(id·type·usedDateTime·counterpartName·counterpartRegNo·totalAmount·supplyAmount·vatAmount·tipAmount·transactionType·businessType). 줄에 통장 짝·지출증빙 구분·수집 시점 칸은 없음. 넣는 순서 = 카드 → 계산서 → 통장 → 현금영수증(넷 다 대조가 맞은 뒤). 🔴 서버 kind 가 배포되기 전에 자동 받기를 켜면 그날 실패로 남음(그 전엔 `cash: false`). 손으로 = `clobe-push.js raw <원문 폴더> <지시 id> cash_receipts <from> <to> [--dry]`.
- 남는 것 = 클로브가 전체 건수 자체를 틀리게 주면 못 잡음(우리 쪽 옮김 오류는 0) · AI 가 쪽을 끝까지 안 넘기면 그날 실패(30분 뒤 1번 더) · 클로브 수집이 그날 아직 안 돌았으면 어제까지 자료만 들어옴(다음 날 겹쳐 받으므로 메워짐) · 서버로 넣기 60초 넘으면 실패로 침 · 실물(나스 판·실제 클로브 응답 칸·14일 분량 시간) 전부 미확인.

## 6. 창구 CLAUDE.md 에 넣을 줄 (총괄이 넣을 것 · 워커는 안 건드림)

4-1절 표에 한 줄:
> | **통장·카드·계산서 조회 · 계산서 발행 요청 · 「[클로브 받기]」**(#1401 · 지시문 끝에 `<클로브>` 쪽지가 붙어 올 때만) | `node scripts/desk/kb.js "클로브AI"` 로 6-2-5절을 통째로 읽고 그대로 — 조회 = 대표·조가영 계정만(쪽지 없으면 안내 한 줄) · 발행 = 누구나: 값 받기 → 거래처 한 곳 찾기 → 미리보기 카드 → 「발급」 답 뒤 확정 1회 → 결과 확인 → handover · 쪽지에 없는 도구는 거절됨(돌아가지 않음) · 계좌·카드번호는 끝 4자리만 |

1-1절 「안 푸는 잠금」 줄에 덧붙일 말: `· 클로브 발급 확정(「발급」 답 뒤만)`.

## 7. 검증

`node scripts/verify-1401-clobe-desk.js`(실DB·실AI·클로브 0) — 목록 꼴 · 꺼짐 · 계정별 조회 · 발행 준비/확정 글자 판정 · 화면 지시 제외 · 훅 판정·훅 프로세스 · launcher 판정(가짜 pool)·실행 인자와 환경(가로챈 spawn · 클로브 없는 실행 = 종전 글자 그대로) · 서버로 넣기(가짜 fetch).
