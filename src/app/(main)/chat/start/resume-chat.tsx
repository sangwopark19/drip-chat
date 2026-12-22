"use client";

import { useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { startChat } from "../actions";

export function ResumeChat({ characterId, scenarioIndex, scenarioId, inviteWork }: { characterId: string; scenarioIndex: number; scenarioId: string; inviteWork?: string }) {
  const form = useRef<HTMLFormElement>(null);
  const measure = useRef<HTMLInputElement>(null);
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    // 방문 분석을 끈 브라우저의 체험은 광고 집계에 연결하지 않는다.
    if (measure.current && window.__dripAnalytics?.visit?.()) measure.current.value = "1";
    form.current?.requestSubmit();
  }, []);
  return (
    <form ref={form} action={startChat} className="mx-auto flex max-w-sm flex-col gap-4 p-6">
      <p role="status">선택한 장면을 열고 있어요.</p>
      <input type="hidden" name="characterId" value={characterId} />
      <input type="hidden" name="scenarioIndex" value={scenarioIndex} />
      <input type="hidden" name="scenarioId" value={scenarioId} />
      <input type="hidden" name="trials" value="1" />
      <input ref={measure} type="hidden" name="measure" />
      {inviteWork && <input type="hidden" name="inviteWork" value={inviteWork} />}
      <Button variant="outline" type="submit">대화방 열기</Button>
    </form>
  );
}
