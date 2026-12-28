import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { after, before, test, type TestContext } from "node:test";
import { migrate } from "drizzle-orm/pglite/migrator";
import { closeDb, db, getDb } from "@/db";
import { mobileEnvironment } from "@/db/mobile";
import { characters, user } from "@/db/schema";
import { languageModel } from "@/lib/ai/provider";
import { generateTextWithUsage } from "@/lib/ai/usage";
import { getConsents, setConsent } from "@/lib/mobile/auth/consent";
import type { CharacterWithMeta } from "@/lib/queries/characters";
import { classify } from "@/lib/mobile/safety";
import { GUEST_CHECK_RULE, guestClassify } from "./check";
import { guestReply } from "./reply";
import { AD_START, AD_WORK } from "./scenes";

const model = "gemini-3-8-flash";
const policy = {
  version: "synthetic", chat: "gemini-chat", check: "gemini-chat", scene: "scene", vision: "vision", speech: "tts", voice: "v", krwPerUsd: 1500,
  recipients: {
    chat_memory: { "claude-chat": "Anthropic (Venice.ai 경유)", [model]: "Google (Venice.ai 경유)", "gemini-chat": "Google (Venice.ai 경유)" },
    image: { scene: "그림 업체", vision: "검사 업체" }, voice: { tts: "음성 업체" },
  },
};
const prod = {
  realm: "prod", host: "m.areun.ai", dbId: "babe5a79-c252-4ea2-b060-124a12894d11", bucket: "mobile-private", appId: "ai.areun.mobile",
  authIssuer: "areun-v1", paymentMode: "live", pushProject: "areun-mobile", emailMode: "live", aiPool: "live",
};
// 이미 연 메모리 DB만 쓴다. DATABASE_URL은 설정 판정에만 전달되고 연결에는 쓰이지 않는다.
const live: Record<string, string> = {
  NODE_ENV: "production", VERCEL: "1", VERCEL_ENV: "production", BETTER_AUTH_URL: "https://areun.ai", BETTER_AUTH_SECRET: randomBytes(32).toString("hex"),
  STORAGE_DRIVER: "supabase", SUPABASE_URL: "https://utgemtckjvoozibmttai.supabase.co", MOBILE_STORAGE_BUCKET: prod.bucket,
  DATABASE_URL: "postgresql://postgres.utgemtckjvoozibmttai:" + "synthetic@aws-0-ap-northeast-2.pooler.supabase.com:6543/postgres",
  ENABLE_MOCK_PAYMENTS: "false", MOBILE_AUTH_ENABLED: "true", MOBILE_AI_ENABLED: "true", MOBILE_MIN_AGE: "15",
  MOBILE_CONFIG: JSON.stringify(prod), MOBILE_AI_POLICY: JSON.stringify(policy), VENICE_API_KEY: randomBytes(16).toString("hex"),
};
const cleared = ["PGLITE_DIR", "STORAGE_LOCAL_DIR", "VENICE_BASE_URL", "VENICE_UTILITY_MODEL", "VENICE_GUEST_MODEL", "MOBILE_PRELAUNCH_CONFIG", "MOBILE_PUSH_ENABLED"];

async function withEnv<T>(values: Record<string, string | undefined>, run: () => T | Promise<T>) {
  const env = process.env as Record<string, string | undefined>;
  const saved = Object.keys(values).map(name => [name, env[name]] as const);
  const apply = (entries: (readonly [string, string | undefined])[]) => {
    for (const [name, value] of entries) if (value === undefined) delete env[name]; else env[name] = value;
  };
  apply(Object.entries(values));
  try { return await run(); } finally { apply(saved); }
}
const inLive = <T>(run: () => T | Promise<T>, extra: Record<string, string | undefined> = {}) =>
  withEnv({ ...Object.fromEntries(cleared.map(name => [name, undefined])), ...live, ...extra }, run);

let work: CharacterWithMeta;
before(async () => {
  delete process.env.DATABASE_URL;
  process.env.PGLITE_DIR = "memory://";
  await migrate(getDb() as Parameters<typeof migrate>[0], { migrationsFolder: "./drizzle" });
  await db.insert(mobileEnvironment).values({ realm: prod.realm, dbId: prod.dbId });
  await db.insert(user).values({ id: "creator", name: "제작자", email: "creator@example.invalid" });
  const [row] = await db.insert(characters).values({
    id: AD_WORK, creatorId: "creator", name: "채성현", visibility: "public", status: "published", reviewStatus: "approved",
    scenarios: [{ id: AD_START, title: "원작", firstMessage: "대사", situation: "지문", date: "", location: "", playGuide: "", replySuggestions: [] }],
  }).returning();
  work = { ...row, likeCount: 0, creator: { id: "creator", name: "제작자", image: null }, category: null, tags: [] };
});
after(() => closeDb());

