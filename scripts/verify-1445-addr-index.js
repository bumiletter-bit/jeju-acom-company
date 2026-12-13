// #1445 송장 색인 주소 어긋남 막이 검증 — 가짜 공유폴더(임시 폴더 · 가짜 엑셀 · 가짜 이름·번호·주소)만 · 실DB·나스·실제 송장 0
//   재현: 갱신 두 개가 겹쳐 「본 파일 = 옛 회차 · 주소 파일 = 새 회차」가 되면 종전 코드는 주소를 순번으로 붙여 남의 주소를 냈다(실사고 6019-…-7632)
//   확인: ①새로 만든 색인 = 주소 맞음 ②짝이 안 맞는 두 파일 → 주소 대신 「주소 확인 불가」 ③그 상태에서 다시 갱신하면 어긋난 파일만 다시 읽어 바로잡힘
//         ④옛 형식 주소 파일 → 주소 안 냄 + 갱신 때 전부 다시 읽음 ⑤한 엑셀 줄만 달라지면 그 엑셀만 막음 ⑥잠금(살아 있는 갱신 중엔 건너뜀 · 죽은 잠금은 넘김)
//         ⑦--addr 없으면 종전 그대로 ⑧ship-track·ship-upload 도 짝이 안 맞으면 주소를 안 씀(남의 주소 0)
//         ⑨반대 방향(주소 파일만 옛 회차) ⑩엑셀 읽기 실패 ⑪잠금 40분·임시 파일 정리 ⑫ship-upload 잠금 대기·주소 파일 회차 확인
//   실행: node scripts/verify-1445-addr-index.js
'use strict';
const fs = require('fs'), path = require('path'), os = require('os'), { execFileSync } = require('child_process');
const ROOT = path.join(__dirname, '..');
const ExcelJS = require(path.join(ROOT, 'node_modules', 'exceljs'));
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'v1445-'));
const SHARE = path.join(TMP, 'share'), LAD = path.join(TMP, 'lad'), OUT = path.join(LAD, 'akkome', '공유폴더_색인');
const INV = path.join(OUT, 'invoices.json'), ADR = path.join(OUT, 'invoices-addr.json');
const ENV = Object.assign({}, process.env, { AKM_SHARE: SHARE, LOCALAPPDATA: LAD });
let pass = 0, fail = 0; const fails = [];
const ok = (c, m, d) => { c ? pass++ : (fail++, fails.push(m)); console.log((c ? '  ✅ ' : '  ❌ ') + m + (c || d === undefined ? '' : ' — ' + JSON.stringify(d).slice(0, 400))); return !!c; };
const NG = '주소 확인 불가 — 원본 엑셀 확인';

// 가짜 엑셀 한 개 = 줄마다 { nm, tel, op, ad, tr }
async function makeXlsx(rel, rows, ansung) {
    const p = path.join(SHARE, ...rel.split('\\')); fs.mkdirSync(path.dirname(p), { recursive: true });
    const wb = new ExcelJS.Workbook(); const s1 = wb.addWorksheet('Sheet1'), s2 = wb.addWorksheet('Sheet2');
    s1.addRow(['수취인명', '수취인연락처1', '옵션정보', '수량', '배송지']); rows.forEach(r => s1.addRow([r.nm, r.tel, r.op, 1, r.ad]));
    if (s2) s2.addRow([ansung ? '송장번호' : '운송장번호', '받는분전화번호', '받는분', '상품명']); if (s2) rows.forEach(r => s2.addRow([r.tr, r.tel, r.nm, r.op]));
    await wb.xlsx.writeFile(p);
}
let seq = 0;
const fake = (tag, n) => Array.from({ length: n }, (_, i) => { seq++; return { nm: `시험${tag}${i}`, tel: '0109' + String(seq).padStart(7, '0'), op: `가짜 옵션 ${tag}`, ad: `가짜시 ${tag}구 ${seq}번길`, tr: String(700000000000 + seq) }; });
const runIndex = () => JSON.parse(execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'desk', 'share-index.js')], { env: ENV, encoding: 'utf8' }).trim().split('\n').pop());
const find = (tr) => JSON.parse(execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'desk', 'invoice-find.js'), '--track', tr, '--addr', '--no-update'], { env: ENV, encoding: 'utf8' }));
const all = {};   // 송장번호 → 정답 주소
const remember = rows => rows.forEach(r => { all[r.tr] = r.ad; });
const sample = (k) => { const keys = Object.keys(all); const out = []; for (let i = 0; i < k; i++) out.push(keys[Math.floor((i * 7919) % keys.length)]); return out; };
const checkAll = (label, keys) => { let good = 0, bad = []; for (const tr of keys) { const r = find(tr); const a = r.items && r.items[0] && r.items[0].address; if (a === all[tr]) good++; else bad.push({ tr: tr.slice(-4), got: a }); } return ok(good === keys.length, `${label} = 주소 맞음 ${good}/${keys.length}`, bad.slice(0, 3)); };

