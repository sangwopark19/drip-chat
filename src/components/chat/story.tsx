"use client";

import { Fragment, useEffect, useId, useLayoutEffect, useRef, useState, type ComponentType, type KeyboardEvent, type ReactNode, type Ref } from "react";
import { ArrowUp, Send } from "lucide-react";
import { FaceImg } from "@/components/common/face-img";
import type { ChatSegment } from "@/lib/chat-segments";
import { firstParagraph, storyPieces } from "@/lib/chat-story";
import { statusLineParts } from "@/lib/chat-status-line";
import type { FaceFrame } from "@/lib/face-frame";
import { cn } from "@/lib/utils";
import { Blocks, Inlines, MessageBody } from "./message-body";
import { StatusStrip, type ReplyFaceProps, type ResolveSpeaker, type SpeakerInfo } from "./reply-content";
import { AnswerTyping } from "./room-layout";

/*
 * 대화 화면 부품. 작품 상세의 첫 장면, 체험방, 광고 착지, 회원 대화방이 함께 쓴다.
 * 줄글과 말풍선을 가르는 규칙은 lib/chat-story.ts에 있다. 여기는 그 조각을 그리기만 한다.
 *
 *   StoryScene     접었다 펼치는 상황 지문
 *   StoryReply     인물의 답변·첫 대사 (이름표 + 말풍선, 긴 서술은 줄글)
 *   StoryMine      내가 보낸 말
 *   StoryWaiting   답변을 기다리는 동안의 이름표와 입력 중 표시
 *   StoryReplies   추천 답장 목록
 *   StoryComposer  입력창과 전송 버튼
 */

/** 이야기 글(지문·대사)의 글꼴과 크기 */
export const STORY_TEXT = "font-serif text-story";
/** 인라인 지문 표시(기울임·흐림)를 끄고 놓인 자리의 색을 따른다 */
const PLAIN = "[&_span]:not-italic [&_span]:text-inherit [&_span]:font-[inherit]";
const BUBBLE = "w-fit max-w-full rounded-[4px_18px_18px_18px] border bg-card px-3.5 py-3";
/** 13px 글자 버튼. 보이는 줄 높이는 그대로 두고 누름 자리는 44px이다 */
export const STORY_LINK = "inline-flex min-h-11 min-w-11 items-center text-sub font-bold text-primary hover:underline underline-offset-4";

function PlainFace({ children }: ReplyFaceProps) {
  return children;
}

/** 말풍선 위의 얼굴과 이름. quiet는 이름만 흐리게 (이용자 역할로 AI가 쓴 대사) */
function SpeakerTag({ id, name, url, face, quiet }: { id?: string; name: string; url?: string; face?: FaceFrame; quiet?: boolean }) {
  return (
    <span className="inline-flex min-h-7 max-w-full items-center gap-2">
      {!quiet && <FaceImg src={url} face={face} name={name} className="size-7 text-xs" />}
      <span id={id} className={cn("min-w-0 truncate text-sub font-bold", quiet ? "text-muted-foreground" : "text-primary")}>{name}</span>
    </span>
  );
}

type Teller = {
  segments: readonly ChatSegment[];
  /** 화자를 밝히지 않은 대사를 맡는 인물과 얼굴 */
  character: SpeakerInfo & { imageCaption?: string };
  resolveSpeaker?: ResolveSpeaker;
  source?: "assistant" | "situation" | "opening";
  /** 아직 받는 중인 답변. 자리가 정해지지 않은 끝 조각은 빼서, 보인 글이 답변이 끝날 때까지 움직이지 않는다 */
  streaming?: boolean;
};

const speakerOf = (resolve: ResolveSpeaker | undefined, speaker?: string) => (speaker && resolve?.(speaker)) || null;
// AI 답변은 대사마다 밝힌 화자만 믿는다. 밝히지 않은 대사를 주인공의 말로 단정하지 않는다.
const unknownSpeaker = (source: Teller["source"], speaker?: string) => !speaker && source !== "opening";

