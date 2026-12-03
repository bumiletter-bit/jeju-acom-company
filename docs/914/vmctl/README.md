# #1376 나스 VM 재시작 — 호스트 부품

창구(에이전트 오피스 · 대표 계정만)가 나스 VM(akkome-aside)을 다시 켜는 길.
컨테이너에는 나스 관리자 비번·열쇠를 주지 않는다. 컨테이너는 요청 파일만 쓰고, 호스트의 고정 스크립트가 VM 하나만 다시 켠다.

```
창구 scripts/desk/vm-restart.js request <지시> --check <pid>
  → (컨테이너) /home/akkome/.akkome/vm-ctl/restart.req   {"id":<지시>,"at":"<UTC ISO>"}
  → (호스트)   /volume1/docker/akkome/home/.akkome/vm-ctl/restart.req   ← akm-vmctl.path 가 존재만 봄(root stat)
  → akm-vmctl.service(하드닝) → /usr/local/sbin/akm-vm-restart.sh (root)
       flock · 창구 컨테이너 켜짐 · 요청 폴더가 고정 자리·링크 아님(호스트 stat)
       요청 읽기·지우기·결과 쓰기 = docker exec -u 1001:100 akkome-desk(컨테이너 안 /home/akkome/.akkome/vm-ctl)
       꼴 확인(숫자 id + at · 10분 넘게 낡으면 거절) · 못 지우면·컨테이너 꺼짐이면 감시를 스스로 멈춤
       domname <UUID> = 고정 이름 · 꺼져 있으면 쿨다운이어도 start 만 · 켜져 있으면 쿨다운 30분 → shutdown → 120초 → destroy → start
  → result-<id>.json(컨테이너 안 akkome 이 씀) → 창구 wait 가 읽고 vm_heartbeat 새 pid 까지 확인
```

| 파일 | 설치 자리 |
|---|---|
| akm-vm-restart.sh | /usr/local/sbin/akm-vm-restart.sh (755 root) |
| akm-vmctl.service · akm-vmctl.path | /etc/systemd/system/ (644) |
| (폴더) 요청·결과 | 컨테이너 안 /home/akkome/.akkome/vm-ctl (akkome 이 docker exec 로 만듦 · 0770) = 호스트 /volume1/docker/akkome/home/.akkome/vm-ctl |
| (폴더) 기록·쿨다운·DRY·요청 사본 | /var/lib/akm-vmctl (root 0700 · vmctl.log · last · DRY · req.<id> 최근 20개) |

대상 VM = 스크립트 안 `DOM_UUID`(9f68c441-… · 바꾸는 virsh 명령은 전부 이 값) + `DOM_NAME`(90e193ca-… · `virsh domname <UUID>` 결과와 대조) — 12/3 실측. 🔴 `virsh domuuid` 는 UUID 인자를 안 받는다(rc=1) → 대조는 domname 으로. VM 을 새로 만들면 두 값을 고쳐야 한다(안 고치면 「UUID·이름 다름」으로 안 건드림).

## 보안 구도 (#1376 C안 · 12/3)
- 요청 폴더는 컨테이너가 쓸 수 있다 → root 가 호스트 쪽에서 그 안에 쓰거나 chown 하면 링크를 따라 호스트 파일을 덮을 수 있음 → **그 안의 일은 전부 `docker exec -u 1001:100 akkome-desk` 로 컨테이너 안에서** = 링크·FIFO 를 깔아도 컨테이너 네임스페이스 안에서만 풀려 호스트 파일엔 못 닿음. root 로 하는 일 = virsh 와 /var/lib/akm-vmctl 뿐 · 호스트 경로는 stat(존재·링크·realpath)만.
- 종전 「setpriv 로 uid 1001 로 내려 호스트 경로를 만짐」 길은 이 나스에서 /volume1/docker/akkome 이 root 700(ACL 도 1001 x 없음)이라 못 씀(12/3 첫 설치 때 막힘).
- docker exec 인자 = 고정 글 + 숫자 검증을 지난 id 뿐. 요청 읽기 = `timeout 5 head -c 256` · 링크·FIFO·장치는 읽지 않고 지움.
- 덤 막이 = 요청 폴더가 링크이거나 realpath 가 고정 자리와 다르면 감시를 멈추고 아무것도 안 함.
- 🔴 남는 한계 = 컨테이너 안에서 누가 요청 파일을 직접 쓰면 창구 도구의 대표 판정·pid 대조를 건너뜀 → 막이는 호스트 쿨다운 30분(최악 30분에 1번 재부팅) · **창구는 restart.req 를 Bash·Write 로 직접 쓰지 않는다**(창구 문서에 적음).
- 12/3 나스 실측(진짜 docker exec · 가짜 virsh · DRY) 9/9: 정상 · 꼴 거절 · 낡음 · 요청=링크(/etc/passwd) · 결과 자리=링크(/etc/hostname) · FIFO · 요청 폴더=링크(→ 감시 멈춤) · 호스트·컨테이너 /etc 해시 그대로 · 시험 폴더에 root 파일 0.

