"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { toggleFollow } from "@/lib/actions/social";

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
      size="lg"
      variant={following ? "secondary" : "outline"}
      disabled={pending}
      className={className}
      onClick={() => {
        // 상세 화면에서 누르므로 가입 뒤 그 캐릭터로 돌아온다 (가입 화면이 그 캐릭터를 함께 보여 준다).
        if (!loggedIn) return router.push(`/signup?next=${encodeURIComponent(window.location.pathname)}`);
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
