"use client";

import { ReplySegments } from "@/components/chat/reply-segments";
import { Button } from "./button";
import { webEditorRequest } from "./web-editor-request";
import { GenerationGuard } from "./ai-generate-button";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { Chat } from "@ai-sdk/react";
import { DefaultChatTransport } from "ai";
import { AlertCircle, ArrowLeft, BookOpen, EllipsisVertical, Eye, FileClock, FolderInput, Info, Loader2, MessageCircle } from "lucide-react";
import { toast } from "sonner";
import { discardRevision, saveCharacter } from "@/app/(main)/character/actions";
import { releaseEditorUploads } from "@/lib/actions/uploads";
import { HideAppHeader } from "@/components/layout/hide-app-header";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import { CREATOR_COMMAND_LIMITS } from "@/lib/chat-commands";
import { EXCLUSIVE_LOCK_DAYS } from "@/lib/config";
import { currentCrops } from "@/lib/image-crop";
import { dropStaleFaces } from "@/lib/face-frame";
import { characterFileUrls } from "@/lib/character-files";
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
import { EditorMode } from "./editor-mode";
import { CreationGuide } from "./creation-guide";
import type { GuideStep } from "./creation-steps";
import { CREATION_LABELS, simpleSection } from "@/lib/creation";
import { GameSettings } from "./game-settings";
import { SimpleEditor } from "./simple-editor";
import { DetailsTab } from "./details-tab";
import { DraftHistoryDialog } from "./draft-history-dialog";
import { draftKey, hasHiddenSettings, previewMissing, withRecommendedModel } from "./editor-frame";
import { problemTarget, reveal } from "./problem-target";
import { EditorTabBar } from "./editor-tab-bar";
import type { GuideHandle } from "./guide";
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
import { ReviewNotice } from "./review-notice";
import { RequiredLeft, StepBar, type EditorStep } from "./step-bar";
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

/** 아래 고정 「다음」·「완료」·「수정 완료」. 화면에서 로즈로 채운 버튼은 이것 하나다. 넓은 화면에서는 오른쪽에 알맞은 폭으로 둔다 */
const MAIN_BUTTON = "w-full text-body lg:w-auto lg:min-w-52";

/** 가이드가 비추는 칸을 위에 고정된 두 줄(약 100px)과 칸 이름 아래에 둔다 */
const GUIDE_OFFSET = 172;

/** 넓은 화면에서 아래쪽 알림이 하단 주 버튼을 덮지 않게 올린다. 떠난 화면은 DOM에 남으므로 숨으면 끈다(components/layout/hide-app-header.tsx와 같은 방식). */
function liftToastWhileVisible(style: HTMLStyleElement | null) {
  if (!style) return;
  style.media = "";
  return () => {
    style.media = "not all";
  };
}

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
  return withField([...schema, ...requiredProblems(d)], d);
}

