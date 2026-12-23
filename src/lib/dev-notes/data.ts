import "server-only";
import { and, asc, count, desc, eq, gte, ilike, inArray, isNull, lte, notInArray, or } from "drizzle-orm";
import type { z } from "zod";
import { db } from "@/db";
import { devNoteThreads, devNotes, devRoadmap, feedbackThreads, notifications, user } from "@/db/schema";
import { createMemo, oneAtATime } from "./memo";
import {
  DEV_NOTE_STATS_DAYS,
  devNoteHref,
  requestedCount,
  ROADMAP_STATUSES,
  type devNoteSchema,
  type roadmapSchema,
} from "./shared";

/*
 * 개발자 노트 데이터. 화면에서 부를 때는 먼저 connection()으로 요청 시점을 정한다(테스트에서 직접 부를 수 있게 여기서는 부르지 않는다).
 * 관리자 함수는 서버 액션(lib/actions/admin-dev-notes.ts)이 권한을 확인한 뒤에만 부른다.
 */

export class DevNoteError extends Error {}

const DAY_MS = 86_400_000;
/** 예약 게시는 하지 않는다. 브라우저·서버 시계 차이만 허용한다. */
const CLOCK_SKEW_MS = 5 * 60_000;

const shown = (now: Date) => and(eq(devNotes.published, true), lte(devNotes.publishedAt, now));
const noteColumns = { id: devNotes.id, title: devNotes.title, summary: devNotes.summary, items: devNotes.items, publishedAt: devNotes.publishedAt };

export async function listDevNotes(limit: number, now = new Date()) {
  const rows = await db.select(noteColumns).from(devNotes).where(shown(now)).orderBy(desc(devNotes.publishedAt), desc(devNotes.id)).limit(limit + 1);
  return { items: rows.slice(0, limit), hasMore: rows.length > limit };
}
export type PublicDevNote = Awaited<ReturnType<typeof listDevNotes>>["items"][number];

export async function latestDevNote(now = new Date()) {
  const [row] = await db.select(noteColumns).from(devNotes).where(shown(now)).orderBy(desc(devNotes.publishedAt)).limit(1);
  return row ?? null;
}

/**
 * 사이드바 NEW·홈 띠가 쓰는 최근 노트. 모든 페이지(크롤러 포함)가 읽으므로 요청마다 DB에 가지 않고 인스턴스에서 1분 기억한다.
 * 조회가 실패하면(DB 연결 부족 등) 표시만 숨기고 10초 동안 다시 묻지 않는다. 관리자가 저장하면 그 인스턴스에서는 바로 비운다.
 */
export const latestDevNoteMemo = createMemo<PublicDevNote | null>(oneAtATime(() => latestDevNote()), {
  ttlMs: 60_000,
  failTtlMs: 10_000,
  fallback: null,
  label: "dev-notes latest",
});

/** 알림·링크로 연 노트 하나 (공개된 것만). 목록 첫 페이지에 없는 오래된 노트도 보여 주려고 따로 읽는다. */
export async function getDevNote(id: string, now = new Date()) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const [row] = await db.select(noteColumns).from(devNotes).where(and(eq(devNotes.id, id), shown(now))).limit(1);
  return row ?? null;
}

/** 머리말 숫자: 최근 N일 업데이트 수와 그 안에서 의견을 반영한 변경 수. 공개된 노트만 센다. */
export async function devNoteStats(now = new Date()) {
  const since = new Date(now.getTime() - DEV_NOTE_STATS_DAYS * DAY_MS);
  const rows = await db.select({ items: devNotes.items }).from(devNotes).where(and(shown(now), gte(devNotes.publishedAt, since)));
  return { updates: rows.length, requested: rows.reduce((sum, r) => sum + requestedCount(r.items), 0) };
}

const statusRank = (s: string) => ROADMAP_STATUSES.indexOf(s as (typeof ROADMAP_STATUSES)[number]);

