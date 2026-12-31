import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/pglite/migrator";
import { closeDb, db, getDb } from "@/db";
import { roomClassifications } from "@/db/mobile-access";
import { characters, chatRooms, messages, personas, user } from "@/db/schema";
import type { CharacterWithMeta } from "@/lib/queries/characters";
import { READER_WORD_SINCE } from "@/lib/reader-word";
import { buildChatContext, resolvePersona } from "./context";

process.env.PGLITE_DIR = "memory://";
delete process.env.DATABASE_URL;
delete process.env.VENICE_API_KEY;

const userId = "reader";
const since = READER_WORD_SINCE.getTime();
let characterId = "";

before(async () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await migrate(getDb() as any, { migrationsFolder: "./drizzle" });
  await db.insert(user).values({ id: userId, name: "독자", email: "reader@test.local" });
  const [character] = await db.insert(characters).values({
    creatorId: userId, name: "차무겸", systemPrompt: "{{user}} 씨를 지켜본다.",
    scenarios: [{ id: "s1", title: "야근", situation: "{{user}}가 검수한 교재", firstMessage: "\"{{user}}는 여기서 기다려.\"", date: "", location: "", playGuide: "", replySuggestions: [] }],
  }).returning({ id: characters.id });
  characterId = character.id;
});
after(() => closeDb());

async function openRoom(offset: number, input: { adScene?: string; alias?: string; messageAt?: number; personaId?: string; branchedFrom?: string } = {}) {
  const [room] = await db.insert(chatRooms).values({
    userId, characterId, adScene: input.adScene, personaId: input.personaId, branchedFrom: input.branchedFrom, createdAt: new Date(since + offset),
  }).returning();
  if (input.alias !== undefined) await db.insert(roomClassifications).values({ roomId: room.id, adultSeen: false, alias: input.alias });
  if (input.messageAt !== undefined) {
    await db.insert(messages).values([0, 1000].map((ms) => ({
      id: `${room.id}-${ms}`, roomId: room.id, role: "user", content: "안녕", createdAt: new Date(since + input.messageAt! + ms),
    })));
  }
  return room;
}
const nameOf = async (...input: Parameters<typeof openRoom>) => (await resolvePersona(await openRoom(...input))).name;

test("이름을 정하지 않은 방은 이야기를 시작한 시각으로 '나'와 '당신'을 가른다", async () => {
  assert.equal(await nameOf(-1), "나");
  assert.equal(await nameOf(0), "당신");
  assert.equal(await nameOf(1000, { messageAt: 5000 }), "당신");
  assert.equal(await nameOf(1000, { messageAt: -5000 }), "나", "옛 방에서 분기한 방");
  assert.equal(await nameOf(1000, { adScene: "wish" }), "나");
});

test("분기한 방은 갈라져 나온 이야기의 말을 이어 간다", async () => {
  // 기준 시각 전에 방을 만들어 두고 첫 말은 그 뒤에 보낸 이야기: 방도 복사된 메시지도 기준 뒤라 원래 방의 시각을 봐야 한다.
  const old = await openRoom(-1000, { messageAt: 5000 });
  assert.equal((await resolvePersona(old)).name, "나");
  const branch = await openRoom(60_000, { messageAt: 5000, branchedFrom: old.id });
  assert.equal((await resolvePersona(branch)).name, "나");
  assert.equal(await nameOf(120_000, { messageAt: 5000, branchedFrom: branch.id }), "나", "분기한 방에서 다시 분기");
  const fresh = await openRoom(1000, { messageAt: 5000 });
  assert.equal(await nameOf(60_000, { messageAt: 5000, branchedFrom: fresh.id }), "당신");
  assert.equal(await nameOf(60_000, { messageAt: 5000, branchedFrom: "00000000-0000-4000-8000-000000000000" }), "당신", "원래 방이 지워진 분기");
  assert.equal(await nameOf(60_000, { messageAt: -5000, branchedFrom: "00000000-0000-4000-8000-000000000000" }), "나", "지워졌어도 옛 메시지가 남은 분기");
});

test("저장된 방 호칭과 페르소나가 먼저다", async () => {
  assert.equal(await nameOf(1000, { alias: "나" }), "나");
  assert.equal(await nameOf(-1000, { alias: "선배" }), "선배");
  assert.equal(await nameOf(-1000, { alias: "당신" }), "당신");
  const [persona] = await db.insert(personas).values({ userId, name: "민준" }).returning({ id: personas.id });
  const chosen = await resolvePersona(await openRoom(1000, { personaId: persona.id, alias: "선배" }));
  assert.deepEqual([chosen.name, chosen.source], ["민준", "persona"]);
  await db.update(personas).set({ isDefault: true }).where(eq(personas.id, persona.id));
  const automatic = await resolvePersona(await openRoom(1000));
  assert.deepEqual([automatic.name, automatic.source], ["민준", "default"]);
  await db.delete(personas).where(eq(personas.id, persona.id));
});

test("모델에도 같은 말을 넘긴다", async () => {
  const room = await openRoom(1000, { messageAt: 2000 });
  const [row] = await db.select().from(characters).where(eq(characters.id, characterId));
  const { system, turns } = await buildChatContext({
    room, character: row as unknown as CharacterWithMeta, persona: await resolvePersona(room), memoryLimit: 20, adultLevel: null,
  });
  assert.match(system, /# 상대\(당신\) 정보\n- 이름: 당신/);
  assert.match(system, /당신을 지켜본다\./);
  assert.ok(turns.some((turn) => turn.content.includes("당신이 검수한 교재") && turn.content.includes("당신은 여기서 기다려.")));
});
