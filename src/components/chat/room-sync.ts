import type { GenerationInfo } from "@/lib/chat/generation-types";
import type { RoomSync, SyncMessage } from "@/lib/chat/room-event-types";
import { textOf, type ChatUIMessage, type MessageExtras } from "./types";

/*
 * 방 이벤트(다른 탭·기기 화면에서 생긴 변경)를 이 화면 상태에 반영하는 순수 함수.
 * 메시지는 이벤트 내용이 아니라 함께 받은 '지금 상태'로 맞춘다. 그래서 같은 묶음을 다시 반영해도 결과가 같고,
 * 이 화면이 직접 한 변경(이미 같은 상태)은 아무것도 바꾸지 않는다. 바뀌지 않은 메시지는 같은 객체를 그대로 둔다.
 */

export type SyncState = {
  messages: ChatUIMessage[];
  variants: Record<string, string[]>;
  extras: Record<string, MessageExtras>;
};

export type SyncResult = {
  state: SyncState;
  changed: { messages: boolean; variants: boolean; extras: boolean };
  /** 다른 화면이 시작했고 아직 끝나지 않아 이 화면이 이어 받을 생성 */
  resume: GenerationInfo | null;
  /** 방의 전체 메시지 수 (받은 묶음이 있으면) */
  messageCount: number | null;
};

const toUIMessage = (m: SyncMessage): ChatUIMessage => ({ id: m.id, role: m.role, parts: [{ type: "text", text: m.content }] });

/** 후보 넘기기에 쓰는 목록 (후보가 하나뿐이면 없는 것과 같다) */
const shownVariants = (list: string[] | undefined) => (list && list.length > 1 ? list : undefined);
const sameList = (a: readonly string[] | undefined, b: readonly string[] | undefined) =>
  a === b || (a !== undefined && b !== undefined && a.length === b.length && a.every((v, i) => v === b[i]));
const sameAttachments = (a: MessageExtras["attachments"] | undefined, b: MessageExtras["attachments"]) =>
  (a?.length ?? 0) === b.length && b.every((x, i) => a?.[i]?.url === x.url && a?.[i]?.generationId === x.generationId);

/**
 * 받은 묶음들을 차례로 반영한다.
 * handled: 이 화면이 맡은 생성(보냈거나 이미 이어 받는 것)이면 true. 그 생성은 다시 이어 받지 않는다.
 */
export function applyRoomSyncs(initial: SyncState, syncs: RoomSync[], handled: (generationId: string) => boolean): SyncResult {
  let { messages, variants, extras } = initial;
  const changed = { messages: false, variants: false, extras: false };
  let resume: GenerationInfo | null = null;
  let messageCount: number | null = null;

  const setVariants = (id: string, list: string[] | undefined) => {
    if (sameList(shownVariants(variants[id]), list)) return;
    const next = { ...variants };
    if (list) next[id] = list;
    else delete next[id];
    variants = next;
    changed.variants = true;
  };
  const setAttachments = (id: string, attachments: MessageExtras["attachments"]) => {
    if (sameAttachments(extras[id]?.attachments, attachments)) return;
    extras = { ...extras, [id]: { ...extras[id], attachments } };
    changed.extras = true;
  };
  const setCommand = (id: string, command: SyncMessage["command"]) => {
    if (command === undefined) return;
    const before = extras[id]?.command;
    if (before !== undefined && before?.id === command?.id && before?.name === command?.name) return;
    extras = { ...extras, [id]: { ...extras[id], attachments: extras[id]?.attachments ?? [], command } };
    changed.extras = true;
  };
  const remove = (ids: string[]) => {
    const gone = new Set(ids.filter((id) => messages.some((m) => m.id === id)));
    if (!gone.size) return;
    messages = messages.filter((m) => !gone.has(m.id));
    changed.messages = true;
  };
  /** 메시지를 지금 상태로 맞춘다. 없던 메시지는 새 메시지라 맨 뒤에 붙인다. */
  const upsert = (id: string, m: SyncMessage | null | undefined) => {
    if (m === undefined) return;
    if (m === null) return remove([id]);
    const index = messages.findIndex((x) => x.id === id);
    if (index < 0) {
      messages = [...messages, toUIMessage(m)];
      changed.messages = true;
    } else if (textOf(messages[index]) !== m.content || messages[index].role !== m.role) {
      messages = messages.map((x, i) => (i === index ? toUIMessage(m) : x));
      changed.messages = true;
    }
    setVariants(id, shownVariants(m.variants));
    setAttachments(id, m.attachments);
    setCommand(id, m.command);
    if (JSON.stringify(extras[id]?.layouts) !== JSON.stringify(m.layouts)) {
      extras = { ...extras, [id]: { ...extras[id], attachments: m.attachments, layouts: m.layouts } };
      changed.extras = true;
    }
  };

  for (const sync of syncs) {
    messageCount = sync.messageCount;
    if (sync.snapshot) {
      // 목록을 통째로 다시 받았다: 그대로 바꾸되 이 화면의 평가(좋아요 등)는 남긴다.
      const list = sync.snapshot.messages;
      messages = list.map((m) => messages.find((x) => x.id === m.id && textOf(x) === m.content && x.role === m.role) ?? toUIMessage(m));
      variants = Object.fromEntries(list.filter((m) => m.variants.length > 1).map((m) => [m.id, m.variants]));
      extras = Object.fromEntries(
        list
          .filter((m) => m.attachments.length || m.layouts || extras[m.id]?.rating || m.command !== undefined)
          .map((m) => [
            m.id,
            { attachments: m.attachments, rating: extras[m.id]?.rating, ...(m.layouts && { layouts: m.layouts }), ...(m.command !== undefined ? { command: m.command } : {}) },
          ]),
      );
      changed.messages = changed.variants = changed.extras = true;
      const active = sync.snapshot.generation;
      resume = active && !handled(active.id) ? active : null;
    }
    for (const event of sync.events) {
      switch (event.type) {
        case "generation_start":
          if (event.userMessageId) upsert(event.userMessageId, sync.messages[event.userMessageId]);
          if (!handled(event.generation.id)) resume = event.generation;
          break;
        case "generation_end":
          if (resume?.id === event.generationId) resume = null;
          if (event.userMessageId) upsert(event.userMessageId, sync.messages[event.userMessageId]);
          upsert(event.messageId, sync.messages[event.messageId]);
          break;
        case "message_edit":
        case "variant_switch":
        case "message_image":
          upsert(event.messageId, sync.messages[event.messageId]);
          break;
        case "message_delete":
          remove(event.messageIds);
          break;
        // messages_reset은 함께 온 snapshot으로 맞췄다. 모르는 종류는 건너뛴다(배포 사이 이전 화면).
      }
    }
  }
  return { state: { messages, variants, extras }, changed, resume, messageCount };
}
