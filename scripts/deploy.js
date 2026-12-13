// 배포 스크립트 (0단계) — 백업 없이는 배포 불가를 코드로 강제
// 사용법: npm run deploy
// #1399 맨 앞 = 문법 확인(서버 진입 파일·그 1단계 require·public .js · 실패면 백업 전에 멈춤 · --desk-only 는 안 함)
// 절차: ⓪직전 배포가 실서버에 반영됐는지(#1310) → ①커밋 안 된 변경 확인 → ②DB 백업 (실패 시 배포 중단) → ③버전 태그 → ④git push (Render 자동 배포) → ⑤실서버 반영 확인(#1310)
// #1442 ② = DB 를 건드리는 배포에만(직전 배포 태그 → HEAD diff · 애매하면 백업 · --backup / --no-backup) · 할 때는 큰 표를 줄 지문 덧붙임(scripts/db-delta.js · BACKUP_DELTA=0 = 통째)
// #1310(대표 11/27 「이런 시행착오가 안 나오도록」): 11/27 v5.9.859 가 Render 기동에서 죽었는데(DB 초기화 시간 초과) 20분 넘게 몰랐다
//   → push 뒤 공개 버전 길(/api/public/version · 로그인 없음 · 버전 글자만)을 15초마다 최대 9분 읽어 새 버전이 떴는지 확인
//   → 다음 배포를 시작할 때 직전 배포(origin/main 의 version.js)가 실서버에 떠 있는지 먼저 확인 · 아니면 멈춤(연달아 배포로 겹치는 것 막기)
//   끄기 = DEPLOY_SKIP_LIVE_CHECK=1(시작 확인만 건너뜀 · 반영 확인은 늘 함) · 주소 = DEPLOY_LIVE_URL(기본 회사 Render 주소)
// #1317 ⑥ 나스 창구 반영 = 반영 확인 뒤 scripts/nas-desk-pull.py 로 창구 컨테이너 /work 에 git pull --ff-only(11/27 창구가 11/15 에 멈춰 119커밋 뒤처진 사고)
//   망 밖·nas.txt 없음 = 건너뜀 한 줄 · 작업 폴더가 더러워 못 받음 = 큰 경고(exit 1 아님) · 배포 없이 창구만 = node scripts/deploy.js --desk-only
const { execSync } = require('child_process');
const path = require('path');
const NAS = require('./nas/nas-env.js');   // #1334-H 나스 컨테이너 안에서만 쓰는 갈래(노트북 = isNas() 거짓 → 종전 그대로)

const ROOT = path.join(__dirname, '..');
const LIVE_URL = process.env.DEPLOY_LIVE_URL || 'https://jeju-acom-company.onrender.com';
const POLL_MS = 15000, POLL_MAX_MS = 9 * 60 * 1000;   // 9분 = 빌드·기동 2~3분 + 기동 DB 일시 오류 재시도(#1310 B 최대 약 3분 40초) · Bash 10분 상한 안

function run(cmd, opts = {}) {
    return execSync(cmd, { cwd: ROOT, encoding: 'utf8', stdio: opts.quiet ? 'pipe' : 'inherit', ...opts });
}

// 실서버 버전 한 번 읽기 — { version } | { error }
async function liveVersion(fetchFn = fetch) {
    try {
        const r = await fetchFn(LIVE_URL + '/api/public/version?t=' + Date.now(), { signal: AbortSignal.timeout(10000), headers: { 'Cache-Control': 'no-cache' } });
        if (!r.ok) return { error: 'HTTP ' + r.status };
        const j = await r.json();
        return j && typeof j.version === 'string' ? { version: j.version } : { error: '응답 꼴이 달라요' };
    } catch (e) { return { error: String((e && e.message) || e).slice(0, 120) }; }
}

