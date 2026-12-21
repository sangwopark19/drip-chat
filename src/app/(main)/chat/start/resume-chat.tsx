"use client";

import { useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { startChat } from "../actions";

export function ResumeChat({ characterId, scenarioIndex, scenarioId, inviteWork }: { characterId: string; scenarioIndex: number; scenarioId: string; inviteWork?: string }) {
  const form = useRef<HTMLFormElement>(null);
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    form.current?.requestSubmit();
  }, []);
  return (
    <form ref={form} action={startChat} className="mx-auto flex max-w-sm flex-col gap-4 p-6">
      <p role="status">선택한 장면을 열고 있어요.</p>
      <input type="hidden" name="characterId" value={characterId} />
      <input type="hidden" name="scenarioIndex" value={scenarioIndex} />
      <input type="hidden" name="scenarioId" value={scenarioId} />
      {inviteWork && <input type="hidden" name="inviteWork" value={inviteWork} />}
      <Button variant="outline" type="submit">대화방 열기</Button>
    </form>
  );
}
