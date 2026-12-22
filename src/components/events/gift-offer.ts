import { couponHref, GIFT_CODE } from "@/components/store/coupon-link";
import { eventPhase, visibleActions, type SiteEvent } from "@/lib/events";

export { GIFT_CODE };

/** 관리자 저장본의 버튼·기간을 따른다. 다른 행사나 교체·마감한 쿠폰에는 전용 안내를 붙이지 않는다. */
export function christmasCoupon(event: SiteEvent, now: Date) {
  if (event.slug !== "christmas-gift" || eventPhase(event, now) !== "open") return undefined;
  return visibleActions(event, now).find((a) => a.href === couponHref(GIFT_CODE) || a.href === `/store?tab=rewards&coupon=${GIFT_CODE}`);
}
