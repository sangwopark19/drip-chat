import assert from "node:assert/strict";
import test from "node:test";
import { CONSENT_CHANGE_EVENT, COOKIE_CONSENT_KEY, LOCATION_CHANGE_EVENT } from "../analytics/shared";
import { reportAdConversion, startAdPixels } from "./pixels";
import { AD_PENDING_KEY, AD_SENT_KEY, type AdsConfig } from "./shared";

const CONFIG: AdsConfig = {
  metaPixelId: "100000000000001",
  googleAdsId: "AW-1000000001",
  googleLabels: { sign_up: "signUpLabel", first_chat: "firstChatLabel", purchase: "purchaseLabel" },
};

/** 브라우저 한 탭을 흉내 낸다. 스크립트는 실제로 받지 않으므로 fbq 명령은 대기열에, gtag 명령은 dataLayer에 남는다. */
function browser(t: test.TestContext, path: string, search = "", stored: Record<string, string> = {}) {
  const initial = new Map<string, PropertyDescriptor | undefined>();
  const stub = (key: string, value: unknown) => {
    if (!initial.has(key)) initial.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
  };
  t.after(() => {
    for (const [name, descriptor] of initial) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
  });
  const storage = (map: Map<string, string>) => ({
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
  });
  const local = new Map(Object.entries(stored));
  const session = new Map<string, string>();
  const listeners = new Map<string, ((event: unknown) => void)[]>();
  const scripts: string[] = [];
  const location = { pathname: path, search, origin: "https://areun.ai", hostname: "areun.ai" };
  const cookies: string[] = [];
  const doc = {
    referrer: "https://www.instagram.com/p/abc?igsh=private",
    head: { appendChild: (el: { src: string }) => void scripts.push(el.src) },
    createElement: () => ({ src: "", async: false }),
    get cookie() {
      return "_fbp=fb.1.1.1; _gcl_au=1.1.1; better-auth.session_token=keep";
    },
    set cookie(value: string) {
      cookies.push(value);
    },
  };
  const w: Record<string, unknown> = {
    localStorage: storage(local),
    sessionStorage: storage(session),
    addEventListener: (name: string, fn: (event: unknown) => void) => void listeners.set(name, [...(listeners.get(name) ?? []), fn]),
  };
  w.self = w;
  w.top = w;
  stub("window", w);
  stub("location", location);
  stub("document", doc);
  const fire = (name: string, event: unknown = {}) => listeners.get(name)?.forEach((fn) => fn(event));
  return {
    local,
    session,
    scripts,
    cookies,
    go(nextPath: string, nextSearch = "") {
      location.pathname = nextPath;
      location.search = nextSearch;
      fire(LOCATION_CHANGE_EVENT);
    },
    setConsent(choice: "all" | "essential") {
      const raw = JSON.stringify({ choice, v: 2 });
      local.set(COOKIE_CONSENT_KEY, raw);
      fire(CONSENT_CHANGE_EVENT, new CustomEvent(CONSENT_CHANGE_EVENT, { detail: raw }));
    },
    /** fbq 명령 (set·init 제외) */
    meta: () => ((w.fbq as { queue: unknown[][] } | undefined)?.queue ?? []).filter((c) => c[0] !== "set" && c[0] !== "init"),
    metaSetup: () => ((w.fbq as { queue: unknown[][] } | undefined)?.queue ?? []).filter((c) => c[0] === "set" || c[0] === "init"),
    /** gtag event 명령 */
    google: () => ((w.dataLayer as ArrayLike<unknown>[] | undefined) ?? []).map((c) => Array.from(c)).filter((c) => c[0] === "event"),
    googleAll: () => ((w.dataLayer as ArrayLike<unknown>[] | undefined) ?? []).map((c) => Array.from(c)),
    fbq: () => w.fbq as { disablePushState?: boolean; allowDuplicatePageViews?: boolean } | undefined,
  };
}

// reportAdConversion은 빌드에 들어간 설정을 읽는다.
process.env.NEXT_PUBLIC_META_PIXEL_ID = CONFIG.metaPixelId;
process.env.NEXT_PUBLIC_GOOGLE_ADS_ID = CONFIG.googleAdsId;

test("설정이 없으면 스크립트도 저장소도 건드리지 않는다", (t) => {
  const b = browser(t, "/");
  startAdPixels(null);
  assert.deepEqual(b.scripts, []);
  assert.equal(b.fbq(), undefined);
  assert.equal(window.__areunAds, undefined);
  assert.equal(b.local.size + b.session.size, 0);
});

