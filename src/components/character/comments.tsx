"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { Flag, Gift, Heart, Loader2, MessageSquareReply, MoreHorizontal, Pencil, Pin, PinOff, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { UserBadge } from "@/components/badges/user-badge";
import { AvatarImg } from "@/components/common/avatar-img";
import { ReportDialog } from "@/components/common/report-dialog";
import { ConfirmAction } from "@/components/creator/confirm-action";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Textarea } from "@/components/ui/textarea";
import { addComment, deleteComment, editComment, toggleCommentLike, toggleCommentPin } from "@/lib/actions/social";
import { POINT_NAME } from "@/lib/config";
import { relativeTime } from "@/lib/format";
import type { CommentSort, CommentView } from "@/lib/queries/social";
import { cn } from "@/lib/utils";
import { useWorkPath } from "./start-chat-panel";

const COMMENT_MAX = 500;

export type CommentViewer = {
  id: string;
  isAdmin: boolean;
  /** 이 캐릭터의 제작자 */
  isCreator: boolean;
};

/** 상세 화면의 댓글. focus는 댓글 주소(?tab=comments)로 들어온 경우로, 처음 한 번 이 자리로 내려온다 */
export function Comments({
  characterId,
  comments,
  total,
  viewer,
  sort,
  blockedByCreator,
  focus,
}: {
  characterId: string;
  comments: CommentView[];
  total: number;
  viewer: CommentViewer | null;
  sort: CommentSort;
  /** 제작자가 나를 차단했으면 댓글을 쓸 수 없다 */
  blockedByCreator: boolean;
  focus?: boolean;
}) {
  const base = useWorkPath(characterId, true);
  const section = useRef<HTMLElement>(null);
  const arrived = useRef(false);
  const [writing, setWriting] = useState(false);
  // 다른 화면에 다녀오면 effect가 다시 돌아온다. 그때는 읽던 자리를 지킨다.
  useEffect(() => {
    if (!focus || arrived.current) return;
    arrived.current = true;
    section.current?.scrollIntoView();
  }, [focus]);
  const canWrite = viewer && !blockedByCreator;
  const quiet = "inline-flex min-h-11 items-center text-sm text-muted-foreground";

  // 댓글이 없으면 자리를 차지하지 않게 한 줄만 둔다.
  if (!comments.length && !writing) {
    return (
      <section ref={section} aria-label="댓글" className="flex scroll-mt-24 flex-wrap items-center gap-x-3">
        <h2 className="text-title font-bold">댓글</h2>
        {!viewer ? <Link href={`/signup?next=${encodeURIComponent(base)}`} className={cn(quiet, "underline underline-offset-4 hover:text-foreground")}>가입하고 첫 댓글을 남겨 보세요</Link>
          : blockedByCreator ? <p className={quiet}>제작자의 설정으로 이 캐릭터에는 댓글을 남길 수 없어요.</p>
            : <button type="button" onClick={() => setWriting(true)} className={cn(quiet, "underline underline-offset-4 hover:text-foreground")}>첫 댓글을 남겨 보세요</button>}
      </section>
    );
  }
  return (
    <section ref={section} aria-label="댓글" className="flex scroll-mt-24 flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-title font-bold">
          댓글 <span className="text-sub font-normal text-subtle">{total.toLocaleString()}</span>
        </h2>
        {comments.length > 1 && (
          <div className="flex text-sub">
            {(["new", "likes"] as const).map((s) => (
              <Link
                key={s}
                href={s === "new" ? base : `${base}&sort=likes`}
                scroll={false}
                replace
                aria-current={sort === s ? "true" : undefined}
                className={cn("inline-flex min-h-11 items-center px-2", sort === s ? "font-bold text-foreground" : "text-muted-foreground")}
              >
                {s === "new" ? "최신순" : "좋아요순"}
              </Link>
            ))}
          </div>
        )}
      </div>

      {!viewer ? (
        <Link href={`/signup?next=${encodeURIComponent(base)}`} className={cn(quiet, "self-start underline underline-offset-4 hover:text-foreground")}>가입하고 댓글을 남겨 보세요</Link>
      ) : !canWrite ? (
        <p className={quiet}>제작자의 설정으로 이 캐릭터에는 댓글을 남길 수 없어요.</p>
      ) : (
        <CommentForm characterId={characterId} placeholder="캐릭터에 대한 감상을 남겨 주세요" autoFocus={writing} />
      )}

      <ul className="flex flex-col divide-y divide-border">
        {comments.map((c) => (
          <li key={c.id} className="pt-3 pb-1">
            <CommentItem comment={c} characterId={characterId} viewer={viewer} canReply={Boolean(canWrite)} />
            {c.replies.length > 0 && (
              <ul className="mt-2 ml-10 flex flex-col gap-3 border-l border-border/70 pl-3">
                {c.replies.map((r) => (
                  <li key={r.id}>
                    <CommentItem comment={r} characterId={characterId} viewer={viewer} canReply={false} />
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

function CommentForm({
  characterId,
  parentId,
  placeholder,
  onDone,
  autoFocus,
}: {
  characterId: string;
  parentId?: string;
  placeholder: string;
  onDone?: () => void;
  autoFocus?: boolean;
}) {
  const [text, setText] = useState("");
  const [pending, startTransition] = useTransition();
  const submit = () =>
    startTransition(async () => {
      const res = await addComment({ characterId, content: text, parentId });
      if (!res.ok) return void toast.error(res.error);
      setText("");
      onDone?.();
    });
  return (
    <div className="flex flex-col gap-2">
      <Textarea
        value={text}
        autoFocus={autoFocus}
        onChange={(e) => setText(e.target.value.slice(0, COMMENT_MAX))}
        placeholder={placeholder}
        className={parentId ? "min-h-16" : "min-h-20"}
      />
      <div className="flex items-center justify-between">
        <span className="text-xs text-muted-foreground">
          {text.length} / {COMMENT_MAX}
        </span>
        <div className="flex gap-1.5">
          {onDone && (
            <Button size="lg" variant="ghost" onClick={onDone} disabled={pending}>
              취소
            </Button>
          )}
          <Button size="lg" variant={text.trim() ? "default" : "secondary"} onClick={submit} disabled={pending || !text.trim()}>
            {pending && <Loader2 className="animate-spin" />}
            {parentId ? "답글 등록" : "등록"}
          </Button>
        </div>
      </div>
    </div>
  );
}

function CommentItem({
  comment,
  characterId,
  viewer,
  canReply,
}: {
  comment: CommentView;
  characterId: string;
  viewer: CommentViewer | null;
  canReply: boolean;
}) {
  const [liked, setLiked] = useState(comment.liked);
  const [likeCount, setLikeCount] = useState(comment.likeCount);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(comment.content);
  const [replying, setReplying] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [pending, startTransition] = useTransition();

  if (comment.blocked) {
    return <p className="rounded-lg bg-muted/40 px-3 py-2.5 text-sm text-muted-foreground">차단한 사용자의 댓글입니다</p>;
  }

  const isMine = viewer?.id === comment.user.id;
  const canDelete = isMine || Boolean(viewer?.isCreator) || Boolean(viewer?.isAdmin);
  const canPin = !comment.parentId && (Boolean(viewer?.isCreator) || Boolean(viewer?.isAdmin));

  const like = () =>
    startTransition(async () => {
      if (!viewer) return void toast.error("로그인이 필요합니다");
      const res = await toggleCommentLike(comment.id);
      if (!res.ok) return void toast.error(res.error);
      setLiked(res.data.liked);
      setLikeCount(res.data.likeCount);
    });

  const saveEdit = () =>
    startTransition(async () => {
      const res = await editComment({ commentId: comment.id, content: draft });
      if (!res.ok) return void toast.error(res.error);
      setEditing(false);
    });

  const pin = () =>
    startTransition(async () => {
      const res = await toggleCommentPin(comment.id);
      if (!res.ok) return void toast.error(res.error);
      toast.success(res.data.pinned ? "댓글을 고정했어요" : "고정을 해제했어요");
    });

  const remove = () =>
    startTransition(async () => {
      const res = await deleteComment(comment.id);
      if (!res.ok) return void toast.error(res.error);
      setDeleteOpen(false);
    });

  return (
    <div className="flex gap-3">
      <AvatarImg src={comment.user.image} name={comment.user.name} className="size-8" />
      <div className="min-w-0 flex-1">
        {comment.pinned && (
          <p className="mb-0.5 flex items-center gap-1 text-xs font-medium text-primary">
            <Pin className="size-3" /> 제작자가 고정한 댓글
          </p>
        )}
        <p className="flex min-w-0 flex-wrap items-center gap-1.5 text-xs">
          <Link href={`/creator/${comment.user.id}`} className="truncate font-semibold">
            {comment.user.name}
          </Link>
          <UserBadge badge={comment.user.badge} />
          {comment.isCreator && <span className="rounded bg-primary/15 px-1.5 text-xs font-semibold text-primary">제작자</span>}
          <span className="text-muted-foreground">{relativeTime(comment.createdAt)}</span>
          {comment.editedAt && <span className="text-muted-foreground">· 수정됨</span>}
        </p>
        {comment.donationAmount > 0 && (
          <p className="mt-1 inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-xs font-semibold text-amber-800 dark:text-amber-300">
            <Gift className="size-3" />
            {comment.donationAmount.toLocaleString()}
            {POINT_NAME}으로 응원했어요
          </p>
        )}
        {editing ? (
          <div className="mt-1.5 flex flex-col gap-2">
            <Textarea value={draft} onChange={(e) => setDraft(e.target.value.slice(0, COMMENT_MAX))} className="min-h-16" autoFocus />
            <div className="flex justify-end gap-1.5">
              <Button
                size="lg"
                variant="ghost"
                onClick={() => {
                  setDraft(comment.content);
                  setEditing(false);
                }}
              >
                취소
              </Button>
              <Button size="lg" onClick={saveEdit} disabled={pending || !draft.trim()}>
                저장
              </Button>
            </div>
          </div>
        ) : (
          <p className="mt-1 whitespace-pre-wrap break-words text-sm text-foreground/90">{comment.content}</p>
        )}
        <div className="-ml-2 flex items-center text-label text-muted-foreground">
          <button
            type="button"
            onClick={like}
            disabled={pending}
            aria-pressed={liked}
            aria-label="댓글 좋아요"
            className="flex min-h-11 min-w-11 items-center justify-center gap-1 px-2 hover:text-foreground"
          >
            <Heart className={cn("size-4", liked && "fill-primary text-primary")} />
            {likeCount > 0 && likeCount.toLocaleString()}
          </button>
          {canReply && (
            <button type="button" onClick={() => setReplying((v) => !v)} className="flex min-h-11 items-center gap-1 px-2 hover:text-foreground">
              <MessageSquareReply className="size-4" /> 답글
            </button>
          )}
        </div>
        {replying && (
          <div className="mt-2">
            <CommentForm
              characterId={characterId}
              parentId={comment.id}
              placeholder={`${comment.user.name}님에게 답글 남기기`}
              onDone={() => setReplying(false)}
              autoFocus
            />
          </div>
        )}
      </div>
      {viewer && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon-lg" className="-mt-2 -mr-2 text-muted-foreground" aria-label="댓글 메뉴" disabled={pending}>
              <MoreHorizontal />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-36">
            {isMine && (
              <DropdownMenuItem onSelect={() => setEditing(true)}>
                <Pencil /> 수정
              </DropdownMenuItem>
            )}
            {canPin && (
              <DropdownMenuItem onSelect={pin}>
                {comment.pinned ? <PinOff /> : <Pin />} {comment.pinned ? "고정 해제" : "맨 위에 고정"}
              </DropdownMenuItem>
            )}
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
      <ConfirmAction
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title="댓글을 삭제할까요?"
        description={comment.parentId ? "삭제한 답글은 되돌릴 수 없어요." : "답글도 함께 삭제되고 되돌릴 수 없어요."}
        confirmLabel="삭제"
        destructive
        onConfirm={remove}
      />
      {viewer && !isMine && <ReportDialog targetType="comment" targetId={comment.id} open={reportOpen} onOpenChange={setReportOpen} />}
    </div>
  );
}
