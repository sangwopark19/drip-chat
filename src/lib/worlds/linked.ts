import "server-only";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { worlds } from "@/db/schema";
import type { PromptWorld } from "@/lib/worlds/prompt";

/*
 * 작품에 연결된 세계관 읽기. 세계관은 제작자 본인 것만 연결할 수 있으므로(saveCharacter), 읽을 때도 작품 제작자의 세계관인지 다시 확인한다.
 * 세계관 글과 로어북은 프롬프트·심사에만 쓰고 독자 화면에는 내려보내지 않는다.
 *
 * 세계관에는 내용이 두 벌 있다 (db/schema.ts worlds):
 * - 승인본(approved): 본 채팅과 작품 심사가 쓴다. 공개 작품에 연결한 세계관은 고친 내용이 세계관 심사를 통과한 뒤에 승인본이 된다(lib/worlds/review.ts).
 * - 최신 내용(name·prompt·keywordBooks): 제작자가 편집 화면에서 보는 내용. 제작자 본인의 채팅 테스트와 내려받기에 쓴다.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const draftColumns = { name: worlds.name, prompt: worlds.prompt, keywordBooks: worlds.keywordBooks };

/**
 * 작품에 연결된 세계관의 승인본 (없거나 작품 제작자의 것이 아니면 null).
 * 본 채팅은 턴마다 새로 읽어, 승인본이 바뀌면 다음 답변부터 반영된다. 심사 중이거나 반려된 수정 내용은 여기로 오지 않는다.
 */
export async function loadLinkedWorld(c: { worldId: string | null | undefined; creatorId: string }): Promise<PromptWorld | null> {
  if (!c.worldId || !UUID.test(c.worldId)) return null;
  const [row] = await db
    .select({ approved: worlds.approved })
    .from(worlds)
    .where(and(eq(worlds.id, c.worldId), eq(worlds.creatorId, c.creatorId)));
  return row?.approved ?? null;
}

/** 작품에 연결된 세계관의 최신 내용 (제작자 본인에게만: 내 데이터 내려받기). 없거나 작품 제작자의 것이 아니면 null */
export async function loadLinkedWorldDraft(c: { worldId: string | null | undefined; creatorId: string }): Promise<PromptWorld | null> {
  if (!c.worldId || !UUID.test(c.worldId)) return null;
  const [row] = await db
    .select(draftColumns)
    .from(worlds)
    .where(and(eq(worlds.id, c.worldId), eq(worlds.creatorId, c.creatorId)));
  return row ?? null;
}

/**
 * 채팅 테스트(저장하지 않은 초안)에 쓸 세계관: 내 세계관의 최신 내용(심사 전이어도). 제작자만 보는 화면이라 승인본을 기다리지 않는다.
 * 관리자는 다른 제작자의 작품을 고칠 수 있어 그 작품의 세계관도 읽는다. 찾지 못하면(지워졌거나 남의 것) 세계관 없이 테스트한다.
 */
export async function loadPreviewWorld(worldId: string | null | undefined, viewer: { id: string; role: string }): Promise<PromptWorld | null> {
  if (!worldId || !UUID.test(worldId)) return null;
  const [row] = await db
    .select({ ...draftColumns, creatorId: worlds.creatorId })
    .from(worlds)
    .where(eq(worlds.id, worldId));
  if (!row || (row.creatorId !== viewer.id && viewer.role !== "admin")) return null;
  return { name: row.name, prompt: row.prompt, keywordBooks: row.keywordBooks };
}

/** 이 제작자가 작품에 연결할 수 있는(본인) 세계관인지 */
export async function ownsWorld(ownerId: string, worldId: string) {
  if (!UUID.test(worldId)) return false;
  const [row] = await db
    .select({ id: worlds.id })
    .from(worlds)
    .where(and(eq(worlds.id, worldId), eq(worlds.creatorId, ownerId)));
  return Boolean(row);
}

/**
 * 작품 저장 트랜잭션 안에서 연결할 세계관을 잠근다 (FOR KEY SHARE: 이 저장이 끝날 때까지 세계관을 지우지 못한다.
 * 세계관 저장·삭제는 행을 FOR UPDATE로 잠그므로 이 저장이 끝난 뒤에 이어진다).
 * 확인(ownsWorld)한 뒤 저장하기 전에 세계관이 지워졌으면 false다. 잠그지 않고 저장하면 world_id 외래 키 오류로 끝난다.
 */
export async function lockOwnedWorld(tx: Pick<typeof db, "select">, ownerId: string, worldId: string) {
  if (!UUID.test(worldId)) return false;
  const [row] = await tx
    .select({ id: worlds.id })
    .from(worlds)
    .where(and(eq(worlds.id, worldId), eq(worlds.creatorId, ownerId)))
    .for("key share");
  return Boolean(row);
}
