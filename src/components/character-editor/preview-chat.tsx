"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useChat, type Chat } from "@ai-sdk/react";
import type { UIMessage } from "ai";
import { CAST_REASON_LABELS, type CastTrace } from "@/lib/ai/cast";
import type { LorebookTrace } from "@/lib/ai/prompt";
import { ArrowUp, Asterisk, Loader2, MapPin, MessageCircle, PenLine, Pencil, RotateCcw, Smile, X } from "lucide-react";
import { toast } from "sonner";
import { CHIP_BOX, ChipPill } from "@/components/ui/chip";
import { CommandChip, CommandNotice, useCommandPalette } from "@/components/chat/command-palette";
import { CommandDocument } from "@/components/chat/command-document";
import type { ReplyFormat, ReplyLayout } from "@/lib/reply-layout";
import { MessageBody } from "@/components/chat/message-body";
import { SituationBody } from "@/components/chat/situation-body";
import { Face, ReplySegments } from "@/components/chat/reply-segments";
import { FaceImg } from "@/components/common/face-img";
import type { FaceFrame } from "@/lib/face-frame";
import { StatusWindowPanel } from "@/components/chat/status-window-panel";
import { ownImages } from "@/lib/cast-assets";
import { chatSpeakers, openingCast, resolveCastSpeaker, stripSpeakerMarkers } from "@/lib/cast-format";
import { creatorCommands, inputWithCommand, parseCommand, publicCommands } from "@/lib/chat-commands";
import { emotionFace, fillOpening, fillPlaceholders, parseAssistantText } from "@/lib/chat-format";
import { imageAssets, MULTI_IMAGE_MAX, SITE_IMAGE_PREFIXES, type BodyImages } from "@/lib/chat-markdown";
import { segmentReply } from "@/lib/chat-segments";
import { PREVIEW_CHAT_LIMIT } from "@/lib/config";
import { currentStatusWindow, statusWindowDisplay } from "@/lib/status-window";
import { draftStatusWindow } from "@/lib/game";
import { canPreview, scenarioStart, type CharacterDraft, type DraftProblem } from "@/lib/validation/character";
import { cn } from "@/lib/utils";
import { Button } from "./button";
import type { MissingItem } from "./editor-frame";
import { PreviewChecks } from "./preview-checks";
import { previewPersona, previewTarget, type PreviewOptions } from "./scene-plan";

export type PreviewMessage = UIMessage<{ short?: boolean; firstMs?: number; endMs?: number; format?: ReplyFormat; template?: ReplyLayout["template"]; lorebook: LorebookTrace[]; cast?: CastTrace[] }>;

/** 한도 때문에 카드를 불러오지 못한 까닭 */
const CAST_DROP_LABELS = { count: "인원 한도", chars: "글자 수 한도" } as const;

/**
 * 이번 답변에 불러온 인물 카드와 한도 때문에 빠진 인물 (본 채팅과 같은 선택 함수의 결과).
 * scene: 이 답변이 상태 태그 cast로 알린 장면 인물. 다음 답변은 이 인물들의 카드를 이어서 불러온다.
 */
function CastTraceNote({ trace, scene }: { trace: CastTrace[]; scene?: string[] }) {
  if (!trace.length) return null;
  const loaded = trace.filter((t) => t.loaded);
  const dropped = trace.filter((t) => !t.loaded && (t.dropped === "count" || t.dropped === "chars"));
  return (
    <div className="flex flex-col gap-0.5 py-1 text-xs leading-relaxed text-muted-foreground">
      <p>
        이번 답변에 불러온 인물:{" "}
        {loaded.length ? loaded.map((t) => `${t.name}(${t.reason ? CAST_REASON_LABELS[t.reason] : "선택됨"})`).join(", ") : "없음"}
      </p>
      {dropped.length > 0 && (
        <p className="text-amber-700 dark:text-amber-400">
          예산 때문에 빠진 인물:{" "}
          {dropped.map((t) => `${t.name}(${CAST_DROP_LABELS[t.dropped as keyof typeof CAST_DROP_LABELS]})`).join(", ")}
        </p>
      )}
      {scene && <p>이 답변이 알린 장면 인물: {scene.length ? scene.join(", ") : "없음"}</p>}
    </div>
  );
}

/** 채팅 테스트 입력 글자 수 (투킷 2,000자) */
const INPUT_MAX = 2000;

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

