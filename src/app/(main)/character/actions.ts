"use server";

import { and, desc, eq, inArray, lt, ne, sql } from "drizzle-orm";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import { aiModels, categories, characterDrafts, characters, characterTags, tagRequests, tags, type CharacterImage, type KeywordBook } from "@/db/schema";
import { fail, ok, type ActionResult } from "@/lib/actions/result";
import { checkBadges } from "@/lib/badges";
import { EXCLUSIVE_LOCK_DAYS } from "@/lib/config";
import { refreshCreatorGrade } from "@/lib/creator";
import { safeNext } from "@/components/auth/safe-next";
import { formatDate } from "@/lib/format";
import { checkImageUrls } from "@/lib/media-ownership";
import { isSuspended } from "@/lib/moderation";
import { rateLimit } from "@/lib/rate-limit";
import { reviewCharacter } from "@/lib/review";
import { getCurrentUser } from "@/lib/session";
import {
  checkDraft,
  draftFromCharacter,
  draftFromUnknown,
  DRAFT_LIMITS,
  isAdultLocked,
  normalizeTag,
  type CharacterDraft,
} from "@/lib/validation/character";

const uuid = z.uuid();

/** 사용자당 임시 저장 내역 보관 개수와 기간 */
const DRAFT_HISTORY_MAX = 50;
const DRAFT_HISTORY_DAYS = 365;
/** 공개 중인 캐릭터의 수정 초안 표시 (character_drafts.data 안의 메타 키) */
const REVISION_KEY = "_revision";
const REVISION_SQL = sql.raw(`'${REVISION_KEY}'`);

export type SaveResult = {
  id: string;
  /** saved: 캐릭터에 반영 / revision: 공개 캐릭터의 수정 초안으로만 저장 / published: 등록·수정 등록 */
  mode: "saved" | "revision" | "published";
  reviewStatus: string;
  exclusiveSince: string | null;
};

/**
 * 캐릭터 저장.
 * - publish=true: 필수 항목을 확인하고 공개 상태로 바꾼다(공개 중이면 수정 내용을 반영한다).
 *   공개·링크 공개면 등록 심사(pending)를 거친다.
 * - publish=false: 아직 등록 전이면 캐릭터에 저장하고, 공개 중인 캐릭터면 수정 초안으로만 남긴다.
 * 임시 저장할 때마다 임시 저장 내역(character_drafts)에 스냅샷을 남긴다.
 */
