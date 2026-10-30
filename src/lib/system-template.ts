import { CHARACTER_PROMPT_MAX, CUSTOM_PLUS_PROMPT_MAX, CUSTOM_PROMPT_MAX } from "@/lib/config";

/*
 * 시스템 템플릿(투킷 제작 화면, 2026-10-30). 캐릭터 상세 프롬프트를 AI에게 어떤 틀로 보낼지 정한다(lib/ai/prompt.ts).
 * - default: 다양한 상황에 맞춘 기본 지시
 * - roleplay: 1:1 대화체 롤플레이
 * - simulation: 여러 등장인물이 나오는 이야기 진행
 * - custom: 제작자 프롬프트를 플랫폼 규칙 외의 형식 지시 없이 그대로 쓴다. custom_plus는 프롬프트 확장(+1,000자)을 켠 커스텀으로,
 *   대신 캐릭터 이미지를 대화에 보여 주지 않는다(감정 이미지·본문 이미지 코드 없음).
 */
export const SYSTEM_TEMPLATES = ["default", "roleplay", "simulation", "custom", "custom_plus"] as const;
export type SystemTemplate = (typeof SYSTEM_TEMPLATES)[number];
export const DEFAULT_SYSTEM_TEMPLATE: SystemTemplate = "default";

/** 선택 창에 보이는 4종 (custom_plus는 커스텀의 확장 토글로 고른다) */
export const SYSTEM_TEMPLATE_OPTIONS = [
  { value: "default", label: "기본 템플릿", description: "다양한 상황에 맞는 맞춤형 응답을 AI가 제공해요" },
  { value: "roleplay", label: "1:1 롤플레잉", description: "실제 사람과 대화하는 것처럼 자연스러운 소통을 즐겨보세요" },
  { value: "simulation", label: "시뮬레이션", description: "다양한 캐릭터가 등장하는 흥미진진한 이야기를 AI가 펼쳐요" },
  { value: "custom", label: "커스텀 템플릿", description: "크리에이터의 의도대로 AI를 조정할 수 있는 커스텀 설정이에요" },
] as const satisfies readonly { value: SystemTemplate; label: string; description: string }[];

export function isSystemTemplate(value: unknown): value is SystemTemplate {
  return typeof value === "string" && (SYSTEM_TEMPLATES as readonly string[]).includes(value);
}

export function isCustomTemplate(template: SystemTemplate) {
  return template === "custom" || template === "custom_plus";
}

/** 템플릿별 상세 프롬프트 최대 글자 수 */
export function promptMaxFor(template: SystemTemplate) {
  if (template === "custom_plus") return CUSTOM_PLUS_PROMPT_MAX;
  if (template === "custom") return CUSTOM_PROMPT_MAX;
  return CHARACTER_PROMPT_MAX;
}

/** 선택 창·행에 보여 줄 이름 (custom_plus도 커스텀 템플릿) */
export function templateLabel(template: SystemTemplate) {
  const value = template === "custom_plus" ? "custom" : template;
  return SYSTEM_TEMPLATE_OPTIONS.find((o) => o.value === value)?.label ?? SYSTEM_TEMPLATE_OPTIONS[0].label;
}

/** 프롬프트 확장(custom_plus)은 캐릭터 이미지를 대화에 보여 주지 않는다 */
export function templateShowsImages(template: string | null | undefined) {
  return template !== "custom_plus";
}
