import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { nextPayoutDay, payoutMinimum, payoutWithholding } from "@/lib/payouts";

describe("크리에이터 정산 계산 (lib/payouts.ts)", () => {
  it("사업소득 3.3%를 10원 단위로 떼고, 소득세 1,000원 미만이면 떼지 않는다", () => {
    assert.deepEqual(payoutWithholding(100_000), { incomeTax: 3000, localTax: 300, total: 3300, net: 96_700 });
    assert.deepEqual(payoutWithholding(123_456), { incomeTax: 3700, localTax: 370, total: 4070, net: 119_386 });
    assert.equal(payoutWithholding(33_333).total, 0);
    assert.equal(payoutWithholding(33_334).total, 1100);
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
