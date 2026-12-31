import assert from "node:assert/strict";
import { test } from "node:test";
import { AD_WORK, type GuestView } from "@/lib/guest/scenes";
import { GUEST_STREAM, guestLine } from "@/lib/guest/stream";
import { GuestRequestError, submitGuestTurn, waitGuestTurn, type GuestWait } from "./guest-request";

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
  assert.deepEqual(result, { view: saved, outcome: "recovered", waited: false });
  assert.deepEqual(requests, [
    { work: AD_WORK, id: "room", scene: "box", expected: 0, text },
    { work: AD_WORK, scene: "box", refresh: true },
  ]);
});

test("다른 탭의 새 대화는 내 전송 성공으로 처리하지 않고 다른 방의 응답은 섞지 않는다", async t => {
  let current = saved;
  t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => JSON.parse(String(init.body)).refresh
    ? Response.json({ view: current }) : Response.json({ error: "대화가 바뀌었어요." }, { status: 409 }));
  assert.deepEqual(await submitGuestTurn(view, "box", "다른 답장"), { view: saved, outcome: "changed", waited: false });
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

/** 진행을 한 줄씩 보내는 응답. done이 아니면 결과 줄 없이 끊긴다 */
const stream = (lines: object[]) => new Response(lines.map(line => guestLine(line as Parameters<typeof guestLine>[0])).join(""),
  { headers: { "content-type": GUEST_STREAM + "; charset=utf-8" } });

test("진행을 받겠다고 알린 요청은 단계와 글자 수를 넘겨받고, 결과 줄로 성공과 거절을 가린다", async t => {
  const accepts: (string | undefined)[] = [];
  let lines: object[] = [{ stage: "write", chars: 0 }, { stage: "write", chars: 40 }, { stage: "check" }, { status: 200, view: saved }];
  const fetch = t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
    accepts.push((init.headers as Record<string, string>).Accept);
    return stream(lines);
  });
  const steps: GuestWait[] = [];
  assert.deepEqual(await submitGuestTurn(view, "box", text, undefined, step => steps.push(step)), { view: saved, outcome: "sent", waited: false });
  assert.deepEqual(steps, lines.slice(0, 3));
  // 진행을 받지 않는 요청은 지금처럼 JSON 하나를 받는다.
  await submitGuestTurn(view, "box", text).catch(() => {});
  assert.deepEqual(accepts.map(accept => accept?.includes(GUEST_STREAM)), [true, undefined]);
  // 내용 때문에 막힌 결과는 그 갈래와 함께 던지고, 조회하거나 다시 보내지 않는다.
  fetch.mock.resetCalls();
  lines = [{ stage: "write", chars: 12 }, { stage: "check" }, { status: 422, error: "수위가 높아 이어갈 수 없어요.", code: "level" }];
  await assert.rejects(submitGuestTurn(view, "box", text, undefined, () => {}), (error: unknown) =>
    error instanceof GuestRequestError && error.status === 422 && error.code === "level" && error.message === "수위가 높아 이어갈 수 없어요." && !error.adult);
  assert.equal(fetch.mock.callCount(), 1);
});

test("응답이 끊겨도 서버가 답변을 쓰는 중이면 다시 보내지 않고 조회로 기다렸다가 받는다", async t => {
  const requests: { refresh?: boolean }[] = [];
  let lookups = 0;
  t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
    const sent = JSON.parse(String(init.body));
    requests.push(sent);
    // 결과 줄 없이 끊긴 응답
    if (!sent.refresh) return stream([{ stage: "write", chars: 30 }]);
    return Response.json(++lookups < 3 ? { view: null, busy: true } : { view: saved });
  });
  const steps: GuestWait[] = [], pauses: number[] = [];
  const result = await submitGuestTurn(view, "box", text, undefined, step => steps.push(step), async ms => { pauses.push(ms); });
  assert.deepEqual(result, { view: saved, outcome: "recovered", waited: true });
  assert.deepEqual(requests.map(sent => Boolean(sent.refresh)), [false, true, true, true]);
  assert.deepEqual(steps, [{ stage: "write", chars: 30 }, { stage: "wait" }, { stage: "wait" }]);
  assert.deepEqual(pauses, [3000, 3000]);
});

test("쓰는 중이 아니고 저장된 답변도 없으면 오류를 그대로 알린다. 다른 답변을 쓰는 중이었으면 다시 보낼 수 있다", async t => {
  let first = () => new Response("<html>504</html>", { status: 504, headers: { "content-type": "text/html" } });
  let found: object = { view: null };
  const fetch = t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) =>
    JSON.parse(String(init.body)).refresh ? Response.json(found) : first());
  // 플랫폼의 오류 화면처럼 JSON이 아닌 응답도 상태를 남긴다.
  await assert.rejects(submitGuestTurn(view, "box", text), (error: unknown) => error instanceof GuestRequestError && error.status === 504 && !error.code);
  assert.equal(fetch.mock.callCount(), 2);
  first = () => Response.json({ error: "답변을 받지 못했어요.", code: "failed" }, { status: 503 });
  await assert.rejects(submitGuestTurn(view, "box", text), (error: unknown) => error instanceof GuestRequestError && error.status === 503 && error.code === "failed");
  // 다른 화면의 답변을 쓰는 중이라 받지 않은 답장(409)은 새로 고칠 일이 아니라 잠시 뒤 다시 보낼 일이다.
  first = () => Response.json({ error: "답변을 작성 중이에요.", code: "busy" }, { status: 409 });
  await assert.rejects(submitGuestTurn(view, "box", text), (error: unknown) => error instanceof GuestRequestError && error.status === 503 && error.code === "busy");
  // 조회도 실패하면 처음 오류를 알린다.
  found = { error: "잠시 후" };
  fetch.mock.mockImplementation(async (_url: string, init: RequestInit) =>
    JSON.parse(String(init.body)).refresh ? Response.json(found, { status: 429 }) : Promise.reject(Error("offline")));
  await assert.rejects(submitGuestTurn(view, "box", text), /offline/);
  assert.equal(await waitGuestTurn(view, "box", text), null);
});
