import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { registerHooks } from "node:module";
import { after, before, beforeEach, test } from "node:test";
import { pathToFileURL } from "node:url";
import { migrate } from "drizzle-orm/pglite/migrator";
import { CHARACTERS } from "../../../scripts/seed-data";
import { browserEntryPath } from "@/components/auth/auth-entry";
import { nextTarget } from "@/components/auth/next-target";
import { safeNext, withNext } from "@/components/auth/safe-next";
import { closeDb, db, getDb } from "@/db";
import { appSettings, characters, siteEvents, user } from "@/db/schema";
import { isChristmasAd } from "@/lib/ad-home";
import { eventToJson } from "@/lib/event-schema";
import { EVENTS, kst } from "@/lib/events";
import { setSetting } from "@/lib/settings";

// 요청 컨텍스트와 서명 키만 대체한다. 실제 목록 노출 조건·관리자 저장본·대화 시작 표를 확인한다.
export async function connection() {}
export const auth = { $context: Promise.resolve({ secret: randomUUID() }) };
let authCharacter: typeof import("@/components/auth/auth-character").authCharacter;
let getAdHome: typeof import("./ad-home").getAdHome;
let chatReturnPath: typeof import("@/lib/chat/start-intent").chatReturnPath;
let readChatStart: typeof import("@/lib/chat/start-intent").readChatStart;

const seed = CHARACTERS.find((c) => c.slug === "wedding-planner-reunion")!;
const scenes = seed.scenarios.map((s) => ({ ...s, id: randomUUID() }));
const cover = { id: "cover", emotion: "표지", url: `/seed/characters/${seed.slug}/cover.webp` };
const hidden = { id: "secret", emotion: "비밀", url: "/hidden.webp", hidden: true };
const work = {
  creatorId: "official", name: seed.name, isOfficial: seed.isOfficial, pairing: seed.pairing,
  status: "published", visibility: "public", scenarios: scenes, images: [hidden, cover], coverImage: hidden.url,
};
const gift = EVENTS.find((event) => event.slug === "christmas-gift")!;
const now = kst("2026-12-15T10:00:00");

before(async () => {
  delete process.env.DATABASE_URL;
  process.env.PGLITE_DIR = "memory://";
  const hooks = registerHooks({
    resolve(id, context, next) {
      if (id === "next/navigation" || id === "next/server" || id === "@/lib/auth") return { shortCircuit: true, url: pathToFileURL(__filename).href };
      return next(id, context);
    },
  });
  try {
    ({ authCharacter } = await import("@/components/auth/auth-character"));
    ({ getAdHome } = await import("./ad-home"));
    ({ chatReturnPath, readChatStart } = await import("@/lib/chat/start-intent"));
  } finally {
    hooks.deregister();
  }
  await migrate(getDb() as Parameters<typeof migrate>[0], { migrationsFolder: "./drizzle" });
  await db.insert(user).values({ id: work.creatorId, name: "아른 오피셜", email: "ad-home@example.invalid" });
});
beforeEach(async () => {
  await db.delete(characters);
  await db.delete(siteEvents);
  await db.delete(appSettings);
});
after(() => closeDb());

test("매체·광고·유료 구분이 모두 맞는 두 링크만 인정하고 추적용 추가값은 허용한다", () => {
  const x = { utm_source: "x", utm_medium: "paid_social", utm_campaign: "xmas26_card" };
  const tiktok = { ...x, utm_source: "tiktok", utm_campaign: "xmas26_carousel" };
  assert.ok(isChristmasAd({ ...x, twclid: "example" }));
  assert.ok(isChristmasAd({ ...tiktok, utm_id: "123", ttclid: "example" }));
  for (const query of [
    {}, { ...x, utm_medium: undefined }, { ...x, utm_medium: "organic" }, { ...x, utm_source: "tiktok" },
    { ...tiktok, utm_campaign: "other" }, { ...x, utm_campaign: ["other", x.utm_campaign] },
    { ...x, utm_source: ["x", "x"] }, { ...x, utm_medium: ["paid_social"] },
  ]) assert.equal(isChristmasAd(query), false);
});

