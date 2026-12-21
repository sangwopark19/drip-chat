import "server-only";
import { createHash, createHmac, randomUUID } from "node:crypto";
import { and, desc, eq, gt, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { characters, chatRooms, guestChats, messages, user } from "@/db/schema";
import { notBlockedWork } from "@/lib/access/blocks";
import { classifyRoom } from "@/lib/access/rooms";
import { isSuspended } from "@/lib/moderation-options";
import type { Executor } from "@/lib/points";
import { listableWhere, type CharacterWithMeta } from "@/lib/queries/characters";
import { AD_START, AD_WORK, GUEST_LIMIT, GUEST_TTL, isScene, type AdScene, type GuestView } from "./scenes";

export const GUEST_COOKIE = "areun-guest";
export const digest = (token: string) => createHash("sha256").update(token).digest("hex");
type Trial = typeof guestChats.$inferSelect;

export function guestEligible(c: CharacterWithMeta) {
  return c.id === AD_WORK && c.visibility === "public" && c.status === "published" && c.moderation === "ok"
    && c.reviewStatus === "approved" && !c.isAdult && c.scenarios.some(s => s.id === AD_START);
}

export async function guestByOwner(token?: string) {
  if (!token) return;
  const [row] = await db.select().from(guestChats).where(and(
    eq(guestChats.ownerHash, digest(token)), gt(guestChats.expiresAt, new Date()), isNull(guestChats.roomId),
  ));
  return row;
}

export function guestView(row?: Trial): GuestView | null {
  if (!row || !isScene(row.scene) || row.roomId) return null;
  return { id: row.id, scene: row.scene, turns: row.turns.map(({ text, answer }) => ({ text, answer })) };
}

// URL에는 조회·이관 권한이 없는 번호만 넣는다. 외부 브라우저에서는 원래 브라우저에서 본 번호가 추가로 필요하다.
export function recoveryCode(id: string, secret: string) {
  const value = createHmac("sha256", secret).update("guest-transfer:" + id).digest().readUInt32BE();
  return String(value % 100_000_000).padStart(8, "0");
}

export async function createGuest(token: string, scene: AdScene) {
  const [row] = await db.insert(guestChats).values({
    ownerHash: digest(token), scene, expiresAt: new Date(Date.now() + GUEST_TTL * 1000),
  }).returning();
  return row;
}

function generating(row: Trial) {
  return row.pending && row.pendingUntil && row.pendingUntil > new Date();
}

// 공급자 호출 동안 행 잠금을 잡지 않는다. 기한이 지난 요청의 늦은 답변은 저장할 수 없다.
export async function reserveTurn(token: string, id: string, scene: AdScene, expected: number) {
  return db.transaction(async tx => {
    const [row] = await tx.select().from(guestChats).where(and(
      eq(guestChats.id, id), eq(guestChats.ownerHash, digest(token)), gt(guestChats.expiresAt, new Date()), isNull(guestChats.roomId),
    )).for("update");
    if (!row) return { error: "expired" } as const;
    if (row.turns.length >= GUEST_LIMIT) return { error: "limit" } as const;
    if (generating(row)) return { error: "busy" } as const;
    if (row.turns.length !== expected || (expected && scene !== row.scene)) return { error: "changed" } as const;
    const pending = randomUUID();
    await tx.update(guestChats).set({ scene, pending, pendingUntil: new Date(Date.now() + 90_000) }).where(eq(guestChats.id, id));
    return { pending, turns: row.turns } as const;
  });
}

export async function finishTurn(id: string, pending: string, turn?: Trial["turns"][number]) {
  const [row] = await db.update(guestChats).set({
    pending: null, pendingUntil: null,
    ...(turn && { turns: sql`${guestChats.turns} || ${JSON.stringify([turn])}::jsonb` }),
  }).where(and(eq(guestChats.id, id), eq(guestChats.pending, pending), gt(guestChats.expiresAt, new Date()),
    isNull(guestChats.roomId), sql`jsonb_array_length(${guestChats.turns}) < ${GUEST_LIMIT}`,
    turn ? sql`exists(select 1 from ${characters} where ${characters.id} = ${AD_WORK} and ${listableWhere(null)}
      and ${characters.scenarios} @> ${JSON.stringify([{ id: AD_START }])}::jsonb)` : undefined,
  )).returning();
  return guestView(row);
}

async function memberWork(tx: Executor, uid: string) {
  const [account] = await tx.select().from(user).where(eq(user.id, uid)).for("update");
  if (!account || account.deletionRequestedAt || isSuspended(account)) return null;
  const [work] = await tx.select().from(characters).where(and(
    eq(characters.id, AD_WORK), listableWhere(null), notBlockedWork(uid),
  )).for("share");
  const index = work?.scenarios.findIndex(s => s.id === AD_START);
  return index >= 0 ? { index, model: work.recommendedModel, joined: account.createdAt } : null;
}

type Admission = { scene: AdScene } | { id: string; token?: string; verifiedCode?: boolean };
type Result = { error: "expired" | "blocked" | "code" | "busy" } | { roomId: string; first?: boolean; membership?: "new" | "existing" };

/** 1개 계정에 한 번만 옮긴다. 재시도는 소유자가 같은 경우만 기존 방으로, 이미 있던 일반 방에는 덧붙이지 않는다. */
export async function enterAdRoom(uid: string, admission: Admission): Promise<Result> {
  return db.transaction(async tx => {
    const target = await memberWork(tx, uid);
    if (!target) return { error: "blocked" };
    let scene: AdScene;
    let guest: Trial | undefined;
    if ("id" in admission) {
      [guest] = await tx.select().from(guestChats).where(and(
        eq(guestChats.id, admission.id), gt(guestChats.expiresAt, new Date()),
      )).for("update");
      if (!guest || !isScene(guest.scene)) return { error: "expired" };
      if (guest.roomId) {
        const [room] = await tx.select({ roomId: chatRooms.id }).from(chatRooms)
          .where(and(eq(chatRooms.id, guest.roomId), eq(chatRooms.userId, uid)));
        return room ?? { error: "expired" };
      }
      if ((!admission.token || guest.ownerHash !== digest(admission.token)) && !admission.verifiedCode) return { error: "code" };
      if (generating(guest)) return { error: "busy" };
      scene = guest.scene;
    } else {
      scene = admission.scene;
      const [room] = await tx.select({ roomId: chatRooms.id }).from(chatRooms)
        .where(and(eq(chatRooms.userId, uid), eq(chatRooms.characterId, AD_WORK), eq(chatRooms.adScene, scene)))
        .orderBy(desc(chatRooms.lastMessageAt)).limit(1);
      if (room) return room;
    }
    const turns = guest?.turns ?? [];
    const [prior] = turns.length ? await tx.select({ id: messages.id }).from(messages)
      .innerJoin(chatRooms, eq(chatRooms.id, messages.roomId))
      .where(and(eq(chatRooms.userId, uid), eq(messages.role, "user"))).limit(1) : [];
    // 한 트랜잭션의 now()가 같아서 순서가 섞이지 않도록 이관 순서를 밀리초로 구분한다.
    const [room] = await tx.insert(chatRooms).values({
      userId: uid, characterId: AD_WORK, adScene: scene, scenarioIndex: target.index,
      modelId: target.model, messageCount: turns.length * 2, guestTurns: guest ? turns.length : null,
    }).returning();
    if (turns.length) {
      const order = (i: number) => new Date(room.createdAt.getTime() + i + 1);
      await tx.insert(messages).values(turns.flatMap(({ text, answer, model }, i) => [
        { id: randomUUID(), roomId: room.id, role: "user", content: text, createdAt: order(i * 2) },
        { id: randomUUID(), roomId: room.id, role: "assistant", content: answer, modelId: model, createdAt: order(i * 2 + 1) },
      ]));
      await tx.update(chatRooms).set({ lastMessageAt: order(turns.length * 2 - 1) }).where(eq(chatRooms.id, room.id));
    }
    // 광고 도입은 별도 앱 심사 전이므로 웹에서만 연다.
    await classifyRoom(tx, room.id, false);
    if (guest) await tx.update(guestChats).set({ roomId: room.id, turns: [], pending: null, pendingUntil: null })
      .where(eq(guestChats.id, guest.id));
    const membership = guest && turns.length
      ? target.joined.getTime() >= guest.expiresAt.getTime() - GUEST_TTL * 1000 ? "new" : "existing"
      : undefined;
    return { roomId: room.id, first: !!turns.length && !prior, membership };
  });
}
