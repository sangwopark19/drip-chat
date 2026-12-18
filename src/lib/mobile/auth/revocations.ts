import "server-only";
import { createHmac, randomUUID } from "node:crypto";
import { symmetricDecrypt, symmetricEncrypt } from "better-auth/crypto";
import { and, eq, gt, inArray, isNotNull, lte, sql } from "drizzle-orm";
import { z } from "zod";
import { db, inReview } from "@/db";
import { account, user, mobileEnvironment, oauthRevocations as jobs } from "@/db/schema";
import { generateAppleClientSecret } from "@/lib/apple-client-secret";
import type { Executor } from "@/lib/points";
import { isSocialProvider, SOCIAL_PROVIDERS } from "@/lib/social-auth-shared";
import { deploymentConfig, internalConfig } from "../environment";

type Job = typeof jobs.$inferSelect;
const payload = z.strictObject({
  provider: z.enum(SOCIAL_PROVIDERS),
  token: z.string().min(1),
  refresh: z.boolean(),
});
function secret(id: string) {
  const key = process.env.BETTER_AUTH_SECRET;
  if (!key || key.length < 32) throw Error("revocation configuration");
  return createHmac("sha256", key)
    .update("areun-revoke/v1/" + id)
    .digest("base64url");
}

// 탈퇴 신청과 함께 등록한다. 철회나 최종 삭제로 계정 상태가 바뀌면 대기 작업을 지운다.
export async function queueRevocations(
  tx: Executor,
  userId: string,
  now: Date,
  env: Record<string, string | undefined> = process.env,
) {
  // 모바일 작업이 비활성인 동안 웹 탈퇴는 그대로 진행하고 공급자 토큰을 복사하지 않는다.
  if (!env.MOBILE_CONFIG || env.MOBILE_AUTH_ENABLED !== "true" || inReview()) return;
  let config;
  try {
    config = deploymentConfig(env, "m.areun.ai");
  } catch {
    console.error("[oauth] 철회 작업 등록 생략 · 모바일 운영 설정 확인 필요");
    return;
  }
  if (config.realm !== "prod") return;
  const [marker] = await tx.select().from(mobileEnvironment).for("share");
  if (marker?.realm !== config.realm || marker.dbId !== config.dbId) {
    console.error("[oauth] 철회 작업 등록 생략 · DB 표식 확인 필요");
    return;
  }
  const accounts = await tx
    .select({ provider: account.providerId, access: account.accessToken, refresh: account.refreshToken })
    .from(account)
    .where(and(eq(account.userId, userId), inArray(account.providerId, [...SOCIAL_PROVIDERS])))
    .for("update");
  for (const row of accounts) {
    const token = row.refresh || row.access;
    if (!token || !isSocialProvider(row.provider)) {
      console.error("[oauth] 철회 자격 누락");
      continue;
    }
    const id = randomUUID();
    const sealed = await symmetricEncrypt({
      key: secret(id),
      data: JSON.stringify({
        token,
        refresh: !!row.refresh,
        provider: row.provider,
      }),
    });
    await tx.insert(jobs).values({
      id,
      userId,
      provider: row.provider,
      sealed,
      dueAt: now,
      expiresAt: new Date(now.getTime() + 86_400_000),
    });
  }
}

function post(url: string, body: Record<string, string>, bearer?: string) {
  return fetch(url, {
    method: "POST",
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(5000),
    headers: {
      ...(bearer ? { authorization: "Bearer " + bearer } : {}),
      "content-type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams(body),
  });
}

export async function revokeGrant(job: Job) {
  const { token, provider, refresh } = payload.parse(
    JSON.parse(await symmetricDecrypt({ key: secret(job.id), data: job.sealed })),
  );
  if (provider !== job.provider) throw Error("provider");
  if (provider === "apple") {
    const clientId = process.env.APPLE_CLIENT_ID;
    const teamId = process.env.APPLE_TEAM_ID;
    const keyId = process.env.APPLE_KEY_ID;
    const privateKey = process.env.APPLE_PRIVATE_KEY;
    if (!clientId || !teamId || !keyId || !privateKey) return false;
    const clientSecret = await generateAppleClientSecret({ clientId, teamId, keyId, privateKey });
    return (
      await post("https://appleid.apple.com/auth/revoke", {
        client_id: clientId,
        client_secret: clientSecret,
        token,
        token_type_hint: refresh ? "refresh_token" : "access_token",
      })
    ).ok;
  }
  if (provider === "google") {
    const reply = await post("https://oauth2.googleapis.com/revoke", { token });
    return reply.ok || (reply.status === 400 && (await reply.json()).error === "invalid_token");
  }
  let access = token;
  if (refresh) {
    const client = process.env.KAKAO_CLIENT_ID;
    const secret = process.env.KAKAO_CLIENT_SECRET;
    if (!client || !secret) return false;
    const result = await post("https://kauth.kakao.com/oauth/token", {
      grant_type: "refresh_token",
      client_id: client,
      client_secret: secret,
      refresh_token: token,
    });
    if (!result.ok) return false;
    access = z.object({ access_token: z.string().min(1) }).parse(await result.json()).access_token;
  }
  return (await post("https://kapi.kakao.com/v1/user/unlink", {}, access)).ok;
}

export async function claimRevocations(now: Date) {
  const lost = await db.delete(jobs).where(lte(jobs.expiresAt, now)).returning({ id: jobs.id });
  if (lost.length) console.error("[oauth] 철회 재시도 만료", lost.length);
  return db.transaction(async (tx) => {
    const due = await tx
      .select({ id: jobs.id })
      .from(jobs)
      .where(and(lte(jobs.dueAt, now), gt(jobs.expiresAt, now)))
      .orderBy(jobs.dueAt)
      .limit(10)
      .for("update", { skipLocked: true });
    if (!due.length) return [];
    return tx
      .update(jobs)
      .set({
        attempts: sql`${jobs.attempts} + 1`,
        dueAt: sql`${now.toISOString()}::timestamptz + interval '5 minutes' * least(12, power(2, ${jobs.attempts}))`,
      })
      .where(
        inArray(
          jobs.id,
          due.map((row) => row.id),
        ),
      )
      .returning();
  });
}

export async function sweepRevocations() {
  if (process.env.NODE_ENV !== "production" || (await internalConfig()).realm !== "prod")
    return { attempted: 0, completed: 0 };
  const list = await claimRevocations(new Date());
  const results = await Promise.all(
    list.map(async (job) => {
      // 외부 응답, 요청 본문, 계정 식별자와 토큰은 실패 기록에 포함하지 않는다.
      const [pending] = await db
        .select({ id: jobs.id })
        .from(jobs)
        .innerJoin(user, eq(user.id, jobs.userId))
        .where(
          and(
            eq(jobs.id, job.id),
            eq(jobs.attempts, job.attempts),
            isNotNull(user.deletionRequestedAt),
            gt(jobs.expiresAt, new Date()),
          ),
        );
      if (!pending) return true;
      if (!(await revokeGrant(job).catch(() => false))) return false;
      await db.delete(jobs).where(eq(jobs.id, job.id));
      return true;
    }),
  );
  const failed = results.filter((ok) => !ok).length;
  if (failed) console.error("[oauth] 공급자 철회 재시도 대기", failed);
  return { attempted: results.length, completed: results.length - failed };
}
