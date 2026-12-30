import type { GuestView } from "@/lib/guest/scenes";

export class GuestRequestError extends Error {
  /** adult: 답변 없이 가입과 성인 인증을 안내하는 응답 */
  constructor(readonly status: number, message: string, readonly adult = false) {
    super(message);
  }
}

export async function requestGuest(body: object): Promise<GuestView> {
  const response = await fetch("/api/chat/guest", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  const data = await response.json();
  if (!response.ok || !data.view) throw new GuestRequestError(response.status, data.error, data.adult === true);
  return data.view;
}

/** 응답을 못 받았더라도 이미 저장됐을 수 있다. 새 방이나 AI 답변을 만들지 않는 조회만 한 번 한다. */
export async function submitGuestTurn(
  session: GuestView, scene: string, text: string, visit?: { session: string; visitor: string },
) {
  const { work, id } = session;
  const expected = session.turns.length;
  try {
    const view = await requestGuest({ work, id, expected, scene, text, visit });
    return { view, outcome: "sent" } as const;
  } catch (error) {
    if (error instanceof GuestRequestError && error.status !== 409 && error.status < 500) throw error;
    const view = await requestGuest({ work, scene, refresh: true }).catch(() => null);
    if (!view || view.id !== id || view.work !== work || view.scene !== scene || view.turns.length <= expected) throw error;
    const recovered = view.turns.length === expected + 1 && view.turns[expected].text === text;
    return { view, outcome: recovered ? "recovered" : "changed" } as const;
  }
}
