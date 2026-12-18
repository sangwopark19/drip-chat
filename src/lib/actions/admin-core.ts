import "server-only";
import { and, count, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { revokeMobileSessions } from "@/lib/mobile/auth/session";
import { characters, comments, imageGenerations, postComments, posts, reports, session, user } from "@/db/schema";
import { REPORT_TARGET_LABEL, type ReportTarget } from "@/lib/moderation";
import { notify } from "@/lib/notifications";
import { queueStorageDeletion } from "@/lib/storage-cleanup";
import { sendSuspensionNotice } from "@/lib/suspension";
import { DAY_MS, firstIssue, logAdminAction } from "./admin-guard";
import { MODERATION_LABEL, PERMANENT_SUSPEND_DAYS } from "./admin-options";
import { fail, ok, type ActionResult } from "./result";

/*
 * 여러 관리자 액션이 함께 쓰는 변경 로직. "use server" 파일이 아니므로 클라이언트에서 직접 호출할 수 없다.
 * 호출하는 액션이 관리자 권한을 먼저 확인한다.
 */

type Admin = { id: string; name: string };

// ── 이용 정지 ───────────────────────────────────────────────────────────

const suspendSchema = z.object({
  targetId: z.string().trim().min(1).max(100),
  days: z.number().int().min(1).max(PERMANENT_SUSPEND_DAYS),
  reason: z.string().trim().min(1, "정지 사유를 입력하세요").max(200, "사유는 200자 이하로 입력하세요"),
});

/** 정지 결과. mailed가 false면 통지 메일이 나가지 않았으니 운영자가 직접 보낸다 */
export type Suspended = { until: Date; mailed: boolean };

/**
 * 기간·사유를 정해 이용을 정지하고, 로그인 세션을 모두 끊는다.
 * 정지한 뒤 사유·기간·이의신청 방법을 가입 메일과 알림으로 알린다(이용약관 '이용 제한'). 통지가 실패해도 정지는 그대로 둔다.
 */
export async function suspendAccount(adminId: string, input: z.input<typeof suspendSchema>): Promise<ActionResult<Suspended>> {
  const parsed = suspendSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssue(parsed.error));
  const { targetId, days, reason } = parsed.data;
  if (targetId === adminId) return fail("본인 계정은 정지할 수 없어요");
  const [target] = await db.select({ role: user.role, email: user.email }).from(user).where(eq(user.id, targetId));
  if (!target) return fail("사용자를 찾을 수 없어요");
  if (target.role === "admin") return fail("관리자 계정은 정지할 수 없어요. 먼저 역할을 일반 사용자로 바꾸세요");

  const until = new Date(Date.now() + days * DAY_MS);
  await db.transaction(async (tx) => {
    await tx.update(user).set({ suspendedUntil: until, suspendReason: reason }).where(eq(user.id, targetId));
    // Better Auth 세션을 지워 모든 기기에서 즉시 로그아웃시킨다.
    await tx.delete(session).where(eq(session.userId, targetId));
    await revokeMobileSessions(tx, targetId);
  });
  const mailed = await sendSuspensionNotice(adminId, { targetId, email: target.email, days, reason, until });
  return ok({ until, mailed });
}

// ── 신고 처리 ───────────────────────────────────────────────────────────

/** 같은 대상의 열린 신고를 한꺼번에 처리하고 신고자에게 결과를 알린다. 처리한 건수를 돌려준다. */
export async function closeReports(
  admin: Admin,
  targetType: ReportTarget,
  targetId: string,
  status: "resolved" | "dismissed",
  note: string,
) {
  const rows = await db
    .update(reports)
    .set({ status, adminNote: note.slice(0, 500), handledBy: admin.id, handledAt: new Date() })
    .where(and(eq(reports.targetType, targetType), eq(reports.targetId, targetId), eq(reports.status, "open")))
    .returning({ reporterId: reports.reporterId });

  const label = REPORT_TARGET_LABEL[targetType];
  const message =
    status === "resolved"
      ? {
          title: `신고하신 ${label}에 조치를 했어요`,
          body: "운영 정책에 따라 처리했어요. 더 안전한 공간을 만드는 데 힘을 보태 주셔서 감사해요.",
        }
      : {
          title: `신고하신 ${label} 검토 결과를 알려 드려요`,
          body: "검토 결과 운영 정책 위반을 확인하지 못했어요. 그래도 알려 주셔서 감사해요.",
        };
  for (const reporterId of new Set(rows.map((r) => r.reporterId))) {
    await notify(reporterId, { type: "system", ...message });
  }
  return rows.length;
}

// ── 캐릭터 ──────────────────────────────────────────────────────────────

