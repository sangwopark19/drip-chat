"use client";

import { useState, useTransition } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { redeemCoupon } from "@/lib/actions/rewards";
import { POINT_NAME } from "@/lib/config";

export function CouponForm() {
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!code.trim()) return;
    startTransition(async () => {
      const result = await redeemCoupon(code);
      if (!result.ok) return void setError(result.error);
      setError(null);
      setCode("");
      const { title, reward, expiresDays } = result.data;
      toast.success(`'${title}' 쿠폰으로 ${reward.toLocaleString()}${POINT_NAME}을 받았어요`, {
        description: expiresDays ? `받은 날부터 ${expiresDays}일 동안 쓸 수 있어요.` : "유효기간 없이 쓸 수 있어요.",
      });
    });
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-2">
      <div className="flex gap-2">
        <Input
          value={code}
          onChange={(e) => {
            setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, ""));
            setError(null);
          }}
          placeholder="쿠폰 코드 입력"
          maxLength={32}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          aria-label="쿠폰 코드"
          aria-invalid={error ? true : undefined}
          className="h-10 flex-1 font-mono tracking-wider uppercase"
        />
        <Button type="submit" disabled={pending || !code.trim()} className="h-10 rounded-xl px-4 font-semibold">
          {pending && <Loader2 className="animate-spin" />}
          등록
        </Button>
      </div>
      {error && <p className="text-xs text-rose-400">{error}</p>}
      <p className="text-xs text-muted-foreground">쿠폰은 다른 사람에게 넘기거나 팔 수 없어요. 등록한 보상은 보너스 {POINT_NAME}으로 들어와요.</p>
    </form>
  );
}
