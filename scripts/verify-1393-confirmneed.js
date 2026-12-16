// #1393 검증 — 「알림톡 발송 실패 n건 — 수기 발주확인 필요」 = 두 회차 연속 안 나간 주문만 · 주문당 1번 · 발주확인 거절은 안 셈
//   server.js 의 「#1393」 구간(confirmNeedSecond·confirmNeedHold)을 떼어 가짜 pool·설정·텔레그램으로 실행(실DB·텔레그램 0)
//   + 수집기 안 부르는 자리(회차 시작·회차 끝)와 옛 합산 줄이 빠졌는지 글자로 확인
//   node scripts/verify-1393-confirmneed.js
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
const a = src.indexOf('// #1393(대표 12/8'), b = src.indexOf('// ③ 낮(09:00~19:59 KST', a);
if (a < 0 || b < a) { console.error('구간 표식을 못 찾음'); process.exit(1); }
const code = src.slice(a, b) + '\n;this.confirmNeedSecond = confirmNeedSecond; this.confirmNeedHold = confirmNeedHold;';

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ✅ ' + m); } else { fail++; console.log('  ❌ ' + m); } };

function makeEnv(opt) {
    opt = opt || {};
    const log = new Map(), cfg = new Map(), sent = [], night = {};
    let switchOn = opt.switchOn !== false, quiet = false, enabled = true;
    const pool = {
        async query(sql, p) {
            if (/FROM kakao_notify_log WHERE order_key = ANY/.test(sql)) {
                const n = p[0].filter(k => { const r = log.get(k); return r && !r.deleted_at && r.status !== 'sent' && r.confirm_status === 'manual-needed'; }).length;
                return { rows: [{ n }] };
            }
            throw new Error('예상 밖 쿼리: ' + sql.slice(0, 60));
        },
    };
    const ctx = {
        pool, console: { error() { }, log() { } }, Number, String, Array, Set, Date, JSON,
        kakaoNotify: { switchOn: () => switchOn },
        naverCfgGet: async (k) => { if (opt.cfgThrow) throw new Error('db down'); return cfg.has(k) ? JSON.parse(JSON.stringify(cfg.get(k))) : null; },
        naverCfgSet: async (k, v) => { cfg.set(k, JSON.parse(JSON.stringify(v))); },
        alertEnabled: async () => enabled,
        alertQuietNow: async () => quiet,
        alertNightAcc: async (kind, n) => { night[kind] = (night[kind] || 0) + n; },
        alertText: async (kind, v) => `🛒 알림톡 발송 실패 ${v['건수']}건 — 수기 발주확인 필요`,
        notifyTelegram: (t) => sent.push(t), ownerSms: { alert: (k, t) => sent.push(t), on: async () => false, also: async () => 'off' },   /* #1452 대표 문자 꺼짐 꼴 = 종전 텔레그램과 같음 */
    };
    vm.createContext(ctx); vm.runInContext(code, ctx);
    // 한 회차 = 시작에 second → (그 회차 새 실패 줄 기록) → 끝에 hold(manualKeys)
    const round = async (store, failedKeys) => {
        const n = await ctx.confirmNeedSecond(store);
        for (const k of failedKeys || []) log.set(k, { status: 'failed', confirm_status: 'manual-needed' });
        await ctx.confirmNeedHold(store, failedKeys || []);
        return n;
    };
    return { log, cfg, sent, night, round, ctx, set: (o) => { if ('switchOn' in o) switchOn = o.switchOn; if ('quiet' in o) quiet = o.quiet; if ('enabled' in o) enabled = o.enabled; } };
}

