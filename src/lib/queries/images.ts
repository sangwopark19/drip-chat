import "server-only";
import { and, desc, eq, ne, sql } from "drizzle-orm";
import { connection } from "next/server";
import { db } from "@/db";
import { characters, imageGenerations, imageModels } from "@/db/schema";
import { isProImageModel } from "@/lib/images";

/** AI 이미지 라이브러리 한 장 (클라이언트로 넘기는 형태) */
export type LibraryImage = {
  id: string;
  url: string;
  prompt: string;
  negativePrompt: string;
  modelId: string;
  modelName: string;
  aspectRatio: string;
  style: string;
  cost: number;
  rating: number | null;
  feedback: string;
  isAdult: boolean;
  characterId: string | null;
  characterName: string | null;
  batchId: string;
  /** 대화 중 장면 이미지면 true */
  fromChat: boolean;
  /** 프로 생성(GPT Image 2.5)으로 그린 장 */
  pro: boolean;
  createdAt: string;
};

/** 생성 기록의 한 장 (좋아요·싫어요 상태와 성인 여부를 같이 넘긴다) */
export type BatchImage = { id: string; url: string; rating: number | null; feedback: string; isAdult: boolean };

/** 생성 기록: 한 번의 요청(batchId) 단위 묶음 */
export type ImageBatch = {
  batchId: string;
  /** 프로 생성(GPT Image 2.5)으로 그린 기록 */
  pro: boolean;
  prompt: string;
  modelId: string;
  modelName: string;
  aspectRatio: string;
  style: string;
  characterId: string | null;
  characterName: string | null;
  isAdult: boolean;
  fromChat: boolean;
  count: number;
  totalCost: number;
  createdAt: string;
  images: BatchImage[];
};

export const LIBRARY_LIMIT = 300;

/** 내가 만든 AI 이미지 (최근 순) */
export async function listMyImages(userId: string, limit = LIBRARY_LIMIT): Promise<LibraryImage[]> {
  await connection();
  const rows = await db
    .select({
      id: imageGenerations.id,
      url: imageGenerations.url,
      prompt: imageGenerations.prompt,
      negativePrompt: imageGenerations.negativePrompt,
      modelId: imageGenerations.modelId,
      modelName: imageModels.name,
      aspectRatio: imageGenerations.aspectRatio,
      style: imageGenerations.style,
      cost: imageGenerations.cost,
      rating: imageGenerations.rating,
      feedback: imageGenerations.feedback,
      isAdult: imageGenerations.isAdult,
      characterId: imageGenerations.characterId,
      characterName: characters.name,
      batchId: imageGenerations.batchId,
      roomId: imageGenerations.roomId,
      createdAt: imageGenerations.createdAt,
    })
    .from(imageGenerations)
    .leftJoin(imageModels, eq(imageModels.id, imageGenerations.modelId))
    .leftJoin(characters, eq(characters.id, imageGenerations.characterId))
    .where(eq(imageGenerations.userId, userId))
    .orderBy(desc(imageGenerations.createdAt))
    .limit(limit);
  return rows.map(({ roomId, ...r }) => ({
    ...r,
    modelName: r.modelName ?? r.modelId,
    batchId: r.batchId ?? r.id,
    fromChat: Boolean(roomId),
    pro: isProImageModel(r.modelId),
    createdAt: r.createdAt.toISOString(),
  }));
}

/** 이미지 목록을 생성 요청 단위로 묶는다 (목록은 최근 순이라고 가정). */
export function groupImageBatches(images: LibraryImage[]): ImageBatch[] {
  const map = new Map<string, ImageBatch>();
  for (const img of images) {
    const batch = map.get(img.batchId);
    if (batch) {
      batch.count += 1;
      batch.totalCost += img.cost;
      batch.images.push(batchImage(img));
      if (img.createdAt < batch.createdAt) batch.createdAt = img.createdAt;
      continue;
    }
    map.set(img.batchId, {
      batchId: img.batchId,
      pro: img.pro,
      prompt: img.prompt,
      modelId: img.modelId,
      modelName: img.modelName,
      aspectRatio: img.aspectRatio,
      style: img.style,
      characterId: img.characterId,
      characterName: img.characterName,
      isAdult: img.isAdult,
      fromChat: img.fromChat,
      count: 1,
      totalCost: img.cost,
      createdAt: img.createdAt,
      images: [batchImage(img)],
    });
  }
  // 목록이 최근 순이라 묶음 안의 장은 늦게 만든 장부터 들어온다. 만든 순서로 돌린다.
  return [...map.values()].map((b) => ({ ...b, images: b.images.reverse() }));
}

/** AI 이미지 생성 화면의 생성 기록: 대화 중 장면 이미지는 빼고 요청 단위로 묶는다 */
export function workspaceBatches(images: LibraryImage[]): ImageBatch[] {
  return groupImageBatches(images.filter((img) => !img.fromChat));
}

function batchImage(img: LibraryImage): BatchImage {
  return { id: img.id, url: img.url, rating: img.rating, feedback: img.feedback, isAdult: img.isAdult };
}

export type ImageCharacterOption = {
  id: string;
  name: string;
  imageUrl: string | null;
  imageCount: number;
  isAdult: boolean;
  status: string;
};

/** 이미지 생성·에셋 추가에 쓸 내 캐릭터 (삭제 제외) */
export async function listMyImageCharacters(userId: string): Promise<ImageCharacterOption[]> {
  await connection();
  return db
    .select({
      id: characters.id,
      name: characters.name,
      imageUrl: sql<string | null>`${characters.images}->0->>'url'`,
      imageCount: sql<number>`jsonb_array_length(${characters.images})::int`,
      isAdult: characters.isAdult,
      status: characters.status,
    })
    .from(characters)
    .where(and(eq(characters.creatorId, userId), ne(characters.status, "deleted")))
    .orderBy(desc(characters.updatedAt))
    .limit(200);
}
