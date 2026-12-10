import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { nextTarget } from "./next-target";
import { safeNext } from "./safe-next";

const ID = "0b2d91b2-754e-4b88-a5d5-daf75629fc0e";

describe("로그인 뒤 돌아갈 주소의 캐릭터", () => {
  test("대화 시작 표를 읽는다", () => {
    assert.deepEqual(nextTarget("/chat/start?ticket=abc.def.ghi"), { kind: "chat-start", ticket: "abc.def.ghi" });
    assert.equal(nextTarget("/chat/start"), null);
  });

  test("캐릭터 상세 경로(질의·해시 포함)를 읽는다", () => {
    assert.deepEqual(nextTarget(`/character/${ID}`), { kind: "character", characterId: ID });
    assert.deepEqual(nextTarget(`/character/${ID}?tab=comments#c1`), { kind: "character", characterId: ID });
    assert.deepEqual(nextTarget(`/character/${ID.toUpperCase()}`), { kind: "character", characterId: ID });
  });

  test("편집 화면·다른 경로·형식이 다른 ID는 맥락이 없다", () => {
    for (const next of [`/character/${ID}/edit`, "/character/new", "/", "/store?tab=history", `/creator/${ID}`, `/character/${ID}x`]) {
      assert.equal(nextTarget(next), null, next);
    }
  });

  test("safeNext가 걸러 낸 다른 사이트 주소는 맥락이 되지 않는다", () => {
    for (const raw of [`//evil.example/character/${ID}`, `https://evil.example/character/${ID}`, `/\\evil.example/character/${ID}`]) {
      assert.equal(nextTarget(safeNext(raw)), null, raw);
    }
  });
});
