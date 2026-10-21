import "server-only";
import { asc, eq } from "drizzle-orm";
import { connection } from "next/server";
import { db } from "@/db";
import { aiModels, type AiModel } from "@/db/schema";
import { languageModel, utilityModelId, veniceOptions } from "@/lib/ai/provider";

export type PublicModel = Pick<
  AiModel,
  "id" | "name" | "description" | "tier" | "cost" | "supportsReasoning" | "isDefault" | "badge" | "listCost"
>;

export async function listEnabledModels(): Promise<PublicModel[]> {
  await connection();
  return db
    .select({
      id: aiModels.id,
      name: aiModels.name,
      description: aiModels.description,
      tier: aiModels.tier,
      cost: aiModels.cost,
      supportsReasoning: aiModels.supportsReasoning,
      isDefault: aiModels.isDefault,
      badge: aiModels.badge,
      listCost: aiModels.listCost,
    })
    .from(aiModels)
    .where(eq(aiModels.enabled, true))
    .orderBy(asc(aiModels.sortOrder), asc(aiModels.name));
}

/**
 * 보조 작업(요약·추천 답장·자동 심사·프롬프트 생성)에 쓸 모델과 Venice 옵션. 생각은 끄되,
 * Venice가 생각을 끌 수 없다고 밝힌 모델(GLM 5.3 Flash 등)은 가장 낮은 생각 수준으로 보낸다.
 * ai_models에 없는 모델(성인 장면용 무검열 모델 등)은 지금처럼 생각 끄기를 보낸다.
 */
export async function utilityModel(modelId = utilityModelId()) {
  const [support] = await db
    .select({ supportsReasoning: aiModels.supportsReasoning, reasoningEffortOptions: aiModels.reasoningEffortOptions })
    .from(aiModels)
    .where(eq(aiModels.id, modelId));
  return { model: languageModel(modelId), providerOptions: veniceOptions({ model: support ?? null }) };
}

/** 요청한 모델이 비활성/미존재면 기본 모델로 대체한다. */
export async function resolveModel(requested?: string | null): Promise<AiModel> {
  await connection();
  if (requested) {
    const [found] = await db.select().from(aiModels).where(eq(aiModels.id, requested));
    if (found?.enabled) return found;
  }
  const all = await db.select().from(aiModels).where(eq(aiModels.enabled, true)).orderBy(asc(aiModels.sortOrder));
  const fallback = all.find((m) => m.isDefault) ?? all[0];
  if (!fallback) throw new Error("사용 가능한 모델이 없습니다. 관리자 페이지에서 모델을 활성화하세요.");
  return fallback;
}
