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
 * 답변 하나의 실제 차감 내역 (lib/chat/reply-charge.ts). 보내기 전에 본 값 그대로이고, 잘린 답변이면 돌려준 금액만큼 줄어든다.
 * 받은 금액은 늘 base + output + thinking − refunded다 (배포 전에 열어 둔 화면도 같은 식으로 센다).
 */
export type ReplyReceipt = {
  /** 본문 글자 수 (상태 태그 제외, 공백 포함) */
  chars: number;
  /** 본문 출력 토큰 (참고 값, 요금과 무관) */
  outputTokens: number;
  /** 1배 답변의 출력 토큰 */
  baseTokens: number;
  /** 추론 토큰 (참고 값, 요금과 무관) */
  reasoningTokens: number;
  /** 모델 사용량을 받지 못해(사용자가 멈춤 등) 토큰 수를 본문 글자 수로 추정했다 */
  estimated: boolean;
  /** 모델·유저노트·세부기억 몫 */
  base: number;
  /** 길이 고정가 중 받은 몫 */
  output: number;
  /** 생각 고정가 중 받은 몫 */
  thinking: number;
  /** 출력 상한·제한 시간에 잘린 답변 */
  truncated: boolean;
  /** 잘린 짧은 답변이라 받은 금액을 모두 돌려줬을 때 그 금액 (일부만 돌려줬으면 0) */
  refunded: number;
  /** 출석한 날의 무료 답변: 썼거나(used), 잘린 짧은 답변이라 횟수를 돌려줬다(returned) */
  freeReply?: "used" | "returned";
  /** 잘린 답변이라 돌려준 금액 (전부 또는 길이·생각 몫) */
  returned: number;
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
   * 차감 결과. cost는 이번 답변에 받은 전부다.
   * extraMax는 답변 뒤 추가 차감이 있던 때의 값으로, 배포 전에 열어 둔 화면을 위해 0으로 보낸다.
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
