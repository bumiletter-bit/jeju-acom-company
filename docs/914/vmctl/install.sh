#!/bin/bash
# #1376 VM 재시작 호스트 부품 설치·되돌리기(나스 호스트에서 root 로 · 총괄이 대표 말을 받은 창에서)
#   sudo bash install.sh --dry        = 무엇을 할지만 출력(쓰기 0)
#   sudo bash install.sh              = 설치(이미 있는 파일이 다르면 덮지 않고 차이만 보이고 끝에 exit 2)
#   sudo bash install.sh --uninstall  = 감시 끔 + 유닛·스크립트 지움(기록 /var/lib/akm-vmctl 과 요청 폴더는 남김)
#   설치하는 것: /usr/local/sbin/akm-vm-restart.sh(755) · /etc/systemd/system/akm-vmctl.{path,service}(644)
#               요청 폴더 = 창구 컨테이너 안 /home/akkome/.akkome/vm-ctl(akkome 이 docker exec 로 만듦 · 0770 · 호스트 /volume1/docker/akkome/home/.akkome/vm-ctl) · 기록 /var/lib/akm-vmctl(root · 0700)
#   이미 깔린 판을 새 판으로 = sudo bash install.sh --uninstall → sudo bash install.sh(기록 자리·DRY 파일은 남아 그대로 DRY)
set -u
HERE="$(cd "$(dirname "$0")" && pwd)"
MODE=install
case "${1:-}" in --dry) MODE=dry ;; --uninstall) MODE=uninstall ;; "") ;; *) echo "모르는 인자: $1 (--dry | --uninstall)"; exit 1 ;; esac
CTL=/volume1/docker/akkome/home/.akkome/vm-ctl   # 호스트 쪽(확인만)
CIN=/home/akkome/.akkome/vm-ctl                  # 창구 컨테이너 안(만들기·지우기)
CTR=akkome-desk
STATE=/var/lib/akm-vmctl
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
say "요청 폴더 = 컨테이너 $CTR 안 $CIN(akkome 이 직접 만듦 · 0770) · 호스트 자리 $CTL"
# 🔴 #1376 C안 = 컨테이너가 쓸 수 있는 자리라 root 가 호스트 쪽에서 만들거나 chown 하지 않음 → 만들기·지우기·확인은 컨테이너 안에서 akkome 으로
#   (setpriv 1001 길은 이 나스에서 /volume1/docker/akkome 이 root 700 이라 못 지나감 = 12/3 설치 때 실측)
if ! command -v docker >/dev/null 2>&1 || [ "$(docker inspect -f '{{.State.Running}}' "$CTR" 2>/dev/null)" != "true" ]; then
    if [ "$MODE" = dry ]; then say "🔴 창구 컨테이너 $CTR 가 안 보여요 — 실제 설치는 여기서 멈춰요"; else echo "🔴 창구 컨테이너 $CTR 가 꺼져 있거나 docker 가 없어요 — 설치 멈춤"; exit 3; fi
fi
AS="timeout 20 docker exec -u 1001:100 $CTR"
if docker inspect "$CTR" -f '{{json .Mounts}}' 2>/dev/null | grep -q 'docker.sock'; then say "🔴 경고: 창구 컨테이너에 docker.sock 이 붙어 있어요(컨테이너가 호스트 docker 를 부를 수 있음 = 이 장치의 막이가 무의미) — 총괄 확인"; else say "확인: 창구 컨테이너에 docker.sock 없음"; fi
if [ -L "$CTL" ] || [ -L "$(dirname "$CTL")" ]; then echo "🔴 요청 폴더(또는 그 위 폴더)가 링크예요 — 설치 멈춤 · 지우고 다시"; exit 3; fi
do_ "$AS mkdir -p -m 0770 '$CIN'"
if [ "$MODE" != dry ]; then
    IN_OK=$($AS sh -c 'd="$1"; [ ! -L "$d" ] && [ "$(realpath -e -- "$d")" = "$d" ] && [ "$(stat -c %u -- "$d")" = 1001 ] && echo ok' _ "$CIN" 2>/dev/null)
    REAL=$(realpath -e -- "$CTL" 2>/dev/null)
    if [ "$IN_OK" != ok ] || [ -L "$CTL" ] || [ "$REAL" != "$CTL" ]; then echo "🔴 요청 폴더가 고정 자리·akkome 소유가 아니에요(컨테이너 안 확인 ${IN_OK:-실패} · 호스트 자리 ${REAL:-없음}) — 감시는 안 켬"; exit 3; fi
    PROBE=".probe-$$"; SAME=no
    if $AS sh -c 'umask 077; : > "$1"' _ "$CIN/$PROBE" 2>/dev/null; then [ -e "$CTL/$PROBE" ] && [ ! -L "$CTL/$PROBE" ] && SAME=yes; $AS rm -f -- "$CIN/$PROBE" 2>/dev/null; fi
    if [ "$SAME" != yes ]; then echo "🔴 컨테이너 안 $CIN 과 호스트 $CTL 이 같은 폴더가 아니에요(탐침 파일이 호스트에 안 보임) — 감시는 안 켬"; exit 3; fi
    say "확인: 컨테이너 안 $CIN = 진짜 폴더 · akkome(1001) 소유 · 탐침 파일로 호스트 $CTL 과 같은 폴더"
fi
if [ -e "$CTL/restart.req" ] || [ -L "$CTL/restart.req" ]; then say "남아 있던 요청 파일 지움(감시를 켜자마자 돌지 않게 · 컨테이너 안에서)"; do_ "$AS rm -f -- '$CIN/restart.req'"; fi

if [ "$DIFF" = 1 ]; then echo "🔴 다른 파일이 있어 감시는 켜지 않았어요 — 차이를 보고 손으로 정한 뒤 다시"; exit 2; fi
say "감시 켜기(akm-vmctl.path)"
do_ "systemctl daemon-reload && systemctl enable --now akm-vmctl.path"
[ "$MODE" = dry ] || systemctl --no-pager status akm-vmctl.path | head -5
say "끝 · 시험은 README.md 6번(DRY 시험) 순서대로 · 지금 DRY 파일: $([ -f "$STATE/DRY" ] && echo 있음 || echo 없음)"
exit 0
