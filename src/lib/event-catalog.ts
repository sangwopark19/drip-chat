import "server-only";
import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { siteEvents, user } from "@/db/schema";
import { eventFromJson } from "@/lib/event-schema";
import { EVENTS, type SiteEvent } from "@/lib/events";
import type { Executor } from "@/lib/points";

// 지급끼리는 혜택별 잠금을 쓰되, 설정 변경과는 겹치지 않게 읽기 전에 잠근다.
// 서로 다른 주소로 같은 혜택 ID나 공모전 태그를 동시에 저장하는 경우도 막는다.
export async function lockEvents(tx: Executor, mode: "claim" | "edit") {
  const key = sql`hashtext('areun.site-events')`;
  await tx.execute(mode === "claim" ? sql`select pg_advisory_xact_lock_shared(${key})` : sql`select pg_advisory_xact_lock(${key})`);
}

export type StoredEvent = { event: SiteEvent; hidden: boolean; source: "code" | "admin"; updatedAt: Date | null; updatedBy: string | null };

export async function storedEvents(tx: Executor = db): Promise<StoredEvent[]> {
  const rows = await tx
    .select({ slug: siteEvents.slug, data: siteEvents.data, hidden: siteEvents.hidden, updatedAt: siteEvents.updatedAt, updatedBy: user.name })
    .from(siteEvents)
    .leftJoin(user, eq(user.id, siteEvents.updatedBy));
  const merged = new Map<string, StoredEvent>(EVENTS.map((event) => [
    event.slug, { event, hidden: false, source: "code", updatedAt: null, updatedBy: null },
  ]));
  for (const r of rows) {
    const original = merged.get(r.slug);
    try {
      const event = eventFromJson(r.data);
      if (event.slug !== r.slug) throw new Error("이벤트 주소가 일치하지 않습니다");
      // 결제 기능 준비 여부는 배포 코드가 정한다. 이전 판이나 편집 요청으로 해제할 수 없다.
      if (original) event.unpublished = original.event.unpublished;
      merged.set(r.slug, { event, hidden: r.hidden, source: "admin", updatedAt: r.updatedAt, updatedBy: r.updatedBy });
    } catch (err) {
      if (original) original.hidden = r.hidden;
      console.error("[events:stored]", r.slug, err);
    }
  }
  return [...merged.values()];
}

/** 이용자에게 보이는 이벤트 (내린 것 빼고) */
export async function liveEvents(tx: Executor = db): Promise<SiteEvent[]> {
  return (await storedEvents(tx)).filter((s) => !s.hidden && !s.event.unpublished).map((s) => s.event);
}

export async function storedEvent(slug: string, tx: Executor = db) {
  return (await storedEvents(tx)).find((s) => s.event.slug === slug) ?? null;
}
