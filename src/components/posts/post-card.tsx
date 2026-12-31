"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { EyeOff, Flag, Heart, MessageCircle, MoreHorizontal, Pencil, Pin, PinOff, ShieldAlert, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { UserBadge, type BadgeView } from "@/components/badges/user-badge";
import { AvatarImg } from "@/components/common/avatar-img";
import { ReportDialog } from "@/components/common/report-dialog";
import { ConfirmDialog } from "@/components/character-editor/confirm-dialog";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { deletePost, togglePostLike, togglePostPin } from "@/lib/actions/posts";
import { relativeTime } from "@/lib/format";
import type { PostView } from "@/lib/queries/creator";
import { cn } from "@/lib/utils";
import { PostComments, type PostViewer } from "./post-comments";
import { PostComposer } from "./post-composer";

export type PostAuthor = { id: string; name: string; image: string | null; badge: BadgeView | null };

export function PostCard({ post, author, viewer }: { post: PostView; author: PostAuthor; viewer: PostViewer }) {
  const [liked, setLiked] = useState(post.liked);
  const [likeCount, setLikeCount] = useState(post.likeCount);
  const [commentCount, setCommentCount] = useState(post.commentCount);
  const [showComments, setShowComments] = useState(false);
  const [editing, setEditing] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [pending, startTransition] = useTransition();

  const isAuthor = viewer?.id === author.id;
  const canDelete = isAuthor || Boolean(viewer?.isAdmin);

  if (editing && isAuthor && !post.hidden) {
    return (
      <PostComposer
        adultVerified={Boolean(viewer?.adultVerified)}
        adultOption={Boolean(viewer?.adultOption)}
        editing={{ id: post.id, draft: { content: post.content, images: post.images, isAdult: post.isAdult } }}
        onDone={() => setEditing(false)}
      />
    );
  }

  const like = () =>
    startTransition(async () => {
      if (!viewer) return void toast.error("로그인이 필요합니다");
      const res = await togglePostLike(post.id);
      if (!res.ok) return void toast.error(res.error);
      setLiked(res.data.liked);
      setLikeCount(res.data.likeCount);
    });

  const pin = () =>
    startTransition(async () => {
      const res = await togglePostPin(post.id);
      if (!res.ok) return void toast.error(res.error);
      toast.success(res.data.pinned ? "게시글을 고정했어요" : "고정을 해제했어요");
    });

  const remove = () =>
    startTransition(async () => {
      const res = await deletePost(post.id);
      if (!res.ok) return void toast.error(res.error);
      setDeleteOpen(false);
      toast.success("게시글을 삭제했어요");
    });

  return (
    <article className="flex flex-col gap-3 rounded-card border border-border/70 bg-card p-4">
      <header className="flex items-start gap-2.5">
        <AvatarImg src={author.image} name={author.name} className="size-9" />
        <div className="flex min-w-0 flex-1 flex-col">
          <p className="flex min-w-0 flex-wrap items-center gap-1.5 text-sm">
            <Link href={`/creator/${author.id}`} className="relative font-semibold [overflow-wrap:anywhere] after:absolute after:-inset-x-1 after:-top-3 after:-bottom-5">
              {author.name}
            </Link>
            <UserBadge badge={author.badge} />
          </p>
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
            {relativeTime(post.createdAt)}
            {post.edited && <span>· 수정됨</span>}
            {post.pinned && (
              <span className="flex items-center gap-0.5 font-medium text-primary">
                <Pin className="size-3" /> 고정됨
              </span>
            )}
            {post.isAdult && <span className="rounded bg-red-600/90 px-1 text-xs font-bold text-white">19</span>}
          </p>
        </div>
        {viewer && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-lg" className="-mt-1.5 -mr-2" aria-label="게시글 메뉴" disabled={pending}>
                <MoreHorizontal />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-36 [&_[role=menuitem]]:min-h-11 [&_[role=menuitem]]:px-3">
              {isAuthor && !post.hidden && (
                <DropdownMenuItem onSelect={() => setEditing(true)}>
                  <Pencil /> 수정
                </DropdownMenuItem>
              )}
              {isAuthor && !post.hidden && (
                <DropdownMenuItem onSelect={pin}>
                  {post.pinned ? <PinOff /> : <Pin />} {post.pinned ? "고정 해제" : "맨 위에 고정"}
                </DropdownMenuItem>
              )}
              {canDelete && (
                <DropdownMenuItem variant="destructive" onSelect={() => setDeleteOpen(true)}>
                  <Trash2 /> 삭제
                </DropdownMenuItem>
              )}
              {!isAuthor && (
                <DropdownMenuItem onSelect={() => setReportOpen(true)}>
                  <Flag /> 신고
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </header>

      {post.hidden === "moderation" ? (
        <HiddenNotice />
      ) : post.hidden === "adult" ? (
        <AdultNotice loggedIn={Boolean(viewer)} adultVerified={Boolean(viewer?.adultVerified)} />
      ) : (
        <>
          {post.content && <p className="whitespace-pre-wrap break-words text-body leading-relaxed text-foreground/90">{post.content}</p>}
          {post.images.length > 0 && <PostImages images={post.images} />}
        </>
      )}

      {!post.hidden && (
        <div className="-mb-2 -ml-3 flex items-center gap-1">
          <Button variant="ghost" size="lg" className="px-3" onClick={like} disabled={pending} aria-pressed={liked} aria-label="좋아요">
            <Heart className={cn(liked && "fill-primary text-primary")} />
            {likeCount.toLocaleString()}
          </Button>
          <Button variant="ghost" size="lg" className="px-3" aria-label={`댓글 ${commentCount.toLocaleString()}개`} onClick={() => setShowComments((v) => !v)} aria-expanded={showComments}>
            <MessageCircle />
            {commentCount.toLocaleString()}
          </Button>
        </div>
      )}

      {showComments && !post.hidden && (
        <PostComments
          postId={post.id}
          postAuthorId={author.id}
          viewer={viewer}
          onCountChange={(d) => setCommentCount((c) => Math.max(0, c + d))}
        />
      )}

      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title="게시글을 삭제할까요?"
        description="삭제한 게시글과 댓글은 되돌릴 수 없어요."
        confirmLabel="삭제"
        destructive
        onConfirm={remove}
      />
      {viewer && !isAuthor && <ReportDialog targetType="post" targetId={post.id} open={reportOpen} onOpenChange={setReportOpen} />}
    </article>
  );
}

function PostImages({ images }: { images: string[] }) {
  return (
    <div className={cn("grid gap-1.5 overflow-hidden rounded-poster", images.length === 1 ? "grid-cols-1" : images.length === 2 ? "grid-cols-2" : "grid-cols-3")}>
      {images.map((url, i) => (
        <a
          key={url}
          href={url}
          target="_blank"
          rel="noreferrer"
          className={cn("relative overflow-hidden bg-muted", images.length === 1 ? "max-h-[28rem]" : "aspect-square")}
          aria-label={`이미지 ${i + 1} 크게 보기`}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={url} alt="" loading="lazy" className="size-full object-cover" />
        </a>
      ))}
    </div>
  );
}

function HiddenNotice() {
  const [open, setOpen] = useState(false);
  return (
    <div className="flex flex-col gap-2 rounded-poster bg-muted/50 p-4 text-sm">
      <p className="flex items-center gap-2 font-medium">
        <EyeOff className="size-4 text-muted-foreground" />
        운영 정책에 따라 표시되지 않는 게시글이에요
      </p>
      <button type="button" className="-my-2 flex min-h-11 items-center self-start text-xs text-muted-foreground underline underline-offset-2" onClick={() => setOpen((v) => !v)}>
        {open ? "안내 닫기" : "자세히 보기"}
      </button>
      {open && (
        <p className="text-xs leading-relaxed text-muted-foreground">
          운영 정책을 어긴 것으로 확인된 게시글은 사유와 관계없이 내용과 이미지를 모두 가려요. 예를 들어 지나치게 선정적이거나
          폭력적인 표현, 다른 사람의 권리를 침해하는 내용, 스팸·광고가 여기에 해당해요.
        </p>
      )}
    </div>
  );
}

function AdultNotice({ loggedIn, adultVerified }: { loggedIn: boolean; adultVerified: boolean }) {
  return (
    <div className="flex flex-col items-start gap-2 rounded-poster bg-muted/50 p-4 text-sm">
      <p className="flex items-center gap-2 font-medium">
        <ShieldAlert className="size-4 text-destructive" />
        성인 콘텐츠가 포함된 게시글이에요
      </p>
      <p className="text-xs text-muted-foreground">
        {!loggedIn
          ? "로그인하고 성인 인증을 마치면 볼 수 있어요."
          : !adultVerified
            ? "성인 인증을 마치면 볼 수 있어요."
            : "세이프티 설정에서 성인 콘텐츠 보기를 켜면 볼 수 있어요."}
      </p>
      <Button asChild size="lg" variant="outline">
        <Link href={loggedIn ? "/settings/safety" : "/login"}>{loggedIn ? "세이프티 설정" : "로그인"}</Link>
      </Button>
    </div>
  );
}
