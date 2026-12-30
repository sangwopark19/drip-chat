import { currentRoomMode, ordinaryRoom } from "@/lib/chat/room-mode";
import "server-only";
import { randomUUID } from "node:crypto";
import { and, eq, isNull, lt, not, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { chatChargeReservations, chatGenerations, chatRooms, pointTransactions, user } from "@/db/schema";
import { commitChatLots } from "@/lib/store/ledger";
import { returnFreeReply, takeFreeReply, usedFreeReply, type FreeReplyClaim } from "@/lib/free-replies";
import { refundPoints, spendPoints, type ChatChargeSource, type Executor, type SpendResult } from "@/lib/points";
import type { GenerationInfo, ReplyReceipt } from "./generation-types";
import { recordRoomEvent } from "./room-events";
import { STALE_AFTER_MS, staleGeneration } from "./stale-generation";

export { STALE_AFTER_MS, staleGeneration };
const chargeLock = sql`hashtext('areun.chat-charge')`;

export type ChatCharge = {
  generationId: string;
  roomId: string;
  userId: string;
  chargeId: string | null;
};

/** freeReply: 출석한 날의 무료 답변으로 기본 차감을 받지 않았다 */
export type PrepaidReply = { total: number; spent: SpendResult; source?: ChatChargeSource; freeReply?: boolean };

/** 클라이언트의 생성 ID는 방 삭제 후 재사용될 수 있다. 선차감 때 서버에서 별도 원장 ID를 발급한다. */
export async function reserveChatCharge(input: Omit<ChatCharge, "chargeId"> & {
  characterId: string;
  total: number;
  label: string;
  bonusOnly: boolean;
  /** 이번 답변에 쓸 출석 무료 답변. 남은 횟수가 없으면 FreeReplyGoneError로 아무것도 차감하지 않는다 */
  freeReply?: FreeReplyClaim | null;
}, executor: Executor = db) {
  const { generationId, roomId, userId, characterId, total, label, bonusOnly, freeReply } = input;
  const chargeId = total > 0 ? randomUUID() : null;
  return executor.transaction(async tx => {
    // 정산 직전에는 이미 시작한 선차감의 커밋을 기다린다. 선차감끼리는 서로 막지 않는다.
    if (chargeId) await tx.execute(sql`select pg_advisory_xact_lock_shared(${chargeLock})`);
    if (freeReply) await takeFreeReply(tx, userId, generationId, freeReply);
    const spent = await spendPoints(userId, total, "chat", label, { characterId, bonusOnly, newChatChargeId: chargeId ?? undefined }, tx);
    const [row] = await tx.update(chatGenerations).set({ chargeId }).where(and(
      eq(chatGenerations.id, generationId), eq(chatGenerations.roomId, roomId),
      eq(chatGenerations.status, "streaming"), isNull(chatGenerations.chargeId), not(staleGeneration),
      sql`exists (select 1 from ${chatRooms} where ${chatRooms.id} = ${roomId} and ${chatRooms.userId} = ${userId} and ${chatRooms.characterId} = ${characterId}
        and ${currentRoomMode(userId)} and ${chargeId || freeReply ? ordinaryRoom : sql`true`})`,
    )).returning({ id: chatGenerations.id });
    if (!row) throw new Error("이미 끝났거나 차감된 대화입니다.");
    if (chargeId) await tx.insert(chatChargeReservations).values({ transactionId: chargeId, spent });
    return { generationId, roomId, userId, chargeId, balance: spent.balance };
  });
}

/** 예약 삭제가 저장·실패·만료의 공통 선점 지점이다. 나머지 작업이 실패하면 삭제도 롤백된다. */
async function takeCharge(tx: Executor, chargeId: string, userId: string) {
  const [pending] = await tx.delete(chatChargeReservations)
    .where(eq(chatChargeReservations.transactionId, chargeId)).returning();
  if (!pending) return null;
  const [original] = await tx.select().from(pointTransactions).where(eq(pointTransactions.id, chargeId));
  const { spent } = pending;
  if (!original || original.userId !== userId || original.type !== "chat" || original.chatChargeId !== chargeId ||
      original.chatChargedAt?.getTime() !== original.createdAt.getTime() ||
      -original.amount !== spent.paid + spent.bonus || -original.bonusAmount !== spent.bonus) {
    throw new Error("대화 차감 예약과 원장이 일치하지 않습니다.");
  }
  const source = { chatChargeId: chargeId, chatChargedAt: original.createdAt };
  return { characterId: original.characterId, prepaid: { total: -original.amount, spent, source } };
}

type End = { status: "done" | "stopped" | "failed"; text: string; layout?: GenerationInfo["layout"] };
type Save = (tx: Executor, prepaid: PrepaidReply) => Promise<ReplyReceipt | void>;

/** 답변과 차감 확정 또는 사용 취소, 종료 상태와 방 이벤트를 한 번만 함께 커밋한다. */
export async function finishGeneration(
  charge: ChatCharge,
  end: End,
  save?: Save,
  event?: { userMessageId?: string },
) {
  const shouldSave = end.status === "done" || (end.status === "stopped" && !!end.text.trim());
  if (shouldSave !== !!save) throw new Error("답변 저장 여부와 종료 상태가 일치하지 않습니다.");
  return resolveCharge(charge, end, save, event?.userMessageId);
}

type Recovery = { generationId: string | null; roomId: string | null; userId: string; chargeId: string };

async function resolveCharge(
  charge: ChatCharge | Recovery,
  end: End,
  save?: Save,
  userMessageId?: string,
  recovering = false,
) {
  const { chargeId, roomId, generationId, userId } = charge;
  return db.transaction(async tx => {
    // 결제 환불과 마찬가지로 지갑부터 잠근다. 방 삭제가 먼저 끝났다면 예약만 복구한다.
    const [wallet] = await tx.select({ points: user.points }).from(user).where(eq(user.id, userId)).for("update");
    if (!wallet) return null;
    if (roomId) await tx.select({ id: chatRooms.id }).from(chatRooms).where(eq(chatRooms.id, roomId)).for("key share");
    const [row] = await tx.select({
      id: chatGenerations.id, roomId: chatGenerations.roomId, messageId: chatGenerations.messageId,
      status: chatGenerations.status, refunded: chatGenerations.refunded, stale: staleGeneration,
    }).from(chatGenerations).where(chargeId
      ? eq(chatGenerations.chargeId, chargeId)
      : and(eq(chatGenerations.id, generationId!), eq(chatGenerations.roomId, roomId!), isNull(chatGenerations.chargeId))
    ).for("update");

    if (row) {
      if (row.id !== generationId || row.roomId !== roomId) throw new Error("대화 차감 대상이 바뀌었습니다.");
      // 구버전 만료 처리기가 먼저 실패 표시를 남긴 경우도 미사용 예약이 있으면 복구한다.
      const failed = row.status === "failed" && !row.refunded && chargeId !== null && !save;
      if (!failed && (row.status !== "streaming" || (recovering && !row.stale))) return null;
    } else if (!chargeId || save) {
      return null;
    }

    const freeReply = !!row && await usedFreeReply(tx, userId, row.id);
    const pending = chargeId ? await takeCharge(tx, chargeId, userId) : null;
    if (chargeId && !pending) {
      if (row?.status === "streaming") throw new Error("대화 차감 예약이 없습니다.");
      return null;
    }
    let receipt: ReplyReceipt | void = undefined;
    let refundBalance: number | undefined;
    if (save) {
      const prepaid = pending?.prepaid ?? { total: 0, spent: { paid: 0, bonus: 0, balance: wallet.points, lots: [] } };
      receipt = await save(tx, { ...prepaid, freeReply });
      if (chargeId && !receipt?.refunded) await commitChatLots(tx, chargeId);
    } else if (pending) {
      const { characterId, prepaid } = pending;
      refundBalance = await refundPoints(userId, prepaid.spent, "응답 실패 환불", { characterId, chatSource: prepaid.source }, tx);
    }
    // 저장하지 않았거나 짧게 끊긴 답변은 무료 횟수도 돌려준다.
    if (freeReply && (!save || receipt?.freeReply === "returned")) await returnFreeReply(tx, userId, row.id);
    const refunded = save ? !!receipt?.refunded : !!pending;
    if (row) {
      await tx.update(chatGenerations)
        .set({ ...end, refunded, finishedAt: new Date() })
        .where(eq(chatGenerations.id, row.id));
      await recordRoomEvent(tx, row.roomId, {
        type: "generation_end", generationId: row.id, messageId: row.messageId, status: end.status,
        ...(userMessageId ? { userMessageId } : {}),
      });
    }
    return { refunded, receipt, refundBalance };
  });
}

const beforeEnd = (endExclusive?: Date) => endExclusive ? lt(pointTransactions.createdAt, endExclusive) : undefined;

/** 연결이 사라진 예약은 즉시 복구한다. 살아 있는 방은 만료된 생성만 정리한다. */
export async function recoverChatCharges(opts: { roomId?: string; userId?: string; endExclusive?: Date } = {}) {
  const rows = await db.select({
    chargeId: chatChargeReservations.transactionId, userId: pointTransactions.userId,
    generationId: chatGenerations.id, roomId: chatGenerations.roomId,
  }).from(chatChargeReservations)
    .innerJoin(pointTransactions, eq(pointTransactions.id, chatChargeReservations.transactionId))
    .leftJoin(chatGenerations, eq(chatGenerations.chargeId, chatChargeReservations.transactionId))
    .where(and(
      beforeEnd(opts.endExclusive),
      opts.roomId ? eq(chatGenerations.roomId, opts.roomId) : undefined,
      opts.userId ? eq(pointTransactions.userId, opts.userId) : undefined,
      or(isNull(chatGenerations.id), and(eq(chatGenerations.status, "streaming"), staleGeneration),
        and(eq(chatGenerations.status, "failed"), eq(chatGenerations.refunded, false))),
    ));
  let count = 0;
  const errors: unknown[] = [];
  for (const row of rows) {
    try {
      const result = await resolveCharge(row, { status: "failed", text: "" }, undefined, undefined, true);
      if (result?.refunded) count++;
    } catch (err) {
      // 한 건이 막혀도 다른 이용자의 예약은 복구한다. 실패한 건은 다음 실행을 위해 남긴다.
      errors.push(err);
    }
  }
  if (errors.length) throw new AggregateError(errors, `대화 차감 ${errors.length}건을 복구하지 못했습니다.`);
  return count;
}

/** 정산 범위에 미확정 선차감이 하나라도 남으면 명세를 확정할 수 없다. */
export async function prepareChatSettlement(endExclusive: Date): Promise<void> {
  // 날짜 경계 직전 시작해 아직 보이지 않는 차감을 먼저 기다린다. 복구 중에는 전역 잠금을 잡지 않는다.
  await db.transaction(async tx => {
    await tx.execute(sql`select pg_advisory_xact_lock(${chargeLock})`);
  });
  await recoverChatCharges({ endExclusive });
  const [pending] = await db.select({ id: chatChargeReservations.transactionId })
    .from(chatChargeReservations)
    .innerJoin(pointTransactions, eq(pointTransactions.id, chatChargeReservations.transactionId))
    .where(beforeEnd(endExclusive))
    .limit(1);
  if (pending) throw new Error("아직 확정되지 않은 대화 차감이 있어 정산할 수 없습니다.");
}
