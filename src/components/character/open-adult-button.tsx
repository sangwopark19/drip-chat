"use client";

import { useTransition } from "react";
import { ArrowRight, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { updateShowAdult } from "@/app/(main)/me/actions";
import { Button } from "@/components/ui/button";

/** 성인 인증을 마쳤지만 성인작 보기를 꺼 둔 회원이 잠금 화면에서 켜고 그 자리에서 연다. */
export function OpenAdultButton() {
  const [pending, startTransition] = useTransition();

  function open() {
    startTransition(async () => {
      const result = await updateShowAdult(true);
      if (!result.ok) return void toast.error(result.error);
      // 바뀐 연령 필터로 페이지 전체를 새로 읽어 잠긴 화면의 캐시를 남기지 않는다.
      window.location.reload();
    });
  }

  return (
    <Button type="button" disabled={pending} onClick={open} className="mt-1 h-12 w-full font-semibold">
      성인작 보기 켜고 바로 보기{pending ? <Loader2 className="animate-spin" /> : <ArrowRight />}
    </Button>
  );
}
