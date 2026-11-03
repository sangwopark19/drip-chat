import { createHash } from "node:crypto";

/** 탈퇴 이력 조회용 이메일 해시 (원문은 남기지 않는다) */
export function emailHash(email: string) {
  return createHash("sha256").update(email.trim().toLowerCase()).digest("hex");
}
