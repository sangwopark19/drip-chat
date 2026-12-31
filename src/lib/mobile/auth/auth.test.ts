import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/pglite/migrator";
import { closeDb, db, getDb } from "@/db";
import { account, consentEvents, consentHeads, consentManifests, mobileSessions, mobileTickets, pointTransactions, session, user } from "@/db/schema";
import { handleMobileAuth, mobilePrincipal, mobileGate, getConsents, hasConsent, setConsent } from "./index";
import { revokePushConsent } from "./consent";
import { resetSink } from "./mail";
import { digest, opaque } from "./session";

process.env.PGLITE_DIR = "memory://";
for (const key of Object.keys(process.env)) {
  if (
    /^(DATABASE_|VERCEL|STORAGE_|SUPABASE_|S3_|R2_|VENICE_|OPENAI_|RESEND_|MAIL_|FIRSTPAY_|TOSS_|DISCORD_|NICE_|IDENTITY_|APPLE_|GOOGLE_|KAKAO_|FCM_|APNS_|AWS_|BETTER_AUTH_)/.test(
      key,
    )
  )
    delete process.env[key];
}
process.env.BETTER_AUTH_SECRET = opaque();
process.env.BETTER_AUTH_URL = "http://localhost:3817";
const origin = "http://127.0.0.1:3817";
const nonce = opaque();
const password = "synthetic-" + opaque();
const consents = { age: true, privacy: true, terms: true };
const install = { nonce, platform: "ios", build: 1, bridgeVersions: [1] };

before(() => migrate(getDb() as Parameters<typeof migrate>[0], { migrationsFolder: "./drizzle" }));
after(closeDb);

function request(path: string, body?: unknown, access?: string, headers?: Record<string, string>) {
  return new Request(origin + "/api/mobile/v1" + path, {
    method: body == null ? "GET" : path.startsWith("/consents/") || path === "/me/age" ? "PUT" : "POST",
    headers: { "content-type": "application/json", ...(access && { authorization: "Bearer " + access }), ...headers },
    body: JSON.stringify(body),
  });
}

async function call(path: string, body?: unknown, access?: string, expected = 200, headers?: Record<string, string>) {
  const response = await handleMobileAuth(request(path, body, access, headers), path, db, "dev");
  assert.ok(response);
  assert.equal(response.status, expected, path + " " + (await response.clone().text()).slice(0, 100).replace(/"data".*/, ""));
  assert.match(response.headers.get("cache-control")!, /no-store/);
  if (path !== "/views/redeem") assert.equal(response.headers.get("set-cookie"), null);
  const json = expected === 204 ? {} : await response.json();
  return { data: json.data, cookie: response.headers.get("set-cookie") };
}

async function register() {
  const email = randomUUID() + "@example.invalid";
  const { data: guest } = await call("/bootstrap", install);
  const { data: member } = await call(
    "/auth/email",
    { mode: "signup", name: "합성", email, password, consents },
    guest.access,
  );
  const principal = await mobilePrincipal(request("/me", undefined, member.access), db, "dev");
  assert.ok(principal?.userId);
  return { email, member, guest, userId: principal.userId };
}

test("이메일 가입 훅과 이전 계정 로그인, 회전 유실·탈취 및 설치 세대 폐기", async () => {
  const { userId, guest, email, member } = await register();
  await call("/me", undefined, guest.access, 401);
  const { data: me } = await call("/me", undefined, member.access);
  assert.deepEqual([me.name, me.email, me.band], ["합성", email, null]);
  assert.equal((await db.select().from(session).where(eq(session.userId, userId))).length, 0);
  assert.equal(
    (
      await db
        .select()
        .from(pointTransactions)
        .where(and(eq(pointTransactions.userId, userId), eq(pointTransactions.type, "signup")))
    ).length,
    1,
  );
  const refresh = { rotationKey: randomUUID(), refresh: member.refresh, installProof: guest.installProof };
  await call("/auth/refresh", { ...refresh, installProof: opaque() }, undefined, 401);
  const { data: rotated } = await call("/auth/refresh", refresh);
  assert.deepEqual((await call("/auth/refresh", refresh)).data, rotated);
  await call("/auth/refresh", { ...refresh, rotationKey: randomUUID() }, undefined, 401);
  await call("/me", undefined, rotated.access, 401);
  const { data: next } = await call("/bootstrap", { ...install, installProof: guest.installProof });
  await call("/auth/email", { mode: "login", email, password: opaque() }, next.access, 403);
  const { data: loggedIn } = await call("/auth/email", { mode: "login", email, password }, next.access);
  assert.equal((await mobilePrincipal(request("/me", undefined, loggedIn.access), db, "dev"))?.userId, userId);
  assert.equal(await mobilePrincipal(request("/me", undefined, loggedIn.access), db, "beta"), null);
  await call("/auth/revoke", { revokeToken: loggedIn.revokeToken }, undefined, 204);
  await call("/auth/revoke", { revokeToken: loggedIn.revokeToken }, undefined, 204);
  await call("/me", undefined, loggedIn.access, 401);
});

