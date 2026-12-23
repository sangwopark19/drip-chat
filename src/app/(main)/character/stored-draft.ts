import type { CastMember, CharacterChatSettings, CharacterDetails, CharacterImage, CreatorCommand, KeywordBook, StartingScenario } from "@/db/schema";
import { splitIntroduction } from "@/lib/character-intro";
import { COVER_LABEL } from "@/lib/chat-format";
import { gameStatusWindow } from "@/lib/game";
import { storedFace } from "@/lib/face-frame";
import {
  DEFAULT_MODEL_CONFIG,
  pruneDraft,
  scenarioStart,
  withImageCodes,
  type CharacterDraft,
  type DraftCastMember,
  type DraftChatSettings,
  type DraftCommand,
  type DraftDetails,
  type DraftImage,
  type DraftKeywordBook,
  type DraftModelConfig,
  type DraftScenario,
} from "@/lib/validation/character";
import { storedStatusWindow, withKnownCommands } from "@/lib/validation/status-window";

/*
 * 제작 화면 초안(CharacterDraft)을 characters 컬럼 값으로 바꾼다 (saveCharacter). DB·세션 없이 테스트한다.
 * 객체는 항상 같은 키 순서로 다시 만든다. jsonb는 키 순서를 지키지 않아, 수정 등록의 바뀐 항목 비교(changedFields의 JSON 비교)가
 * DB에서 읽은 값과 화면에서 온 값을 다르게 보지 않게 한다.
 */

const DETAIL_TAG_KEYS = ["jobs", "interestTags", "likeTags", "dislikeTags"] as const;

/**
 * 빈 값을 뺀 새 형식 상세 정보. 이전 항목(성별·외모 등)은 초안 스키마가 이미 걸렀다.
 * start(기본 시작 설정의 날짜·장소)를 주면 date·location을 그 값으로 둔다. 화면은 더 이상 상세 정보에서 날짜·장소를 받지 않지만,
 * 이전 코드(되돌리기)는 이 값을 모든 시작 설정에 넣으므로 기본 시작 설정 값과 맞춰 둔다.
 */
export function storedDetails(details: DraftDetails, start?: { date: string; location: string }): DraftDetails & CharacterDetails {
  const out: DraftDetails = {};
  for (const key of ["info", "height", "weight"] as const) {
    const value = details[key]?.trim();
    if (value) out[key] = value;
  }
  for (const key of DETAIL_TAG_KEYS) {
    const tags = (details[key] ?? []).map((t) => t.trim()).filter(Boolean);
    if (tags.length) out[key] = tags;
  }
  for (const key of ["date", "location"] as const) {
    const value = (start ? start[key] : details[key])?.trim();
    if (value) out[key] = value;
  }
  return out;
}

/** 대표 이미지(0번)는 늘 공개하고 감정은 표지로 둔다. 코드가 없는 이미지에는 코드를 붙인다. 인물 분류는 지금 명단에 있는 인물만 남긴다(pruneDraft) */
export function storedImages(images: DraftImage[]): CharacterImage[] {
  return withImageCodes(images).map((i, index) => ({
    id: i.id,
    url: i.url,
    emotion: index === 0 ? COVER_LABEL : i.emotion,
    ...(i.hidden && index > 0 ? { hidden: true } : {}),
    ...(i.code ? { code: i.code } : {}),
    // 대표 이미지는 늘 캐릭터 본인이라 분류를 남기지 않는다 (lib/cast-assets.ts)
    ...(i.castId && index > 0 ? { castId: i.castId } : {}),
    // 대화방 얼굴 위치 (기본 위치와 같으면 저장하지 않는다)
    ...(storedFace(i.face) ? { face: storedFace(i.face) } : {}),
  }));
}

/**
 * 날짜·장소는 시작 설정마다 저장한다(AI 시작 시점·장소, 첫 답변의 날짜·장소 칩).
 * 날짜·장소 키가 없는 예전 화면의 초안만 상세 정보의 날짜·장소로 채운다(scenarioStart). 비워 둔 칸은 덮어쓰지 않는다.
 */
export function storedScenarios(scenarios: DraftScenario[], details: DraftDetails): StartingScenario[] {
  return scenarios.map((s) => ({
    id: s.id,
    title: s.title,
    situation: s.situation,
    firstMessage: s.firstMessage,
    ...scenarioStart(s, details),
    playGuide: s.playGuide,
    ...(s.recommendedPersonas?.length ? { recommendedPersonas: s.recommendedPersonas } : {}),
    replySuggestions: s.replySuggestions.filter((r) => r.trim()),
    ...scenarioCast(s),
  }));
}

/** 시작 장면 등장인물·첫 대사 화자. 고르지 않은 시작 설정에는 키를 남기지 않는다 (인물 카드를 넣기 전과 같은 모양) */
function scenarioCast(s: Pick<DraftScenario, "castIds" | "firstSpeakerId">) {
  return {
    ...(s.castIds?.length ? { castIds: [...s.castIds] } : {}),
    ...(s.firstSpeakerId ? { firstSpeakerId: s.firstSpeakerId } : {}),
  };
}

