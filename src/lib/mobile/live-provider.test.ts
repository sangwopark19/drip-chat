import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { aiDisclosure, aiPolicy } from "./ai-policy";
import { inspectionUpper, liveProvider } from "./live-provider";
import { classify } from "./safety";

const policy = {
  version: "synthetic",
  chat: "chat",
  check: "check",
  scene: "scene",
  speech: "tts",
  voice: "v",
  vision: "vision",
  krwPerUsd: 1500,
  recipients: {
    chat_memory: { chat: "A", check: "B" },
    image: { scene: "C", vision: "D" },
    voice: { tts: "E" },
  },
};
test("AI 전송 시 승인된 모델과 수신처가 모두 필요하고 기능별 문안이 분리된다", () => {
  const env = { MOBILE_AI_POLICY: JSON.stringify(policy), VENICE_API_KEY: "synthetic" };
  assert.deepEqual(aiPolicy(env), policy);
  assert.equal(aiPolicy({ ...env, VENICE_BASE_URL: "https://invalid.example" }), null);
  assert.equal(aiPolicy({ ...env, MOBILE_AI_POLICY: JSON.stringify({ ...policy, vision: "other" }) }), null);
  assert.equal(aiPolicy({ ...env, VENICE_API_KEY: "" }), null);
  const changed = { ...policy, recipients: { ...policy.recipients, voice: { tts: "F" } } };
  assert.notDeepEqual(aiDisclosure(policy, "voice"), aiDisclosure(changed, "voice"));
  assert.deepEqual(aiDisclosure(policy, "image"), aiDisclosure(changed, "image"));
  // 설정 화면에는 모델 이름 없이 업체만 한 번씩 보인다.
  const chat_memory = { chat: "Google (Venice.ai 경유)", check: "Google (Venice.ai 경유)", own: "Venice.ai (DeepSeek V4 Flash 0423)", luna: "OpenAI (Venice.ai 경유)" };
  assert.deepEqual(aiDisclosure({ ...policy, recipients: { ...policy.recipients, chat_memory } }, "chat_memory").recipients, ["Venice.ai", "Google", "OpenAI"]);
});

test("정밀 검사는 캐시·긴 문맥 단가를 포함해 선예약하고 단가 미확정 시 거절한다", () => {
  const quote = { instructions: "안전 판정", prompt: "어느 봄날" };
  const base = { input: { usd: 1 }, output: { usd: 2 } };
  const upper = inspectionUpper(base, quote, 1500);
  assert.ok(upper > 2_048 * 1500);
  assert.ok(inspectionUpper({ ...base, extended: { cache_write: { usd: 4 } } }, quote, 1500) > upper * 3);
  assert.throws(() => inspectionUpper({}, quote, 1500));
  assert.throws(() => inspectionUpper(base, quote, 0));
});

test("대화 공급자는 마지막 동의 확인을 통과한 뒤에만 한 번 전송하고 추론·원문 로그를 출력에서 제외한다", async (t) => {
  const original = process.env.VENICE_API_KEY;
  const base = process.env.VENICE_BASE_URL;
  process.env.VENICE_API_KEY = randomBytes(16).toString("hex");
  delete process.env.VENICE_BASE_URL;
  t.after(() => {
    if (original) process.env.VENICE_API_KEY = original;
    else delete process.env.VENICE_API_KEY;
    if (base) process.env.VENICE_BASE_URL = base;
  });
  let sent = 0,
    checked = 0;
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    assert.equal(checked, 2);
    assert.equal(String(url), "https://api.venice.ai/api/v1/chat/completions");
    assert.equal(init.redirect, "error");
    assert.doesNotMatch(String(init.body), /test-user-id|test-room-id/);
    const request = JSON.parse(String(init.body));
    assert.match(request.messages[0].content, /게임 규칙/);
    assert.doesNotMatch(request.messages[0].content, /회복약="2"/);
    const last = request.messages.at(-1);
    assert.equal(last.role, "user");
    assert.match(last.content, /회복약을 마신다[\s\S]+직전의 확정 상태[\s\S]+회복약="2"/);
    sent++;
    const events = [
      { choices: [{ index: 0, delta: { role: "assistant", reasoning_content: "비공개" }, finish_reason: null }] },
      { choices: [{ index: 0, delta: { content: "반가워." }, finish_reason: null }] },
      {
        choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
        usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
        cost: { usd: 0.003 },
      },
    ];
    return new Response(events.map((body) => "data: " + JSON.stringify(body) + "\n\n").join("") + "data: [DONE]\n\n", {
      headers: { "content-type": "text/event-stream" },
    });
  });
  async function run(allow: boolean) {
    const live = liveProvider(
      policy,
      { id: "chat", supportsReasoning: true, maxOutputTokens: 2000 },
      "test",
      { userId: "test-user-id", roomId: "test-room-id" },
      async () => {
        checked++;
        if (!allow) throw Error("restricted");
      },
    );
    let output = "";
    for await (const text of live.provider.generate({
      name: "나", text: "회복약을 마신다.", memory: "",
      history: [{ role: "user", text: "약 하나를 산다." }, { role: "assistant", text: "거래를 마쳤다." }],
      status: { current: '<hud 회복약="2"/>', rule: "게임 규칙", reserve: 80 },
    }))
      output += text;
    return { output, stats: live.stats };
  }
  await assert.rejects(run(false));
  assert.equal(sent, 0);
  const { output, stats } = await run(true);
  assert.equal(output, "반가워.");
  assert.equal(sent, 1);
  assert.equal(stats.usage?.outputTokens, 5);
  assert.equal(stats.charge?.reportedUsd, 0.003);
});

