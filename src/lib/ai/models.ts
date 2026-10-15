import "server-only";
import { asc, eq } from "drizzle-orm";
import { connection } from "next/server";
import { db } from "@/db";
import { aiModels, type AiModel } from "@/db/schema";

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
