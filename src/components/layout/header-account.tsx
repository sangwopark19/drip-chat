import Link from "next/link";
import { Coins } from "lucide-react";
import { Button } from "@/components/ui/button";
import { POINT_NAME } from "@/lib/config";
import { getCurrentUser } from "@/lib/session";
import { UserMenu } from "./user-menu";

/** 헤더 우측: 로그인 상태에 따라 포인트·사용자 메뉴 또는 로그인 버튼 */
export async function HeaderAccount() {
  const current = await getCurrentUser();
  if (!current) {
    return (
      <Button asChild size="sm" className="bg-brand rounded-full px-4 font-semibold text-white">
        <Link href="/login">로그인</Link>
      </Button>
    );
  }
  return (
    <div className="flex items-center gap-2">
      <Link
        href="/points"
        className="flex h-8 items-center gap-1 rounded-full border border-primary/30 bg-primary/10 px-3 text-xs font-semibold text-primary"
        aria-label={`보유 ${POINT_NAME} ${current.points}`}
      >
        <Coins className="size-3.5" />
        {current.points.toLocaleString()}
      </Link>
      <UserMenu user={current} />
    </div>
  );
}
