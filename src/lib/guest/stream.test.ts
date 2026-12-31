import assert from "node:assert/strict";
import { test } from "node:test";
import { guestLine, readGuestStream, type GuestStep } from "./stream";

/** 바이트를 주어진 크기로 잘라 흘려 보낸다. 한글 한 글자와 한 줄이 조각 사이에 걸린다. */
function body(text: string, size: number, fail = false) {
  const bytes = new TextEncoder().encode(text);
  let at = 0;
  return new ReadableStream<Uint8Array>({
    pull(controller) {
      if (at < bytes.length) return controller.enqueue(bytes.slice(at, at += size));
      if (fail) controller.error(Error("offline")); else controller.close();
    },
  });
}

test("진행은 한 줄씩 넘기고 마지막 결과 줄을 돌려준다. 조각이 어디서 잘려도 같다", async () => {
  const view = { id: "room", work: "work", scene: "scene", left: 4, turns: [{ text: "안녕", answer: "어서 와." }] };
  const lines = guestLine({ stage: "write", chars: 0 }) + guestLine({ stage: "write", chars: 120 }) + guestLine({ stage: "check" })
    + guestLine({ stage: "rewrite", chars: 8 }) + "\n" + guestLine({ status: 200, view });
  for (const size of [1, 2, 3, 7, 4096]) {
    const steps: GuestStep[] = [];
    assert.deepEqual(await readGuestStream(body(lines, size), step => steps.push(step)), { status: 200, view });
    assert.deepEqual(steps, [{ stage: "write", chars: 0 }, { stage: "write", chars: 120 }, { stage: "check" }, { stage: "rewrite", chars: 8 }]);
  }
  // 줄바꿈 없이 끝난 결과 줄도 읽는다.
  assert.deepEqual(await readGuestStream(body(guestLine({ status: 422, error: "막힘", code: "level" }).trimEnd(), 5)), { status: 422, error: "막힘", code: "level" });
});

test("결과 줄 없이 끝나면 null이고, 읽다가 끊기면 던진다. 읽을 수 없는 줄은 건너뛴다", async () => {
  const steps: GuestStep[] = [];
  assert.equal(await readGuestStream(body(guestLine({ stage: "write", chars: 3 }) + "<html>504</html>\n[1]\nnull\n", 4), step => steps.push(step)), null);
  assert.deepEqual(steps, [{ stage: "write", chars: 3 }]);
  assert.equal(await readGuestStream(body("", 1)), null);
  await assert.rejects(readGuestStream(body(guestLine({ stage: "check" }), 3, true)), /offline/);
});