/** 화면에 그릴 조각. 받는 중이라 아직 보일 글이 없으면 빈 배열이다 */
export function replyPieces({ segments, character, resolveSpeaker, source = "assistant", streaming }: Teller) {
  return storyPieces(segments, speaker => {
    const other = speakerOf(resolveSpeaker, speaker);
    return other?.player ? "player" : unknownSpeaker(source, speaker) ? "unknown" : "speaker:" + (other?.name ?? character.name);
  }, streaming);
}

/**
 * 인물의 답변 하나 또는 첫 대사. segments는 lib/chat-segments.ts의 segmentReply가 만든다.
 * brief는 첫 말풍선 하나만 그린다. "tight"는 그 안의 몸짓도 두 줄로 줄인다(높이가 모자란 체험방 첫 화면). faceComponent를 넘기면 이름표를 눌러 얼굴을 크게 볼 수 있다.
 */
export function StoryReply({ segments, character, resolveSpeaker, source = "assistant", streaming, brief, faceComponent: Face = PlainFace, slot, className }: Teller & {
  brief?: boolean | "tight";
  faceComponent?: ComponentType<ReplyFaceProps>;
  /** 본문 사이 장면 이미지 자리 */
  slot?: ReactNode;
  className?: string;
}) {
  const id = useId();
  const all = replyPieces({ segments, character, resolveSpeaker, source, streaming });
  const pieces = brief ? [all.find(p => p.type === "bubble") ?? all[0]].filter(Boolean) : all;
  return (
    <div className={cn("flex min-w-0 flex-col gap-3.5 break-words", STORY_TEXT, className)}>
      {pieces.map((piece, i) => {
        switch (piece.type) {
          case "prose":
            return <p key={i} data-prose="narration" className={cn("whitespace-pre-wrap text-muted-foreground", PLAIN)}><Inlines nodes={piece.children} /></p>;
          case "status":
            return <StatusStrip key={i} lines={piece.lines} className="font-sans" />;
          case "image":
            return <div key={i}><Inlines nodes={[piece.image]} /></div>;
          case "slot":
            return <Fragment key={i}>{slot}</Fragment>;
          case "block": {
            const heading = piece.block.type === "code" ? piece.block.text.split("\n")[0] : "";
            if (source === "opening" && statusLineParts(heading)) {
              return (
                <details key={i} className="font-sans">
                  <summary className="min-h-11 cursor-pointer py-3 text-sub text-muted-foreground hover:text-foreground">상태창　{heading}</summary>
                  <Blocks blocks={[piece.block]} />
                </details>
              );
            }
            return <div key={i} className="flex flex-col gap-3 text-foreground/90"><Blocks blocks={[piece.block]} /></div>;
          }
          case "bubble": {
            const other = speakerOf(resolveSpeaker, piece.speaker);
            const anonymous = unknownSpeaker(source, piece.speaker);
            const name = anonymous ? "화자 미상" : other?.player && source === "assistant" ? "이용자 역 · AI 작성" : other?.name ?? character.name;
            const url = other ? other.imageUrl : character.imageUrl;
            const face = other ? other.imageFace : character.imageFace;
            const quiet = Boolean(other?.player);
            return (
              <div key={i} role="group" aria-labelledby={`${id}-${i}`} className="flex min-w-0 flex-col items-start gap-1.5">
                {anonymous ? <span id={`${id}-${i}`} className="sr-only">{name}</span>
                  : quiet ? <SpeakerTag id={`${id}-${i}`} name={name} quiet />
                    : <Face url={url} face={face} name={name} caption={other ? name : character.imageCaption}>
                        <SpeakerTag id={`${id}-${i}`} name={name} url={url} face={face} />
                      </Face>}
                <div className={cn(BUBBLE, "flex flex-col gap-1.5")}>
                  {piece.parts.map((part, j) => (
                    <p key={j} data-prose={part.type === "line" ? "speech" : "narration"} data-clamp={brief === "tight" && part.type === "beat" ? "" : undefined}
                      className={cn("whitespace-pre-wrap", PLAIN, part.type === "line" ? "font-semibold" : "text-muted-foreground",
                        // 몸짓이 길어도 대사가 바로 보이게 두 줄로 줄인다. 전체는 '장면 읽기'에서 읽는다 (잘렸는지는 StoryOpening이 data-clamp로 잰다).
                        brief === "tight" && part.type === "beat" && "max-lg:line-clamp-2 max-lg:[@container(height<220px)]:line-clamp-1")}>
                      <Inlines nodes={part.children} />
                    </p>
                  ))}
                </div>
              </div>
            );
          }
        }
      })}
    </div>
  );
}

