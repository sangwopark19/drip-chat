"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { deleteMySaju } from "@/lib/actions/fortune";
import type { FortuneView } from "@/lib/fortune/shared";
import type { ChatThread } from "./fortune-chat";
import { NightDialog } from "./night-dialog";
import { ResultSteps } from "./result-steps";

/** 저장한 내 사주 */
export function MySaju({ view, story, others }: { view: FortuneView; story: string | null; others: boolean }) {
  const router = useRouter();
  const [thread, setThread] = useState<ChatThread>({ pass: view.pass, used: view.turnsUsed, turns: [] });
  const [asking, setAsking] = useState(false);
  const [pending, start] = useTransition();
  function remove() {
    start(async () => {
      const result = await deleteMySaju().catch(() => null);
      if (!result?.ok) return void toast.error("지우지 못했어요. 다시 눌러 주세요.");
      toast.success("내 사주를 지웠어요");
    });
  }
  return (
    <ResultSteps reading={view.reading} member thread={thread} onThread={setThread} title="내 사주" next="/me/saju" story={story} others={others} onBack={() => router.push("/me")} onLeave={() => undefined}>
      <Button type="button" variant="ghost" onClick={() => setAsking(true)}>사주 삭제</Button>
      <NightDialog open={asking} onClose={() => setAsking(false)} title="내 사주를 지울까요?" description="저장한 태어난 시각과 운세 결과가 지워지고 되돌릴 수 없어요. 생년월일은 기본 프로필에 남아요.">
        <Button type="button" variant="destructive" size="lg" disabled={pending} onClick={remove}>지우기</Button>
        <Button type="button" variant="ghost" onClick={() => setAsking(false)}>그대로 두기</Button>
      </NightDialog>
    </ResultSteps>
  );
}
