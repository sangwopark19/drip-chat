"use client";

import { useEffect, useMemo, useState, useTransition, type FormEvent, type ReactNode } from "react";
import { AlertTriangle, Loader2, Plus, ShieldAlert, Trash2 } from "lucide-react";
import { toast } from "sonner";
import type { DevNoteItem } from "@/db/schema";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { saveDevNote, saveRoadmapItem, searchFeedbackForNote } from "@/lib/actions/admin-dev-notes";
import {
  blockedInfo,
  DEV_NOTE_KIND_LABEL,
  DEV_NOTE_KINDS,
  DEV_NOTE_LIMITS,
  riskyWords,
  ROADMAP_STATUS_LABEL,
  ROADMAP_STATUSES,
  type RoadmapStatus,
} from "@/lib/dev-notes/shared";
import { FEEDBACK_CATEGORIES } from "@/lib/feedback/options";
import { fromLocalInput, toLocalInput } from "./format";

export type DevNoteDraft = {
  id?: string;
  title: string;
  summary: string;
  items: DevNoteItem[];
  published: boolean;
  /** 공개된 노트의 게시일. 비공개 초안은 null(공개할 때 지금 시각) */
  publishedAt: string | null;
  threadIds: string[];
};

export type FeedbackOption = { id: string; title: string; category: keyof typeof FEEDBACK_CATEGORIES; owner: string; createdAt: string };

const EMPTY: DevNoteDraft = { title: "", summary: "", items: [{ kind: "improve", text: "", requested: true }], published: false, publishedAt: null, threadIds: [] };

/** 쓰기 전에 보는 기준. lib/dev-notes/shared.ts와 같은 내용이다. */
function WritingGuide() {
  return (
    <div className="rounded-xl border border-border/70 bg-muted/40 px-3.5 py-3 text-xs leading-relaxed text-muted-foreground">
      <p className="font-semibold text-foreground">누구나 보는 페이지예요</p>
      <p className="mt-1">
        이용자가 직접 느끼는 변화만 쉬운 말로 적어 주세요. 원가·매출, AI 공급사, 관리자 도구, 결제·정산 내부 처리, 보안 취약점 세부, 개인정보, 의견을 보낸 분의 이름(본인 동의 없이), 확정되지 않은 날짜는 쓰지 않아요.
      </p>
    </div>
  );
}

function Warnings({ text }: { text: string }) {
  const blocked = blockedInfo(text);
  const risky = riskyWords(text);
  if (!blocked.length && !risky.length) return null;
  return (
    <div className="flex flex-col gap-1.5 text-xs">
      {blocked.length > 0 && (
        <p className="flex items-start gap-1.5 rounded-lg bg-destructive/10 px-3 py-2 text-destructive">
          <ShieldAlert className="mt-px size-3.5 shrink-0" />
          {blocked.join("·")}은(는) 저장할 수 없어요. 지워 주세요.
        </p>
      )}
      {risky.length > 0 && (
        <p className="flex items-start gap-1.5 rounded-lg bg-amber-500/10 px-3 py-2 text-amber-700 dark:text-amber-300">
          <AlertTriangle className="mt-px size-3.5 shrink-0" />
          다시 확인해 주세요: {risky.join(", ")}. 이용자에게 보여도 되는 내용인지 살펴봐 주세요.
        </p>
      )}
    </div>
  );
}

