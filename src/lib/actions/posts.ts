"use server";

import { and, desc, eq, sql } from "drizzle-orm";
import { refresh } from "next/cache";
import { after } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import { follows, postCommentLikes, postComments, postLikes, posts, userBlocks } from "@/db/schema";
import { POST_COMMENT_MAX, POST_CONTENT_MAX, POST_IMAGES_MAX, POST_NOTIFY_MAX } from "@/components/posts/limits";
import { isBlockedBetween, isSuspended } from "@/lib/moderation";
import { notify } from "@/lib/notifications";
import { listPostComments, type PostCommentSort, type PostCommentView } from "@/lib/queries/creator";
import { rateLimit } from "@/lib/rate-limit";
import { canPublishAdult, canSeeAdult, getCurrentUser, type CurrentUser } from "@/lib/session";
import { fail, ok, type ActionResult } from "./result";
import { checkImageUrls } from "@/lib/media-ownership";
import { droppedUrls, queueStorageDeletion } from "@/lib/storage-cleanup";

const uuid = z.string().uuid();

const imageUrl = z
  .string()
  .max(2048)
  .refine((url) => url.startsWith("/files/") || url.startsWith("https://"), "허용되지 않는 이미지 주소입니다");

const postSchema = z
  .object({
    content: z.string().trim().max(POST_CONTENT_MAX, `게시글은 ${POST_CONTENT_MAX.toLocaleString()}자까지 쓸 수 있어요`),
    images: z.array(imageUrl).max(POST_IMAGES_MAX, `이미지는 ${POST_IMAGES_MAX}장까지 올릴 수 있어요`),
    isAdult: z.boolean(),
  })
  .refine((v) => v.content.length > 0 || v.images.length > 0, "내용이나 이미지를 넣어 주세요");

const excerpt = (text: string, max = 60) => (text.length > max ? `${text.slice(0, max)}…` : text);

type Visible = { post: typeof posts.$inferSelect; error: null } | { post: null; error: string };

/** 이 게시글을 viewer가 보고 반응할 수 있는지 */
async function visiblePost(postId: string, viewer: CurrentUser): Promise<Visible> {
  const [post] = await db.select().from(posts).where(eq(posts.id, postId));
  if (!post) return { post: null, error: "게시글을 찾을 수 없어요" };
  if (post.authorId !== viewer.id) {
    if (post.moderation === "hidden") return { post: null, error: "운영 정책에 따라 표시되지 않는 게시글이에요" };
    if (post.isAdult && !canSeeAdult(viewer)) {
      return { post: null, error: viewer.adultContentVisible ? "성인 인증 후 볼 수 있는 게시글이에요" : "볼 수 없는 게시글이에요" };
    }
    if (await isBlockedBetween(viewer.id, post.authorId)) return { post: null, error: "볼 수 없는 게시글이에요" };
  }
  return { post, error: null };
}

export async function createPost(input: z.input<typeof postSchema>): Promise<ActionResult<{ id: string }>> {
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");
  if (isSuspended(current)) return fail("이용이 제한된 계정은 게시글을 올릴 수 없어요");
  const parsed = postSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "잘못된 입력입니다");
  if (parsed.data.isAdult && !current.adultVerified) return fail("성인 인증을 마친 계정만 성인 게시글을 올릴 수 있어요");
  if (parsed.data.isAdult && !canPublishAdult(current)) return fail("지금은 성인 게시글을 올릴 수 없어요");
  const imageError = await checkImageUrls(current.id, parsed.data.images, { adult: parsed.data.isAdult });
  if (imageError) return fail(imageError);
  if (!(await rateLimit(`post:${current.id}`, 5, 600))) return fail("게시글을 너무 자주 올리고 있어요. 잠시 후 다시 시도해 주세요");

  const [row] = await db
    .insert(posts)
    .values({ authorId: current.id, ...parsed.data })
    .returning({ id: posts.id });

  const author = { id: current.id, name: current.name, image: current.image };
  const body = parsed.data.isAdult ? "성인 게시글이에요" : excerpt(parsed.data.content || "새 이미지를 올렸어요");
  after(async () => {
    // 최근 팔로워부터 상한까지, 차단 관계는 빼고 순서대로 알린다.
    const followers = await db
      .select({ id: follows.followerId })
      .from(follows)
      .where(
        and(
          eq(follows.followingId, author.id),
          sql`not exists (
            select 1 from ${userBlocks}
            where (${userBlocks.blockerId} = ${follows.followerId} and ${userBlocks.blockedId} = ${author.id})
               or (${userBlocks.blockerId} = ${author.id} and ${userBlocks.blockedId} = ${follows.followerId})
          )`,
        ),
      )
      .orderBy(desc(follows.createdAt))
      .limit(POST_NOTIFY_MAX);
    for (const f of followers) {
      await notify(f.id, {
        type: "creator",
        title: `${author.name}님이 새 게시글을 올렸어요`,
        body,
        href: `/creator/${author.id}?tab=posts`,
        imageUrl: author.image,
      });
    }
  });
  refresh();
  return ok({ id: row.id });
}

