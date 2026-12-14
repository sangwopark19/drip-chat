import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { GenerationInfo } from "@/lib/chat/generation-types";
import type { RoomEvent, RoomEventInput, RoomSync, SyncMessage } from "@/lib/chat/room-event-types";
import { applyRoomSyncs, type SyncState } from "./room-sync";
import { textOf } from "./types";

/*
 * 방 이벤트를 화면 상태에 반영하는 순수 함수 테스트.
 * 실행: pnpm test
 */

const msg = (id: string, role: "user" | "assistant", content: string, extra: Partial<SyncMessage> = {}): SyncMessage => ({
  id,
  role,
  content,
  variants: role === "assistant" ? [content] : [],
  attachments: [],
  ...extra,
});

const ui = (m: SyncMessage) => ({ id: m.id, role: m.role, parts: [{ type: "text" as const, text: m.content }] });

function state(list: SyncMessage[], extra: Partial<SyncState> = {}): SyncState {
  return { messages: list.map(ui), variants: {}, extras: {}, ...extra };
}

let seq = 0;
function batch(events: RoomEventInput[], current: SyncMessage[] = [], extra: Partial<RoomSync> = {}): RoomSync {
  const withSeq = events.map((e) => ({ ...e, seq: ++seq }) as RoomEvent);
  return {
    seq,
    events: withSeq,
    messages: Object.fromEntries(current.map((m) => [m.id, m])),
    messageCount: current.length,
    ...extra,
  };
}

const gen = (kind: GenerationInfo["kind"], messageId: string): GenerationInfo => ({ id: `g-${messageId}-${kind}`, kind, messageId, withImage: false });
const none = () => false;
const texts = (s: SyncState) => s.messages.map((m) => `${m.role}:${textOf(m)}`);

