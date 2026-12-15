"use server";

import { and, eq, ne, sql } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { characterDrafts, characters, characterTags } from "@/db/schema";
import { fail, ok, type ActionResult } from "@/lib/actions/result";
import { CHARACTER_NAME_MAX } from "@/lib/config";
import { CREATOR_IDENTITY_REQUIRED } from "@/lib/identity/policy";
import { getCurrentUser } from "@/lib/session";
import { draftFileUrls, queueStorageDeletion } from "@/lib/storage-cleanup";
import { lockOwnedWorld } from "@/lib/worlds/linked";

const uuid = z.uuid();

/**
 * 내 캐릭터 삭제: 제작자 본인만. 기존 대화방이 "삭제된 캐릭터"를 안내하고 운영자가 되살릴 수 있도록
 * 행은 남기고 status만 deleted로 바꾼다(목록·검색·새 대화에서 빠진다). 이미지 파일도 행과 함께 남는다.
 */
export async function deleteMyCharacter(id: string): Promise<ActionResult> {
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");
  if (!uuid.safeParse(id).success) return fail("잘못된 요청입니다");

  const removed = await db
    .update(characters)
    .set({ status: "deleted", isExclusive: false, exclusiveSince: null })
    .where(and(eq(characters.id, id), eq(characters.creatorId, current.id), ne(characters.status, "deleted")))
    .returning({ id: characters.id });
  if (removed.length === 0) return fail("캐릭터를 찾을 수 없어요");
  refresh();
  return ok(undefined);
}

/** 내 캐릭터를 임시 저장 상태의 새 캐릭터로 복제한다. */
export async function copyMyCharacter(id: string): Promise<ActionResult<{ id: string }>> {
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");
  if (!current.canCreateCharacter) return fail(CREATOR_IDENTITY_REQUIRED);
  if (!uuid.safeParse(id).success) return fail("잘못된 요청입니다");

  const [src] = await db
    .select()
    .from(characters)
    .where(and(eq(characters.id, id), eq(characters.creatorId, current.id), ne(characters.status, "deleted")));
  if (!src) return fail("캐릭터를 찾을 수 없어요");
  // 운영 조치(숨김·위반)를 받은 캐릭터를 복제해 조치를 피하지 못하게 한다.
  if (src.moderation !== "ok") return fail("운영 정책에 따라 조치된 캐릭터는 복사할 수 없어요");

  const suffix = " (복사)";
  const base = src.name.trim() || "이름 없는 캐릭터";
  const name = base.length + suffix.length > CHARACTER_NAME_MAX ? base.slice(0, CHARACTER_NAME_MAX - suffix.length) + suffix : base + suffix;

  const newId = await db.transaction(async (tx) => {
    // 원본을 읽은 뒤 세계관이 지워졌으면 연결 없이 복사한다(잠가 두어 복사가 끝날 때까지는 지우지 못한다).
    const worldId = src.worldId && (await lockOwnedWorld(tx, current.id, src.worldId)) ? src.worldId : null;
    const [row] = await tx
      .insert(characters)
      .values({
        creatorId: current.id,
        name,
        description: src.description,
        aiSummary: src.aiSummary,
        introDesign: src.introDesign,
        tagline: src.tagline,
        coverImage: src.coverImage,
        imageCrops: src.imageCrops,
        systemTemplate: src.systemTemplate,
        systemPrompt: src.systemPrompt,
        details: src.details,
        images: src.images,
        scenarios: src.scenarios,
        keywordBooks: src.keywordBooks,
        cast: src.cast,
        // 같은 제작자의 세계관이라 연결도 그대로 복사한다.
        worldId,
        creatorComment: src.creatorComment,
        categoryId: src.categoryId,
        status: "draft",
        visibility: src.visibility,
        pairing: src.pairing,
        isAdult: src.isAdult && current.adultVerified,
        nonCommercial: src.nonCommercial,
        voice: src.voice,
        chatSettings: src.chatSettings,
        recommendedModel: src.recommendedModel,
        // 단독 공개·심사·통계는 새 캐릭터에서 처음부터 시작한다.
        isExclusive: false,
        reviewStatus: "approved",
      })
      .returning({ id: characters.id });
    const tagLinks = await tx
      .select({ tagId: characterTags.tagId, sortOrder: characterTags.sortOrder })
      .from(characterTags)
      .where(eq(characterTags.characterId, id));
    if (tagLinks.length) {
      await tx.insert(characterTags).values(tagLinks.map((t) => ({ ...t, characterId: row.id, taggedAt: new Date() })));
    }
    return row.id;
  });

  refresh();
  return ok({ id: newId });
}

/** 임시 저장 내역 삭제 (내 캐릭터 화면) */
export async function deleteMyDraftSnapshot(id: string): Promise<ActionResult> {
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");
  if (!uuid.safeParse(id).success) return fail("잘못된 요청입니다");
  const removed = await db
    .delete(characterDrafts)
    .where(and(eq(characterDrafts.id, id), eq(characterDrafts.userId, current.id)))
    .returning({ imageCrops: sql<unknown>`${characterDrafts.data}->'imageCrops'`, images: sql<unknown>`${characterDrafts.data}->'images'`, cover: sql<unknown>`${characterDrafts.data}->'coverImage'` });
  if (!removed.length) return fail("임시 저장 내역을 찾을 수 없어요");
  // 이 내역에만 있던 이미지·썸네일은 정기 작업이 저장소에서 지운다.
  await queueStorageDeletion(db, draftFileUrls(removed[0]));
  refresh();
  return ok(undefined);
}
