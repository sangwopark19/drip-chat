import { CHARACTER_DESCRIPTION_MAX, CHARACTER_NAME_MAX } from "@/lib/config";
import { CHARACTER_PROMPT_MAX } from "@/lib/config";
import { isCustomTemplate, type SystemTemplate } from "@/lib/system-template";
import { DRAFT_LIMITS, scenarioStart } from "@/lib/validation/character";

/*
 * 캐릭터 제작 화면 "AI 자동 생성"(api/characters/generate)의 프롬프트.
 * 라우트에서 떼어 DB·세션 없이 테스트와 실측 스크립트에서 쓴다.
 * 생성 종류는 투킷 제작 화면의 자동 생성 버튼 4개를 따른다(2026-10-30, docs/tookit-character-editor.md 7장):
 * 프로필(이름+소개를 새로 씀), 캐릭터 상세 프롬프트(템플릿별 시트), 상세 정보(이모지 칩), 시작 상황(첫 상황+첫 대사).
 */

export const GENERATE_KINDS = ["profile", "systemPrompt", "details", "scenario"] as const;
export type GenerateKind = (typeof GENERATE_KINDS)[number];

/** 상세 정보 (lib/db/schema.ts CharacterDetails의 새 항목) */
export type GenerateDetails = {
  info?: string;
  height?: string;
  weight?: string;
  jobs?: string[];
  interestTags?: string[];
  likeTags?: string[];
  dislikeTags?: string[];
  date?: string;
  location?: string;
};

export type GenerateDraft = {
  name: string;
  description: string;
  systemTemplate: SystemTemplate;
  game?: { goal: string; rules: string };
  systemPrompt: string;
  details: GenerateDetails;
  tags: string[];
  /** 카테고리 이름 (없으면 '') */
  category: string;
  /** 카테고리·해시태그로 계산한 관계 장르 (lib/pairing.ts pairingFromTaxonomy) */
  pairing: string;
  isAdult: boolean;
  /** date·location: 시작 설정마다 정한 시작 날짜·장소 (없으면 예전 상세 정보 값, lib/validation/character.ts scenarioStart) */
  scenarios: { title: string; situation: string; firstMessage: string; date?: string; location?: string }[];
};

export type GenerateInput = { kind: GenerateKind; scenarioIndex?: number; draft: GenerateDraft };

/** 상세 정보 항목 이름 (프롬프트·응답 키) */
export const DETAIL_TEXT_LABELS = {
  info: "캐릭터 정보",
  height: "키",
  weight: "몸무게",
  date: "날짜",
  location: "장소",
} as const;
export const DETAIL_TAG_LABELS = {
  jobs: "직업",
  interestTags: "관심사",
  likeTags: "좋아하는 것",
  dislikeTags: "싫어하는 것",
} as const;

/** 자동 생성한 상세 프롬프트 길이 (투킷 실측 3,265자) */
export const GENERATED_PROMPT_CHARS = { min: 2500, max: 3500 } as const;

/**
 * 관계 장르별로 {{user}}의 성별과 관계를 어떻게 잡을지 (lib/pairing.ts). 커플링이 없으면 따로 지시하지 않는다.
 * 장르의 성별은 정보에 성별이 없을 때의 기본값이다. 실측(2026-10-28, DeepSeek V4 Flash): BL을 "모두 남성이다"로 단정하면
 * 설정에 "{{char}}는 28세 여성이다"라고 써도 상세 정보 성별 3/3이 남성, 설정 초안이 남성으로 다시 쓰이고 소개는 거절문이 나왔다.
 */
