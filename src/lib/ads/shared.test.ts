import assert from "node:assert/strict";
import test from "node:test";
import {
  AD_PENDING_MAX_AGE_MS,
  googlePageLocation,
  isAdBlockedPath,
  isAdShareableUrl,
  parseAdsConfig,
  parsePendingConversions,
  parseSentIds,
} from "./shared";

test("매체 ID가 없거나 형식이 틀리면 광고 설정이 없다", () => {
  assert.equal(parseAdsConfig({}), null);
  assert.equal(parseAdsConfig({ metaPixelId: " ", googleAdsId: "" }), null);
  assert.equal(parseAdsConfig({ metaPixelId: "abc'); alert(1);//", googleAdsId: "G-12345" }), null);
  // 라벨만 있고 ID가 없으면 켜지지 않는다.
  assert.equal(parseAdsConfig({ googleSignUpLabel: "AbCdEfGhIj" }), null);
});

test("있는 매체만 켜고 Google 라벨은 형식이 맞는 전환만 남긴다", () => {
  assert.deepEqual(parseAdsConfig({ metaPixelId: " 123456789012345 " }), { metaPixelId: "123456789012345", googleAdsId: "", googleLabels: {} });
  assert.deepEqual(
    parseAdsConfig({ googleAdsId: "AW-1234567890", googleSignUpLabel: "AbC_dEf-123", googleFirstChatLabel: "bad label", googlePurchaseLabel: "" }),
    { metaPixelId: "", googleAdsId: "AW-1234567890", googleLabels: { sign_up: "AbC_dEf-123" } },
  );
  // Google ID가 없으면 라벨도 쓰지 않는다.
  assert.deepEqual(parseAdsConfig({ metaPixelId: "123456789012345", googlePurchaseLabel: "AbCdEfGhIj" })?.googleLabels, {});
});

test("민감 화면은 접두어 단위로 막고 비슷한 이름의 다른 화면은 막지 않는다", () => {
  for (const path of ["/adult", "/identity/mock", "/store/card", "/store/payment/checkout", "/login", "/signup", "/reset-password", "/forgot-password",
    "/settings", "/settings/analytics", "/me/earnings", "/admin/analytics/ads", "/feedback", "/api/collect", "/withdrawal", "/delete-account"]) {
    assert.equal(isAdBlockedPath(path), true, path);
  }
  for (const path of ["/", "/character/abc", "/store", "/store/payment/success", "/chat/room", "/me", "/adults", "/login-help", "/storefront/card"]) {
    assert.equal(isAdBlockedPath(path), false, path);
  }
});

test("아는 쿼리만 붙은 주소에서만 광고사로 보낸다", () => {
  assert.equal(isAdShareableUrl("/", ""), true);
  assert.equal(isAdShareableUrl("/character/abc", "?utm_source=instagram&utm_medium=paid_social&utm_campaign=areun_ig_dec26&fbclid=IwAR"), true);
  assert.equal(isAdShareableUrl("/character/abc", "?utm_source=youtube&utm_campaign=chae_xmas26_shorts&gclid=x&gbraid=y&gad_source=2&gad_campaignid=3&ref=yt"), true);
  assert.equal(isAdShareableUrl("/ranking", "?tab=weekly&pairing=bl&page=2"), true);
  assert.equal(isAdShareableUrl("/store/payment/success", "?orderId=ord_abc123"), true);
  // 검색어·토큰·결제 키처럼 모르는 값이 하나라도 있으면 보내지 않는다.
  assert.equal(isAdShareableUrl("/search", "?q=내+이름"), false);
  assert.equal(isAdShareableUrl("/store/payment/success", "?orderId=ord_abc123&paymentKey=secret&amount=5000"), false);
  assert.equal(isAdShareableUrl("/", "?utm_source=x&token=secret"), false);
  assert.equal(isAdShareableUrl("/", "?utm_source[]=x"), false);
  // 막은 화면은 쿼리와 관계없이 보내지 않는다.
  assert.equal(isAdShareableUrl("/login", "?utm_source=tiktok"), false);
  assert.equal(isAdShareableUrl("/adult", ""), false);
});

test("Google로 보내는 주소에는 경로와 캠페인·Google 클릭 값만 남는다", () => {
  assert.equal(googlePageLocation("https://areun.ai", "/character/abc", ""), "https://areun.ai/character/abc");
  assert.equal(
    googlePageLocation("https://areun.ai", "/character/abc", "?utm_source=youtube&gclid=abc&fbclid=meta&ref=code&tab=info&orderId=ord_1"),
    "https://areun.ai/character/abc?utm_source=youtube&gclid=abc",
  );
});

test("대기열은 형식이 맞고 한 시간 안에 생긴 전환만 중복 없이 읽는다", () => {
  const now = 1_800_000_000_000;
  const raw = JSON.stringify([
    { n: "sign_up", id: "abcdef123456", at: now - 1000 },
    { n: "sign_up", id: "abcdef123456", at: now - 500 },
    { n: "purchase", id: "ord_abc123", v: 5000, at: now - 2000 },
    { n: "purchase", id: "ord_zero00", v: -1, at: now - 2000 },
    { n: "purchase", id: "ord_old000", v: 5000, at: now - AD_PENDING_MAX_AGE_MS - 1 },
    { n: "purchase", id: "ord_future", v: 5000, at: now + 60_000 },
    { n: "page_view", id: "abcdef123457", at: now },
    { n: "first_chat", id: "bad id!", at: now },
    { n: "first_chat", id: "fedcba654321", at: now, email: "someone@example.com" },
    null,
  ]);
  assert.deepEqual(parsePendingConversions(raw, now), [
    { n: "sign_up", id: "abcdef123456", at: now - 1000 },
    { n: "purchase", id: "ord_abc123", v: 5000, at: now - 2000 },
    { n: "purchase", id: "ord_zero00", at: now - 2000 },
    { n: "first_chat", id: "fedcba654321", at: now },
  ]);
  assert.deepEqual(parsePendingConversions("not json", now), []);
  assert.deepEqual(parsePendingConversions('{"n":"sign_up"}', now), []);
  assert.deepEqual(parsePendingConversions(null, now), []);
});

test("보낸 주문번호는 형식이 맞는 최근 20개만 남긴다", () => {
  assert.deepEqual(parseSentIds(JSON.stringify(["ord_abc123", 5, "x", "ord_def456"])), ["ord_abc123", "ord_def456"]);
  assert.equal(parseSentIds(JSON.stringify(Array.from({ length: 30 }, (_, i) => `ord_${String(i).padStart(6, "0")}`))).length, 20);
  assert.deepEqual(parseSentIds("{"), []);
});
