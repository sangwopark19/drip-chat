import { MESSAGE_FEEDBACK_REASONS, type MessageFeedbackReason } from "@/lib/chat/options";

/*
 * 무료 답변을 다 쓴 화면의 재방문 안내와 대화 의견 (서버·클라이언트 공용, 순수 함수).
 */

/** 재방문 메일을 보내는 시각 (KST). 이용이 저녁에 몰리고, 광고성 메일은 밤 9시부터 따로 동의가 필요하다. */
export const RETURN_MAIL_HOUR = 20;

/**
 * 재방문 메일을 신청할 수 있는지.
 * off: 실험을 끔·메일을 보낼 수 없는 계정 | consent: 수신 동의가 필요함 | ready: 이미 동의함 | asked: 내일 메일을 신청함
 */
export type ReturnMailState = "off" | "consent" | "ready" | "asked";

/** 화면에 크게 보여 주는 남은 시간. 예: 09:41:07 */
export function clockLabel(ms: number) {
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60].map(n => String(n).padStart(2, "0")).join(":");
}

/** 화면 낭독기가 읽는 남은 시간. 1시간이 넘으면 10분 단위로 줄여 적는다. */
export function untilLabel(ms: number) {
  const minutes = Math.ceil(ms / 60_000);
  if (minutes <= 1) return "곧";
  if (minutes < 60) return `약 ${minutes}분 뒤`;
  const rounded = Math.round(minutes / 10) * 10;
  const rest = rounded % 60;
  return `약 ${Math.floor(rounded / 60)}시간${rest ? ` ${rest}분` : ""} 뒤`;
}

/** 소진 화면에서 고르는 아쉬운 점. 답변 평가의 사유 가운데 대화 전체에 해당하는 것만 짧게 보여 준다. */
export const TALK_REASONS: { value: MessageFeedbackReason; label: string }[] = [
  { value: "repetitive", label: "반복돼요" },
  { value: "forgot", label: "기억을 못 해요" },
  { value: "context", label: "맥락이 안 맞아요" },
  { value: "passive", label: "수동적이에요" },
  { value: "impersonation", label: "내 행동을 정해요" },
  { value: "verbose", label: "너무 길어요" },
];

export type TalkRating = "good" | "bad";
/** talk_opinions.answer. 사유는 '아쉬웠어요'를 고른 사람이 더 고를 때만 따로 센다. */
export type TalkAnswer = TalkRating | `bad:${MessageFeedbackReason}`;

export function isTalkAnswer(value: unknown): value is TalkAnswer {
  return value === "good" || value === "bad"
    || (typeof value === "string" && value.startsWith("bad:") && MESSAGE_FEEDBACK_REASONS.some(r => `bad:${r.value}` === value));
}
