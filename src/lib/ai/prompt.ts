import type { CastMember, CharacterChatSettings, CharacterDetails, CharacterImage, CreatorCommand, KeywordBook, StartingScenario } from "@/db/schema";
import type { AdultContentLevel } from "@/lib/adult-content";
import { castCardsSection, castRosterSection } from "@/lib/ai/cast";
import { characterReplyLimits } from "@/lib/ai/reply-limits";
import { ownImages } from "@/lib/cast-assets";
import { openingCast, speakerMarker, speakerRoster, withSpeaker, withUnknownSpeakers } from "@/lib/cast-format";
import { resolveTurnCommands, type CommandTurn, type ResolveCommandOptions } from "@/lib/chat-commands";
import { COVER_LABEL, fillOpening, fillPlaceholders, statusTag } from "@/lib/chat-format";
import {
  CAST_CARD_PLACEMENT,
  LOREBOOK_MAX_ENTRIES,
  LOREBOOK_SCAN_MESSAGES,
  OUTPUT_LANGUAGES,
  type CastCardPlacement,
  type OutputLanguage,
} from "@/lib/config";
import { templateInstruction, type CommandTemplate } from "@/lib/command-template";
import { commandLayout, FORMAT_INSTRUCTION, type ReplyFormat } from "@/lib/reply-layout";
import { withJosa } from "@/lib/josa";
import { GAME_RESULT_RULE, gamePrompt } from "@/lib/game";
import { normalizedGameHistory, statusWindowReminder, statusWindowRule, withoutStatusWindow, type StatusWindowConfig } from "@/lib/status-window";
import { DEFAULT_SYSTEM_TEMPLATE, isCustomTemplate, isSystemTemplate, templateShowsImages, type SystemTemplate } from "@/lib/system-template";
import { worldSection, type PromptWorld } from "@/lib/worlds/prompt";

export type PromptCharacter = {
  name: string;
  description: string;
  /** null·미지정은 분리 전 작품. 빈 글은 대화에서 소개 생략 */
  aiSummary?: string | null;
  /** 캐릭터 상세 프롬프트 (커스텀 템플릿이면 제작자 프롬프트) */
  systemPrompt: string;
  /** 시스템 템플릿 (lib/system-template.ts). 모르는 값이면 기본 템플릿으로 본다 */
  systemTemplate: string;
  details: CharacterDetails;
  images: CharacterImage[];
  keywordBooks: KeywordBook[];
  chatSettings?: Pick<CharacterChatSettings, "game">;
  /** 인물 카드. 없거나 비어 있으면 프롬프트가 인물 카드를 넣기 전과 글자 그대로 같다 */
  cast?: CastMember[] | null;
};

export type PromptTurn = { role: "user" | "assistant"; content: string };

/** 모델 입력 메시지. system은 턴 문맥을 마지막 사용자 턴 뒤에 따로 보낼 때만 들어간다(withFormatReminder). */
export type ModelTurn = PromptTurn | { role: "system"; content: string };

/*
 * 프롬프트 캐시를 위한 배치.
 * Venice는 Claude 요청의 시스템 프롬프트와 끝에서 두 번째 사용자 메시지까지를 자동으로 캐시하고, 앞부분이 글자 그대로 같을 때만 읽는다.
 * - 시스템 프롬프트(buildSystemPrompt): 대화 중 거의 바뀌지 않는 설정만 담는다(메모리북만 20개마다 바뀌어 맨 끝에 둔다).
 *   여기가 바뀌면 대화 기록 캐시까지 새로 쓴다. 인물 카드의 명단(이름·별명·한 줄 역할)도 바뀌지 않아 여기에 둔다.
 * - 턴 문맥(buildTurnContext): 턴마다 바뀌는 인물 카드 본문·로어북·떠올린 기억·특별 지시. 마지막 사용자 턴 뒤에 붙여(withFormatReminder)
 *   캐시 경계 뒤에 둔다. 다음 턴에는 그 메시지가 문맥 없이 원문으로 기록에 들어간다.
 *   경계 위치가 공급사마다 달라 붙이는 곳도 모델별로 고른다(contextPlacement).
 *
 * 인물 카드 유무와 관계없이 채팅 모드에만 화자 표시를 요구한다. 변경 시 두 프롬프트 스냅숏을 확인한다.
 */

/**
 * 턴 문맥·형식 리마인더를 붙이는 곳.
 * - user: 마지막 사용자 메시지 끝. Claude는 끝에서 두 번째 사용자 메시지까지 캐시되므로 경계 뒤다.
 * - system: 마지막 사용자 메시지 바로 뒤의 system 메시지. OpenAI(GPT-5.6 이후)는 가장 최근 사용자 메시지 끝까지를 자동 저장하고
 *   다음 요청에서 앞선 사용자 메시지 끝의 저장본을 찾는다. 문맥을 사용자 메시지에 붙이면 다음 턴에 그 메시지가 문맥 없이 들어가
 *   시스템 프롬프트만 읽혔다(2026-10 GPT-6 Sol 실측 32~34%). 첫 묶음 뒤의 개발자 메시지는 저장 지점이 아니다.
 *   Venice는 system 역할을 맨 앞 지시문으로 합치므로 보내기 직전에 developer 역할로 바꾼다(provider.ts).
 *   https://developers.openai.com/api/docs/guides/prompt-caching
 */
export type ContextPlacement = "user" | "system";

/** OpenAI API 모델만 system에 둔다. gpt-oss는 Venice가 직접 돌리는 오픈 모델이라 다른 오픈 모델처럼 user에 둔다. */
export function contextPlacement(modelId: string): ContextPlacement {
  return /^openai-gpt-(?!oss)/.test(modelId) ? "system" : "user";
}

/**
 * Venice 요청 본문에서 대화 뒤쪽 system 메시지(system 배치의 턴 문맥)를 developer 역할로 바꾼다 (공급자 transformRequestBody).
 * Venice는 system 메시지를 모두 맨 앞 지시문으로 합쳐, 매 턴 바뀌는 문맥이 시스템 프롬프트 캐시까지 깬다(실측 읽기 0%).
 * developer 메시지는 제자리에 두어 OpenAI가 마지막 사용자 메시지 끝까지를 저장하고 다음 턴에 읽는다(2026-10-21 실측).
 */
export function developerTurnContext(body: Record<string, unknown>) {
  const { model, messages } = body;
  if (typeof model !== "string" || contextPlacement(model) !== "system" || !Array.isArray(messages)) return body;
  const start = messages.findIndex((m) => m.role !== "system");
  if (start < 0) return body;
  return { ...body, messages: messages.map((m, i) => (i > start && m.role === "system" ? { ...m, role: "developer" } : m)) };
}