## 총괄이 나스에서 칠 순서 (대표 말을 받은 창에서 · 한가한 때 · 🔑 = sudo 비번)

0. 나스 /work 가 이 커밋을 받았는지: `sudo docker exec -u 1001:100 akkome-desk git -C /work log -1 --oneline`
1. 리눅스 검증: `sudo docker exec -u 1001:100 akkome-desk node /work/scripts/verify-1376-vmctl.js | tail -6` → 「결과 n/n」 · 「건너뜀」 줄 없음
2. libvirt 유닛: `systemctl list-units --all --no-pager | grep -iE 'libvirt|virtqemu'` → libvirtd.service 있음(12/3 실측)
3. 하드닝 아래 virsh·docker exec(쓰기 0):
   ```
   sudo systemd-run --wait --pipe -q -p NoNewPrivileges=yes -p ProtectSystem=strict -p PrivateTmp=yes virsh -c qemu:///system domname 9f68c441-3359-4445-8ec5-a176b74672d3
   sudo systemd-run --wait --pipe -q -p NoNewPrivileges=yes -p ProtectSystem=strict -p PrivateTmp=yes docker exec -u 1001:100 akkome-desk id
   ```
   → 이름 90e193ca-… · uid=1001(akkome) (12/3 실측 둘 다 됨) · 안 되면 akm-vmctl.service 의 ProtectSystem=strict 줄만 빼고 설치
4. (이미 깔린 옛 판이 있으면) 갈아 끼우기: `cd /volume1/docker/akkome/work/docs/914/vmctl && sudo bash install.sh --uninstall` (유닛·스크립트만 지움 · /var/lib/akm-vmctl 과 DRY 파일은 남음)
5. 할 일 보기: `sudo bash install.sh --dry` → 「이름 … 맞음」 · 새로 설치 3 · 「다름」 없어야 함
6. 설치: `sudo bash install.sh` → DRY 켜진 채(처음이면 만들고 · 남아 있으면 그대로) · 「다름」·「링크예요」·「고정 자리·akkome 소유가 아니에요」·「컨테이너가 꺼져」면 멈추고 본다 · `ls /var/lib/akm-vmctl/DRY` 로 DRY 확인
7. DRY 시험(가짜 요청 · VM 그대로):
   ```
   C=/home/akkome/.akkome/vm-ctl
   sudo docker exec -u 1001:100 akkome-desk sh -c "printf '{\"id\":1,\"at\":\"%s\"}' \$(date -u +%Y-%m-%dT%H:%M:%SZ) > $C/restart.req"
   sleep 5; sudo docker exec -u 1001:100 akkome-desk cat $C/result-1.json   # ok true · dry true
   sudo tail -5 /var/lib/akm-vmctl/vmctl.log                             # DRY: virsh shutdown/start 9f68c441-…
   sudo virsh -c qemu:///system domstate 9f68c441-3359-4445-8ec5-a176b74672d3   # running 그대로
   sudo docker exec -u 1001:100 akkome-desk rm -f $C/result-1.json
   ```
   꼴 거절도 한 번: `sudo docker exec -u 1001:100 akkome-desk sh -c "printf x > $C/restart.req"` → result-bad-*.json ok false · 바꾼 것 0 → 지우기
8. (창구 도구 DRY) 에이전트 오피스 대표 계정으로 「VM 재부팅해 줘」 → plan 카드 → 「응」 → request → wait = 「시험(DRY) · VM 그대로」
9. 실제로 켜기: `sudo rm /var/lib/akm-vmctl/DRY` — 이 뒤부터 요청 = 진짜 재시작. 실물 1회는 대표 입회(08~09시 · 09:30 키워드 · 체험 번호 틱 피함) → 재시작 → vm_heartbeat 새 pid → 센터 간편 로그인 → UGOS 가상 머신 화면 상태 일치

