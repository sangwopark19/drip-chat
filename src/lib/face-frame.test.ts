import assert from "node:assert/strict";
import { it } from "node:test";
import { storedImages } from "@/app/(main)/character/stored-draft";
import { resolveCastSpeaker } from "./cast-format";
import { publicScene } from "./opening-scene";
import { DEFAULT_FACE, dropStaleFaces, faceRect, faceStyle, panFace, parseFace, storedFace, zoomFace, type FaceFrame } from "./face-frame";
import { changedFields, checkDraft, draftFromCharacter, emptyDraft } from "./validation/character";

/**
 * 브라우저가 faceStyle을 그리는 방식을 그대로 계산한다: 원(지름 box) 안의 object-fit: cover + object-position,
 * 그 위에 transform-origin을 중심으로 한 scale. 원에 보이는 원본 영역(왼쪽·위·한 변)을 돌려준다.
 */
function cssVisible(width: number, height: number, box: number, face: FaceFrame) {
  const style = faceStyle(face);
  const [px, py] = String(style.objectPosition).split(" ").map((v) => parseFloat(v) / 100);
  const zoom = style.transform ? parseFloat(String(style.transform).slice(6)) : 1;
  const [ox, oy] = String(style.transformOrigin ?? style.objectPosition).split(" ").map((v) => (parseFloat(v) / 100) * box);
  const s = box / Math.min(width, height);
  const offsetX = px * (box - width * s);
  const offsetY = py * (box - height * s);
  // 변환 뒤 원(0~box)에 들어오는 요소 좌표 범위의 시작점 → 원본 좌표
  return { left: (ox - ox / zoom - offsetX) / s, top: (oy - oy / zoom - offsetY) / s, side: box / zoom / s };
}

it("CSS로 그린 원 안의 영역이 편집 화면이 계산한 영역과 같다 (세로·가로·정사각형, 확대 포함)", () => {
  const sizes = [[768, 1280], [992, 1585], [1280, 768], [1000, 1000], [384, 581]];
  const faces: FaceFrame[] = [DEFAULT_FACE, { x: 0.5, y: 0.5, zoom: 1 }, { x: 0.2, y: 0.8, zoom: 1.7 }, { x: 1, y: 0, zoom: 3 }, { x: 0, y: 1, zoom: 2.25 }];
  for (const [w, h] of sizes) for (const face of faces) for (const box of [36, 40, 208]) {
    const css = cssVisible(w, h, box, face);
    const rect = faceRect(w, h, face);
    for (const key of ["left", "top", "side"] as const) assert.ok(Math.abs(css[key] - rect[key]) < 1e-6, `${w}x${h} ${JSON.stringify(face)} ${key}`);
  }
});

it("기본 위치는 세로 그림의 위 끝이라 3:5 그림에서 목이 아니라 얼굴 쪽을 보여 준다", () => {
  // 일진넷 인물 얼굴(768x1280): 눈이 위에서 17.5% 높이(224px)
  const center = faceRect(768, 1280, { x: 0.5, y: 0.5, zoom: 1 });
  const top = faceRect(768, 1280, undefined);
  const eye = 224;
  assert.ok(eye < center.top, "가운데 기준 원은 눈보다 아래에서 시작한다");
  assert.ok(eye > top.top && (eye - top.top) / top.side < 0.35, "기본 위치는 원 위쪽 3분의 1 안에 눈이 들어온다");
});

it("끌기는 그림을 따라오게 옮기고 끝에서 멈추며, 남는 쪽이 없는 방향은 가운데다", () => {
  const image = { width: 768, height: 1280 };
  const down = panFace(DEFAULT_FACE, image, 208, 0, -50);
  assert.ok(down.y > 0);
  assert.equal(panFace(DEFAULT_FACE, image, 208, 0, 50).y, 0);
  assert.equal(panFace(DEFAULT_FACE, image, 208, -500, 0).x, 0.5);
  const zoomed = panFace({ x: 0.5, y: 0.5, zoom: 2 }, image, 208, -10_000, -10_000);
  assert.deepEqual([zoomed.x, zoomed.y], [1, 1]);
  // 끈 만큼 원 안의 그림이 움직인다: 원 지름의 10%를 끌면 원본에서 보이는 한 변의 10%만큼 움직인다.
  const before = faceRect(image.width, image.height, { x: 0.5, y: 0.5, zoom: 2 });
  const after = faceRect(image.width, image.height, panFace({ x: 0.5, y: 0.5, zoom: 2 }, image, 208, 20.8, 0));
  assert.ok(Math.abs(before.left - after.left - before.side * 0.1) < 1e-6);
});

