import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { nextPayoutDay, payoutMinimum, payoutWithholding, starsToWon } from "@/lib/payouts";

describe("크리에이터 정산 계산 (lib/payouts.ts)", () => {
  it("1플로린 = 0.8원으로 바꾸고 원 미만은 버린다(소수 곱셈 오차 없이)", () => {
    assert.deepEqual([1, 3, 5, 15, 10_000, 123_456].map(starsToWon), [0, 2, 4, 12, 8_000, 98_764]);
  });

  it("원 환산액에 사업소득 3.3%를 10원 단위로 떼고, 소득세 1,000원 미만이면 떼지 않는다", () => {
    assert.deepEqual(payoutWithholding(100_000), { gross: 80_000, incomeTax: 2400, localTax: 240, total: 2640, net: 77_360 });
    assert.deepEqual(payoutWithholding(123_456), { gross: 98_764, incomeTax: 2960, localTax: 290, total: 3250, net: 95_514 });
    // 원 환산 33,333원(41,667플로린)까지는 소득세가 1,000원 미만이라 떼지 않는다
    assert.equal(payoutWithholding(41_667).total, 0);
    assert.equal(payoutWithholding(41_668).total, 1100);
  });

  it("활동 중인 파운딩 크리에이터는 최소 정산액이 없다", () => {
    assert.deepEqual([payoutMinimum(false), payoutMinimum(true)], [10_000, 1]);
  });

  it("지급일은 매월 10일·25일이고 지급일 당일 신청은 다음 지급일이다 (KST)", () => {
    assert.equal(nextPayoutDay(new Date("2026-11-02T03:00:00Z")), "2026-11-10");
    assert.equal(nextPayoutDay(new Date("2026-11-10T03:00:00Z")), "2026-11-25");
    assert.equal(nextPayoutDay(new Date("2026-12-25T03:00:00Z")), "2027-01-10");
    // 11-09 23:30 KST(= 11-09 14:30 UTC)는 아직 9일이다
    assert.equal(nextPayoutDay(new Date("2026-11-09T14:30:00Z")), "2026-11-10");
  });
});