/** 채팅 화면과 같은 본문 렌더: *지문*과 "대사"를 나눠 보여 준다 (제작자 미리보기라 비공개 에셋 코드도 보여 준다) */
function Body({ text, images }: { text: string; images?: BodyImages }) {
  return <MessageBody text={text} images={images} className="gap-2 text-sm leading-relaxed" />;
}

/** 채팅 테스트 말풍선 모양 (실제 채팅과 같은 조각 화면, 패널 크기에 맞춘 글자·여백) */
const PREVIEW_REPLY_STYLE = {
  textClassName: "text-sm leading-relaxed",
  bubbleClassName: "bg-secondary px-3 py-2",
  nameClassName: "text-xs font-medium text-foreground/80",
  avatarClassName: "size-9",
} as const;

function MetaChips({ date, location, emotion }: { date?: string; location?: string; emotion?: string }) {
  if (!date && !location && !emotion) return null;
  return (
    <div className="flex flex-wrap gap-1">
      {(date || location) && (
        <span className="flex items-center gap-1 rounded-full bg-secondary px-2 py-0.5 text-xs text-muted-foreground">
          <MapPin className="size-3" />
          {[date, location].filter(Boolean).join(" · ")}
        </span>
      )}
      {emotion && (
        <span className="flex items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-xs text-primary">
          <Smile className="size-3" />
          {emotion}
        </span>
      )}
    </div>
  );
}

function Avatar({ url, face, name }: { url?: string; face?: FaceFrame; name: string }) {
  if (url) return <FaceImg src={url} face={face} name={name} className="size-9" />;
  return (
    <div className="flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-muted text-xs font-bold text-muted-foreground">
      {name.slice(0, 1)}
    </div>
  );
}

type Suggestions = { at: number; sceneId?: string; items: string[] };

/**
 * 제작 화면의 채팅 테스트 (투킷 채팅 테스트 패널). Chat 인스턴스는 편집기에서 하나만 만들고,
 * 데스크톱 패널과 모바일 시트가 같은 대화를 함께 본다.
 * 첫 대화 날짜·첫 상황·대표 이미지·이름·첫 대사는 입력하는 즉시 반영하고, 필수 항목(canPreview)을 모두 채워야 대화할 수 있다.
 * 못 채운 항목은 입력칸 위에 이름으로 보이고, 누르면 onOpenField로 그 칸에 간다. 투킷처럼 시작 상황은 셸이 정한다.
 */
