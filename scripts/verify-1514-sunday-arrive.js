// #1514 검증 — 일요일도 배달 가능일(대표 12/22) + 먹는법 안내문 「내일·모레」 자리표 맞춤
//   🔴 DB·서버·발송 0 · 순수 계산만: 지금 shipping-schedule.js 와 고치기 전(HEAD) 것을 나란히 돌려 전/후 표를 찍고 기대값을 본다
//   휴무일 = 2026-12-22 실값을 그대로 적은 것(12/24·12/31 발송휴무 · 12/25·1/1 발송휴무+도착불가)
//   실행: node scripts/verify-1514-sunday-arrive.js   (TZ=UTC 로도 같아야 함)
'use strict';
const fs = require('fs'), path = require('path'), os = require('os');
const { execFileSync } = require('child_process');
const ROOT = path.join(__dirname, '..');
let pass = 0, fail = 0;
const ok = (c, m, d) => { c ? pass++ : fail++; console.log((c ? '  ✅ ' : '  ❌ ') + m + (!c && d !== undefined ? ' — ' + String(typeof d === 'string' ? d : JSON.stringify(d)).slice(0, 400) : '')); };
const NEW = require(path.join(ROOT, 'shipping-schedule.js'));
const oldFile = path.join(os.tmpdir(), 'ss-head-1514-' + process.pid + '.js');
fs.writeFileSync(oldFile, execFileSync('git', ['show', (process.env.BASE1514 || '1fc3c73') + ':shipping-schedule.js'], { cwd: ROOT, maxBuffer: 1 << 26 }));
const OLD = require(oldFile);
const SHIP_OFF = new Set(['2026-12-24', '2026-12-25', '2026-12-31', '2027-01-01']), ARR_OFF = new Set(['2026-12-25', '2027-01-01']);
const RS = new Map([['2026-12-24', '공휴일(크리스마스) 전 휴무'], ['2026-12-25', '공휴일(성탄절) 휴무'], ['2026-12-31', '공휴일(새해 1월1일)전'], ['2027-01-01', '공휴일(신정) 휴무']]);
const G = '오늘 출발하여 내일({{내일요일}}) ~ 모레({{모레요일}}) 도착 예정입니다.', G2 = '금일 배송 출발하였으며, {{내일요일}}~{{모레요일}} 도착 예정입니다.';
const DOW = '일월화수목금토';
const at = (d, h) => new Date(d + 'T' + h + ':00:00+09:00');
const day = i => new Date(Date.UTC(2026, 11, 22 + i)).toISOString().slice(0, 10);
const lab = d => d.slice(5) + '(' + DOW[new Date(d + 'T00:00:00Z').getUTCDay()] + ')';
const one = (M, d, arr) => ({ o7: M.computeShipping(at(d, '07'), SHIP_OFF, RS, { arriveOff: arr }).text, o15: M.computeShipping(at(d, '15'), SHIP_OFF, RS, { arriveOff: arr }).text, al: M.computeArrival(at(d, '09'), arr, RS).text, g: M.renderGuidePlaceholders(G, at(d, '09'), arr) });

