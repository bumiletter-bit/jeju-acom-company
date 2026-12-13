// #582 공유폴더 색인 — 사용: node scripts/desk/share-index.js [--update] [--files-only] [--status]
//   대상 = 사무실 나스 \\192.168.0.22\아꼼 (#912 10/29 · 종전 발주컴퓨터 \\192.168.0.10\공유폴더 · 전 직원 공유 · 대표 확정 2026-10-08 「지금 자료는 다 공유돼도 돼」).
//   만드는 것(대표 PC 비공개 폴더 · 저장소 제외 · 손님 정보가 들어 있으므로 DB·리포에 넣지 않는다):
//     ★에이전트오피스/비공개/공유폴더_색인/files.json     — 공유폴더 전체 파일 이름·경로·크기·수정 시각(파일 찾기용)
//     ★에이전트오피스/비공개/공유폴더_색인/invoices.json  — ★송장 엑셀(Sheet1)의 줄 = 날짜·거래처·수취인·연락처(숫자만)·옵션·수량·주소·송장번호·파일(주문 이력 찾기용)
//   --update(기본): 파일 목록은 매번 새로 걷고, 송장 엑셀은 수정 시각이 바뀐 파일만 다시 읽는다(첫 실행 3,500여 파일 10~20분 · 그 뒤 몇 초).
//   share-find.js · invoice-find.js 가 색인이 60분 넘게 오래됐으면 이 스크립트를 먼저 부른다.
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const SHARE = process.env.AKM_SHARE || '\\\\192.168.0.22\\아꼼';
const INV_DIR = path.join(SHARE, '★송장');
// 🔴 색인은 OneDrive 밖(로컬 앱 데이터)에 둔다 — 손님 이름·번호·주소 78만 줄이라 클라우드 동기화·저장소 어디에도 올리지 않는다(워커2 지적 10/8)
const OUT = path.join(process.env.LOCALAPPDATA || require('os').homedir(), 'akkome', '공유폴더_색인');
const FILES_JSON = path.join(OUT, 'files.json'), INV_JSON = path.join(OUT, 'invoices.json'), INV_ADDR_JSON = path.join(OUT, 'invoices-addr.json');   // 주소는 따로(색인 400MB → 절반) · #1445 주소 파일은 gen + 엑셀마다 시작 순번·줄 수·줄 지문으로 본 파일과 짝을 확인한 뒤에만 씀(attachAddr · fileAddrSlot)
const digits = s => String(s == null ? '' : s).replace(/\D/g, '');
const cellStr = v => { if (v == null) return ''; if (typeof v === 'object') { if (v.richText) return v.richText.map(t => t.text).join(''); if (v.result !== undefined) return cellStr(v.result); if (v.text) return String(v.text); if (v instanceof Date) return v.toISOString().slice(0, 10); } return String(v).trim(); };

