// #720 창구용 — 네이버 상품 상세 문구·그림 · 판매 상태 고치기(1차 · 대표 확정 10/17) + #721 2차 = 옵션명·옵션 추가금·옵션 재고·판매 여부·네이버 기준가(센터의 판매가)·상품명
//   node scripts/desk/naver-detail.js show <상품번호> <지시 id>                  상품 통째 보관(backup) → 요약 + 옵션 표 + 지금 상세 HTML 을 임시 파일로(경로 출력)
//   node scripts/desk/naver-detail.js plan <backup_id|상품번호> --detail <html> | --status <값>
//                                       | --opt <옵션 id> name1=…|price=…|stock=…|usable=… (옵션마다 한 번씩) | --sale-price <원> | --name "<글>"
//                                       | --add-opt "<이름1>[|<이름2>[|<이름3>]]=<추가금>[=<재고>]" (#733 새 옵션 · 여러 번 · 재고 기본 99999 · 끝에 붙음 · 되돌리기 = 숨김)
//                                         [--opt-order "<옵션 id>,+1,<옵션 id>,+2,…"](#1177 · --add-opt 와 같이만 · 지금 옵션 전부(숨김 포함) + 새 옵션 전부를 화면 순서대로 · +n = n번째 --add-opt · 되돌리기 = 보관본 순서)
//                                       | --group-name1|2|3 "<묶음 이름>" | --discount <원|n%> | --custom-name <입력형 옵션 id>=<새 이름> (#773 · 여러 번 가능) | --weight <kg>(#842 상품 무게) | --page-title "<글>" --meta-desc "<글>"(#1544 메타 설명 · 100자까지) --tags "<글#번호,…>"(#842 검색 설정 · 태그는 통째)
//                                       | --rep-image <주소>(#1346 대표 그림) | --opt-images "<주소>,…"(#1348-A 추가 그림 통째 0~9장) | --opt-image-add <주소> · --opt-image-del <n> · --opt-image-order "3,1,2"(지금 번호 기준)
//                                         주소 = upload(직영몰은 upload --store biz)가 돌려준 https://shop-phinf.pstatic.net/… 만 · 되돌리기 = revert(보관본 그림을 다시 올려 넣음)
//                                       [--card-fix](상세의 링크 카드를 글 링크로 바꿔 보냄 · 없으면 카드가 있을 때 멈춤) [--accept-impact](묶음 이름 영향 🔴 을 되묻고 「응」 받은 뒤만)
//                                                                              바뀌는 곳만 전/후 표 + 카드 글(보내지 않음 · 쓰기 0)
//   node scripts/desk/naver-detail.js apply <backup_id> <지시 id> (plan 과 같은 인자)   실행 → 서버가 재조회해 바뀐 경로 대조 → 결과 카드
//   node scripts/desk/naver-detail.js revert <backup_id> <지시 id> [--force]   보관해 둔 전체로 되돌림(적용 뒤 또 바뀐 곳이 있으면 멈춤 · 그래도 덮는 --force 는 되묻기 1회 뒤 · 누구든 #727)
//   node scripts/desk/naver-detail.js upload <지시 id> [지시 id …]              지시에 붙은 그림을 네이버에 올려 주소 목록(상세 HTML 에는 이 주소만)
//   node scripts/desk/naver-detail.js upload <지시 id> --from-product <스토어 상품번호> [--which rep|opt:<1~9>] [--store biz]   #1356 그 상품의 대표(기본)·추가 사진을 이 스토어 열쇠로 다시 올려 새 주소(직영몰 상품에 스토어 사진 = --store biz) → plan --rep-image / --opt-image-add
//   #815 다른 곳으로 가는 링크(예약·지도·블로그·다른 상품)는 글이 아니라 버튼 그림(#802) — `detail-button.js make` 로 PNG → upload → `detail-button.js tag` 로 <a href><img> 덩이 → plan --detail
//   #736 plan … --detail <html> 은 미리보기 그림 2장(PC 860 · 폰 390 · 한 장에 「지금 | 새」 좌우 · JPEG)을 만들어 preview[] 로 준다(--no-preview 로 끔) — 창구는 respond attachments 로 붙여 되묻기
//   node scripts/desk/naver-detail.js draft <backup_id> <지시 id> --img <공유폴더 경로|https 주소> [--link <상품 주소>] … --text "<글>" … [--place replace|top|bottom] [--no-preview]
//                                                                              #736 상세 초안 — 재료를 적은 순서대로(그림 · 글) HTML 로 · 그림은 네이버에 올림(쓰기 = 그림 올리기뿐 · 같은 파일은 다시 안 올림) · 바로 plan 과 같은 카드 + 미리보기
//                                                                              --ref <공유폴더 폴더>(참고 사진 목록 · 번호 · 올리기 없음) → --img ref:<번호> 로 골라 씀 · --img 없이 --ref 만 주면 목록만 보여 주고 멈춤
//                                                                              place = replace(통째 새로 · 기본) | top(지금 상세 위에) | bottom(아래에) · 결과 html 파일로 apply <backup_id> <지시 id> --detail <그 파일>
//   node scripts/desk/naver-detail.js create <지시 id> --from <본뜰 상품번호> --name "<새 이름>" [--opt-name1 "<이름1>[|<이름2>[|<이름3>]]=<추가금>" …] [--price <네이버 기준가(센터의 판매가)>] [--stock <재고>] [--dry]
//                                                                              #723 신규 등록(3차) — 기본 손님에게 안 보임(판매중지·전시중지·쇼핑 미노출) · 재고 기본 99999 · --dry = 카드만(보내지 않음)
//   node scripts/desk/naver-detail.js plan|apply <backup_id> [지시 id] --open | --close | --display 켬|끔 | --shopping 켬|끔 [--store 는 보관본을 따름]
//                                                                              #1335-A 손님에게 보이게(전시) — --open = 전시 켬 + 판매중지면 판매중 + 쇼핑 노출(스토어 = 켬 · 직영몰 = 지금 값 그대로) · --close = 전시만 끔
//                                                                              계획 카드에 「열기 전 점검」(판매 옵션·재고·고객 판매가·상세·태그) · 재고 0·상세 없음이면 멈춤 · 결과 카드에 다시 읽은 세 칸 + 손님 주소(화면은 사람이 직접 확인) · 인수인계 자동
//   node scripts/desk/naver-detail.js create <지시 id> --store biz --from <직영몰 틀 상품번호> --content-from <스토어 상품번호> --name "<새 이름>" --price <네이버 기준가> --opt-name1 "<이름1>[|<이름2>]=<추가금>" … [--dry]
//                                                                              #1334-C3 직영몰 새 상품 — 틀(배송·반품 주소·A/S·즉시할인) = 직영몰 상품 · 내용(그림·상세·고시·분류·원산지) = 스토어 상품 · 가격·옵션은 직접 넣은 값만
//                                                                              먼저 두 상품을 show(틀은 --store biz)로 보관 · --dry 카드 = 「스토어 고객 판매가 / 직영몰 고객 판매가(안)」 나란히 → 확인 뒤 등록 · 🔴 첫 실제 등록은 미검증(400 이면 칸 이름을 총괄에게 → 설정 create_overlay)
//   길 = 요청 줄 agent_office_config 'naver_product_write_request' → 실서버 20초 틱 → 'naver_product_write_result'(계약 docs/720-write-contract.md).
//        이 도구는 토큰도 네이버 주소도 모른다 — 요청 줄 INSERT 와 결과 읽기, 보관본(naver_product_backups) 읽기뿐.
//   #1195 apply … --owner-now = 대표가 발주 끝을 확인하고 「지금」 지시했을 때만 총괄·워커가 씀(창구 X) · 그 멈춤을 건너뛰고 audit_logs 'owner_now' 에 지시 id 기록
//   🔴 매일 08:00~09:00(직원 발주 시간)엔 apply·revert 를 하지 않는다(plan 은 됨). 밖 = 옵션 추가·옵션 그룹(3차)·신규 등록·즉시할인·대표 이미지 · 상세는 서버 잠금(#720-D).
//   전/후 카드 끝 두 줄 고정 = 「건들기 전 판매 정상 ✓/⚠」(보관본) · 「건든 뒤 판매 정상 ✓/⚠」(서버 재조회 sale_ok · 계약 4절 #721-B 1·3)
const path = require('path'), fs = require('fs'), os = require('os');

const REQ_KEY = 'naver_product_write_request', RES_KEY = 'naver_product_write_result';
const TMP = path.join(process.env.LOCALAPPDATA || os.tmpdir(), 'akkome', 'naver-detail');
const STATUS_KO = { SALE: '판매중', SUSPENSION: '판매중지', OUTOFSTOCK: '품절' };
// 서버(#720-B NPW_STATUS_MOVES · #721-B3)와 같은 전이표 — 사람이 바꾸는 판매 상태만 · 품절 → 판매중은 (보관본 + 넣을 재고) 합이 있을 때만
const STATUS_MOVES = { SALE: ['OUTOFSTOCK', 'SUSPENSION'], OUTOFSTOCK: ['SALE'], SUSPENSION: ['SALE'], WAIT: ['SUSPENSION'] };   // WAIT = create 뒤 판매중지 전환이 실패한 새 상품(#723)
const OPT_MAX = 20, NAME_MAX = 100;   // 서버 상한과 같게(계약 #721-B 3)
const OPT_KEYS = ['name1', 'name2', 'name3', 'price', 'stock', 'usable'];
const BAD_KO = { status: '판매 상태', options_usable: '판매 안 함 옵션', stock: '재고 0', sale_price: '네이버 기준가(센터의 『판매가』)', option_price: '옵션 추가금', detail: '상세', rep_image: '대표 그림', discount: '즉시할인' };
const STATUS_IN = { '판매중': 'SALE', '판매': 'SALE', 'sale': 'SALE', '판매중지': 'SUSPENSION', '중지': 'SUSPENSION', 'suspension': 'SUSPENSION', '품절': 'OUTOFSTOCK', 'outofstock': 'OUTOFSTOCK' };
const won = n => n == null ? '(없음)' : Number(n).toLocaleString('ko-KR');
const stKo = s => s == null ? '(없음)' : (STATUS_KO[s] ? `${STATUS_KO[s]}(${s})` : String(s));

// ── 시각(KST) · 발송 직전 막기
function kstParts(now) { const d = new Date(now + 9 * 3600000); return { dow: d.getUTCDay(), hm: d.getUTCHours() * 60 + d.getUTCMinutes(), text: d.toISOString().replace('T', ' ').slice(0, 16) }; }
function busyWindow(now) { return require('./_busy').busyWindow(now); }   // #1345 매일 08:00~09:00(한 곳 = _busy.js)

