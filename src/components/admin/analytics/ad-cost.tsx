"use client";

import { useState } from "react";
import { num } from "@/components/admin/format";
import { Input } from "@/components/ui/input";

export function AdCost({ signups, chats, payers }: { signups: number; chats: number; payers: number }) {
  const [value, setValue] = useState("");
  const amount = Number(value.replaceAll(",", "").trim());
  const valid = /^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(value.trim()) && Number.isSafeInteger(amount);
  function unitCost(count: number) {
    return count && valid ? `${num(Math.round(amount / count))}원` : "—";
  }
  return (
    <div className="mt-4 border-t border-border/60 pt-4">
      <label className="flex flex-wrap items-center gap-2 text-sm font-medium">
        이 항목의 광고비(원)
        <Input className="h-9 max-w-44" inputMode="numeric" value={value} placeholder="광고비 입력"
          onChange={(e) => setValue(e.target.value)} aria-invalid={!!value && !valid} />
      </label>
      <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
        {value && !valid ? "원 단위 숫자를 입력해 주세요." : "같은 기간, 같은 유입 경로의 비용만 입력해 주세요. 입력한 금액은 저장하지 않아요."}
      </p>
      <p aria-live="polite" className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-sm tabular-nums">
        <span>가입 1명당 {unitCost(signups)}</span>
        <span>첫 대화 1명당 {unitCost(chats)}</span>
        <span>충전 1명당 {unitCost(payers)}</span>
      </p>
    </div>
  );
}
