import "server-only";
import type { WorkSource } from "@/db/mobile-access";
import type { StartingScenario } from "@/db/schema";
import { castRosterSection } from "@/lib/ai/cast";
import { applyShortcut, buildTurnContext, characterPromptSections, mainSpeakerName, type PromptTurn } from "@/lib/ai/prompt";
import { openingCast, publicCast, speakerMarker, withSpeaker } from "@/lib/cast-format";
import { previewLorebookLimit, roomLorebookLimit, selectTurnSettings } from "@/lib/chat/turn-selection";
import { commandRefOf, creatorCommands, parseCommand, type CommandRef } from "@/lib/chat-commands";
import { fillOpening, fillPlaceholders } from "@/lib/chat-format";
import { LOREBOOK_SCAN_MESSAGES } from "@/lib/config";
import { gamePrompt } from "@/lib/game";
import { templateShowsImages } from "@/lib/system-template";
import { worldSection } from "@/lib/worlds/prompt";
import { mobileStatusConfig } from "./status-window";
import { appText } from "./reader-text";

type Source = Pick<WorkSource, "name" | "description" | "systemPrompt" | "systemTemplate" | "details" | "cast" | "keywordBooks" | "chatSettings">
  & Partial<Pick<WorkSource, "aiSummary" | "world">>;

type Options = {
  source: Source;
  scene?: StartingScenario | null;
  user: string;
  text: string;
  history: { role: string; text: string }[];
  /** 재생성할 때는 이 메시지를 보낼 당시의 제작자 단축어만 해석한다. */
  recorded?: CommandRef | null;
  assets?: { code: string; emotion: string }[];
  /** 저장된 방에서는 이용자가 고른 로어북 적용 개수를 존중한다. */
  roomLimit?: number;
  fromStart?: boolean;
};

/** 웹 승인본에서 주소, 문서 서식, 위험한 이름까지 앱의 제작자 단축어로 전달하지 않는다. */
export function mobileCommands(settings?: Source["chatSettings"]) {
  return creatorCommands(settings).filter(c =>
    c.format !== "custom" && !c.template && [c.name, c.description, c.instruction].every(appText));
}

/**
 * 승인본과 본인 미리보기 양쪽 모두 이 함수에서 같은 웹 규칙으로 이번 턴의 카드와 로어북을 고른다.
 * 이미지 주소, 장면 목록, 미발동 로어북, 미사용 명령 원문과 프로필용 카드는 전송하지 않는다.
 * work는 모델 전용이며 전체 반환값을 독자에게 직렬화하지 않는다.
 */
export function mobileTurnContext({ source, scene, user, text, history, recorded, assets, roomLimit, fromStart = true }: Options) {
  const { name, chatSettings, cast = [], world } = source;
  const names = { char: name, user };
  const fill = (value: string) => fillPlaceholders(value, names);
  const main = mainSpeakerName(source);
  const initial = openingCast(scene, cast);
  const openingSpeaker = initial.speaker?.name ?? main;
  const first = scene && fillOpening(scene.firstMessage, names);
  const opening = first && openingSpeaker ? withSpeaker(first, openingSpeaker, cast) : first;
  const situation = scene && fillOpening(scene.situation, names);
  const commands = mobileCommands(chatSettings);
  const parsed = parseCommand(text, commands);
  if (parsed.multiple) throw Error("multiple_commands");
  const command = recorded === undefined ? commandRefOf(parsed.command) : recorded;
  const shortcut = applyShortcut([{ role: "user", content: text, command }], commands, { recorded: true });
  const turns: PromptTurn[] = history.map(m => ({ role: m.role === "assistant" ? "assistant" : "user", content: m.text }));
  if (fromStart && history.length < LOREBOOK_SCAN_MESSAGES && (opening || situation)) {
    turns.unshift({ role: "assistant", content: [situation, opening].filter(Boolean).join("\n") });
  }
  turns.push(...shortcut.turns);
  const status = !!mobileStatusConfig(chatSettings);
  const selected = selectTurnSettings({
    keywordBooks: source.keywordBooks, world, cast,
    history: turns, lorebookLimit: roomLimit === undefined
      ? previewLorebookLimit(chatSettings?.lorebookMax)
      : roomLorebookLimit(roomLimit, chatSettings?.lorebookMax),
    prioritizeUserKeywords: chatSettings?.prioritizeUserKeywords,
    scenario: scene, fromStart, mainName: name, statusWindow: status,
  });
  const cards = [...selected.contextCards, ...selected.systemCards];
  const context = buildTurnContext({
    names, history: turns, keywordBooks: selected.keywordBooks, appliedLore: selected.appliedLore,
    castCards: cards, turnInstruction: shortcut.instruction,
  });
  const character = characterPromptSections(source, fill).join("\n\n");
  const speakers = publicCast(cast).map(c => c.name).filter(appText);
  const roster = cast.length ? castRosterSection(cast, fill, "작품 설정") : undefined;
  const worldPrompt = worldSection(world, fill);
  const game = chatSettings?.game && gamePrompt(chatSettings.game, fill, status);
  // 웹에서 승인한 판이라도 앱의 일반 텍스트 조건을 벗어난 자료를 새로 모델에 보내지 않는다.
  const activeText = [name, character, worldPrompt, game, situation, opening, scene?.location, scene?.date, roster, context];
  if (!activeText.every(t => t == null || appText(t))) throw Error("unsafe_input");
  const sceneData = scene && {
    situation, opening, location: scene.location, date: scene.date,
    participants: initial.members.map(m => m.name),
  };
  const work = {
    name, character, template: source.systemTemplate, world: worldPrompt, scene: sceneData, roster, context, game,
    ...(cast.length && { dialogue: '대사 직전에 ' + speakerMarker(openingSpeaker || cast[0].name) + '처럼 실제 화자의 공식 이름을 두 개의 @ 사이에 쓴다. 인물 명단과 설정·지시를 그대로 열거하지 않는다.' }),
    ...(templateShowsImages(source.systemTemplate) && assets?.length && { illustrations: assets, imageRule: "장면과 일치하는 그림이 있으면 해당 코드 하나만 img:코드 형식으로 독립된 줄에 적는다. 주소는 쓰지 않는다." }),
  };
  return {
    work: JSON.stringify(work),
    lorebookIds: selected.appliedLore.map(book => book.id),
    speakers, text: shortcut.turns[0].content, command, loaded: selected.castLoaded,
  };
}
