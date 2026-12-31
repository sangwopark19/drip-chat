"use client";

import { useState, useTransition } from "react";
import { AlertTriangle, Loader2, Lock } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { saveAutoRecharge } from "@/lib/actions/store";
import { CHARGE_PRODUCTS, POINT_NAME } from "@/lib/config";
import type { PaymentProvider } from "@/lib/payments";
import type { BillingCardSummary } from "@/lib/queries/wallet";
import { cn } from "@/lib/utils";
import { AUTO_RECHARGE_MAX_FAILS, AUTO_RECHARGE_THRESHOLDS } from "./auto-recharge-options";
import { BillingCardPanel } from "./billing-card-panel";
import { formatDateTime, won } from "./format";

type Setting = { enabled: boolean; threshold: number; productId: string; failCount: number; lastChargedAt: Date | null };

const DEFAULT_PRODUCT = CHARGE_PRODUCTS[1].id;

/** 자동 충전을 쓸 수 없을 때 안내 */
const UNAVAILABLE: Partial<Record<PaymentProvider, string>> = {
  toss: "토스페이먼츠 결제에서는 아직 자동 충전을 쓸 수 없어요.",
  none: "결제 준비 중이라 자동 충전도 지금은 쓸 수 없어요.",
};

/**
 * 자동 충전 설정. 퍼스트페이에서는 등록한 카드(정기결제 빌키)로 결제하므로 카드가 있어야 켤 수 있고,
 * 모의 결제 환경에서는 카드 없이 바로 지급한다.
 */
export function AutoRechargeForm({
  provider,
  initial,
  card,
}: {
  provider: PaymentProvider;
  initial: Setting | null;
  card: BillingCardSummary | null;
}) {
  const available = provider === "mock" || (provider === "firstpay" && card !== null);
  const [enabled, setEnabled] = useState(initial?.enabled ?? false);
  const [threshold, setThreshold] = useState<number>(
    initial && (AUTO_RECHARGE_THRESHOLDS as readonly number[]).includes(initial.threshold) ? initial.threshold : AUTO_RECHARGE_THRESHOLDS[1],
  );
  const [productId, setProductId] = useState(
    initial && CHARGE_PRODUCTS.some((p) => p.id === initial.productId) ? initial.productId : DEFAULT_PRODUCT,
  );
  const [pending, startTransition] = useTransition();
  const product = CHARGE_PRODUCTS.find((p) => p.id === productId) ?? CHARGE_PRODUCTS[1];
  const dirty =
    !initial ? enabled : enabled !== initial.enabled || threshold !== initial.threshold || productId !== initial.productId;

  function onSave() {
    startTransition(async () => {
      const result = await saveAutoRecharge({ enabled, threshold, productId });
      if (!result.ok) return void toast.error(result.error);
      toast.success(enabled ? "자동 충전을 켰어요" : "자동 충전을 껐어요");
    });
  }

  return (
    <div className="flex flex-col gap-4">
      {UNAVAILABLE[provider] && (
        <p className="flex items-start gap-2 rounded-xl border border-border/70 bg-muted/40 px-3.5 py-2.5 text-xs leading-relaxed text-muted-foreground">
          <Lock className="mt-px size-3.5 shrink-0" />
          <span>{UNAVAILABLE[provider]}</span>
        </p>
      )}
      {provider === "firstpay" && <BillingCardPanel card={card} />}
      {provider === "firstpay" && !card && initial?.enabled && (
        <p className="flex items-start gap-2 rounded-xl border border-rose-400/30 bg-rose-400/10 px-3.5 py-2.5 text-xs leading-relaxed text-rose-200">
          <AlertTriangle className="mt-px size-3.5 shrink-0" />
          <span>등록된 카드가 없어 자동 충전이 멈춰 있어요. 카드를 다시 등록해 주세요.</span>
        </p>
      )}
      {available && initial && initial.failCount > 0 && (
        <p className="flex items-start gap-2 rounded-xl border border-rose-400/30 bg-rose-400/10 px-3.5 py-2.5 text-xs leading-relaxed text-rose-200">
          <AlertTriangle className="mt-px size-3.5 shrink-0" />
          <span>
            최근 자동 충전이 {initial.failCount}번 실패했어요.
            {!initial.enabled && ` ${AUTO_RECHARGE_MAX_FAILS}번 연속 실패해 자동 충전을 껐어요. 카드를 확인하고 다시 켜면 처음부터 시도해요.`}
          </span>
        </p>
      )}

      <fieldset disabled={!available || pending} className="flex flex-col gap-4 disabled:opacity-60">
        <div className="flex items-center justify-between gap-3">
          <Label htmlFor="auto-recharge-switch" className="flex flex-col items-start gap-0.5">
            <span className="text-sm font-medium">자동 충전 사용</span>
            <span className="text-xs font-normal text-muted-foreground">
              {initial?.lastChargedAt ? `마지막 자동 충전 ${formatDateTime(initial.lastChargedAt)}` : "아직 자동 충전한 적이 없어요"}
            </span>
          </Label>
          <Switch id="auto-recharge-switch" checked={enabled} onCheckedChange={setEnabled} disabled={!available || pending} className="mr-3 after:-inset-y-3.5" />
        </div>

        <div className="flex flex-col gap-2">
          <span className="text-sub text-muted-foreground">잔액이 이만큼보다 적어지면</span>
          <div role="radiogroup" aria-label="기준 잔액" className="grid grid-cols-3 gap-2">
            {AUTO_RECHARGE_THRESHOLDS.map((value) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={threshold === value}
                onClick={() => setThreshold(value)}
                className={cn(
                  "h-11 rounded-full border border-border text-sm font-semibold tabular-nums transition-colors hover:border-foreground/40",
                  threshold === value && "border-foreground bg-foreground text-background",
                )}
              >
                {value.toLocaleString()}
                {POINT_NAME}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-col gap-2">
          <span className="text-sub text-muted-foreground">이 상품을 충전해요</span>
          <Select value={productId} onValueChange={setProductId} disabled={!available || pending}>
            <SelectTrigger aria-label="자동 충전 상품" className="min-h-11 w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {CHARGE_PRODUCTS.map((p) => (
                <SelectItem key={p.id} value={p.id}>
                  {p.amount.toLocaleString()}
                  {POINT_NAME}
                  {p.bonus > 0 ? ` (+${p.bonus.toLocaleString()})` : ""} · {won(p.price)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-muted-foreground">
            {enabled
              ? `잔액이 ${threshold.toLocaleString()}${POINT_NAME} 아래로 내려가면 ${card ? `등록한 카드(${card.issuer})로 ` : ""}${won(product.price)}이 결제돼요.`
              : "꺼 두면 자동으로 결제되지 않아요."}
          </p>
          <Button type="button" onClick={onSave} disabled={!available || pending || !dirty} size="lg" variant="outline">
            {pending && <Loader2 className="animate-spin" />}
            저장
          </Button>
        </div>
      </fieldset>
    </div>
  );
}
