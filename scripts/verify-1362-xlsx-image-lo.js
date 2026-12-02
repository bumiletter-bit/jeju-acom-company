// #1362 xlsx-image.js LibreOffice 갈래 검증 — 실DB·외부 0 · 임시 폴더만
//   노트북(윈도): ①윈도(엑셀) 길 글자 그대로(HEAD 대조) ②soffice 없을 때 출력 = 옛 no_excel 과 같음 ③soffice 가 실패하면 엑셀만 + lo_error · 반쪽 파일 0
//   나스(리눅스 · soffice 있음): node scripts/verify-1362-xlsx-image-lo.js --live <xlsx> [--no-text 낱말]  = 실제 PDF·PNG 생김 · 메모 쪽지 글이 PDF 에 없음
const fs = require('fs'), path = require('path'), os = require('os'); const { spawnSync, execFileSync } = require('child_process');
const ROOT = path.resolve(__dirname, '..'), XI = path.join(__dirname, 'desk', 'xlsx-image.js');
let pass = 0, fail = 0; const ok = (n, c) => { if (c) { pass++; console.log('  ✅', n); } else { fail++; console.log('  ❌', n); } };
const runXI = (script, args, env) => { const r = spawnSync(process.execPath, [script, ...args], { encoding: 'utf8', env: Object.assign({}, process.env, env), timeout: 120000 }); let j = null; try { j = JSON.parse(String(r.stdout).trim().split('\n').pop()); } catch (_) { } return { r, j }; };
const argv = process.argv.slice(2), live = argv.indexOf('--live');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'v1362-'));
try {
    if (live >= 0) {
        const x = path.resolve(argv[live + 1]), nt = argv.indexOf('--no-text') >= 0 ? argv[argv.indexOf('--no-text') + 1] : '';
        const out = path.join(tmp, 'o'); const t = Date.now();
        const { j } = runXI(XI, [x, '--out', out], {});
        console.log('  걸린 시간', Date.now() - t, 'ms');
        ok('ok · engine libreoffice', j && j.ok && j.engine === 'libreoffice' && !j.no_excel);
        ok('PNG 1장 이상 · 파일 있음', j && j.files.length >= 1 && j.files.every(f => fs.existsSync(f.png) && f.png_kb > 0));
        ok('PDF 1개 · 첫 칸에만', j && j.files[0].pdf && fs.existsSync(j.files[0].pdf) && j.files.slice(1).every(f => !f.pdf));
        ok('PNG 긴 변 1,600 이하', j && j.files.every(f => { const b = fs.readFileSync(f.png); const w = b.readUInt32BE(16), h = b.readUInt32BE(20); return Math.max(w, h) <= 1600; }));
        if (nt) { const txt = execFileSync(process.env.PYTHON || 'python3', ['-c', 'import sys,pymupdf;print("".join(p.get_text() for p in pymupdf.open(sys.argv[1])))', j.files[0].pdf], { encoding: 'utf8' }); ok(`메모 쪽지 글 「${nt}」 PDF 에 없음`, !txt.includes(nt)); }
        ok('임시 작업 폴더 남지 않음', !fs.readdirSync(os.tmpdir()).some(f => f.startsWith('akm-x1362-')));
        const r2 = runXI(XI, [x, '--out', path.join(tmp, 'o2'), '--no-pdf'], {}).j;
        ok('--no-pdf = PDF 안 남김 · PNG 는 있음', r2 && r2.ok && r2.files.every(f => !f.pdf) && !fs.readdirSync(path.join(tmp, 'o2')).some(f => f.endsWith('.pdf')));
    } else {
        // ① 윈도 길(맨 앞 top-level `const outDir` 부터 끝까지) = HEAD 와 글자 그대로
        const cur = fs.readFileSync(XI, 'utf8').replace(/\r\n/g, '\n');
        const head = execFileSync('git', ['show', 'HEAD:scripts/desk/xlsx-image.js'], { cwd: ROOT, encoding: 'utf8' }).replace(/\r\n/g, '\n');
        const tail = s => s.slice(s.indexOf('\nconst outDir = path.resolve('));
        ok('윈도(엑셀) 길 = HEAD 와 같은 글자', tail(cur).length > 3000 && tail(cur) === tail(head));
        ok('머리(1~18줄) = HEAD 와 같음', cur.split('\n').slice(0, 18).join('\n') === head.split('\n').slice(0, 18).join('\n'));
        // ② soffice 없음 = 옛 no_excel 출력과 같음
        const x = path.join(tmp, '시험 양식.xlsx'); fs.writeFileSync(x, 'PK');
        const oldXI = path.join(tmp, 'desk', 'xlsx-image-head.js'); fs.mkdirSync(path.dirname(oldXI)); fs.writeFileSync(oldXI, head);
        const a = runXI(oldXI, [x], { XLSX_IMAGE_NO_EXCEL: '1' }).j, b = runXI(XI, [x], { XLSX_IMAGE_NO_EXCEL: '1', XLSX_IMAGE_NO_SOFFICE: '1' }).j;
        ok('soffice 없음 → 옛 no_excel 과 같은 JSON', a && b && JSON.stringify(a) === JSON.stringify(b) && b.no_excel === true);
        // ③ soffice 실패(가짜 = node 에 이상한 인자) → 엑셀만 + lo_error · out 폴더에 반쪽 파일 0 · 임시 폴더 0
        const out = path.join(tmp, 'o'); fs.mkdirSync(out);
        fs.writeFileSync(path.join(out, '시험 양식.pdf'), 'old');   // 전부터 있던 같은 이름 파일 = 지우면 안 됨(2초 여유 밖으로 시각 돌림)
        const old = Date.now() / 1000 - 60; fs.utimesSync(path.join(out, '시험 양식.pdf'), old, old);
        const c = runXI(XI, [x, '--out', out], { XLSX_IMAGE_NO_EXCEL: '1', XLSX_IMAGE_SOFFICE: process.execPath }).j;
        ok('soffice 실패 → ok true · no_excel · files 0', c && c.ok === true && c.no_excel === true && c.files.length === 0);
        ok('soffice 실패 → lo_error 「PDF 변환 실패」', c && /PDF 변환 실패/.test(c.lo_error || ''));
        ok('soffice 실패 → note 는 옛 글 그대로', c && b && c.note === b.note);
        ok('전부터 있던 같은 이름 PDF 는 그대로', fs.readFileSync(path.join(out, '시험 양식.pdf'), 'utf8') === 'old' && fs.readdirSync(out).length === 1);
        ok('임시 작업 폴더 남지 않음', !fs.readdirSync(os.tmpdir()).some(f => f.startsWith('akm-x1362-')));
        // ④ 원본 xlsx 무변경
        ok('원본 xlsx 그대로', fs.readFileSync(x, 'utf8') === 'PK');
    }
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }
console.log(`\n${pass}/${pass + fail}`); process.exit(fail ? 1 : 0);
