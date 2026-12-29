"use server";

import { and, desc, eq, gt, sql } from "drizzle-orm";
import { db } from "@/db";
import { chatRooms, messages, rateLimits, talkOpinions } from "@/db/schema";
import { isSuspended } from "@/lib/moderation-options";
import { kstDay } from "@/lib/points";
import { rateLimit } from "@/lib/rate-limit";
import { askReturnMail, cancelReturnMail, returnMailState } from "@/lib/return-mail";
import { isTalkAnswer, type ReturnMailState, type TalkAnswer } from "@/lib/return-visit";
import { getCurrentUser } from "@/lib/session";
import { fail, ok, type ActionResult } from "./result";

const LOGIN = "로그인이 필요합니다";
const opinionKey = (userId: string, answer: TalkAnswer) => `talk-${answer.startsWith("bad:") ? "why" : "opinion"}:${userId}:${kstDay()}`;

/** 무료 답변을 다 쓴 화면이 열릴 때 부른다: 메일을 신청할 수 있는지, 오늘 의견을 이미 남겼는지 */
export async function loadReturnVisit(): Promise<ActionResult<{ mail: ReturnMailState; rated: boolean }>> {
  const current = await getCurrentUser();
  if (!current) return fail(LOGIN);
  const [mail, [rated]] = await Promise.all([
    returnMailState(current),
    db.select({ count: rateLimits.count }).from(rateLimits).where(and(eq(rateLimits.key, opinionKey(current.id, "good")), gt(rateLimits.resetAt, new Date()))),
  ]);
  return ok({ mail, rated: !!rated });
}

/** agree: 광고성 정보 수신 동의 문구를 보고 누른 신청 */
export async function requestReturnMail(agree: boolean): Promise<ActionResult<ReturnMailState>> {
  const current = await getCurrentUser();
  if (!current) return fail(LOGIN);
  const state = await askReturnMail(current, agree === true);
  return state === "asked" ? ok(state) : fail(state === "consent" ? "이벤트·혜택 정보 수신에 동의해야 메일을 보낼 수 있어요" : "지금은 메일을 신청할 수 없어요");
}

export async function withdrawReturnMail(): Promise<ActionResult<ReturnMailState>> {
  const current = await getCurrentUser();
  return current ? ok(await cancelReturnMail(current)) : fail(LOGIN);
}

/** 오늘 대화 의견. 마지막 답변의 모델별 횟수만 더하고 회원·방·대화와는 연결하지 않는다. 하루 한 번(사유는 따로 한 번)만 받는다. */
export async function saveTalkOpinion(roomId: string, answer: TalkAnswer): Promise<ActionResult> {
  const current = await getCurrentUser();
  if (!current || isSuspended(current)) return fail(LOGIN);
  if (!isTalkAnswer(answer) || typeof roomId !== "string" || !/^[0-9a-f-]{36}$/i.test(roomId)) return fail("잘못된 요청입니다");
  const [last] = await db.select({ modelId: messages.modelId }).from(messages)
    .innerJoin(chatRooms, eq(chatRooms.id, messages.roomId))
    .where(and(eq(chatRooms.id, roomId), eq(chatRooms.userId, current.id), eq(messages.role, "assistant")))
    .orderBy(desc(messages.createdAt), desc(messages.id)).limit(1);
  if (!last) return fail("대화를 찾을 수 없어요");
  if (!(await rateLimit(opinionKey(current.id, answer), 1, 86_400))) return ok(undefined);
  await db.insert(talkOpinions).values({ day: kstDay(), modelId: last.modelId ?? "", answer })
    .onConflictDoUpdate({ target: [talkOpinions.day, talkOpinions.modelId, talkOpinions.answer], set: { total: sql`${talkOpinions.total} + 1` } });
  return ok(undefined);
}
