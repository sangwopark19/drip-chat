"use client";

import { useEffect, useId, useState } from "react";
import { CreditCard } from "lucide-react";
import { trackEvent } from "@/lib/analytics/track";
import type { Checkout } from "@/lib/actions/store";
import { PAY_METHOD_LABEL, PAY_METHODS, payChoices, pickMethod, type PayChoice, type PayMenu, type PayMethod } from "@/lib/pay-methods";
import { cn } from "@/lib/utils";

/*
 * 결제수단 고르기. 구매 확인 창 안에서 쓴다.
 * 1. const pay = usePayMethod(open, kind, price)  창이 열릴 때 이 회원에게 열린 수단을 읽는다.
 * 2. <PayMethodPicker pay={pay} disabled={pending} />  고를 것이 카드 하나뿐이면 아무것도 그리지 않는다.
 * 3. startCheckout({ ...input, method: pay.method }) 뒤 openCheckout(checkout, pay, ...)
 * 각 사의 공식 로고 파일과 사용 규정을 받기 전이라 이름만 글자로 적는다. 비슷한 그림이나 색을 만들어 쓰지 않는다.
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

export type PayMethodState = {
  choices: PayChoice[];
  method: PayMethod;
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

  const choices = menu ? payChoices(menu, kind, price) : [];
  return { choices, method: pickMethod(choices, chosen, last), setMethod: setChosen, loading: open && !menu && !failed };
}

export function PayMethodPicker({ pay, disabled, className }: { pay: PayMethodState; disabled?: boolean; className?: string }) {
  const name = useId();
  if (pay.choices.length < 2) return null;
  // 같은 이유로 막힌 수단은 한 줄로 묶어 알려 준다.
  const blocked = new Map<string, string[]>();
  for (const c of pay.choices) if (c.blocked) blocked.set(c.blocked, [...(blocked.get(c.blocked) ?? []), PAY_METHOD_LABEL[c.method]]);
  return (
    <fieldset className={cn("flex min-w-0 flex-col gap-2", className)} disabled={disabled}>
      <legend className="mb-2 text-sm font-semibold">결제수단</legend>
      <div className="grid grid-cols-2 gap-2">
        {pay.choices.map((c, i) => {
          const selected = c.method === pay.method;
          return (
            <label
              key={c.method}
              className={cn(
                "flex min-h-12 cursor-pointer items-center justify-center gap-1.5 rounded-xl border px-3 text-center text-sm font-semibold transition-colors",
                "has-focus-visible:ring-2 has-focus-visible:ring-ring has-focus-visible:ring-offset-2 has-focus-visible:ring-offset-background",
                selected ? "border-primary bg-primary/10 text-foreground" : "border-border bg-card text-muted-foreground",
                c.blocked && "cursor-not-allowed border-dashed opacity-50",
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
              {c.method === "card" && <CreditCard className="size-4 shrink-0" aria-hidden />}
              {PAY_METHOD_LABEL[c.method]}
            </label>
          );
        })}
      </div>
      {[...blocked].map(([reason, names]) => (
        <p key={reason} className="text-xs leading-relaxed text-muted-foreground">{names.join("·")}: {reason}.</p>
      ))}
    </fieldset>
  );
}

/** 결제창으로 이동한다. 초안 보관처럼 떠나기 전에 할 일은 먼저 끝낸다. */
export function openCheckout(checkout: Checkout, pay: PayMethodState, options: { mobile: boolean; test: boolean }) {
  // 카드밖에 없어서 카드로 낸 것은 고른 것이 아니다. 기억해 두면 간편결제를 열어도 카드가 먼저 골라져 있다.
  if (pay.choices.length > 1) rememberMethod(pay.method);
  // 토스 결제창은 다음 화면에서 열리므로 그 화면이 센다(TossLauncher).
  if (checkout.gateway === "firstpay") trackEvent("pay_window_open", { method: pay.method, gateway: "firstpay", test: options.test });
  window.location.assign(options.mobile ? checkout.mobileUrl : checkout.pcUrl);
}