export async function listRoadmap() {
  const rows = await db
    .select({ id: devRoadmap.id, title: devRoadmap.title, description: devRoadmap.description, status: devRoadmap.status, requested: devRoadmap.requested })
    .from(devRoadmap)
    .where(eq(devRoadmap.visible, true))
    .orderBy(asc(devRoadmap.sortOrder), asc(devRoadmap.createdAt));
  // 만드는 중 → 만들 예정 → 검토 중 순서. 같은 상태 안에서는 정렬 순서를 지킨다(sort는 안정 정렬).
  return rows.sort((a, b) => statusRank(a.status) - statusRank(b.status));
}

// ── 관리자 ─────────────────────────────────────────────────────────────

export async function adminDevNotes(page: number) {
  const pageSize = 20;
  const rows = await db
    .select({ ...noteColumns, published: devNotes.published, links: count(devNoteThreads.threadId) })
    .from(devNotes)
    .leftJoin(devNoteThreads, eq(devNoteThreads.noteId, devNotes.id))
    .groupBy(devNotes.id)
    .orderBy(desc(devNotes.publishedAt), desc(devNotes.id))
    .limit(pageSize + 1)
    .offset((page - 1) * pageSize);
  const ids = rows.slice(0, pageSize).map((r) => r.id);
  const links = ids.length
    ? await db.select({ noteId: devNoteThreads.noteId, threadId: devNoteThreads.threadId }).from(devNoteThreads).where(inArray(devNoteThreads.noteId, ids))
    : [];
  const items = rows.slice(0, pageSize).map((r) => ({ ...r, threadIds: links.filter((l) => l.noteId === r.id).map((l) => l.threadId) }));
  return { items, hasNext: rows.length > pageSize };
}

export async function adminRoadmap() {
  return db.select().from(devRoadmap).orderBy(asc(devRoadmap.sortOrder), asc(devRoadmap.createdAt));
}

const linkColumns = { id: feedbackThreads.id, title: feedbackThreads.title, category: feedbackThreads.category, createdAt: feedbackThreads.createdAt, owner: user.name };

/**
 * 노트에 연결할 피드백 후보 (작성자 이름은 관리자 화면에서만 보인다).
 * 최근 limit건에 더해, 이미 노트에 연결된 피드백(include)은 오래됐어도 함께 돌려줘 선택을 풀 수 있게 한다.
 * search가 있으면 제목·작성자 이름으로 전체 피드백에서 찾는다.
 */
export async function feedbackLinkOptions({ limit = 80, search = "", include = [] }: { limit?: number; search?: string; include?: readonly string[] } = {}) {
  const q = search.trim();
  const pattern = `%${q.replace(/[\\%_]/g, "\\$&")}%`;
  const recent = await db
    .select(linkColumns)
    .from(feedbackThreads)
    .innerJoin(user, eq(user.id, feedbackThreads.ownerId))
    .where(q ? or(ilike(feedbackThreads.title, pattern), ilike(user.name, pattern)) : undefined)
    .orderBy(desc(feedbackThreads.createdAt))
    .limit(limit);
  const missing = Array.from(new Set(include)).filter((id) => !recent.some((r) => r.id === id));
  if (!missing.length) return recent;
  const extra = await db.select(linkColumns).from(feedbackThreads).innerJoin(user, eq(user.id, feedbackThreads.ownerId)).where(inArray(feedbackThreads.id, missing));
  return [...extra, ...recent];
}
export type FeedbackLinkRow = Awaited<ReturnType<typeof feedbackLinkOptions>>[number];

type DevNoteData = z.output<typeof devNoteSchema>;

/**
 * 노트를 저장하고 연결한 피드백을 맞춘다. 보이는 노트면 아직 알리지 않은 연결의 작성자에게 한 번 알린다(작성자당 1건).
 * @returns 노트 id와 이번에 알린 사람 수
 */
