import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { publicUpdateFieldNames, publicUpdates } from "./character-updates";

/* 캐릭터 소개 화면의 공개 업데이트 기록. 실행: pnpm test */

const at = new Date("2026-12-04T00:00:00Z");

describe("공개 업데이트 기록 (publicUpdates)", () => {
  it("세계관 연결만 바꾸고 코멘트가 없는 기록은 독자에게 보이지 않는다", () => {
    const updates = [
      { id: "a", fields: ["world"], comment: "", createdAt: at },
      { id: "c", fields: ["aiSummary"], comment: "", createdAt: at },
      { id: "b", fields: ["name"], comment: "", createdAt: at },
    ];
    assert.deepEqual(
      publicUpdates(updates).map((u) => u.id),
      ["b"],
    );
  });

  it("다른 항목과 함께 바뀐 세계관 연결은 목록에서만 뺀다", () => {
    const [u] = publicUpdates([{ id: "a", fields: ["world", "cast"], comment: "", createdAt: at }]);
    assert.deepEqual(u.fields, ["cast"]);
    assert.deepEqual(publicUpdateFieldNames(u.fields), ["등장인물"]);
  });

  it("제작자 코멘트가 있으면 세계관 연결만 바꾼 기록도 코멘트로 남긴다", () => {
    const [u] = publicUpdates([{ id: "a", fields: ["world"], comment: "설정 보강", createdAt: at }]);
    assert.equal(u.comment, "설정 보강");
    assert.deepEqual(u.fields, []);
  });

  it("거른 뒤 최근 것부터 limit개만 남긴다", () => {
    const updates = Array.from({ length: 8 }, (_, i) => ({ id: String(i), fields: i % 2 ? ["world"] : ["tags"], comment: "", createdAt: at }));
    assert.deepEqual(
      publicUpdates(updates, 3).map((u) => u.id),
      ["0", "2", "4"],
    );
  });

  it("모르는 키와 세계관 연결은 이름에서 뺀다", () => {
    assert.deepEqual(publicUpdateFieldNames(["world", "aiSummary", "unknown", "tags"]), ["해시태그"]);
  });
});
