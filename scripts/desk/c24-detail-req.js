// #1580-b 자사몰 상세 쓰기(bulk-detail) 요청 본문 만드는 곳 한 군데 — apply-428-c24detail.js · desk/mall-link.js 가 같이 씀(파일 읽기만 · DB·외부 호출 0)
//   links(#1478)  = 이웃 그림 링크용 짝 전체(네이버 상품번호 → 카페24 상품번호 · 상세 안 다른 상품 그림을 자사몰 상품 주소로)
//   replace(#1580) = scripts/desk/skin-keep-map.json 「replace」(그림 → 자사몰 전용 버튼 · 스킨 길 #891 과 같은 규칙 한 벌 · 서버가 꼴을 확인한 줄만 씀)
//   찍어 보기(쓰기 0): node scripts/desk/c24-detail-req.js <네이버 상품번호…>   → 보낼 요청 본문 요지
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const DMAP = path.join(ROOT, '_참고자료', '카페24스킨백업', 'scripts', 'c24-map-new-246.json');
const KEEP = path.join(__dirname, 'skin-keep-map.json');
const allMap = () => JSON.parse(fs.readFileSync(DMAP, 'utf8')).map || {};
const replList = () => (JSON.parse(fs.readFileSync(KEEP, 'utf8')).replace || []).map(r => ({ from: String(r.from || '').split('?')[0], html: r.html }));
// map = 이번에 쓸 상품만({ 네이버 번호: 카페24 번호 }) · links 에는 이번 상품 짝도 넣어 둠(매핑 파일에 아직 없는 새 상품 대비)
const bulkDetailReq = map => ({ action: 'bulk-detail', map, links: Object.assign({}, allMap(), map), replace: replList() });
module.exports = { allMap, replList, bulkDetailReq };
if (require.main === module) {
    const nos = process.argv.slice(2).join(',').split(/[,\s]+/).filter(Boolean), all = allMap();
    const req = bulkDetailReq(nos.length ? Object.fromEntries(nos.map(n => [n, all[n]]).filter(([, c]) => c)) : all);
    console.log(JSON.stringify({ action: req.action, map: req.map, links_n: Object.keys(req.links).length, replace: req.replace.map(r => ({ from: r.from.slice(-28), html_len: r.html.length, btn802: /data-btn802="1"/.test(r.html) })), bytes: JSON.stringify(req).length }, null, 1));
}
