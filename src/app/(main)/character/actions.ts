"use server";

import { and, desc, eq, inArray, lt, ne, sql } from "drizzle-orm";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import {
  aiModels,
  categories,
  characterDrafts,
  characters,
  characterTags,
  characterUpdates,
  tagRequests,
  tags,
  type KeywordBook,
} from "@/db/schema";
import { fail, ok, type ActionResult } from "@/lib/actions/result";
import { submitWork } from "@/lib/access/works";
import { saveCharacterTags } from "@/lib/contest-entries";
import { checkBadges } from "@/lib/badges";
import { EXCLUSIVE_LOCK_DAYS } from "@/lib/config";
import { refreshCreatorGrade } from "@/lib/creator";
import { firstPublicAt } from "@/lib/creator-rates";
import { maybeEnrollFounding } from "@/lib/founding";
import { safeNext } from "@/components/auth/safe-next";
import { formatDate } from "@/lib/format";
import { CREATOR_IDENTITY_REQUIRED } from "@/lib/identity/policy";
import { coverImageUrl } from "@/lib/queries/characters";
import { checkImageUrls } from "@/lib/media-ownership";
import { isSuspended } from "@/lib/moderation";
import { pairingFromTaxonomy } from "@/lib/pairing";
import { rateLimit } from "@/lib/rate-limit";
import { announceUpdate, reviewCharacter } from "@/lib/review";
import { getCurrentUser } from "@/lib/session";
import { characterFileUrls } from "@/lib/character-files";
import { draftFileUrls, droppedUrls, queueStorageDeletion } from "@/lib/storage-cleanup";
import { lockOwnedWorld, ownsWorld } from "@/lib/worlds/linked";
import {
  changedFields,
  checkDraft,
  draftFromCharacter,
  draftFromUnknown,
  DRAFT_LIMITS,
  isAdultLocked,
  normalizeTag,
  withImageCodes,
  type CharacterDraft,
  type DraftProblem,
} from "@/lib/validation/character";
import { contentVersion } from "./new/editor-data";
import { publicAssetText, storedIntroduction } from "@/lib/intro-design";
import { comparableDraft, storedCast, storedChatSettings, storedDetails, storedImages, storedKeywordBooks, storedScenarios } from "./stored-draft";

const uuid = z.uuid();

/** 사용자당 임시 저장 내역 보관 개수와 기간 */
const DRAFT_HISTORY_MAX = 50;
const DRAFT_HISTORY_DAYS = 365;
/** 공개 중인 캐릭터의 수정 초안 표시 (character_drafts.data 안의 메타 키) */
const REVISION_KEY = "_revision";
const REVISION_SQL = sql.raw(`'${REVISION_KEY}'`);
/** 임시 저장 내역(에디터 폼)의 이미지 목록과 목록 표지 주소 (지운 내역의 파일을 저장소 정리 대기열에 쌓는다) */
const DRAFT_FILES = {
  images: sql<unknown>`${characterDrafts.data}->'images'`,
  cover: sql<unknown>`${characterDrafts.data}->'coverImage'`,
  imageCrops: sql<unknown>`${characterDrafts.data}->'imageCrops'`,
};

const CONFLICT_MESSAGE = "다른 곳에서 먼저 수정됐어요\n새로고침 후 다시 시도해 주세요";

export type SaveResult = {
  id: string;
  /** saved: 캐릭터에 반영 / revision: 공개 캐릭터의 수정 초안으로만 저장 / published: 등록·수정 등록 */
  mode: "saved" | "revision" | "published";
  reviewStatus: string;
  exclusiveSince: string | null;
  /** 저장 뒤 내용 버전(ISO). 다음 수정 등록의 baseUpdatedAt으로 다시 보낸다 (editor-data.ts의 contentVersion) */
  updatedAt: string;
};

