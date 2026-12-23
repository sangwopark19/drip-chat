import "server-only";
import { randomBytes } from "node:crypto";
import { cookies, headers } from "next/headers";
import { digest } from "@/lib/guest/store";
import type { FortuneViewer } from "./usage";

/** 비회원의 하루 횟수를 세는 쿠키. 무작위 값뿐이고 하루 뒤 사라진다. */
export const FORTUNE_COOKIE = "areun-fortune";

export async function fortuneViewer(userId: string | null, create: boolean): Promise<FortuneViewer | null> {
  if (userId) return { owner: digest(`fortune:member:${userId}`), member: true };
  const jar = await cookies();
  const cookie = jar.get(FORTUNE_COOKIE)?.value;
  if (cookie && /^[0-9a-f]{64}$/.test(cookie)) return { owner: digest(cookie), member: false };
  if (!create) return null;
  const value = randomBytes(32).toString("hex");
  jar.set(FORTUNE_COOKIE, value, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 86_400 });
  return { owner: digest(value), member: false };
}

/** 요청 수 제한에만 쓰는 접속 주소의 해시 */
export async function visitorIp() {
  const h = await headers();
  return digest(h.get("x-vercel-forwarded-for")?.split(",")[0]?.trim() || h.get("x-forwarded-for")?.split(",")[0]?.trim() || "local");
}
