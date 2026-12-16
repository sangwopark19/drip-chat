import { isInAppBrowser, verifyAuthorization } from "./auth-entry";

type KakaoSettings = { redirectUri: string; state: string; throughTalk: boolean };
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
  return { ...verifyAuthorization("kakao", url, origin), throughTalk: true };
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

/** SDK 실행 전까지만 웹으로 자동 전환한다. 호출 후 재시도에는 새 요청이 필요하다. */
export async function prepareKakaoTalk(settings: KakaoSettings, userAgent: string) {
  const key = process.env.NEXT_PUBLIC_KAKAO_JAVASCRIPT_KEY?.trim();
  if (!key || !/Android|iPhone|iPad|iPod/i.test(userAgent) || isInAppBrowser(userAgent)) return;
  try {
    const sdk = await loadKakao();
    if (sdk && !sdk.isInitialized()) sdk.init(key);
    if (sdk?.Auth.getAppKey() === key) return () => sdk.Auth.authorize(settings);
  } catch {
    // SDK 로드·초기화 실패 시 웹 인가로 계속한다.
  }
}
