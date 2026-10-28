import { createUIMessageStreamResponse, streamText, toUIMessageStream, type ModelMessage } from "ai";
import { z } from "zod";
import { listEnabledModels, resolveModel } from "@/lib/ai/models";
import {
  buildSystemPrompt,
  buildTurnContext,
  contextPlacement,
  scenarioOpening,
  withFormatReminder,
  type PromptTurn,
} from "@/lib/ai/prompt";
import { languageModel, veniceOptions } from "@/lib/ai/provider";
import { replyMaxTokens } from "@/lib/ai/reply-budget";
import { failureNote, recordUsage, textUsage } from "@/lib/ai/usage";
import { DEFAULT_OUTPUT_LEVEL, LOREBOOK_FREE_ENTRIES, PREVIEW_CHAT_LIMIT, SCENARIOS_MAX, type OutputLevel } from "@/lib/config";
import { isSuspended } from "@/lib/moderation-options";
import { rateLimit } from "@/lib/rate-limit";
import { adultContentLevelFor, getCurrentUser } from "@/lib/session";
import { canPreview, checkDraft } from "@/lib/validation/character";

/*
 * 캐릭터 제작 화면의 "채팅 테스트".
 * 저장하지 않은 초안으로 바로 대화해 본다. 대화는 저장하지 않고 포인트도 차감하지 않는다.
 * 차감이 없으므로 무료 모델로만 응답하고, 사용자당 하루 요청 수를 서버에서 제한한다.
 */

/** 사용자당 하루 채팅 테스트 응답 수 (테스트 한 번 = 최대 PREVIEW_CHAT_LIMIT회) */
const PREVIEW_DAILY_LIMIT = 100;

const MAX_BODY_BYTES = 512 * 1024;
const MESSAGE_MAX = 4000;

const requestSchema = z.object({
  messages: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        parts: z.array(z.looseObject({ type: z.string(), text: z.string().optional() })).max(50),
      }),
    )
    .min(1)
    .max(PREVIEW_CHAT_LIMIT * 2 + 2),
  draft: z.unknown(),
  scenarioIndex: z.number().int().min(0).max(SCENARIOS_MAX).catch(0),
});

const errorResponse = (error: string, status = 400) => Response.json({ error }, { status });

