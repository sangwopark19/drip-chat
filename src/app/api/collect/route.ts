import { databaseErrorKind } from "@/db/postgres";
import { collect, MAX_BODY_BYTES } from "@/lib/analytics/collect";

/** 전송이 끊긴 본문을 기다리며 인스턴스를 붙잡지 않는다. 취소 뒤의 부분 본문은 수집기에 넘기지 않는다. */
async function readBatch(req: Request) {
  if (!req.body) return "";
  const reader = req.body.getReader();
  const decoder = new TextDecoder();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    void reader.cancel().catch(() => {});
  }, 10_000);
  try {
    let raw = "";
    for (;;) {
      const { done, value } = await reader.read();
      if (timedOut) return 408;
      if (done) return raw + decoder.decode();
      raw += decoder.decode(value, { stream: true });
      // collect와 같은 길이 기준을 지킨다.
      if (raw.length > MAX_BODY_BYTES) {
        void reader.cancel().catch(() => {});
        return 413;
      }
    }
  } finally {
    clearTimeout(timer);
    reader.releaseLock();
  }
}

/** 방문 분석 수집. 같은 사이트에서만 받고 저장 결과를 기다린 뒤 상태 코드만 돌려준다. */
export async function POST(req: Request) {
  const origin = req.headers.get("origin");
  if (origin && origin !== new URL(req.url).origin) return new Response(null, { status: 403 });
  let phase = "body";
  try {
    const raw = await readBatch(req);
    if (typeof raw === "number") return new Response(null, { status: raw });
    phase = "collect";
    const result = await collect(req, raw);
    return new Response(null, { status: result.status });
  } catch (err) {
    console.error("[analytics] 수집 실패", { phase, kind: databaseErrorKind(err) });
    return new Response(null, { status: 500 });
  }
}
