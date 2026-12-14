import assert from "node:assert/strict";
import { test } from "node:test";
import { quoteRefund, REFUND_DUE_BUSINESS_DAYS, REFUND_FEE_MIN, REFUND_FEE_RATE, refundDueAt, type RefundTerms } from "@/lib/refund-policy";

/*
 * 이용약관 '청약철회와 환불'의 계산: 7일 이내 수수료 없음, 그 뒤 환불할 금액의 10%(최소 1,000원), 남은 충전 보너스 회수,
 * 환불할 금액 = 결제 금액 × 환불할 유료 크라운 ÷ 그 결제로 충전한 유료 크라운. 신청을 받은 날부터 3영업일 안에 환불.
 * 상점의 환불 신청 화면과 관리자 환불이 같은 quoteRefund를 쓴다.
 */

const charge = (patch: Partial<RefundTerms> = {}): RefundTerms => ({
  kind: "charge",
  amount: 30_000,
  refunded: 0,
  originalCrowns: 30_000,
  crownsLeft: 30_000,
  bonusLeft: 2_400,
  withinWeek: true,
  passStarted: false,
  blocked: null,
  expiredLeft: 0,
  ...patch,
});

test("결제 7일 이내에는 수수료 없이 남은 충전분 전액을 돌려주고 남은 충전 보너스를 회수한다", () => {
  assert.deepEqual(quoteRefund(charge(), "withdrawal", 30_000), { amount: 30_000, fee: 0, crowns: 30_000, bonus: 2_400 });
  // 일부를 쓴 뒤에는 남은 충전분에 해당하는 금액만
  assert.deepEqual(quoteRefund(charge({ crownsLeft: 12_000, bonusLeft: 0 }), "withdrawal", 12_000), { amount: 12_000, fee: 0, crowns: 12_000, bonus: 0 });
});

test("7일이 지나면 환불할 금액의 10%를 빼고, 10%가 1,000원에 못 미치면 1,000원을 뺀다", () => {
  assert.equal(REFUND_FEE_RATE, 0.1);
  assert.equal(REFUND_FEE_MIN, 1000);
  const late = charge({ withinWeek: false });
  assert.deepEqual(quoteRefund(late, "withdrawal", 30_000), { amount: 27_000, fee: 3_000, crowns: 30_000, bonus: 2_400 });
  // 10,000원의 10%는 딱 1,000원, 5,000원은 최소 수수료 1,000원
  assert.deepEqual(quoteRefund(late, "withdrawal", 10_000), { amount: 9_000, fee: 1_000, crowns: 10_000, bonus: 2_400 });
  assert.deepEqual(quoteRefund(late, "withdrawal", 5_000), { amount: 4_000, fee: 1_000, crowns: 5_000, bonus: 2_400 });
  // 수수료는 올림한다: 12,345원 → 1,235원
  assert.deepEqual(quoteRefund(late, "withdrawal", 12_345), { amount: 11_110, fee: 1_235, crowns: 12_345, bonus: 2_400 });
});

test("빼고 남는 금액이 없으면 환불하지 않는다", () => {
  const late = charge({ amount: 1_000, originalCrowns: 1_000, crownsLeft: 1_000, bonusLeft: 0, withinWeek: false });
  assert.equal(quoteRefund(late, "withdrawal", 1_000), "공제 후 돌려드릴 금액이 없어요.");
  assert.deepEqual(quoteRefund({ ...late, withinWeek: true }, "withdrawal", 1_000), { amount: 1_000, fee: 0, crowns: 1_000, bonus: 0 });
});

test("환불할 금액은 결제 금액에 수량 비율을 곱하고, 이미 환불한 금액을 넘지 않는다", () => {
  // 결제 5,000원으로 충전 5,000개: 2,000개 환불 → 2,000원
  const order = charge({ amount: 5_000, originalCrowns: 5_000, crownsLeft: 3_000, bonusLeft: 250 });
  assert.deepEqual(quoteRefund(order, "withdrawal", 2_000), { amount: 2_000, fee: 0, crowns: 2_000, bonus: 250 });
  // 이미 4,000원을 환불한 주문은 남은 1,000원까지만
  assert.deepEqual(quoteRefund({ ...order, refunded: 4_000 }, "withdrawal", 3_000), { amount: 1_000, fee: 0, crowns: 3_000, bonus: 250 });
  assert.equal(quoteRefund({ ...order, refunded: 5_000 }, "withdrawal", 1_000), "이미 전액 환불한 주문이에요.");
});

