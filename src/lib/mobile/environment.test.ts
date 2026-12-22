import assert from "node:assert/strict";
import { test } from "node:test";
import { openMobile, validateMobile, localServerConfig } from "./environment";

const dev = {
  realm: "dev",
  host: "127.0.0.1:3817",
  dbId: "99275a6b-399b-461b-832c-7d62db119161",
  bucket: "mobile-local",
  appId: "ai.areun.mobile.dev",
  authIssuer: "local-v1",
  paymentMode: "mock",
  pushProject: "mock",
  emailMode: "sink",
  aiPool: "mock",
};
const beta = {
  realm: "beta",
  host: "mobile.beta.invalid",
  dbId: "ea091c77-4b33-4ae6-81a8-9acbdeb7aec2",
  bucket: "mobile-beta",
  appId: "ai.areun.mobile.beta",
  authIssuer: "beta-v1",
  paymentMode: "sandbox",
  pushProject: "beta-only",
  emailMode: "allowlist",
  aiPool: "trial",
};
test("개발과 베타 설정을 검증하고 설정을 복사해 동결한다", () => {
  for (const config of [dev, beta]) {
    const result = validateMobile(config);
    assert.deepEqual(result, config);
    assert.notEqual(result, config);
    assert.ok(Object.isFrozen(result));
  }
});
test("누락·교차·미지의 입력은 연결 전 필드명만 반환한다", async () => {
  let calls = 0;
  for (const key of Object.keys(beta)) {
    for (const value of ["production-private", undefined]) {
      await assert.rejects(
        openMobile({ ...beta, [key]: value }, async () => {
          calls++;
          return null;
        }),
        { message: key },
      );
    }
  }
  assert.throws(() => validateMobile({ ...dev, "private-key": "bad" }), { message: "config" });
  assert.throws(() => validateMobile(null), { message: "config" });
  assert.equal(calls, 0);
});
test("업무 쿼리 전에 실제 DB 표식을 비교한다", async () => {
  for (const marker of [null, beta, { ...dev, realm: "beta" }]) {
    await assert.rejects(
      openMobile(dev, async () => marker),
      { message: "dbId" },
    );
  }
  assert.deepEqual(await openMobile(dev, async () => dev), dev);
});
test("실행 환경의 DB·스토리지·발신 키 혼입과 다른 호스트를 거절한다", () => {
  const env = { MOBILE_CONFIG: JSON.stringify(dev), PGLITE_DIR: ".data/mobile-dev" };
  assert.deepEqual(localServerConfig(env, dev.host), dev);
  for (const key of [
    "DATABASE_URL",
    "VENICE_API_KEY",
    "MAIL_FROM",
    "FIRSTPAY_ENV",
    "SUPABASE_URL",
    "VERCEL",
    "PGLITE_DIR",
    "STORAGE_DRIVER",
    "STORAGE_LOCAL_DIR",
    "NEXT_PUBLIC_APP_URL",
    "NEXT_PUBLIC_KAKAO_JAVASCRIPT_KEY",
    "CRON_SECRET",
    "MARKETING_FEED_SECRET",
    "AX_SYNC_SECRET",
    "VERCEL_ENV",
    "RESEND_API_KEY",
    "DISCORD_DEV_NOTES_WEBHOOK_URL",
    "BETTER_AUTH_URL",
  ]) {
    assert.throws(() => localServerConfig({ ...env, [key]: "private" }, dev.host), { message: "config" });
  }
  assert.deepEqual(localServerConfig({ ...env, STORAGE_LOCAL_DIR: ".data/mobile-uploads" }, dev.host), dev);
  assert.throws(() => localServerConfig({ ...env, NODE_ENV: "production" }, dev.host));
  assert.throws(() => localServerConfig(env, "areun.ai"));
});

test("운영 프로필은 정식 도메인·발급자·프로젝트·DB 풀러와 동의 설정을 검증한다", async () => {
  const { deploymentConfig } = await import("./environment");
  const prod = {
    realm: "prod", host: "m.areun.ai", dbId: "babe5a79-c252-4ea2-b060-124a12894d11", bucket: "mobile-private",
    appId: "ai.areun.mobile", authIssuer: "areun-v1", paymentMode: "live", pushProject: "areun-mobile", emailMode: "live", aiPool: "live",
  };
  const env = {
    VERCEL_ENV: "production", VERCEL: "1", NODE_ENV: "production", BETTER_AUTH_URL: "https://areun.ai",
    STORAGE_DRIVER: "supabase", MOBILE_STORAGE_BUCKET: prod.bucket, MOBILE_MIN_AGE: "15", MOBILE_AUTH_ENABLED: "true",
    ENABLE_MOCK_PAYMENTS: "false", SUPABASE_URL: "https://utgemtckjvoozibmttai.supabase.co",
    MOBILE_CONFIG: JSON.stringify(prod), BETTER_AUTH_SECRET: "x".repeat(32),
    DATABASE_URL: "postgresql://postgres.utgemtckjvoozibmttai:" + "synthetic@aws-0-ap-northeast-2.pooler.supabase.com:6543/postgres",
  };
  assert.deepEqual(deploymentConfig(env, prod.host), prod);
  const launch = { ...env, MOBILE_CONFIG: undefined, MOBILE_MIN_AGE: "19",
    MOBILE_PRELAUNCH_CONFIG: env.MOBILE_CONFIG, MOBILE_REVIEW_DATABASE_URL: "separate" };
  assert.deepEqual(deploymentConfig(launch, prod.host), prod);
  for (const change of [
    { MOBILE_CONFIG: env.MOBILE_CONFIG }, { VERCEL_ENV: "preview" }, { NODE_ENV: "development" },
    { MOBILE_MIN_AGE: "15" }, { MOBILE_REVIEW_DATABASE_URL: undefined }, { MOBILE_AI_ENABLED: "true" },
    { MOBILE_PUSH_ENABLED: "ios" }, { MOBILE_PRELAUNCH_CONFIG: JSON.stringify(dev) },
  ]) assert.throws(() => deploymentConfig({ ...launch, ...change }, prod.host));
  assert.throws(() => deploymentConfig(env, "areun.ai"));
  for (const key of Object.keys(env)) assert.throws(() => deploymentConfig({ ...env, [key]: undefined }, prod.host));
  for (const key of Object.keys(prod)) {
    const config = JSON.stringify({ ...prod, [key]: dev[key as keyof typeof dev] });
    assert.throws(() => deploymentConfig({ ...env, MOBILE_CONFIG: config }, prod.host));
  }
});
