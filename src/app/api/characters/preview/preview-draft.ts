import { z } from "zod";
import { storedCast, storedScenarios } from "@/app/(main)/character/stored-draft";
import { mainSpeakerName, scenarioOpening, type PromptCharacter, type PromptTurn } from "@/lib/ai/prompt";
import { creatorCommands } from "@/lib/chat-commands";
import { PREVIEW_CHAT_LIMIT, SCENARIOS_MAX } from "@/lib/config";
import { activeStatusWindow, readStatusWindow, statusWindowTag, stripStatusWindow, type StatusWindowConfig } from "@/lib/status-window";
import { templateShowsImages } from "@/lib/system-template";
import { DRAFT_LIMITS, type CharacterDraft } from "@/lib/validation/character";

/*
 * 채팅 테스트(route.ts)와 추천 답변(suggestions/route.ts)이 같이 쓰는 요청·초안 해석.
 */

const MESSAGE_MAX = 4000;

/** 화면의 useChat 메시지 (user·assistant만 받는다) */
export const previewMessagesSchema = z
  .array(
    z.object({
      role: z.enum(["user", "assistant"]),
      parts: z.array(z.looseObject({ type: z.string(), text: z.string().optional() })).max(50),
    }),
  )
  .max(PREVIEW_CHAT_LIMIT * 2 + 2);

export const previewOptionsSchema = z.object({
  shortMode: z.boolean().optional(),
  personaIndex: z.number().int().min(0).max(DRAFT_LIMITS.recommendedPersonas - 1).optional(),
}).optional();

export const previewScenarioIndexSchema = z.number().int().min(0).max(SCENARIOS_MAX - 1).catch(0);

/** 채팅 테스트의 제작자 단축어: 저장 전 초안(checkDraft로 검증한 값)에서 쓸 수 있는 것만 (본 채팅과 같은 정리) */
export function previewCommands(draft: CharacterDraft) {
  return creatorCommands(draft.chatSettings);
}

export function previewTurns(messages: z.infer<typeof previewMessagesSchema>, statusWindow?: StatusWindowConfig): PromptTurn[] {
  const game = statusWindow?.gameLimits ? activeStatusWindow(statusWindow) : null;
  return messages.map((m) => {
    const text = m.parts
      .filter((p) => p.type === "text" && typeof p.text === "string")
      .map((p) => p.text)
      .join("");
    if (game && m.role === "assistant" && text.length > MESSAGE_MAX) {
      // 긴 답변에서도 맨 끝의 게임 수치를 지킨다. 검증한 숫자만 다시 붙이고 전체 크기는 그대로 제한한다.
      const state = readStatusWindow(text, game);
      const tail = state ? "\n" + statusWindowTag(game, state) : "";
      return { role: m.role, content: stripStatusWindow(text).text.slice(0, MESSAGE_MAX - tail.length) + tail };
    }
    return { role: m.role, content: text.slice(0, MESSAGE_MAX) };
  });
}

/**
 * 초안을 대화용 캐릭터·시작 장면으로 바꾼다. 날짜·장소는 상세 정보에서 골라 저장할 때처럼 시작 상황에 넣는다(첫 장면의 상태줄).
 * 이미지 표시를 끈 커스텀 작품은 캐릭터 이미지를 대화에 보여 주지 않는다.
 * 인물 카드·시작 장면 등장인물도 저장할 때와 같은 모양(storedCast·storedScenarios)으로 넣어, 본 채팅과 같은 첫 장면·명단이 된다.
 */
export function previewSetup(draft: CharacterDraft, scenarioIndex: number, names: { user: string; char: string }) {
  const cast = storedCast(draft.cast, draft.images);
  const scenarios = storedScenarios(draft.scenarios, draft.details);
  const scenario = scenarios[scenarioIndex] ?? scenarios[0] ?? null;
  const images = templateShowsImages(draft.systemTemplate) ? draft.images : [];
  const character: PromptCharacter = {
    ...(draft.chatSettings.game ? { chatSettings: { game: draft.chatSettings.game } } : {}),
    name: draft.name,
    description: draft.description,
    aiSummary: draft.aiSummary,
    systemTemplate: draft.systemTemplate,
    systemPrompt: draft.systemPrompt,
    details: draft.details,
    images: draft.images,
    keywordBooks: draft.keywordBooks,
    cast,
  };
  const opening = scenarioOpening(scenario, names, images, { cast, mainSpeaker: mainSpeakerName(character), speakerMarkers: true });
  return { scenario, images, character, cast, opening };
}
