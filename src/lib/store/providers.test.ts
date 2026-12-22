import assert from "node:assert/strict";
import { randomBytes, randomUUID, X509Certificate } from "node:crypto";
import { test, after, before } from "node:test";
import { migrate } from "drizzle-orm/pglite/migrator";
import { eq } from "drizzle-orm";
import { closeDb, db, getDb } from "@/db";
import {
  financialEffects, mobileAccounts, mobileEnvironment, orders, referrals, starTransactions, storeInbox, storeOrders,
  storeTransactions, user,
} from "@/db/schema";
import { REFERRAL_REWARD } from "@/lib/config";
import { declareAge, getAge, saveVerifiedAge } from "@/lib/mobile/auth/consent";
import { fulfillOrder } from "@/lib/payments";
import { donationBalance, getWallet } from "@/lib/points";
import { validateMobile } from "@/lib/mobile/environment";
import { app, checkPlayPublisher, appleTransaction, playTransaction, skus, storeCatalog } from "./providers";
import { Client } from "pg";
import { assertReviewMarker, reviewConnection } from "./review";
import { noticeRealm, playNotice } from "./notices";
import { createStoreOrder, mockStoreContext, listStoreProducts, reconcileStorePurchase } from "./orders";
import { drainReviewInbox, drainStoreInbox, enqueueStore, liveContext, processNativeReceipt, readStoreJob, sealStoreJob } from "./inbox";

delete process.env.DATABASE_URL;
process.env.PGLITE_DIR = "memory://";
process.env.MOBILE_REVIEW_USER_IDS = "[]";
process.env.MOBILE_STORE_HMAC_KEY = randomBytes(32).toString("hex");
process.env.MOBILE_STORE_INBOX_KEY = randomBytes(32).toString("hex");
const sku = skus[0];
const token = "fixtureToken-123456";
const config = validateMobile({
  realm: "prod",
  host: "m.areun.ai",
  appId: app,
  paymentMode: "live",
  bucket: "mobile-private",
  dbId: "babe5a79-c252-4ea2-b060-124a12894d11",
  authIssuer: "areun-v1",
  pushProject: "areun-mobile",
  emailMode: "live",
  aiPool: "live",
});
const catalog = {
  version: 2,
  sharedBalanceApproved: true,
  creatorPayments: "web-only",
  purchaseEligibility: "verified-adult",
  prices: Object.fromEntries(skus.map((k, i) => [k, (i + 1) * 1100])),
};
const playCatalog = { ...catalog, purchaseOptions: Object.fromEntries(skus.map((k) => [k, "option"])) };
process.env.MOBILE_PLAY_CATALOG = JSON.stringify(playCatalog);
process.env.MOBILE_APPLE_CATALOG = JSON.stringify(catalog);

const money = (units: number) => ({ units: String(units), currencyCode: "KRW" });
const option = { quantity: 1, purchaseOptionId: "option" };
function playPair(binding: string) {
  const purchase = {
    purchaseCompletionTime: new Date().toISOString(),
    regionCode: "KR",
    orderId: "GPA.111-222-333",
    obfuscatedExternalAccountId: binding,
    acknowledgementState: "ACKNOWLEDGEMENT_STATE_PENDING",
    productLineItem: [
      { productId: sku, productOfferDetails: { ...option, consumptionState: "CONSUMPTION_STATE_YET_TO_BE_CONSUMED" } },
    ],
    purchaseStateContext: { purchaseState: "PURCHASED" },
  };
  const order = {
    orderId: purchase.orderId,
    purchaseToken: token,
    state: "PROCESSED",
    total: money(1100),
    lineItems: [
      {
        productId: sku,
        oneTimePurchaseDetails: option,
      },
    ],
    orderHistory: {},
  };
  return { purchase, order };
}
before(async () => {
  await migrate(getDb() as unknown as Parameters<typeof migrate>[0], { migrationsFolder: "./drizzle" });
  await db.insert(mobileEnvironment).values({ realm: config.realm, dbId: config.dbId });
});
after(closeDb);
async function owner() {
  const id = randomUUID();
  await db.insert(user).values({ id, name: "심사 합성", email: id + "@example.invalid" });
  await db
    .insert(mobileAccounts)
    .values({ userId: id, ageSource: "verified", ageBand: "19_plus", checkedAt: new Date() });
  return id;
}

