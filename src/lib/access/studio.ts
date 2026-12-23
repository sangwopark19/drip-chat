import "server-only";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import type { Database } from "@/db";
import {
  CHARACTER_DESCRIPTION_MAX,
  CHARACTER_NAME_MAX,
  CHARACTER_PROMPT_MAX,
  CHARACTER_TAGLINE_MAX,
  CHARACTER_TAGS_MAX,
} from "@/lib/config";
import {
  aiModels,
  categories,
  characterUpdates,
  characterDrafts,
  characters,
  reviewDecisions,
  user,
  workVersions,
} from "@/db/schema";
import { storedChatSettings, storedImages, storedScenarios } from "@/app/(main)/character/stored-draft";
import { CONDITION_MAX, patchAffinity } from "@/components/character-editor/simple-draft";
import { saveCharacterTags } from "@/lib/contest-entries";
import { creatorAccess } from "@/lib/identity/policy";
import { mobileGate } from "@/lib/mobile/auth/consent";
import { classify } from "@/lib/mobile/safety";
import { pairingFromTaxonomy } from "@/lib/pairing";
import type { Executor } from "@/lib/points";
import { checkDraft, DRAFT_LIMITS, emptyDraft, emptyScenario } from "@/lib/validation/character";
import { gameSchema } from "@/lib/validation/game";
import { response, type Visitor } from "./start";
import { eligibleWork, lockApprovedSource, submitWork } from "./works";

import { ownedCover } from "./covers";

// 승인 여부나 좋아요 수 변경으로 편집 중인 초안을 잃지 않도록 실제 원본의 변경만 비교한다.
const sourceRevision = sql<string>`encode(sha256(convert_to((to_jsonb(characters) -
  array['updated_at','like_count','comment_count','chat_count','review_status','review_note','boost_until'])::text,'UTF8')), 'hex')`;
const data = z.strictObject({
  coverId: z.uuid().optional(),
  name: z.string().trim().max(CHARACTER_NAME_MAX),
  description: z.string().trim().max(CHARACTER_DESCRIPTION_MAX),
  systemPrompt: z.string().trim().max(CHARACTER_PROMPT_MAX),
  title: z.string().trim().max(DRAFT_LIMITS.scenarioTitle),
  situation: z.string().trim().max(DRAFT_LIMITS.situation),
  firstMessage: z.string().trim().max(DRAFT_LIMITS.firstMessage),
  tags: z.array(z.string().trim().min(1).max(DRAFT_LIMITS.tag)).max(CHARACTER_TAGS_MAX),
  categoryId: z.string().min(1).max(64),
  recommendedModel: z.string().min(1).max(100),
  game: gameSchema.optional(),
  affinity: z.strictObject({
    enabled: z.boolean(),
    initial: z.int().min(0).max(100),
    condition: z.string().trim().max(CONDITION_MAX),
  }).optional(),
}).refine(input => !(input.game && input.affinity));
const visibility = z.enum(["public", "link"]);
const save = z.strictObject({ rev: z.int().min(0), data, visibility: visibility.optional() });
const publish = z.strictObject({ draftId: z.uuid(), rev: z.int().positive(), visibility });
const metadata = z.object({
  rev: z.int().positive(), versionAt: z.string(), source: z.string().optional(), data, visibility: visibility.optional(),
});
const unavailable = () => response(404, "unavailable");
const stale = () => response(409, "stale");
const invalid = () => response(400, "invalid_input");
// 스키마를 통과한 모든 문자열을 검사한다. 비공개 조건과 비활성화한 설정도 포함한다.
function safe(value: unknown): boolean {
  if (typeof value === "string") return !/[\u0000\uD800-\uDFFF]/u.test(value) && classify(value) === "allow";
  if (value && typeof value === "object") return Object.values(value).every(safe);
  return true;
}

