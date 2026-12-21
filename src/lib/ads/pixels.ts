import {
  canUseLocalStorage,
  CONSENT_CHANGE_EVENT,
  COOKIE_CONSENT_KEY,
  isAnalyticsAllowed,
  isConversationPath,
  LOCATION_CHANGE_EVENT,
  sanitizeReferrer,
} from "../analytics/shared";
import {
  AD_CURRENCY,
  AD_PENDING_KEY,
  AD_SENT_KEY,
  adsConfig,
  googlePageLocation,
  isAdEventId,
  isAdShareableUrl,
  META_EVENTS,
  parsePendingConversions,
  parseSentIds,
  type AdConversion,
  type AdsConfig,
  type PendingConversion,
} from "./shared";

/*
 * 광고 전환 추적 로더 (Meta 픽셀·Google 태그). instrumentation-client.ts가 방문 분석 수집기 다음에 한 번 켠다.
 *
 * - 환경 변수에 매체 ID가 없으면 아무것도 하지 않는다(스크립트를 넣지 않고 저장소도 건드리지 않는다).
 * - 방문 분석을 끈 브라우저에서는 스크립트를 넣지 않는다. 켠 채로 쓰다 끄면 전송을 멈추고 광고 쿠키를 지운다.
 * - 막은 화면(lib/ads/shared.ts AD_BLOCKED_PREFIXES)과 모르는 쿼리가 붙은 주소에서는 스크립트를 넣지 않고 이벤트도 보내지 않는다.
 *   다른 화면에서 이미 넣은 스크립트는 화면 이동으로 막은 화면에 들어와도 메모리에 남지만, 자동 수집을 꺼 두어
 *   (Meta autoConfig·주소 변경 자동 조회) 이 파일이 부를 때만 전송한다.
 * - 보내는 것은 페이지 조회와 전환 세 가지(가입 완료·첫 대화·결제 완료)뿐이다. 이메일·전화번호·이름·회원 ID는 넘기지 않는다.
 *   결제는 금액·통화·주문번호(중복 제거용)를 함께 보낸다.
 * - 대화 화면에서는 페이지 조회를 보내지 않는다(첫 대화 전환만 보낸다).
 */

type Fbq = {
  (...args: unknown[]): void;
  callMethod?: (...args: unknown[]) => void;
  queue: unknown[];
  push: unknown;
  loaded: boolean;
  version: string;
  disablePushState?: boolean;
  allowDuplicatePageViews?: boolean;
};

declare global {
  interface Window {
    fbq?: Fbq;
    _fbq?: Fbq;
    dataLayer?: unknown[];
    __areunAds?: { sync: () => void };
  }
}

/** 같은 탭의 설정 스위치가 알려 준 저장값 (저장소를 못 쓰는 브라우저용, lib/analytics/tracker.ts와 같은 규칙) */
let consentFallback: string | null = null;
/** 탭 저장소를 못 쓸 때의 대기열 */
let memoryPending: PendingConversion[] = [];

function localGet(key: string) {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function localSet(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // 저장하지 못하면 새로고침 때 같은 결제를 한 번 더 보낼 수 있다(매체가 주문번호로 중복을 거른다).
  }
}

/** 방문 분석을 끄지 않았는지. 광고 전환 추적은 방문 분석 스위치를 그대로 따른다. */
function adConsent() {
  return isAnalyticsAllowed(localGet(COOKIE_CONSENT_KEY) ?? consentFallback, canUseLocalStorage());
}

function readPending() {
  const now = Date.now();
  try {
    const stored = parsePendingConversions(window.sessionStorage.getItem(AD_PENDING_KEY), now);
    if (stored.length) return stored;
  } catch {
    // 탭 저장소가 막혀 있으면 메모리 값만 쓴다.
  }
  return parsePendingConversions(JSON.stringify(memoryPending), now);
}

function writePending(list: PendingConversion[]) {
  memoryPending = list;
  try {
    if (list.length) window.sessionStorage.setItem(AD_PENDING_KEY, JSON.stringify(list));
    else window.sessionStorage.removeItem(AD_PENDING_KEY);
  } catch {
    // 무시
  }
}

