import "server-only";
import { randomBytes } from "node:crypto";
import { and, eq, isNull, lt, ne, sql } from "drizzle-orm";
import { safeNext } from "@/components/auth/safe-next";
import { db } from "@/db";
import { identityVerifications, user } from "@/db/schema";
import { adultDestination } from "@/lib/adult-entry";
import { formatDate } from "@/lib/format";
import { notify } from "@/lib/notifications";
import { kstDay, shiftDay } from "@/lib/points";
import { identityHashOf } from "./hash";
import {
  adultVerificationExpiresAt,
  canStartAdultVerification,
  decideVerificationOutcome,
  EXPIRY_REMINDER_DAYS,
  IDENTITY_REQUEST_TTL_MS,
  type IdentityPurpose,
  type VerifyResult,
} from "./policy";
import { activeIdentityProvider, siteOrigin } from "./providers";
import { adultExpiresAtSql } from "./sql";
import { IdentityProviderError, type ProviderForm, type ProviderResult } from "./types";

/** 업체가 결과를 돌려보내는 경로: /api/identity/callback/<업체>/<요청 번호> */
export const IDENTITY_CALLBACK_PATH = "/api/identity/callback";
export const IDENTITY_DEFAULT_RETURN = "/settings/safety";

/** 실패·만료 요청을 남겨 두는 기간 */
const FAILED_REQUEST_KEEP_DAYS = 30;

/** 업체에 넘길 요청 번호: 소문자 16진수 30자(NICE request_no는 20~50바이트) */
const newRequestId = () => randomBytes(15).toString("hex");
const REQUEST_ID = /^[0-9a-f]{30}$/;

export type StartResult = { ok: true; form: ProviderForm } | { ok: false; error: string };

/** 본인확인 요청을 만들고 업체 창을 열 폼을 돌려준다 */
export async function startIdentityVerification(
  current: { id: string; adultVerifiedAt: Date | null; identityVerified: boolean },
  purpose: IdentityPurpose,
  returnTo: string,
): Promise<StartResult> {
  const provider = activeIdentityProvider();
  if (!provider) return { ok: false, error: "휴대폰 본인확인을 준비하고 있어요. 조금만 기다려 주세요" };
  if (purpose === "creator" && current.identityVerified) {
    return { ok: false, error: "이미 본인인증을 마쳤어요. 화면을 새로고침해 주세요" };
  }
  if (purpose === "adult" && !canStartAdultVerification(current.adultVerifiedAt)) {
    return { ok: false, error: "이미 성인 인증을 마쳤어요. 만료 30일 전부터 다시 인증할 수 있어요" };
  }

  const id = newRequestId();
  const back = safeNext(returnTo);
  await db.insert(identityVerifications).values({
    id,
    userId: current.id,
    provider: provider.id,
    purpose: purpose === "creator" ? "creator" : current.adultVerifiedAt ? "reverify" : "adult",
    returnTo: back === "/" ? (purpose === "creator" ? "/character/new" : IDENTITY_DEFAULT_RETURN) : back,
  });
  try {
    // 결과 주소에 요청 번호를 넣는다: 업체는 결과 쿼리(web_transaction_id 등)만 붙여 돌려보낸다.
    const returnUrl = `${await siteOrigin()}${IDENTITY_CALLBACK_PATH}/${provider.id}/${id}`;
    const started = await provider.start({ requestId: id, returnUrl });
    await db
      .update(identityVerifications)
      .set({ providerTxId: started.providerTxId, secret: started.secret })
      .where(eq(identityVerifications.id, id));
    return { ok: true, form: started.form };
  } catch (err) {
    console.error("[identity] 본인확인 시작 실패", err);
    await db.update(identityVerifications).set({ status: "failed", completedAt: new Date() }).where(eq(identityVerifications.id, id));
    return { ok: false, error: "본인확인 창을 열지 못했어요. 잠시 후 다시 시도해 주세요" };
  }
}