export async function saveCharacter(
  input: unknown,
  opts: { publish: boolean; id?: string },
): Promise<ActionResult<SaveResult>> {
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");
  if (isSuspended(current)) return fail("이용이 제한된 계정이에요");
  const publish = opts?.publish === true;
  const targetId = opts?.id;
  if (targetId !== undefined && !uuid.safeParse(targetId).success) return fail("잘못된 요청입니다");

  let existing:
    | {
        creatorId: string;
        status: string;
        visibility: string;
        publishedAt: Date | null;
        reviewStatus: string;
        isAdult: boolean;
        isExclusive: boolean;
        exclusiveSince: Date | null;
        images: CharacterImage[];
      }
    | undefined;
  if (targetId) {
    [existing] = await db
      .select({
        creatorId: characters.creatorId,
        status: characters.status,
        visibility: characters.visibility,
        publishedAt: characters.publishedAt,
        reviewStatus: characters.reviewStatus,
        isAdult: characters.isAdult,
        isExclusive: characters.isExclusive,
        exclusiveSince: characters.exclusiveSince,
        images: characters.images,
      })
      .from(characters)
      .where(eq(characters.id, targetId));
    if (!existing || existing.status === "deleted") return fail("캐릭터를 찾을 수 없습니다");
    if (existing.creatorId !== current.id && current.role !== "admin") return fail("수정 권한이 없습니다");
  }
  const wasPublished = existing?.status === "published";
  const ownerId = existing?.creatorId ?? current.id;

  // 공개 중인 캐릭터의 임시 저장은 실제 캐릭터를 바꾸지 않고 수정 초안으로만 남긴다.
  if (wasPublished && !publish && targetId && existing) {
    const checked = checkDraft(input, { publish: false });
    if (!checked.ok) return fail(checked.message);
    await saveSnapshot(ownerId, targetId, checked.data, { revision: true });
    refresh();
    return ok({
      id: targetId,
      mode: "revision",
      reviewStatus: existing.reviewStatus,
      exclusiveSince: existing.exclusiveSince?.toISOString() ?? null,
    });
  }

  const checked = checkDraft(input, { publish });
  if (!checked.ok) return fail(checked.message);
  const draft = checked.data;
  const willBePublished = publish || wasPublished;

  // 드립 온리는 설정 후 EXCLUSIVE_LOCK_DAYS 동안 끌 수 없다.
  const now = new Date();
  if (existing?.isExclusive && existing.exclusiveSince && !draft.isExclusive) {
    const unlockAt = new Date(existing.exclusiveSince.getTime() + EXCLUSIVE_LOCK_DAYS * 86_400_000);
    if (unlockAt > now) return fail(`드립 온리는 ${formatDate(unlockAt)}부터 해제할 수 있어요`);
  }
  const exclusiveSince = draft.isExclusive
    ? (existing?.isExclusive ? existing.exclusiveSince : null) ?? (willBePublished ? now : null)
    : null;

  // 성인 캐릭터는 성인 인증을 마친 제작자만 등록할 수 있다.
  // 등록된 성인 캐릭터는 제작자가 끌 수 없어서, 초안 값과 인증 상태에 관계없이 성인으로 둔다.
  const isAdult = isAdultLocked(existing, current.role) || (draft.isAdult && current.adultVerified);

  // 관리자가 아니면 이미지 주소의 출처(내 업로드·내 AI 이미지)와 성인 여부를 확인한다.
  if (current.role !== "admin") {
    const imageError = await checkImageUrls(
      ownerId,
      draft.images.map((i) => i.url),
      { adult: isAdult, existing: existing?.images.map((i) => i.url) },
    );
    if (imageError) return fail(imageError);
  }

  const [recommendedModel, categoryId] = await Promise.all([
    validModelId(draft.recommendedModel),
    validCategoryId(draft.categoryId),
  ]);

  // 공개·링크 공개로 등록(또는 다시 등록)하면 최신 내용으로 심사한다.
  const needsReview = publish && draft.visibility !== "private";
  const reviewStatus = needsReview ? "pending" : (existing?.reviewStatus ?? "approved");
  // 처음 전체 공개되는 순간에만 팔로워에게 알린다.
  const becamePublic = publish && draft.visibility === "public" && !(wasPublished && existing?.visibility === "public");

  const values = {
    name: draft.name,
    description: draft.description,
    systemPrompt: draft.systemPrompt,
    details: draft.details,
    // 대표 이미지(0번)는 항상 공개한다.
    images: draft.images.map((i, index) => ({
      id: i.id,
      url: i.url,
      emotion: i.emotion,
      ...(i.hidden && index > 0 ? { hidden: true } : {}),
      ...(i.code ? { code: i.code } : {}),
    })),
    scenarios: draft.scenarios,
    keywordBooks: draft.keywordBooks.map((b): KeywordBook => (b.title ? b : { id: b.id, keywords: b.keywords, content: b.content })),
    creatorComment: draft.creatorComment,
    categoryId,
    targetGender: draft.targetGender,
    visibility: draft.visibility,
    isAdult,
    recommendedModel,
    chatSettings: draft.chatSettings,
    voice: draft.voice,
    isExclusive: draft.isExclusive,
    exclusiveSince,
    nonCommercial: draft.nonCommercial,
    reviewStatus,
    ...(needsReview ? { reviewNote: "" } : {}),
  };

  const id = await db.transaction(async (tx) => {
    let characterId: string;
    if (targetId && existing) {
      await tx
        .update(characters)
        .set({
          ...values,
          status: publish ? "published" : existing.status,
          publishedAt: publish ? (existing.publishedAt ?? now) : existing.publishedAt,
        })
        .where(eq(characters.id, targetId));
      characterId = targetId;
    } else {
      const [row] = await tx
        .insert(characters)
        .values({
          ...values,
          creatorId: current.id,
          status: publish ? "published" : "draft",
          publishedAt: publish ? now : null,
        })
        .returning({ id: characters.id });
      characterId = row.id;
    }

    // 태그는 이름 기준으로 공유하고, 캐릭터와의 연결은 매번 새로 만든다.
    await tx.delete(characterTags).where(eq(characterTags.characterId, characterId));
    if (draft.tags.length) {
      await tx
        .insert(tags)
        .values(draft.tags.map((name) => ({ name })))
        .onConflictDoNothing();
      const rows = await tx.select({ id: tags.id, name: tags.name }).from(tags).where(inArray(tags.name, draft.tags));
      const idByName = new Map(rows.map((r) => [r.name, r.id]));
      const links = draft.tags.flatMap((name, sortOrder) => {
        const tagId = idByName.get(name);
        return tagId ? [{ characterId, tagId, sortOrder }] : [];
      });
      if (links.length) await tx.insert(characterTags).values(links);
    }

    // 수정 등록을 마치면 남아 있던 수정 초안은 반영된 것으로 본다.
    if (publish) {
      await tx
        .update(characterDrafts)
        .set({ data: sql`${characterDrafts.data} - ${REVISION_SQL}`, updatedAt: sql`${characterDrafts.updatedAt}` })
        .where(and(eq(characterDrafts.characterId, characterId), sql`${characterDrafts.data} ? ${REVISION_SQL}`));
    }
    return characterId;
  });

  if (!publish) await saveSnapshot(ownerId, id, draft, { revision: false });

  if (publish) {
    after(async () => {
      try {
        if (needsReview) await reviewCharacter(id, { announce: becamePublic });
        await checkBadges(ownerId, "character");
        await refreshCreatorGrade(ownerId);
      } catch (error) {
        console.error("[character] after publish", error);
      }
    });
  }

  refresh();
  return ok({
    id,
    mode: publish ? "published" : "saved",
    reviewStatus,
    exclusiveSince: exclusiveSince?.toISOString() ?? null,
  });
}