/** 저장 실패. problems는 초안 검사(checkDraft)에서 나온 문제 전체 (입력칸 빨간 테두리용) */
export type SaveFailure = { ok: false; error: string; problems?: DraftProblem[] };

const BAD_REQUEST = "잘못된 요청입니다";

const saveOptionsSchema = z.object({
  publish: z.boolean().catch(false),
  id: z.uuid(BAD_REQUEST).optional(),
  /** 공개 중인 캐릭터의 수정 등록: 제작자 코멘트와 팔로워 알림 여부 (투킷 '업데이트 버전 확인') */
  update: z
    .object(
      {
        comment: z
          .string(BAD_REQUEST)
          .trim()
          .max(DRAFT_LIMITS.updateComment, `제작자 코멘트는 ${DRAFT_LIMITS.updateComment.toLocaleString()}자까지 쓸 수 있어요`),
        notify: z.boolean(BAD_REQUEST),
      },
      BAD_REQUEST,
    )
    .optional(),
  /** 편집을 시작할 때의 내용 버전 (다른 곳에서 먼저 수정했는지 확인) */
  baseUpdatedAt: z.iso.datetime({ offset: true, message: BAD_REQUEST }).optional(),
});

class SaveConflict extends Error {}
/** 확인한 뒤 저장하기 전에 연결한 세계관이 지워졌다 */
class WorldMissing extends Error {}

const WORLD_MISSING_MESSAGE = "연결한 세계관을 찾을 수 없어요. 캐릭터 설정에서 세계관을 다시 골라 주세요";

/**
 * 캐릭터 저장.
 * - publish=true: 필수 항목을 확인하고 공개 상태로 바꾼다. 공개·링크 공개면 등록 심사(pending)를 거친다.
 *   이미 공개 중이면 수정 등록이다: 다른 곳에서 먼저 수정했거나(baseUpdatedAt) 바뀐 항목이 없으면 막고,
 *   바뀐 항목·제작자 코멘트를 character_updates에 남기고, 알림을 고르면 심사 승인 뒤 팔로워에게 알린다.
 * - publish=false: 아직 등록 전이면 캐릭터에 저장하고, 공개 중인 캐릭터면 수정 초안으로만 남긴다.
 * 임시 저장할 때마다 임시 저장 내역(character_drafts)에 스냅샷을 남긴다.
 * 제작 화면에서 뺀 음성·비상업·제작자 코멘트·타깃 성별 컬럼은 건드리지 않고, 관계 장르는 카테고리·해시태그로 계산한다.
 */
