import "server-only";
import type { z } from "zod";
import { db } from "@/db";
import { adminActions } from "@/db/schema";
import type { Executor } from "@/lib/points";
import { getCurrentUser } from "@/lib/session";

/*
 * 관리자 서버 액션 공통 도우미. 액션마다 권한을 다시 확인한다 (페이지 가드만 믿지 않는다).
 */

export const NOT_ADMIN = "관리자만 사용할 수 있어요";

export async function currentAdmin() {
  const current = await getCurrentUser();
  return current?.role === "admin" ? current : null;
}

export function firstIssue(error: z.ZodError) {
  return error.issues[0]?.message ?? "잘못된 입력입니다";
}

/** KST "YYYY-MM-DD HH:mm" */
export function kstStamp(date = new Date()) {
  return new Date(date.getTime() + 9 * 3_600_000).toISOString().slice(0, 16).replace("T", " ");
}

/** 관리자 조치를 내부 기록(admin_actions)에 남긴다. 사용자에게는 보이지 않는다. executor에 트랜잭션을 넘기면 조치와 함께 저장된다. */
export async function logAdminAction(
  admin: { id: string },
  targetType: string,
  targetId: string,
  action: string,
  note = "",
  executor: Executor = db,
) {
  await executor
    .insert(adminActions)
    .values({ adminId: admin.id, targetType, targetId, action: action.slice(0, 200), note: note.slice(0, 500) });
}

export const DAY_MS = 86_400_000;
