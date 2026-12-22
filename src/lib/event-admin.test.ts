import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, test } from "node:test";
import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/pglite/migrator";
import { closeDb, db, getDb } from "@/db";
import { characters, characterTags, characterUpdates, tags, user } from "@/db/schema";
import { contestPicks, saveCharacterTags } from "@/lib/contest-entries";
import { claimsCsv, entriesCsv, eventAdminData } from "@/lib/event-admin";
import { saveEvent, setEventHidden } from "@/lib/event-store";
import { eventToJson } from "@/lib/event-schema";
import { claimEventReward } from "@/lib/event-rewards";
import { classifyEntry, EVENTS, kst, validateEvent, type ContestCandidate, type SiteEvent } from "@/lib/events";

/*
 * 관리자 '이벤트' 화면: 혜택 받은 사람, 해시태그 응모작과 부문, 둘의 대조, CSV.
 * 메모리 PGlite에 실제 마이그레이션을 적용한다. 실행: pnpm test
 */

process.env.PGLITE_DIR = "memory://";
delete process.env.DATABASE_URL;
delete process.env.RESEND_API_KEY;

const event = EVENTS.find((e) => e.slug === "christmas")!;
const contest = event.contest!;
const during = kst("2026-12-15T10:00:00");

before(async () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await migrate(getDb() as any, { migrationsFolder: "./drizzle" });
});
after(() => closeDb());

async function newUser(name: string) {
  const id = randomUUID();
  await db.insert(user).values({ id, name, email: `${id.slice(0, 8)}@test.local`, emailVerified: true });
  return id;
}

async function tagId(name: string) {
  const [row] = await db.insert(tags).values({ name }).onConflictDoNothing().returning({ id: tags.id });
  if (row) return row.id;
  const [found] = await db.select({ id: tags.id }).from(tags).where(eq(tags.name, name));
  return found.id;
}

async function newCharacter(creatorId: string, values: Partial<typeof characters.$inferInsert>, tag: string | null = contest.tag) {
  const [c] = await db
    .insert(characters)
    .values({ creatorId, name: `캐릭터 ${randomUUID().slice(0, 4)}`, status: "published", visibility: "public", ...values })
    .returning({ id: characters.id });
  if (tag) await db.insert(characterTags).values({ characterId: c.id, tagId: await tagId(tag), taggedAt: during, enteredAt: during });
  return c.id;
}

const scenarios = ["기본", "크리스마스"].map((title) => ({
  id: randomUUID(), title, situation: "첫눈", firstMessage: "안녕", date: "", location: "", playGuide: "", replySuggestions: [],
}));

const ok: ContestCandidate = { publishedAt: null, taggedAt: during, enteredAt: during, scenarioCount: 2, isExclusive: true, status: "published", visibility: "public", moderation: "ok", reviewStatus: "approved" };

describe("응모작 판정", () => {
  test("처음 공개한 때로 부문을 나눈다. 경계 시각을 포함한다", () => {
    const at = (s: string) => classifyEntry(contest, { ...ok, publishedAt: kst(s) });
    assert.equal(at("2026-12-14T00:00:00").division?.value, "new");
    assert.equal(at("2026-12-31T23:59:59").division?.value, "new");
    assert.equal(at("2026-12-13T23:59:59").division?.value, "addon");
    assert.equal(at("2025-05-01T00:00:00").division?.value, "addon");
    assert.equal(at("2027-01-01T00:00:00").division, null);
    assert.deepEqual(at("2027-01-01T00:00:00").issues, ["기간 밖에 공개"]);
    assert.deepEqual(at("2026-12-20T00:00:00").issues, []);
  });

  test("신작은 아른 온리를 켜야 하고, 공개 상태와 심사와 숨김을 본다", () => {
    const issues = (c: Partial<ContestCandidate>) => classifyEntry(contest, { ...ok, publishedAt: kst("2026-12-20T00:00:00"), ...c }).issues;
    assert.deepEqual(issues({ isExclusive: false }), ["아른 온리 꺼짐"]);
    assert.deepEqual(classifyEntry(contest, { ...ok, publishedAt: kst("2026-12-01T00:00:00"), isExclusive: false }).issues, []);
    assert.deepEqual(issues({ visibility: "private" }), ["비공개"]);
    assert.deepEqual(issues({ reviewStatus: "pending" }), ["심사 중"]);
    assert.deepEqual(issues({ moderation: "hidden" }), ["운영자 숨김"]);
    assert.deepEqual(classifyEntry(contest, { ...ok, status: "draft" }).issues, ["아직 전체 공개 전", "공개 중 아님"]);
  });

  test("부문 공개 기간이 겹치면 등록 규칙이 막는다", () => {
    const overlap: SiteEvent = {
      ...event,
      contest: { ...contest, divisions: contest.divisions.map((d) => (d.value === "new" ? { ...d, publishedFrom: kst("2026-12-10T00:00:00") } : d)) },
    };
    assert.match(validateEvent(overlap).join("\n"), /다른 부문과 겹친다/);
  });
});

