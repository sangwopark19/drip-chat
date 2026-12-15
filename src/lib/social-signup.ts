import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";
import type { BetterAuthOptions, BetterAuthPlugin } from "better-auth";
import { APIError, addOAuthServerContext, createAuthEndpoint, createAuthMiddleware, getOAuthState } from "better-auth/api";
import { expireCookie, setSessionCookie } from "better-auth/cookies";
import { symmetricDecrypt, symmetricEncrypt } from "better-auth/crypto";
import { handleOAuthUserInfo, type OAuthProvider } from "better-auth/oauth2";
import { z } from "zod";
import { safeNext, withNext } from "@/components/auth/safe-next";
import { cleanSignupRef, signupRefFromCookie } from "./signup-ref";
import { isSocialProvider, parseSignupConsents, type SignupConsents, type SocialProvider } from "./social-auth-shared";

const MAX_AGE_SECONDS = 10 * 60;
const signupId = z.uuid();
type AuthContext = Parameters<typeof handleOAuthUserInfo>[0];
type ValidateUser = NonNullable<NonNullable<BetterAuthOptions["user"]>["validateUserInfo"]>;
type PendingSignup = {
  userInfo: Parameters<typeof handleOAuthUserInfo>[1]["userInfo"];
  account: {
    providerId: SocialProvider;
    accountId: string;
    scope?: string;
    accessToken?: string;
    refreshToken?: string;
    idToken?: string;
    accessTokenExpiresAt?: string;
    refreshTokenExpiresAt?: string;
  };
  next: string;
  signupRef: string;
};

// 같은 콜백 안에서만 검증된 결과를 보관한다. 기존 회원은 DB에 대기 정보를 남기지 않는다.
const verifiedLogins = new WeakMap<object, { account: PendingSignup["account"]; userInfo?: PendingSignup["userInfo"] }>();
const completingSignup = new AsyncLocalStorage<{ signupConsents: SignupConsents; signupRef: string }>();

export async function getSocialSignupContext() {
  return completingSignup.getStore() ?? (await getOAuthState())?.serverContext;
}

function requireSignupConsents(input: unknown) {
  const consents = parseSignupConsents(input);
  if (!consents) {
    throw new APIError("BAD_REQUEST", { code: "SOCIAL_CONSENT_REQUIRED", message: "필수 항목에 모두 동의해야 가입할 수 있어요." });
  }
  return consents;
}

function rememberVerifiedAccount(provider: OAuthProvider): OAuthProvider {
  const providerId = provider.id;
  if (!isSocialProvider(providerId)) return provider;
  return {
    ...provider,
    async accountSubject(input) {
      const subject = await provider.accountSubject(input);
      const state = await getOAuthState();
      if (state?.serverContext?.signupAfterLogin === providerId) {
        const { tokens } = input;
        verifiedLogins.set(state, {
          account: {
            providerId,
            accountId: String(subject),
            scope: tokens.scopes?.join(","),
            accessToken: tokens.accessToken,
            refreshToken: tokens.refreshToken,
            idToken: tokens.idToken,
            accessTokenExpiresAt: tokens.accessTokenExpiresAt?.toISOString(),
            refreshTokenExpiresAt: tokens.refreshTokenExpiresAt?.toISOString(),
          },
        });
      }
      return subject;
    },
  };
}

export const validateSocialSignup: ValidateUser = async ({ source, user }) => {
  if (source.method !== "oauth") return;
  if (source.oauth?.providerId === "kakao" && source.action !== "sign-in" && user.emailVerified !== true) {
    return { error: "KAKAO_EMAIL_UNVERIFIED", errorDescription: "카카오계정의 이메일 인증을 확인해 주세요." };
  }
  if (source.action !== "create-user") return;
  const state = await getOAuthState();
  const signup = completingSignup.getStore() ?? state?.serverContext;
  if (parseSignupConsents(signup?.signupConsents)) return;
  // Better Auth가 기존 계정 조회·연결 검사를 마치고 신규 회원을 만들려 할 때만 동의를 요청한다.
  const login = state && verifiedLogins.get(state);
  if (login && login.account.providerId === source.oauth?.providerId && user.email) {
    login.userInfo = {
      id: login.account.accountId,
      email: user.email,
      emailVerified: user.emailVerified === true,
      name: user.name ?? "",
      image: user.image,
    };
  }
  return { error: "SOCIAL_CONSENT_REQUIRED", errorDescription: "필수 항목에 모두 동의해야 가입할 수 있어요." };
};

function signupCookie(ctx: AuthContext, signup: string) {
  return ctx.context.createAuthCookie(`social_signup_${signup}`, { maxAge: MAX_AGE_SECONDS });
}

async function readPending(ctx: AuthContext, signup: string, mode: "read" | "consume") {
  if (!signupId.safeParse(signup).success) return null;
  const cookie = signupCookie(ctx, signup);
  if (await ctx.getSignedCookie(cookie.name, ctx.context.secret) !== signup) return null;
  const adapter = ctx.context.internalAdapter;
  const identifier = `social-signup:${signup}`;
  const row = mode === "consume" ? await adapter.consumeVerificationValue(identifier) : await adapter.findVerificationValue(identifier);
  if (!row || row.expiresAt.getTime() <= Date.now()) return null;
  const payload = await symmetricDecrypt({ key: ctx.context.secretConfig, data: row.value });
  return JSON.parse(payload) as PendingSignup;
}

