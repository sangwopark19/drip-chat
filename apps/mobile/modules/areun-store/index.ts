import { z } from "zod";

const sku = z.enum([
  "crown.1000.v1",
  "crown.5000.v1",
  "crown.10000.v1",
  "crown.30000.v1",
  "crown.50000.v1",
  "memory.30d.v1",
]);
const product = z.strictObject({
  sku,
  currency: z.literal("KRW"),
  displayPrice: z.string().min(1),
  won: z.string().regex(/^[1-9]\d{0,8}$/),
});
const notification = z.strictObject({
  session: z.uuid(),
  sku,
  binding: z.string(),
  transactionId: z.string().regex(/^\d+$/).optional(),
  proof: z.string().min(1).max(65_536),
  state: z.enum(["purchased", "pending", "revoked"]),
});
const approval = z.strictObject({
  orderId: z
    .string()
    .regex(/^ord_[a-f0-9-]{36}$/)
    .optional(),
  state: z.literal("granted"),
  finish: z.literal("apple_finish"),
  transactionId: z.string(),
  binding: z.uuid(),
  sku,
});
type Notification = z.infer<typeof notification>;
export type AreunStore = {
  purchase?: (session: string, sku: string, binding: string, won: string) => Promise<unknown>;
  activate: (session: string, bindings: string[]) => Promise<void>;
  products: (session: string) => Promise<unknown[]>;
  unfinished: (session: string) => Promise<unknown[]>;
  addListener: (event: "onStoreTransaction", listener: (row: unknown) => void) => { remove: () => void };
  finishApple?: (session: string, id: string, binding: string, sku: string, action: "apple_finish") => Promise<void>;
  deactivate: (session: string) => Promise<void>;
};

export type StoreOptions = {
  realm: "beta" | "prod";
  finished?: (event: Notification) => Promise<void>;
  platform: "ios" | "android";
  /** 이 로그인 세대의 임시 UUID. 인증 토큰을 전달하지 않는다. */
  session: string;
  bindings: string[];
  isSignedIn: () => boolean;
  /** 원거래 대조와 지급 커밋을 확인한 서버 응답만 반환한다. */
  verify: (event: Notification) => Promise<unknown>;
  retry: () => void;
};

// 개발 지갑에 연결하지 않는다. 앱 기동, 모듈 import, 게스트 세션에서 스토어를 자동 조회하지 않는다.
export async function openStore(options: StoreOptions, module?: AreunStore) {
  const { realm, session, bindings, platform, isSignedIn, verify, retry } = options;
  const ios = platform === "ios";
  if (
    (realm !== "prod" && realm !== "beta") ||
    !isSignedIn() ||
    !z.uuid().safeParse(session).success ||
    (!bindings.length && (!ios || realm !== "prod")) ||
    (ios
      ? bindings.some((token) => !z.uuid().safeParse(token).success)
      : platform !== "android" || bindings.length !== 1 || !/^[a-f0-9]{64}$/.test(bindings[0]))
  ) {
    throw Error("store_disabled");
  }
  const candidate = module ?? (await import("expo")).requireOptionalNativeModule<AreunStore>("AreunStore");
  if (!candidate || !isSignedIn()) throw Error("store_disabled");
  const native = candidate;
  let closed = false;
  const current = () => !closed && isSignedIn();
  const jobs = new Map<string, Promise<void>>();
  const handle = async (row: Notification) => {
    const result = await verify(row);
    if (!current() || !ios || row.state !== "purchased" || !row.transactionId) return;
    const checked = approval.safeParse(result);
    if (
      !checked.success ||
      checked.data.transactionId !== row.transactionId ||
      checked.data.sku !== row.sku ||
      checked.data.binding !== row.binding ||
      !native.finishApple
    )
      throw Error("store_not_verified");
    await native.finishApple(session, row.transactionId, row.binding, row.sku, checked.data.finish);
    if (current()) await options.finished?.(row);
  };
  function receive(input: unknown) {
    const parsed = notification.safeParse(input);
    if (!current() || !parsed.success) return;
    const row = parsed.data;
    if (row.session !== session || !bindings.includes(row.binding) || ios !== !!row.transactionId) return;
    const dedupe = row.state + ":" + (row.transactionId ?? row.proof);
    if (jobs.has(dedupe)) return jobs.get(dedupe);
    const job = handle(row)
      .catch(() => {
        if (current()) retry();
      })
      .finally(() => jobs.delete(dedupe));
    jobs.set(dedupe, job);
    return job;
  }
  const listener = native.addListener("onStoreTransaction", receive);
  async function close() {
    if (closed) return;
    closed = true;
    listener.remove();
    jobs.clear();
    await native.deactivate(session);
  }
  async function sync() {
    if (!current()) return;
    const rows = await native.unfinished(session);
    await Promise.all(rows.map(receive));
  }
  try {
    await native.activate(session, bindings);
    if (!current()) throw Error("expired");
    await sync();
  } catch (error) {
    await close();
    throw error;
  }
  return {
    close,
    sync,
    async purchase(item: { sku: string; binding: string; won: number }) {
      if (!current() || realm !== "prod" || !native.purchase || !bindings.includes(item.binding))
        throw Error("store_disabled");
      const id = sku.parse(item.sku);
      const price = z.int().positive().parse(item.won);
      const result = await native.purchase(session, id, item.binding, String(price));
      if (!current()) throw Error("expired");
      const state = z.object({ state: z.string() }).parse(result).state;
      if (state === "cancelled") return "cancelled";
      if (state === "purchased") await receive(result);
      return "pending";
    },
    products: async () => {
      if (!current()) return [];
      const items = await native.products(session);
      return current() ? z.array(product).max(6).parse(items) : [];
    },
  };
}

// 기존 모듈 단위 시험의 진입점. 운영은 openStore에 prod를 명시한다.
export type SandboxOptions = StoreOptions & { realm: "beta" };
export const openSandboxStore = openStore;
