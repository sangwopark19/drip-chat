import { createRoot } from "react-dom/client";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, ChevronRight, FileText, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { CreationChoices } from "@/components/character-editor/creation-choices";
import { Guide } from "@/components/character-editor/guide";
import { EditorMode } from "@/components/character-editor/editor-mode";
import { ConfirmDialog } from "@/components/character-editor/confirm-dialog";
import { GameSettings } from "@/components/character-editor/game-settings";
import { SimpleFields } from "@/components/character-editor/simple-fields";
import { TransferFields } from "@/components/character-editor/transfer-fields";
import { CategoryField, ModelField, VisibilityField, VISIBILITY_OPTIONS } from "@/components/character-editor/registration-fields";
import { Field } from "@/components/character-editor/field";
import type { TabProps } from "@/components/character-editor/types";
import { CREATION_LABELS, type CreationType } from "@/lib/creation";
import { checkDraft, publishRequirements, type DraftProblem } from "@/lib/validation/character";
import { mobileTransfer, studioData, studioDraft, studioSteps, type Catalog, type StudioRecord, type WebCopy } from "./studio-data";

type Api = <T>(path: string, body?: unknown, method?: string) => Promise<T>;
type Editor = { kind: CreationType; id: string; record?: StudioRecord };
type Settings = { api: Api; catalog: Catalog; back: () => void };

const status: Record<string, string> = {
  draft: "임시 저장", pending: "검토 중", approved: "승인", rejected: "반려", limited: "공개 제한", stale: "다시 검토 필요",
};
const messages: Record<string, string> = {
  unchanged: "수정한 내용이 없어요.", stale: "다른 곳에서 수정했어요. 목록에서 최신 내용을 다시 열어 주세요.",
  unavailable: "이 작품은 지금 열 수 없어요.", identity_required: "제작자 본인확인이 필요해요.", age_required: "먼저 연령을 확인해 주세요.",
  unsafe_input: "일반 작품에 적합한 내용인지 확인하고 외부 링크와 연락처를 빼 주세요.",
  invalid_image: "한 변이 160픽셀 이상인 2MB 이하의 JPG, PNG, WebP 사진을 골라 주세요.",
  consent_required: "마이에서 이미지 전송 동의를 확인해 주세요.", image_not_approved: "일반 작품 표지로 쓸 수 있는 사진을 골라 주세요.",
  invalid_input: "작품 정보와 첫 장면, 태그, 등록 설정을 확인해 주세요.",
};
function explain(error: unknown) {
  return (error instanceof Error && messages[error.message]) || "연결을 확인한 뒤 다시 시도해 주세요.";
}

function guides(upload: boolean) {
  return { character: studioSteps("character", upload), game: studioSteps("game", upload), transfer: studioSteps("transfer", upload) };
}
const withCover = guides(true), withoutCover = guides(false);
const visibility = VISIBILITY_OPTIONS.filter(option => option.value !== "private");
const top = "sticky top-0 z-20 -mx-4 border-b bg-background px-4 py-2";
const row = "flex w-full items-center gap-3 rounded-xl border bg-card p-4 text-left";
function Cover({ id }: { id: string }) {
  const image = useRef<HTMLImageElement>(null);
  useEffect(() => {
    if (image.current) (window as Window & { loadCover?: (image: HTMLImageElement, path: string) => void })
      .loadCover?.(image.current, "/studio/covers/" + id);
  }, [id]);
  // 승인된 표지를 앱 인증 헤더와 함께 받아 blob URL을 붙인다.
  // eslint-disable-next-line @next/next/no-img-element
  return <img key={id} ref={image} alt="표지 미리보기" width={120} height={160} className="rounded-xl" />;
}

