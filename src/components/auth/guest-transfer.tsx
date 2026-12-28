"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { trackEvent } from "@/lib/analytics/track";

/** 번호는 원래 쿠키를 확인한 브라우저에서만 받고, 명시적으로 누를 때만 복사한다. */
export function GuestTransfer({ code }: { code: string }) {
  const [status, setStatus] = useState<"ready" | "copied" | "manual">("ready");
  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setStatus("copied");
      trackEvent("guest_code_copy", { copied: true });
    } catch {
      setStatus("manual");
      trackEvent("guest_code_copy", { copied: false });
    }
  }
  return (
    <div data-track-mask className="rounded-xl bg-muted/60 px-3 py-2 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-x-2">
        <p>이어가기 번호 <strong className="select-all tracking-wider tabular-nums">{code}</strong></p>
        <button type="button" aria-label="이어가기 번호 복사" onClick={copy}
          className="inline-flex min-h-10 items-center gap-1 px-1 font-semibold text-primary">
          {status === "copied" ? <Check className="size-4" /> : <Copy className="size-4" />}
          {status === "copied" ? "복사 완료" : "번호 복사"}
        </button>
      </div>
      <p role="status" className="break-keep text-xs leading-relaxed text-muted-foreground">
        {status === "copied" ? "다른 브라우저에서 로그인한 뒤 번호를 붙여넣으세요."
          : status === "manual" ? "번호를 길게 눌러 복사한 뒤 다른 브라우저에서 붙여넣으세요."
          : "다른 브라우저로 옮길 때만 필요해요."} 번호는 다른 사람에게 알려주지 마세요.
      </p>
    </div>
  );
}
