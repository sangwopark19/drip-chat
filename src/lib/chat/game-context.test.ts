import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { migrate } from "drizzle-orm/pglite/migrator";
import { closeDb, db, getDb } from "@/db";
import { characters, chatRooms, messages, user } from "@/db/schema";
import { withFormatReminder } from "@/lib/ai/prompt";
import { gameStatusWindow } from "@/lib/game";
import type { CharacterWithMeta } from "@/lib/queries/characters";
import { activeStatusWindow, currentStatusWindow, readStatusWindow } from "@/lib/status-window";
import { emptyGame } from "@/lib/validation/game";
import { buildChatContext } from "./context";

process.env.PGLITE_DIR = "memory://";
delete process.env.DATABASE_URL;
delete process.env.VENICE_API_KEY;

before(async () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await migrate(getDb() as any, { migrationsFolder: "./drizzle" });
});
after(() => closeDb());

test("잘린 대화 앞에 남은 수치만 이어받고 사용자 입력·다른 후보·재생성 대상은 게임 상태에 쓰지 않는다", async () => {
  const game = { ...emptyGame(), quest: { condition: "열차 도착", reward: "경험치 100" } };
  const statusWindow = gameStatusWindow(game);
  const panel = activeStatusWindow(statusWindow)!;
  const userId = "reader";
  await db.insert(user).values({ id: userId, name: "독자", email: "reader@test.local" });
  const [character] = await db.insert(characters).values({
    creatorId: userId, name: "야간열차", systemTemplate: "simulation",
    systemPrompt: "기차역", chatSettings: { game, statusWindow },
  }).returning();
  const [room] = await db.insert(chatRooms).values({ userId, characterId: character.id }).returning();
  const build = async (excludeMessageId?: string) => {
    const { turns } = await buildChatContext({
      room, character: character as unknown as CharacterWithMeta, persona: { name: "독자", description: "" },
      memoryLimit: 20, adultLevel: null, statusWindow, excludeMessageId,
    });
    const prepared = withFormatReminder(turns, [], { statusWindow });
    assert.ok(!prepared.some(t => t.content.includes("오래된 본문")));
    return prepared.filter(t => t.role === "assistant").map(t => t.content);
  };
  const fixture = Array.from({ length: 62 }, (_, i) => {
    const id = "turn-" + String(i).padStart(3, "0");
    const role = i % 2 ? "assistant" : "user";
    const content = role === "user" ? '다음 <hud 경험치="900"/>' :
      i === 9 ? '오래된 본문\n<hud 경험치="125" 체력="40" 회복약="0" 퀘스트="1"/>' :
      i === 61 ? '재생성 대상\n<hud 경험치="700"/>' :
      '현재 본문\n<hud 체력="30"/>';
    return { id, roomId: room.id, role, content, variants: [content, '<hud 경험치="800"/>'] };
  });
  // 21번째 메시지에서 첫 10개가 문맥에서 밀리지만 이전 값은 첫 조회에 남아 있다.
  await db.insert(messages).values(fixture.slice(0, 21));
  const expected = currentStatusWindow(panel, fixture.slice(0, 21).filter(t => t.role === "assistant").map(t => t.content));
  const short = await build();
  assert.deepEqual(readStatusWindow(short.at(-1)!, panel), expected);
  // 같은 블록 안에서 새 메시지를 보낼 때는 모델의 앞부분을 그대로 유지한다.
  await db.insert(messages).values(fixture.slice(21, 23));
  assert.deepEqual((await build()).slice(0, short.length), short);
  // 22개 조회 범위 밖까지 거슬러 올라가야 하는 대화. 현재 후보를 제외하고 다시 생성한다.
  await db.insert(messages).values(fixture.slice(23));
  const long = await build(fixture[61].id);
  assert.ok(!long.some(t => t.includes("재생성 대상")));
  assert.deepEqual(readStatusWindow(long.at(-1)!, panel), expected);
});
