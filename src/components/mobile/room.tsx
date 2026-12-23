import { memo, useState } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { ChevronLeft, ChevronsDown, Flag, Images, RefreshCw, Settings2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ChatComposer } from "@/components/chat/composer";
import { ReplyContent } from "@/components/chat/reply-content";
import { AnswerTyping, ReadingColumn, RoomHeader, RoomOpening, RoomTitle, UserBubble, readerTextClass } from "@/components/chat/room-layout";
import { StatusWindowPanel } from "@/components/chat/status-window-panel";
import { segmentReply } from "@/lib/chat-segments";
import type { ActiveStatusWindow, StatusWindowValues } from "@/lib/status-window";

type Message = { id: string; text: string; role: "assistant" | "user" };
type State = {
  data: {
    title: string;
    messages: Message[];
    opening?: { title: string; situation: string; firstMessage: string };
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

// 메시지에는 API가 검사한 본문만 있다. 본문 이미지 권한과 화자 파일 주소는 주입하지 않는다.
const Answer = memo(function Answer({ text, title, source = "assistant", streaming }: {
  text: string;
  title: string;
  source?: "situation" | "opening" | "assistant";
  streaming?: boolean;
}) {
  const segments = segmentReply(text, { source, speakers: [], streaming });
  return <ReplyContent source={source} segments={segments ?? []} character={{ name: title }}
    resolveSpeaker={name => ({ name })} textClassName={textClassName} />;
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
  const busy = Boolean(data.activeGeneration);
  async function submit() {
    if (sending || input.length > LIMIT) return;
    if (!input.trim()) return actions.confirm("continue");
    if (await actions.submit(input)) setInput("");
  }
  return (
    <footer className="sticky bottom-0 z-10 bg-background">
      <ChatComposer input={input} setInput={setInput} limit={LIMIT}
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
  );
}

function Room({ state, actions }: { state: State; actions: Actions }) {
  const { data, pending } = state;
  const { opening } = data;
  const status = data.statusWindow;
  const display = status?.display;
  const locked = state.sending || !!data.activeGeneration || data.base === null;
  return (
    <div className="flex min-h-dvh flex-col bg-background text-foreground">
      <RoomHeader sticky>
        <Button variant="ghost" size="icon" className="size-10" onClick={actions.back} aria-label="채팅 목록"><ChevronLeft className="size-5" /></Button>
        <div className="flex min-w-0 flex-1 items-center gap-2.5"><RoomTitle name={data.title} subtitle={opening?.title || undefined} /></div>
        <Button variant="ghost" size="icon" className="size-10" onClick={actions.settings} aria-label="채팅방 설정"><Settings2 className="size-5" /></Button>
      </RoomHeader>
      <div role="region" aria-label="대화 본문" className="relative flex-1">
        <ReadingColumn>
          <RoomOpening
            title={opening?.title}
            hasMessages={data.messages.length > 0}
            situation={opening?.situation && <Answer source="situation" title={data.title} text={opening.situation} />}
          >
            {opening?.firstMessage && <Answer source="opening" title={data.title} text={opening.firstMessage} />}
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
