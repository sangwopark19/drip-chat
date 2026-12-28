import { NextResponse, type NextRequest } from "next/server";

export function proxy(request: NextRequest) {
  const host = request.headers.get("host");
  const path = request.nextUrl.pathname;
  const local = host === "127.0.0.1:3817";
  const prod = host === "m.areun.ai";
  const mobile = /^\/(m|api\/(mobile|store))(\/|$)/.test(path);
  const reject = () => new NextResponse(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  if (!local && !prod) return mobile ? reject() : NextResponse.next();
  if (prod && (process.env.VERCEL_ENV !== "production" || request.headers.get("x-forwarded-proto") !== "https")) return reject();
  if (request.headers.has("next-action") || request.headers.has("rsc") || path.includes("%") || path.includes("//")) return reject();
  const get = request.method === "GET";
  if (prod && get && !request.nextUrl.search &&
      ["/.well-known/assetlinks.json", "/.well-known/apple-app-site-association"].includes(path)) return NextResponse.next();
  const appIcon = get && path === "/icons/app-192.png" && !request.nextUrl.search;
  if (process.env.MOBILE_PRELAUNCH_CONFIG) {
    if (!prod || process.env.MOBILE_CONFIG || request.nextUrl.search) return reject();
    // 공개 전 결제 알림은 서명과 시험 영역을 다시 확인하는 두 처리기만 허용한다.
    if (request.method === "POST" && ["/api/store/apple/v2", "/api/store/play/rtdn"].includes(path))
      return NextResponse.next();
    if (!appIcon && !path.startsWith("/api/mobile/v1/") && !(get && path.startsWith("/m/"))) return reject();
  } else if (!process.env.MOBILE_CONFIG || (local && process.env.NODE_ENV === "production")) return reject();
  if (prod && get && /^\/api\/mobile\/browser\/(callback\/(google|kakao)|nice\/[\w-]+)$/.test(path))
    return NextResponse.next();
  if (request.nextUrl.search) return reject();
  if (prod && request.method === "POST" &&
      ["/api/store/apple/v2", "/api/store/play/rtdn", "/api/mobile/browser/callback/apple"].includes(path)) return NextResponse.next();
  if (prod && get && (/^\/api\/mobile\/browser\/start\/[\w-]+$/.test(path) || path === "/return")) return NextResponse.next();
  if (prod && ["/api/mobile/v1/auth/simulate", "/api/mobile/v1/purchases/mock"].includes(path)) return reject();
  if (appIcon || path.startsWith("/api/mobile/v1/") || (get && /^\/m\/(bootstrap|shared\.(?:js|css)|(view|studio|media|community|attendance)\.js)$/.test(path)))
    return NextResponse.next();
  return reject();
}

/**
 * 모바일 전용 호스트와 모바일 경로에서만 실행한다. 웹 화면 요청까지 거치면 요청마다 서버 실행이 한 번씩 더 붙는다.
 * 여기서 빠진 요청은 위 함수가 그대로 통과시키던 것뿐이어야 한다(proxy.test.ts). 값은 빌드 때 읽으므로 상수로만 적는다.
 */
export const config = {
  matcher: [
    { source: "/(.*)", has: [{ type: "host", value: "m\\.areun\\.ai" }] },
    { source: "/(.*)", has: [{ type: "host", value: "127\\.0\\.0\\.1" }] },
    "/(m|api/mobile|api/store)",
    "/(m|api/mobile|api/store)/(.*)",
  ],
};