/** 임시 저장 스냅샷을 남기고 오래되거나 넘친 내역을 정리한다. */
async function saveSnapshot(userId: string, characterId: string | null, draft: CharacterDraft, opts: { revision: boolean }) {
  const data: Record<string, unknown> = { ...draft };
  if (opts.revision) data[REVISION_KEY] = true;
  await db.insert(characterDrafts).values({ userId, characterId, name: draft.name.slice(0, 40), data });
  const cutoff = new Date(Date.now() - DRAFT_HISTORY_DAYS * 86_400_000);
  await db.delete(characterDrafts).where(and(eq(characterDrafts.userId, userId), lt(characterDrafts.updatedAt, cutoff)));
  const overflow = await db
    .select({ id: characterDrafts.id })
    .from(characterDrafts)
    .where(eq(characterDrafts.userId, userId))
    .orderBy(desc(characterDrafts.updatedAt))
    .offset(DRAFT_HISTORY_MAX);
  if (overflow.length) {
    await db.delete(characterDrafts).where(
      inArray(
        characterDrafts.id,
        overflow.map((r) => r.id),
      ),
    );
  }
}

export type DraftSnapshotItem = {
  id: string;
  name: string;
  characterId: string | null;
  characterName: string | null;
  characterStatus: string | null;
  revision: boolean;
  updatedAt: string;
};

/** 내 임시 저장 내역 (최근 순) */
export async function listDraftSnapshots(): Promise<ActionResult<DraftSnapshotItem[]>> {
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");
  const rows = await db
    .select({
      id: characterDrafts.id,
      name: characterDrafts.name,
      characterId: characterDrafts.characterId,
      characterName: characters.name,
      characterStatus: characters.status,
      revision: sql<boolean>`coalesce((${characterDrafts.data}->>${REVISION_SQL})::boolean, false)`,
      updatedAt: characterDrafts.updatedAt,
    })
    .from(characterDrafts)
    .leftJoin(characters, eq(characters.id, characterDrafts.characterId))
    .where(eq(characterDrafts.userId, current.id))
    .orderBy(desc(characterDrafts.updatedAt))
    .limit(DRAFT_HISTORY_MAX);
  return ok(rows.map((r) => ({ ...r, updatedAt: r.updatedAt.toISOString() })));
}

