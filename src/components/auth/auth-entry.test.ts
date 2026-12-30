import assert from "node:assert/strict";
import { test } from "node:test";
import { isInAppBrowser } from "@/lib/in-app-browser";
import { getSocialProviderAvailability } from "@/lib/social-auth-shared";
import { authBrowser, guestKakaoBrowser, browserEntryPath, browserEntryUrl, chromeIntent, couponTarget, embeddedPlatform, instagramSafariLink, prepareBrowserMenu, publicWorkId } from "./auth-entry";
import { authErrorMessage, socialErrorCode } from "./auth-error";
import { safeNext, withNext } from "./safe-next";

test("TikTok·제휴 광고·X·일반 웹뷰에는 Google 인증 전에 브라우저 열기를 제공한다", () => {
  for (const ua of [
    "TikTok/40", "musical_ly_39.0.1", "trill/41", "BytedanceWebview/d8a", "PangleSDK/6.5", "Pangolin/5.4",
    "Twitter for iPhone/10.5", "TwitterAndroid", "X for Android", "KAKAOTALK", "Instagram", "FBAN/FBIOS",
    "Mozilla/5.0 (Linux; Android 13; SM-G998N; wv) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36",
    "Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148",
  ]) assert.equal(isInAppBrowser(ua), true, ua);
});

test("틱톡은 Google 설정과 무관하게 카카오를 외부로 넘기며 외부에서는 다시 앱 전환을 요구하지 않는다", () => {
  const providers = { kakao: true, google: false, apple: false };
  for (const ua of ["Android; wv) musical_ly/40", "Android TikTokLite/40", "iPhone AppleWebKit Mobile TikTok/41", "iPhone trill/41"]) {
    assert.ok(authBrowser(ua, undefined, providers).externalKakao);
    assert.equal(authBrowser(ua, "kakao", providers).provider, "kakao");
  }
  for (const ua of ["Android; wv) Instagram", "Android PangleSDK/6.5", "iPhone KAKAOTALK", "Android; wv)", null]) {
    assert.equal(authBrowser(ua, undefined, providers).externalKakao, false);
  }
  const chrome = "Android Chrome/140 Mobile Safari/537";
  const external = authBrowser(chrome, "kakao", providers);
  assert.equal(external.provider, "kakao");
  assert.equal(external.externalKakao, false);
  assert.equal(external.talkBrowser, true);
  assert.equal(authBrowser("Macintosh AppleWebKit Safari/605", "kakao", providers).talkBrowser, false);
  assert.equal(authBrowser("Android; wv)", "kakao", providers).externalKakao, true);
  for (const invalid of [["kakao","google"], "google", "apple", "unknown"]) {
    assert.equal(authBrowser(chrome, invalid, providers).provider, undefined);
  }
  assert.equal(authBrowser(chrome, "google", { ...providers, google: true }).provider, "google");
});

test("앱 안에서 넘긴 Apple 로그인은 외부 브라우저에서 이어 가고 카카오 전환에는 영향을 주지 않는다", () => {
  const providers = { kakao: true, google: true, apple: true };
  const app = authBrowser("iPhone AppleWebKit Mobile/15E148 Instagram", "apple", providers);
  assert.deepEqual([app.embedded, app.provider, app.externalKakao], ["ios", "apple", false]);
  const safari = authBrowser("Mozilla/5.0 (iPhone) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1", "apple", providers);
  assert.deepEqual([safari.embedded, safari.provider], [undefined, "apple"]);
});

test("iPhone 인스타그램에서만 Safari를 바로 열고 다른 앱은 메뉴로 안내한다", () => {
  const providers = { kakao: true, google: true, apple: true };
  assert.equal(authBrowser("Mozilla/5.0 (iPhone) AppleWebKit/605.1.15 Mobile/22H20 Instagram 410.0.0.29.70 (iPhone14,5)", undefined, providers).opensSafari, true);
  for (const ua of ["iPhone Mobile/15E148 Barcelona 410.0 Instagram", "Android; wv) Instagram 410.0", "iPhone Mobile/15E148 [FBAN/FBIOS]",
    "iPhone KAKAOTALK", "Mozilla/5.0 (iPhone) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1", null]) {
    assert.equal(authBrowser(ua, undefined, providers).opensSafari, false, String(ua));
  }
  const url = browserEntryUrl("/signup?next=%2Fchat%2Fguest", "https://areun.ai", "apple");
  const link = instagramSafariLink(url);
  assert.ok(link?.startsWith("instagram://extbrowser/?url=https%3A%2F%2Fareun.ai%2Fsignup%3F"));
  assert.equal(new URL(link!).searchParams.get("url"), url.href);
  for (const other of ["http://areun.ai/signup", "https://areun.ai/store", "https://a:b@areun.ai/login", "https://areun.ai/login#x"]) {
    assert.equal(instagramSafariLink(new URL(other)), undefined, other);
  }
});

