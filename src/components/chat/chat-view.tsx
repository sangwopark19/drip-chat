"use client";

import { createPortal } from "react-dom";
import { useId, useLayoutEffect, useSyncExternalStore, useCallback, useEffect, useEffectEvent, useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useChat } from "@ai-sdk/react";
import { createIdGenerator, DefaultChatTransport } from "ai";
import { ChevronLeft, Lock, Menu, PanelRightClose } from "lucide-react";
import { toast } from "sonner";
import { FaceImg } from "@/components/common/face-img";
import { ReportDialog } from "@/components/common/report-dialog";
import { HideAppHeader } from "@/components/layout/hide-app-header";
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
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import {
  branchRoom,
  deleteMessage,
  deleteMessagesFrom,
  editMessage,
  rateMessage,
  resetChat,
  selectVariant,
  updateRoomSettings,
  type RoomSettingsInput,
} from "@/app/(main)/chat/actions";
import { removeMessageImage } from "@/app/(main)/chat/media-actions";
import type { MessageAttachment } from "@/db/schema";
import { elapsedMs, nowMs, whenVisible } from "@/lib/analytics/visible";
import { trackEvent } from "@/lib/analytics/track";
import { reportAdConversion } from "@/lib/ads/pixels";
import { appendLayout, layoutIndex, selectLayout, selectedLayout } from "@/lib/reply-layout";
import { chatSpeakers, speakerTranscript } from "@/lib/cast-format";
import { segmentReply } from "@/lib/chat-segments";
import { firstParagraph, storyPieces } from "@/lib/chat-story";
import { inputWithCommand } from "@/lib/chat-commands";
import { fillPlaceholders, parseAssistantText } from "@/lib/chat-format";
import { bodyImageOptions, NO_BODY_IMAGES } from "@/lib/chat-markdown";
import type { ChatStreamData, GenerationEnd, GenerationInfo, ReplyReceipt, StopResult } from "@/lib/chat/generation-types";
import type { RoomSync } from "@/lib/chat/room-event-types";
import { autoImageCost, messageCost } from "@/lib/chat/pricing";
import { BUBBLE_COLORS, CHECKIN_REWARD, EVENT_BONUS_DAYS, POINT_NAME, TRUNCATED_REFUND_CHARS } from "@/lib/config";
import { chatOutputSettings } from "@/lib/model-output";
import { takePickedReply } from "@/lib/chat/picked-reply";
import { currentStatusWindow, keepStatusWindow } from "@/lib/status-window";
import { templateShowsImages } from "@/lib/system-template";
import { readerLabel } from "@/lib/reader-word";
import { withJosa } from "@/lib/josa";
import { cn } from "@/lib/utils";
import { BranchDialog, DirectionDialog, FeedbackDialog, ModelRegenerateDialog, SceneImageConfirm } from "./chat-dialogs";
import { ChatInput, type CostBreakdown } from "./chat-input";
import { ChatMenu, type MenuPanel } from "./chat-menu";
import { ImageViewer } from "./image-viewer";
import { SituationBody } from "./situation-body";
import { MessageItem, type MessageActions, type RegenerateMode } from "./message-item";
import { Face, OpeningReply } from "./reply-segments";
import { STORY_TEXT, StoryReply, StoryScene, StoryWaiting, type StoryChoice } from "./story";
import { BAR_BUTTON, BESIDE_ART, COLUMNS, COLUMNS_FIRST, pointAt, SCROLL, STORY_BAR, StoryCover, StoryOpening, TALK } from "./story-layout";
import { SceneInvite } from "@/components/character/scene-invite";
import { freeRepliesFor, replyCountLabel, repliesLeft } from "@/lib/charge-quote";
import { saveCheckoutReading, takeCheckoutReading } from "./checkout-reading";
import { RoomCharge, useRoomBalance } from "./room-charge";
import { RoomInfo, useRoomInfoPanel } from "./room-info";
import { storeVisit } from "./store-visit";
import { followsReply, roomReadings } from "./room-reading";
import { applyRoomSyncs } from "./room-sync";
import { STORY_SIZE, useChatSettings } from "./settings-store";
import { ListenDialog, type ListenEstimate } from "./listen-dialog";
import type { VoiceQuote } from "@/lib/voices";
import { StatusWindowPanel } from "./status-window-panel";
import { textOf, type ChatModelInfo, type ChatUIMessage, type ChatViewProps, type ImageRating, type MessageExtras, type RoomState } from "./types";
import { useRoomEvents } from "./use-room-events";

type Trigger = GenerationInfo["kind"];
type ApiError = { error?: string; code?: string; attendance?: ChatStreamData["attendance"] };

type DialogState =
  | { kind: "deleteFrom" | "deleteOne" | "branch" | "feedback" | "report" | "image"; id: string }
  | { kind: "direction" | "model" }
  | null;

const ROOM_FIELDS = [
  "title",
  "userNote",
  "personaId",
  "userNoteId",
  "storyMode",
  "impersonation",
  "imagesEnabled",
  "multiImage",
  "statusTop",
  "voice",
  "autoImage",
  "inlineImages",
  "bubble",
  "lorebookLimit",
  "memoryBookAuto",
  "memoryChunks",
] as const satisfies readonly (keyof RoomState & keyof RoomSettingsInput)[];

/** 메모 컴포넌트에 넘길 빈 배열 (렌더마다 새 배열을 만들지 않도록) */
const EMPTY: never[] = [];
/*
 * 답변이 끝나 고정 상태창 카드가 나타날 때 따라가기가 보여 주는 카드 높이.
 * 대화 칸 높이의 STATUS_FULL_SHARE 안에 드는 짧은 카드는 다 보여 주고, 그보다 큰 카드(HTML 디자인 등)는
 * 윗부분만 대화 칸 높이의 STATUS_PEEK_SHARE(최소 STATUS_PEEK_MIN px)만큼 보여 준다.
 */
const STATUS_FULL_SHARE = 0.35;
const STATUS_PEEK_SHARE = 0.25;
const STATUS_PEEK_MIN = 96;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** 생성마다 화면이 만드는 ID (중단·이어보기에 쓴다) */
const newGenerationId = createIdGenerator({ prefix: "g", size: 18 });

/** 응답을 받다가 연결이 끊긴 것 (새로고침·네트워크·백그라운드). 서버는 계속 만들고 있어 이어 받을 수 있다. */
function isDisconnect(err: Error) {
  return err instanceof TypeError && /fetch|network|load failed/i.test(err.message);
}

/** JSON POST. 답변 저장이 아직 안 끝났을 수 있어 404·NOT_LATEST는 잠깐 뒤 다시 시도한다. */
async function postJson<T>(url: string, body: unknown, retries = 1): Promise<{ ok: true; data: T } | { ok: false; status: number; data: ApiError }> {
  for (let i = 0; ; i++) {
    try {
      const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const data = await res.json().catch(() => ({}));
      if (res.ok) return { ok: true, data: data as T };
      if ((res.status === 404 || data?.code === "NOT_LATEST") && i < retries) {
        await sleep(1200);
        continue;
      }
      return { ok: false, status: res.status, data: data as ApiError };
    } catch {
      return { ok: false, status: 0, data: { error: "네트워크 연결을 확인해 주세요" } };
    }
  }
}

/** 오디오 요소에 음성을 걸고 재생한다. */
function playAudio(el: HTMLAudioElement, url: string, handlers: { onEnded: () => void; onError: () => void }) {
  el.src = url;
  el.onended = handlers.onEnded;
  el.onerror = handlers.onError;
  return el.play();
}

function parseError(err: Error): ApiError | null {
  try {
    const info = JSON.parse(err.message) as ApiError;
    return typeof info === "object" && info ? info : null;
  } catch {
    return null;
  }
}

const noSubscribe = () => () => {};

