import { resumeLabel } from "@/lib/resume-hint";
import { chatPreview } from "@/lib/chat-preview";
import { resumeLine } from "@/lib/home-quote";

/*
 * 채팅 목록 화면의 순수 규칙 (서버·클라이언트 공용).
 * 위 '이어서 대화하기' 카드에는 지금 열 수 있는 최근 방만 올리고, 나머지는 아래 '지난 대화' 목록에 최근 순으로 둔다.
 */

/** 채팅 목록 위 '이어서 대화하기' 카드 수 */
export const RESUME_CARD_LIMIT = 3;

/**
 * 방을 위 카드와 아래 목록으로 나눈다. 카드는 열 수 있는(status ok) 방 중 고정한 방부터 최근 limit개,
 * 목록은 그 밖의 방 전부(삭제·위반·비공개·성인 가림 방 포함)를 넘겨받은 순서대로.
 */
export function splitRooms<T extends { status: string; resumeHint?: string | null }>(rooms: readonly T[], limit = RESUME_CARD_LIMIT) {
  const visible = rooms.filter(room => room.status === "ok");
  const resume = [...visible.filter(r => resumeLabel(r.resumeHint)), ...visible.filter(r => !resumeLabel(r.resumeHint))].slice(0, Math.max(0, limit));
  const selected = new Set(resume);
  return { resume, rest: rooms.filter(room => !selected.has(room)) };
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
