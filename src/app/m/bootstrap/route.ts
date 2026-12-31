import { webViewDocument } from "@/lib/mobile/document";
import { serverConfig } from "@/lib/mobile/environment";

// 웹 레이아웃의 유입 분석, 전역 메뉴, 폰트와 서버 액션이 없는 WebView 전용 문서.
export async function GET(request: Request) {
  try {
    const config = await serverConfig(request.headers.get("host"));
    if (config.realm === "prod" && !/^[1-9]\d{0,8}$/.test(request.headers.get("x-app-build") ?? "")) throw Error("build");
  } catch {
    return new Response(null, { status: 404 });
  }
  const build = request.headers.get("x-app-build") ?? "1";
  return webViewDocument(build, request.headers.get("x-app-theme"));
}
