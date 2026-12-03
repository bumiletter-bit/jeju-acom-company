// #1376 검증 — VM 재시작 호스트 스크립트(docs/914/vmctl/akm-vm-restart.sh) · 창구 도구(scripts/desk/vm-restart.js) · vm-watch 정해진 일 aside_recycle
//   실DB 0 · 나스 0 · VM 0 · 네트워크 0 · 가짜 virsh·flock(임시 bin) · 가짜 DB(M.q) · 임시 홈
//   사용: node scripts/verify-1376-vmctl.js   (bash 필요 · 윈도우는 Git Bash)
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), cp = require('child_process');
const ROOT = process.env.V1376_ROOT || path.resolve(__dirname, '..');   // 리눅스(나스 컨테이너)에서 고친 판을 /tmp 에서 돌릴 때 = V1376_ROOT=/work
const T = fs.mkdtempSync(path.join(os.tmpdir(), 'v1376-'));
const HOMED = path.join(T, 'home'); fs.mkdirSync(path.join(HOMED, '.akkome'), { recursive: true });
process.env.USERPROFILE = HOMED; process.env.HOME = HOMED;
let pass = 0, fail = 0;
const ok = (name, cond, extra) => { if (cond) { pass++; console.log('  ✓ ' + name); } else { fail++; console.log('  ✗ ' + name + (extra ? ' · ' + extra : '')); } };
const P = p => p.replace(/\\/g, '/');

// ── A. 호스트 스크립트(가짜 virsh·flock·systemctl · 1001 대역 = AKM_AS 가짜 감싸개) ──
const SH = path.join(ROOT, 'docs', '914', 'vmctl', 'akm-vm-restart.sh');
const UUID = '9f68c441-3359-4445-8ec5-a176b74672d3', NAME = '90e193ca-9e71-49b1-86bb-6ade3e1ddcbd';
const BIN = path.join(T, 'bin'), CTL = path.join(T, 'ctl'), ST = path.join(T, 'state'), FK = path.join(T, 'fake'), ROOTF = path.join(T, 'rootzone');
for (const d of [BIN, CTL, ST, FK, ROOTF]) fs.mkdirSync(d, { recursive: true });
// 가짜 virsh(12/3 나스 실측 꼴): domuuid 는 이름만 받음(UUID 면 rc=1) · domname 은 UUID 를 받아 이름(FK/name) · shutdown 은 FK/stop_ok 가 있을 때만 꺼짐
fs.writeFileSync(path.join(BIN, 'virsh'), `#!/bin/bash
echo "$*" >> "${P(FK)}/calls"
case "$1" in
 domuuid) [ "$2" = "${NAME}" ] && { echo "${UUID}"; exit 0; }; echo "error: failed to get domain '$2'" >&2; exit 1 ;;
 domname) [ "$2" = "${UUID}" ] && { cat "${P(FK)}/name"; exit 0; }; echo "error: failed to get domain '$2'" >&2; exit 1 ;;
 domstate) cat "${P(FK)}/state" ;;
 shutdown) [ -f "${P(FK)}/stop_ok" ] && echo "shut off" > "${P(FK)}/state" ;;
 destroy) echo "shut off" > "${P(FK)}/state" ;;
 start) [ -f "${P(FK)}/start_fail" ] && exit 1; echo "running" > "${P(FK)}/state" ;;
esac
exit 0
`);
fs.writeFileSync(path.join(BIN, 'flock'), `#!/bin/bash\n[ -f "${P(FK)}/flock_busy" ] && exit 1\nexit 0\n`);
fs.writeFileSync(path.join(BIN, 'ctrup'), `#!/bin/bash\n[ -f "${P(FK)}/ctr_down" ] && echo false || echo true\n`);
fs.writeFileSync(path.join(BIN, 'systemctl'), `#!/bin/bash\necho "$*" >> "${P(FK)}/systemctl"\nexit 0\n`);
// 1001 대역: 부른 명령을 as_calls 에 적고 그대로 실행 · FK/rm_fail 이면 rm 을 헛돌림(못 지우는 꼴)
fs.writeFileSync(path.join(BIN, 'as1001'), `#!/bin/bash\necho "$*" >> "${P(FK)}/as_calls"\nif [ -f "${P(FK)}/as_fail" ]; then exit 1; fi\nif [ "$1" = true ] && [ -f "${P(FK)}/as_timeout" ]; then exit 124; fi\nif [ "$1" = rm ] && [ -f "${P(FK)}/rm_fail" ]; then exit 1; fi\nexec "$@"\n`);
for (const b of ['virsh', 'flock', 'systemctl', 'as1001', 'ctrup']) fs.chmodSync(path.join(BIN, b), 0o755);   // 🔴 리눅스는 실행 권한이 없으면 「허가 거부」(나스 컨테이너 45/69 원인 · 윈도우는 안 따짐)
const reset = (o = {}) => {
    for (const f of ['calls', 'stop_ok', 'start_fail', 'flock_busy', 'systemctl', 'as_calls', 'rm_fail', 'as_fail', 'ctr_down', 'as_timeout']) try { fs.unlinkSync(path.join(FK, f)); } catch (e) { /* 없음 */ }
    fs.writeFileSync(path.join(FK, 'name'), (o.name || NAME) + '\n'); fs.writeFileSync(path.join(FK, 'state'), (o.state || 'running') + '\n');
    if (o.stopOk) fs.writeFileSync(path.join(FK, 'stop_ok'), ''); if (o.startFail) fs.writeFileSync(path.join(FK, 'start_fail'), ''); if (o.busy) fs.writeFileSync(path.join(FK, 'flock_busy'), ''); if (o.rmFail) fs.writeFileSync(path.join(FK, 'rm_fail'), '');
    if (o.clearLast !== false) try { fs.unlinkSync(path.join(ST, 'last')); } catch (e) { /* 없음 */ }
    try { fs.unlinkSync(path.join(ST, 'DRY')); } catch (e) { /* 없음 */ }
    for (const f of fs.readdirSync(CTL)) fs.rmSync(path.join(CTL, f), { force: true, recursive: true });
};
const rd = f => { try { return fs.readFileSync(path.join(FK, f), 'utf8').trim().split('\n').filter(Boolean); } catch (e) { return []; } };
const calls = () => rd('calls'), changing = () => calls().filter(c => /^(shutdown|destroy|start|reboot|undefine)/.test(c));
const iso = ms => new Date(ms).toISOString();
const req = body => fs.writeFileSync(path.join(CTL, 'restart.req'), body);
const good = id => req(JSON.stringify({ id, at: iso(Date.now()) }));
const runSh = (env = {}) => cp.spawnSync('bash', [P(SH)], { env: Object.assign({}, process.env, { AKM_VIRSH: P(path.join(BIN, 'virsh')), AKM_FLOCK: P(path.join(BIN, 'flock')), AKM_SYSTEMCTL: P(path.join(BIN, 'systemctl')), AKM_AS: P(path.join(BIN, 'as1001')), AKM_VMCTL_DIR: P(CTL), AKM_VMCTL_DIR_IN: P(CTL), AKM_CTR_UP: P(path.join(BIN, 'ctrup')), AKM_VMCTL_STATE: P(ST), AKM_VMCTL_WAIT_SEC: '2', AKM_VMCTL_STEP_SEC: '1' }, env), encoding: 'utf8', timeout: 60000 });
const resOf = id => { try { return JSON.parse(fs.readFileSync(path.join(CTL, `result-${id}.json`), 'utf8')); } catch (e) { return null; } };
const badRes = () => fs.readdirSync(CTL).filter(n => /^result-bad-/.test(n)).map(n => JSON.parse(fs.readFileSync(path.join(CTL, n), 'utf8')));
const halted = () => rd('systemctl').some(l => /stop akm-vmctl\.path/.test(l));
// 링크 만들기(윈도우는 개발자 모드가 아니면 안 될 수 있음 → 그 단언은 「건너뜀」으로 셈하지 않고 알림)
let skips = [];
const mkLink = (target, at, type) => { try { fs.symlinkSync(target, at, type); return true; } catch (e) { return false; } };