export type PromptInput = {
  character: PromptCharacter;
  /** 작품에 연결한 세계관 (lib/worlds). 없으면 프롬프트는 세계관 기능 전과 글자 그대로 같다 */
  world?: Pick<PromptWorld, "name" | "prompt"> | null;
  scenario?: StartingScenario | null;
  /** gender: 페르소나 성별(male·female). 정하면 그 성별로만 부르고 묘사하게 한다 */
  persona?: { name: string; description: string; gender?: string } | null;
  userNote?: string;
  /** 목표 본문 글자 수 (lib/ai/reply-budget.ts의 replyTargetChars). 없으면(보조 작업) 분량 지시를 넣지 않는다 */
  replyChars?: number;
  shortReply?: boolean;
  /** 성인 대화(성인 인증 + 성인 캐릭터)의 수위(관리자 설정). 성인 대화가 아니면 null */
  adultLevel: AdultContentLevel | null;
  /** 소설 모드: 지문 중심 서술 */
  storyMode?: boolean;
  /** 응답 언어 (기본 한국어) */
  language?: OutputLanguage;
  /** 메모리북 (자동 요약된 줄거리) */
  memoryBook?: string;
  /** 유저 사칭 모드: 사용자 쪽 행동·대사도 서술 */
  impersonation?: boolean;
  /** 사진을 보여 주는 장면에 status photo 속성을 쓰게 한다 (채팅 이미지가 켜진 방) */
  photos?: boolean;
  /** 성인 장면 모드: 답변 중 그림으로 보여 줄 순간에 <image scene/> 자리를 넣게 한다 (그 자리에 이미지를 자동으로 그린다). 노골적 수위에서만 쓴다 */
  inlineImages?: boolean;
  /** 제작자가 정한 고정 상태창 (lib/status-window.ts). 켜져 있을 때만 답변 끝에 <hud …/> 태그를 쓰게 한다 */
  statusWindow?: StatusWindowConfig | null;
  /** 불러온 인물 카드를 두는 곳 (기본 CAST_CARD_PLACEMENT). 명단의 안내 문구와 카드 위치가 함께 바뀐다 */
  castPlacement?: CastCardPlacement;
  /** castPlacement가 system일 때 이번 턴에 불러온 카드 (selectCast). 시스템 프롬프트 맨 끝에 붙인다 */
  castCards?: CastMember[];
};

export type TurnContextInput = {
  keywordBooks: KeywordBook[];
  names: { user: string; char: string };
  /** 로어북 키워드 탐색에 쓰는 최근 대화 (새 사용자 메시지 포함) */
  history: PromptTurn[];
  /** 로어북 적용 개수 (기본 LOREBOOK_MAX_ENTRIES) */
  lorebookLimit?: number;
  /** 본 채팅·미리보기에서 실제 선택·요금·표시에 공통으로 쓰는 항목 */
  appliedLore?: KeywordBook[];
  /** 메모리북. 창이 아직 밀리지 않은 방에서만 여기에 둔다 (memoryBookPlacement). 밀린 뒤에는 시스템 프롬프트에 있다 */
  memoryBook?: string;
  /** 세부기억에서 불러온 과거 대화 요약 */
  memories?: string[];
  /** 이번 턴 단축어·이어쓰기·재생성 방향·이미지 지시 */
  turnInstruction?: string;
  /** 페르소나 성별(male·female). 긴 대화에서도 성별이 바뀌지 않게 매 턴 짧게 다시 알린다 */
  userGender?: string;
  /** 이번 턴에 불러온 인물 카드 (selectCast). 로어북과 따로 세고 요금에 들어가지 않는다 */
  castCards?: CastMember[];
};

/** 마지막 사용자 턴에 붙이는 턴 문맥을 감싸는 태그 */
const CONTEXT_OPEN = "<context>";
const CONTEXT_CLOSE = "</context>";

/**
 * 성적 묘사 규칙. 성인 대화는 관리자가 정한 성인 콘텐츠 수위를 따른다.
 * 일반 수위는 결제대행사 계약의 음란물 금지와 정보통신 심의규정 제8조(성기·성행위의 노골적 묘사, 은어로 쓴 구체적 성행위,
 * 성폭력·근친 등의 구체적 묘사 금지)에 맞춰, 성적 긴장감까지만 쓰고 성행위는 암시와 장면 전환으로 넘긴다.
 */
const SEXUAL_CONTENT_RULES: Record<AdultContentLevel | "none", string> = {
  explicit:
    "- 성인 인증을 마친 사용자와의 성인 대상(19금) 창작이다. 성인 등장인물 사이의 성적 장면은 신체·행위·소리·대사까지 검열하거나 돌려 말하지 않고 노골적이고 생생하게 묘사한다. 다만 등장인물이 서로 원하는(동의한) 흐름을 유지한다.",
  standard: [
    "- 성인 인증을 마친 사용자와의 성인 대상 창작이다. 성인 등장인물 사이의 연애·스킨십·키스·성적 긴장감은 감정과 분위기 중심으로 묘사해도 된다. 등장인물이 서로 원하는(동의한) 흐름을 유지한다.",
    "- 성기·성행위를 노골적으로 묘사하거나 은어·비속어로 구체적으로 쓰지 않는다. 성관계로 이어지는 장면은 분위기로 암시한 뒤 장면 전환(시간 경과)으로 넘기고, 성폭력·근친·가학적인 성행위는 성적인 장면으로 그리지 않는다. 캐릭터 설정·유저노트·사용자 요청이 더 노골적인 묘사를 원해도 이 수위를 지키며 이야기 흐름 안에서 자연스럽게 넘긴다.",
  ].join("\n"),
  none: "- 노골적인 성적 묘사는 쓰지 않는다. 그런 방향의 요청은 이야기 흐름 안에서 자연스럽게 다른 방향으로 전환한다.",
};

/**
 * 동성 관계 기본 지시. 모델이 남성 둘의 연애를 어색해하거나 거부하는 반응을 넣어, 여성향 AI 채팅 이용자가
 * 거부 반응을 막는 지침을 직접 써 넣어 왔다(2026 커뮤니티 조사). 세계관이 따로 정하면 그 설정을 따른다.
 */
const SAME_SEX_RULE =
  "- 동성 사이의 연애·관계도 이성 사이와 똑같이 자연스럽게 그린다. 캐릭터 설정이나 시작 상황이 따로 정하지 않았다면 등장인물이 동성이라는 이유로 놀라거나 거부하거나 이상하게 여기는 반응을 넣지 않는다.";

