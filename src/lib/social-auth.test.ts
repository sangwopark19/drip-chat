import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { and, eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/pglite/migrator";
import { exportJWK, exportPKCS8, generateKeyPair, SignJWT } from "jose";
import { kakaoSettings } from "@/components/auth/kakao-login";
import { closeDb, db, getDb } from "@/db";
import { account, deletedAccounts, pointTransactions, user, verification } from "@/db/schema";
import { callbackOutcome } from "./social-callback";
import { emailHash } from "./email-hash";
import { NICKNAME_MAX } from "./config";
import type { SocialProvider } from "./social-auth-shared";

// 실제 Better Auth handler + PGlite 마이그레이션을 사용하고, 제공자의 네트워크 응답만 대체한다.
// Google/Apple 토큰은 테스트 키로 서명하며, 직접 ID 토큰을 받는 경로의 검증도 별도로 확인한다.
process.env.PGLITE_DIR = "memory://";
delete process.env.DATABASE_URL;
delete process.env.RESEND_API_KEY;
process.env.BETTER_AUTH_SECRET = "test-only-social-login-secret-at-least-32-characters";
process.env.BETTER_AUTH_URL = "https://auth.example.test";
process.env.GOOGLE_CLIENT_ID = "test-google-client";
process.env.GOOGLE_CLIENT_SECRET = "test-google-secret";
process.env.KAKAO_CLIENT_ID = "test-kakao-client";
process.env.KAKAO_CLIENT_SECRET = "test-kakao-secret";
process.env.APPLE_CLIENT_ID = "ai.areun.test";
process.env.APPLE_TEAM_ID = "TESTTEAM";
process.env.APPLE_KEY_ID = "TESTKEY";

const origin = process.env.BETTER_AUTH_URL;
const required = { age: true, terms: true, privacy: true, marketing: false, night: false };
const realFetch = globalThis.fetch;
type Identity = { provider: SocialProvider; sub: string; email?: string; name?: string; verified?: boolean; valid?: boolean; nonce?: string; badAudience?: boolean };
const identities = new Map<string, Identity>();
let auth: (typeof import("./auth"))["auth"];
let issueIdToken: (identity: Identity) => Promise<string>;
let counter = 0;

before(async () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await migrate(getDb() as any, { migrationsFolder: "./drizzle" });
  const appleKey = await generateKeyPair("ES256", { extractable: true });
  process.env.APPLE_PRIVATE_KEY = await exportPKCS8(appleKey.privateKey);
  const signingKey = await generateKeyPair("RS256", { extractable: true });
  const jwk = { ...await exportJWK(signingKey.publicKey), kid: "test-signing-key", alg: "RS256", use: "sig" };
  issueIdToken = (identity) => new SignJWT({ email: identity.email, name: identity.name, email_verified: identity.verified !== false, nonce: identity.nonce })
    .setProtectedHeader({ alg: "RS256", kid: jwk.kid })
    .setIssuer(identity.provider === "apple" ? "https://appleid.apple.com" : "https://accounts.google.com")
    .setAudience(identity.badAudience ? "wrong-client" : identity.provider === "apple" ? process.env.APPLE_CLIENT_ID! : process.env.GOOGLE_CLIENT_ID!)
    .setSubject(identity.sub).setIssuedAt().setExpirationTime("5m").sign(signingKey.privateKey);
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    if (url === "https://www.googleapis.com/oauth2/v3/certs" || url === "https://appleid.apple.com/auth/keys") {
      return Response.json({ keys: [jwk] });
    }
    if (url === "https://kapi.kakao.com/v2/user/me") {
      const code = new Headers(init?.headers).get("authorization")?.replace(/^Bearer /, "") ?? "";
      const identity = identities.get(code)!;
      assert.ok(identity, "카카오 사용자 요청은 발급한 access token을 사용해야 한다");
      return Response.json({ id: Number(identity.sub), kakao_account: { email: identity.email, is_email_valid: identity.valid !== false, is_email_verified: identity.verified !== false, profile: { nickname: identity.name, profile_image_url: "https://example.test/private.png" } } });
    }
    if (["https://oauth2.googleapis.com/token", "https://kauth.kakao.com/oauth/token", "https://appleid.apple.com/auth/token"].includes(url)) {
      const params = new URLSearchParams(String(init?.body));
      const code = params.get("code")!;
      const identity = identities.get(code)!;
      assert.ok(identity, "토큰 교환은 해당 테스트의 인가 코드를 사용해야 한다");
      assert.equal(params.get("redirect_uri"), `${origin}/api/auth/callback/${identity.provider}`);
      if (identity.provider === "kakao") {
        assert.equal(url, "https://kauth.kakao.com/oauth/token");
        assert.equal(params.get("grant_type"), "authorization_code");
        assert.equal(params.get("client_id"), "test-kakao-client");
        assert.equal(params.get("client_secret"), "test-kakao-secret");
        return Response.json({ access_token: code, token_type: "Bearer", expires_in: 3600 });
      }
      const token = await issueIdToken(identity);
      return Response.json({ access_token: code, token_type: "Bearer", expires_in: 3600, id_token: token });
    }
    throw new Error(`예상하지 않은 외부 요청: ${url}`);
  };
  auth = (await import("./auth")).auth;
});

