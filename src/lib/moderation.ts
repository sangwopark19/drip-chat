import { and, eq, or } from "drizzle-orm";
import { db } from "@/db";
import { userBlocks } from "@/db/schema";

export {
  REPORT_REASONS,
  REPORT_TARGETS,
  REPORT_TARGET_LABEL,
  isSuspended,
  reportReasonLabel,
  type ReportReason,
  type ReportTarget,
} from "@/lib/moderation-options";

/** 내가 차단한 사용자 ID 목록 */
export async function blockedUserIds(userId: string) {
  const rows = await db.select({ id: userBlocks.blockedId }).from(userBlocks).where(eq(userBlocks.blockerId, userId));
  return rows.map((r) => r.id);
}

/** 두 사용자 중 한쪽이라도 상대를 차단했는지 */
export async function isBlockedBetween(a: string, b: string) {
  const [row] = await db
    .select({ id: userBlocks.blockerId })
    .from(userBlocks)
    .where(
      or(
        and(eq(userBlocks.blockerId, a), eq(userBlocks.blockedId, b)),
        and(eq(userBlocks.blockerId, b), eq(userBlocks.blockedId, a)),
      ),
    )
    .limit(1);
  return Boolean(row);
}

/** blocker가 blocked를 차단했는지 (제작자가 나를 차단했는지 확인할 때) */
export async function isBlockedBy(blockerId: string, blockedId: string) {
  const [row] = await db
    .select({ id: userBlocks.blockerId })
    .from(userBlocks)
    .where(and(eq(userBlocks.blockerId, blockerId), eq(userBlocks.blockedId, blockedId)))
    .limit(1);
  return Boolean(row);
}
