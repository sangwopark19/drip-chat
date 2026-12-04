import "server-only";
import { and, desc, eq, ne, sql } from "drizzle-orm";
import { db } from "@/db";
import { characters, user, worlds } from "@/db/schema";
import { reviewCharacter } from "@/lib/review";
import type { DraftProblem } from "@/lib/validation/character";
import {
  checkWorldInput,
  editableWorldBooks,
  storedWorldBooks,
  worldContentChanged,
  WORLDS_MAX,
  type LinkedWork,
  type WorldDetail,
  type WorldSummary,
} from "@/lib/worlds/shared";

/*
 * 세계관 저장소. 서버 액션(app/(main)/my/worlds/actions.ts)이 로그인한 사용자 ID를 넘겨 부른다.
 * 모든 쓰기는 소유자(creator_id)로만 찾는다. 다른 사람의 세계관은 있는지도 알려 주지 않는다.
 *
 * 심사: 세계관 글·로어북은 연결한 작품의 프롬프트에 들어가므로, 세계관을 고치거나 지워서 공개 작품의 프롬프트가 바뀌면
 * 작품을 수정 등록할 때와 같이 그 작품을 심사 대기로 돌리고(reviewStatus=pending) 저장 뒤 자동 심사한다(reviewLinkedWorks).
 * 자동 심사는 세계관 글·로어북까지 함께 본다(lib/review.ts).
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type WorldResult<T> = { ok: true; data: T } | { ok: false; error: string; problems?: DraftProblem[] };

const NOT_FOUND = "세계관을 찾을 수 없어요";

/** 내 세계관 목록 (최근 수정 순) */
export async function listWorlds(ownerId: string): Promise<WorldSummary[]> {
  const rows = await db
    .select({
      id: worlds.id,
      name: worlds.name,
      promptLength: sql<number>`char_length(${worlds.prompt})::int`,
      lorebookCount: sql<number>`jsonb_array_length(${worlds.keywordBooks})::int`,
      // 단일 테이블 조회에서는 drizzle이 컬럼 테이블명을 생략하므로 하위 쿼리는 이름을 직접 쓴다.
      linkedCount: sql<number>`(
        select count(*) from "characters" c where c."world_id" = "worlds"."id" and c."status" <> 'deleted'
      )::int`,
      updatedAt: worlds.updatedAt,
    })
    .from(worlds)
    .where(eq(worlds.creatorId, ownerId))
    .orderBy(desc(worlds.updatedAt));
  return rows.map((r) => ({ ...r, updatedAt: r.updatedAt.toISOString() }));
}

/** 세계관을 연결한 작품 (삭제한 작품 제외, 최근 수정 순) */
async function linkedWorks(worldId: string): Promise<LinkedWork[]> {
  return db
    .select({
      id: characters.id,
      name: characters.name,
      imageUrl: sql<string | null>`${characters.images}->0->>'url'`,
      status: characters.status,
      visibility: characters.visibility,
      reviewStatus: characters.reviewStatus,
    })
    .from(characters)
    .where(and(eq(characters.worldId, worldId), ne(characters.status, "deleted")))
    .orderBy(desc(characters.updatedAt));
}

