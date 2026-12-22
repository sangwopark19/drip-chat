"use server";

import { and, asc, eq, sql } from "drizzle-orm";
import { refresh } from "next/cache";
import { after } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import { characters, chatRooms, messages, tagRequests, tags } from "@/db/schema";
import { REPORT_TARGETS, type ReportTarget } from "@/lib/moderation";
import { notify } from "@/lib/notifications";
import { announceCharacter } from "@/lib/review";
import { BOOST_DAYS, firstPublicAt } from "@/lib/creator-rates";
import { maybeEnrollFounding } from "@/lib/founding";
import { discoverTabsMemo, setSetting } from "@/lib/settings";
import { normalizeTag } from "@/lib/validation/character";
import {
  closeReports,
  deleteCommentCore,
  deleteImageCore,
  deletePostCommentCore,
  deletePostCore,
  moderateCharacterCore,
  reportTargetAuthor,
  setPostModerationCore,
  softDeleteCharacterCore,
  suspendAccount,
} from "./admin-core";
import { currentAdmin, NOT_ADMIN, logAdminAction } from "./admin-guard";
import { VISIBILITY_LABEL } from "./admin-options";
import { fail, ok, type ActionResult } from "./result";

const uuid = z.string().uuid();
const note = z.string().trim().max(300, "사유는 300자 이하로 입력하세요");
const requiredNote = note.min(1, "사유를 입력하세요");

// ── 캐릭터 조치 ─────────────────────────────────────────────────────────

export async function moderateCharacter(id: string, moderation: "ok" | "hidden" | "violated", reason: string): Promise<ActionResult> {
  const admin = await currentAdmin();
  if (!admin) return fail(NOT_ADMIN);
  const parsed = z
    .object({ id: uuid, moderation: z.enum(["ok", "hidden", "violated"]), reason: moderation === "ok" ? note : requiredNote })
    .safeParse({ id, moderation, reason });
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "잘못된 요청입니다");
  const result = await moderateCharacterCore(admin, parsed.data.id, parsed.data.moderation, parsed.data.reason);
  if (result.ok) refresh();
  return result;
}

const flagSchema = z
  .object({
    isAdult: z.boolean().optional(),
    visibility: z.enum(["public", "private", "link"]).optional(),
    isOfficial: z.boolean().optional(),
    isExclusive: z.boolean().optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), "변경할 항목이 없어요");

/** 성인 지정·공개 범위·공식·드립 온리를 운영자가 바꾼다. 제작자에게 알린다. */
export async function updateCharacterFlags(id: string, patch: z.input<typeof flagSchema>, reason: string): Promise<ActionResult> {
  const admin = await currentAdmin();
  if (!admin) return fail(NOT_ADMIN);
  if (!uuid.safeParse(id).success) return fail("잘못된 요청입니다");
  const parsed = flagSchema.safeParse(patch);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "잘못된 요청입니다");
  const why = note.safeParse(reason);
  if (!why.success) return fail(why.error.issues[0]?.message ?? "잘못된 사유입니다");

  const [row] = await db
    .select({
      id: characters.id,
      name: characters.name,
      creatorId: characters.creatorId,
      isExclusive: characters.isExclusive,
      status: characters.status,
      publishedAt: characters.publishedAt,
    })
    .from(characters)
    .where(eq(characters.id, id));
  if (!row) return fail("캐릭터를 찾을 수 없어요");

  const p = parsed.data;
  const changes: string[] = [];
  if (p.isAdult !== undefined) changes.push(p.isAdult ? "성인 지정" : "성인 해제");
  if (p.visibility) changes.push(VISIBILITY_LABEL[p.visibility]);
  if (p.isOfficial !== undefined) changes.push(p.isOfficial ? "공식 지정" : "공식 해제");
  if (p.isExclusive !== undefined) changes.push(p.isExclusive ? "아른 온리 지정" : "아른 온리 해제");
  const summary = changes.join(", ");

  await db
    .update(characters)
    .set({
      ...p,
      ...(p.isExclusive === undefined || p.isExclusive === row.isExclusive
        ? {}
        : { exclusiveSince: p.isExclusive ? new Date() : null }),
      publishedAt: firstPublicAt(row.publishedAt, row.status === "published" && p.visibility === "public", new Date()),
    })
    .where(eq(characters.id, id));
  await logAdminAction(admin, "character", id, summary, why.data);
  await notify(row.creatorId, {
    type: "system",
    title: `운영자가 '${row.name}' 캐릭터 설정을 바꿨어요`,
    body: `${summary}${why.data ? ` · ${why.data}` : ""}`,
    href: `/character/${row.id}`,
  });
  refresh();
  return ok(undefined);
}

