import "server-only";
import { and, asc, desc, eq, ilike, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { feedbackAttachments as files, feedbackMessages as messages, feedbackThreads as threads, notifications, user } from "@/db/schema";
import { kstDay } from "@/lib/points";
import { rateLimit } from "@/lib/rate-limit";
import { FEEDBACK_DAILY_KB, feedbackQuotaKey } from "@/lib/upload-limits";
import type { CurrentUser } from "@/lib/session";
import { FeedbackError, feedbackId, type FeedbackInput } from "./input";
import type { FeedbackStatus } from "./options";

type Viewer = Pick<CurrentUser, "id" | "role">;
export type FeedbackView = "mine" | "inbox";
const notFound = () => new FeedbackError("피드백을 찾을 수 없어요.", 404);

function visibleThreads(me: Viewer, view: FeedbackView) {
  if (view === "mine") return eq(threads.ownerId, me.id);
  if (me.role !== "admin") throw new FeedbackError("운영팀만 이용할 수 있어요.", 403);
  return undefined;
}

export async function listFeedback(me: Viewer, view: FeedbackView, page: number, status?: FeedbackStatus, search = "") {
  const pageSize = 20;
  const pattern = `%${search.replace(/[\\%_]/g, "\\$&")}%`;
  const order = view === "inbox" && status === "waiting" ? asc : desc;
  const rows = await db.select({
    id: threads.id, title: threads.title, category: threads.category, status: threads.status,
    updatedAt: threads.updatedAt, owner: user.name,
  }).from(threads).innerJoin(user, eq(user.id, threads.ownerId))
    .where(and(visibleThreads(me, view), status && eq(threads.status, status),
      search ? or(ilike(threads.title, pattern), ilike(user.name, pattern)) : undefined))
    .orderBy(order(threads.updatedAt), order(threads.id)).limit(pageSize + 1).offset((page - 1) * pageSize);
  return { items: rows.slice(0, pageSize), hasNext: rows.length > pageSize };
}

export type FeedbackRow = Awaited<ReturnType<typeof listFeedback>>["items"][number];

export async function getFeedbackThread(me: Viewer, view: FeedbackView, id: string) {
  if (!feedbackId.safeParse(id).success) return null;
  const rows = await db.select({
    thread: { id: threads.id, title: threads.title, category: threads.category, status: threads.status, createdAt: threads.createdAt },
    owner: user.name,
    message: { id: messages.id, staff: messages.staff, body: messages.body, createdAt: messages.createdAt },
    file: { id: files.id, name: files.name, contentType: files.contentType, size: files.size },
  }).from(threads)
    .innerJoin(user, eq(user.id, threads.ownerId))
    .innerJoin(messages, eq(messages.threadId, threads.id))
    .leftJoin(files, eq(files.messageId, messages.id))
    .where(and(eq(threads.id, id), visibleThreads(me, view)))
    .orderBy(asc(messages.id), asc(files.position));
  if (!rows.length) return null;
  type Row = (typeof rows)[number];
  const grouped = new Map<number, Row["message"] & { attachments: NonNullable<Row["file"]>[] }>();
  for (const { message, file } of rows) {
    const entry = grouped.get(message.id) ?? { ...message, attachments: [] };
    if (file) entry.attachments.push(file);
    grouped.set(message.id, entry);
  }
  return { ...rows[0].thread, owner: rows[0].owner, messages: Array.from(grouped.values()) };
}

export async function getFeedbackFile(me: Viewer, id: string) {
  if (!feedbackId.safeParse(id).success) return null;
  const [file] = await db.select({ name: files.name, contentType: files.contentType, bytes: files.bytes })
    .from(files).innerJoin(messages, eq(messages.id, files.messageId)).innerJoin(threads, eq(threads.id, messages.threadId))
    .where(and(eq(files.id, id), visibleThreads(me, me.role === "admin" ? "inbox" : "mine")));
  return file ?? null;
}

export async function saveFeedback(me: Viewer, input: FeedbackInput) {
  const { mode, threadId, requestId, attachments } = input;
  const staff = mode === "answer";
  const scope = visibleThreads(me, staff ? "inbox" : "mine");
  await db.transaction(async (tx) => {
    if (mode === "new") {
      await tx.insert(threads).values({ id: threadId, ownerId: me.id, category: input.category, title: input.title })
        .onConflictDoNothing({ target: threads.id });
    }
    // 같은 대화의 답장·추가 의견을 직렬화해 마지막 발신자와 목록의 상태가 항상 일치하게 한다.
    const [thread] = await tx.select({ ownerId: threads.ownerId }).from(threads)
      .where(and(eq(threads.id, threadId), scope)).for("update");
    if (!thread) throw notFound();
    const [message] = await tx.insert(messages).values({
      threadId, requestId, authorId: me.id, staff, body: input.body, createdAt: sql`clock_timestamp()`,
    }).onConflictDoNothing({ target: [messages.threadId, messages.requestId] }).returning({ id: messages.id });
    if (!message) {
      const [previous] = await tx.select({ id: messages.id }).from(messages).where(and(
        eq(messages.threadId, threadId), eq(messages.requestId, requestId), eq(messages.authorId, me.id), eq(messages.staff, staff),
      ));
      if (!previous) throw new FeedbackError("작성 요청이 겹쳤어요. 화면을 새로 열어 주세요.", 409);
      return;
    }
    if (attachments.length) {
      const kb = Math.ceil(attachments.reduce((sum, file) => sum + file.size, 0) / 1024);
      // 피드백 첨부는 이미지 업로드 한도와 따로 센다 (제작자의 에셋 업로드 몫을 먹지 않게).
      if (!(await rateLimit(feedbackQuotaKey(me.id, kstDay()), FEEDBACK_DAILY_KB, 90_000, kb, tx))) {
        throw new FeedbackError("오늘 보낼 수 있는 첨부 용량을 다 썼어요. 밤 12시에 다시 채워져요.", 429);
      }
      await tx.insert(files).values(attachments.map((file, position) => ({ ...file, messageId: message.id, position })));
    }
    await tx.update(threads).set({ status: staff ? "answered" : "waiting", updatedAt: sql`clock_timestamp()` }).where(eq(threads.id, threadId));
    if (staff) {
      await tx.insert(notifications).values({
        userId: thread.ownerId, type: "system", title: "피드백에 답변이 도착했어요",
        body: "아른 운영팀의 답변을 확인해 주세요.", href: `/feedback/${threadId}`,
      });
    }
  });
  return threadId;
}