console.log('① 전/후 표 — 12/22~1/18(4주) · 달라진 줄만');
const ch = { order: [], ship: [], guide: [] };
for (let i = 0; i < 28; i++) {
    const d = day(i), o = one(OLD, d, ARR_OFF), n = one(NEW, d, ARR_OFF), canShip = NEW.isShipDay(new Date(d + 'T00:00:00Z'), SHIP_OFF);
    for (const k of ['o7', 'o15']) if (o[k] !== n[k]) { ch.order.push(d + k); console.log(`   주문 ${lab(d)} ${k === 'o7' ? '8시 전' : '8시 뒤'} | 전 ${o[k]} | 후 ${n[k]}`); }
    if (canShip && o.al !== n.al) { ch.ship.push(d); console.log(`   발송 ${lab(d)} 알림톡 | 전 ${o.al} | 후 ${n.al}`); }
    if (canShip && o.g !== n.g) { ch.guide.push(d); console.log(`   발송 ${lab(d)} 안내문 | 전 ${o.g.replace('오늘 출발하여 ', '').replace(' 도착 예정입니다.', '')} | 후 ${n.g.replace('오늘 출발하여 ', '').replace(' 도착 예정입니다.', '')}`); }
}
const dowOf = d => new Date(d.slice(0, 10) + 'T00:00:00Z').getUTCDay();
ok(ch.ship.length > 0 && ch.ship.every(d => dowOf(d) === 5), '발송 안내 알림톡이 달라지는 발송일 = 금요일뿐', ch.ship);
ok(ch.guide.every(d => dowOf(d) === 5 || d === '2026-12-23' || d === '2026-12-30'), '안내문이 달라지는 발송일 = 금요일 + 12/23·12/30(모레 조각 빠짐)뿐', ch.guide);
ok(ch.order.every(k => { const t = NEW.computeShipping(at(k.slice(0, 10), k.endsWith('o7') ? '07' : '15'), SHIP_OFF, RS, { arriveOff: ARR_OFF }); return dowOf(t.shipDate) === 5; }), '주문 안내가 달라지는 것 = 금요일에 발송되는 주문뿐', ch.order);

