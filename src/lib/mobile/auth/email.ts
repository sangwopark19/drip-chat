import "server-only";
import { hashPassword, verifyPassword } from "better-auth/crypto";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db as sharedDb, getDb, inReview, type Database } from "@/db";
import { account, session, user } from "@/db/schema";
import { PASSWORD_MAX } from "@/components/me/limits";
import { NICKNAME_MAX } from "@/lib/config";
import { rateLimit } from "@/lib/rate-limit";
import { mailEnabled } from "@/lib/mail";
import { isReviewAccount } from "@/lib/store/review";
import { isReviewEmail } from "./review-domain";
import { resetSink } from "./mail";
import { digest, upgradeGuest, type Principal } from "./session";

const email = z.string().trim().toLowerCase().max(254).pipe(z.email());
export const password = z.string().min(8).max(PASSWORD_MAX);
export const requiredConsents = z.strictObject({
  age: z.literal(true),
  terms: z.literal(true),
  privacy: z.literal(true),
});
export const emailCommand = z.discriminatedUnion("mode", [
  z.strictObject({ mode: z.literal("login"), email, password }),
  z.strictObject({
    mode: z.literal("signup"),
    email,
    password,
    name: z.string().trim().min(1).max(NICKNAME_MAX),
    consents: requiredConsents,
  }),
  z.strictObject({ mode: z.literal("reset"), email }),
]);

export async function checkCredential(db: Database, target: { email: string } | { userId: string }, password: string) {
  const [row] = await db
    .select({ id: user.id, hash: account.password })
    .from(user)
    .innerJoin(
      account,
      and(eq(account.userId, user.id), eq(account.providerId, "credential"), eq(account.accountId, user.id)),
    )
    .where("email" in target ? eq(user.email, target.email) : eq(user.id, target.userId));
  if (!row?.hash) {
    await hashPassword(password);
    return null;
  }
  return (await verifyPassword({ hash: row.hash, password })) ? row : null;
}

export async function emailAuth(db: Database, p: Principal, input: z.infer<typeof emailCommand>) {
  if (p.scope !== "guest" || p.channel !== "native") return null;
  if (isReviewEmail(input.email)) {
    if (!inReview() || p.realm !== "prod" || input.mode !== "login" || db !== getDb()) return null;
  } else if (inReview()) return null;
  if (
    !(await rateLimit("mobile:auth:" + p.install, 20, 60, 1, db)) ||
    !(await rateLimit("mobile:email:" + digest(input.email), 10, 300, 1, db))
  )
    return "limited";

  if (input.mode === "login") {
    const matched = await checkCredential(db, { email: input.email }, input.password);
    if (!matched || (inReview() && !isReviewAccount(matched.id))) return null;
    return db.transaction(async (tx) => {
      await tx.select({ id: user.id }).from(user).where(eq(user.id, matched.id)).for("update");
      // 암호 검증 중 다른 요청에서 비밀번호가 바뀌었는지 재확인한다.
      const [valid] = await tx
        .select({ id: account.id })
        .from(account)
        .where(
          and(
            eq(account.userId, matched.id),
            eq(account.providerId, "credential"),
            eq(account.accountId, matched.id),
            eq(account.password, matched.hash!),
          ),
        );
      return valid ? upgradeGuest(tx, p, matched.id) : null;
    });
  }

  // 신규 가입은 웹과 같은 DB 및 Better Auth 훅을 거친다. Next cookies()에 쓰지 않는 라우터 사용.
  if (db !== sharedDb && db !== getDb()) return null;
  const { auth } = await import("@/lib/auth");
  const origin = process.env.BETTER_AUTH_URL ?? "http://localhost:3817";
  const reset = input.mode === "reset";
  const run = () =>
    auth.handler(
      new Request(new URL(reset ? "/api/auth/request-password-reset" : "/api/auth/sign-up/email", origin), {
        method: "POST",
        headers: { "content-type": "application/json", origin },
        body: JSON.stringify(
          reset
            ? { email: input.email, redirectTo: "/reset-password" }
            : { email: input.email, password: input.password, name: input.name },
        ),
      }),
    );
  const live = p.realm === "prod" && process.env.MOBILE_AUTH_ENABLED === "true";
  if (reset && live && (!mailEnabled() || !process.env.MAIL_FROM)) return null;
  const response = reset && !live ? await resetSink.run(resetSink.getStore() ?? (() => undefined), run) : await run();
  // 메일 발송 실패도 등록 여부를 드러내지 않는다. 운영 경보에는 응답 코드만 남긴다.
  if (reset) {
    if (!response.ok) console.error("[oauth] 재설정 메일 처리 실패", response.status);
    return "accepted";
  }
  if (!response.ok) return null;
  const result = z.object({ token: z.string(), user: z.object({ id: z.string() }) }).safeParse(await response.json());
  if (!result.success) return null;
  const { token, user: registered } = result.data;
  const [discarded] = await db
    .delete(session)
    .where(and(eq(session.token, token), eq(session.userId, registered.id)))
    .returning({ id: session.id });
  return discarded ? db.transaction((tx) => upgradeGuest(tx, p, registered.id)) : null;
}
