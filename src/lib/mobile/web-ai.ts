import "server-only";
import { eq } from "drizzle-orm";
import { reviewKey } from "./ai-transport";
import { db, inReview } from "@/db";
import { chatRooms, user } from "@/db/schema";
import { aiPolicy, liveConsent, type AiTopic } from "./ai-policy";
import { hasConsent } from "./auth/consent";
import { serverConfig } from "./environment";

export async function liveAiAvailable() {
  if (!liveConsent() || !aiPolicy()) return false;
  if (inReview()) return !!reviewKey();
  if (process.env.MOBILE_AI_ENABLED !== "true") return false;
  try {
    const config = await serverConfig("m.areun.ai");
    return config.realm === "prod" && config.aiPool === "live";
  } catch {
    return false;
  }
}

export type AiScope = { userId?: string | null; roomId?: string | null };
export type SendGuard = () => Promise<void>;

// 앱에서 시작한 공급자 요청의 매 시도 직전 실행한다. 웹 요청에는 쓰지 않는다. 사용자가 보낸 데이터에 회원 식별자를 합치지 않는다.
export function appAiGuard(scope: AiScope, topic: AiTopic, model: string): SendGuard | undefined {
  if (!liveConsent()) return;
  return async () => {
    const policy = aiPolicy();
    if (!(await liveAiAvailable()) || !policy || !Object.hasOwn(policy.recipients[topic], model)) throw Error("policy");
    let owner = scope.userId;
    if (scope.roomId) {
      const [room] = await db.select({ uid: chatRooms.userId }).from(chatRooms).where(eq(chatRooms.id, scope.roomId));
      if (!room || (owner && owner !== room.uid)) throw Error("restricted");
      owner = room.uid;
    }
    if (!owner) throw Error("restricted");
    const [account] = await db
      .select({ pending: user.deletionRequestedAt, suspended: user.suspendedUntil })
      .from(user)
      .where(eq(user.id, owner));
    if (!account || account.pending || (account.suspended && account.suspended > new Date())) throw Error("restricted");
    if (topic === "image" && scope.roomId && !(await hasConsent(db, owner, "chat_memory"))) throw Error("restricted");
    if (!(await hasConsent(db, owner, topic))) throw Error("restricted");
  };
}
