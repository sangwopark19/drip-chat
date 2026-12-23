"use client";

import { GenerationGuard } from "./ai-generate-button";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { Chat } from "@ai-sdk/react";
import { DefaultChatTransport } from "ai";
import { AlertCircle, ArrowLeft, EllipsisVertical, Eye, FileClock, FolderInput, Loader2, MessageCircle } from "lucide-react";
import { toast } from "sonner";
import { discardRevision, saveCharacter } from "@/app/(main)/character/actions";
import { releaseEditorUploads } from "@/lib/actions/uploads";
import { HideAppHeader } from "@/components/layout/hide-app-header";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import { CREATOR_COMMAND_LIMITS } from "@/lib/chat-commands";
import { introLimit, storedIntroduction } from "@/lib/intro-design";
import { CHARACTER_AI_SUMMARY_MAX, EXCLUSIVE_LOCK_DAYS } from "@/lib/config";
import { currentCrops } from "@/lib/image-crop";
import { dropStaleFaces } from "@/lib/face-frame";
import { characterFileUrls } from "@/lib/character-files";
import { homeSerif } from "@/lib/fonts";
import { cn } from "@/lib/utils";
import {
  changedFields,
  checkDraft,
  EDIT_LAST_TAB_LABEL,
  EDITOR_TAB_LABELS,
  EDITOR_TABS,
  isEditorTab,
  isEmptyCommand,
  newDraftId,
  isEmptyKeywordBook,
  isEmptyScenario,
  publishRequirements,
  withFreshIds,
  type CharacterDraft,
  type DraftProblem,
  type EditorTab,
} from "@/lib/validation/character";
import type { DeviceUpload } from "./filename-suggestions";
import { AssetTab, dismissAssetUndo } from "./asset-tab";
import { PlaceholderNotice } from "./placeholder-notice";
import { CastTab } from "./cast-tab";
import { ConfirmDialog } from "./confirm-dialog";
import { CreationGuide } from "./creation-guide";
import type { GuideStep } from "./creation-steps";
import { CREATION_LABELS, simpleSection } from "@/lib/creation";
import { GameSettings } from "./game-settings";
import { SimpleEditor } from "./simple-editor";
import { DetailsTab } from "./details-tab";
import { DraftHistoryDialog } from "./draft-history-dialog";
import { problemTarget } from "./problem-target";
import { EditorTabBar } from "./editor-tab-bar";
import { KeywordTab } from "./keyword-tab";
import { LeaveDialog } from "./leave-dialog";
import { LoadCharacterDialog } from "./my-character-dialogs";
import { OtherTab, type ExclusiveInfo } from "./other-tab";
import { PolicyDialog } from "./policy-dialog";
import type { PreviewMeta } from "./public-preview-data";
import type { PreviewOptions } from "./scene-plan";
import { PreviewChat, type PreviewMessage } from "./preview-chat";
import { useCoverSelection } from "./cover-choices";
import { ProfileTab } from "./profile-tab";
import { RegisterReviewDialog } from "./register-review-dialog";
import { RestoreDialog, RevisionDialog } from "./restore-dialogs";
import { TransferGuide, rememberTransfer } from "./transfer-guide";
import { StartTab } from "./start-tab";
import type { DraftUpdate, EditorCategory, EditorImageConfig, EditorModel, EditorReview, EditorViewer } from "./types";
import { UpdateVersionDialog, type UpdateNote } from "./update-version-dialog";

const TransferImport = dynamic(() => import("./transfer-import").then(m => m.TransferImport), {
  loading: () => <p className="py-6 text-sm text-muted-foreground">이식 도구를 준비하고 있어요…</p>,
});

const PublicPreview = dynamic(() => import("./public-preview"), {
  loading: () => <p className="p-4 text-sm text-muted-foreground">미리보기 준비 중…</p>,
});

/** 아래 고정 「다음」·「완료」 (앱의 다른 주 버튼과 같은 브랜드 색, 막대는 얇게) */
const NEXT_BUTTON = "h-11 w-full rounded-xl text-[15px] font-semibold";

// 가이드를 닫는 순간에도 Radix가 이전 탭을 잠시 유지한다. 실제 등록 탭에서만 기본 모델을 자동으로 넣는다.
function ignoreGuideUpdate() {}

export type EditorRevision = { draftId: string; updatedAt: string; draft: CharacterDraft };
export type EditorRestore = { href: string; name: string; updatedAt: string };

