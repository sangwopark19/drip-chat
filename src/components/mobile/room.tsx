import { createContext, useEffect, memo, useContext, useRef, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { Ban, BookOpen, BrainCircuit, Loader2, Menu, MessageCircle, X, CalendarCheck, ChevronLeft, ChevronsDown, Flag, Images, RefreshCw, Settings2, Slash } from "lucide-react";
import type { Attendance } from "@areun/mobile-contracts";
import { Button } from "@/components/ui/button";
import { CommandNotice, useCommandPalette } from "@/components/chat/command-palette";
import { ReplyPicker } from "@/components/chat/reply-picker";
import { withSpeaker } from "@/lib/cast-format";
import type { PublicCommand } from "@/lib/chat-commands";
import type { RoomArt } from "@/lib/mobile/room-images";
import { RoomArtProvider, RoomFace, RoomImages } from "./room-art";
import { closeTopDialog, WorkDetail, type Work } from "./explore";
import type { TextSize } from "@/components/chat/settings-store";
import { ChatComposer } from "@/components/chat/composer";
import { ReplyContent } from "@/components/chat/reply-content";
import { AnswerTyping, ReadingColumn, RoomHeader, RoomOpening, RoomTitle, UserBubble, readerTextClass } from "@/components/chat/room-layout";
import { StatusWindowPanel } from "@/components/chat/status-window-panel";
import { segmentReply } from "@/lib/chat-segments";
import { chatPlainText } from "@/lib/chat-preview";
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

const ReadingStyle = createContext(readerTextClass());
// 앱 V1 계약의 글자 수는 웹보다 짧다.
const LIMIT = 2000;
const SIZES: TextSize[] = ["sm", "md", "lg"];

// 작품의 승인된 이름과 이미지 코드만 공용 렌더러에 전달한다.
const Answer = memo(function Answer({ text, title, source = "assistant", streaming, speaker }: {
  text: string;
  title: string;
  source?: "situation" | "opening" | "assistant";
  streaming?: boolean;
  speaker?: string;
}) {
  const textClassName = useContext(ReadingStyle);
  const { speakers, images, avatar, face, resolveSpeaker, resolveOpening } = useContext(RoomImages);
  const body = speaker ? withSpeaker(text, speaker, speakers) : text;
  const segments = segmentReply(body, { source, speakers, images, streaming });
  return <ReplyContent source={source} segments={segments ?? []} character={{ name: title, imageUrl: avatar, imageFace: face }}
    faceComponent={RoomFace} resolveSpeaker={source === "assistant" ? resolveSpeaker : resolveOpening} textClassName={textClassName} />;
});

const Line = memo(function Line({ id, role, text, title, last, locked, actions }: Message & {
  title: string;
  last: boolean;
  locked: boolean;
  actions: Actions;
}) {
  const textClassName = useContext(ReadingStyle);
  if (role === "user") {
    return <div data-message={id} className="flex flex-col items-end">
      <UserBubble text={text} textClassName={textClassName} />
    </div>;
  }
  return (
    <div data-message={id} className="group flex min-w-0 flex-col gap-1.5">
      <Answer text={text} title={title} />
      <div className="flex flex-wrap items-center gap-1 text-muted-foreground">
        <Button variant="ghost" size="sm" className="size-10" aria-label="답변 신고" onClick={() => actions.report(id)}><Flag /></Button>
        <Button variant="ghost" size="sm" className="size-10" aria-label="장면과 음성" onClick={() => actions.media(id)}><Images /></Button>
        {last && <>
          <Button variant="ghost" size="sm" className="size-10" aria-label="이어 쓰기" disabled={locked} onClick={() => actions.confirm("continue")}>
            <ChevronsDown />
          </Button>
          <Button variant="ghost" size="sm" className="size-10" aria-label="다시 생성" disabled={locked} onClick={() => actions.confirm("regenerate", id)}>
            <RefreshCw />
          </Button>
        </>}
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
      <div key="choose" role="group" aria-label="답변 고르기" className="flex gap-1.5 overflow-x-auto">
        {[
          { value: false, label: `기본 · ${base?.toLocaleString()}크라운` },
          { value: true, label: `${free.name} 무료 · ${free.left}회 남음` },
        ].map(({ value, label }) => (
          <Button key={label} size="sm" variant={chosen === value ? "default" : "secondary"} aria-pressed={chosen === value}
            className="min-h-10 shrink-0 rounded-full px-3.5" onClick={() => onChoose(value)}>
            {label}
          </Button>
        ))}
      </div>
    ),
  ].filter(Boolean);
  return <div aria-live="polite" className={rows.length ? "space-y-1.5 px-1.5 pt-1.5 text-[13px] leading-normal text-muted-foreground" : undefined}>{rows}</div>;
}

function Composer({ data, actions, sending, receipt, perks, earned, free }: Omit<State, "pending" | "sent" | "replacing"> & { actions: Actions }) {
  const [input, setInput] = useState("");
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const footer = useRef<HTMLElement>(null);
  const busy = Boolean(data.activeGeneration);
  const disabled = busy || sending || data.base === null;
  const palette = useCommandPalette({ input, setInput, textareaRef, commands: data.commands ?? [], disabled });
  const suggestions = !disabled && !data.messages.some(m => m.role === "user") && data.opening?.replySuggestions;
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
    if (!input.trim()) return actions.confirm("continue");
    // 보내는 즉시 말풍선으로 옮겨 보인다. 접수되지 않았으면 그사이 새로 쓴 글이 없을 때 되돌린다.
    setInput("");
    if (!await actions.submit(input)) setInput(now => now || input);
  }
  return (
    <>
      {suggestions && suggestions.length > 0 && (
        <ReadingColumn>
          <ReplyPicker items={suggestions} source="creator" helping={null} selected={input} busy={disabled}
            onPick={value => { change(value); textareaRef.current?.focus(); }} />
        </ReadingColumn>
      )}
      <footer ref={footer} className="sticky bottom-0 z-10 bg-background">
        <ChatComposer input={input} setInput={change} limit={LIMIT} textareaRef={textareaRef}
          onKeyDown={palette.onKeyDown} onBlur={palette.onBlur}
          before={<>
            {palette.list}
            <Perks base={data.base} perks={perks} earned={earned} free={free} onChoose={actions.chooseFree} />
            {palette.multiple ? <p role="alert" className="p-1 text-xs text-destructive">단축어는 한 메시지에 하나만 쓸 수 있어요.</p>
              : <CommandNotice command={palette.current} />}
          </>}
          tools={<Button type="button" variant="ghost" size="icon" className="size-10" aria-label="단축어 열기"
            disabled={disabled || !!palette.current} onClick={palette.openPalette}><Slash /></Button>}
          busy={busy} disabled={data.base === null} stopping={sending && busy}
          readOnly={sending} onSubmit={submit} onStop={actions.stop} touchNewline
          details={<>
            <span className="text-muted-foreground" role="status">
              {busy ? "AI가 답변을 쓰고 있어요." : data.base === null ? "지금은 기존 대화만 읽을 수 있어요." : receipt || "AI 대화"}
            </span>
            {data.base !== null && <span className="shrink-0 font-medium tabular-nums">{free ? "무료 답변" : `1회 ${data.base.toLocaleString()}크라운`}</span>}
          </>}
        />
      </footer>
    </>
  );
}

