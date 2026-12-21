import { KEYWORD_BOOKS_MAX } from "@/lib/config";
import { DRAFT_LIMITS, pruneDraft, type CharacterDraft, type DraftScenario } from "@/lib/validation/character";

/** 로어북은 모든 시작 설정에서 같은 단어를 찾는다. 시작부터 활성화되거나 분기가 겹치는 키워드는 막는다. */
export function followUpProblem(
  draft: Pick<CharacterDraft, "scenarios" | "keywordBooks">,
  scenario: DraftScenario,
  index: number,
  keyword: string,
  content: string,
) {
  const term = keyword.trim().toLowerCase();
  if (draft.keywordBooks.length >= KEYWORD_BOOKS_MAX) return "로어북이 가득 찼어요.";
  if (!term || term.length > DRAFT_LIMITS.lorebookKeyword || !scenario.replySuggestions[index]?.toLowerCase().includes(term)) {
    return "이 답변에 있는 낱말을 넣어 주세요.";
  }
  if (draft.scenarios.some(s =>
    [s.situation, s.firstMessage].some(value => value.toLowerCase().includes(term)) ||
    s.replySuggestions.some((other, i) => (s.id !== scenario.id || i !== index) && other.toLowerCase().includes(term)))) {
    return "첫 장면이나 다른 선택지와 겹쳐요. 이 답변에만 나오는 낱말을 골라 주세요.";
  }
  if (draft.keywordBooks.some(book => book.keywords.some(k => k.trim().toLowerCase() === term))) {
    return "이미 로어북에 있는 낱말이에요. 로어북 탭에서 확인해 주세요.";
  }
  if (!content.trim() || content.trim().length > DRAFT_LIMITS.lorebookContent) return "선택 후 달라질 장면을 적어 주세요.";
  return null;
}

export const PREVIEW_SHORT_TURNS = 5;

/** 채팅 테스트 분량만 짧게 한다. 비회원 체험이나 이용자의 모델·차감 조건에 관여하지 않는다. */
export function shortPreview(enabled: boolean, userTurns: number, adult: boolean) {
  return enabled && !adult && userTurns >= 1 && userTurns <= PREVIEW_SHORT_TURNS;
}

export function previewPersona(scenario: DraftScenario | undefined, index: number | undefined) {
  const p = index === undefined ? null : scenario?.recommendedPersonas?.[index];
  return p?.name.trim() && p.description.trim() ? { name: p.name.trim(), description: p.description.trim() } : null;
}

/** 문자 그대로 찾아 검수할 지점을 알려 준다. 답변의 의미·기억 성공 여부는 제작자가 읽고 판단한다. */
export function inspectReply(text: string, term: string) {
  const needle = term.trim().toLowerCase();
  return { length: [...text.trim()].length, found: needle ? text.toLowerCase().includes(needle) : null };
}

export type PreviewOptions = { shortMode?: boolean; personaIndex?: number };

/** 서버는 검증 후 빈 장면·역할을 걷어 낸다. 앞에 빈 칸이 있어도 원래 선택으로 시험한다. */
export function previewTarget(draft: CharacterDraft, index: number, settings: PreviewOptions) {
  const selected = draft.scenarios[index];
  const role = previewPersona(selected, settings.personaIndex);
  const { scenarios } = pruneDraft(draft);
  const scenarioIndex = scenarios.findIndex(s => s.id === selected?.id);
  const personaIndex = role
    ? scenarios[scenarioIndex]?.recommendedPersonas?.findIndex(p => p.name.trim() === role.name && p.description.trim() === role.description)
    : undefined;
  return {
    scenarioIndex: Math.max(0, scenarioIndex),
    options: { shortMode: settings.shortMode, personaIndex: personaIndex === -1 ? undefined : personaIndex },
  };
}

export function nextCheck(turn: number) {
  if (turn <= 1) return "첫마디에 따라 다른 일이 일어나나요? 초기화 후 다른 선택과 비교해 보세요.";
  if (turn < PREVIEW_SHORT_TURNS) return "짧게 거절해도 캐릭터가 그 뜻을 존중하나요? 독자의 다음 행동은 비워 두세요.";
  if (turn === PREVIEW_SHORT_TURNS) return "이번에 부른 이름과 약속, 거절한 내용을 다음 답변과 비교해 보세요.";
  return "답변이 길어져도 말투와 관계가 이어지나요? 처음의 선택을 바꾸거나 잊지 않았는지 살펴보세요.";
}
