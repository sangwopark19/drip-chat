"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Heart } from "lucide-react";
import { toast } from "sonner";
import { toggleLike } from "@/lib/actions/social";
import { cn } from "@/lib/utils";

/** 카드 위 좋아요(관심 캐릭터) 토글. 카드 링크와 겹치지 않도록 링크 바깥에 둔다 */
export function CardLikeToggle({
  characterId,
  name,
  initialLiked,
  className,
}: {
  characterId: string;
  name?: string;
  initialLiked: boolean;
  className?: string;
}) {
  const router = useRouter();
  const [liked, setLiked] = useState(initialLiked);
  const [pending, startTransition] = useTransition();

  const onClick = () => {
    const next = !liked;
    setLiked(next);
    startTransition(async () => {
      const res = await toggleLike(characterId);
      if (!res.ok) {
        setLiked(!next);
        if (res.error.includes("로그인")) router.push(`/login?next=${encodeURIComponent(window.location.pathname)}`);
        else toast.error(res.error);
        return;
      }
      setLiked(res.data.liked);
      toast.success(res.data.liked ? "관심 캐릭터에 담았어요" : "관심 캐릭터에서 뺐어요");
    });
  };

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={pending}
      aria-pressed={liked}
      aria-label={`${name ?? ""} ${liked ? "관심 캐릭터에서 빼기" : "관심 캐릭터에 담기"}`.trim()}
      className={cn(
        "flex size-10 items-center justify-center rounded-full bg-black/65 text-white backdrop-blur transition hover:bg-black/60 disabled:opacity-70",
        className,
      )}
    >
      <Heart className={cn("size-4", liked && "fill-rose-300 text-rose-300")} />
    </button>
  );
}
