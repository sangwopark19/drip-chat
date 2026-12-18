import { z } from "zod";

type Call = (path: string, body?: unknown) => Promise<unknown>;
type Status = "done" | "pending" | "restricted" | "closed";
const orderId = z.string().regex(/^ord_[a-f0-9-]{36}$/);
const receipt = z.object({ orderId, proof: z.string().min(1).max(4096) });
const outcome = z.object({
  orderId,
  state: z.enum(["granted", "revoked", "pending", "review"]),
  finish: z.enum(["apple_finish", "play_consume", "play_acknowledge", "none", "done"]),
});
const unfinished = z.object({
  mock: z.literal(true),
  unfinished: z.array(z.object({ orderId, state: outcome.shape.state.nullable() })).max(20),
});

/** 개발 빌드용 결제 이벤트 처리기. 영수증은 메모리에서만 확인하며 기기 저장소에 남기지 않는다. */
export function trialPurchases(platform: "ios" | "android", call: Call) {
  let closed = false;
  const running = new Map<string, Promise<Status>>();
  function run(id: string, work: () => Promise<Status>): Promise<Status> {
    if (closed) return Promise.resolve("closed");
    const active = running.get(id);
    if (active) return active;
    const job = work().finally(() => running.delete(id));
    running.set(id, job);
    return job;
  }
  async function finish(id: string, input: unknown): Promise<Status> {
    if (closed) return "closed";
    const data = outcome.parse(input);
    if (data.orderId !== id || data.state === "revoked" || data.state === "review") return "restricted";
    if (data.state !== "granted") return "pending";
    if (data.finish === "done") return "done";
    if (
      platform === "ios"
        ? data.finish !== "apple_finish"
        : data.finish !== "play_consume" && data.finish !== "play_acknowledge"
    )
      return "restricted";
    // 실제 기기 API와는 분리된 로컬 확인이다. Play 소비와 기간 승인은 서버만 담당한다.
    const result = outcome.parse(await call("/purchases/finish", { orderId: id }));
    if (closed) return "closed";
    if (result.orderId !== id || result.state !== "granted") return "restricted";
    return result.finish === "done" ? "done" : "pending";
  }
  async function verify(id: string, input: unknown): Promise<Status> {
    if (closed) return "closed";
    const message = receipt.parse(input);
    if (message.orderId !== id) return "restricted";
    return finish(id, await call("/purchases/verify", message));
  }
  function start(id: string) {
    orderId.parse(id);
    return run(id, async () => verify(id, await call("/purchases/mock", { orderId: id })));
  }
  function resume(id: string) {
    orderId.parse(id);
    return run(id, async () => finish(id, await call("/orders/" + id)));
  }
  function receive(input: unknown) {
    const message = receipt.parse(input);
    return run(message.orderId, () => verify(message.orderId, message));
  }
  async function sync() {
    if (closed) return [];
    const state = unfinished.parse(await call("/purchases/sync", {}));
    const results: Status[] = [];
    const ids = new Set<string>();
    for (const row of state.unfinished) {
      if (closed) break;
      if (ids.has(row.orderId)) continue;
      ids.add(row.orderId);
      // 주문서만 있고 구매 대기 이벤트를 받지 못했다면 사용자 확인을 기다린다.
      if (row.state !== "pending" && row.state !== "granted") continue;
      try {
        results.push(await (row.state === "granted" ? resume(row.orderId) : start(row.orderId)));
      } catch {
        // 한 거래가 대조에 실패해도 다른 거래는 계속 복구한다.
        results.push("pending");
      }
    }
    return results;
  }
  return {
    start,
    receive,
    resume,
    sync,
    close: () => {
      closed = true;
      running.clear();
    },
  };
}

export const simulated = true;
export const billingLabel = "모의 결제 전용 · 실제로 청구되는 금액은 없어요.";
export const walletPurchases = trialPurchases;
