import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { nextCookies } from "better-auth/next-js";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import * as schema from "@/db/schema";
import { companyEmail } from "@/components/legal/company";
import { checkBadges } from "@/lib/badges";
import { claimBetaCreatorCrowns } from "@/lib/beta-creator-crowns";
import { APP_NAME, NICKNAME_MAX, POINT_NAME, REJOIN_BLOCK_DAYS, SIGNUP_BONUS, SIGNUP_BONUS_DAYS } from "@/lib/config";
import { emailHash } from "@/lib/email-hash";
import { revokeMobileSessions } from "@/lib/mobile/auth/session";
import { isReviewEmail } from "@/lib/mobile/auth/review-domain";
import { resetSink } from "@/lib/mobile/auth/mail";
import { sendMail } from "@/lib/mail";
import { notify } from "@/lib/notifications";
import { grantPoints } from "@/lib/points";
import { getSetting } from "@/lib/settings";
import { authProviders, socialProviders } from "@/lib/social-auth";
import { cleanSignupRef, signupRefFromCookie } from "@/lib/signup-ref";
import { parseSignupConsents } from "@/lib/social-auth-shared";
import { getSocialSignupContext, socialSignup, validateSocialSignup } from "@/lib/social-signup";

/** 가입 축하 크라운은 메일 발송 설정과 관계없이 계정당 한 번 지급한다. */
async function grantSignupBonus(userId: string) {
  if (!(await getSetting("signupBonusEnabled"))) return false;
  return db.transaction(async (tx) => {
    await tx.select({ id: schema.user.id }).from(schema.user).where(eq(schema.user.id, userId)).for("update");
    const [given] = await tx
      .select({ id: schema.pointTransactions.id })
      .from(schema.pointTransactions)
      .where(and(eq(schema.pointTransactions.userId, userId), eq(schema.pointTransactions.type, "signup")))
      .limit(1);
    if (given) return false;
    await grantPoints(userId, SIGNUP_BONUS, "signup", "가입 축하 크라운", { expiresInDays: SIGNUP_BONUS_DAYS }, tx);
    return true;
  });
}