test("랜딩에서 두 스크립트를 넣고 페이지 조회를 한 번씩 보낸다", (t) => {
  const b = browser(t, "/character/abc", "?utm_source=instagram&utm_medium=paid_social&utm_campaign=areun_ig_dec26&fbclid=IwAR1&ref=ig");
  startAdPixels(CONFIG);
  assert.deepEqual(b.scripts, ["https://connect.facebook.net/en_US/fbevents.js", "https://www.googletagmanager.com/gtag/js?id=AW-1000000001"]);
  assert.equal(b.fbq()?.disablePushState, true);
  assert.equal(b.fbq()?.allowDuplicatePageViews, true);
  assert.deepEqual(b.metaSetup(), [["set", "autoConfig", false, CONFIG.metaPixelId], ["init", CONFIG.metaPixelId]]);
  assert.deepEqual(b.meta(), [["track", "PageView"]]);
  const [consent, , config] = b.googleAll();
  assert.deepEqual(consent, ["consent", "default", { ad_storage: "granted", ad_user_data: "granted", ad_personalization: "denied", analytics_storage: "denied" }]);
  assert.deepEqual(config, ["config", CONFIG.googleAdsId, { send_page_view: false, allow_enhanced_conversions: false }]);
  // Google에는 캠페인 값만 남긴 주소와, 쿼리를 뗀 외부 이전 주소를 넘긴다.
  assert.deepEqual(b.google(), [["event", "page_view", {
    send_to: CONFIG.googleAdsId,
    page_location: "https://areun.ai/character/abc?utm_source=instagram&utm_medium=paid_social&utm_campaign=areun_ig_dec26",
    page_referrer: "https://www.instagram.com/p/abc",
  }]]);
  // 같은 주소 알림이 다시 와도 조회를 한 번 더 보내지 않고, 화면이 바뀌면 한 번 보낸다.
  b.go("/character/abc", "?utm_source=instagram&utm_medium=paid_social&utm_campaign=areun_ig_dec26&fbclid=IwAR1&ref=ig");
  assert.equal(b.meta().length, 1);
  b.go("/ranking", "?tab=weekly");
  assert.equal(b.meta().length, 2);
  assert.equal(b.google().length, 2);
  assert.equal(b.scripts.length, 2);
});

test("방문 분석을 끈 브라우저에는 넣지 않고 전환도 버린다", (t) => {
  const b = browser(t, "/", "", { [COOKIE_CONSENT_KEY]: JSON.stringify({ choice: "essential", v: 2 }) });
  startAdPixels(CONFIG);
  reportAdConversion("sign_up");
  b.go("/ranking");
  assert.deepEqual(b.scripts, []);
  assert.equal(b.fbq(), undefined);
  assert.equal(b.session.has(AD_PENDING_KEY), false);
});

test("민감 화면과 모르는 쿼리가 붙은 주소에서는 넣지 않는다", (t) => {
  for (const [path, search] of [["/adult", ""], ["/identity/mock", ""], ["/store/card", ""], ["/login", "?signup=token"], ["/signup", "?pass=ticket"], ["/reset-password", "?token=t"], ["/search", "?q=이름"]]) {
    const b = browser(t, path, search);
    startAdPixels(CONFIG);
    assert.deepEqual(b.scripts, [], path);
    assert.equal(b.fbq(), undefined, path);
  }
});

test("가입 화면에서 생긴 가입 완료는 다음 화면에서 한 번만 보낸다", (t) => {
  const b = browser(t, "/signup");
  startAdPixels(CONFIG);
  reportAdConversion("sign_up");
  assert.deepEqual(b.scripts, []);
  assert.equal(JSON.parse(b.session.get(AD_PENDING_KEY)!).length, 1);
  b.go("/character/abc");
  assert.equal(b.scripts.length, 2);
  const [pageView, signUp] = b.meta();
  assert.deepEqual(pageView, ["track", "PageView"]);
  assert.deepEqual(signUp.slice(0, 3), ["track", "CompleteRegistration", {}]);
  const eventId = (signUp[3] as { eventID: string }).eventID;
  assert.match(eventId, /^[0-9a-f]{32}$/);
  assert.deepEqual(b.google()[1], ["event", "conversion", {
    send_to: "AW-1000000001/signUpLabel", transaction_id: eventId,
    page_location: "https://areun.ai/character/abc", page_referrer: "https://www.instagram.com/p/abc",
  }]);
  assert.equal(b.session.has(AD_PENDING_KEY), false);
  b.go("/");
  assert.equal(b.meta().filter((c) => c[1] === "CompleteRegistration").length, 1);
});

test("대화 화면에서는 페이지 조회 없이 첫 대화만 보낸다", (t) => {
  const b = browser(t, "/character/abc");
  startAdPixels(CONFIG);
  b.go("/chat/3f2c");
  assert.equal(b.meta().length, 1);
  reportAdConversion("first_chat");
  assert.deepEqual(b.meta()[1].slice(0, 3), ["trackCustom", "FirstChat", {}]);
  assert.equal((b.google()[1][2] as { send_to: string }).send_to, "AW-1000000001/firstChatLabel");
  assert.equal(b.meta().length, 2);
});