test("새 판매에는 가격·구매 자격·잔액 공유 승인과 웹 전용 설정이 필요하고 기존 Play 주문은 계속 검증한다", () => {
  const ctx = liveContext(config);
  assert.throws(() => mockStoreContext(config, ctx.secret));
  assert.deepEqual(
    listStoreProducts(ctx, "apple").map((p) => p.won),
    [1100, 2200, 3300, 4400, 5500, 6600],
  );
  try {
    delete process.env.MOBILE_APPLE_CATALOG;
    assert.throws(() => listStoreProducts(ctx, "apple"));
    process.env.MOBILE_PLAY_CATALOG = JSON.stringify({ ...playCatalog, prices: { [sku]: 1100 } });
    assert.throws(() => storeCatalog("play"));
    for (const invalid of [
      { sharedBalanceApproved: false }, { creatorPayments: "enabled" }, { purchaseEligibility: undefined },
      { sharedBalanceApproved: undefined, creatorPayments: undefined, sharedBalanceAndGiftsApproved: true },
    ]) {
      process.env.MOBILE_PLAY_CATALOG = JSON.stringify({ ...playCatalog, ...invalid });
      assert.throws(() => listStoreProducts(ctx, "play"), /store_disabled/);
    }
    const { purchase, order } = playPair("a".repeat(64));
    assert.equal(playTransaction(purchase, order, token, false).won, 1100);
    process.env.MOBILE_PLAY_CATALOG = JSON.stringify({ purchaseOptions: {} });
    assert.throws(() => playTransaction(purchase, order, token, false));
  } finally {
    process.env.MOBILE_APPLE_CATALOG = JSON.stringify(catalog);
    process.env.MOBILE_PLAY_CATALOG = JSON.stringify(playCatalog);
  }
});

for (const platform of ["ios", "android"] as const) {
  test(platform + " · 지갑과 주문 모두 연령대 선택만으로는 구매할 수 없고 본인확인한 만 19세부터 허용한다", async () => {
    const { handleStore } = await import("./handler");
    const ctx = liveContext(config);
    const userId = randomUUID();
    await db.insert(user).values({ id: userId, name: "연령 시험", email: userId + "@example.invalid" });
    const principal = {
      userId, platform, realm: config.realm, channel: "native", scope: "member",
      familyId: randomUUID(), install: randomUUID(), build: 3, epoch: 0,
    } as const;
    const store = platform === "ios" ? "apple" : "play";
    const products = listStoreProducts(ctx, store);
    const wallet = async () => {
      const req = new Request("https://m.areun.ai/api/mobile/v1/wallet");
      const res = await handleStore(req, "/wallet", config, ctx.secret, principal);
      assert.ok(res);
      assert.equal(res.status, 200);
      return (await res.json()).data.canOrder;
    };
    const order = (product: (typeof products)[number]) =>
      createStoreOrder(ctx, {
        userId, store, commandId: randomUUID(), sku: product.sku, won: product.won, version: product.version,
      });
    const denied = async () => {
      assert.equal(await wallet(), false);
      for (const product of products) await assert.rejects(order(product), /age_required/);
      assert.equal(await db.$count(orders, eq(orders.userId, userId)), 0);
    };
    await denied();
    const declared = await declareAge(db, userId, { band: "19_plus", rev: 0 });
    assert.equal(declared?.band, "19_plus");
    await denied();
    await saveVerifiedAge(db, userId, 18);
    await denied();
    await saveVerifiedAge(db, userId, 19);
    assert.ok((await getAge(db, userId))!.rev > declared.rev);
    assert.equal(await wallet(), true);
    for (const product of products) assert.equal((await order(product)).sku, product.sku);
    assert.equal(await db.$count(orders, eq(orders.userId, userId)), products.length);
  });
}

test("검증된 Apple 사실에서만 한국 가격·종류·환불 백분율을 원 단위로 변환한다", () => {
  const row = {
    transactionId: "123",
    productId: sku,
    bundleId: app,
    environment: "Production",
    type: "Consumable",
    quantity: 1,
    inAppOwnershipType: "PURCHASED",
    storefront: "KOR",
    currency: "KRW",
    purchaseDate: Date.now(),
    price: 1_100_000,
    appAccountToken: randomUUID(),
  };
  assert.equal(appleTransaction(row, "123", false).won, 1100);
  for (const bad of [
    { environment: "Sandbox" },
    { bundleId: app + ".dev" },
    { quantity: 2 },
    { price: 1_100_001 },
    { storefront: "USA" },
    { type: "Non-Renewing Subscription" },
    { appAccountToken: null },
    { revocationDate: Date.now() },
    { transactionId: "321" },
  ]) {
    assert.throws(() => appleTransaction({ ...row, ...bad } as typeof row, "123", false));
  }
  const refund = { ...row, revocationDate: Date.now(), revocationType: "REFUND_PRORATED", revocationPercentage: 40000 };
  assert.equal(appleTransaction(refund, "123", false).refunded, 440);
  assert.throws(() => appleTransaction({ ...refund, revocationPercentage: 1 }, "123", false));
});

