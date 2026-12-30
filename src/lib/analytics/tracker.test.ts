import assert from "node:assert/strict";
import test from "node:test";
import { SESSION_KEY, VISITOR_KEY } from "./shared";
import { startTracker } from "./tracker";

test("광고 첫 전송에 유효한 새 세션이 있고, 가입 이벤트와 인증 복귀가 그 방문으로 연결된다", () => {
  const sent: { s: string; v: string; m: { u: { utm_source?: string } }; e: { n?: string }[] }[] = [];
  const saved = new Map<string, string>([
    [SESSION_KEY, JSON.stringify({ id: "old-visit", last: Date.now() })], [VISITOR_KEY, "same-visitor"],
  ]);
  const initial = new Map<string, PropertyDescriptor | undefined>();
  const stub = (key: string, value: unknown) => {
    if (!initial.has(key)) initial.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { value, configurable: true });
  };
  const tabA = new Map<string, string>();
  const listeners = new Map<string, (event: Event) => void>();
  let flush: (() => void) | undefined;
  const page = (search: string, tab = tabA, pathname = "/") => {
    stub("location", { pathname, search });
    const w = {
      sessionStorage: {
        getItem: (k: string) => tab.get(k) ?? null,
        setItem: (k: string, value: string) => tab.set(k, value),
        removeItem: (k: string) => tab.delete(k),
      },
      localStorage: {
        getItem: (k: string) => saved.get(k) ?? null,
        setItem: (k: string, value: string) => saved.set(k, value),
        removeItem: (k: string) => saved.delete(k),
      },
      addEventListener() {}, innerWidth: 360,
    };
    stub("window", w);
    startTracker();
  };
  try {
    stub("history", {});
    stub("document", {
      referrer: "https://accounts.google.com/?privateIgnored", visibilityState: "hidden",
      addEventListener(type: string, listener: (event: Event) => void) { listeners.set(type, listener); },
    });
    stub("navigator", { language: "ko" });
    stub("setTimeout", (fn: () => void, delay: number) => { if (delay === 100) flush = fn; return 1; });
    stub("fetch", (_: string, options: { body: string }) => {
      sent.push(JSON.parse(options.body));
      return Promise.resolve();
    });
    page("?utm_source=x&utm_medium=paid_social&utm_campaign=first");
    assert.equal(sent.length, 1);
    assert.match(sent[0].s, /^[A-Za-z0-9_-]{8,40}$/);
    assert.notEqual(sent[0].s, "old-visit");
    assert.equal(sent[0].v, "same-visitor");
    assert.deepEqual(window.__dripAnalytics!.visit?.(), { session: sent[0].s, visitor: sent[0].v });
    assert.equal(sent[0].m.u.utm_source, "x");
    assert.equal(window.__dripAnalytics!.campaign?.(), undefined);
    page("?ticket=privateIgnored&coupon=privateIgnored");
    const oldTab = window.__dripAnalytics!;
    oldTab.track("auth_social_complete");
    assert.ok(!JSON.stringify(sent).includes("privateIgnored"));
    assert.equal(sent[1].s, sent[0].s);
    assert.equal(sent[1].e.at(-1)?.n, "auth_social_complete");
    page("?utm_source=tiktok&utm_medium=paid_social&utm_campaign=second", new Map());
    assert.notEqual(sent[2].s, sent[0].s);
    assert.equal(sent[2].v, sent[0].v);
    window.__dripAnalytics!.track("auth_google_start");
    assert.equal(sent[3].e.at(-1)?.n, "auth_google_start");
    oldTab.track("sign_up");
    assert.equal(JSON.parse(saved.get(SESSION_KEY)!).id, sent[2].s);
    page("?signup=privateIgnored", tabA);
    window.__dripAnalytics!.track("auth_social_complete");
    assert.equal(sent.at(-1)?.s, sent[0].s);
    assert.equal(JSON.parse(saved.get(SESSION_KEY)!).id, sent[2].s);
    page("?utm_source=tiktok&utm_medium=paid_social&utm_campaign=xmas26_carousel&utm_content=unknown&ttclid=sensitive");
    assert.deepEqual(window.__dripAnalytics!.campaign?.(), {
      utm_source: "tiktok", utm_medium: "paid_social", utm_campaign: "xmas26_carousel",
    });
    window.__dripAnalytics!.track("auth_browser_guide");
    window.__dripAnalytics!.track("auth_chrome_open");
    assert.deepEqual(sent.at(-1)!.e.map(item => item.n), ["auth_browser_guide", "auth_chrome_open"]);
    assert.notEqual(sent.at(-1)?.s, sent[0].s);
    page("?utm_source=tiktok&utm_medium=paid_social&utm_campaign=xmas26_carousel&utm_content=tiktok_only_1216&ttclid=private");
    assert.deepEqual(window.__dripAnalytics!.campaign?.(), {
      utm_source: "tiktok", utm_medium: "paid_social", utm_campaign: "xmas26_carousel", utm_content: "tiktok_only_1216_browser_switch",
    });
    for (const arm of ["ugc_box_a", "ugc_box_b"]) {
      const query = "?utm_source=tiktok&utm_medium=paid_social&utm_campaign=xmas26_carousel";
      page(query + "&utm_content=" + arm + "&utm_term=private&ttclid=private");
      const expected = {
        utm_source: "tiktok", utm_medium: "paid_social", utm_campaign: "xmas26_carousel",
        utm_content: arm, utm_term: "browser_switch",
      };
      assert.deepEqual(window.__dripAnalytics!.campaign?.(), expected);
      window.__dripAnalytics!.track("auth_kakao_browser_guide");
      window.__dripAnalytics!.track("auth_kakao_chrome_open");
      assert.deepEqual(sent.at(-1)!.e.map(item => item.n), ["auth_kakao_browser_guide", "auth_kakao_chrome_open"]);
      const originalSession = sent.at(-1)!.s;
      page("?next=ignored");
      assert.deepEqual(window.__dripAnalytics!.campaign?.(), expected);
      const external = new Map<string, string>();
      page("?open=kakao&" + new URLSearchParams(expected), external);
      const switched = sent.at(-1)!;
      assert.notEqual(switched.s, originalSession);
      assert.deepEqual(switched.m.u, expected);
      page("?signup=private", external);
      window.__dripAnalytics!.track("auth_social_complete");
      assert.equal(sent.at(-1)?.s, switched.s);
      assert.deepEqual(window.__dripAnalytics!.campaign?.(), expected);
      page(query + "&utm_content=" + arm + "&utm_content=other");
      assert.equal(window.__dripAnalytics!.campaign?.()?.utm_content, undefined);
      page("?utm_source=x&utm_medium=paid_social&utm_campaign=xmas26_card&utm_content=" + arm);
      assert.equal(window.__dripAnalytics!.campaign?.()?.utm_content, undefined);
    }
    for (const step of ["auth_kakao_web", "auth_kakao_talk", "auth_google_redirect", "auth_apple_redirect"]) {
      window.__dripAnalytics!.track(step);
      assert.equal(sent.at(-1)!.e.at(-1)?.n, step);
    }
    const oldCampaign = sent.at(-1)!.s;
    const share = "?utm_medium=creator&utm_source=maker_123456789a&utm_campaign=scene_share&utm_content=cross-abcde12345&ref=w-abcde12345-cross";
    page(share + "&inviteWork=private&code=private&gclid=private");
    assert.notEqual(sent.at(-1)?.s, oldCampaign);
    assert.equal(sent.at(-1)?.m.u.utm_source, "maker_123456789a");
    page("?next=login");
    assert.deepEqual(window.__dripAnalytics!.campaign?.(), {
      utm_source: "maker_123456789a", utm_medium: "creator", utm_campaign: "scene_share",
      utm_content: "cross-abcde12345", utm_term: "browser_switch", ref: "w-abcde12345-cross",
    });
    const shared = sent.at(-1)!.s;
    page("?coupon=AREUNXMAS&utm_source=dc_yeo&fbclid=private", tabA, "/store");
    const community = sent.at(-1)!;
    assert.notEqual(community.s, shared);
    assert.deepEqual(community.m.u, { utm_source: "dc_yeo" });
    // 쿠폰 화면이 같은 탭에서 가입 화면으로 넘어가면 같은 방문이고, 브라우저를 바꾼 링크는 새 방문이다.
    const current = () => { window.__dripAnalytics!.track("auth_google_start"); return sent.at(-1)!.s; };
    page("?next=%2Fstore&utm_source=dc_yeo", tabA, "/signup");
    assert.equal(current(), community.s);
    assert.deepEqual(window.__dripAnalytics!.campaign?.(), { utm_source: "dc_yeo" });
    page("?next=%2Fstore&utm_source=dc_ai", tabA, "/signup");
    assert.notEqual(current(), community.s);
    page("?open=google&utm_source=dc_ai&utm_content=browser_switch", new Map(), "/signup");
    const switched = current();
    assert.deepEqual(window.__dripAnalytics!.campaign?.(), { utm_source: "dc_ai" });
    page("?utm_source=dc_ai", tabA, "/character/work");
    assert.notEqual(current(), switched);
    const paid = "utm_source=tiktok&utm_medium=paid_social&utm_campaign=xmas26_carousel";
    page("?" + paid);
    const advert = sent.at(-1)!.s;
    page("?open=kakao&" + paid, tabA, "/signup");
    assert.notEqual(current(), advert);
    // 같은 캠페인이라도 소재가 다른 가입 주소는 앞 소재의 방문에 붙이지 않는다. 등록하지 않은 소재는 이동할 때 버려져 같은 방문으로 본다.
    const reel = "utm_source=instagram&utm_medium=paid_social&utm_campaign=areun_ig_dec26";
    page("?coupon=AREUNXMAS&" + reel + "&utm_content=chae_reel_a", tabA, "/store");
    const reelA = current();
    page("?next=%2Fstore&" + reel + "&utm_content=chae_reel_a", tabA, "/signup");
    assert.equal(current(), reelA);
    page("?next=%2Fstore&" + reel + "&utm_content=chae_reel_b", tabA, "/signup");
    assert.notEqual(current(), reelA);
    page("?coupon=AREUNXMAS&" + paid + "&utm_content=private", tabA, "/store");
    const unknown = current();
    page("?next=%2Fstore&" + paid, tabA, "/signup");
    assert.equal(current(), unknown);
    window.__dripAnalytics!.signedOut!();
    assert.equal(window.__dripAnalytics!.campaign?.(), undefined);
    assert.equal(tabA.has(SESSION_KEY), false);
    assert.equal(saved.has(SESSION_KEY), false);
    const previous = sent.at(-1)?.s;
    page("");
    window.__dripAnalytics!.track("sign_up");
    assert.notEqual(sent.at(-1)?.s, previous);
    assert.equal(sent.at(-1)?.m.u.utm_source, undefined);
    const interact = listeners.get("keydown")!;
    interact({ isTrusted: true } as Event);
    assert.equal(flush, undefined);
    Object.defineProperty(document, "visibilityState", { value: "visible" });
    interact({ isTrusted: false } as Event);
    assert.equal(flush, undefined);
    interact({ isTrusted: true } as Event);
    interact({ isTrusted: true } as Event);
    // 체험 완료 신호는 즉시 보내고, 화면에 실제로 표시됐다는 신호는 뒤이어 한 번만 보낸다.
    const start = sent.length;
    window.__dripAnalytics!.track("guest_first_reply");
    assert.deepEqual(sent.slice(start).map(b => b.e.map(e => e.n)), [["reader_interaction", "guest_first_reply"]]);
    window.__dripAnalytics!.track("guest_reply_visible", { turn: 1, ms: 400 });
    const runFlush = () => flush?.();
    runFlush();
    window.__dripAnalytics!.track("guest_signup_prompt");
    runFlush();
    assert.deepEqual(sent.slice(start).map(b => b.e.map(e => e.n)), [
      ["reader_interaction", "guest_first_reply"], ["guest_reply_visible"], ["guest_signup_prompt"],
    ]);
    assert.equal(new Set(sent.slice(start).map(b => b.s)).size, 1);
    for (const name of ["guest_input_visible", "guest_opening_visible", "guest_choices_visible", "room_coupon_attempt", "store_product_select"]) {
      flush = undefined;
      window.__dripAnalytics!.track(name);
      assert.ok(flush, name + " 신호는 인앱 창이 닫히기 전에 빠르게 보낸다");
      runFlush();
      assert.equal(sent.at(-1)!.e.at(-1)?.n, name);
    }
    for (const name of ["store_offer_visible", "store_room_ready", "store_room_back", "store_defer_reason"]) {
      flush = undefined;
      window.__dripAnalytics!.track(name);
      assert.ok(flush);
      runFlush();
      assert.equal(sent.at(-1)!.e.at(-1)?.n, name);
    }
    window.__dripAnalytics!.track("auth_kakao_talk_timeout");
    window.__dripAnalytics!.track("auth_kakao_talk_error");
    window.__dripAnalytics!.track("auth_social_error");
    assert.deepEqual(sent.at(-1)!.e.map(e => e.n), ["auth_kakao_talk_timeout", "auth_kakao_talk_error", "auth_social_error"]);
    for (const name of ["room_order_ready", "store_order_ready", "pay_window_open", "guest_code_copy", "auth_safari_open", "auth_apple_safari_open"]) {
      window.__dripAnalytics!.track(name);
      assert.equal(sent.at(-1)!.e.at(-1)?.n, name);
    }
    let beacons = 0;
    stub("navigator", { language: "ko", sendBeacon: () => { beacons++; return false; } });
    window.__dripAnalytics!.track("auth_kakao_web");
    assert.equal(beacons, 1);
    assert.equal(sent.at(-1)!.e.at(-1)?.n, "auth_kakao_web");
    saved.set("drip.cookieConsent", JSON.stringify({ v: 2, choice: "essential" }));
    page("?utm_source=tiktok&utm_medium=paid_social&utm_campaign=xmas26_carousel&utm_content=ugc_box_a");
    assert.equal(window.__dripAnalytics!.visit?.(), undefined);
    assert.equal(tabA.has(SESSION_KEY), false);
    assert.equal(saved.has(SESSION_KEY), false);
    assert.equal(window.__dripAnalytics!.campaign?.(), undefined);
    window.__dripAnalytics!.track("room_checkout_consent");
    window.__dripAnalytics!.track("guest_join_error");
    window.__dripAnalytics!.track("store_order_ready");
    window.__dripAnalytics!.track("auth_social_error");
    assert.equal(beacons, 1);
  } finally {
    for (const [name, descriptor] of initial) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
  }
});
