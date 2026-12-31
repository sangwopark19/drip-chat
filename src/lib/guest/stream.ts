import type { GuestView } from "./scenes";

/**
 * 답변을 기다리는 동안의 진행을 한 줄에 JSON 하나씩 보내는 응답 형식. 화면이 Accept에 이 값을 적어 보내면 서버가 이 형식으로 답한다.
 * 적지 않은 화면(이전 화면)과 답변을 만들기 전에 끝난 요청은 지금처럼 JSON 하나로 받는다.
 */
export const GUEST_STREAM = "application/x-ndjson";

/** 답변을 만드는 동안의 진행. chars는 지금까지 쓴 글자 수다. 쓴 글은 확인이 끝나기 전에 내보내지 않는다. */
export type GuestStep = { stage: "write" | "rewrite"; chars: number } | { stage: "check" };

/**
 * 전송이 답변 없이 끝난 까닭. 화면은 status로 버튼을 고르고, 방문 분석은 code로 갈래를 센다 (docs/READER_ANALYTICS.md).
 * rate는 이 방문자의 한도, full은 전체 비회원이 나눠 쓰는 한도다. level·contact·words·content는 내용 때문에 막힌 경우다.
 */
export type GuestCode =
  | "origin" | "long" | "input" | "account" | "work" | "cookie" | "rate" | "full" | "over"
  | "level" | "contact" | "words" | "busy" | "expired" | "changed" | "adult" | "content" | "failed" | "state" | "provider";

/** 마지막 줄. status는 JSON 하나로 답할 때의 HTTP 상태와 같다. */
export type GuestResult = { status: number; view?: GuestView; error?: string; code?: GuestCode; adult?: boolean };

export const guestLine = (event: GuestStep | GuestResult) => JSON.stringify(event) + "\n";

/** 진행은 onStep으로 넘기고 결과 줄을 돌려준다. 결과 없이 끊겼으면 null이다. 읽다가 연결이 끊기면 던진다. */
export async function readGuestStream(body: ReadableStream<Uint8Array>, onStep?: (step: GuestStep) => void): Promise<GuestResult | null> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let rest = "";
  let result: GuestResult | null = null;
  const take = (line: string) => {
    if (!line.trim()) return;
    let event: unknown;
    try { event = JSON.parse(line); } catch { return; }
    if (!event || typeof event !== "object") return;
    if (typeof (event as GuestResult).status === "number") result = event as GuestResult;
    else if (typeof (event as GuestStep).stage === "string") onStep?.(event as GuestStep);
  };
  for (;;) {
    const { done, value } = await reader.read();
    rest += decoder.decode(value, { stream: !done });
    const lines = rest.split("\n");
    rest = done ? "" : lines.pop() ?? "";
    lines.forEach(take);
    if (done) return result;
  }
}