/** 인물 카드. 얼굴은 지금 에셋에 있는 것만 남긴다 (키 순서를 고정해 changedFields 비교가 흔들리지 않게 한다) */
export function storedCast(cast: DraftCastMember[], images: { id: string }[]): CastMember[] {
  const imageIds = new Set(images.map((i) => i.id));
  return cast.map((m) => ({
    id: m.id,
    name: m.name,
    aliases: [...m.aliases],
    keywords: [...m.keywords],
    role: m.role,
    profile: m.profile,
    speech: m.speech,
    relations: m.relations,
    ...(m.imageId && imageIds.has(m.imageId) ? { imageId: m.imageId } : {}),
    ...(m.pinned ? { pinned: true } : {}),
    ...(m.hideOnProfile ? { hideOnProfile: true } : {}),
  }));
}

export function storedKeywordBooks(books: DraftKeywordBook[]): KeywordBook[] {
  return books.map((b) => ({ id: b.id, ...(b.title ? { title: b.title } : {}), keywords: [...b.keywords], content: b.content }));
}

function canonicalModelConfig(config: DraftModelConfig): DraftModelConfig {
  return {
    mode: config.mode,
    outputLevel: config.outputLevel,
    thinkingLevel: config.thinkingLevel,
    models: config.models.map((m) => ({ model: m.model, outputLevel: m.outputLevel, thinkingLevel: m.thinkingLevel })),
  };
}

/** 단축어는 같은 키 순서로 다시 만든다. 없으면 키를 두지 않는다(이전 작품과 같은 값) */
function storedCommands(commands: DraftCommand[] | undefined): CreatorCommand[] | undefined {
  if (!commands?.length) return undefined;
  return commands.map((c) => ({ id: c.id, name: c.name, description: c.description, instruction: c.instruction, ...(c.format ? { format: c.format } : {}), ...(c.template ? { template: c.template } : {}) }));
}

/** 권장 출력량·로어북 적용 개수·단축어·게임·고정 상태창만 남긴다 (이전 답변 길이·생각 수준·소설 모드 키는 지운다) */
export function storedChatSettings(settings: DraftChatSettings): CharacterChatSettings {
  const commands = storedCommands(settings.commands);
  // 상태창 단축어 버튼은 지금 있는 단축어만 남긴다.
  const statusWindow = settings.game
    ? gameStatusWindow(settings.game)
    : withKnownCommands(storedStatusWindow(settings.statusWindow), new Set((commands ?? []).map((c) => c.id)));
  return {
    ...(settings.game ? { game: settings.game } : {}),
    ...(settings.modelConfig ? { modelConfig: canonicalModelConfig(settings.modelConfig) } : {}),
    ...(settings.prioritizeUserKeywords ? { prioritizeUserKeywords: true } : {}),
    ...(settings.lorebookMax !== undefined ? { lorebookMax: settings.lorebookMax } : {}),
    ...(commands ? { commands } : {}),
    ...(statusWindow ? { statusWindow } : {}),
  };
}

/** 수정 등록의 바뀐 항목(changedFields) 비교용: 저장할 때와 같은 정리를 거친 초안 */
export function comparableDraft(draft: CharacterDraft): CharacterDraft {
  const pruned = pruneDraft({ ...draft, ...splitIntroduction(draft) });
  const statusWindow = withKnownCommands(
    storedStatusWindow(pruned.chatSettings.statusWindow),
    new Set((storedCommands(pruned.chatSettings.commands) ?? []).map((c) => c.id)),
  );
  return {
    ...pruned,
    // 날짜·장소는 시작 설정에서 비교한다(상세 정보의 값은 기본 시작 설정을 따라 바뀐다).
    details: storedDetails({ ...pruned.details, date: undefined, location: undefined }),
    images: storedImages(pruned.images).map((i) => ({
      id: i.id,
      url: i.url,
      emotion: i.emotion,
      ...(i.hidden ? { hidden: true } : {}),
      ...(i.code ? { code: i.code } : {}),
      ...(i.castId ? { castId: i.castId } : {}),
      ...(i.face ? { face: i.face } : {}),
    })),
    scenarios: pruned.scenarios.map((s) => ({
      id: s.id,
      title: s.title,
      ...scenarioStart(s, pruned.details),
      situation: s.situation,
      firstMessage: s.firstMessage,
      playGuide: s.playGuide,
      ...(s.recommendedPersonas?.length ? { recommendedPersonas: s.recommendedPersonas } : {}),
      replySuggestions: s.replySuggestions.filter((r) => r.trim()),
      ...scenarioCast(s),
    })),
    keywordBooks: pruned.keywordBooks.map((b) => ({ id: b.id, title: b.title, keywords: [...b.keywords], content: b.content })),
    cast: storedCast(pruned.cast, pruned.images),
    tags: [...pruned.tags],
    chatSettings: {
      ...(pruned.chatSettings.game ? { game: pruned.chatSettings.game } : {}),
      modelConfig: canonicalModelConfig(pruned.chatSettings.modelConfig ?? DEFAULT_MODEL_CONFIG),
      lorebookMax: pruned.chatSettings.lorebookMax,
      prioritizeUserKeywords: Boolean(pruned.chatSettings.prioritizeUserKeywords),
      commands: storedCommands(pruned.chatSettings.commands) ?? [],
      ...(statusWindow ? { statusWindow } : {}),
    },
  };
}