test("외부 인증 링크와 Chrome 대체 주소는 공급자와 공개 소재만 보존한다", () => {
  const path = browserEntryPath("signup", "/chat/start?ticket=private");
  for (const provider of ["google", "kakao", "apple"] as const) {
    const url = browserEntryUrl(path, "https://areun.ai", provider, {
      utm_source: "tiktok", utm_medium: "paid_social", utm_campaign: "xmas26_carousel", utm_content: "ugc_box_b",
      utm_term: "private", ttclid: "private", visitor: "private", state: "private", open: "other",
    });
    assert.deepEqual(Object.fromEntries(url.searchParams), {
      open: provider, utm_source: "tiktok", utm_medium: "paid_social", utm_campaign: "xmas26_carousel",
      utm_content: "ugc_box_b", utm_term: "browser_switch",
    });
    assert.ok(chromeIntent(url)?.includes(encodeURIComponent(url.href)));
    assert.doesNotMatch(url.href, /private/);
    assert.equal(browserEntryUrl(path, url.origin, provider).search, "?open=" + provider);
    assert.equal(browserEntryUrl(path, url.origin, provider, {
      utm_source: "tiktok", utm_medium: "paid_social", utm_campaign: "xmas26_carousel", utm_content: "unknown",
    }).searchParams.get("utm_content"), "browser_switch");
    const work = { utm_source: "postype", utm_medium: "paid_social", utm_campaign: "chae_xmas26_pop_b", utm_content: "wish_question", utm_term: "private" };
    assert.deepEqual(Object.fromEntries(browserEntryUrl(path, url.origin, provider, work).searchParams), {
      open: provider, utm_source: "postype", utm_medium: "paid_social", utm_campaign: "chae_xmas26_pop_b", utm_content: "browser_switch",
    });
    assert.deepEqual(Object.fromEntries(browserEntryUrl(path, url.origin, provider, {
      utm_source: "instagram", utm_medium: "paid_social", utm_campaign: "areun_ig_dec26", utm_content: "chae_reel_a", fbclid: "private",
    }).searchParams), {
      open: provider, utm_source: "instagram", utm_medium: "paid_social", utm_campaign: "areun_ig_dec26", utm_content: "chae_reel_a", utm_term: "browser_switch",
    });
    for (const other of [{ ...work, utm_source: "youtube" }, { ...work, utm_campaign: "unknown" }, { ...work, utm_medium: "social" }]) {
      assert.equal(browserEntryUrl(path, url.origin, provider, other).search, "?open=" + provider);
    }
  }
});

test("커뮤니티 글의 유입 값은 인증 브라우저를 바꿔도 남기고 등록하지 않은 값은 버린다", () => {
  const search = (utm: Record<string, string>) =>
    Object.fromEntries(browserEntryUrl("/signup", "https://areun.ai", "google", utm).searchParams);
  const switched = { open: "google", utm_source: "dc_yeo", utm_content: "browser_switch" };
  assert.deepEqual(search({ utm_source: "dc_yeo", ref: "private" }), switched);
  assert.deepEqual(search({ utm_source: "dc_yeo", utm_content: "browser_switch" }), switched);
  assert.deepEqual(search({ utm_source: "dc_other" }), { open: "google" });
  assert.deepEqual(search({ utm_source: "dc_yeo", utm_medium: "social" }), { open: "google" });
  assert.deepEqual(search({ utm_source: "dc_yeo", utm_content: "private" }), { open: "google" });
});

test("일반 브라우저와 정보 부족 시 Google 직접 인증을 유지한다", () => {
  for (const ua of [
    null, "", "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15",
    "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/142.0 Mobile Safari/537.36",
    "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 SamsungBrowser/25.0 Chrome/121.0 Mobile Safari/537.36",
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1",
    "Mozilla/5.0 (iPad) AppleWebKit/605.1.15 CriOS/140.0 Mobile/15E148",
  ]) assert.equal(isInAppBrowser(ua), false, ua ?? "");
});

