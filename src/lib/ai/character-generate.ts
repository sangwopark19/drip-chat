import type { CharacterDetails } from "@/db/schema";
import { CHARACTER_DESCRIPTION_MAX, CHARACTER_PROMPT_MAX } from "@/lib/config";
import { DRAFT_LIMITS } from "@/lib/validation/character";

/*
 * 캐릭터 제작 화면 "AI 자동 생성"(api/characters/generate)의 프롬프트.
 * 라우트에서 떼어 DB·세션 없이 테스트와 실측 스크립트에서 쓴다.
 */

export type GenerateKind = "description" | "systemPrompt" | "scenario" | "details";

export type GenerateDraft = {
  name: string;
  description: string;
  systemPrompt: string;
  details: Record<string, string>;
  tags: string[];
  pairing: string;
  isAdult: boolean;
  scenarios: { title: string; situation: string; firstMessage: string; date: string; location: string }[];
};

export type GenerateInput = { kind: GenerateKind; scenarioIndex?: number; draft: GenerateDraft };

export const DETAIL_LABELS: Record<keyof CharacterDetails, string> = {
  gender: "성별",
  age: "나이",
  height: "키",
  weight: "몸무게",
  job: "직업",
  appearance: "외모",
  personality: "성격",
  speechStyle: "말투",
  likes: "좋아하는 것",
  dislikes: "싫어하는 것",
  interests: "관심사",
};

/**
 * 관계 장르별로 {{user}}의 성별과 관계를 어떻게 잡을지 (lib/pairing.ts).
 * 장르의 성별은 정보에 성별이 없을 때의 기본값이다. 실측(2026-10-28, DeepSeek V4 Flash): BL을 "모두 남성이다"로 단정하면
 * 설정에 "{{char}}는 28세 여성이다"라고 써도 상세 정보 성별 3/3이 남성, 설정 초안이 남성으로 다시 쓰이고 소개는 거절문이 나왔다.
 */
const PAIRING_GUIDES: Record<string, string> = {
  hl: "HL(남녀 커플링). {{char}}와 {{user}}는 서로 다른 성별이다. {{char}}의 성별은 정보에 적힌 대로 따르고, 적혀 있지 않으면 {{char}}는 남성, {{user}}는 여성이다.",
  bl: "BL(남남 커플링). {{char}}의 성별은 정보에 적힌 대로 따르고, 적혀 있지 않으면 {{char}}와 {{user}} 모두 남성이다. {{user}}를 여성으로 부르거나 묘사하지 않는다.",
  both: "BL·HL 모두. {{user}}의 성별을 정하지 않는다. 성별이 드러나는 호칭('그녀'·아가씨·형 등) 없이 쓴다.",
  none: "커플링 없음. 연애 관계를 전제로 하지 않는다.",
};

