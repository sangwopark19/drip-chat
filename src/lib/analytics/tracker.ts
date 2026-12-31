import { AUTH_DEPARTURES } from "./social-steps";
import { browserCampaign } from "../ad-home";
import {
  canUseLocalStorage,
  clickLabel,
  COLLECT_PATH,
  CONSENT_CHANGE_EVENT,
  COOKIE_CONSENT_KEY,
  isAnalyticsAllowed,
  isCommunityEntry,
  isPaidEntry,
  isShareEntry,
  isSamePress,
  isUntrackedPath,
  LOCATION_CHANGE_EVENT,
  MAX_BATCH,
  sanitizeSearch,
  SESSION_IDLE_MS,
  SESSION_KEY,
  UTM_KEYS,
  VISITOR_KEY,
} from "./shared";

/*
 * 브라우저 방문 분석 수집기. instrumentation-client.ts가 하이드레이션 전에 한 번 켠다.
 *
 * - 기본(2026-12-11부터, 방문 분석을 끄지 않은 브라우저): 방문자 ID(브라우저 저장소)로 방문을 이어 보고, 페이지 조회·체류 시간·스크롤 깊이·클릭 위치·이름 있는 이벤트를 보낸다.
 * - 방문 분석을 끈 브라우저(설정 > 방문 분석, 쿠키 정책 페이지, 옛 배너의 '필수만 허용'): 탭 메모리에만 있는 임시 ID로 페이지 조회·체류 시간만 보낸다. 브라우저에 아무것도 저장하지 않는다.
 * - 입력창 값, 대화 내용, 비밀번호는 읽지 않는다. 클릭 대상 글자는 버튼·링크의 이름만 짧게 남기고, 대화 화면에서는 고정된 aria-label만 쓴다.
 * - 관리자 화면·iframe(히트맵 미리보기) 안에서는 아무것도 보내지 않는다.
 */

type Item = Record<string, unknown> & { k: string };

type State = {
  consent: boolean;
  visitorId: string | null;
  sessionId: string;
  queue: Item[];
  timer: ReturnType<typeof setTimeout> | null;
  /** 지금 보고 있는 페이지 */
  page: { id: string; url: string; path: string; visibleSince: number | null; activeMs: number; maxScroll: number } | null;
  /** 세션 첫 묶음에 함께 보낼 유입 정보 */
  meta: Record<string, unknown>;
  campaign?: Record<string, string>;
  lastActivity: number;
};

declare global {
  interface Window {
    __dripAnalytics?: {
      track: (name: string, props?: Record<string, string | number | boolean>) => void;
      visit?: () => { session: string; visitor: string } | undefined;
      campaign?: () => Record<string, string> | undefined;
      signedOut?: () => void;
    };
    __dripAnalyticsQueue?: [string, Record<string, string | number | boolean> | undefined][];
  }
}

const FLUSH_DELAY_MS = 5000;

// 인앱 브라우저를 닫거나 인증·결제로 이동하면 pagehide 자체가 없을 수 있다.
// 독자가 계속 읽을 수 있게 전송 응답은 기다리지 않는다.
const READER_SIGNALS = new Set([
  "reader_interaction", "guest_input_visible", "guest_opening_visible", "guest_choices_visible", "guest_first_send", "guest_next_visible", "guest_next_send", "guest_reply_visible", "guest_reply_recovered", "guest_prompt_visible", "guest_submit_error", "guest_adult_gate",
  "reader_first_text", "reader_answer_visible", "room_insufficient", "room_offer_visible",
  "room_product_select", "room_checkout_return", "room_attendance", "room_free_visible", "room_free_select",
  "room_checkout_close", "store_checkout_close", "room_offer_later", "room_defer_reason", "room_low", "room_coupon_visible", "room_coupon_attempt", "room_coupon_error", "room_coupon_registered",
  "store_coupon_visible", "store_coupon_attempt", "store_coupon_error", "store_coupon_registered", "coupon_receive_error",
  "store_room_ready", "store_room_back", "store_offer_visible", "store_defer_reason",
  "store_product_select", "scene_shared", "scene_choice", "scene_reply_start",
]);

