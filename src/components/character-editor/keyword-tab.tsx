"use client";

import { listMyCharacterOptions, getMyLorebook } from "@/app/(main)/character/actions";
import { KeywordFields } from "./keyword-fields";
import type { TabProps } from "./types";

const library = { list: listMyCharacterOptions, read: getMyLorebook };

export function KeywordTab(props: TabProps & { characterId?: string; scope?: "work" | "world" }) {
  return <KeywordFields {...props} library={library} />;
}
