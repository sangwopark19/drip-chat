import { createRoot } from "react-dom/client";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, ChevronRight, FileText, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { CreationChoices } from "@/components/character-editor/creation-choices";
import { Guide } from "@/components/character-editor/guide";
import { EditorMode } from "@/components/character-editor/editor-mode";
import { ConfirmDialog } from "@/components/character-editor/confirm-dialog";
import { GameSettings } from "@/components/character-editor/game-settings";
import { SelectStyleNonce } from "@/components/ui/select";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import { GenerationGuard } from "@/components/character-editor/ai-generate-button";
import { AssistedFields } from "@/components/character-editor/assisted-fields";
import { CastTab } from "@/components/character-editor/cast-tab";
import { CommandsCard } from "@/components/character-editor/commands-card";
import { DetailsFields } from "@/components/character-editor/details-fields";
import { EditorTabBar } from "@/components/character-editor/editor-tab-bar";
import { KeywordFields } from "@/components/character-editor/keyword-fields";
import { OutputConfig } from "@/components/character-editor/output-config";
import { ProfileFields } from "@/components/character-editor/profile-fields";
import { StartTab } from "@/components/character-editor/start-tab";
import { problemTarget } from "@/components/character-editor/problem-target";
import type { GuideStep } from "@/components/character-editor/creation-steps";
import { CHARACTER_DESCRIPTION_MAX } from "@/lib/config";
import { StudioPreview } from "./studio-preview";
import { closeTopDialog } from "./explore";
import { Notices } from "./notifications";
import { appendImage, StudioImages, useStudioImages } from "./studio-images";
import { studioLibrary, studioRequest, explain, type Api } from "./studio-service";
import { TransferFields } from "@/components/character-editor/transfer-fields";
import { CategoryField, ModelField, VisibilityField, VISIBILITY_OPTIONS } from "@/components/character-editor/registration-fields";
import { BoxedTextarea, Field, InputBox } from "@/components/character-editor/field";
import type { TabProps } from "@/components/character-editor/types";
import { CREATION_LABELS, simpleSection, type CreationType } from "@/lib/creation";
import { checkDraft, EDITOR_TABS, EDITOR_TAB_LABELS, publishRequirements, type DraftProblem, type EditorTab } from "@/lib/validation/character";
import { mobileTransfer, studioData, studioDraft, studioSteps, type Catalog, type StudioRecord, type WebCopy } from "./studio-data";

type Editor = { kind: CreationType; id: string; record?: StudioRecord; imported?: boolean };
type Settings = { api: Api; catalog: Catalog; back: () => void };

const status: Record<string, string> = {
  draft: "임시 저장", pending: "검토 중", approved: "승인", rejected: "반려", limited: "공개 제한", stale: "다시 검토 필요",
};
function guides(upload: boolean) {
  return { character: studioSteps("character", upload), game: studioSteps("game", upload), transfer: studioSteps("transfer", upload) };
}
const withCover = guides(true), withoutCover = guides(false);
const visibility = VISIBILITY_OPTIONS.filter(option => option.value !== "private");
const top = "sticky top-0 z-20 -mx-4 border-b bg-background px-4 py-2";
const row = "flex w-full items-center gap-3 rounded-xl border bg-card p-4 text-left";
function Back({ onClick }: { onClick: () => void }) {
  return <Button data-back variant="ghost" className="-ml-2 h-10" onClick={onClick}><ArrowLeft />내 작품</Button>;
}

