import assert from "node:assert/strict";
import { test } from "node:test";
import type { PayMenu } from "@/lib/pay-methods";
import { paymentOptions } from "./payment-options";

const menu: PayMenu = {
  routes: [
    { gateway: "toss", method: "kakaopay" }, { gateway: "toss", method: "tosspay" },
    { gateway: "toss", method: "card" }, { gateway: "firstpay", method: "card" },
  ],
  tossLeft: 49_999, test: false,
};

test("카드 안내는 실제 선택한 결제사를 따르고 5만원 충전은 KPN 카드를 안내한다", () => {
  assert.equal(paymentOptions(menu, "charge", 10000, "card", null).gateway, "toss");
  const high = paymentOptions(menu, "charge", 50000, null, "tosspay");
  assert.equal(high.method, "card");
  assert.equal(high.gateway, "firstpay");
  assert.match(high.limitNotice!, /카카오페이·토스페이.*30,000원.*50,000원은 카드/);
  assert.equal(high.unavailable, false);
});

test("하루 잔여 한도로 살 수 있는 상품을 안내하고, 이용권에는 충전 한도를 적용하지 않는다", () => {
  const part = { ...menu, tossLeft: 19_999 };
  assert.match(paymentOptions(part, "charge", 30000, null, null).limitNotice!, /10,000원 이하/);
  const last = paymentOptions(part, "charge", 10000, null, "tosspay");
  assert.equal(last.limitNotice, null);
  assert.equal(last.method, "tosspay");
  assert.equal(paymentOptions(part, "pass", 50000, null, null).limitNotice, null);
  assert.match(paymentOptions({ ...menu, tossLeft: 999 }, "charge", 1000, null, null).limitNotice!, /오늘은 충전할 수 없어요.*카드/);
});

test("같은 간편결제를 KPN으로 받을 수 있으면 차단하지 않고, 결제 가능한 수단이 없으면 진행을 막는다", () => {
  const dual: PayMenu = { ...menu, routes: [...menu.routes, { gateway: "firstpay", method: "kakaopay" }] };
  const choice = paymentOptions(dual, "charge", 50000, "kakaopay", null);
  assert.equal(choice.gateway, "firstpay");
  assert.doesNotMatch(choice.limitNotice!, /카카오페이/);
  const review: PayMenu = { routes: [{ gateway: "toss", method: "card" }], tossLeft: 0, test: true };
  const empty = paymentOptions(review, "charge", 1000, null, null);
  assert.equal(empty.unavailable, true);
  assert.doesNotMatch(empty.limitNotice!, /카드로 결제/);
  assert.equal(paymentOptions({ ...menu, routes: [] }, "charge", 1000, null, null).unavailable, true);
  assert.equal(paymentOptions(null, "charge", 1000, null, null).unavailable, false);
});
