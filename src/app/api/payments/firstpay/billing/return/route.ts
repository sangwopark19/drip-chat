import { completeBillingCardReturn, type BillingCardResult, type BillingCardReturn } from "@/lib/billing-cards";

/*
 * 퍼스트페이 카드 등록 창(정기결제 빌키) returnUrl. 등록이 끝나거나 취소되면 창이 이 주소로 결과를 폼 POST한다.
 * 교차 사이트 POST라 로그인 쿠키가 오지 않으므로 회원번호(custNo)로 처리하고, 결과 화면(GET)으로 303 이동시켜 거기서 로그인 세션으로 보여 준다.
 */

// 결제사에 이전 카드 빌키 삭제를 요청할 수 있다.
export const maxDuration = 60;

const FIELDS = ["code", "message", "mxId", "custNo", "billKey", "hashData", "issCd", "cardNo", "viewCardNo", "checkYn"] as const;

function resultUrl(req: Request, result: BillingCardResult) {
  const url = new URL("/store/card", req.url);
  url.searchParams.set("status", result.ok ? "ok" : "fail");
  if (!result.ok) {
    url.searchParams.set("code", result.code.slice(0, 64));
    url.searchParams.set("message", result.message.slice(0, 200));
  }
  return url;
}

export async function POST(req: Request) {
  const form = await req.formData().catch(() => null);
  const field = (key: (typeof FIELDS)[number]) => {
    const value = form?.get(key);
    return typeof value === "string" ? value.trim().slice(0, 256) : "";
  };
  const input = Object.fromEntries(FIELDS.map((key) => [key, field(key)])) as BillingCardReturn;

  let result: BillingCardResult;
  try {
    result = await completeBillingCardReturn(input);
  } catch (err) {
    console.error("[firstpay:billing-return]", err);
    result = { ok: false, code: "SERVER_ERROR", message: "카드 등록 결과를 처리하지 못했어요. 잠시 후 다시 등록해 주세요" };
  }
  return Response.redirect(resultUrl(req, result), 303);
}

/** 주소를 직접 열면 상점으로 보낸다 */
export function GET(req: Request) {
  return Response.redirect(new URL("/store", req.url), 303);
}