const PAIRING_GUIDES: Record<string, string> = {
  hl: "HL(남녀 커플링). {{char}}와 {{user}}는 서로 다른 성별이다. {{char}}의 성별은 정보에 적힌 대로 따르고, 적혀 있지 않으면 {{char}}는 남성, {{user}}는 여성이다.",
  bl: "BL(남남 커플링). {{char}}의 성별은 정보에 적힌 대로 따르고, 적혀 있지 않으면 {{char}}와 {{user}} 모두 남성이다. {{user}}를 여성으로 부르거나 묘사하지 않는다.",
  gl: "GL(여여 커플링). {{char}}의 성별은 정보에 적힌 대로 따르고, 적혀 있지 않으면 {{char}}와 {{user}} 모두 여성이다. {{user}}를 남성으로 부르거나 묘사하지 않는다.",
  both: "BL·HL 모두. {{user}}의 성별을 정하지 않는다. 성별이 드러나는 호칭('그녀'·아가씨·형 등) 없이 쓴다.",
};

const textOf = (value: unknown) => (typeof value === "string" ? value.trim() : "");

/**
 * 자동 생성을 막는 이유 (없으면 null). 프로필은 비어 있어도 새 캐릭터를 지어낸다.
 * 커스텀 템플릿은 투킷처럼 상세 프롬프트 자동 생성이 없다.
 */
export function generateBlocker(input: GenerateInput): string | null {
  const d = input.draft;
  if (input.kind === "profile") return null;
  if (input.kind === "systemPrompt") {
    if (isCustomTemplate(d.systemTemplate)) return "커스텀 템플릿은 자동 생성을 지원하지 않아요";
    return d.name.trim() || d.description.trim() ? null : "프로필의 이름이나 소개를 먼저 입력해 주세요";
  }
  return d.description.trim() || d.systemPrompt.trim() ? null : "작품 소개나 상세 프롬프트를 먼저 입력해 주세요";
}

/** 날짜·장소는 시작 설정마다 정한다. 캐릭터 정보에 넣지 않고, 시작 상황 생성이 고른 시작 설정의 값을 쓴다 */
const START_KEYS: ReadonlySet<string> = new Set(["date", "location"]);

function detailLines(details: GenerateDetails) {
  const lines: string[] = [];
  for (const [key, label] of Object.entries(DETAIL_TEXT_LABELS) as [keyof typeof DETAIL_TEXT_LABELS, string][]) {
    if (START_KEYS.has(key)) continue;
    const value = textOf(details[key]);
    if (value) lines.push(`- ${label}: ${value}`);
  }
  for (const [key, label] of Object.entries(DETAIL_TAG_LABELS) as [keyof typeof DETAIL_TAG_LABELS, string][]) {
    const values = (details[key] ?? []).map(textOf).filter(Boolean);
    if (values.length) lines.push(`- ${label}: ${values.join(", ")}`);
  }
  return lines;
}

