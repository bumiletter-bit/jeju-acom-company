// #1515 검증 — 봇 재료 [오늘 발송 일정] 표: 8시가 지난 뒤 오늘 줄에 「[오전 8시 이내]」 값이 실리지 않는지
//   🔴 DB·서버·AI 0 · server.js 의 shippingScenarioToday 구간을 떼어 가짜 시계·가짜 휴무일로 돌리고, 고치기 전(BASE1515 · 기본 10fa864 = #1515 직전 고정) 것과 글자를 견줌
//   실행: node scripts/verify-1515-cutoff-line.js   (TZ=UTC 로도 같아야 함)
'use strict';
const fs = require('fs'), path = require('path');
const { execFileSync } = require('child_process');
const ROOT = path.join(__dirname, '..');
const shippingSchedule = require(path.join(ROOT, 'shipping-schedule.js'));
let pass = 0, fail = 0;
const ok = (c, m, d) => { c ? pass++ : fail++; console.log((c ? '  ✅ ' : '  ❌ ') + m + (!c && d !== undefined ? ' — ' + String(d).slice(0, 500) : '')); };
function cut(src) {
    const a = src.indexOf('const SHIP_GUIDE_DAYS = '), b = src.indexOf('// ── #380(대표 실물 8/11)');
    if (a < 0 || b < a) throw new Error('구간을 못 찾음');
    return src.slice(a, b);
}
const HOL = { set: new Set(['2026-12-24', '2026-12-25', '2026-12-31', '2027-01-01']), arriveOff: new Set(), reasons: new Map([['2026-12-24', '크리스마스 연휴 발송 휴무로 일요일 발송이에요'], ['2026-12-25', '크리스마스 연휴 발송 휴무로 일요일 발송이에요']]) };
function build(src) {
    const f = new Function('shippingSchedule', 'loadShippingHolidayInfo', 'pool', 'Date', cut(src) + '\nreturn shippingScenarioToday;');
    return (nowIso) => {
        const fixed = new Date(nowIso).getTime();
        class FD extends Date { constructor(...a) { if (a.length) super(...a); else super(fixed); } static now() { return fixed; } }
        return f(shippingSchedule, async () => HOL, { query: async () => ({ rows: [] }) }, FD);
    };
}
const NEW = build(fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8'));
const OLD = build(execFileSync('git', ['show', (process.env.BASE1515 || '10fa864') + ':server.js'], { cwd: ROOT, maxBuffer: 1 << 28 }).toString('utf8'));
const run = async (B, iso, ov) => { const r = await B(iso)(ov); return r[0] ? r[0].response : ''; };
const todayLine = t => (t.split('\n').find(l => /^- \d+\/\d+\(.\) 주문/.test(l)) || '');
(async () => {
    console.log('① 8시 전 = 종전과 글자 같음');
    for (const iso of ['2026-12-22T07:30:00+09:00', '2026-12-23T00:10:00+09:00', '2026-12-27T07:59:00+09:00']) {
        const n = await run(NEW, iso), o = await run(OLD, iso); ok(n === o && n.length > 300, iso.slice(5, 16) + ' 표 전체 동일');
    }
    console.log('② 8시 뒤 = 오늘 줄 한 값 + 괄호');
    for (const iso of ['2026-12-22T08:00:00+09:00', '2026-12-22T12:00:00+09:00', '2026-12-22T21:30:00+09:00', '2026-12-27T10:00:00+09:00']) {
        const n = await run(NEW, iso), o = await run(OLD, iso), ln = todayLine(n), lo = todayLine(o);
        console.log('   전', lo); console.log('   후', ln);
        ok(!/\[오전 8시 이내\]/.test(ln) && /지금 주문 포함 · 오늘 오전 8시 마감 지남\) → /.test(ln) && /\(오늘 오전 8시 전에 이미 결제를 마친 주문만 = /.test(ln), iso.slice(5, 16) + ' 오늘 줄에 「[오전 8시 이내]」 없음 · 지금 주문 값이 앞');
        const late = (lo.match(/\[8시 이후\] (.+)$/) || [])[1], early = (lo.match(/\[오전 8시 이내\] (.+?) \/ \[8시 이후\]/) || [])[1];
        ok(late && early && ln.includes('→ ' + late + ' (') && ln.endsWith('= ' + early + ')'), '   날짜 값은 종전과 같음(자리만 바뀜)', ln);
        const rest = t => t.split('\n').filter(l => /^- \d+\/\d+\(.\) 주문/.test(l)).slice(1).join('\n');
        ok(rest(n) === rest(o) && rest(n).includes('[오전 8시 이내]'), '   내일 이후 줄은 글자 그대로(두 값)');
        ok(/오늘 8시 이전 주문 조건도 답에 쓰지 마세요/.test(n) && n.replace(/ 「오전 8시 이내 결제 시 오늘 발송」처럼[^`\n]*?안내\)\./, '').replace(ln, lo) === o, '   머리 줄에 한 문장 더함 · 그 밖은 종전과 같음');
    }
    console.log('③ 오늘이 발송 없는 날(두 값이 같은 날) = 종전 한 줄 그대로');
    { const n = await run(NEW, '2026-12-24T12:00:00+09:00'), o = await run(OLD, '2026-12-24T12:00:00+09:00'); ok(todayLine(n) === todayLine(o) && !/마감 지남\)/.test(todayLine(n)), '12/24(발송휴무) 정오 오늘 줄 동일', todayLine(n)); }
    console.log('④ 재현 길(dateOverride = 정오) = 8시 뒤 꼴');
    { const n = await run(NEW, '2026-12-22T07:00:00+09:00', '2026-12-29'); ok(/^- 12\/29\(화\) 주문\(지금 주문 포함/.test(todayLine(n)), '날짜 지정 재현은 정오 기준', todayLine(n)); }
    console.log(`\n합계 ${pass}/${pass + fail}`);
    process.exit(fail ? 1 : 0);
})().catch(e => { console.error('ERR', e); process.exit(1); });
