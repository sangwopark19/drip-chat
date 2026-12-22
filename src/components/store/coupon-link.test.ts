import assert from "node:assert/strict";
import test from "node:test";
import { safeNext } from "@/components/auth/safe-next";
import { christmasCoupon, giftOffer } from "@/components/events/gift-offer";
import { EVENTS, kst } from "@/lib/events";
import { couponAuthHref, couponCode, couponHref, couponVerification } from "./coupon-link";

const gift = EVENTS.find((e) => e.slug === "christmas-gift")!;
const during = kst("2026-12-15T15:42:00");
const store = "/store?coupon=AREUNXMAS";

test("진행 중인 선물만 가입으로 안내하고 로그인·이메일 인증 여부에 맞춰 같은 쿠폰을 연다", () => {
  const action = christmasCoupon(gift, during)!;
  const guest = giftOffer(action, { signedIn: false, needsVerify: true, signupBonus: true });
  assert.equal(guest.href, `/signup?next=${encodeURIComponent(store)}`);
  assert.equal(guest.loginHref, `/login?next=${encodeURIComponent(store)}`);
  assert.equal(guest.signupBonus, true);
  assert.equal(giftOffer(action, { signedIn: false, needsVerify: true, signupBonus: false }).signupBonus, false);
  const member = giftOffer(action, { signedIn: true, needsVerify: true, signupBonus: true });
  assert.equal(member.href, store);
  assert.equal(member.loginHref, undefined);
  assert.equal(member.signupBonus, false);
  assert.match(member.label, /인증/);
  assert.doesNotMatch(giftOffer(action, { signedIn: true, needsVerify: false, signupBonus: false }).label, /인증/);
});

test("공모전·다른 행사와 관리자가 교체하거나 조기 종료한 버튼에 전용 링크를 덧씌우지 않는다", () => {
  const action = christmasCoupon(gift, during)!;
  assert.ok(christmasCoupon(gift, gift.endsAt));
  assert.equal(christmasCoupon(gift, new Date(+gift.startsAt - 1)), undefined);
  assert.equal(christmasCoupon(gift, new Date(+gift.endsAt + 1)), undefined);
  assert.equal(christmasCoupon(EVENTS.find((e) => e.slug === "christmas")!, during), undefined);
  assert.equal(christmasCoupon({ ...gift, slug: "other" }, during), undefined);
  assert.equal(christmasCoupon({ ...gift, actions: [{ ...action, until: gift.startsAt }] }, during), undefined);
  for (const href of ["/store?coupon=OTHER", "/store?tab=rewards", `${store}&next=//evil.test`, `https://evil.test${store}`]) {
    assert.equal(christmasCoupon({ ...gift, actions: [{ ...action, href }] }, during), undefined);
  }
});

test("코드가 아닌 경로·외부 주소·추가 쿼리·중복·과도한 길이는 로그인이나 메일 주소로 넘기지 않는다", () => {
  assert.equal(couponCode("areunxmas"), "AREUNXMAS");
  assert.equal(couponCode("a-1_2"), "A-1_2");
  assert.equal(couponCode(["ABC", "ABC"]), undefined);
  for (const value of ["", "AB", "A".repeat(33), "//evil.test", "/\\evil.test", "https://evil.test", "ABC%0A", "ABC?next=//evil", "ABC&tab=charge", "ABＣ", "ABC\n"]) {
    assert.equal(couponCode(value), undefined);
    assert.equal(couponHref(value, "done"), "/store?tab=rewards");
  }
});

test("비회원 쿠폰 주소는 등록한 유입 값만 가입 화면에 이어 붙이고 복귀 경로에는 넣지 않는다", () => {
  const params = (query: Record<string, string | string[] | undefined>, verification?: "TOKEN_EXPIRED") => {
    const url = new URL(couponAuthHref("AREUNXMAS", verification, { coupon: "AREUNXMAS", ...query }), "https://areun.ai");
    assert.equal(url.origin, "https://areun.ai");
    assert.equal(url.pathname, verification ? "/login" : "/signup");
    const { next, ...rest } = Object.fromEntries(url.searchParams);
    assert.equal(next, verification ? `${store}&verify=done&error=TOKEN_EXPIRED` : store);
    return rest;
  };
  for (const utm_source of ["dc_yeo", "dc_ai", "dc_babe", "arca_yeo"]) {
    assert.deepEqual(params({ utm_source, next: "//evil.test", ref: "private", fbclid: "private" }), { utm_source });
    assert.deepEqual(params({ utm_source }, "TOKEN_EXPIRED"), { utm_source });
  }
  const ad = { utm_source: "youtube", utm_medium: "paid_social", utm_campaign: "chae_xmas26_shorts" };
  assert.deepEqual(params({ ...ad, utm_content: "return_dialogue", utm_term: "private", gclid: "private" }), { ...ad, utm_content: "return_dialogue" });
  assert.deepEqual(params({ ...ad, utm_content: "https://evil.test" }), ad);
  const tiktok = { utm_source: "tiktok", utm_medium: "paid_social", utm_campaign: "xmas26_carousel" };
  assert.deepEqual(params({ ...tiktok, utm_content: "tiktok_only_1216" }), { ...tiktok, utm_content: "tiktok_only_1216" });
  for (const other of [{}, { utm_source: "dc_other" }, { utm_source: ["dc_yeo", "dc_yeo"] }, { utm_source: "dc_yeo", utm_medium: "any" },
    { utm_source: "https://evil.test" }, { ...ad, utm_campaign: "unknown" }, { ...ad, utm_medium: ["paid_social", "x"] }]) {
    assert.deepEqual(params(other), {}, JSON.stringify(other));
  }
  assert.equal(couponAuthHref("AREUNXMAS"), `/signup?next=${encodeURIComponent(store)}`);
});

test("메일 콜백은 세션이 없어도 코드와 오류만 가지고 로그인으로 이어간다", () => {
  assert.equal(couponVerification(["done", "done"], undefined), undefined);
  assert.equal(couponVerification(undefined, "TOKEN_EXPIRED"), undefined);
  assert.equal(couponVerification("done", "https://evil.test"), "INVALID_TOKEN");
  assert.equal(couponVerification("done", ["TOKEN_EXPIRED"]), "INVALID_TOKEN");
  for (const error of [undefined, "TOKEN_EXPIRED", "INVALID_TOKEN"] as const) {
    const verification = couponVerification("done", error);
    const url = new URL(couponAuthHref("AREUNXMAS", verification), "https://areun.ai");
    assert.equal(url.pathname, "/login");
    assert.equal(safeNext(url.searchParams.get("next")), `${store}&verify=done${error ? `&error=${error}` : ""}`);
  }
});