function CopyEditor({ item, api, back }: Pick<Settings, "api" | "back"> & { item: WebCopy }) {
  const [tagline, setTagline] = useState(item.tagline);
  const [description, setDescription] = useState(item.description);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [confirm, setConfirm] = useState(false);
  async function save() {
    setBusy(true);
    try {
      await api("/studio/copy/" + item.id, { version: item.version, rev: item.rev, tagline, description: description ?? undefined }, "PUT");
      back();
    } catch (e) { setError(explain(e)); setBusy(false); }
  }
  return <fieldset className="grid min-w-0 gap-5 py-4" disabled={busy}>
    <div><Back onClick={() => tagline !== item.tagline || description !== item.description ? setConfirm(true) : back()} /></div>
    <h1 className="text-xl font-bold">{item.name}</h1>
    <p className="text-sm text-muted-foreground">소개만 수정해요. 표지, 세계관, 장면, 서식과 공개 범위는 유지돼요. 저장 후 다시 검토해요.</p>
    <Field label="한 줄 소개" htmlFor="copy-tagline"><Input id="copy-tagline" maxLength={40} value={tagline} onChange={e => setTagline(e.target.value)} /></Field>
    {description !== null && <Field label="작품 소개" htmlFor="copy-description"><Textarea id="copy-description" rows={6} maxLength={3000} value={description} onChange={e => setDescription(e.target.value)} /></Field>}
    {error && <p role="alert" className="text-destructive">{error}</p>}
    <Button onClick={save}>수정 및 검토 요청</Button>
    <ConfirmDialog open={confirm} onOpenChange={setConfirm} title="작성한 소개를 버릴까요?" confirmLabel="나가기" onConfirm={back} destructive />
  </fieldset>;
}

