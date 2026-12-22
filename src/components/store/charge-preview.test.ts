import assert from "node:assert/strict";
import { test } from "node:test";
import { chargeQuote, repliesLeft } from "@/lib/charge-quote";
import { CHARGE_PRODUCTS } from "@/lib/config";
import { couponPreview, giftChoice } from "./charge-preview";

const gift = { title: "공개 선물", theme: "christmas" as const, maxBonus: 50_000, bonusDays: 30, endsAt: new Date("2027-01-04T00:00:00+09:00") };
const first = CHARGE_PRODUCTS[0];

test("받기 전 예시는 실제 지급 계산과 같고, 조건을 빠짐없이 적는다", () => {
  assert.equal(first.price, Math.min(...CHARGE_PRODUCTS.map(p => p.price)));
  assert.equal(repliesLeft(chargeQuote(first, null, 0).total, 60), 16);
  for (const state of ["verify", "eligible", "registered"] as const) {
    const estimate = couponPreview(gift, state, first, 100, 60)!;
    assert.deepEqual([estimate.state, estimate.base, estimate.total, estimate.present, estimate.count], [state, 1000, 2000, 1000, "약 35회"]);
    assert.deepEqual(estimate.terms, ["계정당 한 번", "1월 3일까지", "최대 50,000크라운 추가", "추가분은 받은 날부터 30일", "상품 보너스 대신 적용"]);
  }
});

test("혜택 상한·모델 없음·지급 불가를 구별하고 쿠폰 코드를 내보내지 않는다", () => {
  const limited = { ...gift, code: "PRIVATE", maxBonus: 150, endsAt: null };
  const estimate = couponPreview(limited, "registered", first, 0, 0);
  assert.deepEqual([estimate?.total, estimate?.count], [1150, null]);
  assert.doesNotMatch(JSON.stringify(estimate), /PRIVATE|까지/);
  assert.equal(couponPreview({ ...gift, maxBonus: 0 }, "eligible", first, 0, 60), null);
});

test("결제 확인 창은 쓰기와 아껴두기의 실제 지급량을 나란히 보여 준다", () => {
  for (const product of CHARGE_PRODUCTS) {
    const choice = giftChoice(product, gift, 5, CHARGE_PRODUCTS, 60)!;
    assert.equal(choice.auto, false);
    assert.equal(choice.use.total, chargeQuote(product, gift, 0).total);
    assert.equal(choice.keep.total, chargeQuote(product, null, 5).total, "아껴두면 상품 보너스와 스텝업이 붙는다");
    assert.equal(choice.keep.until, "1월 3일까지");
    assert.match(choice.useNote, /쿠폰은 돌아오지 않아요/);
  }
  assert.equal(giftChoice(first, null, 0, CHARGE_PRODUCTS, 60), null);
});

test("작은 상품에 한 번뿐인 쿠폰을 쓰려 하면 다른 상품에서 받을 양을 알린다", () => {
  const warned = CHARGE_PRODUCTS.filter(p => giftChoice(p, gift, 0, CHARGE_PRODUCTS, 60)!.warning).map(p => p.price);
  assert.deepEqual(warned, [1000, 5000]);
  assert.equal(giftChoice(first, gift, 0, CHARGE_PRODUCTS, 60)!.warning,
    "한 번만 쓸 수 있는 쿠폰이에요. 지금 쓰면 1,000크라운을 더 받고, 50,000원 상품에 쓰면 50,000크라운을 더 받아요.");
});

test("첫 충전 혜택은 정한 상품에만 자동으로 붙고 고르게 하지 않는다", () => {
  const firstGift = { title: "첫 충전 혜택", theme: "first" as const, maxBonus: null, bonusDays: 30, endsAt: null, products: ["drip-1000", "drip-5000"] };
  const shown = CHARGE_PRODUCTS.map(p => giftChoice(p, firstGift, 0, CHARGE_PRODUCTS, 60));
  assert.deepEqual(shown.map(c => c?.use.total ?? null), [2000, 10_000, null, null, null]);
  assert.ok(shown[0]!.auto && !shown[0]!.warning);
  assert.deepEqual(shown[0]!.terms, ["계정당 첫 충전 한 번", "1,000원·5,000원 상품", "추가분은 받은 날부터 30일", "상품 보너스 대신 적용"]);
});
