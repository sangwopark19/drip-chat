/*
 * 답변 생성 작업(chat_generations)에서 서버와 화면이 함께 쓰는 타입·값.
 * 서버 전용 모듈(generation.ts)과 달리 클라이언트 컴포넌트에서도 불러온다.
 */

export type GenerationKind = "submit" | "continue" | "regenerate";

/** streaming → done(저장) | stopped(중단, 받은 부분 저장 또는 환불) | failed(환불) | cancelled(시작 전에 중단) */
export type GenerationStatus = "streaming" | "done" | "stopped" | "failed" | "cancelled";

/** 화면이 이어보기·중단에 쓰는 생성 정보 */
export type GenerationInfo = {
  id: string;
  kind: GenerationKind;
  /** 답변 메시지 ID (재생성이면 기존 답변) */
  messageId: string;
  /** 입력창 이미지 토글로 보낸 요청 */
  withImage: boolean;
};

/** 생성이 끝난 결과 (스트림 마지막 data 파트) */
export type GenerationEnd = { status: Exclude<GenerationStatus, "streaming">; refunded: boolean };

/** 중단 요청 결과 */
export type StopResult = {
  status: GenerationStatus;
  /** 저장된 답변 본문 (없으면 빈 문자열) */
  text: string;
  messageId: string;
  refunded: boolean;
  balance: number;
};

/** 대화 응답 스트림의 data 파트 (서버 → useChat) */
export type ChatStreamData = {
  points: { balance: number; cost: number; modelId: string; appliedMemories: number; lorebookApplied: number };
  generation: GenerationInfo;
  end: GenerationEnd;
};

/** 클라이언트가 만드는 생성 ID */
export const GENERATION_ID_PATTERN = /^g-[\w-]{8,64}$/;
