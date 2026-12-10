// #1411 검증 — 나스 터미널 창의 모델 인자에 「[1m]」(docs/914/sessions.sh model_arg·win_cmd·ctx1m_on)
//   아무것도 안 켬: sessions.sh 의 시험용 갈래 `_wincmd`(명령 글만 찍음)와, 그 글을 가짜 claude 로 실제 셸에 넣어 인자가 글자 그대로 가는지 확인
//   HOME = 임시 폴더(나스 ~/.akkome 무접촉) · 실DB·실AI 0 · tmux 가 있으면(나스) 따로 띄운 소켓(-L v1411)으로 창 띄우기·send-keys 길도 확인(akm 세션 무접촉)
//   실행: node scripts/verify-1411-sessions.js [sessions.sh 경로]
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), cp = require('child_process');
const SH = path.resolve(process.argv[2] || path.join(__dirname, '..', 'docs', '914', 'sessions.sh'));
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'v1411-'));
const HOME = path.join(TMP, 'home'), AK = path.join(HOME, '.akkome'), BIN = path.join(TMP, 'bin'), CWD = path.join(TMP, 'cwd'), OUT = path.join(TMP, 'out.txt');
for (const d of [AK, BIN, CWD]) fs.mkdirSync(d, { recursive: true });
const px = p => p.replace(/\\/g, '/').replace(/^([A-Za-z]):/, (m, d) => process.platform === 'win32' ? '/' + d.toLowerCase() : m);
let pass = 0, fail = 0;
const ok = (c, m, x) => { c ? pass++ : fail++; console.log((c ? '  ✅ ' : '  ❌ ') + m + (c || x === undefined ? '' : ' ' + JSON.stringify(x).slice(0, 600))); };
const sh = (args, env) => cp.spawnSync('bash', args, { encoding: 'utf8', env: Object.assign({}, process.env, { HOME, AKM_SESSIONS_CTX1M: '', AKM_SESSIONS_BYPASS: '' }, env || {}) });
const cfg = o => { if (o == null) { try { fs.unlinkSync(path.join(AK, 'sessions.json')); } catch (e) { /* 없음 */ } } else fs.writeFileSync(path.join(AK, 'sessions.json'), JSON.stringify(o)); };
const wc = env => { const r = sh([px(SH), '_wincmd'], env); const m = {}; for (const l of r.stdout.split('\n')) { const i = l.indexOf('\t'); if (i > 0) m[l.slice(0, i)] = l.slice(i + 1); } return m; };
// 가짜 claude = 받은 인자를 한 줄에 하나씩 + 환경의 모델 이름을 적음
fs.writeFileSync(path.join(BIN, 'claude'), '#!/bin/bash\n{ echo "ENV=${ANTHROPIC_MODEL:-}"; for a in "$@"; do echo "ARG=$a"; done; } > "$V1411_OUT"\n', { mode: 0o755 });
// 글롭 미끼 = 따옴표 없이 넘기면 [1m] 이 이 파일 이름으로 풀림
for (const n of ['claude-fable-5-21', 'claude-fable-5-2m', 'claude-opus-5-51', 'claude-opus-5-5m']) fs.writeFileSync(path.join(CWD, n), '');
const runCmd = cmd => { try { fs.unlinkSync(OUT); } catch (e) { /* 없음 */ } sh(['-c', `cd "${px(CWD)}"; PATH="${px(BIN)}:$PATH"; ${cmd}`], { V1411_OUT: px(OUT) }); try { return fs.readFileSync(OUT, 'utf8').split('\n').filter(Boolean); } catch (e) { return []; } };

console.log('① 문법 · 명령 글');
ok(sh(['-n', px(SH)]).status === 0, 'bash -n 통과');
ok(!/\r/.test(fs.readFileSync(SH, 'utf8')), '줄 끝 = LF(나스 bash 가 읽는 꼴)');
cfg(null);
let m = wc();
ok(m.chief === 'ANTHROPIC_MODEL="claude-fable-5-2[1m]" claude remote-control --name "총괄 나스" --spawn=same-dir', '기본 chief = ANTHROPIC_MODEL="claude-fable-5-2[1m]"(따옴표 안)', m.chief);
ok(m.worker1 === 'claude --model "claude-opus-5-5[1m]"' && m.worker2 === 'claude --model "claude-opus-5-5[1m]"' && m.worker3 === 'claude --model "claude-fable-5-2[1m]"', '기본 워커 = Opus·Fable 둘 다 꼬리 · 따옴표 안', m);
m = wc({ AKM_T_PERM_W: '--dangerously-skip-permissions --settings "/x/nas-term-settings.json"', AKM_T_PERM_C: '--permission-mode bypassPermissions' });
ok(m.worker1 === 'claude --model "claude-opus-5-5[1m]" --dangerously-skip-permissions --settings "/x/nas-term-settings.json"' && / --permission-mode bypassPermissions$/.test(m.chief), '권한 인자(#1396)는 모델 뒤에 그대로 붙음', m);
cfg({ ctx1m: false }); m = wc();
ok(m.chief.startsWith('ANTHROPIC_MODEL="claude-fable-5-2" ') && m.worker1 === 'claude --model "claude-opus-5-5"' && m.worker3 === 'claude --model "claude-fable-5-2"', '끔(sessions.json {"ctx1m":false}) = 꼬리 없음', m);
cfg(null); m = wc({ AKM_SESSIONS_CTX1M: '0' });
ok(!/\[1m\]/.test(JSON.stringify(m)), '끔(env AKM_SESSIONS_CTX1M=0) = 꼬리 없음', m);
cfg({ ctx1m: 'false' }); ok(/\[1m\]/.test(wc().chief), '"false" 글자·그 밖 값 = 켬(false 만 끔)');
cfg({ models: { chief: 'sonnet', worker1: 'fable', worker2: 'sonnet' }, bypass: false }); m = wc();
ok(m.chief.startsWith('ANTHROPIC_MODEL="claude-sonnet-5-5" ') && m.worker2 === 'claude --model "claude-sonnet-5-5"' && m.worker1 === 'claude --model "claude-fable-5-2[1m]"' && m.worker3 === 'claude --model "claude-fable-5-2[1m]"', 'sonnet = 꼬리 없음 · 모델 표·bypass 칸과 함께 써도 됨', m);
cfg({ models: { chief: '엉뚱' } }); ok(wc().chief.startsWith('ANTHROPIC_MODEL="claude-fable-5-2[1m]" '), '모르는 낱말 = 기본 틀(fable)');

