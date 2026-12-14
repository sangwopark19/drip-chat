import assert from "node:assert/strict";
import { it } from "node:test";
import { storedScenarios } from "@/app/(main)/character/stored-draft";
import { emptyDraft, draftFromUnknown, checkDraft, emptyCastMember } from "./validation/character";
import { suggestedBoundary, openingSplit } from "./opening-input";
import { publicScene, sceneImageIssues } from "./opening-scene";
import { bodyImageOptions, shownAssetIds } from "./chat-markdown";

it("지문·대사·표식·이미지와 경계 공백을 저장하고 복원한다", () => {
  const raw = '  비 내리는 밤 img:문\n@지수@ “문 닫을까?”\n\n@수현@ “조금 더 기다리자.”  ';
  const at = suggestedBoundary(raw);
  assert.equal(at, raw.indexOf("@수현@"));
  const split = openingSplit(raw, at);
  assert.equal(split.valid, true);
  const draft = emptyDraft();
  draft.cast = [{ ...emptyCastMember(), name: "수현", id: "a" }];
  Object.assign(draft.scenarios[0], split, { date: "자정", location: "서점", firstSpeakerId: "a", castIds: ["a"] });
  const checked = checkDraft(draft, { publish: false });
  assert.ok(checked.ok);
  const restored = draftFromUnknown(checked.data);
  const [s] = storedScenarios(restored.scenarios, restored.details);
  assert.equal(s.situation + s.firstMessage, raw);
  assert.deepEqual([s.firstSpeakerId, s.castIds, s.date, s.location], ["a", ["a"], "자정", "서점"]);
});

it("표·인용·코드·불분명한 경계는 자동으로 자르지 않고 두 칸의 한도를 개별 검사한다", () => {
  for (const end of ['> "인용"', '열 | "표"', '```ts\n"예시"', '~~~\n"예시"\n~~~', '`"대사"`', "마지막 지문"]) {
    assert.equal(suggestedBoundary("앞 문장\n" + end), null);
  }
  const full = "가".repeat(2000) + "나".repeat(500);
  assert.equal(openingSplit(full, 2000).valid, true);
  for (const at of [0, 1999, 2001, full.length]) {
    const result = openingSplit(full, at);
    assert.equal(result.valid, false);
    assert.equal(result.situation + result.firstMessage, full);
  }
  assert.equal(openingSplit("  대사", 2).valid, false);
  assert.equal(openingSplit("가🌙나", 2).valid, false);
});

it("첫 장면은 사용한 공개 그림만 전송하고 비공개·삭제 코드가 있어도 화자·나머지 글을 보존한다", () => {
  const draft = emptyDraft();
  const images = [
    { id: "main", code: "main", url: "/files/face.jpg", emotion: "표지" },
    { id: "a", code: "book", url: "/files/open.jpg", emotion: "책" },
    { id: "b", code: "books", url: "/files/secret.jpg", emotion: "비밀", hidden: true },
    { id: "c", code: "unused", url: "/files/never.jpg", emotion: "미사용" },
  ];
  const [s] = storedScenarios(draft.scenarios, draft.details);
  s.situation = '서점 img:book\n@지수@ “기다렸어?” img:[missing] img:books';
  s.firstMessage = 'img:[book] “응.” img:[books] ![](/files/secret.jpg) ![](https://example.org/no.png)';
  const before = structuredClone(images);
  const scene = publicScene(s, { char: "수현", user: "당신" }, [{ ...emptyCastMember(), name: "지수" }], images);
  const data = JSON.stringify(scene);
  assert.match(data, /기다렸어/);
  assert.match(data, /"speaker":"지수"/);
  assert.match(data, /응/);
  assert.doesNotMatch(data, /비밀|secret|never|missing|books|example\.org/);
  assert.equal(data.match(/open\.jpg/g)?.length, 2);
  assert.deepEqual(images, before);
  assert.deepEqual(sceneImageIssues(s.situation, images), { privateCount: 1, missing: 1, overflow: 0 });
  assert.ok(shownAssetIds(s.firstMessage, bodyImageOptions(images, [], { imagesEnabled: true, multiImage: true })).includes("b"));
  const adjacent = JSON.stringify(publicScene({ ...s, situation: "img:book책이 펼쳐졌다. img:books이후 문장", firstMessage: "안녕" },
    { char: "수현", user: "독자" }, [], images));
  assert.match(adjacent, /책이 펼쳐졌다/);
  assert.match(adjacent, /이후 문장/);
  assert.equal(adjacent.match(/open\.jpg/g)?.length, 1);
  assert.doesNotMatch(adjacent, /secret|비밀|books/);
  assert.equal(sceneImageIssues("img:book ".repeat(11), images).overflow, 1);
  assert.equal(sceneImageIssues("```\nimg:books\n```", images).privateCount, 0);
  assert.doesNotMatch(JSON.stringify(publicScene(s, { char: "이름", user: "독자" }, [], [...images, { ...images[1], hidden: true }])), /open\.jpg/);
});
