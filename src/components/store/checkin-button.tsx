"use client";

import { useState, useTransition } from "react";
import { CalendarCheck, Check, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { checkIn } from "@/lib/actions/rewards";
import { POINT_NAME } from "@/lib/config";
import { cn } from "@/lib/utils";

/**
 * 한 번에 받는 출석. 홈·마이·상점이 함께 쓴다. reward는 오늘 받을 크라운이고, 받을 것이 없으면 null이라 아무것도 그리지 않는다.
 * 받고 나면 버튼 대신 실제로 받은 수를 같은 자리에 보인다. track은 방문 분석 이벤트 이름이다.
 * next를 켜면(상점) 이미 받은 날에도 자리를 비우지 않고 다음에 받을 수 있는 때를 적는다.
 */
export function CheckinButton({ reward, track, primary, next, className }: {
  reward: number | null; track: string; primary?: boolean; next?: boolean; className?: string;
}) {
  const [received, setReceived] = useState<number | null>(null);
  const [pending, startTransition] = useTransition();

  if (received !== null || (reward === null && next)) {
    return (
      <p role="status" className={cn("flex min-h-11 shrink-0 flex-wrap items-center justify-center gap-x-1.5 px-2 text-sub font-bold", className, next && !primary && "justify-start px-0 max-sm:px-0")}>
        <Check aria-hidden className="size-4 text-primary" />
        {received === null ? "오늘 출석 완료" : `출석 완료 · +${received.toLocaleString()}${POINT_NAME}`}
        {next && <span className="font-normal text-muted-foreground">다음 출석은 내일 0시부터</span>}
      </p>
    );
  }
  if (reward === null) return null;
  return (
    <Button type="button" size="lg" variant={primary ? "default" : "outline"} disabled={pending} data-track={track} className={className}
      onClick={() => startTransition(async () => {
        const result = await checkIn();
        if (!result.ok) return void toast.error(result.error);
        startTransition(() => setReceived(result.data.reward));
      })}>
      {pending ? <Loader2 aria-hidden className="motion-safe:animate-spin" /> : <CalendarCheck aria-hidden />}
      출석하고 {reward.toLocaleString()}{POINT_NAME} 받기
    </Button>
  );
}
