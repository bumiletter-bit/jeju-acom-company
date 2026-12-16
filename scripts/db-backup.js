// DB 백업 스크립트 (0단계) — pg_dump 없이 pg 라이브러리로 전체 데이터 덤프
// 사용법: node scripts/db-backup.js [버전]   (버전 생략 시 version.js의 VERSION 사용)
// 출력: {백업폴더}/backup_{버전}_{YYYYMMDD}.sql
// 백업폴더: 기본 = 리포 밖 OneDrive "제주아꼼이네_DB백업" (환경변수 BACKUP_DIR로 변경 가능)
// 복원은 scripts/db-restore.js 참조. 스키마는 server.js initDB(CREATE TABLE IF NOT EXISTS)가 관리하므로
// 이 백업은 "데이터 전체"를 담는다 (TRUNCATE 후 INSERT + 시퀀스 복구).
// #1442 BACKUP_DELTA=1(배포 때만 deploy.js 가 켬) = 큰 표는 delta/ 의 바탕·덧붙임 파일로(scripts/db-delta.js) · 그 밖(매일·매주·손 백업)은 종전 통째 그대로(출력 바이트 같음)
// #1291 json·jsonb·배열 칸은 PG 원문 글자 그대로 · 생성 칸은 뺌 → 출력 바이트가 6618f4e 판과 그 칸에서만 다르다(나머지 칸·표는 같음)
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
const fs = require('fs');
const path = require('path');
const { Pool, types } = require('pg');

// 날짜/시각 타입은 문자열 그대로 받아 원본 보존(전역 pg.types · 이 스크립트는 단독 프로세스라 다른 코드에 안 샘)
[1082, 1114, 1184].forEach(oid => types.setTypeParser(oid, v => v));
// #1291 json·jsonb·배열(text[] 등)도 PG 가 주는 원문 글자 그대로 받는다 → '…' 로 감싸 적으면 복원 때 그 타입으로 정확히 읽힘
//   종전 = JS 값으로 풀어 다시 적음 → jsonb 안 숫자·문자열이 날것(5 · abc)으로 나가 복원 실패 · 문자열 "5" 는 숫자로 바뀜 · 배열은 JSON 꼴 '["a"]' 로 나가 복원 실패
//   범위 = 백업에 쓰는 이 연결(client.setTypeParser) 하나뿐 · 전역 pg.types 는 안 건드림 · 배열 타입 번호는 연결 뒤 pg_type 에서 읽음
const RAW_OIDS = [114, 3802];   // json · jsonb
const rawText = v => v;

const dbConfig = { connectionString: process.env.DATABASE_URL };
if (process.env.DATABASE_URL && !process.env.DATABASE_URL.includes('localhost')) {
    dbConfig.ssl = { rejectUnauthorized: false };
}

function sqlLiteral(val) {
    if (val === null || val === undefined) return 'NULL';
    if (typeof val === 'number') return Number.isFinite(val) ? String(val) : 'NULL';
    if (typeof val === 'boolean') return val ? 'TRUE' : 'FALSE';
    if (Buffer.isBuffer(val)) return `'\\x${val.toString('hex')}'`;
    if (typeof val === 'object') return `'${JSON.stringify(val).replace(/'/g, "''")}'`;
    return `'${String(val).replace(/'/g, "''")}'`;
}

