import assert from "node:assert/strict";
import { it } from "node:test";
import { storedChatSettings } from "@/app/(main)/character/stored-draft";
import { applyShortcut } from "./ai/prompt";
import { creatorCommands, publicCommands } from "./chat-commands";
import { bodyChars } from "./chat-format";
import { bodyImageOptions, NO_BODY_IMAGES } from "./chat-markdown";
import { compileCommand } from "./command-template";
import { appendLayout, commandLayout, displayedReplyAssets, documentParts, documentText, selectedLayout, selectLayout } from "./reply-layout";
import { checkDraft, draftFromCharacter, emptyDraft, publishRequirements } from "./validation/character";

const repeat = '<div data-repeat><b>{{이름}}</b> {{내용}}</div>';
const template = '<div style="padding:8px;background:#fafafa;position:fixed"><strong>{{제목}}</strong>{{본문}}' +
  '<details><summary>댓글</summary>' + repeat + '</details></div><script>비밀</script>';
const command = { id: "post", name: "게시물", instruction: "작성해", description: "", format: "custom" as const, template };
const layout = commandLayout(command);
const sample = '# 첫눈\n동네 소식\n## 댓글\n서하: “여기야”\n윤: /반응 <script>글자</script>';

it("쓰기·읽기·재생성에서 HTML과 비공개 지시를 분리한다", () => {
  const draft = { ...emptyDraft(), chatSettings: { commands: [command] } };
  const saved = checkDraft(draft, { publish: false });
  assert.ok(saved.ok);
  const chatSettings = storedChatSettings(saved.data.chatSettings);
  assert.equal(draftFromCharacter({ ...draft, chatSettings, scenarios: [] }).chatSettings.commands?.[0].template, template);
  assert.deepEqual(publicCommands(creatorCommands(chatSettings)), [{ id: "post", name: "게시물", description: "" }]);
  const turn = { role: "user" as const, content: "/게시물", command: { id: "post", name: "게시물" } };
  const result = applyShortcut([turn], [command], { recorded: true });
  assert.equal(result.format, "custom");
  assert.match(result.instruction!, /## 댓글/);
  assert.doesNotMatch(result.instruction!, /padding|data-repeat/);
  assert.doesNotMatch(JSON.stringify(result.template), /script|fixed|비밀|작성해/);
  assert.equal(result.template?.repeat, true);
  const old = appendLayout(undefined, 0, layout);
  const next = appendLayout(old, 1, commandLayout({ ...command, template: "{{본문}}" }));
  assert.equal(selectedLayout(next).template?.repeat, false);
  assert.deepEqual(selectedLayout(structuredClone(selectLayout(next, 2, 0))), layout);
  assert.equal(applyShortcut([turn], [], { recorded: true }).format, undefined);
});

it("게시물·댓글, SNS, 메신저, 일기를 본문 손실 없이 나누고 장식 글자는 차감에서 뺀다", () => {
  const parts = documentParts(layout, sample, NO_BODY_IMAGES);
  assert.equal(parts.format, "custom");
  assert.equal(parts.rows.length, 2);
  assert.equal(parts.title, "첫눈");
  assert.match(JSON.stringify(parts.rows[1].blocks), /<script>글자/);
  assert.doesNotMatch(JSON.stringify(parts.template), /글자|script/);
  const text = documentText(layout, sample, NO_BODY_IMAGES);
  assert.doesNotMatch(text, /댓글|padding/);
  assert.match(text, /서하[\s\S]*윤/);
  assert.equal(bodyChars(sample, NO_BODY_IMAGES, { layout }), [...text].length);
  for (const [html, body] of [
    [repeat, "나: 안녕\n너: 반가워"], ["{{제목}}{{본문}}", "# 일기\n내용"], ["{{본문}}" + repeat, "글\n## 댓글\n나: 댓글"],
    ["<details><summary>펼치기</summary>{{본문}}</details>", "고친 본문"],
  ]) assert.equal(documentParts(commandLayout({ ...command, template: html }), body, NO_BODY_IMAGES).format, "custom");
});

it("중단·양식 오류·반복 한도 초과는 원문 문서로 보존한다. 제목·이름·감정은 해금하지 않는다", () => {
  const images = bodyImageOptions(["제목", "본문", "댓글"].map(code => ({
    hidden: true, id: code, code, emotion: code, url: "/files/" + code + ".webp",
  })), [], { imagesEnabled: true, multiImage: false });
  for (const mode of [commandLayout({ format: "custom", template: repeat }), commandLayout({ format: "messenger" })]) {
    assert.deepEqual([...displayedReplyAssets(mode, "윤: 메시지\nimg:본문", images)], ["본문"]);
  }
  const body = "# img:[제목]\nimg:[본문]\n## 댓글\n윤: img:[댓글]";
  assert.deepEqual([...displayedReplyAssets(layout, body, images, "face")], ["본문"]);
  assert.deepEqual([...displayedReplyAssets({ ...layout, incomplete: true }, body, images, "face")], ["제목"]);
  for (const input of [sample + "\n빠진 이름", sample + "\n가: 내용".repeat(51), "본문만 남음"]) {
    assert.equal(documentParts(layout, input, images).format, "document");
    assert.equal(documentText(layout, input, images), documentText({ format: "document" }, input, images));
  }
});

it("반복 구조·자리·글자 한도는 등록 전 검사하고 쓰다 만 원문은 임시 저장한다", () => {
  for (const html of [repeat + repeat, "{{제목}}", "{{이름}}{{내용}}", "{{본문}}{{본문}}", "{{잘못된자리}}", '<div data-repeat>{{내용}}</div>']) {
    assert.ok(compileCommand(html).error);
    const input = { ...emptyDraft(), chatSettings: { commands: [{ ...command, template: html }] } };
    assert.ok(checkDraft(input, { publish: false }).ok);
    assert.ok(publishRequirements(input).some(p => p.tab === "other" && p.index === 0));
  }
  assert.ok(!checkDraft({ ...emptyDraft(), chatSettings: { commands: [{ ...command, template: "가".repeat(6001) }] } }, { publish: false }).ok);
});
