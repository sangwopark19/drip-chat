import { Output } from "ai";
import { PREVIEW_SUGGEST_HOURLY_LIMIT } from "@/lib/config";
import { previewPersona } from "@/components/character-editor/scene-plan";
import { z } from "zod";
import { buildSystemPrompt } from "@/lib/ai/prompt";
import { isMockMode, utilityModel } from "@/lib/ai/provider";
import { generateTextWithUsage } from "@/lib/ai/usage";
import { castNamedText } from "@/lib/cast-format";
import { withoutCommand } from "@/lib/chat-commands";
import { MOCK_SUGGESTIONS, parseSuggestions, previewSuggestionInstruction } from "@/lib/ai/preview-suggestions";
import { isSuspended } from "@/lib/moderation-options";
import { rateLimit } from "@/lib/rate-limit";
import { adultContentLevelFor, getCurrentUser } from "@/lib/session";
import { activeStatusWindow, withoutStatusWindow } from "@/lib/status-window";
import { draftStatusWindow } from "@/lib/game";
import { canPreview, checkDraft } from "@/lib/validation/character";
import { loadPreviewWorld } from "@/lib/worlds/linked";
import { previewCommands, previewMessagesSchema, previewOptionsSchema, previewScenarioIndexSchema, previewSetup, previewTurns } from "../preview-draft";

/*
 * 채팅 테스트의 "추천답변" (투킷: AI가 사용자 답변 3개를 만들고, 채팅 테스트 횟수는 줄지 않는다).
 * 요청 { draft, scenarioIndex, messages } → { suggestions: string[] } (3개, 형식 "대사" (행동 묘사), 각 200자 이내).
 * 무료라 보조 모델을 쓰고 사용자당 1시간 PREVIEW_SUGGEST_HOURLY_LIMIT회로 막는다.
 */

const MAX_BODY_BYTES = 512 * 1024;

const requestSchema = z.object({
  messages: previewMessagesSchema.catch([]),
  draft: z.unknown(),
  scenarioIndex: previewScenarioIndexSchema,
  options: previewOptionsSchema,
});

const errorResponse = (error: string, status = 400) => Response.json({ error }, { status });

export async function POST(req: Request) {
  const current = await getCurrentUser();
  if (!current) return errorResponse("로그인이 필요합니다", 401);
  if (isSuspended(current)) return errorResponse("이용이 정지된 계정이에요", 403);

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

  const checked = checkDraft(parsed.data.draft, { publish: false });
  if (!checked.ok) return errorResponse(checked.message);
  const draft = checked.data;
  if (!canPreview(draft, scenarioIndex)) return errorResponse("필수 사항을 모두 입력해주세요.");
  if (!(await rateLimit(`preview-suggest:${current.id}`, PREVIEW_SUGGEST_HOURLY_LIMIT, 3600))) {
    return errorResponse("추천 답변을 너무 자주 받고 있어요. 잠시 후 다시 시도해 주세요", 429);
  }

  if (isMockMode()) return Response.json({ suggestions: MOCK_SUGGESTIONS });

  const persona = previewPersona(draft.scenarios[scenarioIndex], parsed.data.options?.personaIndex);
  const userName = persona?.name ?? "나";
  const names = { user: userName, char: draft.name };
  const { scenario, character, opening } = previewSetup(draft, scenarioIndex, names);
  const system = buildSystemPrompt({
    character,
    world: await loadPreviewWorld(draft.worldId, current),
    scenario,
    persona: persona ?? { name: userName, description: "" },
    adultLevel: await adultContentLevelFor(current, draft.isAdult),
  });
  // 단축어 명령은 채팅 테스트처럼 빼고 본다.
  const commands = previewCommands(draft);
  const turns = previewTurns(parsed.data.messages).map((t) => (t.role === "user" ? { ...t, content: withoutCommand(t.content, commands) } : t));
  const statusWindow = Boolean(activeStatusWindow(draftStatusWindow(draft.chatSettings)));
  const transcript = [...(opening ? [{ role: "assistant" as const, content: opening }] : []), ...turns]
    .map((t) => {
      const content = withoutStatusWindow(t.content.replace(/<status[^>]*>/g, ""), statusWindow).trim();
      // 화자 표시는 본 채팅 추천 답장처럼 `이름: ` 으로 바꿔 넘긴다.
      return t.role === "user" ? `${userName}: ${content}` : `${draft.name}: ${castNamedText(content, draft.cast, draft.name, userName)}`;
    })
    .join("\n\n");
  const instruction = previewSuggestionInstruction(userName);

  try {
    const { model, providerOptions } = utilityModel();
    const { text } = await generateTextWithUsage(
      {
        model,
        instructions: `${system}\n\n# 보조 작업\n너는 지금 캐릭터가 아니라 ${userName}의 입력을 돕는 작가다. status 태그를 쓰지 않는다. 화자 표시(@이름@)도 쓰지 않는다.`,
        prompt: `${transcript}\n\n${instruction}`,
        output: Output.json(),
        temperature: 0.8,
        maxOutputTokens: 600,
        providerOptions,
        abortSignal: req.signal,
      },
      { kind: "preview", userId: current.id },
    );
    const suggestions = parseSuggestions(text);
    if (!suggestions.length) throw new Error("empty suggestions");
    return Response.json({ suggestions });
  } catch (error) {
    console.error("[characters/preview/suggestions]", error);
    return errorResponse("추천 답변을 만들지 못했어요. 잠시 후 다시 시도해 주세요", 502);
  }
}
