import assert from "node:assert/strict";
import { it } from "node:test";
import { openingReplies, publicScene } from "./opening-scene";

it("첫 장면은 지정한 첫 화자와 명시한 각 화자를 구분하고, 공개 얼굴과 본문만 내보낸다", () => {
  const scene = publicScene(
    {
      id: "a", title: "{{char}}의 방", situation: '입구.\n@선배@ "왔어?"\n@지수@ "어서 와."',
      firstMessage: '"여기야."\n@서하@ "반가워!"', date: "", location: "", playGuide: "하나\n둘",
      firstSpeakerId: "b", replySuggestions: ["비밀 추천"],
    },
    { char: "서하", user: "지수" },
    [
      { id: "b", name: "지수", aliases: [], keywords: [], role: "", profile: "비밀 설정", relations: "", speech: "", imageId: "locked" },
      { id: "c", name: "재현", aliases: ["선배", "비밀 별명"], keywords: [], role: "", profile: "", relations: "", speech: "" },
    ],
    [
      { id: "main", url: "/main", emotion: "" },
      { id: "locked", url: "/secret", hidden: true, emotion: "" },
      { id: "visible", url: "/public", castId: "c", emotion: "" },
    ],
  );
  assert.deepEqual(scene.situation.map((p) => p.type === "dialogue" ? p.speaker : p.type), ["narration", "재현", "지수"]);
  assert.equal(scene.first.name, "지수");
  assert.equal(scene.faces.find((face) => face.name === "지수")?.player, undefined);
  assert.equal(scene.first.imageUrl, undefined);
  assert.deepEqual(scene.opening.map((p) => p.type === "dialogue" && p.speaker), [undefined, "서하"]);
  assert.equal(scene.faces.find((f) => f.name === "재현")?.imageUrl, "/public");
  assert.equal(scene.faces.find((f) => f.name === "서하")?.imageUrl, "/main");
  assert.equal(scene.playGuide, "하나\n둘");
  assert.doesNotMatch(JSON.stringify(scene), /비밀|secret|locked|선배|@/);
});

it("추천 답장은 빈 칸과 긴 글을 걸러도 저장된 번호를 지킨다", () => {
  const scenario = { replySuggestions: ["  ", "{{char}}를 본다.", "가".repeat(11), "나도."] };
  assert.deepEqual(openingReplies(scenario, { user: "당신", char: "서하" }, [], 10), [{ index: 1, text: "서하를 본다." }, { index: 3, text: "나도." }]);
});
