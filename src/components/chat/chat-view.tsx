"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useChat } from "@ai-sdk/react";
import { createIdGenerator, DefaultChatTransport } from "ai";
import { AlertTriangle, ChevronLeft, Coins, Lock, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { ReportDialog } from "@/components/common/report-dialog";
import { AvatarImg } from "@/components/common/avatar-img";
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
import { parseAssistantText } from "@/lib/chat-format";
import { messageCost } from "@/lib/chat/pricing";
import { BUBBLE_COLORS, LOREBOOK_FREE_ENTRIES, POINT_NAME } from "@/lib/config";
import { cn } from "@/lib/utils";
import { BranchDialog, DirectionDialog, FeedbackDialog, ModelRegenerateDialog, SceneImageConfirm } from "./chat-dialogs";
import { ChatInput, type CostBreakdown } from "./chat-input";
import { ChatMenu } from "./chat-menu";
import { ImageViewer } from "./image-viewer";
import { MessageBody } from "./message-body";
import { MessageItem, type MessageActions, type RegenerateMode } from "./message-item";
import { TEXT_SIZE_CLASS, useChatSettings } from "./settings-store";
import { textOf, type ChatUIMessage, type ChatViewProps, type ImageRating, type MessageExtras, type RoomState } from "./types";

type Trigger = "submit" | "continue" | "regenerate";
type ApiError = { error?: string; code?: string };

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
  "autoImage",
  "inlineImages",
  "bubble",
  "lorebookLimit",
  "memoryBookAuto",
  "memoryChunks",
] as const satisfies readonly (keyof RoomState & keyof RoomSettingsInput)[];

/** 메모 컴포넌트에 넘길 빈 배열 (렌더마다 새 배열을 만들지 않도록) */
const EMPTY: never[] = [];

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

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

