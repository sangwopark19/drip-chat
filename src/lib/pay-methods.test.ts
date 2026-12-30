import assert from "node:assert/strict";
import { test } from "node:test";
import { easyMethodOf, formatPayRoutes, parsePayRoutes, PAY_METHOD_LABEL, PAY_METHODS, payChoices, payMethodOf, pickMethod, type PayMenu } from "./pay-methods";

const menu = (routes: PayMenu["routes"], tossLeft = 49_999): PayMenu => ({ routes, tossLeft, test: false, adultUntil: "2027-12-28T00:00:00.000Z" });
const card = { method: "card", gateway: "firstpay" } as const;

test("설정 문자열은 아는 경로와 단계만 열고 나머지는 닫힌 것으로 본다", () => {
  assert.deepEqual(parsePayRoutes(""), {});
  assert.deepEqual(parsePayRoutes("toss.kakaopay:all, firstpay.naverpay:admin,toss.tosspay:off,firstpay.card:all,toss.unknown:all,toss.payco:yes,junk"),
    { "toss.kakaopay": "all", "firstpay.naverpay": "admin" });
  const saved = formatPayRoutes({ "firstpay.naverpay": "admin", "toss.kakaopay": "all", "toss.card": "off" });
  assert.equal(saved, "toss.kakaopay:all,firstpay.naverpay:admin");
  assert.equal(formatPayRoutes(parsePayRoutes(saved)), saved);
});

test("토스 충전은 하루 5만 원 미만에서만 고를 수 있고 이용권은 한도를 보지 않는다", () => {
  const routes = [{ method: "kakaopay", gateway: "toss" } as const, card];
  const blocked = (price: number, left = 49_999, kind: "charge" | "pass" = "charge") =>
    payChoices(menu(routes, left), kind, price).find((c) => c.method === "kakaopay")!.blocked;
  assert.equal(blocked(30_000), null);
  assert.match(blocked(50_000)!, /한 번에 5만 원 미만/);
  // 3만 원을 한 번 충전한 날에는 3만 원을 더 살 수 없고 1만 원은 살 수 있다.
  assert.match(blocked(30_000, 19_999)!, /오늘은/);
  assert.equal(blocked(10_000, 19_999), null);
  assert.equal(blocked(50_000, 0, "pass"), null);
  assert.equal(payChoices(menu(routes, 0), "charge", 50_000).find((c) => c.method === "card")!.blocked, null);
});

test("같은 수단에 결제사가 둘이면 앞의 결제사를 쓰고, 한도를 넘으면 다음 결제사로 받는다", () => {
  const routes = [{ method: "card", gateway: "toss" } as const, { method: "kakaopay", gateway: "toss" } as const, { method: "kakaopay", gateway: "firstpay" } as const, card];
  assert.deepEqual(payChoices(menu(routes), "charge", 10_000).map((c) => `${c.gateway}.${c.method}`), ["toss.kakaopay", "toss.card"]);
  assert.deepEqual(payChoices(menu(routes), "charge", 50_000).map((c) => `${c.gateway}.${c.method}`), ["firstpay.kakaopay", "firstpay.card"]);
});

test("주문의 수단 이름에서 고른 수단을 되찾는다", () => {
  assert.equal(easyMethodOf("삼성월렛 (머니)"), "samsungwallet");
  for (const method of PAY_METHODS) assert.equal(payMethodOf(PAY_METHOD_LABEL[method]), method);
  assert.equal(payMethodOf("카카오페이 (국민카드)"), "kakaopay");
  assert.equal(payMethodOf("신용카드 (국민카드)"), "card");
  assert.equal(payMethodOf("간편결제"), null);
  assert.equal(payMethodOf(null), null);
  assert.equal(easyMethodOf("신용카드"), null);
  assert.equal(easyMethodOf("네이버페이 (머니)"), "naverpay");
});

test("추가 간편결제는 KPN에만 열 수 있고 기존 설정과 순서를 보존한다", () => {
  const original = "firstpay.kakaopay:all,firstpay.naverpay:all,firstpay.tosspay:all";
  assert.equal(formatPayRoutes(parsePayRoutes(original)), original);
  for (const method of ["samsungpay", "samsungwallet", "lpay", "elevenpay"]) {
    const value = `${original},firstpay.${method}:admin`;
    assert.equal(formatPayRoutes(parsePayRoutes(`${value},toss.${method}:all`)), value);
  }
});

test("마지막에 쓴 수단을 먼저 고르되 막혔으면 쓸 수 있는 첫 수단으로 바꾼다", () => {
  const choices = payChoices(menu([{ method: "kakaopay", gateway: "toss" }, { method: "naverpay", gateway: "firstpay" }, card], 0), "charge", 10_000);
  assert.equal(pickMethod(choices, null, "card"), "card");
  assert.equal(pickMethod(choices, null, "kakaopay"), "naverpay");
  assert.equal(pickMethod(choices, "card", "naverpay"), "card");
  assert.equal(pickMethod([], null, "kakaopay"), "card");
});
