import { paidPointValidity } from "@/components/legal/policies/paid-validity";
import { listEnabledModels } from "@/lib/ai/models";
import { sceneEditModels } from "@/lib/chat/scene-image";
import { CHARGE_PRODUCTS, POINT_NAME } from "@/lib/config";
import { chargeGiftAmount, pendingChargeGift } from "@/lib/coupon-gifts";
import { imageTierPrices } from "@/lib/images";
import { withJosa } from "@/lib/josa";
import { firstPayTestMode, paymentProviderFor } from "@/lib/payments";
import { getAutoRecharge, getBillingCardSummary } from "@/lib/queries/wallet";
import { TOSS_CHARGE_LIMIT } from "@/lib/toss-review";
import { getCurrentUser } from "@/lib/session";
import { kstDay } from "@/lib/points";
import { getSetting } from "@/lib/settings";
import { AutoRechargeForm } from "./auto-recharge-form";
import { ChargeGiftBanner } from "./charge-gift";
import { CostGuide } from "./cost-guide";
import { won } from "./format";
import { PaidValidity } from "./paid-validity";
import { PaymentNotice } from "./payment-notice";
import { ProviderBanner } from "./provider-banner";
import { PurchaseButton } from "./purchase-dialog";
import { StoreSection } from "./section";

export async function ChargeTab({ userId }: { userId: string }) {
  const viewer = await getCurrentUser();
  const provider = paymentProviderFor(viewer);
  const [autoRecharge, card, models, imagePrices, editModels, editCost, gift] = await Promise.all([
    getAutoRecharge(userId),
    provider === "firstpay" ? getBillingCardSummary(userId) : null,
    listEnabledModels(),
    imageTierPrices(),
    sceneEditModels(),
    getSetting("chatImageEditCost"),
    pendingChargeGift(userId),
  ]);
  // 약관 시행일 전에 충전하면 시행일부터 유효기간을 세므로(부칙), 지금 충전하는 분의 유효기간을 날짜에 맞게 보여 준다.
  const validity = paidPointValidity(kstDay());
  const products = CHARGE_PRODUCTS.filter((p) => provider !== "toss" || p.price < TOSS_CHARGE_LIMIT);
  const best = products.reduce((a, b) => (b.bonus / b.amount > a.bonus / a.amount ? b : a));

  return (
    <div className="flex flex-col gap-3">
      <ProviderBanner provider={provider} test={firstPayTestMode()} />
      {provider === "toss" && <p className="text-xs text-muted-foreground">하루 충전 한도는 한국 시간 기준 5만 원 미만이에요. 자동 충전은 지원하지 않아요.</p>}
      {gift && <ChargeGiftBanner gift={gift} />}

      <div className="grid grid-cols-[auto_auto] items-start justify-between gap-x-2 border-y">
        <CostGuide models={models} imagePrices={imagePrices} sceneEditCost={editModels.length ? editCost : null} />
        {provider !== "toss" && (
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
          <p className="text-[13px] leading-relaxed text-muted-foreground">
            1{POINT_NAME}은 약 1원이에요. 충전한 {POINT_NAME}은 {validity.long} 쓸 수 있고(요청하면 연장), 충전 보너스는 유효기간이 없어요.
          </p>
        </div>
        <ul className="flex flex-col divide-y border-y">
          {products.map((p) => {
            // 충전 2배 쿠폰을 등록했으면 상품 보너스 대신 선물을 보여 준다(lib/coupon-gifts.ts).
            const present = gift ? chargeGiftAmount(gift, p.amount) : 0;
            const isBest = !gift && p.id === best.id && p.bonus > 0;
            const rate = Math.round((p.bonus / p.amount) * 100);
            return (
              <li
                key={p.id}
                className="flex items-center gap-3 py-3 tabular-nums"
              >
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  {isBest && (
                    <span className="bg-brand mb-1 self-start rounded px-1.5 py-0.5 text-xs font-bold leading-none text-white">최고 혜택</span>
                  )}
                  <p className="flex flex-wrap items-baseline gap-0.5">
                    <span className="text-xl font-bold tracking-tight tabular-nums lg:text-[22px]">
                      {(p.amount + (gift ? present : p.bonus)).toLocaleString()}
                    </span>
                    <span className="text-sm font-medium">{POINT_NAME}</span>
                  </p>
                  {gift ? (
                    <p className="text-xs tabular-nums text-muted-foreground">
                      {p.amount.toLocaleString()} + <span className="font-semibold text-primary">선물 {present.toLocaleString()}</span>
                    </p>
                  ) : (
                    <p className="text-xs text-muted-foreground tabular-nums">
                      {p.amount.toLocaleString()} + 보너스 {p.bonus.toLocaleString()}
                      {p.bonus > 0 && ` (${rate}%)`}
                    </p>
                  )}
                </div>
                <PurchaseButton
                  provider={provider}
                  emphasis={isBest}
                  className="min-w-[6.5rem] shrink-0"
                  item={{
                    kind: "charge",
                    productId: p.id,
                    title: gift
                      ? `${POINT_NAME} ${p.amount.toLocaleString()} + 선물 ${present.toLocaleString()}`
                      : `${POINT_NAME} ${p.amount.toLocaleString()}${p.bonus ? ` + 보너스 ${p.bonus.toLocaleString()}` : ""}`,
                    price: p.price,
                    details: [
                      `충전 ${POINT_NAME} ${p.amount.toLocaleString()}개가 바로 들어와요. (유효기간: ${validity.short}, 요청하면 연장)`,
                      ...(gift
                        ? [
                            `${withJosa(gift.title, "로")} 보너스 ${POINT_NAME} ${present.toLocaleString()}개를 더 드려요. (받은 날부터 ${gift.bonusDays}일, 환불 불가)`,
                            "이 충전에는 상품 보너스가 붙지 않아요. 결제를 모두 환불하면 남은 선물도 사라져요.",
                          ]
                        : p.bonus > 0
                          ? [`보너스 ${POINT_NAME} ${p.bonus.toLocaleString()}개를 함께 드려요. (유효기간 없음, 환불 불가)`]
                          : []),
                      "결제 후 7일 안에, 사용하지 않은 충전분만 청약철회할 수 있어요.",
                    ],
                  }}
                >
                  {won(p.price)}
                </PurchaseButton>
              </li>
            );
          })}
        </ul>
        <PaymentNotice />
      </section>

      <PaidValidity userId={userId} />

      {provider !== "toss" && (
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