export function ChatView(props: ChatViewProps) {
  const { character } = props;
  const headerId = useId();
  // 고정 상태창을 켠 작품만 답변 끝의 상태창 태그를 본문에서 뺀다 (끈 작품은 같은 모양의 글도 본문 그대로).
  const statusWindowOn = Boolean(character.statusWindow);
  const router = useRouter();
  const settings = useChatSettings();
  const [room, setRoom] = useState(props.room);
  const [notes, setNotes] = useState(props.notes);
  const [modelId, setModelId] = useState(props.initialModelId);
  const [points, setPoints] = useState(props.wallet.points);
  const [input, setInput] = useState("");
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [variants, setVariants] = useState(props.initialVariants);
  const [extras, setExtras] = useState<Record<string, MessageExtras>>(props.initialExtras);
  const [imageRatings, setImageRatings] = useState(props.imageRatings);
  const [block, setBlock] = useState(props.block);
  const [paidError, setPaidError] = useState("");
  const [insufficient, setInsufficient] = useState("");
  const [showOffer, setShowOffer] = useState(false);
  // 직접 열 때만 접힌 제안을 초기화한다. 닫을 때 다시 마운트하면 '나중에'가 무효화된다.
  const [offerVersion, setOfferVersion] = useState(0);
  const [dialog, setDialog] = useState<DialogState>(null);
  const [viewer, setViewer] = useState<{ messageId: string; attachment: MessageAttachment } | null>(null);
  const [imageLoading, setImageLoading] = useState<string[]>([]);
  const [estimate, setEstimate] = useState<ListenEstimate | null>(null);
  const [audio, setAudio] = useState<{ id: string; state: "loading" | "playing" } | null>(null);
  const [helping, setHelping] = useState<"suggest" | "impersonate" | null>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const choicesRef = useRef<HTMLUListElement>(null);
  const [trigger, setTrigger] = useState<Trigger>("submit");
  /** 입력창 이미지 토글 (보내면 꺼진다) */
  const [imageNext, setImageNext] = useState(false);
  const [showLatest, setShowLatest] = useState(false);
  const [stopping, setStopping] = useState(false);
  const stopPending = useRef(false);
  const [reconnecting, setReconnecting] = useState(false);
  const [rejected, setRejected] = useState("");
  /** 답장이 가지 않았거나 답변을 받지 못했을 때의 안내. orphan은 저장됐지만 답변을 받지 못한 내 메시지의 ID다 */
  const [failed, setFailed] = useState<{ message: string; orphan?: string } | null>(null);
  /** 첫 답장 전에 장면 전체를 펼쳤는지, 대화가 쌓인 뒤 위쪽의 장면을 펼쳤는지 */
  const [reading, setReading] = useState(false);
  // 쓰던 문장 뒤에 다음 초안을 이미 입력했을 때 실패한 요청이 이를 덮어쓰지 않는다.
  const returnInput = (text: string) => {
    if (inputRef.current?.value.trim()) setRejected(text);
    else setInput(text);
  };
  // 대화방 정보: 넓은 화면은 옆 패널(열림 상태를 기기에 기억), 좁은 화면은 서랍. 둘 다 같은 메뉴 패널·대화창(menuPanel)을 연다.
  const [infoOpen, toggleInfo] = useRoomInfoPanel();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [menuPanel, setMenuPanel] = useState<MenuPanel | null>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  // 메뉴 패널·대화창은 여는 버튼(trigger) 없이 열려서, 닫히면 초점이 문서 처음으로 간다.
  // 연 항목을 기억했다가 닫히는 효과가 끝난 뒤 돌려준다. 서랍 안 항목은 서랍과 함께 사라지므로 메뉴 버튼으로 돌려준다.
  const menuOpener = useRef<HTMLElement | null>(null);
  const openMenuPanel = (panel: MenuPanel) => {
    const active = document.activeElement;
    menuOpener.current = active instanceof HTMLElement && active !== document.body ? active : null;
    setMenuPanel(panel);
  };
  const onMenuPanelChange = (panel: MenuPanel | null) => {
    setMenuPanel(panel);
    if (panel !== null) return;
    const opener = menuOpener.current;
    menuOpener.current = null;
    window.setTimeout(() => {
      if (document.activeElement && document.activeElement !== document.body) return;
      (opener?.isConnected ? opener : menuButtonRef.current)?.focus();
    }, 300);
  };
  const [pending, startTransition] = useTransition();

  // 일부 모바일 브라우저는 키보드가 열려도 dvh가 줄지 않는다. 확대 중에는 원래 레이아웃을 유지한다.
  const frameRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const frame = frameRef.current;
    const viewport = window.visualViewport;
    if (!frame || !viewport) return;
    const resize = () => {
      const keyboard = viewport.scale === 1 && window.innerHeight - viewport.height > 80;
      if (keyboard) {
        frame.style.setProperty("--room-height", `${viewport.height}px`);
        frame.style.marginTop = `${Math.max(0, viewport.offsetTop)}px`;
      } else {
        frame.style.removeProperty("--room-height");
        frame.style.removeProperty("margin-top");
      }
    };
    resize();
    viewport.addEventListener("resize", resize);
    viewport.addEventListener("scroll", resize);
    return () => {
      viewport.removeEventListener("resize", resize);
      viewport.removeEventListener("scroll", resize);
    };
  }, []);

  const scrollRef = useRef<HTMLDivElement>(null);
  const stickToBottom = useRef(Boolean(props.initialMessages.length || props.activeGeneration));
  const lastScrollTop = useRef(0);
  const restoreTop = useRef<number | null>(null);
  const lastTrigger = useRef<Trigger>("submit");
  /** 이 화면이 받고 있는 생성 (보낸 것 또는 이어 받는 것). 중단·이어보기·답변 뒤 이미지에 쓴다 */
  const [streamInfo, setStreamInfo] = useState<GenerationInfo | null>(null);
  const generationRef = useRef<GenerationInfo | null>(props.activeGeneration);
  /** 서버가 알려 준 생성 결과 (스트림 끝 data-end) */
  const endRef = useRef<GenerationEnd | null>(null);
  /** 이 화면이 받은 마지막 답변의 실제 차감 내역 (그 답변이 보이는 동안 답변 아래에 보여 준다) */
  const [receipt, setReceipt] = useState<{ messageId: string; text: string; receipt: ReplyReceipt } | null>(null);
  /** 들어왔을 때 생성 중이던 답변을 이어 받는 중 (이어보기 응답이 오기 전에도 입력을 막는다) */
  const [resuming, setResuming] = useState(Boolean(props.activeGeneration));
  /** 화면이 다시 붙으면 이어 받을 답변이 있다 (첫 진입, 또는 받던 중 화면이 떨어짐) */
  const pendingResume = useRef(Boolean(props.activeGeneration));
  const resumeToken = useRef(0);
  const resumeTries = useRef(0);
  // 들어왔을 때 재생성 중이었다면 끝났을 때 쓸 원래 답변(후보 목록·실패 복구)은 페이지가 그린 값이다.
  const resumedTarget =
    props.activeGeneration?.kind === "regenerate" ? props.initialMessages.find((m) => m.id === props.activeGeneration?.messageId) : undefined;
  const regenerateBase = useRef<string[]>(resumedTarget ? (props.initialVariants[resumedTarget.id] ?? [textOf(resumedTarget)]) : []);
  const regeneratePrev = useRef<{ id: string; text: string } | null>(resumedTarget ? { id: resumedTarget.id, text: textOf(resumedTarget) } : null);
  /** 이 화면이 맡은 생성 (보냈거나 이어 받은 것). 방 이벤트로 알게 된 생성 중 이것은 다시 이어 받지 않는다 */
  const handledGenerations = useRef(new Set<string>(props.activeGeneration ? [props.activeGeneration.id] : []));
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const roomRef = useRef(room);
  const modelRef = useRef(modelId);
  const variantsRef = useRef(variants);
  const extrasRef = useRef(extras);
  useEffect(() => {
    roomRef.current = room;
    modelRef.current = modelId;
    variantsRef.current = variants;
    extrasRef.current = extras;
  }, [room, modelId, variants, extras]);

  const readOnly = block !== null;
  // 성인 게이트(adult)와 사이트의 성인 콘텐츠 숨김(closed)은 지난 대화 내용까지 가린다
  const hideContent = block?.code === "adult" || block?.code === "closed";
  // 답변 본문 이미지: 보이는 에셋(잠긴 비공개 에셋 제외)의 코드와 허용된 주소만. 메모된 메시지가 다시 그려지지 않게 묶어 둔다.
  // 프롬프트 확장(custom_plus) 캐릭터는 캐릭터 이미지(감정 이미지·본문 이미지 코드)를 대화에 보여 주지 않는다.
  const showImages = templateShowsImages(character.systemTemplate);
  const { imagesEnabled, multiImage } = room;
  const bodyImages = useMemo(
    () => (showImages ? bodyImageOptions(character.images, props.imagePrefixes, { imagesEnabled, multiImage }) : NO_BODY_IMAGES),
    [showImages, character.images, props.imagePrefixes, imagesEnabled, multiImage],
  );

  // 잠긴 비공개 에셋은 제외한 얼굴만 사용한다. 사칭 설정을 바꿔도 지난 답변은 같은 기준으로 읽는다.
  const { speakers: roster, resolveSpeaker, resolveOpening } = useMemo(
    () => chatSpeakers(character.name, props.persona.name, character.cast, character.images),
    [character.cast, character.name, character.images, props.persona.name],
  );
  // 첫 대사: 시작 설정이 첫 대사 화자를 정했으면 표시 없는 대사는 그 인물이고, 본인 이름 표시는 본인 얼굴로 그린다.
  const openingSpeaker = props.opening.speaker;
  const openingResolve = useMemo(() => {
    if (!openingSpeaker) return resolveOpening;
    const main = { name: character.name, imageUrl: character.images[0]?.url, imageFace: character.images[0]?.face };
    return (name: string) => resolveOpening(name) ?? main;
  }, [resolveOpening, openingSpeaker, character.name, character.images]);
  const transcriptOf = (text: string, fallbackName: string) =>
    speakerTranscript(text, fallbackName, (name) => resolveSpeaker(name)?.name ?? character.name, roster);

  // ── 채팅방 설정 (낙관적 반영 → 서버 저장, 실패하면 되돌린다) ──────────
  const patchRoom = useCallback((patch: Partial<RoomState>, opts?: { local?: boolean }) => {
    const prev = roomRef.current;
    setRoom((r) => ({ ...r, ...patch }));
    if (opts?.local) return;
    const input: RoomSettingsInput = {};
    for (const key of ROOM_FIELDS) if (key in patch) Object.assign(input, { [key]: patch[key] });
    if (!Object.keys(input).length) return;
    void updateRoomSettings(prev.id, input).then((res) => {
      if (res.ok) return;
      toast.error(res.error);
      setRoom((r) => {
        const revert: Partial<RoomState> = {};
        for (const key of Object.keys(patch) as (keyof RoomState)[]) Object.assign(revert, { [key]: prev[key] });
        return { ...r, ...revert };
      });
    });
  }, []);

  // ── 첫 진입: 기기 설정 불러오기 ──────────────────────────────────────
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    void Promise.resolve(useChatSettings.persist.rehydrate()).then(() => {
      setSettled(true);
    });
    return () => audioRef.current?.pause();
  }, []);

  // 답변 뒤 새로고침으로 비공개 이미지가 해금되면 알려 준다.
  const lockedRef = useRef(character.lockedImages);
  useEffect(() => {
    if (character.lockedImages < lockedRef.current) {
      toast.success("새 이미지를 해금했어요", { description: "대화방 정보의 앨범에서 다시 볼 수 있어요." });
    }
    lockedRef.current = character.lockedImages;
  }, [character.lockedImages]);

  // ── 전송 ─────────────────────────────────────────────────────────────
  // 모델·답변 설정은 요청마다 body로 넘긴다 (페이지는 대화방마다 key로 새로 마운트된다).
  const [transport] = useState(
    () =>
      new DefaultChatTransport<ChatUIMessage>({
        api: "/api/chat",
        // 이어보기: 이 화면이 아는 생성(resumeStream body.generationId)이면 끝났어도 결과를 받고,
        // 모르면 방에서 생성 중인 답변을 받는다.
        prepareReconnectToStreamRequest: ({ id, body }) => {
          const gen = typeof body?.generationId === "string" ? `?gen=${encodeURIComponent(body.generationId)}` : "";
          return { api: `/api/chat/${encodeURIComponent(id)}/stream${gen}` };
        },
        prepareSendMessagesRequest: ({ messages, trigger, body }) => {
          const last = messages[messages.length - 1];
          const continueStory = Boolean(body?.continueStory);
          return {
            body: {
              ...body,
              roomId: props.room.id,
              trigger,
              message:
                trigger === "submit-message" && !continueStory && last?.role === "user" ? { id: last.id, text: textOf(last) } : undefined,
            },
          };
        },
      }),
  );

  const requestBody = (extra: Record<string, unknown> = {}) => {
    const s = useChatSettings.getState();
    return {
      modelId: modelRef.current,
      // 고르지 않았으면 보내지 않아 서버가 캐릭터 권장 최대 출력량을 쓴다.
      outputMultiplier: s.outputMultiplier,
      thinkingEffort: s.thinkingEffort,
      memoryLimit: s.memoryLimit,
      language: s.language,
      ...extra,
    };
  };

  /** 그날 첫 대화가 출석이 됐다. 잔액은 뒤따라 오는 차감 결과나 잔액 조회가 맞춘다. */
  const showAttendance = ({ reward, attendanceBonus, stamp }: ChatStreamData["attendance"]) => {
    const free = props.wallet.freeReply;
    toast.success(`오늘 출석 완료! ${reward.toLocaleString()}${POINT_NAME}을 받았어요`, {
      description: [
        attendanceBonus > 0 && `${stamp}번째 도장 보너스 ${attendanceBonus.toLocaleString()} 포함`,
        free ? `${free.name} 무료 답변 ${free.limit}회는 오늘 자정까지` : `${EVENT_BONUS_DAYS}일 동안 쓸 수 있어요`,
      ].filter(Boolean).join(" · "),
      position: "top-center",
    });
  };
  // 다른 화면에서 유저노트 확장이나 세부기억을 바꿔 값이 올랐을 수도 있다. 이 화면이 들고 있는 방 설정·노트도 새로 받은 값으로 맞춰야
  // 다시 보낼 때 같은 이유로 또 막히지 않는다. 평소 새로고침에서는 저장 중인 설정을 덮지 않도록 건드리지 않는다.
  const repricing = useRef(false);
  useEffect(() => {
    if (!repricing.current) return;
    repricing.current = false;
    setRoom(props.room);
    setNotes(props.notes);
  }, [props.room, props.notes]);

  /** show는 창이나 충전 카드로 알리지 않는 오류를 보여 줄 곳이다. 답장을 보내지 못했으면 입력창 위에 남긴다. */
  const handleApiError = (info: ApiError | null, fallback: string, show: (message: string) => void = message => { toast.error(message, { position: "top-center" }); }) => {
    const message = info?.error ?? fallback;
    if (info?.attendance) showAttendance(info.attendance);
    switch (info?.code) {
      case "INSUFFICIENT_POINTS":
      case "BONUS_ONLY":
        trackEvent("room_insufficient");
        setInsufficient(message);
        return;
      case "PAID_ONLY":
        return setPaidError(message);
      case "PRICE_CHANGED":
        // 화면을 열어 둔 사이 값이 올랐다. 차감 없이 멈췄으니 새 값을 불러와 보여 준다.
        repricing.current = true;
        router.refresh();
        void reloadWallet();
        return show(message);
      case "SUSPENDED":
        setBlock({ code: "suspended", message });
        return void toast.error(message, { position: "top-center" });
      case "CHAT_DISABLED":
        setBlock({ code: "private", message });
        return void toast.error(message, { position: "top-center" });
      default:
        show(message);
    }
  };

  const replyClock = useRef<{ generation: string; started: number; message?: string; seen?: boolean; finished?: boolean } | null>(null);
  /**
   * 화면을 열 때 이 회원이 어느 방에서도 메시지를 보낸 적이 없었는지 (광고 전환 '첫 대화'용).
   * 켜져 있는 동안 보내는 메시지에 표시를 달아 서버가 처음인지 확인하게 한다(다른 탭에서 먼저 보냈을 수 있다). 서버가 받으면 끈다.
   */
  const firstChatPending = useRef(props.firstChat === true);
  const { messages, sendMessage, regenerate, resumeStream, stop, status, setMessages, clearError } = useChat<ChatUIMessage>({
    id: props.room.id,
    messages: props.initialMessages,
    transport,
    generateId: createIdGenerator({ prefix: "u", size: 18 }),
    onData: (part) => {
      if (part.type === "data-balance") setPoints(part.data);
      if (part.type === "data-points") setPoints(part.data.balance);
      if (part.type === "data-generation") {
        // 서버가 정한 답변 ID·종류 (이어 받을 때는 여기서 처음 안다)
        generationRef.current = part.data;
        if (replyClock.current?.generation === part.data.id) replyClock.current.message = part.data.messageId;
        setStreamInfo(part.data);
        handledGenerations.current.add(part.data.id);
        lastTrigger.current = part.data.kind;
        setTrigger(part.data.kind);
      }
      if (part.type === "data-attendance") showAttendance(part.data);
      // 서버가 이 메시지를 받을 때 회원의 첫 메시지인지 확인했다 → 광고 전환 '첫 대화'를 보낸다.
      if (part.type === "data-firstChat") reportAdConversion("first_chat");
      // 서버가 메시지를 받았으니(처음이든 아니든) 더 묻지 않는다.
      if (part.type === "data-points" && generationRef.current?.kind === "submit") firstChatPending.current = false;
      if (part.type === "data-end") endRef.current = part.data;
    },
    onError: (err) => {
      // 이어보기의 GET 자체가 실패하면 SDK는 onFinish를 부르지 않는다. 연결 오류는 여기서만 재시도한다.
      if (isDisconnect(err) && generationRef.current) {
        if (!stopPending.current) scheduleResume();
        return;
      }
      setStreamInfo(null);
      const info = parseError(err);
      const busyElsewhere = info?.code === "GENERATING";
      generationRef.current = null;
      setReconnecting(false);
      if (busyElsewhere) toast.message(info.error ?? "다른 화면에서 답변을 만들고 있어요", { description: "만들고 있는 답변을 이어서 보여 드릴게요." });
      else if (lastTrigger.current !== "submit") handleApiError(info, "응답을 받지 못했어요. 잠시 후 다시 시도해 주세요.");
      // 서버가 이유를 밝히지 않은 실패는 메시지를 저장한 뒤 답변을 만들다 멈춘 것이다.
      else handleApiError(info, "답변을 받지 못했어요.", message => setFailed({ message, orphan: info ? undefined : lastSent() }));
      // 서버가 요청을 거절했다면(사용자 메시지 미저장) 낙관적으로 추가한 메시지를 되돌린다.
      if (info && lastTrigger.current === "submit") {
        setMessages((prev) => {
          const last = prev[prev.length - 1];
          if (last?.role !== "user") return prev;
          returnInput(textOf(last));
          return prev.slice(0, -1);
        });
      }
      // 재생성이 거절되면 원래 답변을 되살린다.
      if (lastTrigger.current === "regenerate" && regeneratePrev.current) restorePrevious();
      // 같은 방에서 다른 화면(탭·기기)이 만들고 있으면 그 답변을 이어 받는다 (요청이 끝난 뒤에).
      if (busyElsewhere) setTimeout(() => void resumeGeneration(null), 0);
    },
    onFinish: ({ message, isAbort, isError, isDisconnect: disconnected }) => {
      if (disconnected) return;
      // 사용자가 누른 중단은 stopGeneration이 서버 결과로 마무리한다.
      if (isAbort || stopPending.current) return;
      setReconnecting(false);
      const gen = generationRef.current;
      const end = endRef.current;
      generationRef.current = null;
      endRef.current = null;
      resumeTries.current = 0;
      if (isError || message.role !== "assistant") return;
      if (replyClock.current && replyClock.current.generation === gen?.id && end?.status === "done" && !end.receipt?.refunded && end.receipt?.freeReply !== "returned") {
        replyClock.current.finished = true;
      }
      finishReply(message.id, textOf(message), gen, end);
    },
  });

  /** 답변이 끝난 뒤 화면 정리: 후보 목록, 메시지 수, 답변 뒤 장면 이미지. 빈 답변이면 되돌린다. */
  const finishReply = (id: string, text: string, gen: GenerationInfo | null, end: GenerationEnd | null) => {
    setStreamInfo(null);
    const kind = gen?.kind ?? lastTrigger.current;
    const stopped = end?.status === "stopped";
    if (!text.trim()) {
      if (kind === "regenerate") restorePrevious();
      else setMessages((prev) => prev.filter((m) => m.id !== id));
      if (!stopped) {
        const message = end?.refunded ? "답변이 비어 있어 차감을 취소했어요." : "답변이 비어 있어요.";
        if (kind === "submit") setFailed({ message, orphan: lastSent() });
        else toast.error(message + " 잠시 후 다시 시도해 주세요.", { position: "top-center" });
      }
      else if (end.refunded) toast.message("답변이 나오기 전에 멈춰서 대화 차감을 취소했어요.", { position: "top-center" });
      return;
    }
    // 확정된 차감 내역 (끊긴 답변이면 돌려준 몫까지 반영)
    if (end?.receipt) {
      const r = end.receipt;
      setPoints(r.balance);
      setReceipt({ messageId: id, text, receipt: r });
      if (r.refunded > 0) {
        toast.message(`답변이 중간에 끊겨 ${r.refunded.toLocaleString()}${POINT_NAME} 차감을 취소했어요`, {
          description: `본문이 ${TRUNCATED_REFUND_CHARS.toLocaleString()}자보다 짧게 끊긴 답변은 차감하지 않아요. 답변은 그대로 남겨 둘게요.`,
        });
      } else if (r.returned > 0) {
        toast.message(`답변이 중간에 끊겨 긴 답변 값 ${r.returned.toLocaleString()}${POINT_NAME}을 돌려드렸어요`);
      } else if (r.freeReply === "returned") {
        toast.message("답변이 중간에 끊겨 오늘 무료 답변 횟수를 돌려드렸어요", { description: "답변은 그대로 남겨 둘게요." });
      }
    }
    // 이어쓰기 응답은 직전 답변 뒤에 이어 붙어 오므로 이번 단계만 남긴다.
    if (kind === "continue") {
      setMessages((prev) => prev.map((m) => (m.id === id ? { ...m, parts: [{ type: "text", text }] } : m)));
    }
    const count = kind === "regenerate" ? regenerateBase.current.length : 0;
    const layout = end?.layout ?? gen?.layout ?? { format: "chat" as const };
    if (count || layout.format !== "chat") {
      setExtras((e) => ({
        ...e,
        [id]: {
          ...e[id],
          attachments: e[id]?.attachments ?? [],
          layouts: appendLayout(e[id]?.layouts, count, {
            ...layout,
            ...(layout.format !== "chat" && (stopped || end?.receipt?.truncated) && { incomplete: true }),
          }),
        },
      }));
    }
    setVariants((v) => ({ ...v, [id]: kind === "regenerate" ? [...regenerateBase.current, text] : [text] }));
    // 답변 뒤 이미지는 여러 화면이 같이 보고 있어도 한 번만 만든다 (생성 ID로 서버가 확인).
    const generationId = gen?.id;
    // 성인 장면 모드: 대화 모델이 본문에 이미지 자리를 넣었으면 그 자리에 바로 그린다 (Venice 채팅처럼 확인 없이).
    // 성인 장면 모드에서 본문 장면 이미지를 켠 방: 대화 모델이 본문에 이미지 자리를 넣었으면 그 자리에 바로 그린다 (Venice 채팅처럼 확인 없이).
    const inlineImage =
      props.explicitScene &&
      roomRef.current.imagesEnabled &&
      roomRef.current.inlineImages &&
      props.sceneImageCost !== null &&
      !stopped &&
      Boolean(parseAssistantText(text, { statusWindow: statusWindowOn }).image);
    if (kind === "regenerate") {
      // 이전 답변의 장면 이미지는 대화에서 빠지고 앨범에 남는다.
      setExtras((e) => (e[id] ? { ...e, [id]: { ...e[id], attachments: [] } } : e));
      if (inlineImage) void generateScene(id, false, true, generationId);
    } else {
      setRoom((r) => ({ ...r, messageCount: r.messageCount + (kind === "submit" ? 2 : 1) }));
      const r = roomRef.current;
      if (r.autoImage && r.imagesEnabled && props.sceneImageCost !== null) void generateScene(id, true, true, generationId);
      // 입력창 이미지 토글: 보낼 때 이미 동의했으므로 확인 없이 정가로 만든다. 사용자가 생성을 멈춘 답변은 그리지 않는다.
      else if ((gen?.withImage || inlineImage) && !stopped && r.imagesEnabled && props.sceneImageCost !== null) {
        void generateScene(id, false, inlineImage, generationId);
      }
    }
    router.refresh();
  };

  /** 받던 답변을 버리고 원래대로 (재생성이면 이전 답변, 아니면 답변 자리를 지운다) */
  const discardReply = (id: string, kind: Trigger) => {
    if (kind === "regenerate") restorePrevious();
    else setMessages((prev) => prev.filter((m) => m.id !== id));
  };

  /** 재생성 답변을 이어 받기 전에, 끝났을 때 쓸 원래 답변(후보 목록·실패 복구)을 지금 화면 상태로 잡아 둔다. */
  const captureRegenerateTarget = (target: ChatUIMessage | undefined, list = variantsRef.current) => {
    regeneratePrev.current = target ? { id: target.id, text: textOf(target) } : null;
    regenerateBase.current = target ? (list[target.id] ?? [textOf(target)]) : [];
  };

  /**
   * 생성 중인 답변을 이어 받는다 (들어왔을 때·화면이 다시 붙을 때·연결이 끊긴 뒤·다른 화면이 만들고 있을 때).
   * 부르는 곳은 모두 이전 요청이 멈추거나 끝난 뒤이고, 겹친 이어보기는 SDK가 앞의 것을 끊는다.
   * (숨겨졌다 다시 보인 화면의 status는 아직 'streaming'일 수 있어 status로 막지 않는다.)
   * 이어보기는 그 답변을 비우고 처음부터 다시 채우므로, 재생성이면 끝났을 때 쓸 원래 답변이 먼저 잡혀 있어야 한다
   * (이 화면이 보낸 것은 보낼 때, 들어왔을 때 받은 것은 페이지 값으로, 방 이벤트로 안 것은 applySyncs에서, 종류를 모르면 여기서).
   */
  const resumeGeneration = async (info?: GenerationInfo | null) => {
    if (info !== undefined) generationRef.current = info;
    // 다른 화면이 만들고 있는 답변: 종류를 아직 모르니 재생성일 때를 대비해 마지막 답변을 잡아 둔다.
    if (info === null) captureRegenerateTarget(messagesRef.current.findLast((m) => m.role === "assistant"));
    const gen = generationRef.current;
    endRef.current = null;
    if (gen) {
      handledGenerations.current.add(gen.id);
      lastTrigger.current = gen.kind;
      setTrigger(gen.kind);
    }
    const token = ++resumeToken.current;
    setReconnecting(false);
    setResuming(true);
    try {
      await resumeStream(gen ? { body: { generationId: gen.id } } : undefined);
      // GET 204(서버에 도달하지 않았거나 취소된 요청)는 SDK가 onFinish 없이 종료한다.
      // 정상 완료·오류·중단·재시도에서는 이미 생성 ID 또는 토큰이 바뀌었다.
      if (gen && resumeToken.current === token && generationRef.current?.id === gen.id) {
        generationRef.current = null;
        setStreamInfo(null);
        resumeTries.current = 0;
        if (gen.kind === "submit" && !gen.messageId) {
          setMessages((prev) => {
            const last = prev.at(-1);
            if (last?.role !== "user") return prev;
            returnInput(textOf(last));
            return prev.slice(0, -1);
          });
        } else if (gen.kind === "regenerate") restorePrevious();
        if (gen.kind === "submit") setFailed({ message: "연결이 끊겼어요. 작성한 답장은 남아 있어요.", orphan: gen.messageId && messagesRef.current.at(-1)?.role === "user" ? lastSent() : undefined });
        else toast.message("이어 받을 답변이 없어요", { description: "대화를 확인하고 다시 시도해 주세요.", position: "top-center" });
      }
    } finally {
      if (resumeToken.current === token) setResuming(false);
    }
  };

  /** 연결이 끊긴 답변을 다시 받는다. 화면이 보일 때 조금 기다렸다가 시도한다. */
  const scheduleResume = () => {
    if (resumeTries.current >= 5) {
      generationRef.current = null;
      setStreamInfo(null);
      setReconnecting(false);
      return void toast.error("연결이 끊겨 답변을 받지 못했어요", { description: "새로고침하면 저장된 답변을 볼 수 있어요.", position: "top-center" });
    }
    const token = ++resumeToken.current;
    const interrupted = generationRef.current?.id;
    setReconnecting(true);
    setResuming(false);
    const run = () => {
      if (token !== resumeToken.current || !interrupted || generationRef.current?.id !== interrupted || stopPending.current || !scrollRef.current?.clientHeight) return;
      resumeTries.current += 1;
      void resumeGeneration();
    };
    if (document.visibilityState === "visible") return void setTimeout(run, 1000 * (resumeTries.current + 1));
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      document.removeEventListener("visibilitychange", onVisible);
      run();
    };
    document.addEventListener("visibilitychange", onVisible);
  };

  /**
   * 사용자가 누른 중단. 화면의 수신을 멈추고 서버의 생성도 멈춘 뒤, 서버에 남은 결과로 맞춘다.
   * 본문이 나온 뒤면 받은 부분까지 저장되고, 나오기 전이면 차감한 드립을 돌려받는다.
   */
  const stopGeneration = async () => {
    if (stopPending.current) return;
    stopPending.current = true;
    setStopping(true);
    setReconnecting(false);
    resumeToken.current++;
    setResuming(false);
    try {
      await requestStop();
    } finally {
      stopPending.current = false;
      setStopping(false);
    }
  };

  const requestStop = async () => {
    const gen = generationRef.current;
    void stop();
    if (!gen) return;
    const res = await postJson<StopResult>(`/api/chat/${encodeURIComponent(props.room.id)}/stop`, { generationId: gen.id }, 0);
    generationRef.current = null;
    endRef.current = null;
    setStreamInfo(null);
    if (!res.ok) return void toast.error(res.data.error ?? "멈추지 못했어요. 새로고침해 주세요.");
    const result = res.data;
    setPoints(result.balance);
    const id = result.messageId || gen.messageId;
    if (result.status === "streaming") {
      // 아직 멈추는 중이면 끝날 때까지 이어 본다.
      stopPending.current = false;
      return void resumeGeneration({ ...gen, messageId: id });
    }
    if (result.text) {
      // 화면에 다 오기 전에 멈췄을 수 있어 서버에 저장된 답변으로 맞춘다.
      const parts = [{ type: "text" as const, text: result.text }];
      setMessages((prev) =>
        prev.some((m) => m.id === id) ? prev.map((m) => (m.id === id ? { ...m, parts } : m)) : [...prev, { id, role: "assistant", parts }],
      );
      return finishReply(id, result.text, { ...gen, layout: result.layout ?? gen.layout, messageId: id }, { status: result.status === "done" ? "done" : "stopped", refunded: false });
    }
    if (result.status === "cancelled") {
      // 서버에 닿기 전에 멈췄다: 아무것도 저장·차감되지 않았다.
      if (gen.kind === "submit") {
        setMessages((prev) => {
          const last = prev[prev.length - 1];
          if (last?.role !== "user") return prev;
          returnInput(textOf(last));
          return prev.slice(0, -1);
        });
      } else if (gen.kind === "regenerate") restorePrevious();
      return;
    }
    discardReply(id, gen.kind);
    if (result.status === "failed") toast.error(result.refunded ? "응답을 만들지 못해 대화 차감을 취소했어요." : "응답을 만들지 못했어요. 잠시 후 다시 시도해 주세요.", { position: "top-center" });
    else if (result.refunded) toast.message("답변이 나오기 전에 멈춰서 대화 차감을 취소했어요.", { position: "top-center" });
  };

  const restorePrevious = () => {
    const prev = regeneratePrev.current;
    if (!prev) return;
    setMessages((list) =>
      list.some((m) => m.id === prev.id)
        ? list.map((m) => (m.id === prev.id ? { ...m, parts: [{ type: "text", text: prev.text }] } : m))
        : [...list, { id: prev.id, role: "assistant", parts: [{ type: "text", text: prev.text }] }],
    );
    regeneratePrev.current = null;
  };

  const busy = status === "submitted" || status === "streaming" || resuming || reconnecting || stopping;
  const { wallet, reload: reloadWallet } = useRoomBalance(room.id, props.wallet, points, busy || readOnly || !!room.adminTest, setPoints);
  const userTurns = messages.filter((m) => m.role === "user").length;
  const selectedModel = props.models.find((m) => m.id === modelId) ?? props.models[0];
  const lastMessage = messages[messages.length - 1];
  const waiting = status === "submitted" || (resuming && status !== "streaming");
  const pendingReply = waiting && (lastMessage?.role === "user" || trigger === "continue");

  // 이 화면에서 새로 보낸 답변만 잰다. 전송 시각과 생성 ID는 메모리에만 둔다.
  useEffect(() => {
    const clock = replyClock.current;
    if (hideContent || !clock || lastMessage?.role !== "assistant" || clock.message !== lastMessage.id) return;
    if (clock.seen && !clock.finished) return;
    return whenVisible(contentRef.current?.querySelector("[data-reader-reply]"), () => {
      if (clock !== replyClock.current) return;
      const ms = elapsedMs(clock.started);
      if (!clock.seen) trackEvent("reader_first_text", { ms });
      clock.seen = true;
      if (clock.finished) {
        trackEvent("reader_answer_visible", { ms });
        replyClock.current = null;
      }
    });
  }, [lastMessage, busy, hideContent]);

  const messagesRef = useRef(messages);
  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);
  const lastSent = () => messagesRef.current.findLast((m) => m.role === "user")?.id;

  // ── 다른 탭·기기 화면과 맞추기 (방 이벤트) ───────────────────────────
  // 받거나 보내는 중에는 모아 두었다가 끝난 뒤 반영한다 (스트리밍 중인 답변과 겹치지 않게).
  const pendingSyncs = useRef<RoomSync[]>([]);
  const busyRef = useRef(busy);
  const applySyncs = () => {
    if (!pendingSyncs.current.length) return;
    const syncs = pendingSyncs.current;
    pendingSyncs.current = [];
    const result = applyRoomSyncs(
      { messages: messagesRef.current, variants: variantsRef.current, extras: extrasRef.current },
      syncs,
      (id) => handledGenerations.current.has(id),
    );
    // 묶음은 1초 이상 간격으로 오므로 다음 반영 전에 화면이 다시 그려져 ref도 새 상태가 된다.
    const { state } = result;
    if (result.changed.messages) {
      setMessages(state.messages);
      if (!room.adminTest) void reloadWallet();
    }
    if (result.changed.variants) setVariants(state.variants);
    if (result.changed.extras) setExtras(state.extras);
    if (result.messageCount !== null) {
      const messageCount = result.messageCount;
      setRoom((r) => (r.messageCount === messageCount ? r : { ...r, messageCount }));
    }
    // 다른 화면이 만들고 있는 답변을 이어 받는다.
    const info = result.resume;
    if (info) {
      if (info.kind === "regenerate") captureRegenerateTarget(state.messages.find((m) => m.id === info.messageId), state.variants);
      void resumeGeneration(info);
    }
  };
  useEffect(() => {
    busyRef.current = busy;
    if (!busy) applySyncs();
    // busy가 바뀔 때만 실행한다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [busy]);
  useRoomEvents({
    roomId: props.room.id,
    seq: props.syncSeq,
    enabled: !hideContent,
    onSync: (sync) => {
      pendingSyncs.current.push(sync);
      if (!busyRef.current) applySyncs();
    },
  });

  // 들어왔을 때 생성 중이던 답변이 있으면 이어 받는다 (새로고침·다른 기기).
  // useChat은 화면이 떨어질 때(다른 페이지로 이동해 숨겨질 때, 개발 모드의 StrictMode 재실행) 수신을 멈추므로,
  // 받던 답변이 남아 있으면 다시 붙을 때 이어 받는다. 서버는 그동안에도 계속 만들고 있다.
  useEffect(() => {
    const token = resumeToken;
    if (pendingResume.current && generationRef.current) {
      pendingResume.current = false;
      void resumeGeneration();
    }
    return () => {
      token.current++;
      if (generationRef.current) pendingResume.current = true;
    };
    // 붙고 떨어질 때만 실행한다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 모델이 답변·상태창 값에 그대로 쓴 {{user}}·{{char}}는 화면에서 이름으로 바꾼다 (저장된 답변은 그대로).
  const names = useMemo(() => ({ user: props.persona.name, char: character.name }), [props.persona.name, character.name]);
  // 내 말의 이름표는 이야기 속 호칭('당신')과 다르다.
  const userLabel = readerLabel(props.persona);
  // 고정 상태창: 지금 보이는 답변들의 원문에서 값을 읽는다. 후보 바꾸기·다시 생성·분기·수정을 그대로 따라가고,
  // 스트리밍 중에는 태그의 값이 하나씩 닫히는 대로 바뀐다. 답변이 빼먹은 항목은 앞 답변(없으면 시작 값)을 이어 보여 준다.
  const statusWindow = hideContent ? null : character.statusWindow;
  // 상태창 단축어 버튼: 입력창에 그 단축어를 넣는다(이미 쓴 단축어는 바꿔 끼우고 쓰던 글은 남긴다). 바로 보내지 않는다.
  const insertCommand = (command: string) =>
    setInput((prev) => inputWithCommand(prev, command, character.commands.filter((c) => !c.retired)));
  const statusValues = useMemo(() => {
    if (!statusWindow) return null;
    const values = currentStatusWindow(statusWindow, messages.filter((m) => m.role === "assistant").map(textOf));
    return Object.fromEntries(Object.entries(values).map(([id, value]) => [id, fillPlaceholders(value, names)]));
  }, [statusWindow, messages, names]);

  // ── 메시지 1회 차감액 (서버와 같은 계산. 보낼 때 이 값을 함께 보내 서버가 더 받지 못하게 한다) ──
  const hasMemoryPass = wallet.passes.some((p) => p.kind === "memory_plus");
  // 출석 무료 답변이 남은 모델이면 기본 차감이 없다. 충전 안내는 무료 횟수를 빼고 원래 가격(regularCost)으로 계산한다.
  const costOf = useCallback((model: ChatModelInfo, freeReply = freeRepliesFor(wallet, model.id) > 0): CostBreakdown => {
    const { multiplier, thinking } = chatOutputSettings({
      model,
      settings: character.chatSettings,
      requested: { multiplier: settings.outputMultiplier, thinking: settings.thinkingEffort },
    });
    const price = messageCost({
      adminTest: room.adminTest,
      model,
      multiplier,
      thinking,
      unlimitedPass: wallet.passes.some((p) => p.kind === "unlimited"),
      freeReply,
      noteExtended: Boolean(notes.find((n) => n.id === room.userNoteId)?.extended),
      memoryChunks: room.detailedMemory && hasMemoryPass ? room.memoryChunks : 0,
    });
    return { ...price, multiplier, recommended: settings.outputMultiplier === undefined };
  }, [notes, room, character, settings.outputMultiplier, settings.thinkingEffort, wallet, hasMemoryPass]);
  const priceOf = useCallback((model: ChatModelInfo) => costOf(model).total, [costOf]);
  const cost = useMemo(() => (selectedModel ? costOf(selectedModel) : null), [selectedModel, costOf]);
  const regularCost = useMemo(() => (selectedModel ? costOf(selectedModel, false) : null), [selectedModel, costOf]);
  const freeLeft = selectedModel ? freeRepliesFor(wallet, selectedModel.id) : 0;
  /** 화면이 보여 준 값과 무료 답변 여부. 서버는 이보다 더 받아야 하면 보내지 않고 알린다 */
  const quoted = (id: string) => {
    const model = props.models.find((m) => m.id === id);
    if (!model) return {};
    const { total, freeReply } = costOf(model);
    return { quotedCost: total, ...(freeReply && { freeReply }) };
  };
  const resetLength = () => {
    settings.set({ outputMultiplier: 1, thinkingEffort: "low" });
    setInsufficient("");
    toast.message("답변 길이를 기본으로 바꿨어요", { description: "이 기기의 모든 대화에 적용돼요. 채팅방 설정에서 다시 고를 수 있어요." });
  };

  // 지금 보내는 대화가 출석이 되면 그 보상이 차감보다 먼저 들어온다.
  const spendable = wallet.spendable + (wallet.attendByChat ? CHECKIN_REWARD : 0);
  const left = cost && repliesLeft(spendable, cost.total);
  const low = left !== null && left <= 2 && wallet.points === points;
  /** 지금 설정으로는 보낼 수 없다. 제작자가 준비한 첫 답장을 접어 이어갈 방법이 첫 화면에 들어오게 한다 */
  // 관리자 테스트 방은 차감하지 않으므로 모자람 안내를 띄우지 않는다.
  const short = !room.adminTest && (!!insufficient || (low && left === 0));

  // ── 스크롤 · 읽던 위치 복원 ─────────────────────────────────
  // 맨 아래 따라가기는 마지막 답변 아래의 고정 상태창 카드 끝까지 내려가지 않는다(followTop).
  // 답변이 끝나 카드가 나타날 때 읽던 답변 끝을 화면에 남기고, 카드는 윗부분만 보인다. 나머지는 이용자가 내려서 본다.
  const statusRef = useRef<HTMLElement>(null);
  // 포털의 대상은 그대로 두고 그 상자만 이동한다. 위치를 바꿔도 탭·펼침·움직임 상태가 유지된다.
  const hydrated = useSyncExternalStore(noSubscribe, () => true, () => false);
  const [statusHost] = useState(() => typeof document === "undefined" ? null : document.createElement("div"));
  const topSlot = useRef<HTMLDivElement>(null);
  const bottomSlot = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const slot = room.statusTop ? topSlot.current : bottomSlot.current;
    if (!slot || !statusHost || !statusWindow) return;
    slot.appendChild(statusHost);
    return () => statusHost.remove();
  }, [room.statusTop, statusWindow, statusHost]);
  const followTop = useCallback((el: HTMLDivElement) => {
    const bottom = el.scrollHeight - el.clientHeight;
    const card = statusRef.current;
    // 답변을 쓰는 동안 숨긴 카드(높이 0)는 없는 것으로 본다.
    if (!card || !el.contains(card) || !card.offsetHeight) return bottom;
    const cardTop = card.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop;
    const height = card.offsetHeight;
    const peek = height <= el.clientHeight * STATUS_FULL_SHARE ? height : Math.min(height, Math.max(STATUS_PEEK_MIN, el.clientHeight * STATUS_PEEK_SHARE));
    return Math.max(0, Math.min(bottom, cardTop + peek - el.clientHeight));
  }, []);
  const contentRef = useRef<HTMLDivElement>(null);
  const follow = useCallback((el: HTMLDivElement) => {
    if (!el.clientHeight) return;
    if (restoreTop.current !== null) {
      el.scrollTop = restoreTop.current;
      if (el.scrollTop >= restoreTop.current - 1) restoreTop.current = null;
    } else if (stickToBottom.current) {
      const target = followTop(el);
      if (el.scrollTop < target) el.scrollTop = target;
    }
    lastScrollTop.current = el.scrollTop;
    setShowLatest(followTop(el) - el.scrollTop > 36);
  }, [followTop]);

  const fromRoom = !readOnly && !busy && !props.own && !character.nonCommercial && !!props.readingKey
    && !!selectedModel && !!cost && cost.total > 0;
  const storePath = fromRoom ? "/store?from=chat" : "/store";
  const enterStore = () => {
    if (fromRoom && props.readingKey && selectedModel) {
      storeVisit.begin({ userId: props.viewerId, roomId: room.id, modelId: selectedModel.id, readingKey: props.readingKey,
        output: { outputMultiplier: settings.outputMultiplier, thinkingEffort: settings.thinkingEffort } });
    } else storeVisit.clear();
  };

  // 결제창으로 떠날 때만 같은 탭에 한시적으로 보관한다. 서버·URL·분석에는 보내지 않는다.
  const saveReading = async (slot: string) => {
    const draft = inputRef.current?.value ?? input;
    if (!props.readingKey) return !draft && !rejected;
    try {
      await saveCheckoutReading(props.readingKey, slot, {
        draft, rejected, top: scrollRef.current?.scrollTop ?? lastScrollTop.current, following: stickToBottom.current,
      });
      return true;
    } catch { return !draft && !rejected; }
  };
  useEffect(() => {
    if (!props.readingKey || readOnly) return;
    const field = inputRef.current;
    const el = scrollRef.current;
    if (!el || !field) return;
    // StrictMode의 첫 setup/cleanup 뒤 살아 있는 화면에서만 일회용 사본을 꺼낸다.
    let active = true;
    queueMicrotask(async () => {
      if (!active || !props.readingKey) return;
      try {
        const result = await takeCheckoutReading(props.readingKey, sessionStorage);
        if (!result || !active || field !== inputRef.current) return;
        trackEvent("room_checkout_return", { outcome: result.outcome, test: result.test });
        const saved = result.reading;
        if (saved.draft && !field.value) setInput(saved.draft);
        if (saved.rejected) setRejected(saved.rejected);
        stickToBottom.current = saved.following;
        restoreTop.current = saved.following ? null : saved.top;
        follow(el);
      } catch { /* 저장소 미허용 시에도 방은 그대로 연다. */ }
    });
    return () => { active = false; };
  }, [props.readingKey, readOnly, follow]);

  // 일반 경로 전환은 문서가 살아 있는 동안만 복원한다.
  const rejectedAtLeave = useRef(rejected);
  useLayoutEffect(() => { rejectedAtLeave.current = rejected; }, [rejected]);
  useLayoutEffect(() => {
    const el = scrollRef.current;
    const field = inputRef.current;
    if (!el || !field || readOnly) {
      roomReadings.forget(room.id);
      return;
    }
    storeVisit.clear();
    const saved = roomReadings.take(room.id);
    if (saved) {
      // Activity가 DOM을 보존한 경우 이미 값이 있다. 완전 재마운트에서만 초기 초안을 채운다.
      if (saved.rejected) queueMicrotask(() => {
        if (inputRef.current === field) setRejected(current => current || saved.rejected || "");
      });
      if (saved.draft && !field.value) queueMicrotask(() => {
        if (inputRef.current === field && !field.value) setInput(saved.draft);
      });
      stickToBottom.current = saved.following;
      restoreTop.current = saved.following ? null : saved.top;
    }
    follow(el);
    return () => {
      if (el.clientHeight) lastScrollTop.current = el.scrollTop;
      roomReadings.put(room.id, {
        draft: field.value, rejected: rejectedAtLeave.current,
        top: lastScrollTop.current,
        following: stickToBottom.current,
      });
    };
  }, [room.id, readOnly, follow]);

  useEffect(() => {
    const el = scrollRef.current;
    const content = contentRef.current;
    if (!el || !content) return;
    const update = () => {
      if (settings.autoScroll || status !== "streaming") follow(el);
      else if (el.clientHeight) setShowLatest(followTop(el) - el.scrollTop > 36);
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(content);
    observer.observe(el);
    return () => observer.disconnect();
  }, [settings.autoScroll, status, follow, followTop, hideContent]);

  const onScroll = () => {
    const el = scrollRef.current;
    if (!el?.clientHeight) return;
    const target = followTop(el);
    if (restoreTop.current === null) {
      stickToBottom.current = followsReply(el.scrollTop, lastScrollTop.current, target, stickToBottom.current);
    }
    lastScrollTop.current = el.scrollTop;
    setShowLatest(target - el.scrollTop > 36);
  };
  const markUserScroll = () => { restoreTop.current = null; };
  const jumpToLatest = () => {
    restoreTop.current = null;
    stickToBottom.current = true;
    const el = scrollRef.current;
    if (el) follow(el);
  };

  // 크라운이 모자라 답장이 가지 않았으면 이유와 이어갈 버튼이 있는 카드를 바로 보인다. 글은 입력창에 남고, 휴대폰은 자판을 내려 카드 자리를 낸다.
  useEffect(() => {
    if (!insufficient) return;
    restoreTop.current = null;
    stickToBottom.current = true;
    if (scrollRef.current) follow(scrollRef.current);
    if (window.matchMedia("(pointer: coarse)").matches) inputRef.current?.blur();
  }, [insufficient, follow]);

  // ── 메시지 보내기 · 이어쓰기 ─────────────────────────────────────────
  // 이미지 토글은 자동 생성·본문 장면 이미지가 꺼져 있고 장면 이미지를 만들 수 있을 때만 쓴다 (켜져 있으면 어차피 매 답변 만든다).
  const canRequestImage =
    room.imagesEnabled && !room.autoImage && !(props.explicitScene && room.inlineImages) && props.sceneImageCost !== null && !readOnly;
  /** 이번 답변에 함께 만드는 장면 이미지 값 (자동 생성은 할인가, 입력창 토글은 정가) */
  const replyImageCost =
    props.sceneImageCost === null || !room.imagesEnabled ? 0
      : room.autoImage ? autoImageCost(props.sceneImageCost)
        : imageNext && canRequestImage ? props.sceneImageCost : 0;
  /** 이번 요청에 이미지 토글을 실어 보내고 토글을 끈다. */
  const takeImageRequest = () => {
    const withImage = imageNext && canRequestImage;
    setImageNext(false);
    return withImage;
  };

  /** 새 생성을 시작한다: 화면이 만든 생성 ID를 요청에 실어 중단·이어보기에 쓴다. */
  const beginGeneration = (kind: Trigger, withImage = false, messageId = "") => {
    restoreTop.current = null;
    setInsufficient("");
    setShowOffer(false);
    setFailed(null);
    const id = newGenerationId();
    replyClock.current = kind === "submit" ? { generation: id, started: nowMs() } : null;
    generationRef.current = { id, kind, messageId, withImage };
    handledGenerations.current.add(id);
    endRef.current = null;
    resumeTries.current = 0;
    lastTrigger.current = kind;
    setTrigger(kind);
    return { generationId: id, ...(withImage ? { withImage: true } : {}) };
  };

  /** keepDraft: 입력창에 새로 쓰던 글이 있으면 그대로 둔다 */
  const send = (value: string, keepDraft = false) => {
    if (busy || readOnly || stopPending.current || generationRef.current) return;
    clearError();
    const generation = beginGeneration("submit", takeImageRequest());
    stickToBottom.current = true;
    if (!keepDraft) setInput("");
    setSuggestions([]);
    void sendMessage({ text: value }, { body: requestBody({ ...generation, ...quoted(modelRef.current), ...(firstChatPending.current ? { firstChat: true } : {}) }) });
  };

  const retrying = useRef(false);
  /** 실패한 답장을 다시 보낸다. 저장까지 됐던 메시지는 먼저 지워 같은 말이 두 번 남지 않게 한다. */
  const resend = async () => {
    if (busy || retrying.current) return;
    if (failed?.orphan) {
      const at = messages.findIndex((m) => m.id === failed.orphan);
      if (at < 0) return setFailed(null);
      const text = textOf(messages[at]);
      retrying.current = true;
      const removed = await deleteMessage(room.id, failed.orphan).catch(() => null).finally(() => { retrying.current = false; });
      if (!removed?.ok) return void toast.error(removed?.error ?? "네트워크 연결을 확인해 주세요", { position: "top-center" });
      setMessages((prev) => prev.filter((m, i) => i < at));
      return send(text, true);
    }
    if (rejected) {
      setRejected("");
      return send(rejected, true);
    }
    if (input.trim()) send(input.trim());
    else setFailed(null);
  };

  const continueStory = () => {
    if (busy || readOnly || stopPending.current || generationRef.current) return;
    clearError();
    const generation = beginGeneration("continue", takeImageRequest());
    stickToBottom.current = true;
    setSuggestions([]);
    void sendMessage(undefined, { body: requestBody({ continueStory: true, ...generation, ...quoted(modelRef.current) }) });
  };

  const doRegenerate = (extra: { direction?: string; modelId?: string } = {}) => {
    const last = messages[messages.length - 1];
    if (!last || last.role !== "assistant" || busy || readOnly || stopPending.current || generationRef.current) return;
    clearError();
    const generation = beginGeneration("regenerate", false, last.id);
    regenerateBase.current = variants[last.id] ?? [textOf(last)];
    regeneratePrev.current = { id: last.id, text: textOf(last) };
    stickToBottom.current = true;
    void regenerate({ body: requestBody({ ...extra, ...generation, ...quoted(extra.modelId ?? modelRef.current) }) });
  };

  const onModelChange = (id: string) => {
    setInsufficient("");
    setShowOffer(false);
    setModelId(id);
    modelRef.current = id;
    void updateRoomSettings(room.id, { modelId: id }).then((result) => {
      if (!result.ok && modelRef.current === id) toast.error(result.error);
    });
  };

  const askHelper = async (mode: "suggest" | "impersonate") => {
    // 추천 목록이 입력창 위에 나오면서 대화 칸이 줄어든다. 마지막 답변의 끝이 그대로 보이게 맨 아래를 따라간다.
    if (mode === "suggest") stickToBottom.current = true;
    setHelping(mode);
    try {
      const res = await postJson<{ suggestions?: string[]; text?: string }>("/api/chat/suggest", {
        roomId: room.id,
        mode,
        draft: mode === "impersonate" ? input : undefined,
      });
      if (!res.ok) throw new Error(res.data.error);
      if (mode === "suggest") setSuggestions(res.data.suggestions ?? []);
      else setInput(res.data.text ?? "");
    } catch (err) {
      toast.error(err instanceof Error && err.message ? err.message : "잠시 후 다시 시도해 주세요");
    } finally {
      setHelping(null);
    }
  };

  // ── 장면 이미지 ──────────────────────────────────────────────────────
  /**
   * quiet: 성공 알림 없이 (자동 생성·본문 이미지 자리)
   * generationId: 답변이 끝나 화면이 스스로 요청할 때 그 답변의 생성 ID (여러 화면에서 한 번만 만든다)
   */
  async function generateScene(id: string, auto = false, quiet = auto, generationId?: string) {
    setImageLoading((l) => [...l, id]);
    try {
      const res = await postJson<{ attachment?: MessageAttachment; balance?: number; skipped?: boolean }>(
        "/api/chat/image",
        { roomId: props.room.id, messageId: id, auto, generationId },
        auto ? 3 : 1,
      );
      if (!res.ok) {
        // 자동 생성·본문 장면 이미지는 답변마다 시도하므로 잔액 부족은 창 대신 알림으로만 알린다.
        if (quiet && res.data.code === "PAID_ONLY") {
          return void toast.error(`충전한 ${POINT_NAME}이 부족해 장면 이미지를 ${auto ? "자동으로 " : ""}만들지 못했어요`, {
            description: res.data.error,
            action: { label: "충전하기", onClick: () => { enterStore(); router.push(storePath); } },
          });
        }
        if (auto && ["AUTO_OFF", "NOT_LATEST"].includes(res.data.code ?? "")) return;
        return handleApiError(res.data, "이미지를 만들지 못했어요. 잠시 후 다시 시도해 주세요.");
      }
      if (res.data.skipped || !res.data.attachment) return;
      const attachment = res.data.attachment;
      setExtras((e) => ({ ...e, [id]: { ...e[id], attachments: [attachment] } }));
      if (typeof res.data.balance === "number") setPoints(res.data.balance);
      if (!quiet) toast.success("장면 이미지를 만들었어요");
    } finally {
      setImageLoading((l) => l.filter((x) => x !== id));
    }
  }

  const requestScene = (id: string) => {
    if (props.sceneImageCost === null) return void toast.error("지금은 장면 이미지를 만들 수 없어요");
    const has = Boolean(extras[id]?.attachments?.length);
    if (!has && useChatSettings.getState().skipImageConfirm) return void generateScene(id);
    setDialog({ kind: "image", id });
  };

  // ── 음성 듣기 ────────────────────────────────────────────────────────
  const listen = async (id: string) => {
    if (audio?.state === "loading") return;
    if (audio?.id === id && audio.state === "playing") {
      audioRef.current?.pause();
      return setAudio(null);
    }
    audioRef.current?.pause();
    setAudio({ id, state: "loading" });
    const res = await postJson<Omit<ListenEstimate, "messageId">>("/api/chat/tts", { roomId: room.id, messageId: id });
    setAudio(null);
    if (!res.ok) return handleApiError(res.data, "예상 차감액을 확인하지 못했어요.");
    setEstimate({ messageId: id, ...res.data });
  };

  const confirmSpeech = async (id: string, confirm: VoiceQuote) => {
    setEstimate(null);
    // 오디오 요소 하나를 재사용한다.
    const el = audioRef.current ?? new Audio();
    audioRef.current = el;
    setAudio({ id, state: "loading" });
    const res = await postJson<{ url: string; cost: number; balance?: number }>("/api/chat/tts", { roomId: room.id, messageId: id, confirm }, 0);
    if (!res.ok) {
      setAudio(null);
      return handleApiError(res.data, "음성을 만들지 못했어요");
    }
    if (typeof res.data.balance === "number") setPoints(res.data.balance);
    try {
      await playAudio(el, res.data.url, {
        onEnded: () => setAudio((a) => (a?.id === id ? null : a)),
        onError: () => {
          setAudio(null);
          toast.error("음성을 재생하지 못했어요");
        },
      });
      setAudio({ id, state: "playing" });
    } catch {
      setAudio(null);
      toast.message("듣기 버튼을 한 번 더 눌러 주세요", { description: "다시 들을 때는 차감되지 않아요." });
    }
  };

  // ── 메시지 조작 ──────────────────────────────────────────────────────
  const rate = (id: string, rating: "like" | "dislike") => {
    const current = extras[id]?.rating;
    if (current === rating) {
      setExtras((e) => ({ ...e, [id]: { ...e[id], attachments: e[id]?.attachments ?? [], rating: undefined } }));
      void rateMessage(room.id, id, { rating: null });
      return;
    }
    if (rating === "dislike") return setDialog({ kind: "feedback", id });
    setExtras((e) => ({ ...e, [id]: { ...e[id], attachments: e[id]?.attachments ?? [], rating: "like" } }));
    void rateMessage(room.id, id, { rating: "like" }).then((res) => !res.ok && toast.error(res.error));
  };

  const handlers = {
    regenerate: (mode: RegenerateMode) => (mode === "again" ? doRegenerate() : setDialog({ kind: mode })),
    edit: async (id: string, edited: string) => {
      const target = messages.find((m) => m.id === id);
      const before = textOf(target ?? { parts: [] });
      // 수정 창에는 본문만 보이므로, 캐릭터 답변이면 원래 답변의 고정 상태창 태그를 끝에 다시 붙여 값이 사라지지 않게 한다.
      const text = target?.role === "assistant" && statusWindowOn ? keepStatusWindow(edited, before) : edited;
      const res = await editMessage(room.id, id, text);
      if (!res.ok) return void toast.error(res.error);
      // 고친 사용자 메시지의 단축어 기록을 받아 칩도 서버가 다시 생성할 때 쓰는 지시와 맞춘다.
      if (audio?.id === id) { audioRef.current?.pause(); setAudio(null); }
      const command = res.data.command;
      if (command !== undefined) setExtras((e) => ({ ...e, [id]: { ...e[id], attachments: e[id]?.attachments ?? [], command } }));
      setMessages((prev) => prev.map((m) => (m.id === id ? { ...m, parts: [{ type: "text", text }] } : m)));
      const selected = layoutIndex(extras[id]?.layouts, variants[id] ?? [], before);
      setVariants((v) => (v[id] ? { ...v, [id]: v[id].map((t, i) => (i === selected ? text : t)) } : v));
    },
    deleteFrom: (id: string) => setDialog({ kind: "deleteFrom", id }),
    deleteOne: (id: string) => setDialog({ kind: "deleteOne", id }),
    branch: (id: string) => setDialog({ kind: "branch", id }),
    selectVariant: (id: string, index: number) =>
      startTransition(async () => {
        const res = await selectVariant(room.id, id, index);
        if (!res.ok) return void toast.error(res.error);
        if (audio?.id === id) { audioRef.current?.pause(); setAudio(null); }
        setExtras((e) => ({ ...e, [id]: { ...e[id], attachments: e[id]?.attachments ?? [], layouts: selectLayout(e[id]?.layouts, variants[id].length, index) } }));
        setMessages((prev) => prev.map((m) => (m.id === id ? { ...m, parts: [{ type: "text", text: res.data.content }] } : m)));
      }),
    rate,
    report: (id: string) => setDialog({ kind: "report", id }),
    listen: (id: string) => void listen(id),
    sceneImage: requestScene,
    openImage: (id: string, attachment: MessageAttachment) => setViewer({ messageId: id, attachment }),
  };
  // 메시지 목록이 다시 그려지지 않도록 콜백 객체는 고정하고, 호출 시점의 최신 핸들러를 쓴다.
  const handlersRef = useRef(handlers);
  useEffect(() => {
    handlersRef.current = handlers;
  });
  const [actions] = useState<MessageActions>(() => ({
    regenerate: (mode) => handlersRef.current.regenerate(mode),
    edit: (id, text) => handlersRef.current.edit(id, text),
    deleteFrom: (id) => handlersRef.current.deleteFrom(id),
    deleteOne: (id) => handlersRef.current.deleteOne(id),
    branch: (id) => handlersRef.current.branch(id),
    selectVariant: (id, index) => handlersRef.current.selectVariant(id, index),
    rate: (id, rating) => handlersRef.current.rate(id, rating),
    report: (id) => handlersRef.current.report(id),
    listen: (id) => handlersRef.current.listen(id),
    sceneImage: (id) => handlersRef.current.sceneImage(id),
    openImage: (id, attachment) => handlersRef.current.openImage(id, attachment),
  }));

  const confirmDelete = (id: string, kind: "deleteFrom" | "deleteOne") =>
    startTransition(async () => {
      const res = kind === "deleteOne" ? await deleteMessage(room.id, id) : await deleteMessagesFrom(room.id, id);
      if (!res.ok) return void toast.error(res.error);
      setMessages((prev) => {
        const next = kind === "deleteOne" ? prev.filter((m) => m.id !== id) : prev.slice(0, prev.findIndex((m) => m.id === id));
        setRoom((r) => ({ ...r, messageCount: next.length }));
        return next;
      });
      setDialog(null);
      toast.success(kind === "deleteOne" ? "메시지를 지웠어요" : "그 지점까지 되감았어요");
    });

  const onBranch = (id: string, title: string) =>
    startTransition(async () => {
      const res = await branchRoom(room.id, id, title);
      if (!res.ok) return void toast.error(res.error);
      setDialog(null);
      toast.success("새 대화방으로 분기했어요");
      router.push(`/chat/${res.data.roomId}`);
    });

  const onReset = async (clearMemory: boolean) => {
    const res = await resetChat(room.id, clearMemory);
    if (!res.ok) {
      toast.error(res.error);
      return false;
    }
    setInput("");
    setRejected("");
    setFailed(null);
    setReading(false);
    restoreTop.current = null;
    stickToBottom.current = false;
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
    setMessages([]);
    setVariants({});
    setExtras({});
    setSuggestions([]);
    setRoom((r) => ({ ...r, messageCount: 0, ...(clearMemory ? { memoryCount: 0, hasMemoryBook: false } : {}) }));
    toast.success("대화를 처음부터 다시 시작해요");
    return true;
  };

  const saveText = () => {
    if (!messages.length) return void toast.message("아직 저장할 대화가 없어요");
    const lines = [`${character.name}${room.title ? ` · ${room.title}` : ""}`, `저장한 날: ${new Date().toLocaleString("ko-KR")}`, ""];
    if (props.opening.situation) lines.push(`[시작 상황]\n${transcriptOf(props.opening.situation, "지문")}`, "");
    if (props.opening.firstMessage) lines.push(transcriptOf(props.opening.firstMessage, props.opening.speaker?.name ?? character.name), "");
    for (const m of messages) {
      const t = textOf(m);
      if (m.role === "assistant" && selectedLayout(extras[m.id]?.layouts).format !== "chat") {
        lines.push(parseAssistantText(t, { statusWindow: statusWindowOn, names }).body, "");
        continue;
      }
      lines.push(
        m.role === "user" ? `${userLabel}: ${t}` : transcriptOf(parseAssistantText(t, { statusWindow: statusWindowOn, names }).body, "AI"),
        "",
      );
    }
    const blob = new Blob([lines.join("\n")], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${character.name}-${new Date().toISOString().slice(0, 10)}.txt`.replace(/[\\/:*?"<>|]/g, "_");
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast.success("대화를 텍스트 파일로 저장했어요");
  };

  const onImageRated = useCallback((generationId: string, rating: ImageRating) => {
    setImageRatings((r) => ({ ...r, [generationId]: rating }));
  }, []);

  // 입력창 위의 답장: '추천 답장'으로 받은 것 → (첫 턴이면) 제작자가 준비한 첫 답장
  const choices = useMemo<StoryChoice[]>(() => suggestions.length ? suggestions.map((text, index) => ({ index, text }))
    : userTurns || short ? [] : (props.scenario?.replySuggestions ?? []).map((text, index) => ({ index, text: text.trim() })).filter((c) => c.text),
  [suggestions, userTurns, short, props.scenario]);
  // 새 방의 첫 답장은 누르면 바로 보낸다. 기기 설정까지 반영한 1회 값이 화면에 보이고 그만큼 남아 있을 때만이고,
  // 아니면 입력창에 넣어 값을 보고 직접 보내게 한다. 둘째 턴부터와 AI가 추천한 답장은 늘 입력창에 넣는다.
  const instant = !messages.length && !suggestions.length && settled && !!cost && cost.total <= spendable;
  const pickReply = (text: string) => {
    setInput(text);
    requestAnimationFrame(() => {
      const el = inputRef.current;
      if (!el) return;
      el.focus({ preventScroll: true });
      el.setSelectionRange(text.length, text.length);
    });
  };

  // 작품 상세에서 방금 고른 첫 답장을 한 번만 보낸다 (lib/chat/picked-reply.ts). 적어 둔 값은 읽는 즉시 지워지므로
  // 주소를 열거나 새로 고치거나 뒤로 갔다 오는 것으로는 전송되지 않는다. 이미 말을 건넨 방에서도 보내지 않는다.
  const sendPicked = useEffectEvent(() => {
    const picked = takePickedReply(character.id, props.scenario?.pickId ?? "");
    const text = picked && props.scenario?.replySuggestions?.[picked.index]?.trim();
    if (!text || messages.length || readOnly || hideContent) return;
    // 이 기기의 답변 길이 설정 등으로 상세에서 보여 준 값보다 비싸면 입력창에만 넣고, 값을 보고 직접 보내게 한다.
    if (cost && picked.cost !== undefined && cost.total <= picked.cost) send(text);
    else pickReply(text);
  });
  // 기기 설정을 불러온 다음이어야 요청과 값이 이 기기의 설정과 맞는다.
  useEffect(() => {
    if (settled) queueMicrotask(() => sendPicked());
  }, [settled]);
  const pickChoice = (text: string) => (instant ? send(text) : pickReply(text));
  const avatar = character.images[0]?.url;
  const avatarFace = character.images[0]?.face;
  const textSize = STORY_SIZE[settings.textSize];
  // 기본 색은 체험방과 같은 말풍선이라 따로 칠하지 않는다.
  const bubbleClass = BUBBLE_COLORS.slice(1).find((b) => b.value === room.bubble)?.className;
  const storyMode = room.storyMode;
  const lastAssistantId = [...messages].reverse().find((m) => m.role === "assistant")?.id;
  const dialogId = dialog && "id" in dialog ? dialog.id : "";
  const reportIndex = dialog?.kind === "report" ? messages.findIndex(m => m.id === dialogId) : -1;
  const dialogMessage = dialog?.kind === "image" ? messages.find((m) => m.id === dialogId) : undefined;
  const dialogPhoto = dialogMessage ? parseAssistantText(textOf(dialogMessage), { statusWindow: statusWindowOn }).meta.photo : undefined;
  const sceneCost = props.sceneImageCost ?? 0;

  // ── 첫 장면 ──────────────────────────────────────────────────────────
  const main = { name: character.name, imageUrl: avatar, imageFace: avatarFace };
  const teller = props.opening.speaker ?? main;
  const { situation, firstMessage, playGuide } = props.opening;
  const scene = useMemo(() => (situation ? segmentReply(situation, { source: "situation", images: bodyImages, speakers: roster }) ?? [] : []), [situation, bodyImages, roster]);
  const line = useMemo(() => (firstMessage ? segmentReply(firstMessage, { source: "opening", images: bodyImages, speakers: roster }) ?? [] : []), [firstMessage, bodyImages, roster]);
  const sceneMeta = [props.scenario?.date, props.scenario?.location].filter(Boolean).join(" · ");
  /** 새 방의 첫 화면. 체험방과 같은 그림·상황 첫 문단·첫 대사만 두고, 장면 전체는 펼쳐서 읽는다 */
  const first = !messages.length && !busy && !readOnly && !storyMode && !reading && line.length > 0;
  /** 대화 끝에 이어갈 방법 카드를 보인다 */
  const offering = !room.adminTest && !readOnly && !busy && !!regularCost && !!selectedModel && (low || !!insufficient || showOffer);
  const beside = props.stage ? cn(infoOpen && "xl:ml-0") : "lg:mx-auto";
  const aiNotice = "캐릭터의 답변은 AI가 생성한 창작물이며 사실이 아닐 수 있어요.";
  const guide = playGuide && <p className="rounded-card bg-muted p-3.5 text-sub leading-relaxed whitespace-pre-wrap text-muted-foreground">{playGuide}</p>;
  const waitingText = (props.stage?.speaks ? withJosa(character.name, "이") + " " : "") + "답장을 쓰고 있어요";
  const storeLink = (
    <Link href={storePath} onNavigate={enterStore} onClick={() => setDrawerOpen(false)} className="flex min-h-11 items-center justify-between gap-3 rounded-card bg-muted/50 px-4 text-sm font-semibold hover:bg-muted">
      <span className="tabular-nums">{points.toLocaleString()}{POINT_NAME}</span><span className="text-sub font-normal text-muted-foreground">상점</span>
    </Link>
  );

  return (
    <div
      ref={frameRef}
      className={cn(
        "flex h-[var(--room-height,100dvh)] min-w-0 flex-col overflow-hidden bg-background [container-type:size]",
        infoOpen && "xl:grid xl:grid-cols-[minmax(0,1fr)_22rem] xl:grid-rows-[auto_minmax(0,1fr)_auto]",
      )}
    >
      <HideAppHeader desktop zeroHeight liftToast />
      <header className={STORY_BAR}>
        <Link href="/chats" aria-label="채팅 목록" className={cn(BAR_BUTTON, "-mr-1")}><ChevronLeft aria-hidden /></Link>
        <Link href={`/character/${character.id}`} id={headerId} aria-label="캐릭터로 돌아가기" aria-labelledby={`${headerId}-title ${headerId}`} className="flex min-h-11 min-w-0 flex-1 items-center gap-2.5 rounded-md">
          <FaceImg src={avatar} face={avatarFace} name={character.name} className="size-[2.125rem]" />
          <span id={`${headerId}-title`} className="min-w-0">
            <span className="flex items-center gap-1.5">
              <h1 className="truncate text-base leading-snug font-bold">{character.name}</h1>
              {character.isAdult && !hideContent && <span className="shrink-0 rounded border px-1 text-label font-bold text-muted-foreground">19</span>}
            </span>
            {(room.adminTest || room.title) && <span className="block truncate text-label text-subtle">{room.adminTest ? "관리자 테스트 · 차감·정산·통계 제외" : room.title}</span>}
          </span>
        </Link>
        <button type="button" className={cn(BAR_BUTTON, "hidden xl:grid")} aria-label={infoOpen ? "대화방 정보 닫기" : "대화방 정보 열기"}
          aria-expanded={infoOpen} aria-controls="room-info-panel" onClick={toggleInfo}>
          {infoOpen ? <PanelRightClose aria-hidden className="size-5" /> : <Menu aria-hidden className="size-5" />}
        </button>
        <Sheet open={drawerOpen} onOpenChange={setDrawerOpen}>
          <SheetTrigger asChild>
            <button ref={menuButtonRef} type="button" className={cn(BAR_BUTTON, "xl:hidden")} aria-label="대화방 메뉴"><Menu aria-hidden className="size-5" /></button>
          </SheetTrigger>
          <SheetContent className="w-full overflow-y-auto sm:max-w-sm">
            <SheetHeader>
              <SheetTitle>대화방 메뉴</SheetTitle>
              <SheetDescription className="sr-only">이 대화방의 기억·설정·관리 메뉴예요.</SheetDescription>
            </SheetHeader>
            <RoomInfo
              room={room}
              character={character}
              roomCount={props.rooms.length}
              readOnly={readOnly}
              onOpen={openMenuPanel}
              onSaveText={saveText}
              onDone={() => setDrawerOpen(false)}
              className="px-4 pb-8"
            >{storeLink}</RoomInfo>
          </SheetContent>
        </Sheet>
      </header>

      {/* 상단 고정은 입력창·머리를 제외한 대화 칸 안에서만 높이를 쓴다. */}
      <div className="flex min-h-0 flex-1 flex-col">
      <div hidden={!room.statusTop || !statusWindow} className={cn("max-h-[35%] shrink-0", SCROLL)}>
        <div className={COLUMNS}><div ref={topSlot} className={cn("px-[var(--catalog-gutter)] py-2 lg:px-0", BESIDE_ART, beside)} /></div>
      </div>
      {hydrated && statusHost && statusWindow && statusValues && createPortal(
        <StatusWindowPanel
          ref={statusRef}
          statusWindow={statusWindow}
          values={statusValues}
          pinned={room.statusTop}
          defaultOpen={!room.statusTop && !first}
          storageKey={room.statusTop ? `${room.id}/top` : room.id}
          commands={character.commands}
          onCommand={readOnly ? undefined : insertCommand}
        />, statusHost,
      )}
      {/* 메시지 영역 */}
      <div
        ref={scrollRef}
        onScroll={onScroll}
        onWheel={markUserScroll}
        onTouchMove={markUserScroll}
        onKeyDown={markUserScroll}
        role="region"
        tabIndex={0}
        aria-label="대화 본문"
        // relative: 대화 안의 절대 위치 요소(sr-only 이름 등)가 이 스크롤 칸을 기준으로 삼게 해 페이지 높이를 늘리지 않게 한다.
        className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain [overflow-anchor:none] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary lg:[scrollbar-gutter:stable_both-edges]"
      >
        <div ref={contentRef} className={cn(first ? COLUMNS_FIRST : COLUMNS, "lg:flex lg:gap-[var(--catalog-gutter)]")}>
          {props.stage && <StoryCover src={props.stage.cover} className={cn(infoOpen && "xl:hidden")} />}
          <div className={first ? "flex h-full min-w-0 flex-col lg:h-auto lg:max-w-chat lg:flex-1" : cn(TALK, !props.stage && "lg:mx-auto")}>
          {hideContent ? (
            <div className="flex flex-col items-center gap-3 rounded-card border border-dashed px-6 py-16 text-center">
              <span className="flex size-12 items-center justify-center rounded-full bg-muted">
                <Lock className="size-5 text-muted-foreground" />
              </span>
              <p className="font-semibold">{block?.code === "closed" ? "지금은 열 수 없는 대화예요" : "성인 콘텐츠 대화예요"}</p>
              <p className="max-w-sm text-sm text-muted-foreground">{block?.message}</p>
              {block?.code === "adult" ? (
                <Button asChild size="cta" className="mt-1">
                  <Link href="/settings/safety">성인 콘텐츠 설정</Link>
                </Button>
              ) : (
                <Button asChild size="cta" variant="secondary" className="mt-1">
                  <Link href="/">다른 캐릭터 둘러보기</Link>
                </Button>
              )}
            </div>
          ) : first ? (
            // 상태창이 함께 있으면 그림을 줄여 아래에 보이게 하고, 충전 안내가 있으면 그 카드가 다 들어온 뒤 남는 높이에 그림과 첫 대사만 둔다.
            <div className={cn("min-h-0 lg:flex-none", offering ? "min-h-40 flex-[1_1_0%]" : "flex-[1_0_70%]")}>
              <StoryOpening art={props.stage?.art ?? null} tight={offering} scene={firstParagraph(scene).text}
                onPoint={() => pointAt(choicesRef.current, inputRef.current)}
                onRead={() => setReading(true)} more={scene.length > 0 || Boolean(playGuide) || storyPieces(line).length > 1}
                line={<StoryReply brief="tight" source="opening" segments={line} character={teller} resolveSpeaker={openingResolve} className={textSize} />} />
            </div>
          ) : (
            <>
              <div className="flex flex-col gap-1 text-label text-subtle">
                <p>{aiNotice}</p>
                {!!room.branchedFrom && messages.length > 0 && <p>다른 대화방에서 분기한 대화예요.</p>}
              </div>
              {(scene.length > 0 || line.length > 0 || guide) && (
                <div className="flex flex-col gap-3.5">
                  {(props.scenario?.title || sceneMeta) && (
                    <div className="text-center">
                      {props.scenario?.title && <h2 className="text-body font-bold">{props.scenario.title}</h2>}
                      {sceneMeta && <p className="text-sub text-subtle">{sceneMeta}</p>}
                    </div>
                  )}
                  <StoryScene lines={6} label="장면 더 읽기" segments={scene} character={main} resolveSpeaker={resolveOpening} more={Boolean(guide)}
                    open={reading} onToggle={() => setReading(!reading)} className={textSize}
                    full={storyMode ? <SituationBody text={situation} images={bodyImages} character={main} speakers={roster} resolveSpeaker={resolveOpening} storyMode
                      textClassName={cn(STORY_TEXT, textSize)} className={cn(STORY_TEXT, textSize, "text-foreground")} /> : undefined} />
                  {(reading || !scene.length) && guide}
                  {line.length > 0 && (storyMode ? (
                    <OpeningReply
                      text={firstMessage}
                      // 시작 설정이 첫 대사 화자(인물 카드)를 정했으면 그 인물의 이름·얼굴로 그린다 (얼굴이 없으면 이름 첫 글자).
                      name={teller.name}
                      avatarUrl={teller.imageUrl}
                      avatarFace={teller.imageFace}
                      storyMode
                      textClassName={cn(STORY_TEXT, textSize)}
                      images={bodyImages}
                      resolveSpeaker={openingResolve}
                      speakerRoster={roster}
                    />
                  ) : <StoryReply source="opening" segments={line} character={teller} resolveSpeaker={openingResolve} faceComponent={Face} className={textSize} />)}
                </div>
              )}

              {messages.map((m, i) => {
                const isLast = i === messages.length - 1;
                const extra = extras[m.id];
                const text = textOf(m);
                return (
                  <MessageItem
                    key={m.id}
                    id={m.id}
                    role={m.role === "user" ? "user" : "assistant"}
                    text={text}
                    characterName={character.name}
                    userName={userLabel}
                    avatarUrl={avatar}
                    avatarFace={avatarFace}
                    images={showImages ? character.images : EMPTY}
                    bodyImages={bodyImages}
                    textSizeClass={textSize}
                    bubbleClass={bubbleClass}
                    waitingText={waitingText}
                    storyMode={storyMode}
                    statusWindow={statusWindowOn}
                    names={names}
                    streaming={isLast && busy && m.role === "assistant"}
                    busy={busy}
                    isLast={isLast && m.id === lastAssistantId}
                    replyCost={cost?.total}
                    variants={variants[m.id] ?? EMPTY}
                    layouts={extra?.layouts}
                    pendingLayout={streamInfo?.messageId === m.id ? (streamInfo.layout ?? { format: "chat" }) : undefined}
                    readOnly={readOnly}
                    imagesEnabled={room.imagesEnabled}
                    canSceneImage={props.sceneImageCost !== null}
                    attachments={extra?.attachments ?? EMPTY}
                    rating={extra?.rating}
                    imageLoading={imageLoading.includes(m.id)}
                    audio={audio?.id === m.id ? audio.state : "idle"}
                    actions={actions}
                    receipt={receipt?.messageId === m.id && receipt.text === text ? receipt.receipt : undefined}
                    resolveSpeaker={resolveSpeaker}
                    speakerRoster={roster}
                    commands={character.commands}
                    recordedCommand={extra?.command}
                  />
                );
              })}
              {pendingReply && <StoryWaiting character={main} busy={waitingText} />}
              {reconnecting && <p role="status" className="text-center text-sub text-muted-foreground">답변을 다시 연결하고 있어요. 같은 메시지를 다시 보내지 않아도 돼요.</p>}
            </>
          )}
          {!hideContent && (
            // 첫 화면과 대화가 쌓인 화면이 같은 자리를 써서 상태창과 충전 카드가 다시 만들어지지 않는다.
            <div className={first ? "flex shrink-0 flex-col gap-3 px-[var(--catalog-gutter)] py-3 lg:px-0 [&:not(:has(>:not([hidden])))]:hidden" : "contents"}>
              {!room.adminTest && !readOnly && !props.own && <SceneInvite characterId={character.id} userId={props.viewerId} />}
              {offering && regularCost && selectedModel && (
                <RoomCharge
                  key={`${modelId}/${offerVersion}`}
                  roomId={room.id}
                  own={props.own}
                  bonusOnly={character.nonCommercial}
                  model={selectedModel}
                  models={props.models}
                  wallet={wallet}
                  cost={regularCost}
                  costOf={costOf}
                  onBaseLength={resetLength}
                  insufficient={insufficient}
                  onModel={onModelChange}
                  resumePinned={!!room.resumeHint}
                  onResume={() => openMenuPanel("resume")}
                  onStore={fromRoom ? enterStore : undefined}
                  onLeave={saveReading}
                  onRefresh={reloadWallet}
                  onDismiss={(reason) => {
                    setInsufficient("");
                    // 잔액이 충분하면 수동으로 연 제안이 접힌 상태와 선택형 피드백을 유지한다.
                    setShowOffer(reason === "later" && !low);
                  }}
                  notice={props.paymentNotice}
                />
              )}
              <div ref={bottomSlot} hidden={room.statusTop || !statusWindow || busy} />
            </div>
          )}
          </div>
        </div>
      </div>

      </div>

      {/* 입력 영역 · 대화 불가 안내 */}
      {hideContent ? null : block ? (
        <div className={cn("shrink-0 border-t py-3 pb-[max(env(safe-area-inset-bottom),0.75rem)]", SCROLL)}>
          <div className={COLUMNS}>
            <div className={cn("flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-[var(--catalog-gutter)] lg:px-0", BESIDE_ART, beside)}>
              <p role="status" className="min-w-0 flex-1 basis-56 text-sm leading-relaxed">{block.message}</p>
              {block.code !== "suspended" && (
                <Button size="lg" variant="secondary" asChild>
                  <Link href="/">다른 캐릭터 둘러보기</Link>
                </Button>
              )}
            </div>
          </div>
        </div>
      ) : (
        <ChatInput
          characterName={character.name}
          placeholder={props.stage?.speaks ? `${character.name}에게 답장하기` : "답장 쓰기"}
          busy={busy}
          input={input}
          setInput={(value) => { setInput(value); if (!failed?.orphan) setFailed(null); }}
          onSend={send}
          onContinue={continueStory}
          onStop={() => void stopGeneration()}
          stopping={stopping}
          reconnecting={reconnecting}
          onLatest={showLatest && messages.length > 0 ? jumpToLatest : undefined}
          textareaRef={inputRef}
          choices={choices}
          choicesRef={choicesRef}
          instant={instant}
          onPick={pickChoice}
          onDismiss={suggestions.length ? () => setSuggestions([]) : undefined}
          failed={rejected ? { message: failed?.message ?? "전송되지 않은 답장이 있어요.", quote: rejected } : failed}
          onRetry={() => void resend()}
          models={props.models}
          modelId={modelId}
          onModelChange={onModelChange}
          recommendedModelId={character.recommendedModel}
          passes={wallet.passes}
          freeReply={wallet.freeReply}
          cost={cost}
          priceOf={priceOf}
          onBaseLength={resetLength}
          imageCost={replyImageCost}
          points={character.nonCommercial ? wallet.spendable : points}
          freeLeft={freeLeft}
          priceLabel={room.adminTest ? "테스트 · 0크라운" : undefined}
          remaining={room.adminTest ? "테스트 · 0크라운" : cost?.freeReply ? `오늘 무료 ${freeLeft}회` : cost && selectedModel ? replyCountLabel(spendable, cost.total, selectedModel.cost, wallet.freeUsed) : ""}
          onCharge={!props.own && !character.nonCommercial && regularCost?.total ? () => {
            setOfferVersion(n => n + 1);
            setShowOffer(true);
            jumpToLatest();
          } : undefined}
          helping={helping}
          onHelper={askHelper}
          bonusOnly={character.nonCommercial}
          image={canRequestImage ? { on: imageNext, cost: props.sceneImageCost ?? 0 } : null}
          onImageChange={setImageNext}
          commands={character.commands}
          footer={first && <p className="pt-1.5 text-center text-label text-subtle">{aiNotice}</p>}
          className={beside}
        />
      )}

      {/* 대화방 정보 옆 패널 (1280px 이상, 머리의 버튼으로 열고 닫는다) */}
      <aside
        id="room-info-panel"
        aria-labelledby="room-info-title"
        className={cn(
          "hidden flex-col gap-5 overflow-y-auto overscroll-contain border-l border-border/60 bg-background px-4 pb-8 pt-5 xl:col-start-2 xl:row-[1/-1]",
          infoOpen && "xl:flex",
        )}
      >
        <h2 id="room-info-title" className="px-1 text-name">
          대화방 메뉴
        </h2>
        <RoomInfo
          room={room}
          character={character}
          roomCount={props.rooms.length}
          readOnly={readOnly}
          onOpen={openMenuPanel}
          onSaveText={saveText}
        >{storeLink}</RoomInfo>
      </aside>

      <ChatMenu
        panel={menuPanel}
        onPanelChange={onMenuPanelChange}
        room={room}
        patchRoom={patchRoom}
        character={character}
        personas={props.personas}
        rooms={props.rooms}
        notes={notes}
        setNotes={(updater) => setNotes(updater)}
        model={selectedModel}
        sceneImageCost={props.sceneImageCost}
        explicitScene={props.explicitScene}
        hasMemoryPass={hasMemoryPass}
        readOnly={readOnly}
        imageRatings={imageRatings}
        onImageRated={onImageRated}
        onReset={onReset}
      />

      {/* ── 다이얼로그 ── */}
      {estimate && <ListenDialog estimate={estimate} voice={room.voice} onChoose={voice => patchRoom({ voice })}
        onClose={() => setEstimate(null)} onListen={choice => void confirmSpeech(estimate.messageId, choice)} />}
      <AlertDialog open={!!paidError} onOpenChange={(o) => !o && setPaidError("")}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>충전한 {POINT_NAME}이 부족해요</AlertDialogTitle>
            <AlertDialogDescription>{paidError}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>닫기</AlertDialogCancel>
            <AlertDialogAction asChild>
              <Link href={storePath} onNavigate={enterStore}>충전하기</Link>
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={dialog?.kind === "deleteOne"} onOpenChange={(o) => !o && setDialog(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>이 메시지만 지울까요?</AlertDialogTitle>
            <AlertDialogDescription>
              이후 대화는 그대로 남아요. 이 메시지에 사용한 {POINT_NAME}은 돌려드리지 않고, 붙어 있던 장면 이미지는 앨범에 남아요.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>취소</AlertDialogCancel>
            <AlertDialogAction variant="destructive" disabled={pending} onClick={() => confirmDelete(dialogId, "deleteOne")}>
              삭제
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={dialog?.kind === "deleteFrom"} onOpenChange={(o) => !o && setDialog(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>여기까지 되감을까요?</AlertDialogTitle>
            <AlertDialogDescription>
              고른 메시지와 그 이후의 대화가 모두 지워지고 되돌릴 수 없어요. 메모리북에 이미 정리된 내용과 대화가 어긋날 수 있으니 필요하면 메모리북을 고쳐
              주세요.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>취소</AlertDialogCancel>
            <AlertDialogAction variant="destructive" disabled={pending} onClick={() => confirmDelete(dialogId, "deleteFrom")}>
              되감기
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <BranchDialog
        open={dialog?.kind === "branch"}
        onOpenChange={(o) => !o && setDialog(null)}
        defaultTitle={`${room.title || character.name} (분기)`.slice(0, 40)}
        pending={pending}
        onSubmit={(title) => onBranch(dialogId, title)}
      />

      <DirectionDialog
        open={dialog?.kind === "direction"}
        onOpenChange={(o) => !o && setDialog(null)}
        onSubmit={(direction) => {
          setDialog(null);
          doRegenerate({ direction });
        }}
      />

      <ModelRegenerateDialog
        open={dialog?.kind === "model"}
        onOpenChange={(o) => !o && setDialog(null)}
        models={props.models}
        value={modelId}
        recommendedId={character.recommendedModel}
        passes={wallet.passes}
        freeReply={wallet.freeReply}
        priceOf={priceOf}
        onSubmit={(id) => {
          setDialog(null);
          onModelChange(id);
          doRegenerate({ modelId: id });
        }}
      />

      <FeedbackDialog
        open={dialog?.kind === "feedback"}
        onOpenChange={(o) => !o && setDialog(null)}
        onSubmit={(reason, detail) => {
          const id = dialogId;
          setDialog(null);
          setExtras((e) => ({ ...e, [id]: { ...e[id], attachments: e[id]?.attachments ?? [], rating: "dislike" } }));
          void rateMessage(room.id, id, { rating: "dislike", reason, detail }).then((res) =>
            res.ok ? toast.success("의견을 보냈어요. 고마워요!") : toast.error(res.error),
          );
        }}
      />

      {reportIndex >= 0 && (
        <ReportDialog
          key={dialogId}
          targetType="message"
          targetId={dialogId}
          context={messages.slice(Math.max(0, reportIndex - 2), reportIndex + 3)
            .filter(m => m.id !== dialogId).map(m => ({ id: m.id, text: textOf(m), role: m.role }))}
          open
          onOpenChange={o => !o && setDialog(null)}
        />
      )}

      <SceneImageConfirm
        open={dialog?.kind === "image"}
        onOpenChange={(o) => !o && setDialog(null)}
        cost={sceneCost}
        replacing={Boolean(dialogId && extras[dialogId]?.attachments?.length)}
        photo={Boolean(dialogPhoto)}
        store={storePath}
        onStore={enterStore}
        onConfirm={(skip) => {
          const id = dialogId;
          setDialog(null);
          if (skip) useChatSettings.getState().set({ skipImageConfirm: true });
          void generateScene(id);
        }}
      />

      <ImageViewer
        images={viewer ? [{ url: viewer.attachment.url, generationId: viewer.attachment.generationId, caption: "장면 이미지" }] : []}
        index={viewer ? 0 : null}
        onIndexChange={() => {}}
        onClose={() => setViewer(null)}
        ratings={imageRatings}
        onRated={onImageRated}
        onRegenerate={
          readOnly || !viewer
            ? undefined
            : () => {
                const id = viewer.messageId;
                setViewer(null);
                setDialog({ kind: "image", id });
              }
        }
        onRemove={
          readOnly || !viewer
            ? undefined
            : () => {
                const id = viewer.messageId;
                setViewer(null);
                setExtras((e) => ({ ...e, [id]: { ...e[id], attachments: [] } }));
                void removeMessageImage(room.id, id).then((res) =>
                  res.ok ? toast.success("대화에서 뺐어요. 앨범에서는 계속 볼 수 있어요.") : toast.error(res.error),
                );
              }
        }
      />
    </div>
  );
}
