import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { legacyPaidPointExpiry } from "@/components/legal/policies/paid-validity";
import {
  addYears,
  endOfKstDay,
  expiryDayLabel,
  extendedExpiry,
  inExpiryNoticeWindow,
  kstDayOf,
  paidBaseDay,
  paidClaimUntil,
  paidExpiresAt,
} from "@/lib/paid-expiry";
import { EXPIRED_REFUND_RATE, quoteRefund, REFUND_FEE_MIN, type RefundTerms } from "@/lib/refund-policy";

/*
 * 유료 크라운 유효기간 날짜 계산과 만료분 환불 금액. DB를 쓰지 않는다. 실행: pnpm test
 */

const kst = (text: string) => new Date(`${text}+09:00`);

describe("유료 크라운 유효기간 날짜", () => {
  test("충전한 날(한국 시각)부터 1년이 되는 날이 끝날 때까지 쓸 수 있다", () => {
    const expires = paidExpiresAt(kst("2027-03-10T14:20:00"));
    assert.equal(expires.toISOString(), kst("2028-03-10T23:59:59.999").toISOString());
    assert.equal(expiryDayLabel(expires), "2028년 3월 10일");
    // 한국 시각 자정 직후(UTC로는 전날)에 충전해도 한국 날짜로 센다.
    assert.equal(kstDayOf(new Date("2027-03-10T15:30:00Z")), "2027-03-11");
    assert.equal(paidExpiresAt(new Date("2027-03-10T15:30:00Z")).toISOString(), kst("2028-03-11T23:59:59.999").toISOString());
  });

  test("약관 시행일 전에 충전한 분은 시행일에 충전한 것으로 본다(2027-12-07까지)", () => {
    const legacyEnd = kst("2027-12-07T23:59:59.999").toISOString();
    assert.equal(paidBaseDay(kst("2026-10-30T10:00:00")), "2026-12-07");
    assert.equal(paidExpiresAt(kst("2026-10-30T10:00:00")).toISOString(), legacyEnd);
    assert.equal(paidExpiresAt(kst("2026-12-06T23:59:59")).toISOString(), legacyEnd);
    // 시행일 당일 충전분도 같은 날 끝난다. 결제 화면이 안내하는 날짜와 같아야 한다.
    assert.equal(paidExpiresAt(kst("2026-12-07T00:00:00")).toISOString(), legacyEnd);
    assert.equal(kstDayOf(paidExpiresAt(kst("2026-11-01T00:00:00"))), legacyPaidPointExpiry());
    // 시행일 다음 날부터는 충전한 날 기준이다.
    assert.equal(paidExpiresAt(kst("2026-12-08T09:00:00")).toISOString(), kst("2027-12-08T23:59:59.999").toISOString());
    // 환불 신청 기간도 시행일부터 5년이다.
    assert.equal(paidClaimUntil(kst("2026-10-30T10:00:00")).toISOString(), kst("2031-12-07T23:59:59.999").toISOString());
  });

  test("2월 29일에 충전하면 다음 해 2월 28일까지다", () => {
    assert.equal(addYears("2028-02-29", 1), "2029-02-28");
    assert.equal(addYears("2028-02-29", 4), "2032-02-29");
    assert.equal(paidExpiresAt(kst("2028-02-29T12:00:00")).toISOString(), kst("2029-02-28T23:59:59.999").toISOString());
    assert.equal(paidClaimUntil(kst("2028-02-29T12:00:00")).toISOString(), kst("2033-02-28T23:59:59.999").toISOString());
  });

  test("그 날이 끝나는 순간은 한국 시각 23:59:59.999다", () => {
    assert.equal(endOfKstDay("2027-12-07").toISOString(), "2027-12-07T14:59:59.999Z");
  });

  test("연장은 1년씩이고 충전한 날부터 5년을 넘지 않는다", () => {
    const charged = kst("2027-03-10T14:20:00");
    const end = (year: number) => kst(`${year}-03-10T23:59:59.999`).toISOString();
    let expires = paidExpiresAt(charged);
    const seen: string[] = [];
    for (;;) {
      // 유효기간이 끝나기 하루 전에 요청한 것으로 본다.
      const next = extendedExpiry(charged, expires, new Date(expires.getTime() - 86_400_000));
      if (!next) break;
      seen.push(next.toISOString());
      expires = next;
    }
    assert.deepEqual(seen, [end(2029), end(2030), end(2031), end(2032)]);
    assert.equal(expires.toISOString(), paidClaimUntil(charged).toISOString());
  });

  test("끝난 유효기간을 되살릴 때는 지금 쓸 수 있는 가장 가까운 해로 늘린다", () => {
    const charged = kst("2027-03-10T14:20:00");
    const expired = paidExpiresAt(charged);
    // 끝나고 사흘 뒤: 1년 연장한 날짜
    assert.equal(extendedExpiry(charged, expired, kst("2028-03-13T10:00:00"))?.toISOString(), kst("2029-03-10T23:59:59.999").toISOString());
    // 끝나고 1년 반 뒤: 1년만 늘리면 이미 지난 날짜라 그다음 해
    assert.equal(extendedExpiry(charged, expired, kst("2029-09-01T10:00:00"))?.toISOString(), kst("2030-03-10T23:59:59.999").toISOString());
    // 충전한 날부터 5년이 지나면 되살릴 수 없다.
    assert.equal(extendedExpiry(charged, expired, kst("2032-03-11T00:00:00")), null);
  });

  test("끝나기 30일 전부터 끝나는 순간 전까지가 안내·직접 연장 기간이다", () => {
    const expires = kst("2027-12-07T23:59:59.999");
    assert.equal(inExpiryNoticeWindow(expires, kst("2027-11-07T23:59:59.998")), false);
    assert.equal(inExpiryNoticeWindow(expires, kst("2027-11-07T23:59:59.999")), true);
    assert.equal(inExpiryNoticeWindow(expires, kst("2027-12-07T23:59:59.998")), true);
    assert.equal(inExpiryNoticeWindow(expires, expires), false);
  });
});