const CLAMP = { 4: "line-clamp-4", 6: "line-clamp-6" } as const;

/** 상황 지문. 접으면 첫 문단만 정한 줄 수까지 보이고, 펼치면 전체를 읽는다. onToggle을 주면 여닫는 상태를 바깥에서 갖는다 */
export function StoryScene({ segments, character, resolveSpeaker, lines = 4, label = "더 읽기", more: outside, open: given, onToggle, full, className }: {
  segments: readonly ChatSegment[];
  character: SpeakerInfo;
  resolveSpeaker?: ResolveSpeaker;
  lines?: keyof typeof CLAMP;
  label?: string;
  /** 지문 말고도 함께 펼칠 것이 있는지 */
  more?: boolean;
  open?: boolean;
  onToggle?: () => void;
  /** 펼쳤을 때 말풍선으로 나눈 지문 대신 보일 글 (소설 모드) */
  full?: ReactNode;
  className?: string;
}) {
  const id = useId();
  const [own, setOwn] = useState(false);
  const open = given ?? own;
  const { text, more } = firstParagraph(segments);
  // 화면 폭에 따라 줄 수가 달라 실제로 잘렸는지 잰다. 재기 전에는 글자 수로 어림한다.
  const [clipped, setClipped] = useState(text.length > lines * 28);
  const ref = useRef<HTMLParagraphElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setClipped(el.scrollHeight - el.clientHeight > 4);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [text, open]);
  if (!segments.length) return null;
  return (
    <div className="min-w-0">
      <div id={id}>
        {open || !text ? full ?? <StoryReply source="situation" segments={segments} character={character} resolveSpeaker={resolveSpeaker} className={className} />
          : <p ref={ref} className={cn(STORY_TEXT, "whitespace-pre-line break-words text-muted-foreground", CLAMP[lines], className)}>{text}</p>}
      </div>
      {!!text && (open || more || clipped || outside) && (
        <button type="button" aria-expanded={open} aria-controls={id} onClick={onToggle ?? (() => setOwn(!open))} className={STORY_LINK}>{open ? "접기" : label}</button>
      )}
    </div>
  );
}

/** 내가 보낸 말. plain이 아니면 *지문*을 옅게 구분한다. children은 말 위에 붙는 표시(단축어 등)이다 */
export function StoryMine({ text, plain, children, className }: { text: string; plain?: boolean; children?: ReactNode; className?: string }) {
  return (
    <div className={cn("ml-auto w-fit max-w-[86%] rounded-[18px_18px_4px_18px] bg-bubble px-3.5 py-2.5 text-body leading-relaxed break-words whitespace-pre-wrap text-bubble-foreground",
      children && "flex flex-col gap-1.5", className)}>
      {children}
      {plain ? text : text && <MessageBody text={text} className={cn("gap-2 text-inherit [&_.italic]:opacity-85", PLAIN)} />}
    </div>
  );
}

