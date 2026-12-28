import { CHARGE_PRODUCTS } from "@/lib/config";
import { PAY_METHOD_LABEL, payChoices, pickMethod, type PayMenu, type PayMethod } from "@/lib/pay-methods";

/** 주문 때 쓰는 규칙 그대로 결제사와 한도를 표시한다. 49,999원 같은 한도 잔액 대신 고를 수 있는 상품을 안내한다. */
export function paymentOptions(
  menu: PayMenu | null, kind: "charge" | "pass", price: number, chosen: PayMethod | null, last: PayMethod | null,
) {
  const choices = menu ? payChoices(menu, kind, price) : [];
  const method = pickMethod(choices, chosen, last);
  const selected = choices.find((c) => c.method === method && !c.blocked);
  const blocked = choices.filter((c) => c.blocked);
  let limitNotice: string | null = null;
  if (menu && blocked.length) {
    const names = blocked.map((c) => PAY_METHOD_LABEL[c.method]).join("·");
    const max = Math.max(0, ...CHARGE_PRODUCTS.map((p) => p.price).filter((amount) => amount <= menu.tossLeft));
    const alternative = max ? `오늘은 ${max.toLocaleString("ko-KR")}원 이하 상품을 선택할 수 있어요.` : "오늘은 충전할 수 없어요.";
    const card = choices.some((c) => c.method === "card" && !c.blocked);
    const fallback = card ? ` ${price.toLocaleString("ko-KR")}원은 카드로 결제해 주세요.` : "";
    limitNotice = `${names} 충전은 하루 합계 5만 원 미만이에요. ${alternative}${fallback}`;
  }
  return {
    choices, method, gateway: selected?.gateway, limitNotice, unavailable: Boolean(menu && !selected),
    /** 고른 수단으로 결제하기 전에 성인 인증을 해야 하는지 */
    needsAdult: Boolean(selected?.needsAdult),
    /** 토스로 결제할 때만: 이미 마친 성인 인증이 끝나는 시각 */
    adultUntil: selected?.gateway === "toss" ? menu?.adultUntil ?? null : null,
  };
}
