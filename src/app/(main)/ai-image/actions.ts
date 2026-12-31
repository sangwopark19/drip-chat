"use server";

import { and, eq, inArray, isNull } from "drizzle-orm";
import { nanoid } from "nanoid";
import { refresh } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { characters, imageGenerations, type CharacterImage } from "@/db/schema";
import { IMAGE_DELETE_MAX, IMAGE_FEEDBACK_CODES } from "@/components/ai-image/constants";
import { fail, ok, type ActionResult } from "@/lib/actions/result";
import { COVER_LABEL } from "@/lib/chat-format";
import { CHARACTER_IMAGES_MAX } from "@/lib/config";
import { getWallet } from "@/lib/points";
import { LIBRARY_LIMIT, listMyImages, workspaceBatches, type ImageBatch, type LibraryImage } from "@/lib/queries/images";
import { getCurrentUser } from "@/lib/session";
import { queueStorageDeletion } from "@/lib/storage-cleanup";
import { DRAFT_LIMITS, withImageCodes } from "@/lib/validation/character";

const uuid = z.uuid();

const rateSchema = z.object({
  id: uuid,
  rating: z.number().int().min(1).max(5).nullable(),
  feedback: z.enum(IMAGE_FEEDBACK_CODES).nullable().optional(),
  detail: z.string().trim().max(200).optional(),
});

/** 생성 이미지 별점·아쉬워요 사유 */
export async function rateImage(input: z.input<typeof rateSchema>): Promise<ActionResult> {
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");
  const parsed = rateSchema.safeParse(input);
  if (!parsed.success) return fail("잘못된 요청입니다");
  const { id, rating, feedback, detail } = parsed.data;
  const value = feedback ? (feedback === "other" && detail ? `other:${detail}` : feedback) : "";
  const updated = await db
    .update(imageGenerations)
    .set({ rating, ...(feedback !== undefined ? { feedback: value } : {}) })
    .where(and(eq(imageGenerations.id, id), eq(imageGenerations.userId, current.id)))
    .returning({ id: imageGenerations.id });
  if (!updated.length) return fail("이미지를 찾을 수 없어요");
  refresh();
  return ok(undefined);
}

/** 라이브러리에서 이미지 삭제 (차감된 드립은 돌려주지 않는다). 캐릭터·대화방이 쓰지 않는 파일은 정기 작업이 저장소에서 지운다 */
export async function deleteImages(ids: string[]): Promise<ActionResult<{ deleted: number }>> {
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");
  const parsed = z.array(uuid).min(1).max(IMAGE_DELETE_MAX).safeParse(ids);
  if (!parsed.success) return fail(`한 번에 ${IMAGE_DELETE_MAX}장까지 삭제할 수 있어요`);
  const removed = await db
    .delete(imageGenerations)
    .where(and(eq(imageGenerations.userId, current.id), inArray(imageGenerations.id, parsed.data)))
    .returning({ url: imageGenerations.url });
  await queueStorageDeletion(db, removed.map((r) => r.url));
  refresh();
  return ok({ deleted: removed.length });
}

const addSchema = z.object({
  generationIds: z.array(uuid).min(1).max(CHARACTER_IMAGES_MAX),
  characterId: uuid,
  emotion: z.string().trim().max(DRAFT_LIMITS.emotion).optional(),
  /** true면 첫 장을 대표 이미지(0번)로 넣는다 */
  asMain: z.boolean().optional(),
  hidden: z.boolean().optional(),
});

/**
 * 생성한 이미지를 내 작품의 캐릭터 에셋으로 추가한다.
 * 성인 이미지는 성인 캐릭터에만 넣을 수 있다.
 */
