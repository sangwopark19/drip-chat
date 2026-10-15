import { Suspense } from "react";
import type { Metadata } from "next";
import { CharacterEditor } from "@/components/character-editor/character-editor";
import { EditorSkeleton } from "@/components/character-editor/editor-skeleton";
import { listEnabledModels } from "@/lib/ai/models";
import { listCategories } from "@/lib/queries/characters";
import { requireUser } from "@/lib/session";
import { emptyDraft, isEditorTab } from "@/lib/validation/character";

export const metadata: Metadata = { title: "캐릭터 제작" };

export default function NewCharacterPage({ searchParams }: PageProps<"/character/new">) {
  return (
    <Suspense fallback={<EditorSkeleton />}>
      <NewCharacterEditor searchParams={searchParams} />
    </Suspense>
  );
}

async function NewCharacterEditor({ searchParams }: Pick<PageProps<"/character/new">, "searchParams">) {
  const current = await requireUser("/character/new");
  const [categories, models, query] = await Promise.all([listCategories(), listEnabledModels(), searchParams]);
  return (
    <CharacterEditor
      mode="new"
      initialDraft={emptyDraft()}
      initialTab={isEditorTab(query.tab) ? query.tab : undefined}
      categories={categories.map(({ id, name }) => ({ id, name }))}
      models={models.map(({ id, name, description, tier, cost }) => ({ id, name, description, tier, cost }))}
      viewer={{ name: current.name, adultVerified: current.adultVerified }}
    />
  );
}
