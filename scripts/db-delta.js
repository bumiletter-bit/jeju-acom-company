// #1442 배포 백업 「줄 지문 덧붙이기」 — db-backup.js 가 BACKUP_DELTA=1(배포 때 deploy.js 가 켬)일 때만 씀 · 매일·매주·손 백업은 늘 통째(종전)
// 대표 12/13 「있는 파일에 추가만 올라가서 빨리」 · 총괄 확정 = 「새 줄만」은 버림(큰 표 전부 UPDATE·DELETE 가 있어 복원값이 틀림)
//
// 구도(표마다 · 기본키가 정수 칸 id 하나인 큰 표만 · 아니면 통째)
//   · 지문 = DB 안에서 줄마다 md5(ROW(칸들)::text) 만 받음(bytea 칸은 md5(칸) 으로 바꿔 넣음 = 그림 바이트를 글로 풀지 않음) → id·md5 목록(gzip) 파일
//   · 바탕 = 그 표 통째 INSERT 파일 · 덧붙임 = 지난 지문과 비교해 「지워진 id + 바뀐 id 를 DELETE」 → 「바뀐 줄 + 새 줄 INSERT」
//     = UPDATE · DELETE · 보관 정리(data=NULL) · 늦은 커밋(앞번호 id 가 나중에 보임) · 새 줄이 모두 그대로 맞음
//   · 본 백업 파일(backup_<버전>_<날짜>.sql)에는 그 표 자리에 「표지 문장」만:
//       SELECT '📎덧붙임', '<표>', 'delta/<표>/<파일>', '<sha256>', <줄 수> FROM akkome_delta_restore_required;
//     → db-restore.js(#1442 뒤)가 이 문장을 보내지 않고 그 파일을 그 자리에서 실행 · 옛 db-restore.js 는 없는 표 오류로 전부 롤백(조용히 빈 표로 복원되지 않음)
//   · 같은 스냅샷(REPEATABLE READ) 안에서 읽음 = 다른 표와 같은 순간
// 안전장치
//   · 지문·바탕·덧붙임 파일이 없거나 sha256 이 다름 · 칸 목록이 바뀜 · 덧붙임이 MAX_ADDS(20)번 넘음 · 지문 줄 수 ≠ 표 줄 수 → 그 표는 새 바탕(통째)
//   · 부분 백업(BACKUP_TABLES)이면 db-backup.js 가 이 모듈을 안 씀
//   · 상태(delta/state.json)는 본 백업이 끝까지 된 뒤에만 바뀜 · 실패하면 이번에 만든 파일을 지움
//   · 정리 = 남아 있는 본 백업(.sql)의 짝 파일(<본 백업>.delta.json)이나 지금 상태가 가리키지 않는 base_·add_·fp_ 파일만 지움
// 끄기 = BACKUP_DELTA=0 npm run deploy · 시험용 env = BACKUP_DELTA_TABLES=표1,표2 · BACKUP_DELTA_MAX_ADDS=n
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const zlib = require('zlib');

const DEFAULT_TABLES = ['sms_images', 'report_files', 'lms_guide_log', 'coupang_item_backups', 'kakao_notify_log',
    'pending_orders', 'naver_product_backups', 'tax_invoices'];   // 12/13 922 백업 기준 큰 표(합 약 720MB / 862MB) · delivery_status 는 기본키가 tracking(글)이라 뺌(통째)
// 12/13 실DB 읽기 1회 실측 = 위 8표 지문 받기 합 약 55초(lms·kakao 각 11초 · sms_images 6초 · report_files 5초) · 지문 합 약 4.8MB(압축 전)
const HEAD = '-- 제주아꼼이네 DB 덧붙임';
const MARK_TABLE = 'akkome_delta_restore_required';
const INT_TYPES = new Set(['smallint', 'integer', 'bigint']);
const FILE_RE = /^(base|add|fp)_[\w.\-]+\.(sql|txt\.gz)$/;