function Title({ data }: Pick<State, "data">) {
  const { avatar, face } = useContext(RoomImages);
  return <RoomTitle name={data.title} avatar={avatar} face={face} subtitle={data.opening?.title || undefined} />;
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return <section><h2 className="mb-2.5 text-[13px] font-semibold text-muted-foreground">{title}</h2>{children}</section>;
}

function Room({ state, actions, textSize }: { state: State; actions: Actions; textSize: TextSize }) {
  const [size, changeSize] = useState(textSize);
  const [panel, show] = useState<"info"|"settings"|"work">();
  const [work, setWork] = useState<Work>();
  const [failed, fail] = useState(false);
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
  const { opening } = data;
  const status = data.statusWindow;
  const display = status?.display;
  const answering = state.sending || !!data.activeGeneration;
  const messages = answering && replacing ? data.messages.filter(m => m.id !== replacing) : data.messages;
  const unsaved = sent && !data.messages.some(m => m.id === sent.id) ? sent : null;
  const locked = state.sending || !!data.activeGeneration || data.base === null;
  return (
    <ReadingStyle.Provider value={readerTextClass(size)}>
    <div inert={!!panel} className="flex min-h-dvh flex-col bg-background text-foreground">
      <RoomArtProvider key={data.workId + data.versionId} data={data}>
        <RoomHeader sticky>
          <Button variant="ghost" size="icon" className="size-10" onClick={actions.back} aria-label="채팅 목록"><ChevronLeft className="size-5" /></Button>
          <button onClick={openWork} aria-label="캐릭터로 돌아가기" className="flex min-w-0 flex-1 items-center gap-2.5 text-left"><Title data={data} /></button>
          {perks && (perks.state !== "off" || perks.stamps) && (
            <Button variant="ghost" size="icon" className="size-10" aria-label="출석" onClick={actions.attendance}><CalendarCheck /></Button>
          )}
          <Button variant="ghost" size="icon" className="size-10" onClick={()=>show("settings")} aria-label="채팅방 설정"><Settings2 className="size-5" /></Button>
          <Button variant="ghost" size="icon" className="size-10" onClick={()=>show("info")} aria-label="대화방 메뉴"><Menu className="size-5"/></Button>
        </RoomHeader>
        <div role="region" aria-label="대화 본문" className="relative flex-1">
          <ReadingColumn>
            <RoomOpening
              title={opening?.title} guide={opening?.playGuide}
              hasMessages={data.messages.length > 0 || !!unsaved}
              situation={opening?.situation && <Answer source="situation" title={data.title} text={opening.situation} />}
            >
              {opening?.firstMessage && <Answer source="opening" title={data.title} speaker={opening.speaker} text={opening.firstMessage} />}
            </RoomOpening>
            {messages.map((m, index) => (
              <Line key={m.id} id={m.id} role={m.role} text={m.text} title={data.title}
                last={!answering && index === messages.length - 1} locked={locked && index === messages.length - 1} actions={actions} />
            ))}
            {unsaved && <div className="flex flex-col items-end">
              <UserBubble text={unsaved.text} textClassName={readerTextClass(size)} />
            </div>}
            {!opening?.firstMessage && !data.messages.length && !answering && <p className="py-4 text-sm text-muted-foreground">첫 메시지로 대화를 시작해 보세요.</p>}
            {answering && (
              <div aria-live="polite" aria-relevant="additions text">
                {pending ? <Answer text={pending} title={data.title} streaming /> : <AnswerTyping />}
              </div>
            )}
            {status && display && (
              <div hidden={answering}>
                <StatusWindowPanel
                  statusWindow={{ title: display.title, fields: display.fields, gameLimits: display.gameLimits }}
                  values={status.values}
                />
              </div>
            )}
          </ReadingColumn>
        </div>
      </RoomArtProvider>
      <Composer {...composer} actions={actions} />
    </div>
    {panel && <div role="dialog" aria-modal="true" aria-label={panel==="work"?"작품 상세":"대화방 정보"} className="fixed inset-0 z-30 overflow-y-auto overscroll-contain bg-background">
      {panel==="work" && work ?
        <WorkDetail resume guest={false} work={work} close={close} start={async()=>{}} community={actions.community}/> :
        <div className="mx-auto max-w-md px-[18px] pb-10">
          <header className="mb-3 flex h-14 items-center justify-between">
            <h1 className="text-lg font-bold tracking-tight">{panel==="work"?"작품 상세":panel==="info"?"대화방 정보":"채팅방 설정"}</h1>
            <Button variant="ghost" size="icon" className="-mr-3 size-11" aria-label="닫기" onClick={close}><X className="size-5"/></Button>
          </header>
          {panel==="work" ? <p role="status" className="grid place-items-center py-24 text-muted-foreground">{failed ? "지금은 작품을 열 수 없어요." :
            <Loader2 aria-label="작품을 불러오고 있어요" className="size-6 text-primary motion-safe:animate-spin" />}</p> :
          panel==="settings" ? <>
            <Group title="대화 글자 크기">
              <div role="group" aria-label="대화 글자 크기" className="flex gap-1 rounded-full bg-muted p-1">
                {SIZES.map((s,i)=><button key={s} type="button" aria-pressed={s===size} onClick={()=>{changeSize(s);actions.textSize(s);}}
                  className={cn("h-10 flex-1 rounded-full text-sm", s===size ? "bg-card font-semibold shadow-sm" : "text-muted-foreground")}>{["작게","보통","크게"][i]}</button>)}
              </div>
              <p className={cn("mt-4 rounded-2xl border border-border/60 bg-card p-4", readerTextClass(size))}>대화가 이 크기로 보여요.</p>
            </Group>
          </> : <>
            <div className="mb-6 flex items-center gap-3">
              <RoomArtProvider key={data.workId + data.versionId} data={data}><Title data={data} /></RoomArtProvider>
            </div>
            <div className="mb-7 grid grid-cols-4 gap-2">
              {([["메모리북", BrainCircuit, actions.memory], ["작품 상세", BookOpen, openWork], ["댓글", MessageCircle, actions.community], ["설정", Settings2, () => show("settings")]] as const).map(([label, Icon, press]) => (
                <button key={label} type="button" onClick={press} className="flex min-w-0 flex-col items-center justify-center gap-1.5 rounded-2xl bg-muted/50 px-1 py-3.5 text-center transition active:bg-muted">
                  <Icon aria-hidden className="size-5 text-muted-foreground" />
                  <span className="truncate text-xs font-medium">{label}</span>
                </button>
              ))}
            </div>
            <Group title="관리">
              <div className="divide-y overflow-hidden rounded-2xl border border-border/60 bg-card">
                {([["작품 차단", "character"], ["제작자 차단", "user"]] as const).map(([label, type]) => (
                  <button key={type} type="button" onClick={() => actions.block(type)} className="flex h-13 w-full items-center gap-3 px-4 text-left text-[15px] text-destructive active:bg-muted">
                    <Ban aria-hidden className="size-4" />{label}
                  </button>
                ))}
              </div>
            </Group>
          </>}
        </div>}
    </div>}
    </ReadingStyle.Provider>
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
