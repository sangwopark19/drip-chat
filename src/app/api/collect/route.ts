import { collect } from "@/lib/analytics/collect";

/**
 * 방문 분석 수집 (lib/analytics/tracker.ts가 sendBeacon·fetch keepalive로 보낸다).
 * 같은 사이트에서만 받는다. 응답 본문은 쓰지 않으므로 상태 코드만 돌려준다.
 */
export async function POST(req: Request) {
  const origin = req.headers.get("origin");
  if (origin && origin !== new URL(req.url).origin) return new Response(null, { status: 403 });
  try {
    const result = await collect(req, await req.text());
    return new Response(null, { status: result.status });
  } catch (err) {
    console.error("[analytics] 수집 실패", err);
    return new Response(null, { status: 500 });
  }
}
