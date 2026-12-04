"use client";

import { useCallback, useEffect, useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertCircle, Loader2, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { deleteMyWorld, saveMyWorld } from "@/app/(main)/my/worlds/actions";
import { ConfirmDialog } from "@/components/character-editor/confirm-dialog";
import { BoxedTextarea, boxedInputClass, Field, InfoBox, InputBox } from "@/components/character-editor/field";
import { KeywordTab } from "@/components/character-editor/keyword-tab";
import type { DraftUpdate } from "@/components/character-editor/types";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { emptyDraft, type DraftKeywordBook, type DraftProblem } from "@/lib/validation/character";
import {
  checkWorldInput,
  reviewedOnWorldChange,
  storedWorldBooks,
  worldContentChanged,
  WORLD_NAME_MAX,
  WORLD_PROMPT_MAX,
  type LinkedWork,
  type WorldDetail,
} from "@/lib/worlds/shared";

/*
 * 세계관 편집: 이름 · 세계관 설정(5,000자) · 세계관 로어북 · 연결한 작품 · 삭제.
 * 내 세계관 화면(/my/worlds)과 캐릭터 제작 화면의 「세계관 연결」 대화상자가 함께 쓴다.
 * 로어북은 작품 로어북 편집기(KeywordTab scope="world")를 그대로 쓴다.
 */

type Form = { name: string; prompt: string; keywordBooks: DraftKeywordBook[] };

/** 로어북 편집기(KeywordTab)는 작품 초안을 받으므로, 로어북만 채운 빈 초안을 넘긴다 */
const LORE_BASE = emptyDraft();

const PROMPT_PLACEHOLDER =
  "여러 작품이 함께 쓰는 배경을 적어 주세요.\n\n예) 시대와 장소, 세력과 규칙, 능력 체계, 공통으로 등장하는 인물·사건, 금기와 말투 같은 세계의 약속";
const PLACEHOLDER_TIP = "{{char}}는 연결한 작품의 캐릭터 이름으로, {{user}}는 이용자의 이름으로 바뀌어요.";

function formOf(world: WorldDetail | null): Form {
  return world ? { name: world.name, prompt: world.prompt, keywordBooks: world.keywordBooks } : { name: "", prompt: "", keywordBooks: [] };
}

const sameForm = (a: Form, b: Form) => a.name === b.name && a.prompt === b.prompt && JSON.stringify(a.keywordBooks) === JSON.stringify(b.keywordBooks);

const WORK_STATE: Record<string, { label: string; className: string }> = {
  public: { label: "공개", className: "bg-emerald-500/15 text-emerald-400" },
  private: { label: "비공개", className: "bg-zinc-500/20 text-zinc-300" },
  link: { label: "링크 공개", className: "bg-sky-500/15 text-sky-400" },
};

export function WorldEditor({
  world,
  onSaved,
  onDeleted,
  onDirtyChange,
  compact,
}: {
  /** 고칠 세계관. 없으면 새로 만든다 */
  world: WorldDetail | null;
  onSaved?: (world: WorldDetail, created: boolean) => void;
  onDeleted?: (id: string) => void;
  onDirtyChange?: (dirty: boolean) => void;
  /** 대화상자 안: 연결한 작품을 새 탭으로 연다 */
  compact?: boolean;
}) {
  const [saved, setSaved] = useState(world);
  const [form, setForm] = useState<Form>(() => formOf(world));
  const [problems, setProblems] = useState<DraftProblem[]>([]);
  const [attempted, setAttempted] = useState(false);
  const [confirmSave, setConfirmSave] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [saving, startSaving] = useTransition();
  const [deleting, startDeleting] = useTransition();
  const busy = saving || deleting;

  const dirty = !sameForm(form, formOf(saved));
  useEffect(() => onDirtyChange?.(dirty), [dirty, onDirtyChange]);

  // 저장하지 않은 내용이 있으면 탭을 닫거나 새로 고칠 때 한 번 묻는다.
  useEffect(() => {
    if (!dirty) return;
    const handler = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [dirty]);

  const loreDraft = useMemo(() => ({ ...LORE_BASE, keywordBooks: form.keywordBooks }), [form.keywordBooks]);
  const updateLore = useCallback((update: DraftUpdate) => {
    setForm((prev) => {
      const patch = typeof update === "function" ? update({ ...LORE_BASE, keywordBooks: prev.keywordBooks }) : update;
      return patch.keywordBooks ? { ...prev, keywordBooks: patch.keywordBooks } : prev;
    });
    // 표시해 둔 문제는 항목 순서 기준이라, 로어북을 고치면 지운다(다시 저장하면 새로 검사한다).
    setProblems((prev) => (prev.some((p) => p.tab === "keyword") ? prev.filter((p) => p.tab !== "keyword") : prev));
  }, []);

  /** 이름·설정 글을 고치면 그 칸의 지난 검사 문구는 지운다 (다시 저장하면 새로 검사한다) */
  function setText(patch: Partial<Pick<Form, "name" | "prompt">>) {
    setForm((prev) => ({ ...prev, ...patch }));
    setProblems((prev) => (prev.some((p) => p.tab !== "keyword") ? prev.filter((p) => p.tab === "keyword") : prev));
  }

  const linked = saved?.linked ?? [];
  /** 세계관이 바뀌면 다시 심사받는 작품 (공개·링크 공개로 등록한 작품) */
  const reviewed = linked.filter(reviewedOnWorldChange);

  const nameInvalid = attempted && !form.name.trim();
  const messages = [...new Set(problems.filter((p) => p.tab !== "keyword").map((p) => p.message))];
  const loreProblems = problems.filter((p) => p.tab === "keyword");

  function submit() {
    setAttempted(true);
    const checked = checkWorldInput(form);
    if (!checked.ok) {
      setProblems(checked.problems);
      toast.error(checked.message);
      return;
    }
    setProblems([]);
    // 공개 중인 작품에 연결한 세계관의 내용을 바꾸면 그 작품이 다시 심사를 받는다. 저장 전에 알린다.
    const changed =
      saved &&
      worldContentChanged(
        { name: saved.name, prompt: saved.prompt, keywordBooks: storedWorldBooks(saved.keywordBooks) },
        { name: checked.data.name, prompt: checked.data.prompt, keywordBooks: storedWorldBooks(checked.data.keywordBooks) },
      );
    if (changed && reviewed.length > 0) setConfirmSave(true);
    else save();
  }

  function save() {
    startSaving(async () => {
      const result = await saveMyWorld(form, saved?.id);
      if (!result.ok) {
        if (result.problems) setProblems(result.problems);
        toast.error(result.error);
        return;
      }
      const { world: next, reviewing } = result.data;
      const created = !saved;
      setSaved(next);
      setForm(formOf(next));
      setAttempted(false);
      toast.success(
        created
          ? "세계관을 만들었어요"
          : reviewing > 0
            ? `세계관을 저장했어요. 공개 작품 ${reviewing}개는 심사가 끝나면 다시 공개돼요`
            : "세계관을 저장했어요",
      );
      onSaved?.(next, created);
    });
  }

  function remove() {
    if (!saved) return;
    const id = saved.id;
    startDeleting(async () => {
      const result = await deleteMyWorld(id);
      if (!result.ok) return void toast.error(result.error);
      const { unlinked, reviewing } = result.data;
      toast.success(
        unlinked > 0
          ? `세계관을 삭제했어요. 작품 ${unlinked}개의 연결이 풀렸어요${reviewing > 0 ? ` (공개 작품 ${reviewing}개 다시 심사)` : ""}`
          : "세계관을 삭제했어요",
      );
      onDirtyChange?.(false);
      onDeleted?.(id);
    });
  }

  return (
    <div className="flex flex-col gap-6">
      <Field label="세계관 이름" htmlFor="world-name" required description="내 세계관 목록과 작품의 「세계관 연결」에 보여요. AI에게는 세계관 설정의 제목으로 전달돼요">
        <InputBox count={form.name.length} max={WORLD_NAME_MAX} invalid={nameInvalid}>
          <input
            id="world-name"
            value={form.name}
            maxLength={Math.max(WORLD_NAME_MAX, form.name.length)}
            onChange={(e) => setText({ name: e.target.value })}
            placeholder="예) 아스테리아 대륙"
            aria-invalid={nameInvalid || undefined}
            className={boxedInputClass()}
          />
        </InputBox>
      </Field>

      <Field
        label="세계관 설정"
        htmlFor="world-prompt"
        info={PLACEHOLDER_TIP}
        description={`연결한 모든 작품의 프롬프트 앞에 함께 들어가요. 작품의 프롬프트 글자 수와 따로 ${WORLD_PROMPT_MAX.toLocaleString()}자까지 쓸 수 있어요`}
      >
        <InputBox count={form.prompt.length} max={WORLD_PROMPT_MAX}>
          <BoxedTextarea
            id="world-prompt"
            value={form.prompt}
            maxLength={Math.max(WORLD_PROMPT_MAX, form.prompt.length)}
            onChange={(e) => setText({ prompt: e.target.value })}
            placeholder={PROMPT_PLACEHOLDER}
            aria-invalid={form.prompt.length > WORLD_PROMPT_MAX || undefined}
            className="max-h-[50vh] min-h-48 overflow-y-auto"
          />
        </InputBox>
      </Field>

      <KeywordTab scope="world" draft={loreDraft} update={updateLore} problems={loreProblems} />

      {saved && <LinkedWorks linked={linked} newTab={compact} />}

      <InfoBox>
        세계관을 저장하면 연결한 모든 작품의 다음 답변부터 바로 반영돼요. 공개·링크 공개로 등록한 작품에 연결한 세계관의 내용을 바꾸거나
        세계관을 삭제하면, 작품을 수정 등록할 때처럼 그 작품이 다시 심사를 받아요. 세계관 설정과 로어북은 이용자에게 공개되지 않아요.
      </InfoBox>

      {messages.length > 0 && (
        <ul className="flex flex-col gap-1 rounded-xl border border-destructive/40 bg-destructive/10 px-3.5 py-3 text-xs text-destructive">
          {messages.map((m) => (
            <li key={m} className="flex gap-1.5">
              <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
              {m}
            </li>
          ))}
        </ul>
      )}

      <div className="flex items-center justify-between gap-2">
        {saved ? (
          <Button type="button" variant="ghost" onClick={() => setConfirmDelete(true)} disabled={busy} className="text-destructive hover:text-destructive">
            {deleting ? <Loader2 className="animate-spin" /> : <Trash2 />}
            세계관 삭제
          </Button>
        ) : (
          <span />
        )}
        <Button
          type="button"
          onClick={submit}
          disabled={busy || (Boolean(saved) && !dirty)}
          className="bg-brand h-10 min-w-24 rounded-xl px-4 font-semibold text-white hover:brightness-110"
        >
          {saving && <Loader2 className="animate-spin" />}
          {saved ? "저장" : "세계관 만들기"}
        </Button>
      </div>

      <ConfirmDialog
        open={confirmSave}
        onOpenChange={setConfirmSave}
        title="연결한 공개 작품이 다시 심사를 받아요"
        description={`이 세계관을 연결한 공개·링크 공개 작품 ${reviewed.length}개가 바뀐 내용으로 다시 심사를 받아요. 심사가 끝날 때까지 다른 사람에게는 보이지 않아요.`}
        confirmLabel="저장"
        onConfirm={save}
      />
      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title="세계관을 삭제할까요?"
        description={
          linked.length > 0
            ? `작품 ${linked.length}개에서 연결이 풀리고, 이 세계관의 설정과 로어북이 더는 적용되지 않아요.${
                reviewed.length > 0 ? ` 그중 공개·링크 공개 작품 ${reviewed.length}개는 다시 심사를 받아요.` : ""
              } 삭제한 세계관은 되돌릴 수 없어요.`
            : "연결한 작품이 없어요. 삭제한 세계관은 되돌릴 수 없어요."
        }
        confirmLabel="삭제"
        destructive
        onConfirm={remove}
      />
    </div>
  );
}

function LinkedWorks({ linked, newTab }: { linked: LinkedWork[]; newTab?: boolean }) {
  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-[15px] font-semibold">연결한 작품</h2>
        <span className="text-xs tabular-nums text-muted-foreground">{linked.length}개</span>
      </div>
      {linked.length === 0 ? (
        <p className="rounded-xl border border-dashed px-4 py-6 text-center text-xs leading-relaxed text-muted-foreground">
          아직 연결한 작품이 없어요. 캐릭터 제작 화면의 「캐릭터 설정」 탭에서 이 세계관을 연결해 주세요.
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {linked.map((work) => {
            const name = work.name.trim() || "이름 없는 캐릭터";
            const draft = work.status !== "published";
            const state = WORK_STATE[work.visibility];
            return (
              <li key={work.id}>
                <Link
                  href={`/character/${work.id}/edit?tab=details`}
                  prefetch={false}
                  {...(newTab ? { target: "_blank", rel: "noreferrer" } : {})}
                  className="flex items-center gap-3 rounded-xl border border-border/70 bg-card/60 p-2.5 transition-colors hover:bg-accent/50"
                >
                  <span className="relative size-11 shrink-0 overflow-hidden rounded-lg bg-muted">
                    {work.imageUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={work.imageUrl} alt="" loading="lazy" className="size-full object-cover" />
                    ) : (
                      <span className="flex size-full items-center justify-center text-sm font-bold text-muted-foreground">{name.slice(0, 1)}</span>
                    )}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-sm font-medium">{name}</span>
                  <span className="flex shrink-0 items-center gap-1">
                    {draft ? (
                      <Badge className="bg-amber-500/15 text-amber-400">임시 저장</Badge>
                    ) : (
                      state && <Badge className={state.className}>{state.label}</Badge>
                    )}
                    {!draft && work.reviewStatus === "pending" && <Badge className="bg-amber-500/15 text-amber-400">심사 중</Badge>}
                    {!draft && work.reviewStatus === "rejected" && <Badge className="bg-destructive/15 text-destructive">반려됨</Badge>}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function Badge({ className, children }: { className: string; children: string }) {
  return <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-semibold", className)}>{children}</span>;
}

/** 내 세계관 화면(/my/worlds/new · /my/worlds/[id])의 편집기. 만들면 그 세계관 주소로, 지우면 목록으로 옮긴다 */
export function WorldEditorScreen({ world }: { world: WorldDetail | null }) {
  const router = useRouter();
  return (
    <WorldEditor
      world={world}
      onSaved={(next, created) => {
        if (created) router.replace(`/my/worlds/${next.id}`);
      }}
      onDeleted={() => router.replace("/my/worlds")}
    />
  );
}
