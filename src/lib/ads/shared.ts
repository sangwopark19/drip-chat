/*
 * 광고 전환 추적(Meta 픽셀·Google 태그)의 값과 순수 함수. 브라우저 번들에 들어가므로 무거운 의존성을 넣지 않는다.
 * 브라우저 쪽 로더는 lib/ads/pixels.ts, 켜는 법은 docs/DEPLOYMENT.md '광고 전환 추적'.
 */

/** 광고사로 보내는 전환. 페이지 조회는 화면이 바뀔 때 로더가 따로 보낸다. */
export const AD_CONVERSIONS = ["sign_up", "first_chat", "purchase"] as const;
export type AdConversion = (typeof AD_CONVERSIONS)[number];

export type AdsConfig = {
  /** Meta 픽셀 ID (숫자). 없으면 Meta 스크립트를 넣지 않는다 */
  metaPixelId: string;
  /** Google Ads 전환 ID (AW-숫자). 없으면 Google 태그를 넣지 않는다 */
  googleAdsId: string;
  /** Google Ads 전환 액션별 라벨. 없는 전환은 Google로 보내지 않는다 */
  googleLabels: Partial<Record<AdConversion, string>>;
};

const clean = (value: string | undefined, pattern: RegExp) => {
  const trimmed = value?.trim() ?? "";
  return pattern.test(trimmed) ? trimmed : "";
};

/** 환경 변수 값을 형식까지 확인해 설정으로 바꾼다. 두 매체 ID가 모두 없거나 형식이 틀리면 null(아무것도 넣지 않는다). */
export function parseAdsConfig(env: {
  metaPixelId?: string;
  googleAdsId?: string;
  googleSignUpLabel?: string;
  googleFirstChatLabel?: string;
  googlePurchaseLabel?: string;
}): AdsConfig | null {
  const metaPixelId = clean(env.metaPixelId, /^\d{5,20}$/);
  const googleAdsId = clean(env.googleAdsId, /^AW-\d{5,15}$/);
  if (!metaPixelId && !googleAdsId) return null;
  const label = (value: string | undefined) => clean(value, /^[A-Za-z0-9_-]{5,40}$/);
  const googleLabels: AdsConfig["googleLabels"] = {};
  if (googleAdsId) {
    const labels = { sign_up: label(env.googleSignUpLabel), first_chat: label(env.googleFirstChatLabel), purchase: label(env.googlePurchaseLabel) };
    for (const name of AD_CONVERSIONS) if (labels[name]) googleLabels[name] = labels[name];
  }
  return { metaPixelId, googleAdsId, googleLabels };
}

let cached: AdsConfig | null | undefined;

/** 빌드 때 번들에 들어간 설정. process.env.NEXT_PUBLIC_X를 그대로 써야 치환된다. */
export function adsConfig(): AdsConfig | null {
  if (cached === undefined) {
    cached = parseAdsConfig({
      metaPixelId: process.env.NEXT_PUBLIC_META_PIXEL_ID,
      googleAdsId: process.env.NEXT_PUBLIC_GOOGLE_ADS_ID,
      googleSignUpLabel: process.env.NEXT_PUBLIC_GOOGLE_ADS_SIGNUP_LABEL,
      googleFirstChatLabel: process.env.NEXT_PUBLIC_GOOGLE_ADS_FIRST_CHAT_LABEL,
      googlePurchaseLabel: process.env.NEXT_PUBLIC_GOOGLE_ADS_PURCHASE_LABEL,
    });
  }
  return cached;
}

/**
 * 광고 스크립트를 넣지 않고 이벤트도 보내지 않는 화면.
 * 성인 인증·본인확인, 카드 등록, 결제창을 여는 화면, 비밀번호·이메일을 입력하는 로그인·가입·계정 화면, 정산 정보, 관리자·피드백이다.
 * 이 화면에서 생긴 전환(가입 완료)은 대기열에 두었다가 다음 화면에서 보낸다.
 * next.config.ts가 같은 목록으로 이 화면들의 Referrer-Policy를 좁혀, 다음 문서의 이전 주소로도 넘어가지 않게 한다.
 */
export const AD_BLOCKED_PREFIXES = [
  "/admin",
  "/feedback",
  "/api",
  "/adult",
  "/identity",
  "/store/card",
  "/store/payment/checkout",
  "/login",
  "/signup",
  "/forgot-password",
  "/reset-password",
  "/withdrawal",
  "/delete-account",
  "/settings",
  "/me/earnings",
] as const;

export function isAdBlockedPath(path: string) {
  return AD_BLOCKED_PREFIXES.some((prefix) => path === prefix || path.startsWith(`${prefix}/`));
}