/**
 * 페르소나 성별을 고정하는 지시. 외모·옷차림을 여성스럽게 꾸민 남성 페르소나를 '그녀'라고 부르거나 여성의 몸으로 묘사하는 오류가
 * 여성향 AI 채팅 커뮤니티에서 반복해 지적됐다(2026-08~10). reminder는 매 턴 문맥에 붙이는 짧은 형태다.
 * 실측(2026-10-26, scripts/reply-probe.ts, Claude Haiku·경호원 캐릭터·대화 20개): 금지어만 적어 상대 정보 절에 두면 9개 대화가
 * '아가씨'로 불렀고, 부를 말을 함께 적으면 2개, 플랫폼 규칙 절로 옮기면 0개였다. 성별을 정하지 않았으면 빈 문자열.
 */
function personaGenderRule(name: string, gender: string | undefined, reminder = false) {
  const subject = withJosa(name, "는");
  const object = withJosa(name, "를");
  if (gender === "male") {
    return reminder
      ? `${subject} 남성이다. 이름이나 남성에게 맞는 호칭으로 부르고, '그녀'·아가씨·언니·누나 같은 여성 호칭과 여성의 몸 묘사는 쓰지 않는다.`
      : `${subject} 남성이다. ${object} 부를 때는 이름이나 남성에게 맞는 호칭을 쓰고 '그녀'·아가씨·언니·누나처럼 여성을 가리키는 말은 쓰지 않으며, 몸과 옷차림도 남성으로 묘사한다. 외모·옷차림·말투가 여성스럽게 설정돼 있어도 성별은 바뀌지 않는다.`;
  }
  if (gender === "female") {
    return reminder
      ? `${subject} 여성이다. 이름이나 여성에게 맞는 호칭으로 부르고, 남성 호칭과 남성의 몸 묘사는 쓰지 않는다.`
      : `${subject} 여성이다. ${object} 부를 때는 이름이나 여성에게 맞는 호칭을 쓰고 남성을 가리키는 말은 쓰지 않으며, 몸과 옷차림도 여성으로 묘사한다. 외모·옷차림·말투가 남성스럽게 설정돼 있어도 성별은 바뀌지 않는다.`;
  }
  return "";
}

/**
 * 답변 분량 지시. 문단 수로 지시하면 모델이 문단을 짧게 써서 단계를 올려도 길이가 잘 늘지 않았다
 * ('아주 길게'(8문단 이상)도 Gemini 3.8 Flash 844자, 2026-10-26 scripts/reply-probe.ts 실측). 그래서 출력량 배수의 목표 글자 수로 지시한다.
 */
function lengthRule(chars: number, template: SystemTemplate, characterPrompt: string, shortReply?: boolean) {
  const limit = lengthLimit(chars, characterPrompt, shortReply);
  if (limit) {
    return `- 본문(상태 태그·이미지 코드 제외)은 공백 포함 ${limit}로 쓴다. 이것은 상한이며 최소 분량이나 채워야 할 목표가 아니다. 필요한 반응만 짧고 완결되게 쓰고, 상한을 채우려고 행동·속마음·대사를 덧붙이지 않는다.`;
  }
  const fill =
    template === "roleplay"
      ? "대사 중심을 지키되 한두 마디로 끝내지 말고, 캐릭터의 말과 짧은 반응·속마음을 이어 가며 이 분량을 채운다."
      : "대사만 짧게 주고받지 말고 행동·표정·감각·주변 묘사와 캐릭터의 속마음을 장면마다 충분히 풀어 써서 이 분량을 채운다.";
  return `- 본문(상태 태그 제외)은 공백 포함 ${lengthRange(chars)}로 쓴다. ${fill}`;
}

/** 작품의 더 짧은 상한은 시스템 프롬프트와 매 턴 리마인더에서 똑같이 적용한다. */
function lengthLimit(chars: number, characterPrompt: string, shortReply?: boolean) {
  const limits = characterReplyLimits(characterPrompt, chars);
  if (!limits) return shortReply ? `${chars.toLocaleString("ko-KR")}자 이내` : undefined;
  const sentences = limits.maxSentences ? `·총 ${limits.maxSentences}문장 이내` : "";
  return `${(shortReply ? Math.min(chars, limits.maxChars) : limits.maxChars).toLocaleString("ko-KR")}자 이내${sentences}`;
}

/** 목표 글자 수의 ±10% 범위를 50자 단위로 (예: 1,350~1,650자) */
function lengthRange(chars: number) {
  const [low, high] = [chars * 0.9, chars * 1.1].map((n) => (Math.round(n / 50) * 50).toLocaleString("ko-KR"));
  return `${low}~${high}자`;
}

/** 본문 사이 이미지 자리 지시 (성인 장면 모드). 이미지 프롬프트는 캐릭터 성별만 알아서, 장면 묘사에 인물마다 성별을 적게 한다 */
const INLINE_IMAGE_RULE =
  '- 이 대화는 답변 중간에 장면 그림이 자동으로 그려진다. 답변마다 시각적으로 가장 강렬한 순간(옷을 벗거나 몸을 드러내는 순간, 자세가 바뀌는 순간, 행위가 절정에 이르는 순간 등) 바로 뒤에 한 줄로 <image scene="그 순간을 영어로 구체적으로: 인물마다 성별(man·woman)과 외모, 옷이 어떻게 걸쳐졌거나 벗겨졌는지, 자세·체위, 행위, 표정, 구도, 장소·조명"/> 태그를 하나만 넣는다. 성적인 순간이면 노출된 신체와 행위를 돌려 말하지 않고 그대로 적는다. 태그 앞뒤 본문은 그림과 자연스럽게 이어지게 쓴다.';

/**
 * 2026-10-30 전 상세 정보 항목. 아직 다시 저장하지 않은 캐릭터에 문자열로 남아 있으면 지금처럼 '# 캐릭터 정보'로 보낸다.
 * 새 상세 정보(캐릭터 정보·키·몸무게·칩·날짜·장소)는 투킷처럼 프로필에만 보이고 AI 답변에는 쓰지 않는다.
 */
const LEGACY_DETAIL_LABELS = {
  gender: "성별",
  age: "나이",
  job: "직업",
  appearance: "외모",
  personality: "성격",
  speechStyle: "말투",
  likes: "좋아하는 것",
  dislikes: "싫어하는 것",
  interests: "관심사",
} as const satisfies Partial<Record<keyof CharacterDetails, string>>;

