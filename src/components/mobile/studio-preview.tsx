import { useEffect, useMemo, useRef, useState } from "react";
import { Eye, Lightbulb, MessageCircle, PenLine, RefreshCw, RotateCcw, Slash, X } from "lucide-react";
import { CastSection } from "@/components/character/cast-section";
import { CharacterIntro } from "@/components/character/character-intro";
import { DetailsSection } from "@/components/character/details-section";
import { WorkLead } from "@/components/character/work-lead";
import { Button } from "@/components/character-editor/button";
import { ConfirmDialog } from "@/components/character-editor/confirm-dialog";
import { PreviewChecks } from "@/components/character-editor/preview-checks";
import { publicPreviewData } from "@/components/character-editor/public-preview-data";
import { previewPersona, shortPreview, type PreviewOptions } from "@/components/character-editor/scene-plan";
import { CommandNotice, useCommandPalette } from "@/components/chat/command-palette";
import { ChatComposer } from "@/components/chat/composer";
import { ReplyContent } from "@/components/chat/reply-content";
import { ReplyPicker } from "@/components/chat/reply-picker";
import { AnswerTyping, ReadingColumn, UserBubble, readerTextClass } from "@/components/chat/room-layout";
import { StatusWindowPanel } from "@/components/chat/status-window-panel";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { chatSpeakers } from "@/lib/cast-format";
import { creatorCommands, publicCommands } from "@/lib/chat-commands";
import { fillPlaceholders } from "@/lib/chat-format";
import { segmentReply } from "@/lib/chat-segments";
import { CONTINUE_STORY_TURN } from "@/lib/chat/memory-text";
import { PREVIEW_CHAT_LIMIT } from "@/lib/config";
import { draftStatusWindow } from "@/lib/game";
import { sceneImages } from "@/lib/opening-scene";
import { initialStatusWindow, statusWindowDisplay, type StatusWindowDisplay, type StatusWindowValues } from "@/lib/status-window";
import { canPreview, scenarioStart, type CharacterDraft, type DraftImage } from "@/lib/validation/character";
import { RoomFace } from "./room-art";
import { studioData } from "./studio-data";
import { explain, type Api } from "./studio-service";

type Props = { api: Api; draft: CharacterDraft; images: DraftImage[]; active: number; canUpload?: boolean };
type Mode = "public" | "chat";
type Action = "send" | "retry" | "suggest" | "narrate";
type Answer = { text: string; lorebooks: string[]; statusWindow?: { display: StatusWindowDisplay; values: StatusWindowValues } };
type Turn = { question: string; answer: Answer; short: boolean };
type PublicView = ReturnType<typeof publicPreviewData>;

const textClassName = readerTextClass();
const inputLimit = 2000;

function Profile({ data, game }: { data: PublicView; game: boolean }) {
  const { card, quote, details, cast, visibleImages } = data;
  return <>
    <div className="grid grid-cols-[min(36%,152px)_minmax(0,1fr)] items-start gap-x-4">
      <div className="row-span-2 aspect-[3/4] w-full overflow-hidden rounded-xl bg-muted">
        {card.imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={card.imageUrl} alt={card.name + " 표지"} className="size-full object-cover" />
        ) : <span className="grid size-full place-content-center text-xs text-muted-foreground">표지 없음</span>}
      </div>
      <div className="self-end pb-2">
        <p className="text-xs text-muted-foreground">{game ? "채팅 게임" : "캐릭터챗"} · 전체 이용가</p>
        <h3 className="mt-1 font-serif text-xl font-bold">{card.name}</h3>
      </div>
      <WorkLead name={card.name} tagline={card.tagline} description={card.description} quote={quote} />
    </div>
    {!!card.tags.length && <p className="text-sm text-muted-foreground">{card.tags.map(t => "#" + t).join(" ")}</p>}
    <CharacterIntro name={card.name} description={card.description} />
    <DetailsSection name={card.name} details={details} creatorComment="" />
    <CastSection cast={cast} images={visibleImages} compact />
  </>;
}