test("Play 구매와 주문의 시험 여부·토큰·옵션·총액·환불 이력을 교차 검증한다", () => {
  const { purchase, order } = playPair("a".repeat(64));
  assert.equal(playTransaction(purchase, order, token, false).won, 1100);
  const sandbox = { ...purchase, testPurchaseContext: {} };
  assert.throws(() => playTransaction(sandbox, order, token, false));
  assert.throws(() => playTransaction(purchase, order, token, true));
  assert.equal(playTransaction(sandbox, order, token, true).binding, purchase.obfuscatedExternalAccountId);
  assert.throws(() => playTransaction(purchase, order, token + "x", false));
  for (const bad of [
    { state: "PENDING" },
    { orderId: "GPA.0" },
    { total: { ...money(1100), nanos: 1 } },
    { state: "REFUNDED" },
    { lineItems: [{ productId: sku, oneTimePurchaseDetails: { ...option, purchaseOptionId: "other" } }] },
  ]) {
    assert.throws(() => playTransaction(purchase, { ...order, ...bad }, token, false));
  }
  assert.equal(
    playTransaction(
      purchase,
      {
        ...order,
        state: "PARTIALLY_REFUNDED",
        orderHistory: {
          partialRefundEvents: [{ state: "PROCESSED_SUCCESSFULLY", refundDetails: { total: money(300) } }],
        },
      },
      token,
      false,
    ).refunded,
    300,
  );
});

test("심사 풀에서만 Supabase CA와 호스트 검증을 유지하고 URL의 TLS 설정을 거부한다", () => {
  const host = "aws-0-ap-northeast-2.pooler.supabase.com";
  const url = `postgres://postgres.aaaaaaaaaaaaaaaaaaaa:fixture%23%3F%40@${host}:6543/postgres`;
  const primary = url.replace("aaaa", "bbbb");
  assert.throws(() => reviewConnection(url, url));
  for (const invalid of [
    url + "?sslmode=disable", url + "?sslmode=verify-full", url + "?sslrootcert=other",
    url + "#fragment", url.replace(host, host + ".invalid"), url.replace("6543", "5432"),
  ]) assert.throws(() => reviewConnection(invalid, primary));
  const connection = reviewConnection(url, primary);
  assert.equal(connection.connectionString, url);
  const { ssl } = connection;
  assert.deepEqual(new Client(connection).ssl, ssl);
  assert.equal(ssl.rejectUnauthorized, true);
  assert.equal(ssl.servername, host);
  const cert = new X509Certificate(ssl.ca);
  assert.equal(cert.ca, true);
  assert.equal(cert.fingerprint256, "80:70:25:AD:50:D4:ED:21:9D:2C:9C:7D:29:9C:00:4F:82:4E:B0:0C:F7:F6:5A:FE:F6:07:D0:7B:72:E6:CA:FA");
});

test("공개 전 스토어 알림은 시험 거래와 서명된 TEST만 격리 원장에 넣는다", async () => {
  for (const kind of ["ONE_TIME_CHARGE", "PURCHASED", "REFUND", "VOIDED", "CONSUMPTION_REQUEST"]) {
    assert.throws(() => noticeRealm(true, false, kind), /store_closed/);
    assert.equal(noticeRealm(true, true, kind), "review");
    assert.equal(noticeRealm(false, false, kind), "prod");
    assert.equal(noticeRealm(false, true, kind), "review");
  }
  assert.equal(noticeRealm(true, false, "TEST"), "review");
  assert.equal(noticeRealm(false, false, "TEST"), "prod");
  await assert.rejects(drainReviewInbox(config), /review_scope/);
});