/** 개발자 노트 작성·수정 창 */
export function DevNoteEditor({ note, feedback, trigger }: { note?: DevNoteDraft; feedback: FeedbackOption[]; trigger: ReactNode }) {
  const initial = note ?? EMPTY;
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState(initial.title);
  const [summary, setSummary] = useState(initial.summary);
  const [items, setItems] = useState<DevNoteItem[]>(initial.items);
  const [published, setPublished] = useState(initial.published);
  const [publishedAt, setPublishedAt] = useState(toLocalInput(initial.publishedAt));
  const [threadIds, setThreadIds] = useState<Set<string>>(new Set(initial.threadIds));
  const [query, setQuery] = useState("");
  /** 서버 검색으로 찾은 오래된 피드백. 검색어를 지워도 남겨 고른 항목이 목록에서 사라지지 않게 한다. */
  const [found, setFound] = useState<FeedbackOption[]>([]);
  const [pending, startTransition] = useTransition();

  // 최근 목록 밖의 피드백은 서버에서 제목·작성자로 찾는다.
  useEffect(() => {
    const q = query.trim();
    if (!open || !q) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      const result = await searchFeedbackForNote(q);
      if (cancelled || !result.ok) return;
      setFound((prev) => [...prev, ...result.data.filter((r) => !prev.some((p) => p.id === r.id))]);
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, query]);

  const allText = [title, summary, ...items.map((i) => i.text)].join("\n");
  const visibleFeedback = useMemo(() => {
    const all = [...feedback, ...found.filter((f) => !feedback.some((p) => p.id === f.id))];
    const q = query.trim().toLowerCase();
    // 이미 연결한 피드백은 검색어와 상관없이 위에 둬서 언제든 선택을 풀 수 있게 한다.
    const selected = all.filter((f) => threadIds.has(f.id));
    const rest = all.filter((f) => !threadIds.has(f.id) && (!q || `${f.title} ${f.owner}`.toLowerCase().includes(q)));
    return [...selected, ...rest];
  }, [feedback, found, query, threadIds]);

  function reset() {
    setTitle(initial.title);
    setSummary(initial.summary);
    setItems(initial.items);
    setPublished(initial.published);
    setPublishedAt(toLocalInput(initial.publishedAt));
    setThreadIds(new Set(initial.threadIds));
    setQuery("");
  }

  const updateItem = (index: number, patch: Partial<DevNoteItem>) => setItems((prev) => prev.map((item, i) => (i === index ? { ...item, ...patch } : item)));

  function toggleThread(id: string, on: boolean) {
    setThreadIds((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    startTransition(async () => {
      const result = await saveDevNote({
        id: note?.id,
        title,
        summary,
        items: items.filter((i) => i.text.trim()),
        published,
        publishedAt: fromLocalInput(publishedAt),
        threadIds: [...threadIds],
      });
      if (!result.ok) return void toast.error(result.error);
      const { notified, discord } = result.data;
      const description = [
        notified ? `의견을 보낸 ${notified}명에게 반영 알림을 보냈어요.` : "",
        discord === "posted" ? "디스코드 개발자-노트에도 올렸어요." : "",
      ].filter(Boolean).join(" ");
      toast.success(published ? "개발자 노트를 공개했어요" : "비공개로 저장했어요", { description: description || undefined });
      if (discord === "failed") toast.warning("디스코드에 올리지 못했어요", { description: "노트는 저장됐어요. 다시 저장하면 디스코드에 다시 올려요." });
      if (discord === "unconfigured") toast.warning("디스코드 연결 주소가 없어 디스코드에는 올리지 않았어요", { description: "주소를 넣고 다시 배포한 뒤 이 노트를 다시 저장하면 올라가요." });
      setOpen(false);
      if (!note) reset();
    });
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        if (pending) return;
        setOpen(v);
        if (v && note) reset();
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{note?.id ? "개발자 노트 수정" : "새 개발자 노트"}</DialogTitle>
          <DialogDescription>
            공개하면 연결한 피드백 작성자에게 &lsquo;의견이 반영됐어요&rsquo; 알림이 한 번 가고, 디스코드 &lsquo;개발자-노트&rsquo;에도 한 번 올라가요. 공개 뒤 고친 내용은 디스코드에 따라가지 않아요.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={onSubmit} className="flex max-h-[72dvh] flex-col gap-4 overflow-y-auto pr-1">
          <WritingGuide />
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="dev-note-title">제목</Label>
            <Input id="dev-note-title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={DEV_NOTE_LIMITS.title} placeholder="예: 다인캐 제작이 편해졌어요" required />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="dev-note-summary">요약 (선택)</Label>
            <Textarea id="dev-note-summary" value={summary} onChange={(e) => setSummary(e.target.value)} maxLength={DEV_NOTE_LIMITS.summary} rows={2} placeholder="이번에 무엇이 왜 바뀌었는지 한두 문장으로" />
          </div>
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1.5 text-sm font-medium">변경 내용</legend>
            {items.map((item, i) => (
              <div key={i} className="flex flex-wrap items-center gap-2 rounded-xl border border-border/70 p-2 sm:flex-nowrap">
                <Select value={item.kind} onValueChange={(v) => updateItem(i, { kind: v as DevNoteItem["kind"] })}>
                  <SelectTrigger className="w-28 shrink-0" aria-label="종류">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent position="popper">
                    {DEV_NOTE_KINDS.map((k) => (
                      <SelectItem key={k} value={k}>
                        {DEV_NOTE_KIND_LABEL[k]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Input
                  value={item.text}
                  onChange={(e) => updateItem(i, { text: e.target.value })}
                  maxLength={DEV_NOTE_LIMITS.itemText}
                  placeholder="예: 메인 프롬프트를 1만 자까지 쓸 수 있어요"
                  aria-label={`변경 내용 ${i + 1}`}
                  className="min-w-0 flex-1 basis-full sm:basis-auto"
                />
                <label className="flex shrink-0 items-center gap-1.5 text-xs">
                  <Checkbox checked={item.requested} onCheckedChange={(v) => updateItem(i, { requested: v === true })} />
                  의견 반영
                </label>
                <Button type="button" variant="ghost" size="icon-sm" aria-label="이 줄 지우기" disabled={items.length === 1} onClick={() => setItems((prev) => prev.filter((_, j) => j !== i))}>
                  <Trash2 />
                </Button>
              </div>
            ))}
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="self-start"
              disabled={items.length >= DEV_NOTE_LIMITS.items}
              onClick={() => setItems((prev) => [...prev, { kind: "improve", text: "", requested: false }])}
            >
              <Plus /> 줄 추가
            </Button>
          </fieldset>
          <Warnings text={allText} />
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-sm font-medium">반영한 피드백 연결 ({threadIds.size})</legend>
            <p className="text-xs text-muted-foreground">연결한 피드백의 작성자에게만 알림이 가요(노트당 한 번). 공개 페이지에는 작성자가 보이지 않아요. 목록에 없는 오래된 피드백은 검색하면 찾아와요.</p>
            <Input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="제목·작성자 검색" aria-label="피드백 검색" />
            <ul className="max-h-48 divide-y divide-border/60 overflow-y-auto rounded-xl border border-border/70">
              {visibleFeedback.length ? (
                visibleFeedback.map((f) => (
                  <li key={f.id}>
                    <label className="flex cursor-pointer items-start gap-2.5 px-3 py-2 text-sm hover:bg-accent/50">
                      <Checkbox className="mt-0.5" checked={threadIds.has(f.id)} onCheckedChange={(v) => toggleThread(f.id, v === true)} />
                      <span className="min-w-0 flex-1">
                        <span className="line-clamp-1 font-medium">{f.title}</span>
                        <span className="text-xs text-muted-foreground">
                          {FEEDBACK_CATEGORIES[f.category]} · {f.owner} · {new Date(f.createdAt).toLocaleDateString("ko-KR", { timeZone: "Asia/Seoul" })}
                        </span>
                      </span>
                    </label>
                  </li>
                ))
              ) : (
                <li className="px-3 py-4 text-center text-xs text-muted-foreground">연결할 피드백이 없어요</li>
              )}
            </ul>
          </fieldset>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="dev-note-at">게시일</Label>
              <Input id="dev-note-at" type="datetime-local" value={publishedAt} onChange={(e) => setPublishedAt(e.target.value)} />
              <span className="text-[11px] text-muted-foreground">비우면 지금 시각. 예약 게시는 하지 않아요.</span>
            </div>
            <label className="flex items-center justify-between gap-2 self-start rounded-xl border border-border/70 px-3 py-2 text-sm sm:mt-6">
              공개
              <Switch checked={published} onCheckedChange={setPublished} />
            </label>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={pending}>
              취소
            </Button>
            <Button type="submit" disabled={pending || blockedInfo(allText).length > 0}>
              {pending && <Loader2 className="animate-spin" />}
              {published ? "공개 저장" : "비공개 저장"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export type RoadmapDraft = { id?: string; title: string; description: string; status: RoadmapStatus; requested: boolean; visible: boolean; sortOrder: number };

const EMPTY_ROADMAP: RoadmapDraft = { title: "", description: "", status: "reviewing", requested: true, visible: true, sortOrder: 0 };

/** '지금 살펴보고 있어요' 항목 작성·수정 창 */
export function RoadmapEditor({ item, trigger }: { item?: RoadmapDraft; trigger: ReactNode }) {
  const initial = item ?? EMPTY_ROADMAP;
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(initial);
  const [pending, startTransition] = useTransition();
  const set = (patch: Partial<RoadmapDraft>) => setDraft((prev) => ({ ...prev, ...patch }));

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    startTransition(async () => {
      const result = await saveRoadmapItem({ ...draft, id: item?.id });
      if (!result.ok) return void toast.error(result.error);
      toast.success(item?.id ? "항목을 수정했어요" : "항목을 추가했어요");
      setOpen(false);
      if (!item) setDraft(EMPTY_ROADMAP);
    });
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        if (pending) return;
        setOpen(v);
        if (v && item) setDraft(initial);
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{item?.id ? "살펴보는 항목 수정" : "살펴보는 항목 추가"}</DialogTitle>
          <DialogDescription>날짜는 적지 않아요. 반영하면 개발자 노트를 쓰고 이 항목은 숨기거나 지워 주세요.</DialogDescription>
        </DialogHeader>
        <form onSubmit={onSubmit} className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="roadmap-title">제목</Label>
            <Input id="roadmap-title" value={draft.title} onChange={(e) => set({ title: e.target.value })} maxLength={DEV_NOTE_LIMITS.roadmapTitle} required />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="roadmap-description">설명 (선택)</Label>
            <Textarea id="roadmap-description" value={draft.description} onChange={(e) => set({ description: e.target.value })} maxLength={DEV_NOTE_LIMITS.roadmapDescription} rows={2} />
          </div>
          <Warnings text={`${draft.title}\n${draft.description}`} />
          <div className="grid gap-3 sm:grid-cols-[10rem_1fr]">
            <div className="flex flex-col gap-1.5">
              <Label>상태</Label>
              <Select value={draft.status} onValueChange={(v) => set({ status: v as RoadmapStatus })}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent position="popper">
                  {ROADMAP_STATUSES.map((s) => (
                    <SelectItem key={s} value={s}>
                      {ROADMAP_STATUS_LABEL[s]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="roadmap-order">정렬 순서</Label>
              <Input id="roadmap-order" type="number" value={draft.sortOrder} onChange={(e) => set({ sortOrder: Math.trunc(Number(e.target.value) || 0) })} />
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex items-center justify-between gap-2 rounded-xl border border-border/70 px-3 py-2 text-sm">
              의견에서 나온 항목
              <Switch checked={draft.requested} onCheckedChange={(v) => set({ requested: v })} />
            </label>
            <label className="flex items-center justify-between gap-2 rounded-xl border border-border/70 px-3 py-2 text-sm">
              공개
              <Switch checked={draft.visible} onCheckedChange={(v) => set({ visible: v })} />
            </label>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={pending}>
              취소
            </Button>
            <Button type="submit" disabled={pending || blockedInfo(`${draft.title}\n${draft.description}`).length > 0}>
              {pending && <Loader2 className="animate-spin" />}
              저장
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
