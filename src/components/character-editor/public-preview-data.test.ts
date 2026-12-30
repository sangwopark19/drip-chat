import assert from "node:assert/strict";
import { it } from "node:test";
import { storedScenarios } from "@/app/(main)/character/stored-draft";
import { cardBlurb } from "@/lib/character-intro";
import { firstParagraph } from "@/lib/chat-story";
import { publicScene } from "@/lib/opening-scene";
import { emptyCastMember, emptyDraft, emptyScenario } from "@/lib/validation/character";
import { coverChoices, publicPreviewData } from "./public-preview-data";

it("초안이 비었거나 새 시작 설정에 아무것도 쓰지 않아도 미리보기에서 각 자리를 확인한다", () => {
  const d = emptyDraft();
  d.scenarios.push(emptyScenario());
  const preview = publicPreviewData(d, "독자");
  assert.equal(preview.card.name, "미입력");
  assert.equal(preview.card.description, "미입력");
  assert.equal(preview.card.imageUrl, null);
  assert.equal(preview.scenes.length, 2);
  assert.equal(preview.scenes[1].title, "미입력");
  assert.equal(firstParagraph(preview.scenes[1].scene.situation).text, "미입력");
  assert.deepEqual(preview.scenes[1].replies, []);
  assert.equal(d.scenarios[1].situation, "");
});

it("미리보기는 공개 카드와 상세의 규칙을 그대로 쓰고 잠긴 자료·설정을 내보내지 않는다", () => {
  const d = emptyDraft();
  d.name = "서하";
  d.tagline = "한 줄 소개";
  d.description = "“어서 와, 오늘은 늦었네.”";
  d.aiSummary = "비밀 요약";
  d.systemPrompt = "비밀 프롬프트";
  d.images = [
    { id: "face", emotion: "표지", url: "/files/face.png", code: "face" },
    { id: "hidden", emotion: "비밀 감정", url: "/files/hidden.png", code: "locked", hidden: true },
  ];
  d.coverImage = "/files/cover.png";
  d.cast = [{ ...emptyCastMember(), id: "a", name: "서윤", role: "{{user}}의 친구", imageId: "hidden", profile: "비밀 인물" }];
  d.scenarios[0] = {
    ...d.scenarios[0], firstMessage: '"어디에서 만날까?"', situation: '문이 열린다. @서윤@ "안녕."',
    playGuide: "{{user}}의 책을 골라 주세요.", firstSpeakerId: "a", replySuggestions: ["", "{{char}}에게 손을 든다. /files/hidden.png"],
  };
  const before = structuredClone(d);
  const preview = publicPreviewData(d, "민준");
  assert.deepEqual(d, before);
  assert.equal(preview.card.imageUrl, "/files/cover.png");
  assert.equal(preview.galleryImages[0].url, preview.card.imageUrl);
  assert.equal(cardBlurb(preview.card), "한 줄 소개");
  assert.equal(preview.quote, "어서 와, 오늘은 늦었네.");
  assert.equal(preview.cast[0].role, "당신의 친구");
  assert.equal(preview.scenes[0].scene.first.name, "서윤");
  assert.equal(preview.scenes[0].scene.first.imageUrl, undefined);
  assert.deepEqual(preview.scenes[0].scene, publicScene(storedScenarios(d.scenarios, d.details)[0], { char: d.name, user: "민준" }, d.cast, d.images));
  // 추천 답장은 상세의 첫 장면에 보인다. 빈 칸은 저장할 때 빠진다.
  assert.equal(preview.scenes[0].replies.length, 1);
  assert.match(preview.scenes[0].replies[0].text, /^서하에게 손을 든다/);
  assert.doesNotMatch(JSON.stringify(preview), /비밀|hidden\.png|locked/);
  d.coverImage = d.images[1].url;
  d.description = "공개 소개";
  d.tagline = "";
  const fallback = publicPreviewData(d, "민준");
  assert.equal(fallback.card.imageUrl, d.images[0].url);
  assert.equal(cardBlurb(fallback.card), d.description);
  assert.equal(fallback.quote, "어디에서 만날까?");
});

it("표지 선택은 대표와 공개된 각 그림만 한 번씩 허용하고 잠금·숨긴 배역의 중복 URL을 거른다", () => {
  const draft = emptyDraft();
  draft.images = ["face", "scene", "scene", "secret", "secret", "cast", "cast"].map((name, index) => ({
    id: String(index), code: String(index), url: "/files/" + name + ".png", emotion: name, hidden: index === 3,
  }));
  draft.cast = [{ ...emptyCastMember(), id: "a", name: "비공개", imageId: "5", hideOnProfile: true }];
  const before = structuredClone(draft);
  assert.deepEqual(coverChoices(draft).map(i => i.id), ["0", "1"]);
  assert.deepEqual(draft, before);
});

it("별도 업로드한 썸네일과 대표 이미지를 구분하고 표지를 바꿔도 에셋 순서와 얼굴은 유지한다", () => {
  const draft = emptyDraft();
  draft.coverImage = "/files/poster.webp";
  draft.images = ["face", "scene"].map(id => ({ id, url: "/files/" + id + ".webp", code: id, emotion: id }));
  const images = structuredClone(draft.images);
  assert.deepEqual(coverChoices(draft).map(i => i.url), [draft.coverImage, ...images.map(i => i.url)]);
  draft.coverImage = images[1].url;
  assert.equal(publicPreviewData(draft, "서진").galleryImages[0].url, images[1].url);
  assert.deepEqual(coverChoices(draft).map(i => i.url), images.map(i => i.url));
  assert.deepEqual(draft.images, images);
});
