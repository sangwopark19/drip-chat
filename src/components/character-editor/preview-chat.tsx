"use client";

import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useChat, type Chat } from "@ai-sdk/react";
import type { UIMessage } from "ai";
import { Loader2, MapPin, MessageCircle, RotateCcw, SendHorizontal, Smile, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { MessageBody } from "@/components/chat/message-body";
import { fillPlaceholders, parseAssistantText } from "@/lib/chat-format";
import { imageAssets, MULTI_IMAGE_MAX, SITE_IMAGE_PREFIXES, type BodyImages } from "@/lib/chat-markdown";
import { PREVIEW_CHAT_LIMIT } from "@/lib/config";
import { canPreview, type CharacterDraft } from "@/lib/validation/character";
import { cn } from "@/lib/utils";

const INPUT_MAX = 1000;

function messageText(message: UIMessage) {
  return message.parts.map((p) => (p.type === "text" ? p.text : "")).join("");
}

/** 라우트가 돌려준 {"error": "..."} 본문에서 사용자용 문구를 꺼낸다. */
function errorText(error: Error) {
  try {
    const data = JSON.parse(error.message) as { error?: unknown };
    if (typeof data.error === "string") return data.error;
  } catch {
    // JSON이 아니면 아래에서 처리
  }
  return error.message && error.message.length < 200 ? error.message : "응답을 받지 못했어요. 잠시 후 다시 시도해 주세요";
}

/** 채팅 화면과 같은 본문 렌더 (제작자 미리보기라 비공개 에셋 코드도 보여 준다) */
function Body({ text, images }: { text: string; images?: BodyImages }) {
  return <MessageBody text={text} images={images} className="gap-2 text-sm leading-relaxed" />;
}

function MetaChips({ date, location, emotion }: { date?: string; location?: string; emotion?: string }) {
  if (!date && !location && !emotion) return null;
  return (
    <div className="flex flex-wrap gap-1">
      {(date || location) && (
        <span className="flex items-center gap-1 rounded-full bg-secondary px-2 py-0.5 text-[11px] text-muted-foreground">
          <MapPin className="size-3" />
          {[date, location].filter(Boolean).join(" · ")}
        </span>
      )}
      {emotion && (
        <span className="flex items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-[11px] text-primary">
          <Smile className="size-3" />
          {emotion}
        </span>
      )}
    </div>
  );
}

function Avatar({ url }: { url?: string }) {
  return (
    <div className="size-9 shrink-0 overflow-hidden rounded-full bg-muted">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {url && <img src={url} alt="" className="size-full object-cover" />}
    </div>
  );
}

/**
 * 제작 화면의 채팅 테스트. Chat 인스턴스는 편집기에서 하나만 만들고,
 * 데스크톱 패널과 모바일 시트가 같은 대화를 함께 본다.
 */
export function PreviewChat({
  chat,
  draft,
  scenarioIndex,
  onScenarioChange,
  userName,
  onOpenSettings,
  onClose,
  className,
}: {
  chat: Chat<UIMessage>;
  draft: CharacterDraft;
  scenarioIndex: number;
  onScenarioChange: (index: number) => void;
  userName: string;
  /** 테스트에 필요한 항목이 빠졌을 때 캐릭터 설정 단계로 이동 */
  onOpenSettings?: () => void;
  onClose?: () => void;
  className?: string;
}) {
  const { messages, sendMessage, status, error, stop, setMessages, regenerate, clearError } = useChat({ chat });
  const [input, setInput] = useState("");
  const scrollRef = useRef<HTMLDivElement>(null);

  const scenario = draft.scenarios[scenarioIndex] ?? draft.scenarios[0];
  const names = { user: userName.trim() || "사용자", char: draft.name.trim() || "캐릭터" };
  const ready = canPreview(draft);
  const situation = scenario?.situation.trim() ?? "";
  const firstMessage = scenario?.firstMessage.trim() ?? "";
  const userTurns = messages.filter((m) => m.role === "user").length;
  const limitReached = userTurns >= PREVIEW_CHAT_LIMIT;
  const busy = status === "submitted" || status === "streaming";
  const canSend = ready && !limitReached && !busy;
  const suggestions = (scenario?.replySuggestions ?? []).map((s) => s.trim()).filter(Boolean);
  const mainImage = draft.images[0]?.url;
  // 저장소 공개 주소 목록은 서버 설정이라 여기서는 사이트 경로와 에셋 주소만 보여 준다.
  const bodyImages = useMemo<BodyImages>(
    () => ({ assets: imageAssets(draft.images), allowedPrefixes: SITE_IMAGE_PREFIXES, max: MULTI_IMAGE_MAX }),
    [draft.images],
  );

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, status, error]);

  function reset() {
    void stop();
    setMessages([]);
    clearError();
  }

  // 저장하지 않은 초안을 매 요청에 함께 보낸다 (편집기의 transport가 body로 옮긴다).
  const requestBody = () => ({ body: { draft, scenarioIndex } });

  function send(text: string) {
    const value = text.trim().slice(0, INPUT_MAX);
    if (!value || !canSend) return;
    void sendMessage({ text: value }, requestBody());
    setInput("");
  }

  function handleKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      send(input);
    }
  }

  const placeholder = !ready
    ? "이름과 캐릭터 설정을 먼저 입력하세요"
    : limitReached
      ? "테스트 횟수를 모두 사용했어요. 초기화해 주세요"
      : "메시지를 입력하세요";

  return (
    <div className={cn("flex min-h-0 flex-col overflow-hidden rounded-2xl border border-border bg-card", className)}>
      <div className="flex items-center gap-2 border-b border-border px-3 py-2.5">
        <MessageCircle className="size-4 text-primary" />
        <span className="text-sm font-semibold">채팅 테스트</span>
        <span
          className={cn("text-xs tabular-nums text-muted-foreground", limitReached && "text-primary")}
          aria-label="사용한 테스트 횟수"
        >
          {userTurns} / {PREVIEW_CHAT_LIMIT}
        </span>
        <div className="ml-auto flex items-center gap-1">
          <Button type="button" variant="ghost" size="sm" onClick={reset} disabled={messages.length === 0 && !error}>
            <RotateCcw /> 초기화
          </Button>
          {onClose && (
            <Button type="button" variant="ghost" size="icon-sm" onClick={onClose} aria-label="채팅 테스트 닫기">
              <X />
            </Button>
          )}
        </div>
      </div>

      {draft.scenarios.length > 1 && (
        <div className="border-b border-border px-3 py-2">
          <Select
            value={String(Math.min(scenarioIndex, draft.scenarios.length - 1))}
            onValueChange={(v) => {
              onScenarioChange(Number(v));
              reset();
            }}
          >
            <SelectTrigger size="sm" className="w-full" aria-label="테스트할 시작 상황">
              <SelectValue />
            </SelectTrigger>
            <SelectContent position="popper">
              {draft.scenarios.map((s, i) => (
                <SelectItem key={s.id} value={String(i)}>
                  {i + 1}. {s.title.trim() || "제목 없음"}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}

      <div ref={scrollRef} className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-3 py-4">
        {!ready ? (
          <div className="m-auto flex max-w-64 flex-col items-center gap-3 text-center text-sm text-muted-foreground">
            <MessageCircle className="size-8 text-muted-foreground/60" />
            <p>
              캐릭터 <b className="text-foreground">이름</b>과 <b className="text-foreground">캐릭터 설정</b>(또는 상세 정보)을
              입력하면 저장하지 않고도 바로 대화해 볼 수 있어요.
            </p>
            {onOpenSettings && (
              <Button type="button" variant="outline" size="sm" onClick={onOpenSettings}>
                캐릭터 설정 채우기
              </Button>
            )}
          </div>
        ) : (
          <>
            {scenario?.playGuide.trim() && (
              <p className="rounded-lg bg-muted/60 px-3 py-2 text-xs leading-relaxed text-muted-foreground">
                {scenario.playGuide.trim()}
              </p>
            )}
            <MetaChips date={scenario?.date.trim()} location={scenario?.location.trim()} />
            {situation && (
              <p className="whitespace-pre-wrap text-sm italic leading-relaxed text-muted-foreground">
                {fillPlaceholders(situation, names)}
              </p>
            )}
            {firstMessage ? (
              <div className="flex gap-2">
                <Avatar url={mainImage} />
                <div className="flex min-w-0 flex-col gap-1">
                  <span className="text-xs font-medium text-muted-foreground">{names.char}</span>
                  <div className="rounded-2xl rounded-tl-sm bg-secondary px-3 py-2">
                    <Body text={fillPlaceholders(firstMessage, names)} images={bodyImages} />
                  </div>
                </div>
              </div>
            ) : (
              messages.length === 0 && (
                <p className="rounded-lg bg-muted/60 px-3 py-2 text-xs leading-relaxed text-muted-foreground">
                  시작 상황의 첫 대사가 아직 없어서 먼저 말을 걸어 시작해요. 첫 대사를 쓰면 그 장면부터 테스트할 수 있어요.
                </p>
              )
            )}

            {messages.map((m) => {
              const text = messageText(m);
              if (m.role === "user") {
                return (
                  <div key={m.id} className="ml-auto max-w-[85%] rounded-2xl rounded-tr-sm bg-primary/90 px-3 py-2">
                    <p className="whitespace-pre-wrap text-sm leading-relaxed text-primary-foreground">{text}</p>
                  </div>
                );
              }
              const { meta, body } = parseAssistantText(text);
              const image = draft.images.find((i) => meta.emotion && i.emotion.trim() === meta.emotion) ?? draft.images[0];
              return (
                <div key={m.id} className="flex gap-2">
                  <Avatar url={image?.url} />
                  <div className="flex min-w-0 flex-col gap-1">
                    <span className="text-xs font-medium text-muted-foreground">{names.char}</span>
                    <MetaChips date={meta.date} location={meta.location} emotion={meta.emotion} />
                    <div className="rounded-2xl rounded-tl-sm bg-secondary px-3 py-2">
                      {body ? <Body text={body} images={bodyImages} /> : <Loader2 className="size-4 animate-spin text-muted-foreground" />}
                    </div>
                  </div>
                </div>
              );
            })}

            {status === "submitted" && (
              <div className="flex gap-2">
                <Avatar url={mainImage} />
                <div className="flex items-center rounded-2xl rounded-tl-sm bg-secondary px-3 py-2.5">
                  <Loader2 className="size-4 animate-spin text-muted-foreground" />
                </div>
              </div>
            )}

            {error && (
              <div className="flex flex-col items-start gap-2 rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2.5 text-xs text-destructive">
                {errorText(error)}
                {!limitReached && messages.at(-1)?.role === "user" && (
                  <Button type="button" variant="outline" size="xs" onClick={() => void regenerate(requestBody())}>
                    다시 시도
                  </Button>
                )}
              </div>
            )}

            {userTurns === 0 && suggestions.length > 0 && !busy && (
              <div className="flex flex-col items-end gap-1.5">
                {suggestions.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => send(s)}
                    className="max-w-[85%] rounded-2xl border border-primary/40 px-3 py-1.5 text-left text-xs text-foreground/90 transition hover:bg-primary/10"
                  >
                    {s}
                  </button>
                ))}
              </div>
            )}

            {limitReached && !busy && (
              <p className="text-center text-xs text-muted-foreground">
                테스트는 {PREVIEW_CHAT_LIMIT}번까지 할 수 있어요. 초기화하면 처음부터 다시 해 볼 수 있어요.
              </p>
            )}
          </>
        )}
      </div>

      <form
        className="flex items-end gap-2 border-t border-border p-2.5"
        onSubmit={(e) => {
          e.preventDefault();
          send(input);
        }}
      >
        <Textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
          maxLength={INPUT_MAX}
          disabled={!ready || limitReached}
          placeholder={placeholder}
          rows={1}
          className="max-h-32 min-h-10 resize-none"
          aria-label="테스트 메시지"
        />
        {busy ? (
          <Button type="button" size="icon-lg" variant="secondary" onClick={() => void stop()} aria-label="응답 중지">
            <span className="size-3 rounded-sm bg-foreground" />
          </Button>
        ) : (
          <Button type="submit" size="icon-lg" disabled={!canSend || !input.trim()} aria-label="보내기">
            <SendHorizontal />
          </Button>
        )}
      </form>
    </div>
  );
}
