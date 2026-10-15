import type { CharacterDraft } from "@/lib/validation/character";

export type EditorCategory = { id: string; name: string };

export type EditorModel = {
  id: string;
  name: string;
  description: string;
  tier: string;
  cost: number;
};

export type EditorViewer = { name: string; adultVerified: boolean };

export type DraftUpdate = Partial<CharacterDraft> | ((draft: CharacterDraft) => Partial<CharacterDraft>);

export type TabProps = {
  draft: CharacterDraft;
  update: (update: DraftUpdate) => void;
};