test("심사 DB·통지 경로를 구분하고 암호문을 다른 사건으로 옮겨도 풀 수 없다", () => {
  assert.throws(() => assertReviewMarker(config));
  const sealed = sealStoreJob(token, "one");
  assert.ok(!sealed.includes(token));
  assert.equal(readStoreJob(sealed, "one"), token);
  assert.throws(() => readStoreJob(sealed, "two"));
  const message = (pkg: string) => ({
    subscription: "expected",
    message: {
      messageId: "42",
      data: Buffer.from(
        JSON.stringify({
          packageName: pkg,
          oneTimeProductNotification: { notificationType: 1, purchaseToken: token },
        }),
      ).toString("base64"),
    },
  });
  assert.equal(playNotice(message(app), "expected").proof, token);
  assert.throws(() => playNotice(message(app), "wrong"));
  assert.throws(() => playNotice(message("other"), "expected"));
});

test("Play 소비 응답 유실과 환불 통지가 겹쳐도 팬 유입 적립·회수는 한 번씩만 처리한다", async (t) => {
  const buyer = await owner(),
    creator = await owner();
  await db.update(user).set({ creatorGrade: "star" }).where(eq(user.id, creator));
  await db.insert(referrals).values({ refereeId: buyer, referrerId: creator });
  const ctx = liveContext(config);
  ctx.now = () => new Date(Date.now() - 120_000);
  const item = await createStoreOrder(ctx, {
    userId: buyer,
    commandId: randomUUID(),
    store: "play",
    sku,
    won: 1100,
    version: 2,
  });
  ctx.now = () => new Date();
  const { purchase, order } = playPair(item.binding);
  const oldEnv = process.env;
  t.after(() => { process.env = oldEnv; });
  const part = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const team = "sangwopark19icons-1055s-projects";
  const claims = {
    iss: "https://oidc.vercel.com/" + team, aud: "https://vercel.com/" + team,
    sub: "owner:" + team + ":project:drip-chat:environment:production",
    owner_id: "team_00zP8uS9QBPJ8nqIWMLZNRG4", project_id: "prj_JyfFtj6BV2IbNdhLDV6PcqV7iLuQ", environment: "production",
  };
  process.env = { ...oldEnv, VERCEL: "1", VERCEL_ENV: "production",
    MOBILE_PLAY_PUBLISHER: "areun-play-publisher@areun-mobile.iam.gserviceaccount.com",
    VERCEL_OIDC_TOKEN: [part({ alg: "RS256" }), part(claims), "fixture"].join(".") };
  let catalogReply: Response = new Response(null, { status: 403 });
  const listing = () => ({
    oneTimeProducts: skus.map((productId, i) => ({
      productId, packageName: app,
      purchaseOptions: [{
        purchaseOptionId: "option", state: "ACTIVE",
        regionalPricingAndAvailabilityConfigs: [{ regionCode: "KR", availability: "AVAILABLE", price: money((i + 1) * 1100) }],
        ...(i < 5 ? { buyOption: {} } : { rentOption: { rentalPeriod: "P30D" } }),
      }],
    })),
  });
  let consumed = 0;
  let pages = 0;
  let refunded = false;
  t.mock.method(globalThis, "fetch", async (input: string, init?: RequestInit) => {
    const url = new URL(input);
    if (url.hostname === "sts.googleapis.com")
      return Response.json({ access_token: "synthetic", issued_token_type: "urn:ietf:params:oauth:token-type:access_token" });
    if (url.hostname === "iamcredentials.googleapis.com") {
      assert.equal(url.pathname, "/v1/projects/-/serviceAccounts/areun-play-publisher@areun-mobile.iam.gserviceaccount.com:generateAccessToken");
      assert.deepEqual(JSON.parse(String(init?.body)), { scope: ["https://www.googleapis.com/auth/androidpublisher"], lifetime: "600s" });
      return Response.json({ accessToken: "publisher-test", expireTime: new Date(Date.now() + 600000).toISOString() });
    }
    assert.equal(new Headers(init?.headers).get("authorization"), "Bearer publisher-test");
    assert.equal(url.hostname, "androidpublisher.googleapis.com");
    if (url.pathname === "/androidpublisher/v3/applications/" + app + "/oneTimeProducts") {
      assert.equal(init?.method, "GET");
      assert.equal(init?.body, undefined);
      return catalogReply;
    }
    if (url.pathname.endsWith("/voidedpurchases")) {
      pages++;
      return Response.json(url.searchParams.has("token") ? {} : { tokenPagination: { nextPageToken: "second" } });
    }
    if (input.endsWith(":consume")) {
      assert.equal((await getWallet(buyer)).paid, 1000);
      consumed++;
      purchase.productLineItem[0].productOfferDetails.consumptionState = "CONSUMPTION_STATE_CONSUMED";
      throw Error("response_lost");
    }
    if (input.includes("/orders/"))
      return Response.json(
        refunded
          ? { ...order, state: "REFUNDED", orderHistory: { refundEvent: { refundDetails: { total: order.total } } } }
          : order,
      );
    assert.ok(input.endsWith("/purchases/productsv2/tokens/" + token));
    return Response.json(purchase);
  });
  await assert.rejects(checkPlayPublisher(), /store_provider/);
  for (const patch of [
    { state: "INACTIVE" }, { purchaseOptionId: "other" }, { buyOption: {} },
    { rentOption: { rentalPeriod: "P1M" } }, { rentOption: { rentalPeriod: "P30D", expirationPeriod: "P1D" } },
    { newRegionsConfig: { availability: "AVAILABLE" } },
    { regionalPricingAndAvailabilityConfigs: [{ regionCode: "US", availability: "AVAILABLE", price: money(6600) }] },
    { regionalPricingAndAvailabilityConfigs: [{ regionCode: "KR", availability: "AVAILABLE", price: money(6601) }] },
  ]) {
    const row = listing();
    Object.assign(row.oneTimeProducts[5].purchaseOptions[0], patch);
    catalogReply = Response.json(row);
    await assert.rejects(checkPlayPublisher(), /store_provider/);
  }
  const duplicates = listing();
  duplicates.oneTimeProducts[0] = duplicates.oneTimeProducts[1];
  catalogReply = Response.json(duplicates);
  await assert.rejects(checkPlayPublisher(), /store_provider/);
  catalogReply = Response.json(listing());
  await checkPlayPublisher();
  assert.equal(pages, 0);
  assert.equal(consumed, 0);
  await assert.rejects(processNativeReceipt(ctx, "play", buyer, item.orderId, token), /response_lost/);
  assert.equal((await getWallet(buyer)).paid, 1000);
  assert.equal((await db.select().from(user).where(eq(user.id, creator)))[0].stars, 55);
  assert.equal(await db.$count(starTransactions, eq(starTransactions.orderId, item.orderId)), 1);
  assert.equal((await getWallet(creator)).bonus, REFERRAL_REWARD);
  assert.equal(await donationBalance(buyer), 0);
  await db.update(storeInbox).set({ availableAt: new Date(0) });
  assert.equal((await drainStoreInbox(config)).failed, 0);
  assert.equal(consumed, 1);
  assert.equal(pages, 2);
  assert.equal(
    (await db.select().from(storeTransactions).where(eq(storeTransactions.orderId, item.orderId)))[0].finish,
    "done",
  );
  refunded = true;
  assert.ok(await enqueueStore(ctx, "play", "VOIDED", "push-1", token));
  assert.equal(await enqueueStore(ctx, "play", "VOIDED", "push-1", token), undefined);
  assert.equal((await drainStoreInbox(config)).failed, 0);
  assert.equal((await getWallet(buyer)).paid, 0);
  assert.equal((await db.select().from(user).where(eq(user.id, creator)))[0].stars, 0);
  assert.equal((await getWallet(creator)).bonus, 0);
  assert.equal(await db.$count(financialEffects, eq(financialEffects.orderId, item.orderId)), 2);
  assert.equal((await db.select().from(orders).where(eq(orders.id, item.orderId)))[0].status, "canceled");
  assert.ok((await db.select().from(storeInbox)).every((x) => x.state === "done" && !x.sealed));
});