function Edit({ api, catalog, back, editor }: Settings & { editor: Editor }) {
  const { id, record } = editor;
  const [kind, setKind] = useState(editor.kind);
  const [draft, setDraft] = useState(() => studioDraft(catalog, kind, record));
  const [rev, setRev] = useState(record?.rev ?? 0);
  const images = useStudioImages(draft.images);
  const request = useMemo(() => studioRequest(api), [api]);
  const library = useMemo(() => studioLibrary(api, catalog), [api, catalog]);
  const tabs = EDITOR_TABS.filter(t => t !== "asset" || catalog.canUpload);
  const [selected, setSelected] = useState<EditorTab>("profile");
  const [scene, setScene] = useState(0);
  const active = Math.min(scene, draft.scenarios.length - 1);
  const [tour, setTour] = useState<GuideStep | null>(null);
  const [dirty, setDirty] = useState(!!editor.imported);
  const [busy, setBusy] = useState(false);
  const [compact, setSimple] = useState(!editor.imported && (!record || !(draft.cast.length || draft.keywordBooks.length || draft.scenarios.length > 1)));
  const simple = tour ? Boolean(tour.simple) : compact;
  const tab = tour?.tab ?? selected;
  const register = tab === "other";
  const label = (t: EditorTab) => t === "details" && kind === "game" ? "게임 설정" : EDITOR_TAB_LABELS[t];
  const [expanded, setExpanded] = useState(false);
  const changed = useRef(0);
  const [confirm, setConfirm] = useState<"leave" | "submit">();
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [problems, setProblems] = useState<DraftProblem[]>([]);
  const [submitted, setSubmitted] = useState(false);
  const form = useRef<HTMLDivElement>(null);
  const editable = catalog.canCreate && (record?.editable ?? true);
  const counts = new Map<EditorTab, number>();
  for (const issue of problems) counts.set(issue.tab, (counts.get(issue.tab) ?? 0) + 1);
  const update: TabProps["update"] = change => {
    if (!editable || busy) return;
    changed.current++;
    setDraft(d => ({ ...d, ...(typeof change === "function" ? change(d) : change) }));
    setDirty(true); setNotice(""); setProblems([]); setError("");
  };
  const shared = { draft: { ...draft, images }, update, problems };
  const guide = <Guide kind={kind} form={form} choices={catalog.canUpload ? withCover : withoutCover}
    onStep={setTour} action={() => null} />;
  const leave = () => dirty ? setConfirm("leave") : back();
  function move(next: EditorTab) {
    setSelected(next);
    window.scrollTo(0, 0);
  }

  async function upload(file: File, primary: boolean) {
    if (busy || !editable) return;
    setBusy(true); setNotice("이미지를 확인하고 있어요."); setError("");
    try {
      if (file.size > 2097152 || !["image/jpeg","image/png","image/webp"].includes(file.type)) throw Error("invalid_image");
      const bytes = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).split(",")[1]);
        reader.onerror = () => reject(Error("invalid_image"));
        reader.readAsDataURL(file);
      });
      const result = await api<{coverId: string}>("/studio/covers", { bytes });
      update(d => ({ images: appendImage(d.images, result.coverId, primary) }));
      setNotice("이미지를 확인했어요. 작품에 반영하려면 저장해 주세요.");
    } catch (e) { setError(e instanceof Error && e.message === "consent_required"
      ? "마이에서 이미지 전송 동의를 확인해 주세요." : explain(e)); setNotice(""); }
    finally { setBusy(false); }
  }
  function validate(publish: boolean) {
    const checked = checkDraft(draft, { publish: false });
    const issues = !checked.ok ? checked.problems : publish ? publishRequirements(checked.data)
      .filter(issue => issue.field !== "image" || catalog.canUpload) : [];
    if (!issues.length) return true;
    setProblems(issues);
    setError(issues[0].message);
    const first = issues[0];
    const section = simple && simpleSection(first);
    if (!section) setSimple(false);
    if (first.tab === "start") setScene(first.index ?? 0);
    if (first.field === "game") setExpanded(true);
    move(section || first.tab);
    const target = problemTarget(first, draft);
    if (target) requestAnimationFrame(() => {
      document.getElementById(target)?.scrollIntoView({ block: "center" });
    });
    return false;
  }
  async function save(publish: boolean) {
    if (busy || !editable || !validate(publish)) return;
    setBusy(true); setError(""); setNotice("저장 중이에요.");
    try {
      const version = changed.current;
      const data = studioData(draft, record?.data.nonCommercial);
      const result = await api<{ rev: number }>("/studio/drafts/" + id, { rev, data, visibility: draft.visibility }, "PUT");
      setRev(result.rev);
      if (version !== changed.current) {
        setNotice("저장 도중 변경된 내용이 있어요. 다시 저장해 주세요.");
        return;
      }
      setDirty(false);
      if (publish) {
        await api("/studio/submissions", { draftId: id, rev: result.rev, visibility: draft.visibility });
        setSubmitted(true); window.scrollTo(0, 0);
      } else setNotice("임시 저장했어요.");
    } catch (e) { setError(explain(e)); setNotice(""); }
    finally { setBusy(false); }
  }
  if (submitted) return <section className="grid gap-4 py-10"><h1 className="text-xl font-bold">검토를 요청했어요</h1>
    <p>승인이 끝나면 선택한 범위에 맞춰 작품이 공개돼요.</p><Button data-back onClick={back}>내 작품</Button></section>;
  const cover = catalog.canUpload && <StudioImages {...shared} upload={upload} primary />;
  const next = simple ? "other" : tabs[tabs.indexOf(tab) + 1];
  const controls = <div className="space-y-5">
    <p className="rounded-xl bg-accent p-3 text-sm">전체 이용가 작품만 등록할 수 있어요. 검토를 통과한 작품만 공개돼요.</p>
    <VisibilityField {...shared} options={visibility} />
    <CategoryField draft={draft} categories={catalog.categories} choose={categoryId => update({ categoryId })} />
    <Tags key={id} {...shared} />
    <ModelField {...shared} models={catalog.models} />
    {!simple && <>
      <OutputConfig value={draft.chatSettings.modelConfig} models={catalog.models} recommendedModel={draft.recommendedModel}
        onChange={modelConfig => update(d => ({ chatSettings: { ...d.chatSettings, modelConfig } }))} />
      <CommandsCard {...shared} allowTemplate={false} />
    </>}
  </div>;
  return <GenerationGuard draft={draft} request={request}>
    <Tabs value={tab} onValueChange={value => move(value as EditorTab)} className="min-w-0 gap-0">
    <div className={top}>
      <div className="flex flex-wrap items-center justify-between gap-1">
        <Back onClick={() => { if (!busy) leave(); }} />
        {editable && kind !== "transfer" && <Button type="button" variant="outline" disabled={busy} onClick={() => save(false)}>임시 저장</Button>}
      </div>
      <div className="flex items-center justify-between gap-2 py-1">
        {kind === "transfer" ? <h1 className="text-lg font-bold">타 플랫폼 작품 이식하기</h1> :
          <EditorMode simple={simple} onChange={mode => {
            if (busy) return;
            setSimple(mode === "simple");
            move(register ? "other" : mode !== "simple" && kind === "game" ? "details" : "profile");
          }} />}
        {guide}
      </div>
      {kind !== "transfer" && (simple ? <div className="flex min-h-8 items-center justify-between text-xs font-semibold">
        <span className="text-primary">{register ? "2 / 2 · 등록 설정" : "1 / 2 · 작품 작성"}</span>
        {register ? <button className="min-h-8" onClick={() => move("profile")}>작성으로 돌아가기</button> :
          <span className="text-muted-foreground">{!editable ? "읽기 전용" : dirty ? "저장 전" : rev ? "저장됨" : "새 작품"}</span>}
      </div> : <EditorTabBar tabs={tabs} active={tab} label={label} problemTabs={counts} />)}
      {notice && <p className="py-1 text-sm font-medium text-primary" role="status">{notice}</p>}
      {error && <p className="py-1 text-sm text-destructive" role="alert">{error}</p>}
    </div>
    <div className="min-w-0 space-y-5 pt-5 pb-10 [&_[data-guide-target]]:ring-2 [&_[data-guide-target]]:ring-primary" ref={form}>
      {editor.imported && !rev && <p className="rounded-xl bg-muted p-3 text-sm leading-relaxed">새 초안에 승인된 글을 옮겼어요. 원작은 그대로예요. 이미지와 그림 코드, 세계관, 공개 범위와 권장 모델은 다시 확인해 주세요.</p>}
      {record?.reason && <p className="text-sm text-destructive">공개 제한 사유 · {record.reason}</p>}
      {kind === "transfer" ? (
        <TransferFields {...shared} refine={mobileTransfer} onDirtyChange={setDirty}
          requestAi={(source, signal) => request("transfer", { source }, signal)} onDone={type => {
            setKind(type); setSimple(false); setDirty(true); setNotice("초안에 옮겼어요. 공개할 내용을 확인한 뒤 저장해 주세요."); move("profile");
          }} />
      ) : <fieldset disabled={!editable || busy} className="min-w-0 space-y-6">
        <StudioPreview api={api} draft={draft} images={images} active={active} canUpload={catalog.canUpload} />
        {simple && !register && <AssistedFields {...shared} active={active} onActiveChange={setScene} imageField={cover}>
          {kind === "game" && <GameSettings {...shared} compact={{ expanded, onChange: setExpanded }} />}
        </AssistedFields>}
        {!simple && <>
          <TabsContent value="profile" className="space-y-5">
            <ProfileFields {...shared} intro={<InputBox count={draft.description.length} max={CHARACTER_DESCRIPTION_MAX}>
              <BoxedTextarea id="character-description" value={draft.description} maxLength={CHARACTER_DESCRIPTION_MAX}
                onChange={event => update({ description: event.target.value })} />
            </InputBox>} />
            {cover}
          </TabsContent>
          <TabsContent value="details"><DetailsFields {...shared} onOpenCast={() => move("cast")} guideline="전체 이용가 제작 기준" allowDesign={false} /></TabsContent>
          <TabsContent value="cast"><CastTab {...shared} /></TabsContent>
          {catalog.canUpload && <TabsContent value="asset"><StudioImages {...shared} upload={upload} /></TabsContent>}
          <TabsContent value="start"><StartTab {...shared} active={active} onActiveChange={setScene} /></TabsContent>
          <TabsContent value="keyword"><KeywordFields {...shared} library={library} characterId={id} /></TabsContent>
        </>}
        <TabsContent value="other">{controls}</TabsContent>
        {editable && <div className="sticky bottom-0 -mx-4 border-t bg-background px-4 py-3">
          {!register ? <Button className="h-12 w-full" onClick={() => move(next)}>다음 · {simple ? "등록 설정" : label(next)}<ArrowRight /></Button> :
            <Button className="h-12 w-full" onClick={() => { if (validate(true)) setConfirm("submit"); }}>검토 요청</Button>}
        </div>}
      </fieldset>}
    </div>
    </Tabs>
    <ConfirmDialog open={confirm === "leave"} onOpenChange={open => { if (!open) setConfirm(undefined); }}
      title="저장하지 않고 나갈까요?" description="저장하지 않은 변경 사항은 사라져요." destructive confirmLabel="나가기" onConfirm={back} />
    <ConfirmDialog open={confirm === "submit"} onOpenChange={open => { if (!open) setConfirm(undefined); }}
      title="작품 검토를 요청할까요?" description={"전체 이용가로 검토를 통과하면 " + (draft.visibility === "link" ? "링크로 들어온 독자에게" : "모든 독자에게") + " 공개돼요."}
      confirmLabel="검토 요청" onConfirm={() => save(true)} />
  </GenerationGuard>;
}

