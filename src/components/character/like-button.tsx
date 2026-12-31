"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Heart } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { toggleLike } from "@/lib/actions/social";
import { useWorkPath } from "./start-chat-panel";
import { cn } from "@/lib/utils";

export function LikeButton({
  characterId,
  initialLiked,
  loggedIn,
  className,
}: {
  characterId: string;
  initialLiked: boolean;
  loggedIn: boolean;
  className?: string;
}) {
  const router = useRouter();
  const [liked, setLiked] = useState(initialLiked);
  const path = useWorkPath(characterId);
  const [pending, startTransition] = useTransition();

  const onClick = () => {
    if (!loggedIn) return router.push(`/signup?next=${encodeURIComponent(path)}`);
    const next = !liked;
    setLiked(next);
    startTransition(async () => {
      const res = await toggleLike(characterId);
      if (!res.ok) {
        setLiked(!next);
        toast.error(res.error);
        return;
      }
      setLiked(res.data.liked);
      router.refresh();
    });
  };

  return (
    <Button
      type="button"
      variant="outline"
      onClick={onClick}
      disabled={pending}
      className={cn("size-11 p-0", className)}
      aria-pressed={liked}
      aria-label="좋아요"
    >
      <Heart className={cn("size-5", liked && "fill-primary text-primary")} />
    </Button>
  );
}
