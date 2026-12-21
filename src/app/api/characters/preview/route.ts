import { previewPersona, shortPreview } from "@/components/character-editor/scene-plan";
import { webAiGuard } from "@/lib/mobile/web-ai";
import { createUIMessageStreamResponse, streamText, toUIMessageStream, type ModelMessage } from "ai";
import { z } from "zod";
import { findUtilityChatModel } from "@/lib/ai/models";
import { applyShortcut, buildSystemPrompt, buildTurnContext, contextPlacement, withFormatReminder, type PromptTurn } from "@/lib/ai/prompt";
import { languageModel, veniceOptions } from "@/lib/ai/provider";
import { replyMaxTokens, replyTargetChars } from "@/lib/ai/reply-budget";
import { statusWindowReserveTokens } from "@/lib/ai/status-window-budget";
import { failureNote, recordUsage, textUsage } from "@/lib/ai/usage";
import { parseCommand } from "@/lib/chat-commands";
import { fillPlaceholders } from "@/lib/chat-format";
import { previewLorebookLimit, selectTurnSettings } from "@/lib/chat/turn-selection";
import { DEFAULT_OUTPUT_MULTIPLIER, PREVIEW_CHAT_LIMIT } from "@/lib/config";
import { characterOutputFor } from "@/lib/model-output";
import { isSuspended } from "@/lib/moderation-options";
import { rateLimit } from "@/lib/rate-limit";
import { adultContentLevelFor, getCurrentUser } from "@/lib/session";
import { activeStatusWindow, withStatusWindowOpening } from "@/lib/status-window";
import { canPreview, checkDraft } from "@/lib/validation/character";
import { loadPreviewWorld } from "@/lib/worlds/linked";
import { previewCommands, previewMessagesSchema, previewOptionsSchema, previewScenarioIndexSchema, previewSetup, previewTurns } from "./preview-draft";

/*
 * 캐릭터 제작 화면의 "채팅 테스트".
 * 저장하지 않은 초안으로 바로 대화해 본다. 대화는 저장하지 않고 포인트도 차감하지 않는다.
 * 차감이 없으므로 내부 보조 모델(lib/ai/models.ts findUtilityChatModel)로 생각 없이 응답하고, 사용자당 하루 요청 수를 서버에서 제한한다.
 * 투킷처럼 필수 정보(대표 이미지·이름·소개·상세 프롬프트·고른 시작 설정)를 모두 채워야 대화할 수 있다(canPreview).
 */

/** 사용자당 하루 채팅 테스트 응답 수 (테스트 한 번 = 최대 PREVIEW_CHAT_LIMIT회) */
const PREVIEW_DAILY_LIMIT = 100;

const MAX_BODY_BYTES = 512 * 1024;

