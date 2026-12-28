import { guestResumeId } from "@/lib/guest/scenes";
import { regexes } from "zod/mini";
import type { SocialProvider, SocialProviderAvailability } from "@/lib/social-auth-shared";
import { BROWSER_SWITCH, browserCampaign } from "@/lib/ad-home";
import { isInAppBrowser, TIKTOK_APP } from "@/lib/in-app-browser";
import type { CharacterWithMeta } from "@/lib/queries/characters";
import { couponCode, couponHref, GIFT_CODE, GIFT_EVENT } from "@/components/store/coupon-link";
import { safeNext, withNext } from "./safe-next";

export type PublicSelection = { key: string; inviteWork?: string };
export type BrowserProvider = "kakao" | "google";

const authorizationEndpoints = {
  kakao: "https://kauth.kakao.com/oauth/authorize",
  google: "https://accounts.google.com/o/oauth2/v2/auth",
  apple: "https://appleid.apple.com/auth/authorize",
};

/** 제공자·콜백은 현재 서비스가 사용하는 값으로 제한하고, state와 콜백은 하나씩만 허용한다. */
export function verifyAuthorization(provider: SocialProvider, url: URL, origin: string) {
  const state = url.searchParams.get("state");
  const redirectUri = url.searchParams.get("redirect_uri");
  if (url.origin + url.pathname !== authorizationEndpoints[provider] || url.username || url.password || url.hash ||
      !state || url.searchParams.getAll("state").length !== 1 || url.searchParams.getAll("redirect_uri").length !== 1 ||
      redirectUri !== origin + "/api/auth/callback/" + provider || (provider === "kakao" && url.searchParams.has("scope"))) {
    throw new Error("로그인 요청을 확인하지 못했어요.");
  }
  return { state, redirectUri };
}

export function couponTarget(next: string) {
  const url = new URL(safeNext(next), "https://drip.invalid");
  // 이벤트 페이지로 돌아가면 쿠폰을 바로 받는다.
  if (url.pathname === GIFT_EVENT) return GIFT_CODE;
  const tabs = url.searchParams.getAll("tab");
  const codes = url.searchParams.getAll("coupon");
  if (url.pathname !== "/store" || codes.length !== 1 || tabs.length > 1) return;
  if (tabs.length && tabs[0] !== "rewards" && tabs[0] !== "reward") return;
  return couponCode(codes[0]);
}

/** authCharacter의 비로그인 접근 확인에 더해, 링크 공개·숨김·성인 작품은 외부 주소에서 뺀다. 전체 공개 작품은 제작자 작품도 포함한다. */
export function publicWorkId(character: Pick<CharacterWithMeta, "id" | "visibility" | "moderation" | "isAdult">) {
  if (character.isAdult || character.visibility !== "public" || character.moderation !== "ok") return;
  return character.id;
}

/** 검증된 공개 작품·장면과 선택한 초대의 공개 작품만 사용한다. 원래 next의 쿼리·해시·대화 시작 표는 옮기지 않는다. */
export function browserEntryPath(mode: "login" | "signup", next: string, workId?: string, scene?: number, selection?: PublicSelection) {
  const path = mode === "signup" ? "/signup" : "/login";
  // 비회원 대화 번호만 허용한다. 번호만으로는 대화를 읽거나 가져올 수 없다.
  if (guestResumeId(next)) return withNext(path, next);
  const code = couponTarget(next);
  // 쿼리는 옮기지 않는다. 어느 쪽으로 돌아가도 쿠폰은 바로 받는다.
  if (code === GIFT_CODE) return withNext(path, safeNext(next).startsWith(GIFT_EVENT) ? GIFT_EVENT : couponHref(code));
  if (code) return withNext(path, "/store?tab=rewards");
  if (!workId || !regexes.uuid().test(workId)) return path;
  const entry = withNext(path, `/character/${workId}`);
  if (scene === undefined || !Number.isSafeInteger(scene) || scene < 0) return entry;
  const query = new URLSearchParams({ scene: String(scene) });
  if (selection && /^[0-9a-f]{10}$/.test(selection.key)) {
    query.set("start", selection.key);
    if (selection.inviteWork && regexes.uuid().test(selection.inviteWork)) query.set("inviteWork", selection.inviteWork);
  }
  return `${entry}&${query}`;
}

export function embeddedPlatform(ua: string | null) {
  if (!ua || !isInAppBrowser(ua)) return;
  if (/Android/i.test(ua)) return "android";
  if (/iPhone|iPad|iPod/i.test(ua)) return "ios";
  return "other";
}

export function isKakaoTalkBrowser(ua: string | null) {
  return /Android|iPhone|iPad|iPod/i.test(ua ?? "") && !isInAppBrowser(ua);
}

/** open은 안내할 버튼만 고른다. 인증은 열린 브라우저에서 직접 눌렀을 때 시작한다. */
export function authBrowser(ua: string | null, open: string | string[] | undefined, providers: SocialProviderAvailability) {
  const embedded = embeddedPlatform(ua);
  const provider: BrowserProvider | undefined = (open === "google" || open === "kakao") && providers[open] ? open : undefined;
  const externalKakao = Boolean(embedded && providers.kakao && (TIKTOK_APP.test(ua ?? "") || provider === "kakao"));
  return { embedded, externalKakao, provider, talkBrowser: isKakaoTalkBrowser(ua) } as const;
}

/** 외부 브라우저 안내가 필요한 경우에는 이어가기 번호가 있는 가입 화면부터 연다. */
export function guestKakaoBrowser(request: Pick<Headers, "get">, providers: SocialProviderAvailability, authOrigin?: string) {
  const host = request.get("x-forwarded-host") ?? request.get("host");
  const proto = request.get("x-forwarded-proto") ?? "https";
  if (authOrigin && authOrigin !== `${proto}://${host}`) return null;
  const browser = authBrowser(request.get("user-agent"), undefined, providers);
  return providers.kakao && !browser.externalKakao ? browser : null;
}

/** browserEntryPath로 정리한 화면을 메뉴·복사·Chrome 인텐트에 똑같이 사용한다. */
export function browserEntryUrl(path: string, origin: string, provider: BrowserProvider, utm?: Record<string, string>) {
  const url = new URL(path, origin);
  url.searchParams.set("open", provider);
  const campaign = browserCampaign(utm);
  if (campaign) {
    for (const [key, value] of Object.entries(campaign)) url.searchParams.set(key, value);
    if (!campaign.utm_content) url.searchParams.set("utm_content", BROWSER_SWITCH);
  }
  return url;
}

/** 사용자가 누른 시점에만 호출한다. Chrome을 못 열면 같은 HTTPS 화면에서 메뉴 안내를 계속 보여 준다. */
export function chromeIntent(url: URL) {
  if (url.protocol !== "https:" || url.username || url.password || url.hash || !/^\/(login|signup)$/.test(url.pathname)) return;
  return `intent://${url.host}${url.pathname}${url.search}#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url=${encodeURIComponent(url.href)};end`;
}

/** 앱 메뉴는 현재 주소를 그대로 연다. 주소 교체가 거부되거나 무시되면 정리한 링크 복사만 안내한다. */
export function prepareBrowserMenu(url: URL, current: Pick<Location, "href" | "origin">, history: Pick<History, "replaceState">) {
  if (url.origin !== current.origin) return false;
  try {
    if (current.href !== url.href) history.replaceState(null, "", url.href);
    return current.href === url.href;
  } catch {
    return false;
  }
}