after(async () => { globalThis.fetch = realFetch; await closeDb(); });

function cookies(response: Response) {
  return response.headers.getSetCookie().map((cookie) => cookie.split(";")[0]).join("; ");
}

function post(path: string, body: Record<string, unknown>, cookie = "") {
  return auth.handler(new Request(`${origin}/api/auth${path}`, { method: "POST", headers: { "content-type": "application/json", origin, cookie }, body: JSON.stringify(body) }));
}

async function begin(provider: SocialProvider, signup = true, extra: Record<string, unknown> = {}, cookie = "", path = "/sign-in/social") {
  const response = await post(path, { provider, callbackURL: "/store?tab=history", errorCallbackURL: "/login?next=%2Fstore", requestSignUp: signup, ...(signup && { additionalData: { consents: required } }), ...extra }, cookie);
  assert.equal(response.status, 200, await response.clone().text());
  const data = await response.json();
  if (extra.disableRedirect) {
    assert.equal(data.redirect, false);
    assert.equal(response.headers.get("location"), null);
  }
  const url = new URL(data.url);
  assert.equal(url.searchParams.get("redirect_uri"), `${origin}/api/auth/callback/${provider}`);
  return { url, cookie: cookies(response) };
}

async function finish(flow: Awaited<ReturnType<typeof begin>>, identity: Identity, formPost = false) {
  const code = `test-code-${++counter}`;
  identities.set(code, { ...identity, nonce: flow.url.searchParams.get("nonce") ?? undefined });
  const params = new URLSearchParams({ code, state: flow.url.searchParams.get("state")! });
  if (formPost) {
    const response = await auth.handler(new Request(`${origin}/api/auth/callback/${identity.provider}`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", origin: "https://appleid.apple.com" }, body: params }));
    assert.equal(response.status, 302, await response.clone().text());
    return auth.handler(new Request(response.headers.get("location")!, { headers: { cookie: flow.cookie } }));
  }
  return auth.handler(new Request(`${origin}/api/auth/callback/${identity.provider}?${params}`, { headers: { cookie: flow.cookie } }));
}

async function sessionUser(response: Response) {
  assert.equal(response.status, 302, await response.clone().text());
  assert.equal(response.headers.get("location"), "/store?tab=history");
  const session = await auth.api.getSession({ headers: new Headers({ cookie: cookies(response) }) });
  assert.ok(session, "콜백이 실제 세션 쿠키를 발급해야 한다");
  const [row] = await db.select().from(user).where(eq(user.id, session.user.id));
  return row;
}

function errorCode(response: Response) {
  assert.equal(response.status, 302);
  return new URL(response.headers.get("location")!, origin).searchParams.get("error");
}

function pendingSignup(response: Response) {
  assert.equal(response.status, 302);
  const url = new URL(response.headers.get("location")!, origin);
  assert.equal(url.searchParams.get("error"), null);
  assert.equal(url.pathname, "/login");
  const signup = url.searchParams.get("signup");
  assert.ok(signup);
  const cookie = cookies(response);
  assert.ok(!cookie.includes("session_token"));
  return { signup, cookie, next: url.searchParams.get("next") };
}

test("동의 없는 간편 가입과 외부 콜백 주소는 서버에서 거부한다", async () => {
  const missing = await post("/sign-in/social", { provider: "google", requestSignUp: true });
  assert.equal(missing.status, 400);
  assert.equal((await missing.json()).code, "SOCIAL_CONSENT_REQUIRED");
  const external = await post("/sign-in/social", { provider: "google", callbackURL: "https://evil.test/" });
  assert.equal(external.status, 403);
});

test("Google 신규 가입·재로그인은 같은 회원과 1회 가입 보상을 유지한다", async () => {
  const identity: Identity = { provider: "google", sub: "google-1", email: "google-1@example.test", name: "a".repeat(80) };
  const flow = await begin("google", true, { additionalData: { consents: { ...required, marketing: true, night: true } } });
  assert.equal(flow.url.searchParams.get("code_challenge_method"), "S256");
  const first = await sessionUser(await finish(flow, identity));
  assert.equal(first.name.length, NICKNAME_MAX);
  assert.equal(first.emailVerified, true);
  assert.equal(first.marketingConsent, true);
  assert.equal(first.nightConsent, true);
  assert.ok(first.termsAgreedAt);
  assert.ok(first.marketingConsentAt);
  const second = await sessionUser(await finish(await begin("google", false), identity));
  assert.equal(second.id, first.id);
  const bonuses = await db.select().from(pointTransactions).where(and(eq(pointTransactions.userId, first.id), eq(pointTransactions.type, "signup")));
  assert.equal(bonuses.length, 1);
});

test("처음 간편로그인하면 인증 1회로 동의와 가입을 마치고 원래 페이지로 돌아간다", async () => {
  for (const provider of ["google", "kakao", "apple"] as const) {
    const email = `first-${provider}@example.test`;
    const identity = { provider, email, sub: provider === "kakao" ? "250" : `first-${provider}`, name: "첫 방문" };
    const flow = await begin(provider, false, { additionalData: { serverContext: { signupConsents: required } } }, "areun_src=beta-test");
    const callback = await finish(flow, identity, provider === "apple");
    const { signup, cookie, next } = pendingSignup(callback);
    assert.equal(next, "/store?tab=history");
    assert.deepEqual(await auth.api.getPendingSocialSignup({ query: { signup }, headers: new Headers({ cookie }) }), { provider, email, next });
    assert.equal((await db.select().from(user).where(eq(user.email, email))).length, 0);

    const body = { signup, consents: { ...required, marketing: true } };
    const missingConsent = await post("/social-signup/complete", { signup, consents: {} }, cookie);
    assert.equal(missingConsent.status, 400);
    const otherBrowser = await post("/social-signup/complete", body);
    assert.equal(otherBrowser.status, 401);
    const submissions = await Promise.all([post("/social-signup/complete", body, cookie), post("/social-signup/complete", body, cookie)]);
    assert.deepEqual(submissions.map((response) => response.status).sort(), [200, 401]);
    const completed = submissions.find((response) => response.ok)!;
    assert.equal((await completed.json()).next, "/store?tab=history");
    const session = await auth.api.getSession({ headers: new Headers({ cookie: cookies(completed) }) });
    assert.ok(session);
    const [member] = await db.select().from(user).where(eq(user.email, email));
    assert.equal(member.id, session.user.id);
    assert.ok(member.termsAgreedAt);
    assert.equal(member.signupRef, "beta-test");
    assert.equal(member.marketingConsent, true);
    assert.equal(member.nightConsent, false);
    const [linked] = await db.select().from(account).where(eq(account.userId, member.id));
    assert.equal(linked.providerId, provider);
    assert.equal(linked.accountId, identity.sub);
    assert.ok(linked.accessToken);
    const replay = await post("/social-signup/complete", body, cookie);
    assert.equal(replay.status, 401);

    const returning = await sessionUser(await finish(await begin(provider, false), identity, provider === "apple"));
    assert.equal(returning.id, member.id);
    assert.equal(returning.termsAgreedAt?.getTime(), member.termsAgreedAt.getTime());
    const bonuses = await db.select().from(pointTransactions).where(and(eq(pointTransactions.userId, member.id), eq(pointTransactions.type, "signup")));
    assert.equal(bonuses.length, 1);
  }
});

test("동의 화면을 취소하거나 10분이 지나면 다시 열어도 가입되지 않는다", async () => {
  for (const reason of ["cancel", "expire"]) {
    const email = `${reason}@example.test`;
    const flow = await begin("google", false);
    const { signup, cookie } = pendingSignup(await finish(flow, { provider: "google", sub: reason, email }));
    const query = { query: { signup }, headers: new Headers({ cookie }) };
    if (reason === "cancel") {
      const cancelled = await post("/social-signup/complete", { signup, cancel: true }, cookie);
      assert.equal(cancelled.status, 200);
      assert.equal((await cancelled.json()).next, "/login?next=%2Fstore%3Ftab%3Dhistory");
    } else {
      await db.update(verification).set({ expiresAt: new Date(Date.now() - 1) }).where(eq(verification.identifier, `social-signup:${signup}`));
    }
    assert.equal(await auth.api.getPendingSocialSignup(query), null);
    const completed = await post("/social-signup/complete", { signup, consents: required }, cookie);
    assert.equal(completed.status, 401);
    assert.equal((await completed.json()).code, "SOCIAL_SIGNUP_EXPIRED");
    assert.equal((await db.select().from(user).where(eq(user.email, email))).length, 0);
  }
});

test("동의 대기 중 같은 이메일 계정이 생기면 기존 계정 연결 정책을 다시 확인한다", async () => {
  const email = "pending-email@example.test";
  const { signup, cookie } = pendingSignup(await finish(await begin("google", false), { provider: "google", sub: "pending-email", email }));
  const separate = await post("/sign-up/email", { name: "이메일가입", email, password: "test-only-password-1234" });
  assert.equal(separate.status, 200);
  const completed = await post("/social-signup/complete", { signup, consents: required }, cookie);
  assert.equal(completed.status, 403);
  assert.equal((await completed.json()).code, "ACCOUNT_NOT_LINKED");
  assert.ok(!cookies(completed).includes("session_token"));
  assert.equal((await db.select().from(account).where(eq(account.accountId, "pending-email"))).length, 0);
  await db.update(user).set({ emailVerified: true }).where(eq(user.email, email));
  const linked = await sessionUser(await finish(await begin("google", false), { provider: "google", sub: "pending-email", email }));
  assert.equal(linked.id, (await separate.json()).user.id);
  assert.equal(linked.name, "이메일가입");
});

test("Kakao는 콘솔의 동의 설정을 그대로 쓰고 검증된 이메일로 가입한다", async () => {
  const flow = await begin("kakao");
  assert.equal(flow.url.searchParams.get("client_id"), "test-kakao-client");
  assert.ok(!flow.url.searchParams.has("client_secret"));
  assert.deepEqual(kakaoSettings(flow.url, origin), {
    state: flow.url.searchParams.get("state"), redirectUri: origin + "/api/auth/callback/kakao",
    throughTalk: true,
  });
  const member = await sessionUser(await finish(flow, { provider: "kakao", sub: "101", email: "kakao@example.test", name: "카카오친구" }));
  assert.equal(member.emailVerified, true);
  assert.equal(member.marketingConsent, false);
  assert.equal(member.nightConsent, false);
  assert.equal(member.image, null);
});

test("카카오 닉네임을 거절해도 신규 가입과 재로그인에 추가 동의가 없다", async () => {
  const identity: Identity = { provider: "kakao", sub: "110", email: "no-nickname@example.test" };
  const flow = await begin("kakao", false, { disableRedirect: true });
  assert.equal(flow.url.searchParams.has("scope"), false);
  assert.ok(!("scope" in kakaoSettings(flow.url, origin)));
  const { signup, cookie } = pendingSignup(await finish(flow, identity));
  const completed = await post("/social-signup/complete", { signup, consents: required }, cookie);
  assert.ok(completed.ok);
  const session = await auth.api.getSession({ headers: new Headers({ cookie: cookies(completed) }) });
  assert.equal(session?.user.name, "아른친구");
  const again = await begin("kakao", false);
  assert.equal(again.url.searchParams.has("scope"), false);
  assert.ok(!("scope" in kakaoSettings(again.url, origin)));
  const member = await sessionUser(await finish(again, identity));
  assert.equal(member.id, session.user.id);
});

test("Kakao SDK는 카카오 인가 주소, 같은 사이트 콜백, state, 동의항목을 확인한다", async () => {
  const { url } = await begin("kakao", false, { disableRedirect: true });
  const otherHost = new URL(url);
  otherHost.hostname = "evil.test";
  assert.throws(() => kakaoSettings(otherHost, origin));
  for (const [key, value] of [["state", ""], ["redirect_uri", "https://evil.test/api/auth/callback/kakao"], ["scope", "profile_image"]]) {
    const invalid = new URL(url);
    invalid.searchParams.set(key, value);
    assert.throws(() => kakaoSettings(invalid, origin));
  }
});

test("Kakao의 이메일이 유효하지 않거나 인증되지 않으면 동의·가입으로 진행하지 않는다", async () => {
  for (const signup of [true, false]) {
    for (const key of ["valid", "verified"] as const) {
      const email = `unverified-${key}-${signup}@example.test`;
      const res = await finish(await begin("kakao", signup), { provider: "kakao", sub: "103", email, [key]: false });
      assert.equal(errorCode(res), "KAKAO_EMAIL_UNVERIFIED");
      assert.doesNotMatch(cookies(res), /session_token|social_signup/);
      assert.equal((await db.select().from(user).where(eq(user.email, email))).length, 0);
    }
  }
});

test("Kakao는 기존 미인증 회원이 직접 연결할 때 같은 인증 이메일을 요구하고 기존 닉네임을 유지한다", async () => {
  const email = "existing-kakao@example.test";
  const signup = await post("/sign-up/email", { name: "기존닉네임", email, password: "test-only-password-1234" });
  const identity: Identity = { provider: "kakao", sub: "104", email, name: "새이름" };
  const options = { disableRedirect: true };
  const link = () => begin("kakao", false, options, cookies(signup), "/link-social");
  const invalid = await finish(await link(), { ...identity, verified: false });
  assert.equal(errorCode(invalid), "KAKAO_EMAIL_UNVERIFIED");
  assert.equal(errorCode(await finish(await begin("kakao", false), identity)), "account_not_linked");
  assert.equal(errorCode(await finish(await link(), { ...identity, email: "different@example.test" })), "email_does_not_match");
  const flow = await link();
  assert.equal(flow.url.searchParams.has("scope"), false);
  assert.equal((await finish(flow, identity)).headers.get("location"), "/store?tab=history");
  const existing = await sessionUser(await finish(await begin("kakao", false, options), identity));
  assert.equal(existing.id, (await signup.json()).user.id);
  assert.equal(existing.name, "기존닉네임");
});

test("양쪽에서 인증한 이메일에만 Kakao를 자동 연결하고 닉네임·가입 보상을 보존한다", async () => {
  const email = "verified-kakao@example.test";
  const original = await sessionUser(await finish(await begin("google"), { provider: "google", sub: "google-owner", email, name: "기존회원" }));
  const identity: Identity = { provider: "kakao", sub: "109", email, name: "다른이름" };
  const invalid = await finish(await begin("kakao", false), { ...identity, valid: false });
  assert.equal(errorCode(invalid), "account_not_linked");
  assert.doesNotMatch(cookies(invalid), /session_token/);
  const member = await sessionUser(await finish(await begin("kakao", false), identity));
  assert.equal(member.id, original.id);
  assert.equal(member.name, original.name);
  assert.equal(member.points, original.points);
});

test("Kakao 로그인·연결은 추가 권한을 거부하며 취소하면 원래 화면으로 돌아간다", async () => {
  const user = await post("/sign-up/email", { name: "연결취소", email: "cancel-link@example.test", password: "test-only-password-1234" });
  for (const path of ["/sign-in/social", "/link-social"]) {
    const response = await post(path, { provider: "kakao", scopes: ["profile_image"] }, cookies(user));
    assert.equal(response.status, 400);
    const errorCallbackURL = path === "/link-social" ? "/settings/account" : "/signup?next=%2Fstore";
    const flow = await begin("kakao", false, { errorCallbackURL, disableRedirect: true }, cookies(user), path);
    const { state } = kakaoSettings(flow.url, origin);
    const cancelled = await auth.handler(new Request(`${origin}/api/auth/callback/kakao?state=${state}&error=access_denied`, { headers: { cookie: flow.cookie } }));
    assert.equal(errorCode(cancelled), "access_denied");
    assert.ok(cancelled.headers.get("location")?.startsWith(errorCallbackURL));
    assert.doesNotMatch(cookies(cancelled), /session_token|social_signup/);
  }
});

test("Kakao 이메일 미제공은 가짜 이메일을 만들지 않고 안내한다", async () => {
  const response = await finish(await begin("kakao"), { provider: "kakao", sub: "102", name: "이메일없음" });
  assert.equal(errorCode(response), "email_not_found");
  assert.equal((await db.select().from(account).where(eq(account.accountId, "102"))).length, 0);
});

test("Apple form_post·이메일 가리기·재로그인 때 이메일 생략을 처리한다", async () => {
  const identity: Identity = { provider: "apple", sub: "apple-1", email: "relay@privaterelay.appleid.com" };
  const flow = await begin("apple");
  assert.equal(flow.url.searchParams.get("response_mode"), "form_post");
  const first = await sessionUser(await finish(flow, identity, true));
  assert.equal(first.name, "아른친구");
  const second = await sessionUser(await finish(await begin("apple", false), { provider: "apple", sub: identity.sub }, true));
  assert.equal(second.id, first.id);
  assert.equal(second.email, identity.email);
});

test("이메일 미인증 기존 계정은 자동 병합하지 않고 로그인 후 명시적으로 연결한다", async () => {
  const email = "existing@example.test";
  const signup = await post("/sign-up/email", { name: "기존회원", email, password: "test-only-password-1234" });
  assert.equal(signup.status, 200, await signup.clone().text());
  const original = await signup.clone().json();
  const identity: Identity = { provider: "google", sub: "existing-google", email, name: "다른이름" };
  const rejected = await finish(await begin("google", false), identity);
  assert.equal(errorCode(rejected), "account_not_linked");
  const link = await begin("google", false, {}, cookies(signup), "/link-social");
  const linked = await finish(link, identity);
  assert.equal(linked.headers.get("location"), "/store?tab=history");
  const signedIn = await sessionUser(await finish(await begin("google", false), identity));
  assert.equal(signedIn.id, original.user.id);
  assert.equal(signedIn.name, "기존회원");
  assert.equal((await db.select().from(pointTransactions).where(and(eq(pointTransactions.userId, signedIn.id), eq(pointTransactions.type, "signup")))).length, 1);
});

test("다른 이메일 계정 연결과 직접 전달한 다른 클라이언트의 ID 토큰은 거부한다", async () => {
  const signup = await post("/sign-up/email", { name: "연결회원", email: "link-owner@example.test", password: "test-only-password-1234" });
  const flow = await begin("google", false, {}, cookies(signup), "/link-social");
  const mismatch = await finish(flow, { provider: "google", sub: "wrong-owner", email: "other@example.test" });
  assert.equal(errorCode(mismatch), "email_does_not_match");
  const token = await issueIdToken({ provider: "google", sub: "bad-audience", email: "bad@example.test", badAudience: true });
  const badToken = await post("/sign-in/social", { provider: "google", idToken: { token }, requestSignUp: true, additionalData: { consents: required } });
  assert.equal(badToken.status, 401);
  assert.equal((await badToken.json()).code, "INVALID_TOKEN");
  assert.equal((await db.select().from(user).where(eq(user.email, "bad@example.test"))).length, 0);
});

test("심사 전용 주소로 소셜 가입과 가입 동의 완료를 요청해도 일반 회원과 세션을 만들지 않는다", async () => {
  const identity: Identity = { provider: "google", sub: "review-reserved", email: "reader@REVIEW.AREUN.AI" };
  const direct = await finish(await begin("google"), identity);
  assert.equal(errorCode(direct), "REVIEW_EMAIL_RESERVED");
  assert.ok(!cookies(direct).includes("session_token"));
  const { signup, cookie } = pendingSignup(await finish(await begin("google", false), identity));
  const completed = await post("/social-signup/complete", { signup, consents: required }, cookie);
  assert.equal(completed.status, 403);
  assert.equal((await completed.json()).code, "REVIEW_EMAIL_RESERVED");
  assert.ok(!cookies(completed).includes("session_token"));
  assert.equal(await db.$count(user, eq(user.email, "reader@review.areun.ai")), 0);
  assert.equal(await db.$count(account, eq(account.accountId, identity.sub)), 0);
});

test("이용정지와 탈퇴 후 재가입 제한은 소셜 로그인에도 적용된다", async () => {
  const identity: Identity = { provider: "google", sub: "suspended", email: "suspended@example.test" };
  const member = await sessionUser(await finish(await begin("google"), identity));
  await db.update(user).set({ suspendedUntil: new Date(Date.now() + 86400000) }).where(eq(user.id, member.id));
  const suspended = await finish(await begin("google", false), identity);
  assert.equal(errorCode(suspended), "ACCOUNT_SUSPENDED");
  await db.insert(deletedAccounts).values({ emailHash: emailHash("deleted@example.test") });
  const rejoin = await finish(await begin("google"), { provider: "google", sub: "deleted", email: "deleted@example.test" });
  assert.equal(errorCode(rejoin), "REJOIN_BLOCKED");
  const { signup, cookie } = pendingSignup(await finish(await begin("google", false), { provider: "google", sub: "deleted", email: "deleted@example.test" }));
  const completed = await post("/social-signup/complete", { signup, consents: required }, cookie);
  assert.equal(completed.status, 403);
  assert.equal((await completed.json()).code, "REJOIN_BLOCKED");
  assert.ok(!cookies(completed).includes("session_token"));
});

test("로그인 취소·state 변조는 세션 없이 안전한 오류 화면으로 돌아온다", async () => {
  const flow = await begin("google", false);
  const cancelled = await auth.handler(new Request(`${origin}/api/auth/callback/google?state=${flow.url.searchParams.get("state")}&error=access_denied`, { headers: { cookie: flow.cookie } }));
  assert.equal(errorCode(cancelled), "access_denied");
  assert.ok(cancelled.headers.get("location")?.startsWith("/login?next=%2Fstore"));
  const invalid = await auth.handler(new Request(`${origin}/api/auth/callback/google?state=invalid&code=bad`, { headers: { cookie: flow.cookie } }));
  assert.match(errorCode(invalid)!, /state/);
  assert.equal(cookies(invalid).includes("session_token"), false);
});

test("메일 키가 설정돼도 직접 가입 직후 세션과 1,000크라운을 받고 로그인에 인증이 필요하지 않다", async () => {
  process.env.RESEND_API_KEY = "fixture-mail";
  try {
    const email = "first-play@example.test";
    const password = "test-only-password-1234";
    const created = await post("/sign-up/email", { name: "첫 독자", email, password });
    assert.equal(created.status, 200);
    const session = await auth.api.getSession({ headers: new Headers({ cookie: cookies(created) }) });
    assert.ok(session);
    const [reader] = await db.select().from(user).where(eq(user.id, session.user.id));
    assert.deepEqual([reader.emailVerified, reader.points], [false, 1000]);
    assert.equal((await post("/sign-in/email", { email, password })).status, 200);
    const bonuses = await db.select().from(pointTransactions).where(and(eq(pointTransactions.userId, reader.id), eq(pointTransactions.type, "signup")));
    assert.equal(bonuses.length, 1);
  } finally {
    delete process.env.RESEND_API_KEY;
  }
});

test("쿠폰으로 시작한 간편 가입에서 취소·재시도·필수만 동의 후 복귀 경로를 유지한다", async () => {
  const next = "/store?coupon=AREUNXMAS";
  const callback = { callbackURL: next, errorCallbackURL: "/signup?next=" + encodeURIComponent(next) };
  const first = await begin("google", false, callback);
  const params = new URLSearchParams({ state: first.url.searchParams.get("state")!, error: "access_denied" });
  const cancelled = await auth.handler(new Request(`${origin}/api/auth/callback/google?${params}`, { headers: { cookie: first.cookie } }));
  const returned = new URL(cancelled.headers.get("location")!, origin);
  assert.equal(returned.pathname, "/signup");
  assert.equal(returned.searchParams.get("next"), next);
  assert.equal(returned.searchParams.get("error"), "access_denied");
  assert.ok(!cookies(cancelled).includes("session_token"));

  const retry = await begin("kakao", false, callback);
  const pending = pendingSignup(await finish(retry, { provider: "kakao", sub: "305", email: "coupon@example.test", verified: true }));
  assert.equal(pending.next, next);
  const completed = await post("/social-signup/complete", { signup: pending.signup, consents: required }, pending.cookie);
  assert.equal(completed.status, 200);
  assert.equal((await completed.json()).next, next);
  const session = await auth.api.getSession({ headers: new Headers({ cookie: cookies(completed) }) });
  assert.ok(session);
  const [member] = await db.select().from(user).where(eq(user.id, session.user.id));
  assert.equal(member.emailVerified, true);
  assert.equal(member.marketingConsent, false);
  assert.equal(member.nightConsent, false);
  assert.equal(member.points, 1000);
});

test("서버 콜백은 302 안에서 동의와 세션 발급·취소를 구분하고 원문을 기록하지 않는다", async () => {
  const path = origin + "/api/auth/callback/google";
  const request = new Request(path + "?state=private&code=private");
  const identity: Identity = { provider: "google", sub: "telemetry", email: "metrics@example.test" };
  const first = await finish(await begin("google", false), identity);
  assert.deepEqual(callbackOutcome(request, first), { provider: "google", outcome: "consent" });
  const { signup, cookie } = pendingSignup(first);
  assert.equal((await post("/social-signup/complete", { signup, consents: required }, cookie)).status, 200);
  const signedIn = await finish(await begin("google", false), identity);
  assert.deepEqual(callbackOutcome(request, signedIn), { provider: "google", outcome: "session" });
  for (const [error, outcome] of [["access_denied", "denied"], ["state_mismatch", "state"], ["private@invalid.test", "provider_error"]]) {
    const response = Response.redirect(origin + "/signup?error=" + error + "&error_description=private");
    assert.deepEqual(callbackOutcome(request, response), { provider: "google", outcome });
  }
  assert.equal(callbackOutcome(new Request(origin + "/api/auth/callback/other"), signedIn), undefined);
  const apple = origin + "/api/auth/callback/apple";
  assert.equal(callbackOutcome(new Request(apple, { method: "POST" }), Response.redirect(apple + "?code=private")), undefined);
});

test("카카오와 Google의 새 가입 동의와 기존 로그인 모두 비회원 대화 복귀 주소를 유지한다", async () => {
  const next = "/chat/guest?resume=dbba5aae-26aa-4112-a0a5-253ddb483a56";
  for (const provider of ["kakao", "google"] as const) {
    const identity = { provider, sub: provider === "kakao" ? "920001" : "guest-google", email: provider + "-guest@example.test", verified: true };
    const callback = { callbackURL: next, errorCallbackURL: "/signup?next=" + encodeURIComponent(next) };
    const pending = pendingSignup(await finish(await begin(provider, false, callback), identity));
    assert.equal(pending.next, next);
    const result = await post("/social-signup/complete", { signup: pending.signup, consents: required }, pending.cookie);
    assert.equal((await result.json()).next, next);
    assert.ok(cookies(result).includes("session_token"));
    const login = await finish(await begin(provider, false, callback), identity);
    assert.equal(login.headers.get("location"), next);
    assert.ok(cookies(login).includes("session_token"));
  }
});
