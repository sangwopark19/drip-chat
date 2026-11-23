import { completeIdentityVerification } from "@/lib/identity/verify";
import { getCurrentUser } from "@/lib/session";

/**
 * 본인확인 업체가 결과를 돌려보내는 주소(GET, 요청마다 다르다). 결과를 반영하고 시작한 화면으로 돌려보낸다(?verify=결과).
 * 업체 창에서 이 사이트로 넘어오는 최상위 이동이라 로그인 쿠키(SameSite=Lax)가 함께 온다.
 */
export async function GET(req: Request, ctx: RouteContext<"/api/identity/callback/[provider]/[request]">) {
  const { provider, request } = await ctx.params;
  const url = new URL(req.url);
  const current = await getCurrentUser();
  const { result, returnTo } = await completeIdentityVerification(provider, request, url.searchParams, current?.id ?? null);

  // 로그인이 풀렸으면(다른 주소에서 시작했거나 세션 만료) 로그인한 뒤 이 주소로 다시 와서 결과를 반영한다.
  // 업체 결과는 요청 유효 시간(10분) 안에 한 번만 받을 수 있어, 여기서 버리면 유료 인증이 사라진다.
  const target =
    result === "login" ? new URL(`/login?next=${encodeURIComponent(`${url.pathname}${url.search}`)}`, req.url) : new URL(returnTo, req.url);
  if (result !== "login") target.searchParams.set("verify", result);
  return Response.redirect(target, 303);
}
