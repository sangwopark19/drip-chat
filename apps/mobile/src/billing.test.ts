import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { trialPurchases } from "./billing.development";

const id = () => "ord_" + randomUUID();
const proof = "test-event";
for (const platform of ["ios", "android"] as const) {
  const action = platform === "ios" ? "apple_finish" : "play_consume";
  test(platform + " · 구매창과 미완 이벤트가 겹쳐도 같은 증명은 한 번만 처리", async () => {
    const orderId = id();
    const log: string[] = [];
    const event = { orderId, proof };
    const app = trialPurchases(platform, async (path) => {
      log.push(path);
      if (path === "/purchases/mock") return event;
      return { orderId, state: "granted", finish: path === "/purchases/verify" ? action : "done" };
    });
    const results = await Promise.all([app.start(orderId), app.receive(event), app.receive(event)]);
    assert.deepEqual(results, ["done", "done", "done"]);
    assert.deepEqual(log, ["/purchases/mock", "/purchases/verify", "/purchases/finish"]);
  });
  test(platform + " · 재시작 후 확인한 거래만 이어서 처리하고 개별 오류를 격리", async () => {
    const a = id(),
      b = id(),
      c = id(),
      d = id(),
      e = id();
    const called: string[] = [];
    const app = trialPurchases(platform, async (path, body) => {
      if (path === "/purchases/sync")
        return {
          mock: true,
          unfinished: [
            { orderId: a, state: "pending" },
            { orderId: b, state: "pending" },
            { orderId: b, state: "pending" },
            { orderId: c, state: "granted" },
            { orderId: d, state: null },
            { orderId: e, state: "review" },
          ],
        };
      const orderId = (body as { orderId?: string })?.orderId ?? path.slice(8);
      called.push(orderId);
      if (path === "/purchases/mock") return { orderId, proof };
      if (orderId === a) throw Error("store_proof");
      return { orderId, state: "granted", finish: path === "/purchases/finish" ? "done" : action };
    });
    assert.deepEqual(await app.sync(), ["pending", "done", "done"]);
    assert.deepEqual(called, [a, a, b, b, b, c, c]);
  });
  test(platform + " · 계정 전환 후 늦게 도착한 검증 결과는 완료하지 않음", async () => {
    const orderId = id();
    let count = 0;
    const app = trialPurchases(platform, async () => {
      count++;
      await Promise.resolve();
      return { orderId, state: "granted", finish: action };
    });
    const job = app.receive({ orderId, proof });
    app.close();
    assert.equal(await job, "closed");
    assert.equal(await app.start(id()), "closed");
    assert.deepEqual(await app.sync(), []);
    assert.equal(count, 1);
  });
  test(platform + " · 주문·플랫폼 불일치, 보류, 취소, 검증 실패에는 완료 호출 0회", async () => {
    const orderId = id();
    for (const result of [
      { orderId: id(), state: "granted", finish: action },
      { orderId, state: "granted", finish: platform === "ios" ? "play_consume" : "apple_finish" },
      { orderId, state: "pending", finish: "none" },
      { orderId, state: "review", finish: "none" },
      { orderId, state: "revoked", finish: "none" },
      null,
    ]) {
      const log: string[] = [];
      const app = trialPurchases(platform, async (path) => {
        log.push(path);
        if (!result) throw Error("store_proof");
        return result;
      });
      const job = app.receive({ orderId, proof });
      if (result) assert.notEqual(await job, "done");
      else await assert.rejects(job, /store_proof/);
      assert.deepEqual(log, ["/purchases/verify"]);
    }
  });
}
