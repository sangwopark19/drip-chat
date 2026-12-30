"use client";

import { useOptimistic, useTransition } from "react";
import { Check, Loader2, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { toggleFollow } from "@/lib/actions/social";
import { cn } from "@/lib/utils";

export function FollowButton({ creatorId, following, className }: { creatorId: string; following: boolean; className?: string }) {
  const [optimistic, setOptimistic] = useOptimistic(following);
  const [pending, startTransition] = useTransition();

  function onClick() {
    startTransition(async () => {
      setOptimistic(!optimistic);
      const result = await toggleFollow(creatorId);
      if (!result.ok) toast.error(result.error);
    });
  }

  return (
    <Button
      type="button"
      onClick={onClick}
      disabled={pending}
      aria-pressed={optimistic}
      variant={optimistic ? "outline" : "default"}
      className={cn("min-h-11 rounded-full px-4 font-semibold", !optimistic && "bg-primary text-primary-foreground", className)}
    >
      {pending ? <Loader2 className="animate-spin" /> : optimistic ? <Check /> : <UserPlus />}
      {optimistic ? "팔로잉" : "팔로우"}
    </Button>
  );
}