console.log('② 기대값');
const S = (d, h) => NEW.computeShipping(at(d, h), SHIP_OFF, RS, { arriveOff: ARR_OFF }).text, A = d => NEW.computeArrival(at(d, '09'), ARR_OFF, RS).text, GG = (d, t) => NEW.renderGuidePlaceholders(t || G, at(d, '09'), ARR_OFF);
ok(S('2027-01-07', '15') === '내일 금요일 오전 발송, 토~일 도착 예정', '목요일 오후 주문(금 발송) = 「토~일 도착 예정」', S('2027-01-07', '15'));
ok(A('2027-01-08') === '내일 토요일(1/9)~모레 일요일(1/10) 사이 도착 예정', '금요일 발송 알림톡 = 「내일 토요일~모레 일요일 사이」', A('2027-01-08'));
ok(GG('2027-01-08') === '오늘 출발하여 내일(토) ~ 모레(일) 도착 예정입니다.', '금요일 발송 안내문 = 「내일(토) ~ 모레(일)」', GG('2027-01-08'));
ok(S('2027-01-06', '15') === '내일 목요일 오전 발송, 금~토 도착 예정' && A('2027-01-07') === OLD.computeArrival(at('2027-01-07', '09'), ARR_OFF, RS).text, '목요일 발송 = 금~토 그대로');
ok(S('2027-01-09', '15') === '내일 일요일 오전 발송, 월~화 도착 예정' && A('2027-01-10') === '내일 월요일(1/11)~모레 화요일(1/12) 사이 도착 예정', '일요일 발송 = 월~화 그대로');
ok(S('2026-12-22', '15') === '내일 수요일 오전 발송, 목요일 도착 예정' && S('2026-12-23', '07') === '오늘 수요일 오전 발송, 목요일 도착 예정', '12/23 발송분 주문 안내 = 「목요일 도착 예정」 하루 그대로', S('2026-12-22', '15'));
ok(A('2026-12-23') === '내일 목요일(12/24) 도착 예정' && A('2026-12-30') === '내일 목요일(12/31) 도착 예정', '12/23·12/30 발송 알림톡 = 「내일 목요일」 하루 그대로', A('2026-12-23') + ' / ' + A('2026-12-30'));
ok(S('2026-12-29', '15') === '내일 수요일 오전 발송, 목요일 도착 예정', '12/30 발송분 주문 안내 = 「목요일 도착 예정」 그대로');
ok(/^일요일\(12\/27\) 오전 발송, 월~화 도착 예정/.test(S('2026-12-23', '15')) && /^일요일\(1\/3\) 오전 발송, 월~화 도착 예정/.test(S('2026-12-30', '15')), '12/27·1/3 발송 = 월~화 그대로', S('2026-12-23', '15'));
ok(GG('2026-12-23') === '오늘 출발하여 내일(목) 도착 예정입니다.' && GG('2026-12-30') === '오늘 출발하여 내일(목) 도착 예정입니다.', '12/23·12/30 발송 안내문 = 「내일(목) 도착 예정」(종전 「내일(목) ~ 모레(토)」)', GG('2026-12-23'));
ok(GG('2026-12-23', G2) === '금일 배송 출발하였으며, 목요일 도착 예정입니다.' && GG('2026-12-27', G2) === '금일 배송 출발하였으며, 월~화 도착 예정입니다.', '괄호 없는 꼴 안내문 = 하루면 「목요일」 · 평소 「월~화」', GG('2026-12-23', G2));
ok(GG('2026-12-27') === '오늘 출발하여 내일(월) ~ 모레(화) 도착 예정입니다.' && GG('2026-12-22') === '오늘 출발하여 내일(수) ~ 모레(목) 도착 예정입니다.', '평소 발송 안내문 = 종전 글 그대로');
{   // 첫 날이 내일이 아닌 경우(내일이 도착불가) — 지어낸 날짜
    const off = new Set(['2027-01-12']); const g = NEW.renderGuidePlaceholders(G, at('2027-01-11', '09'), off), a = NEW.computeArrival(at('2027-01-11', '09'), off, null).text;
    ok(g === '오늘 출발하여 수요일(1/13) ~ 목요일(1/14) 도착 예정입니다.' && /^수요일\(1\/13\)~목요일\(1\/14\) 사이 도착 예정/.test(a), '내일이 도착불가 = 안내문도 「내일」 대신 요일·날짜(알림톡과 같은 뜻)', g + ' / ' + a);
    const off2 = new Set(['2027-01-09']); const a2 = NEW.computeArrival(at('2027-01-08', '09'), off2, null).text;   // 금 발송 · 토 도착불가
    ok(/^일요일\(1\/10\)~월요일\(1\/11\) 사이 도착 예정/.test(a2), '금요일 발송 + 토요일 도착불가 = 일~월(종전 월~화)', a2);
}
console.log('③ 배송메세지 요청(memoShipLine) — 일요일 도착 요청은 종전대로 사람 확인');
{
    const M = (msg, d, h) => { const a = NEW.memoShipLine(msg, at(d, h), SHIP_OFF, RS, { arriveOff: ARR_OFF, detail: true }), b = OLD.memoShipLine(msg, at(d, h), SHIP_OFF, RS, { arriveOff: ARR_OFF, detail: true }); return [JSON.stringify(a), JSON.stringify(b)]; };
    for (const [msg, d] of [['1월 10일 도착 부탁드려요', '2027-01-05'], ['일요일 도착하게 보내주세요', '2027-01-05'], ['1월 9일 도착 희망', '2027-01-05'], ['1월 11일 도착 희망합니다', '2027-01-05'], ['12월 27일 도착 부탁', '2026-12-22']]) {
        const [a, b] = M(msg, d, '15'); ok(a === b, `「${msg}」(${d.slice(5)} 주문) = 전과 같음`, { 후: a, 전: b });
    }
    const [a, b] = M('1월 8일 발송 부탁드려요', '2027-01-04', '15');
    ok(/금요일\(1\/8\) 오전 발송, 토~일 도착 예정이에요/.test(a) && /금요일\(1\/8\) 오전 발송, 토요일 도착 예정이에요/.test(b), '금요일 발송 지정 글 = 「토~일 도착 예정」(종전 「토요일 도착 예정」 · 계산기를 따라감)', { 후: a, 전: b });
}
try { fs.unlinkSync(oldFile); } catch (e) { /* 임시 파일 */ }
console.log(`\n합계 ${pass}/${pass + fail}`);
process.exit(fail ? 1 : 0);
