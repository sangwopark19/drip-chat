import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { after as teardown, before, beforeEach, test } from "node:test";
import { pathToFileURL } from "node:url";
import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/pglite/migrator";
import { closeDb, db, getDb } from "@/db";
import { adminActions, characters, creatorEarnings, donations, notifications, pointLots, pointTransactions, starTransactions, user } from "@/db/schema";
import { TEST_GRANT_ERROR } from "@/lib/admin-point-grant";
import { settleCreatorEarnings } from "@/lib/creator";
import { getWallet, kstDay, spendPoints } from "@/lib/points";

// 요청 컨텍스트만 대체한다. 관리자 가드, 입력 파싱, 지급·알림·감사 기록은 실제 서버 액션을 거친다.
let actor = "operator";
export const getCurrentUser = async () => ({ id: actor, role: actor === "operator" ? "admin" : "user", suspendedUntil: null });
export const refresh = () => {};
export const after = () => {};
let actions: typeof import("@/lib/actions/admin-users");
let support: typeof import("@/lib/actions/donations");

before(async () => {
  delete process.env.DATABASE_URL;
  process.env.PGLITE_DIR = "memory://";
  process.env.FIRSTPAY_MX_ID = "fixture";
  process.env.FIRSTPAY_PASS_KEY = "fixture";
  const hooks = registerHooks({
    resolve(id, context, next) {
      if (["@/lib/session", "next/cache", "next/server"].includes(id)) return { shortCircuit: true, url: pathToFileURL(__filename).href };
      return next(id, context);
    },
  });
  try {
    actions = await import("@/lib/actions/admin-users");
    support = await import("@/lib/actions/donations");
  } finally {
    hooks.deregister();
  }
  await migrate(getDb() as Parameters<typeof migrate>[0], { migrationsFolder: "./drizzle" });
  await db.insert(user).values(["operator", "one", "two", "maker", "dev"].map((id) => ({
    id, name: id, role: id === "operator" ? "admin" : "user", email: `${id}@example.invalid`,
    ...(id === "maker" && { creatorGrade: "sprout", foundingStatus: "active", foundingCohort: 1 }),
  })));
});
beforeEach(() => {
  actor = "operator";
  process.env.FIRSTPAY_ENV = "product";
});
teardown(() => closeDb());

const paid = { kind: "paid", amount: 5000, expiresInDays: null, reason: "실결제 누락 정정", paidConfirmed: true } as const;
const single = { ...paid, direction: "grant", userId: "one" } as const;
const bulk = { ...paid, recipients: "one,two", foundingCohort: 1 } as const;

test("유료 지급 서버 액션에 직접 요청해도 테스트 사유·확인 누락·권한 우회는 부수 효과 없이 차단한다", async () => {
  for (const reason of [
    "test", "  tEsT  ", "카드 T E\ts T 결제", "t.e_S-t", "ＴｅＳＴ", "test123", "TestPayment", "QA", "dev",
    "개발용", "테 스 트용", "테\u200b스트", "결제테스트", "모의 결제", "이모티콘 테스트",
  ]) {
    const denied = { ok: false, error: TEST_GRANT_ERROR };
    assert.deepEqual(await actions.adjustUserPoints({ ...single, reason }), denied, reason);
    // 일괄 요청에 회수라고 써 보내도 반드시 지급으로 검사한다.
    const input = { ...bulk, reason, direction: "revoke" };
    assert.deepEqual(await actions.grantPointsBulk(input), denied, reason);
  }
  for (const paidConfirmed of [undefined, false, "true" as unknown as boolean]) {
    assert.equal((await actions.adjustUserPoints({ ...single, paidConfirmed })).ok, false);
    assert.equal((await actions.grantPointsBulk({ ...bulk, paidConfirmed })).ok, false);
  }
  actor = "one";
  assert.equal((await actions.adjustUserPoints(single)).ok, false);
  assert.equal((await actions.grantPointsBulk(bulk)).ok, false);
  for (const table of [pointLots, pointTransactions, notifications, adminActions]) assert.equal(await db.$count(table), 0);
  for (const u of await db.select().from(user)) assert.deepEqual([u.points, u.foundingCohort], [0, u.id === "maker" ? 1 : null]);
});

