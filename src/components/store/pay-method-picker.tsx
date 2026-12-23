"use client";

import { useEffect, useId, useState } from "react";
import Image from "next/image";
import { Check, CreditCard, LockKeyhole } from "lucide-react";
import { trackEvent } from "@/lib/analytics/track";
import type { Checkout } from "@/lib/actions/store";
import { PAY_METHOD_LABEL, PAY_METHODS, type PayMenu, type PayMethod } from "@/lib/pay-methods";
import { cn } from "@/lib/utils";
import { paymentOptions } from "./payment-options";

/*
 * 결제수단 고르기. 구매 확인 창 안에서 쓴다.
 * 1. const pay = usePayMethod(open, kind, price)  창이 열릴 때 이 회원에게 열린 수단을 읽는다.
 * 2. <PayMethodPicker pay={pay} disabled={pending} />  고를 것이 카드 하나뿐이면 아무것도 그리지 않는다.
 * 3. startCheckout({ ...input, method: pay.method, expectedGateway: pay.gateway }) 뒤 openCheckout(checkout, pay, ...)
 */

const LAST = "areun:pay-method";

function lastMethod(): PayMethod | null {
  try {
    const saved = localStorage.getItem(LAST);
    return PAY_METHODS.find((m) => m === saved) ?? null;
  } catch {
    return null;
  }
}

function rememberMethod(method: PayMethod) {
  try {
    localStorage.setItem(LAST, method);
  } catch {
    // 저장소를 못 쓰면 다음에도 첫 수단이 골라져 있다.
  }
}

export type PayMethodState = ReturnType<typeof paymentOptions> & {
  setMethod: (method: PayMethod) => void;
  /** 결제수단을 읽는 중. 이때 결제 버튼을 누르게 두면 고르지 못한 채 카드로 넘어간다 */
  loading: boolean;
};

/** 구매 확인 창이 열릴 때마다 다시 읽는다. 오늘 남은 한도가 바뀌고, 관리자가 수단을 닫았을 수 있다. 읽지 못하면 카드로 진행한다. */
export function usePayMethod(open: boolean, kind: "charge" | "pass", price: number): PayMethodState {
  const [menu, setMenu] = useState<PayMenu | null>(null);
  const [failed, setFailed] = useState(false);
  const [chosen, setChosen] = useState<PayMethod | null>(null);
  const [last, setLast] = useState<PayMethod | null>(null);

  // 같은 상품을 다시 열어도 이전 한도나 결제사로 진행하지 않는다.
  if (!open && (menu || failed || chosen)) {
    setMenu(null);
    setFailed(false);
    setChosen(null);
  }

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    // AbortSignal.any는 iOS 17.4 전 Safari에 없다. 여기서 오류가 나면 카드 결제까지 막히므로 타이머로 끊는다.
    const timer = setTimeout(() => {
      setFailed(true);
      controller.abort();
    }, 5_000);
    fetch("/api/payments/methods", { signal: controller.signal, cache: "no-store" })
      .then(async (res) => {
        if (!res.ok) throw new Error("methods");
        const next = await res.json() as PayMenu;
        if (controller.signal.aborted) return;
        setLast(lastMethod());
        setMenu(next);
        setFailed(false);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      })
      .finally(() => clearTimeout(timer));
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [open]);

  return { ...paymentOptions(menu, kind, price, chosen, last), setMethod: setChosen, loading: open && !menu && !failed };
}

// 원본은 각 사의 가맹점용 결제수단 가이드에서 받았다(docs/DEPLOYMENT.md).
// 한글 이름은 이미지와 별도로 두어 로딩 중에도 보이고, 스크린 리더는 한 번만 읽는다.
function MethodIcon({ method }: { method: PayMethod }) {
  if (method === "kakaopay") return <Image src="/images/payments/kakaopay.png" alt="" width={121} height={50} unoptimized className="h-5 w-auto shrink-0 max-[360px]:h-4" />;
  if (method === "tosspay") return <Image src="/images/payments/tosspay.png" alt="" width={1200} height={1115} sizes="22px" className="h-auto w-[22px] shrink-0" />;
  if (method === "card") return <CreditCard className="size-4 shrink-0" aria-hidden />;
  return null;
}

export function PayMethodPicker({ pay, disabled, className }: { pay: PayMethodState; disabled?: boolean; className?: string }) {
  const name = useId();
  if (pay.unavailable) return <p role="alert" className="text-sm font-medium break-keep">{pay.limitNotice ?? "지금은 이용할 수 있는 결제수단이 없어요."}</p>;
  if (pay.choices.length < 2) return null;
  return (
    <fieldset className={cn("flex min-w-0 flex-col gap-2", className)} disabled={disabled} aria-describedby={pay.limitNotice ? `${name}-limit` : undefined}>
      <legend className="mb-2 text-sm font-semibold">결제수단</legend>
      <div className="grid grid-cols-2 gap-2">
        {pay.choices.map((c, i) => {
          const selected = c.method === pay.method;
          return (
            <label
              key={c.method}
              className={cn(
                "relative flex min-h-12 cursor-pointer flex-wrap items-center justify-center gap-x-1.5 gap-y-1 rounded-xl border px-1 py-2 text-center text-sm font-semibold transition-colors",
                "has-focus-visible:ring-2 has-focus-visible:ring-ring has-focus-visible:ring-offset-2 has-focus-visible:ring-offset-background",
                selected ? "border-primary bg-primary/10 text-foreground ring-1 ring-primary" : "border-border bg-card text-foreground",
                c.blocked && "cursor-not-allowed border-dashed bg-muted/40 text-muted-foreground",
                // 홀수 개면 마지막 하나가 줄 전체를 쓴다.
                pay.choices.length % 2 === 1 && i === pay.choices.length - 1 && "col-span-2",
              )}
            >
              <input
                type="radio"
                name={name}
                value={c.method}
                checked={selected}
                disabled={Boolean(c.blocked)}
                onChange={() => {
                  pay.setMethod(c.method);
                  trackEvent("pay_method_select", { method: c.method });
                }}
                className="sr-only"
              />
              {selected && <span className="absolute -top-1.5 -right-0.5 flex size-4 items-center justify-center rounded-full bg-primary text-primary-foreground" aria-hidden>
                <Check className="size-3" strokeWidth={3} />
              </span>}
              {c.blocked ? <LockKeyhole className="size-3.5" aria-hidden /> : <MethodIcon method={c.method} />}
              <span className="whitespace-nowrap">{PAY_METHOD_LABEL[c.method]}</span>
            </label>
          );
        })}
      </div>
      {pay.limitNotice && <p id={`${name}-limit`} className="text-xs leading-relaxed break-keep text-muted-foreground">{pay.limitNotice}</p>}
    </fieldset>
  );
}

/** 결제창으로 이동한다. 초안 보관처럼 떠나기 전에 할 일은 먼저 끝낸다. */
export function openCheckout(checkout: Checkout, pay: PayMethodState, options: { mobile: boolean; test: boolean }) {
  // 카드밖에 없어서 카드로 낸 것은 고른 것이 아니다. 기억해 두면 간편결제를 열어도 카드가 먼저 골라져 있다.
  if (pay.choices.filter((c) => !c.blocked).length > 1) rememberMethod(pay.method);
  // 토스 결제창은 다음 화면에서 열리므로 그 화면이 센다(TossLauncher).
  if (checkout.gateway === "firstpay") trackEvent("pay_window_open", { method: pay.method, gateway: "firstpay", test: options.test });
  window.location.assign(options.mobile ? checkout.mobileUrl : checkout.pcUrl);
}
