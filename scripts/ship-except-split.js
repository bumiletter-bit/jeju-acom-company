// #1383(대표 12/7) 택배예외수량 임시 길 — 최종발주가 만든 거래처 택배양식 파일 하나를 「남은 것」과 「택배예외(안성)」 두 파일로 가른다.
//   서버·DB·네트워크 0 · 파일만 읽고 새 폴더에 두 파일을 씀(원본은 안 건드림) · 가르는 규칙 = public/final-order-core.js splitExcept 그대로
//   (제주도내·동봉물·사이즈/과수 요청 꼬리 줄은 남김 · 줄은 안 쪼갬 · 넣은 수보다 주문이 적으면 전부 예외)
//   사용: node scripts/ship-except-split.js "<제주아꼼이네송장(효돈)12.09.xlsx>" --take "4kg(로얄과=1200,8kg(중대과=400" [--label 안성] [--size-ok] [--format jogong] [--out <폴더>] [--dry]
//     --format jogong = 예외 파일을 조공 발주서 양식(16칸 · 「발주서(…)」)으로도 같이 냄(화면과 같은 칸 옮김 = core jogongRow)
//     --take 의 왼쪽 = 품목 이름에 들어 있는 글자(파일 안 품목 하나만 가리켜야 함 · 둘 이상이면 멈춤) · 오른쪽 = 넣을 박스 수
//     화면(최종발주 「택배예외수량」 칸)이 생긴 뒤에는 화면이 정본 — 이 도구는 화면을 못 쓸 때만
'use strict';
const path = require('path'), fs = require('fs');
const core = require(path.join(__dirname, '..', 'public', 'final-order-core.js'));

const txt = v => { if (v == null) return ''; if (typeof v === 'object') { if (Array.isArray(v.richText)) return v.richText.map(x => x.text).join(''); if (v.text != null) return String(v.text); if (v.result != null) return String(v.result); } return String(v); };

// 순수 계획: sheetRows = [[칸 글자 13개] …](머리글 뺀 줄) · take = { 글자: 수 } → { ex, items, pick:[줄 번호(0부터)], names }
function plan(sheetRows, take, opt) {
    const o = opt || {};
    const rows = sheetRows.map((c, i) => ({ i, opt: String(c[4] || '').trim(), jeju: core.isJeju(c[8]), cells: c.map(v => ({ v })) }));
    rows.forEach(r => { r.cells[5] = { v: Number(r.cells[5].v) || 0 }; });
    const plain = new Set(rows.map(r => r.opt).filter(s => s && !/!$/.test(s) && !/동봉물/.test(s)));
    const has = n => plain.has(n);
    const bases = new Set(rows.filter(r => r.opt && !/동봉물/.test(r.opt)).map(r => core.stripTail(r.opt, has)));
    const items = {};
    for (const [k, n] of Object.entries(take)) {
        const hit = [...bases].filter(b => b.includes(k));
        if (hit.length !== 1) throw new Error(hit.length ? `「${k}」가 품목 ${hit.length}개에 걸려요 — 더 길게 적어 주세요: ${hit.join(' / ')}` : `「${k}」가 들어간 품목이 파일에 없어요`);
        if (items[hit[0]] != null) throw new Error(`같은 품목을 두 번 적었어요: ${hit[0]}`);
        items[hit[0]] = n;
    }
    const ex = core.exceptOf({ P: { label: o.label || '안성', items, sizeOk: !!o.sizeOk } }, 'P');
    if (!ex) return { ex: null, items: [], pick: [], rows };
    const sp = core.splitExcept(rows, ex, n => has(n) || Object.prototype.hasOwnProperty.call(items, n));
    return { ex, items: sp.items, pick: sp.ex.map(r => r.i), rows };
}