export async function addImagesToCharacter(input: z.input<typeof addSchema>): Promise<ActionResult<{ added: number }>> {
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");
  const parsed = addSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "잘못된 요청입니다");
  const { generationIds, characterId, asMain, hidden } = parsed.data;
  const emotion = parsed.data.emotion?.trim() || "기본";

  const [character] = await db
    .select({ images: characters.images, status: characters.status, isAdult: characters.isAdult })
    .from(characters)
    .where(and(eq(characters.id, characterId), eq(characters.creatorId, current.id)));
  if (!character || character.status === "deleted") return fail("작품을 찾을 수 없어요");

  const rows = await db
    .select({ id: imageGenerations.id, url: imageGenerations.url, isAdult: imageGenerations.isAdult })
    .from(imageGenerations)
    .where(and(eq(imageGenerations.userId, current.id), inArray(imageGenerations.id, generationIds)));
  if (!rows.length) return fail("이미지를 찾을 수 없어요");
  if (!character.isAdult && rows.some((r) => r.isAdult)) return fail("성인 이미지는 성인 작품에만 추가할 수 있어요");

  // 요청 순서를 지키고, 이미 들어 있는 이미지는 건너뛴다.
  const byId = new Map(rows.map((r) => [r.id, r]));
  const existingUrls = new Set(character.images.map((i) => i.url));
  const toAdd: CharacterImage[] = generationIds
    .map((gid) => byId.get(gid))
    .filter((r): r is NonNullable<typeof r> => Boolean(r) && !existingUrls.has(r!.url))
    .map((r) => ({ id: nanoid(12), url: r.url, emotion, ...(hidden && !asMain ? { hidden: true } : {}) }));
  if (!toAdd.length) return fail("이미 이 작품에 들어 있는 이미지예요");
  if (character.images.length + toAdd.length > CHARACTER_IMAGES_MAX) {
    return fail(`에셋은 ${CHARACTER_IMAGES_MAX}장까지 등록할 수 있어요 (현재 ${character.images.length}장)`);
  }

  // 대표 이미지(0번)의 감정은 표지로 두고, 대표에서 내려간 이미지는 기본 감정으로 쓴다. 새 이미지에는 이미지 코드를 붙인다.
  const images = withImageCodes(
    asMain
      ? [
          { ...toAdd[0], emotion: COVER_LABEL },
          ...character.images.map((i, index) => (index === 0 && i.emotion === COVER_LABEL ? { ...i, emotion: "기본" } : i)),
          ...toAdd.slice(1),
        ]
      : [...character.images, ...toAdd],
  );
  await db
    .update(characters)
    .set({ images })
    .where(and(eq(characters.id, characterId), eq(characters.creatorId, current.id)));
  // 캐릭터 없이 만든 이미지는 이 캐릭터의 이미지로 묶어 라이브러리에서 찾기 쉽게 한다.
  await db
    .update(imageGenerations)
    .set({ characterId })
    .where(
      and(eq(imageGenerations.userId, current.id), inArray(imageGenerations.id, generationIds), isNull(imageGenerations.characterId)),
    );
  refresh();
  return ok({ added: toAdd.length });
}

/** 캐릭터 제작 화면의 "AI 라이브러리에서 가져오기" */
export async function listMyLibraryImages(): Promise<ActionResult<LibraryImage[]>> {
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");
  return ok(await listMyImages(current.id, 200));
}

/** 캐릭터 제작 화면의 AI 이미지 창: 이미지에 쓸 수 있는 드립(충전 + 개발용)과 쓸 수 없는 보너스 드립 */
export async function myImageWallet(): Promise<ActionResult<{ paid: number; bonus: number }>> {
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");
  const { imageUsable, bonus } = await getWallet(current.id);
  return ok({ paid: imageUsable, bonus });
}

/** AI 이미지 생성 화면(제작 화면에서 연 경우)의 생성 기록과 이미지에 쓸 수 있는 충전 드립 */
export async function loadImageWorkspace(): Promise<ActionResult<{ batches: ImageBatch[]; paid: number; bonus: number }>> {
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");
  const [images, wallet] = await Promise.all([listMyImages(current.id, LIBRARY_LIMIT), getWallet(current.id)]);
  return ok({ batches: workspaceBatches(images), paid: wallet.imageUsable, bonus: wallet.bonus });
}