function Opening({ scene }: { scene: PublicView["scenes"][number]["scene"] }) {
  const resolve = (name: string) => scene.faces.find(face => face.name === name) ?? null;
  return <>
    <div>
      <h3 className="font-semibold">{scene.title}</h3>
      {scene.meta && <p className="mt-1 text-xs text-muted-foreground">{scene.meta}</p>}
    </div>
    <ReplyContent source="situation" segments={scene.situation} resolveSpeaker={resolve}
      character={scene.first} faceComponent={RoomFace} textClassName={textClassName} />
    <ReplyContent source="opening" segments={scene.opening} resolveSpeaker={resolve}
      character={scene.first} faceComponent={RoomFace} textClassName={textClassName} />
    {scene.playGuide && <details className="rounded-xl bg-muted px-3">
      <summary className="cursor-pointer py-3 font-semibold">플레이 가이드</summary>
      <p className="whitespace-pre-wrap pb-3">{scene.playGuide}</p>
    </details>}
  </>;
}

function Session({ draft, images, api, active, canUpload = true, initial }: Props & { initial: Mode }) {
  const [mode, setMode] = useState(initial);
  const [index, setIndex] = useState(draft.scenarios[active] ? active : 0);
  const [settings, setSettings] = useState<PreviewOptions>({});
  const [turns, setTurns] = useState<Turn[]>([]);
  const [input, setInput] = useState("");
  const [choices, setChoices] = useState<string[]>();
  const [busy, setBusy] = useState<Action>();
  const [error, setError] = useState<{ action: Action; message: string }>();
  const [reset, setReset] = useState(false);
  const request = useRef<AbortController | null>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  useEffect(() => () => request.current?.abort(), []);
  useEffect(() => {
    const el = scroll.current;
    if (el) el.scrollTop = mode === "chat" && (turns.length || busy || choices || error) ? el.scrollHeight : 0;
  }, [index, mode, turns, busy, choices, error]);

  const selected = draft.scenarios[index];
  const user = String(previewPersona(selected, settings.personaIndex)?.name ?? "나");
  const names = { user, char: draft.name };
  // 문서 표시용 주소는 이 WebView에서 직접 읽어 온 그림만 쓴다. API에는 원본 초안의 업로드 ID만 전송한다.
  const visible = useMemo(() => images.map(image => ({ ...image, url: image.url.startsWith("blob:") ? image.url : "" })), [images]);
  const data = useMemo(() => publicPreviewData({ ...draft, images: visible, coverImage: "", introFormat: "plain" }, user),
    [draft, visible, user]);
  const { speakers, resolveSpeaker } = chatSpeakers(draft.name, user, draft.cast, visible);
  const bodyImages = sceneImages(visible);
  const initialWindow = statusWindowDisplay(draftStatusWindow(draft.chatSettings), {
    start: scenarioStart(selected, draft.details), fill: value => fillPlaceholders(value, names),
  });
  const current = turns.at(-1)?.answer.statusWindow;
  const panel = current ?? (initialWindow && { display: initialWindow, values: initialStatusWindow(initialWindow) });
  const ready = canPreview(!canUpload && !draft.images.length ? {
    ...draft, images: [{ id: "cover", emotion: "표지", url: "/seed/mobile-trial.svg" }],
  } : draft, index);
  const limit = turns.length >= PREVIEW_CHAT_LIMIT;
  const locked = !!busy || !!turns.length;
  const suggestions = choices ?? (turns.length ? [] : selected.replySuggestions.filter(s => s.trim()).map(s => fillPlaceholders(s, names)));
  const commands = useMemo(() => publicCommands(creatorCommands(draft.chatSettings)), [draft.chatSettings]);
  const palette = useCommandPalette({ input, setInput, commands, disabled: !!busy || !ready || limit, textareaRef: inputRef });

  function change(value: string) {
    setInput(value);
    setError(undefined);
    palette.onInputChange();
  }
  function clear() {
    setTurns([]);
    setChoices(undefined);
    change("");
  }
  function cancel() {
    request.current?.abort();
    request.current = null;
    setBusy(undefined);
  }

  async function run(action: Action) {
    if (request.current || !ready || (limit && action !== "retry")) return;
    const retry = action === "retry";
    const helper = action === "suggest" || action === "narrate";
    if (action === "send" && (input.length > inputLimit || palette.multiple)) return;
    const base = retry ? turns.slice(0, -1) : turns;
    const question = retry ? turns.at(-1)?.question : input.trim() || CONTINUE_STORY_TURN;
    if (!question) return;
    const messages = base.flatMap(turn => [{ role: "user", text: turn.question }, { role: "assistant", text: turn.answer.text }]);
    if (!helper) messages.push({ role: "user", text: question });
    const controller = new AbortController();
    request.current = controller;
    setBusy(action);
    setError(undefined);
    try {
      const body = {
        draft: studioData(draft), scenarioIndex: index, messages, ...settings,
        values: base.at(-1)?.answer.statusWindow?.values, kind: helper ? action : undefined,
      };
      const result = await api<Answer | { suggestions: string[] }>("/studio/preview", body, "POST", undefined, controller.signal);
      if (controller.signal.aborted) return;
      if ("suggestions" in result) {
        setChoices(result.suggestions);
      } else {
        setTurns([...base, { question, answer: result, short: shortPreview(!!settings.shortMode, base.length + 1, false) }]);
        setChoices(undefined);
        if (!retry) change("");
      }
    } catch (reason) {
      if (!controller.signal.aborted) setError({ action, message: explain(reason) });
    } finally {
      if (controller === request.current) {
        request.current = null;
        setBusy(undefined);
      }
    }
  }

  const chat = mode === "chat";
  const canEdit = !busy && !limit && ready;
  return <>
    <DialogTitle className="sr-only">{chat ? "채팅 테스트" : "공개 미리보기"}</DialogTitle>
    <DialogDescription className="sr-only">작품을 저장하지 않고 독자가 볼 소개와 장면을 확인해요.</DialogDescription>
    <div className="flex shrink-0 items-center gap-1 border-b px-2 py-1">
      {(["public", "chat"] as const).map(view =>
        <Button key={view} type="button" variant={mode === view ? "secondary" : "ghost"} className="h-11"
          disabled={!!busy} aria-pressed={mode === view} onClick={() => setMode(view)}>
          {view === "chat" ? "채팅 테스트" : "공개 미리보기"}
        </Button>)}
      <DialogClose asChild><Button type="button" variant="ghost" size="icon-lg" className="ml-auto" aria-label="미리보기 닫기"><X /></Button></DialogClose>
    </div>
    <div className="flex shrink-0 items-center gap-2 border-b px-3 py-2">
      <select className="h-11 min-w-0 flex-1 truncate rounded-xl border border-input bg-card px-3 text-base" aria-label="시작 장면"
        value={index} disabled={locked} onChange={e => { clear(); setSettings({}); setIndex(Number(e.target.value)); }}>
        {draft.scenarios.map((s, i) => <option key={s.id} value={i}>{i + 1}. {s.title || "시작 장면"}</option>)}
      </select>
      {turns.length > 0 && <Button type="button" variant="outline" disabled={!!busy} className="h-11"
        onClick={() => setReset(true)}><RotateCcw />초기화</Button>}
    </div>
    {chat && <PreviewChecks key={index} scenario={selected} settings={settings} adult={false} locked={locked}
      onChange={next => { setSettings(next); setChoices(undefined); setError(undefined); }}
      answers={turns.map(t => ({ text: t.answer.text, short: t.short }))} />}
    <div ref={scroll} className="min-h-0 flex-1 overflow-y-auto overscroll-contain [overflow-wrap:anywhere]">
      <ReadingColumn>
        {!chat && <Profile data={data} game={!!draft.chatSettings.game} />}
        <Opening scene={data.scenes[index].scene} />
        {chat ? <>
          {turns.map(({ question, answer }, i) => <div className="grid min-w-0 gap-3" key={i}>
            <div className="flex justify-end"><UserBubble text={question} textClassName={textClassName} /></div>
            <ReplyContent segments={segmentReply(answer.text, { source: "assistant", speakers, images: bodyImages }) ?? []}
              character={{ name: draft.name, imageUrl: visible[0]?.url }} resolveSpeaker={resolveSpeaker}
              faceComponent={RoomFace} textClassName={textClassName} />
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
              <details>
                <summary className="flex min-h-11 cursor-pointer items-center">적용된 로어북 {answer.lorebooks.length}개</summary>
                <p>{answer.lorebooks.join(" · ") || "일치한 키워드가 없어요."}</p>
              </details>
              {i === turns.length - 1 && <Button type="button" variant="ghost" size="sm" disabled={!!busy} onClick={() => run("retry")}>
                <RefreshCw />다시 생성
              </Button>}
            </div>
          </div>)}
          {busy === "send" && <div className="flex justify-end"><UserBubble text={input.trim() || CONTINUE_STORY_TURN} textClassName={textClassName} /></div>}
          {busy && <AnswerTyping />}
          {panel && !busy && <StatusWindowPanel statusWindow={{ title: panel.display.title, fields: panel.display.fields, gameLimits: panel.display.gameLimits }} values={panel.values} />}
          {!ready && <p className="rounded-xl bg-muted p-3 leading-relaxed">테스트하려면 {canUpload && "대표 이미지, "}이름, 작품 소개, 상세 프롬프트, 선택한 장면의 이름과 첫 상황, 첫 대사를 채워 주세요.</p>}
          {limit && <p role="status">테스트를 모두 마쳤어요. 초기화하면 다시 대화할 수 있어요.</p>}
          {error && <div role="alert" className="rounded-xl bg-muted p-3">
            <p>{error.message}</p>
            <Button type="button" variant="outline" className="mt-2" onClick={() => run(error.action)}>다시 시도</Button>
          </div>}
          {canEdit && suggestions.length > 0 && <ReplyPicker source={choices ? "helper" : "creator"} items={suggestions}
            helping={null} busy={false} selected={input} onDismiss={choices ? () => setChoices(undefined) : undefined}
            onPick={value => { change(value); inputRef.current?.focus(); }} />}
        </> : <Button type="button" className="mt-3 h-11" onClick={() => setMode("chat")}>이 장면으로 테스트하기</Button>}
      </ReadingColumn>
    </div>
    {chat && <div className="shrink-0 border-t bg-background">
      <div className="flex items-center gap-1 px-3 pt-1">
        <Button type="button" size="sm" variant="ghost" className="h-11" disabled={!canEdit} onClick={() => run("suggest")}><Lightbulb />추천 답변</Button>
        <Button type="button" size="sm" variant="ghost" className="h-11" disabled={!canEdit} onClick={() => run("narrate")}><PenLine />상황 묘사</Button>
      </div>
      <ChatComposer compact touchNewline input={input} setInput={change} textareaRef={inputRef} limit={inputLimit}
        onKeyDown={palette.onKeyDown} onBlur={palette.onBlur} busy={!!busy} stopping={false} readOnly={!!busy}
        disabled={!ready || limit} onSubmit={() => run("send")} onStop={cancel}
        before={<>{palette.list}{palette.multiple ? <p role="alert" className="p-1 text-destructive">단축어는 한 번에 하나씩 사용할 수 있어요.</p> : <CommandNotice command={palette.current} />}</>}
        tools={<Button type="button" variant="ghost" size="icon-lg" aria-label="단축어 열기"
          disabled={!canEdit || !!palette.current} onClick={palette.openPalette}><Slash /></Button>}
        details={<>
          <span className="text-xs text-muted-foreground">{busy ? "AI가 작성 중이에요." : "대화 저장·크라운 차감 없음"}</span>
          <span className="shrink-0 text-xs tabular-nums">{turns.length} / {PREVIEW_CHAT_LIMIT}회</span>
        </>} />
    </div>}
    <ConfirmDialog open={reset} onOpenChange={setReset} title="테스트 대화를 초기화할까요?"
      description="대화와 상태창을 처음으로 되돌리고 장면과 역할을 다시 선택할 수 있어요." confirmLabel="초기화" onConfirm={clear} />
  </>;
}

/** 머리 줄의 두 단추. 웹 편집기와 같은 자리와 그림이다. */
export function StudioPreview({ disabled, ...props }: Props & { disabled: boolean }) {
  const [mode, setMode] = useState<Mode>();
  return <Dialog open={!!mode} onOpenChange={open => { if (!open) setMode(undefined); }}>
    <Button type="button" variant="ghost" size="icon-lg" aria-label="채팅 테스트" disabled={disabled} onClick={() => setMode("chat")}><MessageCircle /></Button>
    <Button type="button" variant="ghost" size="icon-lg" aria-label="공개 미리보기" disabled={disabled} onClick={() => setMode("public")}><Eye /></Button>
    <DialogContent showCloseButton={false} onOpenAutoFocus={e => e.preventDefault()}
      className="flex h-dvh max-w-full flex-col gap-0 overflow-hidden rounded-none bg-background p-0 pt-[env(safe-area-inset-top)] sm:h-[94dvh] sm:max-w-xl sm:rounded-2xl">
      {mode && <Session {...props} initial={mode} />}
    </DialogContent>
  </Dialog>;
}
