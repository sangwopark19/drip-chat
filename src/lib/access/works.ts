import "server-only";
import { createHash } from "node:crypto";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import type { Database } from "@/db";
import { reviewDecisions, versionAssets, workVersions, type WorkSource } from "@/db/mobile-access";
import { appSettings, deliveries, follows, pushFollows, characters, characterTags, tags, user, worlds } from "@/db/schema";
import type { Executor } from "@/lib/points";
import { queueStorageDeletion } from "@/lib/storage-cleanup";
import { notBlockedWork } from "./blocks";
import { artKey, type ReviewedArt } from "./reviewed-art";

export const MOBILE_POLICY = "general-v1";
export const digest = (text: string) => createHash("sha256").update(text).digest("hex");

/** 링크와 마크업은 허용 노드 변환기를 통과할 때까지 평문 응답에서도 제외한다. */
export function plainText(text: string) {
  return !/(?:[a-z][a-z0-9+.-]*:\/\/|www\.|(?:javascript|data):|<\/?[a-z!]|!\[|\]\(|(?:웹|외부)\s*(?:에서\s*)?충전)/iu.test(
    text.normalize("NFKC"),
  );
}

async function currentSource(db: Executor, workId: string, creatorId?: string) {
  // 웹 저장과 같은 순서로 세계관을 먼저 잠근다. 연결이 바뀌면 재검토한다.
  const [ref] = await db
    .select({ worldId: characters.worldId })
    .from(characters)
    .where(and(eq(characters.id, workId), creatorId === undefined ? undefined : eq(characters.creatorId, creatorId)));
  if (!ref) return null;
  const [world] = ref.worldId
    ? await db
        .select({ approved: worlds.approved, owner: worlds.creatorId })
        .from(worlds)
        .where(eq(worlds.id, ref.worldId))
        .for("share")
    : [];
  const [c] = await db
    .select()
    .from(characters)
    .where(and(eq(characters.id, workId), creatorId === undefined ? undefined : eq(characters.creatorId, creatorId)))
    .for("update");
  if (
    !c ||
    c.isAdult ||
    c.status !== "published" ||
    !["public", "link"].includes(c.visibility) ||
    c.moderation !== "ok"
  )
    return null;
  if (c.worldId !== ref.worldId || (c.worldId && world?.owner !== c.creatorId)) return null;
  const tagRows = await db
    .select({ name: tags.name })
    .from(characterTags)
    .innerJoin(tags, eq(characterTags.tagId, tags.id))
    .where(eq(characterTags.characterId, workId))
    .orderBy(asc(characterTags.sortOrder), asc(tags.id));
  const source: WorkSource = {
    name: c.name,
    description: c.description,
    tagline: c.tagline,
    creatorId: c.creatorId,
    systemPrompt: c.systemPrompt,
    systemTemplate: c.systemTemplate,
    details: c.details,
    aiSummary: c.aiSummary,
    keywordBooks: c.keywordBooks,
    cast: c.cast,
    chatSettings: c.chatSettings,
    recommendedModel: c.recommendedModel,
    pairing: c.pairing,
    worldId: c.worldId,
    scenarios: c.scenarios,
    images: c.images,
    coverImage: c.coverImage,
    nonCommercial: c.nonCommercial,
    world: world?.approved ?? null,
    tags: tagRows.map((t) => t.name),
  };
  return { source, approved: c.reviewStatus === "approved", digest: digest(JSON.stringify(source)) };
}

/** 웹 제작 화면과 같은 잠금 순서에서 현재 세계관과 원본을 승인된 판에 대조한다. */
export async function lockApprovedSource(db: Executor, workId: string, owner: string, expected: string) {
  const current = await currentSource(db, workId, owner);
  return !!current?.approved && current.digest === expected;
}

async function releaseVersions(db: Executor, workId: string, pending: boolean) {
  const stale = await db
    .update(workVersions)
    .set(pending ? { state: "stale" } : { active: false })
    .where(
      and(eq(workVersions.workId, workId), pending ? eq(workVersions.state, "pending") : eq(workVersions.active, true)),
    )
    .returning({ id: workVersions.id });
  if (!stale.length) return;
  const files = await db
    .delete(versionAssets)
    .where(
      inArray(
        versionAssets.versionId,
        stale.map((r) => r.id),
      ),
    )
    .returning({ url: versionAssets.url });
  await queueStorageDeletion(
    db,
    files.map((f) => f.url),
  );
}

/** 소유자와 원본을 다시 읽고 동결한다. 이전 심사가 늦게 끝나도 이번 제출을 승인할 수 없다. */
export async function submitWork(db: Database, creatorId: string, workId: string, legacy?: { actor: string }) {
  return db.transaction(async (tx) => {
    const current = await currentSource(tx, workId, creatorId);
    if (!current) throw new Error("unavailable");
    const [last] = await tx
      .select({ number: workVersions.number })
      .from(workVersions)
      .where(eq(workVersions.workId, workId))
      .orderBy(desc(workVersions.number))
      .limit(1);
    if (legacy && (last || !current.approved)) throw Error("unavailable");
    await releaseVersions(tx, workId, true);
    const [version] = await tx
      .insert(workVersions)
      .values({
        workId,
        number: (last?.number ?? 0) + 1,
        source: current.source,
        digest: current.digest,
        policy: MOBILE_POLICY,
      })
      .returning({ id: workVersions.id, number: workVersions.number });
    const urls = new Set([current.source.coverImage, ...current.source.images.map((i) => i.url)].filter(Boolean));
    if (urls.size) await tx.insert(versionAssets).values([...urls].map((url) => ({ versionId: version.id, url })));
    if (legacy)
      await tx.insert(reviewDecisions).values({
        versionId: version.id,
        actor: legacy.actor,
        verdict: "backfill",
        reason: "기존 일반 작품을 앱 검토 대기에 추가",
        applied: false,
      });
    return version;
  });
}

type Verdict = "approved" | "limited" | "rejected";

/** 운영자/검사기용. 웹 승인 결과를 덮어쓰지 않으며, 그림은 관리자가 고른 art만 이 판에 붙인다. */
export async function reviewWork(db: Database, versionId: string, verdict: Verdict, reason = "review", actor?: string, art: ReviewedArt = []) {
  return db.transaction(async (tx) => {
    const [ref] = await tx
      .select({ workId: workVersions.workId })
      .from(workVersions)
      .where(eq(workVersions.id, versionId));
    if (!ref) return false;
    const current = await currentSource(tx, ref.workId);
    const [version] = await tx.select().from(workVersions).where(eq(workVersions.id, versionId)).for("update");
    if (!version) return false;
    const restrictLive = verdict === "limited" && version.active;
    const applied =
      restrictLive ||
      (!!current &&
        current.approved &&
        version.state === "pending" &&
        version.policy === MOBILE_POLICY &&
        version.digest === current.digest);
    await tx.insert(reviewDecisions).values({ versionId, actor, reason, verdict, applied });
    if (!applied) return false;
    await releaseVersions(tx, ref.workId, false);
    if (restrictLive) await releaseVersions(tx, ref.workId, true);
    await tx
      .update(workVersions)
      .set({ state: verdict, active: verdict === "approved" })
      .where(eq(workVersions.id, versionId));
    if (verdict === "approved" && art.length)
      await tx
        .insert(appSettings)
        .values({ key: artKey(versionId), value: art })
        .onConflictDoUpdate({ target: appSettings.key, set: { value: art } });
    if (verdict === "approved" && version.number === 1 && process.env.MOBILE_CONFIG) {
      const [publicWork] = await tx
        .select({ id: characters.id })
        .from(characters)
        .where(and(eq(characters.id, version.workId), eq(characters.visibility, "public")));
      const [backfill] = await tx
        .select({ id: reviewDecisions.id })
        .from(reviewDecisions)
        .where(and(eq(reviewDecisions.versionId, version.id), eq(reviewDecisions.verdict, "backfill")))
        .limit(1);
      if (publicWork && !backfill) {
        const recipients = await tx
          .select({ id: follows.followerId })
          .from(follows)
          .innerJoin(
            pushFollows,
            and(eq(pushFollows.creatorId, follows.followingId), eq(pushFollows.userId, follows.followerId)),
          )
          .where(eq(follows.followingId, version.source.creatorId));
        for (const { id } of recipients) {
          await tx
            .insert(deliveries)
            .values({
              userId: id,
              kind: "new",
              key: "new:" + version.workId,
              workId: version.workId,
              due: new Date(),
              expires: new Date(Date.now() + 86400000),
            })
            .onConflictDoNothing();
        }
      }
    }
    if (verdict !== "approved") {
      const files = await tx
        .delete(versionAssets)
        .where(eq(versionAssets.versionId, versionId))
        .returning({ url: versionAssets.url });
      await queueStorageDeletion(
        tx,
        files.map((f) => f.url),
      );
    }
    return true;
  });
}

/** 세계관 승인본을 바꾼 트랜잭션에서만 호출한다. 아직 앱에 없는 작품은 별도 이관 때 등록한다. */
export async function resubmitLinkedWorks(tx: Database, worldId: string, creatorId: string) {
  const linked = await tx
    .select({ id: characters.id })
    .from(characters)
    .where(
      and(
        eq(characters.worldId, worldId),
        eq(characters.creatorId, creatorId),
        eq(characters.isAdult, false),
        eq(characters.status, "published"),
        eq(characters.moderation, "ok"),
        inArray(characters.visibility, ["public", "link"]),
        sql`exists (select 1 from ${workVersions} where ${workVersions.workId} = ${characters.id})`,
      ),
    )
    .orderBy(asc(characters.id))
    .for("update");
  for (const work of linked) await submitWork(tx, creatorId, work.id);
}

export function activeAccount(userId: string) {
  return sql`exists (select 1 from ${user} where ${user.id} = ${userId}
    and ${user.deletionRequestedAt} is null and (${user.suspendedUntil} is null or ${user.suspendedUntil} <= now()))`;
}

export function eligibleWork(userId?: string, discovery = false) {
  return and(
    eq(characters.status, "published"),
    eq(characters.isAdult, false),
    eq(characters.moderation, "ok"),
    discovery ? eq(characters.visibility, "public") : inArray(characters.visibility, ["public", "link"]),
    eq(workVersions.active, true),
    eq(workVersions.state, "approved"),
    eq(workVersions.policy, MOBILE_POLICY),
    sql`${workVersions.source}->>'creatorId' = ${characters.creatorId}`,
    userId === undefined ? undefined : and(activeAccount(userId), notBlockedWork(userId)),
    discovery && userId !== undefined
      ? sql`not exists (select 1 from content_blocks cb
      where cb.user_id = ${userId} and cb.kind = 'tag' and (${workVersions.source}->'tags') ? cb.value)`
      : undefined,
  );
}

const workColumns = {
  workId: workVersions.workId,
  versionId: workVersions.id,
  version: workVersions.number,
  title: sql<string>`${workVersions.source}->>'name'`,
  coverId: sql<
    string | null
  >`substring(${workVersions.source}->'images'->0->>'url' from '^/files/mobile-cover/([0-9a-f-]{36})[.]webp$')`,
  description: sql<string>`${workVersions.source}->>'description'`,
  scenes: sql<{ key: string; label: string }[]>`coalesce((select jsonb_agg(jsonb_build_object(
    'key', s->>'id', 'label', s->>'title') order by n)
    from jsonb_array_elements(${workVersions.source}->'scenarios') with ordinality a(s,n)), '[]'::jsonb)`,
};

export function displayWork(w: { title: string; description: string; scenes: { key: string; label: string }[] }) {
  return [w.title, w.description, ...w.scenes.flatMap((s) => [s.key, s.label])].every(
    (t) => typeof t === "string" && plainText(t),
  );
}

export async function listWorks(db: Executor, userId?: string) {
  const rows = await db
    .select(workColumns)
    .from(characters)
    .innerJoin(workVersions, eq(workVersions.workId, characters.id))
    .where(eligibleWork(userId, true))
    .orderBy(desc(workVersions.createdAt), desc(workVersions.id));
  return rows.filter(displayWork);
}

export async function readWork(db: Executor, userId: string | undefined, workId: string) {
  const [work] = await db
    .select(workColumns)
    .from(characters)
    .innerJoin(workVersions, eq(workVersions.workId, characters.id))
    .where(and(eq(characters.id, workId), eligibleWork(userId)));
  return work && displayWork(work) ? work : null;
}
