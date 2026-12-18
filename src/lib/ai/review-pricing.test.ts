import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { runReview, schema, type Database } from "@/db";
import { aiModels, imageModels, mobileEnvironment, venicePrices } from "@/db/schema";
import { guardedVenice } from "@/lib/mobile/ai-transport";
import { syncReviewPrices } from "./review-pricing";
import { loadPrices, syncVenicePrices } from "./venice-pricing";

const policy = {
  version: "fixture",
  chat: "chat",
  check: "check",
  scene: "scene",
  vision: "vision",
  speech: "tts",
  voice: "v",
  krwPerUsd: 1500,
  recipients: {
    chat_memory: { chat: "A", check: "B", memory: "B" },
    image: { scene: "C", vision: "D" },
    voice: { tts: "E" },
  },
};
const models = [
  ...["chat", "check", "vision", "memory"].map((id) => ({
    id,
    type: "text",
    model_spec: {
      pricing: { input: { usd: 1 }, output: { usd: 2 }, irrelevant: "private" },
      capabilities: { supportsReasoning: true },
      maxCompletionTokens: 8192,
    },
  })),
  { id: "scene", type: "image", model_spec: { pricing: { quality: { "1K": { high: { usd: 0.04 } } } } } },
  { id: "tts", type: "tts", model_spec: { pricing: { input: { usd: 15 } } } },
  { id: "other", type: "image", model_spec: { pricing: { generation: { usd: 10 } } } },
];

test("심사 모델 단가만 가져오고 전용 영역·키·갱신 주기와 불완전한 응답 시 기존 상태를 확인한다", async (t) => {
  const env = {
    MOBILE_AI_POLICY: JSON.stringify(policy),
    VENICE_UTILITY_MODEL: "memory",
    VENICE_API_KEY: randomBytes(32).toString("hex"),
    MOBILE_REVIEW_VENICE_API_KEY: randomBytes(32).toString("hex"),
    MOBILE_REVIEW_AI_ENABLED: "true",
    VENICE_BASE_URL: "https://api.venice.ai/api/v1",
  };
  const saved = Object.keys(env).map((name) => [name, process.env[name]] as const);
  const client = new PGlite();
  const isolated = drizzle(client, { schema });
  const source = isolated as unknown as Database;
  t.after(async () => {
    for (const [name, value] of saved) {
      if (value == null) delete process.env[name];
      else process.env[name] = value;
    }
    await client.close();
  });
  Object.assign(process.env, env);
  let requests = 0,
    send = 0,
    auth = false;
  let payload: unknown = models;
  t.mock.method(globalThis, "fetch", async (input: string, init: RequestInit) => {
    assert.equal(init.redirect, "error");
    const headers = new Headers(init.headers);
    if (init.method === "POST") {
      assert.equal(input, "https://api.venice.ai/api/v1/chat/completions");
      assert.equal(headers.get("authorization"), "Bearer " + env.MOBILE_REVIEW_VENICE_API_KEY);
      send++;
      return Response.json({ cost: { usd: 0.001 } });
    }
    assert.equal(input, "https://api.venice.ai/api/v1/models?type=all");
    assert.equal(init.method, "GET");
    assert.equal(init.credentials, "omit");
    assert.equal(init.body, undefined);
    assert.equal(init.cache, "no-store");
    requests++;
    if (auth && !headers.has("authorization")) return new Response("", { status: 401 });
    assert.equal(headers.get("authorization"), auth ? "Bearer " + env.MOBILE_REVIEW_VENICE_API_KEY : null);
    return Response.json({ data: payload });
  });

  await migrate(isolated, { migrationsFolder: "./drizzle" });
  await assert.rejects(syncReviewPrices, /review_scope/);
  await runReview(source, async () => {
    await assert.rejects(syncVenicePrices, /review_pricing_required/);
    await assert.rejects(syncReviewPrices, /store_disabled/);
    await isolated.insert(mobileEnvironment).values({ realm: "review", dbId: "6d2ac19e-6ddb-47b8-b834-f9d653ded41d" });
    await assert.rejects(syncReviewPrices, /review_seed/);
    await isolated.insert(aiModels).values({ id: "chat", cost: 60, name: "합성" });
    await isolated.insert(imageModels).values({ id: "scene", cost: 50, name: "장면", allowsAdult: true });
    await assert.rejects(syncReviewPrices, /review_seed/);
    await isolated.update(imageModels).set({ allowsAdult: false });
    process.env.MOBILE_REVIEW_VENICE_API_KEY = env.VENICE_API_KEY;
    await assert.rejects(syncReviewPrices, /review_policy/);
    process.env.MOBILE_REVIEW_VENICE_API_KEY = env.MOBILE_REVIEW_VENICE_API_KEY;
    process.env.VENICE_UTILITY_MODEL = "other";
    await assert.rejects(syncReviewPrices, /review_memory_model/);
    process.env.VENICE_UTILITY_MODEL = "memory";
    assert.equal(requests, 0);
    assert.equal((await loadPrices()).size, 0);
    assert.equal((await syncReviewPrices()).synced, 6);
    assert.equal(requests, 1);
    const [model] = await isolated.select().from(aiModels);
    assert.deepEqual([model.cost, model.maxOutputTokens, model.supportsReasoning], [60, 8192, true]);
    const prices = await loadPrices();
    assert.equal(prices.size, 6);
    assert.equal(prices.has("other"), false);
    assert.deepEqual(prices.get("chat")?.pricing, { input: { usd: 1 }, output: { usd: 2 } });
    assert.equal((await syncReviewPrices()).synced, 0);
    assert.equal(requests, 1);
    const call = () =>
      guardedVenice(
        "chat",
        "https://api.venice.ai/api/v1/chat/completions",
        { method: "POST", body: JSON.stringify({ model: "chat", max_tokens: 256 }) },
        async () => undefined,
      );
    assert.equal((await call()).status, 200);
    assert.equal(send, 1);

    await isolated
      .update(venicePrices)
      .set({ updatedAt: new Date(0) })
      .where(eq(venicePrices.modelId, "chat"));
    const current = await isolated.select().from(venicePrices).orderBy(venicePrices.modelId);
    for (const bad of [
      models.slice(1),
      [...models, models[0]],
      [{ ...models[0], type: "tts" }, ...models.slice(1)],
      [{ ...models[0], model_spec: { pricing: { input: { usd: 0 }, output: { usd: 2 } } } }, ...models.slice(1)],
      [
        ...models.slice(0, 4),
        { id: "scene", type: "image", model_spec: { pricing: { resolutions: { "4K": { usd: 1 } } } } },
        ...models.slice(5),
      ],
    ]) {
      payload = bad;
      await assert.rejects(syncReviewPrices);
      assert.deepEqual(await isolated.select().from(venicePrices).orderBy(venicePrices.modelId), current);
    }
    await assert.rejects(call, /missing_price/);
    assert.equal(send, 1);
    auth = true;
    payload = models;
    const before = requests;
    assert.equal((await syncReviewPrices()).synced, 6);
    assert.equal(requests, before + 2);
    assert.equal((await call()).status, 200);
  });
});
