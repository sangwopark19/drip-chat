import "server-only";
import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { inReview, type Database } from "@/db";
import { aiModels, categories, consentHeads, mobileControls, user } from "@/db/schema";
import { ownsStudioCovers } from "@/lib/access/covers";
import { response } from "@/lib/access/start";
import { generateRequest } from "@/lib/ai/generate-fields";
import { utilityModel, utilityModelId } from "@/lib/ai/provider";
import { generateTextWithUsage, recordUsage } from "@/lib/ai/usage";
import { CAST_CANDIDATES_DAILY_LIMIT, PREVIEW_DAILY_LIMIT, PREVIEW_SUGGEST_HOURLY_LIMIT } from "@/lib/config";
import { creatorAccess } from "@/lib/identity/policy";
import { kstDay } from "@/lib/points";
import { allowFeature, rateLimit, releaseRateLimit } from "@/lib/rate-limit";
import { aiPolicy, type AiPolicy } from "./ai-policy";
import { mobileGate } from "./auth/consent";
import { lockFamily, type Principal } from "./auth/session";
import { liveProvider } from "./live-provider";
import { prepareStudioPreview, runStudioPreview } from "./studio-preview";
import { prepareStudioSuggestions, prepareStudioTool } from "./studio-tools";
import { mockProvider } from "./turns";
import { liveAiAvailable } from "./web-ai";

const paths = new Set(["/studio/generate", "/studio/transfer", "/studio/cast/candidates", "/studio/preview"]);
type Author = Principal & { userId: string };
type Preview = ReturnType<typeof prepareStudioPreview>;
type Tool = ReturnType<typeof prepareStudioTool | typeof prepareStudioSuggestions>;

function fail(error: unknown) {
  const code = error instanceof Error ? error.message : "";
  if (error instanceof z.ZodError || error instanceof SyntaxError || code === "invalid_input")
    return response(400, "invalid_input");
  if (code === "multiple_commands") return response(400, code);
  if (code === "expired") return response(401, code);
  if (["identity_required", "age_required", "consent_required", "restricted"].includes(code)) return response(403, code);
  if (code === "unsafe_input") return response(422, code);
  if (code === "unsafe_output" || code === "policy") return response(422, "unsafe_output");
  if (code === "rate_limited") return response(429, code);
  if (code === "invalid_output") return response(502, code);
  return response(503, "temporary");
}

/** 호출 중 탈퇴·정지·연령 변경·권한 해제나 AI 기능을 껐다 켠 기록이 있으면 결과도 전달하지 않는다. */
async function authorize(db: Database, p: Author, expected?: number, preview?: Preview) {
  const uid = p.userId;
  return db.transaction(async tx => {
    const [owner] = await tx.select({
      creatorVerifiedAt: user.creatorVerifiedAt, creatorVerificationDeferred: user.creatorVerificationDeferred,
      adultVerifiedAt: user.adultVerifiedAt,
    }).from(user).where(eq(user.id, uid)).for("share");
    if (!owner || !(await lockFamily(tx, p))) throw Error("expired");
    if (!creatorAccess(owner).canCreateCharacter) throw Error("identity_required");
    const gate = await mobileGate(tx, uid, "chat_memory", p.platform);
    if (gate) throw Error(gate);
    const [head] = await tx.select({ seq: consentHeads.seq }).from(consentHeads)
      .where(and(eq(consentHeads.userId, uid), eq(consentHeads.topic, "chat_memory")));
    const seq = head?.seq ?? 0;
    if (expected !== undefined && expected !== seq) throw Error("consent_required");
    const [flag] = await tx.select().from(mobileControls).where(eq(mobileControls.platform, p.platform));
    if (flag && (!flag.turns || flag.minBuild > p.build)) throw Error("restricted");
    if (preview && ((p.realm === "prod" && !preview.draft.coverId) || !(await ownsStudioCovers(tx, uid, preview.draft))))
      throw Error("invalid_input");
    return seq;
  });
}

/** 무료 보조 모델도 앱 대화에 승인한 수신업체만 쓴다. 미설정·심사 차단 시 모의 응답으로 대체하지 않는다. */
export function studioModelId(policy: Pick<AiPolicy, "chat" | "recipients">, utility = utilityModelId(), review = inReview()) {
  const accepted = policy.recipients.chat_memory;
  // 심사 DB에는 검증된 대화 모델과 그 모델의 단가만 등록한다.
  const id = !review && Object.hasOwn(accepted, utility) ? utility : policy.chat;
  if (!Object.hasOwn(accepted, id)) throw Error("unavailable");
  return id;
}