export async function moderateCharacterCore(
  admin: Admin,
  characterId: string,
  moderation: "ok" | "hidden" | "violated",
  reason: string,
): Promise<ActionResult> {
  const [row] = await db
    .select({ id: characters.id, name: characters.name, creatorId: characters.creatorId })
    .from(characters)
    .where(eq(characters.id, characterId));
  if (!row) return fail("캐릭터를 찾을 수 없어요");
  await db.update(characters).set({ moderation }).where(eq(characters.id, characterId));
  await logAdminAction(admin, "character", characterId, `운영 상태 → ${MODERATION_LABEL[moderation]}`, reason);
  await notify(
    row.creatorId,
    moderation === "ok"
      ? { type: "system", title: `'${row.name}' 캐릭터가 다시 정상 공개돼요`, href: `/character/${row.id}` }
      : {
          type: "system",
          title:
            moderation === "hidden"
              ? `'${row.name}' 캐릭터가 운영 정책에 따라 숨김 처리되었어요`
              : `'${row.name}' 캐릭터가 정책 위반으로 대화가 제한되었어요`,
          body: reason || "자세한 내용은 고객센터로 문의해 주세요.",
          href: `/character/${row.id}`,
        },
  );
  return ok(undefined);
}

export async function softDeleteCharacterCore(admin: Admin, characterId: string, reason: string): Promise<ActionResult> {
  const [row] = await db
    .select({ id: characters.id, name: characters.name, creatorId: characters.creatorId })
    .from(characters)
    .where(eq(characters.id, characterId));
  if (!row) return fail("캐릭터를 찾을 수 없어요");
  await db.update(characters).set({ status: "deleted" }).where(eq(characters.id, characterId));
  await logAdminAction(admin, "character", characterId, "삭제", reason);
  await notify(row.creatorId, {
    type: "system",
    title: `'${row.name}' 캐릭터가 운영 정책에 따라 삭제되었어요`,
    body: reason || "자세한 내용은 고객센터로 문의해 주세요.",
  });
  return ok(undefined);
}

// ── 댓글·게시글·이미지 ──────────────────────────────────────────────────

export async function deleteCommentCore(commentId: string): Promise<ActionResult<{ authorId: string }>> {
  const [row] = await db
    .select({ id: comments.id, userId: comments.userId, characterId: comments.characterId })
    .from(comments)
    .where(eq(comments.id, commentId));
  if (!row) return fail("댓글을 찾을 수 없어요");
  const [replies] = await db.select({ value: count() }).from(comments).where(eq(comments.parentId, commentId));
  await db.delete(comments).where(eq(comments.id, commentId));
  await db
    .update(characters)
    .set({ commentCount: sql`greatest(${characters.commentCount} - ${1 + (replies?.value ?? 0)}, 0)` })
    .where(eq(characters.id, row.characterId));
  return ok({ authorId: row.userId });
}

export async function deletePostCommentCore(commentId: string): Promise<ActionResult<{ authorId: string }>> {
  const [row] = await db
    .delete(postComments)
    .where(eq(postComments.id, commentId))
    .returning({ userId: postComments.userId, postId: postComments.postId });
  if (!row) return fail("게시글 댓글을 찾을 수 없어요");
  await db
    .update(posts)
    .set({ commentCount: sql`greatest(${posts.commentCount} - 1, 0)` })
    .where(eq(posts.id, row.postId));
  return ok({ authorId: row.userId });
}

export async function setPostModerationCore(postId: string, moderation: "ok" | "hidden"): Promise<ActionResult<{ authorId: string }>> {
  const [row] = await db.update(posts).set({ moderation }).where(eq(posts.id, postId)).returning({ authorId: posts.authorId });
  if (!row) return fail("게시글을 찾을 수 없어요");
  return ok({ authorId: row.authorId });
}

export async function deletePostCore(postId: string): Promise<ActionResult<{ authorId: string }>> {
  const [row] = await db.delete(posts).where(eq(posts.id, postId)).returning({ authorId: posts.authorId, images: posts.images });
  if (!row) return fail("게시글을 찾을 수 없어요");
  await queueStorageDeletion(db, row.images);
  return ok({ authorId: row.authorId });
}

export async function deleteImageCore(imageId: string): Promise<ActionResult<{ authorId: string }>> {
  const [row] = await db
    .delete(imageGenerations)
    .where(eq(imageGenerations.id, imageId))
    .returning({ userId: imageGenerations.userId, url: imageGenerations.url });
  if (!row) return fail("이미지를 찾을 수 없어요");
  await queueStorageDeletion(db, [row.url]);
  return ok({ authorId: row.userId });
}

/** 신고 대상의 작성자(정지 대상) ID. 대화 메시지는 작성자를 정하지 않는다. */
export async function reportTargetAuthor(targetType: ReportTarget, targetId: string): Promise<string | null> {
  const isUuid = z.string().uuid().safeParse(targetId).success;
  if (targetType === "user") return targetId;
  if (!isUuid) return null;
  const first = <T extends { id: string }>(rows: T[]) => rows[0]?.id ?? null;
  switch (targetType) {
    case "character":
      return first(await db.select({ id: characters.creatorId }).from(characters).where(eq(characters.id, targetId)));
    case "comment":
      return first(await db.select({ id: comments.userId }).from(comments).where(eq(comments.id, targetId)));
    case "post":
      return first(await db.select({ id: posts.authorId }).from(posts).where(eq(posts.id, targetId)));
    case "post_comment":
      return first(await db.select({ id: postComments.userId }).from(postComments).where(eq(postComments.id, targetId)));
    case "image":
      return first(await db.select({ id: imageGenerations.userId }).from(imageGenerations).where(eq(imageGenerations.id, targetId)));
    default:
      return null;
  }
}