function drafts(db: Executor, userId: string, id?: string) {
  return db
    .selectDistinctOn([characters.id], {
      draftId: characters.id,
      updatedAt: characters.updatedAt,
      source: sourceRevision,
      visibility: characters.visibility,
      status: characters.status,
      reason: sql<string | null>`(select ${reviewDecisions.reason} from ${reviewDecisions}
      join ${workVersions} on ${workVersions.id} = ${reviewDecisions.versionId}
      where ${workVersions.workId} = ${characters.id} and ${reviewDecisions.applied}
      order by ${reviewDecisions.createdAt} desc limit 1)`,
      metadata: sql<unknown>`${characterDrafts.data}->'_mobile'`,
      state: sql<
        string | null
      >`(select ${workVersions.state} from ${workVersions} where ${workVersions.workId} = ${characters.id}
      order by ${workVersions.number} desc limit 1)`,
    })
    .from(characters)
    .innerJoin(characterDrafts, eq(characterDrafts.characterId, characters.id))
    .where(
      and(
        eq(characters.creatorId, userId),
        eq(characterDrafts.userId, userId),
        eq(characters.isAdult, false),
        eq(characters.moderation, "ok"),
        inArray(characters.status, ["draft", "published"]),
        id ? eq(characters.id, id) : undefined,
      ),
    )
    .orderBy(characters.id, desc(characterDrafts.createdAt), desc(characterDrafts.id));
}

type DraftRow = Awaited<ReturnType<typeof drafts>>[number];
function project(row?: DraftRow) {
  if (!row) return null;
  const checked = metadata.safeParse(row.metadata);
  if (!checked.success || !safe(checked.data.data)) return null;
  const { rev, data, versionAt } = checked.data;
  const editable = checked.data.source
    ? row.source === checked.data.source
    : row.status === "draft" && row.updatedAt.toISOString() === versionAt;
  const reason = row.state === "limited" && row.reason && classify(row.reason) === "allow" ? row.reason : null;
  return {
    draftId: row.draftId,
    rev,
    data,
    visibility: checked.data.visibility ?? row.visibility,
    editable,
    reason,
    status: row.status === "published" ? row.state : "draft",
  };
}

async function catalog(db: Executor) {
  const [genres, models] = await Promise.all([
    db.select({ id: categories.id, name: categories.name }).from(categories).orderBy(categories.sortOrder),
    db
      .select({ id: aiModels.id, name: aiModels.name })
      .from(aiModels)
      .where(and(eq(aiModels.enabled, true), eq(aiModels.earlyTier, "")))
      .orderBy(desc(aiModels.isDefault), aiModels.sortOrder),
  ]);
  return { categories: genres, models };
}

// 웹 복합 작품은 편집할 공개 문구만 보낸다. 본문 서식·인물 설정·다중 장면·세계관은 재구성하지 않는다.
const copyInput = z.strictObject({
  version: z.uuid(),
  rev: z.string().regex(/^[a-f0-9]{64}$/),
  tagline: z
    .string()
    .trim()
    .max(CHARACTER_TAGLINE_MAX)
    .transform((line) => line.replace(/\s+/g, " ")),
  description: z.string().trim().min(1).max(CHARACTER_DESCRIPTION_MAX).optional(),
});
async function webCopies(tx: Executor, uid: string, workId?: string) {
  const rows = await tx
    .select({
      id: characters.id,
      version: workVersions.id,
      rev: sourceRevision,
      name: characters.name,
      tagline: characters.tagline,
      description: sql<
        string | null
      >`case when ${characters.introDesign} is null and ${characters.aiSummary} is not null
      and coalesce(${characters.details}->>'info','') = '' then ${characters.description} else null end`,
    })
    .from(characters)
    .innerJoin(workVersions, eq(workVersions.workId, characters.id))
    .where(
      and(
        eligibleWork(uid),
        eq(characters.creatorId, uid),
        eq(characters.reviewStatus, "approved"),
        workId ? eq(characters.id, workId) : undefined,
        sql`${characters.name} = ${workVersions.source}->>'name' and ${characters.tagline} = ${workVersions.source}->>'tagline'
      and ${characters.description} = ${workVersions.source}->>'description'`,
        sql`not exists (select 1 from character_drafts d where d.character_id = ${characters.id}
      and (d.data ? '_revision' or d.data ? '_mobile'))`,
        sql`not exists (select 1 from work_versions v where v.work_id=${characters.id} and v.number>${workVersions.number})`,
      ),
    )
    .orderBy(desc(characters.updatedAt))
    .limit(100);
  return rows
    .filter((row) => classify(row.name) === "allow" && classify(row.tagline) === "allow")
    .map((row) => ({
      ...row,
      description:
        row.description && row.description.length <= CHARACTER_DESCRIPTION_MAX && classify(row.description) === "allow"
          ? row.description
          : null,
    }));
}

