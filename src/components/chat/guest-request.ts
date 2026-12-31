import type { GuestView } from "@/lib/guest/scenes";
import { GUEST_STREAM, readGuestStream, type GuestCode, type GuestResult, type GuestStep } from "@/lib/guest/stream";

export class GuestRequestError extends Error {
  /**
   * status가 0이면 응답을 받지 못한 것이다. adult는 답변 없이 가입과 성인 인증을 안내하는 응답,
   * code는 서버가 알려 준 갈래다 (lib/guest/stream.ts). 이전 서버의 응답에는 code가 없다.
   */
  constructor(readonly status: number, message: string, readonly adult = false, readonly code?: GuestCode) {
    super(message);
  }
}

/** 기다리는 화면에 보여 줄 진행. wait는 응답을 못 받았지만 서버가 답변을 아직 쓰는 중이라 조회로 기다리는 단계다. */
export type GuestWait = GuestStep | { stage: "wait" };

type Reply = Omit<GuestResult, "view"> & { view?: GuestView | null; busy?: boolean };

/** onStep을 주면 진행을 한 줄씩 받는다. 서버가 JSON 하나로 답해도(이전 서버, 답변을 만들기 전의 거절) 똑같이 읽는다. */
async function post(body: object, onStep?: (step: GuestStep) => void, signal?: AbortSignal): Promise<Reply> {
  const response = await fetch("/api/chat/guest", {
    method: "POST", body: JSON.stringify(body), signal,
    headers: { "Content-Type": "application/json", ...(onStep && { Accept: GUEST_STREAM + ", application/json" }) },
  });
  if (response.body && response.headers.get("content-type")?.startsWith(GUEST_STREAM)) {
    // 결과 줄 없이 끝났으면 연결이 끊긴 것이다.
    return await readGuestStream(response.body, onStep) ?? { status: 0 };
  }
  // 플랫폼의 오류 화면처럼 JSON이 아닌 응답도 상태는 남긴다.
  const data: Reply | null = await response.json().catch(() => null);
  return { ...data, status: response.status };
}

export async function requestGuest(body: object, onStep?: (step: GuestStep) => void): Promise<GuestView> {
  const { status, view, error, adult, code } = await post(body, onStep);
  if (status < 200 || status > 299 || !view) throw new GuestRequestError(status, error ?? "", adult === true, code);
  return view;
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

/** 조회는 이만큼만 기다린다. 느린 연결에서 조회가 '다시 보내기'를 오래 막지 않게 한다. */
const FIND_WAIT = 8000;

/**
 * 응답을 못 받은 답장이 그사이 저장됐는지 본다. 새 방이나 AI 답변을 만들지 않는 조회다.
 * @returns 저장됐으면 그 대화. 내 답장이 아니라 다른 화면의 대화가 이어진 것이면 outcome이 "changed"다. 아직이면 busy(서버가 지금 쓰는 중인지)만 준다.
 */
export async function findGuestTurn(session: GuestView, scene: string, text: string) {
  const { work, id } = session;
  const expected = session.turns.length;
  const wait = new AbortController();
  const timer = setTimeout(() => wait.abort(), FIND_WAIT);
  const { status, view, busy } = await post({ work, scene, refresh: true }, undefined, wait.signal).finally(() => clearTimeout(timer));
  if (status !== 200) throw new GuestRequestError(status, "");
  if (!view || view.turns.length <= expected) return { busy: busy === true };
  if (view.id !== id || view.work !== work || view.scene !== scene) return { busy: false };
  const recovered = view.turns.length === expected + 1 && view.turns[expected].text === text;
  return { view, outcome: recovered ? "recovered" : "changed" } as const;
}

/** 서버가 답변을 쓰는 중이면 이 간격으로 조회한다. 서버의 예약은 90초 뒤에 풀린다. */
const WAIT_EVERY = 3000;
const WAIT_UP_TO = 100_000;
const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

/**
 * 응답을 못 받은 답장을 다시 보내지 않고 조회로만 찾는다. 서버가 아직 쓰는 중이면 끝날 때까지 기다린다.
 * @param onWait 기다리기 시작할 때마다 부른다
 * @returns 찾았으면 그 대화와 waited(조회하며 기다렸는지). 저장되지 않았으면 null
 */
export async function waitGuestTurn(session: GuestView, scene: string, text: string, onWait?: () => void, pause = sleep) {
  const until = Date.now() + WAIT_UP_TO;
  for (let waited = false; ; waited = true) {
    const found = await findGuestTurn(session, scene, text).catch(() => null);
    if (found?.view) return { ...found, waited };
    if (!found?.busy || Date.now() > until) return null;
    onWait?.();
    await pause(WAIT_EVERY);
  }
}

/**
 * 답장을 보낸다. 응답을 못 받았더라도 이미 저장됐거나 서버가 아직 쓰는 중일 수 있다. 그때는 다시 보내지 않고 조회만 해서 답변을 찾는다.
 * 무료 횟수는 서버가 회차(expected)로 지킨다. 같은 회차의 답변은 하나만 저장된다.
 */
export async function submitGuestTurn(
  session: GuestView, scene: string, text: string, visit?: { session: string; visitor: string },
  onStep?: (step: GuestWait) => void, pause = sleep,
) {
  const { work, id } = session;
  try {
    const view = await requestGuest({ work, id, expected: session.turns.length, scene, text, visit }, onStep);
    return { view, outcome: "sent", waited: false } as const;
  } catch (error) {
    // 내용이 막혔거나 한도에 닿은 답장은 저장됐을 리 없다.
    if (error instanceof GuestRequestError && error.status && error.status !== 409 && error.status < 500) throw error;
    const found = await waitGuestTurn(session, scene, text, () => onStep?.({ stage: "wait" }), pause);
    if (found) return found;
    // 다른 답변을 쓰는 중이라 받지 않은 답장은, 그 답변이 끝난 뒤에 같은 말을 다시 보내면 된다.
    throw error instanceof GuestRequestError && error.code === "busy"
      ? new GuestRequestError(503, "다른 답변을 쓰는 중이에요. 잠시 후 다시 보내 주세요.", false, "busy") : error;
  }
}
