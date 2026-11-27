import "server-only";
import { headers } from "next/headers";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { cache } from "react";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { user } from "@/db/schema";
import type { AdultContentLevel } from "@/lib/adult-content";
import { auth } from "@/lib/auth";
import { emailVerificationRequired } from "@/lib/mail";
import { verificationPath } from "@/components/auth/safe-next";
import { adultVerificationExpiresAt, isAdultVerificationValid } from "@/lib/identity/policy";
import { getAdultContentLevel, isAdultContentVisible } from "@/lib/settings";
import { withdrawalDeadline } from "@/lib/withdrawal";

export type CurrentUser = {
  id: string;
  name: string;
  email: string;
  image: string | null;
  role: string;
  bio: string;
  points: number;
  /** 지금 성인으로 볼 수 있는지: 휴대폰 본인확인 후 1년 안 (lib/identity/policy.ts) */
  adultVerified: boolean;
  /** 마지막 성인 인증(휴대폰 본인확인) 시각. 만료됐어도 남아 있다 */
  adultVerifiedAt: Date | null;
  /** 성인 인증이 끝나는 시각 */
  adultVerifiedUntil: Date | null;
  showAdult: boolean;
  /**
   * 사이트 설정 '성인 콘텐츠 노출'(관리자). 사용자 값이 아니라 요청 시점의 사이트 값이다. false면 성인 인증·성인작 보기와
   * 관계없이 성인 콘텐츠를 볼 수 없고(canSeeAdult) 성인 관련 메뉴·등록을 숨긴다.
   */
  adultContentVisible: boolean;
  /** 추천 관계 장르 all | bl | hl */
  preferredPairing: string;
  stars: number;
  creatorGrade: string;
  /** 아른 클럽 등급 (lib/club-tiers.ts) */
  clubTier: string;
  representativeBadge: string | null;
  suspendedUntil: Date | null;
  lastNoticeReadAt: Date | null;
  emailVerified: boolean;
};

/** 요청마다 한 번만 세션과 회원 행을 읽는다 */
const getSessionRow = cache(async () => {
  // 세션·DB 조회는 항상 요청 시점에 실행한다 (Cache Components 프리렌더 제외).
  await connection();
  // 서버 컴포넌트에서는 쿠키를 쓸 수 없으므로 세션 연장은 하지 않고 읽기만 한다.
  // 연장은 브라우저의 SessionKeepAlive가 /api/auth/get-session(Route Handler)으로 한다.
  const session = await auth.api.getSession({ headers: await headers(), query: { disableRefresh: true } });
  if (!session) return null;
  const [row] = await db.select().from(user).where(eq(user.id, session.user.id));
  return row ?? null;
});

/**
 * 요청마다 한 번만 세션을 읽는다 (Data Access Layer).
 * 포인트처럼 자주 바뀌는 값은 세션 캐시가 아니라 DB에서 다시 읽는다.
 * 탈퇴 대기 중인 계정은 로그인하지 않은 것으로 본다(대기 화면은 getPendingWithdrawal).
 */
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const [row, adultContentVisible] = await Promise.all([getSessionRow(), isAdultContentVisible()]);
  if (!row || row.deletionRequestedAt || (emailVerificationRequired() && !row.emailVerified)) return null;
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    image: row.image,
    role: row.role,
    bio: row.bio,
    points: row.points,
    // 예전 관리자 승인(row.adultVerified)은 법정 확인 수단이 아니라 보지 않는다.
    adultVerified: isAdultVerificationValid(row.adultVerifiedAt),
    adultVerifiedAt: row.adultVerifiedAt,
    adultVerifiedUntil: row.adultVerifiedAt ? adultVerificationExpiresAt(row.adultVerifiedAt) : null,
    showAdult: row.showAdult,
    adultContentVisible,
    preferredPairing: row.preferredPairing,
    stars: row.stars,
    creatorGrade: row.creatorGrade,
    clubTier: row.clubTier,
    representativeBadge: row.representativeBadge,
    suspendedUntil: row.suspendedUntil,
    lastNoticeReadAt: row.lastNoticeReadAt,
    emailVerified: row.emailVerified,
  };
});

/** 기존 미인증 세션에서도 인증 화면과 로그아웃을 사용할 수 있다. */
export const getPendingEmailVerification = cache(async () => {
  if (!emailVerificationRequired()) return null;
  const row = await getSessionRow();
  return row && !row.deletionRequestedAt && !row.emailVerified ? { email: row.email } : null;
});

/** 탈퇴 대기 중인 계정으로 로그인했으면 그 계정 (대기 화면·캐릭터 내려받기 전용) */
export const getPendingWithdrawal = cache(async () => {
  const row = await getSessionRow();
  if (!row?.deletionRequestedAt) return null;
  return { id: row.id, name: row.name, email: row.email, requestedAt: row.deletionRequestedAt, deadline: withdrawalDeadline(row.deletionRequestedAt) };
});

export async function requireUser(callbackPath?: string) {
  const current = await getCurrentUser();
  if (!current && await getPendingEmailVerification()) redirect(verificationPath(callbackPath ?? "/"));
  if (!current) redirect(callbackPath ? `/login?next=${encodeURIComponent(callbackPath)}` : "/login");
  return current;
}

export async function requireAdmin() {
  const current = await requireUser();
  if (current.role !== "admin") redirect("/");
  return current;
}

/** 성인 콘텐츠 노출 여부: 사이트가 성인 콘텐츠를 노출 중 + 성인 인증(1년 안) + 사용자가 직접 켠 경우에만 */
export function canSeeAdult(current: CurrentUser | null) {
  return Boolean(current?.adultContentVisible && current.adultVerified && current.showAdult);
}

/** 성인 캐릭터·게시글을 새로 등록할 수 있는지: 성인 인증 계정 + 사이트가 성인 콘텐츠를 노출 중 */
export function canPublishAdult(current: CurrentUser) {
  return current.adultVerified && current.adultContentVisible;
}

/**
 * 성인 대화(성인 콘텐츠를 볼 수 있는 사용자 + 성인 캐릭터)의 수위. 관리자 설정 성인 콘텐츠 수위를 따르고,
 * 성인 대화가 아니면 null이다(전체 이용가 규칙).
 */
export async function adultContentLevelFor(current: CurrentUser | null, adultContent: boolean): Promise<AdultContentLevel | null> {
  return canSeeAdult(current) && adultContent ? getAdultContentLevel() : null;
}