function randomId() {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-"[b & 63]).join("");
}

function storageGet(key: string) {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function storageSet(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // 저장소를 못 쓰면 이번 탭 동안만 메모리로 이어 간다.
  }
}

function storageRemove(key: string) {
  try {
    window.localStorage.removeItem(key);
  } catch {
    // 무시
  }
}

/**
 * 같은 탭의 설정 스위치가 알려 준 저장값. 저장소를 못 쓰면 설정 화면은 이 값을 메모리에만 두므로(components/legal/local-flag.ts)
 * 수집기도 저장소 값이 없을 때 이 값을 읽어 스위치와 같은 상태를 따른다.
 */
let consentFallback: string | null = null;

/**
 * 방문자를 구분해도 되는지 (state.consent, 서버로는 c=1). 끈 브라우저만 false.
 * 저장소를 못 쓰는 브라우저는 끈 선택을 새로고침 뒤까지 지킬 수 없어 처음부터 false이고, 그 탭에서 스위치로 켠 동안만 true다.
 */
const hasConsent = () => isAnalyticsAllowed(storageGet(COOKIE_CONSENT_KEY) ?? consentFallback, canUseLocalStorage());

/** 같은 캠페인이라도 소재가 다르면 다른 유입이다. 양쪽 모두 browserCampaign을 거쳐 등록하지 않은 소재는 비어 있다. */
const sameCampaign = (a?: Record<string, string>, b?: Record<string, string>) =>
  !!a && !!b && ["utm_source", "utm_medium", "utm_campaign", "utm_content"].every(key => a[key] === b[key]);

/**
 * 쿠폰 주소가 같은 탭에서 가입·로그인 화면으로 넘어온 경우의 유입 값. 앞 화면이 이미 시작한 방문을 둘로 나누지 않는 데 쓴다.
 * open이 붙은 브라우저 전환 링크는 지금처럼 새 방문으로 센다.
 */
function authHandoff(meta: Record<string, unknown>) {
  if (!/^\/(login|signup)$/.test(location.pathname) || new URLSearchParams(location.search).has("open")) return;
  return entryCampaign(meta);
}

/** 방문자를 구분하는 세션: 30분 넘게 쉬면 새로 연다. */
function persistentSession(campaignEntry: boolean, visitor: string, handoff?: Record<string, string>): { id: string; campaign?: Record<string, string> } {
  const now = Date.now();
  // 인증 중 다른 탭에서 새 광고를 열어도 원래 탭의 방문으로 돌아온다. 방문자 변경·만료 시에는 사용하지 않는다.
  if (!campaignEntry || handoff) {
    try {
      const tab = JSON.parse(window.sessionStorage.getItem(SESSION_KEY) ?? "null");
      if (tab?.visitor === visitor && typeof tab.id === "string" && /^[A-Za-z0-9_-]{8,40}$/.test(tab.id)
        && typeof tab.last === "number" && tab.last <= now && now - tab.last < SESSION_IDLE_MS
        && (!campaignEntry || sameCampaign(browserCampaign(tab.campaign), handoff))) {
        return { id: tab.id, campaign: browserCampaign(tab.campaign) };
      }
    } catch {
      // 탭 저장소가 막혀 있으면 브라우저 저장소를 쓴다.
    }
  }
  try {
    const saved = JSON.parse(storageGet(SESSION_KEY) ?? "null") as { id?: string; last?: number } | null;
    if (!campaignEntry && saved?.id && /^[A-Za-z0-9_-]{8,40}$/.test(saved.id) && typeof saved.last === "number" && now - saved.last < SESSION_IDLE_MS) {
      storageSet(SESSION_KEY, JSON.stringify({ id: saved.id, last: now }));
      return { id: saved.id };
    }
  } catch {
    // 새로 만든다
  }
  const id = randomId();
  storageSet(SESSION_KEY, JSON.stringify({ id, last: now }));
  return { id };
}