/** 세계관 하나와 연결한 작품. 소유자만 읽는다(관리자는 다른 제작자의 작품을 심사·수정할 때 읽기만 한다) */
export async function getWorld(id: string, viewer: { id: string; role?: string }): Promise<WorldDetail | null> {
  if (!UUID.test(id)) return null;
  const [row] = await db.select().from(worlds).where(eq(worlds.id, id));
  if (!row || (row.creatorId !== viewer.id && viewer.role !== "admin")) return null;
  return {
    id: row.id,
    name: row.name,
    prompt: row.prompt,
    keywordBooks: editableWorldBooks(row.keywordBooks),
    linked: await linkedWorks(row.id),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/**
 * 세계관이 바뀌어 프롬프트가 달라지는 공개 작품을 심사 대기로 돌린다 (작품 수정 등록과 같은 기준, lib/worlds/shared.ts reviewedOnWorldChange).
 * 같은 트랜잭션에서 돌려, 세계관 변경과 심사 대기 표시가 함께 반영되게 한다. 다시 심사할 작품 ID를 돌려준다.
 */
async function markForReview(tx: Pick<typeof db, "update">, worldId: string) {
  const rows = await tx
    .update(characters)
    .set({ reviewStatus: "pending", reviewNote: "" })
    .where(
      and(
        eq(characters.worldId, worldId),
        eq(characters.status, "published"),
        ne(characters.visibility, "private"),
        ne(characters.reviewStatus, "rejected"),
      ),
    )
    .returning({ id: characters.id });
  return rows.map((r) => r.id);
}

/**
 * 세계관을 만들거나(id 없음) 고친다. 소유자만.
 * 내용(이름·설정 글·로어북)이 그대로면 아무것도 바꾸지 않는다. 바뀌었으면 연결한 공개 작품을 심사 대기로 돌리고 그 ID를 돌려준다
 * (호출한 쪽이 응답 뒤 reviewLinkedWorks로 자동 심사한다).
 */
export async function saveWorld(ownerId: string, input: unknown, id?: string): Promise<WorldResult<{ world: WorldDetail; reviewIds: string[] }>> {
  if (id !== undefined && !UUID.test(id)) return { ok: false, error: NOT_FOUND };
  const checked = checkWorldInput(input);
  if (!checked.ok) return { ok: false, error: checked.message, problems: checked.problems };
  const values = { name: checked.data.name, prompt: checked.data.prompt, keywordBooks: storedWorldBooks(checked.data.keywordBooks) };

  const saved = await db.transaction(async (tx): Promise<WorldResult<{ id: string; reviewIds: string[] }>> => {
    if (id) {
      // 같은 세계관의 저장·삭제를 한 줄로 세운다.
      const [existing] = await tx
        .select()
        .from(worlds)
        .where(and(eq(worlds.id, id), eq(worlds.creatorId, ownerId)))
        .for("update");
      if (!existing) return { ok: false, error: NOT_FOUND };
      if (!worldContentChanged(existing, values)) return { ok: true, data: { id, reviewIds: [] } };
      await tx.update(worlds).set(values).where(eq(worlds.id, id));
      return { ok: true, data: { id, reviewIds: await markForReview(tx, id) } };
    }
    // 개수 한도를 동시에 넘기지 못하게 제작자 행을 잠근다.
    const [owner] = await tx.select({ id: user.id }).from(user).where(eq(user.id, ownerId)).for("update");
    if (!owner) return { ok: false, error: "로그인이 필요합니다" };
    const [{ total }] = await tx
      .select({ total: sql<number>`count(*)::int` })
      .from(worlds)
      .where(eq(worlds.creatorId, ownerId));
    if (total >= WORLDS_MAX) return { ok: false, error: `세계관은 ${WORLDS_MAX}개까지 만들 수 있어요` };
    const [row] = await tx
      .insert(worlds)
      .values({ ...values, creatorId: ownerId })
      .returning({ id: worlds.id });
    return { ok: true, data: { id: row.id, reviewIds: [] } };
  });
  if (!saved.ok) return saved;
  const world = await getWorld(saved.data.id, { id: ownerId });
  if (!world) return { ok: false, error: NOT_FOUND };
  return { ok: true, data: { world, reviewIds: saved.data.reviewIds } };
}

/**
 * 세계관을 지운다. 소유자만. 연결한 작품은 연결만 풀린다(characters.world_id on delete set null).
 * 세계관 절이 빠지면 공개 작품의 프롬프트가 달라지므로(예: 세계관에 적어 둔 나이·관계 설정이 사라짐) 수정할 때와 같이 다시 심사한다.
 */
export async function deleteWorld(ownerId: string, id: string): Promise<WorldResult<{ unlinked: number; reviewIds: string[] }>> {
  if (!UUID.test(id)) return { ok: false, error: NOT_FOUND };
  return db.transaction(async (tx): Promise<WorldResult<{ unlinked: number; reviewIds: string[] }>> => {
    const [existing] = await tx
      .select({ id: worlds.id })
      .from(worlds)
      .where(and(eq(worlds.id, id), eq(worlds.creatorId, ownerId)))
      .for("update");
    if (!existing) return { ok: false, error: NOT_FOUND };
    const [{ total }] = await tx
      .select({ total: sql<number>`count(*)::int` })
      .from(characters)
      .where(and(eq(characters.worldId, id), ne(characters.status, "deleted")));
    const reviewIds = await markForReview(tx, id);
    await tx.delete(worlds).where(eq(worlds.id, id));
    return { ok: true, data: { unlinked: total, reviewIds } };
  });
}

/** 한 번에 자동 심사를 돌리는 작품 수 */
const REVIEW_CONCURRENCY = 4;

/**
 * 세계관 변경으로 심사 대기가 된 작품을 자동 심사한다 (응답 뒤 after()에서 부른다).
 * 작품 수정 등록과 같은 자동 심사(reviewCharacter)다: 통과하면 바로 다시 공개되고, 의심되거나 하루 한도를 넘으면 운영자 확인으로 넘어간다.
 * 여기서 끝내지 못한 작품도 심사 대기로 남아 운영자 심사 목록에 보인다.
 */
export async function reviewLinkedWorks(characterIds: string[]) {
  for (let i = 0; i < characterIds.length; i += REVIEW_CONCURRENCY) {
    await Promise.all(
      characterIds.slice(i, i + REVIEW_CONCURRENCY).map((id) =>
        reviewCharacter(id).catch((error: unknown) => console.error("[worlds] 연결 작품 심사", id, error)),
      ),
    );
  }
}
