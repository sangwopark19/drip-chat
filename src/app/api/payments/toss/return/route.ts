import { confirmTossReturn } from "@/lib/toss-approval";

/*
 * 토스페이먼츠 결제창 successUrl. 인증이 끝난 결제를 여기서 바로 승인하고, 결제 키와 금액을 뺀 결과 화면 주소로 보낸다.
 * 카카오톡·토스 앱을 거쳐 처음과 다른 브라우저로 돌아와도 승인되도록 로그인 없이 처리한다(이유는 confirmTossReturn).
 * 결과는 주문자가 로그인한 결과 화면에서만 보여 준다.
 */

// 승인(최대 60초)과 결과 조회(최대 10초)가 이어질 수 있다.
export const maxDuration = 90;

export async function GET(req: Request) {
  const params = new URL(req.url).searchParams;
  const orderId = params.get("orderId") ?? "";
  if (!/^ord_[A-Za-z0-9_-]{6,60}$/.test(orderId)) return Response.redirect(new URL("/store", req.url), 303);
  const amount = Number(params.get("amount"));
  try {
    await confirmTossReturn({ orderId, paymentKey: params.get("paymentKey") ?? "", amount: Number.isSafeInteger(amount) ? amount : -1 });
  } catch (err) {
    // 결과 화면이 주문 상태를 다시 읽어 확인 중·실패를 구분해 보여 준다.
    console.error("[toss:return]", orderId, err instanceof Error ? err.message.slice(0, 200) : "unknown");
  }
  const url = new URL("/store/payment/success", req.url);
  url.searchParams.set("orderId", orderId);
  return Response.redirect(url, 303);
}
