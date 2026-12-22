import { z } from "zod";

const meta = { v: z.literal(1), requestId: z.string().min(1) };
export const failure = z.object({
  ...meta,
  error: z.object({
    code: z.string().min(1),
    retryable: z.boolean(),
    field: z.string().optional(),
    next: z.string().optional(),
  }),
});
export function result<T extends z.ZodType>(schema: T) {
  return z.union([failure, z.object({ ...meta, data: schema })]);
}
export const generationId = z.string().regex(/^g-[\w-]{8,64}$/);
export const position = z.object({ messageId: z.string(), offset: z.int(), seq: z.int().nonnegative() });
export const positionUpdate = position
  .extend({ readSeq: z.int().nonnegative(), positionRev: z.int().nonnegative().optional(), foreground: z.boolean() })
  .strict();
export const recent = z.object({
  items: z.array(
    z.object({
      roomId: z.uuid(),
      title: z.string(),
      position: position.nullable(),
      activeGeneration: z.string().nullable(),
    }),
  ),
});
const turnBase = { generationId, contextRev: z.int().nonnegative(), withImage: z.literal(false).default(false) };
export const turn = z.discriminatedUnion("kind", [
  z.strictObject({
    ...turnBase,
    kind: z.literal("submit"),
    message: z.strictObject({ id: z.uuid(), text: z.string().trim().min(1).max(2000) }),
  }),
  z.strictObject({ ...turnBase, kind: z.literal("continue") }),
  z.strictObject({
    ...turnBase,
    kind: z.literal("regenerate"),
    target: z.string().min(1).max(128),
    direction: z.string().trim().max(300).optional(),
  }),
]);
export type Turn = z.output<typeof turn>;
export const session = z.object({
  access: z.string().min(1),
  refresh: z.string().optional(),
  installProof: z.string().optional(),
  revokeToken: z.string().optional(),
  scope: z.enum(["guest", "member", "withdrawal"]),
  epoch: z.int(),
  expiresAt: z.string(),
});
export const topics = z.enum(["chat_memory", "image", "voice", "ad", "night"]);
export const consents = z.object({
  items: z.array(
    z.object({
      topic: topics,
      manifestHash: z.string(),
      action: z.enum(["allow", "refuse", "revoke"]).nullable(),
      rev: z.int(),
      recipients: z.array(z.string()),
      fields: z.array(z.string()),
      purposes: z.array(z.string()),
    }),
  ),
});
export const profile = z.object({
  minAge: z.union([z.literal(15), z.literal(19)]).default(15),
  band: z.enum(["under15", "15_18", "19_plus"]).nullable(),
  rev: z.int(),
  canAct: z.boolean(),
});
// 앱은 독자 잔액과 주문·탈퇴에 필요한 항목만 교환한다. 웹 지갑을 통째로 전달하지 않는다.
const count = z.int().nonnegative();
const store = z.enum(["apple", "play"]);
export const crownValidity = z.strictObject({
  sources: z.strictObject({ web: count, apple: count, play: count, playLegacy: count }),
  extendable: count,
  lots: z.array(z.strictObject({
    origin: z.enum(["web", "play"]), remaining: count, until: z.iso.date(), next: z.iso.date().nullable(),
  })),
});
export const readerWallet = z.strictObject({
  mock: z.boolean(),
  paid: count,
  bonus: count,
  dev: count,
  canOrder: z.boolean(),
  memoryUntil: z.iso.datetime().nullable(),
  bindings: z.array(z.string()),
  history: z.array(z.strictObject({
    orderId: z.string(), paid: count, won: count, refunded: count, store,
    createdAt: z.iso.datetime(), status: z.string(),
  })),
  unfinished: z.array(z.strictObject({
    orderId: z.string(), sku: z.string(), won: count, binding: z.string(),
    state: z.string().nullable(), finish: z.string().nullable(),
  })),
});
export const withdrawalInfo = z.strictObject({
  paid: count,
  bonus: count,
  dev: count,
  expired: count,
  requestedAt: z.iso.datetime().nullable(),
  deadline: z.iso.datetime(),
  contactEmail: z.string(),
  passes: z.array(z.strictObject({ kind: z.string(), startsAt: z.iso.datetime(), expiresAt: z.iso.datetime() })),
  orders: z.array(z.strictObject({ orderId: z.string(), state: z.string(), refundHelp: store.or(z.literal("support")) })),
});
// 빌드 4까지는 추가 필드를 거부한다. 환불 조정으로 잔액이 음수일 수도 있다.
export const withdrawalInfoV2 = withdrawalInfo.extend({ stars: z.int() });

const base = { ...meta, id: z.string().min(1).max(64), epoch: z.int(), nonce: z.string().min(16).max(128) };
const { id, epoch, nonce, v } = base;
const bridge = z.discriminatedUnion("type", [
  z.strictObject({ id, epoch, nonce, v, type: z.literal("READY"), payload: z.strictObject({ version: z.literal(1) }) }),
  z.strictObject({ id, epoch, nonce, v, type: z.literal("RENEW_VIEW"), payload: z.strictObject({}) }),
  z.strictObject({ id, epoch, nonce, v, type: z.literal("OPEN_ROOM"), payload: z.strictObject({ roomId: z.uuid() }) }),
  z.strictObject({ id, epoch, nonce, v, type: z.literal("NAV_BACK"), payload: z.strictObject({}) }),
  z.strictObject({
    id,
    epoch,
    nonce,
    v,
    type: z.literal("LOGIN"),
    payload: z.strictObject({ intent: z.string().regex(/^[A-Za-z0-9_-]{43}$/).optional() }),
  }),
]);
export function bridgeReceiver(origin: string, expectedNonce: string, expectedEpoch: number) {
  const seen = new Set<string>();
  return (url: string, raw: string) => {
    if (url !== origin + "/m/bootstrap" || raw.length > 8192 || seen.size >= 1024) return null;
    try {
      if (encodeURIComponent(raw).replace(/%../g, ".").length > 8192) return null;
      const msg = bridge.parse(JSON.parse(raw));
      if (msg.epoch !== expectedEpoch || msg.nonce !== expectedNonce || seen.has(msg.id)) return null;
      seen.add(msg.id);
      return msg;
    } catch {
      return null;
    }
  };
}
