# #1376 나스 VM 재시작 — 호스트 부품

창구(에이전트 오피스 · 대표 계정만)가 나스 VM(akkome-aside)을 다시 켜는 길.
컨테이너에는 나스 관리자 비번·열쇠를 주지 않는다. 컨테이너는 요청 파일만 쓰고, 호스트의 고정 스크립트가 VM 하나만 다시 켠다.

```
창구 scripts/desk/vm-restart.js request <지시> --check <pid>
  → (컨테이너) /home/akkome/.akkome/vm-ctl/restart.req   {"id":<지시>,"at":"<UTC ISO>"}
  → (호스트)   /volume1/docker/akkome/home/.akkome/vm-ctl/restart.req
  → akm-vmctl.path → akm-vmctl.service(하드닝) → /usr/local/sbin/akm-vm-restart.sh (root)
       flock · 요청 폴더가 고정 자리·링크 아님 · 요청 읽기·지우기·결과 쓰기는 uid 1001 로 내려서(setpriv)
       꼴 확인(숫자 id + at · 10분 넘게 낡으면 거절) · 못 지우면 감시를 스스로 멈춤
       UUID 대조 · 꺼져 있으면 쿨다운이어도 start 만 · 켜져 있으면 쿨다운 30분 → shutdown → 120초 → destroy → start
  → result-<id>.json(1001 이 씀) → 창구 wait 가 읽고 vm_heartbeat 새 pid 까지 확인
```

| 파일 | 설치 자리 |
|---|---|
| akm-vm-restart.sh | /usr/local/sbin/akm-vm-restart.sh (755 root) |
| akm-vmctl.service · akm-vmctl.path | /etc/systemd/system/ (644) |
| (폴더) 요청·결과 | /volume1/docker/akkome/home/.akkome/vm-ctl (uid 1001 이 직접 만듦 · 0770) |
| (폴더) 기록·쿨다운·DRY·요청 사본 | /var/lib/akm-vmctl (root 0700 · vmctl.log · last · DRY · req.<id> 최근 20개) |

대상 VM = 스크립트 안 `DOM_UUID`(9f68c441-… · virsh 명령은 전부 이 값) · `DOM_NAME`(90e193ca-… · 로그 표시만) — 12/3 `sudo virsh list --all`·`dominfo` 실측. VM 을 새로 만들면 UUID 를 고쳐야 한다(안 고치면 「UUID 다름」으로 안 건드림).

## 보안 구도 (#1376 워커1 점검 뒤)
- 요청 폴더는 컨테이너가 쓸 수 있다 → root 가 그 안에서 쓰기·chown·chmod 를 하면 링크를 따라 호스트 파일을 덮을 수 있음 → **그 안의 일은 전부 uid 1001(akkome) 로 내려서**(setpriv --reuid=1001 --regid=100 --clear-groups --no-new-privs) = 링크로 속여도 akkome 이 원래 할 수 있는 일뿐. root 로 하는 일 = virsh 와 /var/lib/akm-vmctl 뿐.
- 덤 막이 = 요청 폴더가 링크이거나 realpath 가 고정 자리와 다르면 감시를 멈추고 아무것도 안 함.
- 요청 읽기 = 1001 · `timeout 5 head -c 256` · 링크·FIFO·장치 파일은 읽지 않고 지움.
- 🔴 남는 한계 = 컨테이너 안에서 누가 요청 파일을 직접 쓰면 창구 도구의 대표 판정·pid 대조를 건너뜀 → 막이는 호스트 쿨다운 30분(최악 30분에 1번 재부팅) · **창구는 restart.req 를 Bash·Write 로 직접 쓰지 않는다**(창구 문서에 적음).

## 총괄이 나스에서 칠 순서 (대표 말을 받은 창에서 · 한가한 때)

