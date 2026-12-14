"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Heart } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { toggleLike } from "@/lib/actions/social";
import { compactNumber } from "@/lib/format";
import { cn } from "@/lib/utils";

export function LikeButton({
  characterId,
  initialLiked,
  initialCount,
  loggedIn,
}: {
  characterId: string;
  initialLiked: boolean;
  initialCount: number;
  loggedIn: boolean;
}) {
  const router = useRouter();
  const [liked, setLiked] = useState(initialLiked);
  const [count, setCount] = useState(initialCount);
  const [pending, startTransition] = useTransition();

  const onClick = () => {
    if (!loggedIn) return router.push(`/signup?next=/character/${characterId}`);
    const next = !liked;
    setLiked(next);
    setCount((c) => c + (next ? 1 : -1));
    startTransition(async () => {
      const res = await toggleLike(characterId);
      if (!res.ok) {
        setLiked(!next);
        setCount((c) => c + (next ? -1 : 1));
        toast.error(res.error);
        return;
      }
      setLiked(res.data.liked);
      setCount(res.data.likeCount);
    });
  };

  return (
    <Button
      variant="outline"
      onClick={onClick}
      disabled={pending}
      className="h-12 shrink-0 flex-col gap-0 rounded-xl px-4"
      aria-pressed={liked}
      aria-label="좋아요"
    >
      <Heart className={cn("size-5", liked && "fill-primary text-primary")} />
      <span className="text-[10px] text-muted-foreground">{compactNumber(count)}</span>
    </Button>
  );
}
