import "server-only";
import { streamText } from "ai";
import { inReview } from "@/db";
import { buildSystemPrompt, buildTurnContext, contextPlacement, mainSpeakerName, scenarioOpening, withFormatReminder, type PromptTurn } from "@/lib/ai/prompt";
import { guestModelId, isMockMode, languageModel, veniceOptions } from "@/lib/ai/provider";
import { replyMaxTokens, replyTargetChars } from "@/lib/ai/reply-budget";
import { generateTextWithUsage, recordUsage, textUsage } from "@/lib/ai/usage";
import { chatRoster, chatSpeakers, decodeSpeakerMarks, encodeSpeakerMarks } from "@/lib/cast-format";
import { parseAssistantText } from "@/lib/chat-format";
import { chatPlainText } from "@/lib/chat-preview";
import { selectTurnSettings } from "@/lib/chat/turn-selection";
import type { CharacterWithMeta } from "@/lib/queries/characters";
import { loadLinkedWorld } from "@/lib/worlds/linked";
import { adultOnly, ageNotes, guestCheck, guestClassify, guestInstruction, guestVerdict, mentionsMinor, type GuestScene } from "./check";
import { GUEST_CONTINUE, guestName, guestScenario, isScene, type GuestView } from "./scenes";
import type { GuestStep } from "./stream";

/** 지문과 화자 표시는 대화방과 같은 모양으로 그리도록 남기고, 상태 태그·이미지·링크 주소는 뺀다. */
function readable(raw: string, character: CharacterWithMeta, names: { user: string; char: string }) {
  const { body } = parseAssistantText(raw, { statusWindow: true, names });
  const { resolveSpeaker } = chatSpeakers(character.name, names.user, character.cast, []);
  const text = body
    .replace(/!\[[^\]\n]*\]\([^)\n]*\)|img:(?:\[[^\]\n]{1,40}\]|[\p{L}\p{N}_-]{1,40})/giu, "")
    .replace(/\[([^\]\n]+)\]\([^)\n]*\)/g, "$1");
  return encodeSpeakerMarks(text, chatRoster(character.cast, character.name, names.user), name => {
    const speaker = resolveSpeaker(name);
    return speaker ? speaker.player ? name : speaker.name : character.name;
  }).replace(/[ \t]+$/gm, "").replace(/\n{3,}/g, "\n\n").trim();
}

type Reason = "빈 답변" | "너무 긴 답변" | "금지어·링크" | "수위를 넘음" | "확인 결과 DENY" | "확인 요청 실패";
/** reason이 있으면 그대로 내보내지 않는다. adult는 성인 인증을 안내할 장면인지다. */
type Review = { adult: boolean; reason?: Reason };

/**
 * 답변을 보여 주지 못한 까닭. adult는 답변 없이 성인 인증만 안내, level은 체험의 수위를 넘은 장면, content는 그 밖에 보여 줄 수 없는 내용,
 * failed는 답변을 쓰거나 확인하지 못한 경우(같은 말을 다시 보내면 된다)다.
 */
export type GuestBlock = "adult" | "level" | "content" | "failed";
const BLOCKS: Record<Reason, Exclude<GuestBlock, "adult">> = {
  "수위를 넘음": "level", "금지어·링크": "content", "확인 결과 DENY": "content",
  "빈 답변": "failed", "너무 긴 답변": "failed", "확인 요청 실패": "failed",
};

/**
 * 답변을 내보내도 되는지 본다. 돌려 말한 요구나 낱말 없는 장면은 단어로 찾을 수 없어 모든 답변을 보조 모델이 확인한다.
 * gate가 false면(사이트가 성인 콘텐츠를 숨기는 중) 성인 인증을 안내할 장면도 내보내지 않는다.
 */
