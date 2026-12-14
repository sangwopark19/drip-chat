import Link from "next/link";
import { Coins } from "lucide-react";
import { Button } from "@/components/ui/button";
import { POINT_NAME } from "@/lib/config";
import { getCurrentUser } from "@/lib/session";
import { UserMenu } from "./user-menu";

/** 헤더 우측: 로그인 상태에 따라 크라운 잔액(누르면 충전)·사용자 메뉴 또는 로그인 버튼 */
export async function HeaderAccount() {
  const current = await getCurrentUser();
  if (!current) {
    return (
      <Button asChild size="sm" className="bg-brand h-9 rounded-full px-4 font-semibold text-white shadow-sm shadow-primary/20 hover:brightness-110">
        <Link href="/login">로그인</Link>
      </Button>
    );
  }
  return (
    <div className="flex items-center gap-1.5 sm:gap-2">
      <Link
        href="/store"
        className="flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-border/70 bg-card px-2.5 text-[13px] font-semibold tabular-nums text-foreground shadow-[0_1px_2px_rgb(0_0_0/0.03)] outline-none transition hover:border-primary/40 focus-visible:ring-2 focus-visible:ring-ring sm:px-3"
        aria-label={`보유 ${POINT_NAME} ${current.points.toLocaleString()}, ${POINT_NAME} 충전`}
      >
        <Coins aria-hidden className="size-4 text-primary" />
        {current.points.toLocaleString()}
      </Link>
      <UserMenu user={current} />
    </div>
  );
}
