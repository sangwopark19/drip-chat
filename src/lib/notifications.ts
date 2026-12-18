import { and, count, eq, gt, isNull } from "drizzle-orm";
import { db } from "@/db";
import { visibleNotification } from "@/lib/access/blocks";
import { notices, notifications, user } from "@/db/schema";

/*
 * 알림. 종류별로 사용자가 끌 수 있다(user.notificationPrefs).
 * system 알림(결제·정책 안내)은 끌 수 없다.
 */

export const NOTIFICATION_TYPES = {
  follow: { label: "새 팔로워", description: "누군가 나를 팔로우하면 알려 드려요", optional: true },
  like: { label: "캐릭터 좋아요", description: "내 캐릭터에 좋아요가 눌리면 알려 드려요", optional: true },
  comment: { label: "댓글·답글", description: "내 캐릭터·게시글에 댓글이, 내 댓글에 답글이 달리면 알려 드려요", optional: true },
  donation: { label: "후원", description: "내 캐릭터에 후원이 들어오면 알려 드려요", optional: true },
  creator: { label: "제작자 소식", description: "팔로우한 제작자가 새 캐릭터나 게시글을 올리면 알려 드려요", optional: true },
  reward: { label: "보상·배지", description: "배지 획득, 등급 상승, 보상 지급을 알려 드려요", optional: true },
  notice: { label: "공지·이벤트", description: "새 공지사항과 이벤트를 알려 드려요", optional: true },
  system: { label: "계정·결제", description: "결제, 신고 처리 결과 등 꼭 필요한 안내예요", optional: false },
} as const;

export type NotificationType = keyof typeof NOTIFICATION_TYPES;

export type NotifyInput = {
  type: NotificationType;
  title: string;
  body?: string;
  href?: string;
  imageUrl?: string | null;
};

/** 수신 설정을 확인한 뒤 알림을 남긴다. 실패해도 본 작업을 막지 않는다. */
export async function notify(userId: string, input: NotifyInput) {
  try {
    if (NOTIFICATION_TYPES[input.type].optional) {
      const [row] = await db.select({ prefs: user.notificationPrefs }).from(user).where(and(
        eq(user.id, userId), input.href ? visibleNotification(userId, input.href) : undefined,
      ));
      if (!row || row.prefs[input.type] === false) return;
    }
    await db.insert(notifications).values({
      userId,
      type: input.type,
      title: input.title.slice(0, 120),
      body: (input.body ?? "").slice(0, 300),
      href: input.href ?? null,
      imageUrl: input.imageUrl ?? null,
    });
  } catch (err) {
    console.error("[notify]", err);
  }
}

export async function unreadNotificationCount(userId: string) {
  const [row] = await db
    .select({ value: count() })
    .from(notifications)
    .where(and(eq(notifications.userId, userId), visibleNotification(userId), isNull(notifications.readAt)));
  return row?.value ?? 0;
}

/** 마지막으로 공지를 확인한 뒤 새 공지가 있는지 */
export async function hasUnreadNotice(lastReadAt: Date | null) {
  const [row] = await db
    .select({ value: count() })
    .from(notices)
    .where(and(eq(notices.published, true), lastReadAt ? gt(notices.publishedAt, lastReadAt) : undefined));
  return (row?.value ?? 0) > 0;
}