test("Apple·Play 6종과 웹은 첫 결제부터 6개월간 같은 추천인에게 실결제액의 5%를 한 번씩 적립한다", async () => {
  for (const store of ["apple", "play"] as const) {
    const buyer = await owner(), creator = await owner();
    await db.update(user).set({ creatorGrade: "star" }).where(eq(user.id, creator));
    await db.insert(referrals).values({ refereeId: buyer, referrerId: creator });
    const ctx = liveContext(config);
    let firstPayment: Date | undefined;
    let paid = 0;
    const expected = new Map<string, number>();
    for (const item of listStoreProducts(ctx, store)) {
      const { version, won } = item;
      const order = await createStoreOrder(ctx, {
        userId: buyer, commandId: randomUUID(), sku: item.sku, store, version, won,
      });
      assert.ok(!("legacyFanAward" in order));
      const purchasedAt = new Date();
      firstPayment ??= purchasedAt;
      paid += item.paid;
      expected.set(order.orderId, Math.floor(won * 0.05));
      const evidence: typeof ctx = {
        ...ctx, verify: async () => ({
          store, realm: "prod" as const, app, binding: order.binding, sku: item.sku, won, purchasedAt, quantity: 1,
          currency: "KRW" as const, country: "KR" as const, externalId: order.orderId, eventId: order.orderId,
          status: "purchased" as const, revision: 1, refunded: 0,
        }),
      };
      const input = { userId: buyer, orderId: order.orderId, proof: "synthetic" };
      await reconcileStorePurchase(evidence, input);
      await reconcileStorePurchase(evidence, input);
      assert.equal(await db.$count(financialEffects, eq(financialEffects.orderId, order.orderId)), 1);
    }
    assert.equal(expected.size, 6);
    assert.ok(firstPayment);
    assert.equal((await getWallet(creator)).bonus, REFERRAL_REWARD);
    assert.equal(await db.$count(starTransactions, eq(starTransactions.userId, creator)), 6);
    const web = "ord_" + randomUUID();
    await db.insert(orders).values({
      id: web, provider: "firstpay", kind: "charge", productId: "drip-1000", orderName: "합성", amount: 1000, userId: buyer,
    });
    await fulfillOrder(web);
    await fulfillOrder(web);
    assert.equal(await donationBalance(buyer), 1000);
    assert.equal((await getWallet(buyer)).paid, paid + 1000);
    assert.equal((await getWallet(creator)).bonus, REFERRAL_REWARD);
    const credits = await db.select().from(starTransactions).where(eq(starTransactions.userId, creator));
    expected.set(web, 50);
    assert.equal(credits.length, expected.size);
    assert.ok(credits.every((c) => c.type === "fan"));
    assert.deepEqual(new Map(credits.map((c) => [c.orderId, c.amount])), expected);
    const [link] = await db.select().from(referrals).where(eq(referrals.refereeId, buyer));
    assert.deepEqual(link.rewardedAt, firstPayment);
    const until = new Date(firstPayment);
    until.setMonth(until.getMonth() + 6);
    assert.deepEqual(link.fanUntil, until);
  }
});

