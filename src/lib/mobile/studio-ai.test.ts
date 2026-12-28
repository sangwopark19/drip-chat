import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { eq } from "drizzle-orm";
import { closeDb, db } from "@/db";
import { aiUsage, characters, chatRooms, pointTransactions, user } from "@/db/schema";
import { PREVIEW_CHAT_LIMIT } from "@/lib/config";
import { getBalance } from "@/lib/points";
import { rateLimit } from "@/lib/rate-limit";
import { emptyCastMember, emptyKeywordBook, emptyScenario } from "@/lib/validation/character";
import { emptyGame } from "@/lib/validation/game";
import { local, prepareLocal, reader, webFixture } from "../../../scripts/mobile/local";
import { getConsents, setConsent } from "./auth/consent";
import { mobileRequest } from "./http";
import { studioModelId } from "./studio-ai";
import { prepareStudioPreview, runStudioPreview } from "./studio-preview";
import { prepareStudioSuggestions, prepareStudioTool } from "./studio-tools";
import { mockProvider } from "./turns";

const basic = {
  name: "새벽 서점", description: "서점에서 만난 옛 친구", systemPrompt: "윤재는 서점 주인이다.",
  firstMessage: "반가워.", title: "첫 장면", situation: "맑은 오후, 서점 앞.",
  tags: ["일상"], categoryId: "slice", recommendedModel: "gemini-3-8-flash",
};
const actor = { ...emptyCastMember(), name: "한별", role: "카페 주인", profile: "비 오는 날을 좋아한다." };
const draft = {
  ...basic, game: emptyGame(), cast: [actor],
  scenarios: [
    { ...emptyScenario(basic.title), situation: basic.situation, firstMessage: basic.firstMessage },
    {
      ...emptyScenario("옆 카페"), situation: "밤 늦은 카페", firstMessage: "{{user}}, 잘 지냈어?",
      castIds: [actor.id], firstSpeakerId: actor.id, recommendedPersonas: [{ name: "민지", description: "동네 이웃" }],
    },
  ],
  keywordBooks: [
    { ...emptyKeywordBook(1), keywords: ["지도"], content: "빨간 지도" },
    { ...emptyKeywordBook(2), keywords: ["올리브"], content: "비활성 설정" },
  ],
};
const messages = [{ role: "user", text: "지도를 보여줘." }];
const preview = { draft, scenarioIndex: 1, personaIndex: 0, messages };
const model = "deepseek-v4-flash";

test("보조 모델이 대화 동의에 없으면 같은 동의의 기본 모델만 사용한다", () => {
  const policy = {
    chat: "main",
    recipients: { chat_memory: { main: "대화" }, image: { [model]: "이미지" }, voice: { voice: "음성" } },
  };
  assert.equal(studioModelId(policy, model), "main");
  assert.equal(studioModelId(policy, "constructor"), "main");
  const approved = { ...policy, recipients: { ...policy.recipients, chat_memory: { main: "대화", [model]: "보조" } } };
  assert.equal(studioModelId(approved, model), model);
  assert.equal(studioModelId(approved, model, true), "main");
  assert.throws(() => studioModelId({ ...policy, chat: "missing" }, model), /unavailable/);
});

test("테스트는 선택한 장면·인물·페르소나·발동한 로어북만 보내고 게임 수치를 정규화한다", async () => {
  const coverId = randomUUID();
  const input = prepareStudioPreview({
    ...preview, draft: { ...draft, coverId, assets: [{ id: "a", code: "cup", emotion: "유리잔", coverId: randomUUID() }] },
    shortMode: true, values: { gameXp: "98", ignored: "전송 제외" },
  }, model);
  assert.equal(input.prompt.name, "민지");
  assert.ok(!input.prompt.work.includes(basic.description), "공개 소개는 비공개 AI 요약 대신 보내지 않는다");
  assert.equal(input.prompt.preview.multiplier, 1);
  assert.equal(input.prompt.persona, "동네 이웃");
  assert.equal(input.prompt.preview.short, true);
  for (const text of ["@한별@ 민지", actor.profile, "빨간 지도", "유리잔"]) assert.ok(input.prompt.work?.includes(text));
  assert.deepEqual(input.lorebooks, ["로어북 1"]);
  assert.doesNotMatch(JSON.stringify(input.prompt), /맑은 오후|비활성 설정|전송 제외|coverId|\/files/);
  assert.ok(!JSON.stringify(input.prompt).includes(coverId));
  assert.match(input.prompt.status!.current, /경험치="98"/);
  const result = await runStudioPreview(input, {
    async *generate() { yield "찾았어.\n<hu"; yield 'd 경험치="112" 레벨="99" 체력="999"/>'; },
    async check() { return false; },
  });
  await assert.rejects(runStudioPreview(input, {
    async *generate() { yield "지도를 보려면 /fi"; yield "les/private.webp"; },
    async check() { return true; },
  }), /policy/);
  assert.equal(result.text, "찾았어.");
  assert.equal(result.statusWindow?.values.gameLevel, "2");
  assert.equal(result.statusWindow?.values.gameStat0, "100");
  assert.doesNotMatch(JSON.stringify(result), /<hud|비활성 설정|인물 설정/);
  for (const other of [{ scenarioIndex: 2 }, { personaIndex: 1 }, { messages: [] },
    { messages: Array(PREVIEW_CHAT_LIMIT + 1).fill(messages[0]) }]) {
    assert.throws(() => prepareStudioPreview({ ...preview, ...other }, model), /invalid_input/);
  }
});

