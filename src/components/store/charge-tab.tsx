import { paidPointValidity } from "@/components/legal/policies/paid-validity";
import { fail } from "@/lib/actions/result";
import { redeemCoupon } from "@/lib/actions/rewards";
import { chargeQuote, repliesLeft } from "@/lib/charge-quote";
import { sceneEditModels } from "@/lib/chat/scene-image";
import { CHARGE_PRODUCTS, POINT_NAME } from "@/lib/config";
import { pendingChargeGift, publicChargeGift, usableChargeGift } from "@/lib/coupon-gifts";
import { imageTierPrices } from "@/lib/images";
import { mailEnabled } from "@/lib/mail";
import { expectedStepUp, firstPayTestMode, paymentProviderFor, storeChargeRevision } from "@/lib/payments";
import { listChatModels } from "@/lib/queries/chats";
import { getAutoRecharge, getBillingCardSummary } from "@/lib/queries/wallet";
import { TOSS_CHARGE_LIMIT } from "@/lib/toss-review";
import { getCurrentUser } from "@/lib/session";
import { kstDay } from "@/lib/points";
import { stepUpRateFor } from "@/lib/rewards-config";
import { getSetting, rewardSettings } from "@/lib/settings";
import { AutoRechargeForm } from "./auto-recharge-form";
import { StoreProducts } from "./room-store";
import { StoreFeedback } from "./charge-feedback";
import { StoreChargeOffer, StoreCouponOffer } from "./charge-offer";
import { couponPreview, giftChoice } from "./charge-preview";
import { CostGuide } from "./cost-guide";
import { won } from "./format";
import { GiftAmount } from "./gift-ticket";
import { GuestPurchaseLink } from "./guest-store";
import { PaidValidity } from "./paid-validity";
import { PaymentNotice } from "./payment-notice";
import { ProviderBanner } from "./provider-banner";
import { PurchaseButton } from "./purchase-dialog";
import { StoreSection } from "./section";

