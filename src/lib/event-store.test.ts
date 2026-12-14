import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, describe, test } from "node:test";
import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/pglite/migrator";
import { closeDb, db, getDb } from "@/db";
import { adminActions, pointLots, pointTransactions, siteEventRevisions, siteEvents, user } from "@/db/schema";
import { claimEventReward } from "@/lib/event-rewards";
import { blankEvent, eventFromJson, eventToJson, lockedRewardChanges, type EventJson } from "@/lib/event-schema";
import { eventRevisions, liveEvents, restoreEventRevision, saveEvent, setEventHidden, storedEvent, storedEvents } from "@/lib/event-store";
import { readFileSync } from "node:fs";
import { storage } from "@/lib/storage";
import { EVENTS, findEvent, kst, listedEvents, openChoices } from "@/lib/events";

/*
 * 관리자 이벤트 편집(lib/event-store.ts): 코드 값 위에 DB 값을 덮고, 저장할 때 모양, 등록 규칙, 겹침, 받은 분이 있는 혜택 잠금을 막는다.
 * 메모리 PGlite에 실제 마이그레이션을 적용한다. 실행: pnpm test
 */

process.env.PGLITE_DIR = "memory://";
delete process.env.DATABASE_URL;
delete process.env.RESEND_API_KEY;
process.env.STORAGE_DRIVER = "supabase";
process.env.SUPABASE_URL = "https://test.supabase.co";
process.env.SUPABASE_STORAGE_BUCKET = "uploads";

const during = kst("2026-12-15T10:00:00");
/** 규칙이 막아야 하는 줄표(U+2014) */
const EM_DASH = "—";
let admin = "";

before(async () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await migrate(getDb() as any, { migrationsFolder: "./drizzle" });
  admin = randomUUID();
  await db.insert(user).values({ id: admin, name: "운영자", email: `${admin}@test.local`, role: "admin" });
});
beforeEach(async () => {
  await db.delete(siteEvents);
  await db.delete(siteEventRevisions);
  await db.delete(pointTransactions);
  await db.delete(pointLots);
});
after(() => closeDb());

const christmas = () => eventToJson(EVENTS.find((e) => e.slug === "christmas")!);

async function newUser() {
  const id = randomUUID();
  await db.insert(user).values({ id, name: "제작자", email: `${id}@test.local`, emailVerified: true });
  return id;
}

describe("이벤트 JSON", () => {
  test("코드의 이벤트는 JSON으로 갔다 와도 같다", () => {
    for (const e of EVENTS) assert.deepEqual(eventFromJson(eventToJson(e)), e);
  });

  test("받은 분이 없으면 잠그지 않고, 있으면 이름, 양, 종류, 유효기간, 항목, 상한 아래로 줄이기를 막는다", () => {
    const before = eventFromJson(christmas());
    const after = eventFromJson({ ...christmas(), reward: { ...christmas().reward!, label: "다른 이름", amount: 5_000, cap: 1 } });
    assert.deepEqual(lockedRewardChanges(before, after, 0), []);
    const errors = lockedRewardChanges(before, after, 3);
    assert.ok(errors.some((e) => e.includes("이름")));
    assert.ok(errors.some((e) => e.includes("크라운 양")));
    assert.ok(errors.some((e) => e.includes("3명")));
    assert.deepEqual(lockedRewardChanges(before, { ...before, reward: undefined }, 1), ["받은 분이 있는 혜택은 지울 수 없어요"]);
  });
});