describe("이벤트 명단과 대조", () => {
  test("받은 사람, 응모작, 받기만 한 사람, 조건 맞는 제작자를 센다", async () => {
    const both = await newUser("받고 응모");
    const claimOnly = await newUser("받기만");
    const entryOnly = await newUser("응모만");
    const notExclusive = await newUser("온리 꺼짐");
    const drafted = await newUser("초안");
    assert.equal(await claimEventReward(both, "christmas", "new", during), "granted");
    assert.equal(await claimEventReward(claimOnly, "christmas", "addon", during), "granted");

    await newCharacter(both, { publishedAt: kst("2026-12-15T12:00:00"), isExclusive: true, chatCount: 30 });
    await newCharacter(entryOnly, { publishedAt: kst("2026-11-01T12:00:00"), scenarios });
    await newCharacter(notExclusive, { publishedAt: kst("2026-12-16T12:00:00"), isExclusive: false });
    await newCharacter(drafted, { status: "draft", visibility: "private" });
    // 다른 태그, 지운 캐릭터는 응모작이 아니다
    await newCharacter(entryOnly, { publishedAt: kst("2026-12-15T12:00:00") }, "순애");
    await newCharacter(entryOnly, { publishedAt: kst("2026-12-15T12:00:00"), status: "deleted" });

    const data = await eventAdminData(event);
    assert.deepEqual(data.summary, {
      claimed: 2,
      cap: 100,
      byChoice: [
        { label: "크리스마스 신작", count: 1 },
        { label: "크리스마스 이야기 더하기", count: 1 },
        { label: "둘 다", count: 0 },
      ],
      entries: 4,
      byDivision: [
        { label: "크리스마스 신작", count: 2 },
        { label: "크리스마스 이야기 더하기", count: 1 },
      ],
      needsCheck: 2,
      qualifiedCreators: 2,
      claimOnly: 1,
      entryOnly: 3,
    });
    // 대화가 많은 응모작부터
    assert.equal(data.entries[0].creatorName, "받고 응모");
    assert.equal(data.entries[0].creditClaimed, true);
    const mine = data.claims.find((c) => c.userId === both)!;
    assert.equal(mine.entries, 1);
    assert.equal(mine.validEntries, 1);
    assert.equal(data.claims.find((c) => c.userId === claimOnly)!.entries, 0);
  });

  test("CSV는 BOM으로 시작하고, 수식처럼 보이는 값은 글자로 바꾼다", async () => {
    const sly = await newUser("=HYPERLINK(\"http://x\")");
    assert.equal(await claimEventReward(sly, "christmas", "both", during), "granted");
    await newCharacter(sly, { name: "+눈 오는 밤, \"선물\"", publishedAt: kst("2026-12-18T12:00:00"), isExclusive: true });
    const data = await eventAdminData(event);
    const claims = claimsCsv(data);
    assert.ok(claims.startsWith("﻿닉네임,이메일,고른 부문"));
    assert.ok(claims.includes(`"'=HYPERLINK(""http://x"")"`));
    const entries = entriesCsv(data, "https://areun.ai");
    assert.ok(entries.includes(`"'+눈 오는 밤, ""선물"""`));
    assert.match(entries, /https:\/\/areun\.ai\/character\/[0-9a-f-]{36}/);
  });
});

