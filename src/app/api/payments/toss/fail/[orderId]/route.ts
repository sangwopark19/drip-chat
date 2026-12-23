/*
 * 토스페이먼츠 결제창 failUrl. 고객이 결제창을 닫으면 토스가 주문번호를 빼고 돌려보내서 주소 경로에 주문번호를 넣어 둔다.
 * 여기서는 아무것도 바꾸지 않는다. 주문을 닫는 일은 주문자가 로그인한 결과 화면(/store/payment/fail)이 한다.
 */
export async function GET(req: Request, ctx: RouteContext<"/api/payments/toss/fail/[orderId]">) {
  const { orderId } = await ctx.params;
  const params = new URL(req.url).searchParams;
  const url = new URL("/store/payment/fail", req.url);
  if (/^ord_[A-Za-z0-9_-]{6,60}$/.test(orderId)) url.searchParams.set("orderId", orderId);
  const code = params.get("code")?.slice(0, 64);
  const message = params.get("message")?.slice(0, 200);
  if (code) url.searchParams.set("code", code);
  if (message) url.searchParams.set("message", message);
  return Response.redirect(url, 303);
}