/** 화면을 구분하는 값과 홍보 링크 코드, 결제 결과의 주문번호(결제 전환의 거래 ID로도 보낸다) */
const AD_QUERY_KEYS = new Set(["ref", "tab", "sort", "filter", "type", "category", "pairing", "tag", "period", "status", "page", "view", "orderId"]);
/** 매체가 랜딩 주소에 붙이는 캠페인·클릭 값 */
const AD_CLICK_KEY = /^(utm_[a-z]+|fbclid|gclid|gbraid|wbraid|gclsrc|dclid|gad_source|gad_campaignid|srsltid|ttclid|twclid|msclkid|igsh|igshid)$/;
const GOOGLE_CLICK_KEY = /^(utm_[a-z]+|gclid|gbraid|wbraid|gclsrc|dclid|gad_source|gad_campaignid|srsltid)$/;

/**
 * 지금 주소를 광고사에 보여 줘도 되는지. Meta 픽셀은 이벤트마다 주소 전체(쿼리 포함)를 함께 보내고 이를 막을 수 없으므로,
 * 막은 화면이거나 쿼리에 아는 값(화면 구분·캠페인·클릭 ID) 말고 다른 것이 있으면(검색어·토큰·결제 키 등) 그 주소에서는 보내지 않는다.
 * 새 매체의 클릭 값이 랜딩 주소에 붙으면 AD_CLICK_KEY에 더한다(없으면 그 랜딩에서 스크립트를 넣지 않는다).
 */
export function isAdShareableUrl(path: string, search: string) {
  if (isAdBlockedPath(path)) return false;
  for (const key of new URLSearchParams(search).keys()) {
    if (!AD_QUERY_KEYS.has(key) && !AD_CLICK_KEY.test(key)) return false;
  }
  return true;
}

/**
 * 앱이 Google로 보내는 조회·전환에 넣는 페이지 주소. 경로와 캠페인·Google 클릭 값만 남긴다.
 * (Google 태그가 처음 들어갈 때 스스로 보내는 조회 한 번은 그때 주소 전체를 쓴다. isAdShareableUrl을 통과한 주소에서만 넣는다.)
 */
export function googlePageLocation(origin: string, path: string, search: string) {
  const kept = new URLSearchParams();
  for (const [key, value] of new URLSearchParams(search)) {
    if (GOOGLE_CLICK_KEY.test(key) && value) kept.append(key, value.slice(0, 300));
  }
  const query = kept.toString();
  return `${origin}${path}${query ? `?${query}` : ""}`;
}

/** 결제 금액 통화 */
export const AD_CURRENCY = "KRW";

/** Meta 이벤트 이름. 첫 대화는 표준 이벤트가 없어 맞춤 이벤트로 보낸다(광고 세트 최적화에는 이벤트 관리자에서 맞춤 전환으로 등록). */
export const META_EVENTS: Record<AdConversion, { method: "track" | "trackCustom"; name: string }> = {
  sign_up: { method: "track", name: "CompleteRegistration" },
  first_chat: { method: "trackCustom", name: "FirstChat" },
  purchase: { method: "track", name: "Purchase" },
};

/** 아직 보내지 못한 전환 (막은 화면에서 생겼거나 곧 페이지를 떠나는 경우). 탭 저장소에 둔다 */
export type PendingConversion = { n: AdConversion; id: string; v?: number; at: number };

export const AD_PENDING_KEY = "areun.ads.pending";
/** 이미 보낸 결제 주문번호 (새로고침해도 다시 보내지 않는다). 브라우저 저장소에 둔다 */
export const AD_SENT_KEY = "areun.ads.sent";
/** 이보다 오래 대기한 전환은 버린다 */
export const AD_PENDING_MAX_AGE_MS = 60 * 60 * 1000;
const AD_ID = /^[A-Za-z0-9_-]{6,80}$/;

export function isAdEventId(id: unknown): id is string {
  return typeof id === "string" && AD_ID.test(id);
}

/** 저장된 대기열을 읽는다. 형식이 틀리거나 오래된 항목은 버린다. */
export function parsePendingConversions(raw: string | null, now: number): PendingConversion[] {
  if (!raw) return [];
  try {
    const list: unknown = JSON.parse(raw);
    if (!Array.isArray(list)) return [];
    const out: PendingConversion[] = [];
    for (const item of list as Partial<PendingConversion>[]) {
      if (!item || !AD_CONVERSIONS.includes(item.n as AdConversion) || !isAdEventId(item.id)) continue;
      if (typeof item.at !== "number" || item.at > now || now - item.at > AD_PENDING_MAX_AGE_MS) continue;
      if (out.some((o) => o.id === item.id)) continue;
      const value = typeof item.v === "number" && Number.isFinite(item.v) && item.v > 0 ? item.v : undefined;
      out.push({ n: item.n as AdConversion, id: item.id, ...(value ? { v: value } : {}), at: item.at });
    }
    return out.slice(-10);
  } catch {
    return [];
  }
}

export function parseSentIds(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const list: unknown = JSON.parse(raw);
    return Array.isArray(list) ? list.filter(isAdEventId).slice(-20) : [];
  } catch {
    return [];
  }
}