async function currentPolicy() {
  const policy = aiPolicy();
  if (!policy || !(await liveAiAvailable()))
    throw Error("unavailable");
  return policy;
}

async function toolResult(job: Tool, owner: Author, modelId: string, kind: "preview" | "generate", signal: AbortSignal, beforeSend: () => Promise<void>) {
  if (owner.realm === "dev") return job.mock();
  const answer = await generateTextWithUsage({
    ...utilityModel(modelId), ...job.options, abortSignal: AbortSignal.any([signal, AbortSignal.timeout(180_000)]),
  }, { kind, userId: owner.userId }, beforeSend);
  if (answer.finishReason !== "stop") throw Error("invalid_output");
  return job.parse(answer.text);
}

async function previewResult(
  db: Database, prepared: Preview, userId: string, modelId: string, policy: AiPolicy | null, signal: AbortSignal, beforeSend: () => Promise<void>,
) {
  if (!policy) return { ...await runStudioPreview(prepared, mockProvider), mock: true };
  const [model] = await db.select().from(aiModels).where(eq(aiModels.id, modelId));
  if (!model) throw Error("unavailable");
  const live = liveProvider(policy, model, randomUUID(), { userId }, beforeSend, signal);
  let ok = false;
  try {
    const result = await runStudioPreview(prepared, live.provider);
    if (live.stats.truncated) throw Error("invalid_output");
    ok = true;
    return result;
  } finally {
    if (live.stats.started) await recordUsage({
      kind: "preview", userId, modelId, ok, ...live.stats.charge, note: live.stats.charge ? "" : "unconfirmed",
    });
  }
}

/** 요청은 본인 초안과 명시한 제작 입력에만 적용한다. 저장·검토 요청·크라운 결제는 수행하지 않는다. */
export async function handleStudioAi(request: Request, path: string, db: Database, p: Principal) {
  if (!paths.has(path) || request.method !== "POST") return null;
  if (!p.userId || p.scope !== "member" || (p.realm !== "prod" && (p.realm !== "dev" || process.env.NODE_ENV === "production")))
    return response(403, "restricted");
  const owner: Author = { ...p, userId: p.userId };
  let castReservation: string | undefined;
  try {
    if (request.signal.aborted) throw Error("expired");
    const policy = owner.realm === "prod" ? await currentPolicy() : null;
    const modelId = policy ? studioModelId(policy) : utilityModelId();
    const body: unknown = await request.json();
    const preview = path === "/studio/preview" ? prepareStudioPreview(body, modelId) : undefined;
    const seq = await authorize(db, owner, undefined, preview);
    const revalidate = async () => {
      if (request.signal.aborted) throw Error("expired");
      if (policy) {
        const current = await currentPolicy();
        if (current.version !== policy.version || current.check !== policy.check || modelId !== studioModelId(current)) throw Error("restricted");
      }
      await authorize(db, owner, seq, preview);
      if (request.signal.aborted) throw Error("expired");
    };
    let data: unknown;
    if (preview && !preview.kind) {
      if (!(await rateLimit("preview:" + p.userId, PREVIEW_DAILY_LIMIT, 86_400, 1, db))) throw Error("rate_limited");
      data = await previewResult(db, preview, p.userId, modelId, policy, request.signal, revalidate);
    } else {
      const categoryId = path === "/studio/generate" ? generateRequest.parse(body).draft.categoryId : null;
      const [category] = categoryId ? await db.select({ name: categories.name }).from(categories).where(eq(categories.id, categoryId)) : [];
      const job = preview?.kind ? prepareStudioSuggestions(preview.kind, preview.prompt)
        : prepareStudioTool(path, body, category?.name);
      if (path === "/studio/cast/candidates") {
        const key = "cast-candidates:" + p.userId + ":" + kstDay();
        if (!(await rateLimit(key, CAST_CANDIDATES_DAILY_LIMIT, 90_000, 1, db))) throw Error("rate_limited");
        castReservation = key;
      } else if (preview) {
        if (!(await rateLimit("preview-suggest:" + p.userId, PREVIEW_SUGGEST_HOURLY_LIMIT, 3600, 1, db))) throw Error("rate_limited");
      } else if (!(await allowFeature(p.userId, "generate"))) throw Error("rate_limited");
      data = await toolResult(job, owner, modelId, preview ? "preview" : "generate", request.signal, revalidate);
    }
    await revalidate();
    return response(200, data);
  } catch (error) {
    if (castReservation) await releaseRateLimit(castReservation);
    // 원문·모델 응답·개인정보가 예외 또는 로그에 들어가지 않게 오류 코드만 돌려준다.
    return fail(error);
  }
}
