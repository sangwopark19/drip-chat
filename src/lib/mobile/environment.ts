import "server-only";

const realms = {
  dev: {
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
  },
  prod: {
    realm: "prod",
    host: "m.areun.ai",
    dbId: "babe5a79-c252-4ea2-b060-124a12894d11",
    bucket: "mobile-private",
    appId: "ai.areun.mobile",
    authIssuer: "areun-v1",
    paymentMode: "live",
    pushProject: "areun-mobile",
    emailMode: "live",
    aiPool: "live",
  },
  beta: {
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
  },
} as const;
export type MobileConfig = (typeof realms)[keyof typeof realms];

export function validateMobile(input: unknown): MobileConfig {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw Error("config");
  const values = input as Record<string, unknown>;
  if (values.realm !== "dev" && values.realm !== "beta" && values.realm !== "prod") throw Error("realm");
  const expected = realms[values.realm];
  for (const [field, value] of Object.entries(expected)) {
    if (!Object.hasOwn(input, field) || values[field] !== value) throw Error(field);
  }
  if (Object.keys(input).length !== Object.keys(expected).length) throw Error("config");
  return Object.freeze({ ...expected });
}

export async function openMobile(input: unknown, readMarker: () => Promise<{ realm: string; dbId: string } | null>) {
  const config = validateMobile(input);
  const marker = await readMarker();
  if (marker?.realm !== config.realm || marker.dbId !== config.dbId) throw Error("dbId");
  return config;
}

// 개발 서버에서는 운영·시험 공급자 자격을 함께 읽을 수 없다.
export function localServerConfig(env: Record<string, string | undefined>, host: string | null) {
  let input: unknown;
  try {
    input = JSON.parse(env.MOBILE_CONFIG ?? "");
  } catch {
    throw Error("config");
  }
  const config = validateMobile(input);
  if (env.NODE_ENV === "production" || config.realm !== "dev" || config.host !== host) throw Error("host");
  if (env.PGLITE_DIR !== ".data/mobile-dev" && env.PGLITE_DIR !== "memory://") throw Error("config");
  if (env.BETTER_AUTH_URL && env.BETTER_AUTH_URL !== "http://localhost:3817") throw Error("config");
  if (env.STORAGE_LOCAL_DIR && env.STORAGE_LOCAL_DIR !== ".data/mobile-uploads") throw Error("config");
  const external =
    /^(DATABASE_URL|VERCEL|CRON_SECRET|AD_SPEND_|AX_SYNC_|MARKETING_FEED_|NEXT_PUBLIC_APP_URL|NEXT_PUBLIC_KAKAO_|STORAGE_DRIVER|SUPABASE_|S3_|R2_|VENICE_|OPENAI_|RESEND_|MAIL_|FIRSTPAY_|TOSS_|DISCORD_|NICE_|IDENTITY_|APPLE_|GOOGLE_|KAKAO_|FCM_|APNS_|AWS_|BETTER_AUTH_TRUSTED_ORIGINS)/;
  if (Object.keys(env).some((key) => external.test(key) && env[key])) throw Error("config");
  return config;
}

export function deploymentConfig(env: Record<string, string | undefined>, host: string | null) {
  if (env.NODE_ENV !== "production") {
    if (env.MOBILE_PRELAUNCH_CONFIG) throw Error("deployment");
    return localServerConfig(env, host);
  }
  if (env.MOBILE_PRELAUNCH_CONFIG && (env.MOBILE_CONFIG || env.MOBILE_MIN_AGE !== "19" ||
    env.MOBILE_PUSH_ENABLED || env.MOBILE_AI_ENABLED === "true" || !env.MOBILE_REVIEW_DATABASE_URL))
    throw Error("deployment");
  const config = validateMobile(JSON.parse(env.MOBILE_PRELAUNCH_CONFIG || env.MOBILE_CONFIG || "{}"));
  if (config.realm !== "prod" || host !== config.host || env.VERCEL_ENV !== "production" ||
      env.VERCEL !== "1" || env.BETTER_AUTH_URL !== "https://areun.ai" ||
      env.STORAGE_DRIVER !== "supabase" || env.MOBILE_STORAGE_BUCKET !== config.bucket ||
      env.SUPABASE_URL !== "https://utgemtckjvoozibmttai.supabase.co" ||
      env.PGLITE_DIR || env.STORAGE_LOCAL_DIR || env.ENABLE_MOCK_PAYMENTS !== "false" ||
      !["15","19"].includes(env.MOBILE_MIN_AGE ?? "") || env.MOBILE_AUTH_ENABLED !== "true" ||
      (env.BETTER_AUTH_SECRET?.length ?? 0) < 32) throw Error("deployment");
  const db = new URL(env.DATABASE_URL ?? "");
  if (!["postgres:", "postgresql:"].includes(db.protocol) || db.hostname !== "aws-0-ap-northeast-2.pooler.supabase.com" ||
      db.port !== "6543" || db.username !== "postgres.utgemtckjvoozibmttai" || db.pathname !== "/postgres" || !db.password)
    throw Error("database");
  return config;
}

export async function serverConfig(host: string | null) {
  const config = deploymentConfig(process.env, host);
  return openMobile(config, async () => {
    const { db } = await import("@/db");
    const { mobileEnvironment } = await import("@/db/mobile");
    return (await db.select().from(mobileEnvironment))[0];
  });
}

export function internalConfig() {
  return serverConfig(process.env.NODE_ENV === "production" ? realms.prod.host : realms.dev.host);
}
