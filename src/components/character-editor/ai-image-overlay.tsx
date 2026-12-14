"use client";

import { createPortal } from "react-dom";
import { AiImageWorkspace } from "@/components/ai-image/workspace";
import { pairingFromTaxonomy } from "@/lib/pairing";
import { storedIntroduction } from "@/lib/intro-design";
import type { CharacterDraft, DraftDetails } from "@/lib/validation/character";
import type { EditorImageConfig } from "./types";

/** 이미지 프롬프트 자동 생성에 보낼 캐릭터 정보 (상세 정보 칩은 쉼표로 잇고, 외모가 적힌 상세 프롬프트 앞부분을 함께 보낸다) */
function suggestDetails(details: DraftDetails, systemPrompt: string): Record<string, string> {
  const joined = (list?: string[]) => (list ?? []).join(", ");
  const entries: [string, string][] = [
    ["info", details.info ?? ""],
    ["height", details.height ?? ""],
    ["weight", details.weight ?? ""],
    ["job", joined(details.jobs)],
    ["interests", joined(details.interestTags)],
    ["likes", joined(details.likeTags)],
    ["prompt", systemPrompt.trim().slice(0, 300)],
  ];
  return Object.fromEntries(entries.filter(([, v]) => v.trim()));
}

/**
 * 제작 화면의 「AI 생성」: 투킷처럼 AI 이미지 생성 화면을 연다. 제작 화면을 떠나지 않도록 그 위에 전체 화면으로 덮고,
 * 결과의 「에셋 추가」로 고른 이미지를 대표 이미지(main)·목록 썸네일(cover)·에셋(asset)으로 넣은 뒤 닫는다. 만든 이미지는 생성 기록·AI 라이브러리에 남는다.
 */
export function AiImageOverlay({
  mode,
  draft,
  characterId,
  config,
  emotion,
  onPick,
  onClose,
}: {
  mode: "main" | "cover" | "asset";
  draft: CharacterDraft;
  characterId?: string;
  config: EditorImageConfig;
  /** 에셋 자리의 감정·상황 (자동 생성 장면 힌트) */
  emotion?: string;
  onPick: (url: string) => void;
  onClose: () => void;
}) {
  // 사용자가 「AI 생성」을 누른 뒤에만 그리므로 서버 렌더링에서는 쓰이지 않는다.
  if (typeof document === "undefined") return null;
  return createPortal(
    <AiImageWorkspace
      config={config}
      target={{
        kind: "editor",
        mode,
        character: { name: draft.name, description: storedIntroduction(draft).description, details: suggestDetails(draft.details, draft.systemPrompt) },
        emotion,
        characterId,
        allowAdult: draft.isAdult,
        // GL 캐릭터는 여성 인물로 시작한다 (BL·HL 캐릭터는 남성)
        defaultGender: pairingFromTaxonomy(draft.categoryId, draft.tags) === "gl" ? "female" : undefined,
        onPick,
      }}
      onClose={onClose}
    />,
    document.body,
  );
}