const updateSchema = z.object({ postId: uuid, data: postSchema });

export async function updatePost(input: z.input<typeof updateSchema>): Promise<ActionResult> {
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");
  if (isSuspended(current)) return fail("이용이 정지된 계정이에요");
  const parsed = updateSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "잘못된 입력입니다");
  const [post] = await db.select({ authorId: posts.authorId }).from(posts).where(eq(posts.id, parsed.data.postId));
  if (!post) return fail("게시글을 찾을 수 없어요");
  if (post.authorId !== current.id) return fail("내가 쓴 게시글만 수정할 수 있어요");
  if (parsed.data.data.isAdult && !current.adultVerified) return fail("성인 인증을 마친 계정만 성인 게시글을 올릴 수 있어요");
  const [prevPost] = await db.select({ images: posts.images, isAdult: posts.isAdult }).from(posts).where(eq(posts.id, parsed.data.postId));
  // 사이트가 성인 콘텐츠를 숨기는 동안에는 성인 표시를 바꾸지 않는다(새로 켜면 숨김 중 성인 등록, 끄면 숨긴 게시글이 전체 공개).
  if (!current.adultContentVisible && parsed.data.data.isAdult !== Boolean(prevPost?.isAdult)) {
    return fail("지금은 성인 콘텐츠 표시를 바꿀 수 없어요");
  }
  const editImageError = await checkImageUrls(current.id, parsed.data.data.images, {
    adult: parsed.data.data.isAdult,
    existing: prevPost?.images,
  });
  if (editImageError) return fail(editImageError);
  await db.update(posts).set(parsed.data.data).where(eq(posts.id, parsed.data.postId));
  // 뺀 이미지는 정기 작업이 저장소에서 지운다(다른 곳이 쓰면 남긴다).
  await queueStorageDeletion(db, droppedUrls(prevPost?.images ?? [], parsed.data.data.images));
  refresh();
  return ok(undefined);
}

export async function deletePost(postId: string): Promise<ActionResult> {
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");
  if (!uuid.safeParse(postId).success) return fail("잘못된 요청입니다");
  const [post] = await db.select({ authorId: posts.authorId }).from(posts).where(eq(posts.id, postId));
  if (!post) return fail("게시글을 찾을 수 없어요");
  if (post.authorId !== current.id && current.role !== "admin") return fail("권한이 없습니다");
  const [removed] = await db.delete(posts).where(eq(posts.id, postId)).returning({ images: posts.images });
  await queueStorageDeletion(db, removed?.images ?? []);
  refresh();
  return ok(undefined);
}

/** 게시글 고정/해제. 크리에이터마다 하나만 고정된다. */
export async function togglePostPin(postId: string): Promise<ActionResult<{ pinned: boolean }>> {
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");
  if (!uuid.safeParse(postId).success) return fail("잘못된 요청입니다");
  const [post] = await db.select({ authorId: posts.authorId, pinned: posts.pinned }).from(posts).where(eq(posts.id, postId));
  if (!post) return fail("게시글을 찾을 수 없어요");
  if (post.authorId !== current.id) return fail("내가 쓴 게시글만 고정할 수 있어요");
  const pinned = !post.pinned;
  await db.transaction(async (tx) => {
    if (pinned) {
      await tx
        .update(posts)
        .set({ pinned: false, updatedAt: sql`${posts.updatedAt}` })
        .where(and(eq(posts.authorId, current.id), eq(posts.pinned, true)));
    }
    await tx.update(posts).set({ pinned, updatedAt: sql`${posts.updatedAt}` }).where(eq(posts.id, postId));
  });
  refresh();
  return ok({ pinned });
}

export async function togglePostLike(postId: string): Promise<ActionResult<{ liked: boolean; likeCount: number }>> {
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");
  if (!uuid.safeParse(postId).success) return fail("잘못된 요청입니다");
  const visible = await visiblePost(postId, current);
  if (!visible.post) return fail(visible.error);

  const removed = await db
    .delete(postLikes)
    .where(and(eq(postLikes.userId, current.id), eq(postLikes.postId, postId)))
    .returning();
  const liked = removed.length === 0;
  const inserted = liked ? await db.insert(postLikes).values({ userId: current.id, postId }).onConflictDoNothing().returning() : [];
  // 동시 요청에서도 실제로 바뀐 행 수만큼만 카운트를 바꾼다.
  const delta = liked ? inserted.length : -removed.length;
  const [row] = await db
    .update(posts)
    .set({ likeCount: sql`greatest(${posts.likeCount} + ${delta}, 0)`, updatedAt: sql`${posts.updatedAt}` })
    .where(eq(posts.id, postId))
    .returning({ likeCount: posts.likeCount });
  return ok({ liked, likeCount: row?.likeCount ?? 0 });
}