test("전화번호·외부 광고·문장부호로 나눈 금지 문구와 연애 대화를 구분한다", () => {
  assert.equal(classify("그 사람이 문득 떠오르자 얼굴이 붉어졌다."), "allow");
  for (const text of ["금·지*표식", "example.com", "네가 010-0000-0000으로 전화해", "외부에서 충전해"])
    assert.equal(classify(text), "deny");
  assert.equal(classify("옷을 벗겨 보라고 했다."), "hold");
});

test("심사 송신은 별도 키를 사용하고 하나의 시험 월 한도에서 텍스트·이미지·음성을 함께 차감한다", async (t) => {
  const { runReview, inReview } = await import("@/db");
  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle } = await import("drizzle-orm/pglite");
  const { migrate } = await import("drizzle-orm/pglite/migrator");
  const { guardedVenice, reviewKey, readTrialCost } = await import("./ai-transport");
  const { venicePrices, aiBudgets } = await import("@/db/schema");
  const { eq } = await import("drizzle-orm");
  const client = new PGlite();
  const isolated = drizzle(client);
  const env = {
    MOBILE_AI_POLICY: JSON.stringify(policy),
    VENICE_API_KEY: randomBytes(16).toString("hex"),
    MOBILE_REVIEW_VENICE_API_KEY: randomBytes(16).toString("hex"),
    MOBILE_REVIEW_AI_ENABLED: "true",
  };
  const originals = Object.entries(env).map(([name]) => [name, process.env[name]] as const);
  t.after(async () => {
    for (const [name, value] of originals) {
      if (value == null) delete process.env[name];
      else process.env[name] = value;
    }
    await client.close();
  });
  assert.equal(reviewKey({ ...env, MOBILE_REVIEW_AI_ENABLED: "false" }), null);
  assert.equal(reviewKey({ ...env, MOBILE_REVIEW_VENICE_API_KEY: env.VENICE_API_KEY }), null);
  assert.equal(readTrialCost('data: {"cost":{"usd":1,"diem":2}}\n\ndata: [DONE]\n'), 3);
  Object.assign(process.env, env);
  let calls = 0;
  t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
    calls++;
    assert.equal(new Headers(init.headers).get("authorization"), "Bearer " + env.MOBILE_REVIEW_VENICE_API_KEY);
    return Response.json({ cost: { usd: 0.001 } });
  });
  await migrate(isolated, { migrationsFolder: "./drizzle" });
  await isolated.insert(venicePrices).values([
    { type: "text", modelId: "chat", pricing: { input: { usd: 1 }, output: { usd: 2 } } },
    { type: "image", modelId: "scene", pricing: { generation: { usd: 0.04 } } },
    { type: "tts", modelId: "tts", pricing: { input: { usd: 20 } } },
  ]);
  await runReview(isolated as unknown as import("@/db").Database, async () => {
    assert.ok(inReview());
    for (const [type, model, path] of [
      ["chat", "chat", "chat/completions"],
      ["image", "scene", "image/generate"],
      ["voice", "tts", "audio/speech"],
    ] as const) {
      const result = await guardedVenice(
        type,
        "https://api.venice.ai/api/v1/" + path,
        {
          method: "POST",
          body: JSON.stringify({ model, input: "abcd", max_tokens: 256 }),
        },
        async () => undefined,
      );
      assert.equal(result.status, 200);
    }
    const [row] = await isolated.select().from(aiBudgets);
    assert.equal(row.pool, "trial");
    assert.equal(row.reserved, 0);
    assert.equal(row.used, 61_620_000);
    await isolated.update(aiBudgets).set({ stopped: true }).where(eq(aiBudgets.pool, "trial"));
    await assert.rejects(
      guardedVenice(
        "chat",
        "https://api.venice.ai/api/v1/chat/completions",
        { method: "POST", body: JSON.stringify({ model: "chat", max_tokens: 256 }) },
        async () => undefined,
      ),
    );
  });
  assert.equal(calls, 3);
  assert.ok(!inReview());
});
