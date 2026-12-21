"use client";

import { useEffect } from "react";
import { reportAdConversion } from "@/lib/ads/pixels";
import { adsConfig } from "@/lib/ads/shared";

/**
 * 결제 결과 화면에서 광고 전환 '결제 완료'를 보낸다 (금액과 주문번호만, lib/ads/pixels.ts).
 * 주문번호로 한 번만 보내므로 새로고침해도 다시 보내지 않는다.
 * 토스페이먼츠 successUrl에는 결제 키와 금액이 붙어 오는데, 그런 주소에서는 광고 스크립트를 넣지 않는다.
 * 승인이 끝난 뒤라 주소를 주문번호만 남긴 것으로 바꾸고 보낸다(이 주소로 새로고침해도 같은 결과 화면이 나온다).
 */
export function ReportPurchase({ orderId, amount }: { orderId: string; amount: number }) {
  useEffect(() => {
    if (adsConfig() && new URLSearchParams(window.location.search).has("paymentKey")) {
      window.history.replaceState(null, "", `${window.location.pathname}?orderId=${encodeURIComponent(orderId)}`);
    }
    reportAdConversion("purchase", { id: orderId, value: amount });
  }, [orderId, amount]);
  return null;
}
