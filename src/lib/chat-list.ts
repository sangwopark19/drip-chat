import { resumeLabel } from "@/lib/resume-hint";
import { chatPreview } from "@/lib/chat-preview";
import { resumeLine } from "@/lib/home-quote";

/*
 * 채팅 목록 화면의 순수 규칙 (서버·클라이언트 공용).
 */

/** 방이 이만큼 이하면 화면이 남는다. 검색창을 접고 목록 아래에 새로 대화할 작품 줄을 둔다 */
export const FEW_ROOMS = 5;

/** '다음에 계속'으로 고정한 방을 맨 앞에 둔다. 열 수 없는 방(삭제·위반·비공개·성인 가림)은 고정했어도 올리지 않고, 나머지는 받은 순서를 지킨다. */
export function pinnedFirst<T extends { status: string; resumeHint?: string | null }>(rooms: readonly T[]) {
  const pinned = (room: T) => room.status === "ok" && !!resumeLabel(room.resumeHint);
  return [...rooms.filter(pinned), ...rooms.filter(room => !pinned(room))];
}

/** 방 이름에서 캐릭터 이름 뒤에 붙일 부분. 같은 작품의 두 번째 방부터 붙는 "이름 #2"는 "#2"만 남긴다 */
export function roomSuffix(characterName: string, title: string) {
  return title.startsWith(characterName) ? title.slice(characterName.length).trim() : title.trim();
}

/**
 * 방의 마지막 메시지 한 줄. 캐릭터 답이면 홈 '최근 대화한 캐릭터'와 같은 규칙으로 마지막 대사를 고르고,
 * 내 메시지면 대사를 고르지 않고 앞부분을 그대로 보여 준다(mine).
 */
export function roomLine(
  text: string | null | undefined,
  role: string | null | undefined,
  opts: Parameters<typeof chatPreview>[1] & { format?: string | null } = {},
): { line: string; quoted: boolean; mine: boolean } {
  if (role === "user") return { line: chatPreview(text, { ...opts, userMessage: true }), quoted: false, mine: true };
  if (opts.format && opts.format !== "chat") return { line: chatPreview(text, { ...opts, userMessage: true }), quoted: false, mine: false };
  return { ...resumeLine(text, opts), mine: false };
}
