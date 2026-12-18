import "server-only";
import { and, eq, gt, inArray, isNull, lte, ne, or, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  autoRecharges,
  billingCards,
  characterDrafts,
  characterTags,
  characterUpdates,
  characters,
  chatRooms,
  creatorEarnings,
  deletedAccounts,
  oauthRevocations,
  session,
  user,
  workVersions,
} from "@/db/schema";
import { removeBillingCards } from "@/lib/billing-cards";
import { WITHDRAWAL_GRACE_DAYS, WITHDRAWN_CREATOR_ID } from "@/lib/config";
import { queueRevocations } from "@/lib/mobile/auth/revocations";
import { revokePushConsent } from "@/lib/mobile/auth/consent";
import { revokeMobileSessions } from "@/lib/mobile/auth/session";
import type { Executor } from "@/lib/points";
import { emailHash } from "@/lib/email-hash";
import { queueStorageFolders, roomStorageFolder, userStorageFolders } from "@/lib/storage-cleanup";

/*
 * 회원 탈퇴(정책안: 30일 탈퇴 대기). 탈퇴를 신청하면 바로 지우지 않고 WITHDRAWAL_GRACE_DAYS 동안 기다린다.
 * - 대기 중: 로그인해도 대기 화면(/withdrawal)만 쓴다(getCurrentUser가 null). 공개 캐릭터는 withdrawn으로 바꿔
 *   목록·새 대화에서 빼고, 다른 이용자의 대화방은 읽기 전용이 된다. 철회하면 published로 되돌린다.
 * - 기간이 지나면 매일 정기 작업이 계정을 지운다. 다른 이용자의 대화방이나 정산 기록이 걸린 캐릭터는 설정을 비운
 *   '삭제된 캐릭터'로 남겨 시스템 계정(WITHDRAWN_CREATOR_ID)에 넘기고, 나머지는 계정과 함께 지워진다.
 *   정산 신청·수익 기록은 국세기본법 보존 기간 동안 회원 연결만 끊고 남는다(외래 키 set null).
 *   계정이 올린 파일(업로드·AI 이미지)과 계정 대화방의 음성 파일은 지울 대기열에 쌓아 정기 작업이 저장소에서 지운다(lib/storage-cleanup.ts).
 */

const DAY_MS = 86_400_000;

/** 탈퇴 대기가 끝나 계정이 지워지는 시각 */
export function withdrawalDeadline(requestedAt: Date) {
  return new Date(requestedAt.getTime() + WITHDRAWAL_GRACE_DAYS * DAY_MS);
}

/** 사용자·기기·자동충전의 상태를 함께 바꾼다. 실제 결제사 요청은 이 트랜잭션 밖에서만 한다. */
export async function beginWithdrawal(tx: Executor, userId: string, reason: string, now: Date) {
  const [row] = await tx.update(user)
    .set({ deletionRequestedAt: now, deletionReason: reason, marketingConsent: false, nightConsent: false })
    .where(and(eq(user.id, userId), isNull(user.deletionRequestedAt)))
    .returning({ id: user.id });
  if (!row) return false;
  await tx.update(characters).set({ status: "withdrawn" })
    .where(and(eq(characters.creatorId, userId), eq(characters.status, "published")));
  await tx.delete(session).where(eq(session.userId, userId));
  await revokeMobileSessions(tx, userId);
  await revokePushConsent(tx, userId);
  if (process.env.MOBILE_AUTH_ENABLED === "true") await queueRevocations(tx, userId, now);
  await tx.update(billingCards).set({ status: "removed" }).where(and(
    eq(billingCards.userId, userId), inArray(billingCards.status, ["active", "pending"])));
  await tx.update(autoRecharges).set({ enabled: false }).where(eq(autoRecharges.userId, userId));
  return true;
}

export async function requestWithdrawal(userId: string, reason: string, now = new Date()) {
  const started = await db.transaction(tx => beginWithdrawal(tx, userId, reason, now));
  // 결제사에서 빌키를 지운다. 실패해도 탈퇴 신청은 막지 않고, 매일 정기 작업이 다시 지운다.
  if (started) await removeBillingCards(userId).catch((err: unknown) => console.error("[withdrawal] 자동 충전 카드 삭제", err));
  return started;
}

/** 대기 종료 시각에는 정기 삭제가 아직 실행되지 않았어도 철회할 수 없다. */
export async function undoWithdrawal(tx: Executor, userId: string, now: Date) {
  const limit = new Date(now.getTime() - WITHDRAWAL_GRACE_DAYS * DAY_MS);
  const [row] = await tx.update(user).set({ deletionRequestedAt: null, deletionReason: "" })
    .where(and(eq(user.id, userId), gt(user.deletionRequestedAt, limit)))
    .returning({ id: user.id });
  if (!row) return false;
  await tx.delete(oauthRevocations).where(eq(oauthRevocations.userId, userId));
  await tx.update(characters).set({ status: "published" })
    .where(and(eq(characters.creatorId, userId), eq(characters.status, "withdrawn")));
  await revokeMobileSessions(tx, userId);
  return true;
}

export async function restoreWithdrawal(userId: string, now = new Date()) {
  return db.transaction(tx => undoWithdrawal(tx, userId, now));
}

/** 탈퇴한 제작자의 캐릭터를 넘겨받는 시스템 계정 (로그인 수단이 없다) */
async function ensureWithdrawnCreator(tx: Pick<typeof db, "insert">) {
  await tx
    .insert(user)
    .values({ id: WITHDRAWN_CREATOR_ID, name: "탈퇴한 제작자", email: "withdrawn-creator@system.invalid", role: "system" })
    .onConflictDoNothing();
}

