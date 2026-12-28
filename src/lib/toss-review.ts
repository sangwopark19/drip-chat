import "server-only";
import { createHash } from "node:crypto";

// 토스에 제출한 계정의 SHA-256(회원 ID + ":" + 소문자 이메일). 재가입·별칭·관리자 권한으로는 일치하지 않는다.
// 운영 회원 정보나 비밀번호를 소스와 브라우저에 넣지 않는다.
const REVIEWER = "d7633cd893f6a8771efa525032eff1e4709fd696e4ccb48a437ed95050a12ac1";
export { TOSS_CHARGE_LIMIT } from "@/lib/pay-methods"; // 한국 시간 하루 충전 합계는 이 값 미만
/** adultVerifiedAt은 토스 결제에 필요한 성인 인증 시각이다. 넘기지 않으면 인증하지 않은 회원으로 본다. */
export type Buyer = { id: string; email: string; role: string; adultVerifiedAt?: Date | null };

export function tossReviewHash() {
  const local = process.env.NODE_ENV !== "production" && !process.env.VERCEL && process.env.TOSS_LOCAL_REVIEW_HASH;
  return local || REVIEWER;
}

export function isTossReviewer(buyer: Buyer | null) {
  if (!buyer) return false;
  return createHash("sha256").update(buyer.id + ":" + buyer.email.toLowerCase()).digest("hex") === tossReviewHash();
}

/** 일반결제 MID의 API 개별 연동 키만 사용한다. 위젯·라이브 키나 일부만 있는 설정은 닫는다. */
export function tossReviewConfig() {
  const clientKey = process.env.TOSS_TEST_CLIENT_KEY?.trim();
  const secretKey = tossSecret("toss_test");
  if (!clientKey || !/^test_ck_[A-Za-z0-9_-]+$/.test(clientKey) || !secretKey) return null;
  return { clientKey, secretKey };
}

/**
 * 일반 회원의 실결제에 쓰는 라이브 키 한 벌(API 개별 연동 키). 하나라도 없거나 테스트·위젯 키가 섞이면 새 결제를 열지 않는다.
 * 키가 있다고 바로 열리지는 않는다. 어떤 수단을 누구에게 열지는 관리자 설정이 정한다(lib/pay-routing.ts).
 */
export function tossLiveConfig() {
  const clientKey = process.env.TOSS_CLIENT_KEY?.trim();
  const secretKey = tossSecret("toss");
  if (!clientKey || !/^live_ck_[A-Za-z0-9_-]+$/.test(clientKey) || !secretKey) return null;
  return { clientKey, secretKey };
}

/** 관리자 화면에 보여 줄 라이브 키 상태. 빌드에 키가 안 들어간 것과 위젯 키처럼 종류가 다른 것은 고치는 방법이 달라 나눈다. */
export function tossLiveState(): "ready" | "missing" | "invalid" {
  if (tossLiveConfig()) return "ready";
  return process.env.TOSS_CLIENT_KEY?.trim() && process.env.TOSS_SECRET_KEY?.trim() ? "invalid" : "missing";
}

/** 주문 생성 당시의 환경을 따른다. 테스트 주문에 실키를 쓰거나 그 반대로 쓰지 않는다. */
export function tossSecret(provider: string) {
  // 새 결제창을 닫아도 승인 조회와 환불에는 원래 시크릿만 있으면 된다.
  if (provider === "toss_test") {
    const key = process.env.TOSS_TEST_SECRET_KEY?.trim();
    return key && /^test_sk_[A-Za-z0-9_-]+$/.test(key) ? key : undefined;
  }
  const live = process.env.TOSS_SECRET_KEY?.trim();
  return provider === "toss" && live && /^live_sk_[A-Za-z0-9_-]+$/.test(live) ? live : undefined;
}

export const isTossOrder = (provider: string) => provider === "toss" || provider === "toss_test";
