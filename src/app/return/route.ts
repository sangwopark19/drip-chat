export function GET(request: Request) {
  if (request.headers.get("host") !== "m.areun.ai") return new Response(null, { status: 404 });
  return new Response("아른 앱으로 돌아가 로그인을 다시 시도해 주세요.", {
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", "Referrer-Policy": "no-referrer",
      "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'" },
  });
}