test("생성·이식·추천 필드에서 일반 등급과 주소 검사를 적용하고 JSON 오류는 결과와 구분한다", () => {
  for (const source of ["등급: 청소년 이용 불가", "이용 대상: 성인", '서점 카드. {"isAdult": "true"}',
    '{"data":{"isAdult":true}}', '{"isAdu\\u006ct":true}', '{"name":"\\uae08지표식"}', "외부 https://example.com"]) {
    assert.throws(() => prepareStudioTool("/studio/transfer", { source }), /unsafe_input/);
  }
  assert.throws(() => prepareStudioPreview({ ...preview, draft: { ...draft, name: "금지", systemPrompt: "{{char}}표식" } }, model), /unsafe_input/);
  assert.ok(prepareStudioTool("/studio/transfer", { source: "등장인물은 모두 성인이다." }).options.prompt);
  const details = prepareStudioTool("/studio/generate", { kind: "details", draft: basic });
  assert.deepEqual(details.parse('{"jobs":["사서"],"interestTags":["📜 고문서","지도"]}'),
    { details: { jobs: ["사서"], interestTags: ["지도"] } });
  assert.throws(() => details.parse('{"interestTags":["판정보류"]}'), /unsafe_output/);
  assert.throws(() => details.parse('{"jobs":["사서","금지표식"]}'), /unsafe_output/);
  const profile = prepareStudioTool("/studio/generate", { kind: "profile", draft: basic });
  assert.throws(() => profile.parse('{"name":"별","description":"금지표식"}'), /unsafe_output/);
  assert.throws(() => profile.parse("not json"), /invalid_output/);
  const prepared = prepareStudioPreview(preview, model);
  const suggest = prepareStudioSuggestions("suggest", prepared.prompt);
  assert.ok(suggest.options.output);
  assert.doesNotMatch(suggest.options.prompt, /<hud|statusWindow/);
  assert.deepEqual(suggest.parse('{"suggestions":["“네.” (웃는다)","무슨 일인데?","조용히 기다린다."]}').suggestions,
    ["“네.” (웃는다)", "무슨 일인데?", "조용히 기다린다."]);
  assert.throws(() => suggest.parse('["대사" (동작)]'), /invalid_output/);
  assert.throws(() => suggest.parse('{"suggestions":["금지표식"]}'), /unsafe_output/);
  assert.throws(() => suggest.parse('{"suggestions":["/files/user/private.webp"]}'), /unsafe_output/);
});

for (const key of Object.keys(process.env)) {
  if (/^(DATABASE_|VERCEL|STORAGE_|SUPABASE_|S3_|R2_|VENICE_|OPENAI_|RESEND_|MAIL_|FIRSTPAY_|TOSS_|DISCORD_|NICE_|IDENTITY_|APPLE_|GOOGLE_|KAKAO_|FCM_|APNS_|AWS_|BETTER_AUTH_|MOBILE_)/.test(key))
    delete process.env[key];
}
Object.assign(process.env, {
  PGLITE_DIR: "memory://", MOBILE_CONFIG: JSON.stringify(local), BETTER_AUTH_SECRET: randomBytes(32).toString("hex"),
});
let token = "", uid = "";
const background: Promise<unknown>[] = [];
async function call(path: string, body: unknown, expected = 200, code?: string, signal?: AbortSignal) {
  const req = new Request("http://" + local.host + "/api/mobile/v1" + path, {
    method: path === "/me/age" ? "PUT" : "POST", signal, body: JSON.stringify(body),
    headers: {
      host: local.host, "x-app-build": "1", "x-contract": "1", "content-type": "application/json",
      ...(token ? { authorization: "Bearer " + token } : {}),
    },
  });
  const res = await mobileRequest(req, task => background.push(task));
  const json = await res.json();
  assert.equal(res.status, expected, path + " " + json.error?.code);
  assert.equal(json.v, 1);
  if (code) assert.equal(json.error?.code, code);
  if (expected !== 200) assert.equal(json.data, undefined);
  return json.data;
}

