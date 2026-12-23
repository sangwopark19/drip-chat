import { memo, useContext, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { ChevronLeft, ChevronsDown, Flag, Images, RefreshCw, Settings2, Slash } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CommandNotice, useCommandPalette } from "@/components/chat/command-palette";
import { ReplyPicker } from "@/components/chat/reply-picker";
import { withSpeaker } from "@/lib/cast-format";
import type { PublicCommand } from "@/lib/chat-commands";
import type { RoomArt } from "@/lib/mobile/room-images";
import { RoomArtProvider, RoomFace, RoomImages } from "./room-art";
import { ChatComposer } from "@/components/chat/composer";
import { ReplyContent } from "@/components/chat/reply-content";
import { AnswerTyping, ReadingColumn, RoomHeader, RoomOpening, RoomTitle, UserBubble, readerTextClass } from "@/components/chat/room-layout";
import { StatusWindowPanel } from "@/components/chat/status-window-panel";
import { segmentReply } from "@/lib/chat-segments";
import type { ActiveStatusWindow, StatusWindowValues } from "@/lib/status-window";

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
  receipt: string;
  sending: boolean;
};

type Actions = {
  back: () => void;
  settings: () => void;
  media: (id: string) => void;
  report: (id: string) => void;
  confirm: (kind: "regenerate" | "continue", target?: string) => void;
  submit: (text: string) => Promise<boolean>;
  stop: () => void;
};

const textClassName = readerTextClass();
// 앱 V1 계약의 글자 수는 웹보다 짧다.
const LIMIT = 2000;

// 작품의 승인된 이름과 이미지 코드만 공용 렌더러에 전달한다.
const Answer = memo(function Answer({ text, title, source = "assistant", streaming, speaker }: {
  text: string;
  title: string;
  source?: "situation" | "opening" | "assistant";
  streaming?: boolean;
  speaker?: string;
}) {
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
  if (role === "user") {
    return <div data-message={id} className="flex flex-col items-end">
      <UserBubble text={text} textClassName={textClassName} />
    </div>;
  }
  return (
    <div data-message={id} className="group flex min-w-0 flex-col gap-1.5">
      <Answer text={text} title={title} />
      <div className="flex flex-wrap items-center gap-1 text-muted-foreground">
        <Button variant="ghost" size="sm" className="min-h-10" onClick={() => actions.report(id)}><Flag />신고</Button>
        <Button variant="ghost" size="sm" className="min-h-10" onClick={() => actions.media(id)}><Images />장면과 음성</Button>
        {last && <>
          <Button variant="ghost" size="sm" className="min-h-10" disabled={locked} onClick={() => actions.confirm("continue")}>
            <ChevronsDown />이어 쓰기
          </Button>
          <Button variant="ghost" size="sm" className="min-h-10" disabled={locked} onClick={() => actions.confirm("regenerate", id)}>
            <RefreshCw />다시 생성
          </Button>
        </>}
      </div>
    </div>
  );
});

function Composer({ data, actions, sending, receipt }: Pick<State, "data" | "sending" | "receipt"> & { actions: Actions }) {
  const [input, setInput] = useState("");
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const busy = Boolean(data.activeGeneration);
  const disabled = busy || sending || data.base === null;
  const palette = useCommandPalette({ input, setInput, textareaRef, commands: data.commands ?? [], disabled });
  const suggestions = !disabled && !data.messages.some(m => m.role === "user") && data.opening?.replySuggestions;
  const change = (value: string) => { setInput(value); palette.onInputChange(); };
  async function submit() {
    if (disabled || palette.multiple || input.length > LIMIT) return;
    if (!input.trim()) return actions.confirm("continue");
    if (await actions.submit(input)) setInput("");
  }
  return (
    <>
      {suggestions && suggestions.length > 0 && (
        <ReadingColumn>
          <ReplyPicker items={suggestions} source="creator" helping={null} selected={input} busy={disabled}
            onPick={value => { change(value); textareaRef.current?.focus(); }} />
        </ReadingColumn>
      )}
      <footer className="sticky bottom-0 z-10 bg-background">
        <ChatComposer input={input} setInput={change} limit={LIMIT} textareaRef={textareaRef}
          onKeyDown={palette.onKeyDown} onBlur={palette.onBlur}
          before={<>
            {palette.list}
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
            {data.base !== null && <span className="shrink-0 font-medium tabular-nums">1회 {data.base.toLocaleString()}크라운</span>}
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

function Room({ state, actions }: { state: State; actions: Actions }) {
  const { data, pending } = state;
  const { opening } = data;
  const status = data.statusWindow;
  const display = status?.display;
  const locked = state.sending || !!data.activeGeneration || data.base === null;
  return (
    <div className="flex min-h-dvh flex-col bg-background text-foreground">
      <RoomArtProvider key={data.workId + data.versionId} data={data}>
        <RoomHeader sticky>
          <Button variant="ghost" size="icon" className="size-10" onClick={actions.back} aria-label="채팅 목록"><ChevronLeft className="size-5" /></Button>
          <div className="flex min-w-0 flex-1 items-center gap-2.5"><Title data={data} /></div>
          <Button variant="ghost" size="icon" className="size-10" onClick={actions.settings} aria-label="채팅방 설정"><Settings2 className="size-5" /></Button>
        </RoomHeader>
        <div role="region" aria-label="대화 본문" className="relative flex-1">
          <ReadingColumn>
            <RoomOpening
              title={opening?.title} guide={opening?.playGuide}
              hasMessages={data.messages.length > 0}
              situation={opening?.situation && <Answer source="situation" title={data.title} text={opening.situation} />}
            >
              {opening?.firstMessage && <Answer source="opening" title={data.title} speaker={opening.speaker} text={opening.firstMessage} />}
            </RoomOpening>
            {data.messages.map((m, index) => (
              <Line key={m.id} id={m.id} role={m.role} text={m.text} title={data.title}
                last={index === data.messages.length - 1} locked={locked && index === data.messages.length - 1} actions={actions} />
            ))}
            {!opening?.firstMessage && !data.messages.length && !data.activeGeneration && <p className="py-4 text-sm text-muted-foreground">첫 메시지로 대화를 시작해 보세요.</p>}
            {data.activeGeneration && (
              <div aria-live="polite" aria-relevant="additions text">
                {pending ? <Answer text={pending} title={data.title} streaming /> : <AnswerTyping />}
              </div>
            )}
            {status && display && (
              <div hidden={!!data.activeGeneration}>
                <StatusWindowPanel
                  statusWindow={{ title: display.title, fields: display.fields, gameLimits: display.gameLimits }}
                  values={status.values}
                />
              </div>
            )}
          </ReadingColumn>
        </div>
      </RoomArtProvider>
      <Composer data={data} actions={actions} sending={state.sending} receipt={state.receipt} />
    </div>
  );
}

/** 명령·세션·과금은 기존 앱 브리지가 담당한다. 읽던 위치는 React가 DOM을 반영한 뒤에만 계산한다. */
export function mount(container: HTMLElement, actions: Actions) {
  const root = createRoot(container);
  const lines = () => Array.from(container.querySelectorAll<HTMLElement>("[data-message]"));
  const top = () => container.querySelector("header")?.getBoundingClientRect().bottom ?? 0;
  return {
    render(state: State) {
      flushSync(() => root.render(<Room state={state} actions={actions} />));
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
    unmount: () => root.unmount(),
  };
}
