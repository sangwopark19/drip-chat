import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/pglite/migrator";
import { nanoid } from "nanoid";
import { closeDb, db, getDb } from "@/db";
import { characters, chatRooms, messages, user, worlds } from "@/db/schema";
import { buildChatContext } from "@/lib/chat/context";
import { lorebookExtraCost } from "@/lib/chat/pricing";
import type { CharacterWithMeta } from "@/lib/queries/characters";
import { reviewWorld } from "./review";
import { deleteWorld, saveWorld } from "./store";

/*
 * 본 채팅의 문맥 조립(buildChatContext)이 연결한 세계관의 승인본을 턴마다 새로 읽어 넣는지 확인한다.
 * 공개 작품에 연결한 세계관은 고친 내용이 세계관 심사를 통과한 뒤에야 독자 대화에 쓰인다.
 * 메모리 PGlite에 실제 마이그레이션을 적용한다. 실행: pnpm test
 */

process.env.PGLITE_DIR = "memory://";
delete process.env.DATABASE_URL;
delete process.env.VENICE_API_KEY;

before(async () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await migrate(getDb() as any, { migrationsFolder: "./drizzle" });
});
after(() => closeDb());

async function makeUser(name: string) {
  const id = nanoid();
  await db.insert(user).values({ id, name, email: `${id}@test.local` });
  return id;
}

const WORLD = {
  name: "아스테리아",
  prompt: "마법이 금지된 대륙. {{char}}는 왕립 도서관 소속이다.",
  keywordBooks: [
    { id: "w1", title: "왕국", keywords: ["왕국"], content: "세계관: 아스테리아 왕국" },
    { id: "w2", title: "마탑", keywords: ["마탑"], content: "세계관: 금지된 마탑" },
  ],
};

async function setup(worldId: string | null, creatorId: string, visibility = "public") {
  const [character] = await db
    .insert(characters)
    .values({
      creatorId,
      worldId,
      name: "서하",
      description: "사서",
      systemPrompt: "{{char}}는 조용하다.",
      status: "published",
      visibility,
      keywordBooks: [{ id: "o1", title: "카페", keywords: ["카페"], content: "작품: 학교 앞 카페" }],
    })
    .returning();
  const reader = await makeUser("독자");
  const [room] = await db.insert(chatRooms).values({ userId: reader, characterId: character.id }).returning();
  await db.insert(messages).values({ id: nanoid(), roomId: room.id, role: "user", content: "왕국 근처 카페에 가자. 마탑은 어디야?" });
  const build = async () => {
    // 채팅 라우트처럼 요청마다 작품을 새로 읽는다.
    const [fresh] = await db.select().from(characters).where(eq(characters.id, character.id));
    return buildChatContext({
      room,
      character: fresh as unknown as CharacterWithMeta,
      persona: { name: "민준", description: "" },
      memoryLimit: 20,
      replyChars: 1500,
      adultLevel: null,
    });
  };
  return { character, room, build };
}

const withoutWorld = (system: string) =>
  system
    .split("\n\n")
    .filter((section) => !section.startsWith("# 세계관"))
    .join("\n\n");

test("본 채팅은 연결한 세계관을 캐릭터 절 앞에 넣고, 세계관 로어북을 작품 로어북 뒤에 이어 적용 개수·추가 차감에 함께 센다", async () => {
  const creator = await makeUser("제작자");
  const saved = await saveWorld(creator, WORLD);
  assert.ok(saved.ok);
  const linked = await setup(saved.data.world.id, creator);
  const plain = await setup(null, creator);

  const built = await linked.build();
  assert.ok(built.system.includes("# 세계관 · 아스테리아\n마법이 금지된 대륙. 서하는 왕립 도서관 소속이다.\n\n# 캐릭터 정보\n- 이름: 서하"));
  assert.equal(built.context, "# 관련 설정 (로어북)\n- 작품: 학교 앞 카페\n- 세계관: 아스테리아 왕국\n- 세계관: 금지된 마탑");
  assert.equal(built.lorebookApplied, 3);
  assert.equal(lorebookExtraCost(built.lorebookApplied), 0);

  // 세계관을 연결하지 않은 같은 작품: 세계관 절과 세계관 로어북만 빠지고 나머지는 글자 그대로 같다.
  const base = await plain.build();
  assert.ok(!base.system.includes("# 세계관"));
  assert.equal(base.system, withoutWorld(built.system));
  assert.equal(base.context, "# 관련 설정 (로어북)\n- 작품: 학교 앞 카페");
  assert.equal(base.lorebookApplied, 1);
  assert.deepEqual(base.turns, built.turns);
});

const EDITED = {
  ...WORLD,
  prompt: "마법이 허용된 대륙.",
  keywordBooks: [{ id: "w1", title: "왕국", keywords: ["왕국"], content: "세계관: 새 왕국" }],
};

