import { Suspense } from "react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ShieldCheck } from "lucide-react";
import { CharacterEditorSession } from "@/components/character-editor/editor-session";
import { EditorSkeleton } from "@/components/character-editor/editor-skeleton";
import { CreatorVerification } from "@/components/settings/creator-verification";
import { SettingsCard, SettingsPage } from "@/components/settings/settings-shell";
import { creationType, creationView, CREATION_LABELS } from "@/lib/creation";
import { emptyGame } from "@/lib/validation/game";
import { requireUser } from "@/lib/session";
import { emptyDraft } from "@/lib/validation/character";
import { editorTabFrom, latestRestore, loadEditorData, loadSnapshot } from "./editor-data";

export const metadata: Metadata = { title: "작품 만들기" };

export default function NewCharacterPage({ searchParams }: PageProps<"/character/new">) {
  return (
    <Suspense fallback={<EditorSkeleton />}>
      <NewCharacterEditor searchParams={searchParams} />
    </Suspense>
  );
}

async function NewCharacterEditor({ searchParams }: Pick<PageProps<"/character/new">, "searchParams">) {
  const query = await searchParams;
  const tab = editorTabFrom(query.tab);
  const type = query.draft ? undefined : creationType(query.type);
  const view = creationView(type, query.mode, tab);
  const params = new URLSearchParams();
  if (type) params.set("type", type);
  if (typeof query.draft === "string" && /^[0-9a-f-]{36}$/i.test(query.draft)) params.set("draft", query.draft);
  if (tab) params.set("tab", tab);
  if (query.mode === "advanced" || query.mode === "simple") params.set("mode", query.mode);
  const returnTo = `/character/new${params.size ? `?${params}` : ""}`;
  const current = await requireUser(returnTo);

  // ?draft=<임시 저장 ID>: 그 내용으로 시작한다. 캐릭터에 딸린 내역이면 그 캐릭터 편집 화면에서 연다.
  const snapshot = query.draft ? await loadSnapshot(current.id, query.draft) : null;
  if (snapshot?.characterId) {
    redirect(`/character/${snapshot.characterId}/edit?draft=${String(query.draft)}${tab ? `&tab=${tab}` : ""}`);
  }

  if (!current.canCreateCharacter) {
    return (
      <SettingsPage title={type ? CREATION_LABELS[type] : "캐릭터 만들기"} back={{ href: "/create", label: "만들기" }}>
        <SettingsCard
          title={
            <span className="flex items-center gap-2">
              <ShieldCheck aria-hidden className="size-5 shrink-0 text-primary" />
              제작자 본인인증
            </span>
          }
          description="첫 작품을 만들기 전에 한 번만 인증해 주세요. 현금 정산을 신청할 때도 이 인증을 사용해요."
        >
          <CreatorVerification returnTo={returnTo} result={query.verify} />
        </SettingsCard>
      </SettingsPage>
    );
  }

  const [data, restore] = await Promise.all([loadEditorData(current), snapshot || type ? null : latestRestore(current.id)]);
  const draft = snapshot?.draft ?? emptyDraft();
  if (type === "game") {
    draft.systemTemplate = "simulation";
    draft.chatSettings.game = emptyGame();
  }
  return (
    <CharacterEditorSession
      // 같은 경로에서 다른 임시 저장 내역을 열면 새 편집 세션으로 (링크로 다시 들어올 때도 새로 시작한다, editor-session.tsx)
      sessionKey={snapshot && typeof query.draft === "string" ? query.draft : ""}
      mode="new"
      initialDraft={draft}
      initialView={view}
      savedDraft={snapshot ? emptyDraft() : undefined}
      initialTab={tab}
      restore={restore}
      {...data}
    />
  );
}