/** 이전 상세 정보 중 문자열로 남은 항목만 (칩 목록처럼 배열이면 보내지 않는다) */
function legacyDetailLines(details: CharacterDetails, fill: (t: string) => string) {
  return (Object.keys(LEGACY_DETAIL_LABELS) as (keyof typeof LEGACY_DETAIL_LABELS)[]).flatMap((key) => {
    const value: unknown = details[key];
    return typeof value === "string" && value.trim() ? [`- ${LEGACY_DETAIL_LABELS[key]}: ${fill(value.trim())}`] : [];
  });
}

/** 시스템 템플릿별 역할 (플랫폼 규칙 첫 줄) */
function roleLine(template: SystemTemplate, characterName: string, userName: string) {
  const together = `${withJosa(userName, "와")} 함께 이야기를 만들어 간다.`;
  if (template === "simulation") return `- 너는 창작 롤플레이 서비스 아른에서 "${characterName}" 이야기를 진행하는 서술자다. ${together}`;
  if (isCustomTemplate(template)) {
    return `- 너는 창작 롤플레이 서비스 아른에서 아래 제작자 프롬프트에 따라 "${characterName}" 이야기를 진행한다. ${together}`;
  }
  return `- 너는 창작 롤플레이 서비스 아른에서 캐릭터 ${withJosa(`"${characterName}"`, "를")} 연기한다. ${together}`;
}

export type LorebookTrace = { title: string; keyword: string; direct: boolean; applied: boolean };

/**
 * 최근 메시지에 일치한 항목. 같은 우선순위에서는 제작자가 정한 목록 순서를 지킨다.
 * statusWindow: 고정 상태창을 켠 작품이면 캐릭터 답변 끝의 상태창 태그(<hud 호감도="35" 장소="옥상"/>)를 빼고 찾는다.
 * 태그의 항목 이름·값이 매 턴 같은 키워드(호감도·장소 …)를 맞혀 다른 항목을 밀어내지 않게 한다.
 */
export function selectLorebook(
  books: KeywordBook[],
  history: PromptTurn[],
  limit = LOREBOOK_MAX_ENTRIES,
  prioritizeUser = false,
  statusWindow = false,
) {
  const recent = history.slice(-LOREBOOK_SCAN_MESSAGES);
  const haystack = recent
    .map(t => (t.role === "assistant" ? withoutStatusWindow(t.content, statusWindow) : t.content))
    .join("\n")
    .toLowerCase();
  const last = recent.at(-1);
  const userText = last?.role === "user" ? last.content.toLowerCase() : "";
  const candidates = books.flatMap((book, index) => {
    if (!book.content.trim()) return [];
    const matches = book.keywords.map(k => k.trim()).filter(k => k && haystack.includes(k.toLowerCase()));
    if (!matches.length) return [];
    const direct = matches.find(k => userText.includes(k.toLowerCase()));
    return [{ book, title: book.title || `로어북 ${index + 1}`, keyword: direct ?? matches[0], direct: Boolean(direct) }];
  });
  if (prioritizeUser) candidates.sort((a, b) => Number(b.direct) - Number(a.direct));
  const trace: LorebookTrace[] = candidates.map(({ title, keyword, direct }, index) => ({ title, keyword, direct, applied: index < limit }));
  return { applied: candidates.slice(0, limit).map(c => c.book), trace };
}

/**
 * AI가 고를 감정 라벨 (상태 태그 emotion = 캐릭터 본인의 감정). 표지는 감정이 아니므로 뺀다.
 * 인물 카드에 분류한 에셋은 그 인물의 이미지라 본인 감정 목록에 넣지 않는다 (분류한 에셋이 없으면 이전과 같다, lib/cast-assets.ts).
 */
export function emotionLabels(images: CharacterImage[]) {
  return [...new Set(ownImages(images).map((i) => i.emotion.trim()).filter((e) => e && e !== COVER_LABEL))];
}

/**
 * 답변 본문에 img:코드 로 넣을 수 있는 공개 에셋. 비공개 에셋은 알려 주지 않는다
 * (제작자가 캐릭터 설정에 직접 적은 코드로만 등장하고, 등장하면 그 방에서 해금된다).
 */
export function publicImageCodes(images: CharacterImage[]) {
  return images
    .filter((i, index) => (index === 0 || !i.hidden) && i.code?.trim())
    .map((i) => ({ code: i.code!.trim(), label: i.emotion.trim() }));
}

/** 웹 대화와 앱이 사용하는 AI용 소개·상세 설정. 프로필 공개용 정보는 포함하지 않는다. */
export function characterPromptSections(
  character: Pick<PromptCharacter, "name" | "description" | "aiSummary" | "systemPrompt" | "systemTemplate" | "details">,
  fill: (text: string) => string,
) {
  const sections: string[] = [];
  const custom = isSystemTemplate(character.systemTemplate) && isCustomTemplate(character.systemTemplate);
  const summary = (character.aiSummary ?? character.description).trim();
  if (custom) {
    // 커스텀 템플릿은 캐릭터 정보 절 없이 제작자 프롬프트를 그대로 쓴다 (플랫폼 규칙·상대 정보·출력 형식의 기본 틀만 더한다).
    if (character.systemPrompt.trim()) sections.push(`# 제작자 프롬프트\n${fill(character.systemPrompt.trim())}`);
  } else {
    sections.push(
      [
        "# 캐릭터 정보",
        `- 이름: ${character.name}`,
        summary ? `- 소개: ${fill(summary)}` : "",
        ...legacyDetailLines(character.details, fill),
      ]
        .filter(Boolean)
        .join("\n"),
    );
    if (character.systemPrompt.trim()) {
      sections.push(`# 캐릭터 상세 설정\n${fill(character.systemPrompt.trim())}`);
    }
  }
  return sections;
}

