import "server-only";
import { importPKCS8, SignJWT } from "jose";

type AppleCredentials = { clientId: string; teamId: string; keyId: string; privateKey: string };

/** 고정 JWT를 환경 변수에 보관하지 않고, 서버 인스턴스 초기화 때 유효한 JWT를 만든다. */
export async function generateAppleClientSecret(credentials: AppleCredentials, now = Math.floor(Date.now() / 1000)) {
  const key = await importPKCS8(credentials.privateKey.replace(/\\n/g, "\n"), "ES256");
  return new SignJWT({})
    .setProtectedHeader({ alg: "ES256", kid: credentials.keyId })
    .setIssuer(credentials.teamId)
    .setSubject(credentials.clientId)
    .setAudience("https://appleid.apple.com")
    .setIssuedAt(now)
    // Apple 상한 15,777,000초보다 짧다. 개인키는 만료되는 JWT와 별도로 서버에만 저장한다.
    .setExpirationTime(now + 180 * 24 * 60 * 60)
    .sign(key);
}
