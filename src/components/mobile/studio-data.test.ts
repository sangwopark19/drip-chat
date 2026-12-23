import { test } from "node:test";
import assert from "node:assert/strict";
import { emptyDraft } from "@/lib/validation/character";
import { reviewTransfer, transferPatch } from "@/lib/character-transfer";
import { patchAffinity } from "@/components/character-editor/simple-draft";
import { mobileTransfer, studioData, studioDraft, studioSteps, type Catalog } from "./studio-data";

const catalog: Catalog = {
  categories: [{ name: "일상", id: "slice" }], models: [{ name: "기본", id: "model" }],
  canUpload: false, canCreate: true, items: [],
};

test("앱 편집기는 하나의 일반 작품 설정만 전송하고 재진입할 때 같은 게임·호감도 값을 쓴다", () => {
  for (const type of ["game", "character"] as const) {
    const draft = studioDraft(catalog, type);
    if (type === "game") draft.chatSettings.game!.rules = "밤에 열쇠가 보인다";
    else draft.chatSettings = patchAffinity(draft.chatSettings, { enabled: false, initial: 21 });
    draft.isAdult = true;
    draft.isExclusive = true;
    draft.visibility = "private";
    draft.worldId = "keep-out";
    const data = studioData(draft);
    for (const field of ["isAdult", "visibility", "isExclusive", "worldId", "images", "chatSettings"]) {
      assert.equal(Object.hasOwn(data, field), false);
    }
    assert.notEqual(!!data.game, !!data.affinity);
    const next = studioDraft(catalog, type, { data, draftId: "test", rev: 1, editable: true, visibility: "link" });
    assert.equal(next.visibility, "link");
    assert.equal(next.isAdult, false);
    assert.deepEqual(studioData(next), data);
  }
});

test("웹에서 쓰는 이식 검토를 거쳐 앱에는 한 장면만 적용하고 성인 표시와 지원하지 않는 설정은 거절한다", () => {
  const draft = emptyDraft();
  const card = { name: "사진사", description: "비공개 설정", first_mes: "안녕하세요", alternate_greetings: ["비가 와요"] };
  for (const source of [{ ...card, isAdult: true }, { spec: "chara_card_v2", data: { ...card, nsfw: true } }]) {
    assert.throws(() => mobileTransfer(reviewTransfer(JSON.stringify(source), draft)), /일반 작품/);
  }
  const preview = mobileTransfer(reviewTransfer(JSON.stringify(card), draft));
  assert.equal(preview.slots, 1);
  const first = preview.rows.find(r => r.key === "scene")!;
  assert.equal(transferPatch(draft, [first], "character").scenarios?.length, 1);
  assert.throws(() => mobileTransfer(reviewTransfer("한 줄 소개: 비", draft)), /옮길 수 있는 항목/);
});

test("앱 가이드는 외부 처리와 웹에만 있는 설정을 안내하지 않는다", () => {
  for (const kind of ["transfer", "character", "game"] as const) {
    const steps = studioSteps(kind, false);
    assert.doesNotMatch(JSON.stringify(steps), /AI 초안|AI 정리|비공개로 등록|character-main-image|transfer-lorebook/);
    assert.ok(steps.length > 3);
  }
});