export async function saveCharacter(
  input: unknown,
  rawOpts: { publish: boolean; id?: string; update?: { comment: string; notify: boolean }; baseUpdatedAt?: string },
): Promise<{ ok: true; data: SaveResult } | SaveFailure> {
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");
  if (isSuspended(current)) return fail("이용이 제한된 계정이에요");
  const parsedOpts = saveOptionsSchema.safeParse(rawOpts ?? {});
  if (!parsedOpts.success) return fail(parsedOpts.error.issues[0]?.message ?? BAD_REQUEST);
  const opts = parsedOpts.data;
  const publish = opts.publish;
  const targetId = opts.id;
  // 임시 저장도 새 characters 행을 만든다. 기존 작품의 수정·수정 초안은 그대로 허용한다.
  if (!targetId && !current.canCreateCharacter) return fail(CREATOR_IDENTITY_REQUIRED);

  const [existing] = targetId ? await db.select().from(characters).where(eq(characters.id, targetId)) : [];
  if (targetId) {
    if (!existing || existing.status === "deleted") return fail("캐릭터를 찾을 수 없습니다");
    if (existing.creatorId !== current.id && current.role !== "admin") return fail("수정 권한이 없습니다");
  }
  const wasPublished = existing?.status === "published";
  const ownerId = existing?.creatorId ?? current.id;

  // 공개 중인 캐릭터의 임시 저장은 실제 캐릭터를 바꾸지 않고 수정 초안으로만 남긴다.
  if (wasPublished && !publish && targetId && existing) {
    const checked = checkDraft(input, { publish: false });
    if (!checked.ok) return { ok: false, error: checked.message, problems: checked.problems };
    await saveSnapshot(ownerId, targetId, checked.data, { revision: true });
    refresh();
    return ok({
      id: targetId,
      mode: "revision",
      reviewStatus: existing.reviewStatus,
      exclusiveSince: existing.exclusiveSince?.toISOString() ?? null,
      updatedAt: (await contentVersion(existing)).toISOString(),
    });
  }

  const checked = checkDraft(input, { publish });
  if (!checked.ok) return { ok: false, error: checked.message, problems: checked.problems };
  const draft: CharacterDraft = { ...checked.data, images: withImageCodes(checked.data.images) };
  const willBePublished = publish || wasPublished;

  // 드립 온리는 설정 후 EXCLUSIVE_LOCK_DAYS 동안 끌 수 없다.
  const now = new Date();
  if (existing?.isExclusive && existing.exclusiveSince && !draft.isExclusive) {
    const unlockAt = new Date(existing.exclusiveSince.getTime() + EXCLUSIVE_LOCK_DAYS * 86_400_000);
    if (unlockAt > now) return fail(`아른 온리는 ${formatDate(unlockAt)}부터 해제할 수 있어요`);
  }
  const exclusiveSince = draft.isExclusive
    ? (existing?.isExclusive ? existing.exclusiveSince : null) ?? (willBePublished ? now : null)
    : null;

  // 성인 캐릭터는 성인 인증을 마친 제작자만 등록할 수 있다.
  // 등록된 성인 캐릭터는 제작자가 끌 수 없어서, 초안 값과 인증 상태에 관계없이 성인으로 둔다.
  // 사이트가 성인 콘텐츠를 숨기는 동안에는 저장된 이용 대상을 그대로 둔다. 새로 성인으로 지정하면 숨김 중 성인 등록이 되고,
  // 성인을 전체 이용가로 바꾸면 숨긴 내용이 전체 공개되므로, 조용히 바꿔 저장하지 않고 거절한다.
  const adultHidden = !current.adultContentVisible;
  const savedAdult = Boolean(existing?.isAdult);
  const adultLocked = isAdultLocked(existing, current.role);
  if (adultHidden && draft.isAdult && current.adultVerified && !savedAdult) {
    return fail("지금은 성인 이용자 전용 캐릭터를 새로 등록할 수 없어요. 이용 대상을 전체 이용자로 바꿔 주세요");
  }
  if (adultHidden && !draft.isAdult && savedAdult && !adultLocked) return fail("지금은 이용 대상을 바꿀 수 없어요");
  const isAdult = adultLocked || (adultHidden ? savedAdult : draft.isAdult && current.adultVerified);

  // 성인 작품을 전체 이용가로 바꿀 때는 관리자 수정도 기존 썸네일과 에셋의 등급을 확인한다.
  if (current.role !== "admin" || (savedAdult && !isAdult)) {
    const imageError = await checkImageUrls(
      ownerId,
      characterFileUrls(draft),
      { adult: isAdult, wasAdult: savedAdult, existing: existing ? characterFileUrls(existing) : undefined },
    );
    if (imageError) return fail(imageError);
  }

  const [recommendedModel, categoryId] = await Promise.all([
    validModelId(draft.recommendedModel),
    validCategoryId(draft.categoryId),
  ]);
  // 세계관은 이 작품 제작자의 것만 연결한다. 지워졌거나 남의 세계관이면 조용히 풀지 않고 다시 고르게 한다.
  if (draft.worldId && !(await ownsWorld(ownerId, draft.worldId))) {
    return { ok: false, error: WORLD_MISSING_MESSAGE, problems: [{ tab: "details", message: WORLD_MISSING_MESSAGE }] };
  }
  // 공개 여부를 아직 고르지 않은 초안('')은 지금 값을 둔다 (새 캐릭터는 컬럼 기본값).
  const visibility = draft.visibility || existing?.visibility || null;

  // 공개 중인 캐릭터의 수정 등록: 바뀐 항목을 확인한다.
  const isUpdate = Boolean(wasPublished && publish && existing);
  let fields: string[] = [];
  if (isUpdate && existing) {
    const tagRows = await db
      .select({ name: tags.name })
      .from(characterTags)
      .innerJoin(tags, eq(tags.id, characterTags.tagId))
      .where(eq(characterTags.characterId, existing.id))
      .orderBy(characterTags.sortOrder);
    const before = draftFromCharacter({ ...existing, tags: tagRows.map((t) => t.name) }, draft.images);
    const afterDraft: CharacterDraft = {
      ...draft,
      visibility: (visibility ?? before.visibility) as CharacterDraft["visibility"],
      isAdult,
      categoryId,
      recommendedModel,
    };
    fields = changedFields(comparableDraft(before), comparableDraft(afterDraft));
    if (!fields.length) return fail("변경된 내용이 없어요");
  }

  // 공개·링크 공개로 등록(또는 다시 등록)하면 최신 내용으로 심사한다.
  const needsReview = publish && visibility !== "private";
  const reviewStatus = needsReview ? "pending" : (existing?.reviewStatus ?? "approved");
  // 처음 전체 공개되는 순간에만 팔로워에게 새 캐릭터를 알린다. 이미 전체 공개 중인 캐릭터의 수정 등록은 업데이트 알림을 고를 수 있다.
  const becamePublic = publish && visibility === "public" && !(wasPublished && existing?.visibility === "public");
  const notifyUpdate = isUpdate && Boolean(opts.update?.notify) && visibility === "public" && !becamePublic;
  const publishedAt = firstPublicAt(existing?.publishedAt ?? null, publish && visibility === "public", now);

  const scenarios = storedScenarios(draft.scenarios, draft.details);
  const values = {
    name: draft.name,
    ...storedIntroduction(draft),
    aiSummary: draft.aiSummary,
    tagline: publicAssetText(draft.tagline, draft.images),
    coverImage: draft.coverImage,
    imageCrops: draft.imageCrops ?? null,
    systemTemplate: draft.systemTemplate,
    systemPrompt: draft.systemPrompt,
    details: storedDetails(draft.details, scenarios[0] ?? { date: "", location: "" }),
    images: storedImages(draft.images),
    scenarios,
    keywordBooks: storedKeywordBooks(draft.keywordBooks),
    cast: storedCast(draft.cast, draft.images),
    worldId: draft.worldId,
    categoryId,
    pairing: pairingFromTaxonomy(categoryId, draft.tags),
    ...(visibility ? { visibility } : {}),
    isAdult,
    recommendedModel,
    chatSettings: storedChatSettings(draft.chatSettings),
    isExclusive: draft.isExclusive,
    exclusiveSince,
    reviewStatus,
    ...(needsReview ? { reviewNote: "" } : {}),
  };

  let saved: { id: string; version: Date; updateId: string | null };
  try {
    saved = await db.transaction(async (tx) => {
      // 위에서 확인한 뒤 세계관이 지워졌을 수 있다. 저장이 끝날 때까지 지우지 못하게 잠그고, 이미 없으면 외래 키 오류 대신 다시 고르게 한다.
      if (draft.worldId && !(await lockOwnedWorld(tx, ownerId, draft.worldId))) throw new WorldMissing();
      let characterId: string;
      let version: Date;
      let updateId: string | null = null;
      if (targetId && existing) {
        if (isUpdate) {
          // 같은 캐릭터의 수정 등록을 한 줄로 세우고, 편집을 시작한 뒤 다른 곳에서 먼저 수정 등록했는지 본다.
          const [locked] = await tx
            .select({ id: characters.id, status: characters.status, publishedAt: characters.publishedAt, createdAt: characters.createdAt, updatedAt: characters.updatedAt })
            .from(characters)
            .where(eq(characters.id, targetId))
            .for("update");
          const latest = await contentVersion(locked, tx);
          if (opts.baseUpdatedAt && new Date(opts.baseUpdatedAt).getTime() !== latest.getTime()) throw new SaveConflict();
        }
        const [row] = await tx
          .update(characters)
          .set({
            ...values,
            status: publish ? "published" : existing.status,
            publishedAt,
          })
          .where(eq(characters.id, targetId))
          .returning({ id: characters.id, status: characters.status, publishedAt: characters.publishedAt, createdAt: characters.createdAt, updatedAt: characters.updatedAt });
        characterId = row.id;
        // 바꾸거나 뺀 이미지는 정기 작업이 저장소에서 지운다(임시 저장 내역·다른 캐릭터·앨범이 아직 쓰면 남긴다).
        await queueStorageDeletion(tx, droppedUrls(characterFileUrls(existing), characterFileUrls(values)));
        if (isUpdate) {
          const [update] = await tx
            .insert(characterUpdates)
            .values({ characterId, fields, comment: opts.update?.comment ?? "", createdAt: now })
            .returning({ id: characterUpdates.id, createdAt: characterUpdates.createdAt });
          updateId = update.id;
          version = update.createdAt;
        } else {
          version = await contentVersion(row, tx);
        }
      } else {
        const [row] = await tx
          .insert(characters)
          .values({
            ...values,
            creatorId: current.id,
            status: publish ? "published" : "draft",
            publishedAt,
          })
          .returning({ id: characters.id, status: characters.status, publishedAt: characters.publishedAt, createdAt: characters.createdAt, updatedAt: characters.updatedAt });
        characterId = row.id;
        version = await contentVersion(row, tx);
      }

      await saveCharacterTags(tx, characterId, draft.tags, {
        publishedAt,
        public: publish && visibility === "public",
        isExclusive: draft.isExclusive,
        scenarioCount: scenarios.length,
      }, now);

      // 시험 환경에서 웹으로 수정 등록해도 같은 원본을 앱에서 다시 판정한다.
      if (process.env.MOBILE_CONFIG && needsReview && !isAdult && (!existing || existing.moderation === "ok")) {
        await submitWork(tx, ownerId, characterId);
      }

      // 수정 등록을 마치면 남아 있던 수정 초안은 반영된 것으로 본다.
      if (publish) {
        await tx
          .update(characterDrafts)
          .set({ data: sql`${characterDrafts.data} - ${REVISION_SQL}`, updatedAt: sql`${characterDrafts.updatedAt}` })
          .where(and(eq(characterDrafts.characterId, characterId), sql`${characterDrafts.data} ? ${REVISION_SQL}`));
      }
      return { id: characterId, version, updateId };
    });
  } catch (error) {
    if (error instanceof SaveConflict) return fail(CONFLICT_MESSAGE);
    if (error instanceof WorldMissing) {
      return { ok: false, error: WORLD_MISSING_MESSAGE, problems: [{ tab: "details", message: WORLD_MISSING_MESSAGE }] };
    }
    throw error;
  }
  const { id, updateId } = saved;

  if (!publish) await saveSnapshot(ownerId, id, draft, { revision: false });

  if (publish) {
    after(async () => {
      try {
        const status = needsReview ? await reviewCharacter(id, { announce: becamePublic }) : reviewStatus;
        // 업데이트 알림은 심사를 통과한 전체 공개 캐릭터만 보낸다(운영자 확인으로 넘어가면 보내지 않는다).
        if (notifyUpdate && updateId && status === "approved") await announceUpdate(updateId);
        await checkBadges(ownerId, "character");
        await refreshCreatorGrade(ownerId);
        // 파운딩 선착순 모집 기간이면 처음 전체 공개한 제작자를 받는다(lib/founding.ts, 기간·정원은 운영 설정).
        if (becamePublic && status === "approved") await maybeEnrollFounding(ownerId);
      } catch (error) {
        console.error("[character] after publish", error);
      }
    });
  }

  refresh();
  return ok({
    id,
    mode: publish ? "published" : "saved",
    reviewStatus,
    exclusiveSince: exclusiveSince?.toISOString() ?? null,
    updatedAt: saved.version.toISOString(),
  });
}

