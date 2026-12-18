import "server-only";
import { and, count, desc, eq, inArray, isNull, lte } from "drizzle-orm";
import { connection } from "next/server";
import { cache } from "react";
import { db } from "@/db";
import { visibleNotification } from "@/lib/access/blocks";
import { notices, notifications } from "@/db/schema";
import { NOTIFICATION_FILTERS, type NotificationFilter } from "@/components/notifications/constants";

function filterWhere(userId: string, filter: NotificationFilter) {
  const types = NOTIFICATION_FILTERS.find((f) => f.value === filter)?.types;
  return and(eq(notifications.userId, userId), visibleNotification(userId), types ? inArray(notifications.type, [...types]) : undefined);
}

export type NotificationRow = {
  id: string;
  type: string;
  title: string;
  body: string;
  href: string | null;
  imageUrl: string | null;
  readAt: Date | null;
  createdAt: Date;
};

/** 최신순 알림. limit+1개를 읽어 더 있는지 함께 돌려준다. */
export async function listNotifications(userId: string, filter: NotificationFilter, limit: number) {
  await connection();
  const rows = await db
    .select({
      id: notifications.id,
      type: notifications.type,
      title: notifications.title,
      body: notifications.body,
      href: notifications.href,
      imageUrl: notifications.imageUrl,
      readAt: notifications.readAt,
      createdAt: notifications.createdAt,
    })
    .from(notifications)
    .where(filterWhere(userId, filter))
    .orderBy(desc(notifications.createdAt), desc(notifications.id))
    .limit(limit + 1);
  return { items: rows.slice(0, limit) as NotificationRow[], hasMore: rows.length > limit };
}

export async function countUnreadNotifications(userId: string) {
  await connection();
  const [row] = await db
    .select({ value: count() })
    .from(notifications)
    .where(and(eq(notifications.userId, userId), visibleNotification(userId), isNull(notifications.readAt)));
  return row?.value ?? 0;
}

// ── 공지 ────────────────────────────────────────────────────────────────

const visibleNotice = () => and(eq(notices.published, true), lte(notices.publishedAt, new Date()));

/** 고정 공지 먼저, 그다음 최신순 */
export async function listNotices(limit: number) {
  await connection();
  const rows = await db
    .select({
      id: notices.id,
      category: notices.category,
      title: notices.title,
      pinned: notices.pinned,
      publishedAt: notices.publishedAt,
    })
    .from(notices)
    .where(visibleNotice())
    .orderBy(desc(notices.pinned), desc(notices.publishedAt))
    .limit(limit + 1);
  return { items: rows.slice(0, limit), hasMore: rows.length > limit };
}

/** 메타데이터와 본문이 같은 요청에서 한 번만 읽도록 cache로 감싼다. */
export const getNotice = cache(async (id: string) => {
  await connection();
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const [row] = await db
    .select({
      id: notices.id,
      category: notices.category,
      title: notices.title,
      body: notices.body,
      pinned: notices.pinned,
      publishedAt: notices.publishedAt,
      updatedAt: notices.updatedAt,
    })
    .from(notices)
    .where(and(eq(notices.id, id), visibleNotice()));
  return row ?? null;
});
