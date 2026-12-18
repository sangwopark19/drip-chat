import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { inReview } from "@/db";

// 비밀 자체는 DB에 저장하지 않는다. 서버 태그는 라우팅 용도이며 인증은 선택된 DB의 세션으로 따로 한다.
function mac(nonce: Buffer) {
  const key = process.env.BETTER_AUTH_SECRET;
  if (!key || key.length < 32) throw Error("review_config");
  return createHmac("sha256", key).update("areun/review/v1/").update(nonce).digest().subarray(0, 16);
}
export function sessionProof(bytes: Buffer) {
  if (!inReview()) return bytes.toString("base64url");
  const nonce = bytes.subarray(0, 16);
  return Buffer.concat([nonce, mac(nonce)]).toString("base64url");
}
export function reviewProof(value: unknown) {
  if (typeof value !== "string" || !/^[\w-]{43}$/.test(value)) return false;
  const raw = Buffer.from(value, "base64url");
  return raw.toString("base64url") === value && timingSafeEqual(mac(raw.subarray(0, 16)), raw.subarray(16));
}
export async function reviewRequest(request: Request, path: string) {
  const bearer = request.headers.get("authorization");
  if (bearer) return reviewProof(/^Bearer ([\w-]{43})$/.exec(bearer)?.[1]);
  if (request.method === "POST" && ["/views/redeem", "/auth/refresh", "/auth/revoke"].includes(path)) {
    const data = await request.clone().json();
    return reviewProof(data?.[path === "/views/redeem" ? "ticket" : path === "/auth/refresh" ? "refresh" : "revokeToken"]);
  }
  return reviewProof(/(?:^|;\s*)__Host-areun-view=([\w-]{43})(?:;|$)/.exec(request.headers.get("cookie") ?? "")?.[1]);
}
