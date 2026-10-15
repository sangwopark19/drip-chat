import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CharacterEditor } from "@/components/character-editor/character-editor";
import { EditorSkeleton } from "@/components/character-editor/editor-skeleton";
import { listEnabledModels } from "@/lib/ai/models";
import { getCharacter, listCategories } from "@/lib/queries/characters";
import { requireUser } from "@/lib/session";
import { draftFromCharacter, isEditorTab } from "@/lib/validation/character";

export const metadata: Metadata = { title: "캐릭터 수정" };

export default function EditCharacterPage({ params, searchParams }: PageProps<"/character/[id]/edit">) {
  return (
    <Suspense fallback={<EditorSkeleton />}>
      <EditCharacterEditor params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function EditCharacterEditor({ params, searchParams }: PageProps<"/character/[id]/edit">) {
  const { id } = await params;
  const current = await requireUser(`/character/${id}/edit`);
  const character = await getCharacter(id);
  // 제작자와 관리자만 수정할 수 있다. 다른 사람에게는 존재 여부도 드러내지 않는다.
  if (!character || (character.creatorId !== current.id && current.role !== "admin")) notFound();

  const [categories, models, query] = await Promise.all([listCategories(), listEnabledModels(), searchParams]);
  return (
    <CharacterEditor
      mode="edit"
      characterId={character.id}
      status={character.status}
      initialDraft={draftFromCharacter(character)}
      initialTab={isEditorTab(query.tab) ? query.tab : undefined}
      categories={categories.map(({ id: categoryId, name }) => ({ id: categoryId, name }))}
      models={models.map(({ id: modelId, name, description, tier, cost }) => ({ id: modelId, name, description, tier, cost }))}
      viewer={{ name: current.name, adultVerified: current.adultVerified }}
    />
  );
}