// push 뒤: want 가 뜰 때까지 폴링 — { ok, version, tries, last }
async function waitLive(want, { fetchFn = fetch, sleep = ms => new Promise(r => setTimeout(r, ms)), pollMs = POLL_MS, maxMs = POLL_MAX_MS, log = console.log } = {}) {
    const n = Math.max(1, Math.floor(maxMs / pollMs));
    let last = null;
    for (let i = 1; i <= n; i++) {
        await sleep(pollMs);
        last = await liveVersion(fetchFn);
        if (last.version === want) return { ok: true, version: last.version, tries: i };
        log(`   … ${i}/${n} 실서버 = ${last.version || '읽기 실패(' + last.error + ')'} (기다리는 버전 ${want})`);
    }
    return { ok: false, version: last && last.version, error: last && last.error, tries: n };
}

// 시작 때: 직전 배포(origin/main 의 version.js)가 실서버에 떠 있는가 — { ok, prev, live, error }
async function checkPrevLive(prev, fetchFn = fetch) {
    const lv = await liveVersion(fetchFn);
    if (lv.error) return { ok: false, prev, live: null, error: lv.error };
    return { ok: lv.version === prev, prev, live: lv.version };
}

function prevDeployedVersion() {
    try { run('git fetch origin main --quiet', { quiet: true }); } catch (_) { /* 못 받아도 아는 origin/main 으로 */ }
    const src = run('git show origin/main:version.js', { quiet: true });
    const m = src.match(/VERSION:\s*'([^']+)'/);
    return m ? m[1] : null;
}

