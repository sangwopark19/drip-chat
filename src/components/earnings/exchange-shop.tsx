"use client";

import { useState, useTransition } from "react";
import { ArrowRight, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/character-editor/confirm-dialog";
import { Button } from "@/components/ui/button";
import { exchangeStars } from "@/lib/actions/earnings";
import { POINT_NAME, STAR_EXCHANGE_POINT_DAYS, STAR_EXCHANGE_PRODUCTS, STAR_NAME } from "@/lib/config";

type Product = (typeof STAR_EXCHANGE_PRODUCTS)[number];
const validity = STAR_EXCHANGE_POINT_DAYS % 365 === 0 ? `${STAR_EXCHANGE_POINT_DAYS / 365}년` : `${STAR_EXCHANGE_POINT_DAYS}일`;

/** 플로린샵: 플로린 → 보너스 크라운 1:1(유효기간 STAR_EXCHANGE_POINT_DAYS일) */
export function ExchangeShop({ stars }: { stars: number }) {
  const [target, setTarget] = useState<Product | null>(null);
  const [pending, startTransition] = useTransition();

  const confirm = () =>
    startTransition(async () => {
      if (!target) return;
      const res = await exchangeStars(target.id);
      setTarget(null);
      if (!res.ok) return void toast.error(res.error);
      toast.success(`${target.drip.toLocaleString()}${POINT_NAME}으로 교환했어요`);
    });

  // 카드 폭(@container)으로 나눈다: 좁으면 두 칸, 넉넉하면 네 칸. 금액은 한 줄로 둔다
  const products = (
    <div className="@container">
      <div className="grid grid-cols-2 gap-3 @2xl:grid-cols-4">
        {STAR_EXCHANGE_PRODUCTS.map((p) => {
          const bonus = Math.round(((p.drip - p.stars) / p.stars) * 100);
          const enough = stars >= p.stars;
          return (
            <div key={p.id} className="flex flex-col gap-3 rounded-card border border-border/60 p-3">
              <div className="flex flex-col gap-0.5">
                <p className="text-label text-muted-foreground tabular-nums">
                  {p.stars.toLocaleString()} {STAR_NAME}
                </p>
                <p className="flex items-center gap-1 whitespace-nowrap tabular-nums">
                  <ArrowRight aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
                  <span className="text-name">{p.drip.toLocaleString()}</span>
                  <span className="text-label font-medium">{POINT_NAME}</span>
                </p>
                {bonus > 0 && <span className="w-fit rounded-full bg-primary/15 px-2 py-px text-label font-semibold text-primary">+{bonus}% 더</span>}
              </div>
              <Button
                size="lg"
                variant="outline"
                disabled={!enough || pending}
                onClick={() => setTarget(p)}
                className="mt-auto px-2"
              >
                {pending && target?.id === p.id && <Loader2 className="animate-spin" />}
                {enough ? "교환하기" : `${STAR_NAME} 부족`}
              </Button>
            </div>
          );
        })}
      </div>
    </div>
  );

  return (
    <>
      {/* 바꿀 수 있는 상품이 없으면 상품 줄은 접어 둔다. 교환 규칙 문장은 위에 늘 보인다 */}
      {STAR_EXCHANGE_PRODUCTS.some((p) => stars >= p.stars) ? products : (
        <details className="text-sub">
          <summary className="-my-2 w-fit cursor-pointer py-3.5 font-semibold text-muted-foreground hover:text-foreground">교환 상품 {STAR_EXCHANGE_PRODUCTS.length}개</summary>
          <div className="mt-3">{products}</div>
        </details>
      )}
      <ConfirmDialog
        open={target !== null}
        onOpenChange={(open) => !open && setTarget(null)}
        title={target ? `${target.stars.toLocaleString()}${STAR_NAME}을 교환할까요?` : ""}
        description={
          target
            ? `${target.drip.toLocaleString()} 보너스 ${POINT_NAME}이 바로 들어와요. 교환한 ${POINT_NAME}은 ${validity} 안에 써야 하고 후원에는 쓸 수 없으며, 교환은 되돌릴 수 없어요.`
            : undefined
        }
        confirmLabel="교환"
        onConfirm={confirm}
      />
    </>
  );
}