test("상점 리워드의 정확한 쿠폰만 인식하고 인증 화면 전환은 원래 목적지를 보존한다", () => {
  for (const next of ["/store?coupon=areunxmas", "/store?tab=rewards&coupon=AREUNXMAS", "/store?coupon=AREUNXMAS&verify=done"]) {
    assert.equal(couponTarget(next), "AREUNXMAS");
    for (const path of ["/login", "/signup"] as const) {
      const url = new URL(withNext(path, next), "https://example.test");
      assert.equal(url.pathname, path);
      assert.equal(safeNext(url.searchParams.get("next")), next);
    }
  }
  for (const next of [
    "/store?coupon=AREUNXMAS&coupon=X", "/store?coupon=abc%40test", "/store?tab=history&coupon=AREUNXMAS",
    "/store?coupon=A", "/store?coupon=AREUNXMAS&tab=reward&tab=rewards", "/chat?coupon=AREUNXMAS",
    "//elsewhere.test/store?coupon=AREUNXMAS", "https://example.test/store?coupon=AREUNXMAS",
  ]) assert.equal(couponTarget(next), undefined, next);
});

test("복사 주소는 공개 행사 경로만 재구성하고 서명·쿼리·개인 코드를 옮기지 않는다", () => {
  assert.equal(browserEntryPath("signup", "/store?coupon=AREUNXMAS&verify=done&token=secret#email"),
    "/signup?next=%2Fstore%3Fcoupon%3DAREUNXMAS");
  assert.equal(browserEntryPath("login", "/store?coupon=PRIVATE123"), "/login?next=%2Fstore%3Ftab%3Drewards");
  assert.equal(browserEntryPath("signup", "/events/christmas-gift?verify=done&token=secret#email"), "/signup?next=%2Fevents%2Fchristmas-gift");
  for (const next of [
    "/login?signup=secret&error=anything", "/api/auth/callback/google?code=secret&state=secret",
    "/chat/start?ticket=secret", "/settings/account?email=user@example.test", "/secret#token",
    "/api/identity/result?token=secret", "/store?coupon=AREUNXMAS&coupon=PRIVATE123", "/\t/elsewhere.test",
  ]) assert.equal(browserEntryPath("signup", next), "/signup");
});

test("카카오는 REST API 키와 시크릿이 모두 있을 때만 활성화한다", () => {
  for (const empty of ["", " ", undefined]) {
    assert.equal(getSocialProviderAvailability({ KAKAO_CLIENT_ID: empty, KAKAO_CLIENT_SECRET: "fixture" }).kakao, false);
    assert.equal(getSocialProviderAvailability({ KAKAO_CLIENT_ID: "fixture", KAKAO_CLIENT_SECRET: empty }).kakao, false);
  }
  assert.deepEqual(getSocialProviderAvailability({ KAKAO_CLIENT_ID: "fixture", KAKAO_CLIENT_SECRET: "fixture" }),
    { kakao: true, apple: false, google: false });
});

test("OAuth 오류 화면에는 등록한 코드 외의 상세 메시지·링크를 넘기지 않는다", () => {
  assert.match(authErrorMessage({ code: "disallowed_useragent" }), /외부 브라우저/);
  assert.equal(socialErrorCode("account_not_linked"), "ACCOUNT_NOT_LINKED");
  assert.equal(socialErrorCode("user@example.test?token=private"), "SOCIAL_SIGNUP_RETRY");
});

test("외부 브라우저에는 서버에서 확인한 전체 이용가 공개 작품의 상세 주소만 이어 준다", () => {
  const id = "0b2d91b2-754e-4b88-a5d5-daf75629fc0e";
  const character = { id, isAdult: false, visibility: "public", moderation: "ok" } as const;
  const ticket = "/chat/start?ticket=private&name=reader#secret";
  assert.equal(browserEntryPath("signup", ticket, publicWorkId(character)), "/signup?next=%2Fcharacter%2F" + id);
  assert.equal(browserEntryPath("login", "/character/" + id + "?private=1", publicWorkId(character)), "/login?next=%2Fcharacter%2F" + id);
  assert.equal(browserEntryPath("signup", "/character/" + id), "/signup");
  assert.equal(browserEntryPath("login", ticket, id + "?secret=true"), "/login");
  for (const overrides of [{ isAdult: true }, { visibility: "link" }, { visibility: "private" }, { moderation: "hidden" }] as const) {
    assert.equal(browserEntryPath("signup", ticket, publicWorkId({ ...character, ...overrides })), "/signup");
  }
});

