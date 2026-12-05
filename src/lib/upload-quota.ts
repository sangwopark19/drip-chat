import "server-only";
import { and, eq, gt, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { betaCreatorRecipients, rateLimits, user } from "@/db/schema";
import { kstDay } from "@/lib/points";
import { releaseRateLimit } from "@/lib/rate-limit";
import { storage, storageKeyOf } from "@/lib/storage";
import { queueStorageDeletion, usedKeys } from "@/lib/storage-cleanup";
import {
  isOwnUploadKey,
  nextKstMidnight,
  uploadAccountKind,
  uploadQuotaKey,
  uploadReceiptKey,
  type UploadAccountKind,
} from "@/lib/upload-limits";

/*
 * 하루 업로드 한도의 DB 쪽: 계정 종류 판정, 업로드 영수증, 같은 날 지운 파일의 한도 돌려주기.
 * 규칙(한도·키·문구)은 lib/upload-limits.ts.
 */

/** 한 번에 돌려주기를 확인하는 파일 수 (에셋 최대 장수와 같다) */
const RELEASE_MAX = 100;

/** 업로드 한도를 고를 계정 종류. 세션 행에 없는 신호(파운딩·클로즈베타 선정)는 필요할 때만 읽는다 */
export async function uploadAccountKindOf(current: { id: string; role: string; creatorGrade: string }): Promise<UploadAccountKind> {
  if (uploadAccountKind(current) === "creator") return "creator";
  const [[row], [beta]] = await Promise.all([
    db.select({ foundingStatus: user.foundingStatus }).from(user).where(eq(user.id, current.id)),
    db
      .select({ at: betaCreatorRecipients.grantedAt })
      .from(betaCreatorRecipients)
      .where(eq(betaCreatorRecipients.grantedUserId, current.id)),
  ]);
  return uploadAccountKind({ ...current, foundingStatus: row?.foundingStatus, betaCreator: Boolean(beta?.at) });
}

/** 올린 파일의 영수증을 남긴다 (그날 자정까지). 같은 날 지우면 releaseUploads가 이 몫을 돌려준다 */
export async function recordUploadReceipt(key: string, kb: number, now = new Date()) {
  await db
    .insert(rateLimits)
    .values({ key: uploadReceiptKey(key), count: kb, resetAt: nextKstMidnight(now) })
    .onConflictDoNothing();
}

/**
 * 제작 화면에서 뺀 이미지의 하루 업로드 한도를 돌려준다. 돌려준 KB 합계를 돌려준다.
 * 실제로 사라지는 파일만 돌려준다(올렸다 지우고 다시 올려 저장소를 늘리지 못하게):
 * - 내 업로드 폴더(u/<나>/)의 파일이고, 오늘(KST) 올린 영수증이 남아 있어야 한다. 영수증은 한 번만 지운다(두 번 돌려주지 않는다).
 * - 저장된 캐릭터·게시글·프로필·임시 저장 내역·배너 등 어디서도 쓰지 않아야 한다(usedKeys). 쓰면 영수증을 되돌려 놓는다.
 * - 저장소에서 바로 지운다. 지우지 못하면 영수증을 되돌려 놓고 정리 대기열에만 쌓는다(돌려주지 않는다).
 */
export async function releaseUploads(userId: string, urls: readonly string[]): Promise<number> {
  const keys = [
    ...new Set(
      urls
        .slice(0, RELEASE_MAX * 2)
        .map((url) => storageKeyOf(url))
        .filter((key): key is string => Boolean(key && isOwnUploadKey(key, userId))),
    ),
  ].slice(0, RELEASE_MAX);
  if (!keys.length) return 0;

  // 영수증을 먼저 가져가 같은 파일을 동시에 두 번 돌려주지 않게 한다.
  const claimed = await db
    .delete(rateLimits)
    .where(and(inArray(rateLimits.key, keys.map(uploadReceiptKey)), gt(rateLimits.resetAt, sql`now()`)))
    .returning({ key: rateLimits.key, count: rateLimits.count, resetAt: rateLimits.resetAt });
  if (!claimed.length) return 0;
  const receiptByKey = new Map(claimed.map((r) => [r.key.slice(uploadReceiptKey("").length), r]));
  const restore = async (list: string[]) => {
    const rows = list.flatMap((k) => {
      const r = receiptByKey.get(k);
      return r ? [{ key: r.key, count: r.count, resetAt: r.resetAt }] : [];
    });
    if (rows.length) await db.insert(rateLimits).values(rows).onConflictDoNothing();
  };

  const candidates = [...receiptByKey.keys()];
  let used: Set<string>;
  try {
    used = await usedKeys(candidates);
  } catch (error) {
    await restore(candidates);
    throw error;
  }
  const kept = candidates.filter((k) => used.has(k));
  const unused = candidates.filter((k) => !used.has(k));
  await restore(kept);
  if (!unused.length) return 0;

  try {
    await storage().remove(unused);
  } catch (error) {
    console.error("[upload-quota] 파일 삭제 실패", unused.slice(0, 3), error);
    await restore(unused);
    await queueStorageDeletion(db, unused.map((k) => storage().url(k)));
    return 0;
  }
  // 영수증이 끝나는 자정 바로 전 날짜가 올린 날이다 (자정을 넘긴 순간에도 다음 날 한도를 건드리지 않는다).
  const kbByDay = new Map<string, number>();
  for (const k of unused) {
    const r = receiptByKey.get(k);
    if (!r) continue;
    const day = kstDay(new Date(r.resetAt.getTime() - 1));
    kbByDay.set(day, (kbByDay.get(day) ?? 0) + r.count);
  }
  let total = 0;
  for (const [day, kb] of kbByDay) {
    await releaseRateLimit(uploadQuotaKey(userId, day), kb);
    total += kb;
  }
  return total;
}
