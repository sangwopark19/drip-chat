import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { CharacterImage } from "@/db/schema";
import {
  ALL_ASSETS,
  assignSelected,
  castFaceImage,
  faceOwnerLabel,
  filterAssets,
  imagesForMember,
  MAIN_CAST_ID,
  ownImages,
  ownerCounts,
  pruneImageCast,
  UNCLASSIFIED,
} from "@/lib/cast-assets";
import { emotionFace, findEmotionImage } from "@/lib/chat-format";
import { emotionLabels } from "@/lib/ai/prompt";
import { pickReferenceImage } from "@/lib/chat/scene-image";

const img = (id: string, emotion: string, extra: Partial<CharacterImage> = {}): CharacterImage => ({ id, url: `/files/${id}.webp`, emotion, ...extra });

const images = [
  img("cover", "표지", { code: "cover" }),
  img("me-smile", "웃음", { code: "me_smile", castId: MAIN_CAST_ID }),
  img("mj-smile", "웃음", { code: "mj_smile", castId: "mj" }),
  img("mj-angry", "화남", { code: "mj_angry", castId: "mj" }),
  img("sy-face", "기본", { code: "sy", castId: "sy" }),
  img("bg", "교실", { code: "classroom" }),
];
const cast = [
  { id: "mj", name: "민재" },
  { id: "sy", name: "서윤" },
];
const ids = (list: { image: CharacterImage }[]) => list.map((e) => e.image.id);

describe("캐릭터 본인 이미지", () => {
  it("인물에 분류한 이미지를 빼고, 분류가 없으면 같은 배열이다", () => {
    assert.deepEqual(
      ownImages(images).map((i) => i.id),
      ["cover", "me-smile", "bg"],
    );
    const plain = [img("a", "표지"), img("b", "웃음")];
    assert.equal(ownImages(plain), plain);
  });

  it("본인 감정 얼굴·프롬프트 감정 목록·장면 참조가 다른 인물 이미지를 고르지 않는다", () => {
    const [first, ...rest] = images;
    // 같은 라벨(웃음)이 민재 이미지에 먼저 있어도 본인 얼굴은 본인 이미지다.
    const reordered = [first, rest[1], ...rest.filter((_, i) => i !== 1)];
    assert.equal(reordered[1].id, "mj-smile");
    assert.equal(emotionFace(ownImages(reordered), "웃음")?.id, "me-smile");
    assert.equal(findEmotionImage(ownImages(reordered), "화남"), undefined);
    assert.deepEqual(emotionLabels(images), ["웃음", "교실"]);
    assert.equal(pickReferenceImage(images, "기본")?.id, "me-smile");
  });
});

describe("화자 얼굴", () => {
  it("카드에 고른 얼굴 → 그 인물로 분류한 첫 이미지 → 없음", () => {
    assert.equal(castFaceImage({ id: "mj", imageId: "mj-angry" }, images)?.id, "mj-angry");
    assert.equal(castFaceImage({ id: "mj" }, images)?.id, "mj-smile");
    // 고른 얼굴이 이 방에서 볼 수 없으면(잠긴 비공개 에셋) 분류한 다른 이미지를 쓴다.
    assert.equal(castFaceImage({ id: "mj", imageId: "locked" }, images)?.id, "mj-smile");
    assert.equal(castFaceImage({ id: "kai" }, images), undefined);
    assert.equal(castFaceImage({ id: "mj" }, images.filter((i) => i.castId !== "mj")), undefined);
  });
});