/**
 * 이번 인증으로 성인작 보기도 켤지. 성인 인증 화면에서 처음 인증했거나, 성인 작품을 보려고 다시 인증한 경우에만 켠다.
 * 결제하려고 한 인증과 유효 기간만 늘리는 재인증은 회원이 정해 둔 설정을 바꾸지 않는다.
 */
function opensAdult(request: { purpose: string; returnTo: string }) {
  const from = new URL(request.returnTo, "https://areun.invalid");
  return from.pathname === IDENTITY_DEFAULT_RETURN && (request.purpose === "adult" || adultDestination(from.searchParams.get("next")) !== null);
}

export type CompleteResult = { result: VerifyResult | "login"; returnTo: string };

/**
 * 업체 결과 콜백을 처리한다. 결과는 브라우저가 아니라 업체 응답(서버 간 조회·무결성 검사)으로만 믿고,
 * 요청을 만든 계정의 로그인 상태에서만 반영한다. 같은 요청은 한 번만 처리한다.
 */
export async function completeIdentityVerification(
  providerId: string,
  requestId: string,
  params: URLSearchParams,
  sessionUserId: string | null,
): Promise<CompleteResult> {
  const provider = activeIdentityProvider();
  if (!provider || provider.id !== providerId || !REQUEST_ID.test(requestId)) return { result: "failed", returnTo: IDENTITY_DEFAULT_RETURN };

  const [request] = await db
    .select()
    .from(identityVerifications)
    .where(and(eq(identityVerifications.id, requestId), eq(identityVerifications.provider, provider.id)))
    .limit(1);
  // 앱 전용 요청과 알 수 없는 목적을 웹 성인 인증으로 해석하지 않는다.
  if (!request || !["creator", "adult", "reverify"].includes(request.purpose)) {
    return { result: "failed", returnTo: IDENTITY_DEFAULT_RETURN };
  }
  if (request.status !== "requested") return { result: "failed", returnTo: request.returnTo };
  // 로그인이 풀렸으면 아직 반영하지 않는다. 콜백 라우트가 로그인 뒤 이 주소로 다시 오게 한다(요청은 10분 동안 유효).
  if (!sessionUserId) return { result: "login", returnTo: request.returnTo };
  if (sessionUserId !== request.userId) return { result: "failed", returnTo: IDENTITY_DEFAULT_RETURN };

  const finish = (status: string) =>
    db
      .update(identityVerifications)
      .set({ status, completedAt: new Date(), secret: null })
      .where(and(eq(identityVerifications.id, request.id), eq(identityVerifications.status, "requested")));

  if (Date.now() - request.createdAt.getTime() > IDENTITY_REQUEST_TTL_MS) {
    await finish("expired");
    return { result: "expired", returnTo: request.returnTo };
  }

  let outcome: ProviderResult;
  try {
    outcome = await provider.complete({ requestId: request.id, params, secret: request.secret });
  } catch (err) {
    if (err instanceof IdentityProviderError && err.code === "cancelled") {
      await finish("cancelled");
      return { result: "cancelled", returnTo: request.returnTo };
    }
    console.error("[identity] 본인확인 결과 처리 실패", err);
    await finish("failed");
    return { result: "failed", returnTo: request.returnTo };
  }

  const identityHash = identityHashOf(provider.id, outcome.di);
  // 인증 목적은 시작할 때 저장한 요청 행에서만 읽는다. 제작자 본인인증은 성인 권한을 바꾸지 않는다.
  const purpose = request.purpose === "creator" ? "creator" : "adult";
  const showAdult = purpose === "adult" && opensAdult(request);
  let result: VerifyResult;
  try {
    result = await db.transaction(async (tx) => {
      const [locked] = await tx
        .select({ status: identityVerifications.status })
        .from(identityVerifications)
        .where(eq(identityVerifications.id, request.id))
        .for("update");
      if (locked?.status !== "requested") return "failed";
      const [account] = await tx
        .select({ identityHash: user.identityHash, identityProvider: user.identityProvider })
        .from(user)
        .where(eq(user.id, request.userId))
        .for("update");
      if (!account) return "failed";
      const [other] = await tx
        .select({ id: user.id })
        .from(user)
        .where(and(eq(user.identityHash, identityHash), ne(user.id, request.userId)))
        .limit(1);
      const decided = decideVerificationOutcome({
        purpose,
        birthDate: outcome.birthDate,
        today: kstDay(),
        identityHash,
        provider: provider.id,
        account,
        takenByOther: Boolean(other),
      });
      if (decided === "verified") {
        await tx
          .update(user)
          .set({
            ...(purpose === "creator" ? { creatorVerifiedAt: new Date() } : { adultVerifiedAt: new Date() }),
            ...(showAdult && { showAdult }),
            identityHash,
            identityProvider: provider.id,
          })
          .where(eq(user.id, request.userId));
      }
      await tx
        .update(identityVerifications)
        .set({ status: decided, completedAt: new Date(), secret: null })
        .where(eq(identityVerifications.id, request.id));
      return decided;
    });
  } catch (err) {
    // 같은 명의로 두 계정이 동시에 인증하면 고유 제약이 막는다.
    if (isUniqueViolation(err)) {
      await finish("duplicate");
      return { result: "duplicate", returnTo: request.returnTo };
    }
    throw err;
  }

  if (result === "verified" && purpose === "adult") {
    await notify(request.userId, {
      type: "system",
      title: "성인 인증을 마쳤어요",
      body: `휴대폰 본인확인으로 성인 인증을 마쳤어요. ${formatDate(adultVerificationExpiresAt(new Date()))}까지 유효해요.${showAdult ? " 성인작 보기도 켰어요. 세이프티 필터에서 언제든 끌 수 있어요." : ""}`,
      // 결제하려고 인증했으면 상점으로 보낸다. 성인 콘텐츠를 숨기는 중에는 세이프티 필터 화면이 열리지 않는다.
      href: request.returnTo.startsWith("/store") ? request.returnTo : IDENTITY_DEFAULT_RETURN,
    });
  }
  return { result, returnTo: request.returnTo };
}