test("공개 작품에 연결한 세계관을 고치면 심사를 통과한 다음 턴부터 반영된다. 그 전에는 이전 승인본으로 답하고, 지우면 세계관 없이 이어진다", async (t) => {
  t.mock.method(console, "error", () => {});
  const creator = await makeUser("제작자");
  const saved = await saveWorld(creator, WORLD);
  assert.ok(saved.ok);
  const worldId = saved.data.world.id;
  const { build } = await setup(worldId, creator);
  const first = await build();

  // 같은 세계관이면 시스템 프롬프트가 그대로다 (프롬프트 캐시 유지).
  assert.equal((await build()).system, first.system);

  const edited = await saveWorld(creator, EDITED, worldId);
  assert.ok(edited.ok);
  assert.equal(edited.data.review, true);
  // 심사 전: 독자 대화는 이전 승인본 그대로다 (고친 내용이 한 글자도 들어가지 않는다).
  assert.deepEqual(await build(), first);

  // 판정에 실패해 심사 대기로 남아도, 반려돼도 이전 승인본이 쓰인다.
  assert.equal(await reviewWorld(worldId, { judge: async () => null }), "pending");
  assert.deepEqual(await build(), first);
  assert.equal(await reviewWorld(worldId, { judge: async () => ({ pass: false, flags: ["hate"], reason: "차별 표현" }) }), "rejected");
  assert.deepEqual(await build(), first);

  // 고쳐서 통과하면 다음 턴부터 반영된다.
  const fixed = await saveWorld(creator, { ...EDITED, prompt: "마법이 허용된 대륙이다." }, worldId);
  assert.ok(fixed.ok);
  assert.deepEqual(await build(), first);
  assert.equal(await reviewWorld(worldId), "approved");
  const second = await build();
  assert.ok(second.system.includes("# 세계관 · 아스테리아\n마법이 허용된 대륙이다.\n\n# 캐릭터 정보"));
  assert.ok(!second.system.includes("마법이 금지된 대륙"));
  assert.equal(second.context, "# 관련 설정 (로어북)\n- 작품: 학교 앞 카페\n- 세계관: 새 왕국");
  assert.equal(withoutWorld(second.system), withoutWorld(first.system), "세계관 절만 바뀐다");

  assert.ok((await deleteWorld(creator, worldId)).ok);
  const third = await build();
  assert.equal(third.system, withoutWorld(first.system));
  assert.equal(third.context, "# 관련 설정 (로어북)\n- 작품: 학교 앞 카페");
  assert.equal(third.lorebookApplied, 1);
});

test("비공개 작품에만 연결한 세계관은 고치면 다음 턴부터 바로 반영된다", async () => {
  const creator = await makeUser("제작자");
  const saved = await saveWorld(creator, WORLD);
  assert.ok(saved.ok);
  const { build } = await setup(saved.data.world.id, creator, "private");
  const first = await build();

  const edited = await saveWorld(creator, EDITED, saved.data.world.id);
  assert.ok(edited.ok);
  assert.equal(edited.data.review, false, "제작자만 쓰는 작품이라 심사하지 않는다");
  const second = await build();
  assert.ok(second.system.includes("# 세계관 · 아스테리아\n마법이 허용된 대륙.\n\n# 캐릭터 정보"));
  assert.equal(second.context, "# 관련 설정 (로어북)\n- 작품: 학교 앞 카페\n- 세계관: 새 왕국");
  assert.equal(withoutWorld(second.system), withoutWorld(first.system));
});

test("방의 로어북 적용 개수를 넘으면 세계관 항목이 먼저 밀리고, 작품 제작자의 것이 아닌 세계관은 쓰지 않는다", async () => {
  const creator = await makeUser("제작자");
  const saved = await saveWorld(creator, WORLD);
  assert.ok(saved.ok);
  const { room, build } = await setup(saved.data.world.id, creator);

  await db.update(chatRooms).set({ lorebookLimit: 2 }).where(eq(chatRooms.id, room.id));
  const [limitedRoom] = await db.select().from(chatRooms).where(eq(chatRooms.id, room.id));
  Object.assign(room, limitedRoom);
  const limited = await build();
  assert.equal(limited.context, "# 관련 설정 (로어북)\n- 작품: 학교 앞 카페\n- 세계관: 아스테리아 왕국");
  assert.equal(limited.lorebookApplied, 2);

  // 세계관의 주인이 바뀐 상황을 DB에서 직접 만든다(화면·액션으로는 만들 수 없다).
  const stranger = await makeUser("다른 제작자");
  await db.update(worlds).set({ creatorId: stranger }).where(eq(worlds.id, saved.data.world.id));
  const foreign = await build();
  assert.ok(!foreign.system.includes("# 세계관"));
  assert.equal(foreign.context, "# 관련 설정 (로어북)\n- 작품: 학교 앞 카페");
});
