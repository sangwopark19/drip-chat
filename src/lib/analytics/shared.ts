import { communityCampaign } from "../ad-home";

/*
 * 방문 분석의 브라우저·서버 공용 값과 순수 함수. (브라우저 번들에도 들어가므로 무거운 의존성을 넣지 않는다)
 */

/** 방문 분석 켜짐·꺼짐 저장 키. 옛 쿠키 동의와 같은 키를 그대로 쓴다 (components/legal/analytics-settings.tsx) */
export const COOKIE_CONSENT_KEY = "drip.cookieConsent";

/**
 * 쿠키 동의 문구 버전. 방문 분석을 도입하며(2026-11) 2로 올렸다.
 * 2026-12-11에 배너를 없애고 방문 분석을 기본으로 켜면서, 고르지 않은 값(옛 버전의 '모두 허용' 포함)은 켠 것으로 본다(isAnalyticsAllowed).
 */
export const COOKIE_CONSENT_VERSION = 2;

/** 같은 탭에서 방문 분석을 켜고 껐을 때 수집기에 알리는 이벤트 이름 */
export const CONSENT_CHANGE_EVENT = "drip:cookie-consent";

/** 수집기가 주소가 바뀌었을 수 있을 때(앱 라우터 이동·뒤로 가기) window에 알리는 이벤트 이름. 광고 전환 로더(lib/ads/pixels.ts)가 듣는다 */
export const LOCATION_CHANGE_EVENT = "drip:location";

export type CookieConsentChoice = "essential" | "all";

/** 저장된 동의 값 → 지금 유효한 선택. 옛 버전의 '모두 허용'은 아직 고르지 않은 것으로 본다. */
export function parseCookieConsent(raw: string | null): CookieConsentChoice | null {
  if (!raw) return null;
  try {
    const { choice, v } = JSON.parse(raw) as { choice?: unknown; v?: unknown };
    if (choice === "essential") return "essential";
    if (choice === "all" && typeof v === "number" && v >= COOKIE_CONSENT_VERSION) return "all";
    return null;
  } catch {
    return null;
  }
}

/**
 * 이 브라우저에서 방문자를 구분하는 방문 분석을 할지.
 * 2026-12-11부터 기본으로 켜고(개인정보처리방침의 정당한 이익 근거), 설정 > 방문 분석이나 쿠키 정책 페이지에서 끈('essential') 브라우저만 뺀다.
 * 그 전에 배너에서 '필수만 허용'을 고른 사람도 끈 것으로 그대로 둔다.
 * 브라우저 저장소를 쓸 수 없으면(canPersist=false) 끈 선택을 새로고침 뒤까지 지킬 수 없으므로 처음부터 끈 것으로 보고,
 * 그 탭에서 직접 켠 경우('all', 메모리에만 있는 값)에만 한다.
 */
export function isAnalyticsAllowed(raw: string | null, canPersist = true): boolean {
  const choice = parseCookieConsent(raw);
  return canPersist ? choice !== "essential" : choice === "all";
}

let localStorageWorks: boolean | undefined;

/** 브라우저 저장소(localStorage)에 쓰고 지울 수 있는지. 브라우저에서만 부르고, 한 번 확인한 값을 이 페이지 동안 쓴다 */
export function canUseLocalStorage(): boolean {
  if (localStorageWorks === undefined) {
    try {
      const key = "drip.storageCheck";
      window.localStorage.setItem(key, "1");
      window.localStorage.removeItem(key);
      localStorageWorks = true;
    } catch {
      localStorageWorks = false;
    }
  }
  return localStorageWorks;
}

/** 방문자 ID(방문 분석을 끄지 않은 경우만), 세션 저장 키 (브라우저 저장소) */
export const VISITOR_KEY = "drip.analytics.visitor";
export const SESSION_KEY = "drip.analytics.session";

/** 이 시간 동안 아무 일이 없으면 다음 방문은 새 세션으로 센다 */
export const SESSION_IDLE_MS = 30 * 60 * 1000;

/** 수집 주소 */
export const COLLECT_PATH = "/api/collect";

/** 한 번에 보내는 최대 항목 수 */
export const MAX_BATCH = 40;

/** 히트맵 미리보기 iframe 주소에 붙이는 쿼리. 이 쿼리가 있으면 같은 사이트 안에서만 프레임을 허용한다(next.config.ts). */
export const HEATMAP_PREVIEW_PARAM = "__heatmap";

/** 관리자·피드백 화면과 API는 내용·파일 이름이 방문 분석에 남지 않게 제외한다. */
export function isUntrackedPath(path: string) {
  return path === "/admin" || path.startsWith("/admin/") || path.startsWith("/api/") || path === "/feedback" || path.startsWith("/feedback/");
}

