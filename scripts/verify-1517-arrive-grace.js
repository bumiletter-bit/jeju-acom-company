// #1517 검증 — 문자 「도착 예정일 지남」 판정에 하루 여유(마지막 도착 예정일 다음 배달 가능일까지)
//   🔴 DB·서버·발송 0 · 순수 계산: 지금 sms/rules.js 와 고치기 전(BASE1517 · 기본 10fa864 = #1517 직전 고정) 것을 나란히 돌려 발송 요일 × 문의일 전/후 표를 찍음
//   셀프 조회(sms/selfcheck.js arriveText)는 같은 도우미(arriveGraceDay) + 같은 순서의 판정이라 여기서는 그 식을 그대로 옮겨 본다
//   실행: node scripts/verify-1517-arrive-grace.js   (TZ=UTC 로도 같아야 함)
'use strict';
const fs = require('fs'), path = require('path'), os = require('os');
const { execFileSync } = require('child_process');
const ROOT = path.join(__dirname, '..');
let pass = 0, fail = 0;
const ok = (c, m, d) => { c ? pass++ : fail++; console.log((c ? '  ✅ ' : '  ❌ ') + m + (!c && d !== undefined ? ' — ' + String(typeof d === 'string' ? d : JSON.stringify(d)).slice(0, 400) : '')); };
const BASE = process.env.BASE1517 || '10fa864';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'v1517-')); fs.mkdirSync(path.join(tmp, 'sms'));
for (const f of ['shipping-schedule.js', 'sms/rules.js', 'cj-track.js']) { try { fs.writeFileSync(path.join(tmp, f), execFileSync('git', ['show', BASE + ':' + f], { cwd: ROOT, maxBuffer: 1 << 26 })); } catch (e) { /* cj-track 없으면 기본값 */ } }
const NEW = require(path.join(ROOT, 'sms', 'rules.js')), OLD = require(path.join(tmp, 'sms', 'rules.js')), SS = require(path.join(ROOT, 'shipping-schedule.js'));
const DOW = '일월화수목금토', lab = d => d.slice(5) + '(' + DOW[new Date(d + 'T00:00:00Z').getUTCDay()] + ')';
const add = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const H0 = { set: new Set(), arriveOff: new Set(), reasons: new Map() };
const ask = (M, ship, day, H) => { const r = M.answer({ text: '언제 와요?', bucket: 'ship_q', now: day + 'T10:00:00+09:00', holidays: H || H0, order: { match: 'one', order: { ship_date: ship, partner: '효돈', option: '하우스감귤 가정용 - 4kg(로얄과)', qty: 1, trackings: ['590123451234'], tracking_tail: '1234', delivered: false, status_label: '간선상하차' } } }); return r && r.staff ? '사람(' + r.why + ')' : ((r && r.text || '').split('\n').find(l => /도착 예정/.test(l)) || String(r && r.text).slice(0, 40)); };
// 셀프 조회 식(sms/selfcheck.js arriveText 와 같은 순서)
const self = (ship, day, H, grace) => { const a = SS.computeArrival(ship + 'T12:00:00+09:00', H.arriveOff, H.reasons); const g = grace ? SS.arriveGraceDay(a.arriveEnd, H.arriveOff) : null; if (day > a.arriveEnd && g && day <= g) return lab(g) + ' 도착 예정'; if (day > a.arriveEnd) return '지났어요'; return (a.arriveStart === a.arriveEnd ? lab(a.arriveStart) : lab(a.arriveStart) + '~' + lab(a.arriveEnd) + ' 사이') + ' 도착 예정'; };