/** 신작 런칭 부스트(정책안 v2.8 3.4)를 켜거나 끈다. 켜면 BOOST_DAYS일 뒤 끝나고 제작자에게 알린다. */
export async function setCharacterBoost(id: string, on: boolean, reason: string): Promise<ActionResult> {
  const admin = await currentAdmin();
  if (!admin) return fail(NOT_ADMIN);
  if (!uuid.safeParse(id).success) return fail("잘못된 요청입니다");
  const why = note.safeParse(reason);
  if (!why.success) return fail(why.error.issues[0]?.message ?? "잘못된 사유입니다");
  const until = on ? new Date(Date.now() + BOOST_DAYS * 86_400_000) : null;
  const [row] = await db
    .update(characters)
    .set({ boostUntil: until })
    .where(eq(characters.id, id))
    .returning({ id: characters.id, name: characters.name, creatorId: characters.creatorId });
  if (!row) return fail("캐릭터를 찾을 수 없어요");
  await logAdminAction(admin, "character", id, on ? `신작 부스트 ${BOOST_DAYS}일` : "신작 부스트 끔", why.data);
  if (on) {
    await notify(row.creatorId, {
      type: "reward",
      title: `'${row.name}' 캐릭터가 신작 부스트에 선정됐어요`,
      body: `${BOOST_DAYS}일 동안 홈 추천 영역에 보여요.`,
      href: `/character/${row.id}`,
    });
  }
  refresh();
  return ok(undefined);
}

/** 등록 심사 승인·반려. 결과를 제작자에게 알린다. */
export async function reviewCharacter(id: string, decision: "approved" | "rejected", reason: string): Promise<ActionResult> {
  const admin = await currentAdmin();
  if (!admin) return fail(NOT_ADMIN);
  const parsed = z
    .object({ id: uuid, decision: z.enum(["approved", "rejected"]), reason: decision === "rejected" ? requiredNote : note })
    .safeParse({ id, decision, reason });
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "잘못된 요청입니다");
  const [row] = await db
    .select({ id: characters.id, name: characters.name, creatorId: characters.creatorId, visibility: characters.visibility })
    .from(characters)
    .where(eq(characters.id, parsed.data.id));
  if (!row) return fail("캐릭터를 찾을 수 없어요");

  const approved = parsed.data.decision === "approved";
  const why = parsed.data.reason;
  await db
    .update(characters)
    .set({
      reviewStatus: parsed.data.decision,
      // 제작자에게는 반려 사유만 보여 준다.
      reviewNote: approved ? "" : why,
    })
    .where(eq(characters.id, row.id));
  await logAdminAction(admin, "character", row.id, `심사 ${approved ? "승인" : "반려"}`, why);
  // 수동 승인도 자동 승인과 같이 팔로워에게 새 캐릭터를 알리고, 파운딩 선착순 모집 기간이면 제작자를 받는다(전체 공개만, lib/founding.ts).
  if (approved) {
    after(async () => {
      await announceCharacter(row.id);
      if (row.visibility === "public") await maybeEnrollFounding(row.creatorId);
    });
  }
  await notify(row.creatorId, {
    type: "system",
    title: approved ? `'${row.name}' 캐릭터 심사가 승인되었어요` : `'${row.name}' 캐릭터 심사가 반려되었어요`,
    body: approved ? "이제 설정한 공개 범위로 노출돼요." : `반려 사유: ${why} 내용을 고친 뒤 다시 등록하면 재심사해요.`,
    href: approved ? `/character/${row.id}` : `/character/${row.id}/edit`,
  });
  refresh();
  return ok(undefined);
}

