import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { CreatorCommand } from "@/db/schema";
import {
  applyShortcut,
  buildTurnContext,
  withFormatReminder,
  type ContextPlacement,
  type PromptTurn,
} from "@/lib/ai/prompt";
import type { CommandTurn } from "@/lib/chat-commands";
import { withoutShortcut } from "@/lib/chat-format";

/*
 * 제작자 단축어가 모델 입력의 어디에 들어가는지 (lib/chat-commands.ts · applyShortcut).
 * buildChatContext·채팅 테스트와 같은 순서(applyShortcut → buildTurnContext → withFormatReminder)로 만든다.
 */

const PRIORITY = "캐릭터 설정·시작 상황·로어북과 어긋나는 부분은 설정을 따른다.";
const names = { user: "민준", char: "서하" };
const COMMANDS: CreatorCommand[] = [
  { id: "c1", name: "챕터2", description: "2장으로", instruction: "2장 '폭풍 전야'로 장면을 넘긴다. {{char}}는 항구 창고에서 {{user}}를 기다린다." },
  { id: "c2", name: "상태창", description: "상태창", instruction: "본문 끝에 {{char}}의 호감도 상태창을 붙인다." },
];
const before: CommandTurn[] = [
  { role: "user", content: "안녕" },
  { role: "assistant", content: '<status date="3월 2일" location="카페" emotion="기본"/>\n"왔어?"' },
];

function ask(history: CommandTurn[], commands: readonly CreatorCommand[] = COMMANDS, placement: ContextPlacement = "user") {
  const { turns, instruction } = applyShortcut(history, commands);
  const context = buildTurnContext({ keywordBooks: [], names, history: turns, turnInstruction: instruction });
  return { turns, instruction, messages: withFormatReminder(turns, [], { context, placement }) };
}

describe("제작자 단축어 프롬프트", () => {
  it("지시는 기본 단축어와 같은 특별 지시 자리에 같은 우선순위 문구로 붙고 이름을 채운다", () => {
    const { messages, instruction } = ask([...before, { role: "user", content: "/챕터2 *문을 민다*" }]);
    assert.equal(instruction, `${COMMANDS[0].instruction} ${PRIORITY}`);
    const last = messages.at(-1)!;
    assert.equal(last.role, "user");
    assert.ok(
      last.content.startsWith(
        "*문을 민다*\n\n<context>\n# 이번 답변 특별 지시 (사용자 요청)\n- 2장 '폭풍 전야'로 장면을 넘긴다. 서하는 항구 창고에서 민준을 기다린다. " + PRIORITY + "\n</context>",
      ),
      last.content,
    );
    assert.ok(!messages.some((m) => m.content.includes("/챕터2")));
  });

  it("system 배치 모델은 명령을 뺀 사용자 글 뒤 문맥 메시지로 지시를 보낸다", () => {
    const { messages } = ask([...before, { role: "user", content: "/상태창" }], COMMANDS, "system");
    const [last, tail] = messages.slice(-2);
    assert.deepEqual(last, { role: "user", content: "(상태창)" });
    assert.equal(tail.role, "system");
    assert.ok(tail.content.includes("# 이번 답변 특별 지시 (사용자 요청)\n- 본문 끝에 서하의 호감도 상태창을 붙인다."));
  });

  it("단축어를 쓰지 않으면 제작자 단축어가 있어도 모델 입력이 글자 그대로 같다", () => {
    const histories: CommandTurn[][] = [
      [...before, { role: "user", content: "그냥 이야기" }],
      [...before, { role: "user", content: "/모르는것 해 줘" }],
      [{ role: "user", content: "/챕터 띄움" }],
      [...before, { role: "user", content: "/시간경과 비가 그친 뒤" }],
    ];
    for (const history of histories) {
      for (const placement of ["user", "system"] as const) {
        const withCommands = ask(history, COMMANDS, placement);
        const without = ask(history, [], placement);
        assert.deepEqual(withCommands, without, history.at(-1)!.content);
        // 이전 구현(기본 단축어만 withoutShortcut으로 빼던 것)과도 같다.
        const legacy: PromptTurn[] = history.map((t) => ({ role: t.role, content: t.role === "user" ? withoutShortcut(t.content) : t.content }));
        assert.deepEqual(withCommands.turns, legacy);
      }
    }
  });

  it("단축어가 없는 턴의 특별 지시 칸은 비어 있다", () => {
    const { messages, instruction } = ask([...before, { role: "user", content: "그냥 이야기" }]);
    assert.equal(instruction, undefined);
    assert.ok(!messages.some((m) => m.content.includes("특별 지시")));
  });

  it("단축어를 쓴 다음 턴에도 기록 앞부분이 그대로라 캐시를 깨지 않는다", () => {
    const first = ask([...before, { role: "user", content: "/챕터2 가자", command: { id: "c1", name: "챕터2" } }]).turns;
    const next = ask([
      ...before,
      { role: "user", content: "/챕터2 가자", command: { id: "c1", name: "챕터2" } },
      { role: "assistant", content: "응" },
      { role: "user", content: "다음" },
    ]).turns;
    assert.deepEqual(next.slice(0, first.length), first);
  });

  it("지운 단축어를 다시 생성하면 지시 없이 이름만 남긴다", () => {
    const { messages, instruction } = ask([...before, { role: "user", content: "/상태창", command: { id: "gone", name: "상태창" } }], [COMMANDS[0]]);
    assert.equal(instruction, undefined);
    assert.ok(messages.at(-1)!.content.startsWith("(상태창)\n\n(형식:"));
  });
});