// #1399(대표 12/9 「이거 안 하고 작동되도록 · 10~15분 더 걸리지 않도록」) 배포 앞 문법 확인 — 오타면 백업·태그·푸시 전에 멈춤(Render 기동 실패 뒤 재배포를 안 씀)
//   대상 = package.json main(서버 진입 파일) + 그 파일이 require('./…') 하는 리포 안 .js(1단계 · node_modules 제외) + public/ 아래 .js 전부(하위 폴더 포함)
//   파일마다 자식 프로세스 process.execPath --check · 결과 { ok, files, bad:[{ file, err }] } · runner 주입 = 검증용
function syntaxTargets(root = ROOT) {
    const fs = require('fs');
    const out = new Set();
    const inRepo = f => { const rel = path.relative(root, f); return rel && !rel.startsWith('..') && !path.isAbsolute(rel) && !rel.split(/[\\/]/).includes('node_modules'); };
    let entry = 'server.js';
    try { const pj = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')); if (pj && typeof pj.main === 'string' && pj.main.trim()) entry = pj.main.trim(); } catch (_) { /* 기본 진입 파일 */ }
    const entryAbs = path.resolve(root, entry);
    if (fs.existsSync(entryAbs)) {
        out.add(entryAbs);
        const src = fs.readFileSync(entryAbs, 'utf8');
        const re = /require\(\s*['"](\.{1,2}\/[^'"]+)['"]\s*\)/g;
        let m;
        while ((m = re.exec(src))) {
            let f = path.resolve(path.dirname(entryAbs), m[1]);
            if (!/\.js$/i.test(f)) { if (fs.existsSync(f + '.js')) f += '.js'; else if (fs.existsSync(path.join(f, 'index.js'))) f = path.join(f, 'index.js'); else continue; }
            if (inRepo(f) && fs.existsSync(f) && fs.statSync(f).isFile()) out.add(f);
        }
    }
    const walk = dir => { let ents = []; try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch (_) { return; }
        for (const e of ents) { const f = path.join(dir, e.name); if (e.isDirectory()) { if (e.name !== 'node_modules') walk(f); } else if (e.isFile() && /\.js$/i.test(e.name)) out.add(f); } };
    walk(path.join(root, 'public'));
    return [...out];
}
function syntaxCheck({ root = ROOT, files = null, runner = null } = {}) {
    const { spawnSync } = require('child_process');
    const list = files || syntaxTargets(root);
    const check = runner || (f => { const r = spawnSync(process.execPath, ['--check', f], { encoding: 'utf8', timeout: 60000, windowsHide: true }); return { status: r.status, stderr: String(r.stderr || (r.error && r.error.message) || '') }; });
    const bad = [];
    for (const f of list) {
        const r = check(f);
        if (r.status !== 0) {
            const lines = String(r.stderr || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean);
            const err = lines.find(s => /(Error|error):/.test(s)) || lines[0] || ('종료 코드 ' + r.status);   // 첫 줄은 「파일:줄」이라 오류 이름 줄을 먼저
            const at = lines[0] && lines[0] !== err ? ' (' + lines[0].replace(/^.*[\\/]/, '') + ')' : '';
            bad.push({ file: path.relative(root, f) || f, err: (err + at).slice(0, 200) });
        }
    }
    return { ok: bad.length === 0 && list.length > 0, files: list.length, bad };
}

// #1442(대표 12/13 「수정건이나 추가건이 없으면 백업하지 않아야 해」) ② DB 백업을 DB 를 건드리는 배포에만
//   직전 배포 태그(origin/main 의 version.js 버전) → HEAD 의 git diff(-U3) 에서 바뀐 줄이 하나라도 있는 덩어리(hunk) 전체를 읽어 판정 · 🔴 애매하면 백업(놓치는 쪽보다 하는 쪽)
//   덩어리 = @@ 머리의 함수 이름 + 앞뒤 맥락 3줄 + 더하고 뺀 줄을 줄바꿈으로 이어 봄 → 여러 줄 SQL 의 값 목록·WHERE 줄만 바뀜 · UPDATE 와 SET 이 다른 줄 · initDB 함수 안쪽 줄도 잡힘(워커1 점검 12/13)
//   백업 = ①db-backup·db-restore·db-schema-dump·db-schema.sql 이 바뀜 ②package.json·package-lock.json 이 바뀜(pg 등 의존성 · 애매)
//          ③덩어리에 initDB · CREATE/ALTER/DROP TABLE·INDEX 등 · ADD COLUMN · RENAME · TRUNCATE ④덩어리에 UPDATE … SET · DO UPDATE · DELETE FROM · INSERT INTO · naverCfgSet((기동 마이그레이션·시드·설정 쓰기인지 글로는 못 가림 = 애매 → 백업)
//          ⑤기준 태그를 못 찾음·git diff 실패
//   안 읽는 파일 = public/(브라우저 코드 · DB 못 씀) · docs/ · *.md · version.js · scripts/verify-*(검증 · 배포 뒤 안 돎) · 그 밖 글이 아닌 파일
//   강제 = --backup(무조건 함) · --no-backup(무조건 건너뜀) · npm 으로는 npm run deploy -- --no-backup
const BK_DB_FILES = /^scripts\/(db-backup\.js|db-restore\.js|db-schema-dump\.js|db-schema\.sql)$/;
const BK_DEP_FILES = /^(package\.json|package-lock\.json)$/;
const BK_SKIP = /^(public\/|docs\/)|\.md$|^version\.js$|^scripts\/verify-[^/]*$/i;
const BK_RULES = [
    ['initDB', /\binitDB\b/],
    ['표·색인 틀', /\b(CREATE|ALTER|DROP)\s+(TABLE|(UNIQUE\s+)?INDEX|SEQUENCE|VIEW|MATERIALIZED\s+VIEW|TYPE|EXTENSION|SCHEMA|TRIGGER|FUNCTION)\b/i],
    ['칸 더하기·이름 바꾸기', /\b(ADD|DROP|ALTER)\s+COLUMN\b|\bRENAME\s+(COLUMN|TO|CONSTRAINT)\b|\bADD\s+CONSTRAINT\b/i],
    ['TRUNCATE', /\bTRUNCATE\b/i],
    ['자료 고치기(UPDATE)', /\bUPDATE\s+("?[\w.]+"?)(\s+(AS\s+)?\w+)?\s+SET\b/i],
    ['자료 고치기(DO UPDATE)', /\bDO\s+UPDATE\b/i],
    ['설정 쓰기(naverCfgSet)', /\bnaverCfgSet\s*\(/],
    ['자료 지우기(DELETE)', /\bDELETE\s+FROM\b/i],
    ['자료 넣기(INSERT)', /\bINSERT\s+INTO\b/i],
];

// diff 글(-U3) → [{ file, binary, lines:[바뀐 줄만], hunks:[{ head, lines:[{ sign(' '·'+'·'-'), text }], changed }] }] · core.quotepath=false 로 한글 경로 그대로
function parseDiff(text) {
    const files = []; let cur = null, hunk = null;
    for (const ln0 of String(text || '').split('\n')) {
        const ln = ln0.replace(/\r$/, '');
        const m = /^diff --git a\/(.*) b\/(.*)$/.exec(ln);
        if (m) { cur = { file: m[2], lines: [], hunks: [], binary: false }; hunk = null; files.push(cur); continue; }
        if (!cur) continue;
        if (/^Binary files /.test(ln)) { cur.binary = true; continue; }
        const h = /^@@ [^@]* @@ ?(.*)$/.exec(ln);
        if (h) { hunk = { head: h[1] || '', lines: [], changed: false }; cur.hunks.push(hunk); continue; }
        if (!hunk) continue;   // --- a/ · +++ b/ · index · mode 줄
        if (ln[0] === '+' || ln[0] === '-') { const l = { sign: ln[0], text: ln.slice(1) }; hunk.lines.push(l); hunk.changed = true; cur.lines.push(l); }
        else if (ln[0] === ' ') hunk.lines.push({ sign: ' ', text: ln.slice(1) });
    }
    return files;
}

// 판정(순수 함수) — { backup, why, hits:[{ file, rule, text }] }
function backupDecision(files) {
    const hits = [];
    for (const f of files) {
        const p = f.file.replace(/\\/g, '/');
        if (BK_DB_FILES.test(p)) { hits.push({ file: p, rule: '백업·복원 도구·틀 파일', text: '' }); continue; }
        if (BK_DEP_FILES.test(p)) { hits.push({ file: p, rule: '의존성(애매)', text: '' }); continue; }
        if (BK_SKIP.test(p) || f.binary) continue;
        // 바뀐 줄이 있는 덩어리마다 머리 + 맥락 + 바뀐 줄을 줄바꿈으로 이어 규칙을 봄(\s 가 줄바꿈도 넘음) · 파일마다 첫 덩어리만 적음
        const hunks = f.hunks && f.hunks.length ? f.hunks : [{ head: '', lines: f.lines || [], changed: true }];
        for (const hk of hunks) {
            if (!hk.changed) continue;
            const body = [hk.head, ...hk.lines.map(l => l.text)].join('\n');
            let hit = null;
            for (const [name, re] of BK_RULES) { const mm = re.exec(body); if (mm) { hit = { name, at: mm.index, len: mm[0].length }; break; } }
            if (hit) {
                hits.push({ file: p, rule: hit.name, text: body.slice(Math.max(0, hit.at - 30), hit.at + hit.len + 50).replace(/\s+/g, ' ').trim().slice(0, 120) });
                break;
            }
        }
    }
    if (hits.length) return { backup: true, why: `DB 를 바꿀 수 있는 변경 ${hits.length}개 파일`, hits };
    return { backup: false, why: 'DB 바꾸는 코드 없음', hits };
}

// 기준 태그 → diff 수집 → 판정 · 무엇이 실패해도 백업 쪽 · git 은 주입 가능(검증용)
function decideBackup({ argv = process.argv, prev = null, git = cmd => run(cmd, { quiet: true, maxBuffer: 512 << 20 }), version = null } = {}) {
    const force = argv.includes('--backup'), skip = argv.includes('--no-backup');
    if (force && skip) return { backup: null, why: '--backup 과 --no-backup 을 같이 쓸 수 없어요' };
    if (force) return { backup: true, why: '--backup(강제)', hits: [] };
    if (skip) return { backup: false, why: '--no-backup(강제)', hits: [] };
    const has = t => { try { git(`git rev-parse -q --verify "refs/tags/${t}^{commit}"`); return true; } catch (_) { return false; } };
    let base = prev && has(prev) ? prev : null;
    if (!base) {   // origin/main 버전의 태그가 없으면 HEAD 에서 가장 가까운 v 태그(지금 버전 태그는 뺌)
        try { const t = String(git(`git describe --tags --abbrev=0 --match "v[0-9]*"${version ? ` --exclude "${version}"` : ''} HEAD`)).trim(); if (t) base = t; } catch (_) { /* 없음 */ }
    }
    if (!base) return { backup: true, why: '기준 배포 태그를 못 찾음(애매 → 백업)', hits: [] };
    let text;
    try { text = git(`git -c core.quotepath=false diff --no-color --no-ext-diff --no-renames -U3 "${base}" HEAD`); }
    catch (e) { return { backup: true, why: `git diff 실패(${String((e && e.message) || e).slice(0, 80)}) → 백업`, hits: [], base }; }
    return { ...backupDecision(parseDiff(text)), base };
}

function bigWarn(lines) {
    const bar = '🔴'.repeat(20);
    console.error('\n' + bar);
    lines.forEach(l => console.error('🔴 ' + l));
    console.error(bar + '\n');
}

async function main() {
    const { VERSION } = require('../version.js');
    console.log(`\n🚀 배포 시작 — 버전: ${VERSION}\n`);
    if (NAS.isNas()) {
        if (path.resolve(ROOT) === NAS.DESK) { bigWarn(['여기(/work)는 창구가 도는 사본이라 배포하지 않아요', '코딩용 사본(~/dev/jeju)에서 npm run deploy']); process.exit(1); }
        NAS.markOn();   // 배포 중 표시(노트북이 켜져도 나스 터미널을 끄지 않게 · 끝나면 지움)
    }

    // 문법 확인(#1399) — 실패면 백업·태그·푸시 전에 멈춤
    const sc = syntaxCheck();
    if (!sc.ok) {
        bigWarn([sc.files ? `문법 확인 실패 ${sc.bad.length}개 — 고친 뒤 다시 배포(백업·푸시 안 함)` : '문법 확인할 파일을 못 찾았어요(package.json main · public)',
            ...sc.bad.map(b => `${b.file}: ${b.err}`)]);
        process.exit(1);
    }
    console.log(`문법 확인 ${sc.files}개 통과`);

    // ⓪ 직전 배포가 실서버에 반영됐는지(#1310)
    let prevV;   // #1442 ② 백업 판정의 기준 태그로도 씀
    if (process.env.DEPLOY_SKIP_LIVE_CHECK === '1') console.log('⓪ 직전 배포 반영 확인 건너뜀(DEPLOY_SKIP_LIVE_CHECK=1)');
    else {
        const prev = prevDeployedVersion();
        prevV = prev;
        const c = prev ? await checkPrevLive(prev) : { ok: false, error: 'origin/main 의 version.js 를 못 읽음' };
        if (!c.ok) {
            bigWarn([c.error ? `실서버 버전을 못 읽었어요(${c.error})` : `직전 배포 ${prev} 가 실서버에 아직 없어요(지금 실서버 = ${c.live})`,
                'Render 대시보드 Deploys 에서 직전 배포가 성공했는지 먼저 확인하세요(실패면 원인부터)',
                '확인 뒤에도 그대로 배포하려면: DEPLOY_SKIP_LIVE_CHECK=1 npm run deploy']);
            process.exit(1);
        }
        console.log(`⓪ 직전 배포 실서버 반영 확인: ${c.live}`);
    }

    // ① 커밋 안 된 변경이 있으면 중단 (배포 = 커밋된 상태만)
    const dirty = execSync('git status --porcelain -uno', { cwd: ROOT, encoding: 'utf8' }).trim();
    if (dirty) {
        console.error('❌ 커밋되지 않은 변경이 있습니다. 먼저 커밋하세요:\n' + dirty);
        process.exit(1);
    }

    // ② DB 백업 — 실패하면 여기서 즉시 중단 (execSync가 throw)
    //   #1442 DB 를 건드리는 배포에만(decideBackup) · 강제(--backup·--no-backup)면 git 을 안 읽음 · 직전 배포 버전은 ⓪ 에서 읽은 것(건너뛰었으면 여기서)
    //   종전 줄은 그대로 두고 건너뜀은 break 로(블록 들여쓰기를 바꾸지 않음 · verify-1399 ⑤)
    const forced = process.argv.includes('--backup') || process.argv.includes('--no-backup');
    if (!forced && prevV === undefined) { try { prevV = prevDeployedVersion(); } catch (_) { prevV = null; /* 못 읽음 = 가까운 태그 */ } }
    const bk = decideBackup({ prev: prevV || null, version: VERSION });
    if (bk.backup === null) { bigWarn([bk.why]); process.exit(1); }
    backupStep: {
    if (!bk.backup) { console.log(`② DB 백업 건너뜀(까닭: ${bk.why}${bk.base ? ' · 기준 ' + bk.base : ''})`); break backupStep; }
    console.log('② DB 백업 실행...');
    if (!forced) console.log(`   까닭: ${bk.why}${bk.base ? ' · 기준 ' + bk.base : ''}`);
    for (const h of (bk.hits || []).slice(0, 6)) console.log(`   · ${h.file} — ${h.rule}${h.text ? ' : ' + h.text : ''}`);
    if (process.env.BACKUP_DELTA !== '0') process.env.BACKUP_DELTA = '1';   // #1442 배포 백업은 큰 표를 덧붙임(scripts/db-delta.js) · 통째로 받으려면 BACKUP_DELTA=0 npm run deploy
    run(`node "${path.join(__dirname, 'db-backup.js')}" ${VERSION}`);
    if (NAS.isNas() && !process.env.BACKUP_DIR) { console.log('   💾 ' + NAS.freeLine(NAS.nasBackupDir())); const gone = NAS.pruneBackups(NAS.nasBackupDir()); if (gone.length) console.log(`   🧹 오래된 배포 백업 ${gone.length}개 지움(최근 ${NAS.KEEP}개만)`); }
    }

    // ③ 버전 태그 (-dev 버전은 태그 생략, 정식 버전만)
    if (!VERSION.includes('-dev')) {
        const tags = execSync('git tag', { cwd: ROOT, encoding: 'utf8' });
        if (!tags.split('\n').includes(VERSION)) {
            console.log(`③ 버전 태그 생성: ${VERSION}`);
            run(`git tag -a ${VERSION} -m "release ${VERSION}"`);
            run(`git push origin ${VERSION}`);
        } else {
            console.log(`③ 태그 ${VERSION} 이미 존재 — 생략`);
        }
    } else {
        console.log('③ -dev 버전이므로 태그 생략');
    }

    // ④ push → Render 자동 배포
    console.log('④ GitHub push (Render 자동 배포)...');
    run('git push origin main');
    console.log(`\n✅ push 완료: ${VERSION}`);

    // ⑤ 실서버 반영 확인(#1310) — 안 되면 exit 1 이 아니라 큰 경고(push 는 이미 끝남)
    console.log(`⑤ 실서버 반영 확인 — ${LIVE_URL}/api/public/version 을 15초마다 최대 9분`);
    const w = await waitLive(VERSION);
    if (w.ok) console.log(`\n✅ 실서버 반영 확인 ${w.version} (${w.tries * POLL_MS / 1000}초 안)`);
    else bigWarn([`Render 반영 안 됨 — 대시보드 Deploys 확인(9분 동안 실서버 = ${w.version || '읽기 실패 ' + (w.error || '')})`,
        '기동 실패(DB 초기화 시간 초과 등)면 Render 로그를 보고 원인을 고친 뒤 다시 배포 · 손님 화면은 직전 버전 그대로일 수 있어요']);
    // ⑥ 나스 창구 반영(#1317) — 창구(akkome-desk /work)가 새 문서·도구를 받게 git pull --ff-only · 실패·망 밖이어도 배포는 끝난 상태(exit 1 아님)
    //   Render 반영 확인이 실패(🔴)해도 창구는 받음(총괄 11/27) · 그 줄 앞에 「서버 반영은 실패 상태」를 같이 찍음
    if (!w.ok) console.log('⑥ (서버 반영은 실패 상태 — 창구는 그래도 받음 · 창구 새 도구가 새 서버 API 를 부르면 Render 를 먼저 살릴 것)');
    deskPull();
    console.log('   ⚠️ CHANGELOG.md 갱신 여부를 확인하세요.');
}

// #1317 나스 창구 pull — scripts/nas-desk-pull.py(paramiko · 접속 정보는 이 PC ~/.akkome/nas.txt 에서만) 의 마지막 줄 JSON → 한 줄 · 결과 dict 돌려줌(검증용 runner 주입)
function deskPull(runner) {
    if (!runner && NAS.isNas()) return nasDeskPull();
    const helper = path.join(__dirname, 'nas-desk-pull.py');
    let res = null;
    try {
        const raw = runner ? runner(helper) : (() => {
            for (const py of ['python', 'py']) {
                try { return execSync(`${py} "${helper}"`, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 180000 }); }
                catch (e) { if (e && e.stdout && String(e.stdout).trim()) return String(e.stdout); if (!/not recognized|not found|ENOENT|찾을 수 없/i.test(String((e && e.stderr) || (e && e.message) || ''))) throw e; }
            }
            return '';
        })();
        const last = String(raw || '').trim().split(/\r?\n/).pop() || '';
        res = JSON.parse(last);
    } catch (e) { res = { status: 'fail', msg: '도우미 실행 실패(' + String((e && e.message) || e).slice(0, 80) + ')' }; }
    if (res.status === 'ok') console.log(`⑥ ✅ 나스 창구 = ${res.commit}${res.msg ? ' · ' + res.msg : ''}`);
    else if (res.status === 'skip') console.log(`⑥ 나스 창구 반영 건너뜀(${res.why || '이유 없음'})`);
    else bigWarn([`나스 창구 pull 실패 — 손으로 확인(${res.msg || ''})`, '창구 컨테이너 /work 에 손으로 고친 파일이 있으면 그것부터(창구 새 문서·도구가 안 들어간 상태)']);
    return res;
}

// #1334-H 나스 안 = SSH 없이 /work 를 당김 · 대기 프로그램에 올라가 있는 파일이 바뀌었으면 다시 켜는 법을 크게(자동으로 켜지 않음)
function nasDeskPull(runner) {
    const res = NAS.pullDesk(runner || (cmd => execSync(cmd, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 180000 })));
    if (res.status !== 'ok') { bigWarn([`창구(/work) pull 실패 — 손으로 확인(${res.msg})`, '/work 에 손으로 고친 파일이 있으면 그것부터(창구 새 문서·도구가 안 들어간 상태)']); return res; }
    console.log(`⑥ ✅ 창구(/work) = ${res.commit} · ${res.msg}`);
    const n = NAS.restartNeed(res.files);
    if (n.live.length) bigWarn(['창구 다시 켜기 필요 — 바뀐 파일: ' + n.live.join(' · '), ...NAS.RESTART_LINES]);
    if (n.guard) bigWarn(['launcher-guard.js 가 바뀌었어요 — 감시자는 컨테이너를 다시 켜야 바뀝니다(나스 터미널도 같이 꺼짐 · 나스 관리 화면에서)']);
    return res;
}

if (require.main === module && process.argv.includes('--desk-only')) {   // #1317 배포 없이 창구 pull 만(문서만 고쳐 이미 푸시된 뒤 등)
    console.log('🖥️ 나스 창구 반영만(배포 0)');
    deskPull();
} else if (require.main === module) {
    main().catch(err => {
        console.error('\n❌ 배포 중단:', err.message);
        console.error('   백업 실패 또는 push 실패 — 원인 해결 전까지 배포되지 않습니다.');
        process.exit(1);
    });
}
module.exports = { liveVersion, waitLive, checkPrevLive, deskPull, nasDeskPull, syntaxTargets, syntaxCheck };
Object.assign(module.exports, { parseDiff, backupDecision, decideBackup });   // #1442
