import assert from "node:assert/strict";
import { test } from "node:test";
import { parseUserAgent } from "./user-agent";

test("국내 인앱 브라우저와 기기를 구분한다", () => {
  const kakao = parseUserAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 KAKAOTALK 10.8.0");
  assert.deepEqual(kakao, { bot: false, device: "mobile", browser: "카카오톡 인앱", os: "iOS" });
  const x = parseUserAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Twitter for iPhone/10.60");
  assert.equal(x.browser, "X 인앱");
  const samsung = parseUserAgent(
    "Mozilla/5.0 (Linux; Android 14; SM-S918N) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/25.0 Chrome/121.0.0.0 Mobile Safari/537.36",
  );
  assert.deepEqual(samsung, { bot: false, device: "mobile", browser: "삼성 인터넷", os: "Android" });
  const mac = parseUserAgent("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36");
  assert.deepEqual(mac, { bot: false, device: "desktop", browser: "Chrome", os: "macOS" });
  const ipad = parseUserAgent("Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1");
  assert.equal(ipad.device, "tablet");
});

test("검색 수집기·미리보기·자동화 브라우저는 봇으로 거른다", () => {
  for (const ua of [
    "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
    // 2026-12-02 운영에서 사람 방문으로 잘못 쌓이던 UA(그대로 옮김)
    "Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X Build/MMB29P) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/157.0.8103.78 Mobile Safari/537.36 (compatible; GoogleOther)",
    "Mozilla/5.0 (compatible; Google-InspectionTool/1.0;)",
    "Mozilla/5.0 (compatible; Yeti/1.1; +https://naver.me/spd)",
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/130.0.0.0 Safari/537.36",
    "facebookexternalhit/1.1",
    "kakaotalk-scrap/1.0",
    "curl/8.4.0",
    "",
  ]) {
    assert.equal(parseUserAgent(ua).bot, true, ua);
  }
  assert.equal(parseUserAgent("Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/121.0 Mobile Safari/537.36 DaumApps/6.0").bot, false);
});

test("앱 이름이 있는 틱톡만 따로 표시하고 일반 웹뷰나 크롬은 추정하지 않는다", () => {
  const base = "Mozilla/5.0 (Linux; Android 14; SM-A546S; wv) AppleWebKit/537.36 Version/4.0 Chrome/141.0.0.0 Mobile Safari/537.36";
  for (const suffix of ["TikTok/40", "musical_ly_40", "trill/41"]) {
    assert.equal(parseUserAgent(base + " " + suffix).browser, "틱톡 인앱");
  }
  assert.notEqual(parseUserAgent(base).browser, "틱톡 인앱");
});
