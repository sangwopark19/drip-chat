import assert from "node:assert/strict";
import { it } from "node:test";
import { canCropUpload, CENTER, cropRect, currentCrops, pan } from "./image-crop";
import { checkDraft, draftFromCharacter, emptyDraft } from "./validation/character";

it("5:8 세로 그림의 위·아래와 90도 회전한 가로 그림에서 빈 영역이 생기지 않는다", () => {
  const rect = cropRect(2500, 4000, CENTER);
  assert.equal(rect.dx, 0);
  assert.equal(Math.round(rect.top), 333);
  assert.equal(pan(CENTER, rect, 0, 1).y, 0);
  assert.equal(pan(CENTER, rect, 0, -1).y, 1);
  for (const turn of [0, 1, 2, 3]) for (const zoom of [1, 2, 4]) {
    const r = cropRect(2500, 4000, { ...CENTER, turn, zoom });
    assert.ok(r.top + 4 * r.unit <= r.h && r.left + 3 * r.unit <= r.w);
    assert.equal(r.w, turn % 2 ? 4000 : 2500);
  }
});

it("저장 뒤 원본으로 다시 조정하고 교체된 그림이나 비공개 그림의 조정값은 받지 않는다", () => {
  const main = { ...CENTER, source: "/files/u/me/original.webp", url: "/files/u/me/crop.webp" };
  const draft = { ...emptyDraft(), images: [{ id: "face", emotion: "기본", url: main.url }], imageCrops: { main } };
  assert.ok(checkDraft(draft, { publish: false }).ok);
  assert.deepEqual(draftFromCharacter({ ...draft, scenarios: [] }).imageCrops, { main });
  const replaced = { ...draft, images: [{ ...draft.images[0], url: "/files/replaced" }] };
  assert.equal(currentCrops(replaced), undefined);
  const images = [...replaced.images, ...draft.images];
  const lowered = currentCrops({ ...draft, images });
  assert.deepEqual(lowered, { assets: [main] });
  assert.deepEqual(currentCrops({ ...draft, imageCrops: lowered }), { main });
  assert.ok(!canCropUpload("/seed/art.webp"));
  assert.ok(!canCropUpload("https://media.example/gen/me/file.webp"));
  assert.ok(canCropUpload("https://media.example/storage/v1/object/public/uploads/u/me/file.webp"));
  assert.ok(!checkDraft(replaced, { publish: false }).ok);
  assert.ok(!checkDraft({ ...draft, images: [...draft.images, { id: "locked", url: main.source, hidden: true, emotion: "비밀" }] }, { publish: false }).ok);
});
