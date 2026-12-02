import "server-only";
import { headers } from "next/headers";
import { mockProvider } from "./mock";
import { niceConfig, niceProvider } from "./nice";
import type { IdentityProvider } from "./types";

/**
 * 지금 쓰는 본인확인 업체. `IDENTITY_PROVIDER`가 없거나 설정이 모자라면 null이고, 화면은 '준비 중'으로 막는다.
 * - nice: NICE평가정보 본인확인 표준창(휴대폰, NICE_CLIENT_ID·NICE_CLIENT_SECRET 필요. 서버 IP를 NICE에 등록해야 한다)
 * - mock: 로컬 개발용 모의 본인확인(운영 빌드에서는 꺼진다)
 */
export function activeIdentityProvider(): IdentityProvider | null {
  const id = process.env.IDENTITY_PROVIDER?.trim();
  if (id === "nice") {
    // 해시 비밀값이 없으면 결과를 저장하지 못하므로(hash.ts), 유료 본인확인을 시작하기 전에 막는다.
    const hashReady = Boolean(process.env.IDENTITY_HASH_SECRET) || process.env.NODE_ENV !== "production";
    if (niceConfig() && hashReady) return niceProvider;
    console.warn("[identity] IDENTITY_PROVIDER=nice인데 NICE 설정이나 IDENTITY_HASH_SECRET이 없어 본인확인을 끈다");
    return null;
  }
  if (id === "mock") return process.env.NODE_ENV === "production" ? null : mockProvider;
  return null;
}

/** 업체가 결과를 돌려보낼 주소의 기준(운영은 BETTER_AUTH_URL) */
export async function siteOrigin() {
  const configured = process.env.BETTER_AUTH_URL?.trim();
  if (configured) return new URL(configured).origin;
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") || host.startsWith("127.0.0.1") ? "http" : "https");
  return `${proto}://${host}`;
}