test("뷰 일회권·출처·nonce·CSRF·이중 인증과 계정 전환 검증", async () => {
  const { member, guest } = await register();
  const { data: view } = await call("/views", { screen: "room", params: { roomId: randomUUID() }, nonce }, member.access);
  const redeem = { ticket: view.ticket, nonce };
  await call("/views/redeem", redeem, undefined, 410, { origin: "https://wrong.invalid" });
  await call("/views/redeem", { ...redeem, nonce: opaque() }, undefined, 410, { origin });
  const { data, cookie } = await call("/views/redeem", redeem, undefined, 200, { origin });
  assert.match(cookie!, /HttpOnly; SameSite=Strict/);
  await call("/views/redeem", redeem, undefined, 410, { origin });
  const headers = { cookie: cookie!.split(";")[0], origin };
  await call("/me", undefined, member.access, 401, headers);
  await call("/me", undefined, undefined, 200, headers);
  const age = { band: "15_18", rev: 0 };
  await call("/me/age", age, undefined, 401, headers);
  await call("/me/age", age, undefined, 200, { ...headers, "x-csrf": data.csrf });
  await call("/bootstrap", { ...install, installProof: guest.installProof });
  await call("/me", undefined, undefined, 401, headers);
  await call("/me", undefined, member.access, 401);
});

test("Android는 AI 기능을 동의 없이 쓰고 iOS는 동의해야 쓰며, 끈 기능은 둘 다 막고 광고 알림은 동의한 회차만 유효하다", async () => {
  const { member, userId } = await register();
  assert.equal(await mobileGate(db, userId), "age_required");
  await call("/me/age", { band: "under15", rev: 0 }, member.access);
  await call("/me/age", { band: "19_plus", rev: 1 }, member.access, 409);
  await db.update(user).set({ creatorVerifiedAt: new Date(), birthDate: "1999-01-01" }).where(eq(user.id, userId));
  assert.equal(await mobileGate(db, userId), "age_required");
  await db.update(user).set({ adultVerifiedAt: new Date() }).where(eq(user.id, userId));
  assert.equal(await mobileGate(db, userId), null);
  for (const topic of ["chat_memory", "image", "voice"] as const) {
    assert.equal(await mobileGate(db, userId, topic, "android"), null);
    assert.equal(await mobileGate(db, userId, topic, "ios"), "consent_required");
  }
  const consents = await getConsents(db, userId, "android");
  const [chat, , , ad, night] = consents;
  // 이미 배포된 앱은 chat_memory가 allow이면 동의 화면을 건너뛴다. 동의한 적이 없으므로 기록은 남기지 않는다.
  assert.deepEqual(consents.map((v) => [v.action, v.rev]), [["allow", 0], ["allow", 0], ["allow", 0], [null, 0], [null, 0]]);
  assert.deepEqual((await getConsents(db, userId, "ios")).map((v) => v.action), [null, null, null, null, null]);
  assert.equal(await db.$count(consentEvents, eq(consentEvents.userId, userId)), 0);
  await call("/consents/chat_memory", { manifestHash: opaque(), action: "allow", rev: 0 }, member.access, 409);
  const input = { manifestHash: chat.manifestHash, action: "allow", rev: 0 };
  await call("/consents/chat_memory", input, member.access);
  await call("/consents/chat_memory", input, member.access);
  for (const platform of ["android", "ios"] as const) assert.equal(await mobileGate(db, userId, "chat_memory", platform), null);
  await setConsent(db, userId, "chat_memory", { ...input, action: "revoke", rev: 1 }, "web");
  for (const platform of ["android", "ios"] as const) {
    assert.equal(await mobileGate(db, userId, "chat_memory", platform), "consent_required");
    assert.equal((await getConsents(db, userId, platform))[0].action, "revoke");
  }
  assert.equal((await db.select().from(consentEvents).where(eq(consentEvents.userId, userId))).length, 2);
  // 안내 문구가 바뀌어도 전에 끈 기능은 꺼진 채로 둔다. 전에 동의한 기능은 Android에서 그대로 켜 두고 iOS에서는 다시 묻는다.
  const [{ subject }] = await db.select({ subject: consentEvents.subject }).from(consentEvents).where(eq(consentEvents.userId, userId));
  for (const [topic, action] of [["voice", "revoke"], ["image", "allow"]] as const) {
    const old = { hash: "old-" + topic, topic, copyVersion: "old", recipients: ["이전 업체"], purposes: [], fields: [] };
    await db.insert(consentManifests).values(old);
    const [event] = await db.insert(consentEvents)
      .values({ userId, subject, topic, action, channel: "native", seq: 1, manifestHash: old.hash }).returning({ id: consentEvents.id });
    await db.insert(consentHeads).values({ userId, topic, eventId: event.id, seq: 1 });
  }
  for (const platform of ["android", "ios"] as const) assert.equal(await mobileGate(db, userId, "voice", platform), "consent_required");
  assert.equal(await mobileGate(db, userId, "image", "android"), null);
  assert.equal(await mobileGate(db, userId, "image", "ios"), "consent_required");
  const allowNight = { ...input, manifestHash: night.manifestHash };
  const allowAd = { ...input, manifestHash: ad.manifestHash };
  await call("/consents/night", allowNight, member.access, 409);
  await call("/consents/ad", allowAd, member.access);
  await call("/consents/night", allowNight, member.access);
  assert.equal(await hasConsent(db, userId, "night"), true);
  await db.transaction((tx) => revokePushConsent(tx, userId, 1));
  assert.equal(await hasConsent(db, userId, "night"), false);
  await call("/consents/ad", { ...allowAd, rev: 2 }, member.access);
  await db.transaction((tx) => revokePushConsent(tx, userId, 1));
  assert.equal(await hasConsent(db, userId, "ad"), true);
  assert.equal(await hasConsent(db, userId, "night"), false);
});