it("확대해도 보이는 영역의 가운데는 그대로다", () => {
  const image = { width: 768, height: 1280 };
  const face = { x: 0.3, y: 0.15, zoom: 1.2 };
  const before = faceRect(image.width, image.height, face);
  const zoomed = zoomFace(face, image, 2);
  const after = faceRect(image.width, image.height, zoomed);
  assert.ok(Math.abs(before.left + before.side / 2 - (after.left + after.side / 2)) < 1e-6);
  assert.ok(Math.abs(before.top + before.side / 2 - (after.top + after.side / 2)) < 1e-6);
  assert.equal(zoomFace(face, image, 99).zoom, 3);
});

it("저장값은 범위 안으로 정리하고 기본 위치와 같으면 저장하지 않는다", () => {
  assert.equal(storedFace(DEFAULT_FACE), undefined);
  assert.deepEqual(storedFace({ x: 0.123456, y: 0.5, zoom: 1.5 }), { x: 0.123, y: 0.5, zoom: 1.5 });
  assert.equal(parseFace({ x: "0.5", y: 0, zoom: 1 }), undefined);
  assert.deepEqual(parseFace({ x: 2, y: -1, zoom: 9 }), { x: 1, y: 0, zoom: 3 });
  assert.deepEqual(faceStyle(undefined), { objectPosition: "50% 0%" });
});

it("주소가 바뀐 그림의 얼굴 위치만 지운다", () => {
  const face = { x: 0.5, y: 0.3, zoom: 1.4 };
  const before = [{ id: "a", url: "/a.webp", face }, { id: "b", url: "/b.webp", face }];
  const same = [...before].reverse();
  assert.equal(dropStaleFaces(before, same), same);
  const replaced = [{ id: "a", url: "/a2.webp", face }, before[1]];
  assert.deepEqual(dropStaleFaces(before, replaced), [{ id: "a", url: "/a2.webp" }, before[1]]);
});

it("얼굴 위치는 임시 저장·등록·다시 불러오기를 거쳐도 남고, 대표 이미지 얼굴만 바꿔도 수정 등록할 수 있다", () => {
  const face = { x: 0.5, y: 0.2, zoom: 1.6 };
  const draft = {
    ...emptyDraft(),
    images: [{ id: "main", url: "/files/u/me/main.webp", emotion: "표지", face }, { id: "e1", url: "/files/u/me/e1.webp", emotion: "웃음", face }],
  };
  assert.ok(checkDraft(draft, { publish: false }).ok);
  assert.ok(!checkDraft({ ...draft, images: [{ ...draft.images[0], face: { x: 0.5, y: 0.2, zoom: 9 } }] }, { publish: false }).ok);
  const stored = storedImages(draft.images);
  assert.deepEqual(stored.map((i) => i.face), [face, face]);
  assert.deepEqual(storedImages([{ ...draft.images[0], face: DEFAULT_FACE }])[0].face, undefined);
  const reloaded = draftFromCharacter({ ...draft, images: stored, scenarios: [] });
  assert.deepEqual(reloaded.images.map((i) => i.face), [face, face]);
  const moved = { ...reloaded, images: [{ ...reloaded.images[0], face: { ...face, y: 0.4 } }, reloaded.images[1]] };
  assert.ok(changedFields(reloaded, moved).includes("image"));
});

it("인물 화자는 얼굴 그림과 함께 그 그림의 얼굴 위치를 돌려준다", () => {
  const face = { x: 0.5, y: 0.1, zoom: 2 };
  const cast = [{ id: "m1", name: "천시혁", aliases: [] }];
  const images = [{ id: "main", url: "/main.webp" }, { id: "f1", url: "/f1.webp", castId: "m1", face }];
  assert.deepEqual(resolveCastSpeaker("천시혁", cast, images), { name: "천시혁", memberId: "m1", imageUrl: "/f1.webp", imageFace: face });
  assert.deepEqual(resolveCastSpeaker("천시혁", cast, [images[0], { ...images[1], face: undefined }]), { name: "천시혁", memberId: "m1", imageUrl: "/f1.webp" });
});

it("작품 소개 첫 장면도 대표 이미지와 인물 화자의 얼굴 위치를 함께 보낸다", () => {
  const mainFace = { x: 0.5, y: 0.2, zoom: 1.4 };
  const castFace = { x: 0.3, y: 0.1, zoom: 2 };
  const scene = publicScene(
    { id: "s", title: "", situation: '@천시혁@ "야."', firstMessage: '"왔어?"', date: "", location: "", playGuide: "", replySuggestions: [] },
    { char: "도재윤", user: "당신" },
    [{ id: "m1", name: "천시혁", aliases: [], keywords: [], role: "", profile: "", relations: "", speech: "" }],
    [{ id: "main", url: "/main.webp", emotion: "", face: mainFace }, { id: "f1", url: "/f1.webp", emotion: "", castId: "m1", face: castFace }],
  );
  assert.deepEqual(scene.first, { name: "도재윤", imageUrl: "/main.webp", imageFace: mainFace });
  assert.deepEqual(scene.faces.find((f) => f.name === "천시혁")?.imageFace, castFace);
});
