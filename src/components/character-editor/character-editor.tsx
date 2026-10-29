"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Chat } from "@ai-sdk/react";
import { DefaultChatTransport, type UIMessage } from "ai";
import { ArrowLeft, ChevronRight, FileClock, FolderInput, Loader2, MessageCircle, MoreHorizontal, Save } from "lucide-react";
import { toast } from "sonner";
import { deleteCharacter, discardRevision, saveCharacter } from "@/app/(main)/character/actions";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { EXCLUSIVE_LOCK_DAYS } from "@/lib/config";
import { relativeTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import {
  checkDraft,
  EDITOR_TAB_LABELS,
  EDITOR_TABS,
  publishRequirements,
  withFreshIds,
  type CharacterDraft,
  type DraftProblem,
  type EditorTab,
} from "@/lib/validation/character";
import { AssetsTab } from "./assets-tab";
import { ConfirmDialog } from "./confirm-dialog";
import { DraftHistorySheet } from "./draft-history-sheet";
import { LorebookTab } from "./lorebook-tab";
import { LoadCharacterDialog } from "./my-character-dialogs";
import { PolicyDialog } from "./policy-dialog";
import { PreviewChat } from "./preview-chat";
import { ProfileTab } from "./profile-tab";
import { PublishTab, type ExclusiveInfo } from "./publish-tab";
import { ScenariosTab } from "./scenarios-tab";
import { SettingsTab } from "./settings-tab";
import type { DraftUpdate, EditorCategory, EditorImageConfig, EditorModel, EditorReview, EditorViewer } from "./types";

export type EditorRevision = { draftId: string; updatedAt: string; draft: CharacterDraft };
export type EditorRestore = { href: string; name: string; updatedAt: string };

export type CharacterEditorProps = {
  mode: "new" | "edit";
  /** 편집 중인 캐릭터 ID (새 캐릭터는 첫 저장 전까지 없음) */
  characterId?: string;
  /** draft | published */
  status?: string;
  initialDraft: CharacterDraft;
  /** initialDraft가 저장된 내용과 다르면(임시 저장 내역에서 불러옴 등) 저장된 내용 */
  savedDraft?: CharacterDraft;
  initialTab?: EditorTab;
  categories: EditorCategory[];
  models: EditorModel[];
  viewer: EditorViewer;
  imageConfig: EditorImageConfig;
  primaryTags: string[];
  review?: EditorReview;
  exclusive?: ExclusiveInfo;
  exclusiveBonusRate: number;
  /** 등록된 성인 캐릭터라 제작자가 성인 설정을 끌 수 없음 (isAdultLocked) */
  adultLocked?: boolean;
  /** 공개 중인 캐릭터에 남아 있는 수정 초안 */
  revision?: EditorRevision | null;
  /** 새로 만들기 진입 시 이어서 만들 수 있는 최근 임시 저장 */
  restore?: EditorRestore | null;
};

export function CharacterEditor({
  mode,
  characterId: initialId,
  status: initialStatus = "draft",
  initialDraft,
  savedDraft,
  initialTab = EDITOR_TABS[0],
  categories,
  models,
  viewer,
  imageConfig,
  primaryTags,
  review: initialReview = { status: "approved", note: "" },
  exclusive: initialExclusive = null,
  exclusiveBonusRate,
  adultLocked = false,
  revision,
  restore,
}: CharacterEditorProps) {
  const router = useRouter();
  const [draft, setDraft] = useState(initialDraft);
  const [tab, setTab] = useState<EditorTab>(initialTab);
  const [characterId, setCharacterId] = useState(initialId);
  const [status, setStatus] = useState(initialStatus);
  const [review, setReview] = useState(initialReview);
  const [exclusive, setExclusive] = useState<ExclusiveInfo>(initialExclusive);
  const [hasRevision, setHasRevision] = useState(Boolean(revision));
  const [saving, setSaving] = useState<"draft" | "publish" | null>(null);
  // 같은 프레임의 연속 클릭으로 캐릭터가 두 번 만들어지지 않게 막는다.
  const savingRef = useRef(false);
  const [savedJson, setSavedJson] = useState(() => JSON.stringify(savedDraft ?? initialDraft));
  const [scenarioTab, setScenarioTab] = useState(0);
  const [previewScenario, setPreviewScenario] = useState(0);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [loadOpen, setLoadOpen] = useState(false);
  const [confirmRepublish, setConfirmRepublish] = useState(false);
  const [revisionPrompt, setRevisionPrompt] = useState(Boolean(revision));
  const [restorePrompt, setRestorePrompt] = useState(Boolean(restore));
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
    url.searchParams.delete("draft");
    window.history.replaceState(null, "", url);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function showProblem(problem: DraftProblem) {
    changeTab(problem.tab);
    if (problem.tab === "scenarios" && problem.index !== undefined) setScenarioTab(problem.index);
    toast.error(problem.message);
  }

  function requestPublish() {
    // 심사 중인 캐릭터를 다시 등록하면 처음부터 다시 심사한다.
    if (published && review.status === "pending" && draft.visibility !== "private") setConfirmRepublish(true);
    else void save(true);
  }

  async function save(publish: boolean) {
    if (savingRef.current) return;
    const checked = checkDraft(draft, { publish });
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
      const { id, mode: saved, reviewStatus, exclusiveSince } = res.data;
      setCharacterId(id);
      setSavedJson(draftJson);
      if (saved === "revision") {
        setHasRevision(true);
        toast.success("수정 초안으로 저장했어요. '수정 및 등록'을 눌러야 공개 중인 캐릭터에 반영돼요");
        return;
      }
      if (!exclusiveSince) setExclusive(null);
      else if (exclusive?.since !== exclusiveSince) {
        const unlockAt = new Date(new Date(exclusiveSince).getTime() + EXCLUSIVE_LOCK_DAYS * 86_400_000).toISOString();
        setExclusive({ since: exclusiveSince, unlockAt, locked: true });
      }
      if (saved === "published") {
        setHasRevision(false);
        setReview({ status: reviewStatus, note: "" });
        setStatus("published");
        if (reviewStatus === "pending") {
          toast.success(published ? "수정 내용을 등록했어요. 심사가 끝나면 다시 공개돼요" : "캐릭터를 등록했어요! 심사가 끝나면 공개되고 알려 드릴게요");
        } else {
          toast.success(published ? "수정 내용을 등록했어요" : "캐릭터를 등록했어요!");
        }
        router.push(`/character/${id}`);
      } else {
        toast.success("임시 저장했어요");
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

  function continueRevision() {
    if (!revision) return;
    setDraft(revision.draft);
    setSavedJson(JSON.stringify(revision.draft));
    setRevisionPrompt(false);
  }

  function discardRevisionDraft() {
    setRevisionPrompt(false);
    if (!characterId) return;
    setHasRevision(false);
    void discardRevision(characterId).then((res) => {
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
      onOpenSettings={() => {
        onClose?.();
        changeTab(EDITOR_TABS[0]);
      }}
      onClose={onClose}
      className={onClose ? "h-full rounded-b-none" : "h-full"}
    />
  );

  const statusBadge = !characterId
    ? null
    : published
      ? review.status === "pending"
        ? { label: "심사 중", className: "bg-amber-500/15 text-amber-400" }
        : review.status === "rejected"
          ? { label: "반려됨", className: "bg-destructive/15 text-destructive" }
          : { label: "등록됨", className: "bg-primary/15 text-primary" }
      : { label: "임시 저장", className: "bg-secondary text-muted-foreground" };

  return (
    <Tabs value={tab} onValueChange={(v) => changeTab(v as EditorTab)} className="flex flex-1 flex-col gap-0">
      <div className="sticky top-[var(--header-height)] z-20 border-b border-border/60 bg-background/90 backdrop-blur-md">
        <div className="mx-auto flex h-14 w-full max-w-6xl items-center gap-2 px-3 sm:px-5">
          <Button type="button" variant="ghost" size="icon" onClick={() => (dirty ? setLeaveOpen(true) : leave())} aria-label="뒤로 가기">
            <ArrowLeft className="size-5" />
          </Button>
          <h1 className="truncate text-base font-semibold">{mode === "new" ? "캐릭터 제작" : "캐릭터 수정"}</h1>
          {statusBadge && (
            <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium", statusBadge.className)}>
              {statusBadge.label}
            </span>
          )}
          {published && hasRevision && (
            <span className="hidden shrink-0 rounded-full bg-sky-500/15 px-2 py-0.5 text-[11px] font-medium text-sky-400 sm:inline">
              수정 초안
            </span>
          )}
          {dirty && <span className="hidden text-xs text-muted-foreground lg:inline">저장하지 않은 변경 사항이 있어요</span>}
          <div className="ml-auto flex items-center gap-1.5">
            <Button type="button" variant="outline" size="sm" onClick={() => setPreviewOpen(true)} className="lg:hidden">
              <MessageCircle /> <span className="hidden sm:inline">채팅 테스트</span>
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button type="button" variant="ghost" size="icon-sm" aria-label="더 보기">
                  <MoreHorizontal />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={() => setHistoryOpen(true)}>
                  <FileClock /> 임시 저장 내역
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => setLoadOpen(true)}>
                  <FolderInput /> 캐릭터 불러오기
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <Button type="button" variant="secondary" size="sm" onClick={() => void save(false)} disabled={saving !== null}>
              {saving === "draft" ? <Loader2 className="animate-spin" /> : <Save />}
              임시 저장
            </Button>
          </div>
        </div>
        <div className="mx-auto w-full max-w-6xl overflow-x-auto px-3 scrollbar-none sm:px-5">
          <TabsList variant="line" className="h-10 w-max gap-3 group-data-horizontal/tabs:h-10">
            {EDITOR_TABS.map((t, i) => (
              <TabsTrigger key={t} value={t} className="flex-none px-1 text-[13px] group-data-horizontal/tabs:after:bottom-0 sm:text-sm">
                <span className="tabular-nums text-muted-foreground/70">{i + 1}</span>
                {EDITOR_TAB_LABELS[t]}
                {missingTabs.has(t) && <span className="size-1.5 rounded-full bg-primary" aria-label="등록에 필요한 항목이 남아 있어요" />}
              </TabsTrigger>
            ))}
          </TabsList>
        </div>
      </div>

      <div className="mx-auto grid w-full max-w-6xl flex-1 items-start gap-6 px-3 pb-8 pt-5 sm:px-5 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="min-w-0">
          {published && hasRevision && (
            <p className="mb-4 rounded-xl border border-sky-500/30 bg-sky-500/10 px-3.5 py-2.5 text-xs leading-relaxed text-sky-200">
              공개 중인 캐릭터라 임시 저장은 수정 초안으로만 남아요. 다른 사람에게 보이는 내용은 &lsquo;수정 및 등록&rsquo;을 눌러야
              바뀌어요.
            </p>
          )}
          <TabsContent value="profile">
            <ProfileTab draft={draft} update={update} imageConfig={imageConfig} characterId={characterId} />
          </TabsContent>
          <TabsContent value="settings">
            <SettingsTab draft={draft} update={update} />
          </TabsContent>
          <TabsContent value="assets">
            <AssetsTab draft={draft} update={update} imageConfig={imageConfig} characterId={characterId} />
          </TabsContent>
          <TabsContent value="scenarios">
            <ScenariosTab draft={draft} update={update} selected={scenarioTab} onSelect={setScenarioTab} />
          </TabsContent>
          <TabsContent value="lorebook">
            <LorebookTab draft={draft} update={update} characterId={characterId} />
          </TabsContent>
          <TabsContent value="publish">
            <PublishTab
              draft={draft}
              update={update}
              categories={categories}
              models={models}
              viewer={viewer}
              primaryTags={primaryTags}
              review={review}
              published={published}
              exclusive={exclusive}
              exclusiveBonusRate={exclusiveBonusRate}
              adultLocked={adultLocked}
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
          {/* 마지막 단계 전에는 '다음'을 주 버튼으로 둔다. 등록하기를 다음 단계로 오해해 누르면
              빠진 항목이 있는 단계로 끌려가서 헷갈렸다(2026-10-28 테스터 피드백). */}
          <div className="ml-auto flex gap-2">
            <Button
              type="button"
              variant={nextTab ? "outline" : "default"}
              onClick={requestPublish}
              disabled={saving !== null}
              className={cn("h-10 px-4", !nextTab && "bg-brand px-5 font-semibold text-white hover:brightness-110")}
            >
              {saving === "publish" && <Loader2 className="animate-spin" />}
              {published ? "수정 및 등록" : "등록하기"}
            </Button>
            {nextTab && (
              <Button
                type="button"
                onClick={() => changeTab(nextTab)}
                className="bg-brand h-10 px-5 font-semibold text-white hover:brightness-110"
              >
                다음 <ChevronRight />
              </Button>
            )}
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

      <DraftHistorySheet open={historyOpen} onOpenChange={setHistoryOpen} characterId={characterId} onLoad={setDraft} />
      <LoadCharacterDialog
        open={loadOpen}
        onOpenChange={setLoadOpen}
        excludeId={characterId}
        // 드립 온리 잠금은 지금 캐릭터의 설정을 그대로 둔다.
        onLoad={(loaded) => setDraft((d) => ({ ...withFreshIds(loaded), isExclusive: d.isExclusive }))}
      />

      <ConfirmDialog
        open={leaveOpen}
        onOpenChange={setLeaveOpen}
        title="저장하지 않고 나갈까요?"
        description="저장하지 않은 변경 사항은 사라져요. 나중에 이어서 만들려면 먼저 임시 저장해 주세요."
        confirmLabel="나가기"
        destructive
        onConfirm={leave}
      />
      <ConfirmDialog
        open={confirmRepublish}
        onOpenChange={setConfirmRepublish}
        title="심사 중인 캐릭터를 다시 등록할까요?"
        description="수정한 내용으로 처음부터 다시 심사해요. 심사가 끝날 때까지 다른 사람에게는 보이지 않아요."
        confirmLabel="다시 등록"
        onConfirm={() => void save(true)}
      />

      <AlertDialog open={revisionPrompt} onOpenChange={setRevisionPrompt}>
        <AlertDialogContent size="sm">
          <AlertDialogHeader>
            <AlertDialogTitle>수정하던 초안이 있어요</AlertDialogTitle>
            <AlertDialogDescription>
              {revision ? `${relativeTime(revision.updatedAt)} 저장한 수정 초안을 이어서 고칠까요?` : ""} 처음부터 고치면 공개 중인 내용을
              불러와요.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={discardRevisionDraft}>처음부터 수정</AlertDialogCancel>
            <AlertDialogAction onClick={continueRevision}>이어서 수정</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={restorePrompt} onOpenChange={setRestorePrompt}>
        <AlertDialogContent size="sm">
          <AlertDialogHeader>
            <AlertDialogTitle>임시 저장한 캐릭터가 있어요</AlertDialogTitle>
            <AlertDialogDescription>
              {restore ? `'${restore.name.trim() || "이름 없는 캐릭터"}' (${relativeTime(restore.updatedAt)} 저장)` : ""}을 이어서
              만들까요?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>새로 만들기</AlertDialogCancel>
            <AlertDialogAction onClick={() => restore && router.push(restore.href)}>이어서 만들기</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <PolicyDialog onLeave={leave} />
    </Tabs>
  );
}
