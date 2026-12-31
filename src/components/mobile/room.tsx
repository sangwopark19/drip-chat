import { createContext, useEffect, memo, useContext, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { Ban, BookOpen, BrainCircuit, CalendarCheck, ChevronLeft, ChevronsDown, Flag, Images, Loader2, Menu, MessageCircle, RefreshCw, Slash, Sparkles, X } from "lucide-react";
import type { Attendance } from "@areun/mobile-contracts";
import { MARK_A_PATH, MARK_ARC_PATH, MARK_COLORS, MARK_VIEWBOX } from "@/components/brand/logo-paths";
import { Button } from "@/components/ui/button";
import { CommandNotice, useCommandPalette } from "@/components/chat/command-palette";
import type { PublicCommand } from "@/lib/chat-commands";
import type { RoomArt } from "@/lib/mobile/room-images";
import { RoomArtProvider, RoomImages } from "./room-art";
import { closeTopDialog, WorkDetail, type Work } from "./explore";
import type { TextSize } from "@/components/chat/settings-store";
import { ChatComposer } from "@/components/chat/composer";
import { AnswerTyping, BAR_BUTTON, ReadingColumn, RoomHeader, RoomTitle } from "@/components/chat/room-layout";
import { StatusWindowPanel } from "@/components/chat/status-window-panel";
import { replyPieces, STORY_LINK, STORY_TEXT, StoryMine, StoryReplies, StoryReply, StoryScene, StoryWaiting } from "@/components/chat/story";
import { segmentReply } from "@/lib/chat-segments";
import { chatPlainText } from "@/lib/chat-preview";
import { firstParagraph, storyPieces } from "@/lib/chat-story";
import { withJosa } from "@/lib/josa";
import type { ActiveStatusWindow, StatusWindowValues } from "@/lib/status-window";
import { cn } from "@/lib/utils";

type Message = { id: string; text: string; role: "assistant" | "user" };
type State = {
  data: RoomArt & {
    workId: string;
    versionId: string;
    commands?: PublicCommand[];
    title: string;
    messages: Message[];
    opening?: { title: string; situation: string; firstMessage: string; speaker?: string; playGuide?: string; replySuggestions?: string[] };
    statusWindow?: { display: ActiveStatusWindow; values: StatusWindowValues };
    activeGeneration?: string | null;
    base: number | null;
  };
  pending: string;
  /** 보냈지만 아직 서버가 저장하지 않은 내 글 */
  sent: { id: string; text: string } | null;
  /** 다시 생성하는 동안 새 답변으로 바꿔 보일 이전 답변 */
  replacing: string | null;
  receipt: string;
  sending: boolean;
  /** 출석과 무료 답변. 조회하지 못했으면 null이다. */
  perks: Attendance | null;
  /** 방금 보낸 대화가 출석이 되어 받은 크라운 */
  earned: number;
  /** 다음 답변을 무료 답변으로 보내는지 */
  free: boolean;
};

type Actions = {
  back: () => void;
  memory: () => void;
  block: (type: "character" | "user") => void;
  work: () => Promise<Work>;
  community: () => void;
  panel: (open: boolean) => void;
  media: (id: string) => void;
  report: (id: string) => void;
  confirm: (kind: "regenerate" | "continue", target?: string) => void;
  submit: (text: string) => Promise<boolean>;
  stop: () => void;
  textSize: (size: TextSize) => void;
  attendance: () => void;
  chooseFree: (value: boolean) => void;
};

// 앱 V1 계약의 글자 수는 웹보다 짧다.
const LIMIT = 2000;
const SIZES: TextSize[] = ["sm", "md", "lg"];
/** 이야기 글 크기. 웹의 STORY_SIZE(settings-store.ts)와 같은 값이다. 그 파일은 웹 설정 저장소까지 불러와 앱 묶음에 넣지 않는다. */
const STORY_SIZE: Record<TextSize, string> = { sm: "text-[0.9375rem] leading-[1.8]", md: "", lg: "text-[1.1875rem] leading-[1.8]" };
const TextScale = createContext("");
const AI_NOTICE = "캐릭터의 답변은 AI가 생성한 창작물이며 사실이 아닐 수 있어요.";

/** 화자를 밝히지 않은 첫 대사와 기다림에 붙는 주인공 */
function useMain(name: string) {
  const { avatar, face } = useContext(RoomImages);
  return { name, imageUrl: avatar, imageFace: face };
}

// 작품의 승인된 이름과 이미지 코드만 공용 렌더러에 전달한다. AI 답변에서 화자를 밝히지 않은 대사는 주인공의 말로 적지 않는다.
const Answer = memo(function Answer({ text, title }: { text: string; title: string }) {
  const size = useContext(TextScale);
  const { speakers, images, resolveSpeaker } = useContext(RoomImages);
  return <StoryReply segments={segmentReply(text, { source: "assistant", speakers, images }) ?? []} character={useMain(title)}
    resolveSpeaker={resolveSpeaker} className={size} />;
});

/** 받는 중인 답변. 자리가 정해진 글이 생기기 전까지는 기다리는 표시를 그대로 둔다. */
function Pending({ text, title }: { text: string; title: string }) {
  const size = useContext(TextScale);
  const { speakers, images, resolveSpeaker } = useContext(RoomImages);
  const character = useMain(title);
  const reply = {
    segments: segmentReply(text, { source: "assistant", speakers, images, streaming: true, steady: true }) ?? [],
    character, resolveSpeaker, streaming: true,
  };
  // 늦어진다는 안내가 나타날 자리를 미리 비워 대화 끝이 아랫단에 가리지 않게 한다.
  if (!replyPieces(reply).length) return <div className="min-h-27"><StoryWaiting character={character} busy={`${withJosa(title, "이")} 답장을 쓰고 있어요`} /></div>;
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <StoryReply {...reply} className={size} />
      {/* 답변 아래 버튼과 같은 높이의 줄을 남겨 답변이 끝날 때 글이 밀리지 않게 한다. */}
      <div className="flex min-h-11 items-center"><AnswerTyping /></div>
    </div>
  );
}