async function reviseCopy(db: Database, uid: string, workId: string, body: unknown) {
  const parsed = copyInput.safeParse(body);
  if (!parsed.success || !z.uuid().safeParse(workId).success) return invalid();
  const { version, rev, tagline, description } = parsed.data;
  if (
    classify(tagline) !== "allow" ||
    (description && classify(description) !== "allow") ||
    /[<>]|img:|\{\{/.test(tagline + (description ?? ""))
  )
    return response(422, "unsafe_input");
  return db.transaction(async (tx) => {
    const [owner] = await tx.select().from(user).where(eq(user.id, uid)).for("update");
    const gate = await mobileGate(tx, uid);
    if (gate) return response(403, gate);
    if (!owner || !creatorAccess(owner).canCreateCharacter) return response(403, "identity_required");
    const [approved] = await tx
      .select({ digest: workVersions.digest })
      .from(workVersions)
      .where(and(eq(workVersions.workId, workId), eq(workVersions.id, version), eq(workVersions.active, true)));
    if (!approved || !(await lockApprovedSource(tx, workId, uid, approved.digest))) return stale();
    const [row] = await webCopies(tx, uid, workId);
    if (!row || row.version !== version || row.rev !== rev) return stale();
    if (description !== undefined && row.description === null) return invalid();
    const fields = [
      ...(tagline !== row.tagline ? ["tagline"] : []),
      ...(description !== undefined && description !== row.description ? ["description"] : []),
    ];
    if (!fields.length) return response(400, "unchanged");
    await tx
      .update(characters)
      .set({ tagline, ...(description === undefined ? {} : { description }), reviewStatus: "pending", reviewNote: "" })
      .where(and(eq(characters.id, workId), eq(characters.creatorId, uid)));
    await tx.insert(characterUpdates).values({ characterId: workId, fields });
    const next = await submitWork(tx, uid, workId);
    return response(200, { version: next.number, state: "pending" });
  });
}

export async function handleStudio(
  request: Request,
  path: string,
  db: Database,
  p: Visitor & { realm: string },
): Promise<Response | null> {
  if (path !== "/studio" && !path.startsWith("/studio/")) return null;
  if ((p.realm !== "prod" && (p.realm !== "dev" || process.env.NODE_ENV === "production")) || !p.userId)
    return unavailable();
  const userId = p.userId;
  const { method } = request;
  const webId = path.match(/^\/studio\/copy\/([a-f0-9-]+)$/i)?.[1];
  if (method === "PUT" && webId) return reviseCopy(db, userId, webId, await request.json());
  const draftId = path.match(/^\/studio\/drafts\/([a-f0-9-]+)$/i)?.[1];
  if (draftId && !z.uuid().safeParse(draftId).success) return invalid();
  if (method === "GET" && path === "/studio") {
    const [account] = await db.select().from(user).where(eq(user.id, userId));
    if (!account) return unavailable();
    const rows = await drafts(db, userId);
    const canCreate = creatorAccess(account).canCreateCharacter && !(await mobileGate(db, userId));
    return response(200, {
      canUpload: p.realm === "prod",
      canCreate,
      webItems: canCreate ? await webCopies(db, userId) : [],
      items: rows.flatMap((row) => {
        const draft = project(row);
        if (!draft) return [];
        return [
          {
            draftId: draft.draftId,
            name: draft.data.name,
            type: draft.data.game ? "game" : "character",
            rev: draft.rev,
            status: draft.status,
            editable: draft.editable,
          },
        ];
      }),
      ...(await catalog(db)),
    });
  }
  if (method === "GET" && draftId) {
    const row = project((await drafts(db, userId, draftId))[0]);
    return row ? response(200, row) : unavailable();
  }
  const body = await request.json().catch(() => null);
  const edit = draftId && method === "PUT" ? save.safeParse(body).data : undefined;
  const submission = path === "/studio/submissions" && method === "POST" ? publish.safeParse(body).data : undefined;
  const id = submission?.draftId ?? draftId;
  if (!id || (!edit && !submission)) return invalid();
  return db.transaction(async (tx) => {
    const [owner] = await tx.select().from(user).where(eq(user.id, userId)).for("update");
    const gate = await mobileGate(tx, userId);
    if (gate) return response(403, gate);
    if (!owner || !creatorAccess(owner).canCreateCharacter) return response(403, "identity_required");
    const [existing] = await tx
      .select()
      .from(characters)
      .where(and(eq(characters.id, id), eq(characters.creatorId, userId)))
      .for("update");
    const previous = existing && project((await drafts(tx, userId, id))[0]);
    if (existing && !previous) return unavailable();
    const rev = submission?.rev ?? edit!.rev;
    if (rev !== (previous?.rev ?? 0) || (previous && !previous.editable)) return stale();
    const input = edit?.data ?? previous?.data;
    // 예전 웹뷰는 새 설정을 보내지 않는다. 기존 유형과 설정을 유지하고 호감도는 enabled로만 끈다.
    if (previous && edit && input) {
      if ((input.game && !previous.data.game) || (input.affinity && previous.data.game)) return invalid();
      if (previous.data.game) input.game ??= previous.data.game;
      if (previous.data.affinity) input.affinity ??= previous.data.affinity;
    }
    if (!input || !safe(input)) return response(422, "unsafe_input");
    const choices = await catalog(tx);
    if (
      !choices.categories.some((g) => g.id === input.categoryId) ||
      !choices.models.some((m) => m.id === input.recommendedModel)
    )
      return invalid();
    const scene = {
      ...emptyScenario(input.title),
      id: existing?.scenarios[0]?.id ?? "opening",
      situation: input.situation,
      firstMessage: input.firstMessage,
    };
    const cover = input.coverId
      ? await ownedCover(tx, userId, input.coverId)
      : p.realm === "dev"
        ? "/seed/mobile-trial.svg"
        : null;
    if ((input.coverId || submission) && !cover) return invalid();
    const base = emptyDraft();
    const draft = checkDraft(
      {
        ...base,
        chatSettings: input.affinity
          ? patchAffinity(base.chatSettings, input.affinity)
          : { ...base.chatSettings, game: input.game },
        name: input.name,
        description: input.description,
        systemPrompt: input.systemPrompt,
        images: cover ? [{ id: "cover", url: cover, emotion: "표지", code: "cover" }] : [],
        scenarios: [scene],
        tags: input.tags,
        categoryId: input.categoryId,
        recommendedModel: input.recommendedModel,
        visibility: submission?.visibility ?? "private",
      },
      { publish: !!submission },
    );
    if (!draft.ok) return invalid();
    const now = new Date();
    const values = {
      name: draft.data.name,
      description: draft.data.description,
      systemPrompt: draft.data.systemPrompt,
      systemTemplate: draft.data.systemTemplate,
      images: storedImages(draft.data.images),
      scenarios: storedScenarios(draft.data.scenarios, draft.data.details),
      categoryId: input.categoryId,
      recommendedModel: input.recommendedModel,
      pairing: pairingFromTaxonomy(input.categoryId, draft.data.tags),
      chatSettings: storedChatSettings(draft.data.chatSettings),
      visibility: submission?.visibility ?? "private",
      status: submission ? "published" : "draft",
      reviewStatus: "pending",
      publishedAt: existing?.publishedAt ?? (submission?.visibility === "public" ? now : null),
      updatedAt: now,
    };
    // 공개된 작품의 임시 저장은 새 스냅숏만 추가한다. 기존 작품·태그·승인본은 검토 요청 전까지 유지한다.
    const staged = !submission && existing?.status === "published";
    if (existing && !staged) {
      await tx
        .update(characters)
        .set(values)
        .where(and(eq(characters.id, id), eq(characters.creatorId, userId)));
    } else if (!existing) {
      const [inserted] = await tx
        .insert(characters)
        .values({ ...values, creatorId: userId, id })
        .onConflictDoNothing()
        .returning({ id: characters.id });
      if (!inserted) return stale();
    }
    if (!staged)
      await saveCharacterTags(
        tx,
        id,
        draft.data.tags,
        {
          publishedAt: values.publishedAt,
          public: values.visibility === "public",
          isExclusive: false,
          scenarioCount: 1,
        },
        now,
      );
    const next = rev + 1;
    // 공개 범위 선택은 앱 초안에만 기억한다. 실제 공개 범위는 검토 요청에서 명시한 값만 사용한다.
    const selectedVisibility = submission?.visibility ?? edit?.visibility ?? visibility.safeParse(previous?.visibility).data;
    const [current] = await tx.select({ source: sourceRevision }).from(characters).where(eq(characters.id, id));
    await tx.insert(characterDrafts).values({
      userId,
      characterId: id,
      name: values.name,
      data: {
        ...draft.data,
        _mobile: { data: input, rev: next, versionAt: now.toISOString(), source: current.source, visibility: selectedVisibility },
      },
    });
    if (submission) {
      const version = await submitWork(tx, userId, id);
      return response(200, { workId: id, version: version.number, state: "pending" });
    }
    return response(200, { draftId: id, rev: next });
  });
}
