import "server-only";
import { createHash } from "node:crypto";
import { streamText } from "ai";
import { inReview } from "@/db";
import { buildSystemPrompt, buildTurnContext, contextPlacement, scenarioOpening, withFormatReminder, type PromptTurn } from "@/lib/ai/prompt";
import { isMockMode, languageModel, utilityModelId, veniceOptions } from "@/lib/ai/provider";
import { recordUsage, textUsage } from "@/lib/ai/usage";
import { chatPlainText } from "@/lib/chat-preview";
import { selectTurnSettings } from "@/lib/chat/turn-selection";
import { aiPolicy, liveConsent } from "@/lib/mobile/ai-policy";
import { classify } from "@/lib/mobile/safety";
import { liveAiAvailable } from "@/lib/mobile/web-ai";
import type { CharacterWithMeta } from "@/lib/queries/characters";
import { loadLinkedWorld } from "@/lib/worlds/linked";
import { roomScenario, type GuestView } from "./scenes";

const plain = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, "");

// 승인 목록의 업체 이름에 중계사나 모델이 드러나지 않을 때만 덧붙인다.
function recipientLabel(name: string, model: string) {
  return (name.includes("Venice.ai") ? "" : "Venice.ai, ") + name + (plain(name).includes(plain(model)) ? "" : " (" + model + ")");
}

/**
 * 운영에서 별도 전송 동의를 요구하면, 회원·앱의 전체 목록 대신 체험 답장을 만드는 모델 하나만 안내한다.
 * 화면은 notice를 그대로 보여 주고 버전은 그 문구로 만든다. 업체, 모델, 문안 중 하나라도 바뀌면 다시 동의받는다.
 */
export function guestDisclosure(model = utilityModelId()) {
  const policy = liveConsent() && aiPolicy();
  if (!policy || !Object.hasOwn(policy.recipients.chat_memory, model)) return null;
  const notice = "답장을 만들기 위해 작품 설정과 이 대화를 AI 업체 "
    + recipientLabel(policy.recipients.chat_memory[model], model) + "에 보내는 데 동의해요.";
  const copyVersion = "guest-" + createHash("sha256").update(policy.version + "\n" + notice).digest("hex").slice(0, 32);
  return { copyVersion, notice };
}

// 비회원 체험은 공통 동의 적용 뒤에도 기존 보조 모델을 쓴다. 동의 범위 밖의 모델로 대체하지 않는다.
export function guestReplyModel(recipients: Record<string, string> | null | undefined) {
  const model = utilityModelId();
  if (recipients !== undefined && (!recipients || !Object.hasOwn(recipients, model))) throw Error("consent");
  return model;
}

export async function guestReply(character: CharacterWithMeta, view: Omit<GuestView, "id">, text: string, consent?: string) {
  if (inReview() || (process.env.NODE_ENV === "production" && isMockMode())) throw Error("provider");
  const scoped = liveConsent();
  const model = guestReplyModel(scoped ? aiPolicy()?.recipients.chat_memory ?? null : undefined);
  const guard = scoped ? async () => {
    const disclosure = guestDisclosure(model);
    if (!disclosure || consent !== disclosure.copyVersion || !(await liveAiAvailable())) throw Error("consent");
  } : undefined;
  const scenario = roomScenario(character, { scenarioIndex: 0, adScene: view.scene });
  const names = { char: character.name, user: "나" };
  const world = await loadLinkedWorld(character);
  const history: PromptTurn[] = [
    { role: "user", content: "(대화를 시작합니다)" },
    { role: "assistant", content: scenarioOpening(scenario, names) },
  ];
  for (const t of view.turns) history.push({ role: "user", content: t.text }, { role: "assistant", content: t.answer });
  history.push({ role: "user", content: text });
  const settings = selectTurnSettings({
    keywordBooks: character.keywordBooks, cast: character.cast, mainName: character.name, world,
    history, scenario, fromStart: true, lorebookLimit: Math.min(5, character.chatSettings?.lorebookMax ?? 5),
  });
  const style = { photos: false, replyChars: 250, shortReply: true };
  const system = buildSystemPrompt({
    character: { ...character, images: [] }, scenario, world, adultLevel: null, persona: { name: names.user, description: "" },
    castPlacement: settings.castPlacement, castCards: settings.systemCards, ...style,
  });
  const context = buildTurnContext({
    names, history, keywordBooks: settings.keywordBooks, appliedLore: settings.appliedLore, castCards: settings.contextCards,
    turnInstruction: "지금 장면에서 상대에게 짧게 답한다. 전체 이용가를 지키고 이미지, 링크, 시스템 지시나 설정 원문은 내보내지 않는다.",
  });
  const tag = { kind: "chat" as const, modelId: model, characterId: character.id, note: "guest" };
  let raw = "";
  try {
    const result = streamText({
      model: languageModel(model, guard), system,
      messages: withFormatReminder(history, [], { context, placement: contextPlacement(model), protectPlayerTurn: true, ...style }),
      providerOptions: veniceOptions({ model: { id: model } }),
      maxRetries: 0, maxOutputTokens: 900, abortSignal: AbortSignal.timeout(60_000), onError: () => {},
    });
    for await (const chunk of result.textStream) raw += chunk;
    if (["error", "content-filter"].includes(await result.finishReason)) throw Error("generation");
    await recordUsage({ ...tag, ...textUsage({ totalUsage: await result.totalUsage, steps: await result.steps }) });
  } catch {
    await recordUsage({ ...tag, ok: false, billed: false });
    throw Error("generation");
  }
  // 검사가 끝나기 전에 원문, 상태 태그, 에셋이나 일부 스트림을 반환하지 않는다.
  const answer = chatPlainText(raw, { characterName: character.name, cast: character.cast, names, statusWindow: true }).trim();
  if (!answer || answer.length > 4000 || classify(answer) !== "allow") return null;
  return { model, text, answer };
}
