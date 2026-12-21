import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { migrate } from "drizzle-orm/pglite/migrator";
import { eq } from "drizzle-orm";
import { closeDb, db, getDb } from "@/db";
import { aiUsage, analyticsEvents, analyticsSessions, characters, chatRooms, messages, orders, referrals, user } from "@/db/schema";
import { mayAcceptInvite } from "./invite-eligibility";
import { insightRows, sceneInsights } from "./scene-insights";

delete process.env.DATABASE_URL;
process.env.PGLITE_DIR = "memory://";
process.env.ANALYTICS_INTERNAL_USER_IDS = "internal";
before(async () => { await migrate(getDb() as Parameters<typeof migrate>[0], { migrationsFolder: "./drizzle" }); });
after(closeDb);

const scenes = [{ key: "ca1dabcdef", title: "비 오는 날" }, { key: "ca2dabcdef", title: "다음 날" }];
const total = { scene: null, arrivals: 21, shares: 1, accounts: 19, newcomers: 14, active: 14, joinedActive: 12, five: 5, returning: 6, charged: 3, paid: 2 };

test("작은 표본과 나머지 집단이 작은 결제 수치는 숨기고 전체와 일부를 동시에 내주지 않는다", () => {
  assert.deepEqual(insightRows([{ ...total, arrivals: 9 }], scenes), []);
  const rows = insightRows([total, { ...total, scene: scenes[0].key, arrivals: 17 },
    { ...total, scene: scenes[1].key, arrivals: 4 }], scenes);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].charged, "—");
  assert.equal(rows[0].active, "10~14");
  assert.equal(rows[0].shares, "—");
  assert.equal(insightRows([{ ...total, charged: 18 }], scenes)[0].charged, "—");
  assert.deepEqual(insightRows([total, ...scenes.map(s => ({ ...total, scene: s.key, arrivals: 10 }))], scenes).map(r => r.label), scenes.map(s => s.title));
});

test("본인 공개작의 연결된 유입과 새 메시지, 한국 날짜 재대화, 해당 방의 순액 양수 단건 실충전과 유료 사용만 센다", async () => {
  const at = (hours: number) => new Date(Date.parse("2025-05-31T00:00:00+09:00") + hours * 3_600_000);
  const ids = [...Array.from({ length: 14 }, (_, i) => "reader" + i), "owner", "internal", "admin", "review", "optOut"];
  await db.insert(user).values(ids.map(id => ({
    id, name: id, role: id === "admin" ? "admin" : "user", createdAt: at(2),
    email: id + (id === "review" ? "@review.areun.ai" : "@example.invalid"),
  })));
  const [work, other] = await db.insert(characters).values(["작품", "다른 작품"].map(name => ({
    creatorId: "owner", name, status: "published", visibility: "public", moderation: "ok", reviewStatus: "approved",
  }))).returning();
  const path = "/character/" + work.id;
  for (const [index, id] of ids.entries()) {
    await db.insert(analyticsSessions).values({
      id, visitorId: id, userId: id, startedAt: at(1), landingPath: path,
      consent: id !== "optOut", utmMedium: "creator", utmCampaign: "scene_share", utmContent: "own-" + scenes[0].key,
    });
    if (index < 5) await db.insert(analyticsEvents).values({
      id, sessionId: id, type: "event", path, name: "scene_shared", props: { scene: scenes[0].key }, createdAt: at(3),
    });
    const [room, otherRoom] = await db.insert(chatRooms).values([work, other].map(w => ({
      userId: id, characterId: w.id, createdAt: at(3),
    }))).returning();
    await db.insert(messages).values([4, 5, 6, 7, 8, 25].map(hour => ({
      role: "assistant", roomId: room.id, readerSubmit: index < 10 && (hour < 25 || index < 5),
      createdAt: at(hour), content: "비공개", id: id + "_" + hour,
    })));
    await db.insert(orders).values({
      id, userId: id, kind: "charge", roomId: index === 7 ? otherRoom.id : room.id, productId: "item", orderName: "상품",
      status: "paid", createdAt: at(3), paidAt: at(4), amount: 1000, refundedAmount: index < 6 ? 100 : index === 6 ? 1000 : 0,
      provider: index > 7 ? "mock" : "firstpay",
    });
    await db.insert(aiUsage).values({ userId: id, roomId: room.id, characterId: work.id, paidDrips: 5, createdAt: at(5), kind: "chat", modelId: "test" });
  }
  const run = (owner = "owner") => sceneInsights(work.id, owner, scenes, at(72));
  const result = await run();
  assert.deepEqual(result, {
    from: "2025-05-05", until: "2025-06-01",
    rows: [{ label: "작품 전체", arrivals: "10~14", shares: "5~9", newcomers: "10~14", active: "10~14",
      joinedActive: "10~14", five: "10~14", returning: "5~9", charged: "5~9", paid: "5~9" }],
  });
  assert(!JSON.stringify(result).includes("reader"));
  assert.deepEqual((await run("reader1")).rows, []);
  await db.update(characters).set({ visibility: "link" }).where(eq(characters.id, work.id));
  assert.deepEqual((await run()).rows, []);
});

test("추천인은 담기와 등록 직전에 본인·기간·중복·맞초대를 확인한다", async () => {
  const joined = new Date("2025-05-01T00:00:00+09:00");
  const day = 86_400_000;
  await db.insert(user).values(["a", "b", "c"].map(id => ({ id, name: id, email: id + "@example.invalid", createdAt: joined })));
  assert.equal(await mayAcceptInvite("a", "a", +joined), false);
  assert.equal(await mayAcceptInvite("a", "b", +joined + 7 * day), true);
  assert.equal(await mayAcceptInvite("a", "b", +joined + 7 * day + 1), false);
  await db.insert(referrals).values({ refereeId: "a", referrerId: "b" });
  assert.equal(await mayAcceptInvite("a", "c", +joined + day), false);
  assert.equal(await mayAcceptInvite("b", "a", +joined + day), false);
  assert.equal(await mayAcceptInvite("c", "b", +joined + day), true);
});
