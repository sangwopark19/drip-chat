import "server-only";
import { asc, eq } from "drizzle-orm";
import { connection } from "next/server";
import { db } from "@/db";
import { aiModels, type AiModel } from "@/db/schema";
import { utilityModelId } from "@/lib/ai/provider";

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
 * 차감 없는 채팅 테스트가 쓰는 보조 모델(utilityModelId). 2026-11 무료 채팅을 없애 사용자 목록에서는 꺼 두지만
 * 요약·추천 답변과 같은 내부용 모델이라 꺼져 있어도 쓴다. 모델 행이 없으면 null.
 */
export async function findUtilityChatModel(): Promise<AiModel | null> {
  await connection();
  const [row] = await db.select().from(aiModels).where(eq(aiModels.id, utilityModelId()));
  return row ?? null;
}

/**
 * 활성 모델(정렬 순)에서 요청한 모델 → 기본 모델 → 첫 모델 순으로 고른다. 요청한 모델이 비활성/미존재면 기본 모델로 대체한다.
 * allow를 주면 그 조건을 통과한 모델만 고른다(아른 클럽 선공개처럼 사용자마다 쓸 수 있는 모델이 다를 때).
 */
export function pickModel(enabled: AiModel[], requested?: string | null, allow: (m: AiModel) => boolean = () => true) {
  const usable = enabled.filter(allow);
  return (requested ? usable.find((m) => m.id === requested) : undefined) ?? usable.find((m) => m.isDefault) ?? usable[0] ?? null;
}

export async function resolveModel(requested?: string | null, opts: { allow?: (m: AiModel) => boolean } = {}): Promise<AiModel> {
  await connection();
  const enabled = await db.select().from(aiModels).where(eq(aiModels.enabled, true)).orderBy(asc(aiModels.sortOrder));
  const model = pickModel(enabled, requested, opts.allow);
  if (!model) throw new Error("사용 가능한 모델이 없습니다. 관리자 페이지에서 모델을 활성화하세요.");
  return model;
}
