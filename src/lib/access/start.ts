import "server-only";
import { randomBytes, randomUUID } from "node:crypto";
import { and, desc, eq, gt, isNull, lt, sql } from "drizzle-orm";
import { z } from "zod";
import type { Database } from "@/db";
import { roomClassifications, sceneIntents, workVersions } from "@/db/mobile-access";
import { characters, chatRooms, personas, user } from "@/db/schema";
import type { Executor } from "@/lib/points";
import { READER_WORD } from "@/lib/reader-word";
import { authorizeRoom } from "./rooms";
import { digest, eligibleWork, plainText, readWork } from "./works";

export type Visitor = { userId: string | null; install: string };
const selection = z.strictObject({ workId: z.uuid(), version: z.int().positive(), sceneKey: z.string().min(1).max(200) });
const start = z
  .strictObject({
    intent: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
    mode: z.enum(["new", "resume"]),
    personaId: z.uuid().optional(),
    alias: z.string().trim().min(1).max(40).refine(plainText).optional(),
  })
  .refine((x) => !x.alias || !x.personaId);

export function response(status: number, data: unknown) {
  return Response.json(
    { v: 1, requestId: randomUUID(), ...(status < 400 ? { data } : { error: { code: data, retryable: false } }) },
    { status, headers: { "Cache-Control": "private, no-store" } },
  );
}

export const pruneIntents = (db: Executor) => db.delete(sceneIntents).where(lt(sceneIntents.expiresAt, sql`now()`));

async function beginRoom(db: Database, userId: string, install: string, input: z.infer<typeof start>) {
  return db.transaction(async (tx) => {
    const [account] = await tx.select({ role: user.role }).from(user).where(eq(user.id, userId)).for("update");
    const adminTest = account.role === "admin";
    const [ticket] = await tx
      .select()
      .from(sceneIntents)
      .where(
        and(
          eq(sceneIntents.digest, digest(input.intent)),
          eq(sceneIntents.install, install),
          gt(sceneIntents.expiresAt, sql`now()`),
        ),
      )
      .for("update");
    if (!ticket || (ticket.userId && ticket.userId !== userId)) return response(410, "expired_ticket");
    const hash = digest(JSON.stringify(input));
    if (ticket.consumedAt) {
      if (!ticket.roomId || ticket.requestHash !== hash) return response(409, "key_conflict");
      const existing = await authorizeRoom(tx, userId, ticket.roomId);
      return existing ? response(200, { roomId: existing.roomId, seq: existing.seq }) : response(404, "unavailable");
    }
    const [version] = await tx
      .select({
        workId: characters.id,
        source: workVersions.source,
        scenarios: characters.scenarios,
      })
      .from(characters)
      .innerJoin(workVersions, eq(workVersions.workId, characters.id))
      .where(and(eligibleWork(userId), eq(workVersions.id, ticket.versionId)))
      .for("share");
    if (!version) return response(409, "stale");
    const index = version.source.scenarios.findIndex((s) => s.id === ticket.key);
    // 구 웹은 index를 사용한다. 수정판에서 그 자리가 다른 장면이면 새 선택을 받는다.
    if (index < 0 || version.scenarios[index]?.id !== ticket.key) return response(409, "stale");

    if (input.personaId) {
      const [owned] = await tx
        .select({ id: personas.id })
        .from(personas)
        .where(and(eq(personas.id, input.personaId), eq(personas.userId, userId)))
        .for("share");
      if (!owned) return response(404, "unavailable");
    }
    const [existing] =
      input.mode === "resume"
        ? await tx
            .select({ roomId: chatRooms.id, seq: chatRooms.eventSeq })
            .from(chatRooms)
            .innerJoin(roomClassifications, eq(roomClassifications.roomId, chatRooms.id))
            .where(
              and(
                eq(chatRooms.userId, userId),
                eq(chatRooms.adminTest, adminTest),
                eq(chatRooms.characterId, version.workId),
                eq(roomClassifications.scenarioKey, ticket.key),
                eq(roomClassifications.adultSeen, false),
              ),
            )
            .orderBy(desc(chatRooms.lastMessageAt), desc(chatRooms.id))
            .limit(1)
        : [];
    const room =
      existing ??
      (
        await tx
          .insert(chatRooms)
          .values({
            adminTest,
            userId,
            characterId: version.workId,
            scenarioIndex: index,
            personaId: input.personaId,
            modelId: version.source.recommendedModel,
          })
          .returning({ roomId: chatRooms.id, seq: chatRooms.eventSeq })
      )[0];
    if (!existing)
      await tx.insert(roomClassifications).values({
        roomId: room.roomId,
        adultSeen: false,
        scenarioKey: ticket.key,
        alias: input.personaId ? null : (input.alias ?? READER_WORD),
      });
    await tx
      .update(sceneIntents)
      .set({ userId, roomId: room.roomId, requestHash: hash, consumedAt: sql`now()` })
      .where(and(eq(sceneIntents.digest, ticket.digest), isNull(sceneIntents.consumedAt)));
    return response(200, room);
  });
}

/** 회원 인증, 연령·동의 확인은 /rooms 진입 전에 처리한다. 장면 선택은 설치에 귀속되고 한 계정만 인수한다. */
export async function handleStart(
  request: Request,
  path: string,
  db: Database,
  principal: Visitor,
): Promise<Response | null> {
  if (request.method !== "POST" || (path !== "/intents" && path !== "/rooms")) return null;
  const body = await request.json().catch(() => null);
  if (path === "/intents") {
    const parsed = selection.safeParse(body);
    if (!parsed.success) return response(400, "invalid_input");
    const { workId, version, sceneKey } = parsed.data;
    const work = await readWork(db, principal.userId ?? undefined, workId);
    if (!work) return response(404, "unavailable");
    if (work.version !== version || work.scenes.filter((s) => s.key === sceneKey).length !== 1) return response(409, "stale");
    const intent = randomBytes(32).toString("base64url");
    await db.insert(sceneIntents).values({
      ...{ install: principal.install, userId: principal.userId },
      digest: digest(intent),
      key: sceneKey,
      versionId: work.versionId,
      expiresAt: sql`now() + interval '1 hour'`,
    });
    return response(200, { intent });
  }
  if (!principal.userId) return response(401, "expired");
  const parsed = start.safeParse(body);
  if (!parsed.success) return response(400, "invalid_input");
  return beginRoom(db, principal.userId, principal.install, parsed.data);
}