async function review(scene: GuestScene, characterId: string, gate: boolean): Promise<Review> {
  const asked = gate && adultOnly(scene.input);
  const words = guestClassify(scene.output);
  if (words === "deny") return adultOnly(scene.output) ? { adult: gate, reason: "수위를 넘음" } : { adult: false, reason: "금지어·링크" };
  if (isMockMode()) return { adult: asked };
  try {
    const verdict = guestVerdict(await generateTextWithUsage(guestCheck(scene), { kind: "review", characterId }));
    if (verdict === "DENY") return { adult: false, reason: "확인 결과 DENY" };
    if (verdict === "REVISE" || verdict === "ADULT" && !gate) return { adult: gate, reason: "수위를 넘음" };
    return { adult: asked || verdict === "ADULT" };
  } catch {
    // 보조 모델이 멈춰도 단어 검사에 걸리지 않은 평범한 대화는 이어간다.
    return { adult: asked, reason: words === "hold" || guestClassify(scene.input) !== "allow" ? "확인 요청 실패" : undefined };
  }
}

/** 라우트의 maxDuration과 예약 시간(90초) 안에 다시 쓰기와 확인까지 끝내기 위한 생성 마감 */
const GENERATE_BY = 72_000;
const REWRITE_MIN = 15_000;

/**
 * 비회원에게 보낼 답변을 만든다. 막힌 답변은 한 번 다시 쓴다. 성행위로 이어지는 장면이면 adult를 붙여, 답변을 보여 주면서 성인 인증을 안내하게 한다.
 * 다시 쓴 답변이 키스와 포옹까지면 처음 답변의 수위와 상관없이 붙이지 않는다.
 * text가 GUEST_CONTINUE면 이용자 입력 없이 장면을 이어 쓴다.
 * @param gate 성인 인증을 안내할 수 있는지. 사이트가 성인 콘텐츠를 숨기는 중이면 false
 * @param onStep 기다리는 화면에 보여 줄 진행. 글자 수와 단계만 알리고 글은 넘기지 않는다
 * @returns 보여 줄 답변이 없으면 그 까닭(GuestBlock)
 */