function walk(dir, out, rel) {
    let ents; try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return out; }
    for (const e of ents) {
        if (e.name === 'Thumbs.db' || e.name === 'desktop.ini' || /^~\$/.test(e.name)) continue;
        const p = path.join(dir, e.name), r = rel ? rel + '\\' + e.name : e.name;
        if (e.isDirectory()) walk(p, out, r);
        else { let st; try { st = fs.statSync(p); } catch (_) { continue; } out.push({ p: r, n: e.name, s: st.size, m: Math.round(st.mtimeMs) }); }
    }
    return out;
}
// 파일 이름·폴더에서 날짜·거래처 뽑기 — 「제주아꼼이네송장(대성)10.07.xlsx」 + 폴더 「2026대성」 / 「2025\2025효돈」 / 「2020\…12.08일 1차」
function metaOf(rel) {
    const parts = rel.split('\\'); const name = parts[parts.length - 1];
    let year = null; for (const seg of parts) { const m = seg.match(/(20\d\d)/); if (m) { year = +m[1]; break; } }
    const md = name.match(/(\d{1,2})\s*[.\-_]\s*(\d{1,2})(?!\d)/); const ymd = name.match(/(\d{2})(\d{2})(\d{2})(?!\d)/);
    let date = null;
    if (md && year) date = `${year}-${String(+md[1]).padStart(2, '0')}-${String(+md[2]).padStart(2, '0')}`;
    else if (ymd) date = `20${ymd[1]}-${ymd[2]}-${ymd[3]}`;
    let partner = null; const all = parts.join(' ');
    if (/효돈/.test(all) && /안성/.test(name)) partner = '효돈농협 안성(한진택배)';   /* #1432 「제주아꼼이네송장(효돈 안성)MM.DD.xlsx」 = 안성 거점에서 한진택배로 나간 것 */
    else if (/효돈/.test(all)) partner = '효돈농협'; else if (/대성/.test(all)) partner = '대성(시온)'; else if (/길영/.test(all)) partner = '길영'; else if (/옥수수|초당/.test(all)) partner = '초당옥수수'; else if (/취나물/.test(all)) partner = '취나물'; else if (/산하홍/.test(all)) partner = '산하홍'; else if (/단체/.test(all)) partner = '단체'; else if (/쿠팡/.test(all)) partner = '쿠팡리뷰건';
    return { year, date, partner };
}
const FMT = 2;   // 색인 줄 형식 — 올리면 옛 형식 파일을 다시 읽는다
const FMT_EX = 3;   // #1432 안성 파일(둘째 시트 = 조공이 돌려준 꼴 · 「송장번호」 칸)만의 형식 — 이 파일들만 한 번 다시 읽는다(다른 파일은 FMT 그대로 = 다시 안 읽음)
const needFmt = name => /안성/.test(name) ? FMT_EX : FMT;
async function readInvoice(absPath, rel) {
    const ExcelJS = require(path.join(ROOT, 'node_modules', 'exceljs'));
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.readFile(absPath);
    const meta = metaOf(rel); const rows = [];
    const ws = wb.worksheets[0]; if (!ws) return rows;
    // 머리글 찾기(첫 6행 안)
    let headRow = 0, col = {};
    for (let r = 1; r <= Math.min(6, ws.rowCount) && !headRow; r++) {
        const vals = ws.getRow(r).values; const map = {};
        vals.forEach((v, i) => { const s = cellStr(v).replace(/\s/g, ''); if (s) map[s] = i; });
        if (map['수취인명'] || map['고객명/수신인'] || map['받는분']) { headRow = r; col = map; }
    }
    if (!headRow) return rows;
    const pick = (row, keys) => { for (const k of keys) if (col[k]) return cellStr(row.getCell(col[k]).value); return ''; };
    // 2번째 시트(택배사 접수 목록 · 운송장 한 줄 = 상자 하나)의 운송장번호를 받는분 전화+이름으로 모은다.
    //   #582-b: 한 분께 상자가 둘 이상 가면 운송장도 여럿이다 — 종전에는 첫 운송장만 남겨 나머지가 빠졌다(10/07 실측 75건). 이제 전부 모아 주문 줄에 나눠 붙인다.
    const tracking = {};   // 키 → [{ no, pn(상품명), used }]
    const ws2 = wb.worksheets[1];
    if (ws2) {
        let h2 = 0, c2 = {};
        for (let r = 1; r <= Math.min(6, ws2.rowCount) && !h2; r++) { const map = {}; ws2.getRow(r).values.forEach((v, i) => { const s = cellStr(v).replace(/\s/g, ''); if (s) map[s] = i; }); if (map['운송장번호'] || map['송장번호']) { h2 = r; c2 = map; } }   /* #1432 「송장번호」 = 안성(조공·한진택배)이 돌려준 꼴 */
        if (h2) {
            const trCol = c2['운송장번호'] || c2['송장번호'];
            const telCol = c2['받는분전화번호'] || c2['수취인연락처1'] || c2['수취인연락처']; const nameCol = c2['받는분'] || c2['수취인명'];
            for (let r = h2 + 1; r <= ws2.rowCount; r++) {
                const row = ws2.getRow(r); const no = cellStr(row.getCell(trCol).value); if (!no) continue;
                const key = digits(telCol ? row.getCell(telCol).value : '') + '|' + (nameCol ? cellStr(row.getCell(nameCol).value) : '');
                const pnCol = c2['상품명'] || c2['단품명'] || c2['상품명(수집)']; const pn = pnCol ? cellStr(row.getCell(pnCol).value).replace(/\s+/g, '') : '';
                (tracking[key] = tracking[key] || []).push({ no, pn, used: false });
            }
        }
    }
    for (let r = headRow + 1; r <= ws.rowCount; r++) {
        const row = ws.getRow(r);
        const name = pick(row, ['수취인명', '고객명/수신인', '받는분']); const opt = pick(row, ['옵션정보', '상품명', '품목']);
        if (!name && !opt) continue;
        const t1 = digits(pick(row, ['수취인연락처1', '연락처', '받는분전화번호'])), t2 = digits(pick(row, ['수취인연락처2'])), tb = digits(pick(row, ['구매자연락처']));
        rows.push({ f: rel, d: meta.date, y: meta.year, pt: meta.partner, nm: name, t1, t2, tb, op: opt, q: pick(row, ['수량']), ad: pick(row, ['배송지', '주소']), ms: pick(row, ['배송메세지', '배송메시지']).slice(0, 80), sn: pick(row, ['보내는사람', '보내는사람/발송인']), tr: '', _k: t1 + '|' + name });
    }
    // 주문 줄에 운송장 나눠 붙이기: ①상품명이 그 줄의 옵션과 같은 운송장을 수량만큼 ②그렇게 못 붙인 줄은 그 받는 분의 남은 운송장 전부(남은 것이 없으면 = 한 상자에 여러 줄 → 그 받는 분 운송장 전부)
    //   tr = 첫 운송장(종전 칸 · 다른 도구 호환) · trs = 둘 이상일 때만 전체 목록
    const put = (r, list) => { const nos = [...new Set(list.map(t => t.no))]; r.tr = nos[0] || ''; if (nos.length > 1) r.trs = nos; };
    const later = [];
    for (const r of rows) {
        const T = tracking[r._k]; if (!T) continue;
        const want = Math.max(1, parseInt(r.q, 10) || 1); const o = String(r.op || '').replace(/\s+/g, ''); const got = [];
        for (const t of T) { if (got.length >= want) break; if (!t.used && t.pn && t.pn === o) { t.used = true; got.push(t); } }
        if (got.length) put(r, got); else later.push(r);
    }
    for (const r of later) { const T = tracking[r._k]; const rest = T.filter(t => !t.used); put(r, rest.length ? rest : T); }
    for (const r of later) for (const t of tracking[r._k]) t.used = true;
    // 어느 줄에도 못 붙은 운송장(상품명이 달라 남은 것)은 그 받는 분의 첫 줄에 보탠다 — 색인에서 운송장이 빠지지 않게
    const firstOf = {}; for (const r of rows) if (!(r._k in firstOf)) firstOf[r._k] = r;
    for (const k of Object.keys(tracking)) { const left = tracking[k].filter(t => !t.used); const r = firstOf[k]; if (left.length && r) put(r, [...(r.trs || (r.tr ? [r.tr] : [])).map(no => ({ no })), ...left]); }
    for (const r of rows) delete r._k;
    return rows;
}
async function main() {
    const args = process.argv.slice(2);
    if (!fs.existsSync(SHARE)) { console.log(JSON.stringify({ ok: false, error: '공유폴더에 닿지 않습니다(' + SHARE + ') — 사무실 네트워크 연결을 확인하세요' })); process.exit(2); }
    fs.mkdirSync(OUT, { recursive: true });
    if (args.includes('--status')) {
        const st = p => fs.existsSync(p) ? { at: new Date(fs.statSync(p).mtimeMs).toISOString(), bytes: fs.statSync(p).size } : null;
        const inv = fs.existsSync(INV_JSON) ? JSON.parse(fs.readFileSync(INV_JSON, 'utf8')) : null;
        console.log(JSON.stringify({ ok: true, files: st(FILES_JSON), invoices: st(INV_JSON), invoice_files: inv ? Object.keys(inv.files).length : 0, invoice_rows: inv ? inv.rows.length : 0 }));
        return;
    }
    const t0 = Date.now();
    const files = walk(SHARE, [], '');
    fs.writeFileSync(FILES_JSON, JSON.stringify({ at: new Date().toISOString(), share: SHARE, count: files.length, files }));
    const out = { ok: true, files: files.length, files_ms: Date.now() - t0 };
    if (!args.includes('--files-only')) {
        const prev = fs.existsSync(INV_JSON) ? JSON.parse(fs.readFileSync(INV_JSON, 'utf8')) : { files: {}, rows: [] };
        const prevAddr = fs.existsSync(INV_ADDR_JSON) ? JSON.parse(fs.readFileSync(INV_ADDR_JSON, 'utf8')) : null;
        // #1445 주소는 「파일마다 확인된 것」만 이어 쓴다 — 종전엔 prevAddr[i] 를 순번으로 붙여, 두 파일이 다른 회차의 것이면(갱신 두 개가 겹침) 밀린 주소가 영영 이어졌다
        const okAddr = attachAddr(prev, prevAddr);   // 확인된 파일은 r.ad 가 붙고, 아닌 파일 목록은 okAddr.bad
        const keep = {}, rowsByFile = {};
        for (const r of prev.rows) (rowsByFile[r.f] = rowsByFile[r.f] || []).push(r);
        prev.rows = null;   /* #1445 메모리: 옛 줄은 파일별 묶음에만 두고, 파일을 처리하면 바로 놓는다(전부 다시 읽을 때 옛 줄 + 새 줄이 겹쳐 나스에서 메모리 부족으로 죽음) */
        let reAddr = 0;
        const xl = files.filter(f => f.p.startsWith('★송장\\') && /\.xlsx$/i.test(f.n));
        let read = 0, failed = 0, newRows = [];
        for (const f of xl) {
            const old = prev.files[f.p];
            const prevRows = rowsByFile[f.p] || []; delete rowsByFile[f.p];
            // 형식 v2(#582-b 운송장 전부): 옛 형식으로 읽어 둔 파일 중 운송장이 붙어 있던 파일만 한 번 다시 읽는다(운송장 없는 파일은 달라질 것이 없어 그대로)
            const sameFile = old && old.m === f.m && old.s === f.s;
            const same = sameFile && !okAddr.bad.has(f.p);   /* #1445 주소를 확인 못 한 파일은 바뀐 파일처럼 다시 읽는다 */
            if (sameFile && !same) reAddr++;
            const need = needFmt(f.n);
            if (same && need === FMT && (old.v === FMT || !prevRows.some(r => r.tr))) { keep[f.p] = Object.assign({}, old, { v: FMT }); newRows.push(...prevRows); continue; }
            if (same && need !== FMT && old.v === need) { keep[f.p] = old; newRows.push(...prevRows); continue; }   /* #1432 안성 파일 = 새 형식으로 읽어 둔 것만 그대로 */
            try { const rows = await readInvoice(path.join(SHARE, ...f.p.split('\\')), f.p); keep[f.p] = { m: f.m, s: f.s, n: rows.length, v: need }; newRows.push(...rows); read++; }
            catch (e) { if (sameFile) { keep[f.p] = Object.assign({}, old, same ? {} : { noAddr: true }); newRows.push(...prevRows); } else keep[f.p] = { m: f.m, s: f.s, n: 0, err: String(e.message).slice(0, 80) }; failed++; }
            if (read && read % 200 === 0) process.stderr.write(`  …송장 ${read}개 읽음\n`);
        }
        // #1445 두 파일에 같은 gen · 파일마다 시작 순번·줄 수·줄 지문(h) → 읽는 쪽이 같은 회차·같은 줄인지 확인한 뒤에만 주소를 붙인다
        const gen = Date.now().toString(36) + '-' + process.pid + '-' + Math.random().toString(36).slice(2, 8);
        const addr = [], afiles = {}; let s0 = 0, last = null;
        newRows.forEach((r, i) => { if (r.f !== last) { s0 = i; last = r.f; } addr.push(r.ad || ''); });
        const byF = {}; newRows.forEach((r, i) => { (byF[r.f] = byF[r.f] || { s: i, rows: [] }).rows.push(r); });
        for (const [f, b] of Object.entries(byF)) { const h = rowsHash(b.rows); if (keep[f]) keep[f].h = h; if (!(keep[f] && keep[f].noAddr)) afiles[f] = { s: b.s, n: b.rows.length, h }; }
        const slim = newRows.map(r => { const { ad, ...rest } = r; return rest; });
        const at = new Date().toISOString();
        // 주소 파일 = { at, gen, v:2, files:{ 엑셀: {s 시작 순번, n 줄 수, h 줄 지문} }, addr:[…] } · addr 배열은 주소를 담는 자리일 뿐 — 읽는 쪽은 files 로 확인한 뒤에만 그 칸을 씀(attachAddr · fileAddrSlot) · files 를 addr 앞에 둬야 ship-upload 가 앞머리만 읽음
        writeAtomic(INV_ADDR_JSON, JSON.stringify({ at, gen, v: 2, files: afiles, addr }));   // 주소 먼저 · 둘 다 임시 파일 → 이름 바꾸기(반쯤 쓴 파일을 남이 읽지 않게)
        writeAtomic(INV_JSON, JSON.stringify({ at, gen, files: keep, rows: slim }));
        Object.assign(out, { invoice_files: xl.length, invoice_read_now: read, invoice_reread_for_addr: reAddr, invoice_failed: failed, invoice_rows: newRows.length, total_ms: Date.now() - t0 });
    }
    console.log(JSON.stringify(out));
}
// ── #1445 주소 파일 확인 · 잠금 · 통째 쓰기 ─────────────────────────────────────────
//   줄 지문 = 그 파일 줄들의 수취인·연락처·옵션·수량·송장(주소 빼고) → 주소 파일과 본 파일이 같은 줄을 가리키는지 확인
function rowsHash(rows) { const h = require('crypto').createHash('sha1'); for (const r of rows) h.update([r.nm, r.t1, r.t2, r.tb, r.op, r.q, r.tr, (r.trs || []).join(',')].join('\u0001') + '\n'); return h.digest('hex').slice(0, 16); }
// idx(본 파일) 줄에 주소를 붙인다(r.ad) · 확인된 파일만 · 돌려주는 값 = { ok(주소 파일이 이 본 파일과 같은 회차), bad(Set · 주소를 못 붙인 파일) }
//   못 붙인 줄은 r.ad 를 건드리지 않는다(undefined) — 읽는 쪽이 「주소 확인 불가」로 낸다
function attachAddr(idx, A) {
    const bad = new Set(), byF = {};
    idx.rows.forEach((r, i) => { (byF[r.f] = byF[r.f] || []).push(i); });
    const genOk = !!(A && A.v === 2 && A.gen && idx.gen && A.gen === idx.gen && A.files && Array.isArray(A.addr) && A.addr.length === idx.rows.length);
    for (const [f, list] of Object.entries(byF)) {
        const af = genOk ? A.files[f] : null, meta = idx.files ? idx.files[f] : null;
        const rows = list.map(i => idx.rows[i]);
        const contiguous = list.length && list[list.length - 1] - list[0] === list.length - 1;
        if (!af || !contiguous || af.s !== list[0] || af.n !== list.length || !meta || meta.h !== af.h || rowsHash(rows) !== af.h) { bad.add(f); continue; }
        list.forEach((i, j) => { idx.rows[i].ad = A.addr[af.s + j] || ''; });
    }
    return { ok: genOk, bad };
}
// 큰 파일을 통째로 읽지 않는 도구(ship-upload)용 — 본 파일 앞머리의 gen · 주소 파일 앞머리(gen·v·files = 주소 배열 앞)만 읽는다
function readHead(file, stopAt, maxBytes) {
    const fd = fs.openSync(file, 'r'); const bufs = []; let got = 0; const chunk = Buffer.alloc(1 << 20);
    try { for (;;) { const n = fs.readSync(fd, chunk, 0, chunk.length, got); if (!n) break; bufs.push(Buffer.from(chunk.subarray(0, n))); got += n; const s = Buffer.concat(bufs); const k = s.indexOf(stopAt); if (k >= 0) return s.subarray(0, k).toString('utf8'); if (got >= maxBytes) break; } }
    finally { fs.closeSync(fd); }
    return null;
}
function invGen(file) { try { const h = readHead(file || INV_JSON, '"files"', 4096); const m = h && h.match(/"gen":"([^"]+)"/); return m ? m[1] : null; } catch (e) { return null; } }
function addrHead(file) {   // { gen, v, files } 또는 null(옛 형식 · 없음)
    try { const h = readHead(file || INV_ADDR_JSON, ',"addr":[', 64 << 20); if (!h) return null; const o = JSON.parse(h + '}'); return o.v === 2 && o.gen && o.files ? o : null; } catch (e) { return null; }
}
// 한 엑셀 파일의 본 파일 줄(순번 i 포함 · 그 파일 줄 전부)이 주소 파일과 같은 줄인지 — 맞으면 { s, n } (주소 배열 자리) · 아니면 null
function fileAddrSlot(head, gen, f, rowsWithI) {
    if (!head || !gen || head.gen !== gen) return null; const af = head.files[f]; if (!af || !rowsWithI.length) return null;
    const ii = rowsWithI.map(x => x.i).sort((a, b) => a - b); if (ii[0] !== af.s || ii.length !== af.n || ii[ii.length - 1] - ii[0] !== ii.length - 1) return null;
    const rows = rowsWithI.slice().sort((a, b) => a.i - b.i).map(x => x.r); return rowsHash(rows) === af.h ? { s: af.s, n: af.n } : null;
}
function writeAtomic(file, text) { const tmp = file + '.tmp-' + process.pid; try { fs.writeFileSync(tmp, text); fs.renameSync(tmp, file); } catch (e) { try { fs.unlinkSync(tmp); } catch (_) { /* 없음 */ } throw e; } }   // 실패하면 임시 파일을 남기지 않음
// 시작 때 = 1시간 넘은 임시 파일(죽은 갱신이 남긴 것) 지우기
function cleanTmp() { try { for (const n of fs.readdirSync(OUT)) if (/^(invoices(-addr)?|files)\.json\.tmp-\d+$/.test(n)) { const p = path.join(OUT, n); try { if (Date.now() - fs.statSync(p).mtimeMs > 3600e3) fs.unlinkSync(p); } catch (_) { /* 남이 지움 */ } } } catch (_) { /* 폴더 없음 */ } }
// 갱신은 한 번에 하나(invoice-find·share-find·ship-status·ship-upload 가 저마다 뒤에서 부른다) — 잠금 파일 · 40분 넘은 잠금은 죽은 것으로 봄
const LOCK = path.join(OUT, 'share-index.lock');
function takeLock() {
    try { fs.mkdirSync(OUT, { recursive: true }); fs.writeFileSync(LOCK, JSON.stringify({ pid: process.pid, at: Date.now() }), { flag: 'wx' }); return true; }
    catch (e) {
        if (e.code !== 'EEXIST') throw e;
        let st = null; try { st = JSON.parse(fs.readFileSync(LOCK, 'utf8')); } catch (_) { /* 깨진 잠금 */ }
        let alive = false; if (st && st.pid) { try { process.kill(st.pid, 0); alive = true; } catch (k) { alive = k.code === 'EPERM'; } }   // EPERM = 있는데 남의 것 = 살아 있음
        if (st && alive && Date.now() - st.at < 40 * 60 * 1000) return false;   // 도는 갱신은 5분마다 at 을 새로 씀(beatLock) → 40분 넘게 안 바뀐 것만 멈춘 것으로 보고 넘겨받음
        try { fs.unlinkSync(LOCK); } catch (_) { /* 남이 먼저 지움 */ }
        try { fs.writeFileSync(LOCK, JSON.stringify({ pid: process.pid, at: Date.now() }), { flag: 'wx' }); return true; } catch (_) { return false; }
    }
}
function beatLock() { const t = setInterval(() => { try { const st = JSON.parse(fs.readFileSync(LOCK, 'utf8')); if (st.pid === process.pid) writeAtomic(LOCK, JSON.stringify({ pid: process.pid, at: Date.now() })); } catch (_) { /* 무시 */ } }, Number(process.env.AKM_LOCK_BEAT_MS) || 5 * 60 * 1000); if (t.unref) t.unref(); return t; }
function dropLock() { try { const st = JSON.parse(fs.readFileSync(LOCK, 'utf8')); if (st.pid === process.pid) fs.unlinkSync(LOCK); } catch (_) { /* 없음 */ } }
module.exports = { attachAddr, rowsHash, invGen, addrHead, fileAddrSlot, INV_JSON, INV_ADDR_JSON, OUT };
if (require.main === module) {
    const statusOnly = process.argv.includes('--status');
    if (!statusOnly && !takeLock()) { console.log(JSON.stringify({ ok: true, skipped: '다른 색인 갱신이 도는 중이에요(끝나면 새 색인) — 이번엔 건너뜀' })); }
    else { if (!statusOnly) { cleanTmp(); beatLock(); } main().then(() => { if (!statusOnly) dropLock(); }, e => { if (!statusOnly) dropLock(); console.log(JSON.stringify({ ok: false, error: e.message })); process.exit(1); }); }
}
