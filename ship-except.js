// #1383(대표 12/7) 택배예외(효돈 안성센터 등) 정산 도우미 — 순수 함수·SQL 조각만(DB·서버 상태 없음)
//   정산 줄 이름 규칙: 예외 줄 = 「<단가표 품목 이름> [<라벨>]」(예: 「… 가정용 - 4kg(로얄과 2S~M) [안성]」)
//     · 단가 = 품목별 금액 표의 따로 칸 pricing.ex_items(택배비 포함 값) · 택배비(박스 × 3,100)에는 안 셈
//     · 플래그 칸이 아니라 이름 꼬리인 까닭 = 정산 편집 화면이 줄을 이름·단가·수량으로만 다시 짜서 다른 칸은 사라짐
//   이름이 「 [글자]」로 끝나는 정산 줄이 없으면 아래 함수들은 종전 계산과 숫자 하나 다르지 않다
'use strict';
const EX_TAIL = /\s\[[^\[\]]{1,10}\]$/;
const EX_TAIL_SQL = String.raw`\s\[[^\[\]]{1,10}\]$`;   // PostgreSQL ~ 연산자용(같은 뜻)
const isExName = name => EX_TAIL.test(String(name == null ? '' : name));
const exName = (name, label) => String(name == null ? '' : name) + ' [' + (String(label == null ? '' : label).trim() || '예외') + ']';
const exBase = name => String(name == null ? '' : name).replace(EX_TAIL, '');
// 택배비를 세는 박스 수 = 예외 줄을 뺀 수량 합(종전 = 전 줄 수량 합)
const cjQty = items => (Array.isArray(items) ? items : []).reduce((s, it) => s + (it && !isExName(it.name) ? (Number(it.qty) || 0) : 0), 0);
// 정산 줄을 그날 단가표로 다시 값 매길 때 쓰는 「단가 맵 재료」 SQL 조각 — 종전 `jsonb_agg(p.items ORDER BY p.id ASC)` 자리에 그대로 끼움(표 별칭 p)
//   품목 줄 + 예외 단가를 「이름 [라벨]」 줄로 덧붙임 · ex_items 가 빈 표는 p.items 그대로
//   ex_items·ex_label 은 to_jsonb(p.*) 로 읽음 = 그 칸이 아직 없는 DB(옛 틀·검증용 메모리 DB)에서도 오류 없이 「예외 없음」
//   품목 줄이 배열이 아닌 표(옛 자료)는 || 가 꼴을 바꾸지 않게 종전 값 그대로 둠
const PRICING_ITEMS_EX_SQL = `jsonb_agg(CASE WHEN jsonb_typeof(p.items) = 'array' AND jsonb_typeof(to_jsonb(p.*)->'ex_items') = 'array' AND jsonb_array_length(to_jsonb(p.*)->'ex_items') > 0 THEN p.items || COALESCE((SELECT jsonb_agg(jsonb_build_object('name', (e->>'name') || ' [' || COALESCE(NULLIF(btrim(to_jsonb(p.*)->>'ex_label'), ''), '예외') || ']', 'price', (e->>'price')::numeric)) FROM jsonb_array_elements(to_jsonb(p.*)->'ex_items') e WHERE COALESCE(e->>'name', '') <> ''), '[]'::jsonb) ELSE p.items END ORDER BY p.id ASC)`;
// 택배비 박스 수 SQL 조각 — 종전 `SUM((item->>'qty')::int)` 자리(줄 별칭 item)
const CJ_QTY_SQL = `SUM(CASE WHEN item->>'name' ~ '${EX_TAIL_SQL}' THEN 0 ELSE (item->>'qty')::int END)`;