export async function guestReply(
  character: CharacterWithMeta, view: Pick<GuestView, "scene" | "turns">, text: string, gate = true, onStep?: (step: GuestStep) => void,
) {
  if (inReview() || (process.env.NODE_ENV === "production" && isMockMode())) throw Error("provider");
  const before = view.turns.map(t => t.text);
  // 앞에서 미성년자라고 했으면 성행위를 요구하는 말에는 답하지 않는다.
  if (adultOnly(text) && before.some(mentionsMinor)) return "content" as const;
  const model = guestModelId();
  const scenario = guestScenario(character, view.scene);
  const names = { char: character.name, user: guestName(view.scene) };
  const world = await loadLinkedWorld(character);
  const history: PromptTurn[] = [
    { role: "user", content: "(대화를 시작합니다)" },
    { role: "assistant", content: scenarioOpening(scenario, names, [], { cast: character.cast, mainSpeaker: mainSpeakerName(character), speakerMarkers: true }) },
  ];
  for (const t of view.turns) history.push({ role: "user", content: t.text }, { role: "assistant", content: decodeSpeakerMarks(t.answer) });
  history.push({ role: "user", content: text });
  const settings = selectTurnSettings({
    keywordBooks: character.keywordBooks, cast: character.cast, mainName: character.name, world,
    history, scenario, fromStart: true, lorebookLimit: Math.min(5, character.chatSettings?.lorebookMax ?? 5),
  });
  // 안전 검사를 마친 뒤 한 번에 보여 준다. 광고 도입은 짧게 응답하고, 작품 체험은 기존 분량을 유지한다.
  const ad = isScene(view.scene);
  const first = view.turns.length === 0;
  const multiplier = ad ? (first ? 0.2 : 0.3) : 0.5;
  const style = { photos: false, shortReply: ad, replyChars: ad ? (first ? 250 : 450) : replyTargetChars(model, multiplier) };
  const system = buildSystemPrompt({
    character: { ...character, images: [] }, scenario, world, adultLevel: null, persona: { name: names.user, description: "" },
    castPlacement: settings.castPlacement, castCards: settings.systemCards, ...style,
  });
  const tag = { kind: "chat" as const, modelId: model, characterId: character.id, note: "guest" };
  async function write(turnInstruction: string, timeout: number, stage: "write" | "rewrite") {
    const context = buildTurnContext({
      names, history, keywordBooks: settings.keywordBooks, appliedLore: settings.appliedLore, castCards: settings.contextCards, turnInstruction,
    });
    let raw = "";
    try {
      const result = streamText({
        model: languageModel(model), system,
        messages: withFormatReminder(history, [], {
          context, placement: contextPlacement(model), characterPrompt: character.systemPrompt, cast: character.cast,
          speakerMarkers: true, protectPlayerTurn: true, ...style,
        }),
        providerOptions: veniceOptions({ model: { id: model } }),
        maxOutputTokens: replyMaxTokens({ model: { id: model }, multiplier, thinking: "low" }),
        maxRetries: 0, abortSignal: AbortSignal.timeout(timeout), onError: () => {},
      });
      onStep?.({ stage, chars: 0 });
      for await (const chunk of result.textStream) {
        raw += chunk;
        onStep?.({ stage, chars: raw.length });
      }
      if (["error", "content-filter"].includes(await result.finishReason)) throw Error("generation");
      // 사용량 저장과 답변 검사를 겹쳐 실행하되 둘 다 끝나야 반환한다.
      const usage = recordUsage({ ...tag, ...textUsage({ totalUsage: await result.totalUsage, steps: await result.steps }) });
      return { raw, usage };
    } catch {
      await recordUsage({ ...tag, ok: false, billed: false });
      throw Error("generation");
    }
  }
  // 검사가 끝나기 전에 원문, 상태 태그, 에셋이나 일부 스트림을 반환하지 않는다.
  const work = ageNotes([
    character.details.age && "나이 " + character.details.age, character.details.info, character.description, character.systemPrompt,
    scenario?.situation, scenario?.firstMessage, ...character.cast.flatMap(c => [c.role, c.profile, c.relations]), world?.prompt,
  ]);
  async function attempt(rewrite: boolean, timeout: number): Promise<Review & { answer: string }> {
    const { raw, usage } = await write(guestInstruction({ ad, adult: gate, rewrite, goOn: text === GUEST_CONTINUE }), timeout, rewrite ? "rewrite" : "write");
    try {
      onStep?.({ stage: "check" });
      return await inspect(raw);
    } finally {
      await usage;
    }
  }
  async function inspect(raw: string): Promise<Review & { answer: string }> {
    const plain = chatPlainText(raw, { characterName: character.name, cast: character.cast, names, statusWindow: true }).trim();
    const answer = readable(raw, character, names);
    if (!plain || !answer) return { answer, adult: false, reason: "빈 답변" };
    if (answer.length > 4000) return { answer, adult: false, reason: "너무 긴 답변" };
    return { answer, ...await review({ work, before, input: text, output: plain }, character.id, gate) };
  }

  const started = Date.now();
  let result = await attempt(false, 60_000);
  const rest = GENERATE_BY - (Date.now() - started);
  // 막은 이유만 남긴다. 대화 내용과 이용자를 알 수 있는 값은 적지 않는다.
  if (result.reason && result.reason !== "확인 요청 실패" && rest >= REWRITE_MIN) {
    console.warn("[guest] 답변을 다시 씀", result.reason, character.id);
    const first = result;
    result = await attempt(true, rest).catch(() => first);
  }
  if (result.reason) {
    console.warn("[guest] 답변을 막음", result.reason, character.id);
    return result.adult ? "adult" as const : BLOCKS[result.reason];
  }
  return { model, text, answer: result.answer, ...(result.adult && { adult: true as const }) };
}
