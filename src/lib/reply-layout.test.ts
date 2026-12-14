import assert from "node:assert/strict";
import { it } from "node:test";
import { storedChatSettings } from "@/app/(main)/character/stored-draft";
import { applyShortcut } from "./ai/prompt";
import { creatorCommands, publicCommands } from "./chat-commands";
import { NO_BODY_IMAGES } from "./chat-markdown";
import { appendLayout, documentParts, layoutIndex, selectedLayout, selectLayout } from "./reply-layout";
import { emptyDraft, checkDraft } from "./validation/character";

it("단축어의 출력 형식은 선택한 턴에만 적용하고 기존 단축어와 공개 목록에는 지시를 추가하지 않는다", () => {
  const d = emptyDraft();
  const legacy = { id: "old", name: "예전", description: "", instruction: "비밀" };
  d.chatSettings.commands = [legacy, { ...legacy, id: "new", name: "게시물", format: "board" }];
  const checked = checkDraft(d, { publish: false });
  assert.ok(checked.ok);
  const commands = creatorCommands(storedChatSettings(checked.data.chatSettings));
  assert.deepEqual(commands, d.chatSettings.commands);
  assert.ok(!JSON.stringify(publicCommands(commands)).includes("비밀"));
  assert.equal(applyShortcut([{ role: "user", content: "/예전" }], commands).format, undefined);
  const turn = { role: "user" as const, content: "/게시물", command: { id: "new", name: "게시물" } };
  const changed = [{ ...commands[1], name: "새이름" }];
  assert.equal(applyShortcut([turn], changed, { recorded: true }).format, "board");
  assert.match(applyShortcut([turn], changed, { recorded: true }).instruction!, /댓글/);
  assert.equal(applyShortcut([turn], [], { recorded: true }).format, undefined);
  assert.equal(applyShortcut([turn, { role: "assistant", content: "글" }, { role: "user", content: "안녕" }], commands).format, undefined);
});

it("게시글 안의 표·인용·코드·댓글을 유지하고 형식 오류와 중단은 문서로 읽는다", () => {
  const body = "# 소식\n> 말\n\n| 가 | 나 |\n|---|---|\n|1|2|\n```\n## 댓글\n```\n## 댓글\n다정: “나도 봤어”";
  const doc = documentParts({ format: "board" }, body, NO_BODY_IMAGES);
  assert.equal(doc.format, "board");
  assert.deepEqual(doc.post.map((x) => x.type), ["quote", "table", "code"]);
  assert.match(JSON.stringify(doc.comments), /“나도 봤어”/);
  assert.doesNotMatch(JSON.stringify(doc), /dialogue/);
  const diary = documentParts({ format: "document" }, "## 기록\n- 메모\n- “인용”", NO_BODY_IMAGES);
  assert.equal(diary.format, "document");
  assert.deepEqual(diary.blocks.map(b => b.type), ["heading", "list"]);
  assert.equal(documentParts({ format: "board", incomplete: true }, body, NO_BODY_IMAGES).format, "document");
  assert.equal(documentParts({ format: "messenger" }, body, NO_BODY_IMAGES).format, "document");
  assert.equal(documentParts({ format: "messenger" }, "다정: 안녕\n지수: “반가워”", NO_BODY_IMAGES).format, "messenger");
});

it("같은 본문의 후보·기존 후보·분기 복사에 서로 다른 양식을 유지한다", () => {
  const layouts = appendLayout(undefined, 1, { format: "messenger" });
  const copy = structuredClone(layouts);
  const previous = selectLayout(layouts, 2, 0);
  assert.equal(layoutIndex(previous, ["같음", "같음"], "같음"), 0);
  assert.equal(selectedLayout(previous).format, "chat");
  assert.equal(selectedLayout(copy).format, "messenger");
  assert.equal(selectedLayout(undefined).format, "chat");
});