async function main() {
    const args = process.argv.slice(2), file = args.find(a => !a.startsWith('--') && /\.xlsx$/i.test(a));
    const val = k => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
    if (!file || !val('--take')) { console.log('사용: node scripts/ship-except-split.js "<택배양식.xlsx>" --take "4kg(로얄과=1200,8kg(중대과=400" [--label 안성] [--size-ok] [--out <폴더>] [--dry]'); process.exit(2); }
    const take = {}; String(val('--take')).split(',').forEach(s => { const m = s.match(/^\s*(.+?)\s*=\s*(\d+)\s*$/); if (!m) throw new Error('--take 꼴이 틀려요: ' + s); take[m[1]] = Number(m[2]); });
    const label = val('--label') || '안성', ExcelJS = require('exceljs');
    const load = async () => { const wb = new ExcelJS.Workbook(); await wb.xlsx.readFile(file); return wb; };
    const wb0 = await load(), ws0 = wb0.worksheets[0];
    if (txt(ws0.getRow(1).getCell(5).value).trim() !== core.HEADERS[4]) throw new Error('우리 택배양식 파일이 아니에요(머리글 5번째 칸이 「' + core.HEADERS[4] + '」가 아님)');
    const sheetRows = []; for (let r = 2; r <= ws0.rowCount; r++) { const row = ws0.getRow(r), c = []; for (let k = 1; k <= 13; k++) c.push(k === 6 ? Number(row.getCell(k).value) || 0 : txt(row.getCell(k).value)); if (c.some(v => String(v).trim() !== '' && v !== 0)) sheetRows.push(c); else break; }
    const p = plan(sheetRows, take, { label, sizeOk: args.includes('--size-ok') });
    const boxes = idx => idx.reduce((s, i) => s + (Number(sheetRows[i][5]) || 0), 0), all = sheetRows.map((_, i) => i), pickSet = new Set(p.pick), keepIdx = all.filter(i => !pickSet.has(i));
    console.log(`파일 ${path.basename(file)} · ${sheetRows.length}줄 ${boxes(all)}박스`);
    p.items.forEach(x => console.log(`  ${x.name} → 넣은 수 ${x.want} · 빠진 박스 ${x.got}${x.got < x.want ? ' (맞는 줄이 모자라 ' + (x.want - x.got) + ' 남음)' : ''}`));
    console.log(`  택배예외(${label}) ${p.pick.length}줄 ${boxes(p.pick)}박스 · 남은 것 ${keepIdx.length}줄 ${boxes(keepIdx)}박스`);
    if (args.includes('--dry') || !p.pick.length) { console.log(p.pick.length ? '(--dry = 파일 안 씀)' : '빠진 줄이 없어 파일을 만들지 않았어요'); return; }
    const outDir = val('--out') || path.join(path.dirname(path.resolve(file)), '택배예외'); fs.mkdirSync(outDir, { recursive: true });
    const base = path.basename(file), exName = /\(([^)]+)\)/.test(base) ? base.replace(/\(([^)]+)\)/, (m, g) => `(${g} ${label})`) : base.replace(/\.xlsx$/i, ` ${label}.xlsx`);
    const write = async (idx, name) => {
        const wb = await load(), ws = wb.worksheets[0], keep = new Set(idx);
        for (let i = sheetRows.length - 1; i >= 0; i--) if (!keep.has(i)) ws.spliceRows(i + 2, 1);
        const sum = new Map(); idx.forEach(i => { const n = String(sheetRows[i][4]).trim(); sum.set(n, (sum.get(n) || 0) + (Number(sheetRows[i][5]) || 0)); });
        const qs = wb.getWorksheet('수량');
        if (qs) {   // 수량 시트 = 「품목 | 수량」 줄들 + 맨 아래 합계 줄(품목 칸 빈칸) · 남은 품목만 · 수량·합계 다시 셈 · 줄 서식은 그대로
            let last = qs.rowCount; while (last > 1 && txt(qs.getRow(last).getCell(2).value) === '') last--;
            for (let r = last - 1; r >= 1; r--) { const n = txt(qs.getRow(r).getCell(1).value).trim(); if (sum.has(n)) qs.getRow(r).getCell(2).value = sum.get(n); else qs.spliceRows(r, 1); }
            let tr = qs.rowCount; while (tr > 1 && txt(qs.getRow(tr).getCell(2).value) === '') tr--;
            qs.getRow(tr).getCell(2).value = [...sum.values()].reduce((s, v) => s + v, 0);
        }
        const out = path.join(outDir, name); await wb.xlsx.writeFile(out); return out;
    };
    const a = await write(keepIdx, base), b = await write(p.pick, exName);
    let j = '';
    if (val('--format') === 'jogong') {   // 조공 발주서 양식(16칸) = 예외 줄만 · 머리 글자·칸 옮김은 core 그대로 · 전화·이름·주소는 글자 칸
        const wb = new ExcelJS.Workbook(), ws = wb.addWorksheet('Sheet1'); ws.addRow(core.JOGONG_HEADERS);
        p.pick.forEach(i => ws.addRow(core.jogongRow(sheetRows[i].map(v => ({ v })))));
        ws.eachRow(row => row.eachCell({ includeEmpty: true }, (cell, c) => { if (c !== 11) cell.numFmt = '@'; }));
        j = path.join(outDir, /\(([^)]+)\)/.test(base) ? '발주서(' + base.match(/\(([^)]+)\)/)[1] + ' ' + label + ')' + (base.match(/\)(.*)\.xlsx$/i) || ['', ''])[1] + '.xlsx' : '발주서 ' + label + '.xlsx'); await wb.xlsx.writeFile(j);
    }
    console.log('만든 파일:\n  ' + a + '\n  ' + b + (j ? '\n  ' + j : ''));
}

module.exports = { plan };
if (require.main === module) main().catch(e => { console.error('실패: ' + (e && e.message || e)); process.exit(1); });
