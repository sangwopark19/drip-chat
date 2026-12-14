import "server-only";
import { desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { adminActions, siteEventRevisions, siteEvents, user } from "@/db/schema";
import { rewardClaimCount } from "@/lib/event-rewards";
import { eventFromJson, eventToJson, EventShapeError, lockedRewardChanges } from "@/lib/event-schema";
import { EVENTS, validateEvent, validateEvents, type SiteEvent } from "@/lib/events";

/*
 * 이벤트 내용의 정본. 관리자가 고친 이벤트는 site_events 행에, 아직 고치지 않은 이벤트는 코드의 EVENTS에 있다.
 * 같은 주소면 DB 행이 이긴다. 행의 data가 읽히지 않으면(코드가 바뀌어 모양이 어긋남) 그 행은 건너뛰고 코드 값을 쓴다.
 * 저장은 모양 검사(event-schema) → 등록 규칙(validateEvent, 기획 44) → 전체 겹침 검사 → 받은 분이 있는 혜택 잠금 순으로 막는다.
 */

export type StoredEvent = { event: SiteEvent; hidden: boolean; source: "code" | "admin"; updatedAt: Date | null; updatedBy: string | null };

export async function storedEvents(): Promise<StoredEvent[]> {
  const rows = await db
    .select({ slug: siteEvents.slug, data: siteEvents.data, hidden: siteEvents.hidden, updatedAt: siteEvents.updatedAt, updatedBy: user.name })
    .from(siteEvents)
    .leftJoin(user, eq(user.id, siteEvents.updatedBy));
  const fromDb = new Map<string, StoredEvent>();
  for (const r of rows) {
    try {
      fromDb.set(r.slug, { event: eventFromJson(r.data), hidden: r.hidden, source: "admin", updatedAt: r.updatedAt, updatedBy: r.updatedBy });
    } catch (err) {
      console.error("[events:stored]", r.slug, err);
    }
  }
  const merged: StoredEvent[] = EVENTS.map((e) => fromDb.get(e.slug) ?? { event: e, hidden: false, source: "code", updatedAt: null, updatedBy: null });
  for (const [slug, s] of fromDb) if (!EVENTS.some((e) => e.slug === slug)) merged.push(s);
  return merged;
}

/** 이용자에게 보이는 이벤트 (내린 것 빼고) */
export async function liveEvents(): Promise<SiteEvent[]> {
  return (await storedEvents()).filter((s) => !s.hidden).map((s) => s.event);
}

export async function storedEvent(slug: string) {
  return (await storedEvents()).find((s) => s.event.slug === slug) ?? null;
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
  const all = await storedEvents();
  const current = all.find((s) => s.event.slug === next.slug);
  if (opts.create && current) return { ok: false, errors: [`'${next.slug}' 주소는 이미 있어요`] };
  if (!opts.create && !current) return { ok: false, errors: ["고칠 이벤트를 찾지 못했어요"] };

  const errors = validateEvent(next);
  const others = all.filter((s) => s.event.slug !== next.slug).map((s) => s.event);
  errors.push(...validateEvents([...others, next]).filter((e) => !e.startsWith(`${next.slug}:`)));
  if (current?.event.reward) {
    const claimed = await rewardClaimCount(current.event.reward);
    errors.push(...lockedRewardChanges(current.event, next, claimed));
  }
  if (errors.length) return { ok: false, errors: [...new Set(errors)] };

  const data = eventToJson(next);
  await db.transaction(async (tx) => {
    await tx
      .insert(siteEvents)
      .values({ slug: next.slug, data, updatedBy: editorId, updatedAt: new Date() })
      .onConflictDoUpdate({ target: siteEvents.slug, set: { data, updatedBy: editorId, updatedAt: new Date() } });
    await tx.insert(siteEventRevisions).values({ slug: next.slug, data, editorId, note: opts.note ?? "" });
    await tx.insert(adminActions).values({
      adminId: editorId,
      targetType: "event",
      targetId: next.slug,
      action: opts.create ? "이벤트 만들기" : "이벤트 수정",
      note: opts.note ?? "",
    });
  });
  return { ok: true, slug: next.slug };
}

/** 바로 내리기와 다시 올리기. 코드에만 있던 이벤트면 지금 내용으로 행을 만든다 */
export async function setEventHidden(slug: string, hidden: boolean, editorId: string) {
  const current = await storedEvent(slug);
  if (!current) return false;
  await db.transaction(async (tx) => {
    await tx
      .insert(siteEvents)
      .values({ slug, data: eventToJson(current.event), hidden, updatedBy: editorId, updatedAt: new Date() })
      .onConflictDoUpdate({ target: siteEvents.slug, set: { hidden, updatedBy: editorId, updatedAt: new Date() } });
    await tx.insert(adminActions).values({ adminId: editorId, targetType: "event", targetId: slug, action: hidden ? "이벤트 내리기" : "이벤트 다시 올리기" });
  });
  return true;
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
  if (!rev || rev.slug !== slug) return { ok: false, errors: ["되돌릴 판을 찾지 못했어요"] };
  return saveEvent(rev.data, editorId, { create: false, note: `${rev.createdAt.toISOString().slice(0, 16)} 판으로 되돌림` });
}
