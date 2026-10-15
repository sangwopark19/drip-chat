"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useChat } from "@ai-sdk/react";
import { createIdGenerator, DefaultChatTransport, type UIMessage } from "ai";
import { ArrowUp, ChevronLeft, Coins, Lightbulb, PenLine, Sparkles, Square } from "lucide-react";
import { toast } from "sonner";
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
import { AvatarImg } from "@/components/common/avatar-img";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { branchRoom, deleteMessagesFrom, editMessage, selectVariant, updateRoomSettings } from "@/app/(main)/chat/actions";
import type { CharacterImage, StartingScenario } from "@/db/schema";
import type { PublicModel } from "@/lib/ai/models";
import { parseAssistantText } from "@/lib/chat-format";
import { CHAT_MESSAGE_MAX, POINT_NAME } from "@/lib/config";
import { cn } from "@/lib/utils";
import { ChatMenu } from "./chat-menu";
import { MessageBody } from "./message-body";
import { MessageItem } from "./message-item";
import { costLabel, ModelPicker } from "./model-picker";
import { TEXT_SIZE_CLASS, useChatSettings } from "./settings-store";

type ChatUIMessage = UIMessage<never, { points: { balance: number; cost: number; modelId: string } }>;

export type ChatViewProps = {
  room: { id: string; title: string; userNote: string; personaId: string | null; scenarioIndex: number };
  character: { id: string; name: string; images: CharacterImage[] };
  scenario: StartingScenario | null;
  opening: { situation: string; firstMessage: string; playGuide: string };
  initialMessages: ChatUIMessage[];
  initialVariants: Record<string, string[]>;
  models: PublicModel[];
  initialModelId: string;
  personas: { id: string; name: string; description: string; isDefault: boolean }[];
  rooms: { id: string; title: string; lastMessageAt: Date | string; messageCount: number }[];
  points: number;
};

const textOf = (m: { parts: UIMessage["parts"] }) => m.parts.map((p) => (p.type === "text" ? p.text : "")).join("");