test("수량이 남은 충전분 범위를 벗어나거나 남은 충전분이 없으면 거절한다", () => {
  for (const selected of [0, -1, 1.5, 30_001, Number.NaN]) {
    assert.equal(quoteRefund(charge(), "withdrawal", selected), "남은 충전 크라운 범위에서 수량을 입력하세요.");
  }
  assert.equal(quoteRefund(charge({ crownsLeft: 0 }), "withdrawal", 1), "이 주문에 남은 충전 크라운이 없어요.");
  assert.equal(quoteRefund(charge({ blocked: "결제 완료 주문만 새로 환불할 수 있어요." }), "withdrawal", 1), "결제 완료 주문만 새로 환불할 수 있어요.");
});

test("이용권은 7일 이내에만 전액을 돌려주고, 회사 귀책 환불은 기간·사용량과 관계없이 남은 금액 전액이다", () => {
  const pass: RefundTerms = { kind: "pass", amount: 4_900, refunded: 0, originalCrowns: 0, crownsLeft: 0, bonusLeft: 0, withinWeek: true, passStarted: true, blocked: null, expiredLeft: 0 };
  assert.deepEqual(quoteRefund(pass, "withdrawal", 0), { amount: 4_900, fee: 0, crowns: 0, bonus: 0 });
  assert.equal(quoteRefund({ ...pass, withinWeek: false }, "withdrawal", 0), "이용권의 일반 청약철회 기간이 지났어요.");
  assert.deepEqual(quoteRefund({ ...pass, withinWeek: false }, "service_error", 0), { amount: 4_900, fee: 0, crowns: 0, bonus: 0 });
  assert.deepEqual(quoteRefund(charge({ withinWeek: false, crownsLeft: 100 }), "service_error", 0), { amount: 30_000, fee: 0, crowns: 100, bonus: 2_400 });
});

const kst = (text: string) => new Date(`${text}+09:00`);

test("환불 기한은 신청을 받은 다음 날부터 주말을 빼고 3영업일째가 끝나는 때다 (한국 시간)", () => {
  assert.equal(REFUND_DUE_BUSINESS_DAYS, 3);
  // 2026-12-07은 월요일 → 화·수·목, 목요일이 끝날 때
  assert.equal(refundDueAt(kst("2026-12-07T15:00:00")).toISOString(), kst("2026-12-10T23:59:59.999").toISOString());
  // 수요일 → 목·금·(주말)·월
  assert.equal(refundDueAt(kst("2026-12-09T09:00:00")).toISOString(), kst("2026-12-14T23:59:59.999").toISOString());
  // 금요일 밤 → 월·화·수
  assert.equal(refundDueAt(kst("2026-12-11T23:59:00")).toISOString(), kst("2026-12-16T23:59:59.999").toISOString());
  // 토·일에 받은 신청도 월·화·수
  assert.equal(refundDueAt(kst("2026-12-12T10:00:00")).toISOString(), kst("2026-12-16T23:59:59.999").toISOString());
  assert.equal(refundDueAt(kst("2026-12-13T10:00:00")).toISOString(), kst("2026-12-16T23:59:59.999").toISOString());
});

test("기한의 날짜는 서버 시간대가 아니라 한국 날짜로 센다", () => {
  // UTC로는 아직 일요일(12-06 15:30Z)이지만 한국은 월요일 00:30 → 목요일까지
  assert.equal(refundDueAt(new Date("2026-12-06T15:30:00.000Z")).toISOString(), kst("2026-12-10T23:59:59.999").toISOString());
  // 한국 시간 일요일 23:30(12-06 14:30Z) → 수요일까지
  assert.equal(refundDueAt(new Date("2026-12-06T14:30:00.000Z")).toISOString(), kst("2026-12-09T23:59:59.999").toISOString());
});
