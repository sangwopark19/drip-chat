import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/pglite/migrator";
import { closeDb, db, getDb } from "@/db";
import { analyticsEvents, analyticsSessions } from "@/db/schema";
import { pruneAnalytics } from "./retention";

delete process.env.DATABASE_URL;
process.env.PGLITE_DIR = "memory://";
before(async () => { await migrate(getDb() as Parameters<typeof migrate>[0], { migrationsFolder: "./drizzle" }); });
after(closeDb);

const ago = (days: number) => new Date(Date.now() - days * 86_400_000);

test("이벤트 180일·방문 1년이 지난 것만 지우고, 오래전에 시작해 최근까지 이어진 방문은 남긴다", async () => {
  await db.insert(analyticsSessions).values([
    { id: "expired", startedAt: ago(400), lastSeenAt: ago(366) },
    { id: "long-lived", startedAt: ago(400), lastSeenAt: ago(1) },
    { id: "recent", startedAt: ago(10), lastSeenAt: ago(10) },
  ]);
  await db.insert(analyticsEvents).values([
    { id: "old", sessionId: "long-lived", type: "pageview", path: "/", createdAt: ago(181) },
    { id: "kept", sessionId: "long-lived", type: "pageview", path: "/", createdAt: ago(179) },
  ]);
  assert.deepEqual(await pruneAnalytics(), { events: 1, sessions: 1 });
  assert.deepEqual((await db.select({ id: analyticsSessions.id }).from(analyticsSessions)).map(r => r.id).sort(), ["long-lived", "recent"]);
  assert.deepEqual((await db.select({ id: analyticsEvents.id }).from(analyticsEvents)).map(r => r.id), ["kept"]);
});

test("한 번에 지우는 양보다 많이 밀려도 나눠서 모두 지운다", async () => {
  await db.execute(sql`insert into analytics_sessions(id, started_at, last_seen_at)
    select 'bulk' || g, now() - interval '400 days', now() - interval '400 days' from generate_series(1, 5001) g`);
  await db.execute(sql`insert into analytics_events(id, session_id, type, path, created_at)
    select 'bulk' || g, 'long-lived', 'pageview', '/', now() - interval '200 days' from generate_series(1, 10001) g`);
  assert.deepEqual(await pruneAnalytics(), { events: 10_001, sessions: 5_001 });
  assert.deepEqual(await pruneAnalytics(), { events: 0, sessions: 0 });
});