test("제작자 등급이 없는 추천인은 앱 결제 시 일반 초대 보너스만 받는다", async () => {
  const buyer = await owner(), inviter = await owner();
  await db.insert(referrals).values({ refereeId: buyer, referrerId: inviter });
  const ctx = liveContext(config);
  const item = await createStoreOrder(ctx, { userId: buyer, commandId: randomUUID(), store: "apple", sku, won: 1100, version: 2 });
  await reconcileStorePurchase({
    ...ctx, verify: async () => ({
      store: "apple", realm: "prod", app, binding: item.binding, sku, won: 1100, purchasedAt: new Date(),
      quantity: 1, currency: "KRW", country: "KR", externalId: item.orderId, eventId: item.orderId,
      status: "purchased", revision: 1, refunded: 0,
    }),
  }, { userId: buyer, orderId: item.orderId, proof: "synthetic" });
  assert.equal((await getWallet(inviter)).bonus, REFERRAL_REWARD);
  assert.equal((await db.select().from(referrals).where(eq(referrals.refereeId, buyer)))[0].fanUntil, null);
  assert.equal(await db.$count(starTransactions, eq(starTransactions.orderId, item.orderId)), 0);
});

test("웹에서 시작한 팬 보상 기간은 스토어 승인 시각으로 판정하고 재결제로 연장하지 않는다", async () => {
  const buyer = await owner(), creator = await owner();
  await db.update(user).set({ creatorGrade: "sprout" }).where(eq(user.id, creator));
  await db.insert(referrals).values({ refereeId: buyer, referrerId: creator });
  const web = "ord_" + randomUUID();
  await db.insert(orders).values({
    id: web, provider: "firstpay", kind: "charge", productId: "drip-1000", orderName: "합성", amount: 1000, userId: buyer,
  });
  await fulfillOrder(web);
  const [link] = await db.select().from(referrals).where(eq(referrals.refereeId, buyer));
  assert.ok(link.fanUntil);
  const deadline = +link.fanUntil;
  for (const [store, delta] of [["apple", -1], ["play", 0], ["apple", 1]] as const) {
    const ctx = liveContext(config);
    const item = await createStoreOrder(ctx, { userId: buyer, commandId: randomUUID(), store, sku, won: 1100, version: 2 });
    await reconcileStorePurchase({
      ...ctx, now: () => new Date(deadline + 60000),
      verify: async () => ({
        store, realm: "prod", app, binding: item.binding, sku, won: 1100, purchasedAt: new Date(deadline + delta),
        quantity: 1, currency: "KRW", country: "KR", externalId: item.orderId, eventId: item.orderId,
        status: "purchased", revision: 1, refunded: 0,
      }),
    }, { userId: buyer, orderId: item.orderId, proof: "synthetic" });
    assert.equal(await db.$count(starTransactions, eq(starTransactions.orderId, item.orderId)), delta < 0 ? 1 : 0);
  }
  assert.equal((await db.select().from(user).where(eq(user.id, creator)))[0].stars, 105);
  assert.deepEqual((await db.select().from(referrals).where(eq(referrals.refereeId, buyer)))[0], link);
});

