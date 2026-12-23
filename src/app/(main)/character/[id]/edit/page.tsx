import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CharacterEditorSession } from "@/components/character-editor/editor-session";
import { EditorSkeleton } from "@/components/character-editor/editor-skeleton";
import { getCharacter } from "@/lib/queries/characters";
import { creationView } from "@/lib/creation";
import { requireUser } from "@/lib/session";
import { draftFromCharacter, isAdultLocked } from "@/lib/validation/character";
import { contentVersion, editorTabFrom, exclusiveInfo, loadEditorData, loadSnapshot, pendingRevision } from "../../new/editor-data";

export const metadata: Metadata = { title: "작품 수정" };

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
  // 제작자와 관리자만 수정할 수 있다. 다른 사람에게는 존재 여부도 드러내지 않는다. 삭제한 캐릭터는 고칠 수 없다.
  if (!character || character.status === "deleted" || (character.creatorId !== current.id && current.role !== "admin")) notFound();

  const query = await searchParams;
  const published = character.status === "published";
  const [data, snapshot, revision, version] = await Promise.all([
    loadEditorData(current),
    query.draft ? loadSnapshot(current.id, query.draft) : null,
    published && !query.draft ? pendingRevision(character.id) : null,
    contentVersion(character),
  ]);
  const live = draftFromCharacter(character, snapshot?.draft.images ?? revision?.draft.images);

  return (
    <CharacterEditorSession
      // 같은 경로에서 다른 임시 저장 내역을 열면 새 편집 세션으로 (링크로 다시 들어올 때도 새로 시작한다, editor-session.tsx)
      sessionKey={snapshot && typeof query.draft === "string" ? query.draft : ""}
      mode="edit"
      characterId={character.id}
      previewMeta={{ creatorName: character.creator.name, chatCount: character.chatCount, isOfficial: character.isOfficial, publishedAt: character.publishedAt }}
      status={character.status}
      initialDraft={snapshot?.draft ?? live}
      savedDraft={snapshot ? live : undefined}
      initialTab={editorTabFrom(query.tab)}
      initialView={creationView(undefined, query.mode, editorTabFrom(query.tab))}
      updatedAt={version.toISOString()}
      review={{ status: character.reviewStatus, note: character.reviewNote }}
      exclusive={exclusiveInfo(character)}
      // 사이트가 성인 콘텐츠를 숨기는 동안에는 저장된 성인 캐릭터의 이용 대상도 잠근다(저장 액션과 같은 규칙)
      adultLocked={isAdultLocked(character, current.role) || (!current.adultContentVisible && character.isAdult)}
      revision={revision}
      {...data}
    />
  );
}