/** 임시 저장 스냅샷을 남기고 오래되거나 넘친 내역을 정리한다. */
async function saveSnapshot(userId: string, characterId: string | null, draft: CharacterDraft, opts: { revision: boolean }) {
  const data: Record<string, unknown> = { ...draft };
  if (opts.revision) data[REVISION_KEY] = true;
  await db.insert(characterDrafts).values({ userId, characterId, name: draft.name.slice(0, 40), data });
  const cutoff = new Date(Date.now() - DRAFT_HISTORY_DAYS * 86_400_000);
  const expired = await db
    .delete(characterDrafts)
    .where(and(eq(characterDrafts.userId, userId), lt(characterDrafts.updatedAt, cutoff)))
    .returning(DRAFT_FILES);
  const overflow = await db
    .select({ id: characterDrafts.id })
    .from(characterDrafts)
    .where(eq(characterDrafts.userId, userId))
    .orderBy(desc(characterDrafts.updatedAt))
    .offset(DRAFT_HISTORY_MAX);
  const trimmed = overflow.length
    ? await db
        .delete(characterDrafts)
        .where(inArray(characterDrafts.id, overflow.map((r) => r.id)))
        .returning(DRAFT_FILES)
    : [];
  // 지운 내역에만 있던 이미지(편집 중 올렸다 뺀 그림 등)는 정기 작업이 저장소에서 지운다.
  await queueStorageDeletion(db, [...expired, ...trimmed].flatMap(draftFileUrls));
}

