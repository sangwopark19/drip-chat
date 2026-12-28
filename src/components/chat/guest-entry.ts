import { isScene, openings, type AdScene, type GuestView } from "@/lib/guest/scenes";

// 영상 마지막 대사는 유지하고, 첫 답장 전의 지문과 선택지만 줄인다.
// 전송이 끝난 대화는 새 유입 경로와 관계없이 원래 장면을 이어 간다.
export function guestEntry(scene: AdScene, view: Pick<GuestView, "scene" | "turns"> | null) {
  if (view?.turns.length && isScene(view.scene)) return { ...openings[view.scene], variant: "base" as const };
  if (scene === "wish") {
    return {
      variant: "short" as const,
      situation: "3년 만에 배송된 전 남친. 반품 사유를 썼다.",
      firstMessage: openings.wish.firstMessage,
      replySuggestions: ["그럼, 네가 빌었어?", "아니, 반품할 건데?"],
    };
  }
  return {
    variant: "short" as const,
    situation: "3년 전 헤어진 전 남친이 선물 상자에서 나왔다.",
    firstMessage: openings.box.firstMessage,
    replySuggestions: ["난 주문한 적 없는데?", "다시 닫아 줄까?"],
  };
}
