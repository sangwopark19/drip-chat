import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/pglite/migrator";
import { exportJWK, exportPKCS8, generateKeyPair, SignJWT } from "jose";
import { closeDb, db, getDb } from "@/db";
import { account, mobileTickets, session, user } from "@/db/schema";
import { niceProvider } from "@/lib/identity/nice";
import { authOrigin, browserReturn, enterBrowser, exchangeRemote, startRemote } from "./browser";
import { completeIdentity } from "./flows";
import { digest, issueGuest, mobilePrincipal, opaque, type Principal } from "./session";
import { handleMobileAuth } from "./index";
import { accountCommand } from "./withdrawal";

const fetchOriginal = globalThis.fetch;
const base = authOrigin + "/api/mobile/browser";
const fixtureEmail = "app-reader@example.invalid";
const consents = { age: true as const, terms: true as const, privacy: true as const };
let tokens = 0;
const subjects = new Map<string, { nonce?: string; email?: string; provider: string }>();

before(async () => {
  process.env.PGLITE_DIR = "memory://";
  for (const key of Object.keys(process.env))
    if (
      /^(DATABASE_|VERCEL|STORAGE_|SUPABASE_|S3_|R2_|VENICE_|OPENAI_|RESEND_|MAIL_|FIRSTPAY_|TOSS_|DISCORD_|NICE_|IDENTITY_|APPLE_|GOOGLE_|KAKAO_|FCM_|APNS_|AWS_|BETTER_AUTH_|MOBILE_)/.test(
        key,
      )
    )
      delete process.env[key];
  Object.assign(process.env, {
    BETTER_AUTH_URL: "https://auth.example.test",
    BETTER_AUTH_SECRET: opaque(),
    MOBILE_AUTH_ENABLED: "true",
    GOOGLE_CLIENT_ID: "test-google",
    GOOGLE_CLIENT_SECRET: opaque(),
    APPLE_TEAM_ID: "TESTTEAM",
    APPLE_KEY_ID: "TESTKEY",
    APPLE_CLIENT_ID: "test-apple",
    KAKAO_CLIENT_ID: "test-kakao",
    KAKAO_CLIENT_SECRET: opaque(),
    IDENTITY_PROVIDER: "nice",
    NICE_CLIENT_ID: "synthetic",
    NICE_CLIENT_SECRET: opaque(),
    IDENTITY_HASH_SECRET: opaque(),
  });
  await migrate(getDb() as Parameters<typeof migrate>[0], { migrationsFolder: "./drizzle" });
  process.env.APPLE_PRIVATE_KEY = await exportPKCS8((await generateKeyPair("ES256", { extractable: true })).privateKey);
  const key = await generateKeyPair("RS256", { extractable: true });
  const jwk = { ...(await exportJWK(key.publicKey)), kid: "test", use: "sig", alg: "RS256" };
  globalThis.fetch = async (target, init) => {
    const url = String(target);
    if (["https://www.googleapis.com/oauth2/v3/certs", "https://appleid.apple.com/auth/keys"].includes(url))
      return Response.json({ keys: [jwk] });
    if (url === "https://kapi.kakao.com/v2/user/me")
      return Response.json({
        id: 41,
        kakao_account: { email: fixtureEmail, is_email_valid: true, is_email_verified: true },
      });
    if (
      [
        "https://oauth2.googleapis.com/token",
        "https://kauth.kakao.com/oauth/token",
        "https://appleid.apple.com/auth/token",
      ].includes(url)
    ) {
      const body = new URLSearchParams(String(init?.body));
      const code = body.get("code")!;
      const subject = subjects.get(code);
      assert.ok(subject);
      const { provider, email, nonce } = subject;
      assert.equal(body.get("redirect_uri"), base + "/callback/" + provider);
      tokens++;
      const token = await new SignJWT({ nonce, email, email_verified: true, name: "합성 독자" })
        .setProtectedHeader({ alg: "RS256", kid: "test" })
        .setAudience("test-" + provider)
        .setIssuer(provider === "apple" ? "https://appleid.apple.com" : "https://accounts.google.com")
        .setSubject(provider + (email ?? fixtureEmail))
        .setIssuedAt()
        .setExpirationTime("5m")
        .sign(key.privateKey);
      return Response.json({ access_token: code, token_type: "Bearer", expires_in: 3600, id_token: token });
    }
    throw Error("외부 통신 금지");
  };
});
after(async () => {
  globalThis.fetch = fetchOriginal;
  await closeDb();
});

