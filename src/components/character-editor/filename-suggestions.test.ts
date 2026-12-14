import assert from "node:assert/strict";
import { it } from "node:test";
import { emptyDraft } from "@/lib/validation/character";
import { applySuggestions, availableUploads, initialSuggestions, reviewSuggestions, suggestEmotion } from "./filename-suggestions";
import { appendImages, moveImage, promoteToMain, replaceImageUrl } from "./main-image";
import { publicPreviewData } from "./public-preview-data";

it("흔한 번호·확장자만 정리하고 카메라·무작위 이름은 건너뛴다", () => {
  for (const name of ["비 오는 골목에서 재회.png", "003_비 오는 골목에서 재회 (2).webp", "비 오는 골목에서 재회_03.JPG"]) {
    assert.equal(suggestEmotion(name), "비 오는 골목에서 재회");
  }
  assert.equal(suggestEmotion("2026 겨울.webp"), "2026 겨울");
  assert.equal(suggestEmotion("밤_11시-역_앞.jpg"), "밤_11시-역_앞");
  for (const name of ["IMG_1198.PNG", "DSC_2321.jpg", "KakaoTalk_20261214.jpg", "4823197.jpg", "0f8fad5b-d9cb-469f-a165-70867728950e.png", "a23KvTmiT47.jpg"]) {
    assert.equal(suggestEmotion(name), "");
  }
});

const images = ["대표", "직접 적은 값", "", "", "", ""].map((emotion, i) => ({
  id: String(i), url: "/files/" + i + ".png", code: "code" + i, hidden: i === 3, castId: "m", emotion,
}));
const long = "가".repeat(21);
const uploads = ["얼굴", "덮기", "웃음", "웃음_01", "{{user}}", long].map((name, i) => ({ id: images[i].id, url: images[i].url, filename: name + ".png" }));

it("20자 초과·중복·이름 자리·기존 라벨은 확인 전 적용하지 않으며 비공개 표시는 유지된다", () => {
  const rows = initialSuggestions(images, uploads);
  assert.equal(rows.length, 4);
  assert.equal(rows[3].value, long);
  assert.ok(reviewSuggestions(images, rows).every(row => row.problem));
  assert.deepEqual(applySuggestions(images, rows), images);
  rows[0].selected = false;
  rows[2].value = "직접 적은 값";
  rows[3].value = "가".repeat(20);
  const result = applySuggestions(images, rows);
  assert.deepEqual(result.map(i => i.emotion), ["대표", "직접 적은 값", "", "웃음", "", rows[3].value]);
  assert.deepEqual(result[3], { ...images[3], emotion: "웃음" });
  assert.doesNotMatch(JSON.stringify(publicPreviewData({ ...emptyDraft(), images: result }, "독자")), /웃음|3\.png|filename/);
});

it("실패 후 재시도·중복 주소·재정렬·교체·대표 변경·입력 사이에도 승인한 빈칸만 채운다", () => {
  const retry = { id: "retry", url: "/files/retry.png", filename: "재시도.png" };
  const added = appendImages(images, [{ id: retry.id, url: retry.url, emotion: "" }, { id: "skip", url: images[3].url, emotion: "" }]);
  assert.equal(added.added, 1);
  const candidates = initialSuggestions(added.images, [...uploads.slice(0, 3), retry, { ...uploads[3], id: "skip" }]);
  assert.deepEqual(candidates.map(row => row.id), ["2", "retry"]);
  const reordered = moveImage(added.images, 2, 6);
  assert.equal(applySuggestions(reordered, candidates)[6].emotion, "웃음");
  assert.equal(applySuggestions(reordered, candidates)[5].emotion, "재시도");
  const changed = promoteToMain(replaceImageUrl(reordered, 6, "/files/new.png"), 5);
  assert.deepEqual(availableUploads(changed, candidates), []);
  assert.deepEqual(applySuggestions(changed, candidates), changed);
  const typed = reordered.map(i => ({ ...i, emotion: "먼저 입력" }));
  assert.deepEqual(applySuggestions(typed, candidates), typed);
});
