import assert from "node:assert/strict";
import { test } from "node:test";
import { chargeQuote, repliesLeft } from "@/lib/charge-quote";
import { CHARGE_PRODUCTS } from "@/lib/config";
import { couponPreview } from "./charge-preview";

const gift = { title: "공개 선물", maxBonus: 50_000, bonusDays: 30, endsAt: new Date("2027-01-04T00:00:00+09:00") };
const first = CHARGE_PRODUCTS[0];

test("첫 충전의 실제 지급량과 등록 전 비교를 구분한다", () => {
  assert.equal(first.price, Math.min(...CHARGE_PRODUCTS.map(p => p.price)));
  assert.equal(repliesLeft(chargeQuote(first, null, 0).total, 60), 16);
  for (const state of ["verify", "eligible"] as const) {
    const estimate = couponPreview(gift, state, first, 0, 60);
    assert.equal(estimate?.state, state);
    assert.equal(estimate?.headline, "쿠폰 등록 시 1,000원에 기본 약 33회");
    assert.match(estimate.until ?? "", /01\. 03\. 23:59/);
    assert.match(estimate.terms, /최대 50,000크라운/);
    assert.match(estimate.terms, /선물 30일/);
  }
  const applied = couponPreview(gift, "registered", first, 100, 60);
  assert.equal(applied?.headline, "쿠폰 적용 중 · 1,000원에 기본 약 35회");
});

test("혜택 상한·모델 없음·지급 불가를 구별하고 쿠폰 코드를 내보내지 않는다", () => {
  const limited = { ...gift, code: "PRIVATE", maxBonus: 150, endsAt: null };
  const estimate = couponPreview(limited, "registered", first, 0, 0);
  assert.equal(estimate?.headline, "쿠폰 적용 중 · 1,000원에 1,150크라운");
  assert.doesNotMatch(JSON.stringify(estimate), /PRIVATE|까지/);
  assert.equal(couponPreview({ ...gift, maxBonus: 0 }, "eligible", first, 0, 60), null);
});