export function ChatView(props: ChatViewProps) {
  const { character } = props;
  const router = useRouter();
  const settings = useChatSettings();
  const [room, setRoom] = useState(props.room);
  const [notes, setNotes] = useState(props.notes);
  const [modelId, setModelId] = useState(props.initialModelId);
  const [points, setPoints] = useState(props.points);
  const [input, setInput] = useState("");
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [variants, setVariants] = useState(props.initialVariants);
  const [extras, setExtras] = useState<Record<string, MessageExtras>>(props.initialExtras);
  const [imageRatings, setImageRatings] = useState(props.imageRatings);
  const [block, setBlock] = useState(props.block);
  /** 잔액 부족 안내. bonus: 2차 창작(보너스 드립만), paid: 이미지(충전 드립만) */
  const [pointsDialog, setPointsDialog] = useState<{ kind: "points" | "bonus" | "paid"; message: string } | null>(null);
  const [dialog, setDialog] = useState<DialogState>(null);
  const [viewer, setViewer] = useState<{ messageId: string; attachment: MessageAttachment } | null>(null);
  const [imageLoading, setImageLoading] = useState<string[]>([]);
  const [audio, setAudio] = useState<{ id: string; state: "loading" | "playing" } | null>(null);
  const [helping, setHelping] = useState<"suggest" | "impersonate" | null>(null);
  const [trigger, setTrigger] = useState<Trigger>("submit");
  /** 입력창 이미지 토글 (보내면 꺼진다) */
  const [imageNext, setImageNext] = useState(false);
  const [headerHidden, setHeaderHidden] = useState(false);
  const [pending, startTransition] = useTransition();

  const scrollRef = useRef<HTMLDivElement>(null);
  const stickToBottom = useRef(true);
  const lastScrollTop = useRef(0);
  const lastUserScroll = useRef(0);
  const lastTrigger = useRef<Trigger>("submit");
  /** 이번 답변이 끝나면 장면 이미지를 만들지 (입력창 이미지 토글로 보낸 요청) */
  const imageAfterReply = useRef(false);
  const regenerateBase = useRef<string[]>([]);
  const regeneratePrev = useRef<{ id: string; text: string } | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const roomRef = useRef(room);
  const modelRef = useRef(modelId);
  useEffect(() => {
    roomRef.current = room;
    modelRef.current = modelId;
  }, [room, modelId]);

  const readOnly = block !== null;
  const hideContent = block?.code === "adult";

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

  // ── 첫 진입: 기기 설정 불러오기 + 권장 모델 안내 ──────────────────────
  useEffect(() => {
    void Promise.resolve(useChatSettings.persist.rehydrate()).then(() => {
      const rec = character.recommendedModel;
      if (!rec || modelRef.current !== rec || !props.models.some((m) => m.id === rec)) return;
      const s = useChatSettings.getState();
      if (s.recommendedSeen.includes(character.id)) return;
      s.set({ recommendedSeen: [...s.recommendedSeen.slice(-199), character.id] });
      toast.message("제작자 권장 모델을 적용했어요", { description: "입력창 아래 모델 선택에서 언제든 바꿀 수 있어요." });
    });
    return () => audioRef.current?.pause();
    // 대화방마다 한 번만 실행한다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 답변 뒤 새로고침으로 비공개 이미지가 해금되면 알려 준다.
  const lockedRef = useRef(character.lockedImages);
  useEffect(() => {
    if (character.lockedImages < lockedRef.current) {
      toast.success("새 이미지를 해금했어요", { description: "메뉴의 이미지 앨범에서 다시 볼 수 있어요." });
    }
    lockedRef.current = character.lockedImages;
  }, [character.lockedImages]);

  // ── 전송 ─────────────────────────────────────────────────────────────
  // 모델·답변 설정은 요청마다 body로 넘긴다 (페이지는 대화방마다 key로 새로 마운트된다).
  const [transport] = useState(
    () =>
      new DefaultChatTransport<ChatUIMessage>({
        api: "/api/chat",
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
      outputLevel: s.outputLevel,
      thinkingLevel: s.thinkingLevel,
      memoryLimit: s.memoryLimit,
      language: s.language,
      ...extra,
    };
  };

  const handleApiError = (info: ApiError | null, fallback: string) => {
    const message = info?.error ?? fallback;
    switch (info?.code) {
      case "INSUFFICIENT_POINTS":
        return setPointsDialog({ kind: "points", message });
      case "BONUS_ONLY":
        return setPointsDialog({ kind: "bonus", message });
      case "PAID_ONLY":
        return setPointsDialog({ kind: "paid", message });
      case "SUSPENDED":
        setBlock({ code: "suspended", message });
        return void toast.error(message);
      case "CHAT_DISABLED":
        setBlock({ code: "private", message });
        return void toast.error(message);
      default:
        toast.error(message);
    }
  };

  const { messages, sendMessage, regenerate, stop, status, setMessages, clearError } = useChat<ChatUIMessage>({
    id: props.room.id,
    messages: props.initialMessages,
    transport,
    generateId: createIdGenerator({ prefix: "u", size: 18 }),
    onData: (part) => {
      if (part.type === "data-points") setPoints(part.data.balance);
    },
    onError: (err) => {
      const info = parseError(err);
      handleApiError(info, "응답을 받지 못했어요. 잠시 후 다시 시도해 주세요.");
      // 서버가 요청을 거절했다면(사용자 메시지 미저장) 낙관적으로 추가한 메시지를 되돌린다.
      if (info && lastTrigger.current === "submit") {
        setMessages((prev) => {
          const last = prev[prev.length - 1];
          if (last?.role !== "user") return prev;
          setInput(textOf(last));
          return prev.slice(0, -1);
        });
      }
      // 재생성이 거절되면 원래 답변을 되살린다.
      if (lastTrigger.current === "regenerate" && regeneratePrev.current) restorePrevious();
    },
    onFinish: ({ message, isAbort, isError }) => {
      const withImage = imageAfterReply.current;
      imageAfterReply.current = false;
      if (isError || message.role !== "assistant") return;
      const kind = lastTrigger.current;
      const text = textOf(message);
      if (!text.trim()) {
        if (kind === "regenerate") restorePrevious();
        else setMessages((prev) => prev.filter((m) => m.id !== message.id));
        if (!isAbort) toast.error(`빈 응답이 와서 ${POINT_NAME}을 돌려드렸어요.`);
        return;
      }
      // 이어쓰기 응답은 직전 답변 뒤에 이어 붙어 오므로 이번 단계만 남긴다.
      if (kind === "continue") {
        setMessages((prev) => prev.map((m) => (m.id === message.id ? { ...m, parts: [{ type: "text", text }] } : m)));
      }
      setVariants((v) => ({ ...v, [message.id]: kind === "regenerate" ? [...regenerateBase.current, text] : [text] }));
      // 성인 장면 모드에서 본문 장면 이미지를 켠 방: 대화 모델이 본문에 이미지 자리를 넣었으면 그 자리에 바로 그린다 (Venice 채팅처럼 확인 없이).
      const inlineImage =
        props.explicitScene &&
        roomRef.current.imagesEnabled &&
        roomRef.current.inlineImages &&
        props.sceneImageCost !== null &&
        !isAbort &&
        Boolean(parseAssistantText(text).image);
      if (kind === "regenerate") {
        // 이전 답변의 장면 이미지는 대화에서 빠지고 앨범에 남는다.
        setExtras((e) => (e[message.id] ? { ...e, [message.id]: { ...e[message.id], attachments: [] } } : e));
        if (inlineImage) void generateScene(message.id, false, true);
      } else {
        setRoom((r) => ({ ...r, messageCount: r.messageCount + (kind === "submit" ? 2 : 1) }));
        const r = roomRef.current;
        if (r.autoImage && r.imagesEnabled && props.sceneImageCost !== null) void generateScene(message.id, true);
        // 입력창 이미지 토글: 보낼 때 이미 동의했으므로 확인 없이 정가로 만든다. 사용자가 생성을 멈춘 답변은 그리지 않는다.
        else if ((withImage || inlineImage) && !isAbort && r.imagesEnabled && props.sceneImageCost !== null) {
          void generateScene(message.id, false, inlineImage);
        }
      }
      router.refresh();
    },
  });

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

  const busy = status === "submitted" || status === "streaming";
  const userTurns = messages.filter((m) => m.role === "user").length;
  const selectedModel = props.models.find((m) => m.id === modelId) ?? props.models[0];
  const lastMessage = messages[messages.length - 1];
  const pendingReply = status === "submitted" && (lastMessage?.role === "user" || trigger === "continue");

  const latestMeta = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].role === "assistant") {
        const { meta } = parseAssistantText(textOf(messages[i]));
        if (meta.date || meta.location) return meta;
      }
    }
    return props.scenario ? { date: props.scenario.date, location: props.scenario.location } : {};
  }, [messages, props.scenario]);

  // ── 예상 차감 ────────────────────────────────────────────────────────
  const hasMemoryPass = props.passes.some((p) => p.kind === "memory_plus");
  const cost: CostBreakdown | null = useMemo(() => {
    if (!selectedModel) return null;
    const note = notes.find((n) => n.id === room.userNoteId);
    const price = messageCost({
      model: selectedModel,
      outputLevel: character.chatSettings.outputLevel ?? settings.outputLevel,
      unlimitedPass: props.passes.some((p) => p.kind === "unlimited"),
      noteExtended: Boolean(note?.extended),
      memoryChunks: room.detailedMemory && hasMemoryPass ? room.memoryChunks : 0,
    });
    return { ...price, lorebookExtra: character.lorebookCount > LOREBOOK_FREE_ENTRIES && room.lorebookLimit > LOREBOOK_FREE_ENTRIES };
  }, [selectedModel, notes, room, character, settings.outputLevel, props.passes, hasMemoryPass]);

  // ── 스크롤 · 상단 바 자동 숨김(모바일) ─────────────────────────────────
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    if (stickToBottom.current && (settings.autoScroll || status !== "streaming")) {
      el.scrollTop = el.scrollHeight;
      lastScrollTop.current = el.scrollTop;
    }
  }, [messages, status, settings.autoScroll, extras]);

  const onScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
    const delta = el.scrollTop - lastScrollTop.current;
    // 사용자가 직접 스크롤할 때만 상단 바를 숨기거나 보인다.
    if (Date.now() - lastUserScroll.current < 400 && Math.abs(delta) > 12) {
      setHeaderHidden(delta > 0 && el.scrollTop > 80);
    }
    lastScrollTop.current = el.scrollTop;
  };
  const markUserScroll = () => {
    lastUserScroll.current = Date.now();
  };

  // ── 메시지 보내기 · 이어쓰기 ─────────────────────────────────────────
  // 이미지 토글은 자동 생성·본문 장면 이미지가 꺼져 있고 장면 이미지를 만들 수 있을 때만 쓴다 (켜져 있으면 어차피 매 답변 만든다).
  const canRequestImage =
    room.imagesEnabled && !room.autoImage && !(props.explicitScene && room.inlineImages) && props.sceneImageCost !== null && !readOnly;
  /** 이번 요청에 이미지 토글을 실어 보내고 토글을 끈다. */
  const takeImageRequest = () => {
    const withImage = imageNext && canRequestImage;
    imageAfterReply.current = withImage;
    setImageNext(false);
    return withImage ? { withImage: true } : {};
  };

  const send = (value: string) => {
    if (busy || readOnly) return;
    clearError();
    lastTrigger.current = "submit";
    setTrigger("submit");
    stickToBottom.current = true;
    setInput("");
    setSuggestions([]);
    void sendMessage({ text: value }, { body: requestBody(takeImageRequest()) });
  };

  const continueStory = () => {
    if (busy || readOnly) return;
    clearError();
    lastTrigger.current = "continue";
    setTrigger("continue");
    stickToBottom.current = true;
    setSuggestions([]);
    void sendMessage(undefined, { body: requestBody({ continueStory: true, ...takeImageRequest() }) });
  };

  const doRegenerate = (extra: { direction?: string; modelId?: string } = {}) => {
    const last = messages[messages.length - 1];
    if (!last || last.role !== "assistant" || busy || readOnly) return;
    clearError();
    lastTrigger.current = "regenerate";
    imageAfterReply.current = false;
    setTrigger("regenerate");
    regenerateBase.current = variants[last.id] ?? [textOf(last)];
    regeneratePrev.current = { id: last.id, text: textOf(last) };
    stickToBottom.current = true;
    void regenerate({ body: requestBody(extra) });
  };

  const onModelChange = (id: string) => {
    setModelId(id);
    modelRef.current = id;
    void updateRoomSettings(room.id, { modelId: id });
  };

  const askHelper = async (mode: "suggest" | "impersonate") => {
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
  /** quiet: 성공 알림 없이 (자동 생성·본문 이미지 자리) */
  async function generateScene(id: string, auto = false, quiet = auto) {
    setImageLoading((l) => [...l, id]);
    try {
      const res = await postJson<{ attachment?: MessageAttachment; balance?: number; skipped?: boolean }>(
        "/api/chat/image",
        { roomId: props.room.id, messageId: id, auto },
        auto ? 3 : 1,
      );
      if (!res.ok) {
        // 자동 생성·본문 장면 이미지는 답변마다 시도하므로 잔액 부족은 창 대신 알림으로만 알린다.
        if (quiet && res.data.code === "PAID_ONLY") {
          return void toast.error(`충전한 ${POINT_NAME}이 부족해 장면 이미지를 ${auto ? "자동으로 " : ""}만들지 못했어요`, {
            description: res.data.error,
            action: { label: "충전하기", onClick: () => router.push("/store") },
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
    if (audio?.id === id && audio.state === "playing") {
      audioRef.current?.pause();
      return setAudio(null);
    }
    audioRef.current?.pause();
    // 오디오 요소 하나를 재사용한다.
    const el = audioRef.current ?? new Audio();
    audioRef.current = el;
    setAudio({ id, state: "loading" });
    const res = await postJson<{ url: string; cost: number; balance?: number }>("/api/chat/tts", { roomId: room.id, messageId: id });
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
      setExtras((e) => ({ ...e, [id]: { attachments: e[id]?.attachments ?? [], rating: undefined } }));
      void rateMessage(room.id, id, { rating: null });
      return;
    }
    if (rating === "dislike") return setDialog({ kind: "feedback", id });
    setExtras((e) => ({ ...e, [id]: { attachments: e[id]?.attachments ?? [], rating: "like" } }));
    void rateMessage(room.id, id, { rating: "like" }).then((res) => !res.ok && toast.error(res.error));
  };

  const handlers = {
    regenerate: (mode: RegenerateMode) => (mode === "again" ? doRegenerate() : setDialog({ kind: mode })),
    edit: async (id: string, text: string) => {
      const res = await editMessage(room.id, id, text);
      if (!res.ok) return void toast.error(res.error);
      const before = textOf(messages.find((m) => m.id === id) ?? { parts: [] });
      setMessages((prev) => prev.map((m) => (m.id === id ? { ...m, parts: [{ type: "text", text }] } : m)));
      setVariants((v) => (v[id] ? { ...v, [id]: v[id].map((t) => (t === before ? text : t)) } : v));
    },
    deleteFrom: (id: string) => setDialog({ kind: "deleteFrom", id }),
    deleteOne: (id: string) => setDialog({ kind: "deleteOne", id }),
    branch: (id: string) => setDialog({ kind: "branch", id }),
    selectVariant: (id: string, index: number) =>
      startTransition(async () => {
        const res = await selectVariant(room.id, id, index);
        if (!res.ok) return void toast.error(res.error);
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
    const userName = props.persona.name || "나";
    const lines = [`${character.name}${room.title ? ` · ${room.title}` : ""}`, `저장한 날: ${new Date().toLocaleString("ko-KR")}`, ""];
    if (props.opening.situation) lines.push(`[시작 상황]\n${props.opening.situation}`, "");
    if (props.opening.firstMessage) lines.push(`${character.name}: ${props.opening.firstMessage}`, "");
    for (const m of messages) {
      const t = textOf(m);
      lines.push(`${m.role === "user" ? userName : character.name}: ${m.role === "assistant" ? parseAssistantText(t).body : t}`, "");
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

  const chips = readOnly ? [] : suggestions.length ? suggestions : userTurns === 0 ? (props.scenario?.replySuggestions ?? []).filter(Boolean) : [];
  const avatar = character.images[0]?.url;
  const textSize = TEXT_SIZE_CLASS[settings.textSize];
  const bubbleClass = (BUBBLE_COLORS.find((b) => b.value === room.bubble) ?? BUBBLE_COLORS[0]).className;
  const storyMode = character.chatSettings.storyMode ?? room.storyMode;
  const lastAssistantId = [...messages].reverse().find((m) => m.role === "assistant")?.id;
  const dialogId = dialog && "id" in dialog ? dialog.id : "";
  const dialogMessage = dialog?.kind === "image" ? messages.find((m) => m.id === dialogId) : undefined;
  const dialogPhoto = dialogMessage ? parseAssistantText(textOf(dialogMessage)).meta.photo : undefined;
  const freeModel = props.models.find((m) => m.cost === 0);
  const sceneCost = props.sceneImageCost ?? 0;

  return (
    <div className="flex h-[calc(100dvh-var(--header-height))] flex-col overflow-hidden">
      {/* 대화방 상단 바 (모바일에서 아래로 스크롤하면 숨김) */}
      <div
        className={cn(
          "z-10 flex h-14 shrink-0 items-center gap-2 border-b border-border/60 bg-background px-2 transition-[margin] duration-200 sm:px-4",
          headerHidden && "max-sm:-mt-14",
        )}
      >
        <Button variant="ghost" size="icon" asChild aria-label="캐릭터로 돌아가기">
          <Link href={`/character/${character.id}`}>
            <ChevronLeft className="size-5" />
          </Link>
        </Button>
        <AvatarImg src={avatar} name={character.name} className="size-8" />
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1.5 truncate text-sm font-semibold">
            <span className="truncate">{room.title || character.name}</span>
            {character.isAdult && <span className="shrink-0 rounded bg-rose-500/15 px-1 text-[10px] font-bold text-rose-300">19</span>}
          </p>
          {(latestMeta.date || latestMeta.location) && !hideContent && (
            <p className="truncate text-[11px] text-muted-foreground">{[latestMeta.date, latestMeta.location].filter(Boolean).join(" · ")}</p>
          )}
        </div>
        <Link
          href="/store"
          className="flex h-7 shrink-0 items-center gap-1 rounded-full bg-muted px-2.5 text-xs font-semibold"
          aria-label={`보유 ${POINT_NAME}`}
        >
          <Coins className="size-3.5 text-primary" />
          {points.toLocaleString()}
        </Link>
        <ChatMenu
          room={room}
          patchRoom={patchRoom}
          character={character}
          personas={props.personas}
          rooms={props.rooms}
          notes={notes}
          setNotes={(updater) => setNotes(updater)}
          supportsReasoning={Boolean(selectedModel?.supportsReasoning)}
          freeModel={selectedModel?.cost === 0}
          sceneImageCost={props.sceneImageCost}
          explicitScene={props.explicitScene}
          hasMemoryPass={hasMemoryPass}
          readOnly={readOnly}
          imageRatings={imageRatings}
          onImageRated={onImageRated}
          onReset={onReset}
          onSaveText={saveText}
        />
      </div>

      {/* 메시지 영역 */}
      <div
        ref={scrollRef}
        onScroll={onScroll}
        onWheel={markUserScroll}
        onTouchMove={markUserScroll}
        onClick={() => headerHidden && setHeaderHidden(false)}
        className="min-h-0 flex-1 overflow-y-auto"
      >
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-6">
          {hideContent ? (
            <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed px-6 py-16 text-center">
              <span className="flex size-12 items-center justify-center rounded-full bg-muted">
                <Lock className="size-5 text-muted-foreground" />
              </span>
              <p className="font-semibold">성인 콘텐츠 대화예요</p>
              <p className="max-w-sm text-sm text-muted-foreground">{block?.message}</p>
              <Button asChild className="bg-brand mt-1 rounded-xl text-white">
                <Link href="/settings/safety">성인 콘텐츠 설정</Link>
              </Button>
            </div>
          ) : (
            <>
              <p className="text-center text-[11px] text-muted-foreground">캐릭터의 답변은 AI가 생성한 창작물이며 사실이 아닐 수 있어요.</p>
              {room.branchedFrom && messages.length > 0 && (
                <p className="text-center text-[11px] text-muted-foreground">다른 대화방에서 분기한 대화예요.</p>
              )}
              {props.opening.playGuide && <PlayGuide text={props.opening.playGuide} />}
              {props.opening.situation && (
                <div className="rounded-xl bg-muted/60 px-4 py-3">
                  <p className={cn("whitespace-pre-wrap italic text-muted-foreground", textSize)}>{props.opening.situation}</p>
                </div>
              )}
              {props.opening.firstMessage && (
                <div className="flex gap-3">
                  <AvatarImg src={avatar} name={character.name} className="mt-0.5 size-9" />
                  <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                    <span className="text-sm font-semibold">{character.name}</span>
                    <div className={cn(!storyMode && "rounded-2xl rounded-tl-md bg-card px-4 py-3 ring-1 ring-border")}>
                      <MessageBody text={props.opening.firstMessage} className={textSize} />
                    </div>
                  </div>
                </div>
              )}

              {messages.map((m, i) => {
                const isLast = i === messages.length - 1;
                const extra = extras[m.id];
                return (
                  <MessageItem
                    key={m.id}
                    id={m.id}
                    role={m.role === "user" ? "user" : "assistant"}
                    text={textOf(m)}
                    characterName={character.name}
                    userName={props.persona.name}
                    avatarUrl={avatar}
                    images={character.images}
                    textSizeClass={textSize}
                    bubbleClass={bubbleClass}
                    storyMode={storyMode}
                    streaming={isLast && busy && m.role === "assistant"}
                    busy={busy}
                    isLast={isLast && m.id === lastAssistantId}
                    variants={variants[m.id] ?? EMPTY}
                    readOnly={readOnly}
                    imagesEnabled={room.imagesEnabled}
                    canSceneImage={props.sceneImageCost !== null}
                    attachments={extra?.attachments ?? EMPTY}
                    rating={extra?.rating}
                    imageLoading={imageLoading.includes(m.id)}
                    audio={audio?.id === m.id ? audio.state : "idle"}
                    actions={actions}
                  />
                );
              })}
              {pendingReply && (
                <MessageItem
                  id="pending"
                  role="assistant"
                  text=""
                  characterName={character.name}
                  userName={props.persona.name}
                  avatarUrl={avatar}
                  images={character.images}
                  textSizeClass={textSize}
                  bubbleClass={bubbleClass}
                  storyMode={storyMode}
                  streaming
                  busy
                  isLast={false}
                  variants={[]}
                  readOnly
                  imagesEnabled={false}
                  canSceneImage={false}
                  attachments={[]}
                  imageLoading={false}
                  audio="idle"
                  actions={actions}
                />
              )}
            </>
          )}
        </div>
      </div>

      {/* 입력 영역 · 대화 불가 안내 */}
      {block ? (
        <div className="shrink-0 border-t border-border/60 bg-background/95 px-3 pb-[max(env(safe-area-inset-bottom),0.75rem)] pt-3 sm:px-4">
          <div className="mx-auto flex w-full max-w-3xl items-start gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/10 px-4 py-3">
            <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-400" />
            <div className="flex min-w-0 flex-1 flex-col gap-2">
              <p className="text-sm leading-relaxed">{block.message}</p>
              <div className="flex flex-wrap gap-2">
                {block.code === "adult" ? (
                  <Button size="sm" asChild>
                    <Link href="/settings/safety">성인 콘텐츠 설정</Link>
                  </Button>
                ) : block.code !== "suspended" ? (
                  <Button size="sm" variant="secondary" asChild>
                    <Link href="/">다른 캐릭터 둘러보기</Link>
                  </Button>
                ) : null}
              </div>
            </div>
          </div>
        </div>
      ) : (
        <ChatInput
          characterName={character.name}
          busy={busy}
          disabled={readOnly}
          input={input}
          setInput={setInput}
          onSend={send}
          onContinue={continueStory}
          onStop={() => void stop()}
          chips={chips}
          models={props.models}
          modelId={modelId}
          onModelChange={onModelChange}
          recommendedModelId={character.recommendedModel}
          passes={props.passes}
          cost={cost}
          helping={helping}
          onHelper={askHelper}
          bonusOnly={character.nonCommercial}
          image={canRequestImage ? { on: imageNext, cost: props.sceneImageCost ?? 0 } : null}
          onImageChange={setImageNext}
        />
      )}

      {/* ── 다이얼로그 ── */}
      <AlertDialog open={pointsDialog !== null} onOpenChange={(o) => !o && setPointsDialog(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {pointsDialog?.kind === "bonus"
                ? `보너스 ${POINT_NAME}이 부족해요`
                : pointsDialog?.kind === "paid"
                  ? `충전한 ${POINT_NAME}이 부족해요`
                  : `${POINT_NAME}이 부족해요`}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {pointsDialog?.message}{" "}
              {/* 이미지(paid)는 서버 안내에 충전 드립만 쓴다는 설명이 들어 있다. */}
              {pointsDialog?.kind === "bonus"
                ? `이 캐릭터는 2차 창작 작품이라 출석·이벤트로 받은 보너스 ${POINT_NAME}이나 무료 모델로만 이용할 수 있어요.`
                : pointsDialog?.kind === "points" && "충전하거나 무료 모델로 바꿔 보세요."}
              {props.bonusPoints !== null && pointsDialog?.kind === "bonus" && ` (보유 보너스 ${props.bonusPoints.toLocaleString()}${POINT_NAME})`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            {/* 무료 모델은 대화 차감에만 도움이 된다 (이미지는 충전 드립만 쓴다). */}
            {freeModel && pointsDialog?.kind !== "paid" ? (
              <AlertDialogCancel onClick={() => onModelChange(freeModel.id)}>무료 모델로 바꾸기</AlertDialogCancel>
            ) : (
              <AlertDialogCancel>닫기</AlertDialogCancel>
            )}
            <AlertDialogAction asChild>
              <Link href="/store">{pointsDialog?.kind === "bonus" ? "보너스 받으러 가기" : "충전하러 가기"}</Link>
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
        passes={props.passes}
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
          setExtras((e) => ({ ...e, [id]: { attachments: e[id]?.attachments ?? [], rating: "dislike" } }));
          void rateMessage(room.id, id, { rating: "dislike", reason, detail }).then((res) =>
            res.ok ? toast.success("의견을 보냈어요. 고마워요!") : toast.error(res.error),
          );
        }}
      />

      <ReportDialog targetType="message" targetId={dialogId || "-"} open={dialog?.kind === "report"} onOpenChange={(o) => !o && setDialog(null)} />

      <SceneImageConfirm
        open={dialog?.kind === "image"}
        onOpenChange={(o) => !o && setDialog(null)}
        cost={sceneCost}
        replacing={Boolean(dialogId && extras[dialogId]?.attachments?.length)}
        photo={Boolean(dialogPhoto)}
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

/** 제작자 플레이 가이드: 길면 접어 두고 펼쳐 본다. */
function PlayGuide({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  const long = text.length > 140 || text.split("\n").length > 3;
  return (
    <div className="flex items-start gap-2 rounded-xl border border-primary/25 bg-primary/5 px-4 py-3 text-xs text-muted-foreground">
      <Sparkles className="mt-0.5 size-3.5 shrink-0 text-primary" />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p className={cn("whitespace-pre-wrap", long && !open && "line-clamp-3")}>{text}</p>
        {long && (
          <button type="button" className="w-fit text-primary hover:underline" onClick={() => setOpen((o) => !o)}>
            {open ? "접기" : "더보기"}
          </button>
        )}
      </div>
    </div>
  );
}
