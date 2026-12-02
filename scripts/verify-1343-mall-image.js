// #1343 검증 — 자사몰 대표 사진 도구(scripts/desk/mall-image.js) · 실DB·카페24·네트워크 0(가짜 M · 가짜 fetch · 가짜 러너)
//   ① guard(GET 칸 · PUT 두 칸 · base64 만 · 주소 X) ② plan(쓰기 0 · 그림 아님·5MB·WEBP 멈춤) ③ apply = 옛 사진 파일 보관 → PUT → 다시 읽기 → 기록·인수인계
//   ④ revert = 보관 파일로 다시 올림 · 그 뒤 또 바뀌었으면 멈춤 · --force ⑤ 매일 08:00~09:00 멈춤(#1345)
//   실행: node scripts/verify-1343-mall-image.js
'use strict';
const path = require('path');
const ROOT = path.join(__dirname, '..');
let pass = 0, fail = 0; const ok = (c, m, d) => { c ? pass++ : fail++; console.log((c ? '  ✅ ' : '  ❌ ') + m + (c || d == null ? '' : ' — ' + JSON.stringify(d).slice(0, 400))); };
const MI = require(path.join(ROOT, 'scripts', 'desk', 'mall-image.js'));
const JPG = n => Buffer.concat([Buffer.from([0xFF, 0xD8, 0xFF, 0xE0]), Buffer.alloc(n, 7)]);
const PNG = n => Buffer.concat([Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]), Buffer.alloc(n, 1)]);
(async () => {
    console.log('① guard');
    const G = r => { try { MI.guard(r); return true; } catch (e) { return e.message; } };
    const b64 = JPG(3000).toString('base64');
    ok(G({ action: 'raw', method: 'GET', path: '/api/v2/admin/products/120', query: { fields: MI.FIELDS } }) === true, 'GET 정해 둔 칸');
    ok(G({ action: 'raw', method: 'GET', path: '/api/v2/admin/products/120', query: { fields: 'product_no' } }) !== true, 'GET 다른 칸 = 막음');
    ok(G({ action: 'raw', method: 'POST', path: '/api/v2/admin/products/120/images', body: { shop_no: 1, request: { image_upload_type: 'A', detail_image: b64 } } }) === true, 'POST /images 사진 두 칸');
    ok(G({ action: 'raw', method: 'PUT', path: '/api/v2/admin/products/120', body: { shop_no: 1, request: { image_upload_type: 'A', detail_image: b64 } } }) !== true, '상품 PUT 사진 = 막음(카페24 422 길)');
    ok(G({ action: 'raw', method: 'POST', path: '/api/v2/admin/products/120/images', body: { shop_no: 1, request: { image_upload_type: 'A', detail_image: 'https://x.com/a.jpg' + 'a'.repeat(200) } } }) !== true, 'PUT 주소 = 막음');
    ok(G({ action: 'raw', method: 'POST', path: '/api/v2/admin/products/120/images', body: { shop_no: 1, request: { image_upload_type: 'A', detail_image: b64, display: 'T' } } }) !== true, 'PUT 다른 칸 섞임 = 막음');
    ok(G({ action: 'raw', method: 'POST', path: '/api/v2/admin/products/120/variants', body: { shop_no: 1, request: { image_upload_type: 'A', detail_image: b64 } } }) !== true, '다른 경로 = 막음');
    ok(G({ action: 'raw', method: 'DELETE', path: '/api/v2/admin/products/120' }) !== true, 'DELETE = 막음');

    console.log('② ~ ⑤ 가짜 M');
    const mk = (o = {}) => {
        const st = { cfg: {}, puts: [], files: {}, audits: [], hos: [], detail: 'https://akkome.cafe24.com/web/product/big/old.jpg', n: 0, now: o.now || Date.parse('2026-12-02T05:00:00Z') };
        const web = { 'https://akkome.cafe24.com/web/product/big/old.jpg': JPG(5000), 'https://shop-phinf.pstatic.net/nv.jpg': PNG(8000), 'https://x/notimg': Buffer.from('<html>' + 'x'.repeat(3000)), 'https://x/big': JPG(6 * 1024 * 1024) };
        const M = {
            now: () => st.now, sleep: async () => {}, cfgGet: async k => st.cfg[k] || null, cfgSet: async (k, v) => { st.cfg[k] = JSON.parse(JSON.stringify(v)); },
            c24Ok: r => !!r && r.ok !== false && !!r.raw && !(Number(r.raw.status) >= 400),
            c24: async req => { MI.guard(req); if (req.method === 'GET') return { ok: true, raw: { status: 200, data: { product: { product_no: 120, product_name: '시험 상품', detail_image: st.detail, list_image: st.detail.replace('big', 'medium'), display: 'F', selling: 'F' } } }, raw_req: { method: 'GET', path: req.path, tag: req.tag } };
                st.puts.push(req.body.request.detail_image.length); if (o.putFail) return { ok: true, raw: { status: 422, data: { error: { message: 'bad' } } }, raw_req: { method: 'POST', path: req.path, tag: req.tag } };
                st.n++; st.detail = `https://akkome.cafe24.com/web/product/big/new${st.n}.jpg`; web[st.detail] = JPG(4000 + st.n); return { ok: true, raw: { status: 200, data: { product: { product_no: 120 } } }, raw_req: { method: 'POST', path: req.path, tag: req.tag } }; },
            fetch: async u => web[u] ? { ok: true, status: 200, arrayBuffer: async () => web[u] } : { ok: false, status: 404 },
            latestSnapshot: async () => ({ kst: '12-02 13:00', ageMin: 10, items: [{ no: '6400134206', img: 'https://shop-phinf.pstatic.net/nv.jpg' }] }),
            resolveC: async (_M, a) => { if (a === 'c120') return { cno: 120, nno: null, test: true }; if (a === '6400134206') return { cno: 92, nno: '6400134206' }; throw new Error('모름'); },
            who: async id => '시험 ' + id, audit: async (...a) => { st.audits.push(a); }, stepLog: async () => {}, handover: async (_p, id, item) => { st.hos.push(item); return { ref: 'h' + st.hos.length }; },
            mkdir: () => {}, writeFile: (f, b) => { st.files[f] = b; }, readFile: f => { if (st.files[f]) return st.files[f]; throw new Error('없음'); }, backupDir: 'BK', pool: {},
        };
        return { M, st };
    };
    let { M, st } = mk();
    let r = await MI.plan(M, 'c120', null, { url: 'https://shop-phinf.pstatic.net/nv.jpg' });
    ok(r.ok && r.can_apply && st.puts.length === 0 && !Object.keys(st.cfg).length && r.kind === 'png' && /시험 상품이에요/.test(r.card), 'plan = 쓰기 0 · 카드', r.card);
    r = await MI.plan(M, 'c120', null, { url: 'https://x/notimg' }); ok(!r.can_apply && /그림\(JPG/.test(r.stops.join()), '그림 아님 = 멈춤', r.stops);
    r = await MI.plan(M, 'c120', null, { url: 'https://x/big' }); ok(!r.can_apply && /5MB/.test(r.stops.join()), '5MB 넘음 = 멈춤', r.stops);
    await MI.plan(M, 'c120', null, { url: 'https://x/a', file: 'f' }).then(() => ok(false, '둘 다 = 멈춰야'), e => ok(/하나만/.test(e.message), '새 사진 둘 = 멈춤'));
    await MI.plan(M, 'c120', null, { fromNaver: true }).then(() => ok(false, '연결 없음 = 멈춰야'), e => ok(/연결돼 있지 않아요/.test(e.message), '연결 없는 c120 + --from-naver(번호 없음) = 멈춤'));
    r = await MI.plan(M, '6400134206', null, { fromNaver: true }); ok(r.can_apply && /네이버 6400134206 대표 사진/.test(r.from), '연결 상품 --from-naver = 스냅샷 사진', r.from);
    r = await MI.plan(M, 'c120', 4100, { fromNaver: '6400134206' });
    const rec = st.cfg.mall_image_prev && st.cfg.mall_image_prev.c120 && st.cfg.mall_image_prev.c120[0];
    ok(r.ok && st.puts.length === 1 && rec && rec.file === path.join('BK', Object.keys(st.files)[0].split(path.sep).pop()) && st.files[rec.file].length === 5004 && rec.after === st.detail && st.hos.length === 1 && /revert c120/.test(st.hos[0].revert), 'apply = 옛 사진 보관 → PUT 1번 → 다시 읽기 · 기록 after · 인수인계', { r: r.card, rec });
    ok(st.audits.length === 1 && st.audits[0][3].backup_file === rec.file, '감사 기록에 보관 파일');
    // revert: 그 뒤 또 바뀜 → 멈춤
    st.detail = 'https://akkome.cafe24.com/web/product/big/someone.jpg';
    r = await MI.revert(M, 'c120', 4101, {}); ok(!r.ok && r.stopped && /그 뒤 또 바뀌었어요/.test(r.stops.join()) && st.puts.length === 1, '되돌리기 = 그 뒤 또 바뀌었으면 멈춤', r);
    r = await MI.revert(M, 'c120', 4101, { force: true }); ok(r.ok && st.puts.length === 2 && st.puts[1] === Buffer.from(st.files[rec.file]).toString('base64').length && !(st.cfg.mall_image_prev.c120 || []).length, '--force = 보관 파일로 다시 올림 · 기록 지움', r);
    ({ M, st } = mk());
    await MI.plan(M, 'c120', 4102, { url: 'https://shop-phinf.pstatic.net/nv.jpg' });
    r = await MI.revert(M, 'c120', null, {}); ok(r.can_apply && st.puts.length === 1, '되돌리기 계획만 = 쓰기 0', r);
    r = await MI.revert(M, 'c120', 4103, {}); ok(r.ok && st.puts.length === 2, '바로 뒤 되돌리기 = 됨', r);
    {   // 8/7 실측 꼴 = 러너 답은 오류로 보여도 실제 등록 → 다시 읽은 주소로 성공
        const x = mk(); const c0 = x.M.c24; x.M.c24 = async req => { const out = await c0(req); if (req.method === 'POST') return Object.assign({}, out, { raw: { status: 500, data: { error: 'parse' } } }); return out; };
        const rr = await MI.plan(x.M, 'c120', 4110, { url: 'https://shop-phinf.pstatic.net/nv.jpg' });
        ok(rr.ok && /러너 답은 오류로 보였지만/.test(rr.note_runner || '') && x.st.hos.length === 1 && (x.st.cfg.mall_image_prev.c120 || []).length === 1, '러너 답 오류 + 다시 읽은 사진 바뀜 = 성공 · 기록 남김', rr);
    }
    ({ M, st } = mk({ putFail: true }));
    r = await MI.plan(M, 'c120', 4104, { url: 'https://shop-phinf.pstatic.net/nv.jpg' }); ok(!r.ok && r.put_error && st.hos.length === 0 && !(st.cfg.mall_image_prev.c120 || []).length, '카페24 거절 = 실패 카드 · 인수인계 없음 · 되돌리기 기록 뺌', r);
    {   // 러너 응답 없음 = 아직 안 집힌 내 요청 줄을 지움
        const x = mk(); let deleted = null; x.M.c24 = async () => { throw new Error('카페24 러너 응답 없음(2분 30초)'); }; x.M.pool = { query: async (sql, p) => { deleted = p; return { rowCount: 1 }; } };
        let msg = ''; await MI.show(x.M, 'c120').catch(e => { msg = e.message; });
        ok(/요청 줄을 지웠어요/.test(msg) && deleted && deleted[0] === 'cafe24_product_request' && /^mi/.test(deleted[1]), '러너 응답 없음 = 내 요청 줄 지움 · 글로 알림', msg);
    }
    ({ M, st } = mk({ now: Date.parse('2026-12-01T23:30:00Z') }));   // 수요일 08:30 KST(#1345)
    r = await MI.plan(M, 'c120', 4105, { url: 'https://shop-phinf.pstatic.net/nv.jpg' }); ok(r.stopped && /08:00~09:00/.test(r.why) && st.puts.length === 0 && !st.cfg.mall_image_prev, '08:00~09:00 = 멈춤 · 보관도 안 함', r);
    console.log(`\n결과 ${pass}/${pass + fail}` + (fail ? ` — 실패 ${fail}` : ''));
    process.exitCode = fail ? 1 : 0;
})().catch(e => { console.error(e); process.exitCode = 1; });