/** 다른 이용자의 대화방에 남기는 캐릭터에서 비우는 값 (이름·성인 여부만 남긴다) */
const TOMBSTONE = {
  creatorId: WITHDRAWN_CREATOR_ID,
  status: "deleted",
  description: "",
  aiSummary: null,
  introDesign: null,
  tagline: "",
  coverImage: "",
  imageCrops: null,
  systemPrompt: "",
  systemTemplate: "default",
  details: {},
  images: [],
  scenarios: [],
  keywordBooks: [],
  cast: [],
  worldId: null,
  creatorComment: "",
  categoryId: null,
  voice: null,
  chatSettings: {},
  recommendedModel: null,
  isExclusive: false,
  exclusiveSince: null,
  boostUntil: null,
} satisfies Partial<typeof characters.$inferInsert>;

/**
 * 대기가 끝난 계정 하나를 지운다. 그사이 철회했거나 이미 지웠으면 false.
 * 캐릭터 중 다른 이용자의 대화방이나 정산 기록이 걸린 것만 비워서 남기고, 나머지는 계정과 함께 cascade로 지워진다.
 * 저장소 파일은 같은 트랜잭션에서 폴더째 지울 대기열에 쌓는다(남긴 캐릭터는 이미지 주소를 비워 쓰는 곳이 없다).
 */
export async function purgeWithdrawnAccount(userId: string, now = new Date()) {
  await removeBillingCards(userId).catch((err: unknown) => console.error("[withdrawal] 자동 충전 카드 삭제", err));
  return db.transaction(async (tx) => {
    const [me] = await tx
      .select({ email: user.email, requestedAt: user.deletionRequestedAt, reason: user.deletionReason })
      .from(user)
      .where(eq(user.id, userId))
      .for("update");
    if (!me?.requestedAt || withdrawalDeadline(me.requestedAt) > now) return false;

    // 다른 회원의 방 때문에 원본을 표식으로 남겨도 이전 승인본과 파일 참조는 제거한다.
    await tx.delete(workVersions).where(inArray(workVersions.workId,
      tx.select({ id: characters.id }).from(characters).where(eq(characters.creatorId, userId))));
    const kept = await tx
      .select({ id: characters.id })
      .from(characters)
      .where(
        and(
          eq(characters.creatorId, userId),
          or(
            sql`exists (select 1 from ${chatRooms} where ${chatRooms.characterId} = ${characters.id} and ${chatRooms.userId} <> ${userId})`,
            sql`exists (select 1 from ${creatorEarnings} where ${creatorEarnings.characterId} = ${characters.id})`,
          ),
        ),
      );
    if (kept.length) {
      const ids = kept.map((c) => c.id);
      await ensureWithdrawnCreator(tx);
      await tx.delete(characterTags).where(inArray(characterTags.characterId, ids));
      await tx.delete(characterDrafts).where(inArray(characterDrafts.characterId, ids));
      await tx.delete(characterUpdates).where(inArray(characterUpdates.characterId, ids));
      await tx.update(characters).set(TOMBSTONE).where(inArray(characters.id, ids));
    }

    // 계정과 함께 지워지는 대화방은 모두 이 계정의 방이다(다른 이용자의 방이 걸린 캐릭터는 위에서 남겼다).
    const rooms = await tx.select({ id: chatRooms.id }).from(chatRooms).where(eq(chatRooms.userId, userId));
    await queueStorageFolders(tx, [...userStorageFolders(userId), ...rooms.map((r) => roomStorageFolder(r.id))]);

    // 같은 이메일의 즉시 재가입을 막기 위해 해시와 사유만 남긴다 (REJOIN_BLOCK_DAYS 뒤 정기 작업이 지운다).
    await tx
      .insert(deletedAccounts)
      .values({ emailHash: emailHash(me.email), reason: me.reason, deletedAt: now })
      .onConflictDoUpdate({ target: deletedAccounts.emailHash, set: { reason: me.reason, deletedAt: now } });
    await tx.delete(user).where(eq(user.id, userId));
    return true;
  });
}

/** 남겨 둔 캐릭터 중 다른 이용자의 대화방과 정산 기록이 모두 없어진 것은 지운다 */
async function pruneWithdrawnCharacters() {
  await db
    .delete(characters)
    .where(
      and(
        eq(characters.creatorId, WITHDRAWN_CREATOR_ID),
        sql`not exists (select 1 from ${chatRooms} where ${chatRooms.characterId} = ${characters.id})`,
        sql`not exists (select 1 from ${creatorEarnings} where ${creatorEarnings.characterId} = ${characters.id})`,
      ),
    );
}

/** 매일 정기 작업: 대기가 끝난 계정을 지우고, 더는 쓰이지 않는 남긴 캐릭터를 정리한다. 지운 계정 수를 돌려준다 */
export async function purgeWithdrawnAccounts(now = new Date(), limit = 200) {
  const due = await db
    .select({ id: user.id })
    .from(user)
    .where(and(lte(user.deletionRequestedAt, new Date(now.getTime() - WITHDRAWAL_GRACE_DAYS * DAY_MS)), ne(user.id, WITHDRAWN_CREATOR_ID)))
    .limit(limit);
  let purged = 0;
  for (const u of due) {
    try {
      if (await purgeWithdrawnAccount(u.id, now)) purged++;
    } catch (err) {
      console.error("[withdrawal] 계정 삭제 실패", u.id, err);
    }
  }
  await pruneWithdrawnCharacters();
  return purged;
}