/** userId가 없으면 비회원이다. 상품과 가격만 보이고 결제 버튼은 로그인으로 이어진다. */
export async function ChargeTab({ userId }: { userId: string | null }) {
  const viewer = await getCurrentUser();
  const provider = paymentProviderFor(viewer);
  const now = new Date();
  const [autoRecharge, card, models, imagePrices, editModels, editCost, gift, campaign, stepRate] = await Promise.all([
    userId ? getAutoRecharge(userId) : null,
    userId && provider === "firstpay" ? getBillingCardSummary(userId) : null,
    listChatModels(viewer?.clubTier),
    imageTierPrices(),
    sceneEditModels(),
    getSetting("chatImageEditCost"),
    userId ? usableChargeGift(userId, now) : null,
    provider !== "none" ? publicChargeGift(now, userId ?? undefined) : null,
    userId ? expectedStepUp(userId, provider) : rewardSettings().then((r) => stepUpRateFor(1, r.stepUpRates)),
  ]);
  // 약관 시행일 전에 충전하면 시행일부터 유효기간을 세므로(부칙), 지금 충전하는 분의 유효기간을 날짜에 맞게 보여 준다.
  const day = kstDay(now);
  const validity = paidPointValidity(day);
  const products = CHARGE_PRODUCTS.filter((p) => provider !== "toss" || p.price < TOSS_CHARGE_LIMIT);
  const minimum = products.reduce((a, b) => (a.price < b.price ? a : b));
  const model = models.find(m => m.isDefault && m.cost > 0) ?? models.find(m => m.cost > 0);
  const displayGift = gift ?? campaign;
  const state = !userId ? "guest" : gift ? "registered" : mailEnabled() && !viewer?.emailVerified ? "verify" : "eligible";
  // 예시는 1만 원 상품으로 보인다. 첫 충전 혜택처럼 상품이 정해진 혜택은 쓸 수 있는 가장 큰 상품으로 보인다.
  const example = products.find((p) => p.price === 10_000 && !displayGift?.products)
    ?? products.findLast((p) => displayGift?.products?.includes(p.id)) ?? minimum;
  const preview = displayGift && provider !== "none"
    ? couponPreview(displayGift, state, example, 0, model?.cost ?? 0) : null;
  const test = provider === "mock" || provider === "toss" || (provider === "firstpay" && firstPayTestMode());

  // 다른 탭에서 계정이나 선물이 달라졌을 때 이전 화면의 버튼으로 받지 않는다.
  async function registerStoreGift() {
    "use server";
    const current = await getCurrentUser();
    if (!current || current.id !== userId || paymentProviderFor(current) === "none") {
      return fail("로그인한 계정을 다시 확인해 주세요.");
    }
    const now = new Date();
    const [available, pending] = await Promise.all([publicChargeGift(now, current.id), pendingChargeGift(current.id, now)]);
    if (!available || pending) return fail("이미 받았거나 지금은 받을 수 없는 쿠폰이에요.");
    return redeemCoupon(available.code);
  }

  return (
    <div className="flex flex-col gap-3">
      <ProviderBanner provider={provider} test={firstPayTestMode()} />
      {provider === "toss" && <p className="text-xs text-muted-foreground">하루 충전 한도는 한국 시간 기준 5만 원 미만이에요. 자동 충전은 지원하지 않아요.</p>}

      <div className="grid grid-cols-[auto_auto] items-start justify-between gap-x-2 border-y">
        <CostGuide models={models} imagePrices={imagePrices} sceneEditCost={editModels.length ? editCost : null} />
        {userId && provider !== "toss" && (
          <a href="#auto-recharge" className="inline-flex min-h-11 flex-wrap items-center justify-end gap-1 text-sm font-medium hover:text-primary">
            자동 충전
            <span className="text-primary">{autoRecharge?.enabled ? "사용 중" : "꺼짐"} ↓</span>
          </a>
        )}
      </div>

      {/* 상품은 한 줄에 하나: 왼쪽에 받는 크라운 총량(충전 + 보너스), 오른쪽에 결제 금액 버튼. 누르면 결제 확인 창이 뜬다. */}
      <section aria-labelledby="charge-title" className="flex flex-col gap-3">
        <div className="flex flex-col gap-1">
          <h2 id="charge-title" className="text-lg font-bold tracking-tight lg:text-xl">
            {POINT_NAME} 단건 충전
          </h2>
        </div>
        <StoreProducts notice={<PaymentNotice />}>
          <p className="text-[13px] leading-relaxed text-muted-foreground">
            {model && <>{model.name} 기본 길이 1회 {model.cost}{POINT_NAME}, 잔액 0 기준이에요. 모델과 답변 길이에 따라 1회 값이 달라져요. </>}
            {userId ? "금액을 누르면 결제 전 확인창이 열려요." : "로그인하면 충전할 수 있어요."}
          </p>
          <StoreChargeOffer preview={preview} test={test} registerAction={registerStoreGift}>
            <ul className="flex flex-col divide-y border-y">
              {products.map((p) => {
                // 받지 않은 쿠폰은 위의 안내로만 남긴다. 지급 계산은 대화방과 같다.
                const choice = giftChoice(p, gift, stepRate, products, model?.cost ?? 0);
                const { total, bonus, step } = chargeQuote(p, null, stepRate);
                const count = model && repliesLeft(total, model.cost);
                const extra = `보너스 ${bonus.toLocaleString()}${step ? ` (예상 스텝업 ${step.toLocaleString()} 포함)` : ""}`;
                return (
                  <li
                    key={p.id}
                    className="flex items-center gap-3 py-3 tabular-nums"
                  >
                    {choice ? (
                      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                        <GiftAmount base={choice.base} total={choice.use.total} extra={choice.use.extra} count={choice.use.count} when={choice.auto ? undefined : "쿠폰 쓰면"}
                          className={choice.theme === "christmas" ? "text-[#8f1730] dark:text-[#ffb3bf]" : "text-primary"} />
                        <p className="text-xs break-keep text-muted-foreground">
                          {choice.auto ? "첫 충전에 자동으로 적용돼요" : `아껴두면 ${choice.keep.total.toLocaleString()}${POINT_NAME}${choice.keep.count ? ` · ${choice.keep.count}` : ""}`}
                        </p>
                      </div>
                    ) : (
                      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                        <p className="flex flex-wrap items-baseline gap-0.5">
                          <span className="text-xl font-bold tracking-tight tabular-nums lg:text-[22px]">
                            {total.toLocaleString()}
                          </span>
                          <span className="text-sm font-medium">{POINT_NAME}</span>
                        </p>
                        {count != null && <p className="text-[13px] font-medium text-primary">기본 약 {count.toLocaleString()}회</p>}
                        {bonus > 0 && (
                          <p className="break-keep text-xs text-muted-foreground">{p.amount.toLocaleString()} + {extra}</p>
                        )}
                      </div>
                    )}
                    {!userId ? (
                      <GuestPurchaseLink tab="charge" emphasis={p.id === minimum.id} className="min-w-[6.5rem] shrink-0">{won(p.price)} 충전</GuestPurchaseLink>
                    ) : <PurchaseButton
                      provider={provider}
                      storeTest={test}
                      storeRevision={storeChargeRevision(userId, provider, p, gift, stepRate, day)}
                      emphasis={p.id === minimum.id}
                      className="min-w-[6.5rem] shrink-0"
                      gift={choice}
                      notice={!gift && preview && <StoreCouponOffer inDialog preview={preview} test={test} registerAction={registerStoreGift} />}
                      item={{
                        kind: "charge",
                        productId: p.id,
                        // 쿠폰을 쓸지에 따라 받는 양이 달라지면 확인 창의 선택 카드가 양을 보여 준다.
                        title: `${POINT_NAME} ${p.amount.toLocaleString()}${!choice && bonus ? ` + ${extra}` : ""}`,
                        price: p.price,
                        details: [
                          `충전 ${POINT_NAME} ${p.amount.toLocaleString()}개가 바로 들어와요. (유효기간: ${validity.short}, 요청하면 연장)`,
                          ...(choice?.use.count && model ? [`대화 횟수는 ${model.name} 기본 1회 ${model.cost}${POINT_NAME}으로 계산했어요.`] : []),
                          ...(choice && test ? ["테스트 결제에서도 한 번뿐인 2배 혜택은 실제로 쓰여요."] : []),
                          ...(!choice && bonus > 0 ? [`${extra} · 유효기간 없음, 환불 불가`] : []),
                          ...(step && !choice?.auto ? ["스텝업 보너스는 결제 시점에 다시 계산해요."] : []),
                          "결제 후 7일 안에, 사용하지 않은 충전분만 청약철회할 수 있어요.",
                        ],
                      }}
                    >
                      {won(p.price)} 충전
                    </PurchaseButton>}
                  </li>
                );
              })}
            </ul>
          </StoreChargeOffer>
        </StoreProducts>
        {userId && provider !== "none" && <StoreFeedback test={test} />}
        <p className="break-keep text-xs leading-relaxed text-muted-foreground">
          1{POINT_NAME}은 약 1원이에요. 충전한 {POINT_NAME}은 {validity.long} 쓸 수 있고(요청하면 연장), 상품 보너스는 유효기간이 없어요.
        </p>
        <PaymentNotice />
      </section>

      {userId && <PaidValidity userId={userId} />}

      {userId && provider !== "toss" && (
        <StoreSection
          id="auto-recharge"
          title="자동 충전"
          description={`잔액이 기준보다 적어지면 고른 상품을 자동으로 충전해요. 대화 중에 ${POINT_NAME}이 떨어져 흐름이 끊기지 않아요.`}
        >
          <AutoRechargeForm
            // 카드 삭제(자동 충전도 꺼짐)·등록처럼 서버 값이 바뀌면 입력 상태를 서버 값으로 다시 시작한다.
            key={[card?.registeredAt.getTime() ?? "none", autoRecharge?.enabled, autoRecharge?.threshold, autoRecharge?.productId].join(":")}
            provider={provider}
            card={card}
            initial={
              autoRecharge
                ? {
                    enabled: autoRecharge.enabled,
                    threshold: autoRecharge.threshold,
                    productId: autoRecharge.productId,
                    failCount: autoRecharge.failCount,
                    lastChargedAt: autoRecharge.lastChargedAt,
                  }
                : null
            }
          />
        </StoreSection>
      )}
    </div>
  );
}