console.log('① 전/후 표 — 발송 1/4(월)~1/10(일) × 문의일(발송 다음 날부터 5일) · 문자 규칙 답');
const changed = [];
for (const ship of ['2027-01-04', '2027-01-05', '2027-01-06', '2027-01-07', '2027-01-08', '2027-01-10']) {
    for (let i = 1; i <= 5; i++) {
        const day = add(ship, i), o = ask(OLD, ship, day), n = ask(NEW, ship, day);
        if (o !== n) { changed.push([ship, i]); console.log(`   발송 ${lab(ship)} · 문의 ${lab(day)} | 전 ${o} | 후 ${n} | 셀프 조회 전 ${self(ship, day, H0, false)} → 후 ${self(ship, day, H0, true)}`); }
        else if (i === 4) console.log(`   발송 ${lab(ship)} · 문의 ${lab(day)} | 그대로 ${n}`);
    }
}
ok(changed.length === 6 && changed.every(c => c[1] === 3), '달라지는 것 = 모든 발송 요일의 「발송 3일 뒤」 문의 하루뿐(발송 요일마다 1칸)', changed);
console.log('② 기대값');
ok(ask(NEW, '2027-01-08', '2027-01-11') === '오늘 월요일(1/11) 도착 예정입니다.', '금 발송 · 월요일 문의 = 「오늘 월요일(1/11) 도착 예정입니다.」(#1514 전 월요일 답과 같은 꼴)', ask(NEW, '2027-01-08', '2027-01-11'));
ok(ask(NEW, '2027-01-08', '2027-01-12') === '사람(arrive_overdue)', '금 발송 · 화요일 문의 = 사람(종전 지남)', ask(NEW, '2027-01-08', '2027-01-12'));
ok(ask(NEW, '2027-01-08', '2027-01-10') === ask(OLD, '2027-01-08', '2027-01-10') && ask(NEW, '2027-01-08', '2027-01-09') === ask(OLD, '2027-01-08', '2027-01-09'), '금 발송 · 토·일 문의 = 그대로', ask(NEW, '2027-01-08', '2027-01-10'));
ok(ask(NEW, '2027-01-07', '2027-01-10') === '오늘 일요일(1/10) 도착 예정입니다.' && ask(NEW, '2027-01-07', '2027-01-11') === '사람(arrive_overdue)', '목 발송(금~토) · 일요일 문의 = 오늘 도착 예정 · 월요일 = 사람');
{   // 여유일이 도착불가일이면 건너뜀 · 사이 날 문의 = 「내일 …」
    const H = { set: new Set(), arriveOff: new Set(['2027-01-11']), reasons: new Map() };
    ok(SS.arriveGraceDay('2027-01-10', H.arriveOff) === '2027-01-12' && ask(NEW, '2027-01-08', '2027-01-11', H) === '내일 화요일(1/12) 도착 예정입니다.' && ask(NEW, '2027-01-08', '2027-01-12', H) === '오늘 화요일(1/12) 도착 예정입니다.' && ask(NEW, '2027-01-08', '2027-01-13', H) === '사람(arrive_overdue)', '여유일이 도착불가(월)면 화요일까지 · 수요일부터 사람', ask(NEW, '2027-01-08', '2027-01-11', H));
    ok(self('2027-01-08', '2027-01-11', H0, true) === '01-11(월) 도착 예정' && self('2027-01-08', '2027-01-12', H0, true) === '지났어요' && self('2027-01-08', '2027-01-10', H0, true) === self('2027-01-08', '2027-01-10', H0, false), '셀프 조회 식 = 월요일 「1/11(월) 도착 예정」 · 화요일 지남 · 일요일 그대로');
}
{   // 발송 전 답(주문 확인)은 여유일을 안 씀 — 그대로
    const pre = M => { const r = M.answer({ text: '언제 보내요?', bucket: 'ship_q', now: '2027-01-07T15:00:00+09:00', holidays: H0, order: { match: 'one', order: { paid_at: '2027-01-07T14:00:00+09:00', partner: '효돈', option: '하우스감귤 가정용 - 4kg(로얄과)', qty: 1, trackings: [], delivered: false } } }); return JSON.stringify(r); };
    ok(pre(NEW) === pre(OLD), '발송 전 답 = 전과 같음');
    ok(SS.arriveGraceDay('', null) === null && SS.arriveGraceDay('2027-01-10', null) === '2027-01-11', '도우미 = 빈 값 null · 휴무 자료 없어도 다음 날');
}
try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { /* 임시 폴더 */ }
console.log(`\n합계 ${pass}/${pass + fail}`);
process.exit(fail ? 1 : 0);
