import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { openSandboxStore, type AreunStore, type SandboxOptions } from "../modules/areun-store";

function fixture() {
  const session = randomUUID(),
    binding = randomUUID();
  const row = { session, binding, proof: "synthetic", transactionId: "123", sku: "crown.1000.v1", state: "purchased" };
  const log: string[] = [];
  let emit: (row: unknown) => void = () => {};
  const api: AreunStore = {
    async activate() {
      log.push("activate");
    },
    async deactivate() {
      log.push("deactivate");
    },
    async products() {
      return [];
    },
    async unfinished() {
      emit(row);
      return [row, { ...row, session: randomUUID() }, { ...row, binding: randomUUID() }];
    },
    addListener(_, listener) {
      emit = listener;
      return { remove: () => log.push("removed") };
    },
    async finishApple(_, id) {
      log.push("finish:" + id);
    },
  };
  const options: SandboxOptions = {
    realm: "beta",
    session,
    bindings: [binding],
    platform: "ios",
    isSignedIn: () => true,
    retry: () => log.push("retry"),
    async verify(event) {
      log.push("verify");
      return {
        transactionId: event.transactionId,
        sku: event.sku,
        binding: event.binding,
        state: "granted",
        finish: "apple_finish",
      };
    },
  };
  return { api, options, row, log };
}

test("실제 모듈을 부르기 전에 게스트·잘못된 구매 바인딩을 거부한다", async () => {
  const { api, options, log } = fixture();
  await assert.rejects(openSandboxStore({ ...options, isSignedIn: () => false }, api), /store_disabled/);
  await assert.rejects(openSandboxStore({ ...options, bindings: [] }, api), /store_disabled/);
  assert.deepEqual(log, []);
});

test("iOS 승인된 같은 거래만 완료하고 다른 계정·다른 세대·이중 수신은 제외한다", async () => {
  const { api, options, log } = fixture();
  const bridge = await openSandboxStore(options, api);
  await bridge.close();
  await bridge.sync();
  assert.deepEqual(log, ["activate", "verify", "finish:123", "removed", "deactivate"]);
});

test("iOS 승인 불일치와 철회 통지에는 finish를 호출하지 않는다", async () => {
  const { api, options, log, row } = fixture();
  api.unfinished = async () => [row, { ...row, state: "revoked" }];
  const bridge = await openSandboxStore(
    {
      ...options,
      verify: async (event) => ({
        transactionId: "wrong",
        sku: event.sku,
        binding: event.binding,
        state: "granted",
        finish: "apple_finish",
      }),
    },
    api,
  );
  await bridge.close();
  assert.deepEqual(log, ["activate", "retry", "removed", "deactivate"]);
});

test("Play 구매 대기·승인을 서버로 전달하고 기기에서 소비하지 않는다", async () => {
  const { api, options, log, row } = fixture();
  const play = { ...row, binding: "a".repeat(64), transactionId: undefined };
  api.unfinished = async () => [{ ...play, state: "pending" }, play];
  const bridge = await openSandboxStore({ ...options, platform: "android", bindings: [play.binding] }, api);
  await bridge.close();
  assert.deepEqual(log, ["activate", "verify", "verify", "removed", "deactivate"]);
});

test("정식 iOS 브리지 · 가격과 토큰을 결제창에 묶고 서버 커밋 후에만 완료·재시도한다", async () => {
  const { walletPurchases } = await import("./billing");
  const { api, log, row } = fixture();
  const orderId = "ord_" + randomUUID();
  let paid = false;
  let recorded = false;
  const saved = new Map<string, string>();
  const storage = {
    getItemAsync: async (key: string) => saved.get(key) ?? null,
    setItemAsync: async (key: string, id: string) => {
      saved.set(key, id);
    },
    deleteItemAsync: async (key: string) => {
      saved.delete(key);
    },
  };
  api.unfinished = async () => [];
  api.purchase = async (session, sku, binding, won) => {
    assert.deepEqual([sku, binding, won], [row.sku, row.binding, "1100"]);
    log.push("purchase");
    return { ...row, session };
  };
  const call = async (path: string, body?: unknown) => {
    const item = { orderId, sku: row.sku, binding: row.binding, won: 1100, state: paid ? "granted" : null };
    if (path === "/purchases/sync") return { mock: false, bindings: [row.binding], unfinished: recorded ? [] : [item] };
    if (path === "/orders/" + orderId) return { ...item, state: item.state ?? "pending" };
    if (path === "/purchases/verify") {
      assert.deepEqual(body, { orderId, proof: row.proof });
      paid = true;
      log.push("commit");
      return {
        orderId,
        state: "granted",
        finish: "apple_finish",
        sku: row.sku,
        binding: row.binding,
        transactionId: row.transactionId,
      };
    }
    assert.equal(path, "/purchases/finish");
    assert.deepEqual(body, { orderId, transactionId: row.transactionId });
    if (!log.includes("loss")) {
      log.push("loss");
      throw Error("lost");
    }
    recorded = true;
    return { orderId, state: "granted", finish: "done" };
  };
  const connect = () => walletPurchases("ios", call, () => {}, randomUUID, storage, api);
  const first = connect();
  assert.equal(await first.start(orderId), "done");
  first.close();
  assert.ok(log.indexOf("purchase") < log.indexOf("commit") && log.indexOf("commit") < log.indexOf("finish:123"));
  assert.equal(saved.size, 1);
  const second = connect();
  await second.sync();
  second.close();
  assert.ok(recorded);
  assert.equal(saved.size, 0);
  assert.equal(log.filter((x) => x === "purchase").length, 1);
});
