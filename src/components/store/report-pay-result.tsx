"use client";

import { useEffect } from "react";
import { trackEvent } from "@/lib/analytics/track";
import type { PayGateway, PayMethod } from "@/lib/pay-methods";

const SENT = "areun:pay-result";

/** 결제 결과를 결제수단별로 한 번만 센다. 새로고침이나 뒤로 가기로 같은 결과를 다시 봐도 늘지 않는다. */
export function ReportPayResult({ orderId, method, gateway, outcome, test }: {
  orderId: string;
  method: PayMethod;
  gateway: PayGateway;
  outcome: "paid" | "canceled" | "failed";
  test: boolean;
}) {
  useEffect(() => {
    try {
      const key = `${orderId}:${outcome}`;
      if (sessionStorage.getItem(SENT) === key) return;
      sessionStorage.setItem(SENT, key);
    } catch {
      // 저장소를 못 쓰면 방문마다 센다.
    }
    trackEvent("pay_result", { method, gateway, outcome, test });
  }, [orderId, method, gateway, outcome, test]);
  return null;
}
