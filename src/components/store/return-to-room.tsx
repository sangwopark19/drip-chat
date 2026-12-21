"use client";

import { armCheckoutReading, type CheckoutReturn } from "@/components/chat/checkout-reading";
import { Button } from "@/components/ui/button";

/** 새 문서에서 계정·방 권한과 지갑을 다시 읽는다. 결과 화면의 결제 쿼리를 다음 요청에 보내지 않는다. */
export function ReturnToRoom({ href, label, checkout }: { href: string; label: string; checkout: CheckoutReturn }) {
  return (
    <Button asChild className="h-11 rounded-xl bg-brand font-semibold text-white sm:flex-1">
      <a href={href} data-track-mask referrerPolicy="no-referrer" onClick={() => {
        try { armCheckoutReading(checkout, sessionStorage); } catch { /* 저장소 사용이 막혀도 방은 연다. */ }
      }}>{label}</a>
    </Button>
  );
}
