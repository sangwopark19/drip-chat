import { toNextJsHandler } from "better-auth/next-js";
import { auth } from "@/lib/auth";
import { callbackOutcome } from "@/lib/social-callback";

const routes = toNextJsHandler(auth);

async function handle(request: Request) {
  const response = await (request.method === "POST" ? routes.POST : routes.GET)(request);
  // 운영 진단용이다. 방문자와 연결하지 않으며 인가 주소, 쿠키, 오류 원문은 남기지 않는다.
  if (new URL(request.url).pathname.startsWith("/api/auth/callback/")) {
    const outcome = callbackOutcome(request, response);
    if (outcome) console.info("[social-callback]", outcome.provider, outcome.outcome);
  }
  return response;
}

export { handle as GET, handle as POST };
