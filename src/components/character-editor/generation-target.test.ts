import assert from "node:assert/strict";
import { it } from "node:test";
import { emptyDraft, emptyScenario } from "@/lib/validation/character";
import { generationTargetUnchanged } from "./generation-target";

it("자동 생성 중 전문 붙여넣기·삭제·직접 입력은 보존하고 같은 장면의 순서 이동은 허용한다", () => {
  const d = emptyDraft();
  const scene = d.scenarios[0];
  const other = emptyScenario();
  const valid = (scenarios: typeof d.scenarios) => generationTargetUnchanged(d, { ...d, scenarios }, "scenario", 0);
  assert.ok(valid([other, scene]));
  assert.ok(!valid([other]));
  assert.ok(!valid([{ ...scene, situation: "내가 붙인 장면", firstMessage: "기다려" }]));
  assert.ok(!valid([{ ...scene, firstSpeakerId: "new" }]));
  assert.ok(!generationTargetUnchanged(d, { ...d, description: "새 소개" }, "profile"));
  assert.ok(!generationTargetUnchanged(d, { ...d, introFormat: "markdown" }, "profile"));
  assert.ok(!generationTargetUnchanged(d, { ...d, systemPrompt: "새 프롬프트" }, "systemPrompt"));
  assert.ok(generationTargetUnchanged(d, { ...d, tagline: "한 줄" }, "profile"));
});