(async () => {
    console.log('⓪ 수집기 자리 글자 확인');
    {
        const s0 = src.indexOf('async function collectKakaoNotifyStore('), s1 = src.indexOf('async function collectLmsGuide', s0);
        const body = src.slice(s0, s1);
        ok(/ctx = ctx \|\| \{\};\r?\n\s+await confirmNeedSecond\(store\);/.test(body), '회차 시작(변경 목록 받기 전)에 confirmNeedSecond(store)');
        ok(body.indexOf('confirmNeedSecond(store)') < body.indexOf("return '신규 결제 0건"), '「신규 0건」으로 일찍 끝나는 길보다 앞');
        ok(/await confirmNeedHold\(store, manualKeys\);/.test(body), '회차 끝 = manualKeys 만 담음');
        ok(!/manualTotal/.test(body) && !/alertText\('confirmneed'/.test(body), '옛 즉시 알림(manualKeys + confirmFailed 합산) 빠짐');
        ok(!/sendAlimtalk[\s\S]{0,40}pending/.test(src.slice(a, b)), '구간 안에 재발송 없음');
    }

    console.log('① 발주확인 거절만(알림톡은 나감) = 0통');
    {
        const E = makeEnv();
        await E.round(null, []); await E.round(null, []);
        ok(E.sent.length === 0, '거절만 있는 회차 둘 = 0통(manualKeys 비어 있음)');
    }

    console.log('② 첫 회차 0통 → 둘째 회차 1통 → 셋째 0통');
    {
        const E = makeEnv();
        await E.round(null, ['A1', 'A2']);
        ok(E.sent.length === 0, '첫 회차 미발송 2건 = 0통');
        ok(JSON.stringify(E.cfg.get('confirmneed_pending').main) === '["A1","A2"]', '담김 main = A1·A2');
        const n2 = await E.round(null, ['A3']);
        ok(E.sent.length === 1 && n2 === 2 && /실패 2건/.test(E.sent[0]), '둘째 회차 = 1통 · 앞 회차 2건(이번 A3 는 안 셈)');
        const n3 = await E.round(null, []);
        ok(E.sent.length === 2 && n3 === 1 && /실패 1건/.test(E.sent[1]), '셋째 회차 = A3 만 1통(둘째 회차 실패분)');
        const n4 = await E.round(null, []);
        ok(E.sent.length === 2 && n4 === 0, '넷째 회차 = 0통(같은 주문 되풀이 X)');
    }

    console.log('③ 그 사이 사람이 처리 = 안 셈');
    {
        const E = makeEnv();
        await E.round(null, ['B1', 'B2', 'B3', 'B4']);
        E.log.get('B1').status = 'sent';                 // 수기 발송
        E.log.get('B2').deleted_at = '2026-12-08';       // 이력 삭제
        E.log.get('B3').confirm_status = 'confirmed';    // 발주확인됨
        const n = await E.round(null, []);
        ok(n === 1 && E.sent.length === 1 && /실패 1건/.test(E.sent[0]), '수기 발송·삭제·발주확인 빼고 B4 1건만');
        const E2 = makeEnv();
        await E2.round(null, ['C1']); E2.log.get('C1').status = 'sent';
        await E2.round(null, []);
        ok(E2.sent.length === 0, '전부 처리됨 = 0통');
    }

    console.log('④ 밤 쉼 = 같은 기준으로 누적');
    {
        const E = makeEnv();
        await E.round(null, ['D1', 'D2']);
        E.set({ quiet: true });
        await E.round(null, []);
        ok(E.sent.length === 0 && E.night.confirmneed === 2, '밤 = 텔레그램 0 · 누적 2');
        await E.round(null, []);
        ok(E.night.confirmneed === 2, '다음 밤 회차 = 누적 안 늘어남');
        const E2 = makeEnv(); E2.set({ quiet: true });
        await E2.round(null, ['D3']);
        ok(!E2.night.confirmneed, '첫 회차는 밤에도 누적 0');
    }

    console.log('⑤ 직영몰 열쇠 따로');
    {
        const E = makeEnv();
        await E.round(null, ['M1']);
        await E.round('biz', ['Z1', 'Z2']);
        const p = E.cfg.get('confirmneed_pending');
        ok(JSON.stringify(p.main) === '["M1"]' && JSON.stringify(p.biz) === '["Z1","Z2"]', 'main·biz 따로 담김');
        await E.round(null, []);
        ok(E.sent.length === 1 && /실패 1건/.test(E.sent[0]), '스마트스토어 둘째 회차 = M1 만');
        ok(JSON.stringify(E.cfg.get('confirmneed_pending').biz) === '["Z1","Z2"]', '스마트스토어 회차가 직영몰 담김을 안 지움');
        await E.round('biz', []);
        ok(E.sent.length === 2 && /실패 2건/.test(E.sent[1]), '직영몰 둘째 회차 = Z1·Z2');
    }

    console.log('⑥ 스위치 꺼짐(dry-run) · 알림 끔 · 설정 읽기 실패');
    {
        const E = makeEnv({ switchOn: false });
        await E.round(null, ['E1']);
        ok(!E.cfg.has('confirmneed_pending'), '꺼짐 = 담지 않음');
        await E.round(null, []);
        ok(E.sent.length === 0, '꺼짐 = 울리지 않음');
        const E2 = makeEnv();
        await E2.round(null, ['E2']); E2.set({ switchOn: false });
        await E2.round(null, []);
        ok(E2.sent.length === 0 && JSON.stringify(E2.cfg.get('confirmneed_pending').main) === '[]', '담긴 뒤 꺼짐 = 안 울리고 비움');
        const E3 = makeEnv();
        await E3.round(null, ['E3']); E3.set({ enabled: false });
        await E3.round(null, []);
        ok(E3.sent.length === 0 && !E3.night.confirmneed, 'confirmneed 알림 끔 = 0통');
        const E4 = makeEnv({ cfgThrow: true });
        let threw = false;
        try { await E4.round(null, ['E4']); await E4.round(null, []); } catch (_) { threw = true; }
        ok(!threw && E4.sent.length === 0, '설정 읽기 실패 = 조용히 빈 것(던지지 않음)');
        const E5 = makeEnv();
        E5.cfg.set('confirmneed_pending', ['꼴', '이상']);
        let threw5 = false;
        try { await E5.round(null, []); } catch (_) { threw5 = true; }
        ok(!threw5 && E5.sent.length === 0, '꼴 이상(배열) = 빈 것으로');
        E5.cfg.set('confirmneed_pending', { main: 'X' });
        await E5.round(null, []);
        ok(E5.sent.length === 0, 'main 이 배열 아님 = 빈 것으로');
    }

    console.log(`\n결과: ${pass} 통과 / ${fail} 실패`);
    process.exit(fail ? 1 : 0);
})();
