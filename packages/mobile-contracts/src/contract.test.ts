import { test } from "node:test";
import assert from "node:assert/strict";
import { result, recent, bridgeReceiver, turn } from "./index";
test("v1 오류·최근 목록 호환, 허용하지 않은 데이터 제거", () => {
  const parse = result(recent);
  assert.ok(
    parse.safeParse({ v: 1, requestId: "q9", error: { code: "consent_required", retryable: false, next: "chat_memory" } })
      .success,
  );
  const data = {
    items: [
      {
        roomId: "ed497d6d-e6c8-4767-855f-d456ee3fc91d",
        title: "세 번째 장면",
        activeGeneration: "g-example07",
        position: null,
      },
    ],
  };
  assert.deepEqual(parse.parse({ v: 1, requestId: "q8", data: { ...data, extra: "hidden" } }), {
    v: 1,
    requestId: "q8",
    data,
  });
  assert.equal(
    turn.safeParse({
      generationId: "g-example07",
      kind: "submit",
      contextRev: 0,
      message: { text: " ", id: crypto.randomUUID() },
    }).success,
    false,
  );
});
test("화면 세대·출처·재전송·임의 명령 차단", () => {
  const origin = "https://mobile.beta.invalid",
    url = origin + "/m/bootstrap";
  const msg = { v: 1, id: "1", nonce: "n".repeat(20), epoch: 3, type: "READY", payload: { version: 1 } };
  const receive = bridgeReceiver(origin, msg.nonce, 3);
  for (const patch of [{ epoch: 2 }, { nonce: "other" }, { type: "PURCHASE" }, { url: "bad" }, { id: "a".repeat(8500) }])
    assert.equal(receive(url, JSON.stringify({ ...msg, ...patch })), null);
  for (const path of [url + "?", url + "/", url.replace("https", "http"), url.replace("mobile", "evil@mobile")])
    assert.equal(receive(path, JSON.stringify(msg)), null);
  assert.deepEqual(receive(url, JSON.stringify(msg)), msg);
  assert.equal(receive(url, JSON.stringify(msg)), null);
});

test("웹뷰 갱신 요청은 현재 문서에서만 받고 자격과 계정을 입력으로 받지 않는다", () => {
  const origin = "http://127.0.0.1:3817";
  const renew = { v: 1, id: "request", epoch: 1, type: "RENEW_VIEW", nonce: "v".repeat(32), payload: {} };
  const receive = bridgeReceiver(origin, renew.nonce, 1);
  const doc = origin + "/m/bootstrap";
  for (const patch of [{ epoch: 2 }, { nonce: "x".repeat(32) }, { payload: { ticket: "old" } }, { payload: { epoch: 2 } }]) {
    assert.equal(receive(doc, JSON.stringify({ ...renew, ...patch })), null);
  }
  assert.deepEqual(receive(doc, JSON.stringify(renew)), renew);
  assert.equal(receive(doc, JSON.stringify(renew)), null);
});
