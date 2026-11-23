import "server-only";
import { createHmac } from "node:crypto";

/**
 * DI(중복가입확인정보)를 서버 비밀값으로 해시한다. 원래 DI는 저장하지 않는다.
 * 비밀값을 바꾸면 기존 해시와 대조할 수 없으니 운영에서는 바꾸지 않는다.
 */
export function identityHashOf(provider: string, di: string) {
  return createHmac("sha256", identityHashSecret()).update(`${provider}:${di}`).digest("hex");
}

function identityHashSecret() {
  const secret = process.env.IDENTITY_HASH_SECRET;
  if (secret) return secret;
  if (process.env.NODE_ENV === "production") throw new Error("IDENTITY_HASH_SECRET 환경 변수가 없어요");
  return "dev-only-identity-hash-secret";
}