export async function softDeleteCharacter(id: string, reason: string): Promise<ActionResult> {
  const admin = await currentAdmin();
  if (!admin) return fail(NOT_ADMIN);
  const parsed = z.object({ id: uuid, reason: requiredNote }).safeParse({ id, reason });
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "잘못된 요청입니다");
  const result = await softDeleteCharacterCore(admin, parsed.data.id, parsed.data.reason);
  if (result.ok) refresh();
  return result;
}

/** 삭제한 캐릭터를 되살린다. 전체 공개한 적이 있으면 공개, 아니면 임시 저장 상태로 (비공개·링크 공개로만 등록했던 작품은 제작자가 다시 등록한다) */
export async function restoreCharacter(id: string, reason: string): Promise<ActionResult> {
  const admin = await currentAdmin();
  if (!admin) return fail(NOT_ADMIN);
  const parsed = z.object({ id: uuid, reason: note }).safeParse({ id, reason });
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "잘못된 요청입니다");
  const [row] = await db
    .select({ publishedAt: characters.publishedAt, status: characters.status })
    .from(characters)
    .where(eq(characters.id, parsed.data.id));
  if (!row) return fail("캐릭터를 찾을 수 없어요");
  if (row.status !== "deleted") return fail("삭제된 캐릭터가 아니에요");
  await db
    .update(characters)
    .set({
      status: row.publishedAt ? "published" : "draft",
    })
    .where(eq(characters.id, parsed.data.id));
  await logAdminAction(admin, "character", parsed.data.id, "복구", parsed.data.reason);
  refresh();
  return ok(undefined);
}

// ── 신고 ────────────────────────────────────────────────────────────────

const targetSchema = z.object({ targetType: z.enum(REPORT_TARGETS), targetId: z.string().trim().min(1).max(100) });

/** 같은 대상의 열린 신고를 처리 완료(조치함) 또는 기각으로 닫는다. */
export async function closeReportGroup(
  targetType: ReportTarget,
  targetId: string,
  status: "resolved" | "dismissed",
  adminNote: string,
): Promise<ActionResult<{ count: number }>> {
  const admin = await currentAdmin();
  if (!admin) return fail(NOT_ADMIN);
  const target = targetSchema.safeParse({ targetType, targetId });
  const parsedStatus = z.enum(["resolved", "dismissed"]).safeParse(status);
  const parsedNote = note.safeParse(adminNote);
  if (!target.success || !parsedStatus.success) return fail("잘못된 요청입니다");
  if (!parsedNote.success) return fail(parsedNote.error.issues[0]?.message ?? "메모가 너무 길어요");
  const n = await closeReports(admin, target.data.targetType, target.data.targetId, parsedStatus.data, parsedNote.data);
  if (n === 0) return fail("이미 처리된 신고예요");
  refresh();
  return ok({ count: n });
}

export type QuickAction = "hide" | "violate" | "delete";

const QUICK_LABEL: Record<QuickAction, string> = { hide: "숨김", violate: "정책 위반 처리", delete: "삭제" };