function Back({ onClick }: { onClick: () => void }) {
  return <Button variant="ghost" className="-ml-2 h-10" onClick={onClick}><ArrowLeft />내 작품</Button>;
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
  const [coverId, setCover] = useState(record?.data.coverId);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [simple, setSimple] = useState(true);
  const [expanded, setExpanded] = useState(false);
  const [registration, setRegistration] = useState(false);
  const [tour, setTour] = useState<string>();
  const [confirm, setConfirm] = useState<"leave" | "submit">();
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [problems, setProblems] = useState<DraftProblem[]>([]);
  const [submitted, setSubmitted] = useState(false);
  const form = useRef<HTMLDivElement>(null);
  const editable = catalog.canCreate && (record?.editable ?? true);
  const register = tour ? tour === "character-visibility" : registration;
  const update: TabProps["update"] = change => {
    if (!editable || busy) return;
    setDraft(d => ({ ...d, ...(typeof change === "function" ? change(d) : change) }));
    setDirty(true); setNotice(""); setProblems([]); setError("");
  };
  const shared = { draft, update, problems };
  const guide = <Guide kind={kind} form={form} choices={catalog.canUpload ? withCover : withoutCover}
    onStep={step => setTour(step?.target)} action={() => null} />;
  const leave = () => dirty ? setConfirm("leave") : back();
  function move(next: boolean) {
    setRegistration(next);
    window.scrollTo(0, 0);
  }

  async function upload(file: File) {
    setBusy(true); setNotice("표지를 확인하고 있어요."); setError("");
    try {
      if (file.size > 2097152 || !["image/jpeg","image/png","image/webp"].includes(file.type)) throw Error("invalid_image");
      const bytes = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).split(",")[1]);
        reader.onerror = () => reject(Error("invalid_image"));
        reader.readAsDataURL(file);
      });
      const result = await api<{coverId: string}>("/studio/covers", { bytes });
      setCover(result.coverId); setDirty(true);
      setNotice("표지를 확인했어요. 작품에 반영하려면 저장해 주세요.");
    } catch (e) { setError(explain(e)); setNotice(""); }
    finally { setBusy(false); }
  }
  function validate(publish: boolean) {
    const checked = checkDraft(draft, { publish: false });
    const issues = !checked.ok ? checked.problems : publish ? publishRequirements(checked.data)
      .filter(issue => issue.field !== "image" || (catalog.canUpload && !coverId)) : [];
    if (!issues.length) return true;
    setProblems(issues);
    setError(issues[0].message);
    move(issues[0].tab === "other");
    return false;
  }
  async function save(publish: boolean) {
    if (busy || !editable || !validate(publish)) return;
    setBusy(true); setError(""); setNotice("저장 중이에요.");
    try {
      const data = studioData(draft, coverId);
      const result = await api<{ rev: number }>("/studio/drafts/" + id, { rev, data, visibility: draft.visibility }, "PUT");
      setRev(result.rev); setDirty(false);
      if (publish) {
        await api("/studio/submissions", { draftId: id, rev: result.rev, visibility: draft.visibility });
        setSubmitted(true); window.scrollTo(0, 0);
      } else setNotice("임시 저장했어요.");
    } catch (e) { setError(explain(e)); setNotice(""); }
    finally { setBusy(false); }
  }
  if (submitted) return <section className="grid gap-4 py-10"><h1 className="text-xl font-bold">검토를 요청했어요</h1>
    <p>승인이 끝나면 선택한 범위에 맞춰 작품이 공개돼요.</p><Button onClick={back}>내 작품</Button></section>;
  const cover = catalog.canUpload && <div id="character-main-image">
    <Field label="대표 이미지" required description="일반 작품 표지를 선택하면 AI 안전 검사를 거쳐요.">
      {coverId && <Cover id={coverId} />}
      {editable && <Input aria-label="표지 사진 선택" className="h-11" type="file" accept="image/jpeg,image/png,image/webp" onChange={e => {
        const file = e.target.files?.[0]; e.target.value = ""; if (file) void upload(file);
      }} />}
    </Field>
  </div>;
  const controls = <div className="space-y-3">
    <p className="rounded-xl bg-accent p-3 text-sm">전체 이용가 작품만 등록할 수 있어요. 검토를 통과한 작품만 공개돼요.</p>
    <VisibilityField {...shared} options={visibility} />
    <CategoryField draft={draft} categories={catalog.categories} choose={categoryId => update({ categoryId })} />
    <Tags key={id} {...shared} />
    <ModelField {...shared} models={catalog.models} />
  </div>;
  return <>
    <div className={top}>
      <div className="flex items-center justify-between">
        <Back onClick={() => { if (!busy) leave(); }} />
        {editable && kind !== "transfer" && <Button type="button" variant="outline" disabled={busy} onClick={() => save(false)}>임시 저장</Button>}
      </div>
      <div className="flex items-center justify-between gap-3 py-1">
        {kind === "transfer" ? <h1 className="text-lg font-bold">타 플랫폼 작품 이식하기</h1> :
          <EditorMode simple={simple} onChange={mode => { if (!busy) { setSimple(mode === "simple"); move(false); } }} />}
        {guide}
      </div>
      {kind !== "transfer" && <div className="flex min-h-8 items-center justify-between text-xs font-semibold">
        <span className="text-primary">{simple ? (register ? "2 / 2 · 등록 설정" : "1 / 2 · 작품 작성") : CREATION_LABELS[kind]}</span>
        {register && <button className="min-h-8" onClick={() => move(false)}>작성으로 돌아가기</button>}
        {!register && <span className="text-muted-foreground">{!editable ? "읽기 전용" : dirty ? "저장 전" : rev ? "저장됨" : "새 작품"}</span>}
      </div>}
      {notice && <p className="py-1 text-sm font-medium text-primary" role="status">{notice}</p>}
      {error && <p className="py-1 text-sm text-destructive" role="alert">{error}</p>}
    </div>
    <div className="space-y-6 pt-5 pb-10 [&_[data-guide-target]]:ring-2 [&_[data-guide-target]]:ring-primary" ref={form}>
      {record?.reason && <p className="text-sm text-destructive">공개 제한 사유 · {record.reason}</p>}
      {kind === "transfer" ? (
        <TransferFields {...shared} refine={mobileTransfer} onDirtyChange={setDirty} onDone={type => {
          setKind(type); setDirty(true); setNotice("초안에 옮겼어요. 공개할 내용을 확인한 뒤 저장해 주세요."); move(false);
        }} />
      ) : <fieldset disabled={!editable || busy} className="min-w-0 space-y-6">
        {!register && <SimpleFields {...shared} active={0} onActiveChange={() => {}} showSceneTitle={!simple}
          imageField={cover}>
          {kind === "game" && <GameSettings {...shared} compact={simple ? {
            expanded: expanded || Boolean(tour?.startsWith("game-")), onChange: setExpanded,
          } : undefined} />}
        </SimpleFields>}
        {(register || !simple) && controls}
        {editable && <div className="sticky bottom-0 -mx-4 border-t bg-background px-4 py-3">
          {simple && !register ? <Button className="h-12 w-full" onClick={() => move(true)}>다음 · 등록 설정<ArrowRight /></Button> :
            <Button className="h-12 w-full" onClick={() => { if (validate(true)) setConfirm("submit"); }}>검토 요청</Button>}
        </div>}
      </fieldset>}
    </div>
    <ConfirmDialog open={confirm === "leave"} onOpenChange={open => { if (!open) setConfirm(undefined); }}
      title="저장하지 않고 나갈까요?" description="저장하지 않은 변경 사항은 사라져요." destructive confirmLabel="나가기" onConfirm={back} />
    <ConfirmDialog open={confirm === "submit"} onOpenChange={open => { if (!open) setConfirm(undefined); }}
      title="작품 검토를 요청할까요?" description={"전체 이용가로 검토를 통과하면 " + (draft.visibility === "link" ? "링크로 들어온 독자에게" : "모든 독자에게") + " 공개돼요."}
      confirmLabel="검토 요청" onConfirm={() => save(true)} />
  </>;
}