test("Android Chrome 전환은 같은 인증 화면의 공개 작품·장면만 전달하고 iPhone은 메뉴를 안내한다", () => {
  const id = "0b2d91b2-754e-4b88-a5d5-daf75629fc0e";
  const path = browserEntryPath("signup", "/chat/start?ticket=private#secret", id, 0);
  const url = new URL(path, "https://areun.ai");
  assert.equal(path, "/signup?next=%2Fcharacter%2F" + id + "&scene=0");
  assert.equal(chromeIntent(url), "intent://areun.ai" + path + "#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url=" + encodeURIComponent(url.href) + ";end");
  assert.equal(embeddedPlatform("Android 14; wv) musical_ly/40"), "android");
  assert.equal(embeddedPlatform("iPhone AppleWebKit Mobile/15E148 TikTok"), "ios");
  assert.equal(embeddedPlatform("Android 14 AppleWebKit Chrome/145 Mobile Safari/537.36"), undefined);
  assert.equal(browserEntryPath("login", "/chat/start?ticket=private", undefined, 0), "/login");
  for (const raw of ["https://areun.ai/api/auth", "https://areun.ai/login#Intent;end", "http://areun.ai/login", "https://name@areun.ai/signup"]) {
    assert.equal(chromeIntent(new URL(raw)), undefined);
  }
});

test("메뉴 안내는 같은 출처의 정리된 주소가 실제 반영됐을 때만 허용한다", () => {
  const current = { origin: "https://areun.ai", href: "https://areun.ai/signup?next=private&signup=secret" };
  const url = new URL("/signup?open=google", current.origin);
  assert.equal(prepareBrowserMenu(url, current, { replaceState() {} }), false);
  assert.equal(prepareBrowserMenu(url, current, { replaceState() { throw new Error(); } }), false);
  const history = { replaceState(_: unknown, __: string, value?: string | URL | null) { current.href = String(value); } };
  assert.equal(prepareBrowserMenu(new URL("https://other.test/signup"), current, history), false);
  assert.equal(prepareBrowserMenu(url, current, history), true);
  assert.equal(current.href, url.href);
});

test("등록된 쇼츠·릴스와 장면 공유의 출처만 외부 인증 주소에 이어 붙인다", () => {
  const origin = "https://test.invalid";
  const url = (data: Record<string, string>) => browserEntryUrl("/login", origin, "kakao", {
    ref: "private", code: "private", inviteWork: "private", visitor: "private", ...data,
  });
  const ad = { utm_source: "youtube", utm_medium: "paid_social", utm_campaign: "chae_xmas26_shorts", utm_content: "return_dialogue" };
  assert.deepEqual(Object.fromEntries(url(ad).searchParams), { ...ad, open: "kakao", utm_term: "browser_switch" });
  const generated = { utm_source: "maker_0123456789", utm_medium: "creator", utm_campaign: "scene_share", utm_content: "own-aaaabbbbcc" };
  assert.deepEqual(Object.fromEntries(url(generated).searchParams), { ...generated, open: "kakao", utm_term: "browser_switch" });
  assert.equal(url({ ...generated, ref: "w-aaaabbbbcc-own" }).searchParams.get("ref"), "w-aaaabbbbcc-own");
  assert.equal(url({ ...generated, ref: "w-aaaabbbbcd-own" }).searchParams.get("ref"), null);
  assert.equal(url({ ...generated, utm_source: "not_approved" }).search, "?open=kakao");
  assert.equal(url({ ...generated, utm_content: "own-aaaabbbbcc?code=private" }).search, "?open=kakao");
});

test("체험 종료 화면에서 같은 브라우저·같은 인증 도메인으로 이어질 때만 카카오 바로가기를 쓴다", () => {
  const providers = { kakao: true, google: true, apple: false };
  const origin = "https://areun.ai";
  const request = (ua: string, host = "areun.ai", proto = "https") => new Headers({
    "user-agent": ua, host, "x-forwarded-proto": proto,
  });
  for (const ua of ["iPhone Instagram", "Android; wv) YouTube", "iPhone AppleWebKit Mobile YouTube/21 Safari/605.1"]) {
    assert.ok(guestKakaoBrowser(request(ua), providers, origin)?.embedded);
  }
  assert.equal(guestKakaoBrowser(request("iPhone TikTok/41"), providers, origin), null);
  assert.equal(guestKakaoBrowser(request("iPhone Instagram"), { ...providers, kakao: false }, origin), null);
  assert.equal(guestKakaoBrowser(request("iPhone Instagram", "drip-chat.vercel.app"), providers, origin), null);
  assert.equal(guestKakaoBrowser(request("Android", "areun.ai", "http"), providers, origin), null);
  const forwarded = request("iPhone Instagram");
  forwarded.set("x-forwarded-host", "drip-chat.vercel.app");
  assert.equal(guestKakaoBrowser(forwarded, providers, origin), null);
  assert.ok(guestKakaoBrowser(request("Android Chrome/140 Mobile Safari/537"), providers, origin)?.talkBrowser);
});
