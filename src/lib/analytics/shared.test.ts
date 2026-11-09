import assert from "node:assert/strict";
import { test } from "node:test";
import { COOKIE_CONSENT_VERSION, isUntrackedPath, parseCookieConsent, sanitizePath, sanitizeReferrer, sanitizeSearch } from "./shared";

test("쿠키 동의: 옛 버전 '모두 허용'은 다시 묻고, '필수만 허용'은 그대로 둔다", () => {
  assert.equal(parseCookieConsent(null), null);
  assert.equal(parseCookieConsent("깨진 값"), null);
  assert.equal(parseCookieConsent(JSON.stringify({ choice: "all", at: "2026-10-01" })), null);
  assert.equal(parseCookieConsent(JSON.stringify({ choice: "all", v: COOKIE_CONSENT_VERSION - 1 })), null);
  assert.equal(parseCookieConsent(JSON.stringify({ choice: "all", v: COOKIE_CONSENT_VERSION })), "all");
  assert.equal(parseCookieConsent(JSON.stringify({ choice: "essential" })), "essential");
});

test("쿼리는 화면 구분 값만 남기고 토큰·이메일·UTM은 버린다", () => {
  assert.equal(sanitizeSearch("?tab=charge&token=abc&email=a%40b.com"), "?tab=charge");
  assert.equal(sanitizeSearch("?utm_source=x&orderId=ord_1"), "");
  assert.equal(sanitizeSearch(""), "");
  assert.equal(sanitizeSearch("q=다정공&page=2"), "?q=%EB%8B%A4%EC%A0%95%EA%B3%B5&page=2");
});

test("경로는 쿼리·해시를 떼고 길이를 줄인다", () => {
  assert.equal(sanitizePath("/store?tab=charge#x"), "/store");
  assert.equal(sanitizePath("character/abc"), "/character/abc");
  assert.equal(sanitizePath(`/${"a".repeat(400)}`).length, 300);
});

test("이전 페이지 주소는 외부 사이트만 쿼리 없이 남긴다", () => {
  assert.deepEqual(sanitizeReferrer("https://www.google.com/search?q=아른", "areun.ai"), { referrer: "https://www.google.com/search", host: "google.com" });
  assert.deepEqual(sanitizeReferrer("https://areun.ai/store?x=1", "areun.ai"), { referrer: "", host: "" });
  assert.deepEqual(sanitizeReferrer("https://www.areun.ai/", "areun.ai"), { referrer: "", host: "" });
  assert.deepEqual(sanitizeReferrer("android-app://com.kakao.talk/", "areun.ai"), { referrer: "", host: "" });
  assert.deepEqual(sanitizeReferrer("", "areun.ai"), { referrer: "", host: "" });
});

test("관리자 화면과 API는 수집하지 않는다", () => {
  assert.equal(isUntrackedPath("/admin"), true);
  assert.equal(isUntrackedPath("/admin/analytics"), true);
  assert.equal(isUntrackedPath("/api/collect"), true);
  assert.equal(isUntrackedPath("/administrator"), false);
  assert.equal(isUntrackedPath("/"), false);
});