/** 임시 저장 스냅샷 하나를 편집용 초안으로 */
export async function getDraftSnapshot(id: string): Promise<ActionResult<{ draft: CharacterDraft; characterId: string | null }>> {
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");
  if (!uuid.safeParse(id).success) return fail("잘못된 요청입니다");
  const [row] = await db
    .select({ data: characterDrafts.data, characterId: characterDrafts.characterId })
    .from(characterDrafts)
    .where(and(eq(characterDrafts.id, id), eq(characterDrafts.userId, current.id)));
  if (!row) return fail("임시 저장 내역을 찾을 수 없어요");
  return ok({ draft: draftFromUnknown(row.data), characterId: row.characterId });
}

export async function deleteDraftSnapshot(id: string): Promise<ActionResult> {
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");
  if (!uuid.safeParse(id).success) return fail("잘못된 요청입니다");
  const removed = await db
    .delete(characterDrafts)
    .where(and(eq(characterDrafts.id, id), eq(characterDrafts.userId, current.id)))
    .returning({ id: characterDrafts.id });
  if (!removed.length) return fail("임시 저장 내역을 찾을 수 없어요");
  refresh();
  return ok(undefined);
}

/** 공개 중인 캐릭터의 수정 초안을 버린다 (처음부터 수정) */
export async function discardRevision(characterId: string): Promise<ActionResult> {
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");
  if (!uuid.safeParse(characterId).success) return fail("잘못된 요청입니다");
  await db
    .update(characterDrafts)
    .set({ data: sql`${characterDrafts.data} - ${REVISION_SQL}`, updatedAt: sql`${characterDrafts.updatedAt}` })
    .where(
      and(
        eq(characterDrafts.characterId, characterId),
        eq(characterDrafts.userId, current.id),
        sql`${characterDrafts.data} ? ${REVISION_SQL}`,
      ),
    );
  refresh();
  return ok(undefined);
}

export type MyCharacterOption = {
  id: string;
  name: string;
  imageUrl: string | null;
  status: string;
  lorebookCount: number;
  updatedAt: string;
};

/** 캐릭터 불러오기·로어북 불러오기용 내 캐릭터 목록 (삭제 제외) */
export async function listMyCharacterOptions(): Promise<ActionResult<MyCharacterOption[]>> {
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");
  const rows = await db
    .select({
      id: characters.id,
      name: characters.name,
      imageUrl: sql<string | null>`${characters.images}->0->>'url'`,
      status: characters.status,
      lorebookCount: sql<number>`jsonb_array_length(${characters.keywordBooks})::int`,
      updatedAt: characters.updatedAt,
    })
    .from(characters)
    .where(and(eq(characters.creatorId, current.id), ne(characters.status, "deleted")))
    .orderBy(desc(characters.updatedAt))
    .limit(200);
  return ok(rows.map((r) => ({ ...r, updatedAt: r.updatedAt.toISOString() })));
}

/** 내 캐릭터 내용을 편집용 초안으로 (캐릭터 불러오기) */
export async function getMyCharacterDraft(id: string): Promise<ActionResult<CharacterDraft>> {
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");
  if (!uuid.safeParse(id).success) return fail("잘못된 요청입니다");
  const [row] = await db
    .select()
    .from(characters)
    .where(and(eq(characters.id, id), eq(characters.creatorId, current.id), ne(characters.status, "deleted")));
  if (!row) return fail("캐릭터를 찾을 수 없어요");
  const tagRows = await db
    .select({ name: tags.name })
    .from(characterTags)
    .innerJoin(tags, eq(tags.id, characterTags.tagId))
    .where(eq(characterTags.characterId, id))
    .orderBy(characterTags.sortOrder);
  return ok(draftFromCharacter({ ...row, tags: tagRows.map((t) => t.name) }));
}

