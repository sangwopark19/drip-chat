import { withJosa } from "@/lib/josa";
import { DRAFT_LIMITS } from "@/lib/validation/character";

export const MOCK_SUGGESTIONS = [
  '"고마워요. 잠깐만 있어도 될까요?" (젖은 머리를 털며 수건을 받아 든다)',
  '"여기 서점이 있는 줄 몰랐어요." (책장 사이를 천천히 둘러본다)',
  '"차는 괜찮아요. 대신 책 한 권 추천해 줄래요?" (계산대 앞으로 다가간다)',
];

export const MOCK_NARRATIONS = [
  "창가로 다가가 바깥 풍경을 살핀다.", "잠시 멈춰 주변의 소리를 듣는다.", "한 걸음 물러서서 고개를 끄덕인다.",
];

export function previewSuggestionInstruction(userName: string, kind: "suggest" | "narrate" = "suggest") {
  const narrate = kind === "narrate";
  return [
    narrate
      ? "독자가 직접 입력할 수 있는 상황 묘사 세 가지를 서로 다른 방향으로 쓴다. 대사는 제외한다."
      : `위 대화에서 ${withJosa(userName, "가")} 다음에 보낼 법한 답변 3개를 서로 다른 방향(호응/질문/돌발 행동)으로 만들어라. 각 답변의 대사와 괄호 속 행동은 반드시 하나의 문자열로 묶어라. 대사에는 둥근 따옴표 “ ”를 사용한다.`,
    `각 답변은 ${DRAFT_LIMITS.replySuggestion}자 이내로 쓰고, suggestions에 문자열 3개를 담은 JSON 객체 하나만 출력한다.`,
    "형식 예시(내용은 새로 쓴다): " + JSON.stringify({
      suggestions: narrate ? MOCK_NARRATIONS : ["“고마워요.” (웃는다)", "“뭐가 좋을까요?” (둘러본다)", "“갈게요.” (일어선다)"],
    }),
  ].join("\n");
}

export function parseSuggestions(text: string) {
  const cleaned = text.replace(/<think>[\s\S]*?(<\/think>|$)/gi, "");
  const match = cleaned.match(/\{[\s\S]*\}|\[[\s\S]*\]/);
  if (!match) return [];
  let list: unknown;
  try {
    const parsed = JSON.parse(match[0]);
    list = Array.isArray(parsed) ? parsed : parsed?.suggestions;
  } catch {
    return [];
  }
  if (!Array.isArray(list)) return [];
  return list
    .filter((s): s is string => typeof s === "string")
    .map((s) => s.trim().slice(0, DRAFT_LIMITS.replySuggestion))
    .filter(Boolean)
    .slice(0, DRAFT_LIMITS.replySuggestions);
}
