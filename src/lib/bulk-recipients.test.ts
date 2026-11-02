import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseRecipients } from "@/lib/bulk-recipients";

describe("일괄 지급 받을 사람 목록 (parseRecipients)", () => {
  it("줄바꿈·쉼표·공백으로 나누고 이메일은 소문자로, 중복은 한 번만 센다", () => {
    const r = parseRecipients("A@x.com\nb@y.com, a@X.com  user_1;user_1\n\n");
    assert.deepEqual(r.emails, ["a@x.com", "b@y.com"]);
    assert.deepEqual(r.ids, ["user_1"]);
    assert.equal(r.items.length, 4);
  });
});