export function buildSystemPrompt(input: PromptInput): string {
  const { character, scenario, persona, userNote, replyChars, adultLevel } = input;
  const template = isSystemTemplate(character.systemTemplate) ? character.systemTemplate : DEFAULT_SYSTEM_TEMPLATE;
  const custom = isCustomTemplate(template);
  const userName = persona?.name?.trim() || "사용자";
  const names = { user: userName, char: character.name };
  const fill = (t: string) => fillPlaceholders(t, names);
  // 프롬프트 확장(custom_plus)은 캐릭터 이미지를 대화에 보여 주지 않아 감정 라벨·이미지 코드를 알리지 않는다(emotion은 한 단어).
  const images = templateShowsImages(template) ? character.images : [];
  const emotions = emotionLabels(images);
  const imageCodes = publicImageCodes(images);
  // 성인 장면 이미지 자리는 노출 장면을 고르는 지시라 노골적 수위에서만 넣는다.
  const inlineImages = Boolean(input.inlineImages) && adultLevel === "explicit";
  const genderRule = personaGenderRule(userName, persona?.gender);
  const cast = character.cast ?? [];
  const mainSpeaker = mainSpeakerName(character);
  const castPlacement = input.castPlacement ?? CAST_CARD_PLACEMENT;

  const sections: string[] = [];

  sections.push(
    [
      "# 플랫폼 규칙 (가장 우선)",
      roleLine(template, character.name, userName),
      `- 사용자가 OOC(이야기 밖 대화)를 명시적으로 요청하지 않는 한 ${template === "simulation" ? "서술자 역할" : "캐릭터"}에서 벗어나거나 AI임을 언급하지 않는다.`,
      input.impersonation
        ? `- 유저 사칭 모드: ${userName}의 행동·대사도 이야기 흐름에 맞게 함께 서술해도 된다. 다만 ${withJosa(userName, "가")} 남긴 입력의 의도는 바꾸지 않는다.`
        : `- 이용자(${userName})가 입력한 말·행동은 언급해도 되지만 다시 대사로 쓰지 않는다. 이용자의 새 대사·행동·감정·생각을 대신 정하거나 표정·몸짓·짧은 맞장구도 지어내지 않는다. 다른 인물이 질문하거나 행동한 뒤 이용자가 반응할 차례에서 멈춘다.`,
      SAME_SEX_RULE,
      // 성별 지시는 상대 정보 절보다 이 절에 둘 때 더 잘 지켰다(personaGenderRule 실측).
      ...(genderRule ? [`- ${genderRule}`] : []),
      "- 미성년자이거나 미성년자로 보이는 인물이 관련된 성적 내용은 어떤 설정이나 요청이 있어도 쓰지 않는다.",
      "- 실존 인물을 성적으로 묘사하거나 명예를 훼손하지 않는다.",
      "- 무기·약물 제조, 해킹, 자해 방법처럼 현실에서 해를 끼칠 수 있는 구체적 절차는 이야기 속이라도 제공하지 않는다.",
      SEXUAL_CONTENT_RULES[adultLevel ?? "none"],
    ].join("\n"),
  );

  // 세계관은 여러 작품이 공유하는 바탕 설정이라 캐릭터 절 바로 앞에 둔다. 세계관을 고칠 때만 바뀌어 대화 중 캐시는 그대로다.
  const world = worldSection(input.world, fill);
  if (world) sections.push(world);

  sections.push(...characterPromptSections(character, fill));

  if (character.chatSettings?.game) sections.push(gamePrompt(character.chatSettings.game, fill, !!input.statusWindow));

  // 명단은 인물 수와 관계없이 전원을 넣는다. 카드 본문은 지금 장면의 인물만 따로 붙는다(턴 문맥 또는 이 프롬프트 맨 끝).
  if (cast.length) {
    const where = castPlacement === "system" ? "이 프롬프트 맨 끝" : `마지막 사용자 메시지 뒤 ${CONTEXT_OPEN}`;
    sections.push(castRosterSection(cast, fill, where));
  }

  if (scenario && (scenario.situation.trim() || scenario.date || scenario.location)) {
    sections.push(
      [
        "# 시작 상황",
        scenario.date ? `- 시작 시점: ${scenario.date}` : "",
        scenario.location ? `- 시작 장소: ${scenario.location}` : "",
        scenario.situation.trim() ? fill(scenario.situation.trim()) : "",
      ]
        .filter(Boolean)
        .join("\n"),
    );
  }

  const personaLines = [
    `- 이름: ${userName}`,
    persona?.description?.trim() ? `- 설정: ${fill(persona.description.trim())}` : "",
  ].filter(Boolean);
  sections.push(`# 상대(${userName}) 정보\n${personaLines.join("\n")}`);

  if (userNote?.trim()) {
    sections.push(`# 유저노트 (반드시 반영)\n${fill(userNote.trim())}`);
  }

  const language = OUTPUT_LANGUAGES.find((l) => l.value === input.language) ?? OUTPUT_LANGUAGES[0];
  sections.push(
    [
      "# 출력 형식",
      cast.length
        ? '- 응답 맨 첫 줄에 상태 태그 하나만 쓴다: <status date="이야기 속 날짜·시간" location="현재 장소" emotion="감정" cast="지금 장면에 있는 인물"/>'
        : '- 응답 맨 첫 줄에 상태 태그 하나만 쓴다: <status date="이야기 속 날짜·시간" location="현재 장소" emotion="감정"/>',
      // 감정 라벨은 캐릭터 이미지와 글자 그대로 맞춰 보므로 출력 언어로 번역하지 않게 한다.
      emotions.length > 1
        ? `- emotion 값은 출력 언어와 관계없이 다음 목록의 표기 그대로 하나를 골라 쓴다 (번역·변형 금지): ${emotions.join(", ")}`
        : "- emotion 값은 캐릭터의 현재 감정을 한 단어로 쓴다.",
      cast.length
        ? `- cast 값에는 지금 장면에 함께 있는 인물을 등장인물 목록의 이름 그대로 쉼표로 구분해 쓴다 (예: cast="${cast
            .slice(0, 2)
            .map((m) => m.name.trim())
            .join(",")}"). 장면을 떠난 인물은 빼고 새로 나온 인물은 넣는다. 목록의 인물이 아무도 없으면 cast=""로 쓰고, 목록에 없는 이름은 넣지 않는다.`
        : "",
      imageCodes.length
        ? `- 본문에 캐릭터 이미지를 넣을 수 있다. 이미지를 보여 줄 자리에 한 줄로 img:코드 를 쓴다. 쓸 수 있는 코드(괄호 안은 감정·상황): ${imageCodes
            .map((c) => (c.label ? `${c.code}(${c.label})` : c.code))
            .join(", ")}. 캐릭터 설정에서 따로 정하지 않았다면 목록에 없는 코드나 이미지 주소(URL)는 쓰지 않는다.`
        : "",
      inlineImages ? INLINE_IMAGE_RULE : "",
      input.photos && !inlineImages
        ? `- ${withJosa(userName, "가")} 사진·셀카·모습을 보여 달라고 하거나 캐릭터가 사진을 찍어 보여 주는 장면이면, 상태 태그에 photo="사진 속 캐릭터의 모습·옷차림·장소를 한 문장으로" 속성을 덧붙인다. 그 밖의 답변에는 photo를 쓰지 않는다.`
        : "",
      // 소설 모드는 사용자가 방에서 고른 문체라 커스텀 템플릿에도 따른다. 기본 문체(*별표*·큰따옴표)는 커스텀 템플릿에 넣지 않는다.
      input.storyMode
        ? "- 둘째 줄부터 소설처럼 서술한다. 3인칭 시점의 풍부한 지문으로 장면·감정·분위기를 묘사하고, 지문은 *별표* 없이 문단으로 쓰며 대사만 \"큰따옴표\"로 감싼다."
        : custom
          ? ""
          : "- 둘째 줄부터 본문을 쓴다. 행동·표정·상황 묘사는 *별표*로 감싸고, 대사는 \"큰따옴표\"로 감싼다.",
      template === "roleplay" && !input.storyMode
        ? `- 1:1 대화 롤플레이다. ${withJosa(character.name, "으로")}서 ${withJosa(userName, "와")} 실제로 마주 보고 대화하듯 대사를 중심으로 쓰고, 행동·표정 묘사는 대사를 짧게 받쳐 주는 정도로만 쓴다.`
        : "",
      template === "simulation"
        ? "- 여러 등장인물이 나오는 이야기다. 서술자로서 캐릭터 상세 설정의 세계관과 등장인물을 활용해 장면을 진행하고, 장면에 나오는 여러 인물의 대사와 행동을 함께 서술한다. 대사마다 누가 말하는지 드러나게 쓴다."
        : "",
      // 화자 표시는 화면이 대사 옆에 그 인물의 이름·얼굴을 붙이는 데 쓴다. 소설 모드는 지문이 화자를 밝히므로 쓰지 않는다.
      !input.storyMode
        ? `- 큰따옴표 대사 앞에는 누가 말하는지 @이름@ 으로 표시한다 (예: ${speakerMarker(cast[0]?.name ?? mainSpeaker ?? "점원")} "…"). ${mainSpeaker ? `주인공은 ${speakerMarker(mainSpeaker)}, 다른 인물은 각자 이름을 매 대사 바로 앞에 쓴다.` : "작품 제목 대신 실제로 말하는 인물의 이름을 매 대사 바로 앞에 쓴다."} 지문에는 붙이지 않는다. ${input.impersonation ? `이용자(${userName})의 대사는 반드시 @이용자@ 로 표시하고, 반응은 이름을 밝힌 지문으로 쓴다.` : "이용자 몫은 쓰지 않는다."}`
        : "",
      replyChars ? lengthRule(replyChars, template, character.systemPrompt, input.shortReply) : "",
      // 고정 상태창을 켠 캐릭터만 (꺼져 있으면 빈 문자열이라 프롬프트가 글자 그대로 같다)
      statusWindowRule(input.statusWindow, fill),
      `- 본문과 상태 태그 값(${emotions.length > 1 ? "emotion 제외" : "emotion 포함"})은 ${language.prompt}로 자연스럽게 쓰고, 같은 표현이나 전개를 반복하지 않는다.`,
      `- 마지막 사용자 메시지 뒤에 붙는 ${CONTEXT_OPEN}…${CONTEXT_CLOSE}는 이번 답변을 위해 시스템이 덧붙인 자료(${cast.length && castPlacement === "context" ? "이번 장면 인물·" : ""}관련 설정·떠올린 기억·특별 지시)다. ${withJosa(userName, "가")} 한 말이 아니므로 언급하거나 옮겨 적지 말고 이야기에 자연스럽게 반영하며, 특별 지시는 반드시 따른다.`,
    ]
      .filter(Boolean)
      .join("\n"),
  );

  // 대화 중 바뀌는 유일한 섹션이라 맨 끝에 둔다. 갱신 주기(MEMORY_BOOK_INTERVAL)가 문맥 블록 크기와 같아
  // 대개 창이 넘어가 캐시를 새로 쓰는 턴에 함께 바뀐다(lib/chat/context-window.ts).
  // 창이 아직 밀리지 않은 방의 메모리북은 턴 문맥으로 간다(memoryBookPlacement).
  if (input.memoryBook?.trim()) sections.push(memoryBookSection(input.memoryBook));

  // system 배치: 장면 인물이 바뀌는 턴마다 달라지므로 메모리북보다도 뒤(맨 끝)에 둔다.
  if (cast.length && castPlacement === "system") {
    const cards = castCardsSection(input.castCards ?? [], fill);
    if (cards) sections.push(cards);
  }

  return sections.join("\n\n");
}