const Line = memo(function Line({ id, role, text, title, last, locked, receipt, actions }: Message & {
  title: string;
  last: boolean;
  locked: boolean;
  /** 이 답변에 쓴 크라운 */
  receipt: string;
  actions: Actions;
}) {
  const size = useContext(TextScale);
  if (role === "user") return <div data-message={id}><StoryMine text={text} className={size} /></div>;
  const button = "size-11 text-subtle";
  return (
    <div data-message={id} className="flex min-w-0 flex-col gap-2">
      <Answer text={text} title={title} />
      <div className={cn("-ml-3 flex flex-wrap items-center", !last && "-my-2.5")}>
        <Button variant="ghost" size="icon" className={button} aria-label="답변 신고" onClick={() => actions.report(id)}><Flag /></Button>
        <Button variant="ghost" size="icon" className={button} aria-label="장면과 음성" onClick={() => actions.media(id)}><Images /></Button>
        {last && <>
          <Button variant="ghost" size="icon" className={button} aria-label="이어 쓰기" disabled={locked} onClick={() => actions.confirm("continue")}>
            <ChevronsDown />
          </Button>
          <Button variant="ghost" size="icon" className={button} aria-label="다시 생성" disabled={locked} onClick={() => actions.confirm("regenerate", id)}>
            <RefreshCw />
          </Button>
        </>}
        {receipt && <span className="ml-auto pl-3 text-label text-subtle tabular-nums">{receipt}</span>}
      </div>
    </div>
  );
});