0. 나스 /work 가 이 커밋을 받았는지: `sudo docker exec -u akkome akkome-desk git -C /work log -1 --oneline`
1. 리눅스에서 검증(이 PC 에서 못 만든 링크·FIFO 꼴까지): `sudo docker exec -u akkome akkome-desk node /work/scripts/verify-1376-vmctl.js` → 끝줄 「결과 n/n」 · 「건너뜀」 줄이 없어야 함
2. libvirt 유닛 이름 확인: `systemctl list-units --all --no-pager | grep -iE 'libvirt|virtqemu'` → `libvirtd.service` 가 있으면 akm-vmctl.service 의 `After=` 그대로(12/3 실측 = 있음)
3. 하드닝 아래서 virsh 가 되는지(쓰기 0): `sudo systemd-run --wait --pipe -p NoNewPrivileges=yes -p ProtectSystem=strict -p PrivateTmp=yes virsh -c qemu:///system domstate 9f68c441-3359-4445-8ec5-a176b74672d3` → `running` 이면 그대로 · 오류면 akm-vmctl.service 에서 `ProtectSystem=strict` 줄만 빼고 설치
4. 할 일 보기(쓰기 0): `cd /volume1/docker/akkome/work/docs/914/vmctl && sudo bash install.sh --dry`
5. 설치: `sudo bash install.sh` → 처음 설치면 **DRY 켜진 채**(/var/lib/akm-vmctl/DRY) · 「다름(덮지 않음)」·「링크예요」·「고정 자리가 아니에요」가 나오면 멈추고 본다
6. DRY 시험(가짜 요청 · VM 그대로 · at 은 지금 시각이어야 함):
   ```
   C=/volume1/docker/akkome/home/.akkome/vm-ctl
   sudo setpriv --reuid=1001 --regid=100 --clear-groups sh -c "printf '{\"id\":1,\"at\":\"%s\"}' \$(date -u +%Y-%m-%dT%H:%M:%SZ) > $C/restart.req"
   sleep 5; sudo cat $C/result-1.json                 # ok true · dry true
   sudo tail -5 /var/lib/akm-vmctl/vmctl.log           # DRY: virsh shutdown/start 9f68c441-…
   sudo virsh -c qemu:///system domstate 9f68c441-3359-4445-8ec5-a176b74672d3   # running 그대로
   sudo setpriv --reuid=1001 --regid=100 --clear-groups rm -f $C/result-1.json
   ```
   꼴 거절도 한 번: 같은 꼴로 `printf x > $C/restart.req` → result-bad-*.json ok false · 바꾼 것 0
7. (창구 도구 DRY) 에이전트 오피스 대표 계정으로 「VM 재부팅해 줘」 → plan 카드 → 「응」 → request → wait = 「시험(DRY) · VM 그대로」
8. 실제로 켜기: `sudo rm /var/lib/akm-vmctl/DRY` — 이 뒤부터 요청 = 진짜 재시작. 실물 1회는 대표 입회(08~09시 · 09:30 키워드 · 체험 번호 틱 피함) → 재시작 → vm_heartbeat 새 pid → 센터 간편 로그인 → UGOS 가상 머신 화면 상태 일치

## 되돌리기

- 감시만 끄기: `sudo systemctl disable --now akm-vmctl.path`
- 다 지우기: `sudo bash install.sh --uninstall`(유닛·스크립트 지움 · /var/lib/akm-vmctl 과 요청 폴더는 남김 → 필요 없으면 손으로)
- 잠깐 시험 모드로: `sudo touch /var/lib/akm-vmctl/DRY`
- 감시가 스스로 멈췄으면(로그 「🔴 감시를 멈춤」) = 까닭(요청 파일을 못 지움 · 요청 폴더가 링크)을 본 뒤 `sudo systemctl start akm-vmctl.path`

## 함정

- 요청 파일이 남아 있는 채로 감시를 켜면 바로 돈다 → install.sh 가 켜기 전에 1001 로 지움 · 부팅 때 남은 옛 요청은 at 이 10분 넘게 낡아 거절.
- 쿨다운 기록은 root 자리(컨테이너가 못 고침) · 켜져 있는 VM 에 손대기 전에 적으므로 도중 실패도 30분 셈 · 「꼴 다름·쿨다운·UUID 다름·낡음」 거절은 안 셈 · 꺼진 VM 켜기만은 쿨다운과 상관없이 됨.
- 🔴 정비로 VM 을 일부러 꺼 둘 때는 먼저 `sudo systemctl stop akm-vmctl.path`(꺼진 VM 은 요청이 오면 쿨다운과 상관없이 켜짐) · 끝나면 `sudo systemctl start akm-vmctl.path`.
- DRY 일 때는 쿨다운 기록(last)을 안 적음 = DRY 시험 뒤 바로 실제 요청 가능.
- 재부팅 뒤 2분은 [VM] 지시를 넣지 않는다(11/22 · 실행 창에 직전 명령이 남아 재부팅 2번).
- 나스 /run/libvirt/libvirt-sock 은 모든 사용자에게 열려 있다(srw-rw-rw- · 12/3 실측 · 이번 일과 별개 · 컨테이너에는 안 보임).
- 저장소 `.gitattributes` 에 이 폴더 eol=lf 줄이 없다 → install.sh 가 CR 을 떼고 설치(나스 /work 는 LF 로 받음).
