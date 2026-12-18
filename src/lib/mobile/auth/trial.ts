import "server-only";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { chatRooms, mobileEnvironment } from "@/db/schema";
import { localServerConfig, openMobile } from "../environment";
import { liveAiAvailable } from "../web-ai";
import { hasConsent } from "./consent";

export type TrialTopic = "chat_memory" | "image" | "voice";

// 웹과 앱이 같은 격리 DB를 쓸 때만 로컬 명세로 시험한다. 실제 공급자 동의로 추정하지 않는다.
export async function trialAvailable() {
  if (process.env.NODE_ENV === "production" || !process.env.MOBILE_CONFIG) return false;
  try {
    const config = localServerConfig(process.env, "127.0.0.1:3817");
    await openMobile(config, async () => (await db.select().from(mobileEnvironment))[0]);
    return true;
  } catch {
    return false;
  }
}

export async function trialConsent(userId: string, topic: TrialTopic) {
  return ((await trialAvailable()) || (await liveAiAvailable())) && (await hasConsent(db, userId, topic));
}

export async function trialMemoryConsent(roomId: string | null | undefined) {
  if (!roomId || (!(await trialAvailable()) && !(await liveAiAvailable()))) return false;
  const [owner] = await db.select({ id: chatRooms.userId }).from(chatRooms).where(eq(chatRooms.id, roomId));
  return !!owner && (await hasConsent(db, owner.id, "chat_memory"));
}

export function consentError() {
  return Response.json(
    { code: "CONSENT_REQUIRED", error: "설정의 계정 메뉴에서 AI 전송을 먼저 허용해 주세요." },
    { status: 403 },
  );
}