export const auth = betterAuth({
  appName: APP_NAME,
  database: drizzleAdapter(db, {
    provider: "pg",
    schema: {
      user: schema.user,
      session: schema.session,
      account: schema.account,
      verification: schema.verification,
      rateLimit: schema.authRateLimit,
    },
  }),
  // 로그인·가입 시도 제한을 DB에 저장해 서버리스 인스턴스끼리 공유한다 (기본값: 운영에서만 동작).
  rateLimit: { storage: "database", modelName: "rateLimit" },
  // Apple은 cross-site form_post로 돌아온다. 앱의 기존 trusted origins는 환경 변수에서 계속 읽는다.
  trustedOrigins: authProviders.apple ? ["https://appleid.apple.com"] : [],
  onAPIError: { errorURL: "/login" },
  hooks: {
    after: createAuthMiddleware(async (ctx) => {
      const revokeOthers = ctx.path === "/revoke-sessions" || ctx.path === "/revoke-other-sessions" ||
        (ctx.path === "/change-password" && ctx.body?.revokeOtherSessions === true);
      if (revokeOthers && ctx.context.session && !(ctx.context.returned instanceof APIError)) {
        await revokeMobileSessions(db, ctx.context.session.user.id);
      }
    }),
    // 프로필은 검증을 거치는 앱 서버 액션(설정 화면)으로만 바꾼다.
    before: createAuthMiddleware(async (ctx) => {
      if (typeof ctx.body?.email === "string" && isReviewEmail(ctx.body.email) &&
        ["/sign-up/email", "/request-password-reset"].includes(ctx.path)) {
        throw new APIError("FORBIDDEN", { message: "이 주소로는 가입하거나 비밀번호를 재설정할 수 없어요." });
      }
      // 카카오 로그인·연결 시 클라이언트가 콘솔 설정 외의 추가 동의를 요구하지 못하게 한다.
      if ((ctx.path === "/sign-in/social" || ctx.path === "/link-social") && ctx.body?.provider === "kakao" && ctx.body.scopes?.length) {
        throw new APIError("BAD_REQUEST", { message: "카카오 로그인에 추가 권한을 요청할 수 없어요." });
      }
      if (ctx.path === "/update-user") {
        throw new APIError("FORBIDDEN", { message: "프로필은 설정 화면에서 바꿔 주세요" });
      }
    }),
  },
  emailAndPassword: {
    enabled: true,
    minPasswordLength: 8,
    autoSignIn: true,
    revokeSessionsOnPasswordReset: true,
    onPasswordReset: async ({ user }) => { await revokeMobileSessions(db, user.id); },
    sendResetPassword: async ({ user, url, token }) => {
      const sink = resetSink.getStore();
      if (sink) return sink(token);
      await sendMail({
        to: user.email,
        subject: `[${APP_NAME}] 비밀번호 재설정 안내`,
        heading: "비밀번호를 다시 설정해 주세요",
        body: "아래 버튼을 눌러 새 비밀번호를 설정할 수 있어요. 링크는 1시간 동안만 유효해요.",
        actionLabel: "비밀번호 재설정",
        actionUrl: url,
      });
    },
  },
  emailVerification: {
    // 계정 설정이나 보상 수령에서 주소 소유를 확인한다. 첫 로그인은 메일에 의존하지 않는다.
    sendOnSignUp: false,
    autoSignInAfterVerification: true,
    afterEmailVerification: async (user) => {
      await claimBetaCreatorCrowns(user.id, user.email);
      if (await grantSignupBonus(user.id)) {
        await notify(user.id, {
          type: "reward",
          title: `가입 축하 ${SIGNUP_BONUS.toLocaleString()}${POINT_NAME}을 드렸어요`,
          body: `이메일 인증을 마쳤어요. 받은 ${POINT_NAME}은 ${SIGNUP_BONUS_DAYS}일 동안 쓸 수 있어요.`,
          href: "/store?tab=history",
        });
      }
    },
    sendVerificationEmail: async ({ user, url }) => {
      await sendMail({
        to: user.email,
        subject: `[${APP_NAME}] 이메일 인증`,
        heading: "이메일 주소를 인증해 주세요",
        body: "아래 버튼을 누르면 이메일 인증이 완료돼요. 링크는 1시간 동안만 유효해요.",
        actionLabel: "이메일 인증하기",
        actionUrl: url,
      });
    },
  },
  socialProviders,
  account: {
    accountLinking: { enabled: true, requireLocalEmailVerified: true, allowDifferentEmails: false },
  },
  user: {
    validateUserInfo: validateSocialSignup,
    additionalFields: {
      role: { type: "string", defaultValue: "user", input: false },
      bio: { type: "string", defaultValue: "", input: false },
      points: { type: "number", defaultValue: 0, input: false },
      adultVerified: { type: "boolean", defaultValue: false, input: false },
      showAdult: { type: "boolean", defaultValue: false, input: false },
      preferredPairing: { type: "string", defaultValue: "all", input: false },
      /** 가입 화면의 선택 동의 */
      marketingConsent: { type: "boolean", defaultValue: false, input: true },
      nightConsent: { type: "boolean", defaultValue: false, input: true },
      // 가입 훅에서 서버가 채운다 (사용자 입력 불가).
      termsAgreedAt: { type: "date", required: false, input: false },
      marketingConsentAt: { type: "date", required: false, input: false },
      signupRef: { type: "string", defaultValue: "", input: false },
    },
    // 탈퇴는 30일 대기를 거치는 앱 서버 액션(lib/actions/account.ts → lib/withdrawal.ts)으로만 한다.
    // Better Auth의 즉시 삭제(/delete-user)를 열면 대기·캐릭터 보존을 건너뛰므로 켜지 않는다.
    deleteUser: { enabled: false },
  },
  session: {
    expiresIn: 60 * 60 * 24 * 30,
    updateAge: 60 * 60 * 24,
  },
  databaseHooks: {
    session: {
      create: {
        // 이용 정지 기간에는 새로 로그인할 수 없다 (정지할 때 기존 세션은 관리자 액션이 지운다).
        before: async (session) => {
          const [row] = await db
            .select({ until: schema.user.suspendedUntil, reason: schema.user.suspendReason })
            .from(schema.user)
            .where(eq(schema.user.id, session.userId));
          if (row?.until && row.until > new Date()) {
            const until = new Intl.DateTimeFormat("ko-KR", { dateStyle: "long", timeStyle: "short", timeZone: "Asia/Seoul" }).format(row.until);
            throw new APIError("FORBIDDEN", {
              code: "ACCOUNT_SUSPENDED",
              // 이용약관 '이용 제한': 사유·기간과 함께 이의신청 방법을 알린다(정지된 계정은 로그인할 수 없어 알림을 못 본다).
              message: `이용이 정지된 계정이에요 (${until}까지)${row.reason ? ` · 사유: ${row.reason}` : ""}${companyEmail() ? ` · 이의신청: ${companyEmail()}` : ""}`,
            });
          }
        },
        after: async (session) => {
          // 인증 직후 지급이 중단됐거나 기존 소셜 계정의 주소가 인증된 경우 다음 로그인에서 복구한다.
          const [account] = await db.select({ email: schema.user.email, verified: schema.user.emailVerified })
            .from(schema.user).where(eq(schema.user.id, session.userId));
          if (account?.verified) await claimBetaCreatorCrowns(session.userId, account.email);
        },
      },
    },
    user: {
      create: {
        // 닉네임 길이는 클라이언트와 별개로 서버에서 다시 강제한다.
        before: async (data, ctx) => {
          // 소셜 신규 가입은 이메일 가입 라우트를 거치지 않는다. 전용 주소는 심사 DB에서만 생성한다.
          if (isReviewEmail(String(data.email ?? ""))) {
            throw new APIError("FORBIDDEN", { code: "REVIEW_EMAIL_RESERVED", message: "이 주소로는 가입할 수 없어요." });
          }
          const name = String(data.name ?? "").trim();
          if (!name || name.length > NICKNAME_MAX) return false;
          const [left] = await db
            .select({ deletedAt: schema.deletedAccounts.deletedAt })
            .from(schema.deletedAccounts)
            .where(eq(schema.deletedAccounts.emailHash, emailHash(String(data.email ?? ""))));
          if (left && Date.now() - left.deletedAt.getTime() < REJOIN_BLOCK_DAYS * 86_400_000) {
            throw new APIError("FORBIDDEN", { code: "REJOIN_BLOCKED", message: `탈퇴한 이메일은 ${REJOIN_BLOCK_DAYS}일 동안 다시 가입할 수 없어요.` });
          }
          const now = new Date();
          const oauth = await getSocialSignupContext();
          const socialConsent = parseSignupConsents(oauth?.signupConsents);
          // 소셜 가입은 시작할 때 묶어 둔 값, 이메일 가입은 이 요청의 쿠키에서 읽는다.
          const signupRef = cleanSignupRef(oauth?.signupRef) || signupRefFromCookie(ctx?.headers?.get("cookie"));
          const consent = socialConsent ? socialConsent.marketing : data.marketingConsent === true;
          // 야간 수신은 마케팅 수신에 동의한 경우에만 받을 수 있다.
          const night = consent && (socialConsent ? socialConsent.night : data.nightConsent === true);
          return {
            data: { ...data, name, marketingConsent: consent, nightConsent: night, termsAgreedAt: now, marketingConsentAt: consent ? now : null, signupRef },
          };
        },
        after: async (created) => {
          await grantSignupBonus(created.id);
          if (created.emailVerified) await claimBetaCreatorCrowns(created.id, created.email);
          await checkBadges(created.id, "signup");
        },
      },
    },
  },
  plugins: [socialSignup, nextCookies()],
});

export { authProviders };