describe("만료분 환불 금액", () => {
  const base: RefundTerms = {
    kind: "charge",
    amount: 5000,
    refunded: 0,
    originalCrowns: 5000,
    crownsLeft: 0,
    bonusLeft: 0,
    withinWeek: false,
    passStarted: false,
    blocked: null,
    expiredLeft: 3000,
  };

  test("결제 금액 × 만료분 ÷ 충전한 유료 크라운의 90%를 돌려주고 최소 수수료는 없다", () => {
    assert.deepEqual(quoteRefund(base, "expired", 3000), { amount: 2700, fee: 300, crowns: 3000, bonus: 0 });
    // 일반 환불이었다면 최소 수수료 1,000원이 붙는 적은 금액도 10%만 뺀다.
    assert.deepEqual(quoteRefund({ ...base, expiredLeft: 500 }, "expired", 500), { amount: 450, fee: 50, crowns: 500, bonus: 0 });
    assert.ok(REFUND_FEE_MIN > 50);
    // 일부만 환불할 수도 있다.
    assert.deepEqual(quoteRefund(base, "expired", 1000), { amount: 900, fee: 100, crowns: 1000, bonus: 0 });
  });

  test("1원 미만은 올려서 약속한 비율보다 적게 주지 않는다", () => {
    // 할인 상품처럼 결제 금액과 크라운 수가 다를 때: 4,900원 × 333 ÷ 5,000 = 326원(내림) → 90% = 293.4원 → 294원
    const quote = quoteRefund({ ...base, amount: 4900, expiredLeft: 333 }, "expired", 333);
    assert.deepEqual(quote, { amount: 294, fee: 32, crowns: 333, bonus: 0 });
    if (typeof quote === "string") throw new Error(quote);
    assert.ok(quote.amount >= (quote.amount + quote.fee) * EXPIRED_REFUND_RATE);
    // 딱 떨어지는 금액은 부동소수 오차로 1원이 더해지지 않는다.
    for (const crowns of [10, 100, 1000, 2000, 3000]) {
      const q = quoteRefund(base, "expired", crowns);
      assert.equal(typeof q === "string" ? q : q.amount, crowns * 0.9);
    }
  });

  test("이미 일부 환불한 주문은 남은 결제 금액을 넘지 않는다", () => {
    assert.deepEqual(quoteRefund({ ...base, refunded: 4000, expiredLeft: 3000 }, "expired", 3000), { amount: 900, fee: 100, crowns: 3000, bonus: 0 });
    assert.equal(quoteRefund({ ...base, refunded: 5000 }, "expired", 3000), "이미 전액 환불한 주문이에요.");
  });

  test("남은 충전 보너스는 일반 환불처럼 회수 대상으로 돌려준다", () => {
    assert.deepEqual(quoteRefund({ ...base, bonusLeft: 250 }, "expired", 3000), { amount: 2700, fee: 300, crowns: 3000, bonus: 250 });
  });

  test("만료분이 없거나 범위를 벗어나면 환불하지 않는다", () => {
    assert.match(String(quoteRefund({ ...base, expiredLeft: 0 }, "expired", 1)), /만료분이 없어요/);
    assert.equal(quoteRefund(base, "expired", 3001), "만료분 범위에서 수량을 입력하세요.");
    assert.equal(quoteRefund(base, "expired", 0), "만료분 범위에서 수량을 입력하세요.");
    assert.equal(quoteRefund(base, "expired", 1.5), "만료분 범위에서 수량을 입력하세요.");
    assert.match(String(quoteRefund({ ...base, kind: "pass" }, "expired", 1)), /충전 크라운만/);
    assert.equal(quoteRefund({ ...base, blocked: "막힘" }, "expired", 1), "막힘");
  });

  test("만료분은 일반 환불·청약철회 계산에 섞이지 않는다", () => {
    // 쓸 수 있는 충전 크라운이 없으면 일반 환불은 거절된다(만료분은 expired 기준으로만 환불).
    assert.equal(quoteRefund(base, "withdrawal", 3000), "이 주문에 남은 충전 크라운이 없어요.");
    // 쓸 수 있는 크라운과 만료분이 함께 있어도 각자의 수량만 본다.
    const mixed = { ...base, crownsLeft: 2000, expiredLeft: 1000 };
    assert.deepEqual(quoteRefund(mixed, "withdrawal", 2000), { amount: 1000, fee: 1000, crowns: 2000, bonus: 0 });
    assert.equal(quoteRefund(mixed, "withdrawal", 2001), "남은 충전 크라운 범위에서 수량을 입력하세요.");
    assert.deepEqual(quoteRefund(mixed, "expired", 1000), { amount: 900, fee: 100, crowns: 1000, bonus: 0 });
    assert.equal(quoteRefund(mixed, "expired", 1001), "만료분 범위에서 수량을 입력하세요.");
  });
});