export type CharacterEditorProps = {
  /**
   * 들어온 주소 (/character/new · /character/[id]/edit). 제목·마지막 탭 이름·나가기 문구는 공개 여부로 정한다:
   * 임시 저장한 새 캐릭터는 수정 주소로 열려도 투킷처럼 아직 「캐릭터 제작」이다.
   */
  mode: "new" | "edit";
  /** 편집 중인 캐릭터 ID (새 캐릭터는 첫 저장 전까지 없음) */
  characterId?: string;
  /** draft | published */
  status?: string;
  initialDraft: CharacterDraft;
  previewMeta?: PreviewMeta;
  /** initialDraft가 저장된 내용과 다르면(임시 저장 내역에서 불러옴 등) 저장된 내용 */
  savedDraft?: CharacterDraft;
  initialTab?: EditorTab;
  initialView?: "advanced" | "simple" | "transfer";
  /** 동시 수정 확인용 내용 버전 (saveCharacter의 baseUpdatedAt) */
  updatedAt?: string;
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

/** 탭마다 입력 내용을 문자열로 묶는다. 저장 실패로 남겨 둔 문제는 그 탭 내용이 바뀌면 지운다 */
function tabSlice(d: CharacterDraft, tab: EditorTab) {
  switch (tab) {
    case "profile":
      return JSON.stringify([d.name, d.tagline, d.description, d.introFormat, d.images[0]?.url, d.coverImage]);
    case "details":
      return JSON.stringify([d.systemTemplate, d.systemPrompt, d.aiSummary, d.details, d.chatSettings.statusWindow, d.chatSettings.game, d.worldId]);
    case "cast":
      // 이름·별명은 캐릭터 이름과 겹치면 안 되므로 캐릭터 이름도 함께 본다.
      return JSON.stringify([d.cast, d.name]);
    case "asset":
      return JSON.stringify(d.images);
    case "start":
      return JSON.stringify(d.scenarios);
    case "keyword":
      return JSON.stringify([d.keywordBooks, d.chatSettings.lorebookMax, d.chatSettings.prioritizeUserKeywords]);
    case "other":
      return JSON.stringify([d.categoryId, d.tags, d.visibility, d.isAdult, d.recommendedModel, d.chatSettings.modelConfig, d.isExclusive]);
  }
}

function tabSlices(d: CharacterDraft) {
  return Object.fromEntries(EDITOR_TABS.map((t) => [t, tabSlice(d, t)])) as Record<EditorTab, string>;
}

const panelQuery = "(min-width: 64rem)";
function subscribePanel(listener: () => void) {
  const query = window.matchMedia(panelQuery);
  query.addEventListener("change", listener);
  return () => query.removeEventListener("change", listener);
}

/** 감정을 고르지 않은 에셋처럼 스키마에서 난 문제에도 입력칸 표시 위치를 붙인다 */
function withField(problems: DraftProblem[], d: CharacterDraft): DraftProblem[] {
  return problems.map((p) =>
    !p.field && p.tab === "asset" && p.index !== undefined && !d.images[p.index]?.emotion.trim() ? { ...p, field: "emotion" } : p,
  );
}

/**
 * 「완료」를 한 번 누른 뒤 보여 줄 문제: 지금 초안의 스키마 문제 + 필수 항목.
 * 저장할 때 버리는 빈 추가 시작 설정·빈 로어북은 빼고, 목록 번호는 화면 순서 그대로 둔다.
 */
function liveProblems(d: CharacterDraft): DraftProblem[] {
  const parsed = checkDraft(d, { publish: false });
  const schema = parsed.ok ? [] : parsed.problems;
  const required = publishRequirements(d).filter((p) => {
    if (p.index === undefined) return true;
    if (p.tab === "start") return p.index === 0 || !d.scenarios[p.index] || !isEmptyScenario(d.scenarios[p.index]);
    if (p.tab === "keyword") return !d.keywordBooks[p.index] || !isEmptyKeywordBook(d.keywordBooks[p.index]);
    return true;
  });
  return withField([...schema, ...required], d);
}

/** 서버가 돌려준 problems (형식이 맞는 것만) */
function problemsOf(value: unknown): DraftProblem[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (p): p is DraftProblem =>
      Boolean(p) && typeof p === "object" && isEditorTab((p as DraftProblem).tab) && typeof (p as DraftProblem).message === "string",
  );
}

/** 비교용: 검증·정리한 초안 (저장되는 모양과 같게) */
function normalized(d: CharacterDraft) {
  const checked = checkDraft(d, { publish: false });
  return checked.ok ? checked.data : d;
}