export async function POST(req: Request) {
  const current = await getCurrentUser();
  if (!current) return errorResponse("로그인이 필요합니다", 401);
  if (isSuspended(current)) return errorResponse("이용이 정지된 계정이에요", 403);
  if (!(await rateLimit(`preview:${current.id}`, PREVIEW_DAILY_LIMIT, 86_400))) {
    return errorResponse("오늘은 채팅 테스트를 더 할 수 없어요. 내일 다시 시도해 주세요", 429);
  }

  const raw = await req.text();
  if (raw.length > MAX_BODY_BYTES) return errorResponse("요청 내용이 너무 깁니다", 413);
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return errorResponse("잘못된 요청입니다");
  }
  const parsed = requestSchema.safeParse(json);
  if (!parsed.success) return errorResponse("잘못된 요청입니다");
  const { messages, scenarioIndex } = parsed.data;

  const turns: PromptTurn[] = messages.map((m) => ({
    role: m.role,
    content: m.parts
      .filter((p) => p.type === "text" && typeof p.text === "string")
      .map((p) => p.text)
      .join("")
      .slice(0, MESSAGE_MAX),
  }));
  const userTurns = turns.filter((t) => t.role === "user").length;
  if (userTurns > PREVIEW_CHAT_LIMIT) {
    return errorResponse(`채팅 테스트는 ${PREVIEW_CHAT_LIMIT}번까지 할 수 있어요. 초기화한 뒤 다시 시도해 주세요`);
  }
  const last = turns.at(-1);
  if (last?.role !== "user" || !last.content.trim()) return errorResponse("메시지를 입력하세요");

  const checked = checkDraft(parsed.data.draft, { publish: false });
  if (!checked.ok) return errorResponse(checked.message);
  const draft = checked.data;
  // 첫 대사가 없으면 시작 장면 없이 사용자의 첫 메시지로 시작한다.
  const scenario = draft.scenarios[scenarioIndex] ?? draft.scenarios[0] ?? null;
  if (!canPreview(draft)) return errorResponse("이름과 캐릭터 설정을 입력하면 테스트할 수 있어요");

  let model;
  try {
    // 권장 모델이 유료면 같은 조건의 무료 모델로 테스트한다 (차감 없는 경로이므로).
    const requested = await resolveModel(draft.recommendedModel);
    const free = requested.cost === 0 ? requested : (await listEnabledModels()).find((m) => m.cost === 0);
    if (!free) return errorResponse("채팅 테스트에 쓸 무료 모델이 없어요. 관리자에게 문의해 주세요", 503);
    model = free.id === requested.id ? requested : await resolveModel(free.id);
  } catch (error) {
    console.error("[characters/preview]", error);
    return errorResponse("사용할 수 있는 AI 모델이 없습니다. 관리자에게 문의해 주세요", 503);
  }

  const userName = current.name.trim() || "사용자";
  const opening = scenarioOpening(scenario, { user: userName, char: draft.name }, draft.images);
  const history: PromptTurn[] = opening ? [{ role: "assistant", content: opening }, ...turns] : turns;

  // 제작자 권장 설정이 있으면 실제 대화처럼 적용해 본다.
  const outputLevel = (draft.chatSettings.outputLevel ?? DEFAULT_OUTPUT_LEVEL) as OutputLevel;
  const system = buildSystemPrompt({
    character: {
      name: draft.name,
      description: draft.description,
      systemPrompt: draft.systemPrompt,
      details: draft.details,
      images: draft.images,
      keywordBooks: draft.keywordBooks,
    },
    scenario,
    persona: { name: userName, description: "" },
    outputLevel,
    storyMode: Boolean(draft.chatSettings.storyMode),
    adultLevel: await adultContentLevelFor(current, draft.isAdult),
  });
  // 본 채팅처럼 로어북은 마지막 사용자 턴 뒤에 붙인다.
  const context = buildTurnContext({
    keywordBooks: draft.keywordBooks,
    names: { user: userName, char: draft.name },
    history,
    lorebookLimit: Math.min(LOREBOOK_FREE_ENTRIES, draft.chatSettings.lorebookMax ?? LOREBOOK_FREE_ENTRIES),
  });

  const modelMessages: ModelMessage[] = withFormatReminder(history, draft.images, {
    context,
    placement: contextPlacement(model.id),
    outputLevel,
  }).map((t) => ({ role: t.role, content: t.content }));
  // 일부 모델은 첫 메시지가 user여야 하므로 본 채팅(lib/chat/context.ts)과 같은 시작 신호를 넣는다.
  if (modelMessages[0]?.role === "assistant") modelMessages.unshift({ role: "user", content: "(대화를 시작합니다)" });

  const usage = { kind: "preview", userId: current.id, modelId: model.id } as const;
  let streamFailed = false;
  const result = streamText({
    model: languageModel(model.id),
    instructions: system,
    messages: modelMessages,
    // 요청 본문의 메시지는 user·assistant만 받으므로 system은 서버가 만든 턴 문맥뿐이다.
    allowSystemInMessages: true,
    providerOptions: veniceOptions({ thinking: "none", model }),
    maxOutputTokens: replyMaxTokens({ model, outputLevel, thinking: "none" }),
    temperature: 0.9,
    abortSignal: req.signal,
    // 스트림 중간 오류면 onError 뒤 사용량 없는 onEnd가 다시 온다. 원가는 한 번만 남긴다.
    onEnd: async (event) => {
      if (!streamFailed) await recordUsage({ ...usage, ...textUsage(event) });
    },
    onError: async ({ error }) => {
      streamFailed = true;
      await recordUsage({ ...usage, ok: false, billed: false, note: failureNote(error) });
    },
    // 사용자가 중간에 멈추면 사용량을 받지 못한다 (생성된 만큼은 청구됐을 수 있다).
    onAbort: async () => {
      await recordUsage({ ...usage, ok: false, billed: false, note: "aborted" });
    },
  });

  return createUIMessageStreamResponse({
    stream: toUIMessageStream({
      stream: result.stream,
      onError: (error) => {
        console.error("[characters/preview]", error);
        return "응답을 만들지 못했어요. 잠시 후 다시 시도해 주세요";
      },
    }),
  });
}