describe("다른 화면의 생성", () => {
  const before = [msg("u1", "user", "안녕"), msg("a1", "assistant", "반가워")];

  test("시작 이벤트를 놓쳐도 끝 이벤트에 실린 사용자 메시지를 답변 앞에 붙인다", () => {
    const g = gen("submit", "a2");
    const result = applyRoomSyncs(
      state(before),
      [
        batch(
          [{ type: "generation_end", generationId: g.id, messageId: "a2", status: "done", userMessageId: "u2" }],
          [msg("u2", "user", "다음"), msg("a2", "assistant", "다음 답변")],
        ),
      ],
      none,
    );
    assert.equal(result.resume, null);
    assert.deepEqual(texts(result.state), ["user:안녕", "assistant:반가워", "user:다음", "assistant:다음 답변"]);
  });

  test("내용이 같아도 다른 화면의 후보 양식 전환을 반영한다", () => {
    const m = msg("a1", "assistant", "반가워", {
      variants: ["반가워", "반가워"],
      layouts: { selected: 1, items: [{ format: "chat" }, { format: "board" }] },
    });
    const change = batch([{ type: "variant_switch", messageId: "a1" }], [m]);
    const result = applyRoomSyncs(state(before), [change], none);
    assert.equal(result.changed.messages, false);
    assert.deepEqual(result.state.extras.a1.layouts, m.layouts);
    assert.equal(applyRoomSyncs(result.state, [change], none).changed.extras, false);
  });

  test("다른 화면이 시작한 답변은 사용자 메시지를 붙이고 이어 받는다", () => {
    const g = gen("submit", "a2");
    const result = applyRoomSyncs(state(before), [batch([{ type: "generation_start", generation: g, userMessageId: "u2" }], [msg("u2", "user", "다음")])], none);
    assert.deepEqual(result.resume, g);
    assert.deepEqual(texts(result.state), ["user:안녕", "assistant:반가워", "user:다음"]);
  });

  test("이 화면이 맡은 생성은 이어 받지 않고, 이미 같은 상태면 아무것도 바꾸지 않는다", () => {
    const g = gen("submit", "a1");
    const initial = state(before);
    const result = applyRoomSyncs(
      initial,
      [
        batch([{ type: "generation_start", generation: g, userMessageId: "u1" }], [before[0]]),
        batch([{ type: "generation_end", generationId: g.id, messageId: "a1", status: "done" }], [before[1]]),
      ],
      (id) => id === g.id,
    );
    assert.equal(result.resume, null);
    assert.deepEqual(result.changed, { messages: false, variants: false, extras: false });
    assert.equal(result.state.messages, initial.messages);
  });

  test("시작과 끝을 함께 받으면 이어 받지 않고 저장된 답변만 붙인다", () => {
    const g = gen("submit", "a2");
    const result = applyRoomSyncs(
      state(before),
      [
        batch([{ type: "generation_start", generation: g, userMessageId: "u2" }], [msg("u2", "user", "다음")]),
        batch([{ type: "generation_end", generationId: g.id, messageId: "a2", status: "done" }], [msg("a2", "assistant", "다음 답변")]),
      ],
      none,
    );
    assert.equal(result.resume, null);
    assert.deepEqual(texts(result.state), ["user:안녕", "assistant:반가워", "user:다음", "assistant:다음 답변"]);
  });

  test("다른 화면의 재생성이 끝나면 답변과 후보 목록을 지금 상태로 바꾼다", () => {
    const g = gen("regenerate", "a1");
    const result = applyRoomSyncs(
      state(before),
      [
        batch(
          [
            { type: "generation_start", generation: g },
            { type: "generation_end", generationId: g.id, messageId: "a1", status: "done" },
          ],
          [msg("a1", "assistant", "새 답변", { variants: ["반가워", "새 답변"] })],
        ),
      ],
      none,
    );
    assert.deepEqual(texts(result.state), ["user:안녕", "assistant:새 답변"]);
    assert.deepEqual(result.state.variants.a1, ["반가워", "새 답변"]);
  });

  test("저장하지 못한 생성의 답변 자리는 지운다", () => {
    const g = gen("submit", "a2");
    const result = applyRoomSyncs(
      state([...before, msg("a2", "assistant", "받다 만 답변")]),
      [batch([{ type: "generation_end", generationId: g.id, messageId: "a2", status: "failed" }], [], { messages: { a2: null } })],
      none,
    );
    assert.deepEqual(texts(result.state), ["user:안녕", "assistant:반가워"]);
  });
});

