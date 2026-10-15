"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Chat } from "@ai-sdk/react";
import { DefaultChatTransport, type UIMessage } from "ai";
import { ArrowLeft, ChevronRight, Loader2, MessageCircle, Save } from "lucide-react";
import { toast } from "sonner";
import { deleteCharacter, saveCharacter } from "@/app/(main)/character/actions";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  checkDraft,
  EDITOR_TAB_LABELS,
  EDITOR_TABS,
  publishRequirements,
  type CharacterDraft,
  type DraftProblem,
  type EditorTab,
} from "@/lib/validation/character";
import { AssetsTab } from "./assets-tab";
import { ConfirmDialog } from "./confirm-dialog";
import { LorebookTab } from "./lorebook-tab";
import { PolicyDialog } from "./policy-dialog";
import { PreviewChat } from "./preview-chat";
import { ProfileTab } from "./profile-tab";
import { PublishTab } from "./publish-tab";
import { ScenariosTab } from "./scenarios-tab";
import { SettingsTab } from "./settings-tab";
import type { DraftUpdate, EditorCategory, EditorModel, EditorViewer } from "./types";

export type CharacterEditorProps = {
  mode: "new" | "edit";
  /** 편집 중인 캐릭터 ID (새 캐릭터는 첫 저장 전까지 없음) */
  characterId?: string;
  /** draft | published */
  status?: string;
  initialDraft: CharacterDraft;
  initialTab?: EditorTab;
  categories: EditorCategory[];
  models: EditorModel[];
  viewer: EditorViewer;
};

