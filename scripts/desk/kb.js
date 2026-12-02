// #1355(대표 12/2 「에이전트 답이 다시 느려지면 안 됨」) 창구 문서에서 절을 통째로 꺼내기 — grep → sed → grep 2~3턴을 한 번에
//   node scripts/desk/kb.js "<절 이름이나 낱말>" [--file kb|desk|all] [--max 12000]   그 절 전체(머리 줄부터 같은 깊이·더 얕은 다음 머리 전까지)
//   node scripts/desk/kb.js --list [--file kb|desk|all]                                 절 제목 목록(줄 번호 · 글자 수)
//   찾는 순서 = 절 제목에 그 글이 통째로 있음 → 제목에 낱말이 많이 걸림 → (제목에 없으면) 본문에 낱말이 많이 나오는 가장 작은 절
//   여러 절이 걸리면 위에 「걸린 절」 목록(최대 10)을 먼저 주고 가장 맞는 절 본문 · 본문이 상한을 넘으면 앞부분 + 그 안의 작은 절 제목 목록
//   문서 = ★에이전트오피스/업무지식.md(kb) · ★에이전트오피스/CLAUDE.md(desk) · 기본 all · 읽기만(파일·DB·외부 0) · ``` 안의 # 줄은 머리로 안 셈
'use strict';
const fs = require('fs'), path = require('path');
const DIR = (() => { for (const d of [path.join(__dirname, '..', '..', '★에이전트오피스'), path.join(__dirname, '..', '..', '직원창구')]) if (fs.existsSync(d)) return d; return path.join(__dirname, '..', '..', '★에이전트오피스'); })();
const FILES = { kb: '업무지식.md', desk: 'CLAUDE.md' };
const MAX_DEF = 12000, MAX_CAP = 40000;
const norm = s => String(s || '').normalize('NFC').toLowerCase().replace(/[\s·「」『』()\[\]〈〉<>"'`*_~|:—–\-.,!?/]+/g, '');

// 문서 → 절 목록 { file, depth, title, line(1부터), start, end(줄 번호 · end 는 다음 절 머리 줄 앞) }
function sections(text, file) {
    const L = String(text).replace(/\r/g, '').split('\n'), heads = []; let fence = false;
    L.forEach((l, i) => { if (/^\s*(```|~~~)/.test(l)) { fence = !fence; return; } if (fence) return; const m = /^(#{1,6})\s+(.*\S)\s*$/.exec(l); if (m) heads.push({ depth: m[1].length, title: m[2], i }); });
    return heads.map((h, k) => { let e = L.length; for (let j = k + 1; j < heads.length; j++) if (heads[j].depth <= h.depth) { e = heads[j].i; break; } const nx = k + 1 < heads.length && heads[k + 1].i < e ? heads[k + 1].i : e; return { file, depth: h.depth, title: h.title, line: h.i + 1, start: h.i, end: e, body: L.slice(h.i, e).join('\n'), own: L.slice(h.i, nx).join('\n') }; });
}
function load(which, readFile) {
    const rd = readFile || (f => fs.readFileSync(path.join(DIR, f), 'utf8'));
    const keys = which === 'kb' ? ['kb'] : which === 'desk' ? ['desk'] : ['kb', 'desk'];
    const out = []; for (const k of keys) { let t; try { t = rd(FILES[k]); } catch (e) { continue; } out.push(...sections(t, FILES[k])); }
    return out;
}
function find(secs, q) {
    const nq = norm(q), words = String(q || '').normalize('NFC').split(/[\s·,]+/).map(norm).filter(w => w.length >= 1);
    if (!nq) return [];
    const scored = secs.map(s => {
        const nt = norm(s.title); let score = 0, how = '';
        if (nt === nq) { score = 1000; how = '제목 같음'; }
        else if (nt.includes(nq)) { score = 800 - Math.min(200, nt.length - nq.length); how = '제목에 있음'; }
        else { const hit = words.filter(w => nt.includes(w)).length; if (hit) { score = 300 * hit / words.length + 50 * hit; how = `제목 낱말 ${hit}/${words.length}`; } }
        if (!score) {   // 본문 = 그 절 「자기 글」(첫 작은 절 머리 전까지)에 낱말이 다 나오는 절만 · 많이 나올수록(큰 묶음 절이 통째로 걸리지 않게)
            const nb = norm(s.own); if (words.length && words.every(w => nb.includes(w))) { const cnt = words.reduce((n, w) => n + nb.split(w).length - 1, 0); score = Math.min(200, 20 * cnt) + s.depth; how = `본문 ${cnt}번`; }
        }
        return { s, score, how };
    }).filter(x => x.score > 0);
    if (scored.some(x => x.score >= 500)) return scored.filter(x => x.how.startsWith('제목')).sort((a, b) => b.score - a.score || b.s.depth - a.s.depth);   // 제목에 통째로 걸린 게 있으면 본문 걸림은 빼고 보여 줌
    scored.sort((a, b) => b.score - a.score || b.s.depth - a.s.depth || a.s.body.length - b.s.body.length);
    return scored;
}
function show(q, o = {}) {
    const max = Math.min(MAX_CAP, Math.max(1000, Number(o.max) || MAX_DEF)), secs = load(o.file || 'all', o.readFile);
    if (!secs.length) return { ok: false, text: '문서를 못 읽었어요: ' + DIR };
    if (o.list) {
        const lines = secs.map(s => `${s.file === FILES.kb ? 'kb' : 'desk'}:${s.line} ${'  '.repeat(s.depth - 1)}${'#'.repeat(s.depth)} ${s.title}  (${s.body.length.toLocaleString()}자)`);
        return { ok: true, text: lines.join('\n') };
    }
    const hits = find(secs, q);
    if (!hits.length) return { ok: false, text: `「${q}」 걸린 절이 없어요 — kb.js --list 로 제목을 보거나 다른 낱말로` };
    const best = hits[0].s, head = [];
    if (hits.length > 1) { head.push(`걸린 절 ${hits.length}개(맞는 순 · 위 10개):`); hits.slice(0, 10).forEach((h, i) => head.push(`${i === 0 ? '▶' : ' '} ${h.s.file === FILES.kb ? 'kb' : 'desk'}:${h.s.line} ${'#'.repeat(h.s.depth)} ${h.s.title.slice(0, 80)} · ${h.how}`)); head.push('— 다른 절은 그 제목을 그대로 주면 나옴 —', ''); }
    let body = best.body, note = '';
    if (body.length > max) {
        const subs = secs.filter(s => s.file === best.file && s.start > best.start && s.start < best.end && s.depth === best.depth + 1);
        body = body.slice(0, max); note = `\n… (앞 ${max.toLocaleString()}자까지 · 이 절 전체 ${best.body.length.toLocaleString()}자${subs.length ? ' · 안의 작은 절: ' + subs.map(s => `「${s.title.slice(0, 40)}」(${s.file === FILES.kb ? 'kb' : 'desk'}:${s.line})`).join(' · ') : ''} — 작은 절 제목으로 다시 또는 --max)`;
    }
    return { ok: true, best: { file: best.file, line: best.line, title: best.title, chars: best.body.length }, text: `${head.join('\n')}[${best.file}:${best.line}~${best.end}]\n${body}${note}` };
}
module.exports = { sections, find, show, norm, load };

if (require.main === module) {
    const a = process.argv.slice(2), o = {}, q = [];
    for (let i = 0; i < a.length; i++) { if (a[i] === '--file') o.file = a[++i]; else if (a[i] === '--max') o.max = a[++i]; else if (a[i] === '--list') o.list = true; else q.push(a[i]); }
    if (o.file && !['kb', 'desk', 'all'].includes(o.file)) { console.log('--file 은 kb · desk · all'); process.exit(1); }
    if (!o.list && !q.join(' ').trim()) { console.log('사용: kb.js "<절 이름이나 낱말>" [--file kb|desk|all] [--max 12000] | kb.js --list'); process.exit(1); }
    const r = show(q.join(' '), o); console.log(r.text); if (!r.ok) process.exitCode = 1;
}