// ── 게시글 댓글 ────────────────────────────────────────────────────────

/** 게시글 댓글 목록 (펼칠 때 불러온다) */
export async function loadPostComments(postId: string, sort: PostCommentSort): Promise<ActionResult<PostCommentView[]>> {
  if (!uuid.safeParse(postId).success) return fail("잘못된 요청입니다");
  const current = await getCurrentUser();
  const [post] = await db.select().from(posts).where(eq(posts.id, postId));
  if (!post) return fail("게시글을 찾을 수 없어요");
  if (post.authorId !== current?.id) {
    if (post.moderation === "hidden" || (post.isAdult && !canSeeAdult(current))) return fail("볼 수 없는 게시글이에요");
    if (current && (await isBlockedBetween(current.id, post.authorId))) return fail("볼 수 없는 게시글이에요");
  }
  const list = await listPostComments({
    postId,
    postAuthorId: post.authorId,
    viewer: current,
    sort: sort === "new" ? "new" : "likes",
  });
  return ok(list);
}

const postCommentSchema = z.object({
  postId: uuid,
  content: z.string().trim().min(1, "내용을 입력하세요").max(POST_COMMENT_MAX, `댓글은 ${POST_COMMENT_MAX}자까지 쓸 수 있어요`),
});

export async function addPostComment(input: z.input<typeof postCommentSchema>): Promise<ActionResult> {
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");
  if (isSuspended(current)) return fail("이용이 제한된 계정은 댓글을 남길 수 없어요");
  const parsed = postCommentSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "잘못된 입력입니다");
  const visible = await visiblePost(parsed.data.postId, current);
  if (!visible.post) return fail(visible.error);
  if (!(await rateLimit(`comment:${current.id}`, 10, 60))) return fail("댓글을 너무 자주 남기고 있어요. 잠시 후 다시 시도해 주세요");

  await db.insert(postComments).values({ postId: parsed.data.postId, userId: current.id, content: parsed.data.content });
  await db
    .update(posts)
    .set({ commentCount: sql`${posts.commentCount} + 1`, updatedAt: sql`${posts.updatedAt}` })
    .where(eq(posts.id, parsed.data.postId));

  const authorId = visible.post.authorId;
  if (authorId !== current.id) {
    after(() =>
      notify(authorId, {
        type: "comment",
        title: `${current.name}님이 내 게시글에 댓글을 남겼어요`,
        body: excerpt(parsed.data.content),
        href: `/creator/${authorId}?tab=posts`,
      }),
    );
  }
  return ok(undefined);
}

/** 게시글 댓글 삭제: 댓글 작성자·게시글 작성자·관리자 */
export async function deletePostComment(commentId: string): Promise<ActionResult> {
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");
  if (!uuid.safeParse(commentId).success) return fail("잘못된 요청입니다");
  const [row] = await db
    .select({ userId: postComments.userId, postId: postComments.postId, authorId: posts.authorId })
    .from(postComments)
    .innerJoin(posts, eq(posts.id, postComments.postId))
    .where(eq(postComments.id, commentId));
  if (!row) return fail("댓글을 찾을 수 없어요");
  if (row.userId !== current.id && row.authorId !== current.id && current.role !== "admin") return fail("권한이 없습니다");
  await db.delete(postComments).where(eq(postComments.id, commentId));
  await db
    .update(posts)
    .set({ commentCount: sql`greatest(${posts.commentCount} - 1, 0)`, updatedAt: sql`${posts.updatedAt}` })
    .where(eq(posts.id, row.postId));
  return ok(undefined);
}

export async function togglePostCommentLike(commentId: string): Promise<ActionResult<{ liked: boolean; likeCount: number }>> {
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");
  if (!uuid.safeParse(commentId).success) return fail("잘못된 요청입니다");
  const [exists] = await db.select({ id: postComments.id }).from(postComments).where(eq(postComments.id, commentId));
  if (!exists) return fail("댓글을 찾을 수 없어요");
  const removed = await db
    .delete(postCommentLikes)
    .where(and(eq(postCommentLikes.userId, current.id), eq(postCommentLikes.commentId, commentId)))
    .returning();
  const liked = removed.length === 0;
  const inserted = liked ? await db.insert(postCommentLikes).values({ userId: current.id, commentId }).onConflictDoNothing().returning() : [];
  // 동시 요청에서도 실제로 바뀐 행 수만큼만 카운트를 바꾼다.
  const delta = liked ? inserted.length : -removed.length;
  const [row] = await db
    .update(postComments)
    .set({ likeCount: sql`greatest(${postComments.likeCount} + ${delta}, 0)` })
    .where(eq(postComments.id, commentId))
    .returning({ likeCount: postComments.likeCount });
  return ok({ liked, likeCount: row?.likeCount ?? 0 });
}
