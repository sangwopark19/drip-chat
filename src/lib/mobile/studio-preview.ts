import "server-only";
import { z } from "zod";
import { storedCast, storedChatSettings, storedDetails, storedKeywordBooks, storedScenarios } from "@/app/(main)/character/stored-draft";
import { previewPersona, shortPreview } from "@/components/character-editor/scene-plan";
import { safeStudioInput } from "@/lib/access/studio";
import { statusWindowReserveTokens } from "@/lib/ai/status-window-budget";
import { fillPlaceholders } from "@/lib/chat-format";
import { characterOutputFor } from "@/lib/model-output";
import { DEFAULT_OUTPUT_MULTIPLIER, PREVIEW_CHAT_LIMIT, SCENARIOS_MAX } from "@/lib/config";
import { statusWindowTag, type StatusWindowValues } from "@/lib/status-window";
import { canPreview, checkDraft, DRAFT_LIMITS } from "@/lib/validation/character";
import { mobileStudioData, mobileStudioDraft } from "@/lib/validation/mobile-studio";
import { checkedText } from "./safety";
import { mobileStatus, mobileStatusConfig, mobileStatusRule, splitMobileStatus } from "./status-window";
import { mobileTurnContext } from "./turn-context";
import type { LocalProvider } from "./turns";

const preview = z.strictObject({
  kind: z.enum(["suggest", "narrate"]).optional(),
  draft: mobileStudioData,
  scenarioIndex: z.int().min(0).max(SCENARIOS_MAX - 1).default(0),
  personaIndex: z.int().min(0).max(DRAFT_LIMITS.recommendedPersonas - 1).optional(),
  shortMode: z.boolean().optional(),
  messages: z.array(z.object({
    role: z.enum(["user", "assistant"]),
    text: z.string().trim().min(1).max(8192),
  })).max(PREVIEW_CHAT_LIMIT * 2),
  values: z.record(z.string().max(64), z.string().max(300)).optional(),
});

/** 앱 초안을 저장하지 않고 같은 장면·로어북·화자·단축어·상태창 규칙으로 테스트한다. */
export function prepareStudioPreview(body: unknown, modelId: string) {
  const input = preview.parse(body);
  if (!safeStudioInput(input)) throw Error("unsafe_input");
  const { kind, messages, values } = input;
  const questions = messages.filter(m => m.role === "user").length;
  if (questions > PREVIEW_CHAT_LIMIT || (!kind && messages.at(-1)?.role !== "user")) throw Error("invalid_input");
  const raw = mobileStudioDraft(input.draft);
  const selected = raw.scenarios[input.scenarioIndex];
  const persona = previewPersona(selected, input.personaIndex);
  if (!selected || (input.personaIndex !== undefined && !persona)) throw Error("invalid_input");

  // 운영은 외부 처리 전에 실제 표지 소유권 검사가 별도로 필요하다. 기기 시험은 저장과 같은 시험용 표지를 쓴다.
  if (!input.draft.coverId) raw.images = [{ id: "cover", code: "cover", emotion: "표지", url: "/seed/mobile-trial.svg" }];
  const checked = checkDraft(raw, { publish: false });
  if (!checked.ok) throw Error("invalid_input");
  const draft = checked.data;
  // 가운데 비어 있는 시작 설정이 정리돼도 제작자가 고른 장면을 바꾸지 않는다.
  const index = draft.scenarios.findIndex(scene => scene.id === selected.id);
  if (index < 0 || !canPreview(draft, index)) throw Error("invalid_input");
  const scene = storedScenarios(draft.scenarios, draft.details)[index];
  const source = {
    name: draft.name, description: draft.description, aiSummary: draft.aiSummary,
    systemPrompt: draft.systemPrompt, systemTemplate: draft.systemTemplate, details: storedDetails(draft.details),
    cast: storedCast(draft.cast, draft.images), keywordBooks: storedKeywordBooks(draft.keywordBooks),
    chatSettings: storedChatSettings(draft.chatSettings),
  };
  const name = persona?.name ?? "나";
  const history = kind ? messages : messages.slice(0, -1);
  const text = kind ? "" : messages.at(-1)!.text;
  const assets = input.draft.assets?.map(({ code, emotion }) => ({ code, emotion }));
  const turn = mobileTurnContext({ source, scene, user: name, text, history, assets });
  // 작품 설정은 mobileTurnContext에서 치환 후 검사한다. 명령을 제거한 입력도 검사한다.
  if (!safeStudioInput(turn.text)) throw Error("unsafe_input");
  const config = mobileStatusConfig(source.chatSettings);
  const fill = (value: string) => fillPlaceholders(value, { user: name, char: source.name });
  if (config?.fields.some(field => !safeStudioInput(fill(field.hint ?? "")))) throw Error("unsafe_input");
  // 브라우저가 보낸 값을 그대로 쓰지 않고 편집기 설정에 등록한 필드만 본 대화와 같은 검증기로 읽는다.
  const state = mobileStatus(source.chatSettings, [], undefined, scene);
  const status = state && values ? mobileStatus(source.chatSettings, [
    { role: "assistant", id: "previous", text: statusWindowTag(state.display, values) },
  ], undefined, scene) : state;
  const prompt = {
    name, persona: persona?.description ?? "", history, memory: "", text: turn.text,
    work: turn.work,
    preview: {
      multiplier: characterOutputFor(draft.chatSettings.modelConfig, modelId)?.outputLevel ?? DEFAULT_OUTPUT_MULTIPLIER,
      short: shortPreview(!!input.shortMode, questions, false),
    },
    ...(config && status && { status: {
      current: statusWindowTag(status.display, status.values), rule: mobileStatusRule(config, fill),
      reserve: statusWindowReserveTokens(modelId, config),
    } }),
  };
  if (Buffer.byteLength(JSON.stringify(prompt)) > 128000) throw Error("invalid_input");
  const lorebooks = turn.lorebookIds.map(id => source.keywordBooks.find(book => book.id === id))
    .map(book => book?.title || book?.keywords[0] || "로어북");
  return { prompt, status, lorebooks, kind, draft: input.draft };
}

export async function runStudioPreview(prepared: ReturnType<typeof prepareStudioPreview>, provider: LocalProvider) {
  const { prompt, status, lorebooks } = prepared;
  let changes: StatusWindowValues | undefined;
  const stream = provider.generate(prompt);
  const output = await checkedText(
    status ? splitMobileStatus(stream, status.display, next => { changes = next; }) : stream,
    raw => provider.check(JSON.stringify({ input: prompt.text, previous: prompt.history.slice(-2), output: raw })),
    async () => true,
  );
  // 웹과 같은 계산을 거쳐 레벨과 범위를 보정한다. 응답에는 상태 태그 자체나 모델 지시를 넣지 않는다.
  const text = output.text.trim();
  if (!text || text.length > 8192 || output.stopped) throw Error("invalid_output");
  const statusWindow = status && changes ? { ...status, values: { ...status.values, ...changes } } : status;
  return { text, lorebooks, ...(statusWindow && { statusWindow }) };
}
