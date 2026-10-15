"use client";

import { useState, useTransition } from "react";
import { FlaskConical, Gift, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { chargeMock } from "@/app/(main)/points/actions";
import { DripMark } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import { CHARGE_PRODUCTS, POINT_NAME } from "@/lib/config";
import { cn } from "@/lib/utils";

export function ChargeProducts() {
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const best = CHARGE_PRODUCTS.reduce((a, b) => (b.bonus / b.amount > a.bonus / a.amount ? b : a));

  function onCharge(productId: string) {
    setPendingId(productId);
    startTransition(async () => {
      const result = await chargeMock(productId);
      setPendingId(null);
      if (!result.ok) return void toast.error(result.error);
      toast.success(`${result.data.amount.toLocaleString()}${POINT_NAME}을 충전했어요 (모의 결제)`);
    });
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-start gap-2 rounded-xl border border-amber-400/30 bg-amber-400/10 px-3.5 py-2.5 text-xs leading-relaxed text-amber-200">
        <FlaskConical className="mt-px size-3.5 shrink-0" />
        <span>
          <b className="font-semibold">모의 결제 (테스트)</b> — 실제 결제 수단 연동 전이라 버튼을 누르면 결제 없이 바로 적립돼요.
        </span>
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {CHARGE_PRODUCTS.map((p) => {
          const busy = isPending && pendingId === p.id;
          return (
            <div
              key={p.id}
              className={cn(
                "relative flex flex-col gap-3 rounded-2xl border bg-card p-4 transition-colors hover:border-primary/40",
                p.id === best.id && p.bonus > 0 && "border-primary/50",
              )}
            >
              {p.id === best.id && p.bonus > 0 && (
                <span className="bg-brand absolute -top-2.5 right-3 rounded-full px-2 py-0.5 text-[10px] font-bold text-white">
                  최고 혜택
                </span>
              )}
              <div className="flex items-center gap-1.5">
                <DripMark className="size-5" />
                <span className="text-lg font-bold tabular-nums">{p.amount.toLocaleString()}</span>
              </div>
              <p className="flex min-h-5 items-center gap-1 text-xs font-medium text-primary">
                {p.bonus > 0 && (
                  <>
                    <Gift className="size-3.5" /> 보너스 +{p.bonus.toLocaleString()}
                    {POINT_NAME}
                  </>
                )}
              </p>
              <Button
                type="button"
                variant="secondary"
                onClick={() => onCharge(p.id)}
                disabled={isPending}
                className="mt-auto h-9 rounded-xl font-semibold"
              >
                {busy && <Loader2 className="animate-spin" />}₩{p.price.toLocaleString()}
              </Button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
