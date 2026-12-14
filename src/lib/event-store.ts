import "server-only";
import { desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { adminActions, siteEventRevisions, siteEvents, user } from "@/db/schema";
import { rewardClaimCount } from "@/lib/event-rewards";
import { eventFromJson, eventToJson, EventShapeError, lockedRewardChanges } from "@/lib/event-schema";
import { EVENTS, EVENT_RULES, validateEvents, type SiteEvent } from "@/lib/events";
import { lockEvents, storedEvents, storedEvent } from "@/lib/event-catalog";
import { storage, storageKeyOf } from "@/lib/storage";

export { storedEvents, storedEvent, liveEvents } from "@/lib/event-catalog";

function isEventUpload(src: string) {
  const key = storageKeyOf(src);
  return !!key && /^u\/[\w-]+\/[\w-]+\.(?:png|jpg|webp|gif)$/.test(key);
}

/** 네트워크와 이미지 판독은 지급 잠금을 잡기 전에 끝낸다. */
async function checkImage(image: SiteEvent["image"]) {
  const bundled = EVENTS.find((e) => e.image.src === image.src);
  if (bundled) {
    return bundled.image.width === image.width && bundled.image.height === image.height ? null : "그림 크기가 원본과 달라요";
  }
  const key = storageKeyOf(image.src);
  if (!key || !isEventUpload(image.src)) return "관리 화면에서 올린 그림을 사용해 주세요";
  try {
    const file = await storage().get(key);
    if (!file) return "올린 그림을 찾지 못했어요";
    if (file.bytes.length > EVENT_RULES.imageMaxBytes) return "그림을 300KB 이하로 줄여 주세요";
    const { default: sharp } = await import("sharp");
    const meta = await sharp(file.bytes).metadata();
    if (meta.width !== image.width || meta.height !== image.height) return "그림 크기가 원본과 달라요";
  } catch {
    return "그림을 확인하지 못했어요. 다시 시도해 주세요";
  }
  return null;
}

export type SaveEventResult = { ok: true; slug: string } | { ok: false; errors: string[] };

/**
 * 이벤트를 저장한다. create면 없는 주소여야 하고, 아니면 있는 주소여야 한다.
 * 저장한 판을 site_event_revisions에 남기고 관리자 기록(admin_actions)에 한 줄 쓴다.
 */
export async function saveEvent(input: unknown, editorId: string, opts: { create: boolean; note?: string }): Promise<SaveEventResult> {
  let next: SiteEvent;
  try {
    next = eventFromJson(input);
  } catch (err) {
    if (err instanceof EventShapeError) return { ok: false, errors: [err.message] };
    throw err;
  }
  const imageError = await checkImage(next.image);
  if (imageError) return { ok: false, errors: [imageError] };

  return db.transaction(async (tx): Promise<SaveEventResult> => {
    await lockEvents(tx, "edit");
    const all = await storedEvents(tx);
    const current = all.find((s) => s.event.slug === next.slug);
    if (opts.create && current) return { ok: false, errors: ["이미 사용하는 이벤트 주소예요"] };
    if (!opts.create && !current) return { ok: false, errors: ["고칠 이벤트를 찾지 못했어요"] };
    next.unpublished = current?.event.unpublished;
    const others = all.filter((s) => s.event.slug !== next.slug).map((s) => s.event);
    const errors = validateEvents([...others, next], isEventUpload);
    if (current?.event.reward) {
      const claimed = await rewardClaimCount(current.event.reward, tx);
      errors.push(...lockedRewardChanges(current.event, next, claimed));
    }
    if (errors.length) return { ok: false, errors: [...new Set(errors)] };

    const data = eventToJson(next);
    // 잠금을 기다린 트랜잭션의 시작 시각은 직전 판보다 빠를 수 있다.
    const [last] = await tx.select({ at: siteEventRevisions.createdAt }).from(siteEventRevisions)
      .where(eq(siteEventRevisions.slug, next.slug)).orderBy(desc(siteEventRevisions.createdAt)).limit(1);
    const updatedAt = new Date(Math.max(Date.now(), (last?.at.getTime() ?? 0) + 1));
    const change = { data, updatedBy: editorId, updatedAt };
    const insert = tx.insert(siteEvents).values({ slug: next.slug, ...change });
    if (opts.create) {
      const created = await insert.onConflictDoNothing().returning({ slug: siteEvents.slug });
      if (!created.length) return { ok: false, errors: ["이미 사용하는 이벤트 주소예요"] };
    } else {
      await insert.onConflictDoUpdate({ target: siteEvents.slug, set: change });
      if (!last && current) {
        await tx.insert(siteEventRevisions).values({
          slug: next.slug, data: eventToJson(current.event), note: "첫 수정 전 원본", createdAt: new Date(updatedAt.getTime() - 1),
        });
      }
    }
    await tx.insert(siteEventRevisions).values({ slug: next.slug, data, editorId, note: opts.note ?? "", createdAt: updatedAt });
    await tx.insert(adminActions).values({
      adminId: editorId,
      targetType: "event",
      targetId: next.slug,
      action: opts.create ? "이벤트 만들기" : "이벤트 수정",
      note: opts.note ?? "",
    });
    return { ok: true, slug: next.slug };
  });
}

/** 바로 내리기와 다시 올리기. 코드에만 있던 이벤트면 지금 내용으로 행을 만든다 */
export async function setEventHidden(slug: string, hidden: boolean, editorId: string) {
  return db.transaction(async (tx) => {
    await lockEvents(tx, "edit");
    const current = await storedEvent(slug, tx);
    if (!current || current.event.unpublished) return false;
    await tx
      .insert(siteEvents)
      .values({ slug, data: eventToJson(current.event), hidden, updatedBy: editorId, updatedAt: new Date() })
      .onConflictDoUpdate({ target: siteEvents.slug, set: { hidden, updatedBy: editorId, updatedAt: new Date() } });
    await tx.insert(adminActions).values({ adminId: editorId, targetType: "event", targetId: slug, action: hidden ? "이벤트 내리기" : "이벤트 다시 올리기" });
    return true;
  });
}

export async function eventRevisions(slug: string, limit = 20) {
  return db
    .select({ id: siteEventRevisions.id, note: siteEventRevisions.note, createdAt: siteEventRevisions.createdAt, editor: user.name })
    .from(siteEventRevisions)
    .leftJoin(user, eq(user.id, siteEventRevisions.editorId))
    .where(eq(siteEventRevisions.slug, slug))
    .orderBy(desc(siteEventRevisions.createdAt))
    .limit(limit);
}

/** 예전 판으로 되돌린다. 지금 규칙과 잠금을 다시 통과해야 한다 */
export async function restoreEventRevision(slug: string, revisionId: string, editorId: string): Promise<SaveEventResult> {
  const [rev] = await db.select().from(siteEventRevisions).where(eq(siteEventRevisions.id, revisionId));
  if (!rev || rev.slug !== slug || (rev.data as { slug?: unknown } | null)?.slug !== slug) return { ok: false, errors: ["되돌릴 판을 찾지 못했어요"] };
  return saveEvent(rev.data, editorId, { create: false, note: `${new Date(rev.createdAt.getTime() + 9 * 3_600_000).toISOString().slice(0, 16).replace("T", " ")} 판으로 되돌림` });
}
