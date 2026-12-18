"use client";

import { useState, useTransition, type ReactNode } from "react";
import { CreditCard, FlaskConical, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { abandonTossCheckout, purchaseMock, startFirstPayCheckout, startTossCheckout } from "@/lib/actions/store";
import type { PaymentProvider } from "@/lib/payments";
import { cn } from "@/lib/utils";
import { won } from "./format";
import { openTossPayment, TOSS_CANCEL_CODES, tossError } from "./toss";

export type PurchaseItem = {
  kind: "charge" | "pass";
  productId: string;
  /** 다이얼로그 제목에 쓰는 상품 이름 */
  title: string;
  price: number;
  /** 상품 안내 (보너스, 이용 기간, 시작일 등) */
  details?: string[];
};

/** 결제창으로 이동하는 동안 버튼을 돌게 두는 시간. 이동이 막히면 이 뒤에 다시 누를 수 있다 */
export const REDIRECT_WAIT_MS = 15_000;

/** 휴대폰·태블릿이면 퍼스트페이 모바일 결제창(카드 등록 창)을 쓴다 */
export function prefersMobileCheckout() {
  return window.matchMedia("(max-width: 767px), (pointer: coarse)").matches;
}

const DESCRIPTION: Record<PaymentProvider, string> = {
  firstpay: "한국결제네트웍스(KPN) 결제창에서 신용카드로 결제해요.",
  toss: "토스페이먼츠 테스트 결제창이 열려요. 실제 청구되지 않아요.",
  mock: "테스트 환경이에요. 실제 결제 없이 바로 지급돼요.",
  none: "지금은 결제할 수 없어요.",
};

/**
 * 구매 버튼 + 확인 다이얼로그.
 * - firstpay: 서버에서 주문과 결제창 URL을 만든 뒤 그 주소로 이동한다 (승인은 returnUrl에서 서버가 처리)
 * - toss: 서버에서 주문을 만든 뒤 토스페이먼츠 결제창을 연다 (승인은 successUrl에서 서버가 처리)
 * - mock: 결제 없이 바로 지급한다 (테스트 환경)
 * - none: 버튼을 비활성화한다
 */
export function PurchaseButton({
  provider,
  item,
  children,
  className,
  emphasis = false,
}: {
  provider: PaymentProvider;
  item: PurchaseItem;
  children: ReactNode;
  className?: string;
  /** 강조색 버튼 (상품 목록에서 한 개만: 최고 혜택·추천 상품) */
  emphasis?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const [pending, startTransition] = useTransition();
  const mock = provider === "mock";

  function onOpenChange(next: boolean) {
    if (pending) return;
    setOpen(next);
    if (!next) setAgreed(false);
  }

  function onConfirm() {
    startTransition(async () => {
      if (mock) {
        const result = await purchaseMock({ kind: item.kind, productId: item.productId });
        if (!result.ok) return void toast.error(result.error);
        toast.success(`${result.data.orderName} 결제가 완료됐어요`, { description: "모의 결제라 실제로 청구되지 않아요." });
        setOpen(false);
        setAgreed(false);
        return;
      }

      if (provider === "firstpay") {
        const checkout = await startFirstPayCheckout({ kind: item.kind, productId: item.productId });
        if (!checkout.ok) return void toast.error(checkout.error);
        setOpen(false);
        setAgreed(false);
        // 결제가 끝나면 결제창이 결과 화면으로 돌려보낸다.
        window.location.assign(prefersMobileCheckout() ? checkout.data.mobileUrl : checkout.data.pcUrl);
        await new Promise((resolve) => setTimeout(resolve, REDIRECT_WAIT_MS));
        return;
      }

      const checkout = await startTossCheckout({ kind: item.kind, productId: item.productId });
      if (!checkout.ok) return void toast.error(checkout.error);
      // 다이얼로그가 열려 있으면 포커스 가두기 때문에 결제창을 조작할 수 없어, 먼저 닫는다.
      setOpen(false);
      setAgreed(false);
      await new Promise((resolve) => setTimeout(resolve, 200));
      try {
        // 결제가 끝나면 결제창이 결과 화면으로 이동시킨다.
        await openTossPayment(checkout.data);
      } catch (err) {
        const { code, message } = tossError(err);
        await abandonTossCheckout({ orderId: checkout.data.orderId, code, message });
        if (code && TOSS_CANCEL_CODES.has(code)) toast("결제를 취소했어요");
        else toast.error(message);
      }
    });
  }

  return (
    <>
      <Button
        type="button"
        variant={emphasis ? "default" : "outline"}
        disabled={provider === "none" || pending}
        onClick={() => setOpen(true)}
        className={cn("min-h-11 rounded-xl font-semibold tabular-nums", emphasis && "bg-brand text-white shadow-sm shadow-primary/20 hover:brightness-110", className)}
      >
        {pending && !open && <Loader2 className="animate-spin" />}
        {children}
      </Button>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent showCloseButton={!pending}>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-1.5">
              {mock ? <FlaskConical className="size-4 text-amber-300" /> : <CreditCard className="size-4 text-primary" />}
              {mock ? "모의 결제" : "결제하기"}
            </DialogTitle>
            <DialogDescription>{DESCRIPTION[provider]}</DialogDescription>
          </DialogHeader>

          <div className="flex flex-col gap-3 rounded-xl border border-border/70 bg-muted/30 p-3.5">
            <div className="flex items-baseline justify-between gap-3">
              <span className="min-w-0 font-semibold">{item.title}</span>
              <span className="shrink-0 text-base font-bold tabular-nums">{won(item.price)}</span>
            </div>
            {item.details && item.details.length > 0 && (
              <ul className="flex flex-col gap-1 text-xs leading-relaxed text-muted-foreground">
                {item.details.map((d) => (
                  <li key={d} className="flex gap-1.5">
                    <span aria-hidden>·</span>
                    {d}
                  </li>
                ))}
              </ul>
            )}
          </div>

          <label className="flex cursor-pointer items-start gap-2.5 text-xs leading-relaxed text-muted-foreground">
            <Checkbox checked={agreed} onCheckedChange={(v) => setAgreed(v === true)} className="mt-0.5" disabled={pending} />
            <span>
              상품 정보와 결제 유의사항(청약철회 기준, 보너스 환불 불가)을 확인했고, 결제에 동의해요.
            </span>
          </label>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={pending}>
              취소
            </Button>
            <Button type="button" onClick={onConfirm} disabled={!agreed || pending} className="bg-brand font-semibold text-white">
              {pending && <Loader2 className="animate-spin" />}
              {won(item.price)} {mock ? "모의 결제하기" : provider === "toss" ? "테스트 결제하기" : "결제하기"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
