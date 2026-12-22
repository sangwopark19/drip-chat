import assert from "node:assert/strict";
import { afterEach, beforeEach, test, type TestContext } from "node:test";
import { fcmCredentials, playPublisherToken } from "./google-identity";
import { authorization, deliver, enabled } from "./push-provider";

const team = "sangwopark19icons-1055s-projects";
const claims = {
  iss: `https://oidc.vercel.com/${team}`,
  aud: `https://vercel.com/${team}`,
  sub: `owner:${team}:project:drip-chat:environment:production`,
  owner_id: "team_00zP8uS9QBPJ8nqIWMLZNRG4",
  project_id: "prj_JyfFtj6BV2IbNdhLDV6PcqV7iLuQ",
  environment: "production",
};
function synthetic(overrides: Record<string, string> = {}) {
  const part = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  return [part({ alg: "RS256" }), part({ ...claims, exp: Math.floor(Date.now() / 1000) + 3600, ...overrides }), "fixture"].join(".");
}

const original = process.env;
beforeEach(() => {
  process.env = { ...original, VERCEL: "1", VERCEL_ENV: "production", MOBILE_PUSH_ENABLED: "android", VERCEL_OIDC_TOKEN: synthetic() };
  delete process.env.VERCEL_OIDC_TOKEN_FILE;
});
afterEach(() => { process.env = original; });

const exchange = { access_token: "fixture-federated", issued_token_type: "urn:ietf:params:oauth:token-type:access_token" };
const grant = (ttl: number) => ({ accessToken: "fixture-fcm", expireTime: new Date(Date.now() + ttl * 1000).toISOString() });

function mockGoogle(t: TestContext, ...responses: Response[]) {
  const calls: Request[] = [];
  t.mock.method(globalThis, "fetch", async (url: string | URL | Request, init?: RequestInit) => {
    calls.push(new Request(url, init));
    const next = responses.shift();
    if (!next) throw Error("unexpected_request");
    return next;
  });
  return calls;
}

test("개발·미리보기와 운영 중지 상태에서 Android 인증과 전송을 모두 차단한다", async (t) => {
  const calls = mockGoogle(t);
  for (const [host, env, flag] of [
    ["0", "production", "android"], ["1", "development", "android"],
    ["1", "preview", "android"], ["1", "production", "ios"],
  ]) {
    Object.assign(process.env, { VERCEL: host, VERCEL_ENV: env, MOBILE_PUSH_ENABLED: flag });
    assert.equal(enabled("android"), false);
    assert.equal(enabled("ios"), flag === "ios");
    await assert.rejects(authorization("android"), { message: "push_disabled" });
    await assert.rejects(deliver("android", "fixture", "x".repeat(80), { deliveryId: "test", kind: "reply" }), { message: "push_disabled" });
  }
  assert.equal(calls.length, 0);
});

test("OIDC가 없거나 팀·프로젝트·환경·발급자·대상·주체가 다르면 교환하지 않는다", async (t) => {
  const calls = mockGoogle(t);
  delete process.env.VERCEL_OIDC_TOKEN;
  await assert.rejects(authorization("android"), { message: "push_auth" });
  for (const field of Object.keys(claims)) {
    process.env.VERCEL_OIDC_TOKEN = synthetic({ [field]: "preview" });
    await assert.rejects(authorization("android"), { message: "push_auth" });
  }
  assert.equal(calls.length, 0);
});

test("교환 거부, 잘못된 응답, 만료 임박 토큰은 저장하지 않고 오류에서 공급자 정보를 제거한다", async (t) => {
  const denied = () => new Response("fixture-private-detail", { status: 403 });
  const calls = mockGoogle(t, denied(), Response.json({ ...exchange, issued_token_type: "unexpected" }),
    Response.json(exchange), denied(), Response.json(exchange), Response.json(grant(30)));
  for (const count of [1, 2, 4, 6]) {
    await assert.rejects(authorization("android"), { message: "push_auth" });
    assert.equal(calls.length, count);
  }
});

