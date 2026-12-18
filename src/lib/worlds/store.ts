import "server-only";
import { and, desc, eq, like, ne, sql } from "drizzle-orm";
import { db } from "@/db";
import { characters, user, worlds } from "@/db/schema";
import type { DraftProblem } from "@/lib/validation/character";
import {
  checkWorldInput,
  editableWorldBooks,
  storedWorldBooks,
  worldContentChanged,
  WORLD_HOLD_NOTE_PREFIX,
  WORLDS_MAX,
  type LinkedWork,
  type WorldDetail,
  type WorldReviewStatus,
  type WorldSummary,
} from "@/lib/worlds/shared";

/*
 * 세계관 저장소. 서버 액션(app/(main)/my/worlds/actions.ts)이 로그인한 사용자 ID를 넘겨 부른다.
 * 모든 쓰기는 소유자(creator_id)로만 찾는다. 다른 사람의 세계관은 있는지도 알려 주지 않는다.
 *
 * 심사 (세계관 저장 한 번 = 세계관 심사 한 번, lib/worlds/review.ts):
 * - 세계관에는 최신 내용(제작자가 고친 그대로)과 승인본(독자 대화에 쓰는 내용)이 있다.
 * - 공개·링크 공개로 등록한 작품이 연결돼 있지 않으면 저장한 내용이 바로 승인본이다. 그 작품을 공개할 때 작품 심사가 세계관까지 함께 본다(lib/review.ts).
 * - 공개 작품이 연결돼 있으면 고친 내용은 심사 대기(pending)가 되고 승인본은 그대로다. 저장 뒤 세계관만 한 번 심사해(reviewWorld)
 *   통과하면 승인본으로 삼는다. 연결한 작품은 승인 상태 그대로 계속 보인다. 심사가 끝나기 전에는 독자 대화에 이전 승인본이 쓰인다.
 * - 반려되면 승인본은 그대로 두고, 연결한 공개 작품을 운영자 확인 대기로 돌린다(holdWorks). 세계관을 고쳐 통과하거나 승인본으로 되돌리거나
 *   지우면 그 작품들을 다시 공개한다(releaseHeldWorks).
 * - 세계관 삭제는 연결만 푼다. 세계관 심사는 세계관 내용만 보므로, 내용이 빠지는 것으로는 작품을 다시 심사하지 않는다.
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
      reviewStatus: worlds.reviewStatus,
      updatedAt: worlds.updatedAt,
    })
    .from(worlds)
    .where(eq(worlds.creatorId, ownerId))
    .orderBy(desc(worlds.updatedAt));
  return rows.map((r) => ({ ...r, reviewStatus: r.reviewStatus as WorldReviewStatus, updatedAt: r.updatedAt.toISOString() }));
}

/** 세계관을 연결한 작품 (삭제한 작품 제외, 최근 수정 순) */
async function linkedWorks(worldId: string): Promise<LinkedWork[]> {
  return db
    .select({
      id: characters.id,
      name: characters.name,
      imageUrl: sql<string | null>`coalesce(nullif(${characters.coverImage}, ''), ${characters.images}->0->>'url')`,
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
    reviewStatus: row.reviewStatus as WorldReviewStatus,
    reviewNote: row.reviewNote,
    updatedAt: row.updatedAt.toISOString(),
  };
}

type Reader = Pick<typeof db, "select">;
type Writer = Pick<typeof db, "update">;

/**
 * 세계관 심사의 기준이 되는 연결 작품: 공개·링크 공개로 등록했고 반려되지 않은 작품 (shared.ts sharesWorldPublicly와 같은 조건).
 * 하나도 없으면 세계관 내용이 다른 사람에게 닿지 않아 심사하지 않는다. 수위 기준은 이 작품들 중 가장 엄격한 것이다(isAdult가 아닌 작품이 하나라도 있으면 전체 이용가).
 */
export function publicWorks(tx: Reader, worldId: string) {
  return tx
    .select({ id: characters.id, isAdult: characters.isAdult, reviewStatus: characters.reviewStatus })
    .from(characters)
    .where(
      and(
        eq(characters.worldId, worldId),
        eq(characters.status, "published"),
        ne(characters.visibility, "private"),
        ne(characters.reviewStatus, "rejected"),
      ),
    );
}

/**
 * 세계관 수정이 반려됐을 때: 연결한 공개 작품 중 승인돼 있던 작품을 운영자 확인 대기로 돌린다 (작품 자동 심사가 보류됐을 때와 같은 흐름).
 * 사유는 WORLD_HOLD_NOTE_PREFIX로 시작하게 적어, 세계관 문제가 풀리면 이 작품들만 골라 다시 공개한다. 수정 시각은 건드리지 않는다.
 */
export async function holdWorks(tx: Writer, worldId: string, note: string) {
  const rows = await tx
    .update(characters)
    .set({ reviewStatus: "pending", reviewNote: note.slice(0, 300), updatedAt: sql`${characters.updatedAt}` })
    .where(
      and(
        eq(characters.worldId, worldId),
        eq(characters.status, "published"),
        ne(characters.visibility, "private"),
        eq(characters.reviewStatus, "approved"),
      ),
    )
    .returning({ id: characters.id });
  return rows.length;
}

/**
 * 세계관 반려로 대기 중이던 작품(holdWorks)을 다시 공개한다. 그 사이 제작자가 작품을 다시 등록했거나 운영자가 처리한 작품은
 * 사유가 바뀌어 여기에 걸리지 않는다(각자의 심사를 따른다).
 */
export async function releaseHeldWorks(tx: Writer, worldId: string) {
  const rows = await tx
    .update(characters)
    .set({ reviewStatus: "approved", reviewNote: "", updatedAt: sql`${characters.updatedAt}` })
    .where(
      and(
        eq(characters.worldId, worldId),
        eq(characters.status, "published"),
        eq(characters.reviewStatus, "pending"),
        like(characters.reviewNote, `${WORLD_HOLD_NOTE_PREFIX}%`),
      ),
    )
    .returning({ id: characters.id });
  return rows.length;
}

/**
 * 세계관을 만들거나(id 없음) 고친다. 소유자만.
 * 내용(이름·설정 글·로어북)이 그대로면 아무것도 바꾸지 않는다. 바뀌었고 공개 작품이 연결돼 있으면 심사 대기로 두고 review=true를 돌려준다
 * (호출한 쪽이 응답 뒤 reviewWorld로 세계관을 한 번 심사한다). 그 밖에는 저장한 내용이 바로 승인본이다.
 */
export async function saveWorld(ownerId: string, input: unknown, id?: string): Promise<WorldResult<{ world: WorldDetail; review: boolean }>> {
  if (id !== undefined && !UUID.test(id)) return { ok: false, error: NOT_FOUND };
  const checked = checkWorldInput(input);
  if (!checked.ok) return { ok: false, error: checked.message, problems: checked.problems };
  const values = { name: checked.data.name, prompt: checked.data.prompt, keywordBooks: storedWorldBooks(checked.data.keywordBooks) };

  const saved = await db.transaction(async (tx): Promise<WorldResult<{ id: string; review: boolean }>> => {
    if (id) {
      // 같은 세계관의 저장·삭제·심사 반영을 한 줄로 세운다.
      const [existing] = await tx
        .select()
        .from(worlds)
        .where(and(eq(worlds.id, id), eq(worlds.creatorId, ownerId)))
        .for("update");
      if (!existing) return { ok: false, error: NOT_FOUND };
      if (!worldContentChanged(existing, values)) return { ok: true, data: { id, review: false } };
      // 승인본으로 되돌렸거나 공개 작품이 연결돼 있지 않으면 심사할 것이 없다.
      const live = !worldContentChanged(existing.approved, values) || (await publicWorks(tx, id)).length === 0;
      if (live) {
        await tx.update(worlds).set({ ...values, approved: values, reviewStatus: "approved", reviewNote: "" }).where(eq(worlds.id, id));
        await releaseHeldWorks(tx, id);
        return { ok: true, data: { id, review: false } };
      }
      await tx.update(worlds).set({ ...values, reviewStatus: "pending", reviewNote: "" }).where(eq(worlds.id, id));
      return { ok: true, data: { id, review: true } };
    }
    // 개수 한도를 동시에 넘기지 못하게 제작자 행을 잠근다.
    const [owner] = await tx.select({ id: user.id }).from(user).where(eq(user.id, ownerId)).for("update");
    if (!owner) return { ok: false, error: "로그인이 필요합니다" };
    const [{ total }] = await tx
      .select({ total: sql<number>`count(*)::int` })
      .from(worlds)
      .where(eq(worlds.creatorId, ownerId));
    if (total >= WORLDS_MAX) return { ok: false, error: `세계관은 ${WORLDS_MAX}개까지 만들 수 있어요` };
    // 새 세계관은 아직 어느 작품에도 연결되지 않았다. 연결한 작품을 공개할 때 작품 심사가 함께 본다.
    const [row] = await tx
      .insert(worlds)
      .values({ ...values, approved: values, creatorId: ownerId })
      .returning({ id: worlds.id });
    return { ok: true, data: { id: row.id, review: false } };
  });
  if (!saved.ok) return saved;
  const world = await getWorld(saved.data.id, { id: ownerId });
  if (!world) return { ok: false, error: NOT_FOUND };
  return { ok: true, data: { world, review: saved.data.review } };
}

/**
 * 심사 대기 중인 세계관을 다시 심사해 달라는 요청 (하루 한도를 넘겼거나 판정에 실패해 대기로 남았을 때, 심사가 돌지 못하고 끊겼을 때). 소유자만.
 * 대기 중이면 이전 대기 사유를 지우고(화면이 지난 사유를 새 결과로 읽지 않게) pending=true를 돌려준다. 호출한 쪽이 응답 뒤 reviewWorld를 돌린다.
 */
export async function restartWorldReview(ownerId: string, id: string): Promise<WorldResult<{ pending: boolean }>> {
  if (!UUID.test(id)) return { ok: false, error: NOT_FOUND };
  const mine = and(eq(worlds.id, id), eq(worlds.creatorId, ownerId));
  const restarted = await db
    .update(worlds)
    .set({ reviewNote: "", updatedAt: sql`${worlds.updatedAt}` })
    .where(and(mine, eq(worlds.reviewStatus, "pending")))
    .returning({ id: worlds.id });
  if (restarted.length) return { ok: true, data: { pending: true } };
  const [row] = await db.select({ id: worlds.id }).from(worlds).where(mine);
  return row ? { ok: true, data: { pending: false } } : { ok: false, error: NOT_FOUND };
}

/**
 * 세계관을 지운다. 소유자만. 연결한 작품은 연결만 풀린다(characters.world_id on delete set null).
 * 세계관 심사는 세계관 내용만 보므로 내용이 빠지는 삭제로는 작품을 다시 심사하지 않는다(세계관을 비우는 수정과 같다).
 * 이 세계관의 반려로 대기 중이던 작품은 원인이 사라졌으니 다시 공개한다.
 */
export async function deleteWorld(ownerId: string, id: string): Promise<WorldResult<{ unlinked: number }>> {
  if (!UUID.test(id)) return { ok: false, error: NOT_FOUND };
  return db.transaction(async (tx): Promise<WorldResult<{ unlinked: number }>> => {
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
    await releaseHeldWorks(tx, id);
    await tx.delete(worlds).where(eq(worlds.id, id));
    return { ok: true, data: { unlinked: total } };
  });
}