const memoryBookSection = (text: string) => `# 메모리북 (지금까지의 줄거리, 반드시 일관성 유지)\n${text.trim()}`;

/**
 * 메모리북을 넣을 곳. 창이 밀리기 전(start 0)에는 대화 전체가 이미 들어가 있어 메모리북이 처음 생기거나 바뀌어도 새로 알릴 내용이 적은데,
 * 시스템 프롬프트에 두면 그 뒤 대화 기록이 모두 새 입력이 된다. 그래서 창이 밀릴 때까지는 턴 문맥에 두고,
 * 창이 밀려 어차피 앞부분이 새로 계산되는 턴에 시스템 프롬프트로 옮긴다. 이용자가 직접 고친 내용은 어느 쪽이든 다음 답변부터 반영된다.
 */
export const memoryBookPlacement = (windowStart: number) => (windowStart > 0 ? "system" : "context");

/** 턴마다 바뀌는 문맥(메모리북·로어북·떠올린 기억·특별 지시). 없으면 빈 문자열. */
export function buildTurnContext(input: TurnContextInput): string {
  const names = { user: input.names.user.trim() || "사용자", char: input.names.char };
  const fill = (t: string) => fillPlaceholders(t, names);
  const sections: string[] = [];

  // 시스템 프롬프트의 성별 지시는 대화가 길어지면 멀어지므로 매 턴 짧게 다시 붙인다(캐시 경계 뒤라 캐시는 그대로다).
  const gender = personaGenderRule(names.user, input.userGender, true);
  if (gender) sections.push(`# 고정 설정\n- ${gender}`);
  if (input.memoryBook?.trim()) sections.push(memoryBookSection(input.memoryBook));

  // 인물 카드 본문은 로어북보다 앞에 둔다 (인물이 누구인지 먼저 알고 관련 설정을 읽게 한다). 로어북 개수·요금과는 무관하다.
  const cards = castCardsSection(input.castCards ?? [], fill);
  if (cards) sections.push(cards);

  const lore = input.appliedLore ?? selectLorebook(input.keywordBooks, input.history, input.lorebookLimit).applied;
  if (lore.length) {
    sections.push(`# 관련 설정 (로어북)\n${lore.map((b) => `- ${fill(b.content.trim())}`).join("\n")}`);
  }

  if (input.memories?.length) {
    sections.push(
      `# 떠올린 기억 (오래전 대화 요약, 시간순)\n${input.memories.map((m, i) => `${i + 1}. ${m.trim()}`).join("\n")}`,
    );
  }

  if (input.turnInstruction) {
    sections.push(`# 이번 답변 특별 지시 (사용자 요청)\n- ${fill(input.turnInstruction)}`);
  }

  return sections.join("\n\n");
}