function isUniqueViolation(err: unknown) {
  const codeOf = (e: unknown) => (e && typeof e === "object" && "code" in e ? String((e as { code: unknown }).code) : "");
  return codeOf(err) === "23505" || codeOf((err as { cause?: unknown } | null)?.cause) === "23505";
}

/** 만료 30일·7일 전 알림 (매일 cron, 탈퇴 대기 중인 계정은 빼고). 보낸 수를 돌려준다 */
export async function remindAdultVerificationExpiry(today = kstDay()) {
  let sent = 0;
  for (const days of EXPIRY_REMINDER_DAYS) {
    const target = shiftDay(today, days);
    const rows = await db
      .select({ id: user.id })
      .from(user)
      .where(and(isNull(user.deletionRequestedAt), sql`(${adultExpiresAtSql} at time zone 'Asia/Seoul')::date = ${target}::date`));
    for (const row of rows) {
      await notify(row.id, {
        type: "system",
        title: `성인 인증이 ${days}일 뒤에 끝나요`,
        body: `휴대폰 본인확인은 1년마다 다시 해야 해요. 세이프티 필터에서 다시 인증해 주세요.`,
        href: IDENTITY_DEFAULT_RETURN,
      });
      sent++;
    }
  }
  return sent;
}

/** 시간이 지난 요청의 키를 지우고, 오래된 실패·만료 요청을 정리한다 (매일 cron) */
export async function pruneIdentityVerifications() {
  await db
    .update(identityVerifications)
    .set({ status: "expired", completedAt: new Date(), secret: null })
    .where(
      and(eq(identityVerifications.status, "requested"), lt(identityVerifications.createdAt, new Date(Date.now() - IDENTITY_REQUEST_TTL_MS))),
    );
  await db
    .delete(identityVerifications)
    .where(
      and(
        ne(identityVerifications.status, "verified"),
        lt(identityVerifications.createdAt, new Date(Date.now() - FAILED_REQUEST_KEEP_DAYS * 86_400_000)),
      ),
    );
}
