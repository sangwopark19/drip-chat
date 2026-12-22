import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { eq } from "drizzle-orm";
import { runReview, schema, type Database } from "@/db";
import { mobileConsentScope } from "../ai-policy";
import { getAge } from "./consent";
import { emailAuth } from "./email";
import { isReviewEmail } from "./review-domain";
import { reviewProof } from "../review-scope";
import { issueGuest, mobilePrincipal, opaque, rotate } from "./session";
import { reviewSeedPlan, seedReviewFixtures } from "../../../../scripts/mobile/review-fixtures";

const ids = Array.from({ length: 3 }, () => randomUUID());
const credentials = ids.map(() => ({ email: opaque().toLowerCase() + "@review.areun.ai", password: opaque() }));
const env = {
  MOBILE_REVIEW_USER_IDS: JSON.stringify(ids),
  MOBILE_REVIEW_CREDENTIALS: JSON.stringify(credentials),
  MOBILE_REVIEW_DATABASE_URL:
    "postgres://postgres.aaaaaaaaaaaaaaaaaaaa:fixture@aws-0-ap-northeast-2.pooler.supabase.com:6543/postgres",
  MOBILE_REVIEW_MODEL: JSON.stringify({ id: "review-illustration", cost: 60 }),
  MOBILE_REVIEW_IMAGE_MODEL: JSON.stringify({ id: "review-scene", cost: 50, sizing: "aspect" }),
  MOBILE_AI_POLICY: JSON.stringify({ chat: "review-illustration", scene: "review-scene" }),
};

test("심사 시드는 운영 연결이나 개발 환경, 중복·실주소·짧은 자격을 받지 않는다", () => {
  assert.ok(isReviewEmail("READER@REVIEW.AREUN.AI "));
  assert.ok(!isReviewEmail("reader@review.areun.ai.invalid"));
  for (const bad of [
    { DATABASE_URL: "active" },
    { MOBILE_PRELAUNCH_CONFIG: "active" },
    { MOBILE_REVIEW_IMAGE_MODEL: undefined },
    { MOBILE_REVIEW_IMAGE_MODEL: JSON.stringify({ id: "review-scene", cost: 50, sizing: "other" }) },
    { MOBILE_AI_POLICY: JSON.stringify({ chat: "other", scene: "review-scene" }) },
    { MOBILE_AI_POLICY: JSON.stringify({ chat: "review-illustration", scene: "other" }) },
    { VERCEL: "1" },
    { CI: "true" },
    { NODE_ENV: "production" },
    {
      MOBILE_REVIEW_DATABASE_URL: env.MOBILE_REVIEW_DATABASE_URL.replace(
        "aaaaaaaaaaaaaaaaaaaa",
        "utgemtckjvoozibmttai",
      ),
    },
    { MOBILE_REVIEW_USER_IDS: JSON.stringify([ids[0], ids[0], ids[1]]) },
    { MOBILE_REVIEW_CREDENTIALS: JSON.stringify(credentials.map((item) => ({ ...item, password: "short" }))) },
    {
      MOBILE_REVIEW_CREDENTIALS: JSON.stringify(
        credentials.map((item) => ({ ...item, email: "other@example.invalid" })),
      ),
    },
  ])
    assert.throws(() => reviewSeedPlan({ ...env, ...bad }));
});

test("별도 메모리 DB의 표식과 계정을 대조하고 심사 이메일 로그인을 다른 영역에서 거절한다", async () => {
  process.env.BETTER_AUTH_SECRET = opaque();
  process.env.MOBILE_REVIEW_USER_IDS = env.MOBILE_REVIEW_USER_IDS;
  const client = new PGlite();
  const target = drizzle(client, { schema });
  const source = target as unknown as Database;
  const plan = reviewSeedPlan(env);
  try {
    await migrate(target, { migrationsFolder: "./drizzle" });
    await assert.rejects(seedReviewFixtures(source, plan));
    assert.equal(await source.$count(schema.user), 0);
    await target
      .insert(schema.mobileEnvironment)
      .values({ realm: "review", dbId: "6d2ac19e-6ddb-47b8-b834-f9d653ded41d" });
    const result = await seedReviewFixtures(source, plan);
    assert.equal(result.accounts, 3);
    const [image] = await source.select().from(schema.imageModels);
    assert.deepEqual(
      [image.id, image.cost, image.sizing, image.allowsAdult, image.aspectRatios],
      ["review-scene", 50, "aspect", false, ["1:1"]],
    );
    const [readerLot] = await source.select().from(schema.pointLots).where(eq(schema.pointLots.userId, ids[0]));
    assert.equal(readerLot.kind, "dev");
    assert.equal(readerLot.remaining, 3000);
    assert.equal(await source.$count(schema.venicePrices), 0);
    assert.equal(await source.$count(schema.user, eq(schema.user.role, "admin")), 0);
    assert.equal(await source.$count(schema.orders), 0);
    assert.equal(await source.$count(schema.consentEvents), 0);
    assert.equal(await source.$count(schema.workVersions, eq(schema.workVersions.active, true)), 1);
    assert.equal(await source.$count(schema.workVersions, eq(schema.workVersions.state, "pending")), 1);
    assert.equal((await getAge(source, ids[0], 19))?.canAct, true);
    await assert.rejects(seedReviewFixtures(source, plan));
    const guest = await runReview(source, () =>
      issueGuest(source, "prod", { platform: "ios", build: 1, bridgeVersions: [1], nonce: opaque() }),
    );
    assert.ok(guest);
    const inspect = (access: string) =>
      mobilePrincipal(
        new Request("https://review.example.invalid", {
          headers: { authorization: "Bearer " + access },
        }),
        source,
        "prod",
      );
    const principal = await inspect(guest.access);
    assert.ok(principal);
    process.env.MOBILE_PRELAUNCH_CONFIG = "active";
    assert.equal(mobileConsentScope(), false);
    assert.equal(runReview(source, mobileConsentScope), true);
    assert.equal(mobileConsentScope(), false);
    const command = { mode: "login" as const, ...credentials[0] };
    assert.equal(await emailAuth(source, principal, command), null);
    await runReview(source, async () => {
      assert.equal(await emailAuth(source, principal, { mode: "reset", email: command.email }), null);
      assert.equal(await emailAuth(source, principal, { ...command, email: "other@example.invalid" }), null);
      process.env.MOBILE_REVIEW_USER_IDS = JSON.stringify(ids.slice(1));
      assert.equal(await emailAuth(source, principal, command), null);
      process.env.MOBILE_REVIEW_USER_IDS = env.MOBILE_REVIEW_USER_IDS;
      const login = await emailAuth(source, principal, command);
      assert.ok(login && typeof login !== "string");
      assert.equal((await inspect(login.access))?.userId, ids[0]);
      assert.ok(reviewProof(login.access));
      assert.ok("refresh" in login && typeof login.refresh === "string");
      const pair = await rotate(source, "prod", {
        refresh: login.refresh,
        installProof: guest.installProof,
        rotationKey: randomUUID(),
      });
      assert.ok(pair);
      assert.ok(reviewProof(pair.access));
      assert.ok(reviewProof(pair.refresh));
    });
  } finally {
    delete process.env.MOBILE_PRELAUNCH_CONFIG;
    delete process.env.MOBILE_REVIEW_USER_IDS;
    delete process.env.BETTER_AUTH_SECRET;
    await client.close();
  }
});
