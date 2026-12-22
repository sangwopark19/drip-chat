import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { after, before, test } from "node:test";
import { migrate } from "drizzle-orm/pglite/migrator";
import { closeDb, db, getDb } from "@/db";
import { mobileEnvironment } from "@/db/mobile";
import { characters, user } from "@/db/schema";
import { guestModelId, utilityModelId } from "@/lib/ai/provider";
import { aiDisclosure, aiPolicy } from "@/lib/mobile/ai-policy";
import type { CharacterWithMeta } from "@/lib/queries/characters";
import { guestDisclosure, guestReply, guestReplyModel } from "./reply";
import { AD_START, AD_WORK } from "./scenes";

const model = "gemini-3-8-flash";
const fallback = "deepseek-v4-flash";
const policy = {
  version: "synthetic", chat: "gemini-chat", check: "gemini-chat", scene: "scene", vision: "vision", speech: "tts", voice: "v", krwPerUsd: 1500,
  recipients: {
    chat_memory: { "claude-chat": "Anthropic (Venice.ai 경유)", [model]: "Google (Venice.ai 경유)", [fallback]: "Venice.ai (DeepSeek V4 Flash 0423)", "gemini-chat": "Google (Venice.ai 경유)" },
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
const withPolicy = (change: object) => ({ MOBILE_AI_POLICY: JSON.stringify({ ...policy, ...change }) });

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

test("체험은 회원의 기본 모델로 답하고, 승인 목록에 없을 때만 승인된 보조 모델을 쓴다", () => {
  assert.equal(guestReplyModel(undefined), guestModelId());
  assert.equal(guestReplyModel({ "mobile-chat": "다른 모델", [guestModelId()]: "허용 업체", [utilityModelId()]: "허용 업체" }), guestModelId());
  assert.equal(guestReplyModel({ "mobile-chat": "다른 모델", [utilityModelId()]: "허용 업체" }), utilityModelId());
});

test("공통 동의 설정이 잘못됐거나 두 모델이 모두 누락된 경우 전송을 막는다", () => {
  assert.throws(() => guestReplyModel(null), /consent/);
  assert.throws(() => guestReplyModel({ "mobile-chat": "다른 모델" }), /consent/);
  assert.throws(() => guestReplyModel(Object.create({ [guestModelId()]: "상속", [utilityModelId()]: "상속" })), /consent/);
});

test("체험 안내에는 실제로 쓰는 업체와 모델 하나만 나오고, 회원·앱의 전체 목록과 버전은 그대로다", async () => {
  assert.equal(guestDisclosure(), null);
  await inLive(() => {
    const disclosure = guestDisclosure();
    assert.equal(disclosure?.notice,
      "답장을 만들기 위해 작품 설정과 이 대화를 AI 업체 Google (Venice.ai 경유) (gemini-3-8-flash)에 보내는 데 동의해요.");
    assert.ok(disclosure.copyVersion.length <= 120);
    const member = aiDisclosure(aiPolicy()!, "chat_memory");
    assert.equal(member.copyVersion, "ai-v1-synthetic");
    assert.equal(member.recipients.length, 5);
  });
  // 업체 이름만 등록된 모델로 바꾸면 모델 번호까지 밝힌다.
  await inLive(() => assert.match(guestDisclosure()!.notice, /AI 업체 Google \(Venice\.ai 경유\) \(gemini-chat\)에 보내는/), { VENICE_GUEST_MODEL: "gemini-chat" });
  await inLive(() => assert.match(guestDisclosure()!.notice, /AI 업체 Venice\.ai, DeepSeek \(deepseek-v4-flash\)에 보내는/),
    withPolicy({ recipients: { ...policy.recipients, chat_memory: { "gemini-chat": "Google", [fallback]: "DeepSeek" } } }));
});

test("업체, 모델, 정책 버전이 바뀌면 동의 버전도 바뀌고, 쓰지 않는 모델이 바뀌면 그대로다", async () => {
  const version = (extra?: Record<string, string>) => inLive(() => guestDisclosure()?.copyVersion, extra);
  const current = await version();
  assert.equal(await version(), current);
  const list = (change: object) => withPolicy({ recipients: { ...policy.recipients, chat_memory: { ...policy.recipients.chat_memory, ...change } } });
  assert.equal(await version(list({ "claude-chat": "다른 업체", [fallback]: "다른 업체" })), current);
  const changed = [
    await version(list({ [model]: "Google (다른 경로)" })),
    await version({ VENICE_GUEST_MODEL: "gemini-chat" }),
    await version(withPolicy({ version: "next" })),
  ];
  assert.equal(new Set([current, ...changed]).size, 4);
  assert.equal(await version({ VENICE_GUEST_MODEL: "not-listed", VENICE_UTILITY_MODEL: "not-listed" }), undefined);
  assert.equal(await version({ MOBILE_AI_POLICY: "" }), undefined);
});

test("화면에 보인 안내의 버전과 같을 때만 그 모델로 보내고, 동의가 없거나 이전 버전이면 전송하지 않는다", async t => {
  const sent: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    assert.equal(String(url), "https://api.venice.ai/api/v1/chat/completions");
    sent.push(JSON.parse(String(init.body)).model);
    const chunk = (delta: object, finish: string | null) => "data: " + JSON.stringify({ id: "1", created: 1, model, choices: [{ index: 0, delta, finish_reason: finish }] }) + "\n\n";
    return new Response(chunk({ role: "assistant", content: "반품은 안 돼." }, null) + chunk({}, "stop") + "data: [DONE]\n\n",
      { headers: { "content-type": "text/event-stream" } });
  });
  const reply = (consent?: string) => guestReply(work, { scene: "wish", turns: [] }, "그럼, 네가 빌었어?", consent);
  await inLive(async () => {
    const { copyVersion } = guestDisclosure()!;
    for (const consent of [undefined, "", "ai-v1-synthetic", copyVersion + "0"]) await assert.rejects(reply(consent), /generation/);
    assert.deepEqual(sent, []);
    assert.deepEqual(await reply(copyVersion), { model, text: "그럼, 네가 빌었어?", answer: "반품은 안 돼." });
    assert.deepEqual(sent, [model]);
  });
  // 일반 AI 사용을 멈춘 동안에는 동의한 요청도 보내지 않는다.
  await inLive(() => assert.rejects(reply(guestDisclosure()!.copyVersion), /generation/), { MOBILE_AI_ENABLED: "false" });
  assert.deepEqual(sent, [model]);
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