/** 출석 안내와 답변 고르기. 남은 횟수와 값은 서버 설정을 따르고, 조회하지 못했으면 기본 답변만 쓴다. */
function Perks({ base, perks, earned, free: chosen, onChoose }: Pick<State, "perks" | "earned" | "free"> & {
  base: number | null;
  onChoose: (value: boolean) => void;
}) {
  const free = base ? perks?.free : null;
  const offer = free && (chosen || (free.ready && free.left > 0));
  const rows = [
    earned > 0 && <p key="earned" className="font-semibold text-primary">{`오늘 출석했어요. 보상 ${earned.toLocaleString()}크라운을 받았어요.`}</p>,
    perks?.state === "ready" && <p key="ready">{`오늘 첫 대화를 보내면 출석 보상 ${perks.reward.toLocaleString()}크라운을 먼저 드려요.`}</p>,
    offer && free.own && <p key="own">{`${free.name} 무료 답변 · 오늘 ${free.left}회 남음`}</p>,
    !offer && free?.own && perks?.state === "done" && (
      <p key="spent">{`오늘 무료 답변을 모두 썼어요. 이제 답변 1회에 ${base?.toLocaleString()}크라운이에요.`}</p>
    ),
    offer && !free.own && (
      <div key="choose" role="group" aria-label="답변 고르기" className="scrollbar-none -mx-[var(--catalog-gutter)] flex gap-1.5 overflow-x-auto px-[var(--catalog-gutter)]">
        {[
          { value: false, label: `기본 · ${base?.toLocaleString()}크라운` },
          { value: true, label: `${free.name} 무료 · ${free.left}회 남음` },
        ].map(({ value, label }) => (
          <Button key={label} size="lg" variant="outline" aria-pressed={chosen === value}
            className={cn("px-4", chosen === value ? "border-foreground bg-foreground text-background" : "text-muted-foreground")} onClick={() => onChoose(value)}>
            {label}
          </Button>
        ))}
      </div>
    ),
  ].filter(Boolean);
  return <div aria-live="polite" className={rows.length ? "space-y-1.5 pb-2 text-sub text-muted-foreground" : undefined}>{rows}</div>;
}

/** 값 줄의 글자 버튼. 보이는 줄은 32px이고 누름 자리는 위아래로 넓혀 44px이다 (웹 chat-input.tsx의 LINE_BUTTON) */
const LINE_BUTTON = "relative inline-flex min-h-8 shrink-0 items-center gap-1 rounded-md text-label text-muted-foreground after:absolute after:-inset-x-1.5 after:-inset-y-1.5";

