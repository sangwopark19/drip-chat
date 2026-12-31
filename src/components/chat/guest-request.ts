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

/** 서버가 답장 만들기를 포기하는 시간(10초, lib/guest/suggest.ts)보다 조금 길게 기다린다. */
const NEXT_WAIT = 12_000;

/** 마지막 답변 뒤에 고를 답장. 무료 횟수를 쓰지 않고, 만들지 못했거나 늦으면 빈 목록이다. */
export async function requestGuestNext({ work, id, turns }: GuestView): Promise<string[]> {
  const wait = new AbortController();
  const timer = setTimeout(() => wait.abort(), NEXT_WAIT);
  try {
    const response = await fetch("/api/chat/guest/suggest", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ work, id, expected: turns.length }),
      signal: wait.signal,
    });
    const data = await response.json();
    return response.ok && Array.isArray(data?.next) ? data.next.filter((item: unknown) => typeof item === "string") : [];
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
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
