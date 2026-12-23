"use client";

import type { ReactNode } from "react";
import { AiGenerateButton } from "./ai-generate-button";
import { IdeaDialog } from "./idea-dialog";
import { IntroField } from "./intro-field";
import { MainImageField } from "./main-image-field";
import { isCustomTemplate } from "@/lib/system-template";
import { patchOpening } from "./simple-draft";
import { SimpleFields } from "./simple-fields";
import type { EditorImageConfig, TabProps } from "./types";

type SimpleProps = TabProps & {
  imageConfig: EditorImageConfig;
  characterId?: string;
  active: number;
  onActiveChange: (index: number) => void;
  children?: ReactNode;
};

export function SimpleEditor({ imageConfig, characterId, ...props }: SimpleProps) {
  const { draft, active, update, problems } = props;
  const index = Math.min(Math.max(0, active), Math.max(0, draft.scenarios.length - 1));
  const scene = draft.scenarios[index];
  return (
    <SimpleFields {...props}
      imageField={<MainImageField draft={draft} update={update} problems={problems} imageConfig={imageConfig} characterId={characterId} />}
      introField={draft.introFormat !== "plain" && <IntroField draft={draft} update={update} problems={problems} />}
      idea={<IdeaDialog draft={draft} update={update} />}
      writePrompt={!isCustomTemplate(draft.systemTemplate) && (
              <AiGenerateButton kind="systemPrompt" draft={draft} overwrite={Boolean(draft.systemPrompt.trim())}
                disabledReason={!draft.name.trim() && !draft.description.trim() ? "이름이나 작품 소개를 먼저 적어 주세요." : undefined}
                onResult={({ systemPrompt }) => { if (systemPrompt) update({ systemPrompt }); }}>
                AI로 설정 쓰기
              </AiGenerateButton>
            )}
      writeOpening={scene && (
            <AiGenerateButton kind="scenario" draft={draft} scenarioIndex={index} className="h-9 self-end"
              overwrite={Boolean(scene.situation.trim() || scene.firstMessage.trim())}
              disabledReason={!draft.description.trim() && !draft.systemPrompt.trim() ? "작품 소개나 AI 설정을 먼저 적어 주세요." : undefined}
              successMessage="첫 상황과 첫 대사를 만들었어요. 공개할 내용을 확인해 주세요."
              onResult={({ situation, firstMessage }) => { if (situation && firstMessage) update(d => patchOpening(d, scene.id, { situation, firstMessage })); }}>
              AI로 첫 장면 쓰기
            </AiGenerateButton>
      )}
    />
  );
}