function Composer({ data, actions, sending, receipt, perks, earned, free, first }: Omit<State, "pending" | "sent" | "replacing"> & {
  actions: Actions;
  /** 새 방의 첫 화면. AI 안내를 입력칸 아래에 둔다 */
  first: boolean;
}) {
  const [input, setInput] = useState("");
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const footer = useRef<HTMLElement>(null);
  const busy = Boolean(data.activeGeneration);
  const disabled = busy || sending || data.base === null;
  const palette = useCommandPalette({ input, setInput, textareaRef, commands: data.commands ?? [], disabled });
  // 고른 답장은 입력칸에 넣어 고칠 수 있게 한다. 쓰는 글이 있으면 목록을 접는다.
  const replies = !disabled && !input.trim() && !palette.open && !data.messages.some(m => m.role === "user") ? data.opening?.replySuggestions ?? [] : [];
  const answer = data.messages.findLast(m => m.role === "assistant");
  const change = (value: string) => { setInput(value); palette.onInputChange(); };
  useEffect(() => {
    // '장면과 음성'에서 고른 추천 답변. 보내기 전에 고칠 수 있게 입력칸에만 넣는다.
    const fill = (event: Event) => { setInput((event as CustomEvent<string>).detail); textareaRef.current?.focus(); };
    // 답변을 받지 못한 글은 다시 보낼 수 있게 되돌린다. 그사이 새로 쓴 글은 지우지 않는다.
    const restore = (event: Event) => setInput(now => now || (event as CustomEvent<string>).detail);
    window.addEventListener("areun-suggest", fill);
    window.addEventListener("areun-draft", restore);
    return () => {
      window.removeEventListener("areun-suggest", fill);
      window.removeEventListener("areun-draft", restore);
    };
  }, []);
  useEffect(() => {
    // 출석 안내나 여러 줄 입력으로 입력칸이 커지거나 안드로이드 키보드로 화면이 줄어도, 대화 끝을 보고 있었으면 마지막 답변이 가려지지 않게 끝을 따라간다.
    const el = footer.current!;
    let height = el.offsetHeight, view = innerHeight;
    const follow = () => {
      const lost = el.offsetHeight - height + view - innerHeight;
      height = el.offsetHeight;
      view = innerHeight;
      const page = document.documentElement;
      if (lost > 0 && page.scrollHeight - innerHeight - scrollY < lost + 8) scrollTo(0, page.scrollHeight);
    };
    const observer = new ResizeObserver(follow);
    observer.observe(el);
    addEventListener("resize", follow);
    return () => {
      observer.disconnect();
      removeEventListener("resize", follow);
    };
  }, []);
  async function submit() {
    if (disabled || palette.multiple || input.length > LIMIT) return;
    // 보내는 즉시 말풍선으로 옮겨 보인다. 접수되지 않았으면 그사이 새로 쓴 글이 없을 때 되돌린다.
    setInput("");
    if (!await actions.submit(input)) setInput(now => now || input);
  }
  return (
    <footer ref={footer} className="sticky bottom-0 z-10 border-t bg-background">
      {/* 단축어 목록은 아랫단 위에 뜬다. 아랫단은 높이가 모자라면 안에서 스크롤되므로 그 밖에 두고, 키보드가 떠도 머리를 가리지 않게 목록 높이를 줄인다. */}
      <div className="relative mx-[var(--catalog-gutter)] [--room-height:calc(var(--view-height,100dvh)_-_5rem)]">{palette.list}</div>
      <div className="max-h-[calc(var(--room-height,100dvh)_-_5rem)] overflow-y-auto overscroll-contain">
        <ChatComposer input={input} setInput={change} limit={LIMIT} textareaRef={textareaRef}
          onKeyDown={palette.onKeyDown} onBlur={palette.onBlur} placeholder={`${data.title}에게 답장하기`} needsText
          before={<Perks base={data.base} perks={perks} earned={earned} free={free} onChoose={actions.chooseFree} />}
          details={<>
            {busy || data.base === null ? <p>{busy ? "AI가 답변을 쓰고 있어요." : "지금은 기존 대화만 읽을 수 있어요."}</p> : (
              <div className="flex min-w-0 items-center gap-3.5">
                {answer && <button type="button" disabled={disabled} className={LINE_BUTTON} onClick={() => actions.media(answer.id)}>
                  <Sparkles aria-hidden className="size-3.5 max-[379px]:hidden" />추천 답장
                </button>}
                <button type="button" disabled={disabled} className={LINE_BUTTON} onClick={() => actions.confirm("continue")}>
                  <ChevronsDown aria-hidden className="size-3.5 max-[379px]:hidden" />이어가기
                </button>
              </div>
            )}
            <p className="shrink-0 tabular-nums">AI 대화{data.base !== null && <> · <span>{free ? "무료 답변" : `1회 ${data.base.toLocaleString()}크라운`}</span></>}</p>
          </>}
          replies={<>
            {replies.length > 0 && <StoryReplies items={replies.map((text, index) => ({ index, text }))}
              onPick={({ text }) => { change(text); textareaRef.current?.focus(); }}
              className="mb-2 [@media(height<38rem)]:mb-1.5 [@media(height<38rem)]:gap-1 [@media(height<38rem)]:[&_button]:py-1.5" />}
            {palette.multiple ? <p role="alert" className="pb-1.5 text-sub text-destructive">단축어는 한 메시지에 하나만 쓸 수 있어요.</p>
              : <CommandNotice command={palette.current} />}
          </>}
          tools={<Button type="button" variant="ghost" size="icon" className="-ml-2 h-12 w-11 text-muted-foreground" aria-label="단축어 열기"
            disabled={disabled || !!palette.current} onClick={palette.openPalette}><Slash /></Button>}
          busy={busy} disabled={data.base === null} stopping={sending && busy}
          readOnly={sending} onSubmit={submit} onStop={actions.stop} touchNewline
          status={busy ? "AI가 답변을 쓰고 있어요." : receipt}>
          {first && <p className="pt-1.5 text-center text-label text-subtle">{AI_NOTICE}</p>}
        </ChatComposer>
      </div>
    </footer>
  );
}

function Title({ data, scene }: Pick<State, "data"> & { scene?: boolean }) {
  const { avatar, face } = useContext(RoomImages);
  return <RoomTitle name={data.title} avatar={avatar} face={face} subtitle={scene ? data.opening?.title : undefined} />;
}

