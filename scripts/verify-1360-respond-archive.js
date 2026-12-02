// #1360 창구 respond.js 나스 보관 끝 글 — 「› undefined」 막이 검증(실DB·나스 0 · 임시 폴더만)
// respond.js 의 archiveAttachments 와 끝 글 줄을 그대로 떼어 실행한다(파일을 require 하면 DB 일을 시작하므로).
const fs = require('fs'), path = require('path'), os = require('os');
const SRC = fs.readFileSync(path.join(__dirname, 'desk', 'respond.js'), 'utf8');
let pass = 0, fail = 0;
const ok = (name, cond) => { if (cond) { pass++; console.log('  ✅', name); } else { fail++; console.log('  ❌', name); } };

const fnSrc = SRC.slice(SRC.indexOf('function archiveAttachments('), [SRC.indexOf('\n// #1364(대표 12/2) 채팅 이름'), SRC.indexOf('\n(async () => {')].filter(i => i > 0)[0]);   // #1364 뒤로는 이름 도우미가 끼어 그 앞에서 끊음
const tailLine = (SRC.match(/^\s*if \(uploaded\.length && \(archived = archiveAttachments\(j\.attachments, id\)\)\)\r?\n\s*result\.answer = (.+);\s*$/m) || [])[1];
ok('함수·끝 글 줄을 찾음', fnSrc.length > 100 && !!tailLine);
const make = AO_ARCHIVE => new Function('fs', 'path', 'AO_ARCHIVE', 'clean', 'uploaded', 'j', 'id', 'result',
    fnSrc + `\nlet archived = null;\nif (uploaded.length && (archived = archiveAttachments(j.attachments, id)))\n    result.answer = ${tailLine};\nreturn archived;`);
const clean = (s, n) => String(s == null ? '' : s).slice(0, n);

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'v1360-'));
const src = path.join(tmp, 'src'); fs.mkdirSync(src);
const f1 = path.join(src, '거래명세서_시험.xlsx'); fs.writeFileSync(f1, 'x');
const run = (arch, files) => { const result = { answer: '답 글  ' }; const a = make(arch)(fs, path, arch, clean, [{ file_id: 1 }], { attachments: files }, 9999, result); return { a, answer: result.answer }; };
try {
    // ① 보관 폴더 없음(노트북 창구 · AKM_AO_ARCHIVE 를 없는 곳으로) = 끝 글 없음 · undefined 없음
    const r1 = run(path.join(tmp, 'nonexistent'), [f1]);
    ok('폴더 없음 → archived null', r1.a === null);
    ok('폴더 없음 → 답 글 그대로(끝 글 없음)', r1.answer === '답 글  ');
    ok('폴더 없음 → undefined 글자 없음', !/undefined/.test(r1.answer));
    // ② 경로가 파일(폴더 아님)
    const notDir = path.join(tmp, 'file.txt'); fs.writeFileSync(notDir, 'y');
    const r2 = run(notDir, [f1]);
    ok('경로가 파일 → null · 끝 글 없음', r2.a === null && r2.answer === '답 글  ');
    // ③ 보관 성공 = 정확한 KST 달 폴더 · 파일 생김
    const arch = path.join(tmp, 'ao'); fs.mkdirSync(arch);
    const ym = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 7);
    const r3 = run(arch, [f1]);
    ok('성공 → ym = KST 달(YYYY-MM)', r3.a && r3.a.ym === ym && /^\d{4}-\d{2}$/.test(r3.a.ym));
    ok('성공 → 파일 9999_거래명세서_시험.xlsx 생김', fs.existsSync(path.join(arch, ym, '9999_거래명세서_시험.xlsx')));
    ok('성공 → 끝 글에 달 폴더 이름', r3.answer.endsWith(`_에이전트오피스 › ${ym})에 보관돼 있어요`) && r3.answer.startsWith('답 글\n\n첨부는 10일 뒤'));
    ok('성공 → undefined 없음', !/undefined/.test(r3.answer));
    // ④ 폴더는 있으나 복사가 모두 실패(없는 원본) = null · 끝 글 없음
    const r4 = run(arch, [path.join(src, '없는파일.xlsx')]);
    ok('복사 전부 실패 → null · 끝 글 없음', r4.a === null && r4.answer === '답 글  ');
    // ⑤ 같은 이름 두 번 = (2) 붙임 · 덮지 않음
    const r5 = run(arch, [f1]);
    ok('같은 이름 → (2) 로 따로', r5.a && path.basename(r5.a.files[0]) === '9999_거래명세서_시험 (2).xlsx');
    // ⑥ 첨부 0(uploaded 비었으면 보관도 안 부름)
    const result6 = { answer: 'a' }; const a6 = make(arch)(fs, path, arch, clean, [], { attachments: [f1] }, 9998, result6);
    ok('첨부 0 → 보관 안 함 · 끝 글 없음', a6 === null && result6.answer === 'a' && !fs.existsSync(path.join(arch, ym, '9998_거래명세서_시험.xlsx')));
    // ⑦ 함수 안 return 은 null 또는 { ym, files } 뿐(빈 배열 반환 줄 재발 막이)
    ok('함수에 「return out;」 없음', !/return out;/.test(fnSrc));
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }
console.log(`\n${pass}/${pass + fail}`);
process.exit(fail ? 1 : 0);