console.log('② 그 글을 실제 셸에 넣음(가짜 claude · 글롭 미끼 파일 있는 폴더)');
cfg(null); m = wc({ AKM_T_PERM_W: '--dangerously-skip-permissions', AKM_T_PERM_C: '--permission-mode bypassPermissions' });
let o = runCmd(m.worker1);
ok(o.join('|') === 'ENV=|ARG=--model|ARG=claude-opus-5-5[1m]|ARG=--dangerously-skip-permissions', '워커 창 = --model 값이 글자 그대로 claude-opus-5-5[1m](미끼 파일로 안 풀림)', o);
o = runCmd(m.worker3); ok(o[2] === 'ARG=claude-fable-5-2[1m]', 'Fable 워커 창도 글자 그대로', o);
o = runCmd(m.chief);
ok(o[0] === 'ENV=claude-fable-5-2[1m]' && o.slice(1).join('|') === 'ARG=remote-control|ARG=--name|ARG=총괄 나스|ARG=--spawn=same-dir|ARG=--permission-mode|ARG=bypassPermissions', 'chief = 환경 값 글자 그대로 · 인자 순서 종전과 같음', o);
o = runCmd('claude --model claude-opus-5-5[1m]');
ok(o[2] !== 'ARG=claude-opus-5-5[1m]', '(대조) 따옴표 없이 넣으면 미끼 파일 이름으로 풀림 = 이 검사가 실제로 잡는다', o);

console.log('③ 코드');
const src = fs.readFileSync(SH, 'utf8');
ok((src.match(/model_arg "\$\(model_of/g) || []).length === 2 && !/id="\$\(model_id "\$\(model_of/.test(src), '창 명령·모델 바꾸기 두 곳이 model_arg 를 씀(model_id 직접 쓰는 곳 = 낱말 검사뿐)');
ok(/tmux send-keys -t "=\$S:\$w" -l "\/model \$wid"/.test(src), '/model 보내기 = send-keys -l(글자 그대로) + 따옴표');
ok(/"\$\(chief_model_now\)" = "\$wid"/.test(src), 'chief 지금 모델 비교 = 꼬리 포함 이름끼리(environ 값 ↔ model_arg)');

const hasTmux = cp.spawnSync('bash', ['-c', 'command -v tmux'], { encoding: 'utf8' }).status === 0;
if (hasTmux) {
    console.log('④ tmux 길(따로 띄운 소켓 v1411 · akm 무접촉)');
    const T = a => sh(['-c', `tmux -L v1411 ${a}`], { V1411_OUT: px(OUT), PATH: px(BIN) + ':' + process.env.PATH });
    const wait = ms => cp.spawnSync('bash', ['-c', `sleep ${ms / 1000}`]);
    try { fs.unlinkSync(OUT); } catch (e) { /* 없음 */ }
    cfg(null); m = wc({ AKM_T_PERM_C: '--permission-mode bypassPermissions' });
    // start_win 과 같은 꼴: tmux new-session … "bash -lc 'cd \"DIR\"; CMD'"
    T(`new-session -d -s v -n chief -c "${CWD}" "bash -c 'cd \\"${CWD}\\"; ${m.chief.replace(/"/g, '\\"')}; sleep 30'"`); wait(1500);
    o = (() => { try { return fs.readFileSync(OUT, 'utf8').split('\n').filter(Boolean); } catch (e) { return []; } })();
    ok(o[0] === 'ENV=claude-fable-5-2[1m]' && o.includes('ARG=총괄 나스'), 'tmux 창으로 띄워도 chief 환경 값 글자 그대로', o);
    const K = path.join(TMP, 'keys.txt');
    T(`new-window -t =v -n w "cat > '${K}'"`); wait(500);
    T(`send-keys -t "=v:w" -l "/model claude-opus-5-5[1m]"`); T(`send-keys -t "=v:w" Enter`); wait(700);
    T('kill-server');
    const k = (() => { try { return fs.readFileSync(K, 'utf8').trim(); } catch (e) { return ''; } })();
    ok(k === '/model claude-opus-5-5[1m]', 'send-keys -l 로 보낸 /model 글 = 글자 그대로', k);
} else console.log('④ tmux 없음(이 기계) → 건너뜀 · 나스에서 돌리면 확인');
try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) { /* 남아도 됨 */ }
console.log(`\n#1411 검증 ${pass}/${pass + fail}${hasTmux ? '' : '(tmux 길 2개는 건너뜀)'}`);
process.exit(fail ? 1 : 0);