export type DraftSnapshotItem = {
  id: string;
  name: string;
  characterId: string | null;
  characterName: string | null;
  characterStatus: string | null;
  revision: boolean;
  updatedAt: string;
  /** 대표 이미지 주소 (스냅샷의 첫 이미지, 없으면 캐릭터의 첫 이미지) */
  imageUrl?: string;
};

/** 내 임시 저장 내역 (최근 순) */
export async function listDraftSnapshots(): Promise<ActionResult<DraftSnapshotItem[]>> {
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");
  const rows = await db
    .select({
      id: characterDrafts.id,
      name: characterDrafts.name,
      characterId: characterDrafts.characterId,
      characterName: characters.name,
      characterStatus: characters.status,
      revision: sql<boolean>`coalesce((${characterDrafts.data}->>${REVISION_SQL})::boolean, false)`,
      updatedAt: characterDrafts.updatedAt,
      imageUrl: sql<string | null>`coalesce(nullif(${characterDrafts.data}->>'coverImage', ''), ${characterDrafts.data}->'images'->0->>'url', ${coverImageUrl})`,
    })
    .from(characterDrafts)
    .leftJoin(characters, eq(characters.id, characterDrafts.characterId))
    .where(eq(characterDrafts.userId, current.id))
    .orderBy(desc(characterDrafts.updatedAt))
    .limit(DRAFT_HISTORY_MAX);
  return ok(
    rows.map(({ imageUrl, ...r }) => ({
      ...r,
      updatedAt: r.updatedAt.toISOString(),
      ...(typeof imageUrl === "string" && imageUrl ? { imageUrl } : {}),
    })),
  );
}