test("실결제 정정은 유료로 기록하고, 실결제가 닫혀도 테스트 사유로 유료 회수는 가능하다", async () => {
  assert.deepEqual(await actions.adjustUserPoints(single), { ok: true, data: { balance: 5000 } });
  const result = await actions.grantPointsBulk({ ...bulk, reason: "contest / 콘테스트 실결제 누락 정정", foundingCohort: null });
  assert.deepEqual(result, { ok: true, data: { granted: 2, notFound: [], failed: [] } });
  process.env.FIRSTPAY_ENV = "develop";
  assert.equal((await actions.adjustUserPoints(single)).ok, false);
  assert.equal((await actions.grantPointsBulk(bulk)).ok, false);
  const revoke = await actions.adjustUserPoints({ ...single, direction: "revoke", reason: "test", paidConfirmed: undefined });
  assert.deepEqual(revoke, { ok: true, data: { balance: 5000 } });
  for (const id of ["one", "two"]) assert.equal((await getWallet(id)).paid, 5000);
  for (const lot of await db.select().from(pointLots)) assert.ok(lot.kind === "paid" && lot.expiresAt);
  assert.deepEqual((await db.select().from(adminActions)).map((a) => a.action).sort(), ["bulk_grant", "point_grant", "point_revoke"]);
});

test("테스트용 개발·보너스 지급은 가능하고 개발용으로는 후원하거나 타 제작자의 정산액을 늘릴 수 없다", async () => {
  const testGrant = { reason: "test", paidConfirmed: undefined, kind: "dev" } as const;
  assert.equal((await actions.adjustUserPoints({ ...single, ...testGrant, userId: "dev" })).ok, true);
  assert.equal((await actions.grantPointsBulk({ ...bulk, ...testGrant, recipients: "dev", foundingCohort: null })).ok, true);
  assert.equal((await actions.adjustUserPoints({ ...single, ...testGrant, kind: "bonus", userId: "maker" })).ok, true);
  assert.equal((await getWallet("maker")).bonus, 5000);
  assert.equal((await getWallet("dev")).dev, 10000);
  actor = "dev";
  assert.deepEqual(await support.donationWallet(), { ok: true, data: { paid: 0 } });
  const donation = await support.donate({ toUserId: "maker", amount: 1000 });
  assert.ok(!donation.ok && donation.error.includes("부족"));
  assert.equal(await db.$count(donations), 0);
  const [work] = await db.insert(characters).values({ creatorId: "maker", name: "가상 작품", status: "published", visibility: "public" }).returning();
  const usage = await spendPoints("dev", 1640, "chat", "대화", { characterId: work.id });
  assert.deepEqual([usage.paid, usage.bonus, usage.balance], [0, 1640, 8360]);
  const [chat] = await db.select().from(pointTransactions).where(eq(pointTransactions.type, "chat"));
  await settleCreatorEarnings(kstDay(chat.createdAt));
  const [record] = await db.select().from(creatorEarnings);
  assert.deepEqual([record.paidSpent, record.bonusSpent, record.rateBp, record.stars], [0, 1640, 1300, 0]);
  assert.equal(await db.$count(starTransactions), 0);
});

test("같은 13% 제작자에게 정상 실결제 정정분 1,640개는 213플로린으로 한 번 적립된다", async () => {
  await db.insert(user).values({ id: "regular", name: "일반", email: "regular@example.invalid" });
  assert.equal((await actions.adjustUserPoints({ ...single, userId: "regular", amount: 1640 })).ok, true);
  const [work] = await db.insert(characters).values({ creatorId: "maker", name: "다른 작품", status: "published", visibility: "public" }).returning();
  const spent = await spendPoints("regular", 1640, "chat", "대화", { characterId: work.id });
  assert.equal(spent.paid, 1640);
  const [chat] = await db.select().from(pointTransactions).where(eq(pointTransactions.characterId, work.id));
  for (let i = 0; i < 2; i++) await settleCreatorEarnings(kstDay(chat.createdAt));
  const postings = await db.select().from(starTransactions).where(eq(starTransactions.characterId, work.id));
  assert.deepEqual(postings.map((p) => p.amount), [213]);
});
