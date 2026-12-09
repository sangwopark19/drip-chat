import { Gift } from "lucide-react";
import { DripMark } from "@/components/brand/logo";
import { paidPointValidity } from "@/components/legal/policies/paid-validity";
import { listEnabledModels } from "@/lib/ai/models";
import { sceneEditModels } from "@/lib/chat/scene-image";
import { CHARGE_PRODUCTS, POINT_NAME } from "@/lib/config";
import { imageTierPrices } from "@/lib/images";
import { firstPayTestMode, paymentProviderFor } from "@/lib/payments";
import { getAutoRecharge, getBillingCardSummary } from "@/lib/queries/wallet";
import { getCurrentUser } from "@/lib/session";
import { kstDay } from "@/lib/points";
import { getSetting } from "@/lib/settings";
import { cn } from "@/lib/utils";
import { AutoRechargeForm } from "./auto-recharge-form";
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
  const [autoRecharge, card, models, imagePrices, editModels, editCost] = await Promise.all([
    getAutoRecharge(userId),
    provider === "firstpay" ? getBillingCardSummary(userId) : null,
    listEnabledModels(),
    imageTierPrices(),
    sceneEditModels(),
    getSetting("chatImageEditCost"),
  ]);
  // 약관 시행일 전에 충전하면 시행일부터 유효기간을 세므로(부칙), 지금 충전하는 분의 유효기간을 날짜에 맞게 보여 준다.
  const validity = paidPointValidity(kstDay());
  const best = CHARGE_PRODUCTS.reduce((a, b) => (b.bonus / b.amount > a.bonus / a.amount ? b : a));

  return (
    <div className="flex flex-col gap-5">
      <ProviderBanner provider={provider} test={firstPayTestMode()} />

      <StoreSection title={`${POINT_NAME} 충전`} description={`1${POINT_NAME}은 약 1원이에요. 충전한 ${POINT_NAME}은 ${validity.long} 쓸 수 있고(요청하면 연장), 충전 보너스는 유효기간이 없어요.`}>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {CHARGE_PRODUCTS.map((p) => {
            const isBest = p.id === best.id && p.bonus > 0;
            const rate = Math.round((p.bonus / p.amount) * 100);
            return (
              <div
                key={p.id}
                className={cn(
                  "relative flex flex-col gap-3 rounded-2xl border border-border/70 bg-background/40 p-4 transition-colors hover:border-primary/40",
                  isBest && "border-primary/50",
                )}
              >
                {isBest && (
                  <span className="bg-brand absolute -top-2.5 right-3 rounded-full px-2 py-0.5 text-[10px] font-bold text-white">최고 혜택</span>
                )}
                <div className="flex items-center gap-1.5">
                  <DripMark className="size-5" />
                  <span className="text-lg font-bold tabular-nums">{p.amount.toLocaleString()}</span>
                </div>
                <p className="flex min-h-5 flex-wrap items-center gap-1 text-xs font-medium text-primary">
                  {p.bonus > 0 ? (
                    <>
                      <Gift className="size-3.5" />+{p.bonus.toLocaleString()} 보너스
                      <span className="rounded bg-primary/15 px-1 text-[10px] font-bold">{rate}%</span>
                    </>
                  ) : (
                    <span className="text-muted-foreground">기본 상품</span>
                  )}
                </p>
                <PurchaseButton
                  provider={provider}
                  className="mt-auto"
                  item={{
                    kind: "charge",
                    productId: p.id,
                    title: `${POINT_NAME} ${p.amount.toLocaleString()}${p.bonus ? ` + 보너스 ${p.bonus.toLocaleString()}` : ""}`,
                    price: p.price,
                    details: [
                      `충전 ${POINT_NAME} ${p.amount.toLocaleString()}개가 바로 들어와요. (유효기간: ${validity.short}, 요청하면 연장)`,
                      ...(p.bonus > 0 ? [`보너스 ${POINT_NAME} ${p.bonus.toLocaleString()}개를 함께 드려요. (유효기간 없음, 환불 불가)`] : []),
                      "결제 후 7일 안에, 사용하지 않은 충전분만 청약철회할 수 있어요.",
                    ],
                  }}
                >
                  {won(p.price)}
                </PurchaseButton>
              </div>
            );
          })}
        </div>
        <PaymentNotice className="mt-4" />
      </StoreSection>

      <PaidValidity userId={userId} />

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

      <CostGuide models={models} imagePrices={imagePrices} sceneEditCost={editModels.length ? editCost : null} />
    </div>
  );
}