// #830 덤프 전체를 한 문자열로 만들지 않는다 — 10/22 부터 「Invalid string length」(DB 418MB · bytea hex 2배 → V8 문자열 상한 넘음).
//   · 한 스냅샷(REPEATABLE READ READ ONLY 트랜잭션) 안에서 표마다 서버 커서로 FETCH_N 행씩 읽어 파일에 바로 흘려 쓴다
//   · 표 하나를 먼저 임시 파일에 다 쓴 뒤 본 파일에 붙인다 → 중간에 실패한 표는 반쪽 SQL 없이 「-- ⚠️ 실패」 한 줄만 남기고 다음 표로(끝에 실패 표 이름 · 종료 코드 1)
//   · 출력 바이트는 종전(lines.join('\n'))과 같다 — 줄 사이 \n · 마지막 줄 뒤엔 없음 · INSERT 500행 묶음 · 행 사이 ',\n'
//   · 시험용 env BACKUP_TABLES=표1,표2(그 표만 · 비우면 전체) — 🔴 부분 백업은 첫 줄에 「복원 금지」 표시(TRUNCATE CASCADE 가 다른 표까지 비움)
//   · Ctrl+C(SIGINT) = 임시 파일(.table.tmp · .part) 지우고 종료 130
const FETCH_N = 50;          // 한 번에 읽는 행 수(큰 bytea 줄이 많아도 메모리 작게)
const INSERT_ROWS = 500;     // INSERT 한 문장 행 수(종전과 같게)
// #1287 배포 백업 중 실DB(0.1c-256mb)가 crash recovery 로 떨어지고(11/23~11/24 3회) 처리 안 된 'error' 로 node 가 죽던 것
//   ⓐ pool·client 'error' 수신 → 연결이 끊기면 그 자리에서 멈춤(다음 표로 넘어가며 실DB 를 더 찌르지 않음) · 반쪽 파일 지움 · 종료 1
//   ⓑ 큰 값 칸(아래 WIDE_TYPES)이 있고 toast 가 WIDE_TOAST_MIN 넘는 표만 「크기 먼저」: ctid·pg_column_size(저장 크기 · toast 안 풂)만 먼저 읽고
//      BIG_ROW 넘는 줄은 FETCH 1 + BIG_PAUSE_MS 쉼 · 나머지는 FETCH_N 묶음 · 표 이름을 박지 않음(표가 늘어도 저절로)
//   ⓒ 출력 바이트는 종전과 같다(쓰는 길 무변경 · 읽는 묶음만 바뀜) → db-restore.js 무접촉
const WIDE_TYPES = ['bytea', 'json', 'jsonb', 'text'];   // 큰 값이 들 수 있는 칸 종류
const WIDE_TOAST_MIN = 1 << 20;   // 이 표의 toast 크기(pg_class 통계)가 이보다 작으면 종전 길(큰 줄이 있을 수 없음)
const BIG_ROW = 1 << 20;          // 줄의 큰 칸 저장 크기 합이 이보다 크면 한 줄씩
const BIG_PAUSE_MS = 150;         // 큰 줄 하나 읽은 뒤 쉼(실DB 메모리·입출력이 숨 돌리게)
const LOST_CODES = new Set(['57P01', '57P02', '57P03', '08000', '08001', '08003', '08004', '08006']);
const isConnLost = e => !!e && (LOST_CODES.has(e.code) || /^(ECONNRESET|ECONNREFUSED|EPIPE|ETIMEDOUT)$/.test(String(e.code || '')) || /Connection terminated|connection error|not queryable|ECONNRESET|ECONNREFUSED|EPIPE|ETIMEDOUT|not yet accepting|terminating connection|server closed the connection|recovery mode/i.test(String(e.message || e)));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const LOST_HINT = '실DB 연결 끊김 — 백업 멈춤(반쪽 파일 지움) · 바로 다시 돌리지 말고 3분 뒤에';
function openOut(file) {
    const fd = fs.openSync(file, 'w'); let first = true;
    return {
        fd,
        line(str) { fs.writeSync(fd, (first ? '' : '\n') + str, null, 'utf8'); first = false; },   // 종전 lines.push 와 같은 자리
        raw(str) { fs.writeSync(fd, str, null, 'utf8'); },   // 같은 줄 이어 쓰기
        close() { fs.closeSync(fd); },
    };
}
function appendFile(dstFd, srcPath) {
    const src = fs.openSync(srcPath, 'r'); const buf = Buffer.allocUnsafe(1 << 20); let n;
    try { while ((n = fs.readSync(src, buf, 0, buf.length, null)) > 0) fs.writeSync(dstFd, buf, 0, n); } finally { fs.closeSync(src); }
}