describe("에셋 탭 거르기·검색", () => {
  const filter = (owner: string, query = "") => ids(filterAssets(images, { owner, query, cast, mainName: "하준" }));

  it("전체·본인·인물·미분류로 거른다 (대표 이미지는 늘 본인)", () => {
    assert.deepEqual(filter(ALL_ASSETS), images.map((i) => i.id));
    assert.deepEqual(filter(MAIN_CAST_ID), ["cover", "me-smile"]);
    assert.deepEqual(filter("mj"), ["mj-smile", "mj-angry"]);
    assert.deepEqual(filter(UNCLASSIFIED), ["bg"]);
    // 명단에 없는 인물을 가리키는 에셋은 미분류로 본다.
    assert.deepEqual(ids(filterAssets([img("c", "표지"), img("x", "웃음", { castId: "gone" })], { owner: UNCLASSIFIED, query: "", cast, mainName: "하준" })), ["x"]);
  });

  it("감정 라벨·이미지 코드·인물 이름으로 찾는다 (대소문자·띄어쓰기 무시, 거르기와 함께)", () => {
    assert.deepEqual(filter(ALL_ASSETS, "웃음"), ["me-smile", "mj-smile"]);
    assert.deepEqual(filter(ALL_ASSETS, "MJ_"), ["mj-smile", "mj-angry"]);
    assert.deepEqual(filter(ALL_ASSETS, "민 재"), ["mj-smile", "mj-angry"]);
    assert.deepEqual(filter(ALL_ASSETS, "하준"), ["cover", "me-smile"]);
    assert.deepEqual(filter("mj", "화"), ["mj-angry"]);
    assert.deepEqual(filter(ALL_ASSETS, "없는말"), []);
    // 결과는 원래 번호를 지킨다 (번호로 에셋을 고치므로).
    assert.deepEqual(filterAssets(images, { owner: "sy", query: "", cast, mainName: "하준" })[0].index, 4);
  });

  it("칩마다 에셋 수", () => {
    assert.deepEqual(ownerCounts(images, cast), { [ALL_ASSETS]: 6, [MAIN_CAST_ID]: 2, [UNCLASSIFIED]: 1, mj: 2, sy: 1 });
  });
});

describe("인물 지정·정리", () => {
  it("고른 에셋을 한 사람에게 지정하고 대표 이미지는 건너뛴다", () => {
    const picked = new Set(["cover", "bg", "mj-smile"]);
    const result = assignSelected(images, picked, "sy");
    assert.deepEqual(result.images.map((i) => i.castId), [undefined, MAIN_CAST_ID, "sy", "mj", "sy", "sy"]);
    assert.equal(result.changed, 2);
    assert.equal(result.skippedCover, true);
    // 미분류로 되돌리면 키를 지운다.
    const cleared = assignSelected(result.images, new Set(["bg"]), undefined);
    assert.equal("castId" in cleared.images[5], false);
    assert.equal(cleared.changed, 1);
    // 이미 그 사람이면 바꾸지 않는다.
    assert.equal(assignSelected(images, new Set(["mj-angry"]), "mj").changed, 0);
  });

  it("지워진 인물을 가리키는 분류만 뺀다", () => {
    const pruned = pruneImageCast(images, new Set(["sy"]));
    assert.deepEqual(pruned.map((i) => i.castId), [undefined, MAIN_CAST_ID, undefined, undefined, "sy", undefined]);
    assert.equal(pruneImageCast(images, new Set(["mj", "sy"])), images);
  });

  it("얼굴 고르기는 그 인물 이미지 → 미분류 → 나머지 순이다", () => {
    assert.deepEqual(
      imagesForMember(images, "sy").map((i) => i.id),
      ["sy-face", "bg", "cover", "me-smile", "mj-smile", "mj-angry"],
    );
  });
});

describe("얼굴 이미지 고르기의 주인 이름표 (faceOwnerLabel)", () => {
  const cast = [
    { id: "mj", name: "민재" },
    { id: "sy", name: " " },
  ];

  it("대표·이 인물·다른 인물·캐릭터 본인·미분류를 구분한다", () => {
    assert.equal(faceOwnerLabel({ castId: "mj" }, 0, "mj", cast, "한별"), "대표");
    assert.equal(faceOwnerLabel({ castId: "mj" }, 2, "mj", cast, "한별"), "이 인물");
    assert.equal(faceOwnerLabel({ castId: "mj" }, 2, "sy", cast, "한별"), "민재");
    assert.equal(faceOwnerLabel({ castId: MAIN_CAST_ID }, 3, "mj", cast, "한별"), "한별");
    assert.equal(faceOwnerLabel({}, 3, "mj", cast, "한별"), undefined);
  });

  it("이름 없는 인물은 명단 번호로, 지워진 인물을 가리키면 이름표를 붙이지 않는다", () => {
    assert.equal(faceOwnerLabel({ castId: "sy" }, 1, "mj", cast, "한별"), "인물 2");
    assert.equal(faceOwnerLabel({ castId: "gone" }, 1, "mj", cast, "한별"), undefined);
  });
});
