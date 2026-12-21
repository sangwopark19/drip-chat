import "server-only";
import { jwtVerify, SignJWT } from "jose";
import { z } from "zod";
import { auth } from "@/lib/auth";

const intent = z.object({ characterId: z.uuid(), scenarioIndex: z.number().int().nonnegative(), scenarioId: z.string().max(200), inviteWork: z.uuid().optional() });
type ChatStart = z.infer<typeof intent>;
const audience = "areun-chat-start";

async function signingKey() {
  return new TextEncoder().encode((await auth.$context).secret);
}

/** 로그인 제공자가 운영 기본 도메인으로 돌려보내도 작품과 선택한 장면을 복원한다. */
export async function chatReturnPath(input: ChatStart) {
  const ticket = await new SignJWT(intent.parse(input)).setProtectedHeader({ alg: "HS256" })
    .setAudience(audience).setIssuedAt().setExpirationTime("1h").sign(await signingKey());
  return `/chat/start?ticket=${ticket}`;
}

export async function readChatStart(ticket: unknown): Promise<ChatStart | null> {
  if (typeof ticket !== "string" || ticket.length > 2000) return null;
  const key = await signingKey();
  try {
    const { payload } = await jwtVerify(ticket, key, { algorithms: ["HS256"], audience });
    return intent.parse(payload);
  } catch {
    return null;
  }
}
