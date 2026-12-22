import { chargeQuote, repliesLeft, type ChargeProduct, type GiftTerms } from "@/lib/charge-quote";
import { POINT_NAME } from "@/lib/config";
import { formatDateTime } from "./format";

export type CouponState = "registered" | "eligible" | "verify";

const n = (value: number) => value.toLocaleString("ko-KR");

/** 미등록 쿠폰은 비교용으로만 쓰고 실제 상품의 총액이나 동의 조건에 합치지 않는다. */
export function couponPreview(
  gift: GiftTerms, state: CouponState, product: ChargeProduct, balance: number, fixed: number,
) {
  const { total, present } = chargeQuote(product, gift, 0);
  if (!present) return null;
  const count = repliesLeft(balance + total, fixed);
  const until = gift.endsAt && formatDateTime(new Date(gift.endsAt.getTime() - 1));
  const amount = count === null ? `${n(total)}${POINT_NAME}` : `기본 약 ${n(count)}회`;
  return {
    state,
    expires: gift.endsAt?.getTime(),
    until,
    headline: state === "registered"
      ? `쿠폰 적용 중 · ${n(product.price)}원에 ${amount}`
      : `쿠폰 등록 시 ${n(product.price)}원에 ${amount}`,
    detail: `${gift.title} · 충전 ${n(product.amount)} + 선물 ${n(present)}${POINT_NAME}`,
    terms: [
      "계정당 한 번, 등록 후 첫 충전",
      gift.maxBonus !== null && `최대 ${n(gift.maxBonus)}${POINT_NAME}`,
      `선물 ${gift.bonusDays}일`,
      "상품 보너스와 스텝업 대신 적용",
    ].filter(Boolean).join(" · "),
  };
}

export type CouponPreview = NonNullable<ReturnType<typeof couponPreview>>;
