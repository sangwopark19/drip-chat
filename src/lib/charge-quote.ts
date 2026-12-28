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

type FreeWayWallet = FreeReplyWallet & { attendance: "done" | "verify" | "ready"; attendByChat: boolean };

/**
 * 잔액이 모자랄 때 결제 없이 이어갈 방법 하나. 화면은 이것을 충전 상품보다 먼저 권한다.
 * - use: 오늘 무료 답변으로 바로 이어간다. reset이면 길이·생각 추가 값을 낼 수 없어 기본 길이로 함께 바꾼다.
 * - attend / verify: 출석하거나 이메일을 인증하면 오늘 혜택이 열린다.
 * - tomorrow: 오늘 혜택을 다 썼다. 대화하면 출석이 되는 계정에 오늘 보상이 남았으면 null이다.
 * @param price 무료 답변 모델로 지금 보낼 때의 차감액 (이 방에서 고를 수 없는 모델이면 null)
 */
export function freeWay(
  wallet: FreeWayWallet, price: { total: number; length: number; thinking: number } | null, spendable: number,
): { kind: "use"; reset: boolean } | { kind: "attend" | "verify" | "tomorrow" } | null {
  if (wallet.attendance === "verify") return { kind: "verify" };
  if (price && wallet.freeReply?.ready && wallet.freeReply.left > 0) {
    if (price.total <= spendable) return { kind: "use", reset: false };
    if (price.total - price.length - price.thinking <= spendable) return { kind: "use", reset: true };
  }
  if (wallet.attendance === "done") return { kind: "tomorrow" };
  return wallet.attendByChat ? null : { kind: "attend" };
}

export function replyCountLabel(spendable: number, fixed: number, modelCost: number, freeUsed: number) {
  const left = repliesLeft(spendable, fixed);
  if (left !== null) return `약 ${left.toLocaleString("ko-KR")}회`;
  if (modelCost === 0) return `오늘 무료 ${Math.max(0, FREE_DAILY_LIMIT - freeUsed)}회`;
  return "이용권 적용";
}