/** 시작 설정의 상황 글과 첫 대사. 첫 대사는 시작 설정이 정한 인물이, 정하지 않았으면 주인공이 말한다. */
function useOpening({ title, opening }: State["data"]) {
  const { speakers, images, resolveOpening } = useContext(RoomImages);
  const main = useMain(title);
  const { situation, firstMessage, speaker } = opening ?? {};
  const scene = useMemo(() => situation ? segmentReply(situation, { source: "situation", speakers, images }) ?? [] : [], [situation, speakers, images]);
  const line = useMemo(() => firstMessage ? segmentReply(firstMessage, { source: "opening", speakers, images }) ?? [] : [], [firstMessage, speakers, images]);
  return {
    main, scene, line, resolveOpening,
    first: {
      source: "opening" as const, segments: line, character: speaker ? resolveOpening(speaker) ?? main : main,
      resolveSpeaker: speaker ? (name: string) => resolveOpening(name) ?? main : resolveOpening,
    },
  };
}

/**
 * 새 방의 첫 화면. 웹의 StoryOpening(story-layout.tsx)과 같은 모양이다: 그림이 남는 높이를 채우고 상황 두 줄과 첫 대사가 아랫단에 겹친다.
 * 높이가 모자라면 상황 글부터 접고, 다 싣지 못한 글은 '장면 읽기'로 펼친다.
 */