/** 기다리는 동안의 진행. chars는 서버가 지금까지 쓴 글자 수다. 쓴 글은 받지 않는다. */
export type WaitStep = { stage: "write" | "rewrite" | "check" | "wait"; chars: number };
/** 자리 표시로 그릴 칸 수의 상한. 상태창처럼 화면에 나오지 않는 글이 길어도 답변보다 크게 자라지 않게 한다. */
const WAIT_CELLS = 200;
/** 한글 한 칸에 드는 글자 수. 띄어쓰기와 문장 부호는 한 칸보다 좁다. */
const CHARS_PER_CELL = 1.25;
/** 진행이 이만큼 멈추면 늦어진다고 알린다. */
const WAIT_LATE = 8000;

/**
 * 답변을 기다리는 동안의 이름표와 입력 중 표시. step을 주면 서버가 알려 준 글자 수만큼 글 모양의 자리 표시가 자란다.
 * 자리 표시는 답변과 같은 글꼴로 줄을 바꿔서, 답변이 오면 거의 같은 높이로 바뀐다. busy는 화면을 못 보는 사람에게 읽어 줄 말이다.
 */
export function StoryWaiting({ character, busy, step }: { character: SpeakerInfo; busy: string; step?: WaitStep | null }) {
  // 마지막 진행에서 WAIT_LATE가 지나면 늦어진다고 알린다. 진행이 이어지는 동안에는 알리지 않는다.
  const mark = step ? step.stage + step.chars : "";
  const [lateAt, setLateAt] = useState<string | null>(null);
  useEffect(() => {
    const timer = setTimeout(() => setLateAt(mark), WAIT_LATE);
    return () => clearTimeout(timer);
  }, [mark]);
  const late = lateAt === mark || step?.stage === "wait";
  const cells = Math.min(Math.round((step?.chars ?? 0) / CHARS_PER_CELL), WAIT_CELLS);
  return (
    <div className="flex flex-col items-start gap-1.5">
      <SpeakerTag name={character.name} url={character.imageUrl} face={character.imageFace} />
      <div className={cn(BUBBLE, "flex flex-col items-start gap-1 py-3.5")}>
        {cells > 0 && (
          // 글자색을 없앤 한글을 채워 답변과 같은 폭에서 줄이 바뀌게 한다. 읽어 주거나 번역하지 않는다.
          <p aria-hidden translate="no" data-wait-cells={cells} className={cn(STORY_TEXT, "max-w-full break-all select-none")}>
            <span className="rounded-[3px] bg-muted-foreground/15 text-transparent [box-decoration-break:clone] [-webkit-box-decoration-break:clone]">
              {"가".repeat(cells)}
            </span>
          </p>
        )}
        <AnswerTyping />
      </div>
      <p role="status" className={cn("text-sub text-muted-foreground", !late && step?.stage !== "rewrite" && "sr-only")}>
        {late ? "답장이 조금 늦어지고 있어요. 다시 보내지 않아도 돼요." : step?.stage === "rewrite" ? "다시 쓰고 있어요" : busy}
      </p>
    </div>
  );
}

/** 추천 답장 하나. index는 시작 설정의 추천 답장(replySuggestions) 원래 번호다 */
export type StoryChoice = { index: number; text: string };

/**
 * 추천 답장 목록. onPick을 주면 누르는 즉시 부르고, submit이면 감싼 폼을 제출한다(누른 번호는 submitter의 data-reply로 읽는다).
 * short는 광고 첫 화면의 짧은 답장 두 개를 나란히 둔다. 답장 글이 방문 분석에 남지 않게 aria-label은 고정 문구다.
 */
