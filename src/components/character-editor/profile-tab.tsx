"use client";

import { Textarea } from "@/components/ui/textarea";
import { CHARACTER_DESCRIPTION_MAX } from "@/lib/config";
import { hasAnyDetail } from "@/lib/validation/character";
import { AiGenerateButton } from "./ai-generate-button";
import { Field, Section } from "./field";
import { MainImageField } from "./main-image-field";
import type { EditorImageConfig, TabProps } from "./types";

export function ProfileTab({
  draft,
  update,
  imageConfig,
  characterId,
}: TabProps & { imageConfig: EditorImageConfig; characterId?: string }) {
  return (
    <div className="flex flex-col gap-4">
      <Section
        title="프로필"
        description="목록과 프로필에 보이는 캐릭터의 첫인상이에요. AI로 만들면 앞에서 쓴 캐릭터 설정을 바탕으로 이미지 프롬프트와 소개를 써 줘요."
      >
        <div className="grid gap-5 sm:grid-cols-[180px_minmax(0,1fr)]">
          <MainImageField draft={draft} update={update} imageConfig={imageConfig} characterId={characterId} />

          <div className="flex min-w-0 flex-col gap-5">
            <Field
              label="캐릭터 소개"
              htmlFor="character-description"
              required
              count={draft.description.length}
              max={CHARACTER_DESCRIPTION_MAX}
              hint="어떤 캐릭터인지, 대화하면 어떤 이야기가 펼쳐지는지 알려 주세요."
              action={
                <AiGenerateButton
                  kind="description"
                  draft={draft}
                  overwrite={Boolean(draft.description.trim())}
                  disabledReason={
                    !draft.name.trim() || (!draft.systemPrompt.trim() && !hasAnyDetail(draft.details))
                      ? "1단계 캐릭터 설정을 먼저 채우면 그 내용으로 소개를 써 드려요"
                      : undefined
                  }
                  onResult={({ text }) => {
                    if (text) update({ description: text.slice(0, CHARACTER_DESCRIPTION_MAX) });
                  }}
                >
                  AI 자동 생성
                </AiGenerateButton>
              }
            >
              <Textarea
                id="character-description"
                value={draft.description}
                maxLength={CHARACTER_DESCRIPTION_MAX}
                onChange={(e) => update({ description: e.target.value })}
                placeholder="예: 비 오는 날마다 같은 정류장에서 마주치는 이웃. 오늘은 우산이 하나뿐이다."
                className="min-h-36"
              />
            </Field>
          </div>
        </div>
      </Section>
    </div>
  );
}