describe("이벤트 저장", () => {
  test("처음에는 코드 값을 쓰고, 고치면 DB 값이 이기며 판과 관리자 기록이 남는다", async () => {
    assert.equal((await storedEvent("christmas"))?.source, "code");
    const next = { ...christmas(), periodLabel: "12월 31일(목)까지, 발표 1월 10일(일)" };
    assert.deepEqual(await saveEvent(next, admin, { create: false, note: "기간 글 고침" }), { ok: true, slug: "christmas" });
    const stored = await storedEvent("christmas");
    assert.equal(stored?.source, "admin");
    assert.equal(stored?.event.periodLabel, "12월 31일(목)까지, 발표 1월 10일(일)");
    assert.equal(stored?.updatedBy, "운영자");
    assert.equal((await storedEvents()).length, EVENTS.length, "같은 주소는 하나로 합친다");
    const revs = await eventRevisions("christmas");
    assert.deepEqual([revs.length, revs[0].note], [2, "기간 글 고침"]);
    const logs = await db.select().from(adminActions).where(eq(adminActions.targetId, "christmas"));
    assert.ok(logs.some((l) => l.action === "이벤트 수정"));
  });

  test("공개 보류인 선물은 저장, 복구, 공개 요청으로도 목록과 공유 정보에 노출되지 않는다", async () => {
    const gift = eventToJson(EVENTS.find((e) => e.slug === "christmas-gift")!);
    const date = kst("2026-12-25T12:00:00");
    assert.equal((await saveEvent({ ...gift, unpublished: false, title: "선물" }, admin, { create: false })).ok, true);
    assert.equal(await setEventHidden(gift.slug, false, admin), false);
    const [revision] = await eventRevisions(gift.slug);
    assert.ok((await restoreEventRevision(gift.slug, revision.id, admin)).ok);
    assert.equal((await storedEvent(gift.slug))?.event.unpublished, true);
    const events = await liveEvents();
    assert.equal(findEvent(gift.slug, date, events), null);
    assert.ok(!listedEvents(date, events).some((i) => i.event.slug === gift.slug));
  });

  test("문구만 저장한 뒤에도 선택지 마감, 공모전, 지급 묶음의 ID를 보존한다", async () => {
    const edit = { ...christmas(), title: "새 제목" };
    assert.ok((await saveEvent(edit, admin, { create: false })).ok);
    const loaded = (await storedEvent(edit.slug))!.event;
    assert.deepEqual(loaded.contest, EVENTS[0].contest);
    const day = kst("2026-12-25T00:00:00");
    assert.deepEqual(openChoices(loaded.reward!, day).map((c) => c.value), ["new"]);
    const id = await newUser();
    assert.equal(await claimEventReward(id, edit.slug, "both", day), "closed");
    assert.equal(await claimEventReward(id, edit.slug, "new", day), "granted");
    delete edit.reward!.choices[1].until;
    assert.equal((await saveEvent(edit, admin, { create: false })).ok, false);
    assert.equal(await claimEventReward(id, edit.slug, "new", day), "claimed");
    assert.equal((await db.select().from(pointLots))[0].source, "event_reward:christmas-2026-credit:new");
  });

  test("관리자 업로드는 설정된 저장소의 실제 파일 크기와 치수를 확인한다", async (t) => {
    const data = christmas();
    const bytes = readFileSync("public" + data.image.src);
    const src = storage().url("u/editor/card.jpg");
    const upload = t.mock.method(storage(), "get", async () => ({ bytes, contentType: "image/jpeg" }));
    data.image.src = src;
    assert.ok((await saveEvent(data, admin, { create: false })).ok);
    data.image.src = "https://elsewhere.example/u/editor/card.jpg";
    assert.equal((await saveEvent(data, admin, { create: false })).ok, false);
    assert.equal(upload.mock.callCount(), 1);
    data.image.src = src;
    data.image.width += 1;
    assert.equal((await saveEvent(data, admin, { create: false })).ok, false);
    data.image.width -= 1;
    upload.mock.mockImplementation(async () => ({ bytes: Buffer.alloc(300001), contentType: "image/jpeg" }));
    assert.equal((await saveEvent(data, admin, { create: false })).ok, false);
  });

  test("같은 주소의 동시 생성과 같은 혜택 ID의 동시 등록은 한 건만 저장한다", async () => {
    const fresh = { ...christmas(), slug: "test-one", reward: undefined, contest: undefined };
    const same = await Promise.all([1, 2].map(() => saveEvent(fresh, admin, { create: true })));
    assert.equal(same.filter((r) => r.ok).length, 1);
    assert.equal((await saveEvent({ ...fresh, slug: "new" }, admin, { create: true })).ok, false);
    const dup = await Promise.all(["first", "second"].map((slug) =>
      saveEvent({ ...fresh, slug, reward: { ...christmas().reward!, id: "shared", label: slug } }, admin, { create: true })));
    assert.equal(dup.filter((r) => r.ok).length, 1);
  });

  test("모양, 등록 규칙, 줄표, 다른 이벤트와 겹치는 혜택을 막는다", async () => {
    const bad = await saveEvent({ ...christmas(), title: "" }, admin, { create: false });
    assert.equal(bad.ok, false);
    const rule = await saveEvent({ ...christmas(), summary: `크리스마스 ${EM_DASH} 공모전`, startsAt: christmas().endsAt }, admin, { create: false });
    assert.ok(!rule.ok && rule.errors.some((e) => e.includes("줄표")) && rule.errors.some((e) => e.includes("시작이 끝보다")));
    const copy: EventJson = { ...christmas(), slug: "christmas-copy" };
    const dup = await saveEvent(copy, admin, { create: true });
    assert.ok(!dup.ok && dup.errors.some((e) => e.includes("혜택 id")) && dup.errors.some((e) => e.includes("혜택 이름")));
    assert.equal((await storedEvent("christmas"))?.source, "code", "막힌 저장은 아무것도 바꾸지 않는다");
  });

  test("표시 이름으로 집계하는 부문과 혜택 항목은 값이 달라도 이름을 중복할 수 없다", async () => {
    const edit = christmas();
    edit.contest!.divisions[1].label = edit.contest!.divisions[0].label;
    edit.reward!.choices[1].label = edit.reward!.choices[0].label;
    const result = await saveEvent(edit, admin, { create: false });
    assert.ok(!result.ok);
    assert.match(result.errors.join(" "), /부문 이름/);
    assert.match(result.errors.join(" "), /항목 이름/);
  });

  test("만들기는 없는 주소만, 고치기는 있는 주소만 받는다", async () => {
    const fresh: EventJson = {
      ...blankEvent(),
      slug: "new-year",
      title: "새해 이벤트",
      summary: "새해 인사",
      periodLabel: "1월 한 달",
      image: { ...christmas().image, alt: "새해" },
      blocks: [{ heading: "알아 두세요", lines: ["한 계정에 한 번이에요."] }],
    };
    assert.equal((await saveEvent(fresh, admin, { create: false })).ok, false);
    assert.deepEqual(await saveEvent(fresh, admin, { create: true }), { ok: true, slug: "new-year" });
    assert.equal((await saveEvent(fresh, admin, { create: true })).ok, false);
    assert.ok((await storedEvents()).some((s) => s.event.slug === "new-year"));
  });

  test("받은 분이 생긴 혜택은 양을 못 바꾸고 문구와 인원은 바꾼다", async () => {
    assert.equal(await claimEventReward(await newUser(), "christmas", "new", during), "granted");
    const more = await saveEvent({ ...christmas(), reward: { ...christmas().reward!, amount: 20_000 } }, admin, { create: false });
    assert.ok(!more.ok && more.errors.some((e) => e.includes("크라운 양")));
    const ok = await saveEvent({ ...christmas(), reward: { ...christmas().reward!, cap: 150, question: "어느 부문인가요?" } }, admin, { create: false });
    assert.equal(ok.ok, true);
    assert.equal((await storedEvent("christmas"))?.event.reward?.cap, 150);
  });

  test("내리면 목록과 받기에서 빠지고, 다시 올리면 돌아온다", async () => {
    assert.ok(await setEventHidden("christmas", true, admin));
    assert.ok(!(await liveEvents()).some((e) => e.slug === "christmas"));
    assert.equal(await claimEventReward(await newUser(), "christmas", "new", during), "invalid");
    assert.ok(await setEventHidden("christmas", false, admin));
    assert.ok((await liveEvents()).some((e) => e.slug === "christmas"));
  });

  test("첫 지급 뒤 원본 복원으로 금액을 바꿀 수 없고 내린 상태가 유지된다", async () => {
    const edit = christmas();
    edit.reward!.amount = 5000;
    assert.ok((await saveEvent(edit, admin, { create: false })).ok);
    const [, original] = await eventRevisions(edit.slug);
    assert.equal(await claimEventReward(await newUser(), edit.slug, "new", during), "granted");
    await setEventHidden(edit.slug, true, admin);
    const result = await restoreEventRevision(edit.slug, original.id, admin);
    assert.ok(!result.ok && result.errors.some((error) => error.includes("크라운 양")));
    const saved = await storedEvent(edit.slug);
    assert.equal(saved?.event.reward?.amount, 5000);
    assert.equal(saved?.hidden, true);
    assert.equal((await eventRevisions(edit.slug)).length, 2);
  });

  test("예전 판으로 되돌린다", async () => {
    await saveEvent({ ...christmas(), title: "첫 제목" }, admin, { create: false });
    await saveEvent({ ...christmas(), title: "둘째 제목" }, admin, { create: false });
    const [, first] = await eventRevisions("christmas");
    assert.equal((await restoreEventRevision("christmas", first.id, admin)).ok, true);
    assert.equal((await storedEvent("christmas"))?.event.title, "첫 제목");
    const restored = await eventRevisions("christmas");
    assert.equal(restored.length, 4);
    assert.equal(restored[3].note, "첫 수정 전 원본");
    assert.ok((await restoreEventRevision("christmas", restored[3].id, admin)).ok);
    assert.equal((await storedEvent("christmas"))?.event.title, christmas().title);
  });

  test("DB 행이 읽히지 않으면 그 행을 건너뛰고 코드 값을 쓴다", async () => {
    await db.insert(siteEvents).values({ slug: "christmas", data: { broken: true } });
    assert.equal((await storedEvent("christmas"))?.source, "code");
    await db.update(siteEvents).set({ hidden: true }).where(eq(siteEvents.slug, "christmas"));
    assert.ok(!(await liveEvents()).some((e) => e.slug === "christmas"));
  });
});
