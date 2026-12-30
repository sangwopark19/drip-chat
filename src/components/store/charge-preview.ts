import { chargeQuote, repliesLeft, type ChargeProduct, type GiftTerms } from "@/lib/charge-quote";
import { CHARGE_PRODUCTS, POINT_NAME } from "@/lib/config";

/** registered: 받아 두고 아직 쓰지 않음, eligible: 바로 받을 수 있음, verify: 이메일 인증 뒤 받을 수 있음, guest: 가입한 뒤 받을 수 있음 */
export type CouponState = "registered" | "eligible" | "verify" | "guest";

const n = (value: number) => value.toLocaleString("ko-KR");
const crowns = (value: number) => `${n(value)}${POINT_NAME}`;
const kstDate = (date: Date) => date.toLocaleDateString("ko-KR", { timeZone: "Asia/Seoul", month: "long", day: "numeric" });
/** 화면에서는 어디서나 같은 이름으로 부른다. 쿠폰에 적은 제목은 이용 내역에 쓴다. */
export const giftTitle = (gift: Pick<GiftTerms, "title" | "theme">) => (gift.theme === "christmas" ? "크리스마스 2배 쿠폰" : gift.title);
/** 종료 시각은 그 시각 바로 전까지라, 화면에는 마지막으로 쓸 수 있는 날을 적는다. */
export const giftUntil = (gift: Pick<GiftTerms, "endsAt">) => gift.endsAt && `${kstDate(new Date(gift.endsAt.getTime() - 1))}까지`;

/** 결제하기 전에 펼치지 않아도 보이는 조건. 화면마다 다르게 적지 않는다. */
export function giftTerms(gift: GiftTerms) {
  return [
    gift.theme === "first" ? "계정당 첫 충전 한 번" : "계정당 한 번",
    gift.products && `${CHARGE_PRODUCTS.filter((p) => gift.products!.includes(p.id)).map((p) => `${n(p.price)}원`).join("·")} 상품`,
    giftUntil(gift),
    gift.maxBonus !== null && `최대 ${crowns(gift.maxBonus)} 추가`,
    `추가분은 받은 날부터 ${gift.bonusDays}일`,
    "상품 보너스 대신 적용",
  ].filter((term): term is string => !!term);
}

const count = (spendable: number, fixed: number) => {
  const left = repliesLeft(spendable, fixed);
  return left === null ? null : `약 ${n(left)}회`;
};

/** 받기 전에도 얼마가 되는지 한 상품으로 보여 준다. 받지 않은 쿠폰을 실제 상품의 총액이나 동의 조건에 합치지 않는다. */
export function couponPreview(gift: GiftTerms, state: CouponState, product: ChargeProduct, balance: number, fixed: number) {
  const { total, present } = chargeQuote(product, gift, 0);
  if (!present) return null;
  return {
    state, title: giftTitle(gift), theme: gift.theme, terms: giftTerms(gift), until: giftUntil(gift), expires: gift.endsAt?.getTime(),
    price: product.price, base: product.amount, total, present, count: count(balance + total, fixed),
  };
}

export type CouponPreview = NonNullable<ReturnType<typeof couponPreview>>;

/** 작은 상품에 한 번뿐인 쿠폰을 쓰려 할 때, 다른 상품에서 받을 수 있는 양과 견주는 배수 */
const SMALL_USE = 10;

/**
 * 결제 확인 창에서 고르는 두 가지. 첫 충전 혜택은 아껴 둘 이유가 없어 자동으로 적용한다(auto).
 * balance는 대화방처럼 지금 잔액까지 합쳐 횟수를 보여 줄 때만 넘긴다.
 */
export function giftChoice(product: ChargeProduct, gift: GiftTerms | null, rate: number, products: readonly ChargeProduct[], fixed: number, balance = 0) {
  if (!gift) return null;
  const use = chargeQuote(product, gift, 0);
  if (!use.present) return null;
  const keep = chargeQuote(product, null, rate);
  const until = giftUntil(gift);
  const best = products.reduce((top, p) => {
    const { present } = chargeQuote(p, gift, 0);
    return present > top.present ? { present, price: p.price } : top;
  }, { present: 0, price: 0 });
  const auto = gift.theme === "first";
  return {
    title: giftTitle(gift), theme: gift.theme, auto, base: product.amount, terms: giftTerms(gift),
    use: { total: use.total, extra: use.present, count: count(balance + use.total, fixed) },
    keep: { total: keep.total, extra: keep.bonus, count: count(balance + keep.total, fixed), until },
    warning: !auto && best.present >= use.present * SMALL_USE
      ? `한 번만 쓸 수 있는 쿠폰이에요. 지금 쓰면 ${crowns(use.present)}을 더 받고, ${n(best.price)}원 상품에 쓰면 ${crowns(best.present)}을 더 받아요.` : null,
    useNote: `결제를 모두 환불하면 남은 추가분은 사라지고 ${auto ? "이 혜택은 다시 받을 수 없어요" : "쿠폰은 돌아오지 않아요"}.`,
  };
}

export type GiftChoice = NonNullable<ReturnType<typeof giftChoice>>;
