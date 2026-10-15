"use client";

import { useState, useTransition } from "react";
import { CalendarCheck, Check, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { checkIn } from "@/app/(main)/points/actions";
import { Button } from "@/components/ui/button";
import { CHECKIN_REWARD, POINT_NAME } from "@/lib/config";

export function CheckinButton({ done: initialDone }: { done: boolean }) {
  const [done, setDone] = useState(initialDone);
  const [pending, startTransition] = useTransition();

  function onClick() {
    startTransition(async () => {
      const result = await checkIn();
      if (!result.ok) {
        toast.error(result.error);
        if (result.error.includes("이미")) setDone(true);
        return;
      }
      setDone(true);
      toast.success(`출석 완료! ${result.data.reward.toLocaleString()}${POINT_NAME}을 받았어요`);
    });
  }

  if (done) {
    return (
      <Button type="button" disabled className="h-10 rounded-xl bg-white/15 px-4 font-semibold text-white disabled:opacity-100">
        <Check /> 오늘 출석 완료
      </Button>
    );
  }
  return (
    <Button
      type="button"
      onClick={onClick}
      disabled={pending}
      className="h-10 rounded-xl bg-white px-4 font-semibold text-black shadow-lg shadow-black/20 hover:bg-white/90"
    >
      {pending ? <Loader2 className="animate-spin" /> : <CalendarCheck />}
      출석 체크 +{CHECKIN_REWARD}
      {POINT_NAME}
    </Button>
  );
}