function touchSession(state: State) {
  if (!state.consent) return;
  try {
    window.sessionStorage.setItem(SESSION_KEY, JSON.stringify({
      id: state.sessionId, last: Date.now(), visitor: state.visitorId, campaign: state.campaign,
    }));
  } catch {
    // 웹뷰에서 탭 저장소만 막혀 있을 수 있다.
  }
  // 이전 탭의 pagehide가 뒤늦게 도착해도 새 광고 탭이 저장한 세션을 덮지 않는다.
  try {
    const saved = JSON.parse(storageGet(SESSION_KEY) ?? "null");
    if (saved?.id && saved.id !== state.sessionId) return;
  } catch {
    // 읽을 수 없는 값은 현재 세션으로 고친다.
  }
  storageSet(SESSION_KEY, JSON.stringify({ id: state.sessionId, last: Date.now() }));
}

function currentUrl() {
  return { path: location.pathname, search: location.search, url: location.pathname + location.search };
}

function entryCampaign(meta: Record<string, unknown>) {
  const refs = new URLSearchParams(location.search).getAll("ref");
  return browserCampaign({ ...(meta.u as Record<string, string>), ...(refs.length === 1 ? { ref: refs[0] } : {}) });
}

function landingMeta(): Record<string, unknown> {
  const params = new URLSearchParams(location.search);
  const utm: Record<string, string> = {};
  for (const key of UTM_KEYS) {
    const values = params.getAll(key);
    if (values.length === 1 && values[0]) utm[key] = values[0].slice(0, 200);
  }
  let tz = "";
  try {
    tz = Intl.DateTimeFormat().resolvedOptions().timeZone ?? "";
  } catch {
    // 무시
  }
  return {
    l: location.pathname,
    r: document.referrer.split(/[?#]/)[0],
    u: utm,
    sw: window.screen?.width,
    sh: window.screen?.height,
    lang: navigator.language ?? "",
    tz,
  };
}

/** 첫 화면을 그리기 전이나 일부 인앱 브라우저에서는 innerWidth가 0으로 나온다. */
function viewportWidth() {
  return window.innerWidth || document.documentElement.clientWidth || window.screen?.width || 0;
}

function scrollPercent() {
  const doc = document.documentElement;
  const height = Math.max(doc.scrollHeight, document.body?.scrollHeight ?? 0);
  if (height <= 0) return 100;
  return Math.min(100, Math.round(((window.scrollY + window.innerHeight) / height) * 100));
}

/** 클릭한 요소의 안정적인 CSS 경로 (body부터 nth-of-type). React가 만든 id(:r1:, radix-)는 쓰지 않는다. */
function cssPath(el: Element): string {
  const parts: string[] = [];
  let node: Element | null = el;
  while (node && node !== document.body && node !== document.documentElement && parts.length < 40) {
    const tag = node.tagName.toLowerCase();
    const id = node.getAttribute("id");
    if (id && /^[A-Za-z][\w-]*$/.test(id) && !id.startsWith("radix-")) {
      parts.unshift(`${tag}#${id}`);
      break;
    }
    let index = 1;
    let sibling = node.previousElementSibling;
    while (sibling) {
      if (sibling.tagName === node.tagName) index++;
      sibling = sibling.previousElementSibling;
    }
    parts.unshift(`${tag}:nth-of-type(${index})`);
    node = node.parentElement;
  }
  return parts.join(">").slice(0, 800);
}

const INTERACTIVE = "a,button,[role=button],[role=tab],[role=menuitem],[role=link],[role=switch],[role=checkbox],summary,label,select";

/** 버튼·링크의 이름. 입력창·편집 영역 글자는 읽지 않는다. */
function labelOf(el: Element | null, path: string) {
  if (!el || el.closest("input,textarea,[contenteditable=true],[contenteditable=''],[data-track-mask]")) return "";
  return clickLabel(path, el.getAttribute("aria-label"), () => {
    const text = (el as HTMLElement).innerText || el.textContent || "";
    if (text.trim() || !el.id) return text;
    // 아이콘만 있는 체크박스·스위치는 연결된 <label for> 글자를 쓴다.
    try {
      return (document.querySelector(`label[for="${CSS.escape(el.id)}"]`) as HTMLElement | null)?.innerText ?? "";
    } catch {
      return "";
    }
  });
}

function hrefOf(el: Element | null) {
  const a = el?.closest("a[href]");
  if (!a) return "";
  try {
    const url = new URL((a as HTMLAnchorElement).href);
    return url.origin === location.origin ? url.pathname : `${url.host}${url.pathname}`;
  } catch {
    return "";
  }
}

export function startTracker() {
  if (typeof window === "undefined" || window.__dripAnalytics) return;
  // 히트맵 미리보기 등 iframe 안에서는 수집하지 않는다.
  if (window.self !== window.top) return;

  const navigation = performance.getEntriesByType?.("navigation")[0] as PerformanceNavigationTiming | undefined;
  const campaignEntry = [isPaidEntry, isShareEntry, isCommunityEntry].some(entry => entry(location.search, navigation?.type));
  const consent = hasConsent();
  const state: State = {
    consent,
    visitorId: null,
    sessionId: "",
    queue: [],
    timer: null,
    page: null,
    meta: landingMeta(),
    lastActivity: Date.now(),
  };
  applyConsent(state, consent, true, campaignEntry);

  let fast = false;
  const send = (useBeacon: boolean) => {
    fast = false;
    if (state.timer) {
      clearTimeout(state.timer);
      state.timer = null;
    }
    while (state.queue.length) {
      const items = state.queue.splice(0, MAX_BATCH);
      const body = JSON.stringify({ s: state.sessionId, v: state.visitorId ?? undefined, c: state.consent ? 1 : 0, m: state.meta, e: items });
      let sent = false;
      if (useBeacon && navigator.sendBeacon) {
        try {
          sent = navigator.sendBeacon(COLLECT_PATH, new Blob([body], { type: "text/plain" }));
        } catch {
          sent = false;
        }
      }
      if (!sent) {
        fetch(COLLECT_PATH, { method: "POST", body, keepalive: true, credentials: "same-origin", headers: { "content-type": "text/plain" } }).catch(
          () => {},
        );
      }
    }
  };

  const enqueue = (item: Item) => {
    state.queue.push(item);
    state.lastActivity = Date.now();
    touchSession(state);
    if (state.queue.length >= MAX_BATCH) send(false);
    else if (!state.timer) state.timer = setTimeout(() => send(false), FLUSH_DELAY_MS);
  };

  const pauseClock = () => {
    const page = state.page;
    if (page?.visibleSince != null) {
      page.activeMs += Date.now() - page.visibleSince;
      page.visibleSince = null;
    }
  };

  const reportLeave = () => {
    const page = state.page;
    if (!page) return;
    pauseClock();
    enqueue({ k: "end", i: page.id, d: page.activeMs, sd: Math.max(page.maxScroll, scrollPercent()) });
  };

  const registerPage = (path: string, search: string, url: string) => {
    const id = randomId();
    state.page = { id, url, path, visibleSince: document.visibilityState === "visible" ? Date.now() : null, activeMs: 0, maxScroll: 0 };
    const item: Item = { k: "pv", i: id, p: path, q: sanitizeSearch(search), t: "", ts: Date.now(), vw: viewportWidth() };
    enqueue(item);
    // 제목은 메타데이터가 스트리밍된 뒤에 정해지고 화면 너비도 첫 화면 뒤에야 확실하므로 조금 기다렸다 읽는다(보내기 전이면 묶음에 반영된다).
    setTimeout(() => {
      if (state.page?.id !== id) return;
      item.t = document.title.slice(0, 200);
      item.vw = viewportWidth();
    }, 1500);
  };

  const startPage = () => {
    if (Date.now() - state.lastActivity >= SESSION_IDLE_MS) return rotateIfIdle();
    const { path, search, url } = currentUrl();
    if (state.page?.url === url) return;
    if (state.page) reportLeave();
    if (isUntrackedPath(path)) {
      state.page = null;
      return;
    }
    registerPage(path, search, url);
  };

  /** 30분 넘게 쉬다 돌아오면 새 세션으로 보고 지금 페이지를 다시 센다. */
  const rotateIfIdle = () => {
    if (Date.now() - state.lastActivity < SESSION_IDLE_MS) return;
    reportLeave();
    send(false);
    state.sessionId = randomId();
    state.campaign = undefined;
    if (state.consent) storageSet(SESSION_KEY, JSON.stringify({ id: state.sessionId, last: Date.now() }));
    state.meta = { ...landingMeta(), l: location.pathname, r: "", u: {} };
    const { path, search, url } = currentUrl();
    state.page = null;
    if (!isUntrackedPath(path)) registerPage(path, search, url);
  };

  const track = (name: string, props?: Record<string, string | number | boolean>) => {
    if (!state.consent || !state.page || !/^[a-z][a-z0-9_]{1,39}$/.test(name)) return;
    enqueue({ k: "ev", i: randomId(), p: state.page.path, ts: Date.now(), n: name, pr: props ?? {} });
    // 인증 직후의 쿠키로 방문과 가입자를 연결한다. 결제·가입 성공 여부 자체는 DB 기록으로 판정한다.
    if (name === "sign_up" || name === "auth_social_complete" || name === "guest_first_reply" || name === "guest_signup_prompt") return send(true);
    // 외부 인증 창으로 이동하기 전에 보낸다. 복귀하지 못한 시도도 성공과 구분할 수 있다.
    if (AUTH_DEPARTURES.has(name) || name.startsWith("guest_join_") || name === "room_checkout_consent" ||
        name === "room_order_ready" || name === "store_order_ready" || name === "pay_window_open" ||
        name === "store_checkout_consent" || name === "room_coupon_verify" || name === "store_coupon_verify" ||
        name === "guest_early_entry" || name === "guest_auth_entry" || name === "guest_code_copy") return send(true);
    // 한 프레임에 연이어 생기는 수신·표시·버튼 행동은 한 묶음으로 보낸다.
    if (!fast && state.queue.length && READER_SIGNALS.has(name)) {
      if (state.timer) clearTimeout(state.timer);
      fast = true;
      state.timer = setTimeout(() => send(false), 100);
    }
  };
  // 같은 탭 안에서 전체 페이지 이동을 거쳐도 최초 유료 방문의 소재를 유지한다.
  const campaign = () => {
    if (!state.consent || Date.now() - state.lastActivity >= SESSION_IDLE_MS) return;
    return browserCampaign(state.campaign);
  };
  // 같은 출처의 체험 API에서만 사용한다. 다른 브라우저로 보내는 주소에는 넣지 않는다.
  const visit = () => state.consent && state.visitorId && hasConsent()
    ? { session: state.sessionId, visitor: state.visitorId } : undefined;
  // 로그아웃 직후의 가입·결제를 앞선 계정·광고에 붙이지 않는다. 브라우저 구분값과 꺼 둔 선택은 유지한다.
  function endMemberSession() {
    if (!state.consent) return;
    // 로그아웃한 다른 탭의 세션을 다시 저장하지 않도록 기존 대기열만 비운다.
    send(true);
    state.sessionId = randomId();
    state.page = null;
    state.meta = { ...state.meta, l: "", r: "", u: {} };
    state.campaign = undefined;
    try { window.sessionStorage.removeItem(SESSION_KEY); } catch { /* 저장소 사용 불가 */ }
  }
  window.__dripAnalytics = { track, campaign, visit, signedOut() {
    endMemberSession();
    storageRemove(SESSION_KEY);
  } };

  // 앱 라우터가 공유 링크를 열어 문서가 유지되어도 새 유입을 구분한다.
  // 인증 안내의 replaceState와 뒤로 가기는 현재 세션을 보존한다.
  const onLocation = (push = false) => {
    if (push && state.consent && state.page?.url !== currentUrl().url && isShareEntry(location.search)) {
      reportLeave();
      send(false);
      state.page = null;
      state.meta = landingMeta();
      applyConsent(state, true, true, true);
      state.lastActivity = Date.now();
    }
    startPage();
    window.dispatchEvent(new Event(LOCATION_CHANGE_EVENT));
  };
  for (const method of ["pushState", "replaceState"] as const) {
    const original = history[method];
    history[method] = function (this: History, ...args: Parameters<History["pushState"]>) {
      const result = original.apply(this, args);
      queueMicrotask(() => onLocation(method === "pushState"));
      return result;
    };
  }
  window.addEventListener("popstate", () => queueMicrotask(onLocation));

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") {
      reportLeave();
      send(true);
    } else {
      rotateIfIdle();
      if (state.page && state.page.visibleSince == null) state.page.visibleSince = Date.now();
    }
  });
  window.addEventListener("pagehide", () => {
    reportLeave();
    send(true);
  });

  let scrollFrame = 0;
  window.addEventListener(
    "scroll",
    () => {
      if (scrollFrame) return;
      scrollFrame = requestAnimationFrame(() => {
        scrollFrame = 0;
        if (state.page) state.page.maxScroll = Math.max(state.page.maxScroll, scrollPercent());
      });
    },
    { passive: true },
  );

  // 화면이 실제로 보인 뒤 첫 사용자 조작만 센다. 키 종류·좌표·입력값은 읽지 않는다.
  let interacted = "";
  function firstInteraction(event: Event) {
    if (!event.isTrusted || !state.consent || !state.page || document.visibilityState !== "visible") return;
    rotateIfIdle();
    if (!state.page || interacted === state.sessionId) return;
    interacted = state.sessionId;
    track("reader_interaction");
  }
  for (const type of ["pointerdown", "keydown", "wheel", "touchstart"]) {
    document.addEventListener(type, firstInteraction, { capture: true, passive: true });
  }

  // 드롭다운 메뉴는 pointerdown에서 열리며 body의 pointer-events를 끈다. 그러면 이어지는 click의 대상이 html로 잡혀 어떤 버튼인지 알 수 없으므로 누른 순간의 요소를 기억해 둔다.
  let press: { element: Element; x: number; y: number; at: number } | null = null;
  document.addEventListener(
    "pointerdown",
    (event) => {
      if (event.isTrusted && event.target instanceof Element) press = { element: event.target, x: event.clientX, y: event.clientY, at: Date.now() };
    },
    { capture: true, passive: true },
  );

  document.addEventListener(
    "click",
    (event) => {
      if (!state.consent || !(event.target instanceof Element)) return;
      // 사람이 마우스·터치로 누른 클릭만 센다. 라이브러리가 내부에서 보내는 click·el.click()·키보드 실행(detail 0)은 위치가 없어 뺀다.
      if (!event.isTrusted || !(event instanceof MouseEvent) || event.detail === 0 || !Number.isFinite(event.pageX)) return;
      rotateIfIdle();
      if (!state.page) return;
      const pressed =
        event.target === document.documentElement && press?.element.isConnected && isSamePress(press, { x: event.clientX, y: event.clientY, at: Date.now() })
          ? press.element
          : event.target;
      // SVG 아이콘 안쪽을 눌렀으면 아이콘을 감싼 요소를 기준으로 삼는다.
      const svg = pressed.closest("svg");
      const target = svg?.parentElement ?? pressed;
      const interactive = target.closest(INTERACTIVE);
      const rect = target.getBoundingClientRect();
      const doc = document.documentElement;
      enqueue({
        k: "click",
        i: randomId(),
        p: state.page.path,
        q: sanitizeSearch(location.search),
        ts: Date.now(),
        x: Math.round(event.pageX),
        y: Math.round(event.pageY),
        vw: viewportWidth(),
        dh: Math.max(doc.scrollHeight, document.body?.scrollHeight ?? 0),
        sel: cssPath(target),
        ox: rect.width ? (event.clientX - rect.left) / rect.width : 0,
        oy: rect.height ? (event.clientY - rect.top) / rect.height : 0,
        tag: (interactive ?? target).tagName.toLowerCase(),
        tx: labelOf(interactive, state.page.path),
        hr: hrefOf(interactive),
      });
      // data-track="이름"이 붙은 요소는 이름 있는 이벤트로도 센다.
      const tracked = target.closest("[data-track]")?.getAttribute("data-track");
      if (tracked) track(tracked);
    },
    { capture: true, passive: true },
  );

  // 방문 분석을 켜고 끄면(같은 탭: 설정·쿠키 정책 페이지, 다른 탭: storage 이벤트) 바로 반영한다.
  const onConsentChange = () => {
    const next = hasConsent();
    if (next === state.consent) return;
    if (next) {
      // 다시 켜면 지금 탭의 임시 세션을 그대로 이어 쓴다(이미 센 페이지 조회도 그대로 둔다).
      send(false);
      applyConsent(state, true, false);
      return;
    }
    // 끄면 저장한 ID를 지우고 새 임시 세션에서 지금 페이지를 다시 센다.
    reportLeave();
    send(false);
    applyConsent(state, false, false);
    const { path, search, url } = currentUrl();
    state.page = null;
    if (!isUntrackedPath(path)) registerPage(path, search, url);
  };
  window.addEventListener(CONSENT_CHANGE_EVENT, (event) => {
    if (event instanceof CustomEvent && typeof event.detail === "string") consentFallback = event.detail;
    onConsentChange();
  });
  window.addEventListener("storage", (e) => {
    if (e.key === COOKIE_CONSENT_KEY) onConsentChange();
    if (e.key === SESSION_KEY && e.newValue === null && hasConsent()) endMemberSession();
  });

  startPage();
  // 가입보다 방문이 늦게 기록되거나 간편인증으로 이동하면서 첫 유입값이 사라지는 것을 방지한다.
  if (consent && campaignEntry) send(false);

  // 수집기를 켜기 전에 쌓인 이벤트
  for (const [name, props] of window.__dripAnalyticsQueue?.splice(0) ?? []) track(name, props);
}

