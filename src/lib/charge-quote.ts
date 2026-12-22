import { BONUS_TOTAL_CAP, FREE_DAILY_LIMIT, type CHARGE_PRODUCTS } from "@/lib/config";
import type { ChargeGift } from "@/lib/coupon-gifts";

export type ChargeProduct = (typeof CHARGE_PRODUCTS)[number];
export type GiftTerms = Omit<ChargeGift, "code">;

/** 결제 서버와 화면이 같은 상한을 적용한다. */
export function chargeGiftAmount(gift: Pick<GiftTerms, "maxBonus">, amount: number) {
  return Math.max(0, Math.min(amount, gift.maxBonus ?? amount));
}

export function stepUpAmount(price: number, productBonus: number, rate: number) {
  const cap = Math.max(0, Math.floor(price * BONUS_TOTAL_CAP) - productBonus);
  return Math.min(Math.floor((price * rate) / 100), cap);
}

/** 첫 충전 혜택처럼 상품이 정해진 혜택은 다른 상품에 붙지 않는다. */
export function giftFits(gift: Pick<GiftTerms, "products">, productId: string) {
  return !gift.products || gift.products.includes(productId);
}

export function chargeQuote(product: ChargeProduct, gift: GiftTerms | null, rate: number) {
  const present = gift && giftFits(gift, product.id) ? chargeGiftAmount(gift, product.amount) : 0;
  const step = present ? 0 : stepUpAmount(product.price, product.bonus, rate);
  const bonus = present || product.bonus + step;
  return { present, step, bonus, total: product.amount + bonus };
}

/** fixed는 메시지 1회 차감액 전부(messageCost의 total). 장면 이미지·음성은 따로 산다. */
export function repliesLeft(spendable: number, fixed: number) {
  return fixed > 0 ? Math.max(0, Math.floor(spendable / fixed)) : null;
}

type FreeReplyWallet = { freeReply: { modelId: string; left: number; ready: boolean } | null };

/** 지금 이 모델로 보내면 기본 차감 없이 받을 수 있는 출석 무료 답변 수 */
export function freeRepliesFor(wallet: FreeReplyWallet, modelId: string) {
  return wallet.freeReply?.ready && wallet.freeReply.modelId === modelId ? wallet.freeReply.left : 0;
}

export function replyCountLabel(spendable: number, fixed: number, modelCost: number, freeUsed: number) {
  const left = repliesLeft(spendable, fixed);
  if (left !== null) return `약 ${left.toLocaleString("ko-KR")}회`;
  if (modelCost === 0) return `오늘 무료 ${Math.max(0, FREE_DAILY_LIMIT - freeUsed)}회`;
  return "이용권 적용";
}
