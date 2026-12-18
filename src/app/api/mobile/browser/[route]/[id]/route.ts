import { db } from "@/db";
import { authOrigin, browserReturn, enterBrowser } from "@/lib/mobile/auth/browser";
import { serverConfig } from "@/lib/mobile/environment";

type Context = { params: Promise<{ route: string; id: string }> };
async function browser(request: Request, context: Context) {
  const reject = () =>
    new Response("인증을 마칠 수 없어요. 아른 앱에서 다시 시작해 주세요.", {
      status: 400,
      headers: {
        "cache-control": "no-store",
        "referrer-policy": "no-referrer",
        "content-type": "text/plain; charset=utf-8",
      },
    });
  try {
    const url = new URL(request.url);
    const { route, id } = await context.params;
    if (
      url.origin !== authOrigin ||
      request.headers.has("authorization") ||
      request.headers.has("next-action") ||
      url.pathname !== "/api/mobile/browser/" + route + "/" + id ||
      (await serverConfig(request.headers.get("host"))).realm !== "prod"
    )
      return reject();
    const result =
      route === "start"
        ? request.method === "GET" && !url.search
          ? await enterBrowser(db, id)
          : null
        : await browserReturn(db, request, route, id);
    return result ?? reject();
  } catch {
    return reject();
  }
}
export { browser as GET, browser as POST };
