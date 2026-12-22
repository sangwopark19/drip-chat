import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { registerHooks } from "node:module";
import { after as teardown, before, test } from "node:test";
import { pathToFileURL } from "node:url";
import { and, eq } from "drizzle-orm";
import { readerWallet, withdrawalInfo } from "@areun/mobile-contracts";
import { closeDb, db } from "@/db";
import {
  characters, creatorEarnings, deliveries, donations, financialEffects, messages, mobileAccounts, mobileTickets,
  notifications, payoutAllocations, payoutRequests, pointLots, pointTransactions, starTransactions, user,
} from "@/db/schema";
import { finishGeneration, reserveChatCharge } from "@/lib/chat/charge-recovery";
import { claimGeneration } from "@/lib/chat/generation";
import { settleCreatorEarnings } from "@/lib/creator";
import { recordPayoutDecision } from "@/lib/payout-requests";
import { getBalance, grantPoints, kstDay } from "@/lib/points";
import { local, prepareLocal, webFixture } from "../../../scripts/mobile/local";
import { getConsents, setConsent } from "./auth/consent";
import { digest, issueGuest, mobilePrincipal, opaque, upgradeGuest } from "./auth/session";
import { mobileRequest } from "./http";

for (const key of Object.keys(process.env))
  if (/^(DATABASE_|VERCEL|STORAGE_|SUPABASE_|S3_|R2_|VENICE_|OPENAI_|RESEND_|MAIL_|FIRSTPAY_|TOSS_|DISCORD_|NICE_|IDENTITY_|APPLE_|GOOGLE_|KAKAO_|FCM_|APNS_|AWS_|BETTER_AUTH_|MOBILE_|NEXT_PUBLIC_)/.test(key))
    delete process.env[key];
Object.assign(process.env, { PGLITE_DIR: "memory://", MOBILE_CONFIG: JSON.stringify(local), BETTER_AUTH_SECRET: opaque() });
const origin = "http://" + local.host;
let web: Awaited<ReturnType<typeof webFixture>>, maker: string;
let statements: typeof import("@/lib/queries/creator").listMonthlyStatements;
let payouts: typeof import("@/lib/actions/earnings");
let support: typeof import("@/lib/actions/donations");

// Next 요청 컨텍스트만 대체한다. 실제 웹 명세 쿼리·후원·교환·정산 액션과 지급 원장을 대조한다.
let viewer = "";
export const getCurrentUser = async () => ({ id: viewer, identityVerified: true, suspendedUntil: null });
export const connection = async () => {};
export const refresh = () => {};
export const after = () => {};

before(async () => {
  await prepareLocal();
  web = await webFixture();
  const [work] = await db.select().from(characters).where(eq(characters.id, web.workId));
  maker = work.creatorId;
  await db.update(user).set({ creatorGrade: "sprout", creatorVerifiedAt: new Date(), stars: 9990 }).where(eq(user.id, maker));
  const hooks = registerHooks({
    resolve(id, context, next) {
      if (["next/server", "next/cache", "@/lib/session"].includes(id))
        return { shortCircuit: true, url: pathToFileURL(__filename).href };
      return next(id, context);
    },
  });
  try {
    statements = (await import("@/lib/queries/creator")).listMonthlyStatements;
    payouts = await import("@/lib/actions/earnings");
    support = await import("@/lib/actions/donations");
  } finally {
    hooks.deregister();
  }
});
teardown(closeDb);

