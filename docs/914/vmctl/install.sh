#!/bin/bash
# #1376 VM 재시작 호스트 부품 설치·되돌리기(나스 호스트에서 root 로 · 총괄이 대표 말을 받은 창에서)
#   sudo bash install.sh --dry        = 무엇을 할지만 출력(쓰기 0)
#   sudo bash install.sh              = 설치(이미 있는 파일이 다르면 덮지 않고 차이만 보이고 끝에 exit 2)
#   sudo bash install.sh --uninstall  = 감시 끔 + 유닛·스크립트 지움(기록 /var/lib/akm-vmctl 과 요청 폴더는 남김)
#   설치하는 것: /usr/local/sbin/akm-vm-restart.sh(755) · /etc/systemd/system/akm-vmctl.{path,service}(644)
#               요청 폴더 /volume1/docker/akkome/home/.akkome/vm-ctl(uid 1001 · 0770) · 기록 /var/lib/akm-vmctl(root · 0700)
set -u
HERE="$(cd "$(dirname "$0")" && pwd)"
MODE=install
case "${1:-}" in --dry) MODE=dry ;; --uninstall) MODE=uninstall ;; "") ;; *) echo "모르는 인자: $1 (--dry | --uninstall)"; exit 1 ;; esac
CTL=/volume1/docker/akkome/home/.akkome/vm-ctl
STATE=/var/lib/akm-vmctl
OWNER=1001
GROUP=100
SBIN=/usr/local/sbin/akm-vm-restart.sh
UNITD=/etc/systemd/system
DOM_UUID='9f68c441-3359-4445-8ec5-a176b74672d3'
DOM_NAME='90e193ca-9e71-49b1-86bb-6ade3e1ddcbd'
if [ "$MODE" != dry ] && [ "$(id -u)" -ne 0 ]; then echo "root 로 실행해 주세요(sudo bash $0 ${1:-})"; exit 1; fi
say() { echo "• $*"; }
do_() { if [ "$MODE" = dry ]; then echo "  (dry) $*"; else eval "$@"; fi; }

if [ "$MODE" = uninstall ]; then
    say "감시 끄기 · 유닛·스크립트 지우기"
    systemctl disable --now akm-vmctl.path 2>/dev/null || true
    rm -f "$UNITD/akm-vmctl.path" "$UNITD/akm-vmctl.service" "$SBIN"
    systemctl daemon-reload
    say "남김: $STATE(기록·쿨다운) · $CTL(요청·결과 파일) — 필요 없으면 손으로 지움"
    exit 0
fi

DIFF=0
# put <원본> <대상> <권한> — 줄 끝 CR 은 떼고 비교·설치(윈도우에서 받은 파일 대비)
put() {
    local src="$1" dst="$2" mode="$3" tmp
    tmp=$(mktemp); tr -d '\r' < "$src" > "$tmp"
    if [ -e "$dst" ]; then
        if cmp -s "$tmp" "$dst"; then say "같음(그대로): $dst"; rm -f "$tmp"; return 0; fi
        say "🔴 다름(덮지 않음): $dst"; diff -u "$dst" "$tmp" | head -40; DIFF=1; rm -f "$tmp"; return 0
    fi
    say "새로 설치: $dst ($mode)"
    if [ "$MODE" = dry ]; then rm -f "$tmp"; return 0; fi
    install -m "$mode" -o root -g root "$tmp" "$dst"; rm -f "$tmp"
}

say "대상 VM 확인(읽기만)"
if command -v virsh >/dev/null 2>&1; then
    U=$(virsh -c qemu:///system domname "$DOM_UUID" 2>/dev/null | tr -d '[:space:]'); S=$(virsh -c qemu:///system domstate "$DOM_UUID" 2>/dev/null | head -1)
    echo "  UUID $DOM_UUID → 이름 ${U:-못 읽음}(기대 $DOM_NAME$([ "$U" = "$DOM_NAME" ] && echo ' · 맞음' || echo ' · 🔴 다름')) · 상태 ${S:-못 읽음}"
else echo "  virsh 없음"; fi

put "$HERE/akm-vm-restart.sh" "$SBIN" 755
put "$HERE/akm-vmctl.service" "$UNITD/akm-vmctl.service" 644
put "$HERE/akm-vmctl.path" "$UNITD/akm-vmctl.path" 644

say "기록 자리 $STATE(root 0700)"
if [ ! -d "$STATE" ]; then
    do_ "mkdir -p '$STATE' && chmod 700 '$STATE' && touch '$STATE/DRY'"
    say "처음 설치 = DRY 켜진 채($STATE/DRY · virsh 로 바꾸는 명령은 로그만) → 시험 뒤 rm $STATE/DRY 로 실제 켜기"
else say "이미 있음(DRY 파일: $([ -f "$STATE/DRY" ] && echo 있음 || echo 없음 = 실제로 돎))"; fi
say "요청 폴더 $CTL(uid $OWNER 가 직접 만듦 · 0770 · root chown 0)"
# 🔴 #1376 점검 2 = 컨테이너가 쓸 수 있는 자리라 root 로 chown·chmod 하면 링크를 따라 호스트 파일 주인을 바꿀 수 있음 → 링크면 멈춤 · 만들기·지우기는 uid 1001 로
if ! command -v setpriv >/dev/null 2>&1; then
    if [ "$MODE" = dry ]; then say "🔴 setpriv 없음 — 실제 설치는 여기서 멈춰요"; else echo "🔴 setpriv 없음 — 설치 멈춤(요청 폴더 일은 uid 1001 로 내려서 해야 함)"; exit 3; fi
fi
AS1="setpriv --reuid=$OWNER --regid=$GROUP --clear-groups --no-new-privs --"
if [ -L "$CTL" ] || [ -L "$(dirname "$CTL")" ]; then echo "🔴 요청 폴더(또는 그 위 폴더)가 링크예요 — 설치 멈춤 · 지우고 다시"; exit 3; fi
do_ "$AS1 mkdir -p -m 0770 '$CTL'"
if [ "$MODE" != dry ]; then
    REAL=$(realpath -e -- "$CTL" 2>/dev/null); OWN=$(stat -c %u -- "$CTL" 2>/dev/null)
    if [ -L "$CTL" ] || [ "$REAL" != "$CTL" ] || [ "$OWN" != "$OWNER" ]; then echo "🔴 요청 폴더가 고정 자리·uid $OWNER 가 아니에요(자리 $REAL · 주인 $OWN) — 감시는 안 켬"; exit 3; fi
fi
if [ -e "$CTL/restart.req" ] || [ -L "$CTL/restart.req" ]; then say "남아 있던 요청 파일 지움(감시를 켜자마자 돌지 않게 · uid $OWNER 로)"; do_ "$AS1 rm -f -- '$CTL/restart.req'"; fi

if [ "$DIFF" = 1 ]; then echo "🔴 다른 파일이 있어 감시는 켜지 않았어요 — 차이를 보고 손으로 정한 뒤 다시"; exit 2; fi
say "감시 켜기(akm-vmctl.path)"
do_ "systemctl daemon-reload && systemctl enable --now akm-vmctl.path"
[ "$MODE" = dry ] || systemctl --no-pager status akm-vmctl.path | head -5
say "끝 · 시험은 README.md 6번(DRY 시험) 순서대로 · 지금 DRY 파일: $([ -f "$STATE/DRY" ] && echo 있음 || echo 없음)"
exit 0
