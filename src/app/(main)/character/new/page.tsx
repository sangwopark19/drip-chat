import { Suspense } from "react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { CharacterEditor } from "@/components/character-editor/character-editor";
import { EditorSkeleton } from "@/components/character-editor/editor-skeleton";
import { requireUser } from "@/lib/session";
import { emptyDraft, isEditorTab } from "@/lib/validation/character";
import { latestRestore, loadEditorData, loadSnapshot } from "./editor-data";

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
  const query = await searchParams;
  const tab = isEditorTab(query.tab) ? query.tab : undefined;

  // ?draft=<임시 저장 ID>: 그 내용으로 시작한다. 캐릭터에 딸린 내역이면 그 캐릭터 편집 화면에서 연다.
  const snapshot = query.draft ? await loadSnapshot(current.id, query.draft) : null;
  if (snapshot?.characterId) {
    redirect(`/character/${snapshot.characterId}/edit?draft=${String(query.draft)}${tab ? `&tab=${tab}` : ""}`);
  }

  const [data, restore] = await Promise.all([loadEditorData(current), snapshot ? null : latestRestore(current.id)]);
  return (
    <CharacterEditor
      mode="new"
      initialDraft={snapshot?.draft ?? emptyDraft()}
      savedDraft={snapshot ? emptyDraft() : undefined}
      initialTab={tab}
      restore={restore}
      {...data}
    />
  );
}