async function app(platform: "ios" | "android", uid?: string) {
  const id = uid ?? randomUUID();
  if (!uid) await db.insert(user).values({ id, name: "합성", email: id + "@example.invalid" });
  await db.insert(mobileAccounts).values({ userId: id, ageSource: "verified", ageBand: "19_plus", checkedAt: new Date() })
    .onConflictDoNothing();
  const guest = await issueGuest(db, "dev", { platform, build: 1, nonce: opaque(), bridgeVersions: [1] });
  assert.ok(guest);
  const session = (token: string) =>
    mobilePrincipal(new Request(origin, { headers: { authorization: "Bearer " + token } }), db, "dev");
  const principal = await session(guest.access);
  assert.ok(principal);
  const member = await db.transaction((tx) => upgradeGuest(tx, principal, id));
  assert.ok(member);
  const p = await session(member.access);
  assert.ok(p);
  const background: Promise<unknown>[] = [];
  let cookie: string | undefined;
  async function call(path: string, body?: unknown, expected = 200, key = randomUUID(), view?: Record<string, string>) {
    const req = new Request(origin + "/api/mobile/v1" + path, {
      method: body ? "POST" : "GET",
      headers: {
        host: local.host, "content-type": "application/json", "x-contract": "1", "x-app-build": "1",
        "idempotency-key": key, ...(view ?? { authorization: "Bearer " + member!.access }),
      },
      body: JSON.stringify(body),
    });
    const response = await mobileRequest(req, (task) => background.push(task));
    const json = await response.json();
    if (path === "/views/redeem") cookie = response.headers.get("set-cookie")?.split(";")[0];
    assert.equal(response.status, expected, path + " " + json.error?.code);
    assert.match(response.headers.get("cache-control")!, /no-store/);
    if (expected >= 400) assert.equal(json.data, undefined);
    return json.data;
  }
  async function buy() {
    const { orderId } = await call("/orders", {
      sku: "crown.1000.v1", version: 1,
      quote: { currency: "KRW", won: 1300, ...(platform === "android" && { paidValidity: "renewable-year" }) },
    });
    const proof = await call("/purchases/mock", { orderId });
    await call("/purchases/verify", proof);
    await call("/purchases/finish", { orderId });
    return orderId as string;
  }
  async function room() {
    const [consent] = await getConsents(db, id);
    await setConsent(db, id, "chat_memory", { rev: consent.rev, action: "allow", manifestHash: consent.manifestHash }, "web");
    const intent = await call("/intents", { workId: web.workId, version: 1, sceneKey: "book" });
    return call("/rooms", { intent: intent.intent, mode: "new" });
  }
  async function chat() {
    const { roomId, seq } = await room();
    const path = "/rooms/" + roomId + "/turns";
    const key = randomUUID();
    const input = {
      generationId: "g-" + randomUUID(), kind: "submit", contextRev: seq, message: { id: randomUUID(), text: "안녕" },
    };
    const balance = await getBalance(id);
    assert.equal((await call(path, input, 202, key)).duplicate, false);
    await Promise.all(background);
    assert.equal((await call(path, input, 202, key)).duplicate, true);
    const command = await call("/commands/" + key);
    assert.equal(command.status, "done");
    assert.equal(command.receipt.net, 60);
    assert.equal(await getBalance(id), balance - 60);
  }
  const notice = () => call("/me/withdrawal", undefined, 200, randomUUID(), {
    authorization: "Bearer " + member.access, "x-withdrawal-info": "2", "x-app-build": "5",
  });
  return { id, p, call, buy, chat, room, notice, cookie: () => cookie };
}

