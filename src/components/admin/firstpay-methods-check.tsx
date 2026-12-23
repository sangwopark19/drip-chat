"use client";

import { useState, useTransition } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { checkFirstPayMethods } from "@/lib/actions/admin-payments";
import { PAY_METHOD_LABEL } from "@/lib/pay-methods";

/** KPN에 어떤 간편결제가 계약돼 있는지 바로 물어보는 버튼. 결제하지 않는 조회라 언제 눌러도 된다. */
export function FirstPayMethodsCheck() {
  const [message, setMessage] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="flex flex-col items-start gap-2 sm:flex-row sm:items-center">
      <Button type="button" variant="outline" size="sm" className="shrink-0" disabled={pending} onClick={() => start(async () => {
        const result = await checkFirstPayMethods();
        if (!result.ok) return setMessage(result.error);
        const contracted = result.data.methods.filter((m) => m.contracted);
        setMessage((result.data.live ? "" : "개발계 기준: ") + (contracted.length
          ? contracted.map((m) => PAY_METHOD_LABEL[m.method] + (m.available ? "" : "(사용 불가)")).join(", ") + " 계약됨"
          : "계약된 간편결제가 없어요"));
      })}>
        {pending && <Loader2 className="animate-spin" />}
        KPN 계약 수단 확인
      </Button>
      <p role="status" className="text-xs text-muted-foreground">{message ?? "KPN에 등록된 간편결제를 조회해요. 결제는 일어나지 않아요."}</p>
    </div>
  );
}