test("메일 발송 없이 Better Auth 비밀번호 재설정 후 다른 설치의 세션까지 폐기", async () => {
  const { userId, email, member } = await register();
  const { data: guest } = await call("/bootstrap", install);
  await call("/auth/email", { mode: "reset", email: "unknown@example.invalid" }, guest.access, 202);
  let token = "";
  await resetSink.run(
    (value) => {
      token = value;
    },
    () => call("/auth/email", { mode: "reset", email }, guest.access, 202),
  );
  assert.ok(token);
  const { auth } = await import("@/lib/auth");
  await auth.api.resetPassword({ body: { token, newPassword: opaque() } });
  await call("/me", undefined, member.access, 401);
  assert.equal((await db.select().from(mobileSessions).where(eq(mobileSessions.userId, userId))).length, 0);
});

test("탈퇴는 동일 사용자·설치·사유의 재인증을 요구하고 철회 후에도 광고와 세션을 복원하지 않는다", async () => {
  const { member, email, userId } = await register();
  await db.update(user).set({ stars: 54000 }).where(eq(user.id, userId));
  const info = (await call("/me/withdrawal", undefined, member.access)).data;
  assert.ok(!("stars" in info) && !("payouts" in info));
  const notice = { "x-withdrawal-info": "2" };
  const current = (await call("/me/withdrawal", undefined, member.access, 200, notice)).data;
  assert.equal(current.stars, 54000);
  assert.deepEqual(Object.keys(current).sort(), [...Object.keys(info), "stars"].sort());
  assert.ok(info.contactEmail);
  assert.equal(info.requestedAt, null);
  const ad = (await getConsents(db, userId)).find((a) => a.topic === "ad")!;
  await call("/consents/ad", { manifestHash: ad.manifestHash, action: "allow", rev: ad.rev }, member.access);
  const { data: guest } = await call("/bootstrap", install);
  const login = { email, password, mode: "login" };
  const { data: other } = await call("/auth/email", login, guest.access);
  const reason = "시험 종료";
  const { data: auth } = await call("/auth/reauth", { purpose: "withdrawal", password, reason }, member.access);
  const confirmed = { reason, reauth: auth.reauth };
  await call("/me/withdrawal", confirmed, other.access, 403);
  await call("/me/withdrawal", { ...confirmed, reason: "" }, member.access, 403);
  const { data: pending } = await call("/me/withdrawal", confirmed, member.access);
  assert.equal(Date.parse(pending.deadline) - Date.parse(pending.requestedAt), 30 * 86_400_000);
  await call("/me", undefined, other.access, 401);
  await call("/me", undefined, member.access, 401);
  const { data: returning } = await call("/bootstrap", install);
  const { data: waiting } = await call("/auth/email", login, returning.access);
  assert.equal(waiting.scope, "withdrawal");
  await call("/me", undefined, waiting.access, 403);
  const rights = (await call("/withdrawal", undefined, waiting.access)).data;
  assert.ok(!("stars" in rights) && !("payouts" in rights));
  const after = (await call("/withdrawal", undefined, waiting.access, 200, notice)).data;
  assert.deepEqual(after, { ...rights, stars: 54000 });
  assert.equal(rights.deadline, pending.deadline);
  const { data: restore } = await call("/auth/reauth", { purpose: "restore", password }, waiting.access);
  await call("/withdrawal/restore", { reauth: restore.reauth }, waiting.access);
  await call("/me", undefined, waiting.access, 401);
  assert.equal((await db.select().from(user).where(eq(user.id, userId)))[0].stars, 54000);
  assert.equal(await hasConsent(db, userId, "ad"), false);
});

