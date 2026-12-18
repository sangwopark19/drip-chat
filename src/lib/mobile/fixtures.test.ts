import assert from "node:assert/strict";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { characters, mobileEnvironment, user } from "@/db/schema";
import { openMobile } from "./environment";

test("별도 메모리 DB에만 시험 표식과 일반 작품을 만든다", async () => {
  const client = new PGlite();
  const isolated = drizzle(client);
  try {
    await migrate(isolated, { migrationsFolder: "./drizzle" });
    const config = {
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
    const marker = async () => (await isolated.select().from(mobileEnvironment))[0];
    await assert.rejects(openMobile(config, marker));
    await isolated.insert(mobileEnvironment).values({ realm: config.realm, dbId: config.dbId });
    await openMobile(config, marker);
    await isolated.insert(user).values({ id: "synthetic", name: "합성 회원", email: "a@example.invalid" });
    const [work] = await isolated
      .insert(characters)
      .values({ creatorId: "synthetic", name: "책갈피", visibility: "public", status: "published" })
      .returning();
    assert.equal(work.isAdult, false);
  } finally {
    await client.close();
  }
});
