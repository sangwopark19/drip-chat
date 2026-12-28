import "server-only";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import type { Database } from "@/db";
import { CHARACTER_DESCRIPTION_MAX, CHARACTER_TAGLINE_MAX } from "@/lib/config";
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
import { storedCast, storedChatSettings, storedDetails, storedImages, storedKeywordBooks, storedScenarios } from "@/app/(main)/character/stored-draft";
import { studioData } from "@/components/mobile/studio-data";
import { saveCharacterTags } from "@/lib/contest-entries";
import { creatorAccess } from "@/lib/identity/policy";
import { mobileGate } from "@/lib/mobile/auth/consent";
import { appText } from "@/lib/mobile/reader-text";
import { pairingFromTaxonomy } from "@/lib/pairing";
import type { Executor } from "@/lib/points";
import { checkDraft, draftFromCharacter, keywordBookSchema } from "@/lib/validation/character";
import { mobileStudioData as data, mobileStudioDraft, type StudioData } from "@/lib/validation/mobile-studio";
import { response, type Visitor } from "./start";
import { eligibleWork, lockApprovedSource, submitWork } from "./works";
import { ownsStudioCovers } from "./covers";

// 승인 여부나 좋아요 수 변경으로 편집 중인 초안을 잃지 않도록 실제 원본의 변경만 비교한다.
const sourceRevision = sql<string>`encode(sha256(convert_to((to_jsonb(characters) -
  array['updated_at','like_count','comment_count','chat_count','review_status','review_note','boost_until'])::text,'UTF8')), 'hex')`;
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
export function safeStudioInput(value: unknown): boolean {
  if (typeof value === "string") return appText(value);
  if (value && typeof value === "object") return Object.values(value).every(safeStudioInput);
  return true;
}

