"use client";

import type { ReactNode } from "react";
import { AssistedFields } from "./assisted-fields";
import { IntroField } from "./intro-field";
import { MainImageField } from "./main-image-field";
import type { EditorImageConfig, TabProps } from "./types";

type SimpleProps = TabProps & {
  imageConfig: EditorImageConfig;
  characterId?: string;
  introNote?: ReactNode;
  active: number;
  onActiveChange: (index: number) => void;
  children?: ReactNode;
};

export function SimpleEditor({ imageConfig, characterId, ...props }: SimpleProps) {
  const { draft, update, problems } = props;
  return (
    <AssistedFields {...props}
      imageField={<MainImageField draft={draft} update={update} problems={problems} imageConfig={imageConfig} characterId={characterId} />}
      introField={draft.introFormat !== "plain" && <IntroField draft={draft} update={update} problems={problems} />}
    />
  );
}
