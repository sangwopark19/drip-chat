import assert from "node:assert/strict";
import { test } from "node:test";
import { findPolicy, findPreviousPolicy } from "./index";
import { PUBLIC_COVER_RULE, publicCoverPolicy } from "./public-cover";

test("웹 공개 범위는 현재와 예정 약관, 제작·청소년·커뮤니티 정책에 적용하고 원문을 보존한다", () => {
  for (const slug of ["terms", "youth", "community", "character-creation"]) {
    for (const previous of [false, true]) {
      const policy = (previous ? findPreviousPolicy : findPolicy)(slug)!;
      const amended = publicCoverPolicy(policy, previous);
      if (previous && slug !== "terms") { assert.equal(amended, null); continue; }
      assert.ok(amended, slug);
      assert.equal(JSON.stringify(amended.sections).split(PUBLIC_COVER_RULE).length, 2);
      assert.ok(!JSON.stringify(amended.sections).includes(amended.before));
      assert.ok(policy.sections.flatMap(s => s.blocks.flat()).includes(amended.before));
    }
  }
  assert.equal(publicCoverPolicy(findPolicy("privacy")!, false), null);
});
