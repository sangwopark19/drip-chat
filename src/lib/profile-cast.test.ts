import assert from "node:assert/strict";
import { it } from "node:test";
import { storedCast, storedScenarios } from "@/app/(main)/character/stored-draft";
import { publicPreviewData } from "@/components/character-editor/public-preview-data";
import { openingCast, publicCast, resolveCastSpeaker } from "./cast-format";
import { checkDraft, draftFromCharacter, emptyDraft, withFreshIds } from "./validation/character";

it("인물 공개 여부는 소개에만 적용한다. 첫 장면의 자동 화자·카드·갤러리는 숨기고 본문과 대화는 유지한다", () => {
  const member = { id: "npc", name: "도연", aliases: ["부장"], keywords: [], role: "경비원", profile: "과거", speech: "", relations: "", imageId: "face" };
  const draft = emptyDraft();
  draft.name = "봄";
  draft.cast = [{ ...member, hideOnProfile: true }];
  draft.images = [{ id: "main", url: "/files/main", emotion: "기본" }, { id: "face", url: "/files/spoiler", emotion: "비밀" },
    { id: "pose", url: "/files/pose", emotion: "비밀", castId: "npc" }];
  draft.scenarios[0] = { ...draft.scenarios[0], situation: '@부장@ "어서 와."\n> @부장@ "이쪽이야"\n## @도연@ "안녕"', firstSpeakerId: "npc", firstMessage: '"여기야."' };
  const saved = checkDraft(draft, { publish: false });
  assert.ok(saved.ok);
  const cast = storedCast(saved.data.cast, draft.images);
  assert.equal(openingCast(draft.scenarios[0], cast).speaker?.role, "경비원");
  assert.equal(resolveCastSpeaker("부장", cast, draft.images).imageUrl, "/files/spoiler");
  assert.equal(publicCast([member]).length, 1);
  for (const d of [draft, withFreshIds(saved.data), draftFromCharacter({ ...draft, cast, scenarios: storedScenarios(draft.scenarios, {}) })]) {
    const preview = publicPreviewData(d, "나");
    assert.equal(preview.scenes[0].scene.first.name, "등장인물");
    assert.doesNotMatch(JSON.stringify(preview), /도연|부장|경비원|과거|비밀|spoiler|pose|npc/);
    assert.match(JSON.stringify(preview), /어서 와/);
  }
  draft.cast.push({ ...member, id: "guest", name: "서윤", aliases: [], role: "친구" });
  draft.scenarios[0].firstSpeakerId = "guest";
  const shared = publicPreviewData(draft, "나");
  assert.equal(shared.scenes[0].scene.first.imageUrl, undefined);
  assert.equal(shared.cast[0].imageId, undefined);
  draft.description = "도연과 만난다";
  assert.match(publicPreviewData(draft, "나").card.description, /도연/);
});
