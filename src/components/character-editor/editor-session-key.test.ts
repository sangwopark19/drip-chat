import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { nextEditorSession } from "./editor-session-key";

describe("제작 화면 편집 세션 (nextEditorSession)", () => {
  const opened = { bfcacheId: "b1", draft: "d1" };

  it("링크로 새로 들어오면 새 세션이다", () => {
    assert.deepEqual(nextEditorSession(opened, "b2", ""), { bfcacheId: "b2", draft: "" });
  });

  it("같은 경로에서 다른 임시 저장 내역을 열면 새 세션이다", () => {
    assert.deepEqual(nextEditorSession(opened, "b1", "d2"), { bfcacheId: "b1", draft: "d2" });
  });

  it("탭을 바꿔 주소에서 ?draft=가 빠진 뒤 서버 새로 고침이 와도 같은 세션을 둔다", () => {
    assert.equal(nextEditorSession(opened, "b1", ""), opened);
    assert.equal(nextEditorSession(opened, "b1", "d1"), opened);
  });
});
