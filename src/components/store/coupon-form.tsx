"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { VerificationRequest } from "@/components/settings/account-security";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { redeemCoupon } from "@/lib/actions/rewards";
import { trackEvent } from "@/lib/analytics/track";
import { POINT_NAME } from "@/lib/config";
import { withJosa } from "@/lib/josa";
import { couponCode } from "./coupon-link";

/** initialCode: 배너, 공지 링크의 ?coupon=CODE 로 미리 채운다. 등록은 사람이 누른다 */
export function CouponForm({ initialCode = "", verifyEmail, chargeHref }: { chargeHref: string; initialCode?: string; verifyEmail?: string }) {
  const router = useRouter();
  const [code, setCode] = useState(initialCode);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (pending || verifyEmail || !couponCode(code)) return;
    startTransition(async () => {
      const result = await redeemCoupon(code).catch(() => null);
      if (!result) return void setError("등록 결과를 확인하지 못했어요. 새로고침 후 등록 내역을 확인해 주세요.");
      if (!result.ok) return void setError(result.error);
      trackEvent("coupon_redeemed");
      setError(null);
      setCode("");
      const data = result.data;
      if (data.kind === "charge_double") {
        const max = data.maxBonus ? `(최대 ${data.maxBonus.toLocaleString()}${POINT_NAME})` : "";
        toast.success(`${withJosa(data.title, "을")} 받았어요`, {
          description: `${data.until ? `${data.until}까지 ` : ""}원하는 충전에 한 번 쓰면 충전한 만큼 더 드려요${max}.`,
          action: { label: "충전 상품 보기", onClick: () => router.push(chargeHref) },
          duration: 10_000,
        });
        return;
      }
      toast.success(`'${data.title}' 쿠폰으로 ${data.reward.toLocaleString()}${POINT_NAME}을 받았어요`, {
        description: data.expiresDays ? `받은 날부터 ${data.expiresDays}일 동안 쓸 수 있어요.` : "유효기간 없이 쓸 수 있어요.",
      });
    });
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-2">
      <div className="flex gap-2">
        <Input
          value={code}
          disabled={pending}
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
        {!verifyEmail && (
          <Button type="submit" disabled={pending || !couponCode(code)} className="h-10 rounded-xl px-4 font-semibold">
            {pending && <Loader2 className="animate-spin" />}
            등록
          </Button>
        )}
      </div>
      {error && <p role="alert" className="text-xs text-rose-400">{error}</p>}
      {code && !couponCode(code) && <p className="text-xs text-muted-foreground">코드를 3자 이상 입력해 주세요.</p>}
      {verifyEmail && <VerificationRequest email={verifyEmail} coupon={code} />}
      <p className="text-xs leading-relaxed text-muted-foreground">
        쿠폰은 다른 사람에게 넘기거나 팔 수 없어요. 충전 2배 쿠폰은 받아 두었다가 기간 안에 원하는 충전에 한 번 쓸 수 있어요.
      </p>
    </form>
  );
}