/** 신고 대상에 바로 조치(숨김·위반·삭제)하고 열린 신고를 처리 완료로 닫는다. */
export async function reportQuickAction(
  targetType: ReportTarget,
  targetId: string,
  action: QuickAction,
  reason: string,
): Promise<ActionResult<{ count: number }>> {
  const admin = await currentAdmin();
  if (!admin) return fail(NOT_ADMIN);
  const target = targetSchema.safeParse({ targetType, targetId });
  const parsedAction = z.enum(["hide", "violate", "delete"]).safeParse(action);
  const why = requiredNote.safeParse(reason);
  if (!target.success || !parsedAction.success) return fail("잘못된 요청입니다");
  if (!why.success) return fail(why.error.issues[0]?.message ?? "사유를 입력하세요");
  const { targetType: type, targetId: tid } = target.data;
  const act = parsedAction.data;
  const isUuid = uuid.safeParse(tid).success;

  let result: ActionResult<unknown> = fail("이 대상에는 쓸 수 없는 조치예요");
  if (type === "character" && isUuid) {
    if (act === "delete") result = await softDeleteCharacterCore(admin, tid, why.data);
    else result = await moderateCharacterCore(admin, tid, act === "hide" ? "hidden" : "violated", why.data);
  } else if (type === "message") {
    // 대화 메시지는 해당 캐릭터를 숨기거나 위반 처리한다.
    const [m] = await db
      .select({ characterId: chatRooms.characterId })
      .from(messages)
      .innerJoin(chatRooms, eq(chatRooms.id, messages.roomId))
      .where(eq(messages.id, tid));
    if (!m) result = fail("메시지를 찾을 수 없어요");
    else if (act !== "delete") result = await moderateCharacterCore(admin, m.characterId, act === "hide" ? "hidden" : "violated", why.data);
  } else if (type === "comment" && isUuid && act === "delete") result = await deleteCommentCore(tid);
  else if (type === "post_comment" && isUuid && act === "delete") result = await deletePostCommentCore(tid);
  else if (type === "post" && isUuid && act === "hide") result = await setPostModerationCore(tid, "hidden");
  else if (type === "post" && isUuid && act === "delete") result = await deletePostCore(tid);
  else if (type === "image" && isUuid && act === "delete") result = await deleteImageCore(tid);
  if (!result.ok) return result;

  const n = await closeReports(admin, type, tid, "resolved", `${QUICK_LABEL[act]}: ${why.data}`);
  refresh();
  return ok({ count: n });
}

/** 신고 대상의 작성자를 정지하고 열린 신고를 처리 완료로 닫는다. */
export async function reportSuspendAuthor(
  targetType: ReportTarget,
  targetId: string,
  days: number,
  reason: string,
): Promise<ActionResult<{ count: number; mailed: boolean }>> {
  const admin = await currentAdmin();
  if (!admin) return fail(NOT_ADMIN);
  const target = targetSchema.safeParse({ targetType, targetId });
  if (!target.success) return fail("잘못된 요청입니다");
  const authorId = await reportTargetAuthor(target.data.targetType, target.data.targetId);
  if (!authorId) return fail("정지할 작성자를 찾을 수 없어요");
  const suspended = await suspendAccount(admin.id, { targetId: authorId, days, reason });
  if (!suspended.ok) return suspended;
  const n = await closeReports(admin, target.data.targetType, target.data.targetId, "resolved", `작성자 이용 정지 ${days}일: ${reason}`);
  refresh();
  return ok({ count: n, mailed: suspended.data.mailed });
}

// ── 태그 ────────────────────────────────────────────────────────────────

async function nextPrimaryOrder() {
  const [row] = await db
    .select({ max: sql<number>`coalesce(max(${tags.sortOrder}), 0)::int` })
    .from(tags)
    .where(eq(tags.isPrimary, true));
  return (row?.max ?? 0) + 10;
}

/** 태그 이름으로 대표 태그를 추가한다. 없는 태그면 새로 만든다. */
export async function addPrimaryTag(rawName: string): Promise<ActionResult> {
  if (!(await currentAdmin())) return fail(NOT_ADMIN);
  const name = normalizeTag(String(rawName ?? ""));
  if (!name) return fail("태그 이름을 입력하세요");
  const sortOrder = await nextPrimaryOrder();
  await db
    .insert(tags)
    .values({ name, isPrimary: true, sortOrder })
    .onConflictDoUpdate({ target: tags.name, set: { isPrimary: true, sortOrder } });
  refresh();
  return ok(undefined);
}

export async function setTagPrimary(tagId: string, isPrimary: boolean): Promise<ActionResult> {
  if (!(await currentAdmin())) return fail(NOT_ADMIN);
  if (!uuid.safeParse(tagId).success) return fail("잘못된 요청입니다");
  const sortOrder = isPrimary ? await nextPrimaryOrder() : 0;
  const [row] = await db
    .update(tags)
    .set({ isPrimary: Boolean(isPrimary), sortOrder })
    .where(eq(tags.id, tagId))
    .returning({ id: tags.id });
  if (!row) return fail("태그를 찾을 수 없어요");
  refresh();
  return ok(undefined);
}