/** 등록에 필요한 항목 중 아직 비어 있는 것 */
function requiredProblems(d: CharacterDraft): DraftProblem[] {
  return publishRequirements(d).filter((p) => {
    if (p.index === undefined) return true;
    if (p.tab === "start") return p.index === 0 || !d.scenarios[p.index] || !isEmptyScenario(d.scenarios[p.index]);
    if (p.tab === "keyword") return !d.keywordBooks[p.index] || !isEmptyKeywordBook(d.keywordBooks[p.index]);
    return true;
  });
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
  const [savedJson, setSavedJson] = useState(() => draftKey(savedDraft ?? initialDraft, models));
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
  const guide = useRef<GuideHandle>(null);
  const moreButton = useRef<HTMLButtonElement>(null);
  /** 창·시트를 연 버튼. 닫으면 초점을 돌려준다 */
  const opener = useRef<HTMLElement | null>(null);
  /** 편집 화면 제목. 연 버튼 없이 뜬 창(정책 동의)을 닫으면 초점을 여기로 보낸다 */
  const title = useRef<HTMLHeadingElement>(null);
  /** 창·시트가 다 닫힌 뒤 할 일. 닫히는 동안에는 창이 초점을 붙잡고 있어 칸으로 옮길 수 없다 */
  const afterClose = useRef<(() => void) | null>(null);
  /** 예전 소개를 두 용도로 나눈 작품을 처음 열었을 때, 소개 칸 바로 위에 보이는 안내 */
  const [introNotice, setIntroNotice] = useState(false);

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
  const introShown = selectedTab === "profile" && view !== "transfer";
  useEffect(() => {
    if (!draft.introMigrated || revisionPrompt || !introShown) return;
    const key = "areun:intro-split:" + migrationId;
    // 실제로 보일 때 '봤다'고 적는다. 먼저 적으면 효과가 취소됐을 때 한 번도 못 본 채 사라진다.
    const frame = requestAnimationFrame(() => {
      try {
        if (localStorage.getItem(key)) return;
        localStorage.setItem(key, "1");
      } catch {
        // 저장소가 차단된 브라우저에서도 편집은 계속한다.
      }
      setIntroNotice(true);
    });
    return () => cancelAnimationFrame(frame);
  }, [draft.introMigrated, migrationId, revisionPrompt, introShown]);

  const draftJson = useMemo(() => draftKey(draft, models), [draft, models]);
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
  // 간편 모드는 빈 채로 넘어갈 수 있어, 이 단계에 남은 필수 항목 수를 단계 줄에 늘 보여 준다.
  const requiredLeft = simple ? requiredProblems(draft).filter(p => simpleSection(p) === tab) : [];
  const changes = useMemo(
    () => {
      if (!updateOpen) return [];
      const comparable = (d: CharacterDraft) => normalized(withRecommendedModel(d, models));
      return changedFields(comparable(baseline), comparable(draft));
    },
    [updateOpen, baseline, draft, models],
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
      if (field) reveal(field);
      const visible = field && field.getClientRects().length ? field : form.current?.querySelector<HTMLElement>("[data-issues]");
      const target = id === "character-visibility" ? visible?.querySelector("button") : visible;
      target?.focus({ preventScroll: true });
      // changeTab이 시작한 부드러운 스크롤을 먼저 멈춘다. 갈 자리가 지금 자리와 같으면 멈추지 않고 맨 위로 끌려간다.
      window.scrollTo({ top: 0, behavior: "instant" });
      target?.scrollIntoView({ behavior: "instant", block: "center" });
    });
  }

  function pinProblems(list: DraftProblem[]) {
    setPinned({ problems: withField(list, draft), slices: tabSlices(draft) });
  }

  async function save(publish: boolean, opts: { update?: UpdateNote; leaving?: boolean } = {}): Promise<boolean> {
    if (savingRef.current) return false;
    // 창이 열려 있는 동안은 칸으로 옮길 수 없어, 닫힌 뒤에 간다.
    const showProblems = (list: DraftProblem[]) => {
      if (opts.update || opts.leaving) afterClose.current = () => goToFirstProblem(list);
      else goToFirstProblem(list);
    };
    // 권장 모델은 필수다. 등록 탭을 열지 않고 저장해도 그 탭이 채우는 기본 모델이 함께 들어간다.
    const sent = withRecommendedModel(draft, models);
    const checked = checkDraft(sent, { publish });
    if (!checked.ok) {
      if (!simple && !isGame) toast.error(checked.message);
      if (publish) {
        setAttempted(true);
        showProblems(liveProblems(sent));
      } else {
        pinProblems(checked.problems);
        showProblems(checked.problems);
      }
      return false;
    }
    savingRef.current = true;
    setSaving(publish ? "publish" : "draft");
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
          showProblems(serverProblems);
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
        toast.success("임시 저장이 완료됐어요", { description: "공개 중인 작품에는 「수정 완료」를 눌러야 반영돼요" });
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
      // 저장하는 동안 누른 버튼이 잠겨 초점이 빠진다. 다른 곳으로 옮기지 않았으면 돌려준다.
      requestAnimationFrame(() => {
        if (document.activeElement === document.body) opener.current?.focus({ preventScroll: true });
      });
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

  /** 하단 「완료」·「수정 완료」: 필수 항목 검사 → (처음 공개 등록이면 심사 안내 / 공개 중이면 업데이트 버전 확인) → 등록 */
  function complete(button: HTMLElement) {
    if (saving) return;
    opener.current = button;
    // 수정 화면에서는 등록 탭을 열지 않고도 누를 수 있어, 그 탭이 열릴 때 하던 기본 모델 채우기를 여기서도 한다.
    const ready = withRecommendedModel(draft, models);
    if (ready !== draft) update({ recommendedModel: ready.recommendedModel });
    const checked = checkDraft(ready, { publish: true });
    if (!checked.ok) {
      setAttempted(true);
      // 문제 목록이 화면 안에 있어 휴대폰에서 하단 버튼을 가리는 알림을 띄우지 않는다.
      if (!simple && !isGame) toast.error(checked.message);
      const live = liveProblems(ready);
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
    if (!checkDraft(draft, { publish: false }).ok) {
      afterClose.current = () => void save(false);
      setLeaveOpen(false);
      return;
    }
    const saved = await save(false, { leaving: true });
    // 실패하면 창을 닫아 문제가 있는 탭을 바로 고칠 수 있게 한다.
    setLeaveOpen(false);
    if (saved) leave();
  }

  function continueRevision() {
    if (!revision) return;
    selection.reset();
    setDraft(revision.draft);
    setSavedJson(draftKey(revision.draft, models));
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

  /** 단계 줄의 「필수 N개 남음」: 「완료」를 눌렀을 때와 같은 문제 목록(하나면 그 칸)으로 간다 */
  function showRequired() {
    setAttempted(true);
    goToFirstProblem(requiredLeft);
  }

  /** 창·시트를 열고, 닫힌 뒤 초점을 돌려줄 버튼을 기억한다 */
  function openFrom(button: HTMLElement | null, open: (value: boolean) => void) {
    opener.current = button;
    open(true);
  }

  function focusOpener(event: Event) {
    event.preventDefault();
    const next = afterClose.current;
    afterClose.current = null;
    if (next) next();
    else (opener.current ?? title.current)?.focus({ preventScroll: true });
  }

  const preview = (onClose?: () => void) => (
    <PreviewChat
      chat={chat}
      draft={draft}
      scenarioIndex={previewIndex}
      settings={previewSettings.sceneId === draft.scenarios[previewIndex]?.id ? previewSettings : {}}
      onSettingsChange={value => setPreviewSettings({ ...value, sceneId: draft.scenarios[previewIndex]?.id })}
      userName={viewer.name}
      missing={previewMissing(draft, previewIndex, simple)}
      onOpenField={(problem) => {
        if (!onClose) return goToFirstProblem([problem]);
        afterClose.current = () => goToFirstProblem([problem]);
        onClose();
      }}
      onClose={onClose}
      className={onClose ? "h-full rounded-b-none" : "h-full"}
    />
  );

  const category = categories.find(c => c.id === draft.categoryId)?.name;
  const panelButton = "h-11 min-w-0 flex-1 px-2 aria-pressed:border-primary/50 aria-pressed:bg-primary/10 aria-pressed:text-primary";

  const commandGuide = (
    <div className="mb-5 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-muted/60 px-3.5 py-2.5">
      <p className="min-w-0 flex-1 basis-56 text-xs leading-relaxed text-muted-foreground">
        대화에 나온 단어로 불러오면 로어북, 독자가 <span className="whitespace-nowrap">/일기처럼</span> 실행하면 단축어예요.
      </p>
      <Button type="button" size="sm" variant="outline" onPointerDown={rememberSelection} onClick={jumpToCommand}>단축어 만들기</Button>
    </div>
  );

  const visibility = baseline.visibility === "link" ? "링크 공개" : baseline.visibility === "private" ? "비공개" : "공개";
  const statusBadge = !characterId
    ? null
    : published
      ? review.status === "pending"
        ? { label: "심사 중", className: "text-amber-800 sm:bg-amber-500/15 dark:text-amber-400" }
        : review.status === "rejected"
          ? { label: "반려됨", className: "text-destructive sm:bg-destructive/15" }
          : { label: visibility, className: "text-primary sm:bg-primary/10" }
      : { label: "임시 저장", className: "text-muted-foreground sm:bg-secondary" };
  const tabLabel = (t: EditorTab) => t === "other" && published ? EDIT_LAST_TAB_LABEL
    : t === "details" && isGame ? "게임 설정" : EDITOR_TAB_LABELS[t];
  const steps: EditorStep[] = simple
    ? (["profile", "other"] as const).map(t => ({
        tab: t, label: t === "other" ? "등록 설정" : "작품 작성", problems: problems.filter(p => simpleSection(p) === t).length,
      }))
    : EDITOR_TABS.map(t => ({ tab: t, label: tabLabel(t), problems: problemTabs.get(t) ?? 0 }));
  const goToStep = (next: EditorTab) => changeTab(next, simple ? "simple" : "advanced");
  const changeMode = (mode: "simple" | "advanced") =>
    changeTab(tab === "other" ? "other" : mode === "advanced" && isGame ? "details" : "profile", mode);
  const introNote = introNotice && (
    <p role="status" className="flex items-start gap-1.5 text-xs leading-relaxed text-muted-foreground">
      <Info aria-hidden className="mt-0.5 size-3.5 shrink-0 text-primary" />기존 소개를 두 용도에 복사했어요. 각각 수정할 수 있어요.
    </p>
  );

  if (view === "transfer") {
    return (
      <div className="flex flex-1 flex-col">
        <HideAppHeader zeroHeight />
        {/* 머리와 본문 왼쪽 자리는 아래 편집기와 같다. 이식을 마치면 같은 자리에서 편집기로 이어진다 */}
        <div className="sticky top-[var(--header-height)] z-30 h-[3.25rem] border-b border-border/60 bg-background/90 backdrop-blur-md lg:h-16">
          <div className="mx-auto flex h-full w-full max-w-[79rem] items-center px-1 min-[380px]:pr-2 sm:gap-1 sm:px-4 lg:gap-2 lg:px-8">
            <Button type="button" variant="ghost" size="icon-lg" aria-label="뒤로 가기" className="shrink-0 lg:-ml-3" onClick={() => importDirty ? setLeaveOpen(true) : leave()}><ArrowLeft /></Button>
            <h1 ref={title} tabIndex={-1} className="mr-auto truncate text-[15px] font-bold tracking-tight outline-none min-[380px]:text-base sm:text-xl lg:text-[22px]">{CREATION_LABELS.transfer}</h1>
            <CreationGuide kind="transfer" form={form} mobileOffset={GUIDE_OFFSET} />
          </div>
        </div>
        <div className="mx-auto w-full max-w-[79rem] px-4 pt-6 pb-12 lg:px-8">
          <div ref={form} className="lg:max-w-2xl [&_[data-guide-target]]:ring-2 [&_[data-guide-target]]:ring-primary">
            <TransferImport draft={draft} update={update} problems={problems} onDirtyChange={setImportDirty}
              onDone={kind => {
                const url = new URL(window.location.href);
                url.searchParams.set("type", kind);
                window.history.replaceState(null, "", url);
                changeTab("profile");
              }} />
          </div>
        </div>
        <ConfirmDialog open={leaveOpen} onOpenChange={setLeaveOpen} title="이식을 그만할까요?"
          description="아직 적용하지 않은 원문과 변환 결과는 저장되지 않아요." confirmLabel="나가기" onConfirm={leave} />
        <PolicyDialog onCloseAutoFocus={focusOpener} />
      </div>
    );
  }

  return (
    <GenerationGuard draft={draft} request={webEditorRequest}>
    <Tabs value={tab} onValueChange={(v) => changeTab(v as EditorTab)} className="flex flex-1 flex-col gap-0">
      {/* 1024px 미만에서는 대화방처럼 앱 상단 바를 숨기고 이 머리 하나만 쓴다(바 높이를 0으로 둬 아래 sticky 위치도 맨 위로). */}
      <HideAppHeader zeroHeight />
      <style ref={liftToastWhileVisible}>{"@media (min-width: 64rem) { :root { --toast-lift: 4rem; } }"}</style>
      {/* 머리: 넓은 화면에서는 앱 상단 바 아래에 붙는다. 휴대폰은 제목 아래 상태 글, 넓은 화면은 한 줄. 휴대폰의 고정 줄은 이 머리(52px)와 단계 줄(48px) 둘뿐이다 */}
      <div className="sticky top-[var(--header-height)] z-30 h-[3.25rem] border-b border-border/60 bg-background/90 backdrop-blur-md lg:h-16">
        <div className="mx-auto flex h-full w-full max-w-[79rem] items-center px-1 min-[380px]:pr-2 sm:gap-1 sm:px-4 lg:gap-2 lg:px-8">
          <Button
            type="button"
            variant="ghost"
            size="icon-lg"
            onClick={e => (dirty ? openFrom(e.currentTarget, setLeaveOpen) : leave())}
            aria-label="뒤로 가기"
            className="shrink-0 lg:-ml-3"
          >
            <ArrowLeft />
          </Button>
          <div className="flex min-w-0 flex-col items-start gap-0.5 sm:flex-row sm:items-center sm:gap-2.5">
            <h1 ref={title} tabIndex={-1} className="max-w-full truncate text-[15px] font-bold leading-tight outline-none tracking-tight min-[380px]:text-base sm:text-xl lg:text-[22px]">
              {published ? "작품 수정" : CREATION_LABELS[isGame ? "game" : "character"]}
            </h1>
            {(statusBadge || dirty || saving) && (
              <div className="flex shrink-0 items-center gap-1 text-xs leading-none font-medium whitespace-nowrap">
                {statusBadge && (
                  <span className={cn("sm:rounded-full sm:px-2 sm:py-1", statusBadge.className)}>
                    {statusBadge.label}
                  </span>
                )}
                {published && hasRevision && (
                  <span className="hidden rounded-full bg-sky-500/15 px-2 py-1 text-sky-700 sm:inline dark:text-sky-400">
                    수정 초안 있음
                  </span>
                )}
                {statusBadge && (dirty || saving) && <span aria-hidden className="text-muted-foreground sm:hidden">·</span>}
                <span role="status" className="text-primary sm:ml-1">
                  {saving ? "저장 중" : dirty ? "저장 전" : ""}
                </span>
              </div>
            )}
          </div>
          <div className="ml-auto flex shrink-0 items-center sm:gap-1">
            <Button type="button" variant="ghost" size="icon-lg" aria-label="채팅 테스트" className="md:w-auto md:gap-1.5 md:px-3 lg:hidden"
              onClick={e => openFrom(e.currentTarget, setPreviewOpen)}>
              <MessageCircle /><span className="hidden md:inline">채팅 테스트</span>
            </Button>
            <Button type="button" variant="ghost" size="icon-lg" aria-label="공개 미리보기" className="md:w-auto md:gap-1.5 md:px-3 lg:hidden"
              onPointerDown={rememberSelection} onClick={e => openFrom(e.currentTarget, setPublicSheet)}>
              <Eye /><span className="hidden md:inline">공개 미리보기</span>
            </Button>
            <Button type="button" variant="ghost" size="sm" onClick={e => openFrom(e.currentTarget, setHistoryOpen)}
              aria-label="임시 저장 내역" className="hidden h-11 text-muted-foreground lg:inline-flex">
              <FileClock />저장 내역
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button ref={moreButton} type="button" variant="ghost" size="icon-lg" aria-label="더보기">
                  <EllipsisVertical />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" collisionPadding={8} className="w-auto min-w-48 p-1.5 [&_[role=menuitem]]:min-h-11 [&_[role=menuitem]]:gap-2.5 [&_[role=menuitem]]:px-3">
                <DropdownMenuItem className="lg:hidden" onSelect={() => openFrom(moreButton.current, setHistoryOpen)}>
                  <FileClock /> 임시 저장 내역
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => openFrom(moreButton.current, setLoadOpen)}>
                  <FolderInput /> 작품 불러오기
                </DropdownMenuItem>
                <DropdownMenuItem className="lg:hidden" onSelect={() => guide.current?.open(moreButton.current)}>
                  <BookOpen /> 만들기 가이드
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <Button type="button" variant="outline" size="sm" disabled={saving !== null} className="h-10 lg:h-11"
              onClick={e => {
                opener.current = e.currentTarget;
                void save(false);
              }}>
              {saving === "draft" && <Loader2 className="animate-spin" />}
              임시 저장
            </Button>
          </div>
        </div>
      </div>
      <CreationGuide handle={guide} kind={isGame ? "game" : "character"} form={form} onStep={setTour} mobileOffset={GUIDE_OFFSET} />

      {/* 넓은 화면: 폼(남는 폭 전부) + 채팅 테스트(18~25rem). 폼이 더 넓어 긴 프롬프트를 쓰기 편하고, 1440px에서 탭 7개가 한 줄에 든다 */}
      <div className="mx-auto grid w-full max-w-[79rem] flex-1 items-start lg:grid-cols-[minmax(0,1fr)_18rem] lg:gap-6 lg:px-8 xl:grid-cols-[minmax(0,1fr)_23rem] xl:gap-8 2xl:grid-cols-[minmax(0,1fr)_25rem]">
        <div className="flex min-h-[calc(100dvh-var(--header-height)-3.25rem)] w-full min-w-0 flex-col lg:min-h-[calc(100dvh-var(--header-height)-4rem)]">
          <div className="sticky top-[calc(var(--header-height)+3.25rem)] z-20 h-12 border-b border-border/60 bg-background/95 backdrop-blur-md lg:hidden">
            <StepBar steps={steps} active={tab} mode={simple ? "simple" : "advanced"} required={requiredLeft.length}
              onStep={goToStep} onMode={changeMode} onRequired={showRequired} />
          </div>
          <div className="sticky top-[calc(var(--header-height)+4rem)] z-20 hidden border-b border-border/60 bg-background/95 pt-4 backdrop-blur-md lg:block">
            <div className="flex items-center justify-between gap-3">
              <EditorMode simple={simple} onChange={changeMode} />
              <button type="button" onClick={e => guide.current?.open(e.currentTarget)}
                className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-md px-1 text-sm font-semibold text-primary underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring">
                <BookOpen aria-hidden className="size-[19px]" />만들기 가이드 보기
              </button>
            </div>
            {simple ? (
              <div className="flex items-center justify-between gap-3">
                <div role="group" aria-label="작성 단계" className="flex gap-6">
                  {steps.map((step, i) => (
                    <button key={step.tab} type="button" aria-current={step.tab === tab ? "step" : undefined} onClick={() => goToStep(step.tab)}
                      className="h-12 border-b-2 border-transparent text-sm font-medium text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring aria-[current=step]:border-primary aria-[current=step]:font-bold aria-[current=step]:text-primary">
                      {i + 1}/{steps.length} {step.label}
                    </button>
                  ))}
                </div>
                <RequiredLeft count={requiredLeft.length} onClick={showRequired} />
              </div>
            ) : <EditorTabBar tabs={EDITOR_TABS} active={tab} label={tabLabel} problemTabs={problemTabs} />}
          </div>

          <div ref={form} data-track-mask className="mx-auto w-full max-w-2xl min-w-0 flex-1 px-4 pb-10 pt-5 lg:max-w-none lg:px-0 lg:pt-6 [&_[data-guide-target]]:ring-2 [&_[data-guide-target]]:ring-primary [&_[data-guide-target]]:ring-offset-2">
            {published && review.status !== "approved" && (tab === initialTab || tab === "other") && <ReviewNotice review={review} />}
            {published && hasRevision && (
              <p className="mb-4 rounded-xl border border-sky-500/30 bg-sky-500/10 px-3.5 py-2.5 text-xs leading-relaxed text-sky-800 dark:text-sky-200">
                임시 저장한 수정 초안이 있어요. 「수정 완료」를 눌러야 등록본에 반영돼요.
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
                        className="min-h-11 py-1 text-left underline underline-offset-4 hover:text-primary">
                        {problem.index !== undefined && (problem.index + 1) + "번 · "}{problem.message}
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            <PlaceholderNotice draft={draft} update={update} tabLabel={tabLabel} onOpenTab={changeTab} />
            {simple && tab !== "other" && hasHiddenSettings(draft) && (
              <p className="mb-4 text-xs leading-relaxed text-muted-foreground">숨긴 설정도 그대로 저장돼요.</p>
            )}
            {simple && tab !== "other" && (
              <SimpleEditor introNote={introNote} draft={draft} update={update} problems={problems} active={previewIndex} onActiveChange={setScenarioIndex}
                characterId={characterId} imageConfig={imageConfig}>
                {isGame ? <GameSettings compact={{ expanded: gameExpanded, onChange: setGameExpanded }} draft={draft} update={update} problems={tabProblems("details")} /> : null}
              </SimpleEditor>
            )}
            {!simple && <>
              <TabsContent value="profile" forceMount={shortcut?.from === "profile" || undefined} className="data-[state=inactive]:hidden">
                <ProfileTab
                  introNote={introNote}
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
                <StartTab reply={ReplySegments}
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
                <div className="sticky top-[calc(var(--header-height)+6.75rem)] z-10 mb-3 flex justify-end lg:top-[calc(var(--header-height)+11.25rem)]">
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
                status={status}
              />
            </TabsContent>
            {!simple && <div className="mt-4"><TransferGuide draft={draft} characterId={characterId} onTab={changeTab} /></div>}
          </div>

          <div className="sticky bottom-0 z-20 border-t border-border/60 bg-background/90 px-4 pb-[calc(0.625rem+env(safe-area-inset-bottom))] pt-2.5 backdrop-blur-md lg:px-0 lg:pb-4 lg:pt-3">
            <div className="mx-auto flex max-w-[40rem] justify-end lg:max-w-none">
              {!published && nextTab ? (
                <Button type="button" size="lg" onClick={() => goToStep(nextTab)} className={MAIN_BUTTON}>
                  다음 · {simple ? "등록 설정" : tabLabel(nextTab)}
                </Button>
              ) : (
                <Button type="button" size="lg" onClick={e => complete(e.currentTarget)} disabled={saving !== null} className={MAIN_BUTTON}>
                  {saving === "publish" && <Loader2 className="animate-spin" />}
                  {published ? "수정 완료" : "완료"}
                </Button>
              )}
            </div>
          </div>
        </div>

        <aside className="sticky top-[calc(var(--header-height)+5.25rem)] mt-5 hidden h-[calc(100dvh-var(--header-height)-6.5rem)] min-h-[26rem] flex-col gap-3 lg:flex">
          <div role="group" aria-label="미리보기" className="flex shrink-0 gap-2">
            <Button type="button" variant="outline" size="sm" className={panelButton} aria-pressed={!publicOpen} onClick={closePanel}>
              <MessageCircle /> 채팅 테스트
            </Button>
            <Button type="button" variant="outline" size="sm" className={panelButton} aria-pressed={publicOpen}
              onPointerDown={rememberSelection} onClick={() => setPublicOpen(true)}>
              <Eye /> 공개 미리보기
            </Button>
          </div>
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
            event.preventDefault();
            if (returnTo.current) returnTo.current();
            else opener.current?.focus({ preventScroll: true });
            returnTo.current = null;
          }}
          className="gap-0 border-none p-0 pt-[env(safe-area-inset-top)] data-[side=bottom]:h-dvh"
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
          onCloseAutoFocus={focusOpener}
          // 시트 기본값 data-[side=bottom]:h-auto보다 우선하도록 같은 변형으로 높이를 건다 (그냥 h-[88dvh]면 첫 상황이 긴 작품에서 시트가 화면보다 길어져 머리가 가려진다).
          className="gap-0 rounded-t-2xl border-none bg-transparent p-0 data-[side=bottom]:h-[88dvh] lg:hidden"
        >
          <SheetTitle className="sr-only">채팅 테스트</SheetTitle>
          {preview(() => setPreviewOpen(false))}
        </SheetContent>
      </Sheet>

      <DraftHistoryDialog
        open={historyOpen}
        onOpenChange={setHistoryOpen}
        onCloseAutoFocus={focusOpener}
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
        onCloseAutoFocus={focusOpener}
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
        onCloseAutoFocus={focusOpener}
        mode={published ? "edit" : "new"}
        saving={saving === "draft"}
        onSaveAndLeave={() => void saveAndLeave()}
        onLeave={() => {
          setLeaveOpen(false);
          leave();
        }}
      />
      <RegisterReviewDialog open={registerOpen} onOpenChange={setRegisterOpen} onCloseAutoFocus={focusOpener} onConfirm={() => void save(true)} />
      <ConfirmDialog
        open={confirmRepublish}
        onOpenChange={setConfirmRepublish}
        title="심사 중인 캐릭터를 다시 등록할까요?"
        description="수정한 내용으로 처음부터 다시 심사해요. 심사가 끝날 때까지 다른 사람에게는 보이지 않아요."
        confirmLabel="다시 등록"
        onCloseAutoFocus={focusOpener}
        onConfirm={() => { afterClose.current = () => setUpdateOpen(true); }}
      />
      <UpdateVersionDialog
        open={updateOpen}
        onOpenChange={setUpdateOpen}
        onCloseAutoFocus={focusOpener}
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

      <PolicyDialog onCloseAutoFocus={focusOpener} />
    </Tabs>
    </GenerationGuard>
  );
}
