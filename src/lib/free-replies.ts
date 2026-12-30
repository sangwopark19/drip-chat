import "server-only";
import { and, count, eq, gt, inArray, isNull, lt, lte, ne, not, or } from "drizzle-orm";
import { db } from "@/db";
import { aiModels, chatGenerations, freeReplyUses, user } from "@/db/schema";
import { staleGeneration } from "@/lib/chat/stale-generation";
import { mailEnabled } from "@/lib/mail";
import { kstDay, shiftDay, type Executor } from "@/lib/points";
import { attendanceRules, type AttendanceRules } from "@/lib/settings";

/*
 * 출석한 날의 무료 답변: 관리자가 정한 모델 하나의 답변을 하루 몇 번까지 기본 차감 없이 준다.
 * - 크라운이 아니라 횟수다. 지갑·제작자 정산에 섞이지 않고, 다른 모델·이미지·후원에는 쓸 수 없고, KST 자정에 사라진다.
 * - 모델 값(기본 차감)만 없앤다. 답변 길이·생각·유저노트 확장·세부기억 확장은 그대로 받는다(무제한 이용권과 같다).
 * - 차감 예약과 같은 트랜잭션에서 한 줄을 쓰고(takeFreeReply), 실패하거나 짧게 끊긴 답변은 그 줄을 지워 돌려준다(returnFreeReply).
 */

export type FreeReplies = {
  modelId: string;
  /** 모델 표시 이름 */
  name: string;
  /** 하루 횟수 */
  limit: number;
  /** 오늘 남은 횟수 (아직 출석하지 않았으면 출석한 뒤 쓸 수 있는 횟수) */
  left: number;
  /** 지금 답변을 보내면 무료로 받을 수 있다 (출석했거나, 대화하면 출석으로 인정되는 계정) */
  ready: boolean;
};

/** 이번 답변에 쓸 무료 횟수. day는 요청을 받을 때 정한 KST 날짜 */
export type FreeReplyClaim = { day: string; limit: number; modelId: string };

/** 화면이 본 횟수와 달리 남은 무료 답변이 없다 (다른 화면에서 먼저 썼다) */
export class FreeReplyGoneError extends Error {
  constructor() {
    super("오늘 무료 답변을 모두 썼습니다.");
    this.name = "FreeReplyGoneError";
  }
}

/** 오늘 쓴 횟수. 서버가 죽어 끝나지 못한 생성은 정리되기 전에도 세지 않는다 */
export async function freeRepliesUsed(userId: string, day: string, executor: Executor = db) {
  const [row] = await executor
    .select({ used: count() })
    .from(freeReplyUses)
    .leftJoin(chatGenerations, eq(chatGenerations.id, freeReplyUses.generationId))
    .where(and(
      eq(freeReplyUses.userId, userId), eq(freeReplyUses.day, day),
      or(isNull(chatGenerations.id), ne(chatGenerations.status, "streaming"), not(staleGeneration)),
    ));
  return row?.used ?? 0;
}

/** 화면에 보여 줄 오늘의 무료 답변. 운영하지 않거나 모델을 쓸 수 없으면 null */
export async function freeReplies(userId: string, day: string, rules: AttendanceRules["free"], ready: boolean, now = new Date()): Promise<FreeReplies | null> {
  if (!rules) return null;
  const [[model], used] = await Promise.all([
    // 선공개 기간인 모델은 등급이 있어야 쓰므로 무료 답변으로 안내하지 않는다.
    db.select({ name: aiModels.name }).from(aiModels).where(and(
      eq(aiModels.id, rules.modelId), eq(aiModels.enabled, true), gt(aiModels.cost, 0),
      or(eq(aiModels.earlyTier, ""), isNull(aiModels.earlyUntil), lte(aiModels.earlyUntil, now)),
    )),
    freeRepliesUsed(userId, day),
  ]);
  return model ? { modelId: rules.modelId, name: model.name, limit: rules.limit, left: Math.max(0, rules.limit - used), ready } : null;
}

/** 홈에서 알려 줄 오늘 남은 무료 답변 수. 그날 첫 대화가 출석이 되지 않으면 바로 쓸 수 있다고 말할 수 없어 0이다. */
export async function homeFreeReplies(viewer: { id: string; emailVerified: boolean }) {
  const day = kstDay();
  const rules = await attendanceRules(day);
  if (!rules.byChat || (mailEnabled() && !viewer.emailVerified)) return 0;
  return (await freeReplies(viewer.id, day, rules.free, true))?.left ?? 0;
}

/** 차감 예약과 함께 무료 답변 하나를 쓴다. 같은 이용자의 동시 요청은 지갑 잠금으로 줄을 세워 횟수를 넘기지 않는다. */
export async function takeFreeReply(tx: Executor, userId: string, generationId: string, claim: FreeReplyClaim) {
  await tx.select({ id: user.id }).from(user).where(eq(user.id, userId)).for("update");
  if ((await freeRepliesUsed(userId, claim.day, tx)) >= claim.limit) throw new FreeReplyGoneError();
  // 생성 ID는 방을 지운 뒤 다시 쓸 수 있다. 이미 센 ID로는 한 번 더 받을 수 없다.
  const taken = await tx.insert(freeReplyUses).values({ userId, generationId, day: claim.day, modelId: claim.modelId })
    .onConflictDoNothing().returning({ day: freeReplyUses.day });
  if (!taken.length) throw new FreeReplyGoneError();
}

const usage = (userId: string, generationId: string) => and(eq(freeReplyUses.userId, userId), eq(freeReplyUses.generationId, generationId));

export async function usedFreeReply(tx: Executor, userId: string, generationId: string) {
  const [row] = await tx.select({ day: freeReplyUses.day }).from(freeReplyUses).where(usage(userId, generationId));
  return !!row;
}

export async function returnFreeReply(tx: Executor, userId: string, generationId: string) {
  await tx.delete(freeReplyUses).where(usage(userId, generationId));
}

/** 만료된 생성이 쓴 횟수를 한꺼번에 돌려준다 */
export async function returnFreeReplies(tx: Executor, generationIds: string[]) {
  if (generationIds.length) await tx.delete(freeReplyUses).where(inArray(freeReplyUses.generationId, generationIds));
}

/** 지난 날의 기록은 횟수를 세는 데 쓰지 않는다 (cron) */
export async function pruneFreeReplies(today: string) {
  await db.delete(freeReplyUses).where(lt(freeReplyUses.day, shiftDay(today, -30)));
}
