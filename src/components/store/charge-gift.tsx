import Link from "next/link";
import { Gift } from "lucide-react";
import { Button } from "@/components/ui/button";
import { POINT_NAME } from "@/lib/config";
import { kstMonthDay, type ChargeGift } from "@/lib/coupon-gifts";
import { withJosa } from "@/lib/josa";
import { cn } from "@/lib/utils";

/*
 * 충전 2배 쿠폰(lib/coupon-gifts.ts)을 등록하고 아직 쓰지 않은 계정에만 보인다.
 * 충전 탭 맨 위 띠와 리워드 탭 쿠폰 칸 위 안내.
 */

const untilText = (gift: ChargeGift) => (gift.endsAt ? `${kstMonthDay(new Date(gift.endsAt.getTime() - 1))}까지` : "");
const maxText = (gift: ChargeGift) => (gift.maxBonus ? `최대 ${gift.maxBonus.toLocaleString()}${POINT_NAME}` : "");

export function ChargeGiftBanner({ gift }: { gift: ChargeGift }) {
  const meta = [maxText(gift), untilText(gift)].filter(Boolean).join(", ");
  return (
    <div className="flex items-start gap-3 rounded-2xl border border-primary/40 bg-primary/[0.07] px-4 py-3.5">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary/15 text-primary">
        <Gift aria-hidden className="size-4" />
      </span>
      <div className="flex min-w-0 flex-col gap-0.5">
        <p className="text-sm font-semibold">{gift.title} 적용 중</p>
        <p className="text-[13px] text-muted-foreground">이번 충전에 충전한 만큼 더 드려요{meta ? ` (${meta})` : ""}.</p>
        <p className="text-xs text-muted-foreground">
          선물 {POINT_NAME}은 받은 날부터 {gift.bonusDays}일 동안 쓸 수 있어요. 이 충전에는 상품 보너스 대신 선물이 붙어요.
        </p>
      </div>
    </div>
  );
}

export function ChargeGiftNotice({ gift, className }: { gift: ChargeGift; className?: string }) {
  return (
    <div className={cn("mb-4 flex flex-col gap-2 rounded-xl bg-primary/[0.07] px-3.5 py-3 text-[13px]", className)}>
      <p role="status" className="flex items-center gap-1.5 font-semibold">
        <Gift aria-hidden className="size-4 shrink-0 text-primary" />
        {withJosa(gift.title, "을")} 등록했어요
      </p>
      <p className="break-keep leading-relaxed">
        {untilText(gift)} 충전하면 한 번, 상품 보너스 대신 충전한 만큼 더 드려요{gift.maxBonus ? `(${maxText(gift)})` : ""}.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button asChild size="sm" className="h-10 rounded-lg">
          <Link href="/store">충전 상품 보기</Link>
        </Button>
        <Button asChild variant="outline" size="sm" className="h-10 rounded-lg">
          <Link href="/">캐릭터 둘러보기</Link>
        </Button>
      </div>
    </div>
  );
}