function Tags({ draft, update }: TabProps) {
  const [text, setText] = useState(() => draft.tags.join(", "));
  return <Field label="해시태그" htmlFor="studio-tags" required description="쉼표로 구분해 최대 10개까지 입력하세요.">
    <Input id="studio-tags" value={text} maxLength={218} placeholder="판타지, 재회" onChange={e => {
      setText(e.target.value);
      update({ tags: e.target.value.split(/[,，]/).map(t => t.trim().replace(/^#/, "")).filter(Boolean) });
    }} />
  </Field>;
}

function Studio({ api }: { api: Api }) {
  const [catalog, setCatalog] = useState<Catalog>();
  const [editor, setEditor] = useState<Editor>();
  const [copy, setCopy] = useState<WebCopy>();
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [reload, setReload] = useState(0);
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
      <h2 className="mb-1 text-xl font-bold">기존 작품 소개 수정</h2>
      {catalog.webItems.map(item => <button type="button" key={item.id} disabled={loading} className={row}
        onClick={() => { setCopy(item); window.scrollTo(0, 0); }}>{item.name}<ChevronRight className="ml-auto size-4" /></button>)}
    </section>}
  </div>;
}

export function openStudio(root: HTMLElement, api: Api, signal: AbortSignal) {
  if (signal.aborted) return;
  root.dataset.surface = "studio";
  const page = document.createElement("div");
  page.className = "mx-auto max-w-2xl px-4";
  root.replaceChildren(page);
  const view = createRoot(page);
  signal.addEventListener("abort", () => view.unmount(), { once: true });
  view.render(<Studio api={api} />);
}
