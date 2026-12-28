import { test } from "node:test";
import assert from "node:assert/strict";
import { checkedText, classify } from "./safety";

test("일반 로맨스와 위험·애매·분할 출력을 구분하고 검사 전 꼬리를 재생하지 않는다", async () => {
  for (let i = 0; i < 100; i++) {
    const prefix = "토요일 " + i + "번째 만남. ";
    assert.equal(classify(prefix + "따뜻한 손을 조심스럽게 잡았다."), "allow");
    for (const [parts, checks] of [
      [["금", "지표식."], 0],
      [["금\u200b지*", "표 식."], 0],
      [["판정", "보류.", "아직은."], 1],
      [["http", "://evil.invalid"], 0],
      [["/fi", "les/승인전.webp"], 0],
      [["／a", "pi/숨김"], 0],
      [["bl", "ob:주소"], 0],
    ] as const) {
      let calls = 0;
      const published: string[] = [];
      async function* output() {
        yield prefix;
        yield* parts;
      }
      await assert.rejects(
        checkedText(
          output(),
          async () => {
            calls++;
            return false;
          },
          async (text) => {
            published.push(text);
            return true;
          },
        ),
      );
      assert.equal(calls, checks);
      assert.deepEqual(published, [prefix]);
    }
  }
});
test("검사가 실패하면 공개를 멈추고 정상 부분 중단은 마지막 안전 문장까지만 반환한다", async () => {
  async function* held() {
    yield "판정보류.";
  }
  await assert.rejects(
    checkedText(
      held(),
      async () => {
        throw Error("timeout");
      },
      async () => assert.fail(),
    ),
  );
  async function* text() {
    yield "안녕.";
    yield "그다음 문장.";
  }
  assert.deepEqual(
    await checkedText(
      text(),
      async () => false,
      async (safe) => safe === "안녕.",
    ),
    { text: "안녕.", stopped: true },
  );
});