describe("다른 화면의 메시지 변경", () => {
  const before = [msg("u1", "user", "안녕"), msg("a1", "assistant", "반가워"), msg("u2", "user", "또"), msg("a2", "assistant", "응")];

  test("수정·후보 전환·장면 이미지는 지금 상태로 맞추고, 평가는 남긴다", () => {
    const image = { type: "image" as const, url: "/files/x.png", prompt: "장면", generationId: "img-1" };
    const initial = state(before, { extras: { a1: { attachments: [], rating: "like" } } });
    const result = applyRoomSyncs(
      initial,
      [
        batch([{ type: "message_edit", messageId: "u1" }], [msg("u1", "user", "안녕!")]),
        batch([{ type: "variant_switch", messageId: "a2" }], [msg("a2", "assistant", "응응", { variants: ["응", "응응"] })]),
        batch([{ type: "message_image", messageId: "a1" }], [msg("a1", "assistant", "반가워", { attachments: [image] })]),
      ],
      none,
    );
    assert.deepEqual(texts(result.state), ["user:안녕!", "assistant:반가워", "user:또", "assistant:응응"]);
    assert.deepEqual(result.state.variants.a2, ["응", "응응"]);
    assert.deepEqual(result.state.extras.a1, { attachments: [image], rating: "like" });
    // 바뀌지 않은 메시지는 같은 객체를 그대로 둔다 (다시 그리지 않게).
    assert.equal(result.state.messages[1], initial.messages[1]);
  });

  test("지운 메시지를 빼고, 이미 없는 메시지는 건너뛴다", () => {
    const result = applyRoomSyncs(state(before), [batch([{ type: "message_delete", messageIds: ["u2", "a2", "없는"] }])], none);
    assert.deepEqual(texts(result.state), ["user:안녕", "assistant:반가워"]);
    const again = applyRoomSyncs(result.state, [batch([{ type: "message_delete", messageIds: ["u2", "a2"] }])], none);
    assert.equal(again.changed.messages, false);
  });

  test("목록을 통째로 받으면(초기화·오래 떨어져 있음) 그대로 바꾸고 생성 중인 답변을 이어 받는다", () => {
    const g = gen("submit", "a9");
    const initial = state(before, { extras: { a1: { attachments: [], rating: "dislike" } }, variants: { a2: ["응", "응응"] } });
    const result = applyRoomSyncs(
      initial,
      [
        batch([{ type: "messages_reset" }], [], {
          snapshot: { messages: [msg("u1", "user", "안녕"), msg("a1", "assistant", "반가워"), msg("u9", "user", "새로")], generation: g },
        }),
      ],
      none,
    );
    assert.deepEqual(texts(result.state), ["user:안녕", "assistant:반가워", "user:새로"]);
    assert.deepEqual(result.state.variants, {});
    assert.deepEqual(result.state.extras, { a1: { attachments: [], rating: "dislike" } });
    assert.deepEqual(result.resume, g);
    assert.equal(result.state.messages[0], initial.messages[0]);
  });

  test("같은 묶음을 두 번 반영해도 결과가 같다", () => {
    const syncs = [
      batch([{ type: "message_edit", messageId: "a2" }], [msg("a2", "assistant", "고침")]),
      batch([{ type: "message_delete", messageIds: ["u1"] }]),
    ];
    const once = applyRoomSyncs(state(before), syncs, none);
    const twice = applyRoomSyncs(once.state, syncs, none);
    assert.deepEqual(twice.state, once.state);
    assert.deepEqual(twice.changed, { messages: false, variants: false, extras: false });
  });
});

describe("사용자 메시지의 단축어 기록", () => {
  test("다른 화면이 고친 메시지의 단축어 기록을 받아 칩을 맞춘다", () => {
    const before = [msg("u1", "user", "인사 하자", { command: null })];
    const edited = msg("u1", "user", "/인사 하자", { command: { id: "g1", name: "인사" } });
    const result = applyRoomSyncs(
      state(before, { extras: { u1: { attachments: [], command: null } } }),
      [batch([{ type: "message_edit", messageId: "u1" }], [edited])],
      none,
    );
    assert.equal(result.changed.extras, true);
    assert.deepEqual(result.state.extras.u1.command, { id: "g1", name: "인사" });
  });

  test("기록이 같으면 바꾸지 않고, 캐릭터 답변(기록 없음)은 건드리지 않는다", () => {
    const user = msg("u1", "user", "/인사", { command: { id: "g1", name: "인사" } });
    const reply = msg("a1", "assistant", "안녕");
    const initial = state([user, reply], { extras: { u1: { attachments: [], command: { id: "g1", name: "인사" } } } });
    const result = applyRoomSyncs(initial, [batch([{ type: "variant_switch", messageId: "a1" }, { type: "message_edit", messageId: "u1" }], [user, reply])], none);
    assert.equal(result.changed.extras, false);
    assert.equal(result.state.extras.a1, undefined);
  });

  test("목록을 통째로 다시 받으면 사용자 메시지의 기록(없으면 null)을 함께 둔다", () => {
    const list = [msg("u1", "user", "/인사 하자", { command: null }), msg("a1", "assistant", "응")];
    const result = applyRoomSyncs(state([]), [batch([{ type: "messages_reset" }], [], { snapshot: { messages: list, generation: null } })], none);
    assert.equal(result.state.extras.u1.command, null);
    assert.equal(result.state.extras.a1, undefined);
  });
});
