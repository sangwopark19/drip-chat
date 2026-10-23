import { completeIdentityVerification } from "@/lib/identity/verify";
import { getCurrentUser } from "@/lib/session";

/**
 * 본인확인 업체가 결과를 돌려보내는 주소(GET). 결과를 반영하고 시작한 화면으로 돌려보낸다(?verify=결과).
 * 업체 창에서 이 사이트로 넘어오는 최상위 이동이라 로그인 쿠키(SameSite=Lax)가 함께 온다.
 */
export async function GET(req: Request, ctx: RouteContext<"/api/identity/callback/[provider]">) {
  const { provider } = await ctx.params;
  const current = await getCurrentUser();
  const { result, returnTo } = await completeIdentityVerification(provider, new URL(req.url).searchParams, current?.id ?? null);

  const target =
    result === "login" ? new URL(`/login?next=${encodeURIComponent(returnTo)}`, req.url) : new URL(returnTo, req.url);
  if (result !== "login") target.searchParams.set("verify", result);
  return Response.redirect(target, 303);
}