function drafts(db: Executor, userId: string, id?: string) {
  return db
    .selectDistinctOn([characters.id], {
      draftId: characters.id,
      updatedAt: characters.updatedAt,
      savedAt: characterDrafts.createdAt,
      sceneId: sql<string | null>`${characterDrafts.data}->'scenarios'->0->>'id'`,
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
  if (!checked.success) return null;
  const { rev, data, versionAt } = checked.data;
  if (!data.scenarios) data.scenarios = mobileStudioDraft(data, row.sceneId ?? "opening").scenarios;
  if (!safeStudioInput(data)) return null;
  const editable = checked.data.source
    ? row.source === checked.data.source
    : row.status === "draft" && row.updatedAt.toISOString() === versionAt;
  const reason = row.state === "limited" && row.reason && safeStudioInput(row.reason) ? row.reason : null;
  return {
    draftId: row.draftId,
    updatedAt: row.savedAt,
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
      .select({
        id: aiModels.id, name: aiModels.name, description: aiModels.description, tier: aiModels.tier,
        cost: aiModels.cost, supportsReasoning: aiModels.supportsReasoning, isDefault: aiModels.isDefault,
      })
      .from(aiModels)
      .where(and(eq(aiModels.enabled, true), eq(aiModels.earlyTier, "")))
      .orderBy(desc(aiModels.isDefault), aiModels.sortOrder),
  ]);
  return {
    categories: genres.filter(category => safeStudioInput(category)),
    models: models.filter(model => safeStudioInput([model.id, model.name, model.tier])).map(model => ({
      ...model, description: safeStudioInput(model.description) ? model.description : "",
    })),
  };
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
      updatedAt: characters.updatedAt,
      lorebookCount: sql<number>`jsonb_array_length(${workVersions.source}->'keywordBooks')`,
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
    .filter((row) => safeStudioInput([row.name, row.tagline]))
    .map((row) => ({
      ...row,
      description:
        row.description && row.description.length <= CHARACTER_DESCRIPTION_MAX && safeStudioInput(row.description)
          ? row.description
          : null,
    }));
}

// 구형 화면이 보내지 않은 설정은 보존한다. 첫 장면의 구형 필드만 바뀌면 그 장면의 나머지 정보도 유지한다.
function mergeStudioEdit(previous: StudioData, next: StudioData) {
  if ((next.game && !previous.game) || (previous.game && (next.affinity || next.statusWindow))) return;
  const merged = { ...previous, ...next };
  // 장면과 단축어를 보내는 편집기에서는 상태창과 권장 설정을 해제할 수도 있다.
  if (next.scenarios && next.commands) {
    merged.statusWindow = next.statusWindow;
    merged.affinity = next.affinity;
    merged.modelConfig = next.modelConfig;
    merged.lorebookMax = next.lorebookMax;
    merged.prioritizeUserKeywords = next.prioritizeUserKeywords;
  } else {
    if (next.statusWindow) delete merged.affinity;
    if (next.affinity) delete merged.statusWindow;
  }
  if (next.assets) {
    merged.coverId = next.coverId;
    merged.coverFace = next.coverFace;
  } else if (next.coverId && previous.coverId !== next.coverId) {
    merged.coverFace = next.coverFace;
  }
  if (!next.scenarios && previous.scenarios) {
    const { title, situation, firstMessage } = next;
    const [first, ...rest] = previous.scenarios;
    merged.scenarios = [{ ...first, title, situation, firstMessage }, ...rest];
  }
  return data.safeParse(merged).data;
}

// 개인 초안 또는 본인의 현재 승인판에서만 읽는다. 다른 작품의 원문·설정과 미승인 웹 수정본은 반환하지 않는다.
async function studioBooks(db: Database, uid: string, workId: string) {
  if (!z.uuid().safeParse(workId).success) return invalid();
  const [owner] = await db.select().from(user).where(eq(user.id, uid));
  if (!owner || !creatorAccess(owner).canCreateCharacter || await mobileGate(db, uid)) return unavailable();
  const saved = project((await drafts(db, uid, workId))[0]);
  if (saved) return response(200, { books: saved.data.keywordBooks ?? [] });
  const [row] = await db
    .select({ books: sql<unknown>`${workVersions.source}->'keywordBooks'` })
    .from(characters)
    .innerJoin(workVersions, eq(workVersions.workId, characters.id))
    .where(and(eq(characters.id, workId), eq(characters.creatorId, uid), eligibleWork(uid)));
  if (!row || !Array.isArray(row.books)) return unavailable();
  const books = row.books.flatMap(entry => {
    const book = keywordBookSchema.safeParse(entry);
    return book.success && safeStudioInput(book.data) ? [book.data] : [];
  });
  return response(200, { books });
}

/** 승인판에서 새 앱 초안에 쓸 텍스트만 반환한다. 원작도 새 작품도 이 요청으로는 저장하지 않는다. */
async function importWebWork(db: Database, uid: string, workId: string) {
  if (!z.uuid().safeParse(workId).success) return invalid();
  return db.transaction(async tx => {
    const [owner] = await tx.select().from(user).where(eq(user.id, uid)).for("share");
    if (!owner || !creatorAccess(owner).identityVerified || await mobileGate(tx, uid)) return unavailable();
    const [approved] = await tx
      .select({ id: workVersions.id, digest: workVersions.digest, source: workVersions.source, category: characters.categoryId })
      .from(characters)
      .innerJoin(workVersions, eq(workVersions.workId, characters.id))
      .where(and(eq(characters.id, workId), eq(characters.creatorId, uid), eligibleWork(uid)));
    if (!approved || !(await lockApprovedSource(tx, workId, uid, approved.digest))) return unavailable();
    // 잠금을 얻기 전 판이 교체되거나 웹에서 수정을 시작했는지도 재확인한다.
    const [current] = await webCopies(tx, uid, workId);
    if (!current || current.version !== approved.id) return unavailable();

    const { source } = approved;
    const options = await catalog(tx);
    const category = options.categories.find(c => c.id === approved.category) ?? options.categories[0];
    const model = options.models.find(m => m.id === source.recommendedModel) ?? options.models[0];
    if (!category || !model) return unavailable();
    // 서식 소개의 평문은 승인판에 이미 있다. 원본 HTML·이미지·세계관·결제 및 독점 설정은 옮기지 않는다.
    const draft = draftFromCharacter({
      ...source, categoryId: category.id, recommendedModel: model.id, visibility: "private",
      isAdult: false, isExclusive: false, worldId: null, images: [], coverImage: "",
    });
    if ((source.chatSettings.game && !draft.chatSettings.game) ||
      (!source.chatSettings.game && source.chatSettings.statusWindow && !draft.chatSettings.statusWindow)) return invalid();
    delete draft.chatSettings.modelConfig;
    // 새 앱 초안 저장과 똑같이 삭제된 이미지 연결을 정리하고 허용된 데이터만 다시 검사한다.
    const result = data.safeParse(studioData(draft, source.nonCommercial));
    if (!result.success || !checkDraft(mobileStudioDraft(result.data), { publish: false }).ok) return invalid();
    if (!safeStudioInput(result.data)) return response(422, "unsafe_input");
    return response(200, { data: result.data });
  });
}

async function reviseCopy(db: Database, uid: string, workId: string, body: unknown) {
  const parsed = copyInput.safeParse(body);
  if (!parsed.success || !z.uuid().safeParse(workId).success) return invalid();
  const { version, rev, tagline, description } = parsed.data;
  if (
    !safeStudioInput([tagline, description]) ||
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
  const booksId = path.match(/^\/studio\/lorebooks\/([a-f0-9-]+)$/i)?.[1];
  if (method === "GET" && booksId) return studioBooks(db, userId, booksId);
  const importId = path.match(/^\/studio\/import\/([a-f0-9-]+)$/i)?.[1];
  if (method === "GET" && importId) return importWebWork(db, userId, importId);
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
            lorebookCount: draft.data.keywordBooks?.length ?? 0,
            updatedAt: draft.updatedAt,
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
    let input = edit?.data ?? previous?.data;
    if (previous && edit) {
      input = mergeStudioEdit(previous.data, edit.data);
      if (!input) return invalid();
    }
    if (!input || !safeStudioInput(input)) return response(422, "unsafe_input");
    if (existing?.status === "published" && existing.nonCommercial && input.nonCommercial === false) return invalid();
    const choices = await catalog(tx);
    if (
      !choices.categories.some((g) => g.id === input.categoryId) ||
      !choices.models.some((m) => m.id === input.recommendedModel) ||
      input.modelConfig?.models.some(item => !choices.models.some(m => m.id === item.model))
    )
      return invalid();
    if (!(await ownsStudioCovers(tx, userId, input))) return invalid();
    const proposed = mobileStudioDraft(input, existing?.scenarios[0]?.id);
    if (!input.coverId && p.realm === "dev")
      proposed.images = [{ id: "cover", code: "cover", emotion: "표지", url: "/seed/mobile-trial.svg" }];
    if (submission && !proposed.images.length) return invalid();
    const draft = checkDraft({ ...proposed, visibility: submission?.visibility ?? "private" }, { publish: !!submission });
    if (!draft.ok) return invalid();
    // 예전 상세 정보(info)를 소개에 합치고 태그를 정리한 뒤에도 실제 등록할 문구를 검사한다.
    if (!safeStudioInput([draft.data.description, draft.data.tags])) return response(422, "unsafe_input");
    const now = new Date();
    const scenarios = storedScenarios(draft.data.scenarios, draft.data.details);
    const values = {
      name: draft.data.name,
      description: draft.data.description,
      tagline: draft.data.tagline,
      aiSummary: draft.data.aiSummary,
      systemPrompt: draft.data.systemPrompt,
      systemTemplate: draft.data.systemTemplate,
      details: storedDetails(draft.data.details, scenarios[0]),
      images: storedImages(draft.data.images),
      scenarios,
      keywordBooks: storedKeywordBooks(draft.data.keywordBooks),
      cast: storedCast(draft.data.cast, draft.data.images),
      nonCommercial: input.nonCommercial ?? existing?.nonCommercial ?? false,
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
          scenarioCount: scenarios.length,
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
