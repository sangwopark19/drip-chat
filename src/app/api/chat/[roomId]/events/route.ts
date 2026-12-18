import { chatBlock, hidesChatContent } from "@/lib/chat/access";
import { roomSyncStream } from "@/lib/chat/room-events";
import { getCharacter } from "@/lib/queries/characters";
import { getRoomForUser } from "@/lib/queries/chats";
import { rateLimit } from "@/lib/rate-limit";
import { getCurrentUser } from "@/lib/session";

export const maxDuration = 300;
/** 연결 하나를 열어 두는 시간. 지나면 닫고 브라우저(EventSource)가 마지막 번호로 다시 붙는다. */
const STREAM_MS = (maxDuration - 30) * 1000;

const parseSeq = (value: string | null) => (value && /^\d{1,9}$/.test(value) ? Number(value) : null);

/**
 * 방 이벤트 SSE: 이미 열려 있는 다른 탭·기기 화면이 새로고침 없이 맞춘다 (lib/chat/room-events.ts).
 * - `?after=<번호>`: 화면이 아는 마지막 방 이벤트 번호. 다시 붙을 때는 브라우저가 보내는 Last-Event-ID가 우선이다.
 * - 화면은 보일 때만 연결한다. 생성 중인 답변 본문은 여기서 보내지 않는다 (generation_start를 받은 화면이 /stream으로 이어 받는다).
 * 읽기만 하므로 차감하지 않는다.
 */
export async function GET(req: Request, ctx: RouteContext<"/api/chat/[roomId]/events">) {
  const current = await getCurrentUser();
  if (!current) return Response.json({ error: "로그인이 필요합니다", code: "UNAUTHORIZED" }, { status: 401 });
  if (!(await rateLimit(`chat-sync:${current.id}`, 60, 60))) {
    return Response.json({ error: "잠시 후 다시 시도해 주세요", code: "RATE_LIMIT" }, { status: 429 });
  }
  const { roomId } = await ctx.params;
  const room = await getRoomForUser(roomId, current.id);
  if (!room) return Response.json({ error: "대화방을 찾을 수 없습니다" }, { status: 404 });
  // 성인 게이트로 내용을 가린 방은 메시지를 보내지 않는다 (페이지도 내용을 내려주지 않는다).
  const character = await getCharacter(room.characterId);
  if (!character || hidesChatContent(chatBlock(character, current))) {
    return Response.json({ error: "볼 수 없는 대화예요" }, { status: 403 });
  }

  const after = parseSeq(req.headers.get("last-event-id")) ?? parseSeq(new URL(req.url).searchParams.get("after")) ?? room.eventSeq;
  return new Response(roomSyncStream(room.id, after, { durationMs: STREAM_MS, userId: current.id }), {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