test("서비스 계정이 긴 만료 시각을 반환해도 재사용 기한은 9분을 넘지 않는다", async (t) => {
  mockGoogle(t, Response.json(exchange), Response.json(grant(3600)));
  const { until } = await fcmCredentials();
  assert.ok(until <= Math.floor(Date.now() / 1000) + 540);
});

test("운영 주체의 인증을 교환하고 발송 전용 토큰만 재사용한다", async (t) => {
  const calls = mockGoogle(t, Response.json(exchange), Response.json(grant(600)), Response.json({ name: "fixture" }));
  const auth = await authorization("android");
  assert.equal(auth, "fixture-fcm");
  assert.equal(await authorization("android"), auth);
  const item = { deliveryId: "fixture-id", kind: "reply" } as const;
  assert.equal(await deliver("android", auth, "x".repeat(80), item), "sent");
  assert.equal(calls.length, 3);
  const [sts, iam, fcm] = calls;
  assert.ok(calls.every((r) => r.method === "POST" && r.redirect === "error"));
  assert.equal(sts.cache, "no-store");
  assert.equal(sts.url, "https://sts.googleapis.com/v1/token");
  assert.equal(sts.headers.has("authorization"), false);
  assert.deepEqual(Object.fromEntries(new URLSearchParams(await sts.text())), {
    audience: "//iam.googleapis.com/projects/209986261157/locations/global/workloadIdentityPools/areun-fcm-prod/providers/vercel-prod",
    grant_type: "urn:ietf:params:oauth:grant-type:token-exchange",
    requested_token_type: exchange.issued_token_type,
    scope: "https://www.googleapis.com/auth/cloud-platform",
    subject_token_type: "urn:ietf:params:oauth:token-type:jwt",
    subject_token: process.env.VERCEL_OIDC_TOKEN,
  });
  assert.equal(iam.cache, "no-store");
  assert.equal(iam.url, "https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/areun-fcm-sender@areun-mobile.iam.gserviceaccount.com:generateAccessToken");
  assert.equal(iam.headers.get("authorization"), "Bearer fixture-federated");
  assert.deepEqual(await iam.json(), { scope: ["https://www.googleapis.com/auth/firebase.messaging"], lifetime: "600s" });
  assert.equal(fcm.url, "https://fcm.googleapis.com/v1/projects/areun-mobile/messages:send");
  assert.equal(fcm.headers.get("authorization"), "Bearer fixture-fcm");
  const { message } = await fcm.json();
  assert.deepEqual(message.data, { body: JSON.stringify(item) });
  assert.deepEqual(message.notification, { title: "아른", body: "답변이 도착했어요." });
  process.env.VERCEL_ENV = "preview";
  await assert.rejects(authorization("android"), { message: "push_disabled" });
});

test("Play 주문 인증은 운영의 전용 계정만 허용하며 발송 계정이나 장기 키를 사용하지 않는다", async (t) => {
  const calls = mockGoogle(t);
  for (const account of ["", "areun-fcm-sender@areun-mobile.iam.gserviceaccount.com", '{"private_key":"fixture"}']) {
    process.env.MOBILE_PLAY_PUBLISHER = account;
    await assert.rejects(playPublisherToken(), { message: "store_disabled" });
  }
  process.env.MOBILE_PLAY_PUBLISHER = "areun-play-publisher@areun-mobile.iam.gserviceaccount.com";
  process.env.VERCEL_ENV = "preview";
  await assert.rejects(playPublisherToken(), { message: "store_disabled" });
  process.env.VERCEL_ENV = "production";
  process.env.VERCEL_OIDC_TOKEN = synthetic({ project_id: "other" });
  await assert.rejects(playPublisherToken(), { message: "store_provider" });
  assert.equal(calls.length, 0);
});