export function StoryReplies({ items, disabled, onPick, submit, short, ref, className }: {
  items: readonly StoryChoice[];
  disabled?: boolean;
  onPick?: (choice: StoryChoice) => void;
  submit?: boolean;
  short?: boolean;
  ref?: Ref<HTMLUListElement>;
  className?: string;
}) {
  const id = useId();
  return (
    <ul ref={ref} aria-label="추천 답장" className={cn(short ? "grid grid-cols-2 gap-2" : "flex flex-col gap-1.5", className)}>
      {items.map((item, i) => (
        <li key={item.index} className="flex min-w-0">
          <button type={submit ? "submit" : "button"} data-reply={item.index} disabled={disabled} onClick={onPick && (() => onPick(item))}
            aria-label={`추천 답장 ${i + 1}`} aria-labelledby={`${id}-${i}`}
            className={cn("w-full rounded-[14px] border transition-colors disabled:opacity-60",
              short ? "flex min-h-12 items-center justify-center gap-1.5 px-2 py-2 text-body font-semibold break-keep" : "min-h-11 px-3.5 py-2 text-left text-sm leading-normal",
              short && i === 0 ? "border-transparent bg-primary text-primary-foreground hover:bg-primary/90" : "bg-card hover:border-primary/60 hover:bg-muted")}>
            <span id={`${id}-${i}`} className="min-w-0 break-words">
              {short ? item.text : <MessageBody text={item.text} className="gap-1 text-foreground [&_span]:font-normal [&_span]:not-italic" />}
            </span>
            {short && <Send aria-hidden className="size-3.5 shrink-0" />}
          </button>
        </li>
      ))}
    </ul>
  );
}

/**
 * 입력창 한 줄. 입력한 만큼 네 줄까지 늘어난다. Enter로 보내고 Shift+Enter로 줄을 바꾼다. 한글 조합 중에는 보내지 않는다.
 * tools는 입력창 왼쪽 버튼, action은 전송 버튼 자리에 대신 놓을 버튼(생성 중지)이다. onKey가 true를 돌려주면 그 키는 이미 처리한 것이다.
 */
export function StoryComposer({ value, onChange, onSend, sending, disabled, placeholder = "답장 쓰기", maxLength, inputRef, tools, action, onKey, onBlur, label = "메시지", sendLabel = "전송", className }: {
  value: string;
  onChange: (value: string) => void;
  onSend: () => void;
  sending?: boolean;
  disabled?: boolean;
  placeholder?: string;
  maxLength?: number;
  inputRef?: Ref<HTMLTextAreaElement>;
  tools?: ReactNode;
  action?: ReactNode;
  onKey?: (event: KeyboardEvent<HTMLTextAreaElement>) => boolean;
  onBlur?: () => void;
  /** 방문 분석에 남는 고정 이름 */
  label?: string;
  sendLabel?: string;
  className?: string;
}) {
  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    const enter = e.key === "Enter" && !e.shiftKey;
    // 누르고 있는 Enter가 다음 답장까지 보내지 않게 한다.
    if (enter && e.repeat) return e.preventDefault();
    if (onKey?.(e) || !enter) return;
    e.preventDefault();
    if (!action) onSend();
  }
  return (
    <form className={cn("flex items-end gap-2", className)} onSubmit={e => { e.preventDefault(); if (!action) onSend(); }}>
      {tools}
      <textarea ref={inputRef} aria-label={label} rows={1} maxLength={maxLength} placeholder={placeholder} readOnly={sending} disabled={disabled}
        value={value} onChange={e => onChange(e.target.value)} onKeyDown={onKeyDown} onBlur={onBlur}
        className="scrollbar-none max-h-28 min-h-12 min-w-0 flex-1 resize-none rounded-3xl border border-input bg-card px-4 py-[0.6875rem] text-base leading-6 [field-sizing:content] placeholder:truncate placeholder:text-subtle disabled:cursor-not-allowed" />
      {action ?? (
        <button type="submit" aria-label={sendLabel} disabled={sending || disabled || !value.trim()} className={SEND_BUTTON}>
          <ArrowUp aria-hidden className="size-5" />
        </button>
      )}
    </form>
  );
}

const SEND_BUTTON = "grid size-12 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground hover:bg-primary/90 disabled:bg-muted disabled:text-subtle";
