"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";
import { AvatarImg } from "@/components/common/avatar-img";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { addComment, deleteComment } from "@/lib/actions/social";
import { relativeTime } from "@/lib/format";

type Comment = { id: string; content: string; createdAt: Date | string; userId: string; userName: string; userImage: string | null };

export function Comments({
  characterId,
  comments,
  viewerId,
  isAdmin,
}: {
  characterId: string;
  comments: Comment[];
  viewerId: string | null;
  isAdmin: boolean;
}) {
  const [text, setText] = useState("");
  const [pending, startTransition] = useTransition();

  const submit = () =>
    startTransition(async () => {
      const res = await addComment({ characterId, content: text });
      if (!res.ok) return void toast.error(res.error);
      setText("");
    });

  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-base font-semibold">
        댓글 <span className="text-muted-foreground">{comments.length}</span>
      </h2>
      {viewerId ? (
        <div className="flex flex-col gap-2">
          <Textarea
            value={text}
            onChange={(e) => setText(e.target.value.slice(0, 500))}
            placeholder="캐릭터에 대한 감상을 남겨 주세요"
            className="min-h-20"
          />
          <div className="flex items-center justify-between">
            <span className="text-xs text-muted-foreground">{text.length} / 500</span>
            <Button size="sm" onClick={submit} disabled={pending || !text.trim()}>
              등록
            </Button>
          </div>
        </div>
      ) : (
        <p className="rounded-xl bg-muted/50 p-4 text-sm text-muted-foreground">
          <Link href={`/login?next=/character/${characterId}`} className="font-medium text-primary">
            로그인
          </Link>
          하고 댓글을 남겨 보세요.
        </p>
      )}
      {comments.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted-foreground">첫 댓글을 남겨 주세요.</p>
      ) : (
        <ul className="flex flex-col divide-y divide-border">
          {comments.map((c) => (
            <li key={c.id} className="flex gap-3 py-3">
              <AvatarImg src={c.userImage} name={c.userName} className="size-8" />
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-2 text-xs">
                  <Link href={`/creator/${c.userId}`} className="font-semibold">
                    {c.userName}
                  </Link>
                  <span className="text-muted-foreground">{relativeTime(c.createdAt)}</span>
                </p>
                <p className="mt-1 whitespace-pre-wrap text-sm text-foreground/90">{c.content}</p>
              </div>
              {(c.userId === viewerId || isAdmin) && (
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-7 shrink-0"
                  aria-label="댓글 삭제"
                  disabled={pending}
                  onClick={() =>
                    startTransition(async () => {
                      const res = await deleteComment(c.id);
                      if (!res.ok) toast.error(res.error);
                    })
                  }
                >
                  <Trash2 className="size-3.5" />
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