test("모의 카카오·Google·Apple 세션 교환은 설치·제공자·PKCE·state를 대조하고 기존 한 회원만 쓴다", async () => {
  const { userId } = await register();
  const { data: foreign } = await call("/bootstrap", install);
  for (const provider of ["kakao", "google", "apple"]) {
    await db.insert(account).values({ id: randomUUID(), userId, providerId: "mock:" + provider, accountId: "local-reader" });
    const { data: guest } = await call("/bootstrap", install);
    const verifier = opaque(),
      state = opaque();
    const start = { provider, challenge: digest(verifier), state };
    const { data: cancelled } = await call("/auth/start", start, guest.access);
    const decision = { flow: cancelled.flow, provider, decision: "approve" };
    await call("/auth/simulate", { ...decision, decision: "cancel" }, guest.access);
    await call("/auth/simulate", decision, guest.access, 410);
    const { data: previous } = await call("/auth/start", start, guest.access);
    await call(
      "/auth/simulate",
      { ...decision, flow: previous.flow, provider: provider === "apple" ? "google" : "apple" },
      guest.access,
      410,
    );
    const { data: login } = await call("/auth/start", start, guest.access);
    const { data: callback } = await call("/auth/simulate", { ...decision, flow: login.flow }, guest.access);
    const exchange = { flow: login.flow, code: callback.code, state, verifier };
    await call("/auth/exchange", exchange, foreign.access, 410);
    await call("/auth/exchange", { ...exchange, state: opaque() }, guest.access, 410);
    await call("/auth/exchange", { ...exchange, verifier: opaque() }, guest.access, 410);
    await call("/auth/exchange", { ...exchange, flow: previous.flow }, guest.access, 410);
    const { data: token } = await call("/auth/exchange", exchange, guest.access);
    assert.equal((await mobilePrincipal(request("/me", undefined, token.access), db, "dev"))?.userId, userId);
    await call("/auth/exchange", exchange, guest.access, 401);
  }
  assert.equal(
    (
      await db
        .select()
        .from(pointTransactions)
        .where(and(eq(pointTransactions.userId, userId), eq(pointTransactions.type, "signup")))
    ).length,
    1,
  );
});

test("모의 본인확인 결과는 계정과 세대에 귀속되고 나이 확인은 성인 설정과 분리된다", async () => {
  const { member, userId } = await register();
  const { member: another } = await register();
  await db.insert(account).values({ id: randomUUID(), userId, providerId: "mock:identity", accountId: "local-reader" });
  const verifier = opaque();
  const age = { purpose: "app_age", challenge: digest(verifier) };
  const { data: expired } = await call("/identity/start", age, member.access);
  const decision = { verifier, decision: "approve" };
  await db
    .update(mobileTickets)
    .set({ expiresAt: new Date(0) })
    .where(eq(mobileTickets.digest, digest(expired.flow)));
  await call("/identity/" + expired.flow + "/complete", decision, member.access, 410);
  const { data } = await call("/identity/start", age, member.access);
  const path = "/identity/" + data.flow + "/complete";
  await call(path, decision, another.access, 410);
  await call(path, { ...decision, verifier: opaque() }, member.access, 410);
  await call(path, { ...decision, di: "untrusted" }, member.access, 400);
  assert.equal((await call(path, decision, member.access)).data.result, "verified");
  assert.equal((await call(path, decision, member.access)).data.result, "verified");
  assert.equal((await call("/me", undefined, member.access)).data.rev, 1);
  const [me] = await db.select().from(user).where(eq(user.id, userId));
  assert.equal(me.adultVerifiedAt, null);
  assert.equal(me.creatorVerifiedAt, null);
  assert.equal(me.showAdult, false);
  const { data: creator } = await call("/identity/start", { ...age, purpose: "creator" }, member.access);
  await call("/identity/" + creator.flow + "/complete", decision, member.access);
  assert.ok((await db.select().from(user).where(eq(user.id, userId)))[0].creatorVerifiedAt);
});

