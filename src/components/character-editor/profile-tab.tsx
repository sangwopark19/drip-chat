"use client";

import { useState } from "react";
import { ChevronDown, ImagePlus } from "lucide-react";
import { QUOTE_MAX, QUOTE_MIN } from "@/lib/home-quote";
import { CoverChoices, type CoverSelection } from "./cover-choices";
import { CHARACTER_DESCRIPTION_MAX, CHARACTER_NAME_MAX, CHARACTER_TAGLINE_MAX } from "@/lib/config";
import { AiGenerateButton } from "./ai-generate-button";
import { CoverImageField } from "./cover-image-field";
import { IntroField } from "./intro-field";
import { boxedInputClass, InfoTip, InputBox, RequiredMark } from "./field";
import { MainImageField } from "./main-image-field";
import { hasProblem, type EditorImageConfig, type TabProps } from "./types";

/** 대표 대사를 고르는 규칙. lib/home-quote.ts의 openingLine과 같은 순서·길이 기준이다 */
const QUOTE_RULE = [
  "대표 대사는 이 순서로 골라요.",
  "1. 작품 소개 안에서 따옴표(\"…\", '…', 「…」, 『…』)로 묶은 말 중 처음 나오는 것",
  "2. 없으면 시작 설정 1번 첫 대사의 큰따옴표(\"…\", 「…」, 『…』) 대사",
  "",
  `${QUOTE_MIN}자보다 짧은 말과 {{user}}가 든 말은 건너뛰어요. ${QUOTE_MAX}자가 넘으면 앞 문장부터 ${QUOTE_MAX}자 안에 들어가는 만큼만 보여요.`,
].join("\n");

/** 1. 대표 이미지와 표지를 따로 편집한다. 목록 카드는 PublicPreview에서 실제 홈과 같은 폭으로 본다. */
export function ProfileTab({
  draft,
  selection,
  update,
  problems,
  imageConfig,
  characterId,
}: TabProps & { imageConfig: EditorImageConfig; characterId?: string; selection: CoverSelection }) {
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
      <div className="flex flex-col gap-5 border-t pt-5">
        <div className="flex flex-col gap-2">
          <div className="flex flex-col gap-1">
            <label htmlFor="character-name" className="flex items-center gap-1 text-[15px] font-semibold">
              {draft.chatSettings.game ? "게임 제목" : "캐릭터 이름"}
              <RequiredMark />
            </label>
          </div>
          <InputBox count={draft.name.length} max={CHARACTER_NAME_MAX} invalid={hasProblem(problems, "name")}>
            <input
              id="character-name"
              value={draft.name}
              maxLength={CHARACTER_NAME_MAX}
              onChange={(e) => update({ name: e.target.value })}
              placeholder={draft.chatSettings.game ? "게임 제목을 입력해 주세요" : "캐릭터의 이름을 입력해 주세요"}
              aria-invalid={hasProblem(problems, "name") || undefined}
              className={boxedInputClass()}
            />
          </InputBox>
        </div>

        <div className="flex flex-col gap-2">
          <div className="flex flex-col gap-1">
            <label htmlFor="character-tagline" className="text-[15px] font-semibold">
              한 줄 소개 (선택)
            </label>
            <p className="text-xs leading-relaxed text-muted-foreground">
              상세에서 이름 아래에 보여요. 비워 두면 작품 소개 첫 문단을 사용해요.
            </p>
          </div>
          <InputBox count={draft.tagline.length} max={CHARACTER_TAGLINE_MAX} invalid={hasProblem(problems, "tagline")}>
            <input
              id="character-tagline"
              value={draft.tagline}
              maxLength={CHARACTER_TAGLINE_MAX}
              onChange={(e) => update({ tagline: e.target.value })}
              placeholder="예) 계약 결혼 3년 차, 남편이 달라졌다"
              aria-invalid={hasProblem(problems, "tagline") || undefined}
              className={boxedInputClass()}
            />
          </InputBox>
        </div>

        <div className="flex flex-col gap-2">
          <span className="flex items-center gap-1">
            <label htmlFor="character-description" className="flex items-center gap-1 text-[15px] font-semibold">
              작품 소개
              <RequiredMark />
            </label>
            <InfoTip>{"공개 화면에서 {{char}}는 작품 이름으로, {{user}}는 ‘당신’으로 보여요."}</InfoTip>
          </span>
          <p className="text-xs leading-relaxed text-muted-foreground">
            독자에게만 공개하며 대화용 AI에 전달하지 않아요. 따옴표 안의 말은 상세에서 대표 대사로 보일 수 있어요.
            <InfoTip label="대표 대사 고르는 규칙" className="-my-1 ml-0.5 align-middle">
              {QUOTE_RULE}
            </InfoTip>
          </p>
          <IntroField draft={draft} update={update} problems={problems} />
        </div>

        <div className="flex justify-end">
          <AiGenerateButton
            kind="profile"
            overwrite={Boolean(draft.description.trim())}
            draft={draft}
            successMessage="이름과 소개를 자동 생성했어요"
            onResult={({ name, description }) => {
              update({
                ...(name ? { name: name.slice(0, CHARACTER_NAME_MAX) } : {}),
                ...(description ? { introFormat: "plain", description: description.slice(0, CHARACTER_DESCRIPTION_MAX) } : {}),
              });
            }}
          />
        </div>
      </div>
    </div>
  );
}
