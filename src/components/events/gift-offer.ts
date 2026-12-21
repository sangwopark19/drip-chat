import { withNext } from "@/components/auth/safe-next";
import { couponAuthHref, couponHref } from "@/components/store/coupon-link";
import { eventPhase, visibleActions, type EventAction, type SiteEvent } from "@/lib/events";

export const GIFT_CODE = "AREUNXMAS";

/** 관리자 저장본의 버튼·기간을 따른다. 다른 행사나 교체·마감한 쿠폰에는 전용 안내를 붙이지 않는다. */
export function christmasCoupon(event: SiteEvent, now: Date) {
  if (event.slug !== "christmas-gift" || eventPhase(event, now) !== "open") return undefined;
  return visibleActions(event, now).find((a) => a.href === couponHref(GIFT_CODE) || a.href === `/store?tab=rewards&coupon=${GIFT_CODE}`);
}

export function giftOffer(action: EventAction, { signedIn, needsVerify, signupBonus }: {
  signedIn: boolean;
  needsVerify: boolean;
  signupBonus: boolean;
}) {
  const store = couponHref(GIFT_CODE);
  return {
    actionHref: action.href,
    href: signedIn ? store : couponAuthHref(GIFT_CODE),
    loginHref: signedIn ? undefined : withNext("/login", store),
    label: !signedIn ? "가입하고 충전 2배 쿠폰 등록하기" : needsVerify ? "이메일 인증하고 쿠폰 등록하기" : "충전 2배 쿠폰 등록하러 가기",
    signupBonus: !signedIn && signupBonus,
    needsVerify,
  };
}