test("신고한 만 19세는 더 높은 플랫폼 제한의 증빙이 될 수 없고 모의 만 14세 확인 뒤 활동이 막힌다", async () => {
  const { member, userId } = await register();
  await db.insert(account).values({ id: randomUUID(), userId, providerId: "mock:identity", accountId: "minor-trial" });
  await call("/me/age", { band: "19_plus", rev: 0 }, member.access);
  assert.equal(await mobileGate(db, userId, undefined, undefined, 19), "age_required");
  const verifier = opaque();
  const { data } = await call("/identity/start", { purpose: "creator", challenge: digest(verifier) }, member.access);
  const result = await call("/identity/" + data.flow + "/complete", { verifier, decision: "approve" }, member.access);
  assert.equal(result.data.result, "minor");
  assert.equal(await mobileGate(db, userId), "age_required");
  await call("/me/age", { band: "19_plus", rev: 2 }, member.access, 409);
  assert.equal((await db.select().from(user).where(eq(user.id, userId)))[0].creatorVerifiedAt, null);
});

test("웹 비밀번호 변경 시 사용자가 다른 기기에서 로그아웃을 선택하면 앱도 폐기한다", async () => {
  const { auth } = await import("@/lib/auth");
  const web = process.env.BETTER_AUTH_URL!;
  for (const revokeOtherSessions of [false, true]) {
    const { email, member } = await register();
    const post = (path: string, input: unknown, cookie = "") =>
      auth.handler(
        new Request(web + "/api/auth/" + path, {
          method: "POST",
          headers: { origin: web, cookie, "content-type": "application/json" },
          body: JSON.stringify(input),
        }),
      );
    const login = await post("sign-in/email", { email, password });
    assert.equal(login.status, 200);
    const cookie = login.headers
      .getSetCookie()
      .map((c) => c.split(";")[0])
      .join("; ");
    const change = await post(
      "change-password",
      { currentPassword: password, newPassword: opaque(), revokeOtherSessions },
      cookie,
    );
    assert.equal(change.status, 200);
    await call("/me", undefined, member.access, revokeOtherSessions ? 401 : 200);
  }
});

test("시험 환경은 미판정 DB와 실제 발신 설정을 거부한다", async () => {
  const { local } = await import("../../../../scripts/mobile/local");
  const { trialAvailable } = await import("./trial");
  const { mobileEnvironment } = await import("@/db/schema");
  process.env.MOBILE_CONFIG = JSON.stringify(local);
  try {
    assert.equal(await trialAvailable(), false);
    await db.insert(mobileEnvironment).values({ realm: local.realm, dbId: local.dbId });
    assert.equal(await trialAvailable(), true);
    process.env.VENICE_API_KEY = "fixture-forbidden";
    assert.equal(await trialAvailable(), false);
  } finally {
    delete process.env.VENICE_API_KEY;
    delete process.env.MOBILE_CONFIG;
  }
});

test("심사 전용 이메일은 웹·모바일 일반 가입과 이메일 재설정에 쓸 수 없다", async () => {
  const { auth } = await import("@/lib/auth");
  const email = "reader@REVIEW.AREUN.AI";
  const origin = process.env.BETTER_AUTH_URL!;
  for (const path of ["sign-up/email", "request-password-reset"]) {
    const response = await auth.handler(new Request(origin + "/api/auth/" + path, {
      method: "POST", headers: { "content-type": "application/json", origin },
      body: JSON.stringify(path === "sign-up/email" ? { email, name: "합성", password } : { email }),
    }));
    assert.equal(response.status, 403);
  }
  const { data: guest } = await call("/bootstrap", install);
  await call("/auth/email", { mode: "signup", email, name: "합성", password, consents }, guest.access, 403);
  await call("/auth/email", { mode: "reset", email }, guest.access, 403);
  assert.equal(await db.$count(user, eq(user.email, email.toLowerCase())), 0);
});
