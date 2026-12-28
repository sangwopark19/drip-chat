import { Coins } from "lucide-react";
import { Button } from "@/components/ui/button";
import { POINT_NAME } from "@/lib/config";
import { getCurrentUser } from "@/lib/session";
import { IntentLink } from "./intent-link";
import { UserMenu } from "./user-menu";

/** 헤더 우측: 로그인 상태에 따라 크라운 잔액(누르면 충전)·사용자 메뉴 또는 로그인 버튼 */
export async function HeaderAccount() {
  const current = await getCurrentUser();
  if (!current) {
    return (
      <Button asChild size="sm" variant="ghost" className="h-10 px-1 font-semibold hover:text-primary">
        <IntentLink href="/login">로그인</IntentLink>
      </Button>
    );
  }
  return (
    <div className="flex min-w-0 items-center gap-1 sm:gap-2">
      <IntentLink
        href="/store"
        className="flex h-9 min-w-0 items-center gap-1.5 whitespace-nowrap rounded-full px-1 text-sm font-semibold tabular-nums text-foreground hover:bg-accent outline-none transition hover:border-primary/40 focus-visible:ring-2 focus-visible:ring-ring sm:px-3"
        aria-label={`보유 ${POINT_NAME} ${current.points.toLocaleString()}, ${POINT_NAME} 충전`}
      >
        <Coins aria-hidden className="size-[16px] shrink-0 text-primary" />
        <span className="max-w-[4.25rem] truncate @max-[19rem]/appbar:sr-only sm:max-w-none lg:@max-[58rem]/appbar:max-w-[4.25rem]">{current.points.toLocaleString()}</span>
      </IntentLink>
      <UserMenu user={current} />
    </div>
  );
}