// #1442 표 읽기·INSERT 쓰기를 함수로 뺌(덧붙임 모듈 db-delta.js 도 같은 것으로 씀) · 쓰는 바이트는 종전과 같음
// INSERT 쓰개 — tl = 새 줄로 · tr = 같은 줄 이어 · end() = 끝 ; 붙이고 줄 수
function insertWriter(table_name, cols, tl, tr) {
    const colNames = cols.map(c => `"${c.column_name}"`).join(', ');
    let n = 0;
    return {
        emit(r) {
            const v = `(${cols.map(c => sqlLiteral(r[c.column_name])).join(', ')})`;
            if (n % INSERT_ROWS === 0) { if (n) tr(';'); tl(`INSERT INTO "${table_name}" (${colNames}) VALUES\n` + v); }
            else tr(',\n' + v);
            n++;
        },
        end() { if (n) tr(';'); return n; },
    };
}
// 표 통째 읽기(서버 커서 · 큰 줄은 「크기 먼저」 #1287) — 줄마다 onRow
async function streamTable(client, table_name, cols, total, onRow) {
    const wide = cols.filter(c => WIDE_TYPES.includes(c.data_type));
    const toast = wide.length && total ? Number((await client.query(
        `SELECT COALESCE(pg_relation_size(NULLIF(reltoastrelid, 0)), 0)::bigint AS t FROM pg_class WHERE oid = to_regclass($1)`,
        [`public."${table_name.replace(/"/g, '""')}"`])).rows[0]?.t || 0) : 0;
    if (toast >= WIDE_TOAST_MIN) {
        // #1287 「크기 먼저」 — 저장 크기만 먼저(toast 를 풀지 않음) → 큰 줄은 한 줄씩 + 쉼
        const szExpr = wide.map(c => `COALESCE(pg_column_size("${c.column_name}"), 0)`).join(' + ');
        await client.query(`DECLARE bz NO SCROLL CURSOR FOR SELECT ctid::text AS t, (${szExpr})::bigint AS z FROM "${table_name}"`);
        const plan = [];
        for (;;) { const { rows } = await client.query('FETCH 1000 FROM bz'); if (!rows.length) break; for (const r of rows) plan.push([r.t, Number(r.z)]); }
        await client.query('CLOSE bz');
        if (plan.length !== total) throw new Error(`크기 줄 ${plan.length} ≠ 셈 ${total}`);
        await client.query(`DECLARE bk NO SCROLL CURSOR FOR SELECT ctid::text AS "__bk1287_ctid", * FROM "${table_name}"`);
        let big = 0;
        for (let i = 0; i < plan.length;) {
            let k = 1;
            const isBig = plan[i][1] > BIG_ROW;
            if (!isBig) while (k < FETCH_N && i + k < plan.length && plan[i + k][1] <= BIG_ROW) k++;
            const { rows } = await client.query(`FETCH ${k} FROM bk`);
            if (rows.length !== k) throw new Error(`묶음 줄 ${rows.length} ≠ ${k}`);
            rows.forEach((r, j) => { if (r.__bk1287_ctid !== plan[i + j][0]) throw new Error('크기 먼저 · 줄 순서 어긋남'); onRow(r); });
            i += k;
            if (isBig) { big++; await sleep(BIG_PAUSE_MS); }
        }
        if ((await client.query('FETCH 1 FROM bk')).rows.length) throw new Error('크기 먼저 · 남은 줄 있음');
        if (big) console.log(`  🐢 ${table_name}: 큰 줄 ${big}개 한 줄씩`);
    } else {
        await client.query(`DECLARE bk NO SCROLL CURSOR FOR SELECT * FROM "${table_name}"`);
        for (;;) {
            const { rows } = await client.query(`FETCH ${FETCH_N} FROM bk`);
            if (!rows.length) break;
            for (const r of rows) onRow(r);
        }
    }
    await client.query('CLOSE bk');
}
// #1442 id 목록의 줄만 읽기(덧붙임) — id 순 · 큰 칸 저장 크기를 먼저 보고 BIG_ROW 넘는 줄은 한 줄씩 + 쉼 · 묶음은 FETCH_N 줄·약 8MB 까지
async function streamIds(client, table_name, cols, ids, onRow) {
    const wide = cols.filter(c => WIDE_TYPES.includes(c.data_type));
    const szExpr = wide.length ? wide.map(c => `COALESCE(pg_column_size("${c.column_name}"), 0)`).join(' + ') : '0';
    const groups = [];
    for (let i = 0; i < ids.length; i += 1000) {
        const part = ids.slice(i, i + 1000);
        const { rows } = await client.query(`SELECT "id"::text AS id, (${szExpr})::bigint AS z FROM "${table_name}" WHERE "id" = ANY($1::bigint[]) ORDER BY "id"`, [part]);
        if (rows.length !== part.length) throw new Error(`덧붙임 크기 줄 ${rows.length} ≠ ${part.length}`);
        let g = [], gz = 0;
        for (const r of rows) {
            const z = Number(r.z);
            if (z > BIG_ROW) { if (g.length) groups.push(g); groups.push([r.id]); g = []; gz = 0; continue; }
            if (g.length >= FETCH_N || gz + z > (8 << 20)) { groups.push(g); g = []; gz = 0; }
            g.push(r.id); gz += z;
        }
        if (g.length) groups.push(g);
    }
    let seen = 0;
    for (const g of groups) {
        const { rows } = await client.query(`SELECT * FROM "${table_name}" WHERE "id" = ANY($1::bigint[]) ORDER BY "id"`, [g]);
        if (rows.length !== g.length) throw new Error(`덧붙임 줄 ${rows.length} ≠ ${g.length}`);
        for (const r of rows) onRow(r);
        seen += rows.length;
        if (g.length === 1 && wide.length) await sleep(BIG_PAUSE_MS);
    }
    if (seen !== ids.length) throw new Error(`덧붙임 읽은 줄 ${seen} ≠ ${ids.length}`);
}

