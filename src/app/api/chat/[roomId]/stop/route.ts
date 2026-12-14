import { z } from "zod";
import { requestStop, waitForGeneration } from "@/lib/chat/generation";
import { GENERATION_ID_PATTERN, type StopResult } from "@/lib/chat/generation-types";
import { getBalance } from "@/lib/points";
import { getRoomForUser } from "@/lib/queries/chats";
import { rateLimit } from "@/lib/rate-limit";
import { getCurrentUser } from "@/lib/session";

export const maxDuration = 30;

const bodySchema = z.object({ generationId: z.string().regex(GENERATION_ID_PATTERN) });

/**
 * 사용자가 누른 생성 중단. 화면의 연결 끊기(새로고침·탭 이동)와 달리 서버의 생성도 멈춘다.
 * 생성 중인 서버가 다음 본문 저장(1초 미만) 때 확인하고 멈추며, 여기서는 그 결과를 잠깐 기다려 돌려준다.
 * - 본문이 나온 뒤 멈추면 받은 부분까지 답변으로 저장하고 차감은 유지한다.
 * - 본문이 나오기 전에 멈추면 저장하지 않고 차감한 드립을 돌려준다.
 * - 요청이 서버에 닿기 전이면 시작하지 않게 막는다 (cancelled, 차감 없음).
 */
export async function POST(req: Request, ctx: RouteContext<"/api/chat/[roomId]/stop">) {
  const current = await getCurrentUser();
  if (!current) return Response.json({ error: "로그인이 필요합니다", code: "UNAUTHORIZED" }, { status: 401 });
  if (!(await rateLimit(`chat-stop:${current.id}`, 30, 60))) {
    return Response.json({ error: "잠시 후 다시 시도해 주세요", code: "RATE_LIMIT" }, { status: 429 });
  }
  const { roomId } = await ctx.params;
  const room = await getRoomForUser(roomId, current.id);
  if (!room) return Response.json({ error: "대화방을 찾을 수 없습니다" }, { status: 404 });
  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "잘못된 요청입니다" }, { status: 400 });

  const { generationId } = parsed.data;
  await requestStop(room.id, generationId);
  const row = await waitForGeneration(room.id, generationId);
  const status = row?.status ?? "cancelled";
  const saved = status === "done" || (status === "stopped" && !row?.refunded && Boolean(row?.text));
  const result: StopResult = {
    layout: row?.layout ?? undefined,
    status: status as StopResult["status"],
    text: saved ? row!.text : "",
    messageId: row?.messageId ?? "",
    refunded: row?.refunded ?? false,
    balance: await getBalance(current.id),
  };
  return Response.json(result);
}
