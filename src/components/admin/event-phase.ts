import type { EventPhase } from "@/lib/events";

/** 관리자 이벤트 화면의 진행 상태 표시 */
export const EVENT_PHASE: Record<EventPhase, { label: string; tone: "success" | "info" | "default" }> = {
  open: { label: "진행 중", tone: "success" },
  upcoming: { label: "시작 전", tone: "info" },
  ended: { label: "끝남", tone: "default" },
};
