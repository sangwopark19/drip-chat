"use client";

import { createContext, useContext, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Loader2, Sparkles } from "lucide-react";
import { EditorTransport, useEditorRequest, type EditorRequest } from "./editor-request";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { storedIntroduction } from "@/lib/intro-design";
import type { CharacterDraft, DraftDetails } from "@/lib/validation/character";
import { generationTargetUnchanged } from "./generation-target";
import { ConfirmDialog } from "./confirm-dialog";

/**
 * 투킷 「✦ 자동 생성」 종류 (POST /api/characters/generate)
 * - profile: 이름·소개를 새로 쓴다 / systemPrompt: 상세 프롬프트 / details: 상세 정보 / scenario: 고른 시작 설정의 첫 상황·첫 대사
 */
export type GenerateKind = "profile" | "systemPrompt" | "details" | "scenario";

export type GenerateResult = {
  name?: string;
  description?: string;
  systemPrompt?: string;
  details?: DraftDetails;
  situation?: string;
  firstMessage?: string;
};

const CurrentDraft = createContext<() => CharacterDraft | null>(() => null);

/** 탭이 바뀌어 버튼이 사라져도 응답이 도착할 때 편집 중인 값을 확인한다. */
export function GenerationGuard({ draft, request, children }: { draft: CharacterDraft; request: EditorRequest; children: ReactNode }) {
  const current = useRef<CharacterDraft | null>(draft);
  useLayoutEffect(() => {
    current.current = draft;
    return () => { current.current = null; };
  }, [draft]);
  return <EditorTransport value={request}><CurrentDraft value={() => current.current}>{children}</CurrentDraft></EditorTransport>;
}

/** 생성에 필요한 정보만 보낸다 (이미지·로어북 제외). */
function generationContext(draft: CharacterDraft) {
  return {
    name: draft.name,
    description: storedIntroduction(draft).description,
    systemTemplate: draft.systemTemplate,
    ...(draft.chatSettings.game && { game: { goal: draft.chatSettings.game.goal, rules: draft.chatSettings.game.rules } }),
    systemPrompt: draft.systemPrompt,
    details: draft.details,
    tags: draft.tags,
    categoryId: draft.categoryId,
    isAdult: draft.isAdult,
    scenarios: draft.scenarios.map(({ title, situation, firstMessage, date, location }) => ({ title, situation, firstMessage, date, location })),
  };
}

/**
 * 「✦ 자동 생성」 버튼. 투킷처럼 확인 없이 바로 덮어쓴다(overwrite를 주면 먼저 묻는다).
 * 결과는 onResult로 넘기고, 적용은 호출한 쪽에서 한다.
 */
export function AiGenerateButton({
  kind,
  draft,
  scenarioIndex,
  overwrite = false,
  onResult,
  successMessage = "자동 생성했어요. 내용을 확인하고 다듬어 주세요",
  disabledReason,
  className,
  children = "자동 생성",
}: {
  kind: GenerateKind;
  draft: CharacterDraft;
  scenarioIndex?: number;
  /** true면 기존 내용을 덮어쓴다는 확인을 받는다 */
  overwrite?: boolean;
  onResult: (result: GenerateResult) => void;
  successMessage?: string;
  /** 값이 있으면 생성 대신 이 안내를 띄운다 (필수 정보 부족 등) */
  disabledReason?: string;
  className?: string;
  children?: ReactNode;
}) {
  const request = useEditorRequest();
  const readDraft = useContext(CurrentDraft);
  const [pending, setPending] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);

  async function run() {
    setPending(true);
    try {
      const res = await request("generate", { kind, scenarioIndex, draft: generationContext(draft) });
      const data = (await res.json().catch(() => ({}))) as GenerateResult & { error?: string };
      if (!res.ok) throw new Error(data.error ?? "자동 생성에 실패했어요");
      const latest = readDraft();
      if (!latest) return;
      if (!generationTargetUnchanged(draft, latest, kind, scenarioIndex)) {
        toast.info("생성 중에 내용이 바뀌어 직접 입력한 내용을 유지했어요.");
        return;
      }
      onResult(data);
      toast.success(successMessage);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "자동 생성에 실패했어요");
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
        className={cn("text-primary", className)}
      >
        {pending ? <Loader2 className="animate-spin" /> : <Sparkles />}
        {pending ? "생성 중…" : children}
      </Button>
      {overwrite && (
        <ConfirmDialog
          open={confirmOpen}
          onOpenChange={setConfirmOpen}
          title="자동 생성한 내용으로 바꿀까요?"
          description="지금 입력된 내용이 새로 생성한 내용으로 바뀌어요."
          confirmLabel="바꾸기"
          onConfirm={() => void run()}
        />
      )}
    </>
  );
}
