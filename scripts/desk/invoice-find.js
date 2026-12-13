// #582 송장 주문 이력 찾기 — 사용: node scripts/desk/invoice-find.js "<전화번호 | 이름>" [--year 2025] [--addr] [--limit 40]
//   ★송장 엑셀 색인(share-index.js · 비공개 폴더)에서 찾는다. 번호는 숫자만 비교(「010-1234-5678」·「01012345678」·끝 4자리만 「5678」도 됨 — 끝자리만이면 여러 손님이 걸릴 수 있다).
//   이름은 수취인명 그대로(부분 일치). 결과 = 날짜 최근 순 · 날짜·거래처·수취인·옵션·수량·송장번호·파일. 주소는 --addr 를 붙였을 때만 나온다(직원이 꼭 필요할 때만).
//   한 분께 상자가 둘 이상 갔으면 송장번호가 「a, b」로 여럿 나온다(#582-b).
//   #1432 송장번호로도 찾는다: node scripts/desk/invoice-find.js --track <송장번호>  (하이픈 유무 무관 · 0 으로 시작하지 않는 10자리 이상 숫자는 --track 없이도 송장번호로 봄)
//     결과에 buyer_phone(구매자 번호)·sender(보내는 분)·carrier(안성 출고분 = 한진택배)가 더 나온다. 거래처 「효돈농협 안성(한진택배)」 = 12/9~12/11 안성 출고분.
//   색인이 60분 넘게 오래됐으면 share-index.js 를 먼저 돌린다(바뀐 엑셀만 다시 읽어 몇 초).
const fs = require('fs'), path = require('path'); const { execFileSync, spawn } = require('child_process');
const ROOT = path.join(__dirname, '..', '..');
const OUT = path.join(process.env.LOCALAPPDATA || require('os').homedir(), 'akkome', '공유폴더_색인'); const INV_JSON = path.join(OUT, 'invoices.json');   // OneDrive 밖(share-index.js 와 같은 자리)
const args = process.argv.slice(2); const opt = {}; const terms = [];
for (let i = 0; i < args.length; i++) { if (args[i] === '--year') opt.year = +args[++i]; else if (args[i] === '--addr') opt.addr = true; else if (args[i] === '--limit') opt.limit = +args[++i]; else if (args[i] === '--no-update') opt.noUpdate = true; else if (args[i] === '--track') { opt.track = true; if (args[i + 1] !== undefined && !/^--/.test(args[i + 1])) terms.push(String(args[++i]).trim()); } else terms.push(args[i].trim()); }
const term = terms.join(' ').trim();
if (!term) { console.log(JSON.stringify({ ok: false, error: '사용: invoice-find.js "<전화번호 또는 이름>" | --track <송장번호>' })); process.exit(1); }
// 색인이 없으면 지금 만들고(첫 실행 10~20분), 60분 넘게 오래됐으면 있던 색인으로 바로 답하고 뒤에서 새로 만든다(바뀐 엑셀만 다시 읽음 · 다음 질문부터 반영)
if (!opt.noUpdate) {
    if (!fs.existsSync(INV_JSON)) { try { execFileSync(process.execPath, [path.join(__dirname, 'share-index.js')], { stdio: ['ignore', 'ignore', 'inherit'], timeout: 30 * 60 * 1000 }); } catch (e) { /* 아래에서 오류 안내 */ } }
    else if (Date.now() - fs.statSync(INV_JSON).mtimeMs > 60 * 60 * 1000) { try { spawn(process.execPath, [path.join(__dirname, 'share-index.js')], { detached: true, stdio: 'ignore', windowsHide: true }).unref(); } catch (e) { /* 무시 */ } }
}
if (!fs.existsSync(INV_JSON)) { console.log(JSON.stringify({ ok: false, error: '송장 색인이 없습니다 — node scripts/desk/share-index.js 를 먼저 실행하세요(첫 실행 10~20분)' })); process.exit(2); }
const idx = JSON.parse(fs.readFileSync(INV_JSON, 'utf8'));
const ADDR_NG = '주소 확인 불가 — 원본 엑셀 확인';
let addrNote;
if (opt.addr) {   // 주소는 따로 둔 파일에서 · --addr 일 때만 읽는다
    // #1445 순번만 믿고 붙이던 것(idx.rows[i] ← addr[i])을 바꿈: 두 파일이 같은 회차(gen)이고 그 엑셀 줄들의 지문이 같을 때만 붙인다 · 아니면 그 줄 주소 = ADDR_NG
    const ap = path.join(OUT, 'invoices-addr.json');
    let A = null; try { A = fs.existsSync(ap) ? JSON.parse(fs.readFileSync(ap, 'utf8')) : null; } catch (e) { A = null; }
    const chk = require('./share-index.js').attachAddr(idx, A);
    if (!chk.ok) addrNote = '주소 파일이 이 색인과 짝이 안 맞아 주소를 내지 않았어요(색인 갱신 중이거나 옛 형식) — 원본 엑셀(file 칸)에서 확인하세요';
    else if (chk.bad.size) addrNote = `주소를 확인 못 한 엑셀 ${chk.bad.size}개 — 그 줄은 「${ADDR_NG}」`;
    idx.rows.forEach(r => { if (r.ad === undefined) r.ad = ADDR_NG; });
}
const dg = term.replace(/\D/g, '');
const numOnly = dg.length >= 4 && dg.length >= term.replace(/[\s\-()]/g, '').length;   // 숫자뿐
// #1432 송장번호로 찾기: --track 을 붙였거나, 숫자뿐인데 0 으로 시작하지 않는 10자리 이상(전화번호는 0 으로 시작 · CJ 12자리·한진 12자리 · 하이픈 유무 무관)
const byTrack = numOnly && (!!opt.track || (dg.length >= 10 && dg[0] !== '0'));
if (opt.track && !byTrack) { console.log(JSON.stringify({ ok: false, error: '송장번호는 숫자로 넣어 주세요(하이픈은 있어도 됨) — 예: invoice-find.js --track 123456789012' })); process.exit(1); }
const byPhone = numOnly && !byTrack;   // 숫자뿐이면 번호 찾기
const needle = byPhone ? dg : term.replace(/\s+/g, '');
const trDg = s => String(s || '').replace(/\D/g, '');
const hits = [];
for (const r of idx.rows) {
    if (opt.year && r.y !== opt.year) continue;
    let how = null;
    if (byTrack) { if ((r.tr && trDg(r.tr) === dg) || (r.trs && r.trs.some(t => trDg(t) === dg))) how = '송장번호'; }
    else if (byPhone) {
        const full = dg.length >= 9;
        if (full ? (r.t1 === dg || r.t2 === dg || r.tb === dg) : (r.t1.endsWith(dg) || r.t2.endsWith(dg) || r.tb.endsWith(dg))) how = r.t1.endsWith(dg) ? '수취인' : r.tb.endsWith(dg) ? '구매자' : '수취인2';
    } else if (r.nm && r.nm.replace(/\s+/g, '').includes(needle)) how = '이름';
    if (how) hits.push(Object.assign({ how }, r));
}
hits.sort((a, b) => String(b.d || '').localeCompare(String(a.d || '')) || b.f.localeCompare(a.f));
const limit = opt.limit || 40;
// #1141(대표 11/14 「직원들이 보고 응대하고 찾을 때 쓰는 거야 · 다 보이도록」): 번호 가림 없음 = 전체 번호(010-1234-5678 꼴) · phone_hint 도 같은 값(옛 규칙 문장 호환)
const fullTel = t => { const d = String(t || '').replace(/\D/g, ''); if (d.length === 11) return d.replace(/^(\d{3})(\d{4})(\d{4})$/, '$1-$2-$3'); if (d.length === 12) return d.replace(/^(\d{4})(\d{4})(\d{4})$/, '$1-$2-$3'); if (d.length === 10) return d.startsWith('02') ? d.replace(/^(02)(\d{4})(\d{4})$/, '$1-$2-$3') : d.replace(/^(\d{3})(\d{3})(\d{4})$/, '$1-$2-$3'); if (d.length === 9 && d.startsWith('02')) return d.replace(/^(02)(\d{3})(\d{4})$/, '$1-$2-$3'); return d; };
const items = hits.slice(0, limit).map(r => Object.assign({ date: r.d, partner: r.pt, name: r.nm, option: r.op, qty: r.q, matched: r.how, phone: fullTel(r.how === '구매자' ? r.tb : r.t1), phone_hint: fullTel(r.how === '구매자' ? r.tb : r.t1),tracking: (r.trs && r.trs.length ? r.trs.join(', ') : r.tr) || '', memo: r.ms, file: path.join('★송장', r.f.replace(/^★송장\\/, '')) }, byTrack ? { buyer_phone: fullTel(r.tb), sender: r.sn || '', carrier: /한진/.test(String(r.pt || '')) ? '한진택배' : undefined } : {}, opt.addr ? { address: r.ad } : {}));   /* #1432 송장번호로 찾으면 구매자 번호·보내는 분·택배사도(다시 열어 보지 않게) */
const people = new Set(hits.map(r => r.nm + '|' + (r.t1 || r.tb)));
console.log(JSON.stringify({ ok: true, query: term, by: byTrack ? '송장번호' : byPhone ? '전화번호' : '이름', total: hits.length, shown: items.length, distinct_people: people.size, indexed_at: idx.at, addr_note: addrNote, note: byPhone && dg.length < 9 ? '끝자리만으로 찾아 여러 손님이 섞일 수 있어요 — 전체 번호로 다시 찾는 것이 정확합니다' : undefined, items }, null, 1));
