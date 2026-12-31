"use client";

import { useState, type ReactNode } from "react";
import { ChevronDown, ImagePlus } from "lucide-react";
import { CoverChoices, type CoverSelection } from "./cover-choices";
import { CoverImageField } from "./cover-image-field";
import { IntroField } from "./intro-field";
import { ProfileFields } from "./profile-fields";
import { MainImageField } from "./main-image-field";
import { hasProblem, type EditorImageConfig, type TabProps } from "./types";

/** 1. 대표 이미지와 표지를 따로 편집한다. 목록 카드는 PublicPreview에서 실제 홈과 같은 폭으로 본다. */
export function ProfileTab({
  draft,
  selection,
  update,
  problems,
  imageConfig,
  characterId,
  introNote,
}: TabProps & { imageConfig: EditorImageConfig; characterId?: string; selection: CoverSelection; introNote?: ReactNode }) {
  const [imagesOpen, setImagesOpen] = useState(!draft.images.length);
  const imageProblem = hasProblem(problems, "image") || hasProblem(problems, "coverImage");
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3">
        <CoverChoices draft={draft} selection={selection} />
        <details className="group rounded-xl border border-border bg-card"
          open={imagesOpen || imageProblem} onToggle={e => setImagesOpen(e.currentTarget.open)}>
          <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 px-3 py-2 text-sm font-semibold">
            <ImagePlus className="size-4 shrink-0 text-primary" /> 이미지 업로드와 구도 조정
            <ChevronDown className="ml-auto size-4 shrink-0 group-open:rotate-180" />
          </summary>
          <div className="grid gap-6 border-t p-3 sm:grid-cols-2 sm:p-4">
            <MainImageField draft={draft} update={update} problems={problems} imageConfig={imageConfig} characterId={characterId} />
            <CoverImageField draft={draft} update={update} problems={problems} imageConfig={imageConfig} characterId={characterId} />
          </div>
        </details>
      </div>
      <ProfileFields draft={draft} update={update} problems={problems} intro={<>{introNote}<IntroField draft={draft} update={update} problems={problems} /></>} />
    </div>
  );
}