test("iOS·Android 유료 대화와 웹 대화를 일일 1회 합산하고 본인·보너스를 제외해 웹 명세와 지급 신청에 반영한다", async () => {
  const ios = await app("ios"), android = await app("android");
  const own = await app("ios", maker), bonus = await app("android");
  const apple = await ios.buy(), play = await android.buy();
  await grantPoints(maker, 60, "charge");
  await grantPoints(bonus.id, 60, "checkin");
  await Promise.all([ios.chat(), android.chat(), own.chat(), bonus.chat()]);
  assert.equal(await db.$count(starTransactions), 0);

  // 기존 웹 방은 웹과 공유하는 선차감·답변 확정 경로를 거친다.
  const generationId = "g-" + randomUUID(), messageId = randomUUID();
  await claimGeneration({ id: generationId, roomId: web.roomId, messageId, kind: "submit", withImage: false });
  const charge = await reserveChatCharge({
    generationId, roomId: web.roomId, userId: web.userId, characterId: web.workId, label: "대화", total: 60, bonusOnly: false,
  });
  await finishGeneration(charge, { status: "done", text: "책갈피" }, async (tx, prepaid) => {
    await tx.insert(messages).values({
      id: messageId, role: "assistant", roomId: web.roomId, content: "책갈피", cost: prepaid.total, paidCost: prepaid.spent.paid,
    });
  });
  const charges = await db.select().from(pointTransactions).where(eq(pointTransactions.type, "chat"));
  assert.equal(charges.length, 5);
  const day = kstDay(charges[0].chatChargedAt!);
  assert.equal((await settleCreatorEarnings(day)).settled, 1);
  assert.equal((await settleCreatorEarnings(day)).settled, 0);
  const entries = await db.select().from(creatorEarnings).where(eq(creatorEarnings.characterId, web.workId));
  assert.equal(entries.length, 1);
  const [daily] = entries;
  assert.deepEqual([daily.chats, daily.paidSpent, daily.bonusSpent, daily.rateBp, daily.stars], [4, 180, 60, 1000, 18]);
  const credits = await db.select().from(starTransactions).where(eq(starTransactions.type, "chat"));
  assert.deepEqual(credits.map((r) => [r.userId, r.amount, r.balanceAfter]), [[maker, 18, 10008]]);
  const effects = await db.select().from(financialEffects).where(eq(financialEffects.kind, "chat"));
  assert.deepEqual(effects.map((row) => row.orderId).sort(), [apple, play, null].sort());
  assert.ok(effects.every((row) => row.amount === 6 && row.userId === maker));
  const [month] = await statements(maker);
  assert.deepEqual([month.month, month.paidSpent, month.bonusSpent, month.chatStars], [day.slice(0, 7), 180, 60, 18]);

  viewer = maker;
  process.env.FIRSTPAY_MX_ID = "fixture";
  process.env.FIRSTPAY_PASS_KEY = "fixture";
  process.env.FIRSTPAY_ENV = "product";
  try {
    assert.deepEqual(await payouts.requestPayout({ stars: 10008 }), { ok: true, data: { stars: 0 } });
  } finally {
    delete process.env.FIRSTPAY_MX_ID;
    delete process.env.FIRSTPAY_PASS_KEY;
    delete process.env.FIRSTPAY_ENV;
  }
  const [request] = await db.select().from(payoutRequests).where(eq(payoutRequests.userId, maker));
  const allocated = await db.select().from(payoutAllocations).where(eq(payoutAllocations.payout, request.id));
  for (const effect of effects) assert.equal(allocated.find((a) => a.effect === effect.id)?.stars, 6);
  const summary = await own.call("/me/withdrawal");
  assert.ok(withdrawalInfo.safeParse(summary).success);
  assert.ok(!JSON.stringify(summary).includes(request.id));
  assert.equal(await own.call("/earnings", undefined, 404), undefined);
  await recordPayoutDecision({ id: request.id, decision: "rejected", adminNote: "합성" });
  assert.deepEqual(await payouts.exchangeStars("star-1000"), { ok: true, data: { stars: 9008, points: 1000 } });
  assert.deepEqual(await support.donationWallet(), { ok: true, data: { paid: 0 } });
});