function sha256File(p) {
    const h = crypto.createHash('sha256'); const fd = fs.openSync(p, 'r'); const buf = Buffer.allocUnsafe(1 << 20); let n;
    try { while ((n = fs.readSync(fd, buf, 0, buf.length, null)) > 0) h.update(buf.subarray(0, n)); } finally { fs.closeSync(fd); }
    return h.digest('hex');
}
const q = s => '"' + String(s).replace(/"/g, '""') + '"';
const markLine = (table, rel, sha, rows) => `SELECT '📎덧붙임', '${table}', '${rel}', '${sha}', ${Number(rows) || 0} FROM ${MARK_TABLE};`;
// 표지 문장 읽기(restore 쪽) — 앞 공백·줄 머리 -- 주석은 건너뜀 · 아니면 null
const MARK_RE = /^SELECT '📎덧붙임', '([\w]+)', '(delta\/[\w]+\/[\w.\-]+\.sql)', '([0-9a-f]{64})', (\d+) FROM akkome_delta_restore_required;\s*$/;
function parseMark(buf) {
    if (!buf || buf.length > 4096) return null;
    const s = Buffer.isBuffer(buf) ? buf.toString('utf8') : String(buf);
    const body = s.replace(/^(?:\s*--[^\n]*\n)*\s*/, '');
    const m = MARK_RE.exec(body);
    return m ? { table: m[1], rel: m[2], sha: m[3], rows: Number(m[4]) } : null;
}

function readFp(p) {   // gzip 「id\tmd5」 줄 → Map
    const txt = zlib.gunzipSync(fs.readFileSync(p)).toString('utf8');
    const lines = txt.split('\n'); const head = lines.shift() || '';
    if (!head.startsWith('#fp ')) throw new Error('지문 파일 머리가 아님');
    const m = new Map();
    for (const l of lines) { if (!l) continue; const i = l.indexOf('\t'); m.set(l.slice(0, i), l.slice(i + 1)); }
    return m;
}

function open(backupDir, { stamp, version, log = console.log } = {}) {
    const root = path.join(backupDir, 'delta');
    const statePath = path.join(root, 'state.json');
    let state = { v: 1, tables: {} };
    try { const s = JSON.parse(fs.readFileSync(statePath, 'utf8')); if (s && s.tables) state = s; } catch (_) { /* 없음·깨짐 = 전부 새 바탕 */ }
    const next = { v: 1, tables: { ...state.tables } };
    const created = [], used = new Set(), report = [];
    const maxAdds = Math.max(1, parseInt(process.env.BACKUP_DELTA_MAX_ADDS, 10) || 20);
    const list = String(process.env.BACKUP_DELTA_TABLES || '').split(',').map(s => s.trim()).filter(Boolean);
    const tables = new Set(list.length ? list : DEFAULT_TABLES);
    const relOf = p => path.relative(backupDir, p).split(path.sep).join('/');
    const newFile = (table, kind, ext) => {
        const dir = path.join(root, table); fs.mkdirSync(dir, { recursive: true });
        let p, i = 0; do { p = path.join(dir, `${kind}_${stamp}${i ? '_' + i : ''}.${ext}`); i++; } while (fs.existsSync(p));
        created.push(p); return p;
    };

    // 쓸 수 있는 이전 사슬인가 — 아니면 까닭 글
    function chainProblem(st, sig) {
        if (!st) return '처음';
        if (st.cols !== sig) return '칸 목록이 바뀜';
        if (!Array.isArray(st.chain) || !st.chain.length || st.chain[0].kind !== 'base') return '사슬 기록이 이상함';
        if (st.chain.length - 1 >= maxAdds) return `덧붙임 ${st.chain.length - 1}번 = 새 바탕`;
        for (const f of [...st.chain, st.fp]) {
            if (!f || !f.file) return '파일 기록 없음';
            const p = path.join(backupDir, f.file);
            if (!fs.existsSync(p)) return `파일 없음(${f.file})`;
            if (sha256File(p) !== f.sha) return `sha256 다름(${f.file})`;
        }
        return '';
    }

    // H = db-backup.js 의 도우미 { streamTable, streamIds, insertWriter } · tl = 본 파일(표 임시)에 한 줄
    async function dumpTable({ client, table, cols, total, tl, H }) {
        const { rows: pk } = await client.query(`
            SELECT a.attname AS name, format_type(a.atttypid, NULL) AS type FROM pg_index i
            JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = ANY(i.indkey)
            WHERE i.indrelid = to_regclass($1) AND i.indisprimary`, [`public.${q(table)}`]);
        if (pk.length !== 1 || pk[0].name !== 'id' || !INT_TYPES.has(pk[0].type) || !cols.some(c => c.column_name === 'id')) {
            report.push({ table, mode: 'full', why: '기본키가 정수 id 하나가 아님' });
            return null;   // 통째(종전 길)
        }
        const sig = cols.map(c => `${c.column_name}:${c.data_type}`).join(',');
        const prev = state.tables[table];
        const why = chainProblem(prev, sig);
        // 지문
        const expr = cols.map(c => c.data_type === 'bytea' ? `md5(${q(c.column_name)})` : q(c.column_name)).join(', ');
        // 지문만 글 꼴 설정을 고정(세션 시간대·날짜 꼴이 바뀌어도 「다 바뀜」으로 보이지 않게 · 워커1 점검 12/13) → 끝나면 되돌림(통째·바탕 출력은 종전 세션 설정 그대로)
        const { rows: [was] } = await client.query(`SELECT current_setting('TimeZone') AS tz, current_setting('DateStyle') AS ds, current_setting('IntervalStyle') AS iv, current_setting('extra_float_digits') AS fd`);
        await client.query(`SET LOCAL TimeZone = 'UTC'`); await client.query(`SET LOCAL DateStyle = 'ISO, YMD'`); await client.query(`SET LOCAL IntervalStyle = 'postgres'`); await client.query(`SET LOCAL extra_float_digits = 1`);
        const fpLines = [`#fp ${table} ${stamp}`]; const now = new Map();
        try {
            await client.query(`DECLARE dfp NO SCROLL CURSOR FOR SELECT ${q('id')}::text AS id, md5(ROW(${expr}, NULL)::text) AS h FROM ${q(table)} ORDER BY ${q('id')}`);
            for (;;) { const { rows } = await client.query('FETCH 5000 FROM dfp'); if (!rows.length) break; for (const r of rows) { now.set(r.id, r.h); fpLines.push(r.id + '\t' + r.h); } }
            await client.query('CLOSE dfp');
        } finally {
            for (const [k, v] of [['TimeZone', was.tz], ['DateStyle', was.ds], ['IntervalStyle', was.iv], ['extra_float_digits', was.fd]]) await client.query(`SELECT set_config($1, $2, true)`, [k, v]).catch(() => { /* 실패한 트랜잭션 = ROLLBACK TO SAVEPOINT 가 SET LOCAL 도 되돌림 */ });
        }
        if (now.size !== total) throw new Error(`지문 줄 ${now.size} ≠ 셈 ${total}`);
        const fpPath = newFile(table, 'fp', 'txt.gz');
        fs.writeFileSync(fpPath, zlib.gzipSync(fpLines.join('\n') + '\n'));
        const fpRec = { file: relOf(fpPath), sha: sha256File(fpPath), bytes: fs.statSync(fpPath).size };

        let old = null, oldWhy = why;
        if (!why) { try { old = readFp(path.join(backupDir, prev.fp.file)); } catch (e) { oldWhy = '지문 파일 못 읽음'; } }
        let chain, info;
        if (!old) {   // 새 바탕(통째)
            const p = newFile(table, 'base', 'sql');
            const fd = fs.openSync(p, 'w');
            try {
                fs.writeSync(fd, `${HEAD} ${table} 바탕 · ${version} · ${stamp} · ${total}건`, null, 'utf8');
                const w = H.insertWriter(table, cols, s => fs.writeSync(fd, '\n' + s, null, 'utf8'), s => fs.writeSync(fd, s, null, 'utf8'));
                await H.streamTable(client, table, cols, total, r => w.emit(r));
                const n = w.end(); fs.writeSync(fd, '\n', null, 'utf8');
                if (n !== total) throw new Error(`바탕 줄 ${n} ≠ 셈 ${total}`);
            } finally { fs.closeSync(fd); }
            chain = [{ kind: 'base', file: relOf(p), sha: sha256File(p), rows: total, bytes: fs.statSync(p).size }];
            info = { mode: 'base', why: oldWhy, bytes: chain[0].bytes };
        } else {
            const gone = [], changed = [], added = [];
            for (const [id, h] of old) { const h2 = now.get(id); if (h2 === undefined) gone.push(id); else if (h2 !== h) changed.push(id); }
            for (const id of now.keys()) if (!old.has(id)) added.push(id);
            chain = prev.chain.slice();
            info = { mode: 'same', gone: gone.length, changed: changed.length, added: added.length, bytes: 0 };
            if (gone.length || changed.length || added.length) {
                const num = (a, b) => (BigInt(a) < BigInt(b) ? -1 : BigInt(a) > BigInt(b) ? 1 : 0);
                const del = [...gone, ...changed].sort(num), put = [...changed, ...added].sort(num);
                const p = newFile(table, 'add', 'sql');
                const fd = fs.openSync(p, 'w');
                try {
                    fs.writeSync(fd, `${HEAD} ${table} 덧붙임 · ${version} · ${stamp} · 지움 ${gone.length} · 바뀜 ${changed.length} · 새 ${added.length}`, null, 'utf8');
                    for (let i = 0; i < del.length; i += 1000) fs.writeSync(fd, `\nDELETE FROM ${q(table)} WHERE ${q('id')} IN (${del.slice(i, i + 1000).join(', ')});`, null, 'utf8');
                    const w = H.insertWriter(table, cols, s => fs.writeSync(fd, '\n' + s, null, 'utf8'), s => fs.writeSync(fd, s, null, 'utf8'));
                    if (put.length) await H.streamIds(client, table, cols, put, r => w.emit(r));
                    const n = w.end(); fs.writeSync(fd, '\n', null, 'utf8');
                    if (n !== put.length) throw new Error(`덧붙임 줄 ${n} ≠ ${put.length}`);
                } finally { fs.closeSync(fd); }
                const rec = { kind: 'add', file: relOf(p), sha: sha256File(p), rows: put.length, dels: del.length, bytes: fs.statSync(p).size };
                chain.push(rec); info.mode = 'add'; info.bytes = rec.bytes;
            }
        }
        for (const f of chain) { tl(markLine(table, f.file, f.sha, f.rows)); used.add(f.file); }
        used.add(fpRec.file);
        next.tables[table] = { pk: 'id', cols: sig, rows: total, chain, fp: fpRec, made: stamp };
        info.fpBytes = fpRec.bytes; info.adds = chain.length - 1;
        report.push({ table, ...info });
        return { n: total, info };
    }

    // 본 백업이 끝까지 됐을 때 — 상태 저장 · 짝 파일 · 정리
    function commit(mainFile) {
        fs.mkdirSync(root, { recursive: true });
        fs.writeFileSync(mainFile + '.delta.json', JSON.stringify({ v: 1, files: [...used].sort() }, null, 1));
        fs.writeFileSync(statePath + '.tmp', JSON.stringify(next, null, 1)); fs.renameSync(statePath + '.tmp', statePath);
        return prune(backupDir, next);
    }
    function rollback() { for (const p of created) { try { fs.unlinkSync(p); } catch (_) { /* 없음 */ } } }
    return { wants: t => tables.has(t), dumpTable, commit, rollback, report };
}

// 아무도 안 가리키는 사슬 파일 지움 — 가리킴 = 지금 상태 + 「.sql 이 남아 있는」 짝 파일들 · 짝 .sql 이 없어진 짝 파일도 지움
function prune(backupDir, state) {
    const root = path.join(backupDir, 'delta');
    const keep = new Set(); const gone = [];
    for (const t of Object.values((state && state.tables) || {})) { for (const f of t.chain || []) keep.add(f.file); if (t.fp) keep.add(t.fp.file); }
    for (const f of fs.readdirSync(backupDir)) {
        if (!f.endsWith('.sql.delta.json')) continue;
        const main = path.join(backupDir, f.slice(0, -'.delta.json'.length));
        if (!fs.existsSync(main)) { try { fs.unlinkSync(path.join(backupDir, f)); } catch (_) { /* 다음에 */ } continue; }
        try { for (const x of JSON.parse(fs.readFileSync(path.join(backupDir, f), 'utf8')).files || []) keep.add(x); } catch (_) { return { gone, skipped: '짝 파일 못 읽음 — 이번엔 안 지움' }; }
    }
    if (!fs.existsSync(root)) return { gone };
    for (const t of fs.readdirSync(root, { withFileTypes: true })) {
        if (!t.isDirectory()) continue;
        for (const f of fs.readdirSync(path.join(root, t.name))) {
            if (!FILE_RE.test(f)) continue;
            const rel = `delta/${t.name}/${f}`;
            if (!keep.has(rel)) { try { fs.unlinkSync(path.join(root, t.name, f)); gone.push(rel); } catch (_) { /* 다음에 */ } }
        }
    }
    return { gone };
}

module.exports = { open, prune, parseMark, markLine, sha256File, readFp, HEAD, MARK_TABLE, DEFAULT_TABLES };
