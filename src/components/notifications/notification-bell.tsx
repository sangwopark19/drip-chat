import Link from "next/link";
import { Bell } from "lucide-react";
import { hasUnreadNotice, unreadNotificationCount } from "@/lib/notifications";
import { getCurrentUser } from "@/lib/session";

const bellClass =
  "relative flex size-[36px] shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-accent hover:text-foreground";

/**
 * 헤더 알림 버튼: 안 읽은 알림 수 배지 + 새 공지 점.
 * 요청 데이터를 읽으므로 <Suspense fallback={<NotificationBellFallback />}> 안에 둔다. 로그인하지 않았으면 그리지 않는다.
 */
export async function NotificationBell() {
  const current = await getCurrentUser();
  if (!current) return null;
  const [unread, newNotice] = await Promise.all([unreadNotificationCount(current.id), hasUnreadNotice(current.lastNoticeReadAt)]);
  const href = unread === 0 && newNotice ? "/notifications?tab=notice" : "/notifications";
  const label = [`알림`, unread > 0 ? `안 읽은 알림 ${unread} 개` : null, newNotice ? "새 공지 있음" : null]
    .filter(Boolean)
    .join(", ");
  return (
    <Link href={href} className={bellClass} aria-label={label}>
      <Bell className="size-[20px]" />
      {unread > 0 ? (
        <span aria-hidden className="absolute right-0.5 top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-bold leading-none text-primary-foreground ring-2 ring-background tabular-nums">
          {unread > 99 ? "99+" : unread}
        </span>
      ) : (
        newNotice && <span className="absolute right-2 top-2 size-2 rounded-full bg-primary ring-2 ring-background" />
      )}
    </Link>
  );
}

/** Suspense fallback: 배지 없는 알림 버튼 */
export function NotificationBellFallback() {
  return (
    <Link href="/notifications" className={bellClass} aria-label="알림">
      <Bell className="size-[20px]" />
    </Link>
  );
}
