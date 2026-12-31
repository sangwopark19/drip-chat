"use client";

import { useCallback, useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { Flag, Heart, Loader2, MoreHorizontal, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { UserBadge } from "@/components/badges/user-badge";
import { AvatarImg } from "@/components/common/avatar-img";
import { ReportDialog } from "@/components/common/report-dialog";
import { ConfirmDialog } from "@/components/character-editor/confirm-dialog";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Textarea } from "@/components/ui/textarea";
import { addPostComment, deletePostComment, loadPostComments, togglePostCommentLike } from "@/lib/actions/posts";
import { relativeTime } from "@/lib/format";
import type { PostCommentSort, PostCommentView } from "@/lib/queries/creator";
import { cn } from "@/lib/utils";
import { POST_COMMENT_MAX } from "./limits";

/** adultOption: 게시글 작성·수정에서 '성인 콘텐츠 포함'을 보여 줄지 (사이트가 성인 콘텐츠를 숨기는 중이면 false) */
export type PostViewer = { id: string; isAdmin: boolean; adultVerified: boolean; adultOption: boolean } | null;

export function PostComments({
  postId,
  postAuthorId,
  viewer,
  onCountChange,
}: {
  postId: string;
  postAuthorId: string;
  viewer: PostViewer;
  onCountChange: (delta: number) => void;
}) {
  const [sort, setSort] = useState<PostCommentSort>("likes");
  const [items, setItems] = useState<PostCommentView[] | null>(null);
  const [text, setText] = useState("");
  const [pending, startTransition] = useTransition();

  const load = useCallback(
    async (s: PostCommentSort) => {
      const res = await loadPostComments(postId, s);
      if (!res.ok) {
        toast.error(res.error);
        setItems([]);
        return;
      }
      setItems(res.data);
    },
    [postId],
  );

  useEffect(() => {
    let alive = true;
    loadPostComments(postId, sort).then((res) => {
      if (!alive) return;
      if (!res.ok) toast.error(res.error);
      setItems(res.ok ? res.data : []);
    });
    return () => {
      alive = false;
    };
  }, [postId, sort]);

  const submit = () =>
    startTransition(async () => {
      const res = await addPostComment({ postId, content: text });
      if (!res.ok) return void toast.error(res.error);
      setText("");
      onCountChange(1);
      await load(sort);
    });

  return (
    <div className="flex flex-col gap-3 border-t border-border/60 pt-3">
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium text-muted-foreground">댓글</span>
        <div className="flex gap-1 text-xs">
          {(["likes", "new"] as const).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setSort(s)}
              className={cn("min-h-11 rounded-full px-2.5", sort === s ? "font-semibold text-foreground" : "text-muted-foreground")}
            >
              {s === "likes" ? "좋아요순" : "최신순"}
            </button>
          ))}
        </div>
      </div>

      {viewer ? (
        <div className="flex gap-2">
          <Textarea
            value={text}
            onChange={(e) => setText(e.target.value.slice(0, POST_COMMENT_MAX))}
            placeholder="댓글을 남겨 보세요"
            className="min-h-11 flex-1 py-2.5 text-sm"
            rows={1}
          />
          <Button size="lg" className="self-end px-4" onClick={submit} disabled={pending || !text.trim()}>
            {pending ? <Loader2 className="animate-spin" /> : "등록"}
          </Button>
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">
          <Link href={`/login?next=${encodeURIComponent(`/creator/${postAuthorId}?tab=posts`)}`} className="relative font-medium text-primary after:absolute after:-inset-x-2 after:-inset-y-3.5">
            로그인
          </Link>
          하고 댓글을 남겨 보세요.
        </p>
      )}

      {items === null ? (
        <div className="flex justify-center py-3">
          <Loader2 className="size-4 animate-spin text-muted-foreground" />
        </div>
      ) : items.length === 0 ? (
        <p className="py-2 text-center text-xs text-muted-foreground">첫 댓글을 남겨 주세요.</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {items.map((c) => (
            <PostCommentItem
              key={c.id}
              comment={c}
              viewer={viewer}
              canModerate={viewer?.id === postAuthorId || Boolean(viewer?.isAdmin)}
              onDeleted={() => {
                setItems((list) => list?.filter((x) => x.id !== c.id) ?? null);
                onCountChange(-1);
              }}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

function PostCommentItem({
  comment,
  viewer,
  canModerate,
  onDeleted,
}: {
  comment: PostCommentView;
  viewer: PostViewer;
  canModerate: boolean;
  onDeleted: () => void;
}) {
  const [liked, setLiked] = useState(comment.liked);
  const [likeCount, setLikeCount] = useState(comment.likeCount);
  const [reportOpen, setReportOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [pending, startTransition] = useTransition();

  if (comment.blocked) {
    return <li className="rounded-lg bg-muted/40 px-3 py-2 text-xs text-muted-foreground">차단한 사용자의 댓글입니다</li>;
  }

  const isMine = viewer?.id === comment.user.id;
  const canDelete = isMine || canModerate;

  const like = () =>
    startTransition(async () => {
      if (!viewer) return void toast.error("로그인이 필요합니다");
      const res = await togglePostCommentLike(comment.id);
      if (!res.ok) return void toast.error(res.error);
      setLiked(res.data.liked);
      setLikeCount(res.data.likeCount);
    });

  const remove = () =>
    startTransition(async () => {
      const res = await deletePostComment(comment.id);
      if (!res.ok) return void toast.error(res.error);
      setDeleteOpen(false);
      onDeleted();
    });

  return (
    <li className="flex gap-2.5">
      <AvatarImg src={comment.user.image} name={comment.user.name} className="size-7" />
      <div className="min-w-0 flex-1">
        <p className="flex min-w-0 flex-wrap items-center gap-1.5 text-xs">
          <Link href={`/creator/${comment.user.id}`} className="relative font-semibold [overflow-wrap:anywhere] after:absolute after:-inset-x-1 after:-inset-y-3.5">
            {comment.user.name}
          </Link>
          <UserBadge badge={comment.user.badge} />
          {comment.isAuthor && <span className="rounded bg-primary/15 px-1.5 text-xs font-semibold text-primary">작성자</span>}
          <span className="text-muted-foreground">{relativeTime(comment.createdAt)}</span>
        </p>
        <p className="mt-0.5 whitespace-pre-wrap break-words text-sm text-foreground/90">{comment.content}</p>
        <button
          type="button"
          onClick={like}
          disabled={pending}
          className="-mb-2 -ml-2 flex min-h-11 min-w-11 items-center gap-1 px-2 text-xs text-muted-foreground hover:text-foreground"
          aria-pressed={liked}
          aria-label="댓글 좋아요"
        >
          <Heart className={cn("size-3.5", liked && "fill-primary text-primary")} />
          {likeCount > 0 && likeCount.toLocaleString()}
        </button>
      </div>
      {viewer && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon-lg" className="-mt-2.5 -mr-2 [&_svg]:size-4" aria-label="댓글 메뉴">
              <MoreHorizontal />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-32 [&_[role=menuitem]]:min-h-11 [&_[role=menuitem]]:px-3">
            {canDelete && (
              <DropdownMenuItem variant="destructive" onSelect={() => setDeleteOpen(true)}>
                <Trash2 /> 삭제
              </DropdownMenuItem>
            )}
            {!isMine && (
              <DropdownMenuItem onSelect={() => setReportOpen(true)}>
                <Flag /> 신고
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title="댓글을 삭제할까요?"
        description="삭제한 댓글은 되돌릴 수 없어요."
        confirmLabel="삭제"
        destructive
        onConfirm={remove}
      />
      {viewer && !isMine && (
        <ReportDialog targetType="post_comment" targetId={comment.id} open={reportOpen} onOpenChange={setReportOpen} />
      )}
    </li>
  );
}