/** 임시 저장 스냅샷 하나를 편집용 초안으로 */
export async function getDraftSnapshot(id: string): Promise<ActionResult<{ draft: CharacterDraft; characterId: string | null }>> {
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");
  if (!uuid.safeParse(id).success) return fail("잘못된 요청입니다");
  const [row] = await db
    .select({ data: characterDrafts.data, characterId: characterDrafts.characterId })
    .from(characterDrafts)
    .where(and(eq(characterDrafts.id, id), eq(characterDrafts.userId, current.id)));
  if (!row) return fail("임시 저장 내역을 찾을 수 없어요");
  return ok({ draft: draftFromUnknown(row.data), characterId: row.characterId });
}

export async function deleteDraftSnapshot(id: string): Promise<ActionResult> {
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");
  if (!uuid.safeParse(id).success) return fail("잘못된 요청입니다");
  const removed = await db
    .delete(characterDrafts)
    .where(and(eq(characterDrafts.id, id), eq(characterDrafts.userId, current.id)))
    .returning(DRAFT_FILES);
  if (!removed.length) return fail("임시 저장 내역을 찾을 수 없어요");
  await queueStorageDeletion(db, draftFileUrls(removed[0]));
  refresh();
  return ok(undefined);
}

/** 공개 중인 캐릭터의 수정 초안을 버린다 (처음부터 수정) */
export async function discardRevision(characterId: string): Promise<ActionResult> {
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");
  if (!uuid.safeParse(characterId).success) return fail("잘못된 요청입니다");
  await db
    .update(characterDrafts)
    .set({ data: sql`${characterDrafts.data} - ${REVISION_SQL}`, updatedAt: sql`${characterDrafts.updatedAt}` })
    .where(
      and(
        eq(characterDrafts.characterId, characterId),
        eq(characterDrafts.userId, current.id),
        sql`${characterDrafts.data} ? ${REVISION_SQL}`,
      ),
    );
  refresh();
  return ok(undefined);
}