async function principal(access: string) {
  const p = await mobilePrincipal(
    new Request(authOrigin, { headers: { authorization: "Bearer " + access } }),
    db,
    "prod",
  );
  assert.ok(p);
  return p;
}

async function guest() {
  const issued = await issueGuest(db, "prod", { platform: "ios", build: 2, nonce: opaque(), bridgeVersions: [1] });
  return principal(issued!.access);
}

async function start(p: Principal, options: Omit<Parameters<typeof startRemote>[2], "state" | "challenge">) {
  const verifier = opaque(),
    state = opaque();
  const flow = await startRemote(db, p, { ...options, state, challenge: digest(verifier) } as Parameters<
    typeof startRemote
  >[2]);
  assert.ok(flow);
  const key = flow.authorizeUrl.split("/").at(-1)!;
  const browser = await enterBrowser(db, key);
  assert.ok(browser);
  assert.equal(await enterBrowser(db, key), null);
  const cookie = browser.headers.get("set-cookie")!.split(";")[0];
  assert.match(cookie, /^__Host-areun-browser=/);
  const url = new URL(browser.headers.get("location")!);
  return { cookie, url, verifier, state, flow: flow.flow };
}
function codeFrom(response: Response | null, state: string) {
  assert.ok(response);
  const url = new URL(response.headers.get("location")!);
  assert.equal(url.origin + url.pathname + url.search, "https://areun.ai/api/app-return");
  const params = new URLSearchParams(url.hash.slice(1));
  assert.equal(params.get("state"), state);
  return params.get("code")!;
}

async function social(
  p: Principal,
  provider: "google" | "kakao" | "apple",
  options = {},
  email: string | undefined = fixtureEmail,
) {
  const { url, cookie, state, verifier, flow } = await start(p, { provider, ...options });
  const redirect = base + "/callback/" + provider;
  assert.equal(url.searchParams.get("redirect_uri"), redirect);
  const code = opaque();
  const params = new URLSearchParams({ state: url.searchParams.get("state")!, code });
  subjects.set(code, { nonce: url.searchParams.get("nonce") ?? undefined, provider, email });
  const request =
    provider === "apple"
      ? new Request(redirect, {
          method: "POST",
          body: params,
          headers: { cookie, origin: "https://appleid.apple.com" },
        })
      : new Request(redirect + "?" + params, { headers: { cookie } });
  assert.equal(await browserReturn(db, new Request(redirect + "?" + params), "callback", provider), null);
  assert.equal(await browserReturn(db, request.clone(), "callback", "other"), null);
  const returned = await browserReturn(db, request.clone(), "callback", provider);
  assert.equal(await browserReturn(db, request, "callback", provider), null);
  assert.ok(!JSON.stringify(await db.select().from(mobileTickets)).includes(code));
  return { code: codeFrom(returned, state), state, verifier, flow };
}

