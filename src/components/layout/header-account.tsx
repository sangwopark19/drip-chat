import { Coins } from "lucide-react";
import { POINT_NAME } from "@/lib/config";
import { getCurrentUser } from "@/lib/session";
import { IntentLink } from "./intent-link";
import { UserMenu } from "./user-menu";

const BOX = "group flex min-h-11 min-w-0 items-center rounded-full px-1 focus-visible:-outline-offset-2";
const PILL = "flex h-9 min-w-0 items-center gap-1.5 rounded-full bg-muted px-3.5 text-sub font-bold whitespace-nowrap transition-colors group-hover:text-primary";

/** 상단 오른쪽: 비회원은 로그인, 회원은 보유 크라운(누르면 충전). 내 메뉴는 PC에만 두고 휴대폰은 하단 '마이'를 쓴다 */
export async function HeaderAccount() {
  const current = await getCurrentUser();
  if (!current) return <IntentLink href="/login" className={BOX}><span className={PILL}>로그인</span></IntentLink>;
  return (
    <>
      <IntentLink href="/store" className={BOX}
        aria-label={`보유 ${POINT_NAME} ${current.points.toLocaleString()}, ${POINT_NAME} 충전`}>
        <span className={PILL}>
          <Coins aria-hidden className="size-4 shrink-0 text-primary" />
          <span className="max-w-24 truncate tabular-nums">{current.points.toLocaleString()}</span>
        </span>
      </IntentLink>
      <div className="hidden lg:block"><UserMenu user={current} /></div>
    </>
  );
}
