/*
 * 이름을 정하지 않은 독자를 가리키는 말 (서버·클라이언트 공용).
 * 이야기 속에서는 '당신'으로 부르고, 누가 말했는지 알리는 이름표는 '나'로 둔다.
 */

/** 공개 화면·체험·새 이야기에서 독자를 부르는 말 */
export const READER_WORD = "당신";
/** 예전 이야기·광고 도입에서 독자를 부르는 말, 내 말의 이름표 */
export const SELF_WORD = "나";

/** 이 시각부터 시작한 이야기만 '당신'으로 부른다. 그 전에 시작한 이야기는 쓰던 '나'를 이어 간다 */
export const READER_WORD_SINCE = new Date("2027-01-01T00:00:00+09:00");

/**
 * 페르소나도 저장된 방 호칭도 없는 회원 방에서 독자를 부르는 말.
 * 이야기 시작 시각은 방과 첫 메시지 가운데 이른 쪽이다. 분기한 방은 갈라져 나온 방들의 시각까지 본다(lib/chat/story-start.ts).
 * 광고 도입은 1인칭으로 쓴 글이라 언제나 '나'다.
 */
export function roomReaderWord(room: { adScene: string | null; createdAt: Date; firstMessageAt: Date | null }) {
  if (room.adScene) return SELF_WORD;
  const startedAt = Math.min(room.createdAt.getTime(), room.firstMessageAt?.getTime() ?? Infinity);
  return startedAt < READER_WORD_SINCE.getTime() ? SELF_WORD : READER_WORD;
}

/** 내 말에 붙는 이름표. 페르소나나 직접 정한 호칭이면 그 이름, 정하지 않았으면 '나' */
export function readerLabel(persona: { name: string; source: string }) {
  return !persona.name || (persona.source === "alias" && persona.name === READER_WORD) ? SELF_WORD : persona.name;
}
