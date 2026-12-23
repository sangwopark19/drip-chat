import { payMenu } from "@/lib/pay-routing";
import { getCurrentUser } from "@/lib/session";

const headers = { "cache-control": "private, no-store" };

/** 결제 확인 창이 열릴 때 읽는 결제수단 목록. 오늘 남은 한도가 들어 있어 저장하지 않는다. */
export async function GET() {
  const current = await getCurrentUser();
  // 상점을 연 채 로그인이 풀린 경우. 빈 목록을 주면 "결제수단이 없어요"에서 막히므로 오류로 답한다.
  // 구매 창은 목록을 못 읽으면 카드로 진행하고, 주문 단계가 로그인 화면으로 보낸다.
  if (!current) return Response.json({ error: "로그인이 필요합니다", code: "UNAUTHORIZED" }, { status: 401, headers });
  return Response.json(await payMenu(current), { headers });
}
