/*
 * 에셋 감정·상황 라벨 프리셋. 투킷 제작 화면의 감정 서랍과 같은 27개(감정 15 + 상황 12)다
 * (docs/tookit-character-editor.md 2-3). AI가 답변 상태줄의 emotion에 이 라벨을 쓰면
 * 같은 라벨의 이미지가 표시된다. 라벨은 DRAFT_LIMITS.emotion(20자) 이내로 둔다.
 */

export const EMOTION_PRESETS = [
  "행복한",
  "신나는",
  "따뜻한",
  "호기심 있는",
  "집중된",
  "지속적인",
  "화난",
  "짜증난",
  "좌절한",
  "슬픈",
  "지루한",
  "걱정되는",
  "두려운",
  "긴장한",
  "부끄러운",
] as const;

export const SITUATION_PRESETS = [
  "새로운 사람들과 만나는",
  "친구들과 만나는",
  "네트워킹 이벤트에 참여하는",
  "새로운 프로젝트를 시작하는",
  "문제를 해결하는",
  "팀에 발표하는",
  "집에서 편안하게 쉬는",
  "걷는",
  "영화를 보는",
  "마감일을 맞이하는",
  "갈등을 해결하는",
  "비판을 받는",
] as const;

/** 감정 서랍에 보이는 순서 그대로 */
export const EMOTION_CHIPS: readonly string[] = [...EMOTION_PRESETS, ...SITUATION_PRESETS];
