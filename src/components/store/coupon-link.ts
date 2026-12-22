import { withNext } from "@/components/auth/safe-next";
import { registeredCampaign } from "@/lib/ad-home";

/** 크리스마스 충전 2배 쿠폰 코드와, 들어오면 바로 받는 이벤트 페이지 */
export const GIFT_CODE = "AREUNXMAS";
export const GIFT_EVENT = "/events/christmas-gift";
/** 이벤트 페이지에서 보낸 인증 메일이 돌아올 주소 */
export const GIFT_EVENT_VERIFIED = `${GIFT_EVENT}?verify=done`;

type QueryValue = string | string[] | undefined;

/** 중복·잘못된 값은 다른 쿠폰으로 잘라 쓰지 않는다. 등록 규칙은 redeemCoupon에서 다시 확인한다. */
export function couponCode(value: QueryValue) {
  return typeof value === "string" && /^[A-Za-z0-9_-]{3,32}$/.test(value) ? value.toUpperCase() : undefined;
}

export type CouponVerification = "done" | "TOKEN_EXPIRED" | "INVALID_TOKEN";

/** Better Auth는 인증에 실패하면 요청한 callbackURL에 error를 덧붙인다. 인증 여부는 세션에서 확인한다. */
export function couponVerification(verify: QueryValue, error: QueryValue): CouponVerification | undefined {
  if (verify !== "done") return undefined;
  if (error === undefined) return "done";
  return error === "TOKEN_EXPIRED" ? "TOKEN_EXPIRED" : "INVALID_TOKEN";
}

/** 메일에서 다른 브라우저로 열어도 돌아오도록 코드만 전달한다. 임의의 복귀 URL은 받지 않는다. */
export function couponHref(value: string, verification?: CouponVerification) {
  const code = couponCode(value);
  if (!code) return "/store?tab=rewards";
  const href = `/store?coupon=${code}`;
  if (!verification) return href;
  return `${href}&verify=done${verification === "done" ? "" : `&error=${verification}`}`;
}

/**
 * 인증 링크를 다시 열어 세션이 없다면 가입한 계정으로 로그인한다.
 * 쿠폰 주소의 쿼리에서는 등록한 유입 값만 가입 화면에 이어 붙인다. 복귀 경로(next)에는 넣지 않는다.
 */
export function couponAuthHref(code: string, verification?: CouponVerification, query: Record<string, QueryValue> = {}) {
  const href = withNext(verification ? "/login" : "/signup", couponHref(code, verification));
  const campaign = registeredCampaign(query);
  return campaign ? `${href}&${new URLSearchParams(campaign)}` : href;
}
