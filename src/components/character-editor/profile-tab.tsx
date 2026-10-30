"use client";

import { CHARACTER_DESCRIPTION_MAX, CHARACTER_NAME_MAX } from "@/lib/config";
import { AiGenerateButton } from "./ai-generate-button";
import { BoxedTextarea, boxedInputClass, InfoTip, InputBox, RequiredMark } from "./field";
import { MainImageField } from "./main-image-field";
import { hasProblem, type EditorImageConfig, type TabProps } from "./types";

/** 1. 프로필: 대표 이미지 + 이름·캐릭터 소개 카드 (투킷과 같다) */
export function ProfileTab({
  draft,
  update,
  problems,
  imageConfig,
  characterId,
}: TabProps & { imageConfig: EditorImageConfig; characterId?: string }) {
  return (
    <div className="flex flex-col gap-6">
      <MainImageField draft={draft} update={update} problems={problems} imageConfig={imageConfig} characterId={characterId} />

      <div className="flex flex-col gap-5 rounded-2xl border border-border bg-card/60 p-4">
        <div className="flex flex-col gap-2">
          <div className="flex flex-col gap-1">
            <label htmlFor="character-name" className="flex items-center gap-1 text-[15px] font-semibold">
              이름
              <RequiredMark />
            </label>
            <p className="text-xs text-muted-foreground">특수문자, 이모지를 포함할 수 있어요</p>
          </div>
          <InputBox count={draft.name.length} max={CHARACTER_NAME_MAX} invalid={hasProblem(problems, "name")}>
            <input
              id="character-name"
              value={draft.name}
              maxLength={CHARACTER_NAME_MAX}
              onChange={(e) => update({ name: e.target.value })}
              placeholder="캐릭터의 이름을 입력해 주세요"
              aria-invalid={hasProblem(problems, "name") || undefined}
              className={boxedInputClass()}
            />
          </InputBox>
        </div>

        <div className="flex flex-col gap-2">
          <span className="flex items-center gap-1">
            <label htmlFor="character-description" className="flex items-center gap-1 text-[15px] font-semibold">
              캐릭터 소개
              <RequiredMark />
            </label>
            <InfoTip>{"내용에 {{char}}를 쓰면 캐릭터의 이름으로 {{user}}를 쓰면 유저의 이름으로 대체됩니다."}</InfoTip>
          </span>
          <InputBox count={draft.description.length} max={CHARACTER_DESCRIPTION_MAX} invalid={hasProblem(problems, "description")}>
            <BoxedTextarea
              id="character-description"
              value={draft.description}
              maxLength={CHARACTER_DESCRIPTION_MAX}
              onChange={(e) => update({ description: e.target.value })}
              placeholder="캐릭터에 대한 소개를 간단하게 입력해 주세요"
              aria-invalid={hasProblem(problems, "description") || undefined}
              className="min-h-32"
            />
          </InputBox>
        </div>

        <div className="flex justify-end">
          <AiGenerateButton
            kind="profile"
            draft={draft}
            successMessage="이름과 소개를 자동 생성했어요"
            onResult={({ name, description }) => {
              update({
                ...(name ? { name: name.slice(0, CHARACTER_NAME_MAX) } : {}),
                ...(description ? { description: description.slice(0, CHARACTER_DESCRIPTION_MAX) } : {}),
              });
            }}
          />
        </div>
      </div>
    </div>
  );
}
