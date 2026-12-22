import { completeFirstPayReturn, type FirstPayResult } from "@/lib/payments";

/*
 * 퍼스트페이 결제창 returnUrl. 인증이 끝나면 결제창이 이 주소로 결과를 폼 POST한다(application/x-www-form-urlencoded).
 * 교차 사이트 POST라 로그인 쿠키가 오지 않으므로 주문번호로 처리하고, 결과 화면(GET)으로 303 이동시켜 거기서 로그인 세션으로 보여 준다.
 */

// 승인(최대 30초)과 망취소(최대 30초, 간편결제는 원거래를 못 찾으면 한 번 더)가 이어질 수 있다.
export const maxDuration = 120;

const FIELDS = ["mxId", "mxIssueNo", "amount", "code", "message", "fdTid", "approvalUrl"] as const;

function resultUrl(req: Request, result: FirstPayResult) {
  // 다른 요청이 승인 중이면 실패로 보내지 않고 결과 화면에서 확인 중으로 보여 준다.
  const success = result.ok || result.code === "PROCESSING";
  const url = new URL(success ? "/store/payment/success" : "/store/payment/fail", req.url);
  if (result.orderId && /^ord_[A-Za-z0-9_-]{6,60}$/.test(result.orderId)) url.searchParams.set("orderId", result.orderId);
  if (!success) {
    // 인증 결과 원문은 URL·리퍼러로 옮기지 않는다. 주문자가 로그인한 결과 화면에서만 확인한다.
    url.searchParams.set("code", /^[A-Z0-9_]{1,64}$/.test(result.code) ? result.code : "AUTH_FAILED");
  }
  return url;
}

export async function POST(req: Request) {
  const form = await req.formData().catch(() => null);
  const field = (key: (typeof FIELDS)[number]) => {
    const value = form?.get(key);
    return typeof value === "string" ? value.trim().slice(0, 1024) : "";
  };
  const input = Object.fromEntries(FIELDS.map((key) => [key, field(key)])) as Record<(typeof FIELDS)[number], string>;

  let result: FirstPayResult;
  try {
    result = await completeFirstPayReturn(input);
  } catch (err) {
    console.error("[firstpay:return]", err instanceof Error ? err.name : "unknown");
    result = {
      ok: false,
      orderId: input.mxIssueNo || null,
      code: "SERVER_ERROR",
      message: "결제 결과를 처리하지 못했어요. 결제 내역을 확인하고, 금액이 빠져나갔다면 고객센터로 알려 주세요",
    };
  }
  return Response.redirect(resultUrl(req, result), 303);
}

/** 주소를 직접 열면 상점으로 보낸다 */
export function GET(req: Request) {
  return Response.redirect(new URL("/store", req.url), 303);
}
