import { z } from "zod";
import { openStore, type AreunStore } from "../modules/areun-store";

type Call = (path: string, body?: unknown) => Promise<unknown>;
const row = z.object({
  orderId: z.string().regex(/^ord_[a-f0-9-]{36}$/),
  sku: z.string(),
  binding: z.string(),
  won: z.int().positive(),
  state: z.string().nullable(),
});
const summary = z.object({ mock: z.literal(false), bindings: z.array(z.string()), unfinished: z.array(row) });
type Bridge = Awaited<ReturnType<typeof openStore>>;

export const simulated = false;
export const billingLabel = "스토어 결제";

type Storage = {
  getItemAsync(key: string): Promise<string | null>;
  setItemAsync(key: string, value: string): Promise<void>;
  deleteItemAsync(key: string): Promise<void>;
};
const ackKey = (id: string) => "areun.store." + id;
export function walletPurchases(
  platform: "ios" | "android",
  call: Call,
  update: () => void,
  randomUUID: () => string,
  storage: Storage,
  module?: AreunStore,
) {
  let bridge: Bridge | undefined;
  let active = true;
  let sequence = 0;
  let pending = false;
  let loading: Promise<string[]> | undefined;

  const connect = async () => {
    const epoch = ++sequence;
    const live = () => active && epoch === sequence;
    const state = summary.parse(await call("/purchases/sync", {}));
    if (!live()) return [];
    const old = bridge;
    bridge = undefined;
    await old?.close();
    if (!live()) return [];
    pending = false;
    const find = (event: { binding: string; sku: string }) => {
      const rows = state.unfinished.filter((x) => x.binding === event.binding && x.sku === event.sku);
      if (rows.length !== 1 || !live()) throw Error("store_mismatch");
      return rows[0].orderId;
    };
    // StoreKit 완료 후 서버 응답 유실 시, 해당 계정의 미완료 주문에 대해서만 재확인한다.
    // 단말 저장소에는 거래 번호만 두고 JWS·구매 토큰은 기록하지 않는다.
    if (platform === "ios") {
      for (const row of state.unfinished) {
        if (row.state !== "granted") continue;
        const key = ackKey(row.orderId);
        const id = await storage.getItemAsync(key);
        if (!live()) return [];
        if (!id) continue;
        await call("/purchases/finish", { orderId: row.orderId, transactionId: id });
        await storage.deleteItemAsync(key);
        if (!live()) return [];
      }
    }
    const next = await openStore(
      {
        realm: "prod",
        platform,
        session: randomUUID(),
        bindings: state.bindings,
        isSignedIn: live,
        async verify(event) {
          if (event.state === "pending") {
            pending = true;
            return;
          }
          const orderId = find(event);
          const result = await call("/purchases/verify", { orderId, proof: event.proof });
          const checked = z.object({ orderId: z.literal(orderId), state: z.string() }).parse(result);
          if (live() && (platform === "android" || checked.state !== "granted")) update();
          return result;
        },
        async finished(event) {
          const orderId = find(event);
          if (!event.transactionId) throw Error("store_mismatch");
          await storage.setItemAsync(ackKey(orderId), event.transactionId);
          if (!live()) return;
          await call("/purchases/finish", { orderId, transactionId: event.transactionId });
          await storage.deleteItemAsync(ackKey(orderId));
          if (live()) update();
        },
        retry() {
          pending = true;
        },
      },
      module,
    );
    if (!live()) {
      await next.close();
      return [];
    }
    bridge = next;
    return pending ? ["pending"] : [];
  };
  const sync = () =>
    (loading ??= connect().finally(() => {
      loading = undefined;
    }));
  return {
    close() {
      active = false;
      void bridge?.close().catch(() => {});
      bridge = undefined;
    },
    sync,
    async products() {
      if (!bridge) await sync();
      return (await bridge?.products()) ?? [];
    },
    async start(orderId: string) {
      // 주문에서 발급한 토큰만 StoreKit/BillingClient에 전달한다.
      const item = row.parse(await call("/orders/" + orderId));
      if (!active || item.orderId !== orderId || item.state !== "pending") throw Error("store_conflict");
      await loading;
      await sync();
      if (!active || !bridge) throw Error("expired");
      const latest = summary.parse(await call("/purchases/sync", {}));
      const eligible = latest.unfinished.some(
        (x) => x.orderId === orderId && x.binding === item.binding && x.sku === item.sku && x.state === null,
      );
      if (!active || !eligible) throw Error("store_conflict");
      const result = await bridge.purchase(item);
      if (result === "cancelled" && active) {
        await call("/purchases/cancel", { orderId });
        return "cancelled";
      }
      if (!active) return "closed";
      const status = row.parse(await call("/orders/" + orderId));
      return status.state === "granted" ? "done" : "pending";
    },
    async resume(id: string) {
      if (!id) throw Error("store_mismatch");
      await sync();
      return "pending";
    },
  };
}