export const socialSignup = {
  id: "social-signup",
  init(ctx) {
    return { context: { socialProviders: ctx.socialProviders.map(rememberVerifiedAccount) } };
  },
  hooks: {
    before: [{
      matcher: (ctx) => ctx.path === "/sign-in/social",
      handler: createAuthMiddleware(async (ctx) => {
        if (!isSocialProvider(ctx.body?.provider)) return;
        const signupRef = signupRefFromCookie(ctx.headers?.get("cookie"));
        if (ctx.body.requestSignUp === true) {
          const signupConsents = requireSignupConsents(ctx.body.additionalData?.consents);
          await addOAuthServerContext({ signupConsents, signupRef });
        } else if (!ctx.body.idToken) {
          // OAuth 콜백이 신규 회원인지 판단하게 한다. validateSocialSignup이 실제 동의 전 생성을 막는다.
          await addOAuthServerContext({ signupAfterLogin: ctx.body.provider, signupRef });
          return { context: { body: { ...ctx.body, requestSignUp: true } } };
        }
      }),
    }],
    after: [{
      matcher: (ctx) => ctx.path === "/callback/:id",
      handler: createAuthMiddleware(async (ctx) => {
        const state = await getOAuthState();
        if (!state) return;
        const login = verifiedLogins.get(state);
        if (!login?.userInfo) return;
        const base = new URL(ctx.context.baseURL);
        const callback = new URL(state.callbackURL, base);
        const next = callback.origin === base.origin ? safeNext(callback.pathname + callback.search + callback.hash) : "/";
        const pending: PendingSignup = {
          userInfo: login.userInfo,
          account: login.account,
          next,
          signupRef: cleanSignupRef(state.serverContext?.signupRef),
        };
        const signup = crypto.randomUUID();
        const value = await symmetricEncrypt({ key: ctx.context.secretConfig, data: JSON.stringify(pending) });
        await ctx.context.internalAdapter.createVerificationValue({
          identifier: `social-signup:${signup}`, value, expiresAt: new Date(Date.now() + MAX_AGE_SECONDS * 1000),
        });
        const cookie = signupCookie(ctx, signup);
        await ctx.setSignedCookie(cookie.name, signup, ctx.context.secret, cookie.attributes);
        const url = new URL(withNext("/login", next), base);
        url.searchParams.set("signup", signup);
        throw ctx.redirect(url.pathname + url.search);
      }),
    }],
  },
  endpoints: {
    getPendingSocialSignup: createAuthEndpoint("/social-signup/pending", {
      method: "GET", query: z.object({ signup: z.string() }), metadata: { scope: "server" },
    }, async (ctx) => {
      const pending = await readPending(ctx, ctx.query.signup, "read");
      return ctx.json(pending ? { provider: pending.account.providerId, email: pending.userInfo.email, next: pending.next } : null);
    }),
    completeSocialSignup: createAuthEndpoint("/social-signup/complete", {
      method: "POST", body: z.object({ signup: signupId, consents: z.unknown().optional(), cancel: z.literal(true).optional() }),
    }, async (ctx) => {
      const { signup, cancel } = ctx.body;
      const consents = cancel ? null : requireSignupConsents(ctx.body.consents);
      const pending = await readPending(ctx, signup, "consume");
      if (!pending) throw new APIError("UNAUTHORIZED", { code: "SOCIAL_SIGNUP_EXPIRED", message: "간편로그인을 다시 시작해 주세요." });
      expireCookie(ctx, signupCookie(ctx, signup));
      if (!consents) return ctx.json({ next: withNext("/login", pending.next) });
      const account = pending.account;
      const provider = ctx.context.socialProviders.find((item) => item.id === account.providerId);
      if (!provider) throw new APIError("BAD_REQUEST", { code: "PROVIDER_NOT_FOUND", message: "지원하지 않는 로그인 방식이에요." });
      // 동의를 받는 동안 계정이 생겼을 수 있어 회원 생성·연결·세션 훅을 같은 경로로 다시 거친다.
      const result = await completingSignup.run({ signupConsents: consents, signupRef: pending.signupRef }, () =>
        handleOAuthUserInfo(ctx, {
          userInfo: pending.userInfo,
          callbackURL: pending.next,
          disableSignUp: provider.options?.disableSignUp,
          overrideUserInfo: provider.options?.overrideUserInfoOnSignIn,
          account: {
            ...account,
            accessTokenExpiresAt: account.accessTokenExpiresAt ? new Date(account.accessTokenExpiresAt) : undefined,
            refreshTokenExpiresAt: account.refreshTokenExpiresAt ? new Date(account.refreshTokenExpiresAt) : undefined,
          },
        }),
      );
      if (!result.data) throw new APIError("FORBIDDEN", { code: result.error.replaceAll(" ", "_").toUpperCase(), message: result.error });
      await setSessionCookie(ctx, result.data);
      return ctx.json({ next: pending.next });
    }),
  },
} satisfies BetterAuthPlugin;
