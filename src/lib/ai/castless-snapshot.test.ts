import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { it } from "node:test";
import { castlessCases } from "@/lib/ai/__fixtures__/castless-cases";

const saved = JSON.parse(readFileSync(new URL("./__fixtures__/castless-prompts.json", import.meta.url), "utf8")) as Record<string, string>;

it("인물 카드가 없는 작품의 시스템 프롬프트·턴 문맥·형식 리마인더·첫 장면은 글자 그대로 같다 (프롬프트 캐시 보존)", () => {
  const now = castlessCases();
  assert.deepEqual(Object.keys(now), Object.keys(saved));
  for (const [name, text] of Object.entries(saved)) assert.equal(now[name], text, name);
});