/** 탐색 탭 줄 맨 끝에 고정할 이벤트 태그. 이미 있는 태그만 고를 수 있고, 빈 값이면 고정 탭을 없앤다. */
export async function savePinnedTag(rawName: string): Promise<ActionResult> {
  if (!(await currentAdmin())) return fail(NOT_ADMIN);
  const name = normalizeTag(String(rawName ?? ""));
  if (name) {
    const [row] = await db.select({ id: tags.id }).from(tags).where(eq(tags.name, name));
    if (!row) return fail(`#${name} 태그가 없어요. 캐릭터에 쓰인 태그 이름을 입력하세요`);
  }
  await setSetting("pinnedTag", name);
  discoverTabsMemo.clear();
  refresh();
  return ok(undefined);
}

/** 대표 태그 순서를 한 칸 옮긴다. 순서는 10 단위로 다시 매긴다. */
export async function moveTag(tagId: string, direction: -1 | 1): Promise<ActionResult> {
  if (!(await currentAdmin())) return fail(NOT_ADMIN);
  if (!uuid.safeParse(tagId).success || (direction !== -1 && direction !== 1)) return fail("잘못된 요청입니다");
  const list = await db
    .select({ id: tags.id })
    .from(tags)
    .where(eq(tags.isPrimary, true))
    .orderBy(asc(tags.sortOrder), asc(tags.name));
  const index = list.findIndex((t) => t.id === tagId);
  const swap = index + direction;
  if (index < 0 || swap < 0 || swap >= list.length) return ok(undefined);
  [list[index], list[swap]] = [list[swap], list[index]];
  await db.transaction(async (tx) => {
    for (const [i, t] of list.entries()) await tx.update(tags).set({ sortOrder: (i + 1) * 10 }).where(eq(tags.id, t.id));
  });
  refresh();
  return ok(undefined);
}

/** 태그 제안 승인(태그 생성, 대표 태그 지정 선택)·반려. 제안자에게 알린다. */
export async function reviewTagRequest(
  requestId: string,
  decision: "approved" | "rejected",
  makePrimary: boolean,
  reason: string,
): Promise<ActionResult> {
  if (!(await currentAdmin())) return fail(NOT_ADMIN);
  const parsed = z
    .object({ requestId: uuid, decision: z.enum(["approved", "rejected"]), makePrimary: z.boolean(), reason: note })
    .safeParse({ requestId, decision, makePrimary, reason });
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "잘못된 요청입니다");
  const [row] = await db
    .update(tagRequests)
    .set({ status: parsed.data.decision, reviewedAt: new Date() })
    .where(and(eq(tagRequests.id, parsed.data.requestId), eq(tagRequests.status, "pending")))
    .returning({ userId: tagRequests.userId, name: tagRequests.name });
  if (!row) return fail("이미 처리된 제안이에요");

  const name = normalizeTag(row.name);
  if (parsed.data.decision === "approved" && name) {
    if (parsed.data.makePrimary) {
      const sortOrder = await nextPrimaryOrder();
      await db
        .insert(tags)
        .values({ name, isPrimary: true, sortOrder })
        .onConflictDoUpdate({ target: tags.name, set: { isPrimary: true, sortOrder } });
    } else {
      await db.insert(tags).values({ name }).onConflictDoNothing();
    }
  }
  await notify(row.userId, {
    type: "system",
    title: parsed.data.decision === "approved" ? `제안하신 #${name} 태그가 추가되었어요` : `제안하신 #${name} 태그는 반영하지 않기로 했어요`,
    body:
      parsed.data.decision === "approved"
        ? "이제 캐릭터에 이 태그를 달 수 있어요. 좋은 제안 감사해요."
        : parsed.data.reason || "비슷한 태그가 있거나 운영 기준에 맞지 않아요. 제안해 주셔서 감사해요.",
  });
  refresh();
  return ok(undefined);
}
