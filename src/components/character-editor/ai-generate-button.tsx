"use client";

import { useState, type ReactNode } from "react";
import { Loader2, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import type { CharacterDetails } from "@/db/schema";
import type { CharacterDraft } from "@/lib/validation/character";
import { ConfirmDialog } from "./confirm-dialog";

export type GenerateKind = "description" | "systemPrompt" | "scenario" | "details";

export type GeneratedScenario = {
  title: string;
  situation: string;
  firstMessage: string;
  date: string;
  location: string;
  replySuggestions: string[];
};

export type GenerateResult = { text?: string; scenario?: GeneratedScenario; details?: CharacterDetails };

/** 생성에 필요한 정보만 보낸다 (이미지·로어북 제외). */
function generationContext(draft: CharacterDraft) {
  return {
    name: draft.name,
    description: draft.description,
    systemPrompt: draft.systemPrompt,
    details: draft.details,
    tags: draft.tags,
    targetGender: draft.targetGender,
    isAdult: draft.isAdult,
    scenarios: draft.scenarios.map(({ title, situation, firstMessage, date, location }) => ({
      title,
      situation,
      firstMessage,
      date,
      location,
    })),
  };
}

/**
 * "AI 자동 생성" 버튼. 이미 내용이 있으면 덮어쓸지 먼저 묻는다.
 * 결과는 onResult로 넘기고, 적용은 호출한 쪽에서 한다.
 */
export function AiGenerateButton({
  kind,
  draft,
  scenarioIndex,
  overwrite,
  onResult,
  successMessage = "AI가 초안을 작성했어요. 내용을 확인하고 다듬어 주세요",
  disabledReason,
  children,
}: {
  kind: GenerateKind;
  draft: CharacterDraft;
  scenarioIndex?: number;
  /** true면 기존 내용을 덮어쓴다는 확인을 받는다 */
  overwrite: boolean;
  onResult: (result: GenerateResult) => void;
  successMessage?: string;
  /** 값이 있으면 생성 대신 이 안내를 띄운다 (필수 정보 부족 등) */
  disabledReason?: string;
  children: ReactNode;
}) {
  const [pending, setPending] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);

  async function run() {
    setPending(true);
    try {
      const res = await fetch("/api/characters/generate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ kind, scenarioIndex, draft: generationContext(draft) }),
      });
      const data = (await res.json().catch(() => ({}))) as GenerateResult & { error?: string };
      if (!res.ok) throw new Error(data.error ?? "AI 생성에 실패했어요");
      onResult(data);
      toast.success(successMessage);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "AI 생성에 실패했어요");
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <Button
        type="button"
        variant="secondary"
        size="sm"
        disabled={pending}
        onClick={() => {
          if (disabledReason) return void toast.info(disabledReason);
          if (overwrite) setConfirmOpen(true);
          else void run();
        }}
        className="text-primary"
      >
        {pending ? <Loader2 className="animate-spin" /> : <Sparkles />}
        {pending ? "작성 중…" : children}
      </Button>
      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title="AI 초안으로 바꿀까요?"
        description="지금 입력된 내용이 AI가 새로 작성한 내용으로 바뀌어요."
        confirmLabel="바꾸기"
        onConfirm={() => void run()}
      />
    </>
  );
}