export function ChatView(props: ChatViewProps) {
  const { room, character } = props;
  const router = useRouter();
  const settings = useChatSettings();
  const [modelId, setModelId] = useState(props.initialModelId);
  const [points, setPoints] = useState(props.points);
  const [input, setInput] = useState("");
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [variants, setVariants] = useState(props.initialVariants);
  const [needPoints, setNeedPoints] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [helping, setHelping] = useState<"suggest" | "impersonate" | null>(null);
  const [, startTransition] = useTransition();

  const scrollRef = useRef<HTMLDivElement>(null);
  const stickToBottom = useRef(true);
  const lastTrigger = useRef<"submit" | "regenerate">("submit");
  const regenerateBase = useRef<string[]>([]);

  useEffect(() => {
    useChatSettings.persist.rehydrate();
  }, []);

  // 모델·답변 설정은 요청마다 body로 넘긴다 (페이지는 대화방마다 key로 새로 마운트된다).
  const [transport] = useState(
    () =>
      new DefaultChatTransport<ChatUIMessage>({
        api: "/api/chat",
        prepareSendMessagesRequest: ({ messages, trigger, body }) => {
          const last = messages[messages.length - 1];
          return {
            body: {
              ...body,
              roomId: room.id,
              trigger,
              message: trigger === "submit-message" && last?.role === "user" ? { id: last.id, text: textOf(last) } : undefined,
            },
          };
        },
      }),
  );
  const requestBody = () => ({
    modelId,
    outputLevel: settings.outputLevel,
    thinkingLevel: settings.thinkingLevel,
    memoryLimit: settings.memoryLimit,
  });

  const { messages, sendMessage, regenerate, stop, status, setMessages, clearError } = useChat<ChatUIMessage>({
    id: room.id,
    messages: props.initialMessages,
    transport,
    generateId: createIdGenerator({ prefix: "u", size: 18 }),
    onData: (part) => {
      if (part.type === "data-points") setPoints(part.data.balance);
    },
    onError: (err) => {
      let info: { error?: string; code?: string } | null = null;
      try {
        info = JSON.parse(err.message);
      } catch {
        info = null;
      }
      if (info?.code === "INSUFFICIENT_POINTS") setNeedPoints(true);
      else toast.error(info?.error ?? "응답을 받지 못했어요. 잠시 후 다시 시도해 주세요.");
      // 서버가 요청을 거절했다면(사용자 메시지 미저장) 낙관적으로 추가한 메시지를 되돌린다.
      if (info && lastTrigger.current === "submit") {
        setMessages((prev) => {
          const last = prev[prev.length - 1];
          if (last?.role !== "user") return prev;
          setInput(textOf(last));
          return prev.slice(0, -1);
        });
      }
    },
    onFinish: ({ message, isAbort, isError }) => {
      if (isError || message.role !== "assistant") return;
      const text = textOf(message);
      if (!text.trim()) {
        if (!isAbort) toast.error(`빈 응답이 와서 ${POINT_NAME}을 돌려드렸어요.`);
        return;
      }
      setVariants((v) => ({
        ...v,
        [message.id]: lastTrigger.current === "regenerate" ? [...regenerateBase.current, text] : [text],
      }));
      router.refresh();
    },
  });

  const busy = status === "submitted" || status === "streaming";
  const userTurns = messages.filter((m) => m.role === "user").length;
  const selectedModel = props.models.find((m) => m.id === modelId) ?? props.models[0];
  const latestMeta = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].role === "assistant") {
        const { meta } = parseAssistantText(textOf(messages[i]));
        if (meta.date || meta.location) return meta;
      }
    }
    return props.scenario ? { date: props.scenario.date, location: props.scenario.location } : {};
  }, [messages, props.scenario]);

  // 새 메시지·스트리밍 중 하단 고정
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    if (stickToBottom.current && (settings.autoScroll || status !== "streaming")) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages, status, settings.autoScroll]);

  const onScroll = () => {
    const el = scrollRef.current;
    if (el) stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
  };

  const send = (text: string) => {
    const value = text.trim();
    if (!value || busy) return;
    if (value.length > CHAT_MESSAGE_MAX) return void toast.error(`메시지는 ${CHAT_MESSAGE_MAX}자까지 보낼 수 있어요`);
    clearError();
    lastTrigger.current = "submit";
    stickToBottom.current = true;
    setInput("");
    setSuggestions([]);
    void sendMessage({ text: value }, { body: requestBody() });
  };

  const onRegenerate = () => {
    const last = messages[messages.length - 1];
    if (!last || last.role !== "assistant" || busy) return;
    clearError();
    lastTrigger.current = "regenerate";
    regenerateBase.current = variants[last.id] ?? [textOf(last)];
    void regenerate({ body: requestBody() });
  };

  const onSelectVariant = (id: string, index: number) =>
    startTransition(async () => {
      const res = await selectVariant(room.id, id, index);
      if (!res.ok) return void toast.error(res.error);
      setMessages((prev) => prev.map((m) => (m.id === id ? { ...m, parts: [{ type: "text", text: res.data.content }] } : m)));
    });

  const onEdit = async (id: string, text: string) => {
    const res = await editMessage(room.id, id, text);
    if (!res.ok) return void toast.error(res.error);
    setMessages((prev) => prev.map((m) => (m.id === id ? { ...m, parts: [{ type: "text", text }] } : m)));
    setVariants((v) => (v[id] ? { ...v, [id]: v[id].map((t) => (t === textOf(messages.find((m) => m.id === id)!) ? text : t)) } : v));
  };

  const onDeleteFrom = (id: string) =>
    startTransition(async () => {
      const res = await deleteMessagesFrom(room.id, id);
      if (!res.ok) return void toast.error(res.error);
      setMessages((prev) => prev.slice(0, prev.findIndex((m) => m.id === id)));
      setConfirmDelete(null);
    });

  const onBranch = (id: string) =>
    startTransition(async () => {
      const res = await branchRoom(room.id, id);
      if (!res.ok) return void toast.error(res.error);
      toast.success("새 대화방으로 분기했어요");
      router.push(`/chat/${res.data.roomId}`);
    });

  const onModelChange = (id: string) => {
    setModelId(id);
    void updateRoomSettings(room.id, { modelId: id });
  };

  const askHelper = async (mode: "suggest" | "impersonate") => {
    setHelping(mode);
    try {
      const res = await fetch("/api/chat/suggest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ roomId: room.id, mode, draft: mode === "impersonate" ? input : undefined }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      if (mode === "suggest") setSuggestions(data.suggestions);
      else setInput(data.text);
    } catch (err) {
      toast.error(err instanceof Error && err.message ? err.message : "잠시 후 다시 시도해 주세요");
    } finally {
      setHelping(null);
    }
  };

  const insertAsterisks = () => setInput((v) => `${v}${v && !v.endsWith(" ") ? " " : ""}**`);

  const chips = suggestions.length ? suggestions : userTurns === 0 ? (props.scenario?.replySuggestions ?? []).filter(Boolean) : [];
  const avatar = character.images[0]?.url;
  const textSize = TEXT_SIZE_CLASS[settings.textSize];

  return (
    <div className="flex h-[calc(100dvh-var(--header-height))] flex-col">
      {/* 대화방 상단 바 */}
      <div className="flex h-14 shrink-0 items-center gap-2 border-b border-border/60 px-2 sm:px-4">
        <Button variant="ghost" size="icon" asChild aria-label="캐릭터로 돌아가기">
          <Link href={`/character/${character.id}`}>
            <ChevronLeft className="size-5" />
          </Link>
        </Button>
        <AvatarImg src={avatar} name={character.name} className="size-8" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold">{room.title || character.name}</p>
          {(latestMeta.date || latestMeta.location) && (
            <p className="truncate text-[11px] text-muted-foreground">{[latestMeta.date, latestMeta.location].filter(Boolean).join(" · ")}</p>
          )}
        </div>
        <Link
          href="/points"
          className="flex h-7 items-center gap-1 rounded-full bg-muted px-2.5 text-xs font-semibold"
          aria-label={`보유 ${POINT_NAME}`}
        >
          <Coins className="size-3.5 text-primary" />
          {points.toLocaleString()}
        </Link>
        <ChatMenu
          room={room}
          characterId={character.id}
          characterName={character.name}
          personas={props.personas}
          rooms={props.rooms}
          supportsReasoning={Boolean(selectedModel?.supportsReasoning)}
        />
      </div>

      {/* 메시지 영역 */}
      <div ref={scrollRef} onScroll={onScroll} className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-6">
          <p className="text-center text-[11px] text-muted-foreground">캐릭터의 답변은 AI가 생성한 창작물이며 사실이 아닐 수 있어요.</p>
          {props.opening.playGuide && (
            <div className="flex items-start gap-2 rounded-xl border border-primary/25 bg-primary/5 px-4 py-3 text-xs text-muted-foreground">
              <Sparkles className="mt-0.5 size-3.5 shrink-0 text-primary" />
              {props.opening.playGuide}
            </div>
          )}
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
                <div className="rounded-2xl rounded-tl-md bg-card px-4 py-3 ring-1 ring-border">
                  <MessageBody text={props.opening.firstMessage} className={textSize} />
                </div>
              </div>
            </div>
          )}

          {messages.map((m, i) => {
            const isLast = i === messages.length - 1;
            return (
              <MessageItem
                key={m.id}
                role={m.role === "user" ? "user" : "assistant"}
                text={textOf(m)}
                characterName={character.name}
                avatarUrl={avatar}
                images={character.images}
                textSizeClass={textSize}
                streaming={isLast && busy && m.role === "assistant"}
                busy={busy}
                isLast={isLast}
                variants={variants[m.id] ?? []}
                onRegenerate={onRegenerate}
                onEdit={(text) => onEdit(m.id, text)}
                onDeleteFrom={() => setConfirmDelete(m.id)}
                onBranch={() => onBranch(m.id)}
                onSelectVariant={(index) => onSelectVariant(m.id, index)}
              />
            );
          })}
          {status === "submitted" && messages[messages.length - 1]?.role === "user" && (
            <MessageItem
              role="assistant"
              text=""
              characterName={character.name}
              avatarUrl={avatar}
              images={character.images}
              textSizeClass={textSize}
              streaming
              busy
              isLast
              variants={[]}
              onRegenerate={() => {}}
              onEdit={async () => {}}
              onDeleteFrom={() => {}}
              onBranch={() => {}}
              onSelectVariant={() => {}}
            />
          )}
        </div>
      </div>

      {/* 입력 영역 */}
      <div className="shrink-0 border-t border-border/60 bg-background/95 px-3 pb-[max(env(safe-area-inset-bottom),0.75rem)] pt-2 sm:px-4">
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-2">
          {chips.length > 0 && (
            <div className="scrollbar-none flex gap-2 overflow-x-auto">
              {chips.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setInput(s)}
                  className="shrink-0 rounded-full border border-border bg-card px-3 py-1.5 text-xs text-foreground/90 hover:border-primary/50"
                >
                  {s}
                </button>
              ))}
            </div>
          )}
          <div className="flex flex-col gap-2 rounded-2xl border border-border bg-card p-2 focus-within:border-primary/50">
            <div className="flex items-end gap-1">
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button variant="ghost" size="icon" className="size-8 shrink-0 text-lg" onClick={insertAsterisks} aria-label="행동 묘사 넣기">
                    *
                  </Button>
                </TooltipTrigger>
                <TooltipContent>행동·상황은 *별표* 사이에 쓰세요</TooltipContent>
              </Tooltip>
              <textarea
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    send(input);
                  }
                }}
                rows={1}
                placeholder={`${character.name}에게 메시지 보내기`}
                className="field-sizing-content max-h-40 min-h-8 flex-1 resize-none bg-transparent py-1.5 text-[15px] outline-none placeholder:text-muted-foreground"
              />
              {busy ? (
                <Button size="icon" variant="secondary" className="size-8 shrink-0 rounded-full" onClick={() => stop()} aria-label="생성 중지">
                  <Square className="size-3.5 fill-current" />
                </Button>
              ) : (
                <Button
                  size="icon"
                  className="bg-brand size-8 shrink-0 rounded-full text-white"
                  disabled={!input.trim()}
                  onClick={() => send(input)}
                  aria-label="보내기"
                >
                  <ArrowUp className="size-4" />
                </Button>
              )}
            </div>
            <div className="flex items-center gap-1.5">
              <ModelPicker models={props.models} value={modelId} onChange={onModelChange} />
              <Button
                variant="ghost"
                size="sm"
                className="h-8 rounded-full px-2.5 text-xs"
                disabled={busy || helping !== null}
                onClick={() => askHelper("suggest")}
              >
                <Lightbulb className="size-3.5" /> {helping === "suggest" ? "생각 중…" : "추천답변"}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className="h-8 rounded-full px-2.5 text-xs"
                disabled={busy || helping !== null}
                onClick={() => askHelper("impersonate")}
              >
                <PenLine className="size-3.5" /> {helping === "impersonate" ? "쓰는 중…" : "대신 쓰기"}
              </Button>
              <span className="ml-auto hidden text-[11px] text-muted-foreground sm:inline">
                {selectedModel ? `${costLabel(selectedModel.cost)} / 메시지` : ""}
              </span>
            </div>
          </div>
        </div>
      </div>

      <AlertDialog open={needPoints} onOpenChange={setNeedPoints}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{POINT_NAME}이 부족해요</AlertDialogTitle>
            <AlertDialogDescription>
              {selectedModel?.name}은 메시지마다 {costLabel(selectedModel?.cost ?? 0)}가 필요해요. 충전하거나 무료 모델로 바꿔 보세요.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel
              onClick={() => {
                const free = props.models.find((m) => m.cost === 0);
                if (free) onModelChange(free.id);
              }}
            >
              무료 모델로 바꾸기
            </AlertDialogCancel>
            <AlertDialogAction asChild>
              <Link href="/points">충전하러 가기</Link>
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={confirmDelete !== null} onOpenChange={(o) => !o && setConfirmDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>여기부터 삭제할까요?</AlertDialogTitle>
            <AlertDialogDescription>선택한 메시지와 그 이후의 대화가 모두 지워집니다.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>취소</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => confirmDelete && onDeleteFrom(confirmDelete)}>
              삭제
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