async function main() {
    if (!process.env.DATABASE_URL) {
        console.error('❌ DATABASE_URL이 설정되지 않았습니다 (.env 확인)');
        process.exit(1);
    }
    const version = process.argv[2] || require('../version.js').VERSION;
    const today = new Date();
    const ymd = `${today.getFullYear()}${String(today.getMonth() + 1).padStart(2, '0')}${String(today.getDate()).padStart(2, '0')}`;
    const nasEnv = require('./nas/nas-env.js');   // #1334-H 나스 컨테이너 안이면 ~/db-backup(노트북은 종전 자리)
    const backupDir = process.env.BACKUP_DIR || (nasEnv.isNas() ? nasEnv.nasBackupDir() : path.join(__dirname, '..', '..', '제주아꼼이네_DB백업'));
    fs.mkdirSync(backupDir, { recursive: true });
    const outFile = path.join(backupDir, `backup_${version}_${ymd}.sql`);
    const tmpFile = outFile + '.table.tmp';
    const only = String(process.env.BACKUP_TABLES || '').split(',').map(x => x.trim()).filter(Boolean);
    // #1442 배포 백업(BACKUP_DELTA=1 · deploy.js 가 켬)만 큰 표 덧붙임 · 부분 백업이면 끔 · 매일·매주·손 백업은 통째(종전)
    const stamp = `${version}_${ymd}_${String(today.getHours()).padStart(2, '0')}${String(today.getMinutes()).padStart(2, '0')}${String(today.getSeconds()).padStart(2, '0')}`;
    const dctx = process.env.BACKUP_DELTA === '1' && !only.length ? require('./db-delta.js').open(backupDir, { stamp, version }) : null;

    const pool = new Pool(dbConfig);
    let lost = null;   // #1287 끊긴 연결의 첫 오류
    const onLost = e => { if (!lost) { lost = e || new Error('연결 끊김'); console.error(`\n❌ ${LOST_HINT} — ${String(lost && lost.message || lost).slice(0, 200)}`); } };
    pool.on('error', onLost);
    const client = await pool.connect();
    client.on('error', onLost);
    {   // #1291 이 연결에만 원문 글자 파서(json · jsonb · 모든 배열 타입)
        const { rows: arr } = await client.query(`SELECT oid::int AS oid FROM pg_type WHERE typcategory = 'A'`);
        for (const oid of [...RAW_OIDS, ...arr.map(r => r.oid)]) client.setTypeParser(oid, 'text', rawText);
    }
    const out = openOut(outFile + '.part');   // 다 끝나면 이름을 바꾼다(반쪽 파일이 백업처럼 보이지 않게)
    const failed = [];
    let ok = false;
    const cleanup = () => { for (const p of [tmpFile, outFile + '.part']) { try { fs.unlinkSync(p); } catch (_) { /* 없음 */ } } };
    process.on('SIGINT', () => { try { out.close(); } catch (_) { /* 이미 닫힘 */ } cleanup(); if (dctx) dctx.rollback(); console.error('\n❌ 백업 중단(Ctrl+C) — 임시 파일 지움'); process.exit(130); });
    if (only.length) out.line(`-- ⚠️ 부분 백업(BACKUP_TABLES=${only.join(',')}) · 복원 금지(TRUNCATE CASCADE 가 다른 표까지 비움)`);
    out.line(`-- 제주아꼼이네 DB 백업`);
    out.line(`-- 버전: ${version} / 생성: ${today.toISOString()}`);
    out.line(`-- 복원: node scripts/db-restore.js "${path.basename(outFile)}"`);
    out.line(`-- 주의: 복원 시 기존 데이터를 TRUNCATE 후 덮어씀 (트랜잭션으로 실행됨)`);
    if (dctx) out.line(`-- 덧붙임 형식(#1442): 큰 표는 같은 폴더 delta/ 의 바탕·덧붙임 파일을 「📎덧붙임」 줄 자리에서 실행 · db-restore.js #1442 뒤 판으로만 복원`);
    out.line('');

    try {
        await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');   // 모든 표 = 같은 순간 · 쓰기 0
        await client.query('SET LOCAL synchronize_seqscans = off');   // #1287 「크기 먼저」 두 번 읽기가 같은 줄 순서로(표 첫 블록부터)
        let { rows: tables } = await client.query(`
            SELECT table_name FROM information_schema.tables
            WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
            ORDER BY table_name`);
        if (only.length) tables = tables.filter(t => only.includes(t.table_name));
        tables = tables.filter(t => t.table_name !== 'owner_pages');   // #1454 대표만 보는 화면 저장소 = 백업에 안 담음(나스가 다시 밀어 넣는 자료 · 백업 파일이 직원 공유폴더에도 놓이므로) · 표는 서버가 처음 쓸 때 다시 만듦
        if (tables.length === 0) throw new Error('public 스키마에 테이블이 없습니다');

        let totalRows = 0;
        // FK 충돌 방지: 전체 테이블을 한 번에 TRUNCATE (CASCADE)
        const tableList = tables.map(t => `"${t.table_name}"`).join(', ');
        out.line(`TRUNCATE TABLE ${tableList} RESTART IDENTITY CASCADE;`);
        out.line('');

        for (const { table_name } of tables) {
            const t = { fd: fs.openSync(tmpFile, 'w') };
            const tl = (str) => fs.writeSync(t.fd, '\n' + str, null, 'utf8');   // 표 안의 줄은 늘 앞 줄 뒤에 온다
            const tr = (str) => fs.writeSync(t.fd, str, null, 'utf8');
            let n = 0, closed = false;
            try {
                await client.query('SAVEPOINT tb');
                const { rows: cols } = await client.query(`
                    SELECT column_name, column_default, data_type FROM information_schema.columns
                    WHERE table_schema = 'public' AND table_name = $1
                      AND is_generated <> 'ALWAYS'   -- #1291 생성 칸(GENERATED ALWAYS AS … STORED)은 빼고 적음 → 복원 때 PG 가 다시 계산(넣으면 「cannot insert a non-DEFAULT value」)
                    ORDER BY ordinal_position`, [table_name]);
                const total = Number((await client.query(`SELECT count(*)::bigint AS n FROM "${table_name}"`)).rows[0].n);
                tl(`-- ${table_name} (${total}건)`);
                // #1442 배포 백업이면 큰 표는 덧붙임(db-delta.js) — null 이면 종전 통째
                const d = dctx && dctx.wants(table_name) ? await dctx.dumpTable({ client, table: table_name, cols, total, tl, H: { streamTable, streamIds, insertWriter } }) : null;
                if (d) {
                    n = d.n;
                    const i = d.info;
                    console.log(`  📎 ${table_name}: ${i.mode === 'base' ? `새 바탕(${i.why})` : i.mode === 'add' ? `덧붙임 지움 ${i.gone}·바뀜 ${i.changed}·새 ${i.added}` : '바뀐 줄 없음'} · ${Math.round((i.bytes || 0) / 1024)}KB · 지문 ${Math.round(i.fpBytes / 1024)}KB`);
                } else {
                    const w = insertWriter(table_name, cols, tl, tr);
                    await streamTable(client, table_name, cols, total, r => w.emit(r));
                    n = w.end();
                }
                if (n !== total) throw new Error(`읽은 행 ${n} ≠ 셈 ${total}`);
                // serial/identity 시퀀스 복구
                for (const c of cols) {
                    if (c.column_default && c.column_default.includes('nextval')) {
                        tl(`SELECT setval(pg_get_serial_sequence('"${table_name}"', '${c.column_name}'), COALESCE((SELECT MAX("${c.column_name}") FROM "${table_name}"), 0) + 1, false);`);
                    }
                }
                tl('');
                await client.query('RELEASE SAVEPOINT tb');
                fs.closeSync(t.fd); closed = true;
                appendFile(out.fd, tmpFile);
                totalRows += n;
                console.log(`  📦 ${table_name}: ${n}건`);
            } catch (e) {
                if (!closed) try { fs.closeSync(t.fd); } catch (_) { /* 무시 */ }
                if (lost || isConnLost(e)) { onLost(e); break; }   // #1287 끊긴 연결로 다음 표를 찌르지 않음
                try { await client.query('ROLLBACK TO SAVEPOINT tb'); } catch (_) { /* 트랜잭션이 끊겼으면 아래 표도 실패로 찍힘 */ }
                failed.push(table_name);
                out.line(`-- ⚠️ ${table_name} 백업 실패: ${String(e && e.message || e).replace(/\s+/g, ' ').slice(0, 200)}`);
                out.line('');
                console.error(`  ❌ ${table_name}: 실패 — ${String(e && e.message || e).slice(0, 200)}`);
            }
        }
        if (lost) throw Object.assign(new Error(LOST_HINT), { connLost: true });
        await client.query('COMMIT').catch(() => { });
        if (lost) throw Object.assign(new Error(LOST_HINT), { connLost: true });
        out.close();
        try { fs.unlinkSync(tmpFile); } catch (_) { /* 없음 */ }
        fs.renameSync(outFile + '.part', outFile);
        ok = true;
        if (dctx) {   // #1442 본 백업이 끝까지 된 뒤에만 상태 저장 · 짝 파일 · 안 쓰는 사슬 파일 정리
            const pr = dctx.commit(outFile);
            console.log(`  📎 덧붙임 표 ${dctx.report.length}개(${dctx.report.map(r => `${r.table}=${r.mode}`).join(' · ')})${pr.gone.length ? ` · 안 쓰는 사슬 파일 ${pr.gone.length}개 지움` : ''}${pr.skipped ? ' · ' + pr.skipped : ''}`);
        }
        const sizeKB = Math.round(fs.statSync(outFile).size / 1024);
        console.log(`\n${failed.length ? '⚠️ 백업 끝(실패 표 있음)' : '✅ 백업 완료'}: ${outFile}`);
        console.log(`   테이블 ${tables.length}개 / 총 ${totalRows}건 / ${sizeKB}KB`);
        if (failed.length) { console.error(`❌ 실패한 표 ${failed.length}개: ${failed.join(', ')} — 그 표는 이 백업에 데이터가 없음`); process.exitCode = 1; }
    } finally {
        if (!ok) { try { out.close(); } catch (_) { /* 이미 닫힘 */ } cleanup(); if (dctx) dctx.rollback(); }
        if (!lost) { try { await client.query('ROLLBACK'); } catch (_) { /* 이미 끝 */ } }
        client.release(lost ? true : undefined);   // 끊긴 연결은 버림
        await pool.end().catch(() => { });
    }
}

main().catch(err => {
    console.error('❌ 백업 실패:', err.connLost || isConnLost(err) ? LOST_HINT + (err.connLost ? '' : ' — ' + (err.message || err.code)) : (err.message || err.code || String(err)));
    process.exit(1);
});
