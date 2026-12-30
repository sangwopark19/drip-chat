"use client";

import Link from "next/link";
import { WorldLinkField } from "@/components/worlds/world-link-field";
import { DetailsFields } from "./details-fields";
import type { TabProps } from "./types";

export function DetailsTab({ characterId, ...props }: TabProps & { onOpenCast: () => void; characterId?: string }) {
  return (
    <DetailsFields {...props} allowDesign
      guideline={<Link href="/policy/character-creation" target="_blank" className="font-medium text-foreground underline underline-offset-2">제작 가이드라인</Link>}
      world={
        // 세계관 부품은 다른 화면과 함께 써서, 이 화면에서만 작은 링크와 버튼의 누름 자리를 44px로 넓힌다.
        <div className="[&_[data-size=sm]]:h-11 [&_a]:inline-flex [&_a]:min-h-11 [&_a]:items-center">
          <WorldLinkField worldId={props.draft.worldId} onChange={worldId => props.update({ worldId })} characterId={characterId} />
        </div>
      }
    />
  );
}