async function consent(action: "allow" | "revoke") {
  const [current] = await getConsents(db, uid);
  const changed = await setConsent(db, uid, "chat_memory", { action, rev: current.rev, manifestHash: current.manifestHash }, "web");
  assert.equal(changed?.action, action);
}

before(async () => {
  await prepareLocal();
  uid = (await webFixture()).userId;
  token = (await call("/bootstrap", { platform: "ios", build: 1, nonce: randomUUID(), bridgeVersions: [1] })).access;
  await call("/studio/preview", preview, 401, "expired");
  token = (await call("/auth/email", { mode: "login", ...reader })).access;
  await call("/studio/preview", preview, 403, "age_required");
  await call("/me/age", { band: "19_plus", rev: 0 });
  await call("/studio/preview", preview, 403, "consent_required");
  await consent("allow");
});
after(async () => {
  await Promise.all(background);
  await closeDb();
});

test("V1 모든 제작 도구는 제작자와 대화 동의를 확인하고 저장과 결제를 하지 않는다", async () => {
  const counts = () => Promise.all([db.$count(characters), db.$count(chatRooms), db.$count(pointTransactions),
    db.$count(aiUsage), getBalance(uid)]);
  const previous = await counts();
  for (const [kind, field] of Object.entries({ profile: "name", systemPrompt: "systemPrompt", details: "details", scenario: "firstMessage" })) {
    const result = await call("/studio/generate", { kind, draft, scenarioIndex: 1 });
    assert.ok(result.mock && result[field]);
  }
  for (const idea of [undefined, "character", "game"]) {
    const result = await call("/studio/transfer", { source: "새벽 서점의 단서", idea });
    assert.ok(result.mock && result.data.name);
    if (idea === "game") assert.ok(result.data.goal && result.data.rules);
  }
  const cast = await call("/studio/cast/candidates", { name: basic.name, systemPrompt: basic.systemPrompt });
  assert.ok(cast.mock && cast.candidates[0].name);
  for (const kind of ["suggest", "narrate"]) {
    const result = await call("/studio/preview", { ...preview, kind, messages: [] });
    assert.equal(result.suggestions.length, 3);
  }
  const result = await call("/studio/preview", preview);
  assert.ok(result.mock && result.text);
  assert.equal(result.statusWindow.values.gameXp, "25");
  assert.deepEqual(result.lorebooks, ["로어북 1"]);
  assert.deepEqual(await counts(), previous);
});

test("성인 원본, 숨은 항목, 다른 계정 표지, 자격 상실, 취소와 사용자별 한도를 차단한다", async () => {
  const body = { kind: "profile", draft: basic };
  await call("/studio/generate", { ...body, draft: { ...basic, isAdult: true } }, 422, "unsafe_input");
  await call("/studio/transfer", { source: '{"isAdult":true,"name":"서점"}' }, 422, "unsafe_input");
  await call("/studio/preview", { ...preview, draft: { ...draft, coverId: randomUUID() } }, 400, "invalid_input");
  await call("/studio/preview", { ...preview, draft: { ...draft, keywordBooks: [{ ...draft.keywordBooks[1], content: "금지표식" }] } }, 422, "unsafe_input");
  await call("/studio/generate", body, 401, "expired", AbortSignal.abort());
  await db.update(user).set({ creatorVerifiedAt: null }).where(eq(user.id, uid));
  await call("/studio/generate", body, 403, "identity_required");
  await db.update(user).set({ creatorVerifiedAt: new Date() }).where(eq(user.id, uid));
  await rateLimit("feature:generate:" + uid, 30, 3600, 30);
  await call("/studio/generate", body, 429, "rate_limited");
});

test("스트림 도중 동의를 철회하고 다시 허용해도 과거 응답은 폐기하고 출력 보류를 입력 오류와 구분한다", async t => {
  const generate = t.mock.method(mockProvider, "generate", async function* () {
    await consent("revoke");
    await consent("allow");
    yield "모델에서 도착한 답변.";
  });
  await call("/studio/preview", preview, 403, "consent_required");
  generate.mock.mockImplementation(async function* () {
    yield "시작.\n금지";
    yield "표식";
  });
  await call("/studio/preview", preview, 422, "unsafe_output");
});
