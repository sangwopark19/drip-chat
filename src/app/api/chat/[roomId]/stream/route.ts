import { createUIMessageStreamResponse } from "ai";
import { activeGeneration, getGeneration, replayGeneration } from "@/lib/chat/generation";
import { GENERATION_ID_PATTERN } from "@/lib/chat/generation-types";
import { db } from "@/db";
import { canReadWork } from "@/lib/access/blocks";
import { getBalance } from "@/lib/points";
import { getRoomForUser } from "@/lib/queries/chats";
import { rateLimit } from "@/lib/rate-limit";
import { getCurrentUser } from "@/lib/session";

// 생성(최대 약 280초)이 끝날 때까지 열려 있을 수 있다.
export const maxDuration = 300;

/**
 * 생성 중인 답변 이어보기 (useChat resumeStream → DefaultChatTransport prepareReconnectToStreamRequest).
 * - `?gen=<생성 ID>`: 화면이 아는 생성. 이미 끝났어도 결과를 다시 보낸다 (새로고침 사이에 끝난 경우).
 * - 없으면 이 방에서 생성 중인 답변만 이어 준다.
 * 이어 볼 답변이 없으면 204. 읽기만 하므로 차감하지 않는다.
 */
export async function GET(req: Request, ctx: RouteContext<"/api/chat/[roomId]/stream">) {
  const current = await getCurrentUser();
  if (!current) return Response.json({ error: "로그인이 필요합니다", code: "UNAUTHORIZED" }, { status: 401 });
  if (!(await rateLimit(`chat-resume:${current.id}`, 60, 60))) {
    return Response.json({ error: "잠시 후 다시 시도해 주세요", code: "RATE_LIMIT" }, { status: 429 });
  }
  const { roomId } = await ctx.params;
  const room = await getRoomForUser(roomId, current.id);
  if (!room) return Response.json({ error: "대화방을 찾을 수 없습니다" }, { status: 404 });

  const id = new URL(req.url).searchParams.get("gen");
  const row = id && GENERATION_ID_PATTERN.test(id) ? await getGeneration(room.id, id) : await activeGeneration(room.id);
  if (!row || row.status === "cancelled") return new Response(null, { status: 204 });
  return createUIMessageStreamResponse({ stream: replayGeneration(row, {
    deadlineMs: (maxDuration - 10) * 1000,
    readBalance: () => getBalance(current.id),
    canReplay: () => canReadWork(db, current.id, room.characterId),
  }) });
}
