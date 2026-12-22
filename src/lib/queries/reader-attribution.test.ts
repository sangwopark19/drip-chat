import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { migrate } from "drizzle-orm/pglite/migrator";
import { eq } from "drizzle-orm";
import { closeDb, db, getDb } from "@/db";
import { adGuestTrials, analyticsSessions, characters, chatRooms, user } from "@/db/schema";
import { AD_WORK } from "@/lib/guest/scenes";
import { readerFunnel } from "./reader-funnel";

delete process.env.DATABASE_URL;
process.env.PGLITE_DIR = "memory://";
before(() => migrate(getDb() as Parameters<typeof migrate>[0], { migrationsFolder: "./drizzle" }));
after(closeDb);

const at = (hours: number) => new Date(Date.parse("2025-01-01T00:00:00+09:00") + hours * 3_600_000);

test("외부 인증 후 서버에서 이관된 방문만 보완하며 중복 계정과 인증 전환 링크를 건너뛴다", async () => {
  await db.insert(user).values([
    { id: "maker", name: "제작자", email: "maker@example.invalid", createdAt: at(1) },
    { id: "returning", name: "기존 회원", email: "returning@example.invalid", createdAt: at(2) },
    { id: "cross", name: "새 회원", email: "cross@example.invalid", createdAt: at(52) },
  ]);
  const campaign = { utmSource: "instagram", utmMedium: "paid_social", utmCampaign: "areun_ig_dec26" };
  await db.insert(analyticsSessions).values([
    { ...campaign, id: "source", visitorId: "source", consent: true, startedAt: at(51),
      landingPath: "/character/" + AD_WORK, utmContent: "chae_reel_a", utmTerm: "traffic_feed" },
    { ...campaign, id: "callback", visitorId: "callback", userId: "cross", consent: true, startedAt: at(51.7),
      landingPath: "/signup", utmContent: "browser_switch", utmTerm: "private_term" },
  ]);
  const [work] = await db.insert(characters).values({ id: AD_WORK, creatorId: "maker", name: "이관 테스트" }).returning();
  const [room] = await db.insert(chatRooms).values({
    userId: "cross", characterId: work.id, createdAt: at(52.2), guestTurns: 2,
  }).returning();
  const find = async () => (await readerFunnel(at(50), at(54))).cohorts.filter(c => c.dimension === "source");
  assert.ok(!(await find()).some(c => c.label.includes("chae_reel_a") || c.label.includes("private_term")));
  await db.insert(adGuestTrials).values({
    sessionId: "source", userId: "cross", roomId: room.id, firstAt: at(51.2), importedThrough: at(52.2),
  });
  const rows = await find();
  assert.equal(rows.length, 1);
  assert.equal(rows[0].members, 1);
  assert.ok(rows[0].label.endsWith("chae_reel_a · traffic_feed"));

  // 같은 브라우저의 인증 복귀에도 소재가 남지만 세트 표식은 사라질 수 있다.
  for (const landingPath of ["/login", "/signup"]) {
    await db.update(analyticsSessions).set({
      landingPath, utmContent: "chae_reel_a", utmTerm: "",
    }).where(eq(analyticsSessions.id, "callback"));
    const [source] = await find();
    assert.equal(source.label, rows[0].label, landingPath);
  }

  // 실제 방문이 다른 계정으로 바뀌었다면 이관 기록만으로 그 출처를 차지하지 않는다.
  await db.update(analyticsSessions).set({ userId: "returning" }).where(eq(analyticsSessions.id, "source"));
  const [fallback] = await find();
  assert.equal(fallback.members, 1);
  assert.ok(fallback.label.endsWith("chae_reel_a"));
});

test("다른 기기에서 내부 계정으로 이관된 익명 광고 방문은 독자 방문에서도 제외한다", async () => {
  await db.insert(user).values({
    id: "internal-admin", name: "관리자", email: "internal-admin@example.invalid", role: "admin", createdAt: at(195),
  });
  await db.insert(analyticsSessions).values({
    id: "internal-transfer", visitorId: "anonymous-visitor", consent: true, startedAt: at(200),
    landingPath: "/character/" + AD_WORK, utmSource: "youtube", utmMedium: "paid_social",
    utmCampaign: "chae_xmas26_shorts", utmContent: "return_dialogue",
  });
  const count = async () => (await readerFunnel(at(199), at(202))).entries.find(e => e.dimension === "total")!.browsers;
  assert.equal(await count(), 1);
  await db.insert(adGuestTrials).values({
    sessionId: "internal-transfer", userId: "internal-admin", firstAt: at(200.1), importedThrough: at(200.5),
  });
  assert.equal(await count(), 0);
});
