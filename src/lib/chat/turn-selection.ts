import type { CastMember, KeywordBook, StartingScenario } from "@/db/schema";
import { selectCast } from "@/lib/ai/cast";
import { selectLorebook, type PromptTurn } from "@/lib/ai/prompt";
import { CAST_CARD_PLACEMENT, LOREBOOK_FREE_ENTRIES, LOREBOOK_MAX_LIMIT, type CastCardPlacement } from "@/lib/config";
import { withWorldLorebook, type PromptWorld } from "@/lib/worlds/prompt";

/*
 * 한 턴에 프롬프트에 넣을 설정을 고른다: 로어북(적용 개수가 요금에 들어간다)과 인물 카드(요금 없음).
 * 본 채팅(lib/chat/context.ts)과 제작 화면 채팅 테스트(api/characters/preview)가 이 함수 하나를 써서, 테스트에서 본 선택이 실제 대화와 같다.
 * DB·세션 없이 테스트한다.
 */

/** 본 채팅의 로어북 적용 개수: 방에서 고른 값을 제작자 상한 안으로 */
export function roomLorebookLimit(roomLimit: number, creatorMax?: number) {
  return Math.min(roomLimit, creatorMax ?? LOREBOOK_MAX_LIMIT, LOREBOOK_MAX_LIMIT);
}

/** 채팅 테스트의 로어북 적용 개수: 제작자가 정한 상한까지 (정하지 않았으면 무료 개수). 이용자가 방에서 올릴 수 있는 최대치로 본다 */
export function previewLorebookLimit(creatorMax?: number) {
  return Math.min(LOREBOOK_MAX_LIMIT, Math.max(LOREBOOK_FREE_ENTRIES, creatorMax ?? LOREBOOK_FREE_ENTRIES));
}

export type TurnSettingsInput = {
  keywordBooks: KeywordBook[];
  /** 작품에 연결한 세계관 (lib/worlds). 세계관 로어북을 작품 로어북 뒤에 이어 같은 규칙으로 고른다 */
  world?: Pick<PromptWorld, "keywordBooks"> | null;
  cast?: CastMember[] | null;
  /** 모델에 보낼 대화 (기록 안에 대화 시작점이 있으면 첫 장면 포함, 새 사용자 메시지가 마지막) */
  history: PromptTurn[];
  lorebookLimit: number;
  prioritizeUserKeywords?: boolean;
  /** 이 대화의 시작 설정 (시작 장면 등장인물·첫 대사 화자) */
  scenario?: Pick<StartingScenario, "castIds" | "firstSpeakerId"> | null;
  /** 대화 시작점이 기록 안에 있는가 */
  fromStart: boolean;
  /** 가장 최근 답변에 저장된 meta.cast */
  sceneCast?: readonly string[] | null;
  /** 캐릭터 본인 이름 */
  mainName: string;
  castPlacement?: CastCardPlacement;
  /** 고정 상태창을 켠 작품인가 (activeStatusWindow). 켰으면 캐릭터 답변 끝의 상태창 태그를 빼고 로어북 키워드와 인물 이름·키워드를 찾는다 */
  statusWindow?: boolean;
};

export function selectTurnSettings(input: TurnSettingsInput) {
  // 세계관 로어북도 로어북이다: 작품 항목 뒤에 이어 같은 적용 개수 안에서 고르고, 적용 개수(요금)에 함께 센다.
  const keywordBooks = withWorldLorebook(input.keywordBooks, input.world);
  const lore = selectLorebook(keywordBooks, input.history, input.lorebookLimit, input.prioritizeUserKeywords, input.statusWindow);
  const cast = selectCast({
    cast: input.cast,
    history: input.history,
    scenario: input.scenario,
    fromStart: input.fromStart,
    sceneCast: input.sceneCast,
    mainName: input.mainName,
    statusWindow: input.statusWindow,
  });
  const placement = input.castPlacement ?? CAST_CARD_PLACEMENT;
  return {
    /** 로어북 선택 대상 (작품 로어북 + 연결한 세계관 로어북). 세계관이 없으면 작품 로어북 그대로다 */
    keywordBooks,
    appliedLore: lore.applied,
    loreTrace: lore.trace,
    /** 요금 계산에 쓰는 로어북 적용 개수 (세계관 로어북 포함). 인물 카드는 몇 장을 불러와도 여기에 세지 않는다 */
    lorebookApplied: lore.applied.length,
    castTrace: cast.trace,
    /** 불러온 인물 카드 이름 (답변 meta.castLoaded) */
    castLoaded: cast.loaded.map((m) => m.name),
    castPlacement: placement,
    /** 턴 문맥에 넣을 카드 (buildTurnContext castCards) */
    contextCards: placement === "context" ? cast.loaded : [],
    /** 시스템 프롬프트 끝에 넣을 카드 (buildSystemPrompt castCards) */
    systemCards: placement === "system" ? cast.loaded : [],
  };
}
