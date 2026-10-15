"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { toggleFollow } from "@/lib/actions/social";
import { cn } from "@/lib/utils";

export function FollowButton({
  creatorId,
  initialFollowing,
  loggedIn,
  className,
}: {
  creatorId: string;
  initialFollowing: boolean;
  loggedIn: boolean;
  className?: string;
}) {
  const router = useRouter();
  const [following, setFollowing] = useState(initialFollowing);
  const [pending, startTransition] = useTransition();
  return (
    <Button
      size="sm"
      variant={following ? "secondary" : "default"}
      disabled={pending}
      className={cn("h-7 rounded-full px-3 text-xs", !following && "bg-brand text-white", className)}
      onClick={() => {
        if (!loggedIn) return router.push(`/login?next=/creator/${creatorId}`);
        startTransition(async () => {
          const res = await toggleFollow(creatorId);
          if (!res.ok) return void toast.error(res.error);
          setFollowing(res.data.following);
        });
      }}
    >
      {following ? "팔로잉" : "팔로우"}
    </Button>
  );
}
