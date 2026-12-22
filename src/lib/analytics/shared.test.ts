import assert from "node:assert/strict";
import { test } from "node:test";
import { clickLabel, COOKIE_CONSENT_VERSION, isAnalyticsAllowed, isCommunityEntry, isPaidEntry, isShareEntry, isConversationPath, isSamePress, isUntrackedPath, parseCookieConsent, sanitizePath, sanitizeReferrer, sanitizeSearch } from "./shared";

test("쿠키 동의: 옛 버전 '모두 허용'은 다시 묻고, '필수만 허용'은 그대로 둔다", () => {
  assert.equal(parseCookieConsent(null), null);
  assert.equal(parseCookieConsent("깨진 값"), null);
  assert.equal(parseCookieConsent(JSON.stringify({ choice: "all", at: "2026-10-01" })), null);
  assert.equal(parseCookieConsent(JSON.stringify({ choice: "all", v: COOKIE_CONSENT_VERSION - 1 })), null);
  assert.equal(parseCookieConsent(JSON.stringify({ choice: "all", v: COOKIE_CONSENT_VERSION })), "all");
  assert.equal(parseCookieConsent(JSON.stringify({ choice: "essential" })), "essential");
});

test("방문 분석: 고르지 않았거나 켰으면 하고, 직접 끈 브라우저만 뺀다", () => {
  assert.equal(isAnalyticsAllowed(null), true);
  assert.equal(isAnalyticsAllowed("깨진 값"), true);
  assert.equal(isAnalyticsAllowed(JSON.stringify({ choice: "all", v: COOKIE_CONSENT_VERSION - 1 })), true);
  assert.equal(isAnalyticsAllowed(JSON.stringify({ choice: "all", v: COOKIE_CONSENT_VERSION })), true);
  assert.equal(isAnalyticsAllowed(JSON.stringify({ choice: "essential" })), false);
  assert.equal(isAnalyticsAllowed(JSON.stringify({ choice: "essential", v: COOKIE_CONSENT_VERSION })), false);
});

test("방문 분석: 저장소를 못 쓰면 끈 선택을 지킬 수 없어 처음부터 끄고, 그 탭에서 켠 경우만 한다", () => {
  assert.equal(isAnalyticsAllowed(null, false), false);
  assert.equal(isAnalyticsAllowed(JSON.stringify({ choice: "essential", v: COOKIE_CONSENT_VERSION }), false), false);
  assert.equal(isAnalyticsAllowed(JSON.stringify({ choice: "all", v: COOKIE_CONSENT_VERSION }), false), true);
  assert.equal(isAnalyticsAllowed(null, true), true);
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

test("관리자 화면, 비공개 피드백과 API는 수집하지 않는다", () => {
  assert.equal(isUntrackedPath("/admin"), true);
  assert.equal(isUntrackedPath("/admin/analytics"), true);
  assert.equal(isUntrackedPath("/api/collect"), true);
  assert.equal(isUntrackedPath("/feedback"), true);
  assert.equal(isUntrackedPath("/feedback/private-thread"), true);
  assert.equal(isUntrackedPath("/administrator"), false);
  assert.equal(isUntrackedPath("/"), false);
});

test("대화 화면 경로를 가린다", () => {
  for (const path of ["/chat", "/chat/abc", "/chats", "/chats/hidden"]) assert.equal(isConversationPath(path), true, path);
  for (const path of ["/", "/character/abc", "/chatting", "/settings/chat"]) assert.equal(isConversationPath(path), false, path);
});

test("클릭 이름: 대화 화면에서는 화면 글자를 읽지 않고 aria-label만 쓴다", () => {
  const leak = () => {
    throw new Error("대화 화면의 글자를 읽었다");
  };
  assert.equal(clickLabel("/chat/abc", null, leak), "");
  assert.equal(clickLabel("/chats", null, leak), "");
  assert.equal(clickLabel("/chat/abc", "다시 생성", leak), "다시 생성");
  assert.equal(clickLabel("/store", null, () => "  드립  충전\n하기 "), "드립 충전 하기");
  assert.equal(clickLabel("/store", "메뉴", () => "무시"), "메뉴");
  assert.equal(clickLabel("/store", null, () => "가".repeat(100)).length, 60);
});

test("클릭은 거의 같은 자리에서 3초 안에 뗀 앞선 누름과 한 번의 누름으로 본다", () => {
  const down = { x: 100, y: 200, at: 1000 };
  assert.equal(isSamePress(down, { x: 100, y: 200, at: 1200 }), true);
  assert.equal(isSamePress(down, { x: 108, y: 195, at: 4000 }), true);
  assert.equal(isSamePress(down, { x: 140, y: 200, at: 1200 }), false);
  assert.equal(isSamePress(down, { x: 100, y: 240, at: 1200 }), false);
  assert.equal(isSamePress(down, { x: 100, y: 200, at: 4001 }), false);
});

test("완전한 유료 광고 진입만 새 방문을 시작하고 다시 열거나 인증에서 돌아올 때는 이어 간다", () => {
  const query = "?utm_source=x&utm_campaign=winter&utm_medium=paid_social&twclid=ignored";
  assert.equal(isPaidEntry(query, "navigate"), true);
  assert.equal(isPaidEntry(query, "reload"), false);
  assert.equal(isPaidEntry(query, "back_forward"), false);
  assert.equal(isPaidEntry("?utm_medium=paid_social"), false);
  assert.equal(isPaidEntry("?next=%2F&signup=temporary"), false);
  assert.equal(isPaidEntry(query.replace("paid_social", "organic")), false);
});

test("등록한 커뮤니티 글의 새 방문만 분리한다", () => {
  for (const q of ["?utm_source=dc_yeo", "?utm_source=arca_yeo&fbclid=ignored", "?next=%2F&utm_source=dc_ai", "?open=google&utm_source=dc_babe&utm_content=browser_switch"]) {
    assert.equal(isCommunityEntry(q, "navigate"), true, q);
    assert.equal(isCommunityEntry(q, "reload"), false);
    assert.equal(isCommunityEntry(q, "back_forward"), false);
    assert.equal(isPaidEntry(q) || isShareEntry(q), false);
  }
  for (const q of ["", "?utm_source=other", "?utm_source=dc_yeo&utm_source=dc_yeo", "?utm_source=dc_yeo&utm_medium=paid_social",
    "?utm_source=dc_yeo&utm_medium=a&utm_medium=b", "?utm_source=dc_yeo&utm_content=any"]) assert.equal(isCommunityEntry(q), false, q);
});

test("제작자·공식·독자 공유의 새 방문만 분리한다", () => {
  for (const medium of ["creator","owned","share"]) {
    const q = "?utm_source=site&utm_campaign=scene_share&utm_medium=" + medium;
    assert.equal(isShareEntry(q, "navigate"), true);
    assert.equal(isShareEntry(q, "reload"), false);
    assert.equal(isShareEntry(q, "back_forward"), false);
    assert.equal(isShareEntry(q + "&utm_campaign=ambiguous"), false);
    assert.equal(isShareEntry("?utm_medium=" + medium), false);
  }
});