export function PreviewChat({
  chat,
  draft,
  scenarioIndex,
  settings,
  onSettingsChange,
  userName,
  missing,
  onOpenField,
  onClose,
  className,
}: {
  chat: Chat<PreviewMessage>;
  draft: CharacterDraft;
  scenarioIndex: number;
  settings: PreviewOptions;
  onSettingsChange: (value: PreviewOptions) => void;
  userName: string;
  /** 테스트를 막고 있는 항목 (editor-frame.ts의 previewMissing). 다 채우면 빈 배열 */
  missing: MissingItem[];
  onOpenField: (problem: DraftProblem) => void;
  onClose?: () => void;
  className?: string;
}) {
  const { messages, sendMessage, status, error, stop, setMessages, regenerate, clearError } = useChat({ chat });
  const [input, setInput] = useState("");
  const [suggestions, setSuggestions] = useState<Suggestions | null>(null);
  const [suggesting, setSuggesting] = useState(false);
  /** 입력칸 커서를 옮길 때마다 올린다 (같은 글을 다시 넣어도 커서를 옮기도록) */
  const [caretTick, setCaretTick] = useState(0);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  /** 상황묘사 버튼으로 넣은 ** 사이에 둘 커서 위치 */
  const caretRef = useRef<number | null>(null);
  /** 마지막으로 대화한 시작 설정 (바뀌면 대화를 처음으로) */
  const scenario = draft.scenarios[scenarioIndex] ?? draft.scenarios[0];
  const shownScenarioRef = useRef(scenario?.id);
  const persona = previewPersona(scenario, settings.personaIndex);
  const names = { user: persona?.name || userName.trim() || "사용자", char: draft.name.trim() || "캐릭터" };
  const ready = canPreview(draft, scenarioIndex);
  const situation = scenario?.situation.trim() ?? "";
  const firstMessage = scenario?.firstMessage.trim() ?? "";
  const start = scenario ? scenarioStart(scenario, draft.details) : { date: "", location: "" };
  const dateLabel = [start.date, start.location].filter(Boolean).join(" · ");
  const userTurns = messages.filter((m) => m.role === "user").length;
  const limitReached = userTurns >= PREVIEW_CHAT_LIMIT;
  const busy = status === "submitted" || status === "streaming";
  const canSend = ready && !limitReached && !busy;
  const mainImage = draft.images[0]?.url;
  const mainFace = draft.images[0]?.face;
  // 시작 설정에서 고른 첫 대사 화자 (인물 카드). 없으면 캐릭터 본인의 말풍선이다.
  const firstSpeaker = openingCast(scenario, draft.cast).speaker;
  // 얼굴은 카드에 고른 얼굴, 없으면 그 인물로 분류한 에셋 (본 채팅과 같은 resolveCastSpeaker). 제작자 화면이라 비공개 에셋도 보여 준다.
  const firstSpeakerFace = firstSpeaker ? resolveCastSpeaker(firstSpeaker.name, draft.cast, draft.images) : undefined;
  const firstSpeakerImage = firstSpeakerFace?.imageUrl;
  const castNames = draft.cast.filter((m) => m.name.trim());
  const { speakers, resolveSpeaker, resolveOpening } = chatSpeakers(names.char, names.user, castNames, draft.images);
  // 첫 대사: 첫 대사 화자가 정해져 있으면 표시 없는 대사는 그 인물, 본인 이름 표시는 본인 얼굴이다.
  const openingResolve =
    firstSpeaker ? (name: string) => resolveOpening(name) ?? { name: names.char, imageUrl: mainImage, imageFace: mainFace } : resolveOpening;
  // 본인 얼굴은 인물 카드에 분류한 에셋을 빼고 고른다 (본 채팅과 같다).
  const ownFaces = ownImages(draft.images);
  const shownSuggestions =
    suggestions && suggestions.at === messages.length && suggestions.sceneId === scenario?.id && !busy ? suggestions.items : null;
  // 저장소 공개 주소 목록은 서버 설정이라 여기서는 사이트 경로와 에셋 주소만 보여 준다.
  const bodyImages = useMemo<BodyImages>(
    () => ({ assets: imageAssets(draft.images), allowedPrefixes: SITE_IMAGE_PREFIXES, max: MULTI_IMAGE_MAX }),
    [draft.images],
  );
  // 첫 대사도 채팅 화면처럼 지문·대사를 나눈다. 표시 없는 글이면 말풍선 하나.
  const firstSegments = firstMessage ? segmentReply(fillOpening(firstMessage, names), { source: "opening", images: bodyImages, speakers }) : null;
  // 본 채팅처럼 "/"로 기본·이 작품 단축어를 고른다 (이름·지시를 채운 단축어만, 서버도 같은 기준으로 푼다).
  const commands = useMemo(() => publicCommands(creatorCommands(draft.chatSettings)), [draft.chatSettings]);
  const palette = useCommandPalette({ input, setInput, commands, disabled: !ready || limitReached, textareaRef: inputRef });

  // 고정 상태창: 본 채팅과 같은 패널을 같은 규칙(답변 원문의 태그, 없으면 앞 답변·시작 값)으로 보여 준다.
  const statusConfig = draftStatusWindow(draft.chatSettings);
  // 채팅 테스트는 메시지가 PREVIEW_CHAT_LIMIT개 안이라 렌더마다 계산해도 가볍다 (React Compiler가 알아서 기억한다).
  // 시작 값 출처를 정한 항목은 고른 시작 설정의 날짜·시간·장소로 시작한다 (서버가 모델에 보내는 첫 장면 태그와 같다).
  // HTML 디자인도 여기서 읽는다(설정·이름·시작 설정이 그대로면 React Compiler가 이전 결과를 쓴다).
  const statusWindow = statusWindowDisplay(statusConfig, {
    fill: (t) => fillPlaceholders(t, { user: names.user, char: names.char }),
    start,
    commands,
  });
  // 모델이 그대로 쓴 {{user}}·{{char}}는 실제 채팅처럼 화면에서 이름으로 바꾼다.
  const statusValues = statusWindow
    ? Object.fromEntries(
        Object.entries(currentStatusWindow(statusWindow, messages.filter((m) => m.role === "assistant").map(messageText))).map(
          ([id, value]) => [id, fillPlaceholders(value, names)],
        ),
      )
    : null;

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, status, error, shownSuggestions]);

  // 시작 설정을 바꾸면 대화를 처음으로 돌린다. 처음 그릴 때(모바일 시트를 열 때 등)는 이어서 보여 준다.
  useEffect(() => {
    if (shownScenarioRef.current === scenario?.id) return;
    shownScenarioRef.current = scenario?.id;
    void stop();
    setMessages([]);
    clearError();
  }, [scenario?.id, stop, setMessages, clearError]);

  // 상황묘사(**)를 넣은 뒤 커서를 별표 사이로 옮긴다.
  useLayoutEffect(() => {
    const el = inputRef.current;
    const caret = caretRef.current;
    if (!el || caret === null) return;
    caretRef.current = null;
    el.focus();
    el.setSelectionRange(caret, caret);
  }, [caretTick]);

  function reset() {
    void stop();
    setMessages([]);
    clearError();
    setSuggestions(null);
  }

  // 저장하지 않은 초안을 매 요청에 함께 보낸다 (편집기의 transport가 body로 옮긴다).
  const requestBody = () => ({ body: { draft, ...previewTarget(draft, scenarioIndex, settings) } });

  function send(text: string) {
    const value = text.trim().slice(0, INPUT_MAX);
    if (!value || !canSend) return;
    if (parseCommand(value, commands).multiple) return void toast.error("단축어는 한 메시지에 하나만 쓸 수 있어요");
    void sendMessage({ text: value }, requestBody());
    setInput("");
  }

  function handleKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (palette.onKeyDown(e)) return;
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      send(input);
    }
  }

  /** 커서 자리에 ** 를 넣고 커서를 가운데 둔다. 글자를 골라 두었으면 *골라 둔 글자* 로 감싼다 */
  function insertNarration() {
    const el = inputRef.current;
    const start = el?.selectionStart ?? input.length;
    const end = el?.selectionEnd ?? input.length;
    const selected = input.slice(start, end);
    const next = `${input.slice(0, start)}*${selected}*${input.slice(end)}`;
    if (next.length > INPUT_MAX) return void toast.info(`메시지는 ${INPUT_MAX.toLocaleString()}자까지 쓸 수 있어요`);
    caretRef.current = selected ? start + selected.length + 2 : start + 1;
    setInput(next);
    setCaretTick((t) => t + 1);
  }

  /** 추천답변: 지금 대화에 이어 사용자가 보낼 만한 답변 3개 (테스트 횟수는 줄지 않는다) */
  async function suggest() {
    if (!ready || busy || suggesting || limitReached) return;
    const at = messages.length;
    const sceneId = scenario?.id;
    setSuggesting(true);
    try {
      const res = await fetch("/api/characters/preview/suggestions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          ...requestBody().body,
          messages: messages.map(({ id, role, parts }) => ({ id, role, parts })),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { suggestions?: unknown; error?: unknown };
      if (!res.ok) throw new Error(typeof data.error === "string" ? data.error : "추천답변을 만들지 못했어요");
      const items = (Array.isArray(data.suggestions) ? data.suggestions : [])
        .filter((s): s is string => typeof s === "string" && Boolean(s.trim()))
        .map((s) => s.trim().slice(0, INPUT_MAX))
        .slice(0, 3);
      if (!items.length) throw new Error("추천답변을 만들지 못했어요. 다시 시도해 주세요");
      setSuggestions({ at, sceneId, items });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "추천답변을 만들지 못했어요");
    } finally {
      setSuggesting(false);
    }
  }

  function applySuggestion(text: string) {
    caretRef.current = text.length;
    setInput(text);
    setCaretTick((t) => t + 1);
  }

  const placeholder = !ready
    ? "필수 항목을 채우면 보낼 수 있어요"
    : limitReached
      ? "테스트 횟수를 모두 사용했어요. 초기화해 주세요"
      : "메시지 보내기 · / 단축어";

  return (
    <div data-track-mask className={cn("flex min-h-0 flex-col overflow-hidden rounded-2xl border border-border bg-card", className)}>
      <div className="flex items-start gap-2 border-b border-border px-3.5 py-3">
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <p className="flex items-center gap-1.5 text-base font-bold tracking-tight">
            <MessageCircle className="size-4 text-primary" />
            채팅 테스트
          </p>
          <p className="text-xs leading-relaxed text-balance text-muted-foreground">
            내가 제작한 AI 캐릭터와 먼저 이야기해보세요. (최대 {PREVIEW_CHAT_LIMIT}회 가능)
          </p>
        </div>
        <span
          className={cn(
            "shrink-0 rounded-full bg-secondary px-2.5 py-1 text-xs font-medium tabular-nums text-muted-foreground",
            limitReached && "bg-primary/15 text-primary",
          )}
          aria-label="사용한 테스트 횟수"
        >
          {userTurns} / {PREVIEW_CHAT_LIMIT}
        </span>
        {onClose && (
          <Button type="button" variant="ghost" size="icon-lg" onClick={onClose} aria-label="채팅 테스트 닫기" className="-my-1.5 -mr-2">
            <X />
          </Button>
        )}
      </div>

      <PreviewChecks key={scenario?.id} scenario={scenario} settings={settings} onChange={onSettingsChange}
        adult={draft.isAdult} locked={busy || messages.length > 0}
        answers={messages.flatMap(m => m.role === "assistant" && m.metadata?.endMs !== undefined
          ? [{ text: parseAssistantText(messageText(m), { statusWindow: Boolean(statusWindow), names }).body,
              short: m.metadata.short, firstMs: m.metadata.firstMs, endMs: m.metadata.endMs }]
          : [])} />

      <div ref={scrollRef} className="relative flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-3.5 py-4">
        <div className="flex flex-col gap-0.5 text-center text-xs leading-relaxed text-muted-foreground">
          <p>캐릭터가 답변하는 내용은 AI기술을 통해 생성되었습니다.</p>
          <p>일반 채팅을 기준으로 진행되며, 필수정보를 모두 채워야 대화를 시작할 수 있어요.</p>
        </div>

        <span
          className={cn(
            "self-center rounded-full px-3 py-1 text-xs font-medium",
            dateLabel ? "bg-foreground text-background" : "bg-secondary text-muted-foreground",
          )}
        >
          {dateLabel || "첫 대화 날짜"}
        </span>

        <div className="rounded-xl bg-muted/70 px-3.5 py-3 text-sm leading-relaxed">
          {situation ? (
            <SituationBody
              speakers={speakers}
              resolveSpeaker={resolveOpening}
              character={{ name: names.char, imageUrl: mainImage, imageFace: mainFace }}
              text={fillOpening(situation, names)}
              images={bodyImages}
              className="gap-2 text-sm leading-relaxed"
              textClassName="text-sm leading-relaxed"
            />
          ) : (
            <p className="text-muted-foreground">첫 상황</p>
          )}
        </div>

        <div className="flex gap-2">
          {firstSegments ? (
            <div className="min-w-0 flex-1">
              <ReplySegments
                source="opening"
                segments={firstSegments}
                character={{ name: firstSpeaker?.name.trim() || names.char, imageUrl: firstSpeaker ? firstSpeakerImage : mainImage, imageFace: firstSpeaker ? firstSpeakerFace?.imageFace : mainFace }}
                resolveSpeaker={openingResolve}
                {...PREVIEW_REPLY_STYLE}
              />
            </div>
          ) : (
            <>
              <Avatar url={firstSpeaker ? firstSpeakerImage : mainImage} face={firstSpeaker ? firstSpeakerFace?.imageFace : mainFace} name={firstSpeaker?.name.trim() || names.char} />
              <div className="flex min-w-0 flex-col gap-1">
                <span className={cn("text-xs font-medium", firstSpeaker || draft.name.trim() ? "text-foreground/80" : "text-muted-foreground")}>
                  {firstSpeaker?.name.trim() || draft.name.trim() || "캐릭터 이름"}
                </span>
                <div className="rounded-2xl rounded-tl-sm bg-secondary px-3 py-2">
                  {firstMessage ? (
                    <Body text={speakers ? stripSpeakerMarkers(fillOpening(firstMessage, names), speakers) : fillOpening(firstMessage, names)} images={bodyImages} />
                  ) : (
                    <p className="text-sm text-muted-foreground">첫 대사</p>
                  )}
                </div>
              </div>
            </>
          )}
        </div>

        {messages.length === 0 && ready && scenario?.replySuggestions.some(s => s.trim()) && (
          <div className="grid gap-1.5">
            <p className="text-xs text-muted-foreground">독자의 첫 선택을 입력칸에 넣어 시험해 보세요.</p>
            {scenario.replySuggestions.map((s, i) => s.trim() && (
              <button key={i} type="button" disabled={busy || !!input.trim()} aria-label={`첫 선택 ${i + 1} 입력`}
                onClick={() => applySuggestion(fillOpening(s, names))}
                className="min-h-11 rounded-xl border px-3 py-2 text-left text-sm break-words hover:border-primary disabled:opacity-50">
                {fillOpening(s, names)}
              </button>
            ))}
          </div>
        )}
        {messages.map((m) => {
          const text = messageText(m);
          if (m.role === "user") {
            const { command, rest } = parseCommand(text, commands);
            const body = command ? rest : text;
            return (
              <div key={m.id} className="ml-auto flex max-w-[85%] flex-col gap-1.5 rounded-2xl rounded-tr-sm bg-primary/90 px-3 py-2">
                {command && <CommandChip label={command.label} />}
                {body && <p className="whitespace-pre-wrap text-sm leading-relaxed text-primary-foreground">{body}</p>}
              </div>
            );
          }
          const { meta, body } = parseAssistantText(text, { statusWindow: Boolean(statusWindow), names });
          const format = m.metadata?.format;
          if (format && format !== "chat") {
            return <CommandDocument key={m.id} layout={{ format, template: m.metadata?.template }} text={body} images={bodyImages} className="text-sm" />;
          }
          // 실제 채팅과 같은 얼굴 규칙(emotionFace)과 같은 지문·대사 나누기(segmentReply)
          const image = emotionFace(ownFaces, meta.emotion);
          const segments = body
            ? segmentReply(body, { source: "assistant", images: bodyImages, streaming: status === "streaming" && m.id === messages.at(-1)?.id, speakers })
            : null;
          const faceCaption = image?.emotion.trim() || names.char;
          return (
            <div key={m.id} className="flex gap-2">
              {!segments && <Face url={image?.url} face={image?.face} name={names.char} caption={faceCaption} className="size-9" />}
              <div className={cn("flex min-w-0 flex-col gap-1", segments && "flex-1")}>
                {!segments && <span className="text-xs font-medium text-foreground/80">{names.char}</span>}
                <MetaChips date={meta.date} location={meta.location} emotion={meta.emotion} />
                {segments ? (
                  <ReplySegments
                    segments={segments}
                    character={{ name: names.char, imageUrl: image?.url, imageFace: image?.face, imageCaption: faceCaption }}
                    resolveSpeaker={resolveSpeaker}
                    {...PREVIEW_REPLY_STYLE}
                  />
                ) : (
                  <div className="rounded-2xl rounded-tl-sm bg-secondary px-3 py-2">
                    {body ? (
                      <Body text={speakers ? stripSpeakerMarkers(body, speakers) : body} images={bodyImages} />
                    ) : (
                      <Loader2 className="size-4 animate-spin text-muted-foreground" />
                    )}
                  </div>
                )}
                {m.metadata?.lorebook && (
                  <details className="text-xs text-muted-foreground">
                    <summary className="min-h-11 cursor-pointer py-3">적용된 로어북 {m.metadata.lorebook.filter(entry => entry.applied).length}개</summary>
                    {m.metadata.lorebook.length === 0 ? <p>최근 메시지에 일치한 키워드가 없어요.</p> : (
                      <ul className="grid gap-1 py-1">
                        {m.metadata.lorebook.map((entry, i) => (
                          <li key={i}>{entry.applied ? "적용" : "개수 한도로 제외"} · {entry.title} · {entry.keyword} ({entry.direct ? "이번 입력" : "최근 대화"})</li>
                        ))}
                      </ul>
                    )}
                  </details>
                )}
                {m.metadata?.cast && <CastTraceNote trace={m.metadata.cast} scene={meta.cast} />}
              </div>
            </div>
          );
        })}

        {status === "submitted" && (
          <div className="flex gap-2">
            <Avatar url={mainImage} face={mainFace} name={names.char} />
            <div className="flex items-center rounded-2xl rounded-tl-sm bg-secondary px-3 py-2.5">
              <Loader2 className="size-4 animate-spin text-muted-foreground" />
            </div>
          </div>
        )}

        {/* 본 채팅처럼 마지막 답변 바로 아래에 보여 주고, 답변을 쓰는 동안에는 숨긴다 */}
        {statusWindow && statusValues && !busy && (
          <StatusWindowPanel
            statusWindow={statusWindow}
            values={statusValues}
            commands={commands}
            onCommand={(command) => setInput((prev) => inputWithCommand(prev, command, commands))}
          />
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

        {shownSuggestions && (
          <div className="ml-auto flex max-w-[90%] flex-col gap-1 rounded-2xl rounded-tr-sm border border-primary/40 bg-primary/5 p-1.5">
            <span className="px-2 pt-1 text-xs font-medium text-primary">추천답변</span>
            {shownSuggestions.map((s, i) => (
              <button
                key={i}
                type="button"
                onClick={() => applySuggestion(s)}
                className="flex min-h-11 items-center gap-2 rounded-xl px-2 py-1.5 text-left text-xs leading-relaxed text-foreground/90 transition-colors hover:bg-primary/10"
                aria-label={`추천답변 ${i + 1} 입력칸에 넣기`}
              >
                <Pencil className="size-3.5 shrink-0 text-primary" />
                <span className="min-w-0 whitespace-pre-wrap">{s}</span>
              </button>
            ))}
          </div>
        )}

        {limitReached && !busy && (
          <p className="text-center text-xs text-muted-foreground">
            테스트는 {PREVIEW_CHAT_LIMIT}번까지 할 수 있어요. 초기화하면 처음부터 다시 해 볼 수 있어요.
          </p>
        )}
      </div>

      {missing.length > 0 && (
        <section aria-label="채워야 할 필수 항목" className="shrink-0 border-t border-border px-3.5 pt-2.5">
          <h3 className="text-xs font-semibold text-muted-foreground">채워야 할 필수 항목</h3>
          <div className="-mx-1 flex max-h-28 flex-wrap gap-x-1 overflow-y-auto">
            {missing.map(({ label, problem }) => (
              <button key={label} type="button" onClick={() => onOpenField(problem)} className={CHIP_BOX}>
                <ChipPill className="h-8 px-3 text-[13px] text-foreground">{label}</ChipPill>
              </button>
            ))}
          </div>
        </section>
      )}

      <form
        className="relative flex flex-col gap-1.5 border-t border-border p-2.5"
        onSubmit={(e) => {
          e.preventDefault();
          send(input);
        }}
      >
        {palette.list}
        <CommandNotice command={palette.current} />
        <textarea
          ref={inputRef}
          value={input}
          onChange={(e) => {
            setInput(e.target.value);
            palette.onInputChange();
          }}
          onBlur={palette.onBlur}
          onKeyDown={handleKeyDown}
          maxLength={INPUT_MAX}
          disabled={!ready || limitReached}
          placeholder={placeholder}
          rows={1}
          className="field-sizing-content max-h-32 min-h-11 w-full resize-none rounded-lg bg-transparent px-2 py-3 text-sm outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed"
          aria-label="테스트 메시지"
        />
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={reset}
            disabled={messages.length === 0 && !error && !suggestions}
            aria-label="대화 초기화"
          >
            <RotateCcw />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onMouseDown={(e) => e.preventDefault()}
            onClick={insertNarration}
            disabled={!ready || limitReached}
            className="text-xs"
          >
            <Asterisk /> 상황묘사
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => void suggest()}
            disabled={!ready || limitReached || busy || suggesting}
            className="text-xs"
          >
            {suggesting ? <Loader2 className="animate-spin" /> : <PenLine />} 추천답변
          </Button>
          <div className="ml-auto">
            {busy ? (
              <Button type="button" size="icon-sm" variant="secondary" onClick={() => void stop()} aria-label="응답 중지" className="rounded-full">
                <span className="size-2.5 rounded-sm bg-foreground" />
              </Button>
            ) : (
              <Button
                type="submit"
                // 넓은 화면에서는 편집기의 하단 주 버튼과 나란히 보여 로즈로 채우지 않는다.
                variant={onClose ? "default" : "secondary"}
                size="icon-sm"
                disabled={!canSend || !input.trim()}
                aria-label="보내기"
                className="rounded-full"
              >
                <ArrowUp />
              </Button>
            )}
          </div>
        </div>
      </form>
    </div>
  );
}