test("시스템 브라우저 세 제공자 로그인과 계정 연결은 원래 설치에서 교환한 뒤에만 반영한다", async () => {
  const p = await guest();
  const exchange = await social(p, "google", { consents });
  assert.equal(await exchangeRemote(db, await guest(), exchange), null);
  assert.equal(await exchangeRemote(db, p, { ...exchange, verifier: opaque() }), null);
  assert.equal(await exchangeRemote(db, p, { ...exchange, state: opaque() }), null);
  assert.equal(tokens, 0);
  const member = await exchangeRemote(db, p, exchange);
  assert.ok(member && "access" in member);
  assert.equal(await exchangeRemote(db, p, exchange), null);
  const m = await principal(member.access);
  assert.ok(m.userId);
  const link = await social(m, "kakao", { link: true });
  assert.deepEqual(await exchangeRemote(db, m, link), { linked: true });
  const a = await guest();
  const apple = await exchangeRemote(db, a, await social(a, "apple"));
  assert.ok(apple && "access" in apple);
  assert.equal((await principal(apple.access)).userId, m.userId);
  assert.equal((await db.select().from(account).where(eq(account.userId, m.userId))).length, 3);
  assert.equal((await db.select().from(session)).length, 0);
  const first = await guest();
  const unknown = await social(first, "google", {}, "unknown@example.invalid");
  assert.equal(await exchangeRemote(db, first, unknown), null);
  assert.equal((await db.select().from(user).where(eq(user.email, "unknown@example.invalid"))).length, 0);
  const challenge = { state: opaque(), challenge: opaque() };
  const invalid: [string, object][] = [
    ["/identity/start", { ...challenge, purpose: "payout" }],
    ...["google", "kakao", "apple"].map((provider): [string, object] => [
      "/auth/start", { ...challenge, provider, command: { purpose: "payout", reason: "old" } },
    ]),
  ];
  const ticketCount = await db.$count(mobileTickets);
  for (const [path, body] of invalid) {
    const request: Request = new Request(authOrigin + "/api/mobile/v1" + path, {
      method: "POST", headers: { authorization: "Bearer " + member.access, "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    assert.equal((await handleMobileAuth(request, path, db, "prod"))?.status, 400);
  }
  assert.equal(await db.$count(mobileTickets), ticketCount);
  const command = { purpose: "revoke_all", reason: "" };
  const reauth = await exchangeRemote(db, m, await social(m, "google", { command }));
  assert.ok(reauth && "reauth" in reauth);
  assert.equal(await accountCommand(db, m, "withdrawal", { reauth: reauth.reauth, reason: "" }), null);
  assert.ok(await accountCommand(db, m, "revoke_all", { reauth: reauth.reauth, reason: "" }));
});

test("NICE 콜백은 서버 조회 전까지 미확정이고 앱 연령 확인은 성인 노출·제작자 권한을 변경하지 않는다", async () => {
  const p = await guest();
  const member = await exchangeRemote(db, p, await social(p, "google", { consents }));
  assert.ok(member && "access" in member);
  const m = await principal(member.access);
  const old = { ...niceProvider };
  let calls = 0;
  const secret = opaque();
  try {
    niceProvider.start = async ({ returnUrl }) => ({
      form: { action: returnUrl, method: "GET", fields: {} },
      providerTxId: opaque(),
      secret,
    });
    niceProvider.complete = async ({ params, secret: actual }) => {
      calls++;
      assert.equal(actual, secret);
      assert.equal(params.get("web_transaction_id"), "reference");
      return { birthDate: "1998-01-01", di: opaque() };
    };
    const { flow, url, state, verifier, cookie } = await start(m, { purpose: "app_age" });
    const requestId = url.pathname.split("/").at(-1)!;
    url.searchParams.set("web_transaction_id", "reference");
    const callback = await browserReturn(db, new Request(url, { headers: { cookie } }), "nice", requestId);
    const command = { code: codeFrom(callback, state), decision: "approve" as const, verifier, state };
    assert.equal(await completeIdentity(db, m, flow, { ...command, code: opaque() }), null);
    assert.equal(calls, 0);
    assert.deepEqual(await completeIdentity(db, m, flow, command), { result: "verified" });
    assert.deepEqual(await completeIdentity(db, m, flow, command), { result: "verified" });
    assert.equal(calls, 1);
    const [owner] = await db.select().from(user).where(eq(user.id, m.userId!));
    assert.equal(owner.adultVerifiedAt, null);
    assert.equal(owner.creatorVerifiedAt, null);
    assert.equal(owner.identityProvider, "nice");
  } finally {
    Object.assign(niceProvider, old);
  }
});

test("탈퇴 대기 중에만 암호화된 공급자 철회 작업을 보관하고 삭제와 재시도 선점을 분리한다", async () => {
  const { oauthRevocations, mobileEnvironment } = await import("@/db/schema");
  const { claimRevocations, queueRevocations, revokeGrant } = await import("./revocations");
  const { purgeWithdrawnAccount, withdrawalDeadline } = await import("@/lib/withdrawal");
  const first = await guest();
  const member = await exchangeRemote(db, first, await social(first, "google", { consents }));
  assert.ok(member && "access" in member);
  const p = await principal(member.access);
  for (const provider of ["kakao", "apple"] as const) {
    const linked = await exchangeRemote(db, p, await social(p, provider, { link: true }));
    assert.deepEqual(linked, { linked: true });
  }
  const reason = "합성 계정 만료";
  const command = { purpose: "withdrawal", reason };
  const auth = await exchangeRemote(db, p, await social(p, "google", { command }));
  assert.ok(auth && "reauth" in auth);
  const result = await accountCommand(db, p, "withdrawal", { reauth: auth.reauth, reason });
  assert.ok(result && "requestedAt" in result && result.requestedAt);
  const deadline = withdrawalDeadline(result.requestedAt);
  const started = result.requestedAt;
  // MOBILE_AUTH_ENABLED만 설정된 웹·앱 공통 탈퇴 경로는 철회 작업 없이 완료된다.
  assert.equal(await db.$count(oauthRevocations), 0);
  const prod = {
    realm: "prod", host: "m.areun.ai", dbId: "babe5a79-c252-4ea2-b060-124a12894d11", bucket: "mobile-private",
    appId: "ai.areun.mobile", authIssuer: "areun-v1", paymentMode: "live", pushProject: "areun-mobile", emailMode: "live", aiPool: "live",
  };
  // DB 연결에 쓰지 않고 설정 판정에만 전달한다. 쓰기는 기존 메모리 DB 안에서만 수행한다.
  const config = {
    VERCEL_ENV: "production", VERCEL: "1", NODE_ENV: "production", BETTER_AUTH_URL: "https://areun.ai",
    STORAGE_DRIVER: "supabase", MOBILE_STORAGE_BUCKET: prod.bucket, MOBILE_MIN_AGE: "15", MOBILE_AUTH_ENABLED: "true",
    ENABLE_MOCK_PAYMENTS: "false", SUPABASE_URL: "https://utgemtckjvoozibmttai.supabase.co",
    MOBILE_CONFIG: JSON.stringify(prod), BETTER_AUTH_SECRET: process.env.BETTER_AUTH_SECRET,
    DATABASE_URL: "postgresql://postgres.utgemtckjvoozibmttai:" + "synthetic@aws-0-ap-northeast-2.pooler.supabase.com:6543/postgres",
  };
  const queue = () => db.transaction(tx => queueRevocations(tx, p.userId!, started, config));
  await queue();
  assert.equal(await db.$count(oauthRevocations), 0);
  await db.insert(mobileEnvironment).values({ realm: prod.realm, dbId: prod.dbId });
  await queue();
  const claims = await Promise.all([claimRevocations(started), claimRevocations(started)]);
  const jobs = claims.flat();
  assert.equal(jobs.length, 3);
  assert.ok(!JSON.stringify(jobs).includes(fixtureEmail));
  assert.equal(await db.$count(user, eq(user.id, p.userId!)), 1);
  const previous = globalThis.fetch;
  const sent = new Set();
  globalThis.fetch = async (url, init) => {
    const endpoint = new URL(String(url));
    assert.equal(endpoint.search, "");
    assert.equal(init?.method, "POST");
    assert.equal(init?.redirect, "error");
    sent.add(endpoint.host);
    if (endpoint.host === "kapi.kakao.com") assert.match(new Headers(init?.headers).get("authorization")!, /^Bearer /);
    else assert.ok(new URLSearchParams(String(init?.body)).get("token"));
    return new Response(null, { status: 200 });
  };
  try {
    for (const job of jobs) assert.equal(await revokeGrant(job), true);
    assert.deepEqual(sent, new Set(["appleid.apple.com", "kapi.kakao.com", "oauth2.googleapis.com"]));
    assert.equal((await claimRevocations(new Date(+started + 60_000))).length, 0);
    assert.equal((await claimRevocations(new Date(+started + 300_000))).length, 3);
    assert.equal((await claimRevocations(new Date(+started + 86_400_000))).length, 0);
    assert.equal(await db.$count(oauthRevocations), 0);
    assert.equal(await purgeWithdrawnAccount(p.userId!, new Date(+deadline - 1)), false);
    assert.equal(await purgeWithdrawnAccount(p.userId!, deadline), true);
    assert.equal(await db.$count(user, eq(user.id, p.userId!)), 0);
  } finally {
    globalThis.fetch = previous;
  }
});

test("Apple 토큰 철회 알림은 서명·수신자를 확인하고 이전 릴레이 이벤트와 재전송을 무시한다", async () => {
  const { readAppleEvent, applyAppleEvent, appleRelayDisabled } = await import("./apple-events");
  const email = "synthetic@privaterelay.appleid.com";
  const p = await guest();
  const login = await exchangeRemote(db, p, await social(p, "apple", { consents }, email));
  assert.ok(login && "access" in login);
  const principalBefore = await principal(login.access);
  const pair = await generateKeyPair("RS256");
  const now = Math.floor(Date.now() / 1000);
  const signed = (type: string, second: number) =>
    new SignJWT({ events: { type, event_time: second, sub: "apple" + email } })
      .setProtectedHeader({ alg: "RS256" })
      .setIssuer("https://appleid.apple.com")
      .setAudience("test-apple")
      .setIssuedAt(now)
      .setJti(opaque())
      .sign(pair.privateKey);
  const disabled = await signed("email-disabled", now);
  const getKey = async () => pair.publicKey;
  await assert.rejects(readAppleEvent(disabled, "other", getKey));
  await assert.rejects(readAppleEvent(disabled + "fake", "test-apple", getKey));
  await applyAppleEvent(await readAppleEvent(disabled, "test-apple", getKey));
  await applyAppleEvent(await readAppleEvent(await signed("email-enabled", now - 1), "test-apple", getKey));
  assert.equal(await appleRelayDisabled(email), true);
  const event = await readAppleEvent(await signed("consent-revoked", now), "test-apple", getKey);
  await applyAppleEvent(event);
  await applyAppleEvent(event);
  assert.equal(await db.$count(user, eq(user.id, principalBefore.userId!)), 1);
  const [link] = await db.select().from(account).where(eq(account.userId, principalBefore.userId!));
  assert.equal(link.accessToken, null);
  await assert.rejects(principal(login.access));
});

test("취소·오래된 URL·다른 계정과 상향 연령 제한에서는 인증과 활동을 승인하지 않는다", async () => {
  const { declareAge, getAge, mobileGate } = await import("./consent");
  const first = await guest();
  const opened = await start(first, { provider: "google" });
  const params = new URLSearchParams({ state: opened.url.searchParams.get("state")!, error: "access_denied" });
  const callback = new Request(base + "/callback/google?" + params, { headers: { cookie: opened.cookie } });
  const before = tokens;
  const code = codeFrom(await browserReturn(db, callback, "callback", "google"), opened.state);
  assert.equal(await exchangeRemote(db, first, { ...opened, code }), null);
  assert.equal(tokens, before);
  const member = await exchangeRemote(
    db,
    first,
    await social(first, "google", { consents }, "age-check@example.invalid"),
  );
  assert.ok(member && "access" in member);
  const p = await principal(member.access);
  const protectedOp = await social(
    p,
    "google",
    { command: { purpose: "withdrawal", reason: "" } },
    "another@example.invalid",
  );
  assert.equal(await exchangeRemote(db, p, protectedOp), null);
  assert.ok(p.userId);
  await declareAge(db, p.userId, { band: "19_plus", rev: 0 });
  assert.equal((await getAge(db, p.userId))?.canAct, true);
  process.env.MOBILE_MIN_AGE = "19";
  try {
    assert.equal(await mobileGate(db, p.userId), "age_required");
    assert.equal((await getAge(db, p.userId))?.minAge, 19);
  } finally {
    delete process.env.MOBILE_MIN_AGE;
  }
});