export function CharacterEditor({
  characterId: initialId,
  status: initialStatus = "draft",
  initialDraft,
  previewMeta,
  savedDraft,
  initialTab = EDITOR_TABS[0],
  initialView = "advanced",
  updatedAt,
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
  const [selectedTab, setTab] = useState<EditorTab>(initialTab);
  const [view, setView] = useState(initialView);
  const [importDirty, setImportDirty] = useState(false);
  const [gameExpanded, setGameExpanded] = useState(false);
  const [tour, setTour] = useState<GuideStep | null>(null);
  // 가이드가 가리키는 화면은 편집 중인 모드와 탭 위에 잠시만 표시한다.
  const tab = tour?.tab ?? selectedTab;
  const simple = tour ? !!tour.simple : view === "simple";
  const isGame = Boolean(draft.chatSettings.game);
  const [keywordVisited, setKeywordVisited] = useState(initialTab === "keyword");
  const [characterId, setCharacterId] = useState(initialId);
  const [status, setStatus] = useState(initialStatus);
  const [review, setReview] = useState(initialReview);
  const [exclusive, setExclusive] = useState<ExclusiveInfo>(initialExclusive);
  const [hasRevision, setHasRevision] = useState(Boolean(revision));
  const [baseUpdatedAt, setBaseUpdatedAt] = useState(updatedAt);
  /** 공개 중인 내용 (수정 등록의 바뀐 항목 비교 기준) */
  const [baseline, setBaseline] = useState(() => savedDraft ?? initialDraft);
  const [saving, setSaving] = useState<"draft" | "publish" | null>(null);
  // 같은 프레임의 연속 클릭으로 캐릭터가 두 번 만들어지지 않게 막는다.
  const savingRef = useRef(false);
  const [savedJson, setSavedJson] = useState(() => JSON.stringify(savedDraft ?? initialDraft));
  const [scenarioIndex, setScenarioIndex] = useState(0);
  const [previewSettings, setPreviewSettings] = useState<PreviewOptions & { sceneId?: string }>({});
  /** 「완료」를 한 번 눌렀는지 (그 뒤로는 필수 항목을 입력하는 대로 다시 계산해 표시한다) */
  const [attempted, setAttempted] = useState(false);
  /** 임시 저장 검사·서버가 돌려준 문제. 해당 탭 내용이 바뀌면 사라진다 */
  const [pinned, setPinned] = useState<{ problems: DraftProblem[]; slices: Record<EditorTab, string> } | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [publicOpen, setPublicOpen] = useState(initialTab === "profile");
  const wide = useSyncExternalStore(subscribePanel, () => window.matchMedia(panelQuery).matches, () => false);
  const form = useRef<HTMLDivElement>(null);
  // 브라우저 메모리에서만 파일명을 보관한다. 초안·저장 내역·채팅 테스트에 넣지 않는다.
  const [deviceUploads, setDeviceUploads] = useState<DeviceUpload[]>([]);
  const [publicSheet, setPublicSheet] = useState(false);
  const [shortcut, setShortcut] = useState<{
    from: EditorTab; scroll: number; created?: string; restore: (() => void) | null;
  } | null>(null);
  const returnTo = useRef<(() => void) | null>(null);

  // 포인터가 버튼으로 초점을 옮기기 전에 선택 영역과 입력칸 내부 스크롤을 기억한다.
  function rememberSelection() {
    const field = document.activeElement;
    returnTo.current = null;
    if (!(field instanceof HTMLTextAreaElement || field instanceof HTMLInputElement)) return;
    const { selectionStart, selectionEnd, selectionDirection, scrollTop, scrollLeft, value } = field;
    returnTo.current = () => {
      if (!field.isConnected || field.value !== value || selectionStart === null || selectionEnd === null) return;
      field.focus({ preventScroll: true });
      field.setSelectionRange(selectionStart, selectionEnd, selectionDirection ?? undefined);
      field.scrollTop = scrollTop;
      field.scrollLeft = scrollLeft;
    };
  }

  function closePanel() {
    setPublicOpen(false);
    returnTo.current?.();
    returnTo.current = null;
  }
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [loadOpen, setLoadOpen] = useState(false);
  const [registerOpen, setRegisterOpen] = useState(false);
  const [updateOpen, setUpdateOpen] = useState(false);
  const [confirmRepublish, setConfirmRepublish] = useState(false);
  const [revisionPrompt, setRevisionPrompt] = useState(Boolean(revision));
  const [restorePrompt, setRestorePrompt] = useState(Boolean(restore));

  /** 이번 편집에서 초안에 한 번이라도 들어 있던 이미지·썸네일 주소 (저장 뒤 뺀 이미지의 업로드 한도를 돌려줄 후보) */
  const seenImagesRef = useRef(new Set<string>());
  /** 지금 초안의 이미지·썸네일 주소 (저장 중에 새로 넣은 이미지는 돌려주지 않게) */
  const currentImagesRef = useRef(characterFileUrls(draft));
  useEffect(() => {
    const urls = characterFileUrls({ images: draft.images, coverImage: draft.coverImage, imageCrops: draft.imageCrops });
    currentImagesRef.current = urls;
    for (const url of urls) seenImagesRef.current.add(url);
  }, [draft.images, draft.coverImage, draft.imageCrops]);

  const migrationId = initialId ?? initialDraft.scenarios[0]?.id;
  useEffect(() => {
    if (!draft.introMigrated || revisionPrompt) return;
    const key = "areun:intro-split:" + migrationId;
    try {
      if (localStorage.getItem(key)) return;
      localStorage.setItem(key, "1");
    } catch {
      // 저장소가 차단된 브라우저에서도 편집은 계속한다.
    }
    toast.info("기존 소개를 두 용도에 복사했어요. 이후에는 각각 수정할 수 있어요.", { id: key });
  }, [draft.introMigrated, migrationId, revisionPrompt]);

  const draftJson = useMemo(() => JSON.stringify(draft), [draft]);
  const dirty = importDirty || draftJson !== savedJson;
  const published = status === "published";
  const previewIndex = Math.min(scenarioIndex, Math.max(draft.scenarios.length - 1, 0));
  const tabIndex = EDITOR_TABS.indexOf(tab);
  const nextTab = simple ? (tab === "other" ? undefined : "other") : EDITOR_TABS[tabIndex + 1];

  const problems = useMemo(() => {
    const list = attempted ? liveProblems(draft) : [];
    if (pinned) list.push(...pinned.problems.filter((p) => tabSlice(draft, p.tab) === pinned.slices[p.tab]));
    const seen = new Set<string>();
    return list.filter((p) => {
      const key = `${p.tab}|${p.field ?? ""}|${p.index ?? ""}|${p.message}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [attempted, pinned, draft]);
  const problemTabs = useMemo(() => {
    const counts = new Map<EditorTab, number>();
    for (const { tab } of problems) counts.set(tab, (counts.get(tab) ?? 0) + 1);
    return counts;
  }, [problems]);
  const tabProblems = (t: EditorTab) => problems.filter((p) => p.tab === t);
  const visibleProblems = simple ? problems.filter(p => simpleSection(p) === tab) : tabProblems(tab);
  const changes = useMemo(
    () => (updateOpen ? changedFields(normalized(baseline), normalized(draft)) : []),
    [updateOpen, baseline, draft],
  );

  const update = useCallback((u: DraftUpdate) => {
    setDraft((d) => {
      const next = { ...d, ...(typeof u === "function" ? u(d) : u) };
      // 교체·위치 조정으로 주소가 바뀐 그림의 대화방 얼굴 위치는 예전 그림 기준이라 지운다.
      if (next.images !== d.images) next.images = dropStaleFaces(d.images, next.images);
      if (next.imageCrops) next.imageCrops = currentCrops(next);
      return next;
    });
  }, []);

  const selection = useCoverSelection(draft, update);

  // 채팅 테스트: 최신 초안은 PreviewChat이 보낼 때마다 요청 body로 넘긴다.
  const [chat] = useState(
    () =>
      new Chat<PreviewMessage>({
        transport: new DefaultChatTransport({
          api: "/api/characters/preview",
          prepareSendMessagesRequest: ({ messages, body }) => ({
            body: { messages: messages.map(({ role, parts }) => ({ role, parts })), draft: body?.draft, scenarioIndex: body?.scenarioIndex, options: body?.options },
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

  function showTab(next: EditorTab, mode: "simple" | "advanced" = "advanced") {
    setView(mode);
    if (next === "keyword") setKeywordVisited(true);
    setTab(next);
    const url = new URL(window.location.href);
    url.searchParams.set("tab", next);
    url.searchParams.set("mode", mode);
    url.searchParams.delete("draft");
    window.history.replaceState(null, "", url);
  }

  function changeTab(next: EditorTab, mode: "simple" | "advanced" = "advanced") {
    if (shortcut?.created) {
      // 안내만 둘러본 경우 새로 만든 빈 행만 거둔다. 원래 있던 미완성 행은 그대로 둔다.
      update(d => {
        const settings = d.chatSettings;
        const commands = d.chatSettings.commands ?? [];
        if (!commands.some(c => c.id === shortcut.created && isEmptyCommand(c))) return {};
        const kept = commands.filter(c => c.id !== shortcut.created);
        const chatSettings: CharacterDraft["chatSettings"] = { ...settings, commands: kept };
        if (!kept.length) delete chatSettings.commands;
        return { chatSettings };
      });
    }
    setShortcut(null);
    showTab(next, mode);
    if (shortcut?.from === next) {
      requestAnimationFrame(() => {
        shortcut.restore?.();
        window.scrollTo({ top: shortcut.scroll, behavior: "instant" });
      });
    } else window.scrollTo({ top: 0, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
  }

  function jumpToCommand() {
    const commands = draft.chatSettings.commands ?? [];
    const blank = commands.find(isEmptyCommand);
    const full = commands.length >= CREATOR_COMMAND_LIMITS.count;
    const created = !blank && !full ? newDraftId() : undefined;
    const id = created ?? blank?.id ?? commands[0].id;
    if (created) {
      update(d => ({ chatSettings: { ...d.chatSettings, commands: [
        ...(d.chatSettings.commands ?? []), { id: created, name: "", description: "", instruction: "" },
      ] } }));
    } else if (full && !blank) toast.info(`단축어는 최대 ${CREATOR_COMMAND_LIMITS.count}개까지 만들 수 있어요`);
    setShortcut({ from: tab, scroll: window.scrollY, restore: returnTo.current, created });
    returnTo.current = null;
    showTab("other");
    requestAnimationFrame(() => {
      const input = document.getElementById("command-name-" + id);
      input?.focus({ preventScroll: true });
      input?.scrollIntoView({ block: "center", behavior: "instant" });
    });
  }

  /** 문제가 있는 첫 탭(탭 순서)으로 가고, 시작 상황이면 그 설정을 고른다 */
  function goToFirstProblem(list: DraftProblem[]) {
    const first = EDITOR_TABS.find((t) => list.some((p) => p.tab === t));
    if (!first) return;
    const problem = list.find((p) => p.tab === first);
    if (!problem) return;
    const section = simple && simpleSection(problem);
    if (section) changeTab(section, "simple");
    else changeTab(first);
    if (first === "start" && problem.index !== undefined) setScenarioIndex(problem.index);
    const id = problemTarget(problem, draft);
    requestAnimationFrame(() => {
      if (list.length > 1) {
        form.current?.querySelector<HTMLElement>("[data-issues]")?.focus({ preventScroll: true });
        window.scrollTo({ top: 0, behavior: "instant" });
        return;
      }
      const field = id && form.current?.querySelector<HTMLElement>("#" + CSS.escape(id));
      const container = field && field.closest("details");
      if (container) container.open = true;
      const visible = field && field.getClientRects().length ? field : form.current?.querySelector<HTMLElement>("[data-issues]");
      const target = id === "character-visibility" ? visible?.querySelector("button") : visible;
      target?.focus({ preventScroll: true });
      target?.scrollIntoView({ behavior: "instant", block: "center" });
    });
  }

  function pinProblems(list: DraftProblem[]) {
    setPinned({ problems: withField(list, draft), slices: tabSlices(draft) });
  }

  async function save(publish: boolean, opts: { update?: UpdateNote; leaving?: boolean } = {}): Promise<boolean> {
    if (savingRef.current) return false;
    const checked = checkDraft(draft, { publish });
    if (!checked.ok) {
      if (!simple && !isGame) toast.error(checked.message);
      if (publish) {
        setAttempted(true);
        goToFirstProblem(liveProblems(draft));
      } else {
        pinProblems(checked.problems);
        goToFirstProblem(checked.problems);
      }
      return false;
    }
    savingRef.current = true;
    setSaving(publish ? "publish" : "draft");
    const sent = draft;
    const sentJson = draftJson;
    try {
      const res = await saveCharacter(sent, {
        publish,
        id: characterId,
        ...(opts.update ? { update: opts.update } : {}),
        ...(baseUpdatedAt ? { baseUpdatedAt } : {}),
      });
      if (!res.ok) {
        const serverProblems = problemsOf(res.problems);
        toast.error(res.error || (publish ? "캐릭터를 등록하지 못했어요" : "임시 저장에 실패했어요. 잠시 후 다시 시도해 주세요"));
        if (serverProblems.length) {
          pinProblems(serverProblems);
          goToFirstProblem(serverProblems);
        }
        return false;
      }
      const { id, mode: savedMode, reviewStatus, exclusiveSince, updatedAt: nextVersion } = res.data;
      releaseDroppedImages(sent);
      selection.reset();
      setBaseUpdatedAt(nextVersion);
      const transferGuide = form.current?.querySelector("#transfer-guide");
      if (transferGuide) rememberTransfer(id, transferGuide.hasAttribute("open"));
      setCharacterId(id);
      setSavedJson(sentJson);
      setPinned(null);
      if (savedMode === "revision") {
        setHasRevision(true);
        toast.success("임시 저장이 완료됐어요", { description: "공개 중인 캐릭터에는 「수정 및 등록」에서 「완료」를 눌러야 반영돼요" });
        return true;
      }
      if (!exclusiveSince) setExclusive(null);
      else if (exclusive?.since !== exclusiveSince) {
        const unlockAt = new Date(new Date(exclusiveSince).getTime() + EXCLUSIVE_LOCK_DAYS * 86_400_000).toISOString();
        setExclusive({ since: exclusiveSince, unlockAt, locked: true });
      }
      if (savedMode === "published") {
        setHasRevision(false);
        setReview({ status: reviewStatus, note: "" });
        setStatus("published");
        setBaseline(sent);
        setAttempted(false);
        if (published) {
          toast.success(reviewStatus === "pending" ? "캐릭터 수정이 완료됐어요. 심사가 끝나면 다시 공개돼요" : "캐릭터 수정이 완료됐어요");
        } else {
          toast.success(
            reviewStatus === "pending" ? "캐릭터를 등록했어요! 심사가 끝나면 공개되고 알려 드릴게요" : "성공적으로 캐릭터가 제작되었습니다.",
          );
        }
        if (!opts.leaving) router.push(`/character/${id}`);
      } else {
        toast.success("임시 저장이 완료됐어요");
        if (!characterId && !opts.leaving) router.replace(`/character/${id}/edit?tab=${selectedTab}${view === "simple" ? "&mode=simple" : ""}`);
      }
      return true;
    } catch {
      toast.error(publish ? "캐릭터를 등록하지 못했어요. 잠시 후 다시 시도해 주세요" : "임시 저장에 실패했어요. 잠시 후 다시 시도해 주세요");
      return false;
    } finally {
      savingRef.current = false;
      setSaving(null);
    }
  }

  /**
   * 저장한 초안에 없는 이미지(올렸다 뺀 업로드 등)를 서버에 알린다. 오늘 올렸고 저장된 캐릭터·임시 저장 내역 등 어디서도 쓰지 않는
   * 내 업로드만 서버가 지우고 하루 업로드 한도를 돌려준다(lib/upload-quota.ts). 지운 파일을 되살리지 않게 「되돌리기」 알림을 먼저 닫는다.
   */
  function releaseDroppedImages(saved: CharacterDraft) {
    dismissAssetUndo();
    const kept = new Set([...characterFileUrls(saved), ...currentImagesRef.current]);
    const dropped = [...seenImagesRef.current].filter((url) => !kept.has(url));
    if (!dropped.length) return;
    for (const url of dropped) seenImagesRef.current.delete(url);
    void releaseEditorUploads(dropped).catch(() => undefined);
  }

  /** 하단 「완료」: 필수 항목 검사 → (처음 공개 등록이면 심사 안내 / 공개 중이면 업데이트 버전 확인) → 등록 */
  function complete() {
    if (saving) return;
    const checked = checkDraft(draft, { publish: true });
    if (!checked.ok) {
      setAttempted(true);
      // 문제 목록이 화면 안에 있어 휴대폰에서 하단 버튼을 가리는 알림을 띄우지 않는다.
      if (!simple && !isGame) toast.error(checked.message);
      const live = liveProblems(draft);
      goToFirstProblem(live.length ? live : checked.problems);
      return;
    }
    if (published) {
      // 심사 중인 캐릭터를 다시 등록하면 처음부터 다시 심사한다.
      if (review.status === "pending" && draft.visibility !== "private") setConfirmRepublish(true);
      else setUpdateOpen(true);
      return;
    }
    if (draft.visibility === "public" || draft.visibility === "link") setRegisterOpen(true);
    else void save(true);
  }

  async function submitUpdate(note: UpdateNote) {
    await save(true, { update: note });
    setUpdateOpen(false);
  }

  function leave() {
    if (window.history.length > 1) router.back();
    else router.push("/create");
  }

  async function saveAndLeave() {
    const saved = await save(false, { leaving: true });
    // 실패하면 창을 닫아 문제가 있는 탭을 바로 고칠 수 있게 한다.
    setLeaveOpen(false);
    if (saved) leave();
  }

  function continueRevision() {
    if (!revision) return;
    selection.reset();
    setDraft(revision.draft);
    setSavedJson(JSON.stringify(revision.draft));
    setRevisionPrompt(false);
  }

  function discardRevisionDraft() {
    setRevisionPrompt(false);
    if (!characterId) return;
    void discardRevision(characterId).then((res) => {
      if (!res.ok) toast.error(res.error);
      else setHasRevision(false);
    });
  }

  /** 채팅 테스트에 필요한 항목이 빠졌을 때 그 탭으로 */
  function openPreviewRequirement() {
    const profileMissing = !draft.images[0] || !draft.name.trim() || draft.description.length > introLimit(draft.introFormat) || !storedIntroduction(draft).description.trim();
    const detailsInvalid = !draft.systemPrompt.trim() || draft.aiSummary.length > CHARACTER_AI_SUMMARY_MAX;
    if (simple && draft.aiSummary.length <= CHARACTER_AI_SUMMARY_MAX) {
      changeTab("profile", "simple");
      const target = profileMissing ? (!draft.name.trim() ? "character-name" : !draft.images[0] ? "character-main-image" : "character-description")
        : detailsInvalid ? "character-prompt" : "scenario-situation";
      requestAnimationFrame(() => form.current?.querySelector("#" + target)?.scrollIntoView({ block: "center", behavior: "instant" }));
    } else changeTab(profileMissing ? "profile" : detailsInvalid ? "details" : "start");
  }

  const preview = (onClose?: () => void) => (
    <PreviewChat
      chat={chat}
      draft={draft}
      scenarioIndex={previewIndex}
      onScenarioChange={setScenarioIndex}
      settings={previewSettings.sceneId === draft.scenarios[previewIndex]?.id ? previewSettings : {}}
      onSettingsChange={value => setPreviewSettings({ ...value, sceneId: draft.scenarios[previewIndex]?.id })}
      userName={viewer.name}
      onOpenSettings={() => {
        onClose?.();
        openPreviewRequirement();
      }}
      onClose={onClose}
      className={onClose ? "h-full rounded-b-none" : "h-full"}
    />
  );

  const category = categories.find(c => c.id === draft.categoryId)?.name;
  const previewButtons = (mobile: boolean) => (
    <div className="flex shrink-0 gap-2">
      <Button
        type="button" variant={mobile || publicOpen ? "outline" : "secondary"} size="sm"
        className="h-10 min-w-0 flex-1 px-2" aria-pressed={mobile ? undefined : !publicOpen}
        onClick={() => mobile ? setPreviewOpen(true) : closePanel()}
      >
        <MessageCircle /> 채팅 테스트
      </Button>
      <Button
        type="button" variant={mobile || publicOpen ? "default" : "outline"} size="sm"
        className="h-10 min-w-0 flex-1 px-2" aria-pressed={mobile ? undefined : publicOpen}
        onPointerDown={rememberSelection}
        onClick={() => mobile ? setPublicSheet(true) : setPublicOpen(true)}
      >
        <Eye /> 공개 미리보기
      </Button>
    </div>
  );

  const commandGuide = (
    <div className="mb-5 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-muted/60 px-3.5 py-2.5">
      <p className="min-w-0 flex-1 basis-56 text-xs leading-relaxed text-muted-foreground">
        특정 단어가 나오면 설정을 불러오려면 로어북, 독자가 /일기처럼 직접 실행하려면 단축어를 쓰세요.
      </p>
      <Button type="button" size="sm" variant="outline" onPointerDown={rememberSelection} onClick={jumpToCommand}>단축어 만들기</Button>
    </div>
  );

  const visibility = baseline.visibility === "link" ? "링크 공개" : baseline.visibility === "private" ? "비공개" : "공개";
  const statusBadge = !characterId
    ? null
    : published
      ? review.status === "pending"
        ? { label: "심사 중", className: "bg-amber-500/15 text-amber-700 dark:text-amber-400" }
        : review.status === "rejected"
          ? { label: "반려됨", className: "bg-destructive/15 text-destructive" }
          : { label: visibility, className: "bg-primary/15 text-primary" }
      : { label: "임시 저장", className: "bg-secondary text-muted-foreground" };
  const tabLabel = (t: EditorTab) => t === "other" && published ? EDIT_LAST_TAB_LABEL
    : t === "details" && isGame ? "게임 설정" : EDITOR_TAB_LABELS[t];

  if (view === "transfer") {
    return (
      <div className={cn(homeSerif.variable, "mx-auto w-full max-w-2xl px-4 pb-12 sm:px-6")}>
        <HideAppHeader zeroHeight />
        <div className="sticky top-[var(--header-height)] z-20 mb-6 flex items-center gap-2 border-b bg-background py-2">
          <Button type="button" variant="ghost" size="icon" aria-label="뒤로 가기" onClick={() => importDirty ? setLeaveOpen(true) : leave()}><ArrowLeft /></Button>
          <h1 className="mr-auto font-serif text-lg font-bold sm:text-xl">{CREATION_LABELS.transfer}</h1>
          <CreationGuide kind="transfer" form={form} />
        </div>
        <div ref={form} className="[&_[data-guide-target]]:ring-2 [&_[data-guide-target]]:ring-primary">
          <TransferImport draft={draft} update={update} problems={problems} onDirtyChange={setImportDirty}
            onDone={kind => {
              const url = new URL(window.location.href);
              url.searchParams.set("type", kind);
              window.history.replaceState(null, "", url);
              changeTab("profile");
            }} />
        </div>
        <ConfirmDialog open={leaveOpen} onOpenChange={setLeaveOpen} title="이식을 그만할까요?"
          description="아직 적용하지 않은 원문과 변환 결과는 저장되지 않아요." confirmLabel="나가기" onConfirm={leave} />
        <PolicyDialog />
      </div>
    );
  }

  return (
    // 제목·채팅 테스트 이름은 다른 개편 화면과 같은 명조(font-serif)로 세운다.
    <GenerationGuard draft={draft}>
    <Tabs value={tab} onValueChange={(v) => changeTab(v as EditorTab)} className={cn(homeSerif.variable, "flex flex-1 flex-col gap-0")}>
      {/* 1024px 미만에서는 대화방처럼 앱 상단 바를 숨기고 이 머리 하나만 쓴다(바 높이를 0으로 둬 아래 sticky 위치도 맨 위로). */}
      <HideAppHeader zeroHeight />
      {/* 머리: 넓은 화면에서는 앱 상단 바 아래에 붙는다. 휴대폰은 제목 아래 상태 배지, 넓은 화면은 한 줄 */}
      <div className="sticky top-[var(--header-height)] z-30 border-b border-border/60 bg-background/90 backdrop-blur-md">
        <div className="mx-auto flex h-14 w-full max-w-[79rem] items-center gap-1 px-2 sm:gap-2 sm:px-5 lg:h-16 lg:px-8">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={() => (dirty ? setLeaveOpen(true) : leave())}
            aria-label="뒤로 가기"
            className="shrink-0 lg:-ml-2.5"
          >
            <ArrowLeft className="size-5" />
          </Button>
          <div className="flex min-w-0 flex-col items-start gap-0.5 sm:flex-row sm:items-center sm:gap-2.5">
            <h1 className="max-w-full truncate font-serif text-[17px] font-bold leading-tight tracking-tight sm:text-xl lg:text-[22px]">
              {published ? (isGame ? "채팅 게임 수정" : "캐릭터 수정") : CREATION_LABELS[isGame ? "game" : "character"]}
            </h1>
            {(statusBadge || dirty || saving) && (
              <div className="flex shrink-0 items-center gap-1">
                {statusBadge && (
                  <span className={cn("rounded-full px-2 py-px text-[10px] font-medium sm:py-0.5 sm:text-[11px]", statusBadge.className)}>
                    {statusBadge.label}
                  </span>
                )}
                {published && hasRevision && (
                  <span className="hidden rounded-full bg-sky-500/15 px-2 py-0.5 text-[11px] font-medium text-sky-700 sm:inline dark:text-sky-400">
                    수정 초안 있음
                  </span>
                )}
                <span role="status" className="text-[11px] font-medium text-primary sm:ml-1 sm:text-xs">
                  {saving ? "저장 중" : dirty ? "저장 전" : ""}
                </span>
              </div>
            )}
          </div>
          <div className="ml-auto flex shrink-0 items-center gap-1 sm:gap-1.5">
            <Button type="button" variant="ghost" size="sm" onClick={() => setHistoryOpen(true)}
              aria-label="임시 저장 내역" className="h-10 px-2 text-muted-foreground sm:px-3">
              <FileClock /><span className="hidden sm:inline">저장 내역</span>
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button type="button" variant="ghost" size="icon-sm" aria-label="더보기" className="size-8">
                  <EllipsisVertical />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={() => setLoadOpen(true)}>
                  <FolderInput /> 캐릭터 불러오기
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <Button type="button" variant="outline" size="sm" onClick={() => void save(false)} disabled={saving !== null} className="h-10">
              {saving === "draft" && <Loader2 className="animate-spin" />}
              임시 저장
            </Button>
          </div>
        </div>
      </div>

      {/* 넓은 화면: 폼(남는 폭 전부) + 채팅 테스트(18~25rem). 폼이 더 넓어 긴 프롬프트를 쓰기 편하고, 1440px에서 탭 7개가 한 줄에 든다 */}
      <div className="mx-auto grid w-full max-w-[79rem] flex-1 items-start lg:grid-cols-[minmax(0,1fr)_18rem] lg:gap-6 lg:px-8 xl:grid-cols-[minmax(0,1fr)_23rem] xl:gap-8 2xl:grid-cols-[minmax(0,1fr)_25rem]">
        <div className="mx-auto flex min-h-[calc(100dvh-var(--header-height)-3.5rem)] w-full max-w-2xl min-w-0 flex-col lg:min-h-[calc(100dvh-var(--header-height)-4rem)] lg:max-w-none">
          <div className="sticky top-[calc(var(--header-height)+3.5rem)] z-20 border-b border-border/60 bg-background/95 backdrop-blur-md lg:top-[calc(var(--header-height)+4rem)]">
            <div className="flex items-center justify-between gap-3 px-4 pt-2 lg:px-0 lg:pt-4">
              <div role="group" aria-label="편집 모드" className="grid flex-1 grid-cols-2 rounded-xl border border-border bg-card p-0.5 sm:max-w-xs">
                {(["simple", "advanced"] as const).map(mode => (
                  <button key={mode} type="button" aria-pressed={(mode === "simple") === simple}
                    className="min-h-9 rounded-[0.6rem] px-2 text-sm font-semibold text-muted-foreground hover:text-primary focus-visible:ring-2 focus-visible:ring-ring aria-pressed:bg-primary aria-pressed:text-primary-foreground"
                    onClick={() => {
                      if (simple === (mode === "simple")) return;
                      changeTab(tab === "other" ? "other" : mode === "advanced" && isGame ? "details" : "profile", mode);
                    }}>
                    {mode === "simple" ? "간편 모드" : "상세 모드"}
                  </button>
                ))}
              </div>
              <CreationGuide kind={isGame ? "game" : "character"} form={form} onStep={setTour} />
            </div>
            <div className="px-4 pt-1.5 lg:hidden">{previewButtons(true)}</div>
            {simple ? (
              <div className="flex min-h-10 items-center justify-between gap-2 px-4 text-xs text-muted-foreground lg:px-0">
                <span className="font-semibold text-primary">{tab === "other" ? "2 / 2 · 등록 설정" : "1 / 2 · 작품 작성"}</span>
                {tab === "other"
                  ? <button type="button" className="flex min-h-10 items-center gap-1 font-semibold hover:text-primary" onClick={() => changeTab("profile", "simple")}><ArrowLeft className="size-3.5" />작성으로 돌아가기</button>
                  : <span>숨긴 설정도 그대로 저장돼요.</span>}
              </div>
            ) : <EditorTabBar tabs={EDITOR_TABS} active={tab} label={tabLabel} problemTabs={problemTabs} />}
          </div>

          <div ref={form} data-track-mask className="min-w-0 flex-1 px-4 pb-10 pt-6 lg:px-0 [&_[data-guide-target]]:ring-2 [&_[data-guide-target]]:ring-primary [&_[data-guide-target]]:ring-offset-2">
            {published && hasRevision && (
              <p className="mb-4 rounded-xl border border-sky-500/30 bg-sky-500/10 px-3.5 py-2.5 text-xs leading-relaxed text-sky-800 dark:text-sky-200">
                임시 저장한 수정 초안이 있어요. 「{EDIT_LAST_TAB_LABEL}」에서 「완료」를 눌러야 등록본에 반영돼요.
              </p>
            )}
            {visibleProblems.length > 0 && (
              <section id="character-issues" aria-label="확인할 항목" className="mb-5 rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm">
                <h2 data-issues="" tabIndex={-1} className="mb-1 flex items-center gap-1.5 font-semibold text-destructive">
                  <AlertCircle className="size-4" /> {simple ? (tab === "other" ? "등록 설정" : "작품 작성") : tabLabel(tab)}에서 {visibleProblems.length}개를 확인해 주세요
                </h2>
                <ul className="max-h-48 overflow-y-auto">
                  {visibleProblems.map((problem, i) => (
                    <li key={i}>
                      <button type="button" onClick={() => goToFirstProblem([problem])}
                        className="min-h-10 py-1 text-left underline underline-offset-4 hover:text-primary">
                        {problem.index !== undefined && (problem.index + 1) + "번 · "}{problem.message}
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            <PlaceholderNotice draft={draft} update={update} tabLabel={tabLabel} onOpenTab={changeTab} />
            {simple && tab !== "other" && (
              <SimpleEditor draft={draft} update={update} problems={problems} active={previewIndex} onActiveChange={setScenarioIndex}
                characterId={characterId} imageConfig={imageConfig}>
                {isGame ? <GameSettings compact={{ expanded: gameExpanded, onChange: setGameExpanded }} draft={draft} update={update} problems={tabProblems("details")} /> : null}
              </SimpleEditor>
            )}
            {!simple && <>
              <TabsContent value="profile" forceMount={shortcut?.from === "profile" || undefined} className="data-[state=inactive]:hidden">
                <ProfileTab
                  selection={selection}
                  draft={draft}
                  update={update}
                  problems={tabProblems("profile")}
                  imageConfig={imageConfig}
                  characterId={characterId}
                />
                <div className="mt-6">{commandGuide}</div>
              </TabsContent>
              <TabsContent value="details">
                <DetailsTab
                  draft={draft}
                  update={update}
                  problems={tabProblems("details")}
                  onOpenCast={() => changeTab("cast")}
                  characterId={characterId}
                />
              </TabsContent>
              <TabsContent value="cast">
                <CastTab draft={draft} update={update} problems={tabProblems("cast")} />
              </TabsContent>
              <TabsContent value="asset">
                <AssetTab draft={draft} update={update} problems={tabProblems("asset")} imageConfig={imageConfig} characterId={characterId}
                  uploads={deviceUploads} onUpload={file => setDeviceUploads(prev => [...prev, file])} />
              </TabsContent>
              <TabsContent value="start">
                <StartTab
                  draft={draft}
                  update={update}
                  problems={tabProblems("start")}
                  active={previewIndex}
                  onActiveChange={setScenarioIndex}
                />
              </TabsContent>
              <TabsContent value="keyword" forceMount={keywordVisited || undefined} className="data-[state=inactive]:hidden">
                {commandGuide}
                <KeywordTab draft={draft} update={update} problems={tabProblems("keyword")} characterId={characterId} />
              </TabsContent>
            </>}
            <TabsContent value="other">
              {shortcut && (
                <div className="sticky top-[calc(var(--header-height)+12.75rem)] z-10 mb-3 flex justify-end lg:top-[calc(var(--header-height)+10.75rem)]">
                  <Button type="button" variant="outline" className="shadow-sm" onClick={() => changeTab(shortcut.from)}>
                    <ArrowLeft /> {tabLabel(shortcut.from)} 돌아가기
                  </Button>
                </div>
              )}
              <OtherTab
                draft={draft}
                simple={simple}
                update={selectedTab === "other" && !tour ? update : ignoreGuideUpdate}
                problems={tabProblems("other")}
                savedCategory={published ? baseline.categoryId : null}
                categories={categories}
                models={models}
                primaryTags={primaryTags}
                viewer={viewer}
                adultLocked={adultLocked}
                exclusive={exclusive}
                exclusiveBonusRate={exclusiveBonusRate}
                review={review}
                status={status}
              />
            </TabsContent>
            {!simple && <div className="mt-4"><TransferGuide draft={draft} characterId={characterId} onTab={changeTab} /></div>}
          </div>

          <div className="sticky bottom-0 z-20 border-t border-border/60 bg-background/90 px-4 pb-[calc(0.625rem+env(safe-area-inset-bottom))] pt-2.5 backdrop-blur-md lg:px-0 lg:pb-4 lg:pt-3">
            {nextTab ? (
              <Button type="button" onClick={() => changeTab(nextTab, simple ? "simple" : "advanced")} className={NEXT_BUTTON}>
                다음 · {simple ? "등록 설정" : tabLabel(nextTab)}
              </Button>
            ) : (
              <Button type="button" onClick={complete} disabled={saving !== null} className={NEXT_BUTTON}>
                {saving === "publish" && <Loader2 className="animate-spin" />}
                완료
              </Button>
            )}
          </div>
        </div>

        <aside className="sticky top-[calc(var(--header-height)+5.25rem)] mt-5 hidden h-[calc(100dvh-var(--header-height)-6.5rem)] min-h-[26rem] flex-col gap-3 lg:flex">
          {previewButtons(false)}
          <div className="min-h-0 flex-1" hidden={publicOpen}>{preview()}</div>
          {wide && publicOpen && <div className="min-h-0 flex-1"><PublicPreview draft={draft} selection={selection} userName={viewer.name} meta={previewMeta} category={category} scenarioIndex={previewIndex} onClose={closePanel} /></div>}
        </aside>
      </div>

      <Sheet open={publicSheet} onOpenChange={setPublicSheet}>
        <SheetContent
          side="bottom"
          showCloseButton={false}
          aria-describedby={undefined}
          onCloseAutoFocus={(event) => {
            if (!returnTo.current) return;
            event.preventDefault();
            returnTo.current();
            returnTo.current = null;
          }}
          className={cn(homeSerif.variable, "gap-0 border-none p-0 pt-[env(safe-area-inset-top)] data-[side=bottom]:h-dvh")}
        >
          <SheetTitle className="sr-only">공개 미리보기</SheetTitle>
          <PublicPreview draft={draft} selection={selection} userName={viewer.name} meta={previewMeta} category={category} scenarioIndex={previewIndex} onClose={() => setPublicSheet(false)} />
        </SheetContent>
      </Sheet>

      <Sheet open={previewOpen} onOpenChange={setPreviewOpen}>
        <SheetContent
          side="bottom"
          showCloseButton={false}
          aria-describedby={undefined}
          // 시트 기본값 data-[side=bottom]:h-auto보다 우선하도록 같은 변형으로 높이를 건다 (그냥 h-[88dvh]면 첫 상황이 긴 작품에서 시트가 화면보다 길어져 머리가 가려진다).
          className={cn(homeSerif.variable, "gap-0 rounded-t-2xl border-none bg-transparent p-0 data-[side=bottom]:h-[88dvh] lg:hidden")}
        >
          <SheetTitle className="sr-only">채팅 테스트</SheetTitle>
          {preview(() => setPreviewOpen(false))}
        </SheetContent>
      </Sheet>

      <DraftHistoryDialog
        open={historyOpen}
        onOpenChange={setHistoryOpen}
        characterId={characterId}
        dirty={dirty}
        onLoad={(loaded) => {
          selection.reset();
          setDraft(loaded);
          setPinned(null);
        }}
      />
      <LoadCharacterDialog
        open={loadOpen}
        onOpenChange={setLoadOpen}
        excludeId={characterId}
        // 드립 온리 잠금은 지금 캐릭터의 설정을 그대로 둔다.
        onLoad={(loaded) => {
          selection.reset();
          setDraft((d) => ({ ...withFreshIds(loaded), isExclusive: d.isExclusive }));
          setPinned(null);
        }}
      />

      <LeaveDialog
        open={leaveOpen}
        onOpenChange={setLeaveOpen}
        mode={published ? "edit" : "new"}
        saving={saving === "draft"}
        onSaveAndLeave={() => void saveAndLeave()}
        onLeave={() => {
          setLeaveOpen(false);
          leave();
        }}
      />
      <RegisterReviewDialog open={registerOpen} onOpenChange={setRegisterOpen} onConfirm={() => void save(true)} />
      <ConfirmDialog
        open={confirmRepublish}
        onOpenChange={setConfirmRepublish}
        title="심사 중인 캐릭터를 다시 등록할까요?"
        description="수정한 내용으로 처음부터 다시 심사해요. 심사가 끝날 때까지 다른 사람에게는 보이지 않아요."
        confirmLabel="다시 등록"
        onConfirm={() => setUpdateOpen(true)}
      />
      <UpdateVersionDialog
        open={updateOpen}
        onOpenChange={setUpdateOpen}
        changes={changes}
        saving={saving === "publish"}
        onComplete={(note) => void submitUpdate(note)}
      />

      {revision && (
        <RevisionDialog
          open={revisionPrompt}
          onOpenChange={setRevisionPrompt}
          updatedAt={revision.updatedAt}
          onContinue={continueRevision}
          onDiscard={discardRevisionDraft}
        />
      )}
      {restore && (
        <RestoreDialog
          open={restorePrompt}
          onOpenChange={setRestorePrompt}
          name={restore.name}
          updatedAt={restore.updatedAt}
          onLoad={() => router.push(restore.href)}
        />
      )}

      <PolicyDialog />
    </Tabs>
    </GenerationGuard>
  );
}