export function CharacterEditor({
  mode,
  characterId: initialId,
  status: initialStatus = "draft",
  initialDraft,
  initialTab = "profile",
  categories,
  models,
  viewer,
}: CharacterEditorProps) {
  const router = useRouter();
  const [draft, setDraft] = useState(initialDraft);
  const [tab, setTab] = useState<EditorTab>(initialTab);
  const [characterId, setCharacterId] = useState(initialId);
  const [status, setStatus] = useState(initialStatus);
  const [saving, setSaving] = useState<"draft" | "publish" | null>(null);
  // 같은 프레임의 연속 클릭으로 캐릭터가 두 번 만들어지지 않게 막는다.
  const savingRef = useRef(false);
  const [savedJson, setSavedJson] = useState(() => JSON.stringify(initialDraft));
  const [scenarioTab, setScenarioTab] = useState(0);
  const [previewScenario, setPreviewScenario] = useState(0);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [deleting, startDeleting] = useTransition();

  const draftJson = useMemo(() => JSON.stringify(draft), [draft]);
  const dirty = draftJson !== savedJson;
  const published = status === "published";
  const previewIndex = Math.min(previewScenario, Math.max(draft.scenarios.length - 1, 0));
  const missingTabs = useMemo(() => new Set(publishRequirements(draft).map((p) => p.tab)), [draft]);
  const tabIndex = EDITOR_TABS.indexOf(tab);
  const nextTab = EDITOR_TABS[tabIndex + 1];

  const update = useCallback((u: DraftUpdate) => {
    setDraft((d) => ({ ...d, ...(typeof u === "function" ? u(d) : u) }));
  }, []);

  // 채팅 테스트: 최신 초안은 PreviewChat이 보낼 때마다 요청 body로 넘긴다.
  const [chat] = useState(
    () =>
      new Chat<UIMessage>({
        transport: new DefaultChatTransport({
          api: "/api/characters/preview",
          prepareSendMessagesRequest: ({ messages, body }) => ({
            body: { messages, draft: body?.draft, scenarioIndex: body?.scenarioIndex },
          }),
        }),
      }),
  );

  // 저장하지 않은 변경 사항이 있으면 새로고침·창 닫기 전에 확인한다.
  useEffect(() => {
    if (!dirty) return;
    const handler = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [dirty]);

  function changeTab(next: EditorTab) {
    setTab(next);
    const url = new URL(window.location.href);
    url.searchParams.set("tab", next);
    window.history.replaceState(null, "", url);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function showProblem(problem: DraftProblem) {
    changeTab(problem.tab);
    if (problem.tab === "scenarios" && problem.index !== undefined) setScenarioTab(problem.index);
    toast.error(problem.message);
  }

  async function save(publish: boolean) {
    if (savingRef.current) return;
    // 공개 중인 캐릭터는 임시 저장이어도 바로 반영되므로 등록 조건을 함께 확인한다.
    const checked = checkDraft(draft, { publish: publish || published });
    if (!checked.ok) {
      showProblem(checked);
      return;
    }
    savingRef.current = true;
    setSaving(publish ? "publish" : "draft");
    try {
      const res = await saveCharacter(draft, { publish, id: characterId });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      const id = res.data.id;
      setCharacterId(id);
      setSavedJson(draftJson);
      if (publish) {
        toast.success(published ? "수정 내용을 저장했어요" : "캐릭터를 등록했어요!");
        setStatus("published");
        router.push(`/character/${id}`);
      } else {
        toast.success(published ? "저장했어요" : "임시 저장했어요");
        if (!characterId) router.replace(`/character/${id}/edit?tab=${tab}`);
      }
    } catch {
      toast.error("저장하지 못했어요. 잠시 후 다시 시도해 주세요");
    } finally {
      savingRef.current = false;
      setSaving(null);
    }
  }

  function leave() {
    if (window.history.length > 1) router.back();
    else router.push("/");
  }

  // 삭제에 성공하면 서버 액션이 redirect하고, 그 예외는 transition을 통해 Next 라우터가 처리한다.
  function handleDelete() {
    if (!characterId) return;
    startDeleting(async () => {
      const res = await deleteCharacter(characterId, { redirectTo: "/my/characters" });
      if (!res.ok) toast.error(res.error);
    });
  }

  const preview = (onClose?: () => void) => (
    <PreviewChat
      chat={chat}
      draft={draft}
      scenarioIndex={previewIndex}
      onScenarioChange={setPreviewScenario}
      userName={viewer.name}
      onClose={onClose}
      className={onClose ? "h-full rounded-b-none" : "h-full"}
    />
  );

  return (
    <Tabs value={tab} onValueChange={(v) => changeTab(v as EditorTab)} className="flex flex-1 flex-col gap-0">
      <div className="sticky top-[var(--header-height)] z-20 border-b border-border/60 bg-background/90 backdrop-blur-md">
        <div className="mx-auto flex h-14 w-full max-w-6xl items-center gap-2 px-3 sm:px-5">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={() => (dirty ? setLeaveOpen(true) : leave())}
            aria-label="뒤로 가기"
          >
            <ArrowLeft className="size-5" />
          </Button>
          <h1 className="truncate text-base font-semibold">{mode === "new" ? "캐릭터 제작" : "캐릭터 수정"}</h1>
          {characterId && (
            <span
              className={
                published
                  ? "shrink-0 rounded-full bg-primary/15 px-2 py-0.5 text-[11px] font-medium text-primary"
                  : "shrink-0 rounded-full bg-secondary px-2 py-0.5 text-[11px] font-medium text-muted-foreground"
              }
            >
              {published ? "등록됨" : "임시 저장"}
            </span>
          )}
          {dirty && <span className="hidden text-xs text-muted-foreground sm:inline">저장하지 않은 변경 사항이 있어요</span>}
          <div className="ml-auto flex items-center gap-1.5">
            <Button type="button" variant="outline" size="sm" onClick={() => setPreviewOpen(true)} className="lg:hidden">
              <MessageCircle /> 채팅 테스트
            </Button>
            <Button type="button" variant="secondary" size="sm" onClick={() => void save(false)} disabled={saving !== null}>
              {saving === "draft" ? <Loader2 className="animate-spin" /> : <Save />}
              {published ? "저장" : "임시 저장"}
            </Button>
          </div>
        </div>
        <div className="mx-auto w-full max-w-6xl overflow-x-auto px-3 scrollbar-none sm:px-5">
          <TabsList variant="line" className="h-10 w-max gap-3 group-data-horizontal/tabs:h-10">
            {EDITOR_TABS.map((t, i) => (
              <TabsTrigger
                key={t}
                value={t}
                className="flex-none px-1 text-[13px] group-data-horizontal/tabs:after:bottom-0 sm:text-sm"
              >
                <span className="tabular-nums text-muted-foreground/70">{i + 1}</span>
                {EDITOR_TAB_LABELS[t]}
                {missingTabs.has(t) && (
                  <span className="size-1.5 rounded-full bg-primary" aria-label="등록에 필요한 항목이 남아 있어요" />
                )}
              </TabsTrigger>
            ))}
          </TabsList>
        </div>
      </div>

      <div className="mx-auto grid w-full max-w-6xl flex-1 items-start gap-6 px-3 pb-8 pt-5 sm:px-5 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="min-w-0">
          <TabsContent value="profile">
            <ProfileTab draft={draft} update={update} />
          </TabsContent>
          <TabsContent value="settings">
            <SettingsTab draft={draft} update={update} />
          </TabsContent>
          <TabsContent value="assets">
            <AssetsTab draft={draft} update={update} />
          </TabsContent>
          <TabsContent value="scenarios">
            <ScenariosTab draft={draft} update={update} selected={scenarioTab} onSelect={setScenarioTab} />
          </TabsContent>
          <TabsContent value="lorebook">
            <LorebookTab draft={draft} update={update} />
          </TabsContent>
          <TabsContent value="publish">
            <PublishTab
              draft={draft}
              update={update}
              categories={categories}
              models={models}
              viewer={viewer}
              onDelete={mode === "edit" && characterId ? handleDelete : undefined}
              deleting={deleting}
            />
          </TabsContent>
        </div>
        <aside className="sticky top-[calc(var(--header-height)+7.5rem)] hidden h-[calc(100dvh-var(--header-height)-13.5rem)] min-h-[26rem] lg:block">
          {preview()}
        </aside>
      </div>

      <div className="sticky bottom-0 z-20 border-t border-border/60 bg-background/90 pb-[env(safe-area-inset-bottom)] backdrop-blur-md">
        <div className="mx-auto flex h-16 w-full max-w-6xl items-center gap-2 px-3 sm:px-5">
          <p className="hidden text-xs text-muted-foreground sm:block">
            {tabIndex + 1} / {EDITOR_TABS.length} · {EDITOR_TAB_LABELS[tab]}
          </p>
          <div className="ml-auto flex gap-2">
            {nextTab && (
              <Button type="button" variant="outline" onClick={() => changeTab(nextTab)} className="h-10 px-4">
                다음 <ChevronRight />
              </Button>
            )}
            <Button
              type="button"
              onClick={() => void save(true)}
              disabled={saving !== null}
              className="bg-brand h-10 px-5 font-semibold text-white hover:brightness-110"
            >
              {saving === "publish" && <Loader2 className="animate-spin" />}
              {published ? "수정 완료" : "등록하기"}
            </Button>
          </div>
        </div>
      </div>

      <Sheet open={previewOpen} onOpenChange={setPreviewOpen}>
        <SheetContent
          side="bottom"
          showCloseButton={false}
          aria-describedby={undefined}
          className="h-[88dvh] gap-0 rounded-t-2xl border-none bg-transparent p-0 lg:hidden"
        >
          <SheetTitle className="sr-only">채팅 테스트</SheetTitle>
          {preview(() => setPreviewOpen(false))}
        </SheetContent>
      </Sheet>

      <ConfirmDialog
        open={leaveOpen}
        onOpenChange={setLeaveOpen}
        title="저장하지 않고 나갈까요?"
        description="저장하지 않은 변경 사항은 사라져요."
        confirmLabel="나가기"
        destructive
        onConfirm={leave}
      />
      <PolicyDialog onLeave={leave} />
    </Tabs>
  );
}
