import "server-only";
import { sql } from "drizzle-orm";
import { user } from "@/db/schema";

/*
 * 성인 인증 만료를 SQL에서 계산할 때 쓴다. JS의 adultVerificationExpiresAt(lib/identity/policy.ts)과 같은 값이 되도록
 * 세션 시간대와 관계없이 UTC로 1년을 더한다(그날이 없으면 그달 말일).
 */

/** 성인 인증이 끝나는 시각(timestamptz) */
export const adultExpiresAtSql = sql`((${user.adultVerifiedAt} at time zone 'UTC') + interval '1 year') at time zone 'UTC'`;

/** 지금 성인 인증이 유효한지 */
export const adultValidSql = sql`${adultExpiresAtSql} > now()`;

/** creatorAccess와 같은 본인확인 기준. 제작 유예는 정산 자격을 주지 않는다. */
export const identityVerifiedSql = sql<boolean>`(${user.creatorVerifiedAt} is not null or ${user.adultVerifiedAt} is not null)`;