function Tags({ draft, update }: TabProps) {
  const [text, setText] = useState(() => draft.tags.join(", "));
  return <Field label="해시태그" htmlFor="character-tags" required description="쉼표로 구분해 최대 10개까지 입력하세요.">
    <Input id="character-tags" value={text} maxLength={218} placeholder="판타지, 재회" onChange={e => {
      setText(e.target.value);
      update({ tags: e.target.value.split(/[,，]/).map(t => t.trim().replace(/^#/, "")).filter(Boolean) });
    }} />
  </Field>;
}

/** 앱과 주고받는 뒤로 가기. panel은 편집 중인지 알리고, registerBack은 기기의 뒤로 가기를 받을 함수를 맡긴다. */
type Shell = { panel: (open: boolean) => void; registerBack: (fn: () => void) => void };
const LAYER = ':is([role="dialog"],[role="alertdialog"],[role="listbox"],[role="menu"])[data-state="open"]';
/** 창이 열려 있으면 맨 위 창만 닫고, 편집 중이면 화면의 '내 작품' 버튼처럼 저장 여부를 확인한 뒤 나간다. */
function stepBack() {
  if (closeTopDialog()) return;
  if (document.querySelector(LAYER)) document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
  else document.querySelector<HTMLElement>("[data-back]")?.click();
}

function Studio({ api, shell }: { api: Api; shell?: Shell }) {
  const [catalog, setCatalog] = useState<Catalog>();
  const [editor, setEditor] = useState<Editor>();
  const [copy, setCopy] = useState<WebCopy>();
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [reload, setReload] = useState(0);
  const editing = !!(editor || copy);
  useEffect(() => { shell?.panel(editing); }, [shell, editing]);
  useEffect(() => {
    let active = true;
    api<Catalog>("/studio").then(data => { if (active) setCatalog(data); },
      e => { if (active) setError(explain(e)); });
    return () => { active = false; };
  }, [api, reload]);
  function back() {
    setCatalog(undefined); setEditor(undefined); setCopy(undefined); setError("");
    setReload(n => n + 1);
    window.scrollTo(0, 0);
  }
  if (!catalog) return error ? <div role="alert">{error} <Button onClick={back}>다시 불러오기</Button></div> :
    <p role="status" className="flex items-center gap-2 py-6"><Loader2 className="size-4 animate-spin" />작품을 불러오고 있어요.</p>;
  if (editor) return <Edit editor={editor} api={api} catalog={catalog} back={back} />;
  if (copy) return <CopyEditor item={copy} api={api} back={back} />;

  async function resume(id: string) {
    if (loading) return;
    setLoading(true); setError("");
    try {
      const record = await api<StudioRecord>("/studio/drafts/" + id);
      setEditor({ id, record, kind: record.data.game ? "game" : "character" });
      window.scrollTo(0, 0);
    } catch (e) { setError(explain(e)); }
    finally { setLoading(false); }
  }
  async function fromWork(item: WebCopy) {
    if (loading) return;
    setLoading(true); setError("");
    try {
      const { data } = await api<Pick<StudioRecord, "data">>("/studio/import/" + item.id);
      const id = crypto.randomUUID();
      setEditor({ kind: data.game ? "game" : "character", id, imported: true,
        record: { draftId: id, rev: 0, editable: true, data, visibility: "link" } });
    } catch {
      setError("승인된 원고를 옮길 수 없어요. 본인확인과 최신 검토 결과, 지원하는 서식을 확인해 주세요.");
    } finally {
      window.scrollTo(0, 0);
      setLoading(false);
    }
  }
  function start(kind: CreationType) {
    if (!catalog?.canCreate || loading) return;
    setEditor({ id: crypto.randomUUID(), kind }); window.scrollTo(0, 0);
  }
  return <div className="space-y-6 py-6">
    <div>
      <CreationChoices onChoose={start} disabled={!catalog.canCreate || loading}
        guide={<Guide choices={catalog.canUpload ? withCover : withoutCover} action={kind => (
          <button type="button" disabled={!catalog.canCreate || loading} onClick={() => start(kind)}
            className="min-h-10 border-t pt-3 text-center font-semibold text-primary disabled:opacity-50">{CREATION_LABELS[kind]}</button>
        )} />} />
      <p className="mt-4 text-sm text-muted-foreground">{catalog.canCreate
        ? "전체 이용가 작품만 만들 수 있어요. 검토가 끝난 뒤 공개돼요."
        : "제작을 시작하려면 연령과 제작자 본인확인을 마쳐 주세요."}</p>
    </div>
    {error && <p role="alert" className="text-destructive">{error}</p>}
    <section className="grid gap-2">
      <h2 className="mb-1 text-xl font-bold">내 작품</h2>
      {!catalog.items.length && <p className="text-sm text-muted-foreground">임시 저장한 작품을 여기서 이어 쓸 수 있어요.</p>}
      {catalog.items.map(item => <button key={item.draftId} type="button" className={row} disabled={loading} onClick={() => resume(item.draftId)}>
        <FileText className="size-5 shrink-0 text-primary" aria-hidden />
        <span className="grid min-w-0 flex-1 gap-1">
          <strong className="truncate">{item.name || "제목 없는 작품"}</strong>
          <span className="text-xs text-muted-foreground">{item.type === "game" ? "채팅 게임" : "캐릭터챗"} · {status[item.status] ?? "확인 중"}</span>
        </span>
        <ChevronRight className="size-4" aria-hidden />
      </button>)}
    </section>
    {!!catalog.webItems?.length && <section className="grid gap-2">
      <h2 className="mb-1 text-xl font-bold">웹에서 만든 작품</h2>
      <p className="mb-2 text-sm leading-relaxed text-muted-foreground">기존 작품의 소개를 수정하거나, 승인된 글을 새 작품에 가져올 수 있어요. 이미지와 연결된 세계관, 별도 서식은 복사되지 않아요.</p>
      {catalog.webItems.map(item => <article key={item.id} className="grid gap-3 rounded-xl border bg-card p-4">
        <h3 className="font-bold">{item.name}</h3>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" disabled={loading} onClick={() => { setCopy(item); window.scrollTo(0, 0); }}>소개 수정</Button>
          <Button type="button" variant="secondary" disabled={loading} onClick={() => fromWork(item)}>새 초안으로 가져오기</Button>
        </div>
      </article>)}
    </section>}
  </div>;
}

export function openStudio(root: HTMLElement, api: Api, signal: AbortSignal, shell?: Shell) {
  if (signal.aborted) return;
  shell?.registerBack(stepBack);
  root.dataset.surface = "studio";
  const page = document.createElement("div");
  page.className = "mx-auto max-w-2xl px-4";
  root.replaceChildren(page);
  const view = createRoot(page);
  signal.addEventListener("abort", () => view.unmount(), { once: true });
  const nonce = document.querySelector<HTMLScriptElement>('script[src="/m/shared.js"]')?.nonce;
  view.render(<SelectStyleNonce value={nonce}><Studio api={api} shell={shell} /><Notices /></SelectStyleNonce>);
}