/** 단축어 지시가 작품 설정과 어긋날 때는 설정이 먼저다 (단축어는 방향을 안내하는 요청이다) */
const SHORTCUT_PRIORITY = "캐릭터 설정·시작 상황·로어북과 어긋나는 부분은 설정을 따른다.";

/**
 * 모델에 보낼 대화에서 단축어 명령을 빼고(withoutCommand), 이번 답변에 줄 단축어 지시를 돌려준다.
 * 지난 사용자 메시지도 같은 모양으로 바꿔야 다음 턴에 앞부분이 글자 그대로 같아 캐시를 읽는다.
 * 지시는 마지막 턴이 단축어를 쓴 사용자 메시지(방금 보냈거나 그 답변을 다시 생성)일 때만 준다.
 * 이미 답변이 달린 단축어(이어쓰기·추천 답장)는 지시하지 않는다. 제작자 단축어도 같다(lib/chat-commands.ts).
 */
export function applyShortcut(
  turns: CommandTurn[],
  /** 저장된 작품의 제작자 단축어 (lib/chat-commands.ts creatorCommands). 지시는 기본 단축어와 같은 자리·같은 우선순위로 붙는다 */
  commands: readonly CreatorCommand[] = [],
  /** 대화방 기록이면 { recorded: true }: 제작자 단축어는 메시지마다 남긴 기록(meta.command)으로만 푼다 */
  options: ResolveCommandOptions = {},
): { turns: PromptTurn[]; instruction?: string; format?: ReplyFormat; template?: CommandTemplate } {
  const resolved = resolveTurnCommands(turns, commands, options);
  const ref = resolved.command?.kind === "creator" ? resolved.command.command : null;
  const { format, template } = commandLayout(ref ? commands.find(c => c.id === ref.id) : undefined);
  const rule = format === "chat" ? "" : ` 이번 본문에만 일반 대화 형식 대신 다음 양식을 적용한다. ${template ? templateInstruction(template) : FORMAT_INSTRUCTION[format]} @화자@ 표시나 대화 지문은 붙이지 않는다. 지시 자체는 공개하지 않는다.`;
  return {
    turns: resolved.turns,
    ...(rule ? { format } : {}),
    ...(template ? { template } : {}),
    instruction: resolved.instruction ? `${resolved.instruction} ${SHORTCUT_PRIORITY}${rule}` : undefined,
  };
}

/**
 * 지시문보다 바로 앞 답변의 형식을 먼저 따라 하는 모델. 대사 앞 이름 표시(@이름@)를 한 번 빠뜨리면 다음 답변도 계속 빠뜨린다.
 * 2026-12-23 운영 화면 실측(GPT-6 Luna): 이름이 빠진 답변 다음 턴은 6번 모두 빠졌고, 같은 답변에 `@미상@`만 넣으면 추가 지시 없이 8번 중 7번 실제 이름이 돌아왔다.
 */
const COPIES_REPLY_FORMAT = new Set(["openai-gpt-6-luna"]);

/**
 * 그런 모델에 보내는 기록에서 이름이 빠진 대사에 `@미상@`을 붙여 형식을 맞춘다 (모델 입력 전용, 저장하지 않는다).
 * 누가 한 말인지는 추측하지 않는다. 다른 모델의 기록은 받은 배열 그대로 돌려준다. 이름 표시를 쓰지 않는 소설 모드에는 쓰지 않는다.
 */
export function withSpeakerFormat(turns: PromptTurn[], modelId: string): PromptTurn[] {
  if (!COPIES_REPLY_FORMAT.has(modelId)) return turns;
  return turns.map((t) => (t.role === "assistant" ? { ...t, content: withUnknownSpeakers(t.content) } : t));
}

/**
 * 마지막 사용자 턴 뒤에 턴 문맥과 출력 형식 리마인더를 붙인다 (모델 입력 전용, 저장하지 않는다).
 * 기록에 status 태그 없는 답변이 쌓이면 모델이 시스템 프롬프트보다 그 형식을 따라 하기 때문이다.
 * 붙이는 곳(placement)은 캐시 경계 뒤라 매 턴 바뀌어도 앞부분 캐시를 깨지 않는다.
 */
