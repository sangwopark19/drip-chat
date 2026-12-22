import { trackEvent } from "@/lib/analytics/track";
import { isInAppBrowser } from "@/lib/in-app-browser";

/*
 * 홈 화면에 추가한 아른(웹앱)과 설치 방법 판정.
 * - Android Chrome·삼성 인터넷은 beforeinstallprompt를 줄 때만 버튼으로 설치 창을 열 수 있다. 화면이 그려지기 전에 한 번만 오므로
 *   instrumentation-client.ts에서 받아 둔다.
 * - iPhone·iPad는 설치 창을 열 방법이 없어 '공유 → 홈 화면에 추가' 순서만 알려 준다.
 * - 앱 안 브라우저(틱톡·카카오톡 등)와 PC에서는 권하지 않는다.
 */

/** app/globals.css의 --background와 같은 값. 상태 표시줄과 시작 화면 색으로 쓴다 */
export const THEME_BACKGROUND = { light: "#fffcfa", dark: "#1a181c" };

export type InstallWay = "prompt" | "ios";
type InstallEvent = Event & { prompt: () => Promise<unknown> };

let installEvent: InstallEvent | null = null;
const listeners = new Set<() => void>();

function keep(event: InstallEvent | null) {
  installEvent = event;
  listeners.forEach((listener) => listener());
}

/** 홈 화면 아이콘으로 연 화면인지. navigator.standalone은 iPhone·iPad에만 있다 */
export function isWebApp() {
  return (navigator as { standalone?: boolean }).standalone === true || window.matchMedia("(display-mode: standalone)").matches;
}

/** 지금 화면에서 쓸 수 있는 설치 방법. 이미 설치해 열었거나 설치할 수 없으면 null */
export function installWay(): InstallWay | null {
  if (isWebApp()) return null;
  if (installEvent) return "prompt";
  const ua = navigator.userAgent;
  // iPad Safari는 Mac으로 표시되어 터치 지원으로 구분한다
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  return ios && !isInAppBrowser(ua) ? "ios" : null;
}

export function subscribeInstall(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** 브라우저의 설치 창을 연다. 받은 이벤트는 한 번만 쓸 수 있어, 취소하면 다음에 화면을 새로 열 때 다시 권할 수 있다 */
export async function openInstallPrompt() {
  const event = installEvent;
  if (!event) return;
  try {
    await event.prompt();
  } finally {
    if (installEvent === event) keep(null);
  }
}

export function startWebApp() {
  if (window.self !== window.top) return;
  if (isWebApp()) return trackEvent("webapp_open");
  if (!/Android/i.test(navigator.userAgent)) return;
  window.addEventListener("beforeinstallprompt", (event) => {
    // 처음 온 방문자에게 브라우저가 알아서 띄우는 설치 안내는 막고, 회원 화면의 버튼에서만 연다
    event.preventDefault();
    keep(event as InstallEvent);
  });
  window.addEventListener("appinstalled", () => {
    keep(null);
    trackEvent("webapp_installed");
  });
}
