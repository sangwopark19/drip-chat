"use server";

import { and, eq, inArray, isNull } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { notifications, user } from "@/db/schema";
import { hasUnreadNotice } from "@/lib/notifications";
import { getCurrentUser } from "@/lib/session";
import { fail, ok, type ActionResult } from "./result";

const idSchema = z.string().uuid();
const idsSchema = z.array(idSchema).min(1).max(200);

/** 알림 하나를 읽음 처리한다. 이미 읽었으면 아무것도 하지 않는다. */
export async function markNotificationRead(id: string): Promise<ActionResult> {
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");
  if (!idSchema.safeParse(id).success) return fail("잘못된 요청입니다");
  const updated = await db
    .update(notifications)
    .set({ readAt: new Date() })
    .where(and(eq(notifications.id, id), eq(notifications.userId, current.id), isNull(notifications.readAt)))
    .returning({ id: notifications.id });
  if (updated.length) refresh();
  return ok(undefined);
}

export async function markAllNotificationsRead(): Promise<ActionResult<{ count: number }>> {
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");
  const updated = await db
    .update(notifications)
    .set({ readAt: new Date() })
    .where(and(eq(notifications.userId, current.id), isNull(notifications.readAt)))
    .returning({ id: notifications.id });
  refresh();
  return ok({ count: updated.length });
}

export async function deleteNotifications(ids: string[]): Promise<ActionResult<{ count: number }>> {
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");
  const parsed = idsSchema.safeParse(ids);
  if (!parsed.success) return fail("삭제할 알림을 골라 주세요");
  const removed = await db
    .delete(notifications)
    .where(and(eq(notifications.userId, current.id), inArray(notifications.id, parsed.data)))
    .returning({ id: notifications.id });
  refresh();
  return ok({ count: removed.length });
}

export async function deleteAllNotifications(): Promise<ActionResult<{ count: number }>> {
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");
  const removed = await db.delete(notifications).where(eq(notifications.userId, current.id)).returning({ id: notifications.id });
  refresh();
  return ok({ count: removed.length });
}

/** 공지 목록·상세를 봤을 때 '새 공지' 표시를 끈다. 새 공지가 있을 때만 기록한다. */
export async function markNoticesSeen(): Promise<ActionResult> {
  const current = await getCurrentUser();
  if (!current) return ok(undefined);
  if (!(await hasUnreadNotice(current.lastNoticeReadAt))) return ok(undefined);
  await db.update(user).set({ lastNoticeReadAt: new Date() }).where(eq(user.id, current.id));
  refresh();
  return ok(undefined);
}
