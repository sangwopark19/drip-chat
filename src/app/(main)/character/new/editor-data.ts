import "server-only";
import { and, asc, desc, eq, max, sql } from "drizzle-orm";
import type { EditorRestore, EditorRevision } from "@/components/character-editor/character-editor";
import type { ExclusiveInfo } from "@/components/character-editor/other-tab";
import type { EditorImageConfig } from "@/components/character-editor/types";
import { db, type Database } from "@/db";
import { characterDrafts, characters, characterUpdates, tags } from "@/db/schema";
import { isMockMode } from "@/lib/ai/provider";
import { listEnabledModels } from "@/lib/ai/models";
import { EXCLUSIVE_LOCK_DAYS } from "@/lib/config";
import { EXCLUSIVE_BONUS_RATE } from "@/lib/creator";
import { IMAGE_ASPECT_LABELS, IMAGE_MAX_COUNT, IMAGE_STYLES, listImageModels } from "@/lib/images";
import { listCategories } from "@/lib/queries/characters";
import { adultContentLevelFor, canSeeAdult, type CurrentUser } from "@/lib/session";
import { draftFromUnknown, isEditorTab, type CharacterDraft, type EditorTab } from "@/lib/validation/character";

/*
 * 캐릭터 제작·수정 화면이 공통으로 쓰는 서버 데이터.
 * 호출 전에 requireUser()로 요청 시점임을 보장한다.
 */

export async function loadEditorData(me: CurrentUser) {
  const allowAdult = canSeeAdult(me);
  const [categories, models, imageModels, primaryTags, adultLevel] = await Promise.all([
    listCategories(),
    listEnabledModels(),
    listImageModels({ allowAdult }),
    db.select({ name: tags.name }).from(tags).where(eq(tags.isPrimary, true)).orderBy(asc(tags.sortOrder), asc(tags.name)),
    adultContentLevelFor(me, true),
  ]);
  const imageConfig: EditorImageConfig = {
    models: imageModels,
    styles: IMAGE_STYLES.map(({ id, label }) => ({ id, label })),
    aspectLabels: IMAGE_ASPECT_LABELS,
    maxCount: IMAGE_MAX_COUNT,
    // 성인 이미지(세이프 모드 해제)는 성인 콘텐츠 수위가 노골적일 때만 고를 수 있다.
    canAdult: adultLevel === "explicit",
    mock: isMockMode(),
  };
  return {
    categories: categories.map(({ id, name }) => ({ id, name })),
    models: models.map(({ id, name, description, tier, cost, supportsReasoning, isDefault }) => ({
      id,
      name,
      description,
      tier,
      cost,
      supportsReasoning,
      isDefault,
    })),
    imageConfig,
    primaryTags: primaryTags.map((t) => t.name),
    exclusiveBonusRate: EXCLUSIVE_BONUS_RATE,
    viewer: { name: me.name, adultVerified: me.adultVerified },
  };
}

/** 임시 저장 내역 하나 (내 것만) */
export async function loadSnapshot(userId: string, snapshotId: unknown) {
  if (typeof snapshotId !== "string" || !/^[0-9a-f-]{36}$/i.test(snapshotId)) return null;
  const [row] = await db
    .select({ data: characterDrafts.data, characterId: characterDrafts.characterId, status: characters.status })
    .from(characterDrafts)
    .leftJoin(characters, eq(characters.id, characterDrafts.characterId))
    .where(and(eq(characterDrafts.id, snapshotId), eq(characterDrafts.userId, userId)));
  if (!row) return null;
  return { draft: draftFromUnknown(row.data), characterId: row.status && row.status !== "deleted" ? row.characterId : null };
}

/** 새로 만들기 진입 시 이어서 만들 수 있는 최근 임시 저장 캐릭터 */
export async function latestRestore(userId: string): Promise<EditorRestore | null> {
  const [row] = await db
    .select({ id: characters.id, name: characters.name, updatedAt: characters.updatedAt })
    .from(characters)
    .where(and(eq(characters.creatorId, userId), eq(characters.status, "draft")))
    .orderBy(desc(characters.updatedAt))
    .limit(1);
  return row ? { href: `/character/${row.id}/edit`, name: row.name, updatedAt: row.updatedAt.toISOString() } : null;
}

/** 공개 중인 캐릭터의 최근 수정 초안 */
export async function pendingRevision(characterId: string): Promise<EditorRevision | null> {
  const [row] = await db
    .select({ id: characterDrafts.id, data: characterDrafts.data, updatedAt: characterDrafts.updatedAt })
    .from(characterDrafts)
    .where(and(eq(characterDrafts.characterId, characterId), sql`${characterDrafts.data} ? '_revision'`))
    .orderBy(desc(characterDrafts.updatedAt))
    .limit(1);
  return row ? { draftId: row.id, updatedAt: row.updatedAt.toISOString(), draft: draftFromUnknown(row.data) } : null;
}

export function exclusiveInfo(c: { isExclusive: boolean; exclusiveSince: Date | null }, now = new Date()): ExclusiveInfo {
  if (!c.isExclusive || !c.exclusiveSince) return null;
  const unlockAt = new Date(c.exclusiveSince.getTime() + EXCLUSIVE_LOCK_DAYS * 86_400_000);
  return { since: c.exclusiveSince.toISOString(), unlockAt: unlockAt.toISOString(), locked: unlockAt > now };
}

export type EditorInitial = { draft: CharacterDraft; saved?: CharacterDraft };

/** 2026-10-30 투킷식 탭으로 바꾸기 전의 ?tab= 값 (예전 링크·AI 이미지 화면의 returnTo) */
const LEGACY_TABS: Record<string, EditorTab> = {
  settings: "profile",
  scenarios: "start",
  assets: "asset",
  lorebook: "keyword",
  publish: "other",
};

/** ?tab= 값을 제작 화면 탭으로. 이전 탭 이름은 새 탭으로 옮기고, 모르는 값은 프로필로 연다 */
export function editorTabFrom(value: unknown): EditorTab | undefined {
  if (value === undefined) return undefined;
  if (isEditorTab(value)) return value;
  return (typeof value === "string" && LEGACY_TABS[value]) || "profile";
}

/**
 * 수정 등록의 동시 수정 확인에 쓰는 내용 버전 (편집 화면 updatedAt → saveCharacter의 baseUpdatedAt).
 * characters.updated_at은 대화·좋아요·댓글 수만 바뀌어도 함께 바뀌어(drizzle $onUpdate), 공개 중인 캐릭터는
 * 마지막 수정 등록 시각(character_updates)을, 아직 없으면 처음 공개한 시각을 쓴다. 등록 전 캐릭터는 updated_at.
 */
export async function contentVersion(
  c: { id: string; status: string; publishedAt: Date | null; updatedAt: Date },
  executor: Pick<Database, "select"> = db,
): Promise<Date> {
  if (c.status !== "published") return c.updatedAt;
  const [row] = await executor
    .select({ at: max(characterUpdates.createdAt) })
    .from(characterUpdates)
    .where(eq(characterUpdates.characterId, c.id));
  return row?.at ?? c.publishedAt ?? c.updatedAt;
}