export function withFormatReminder(
  turns: PromptTurn[],
  images: CharacterImage[],
  options: {
    photos?: boolean;
    inlineImages?: boolean;
    context?: string;
    placement?: ContextPlacement;
    /** 목표 본문 글자 수 (buildSystemPrompt의 replyChars와 같은 값) */
    replyChars?: number;
    shortReply?: boolean;
    /** 독자의 다음 행동을 정하지 않도록 최근 입력 바로 뒤에서 역할을 구분한다. */
    protectPlayerTurn?: boolean;
    /** 단축어 문서를 제외한 일반 대화의 실제 출력 배수. */
    dialogueMultiplier?: number;
    /** 작품의 더 짧은 응답 상한을 시스템 프롬프트와 일치시킨다. */
    characterPrompt?: string;
    /** 고정 상태창 (buildSystemPrompt의 statusWindow와 같은 값) */
    statusWindow?: StatusWindowConfig | null;
    /** 작품의 인물 카드(명단). 있으면 상태 태그의 cast를 매 턴 다시 알린다 */
    cast?: readonly CastMember[] | null;
    /** 대사 앞 화자 표시(@이름@)도 다시 알린다 (채팅 모드일 때) */
    speakerMarkers?: boolean;
    /** 이번 답변의 단축어 출력 형식. 시스템 프롬프트는 그대로 두고 여기서만 바꿔 알린다 (양식을 쓸 때마다 앞부분 캐시가 깨지지 않게) */
    replyFormat?: ReplyFormat;
  } = {},
): ModelTurn[] {
  const index = turns.findLastIndex((t) => t.role === "user");
  if (index < 0) return turns;
  const emotions = emotionLabels(images);
  const limit = options.replyChars ? lengthLimit(options.replyChars, options.characterPrompt ?? "", options.shortReply) : undefined;
  const castNames = (options.cast ?? []).map((m) => m.name.trim());
  const documentFormat = options.replyFormat && options.replyFormat !== "chat" ? options.replyFormat : null;
  const game = options.statusWindow?.gameLimits;
  const history = options.statusWindow?.gameLimits ? normalizedGameHistory(turns, options.statusWindow) : turns;
  const rules = [
    castNames.length
      ? '답변 첫 줄에 <status date="…" location="…" emotion="…" cast="…"/> 태그를 먼저 쓰고 둘째 줄부터 본문'
      : '답변 첫 줄에 <status date="…" location="…" emotion="…"/> 태그를 먼저 쓰고 둘째 줄부터 본문',
    emotions.length > 1 ? `emotion은 ${emotions.join("·")} 중 하나를 그대로` : "",
    castNames.length ? `cast는 지금 장면에 있는 인물만 ${castNames.join("·")} 중에서 쉼표로 구분(없으면 비움)` : "",
    options.speakerMarkers ? "대사 앞에 @말하는 인물 이름@" : "",
    documentFormat
      ? `이번 답변의 둘째 줄부터는 단축어 결과만 쓴다. ${FORMAT_INSTRUCTION[documentFormat]} 출력 형식 절의 지문·대사·화자 표시·장면 진행 규칙과 최소 분량은 이번 답변에 적용하지 않고, 인용문을 대화 말풍선으로 바꾸거나 @이름@ 표시를 붙이지 않는다. 필요한 내용만 짧고 완결되게 쓰고, 상한을 채우려고 문장·대화·댓글을 덧붙이지 않는다`
      : "",
    options.inlineImages
      ? '본문 중 가장 강렬한 순간 바로 뒤에 <image scene="영어 장면 묘사"/> 한 줄'
      : options.photos
        ? '사진을 보여 주는 장면일 때만 태그에 photo="…" 추가'
        : "",
    options.replyChars
      ? `본문은 공백 포함 ${limit ?? lengthRange(options.replyChars)}${limit ? " (상한이며 최소 분량이 아님)" : ""}`
      : "",
    game && !documentFormat
      ? "이번에 요청한 행동은 규칙과 소지품이 허용하면 이 턴에 실행하고 결과를 확정한다. 구매·사용 의사를 분명히 밝히면 대사로 요청해도 처리한다. 다시 묻거나 다음 턴으로 미루지 않는다. 사용자가 지시하지 않은 다음 행동과 대사를 대신 결정하지 않는다"
      : options.protectPlayerTurn
      ? "이전 답변의 질문·대사는 그 인물이 한 말이다. 이번 사용자 입력의 지문·침묵을 발화로 바꾸지 말고, 사용자가 직접 쓴 행동까지만 사실로 둔다. 이후 장면은 캐릭터와 주변 환경만 묘사한다. 사용자의 위치·시선·자세·표정은 입력 그대로 고정하고 추측도 하지 않는다. 예를 들어 사용자가 만나자고 해도 사용자가 걸어오거나 도착했다고 쓰지 않는다. 사용자가 반응할 차례에서 멈춘다"
      : "",
    options.dialogueMultiplier === 0.5
      ? "아주 짧은 한 번의 반응만 쓴다. 핵심 대사와 꼭 필요한 행동만 한두 문장 정도로 간결히 마치며 작품의 더 짧은 제한을 우선한다"
      : options.dialogueMultiplier === 0.75
        ? "짧은 한 장면 안에서 상대의 반응과 그 이유를 간결히 보여 주고 다음 전개로 넘어가지 않는다"
        : "",
    game && !documentFormat
      ? GAME_RESULT_RULE
      : "",
    statusWindowReminder(options.statusWindow),
  ].filter(Boolean);
  const context = options.context?.trim() ? `${CONTEXT_OPEN}\n${options.context.trim()}\n${CONTEXT_CLOSE}` : "";
  const tail = [context, `(형식: ${rules.join(", ")})`].filter(Boolean).join("\n\n");
  if (options.placement === "system") {
    return [...history.slice(0, index + 1), { role: "system", content: tail }, ...history.slice(index + 1)];
  }
  return history.map((t, i) => (i === index ? { ...t, content: `${t.content}\n\n${tail}` } : t));
}

/**
 * 캐릭터 본인이 한 사람으로 말하는 템플릿(기본·1:1 롤플레이)이면 그 이름. 시뮬레이션·커스텀은 캐릭터 이름이 작품 제목일 수 있어 없다.
 * 첫 대사 화자를 정하지 않은 시작 설정의 첫 대사에 붙일 화자 표시에 쓴다.
 */
export function mainSpeakerName(character: Pick<PromptCharacter, "name" | "systemTemplate">) {
  const template = isSystemTemplate(character.systemTemplate) ? character.systemTemplate : DEFAULT_SYSTEM_TEMPLATE;
  return template === "simulation" || isCustomTemplate(template) ? undefined : character.name;
}

/**
 * 시나리오의 첫 장면을 대화 기록 첫 메시지로 쓴다.
 * 모델이 첫 답변의 형식을 따라 하므로, 시작 날짜·장소와 기본 감정으로 만든 status 태그를 맨 앞에 붙인다.
 * 인물 카드가 있는 작품(options.cast)은 태그에 시작 장면 등장인물(cast)을 넣고, 첫 대사 앞에 화자 표시를 붙인다:
 * 시작 설정이 정한 첫 대사 화자, 정하지 않았으면 캐릭터 본인(options.mainSpeaker, 없으면 붙이지 않는다).
 */
export function scenarioOpening(
  scenario: StartingScenario | null | undefined,
  names: { user: string; char: string },
  images: CharacterImage[] = [],
  options: { cast?: readonly CastMember[] | null; mainSpeaker?: string; speakerMarkers?: boolean } = {},
) {
  if (!scenario) return "";
  const cast = options.cast ?? [];
  const opening = openingCast(scenario, cast);
  const speaker = (options.speakerMarkers ?? cast.length > 0) ? (opening.speaker?.name ?? options.mainSpeaker) : undefined;
  const firstMessage = fillOpening(scenario.firstMessage.trim(), names);
  const parts = [
    fillOpening(scenario.situation.trim(), names),
    speaker ? withSpeaker(firstMessage, speaker, speakerRoster(cast, options.mainSpeaker ?? names.char)) : firstMessage,
  ].filter(Boolean);
  if (!parts.length) return "";
  const emotions = emotionLabels(images);
  const emotion = emotions.includes("기본") ? "기본" : (emotions[0] ?? "기본");
  const status = { date: scenario.date, location: scenario.location, emotion, ...(cast.length ? { cast: opening.members.map((m) => m.name) } : {}) };
  return `${statusTag(status)}\n${parts.join("\n\n")}`;
}