test("새 주문과 이전 제외 기간의 대기 주문은 환불·반전·중복 통지에도 원주문 기준을 유지한다", async () => {
  for (const eligible of [true, false]) {
    const buyer = await owner(), creator = await owner();
    await db.update(user).set({ creatorGrade: "star", stars: 700 }).where(eq(user.id, creator));
    await db.insert(referrals).values({ refereeId: buyer, referrerId: creator });
    const ctx = liveContext(config);
    const request = { userId: buyer, commandId: randomUUID(), store: "apple" as const, sku, won: 1100, version: 2 };
    const order = await createStoreOrder(ctx, request);
    if (!eligible) await db.update(storeOrders).set({ legacyFanAward: false }).where(eq(storeOrders.orderId, order.orderId));
    assert.deepEqual(await createStoreOrder(ctx, request), order);
    const purchasedAt = new Date();
    for (const [revision, status, refunded, stars] of [
      [1, "purchased", 0, 55], [2, "refunded", 550, 28], [3, "refunded", 1100, 0],
      [4, "reversed", 0, 55], [5, "refunded", 1100, 0],
    ] as const) {
      const eventId = randomUUID();
      const evidence: typeof ctx = {
        ...ctx, verify: async () => ({
          store: request.store, realm: "prod" as const, app, binding: order.binding, sku, won: 1100,
          purchasedAt, quantity: 1, currency: "KRW" as const, country: "KR" as const, externalId: order.orderId,
          eventId, status, revision, refunded,
        }),
      };
      const input = { userId: buyer, orderId: order.orderId, proof: "synthetic" };
      await reconcileStorePurchase(evidence, input);
      await reconcileStorePurchase(evidence, input);
      assert.equal((await getWallet(buyer)).paid, 1000 - (refunded * 1000) / 1100);
      assert.equal((await db.select().from(user).where(eq(user.id, creator)))[0].stars, 700 + (eligible ? stars : 0));
      assert.equal(await db.$count(starTransactions, eq(starTransactions.orderId, order.orderId)), eligible ? revision : 0);
    }
  }
});

test("실거래가 저장되는 사이 과거 응답이 도착해도 이전 상태로 덮지 않는다", async () => {
  const uid = await owner();
  const ctx = liveContext(config);
  const { orderId, binding } = await createStoreOrder(ctx, {
    userId: uid,
    commandId: randomUUID(),
    store: "apple",
    sku,
    won: 1100,
    version: 2,
  });
  const facts = {
    store: "apple",
    app,
    realm: "prod",
    externalId: "456",
    purchasedAt: new Date(),
    binding,
    sku,
    won: 1100,
    quantity: 1,
    country: "KR",
    currency: "KRW",
    eventId: "event-1",
    refunded: 1100,
    status: "refunded",
    revision: 1,
  } as const;
  const request = { userId: uid, orderId, proof: "synthetic" };
  await reconcileStorePurchase({ ...ctx, verify: async () => facts }, request);
  await assert.rejects(
    reconcileStorePurchase(
      { ...ctx, verify: async () => ({ ...facts, eventId: "event-2", status: "purchased", refunded: 0 }) },
      request,
    ),
    /store_race/,
  );
  assert.equal((await getWallet(uid)).paid, 0);
  const reversal = { ...facts, eventId: "reversal", refunded: 0, revision: 2 };
  await reconcileStorePurchase({ ...ctx, verify: async () => ({ ...reversal, status: "reversed" }) }, request);
  await reconcileStorePurchase(
    { ...ctx, verify: async () => ({ ...reversal, status: "purchased", revision: 3 }) },
    request,
  );
  assert.equal((await getWallet(uid)).paid, 1000);
});

