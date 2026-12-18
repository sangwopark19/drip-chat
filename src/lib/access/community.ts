import "server-only";
import { and, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { z } from "zod";
import type { Database } from "@/db";
import { REPORT_REASONS } from "@/lib/moderation-options";
import { reports, characters, comments, deliveries, follows, pushFollows, user, workVersions } from "@/db/schema";
import { mobileGate } from "@/lib/mobile/auth/consent";
import type { Principal } from "@/lib/mobile/auth/session";
import { classify } from "@/lib/mobile/safety";
import type { Executor } from "@/lib/points";
import { rateLimit } from "@/lib/rate-limit";
import { notBlockedUser, setBlock } from "./blocks";
import { response } from "./start";
import { digest, eligibleWork, readWork } from "./works";

const post = z.strictObject({
  version: z.int().positive(),
  content: z.string().trim().min(1).max(500),
  parentId: z.uuid().optional(),
});
const report = z.strictObject({
  version: z.int().positive(),
  kind: z.enum(["character", "creator", "comment", "commenter", "block"]),
  commentId: z.uuid().optional(),
  content: z.string().max(500).optional(),
  reason: z.enum(REPORT_REASONS.map((r) => r.value)).optional(),
  detail: z.string().trim().max(500).optional(),
});
const unavailable = () => response(404, "unavailable");
const invalid = () => response(400, "invalid_input");
const stale = () => response(409, "stale");

// 같은 계정의 같은 요청만 같은 원문 ID에 대응한다. 다른 계정이나 기존 웹 댓글의 UUID를 직접 지정할 수 없다.
function commentId(uid: string, key: string) {
  const h = digest(JSON.stringify(["mobile-comment", uid, key.toLowerCase()]));
  return [h.slice(0, 8), h.slice(8, 12), "8" + h.slice(13, 16), "a" + h.slice(17, 20), h.slice(20, 32)].join("-");
}

function readableComments(workId: string, creatorId: string, uid: string) {
  return and(
    eq(comments.characterId, workId),
    eq(comments.donationAmount, 0),
    notBlockedUser(uid, comments.userId),
    notBlockedUser(creatorId, comments.userId),
    isNull(user.deletionRequestedAt),
    or(isNull(user.suspendedUntil), sql`${user.suspendedUntil} <= now()`),
  );
}

async function list(tx: Executor, workId: string, creatorId: string, uid: string) {
  const rows = await tx
    .select({
      id: comments.id,
      content: comments.content,
      parentId: comments.parentId,
      createdAt: comments.createdAt,
      mine: sql<boolean>`${comments.userId} = ${uid}`,
      creator: sql<boolean>`${comments.userId} = ${creatorId}`,
    })
    .from(comments)
    .innerJoin(user, eq(user.id, comments.userId))
    .where(readableComments(workId, creatorId, uid))
    .orderBy(desc(comments.pinned), desc(comments.createdAt), desc(comments.id));
  const allowed = rows.filter((row) => row.content.length <= 500 && classify(row.content) === "allow");
  const roots = allowed.filter((r) => !r.parentId).slice(0, 50);
  const replies = new Map<string, typeof rows>();
  for (const row of allowed) {
    if (!row.parentId) continue;
    const thread = replies.get(row.parentId) ?? [];
    if (thread.length < 20) thread.push(row);
    replies.set(row.parentId, thread);
  }
  // 숨긴 원문 아래의 답글만 남아 맥락이나 대상 ID가 노출되지 않게 한다.
  return roots.flatMap((root) => [root, ...(replies.get(root.id) ?? []).reverse()]);
}

export async function handleCommunity(
  request: Request,
  path: string,
  db: Database,
  principal: Pick<Principal, "scope" | "userId">,
): Promise<Response | null> {
  const route = /^\/works\/([^/]+)\/(comments|follow|reports)$/.exec(path);
  if (!route) return null;
  const uid = principal.userId;
  if (!uid || principal.scope !== "member") return response(401, "expired");
  const workId = route[1].toLowerCase();
  if (!z.uuid().safeParse(workId).success) return unavailable();
  const safety = route[2] === "reports";
  const follow = route[2] === "follow";
  const method = request.method;
  if (!(follow ? ["PUT", "DELETE"] : ["GET", "POST"]).includes(method)) return invalid();
  if (safety && method !== "POST") return invalid();
  const body = method === "PUT" || method === "POST" ? await request.json().catch(() => null) : {};
  const submitted = !safety && method === "POST" ? post.safeParse(body) : null;
  const version = method === "PUT" ? z.strictObject({ version: z.int().positive().optional() }).safeParse(body) : null;
  const key = z.uuid().safeParse(request.headers.get("idempotency-key"));
  if ((submitted && (!submitted.success || !key.success)) || (version && !version.success)) return invalid();

  return db.transaction(async (tx) => {
    if (method !== "GET") await tx.select({ id: user.id }).from(user).where(eq(user.id, uid)).for("update");
    const lookup = tx
      .select({ creator: characters.creatorId, visibility: characters.visibility, version: workVersions.number })
      .from(characters)
      .innerJoin(workVersions, eq(workVersions.workId, characters.id))
      .innerJoin(user, eq(user.id, characters.creatorId))
      .where(
        and(
          eq(characters.id, workId),
          eligibleWork(uid),
          isNull(user.deletionRequestedAt),
          or(isNull(user.suspendedUntil), sql`${user.suspendedUntil} <= now()`),
        ),
      );
    const [work] = await (method === "GET" ? lookup : lookup.for("update", { of: characters }));
    if (!work || !(await readWork(tx, uid, workId))) return unavailable();
    if (safety) {
      const item = report.safeParse(body).data;
      if (
        !item ||
        !key.success ||
        (item.kind !== "block" && (!item.reason || (item.reason === "other" && !item.detail)))
      )
        return invalid();
      if (item.version !== work.version) return stale();
      let owner = work.creator;
      const isComment = ["comment", "commenter", "block"].includes(item.kind);
      if (isComment) {
        if (!item.commentId || !item.content) return invalid();
        const [comment] = await tx
          .select()
          .from(comments)
          .where(and(eq(comments.characterId, workId), eq(comments.id, item.commentId)))
          .for("share");
        if (!comment || !(await list(tx, workId, work.creator, uid)).some((row) => row.id === comment.id))
          return unavailable();
        if (comment.content !== item.content) return stale();
        owner = comment.userId;
      } else if (item.commentId || item.content) return invalid();
      if (owner === uid) return unavailable();
      if (item.kind === "block") {
        await setBlock(tx, uid, "user", owner, true);
        return response(200, { blocked: true });
      }
      if (!(await rateLimit("report:" + uid, 20, 3600, 1, tx))) return response(429, "rate_limited");
      const targetType = item.kind === "character" || item.kind === "comment" ? item.kind : "user";
      const targetId = targetType === "user" ? owner : targetType === "character" ? workId : item.commentId!;
      const [created] = await tx
        .insert(reports)
        .values({
          reporterId: uid,
          targetType,
          targetId,
          reason: item.reason!,
          detail: item.detail ?? "",
        })
        .onConflictDoNothing()
        .returning({ id: reports.id });
      return response(200, { duplicated: !created });
    }
    const relation = and(eq(follows.followerId, uid), eq(follows.followingId, work.creator));
    const canFollow = uid !== work.creator && work.visibility === "public";
    if (follow) {
      if (!canFollow) return unavailable();
      if (version?.data?.version !== undefined && version.data.version !== work.version) return stale();
      if (method === "PUT") {
        await tx.insert(follows).values({ followerId: uid, followingId: work.creator }).onConflictDoNothing();
      } else {
        await tx.delete(follows).where(relation);
        await tx.delete(pushFollows).where(and(eq(pushFollows.userId, uid), eq(pushFollows.creatorId, work.creator)));
        const works = tx.select({ id: characters.id }).from(characters).where(eq(characters.creatorId, work.creator));
        await tx
          .update(deliveries)
          .set({ state: "cancelled" })
          .where(
            and(
              eq(deliveries.userId, uid),
              eq(deliveries.kind, "new"),
              eq(deliveries.state, "ready"),
              inArray(deliveries.workId, works),
            ),
          );
      }
      return response(200, { following: method === "PUT" });
    }
    const gate = await mobileGate(tx, uid);
    if (method === "GET") {
      const items = await list(tx, workId, work.creator, uid);
      const following = canFollow && !!(await tx.$count(follows, relation));
      const latest = await readWork(tx, uid, workId);
      if (latest?.version !== work.version) return unavailable();
      return response(200, {
        items,
        version: work.version,
        following,
        canFollow,
        canReport: uid !== work.creator,
        canComment: !gate,
      });
    }
    if (gate) return response(403, gate);
    if (!submitted?.success || !key.success) return invalid();
    const { content, parentId } = submitted.data;
    if (submitted.data.version !== work.version) return stale();
    if (classify(content) !== "allow") return response(422, "unsafe_content");
    if (parentId) {
      const [parent] = await tx
        .select({ content: comments.content })
        .from(comments)
        .innerJoin(user, eq(user.id, comments.userId))
        .where(and(eq(comments.id, parentId), isNull(comments.parentId), readableComments(workId, work.creator, uid)))
        .for("share", { of: comments });
      if (!parent || parent.content.length > 500 || classify(parent.content) !== "allow") return unavailable();
    }
    const id = commentId(uid, key.data);
    const [previous] = await tx.select().from(comments).where(eq(comments.id, id));
    if (previous) {
      if (
        previous.userId !== uid ||
        previous.characterId !== workId ||
        previous.content !== content ||
        previous.parentId !== (parentId?.toLowerCase() ?? null)
      )
        return response(409, "key_conflict");
      return response(200, { id, duplicate: true });
    }
    if (!(await rateLimit("comment:" + uid, 10, 60, 1, tx))) return response(429, "rate_limited");
    // 웹에서 원문을 삭제한 직후 지연된 재전송으로 복원되지 않도록 7일간 요청 키만 보존한다.
    if (!(await rateLimit("mobile:comment:" + id, 1, 7 * 86400, 1, tx))) return stale();
    await tx.insert(comments).values({ id, characterId: workId, userId: uid, content, parentId });
    await tx
      .update(characters)
      .set({ commentCount: sql`${characters.commentCount}+1` })
      .where(eq(characters.id, workId));
    return response(200, { id, duplicate: false });
  });
}
