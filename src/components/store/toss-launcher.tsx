"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Loader2 } from "lucide-react";
import { CARD } from "@/components/home/home-sections";
import { Button } from "@/components/ui/button";
import { trackEvent } from "@/lib/analytics/track";
import type { PayMethod } from "@/lib/pay-methods";
import type { TossCheckout } from "@/lib/toss-checkout";
import { homeSerif } from "@/lib/fonts";
import { cn } from "@/lib/utils";
import { openTossPayment, tossError } from "./toss";

const OPENED = "areun:toss-opened";
/** 결제창 스크립트가 응답하지 않을 때 다시 열기·취소를 보여 주기까지 기다리는 시간 */
const SLOW_MS = 10_000;

/** 이 탭에서 이미 자동으로 연 주문인지. 뒤로 가기·새로고침으로 돌아왔을 때 결제창이 저절로 다시 뜨지 않게 한다 */
function firstVisit(orderId: string) {
  try {
    if (sessionStorage.getItem(OPENED) === orderId) return false;
    sessionStorage.setItem(OPENED, orderId);
  } catch {
    // 저장소를 못 쓰면 매번 자동으로 연다.
  }
  return true;
}

/** 토스페이먼츠 결제창을 연다. PC는 이 화면 위에 창이 뜨고, 휴대폰은 결제 화면으로 이동한다. */
export function TossLauncher({ checkout, method, label, inApp, test, children }: {
  checkout: TossCheckout;
  method: PayMethod;
  label: string;
  inApp: boolean;
  test: boolean;
  children: ReactNode;
}) {
  const [state, setState] = useState<"opening" | "idle">("opening");
  const [slow, setSlow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);

  const leave = useCallback((code: string, message?: string) => {
    const query = new URLSearchParams({ orderId: checkout.orderId, code, ...(message && { message }) });
    window.location.replace("/store/payment/fail?" + query);
  }, [checkout.orderId]);

  const open = useCallback(async () => {
    if (busy.current) {
      // 응답 없는 결제 스크립트를 이 화면에서 되살릴 수 없어 새로 불러온다. 주문은 그대로 이어 쓴다.
      try {
        sessionStorage.removeItem(OPENED);
      } catch {}
      return window.location.reload();
    }
    busy.current = true;
    setError(null);
    setState("opening");
    trackEvent("pay_window_open", { method, gateway: "toss", test });
    try {
      await openTossPayment(checkout, { success: "/api/payments/toss/return", fail: "/api/payments/toss/fail/" + checkout.orderId });
    } catch (err) {
      const { code, message } = tossError(err);
      // 결제창이 알려 준 결과면 주문을 닫고 이유를 보여 준다. 코드가 없으면 창을 열지 못한 것이라 이 화면에서 다시 열 수 있게 둔다.
      if (code) return leave(code, message);
      setError(message);
      setState("idle");
    }
    busy.current = false;
  }, [checkout, leave, method, test]);

  useEffect(() => {
    // 개발 모드의 이중 실행에서도 결제창은 한 번만 연다.
    const timer = setTimeout(() => (firstVisit(checkout.orderId) ? void open() : setState("idle")), 0);
    // 휴대폰에서 결제 화면으로 갔다가 뒤로 오면 이전 화면이 그대로 되살아난다.
    const onShow = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      busy.current = false;
      setState("idle");
    };
    window.addEventListener("pageshow", onShow);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("pageshow", onShow);
    };
  }, [checkout.orderId, open]);

  useEffect(() => {
    if (state !== "opening") return;
    const timer = setTimeout(() => setSlow(true), SLOW_MS);
    return () => {
      clearTimeout(timer);
      setSlow(false);
    };
  }, [state]);

  return (
    <section className={cn(homeSerif.variable, "flex flex-col items-center gap-5 rounded-3xl p-6 text-center sm:p-8", CARD)}>
      <div className="flex flex-col gap-1.5" role="status">
        <h1 className="font-serif text-xl font-bold tracking-tight">{state === "opening" ? `${label} 결제창을 여는 중이에요` : `${label}로 결제할까요?`}</h1>
        <p className="text-sm leading-relaxed text-muted-foreground">
          {state === "opening" ? slow ? "결제창이 열리지 않았다면 다시 열거나 취소할 수 있어요." : "결제를 마칠 때까지 이 화면을 닫지 말아 주세요." : "아직 결제되지 않았어요. 결제창을 다시 열거나 취소할 수 있어요."}
        </p>
      </div>
      {children}
      {error && <p role="alert" className="text-sm leading-relaxed text-destructive">{error}</p>}
      {inApp && (
        <p className="rounded-2xl bg-muted/50 px-4 py-3 text-left text-xs leading-relaxed text-muted-foreground">
          앱 안에서 연 화면에서는 결제 앱으로 넘어가지 않을 수 있어요. 결제창이 열리지 않으면 Chrome이나 Safari에서 아른에 로그인해 결제해 주세요.
        </p>
      )}
      {state === "opening" && <Loader2 className="size-6 animate-spin text-muted-foreground" aria-hidden />}
      {(state === "idle" || slow) && (
        <div className="flex w-full flex-col gap-2 sm:flex-row-reverse">
          <Button className="h-12 rounded-xl bg-brand font-semibold text-white sm:flex-1" onClick={() => void open()}>결제창 다시 열기</Button>
          <Button variant="outline" className="h-12 rounded-xl font-semibold sm:flex-1" onClick={() => leave("PAY_PROCESS_CANCELED")}>결제 취소</Button>
        </div>
      )}
    </section>
  );
}