(async () => {
    console.log('임시 폴더 ' + TMP);
    // 파일 이름 순서 = 색인 순서(폴더 걷기 순) → 앞쪽에 새 파일이 끼면 뒤 줄이 전부 밀리는 꼴을 만든다
    const A1 = fake('a', 5), B1 = fake('b', 7), C1 = fake('c', 6);
    await makeXlsx('★송장\\2026대성\\제주아꼼이네송장(대성)12.10.xlsx', A1);
    await makeXlsx('★송장\\2026효돈\\제주아꼼이네송장(효돈)12.08.xlsx', B1, true);   // 둘째 시트 머리 「송장번호」(안성 꼴) = ship-upload 가 둘째 시트를 못 읽어 색인 주소로 대신하는 파일
    await makeXlsx('★송장\\2026효돈\\제주아꼼이네송장(효돈)12.09.xlsx', C1);
    [A1, B1, C1].forEach(remember);

    console.log('\n① 처음 만든 색인');
    let o = runIndex(); ok(o.ok && o.invoice_rows === 18, '색인 18줄', o);
    checkAll('① 전 줄', Object.keys(all));
    let A = JSON.parse(fs.readFileSync(ADR, 'utf8')), I = JSON.parse(fs.readFileSync(INV, 'utf8'));
    ok(A.gen && A.gen === I.gen && A.v === 2, '두 파일 gen 같음 · 주소 파일 v2', { a: A.gen, i: I.gen });
    ok(A.addr.length === I.rows.length && I.rows.every((r, i) => all[r.tr] === A.addr[i]), '주소 배열 칸 = 같은 줄(파일별 시작 순번 files.s 로 찾는 자리)');
    ok(!fs.existsSync(path.join(OUT, 'share-index.lock')), '끝나면 잠금 파일 없음');

    console.log('\n② 갱신 두 개가 겹친 꼴 = 본 파일은 옛 회차 · 주소 파일은 새 회차(앞에 새 엑셀이 끼어 줄이 밀림)');
    const oldInv = fs.readFileSync(INV, 'utf8');
    const N1 = fake('n', 4); await makeXlsx('★송장\\2026대성\\제주아꼼이네송장(대성)12.11.xlsx', N1); remember(N1);
    o = runIndex(); ok(o.ok && o.invoice_rows === 22, '새 엑셀 들어간 색인 22줄', o);
    const newAdr = JSON.parse(fs.readFileSync(ADR, 'utf8'));
    fs.writeFileSync(INV, oldInv);   // 겹침 재현: 본 파일만 옛 회차로
    // 종전 코드라면: idx.rows[i] ← addr[i] → 효돈 줄에 앞 줄 주소(4줄 밀림)
    const oldIdx = JSON.parse(oldInv); const shifted = oldIdx.rows.filter((r, i) => newAdr.addr[i] !== all[r.tr]).length;
    ok(shifted > 0, `재현: 종전 순번 붙이기였다면 남의 주소가 붙는 줄 ${shifted}개`);
    const keysOld = oldIdx.rows.map(r => r.tr);
    let leaked = 0, ngs = 0, note = null;
    for (const tr of keysOld) { const r = find(tr); const a = r.items[0].address; note = note || r.addr_note; if (a === NG) ngs++; else if (a !== all[tr]) leaked++; }
    ok(leaked === 0, '② 남의 주소를 낸 줄 0', { leaked });
    ok(ngs === keysOld.length && /짝이 안 맞아/.test(note || ''), `② 대신 「주소 확인 불가」 ${ngs}/${keysOld.length} + 안내 글`, note);

    console.log('\n③ 그 상태에서 다시 갱신 → 확인 못 한 엑셀만 다시 읽어 바로잡음');
    o = runIndex(); ok(o.ok && o.invoice_rows === 22 && o.invoice_reread_for_addr >= 3, '③ 다시 읽음(주소 확인용) ' + o.invoice_reread_for_addr + '개', o);
    checkAll('③ 전 줄', Object.keys(all));

    console.log('\n④ 옛 형식 주소 파일(순번 배열만 · gen 없음)');
    I = JSON.parse(fs.readFileSync(INV, 'utf8')); A = JSON.parse(fs.readFileSync(ADR, 'utf8'));
    fs.writeFileSync(ADR, JSON.stringify({ at: A.at, addr: A.addr }));
    let r4 = find(B1[0].tr); ok(r4.items[0].address === NG, '④ 옛 형식이면 주소 안 냄', r4.items[0].address);
    o = runIndex(); ok(o.ok && o.invoice_reread_for_addr === 4, '④ 갱신 때 엑셀 4개 전부 다시 읽음', o);
    checkAll('④ 전 줄', Object.keys(all));

    console.log('\n⑤ 본 파일 한 엑셀의 줄이 달라짐(같은 gen) → 그 엑셀만 막음');
    I = JSON.parse(fs.readFileSync(INV, 'utf8'));
    const ci = I.rows.findIndex(r => r.tr === C1[2].tr); I.rows[ci].nm = '바뀐이름'; fs.writeFileSync(INV, JSON.stringify(I));
    const r5c = find(C1[0].tr), r5b = find(B1[0].tr);
    ok(r5c.items[0].address === NG && /1개/.test(r5c.addr_note || ''), '⑤ 그 엑셀 줄 = 주소 확인 불가 + 「1개」 안내', [r5c.items[0].address, r5c.addr_note]);
    ok(r5b.items[0].address === all[B1[0].tr], '⑤ 다른 엑셀 줄은 주소 그대로');
    o = runIndex(); checkAll('⑤ 갱신 뒤 전 줄', Object.keys(all));

    console.log('\n⑥ 잠금');
    const LOCK = path.join(OUT, 'share-index.lock');
    fs.writeFileSync(LOCK, JSON.stringify({ pid: process.pid, at: Date.now() }));
    o = runIndex(); ok(o.ok && /건너뜀/.test(o.skipped || ''), '⑥ 살아 있는 갱신 중이면 건너뜀', o);
    ok(fs.existsSync(LOCK), '⑥ 남의 잠금은 안 지움');
    fs.writeFileSync(LOCK, JSON.stringify({ pid: 999999, at: Date.now() }));
    o = runIndex(); ok(o.ok && !o.skipped && o.invoice_rows === 22, '⑥ 죽은 잠금(없는 pid)은 넘기고 갱신', o);
    ok(!fs.existsSync(LOCK), '⑥ 끝나면 잠금 지움');
    ok(fs.readdirSync(OUT).every(n => !/\.tmp-/.test(n)), '임시 파일 남지 않음');

    console.log('\n⑧ ship-track·ship-upload(가짜 · --dry · DB·조회 0)');
    const sh = (f, a) => JSON.parse(execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'desk', f), ...a], { env: ENV, encoding: 'utf8' }));
    let u = sh('ship-upload.js', ['--date', '2026-12-08', '--no-update', '--dry']); ok(u.ok && u.tracking === 7 && u.addr_found === 7 && !u.addr_unverified, '⑧ ship-upload 확인된 색인 = 주소 7/7', u);
    let t = sh('ship-track.js', ['--date', '2026-12-08', '--dry']); ok(t.ok && !t.addr_unverified_files, '⑧ ship-track 확인된 색인 = 확인 못 한 엑셀 0', t.addr_unverified_files);
    const goodInv = fs.readFileSync(INV, 'utf8'); fs.writeFileSync(INV, oldInv);   // 다시 겹친 꼴(옛 본 파일 + 새 주소 파일)
    u = sh('ship-upload.js', ['--date', '2026-12-08', '--no-update', '--dry']); ok(u.ok && u.addr_found === 0 && u.addr_unverified === 7, '⑧ ship-upload 짝 안 맞음 = 남의 주소 0 · 주소 없이 7(addr_unverified)', u);
    t = sh('ship-track.js', ['--date', '2026-12-08', '--dry']); ok(t.ok && t.addr_unverified_files === 1, '⑧ ship-track 짝 안 맞음 = 확인 못 한 엑셀 1', t.addr_unverified_files);
    fs.writeFileSync(INV, goodInv);

    console.log('\n⑨ 반대 방향 = 주소 파일만 옛 회차 · 본 파일은 새것');
    const goodAdr = fs.readFileSync(ADR, 'utf8'), oldAdr = JSON.stringify(newAdr);
    { const g = JSON.parse(goodAdr); const o2 = JSON.parse(oldAdr); o2.gen = 'old-' + g.gen; o2.addr = o2.addr.slice(); o2.addr.unshift('가짜시 끼어든 주소'); fs.writeFileSync(ADR, JSON.stringify(o2)); }
    { let lk = 0, ng = 0; for (const tr of Object.keys(all)) { const a = find(tr).items[0].address; if (a === NG) ng++; else if (a !== all[tr]) lk++; } ok(lk === 0 && ng === Object.keys(all).length, '⑨ 남의 주소 0 · 전부 「주소 확인 불가」 ' + ng, { lk, ng }); }
    fs.writeFileSync(ADR, goodAdr);

    console.log('\n⑩ 엑셀 읽기 실패(크기·수정 시각 그대로 깨짐) + 그 엑셀 짝이 안 맞음 → 옛 줄은 두되 주소는 안 냄');
    { const p = path.join(SHARE, '★송장', '2026효돈', '제주아꼼이네송장(효돈)12.09.xlsx'); const st = fs.statSync(p), orig = fs.readFileSync(p);
      I = JSON.parse(fs.readFileSync(INV, 'utf8')); const ci2 = I.rows.findIndex(r => r.tr === C1[1].tr); I.rows[ci2].nm = '바뀐이름2'; fs.writeFileSync(INV, JSON.stringify(I));
      fs.writeFileSync(p, Buffer.alloc(orig.length, 0x41)); fs.utimesSync(p, st.atime, st.mtime);
      o = runIndex(); ok(o.ok && o.invoice_rows === 22, '⑩ 갱신 = 옛 줄 그대로 22줄', o);
      const a10 = find(C1[0].tr).items[0].address, b10 = find(A1[0].tr).items[0].address;
      ok(a10 === NG && b10 === all[A1[0].tr], '⑩ 깨진 엑셀 줄 = 주소 확인 불가 · 다른 엑셀은 그대로', [a10, b10]);
      fs.writeFileSync(p, orig); fs.utimesSync(p, st.atime, st.mtime);
      o = runIndex(); checkAll('⑩ 엑셀이 돌아온 뒤 갱신 = 전 줄', Object.keys(all)); }

    console.log('\n⑪ 잠금 40분 · 임시 파일 정리');
    { const LOCK2 = path.join(OUT, 'share-index.lock');
      fs.writeFileSync(LOCK2, JSON.stringify({ pid: process.pid, at: Date.now() - 41 * 60 * 1000 }));
      o = runIndex(); ok(o.ok && !o.skipped && !fs.existsSync(LOCK2), '⑪ 살아 있어도 40분 넘게 안 바뀐 잠금은 넘겨받음', o);
      fs.writeFileSync(LOCK2, JSON.stringify({ pid: process.pid, at: Date.now() - 39 * 60 * 1000 }));
      o = runIndex(); ok(o.ok && /건너뜀/.test(o.skipped || ''), '⑪ 40분 안쪽(도는 갱신이 5분마다 새로 씀)은 건너뜀', o); fs.unlinkSync(LOCK2);
      const t1 = INV + '.tmp-11111', t2 = ADR + '.tmp-22222'; fs.writeFileSync(t1, 'x'); fs.writeFileSync(t2, 'x'); const old = new Date(Date.now() - 2 * 3600e3); fs.utimesSync(t1, old, old);
      o = runIndex(); ok(!fs.existsSync(t1) && fs.existsSync(t2), '⑪ 1시간 넘은 임시 파일만 지움(방금 것은 둠)', [fs.existsSync(t1), fs.existsSync(t2)]); fs.unlinkSync(t2);
      const src = fs.readFileSync(path.join(ROOT, 'scripts', 'desk', 'share-index.js'), 'utf8');
      ok(/alive = k\.code === 'EPERM'/.test(src) && /function beatLock/.test(src) && /cleanTmp\(\); beatLock\(\);/.test(src) && /catch \(e\) \{ try \{ fs\.unlinkSync\(tmp\)/.test(src), '⑪ EPERM = 살아 있음 · 잠금 at 새로 쓰기 · 이름 바꾸기 실패 때 임시 파일 지움(소스)'); }

    console.log('\n⑫ ship-upload: 다른 갱신이 잠금을 쥐면 「갱신함」으로 안 적음 · 주소 파일 회차가 바뀌면 빈 결과');
    { const LOCK3 = path.join(OUT, 'share-index.lock'); const old = new Date(Date.now() - 2 * 3600e3); fs.utimesSync(INV, old, old);
      fs.writeFileSync(LOCK3, JSON.stringify({ pid: process.pid, at: Date.now() }));
      const u12 = JSON.parse(execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'desk', 'ship-upload.js'), '--date', '2026-12-08', '--dry'], { env: Object.assign({}, ENV, { AKM_WAIT_LOCK_MS: '1500' }), encoding: 'utf8' }));
      ok(u12.ok && u12.index_refreshed === false && /아직 도는 중/.test(u12.index_note || '') && u12.addr_found === 7, '⑫ 잠금 중 = index_refreshed false + 안내 · 있던 색인으로 주소 7', u12);
      fs.unlinkSync(LOCK3);
      process.env.LOCALAPPDATA = LAD; process.env.AKM_SHARE = SHARE;
      const SU = require(path.join(ROOT, 'scripts', 'desk', 'ship-upload.js')); const g = JSON.parse(fs.readFileSync(ADR, 'utf8')).gen;
      const need = new Set([0, 1, 2]); const m1 = await SU.readAddrs(need, g), m2 = await SU.readAddrs(need, 'other-gen');
      ok(m1.size === 3 && m2.size === 0, '⑫ readAddrs = 같은 회차면 3 · 다른 회차면 0', [m1.size, m2.size]); }
    console.log('\n⑦ --addr 없이 찾으면 주소 칸 없음(종전 그대로)');
    const r7 = JSON.parse(execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'desk', 'invoice-find.js'), '--track', A1[0].tr, '--no-update'], { env: ENV, encoding: 'utf8' }));
    ok(r7.ok && r7.items.length === 1 && !('address' in r7.items[0]) && r7.addr_note === undefined, '⑦ 주소·안내 칸 없음');

    fs.rmSync(TMP, { recursive: true, force: true });
    console.log(`\n결과 ${pass}/${pass + fail}` + (fail ? ' · 실패: ' + fails.join(' / ') : ''));
    process.exit(fail ? 1 : 0);
})().catch(e => { console.log('오류 ' + e.stack); try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (_) {} process.exit(1); });
