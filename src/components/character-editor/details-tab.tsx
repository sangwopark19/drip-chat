"use client";

import Link from "next/link";
import { WorldLinkField } from "@/components/worlds/world-link-field";
import { DetailsFields } from "./details-fields";
import type { TabProps } from "./types";

export function DetailsTab({ characterId, ...props }: TabProps & { onOpenCast: () => void; characterId?: string }) {
  return (
    <DetailsFields {...props} allowDesign
      guideline={<Link href="/policy/character-creation" target="_blank" className="font-medium text-foreground underline underline-offset-2">제작 가이드라인</Link>}
      world={<WorldLinkField worldId={props.draft.worldId} onChange={worldId => props.update({ worldId })} characterId={characterId} />}
    />
  );
}
