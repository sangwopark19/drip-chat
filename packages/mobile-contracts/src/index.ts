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
      art: z.object({workId:z.uuid(),id:z.uuid()}).optional(),
      title: z.string(),
      position: position.nullable(),
      activeGeneration: z.string().nullable(),
      // 채팅 목록에 웹처럼 장면 이름과 마지막 한 줄을 보인다. 앱 검사를 통과한 메시지만 온다.
      scene: z.string().optional(),
      lastAt: z.iso.datetime().optional(),
      last: z.object({ line: z.string(), quoted: z.boolean(), mine: z.boolean() }).optional(),
    }),
  ),
});
/** 한 요청으로 지우는 방의 최대 개수. 앱은 더 많이 고르면 나눠 보낸다. */
export const ROOM_REMOVAL_MAX = 200;
/** 채팅 목록의 편집에서 고른 방 */
export const roomRemoval = z.strictObject({ ids: z.array(z.uuid()).min(1).max(ROOM_REMOVAL_MAX) });
const turnBase = {
  generationId,
  contextRev: z.int().nonnegative(),
  withImage: z.literal(false).default(false),
  // 화면이 출석 무료 답변으로 보여 준 요청. 남은 횟수가 없으면 차감하지 않고 거절한다. 이 값이 없던 화면의 요청도 그대로 받는다.
  freeReply: z.boolean().optional(),
};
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
  // 마이 화면의 이름과 로그인 주소. 이 값을 모르는 서버에서는 비어 있다.
  name: z.string().optional(),
  email: z.string().optional(),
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

// 출석과 무료 답변. 지갑 응답은 이미 설치된 앱이 추가 필드를 거부하므로 따로 조회한다. 보상·횟수는 모두 서버의 운영 설정에서 온다.
export const attendance = z.object({
  /** ready: 오늘 첫 대화를 보내면 출석된다, verify: 이메일 인증이 먼저다, off: 대화 출석을 운영하지 않는다 */
  state: z.enum(["done", "ready", "verify", "off"]),
  /** 오늘 받은(done) 또는 받을 크라운 */
  reward: count,
  /** 보상 크라운을 쓸 수 있는 날 수 */
  days: count,
  stamps: z.object({ filled: count, total: count, bonuses: z.array(z.object({ day: count, bonus: count })) }).nullable(),
  next: z.object({ inDays: count, day: count, bonus: count }).nullable(),
  /** own: 앱의 기본 대화 모델이 무료 답변 모델이라 따로 고르지 않아도 된다 */
  free: z.object({ name: z.string(), limit: count, left: count, ready: z.boolean(), own: z.boolean() }).nullable(),
});
export type Attendance = z.output<typeof attendance>;

const base = { ...meta, id: z.string().min(1).max(64), epoch: z.int(), nonce: z.string().min(16).max(128) };
const { id, epoch, nonce, v } = base;
const bridge = z.discriminatedUnion("type", [
  z.strictObject({ id, epoch, nonce, v, type: z.literal("PANEL"), payload: z.strictObject({ open: z.boolean() }) }),
  z.strictObject({ id, epoch, nonce, v, type: z.literal("EXPLORE"), payload: z.strictObject({ detail: z.boolean(), ranking: z.boolean() }) }),
  z.strictObject({ id, epoch, nonce, v, type: z.literal("READY"), payload: z.strictObject({ version: z.literal(1) }) }),
  z.strictObject({ id, epoch, nonce, v, type: z.literal("RENEW_VIEW"), payload: z.strictObject({}) }),
  // 첫 화면을 그렸다. 앱은 이때 네이티브 뼈대 화면을 걷는다. 이전 앱은 모르는 메시지로 버린다.
  z.strictObject({ id, epoch, nonce, v, type: z.literal("PAINTED"), payload: z.strictObject({}) }),
  // 창을 열어 바탕이 어두워졌다. 앱은 웹 화면 밖의 상태 표시줄 자리도 함께 어둡게 한다. 가운데 창이면 아래쪽도 덮는다.
  z.strictObject({ id, epoch, nonce, v, type: z.literal("SHADE"), payload: z.strictObject({ top: z.boolean(), bottom: z.boolean() }) }),
  // 대화 글자 크기를 바꿨다. 웹 화면은 저장 공간이 없어 앱이 기억했다가 다음 INIT의 size로 돌려준다.
  z.strictObject({ id, epoch, nonce, v, type: z.literal("TEXT_SIZE"), payload: z.strictObject({ size: z.enum(["sm", "md", "lg"]) }) }),
  // 탐색 머리의 종 버튼. 알림함은 네이티브 화면이라 앱이 연다. 이전 앱은 모르는 메시지로 버리고, 웹 화면도 그 앱에는 버튼을 그리지 않는다.
  z.strictObject({ id, epoch, nonce, v, type: z.literal("INBOX"), payload: z.strictObject({}) }),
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
