import { eq } from "drizzle-orm";
import { db } from "@/db";
import { aiModels } from "@/db/schema";

/*
 * Venice 텍스트 모델 카탈로그 동기화.
 * 서버 액션(관리자 페이지)과 `pnpm models:sync` 스크립트가 함께 쓰므로 server-only를 붙이지 않는다.
 */

export type VeniceTextModel = {
  id: string;
  name: string;
  contextTokens: number;
  maxOutputTokens: number;
  supportsReasoning: boolean;
  /** Venice가 받는 생각 수준(reasoning_effort) 목록. 'none'이 있어야 생각을 끌 수 있다. 조절을 지원하지 않으면 빈 배열 */
  reasoningEffortOptions: string[];
  /** 100만 토큰당 USD */
  inputUsd: number;
  outputUsd: number;
  offline: boolean;
  deprecated: boolean;
};

export type VeniceSyncResult = {
  /** Venice에서 받은 텍스트 모델 수 */
  fetched: number;
  updated: number;
  added: number;
  /** 로컬에는 있지만 Venice 목록에 없는 모델 ID */
  missing: string[];
};

type RawVeniceModel = {
  id?: string;
  model_spec?: {
    name?: string;
    availableContextTokens?: number;
    maxCompletionTokens?: number;
    capabilities?: { supportsReasoning?: boolean; reasoningEffortOptions?: unknown };
    pricing?: { input?: { usd?: number }; output?: { usd?: number } };
    offline?: boolean;
    deprecation?: unknown;
  };
};

const DEFAULT_CONTEXT_TOKENS = 128_000;
const DEFAULT_MAX_OUTPUT_TOKENS = 4096;

function veniceBaseUrl() {
  return (process.env.VENICE_BASE_URL ?? "https://api.venice.ai/api/v1").replace(/\/+$/, "");
}

/** Venice 공개 모델 목록(텍스트)을 가져온다. API 키가 있으면 함께 보낸다. */
export async function fetchVeniceTextModels(): Promise<VeniceTextModel[]> {
  const headers: Record<string, string> = { accept: "application/json" };
  if (process.env.VENICE_API_KEY) headers.authorization = `Bearer ${process.env.VENICE_API_KEY}`;

  const res = await fetch(`${veniceBaseUrl()}/models?type=text`, { headers, signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`Venice 모델 목록을 가져오지 못했습니다 (HTTP ${res.status})`);
  const body = (await res.json()) as { data?: RawVeniceModel[] };
  if (!Array.isArray(body.data)) throw new Error("Venice 모델 목록 응답 형식이 올바르지 않습니다");

  return body.data
    .filter((m): m is RawVeniceModel & { id: string } => typeof m.id === "string" && m.id.length > 0)
    .map((m) => {
      const spec = m.model_spec ?? {};
      return {
        id: m.id,
        name: spec.name?.trim() || m.id,
        contextTokens: positiveInt(spec.availableContextTokens, DEFAULT_CONTEXT_TOKENS),
        maxOutputTokens: positiveInt(spec.maxCompletionTokens, DEFAULT_MAX_OUTPUT_TOKENS),
        supportsReasoning: Boolean(spec.capabilities?.supportsReasoning),
        reasoningEffortOptions: stringList(spec.capabilities?.reasoningEffortOptions),
        inputUsd: Number(spec.pricing?.input?.usd ?? 0),
        outputUsd: Number(spec.pricing?.output?.usd ?? 0),
        offline: Boolean(spec.offline),
        deprecated: Boolean(spec.deprecation),
      };
    });
}

/**
 * 메시지 1회 차감 드립 추천값.
 * 메시지 1회 ≈ 입력 8k + 출력 1k 토큰, 1 USD ≈ 1,400원, 1드립 ≈ 1원, 운영 여유 30%를 더해 5드립 단위로 올린다.
 */
export function suggestCost(inputUsd: number, outputUsd: number) {
  const won = ((inputUsd * 8000 + outputUsd * 1000) / 1e6) * 1400 * 1.3;
  return won <= 0 ? 0 : Math.ceil(won / 5) * 5;
}

/**
 * 로컬 ai_models를 Venice 카탈로그와 맞춘다.
 * - 기존 행: 컨텍스트·최대 출력·추론 지원·생각 수준 목록(이름이 비어 있으면 이름도)을 갱신한다. 비용·티어·노출 여부는 건드리지 않는다.
 * - addMissing: 로컬에 없는 모델을 비활성 상태로 추가한다(오프라인·지원 종료 예정 모델은 제외).
 */
export async function syncVeniceModels({ addMissing = false }: { addMissing?: boolean } = {}): Promise<VeniceSyncResult> {
  const remote = await fetchVeniceTextModels();
  const remoteById = new Map(remote.map((m) => [m.id, m]));
  const local = await db.select({ id: aiModels.id, name: aiModels.name }).from(aiModels);

  let updated = 0;
  for (const row of local) {
    const m = remoteById.get(row.id);
    if (!m) continue;
    await db
      .update(aiModels)
      .set({
        contextTokens: m.contextTokens,
        maxOutputTokens: m.maxOutputTokens,
        supportsReasoning: m.supportsReasoning,
        reasoningEffortOptions: m.reasoningEffortOptions,
        ...(row.name.trim() ? {} : { name: m.name }),
      })
      .where(eq(aiModels.id, row.id));
    updated++;
  }

  let added = 0;
  if (addMissing) {
    const localIds = new Set(local.map((r) => r.id));
    const toAdd = remote.filter((m) => !localIds.has(m.id) && !m.offline && !m.deprecated);
    if (toAdd.length) {
      const inserted = await db
        .insert(aiModels)
        .values(
          toAdd.map((m) => ({
            id: m.id,
            name: m.name,
            tier: "standard",
            cost: suggestCost(m.inputUsd, m.outputUsd),
            enabled: false,
            isDefault: false,
            supportsReasoning: m.supportsReasoning,
            reasoningEffortOptions: m.reasoningEffortOptions,
            contextTokens: m.contextTokens,
            maxOutputTokens: m.maxOutputTokens,
            sortOrder: 1000,
          })),
        )
        .onConflictDoNothing()
        .returning({ id: aiModels.id });
      added = inserted.length;
    }
  }

  return {
    fetched: remote.length,
    updated,
    added,
    missing: local.filter((r) => !remoteById.has(r.id)).map((r) => r.id),
  };
}

function stringList(value: unknown) {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string" && v.length > 0) : [];
}

function positiveInt(value: unknown, fallback: number) {
  const n = Math.floor(Number(value));
  return Number.isFinite(n) && n > 0 ? Math.min(n, 2_000_000_000) : fallback;
}
