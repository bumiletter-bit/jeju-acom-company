// #1373 검증 — scripts/desk/respond.js 10MB 넘는 첨부 = DB 첨부 건너뛰고 나스 공유폴더(/share-ao 길 · AKM_AO_ARCHIVE)로만
//   ① 순수 = splitAttachments(5개 상한·형식·빈 파일·없는 파일) · archiveBig(폴더 없음 = 노트북 · 성공 · 같은 이름 · 복사 실패)
//   ② respond.js 를 실제로 돌림(가짜 pool preload · 임시 HOME · 임시 공유폴더) = 큰 파일은 report_files INSERT 0 · 답 끝 위치 줄 · 작은 파일은 종전대로 · 답을 못 올리면 사본 거둠
//   실DB 0 · 나스 0 · 창구·외부 0 · 임시 폴더만
//   실행: node scripts/verify-1373-big-file.js
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), { spawnSync } = require('child_process');
const ROOT = path.join(__dirname, '..');
let pass = 0, fail = 0;
const ok = (c, m, x) => { if (c) { pass++; console.log('  ✅ ' + m); } else { fail++; console.log('  ❌ ' + m + (x !== undefined ? ' — ' + JSON.stringify(x).slice(0, 400) : '')); } };
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'v1373-'));
const AO = path.join(TMP, 'share-ao');   // 처음엔 없음(노트북 꼴)
process.env.AKM_AO_ARCHIVE = AO;          // require 전에(respond.js 는 읽을 때 값을 잡음)
const SRC = path.join(TMP, 'src'); fs.mkdirSync(SRC);
const mk = (name, bytes) => { const f = path.join(SRC, name); fs.writeFileSync(f, Buffer.alloc(bytes, 7)); return f; };
const MB = 1024 * 1024;
const ym = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 7);
let R = null;
(async () => {
    try {
        R = require('./desk/respond.js');
        const big = mk('산하홍_영상.mp4', 10 * MB + 1), edge = mk('딱10MB.pdf', 10 * MB), small = mk('명세서.xlsx', 2048), big2 = mk('큰서류.zip', 12 * MB);
        console.log('① 순수');
        ok(R.BIG_LIMIT === 10 * MB, '경계 = 10MB(종전 DB 상한과 같음)');
        let s = R.splitAttachments([big, edge, small]);
        ok(s.big.length === 1 && s.big[0].fp === big && s.small.length === 2 && s.small.includes(edge) && s.small.includes(small), '10MB 딱은 작은 쪽(DB) · 1바이트 넘으면 큰 쪽', s);
        s = R.splitAttachments([small, small, small, small, small, big]);
        ok(s.small.length === 5 && s.big.length === 0, '5개 상한 그대로(6번째는 안 봄)');
        const bad = (fn, re, m) => { let e = null; try { fn(); } catch (x) { e = x.message; } ok(e && re.test(e), m, e); };
        bad(() => R.splitAttachments([path.join(SRC, '없음.xlsx')]), /첨부 파일이 없습니다/, '없는 파일 = 종전처럼 멈춤');
        bad(() => R.splitAttachments([mk('나쁜.exe', 10)]), /올릴 수 없는 형식/, '형식 검사 = 큰 파일에도');
        bad(() => R.splitAttachments([mk('빈.txt', 0)]), /빈 파일/, '빈 파일 = 종전처럼 멈춤');
        bad(() => R.splitAttachments([mk('큰나쁜.iso', 11 * MB)]), /올릴 수 없는 형식/, '큰 파일도 형식 밖이면 멈춤');
        ok(R.splitAttachments(undefined).small.length === 0 && R.splitAttachments(null).big.length === 0, '첨부 없음 = 빈 두 묶음');

        let a = R.archiveBig([{ fp: big, size: 10 * MB + 1 }], 7001);
        ok(a.files.length === 0 && /공유폴더가 없는 곳이라/.test(a.line) && a.line.includes('산하홍_영상.mp4(10.0MB)') && !/undefined/.test(a.line), '공유폴더 없음(노트북) = 사본 0 · 사유 한 줄', a);
        fs.mkdirSync(AO);
        a = R.archiveBig([{ fp: big, size: 10 * MB + 1 }, { fp: big2, size: 12 * MB }], 7002);
        ok(a.files.length === 2 && fs.existsSync(path.join(AO, ym, '7002_산하홍_영상.mp4')) && fs.statSync(path.join(AO, ym, '7002_큰서류.zip')).size === 12 * MB, '성공 = /share-ao/YYYY-MM/<지시번호>_<이름> · 크기 같음', a);
        ok(a.line === `큰 파일이라 공유폴더에 넣었어요 · 위치 = 직원 PC 의 아꼼 › _에이전트오피스 › ${ym} › 7002_산하홍_영상.mp4 / 7002_큰서류.zip`, '위치 줄 글', a.line);
        a = R.archiveBig([{ fp: big, size: 10 * MB + 1 }], 7002);
        ok(a.files.length === 1 && path.basename(a.files[0]) === '7002_산하홍_영상 (2).mp4', '같은 이름 = (2) · 덮지 않음', a);
        a = R.archiveBig([{ fp: path.join(SRC, '사라짐.mp4'), size: 11 * MB }, { fp: big2, size: 12 * MB }], 7003);
        ok(a.files.length === 1 && /공유폴더에 넣었어요/.test(a.line) && /못 넣었어요: 사라짐\.mp4\(ENOENT\)/.test(a.line), '한 개 실패 = 된 것 위치 + 실패 사유 한 줄', a.line);
        {   // 보완 5: 복사 중간 실패 = 반쯤 쓴 사본 지움 · EEXIST = 남의 파일이라 안 지움
            const real = fs.copyFileSync;
            fs.copyFileSync = (s, d) => { fs.writeFileSync(d, 'half'); const e = new Error('no space'); e.code = 'ENOSPC'; throw e; };
            a = R.archiveBig([{ fp: big, size: 11 * MB }], 7005);
            fs.copyFileSync = real;
            ok(a.files.length === 0 && /못 넣었어요: 산하홍_영상\.mp4\(ENOSPC\)/.test(a.line) && !fs.existsSync(path.join(AO, ym, '7005_산하홍_영상.mp4')), '중간 실패(ENOSPC) = 반쯤 쓴 사본 지움 · 사유 한 줄', a);
            const other = path.join(AO, ym, '7006_산하홍_영상.mp4');
            fs.copyFileSync = (s, d) => { if (d === other) { fs.writeFileSync(other, 'someone'); } const e = new Error('exists'); e.code = 'EEXIST'; throw e; };
            a = R.archiveBig([{ fp: big, size: 11 * MB }], 7006);
            fs.copyFileSync = real;
            ok(a.files.length === 0 && /\(EEXIST\)/.test(a.line) && fs.readFileSync(other, 'utf8') === 'someone', 'EEXIST(그 사이 생긴 남의 파일) = 안 지움', a);
        }
        const notDir = path.join(TMP, 'file-not-dir'); fs.writeFileSync(notDir, 'x');
        process.env.AKM_AO_ARCHIVE = notDir; delete require.cache[require.resolve('./desk/respond.js')];
        a = require('./desk/respond.js').archiveBig([{ fp: big, size: 11 * MB }], 7004);
        ok(a.files.length === 0 && /공유폴더가 없는 곳이라/.test(a.line), '경로가 파일(폴더 아님) = 없는 것과 같게');
        process.env.AKM_AO_ARCHIVE = AO;

        console.log('② respond.js 실제 실행(가짜 pool)');
        const HOME = path.join(TMP, 'home'); fs.mkdirSync(path.join(HOME, '.akkome', 'logs'), { recursive: true });
        const PRE = path.join(TMP, 'pre.js'), OUT = path.join(TMP, 'out.json');
        fs.writeFileSync(PRE, `
const fs=require('fs');const db=require(${JSON.stringify(path.join(ROOT, 'scripts', 'desk', '_db.js'))});const OUT=${JSON.stringify(OUT)};
const st={files:[],hidden:[]};const save=()=>fs.writeFileSync(OUT,JSON.stringify(st));let fid=100;
db.pool.query=async(t,p)=>{const s=String(t).replace(/\\s+/g,' ').trim();
 if(/^SELECT id, status, run_id/.test(s))return{rows:[{id:Number(p[0]),status:'처리중',run_id:null,created_by_id:990001,content:'[검증469] 파일',no_payload:true}],rowCount:1};
 if(/^INSERT INTO report_files/.test(s)){st.files.push({name:p[0],size:p[3]});save();return{rows:[{id:++fid}],rowCount:1}}
 if(/^UPDATE report_files SET is_deleted/.test(s)){st.hidden.push(...p[0]);save();return{rows:[],rowCount:1}}
 if(/^UPDATE pending_orders SET status/.test(s)){if(process.env.V1373_STALE){return{rows:[],rowCount:0}}st.result=JSON.parse(p[2]);save();return{rows:[],rowCount:1}}
 return{rows:[],rowCount:0}};db.pool.end=async()=>{};`);
        const run = (id, j, env) => {
            const f = path.join(TMP, 'res-' + id + '.json'); fs.writeFileSync(f, JSON.stringify(j)); try { fs.unlinkSync(OUT); } catch (e) { }
            const r = spawnSync(process.execPath, ['-r', PRE, path.join(ROOT, 'scripts', 'desk', 'respond.js'), String(id), f], { encoding: 'utf8', cwd: ROOT, env: Object.assign({}, process.env, { HOME, USERPROFILE: HOME, AKM_AO_ARCHIVE: AO }, env || {}) });
            let o = {}; try { o = JSON.parse(fs.readFileSync(OUT, 'utf8')); } catch (e) { }
            return Object.assign({ files: [], hidden: [] }, o, { code: r.status, err: r.stderr });
        };
        let x = run(8001, { kind: 'answer', title: '영상', answer: '영상을 만들었어요.', attachments: [small, big] });
        ok(x.code === 0, '큰 파일이 섞여도 답 올리기 성공(종전 = 멈춤)', x.err);
        ok(x.files.length === 1 && x.files[0].name === '명세서.xlsx' && x.files[0].size === 2048, 'DB 첨부 = 작은 파일만(큰 파일 INSERT 0)', x.files);
        ok(x.result && x.result.files.length === 1 && x.result.files[0].label === '명세서.xlsx', '카드 내려받기 단추 = 작은 파일만', x.result && x.result.files);
        ok(fs.existsSync(path.join(AO, ym, '8001_명세서.xlsx')) && fs.existsSync(path.join(AO, ym, '8001_산하홍_영상.mp4')), '작은 파일 보관(종전) + 큰 파일 복사 둘 다 공유폴더에');
        ok(x.result && x.result.answer === `영상을 만들었어요.\n\n첨부는 10일 뒤 여기서 지워지고, 나스 폴더(직원 PC 의 아꼼 › _에이전트오피스 › ${ym})에 보관돼 있어요\n\n큰 파일이라 공유폴더에 넣었어요 · 위치 = 직원 PC 의 아꼼 › _에이전트오피스 › ${ym} › 8001_산하홍_영상.mp4`, '답 끝 = 종전 보관 줄 → 큰 파일 위치 줄', x.result && x.result.answer);
        x = run(8002, { kind: 'answer', answer: '큰 것만', attachments: [big2] });
        ok(x.code === 0 && x.files.length === 0 && x.result.files.length === 0 && /\n\n큰 파일이라 공유폴더에 넣었어요 · 위치 = .*8002_큰서류\.zip$/.test(x.result.answer) && !/첨부는 10일 뒤/.test(x.result.answer), '큰 파일만 = DB 0 · 보관 줄 없이 위치 줄만', x.result);
        x = run(8003, { kind: 'answer', answer: '작은 것만', attachments: [small] });
        ok(x.code === 0 && x.files.length === 1 && x.result.answer === `작은 것만\n\n첨부는 10일 뒤 여기서 지워지고, 나스 폴더(직원 PC 의 아꼼 › _에이전트오피스 › ${ym})에 보관돼 있어요`, '작은 파일만 = 종전과 같은 답 글');
        x = run(8004, { kind: 'answer', answer: '노트북', attachments: [big] }, { AKM_AO_ARCHIVE: path.join(TMP, 'none') });
        ok(x.code === 0 && x.files.length === 0 && /\n\n큰 파일 산하홍_영상\.mp4\(10\.0MB\)은 10MB가 넘어 여기 올리지 못했고, 공유폴더가 없는 곳이라 넣지도 못했어요/.test(x.result.answer), '노트북 창구(공유폴더 없음) = 답은 올라가고 사유 한 줄', x.result);
        x = run(8005, { kind: 'answer', answer: 'x', attachments: [path.join(SRC, '없는.xlsx')] });
        ok(x.code === 1 && /첨부 파일이 없습니다/.test(x.err) && !x.result, '없는 파일 = 종전처럼 답 안 올림');
        x = run(8006, { kind: 'answer', answer: '늦음', attachments: [small, big] }, { V1373_STALE: '1' });
        ok(x.code === 1 && /결과를 올리지 않았습니다/.test(x.err) && x.hidden.length === 1, '사람이 채팅 종료 = 답 안 올림 · 작은 첨부 숨김(종전)', x.err);
        ok(!fs.existsSync(path.join(AO, ym, '8006_산하홍_영상.mp4')) && !fs.existsSync(path.join(AO, ym, '8006_명세서.xlsx')), '그때 큰 파일 사본도 거둠');
        x = run(8007, { kind: 'error', error: '실패', attachments: [big] });
        ok(x.code === 0 && x.files.length === 0 && !fs.existsSync(path.join(AO, ym, '8007_산하홍_영상.mp4')), '답(answer) 아닌 결과는 첨부를 안 봄(종전)');
    } finally {
        try { await (R && require('./desk/_db.js').pool.end()); } catch (e) { }
        fs.rmSync(TMP, { recursive: true, force: true });
    }
    console.log(`\n${pass}/${pass + fail}`);
    process.exit(fail ? 1 : 0);
})().catch(e => { console.error('멈춤:', e.stack || e.message); process.exit(1); });