function Cover({ data, onRead }: Pick<State, "data"> & { onRead: () => void }) {
  const size = useContext(TextScale);
  const { avatar } = useContext(RoomImages);
  const { scene, line, first } = useOpening(data);
  const box = useRef<HTMLDivElement>(null);
  const [clipped, setClipped] = useState(false);
  const [clamped, setClamped] = useState(false);
  useLayoutEffect(() => {
    const el = box.current!;
    const measure = () => {
      setClipped(el.scrollHeight - el.clientHeight > 4);
      setClamped([...el.querySelectorAll("[data-clamp]")].some(p => p.scrollHeight - p.clientHeight > 4));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const { text } = firstParagraph(scene);
  const more = scene.length > 0 || !!data.opening?.playGuide || storyPieces(line).length > 1 || clipped || clamped;
  return (
    // 컨테이너 단위는 높이가 정해진 칸에서만 맞게 재진다. 늘어나는 칸 안을 절대 위치로 채워 그 높이를 쓴다.
    <div className={cn("relative isolate flex-1", data.statusWindow ? "min-h-[max(10rem,38dvh)]" : "min-h-40")}><div className="absolute inset-0 flex flex-col justify-end overflow-hidden [container-type:size]">
      <div aria-hidden className="absolute inset-0 bg-muted">
        {avatar
          // eslint-disable-next-line @next/next/no-img-element
          ? <img src={avatar} alt="" draggable={false} className="size-full object-cover object-[50%_8%]" />
          : avatar === "" && (
            <svg viewBox={MARK_VIEWBOX} className="absolute inset-x-0 top-[max(1.75rem,12cqh)] mx-auto w-16">
              <path d={MARK_A_PATH} fillRule="evenodd" fill={MARK_COLORS.a} /><path d={MARK_ARC_PATH} fill={MARK_COLORS.arc} />
            </svg>
          )}
      </div>
      <div className={cn("relative flex max-h-full min-h-0 flex-col gap-3.5 px-[calc(var(--catalog-gutter)+max(0px,(100%-var(--container-chat))/2))] pt-[max(7.375rem,36cqh)] pb-3.5",
        "bg-[linear-gradient(to_bottom,transparent,color-mix(in_srgb,var(--background)_96%,transparent)_max(6rem,30cqh),var(--background)_max(7.25rem,35cqh))]",
        "[@container(height<380px)]:gap-2 [@container(height<380px)]:pt-[max(4rem,30cqh)] [@container(height<380px)]:bg-[linear-gradient(to_bottom,transparent,color-mix(in_srgb,var(--background)_96%,transparent)_max(3rem,25cqh),var(--background)_max(3.875rem,29cqh))]")}>
        {text && <p className={cn(STORY_TEXT, "-mb-3.5 line-clamp-2 shrink-0 leading-[1.7] text-foreground/85 [@container(height<380px)]:hidden")}>{text}</p>}
        <div className="relative flex min-h-0 flex-col">
          {more && (
            <button type="button" onClick={onRead} className={cn(STORY_LINK, "shrink-0 self-start",
              // 상황 글을 접은 낮은 화면에서는 이름표 오른쪽에 남긴다.
              "[@container(height<380px)]:absolute [@container(height<380px)]:-top-2 [@container(height<380px)]:right-0 [@container(height<380px)]:z-10 [@container(height<380px)]:pl-3")}>
              장면 읽기
            </button>
          )}
          <div ref={box} className={cn("min-h-0 overflow-hidden", clipped && "[mask-image:linear-gradient(to_bottom,black_calc(100%-2rem),transparent)] [@container(height<220px)]:[mask-image:linear-gradient(to_bottom,black_calc(100%-0.75rem),transparent)]")}>
            <StoryReply {...first} brief="tight" className={size} />
          </div>
        </div>
      </div>
    </div></div>
  );
}

/** 대화 맨 위의 안내, 상황 글, 플레이 가이드와 첫 대사 */
function Opening({ data, reading, onToggle }: Pick<State, "data"> & { reading: boolean; onToggle: () => void }) {
  const size = useContext(TextScale);
  const { main, scene, line, resolveOpening, first } = useOpening(data);
  const { title, playGuide } = data.opening ?? {};
  return (
    <>
      <p className="text-label text-subtle">{AI_NOTICE}</p>
      {(scene.length > 0 || line.length > 0 || playGuide) && (
        <div className="flex flex-col gap-3.5">
          {title && <h2 className="text-center text-body font-bold">{title}</h2>}
          <StoryScene lines={6} label="장면 더 읽기" segments={scene} character={main} resolveSpeaker={resolveOpening} more={!!playGuide}
            open={reading} onToggle={onToggle} className={size} />
          {playGuide && (reading || !scene.length) && (
            <p className="rounded-card bg-muted p-3.5 text-sub leading-relaxed whitespace-pre-wrap text-muted-foreground">{playGuide}</p>
          )}
          {line.length > 0 && <StoryReply {...first} className={size} />}
        </div>
      )}
    </>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return <section><h2 className="mb-2.5 text-sub font-semibold text-muted-foreground">{title}</h2>{children}</section>;
}

function Room({ state, actions, textSize }: { state: State; actions: Actions; textSize: TextSize }) {
  const [size, changeSize] = useState(textSize);
  const [panel, show] = useState<"menu"|"work">();
  const [work, setWork] = useState<Work>();
  const [failed, fail] = useState(false);
  /** 상황 글을 펼쳤는지. 고르지 않았으면 읽을 것이 상황 글뿐인 새 방에서만 펼친다 */
  const [read, setReading] = useState<boolean>();
  const close = () => show(undefined);
  useEffect(()=>{
    actions.panel(!!panel);
    if(!panel) return;
    const listener=()=>close();
    window.addEventListener("areun-dismiss", listener);
    const before=document.body.style.overflow;
    document.body.style.overflow="hidden";
    return ()=>{window.removeEventListener("areun-dismiss",listener);document.body.style.overflow=before;};
  },[actions,panel]);
  function openWork(){
    show("work");fail(false);setWork(undefined);
    void actions.work().then(setWork).catch(()=>fail(true));
  }
  const { pending, sent, replacing, ...composer } = state;
  const { data, perks } = state;
  const attendance = !!perks && (perks.state !== "off" || !!perks.stamps);
  const status = data.statusWindow;
  const display = status?.display;
  const answering = state.sending || !!data.activeGeneration;
  const messages = answering && replacing ? data.messages.filter(m => m.id !== replacing) : data.messages;
  const unsaved = sent && !data.messages.some(m => m.id === sent.id) ? sent : null;
  const locked = state.sending || !!data.activeGeneration || data.base === null;
  const fresh = !data.messages.length && !unsaved && !answering;
  const reading = read ?? (fresh && !data.opening?.firstMessage);
  const first = fresh && !reading && data.base !== null && !!data.opening?.firstMessage;
  return (
    <TextScale value={STORY_SIZE[size]}>
    <div inert={!!panel} className="flex min-h-dvh flex-col bg-background text-foreground">
      <RoomArtProvider key={data.workId + data.versionId} data={data}>
        <RoomHeader>
          <button type="button" className={cn(BAR_BUTTON, "-mr-1")} onClick={actions.back} aria-label="채팅 목록"><ChevronLeft aria-hidden /></button>
          <button type="button" onClick={openWork} aria-label="캐릭터로 돌아가기" className="flex min-h-11 min-w-0 flex-1 items-center gap-2.5 text-left"><Title data={data} /></button>
          <button type="button" className={BAR_BUTTON} onClick={() => show("menu")} aria-label="대화방 메뉴"><Menu aria-hidden className="size-5" /></button>
        </RoomHeader>
        {/* 첫 화면은 키보드가 떠도 그림이 머리까지 이어지게 높이를 다 쓴다. */}
        <div role="region" aria-label="대화 본문" className={cn("relative flex-1", first && "flex flex-1! flex-col")}>
          <ReadingColumn className={first ? "max-w-none flex-1 gap-0 p-0" : undefined}>
            {first ? <Cover data={data} onRead={() => setReading(true)} /> : <>
              <Opening data={data} reading={reading} onToggle={() => setReading(!reading)} />
              {messages.map((m, index) => {
                const last = !answering && index === messages.length - 1;
                return <Line key={m.id} id={m.id} role={m.role} text={m.text} title={data.title}
                  last={last} receipt={last ? state.receipt : ""} locked={locked && index === messages.length - 1} actions={actions} />;
              })}
              {unsaved && <StoryMine text={unsaved.text} className={STORY_SIZE[size]} />}
              {!data.opening?.firstMessage && !data.messages.length && !answering && <p className="py-4 text-sm text-muted-foreground">첫 메시지로 대화를 시작해 보세요.</p>}
              {answering && (
                <div aria-live="polite" aria-relevant="additions text"><Pending text={pending} title={data.title} /></div>
              )}
              {!answering && state.receipt && messages.at(-1)?.role === "user" && <p className="text-label text-subtle">{state.receipt}</p>}
            </>}
            {status && display && (
              <div hidden={answering} className={first ? "mx-auto w-full max-w-chat px-[var(--catalog-gutter)] py-3" : undefined}>
                <StatusWindowPanel
                  statusWindow={{ title: display.title, fields: display.fields, gameLimits: display.gameLimits }}
                  values={status.values}
                />
              </div>
            )}
          </ReadingColumn>
        </div>
      </RoomArtProvider>
      <Composer {...composer} actions={actions} first={first} />
    </div>
    {panel === "work" && <div role="dialog" aria-modal="true" aria-label="작품 상세" className="fixed inset-0 z-30 overflow-y-auto overscroll-contain bg-background">
      {work ?
        <WorkDetail resume guest={false} work={work} close={close} start={async()=>{}} community={actions.community}/> :
        <div className="mx-auto max-w-md px-[18px] pb-10">
          <header className="mb-3 flex h-14 items-center justify-between">
            <h1 className="text-lg font-bold tracking-tight">작품 상세</h1>
            <Button variant="ghost" size="icon" className="-mr-3 size-11" aria-label="닫기" onClick={close}><X className="size-5"/></Button>
          </header>
          <p role="status" className="grid place-items-center py-24 text-muted-foreground">{failed ? "지금은 작품을 열 수 없어요." :
            <Loader2 aria-label="작품을 불러오고 있어요" className="size-6 text-primary motion-safe:animate-spin" />}</p>
        </div>}
    </div>}
    {panel === "menu" && <div className="fixed inset-0 z-30 flex flex-col items-center justify-end bg-black/45" onClick={e => { if (e.target === e.currentTarget) close(); }}>
      <div role="dialog" aria-modal="true" aria-label="대화방 메뉴"
        className="max-h-[88%] w-full max-w-lg overflow-y-auto overscroll-contain rounded-t-[20px] bg-popover px-[var(--catalog-gutter)] pb-[max(1.5rem,env(safe-area-inset-bottom))] text-popover-foreground">
        <div className="sticky top-0 z-10 flex h-14 items-center justify-between bg-popover">
          <h1 className="text-name">대화방 메뉴</h1>
          <button type="button" className={cn(BAR_BUTTON, "-mr-3")} aria-label="닫기" onClick={close}><X aria-hidden className="size-5" /></button>
        </div>
        <div className="mb-4 flex items-center gap-2.5">
          <RoomArtProvider key={data.workId + data.versionId} data={data}><Title data={data} scene /></RoomArtProvider>
        </div>
        <div className={cn("mb-6 grid gap-2", attendance ? "grid-cols-4" : "grid-cols-3")}>
          {([["메모리북", BrainCircuit, actions.memory], ["작품 상세", BookOpen, openWork], ["댓글", MessageCircle, actions.community],
            ...attendance ? [["출석", CalendarCheck, actions.attendance] as const] : []] as const).map(([label, Icon, press]) => (
            <button key={label} type="button" onClick={press} className="flex min-w-0 flex-col items-center justify-center gap-1.5 rounded-card bg-muted/50 px-1 py-3.5 text-center active:bg-muted">
              <Icon aria-hidden className="size-5 text-muted-foreground" />
              <span className="truncate text-xs font-medium">{label}</span>
            </button>
          ))}
        </div>
        <div className="space-y-6">
          <Group title="대화 글자 크기">
            <div role="group" aria-label="대화 글자 크기" className="flex gap-1 rounded-full bg-muted p-1">
              {SIZES.map((s,i)=><button key={s} type="button" aria-pressed={s===size} onClick={()=>{changeSize(s);actions.textSize(s);}}
                className={cn("h-11 flex-1 rounded-full text-sm", s===size ? "bg-card font-semibold shadow-sm" : "text-muted-foreground")}>{["작게","보통","크게"][i]}</button>)}
            </div>
            <p className={cn("mt-3 rounded-card border bg-card px-3.5 py-3 font-semibold", STORY_TEXT, STORY_SIZE[size])}>대화가 이 크기로 보여요.</p>
          </Group>
          <Group title="관리">
            <div className="divide-y overflow-hidden rounded-card border bg-card">
              {([["작품 차단", "character"], ["제작자 차단", "user"]] as const).map(([label, type]) => (
                <button key={type} type="button" onClick={() => actions.block(type)} className="flex h-12 w-full items-center gap-3 px-4 text-left text-body text-destructive active:bg-muted">
                  <Ban aria-hidden className="size-4" />{label}
                </button>
              ))}
            </div>
          </Group>
        </div>
      </div>
    </div>}
    </TextScale>
  );
}

/** 신고 확인 창처럼 꾸미지 않는 곳에 쓸 본문. 화자 표시와 서식 기호만 걷어낸다. */
export function plain(text: string, characterName: string, role?: string) {
  return chatPlainText(text, { characterName, userMessage: role === "user" }) || text;
}

/** 명령·세션·과금은 기존 앱 브리지가 담당한다. 읽던 위치는 React가 DOM을 반영한 뒤에만 계산한다. */
export function mount(container: HTMLElement, actions: Actions, size?: string) {
  const root = createRoot(container);
  const textSize = SIZES.find(value => value === size) ?? "md";
  const lines = () => Array.from(container.querySelectorAll<HTMLElement>("[data-message]"));
  const top = () => container.querySelector("header")?.getBoundingClientRect().bottom ?? 0;
  return {
    render(state: State) {
      flushSync(() => root.render(<Room state={state} actions={actions} textSize={textSize} />));
    },
    restore(saved: { messageId: string; offset: number }) {
      const line = lines().find(row => row.dataset.message === saved.messageId);
      if (!line) return false;
      scrollBy(0, line.getBoundingClientRect().top - top() - saved.offset);
      return true;
    },
    position(seq: number) {
      const rows = lines();
      const header = top();
      const last = rows.at(-1);
      if (!last) return;
      const anchor = rows.find(row => row.getBoundingClientRect().bottom > header) ?? last;
      const footer = container.querySelector("footer")?.getBoundingClientRect().top ?? innerHeight;
      return {
        messageId: anchor.dataset.message,
        offset: Math.round(anchor.getBoundingClientRect().top - header),
        seq,
        readSeq: last.getBoundingClientRect().bottom < footer + 5 ? seq : 0,
      };
    },
    back() {
      if (!closeTopDialog()) window.dispatchEvent(new Event("areun-dismiss"));
    },
    unmount: () => root.unmount(),
  };
}