/** click이 바로 앞 pointerdown과 같은 누름인지 (거의 같은 자리에서 3초 안에 뗐는지) */
export function isSamePress(down: { x: number; y: number; at: number }, click: { x: number; y: number; at: number }) {
  return Math.abs(down.x - click.x) <= 10 && Math.abs(down.y - click.y) <= 10 && click.at - down.at <= 3000;
}

/** 대화 내용이 화면에 나오는 경로 (대화방, 마지막 메시지를 미리 보여 주는 대화 목록) */
export function isConversationPath(path: string) {
  return path === "/chat" || path.startsWith("/chat/") || path === "/chats" || path.startsWith("/chats/");
}

/**
 * 클릭 대상의 이름. 대화 화면의 버튼·링크 글자에는 대화에서 나온 문장(사진 카드 설명, 목록의 마지막 메시지)이 섞이므로
 * 화면 글자는 아예 읽지 않고 코드에 고정된 aria-label만 쓴다.
 */
export function clickLabel(path: string, aria: string | null, readText: () => string) {
  const label = aria || (isConversationPath(path) ? "" : readText());
  return label.replace(/\s+/g, " ").trim().slice(0, 60);
}

/**
 * 남길 쿼리. 검색어·탭·필터처럼 화면을 구분하는 값만 남기고, 토큰·이메일·주문번호처럼
 * 개인을 알아보거나 권한이 담길 수 있는 값은 버린다.
 */
const KEPT_QUERY_KEYS = new Set(["q", "tab", "sort", "filter", "type", "category", "pairing", "tag", "period", "status", "page"]);

export function sanitizeSearch(search: string) {
  const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  const kept = new URLSearchParams();
  for (const [key, value] of params) {
    if (KEPT_QUERY_KEYS.has(key) && value) kept.append(key, value.slice(0, 80));
  }
  const out = kept.toString();
  return out ? `?${out}`.slice(0, 300) : "";
}

/** 경로만 남긴다 (/character/abc → 그대로, 길이 제한) */
export function sanitizePath(path: string) {
  const clean = path.split(/[?#]/)[0] || "/";
  return clean.startsWith("/") ? clean.slice(0, 300) : `/${clean.slice(0, 299)}`;
}

/** 외부 이전 페이지 주소에서 쿼리·해시를 떼고 호스트를 뽑는다. 같은 사이트거나 읽을 수 없으면 빈 값. */
export function sanitizeReferrer(referrer: string, ownHost: string) {
  if (!referrer) return { referrer: "", host: "" };
  try {
    const url = new URL(referrer);
    if (url.protocol !== "http:" && url.protocol !== "https:") return { referrer: "", host: "" };
    const host = url.hostname.replace(/^www\./, "").toLowerCase();
    if (!host || host === ownHost.replace(/^www\./, "").toLowerCase()) return { referrer: "", host: "" };
    return { referrer: `${url.protocol}//${url.host}${url.pathname}`.slice(0, 500), host: host.slice(0, 200) };
  } catch {
    return { referrer: "", host: "" };
  }
}

export const UTM_KEYS = ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content"] as const;
export type UtmKey = (typeof UTM_KEYS)[number];

/** 외부 광고를 새로 열면 앞선 일반 방문·다른 광고에 섞지 않는다. 새로고침과 뒤로 가기는 유지한다. */
export function isPaidEntry(search: string, navigation?: string) {
  if (navigation === "reload" || navigation === "back_forward") return false;
  const params = new URLSearchParams(search);
  return params.get("utm_medium") === "paid_social" && !!params.get("utm_campaign") && !!params.get("utm_source");
}

/** 커뮤니티 글을 새로 열면 앞선 광고·일반 방문에 섞지 않는다. 같은 값이 두 번 붙은 주소는 새 유입으로 세지 않는다. */
export function isCommunityEntry(search: string, navigation?: string) {
  if (navigation === "reload" || navigation === "back_forward") return false;
  const params = new URLSearchParams(search);
  return !!communityCampaign(Object.fromEntries(UTM_KEYS.map(key => {
    const values = params.getAll(key);
    return [key, values.length > 1 ? values : values[0]];
  })));
}

/** 같은 탭에서 서로 다른 작품·게시처로 들어올 때 원래 광고·공유 세션과 섞지 않는다. */
export function isShareEntry(search: string, navigation?: string) {
  if (navigation === "reload" || navigation === "back_forward") return false;
  const params = new URLSearchParams(search);
  return ["creator", "owned", "share"].includes(params.get("utm_medium") ?? "")
    && ["utm_medium", "utm_source", "utm_campaign"].every(k => params.getAll(k).length === 1 && !!params.get(k));
}
