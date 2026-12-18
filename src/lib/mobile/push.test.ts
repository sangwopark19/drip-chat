import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test, before, after } from "node:test";
import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/pglite/migrator";
import { db, getDb, closeDb } from "@/db";
import { appSettings, deliveries, pushDevices, user } from "@/db/schema";
import { declareAge, getConsents, hasConsent, setConsent, type Topic } from "./auth/consent";
import { issueGuest, mobilePrincipal, upgradeGuest, type Principal } from "./auth/session";
import { controls, updateControl } from "./controls";
import { adTime, dispatchLocal, enqueueAd, pushRoute, returnDue, unsubscribe } from "./push";
import { versionGate } from "./http";

delete process.env.DATABASE_URL;
process.env.BETTER_AUTH_SECRET = randomUUID();
process.env.PGLITE_DIR = "memory://";
const id = randomUUID();
const hour = 3600000,
  day = 24 * hour;
const morning = new Date(Date.now() + day);
morning.setUTCHours(0, 0, 0, 0);
const when = (days: number) => new Date(+morning + days * day);
async function choice(topic: Topic, allow = true) {
  const record = (await getConsents(db, id)).find((x) => x.topic === topic)!;
  assert.ok(
    await setConsent(
      db,
      id,
      topic,
      { manifestHash: record.manifestHash, action: allow ? "allow" : "revoke", rev: record.rev },
      "native",
    ),
  );
}
async function device(platform: "ios" | "android") {
  const guest = await issueGuest(db, "dev", { platform, build: 1, bridgeVersions: [1], nonce: randomUUID() });
  const auth = async (access: string) =>
    mobilePrincipal(new Request("http://localhost/", { headers: { authorization: "Bearer " + access } }), db, "dev");
  const p = await auth(guest!.access);
  const login = await db.transaction((tx) => upgradeGuest(tx, p!, id));
  const member = await auth(login!.access);
  await pushRoute(
    new Request("http://localhost/", { method: "PUT", body: JSON.stringify({ reply: true }) }),
    "/preferences/push",
    member,
  );
  return member!;
}
let latest: Principal;
before(async () => {
  await migrate(getDb() as Parameters<typeof migrate>[0], { migrationsFolder: "./drizzle" });
  await db
    .insert(user)
    .values({ id, name: "합성 이용자", email: id + "@example.invalid", role: "admin", marketingConsent: true });
  await declareAge(db, id, { band: "19_plus", rev: 0 });
  await device("ios");
  latest = await device("android");
  await db.update(pushDevices).set({ seen: morning }).where(eq(pushDevices.install, latest.install));
  for (const platform of ["ios", "android"] as const) {
    const { revision } = await controls(platform);
    assert.ok(
      await updateControl(
        id,
        { platform, revision, minBuild: 1, recommendedBuild: 2, turns: true, store: true, ads: true },
        "시험 발송",
      ),
    );
  }
});
after(() => closeDb());
test("야간, 마감 여유, 다음 09시 이월과 14일 초과", () => {
  for (const [stamp, expect] of [
    ["07:59", false],
    ["08:00", true],
    ["20:29", true],
    ["20:30", false],
    ["21:00", false],
    ["00:00", false],
  ]) {
    const now = new Date("2026-12-17T" + stamp + ":00+09:00");
    assert.equal(!!adTime(now, false, false), expect);
  }
  for (const now of ["2026-12-16T22:00", "2026-12-17T02:00"]) {
    const date = new Date(now + ":00+09:00");
    assert.equal(adTime(date, true, false)?.toISOString(), "2026-12-17T00:00:00.000Z");
    assert.equal(adTime(date, true, true), date);
  }
  assert.equal(returnDue(morning, when(14)), false);
  assert.equal(returnDue(morning, new Date(+when(14) + 1)), true);
});
test("웹 동의만으로 발송하지 않고 가장 최근 한 대, 선점·쿠폰 우선과 주간 제한, 이전 거부권 무효", async () => {
  const add = (key: string, n: number, kind: "feature" | "event" = "event") => enqueueAd(id, key, kind, when(n), when(n + 1));
  await add("web", 0);
  assert.deepEqual(await dispatchLocal(id, morning), []);
  await choice("ad");
  await add("feature", 0, "feature");
  await add("coupon", 0);
  const sent = (await Promise.all([dispatchLocal(id, morning), dispatchLocal(id, morning)])).flat();
  assert.equal(sent.length, 1);
  const [job] = await db.select().from(deliveries).where(eq(deliveries.id, sent[0].deliveryId));
  assert.equal(job.key, "ad:coupon");
  assert.equal(job.install, latest.install);
  await add("today", 0);
  assert.equal((await dispatchLocal(id, morning)).length, 0);
  await add("again", 1);
  const second = await dispatchLocal(id, when(1));
  assert.equal(second.length, 1);
  await add("third", 2);
  assert.deepEqual(await dispatchLocal(id, when(2)), []);
  await choice("night");
  await unsubscribe(second[0].optOutProof!);
  assert.equal(await hasConsent(db, id, "night"), false);
  assert.equal(await hasConsent(db, id, "ad"), false);
  await choice("ad");
  await unsubscribe(sent[0].optOutProof!);
  assert.ok(await hasConsent(db, id, "ad"));
  await add("boundary", 7);
  assert.equal((await dispatchLocal(id, when(7))).length, 1);
});
test("복귀는 미접속 구간당 한 번, 철회 뒤 이월하지 않음", async () => {
  const at = when(12);
  const night = new Date(+at - 10 * hour);
  await enqueueAd(id, "night", "event", night, when(13), { night: true });
  assert.deepEqual(await dispatchLocal(id, night), []);
  await choice("ad", false);
  assert.deepEqual(await dispatchLocal(id, at), []);
  await choice("ad");
  await db
    .insert(appSettings)
    .values({ key: "welcomeBackEnabled", value: true })
    .onConflictDoUpdate({ target: appSettings.key, set: { value: true } });
  const last = when(-10);
  await db
    .update(user)
    .set({ lastActiveAt: last, welcomeBackNotifiedAt: when(11) })
    .where(eq(user.id, id));
  await enqueueAd(id, "return:" + last.toISOString(), "return", at, when(13));
  assert.deepEqual(await dispatchLocal(id, at), []);
});
test("설치 가능한 버전까지만 강제, 거래 수신·해지 복구 제외", async () => {
  assert.equal(
    await updateControl(
      id,
      { platform: "ios", revision: 1, minBuild: 2, recommendedBuild: 2, turns: false, store: true, ads: false },
      "미출시",
    ),
    false,
  );
  assert.equal(versionGate(1, 2, null, "/rooms"), false);
  assert.equal(versionGate(1, 2, 2, "/rooms"), true);
  assert.equal(versionGate(1, 2, 2, "/push/unsubscribe"), false);
});

test("기기 토큰은 로그인별로 암호화하며 답변 알림은 대화 내용을 보내지 않는다", async () => {
  const { notification, sealToken, openToken, validToken } = await import("./push-provider");
  process.env.MOBILE_PUSH_KEY = "1".repeat(64);
  try {
    const id = randomUUID(), token = "a".repeat(64);
    const encrypted = sealToken(id, token);
    assert.equal(encrypted.includes(token), false);
    assert.equal(openToken(id, encrypted), token);
    assert.throws(() => openToken(randomUUID(), encrypted));
    assert.equal(validToken("ios", "abc.."), false);
    assert.deepEqual(notification({ kind: "reply", deliveryId: id }), { title: "아른", body: "답변이 도착했어요." });
  } finally { delete process.env.MOBILE_PUSH_KEY; }
});