/**
 * 방문 분석 켜짐·꺼짐을 세션 ID·방문자 ID에 반영한다.
 * 켜면 지금 탭의 임시 세션 ID를 저장해 그대로 이어 쓰고(서버가 방문자 ID를 채운다), 끄면 저장한 ID를 지우고 새 임시 ID로 바꾼다.
 */
function applyConsent(state: State, consent: boolean, initial: boolean, campaignEntry = false) {
  state.consent = consent;
  if (consent) {
    let visitor = storageGet(VISITOR_KEY);
    if (!visitor || !/^[A-Za-z0-9_-]{8,40}$/.test(visitor)) {
      visitor = randomId();
      storageSet(VISITOR_KEY, visitor);
    }
    state.visitorId = visitor;
    if (initial) {
      const session = persistentSession(campaignEntry, visitor, authHandoff(state.meta));
      state.sessionId = session.id;
      state.campaign = entryCampaign(state.meta) ?? session.campaign;
    } else storageSet(SESSION_KEY, JSON.stringify({ id: state.sessionId, last: Date.now() }));
  } else {
    storageRemove(VISITOR_KEY);
    storageRemove(SESSION_KEY);
    try { window.sessionStorage.removeItem(SESSION_KEY); } catch { /* 저장소 사용 불가 */ }
    state.visitorId = null;
    state.campaign = undefined;
    state.sessionId = randomId();
    if (!initial) state.meta = { ...state.meta, l: location.pathname, r: "", u: {} };
  }
}
