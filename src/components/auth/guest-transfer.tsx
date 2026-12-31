"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { trackEvent } from "@/lib/analytics/track";

/**
 * 다른 브라우저에서 대화가 자동으로 이어지지 않을 때만 펼쳐 보는 예비 번호(이어받기 표가 만료됐거나 주소를 직접 입력한 경우).
 * 번호는 원래 쿠키를 확인한 브라우저에서만 받고, 명시적으로 누를 때만 복사한다.
 */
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
    <details data-track-mask className="text-sub text-muted-foreground open:rounded-card open:bg-muted/60 open:px-3 open:pb-3">
      <summary className="min-h-11 cursor-pointer py-3 text-center">다른 브라우저에서 대화가 안 이어지나요?</summary>
      <div className="flex flex-wrap items-center justify-between gap-x-2 text-foreground">
        <p>번호로 이어가기 <strong className="select-all tracking-wider tabular-nums">{code}</strong></p>
        <button type="button" aria-label="이어가기 번호 복사" onClick={copy}
          className="inline-flex min-h-11 items-center gap-1 px-1 font-semibold text-primary">
          {status === "copied" ? <Check className="size-4" /> : <Copy className="size-4" />}
          {status === "copied" ? "복사 완료" : "번호 복사"}
        </button>
      </div>
      <p role="status" className="break-keep text-xs leading-relaxed">
        {status === "manual" ? "번호를 길게 눌러 복사해 주세요. " : ""}그 브라우저에서 로그인한 뒤 번호를 입력해 주세요. 번호는 다른 사람에게 알려주지 마세요.
      </p>
    </details>
  );
}
