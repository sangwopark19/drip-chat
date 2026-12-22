import type { SocialProvider } from "@/lib/social-auth-shared";
import { verifyAuthorization } from "./auth-entry";
import { kakaoSettings, prepareKakaoTalk } from "./kakao-login";

/** Better Auth가 발급한 인가 주소를 그대로 쓴다. SDK 로딩 중 취소될 수 있어 실제 이동은 호출부가 맡는다. */
export async function prepareSocialRedirect(provider: SocialProvider, href: string, userAgent: string, webOnly = false) {
  const url = new URL(href);
  const { origin } = window.location;
  if (provider === "kakao") {
    const settings = kakaoSettings(url, origin);
    const talk = !webOnly && await prepareKakaoTalk(settings, userAgent);
    if (talk) return { kind: "talk" as const, open: talk };
  } else {
    verifyAuthorization(provider, url, origin);
  }
  return { kind: "web" as const, open: () => window.location.assign(url.href) };
}

/** 앱에서 인증 중인 시간은 세지 않는다. 원 화면으로 복귀하면 콜백 이동을 잠시 기다린 뒤 잠금을 푼다. */
export function watchSocialRedirect(recover: (reason: "return" | "timeout") => void, kind: "talk" | "web" = "web") {
  let timer: number | undefined;
  function schedule(reason: "return" | "timeout") {
    window.clearTimeout(timer);
    if (!document.hidden) {
      timer = window.setTimeout(() => {
        if (!document.hidden) recover(reason);
      }, reason === "return" ? 2000 : kind === "talk" ? 5000 : 12_000);
    }
  }
  function visibility() { schedule("return"); }
  function restore(event: PageTransitionEvent) {
    if (event.persisted) recover("return");
  }
  schedule("timeout");
  document.addEventListener("visibilitychange", visibility);
  window.addEventListener("pageshow", restore);
  return () => {
    window.clearTimeout(timer);
    document.removeEventListener("visibilitychange", visibility);
    window.removeEventListener("pageshow", restore);
  };
}
