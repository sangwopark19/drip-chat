import assert from "node:assert/strict";
import { test } from "node:test";
import { AD_WORK, type GuestView } from "@/lib/guest/scenes";
import { GuestRequestError, submitGuestTurn } from "./guest-request";

const view: GuestView = { id: "room", work: AD_WORK, scene: "box", turns: [], left: 5 };
const text = "어떻게 왔어?";
const saved = { ...view, left: 4, turns: [{ text, answer: "몰라." }] };

test("답변 저장 뒤 연결이 끊기면 한 번만 조회해서 복구하고 같은 말을 두 번 보내지 않는다", async t => {
  const requests: object[] = [];
  t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
    requests.push(JSON.parse(String(init.body)));
    if (requests.length === 1) throw Error("offline");
    return Response.json({ view: saved });
  });
  const result = await submitGuestTurn(view, view.scene, text);
  assert.deepEqual(result, { view: saved, outcome: "recovered" });
  assert.deepEqual(requests, [
    { work: AD_WORK, id: "room", scene: "box", expected: 0, text },
    { work: AD_WORK, scene: "box", refresh: true },
  ]);
});

test("다른 탭의 새 대화는 내 전송 성공으로 처리하지 않고 다른 방의 응답은 섞지 않는다", async t => {
  let current = saved;
  t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => JSON.parse(String(init.body)).refresh
    ? Response.json({ view: current }) : Response.json({ error: "대화가 바뀌었어요." }, { status: 409 }));
  assert.deepEqual(await submitGuestTurn(view, "box", "다른 답장"), { view: saved, outcome: "changed" });
  current = { ...saved, id: "other" };
  await assert.rejects(submitGuestTurn(view, "box", text), GuestRequestError);
});

test("성인 인증 안내는 다른 거절과 구분하고 다시 보내지 않는다", async t => {
  for (const adult of [true, undefined]) {
    const fetch = t.mock.method(globalThis, "fetch", async () => Response.json({ error: "안내", adult }, { status: 422 }));
    await assert.rejects(submitGuestTurn(view, "box", text), (error: unknown) => error instanceof GuestRequestError && error.adult === Boolean(adult));
    assert.equal(fetch.mock.callCount(), 1);
    fetch.mock.restore();
  }
});

test("안전 검사 거절과 횟수 제한은 자동으로 재시도하지 않는다", async t => {
  for (const status of [400, 403, 422, 429]) {
    const fetch = t.mock.method(globalThis, "fetch", async () => Response.json({ error: "전송할 수 없어요." }, { status }));
    await assert.rejects(submitGuestTurn(view, "box", text), (error: unknown) => error instanceof GuestRequestError && error.status === status);
    assert.equal(fetch.mock.callCount(), 1);
    fetch.mock.restore();
  }
});