describe("응모 시각과 홈 노출", () => {
  test("관리 화면에서 추가한 공모전의 응모와 홈 노출은 내림 상태를 따른다", async () => {
    const uid = await newUser("응모");
    const entry = eventToJson({ ...event, slug: "winter", reward: undefined, contest: { ...contest, tag: "겨울응모", featureTitle: "겨울 기획전" } });
    assert.ok((await saveEvent(entry, uid, { create: true })).ok);
    const now = kst("2026-12-22T00:00:00");
    const publishedAt = during;
    const work = { public: true, isExclusive: true, publishedAt, scenarioCount: 1 };
    const id = await newCharacter(uid, work, null);
    const save = (date: Date) => db.transaction((tx) => saveCharacterTags(tx, id, ["겨울응모"], work, date));
    const picks = async () => (await contestPicks(now)).featured.find((f) => f.tag === "겨울응모");
    await save(during);
    assert.deepEqual(await picks(), { slug: "winter", tag: "겨울응모", title: "겨울 기획전", ids: [id] });
    await setEventHidden("winter", true, uid);
    await save(now);
    assert.equal(await picks(), undefined);
    assert.ok(!(await contestPicks(now)).boosted.includes(id));
    const [link] = await db.select().from(characterTags).where(eq(characterTags.characterId, id));
    assert.deepEqual(link.enteredAt, during);
    await setEventHidden("winter", false, uid);
    assert.ok((await picks())?.ids.includes(id));
    await setEventHidden("winter", true, uid);
  });

  test("편집과 태그 정렬은 시각을 보존하고 제거 후 재등록은 마감 뒤로 판정한다", async () => {
    const uid = await newUser("응모자");
    const work = { publishedAt: kst("2026-12-10T00:00:00"), public: true, isExclusive: false, scenarioCount: 2 };
    const id = await newCharacter(uid, { publishedAt: work.publishedAt, scenarios }, null);
    const save = (names: string[], now: Date, changes: Partial<typeof work> = {}) =>
      db.transaction((tx) => saveCharacterTags(tx, id, names, { ...work, ...changes }, now));
    const entry = async () => (await eventAdminData(event)).entries.find((e) => e.id === id)!;
    const last = kst("2026-12-24T23:59:59.999");
    const late = kst("2026-12-25T00:00:00");
    await save([contest.tag], during, { public: false });
    assert.equal((await entry()).enteredAt, null);
    await save([contest.tag], during, { scenarioCount: 1 });
    assert.equal((await entry()).enteredAt, null);
    await save([contest.tag], last);
    await save(["겨울", contest.tag], late);
    const first = await entry();
    assert.deepEqual(first.issues, []);
    assert.deepEqual(first.taggedAt, during);
    assert.deepEqual(first.enteredAt, last);
    assert.equal(first.updatedAt, null);
    await db.insert(characterUpdates).values({ characterId: id, createdAt: last, fields: ["scenarios"] });
    await db.update(characters).set({ chatCount: 100 }).where(eq(characters.id, id));
    assert.deepEqual((await entry()).updatedAt, last);
    await save([], late);
    await save([contest.tag], late);
    assert.deepEqual((await entry()).issues, ["응모 마감 후 등록"]);
    assert.deepEqual((await entry()).taggedAt, late);
    assert.ok(!(await contestPicks(late)).featured.some((f) => f.ids.includes(id)));
  });

  test("기록 도입 전 연결은 기존 작품 수정으로 소급하지 않고 초안의 첫 공개는 기록한다", async () => {
    const uid = await newUser("이전 연결");
    const id = await newCharacter(uid, { publishedAt: during, isExclusive: true });
    await db.update(characterTags).set({ taggedAt: null, enteredAt: null }).where(eq(characterTags.characterId, id));
    const save = (publishedAt: Date) => db.transaction((tx) => saveCharacterTags(tx, id, [contest.tag],
      { public: true, isExclusive: true, publishedAt, scenarioCount: 1 }, during));
    const entry = async () => (await eventAdminData(event)).entries.find((e) => e.id === id)!;
    await save(kst("2026-12-14T08:00:00"));
    assert.deepEqual((await entry()).issues, ["응모 시각 확인 필요"]);
    await save(during);
    assert.deepEqual((await entry()).enteredAt, during);
    assert.equal((await entry()).taggedAt, null);
  });

  test("기존 시각 미상, 추가 상황 누락, 새해에 응모한 신작을 확인 대상으로 남긴다", async () => {
    const publishedAt = kst("2026-12-17T00:00:00");
    assert.deepEqual(classifyEntry(contest, { ...ok, publishedAt, enteredAt: null, taggedAt: null }).issues, ["응모 시각 확인 필요"]);
    assert.deepEqual(classifyEntry(contest, { ...ok, publishedAt, enteredAt: kst("2027-01-01T00:00:00") }).issues, ["응모 마감 후 등록"]);
    assert.deepEqual(classifyEntry(contest, { ...ok, publishedAt: kst("2026-12-13T23:59:59.999"), scenarioCount: 1 }).issues, ["추가 시작 상황 없음"]);
  });

  test("대화 수와 무관하게 부문별 두 편만 통과하고 기획전과 신작 부스트 기간에만 표시한다", async () => {
    const uid = await newUser("세 작품");
    const ids: string[] = [];
    const publishedAt = during;
    for (let i = 0; i < 3; i++) {
      const id = await newCharacter(uid, { publishedAt, isExclusive: true, chatCount: i * 100 }, null);
      await db.transaction((tx) => saveCharacterTags(tx, id, [contest.tag],
        { public: true, publishedAt, isExclusive: true, scenarioCount: 1 }, new Date(during.getTime() + i)));
      ids.push(id);
    }
    const addon = await newCharacter(uid, { publishedAt: kst("2026-12-01T00:00:00"), scenarios });
    const entries = (await eventAdminData(event)).entries.filter((e) => e.creatorId === uid);
    assert.equal(entries.filter((e) => e.issues.length === 0).length, 3);
    assert.deepEqual(entries.find((e) => e.id === ids[2])?.issues, ["부문별 2편 초과"]);
    assert.equal((await contestPicks(kst("2026-12-19T23:59:59"))).featured.length, 0);
    const picks = await contestPicks(kst("2026-12-20T00:00:00"));
    assert.deepEqual(picks.boosted.filter((id) => ids.includes(id)).sort(), ids.slice(0, 2).sort());
    assert.ok(picks.featured[0].ids.includes(addon));
    assert.ok(!picks.featured[0].ids.includes(ids[2]));
    assert.ok(!(await contestPicks(kst("2026-12-29T10:00:00"))).boosted.includes(ids[0]));
    assert.equal((await contestPicks(kst("2027-01-11T00:00:00"))).featured.length, 0);
  });
});
