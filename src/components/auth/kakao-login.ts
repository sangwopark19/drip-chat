import { KAKAO_LOGIN_SCOPE } from "@/lib/social-auth-shared";

type KakaoSettings = { redirectUri: string; state: string; scope: string; throughTalk: boolean };
type KakaoSdk = {
  init(key: string): void;
  isInitialized(): boolean;
  Auth: { getAppKey(): string; authorize(settings: KakaoSettings): Promise<unknown> | void };
};

declare global {
  interface Window { Kakao?: KakaoSdk }
}

// SDK도 Better Auth의 일회용 state와 콜백을 그대로 사용한다. 토큰 교환은 서버에서만 한다.
export function kakaoSettings(url: URL, origin: string): KakaoSettings {
  const state = url.searchParams.get("state");
  const redirectUri = url.searchParams.get("redirect_uri");
  const scope = url.searchParams.get("scope");
  if (url.origin !== "https://kauth.kakao.com" || url.pathname !== "/oauth/authorize" ||
      !state || redirectUri !== origin + "/api/auth/callback/kakao" || scope !== KAKAO_LOGIN_SCOPE) {
    throw new Error("카카오 로그인 요청을 확인하지 못했어요.");
  }
  return { redirectUri, state, scope, throughTalk: true };
}

// 카카오를 선택한 모바일에서만 불러온다. CDN 장애가 계정 로그인을 막지 않게 대기 시간을 제한한다.
function loadKakao(): Promise<KakaoSdk | undefined> {
  if (window.Kakao) return Promise.resolve(window.Kakao);
  return new Promise((resolve) => {
    const script = document.createElement("script");
    script.src = "https://t1.kakaocdn.net/kakao_js_sdk/2.8.5/kakao.min.js";
    script.integrity = "sha384-v6JKY3z4FUkWq21oZDHZe74YvuPk/WUrVLrDHTBojHXClOSa3iXy7sCXPY1jkFbj";
    script.crossOrigin = "anonymous";
    script.referrerPolicy = "no-referrer";
    const timeout = window.setTimeout(() => { script.remove(); resolve(undefined); }, 3000);
    script.onload = () => { window.clearTimeout(timeout); resolve(window.Kakao); };
    script.onerror = () => { window.clearTimeout(timeout); script.remove(); resolve(undefined); };
    document.head.appendChild(script);
  });
}

export async function startKakaoLogin(href: string) {
  const url = new URL(href);
  const settings = kakaoSettings(url, window.location.origin);
  const key = process.env.NEXT_PUBLIC_KAKAO_JAVASCRIPT_KEY?.trim();
  if (key && /Android|iPhone|iPad|iPod/i.test(navigator.userAgent)) {
    try {
      const sdk = await loadKakao();
      if (sdk && !sdk.isInitialized()) sdk.init(key);
      if (sdk?.Auth.getAppKey() === key) {
        // SDK는 취소·시간 초과도 직접 콜백으로 보낸다. 같은 state로 자동 재시도하지 않는다.
        sdk.Auth.authorize(settings)?.catch(() => {});
        return url.href;
      }
    } catch {
      // 초기화나 앱 실행 요청 자체가 실패한 경우 아래의 웹 인가 요청으로 이어간다.
    }
  }
  window.location.assign(url.href);
  return null;
}
