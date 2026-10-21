"use server";

import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { imageGenerations, messages } from "@/db/schema";
import { fail, ok, type ActionResult } from "@/lib/actions/result";
import { IMAGE_FEEDBACK_REASONS } from "@/lib/chat/options";
import { recordRoomEvent } from "@/lib/chat/room-events";
import { getRoomForUser, listRoomImages } from "@/lib/queries/chats";
import { getCurrentUser } from "@/lib/session";

/*
 * 장면 이미지·이미지 앨범 서버 액션. 생성 자체는 POST /api/chat/image.
 */

const uuid = z.string().uuid();
const messageId = z.string().regex(/^[\w-]{1,64}$/);

export type AlbumImage = {
  id: string;
  url: string;
  prompt: string;
  rating: number | null;
  feedback: string;
  createdAt: string;
};

/** 이미지 앨범의 맞춤 이미지 (이 방에서 만든 장면 이미지, 다시 만든 이전 이미지 포함) */
export async function getAlbumImages(roomId: string): Promise<ActionResult<AlbumImage[]>> {
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");
  if (!uuid.safeParse(roomId).success) return fail("잘못된 요청입니다");
  const room = await getRoomForUser(roomId, current.id);
  if (!room) return fail("대화방을 찾을 수 없습니다");
  const rows = await listRoomImages(roomId, current.id);
  return ok(
    rows.map((r) => ({
      id: r.id,
      url: r.url,
      prompt: r.prompt,
      rating: r.rating,
      feedback: r.feedback,
      createdAt: r.createdAt.toISOString(),
    })),
  );
}

const rateSchema = z.object({
  rating: z.number().int().min(1).max(5).nullable().optional(),
  feedback: z.union([z.enum(IMAGE_FEEDBACK_REASONS.map((r) => r.value) as [string, ...string[]]), z.literal("")]).optional(),
});

/** 장면 이미지 별점·아쉬워요 사유 */
export async function rateImage(generationId: string, input: z.input<typeof rateSchema>): Promise<ActionResult> {
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");
  const parsed = rateSchema.safeParse(input);
  if (!uuid.safeParse(generationId).success || !parsed.success) return fail("잘못된 요청입니다");
  const patch: { rating?: number | null; feedback?: string } = {};
  if (parsed.data.rating !== undefined) patch.rating = parsed.data.rating;
  if (parsed.data.feedback !== undefined) patch.feedback = parsed.data.feedback;
  if (!Object.keys(patch).length) return ok(undefined);
  const updated = await db
    .update(imageGenerations)
    .set(patch)
    .where(and(eq(imageGenerations.id, generationId), eq(imageGenerations.userId, current.id)))
    .returning({ id: imageGenerations.id });
  if (!updated.length) return fail("이미지를 찾을 수 없습니다");
  return ok(undefined);
}

/** 메시지에서 장면 이미지를 뗀다. 이미지는 앨범에 남고, 차감한 드립은 돌려주지 않는다. */
export async function removeMessageImage(roomId: string, id: string): Promise<ActionResult> {
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");
  if (!uuid.safeParse(roomId).success || !messageId.safeParse(id).success) return fail("잘못된 요청입니다");
  const room = await getRoomForUser(roomId, current.id);
  if (!room) return fail("대화방을 찾을 수 없습니다");
  const updated = await db.transaction(async (tx) => {
    const rows = await tx
      .update(messages)
      .set({ attachments: [] })
      .where(and(eq(messages.id, id), eq(messages.roomId, roomId)))
      .returning({ id: messages.id });
    if (rows.length) await recordRoomEvent(tx, roomId, { type: "message_image", messageId: id });
    return rows.length > 0;
  });
  if (!updated) return fail("메시지를 찾을 수 없습니다");
  return ok(undefined);
}
