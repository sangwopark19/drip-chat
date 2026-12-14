/*
 * 방 이벤트(chat_room_events)에서 서버와 화면이 함께 쓰는 타입.
 * 서버 전용 모듈(room-events.ts)과 달리 클라이언트 컴포넌트에서도 불러온다.
 */
import type { MessageAttachment } from "@/db/schema";
import type { GenerationEnd, GenerationInfo } from "./generation-types";

/**
 * 다른 화면에 알릴 방의 변경. 메시지 내용은 담지 않고 가리키기만 한다 (받는 쪽이 지금 상태를 함께 받는다).
 * - generation_start: 답변 생성을 시작했다 (차감 뒤). submit이면 함께 저장한 사용자 메시지
 * - generation_end: 생성이 끝났다 (답변 저장과 한 트랜잭션)
 * - message_edit · variant_switch · message_image: 메시지 본문·후보·장면 이미지가 바뀌었다
 * - message_delete: 메시지를 지웠다 (하나 지우기·되감기)
 * - messages_reset: 메시지 목록을 통째로 다시 받아야 한다 (채팅 초기화·많이 되감기)
 */
export type RoomEvent =
  | { seq: number; type: "generation_start"; generation: GenerationInfo; userMessageId?: string }
  | { seq: number; type: "generation_end"; generationId: string; messageId: string; status: GenerationEnd["status"]; userMessageId?: string }
  | { seq: number; type: "message_edit" | "variant_switch" | "message_image"; messageId: string }
  | { seq: number; type: "message_delete"; messageIds: string[] }
  | { seq: number; type: "messages_reset" };

type WithoutSeq<T> = T extends unknown ? Omit<T, "seq"> : never;
export type RoomEventInput = WithoutSeq<RoomEvent>;

/** 화면에 맞출 메시지의 지금 상태 */
export type SyncMessage = {
  layouts?: import("@/lib/reply-layout").ReplyLayouts;
  id: string;
  role: "user" | "assistant";
  content: string;
  variants: string[];
  attachments: MessageAttachment[];
  /** 사용자 메시지의 제작자 단축어 기록 (messages.meta.command, 없으면 null). 캐릭터 답변은 넣지 않는다 */
  command?: { id: string; name: string } | null;
};

/** SSE 한 번에 보내는 묶음 */
export type RoomSync = {
  /** 이 묶음까지 반영한 방 이벤트 번호 (다음 연결은 여기서부터 받는다) */
  seq: number;
  events: RoomEvent[];
  /** 이벤트가 가리키는 메시지의 지금 상태 (그사이 지워졌으면 null) */
  messages: Record<string, SyncMessage | null>;
  /** 방의 전체 메시지 수 */
  messageCount: number;
  /** 이벤트로 이어 맞출 수 없을 때(초기화·오래 떨어져 있어 지난 이벤트가 정리됨) 최근 메시지 전체와 생성 중인 답변 */
  snapshot?: { messages: SyncMessage[]; generation: GenerationInfo | null };
};

/** 되감기로 지운 메시지가 이보다 많으면 ID를 나열하지 않고 목록을 통째로 다시 받게 한다 */
export const DELETE_IDS_MAX = 200;
