// #1345(대표 12/2 「평일 발주 나가는 날은 8시에서 9시까지 발주를 해 · 발주에 지장이 없는 거라면 상관없어」 + 11/27 발주 시간 바로잡음) 창구·VM 쓰기 막이 시간 = 한 곳
//   매일 08:00~09:00(KST · 9시 정각부터 됨) · 요일·발송휴무 달력은 안 봄(총괄 결정 12/2 = 단순하게 · 달력 읽기 실패 없음)
//   종전 = 평일 08:30~10:30 이 도구 8곳에 따로 복사돼 있었음(naver-detail·coupang-item·mall-home·mall-image·mall-product·mall-option-add·store-home·vm/vm-watch)
'use strict';
const START = 8 * 60, END = 9 * 60;
const inWin = hm => hm >= START && hm < END;
// ms = 보통 시각(Date.now() 꼴) → 막는 시간이면 true
function busyWindow(ms) { const k = new Date(Number(ms) + 9 * 3600e3); return inWin(k.getUTCHours() * 60 + k.getUTCMinutes()); }
// k = 이미 9시간 더한 Date(vm-watch kstNow() 꼴) → 막는 시간이면 true
function kstBusy(k) { return inWin(k.getUTCHours() * 60 + k.getUTCMinutes()); }
module.exports = { busyWindow, kstBusy, START, END, LABEL: '매일 08:00~09:00(직원 발주 시간)' };