test("결제 완료는 금액·통화·주문번호와 함께 한 번만 보내고 새로고침해도 다시 보내지 않는다", (t) => {
  const b = browser(t, "/store/payment/success", "?orderId=ord_abc123");
  startAdPixels(CONFIG);
  reportAdConversion("purchase", { id: "ord_abc123", value: 5000 });
  reportAdConversion("purchase", { id: "ord_abc123", value: 5000 });
  assert.deepEqual(b.meta().filter((c) => c[1] === "Purchase"), [["track", "Purchase", { value: 5000, currency: "KRW" }, { eventID: "ord_abc123" }]]);
  assert.deepEqual(b.google().filter((c) => c[1] === "conversion"), [["event", "conversion", {
    send_to: "AW-1000000001/purchaseLabel", transaction_id: "ord_abc123", value: 5000, currency: "KRW",
    page_location: "https://areun.ai/store/payment/success", page_referrer: "https://www.instagram.com/p/abc",
  }]]);
  assert.deepEqual(JSON.parse(b.local.get(AD_SENT_KEY)!), ["ord_abc123"]);
  // 새로고침한 탭
  const again = browser(t, "/store/payment/success", "?orderId=ord_abc123", { [AD_SENT_KEY]: b.local.get(AD_SENT_KEY)! });
  startAdPixels(CONFIG);
  reportAdConversion("purchase", { id: "ord_abc123", value: 5000 });
  assert.equal(again.meta().filter((c) => c[1] === "Purchase").length, 0);
});

test("결제 키가 붙은 결과 주소에서는 보내지 않고 다음 화면에서 보낸다", (t) => {
  const b = browser(t, "/store/payment/success", "?orderId=ord_toss01&paymentKey=secret&amount=5000");
  startAdPixels(CONFIG);
  reportAdConversion("purchase", { id: "ord_toss01", value: 5000 });
  assert.deepEqual(b.scripts, []);
  b.go("/");
  assert.equal(b.meta().filter((c) => c[1] === "Purchase").length, 1);
});

test("쓰다가 방문 분석을 끄면 전송을 멈추고 광고 쿠키를 지우며, 다시 켜면 이어서 보낸다", (t) => {
  const b = browser(t, "/");
  startAdPixels(CONFIG);
  b.go("/settings/analytics");
  b.setConsent("essential");
  assert.deepEqual(b.meta().at(-1), ["consent", "revoke"]);
  assert.deepEqual(b.googleAll().at(-1), ["consent", "update", { ad_storage: "denied", ad_user_data: "denied" }]);
  assert.ok(b.cookies.some((c) => c.startsWith("_fbp=; path=/; max-age=0")));
  assert.ok(b.cookies.some((c) => c === "_gcl_au=; path=/; max-age=0; domain=.areun.ai"));
  assert.ok(!b.cookies.some((c) => c.startsWith("better-auth")));
  const before = b.meta().length;
  b.go("/ranking");
  reportAdConversion("sign_up");
  assert.equal(b.meta().length, before);
  assert.equal(b.session.has(AD_PENDING_KEY), false);
  b.setConsent("all");
  assert.deepEqual(b.meta().at(-1), ["consent", "grant"]);
  b.go("/");
  assert.deepEqual(b.meta().at(-1), ["track", "PageView"]);
});

test("스크립트를 넣은 적 없는 문서에서도 방문 분석이 꺼져 있으면 남아 있던 광고 쿠키를 지운다", (t) => {
  // 설정 화면(막은 화면)을 바로 열어 끈다.
  const b = browser(t, "/settings/analytics");
  startAdPixels(CONFIG);
  assert.equal(b.cookies.length, 0);
  b.setConsent("essential");
  assert.deepEqual(b.scripts, []);
  assert.ok(b.cookies.some((c) => c.startsWith("_fbp=; path=/; max-age=0")));
  assert.ok(b.cookies.some((c) => c === "_gcl_au=; path=/; max-age=0; domain=.areun.ai"));
  assert.ok(!b.cookies.some((c) => c.startsWith("better-auth")));
});

test("이미 끈 브라우저가 새 문서를 열면 다른 탭이 남긴 광고 쿠키를 지운다", (t) => {
  const b = browser(t, "/", "", { [COOKIE_CONSENT_KEY]: JSON.stringify({ choice: "essential", v: 2 }) });
  startAdPixels(CONFIG);
  assert.deepEqual(b.scripts, []);
  assert.ok(b.cookies.some((c) => c.startsWith("_gcl_au=; path=/; max-age=0")));
});