console.log('── A. 호스트 스크립트');
{
    reset(); let r = runSh();
    ok('요청 없음 = 아무것도 안 함(virsh 0)', r.status === 0 && calls().length === 0 && fs.readdirSync(CTL).length === 0, r.stderr);
    reset(); req('{"id":"1; reboot","at":"' + iso(Date.now()) + '"}'); r = runSh();
    let b = badRes();
    ok('꼴 다른 요청(숫자 id 아님) = 지우고 거절 · virsh 0', b.length === 1 && b[0].ok === false && /꼴/.test(b[0].why) && !fs.existsSync(path.join(CTL, 'restart.req')) && calls().length === 0, JSON.stringify(b) + r.stderr);
    reset(); req(JSON.stringify({ id: 12, at: iso(Date.now()), cmd: 'virsh destroy x' })); runSh(); b = badRes();
    ok('id·at 말고 다른 칸 = 거절', b.length === 1 && b[0].ok === false && calls().length === 0);
    reset(); req('{"id":12}'); runSh(); b = badRes();
    ok('at 없음 = 거절', b.length === 1 && b[0].ok === false && calls().length === 0);
    reset(); req('{"id":1,"at":"' + iso(Date.now()) + '"' + ' '.repeat(300) + '}'); runSh(); b = badRes();
    ok('200바이트 넘음 = 거절(읽기는 256바이트까지)', b.length === 1 && /크기/.test(b[0].why) && calls().length === 0 && rd('as_calls').some(l => /^timeout 5 head -c 256 /.test(l)));
    reset(); req(JSON.stringify({ id: 4010, at: iso(Date.now() - 20 * 60000) })); runSh(); let x = resOf(4010);
    ok('20분 지난 요청(부팅 때 남은 꼴) = 낡음 거절 · virsh 0', x && x.ok === false && /낡았어요/.test(x.why) && calls().length === 0, JSON.stringify(x));
    reset(); good(4001); r = runSh({ DRY: '1' }); x = resOf(4001);
    ok('DRY=1 = 결과 ok·dry · 바꾸는 virsh 0(읽기 domname·domstate 만 · UUID 로 · domuuid 안 씀)', x && x.ok === true && x.dry === true && changing().length === 0 && calls().includes('domname ' + UUID) && calls().includes('domstate ' + UUID) && !calls().some(c => c.startsWith('domuuid')), JSON.stringify([x, calls()]) + r.stderr);
    ok('요청 파일은 1001 로 지움 · root 자리 사본 req.4001', !fs.existsSync(path.join(CTL, 'restart.req')) && fs.existsSync(path.join(ST, 'req.4001')) && rd('as_calls').some(l => l.startsWith('rm -f -- ')));
    ok('결과 파일도 1001 로 씀(sh -c … 결과 경로)', rd('as_calls').some(l => /^sh -c .* _ .*result-4001\.json$/.test(l)));
    const logTxt = fs.readFileSync(path.join(ST, 'vmctl.log'), 'utf8');
    ok('DRY 로그 = virsh shutdown·start <UUID>', logTxt.includes(`DRY: virsh shutdown ${UUID}`) && logTxt.includes(`DRY: virsh start ${UUID}`));
    ok('DRY 는 쿨다운 기록(last)을 안 적음', !fs.existsSync(path.join(ST, 'last')));
    reset({ clearLast: false }); fs.writeFileSync(path.join(ST, 'last'), String(Math.floor(Date.now() / 1000))); good(4002); runSh({ DRY: '1' }); x = resOf(4002);
    ok('쿨다운 30분(켜져 있음) = 거절 · 바꾸는 virsh 0', x && x.ok === false && /쿨다운/.test(x.why) && changing().length === 0, JSON.stringify(x));
    reset({ clearLast: false, state: 'shut off' }); fs.writeFileSync(path.join(ST, 'last'), String(Math.floor(Date.now() / 1000))); good(4011); runSh(); x = resOf(4011);
    ok('쿨다운 중이어도 꺼져 있으면 start 만 · why 에 그 글', x && x.ok === true && x.how === 'start_only' && /꺼져 있어 켜기만/.test(x.why) && JSON.stringify(changing()) === JSON.stringify([`start ${UUID}`]), JSON.stringify([x, changing()]));
    reset({ stopOk: true }); good(4003); runSh(); x = resOf(4003);
    ok('켜져 있음 + 정상 종료 = shutdown → start · after running', x && x.ok && x.how === 'shutdown' && x.after === 'running' && JSON.stringify(changing()) === JSON.stringify([`shutdown ${UUID}`, `start ${UUID}`]), JSON.stringify([x, changing()]));
    reset(); good(4004); runSh(); x = resOf(4004);
    ok('120초(시험 2초) 안 안 꺼짐 = destroy → start · forced', x && x.ok && x.how === 'forced' && JSON.stringify(changing()) === JSON.stringify([`shutdown ${UUID}`, `destroy ${UUID}`, `start ${UUID}`]));
    reset({ state: 'shut off' }); good(4005); runSh(); x = resOf(4005);
    ok('꺼져 있던 VM = start 만', x && x.ok && x.how === 'start_only' && JSON.stringify(changing()) === JSON.stringify([`start ${UUID}`]));
    reset({ name: 'other-vm' }); good(4006); runSh(); x = resOf(4006);
    ok('UUID 로 찾은 VM 이름이 다름 = 안 건드림 · 쿨다운에도 안 셈', x && x.ok === false && /UUID/.test(x.why) && changing().length === 0 && !fs.existsSync(path.join(ST, 'last')));
    reset({ startFail: true, stopOk: true }); good(4007); runSh(); x = resOf(4007);
    ok('start 실패 = ok false + 관리 화면 안내 · 쿨다운엔 셈', x && x.ok === false && /다시 켜기 실패/.test(x.why) && fs.existsSync(path.join(ST, 'last')));
    reset({ busy: true }); good(4008); runSh();
    ok('다른 실행 중(flock) = 손 안 댐 · 요청 그대로', fs.existsSync(path.join(CTL, 'restart.req')) && calls().length === 0 && !resOf(4008));
    reset(); fs.writeFileSync(path.join(ST, 'DRY'), ''); good(4009); runSh(); x = resOf(4009);
    ok('root 파일 STATE/DRY = DRY', x && x.dry === true && changing().length === 0);
    reset(); fs.writeFileSync(path.join(FK, 'as_fail'), ''); good(4016); runSh();
    ok('컨테이너 안 실행 실패(docker exec) = 로그 · 감시 멈춤 · virsh 0', halted() && calls().length === 0 && /docker exec/.test(fs.readFileSync(path.join(ST, 'vmctl.log'), 'utf8')));
    reset(); fs.writeFileSync(path.join(FK, 'as_timeout'), ''); good(4018); runSh();
    ok('컨테이너 무응답(timeout rc 124) = 감시 멈춤 · 로그 「20초 무응답」 · virsh 0', halted() && calls().length === 0 && /rc=124 · 20초 무응답/.test(fs.readFileSync(path.join(ST, 'vmctl.log'), 'utf8')));
    reset(); fs.writeFileSync(path.join(FK, 'ctr_down'), ''); good(4017); runSh();
    ok('창구 컨테이너 꺼짐 = 감시 멈춤 · 요청 파일 남김 · 컨테이너 일 0 · virsh 0', halted() && calls().length === 0 && fs.existsSync(path.join(CTL, 'restart.req')) && rd('as_calls').length === 0);
    reset({ rmFail: true }); good(4012); runSh();
    ok('요청 파일을 못 지움 = 감시를 스스로 멈춤(systemctl stop akm-vmctl.path) · virsh 0', halted() && calls().length === 0 && !resOf(4012), rd('systemctl').join('|'));
    reset(); for (let i = 0; i < 25; i++) { const f = path.join(ST, 'req.' + (9000 + i)); fs.writeFileSync(f, 'x'); fs.utimesSync(f, new Date(Date.now() - (60 + i) * 60000), new Date(Date.now() - (60 + i) * 60000)); }
    good(4013); runSh({ DRY: '1' });
    ok('root 자리 요청 사본 = 최근 20개만', fs.readdirSync(ST).filter(n => /^req\./.test(n)).length === 20 && fs.existsSync(path.join(ST, 'req.4013')));

    // 링크·FIFO 공격 재현 — 「root 대역 파일」(ROOTF/secret)이 안 바뀌고 안 지워지고 주인 바뀜 명령이 없어야 함
    const SECRET = path.join(ROOTF, 'secret'); fs.writeFileSync(SECRET, 'ROOT-ONLY\n');
    reset(); if (mkLink(SECRET, path.join(CTL, 'restart.req'), 'file')) { runSh(); b = badRes();
        ok('요청 파일이 링크(호스트 파일로) = 링크로 보고 거절 · 링크만 지움 · 원본 그대로', b.length === 1 && /링크/.test(b[0].why) && fs.readFileSync(SECRET, 'utf8') === 'ROOT-ONLY\n' && calls().length === 0);
    } else skips.push('요청 파일 링크');
    reset(); fs.chmodSync(SECRET, 0o444); good(4014);
    if (mkLink(SECRET, path.join(CTL, 'result-4014.json'), 'file')) { runSh({ DRY: '1' });
        const st = fs.lstatSync(path.join(CTL, 'result-4014.json'));
        ok('결과 자리에 깔린 링크 = 링크를 바꿔치기만(원본 안 덮음) · 원본 그대로', fs.readFileSync(SECRET, 'utf8') === 'ROOT-ONLY\n' && !st.isSymbolicLink() && resOf(4014) && resOf(4014).ok === true);
    } else skips.push('결과 자리 링크');
    fs.chmodSync(SECRET, 0o644);
    reset(); const CTL2 = path.join(T, 'ctl-real'); fs.mkdirSync(CTL2, { recursive: true }); const LCTL = path.join(T, 'ctl-link');
    try { fs.rmSync(LCTL, { force: true, recursive: true }); } catch (e) { /* 없음 */ }
    if (mkLink(CTL2, LCTL, 'junction')) { fs.writeFileSync(path.join(CTL2, 'restart.req'), JSON.stringify({ id: 4015, at: iso(Date.now()) })); runSh({ AKM_VMCTL_DIR: P(LCTL) });
        ok('요청 폴더가 링크(정션) = 감시 멈춤 · 아무것도 안 함', halted() && calls().length === 0 && fs.readdirSync(CTL2).every(n => !/^result-/.test(n)) && fs.existsSync(path.join(CTL2, 'restart.req')));
    } else skips.push('요청 폴더 링크');
    reset(); let fifo = false; try { cp.execFileSync('bash', ['-c', `mkfifo "${P(path.join(CTL, 'restart.req'))}"`]); fifo = fs.lstatSync(path.join(CTL, 'restart.req')).isFIFO(); } catch (e) { fifo = false; }
    if (fifo) { const t0 = Date.now(); runSh(); b = badRes(); ok('FIFO 요청 = 안 기다리고 거절', Date.now() - t0 < 15000 && b.length === 1 && calls().length === 0); } else skips.push('FIFO(이 PC 에 mkfifo 없음)');

    const src = fs.readFileSync(SH, 'utf8'), lines = src.split('\n').filter(l => !/^\s*#/.test(l));
    const ctlOps = lines.filter(l => /(\$CTL|\$REQ|\$RIN|\$CIN|"\$f"|\$1\.tmp)/.test(l) && /\b(rm|mv|chown|chmod|cat\s*>|>\s*"\$|tee|cp|ln|mkdir|touch|head)\b/.test(l));
    ok('정적: 요청 폴더 쓰기·읽기 명령은 전부 as(컨테이너 안 akkome) 거쳐서 · 기본 as = docker exec -i -u akkome akkome-desk' + (/AS=\(timeout 20 docker exec -i -u 1001:100 "\$CTR"\)/.test(src) && /CTRUP=\(timeout 10 docker inspect /.test(src) && /^CTR='akkome-desk'/m.test(src) ? '' : ' 🔴 기본 as 꼴 다름'), ctlOps.length > 0 && ctlOps.every(l => /\bas (rm|timeout|sh)\b/.test(l)), ctlOps.filter(l => !/\bas (rm|timeout|sh)\b/.test(l)).join(' ‖ '));
    ok('정적: 스크립트 어디에도 chown 없음 · chmod 는 root 자리 $STATE 만', !/\bchown\b/.test(lines.join('\n')) && lines.filter(l => /\bchmod\b/.test(l)).every(l => /\$STATE/.test(l)));
    ok('정적: virsh 는 UUID 로만(이름 DOM_NAME 은 로그에만)', !/\bv (shutdown|destroy|start|domstate|domname|domuuid) "\$DOM_NAME"/.test(src) && /act start "\$DOM_UUID"/.test(src) && /set -u -o pipefail/.test(src) && /^export PATH=\/usr\/sbin:\/usr\/bin:\/sbin:\/bin$/m.test(src));
    ok('줄 끝 CR 없음(리눅스 실행)', !/\r/.test(src) && !/\r/.test(fs.readFileSync(path.join(ROOT, 'docs', '914', 'vmctl', 'install.sh'), 'utf8')));
    const sh2 = cp.spawnSync('bash', ['-n', P(SH)], { encoding: 'utf8' }), sh3 = cp.spawnSync('bash', ['-n', P(path.join(ROOT, 'docs', '914', 'vmctl', 'install.sh'))], { encoding: 'utf8' });
    ok('bash -n 문법(스크립트·install.sh)', sh2.status === 0 && sh3.status === 0, sh2.stderr + sh3.stderr);
    const insSrc = fs.readFileSync(path.join(ROOT, 'docs', '914', 'vmctl', 'install.sh'), 'utf8');
    ok('install.sh: 요청 폴더에 root chown 없음 · 컨테이너 안 akkome 으로 mkdir · 링크면 멈춤', !/chown[^\n]*CTL/.test(insSrc) && /\$AS mkdir -p -m 0770 '\$CIN'/.test(insSrc) && /AS="timeout 20 docker exec -u 1001:100 \$CTR"/.test(insSrc) && /docker\.sock/.test(insSrc) && /PROBE=".probe-\$\$"/.test(insSrc) && /탐침 파일로 호스트/.test(insSrc) && !/-u akkome/.test(insSrc) && !/setpriv --reuid/.test(insSrc) && /\[ -L "\$CTL" \]/.test(insSrc));
    const svc = fs.readFileSync(path.join(ROOT, 'docs', '914', 'vmctl', 'akm-vmctl.service'), 'utf8');
    ok('서비스 하드닝(NoNewPrivileges·ProtectSystem=strict·ReadWritePaths·PrivateTmp) · After=libvirtd.service', /NoNewPrivileges=yes/.test(svc) && /ProtectSystem=strict/.test(svc) && /^ReadWritePaths=-\/var\/lib\/akm-vmctl$/m.test(svc) && /PrivateTmp=yes/.test(svc) && /After=libvirtd\.service docker\.service/.test(svc));
    const ins = cp.spawnSync('bash', [P(path.join(ROOT, 'docs', '914', 'vmctl', 'install.sh')), '--dry'], { encoding: 'utf8' });
    ok('install.sh --dry = 쓰기 0(할 일만 출력)', ins.status === 0 && /\(dry\)/.test(ins.stdout), ins.stdout.slice(-400) + ins.stderr);
}

// ── B. 창구 도구 ──
console.log('── B. 창구 도구 vm-restart.js');
(async () => {
    const DIRC = path.join(T, 'deskctl'); fs.mkdirSync(DIRC); process.env.AKM_VMCTL_DIR = DIRC;
    const V = require(path.join(ROOT, 'scripts', 'desk', 'vm-restart.js'));
    const NOW = Date.UTC(2026, 11, 3, 6, 0, 0);   // KST 15:00
    const mk = (o = {}) => {
        const st = { inserts: [], audits: [], hands: [], now: o.now || NOW, hb: o.hb === undefined ? { at: new Date(NOW - 60000).toISOString(), pid: 1111, state: 'idle', commit_free_mb: 4200, center: { state: 'ok', store: '제주아꼼이네' } } : o.hb };
        const user = o.user || { role: 'admin', position: '대표', alive: true }, ostatus = o.status || '처리중';
        const M = { db: {}, now: () => st.now, sleep: async ms => { st.now += ms; if (o.onSleep) o.onSleep(st); }, audit: async (a, id, c) => { st.audits.push([a, id, c]); },
            q: async (sql, p) => {
                if (/FROM pending_orders p LEFT JOIN users/.test(sql)) return { rows: [{ id: p[0], status: ostatus, created_by_id: 1, role: user.role, position: user.position, alive: user.alive !== false }] };
                if (/key = 'vm_heartbeat'/.test(sql)) return { rows: st.hb ? [{ value: st.hb }] : [] };
                if (/key = 'vm_jobs'/.test(sql)) return { rows: o.jobs ? [{ value: o.jobs }] : [] };
                if (/^SELECT id, created_by_id FROM pending_orders/.test(sql)) return { rows: [{ id: p[0], created_by_id: 1 }] };
                if (/INSERT INTO pending_orders/.test(sql)) { st.inserts.push(p); return { rows: o.dupe ? [] : [{ id: 9900 }] }; }
                throw new Error('모르는 쿼리: ' + sql.slice(0, 60));
            } };
        const add = async (db, id, item) => { st.hands.push([id, item]); return { ref: 'h1' }; };
        return { M, st, add };
    };
    const clr = () => { for (const f of fs.readdirSync(DIRC)) fs.unlinkSync(path.join(DIRC, f)); };
    try {
        for (const [nm, u] of [['직원', { role: 'staff', position: '사원' }], ['관리자(대표 아님)', { role: 'admin', position: '과장' }], ['발주컴퓨터', { role: 'staff', position: null }]]) {
            const { M, add } = mk({ user: u }); const r1 = await V.plan(M, 10), r2 = await V.request(M, 10, '1111', add), r3 = await V.recycle(M, 10, add);
            ok(`${nm} 계정 = plan·request·recycle 전부 거절`, [r1, r2, r3].every(r => r.ok === false && /대표 계정/.test(r.stops[0])) && fs.readdirSync(DIRC).length === 0);
        }
        { const t1 = mk({ status: '완료' }), r1 = await V.request(t1.M, 10, '1111', t1.add), r2 = await V.plan(t1.M, 10);
          ok('끝난 옛 대표 지시 번호(「완료」) = 거절', [r1, r2].every(r => r.ok === false && /처리 중인 지시/.test(r.stops[0])) && fs.readdirSync(DIRC).length === 0);
          const t2 = mk({ user: { role: 'admin', position: '대표', alive: false } }), r3 = await V.request(t2.M, 10, '1111', t2.add);
          ok('삭제된 대표 계정 = 거절', r3.ok === false && /대표 계정/.test(r3.stops[0])); }
        let t = mk(), r = await V.plan(t.M, 10);
        ok('신호 1분 전 = 「먼저 어사이드 다시 열기」 권함 · check = pid', r.ok && r.advise === 'recycle' && r.check === '1111' && /커밋 여유 4200MB/.test(r.card));
        t = mk({ hb: { at: new Date(NOW - 15 * 60000).toISOString(), pid: 1111 } }); r = await V.plan(t.M, 10);
        ok('신호 15분 끊김 = 재시작 권함', r.advise === 'restart');
        t = mk({ hb: { at: new Date(NOW - 5 * 60000).toISOString(), pid: 1111 } }); r = await V.plan(t.M, 10);
        ok('신호 5분 전 = 기다림', r.advise === 'wait');
        t = mk({ hb: null }); r = await V.plan(t.M, 10);
        ok('신호 없음 = 재시작 · check 「없음」', r.advise === 'restart' && r.check === '없음');
        process.env.AKM_VMCTL_DIR = path.join(T, 'nope'); t = mk(); r = await V.plan(t.M, 10);
        ok('요청 폴더 없음 = 「호스트 준비 안 됨 · 총괄에게」', r.advise === 'none' && /호스트 준비/.test(r.card)); r = await V.request(t.M, 10, '1111', t.add);
        ok('요청 폴더 없음 = request 거절', r.ok === false && /호스트 준비/.test(r.stops[0])); process.env.AKM_VMCTL_DIR = DIRC;

        clr(); t = mk({ now: Date.UTC(2026, 11, 3, 23, 30, 0) }); r = await V.request(t.M, 10, '1111', t.add);
        ok('08:00~09:00(KST 08:30) = 거절', r.ok === false && /08:00~09:00/.test(r.stops[0]) && !fs.existsSync(path.join(DIRC, 'restart.req')));
        clr(); t = mk(); r = await V.request(t.M, 10, '2222', t.add);
        ok('plan 뒤 pid 바뀜 = 거절', r.ok === false && /바뀌었어요/.test(r.stops[0]) && !fs.existsSync(path.join(DIRC, 'restart.req')));
        clr(); t = mk(); r = await V.request(t.M, 10, '1111', t.add);
        const body = fs.readFileSync(path.join(DIRC, 'restart.req'), 'utf8');
        ok('요청 = {"id":10,"at":…} 만 · sent 파일 · audit·handover', r.ok && /^\{"id":10,"at":"[0-9T:.Z-]+"\}$/.test(body) && fs.existsSync(path.join(DIRC, 'sent-10.json')) && t.st.audits.length === 1 && t.st.hands.length === 1 && !/[가-힣]{2,}\s*010/.test(JSON.stringify(t.st.hands)), body);
        ok('호스트 스크립트 꼴(숫자 id + UTC at) 그대로', /^\{"id":[0-9]{1,9},"at":"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]{1,3})?Z"\}$/.test(body), body);
        r = await V.request(t.M, 11, '1111', t.add);
        ok('앞 요청이 처리 전 = 거절', r.ok === false && /처리 전/.test(r.stops[0]));
        clr(); fs.writeFileSync(path.join(DIRC, 'result-9.json'), JSON.stringify({ id: '9', ok: true, how: 'shutdown', at: new Date(NOW - 10 * 60000).toISOString() }));
        t = mk(); r = await V.request(t.M, 10, '1111', t.add);
        ok('마지막 재시작 10분 전 = 쿨다운 20분 남음 거절', r.ok === false && /20분 남음/.test(r.stops[0]));
        clr(); fs.writeFileSync(path.join(DIRC, 'result-9.json'), JSON.stringify({ id: '9', ok: false, how: '', why: '쿨다운', at: new Date(NOW - 10 * 60000).toISOString() }));
        t = mk(); r = await V.request(t.M, 10, '1111', t.add);
        ok('호스트가 거절만 한 기록(how 없음)은 쿨다운에 안 셈', r.ok === true);
        // #1376 실물 12/3 = DRY 로 끝난 요청을 쿨다운에 세어 2분 뒤 실물 요청이 「28분 남음」으로 막혔음
        clr(); fs.writeFileSync(path.join(DIRC, 'sent-11.json'), JSON.stringify({ pid: 1111, at: new Date(NOW - 2 * 60000).toISOString() }));
        fs.writeFileSync(path.join(DIRC, 'result-11.json'), JSON.stringify({ id: '11', ok: true, dry: true, how: 'shutdown', at: new Date(NOW - 2 * 60000).toISOString() }));
        t = mk(); let pc = await V.plan(t.M, 13); r = await V.request(t.M, 12, '1111', t.add);   /* plan 먼저(request 뒤엔 sent-12 = 결과 전이라 셈이 맞음) */
        ok('DRY(시험)로 끝난 요청 2분 전 = 쿨다운에 안 셈 · 실물 요청 됨 · 카드에 쿨다운 없음', r.ok === true && !/쿨다운/.test(pc.card), JSON.stringify(r));
        clr(); fs.writeFileSync(path.join(DIRC, 'sent-14.json'), JSON.stringify({ pid: 1111, at: new Date(NOW - 5 * 60000).toISOString() }));
        t = mk(); r = await V.request(t.M, 15, '1111', t.add);
        ok('보냈는데 결과를 못 읽은 요청 5분 전 = 안전하게 셈(25분 남음 · 그 까닭 글)', r.ok === false && /25분 남음/.test(r.stops[0]) && /결과를 못 읽어/.test(r.stops[0]) && !fs.existsSync(path.join(DIRC, 'restart.req')), JSON.stringify(r));
        clr(); fs.writeFileSync(path.join(DIRC, 'sent-16.json'), JSON.stringify({ pid: 1111, at: new Date(NOW - 20 * 60000).toISOString() }));
        fs.writeFileSync(path.join(DIRC, 'result-16.json'), JSON.stringify({ id: '16', ok: true, dry: false, how: 'shutdown', at: new Date(NOW - 20 * 60000).toISOString() }));
        fs.writeFileSync(path.join(DIRC, 'sent-17.json'), JSON.stringify({ pid: 1111, at: new Date(NOW - 3 * 60000).toISOString() }));
        fs.writeFileSync(path.join(DIRC, 'result-17.json'), JSON.stringify({ id: '17', ok: true, dry: true, how: 'shutdown', at: new Date(NOW - 3 * 60000).toISOString() }));
        t = mk(); r = await V.request(t.M, 18, '1111', t.add);
        ok('실물 20분 전 + 그 뒤 DRY 3분 전 = 실물 기준 10분 남음(DRY 는 안 셈) · 거절 글에 추정 문장 없음', r.ok === false && /10분 남음/.test(r.stops[0]) && !/시험 모드면|아마|것 같/.test(r.stops[0]), JSON.stringify(r));

        // wait
        clr(); fs.writeFileSync(path.join(DIRC, 'sent-20.json'), JSON.stringify({ pid: 1111 }));
        t = mk({ onSleep: st => { if (st.now - NOW > 20000 && !fs.existsSync(path.join(DIRC, 'result-20.json'))) fs.writeFileSync(path.join(DIRC, 'result-20.json'), JSON.stringify({ id: '20', ok: true, dry: false, how: 'shutdown', sec: 41, at: new Date(st.now).toISOString() })); if (st.now - NOW > 120000) st.hb = { at: new Date(st.now).toISOString(), pid: 3333 }; } });
        r = await V.wait(t.M, 20, 10, t.add);
        ok('wait = 결과 파일 → 새 pid 3333 · 「2분 [VM] 지시 금지」', r.ok && r.status === 'back' && r.new_pid === 3333 && /2분은 \[VM\]/.test(r.card), JSON.stringify(r));
        clr(); fs.writeFileSync(path.join(DIRC, 'result-21.json'), JSON.stringify({ id: '21', ok: true, dry: true, how: 'shutdown', sec: 0, at: new Date(NOW).toISOString() }));
        t = mk(); r = await V.wait(t.M, 21, 10, t.add);
        ok('DRY 결과 = 「VM 그대로」', r.ok && r.status === 'dry' && /그대로/.test(r.card));
        clr(); fs.writeFileSync(path.join(DIRC, 'result-22.json'), JSON.stringify({ id: '22', ok: false, how: '', why: '쿨다운 — 5분 뒤 다시', at: new Date(NOW).toISOString() }));
        t = mk(); r = await V.wait(t.M, 22, 10, t.add);
        ok('호스트 거절 = 사유 그대로', r.ok === false && r.status === 'host_refused' && /쿨다운/.test(r.card));
        clr(); fs.writeFileSync(path.join(DIRC, 'restart.req'), '{"id":23}');
        t = mk(); r = await V.wait(t.M, 23, 10, t.add);
        ok('호스트가 안 집음(5분) = 「감시가 꺼졌을 수 있음 · 총괄에게」', r.ok === false && r.status === 'no_result' && /akm-vmctl\.path/.test(r.note));
        clr(); fs.writeFileSync(path.join(DIRC, 'sent-24.json'), JSON.stringify({ pid: 1111 })); fs.writeFileSync(path.join(DIRC, 'result-24.json'), JSON.stringify({ id: '24', ok: true, dry: false, how: 'forced', sec: 130, at: new Date(NOW).toISOString() }));
        t = mk(); r = await V.wait(t.M, 24, 3, t.add);
        ok('켜졌는데 새 신호 없음(같은 pid) = no_heartbeat · 다시 보기 안내', r.ok === false && r.status === 'no_heartbeat' && /강제로/.test(r.card));

        // recycle
        t = mk(); r = await V.recycle(t.M, 30, t.add);
        ok('recycle · 스위치 꺼짐 = 거절 · 지시 0', r.ok === false && /vm_jobs\.aside_recycle/.test(r.stops[0]) && t.st.inserts.length === 0);
        t = mk({ jobs: { aside_recycle: true } }); r = await V.recycle(t.M, 30, t.add);
        const pay = JSON.parse(t.st.inserts[0][3]);
        ok('recycle · 켜짐 = [VM] 정해진 일 aside_recycle 지시 1줄 · handover', r.ok && r.vm_order === 9900 && /^\[VM\]/.test(t.st.inserts[0][0]) && pay.type === 'vm_job' && pay.job === 'aside_recycle' && t.st.hands.length === 1);
        t = mk({ jobs: { aside_recycle: true }, dupe: true }); r = await V.recycle(t.M, 30, t.add);
        ok('recycle · 이미 대기 중 = 거절', r.ok === false && /이미/.test(r.stops[0]));
    } catch (e) { fail++; console.log('  ✗ B 묶음 예외: ' + e.stack); }

    // ── C. vm-watch 정해진 일 aside_recycle ──
    console.log('── C. vm-watch aside_recycle');
    try {
        const W = require(path.join(ROOT, 'scripts', 'vm', 'vm-watch.js'));
        let kills = 0; W._setAsideKill(() => { kills++; return true; });
        const db = jobs => ({ query: async sql => (/key = 'vm_jobs'/.test(sql) ? { rows: jobs ? [{ value: jobs }] : [] } : { rows: [] }) });
        const o = { id: 77, payload: { type: 'vm_job', job: 'aside_recycle', order_id: 30 } };
        let r = await W.doJob(db(null), o);
        ok('스위치 없음 = 안 끔 · noRetry', r.ok === false && r.noRetry && /vm_jobs\.aside_recycle/.test(r.why) && kills === 0);
        fs.mkdirSync(path.dirname(W.LOCK), { recursive: true }); fs.writeFileSync(W.LOCK, '99999');   /* = pollOnce 가 잡아 둔 바깥 잠금 */
        r = await W.doJob(db({ aside_recycle: true }), o);
        const st = JSON.parse(fs.readFileSync(W.KEEP_STATE, 'utf8'));
        ok('켜짐 = 바깥 잠금 아래서 끔 1번 · 잠금은 안 건드림 · 상태 칸(aside_recycle_why job)', r.ok === true && kills === 1 && st.aside_recycle_why === 'job' && fs.readFileSync(W.LOCK, 'utf8') === '99999' && /어사이드를 껐어요/.test(r.answer), JSON.stringify(r));
        fs.unlinkSync(W.LOCK);
        r = await W.doJob(db({ c24_option_add: true }), o);
        ok('다른 일 스위치만 켜짐 = 안 끔', r.ok === false && kills === 1);
        r = await W.doJob(db({ aside_recycle: true }), { id: 78, payload: { type: 'vm_job', job: 'mystery' } });
        ok('모르는 정해진 일 = 종전 글 그대로', r.ok === false && /모르는 정해진 일/.test(r.why));
        // pollOnce → handle 실제 길(바깥 잠금 아래) — 종전 판은 여기서 자기 잠금에 막혀 늘 실패했음(#1376 점검 3)
        const seen = []; let picked = false;
        const pdb = { query: async (sql, p) => { seen.push([sql, p]);
            if (/SET status = CASE/.test(sql)) return { rows: [] };
            if (/SELECT o\.id FROM pending_orders o/.test(sql)) { if (picked) return { rows: [] }; picked = true; return { rows: [{ id: 501 }] }; }
            if (/SELECT content FROM pending_orders WHERE id/.test(sql)) return { rows: [{ content: '[VM] 어사이드 다시 열기(정해진 일)' }] };
            if (/SET status = '처리중'/.test(sql)) return { rows: [{ id: 501, content: '[VM] 어사이드 다시 열기(정해진 일)', run_id: 7, created_by: '창구 → VM', created_by_id: 1, has_image: false, payload: { type: 'vm_job', job: 'aside_recycle', order_id: 30 } }] };
            if (/key = 'vm_jobs'/.test(sql)) return { rows: [{ value: { aside_recycle: true } }] };
            return { rows: [] }; } };
        try { fs.unlinkSync(W.LOCK); } catch (e) { /* 없음 */ }
        const k0 = kills, pr = await W.pollOnce(pdb);
        const upd = seen.find(([sql, p]) => /UPDATE pending_orders/.test(sql) && JSON.stringify(p || []).includes('desk_answer') && JSON.stringify(p || []).includes('어사이드를 껐어요'));
        ok('pollOnce → handle 길 = 끔 1번 · 답 desk_answer 로 올라감 · 잠금 풀림', kills === k0 + 1 && !!upd && !fs.existsSync(W.LOCK), JSON.stringify(pr) + ' · ' + seen.map(x => x[0].replace(/\s+/g, ' ').slice(0, 60)).filter(q => /UPDATE/.test(q)).join(' | '));
        W._setAsideKill(null);
    } catch (e) { fail++; console.log('  ✗ C 묶음 예외: ' + e.stack); }

    // ── D. vm-watch HEAD 대조 = 더한 줄 말고 바뀐 것은 exports 한 줄뿐 ──
    console.log('── D. vm-watch HEAD 대조');
    try {
        let d = cp.execFileSync('git', ['diff', '-U0', 'HEAD', '--', 'scripts/vm/vm-watch.js'], { cwd: process.env.V1376_GIT || ROOT, encoding: 'utf8' });
        if (!d.trim()) {   // 커밋 뒤(나스 /work 등) = doAsideRecycle 을 처음 넣은 커밋의 앞과 대조(그 뒤 다른 지시가 vm-watch 를 또 고쳤으면 V1376_BASE 로 기준을 줌)
            const first = cp.execFileSync('git', ['log', '-S', 'doAsideRecycle', '--format=%H', '--', 'scripts/vm/vm-watch.js'], { cwd: process.env.V1376_GIT || ROOT, encoding: 'utf8' }).trim().split('\n').filter(Boolean).pop();
            const base = process.env.V1376_BASE || (first ? first + '^' : 'HEAD');
            d = cp.execFileSync('git', ['diff', '-U0', base, '--', 'scripts/vm/vm-watch.js'], { cwd: process.env.V1376_GIT || ROOT, encoding: 'utf8' });
            console.log('  (기준 = ' + base.slice(0, 12) + ')');
        }
        const minus = d.split('\n').filter(l => l.startsWith('-') && !l.startsWith('---')), plus = d.split('\n').filter(l => l.startsWith('+') && !l.startsWith('+++'));
        const expOld = minus[0] || '', expNew = plus.find(l => l.startsWith('+module.exports')) || '';
        ok('지운 줄 = exports 한 줄뿐', minus.length === 1 && expOld.startsWith('-module.exports'), String(minus.length));
        ok('exports 는 doAsideRecycle 한 낱말만 더함', expNew.slice(1) === expOld.slice(1).replace('doStore, afterOrder', 'doStore, doAsideRecycle, afterOrder'));
        const added = plus.filter(l => !l.startsWith('+module.exports')).map(l => l.slice(1));
        ok('더한 줄 = aside_recycle 갈래 1줄 + doAsideRecycle 함수 묶음뿐', added.length > 5 && added.every(l => /aside_recycle|doAsideRecycle|^\/\/ |^\/\/   |^\s/.test(l) || l === '}'), added.filter(l => !/aside_recycle|doAsideRecycle|^\/\/|^\s/.test(l) && l !== '}').join(' | '));
    } catch (e) { fail++; console.log('  ✗ D 묶음 예외: ' + e.message); }

    if (skips.length) console.log('  (이 PC 에서 못 만든 꼴 = 건너뜀: ' + skips.join(' · ') + ')');
    console.log(`\n결과 ${pass}/${pass + fail}`);
    try { fs.rmSync(T, { recursive: true, force: true }); } catch (e) { /* 무시 */ }
    process.exit(fail ? 1 : 0);
})();
