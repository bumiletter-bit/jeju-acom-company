// #591 엑셀 서류 → 그림(PNG) · PDF — 창구가 만든 양식(사고서류·거래명세서·견적서 등)을 화면에서 바로 보고 그림만 내려받아 보낼 수 있게
//   사용: node scripts/desk/xlsx-image.js <xlsx 경로> [--out <폴더>] [--sheet <이름|번호>] [--no-pdf]
//   방법(10/8 실측으로 정한 길): 이 PC 의 엑셀(Excel COM · Office 16)로 파일을 읽기 전용으로 연 뒤
//     ① 통합문서를 HTML 로 저장(SaveAs 44 · 엑셀이 병합 칸·테두리·글꼴·도장 그림까지 HTML 로 써 줌) → node 가 Playwright(Chromium · JS 끔)로 시트 표를 찍어 PNG
//     ② 시트마다 PDF 저장(ExportAsFixedFormat)
//   🔴 차트에 붙여 Export 하는 길은 창 없이(Visible false)는 빈 PNG(233b) · 창을 띄우면 멈춤 · 시트 Copy() 도 멈춤 — 쓰지 말 것.
//   메모리에서만 손질(원본 xlsx 는 저장하지 않음): 셀 메모 삭제(HTML 이 「[1]」 링크로 바꿔 찍음) · 인쇄 영역이 있으면 그 밖 행·열 숨김(보조 칸이 그림에 안 나오게).
//   출력: <out>/<파일이름>_<시트>.png (+ .pdf) · stdout 마지막 줄 = JSON { ok, files:[{sheet, png, pdf, png_kb, pdf_kb}], error }
//   🔴 엑셀 창은 안 띄움(Visible false · DisplayAlerts false) · 한 번에 한 파일 · 90초 안에 안 끝나면 우리가 띄운 엑셀만 닫고 실패로(대표가 열어 둔 엑셀은 안 건드림).
//   respond.js attachments 에 png·pdf 경로를 넣으면 카드에 그림 미리 보기 + 내려받기 버튼이 붙는다(ATTACH_EXT 에 png·pdf 있음).
const fs = require('fs'), path = require('path'); const { spawnSync } = require('child_process');
const ROOT = path.resolve(__dirname, '..', '..');
const argv = process.argv.slice(2); const opt = {}; const pos = [];
for (let i = 0; i < argv.length; i++) { if (argv[i] === '--out') opt.out = argv[++i]; else if (argv[i] === '--sheet') opt.sheet = argv[++i]; else if (argv[i] === '--no-pdf') opt.noPdf = true; else pos.push(argv[i]); }
const src = pos[0] ? path.resolve(pos[0]) : '';
const out = (o) => { console.log(JSON.stringify(o)); process.exit(o.ok ? 0 : 1); };
if (!src || !fs.existsSync(src)) out({ ok: false, error: '엑셀 파일 경로를 주세요(없음: ' + src + ')' });
if (!/\.xlsx?$/i.test(src)) out({ ok: false, error: 'xlsx·xls 만 됩니다' });
// #916 엑셀이 없는 컴퓨터(나스 리눅스 창구 · 또는 env XLSX_IMAGE_NO_EXCEL=1 로 흉내) = 그림·PDF 는 만들지 않는다 → 엑셀 파일만 첨부
// #1362 엑셀이 없어도 LibreOffice(soffice)가 있으면 = 윈도 길처럼 시트마다 파일(<이름>_<시트>.pdf · .png · 쪽이 여럿이면 _pN.png)
//   기본 = 서류 시트만(인쇄 영역이 잡힌 시트 → 없으면 저장 때 열려 있던 시트 → 그것도 비면 첫 시트 · 발행내역 같은 기록 시트는 안 나옴) · --sheet <이름|번호> = 그 시트 · --all = 보이는 시트 전부
//   방법 = 사본에서 대상 시트만 남기고 나머지를 숨김 + 셀 메모 쪽지 숨김 → soffice 한 번에 시트별 PDF → PyMuPDF 로 빈 쪽 빼고 PNG(긴 변 1,600 · 150dpi 이하)
//   실패하면 종전처럼 엑셀만(no_excel) + lo_error 한 칸 · 결과는 임시 폴더에서 다 만든 뒤에만 out 폴더로 옮김(반쪽 파일 0)
function noExcel(why) { out(Object.assign({ ok: true, files: [], no_excel: true, xlsx: src, note: '이 컴퓨터엔 엑셀이 없어 그림·PDF 는 만들지 않았어요 — attachments 에 엑셀 파일만 넣고, 답 글에 「그림 미리 보기 없이 엑셀 파일만 첨부했어요」 한 줄을 적어 주세요' }, why ? { lo_error: String(why).replace(/\s+/g, ' ').slice(0, 300) } : {})); }
const LO_PREP = String.raw`
import sys, zipfile, re, json, os, posixpath
from xml.sax.saxutils import unescape
src, work, want, allf = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4] == '1'
z = zipfile.ZipFile(src); names = z.namelist()
wb = z.read('xl/workbook.xml').decode('utf8')
rels = z.read('xl/_rels/workbook.xml.rels').decode('utf8')
rmap = {}
for m in re.finditer(r'<Relationship\b[^>]*>', rels):
    t = m.group(0); i = re.search(r'\bId="([^"]+)"', t); g = re.search(r'\bTarget="([^"]+)"', t)
    if i and g:
        tg = g.group(1); rmap[i.group(1)] = tg.lstrip('/') if tg.startswith('/') else posixpath.normpath(posixpath.join('xl', tg))
tags = re.findall(r'<sheet\b[^>]*?/>', wb)
sh = []
for k, t in enumerate(tags):
    nm = unescape(re.search(r'\bname="([^"]*)"', t).group(1), {'&apos;': "'", '&quot;': '"'})
    st = (re.search(r'\bstate="([^"]*)"', t) or [None, 'visible'])[1]
    rid = re.search(r'\br:id="([^"]+)"', t).group(1)
    part = rmap.get(rid, '')
    body = z.read(part).decode('utf8', 'replace') if part in names else ''
    sh.append({'k': k, 'name': nm, 'visible': st == 'visible', 'part': part, 'filled': bool(re.search(r'<v>|<is>', body))})
pa = set(int(m.group(1)) for m in re.finditer(r'<definedName\b[^>]*name="_xlnm.Print_Area"[^>]*localSheetId="(\d+)"', wb)) | set(int(m.group(1)) for m in re.finditer(r'<definedName\b[^>]*localSheetId="(\d+)"[^>]*name="_xlnm.Print_Area"', wb))
at = re.search(r'<workbookView\b[^>]*\bactiveTab="(\d+)"', wb); at = int(at.group(1)) if at else 0
ok = [s for s in sh if s['visible'] and s['filled']]
if want:
    pick = [s for s in ok if s['name'] == want or str(s['k'] + 1) == want]
    why = 'sheet'
elif allf:
    pick = ok; why = 'all'
else:
    pick = [s for s in ok if s['k'] in pa]; why = 'print_area'
    if not pick: pick = [s for s in ok if s['k'] == at]; why = 'active'
    if not pick: pick = ok[:1]; why = 'first'
def colnum(a):
    n = 0
    for ch in a: n = n * 26 + ord(ch) - 64
    return n
def overflow_fix(sx, stx, sst):
    # 엑셀은 글이 옆 빈칸으로 넘치면 그 사이 칸 테두리를 안 그림 · LibreOffice 는 글 위로 선을 그음(거래명세서 「사 업 장」 주소 줄 실측)
    # → 넘치는 글(어림 폭 > 제 칸 폭)이 덮는 빈칸 사이 세로 테두리만 뺀 새 서식을 붙임. 숫자·줄바꿈 칸·병합 칸·글이 든 옆칸은 그대로.
    cx = re.search(r'<cellXfs\b[^>]*>(.*?)</cellXfs>', stx, re.S); bx = re.search(r'<borders\b[^>]*>(.*?)</borders>', stx, re.S); fx = re.search(r'<fonts\b[^>]*>(.*?)</fonts>', stx, re.S)
    if not (cx and bx and fx): return sx, stx
    xfs = re.findall(r'<xf\b[^>]*?/>|<xf\b[^>]*?>.*?</xf>', cx.group(1), re.S)
    bds = re.findall(r'<border\b[^>]*?/>|<border\b[^>]*?>.*?</border>', bx.group(1), re.S)
    fsz = [float((re.search(r'<sz val="([\d.]+)"', f) or [0, '11'])[1]) for f in re.findall(r'<font\b[^>]*?/>|<font\b[^>]*?>.*?</font>', fx.group(1), re.S)]
    dw = re.search(r'<sheetFormatPr\b[^>]*defaultColWidth="([\d.]+)"', sx); dw = float(dw.group(1)) if dw else 8.43
    cw = {}
    for m in re.finditer(r'<col\b[^>]*>', sx):
        t = m.group(0); a = int(re.search(r'min="(\d+)"', t).group(1)); b = int(re.search(r'max="(\d+)"', t).group(1)); w = re.search(r'width="([\d.]+)"', t)
        if (re.search(r'hidden="(1|true)"', t)): w = None
        for c in range(a, min(b, a + 200) + 1): cw[c] = float(w.group(1)) if w else (0.0 if 'hidden' in t else dw)
    pt = lambda c: cw.get(c, dw) * 5.6   # 열 너비 1 ≈ 5.6pt(맑은 고딕 숫자 폭 + 여백 어림)
    merged = []
    for m in re.finditer(r'<mergeCell ref="([A-Z]+)(\d+):([A-Z]+)(\d+)"', sx): merged.append((int(m.group(2)), int(m.group(4)), colnum(m.group(1)), colnum(m.group(3))))
    inm = lambda r, c: next((g for g in merged if g[0] <= r <= g[1] and g[2] <= c <= g[3]), None)
    xf_attr = lambda i, k: (re.search(k + r'="(\d+)"', xfs[i]) or [0, '0'])[1]
    cells = {}; order = []
    for m in re.finditer(r'<c r="([A-Z]+)(\d+)"([^>]*?)(/>|>(.*?)</c>)', sx, re.S):
        c, r = colnum(m.group(1)), int(m.group(2)); a = m.group(3); body = m.group(5) or ''
        s = int((re.search(r'\bs="(\d+)"', a) or [0, '0'])[1]); t = (re.search(r'\bt="(\w+)"', a) or [0, 'n'])[1]
        v = re.search(r'<v>(.*?)</v>', body, re.S); txt = ''
        if t == 's' and v: txt = sst[int(v.group(1))] if int(v.group(1)) < len(sst) else ''
        elif t == 'str' and v: txt = unescape(v.group(1))
        elif t == 'inlineStr': txt = unescape(re.sub(r'<[^>]+>', '', body))
        cells[(r, c)] = {'s': s, 'txt': txt, 'filled': bool(v or t == 'inlineStr'), 'span': m.span(), 'attr': a}
    drop = {}   # (r,c) -> set('left'|'right')
    for (r, c), e in cells.items():
        if not e['txt'] or s_wrap(xfs[e['s']]) or inm(r, c): continue
        al = (re.search(r'<alignment\b[^>]*horizontal="(\w+)"', xfs[e['s']]) or [0, 'general'])[1]
        if al not in ('general', 'left'): continue
        fi = int(xf_attr(e['s'], 'fontId')); sz = fsz[fi] if fi < len(fsz) else 11.0
        need = sum(sz if ord(ch) > 0x2E7F else (0.3 if ch == ' ' else 0.6) * sz for ch in e['txt'].split('\n')[0]) + 4
        have = pt(c); k = c
        if need <= have * 1.05: continue
        while have < need:
            nb = cells.get((r, k + 1))
            if (nb and nb['filled']) or inm(r, k + 1) or k + 1 > c + 30: break
            drop.setdefault((r, k), set()).add('right'); drop.setdefault((r, k + 1), set()).add('left')
            k += 1; have += pt(k)
    if not drop: return sx, stx
    newb, newx = [], []; memo = {}
    def strip(b, sides):
        for sd in sides: b = re.sub(r'<' + sd + r'\b[^>]*?/>|<' + sd + r'\b[^>]*?>.*?</' + sd + '>', '<' + sd + '/>', b, flags=re.S)
        return b
    edits = []
    for (r, c), sides in drop.items():
        e = cells.get((r, c))
        if not e: continue   # 칸이 없으면 테두리도 없음
        bi = int(xf_attr(e['s'], 'borderId')); key = (e['s'], tuple(sorted(sides)))
        if key not in memo:
            nb = strip(bds[bi] if bi < len(bds) else '<border/>', sides); newb.append(nb)
            nx = re.sub(r'borderId="\d+"', 'borderId="%d"' % (len(bds) + len(newb) - 1), xfs[e['s']])
            if 'applyBorder' not in nx: nx = nx.replace('<xf ', '<xf applyBorder="1" ', 1)
            newx.append(nx); memo[key] = len(xfs) + len(newx) - 1
        edits.append((e['span'], e['attr'], memo[key]))
    for (a, b), attr, ni in sorted(edits, key=lambda z: -z[0][0]):
        seg = re.sub(r'^(<c r="[A-Z]+\d+")([^>]*?)(?=/?>)', lambda m: m.group(1) + (re.sub(r'\bs="\d+"', 's="%d"' % ni, m.group(2)) if re.search(r'\bs="\d+"', m.group(2)) else m.group(2) + ' s="%d"' % ni), sx[a:b], count=1)
        sx = sx[:a] + seg + sx[b:]
    stx = stx[:bx.start(1)] + bx.group(1) + ''.join(newb) + stx[bx.end(1):cx.start(1)] + cx.group(1) + ''.join(newx) + stx[cx.end(1):]
    stx = re.sub(r'(<borders\b[^>]*count=")\d+', lambda m: m.group(1) + str(len(bds) + len(newb)), stx)
    stx = re.sub(r'(<cellXfs\b[^>]*count=")\d+', lambda m: m.group(1) + str(len(xfs) + len(newx)), stx)
    return sx, stx
s_wrap = lambda xf: bool(re.search(r'wrapText="(1|true)"', xf))
def zero_fix(sx):
    # 시트가 「0 값 숨김」(showZeros="0")이면 엑셀은 0 을 빈칸으로 찍는데 LibreOffice 는 PDF 에 0 을 찍음(사고서류 실측) → 저장된 값이 0 인 숫자 칸을 빈 글로
    if not re.search(r'<sheetView\b[^>]*showZeros="(0|false)"', sx): return sx
    def one(m):
        a, body = m.group(2), m.group(4) or ''
        if re.search(r'\bt="(?!n")', a) or not re.search(r'<v>\s*-?0+(\.0+)?\s*</v>', body): return m.group(0)
        if re.search(r'<f\b[^>]*\bt="shared"[^>]*\bref=', body): return m.group(0)   # 공유 수식의 머리 칸은 다른 칸이 기대므로 그대로
        return m.group(1) + re.sub(r'\s+t="n"', '', a) + '/>'   # LibreOffice 는 열 때 수식을 다시 계산함 = 값만 비우면 0 이 되살아남 → PDF 사본에선 칸을 비움(0 이라 합계는 같음)
    return re.sub(r'(<c r="[A-Z]+\d+")([^>]*?)(/>|>(.*?)</c>)', lambda m: m.group(0) if m.group(3) == '/>' else one(m), sx, flags=re.S)
sst = []
if 'xl/sharedStrings.xml' in names:
    for si in re.findall(r'<si\b[^>]*>(.*?)</si>', z.read('xl/sharedStrings.xml').decode('utf8'), re.S):
        si = re.sub(r'<rPh\b.*?</rPh>', '', si, flags=re.S); sst.append(unescape(''.join(re.findall(r'<t\b[^>]*>(.*?)</t>', si, re.S)), {'&apos;': "'", '&quot;': '"'}))
stx0 = z.read('xl/styles.xml').decode('utf8') if 'xl/styles.xml' in names else ''
res = []
for n, s in enumerate(pick):
    fx_sheet, fx_style = None, None
    if stx0 and s['part'] in names:
        try: fx_sheet, fx_style = overflow_fix(z.read(s['part']).decode('utf8'), stx0, sst)
        except Exception as e: fx_sheet, fx_style = None, None   # 못 고치면 그대로(선이 보일 뿐)
        try: fx_sheet = zero_fix(fx_sheet if fx_sheet is not None else z.read(s['part']).decode('utf8'))
        except Exception as e: pass
    out = os.path.join(work, 's%d.xlsx' % (n + 1)); o = zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED)
    for info in z.infolist():
        d = z.read(info.filename)
        if info.filename == s['part'] and fx_sheet is not None:
            d = fx_sheet.encode('utf8')
        elif info.filename == 'xl/styles.xml' and fx_style is not None:
            d = fx_style.encode('utf8')
        elif info.filename == 'xl/workbook.xml':
            x = d.decode('utf8'); j = [0]
            def one(m):
                t = re.sub(r'\s+state="[^"]*"', '', m.group(0)); me = j[0] == s['k']; j[0] += 1
                return t if me else t.replace('<sheet ', '<sheet state="hidden" ', 1)
            x = re.sub(r'<sheet\b[^>]*?/>', one, x)
            # 숨긴 시트라도 인쇄 영역이 있으면 LibreOffice 가 PDF 에 넣음(실측) → 대상 말고는 인쇄 영역 이름을 뺌
            x = re.sub(r'<definedName\b[^>]*>[^<]*</definedName>', lambda m: m.group(0) if ('_xlnm.Print_' not in m.group(0) or ('localSheetId="%d"' % s['k']) in m.group(0)) else '', x)
            # 인쇄 영역 주소를 절대 주소로('견적서'!$A1:$L34 → $A$1:$L$34 · exceljs 가 이렇게 씀 · LibreOffice 는 반쪽 주소를 무시하고 옆 메모 칸까지 작게 찍음 = 4165 실측)
            def absref(m):
                head, body, tail = m.group(1), m.group(2), m.group(3)
                parts = []
                for rg in body.split(','):
                    i = rg.rfind('!'); pre, ref = (rg[:i + 1], rg[i + 1:]) if i >= 0 else ('', rg)
                    parts.append(pre + re.sub(r'\$?([A-Z]{1,3})\$?(\d+)', r'$\1$\2', ref))
                return head + ','.join(parts) + tail
            x = re.sub(r'(<definedName\b[^>]*name="_xlnm.Print_Area"[^>]*>)([^<]*)(</definedName>)', absref, x)
            x = re.sub(r'(<workbookView\b[^>]*?)\s+(activeTab|firstSheet)="\d+"', r'\1', x)
            x = re.sub(r'(<workbookView\b[^>]*?)\s+(activeTab|firstSheet)="\d+"', r'\1', x)
            x = x.replace('<workbookView ', '<workbookView activeTab="%d" ' % s['k'], 1)
            d = x.encode('utf8')
        elif info.filename.startswith('xl/worksheets/') and info.filename != s['part'] and info.filename.endswith('.xml'):
            d = re.sub(rb'\s+tabSelected="(1|true)"', b'', d)
        elif info.filename.lower().endswith('.vml'):
            d = re.sub(rb'<x:Visible\s*/>|<x:Visible>\s*</x:Visible>', b'', d).replace(b'visibility:visible', b'visibility:hidden')
        zi = zipfile.ZipInfo(info.filename, info.date_time); zi.compress_type = zipfile.ZIP_DEFLATED; zi.external_attr = info.external_attr
        o.writestr(zi, d)   # 원본 ZipInfo 를 넘기면 writestr 가 그 CRC·크기를 바꿔 다음 사본 읽기가 깨짐(Bad CRC)
    o.close(); res.append({'name': s['name'], 'file': out})
print(json.dumps({'pick': res, 'why': why, 'skipped': [s['name'] for s in ok if s not in pick]}))   # ascii 로 = 윈도 python 표준 출력 글자판(cp949)에 안 걸림
`;
const LO_PNG = String.raw`
import sys, json, pymupdf
src, pdf, stem = sys.argv[1], sys.argv[2], sys.argv[3]
d = pymupdf.open(src)
for i in range(d.page_count - 1, -1, -1):
    p = d[i]
    if not p.get_text().strip() and not p.get_images() and not p.get_drawings(): d.delete_page(i)
if d.page_count == 0:
    print(json.dumps({'err': 'empty'})); sys.exit(0)
d.save(pdf, garbage=3, deflate=True)
out = []
for i, p in enumerate(d):
    dpi = int(min(150, 1600 * 72 / max(p.rect.width, p.rect.height)))
    f = stem + ('.png' if d.page_count == 1 else '_p%d.png' % (i + 1)); p.get_pixmap(dpi=dpi).save(f); out.append(f)
print(json.dumps({'pngs': out}))
`;
if (process.platform !== 'win32' || process.env.XLSX_IMAGE_NO_EXCEL === '1') loRun();   // 아래 LO_PREP·LO_PNG 가 정해진 뒤에 부름
function loRun() {
    const os = require('os');
    const which = c => { try { const r = spawnSync('sh', ['-c', 'command -v ' + c], { encoding: 'utf8' }); return r.status === 0 ? String(r.stdout).trim() : ''; } catch (_) { return ''; } };
    const soffice = process.env.XLSX_IMAGE_NO_SOFFICE === '1' ? '' : (process.env.XLSX_IMAGE_SOFFICE || which('soffice'));
    if (!soffice) noExcel();   // LibreOffice 없음 = 종전 그대로(사유 칸 없음)
    if (!/\.xlsx$/i.test(src)) noExcel('xls(옛 형식)는 그림으로 못 바꿔요');
    const py = process.env.PYTHON || which('python3') || 'python3';
    const outDir = path.resolve(opt.out || path.join(ROOT, '★에이전트오피스', '받은파일'));
    const base = path.basename(src).replace(/\.xlsx?$/i, '');
    const work = fs.mkdtempSync(path.join(os.tmpdir(), 'akm-x1362-')), res = path.join(work, 'res');
    const done = () => { spawnSync('pkill', ['-9', '-f', work], { timeout: 5000 }); try { fs.rmSync(work, { recursive: true, force: true }); } catch (_) { } };   // 우리 임시 프로필로 뜬 soffice 만 정리
    const pyRun = (code, args) => { const r = spawnSync(py, ['-c', code, ...args], { encoding: 'utf8', timeout: 60000 }); let j = null; try { j = JSON.parse(String(r.stdout).trim().split('\n').pop()); } catch (_) { } return { r, j }; };
    try {
        fs.mkdirSync(res);
        // ① 시트 고르기 + 시트마다 사본(원본은 그대로)
        const P = pyRun(LO_PREP, [src, work, opt.sheet || '', process.argv.includes('--all') ? '1' : '0']);
        if (!P.j) throw new Error('시트 읽기 실패: ' + String(P.r.stderr || P.r.stdout || '').replace(/\s+/g, ' ').slice(-200));
        if (!P.j.pick.length) throw new Error(opt.sheet ? '그 시트가 없거나 비어 있어요: ' + opt.sheet : '그림으로 만들 시트가 없습니다(빈 통합문서)');
        // ② soffice 한 번에 시트별 PDF(임시 프로필 · 90초 상한)
        const r = spawnSync(soffice, ['-env:UserInstallation=file://' + path.join(work, 'prof'), '--headless', '--norestore', '--convert-to', 'pdf', '--outdir', work, ...P.j.pick.map(x => x.file)],
            { encoding: 'utf8', timeout: 90000, killSignal: 'SIGKILL', env: Object.assign({}, process.env, { HOME: work }) });
        if (r.error) throw new Error('PDF 변환 실패: ' + r.error.message);
        // ③ 시트마다 빈 쪽 빼고 PDF + PNG(임시 res 폴더에)
        const files = [], kb = f => Math.round(fs.statSync(f).size / 1024);
        for (const x of P.j.pick) {
            const pdfTmp = x.file.replace(/\.xlsx$/, '.pdf');
            if (!fs.existsSync(pdfTmp)) throw new Error('PDF 변환 실패(' + x.name + '): ' + String(r.stderr || r.stdout || '').replace(/\s+/g, ' ').slice(0, 200));
            const stem = P.j.pick.length === 1 ? base : base + '_' + String(x.name).replace(/[\\/:*?"<>|]/g, '_');   // 시트 하나만 나가면 꼬리 없음(거래처가 「_견적서」 같은 양식 시트 이름을 보지 않게 · 4166) · 둘 이상일 때만 _<시트>
            const G = pyRun(LO_PNG, [pdfTmp, path.join(res, stem + '.pdf'), path.join(res, stem)]);
            if (!G.j || G.j.err || !Array.isArray(G.j.pngs) || !G.j.pngs.length) throw new Error('PNG 만들기 실패(' + x.name + '): ' + String((G.j && G.j.err) || G.r.stderr || G.r.stdout || '').replace(/\s+/g, ' ').slice(-200));
            G.j.pngs.forEach((png, i) => files.push({ sheet: x.name, png: path.join(outDir, path.basename(png)), pdf: !opt.noPdf && i === 0 ? path.join(outDir, stem + '.pdf') : null, png_kb: kb(png), pdf_kb: !opt.noPdf && i === 0 ? kb(path.join(res, stem + '.pdf')) : null, page: i + 1, pages: G.j.pngs.length }));
        }
        // ④ 다 됐을 때만 out 폴더로
        fs.mkdirSync(outDir, { recursive: true });
        for (const f of fs.readdirSync(res)) { if (opt.noPdf && f.endsWith('.pdf')) continue; fs.copyFileSync(path.join(res, f), path.join(outDir, f)); }
        done();
        out({ ok: true, source: src, files, engine: 'libreoffice', picked_by: P.j.why, skipped_sheets: P.j.skipped,
            note: '시트마다 PDF·PNG(서류 시트만 · 기록 시트는 뺌 = skipped_sheets · 전부 필요하면 --all) — png·pdf 경로를 respond.js attachments 에 그대로 넣으면 카드에 그림 미리 보기 + 내려받기 버튼' });
    } catch (e) { done(); noExcel(e.message || e); }
}
const outDir = path.resolve(opt.out || path.join(ROOT, '★에이전트오피스', '받은파일'));
fs.mkdirSync(outDir, { recursive: true });
const base = path.basename(src).replace(/\.xlsx?$/i, '');
const stamp = Date.now().toString(36);
const htmBase = path.join(outDir, '_x591_' + stamp);   // HTML 재료(끝나면 지움)
const htm = htmBase + '.htm', htmDir = htmBase + '.files';
// PowerShell(Excel COM) — 메모 삭제 · 인쇄 영역 밖 숨김 → HTML 저장 1회 · 시트별 PDF
const ps = `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; $OutputEncoding = [System.Text.Encoding]::UTF8   # 한글 경로가 깨지지 않게(node 가 utf8 로 읽음)
$src = '${src.replace(/'/g, "''")}'
$outDir = '${outDir.replace(/'/g, "''")}'
$base = '${base.replace(/'/g, "''")}'
$htm = '${htm.replace(/'/g, "''")}'
$want = '${(opt.sheet || '').replace(/'/g, "''")}'
$noPdf = ${opt.noPdf ? '$true' : '$false'}
$res = @()
$xl = $null
try {
  $xl = New-Object -ComObject Excel.Application
  $xl.Visible = $false; $xl.DisplayAlerts = $false; $xl.ScreenUpdating = $false
  $wb = $xl.Workbooks.Open($src, 0, $true)   # ReadOnly
  $k = 0
  foreach ($ws in $wb.Worksheets) {
    if ($ws.Visible -ne -1) { continue }   # 숨긴 시트는 HTML 에도 안 나옴
    $k++
    $pick = ($want -eq '' -or $ws.Name -eq $want -or ([string]$ws.Index) -eq $want)
    $ur = $ws.UsedRange
    $empty = ($ur.Cells.Count -le 1 -and -not $ur.Cells.Item(1,1).Value2)
    if (-not $pick -or $empty) { $res += [pscustomobject]@{ sheet = $ws.Name; k = $k; skip = $true }; continue }
    # 셀 메모 삭제(메모리에서만 · HTML 저장 때 「[1]」 각주 링크로 찍히는 것 방지)
    try { while ($ws.Comments.Count -gt 0) { $ws.Comments.Item(1).Delete() } } catch {}
    try { while ($ws.CommentsThreaded.Count -gt 0) { $ws.CommentsThreaded.Item(1).Delete() } } catch {}
    # 인쇄 영역이 있으면 그 밖 행·열 숨김(보조 계산 칸이 그림에 안 나오게)
    try {
      $pa = $ws.PageSetup.PrintArea
      if ($pa) {
        $pr = $ws.Range($pa.Split(',')[0])
        $r1 = $pr.Row; $r2 = $pr.Row + $pr.Rows.Count - 1; $c1 = $pr.Column; $c2 = $pr.Column + $pr.Columns.Count - 1
        $ur2 = $ur.Row + $ur.Rows.Count - 1; $uc2 = $ur.Column + $ur.Columns.Count - 1
        if ($r1 -gt 1) { $ws.Range($ws.Rows.Item(1), $ws.Rows.Item($r1 - 1)).EntireRow.Hidden = $true }
        if ($ur2 -gt $r2) { $ws.Range($ws.Rows.Item($r2 + 1), $ws.Rows.Item($ur2)).EntireRow.Hidden = $true }
        if ($c1 -gt 1) { $ws.Range($ws.Columns.Item(1), $ws.Columns.Item($c1 - 1)).EntireColumn.Hidden = $true }
        if ($uc2 -gt $c2) { $ws.Range($ws.Columns.Item($c2 + 1), $ws.Columns.Item($uc2)).EntireColumn.Hidden = $true }
      }
    } catch {}
    $sheetSafe = ($ws.Name -replace '[\\\\/:*?"<>|]', '_')
    $png = Join-Path $outDir ($base + '_' + $sheetSafe + '.png')
    $pdf = Join-Path $outDir ($base + '_' + $sheetSafe + '.pdf')
    $pdfOk = $false
    if (-not $noPdf) { try { $ws.ExportAsFixedFormat(0, $pdf, 0, $true, $false) | Out-Null; $pdfOk = Test-Path $pdf } catch { $pdfOk = $false } }   # xlTypePDF=0
    $res += [pscustomobject]@{ sheet = $ws.Name; k = $k; skip = $false; png = $png; pdf = $(if ($pdfOk) { $pdf } else { $null }) }
  }
  $wb.SaveAs($htm, 44) | Out-Null   # 44 = xlHtml → <htm> + <htm>.files/sheet00N.htm
  $wb.Close($false) | Out-Null
} finally {
  if ($xl) { try { $xl.Quit() } catch {} ; try { [System.Runtime.InteropServices.Marshal]::ReleaseComObject($xl) | Out-Null } catch {} }
  [GC]::Collect(); [GC]::WaitForPendingFinalizers()
}
ConvertTo-Json -InputObject @($res) -Compress
`;
const excelPids = () => { try { return String(spawnSync('tasklist', ['/FI', 'IMAGENAME eq EXCEL.EXE', '/FO', 'CSV', '/NH'], { encoding: 'utf8', windowsHide: true }).stdout).split('\n').map(l => (l.match(/^"EXCEL\.EXE","(\d+)"/) || [])[1]).filter(Boolean); } catch (_) { return []; } };
const before = new Set(excelPids());   // 대표가 열어 둔 엑셀은 건드리지 않게 — 실패 때 우리가 띄운 것만 닫는다
const cleanup = () => { try { fs.unlinkSync(htm); } catch (_) { } try { fs.rmSync(htmDir, { recursive: true, force: true }); } catch (_) { } };
const tmp = path.join(require('os').tmpdir(), 'akm-xlsx-image-' + process.pid + '.ps1');
fs.writeFileSync(tmp, '﻿' + ps, 'utf8');   // BOM 필수(없으면 PowerShell 이 한글을 ANSI 로 읽어 깨짐)
const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', tmp], { encoding: 'utf8', timeout: 90000, windowsHide: true });
try { fs.unlinkSync(tmp); } catch (_) { }
// 우리가 띄운 엑셀이 Quit 뒤에도 남아 있으면(COM 참조 잔존 · 10/8 실측 1회) 그 프로세스만 닫는다 — 성공·실패 모두
for (const pid of excelPids()) if (!before.has(pid)) { try { spawnSync('taskkill', ['/PID', pid, '/F'], { windowsHide: true, timeout: 5000 }); } catch (_) { } }
if (r.error || r.status !== 0) {
    cleanup();
    out({ ok: false, error: '엑셀 변환 실패: ' + String((r.stderr || r.error && r.error.message || r.stdout || '')).replace(/\s+/g, ' ').slice(0, 300) });
}
let list = []; try { const j = JSON.parse(String(r.stdout).trim().split('\n').pop()); list = Array.isArray(j) ? j : (j ? [j] : []); } catch (e) { cleanup(); out({ ok: false, error: '결과를 읽지 못함: ' + String(r.stdout).slice(-200) }); }
if (!fs.existsSync(htmDir)) { cleanup(); out({ ok: false, error: 'HTML 재료 폴더가 없음: ' + htmDir }); }
(async () => {
    const { chromium } = require(path.join(ROOT, 'node_modules', 'playwright'));
    const files = [];
    const browser = await chromium.launch();
    try {
        // 시트 HTML 은 프레임 밖에서 열리면 스크립트가 다른 페이지로 넘겨 버린다 → JS 끄고 연다
        const ctx = await browser.newContext({ viewport: { width: 1100, height: 1400 }, deviceScaleFactor: 2, javaScriptEnabled: false });
        for (const x of list) {
            if (!x || x.skip) continue;
            const sheetHtm = path.join(htmDir, 'sheet' + String(x.k).padStart(3, '0') + '.htm');
            if (!fs.existsSync(sheetHtm)) continue;
            const pg = await ctx.newPage();
            await pg.goto('file:///' + sheetHtm.replace(/\\/g, '/'), { waitUntil: 'load', timeout: 20000 });
            await pg.waitForTimeout(400);
            // 본문 첫 표 = 시트(아래 표들은 메모 목록 등) · 여백 없이 표만
            const el = await pg.$('body > table, table');
            if (!el) { await pg.close(); continue; }
            await el.screenshot({ path: x.png, type: 'png' });
            await pg.close();
            files.push({ sheet: x.sheet, png: x.png, pdf: x.pdf || null, png_kb: Math.round(fs.statSync(x.png).size / 1024), pdf_kb: x.pdf && fs.existsSync(x.pdf) ? Math.round(fs.statSync(x.pdf).size / 1024) : null });
        }
    } finally { await browser.close().catch(() => { }); cleanup(); }
    if (!files.length) out({ ok: false, error: '그림으로 만들 시트가 없습니다(빈 통합문서 · 시트 이름 확인)' });
    out({ ok: true, source: src, files, note: 'png·pdf 경로를 respond.js attachments 에 그대로 넣으면 카드에 그림 미리 보기 + 내려받기 버튼' });
})().catch(e => { cleanup(); out({ ok: false, error: 'PNG 찍기 실패: ' + String(e.message || e).slice(0, 200) }); });
