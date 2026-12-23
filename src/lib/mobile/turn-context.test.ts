import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { shownAssetIds } from "@/lib/chat-markdown";
import { emptyCastMember, emptyScenario } from "@/lib/validation/character";
import { mobileCoverUrl } from "@/lib/validation/mobile-studio";
import { approvedIllustrations, approvedOpening, selectedScene } from "./reader-scene";
import { roomBodyImages } from "./room-images";
import { mobileStatus } from "./status-window";
import { mobileTurnContext } from "./turn-context";

const actor = { ...emptyCastMember(), name: "도윤", aliases: ["두리"], profile: "{{user}}의 동료" };
const scene = {
  ...emptyScenario("새벽 서점"), situation: "비가 내린다.", firstMessage: '@두리@ "반가워."',
  firstSpeakerId: actor.id, date: "", location: "창가",
};

test("웹의 화자·별명, 처리 중인 단축어, 대화방의 로어북 개수와 사용자 입력 우선순위를 함께 적용한다", () => {
  const source = {
    name: "서점", description: "소개 전용", aiSummary: "이야기 요약", systemTemplate: "simulation",
    systemPrompt: "{{char}}에는 책이 많다.", details: { height: "프로필 전용", job: "사서" }, cast: [actor],
    keywordBooks: [
      { id: "a", keywords: ["비가"], content: "비 오는 날" },
      { id: "b", keywords: ["우산"], content: "파란 우산" },
    ],
    chatSettings: { prioritizeUserKeywords: true,
      commands: [{ id: "new", name: "책장", description: "", instruction: "다음 장면으로 넘긴다." }] },
  };
  const input = { source, scene, user: "은지", text: "/책장 우산", history: [], roomLimit: 1 };
  const turn = mobileTurnContext(input);
  assert.deepEqual(turn.lorebookIds, ["b"]);
  assert.deepEqual(turn.loaded, ["도윤"]);
  assert.equal(turn.text, "우산");
  for (const value of ["은지의 동료", "이야기 요약", "서점에는 책이 많다", "사서", "파란 우산", "다음 장면"]) assert.ok(turn.work.includes(value));
  assert.doesNotMatch(turn.work, /프로필 전용|소개 전용|비 오는 날/);
  const changed = mobileTurnContext({ ...input, recorded: { id: "old", name: "책장" } });
  assert.doesNotMatch(changed.work, /다음 장면/);
  assert.throws(() => mobileTurnContext({ ...input, text: "/책장 /시간경과" }), /multiple_commands/);
  assert.throws(() => mobileTurnContext({ ...input, scene: { ...scene, firstMessage: "/files/hidden" } }), /unsafe_input/);
});

test("중복된 장면과 숨긴 이름·파일을 제외하고 승인된 화자와 그림은 파일 ID만 전달한다", () => {
  const coverId = randomUUID(), picture = randomUUID(), hidden = randomUUID();
  const cast = [actor, { ...emptyCastMember(), name: "숨긴 이름", hideOnProfile: true }];
  const images = [
    { id: "cover", url: mobileCoverUrl(coverId), code: "cover", emotion: "표지" },
    { id: "pic", url: mobileCoverUrl(picture), castId: actor.id, code: "책", emotion: "책 한 권" },
    { id: "h", url: mobileCoverUrl(hidden), code: "secret", emotion: "숨김", hidden: true },
    { id: "e", url: "https://external.invalid", code: "external", emotion: "외부" },
    { id: "p", url: mobileCoverUrl(randomUUID()), castId: cast[1].id, code: "private", emotion: "비공개" },
  ];
  assert.equal(selectedScene([scene, scene], scene.id), undefined);
  assert.equal(approvedOpening(scene, "서점", "나", cast)?.firstMessage, '@도윤@ "반가워."');
  const visible = approvedIllustrations(images, cast);
  assert.equal(visible.coverId, coverId);
  assert.deepEqual(visible.assets, [{ code: "책", emotion: "책 한 권", coverId: picture }]);
  assert.equal(visible.speakers?.[0].coverId, picture);
  assert.doesNotMatch(JSON.stringify(visible), /secret|external|private|숨긴 이름|files|http/);
  assert.ok(!JSON.stringify(visible).includes(hidden));
  const permissions = roomBodyImages(visible.assets);
  assert.deepEqual(shownAssetIds("img:책", permissions), [picture]);
  assert.deepEqual(shownAssetIds("img:secret ![](https://external.invalid)", permissions), []);
});

test("일반 상태창은 선택 장면의 초기값과 허용한 글만 돌려주며 지시·버튼·HTML은 내보내지 않는다", () => {
  const statusWindow = { enabled: true, fields: [
    { id: "private", label: "장소", source: "location" as const, hint: "제작자 규칙" },
  ] };
  const status = mobileStatus({ statusWindow }, [
    { id: "1", role: "assistant", text: '<hud 장소="서점"/>' },
    { id: "2", role: "assistant", text: '<hud 장소="/files/secret"/>' },
    { id: "3", role: "user", text: '<hud 장소="새 장소"/>' },
  ], undefined, scene);
  assert.deepEqual(status?.values, { field0: "서점" });
  assert.equal(status?.display.fields[0].initial, "창가");
  assert.doesNotMatch(JSON.stringify(status), /private|규칙|files|새 장소/);
  for (const patch of [{ template: "<div>문서</div>" }, { buttons: [{ id: "b", commands: ["go"] }] }]) {
    assert.equal(mobileStatus({ statusWindow: { ...statusWindow, ...patch } }, []), undefined);
  }
});
