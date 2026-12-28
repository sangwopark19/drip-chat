export const TIKTOK_APP = /TikTok|musical_ly|\btrill[\/_]/i;

/**
 * 틱톡·카카오톡 같은 앱 안에서 열린 화면인지. 광고 매개변수나 유입 출처로 판단하지 않는다.
 * iPhone 홈 화면에서 연 아른도 UA에 Safari/가 없어 true가 된다. 구분이 필요하면 lib/web-app.ts의 isWebApp을 함께 본다.
 */
export function isInAppBrowser(userAgent: string | null) {
  if (!userAgent) return false;
  if (TIKTOK_APP.test(userAgent) || /BytedanceWebview|Pangle|Pangolin|Twitter(?:Android| for |\/)|\bX(?:Android| for |\/\d)/i.test(userAgent)) return true;
  if (/KAKAOTALK|Instagram|\bYouTube\/|FBAN|FBAV|NAVER\(inapp|DaumApps|\bLine\//i.test(userAgent)) return true;
  if (/;\s*wv\b|\bWebView\b/i.test(userAgent)) return true;
  return /iPhone|iPad|iPod/.test(userAgent) && /AppleWebKit/.test(userAgent)
    && !/Safari\/|CriOS\/|FxiOS\/|EdgiOS\/|OPiOS\//.test(userAgent);
}