const requestSchema = z.object({
  messages: previewMessagesSchema.min(1),
  draft: z.unknown(),
  scenarioIndex: previewScenarioIndexSchema,
  options: previewOptionsSchema,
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
  const { scenarioIndex } = parsed.data;

  const turns = previewTurns(parsed.data.messages);
  const userTurns = turns.filter((t) => t.role === "user").length;
  if (userTurns > PREVIEW_CHAT_LIMIT) {
    return errorResponse(`채팅 테스트는 ${PREVIEW_CHAT_LIMIT}번까지 할 수 있어요. 초기화한 뒤 다시 시도해 주세요`);
  }
  const last = turns.at(-1);
  if (last?.role !== "user" || !last.content.trim()) return errorResponse("메시지를 입력하세요");

  const checked = checkDraft(parsed.data.draft, { publish: false });
  if (!checked.ok) return errorResponse(checked.message);
  const draft = checked.data;
  if (!canPreview(draft, scenarioIndex)) return errorResponse("필수 사항을 모두 입력해주세요.");

  let model;
  try {
    // 차감 없는 경로라 권장 모델과 상관없이 내부 보조 모델로 테스트한다 (무료 채팅 모델은 2026-11에 없앴다).
    model = await findUtilityChatModel();
    if (!model) return errorResponse("채팅 테스트에 쓸 모델이 없어요. 관리자에게 문의해 주세요", 503);
  } catch (error) {
    console.error("[characters/preview]", error);
    return errorResponse("사용할 수 있는 AI 모델이 없습니다. 관리자에게 문의해 주세요", 503);
  }

  const persona = previewPersona(draft.scenarios[scenarioIndex], parsed.data.options?.personaIndex);
  const userName = persona?.name ?? "나";
  const names = { user: userName, char: draft.name };
  const setup = previewSetup(draft, scenarioIndex, names);
  const { scenario, images, character, cast } = setup;
  // 고정 상태창도 본 채팅처럼 적용한다: 첫 장면 끝의 시작 값 태그, 답변 끝 태그 지시, 태그 몫의 출력 여유.
  const statusWindow = draft.chatSettings.statusWindow;
  // 시작 값 출처를 정한 항목은 고른 시작 설정의 날짜·시간·장소를 쓴다 (본 채팅과 같다).
  const opening = withStatusWindowOpening(setup.opening, statusWindow, (t) => fillPlaceholders(t, names), scenario);
  // 단축어는 본 채팅과 같은 함수로 푼다: 명령을 빼고 마지막 메시지의 지시를 특별 지시로 붙인다 (제작자 단축어는 이 초안의 것).
  const commands = previewCommands(draft);
  if (last && parseCommand(last.content, commands).multiple) return errorResponse("단축어는 한 메시지에 하나만 쓸 수 있어요");
  const shortcut = applyShortcut(opening ? [{ role: "assistant", content: opening }, ...turns] : turns, commands);
  const history: PromptTurn[] = shortcut.turns;

  // 제작자 권장 출력량이 있으면 실제 대화처럼 적용해 본다 (테스트 모델 기준, 생각은 끈다).
  const multiplier = characterOutputFor(draft.chatSettings.modelConfig, model.id)?.outputLevel ?? DEFAULT_OUTPUT_MULTIPLIER;
  const short = !shortcut.format && shortPreview(!!parsed.data.options?.shortMode, userTurns, draft.isAdult);
  const replyChars = short ? 250 : replyTargetChars(model.id, multiplier);
  // 연결한 세계관(저장된 내용)도 본 채팅과 같은 자리에 넣어, 세계관이 답변에 주는 영향을 미리 본다.
  const world = await loadPreviewWorld(draft.worldId, current);
  // 로어북과 인물 카드는 본 채팅(lib/chat/context.ts)과 같은 함수로 고른다. 테스트는 늘 대화 시작점부터라 fromStart다.
  // 로어북 적용 개수는 제작자가 정한 상한까지 본다 (이용자가 방에서 올릴 수 있는 최대치). 세계관 로어북도 그 안에서 작품 로어북 뒤에 이어 고른다.
  const settings = selectTurnSettings({
    keywordBooks: draft.keywordBooks,
    world,
    cast,
    history,
    lorebookLimit: previewLorebookLimit(draft.chatSettings.lorebookMax),
    prioritizeUserKeywords: draft.chatSettings.prioritizeUserKeywords,
    scenario,
    fromStart: true,
    mainName: draft.name,
    // 상태창을 켠 작품은 캐릭터 답변에서 태그를 뺀 글로 로어북 키워드를 찾는다 (본 채팅과 같다).
    statusWindow: Boolean(activeStatusWindow(statusWindow)),
  });
  const system = buildSystemPrompt({
    character,
    replyFormat: shortcut.format,
    world,
    scenario,
    persona: persona ?? { name: userName, description: "" },
    replyChars,
    shortReply: short || !!shortcut.format || multiplier < 1,
    adultLevel: await adultContentLevelFor(current, draft.isAdult),
    statusWindow,
    castPlacement: settings.castPlacement,
    castCards: settings.systemCards,
  });
  // 본 채팅처럼 인물 카드 본문과 로어북은 마지막 사용자 턴 뒤에 붙인다.
  const context = buildTurnContext({
    keywordBooks: settings.keywordBooks,
    names,
    history,
    appliedLore: settings.appliedLore,
    castCards: settings.contextCards,
    turnInstruction: shortcut.instruction,
  });

  const modelMessages: ModelMessage[] = withFormatReminder(history, images, {
    context,
    placement: contextPlacement(model.id),
    replyChars,
    shortReply: short || !!shortcut.format || multiplier < 1,
    characterPrompt: character.systemPrompt,
    statusWindow,
    cast,
    speakerMarkers: !shortcut.format,
    protectPlayerTurn: !shortcut.format,
    dialogueMultiplier: shortcut.format || short ? undefined : multiplier,
  }).map((t) => ({ role: t.role, content: t.content }));
  // 일부 모델은 첫 메시지가 user여야 하므로 본 채팅(lib/chat/context.ts)과 같은 시작 신호를 넣는다.
  if (modelMessages[0]?.role === "assistant") modelMessages.unshift({ role: "user", content: "(대화를 시작합니다)" });

  const usage = { kind: "preview", userId: current.id, modelId: model.id } as const;
  let streamFailed = false;
  const startMs = performance.now();
  let firstMs: number | undefined;
  const result = streamText({
    model: languageModel(model.id, webAiGuard(usage, "chat_memory", model.id)),
    instructions: system,
    messages: modelMessages,
    // 요청 본문의 메시지는 user·assistant만 받으므로 system은 서버가 만든 턴 문맥뿐이다.
    allowSystemInMessages: true,
    providerOptions: veniceOptions({ thinking: "none", model }),
    maxOutputTokens: replyMaxTokens({ model, multiplier, thinking: "none", reserve: statusWindowReserveTokens(model.id, statusWindow) }),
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
      // 제작자에게 이번 답변에 적용한 로어북과 불러온 인물 카드(예산 때문에 빠진 인물 포함)를 보여 준다.
      messageMetadata: ({ part }) => {
        if (part.type === "start") return { format: shortcut.format, template: shortcut.template, lorebook: settings.loreTrace, cast: settings.castTrace };
        if (part.type === "text-delta" && part.text && firstMs === undefined) firstMs = Math.round(performance.now() - startMs);
        if (part.type === "finish" && !streamFailed && firstMs !== undefined) {
          return { short, firstMs, endMs: Math.round(performance.now() - startMs) };
        }
      },
      onError: (error) => {
        console.error("[characters/preview]", error);
        return "응답을 만들지 못했어요. 잠시 후 다시 시도해 주세요";
      },
    }),
  });
}
