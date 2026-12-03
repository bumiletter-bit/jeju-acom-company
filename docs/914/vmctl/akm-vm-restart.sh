#!/bin/bash
# #1376 나스 VM(akkome-aside) 다시 켜기 — 한 가지 일만 하는 호스트 쪽 고정 스크립트(root · systemd akm-vmctl.service 가 부름)
#   부르는 길 = 창구 컨테이너(scripts/desk/vm-restart.js request)가 /home/akkome/.akkome/vm-ctl/restart.req 를 씀
#             → 호스트 경로 /volume1/docker/akkome/home/.akkome/vm-ctl/restart.req → akm-vmctl.path(root 의 존재 확인만)가 이 스크립트를 부름
#   🔴 요청 폴더는 컨테이너가 쓸 수 있는 자리 → 그 안의 읽기·지우기·결과 쓰기는 전부 컨테이너 안에서 akkome 으로(docker exec -u 1001:100 akkome-desk · #1376 C안 · 호스트 쪽 시간 상한 exec 20초·inspect 10초)
#      = 링크·FIFO 를 깔아도 컨테이너 네임스페이스 안에서만 풀림(호스트 파일엔 못 닿음) · root 가 호스트의 그 경로에 쓰는 일 0
#      (종전 setpriv 1001 길은 이 나스에서 /volume1/docker/akkome 이 root 700 이라 1001 이 못 지나가 막힘 = 12/3 설치 때 실측)
#      root 로 하는 일 = virsh 와 root 자리 $STATE(flock·쿨다운·로그·DRY·요청 사본) · 호스트 경로는 존재·링크·realpath 확인(stat)만
#   요청 글 = {"id":<숫자>,"at":"<UTC ISO>"} 만 · at 이 10분 넘게 낡았으면 거절(부팅 때 남은 옛 요청 막이) · docker exec 인자 = 고정 글 + 숫자 검증한 id 뿐
#   대상 VM = UUID 로 찾은 VM 의 이름(domname)이 고정 이름과 같을 때만(virsh domuuid 는 UUID 인자를 안 받음 · 12/3 실측) · 바꾸는 명령은 UUID 로
#   순서 = flock → 창구 컨테이너 켜짐 → 요청 폴더 진짜 자리 → 요청 꼴(컨테이너 안 · 256바이트 · 5초) → 요청 지움(못 지우면 감시 멈춤)
#          → 이름 대조 → 꺼져 있으면 쿨다운이어도 start 만 / 켜져 있으면 쿨다운 30분 → shutdown → 120초 → destroy → start → 결과 JSON(컨테이너 안에서 씀)
#   DRY = 환경 변수 DRY=1 또는 root 파일 /var/lib/akm-vmctl/DRY = virsh 로 바꾸는 명령 대신 로그만(읽기 domname·domstate 는 돎 · 쿨다운 기록 안 함)
#   시험용 갈아끼우기(AKM_*)는 root 의 systemd 환경에서만 들어옴(컨테이너가 못 넣음) · 설치·되돌리기 = 같은 폴더 install.sh · README.md
set -u -o pipefail
umask 077
export PATH=/usr/sbin:/usr/bin:/sbin:/bin
DOM_UUID='9f68c441-3359-4445-8ec5-a176b74672d3'     # virsh UUID(12/3 실측) — 바꾸는 virsh 명령은 이 값으로
DOM_NAME='90e193ca-9e71-49b1-86bb-6ade3e1ddcbd'     # virsh Name(UUID 대조용 + 로그 표시 · UGOS 가상 머신 앱이 붙인 이름)
CTR='akkome-desk'                                   # 창구 컨테이너
CTL="${AKM_VMCTL_DIR:-/volume1/docker/akkome/home/.akkome/vm-ctl}"   # 호스트 쪽 경로(존재·링크·realpath 확인만)
CIN="${AKM_VMCTL_DIR_IN:-/home/akkome/.akkome/vm-ctl}"                # 컨테이너 안 경로(파일 일은 여기서)
STATE="${AKM_VMCTL_STATE:-/var/lib/akm-vmctl}"
COOL="${AKM_VMCTL_COOL_SEC:-1800}"
WAIT="${AKM_VMCTL_WAIT_SEC:-120}"
STEP="${AKM_VMCTL_STEP_SEC:-5}"
STALE="${AKM_VMCTL_STALE_SEC:-600}"
KEEP_REQ=20
if [ -n "${AKM_AS:-}" ]; then AS=("$AKM_AS"); else AS=(timeout 20 docker exec -i -u 1001:100 "$CTR"); fi
if [ -n "${AKM_VIRSH:-}" ]; then VIRSH=("$AKM_VIRSH"); else VIRSH=(virsh -c qemu:///system); fi
if [ -n "${AKM_CTR_UP:-}" ]; then CTRUP=("$AKM_CTR_UP"); else CTRUP=(timeout 10 docker inspect -f '{{.State.Running}}' "$CTR"); fi
FLOCK="${AKM_FLOCK:-flock}"
SYSTEMCTL="${AKM_SYSTEMCTL:-systemctl}"
as() { "${AS[@]}" "$@"; }        # 컨테이너 안에서 akkome 으로
v() { "${VIRSH[@]}" "$@"; }
REQ="$CTL/restart.req"            # 호스트(확인만)
RIN="$CIN/restart.req"            # 컨테이너 안
DRY="${DRY:-0}"

mkdir -p "$STATE" && chmod 700 "$STATE"
[ -f "$STATE/DRY" ] && DRY=1
LOG="$STATE/vmctl.log"
log() { echo "$(date '+%F %T') $*" >> "$LOG"; }

exec 9> "$STATE/lock"
"$FLOCK" -n 9 || { log "다른 실행 중 — 건너뜀"; exit 0; }
T0=$(date +%s)
ID=""

# 요청을 못 지우거나 폴더가 수상하거나 창구가 꺼져 있으면 = path 유닛이 계속 터지지 않게 감시를 스스로 멈춤(총괄이 보고 다시 켬)
halt_watch() { log "🔴 감시를 멈춤(akm-vmctl.path) — $1 · 총괄 확인 뒤 systemctl start akm-vmctl.path"; "$SYSTEMCTL" --no-block stop akm-vmctl.path >/dev/null 2>&1 || true; }
still_there() { [ -e "$REQ" ] || [ -L "$REQ" ]; }

# 결과 JSON = root 가 글을 만들고(값은 숫자·고정 글뿐) 쓰기는 컨테이너 안에서 akkome 으로
result() {   # result <ok true|false> <why> [how] [before] [after]
    local ok="$1" why="${2//\"/\'}" how="${3:-}" before="${4:-}" after="${5:-}" name json
    name="${ID:-bad-$T0}"
    json=$(printf '{"id":"%s","ok":%s,"dry":%s,"how":"%s","before":"%s","after":"%s","why":"%s","at":"%s","sec":%s}' \
        "$name" "$ok" "$([ "$DRY" = 1 ] && echo true || echo false)" "$how" "$before" "$after" "$why" "$(date -u +%FT%TZ)" "$(( $(date +%s) - T0 ))")
    if ! printf '%s\n' "$json" | as sh -c 'umask 022; t="$1.tmp.$$"; cat > "$t" && mv -f -- "$t" "$1"' _ "$CIN/result-$name.json" 2>/dev/null; then log "결과 파일을 못 씀(컨테이너 안)"; fi
    log "결과 id=$name ok=$ok how=$how before=$before after=$after why=$why dry=$DRY"
}

still_there || exit 0
# ① 창구 컨테이너가 켜져 있어야 파일 일을 할 수 있음
if [ "$("${CTRUP[@]}" 2>/dev/null | tr -d '[:space:]')" != "true" ]; then halt_watch "창구 컨테이너($CTR)가 꺼져 있어 요청을 못 읽음(요청 파일은 남김)"; exit 0; fi
as true 2>/dev/null; ASRC=$?
if [ "$ASRC" -ne 0 ]; then halt_watch "컨테이너 안 실행 실패(docker exec rc=$ASRC$([ "$ASRC" = 124 ] && echo ' · 20초 무응답'))"; exit 0; fi
# ② 요청 폴더 = 고정 자리 · 링크 아님(호스트 쪽 stat · 덤 막이)
if [ -L "$CTL" ] || [ "$(realpath -e -- "$CTL" 2>/dev/null)" != "$CTL" ]; then halt_watch "요청 폴더가 링크이거나 다른 자리로 풀림"; exit 0; fi

# ③ 요청 꼴 — 링크·FIFO·장치 = 지우고 거절 · 읽기는 컨테이너 안에서 256바이트까지 · 5초 상한
if as test -L "$RIN" || ! as test -f "$RIN"; then
    as rm -f -- "$RIN" 2>/dev/null; result false '요청 파일 꼴이 달라요(링크·FIFO·장치)'
    still_there && halt_watch "요청 파일을 못 지움"; exit 0
fi
BODY=$(as timeout 5 head -c 256 -- "$RIN" 2>/dev/null | tr -d '\r\n') || BODY=""
as rm -f -- "$RIN" 2>/dev/null
if still_there; then halt_watch "요청 파일을 못 지움(컨테이너 안)"; exit 0; fi
if [ "${#BODY}" -gt 200 ]; then result false '요청 파일 꼴이 달라요(크기)'; exit 0; fi
RE='^[[:space:]]*\{[[:space:]]*"id"[[:space:]]*:[[:space:]]*([0-9]{1,9})[[:space:]]*,[[:space:]]*"at"[[:space:]]*:[[:space:]]*"([0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]{1,3})?Z)"[[:space:]]*\}[[:space:]]*$'
if [[ ! "$BODY" =~ $RE ]]; then result false '요청 글 꼴이 달라요(숫자 id·at 만 받음)'; exit 0; fi
ID="${BASH_REMATCH[1]}"; AT="${BASH_REMATCH[2]}"
ATS=$(date -u -d "$AT" +%s 2>/dev/null) || ATS=0
AGE=$(( T0 - ATS ))
if [ "$AGE" -gt "$STALE" ] || [ "$AGE" -lt -300 ]; then result false "요청이 낡았어요($(( AGE / 60 ))분 전 요청) — 다시 요청해 주세요(부팅 때 남은 요청 막이)"; exit 0; fi
printf '%s\n' "$BODY" > "$STATE/req.$ID"   # root 자리 사본(검증 끝난 글) · 최근 20개만
ls -1t "$STATE"/req.* 2>/dev/null | tail -n +$(( KEEP_REQ + 1 )) | xargs -r rm -f --

# ④ 대상 대조 = UUID 로 찾은 VM 의 이름이 고정 이름과 같아야 함(🔴 virsh domuuid 는 UUID 인자를 안 받음 · 12/3 나스 실측 rc=1 → domname <UUID> 로)
U=$(v domname "$DOM_UUID" 2>/dev/null | tr -d '[:space:]') || U=""
if [ "$U" != "$DOM_NAME" ]; then result false "대상 VM 을 못 찾았어요(UUID·이름 다름 · 바꾼 것 없음)"; exit 0; fi
BEFORE=$(v domstate "$DOM_UUID" 2>/dev/null | head -1 | tr -cd 'a-z ') || BEFORE=""
LAST=$(cat "$STATE/last" 2>/dev/null || echo 0); [[ "$LAST" =~ ^[0-9]+$ ]] || LAST=0
COOLING=0; [ $(( T0 - LAST )) -lt "$COOL" ] && COOLING=1

mark_last() { [ "$DRY" = 1 ] && return 0; echo "$T0" > "$STATE/last"; }   # DRY 는 쿨다운에 안 셈
act() { if [ "$DRY" = 1 ]; then log "DRY: virsh $* ($DOM_NAME)"; return 0; fi; v "$@" >> "$LOG" 2>&1; }
HOW=""; NOTE=""
if [ "$BEFORE" = "shut off" ]; then
    HOW=start_only
    if [ "$COOLING" = 1 ]; then NOTE='쿨다운 중이지만 VM 이 꺼져 있어 켜기만 했어요'; else mark_last; fi
elif [ "$COOLING" = 1 ]; then
    result false "쿨다운 — 마지막 재시작 뒤 $(( (T0 - LAST) / 60 ))분 · $(( (COOL - (T0 - LAST) + 59) / 60 ))분 뒤 다시"; exit 0
else
    mark_last   # 손대기 전에 적음 = 도중 실패도 쿨다운에 셈
    if [ "$BEFORE" = "running" ]; then
        act shutdown "$DOM_UUID" || true
        HOW=shutdown; t=0
        if [ "$DRY" != 1 ]; then
            while [ "$t" -lt "$WAIT" ]; do
                S=$(v domstate "$DOM_UUID" 2>/dev/null | head -1 | tr -cd 'a-z ') || S=""
                [ "$S" = "shut off" ] && break
                sleep "$STEP"; t=$(( t + STEP ))
            done
            S=$(v domstate "$DOM_UUID" 2>/dev/null | head -1 | tr -cd 'a-z ') || S=""
            if [ "$S" != "shut off" ]; then act destroy "$DOM_UUID" || true; HOW=forced; sleep 3; fi
        fi
    else
        act destroy "$DOM_UUID" || true; HOW="forced_from_${BEFORE// /_}"; sleep 3
    fi
fi
act start "$DOM_UUID"; RC=$?
if [ "$DRY" = 1 ]; then AFTER="$BEFORE"; else sleep 3; AFTER=$(v domstate "$DOM_UUID" 2>/dev/null | head -1 | tr -cd 'a-z ') || AFTER=""; fi
if [ "$RC" -eq 0 ] && { [ "$DRY" = 1 ] || [ "$AFTER" = "running" ]; }; then
    result true "$NOTE" "$HOW" "$BEFORE" "$AFTER"
else
    result false "다시 켜기 실패(start rc=$RC · 지금 $AFTER) — 나스 관리 화면에서 VM 을 확인해 주세요" "$HOW" "$BEFORE" "$AFTER"
fi
exit 0