test("실제 시드의 공개 표지·첫 대사와 같은 장면으로 가입·로그인 후 복귀한다", async () => {
  const [row] = await db.insert(characters).values(work).returning({ id: characters.id });
  await db.insert(characters).values({ ...work, isOfficial: false });
  const ad = await getAdHome(now);
  assert.ok(ad);
  assert.equal(ad.id, row.id);
  assert.equal(ad.scene, "다시 만난 날");
  assert.equal(ad.quote, "신랑 측 들러리 대표님이시죠.");
  assert.equal(ad.imageUrl, cover.url);
  assert.equal(ad.offer, "/events/christmas-gift");
  assert.equal(ad.bonusEnabled, true);
  assert.ok(!JSON.stringify(ad).includes(hidden.url));
  for (const path of ["/signup", "/login"] as const) {
    const target = new URL(withNext(path, ad.next), "https://areun.ai");
    const next = nextTarget(safeNext(target.searchParams.get("next")));
    assert.equal(next?.kind, "chat-start");
    assert.deepEqual(await readChatStart(next.ticket), { characterId: row.id, scenarioId: scenes[0].id, scenarioIndex: 0 });
  }
});

test("비공개·삭제·심사 중·운영자 숨김·성인 작품은 제외하고 동명 작품으로 바꾸지 않는다", async () => {
  assert.equal(await getAdHome(now), null);
  for (const patch of [
    { visibility: "private" }, { visibility: "link" }, { status: "deleted" }, { status: "draft" },
    { reviewStatus: "pending" }, { moderation: "hidden" }, { moderation: "violated" },
    { isAdult: true }, { isOfficial: false }, { pairing: "hl" }, { name: "다른 작품" },
  ]) {
    await db.insert(characters).values({ ...work, ...patch });
    assert.equal(await getAdHome(now), null, JSON.stringify(patch));
    await db.delete(characters);
  }
  await db.insert(characters).values([work, work]);
  assert.equal(await getAdHome(now), null);
});

test("노출할 표지나 첫 대사, 유효한 장면 ID가 없으면 일반 홈을 유지한다", async () => {
  await db.insert(characters).values(work);
  for (const patch of [
    { scenarios: [] }, { scenarios: [{ ...scenes[0], title: "" }] }, { scenarios: [{ ...scenes[0], firstMessage: "" }] },
    { scenarios: [{ ...scenes[0], id: "" }] }, { scenarios: [{ ...scenes[0], id: "s".repeat(201) }] },
    { scenarios: [{ ...scenes[0], firstMessage: `"${hidden.url}"` }] }, { images: [hidden] },
  ]) {
    await db.update(characters).set({ ...work, ...patch });
    assert.equal(await getAdHome(now), null);
  }
});

test("보너스 비활성화와 쿠폰 버튼 마감은 안내에서 각각 제외한다", async () => {
  await db.insert(characters).values(work);
  await setSetting("signupBonusEnabled", false);
  const ad = await getAdHome(now);
  assert.equal(ad?.bonusEnabled, false);
  assert.ok(ad?.offer);
  const actions = gift.actions.map((action) => ({ ...action, until: gift.startsAt }));
  await db.insert(siteEvents).values({ slug: gift.slug, data: eventToJson({ ...gift, actions }) });
  assert.equal((await getAdHome(now))?.offer, null);
});

test("행사 시작·마감 시각과 관리자 조기 종료·숨김을 따른다", async () => {
  await db.insert(characters).values(work);
  assert.equal(await getAdHome(new Date(+gift.startsAt - 1)), null);
  assert.ok(await getAdHome(gift.startsAt));
  assert.ok(await getAdHome(gift.endsAt));
  assert.equal(await getAdHome(new Date(+gift.endsAt + 1)), null);
  await db.insert(siteEvents).values({ slug: gift.slug, data: eventToJson({ ...gift, endsAt: gift.startsAt }) });
  assert.equal(await getAdHome(now), null);
  await db.update(siteEvents).set({ data: eventToJson(gift), hidden: true });
  assert.equal(await getAdHome(now), null);
});

