/*
 * 업적 배지 정의 (DB를 쓰지 않아 클라이언트 컴포넌트에서도 import할 수 있다).
 * 지급 로직은 lib/badges.ts.
 */

export type BadgeTrigger = "signup" | "chat" | "character" | "follow" | "checkin" | "donation" | "like" | "image" | "persona";

export type Badge = { id: string; name: string; description: string; emoji: string; trigger: BadgeTrigger };

export const BADGES: Badge[] = [
  { id: "welcome", name: "첫 걸음", description: "Drip Chat에 가입했어요", emoji: "🌱", trigger: "signup" },
  { id: "first_chat", name: "첫 대화", description: "캐릭터에게 처음 말을 걸었어요", emoji: "💬", trigger: "chat" },
  { id: "chat_100", name: "수다쟁이", description: "메시지를 100번 보냈어요", emoji: "🗨️", trigger: "chat" },
  { id: "chat_1000", name: "이야기꾼", description: "메시지를 1,000번 보냈어요", emoji: "📚", trigger: "chat" },
  { id: "first_character", name: "크리에이터 데뷔", description: "첫 캐릭터를 공개했어요", emoji: "✨", trigger: "character" },
  { id: "characters_10", name: "세계관 장인", description: "캐릭터를 10개 공개했어요", emoji: "🏰", trigger: "character" },
  { id: "followers_10", name: "주목받는 작가", description: "팔로워 10명을 모았어요", emoji: "👀", trigger: "follow" },
  { id: "followers_100", name: "인기 작가", description: "팔로워 100명을 모았어요", emoji: "🔥", trigger: "follow" },
  { id: "followers_1000", name: "스타 작가", description: "팔로워 1,000명을 모았어요", emoji: "🌟", trigger: "follow" },
  { id: "streak_7", name: "개근상", description: "7일 연속 출석했어요", emoji: "📅", trigger: "checkin" },
  { id: "streak_30", name: "한 달 개근", description: "30일 연속 출석했어요", emoji: "🏅", trigger: "checkin" },
  { id: "first_donation", name: "응원단", description: "크리에이터를 처음 후원했어요", emoji: "🎁", trigger: "donation" },
  { id: "patron", name: "후원 천사", description: "누적 1,000드립을 후원했어요", emoji: "👼", trigger: "donation" },
  { id: "loved_100", name: "사랑받는 캐릭터", description: "내 캐릭터들이 좋아요 100개를 받았어요", emoji: "💖", trigger: "like" },
  { id: "first_image", name: "AI 화가", description: "처음으로 AI 이미지를 만들었어요", emoji: "🎨", trigger: "image" },
  { id: "persona_3", name: "멀티 페르소나", description: "페르소나를 3개 만들었어요", emoji: "🎭", trigger: "persona" },
];

export function findBadge(id: string | null | undefined) {
  return id ? BADGES.find((b) => b.id === id) : undefined;
}