export type MyCharacterOption = {
  id: string;
  name: string;
  imageUrl: string | null;
  status: string;
  lorebookCount: number;
  updatedAt: string;
};

/** 캐릭터 불러오기·로어북 불러오기용 내 캐릭터 목록 (삭제 제외) */
export async function listMyCharacterOptions(): Promise<ActionResult<MyCharacterOption[]>> {
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");
  const rows = await db
    .select({
      id: characters.id,
      name: characters.name,
      imageUrl: coverImageUrl,
      status: characters.status,
      lorebookCount: sql<number>`jsonb_array_length(${characters.keywordBooks})::int`,
      updatedAt: characters.updatedAt,
    })
    .from(characters)
    .where(and(eq(characters.creatorId, current.id), ne(characters.status, "deleted")))
    .orderBy(desc(characters.updatedAt))
    .limit(200);
  return ok(rows.map((r) => ({ ...r, updatedAt: r.updatedAt.toISOString() })));
}

/** 내 캐릭터 내용을 편집용 초안으로 (캐릭터 불러오기) */
export async function getMyCharacterDraft(id: string): Promise<ActionResult<CharacterDraft>> {
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");
  if (!uuid.safeParse(id).success) return fail("잘못된 요청입니다");
  const [row] = await db
    .select()
    .from(characters)
    .where(and(eq(characters.id, id), eq(characters.creatorId, current.id), ne(characters.status, "deleted")));
  if (!row) return fail("캐릭터를 찾을 수 없어요");
  const tagRows = await db
    .select({ name: tags.name })
    .from(characterTags)
    .innerJoin(tags, eq(tags.id, characterTags.tagId))
    .where(eq(characterTags.characterId, id))
    .orderBy(characterTags.sortOrder);
  return ok(draftFromCharacter({ ...row, tags: tagRows.map((t) => t.name) }));
}

/** 내 다른 캐릭터의 로어북 항목 */
export async function getMyLorebook(id: string): Promise<ActionResult<KeywordBook[]>> {
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");
  if (!uuid.safeParse(id).success) return fail("잘못된 요청입니다");
  const [row] = await db
    .select({ keywordBooks: characters.keywordBooks })
    .from(characters)
    .where(and(eq(characters.id, id), eq(characters.creatorId, current.id), ne(characters.status, "deleted")));
  if (!row) return fail("캐릭터를 찾을 수 없어요");
  return ok(row.keywordBooks);
}

