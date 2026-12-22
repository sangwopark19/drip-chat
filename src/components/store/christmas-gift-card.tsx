import { CHARGE_PRODUCTS, SIGNUP_BONUS } from "@/lib/config";
import type { ChristmasGift } from "@/lib/coupon-gifts";
import { listChatModels } from "@/lib/queries/chats";
import { couponPreview } from "./charge-preview";
import type { CouponVerification } from "./coupon-link";
import { GiftReceiver } from "./gift-receiver";

/** 크리스마스 쿠폰 카드. 이벤트 페이지와 상점 리워드 탭이 함께 쓴다. 여기서는 읽기만 하고, 받기는 화면에 나타난 뒤 GiftReceiver가 한다. */
export async function ChristmasGiftCard({ offer, place, auto, email, verification, chargeHref, signupBonus }: {
  offer: ChristmasGift;
  place: "event" | "store";
  /** 들어오자마자 받을지. 리워드 탭을 그냥 연 경우에는 버튼으로 받는다. */
  auto: boolean;
  /** 인증 메일을 받을 주소(이메일 인증 전 계정) */
  email?: string;
  verification?: CouponVerification;
  chargeHref: string;
  signupBonus?: boolean;
}) {
  const models = offer.gift ? await listChatModels() : [];
  const model = models.find((m) => m.isDefault && m.cost > 0) ?? models.find((m) => m.cost > 0);
  const product = CHARGE_PRODUCTS.find((p) => p.price === 10_000)!;
  return (
    <GiftReceiver
      status={offer.status}
      preview={offer.gift && couponPreview(offer.gift, "eligible", product, 0, model?.cost ?? 0)}
      model={model?.name}
      place={place}
      auto={auto}
      email={email}
      verification={verification}
      chargeHref={chargeHref}
      signupBonus={signupBonus ? SIGNUP_BONUS : 0}
    />
  );
}