test("웹 후원 창·완료 잔액이 웹 유료분만 세고, 앱 지갑·알림·웹뷰와 정산 API는 분리된다", async () => {
  for (const platform of ["ios", "android"] as const) {
    const { call, buy, id, p, room, notice: readNotice, cookie } = await app(platform);
    const order = await buy();
    await db.update(user).set({ creatorGrade: "star", creatorVerifiedAt: new Date(), stars: 77777 }).where(eq(user.id, id));
    viewer = id;
    assert.deepEqual(await support.donationWallet(), { ok: true, data: { paid: 0 } });
    const gift = { toUserId: maker, amount: 1000 };
    assert.equal((await support.donate(gift)).ok, false);
    await grantPoints(id, 1200, "charge");
    assert.deepEqual(await support.donationWallet(), { ok: true, data: { paid: 1200 } });
    assert.deepEqual(await support.donate(gift), { ok: true, data: { paid: 200, balance: 1200 } });
    const [notice] = await db.insert(notifications).values({
      userId: id, type: "reward", title: "제작자 수익", href: "/me/earnings",
    }).returning();
    const { roomId } = await room();
    const [old] = await db.insert(deliveries).values({
      userId: id, family: p.familyId, install: p.install, state: "sent", key: randomUUID(), kind: "payout",
      roomId, due: new Date(), expires: new Date(Date.now() + 60000),
    }).returning();
    assert.deepEqual((await call("/inbox")).items, []);
    for (const deliveryId of [notice.id, old.id]) await call("/resolve", { deliveryId }, 404);
    for (const wallet of [await call("/wallet"), await call("/purchases/sync", {})]) {
      assert.equal(readerWallet.parse(wallet).paid, 1200);
      assert.equal(wallet.history[0].orderId, order);
      assert.doesNotMatch(JSON.stringify(wallet), /stars|payout|donation|earnings|legacyFanAward/);
    }
    const nonce = opaque();
    for (const screen of ["earnings", "payout", "donations", "exchange"])
      await call("/views", { screen, nonce }, 400);
    const stale = await call("/views", { screen: "studio", nonce });
    await db.update(mobileTickets).set({ payload: { screen: "earnings", params: {}, epoch: p.epoch } })
      .where(eq(mobileTickets.digest, digest(stale.ticket)));
    await call("/views/redeem", { ticket: stale.ticket, nonce }, 410, randomUUID(), { origin });
    const view = await call("/views", { screen: "studio", nonce });
    const grant = await call("/views/redeem", { ticket: view.ticket, nonce }, 200, randomUUID(), { origin });
    assert.equal(grant.screen, "studio");
    const viewHeaders = { origin, cookie: cookie()!, "x-csrf": grant.csrf };
    await call("/me", undefined, 200, randomUUID(), viewHeaders);
    const viewNotice = await call("/me/withdrawal", undefined, 200, randomUUID(), {
      ...viewHeaders, "x-withdrawal-info": "2",
    });
    assert.ok(!("stars" in viewNotice));
    assert.equal((await readNotice()).stars, 77777);
    const ticket = opaque();
    await db.insert(mobileTickets).values({
      userId: id, family: p.familyId, purpose: "confirmation", digest: digest(ticket), challenge: digest("old"),
      expiresAt: new Date(Date.now() + 60000), payload: {},
    });
    for (const path of ["/earnings", "/confirmations", "/payouts", "/donations", "/exchange", "/stars"]) {
      await call(path, undefined, 404);
      const body = { type: "payout", stars: 20000, confirmRef: ticket, reauth: opaque() };
      await call(path, body, 404);
      await call(path, undefined, 404, randomUUID(), viewHeaders);
      await call(path, body, 404, randomUUID(), viewHeaders);
    }
    await call("/confirmations", { type: "donation", amount: 1000, workId: web.workId, version: 1 }, 404);
    await call("/identity/start", { purpose: "payout", challenge: opaque() }, 400);
    await call("/auth/reauth", { purpose: "payout", password: opaque(), reason: "old" }, 400);
    assert.equal(await db.$count(payoutRequests, eq(payoutRequests.userId, id)), 0);
    assert.equal(await db.$count(donations, eq(donations.fromUserId, id)), 1);
    assert.equal(await db.$count(starTransactions, and(eq(starTransactions.userId, id), eq(starTransactions.type, "payout"))), 0);
  }
});

test("탈퇴 전 크라운의 종류와 유효기간을 구분하고 웹 팬 보상 환불만 있는 달도 보여 준다", async () => {
  const { id, call, notice } = await app("android");
  await db.insert(pointLots).values(
    ["paid", "bonus", "dev", "paid", "bonus"].map((kind, i) => ({
      userId: id, kind, amount: i + 1, remaining: i + 1, expiresAt: i > 2 ? new Date(0) : null,
    })),
  );
  await db.insert(starTransactions).values({
    userId: id, type: "fan", amount: -55, balanceAfter: 0, description: "합성 환불 조정",
  });
  const summary = withdrawalInfo.parse(await call("/me/withdrawal"));
  assert.deepEqual([summary.paid, summary.bonus, summary.dev, summary.expired], [1, 2, 3, 4]);
  assert.ok(!("stars" in summary) && !("payouts" in summary));
  assert.equal((await notice()).stars, 0);
  await db.update(user).set({ stars: -55 }).where(eq(user.id, id));
  assert.equal((await notice()).stars, -55);
  const rows = await statements(id, 2);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].fanStars, -55);
});
