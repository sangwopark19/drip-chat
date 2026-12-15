import { userAgentFromString } from "next/server";

/*
 * 접속 기기·브라우저 이름. Next 내장 UA 파서(ua-parser-js) 결과를 관리자 화면에서 읽기 쉬운 이름으로 바꾼다.
 * 국내 유입은 카카오톡·인스타그램·X 인앱 브라우저가 많아 따로 구분한다.
 */

/**
 * Next isBot이 모르는 수집기·미리보기·자동화 브라우저.
 * 구글의 Googlebot 외 수집기(GoogleOther 등)는 UA에 'bot'이 없다. GoogleOther는 페이지를 그려 /api/collect까지 보내
 * 사람 방문으로 쌓였다(2026-12-02 하루 약 63만 건, 66.249.74.x).
 */
const EXTRA_BOT =
  /bot\b|bot\/|crawler|spider|scrap|headless|lighthouse|pagespeed|phantomjs|selenium|puppeteer|playwright|vercel-screenshot|preview|Yeti|Daumoa|kakaotalk-scrap|Bytespider|ClaudeBot|PetalBot|AhrefsBot|SemrushBot|GoogleOther|Google-InspectionTool|Google-Safety|Google-Read-Aloud|Google-CloudVertexBot|FeedFetcher-Google|APIs-Google|curl\/|wget\/|python-requests|node-fetch|axios\//i;

export type ParsedAgent = { bot: boolean; device: "mobile" | "tablet" | "desktop"; browser: string; os: string };

const BROWSER_NAMES: Record<string, string> = {
  KAKAOTALK: "카카오톡 인앱",
  Instagram: "인스타그램 인앱",
  Facebook: "페이스북 인앱",
  Line: "라인 인앱",
  NAVER: "네이버 앱",
  Whale: "웨일",
  "Samsung Browser": "삼성 인터넷",
  "Mobile Safari": "Safari",
  "Mobile Chrome": "Chrome",
  "Mobile Firefox": "Firefox",
  "Chrome WebView": "안드로이드 웹뷰",
  Edge: "Edge",
};

export function parseUserAgent(ua: string | null | undefined): ParsedAgent {
  const raw = ua ?? "";
  if (!raw) return { bot: true, device: "desktop", browser: "", os: "" };
  const parsed = userAgentFromString(raw);
  const bot = parsed.isBot || EXTRA_BOT.test(raw);
  const type = parsed.device.type;
  const device = type === "mobile" || type === "wearable" ? "mobile" : type === "tablet" ? "tablet" : "desktop";

  let browser = parsed.browser.name ?? "";
  // X(트위터) 인앱은 파서가 WebKit으로만 읽는다.
  if (/Twitter for (iPhone|iPad|Android)|TwitterAndroid/i.test(raw)) browser = "X 인앱";
  else if (/\b(?:TikTok|musical_ly|trill)[\/_]/i.test(raw)) browser = "틱톡 인앱";
  else if (/NAVER\(inapp/i.test(raw)) browser = "네이버 앱";
  else if (/DaumApps/i.test(raw)) browser = "다음 앱";
  else if (browser === "WebKit" && /iPhone|iPad/.test(raw)) browser = "iOS 인앱";
  browser = BROWSER_NAMES[browser] ?? browser;

  const os = (parsed.os.name ?? "").replace("Mac OS", "macOS");
  return { bot, device, browser: browser.slice(0, 40), os: os.slice(0, 40) };
}
