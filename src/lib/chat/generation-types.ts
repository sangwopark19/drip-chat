import type { ThinkingEffort } from "@/lib/config";

/*
 * 답변 생성 작업(chat_generations)에서 서버와 화면이 함께 쓰는 타입·값.
 * 서버 전용 모듈(generation.ts)과 달리 클라이언트 컴포넌트에서도 불러온다.
 */

export type GenerationKind = "submit" | "continue" | "regenerate";

/** streaming → done(저장) | stopped(중단, 받은 부분 저장 또는 환불) | failed(실패, 사용 취소 여부는 refunded로 확인) | cancelled(시작 전에 중단) */
export type GenerationStatus = "streaming" | "done" | "stopped" | "failed" | "cancelled";

/** 화면이 이어보기·중단에 쓰는 생성 정보 */
export type GenerationInfo = {
  layout?: import("@/lib/reply-layout").ReplyLayout;
  id: string;
  kind: GenerationKind;
  /** 답변 메시지 ID (재생성이면 기존 답변) */
  messageId: string;
  /** 입력창 이미지 토글로 보낸 요청 */
  withImage: boolean;
};

/**
 * 답변 하나의 실제 차감 내역. 답변이 끝난 뒤 실제 토큰 수로 출력·생각 추가 차감을 받거나, 잘린 짧은 답변이면 기본 차감을 돌려준다
 * (lib/chat/reply-charge.ts). 화면이 답변 아래·입력창 차감 안내에 보여 준다.
 */
export type ReplyReceipt = {
  /** 본문 글자 수 (상태 태그 제외, 공백 포함) */
  chars: number;
  /** 추가 차감을 센 본문 출력 토큰 (출력 상한까지) */
  outputTokens: number;
  /** 기본 차감에 들어 있는 출력 토큰 (모델 기본 출력) */
  baseTokens: number;
  /** 추가 차감을 센 생각 토큰 (생각 보통·깊음이고 지원하는 모델일 때만, 아니면 0) */
  reasoningTokens: number;
  /** 모델 사용량을 받지 못해(사용자가 멈춤 등) 토큰 수를 본문 글자 수로 추정했다 */
  estimated: boolean;
  /** 보내기 전에 받은 몫 (모델 기본·유저노트·세부기억·로어북) */
  base: number;
  /** 출력 추가 차감 */
  output: number;
  /** 생각 추가 차감 */
  thinking: number;
  /** 출력 상한·제한 시간에 잘린 답변 */
  truncated: boolean;
  /** 잘린 짧은 답변이라 돌려준 드립 (기본 차감) */
  refunded: number;
  /** 출석한 날의 무료 답변: 썼거나(used), 잘린 짧은 답변이라 횟수를 돌려줬다(returned) */
  freeReply?: "used" | "returned";
  /** 정산 뒤 잔액 */
  balance: number;
};

/** 생성이 끝난 결과 (스트림 마지막 data 파트). 답변을 저장했으면 차감 내역(receipt)이 붙는다 */
export type GenerationEnd = { layout?: GenerationInfo["layout"]; status: Exclude<GenerationStatus, "streaming">; refunded: boolean; receipt?: ReplyReceipt };

/** 중단 요청 결과 */
export type StopResult = {
  layout?: GenerationInfo["layout"];
  status: GenerationStatus;
  /** 저장된 답변 본문 (없으면 빈 문자열) */
  text: string;
  messageId: string;
  refunded: boolean;
  balance: number;
};

/** 대화 응답 스트림의 data 파트 (서버 → useChat) */
export type ChatStreamData = {
  /** 사용 취소 뒤 잔액 (보류·회수 반영) */
  balance: number;
  /**
   * 보내기 전 차감 결과. cost는 보내기 전에 받은 몫, extraMax는 답변 뒤 더 받을 수 있는 출력·생각 추가 차감의 최대.
   * outputMultiplier·thinkingEffort는 실제로 쓴 출력량·생각 (잔액이 '최대'에 못 미치면 요청보다 낮다)
   */
  points: {
    balance: number;
    cost: number;
    extraMax: number;
    outputMultiplier: number;
    thinkingEffort: ThinkingEffort;
    modelId: string;
    appliedMemories: number;
    lorebookApplied: number;
  };
  generation: GenerationInfo;
  end: GenerationEnd;
  /** 이 대화로 오늘 출석을 인정했다 (그날 첫 대화에만 온다) */
  attendance: { reward: number; attendanceBonus: number; stamp: number };
  /** 이 회원이 처음 보낸 메시지를 받았다 (광고 전환 '첫 대화'용, 화면이 물었을 때만 온다) */
  firstChat: true;
};

/** 클라이언트가 만드는 생성 ID */
export const GENERATION_ID_PATTERN = /^g-[\w-]{8,64}$/;