test("심사 계정도 지갑·주문을 격리하고 제작자 수익 조회와 신청을 제공하지 않는다", async () => {
  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle } = await import("drizzle-orm/pglite");
  const { schema, runReview } = await import("@/db");
  const { handleStore } = await import("./handler");
  const { issueGuest, mobilePrincipal, upgradeGuest } = await import("@/lib/mobile/auth/session");
  const client = new PGlite();
  const review = drizzle(client, { schema });
  const ctx = { ...liveContext(config), db: review as unknown as typeof db, mode: "review" as const };
  const userId = await owner();
  try {
    await migrate(review, { migrationsFolder: "./drizzle" });
    await review.insert(mobileEnvironment).values({ realm: "review", dbId: "6d2ac19e-6ddb-47b8-b834-f9d653ded41d" });
    await review.insert(user).values({
      id: userId,
      name: "합성 계정",
      email: userId + "@example.invalid",
      creatorVerifiedAt: new Date(),
      creatorGrade: "star",
      stars: 50000,
    });
    await review
      .insert(mobileAccounts)
      .values({ userId, ageSource: "verified", ageBand: "19_plus", checkedAt: new Date() });
    await runReview(ctx.db, async () => {
      await enqueueStore(ctx, "play", "TEST", "fixture-test", null);
      await enqueueStore(ctx, "play", "TEST", "fixture-test", null);
      assert.deepEqual(await drainReviewInbox(config), { processed: 0, failed: 0, attention: 0 });
      assert.equal(await review.$count(storeInbox), 1);
    });
    const request = { userId, commandId: randomUUID(), store: "apple" as const, sku, won: 1100, version: 2 };
    await assert.rejects(createStoreOrder({ ...ctx, db }, request), /store_disabled/);
    await assert.rejects(createStoreOrder({ ...ctx, mode: "live" }, request), /dbId/);
    const item = await createStoreOrder(ctx, request);
    assert.equal((await review.select().from(storeOrders).where(eq(storeOrders.orderId, item.orderId)))[0].legacyFanAward, false);
    await reconcileStorePurchase(
      {
        ...ctx,
        verify: async () => ({
          realm: "review",
          app,
          store: "apple",
          externalId: "555",
          eventId: "review-synthetic",
          status: "purchased",
          revision: 1,
          binding: item.binding,
          sku,
          quantity: 1,
          currency: "KRW",
          country: "KR",
          won: 1100,
          refunded: 0,
          purchasedAt: new Date(),
        }),
      },
      { userId, orderId: item.orderId, proof: "synthetic" },
    );
    assert.equal((await getWallet(userId, ctx.db)).paid, 1000);
    assert.equal(await review.$count(financialEffects), 0);
    assert.equal((await getWallet(userId)).paid, 0);
    assert.equal(await db.$count(orders, eq(orders.userId, userId)), 0);
    const guest = await issueGuest(ctx.db, "prod", {
      platform: "ios",
      build: 2,
      nonce: randomUUID(),
      bridgeVersions: [1],
    });
    assert.ok(guest);
    const session = (access: string) =>
      mobilePrincipal(
        new Request("https://m.areun.ai/", { headers: { authorization: "Bearer " + access } }),
        ctx.db,
        "prod",
      );
    const p = await session(guest.access);
    assert.ok(p);
    const member = await ctx.db.transaction((tx) => upgradeGuest(tx, p, userId));
    assert.ok(member);
    const principal = await session(member.access);
    assert.ok(principal);
    process.env.MOBILE_REVIEW_USER_IDS = JSON.stringify([userId]);
    const read = (path = "/wallet") =>
      handleStore(new Request("https://m.areun.ai/api/mobile/v1" + path), path, config, ctx.secret, principal);
    assert.equal((await read())?.status, 403);
    const response = await runReview(ctx.db, () => read());
    assert.equal(response?.status, 200);
    const wallet = (await response?.json()).data;
    assert.equal(wallet.paid, 1000);
    assert.ok(!("stars" in wallet) && !("payouts" in wallet));
    for (const path of ["/earnings", "/confirmations", "/donations", "/payouts"]) {
      assert.equal(await runReview(ctx.db, () => read(path)), null);
    }
    process.env.MOBILE_REVIEW_USER_IDS = "[]";
    assert.equal((await runReview(ctx.db, () => read()))?.status, 403);
    assert.equal(await review.$count(schema.payoutRequests), 0);
    assert.equal(await db.$count(schema.payoutRequests), 0);
  } finally {
    await client.close();
  }
});