const tagRequestSchema = z.object({
  name: z.string().max(100),
  reason: z.string().trim().max(DRAFT_LIMITS.tagRequestReason, `의견은 ${DRAFT_LIMITS.tagRequestReason}자까지 쓸 수 있어요`),
});

/** 원하는 대표 해시태그 제안 (운영자가 검토) */
export async function requestTag(input: { name: string; reason: string }): Promise<ActionResult> {
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");
  const parsed = tagRequestSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "입력값을 확인하세요");
  const name = normalizeTag(parsed.data.name).slice(0, DRAFT_LIMITS.tagRequestName);
  if (!name) return fail("제안할 태그 이름을 입력하세요");
  if (!(await rateLimit(`tag-request:${current.id}`, 10, 86_400))) return fail("태그 제안은 하루 10번까지 할 수 있어요");

  const [primary] = await db
    .select({ id: tags.id })
    .from(tags)
    .where(and(eq(tags.name, name), eq(tags.isPrimary, true)));
  if (primary) return fail("이미 대표 태그로 있어요");
  const [dup] = await db
    .select({ id: tagRequests.id })
    .from(tagRequests)
    .where(and(eq(tagRequests.userId, current.id), eq(tagRequests.name, name), eq(tagRequests.status, "pending")));
  if (dup) return fail("이미 제안한 태그예요. 검토가 끝날 때까지 기다려 주세요");

  await db.insert(tagRequests).values({ userId: current.id, name, reason: parsed.data.reason });
  return ok(undefined);
}

/**
 * 캐릭터 삭제 (제작자·관리자). 기존 대화방이 "삭제된 캐릭터"를 안내할 수 있도록 소프트 삭제한다.
 * redirectTo를 주면 삭제 후 그 경로로 이동한다(편집 화면처럼 삭제된 캐릭터를 보고 있던 경우).
 */
export async function deleteCharacter(id: string, opts: { redirectTo?: string } = {}): Promise<ActionResult> {
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");
  if (!uuid.safeParse(id).success) return fail("잘못된 요청입니다");
  const [row] = await db
    .select({ creatorId: characters.creatorId, status: characters.status })
    .from(characters)
    .where(eq(characters.id, id));
  if (!row || row.status === "deleted") return fail("캐릭터를 찾을 수 없습니다");
  if (row.creatorId !== current.id && current.role !== "admin") return fail("삭제 권한이 없습니다");

  await softDeleteCharacter(id);

  const target = opts?.redirectTo;
  if (typeof target === "string" && safeNext(target) === target) redirect(target);
  refresh();
  return ok(undefined);
}

/** 목록·검색에서 빼고 새 대화를 막는다. 대화방·댓글은 남겨 둔다. */
async function softDeleteCharacter(id: string) {
  await db
    .update(characters)
    .set({ status: "deleted", isExclusive: false, exclusiveSince: null })
    .where(eq(characters.id, id));
  await db
    .update(characterDrafts)
    .set({ data: sql`${characterDrafts.data} - ${REVISION_SQL}`, updatedAt: sql`${characterDrafts.updatedAt}` })
    .where(and(eq(characterDrafts.characterId, id), sql`${characterDrafts.data} ? ${REVISION_SQL}`));
}

async function validModelId(modelId: string | null) {
  if (!modelId) return null;
  const [row] = await db
    .select({ id: aiModels.id })
    .from(aiModels)
    .where(and(eq(aiModels.id, modelId), eq(aiModels.enabled, true)));
  return row?.id ?? null;
}

async function validCategoryId(categoryId: string | null) {
  if (!categoryId) return null;
  const [row] = await db.select({ id: categories.id }).from(categories).where(eq(categories.id, categoryId));
  return row?.id ?? null;
}
