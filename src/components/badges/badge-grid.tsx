"use client";

import { useOptimistic, useTransition } from "react";
import { Check, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { setRepresentativeBadge } from "@/lib/actions/badges";
import { formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { BadgeView } from "./user-badge";

export type BadgeItem = BadgeView & { earnedAt: Date | null };

/** 배지 목록: 획득한 배지는 대표로 설정할 수 있고, 미획득 배지는 흐리게 조건만 보여 준다 */
export function BadgeGrid({ badges, representative }: { badges: BadgeItem[]; representative: string | null }) {
  const [current, setCurrent] = useOptimistic(representative);
  const [pending, startTransition] = useTransition();

  const choose = (id: string | null) =>
    startTransition(async () => {
      setCurrent(id);
      const res = await setRepresentativeBadge(id);
      if (!res.ok) return void toast.error(res.error);
      toast.success(id ? "대표 배지를 바꿨어요" : "대표 배지를 해제했어요");
    });

  return (
    <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
      {badges.map((b) => {
        const earned = Boolean(b.earnedAt);
        const selected = current === b.id;
        return (
          <li
            key={b.id}
            className={cn(
              "flex flex-col items-center gap-2 rounded-card border border-border/70 bg-card p-4 text-center",
              selected && "border-primary/60 bg-primary/10",
              !earned && "border-dashed bg-transparent",
            )}
          >
            <span aria-hidden className={cn("text-4xl", !earned && "opacity-60 grayscale")}>
              {b.emoji}
            </span>
            <div className="flex min-w-0 flex-col gap-0.5">
              <p className={cn("text-sm font-semibold", !earned && "text-muted-foreground")}>{b.name}</p>
              <p className="text-xs leading-relaxed text-muted-foreground">{b.description}</p>
            </div>
            {earned ? (
              <>
                <p className="text-xs text-muted-foreground">{formatDate(b.earnedAt)} 획득</p>
                <Button
                  size="lg"
                  variant={selected ? "secondary" : "outline"}
                  className="mt-auto w-full"
                  disabled={pending}
                  onClick={() => choose(selected ? null : b.id)}
                >
                  {pending && selected ? <Loader2 className="animate-spin" /> : selected ? <Check /> : null}
                  {selected ? "대표 해제" : "대표로 설정"}
                </Button>
              </>
            ) : (
              <p className="mt-auto text-xs font-medium text-muted-foreground">아직 받지 않았어요</p>
            )}
          </li>
        );
      })}
    </ul>
  );
}