export async function saveDevNote(data: DevNoteData, now = new Date()) {
  const at = data.publishedAt ? new Date(data.publishedAt) : now;
  if (at.getTime() > now.getTime() + CLOCK_SKEW_MS) throw new DevNoteError("개발자 노트는 예약 게시를 하지 않아요. 게시일을 비우거나 지난 시각으로 적어 주세요.");
  const values = { title: data.title, summary: data.summary, items: data.items, published: data.published, publishedAt: at };
  const wanted = Array.from(new Set(data.threadIds));

  return db.transaction(async (tx) => {
    let id: string;
    if (data.id) {
      const [row] = await tx.update(devNotes).set(values).where(eq(devNotes.id, data.id)).returning({ id: devNotes.id });
      if (!row) throw new DevNoteError("개발자 노트를 찾을 수 없어요");
      id = row.id;
    } else {
      const [row] = await tx.insert(devNotes).values(values).returning({ id: devNotes.id });
      id = row.id;
    }

    const existing = wanted.length
      ? (await tx.select({ id: feedbackThreads.id }).from(feedbackThreads).where(inArray(feedbackThreads.id, wanted))).map((r) => r.id)
      : [];
    await tx
      .delete(devNoteThreads)
      .where(and(eq(devNoteThreads.noteId, id), existing.length ? notInArray(devNoteThreads.threadId, existing) : undefined));
    if (existing.length) await tx.insert(devNoteThreads).values(existing.map((threadId) => ({ noteId: id, threadId }))).onConflictDoNothing();

    let notified = 0;
    if (data.published && at.getTime() <= now.getTime()) {
      const links = await tx
        .select({ ownerId: feedbackThreads.ownerId, notifiedAt: devNoteThreads.notifiedAt })
        .from(devNoteThreads)
        .innerJoin(feedbackThreads, eq(feedbackThreads.id, devNoteThreads.threadId))
        .where(eq(devNoteThreads.noteId, id));
      // 이 노트로 이미 알림을 받은 작성자는 다른 피드백이 새로 연결돼도 다시 알리지 않는다(노트당 작성자 1건).
      const already = new Set(links.filter((l) => l.notifiedAt).map((l) => l.ownerId));
      const owners = Array.from(new Set(links.filter((l) => !l.notifiedAt && !already.has(l.ownerId)).map((l) => l.ownerId)));
      if (owners.length) {
        await tx.insert(notifications).values(
          owners.map((userId) => ({
            userId,
            type: "system",
            title: "보내 주신 의견이 반영됐어요",
            body: `개발자 노트: ${data.title}`.slice(0, 300),
            href: devNoteHref(id),
          })),
        );
        notified = owners.length;
      }
      // 알린 연결과 이미 알린 작성자의 새 연결을 모두 처리한 것으로 표시한다.
      if (links.some((l) => !l.notifiedAt)) {
        await tx.update(devNoteThreads).set({ notifiedAt: now }).where(and(eq(devNoteThreads.noteId, id), isNull(devNoteThreads.notifiedAt)));
      }
    }
    return { id, notified };
  });
}

export async function deleteDevNote(id: string) {
  await db.delete(devNotes).where(eq(devNotes.id, id));
}

type RoadmapData = z.output<typeof roadmapSchema>;

export async function saveRoadmapItem(data: RoadmapData) {
  const { id, ...values } = data;
  if (id) {
    const [row] = await db.update(devRoadmap).set(values).where(eq(devRoadmap.id, id)).returning({ id: devRoadmap.id });
    if (!row) throw new DevNoteError("항목을 찾을 수 없어요");
    return row;
  }
  const [row] = await db.insert(devRoadmap).values(values).returning({ id: devRoadmap.id });
  return row;
}

export async function deleteRoadmapItem(id: string) {
  await db.delete(devRoadmap).where(eq(devRoadmap.id, id));
}

/** 피드백 작성자 화면의 '반영됨' 표시: 공개된 노트에 연결된 피드백 id 목록 */
export async function shippedThreadIds(threadIds: readonly string[], now = new Date()) {
  if (!threadIds.length) return new Map<string, string>();
  const rows = await db
    .select({ threadId: devNoteThreads.threadId, noteId: devNotes.id })
    .from(devNoteThreads)
    .innerJoin(devNotes, eq(devNotes.id, devNoteThreads.noteId))
    .where(and(inArray(devNoteThreads.threadId, [...threadIds]), shown(now)))
    .orderBy(asc(devNotes.publishedAt));
  return new Map(rows.map((r) => [r.threadId, r.noteId]));
}