// ── 인자
function parseOpts(args) {
    const o = {}, rest = [];
    for (let i = 0; i < args.length; i++) {
        const a = args[i];
        if (a === '--detail' || a === '--status' || a === '--stock' || a === '--name') o[a.slice(2)] = args[++i];
        else if (a === '--sale-price') o.sale_price = args[++i];
        else if (a === '--from' || a === '--price') o[a.slice(2)] = args[++i];
        else if (a === '--display') o.display = args[++i];                      // #1335-A 전시 상태 켬|끔(손님에게 보이게 · 통째 저장)
        else if (a === '--shopping') o.shopping = args[++i];                    // #1335-A 네이버쇼핑 노출 켬|끔
        else if (a === '--open') o.open = true;                                 // #1335-A 여는 묶음 = 전시 켬 + (판매중지면) 판매중 + 쇼핑(스토어 켬 · 직영몰 그대로)
        else if (a === '--close') o.close = true;                               // #1335-A 닫기 = 전시 끔(판매 상태·쇼핑은 그대로)
        else if (a === '--content-from') o.contentFrom = args[++i];             // #1334-C3 직영몰 새 상품: 내용(그림·상세·고시·분류)을 가져올 스토어 상품번호(create --store biz 에서만)
        else if (a === '--opt-name1') (o.newOpt = o.newOpt || []).push(args[++i]);
        else if (a === '--add-opt') (o.addOpt = o.addOpt || []).push(args[++i]);
        else if (a === '--opt-order') o.optOrder = args[++i];                   // #1177 옵션 화면 순서 「id,+1,id,+2,…」(+n = n번째 --add-opt)
        else if (a === '--dry') o.dry = true;
        else if (a === '--group-name1' || a === '--group-name2' || a === '--group-name3') (o.groupName = o.groupName || {})['name' + a.slice(-1)] = args[++i];   // #773 옵션 묶음 이름
        else if (a === '--discount') o.discount = args[++i];                    // #773 즉시할인 <원|n%>
        else if (a === '--meta-desc') o.metaDesc = args[++i];                   // #1544 검색 메타 설명(seoInfo.metaDescription)
        else if (a === '--page-title') o.pageTitle = args[++i];                 // #842 검색 페이지 제목(seoInfo.pageTitle)
        else if (a === '--tags') o.tags = args[++i];                            // #842 판매자 태그 통째 「글#번호,글,…」(번호 = 태그 사전 · 없으면 직접 입력)
        else if (a === '--weight') o.weight = args[++i];                        // #842 상품 무게 <kg>(상품 속성 · 단위가격 총용량)
        else if (a === '--custom-name') (o.customName = o.customName || []).push(args[++i]);   // #773 입력형 옵션 <id>=<새 이름>
        else if (a === '--card-fix') o.cardFix = true;                          // #773 링크 카드 → 글 링크로 바꿔 보냄
        else if (a === '--accept-impact') o.acceptImpact = true;                // #773 묶음 이름 영향 🔴 을 알고도 진행(되묻기에서 「응」 받은 뒤만)
        else if (a === '--opt') {   // --opt <id> k=v k=v … (다음 -- 까지)
            const one = { id: args[++i], kv: [] };
            while (i + 1 < args.length && !/^--/.test(args[i + 1])) one.kv.push(args[++i]);
            (o.opt = o.opt || []).push(one);
        }
        else if (a === '--force') o.force = true;
        else if (a === '--owner-now') o.ownerNow = true;                       // #1195 대표가 발주 끝을 확인하고 「지금 진행」 지시했을 때만(apply 의 08:00~09:00 멈춤을 건너뜀 · 기록 남김)
        else if (a === '--no-preview') o.noPreview = true;
        else if (a === '--place') o.place = args[++i];
        else if (a === '--ref') o.ref = args[++i];
        else if (a === '--from-product') o.fromProduct = args[++i];            // #1356 upload = 그 상품 사진을 가져와 다시 올림
        else if (a === '--which') o.which = args[++i];                         // #1356 rep(대표 · 기본) | opt:<1~9>(추가 사진 순서)
        else if (a === '--img') (o.parts = o.parts || []).push({ img: args[++i] });   // #736 재료는 적은 순서 그대로
        else if (a === '--text') (o.parts = o.parts || []).push({ text: args[++i] });
        else if (a === '--opt-images') o.optImages = args[++i];                // #1348-A 추가 그림 통째 「주소,주소,…」(0~9장 · 빈 글 = 전부 빼기 · 순서 그대로)
        else if (a === '--opt-image-add') (o.optImgAdd = o.optImgAdd || []).push(args[++i]);   // #1348-A 추가 그림 한 장 끝에 더하기(upload 로 받은 주소 · 여러 번)
        else if (a === '--opt-image-del') (o.optImgDel = o.optImgDel || []).push(args[++i]);   // #1348-A 지금 n번째 추가 그림 빼기(show 의 번호 · 여러 번)
        else if (a === '--opt-image-order') o.optImgOrder = args[++i];          // #1348-A 남는 추가 그림 순서 「3,1,2」(지금 번호 · 빼고 남은 것 전부)
        else if (a === '--rep-image') o.repImage = args[++i];                  // #1346 대표 그림 = upload 가 돌려준 https://shop-phinf.pstatic.net/… 주소(그 스토어 열쇠로 올린 것 · 직영몰은 upload --store biz)
        else if (a === '--as-guide') o.asGuide = args[++i];                     // #1203-2 A/S 안내 글(detailAttribute.afterServiceInfo.afterServiceGuideContent · 줄바꿈 = 글자 \n)
        else if (a === '--store') o.store = args[++i];                          // #1203-2 'biz' = 사업자몰 직영몰(중계서버 NAVER2_* 열쇠) · 없으면 스마트스토어(종전)
        else if (a === '--link') { const p = (o.parts || []).slice(-1)[0]; if (!p || !p.img) o.linkErr = '--link 는 바로 앞 --img 에 붙어요'; else p.link = args[++i]; }
        else rest.push(a);
    }
    return { o, rest };
}
// #842 상품 속성 무게(attributeSeq 10014353 · 단위 A02002 kg)의 구간 번호 — 우리 상품 보관본 실값(10/25): 2.5 감귤 · 3 한라봉·황금향 · 5 청귤·레드키위 · 10 대용량
const WEIGHT_SEQ = { '2.5': 10443770, '3': 10177361, '5': 112447, '10': 112447 };
const toInt = v => { const n = Number(String(v == null ? '' : v).replace(/[,원\s]/g, '')); return Number.isInteger(n) ? n : null; };
// --opt 목록 → patch.options [{ id, name1?, …, stock?, usable? }]
function parseOptArgs(list) {
    const opts = [], errs = [], seen = new Set();
    for (const a of (list || [])) {
        const id = String(a.id == null ? '' : a.id).replace(/\D/g, '');
        if (!id) { errs.push('--opt 뒤에 옵션 id 를 주세요(show 의 옵션 표)'); continue; }
        if (seen.has(id)) { errs.push(`옵션 ${id} 를 두 번 줬어요 — 한 --opt 에 모아 주세요`); continue; }
        seen.add(id);
        const one = { id: Number(id) }, e0 = errs.length;
        for (const kv of a.kv) {
            const m = /^([a-z0-9]+)=([\s\S]*)$/i.exec(kv), k = m && m[1].toLowerCase();
            if (!m || !OPT_KEYS.includes(k)) { errs.push(`옵션 ${id}: 「${kv}」 — 칸은 name1·name2·name3·price·stock·usable 중 하나예요`); continue; }
            const v = m[2].trim();
            if (k === 'price' || k === 'stock') { const n = toInt(v); if (n == null) errs.push(`옵션 ${id}: ${k} 는 정수예요(「${v}」)`); else one[k] = n; }
            else if (k === 'usable') { const b = /^(true|1|판매|판매함|켬|on)$/i.test(v) ? true : /^(false|0|안함|판매안함|끔|off)$/i.test(v) ? false : null; if (b == null) errs.push(`옵션 ${id}: usable 은 true(판매함)·false(안 함)예요`); else one.usable = b; }
            else if (!v) errs.push(`옵션 ${id}: ${k} 가 비었어요`); else one[k] = v;
        }
        if (Object.keys(one).length === 1 && errs.length === e0) errs.push(`옵션 ${id}: 바꿀 칸이 없어요(name1=… · price=… · stock=… · usable=…)`);
        opts.push(one);
    }
    if (opts.length > OPT_MAX) errs.push(`옵션은 한 번에 ${OPT_MAX}개까지예요(${opts.length}개)`);
    return { opts, errs };
}
// #733-B --add-opt "이름1|이름2=추가금[=재고]" → 계약 options_add[{ name1, name2?, name3?, price, stock }](1~10 · 재고 기본 99999 관례)
const ADD_MAX = 10;
function parseAddOpts(list) {
    const opts = [], errs = [];
    for (const raw of (list || [])) {
        const parts = String(raw == null ? '' : raw).split('=').map(x => x.trim());
        const names = (parts[0] || '').split('|').map(x => x.trim());
        if (parts.length < 2 || parts.length > 3) { errs.push(`--add-opt 「${raw}」: "<이름1>|<이름2>=<추가금>[=<재고>]" 꼴로`); continue; }
        if (!names[0] || names.some(x => !x)) { errs.push(`--add-opt 「${raw}」: 이름 칸이 비었어요`); continue; }
        if (names.length > 3) { errs.push(`--add-opt 「${raw}」: 이름 칸은 3개까지(| 로 나눔)`); continue; }
        if (names.some(x => x.length > 50)) { errs.push(`--add-opt 「${raw}」: 이름 칸은 50자까지`); continue; }
        const price = toInt(parts[1]), stock = parts.length === 3 ? toInt(parts[2]) : 99999;
        if (price == null) { errs.push(`--add-opt 「${raw}」: 추가금은 정수예요(0 · 음수 가능)`); continue; }
        if (stock == null || stock < 0) { errs.push(`--add-opt 「${raw}」: 재고는 0 이상 정수예요`); continue; }
        const one = { name1: names[0] }; if (names[1]) one.name2 = names[1]; if (names[2]) one.name3 = names[2];
        one.price = price; one.stock = stock; opts.push(one);
    }
    if (opts.length > ADD_MAX) errs.push(`새 옵션은 한 번에 ${ADD_MAX}개까지예요(${opts.length}개)`);
    return { opts, errs };
}
function buildPatch(o) {
    const patch = {}, errs = [];
    if (o.detail != null) {
        const f = String(o.detail);
        if (!fs.existsSync(f)) errs.push('상세 HTML 파일이 없어요: ' + f);
        else { const t = fs.readFileSync(f, 'utf8').replace(/^﻿/, ''); if (!t.trim()) errs.push('상세 HTML 파일이 비었어요'); else patch.detail_html = t; }
    }
    if (o.status != null) { const s = STATUS_IN[String(o.status).trim().toLowerCase()] || STATUS_IN[String(o.status).trim()] || (STATUS_KO[String(o.status).trim().toUpperCase()] ? String(o.status).trim().toUpperCase() : null); if (!s) errs.push('판매 상태는 판매중·판매중지·품절 중 하나예요'); else patch.status = s; }
    // 재고 = 옵션마다(우리 상품은 전부 옵션 상품 · 상품 재고 칸은 네이버가 옵션 합으로 자동 — docs/720-naver-write-api.md ④)
    if (o.stock != null) errs.push('재고는 옵션마다 넣어요: --opt <옵션 id> stock=<수> (옵션 id 는 show 의 옵션 표)');
    if (o.opt) { const p = parseOptArgs(o.opt); errs.push(...p.errs); if (!p.errs.length) patch.options = p.opts; }
    if (o.addOpt) { const p = parseAddOpts(o.addOpt); errs.push(...p.errs); if (!p.errs.length) patch.options_add = p.opts; }
    if (o.optOrder != null) {   // #1177 옵션 순서 — 지금 옵션 id 와 +n(n번째 --add-opt · 1부터)을 쉼표로 · 서버 꼴 = id 글 · 'add:<0부터>'
        if (!String(o.optOrder).split(',').some(x => x.trim()))   /* #1258 --add-opt 없이 순서만도 됨(지금 옵션 id 전부를 화면 순서대로 · +n 은 --add-opt 가 있을 때만) */ errs.push('--opt-order 가 비었어요 — "<옵션 id>,+1,<옵션 id>,+2,…" 꼴로(#1178)');
        else {
            const out = [];
            for (const raw of String(o.optOrder).split(',').map(x => x.trim()).filter(Boolean)) {
                const m = /^\+(\d+)$/.exec(raw);
                if (m) { if (!o.addOpt) errs.push(`--opt-order 「${raw}」: +n 은 --add-opt 로 새 옵션을 붙일 때만 써요(순서만 바꿀 땐 옵션 id 만)`); else if (Number(m[1]) < 1) errs.push(`--opt-order 「${raw}」: +1 부터예요`); else out.push('add:' + (Number(m[1]) - 1)); }
                else if (/^\d+$/.test(raw)) out.push(raw);
                else errs.push(`--opt-order 「${raw}」: 옵션 id(show 의 옵션 표) 또는 +n(n번째 --add-opt)이에요`);
            }
            if (out.length) patch.options_order = out;
        }
    }
    if (o.sale_price != null) { const n = toInt(o.sale_price); if (n == null || n <= 0) errs.push('네이버 기준가(센터의 『판매가』)는 1원 이상 정수예요'); else patch.sale_price = n; }
    if (o.groupName) {   // #773 묶음 이름 — 주문서 옵션 글 「묶음: 값」 앞부분(송장 매칭·발송안내가 읽음)
        const g = {}; for (const [k, v] of Object.entries(o.groupName)) { const t = String(v == null ? '' : v).trim(); if (!t) errs.push(`--group-name${k.slice(4)} 이 비었어요`); else if (t.length > 50) errs.push(`묶음 이름은 50자까지예요(${t.length}자)`); else g[k] = t; }
        if (Object.keys(g).length) patch.group_names = g;
    }
    if (o.discount != null) {   // #773 즉시할인 — 「5000」「5,000원」 = 원 · 「20%」 = %
        const t = String(o.discount).trim(), pc = /%\s*$/.test(t), n = toInt(t.replace(/%\s*$/, ''));
        if (n == null || n <= 0) errs.push('할인은 1 이상 정수예요 — 원이면 --discount 5000 · %면 --discount 20%');
        else patch.discount = { unitType: pc ? 'PERCENT' : 'WON', value: n };
    }
    if (o.customName) {   // #773 입력형 옵션(손님이 직접 적는 칸) 이름 — <id>=<새 이름>
        const list = [];
        for (const raw of o.customName) { const m = /^\s*(\d+)\s*=([\s\S]*)$/.exec(String(raw == null ? '' : raw)); const nm = m ? m[2].trim() : ''; if (!m || !nm) errs.push(`--custom-name 「${raw}」: "<id>=<새 이름>" 꼴로(id 는 show 의 입력형 옵션 표)`); else if (nm.length > 50) errs.push(`입력형 옵션 이름은 50자까지예요(${nm.length}자)`); else list.push({ id: Number(m[1]), name: nm }); }
        if (list.length) patch.custom_options = list;
    }
    // #1335-A 전시·쇼핑 노출 낱개 칸(--open·--close 묶음은 보관본을 봐야 해서 main 의 openPatch 가 채움)
    const onOff = (v, what) => { const s = String(v == null ? '' : v).trim().toLowerCase(); if (['켬', '켜기', 'on', 'true'].includes(s)) return true; if (['끔', '끄기', 'off', 'false', 'suspension'].includes(s)) return false; errs.push(`${what} 은 켬/끔으로 주세요`); return null; };
    if (o.display != null) { const v = onOff(o.display, '--display'); if (v !== null) patch.display = v ? 'ON' : 'SUSPENSION'; }
    if (o.shopping != null) { const v = onOff(o.shopping, '--shopping'); if (v !== null) patch.shopping = v; }
    if (o.open && o.close) errs.push('--open 과 --close 를 같이 줄 수 없어요');
    if ((o.open || o.close) && o.display != null) errs.push('--open·--close 는 --display 와 같이 쓰지 않아요');
    {   // #1348-A 추가 그림 — 통째(--opt-images) 또는 더하기·빼기·순서(main 이 보관본 목록으로 통째 목록을 만듦) · 둘을 같이 쓰지 않음
        const IMG_RE = /^https:\/\/shop-phinf\.pstatic\.net\/[^\s"'<>]{1,480}$/, ops = o.optImgAdd || o.optImgDel || o.optImgOrder != null;
        if (o.optImages != null && ops) errs.push('--opt-images(통째)와 --opt-image-add·del·order 는 같이 쓰지 않아요');
        else if (o.optImages != null) {
            const list = String(o.optImages).split(',').map(x => x.trim()).filter(Boolean);
            if (list.length > 9) errs.push(`추가 그림은 9장까지예요(${list.length}장)`);
            else if (list.some(u => !IMG_RE.test(u))) errs.push('--opt-images 주소는 upload 가 돌려준 https://shop-phinf.pstatic.net/… 만(먼저 upload)');
            else if (new Set(list).size !== list.length) errs.push('--opt-images 에 같은 주소가 두 번 있어요');
            else patch.optional_images = list;
        }
        for (const u of (o.optImgAdd || [])) if (!IMG_RE.test(String(u || '').trim())) errs.push('--opt-image-add 주소는 upload 가 돌려준 https://shop-phinf.pstatic.net/… 만');
        for (const n of (o.optImgDel || [])) if (!/^\d+$/.test(String(n || '').trim()) || Number(n) < 1) errs.push(`--opt-image-del 「${n}」: show 의 추가 그림 번호(1부터)`);
        if (o.optImgOrder != null && !String(o.optImgOrder).split(',').map(x => x.trim()).filter(Boolean).every(x => /^\d+$/.test(x) && Number(x) >= 1)) errs.push('--opt-image-order 는 「3,1,2」처럼 지금 추가 그림 번호를 쉼표로');
    }
    if (o.repImage != null) {   // #1346 대표 그림 — 주소 꼴만 여기서(같은 스토어 upload 기록인지는 서버가 audit 로)
        const u = String(o.repImage).trim();
        if (!/^https:\/\/shop-phinf\.pstatic\.net\/[^\s"'<>]{1,480}$/.test(u)) errs.push('--rep-image 는 upload 가 돌려준 https://shop-phinf.pstatic.net/… 주소만(먼저 node scripts/desk/naver-detail.js upload <그림 붙은 지시 id>)'); else patch.rep_image = u;
    }
    if (o.asGuide != null) {   // #1203-2 A/S 안내 글만(전화 칸 afterServiceTelephoneNumber 는 안 건드림) · 러너 patch 이름 after_service_guide(워커1 server.js)
        const t = String(o.asGuide).replace(/\\n/g, '\n').replace(/\r/g, '').trim();
        if (!t) errs.push('--as-guide 가 비었어요'); else if (t.length > 200) errs.push(`A/S 안내 글은 200자까지예요(${t.length}자)`); else patch.after_service_guide = t;
    }
    if (o.pageTitle != null || o.tags != null || o.metaDesc != null) {   // #842 검색 설정 — 페이지 제목 · 태그 통째(지금 태그를 다 적어야 남음)
        const seo = {};
        if (o.pageTitle != null) { const t = String(o.pageTitle).trim(); if (!t) errs.push('--page-title 이 비었어요'); else if (t.length > 100) errs.push(`페이지 제목은 100자까지예요(${t.length}자)`); else seo.page_title = t; }
        if (o.metaDesc != null) { const t = String(o.metaDesc).trim(); if (!t) errs.push('--meta-desc 가 비었어요'); else if (t.length > 100) errs.push(`메타 설명은 100자까지예요(${t.length}자)`); else seo.meta_description = t; }   // #1544
        if (o.tags != null) {
            const list = String(o.tags).split(',').map(x => x.trim()).filter(Boolean), out = [];
            for (const raw of list) { const m = /^([^#\s]{1,30})(?:#(\d{1,12}))?$/.exec(raw); if (!m) { errs.push(`--tags 「${raw}」: 「글」 또는 「글#번호」(띄어쓰기 없이 30자까지)`); continue; } out.push(m[2] ? { text: m[1], code: Number(m[2]) } : { text: m[1] }); }
            if (!out.length || out.length > 10) errs.push(`태그는 1~10개예요(${out.length}개)`);
            else if (new Set(out.map(t => t.text)).size !== out.length) errs.push('같은 태그가 두 번 들어 있어요');
            else seo.seller_tags = out;
        }
        if (Object.keys(seo).length) patch.seo = seo;
    }
    if (o.weight != null) {   // #842 무게 — kg 글 → 구간 번호는 WEIGHT_SEQ(우리 상품 실값) · 총용량 = g(우리 상품 전부 g · 다르면 planRows 가 멈춤)
        const t = String(o.weight).trim().replace(/\s*kg$/i, ''), seq = WEIGHT_SEQ[t];
        if (!seq) errs.push(`--weight 는 ${Object.keys(WEIGHT_SEQ).join('·')} kg 중 하나예요(그 밖 무게는 구간 번호를 몰라 스마트스토어센터에서)`);
        else patch.weight = { value: t, value_seq: seq, total: Math.round(Number(t) * 1000) };
    }
    if (o.name != null) { const t = String(o.name).trim(); if (!t) errs.push('상품명이 비었어요'); else if (t.length > NAME_MAX) errs.push(`상품명은 ${NAME_MAX}자까지예요(${t.length}자)`); else patch.name = t; }
    if (!errs.length && !Object.keys(patch).length && !o.open && !o.close && !o.optImgAdd && !o.optImgDel && o.optImgOrder == null) errs.push('바꿀 것을 주세요: --status <판매중|판매중지|품절> · --opt <옵션 id> <칸>=<값> · --add-opt "<이름1>|<이름2>=<추가금>=<재고>" · --sale-price <원> · --name "<글>" · --detail <html파일> · --group-name1 "<묶음 이름>" · --discount <원|n%> · --custom-name <id>=<새 이름> · --weight <kg> · --page-title "<글>" · --tags "<글#번호,글,…>"');
    return { patch, errs };
}

// ── 상세 HTML 전/후 — 같은 앞·뒤를 걷어 바뀐 가운데만 글자로(태그 뺌)
const plain = s => String(s || '').replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
function htmlDelta(a, b) {
    a = String(a || ''); b = String(b || '');
    if (a === b) return null;
    let i = 0; while (i < a.length && i < b.length && a[i] === b[i]) i++;
    let j = 0; while (j < a.length - i && j < b.length - i && a[a.length - 1 - j] === b[b.length - 1 - j]) j++;
    // 태그 한가운데서 잘리면 「<img src=…」가 글자로 보인다 → 잘리는 자리를 태그 경계까지 넓힌다(앞·뒤가 같은 글이라 두 쪽에 같은 폭)
    const lt = a.lastIndexOf('<', i - 1), gt = a.lastIndexOf('>', i - 1);
    if (i > 0 && lt > gt) i = lt;
    const ea = a.length - j, nGt = a.indexOf('>', ea), nLt = a.indexOf('<', ea);
    if (j > 0 && nGt >= 0 && (nLt < 0 || nGt < nLt)) j = Math.max(0, a.length - (nGt + 1));
    const cut = (s, n) => s.length > n ? s.slice(0, n) + '…' : s;
    const imgs = s => (String(s).match(/<img\b[^>]*>/gi) || []).length;
    return { len_before: a.length, len_after: b.length, imgs_before: imgs(a), imgs_after: imgs(b),
        before: cut(plain(a.slice(i, a.length - j)), 160) || '(글자 없음 · 태그만)', after: cut(plain(b.slice(i, b.length - j)), 160) || '(글자 없음 · 태그만)' };
}
// 상세 HTML 의 그림 주소 중 네이버 주소가 아닌 것(upload 로 받은 주소만 넣어야 함)
function foreignImages(html) {
    const out = []; const re = /<img\b[^>]*\bsrc\s*=\s*["']([^"']+)["']/gi; let m;
    while ((m = re.exec(String(html || '')))) { if (!/^https:\/\/([a-z0-9-]+\.)*(pstatic\.net|naver\.net|naver\.com)\//i.test(m[1])) out.push(m[1].slice(0, 120)); }
    return out;
}

// ── 옵션 · 고객 판매가(손님이 내는 값 · 칸 이름은 pay) (계약 #721-B 3: pay = salePrice − 즉시할인(WON value · PERCENT floor(salePrice×value/100)) + 옵션 price)
const combos = j => (((((j || {}).originProduct || {}).detailAttribute || {}).optionInfo || {}).optionCombinations) || [];
const optName = c => [c.optionName1, c.optionName2, c.optionName3, c.optionName4].filter(x => x != null && x !== '').join(' / ') || '(이름 없음)';
function discountOf(j) {
    const m = (((((j || {}).originProduct || {}).customerBenefit || {}).immediateDiscountPolicy || {}).discountMethod) || null;
    return m && m.value != null ? { unitType: m.unitType || null, value: Number(m.value) || 0 } : { unitType: null, value: 0 };
}
function payOf(salePrice, disc, optPrice) {
    const sp = Number(salePrice) || 0, d = disc.unitType === 'PERCENT' ? Math.floor(sp * disc.value / 100) : disc.unitType === 'WON' ? disc.value : 0;
    return sp - d + (Number(optPrice) || 0);
}
function optionTable(j) {
    const sp = ((j || {}).originProduct || {}).salePrice, disc = discountOf(j);
    return combos(j).map(c => ({ id: c.id, name: optName(c), price: c.price == null ? 0 : c.price, stock: c.stockQuantity, usable: c.usable !== false, pay: payOf(sp, disc, c.price) }));
}
// 건들기 전(보관본 자신) 판매 정상 — 서버 npwSaleCheck(before, before) 와 같은 세 조건(가격·상세·그림 칸은 자기 자신이라 늘 같음)
function saleOkSelf(j) {
    const op = (j || {}).originProduct || {}, oc = combos(j), bad = [];
    const stock = oc.length ? oc.reduce((s, c) => s + (Number(c.stockQuantity) || 0), 0) : (Number(op.stockQuantity) || 0);
    if (op.statusType !== 'SALE') bad.push('status');
    // options_usable 은 서버가 「ref 보다 늘었을 때만」 — 자기 자신과 견주면 늘 같음(일부러 숨겨 둔 옵션은 ⚠ 아님)
    if (!(stock > 0)) bad.push('stock');
    return { ok: !bad.length, bad, status: op.statusType || null, stock_total: stock, options_n: oc.length };
}
// 보관본 + patch 의 옵션 재고 합(서버 npwCheckPatch 의 「품절 → 판매」 판정과 같음)
function stockAfter(j, patch) {
    const given = new Map((patch.options || []).filter(x => 'stock' in x).map(x => [String(x.id), x.stock])), oc = combos(j);
    return oc.length ? oc.reduce((s, c) => s + (Number(given.has(String(c.id)) ? given.get(String(c.id)) : c.stockQuantity) || 0), 0) : (Number(((j || {}).originProduct || {}).stockQuantity) || 0);
}
// 판매 정상 한 줄 · expectBad = 일부러 바꾼 칸(판매중지·품절로 바꾸면 status·stock ⚠ 는 정상)
function saleLine(label, s, expectBad) {
    if (!s) return `${label}: 확인 못 함(서버가 판매 정상 칸을 안 줌 — show 로 다시 보기)`;
    const exp = new Set(expectBad || []), real = (s.bad || []).filter(b => !exp.has(b)), mine = (s.bad || []).filter(b => exp.has(b));
    const tail = ` · ${stKo(s.status)} · 재고 합 ${won(s.stock_total)}`;
    if (!real.length) return `${label} ✓${mine.length ? `(일부러 바꾼 칸 = ${mine.map(b => BAD_KO[b] || b).join('·')} · 정상)` : ''}${tail}`;
    return `${label} ⚠ ${real.map(b => BAD_KO[b] || b).join(' · ')}${tail}`;
}
const tenX = (a, b) => { a = Number(a) || 0; b = Number(b) || 0; if (a === b || a <= 0) return false; return b >= a * 10 || b <= a / 10; };

// ── 전/후 표·카드 (before = 보관본 JSON · patch = 바꿀 값)
function planRows(before, patch, opt) {
    const discMax = opt && Number.isFinite(opt.discMax) && opt.discMax > 0.5 ? Math.min(opt.discMax, 0.7) : 0.5;   /* #1260 상품별 할인 상한(설정 naver_discount_over · 없으면 종전 50% · 서버 npwCheckPatch 와 같은 판정) */
    const op = (before && before.originProduct) || {};
    const rows = [], warns = [], stops = [];
    // 옵션·네이버 기준가·상품명(#721 2차) — 바뀐 칸만 · 고객 판매가가 10배 넘게 움직이면 멈춤(0 하나 더·덜 의심)
    if ('options' in patch || 'sale_price' in patch) {
        const disc = discountOf(before), sp0 = op.salePrice, sp1 = 'sale_price' in patch ? patch.sale_price : sp0;
        const byId = new Map(combos(before).map(c => [String(c.id), c])), given = new Map((patch.options || []).map(x => [String(x.id), x]));
        for (const x of (patch.options || [])) {
            const c = byId.get(String(x.id));
            if (!c) { stops.push(`옵션 id ${x.id} 가 이 상품에 없어요 — show 의 옵션 표를 다시 보세요(새 옵션 추가는 3차 · 스마트스토어센터에서)`); continue; }
            const nm = optName(c), ch = [], s0 = stops.length;
            for (const n of [1, 2, 3]) if (('name' + n) in x && x['name' + n] !== (c['optionName' + n] || '')) ch.push([`이름${n}`, c['optionName' + n] || '(빈칸)', x['name' + n]]);
            if ('price' in x && x.price !== (c.price == null ? 0 : c.price)) ch.push(['추가금', won(c.price == null ? 0 : c.price) + '원', won(x.price) + '원']);
            if ('stock' in x) { if (x.stock < 0) stops.push(`옵션 「${nm}」 재고는 0 이상이에요(${x.stock})`); else if (x.stock !== c.stockQuantity) ch.push(['재고', won(c.stockQuantity), won(x.stock)]); }
            if ('usable' in x && x.usable !== (c.usable !== false)) ch.push(['판매', c.usable !== false ? '판매함' : '안 함', x.usable ? '판매함' : '안 함(손님 화면에서 숨김 · 삭제 아님)']);
            if (!ch.length && stops.length === s0) stops.push(`옵션 「${nm}」 는 이미 그 값이에요`);
            for (const [f, b, a] of ch) rows.push({ field: `옵션 「${nm}」(${c.id}) ${f}`, before: b, after: a });
        }
        if ('sale_price' in patch) {
            if (patch.sale_price === sp0) stops.push(`네이버 기준가(센터의 『판매가』)가 이미 ${won(sp0)}원이에요`);
            else { rows.push({ field: '네이버 기준가(센터의 『판매가』)', before: won(sp0) + '원', after: won(patch.sale_price) + '원' }); warns.push('네이버 기준가를 바꾸면 모든 옵션의 고객 판매가가 같이 움직여요(옵션 추가금·할인은 그대로)'); }
        }
        // 고객 판매가 = 옵션마다(네이버 기준가만 바꿔도 전부) · 손님이 내는 돈 기준으로 10배·0원 이하 멈춤
        const payRows = [];
        for (const c of combos(before)) {
            const x = given.get(String(c.id)) || {}, p0 = payOf(sp0, disc, c.price), p1 = payOf(sp1, patch.discount || disc, 'price' in x ? x.price : c.price);   // #773 할인을 같이 바꾸면 새 할인으로
            if (p0 === p1) continue;
            if (p1 <= 0) stops.push(`옵션 「${optName(c)}」 고객 판매가가 ${won(p1)}원이 돼요 — 숫자를 다시 확인해 주세요`);
            else if (tenX(p0, p1)) stops.push(`옵션 「${optName(c)}」 고객 판매가 ${won(p0)} → ${won(p1)}원 = 10배 넘게 바뀌어요 — 숫자를 다시 확인해 주세요`);
            payRows.push({ field: `옵션 「${optName(c)}」 고객 판매가`, before: won(p0) + '원', after: won(p1) + '원' });
        }
        rows.push(...payRows);
        if (disc.unitType && !('discount' in patch)) warns.push(`즉시할인(${disc.unitType === 'PERCENT' ? disc.value + '%' : won(disc.value) + '원'})은 그대로 둬요 — 고객 판매가 = 네이버 기준가 − 즉시할인 + 옵션 추가금${disc.unitType === 'PERCENT' ? '(% 할인의 원 단위 끝자리는 결과 카드의 네이버 값이 정답)' : ''}`);
        if (op.statusType === 'OUTOFSTOCK' && !('status' in patch) && (patch.options || []).some(x => x.stock > 0)) warns.push('지금 품절 상태예요 — 재고를 넣으면 서버가 판매중으로도 같이 돌려요(재고만 넣어 판매 복귀) · 결과 카드의 「건든 뒤 판매 정상」 줄로 확인');
        if ((patch.options || []).some(x => 'name1' in x || 'name2' in x || 'name3' in x)) warns.push('옵션 이름을 바꾸면 자사몰·송장변환 품목 연결이 옛 이름을 찾을 수 있어요 — 자사몰도 맞출 땐 네이버 먼저 → mall-price → mall-sync');
    }
    if ('options_add' in patch) {   // #733-B 새 옵션(서버 npwCheckPatch 와 같은 거절을 먼저)
        const disc = discountOf(before), sp1 = 'sale_price' in patch ? patch.sale_price : op.salePrice, base = payOf(sp1, disc, 0);
        const oc = combos(before), groups = ((((op.detailAttribute || {}).optionInfo || {}).optionCombinationGroupNames) || {});
        const nGroup = Object.keys(groups).filter(k => groups[k]).length || (oc[0] ? [oc[0].optionName1, oc[0].optionName2, oc[0].optionName3].filter(x => x != null && x !== '').length : 0);
        const have = new Set(oc.map(optName)), seen = new Set();
        for (const x of patch.options_add) {
            const nm = [x.name1, x.name2, x.name3].filter(Boolean).join(' / '), n = [x.name1, x.name2, x.name3].filter(Boolean).length;
            if (!oc.length) { stops.push('옵션이 없는 상품엔 새 옵션을 못 붙여요 — 스마트스토어센터에서'); break; }
            if (n !== nGroup) { stops.push(`새 옵션 「${nm}」: 이름 칸이 ${n}개인데 이 상품은 ${nGroup}단이에요 — | 로 ${nGroup}칸 맞춰 주세요(show 의 옵션 표 이름 꼴)`); continue; }
            if (have.has(nm)) { stops.push(`새 옵션 「${nm}」: 같은 이름 옵션이 이미 있어요(숨긴 옵션 포함) — 다시 팔려면 --opt <id> usable=true`); continue; }
            if (seen.has(nm)) { stops.push(`새 옵션 「${nm}」 을 두 번 줬어요`); continue; }
            seen.add(nm);
            const pay = payOf(sp1, disc, x.price);
            if (pay <= 0) { stops.push(`새 옵션 「${nm}」 고객 판매가가 ${won(pay)}원이 돼요 — 추가금을 다시 확인해 주세요`); continue; }
            if (tenX(base, pay)) { stops.push(`새 옵션 「${nm}」 고객 판매가 ${won(pay)}원 = 기본 고객 판매가 ${won(base)}원의 10배 넘게 달라요 — 숫자를 다시 확인해 주세요`); continue; }
            rows.push({ field: `새 옵션 「${nm}」`, before: '(없음)', after: `추가금 ${won(x.price)}원 · 고객 판매가 ${won(pay)}원 · 재고 ${won(x.stock)}` });
        }
        if ('options_order' in patch) {   // #1177 옵션 순서 — 서버 npwCheckPatch 와 같은 거절 · 전/후 줄
            const want = [...oc.map(c => String(c.id)), ...patch.options_add.map((_, i) => 'add:' + i)], got = patch.options_order.map(String);
            const label = t => { const m = /^add:(\d+)$/.exec(t); if (m) { const x = patch.options_add[Number(m[1])]; return x ? `${[x.name1, x.name2, x.name3].filter(Boolean).join(' / ')}(새)` : t; } const c = oc.find(y => String(y.id) === t); return c ? optName(c) + (c.usable === false ? '(숨김)' : '') : t; };
            const bad = got.filter(t => !want.includes(t)), dup = got.filter((t, i) => got.indexOf(t) !== i);
            if (bad.length) stops.push(`옵션 순서에 이 상품에 없는 것: ${bad.map(t => t.replace(/^add:(\d+)$/, (m, n) => '+' + (Number(n) + 1))).join(', ')} — 옵션 id 는 show 의 옵션 표 · 새 옵션은 +1 ~ +${patch.options_add.length}`);
            else if (dup.length) stops.push(`옵션 순서에 두 번 들어간 것: ${dup.map(label).join(', ')}`);
            else if (got.length !== want.length) stops.push(`옵션 순서는 지금 옵션 ${oc.length}개(숨김 포함) + 새 옵션 ${patch.options_add.length}개 = ${want.length}개를 모두 적어요(빠진 것: ${want.filter(t => !got.includes(t)).map(label).join(', ')})`);
            else {
                rows.push({ field: '옵션 화면 순서', before: oc.map(c => optName(c) + (c.usable === false ? '(숨김)' : '')).join(' → '), after: got.map(label).join(' → ') });
                warns.push('옵션 순서 = 손님 옵션 목록 순서(정렬 「등록순」 상품 · 보낸 배열 순서) · 되돌리기(revert) = 보관본 순서 + 새 옵션 숨김');
            }
        } else warns.push('새 옵션은 옵션 목록 맨 끝에 붙어요(순서를 정하려면 --opt-order) · 되돌리기(revert) = 새 옵션을 숨김(판매 안 함 · 삭제 아님)');
        warns.push('자사몰(카페24) 옵션은 관리자 화면에서 따로 만들어야 해요 · 송장변환 품목 연결(단가표 이름)도 확인');
        if (op.statusType === 'OUTOFSTOCK' && patch.options_add.some(x => x.stock > 0) && !('status' in patch)) warns.push('지금 품절 상태예요 — 재고 있는 옵션을 붙이면 서버가 판매중으로도 같이 돌려요');
    }
    if ('options_order' in patch && !('options_add' in patch)) {   // #1258 옵션 추가 없이 순서만(서버 npwCheckPatch 와 같은 거절 · 전/후 줄 · 조합 내용은 그대로 자리만)
        const oc = combos(before), want = oc.map(c => String(c.id)), got = patch.options_order.map(String);
        const label = t => { const c = oc.find(y => String(y.id) === t); return c ? optName(c) + (c.usable === false ? '(숨김)' : '') : t; };
        const bad = got.filter(t => !want.includes(t)), dup = got.filter((t, i) => got.indexOf(t) !== i);
        if (!oc.length) stops.push('옵션이 없는 상품이에요 — 순서를 바꿀 것이 없어요');
        else if (bad.length) stops.push(`옵션 순서에 이 상품에 없는 것: ${bad.join(', ')} — 옵션 id 는 show 의 옵션 표`);
        else if (dup.length) stops.push(`옵션 순서에 두 번 들어간 것: ${dup.map(label).join(', ')}`);
        else if (got.length !== want.length) stops.push(`옵션 순서는 지금 옵션 ${oc.length}개(숨김 포함)를 모두 적어요(빠진 것: ${want.filter(t => !got.includes(t)).map(label).join(', ')})`);
        else if (JSON.stringify(got) === JSON.stringify(want)) stops.push('옵션 순서가 지금과 같아요 — 바꿀 것이 없어요');
        else {
            rows.push({ field: '옵션 화면 순서', before: oc.map(c => optName(c) + (c.usable === false ? '(숨김)' : '')).join(' → '), after: got.map(label).join(' → ') });
            warns.push('옵션 순서만 바꿔요(이름·추가금·재고·판매 여부 그대로) · 손님 옵션 목록 순서 = 보낸 배열 순서(정렬 「등록순」 상품) · 되돌리기(revert) = 보관본 순서');
        }
    }
    if ('group_names' in patch) {   // #773 옵션 묶음 이름(주문서 옵션 글 앞부분)
        const g = ((((op.detailAttribute || {}).optionInfo || {}).optionCombinationGroupNames) || {});
        for (const [k, v] of Object.entries(patch.group_names)) {
            const n = k.slice(4), cur = g['optionGroupName' + n];
            if (typeof cur !== 'string' || !cur.trim()) stops.push(`이 상품엔 옵션 묶음 ${n}번이 없어요(묶음 추가는 스마트스토어센터에서)`);
            else if (cur === v) stops.push(`묶음 이름 ${n}번이 이미 「${v}」 예요`);
            else rows.push({ field: `옵션 묶음 이름 ${n}번`, before: cur, after: v });
        }
        warns.push('묶음 이름은 주문서 옵션 글 「묶음: 값 / 묶음: 값」 의 앞부분이에요 — 송장변환 매칭·발송안내 연결이 이 글자를 읽어서, 아래 영향 점검을 「바꾼 뒤 이름」으로 봤어요 · 바꾼 뒤 들어오는 주문부터 새 글자');
    }
    if ('discount' in patch) {   // #773 즉시할인 — 고객 판매가 줄을 꼭 보여 줌 · 네이버 기준가 대비 50% 넘으면 멈춤(대표 기준 · 서버도 거절)
        const d0 = discountOf(before), d1 = patch.discount, sp1 = 'sale_price' in patch ? patch.sale_price : op.salePrice;
        const txt = d => !d.unitType ? '(없음)' : d.unitType === 'PERCENT' ? `${d.value}%` : `${won(d.value)}원`;
        const off = d1.unitType === 'PERCENT' ? Math.floor((Number(sp1) || 0) * d1.value / 100) : d1.value, rate = Number(sp1) > 0 ? off / Number(sp1) : 1;
        const pol0 = ((((before || {}).originProduct || {}).customerBenefit || {}).immediateDiscountPolicy);   // #1348-B 즉시할인 칸이 아예 없으면 처음 걸기(기간 없이) · 칸은 있는데 할인 값이 없으면 센터
        if (!d0.unitType && pol0 != null) stops.push('즉시할인 칸이 있는데 할인 값이 없어요(모바일 할인만 등) — 스마트스토어센터에서');
        else if (d0.unitType && d0.unitType === d1.unitType && d0.value === d1.value) stops.push(`즉시할인이 이미 ${txt(d1)} 예요`);
        else if (d1.unitType === 'PERCENT' && d1.value > 99) stops.push('할인 % 는 99 까지예요');
        else if (rate > discMax) stops.push(`할인이 네이버 기준가(센터의 『판매가』) ${won(sp1)}원의 ${Math.round(rate * 1000) / 10}% 예요 — ${Math.round(discMax * 100)}% 넘는 할인은 안 받아요(대표 기준${discMax > 0.5 ? ' · 이 상품만 올려 둔 상한' : ''})`);
        else {
            rows.push({ field: '즉시할인', before: txt(d0), after: `${txt(d1)}(네이버 기준가의 ${Math.round(rate * 1000) / 10}%)` });
            if (!d0.unitType) warns.push('지금 즉시할인이 없는 상품에 처음 걸어요 — 기간 없이(끝날 때까지 계속) · 되돌리기 = revert(할인 칸째 뺌)');
            if (!('options' in patch) && !('sale_price' in patch)) {   // 옵션·기준가 블록이 안 돌았으면 고객 판매가 줄은 여기서(모든 옵션)
                const oc = combos(before);
                for (const c of (oc.length ? oc : [{ price: 0, _one: true }])) {
                    const p0 = payOf(op.salePrice, d0, c.price), p1 = payOf(sp1, d1, c.price);
                    if (p0 === p1) continue;
                    if (p1 <= 0) stops.push(`${c._one ? '상품' : '옵션 「' + optName(c) + '」'} 고객 판매가가 ${won(p1)}원이 돼요`);
                    rows.push({ field: `${c._one ? '상품' : '옵션 「' + optName(c) + '」'} 고객 판매가`, before: won(p0) + '원', after: won(p1) + '원' });
                }
            }
            if (d1.unitType === 'PERCENT') warns.push('% 할인의 원 단위 끝자리는 결과 카드의 네이버 값이 정답이에요');
            warns.push('즉시할인을 바꾸면 모든 옵션의 고객 판매가가 같이 움직여요 — 자사몰(카페24 고객 판매가)·쿠팡은 따로 맞춰야 해요(mall-price · coupang-item)');
        }
    }
    if ('custom_options' in patch) {   // #773 입력형 옵션(손님이 직접 적는 칸 · optionCustom) 이름
        const cu = ((((op.detailAttribute || {}).optionInfo || {}).optionCustom) || []);
        for (const x of patch.custom_options) {
            const c = cu.find(y => String(y.id) === String(x.id));
            if (!c) { stops.push(`입력형 옵션 id ${x.id} 가 이 상품에 없어요 — show 의 입력형 옵션 표를 보세요`); continue; }
            if (c.groupName === x.name) { stops.push(`입력형 옵션 「${c.groupName}」 는 이미 그 이름이에요`); continue; }
            rows.push({ field: `입력형 옵션(${c.id})`, before: c.groupName, after: x.name });
        }
        warns.push('입력형 옵션 이름은 손님이 적는 칸의 제목이에요 — 이미 들어온 주문의 글은 그대로');
    }
    if ('name' in patch) {
        const chn = ((before || {}).smartstoreChannelProduct || {}).channelProductName, cur = chn || op.name;
        if (patch.name === cur) stops.push('상품명이 이미 그 글이에요');
        else { rows.push({ field: '상품명', before: cur, after: patch.name }); if (chn) warns.push('채널 상품명이 따로 있어 둘 다 같은 글로 바꿔요'); }
    }
    if ('detail_html' in patch) {
        // #720-D 실시험(10/17): 네이버 API 가 상세의 스마트에디터 편집 자료(script 블록)·그림 링크 속성·style 을 걸러 저장 → 원본 그대로 되돌리기 불가 · 서버 잠금(detail_enabled)
        warns.push('API 로 상세를 저장하면 네이버가 스마트에디터 편집 자료를 걸러 — 그 뒤 센터에선 「HTML 작성」으로만 열려요(블록 편집 X · 손님 화면 동일) · 되돌리기도 원본 바이트 그대로는 안 됨 · 그 뒤 상세 수정은 창구에 말로');
        const d = htmlDelta(op.detailContent, patch.detail_html);
        if (d) rows.push({ field: '상세', before: `${won(d.len_before)}자 · 그림 ${d.imgs_before}장 · 「${d.before}」`, after: `${won(d.len_after)}자 · 그림 ${d.imgs_after}장 · 「${d.after}」` });
        const fi = foreignImages(patch.detail_html);
        if (fi.length) warns.push(`상세 HTML 에 네이버 주소가 아닌 그림 ${fi.length}개 — upload 로 받은 주소로 바꾸세요: ` + fi.slice(0, 3).join(' · '));
        if (d && d.imgs_after < d.imgs_before) warns.push(`그림이 ${d.imgs_before}장 → ${d.imgs_after}장으로 줄어요 — 일부러 뺀 것인지 확인`);
    }
    // #1335-A 전시 상태 · 네이버쇼핑 노출(서버 npwCheckPatch 와 같은 거절을 먼저) + 여는 쪽이면 「열기 전 점검」
    const ch0 = (before && before.smartstoreChannelProduct) || {}, dispKo = v => v === 'ON' ? '전시 중' : v === 'SUSPENSION' ? '전시 중지' : v == null ? '(없음)' : String(v);
    if ('display' in patch) {
        const cur = ch0.channelProductDisplayStatusType;
        if (!['ON', 'SUSPENSION'].includes(cur)) stops.push(`지금 전시 상태가 ${dispKo(cur)} 라 여기서 못 바꿔요 — 스마트스토어센터에서`);
        else if (cur === patch.display) stops.push(`이미 ${dispKo(cur)} 이에요`);
        else rows.push({ field: '전시 상태', before: dispKo(cur), after: dispKo(patch.display) });
    }
    if ('shopping' in patch) {
        const cur = ch0.naverShoppingRegistration;
        if (typeof cur !== 'boolean') stops.push('이 상품엔 네이버쇼핑 노출 칸이 없어요 — 스마트스토어센터에서');
        else if (cur === patch.shopping) stops.push(`네이버쇼핑 노출이 이미 ${cur ? '켜져' : '꺼져'} 있어요`);
        else { rows.push({ field: '네이버쇼핑 노출', before: cur ? '켬' : '끔', after: patch.shopping ? '켬' : '끔' }); if (patch.shopping && opt && opt.biz) warns.push('직영몰 상품은 지금 전부 네이버쇼핑 노출이 꺼져 있어요 — 켜는 것이 맞는지 요청자에게 확인'); }
    }
    if (patch.display === 'ON' || patch.status === 'SALE' && op.statusType === 'SUSPENSION') {   // 손님에게 보이게 되는 변경 = 열기 전 점검(멈출 것 · 알릴 것)
        // 점검은 「이 apply 가 끝난 뒤 모습」으로 센다 = 보관본 위에 같은 patch 의 옵션(재고·판매·추가금)·새 옵션·네이버 기준가·할인·상세·태그를 얹은 값(재고를 넣으며 여는 것은 통과 · 재고를 0 으로 만들며 여는 것은 멈춤)
        const given = new Map((patch.options || []).map(x => [String(x.id), x]));
        const oc = combos(before).map(c => { const x = given.get(String(c.id)) || {}; return { usable: 'usable' in x ? x.usable !== false : c.usable !== false, stockQuantity: 'stock' in x ? x.stock : c.stockQuantity, price: 'price' in x ? x.price : c.price }; })
            .concat((patch.options_add || []).map(x => ({ usable: true, stockQuantity: x.stock == null ? 99999 : x.stock, price: x.price })));
        const sell = oc.filter(c => c.usable !== false), disc = patch.discount || discountOf(before), det = String(('detail_html' in patch ? patch.detail_html : op.detailContent) || ''), sp1 = 'sale_price' in patch ? patch.sale_price : op.salePrice;
        const seo0 = ((op.detailAttribute || {}).seoInfo) || {}, seo = { sellerTags: patch.seo && 'seller_tags' in patch.seo ? patch.seo.seller_tags : seo0.sellerTags, pageTitle: patch.seo && 'page_title' in patch.seo ? patch.seo.page_title : seo0.pageTitle };
        const stockSum = oc.length ? sell.reduce((s, c) => s + (Number(c.stockQuantity) || 0), 0) : (Number(op.stockQuantity) || 0);
        const pays = sell.map(c => payOf(sp1, disc, c.price)).filter(n => Number.isFinite(n));
        const willSale = (('status' in patch) ? patch.status : op.statusType) === 'SALE', willShow = (('display' in patch) ? patch.display : ch0.channelProductDisplayStatusType) === 'ON';
        if (oc.length && !sell.length) stops.push('판매하는 옵션이 하나도 없어요 — 옵션부터(--opt <id> usable=true)');
        if (!(stockSum > 0)) stops.push('재고 합이 0 이에요 — 열어도 품절로 보여요 · 재고부터 넣기(--opt <id> stock=<수>)');
        if (det.replace(/<[^>]*>/g, '').trim().length < 10 && !/<img\b/i.test(det)) stops.push('상세가 비어 있어요 — 상세부터 넣기(draft·--detail)');
        if (!(((op.images || {}).representativeImage || {}).url)) stops.push('대표 그림이 없어요 — 스마트스토어센터에서');
        if (pays.some(n => n <= 0)) stops.push('고객 판매가가 0원 이하인 옵션이 있어요 — 가격부터 확인');
        warns.push(`열기 전 점검: 옵션 ${oc.length}개 중 판매 ${sell.length}개 · 재고 합 ${won(stockSum)} · 고객 판매가 ${pays.length ? won(Math.min(...pays)) + '~' + won(Math.max(...pays)) + '원' : won(payOf(sp1, disc, 0)) + '원'} · 상세 ${won(det.length)}자·그림 ${(det.match(/<img\b/gi) || []).length}장 · 태그 ${(seo.sellerTags || []).length}개 · 페이지 제목 ${seo.pageTitle ? '있음' : '없음'}`);
        if (!(seo.sellerTags || []).length || !seo.pageTitle) warns.push('태그·페이지 제목이 비어 있어요(새로 등록한 상품은 비어서 등록돼요) — 넣고 여는 것을 권해요(--tags·--page-title)');
        if (willShow && !willSale) warns.push(`전시는 켜지만 판매 상태가 ${stKo(('status' in patch) ? patch.status : op.statusType)} 예요 — 손님이 살 수 있게 하려면 판매중도 같이(--open)`);
        if (willSale && !willShow) warns.push('판매중이 되지만 전시가 꺼져 있어 손님에게는 안 보여요 — 보이게 하려면 --open');
        if (willShow && willSale) warns.push('🔴 적용하면 손님에게 바로 보이고 주문이 들어올 수 있어요 — 가격·옵션·상세가 맞는지 위 표로 확인한 뒤 진행');
    }
    if ('status' in patch) {
        const cur = op.statusType;
        if (patch.status === cur) stops.push(`이미 ${stKo(cur)} 상태예요`);
        // 품절 → 판매중 = 보관본 재고가 있을 때만(서버 npwCheckPatch 와 같음) · 재고 0 이면 옵션 재고를 넣는 것으로(--opt <id> stock=<수>)
        else if (patch.status === 'SALE' && cur === 'OUTOFSTOCK' && !(stockAfter(before, patch) > 0)) stops.push('품절 → 판매중은 재고가 있어야 해요 — 재고가 0 이라 옵션 재고를 같이 넣어 주세요: --opt <옵션 id> stock=<수>(재고 수는 요청하신 분께 되묻기)');
        else if (patch.status === 'OUTOFSTOCK' && (patch.options || []).some(x => 'stock' in x)) stops.push('품절과 옵션 재고를 같이 바꿀 수 없어요(품절 = 옵션 재고 전부 0)');
        else if (!(STATUS_MOVES[cur] || []).includes(patch.status)) stops.push(`${stKo(cur)} → ${stKo(patch.status)} 는 바꿀 수 없어요`);
        else {
            rows.push({ field: '판매 상태', before: stKo(cur), after: stKo(patch.status) });
            if (Object.keys(patch).length === 1) warns.push('상태만 바꿈 · 상세 무접촉');
            const oc = combos(before);
            if (patch.status === 'OUTOFSTOCK') warns.push(`품절로 바꾸면 네이버가 재고를 0 으로 만들어요${oc.length ? ` — 옵션 ${oc.length}개 재고가 전부 0 · 원래 재고로 돌리는 길은 revert(보관본 재고로 되돌림)` : ''}`);
        }
    }
    if ('rep_image' in patch) {   // #1346 대표 그림 — 전/후 주소 · 손님 화면 목록·검색 썸네일이 바뀜
        const cur = ((op.images || {}).representativeImage || {}).url || '';
        if (!cur) stops.push('이 상품엔 지금 대표 그림이 없어요 — 스마트스토어센터에서');
        else if (cur === patch.rep_image) stops.push('대표 그림이 이미 그 주소예요');
        else { rows.push({ field: '대표 그림', before: cur, after: patch.rep_image });
            warns.push('대표 그림을 바꾸면 스토어·네이버쇼핑 목록과 검색 썸네일이 바뀌어요(추가 그림·상세는 그대로) · 권장 = 정사각 1000×1000 안팎 · jpg·png · 되돌리기 = revert(보관본 그림을 다시 올려 넣음)'); }
    }
    if ('optional_images' in patch) {   // #1348-A 추가 그림 — 전/후 목록(번호 · 주소 끝) · 새로 들어가는 장 수
        const cur = ((op.images || {}).optionalImages || []).map(x => (x && x.url) || ''), nu = patch.optional_images, rep = ('rep_image' in patch ? patch.rep_image : ((op.images || {}).representativeImage || {}).url) || '';
        const lab = l => l.length ? l.map((u, i) => `${i + 1}. …${String(u).slice(-28)}`).join(' / ') : '(없음)';
        if (nu.length > 9) stops.push(`추가 그림은 9장까지예요(${nu.length}장)`);
        else if (JSON.stringify(nu) === JSON.stringify(cur)) stops.push('추가 그림이 지금과 같아요(주소·순서)');
        else if (rep && nu.includes(rep)) stops.push('대표 그림과 같은 주소를 추가 그림에 넣을 수 없어요');
        else {
            rows.push({ field: `추가 그림(${cur.length}장 → ${nu.length}장)`, before: lab(cur), after: lab(nu) });
            const added = nu.filter(u => !cur.includes(u)).length, gone = cur.filter(u => !nu.includes(u)).length;
            warns.push(`추가 그림 = 새로 ${added}장 · 빠짐 ${gone}장${added ? ' · 새 주소는 upload 로 받은 것만 서버가 받아요' : ''} · 대표 그림·상세는 그대로 · 되돌리기 = revert(빠진 그림은 보관본에서 다시 올려 넣음)`);
        }
    }
    if ('after_service_guide' in patch) {   // #1203-2 A/S 안내 — 전/후
        const cur = ((op.detailAttribute || {}).afterServiceInfo || {}).afterServiceGuideContent || '';
        if (cur === patch.after_service_guide) stops.push('A/S 안내 글이 이미 그 글이에요'); else rows.push({ field: 'A/S 안내', before: cur || '(없음)', after: patch.after_service_guide });
    }
    if ('seo' in patch) {   // #842 검색 설정 — 전/후
        const cur = (op.detailAttribute || {}).seoInfo, so = patch.seo, tl = ts => (ts || []).map(t => t.text + (t.code != null ? '#' + t.code : '')).join(', ');
        if (!cur) stops.push('이 상품엔 검색 설정(seoInfo)이 없어요 — 스마트스토어센터에서');
        else {
            if ('page_title' in so) { if (so.page_title === cur.pageTitle) stops.push('페이지 제목이 이미 그 글이에요'); else rows.push({ field: '검색 페이지 제목', before: cur.pageTitle || '(없음)', after: so.page_title }); }
            if ('meta_description' in so) { if (so.meta_description === cur.metaDescription) stops.push('메타 설명이 이미 그 글이에요'); else rows.push({ field: '검색 메타 설명', before: cur.metaDescription || '(없음)', after: so.meta_description }); }   // #1544
            if ('seller_tags' in so) {
                if (tl(so.seller_tags) === tl(cur.sellerTags)) stops.push('태그가 이미 그대로예요');
                else { rows.push({ field: '판매자 태그', before: tl(cur.sellerTags) || '(없음)', after: tl(so.seller_tags) });
                    const gone = (cur.sellerTags || []).filter(t => !so.seller_tags.some(x => x.text === t.text)).map(t => t.text); if (gone.length) warns.push('빠지는 태그: ' + gone.join(', '));
                    const raw = so.seller_tags.filter(t => t.code == null).map(t => t.text); if (raw.length) warns.push('번호 없는 태그(직접 입력 · 네이버 태그 사전 밖일 수 있음): ' + raw.join(', ')); }
            }
        }
    }
    if ('weight' in patch) {   // #842 무게 — kg 칸 하나 + 단위가격 총용량(g)
        const da = op.detailAttribute || {}, at = (da.productAttributes || []).filter(x => x && x.attributeRealValueUnitCode === 'A02002' && x.attributeRealValue != null), u = da.unitCapacity, w = patch.weight;
        if (at.length !== 1) stops.push('이 상품엔 kg 무게 칸이 하나가 아니에요 — 무게는 스마트스토어센터에서');
        else if (!u || u.totalCapacityValue == null || u.indicationUnit !== 'g') stops.push('단위가격 총용량이 g 단위가 아니에요 — 무게는 스마트스토어센터에서');
        else if (at[0].attributeRealValue === w.value && at[0].attributeValueSeq === w.value_seq && u.totalCapacityValue === w.total) stops.push(`무게가 이미 ${w.value}kg 예요`);
        else {
            rows.push({ field: '상품 무게(상품 속성)', before: at[0].attributeRealValue + 'kg', after: w.value + 'kg' });
            rows.push({ field: '단위가격 총용량', before: u.totalCapacityValue + 'g', after: w.total + 'g' });
            warns.push(`무게는 기준 옵션(추가금 0) 무게와 같게 · 단위가격(${u.unitCapacity || 100}g당)은 네이버가 고객 판매가 ÷ 총용량으로 다시 셈`);
        }
    }
    // #1179 품절 유지 저장 — 지금 품절 · 상태 안 바꿈 · 통째 저장 칸 있음 · 저장 뒤 재고 합 0(서버 stayOut 과 같은 조건)
    if (op.statusType === 'OUTOFSTOCK' && !('status' in patch) && PUT_KEYS.some(k => k in patch) && stockAfter(before, patch) + (patch.options_add || []).reduce((s, x) => s + (Number(x.stock) || 0), 0) === 0)
        warns.push('품절 유지 저장(재고 0) — 손님은 계속 품절 · 서버가 바디 상태만 SALE 로 보내고(품절 바디는 네이버가 400) 다시 읽어 품절인지 확인해요 · 판매를 열려면 재고를 넣거나 --status 판매중(#1179)');
    return { rows: stops.length ? [] : rows, warns, stops };
}
// 통째 PUT 을 타는 patch(서버 usesPut 과 같음) — 설정 'naver_product_write'.put_enabled 가 true 일 때만 서버가 받음(#721-B · 판매중지·재개는 늘 열림)
const PUT_KEYS = ['detail_html', 'sale_price', 'name', 'options', 'options_add', 'group_names', 'discount', 'custom_options', 'weight', 'seo', 'after_service_guide', 'display', 'shopping', 'rep_image', 'optional_images'];   // 서버 NPW_PUT_KEYS 와 같게(#773 · #842 · #1346 · #1348-A)
const PUT_LOCK_TEXT = '통째 수정은 대표 확정 대기 — 지금은 판매중지/재개만';
function usesPut(before, patch) {
    const st = (((before || {}).originProduct) || {}).statusType;
    return PUT_KEYS.some(k => k in patch) || patch.status === 'OUTOFSTOCK' || (patch.status === 'SALE' && st === 'OUTOFSTOCK');
}
// 그림 링크(#724 · 대표 결정 바뀜 10/17: 창구가 일반 링크로 살려 보냄) — 보낸 수 · 다시 읽은 상세에 남은 수 · 모자라면 센터에서 수기
function linkLine(res) {
    const n = Number(res && res.links_converted) || 0, m = Number(res && res.links_after) || 0;
    if (!(n > 0)) return null;
    return `그림 링크 ${n}개 일반 링크로 보냄 · 남은 ${m}개${m < n ? ` — 안 살아난 ${n - m}개는 스마트스토어센터(스마트에디터)에서 다시 걸어 주세요` : ''}`;
}
// 통째 저장 때 네이버가 상세의 편집기 자료를 걸러 다시 저장한 것(서버 detail_filtered · #724) = 예상된 변화 · 손님 화면 동일
const DETAIL_PATH = 'originProduct.detailContent';
const FILTERED_LINE = '상세는 네이버가 편집기 자료를 걸러 다시 저장(예상된 변화 · 손님 화면 동일)';
const notDetail = (paths, res) => (paths || []).filter(p => !(res && res.detail_filtered === true && (p === DETAIL_PATH || String(p).startsWith(DETAIL_PATH + '.'))));
// create --opt-name1 "이름1|이름2=추가금" → 계약 options[{ name1, name2?, name3?, price, stock? }]
function parseNewOpts(list, stock) {
    const opts = [], errs = [];
    for (const raw of (list || [])) {
        const m = /^([^=]*)(?:=([\s\S]*))?$/.exec(String(raw == null ? '' : raw).trim());
        const names = (m ? m[1] : '').split('|').map(x => x.trim());
        if (!names[0]) { errs.push(`옵션 「${raw}」: 이름이 비었어요`); continue; }
        if (names.length > 3) { errs.push(`옵션 「${raw}」: 이름 칸은 3개까지(| 로 나눔)`); continue; }
        if (names.some(x => !x)) { errs.push(`옵션 「${raw}」: | 사이가 비었어요`); continue; }
        if (names.some(x => x.length > 50)) { errs.push(`옵션 「${raw}」: 이름 칸은 50자까지`); continue; }
        const price = m && m[2] != null ? toInt(m[2]) : 0;   // 「=」 뒤는 정수만(1.5·글자 = 거절)
        if (price == null) { errs.push(`옵션 「${raw}」: 추가금은 정수예요`); continue; }
        const one = { name1: names[0], price };
        if (names[1]) one.name2 = names[1];
        if (names[2]) one.name3 = names[2];
        if (stock != null) one.stock = stock;
        opts.push(one);
    }
    if (opts.length > OPT_MAX) errs.push(`옵션은 ${OPT_MAX}개까지예요(${opts.length}개)`);
    if (new Set(opts.map(x => x.name3 ? 3 : x.name2 ? 2 : 1)).size > 1) errs.push('옵션마다 이름 칸 수(| 개수)가 같아야 해요');
    return { opts, errs };
}
const HIDDEN_LINE = '손님에게 안 보임(판매중지·전시중지·쇼핑 미노출) — 열기는 센터에서';
// 서버 options_table → 카드 줄(바뀐 칸만 · 고객 판매가 포함)
function optionRows(table) {
    const F = { name: '이름', price: '추가금', stock: '재고', usable: '판매', pay: '고객 판매가' };
    const fmt = (k, v) => v == null ? '(없음)' : k === 'usable' ? (v ? '판매함' : '안 함') : (k === 'price' || k === 'pay') ? won(v) + '원' : k === 'stock' ? won(v) : String(v);
    const rows = [];
    for (const t of (table || [])) for (const k of (t.changed || [])) rows.push({ field: `옵션 「${(t.before || {}).name || t.id}」(${t.id}) ${F[k] || k}`, before: fmt(k, (t.before || {})[k]), after: fmt(k, (t.after || {})[k]) });
    return rows;
}
// 일부러 바꿔서 sale_ok 가 bad 로 잡히는 게 정상인 칸
function expectBad(patch) {
    const e = [];
    if (patch.status === 'SUSPENSION' || patch.status === 'OUTOFSTOCK') e.push('status');
    if (patch.status === 'OUTOFSTOCK' || (patch.options || []).some(x => x.stock === 0)) e.push('stock');
    if ((patch.options || []).some(x => x.usable === false)) e.push('options_usable');
    if ('detail_html' in patch) e.push('detail');
    return e;
}
// 품절 → 판매에서 PUT 은 나갔는데 판매중이 아님 = 그 상태를 사람 말로(재고 되돌림 여부를 나눠)
function halfSale(res) {
    if (!res || res.status_now == null || res.status_now === 'SALE') return null;
    if (res.stock_restored === true) return `재고는 돌아왔어요(재고 합 ${won(res.stock_total_now)}) · 상태만 아직 ${stKo(res.status_now)} — 스마트스토어센터에서 판매중으로 눌러 주세요(재고는 이미 있음) · 창구에서 다시 보내지 않기`;
    if (res.stock_restored === false) return `재고가 0 이라 아직 ${stKo(res.status_now)} — 옵션 재고를 넣어야 팔려요(--opt <옵션 id> stock=<수> · 재고 수는 되묻기)`;
    return `아직 ${stKo(res.status_now)} 상태예요 — show 로 지금 값을 확인해 주세요`;
}
// ── #736 미리보기 · 상세 초안
async function makePreview(deps, before, after, name) {
    try { const files = await (deps.renderPreview || require('./_preview.js').renderCompare)({ before, after, name, widths: [860, 390] }); return { files: files.map(x => x.file) }; }
    catch (e) { return { error: String((e && e.message) || e).slice(0, 120) }; }
}
const escHtml = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const NAVER_IMG = /^https:\/\/([a-z0-9-]+\.)*(pstatic\.net|naver\.net)\//i;
const IMG_EXT = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.gif': 'image/gif', '.bmp': 'image/bmp' };
const UP_BATCH = 3, UP_MAX_BYTES = 10 * 1024 * 1024;
// 재료 그림 → 네이버 주소 { map: 재료 → 주소 } · 네이버 주소는 그대로 · 같은 내용(sha1)은 전에 올린 주소를 다시 씀(초안 고칠 때 또 안 올림)
async function draftUpload(list, orderId, R, deps) {
    const crypto = require('crypto'), map = {}; let uploaded = 0, cached = 0, kept = 0;
    const cacheFile = path.join(TMP, 'uploaded.json'); let cache = {};
    try { cache = JSON.parse(fs.readFileSync(cacheFile, 'utf8')); } catch (_) { cache = {}; }
    const need = [];
    for (const src of [...new Set(list)]) {
        const t = String(src).trim();
        if (NAVER_IMG.test(t)) { map[src] = t; kept++; continue; }
        let buf, name;
        try {
            if (/^https:\/\//i.test(t)) { const r = await (deps.fetch || fetch)(t); if (!r.ok) throw new Error('받기 실패 ' + r.status); buf = Buffer.from(await r.arrayBuffer()); name = path.basename(new URL(t).pathname) || 'image.jpg'; }
            else if (/^http:\/\//i.test(t)) return { error: `https 주소만 받아요: ${t.slice(0, 80)}` };
            else { buf = (deps.readFileBuf || fs.readFileSync)(t); name = path.basename(t); }
        } catch (e) { return { error: `그림을 못 읽었어요(${String(t).slice(0, 80)}): ${String(e.message || e).slice(0, 80)}` }; }
        let ext = path.extname(name).toLowerCase(); if (!IMG_EXT[ext]) ext = buf[0] === 0x89 ? '.png' : buf[0] === 0x47 ? '.gif' : buf[0] === 0x42 ? '.bmp' : '.jpg';
        if (buf.length > UP_MAX_BYTES) return { error: `그림 한 장이 10MB 를 넘어요(${name}) — 줄여서 다시` };
        const h = crypto.createHash('sha1').update(buf).digest('hex');
        if (cache[h]) { map[src] = cache[h]; cached++; continue; }
        need.push({ src, h, file: { name: 'akkome-' + h.slice(0, 10) + ext, mime: IMG_EXT[ext], b64: buf.toString('base64') }, size: buf.length });
    }
    const done = [];
    for (let i = 0; i < need.length;) {   // 3장씩 · 합 10MB 안
        const batch = []; let bytes = 0;
        while (i < need.length && batch.length < UP_BATCH && bytes + need[i].size <= UP_MAX_BYTES) { bytes += need[i].size; batch.push(need[i++]); }
        if (!batch.length) batch.push(need[i++]);
        const res = await R.send({ op: 'upload_image', order_id: orderId, files: batch.map(x => x.file), created_by: await R.orderBy(orderId) }, 180000);
        if (!res.ok || (res.urls || []).length !== batch.length) {
            const old = /order_ids/.test(String(res.error || ''));
            return { error: res.error || '그림 올리기 실패', done, note: old ? '서버가 아직 파일 올리기(files)를 몰라요 — 총괄에게(#736 서버 한 줄)' : '그림 올리기 실패 — 위 error 그대로 · 상세는 안 바꿨어요' };
        }
        batch.forEach((x, k) => { map[x.src] = res.urls[k]; cache[x.h] = res.urls[k]; done.push(res.urls[k]); uploaded++; });
        try { fs.mkdirSync(TMP, { recursive: true }); fs.writeFileSync(cacheFile, JSON.stringify(cache)); } catch (_) { }
    }
    return { map, uploaded, cached, kept, done };
}
// 재료 → 상세 HTML(가운데 정렬 · 그림 = 폭 맞춤 · 글 = 그림 밖 HTML 글(그림 속 글자 아님) · 빈 줄 = 단락)
function draftHtml(parts, map) {
    const out = ['<div style="max-width:860px;margin:0 auto;text-align:center">'];
    for (const p of parts) {
        if (p.img) {
            const img = `<img src="${escHtml(map[p.img])}" alt="" style="max-width:100%;height:auto;display:block;margin:0 auto">`;
            out.push(`<p style="margin:0">${p.link ? `<a href="${escHtml(String(p.link).trim())}" rel="noopener">${img}</a>` : img}</p>`);
        } else if (p.text != null) {
            for (const para of String(p.text).split(/\n\s*\n/).map(x => x.trim()).filter(Boolean))
                out.push(`<p style="margin:28px 16px;font-size:17px;line-height:1.75;word-break:keep-all;color:#222">${escHtml(para).replace(/\n/g, '<br>')}</p>`);
        }
    }
    out.push('</div>');
    return out.join('\n');
}
function card(head, pno, name, rows, extra) {
    const L = [`━━━ 네이버 상품 ${head} ━━━`, `상품: ${name ? name + ' ' : ''}(${pno})`];
    if (Array.isArray(rows) && !rows.length) L.push('바뀌는 곳 없음 — 지금 값과 같아요');   // rows null = 전/후 표가 없는 카드(create)
    for (const r of (rows || [])) L.push(`· ${r.field}: ${r.before} → ${r.after}`);
    for (const x of (extra || [])) L.push(x);
    return L.join('\n');
}

// ── #773 링크 카드 함정(서버 npwCards 와 같은 판정 · 한쪽을 고치면 둘 다): <a> 안에 div·p 가 든 se-oglink·se-material 카드는 통째 저장 때 코드 글자가 됨
function cardRisk(html) {
    const s = String(html || ''), risky = [], broken = [];
    const re = /<div class="se-component (se-oglink|se-material)\b[^"]*"[^>]*>/g; let m;
    while ((m = re.exec(s))) {
        const tk = /<!--[\s\S]*?-->|<div\b[^>]*>|<\/div\s*>/gi; tk.lastIndex = m.index; let depth = 0, end = s.length, t;
        while ((t = tk.exec(s))) { if (t[0].startsWith('<!--')) continue; depth += t[0].startsWith('</') ? -1 : 1; if (depth === 0) { end = tk.lastIndex; break; } }
        const live = s.slice(m.index, end).replace(/<!--[\s\S]*?-->/g, '');
        const tt = live.match(/class="se-(?:oglink|material)-title"[^>]*>([\s\S]*?)<\//), title = tt ? tt[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim() : (m[1] === 'se-material' ? '상품 카드' : '링크 카드');
        if (/&lt;(div|p)\b/i.test(live)) broken.push(title);
        if (/<a\b[^>]*>(?:(?!<\/a\s*>)[\s\S])*?<(div|p)\b/i.test(live)) risky.push(title);   // 이미 깨진 카드도 진짜 div·p 가 남았으면 또 깨짐(서버와 같게 · 10/20 실측)
        re.lastIndex = end;
    }
    return { risky, broken };
}
// #773 묶음 이름 영향 — 주문서 옵션 글(「묶음: 값 / 묶음: 값」)을 바꾼 뒤 이름으로 만들어 송장 매칭(app.js matchProduct)·발송안내 연결(판매현황)을 본다(쓰기 0)
async function groupImpact(pool, before, patch) {
    const op = (before && before.originProduct) || {};
    if (!(op.deliveryInfo && op.deliveryInfo.deliveryType)) return { na: true, reds: [], lines: ['영향 점검: 택배 아닌 상품(배송 정보 없음) — 송장 매칭·발송안내 해당 없음'] };
    const OI = require('./option-impact'), KN = require(path.join(__dirname, '..', '..', 'kakao-notify.js'));
    const day = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
    const pr = await pool.query('SELECT items FROM pricing WHERE start_date <= $1::date AND end_date >= $1::date', [day]);
    const names = [...new Set(pr.rows.flatMap(x => (x.items || []).map(it => it && it.name).filter(Boolean)))];
    const bp = (await pool.query('SELECT id, name, shipping_guide FROM bot_products WHERE deleted_at IS NULL')).rows;
    const g0 = ((((op.detailAttribute || {}).optionInfo || {}).optionCombinationGroupNames) || {}), g1 = { ...g0 };
    for (const [k, v] of Object.entries(patch.group_names || {})) g1['optionGroupName' + k.slice(4)] = v;
    const arr = g => [g.optionGroupName1, g.optionGroupName2, g.optionGroupName3].filter(Boolean);
    const po = (groups, c) => [c.optionName1, c.optionName2, c.optionName3].map((v, i) => v ? (groups[i] || '옵션' + (i + 1)) + ': ' + v : null).filter(Boolean).join(' / ');   // option-impact naverProductOption 과 같은 꼴
    const mark = (groups, c) => { const t = po(groups, c), inv = OI.invoiceCheck(t, names), nt = KN.matchNotifyProduct(op.name + ' ' + t, bp); return { inv: inv.ok ? '✓' : inv.mark, inv_why: inv.ok ? null : inv.why, notify: nt ? '✓' : '🔴' }; };
    const lines = [], reds = [];
    for (const c of combos(before).filter(c => c.usable !== false)) {
        const a = mark(arr(g0), c), b = mark(arr(g1), c);
        lines.push('영향 「' + optName(c) + '」: 송장 매칭 ' + a.inv + ' → ' + b.inv + ' · 발송안내 ' + a.notify + ' → ' + b.notify);
        if (b.inv === '🔴') reds.push('「' + optName(c) + '」 송장 매칭: ' + b.inv_why + (a.inv === '🔴' ? '(바꾸기 전에도 🔴)' : ''));
        if (b.notify === '🔴') reds.push('「' + optName(c) + '」 발송안내: 판매현황 행에 연결 안 됨(안내 버튼 「(안내문 미등록)」)' + (a.notify === '🔴' ? '(바꾸기 전에도 🔴)' : ''));
    }
    return { na: false, reds, lines };
}
// ── 요청 줄 → 결과 (한 칸 · 다른 작업이 걸려 있으면 기다리지 않고 멈춤)
function makeRunner(deps) {
    const { pool, sleep, now } = deps;
    const cfgGet = async k => { const r = await pool.query(`SELECT value FROM agent_office_config WHERE key = $1`, [k]); return r.rows.length ? r.rows[0].value : null; };
    async function send(req, ms = 150000) {
        if (await cfgGet(REQ_KEY)) throw new Error('다른 상품 쓰기 요청이 아직 처리 중이에요 — 1분 뒤 다시');
        await pool.query(`DELETE FROM agent_office_config WHERE key = $1`, [RES_KEY]);
        await pool.query(`INSERT INTO agent_office_config (key, value) VALUES ($1, $2::jsonb) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`, [REQ_KEY, JSON.stringify(req)]);
        const t0 = now();
        while (now() - t0 < ms) {
            await sleep(5000);
            const v = await cfgGet(RES_KEY);
            if (v && (v.order_id == null || String(v.order_id) === String(req.order_id)) && (!v.op || v.op === req.op)) { await pool.query(`DELETE FROM agent_office_config WHERE key = $1`, [RES_KEY]); return v; }
        }
        throw new Error('상품 쓰기 러너 응답 없음(2분 30초) — 실서버가 깨어 있는지 확인해 주세요(요청 줄은 서버가 깨면 그대로 실행돼요 — 다시 보내지 말고 총괄에게)');
    }
    async function orderBy(orderId) {
        const o = (await pool.query(`SELECT id, created_by FROM pending_orders WHERE id = $1`, [orderId])).rows[0];
        if (!o) throw new Error('없는 지시입니다: ' + orderId);
        return '클코(창구) · ' + (o.created_by || '요청자 미상');
    }
    async function backupRow(arg) {
        const s = String(arg || '').replace(/\D/g, '');
        if (!s) throw new Error('backup_id 또는 상품번호가 필요해요');
        const q = s.length <= 9
            ? await pool.query(`SELECT id, product_no, order_id, before_json, applied_at, reverted_at, to_jsonb(b) ->> 'store' AS store FROM naver_product_backups b WHERE id = $1`, [parseInt(s, 10)])
            : await pool.query(`SELECT id, product_no, order_id, before_json, applied_at, reverted_at, to_jsonb(b) ->> 'store' AS store FROM naver_product_backups b WHERE product_no = $1 AND applied_at IS NULL AND COALESCE(result_json->>'op', '') <> 'create_failed' ORDER BY id DESC LIMIT 1`, [s]);
        const r = q.rows[0];
        if (!r) throw new Error(s.length <= 9 ? `보관본 ${s} 를 못 찾았어요` : `상품 ${s} 의 아직 적용 안 한 보관본이 없어요 — 먼저 show`);
        return Object.assign(r, { before_json: typeof r.before_json === 'string' ? JSON.parse(r.before_json) : r.before_json });
    }
    async function isAdmin(orderId) {
        const r = (await pool.query(`SELECT u.role FROM pending_orders o JOIN users u ON u.id = o.created_by_id AND u.deleted_at IS NULL WHERE o.id = $1`, [orderId])).rows[0];
        return !!r && r.role === 'admin';
    }
    async function writeCfg() { try { const v = await cfgGet('naver_product_write'); return (v && typeof v === 'object') ? v : {}; } catch (_) { return {}; } }
    /* #1260 이 상품의 할인 상한 — 설정 naver_discount_over { by: { '<상품번호>': 0.6 } } (0.5 초과 ~ 0.7 이하만 · 그 밖·못 읽음 = 0.5) */
    const discMaxOf = async (pno) => { try { const c = await cfgGet('naver_discount_over'); const by = c && typeof c === 'object' && c.by && typeof c.by === 'object' && !Array.isArray(c.by) ? c.by : null; const v = by ? Number(by[String(pno)]) : NaN; return Number.isFinite(v) && v > 0.5 ? Math.min(v, 0.7) : 0.5; } catch (e) { return 0.5; } };
    return { send, orderBy, backupRow, isAdmin, writeCfg, discMaxOf };
}

async function main(argv, deps) {
    const out = deps.out || (o => console.log(JSON.stringify(o, null, 1)));
    const R = makeRunner(deps);
    const cmd = argv[0], { o, rest } = parseOpts(argv.slice(1));
    const oid = n => { const v = parseInt(n, 10); if (!(v > 0)) throw new Error('지시 id 가 필요해요(누가 시켰는지 기록)'); return v; };
    // #1203-2 직영몰(store 'biz') — 요청 줄 맨 위에 store:'biz' 한 칸(없으면 종전 꼴 그대로 · 워커1 server.js 러너와 약속) · show 는 인자로 정하고 plan·apply·revert 는 보관본의 store 를 따른다(다른 값을 주면 멈춤)
    if (o.store !== undefined && o.store !== 'biz') throw new Error('--store 는 biz(직영몰)만 써요 — 스마트스토어는 --store 없이');
    if (o.store === 'biz' && !['show', 'plan', 'apply', 'revert', 'create', 'upload'].includes(cmd)) throw new Error('--store biz 는 show · plan · apply · revert · create · upload 에서만 써요');   // #1346 upload --store biz = 직영몰 열쇠로 올림(직영몰 대표 그림용)
    if (o.fromProduct !== undefined && cmd !== 'upload') throw new Error('--from-product 는 upload 에서만 써요');   // #1356
    if (o.which !== undefined && o.fromProduct === undefined) throw new Error('--which 는 upload --from-product 와 같이 써요');
    if (o.contentFrom !== undefined && !(cmd === 'create' && o.store === 'biz')) throw new Error('--content-from 은 create --store biz(직영몰 새 상품)에서만 써요');
    const stOf = row => { const rs = row && row.store === 'biz' ? 'biz' : null; if (o.store === 'biz' && rs !== 'biz') throw new Error('이 보관본은 직영몰 것이 아니에요(--store biz 를 빼거나 직영몰 보관본 번호로)'); return rs ? { store: 'biz' } : {}; };

    if (cmd === 'show') {
        const pno = String(rest[0] || '').replace(/\D/g, ''); if (!/^\d{6,}$/.test(pno)) throw new Error('네이버 상품번호를 주세요(스마트스토어 상품 주소 끝 숫자)');
        const orderId = oid(rest[1]);
        const res = await R.send({ ...(o.store === 'biz' ? { store: 'biz' } : {}), op: 'backup', order_id: orderId, product_no: pno, created_by: await R.orderBy(orderId) });
        if (!res.ok) return out({ ok: false, error: res.error || '보관 실패', code: res.code || null, note: '바꾼 것 없음' });
        const row = await R.backupRow(res.backup_id);
        const op = row.before_json.originProduct || {};
        fs.mkdirSync(TMP, { recursive: true });
        const file = path.join(TMP, `detail_${pno}_b${res.backup_id}.html`);
        fs.writeFileSync(file, String(op.detailContent || ''), 'utf8');
        const options = optionTable(row.before_json), disc = discountOf(row.before_json);
        if (o.store === 'biz' && row.store !== 'biz') return out({ ok: false, error: '직영몰로 보관을 요청했는데 보관본에 직영몰 표시가 없어요(서버가 아직 store 를 모름 · 배포 확인) — plan·apply 하지 말고 총괄에게', backup_id: res.backup_id });
        return out({ ok: true, product_no: pno, ...(row.store === 'biz' ? { store: 'biz', store_name: '사업자몰 제주아꼼이네 직영몰' } : {}), backup_id: res.backup_id, summary: res.summary, detail_file: file,
            sale_price: op.salePrice, discount: disc.unitType ? disc : null, options,
            group_names: (((op.detailAttribute || {}).optionInfo || {}).optionCombinationGroupNames) || null,   // #773 묶음 이름(--group-name1~3)
            custom_options: ((((op.detailAttribute || {}).optionInfo || {}).optionCustom) || []).map(c => ({ id: c.id, name: c.groupName, usable: c.usable !== false })),   // #773 입력형 옵션(--custom-name <id>=…)
            options_text: options.map(x => `${x.id} · ${x.name} · 추가금 ${won(x.price)} · 고객 판매가 ${won(x.pay)} · 재고 ${won(x.stock)} · ${x.usable ? '판매함' : '안 함'}`),
            sale_ok_before: res.sale_ok || saleOkSelf(row.before_json),
            sale_line: saleLine('건들기 전 판매 정상', res.sale_ok || saleOkSelf(row.before_json)),
            next: `옵션: plan ${res.backup_id} --opt <옵션 id> name1=…|price=…|stock=…|usable=… · 네이버 기준가(센터의 판매가) --sale-price <원> · 상품명 --name "<글>" · 상태 --status <값>`,
            note: '네이버 상품 전체를 보관했어요(쓰기 0) — 옵션은 이름이 아니라 위 표의 id 로 고른다 · 이 backup_id 로 plan → apply' });
    }
    if (cmd === 'plan' || cmd === 'apply') {
        const row = await R.backupRow(rest[0]);
        const { patch, errs } = buildPatch(o);
        if (errs.length) throw new Error(errs.join(' · '));
        const op = row.before_json.originProduct || {};
        const stTag = stOf(row);   // #1203-2 직영몰 보관본이면 { store: 'biz' }(plan 에서도 같은 검사)
        if (o.open || o.close) {   // #1335-A 여는·닫는 묶음 = 보관본의 지금 값을 보고 필요한 칸만 채움(이미 그 값인 칸은 안 넣음 → 「이미 …」 멈춤이 아니라 남은 칸만 바꿈)
            const ch = row.before_json.smartstoreChannelProduct || {}, isBiz = stTag.store === 'biz';
            const shopSaid = 'shopping' in patch;   /* 사람이 --shopping 을 같이 줬으면 그 뜻이 우선(--open 기본값으로 덮지 않음) */
            if (shopSaid && ch.naverShoppingRegistration === patch.shopping) delete patch.shopping;   // 묶음에 같이 준 --shopping 이 이미 그 값이면 그 칸만 빼고 진행(「이미 꺼져 있어요」로 전체가 멈추지 않게)
            if (o.close) { if (ch.channelProductDisplayStatusType === 'ON') patch.display = 'SUSPENSION'; }
            else {
                if (ch.channelProductDisplayStatusType !== 'ON') patch.display = 'ON';
                if (op.statusType === 'SUSPENSION' && !('status' in patch)) patch.status = 'SALE';
                if (!shopSaid && !isBiz && ch.naverShoppingRegistration === false) patch.shopping = true;   // 스토어 = 쇼핑 노출 켬(지금 파는 상품 전부 켬) · 직영몰 = 지금 값 그대로(전부 끔)
            }
            if (!Object.keys(patch).length) return out({ ok: true, changed: false, product_no: row.product_no, backup_id: row.id, note: o.close ? '이미 전시가 꺼져 있어요 — 바꿀 것 없음' : '이미 열려 있어요(전시 중 · 판매 상태 ' + stKo(op.statusType) + ') — 바꿀 것 없음' });
        }
        if (o.optImgAdd || o.optImgDel || o.optImgOrder != null) {   // #1348-A 더하기·빼기·순서 = 보관본 추가 그림 목록에서 통째 목록을 만들어 보냄(번호 = show 의 지금 번호)
            const cur = ((op.images || {}).optionalImages || []).map(x => (x && x.url) || ''), bad = [];
            const del = new Set((o.optImgDel || []).map(n => Number(String(n).trim())));
            for (const n of del) if (n > cur.length) bad.push(`--opt-image-del ${n}: 지금 추가 그림은 ${cur.length}장이에요`);
            let keep = cur.map((u, i) => [i + 1, u]).filter(([n]) => !del.has(n));
            if (o.optImgOrder != null) {
                const ord = String(o.optImgOrder).split(',').map(x => Number(x.trim())).filter(Boolean), left = keep.map(([n]) => n);
                if (ord.length !== left.length || new Set(ord).size !== ord.length || ord.some(n => !left.includes(n))) bad.push(`--opt-image-order 는 남는 추가 그림 번호 전부를 한 번씩: ${left.join(',') || '(없음)'}`);
                else keep = ord.map(n => keep.find(([m]) => m === n));
            }
            const list = keep.map(([, u]) => u).concat((o.optImgAdd || []).map(u => String(u).trim()));
            if (list.length > 9) bad.push(`추가 그림은 9장까지예요(만들면 ${list.length}장)`);
            if (new Set(list).size !== list.length) bad.push('더하려는 주소가 이미 추가 그림에 있어요');
            if (bad.length) throw new Error(bad.join(' · '));
            patch.optional_images = list;
        }
        const discMax = await R.discMaxOf(row.product_no);   /* #1260 */
        const P = planRows(row.before_json, patch, { discMax, biz: stTag.store === 'biz' });
        if (discMax > 0.5 && ('discount' in patch || 'sale_price' in patch)) P.warns.push(`이 상품은 할인 상한이 ${Math.round(discMax * 100)}% 로 올려져 있어요(대표 승인 · 설정 naver_discount_over)`);
        const locked = usesPut(row.before_json, patch) && (await R.writeCfg()).put_enabled !== true;
        if (locked) P.warns.unshift(PUT_LOCK_TEXT + '(apply 가 거절해요 · 옵션·가격·상품명·품절·상세는 스마트스토어센터에서)');
        else if (usesPut(row.before_json, patch) && !('detail_html' in patch)) P.warns.push('상품을 통째로 저장해서 그 상품 상세는 이후 센터에서 「HTML 작성」으로 열려요(블록 편집 X · 손님 화면 동일) — 그 뒤 상세 수정은 창구에 말로 · 그림 링크는 창구가 일반 링크로 살려 보냄');
        if (usesPut(row.before_json, patch)) {   // #773 링크 카드 함정 — 상세를 안 바꾸는 patch 도 통째 저장 때 상세가 같이 감
            const cr = cardRisk('detail_html' in patch ? patch.detail_html : op.detailContent);
            if (cr.risky.length && !o.cardFix) P.stops.push('상세에 링크 카드 ' + cr.risky.length + '개(' + cr.risky.slice(0, 3).join(' · ') + ')가 있어 통째 저장하면 네이버가 카드 속 태그를 코드 글자로 바꿔 손님 화면에 보여요(#762·#768) — --card-fix 를 붙이면 카드를 글 링크(👉 제목) 한 줄로 바꿔 보내요(되묻기 1회)');
            else if (cr.risky.length) P.warns.push('링크 카드 ' + cr.risky.length + '개(' + cr.risky.slice(0, 3).join(' · ') + ')를 글 링크(👉 제목) 한 줄로 바꿔 보내요 — 손님 화면에 카드 대신 글 링크');
            if (cr.broken.length) P.warns.push('이미 코드 글자가 보이는 카드 ' + cr.broken.length + '개(' + cr.broken.slice(0, 3).join(' · ') + ')' + (o.cardFix ? ' — 같이 글 링크로 고쳐요' : ' — --card-fix 를 붙이면 같이 글 링크로 고쳐요'));
        }
        if ('group_names' in patch && !P.stops.length) {   // #773 바꾼 뒤 묶음 이름으로 송장 매칭·발송안내 영향 점검 — 🔴 면 멈추고 되묻기
            let gi; try { gi = await (deps.groupImpact || groupImpact)(deps.pool, row.before_json, patch); } catch (e) { gi = { na: false, reds: ['영향 점검을 못 했어요: ' + String(e.message || e).slice(0, 120)], lines: [] }; }
            P.warns.push(...gi.lines);
            if (gi.reds.length && !o.acceptImpact) P.stops.push('묶음 이름을 바꾸면 🔴 ' + gi.reds.length + '건: ' + gi.reds.slice(0, 4).join(' / ') + ' — 이름을 다시 정하거나, 알고도 진행하려면 요청자에게 되묻고 「응」이면 --accept-impact');
            else if (gi.reds.length) P.warns.push('🔴 알고 진행(--accept-impact): ' + gi.reds.slice(0, 4).join(' / '));
        }
        const undo = `되돌리기: node scripts/desk/naver-detail.js revert ${row.id} <지시 id>`;
        if (cmd === 'plan') {
            if (P.stops.length) return out({ ok: false, stopped: true, product_no: row.product_no, backup_id: row.id, stops: P.stops, can_apply: false, note: '멈췄어요 — 바꾼 것 없음' });
            if (row.applied_at) P.warns.unshift('이 보관본은 이미 적용했어요 — 다시 바꾸려면 show 로 새로 보관');
            const blocked = busyWindow(deps.now());
            const pv = ('detail_html' in patch && !o.noPreview) ? await makePreview(deps, op.detailContent, patch.detail_html, `naver-${row.product_no}-${row.id}`) : null;
            return out({ ok: true, product_no: row.product_no, ...(stTag.store ? { store: 'biz', store_name: '사업자몰 제주아꼼이네 직영몰' } : {}), backup_id: row.id, changes: P.rows, warnings: P.warns, can_apply: P.rows.length > 0 && !row.applied_at,
                ...(pv ? { preview: pv.files || undefined, preview_error: pv.error || undefined } : {}),
                time_block: blocked ? '지금은 매일 08:00~09:00(직원 발주 시간)이라 apply 는 9시 뒤에' : null,
                sale_ok_before: saleOkSelf(row.before_json),
                card: card('수정 계획(아직 안 보냄)', row.product_no, op.name, P.rows, P.warns.map(w => '⚠ ' + w).concat([saleLine('건들기 전 판매 정상', saleOkSelf(row.before_json))], pv && pv.files ? ['미리보기 그림 2장(PC · 폰 · 왼쪽 지금 / 오른쪽 새)을 붙였어요'] : [], ['이대로 바꿀까요?' + ('detail_html' in patch ? ' 고칠 곳(몇 번째 그림·문구)이 있으면 말씀해 주세요' : '')])),
                note: pv && pv.files ? '미리 보기 — 아직 아무것도 바꾸지 않았어요 · preview 의 그림 파일들을 respond attachments 로 붙여 카드와 함께 되묻기' : '미리 보기 — 아직 아무것도 바꾸지 않았어요' + (pv && pv.error ? ` · 미리보기 그림 못 만듦(${pv.error}) — 카드로만` : '') });
        }
        // apply
        const orderId = oid(rest[1]);
        if (row.applied_at) throw new Error('이미 적용한 보관본이에요 — show 로 새로 보관한 뒤 plan → apply');
        if (P.stops.length) return out({ ok: false, stopped: true, stops: P.stops, note: '멈췄어요 — 보낸 것 없음' });
        if (!P.rows.length) return out({ ok: true, changed: false, note: '지금 값과 같아요 — 보낸 것 없음' });
        if (busyWindow(deps.now()) && !o.ownerNow) return out({ ok: false, stopped: true, why: '매일 08:00~09:00(직원 발주 시간)엔 바꾸지 않아요 — 9시 뒤에 같은 명령으로', note: '보낸 것 없음' });
        if (busyWindow(deps.now())) await deps.pool.query(`INSERT INTO audit_logs (action, target_type, target_id, changes, source) VALUES ('owner_now', 'naver_product', $1, $2, 'naver-detail')`, [row.id, JSON.stringify({ note: 'owner-now · 대표가 발주 끝 확인 · 지시 ' + orderId, product_no: String(row.product_no), backup_id: row.id, order_id: orderId })]);   // #1195 발송 직전 멈춤을 건너뛴 기록
        const res = await R.send({ ...stOf(row), op: 'apply', order_id: orderId, backup_id: row.id, product_no: row.product_no, patch, ...(o.cardFix ? { card_fix: true } : {}), created_by: await R.orderBy(orderId) });
        if (!res.ok) {
            if (/통째 수정은/.test(String(res.error || ''))) return out({ ok: false, stopped: true, locked: true, error: res.error,
                card: card('수정 안 함 — 잠김', row.product_no, op.name, P.rows, ['🔒 ' + PUT_LOCK_TEXT, '옵션·가격·상품명·품절·상세는 스마트스토어센터에서 직접 해 주세요']),
                note: PUT_LOCK_TEXT + ' — 바꾼 것 없음 · 위 카드 그대로 전하기' });
            // #1335-A 여는 두 단계(통째 저장 → 판매 상태) 가운데 둘째만 실패 = 전시는 켜졌는데 판매중지로 남았을 수 있음 → 빨간 줄 + 그 상태도 인수인계에 남김
            if ('display' in patch && 'status' in patch && (res.steps_done || []).includes('channel')) {
                const isBiz = stTag.store === 'biz', left = `전시는 ${patch.display === 'ON' ? '켜졌는데' : '바뀌었는데'} 판매 상태 변경(${stKo(patch.status)})이 실패했어요 — 지금 「전시 ${patch.display === 'ON' ? '중' : '중지'} · 판매 상태는 그대로(${stKo(op.statusType)})」로 남았을 수 있어요`;
                let ho; try { ho = (await (deps.handover || require('./handover.js').add)(deps.pool, orderId, { what: `네이버${isBiz ? ' 직영몰' : ''} 상품 「${String(op.name || '').slice(0, 40)}」 열다가 멈춤(전시만 바뀜 · 확인 필요)`, where: `${isBiz ? '직영몰' : '스토어'} ${row.product_no}`, before: `판매 상태 ${stKo(op.statusType)} · 전시 ${((row.before_json.smartstoreChannelProduct || {}).channelProductDisplayStatusType) || '모름'}`, after: left, backup: '네이버 보관본 ' + row.id, revert: `node scripts/desk/naver-detail.js revert ${row.id} <지시 id>`, left: 'show 로 지금 값을 보고 다시 열거나(plan --open) 되돌리기' })).ref; } catch (e) { ho = '못 적음(직접 handover.js add): ' + String(e && e.message || e).slice(0, 120); }
                return out({ ok: false, partial_open: true, error: res.error || '판매 상태 변경 실패', code: res.code || null, steps_done: res.steps_done, status_now: res.status_now || undefined, attempts: res.attempts || undefined, handover: ho,
                    card: card('수정 결과 — 🔴 반만 됨', row.product_no, op.name, P.rows, ['🔴 ' + left, `지금 값 확인: node scripts/desk/naver-detail.js show ${row.product_no} <지시 id>${isBiz ? ' --store biz' : ''} → 다시 열려면 plan <새 보관본> --open · 닫으려면 --close`, undo]),
                    note: '🔴 반만 됐어요 — 「열었다」고 답하지 말고 위 카드 그대로 · show 로 지금 값부터 확인' });
            }
            const half = halfSale(res);   // 품절 → 판매에서 PUT 은 나갔는데 아직 품절(계약 #721-B 1 오류 칸)
            return out({ ok: false, error: res.error || '수정 실패', code: res.code || null, drift_paths: res.drift_paths || undefined, steps_done: res.steps_done || undefined,
                status_now: res.status_now || undefined, stock_restored: res.stock_restored == null ? undefined : res.stock_restored, attempts: res.attempts || undefined,
                sale_line: res.sale_ok ? saleLine('건든 뒤 판매 정상', res.sale_ok) : undefined,
                note: half || (res.drift_paths ? '보관한 뒤 네이버에서 누가 고쳤어요 — 바꾼 것 없음 · show 로 새로 보관하고 다시 plan' : ((res.steps_done || []).length ? `일부만 됐어요(${res.steps_done.join('·')}) — show 로 지금 값을 확인하고 필요하면 revert` : (res.code ? '네이버가 받지 않았어요 — 바꾼 것 없음일 가능성이 높지만 show 로 지금 값을 확인하세요' : '서버가 거절했어요(위 error 그대로 전하기) — 바꾼 것 없음'))), undo });
        }
        const bad = notDetail(res.unexpected_paths, res), miss = (res.not_applied || []).filter(k => !(res.detail_filtered === true && k === 'detail_html'));
        const extra = P.warns.filter(w => /상태만 바꿈/.test(w));
        if (res.detail_filtered === true) extra.push(FILTERED_LINE);
        if (bad.length) extra.push(`🔴 예상 밖으로 바뀐 칸 ${bad.length}곳: ${bad.slice(0, 5).join(' · ')}${bad.length > 5 ? ' …' : ''} — 되돌리기를 권합니다`);
        if (linkLine(res)) extra.push(linkLine(res));
        if (res.option_ids_kept === false) extra.push('⚠ 네이버가 옵션을 새로 만들었어요(옵션 id 가 바뀜) — 주문 연결은 판매자 관리코드라 큰 해는 없지만 총괄에게 알려 주세요');
        for (const n of (res.new_options || [])) extra.push(`새 옵션 「${n.name}」(${n.id}) · 추가금 ${won(n.price)}원 · 고객 판매가 ${won(n.pay)}원 · 재고 ${won(n.stock)} · ${n.usable === false ? '판매 안 함' : '판매함'}`);
        // #773 묶음 이름 · 즉시할인 · 입력형 옵션 · 글 링크로 바꾼 카드(다시 읽은 값)
        if (res.group_names_after) for (const k of Object.keys(patch.group_names || {})) { const n = k.slice(4); extra.push('옵션 묶음 이름 ' + n + '번: ' + ((res.group_names_before || {})['optionGroupName' + n] || '(없음)') + ' → ' + (res.group_names_after['optionGroupName' + n] || '(없음)')); }
        if (res.discount_after) { const t = d => !d || !d.unitType ? '(없음)' : d.unitType === 'PERCENT' ? d.value + '%' : won(d.value) + '원'; extra.push('즉시할인: ' + t(res.discount_before) + ' → ' + t(res.discount_after) + '(다시 읽은 값)'); }
        if (res.custom_after) for (const x of (patch.custom_options || [])) { const b = (res.custom_before || []).find(c => String(c.id) === String(x.id)), a = (res.custom_after || []).find(c => String(c.id) === String(x.id)); extra.push('입력형 옵션(' + x.id + '): ' + (b ? b.name : '(없음)') + ' → ' + (a ? a.name : '(없음)')); }
        if (res.cards_fixed) extra.push('링크 카드 ' + res.cards_fixed + '개를 글 링크로 바꿔 보냈어요: ' + (res.cards_fixed_list || []).map(c => c.title || c.kind).slice(0, 4).join(' · '));
        if ('options_add' in patch && !(res.new_options || []).length) extra.push('🔴 새 옵션이 다시 읽은 상품에 안 보여요 — show 로 확인 · 다시 보내지 말고 총괄에게');
        if (res.stay_out) extra.push(miss.includes('stay_outofstock') ? '🔴 품절 유지 저장: 다시 읽으니 품절(OUTOFSTOCK)이 아니에요 — 옵션 재고가 0 이라 살 수는 없지만 show 로 확인하고 총괄에게(#1179)' : '품절 유지 저장 ✓ = 재고 0 그대로 저장 · 다시 읽어도 품절(OUTOFSTOCK) · 손님은 계속 품절(#1179)');
        if (miss.length) extra.push(`⚠ 요청했는데 그대로인 칸: ${miss.map(k => ({ stay_outofstock: '품절 유지', options_order: '옵션 화면 순서', detail_html: '상세', status: '판매 상태', stock: '재고', options: '옵션', sale_price: '네이버 기준가', name: '상품명', discount: '즉시할인', 'weight.value': '무게', 'weight.total': '단위가격 총용량', 'seo.page_title': '검색 페이지 제목', 'seo.meta_description': '검색 메타 설명', 'seo.seller_tags': '판매자 태그' })[k] || (/^group_names\./.test(k) ? '묶음 이름 ' + k.slice(-1) + '번' : /^custom_options\./.test(k) ? '입력형 옵션 ' + k.split('.')[1] : null) || (/^options_add\./.test(k) ? '새 옵션 ' + (Number(k.split('.')[1]) + 1) + '번째' + (k.split('.')[2] ? ' ' + ({ price: '추가금', stock: '재고', usable: '판매' })[k.split('.')[2]] : '') : k)).join(' · ')}`);
        const rowsAfter = res.options_table ? P.rows.filter(r => !/^옵션 「/.test(r.field)).concat(optionRows(res.options_table)) : P.rows;
        const eb = expectBad(patch).concat(res.detail_filtered === true ? ['detail'] : []);
        const sb = saleOkSelf(row.before_json), sa = res.sale_ok || null, sold = !!(sa && sb.ok && (sa.bad || []).filter(b => !eb.includes(b)).length);
        extra.push(saleLine('건들기 전 판매 정상', sb), saleLine('건든 뒤 판매 정상', sa, eb));
        if (sold) extra.push('🔴 건들기 전엔 정상으로 팔리던 상품이 지금은 아니에요 — 되돌리기를 권합니다');
        let ho1335;   // #1335-A 전시·쇼핑을 바꾼 apply 만: 다시 읽은 세 칸 · 손님 주소 · 인수인계 한 줄(못 적어도 본 일은 그대로)
        if ('display' in patch || 'shopping' in patch) {
            const sh = res.shown || {}, isBiz = stTag.store === 'biz', url = isBiz ? `https://product.shopping.naver.com/biz/${row.product_no}` : `https://smartstore.naver.com/jejuakkome/products/${row.product_no}`;
            const open = sh.display === 'ON' && sh.status === 'SALE';
            extra.push(`다시 읽은 값: 판매 상태 ${stKo(sh.status)} · 전시 ${sh.display === 'ON' ? '전시 중' : sh.display === 'SUSPENSION' ? '전시 중지' : '(모름)'} · 네이버쇼핑 노출 ${sh.shopping === true ? '켬' : sh.shopping === false ? '끔' : '(모름)'}`);
            if (miss.includes('display')) extra.push('🔴 전시 상태가 요청대로 안 바뀌었어요 — show 로 다시 보고 총괄에게');
            if (miss.includes('shopping')) extra.push('⚠ 네이버쇼핑 노출이 요청대로 안 바뀌었어요(네이버가 광고주가 아니면 끔으로 저장) — 센터에서 확인');
            extra.push(open ? `손님 화면 주소: ${url} — 🔴 도구는 손님 화면을 못 봐요(네이버가 자동 접속을 막음) · 직접 열어 보이는지·가격·옵션을 확인해 주세요` : `손님에게 ${sh.display === 'ON' ? '보이지만 판매 상태가 ' + stKo(sh.status) : '안 보이는 상태'}예요 · 주소: ${url}`);
            try { ho1335 = (await (deps.handover || require('./handover.js').add)(deps.pool, orderId, { what: `네이버${isBiz ? ' 직영몰' : ''} 상품 「${String(op.name || '').slice(0, 40)}」 ${open ? '엶(손님에게 보임)' : sh.display === 'SUSPENSION' ? '전시 끔' : '전시·쇼핑 노출 바꿈'}`, where: `${isBiz ? '직영몰' : '스토어'} ${row.product_no}`, before: P.rows.filter(r => /전시 상태|네이버쇼핑 노출|판매 상태/.test(r.field)).map(r => `${r.field} ${r.before}`).join(' · '), after: `판매 상태 ${stKo(sh.status)} · 전시 ${sh.display || '모름'} · 쇼핑 ${sh.shopping === true ? '켬' : sh.shopping === false ? '끔' : '모름'}`, backup: '네이버 보관본 ' + row.id, revert: `node scripts/desk/naver-detail.js revert ${row.id} <지시 id>`, left: open ? '손님 화면 직접 확인 · 쿠팡·자사몰도 같이 여는지' : '' })).ref; }
            catch (e) { ho1335 = '못 적음(직접 handover.js add): ' + String(e && e.message || e).slice(0, 120); }
        }
        extra.push(undo);
        const red = bad.length || sold || ('options_add' in patch && !(res.new_options || []).length) || miss.includes('stay_outofstock') || miss.includes('display');
        return out({ ok: true, changed: true, product_no: row.product_no, backup_id: row.id, ...(ho1335 ? { handover: ho1335, shown: res.shown || null } : {}), changed_paths: res.changed_paths || [], unexpected_paths: bad, not_applied: miss,
            options_table: res.options_table || undefined, price_basis: res.price_basis || undefined, option_ids_kept: res.option_ids_kept,
            sale_ok_before: sb, sale_ok_after: sa,
            before_summary: res.before_summary, after_summary: res.after_summary, recommend_revert: !!red,
            card: card(red ? '수정 결과 — 🔴 확인 필요' : '수정 결과', row.product_no, op.name, rowsAfter, extra),
            note: red ? '바꿨지만 확인할 것이 있어요 — 답 맨 위에 빨간 줄 그대로 · 되돌리기 권고' : (sa ? '바꿨어요 — 네이버에서 다시 읽어 바꾼 칸만 달라졌고 판매 정상도 확인했어요(완료 = 이 카드 + 판매 정상 두 줄)' : '바꿨어요 — 단 판매 정상 칸이 없어 「반영 완료」라 쓰지 말고 show 로 다시 확인') });
    }
    if (cmd === 'revert') {
        const row = await R.backupRow(rest[0]);
        const orderId = oid(rest[1]);
        if (!row.applied_at) throw new Error('아직 적용하지 않은 보관본이에요 — 되돌릴 것이 없어요');
        if (row.reverted_at) throw new Error('이미 되돌린 보관본이에요');
        if (busyWindow(deps.now())) return out({ ok: false, stopped: true, why: '매일 08:00~09:00(직원 발주 시간)엔 바꾸지 않아요 — 급하면 총괄에게', note: '보낸 것 없음' });
        const res = await R.send({ ...stOf(row), op: 'revert', order_id: orderId, backup_id: row.id, product_no: row.product_no, force: o.force === true, ...(o.cardFix ? { card_fix: true } : {}), created_by: await R.orderBy(orderId) });
        if (!res.ok) return out({ ok: false, error: res.error || '되돌리기 실패', drift_paths: res.drift_paths || undefined, steps_done: res.steps_done || undefined,
            status_now: res.status_now || undefined, stock_restored: res.stock_restored == null ? undefined : res.stock_restored, attempts: res.attempts || undefined,
            note: halfSale(res) || (res.drift_paths ? '적용한 뒤 네이버에서 또 바뀐 곳이 있어요 — 그 칸(drift_paths)을 요청자에게 보여 주고(되묻기 1회) 「그래도 되돌려」면 --force' : '되돌리지 못했어요 — 총괄에게') });
        const name = (row.before_json.originProduct || {}).name;
        const resid = notDetail(res.residual_paths, res), same = !!res.same_as_before || (res.detail_filtered === true && !resid.length);
        const sb = saleOkSelf(row.before_json), lines = [same ? '보관해 둔 그대로 돌아왔어요(다시 읽어 확인)' : `⚠ 보관본과 아직 다른 칸 ${resid.length}곳: ${resid.slice(0, 5).join(' · ')}`];
        if (res.detail_filtered === true) lines.push(FILTERED_LINE);
        if (linkLine(res)) lines.push(linkLine(res));
        if (res.cards_fixed || res.cards_kept) lines.push('링크 카드 ' + (res.cards_fixed || res.cards_kept) + '개는 글 링크로 남아요(카드로는 못 되돌림 · 되돌리면 코드 글자가 됨)');
        if ((res.hidden_options || []).length) lines.push(`새로 붙였던 옵션 ${res.hidden_options.length}개는 숨김(판매 안 함 · 삭제 아님): ${res.hidden_options.join(' · ')}`);
        const rb = res.detail_filtered === true ? ['detail'] : [];
        lines.push(saleLine('건들기 전 판매 정상', sb), saleLine('되돌린 뒤 판매 정상', res.sale_ok || null, rb));
        const back = !sb.ok || !res.sale_ok || !(res.sale_ok.bad || []).filter(b => !rb.includes(b)).length;   // 원래 팔리던 상품이면 되돌린 뒤에도 팔려야
        if (!back) lines.push('🔴 원래 팔리던 상품인데 되돌린 뒤 아직 정상이 아니에요 — 총괄에게');
        return out({ ok: true, product_no: row.product_no, backup_id: row.id, same_as_before: !!res.same_as_before, residual_paths: res.residual_paths || [],
            options_table: res.options_table || undefined, sale_ok_before: sb, sale_ok_after: res.sale_ok || null,
            card: card('되돌리기 결과', row.product_no, name, res.options_table ? optionRows(res.options_table) : [], lines),
            note: same && back ? '되돌렸어요' : '되돌렸지만 확인할 것이 남았어요 — 총괄에게' });
    }
    if (cmd === 'create') {
        const orderId = oid(rest[0]);
        const from = String(o.from || '').replace(/\D/g, '');
        if (!/^\d{6,}$/.test(from)) throw new Error('--from <본뜰 네이버 상품번호> 가 필요해요(배송·반품·고시 칸을 그 상품에서 그대로 가져와요)');
        const name = String(o.name == null ? '' : o.name).trim();
        if (!name) throw new Error('--name "<새 상품 이름>" 이 필요해요');
        if (name.length > NAME_MAX) throw new Error(`상품 이름은 ${NAME_MAX}자까지예요(${name.length}자)`);
        let stock = null; if (o.stock != null) { stock = toInt(o.stock); if (stock == null || stock < 0) throw new Error('--stock 은 0 이상 정수예요'); }
        let sale_price = null; if (o.price != null) { sale_price = toInt(o.price); if (sale_price == null || sale_price <= 0) throw new Error('--price(네이버 기준가(센터의 『판매가』))는 1원 이상 정수예요'); }
        const P = parseNewOpts(o.newOpt, stock);
        if (P.errs.length) throw new Error(P.errs.join(' · '));
        const req = { op: 'create', order_id: orderId, from_product_no: from, name, hidden: true };
        if (P.opts.length) req.options = P.opts;
        if (sale_price != null) req.sale_price = sale_price;
        if (stock != null && !P.opts.length) req.stock = stock;
        if (o.store === 'biz') {
            // #1334-C3(대표 12/1) 직영몰 새 상품 = 틀(--from 직영몰 상품 · 배송·반품 주소·A/S·할인) + 내용(--content-from 스토어 상품 · 그림·상세·고시·분류·원산지·옵션 묶음 이름)
            //   가격은 스토어와 따로(메모리 jeju-naver-biz-store = 직영몰 가격은 먼저 묻기) → 네이버 기준가·옵션 추가금을 사람이 넣은 값만 쓰고, 카드에 「스토어 고객 판매가 / 직영몰 안」을 나란히 보여 준다(자동 계산 없음)
            const cFrom = String(o.contentFrom || '').replace(/\D/g, '');
            if (!/^\d{6,}$/.test(cFrom)) throw new Error('직영몰 새 상품은 --content-from <스토어 상품번호> 가 필요해요(그림·상세·고시·분류를 그 상품에서 가져와요)');
            if (cFrom === from) throw new Error('--from(직영몰 틀 상품)과 --content-from(스토어 상품)이 같은 번호예요');
            if (sale_price == null) throw new Error('직영몰 새 상품은 --price <네이버 기준가(센터의 『판매가』)> 가 필요해요 — 스토어 값을 그대로 복사하지 않아요');
            if (!P.opts.length) throw new Error('직영몰 새 상품은 옵션을 직접 넣어야 해요: --opt-name1 "<이름1>|<이름2>=<추가금>" 을 옵션마다 — 스토어 값을 그대로 복사하지 않아요');
            const tpl = await R.backupRow(from), sto = await R.backupRow(cFrom);   // 둘 다 먼저 show 로 보관해 둔 것(읽기만)
            if (tpl.store !== 'biz') throw new Error(`--from ${from} 의 보관본이 직영몰 것이 아니에요 — 먼저 「show ${from} <지시 id> --store biz」`);
            if (sto.store === 'biz') throw new Error(`--content-from ${cFrom} 의 보관본이 직영몰 것이에요 — 스토어 상품번호를 주세요(먼저 「show ${cFrom} <지시 id>」)`);
            const tDisc = discountOf(tpl.before_json), sRows = optionTable(sto.before_json).filter(x => x.usable);
            const nm = x => [x.name1, x.name2, x.name3].filter(Boolean).join(' / ');
            const Lb = [`틀(직영몰 상품) ${from}: 배송·반품 주소·A/S·즉시할인(${tDisc.unitType === 'PERCENT' ? tDisc.value + '%' : won(tDisc.value) + '원'})·채널 설정을 그대로`,
                `내용(스토어 상품) ${cFrom}: 대표·추가 그림 · 상세 · 고시 · 분류 · 원산지 · 과세 구분 · 옵션 묶음 이름`, `새 이름: ${name}`, `네이버 기준가(센터의 『판매가』): ${won(sale_price)}원`, '옵션 | 스토어 고객 판매가 | 직영몰 고객 판매가(안) | 차이'];
            const used = new Set();
            for (const x of P.opts) { const s = sRows.find(r => r.name === nm(x)); if (s) used.add(s.name); const pay = payOf(sale_price, tDisc, x.price); Lb.push(`${nm(x)} | ${s ? won(s.pay) + '원' : '스토어에 없음'} | ${won(pay)}원 | ${s ? (pay - s.pay > 0 ? '+' : '') + won(pay - s.pay) : '—'}`); }
            const left = sRows.filter(r => !used.has(r.name)); if (left.length) Lb.push(`스토어에는 있는데 안 넣는 옵션 ${left.length}개: ${left.slice(0, 6).map(r => r.name).join(' · ')}${left.length > 6 ? ' …' : ''}`);
            // 카드의 스토어 값은 「show 때 보관한 값」 — 그 뒤 스토어 가격을 바꿨으면 낡았을 수 있어 보관 시각을 같이 보여 준다(못 읽으면 그렇게 적음)
            let stoAt = null; try { stoAt = ((await deps.pool.query(`SELECT to_char(created_at + interval '9 hours', 'MM-DD HH24:MI') AS at FROM naver_product_backups WHERE id = $1`, [sto.id])).rows[0] || {}).at || null; } catch (_) { stoAt = null; }
            Lb.push(`스토어 고객 판매가는 보관본 ${sto.id}(${stoAt ? stoAt + ' 보관' : '보관 시각 모름'}) 기준 — 그 뒤 스토어 가격을 바꿨으면 show 부터 다시`,
                '스토어에서 안 가져오는 칸: 태그·페이지 제목 = 비워서 등록(등록 뒤 plan --tags·--page-title --store biz) · 상품속성·무게·단위가격 = 틀 상품 것이 그대로(무게는 plan --weight · 상품속성은 센터)',
                '상세 안 「다른 상품」 버튼은 스토어 상품으로 가요(직영몰 상품으로 바꾸려면 등록 뒤 상세를 따로 고치기)');
            Lb.push('직영몰 고객 판매가 = 네이버 기준가 − 틀 상품의 즉시할인 + 추가금(등록 뒤 즉시할인을 바꾸면 달라져요 · plan --discount --store biz)', HIDDEN_LINE, '🔴 직영몰 가격은 스토어와 따로예요 — 위 「직영몰 고객 판매가(안)」이 맞는지 확인한 뒤 진행');
            Object.assign(req, { store: 'biz', content_from_product_no: cFrom });
            if (o.dry) return out({ ok: true, dry: true, store: 'biz', request: req, card: card('직영몰 새 상품 등록 계획(아직 안 보냄)', '새 번호는 등록 뒤', name, null, Lb.concat(['이대로 등록할까요?'])), note: '미리 보기 — 보낸 것 없음 · 첫 실제 직영몰 등록은 네이버가 받지 않는 칸이 있을 수 있어요(그때는 error 의 칸 이름을 총괄에게)' });
        }
        const L = [`본뜰 상품: ${from}(배송·반품·A/S·원산지·고시·할인·상세를 그대로 복사)`, `새 이름: ${name}`];
        if (sale_price != null) L.push(`네이버 기준가(센터의 『판매가』): ${won(sale_price)}원(즉시할인은 본뜬 상품 그대로 · 고객 판매가 = 네이버 기준가 − 즉시할인 + 추가금)`);
        if (P.opts.length) for (const x of P.opts) L.push(`옵션: ${[x.name1, x.name2, x.name3].filter(Boolean).join(' / ')} · 추가금 ${won(x.price)}원 · 재고 ${won(x.stock != null ? x.stock : 99999)}`);
        else L.push(`옵션: 본뜬 상품 옵션 그대로 · 재고 99999${stock != null ? '(옵션 상품이면 --stock 은 안 먹어요)' : ''}`);
        L.push(HIDDEN_LINE);
        if (o.dry) return out({ ok: true, dry: true, request: req, card: card('새 상품 등록 계획(아직 안 보냄)', '새 번호는 등록 뒤', name, null, L.concat(['이대로 등록할까요?'])), note: '미리 보기 — 보낸 것 없음' });
        if (busyWindow(deps.now())) return out({ ok: false, stopped: true, why: '매일 08:00~09:00(직원 발주 시간)엔 등록하지 않아요 — 9시 뒤에 같은 명령으로', note: '보낸 것 없음' });
        const res = await R.send(Object.assign(req, { created_by: await R.orderBy(orderId) }), 240000);
        if (!res.ok) {
            const e = String(res.error || '');
            const note = /승인 뒤 실행/.test(e) ? '서버가 아직 승인을 요구해요(되묻기 1회로 바뀐 규칙이 서버에 덜 들어감) — 다시 보내지 말고 총괄에게'
                : /24시간/.test(e) ? '오늘 등록 상한(24시간 3개)이에요 — 내일 다시'
                : /번호를 못 찾았어요/.test(e) ? '🔴 등록은 됐을 수 있어요 — 다시 보내지 말고 스마트스토어센터에서 확인 · 총괄에게'
                : (res.invalid_fields || []).length ? `네이버가 받지 않은 칸: ${res.invalid_fields.join(' · ')} — 등록 안 됨 · 총괄에게(설정으로 고쳐 다시)`
                : '등록 안 됨 — 위 error 그대로 전하기';
            return out({ ok: false, error: res.error || '등록 실패', code: res.code || null, invalid_fields: res.invalid_fields || undefined, origin_product_no: res.origin_product_no || undefined, note });
        }
        const sk = (res.sale_ok || {}).stock_total, sm = res.summary || {};
        const R2 = [`새 상품번호: ${res.product_no}(원상품 ${res.origin_product_no || '?'}) · 본뜬 상품 ${res.from_product_no || from}`, `이름: ${name}`, `옵션 ${won(sm.options_n || 0)}개 · 재고 합 ${won(sk)}`];
        const shopTxt = res.shopping === false ? '미노출' : String(res.shopping);
        if (res.hidden_ok === true) R2.push(HIDDEN_LINE);
        else if (res.status_now === 'WAIT') R2.push(`⚠ 판매 대기(WAIT)로 남았어요 — 판매중지로: show ${res.product_no} <지시 id> → apply <backup_id> <지시 id> --status 판매중지 (전시 ${res.display || '?'} · 쇼핑 ${shopTxt})`);
        else R2.push(`⚠ 안 보이게 됐는지 확인 필요 — 상태 ${stKo(res.status_now)} · 전시 ${res.display || '?'} · 쇼핑 ${shopTxt} — 스마트스토어센터에서 확인`);
        if (res.hidden_forced) R2.push('노출 요청은 오늘 규칙상 막혀 비노출로 등록했어요');
        if (!(sk > 0)) R2.push('⚠ 옵션 재고가 안 들어갔어요 → 재고·옵션은 스마트스토어센터에서 최종 세팅');
        if (linkLine(res)) R2.push(linkLine(res));
        if (res.error_note) R2.push('⚠ ' + res.error_note);
        R2.push('판매 시작(전시 ON · 판매중 · 쇼핑 노출)은 스마트스토어센터에서');
        const okHidden = res.hidden_ok === true;
        return out({ ok: true, product_no: res.product_no, origin_product_no: res.origin_product_no || null, backup_id: res.backup_id || null,
            hidden_ok: res.hidden_ok, status_now: res.status_now, display: res.display, shopping: res.shopping,
            card: card(okHidden ? '새 상품 등록 결과' : '새 상품 등록 결과 — 🔴 확인 필요', res.product_no, name, null, R2),
            note: okHidden ? '등록했어요 — 손님에게 안 보이는 상태 · 새 상품번호와 카드 그대로 전하기' : '등록은 됐지만 확인할 것이 있어요 — 카드의 ⚠ 줄 그대로 답 맨 위에' });
    }
    if (cmd === 'draft') {   // #736 상세 초안 — 재료(공유폴더 사진 · 힉스필드 주소 · 글) → HTML → 그림 올리기 → plan 과 같은 카드 + 미리보기
        const row = await R.backupRow(rest[0]);
        const orderId = oid(rest[1]);
        if (o.linkErr) throw new Error(o.linkErr);
        const parts = o.parts || [];
        let refs = null;
        if (o.ref != null) {   // #736 참고 사진 폴더 — 목록(이름순)만 · 올리기는 --img 로 고른 것만
            const dir = String(o.ref);
            let names;
            try { names = (deps.readDir || fs.readdirSync)(dir).filter(n => IMG_EXT[path.extname(n).toLowerCase()]).sort((a, b) => a.localeCompare(b, 'ko', { numeric: true })); }
            catch (e) { throw new Error('공유폴더를 못 열었어요: ' + dir + ' — 경로를 다시 확인(예: \\\\192.168.0.22\\아꼼\\…)'); }
            refs = names.map((n, i) => ({ no: i + 1, file: path.join(dir, n) }));
            if (!refs.length) throw new Error('그 폴더에 사진(jpg·png·gif·bmp)이 없어요: ' + dir);
            for (const p of parts) if (p.img && /^ref:\d+$/i.test(p.img)) { const r = refs[Number(p.img.slice(4)) - 1]; if (!r) throw new Error(`${p.img}: 참고 사진은 1~${refs.length}번`); p.img = r.file; }
            if (!parts.some(p => p.img)) return out({ ok: true, step: 'pick', ref_dir: dir, ref_images: refs, table: refs.map(r => `${r.no}. ${path.basename(r.file)}`).join('\n'),
                note: '참고 사진 목록(아직 올린 것·바꾼 것 없음) — 그대로 쓸 사진은 --img ref:<번호> 로 적은 순서대로 · 힉스필드로 새로 만들 사진은 재료로 넘긴 뒤 결과 주소를 --img 로' });
        }
        if (parts.some(p => p.img && /^ref:/i.test(p.img))) throw new Error('--img ref:<번호> 는 --ref <폴더> 와 같이 써요');
        if (!parts.some(p => p.img)) throw new Error('재료를 주세요: --img <공유폴더 경로|https 주소> (여러 번 · 적은 순서대로) · --text "<글>" · 그림 링크는 그 --img 바로 뒤 --link <주소>');
        const place = o.place || 'replace';
        if (!['replace', 'top', 'bottom'].includes(place)) throw new Error('--place 는 replace(통째 새로) · top(지금 상세 위에) · bottom(아래에)');
        for (const p of parts) if (p.link != null && !/^https?:\/\/[^\s"'<>]+$/i.test(String(p.link).trim())) throw new Error('--link 는 http(s) 주소예요: ' + p.link);
        const up = await draftUpload(parts.filter(p => p.img).map(p => p.img), orderId, R, deps);
        if (up.error) return out({ ok: false, stopped: true, error: up.error, uploaded: up.done, note: up.note || '그림을 올리지 못했어요 — 상세는 안 바꿨어요' });
        const html = draftHtml(parts, up.map);
        const cur = (row.before_json.originProduct || {}).detailContent || '';
        const full = place === 'top' ? html + '\n' + cur : place === 'bottom' ? cur + '\n' + html : html;
        fs.mkdirSync(TMP, { recursive: true });
        const file = path.join(TMP, `draft-${row.product_no}-${row.id}-${orderId}.html`);
        fs.writeFileSync(file, full);
        const patch = { detail_html: full }, op = row.before_json.originProduct || {};
        const P = planRows(row.before_json, patch);
        if (P.stops.length) return out({ ok: false, stopped: true, stops: P.stops, html_file: file, note: '멈췄어요 — 바꾼 것 없음' });
        const pv = o.noPreview ? null : await makePreview(deps, cur, full, `naver-${row.product_no}-${row.id}-draft`);
        const L = [`재료: 그림 ${parts.filter(p => p.img).length}장(새로 올림 ${up.uploaded} · 전에 올린 것 ${up.cached} · 네이버 주소 그대로 ${up.kept}) · 글 ${parts.filter(p => p.text).length}개 · 그림 링크 ${parts.filter(p => p.link).length} · ${({ replace: '상세 통째 새로', top: '지금 상세 위에 붙임', bottom: '지금 상세 아래 붙임' })[place]}`];
        L.push(...P.warns.map(w => '⚠ ' + w), saleLine('건들기 전 판매 정상', saleOkSelf(row.before_json)));
        if (pv && pv.files) L.push('미리보기 그림 2장(PC · 폰 · 왼쪽 지금 / 오른쪽 새)을 붙였어요');
        L.push('이렇게 진행할까요? 고칠 곳(몇 번째 그림·문구)을 말씀해 주세요');
        return out({ ok: true, product_no: row.product_no, backup_id: row.id, html_file: file, preview: pv && pv.files || undefined, preview_error: pv && pv.error || undefined, changes: P.rows,
            card: card('상세 초안(아직 안 바꿈)', row.product_no, op.name, P.rows, L),
            next: `고칠 말이 오면 같은 draft 를 고친 재료로 다시(올린 그림은 다시 안 올림) · 「응/진행」이면 apply ${row.id} <지시 id> --detail "${file}"`,
            note: '초안 — 네이버 상세는 아직 그대로 · preview 그림을 respond attachments 로 붙여 카드와 함께 question 으로 되묻기' });
    }
    if (cmd === 'upload' && o.fromProduct !== undefined) {   // #1356 다른 상품(스토어)의 대표·추가 사진을 이 스토어 열쇠로 다시 올려 새 주소 — 직영몰 상품에 스토어 사진 넣기·A 상품 사진을 B 상품에
        const orderId = oid(rest[0]); if (rest.length > 1) throw new Error('upload --from-product 는 지시 id 하나만');
        const spno = String(o.fromProduct || '').replace(/\D/g, ''); if (!/^\d{6,15}$/.test(spno)) throw new Error('--from-product <네이버 상품번호(스토어)>');
        const which = o.which === undefined ? 'rep' : String(o.which); if (!/^(rep|opt:[1-9])$/.test(which)) throw new Error("--which 는 rep(대표 · 기본) 또는 opt:1~opt:9(추가 사진 순서)");
        const res = await R.send({ ...(o.store === 'biz' ? { store: 'biz' } : {}), op: 'upload_image', order_id: orderId, from_product: { product_no: spno, which }, created_by: await R.orderBy(orderId) });
        if (!res.ok) return out({ ok: false, error: res.error || '그림 가져오기 실패', code: res.code || null, note: '올린 것 없음(또는 주소를 못 받음) — 그대로 전하기' });
        return out({ ok: true, urls: res.urls || [], from_product: spno, which, source_url: res.source_url || null, ...(o.store === 'biz' ? { store: 'biz' } : {}),
            note: `${spno} 의 ${which === 'rep' ? '대표 사진' : '추가 사진 ' + which.slice(4) + '번'}을 ${o.store === 'biz' ? '직영몰' : '스토어'} 열쇠로 다시 올렸어요 · 대표로 = plan <backup_id> <지시 id> --rep-image <위 주소>${o.store === 'biz' ? ' --store biz' : ''} · 추가로 = --opt-image-add <위 주소>` });
    }
    if (cmd === 'upload') {
        const ids = rest.map(n => parseInt(n, 10)).filter(n => n > 0);
        if (!ids.length) throw new Error('그림이 붙은 지시 id 를 주세요');
        const res = await R.send({ ...(o.store === 'biz' ? { store: 'biz' } : {}), op: 'upload_image', order_id: ids[0], order_ids: ids, created_by: await R.orderBy(ids[0]) });   // #1346 직영몰 대표 그림은 직영몰 열쇠로 올린 주소만
        if (!res.ok && !(res.urls || []).length) return out({ ok: false, error: res.error || '그림 올리기 실패', code: res.code || null });
        return out({ ok: !!res.ok, urls: res.urls || [], error: res.error || undefined,
            html: (res.urls || []).map(u => `<img src="${u}" alt="">`), ...(o.store === 'biz' ? { store: 'biz' } : {}), note: '상세 HTML 에는 이 주소만 넣어요(다른 사이트 주소 금지) · 대표 그림으로 쓰려면 plan <backup_id> --rep-image <주소>' + (o.store === 'biz' ? '(직영몰 보관본에만)' : '') });
    }
    throw new Error('명령: show · plan · apply · revert · upload · create');
}

module.exports = { cardRisk, groupImpact, main, makeRunner, parseNewOpts, parseAddOpts, draftHtml, draftUpload, linkLine, planRows, htmlDelta, foreignImages, buildPatch, busyWindow, card, parseOpts, parseOptArgs, optionTable, optionRows, payOf, discountOf, saleOkSelf, saleLine, expectBad, halfSale, REQ_KEY, RES_KEY };

if (require.main === module) {
    const { pool } = require('./_db');
    // #740: 옵션 이름 바꾸기·옵션 추가(apply)가 성공하면 결과 끝에 옵션 영향 점검(option-impact.js · 쓰기 0)을 붙인다 — 🔴 이면 되묻기 문구
    let captured = null;
    const argv = process.argv.slice(2);
    main(argv, { pool, sleep: ms => new Promise(r => setTimeout(r, ms)), now: () => Date.now(), out: o => { captured = o; } })
        .then(async () => {
            const o = captured;
            if (o && argv[0] === 'apply' && o.ok && o.changed && o.product_no && (o.new_options || /--(opt|add-opt|option)/.test(argv.join(' ')))) {
                try {
                    const fl = (o.new_options || []).map(x => x && x.name).filter(Boolean);
                    const r = await require('./option-impact').check('naver', o.product_no, fl);
                    o.impact = { summary: r.summary, reds: r.reds, table: r.table, refs_skin: r.refs };
                    if (r.reds.length) o.impact.ask = '반영은 됐지만 위 옵션은 송장 매칭·발송안내 등이 안 맞아요 — 옵션 이름을 다시 고칠까요, 아니면 단가표·연결표를 맞출까요?';
                } catch (e) { o.impact = { error: '영향 점검 실패(반영과는 무관): ' + String(e.message || e).slice(0, 160), retry: `node scripts/desk/option-impact.js check naver ${o.product_no}` }; }
            }
            if (o) console.log(JSON.stringify(o, null, 1));
        })
        .catch(e => console.log(JSON.stringify({ ok: false, error: e.message }, null, 1)))
        .finally(() => pool.end().catch(() => { }));
}