function randomEventId() {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * 전환을 광고사로 보낸다. 방문 분석을 끈 브라우저와 광고 설정이 없는 빌드에서는 아무것도 하지 않는다.
 * 대기열에 넣어 두고 보낼 수 있는 화면에서 보내므로, 막은 화면(가입 화면)에서 부르거나 곧 페이지를 떠나도 다음 화면에서 전송된다.
 * id가 같으면 한 번만 보낸다(결제는 주문번호). 앱 흐름을 막지 않도록 실패는 삼킨다.
 */
export function reportAdConversion(name: AdConversion, detail: { id?: string; value?: number } = {}) {
  try {
    if (typeof window === "undefined" || !adsConfig() || window.self !== window.top || !adConsent()) return;
    const id = isAdEventId(detail.id) ? detail.id : randomEventId();
    if (parseSentIds(localGet(AD_SENT_KEY)).includes(id)) return;
    const pending = readPending();
    if (pending.some((item) => item.id === id)) return;
    const value = typeof detail.value === "number" && Number.isFinite(detail.value) && detail.value > 0 ? detail.value : undefined;
    writePending([...pending, { n: name, id, ...(value ? { v: value } : {}), at: Date.now() }]);
    window.__areunAds?.sync();
  } catch {
    // 광고 전환 기록은 실패해도 가입·대화·결제 화면에 영향을 주지 않는다.
  }
}

function injectScript(src: string) {
  const script = document.createElement("script");
  script.async = true;
  script.src = src;
  (document.head ?? document.documentElement).appendChild(script);
}

const gtag = function () {
  // eslint-disable-next-line prefer-rest-params -- gtag.js는 배열이 아니라 arguments 객체만 명령으로 읽는다
  (window.dataLayer ??= []).push(arguments);
} as (...args: unknown[]) => void;

function loadMeta(id: string) {
  if (!window.fbq) {
    const fbq = function (...args: unknown[]) {
      if (fbq.callMethod) fbq.callMethod(...args);
      else fbq.queue.push(args);
    } as Fbq;
    fbq.push = fbq;
    fbq.loaded = true;
    fbq.version = "2.0";
    fbq.queue = [];
    // 앱 라우터 이동마다 픽셀이 스스로 PageView를 보내지 않게 한다(막은 화면·대화 화면 포함). 조회는 이 파일이 보낸다.
    fbq.disablePushState = true;
    // 픽셀은 한 문서에서 PageView를 한 번만 보내고 나머지를 버린다. 화면 이동마다 이 파일이 보내는 조회가 나가게 허용한다.
    fbq.allowDuplicatePageViews = true;
    window.fbq = fbq;
    window._fbq = fbq;
    injectScript("https://connect.facebook.net/en_US/fbevents.js");
  }
  // 버튼 글자·페이지 메타데이터 자동 수집을 끈다.
  window.fbq!("set", "autoConfig", false, id);
  window.fbq!("init", id);
}

function loadGoogle(id: string) {
  // 전환 측정만 한다. 맞춤형 광고(리마케팅 목록)에는 쓰지 않도록 ad_personalization은 거부로 둔다.
  gtag("consent", "default", { ad_storage: "granted", ad_user_data: "granted", ad_personalization: "denied", analytics_storage: "denied" });
  gtag("js", new Date());
  gtag("config", id, { send_page_view: false, allow_enhanced_conversions: false });
  injectScript(`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(id)}`);
}

/** 방문 분석을 끄면 두 매체가 이 사이트에 만든 쿠키(_fbp·_fbc·_gcl_*)를 지운다. */
function clearAdCookies() {
  const names = document.cookie
    .split(";")
    .map((cookie) => cookie.split("=")[0].trim())
    .filter((name) => /^(_fbp|_fbc|_gcl_[a-z]+|_gac_[\w-]+)$/.test(name));
  if (!names.length) return;
  const parts = location.hostname.split(".");
  const domains = [""];
  for (let i = 0; i < parts.length - 1; i++) domains.push(`; domain=.${parts.slice(i).join(".")}`);
  for (const name of names) for (const domain of domains) document.cookie = `${name}=; path=/; max-age=0${domain}`;
}

export function startAdPixels(config: AdsConfig | null = adsConfig()) {
  if (typeof window === "undefined" || !config || window.__areunAds) return;
  // 히트맵 미리보기 등 iframe 안에서는 넣지 않는다.
  if (window.self !== window.top) return;

  /** 스크립트를 넣었는지 */
  let loaded = false;
  /** 넣은 스크립트에 전송을 허용한 상태인지 (방문 분석을 끄면 false) */
  let granted = false;
  let lastUrl = "";
  // 외부에서 들어온 이전 주소만 쿼리 없이 남긴다. 같은 사이트 주소는 넘기지 않는다.
  const referrer = sanitizeReferrer(document.referrer, location.hostname).referrer;
  const googlePage = (path: string, search: string) => ({
    page_location: googlePageLocation(location.origin, path, search),
    page_referrer: referrer,
  });

  const load = () => {
    loaded = true;
    granted = true;
    if (config.metaPixelId) loadMeta(config.metaPixelId);
    if (config.googleAdsId) loadGoogle(config.googleAdsId);
  };

  const setGranted = (next: boolean) => {
    if (!loaded || granted === next) return;
    granted = next;
    if (config.metaPixelId) window.fbq?.("consent", next ? "grant" : "revoke");
    if (config.googleAdsId) {
      const value = next ? "granted" : "denied";
      gtag("consent", "update", { ad_storage: value, ad_user_data: value });
    }
  };

  const pageView = (path: string, search: string) => {
    if (config.metaPixelId) window.fbq?.("track", "PageView");
    if (config.googleAdsId) gtag("event", "page_view", { send_to: config.googleAdsId, ...googlePage(path, search) });
  };

  const flush = (path: string, search: string) => {
    const pending = readPending();
    if (!pending.length) return;
    writePending([]);
    const sent = parseSentIds(localGet(AD_SENT_KEY));
    let purchases = 0;
    for (const item of pending) {
      if (sent.includes(item.id)) continue;
      const amount = item.n === "purchase" && item.v ? { value: item.v, currency: AD_CURRENCY } : {};
      if (config.metaPixelId) {
        const { method, name } = META_EVENTS[item.n];
        window.fbq?.(method, name, amount, { eventID: item.id });
      }
      const label = config.googleLabels[item.n];
      if (config.googleAdsId && label) {
        gtag("event", "conversion", { send_to: `${config.googleAdsId}/${label}`, transaction_id: item.id, ...amount, ...googlePage(path, search) });
      }
      if (item.n === "purchase") {
        sent.push(item.id);
        purchases++;
      }
    }
    if (purchases) localSet(AD_SENT_KEY, JSON.stringify(sent.slice(-20)));
  };

  /** 지금 주소·방문 분석 설정에 맞춰 스크립트를 넣고, 페이지 조회와 대기 중인 전환을 보낸다. */
  const sync = () => {
    try {
      const { pathname: path, search } = location;
      const url = path + search;
      const moved = url !== lastUrl;
      lastUrl = url;
      if (!adConsent()) {
        setGranted(false);
        // 이 문서가 스크립트를 넣은 적이 없어도 지운다(설정 화면을 바로 열어 끈 경우, 다른 탭이 남긴 쿠키).
        clearAdCookies();
        writePending([]);
        return;
      }
      if (!isAdShareableUrl(path, search)) return;
      if (loaded) setGranted(true);
      else load();
      if (moved && !isConversationPath(path)) pageView(path, search);
      flush(path, search);
    } catch (err) {
      console.warn("[ads] 광고 전환 추적을 처리하지 못했어요", err);
    }
  };

  window.__areunAds = { sync };
  window.addEventListener(LOCATION_CHANGE_EVENT, sync);
  // 방문 분석을 켜고 끄면(같은 탭: 설정·쿠키 정책 페이지, 다른 탭: storage 이벤트) 바로 따른다.
  window.addEventListener(CONSENT_CHANGE_EVENT, (event) => {
    if (event instanceof CustomEvent && typeof event.detail === "string") consentFallback = event.detail;
    sync();
  });
  window.addEventListener("storage", (event) => {
    if (event.key === COOKIE_CONSENT_KEY) sync();
  });
  sync();
}