function characterContext(draft: GenerateDraft) {
  const detailLines = (Object.keys(DETAIL_LABELS) as (keyof CharacterDetails)[])
    .map((k) => [DETAIL_LABELS[k], draft.details[k]?.trim()] as const)
    .filter(([, v]) => v)
    .map(([label, v]) => `- ${label}: ${v}`);
  return [
    `- 이름: ${draft.name.trim() || "(미정)"}`,
    draft.tags.length ? `- 해시태그: ${draft.tags.map((t) => `#${t}`).join(" ")}` : "",
    `- 관계 장르: ${PAIRING_GUIDES[draft.pairing] ?? "아직 정하지 않음"}`,
    draft.description.trim() ? `- 현재 소개: ${draft.description.trim()}` : "",
    ...detailLines,
    draft.systemPrompt.trim() ? `\n[현재 캐릭터 설정]\n${draft.systemPrompt.trim().slice(0, 3000)}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

export function buildGeneratePrompt(input: GenerateInput, allowAdult: boolean) {
  const common = [
    "너는 BL·HL 여성향 AI 캐릭터 롤플레이 서비스의 캐릭터 제작을 돕는 한국어 작가다.",
    "- 이용자는 대부분 여성향 독자다. {{char}}와 {{user}}의 관계성·감정선을 중심에 두고, 관계 장르를 따른다.",
    // 실측(2026-10-28): "매력적인 남성 캐릭터"를 앞세우면 HL에 "여자 캐릭터"라고만 쓴 설정도 소개가 "옆집 남자인 유나… 그가"로 나왔다(3회 중 2회).
    "- {{char}}의 성별은 제작자가 적은 성별·소개·캐릭터 설정을 그대로 따른다. 관계 장르나 서비스 성향과 어긋나 보여도 성별을 바꾸거나 작성을 거절하지 않는다. 여성 캐릭터는 '그녀'로 가리키고 남성으로 묘사하지 않는다.",
    "- 미성년자이거나 미성년자로 보이는 인물을 성적으로 묘사하지 않는다.",
    "- 실존 인물이나 다른 작품의 캐릭터를 그대로 베끼지 않는다.",
    allowAdult
      ? "- 성인 대상 캐릭터지만 노골적인 성적 묘사는 쓰지 않는다."
      : "- 전체 이용가 수준으로 쓰고 성적인 묘사는 넣지 않는다.",
    "- 설명이나 머리말 없이 요청한 결과물만 출력한다.",
  ].join("\n");
  const context = characterContext(input.draft);

  if (input.kind === "description") {
    return {
      system: common,
      prompt: [
        "다음 캐릭터 정보를 바탕으로 목록과 프로필에 노출될 캐릭터 소개를 써라.",
        `- 2~4문장, ${Math.min(300, CHARACTER_DESCRIPTION_MAX)}자 이내의 담백한 서술체로 쓴다.`,
        "- 캐릭터의 매력과 대화하면 어떤 이야기가 펼쳐지는지가 드러나게 쓴다.",
        "- 따옴표, 마크다운, 해시태그는 쓰지 않는다.",
        "",
        "[캐릭터 정보]",
        context,
      ].join("\n"),
      maxOutputTokens: 600,
    };
  }

  if (input.kind === "systemPrompt") {
    return {
      system: common,
      prompt: [
        "다음 캐릭터 정보를 바탕으로 AI가 캐릭터를 연기할 때 참고할 '캐릭터 설정' 초안을 써라.",
        "- 배경·세계관, 성격, 말투(예시 대사 2~3개 포함), {{user}}와의 관계, 행동 원칙 순서로 정리한다.",
        "- 캐릭터 이름 대신 {{char}}, 상대(사용자) 이름 대신 {{user}}를 쓴다.",
        "- 소제목은 [배경] 처럼 대괄호로 쓰고, 마크다운 기호(#, **)는 쓰지 않는다.",
        `- 1500자 안팎으로 쓴다 (최대 ${CHARACTER_PROMPT_MAX}자).`,
        "- 현재 설정이 있으면 그 내용을 살려 더 풍부하게 다듬되, 설정이 정한 {{char}}의 성별·나이·직업 같은 기본 사실은 바꾸지 않는다.",
        "",
        "[캐릭터 정보]",
        context,
      ].join("\n"),
      maxOutputTokens: 2000,
    };
  }

  if (input.kind === "details") {
    const keys = (Object.keys(DETAIL_LABELS) as (keyof CharacterDetails)[])
      .map((k) => `"${k}": "${DETAIL_LABELS[k]}"`)
      .join(", ");
    return {
      system: common,
      prompt: [
        "다음 캐릭터 정보를 바탕으로 캐릭터의 상세 정보를 채워라.",
        "반드시 JSON 객체 하나만 출력한다. 코드 블록이나 다른 문장은 쓰지 않는다.",
        `- 키와 의미: {${keys}}`,
        `- 값은 한국어로, 항목마다 ${Math.min(60, DRAFT_LIMITS.detail)}자 이내의 짧은 구나 쉼표로 이은 단어로 쓴다.`,
        "- 성별(gender)은 소개·캐릭터 설정에 드러난 {{char}}의 성별을 그대로 쓴다.",
        "- 나이는 반드시 성인(19세 이상)으로 쓴다. 이미 정해진 값이 있으면 그대로 둔다.",
        "- 설정에서 알 수 없는 항목은 캐릭터에 어울리게 만들어도 되지만, 정말 정할 수 없으면 빈 문자열로 둔다.",
        "",
        "[캐릭터 정보]",
        context,
      ].join("\n"),
      maxOutputTokens: 800,
    };
  }

  const target = input.scenarioIndex !== undefined ? input.draft.scenarios[input.scenarioIndex] : undefined;
  const others = input.draft.scenarios
    .filter((_, i) => i !== input.scenarioIndex)
    .map((s) => s.title.trim())
    .filter(Boolean);
  const hint = target
    ? [
        target.title.trim() ? `- 제목 힌트: ${target.title.trim()}` : "",
        target.situation.trim() ? `- 상황 힌트: ${target.situation.trim().slice(0, 500)}` : "",
      ].filter(Boolean)
    : [];
  return {
    system: common,
    prompt: [
      "다음 캐릭터와 사용자의 대화가 시작되는 '시작 상황'을 하나 만들어라.",
      "반드시 아래 형태의 JSON 객체 하나만 출력한다. 코드 블록이나 다른 문장은 쓰지 않는다.",
      '{"title": "상황 제목(20자 이내)", "situation": "첫 상황 지문(3~5문장, {{user}}와 {{char}} 사용)", "firstMessage": "{{char}}의 첫 대사(*행동 묘사*와 \\"대사\\" 형식, 2~4문장)", "date": "이야기 속 날짜·시간(예: 3월 2일 오후 4시)", "location": "장소", "replySuggestions": ["{{user}}가 할 만한 첫 답변 1", "답변 2", "답변 3"]}',
      others.length ? `- 이미 있는 시작 상황(겹치지 않게): ${others.join(", ")}` : "",
      ...hint,
      "",
      "[캐릭터 정보]",
      context,
    ]
      .filter((line) => line !== "")
      .join("\n"),
    maxOutputTokens: 1200,
  };
}