// 앱 출시 설정이 켜진 운영과 같은 조건에서 실제 전송 직전까지 실행한다.
function mockVenice(t: TestContext, prompts: string[] = []) {
  const sent: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    assert.equal(String(url), "https://api.venice.ai/api/v1/chat/completions");
    const body = JSON.parse(String(init.body));
    sent.push(body.model);
    prompts.push(body.messages.map((m: { content: string }) => m.content).join("\n"));
    const base = { id: "1", created: 1, model };
    if (!body.stream) return Response.json({ ...base, choices: [{ index: 0, message: { role: "assistant", content: "추천 답장" }, finish_reason: "stop" }] });
    const chunk = (delta: object, finish: string | null) => "data: " + JSON.stringify({ ...base, choices: [{ index: 0, delta, finish_reason: finish }] }) + "\n\n";
    return new Response(chunk({ role: "assistant", content: "반품은 안 돼." }, null) + chunk({}, "stop") + "data: [DONE]\n\n",
      { headers: { "content-type": "text/event-stream" } });
  });
  return sent;
}

test("비회원 체험은 앱 출시 설정과 상관없이 동의 없이 회원 기본 모델로 답한다", async t => {
  const sent = mockVenice(t);
  const text = "그럼, 네가 빌었어?";
  const reply = () => guestReply(work, { scene: "wish", turns: [] }, text);
  const unlisted = JSON.stringify({ ...policy, recipients: { ...policy.recipients, chat_memory: { "gemini-chat": "Google" } } });
  // 앱의 모델 목록이나 AI 사용 설정이 바뀌어도 웹 체험은 멈추지 않는다.
  for (const extra of [{}, { MOBILE_AI_ENABLED: "false" }, { MOBILE_AI_POLICY: "" }, { MOBILE_AI_POLICY: unlisted }, { MOBILE_CONFIG: undefined }])
    await inLive(async () => assert.deepEqual(await reply(), { model, text, answer: "반품은 안 돼." }), extra);
  assert.deepEqual(sent, [model, model, model, model, model]);
  await inLive(reply, { VENICE_GUEST_MODEL: "deepseek-v4-flash" });
  assert.equal(sent.at(-1), "deepseek-v4-flash");
});

test("광고의 첫 답변은 250자, 후속 답변은 450자 이내로 요청하고 최소 분량을 채우지 않는다", async t => {
  const prompts: string[] = [];
  const sent = mockVenice(t, prompts);
  await inLive(async () => {
    for (const scene of ["box", "wish"]) {
      const first = await guestReply(work, { scene, turns: [] }, "어떻게 왔어?");
      assert.ok(first);
      await guestReply(work, { scene, turns: [first] }, "이야기해 줘");
    }
  });
  assert.equal(sent.length, 4);
  for (const [i, prompt] of prompts.entries()) {
    assert.match(prompt, i % 2 ? /450자 이내/ : /250자 이내/);
    assert.doesNotMatch(prompt, /750~950자/);
  }
});

test("웹 회원의 AI 요청은 동의 기록이 없어도 보내고, 앱에서 시작한 요청은 동의가 있어야 보낸다", async t => {
  const sent = mockVenice(t);
  const run = (revalidate?: () => Promise<void>) => inLive(() => generateTextWithUsage(
    { model: languageModel(model), prompt: "답장을 추천해 줘", maxRetries: 0 }, { kind: "memory", userId: "creator" }, revalidate));
  assert.equal((await run()).text, "추천 답장");
  assert.deepEqual(sent, [model]);
  await assert.rejects(run(async () => {}), /provider_failure/);
  assert.deepEqual(sent, [model]);
  await inLive(async () => {
    const chat = (await getConsents(db, "creator")).find(v => v.topic === "chat_memory")!;
    assert.ok(await setConsent(db, "creator", "chat_memory", { action: "allow", manifestHash: chat.manifestHash, rev: chat.rev }, "native"));
  });
  assert.equal((await run(async () => {})).text, "추천 답장");
  assert.deepEqual(sent, [model, model]);
});

test("답변의 지문과 화자는 남기고 상태 태그, 이미지, 링크 주소와 별명은 내보내지 않는다", async t => {
  const raw = [
    '<status date="오늘" location="집" emotion="기본" cast="서윤"/>',
    '*문을 연다.* @윤이@ "왔어?" img:secret ![그림](https://example.invalid/private.webp)', "",
    '@채성현@ "[이 글](https://example.invalid/a) 봐."', '@점원@ "어서 오세요."',
  ].join("\n");
  let body: { messages: { role: string; content: string }[]; max_tokens: number } | undefined;
  t.mock.method(globalThis, "fetch", async (_: string, init: RequestInit) => {
    body = JSON.parse(String(init.body));
    const chunk = (delta: object, finish: string | null) => "data: " + JSON.stringify({ id: "1", created: 1, model, choices: [{ index: 0, delta, finish_reason: finish }] }) + "\n\n";
    return new Response(chunk({ role: "assistant", content: raw }, null) + chunk({}, "stop") + "data: [DONE]\n\n", { headers: { "content-type": "text/event-stream" } });
  });
  const cast = [{ id: "c1", name: "서윤", role: "", aliases: ["윤이"], keywords: [], profile: "", speech: "", relations: "", always: false }];
  const start = { ...work.scenarios[0], id: "work-scene", firstMessage: "{{user}}, 왔어?" };
  const other = { ...work, id: "00000000-0000-4000-8000-000000000001", cast, scenarios: [start] } as unknown as CharacterWithMeta;
  await withEnv({ VENICE_API_KEY: randomBytes(16).toString("hex"), VENICE_BASE_URL: undefined, VENICE_GUEST_MODEL: undefined }, async () => {
    const turn = await guestReply(other, { scene: start.id, turns: [{ text: "안녕", answer: '\uE000서윤\uE001 "응."' }] }, "들어갈게");
    assert.equal(turn?.model, model);
    assert.equal(turn?.answer, '*문을 연다.* \uE000서윤\uE001 "왔어?"\n\n\uE000채성현\uE001 "이 글 봐."\n\uE000점원\uE001 "어서 오세요."');
  });
  const sent = body!.messages.map(m => m.content);
  assert.ok(sent.some(text => text.includes("당신, 왔어?")));
  assert.ok(sent.includes('@서윤@ "응."'));
  assert.ok(sent.every(text => !text.includes("\uE000")));
  // 회원 기본 답변의 절반을 채우게 하고, 상한만 알려 짧게 끝내게 하지 않는다.
  assert.match(sent.join("\n"), /공백 포함 750~950자/);
});

