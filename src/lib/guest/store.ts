import "server-only";
import { createHash, createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { and, asc, count, desc, eq, gt, isNotNull, isNull, lte, or, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { characters, chatRooms, guestChats, messages, user } from "@/db/schema";
import { notBlockedWork } from "@/lib/access/blocks";
import { decodeSpeakerMarks } from "@/lib/cast-format";
import { classifyRoom } from "@/lib/access/rooms";
import { readWork } from "@/lib/access/works";
import { openingUnlocks } from "@/lib/chat/opening-unlocks";
import { isSuspended } from "@/lib/moderation-options";
import type { Executor } from "@/lib/points";
import { faceImageUrl, listableWhere } from "@/lib/queries/characters";
import { GUEST_PASS_FORMAT, GUEST_PASS_TTL } from "./pass";
import { AD_START, AD_WORK, GUEST_CONTINUE, GUEST_LIMIT, GUEST_TTL, guestPath, isScene, sceneStart, trialPath, type AdScene, type GuestView } from "./scenes";

export const GUEST_COOKIE = "areun-guest";
export const digest = (token: string) => createHash("sha256").update(token).digest("hex");
type Trial = typeof guestChats.$inferSelect;

/**
 * 체험 하나의 키. 광고 도입은 쿠키 해시를 그대로 쓰고, 작품의 시작 장면으로 연 체험은 뒤에 작품 ID를 붙인다.
 * 쿠키 해시만으로 광고 체험을 찾는 이전 코드로 되돌려도 다른 체험이 섞이지 않는다.
 */
const trialKey = (token: string, workId: string, scene: string) => digest(token) + (isScene(scene) ? "" : ":" + workId);
const browserOf = (key: string) => key.split(":")[0];

/** 아직 가입한 계정으로 옮기지 않은 유효한 체험 */
const live = (owner: SQL | undefined) => and(owner, gt(guestChats.expiresAt, new Date()), isNull(guestChats.roomId));
/** 한 브라우저의 모든 체험. 식은 guest_chats_browser_idx와 같아야 한다. */
const inBrowser = (hash: string | SQL) => sql`split_part(${guestChats.ownerHash}, ':', 1) = ${hash}`;
const ownedBy = (token: string) => inBrowser(digest(token));

function left(rows: Pick<Trial, "turns">[]) {
  return Math.max(0, GUEST_LIMIT - rows.reduce((used, row) => used + row.turns.length, 0));
}

function toView(row: Trial, rows: Pick<Trial, "turns">[]): GuestView {
  const next = row.turns.at(-1)?.next;
  return {
    id: row.id, work: row.characterId, scene: row.scene, left: left(rows),
    turns: row.turns.map(({ text, answer, adult }) => ({ text, answer, ...(adult && { adult }) })),
    ...(next && { next }),
  };
}

/**
 * 이 브라우저에 남은 무료 답변과 이 작품에서 하던 체험. 답변을 받기 전의 빈 체험은 돌려주지 않는다.
 * busy는 이 작품의 답변을 지금 쓰고 있는지다 (reserveTurn의 예약). 첫 답변을 쓰는 중이면 view 없이 busy만 참이다.
 */
export async function guestState(token: string | undefined, workId: string): Promise<{ view: GuestView | null; left: number; busy: boolean }> {
  const rows = token ? await db.select().from(guestChats).where(live(ownedBy(token))) : [];
  // 되돌렸다가 다시 올리면 한 작품에 광고 체험과 일반 체험이 함께 있을 수 있다. 더 많이 나눈 대화를 잇는다.
  const [row] = rows.filter(r => r.characterId === workId && r.turns.length)
    .sort((a, b) => b.turns.length - a.turns.length || a.id.localeCompare(b.id));
  return { view: row ? toView(row, rows) : null, left: left(rows), busy: rows.some(r => r.characterId === workId && Boolean(generating(r))) };
}

/** 홈·채팅·마이에서 이어 갈 가장 최근 체험. 지금도 공개 목록에 있는 작품만 보여 주고 대화 내용은 돌려주지 않는다. save는 가입한 뒤 이 대화를 여는 주소다. */
export async function guestResume(token: string | undefined) {
  if (!token) return null;
  const rows = await db.select({
    id: guestChats.id, turns: guestChats.turns, scene: guestChats.scene, expiresAt: guestChats.expiresAt,
    work: characters.id, name: characters.name, imageUrl: faceImageUrl, open: sql<boolean>`${listableWhere(null)}`,
  }).from(guestChats).leftJoin(characters, eq(characters.id, guestChats.characterId))
    .where(live(ownedBy(token))).orderBy(desc(guestChats.expiresAt));
  const row = rows.find(r => r.turns.length && r.open && r.work);
  return row ? { path: trialPath(row.work!, sceneStart(row.scene)), save: guestPath(row.id), name: row.name!, imageUrl: row.imageUrl, left: left(rows) } : null;
}

/** 이어받기 표와 이어가기 번호는 이 브라우저가 시작한 체험에만 준다. */
export async function ownsGuest(token: string | undefined, id: string) {
  if (!token) return false;
  const rows = await db.select({ id: guestChats.id }).from(guestChats).where(live(and(ownedBy(token), eq(guestChats.id, id))));
  return rows.length > 0;
}

/** 로그인 화면에서 어떤 작품의 대화를 저장하는지 안내한다. 대화 내용은 돌려주지 않는다. */
export async function guestWork(id: string) {
  const [row] = await db.select({ characterId: guestChats.characterId, scene: guestChats.scene }).from(guestChats)
    .where(and(eq(guestChats.id, id), gt(guestChats.expiresAt, new Date())));
  return row ?? null;
}

const passSignature = (id: string, expires: string, secret: string) =>
  createHmac("sha256", secret).update(`guest-pass:${id}:${expires}`).digest();

/** 이 체험 하나만 옮길 수 있는 표. 로그인 권한은 없고, 옮긴 뒤에는 enterTrialRoom이 다른 계정을 막는다. */
export function guestPass(id: string, secret: string, now = Date.now()) {
  const expires = (Math.floor(now / 1000) + GUEST_PASS_TTL).toString(36);
  return expires + "." + passSignature(id, expires, secret).toString("base64url");
}

/** 표가 이 체험의 것이고 만료 전이면 발급한 시각을 돌려준다. */
export function guestPassIssued(id: string, pass: string | undefined, secret: string, now = Date.now()) {
  const [, expires, signature] = GUEST_PASS_FORMAT.exec(pass ?? "") ?? [];
  if (!expires || !timingSafeEqual(Buffer.from(signature, "base64url"), passSignature(id, expires, secret))) return null;
  const until = parseInt(expires, 36) * 1000;
  return until > now ? new Date(until - GUEST_PASS_TTL * 1000) : null;
}

/** 표 없이 다른 브라우저로 옮겼거나 표가 만료됐을 때 쓰는 예비 번호. 원래 브라우저에서만 볼 수 있고 주소에는 넣지 않는다. */
export function recoveryCode(id: string, secret: string) {
  const value = createHmac("sha256", secret).update("guest-transfer:" + id).digest().readUInt32BE();
  return String(value % 100_000_000).padStart(8, "0");
}

export async function createGuest(token: string, workId: string, scene: string): Promise<GuestView> {
  const ownerHash = trialKey(token, workId, scene);
  return db.transaction(async tx => {
    // 만료됐거나 이미 계정으로 옮긴 체험이 정리되기 전이면 자리를 비운다.
    await tx.delete(guestChats).where(and(eq(guestChats.ownerHash, ownerHash),
      or(lte(guestChats.expiresAt, new Date()), isNotNull(guestChats.roomId))));
    await tx.insert(guestChats).values({
      ownerHash, characterId: workId, scene, expiresAt: new Date(Date.now() + GUEST_TTL * 1000),
    }).onConflictDoNothing();
    const rows = await tx.select().from(guestChats).where(live(ownedBy(token)));
    return toView(rows.find(r => r.ownerHash === ownerHash)!, rows);
  });
}

function generating(row: Trial) {
  return row.pending && row.pendingUntil && row.pendingUntil > new Date();
}

// 공급자 호출 동안 행 잠금을 잡지 않는다. 기한이 지난 요청의 늦은 답변은 저장할 수 없다.
// 횟수를 작품들이 나눠 쓰므로 이 브라우저의 체험을 모두 잠그고, 답변도 한 번에 하나만 만든다.
export async function reserveTurn(token: string, { id, work, scene }: Pick<GuestView, "id" | "work" | "scene">, expected: number) {
  return db.transaction(async tx => {
    const rows = await tx.select().from(guestChats).where(live(ownedBy(token))).orderBy(asc(guestChats.id)).for("update");
    const row = rows.find(r => r.id === id && r.characterId === work);
    if (!row) return { error: "expired" } as const;
    if (!left(rows)) return { error: "limit" } as const;
    if (rows.some(generating)) return { error: "busy" } as const;
    // 다른 탭에서 같은 작품의 대화를 먼저 시작했으면 빈 체험에 새 대화를 만들지 않는다.
    const started = !expected && rows.some(r => r.characterId === work && r.turns.length);
    if (started || row.turns.length !== expected || (expected && scene !== row.scene) || row.ownerHash !== trialKey(token, work, scene))
      return { error: "changed" } as const;
    const pending = randomUUID();
    // 다른 작품에 만료된 예약이 있을 때만 정리한다. 현재 행은 아래에서 바로 교체한다.
    if (rows.some(r => r.id !== id && r.pending)) {
      await tx.update(guestChats).set({ pending: null, pendingUntil: null }).where(live(ownedBy(token)));
    }
    await tx.update(guestChats).set({ scene, pending, pendingUntil: new Date(Date.now() + 90_000) }).where(eq(guestChats.id, id));
    return { pending, turns: row.turns } as const;
  });
}

export async function finishTurn(id: string, pending: string, turn?: Trial["turns"][number]) {
  const [row] = await db.update(guestChats).set({
    pending: null, pendingUntil: null,
    ...(turn && { turns: sql`${guestChats.turns} || ${JSON.stringify([turn])}::jsonb` }),
  }).where(and(live(eq(guestChats.id, id)), eq(guestChats.pending, pending),
    sql`jsonb_array_length(${guestChats.turns}) < ${GUEST_LIMIT}`,
    turn ? sql`exists(select 1 from ${characters} where ${characters.id} = ${guestChats.characterId} and ${listableWhere(null)}
      and ${characters.scenarios} @> jsonb_build_array(jsonb_build_object('id',
        case when ${guestChats.scene} in ('wish', 'box') then ${AD_START} else ${guestChats.scene} end)))` : undefined,
  )).returning();
  if (!row) return null;
  const rows = await db.select({ turns: guestChats.turns }).from(guestChats).where(live(inBrowser(browserOf(row.ownerHash))));
  return toView(row, rows);
}

/** 이 브라우저의 체험 하나. 다음 답장을 만들 때 대화 내용과 남은 횟수를 읽는다. */
export async function guestTrial(token: string, id: string) {
  const rows = await db.select().from(guestChats).where(live(ownedBy(token)));
  const row = rows.find(r => r.id === id);
  return row ? { work: row.characterId, scene: row.scene, turns: row.turns, left: left(rows) } : null;
}

/**
 * count번째 답변 뒤에 고를 답장을 그 턴에 적는다. 그사이 대화가 이어졌거나 다른 요청이 먼저 적었으면 바꾸지 않는다.
 * 답변 수를 바꾸지 않으므로 무료 횟수와 상관없다.
 */
export async function saveNext(token: string, id: string, count: number, next: string[]) {
  const rows = await db.update(guestChats).set({
    turns: sql`jsonb_set(${guestChats.turns}, ${`{${count - 1},next}`}::text[], ${JSON.stringify(next)}::jsonb)`,
  }).where(and(live(and(ownedBy(token), eq(guestChats.id, id))),
    sql`jsonb_array_length(${guestChats.turns}) = ${count}`,
    sql`not jsonb_exists(${guestChats.turns} -> ${count - 1}::int, 'next')`,
  )).returning({ id: guestChats.id });
  return rows.length > 0;
}

async function memberWork(tx: Executor, uid: string, workId: string, scene: string) {
  const [work] = await tx.select().from(characters).where(and(
    eq(characters.id, workId), listableWhere(null), notBlockedWork(uid),
  )).for("share");
  const index = work?.scenarios.findIndex(s => s.id === sceneStart(scene)) ?? -1;
  return index >= 0 ? { ...work, index } : null;
}

type Admission = { scene: AdScene } | { id: string; token?: string; verifiedCode?: boolean };
type Result = { error: "expired" | "blocked" | "code" | "busy" } | { roomId: string; first?: boolean; membership?: "new" | "existing" };

/** 1개 계정에 한 번만 옮긴다. 재시도는 소유자가 같은 경우만 기존 방으로, 이미 있던 일반 방에는 덧붙이지 않는다. */
export async function enterTrialRoom(uid: string, admission: Admission): Promise<Result> {
  return db.transaction(async tx => {
    const [account] = await tx.select().from(user).where(eq(user.id, uid)).for("update");
    if (!account || account.deletionRequestedAt || isSuspended(account)) return { error: "blocked" };
    let guest: Trial | undefined;
    if ("id" in admission) {
      [guest] = await tx.select().from(guestChats).where(and(
        eq(guestChats.id, admission.id), gt(guestChats.expiresAt, new Date()),
      )).for("update");
      if (!guest) return { error: "expired" };
    }
    const scene = "id" in admission ? guest!.scene : admission.scene;
    const work = await memberWork(tx, uid, guest?.characterId ?? AD_WORK, scene);
    if (!work) return { error: "blocked" };
    if ("id" in admission && guest) {
      if (guest.roomId) {
        const [room] = await tx.select({ roomId: chatRooms.id }).from(chatRooms)
          .where(and(eq(chatRooms.id, guest.roomId), eq(chatRooms.userId, uid), eq(chatRooms.adminTest, account.role === "admin")));
        return room ?? { error: "expired" };
      }
      if ((!admission.token || browserOf(guest.ownerHash) !== digest(admission.token)) && !admission.verifiedCode) return { error: "code" };
      if (generating(guest)) return { error: "busy" };
    } else {
      const [room] = await tx.select({ roomId: chatRooms.id }).from(chatRooms)
        .where(and(eq(chatRooms.userId, uid), eq(chatRooms.adminTest, account.role === "admin"), eq(chatRooms.characterId, AD_WORK), eq(chatRooms.adScene, scene)))
        .orderBy(desc(chatRooms.lastMessageAt)).limit(1);
      if (room) return room;
    }
    const turns = guest?.turns ?? [];
    // 말없이 이어간 턴은 회원 방의 이어가기처럼 답변만 옮긴다.
    const copied = turns.flatMap(({ text, answer, model }) => [
      ...(text === GUEST_CONTINUE ? [] : [{ role: "user" as const, content: text }]),
      { role: "assistant" as const, content: decodeSpeakerMarks(answer), modelId: model },
    ]);
    const [prior] = turns.length ? await tx.select({ id: messages.id }).from(messages)
      .innerJoin(chatRooms, eq(chatRooms.id, messages.roomId))
      .where(and(eq(chatRooms.userId, uid), eq(chatRooms.adminTest, account.role === "admin"), eq(messages.role, "user"))).limit(1) : [];
    const [{ rooms }] = await tx.select({ rooms: count() }).from(chatRooms)
      .where(and(eq(chatRooms.userId, uid), eq(chatRooms.adminTest, account.role === "admin"), eq(chatRooms.characterId, work.id)));
    const ad = isScene(scene);
    const start = work.scenarios[work.index];
    const unlockedImages = ad ? [] : openingUnlocks(start.firstMessage, work.images);
    // 한 트랜잭션의 now()가 같아서 순서가 섞이지 않도록 이관 순서를 밀리초로 구분한다.
    const [room] = await tx.insert(chatRooms).values({
      adminTest: account.role === "admin", userId: uid, characterId: work.id, adScene: ad ? scene : null, scenarioIndex: work.index,
      title: rooms ? `${work.name} #${rooms + 1}` : "",
      modelId: work.recommendedModel, messageCount: copied.length, guestTurns: guest ? turns.length : null,
      ...(unlockedImages.length ? { unlockedImages } : {}),
    }).returning();
    if (copied.length) {
      const order = (i: number) => new Date(room.createdAt.getTime() + i + 1);
      await tx.insert(messages).values(copied.map((message, i) => ({ id: randomUUID(), roomId: room.id, ...message, createdAt: order(i) })));
      await tx.update(chatRooms).set({ lastMessageAt: order(copied.length - 1) }).where(eq(chatRooms.id, room.id));
    }
    // 광고 도입은 별도 앱 심사 전이므로 웹에서만 연다. 작품의 시작 설정은 회원이 새로 연 방과 같은 기준을 쓴다.
    const approved = ad ? null : await readWork(tx, uid, work.id);
    // 성인 인증을 안내한 장면이 있는 대화는 앱에서 열지 않는다.
    await classifyRoom(tx, room.id, turns.some(turn => turn.adult), approved?.scenes.some(s => s.key === start.id) ? start.id : undefined);
    if (guest) await tx.update(guestChats).set({ roomId: room.id, turns: [], pending: null, pendingUntil: null })
      .where(eq(guestChats.id, guest.id));
    const membership = guest && turns.length
      ? account.createdAt.getTime() >= guest.expiresAt.getTime() - GUEST_TTL * 1000 ? "new" : "existing"
      : undefined;
    return { roomId: room.id, first: !!turns.length && !prior, membership };
  });
}

/**
 * 같은 브라우저에서 다른 작품과 나눈 체험도 함께 저장한다. 소유를 확인한 뒤에만 부른다.
 * 그사이 공개를 멈춘 작품 등 옮길 수 없는 대화는 남겨 두고 만료 때 지운다. 옮긴 대화와 방의 번호를 돌려준다.
 */
export async function moveOtherTrials(uid: string, owner: { token: string } | { id: string }) {
  const hash = "token" in owner ? ownedBy(owner.token)
    : inBrowser(sql`(select split_part(g.owner_hash, ':', 1) from guest_chats g where g.id = ${owner.id})`);
  const rows = await db.select({ id: guestChats.id }).from(guestChats)
    .where(live(and(hash, sql`jsonb_array_length(${guestChats.turns}) > 0`)));
  const moved: { id: string; roomId: string }[] = [];
  for (const { id } of rows) {
    const result = await enterTrialRoom(uid, { id, verifiedCode: true });
    if ("roomId" in result) moved.push({ id, roomId: result.roomId });
  }
  return moved;
}
