"use server";

import { and, eq, inArray } from "drizzle-orm";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@/db";
import { aiModels, categories, characters, characterTags, tags } from "@/db/schema";
import { fail, ok, type ActionResult } from "@/lib/actions/result";
import { getCurrentUser } from "@/lib/session";
import { checkDraft } from "@/lib/validation/character";

const uuid = z.uuid();

/**
 * 캐릭터 초안 저장/등록.
 * - publish=true: 필수 항목을 확인하고 공개 상태로 바꾼다.
 * - publish=false: 변경 사항만 저장한다. 이미 공개된 캐릭터는 공개 상태를 유지하므로 필수 항목도 계속 확인한다.
 */
export async function saveCharacter(
  input: unknown,
  opts: { publish: boolean; id?: string },
): Promise<ActionResult<{ id: string }>> {
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");
  const publish = opts?.publish === true;
  const targetId = opts?.id;
  if (targetId !== undefined && !uuid.safeParse(targetId).success) return fail("잘못된 요청입니다");

  let existing: { creatorId: string; status: string; publishedAt: Date | null } | undefined;
  if (targetId) {
    [existing] = await db
      .select({ creatorId: characters.creatorId, status: characters.status, publishedAt: characters.publishedAt })
      .from(characters)
      .where(eq(characters.id, targetId));
    if (!existing) return fail("캐릭터를 찾을 수 없습니다");
    if (existing.creatorId !== current.id && current.role !== "admin") return fail("수정 권한이 없습니다");
  }

  const checked = checkDraft(input, { publish: publish || existing?.status === "published" });
  if (!checked.ok) return fail(checked.message);
  const draft = checked.data;

  const [recommendedModel, categoryId] = await Promise.all([
    validModelId(draft.recommendedModel),
    validCategoryId(draft.categoryId),
  ]);

  const values = {
    name: draft.name,
    description: draft.description,
    systemPrompt: draft.systemPrompt,
    details: draft.details,
    images: draft.images,
    scenarios: draft.scenarios,
    keywordBooks: draft.keywordBooks,
    creatorComment: draft.creatorComment,
    categoryId,
    targetGender: draft.targetGender,
    visibility: draft.visibility,
    // 성인 캐릭터는 성인 인증을 마친 제작자만 등록할 수 있다.
    isAdult: draft.isAdult && current.adultVerified,
    recommendedModel,
  };

  const id = await db.transaction(async (tx) => {
    let characterId: string;
    if (targetId && existing) {
      await tx
        .update(characters)
        .set({
          ...values,
          status: publish ? "published" : existing.status,
          publishedAt: publish ? (existing.publishedAt ?? new Date()) : existing.publishedAt,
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
          publishedAt: publish ? new Date() : null,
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
    return characterId;
  });

  refresh();
  return ok({ id });
}

/**
 * 캐릭터 삭제 (제작자·관리자).
 * redirectTo를 주면 삭제 후 그 경로로 이동한다(편집 화면처럼 삭제된 캐릭터를 보고 있던 경우).
 */
export async function deleteCharacter(id: string, opts: { redirectTo?: string } = {}): Promise<ActionResult> {
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");
  if (!uuid.safeParse(id).success) return fail("잘못된 요청입니다");
  const [row] = await db.select({ creatorId: characters.creatorId }).from(characters).where(eq(characters.id, id));
  if (!row) return fail("캐릭터를 찾을 수 없습니다");
  if (row.creatorId !== current.id && current.role !== "admin") return fail("삭제 권한이 없습니다");

  await db.delete(characters).where(eq(characters.id, id));

  const target = opts?.redirectTo;
  if (typeof target === "string" && target.startsWith("/") && !target.startsWith("//")) redirect(target);
  refresh();
  return ok(undefined);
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
