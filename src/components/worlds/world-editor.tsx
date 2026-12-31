"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { unstable_rethrow, useRouter } from "next/navigation";
import { AlertCircle, Clock, Loader2, RotateCw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { deleteMyWorld, getWorldDetail, retryWorldReview, saveMyWorld } from "@/app/(main)/my/worlds/actions";
import { ConfirmDialog } from "@/components/character-editor/confirm-dialog";
import { BoxedTextarea, boxedInputClass, Field, InfoBox, InputBox } from "@/components/character-editor/field";
import { KeywordTab } from "@/components/character-editor/keyword-tab";
import { LeaveDialog } from "@/components/character-editor/leave-dialog";
import type { DraftUpdate } from "@/components/character-editor/types";
import { PageStyle } from "@/components/layout/page-style";
import { useLeaveGuard } from "@/components/layout/use-leave-guard";
import { workStatus } from "@/components/my-characters/options";
import { WorkStatusLabel } from "@/components/my-characters/work-status";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { emptyDraft, type DraftKeywordBook, type DraftProblem } from "@/lib/validation/character";
import { checkWorldInput, sharesWorldPublicly, WORLD_NAME_MAX, WORLD_PROMPT_MAX, type LinkedWork, type WorldDetail } from "@/lib/worlds/shared";
import { WorldPrivacyNote } from "./world-privacy";
import { useWorldReviewResult } from "./use-world-review";

/*
 * 세계관 편집: 이름 · 세계관 설정(5,000자) · 세계관 로어북 · 연결한 작품 · 삭제.
 * 내 세계관 화면(/my/worlds)과 캐릭터 제작 화면의 「세계관 연결」 대화상자가 함께 쓴다.
 * 로어북은 작품 로어북 편집기(KeywordTab scope="world")를 그대로 쓴다.
 *
 * 공개 작품에 연결한 세계관은 고친 내용이 세계관 심사를 통과한 뒤에 독자 대화에 쓰인다(lib/worlds/review.ts).
 * 저장해도 연결한 작품은 그대로 공개돼 있으므로 저장 전에 따로 묻지 않고, 심사 상태를 화면에 보여 준다.
 */

type Form = { name: string; prompt: string; keywordBooks: DraftKeywordBook[] };

/** 로어북 편집기(KeywordTab)는 작품 초안을 받으므로, 로어북만 채운 빈 초안을 넘긴다 */
const LORE_BASE = emptyDraft();

const PROMPT_PLACEHOLDER =
  "여러 작품이 함께 쓰는 배경을 적어 주세요.\n\n예) 시대와 장소, 세력과 규칙, 능력 체계, 공통으로 등장하는 인물·사건, 금기와 말투 같은 세계의 약속";
const SAVE_FAILED_TOAST = "world-save-failed";
const REQUEST_FAILED = "요청을 처리하지 못했어요. 연결을 확인하고 다시 시도해 주세요.";
const PLACEHOLDER_TIP = "{{char}}는 연결한 작품의 캐릭터 이름으로, {{user}}는 이용자의 이름으로 바뀌어요.";

function formOf(world: WorldDetail | null): Form {
  return world ? { name: world.name, prompt: world.prompt, keywordBooks: world.keywordBooks } : { name: "", prompt: "", keywordBooks: [] };
}

/** 연결이 끊겨 답을 못 받으면 null. 그대로 던지면 오류 화면으로 넘어가 쓰던 글을 잃는다 */
async function settle<T>(request: Promise<T>): Promise<T | null> {
  try {
    return await request;
  } catch (error) {
    unstable_rethrow(error);
    return null;
  }
}

const sameForm = (a: Form, b: Form) => a.name === b.name && a.prompt === b.prompt && JSON.stringify(a.keywordBooks) === JSON.stringify(b.keywordBooks);

export function WorldEditor({
  world,
  onSaved,
  onDeleted,
  onDirtyChange,
  compact,
}: {
  /** 고칠 세계관. 없으면 새로 만든다 */
  world: WorldDetail | null;
  /** leaving: 저장하고 다른 화면으로 나가는 중이다 */
  onSaved?: (world: WorldDetail, created: boolean, leaving: boolean) => void;
  onDeleted?: (id: string) => void;
  onDirtyChange?: (dirty: boolean) => void;
  /** 대화상자 안: 연결한 작품을 새 탭으로 열고, 저장 줄을 바닥에 고정하지 않는다. 나갈 때 묻는 일은 대화상자가 맡는다 */
  compact?: boolean;
}) {
  const [saved, setSaved] = useState(world);
  const [form, setForm] = useState<Form>(() => formOf(world));
  const [problems, setProblems] = useState<DraftProblem[]>([]);
  const [attempted, setAttempted] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleted, setDeleted] = useState(false);
  const [saving, startSaving] = useTransition();
  const [deleting, startDeleting] = useTransition();
  const [retrying, startRetrying] = useTransition();
  const busy = saving || deleting;

  // 심사 결과만 받아 적는다. 편집 중인 내용과 저장해 둔 내용은 그대로 둔다.
  const review = useWorldReviewResult(saved, (next) => {
    setSaved((prev) => (prev?.id === next.id ? { ...prev, reviewStatus: next.reviewStatus, reviewNote: next.reviewNote, linked: next.linked } : prev));
    if (next.reviewStatus === "approved") toast.success("고친 내용이 심사를 통과했어요. 연결한 작품의 다음 답변부터 반영돼요");
    else if (next.reviewStatus === "rejected") toast.error("고친 내용이 심사를 통과하지 못했어요");
  });

  // 저장 요청의 답을 못 받았으면 서버에 들어갔는지 알 수 없다. 글을 되돌려도 다시 저장에 성공할 때까지 저장 전으로 본다.
  const dirty = saveFailed || !sameForm(form, formOf(saved));
  const failed = saveFailed && !saving;
  useEffect(() => onDirtyChange?.(dirty), [dirty, onDirtyChange]);

  // 저장하지 않은 내용이 있으면 탭을 닫거나 새로 고칠 때 한 번 묻는다.
  useEffect(() => {
    if (!dirty) return;
    const handler = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [dirty]);
  const guard = useLeaveGuard(dirty && !compact && !deleted);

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
  /** 공개·링크 공개로 등록한 작품. 하나라도 있으면 고친 내용이 세계관 심사를 거친다 */
  const shared = linked.filter(sharesWorldPublicly);

  const nameInvalid = attempted && !form.name.trim();
  const messages = [...new Set(problems.filter((p) => p.tab !== "keyword").map((p) => p.message))];
  const loreProblems = problems.filter((p) => p.tab === "keyword");

  /** leave: 저장한 뒤 할 이동. 저장하지 못하면 확인창을 닫고 머문다 */
  function submit(leave?: () => void) {
    setAttempted(true);
    const checked = checkWorldInput(form);
    if (!checked.ok) {
      guard.stay();
      setProblems(checked.problems);
      toast.error(checked.message);
      return;
    }
    setProblems([]);
    setSaveFailed(false);
    toast.dismiss(SAVE_FAILED_TOAST);
    // 저장을 기다리는 사이에도 계속 고칠 수 있다. 응답이 오면 보낸 내용 그대로일 때만 저장본으로 바꾼다.
    const submitted = form;
    startSaving(async () => {
      const result = await settle(saveMyWorld(submitted, saved?.id));
      if (!result?.ok) guard.stay();
      if (!result) {
        setSaveFailed(true);
        toast.error("저장하지 못했어요. 쓰던 글은 그대로 있어요. 연결을 확인하고 다시 시도해 주세요.", { id: SAVE_FAILED_TOAST });
        return;
      }
      if (!result.ok) {
        if (result.problems) setProblems(result.problems);
        toast.error(result.error);
        return;
      }
      const { world: next } = result.data;
      const created = !saved;
      setSaved(next);
      // 그사이 고친 내용은 남긴다. 저장본과 달라 '저장하지 않은 내용'으로 계속 보호된다.
      setForm((current) => (sameForm(current, submitted) ? formOf(next) : current));
      setAttempted(false);
      toast.success(
        created
          ? "세계관을 만들었어요"
          : next.reviewStatus === "pending"
            ? "세계관을 저장했어요. 심사를 통과하면 연결한 작품의 대화에 반영돼요"
            : "세계관을 저장했어요",
      );
      onSaved?.(next, created, Boolean(leave));
      leave?.();
    });
  }

  /** 고친 것을 버리고 나간다. Next가 떠난 화면을 잠시 남겨 두므로(Activity) 되돌려 놓아야 다시 들어왔을 때 버린 글이 보이지 않는다 */
  function discard() {
    setForm(formOf(saved));
    setSaveFailed(false);
    setProblems([]);
    setAttempted(false);
    guard.leave();
  }

  /** 하루 한도·판정 실패로 심사 대기에 남았거나 심사가 늦어지는 세계관을 다시 심사한다 */
  function retryReview() {
    if (!saved) return;
    const id = saved.id;
    startRetrying(async () => {
      const result = await settle(retryWorldReview(id));
      if (!result) return void toast.error(REQUEST_FAILED);
      if (!result.ok) return void toast.error(result.error);
      if (!result.data.pending) {
        // 그 사이 심사가 끝났다. 결과를 읽어 온다.
        const latest = await settle(getWorldDetail(id));
        if (latest?.ok) {
          const { reviewStatus, reviewNote, linked: works } = latest.data;
          setSaved((prev) => (prev?.id === id ? { ...prev, reviewStatus, reviewNote, linked: works } : prev));
        }
        return void toast.success("이미 심사가 끝났어요");
      }
      // 대기 사유를 지워 심사 중으로 보여 주고, 결과를 다시 읽기 시작한다.
      setSaved((prev) => (prev?.id === id ? { ...prev, reviewNote: "" } : prev));
      review.restart();
      toast.success("다시 심사를 요청했어요");
    });
  }

  function remove() {
    if (!saved) return;
    const id = saved.id;
    startDeleting(async () => {
      const result = await settle(deleteMyWorld(id));
      if (!result) return void toast.error(REQUEST_FAILED);
      if (!result.ok) return void toast.error(result.error);
      const { unlinked } = result.data;
      toast.success(unlinked > 0 ? `세계관을 삭제했어요. 작품 ${unlinked}개의 연결이 풀렸어요` : "세계관을 삭제했어요");
      setDeleted(true);
      onDirtyChange?.(false);
      onDeleted?.(id);
    });
  }

  return (
    <div className="flex flex-col gap-6">
      {saved && saved.reviewStatus !== "approved" && (
        <ReviewNotice
          world={saved}
          sharedCount={shared.length}
          stalled={review.stalled}
          onRetry={retryReview}
          retrying={retrying}
          disabled={busy || dirty}
        />
      )}

      <Field label="세계관 이름" htmlFor="world-name" required description={<WorldPrivacyNote pending={saved?.reviewStatus === "pending"} />} info="내 세계관 목록과 작품의 「세계관 연결」에 보여요. AI에게는 세계관 설정의 제목으로 전달돼요">
        <InputBox count={form.name.length} max={WORLD_NAME_MAX} invalid={nameInvalid}>
          <input
            id="world-name"
            value={form.name}
            maxLength={Math.max(WORLD_NAME_MAX, form.name.length)}
            onChange={(e) => setText({ name: e.target.value })}
            placeholder="예) 아스테리아 대륙"
            aria-invalid={nameInvalid || undefined}
            className={boxedInputClass("h-11")}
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
            className="max-h-[70dvh] min-h-[min(42dvh,28rem)] resize-y overflow-y-auto leading-[1.75] md:text-base"
          />
        </InputBox>
      </Field>

      <KeywordTab scope="world" draft={loreDraft} update={updateLore} problems={loreProblems} />

      {saved && <LinkedWorks linked={linked} newTab={compact} />}

      <InfoBox>
        세계관을 저장하면 연결한 작품의 다음 답변부터 반영돼요. 공개·링크 공개로 등록한 작품에 연결한 세계관은 고친 내용을 세계관만 한 번
        심사하고, 통과한 뒤에 대화에 반영해요. 심사하는 동안에도 연결한 작품은 그대로 공개돼 있고 대화에는 이전 내용이 쓰여요(채팅
        테스트에는 고친 내용이 바로 쓰여요). 심사를 통과하지 못하면 그 작품들은 운영자 확인을 받을 때까지 다른 사람에게 보이지 않아요.
      </InfoBox>

      {messages.length > 0 && (
        <ul className="flex flex-col gap-1 rounded-card border border-destructive/40 bg-destructive/10 px-4 py-3 text-sub text-destructive">
          {messages.map((m) => (
            <li key={m} className="flex gap-1.5">
              <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
              {m}
            </li>
          ))}
        </ul>
      )}

      {saved && (
        <Button type="button" variant="ghost" size="lg" onClick={() => setConfirmDelete(true)} disabled={busy} className="-ml-3 w-fit px-3 text-destructive hover:text-destructive">
          {deleting ? <Loader2 className="animate-spin" /> : <Trash2 />}
          세계관 삭제
        </Button>
      )}

      {/* 화면에서는 글이 길어도 저장이 늘 보이게 바닥에 붙인다. 떠 있는 하단 메뉴(--bottom-nav)가 있으면 그 위다.
          음수 여백은 PageFrame의 아래 여백(pb-16)을 상쇄해, 맨 아래까지 내려도 저장 줄이 올라와 저장 알림과 겹치지 않게 한다. */}
      <div className={cn("flex items-center justify-between gap-3", compact
        ? "border-t pt-4"
        : "sticky bottom-[calc(var(--bottom-nav)+0.25rem)] z-20 -mb-15 rounded-full border bg-popover p-1.5 pl-5 shadow-[0_10px_30px_rgb(0_0_0/0.18)] lg:bottom-4 lg:-mb-12 dark:shadow-[0_10px_30px_rgb(0_0_0/0.45)]")}>
        <span role="status" className={cn("min-w-0 text-sub", failed ? "text-destructive" : "text-muted-foreground")}>{saving ? "저장 중" : failed ? "저장하지 못했어요" : dirty ? "저장 전" : saved && !compact ? "저장됨" : ""}</span>
        <Button type="button" size="lg" onClick={() => submit()} disabled={busy || (Boolean(saved) && !dirty)} className="min-w-24">
          {saving && <Loader2 className="animate-spin" />}
          {failed ? "다시 시도" : saved ? "저장" : "세계관 만들기"}
        </Button>
      </div>

      <LeaveDialog
        open={guard.asking}
        onOpenChange={guard.stay}
        mode={world ? "edit" : "new"}
        title={world ? "세계관 수정 나가기" : "세계관 만들기 나가기"}
        description="저장하지 않은 변경이 있어요."
        saving={saving}
        onSaveAndLeave={() => submit(guard.leave)}
        onLeave={discard}
      />
      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title="세계관을 삭제할까요?"
        description={
          linked.length > 0
            ? `작품 ${linked.length}개에서 연결이 풀리고, 이 세계관의 설정과 로어북이 다음 답변부터 적용되지 않아요. 삭제한 세계관은 되돌릴 수 없어요.`
            : "연결한 작품이 없어요. 삭제한 세계관은 되돌릴 수 없어요."
        }
        confirmLabel="삭제"
        destructive
        onConfirm={remove}
      />
    </div>
  );
}

/**
 * 고친 내용의 심사 상태. 심사 중·심사 대기·반려 동안 독자 대화에는 이전에 승인된 내용이 쓰인다는 것을 알린다.
 * 하루 한도·판정 실패로 대기에 남았거나(대기 사유가 있다) 심사 결과가 한동안 나오지 않으면(stalled) 다시 심사를 요청할 수 있다.
 */
function ReviewNotice({
  world,
  sharedCount,
  stalled,
  onRetry,
  retrying,
  disabled,
}: {
  world: WorldDetail;
  sharedCount: number;
  stalled: boolean;
  onRetry: () => void;
  retrying: boolean;
  disabled: boolean;
}) {
  const rejected = world.reviewStatus === "rejected";
  const waiting = world.reviewStatus === "pending" && (Boolean(world.reviewNote) || stalled);
  return (
    <div
      role="status"
      className={cn(
        "flex flex-col gap-2 rounded-card border px-4 py-3 text-sub",
        rejected ? "border-destructive/40 bg-destructive/10 text-destructive" : "border-amber-500/40 bg-amber-500/10 text-amber-400",
      )}
    >
      <p className="flex items-start gap-1.5 font-semibold">
        {rejected ? <AlertCircle className="mt-0.5 size-3.5 shrink-0" /> : <Clock className="mt-0.5 size-3.5 shrink-0" />}
        {rejected ? "고친 내용이 심사를 통과하지 못했어요" : waiting ? "고친 내용이 심사를 기다리고 있어요" : "고친 내용을 심사하고 있어요"}
      </p>
      {world.reviewNote ? (
        <p>{world.reviewNote}</p>
      ) : (
        waiting && <p>심사가 늦어지고 있어요. 잠시 후에도 그대로면 「다시 심사 요청」을 눌러 주세요.</p>
      )}
      <p>
        {rejected
          ? `연결한 작품의 대화에는 이전에 승인된 내용이 쓰여요.${
              sharedCount > 0 ? " 연결한 공개 작품은 운영자 확인을 받을 때까지 다른 사람에게 보이지 않아요." : ""
            } 내용을 고쳐 다시 저장하면 다시 심사해요.`
          : "심사를 통과하면 연결한 작품의 대화에 반영돼요. 그때까지 대화에는 이전에 승인된 내용이 쓰이고, 채팅 테스트에는 고친 내용이 쓰여요. 연결한 작품은 그대로 공개돼 있어요."}
      </p>
      {waiting && (
        <div>
          <Button type="button" variant="outline" size="lg" className="px-4" onClick={onRetry} disabled={disabled || retrying}>
            {retrying ? <Loader2 className="animate-spin" /> : <RotateCw />}
            다시 심사 요청
          </Button>
        </div>
      )}
    </div>
  );
}

function LinkedWorks({ linked, newTab }: { linked: LinkedWork[]; newTab?: boolean }) {
  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-body font-semibold">연결한 작품</h2>
        <span className="text-label tabular-nums text-muted-foreground">{linked.length}개</span>
      </div>
      {linked.length === 0 ? (
        <p className="text-sub text-muted-foreground">
          아직 연결한 작품이 없어요. 작품 편집 화면의 「캐릭터 설정」에서 이 세계관을 연결해 주세요.
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {linked.map((work) => {
            const name = work.name.trim() || "이름 없는 작품";
            return (
              <li key={work.id}>
                <Link
                  href={`/character/${work.id}/edit?tab=details`}
                  prefetch={false}
                  {...(newTab ? { target: "_blank", rel: "noreferrer" } : {})}
                  className="flex items-center gap-3 rounded-card border border-border/70 bg-card p-2.5 pr-4 transition-colors hover:border-primary/50"
                >
                  <span className="relative aspect-[3/4] w-14 shrink-0 overflow-hidden rounded-poster bg-muted">
                    {work.imageUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={work.imageUrl} alt="" loading="lazy" className="size-full object-cover" />
                    ) : (
                      <span className="flex size-full items-center justify-center text-sm font-bold text-muted-foreground">{name.slice(0, 1)}</span>
                    )}
                  </span>
                  <span className="line-clamp-2 min-w-0 flex-1 text-body font-bold">{name}</span>
                  <WorkStatusLabel status={workStatus(work)} />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/** 내 세계관 화면(/my/worlds/new · /my/worlds/[id])의 편집기. 만들면 그 세계관 주소로, 지우면 목록으로 옮긴다 */
export function WorldEditorScreen({ world }: { world: WorldDetail | null }) {
  const router = useRouter();
  // Next가 떠난 화면을 잠시 남겨 두므로(Activity), 만들고 나간 뒤에는 비워 「세계관 만들기」를 다시 열 때 앞서 만든 세계관이 보이지 않게 한다.
  const [round, setRound] = useState(0);
  const made = useRef(false);
  useLayoutEffect(() => () => {
    if (!made.current) return;
    made.current = false;
    setRound((n) => n + 1);
  }, []);
  return (
    <>
      {/* 저장 알림이 바닥에 붙은 저장 줄을 가리지 않게 올린다 (app/layout.tsx의 TOAST_OFFSET) */}
      <PageStyle css=":root { --toast-lift: 4rem; }" />
      <WorldEditor
        key={round}
        world={world}
        onSaved={(next, created, leaving) => {
          if (!created) return;
          made.current = true;
          if (!leaving) router.replace(`/my/worlds/${next.id}`);
        }}
        onDeleted={() => router.replace("/my/worlds")}
      />
    </>
  );
}