/** 내 다른 캐릭터의 로어북 항목 */
export async function getMyLorebook(id: string): Promise<ActionResult<KeywordBook[]>> {
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");
  if (!uuid.safeParse(id).success) return fail("잘못된 요청입니다");
  const [row] = await db
    .select({ keywordBooks: characters.keywordBooks })
    .from(characters)
    .where(and(eq(characters.id, id), eq(characters.creatorId, current.id), ne(characters.status, "deleted")));
  if (!row) return fail("캐릭터를 찾을 수 없어요");
  return ok(row.keywordBooks);
}

const tagRequestSchema = z.object({
  name: z.string().max(100),
  reason: z.string().trim().max(DRAFT_LIMITS.tagRequestReason, `의견은 ${DRAFT_LIMITS.tagRequestReason}자까지 쓸 수 있어요`),
});

/** 원하는 대표 해시태그 제안 (운영자가 검토) */
export async function requestTag(input: { name: string; reason: string }): Promise<ActionResult> {
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");
  const parsed = tagRequestSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "입력값을 확인하세요");
  const name = normalizeTag(parsed.data.name).slice(0, DRAFT_LIMITS.tagRequestName);
  if (!name) return fail("제안할 태그 이름을 입력하세요");
  if (!(await rateLimit(`tag-request:${current.id}`, 10, 86_400))) return fail("태그 제안은 하루 10번까지 할 수 있어요");

  const [primary] = await db
    .select({ id: tags.id })
    .from(tags)
    .where(and(eq(tags.name, name), eq(tags.isPrimary, true)));
  if (primary) return fail("이미 대표 태그로 있어요");
  const [dup] = await db
    .select({ id: tagRequests.id })
    .from(tagRequests)
    .where(and(eq(tagRequests.userId, current.id), eq(tagRequests.name, name), eq(tagRequests.status, "pending")));
  if (dup) return fail("이미 제안한 태그예요. 검토가 끝날 때까지 기다려 주세요");

  await db.insert(tagRequests).values({ userId: current.id, name, reason: parsed.data.reason });
  return ok(undefined);
}

/**
 * 캐릭터 삭제 (제작자·관리자). 기존 대화방이 "삭제된 캐릭터"를 안내할 수 있도록 소프트 삭제한다.
 * redirectTo를 주면 삭제 후 그 경로로 이동한다(편집 화면처럼 삭제된 캐릭터를 보고 있던 경우).
 */
export async function deleteCharacter(id: string, opts: { redirectTo?: string } = {}): Promise<ActionResult> {
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");
  if (!uuid.safeParse(id).success) return fail("잘못된 요청입니다");
  const [row] = await db
    .select({ creatorId: characters.creatorId, status: characters.status })
    .from(characters)
    .where(eq(characters.id, id));
  if (!row || row.status === "deleted") return fail("캐릭터를 찾을 수 없습니다");
  if (row.creatorId !== current.id && current.role !== "admin") return fail("삭제 권한이 없습니다");

  await softDeleteCharacter(id);

  const target = opts?.redirectTo;
  if (typeof target === "string" && safeNext(target) === target) redirect(target);
  refresh();
  return ok(undefined);
}

/** 목록·검색에서 빼고 새 대화를 막는다. 대화방·댓글은 남겨 둔다. */
async function softDeleteCharacter(id: string) {
  await db
    .update(characters)
    .set({ status: "deleted", isExclusive: false, exclusiveSince: null })
    .where(eq(characters.id, id));
  await db
    .update(characterDrafts)
    .set({ data: sql`${characterDrafts.data} - ${REVISION_SQL}`, updatedAt: sql`${characterDrafts.updatedAt}` })
    .where(and(eq(characterDrafts.characterId, id), sql`${characterDrafts.data} ? ${REVISION_SQL}`));
}

async function validModelId(modelId: string | null) {
  if (!modelId) return null;
  const [row] = await db
    .select({ id: aiModels.id })
    .from(aiModels)
    .where(and(eq(aiModels.id, modelId), eq(aiModels.enabled, true)));
  return row?.id ?? null;
}

async function validCategoryId(categoryId: string | null) {
  if (!categoryId) return null;
  const [row] = await db.select({ id: categories.id }).from(categories).where(eq(categories.id, categoryId));
  return row?.id ?? null;
}
