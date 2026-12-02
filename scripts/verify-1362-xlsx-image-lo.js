// #1362 xlsx-image.js LibreOffice 갈래 검증 — 실DB·외부 0 · 임시 폴더만
//   노트북(윈도): ①윈도(엑셀) 길 글자 그대로(HEAD 대조) ②soffice 없을 때 = 옛 no_excel 과 같음 ③soffice 실패 = 엑셀만 + lo_error · 반쪽 파일 0
//                 ④시트 고르기·사본 손질(LO_PREP 을 떼어 python 으로) = 서류 시트만 · --sheet · --all · 숨김 · 인쇄 영역 절대 주소 · 넘친 글 밑 테두리 · 0 숨김 · 원본 무변경
//   나스(리눅스 · soffice 있음): node scripts/verify-1362-xlsx-image-lo.js --live <xlsx> [--no-text 낱말] [--doc 서류시트이름] [--skip 기록시트이름]
const fs = require('fs'), path = require('path'), os = require('os'); const { spawnSync, execFileSync } = require('child_process');
const ROOT = path.resolve(__dirname, '..'), XI = path.join(__dirname, 'desk', 'xlsx-image.js');
let pass = 0, fail = 0; const ok = (n, c) => { if (c) { pass++; console.log('  ✅', n); } else { fail++; console.log('  ❌', n); } };
const PY = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
const runXI = (script, args, env) => { const r = spawnSync(process.execPath, [script, ...args], { encoding: 'utf8', env: Object.assign({ PYTHON: PY }, process.env, env), timeout: 180000 }); let j = null; try { j = JSON.parse(String(r.stdout).trim().split('\n').pop()); } catch (_) { } return { r, j }; };
const argv = process.argv.slice(2), arg = k => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : ''; };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'v1362-'));
(async () => {
    if (argv.includes('--live')) {
        const x = path.resolve(arg('--live')), nt = arg('--no-text'), doc = arg('--doc'), skip = arg('--skip');
        const base = path.basename(x).replace(/\.xlsx$/i, '');
        const out = path.join(tmp, 'o'); const t = Date.now();
        const { j } = runXI(XI, [x, '--out', out], {});
        console.log('  걸린 시간', Date.now() - t, 'ms', j && j.lo_error ? '· lo_error ' + j.lo_error : '');
        ok('ok · engine libreoffice', j && j.ok && j.engine === 'libreoffice' && !j.no_excel);
        ok('PNG 1장 이상 · 파일 있음', j && j.files.length >= 1 && j.files.every(f => fs.existsSync(f.png) && f.png_kb > 0));
        const nameOk = (jj, stemOf) => jj && jj.files.every(f => { const st = stemOf(f); return (f.pages > 1 ? path.basename(f.png) === st + '_p' + f.page + '.png' : path.basename(f.png) === st + '.png') && (!f.pdf || path.basename(f.pdf) === st + '.pdf'); });
        ok('시트 하나 = <이름>.pdf/.png(시트 꼬리 없음 · 쪽 여럿이면 _pN)', j && new Set(j.files.map(f => f.sheet)).size === 1 && nameOk(j, () => base));
        if (doc && skip) { const aa = runXI(XI, [x, '--out', path.join(tmp, 'on'), '--all'], {}).j; ok('시트 둘 이상(--all) = <이름>_<시트>', aa && new Set(aa.files.map(f => f.sheet)).size >= 2 && nameOk(aa, f => base + '_' + f.sheet)); }
        ok('PDF = 시트마다 첫 칸에만 · 파일 있음', j && j.files.every(f => (f.page === 1) === !!f.pdf && (!f.pdf || fs.existsSync(f.pdf))));
        ok('PNG 긴 변 1,600 이하', j && j.files.every(f => { const b = fs.readFileSync(f.png); return Math.max(b.readUInt32BE(16), b.readUInt32BE(20)) <= 1600; }));
        if (doc) ok(`기본 = 서류 시트 「${doc}」만`, j && j.files.every(f => f.sheet === doc));
        if (skip) ok(`기록 시트 「${skip}」 = skipped_sheets 에 · 파일 없음`, j && (j.skipped_sheets || []).includes(skip) && !fs.readdirSync(out).some(f => f.includes(skip)));
        if (nt) { const txt = execFileSync(PY, ['-c', 'import sys,pymupdf;print("".join(p.get_text() for p in pymupdf.open(sys.argv[1])))', j.files[0].pdf], { encoding: 'utf8' }); ok(`메모 쪽지 글 「${nt}」 PDF 에 없음`, !txt.includes(nt)); }
        ok('임시 작업 폴더 남지 않음', !fs.readdirSync(os.tmpdir()).some(f => f.startsWith('akm-x1362-')));
        if (skip) {
            const a = runXI(XI, [x, '--out', path.join(tmp, 'oa'), '--all'], {}).j;
            ok('--all = 기록 시트도 나옴', a && a.ok && a.files.some(f => f.sheet === skip) && a.files.some(f => f.sheet === doc));
            const s = runXI(XI, [x, '--out', path.join(tmp, 'os'), '--sheet', skip], {}).j;
            ok('--sheet = 그 시트만', s && s.ok && s.files.length >= 1 && s.files.every(f => f.sheet === skip) && s.picked_by === 'sheet');
        }
        const r2 = runXI(XI, [x, '--out', path.join(tmp, 'o2'), '--no-pdf'], {}).j;
        ok('--no-pdf = PDF 안 남김 · PNG 는 있음', r2 && r2.ok && r2.files.every(f => !f.pdf) && !fs.readdirSync(path.join(tmp, 'o2')).some(f => f.endsWith('.pdf')));
        return;
    }
    // ① 윈도 길 = HEAD 글자 그대로 · 머리 18줄 그대로
    const cur = fs.readFileSync(XI, 'utf8').replace(/\r\n/g, '\n');
    const orig = execFileSync('git', ['show', 'e2d3165:scripts/desk/xlsx-image.js'], { cwd: ROOT, encoding: 'utf8' }).replace(/\r\n/g, '\n');   // #1362 전 판(12/2 13:30 인수인계 때 HEAD)
    const tail = s => s.slice(s.indexOf('\nconst outDir = path.resolve('));
    ok('윈도(엑셀) 길 = #1362 전 판과 같은 글자', tail(cur).length > 3000 && tail(cur) === tail(orig));
    ok('머리(1~18줄) = #1362 전 판과 같음', cur.split('\n').slice(0, 18).join('\n') === orig.split('\n').slice(0, 18).join('\n'));
    // 시험용 통합문서(exceljs): 기록 시트 · 서류 시트(인쇄 영역 · 넘친 글 · 0 칸) · 빈 시트
    const ExcelJS = require(path.join(ROOT, 'node_modules', 'exceljs'));
    const wb = new ExcelJS.Workbook();
    const w1 = wb.addWorksheet('발행내역'); w1.getCell('A1').value = '번호'; w1.getCell('B1').value = '업체';
    const w2 = wb.addWorksheet('서류');
    const bd = { top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' } };
    for (const a of ['A2', 'B2', 'C2', 'D2', 'A3', 'B3', 'C3', 'D3']) w2.getCell(a).border = bd;
    w2.getCell('A2').value = '사 업 장'; w2.getCell('B2').value = '제주특별자치도 제주시';   // B 열 좁음 → C·D 까지 넘침(E 로는 안 감)
    w2.getCell('A3').value = '품명'; w2.getCell('B3').value = '노지감귤'; w2.getCell('C3').value = { formula: 'B4*0', result: 0 }; w2.getCell('D3').value = 5;
    w2.getColumn(2).width = 8; w2.getColumn(3).width = 8; w2.getColumn(4).width = 8;
    w2.pageSetup.printArea = 'A1:D6'; w2.views = [{}];   // views 가 있어야 sheetView 가 써짐(showZeros 넣을 자리)
    wb.addWorksheet('빈시트');
    wb.views = [{ activeTab: 0 }];
    const x = path.join(tmp, '시험 양식.xlsx'); await wb.xlsx.writeFile(x);
    // showZeros="0" 넣기(엑셀 「0 값 숨김」 꼴)
    execFileSync(PY, ['-c', 'import sys,zipfile,shutil\np=sys.argv[1];t=p+".t";z=zipfile.ZipFile(p);o=zipfile.ZipFile(t,"w",zipfile.ZIP_DEFLATED)\nfor i in z.infolist():\n  d=z.read(i.filename)\n  if i.filename=="xl/worksheets/sheet2.xml": d=d.replace(b"<sheetView ",b"<sheetView showZeros=\\"0\\" ",1)\n  o.writestr(i.filename,d)\no.close();z.close();shutil.move(t,p)', x]);
    const srcBytes = fs.readFileSync(x);
    // ② soffice 없음 = 옛 no_excel 과 같음
    const oldXI = path.join(tmp, 'desk', 'xlsx-image-orig.js'); fs.mkdirSync(path.dirname(oldXI)); fs.writeFileSync(oldXI, orig);
    const a = runXI(oldXI, [x], { XLSX_IMAGE_NO_EXCEL: '1' }).j, b = runXI(XI, [x], { XLSX_IMAGE_NO_EXCEL: '1', XLSX_IMAGE_NO_SOFFICE: '1' }).j;
    ok('soffice 없음 → 옛 no_excel 과 같은 JSON', a && b && JSON.stringify(a) === JSON.stringify(b) && b.no_excel === true);
    // ③ soffice 실패(가짜 = node 에 이상한 인자)
    const out = path.join(tmp, 'o'); fs.mkdirSync(out);
    fs.writeFileSync(path.join(out, '시험 양식.pdf'), 'old');
    const c = runXI(XI, [x, '--out', out], { XLSX_IMAGE_NO_EXCEL: '1', XLSX_IMAGE_SOFFICE: process.execPath }).j;
    ok('soffice 실패 → ok true · no_excel · files 0', c && c.ok === true && c.no_excel === true && c.files.length === 0);
    ok('soffice 실패 → lo_error 「PDF 변환 실패」', c && /PDF 변환 실패/.test(c.lo_error || ''));
    ok('soffice 실패 → note 는 옛 글 그대로', c && b && c.note === b.note);
    ok('전부터 있던 같은 이름 PDF 그대로 · 반쪽 파일 0', fs.readFileSync(path.join(out, '시험 양식.pdf'), 'utf8') === 'old' && fs.readdirSync(out).length === 1);
    ok('임시 작업 폴더 남지 않음', !fs.readdirSync(os.tmpdir()).some(f => f.startsWith('akm-x1362-')));
    ok('xls(옛 형식) → 엑셀만 + 사유', (() => { const xx = path.join(tmp, 'a.xls'); fs.writeFileSync(xx, 'x'); const j = runXI(XI, [xx], { XLSX_IMAGE_NO_EXCEL: '1', XLSX_IMAGE_SOFFICE: process.execPath }).j; return j && j.no_excel && /xls/.test(j.lo_error || ''); })());
    // ④ LO_PREP 떼어 돌리기
    const src = fs.readFileSync(XI, 'utf8'); const PREP = src.match(/const LO_PREP = String\.raw`([\s\S]*?)`;/)[1];
    const prep = (want, all) => { const w = fs.mkdtempSync(path.join(tmp, 'p-')); const r = spawnSync(PY, ['-c', PREP, x, w, want, all ? '1' : '0'], { encoding: 'utf8' }); let j = null; try { j = JSON.parse(String(r.stdout).trim().split('\n').pop()); } catch (_) { console.log(r.stderr); } return { j, w }; };
    const unzip = (f, part) => execFileSync(PY, ['-c', 'import sys,zipfile;sys.stdout.buffer.write(zipfile.ZipFile(sys.argv[1]).read(sys.argv[2]))', f, part], { encoding: 'utf8' });
    const d = prep('', false);
    ok('기본 = 서류 시트만(인쇄 영역) · 기록 시트는 skipped · 빈 시트는 안 셈', d.j && d.j.why === 'print_area' && d.j.pick.map(p => p.name).join() === '서류' && d.j.skipped.join() === '발행내역');
    ok('--all = 보이는·내용 있는 시트 전부(빈 시트 뺌)', (() => { const j = prep('', true).j; return j && j.pick.map(p => p.name).join() === '발행내역,서류'; })());
    ok('--sheet 이름 / 번호', (() => { const j1 = prep('발행내역', false).j, j2 = prep('2', false).j, j3 = prep('없는시트', false).j; return j1.pick.map(p => p.name).join() === '발행내역' && j2.pick.map(p => p.name).join() === '서류' && j3.pick.length === 0; })());
    const wbx = unzip(d.j.pick[0].file, 'xl/workbook.xml');
    const states = [...wbx.matchAll(/<sheet\b[^>]*?\/>/g)].map(m => (m[0].match(/name="([^"]*)"/) || [])[1] + ':' + ((m[0].match(/state="([^"]*)"/) || [])[1] || 'visible'));
    ok('사본 = 서류만 보이고 나머지 숨김', states.join() === '발행내역:hidden,서류:visible,빈시트:hidden');
    ok('사본 activeTab = 서류', /<workbookView\b[^>]*activeTab="1"/.test(wbx));
    const pa = (wbx.match(/<definedName\b[^>]*_xlnm\.Print_Area[^>]*>([^<]*)</) || [])[1] || '';
    ok('인쇄 영역 = 절대 주소($A$1:$D$6)', /\$A\$1:\$D\$6$/.test(pa));
    const sx = unzip(d.j.pick[0].file, 'xl/worksheets/sheet2.xml'), stx = unzip(d.j.pick[0].file, 'xl/styles.xml');
    const borders = [...stx.match(/<borders\b[^>]*>([\s\S]*?)<\/borders>/)[1].matchAll(/<border\b[^>]*?\/>|<border\b[^>]*?>[\s\S]*?<\/border>/g)].map(m => m[0]);
    const xfs = [...stx.match(/<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/)[1].matchAll(/<xf\b[^>]*?\/>|<xf\b[^>]*?>[\s\S]*?<\/xf>/g)].map(m => m[0]);
    const bOf = a => { const m = sx.match(new RegExp('<c r="' + a + '"[^>]*?\\bs="(\\d+)"')); return m ? borders[+(xfs[+m[1]].match(/borderId="(\d+)"/) || [])[1]] : ''; };
    const has = (b, sd) => new RegExp('<' + sd + ' style=').test(b);
    ok('넘친 글 밑: B2 오른쪽·C2 양쪽·D2 왼쪽 테두리 뺌(바깥 D2 오른쪽은 남김)', !has(bOf('B2'), 'right') && has(bOf('B2'), 'left') && !has(bOf('C2'), 'left') && !has(bOf('C2'), 'right') && !has(bOf('D2'), 'left') && has(bOf('D2'), 'right'));
    ok('넘치지 않는 줄(3행)은 테두리 그대로', ['A3', 'B3', 'D3'].every(a => has(bOf(a), 'left') && has(bOf(a), 'right')));
    ok('넘친 줄 위·아래 테두리는 그대로', has(bOf('C2'), 'top') && has(bOf('C2'), 'bottom'));
    ok('borders·cellXfs count 맞음', +(stx.match(/<borders\b[^>]*count="(\d+)"/) || [])[1] === borders.length && +(stx.match(/<cellXfs\b[^>]*count="(\d+)"/) || [])[1] === xfs.length);
    ok('시험 자료에 showZeros="0" 들어감', /<sheetView\b[^>]*showZeros="0"/.test(sx));
    ok('0 값 숨김 시트: 값 0 인 수식 칸 C3 비움 · 5 인 D3 그대로', /<c r="C3"[^>]*\/>/.test(sx) && /<c r="D3"[^>]*>\s*<v>5<\/v>/.test(sx));
    ok('원본 xlsx 무변경', Buffer.compare(fs.readFileSync(x), srcBytes) === 0);
})().catch(e => { fail++; console.log('  ❌ 예외', e.message); }).finally(() => {
    fs.rmSync(tmp, { recursive: true, force: true });
    console.log(`\n${pass}/${pass + fail}`); process.exit(fail ? 1 : 0);
});