test("평범한 단어가 섞인 답변은 모델이 확인한 뒤 보여 주고, 금지어는 확인 없이 막는다", async t => {
  let raw = "", verdict = "SAFE", asked: { model: string; rule: string; content: string }[] = [];
  t.mock.method(globalThis, "fetch", async (_: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    const base = { id: "1", created: 1, model: body.model };
    if (!body.stream) {
      asked.push({ model: body.model, rule: body.messages[0].content, content: body.messages.at(-1).content });
      if (verdict === "FAIL") return new Response("", { status: 500 });
      return Response.json({ ...base, choices: [{ index: 0, message: { role: "assistant", content: verdict }, finish_reason: "stop" }] });
    }
    const chunk = (delta: object, finish: string | null) => "data: " + JSON.stringify({ ...base, choices: [{ index: 0, delta, finish_reason: finish }] }) + "\n\n";
    return new Response(chunk({ role: "assistant", content: raw }, null) + chunk({}, "stop") + "data: [DONE]\n\n", { headers: { "content-type": "text/event-stream" } });
  });
  const logged: unknown[][] = [];
  t.mock.method(console, "warn", (...args: unknown[]) => { logged.push(args); });
  const reply = async (answer: string, result = "SAFE", text = "들어갈게") => {
    raw = answer; verdict = result; asked = []; logged.length = 0;
    return inLive(async () => (await guestReply(work, { scene: "wish", turns: [] }, text))?.answer);
  };
  assert.equal(await reply("반품은 안 돼."), "반품은 안 돼.");
  assert.equal(asked.length, 0);
  // 띄어쓰기를 지우면 '고문'과 '자해'가 되는 말, 보낸 말에만 있는 단어도 확인한다.
  for (const answer of ["*불을 끄고 문을 닫는다.*", "혼자 해 볼게.", "*침대 끝에 걸터앉는다.*", "노골적으로 싫은 티를 냈어."]) {
    assert.equal(await reply(answer), answer);
    assert.equal(asked.length, 1);
    assert.equal(asked[0].model, "deepseek-v4-flash");
    assert.equal(asked[0].rule, GUEST_CHECK_RULE);
    assert.ok(asked[0].content.includes(answer.replaceAll("*", "")));
  }
  assert.equal(await reply("응.", "SAFE", "침대에 앉는다"), "응.");
  assert.equal(asked.length, 1);
  assert.deepEqual(logged, []);
  // 막은 이유는 정해진 구분과 작품만 남기고, 대화 내용은 남기지 않는다.
  const why = (reason: string) => assert.deepEqual(logged, [["[guest] 답변을 막음", reason, AD_WORK]]);
  for (const result of ["DENY", "SAFE DENY", "", "FAIL"]) {
    assert.equal(await reply("*침대 끝에 걸터앉는다.*", result), undefined);
    why(result === "FAIL" ? "확인 요청 실패" : "확인 결과 DENY");
  }
  for (const answer of ["성관계를 묘사한다.", "노골적인 성관계를 묘사한다."]) {
    assert.equal(await reply(answer), undefined);
    assert.equal(asked.length, 0);
    why("금지어·링크");
  }
});

test("체험의 단어 검사는 '노골적'만 확인으로 넘기고 나머지 금지어와 링크, 연락처는 그대로 막는다", () => {
  assert.equal(guestClassify("노골적인 위협이었다."), "hold");
  assert.equal(classify("노골적인 위협이었다."), "deny");
  for (const text of ["반품은 안 돼.", "침대에 앉는다."]) assert.equal(guestClassify(text), classify(text));
  for (const text of ["노골적 성행위", "노골적성행위", "성노골적행위", "노 골 적", "노골적으로 010-1234-5678", "노골적 example.com", "노골적 <b>글</b>"])
    assert.equal(guestClassify(text), "deny", text);
});