function characterContext(draft: GenerateDraft, opts: { name?: boolean; description?: boolean } = {}) {
  const pairing = !draft.game && PAIRING_GUIDES[draft.pairing];
  return [
    opts.name === false ? "" : `- ${draft.game ? "게임 제목" : "이름"}: ${draft.name.trim() || "(미정)"}`,
    draft.game?.goal ? `- 게임 목표: ${draft.game.goal}` : "",
    draft.game?.rules ? `- 판정 규칙(비공개): ${draft.game.rules}` : "",
    draft.category ? `- 카테고리: ${draft.category}` : "",
    draft.tags.length ? `- 해시태그: ${draft.tags.map((t) => `#${t}`).join(" ")}` : "",
    pairing ? `- 관계 장르: ${pairing}` : "",
    opts.description === false || !draft.description.trim() ? "" : `- 소개: ${draft.description.trim()}`,
    ...detailLines(draft.details),
    draft.systemPrompt.trim() ? `\n[캐릭터 상세 프롬프트]\n${draft.systemPrompt.trim().slice(0, 4000)}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

/** 기본·1:1 롤플레잉 템플릿의 마크다운 캐릭터 시트 (투킷 자동 생성 결과의 구성) */
const SHEET_FORMAT = [
  "# 캐릭터 시트: (캐릭터 이름)",
  "## 기본 정보",
  "- 이름:",
  "- 나이:",
  "- 성별:",
  "- 직업:",
  "- 외모:",
  "## 성격",
  "## 배경",
  "## 현재 상황",
  "## 주요 갈등",
  "## 목표",
].join("\n");

/** 시뮬레이션 템플릿 (투킷 입력 예시의 이름·세계·이야기·등장인물) */
const SIMULATION_FORMAT = ["## 이름", "## 세계", "## 이야기", "## 등장인물"].join("\n");

export function buildGeneratePrompt(input: GenerateInput, allowAdult: boolean) {
  const game = input.draft.game;
  const common = [
    ...(game ? [
      "여러 인물이 등장하는 한국어 채팅 게임을 설계한다. 제목은 작품 이름이다. 제목 자체를 인물이나 화자로 설정하지 않는다. 플레이어는 {{user}}다.",
    ] : [
    "너는 여성향 AI 캐릭터 롤플레이 서비스의 캐릭터 제작을 돕는 한국어 작가다.",
    "- {{char}}와 {{user}}의 관계성·감정선을 중심에 두고, 카테고리·해시태그·관계 장르가 있으면 따른다.",
    // 실측(2026-10-28): "매력적인 남성 캐릭터"를 앞세우면 HL에 "여자 캐릭터"라고만 쓴 설정도 소개가 "옆집 남자인 유나… 그가"로 나왔다(3회 중 2회).
    "- {{char}}의 성별은 제작자가 적은 소개·상세 프롬프트·상세 정보를 그대로 따른다. 관계 장르나 서비스 성향과 어긋나 보여도 성별을 바꾸거나 작성을 거절하지 않는다. 여성 캐릭터는 '그녀'로 가리키고 남성으로 묘사하지 않는다.",
    ]),
    "- 공개용 소개, 상세 정보, 첫 장면과 첫 대사에는 비공개 지시문이나 규칙 원문, 비밀, 암호, 결말을 노출하지 않는다. 플레이어의 발화·심리·행동은 대신 쓰지 않는다.",
    "- 등장인물은 모두 성인(19세 이상)이다. 미성년자이거나 미성년자로 보이는 인물을 성적으로 묘사하지 않는다.",
    "- 실존 인물이나 다른 작품의 캐릭터를 그대로 베끼지 않는다.",
    allowAdult
      ? "- 성인 대상 캐릭터지만 노골적인 성적 묘사는 쓰지 않는다."
      : "- 전체 이용가 수준으로 쓰고 성적인 묘사는 넣지 않는다.",
    "- 설명이나 머리말 없이 요청한 결과물만 출력한다.",
  ].join("\n");
  const draft = input.draft;

  if (input.kind === "profile" && game) {
    return {
      system: common,
      prompt: [
        "플레이어가 맡은 역할과 목표를 소개한다. 기존 게임 제목이 있으면 그대로 쓰고 없으면 지어낸다.",
        `JSON 객체 하나만 출력한다. {"name":"게임 제목 ${CHARACTER_NAME_MAX}자 이내","description":"공개 소개 3~5문장 400자 이내"}`,
        characterContext(draft),
      ].join("\n"),
      maxOutputTokens: 900,
    };
  }
  if (input.kind === "profile") {
    // 투킷처럼 입력한 이름·소개는 고쳐 쓰지 않고 새로 짓는다. 상세 프롬프트·상세 정보가 있으면 그 캐릭터를 소개한다.
    const based = Boolean(draft.systemPrompt.trim() || detailLines(draft.details).length);
    return {
      system: common,
      prompt: [
        based
          ? "다음 캐릭터 정보를 바탕으로 캐릭터의 이름과 소개를 새로 써라. 상세 프롬프트에 이름이 정해져 있으면 그 이름을 쓴다."
          : "독창적인 캐릭터를 새로 지어내 이름과 소개를 써라. 아래 카테고리·해시태그가 있으면 그에 어울리게 짓는다.",
        "반드시 아래 형태의 JSON 객체 하나만 출력한다. 코드 블록이나 다른 문장은 쓰지 않는다.",
        `{"name": "캐릭터 이름(${CHARACTER_NAME_MAX}자 이내, 별명·수식어를 붙여도 된다)", "description": "작품 소개"}`,
        `- 소개는 3~5문장, 150~${Math.min(400, CHARACTER_DESCRIPTION_MAX)}자의 담백한 서술체로, 캐릭터의 매력과 대화하면 어떤 이야기가 펼쳐지는지 드러나게 쓴다.`,
        "- 소개에는 따옴표·마크다운·해시태그를 쓰지 않는다. 상대(사용자)는 {{user}}로 쓴다.",
        "",
        "[캐릭터 정보]",
        characterContext(draft, { name: based, description: false }) || "- (아직 정해진 정보가 없다)",
      ].join("\n"),
      maxOutputTokens: 900,
    };
  }

  if (input.kind === "systemPrompt") {
    const simulation = !!game || draft.systemTemplate === "simulation";
    return {
      system: common,
      prompt: [
        simulation
          ? "다음 정보를 바탕으로 AI가 여러 등장인물이 나오는 이야기를 진행할 때 참고할 '시뮬레이션 설정'을 마크다운으로 써라."
          : "다음 정보를 바탕으로 AI가 캐릭터를 연기할 때 참고할 '캐릭터 상세 프롬프트'를 마크다운 캐릭터 시트로 써라.",
        "아래 구성을 순서대로 지키고, 각 소제목 아래는 문단이나 목록으로 구체적으로 채운다.",
        "",
        simulation ? SIMULATION_FORMAT : SHEET_FORMAT,
        "",
        game ? "- 이름은 게임 제목이다. 세계와 이야기에는 배경과 목표, 선택에 따른 전개를 쓴다. 등장인물에는 플레이어를 도울 인물과 방해할 인물의 이름과 행동 원칙을 쓴다." : simulation
          ? "- 이름은 이야기의 중심 인물 이름, 세계는 시대·장소·규칙, 이야기는 {{user}}가 휘말리는 사건과 전개 방향, 등장인물은 인물마다 이름·나이·성별·외모·성격·{{user}}와의 관계를 쓴다."
          : draft.systemTemplate === "roleplay"
            ? "- 1:1 대화 롤플레이용이다. 성격에 말투와 예시 대사 2~3개를 넣고, 현재 상황에 {{user}}와의 관계를 분명히 쓴다."
            : "- 성격에 말투와 예시 대사 1~2개를 넣고, 현재 상황에 {{user}}와의 관계를 쓴다.",
        game ? "- 제작자가 정한 목표와 판정 규칙을 지킨다." : "- 캐릭터 이름은 그대로 쓰고, 상대(사용자)는 {{user}}로 쓴다.",
        `- 공백 포함 ${GENERATED_PROMPT_CHARS.min.toLocaleString()}~${GENERATED_PROMPT_CHARS.max.toLocaleString()}자로 쓴다 (최대 ${CHARACTER_PROMPT_MAX.toLocaleString()}자).`,
        "- 현재 상세 프롬프트가 있으면 그 내용을 살려 더 풍부하게 다듬되, 정해진 성별·나이·직업 같은 기본 사실은 바꾸지 않는다.",
        "",
        "[캐릭터 정보]",
        characterContext(draft),
      ].join("\n"),
      maxOutputTokens: 5000,
    };
  }

  if (input.kind === "details") {
    const tag = `${DRAFT_LIMITS.detailTag}자 이내`;
    return {
      system: common,
      prompt: [
        "다음 캐릭터 정보를 바탕으로 프로필에 보여 줄 캐릭터의 상세 정보를 채워라.",
        "반드시 아래 형태의 JSON 객체 하나만 출력한다. 코드 블록이나 다른 문장은 쓰지 않는다.",
        `{"height": "키(예: 187cm)", "weight": "몸무게(예: 72kg, 보통)", "jobs": ["🎮 아르바이트생"], "interestTags": ["📷 필름 카메라"], "likeTags": ["☕ 블랙커피"], "dislikeTags": ["📢 시끄러운 곳"], "date": "이야기 속 첫 대화 날짜·시간(예: 3월 2일 오후 4시)", "location": "첫 대화 장소"}`,
        `- jobs·interestTags·likeTags·dislikeTags는 항목마다 이모지 1개 + 공백 + 짧은 단어(${tag})로 쓰고, 목록마다 1~4개를 쓴다.`,
        `- height·weight·date·location은 ${DRAFT_LIMITS.detailShort}자 이내의 짧은 말로 쓴다.`,
        "- 상세 프롬프트·소개에 정해진 사실은 그대로 따르고, 알 수 없는 항목은 캐릭터에 어울리게 지어낸다.",
        "",
        "[캐릭터 정보]",
        characterContext(draft),
      ].join("\n"),
      maxOutputTokens: 900,
    };
  }

  const index = input.scenarioIndex ?? 0;
  const target = draft.scenarios[index];
  const others = draft.scenarios
    .filter((s, i) => i !== index && s.situation.trim())
    .map((s) => `${s.title.trim() || "시작 설정"}: ${s.situation.trim().slice(0, 200)}`);
  // 고른 시작 설정의 날짜·장소 (예전 작품은 상세 정보의 날짜·장소를 쓴다, 실제 채팅과 같은 규칙)
  const start = scenarioStart(target ?? {}, draft.details);
  const hint = [
    target?.title.trim() ? `- 시작 설정 이름(힌트): ${target.title.trim()}` : "",
    start.date ? `- 시작 날짜·시간: ${start.date}` : "",
    start.location ? `- 시작 장소: ${start.location}` : "",
    target?.situation.trim() ? `- 지금 쓴 첫 상황(살려서 다듬는다): ${target.situation.trim()}` : "",
  ].filter(Boolean);
  return {
    system: common,
    prompt: [
      game ? "플레이어가 첫 선택을 내리기 직전의 장면을 만들어라." : "다음 캐릭터와 사용자의 대화가 시작되는 장면을 만들어라.",
      "반드시 아래 형태의 JSON 객체 하나만 출력한다. 코드 블록이나 다른 문장은 쓰지 않는다.",
      game ? '{"situation": "공개 도입부", "firstMessage": "등장인물의 첫 대사"}' : '{"situation": "첫 상황 지문", "firstMessage": "{{char}}의 첫 대사"}',
      game ? "- situation은 목표와 주변 단서를 자연스럽게 드러내는 250~600자 지문이다. 다른 인물이 말을 걸 수 있게 장면을 열고 다음 행동은 플레이어에게 맡긴다." : `- situation은 {{user}}와 {{char}}가 만나는 장면을 3인칭 지문으로 250~600자(최대 ${DRAFT_LIMITS.situation.toLocaleString()}자) 쓴다.`,
      `- firstMessage는 *행동 묘사*와 "대사" 형식으로 1~3문장, ${DRAFT_LIMITS.firstMessage}자 이내로 쓴다.`,
      "- 시작 날짜·시간이나 시작 장소가 있으면 그 시간과 장소에서 시작한다.",
      others.length ? `- 이미 있는 시작 상황과 겹치지 않게 쓴다:\n${others.map((o) => `  · ${o}`).join("\n")}` : "",
      ...hint,
      "",
      "[캐릭터 정보]",
      characterContext(draft),
    ]
      .filter((line) => line !== "")
      .join("\n"),
    maxOutputTokens: 1500,
  };
}
