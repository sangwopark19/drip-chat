import { payMenu } from "@/lib/pay-routing";
import { getCurrentUser } from "@/lib/session";

/** 결제 확인 창이 열릴 때 읽는 결제수단 목록. 오늘 남은 한도가 들어 있어 저장하지 않는다. */
export async function GET() {
  return Response.json(await payMenu(await getCurrentUser()), { headers: { "cache-control": "private, no-store" } });
}