// 정산 이미지 확인표 가르기 — rows = settlementCalcForPartner 가 만든 줄({ name, matched, qty, price, subtotal })
//   ex = { label, price:{ '<품목>': 예외 단가 }, got:{ '<품목>': 그날 실제 빠진 박스 } } · mode = 설정 ship_except.settle_mode
//     'merged'(기본) = 이미지에 예외분이 같은 품목에 합쳐서 옴 → 그 줄 수량 − got(0 아래로 안 내려감) + 새 줄 「품목 [라벨]」 got × 예외 단가(이미지 수량이 got 보다 적으면 그 수량까지만)
//     'none'         = 이미지에 예외분이 안 옴 → 품목 줄 그대로 + 새 줄 got × 예외 단가
//     'separate'     = 예외분이 따로 줄로 옴(줄 이름에 라벨 글자) → 그 줄만 「품목 [라벨]」·예외 단가로 바꿈(got 은 견줄 숫자로만)
//   돌려줌 = { rows, total, applied:[{ name, got, moved, price }] } · got 이 하나도 없으면 받은 rows·합계 그대로(applied 빈 배열)
function splitConfirm(rows, ex, mode) {
    const src = Array.isArray(rows) ? rows : [], sum = rs => rs.reduce((s, r) => s + (Number(r.subtotal) || 0), 0);
    const price = (ex && ex.price) || {}, got = (ex && ex.got) || {}, label = ex && ex.label, m = mode === 'none' || mode === 'separate' ? mode : 'merged';
    const names = Object.keys(price).filter(n => Number(price[n]) > 0 && (m === 'separate' || Number(got[n]) > 0));
    if (!names.length) return { rows: src, total: sum(src), applied: [] };
    const out = src.map(r => Object.assign({}, r)), applied = [];
    if (m === 'separate') {
        const lab = String(label || '').trim(); if (!lab) return { rows: src, total: sum(src), applied: [] };
        out.forEach(r => { const n = r.matched; if (!n || !names.includes(n) || !String(r.name || '').includes(lab)) return; const p = Number(price[n]); r.matched = exName(n, label); r.price = p; r.subtotal = p * (Number(r.qty) || 0); applied.push({ name: n, got: Number(got[n]) || 0, moved: Number(r.qty) || 0, price: p }); });
        return applied.length ? { rows: out, total: sum(out), applied } : { rows: src, total: sum(src), applied: [] };
    }
    names.forEach(n => {
        const g = Math.floor(Number(got[n]) || 0), p = Number(price[n]); let moved = g;
        if (m === 'merged') {
            const have = out.filter(r => r.matched === n).reduce((s, r) => s + (Number(r.qty) || 0), 0); moved = Math.min(g, have); if (moved <= 0) return;
            let left = moved; out.forEach(r => { if (r.matched !== n || left <= 0) return; const q = Number(r.qty) || 0, take = Math.min(q, left); r.qty = q - take; r.subtotal = (Number(r.price) || 0) * r.qty; left -= take; });
        }
        out.push({ name: exName(n, label), matched: exName(n, label), qty: moved, price: p, subtotal: p * moved, except: true });
        applied.push({ name: n, got: g, moved, price: p });
    });
    const kept = out.filter(r => !(r.matched && names.includes(r.matched) && (Number(r.qty) || 0) === 0 && m === 'merged'));   // 전부 예외로 옮겨 0박스가 된 품목 줄은 뺌
    return applied.length ? { rows: kept, total: sum(kept), applied } : { rows: src, total: sum(src), applied: [] };
}

// 정산 이미지 지시 글의 표식 「[택배예외:안성]」 → 라벨(없으면 '') — 화면의 「정산 이미지(효돈 안성)」 메뉴가 붙임 · 이 그림의 줄은 전부 예외 줄
const EX_TAG = /\[택배예외\s*[:：]\s*([^\[\]\s:：]{1,10})\]/;
const tagOf = text => { const m = EX_TAG.exec(String(text == null ? '' : text)); return m ? m[1] : ''; };
const tagText = label => '[택배예외:' + (String(label == null ? '' : label).trim() || '예외') + ']';
// 정산 저장 = 종류별로 바꿔 넣기 — 올린 줄에 든 종류(일반 / 예외)만 갈아 끼우고, 올린 줄에 없는 종류의 옛 줄은 그대로 둠
//   옛 줄에 남길 것이 없으면(지금까지의 모든 날 = 예외 줄이 어디에도 없음) 올린 줄 배열을 그대로 돌려줌(= 종전 덮어쓰기와 같은 저장 값)
//   돌려줌 = { items, kept(남긴 옛 줄 수), keptEx, keptNormal }
function mergeKept(oldItems, newItems) {
    const olds = (Array.isArray(oldItems) ? oldItems : []).filter(it => it && it.name), news = Array.isArray(newItems) ? newItems : [];
    const hasEx = news.some(it => it && isExName(it.name)), hasNormal = news.some(it => it && !isExName(it.name));
    if (!news.some(it => it && it.name)) return { items: news, kept: 0, keptEx: 0, keptNormal: 0 };   // 올린 줄이 하나도 없으면 종전처럼 그대로 덮음(옛 줄을 남기지 않음)
    const kept = olds.filter(it => (isExName(it.name) ? !hasEx : !hasNormal));
    if (!kept.length) return { items: news, kept: 0, keptEx: 0, keptNormal: 0 };
    const all = kept.concat(news), keptEx = kept.filter(it => isExName(it.name)).length;
    return { items: all.filter(it => !isExName(it.name)).concat(all.filter(it => isExName(it.name))), kept: kept.length, keptEx, keptNormal: kept.length - keptEx };   // 일반 줄 먼저 → 예외 줄
}

// 택배예외 그림(지시 글 표식)으로 만든 확인표를 저장할 때: 「모든」 줄 이름을 「품목 [라벨]」 꼴로 맞춤 — 못 맞춘 줄(원래 글자)·사람이 일반 이름으로 손 매칭한 줄도 예외 종류로만 세어, 같은 날 일반 그림으로 저장해 둔 줄을 건드리지 않게
//   label 이 없으면(일반 그림) 받은 배열 그대로
function asExItems(items, label) {
    const lab = String(label == null ? '' : label).trim(); if (!lab) return items;
    return (Array.isArray(items) ? items : []).map(it => (it && it.name ? Object.assign({}, it, { name: exName(exBase(it.name), lab) }) : it));
}

module.exports = { tagOf, tagText, mergeKept, asExItems, EX_TAG, EX_TAIL, EX_TAIL_SQL, isExName, exName, exBase, cjQty, PRICING_ITEMS_EX_SQL, CJ_QTY_SQL, splitConfirm };