test("앱에서 옮긴 공개 작품은 새 브라우저에서 노출 조건과 장면을 재확인한 뒤에만 대화로 이어진다", async () => {
  const [row] = await db.insert(characters).values(work).returning({ id: characters.id });
  const ad = await getAdHome(now);
  assert.ok(ad);
  const source = await authCharacter(ad.next);
  assert.ok(source);
  const link = new URL(browserEntryPath("signup", ad.next, source.publicWorkId, source.publicScene), "https://areun.ai");
  assert.ok(!link.href.includes("ticket"));
  const next = safeNext(link.searchParams.get("next"));
  const scene = link.searchParams.get("scene")!;
  assert.equal(scene, "0");
  const external = await authCharacter(next, scene);
  assert.ok(external?.resumedChatPath);
  const target = nextTarget(external.resumedChatPath);
  assert.equal(target?.kind, "chat-start");
  assert.deepEqual(await readChatStart(target.ticket), { characterId: row.id, scenarioId: scenes[0].id, scenarioIndex: 0 });
  for (const bad of [undefined, ["0", "0"], "00", "-1", "0.1", "99999"]) {
    assert.equal((await authCharacter(next, bad))?.resumedChatPath, undefined);
  }
  for (const patch of [
    { visibility: "link" }, { visibility: "private" }, { status: "deleted" }, { isAdult: true },
    { moderation: "hidden" }, { reviewStatus: "pending" }, { scenarios: [] },
  ]) {
    await db.update(characters).set({ visibility: "public", status: "published", isAdult: false, moderation: "ok",
      isOfficial: true, reviewStatus: "approved", ...patch });
    assert.equal((await authCharacter(next, scene))?.resumedChatPath, undefined);
  }
  // 전체 공개된 제작자 작품도 같은 조건을 통과하면 이어 준다.
  await db.update(characters).set({ visibility: "public", status: "published", isAdult: false, moderation: "ok",
    isOfficial: false, reviewStatus: "approved", scenarios: scenes });
  assert.ok((await authCharacter(next, scene))?.resumedChatPath);
});

test("두 번째 설정과 목록 표지가 가입과 외부 브라우저에서 유지되고, 제거된 장면을 첫 장면으로 바꾸지 않는다", async () => {
  const visible = "/seed/characters/wedding-planner-reunion/title.webp";
  const [row] = await db.insert(characters).values({ ...work, coverImage: visible }).returning({ id: characters.id });
  const next = await chatReturnPath({ characterId: row.id, scenarioId: scenes[1].id, scenarioIndex: 1 });
  const source = await authCharacter(next);
  assert.equal(source?.imageUrl, visible);
  assert.equal(source?.scenarioTitle, scenes[1].title);
  const link = new URL(browserEntryPath("login", next, source?.publicWorkId, source?.publicScene), "https://areun.ai");
  assert.equal(link.searchParams.get("scene"), "1");
  assert.ok(!link.href.includes("ticket"));
  const external = await authCharacter(safeNext(link.searchParams.get("next")), link.searchParams.get("scene")!);
  assert.equal(external?.scenarioTitle, scenes[1].title);
  assert.equal(external?.resumedDetailPath, `/character/${row.id}?scene=${scenes[1].id}`);
  const target = nextTarget(external?.resumedChatPath ?? "");
  assert.equal(target?.kind, "chat-start");
  assert.deepEqual(await readChatStart(target.ticket), { characterId: row.id, scenarioId: scenes[1].id, scenarioIndex: 1 });
  await db.update(characters).set({ coverImage: hidden.url, scenarios: [scenes[0]] });
  const changed = await authCharacter(next);
  assert.equal(changed?.imageUrl, cover.url);
  assert.equal(changed?.scenarioTitle, null);
  assert.equal(changed?.publicScene, undefined);
});