## 되돌리기

- 감시만 끄기: `sudo systemctl disable --now akm-vmctl.path`
- 다 지우기: `sudo bash install.sh --uninstall`(유닛·스크립트 지움 · /var/lib/akm-vmctl 과 요청 폴더는 남김 → 필요 없으면 손으로 · 요청 폴더는 `sudo docker exec -u 1001:100 akkome-desk rm -rf /home/akkome/.akkome/vm-ctl`)
- 잠깐 시험 모드로: `sudo touch /var/lib/akm-vmctl/DRY`
- 감시가 스스로 멈췄으면(로그 「🔴 감시를 멈춤」) = 까닭(요청 파일을 못 지움 · 요청 폴더가 링크 · 창구 컨테이너 꺼짐 · docker exec 실패)을 본 뒤 `sudo systemctl start akm-vmctl.path`

## 함정

- 요청 파일이 남아 있는 채로 감시를 켜면 바로 돈다 → install.sh 가 켜기 전에 컨테이너 안에서 지움 · 부팅 때 남은 옛 요청은 at 이 10분 넘게 낡아 거절.
- 창구 컨테이너가 꺼져 있으면 요청을 못 읽음 → 감시를 멈추고 요청 파일은 남김(컨테이너를 켠 뒤 감시를 다시 켜면 at 이 낡았으면 거절).
- 🔴 정비로 VM 을 일부러 꺼 둘 때는 먼저 `sudo systemctl stop akm-vmctl.path`(꺼진 VM 은 요청이 오면 쿨다운과 상관없이 켜짐) · 끝나면 `sudo systemctl start akm-vmctl.path`.
- 쿨다운 기록은 root 자리(컨테이너가 못 고침) · 켜져 있는 VM 에 손대기 전에 적으므로 도중 실패도 30분 셈 · 「꼴 다름·쿨다운·이름 다름·낡음」 거절과 DRY 는 안 셈.
- 12/3 실물 실측 = 대표 지시 → 창구 plan·request·wait(DRY) 정상 · DRY 끈 뒤 호스트 실물 재시작 17:24:19 shut off → 17:24:25 running(result sec 16) · VM 러너 새 pid 는 요청부터 약 75초 뒤(vm_heartbeat) → 창구 wait 기본 10분이면 넉넉.
- 창구 도구 쿨다운 = DRY 로 끝난 요청은 안 셈(호스트 결과 dry:true 확인된 것만 뺌) · 보냈는데 결과를 못 읽은 요청은 재시작으로 셈(안전 쪽) — 12/3 첫 판은 DRY 요청을 세어 2분 뒤 실물 요청을 「28분 남음」으로 막았음.
- C안(컨테이너 안에서 파일 일) 까닭 = 호스트에서 uid 1001 은 /volume1/docker/akkome(root 700 · ACL 도 1001 x 없음)을 못 지나감 → setpriv 1001 로 호스트 경로를 만지는 길이 막힘(12/3 첫 설치 때). ACL 을 바꾸는 길은 UGOS 가 되돌릴 수 있어 안 씀.
- `virsh domuuid` 는 UUID 인자를 안 받음(rc=1 · 이름만) → 대상 대조는 `virsh domname <UUID>` = 고정 이름으로.
- 🔴 깃 푸시마다 Render 회사 서버가 다시 켜짐(처리 중 지시가 잠깐 「순서 대기」로 보임) → 이 폴더처럼 나스 쪽만 바뀌는 수정은 총괄이 /tmp 로 직접 올려 시험하고, 푸시는 맨 끝에 한 번.
- 재부팅 뒤 2분은 [VM] 지시를 넣지 않는다(11/22 · 실행 창에 직전 명령이 남아 재부팅 2번).
- 나스 /run/libvirt/libvirt-sock 은 모든 사용자에게 열려 있다(srw-rw-rw- · 12/3 실측 · 이번 일과 별개 · 컨테이너에는 안 보임).
- 저장소 `.gitattributes` 에 이 폴더 eol=lf 줄이 없다 → install.sh 가 CR 을 떼고 설치(나스 /work 는 LF 로 받음).
