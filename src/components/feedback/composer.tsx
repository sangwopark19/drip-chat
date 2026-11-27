"use client";

import { useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Bug, Ellipsis, Lightbulb, LoaderCircle, LockKeyhole, PenTool, Send } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { FEEDBACK_CATEGORIES, MAX_BODY, MAX_TITLE, selectionError, type FeedbackCategory, type FeedbackMode } from "@/lib/feedback/options";
import { cn } from "@/lib/utils";
import { FeedbackAttachments } from "./attachments";

const categoryIcons = { idea: Lightbulb, bug: Bug, creation: PenTool, other: Ellipsis };
const hints: Record<FeedbackCategory, string> = {
  idea: "어떤 점이 달라지면 더 편할까요?",
  bug: "어느 화면에서 어떤 일이 있었나요? 기대한 동작도 함께 알려 주세요.",
  creation: "캐릭터를 만들거나 운영하면서 느낀 점을 들려주세요.",
  other: "아른을 쓰면서 떠오른 이야기를 자유롭게 남겨 주세요.",
};

export function FeedbackComposer({ mode, threadId }: { mode: FeedbackMode; threadId?: string }) {
  const router = useRouter();
  const [category, setCategory] = useState<FeedbackCategory>("idea");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const inFlight = useRef(false);
  const requestId = useRef<string | null>(null);
  const isNew = mode === "new";
  const isStaff = mode === "answer";

  function changed() {
    requestId.current = null;
    setError("");
  }
  function addFiles(incoming: File[]) {
    if (!incoming.length || inFlight.current) return;
    const next = [...files, ...incoming];
    const issue = selectionError(next);
    if (issue) { setError(issue); return; }
    changed();
    setFiles(next);
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current || (!files.length && !body.trim())) return;
    inFlight.current = true;
    setPending(true);
    setError("");
    try {
      requestId.current ??= crypto.randomUUID();
      const form = new FormData();
      form.set("mode", mode);
      form.set("requestId", requestId.current);
      if (threadId) form.set("threadId", threadId);
      form.set("category", category);
      form.set("title", title);
      form.set("body", body);
      for (const file of files) form.append("files", file);
      const res = await fetch("/api/feedback", { method: "POST", headers: { "x-areun-feedback": "1" }, body: form });
      const result = await res.json().catch(() => null);
      if (!res.ok || !result?.id) {
        setError(result?.error ?? (res.status === 413 ? "첨부파일의 합계를 4MB 이하로 줄여 주세요." : "전송하지 못했어요. 다시 보내 주세요."));
        return;
      }
      setFiles([]);
      setBody("");
      setTitle("");
      requestId.current = null;
      toast.success(isNew ? "피드백을 보냈어요." : isStaff ? "작성자에게 답변을 보냈어요." : "추가 의견을 보냈어요.");
      if (isNew) router.replace(`/feedback/${result.id}`);
      router.refresh();
    } catch {
      setError("전송 결과를 확인하지 못했어요. 연결을 확인한 뒤 다시 보내 주세요.");
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }
  return (
    <form onSubmit={submit} aria-label={isNew ? "새 피드백" : isStaff ? "운영팀 답변" : "추가 의견"}
      onPaste={(event) => {
        const pasted = Array.from(event.clipboardData.files);
        if (pasted.length) { event.preventDefault(); addFiles(pasted); }
      }}
      className="flex flex-col gap-5 rounded-2xl border border-border/80 bg-card p-4 sm:gap-6 sm:p-6">
      {isNew && <>
        <fieldset disabled={pending} className="min-w-0">
          <legend className="mb-2.5 text-sm font-semibold">어떤 피드백인가요?</legend>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {(Object.entries(FEEDBACK_CATEGORIES) as [FeedbackCategory, string][]).map(([key, name]) => {
              const Icon = categoryIcons[key];
              return (
                <label key={key} className={cn("relative flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-xl border px-2 text-sm transition has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring", category === key ? "border-primary/60 bg-primary/10 font-semibold text-primary" : "text-muted-foreground hover:bg-accent")}>
                  <input type="radio" name="category" value={key} checked={category === key} className="absolute inset-0 size-full cursor-pointer opacity-0" onChange={() => { changed(); setCategory(key); }} />
                  <Icon aria-hidden className="size-4" />{name}
                </label>
              );
            })}
          </div>
        </fieldset>
        <div className="flex flex-col gap-2">
          <Label htmlFor="feedback-title">제목 <span className="font-normal text-muted-foreground">선택</span></Label>
          <Input id="feedback-title" value={title} onChange={(e) => { changed(); setTitle(e.target.value); }} disabled={pending} maxLength={MAX_TITLE} placeholder="한 줄로 요약해 주세요" className="h-11" />
        </div>
      </>}
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <Label htmlFor="feedback-body">{isNew ? "내용" : isStaff ? "작성자에게 답장" : "추가 의견 남기기"}</Label>
          <span className="text-xs tabular-nums text-muted-foreground">{body.length.toLocaleString("ko-KR")} / 4,000</span>
        </div>
        <Textarea id="feedback-body" value={body} onChange={(e) => { changed(); setBody(e.target.value); }} disabled={pending} maxLength={MAX_BODY}
          aria-describedby="feedback-body-hint" placeholder={isNew ? hints[category] : isStaff ? "확인한 내용이나 더 필요한 정보를 알려 주세요." : "덧붙일 내용이나 운영팀에 전할 말을 남겨 주세요."}
          className={cn("max-h-96 resize-y leading-relaxed", isNew ? "min-h-32" : "min-h-24")} />
        <p id="feedback-body-hint" className="text-xs text-muted-foreground">스크린샷을 붙여넣거나 파일만 보내도 돼요.</p>
      </div>
      <FeedbackAttachments files={files} add={addFiles} remove={(i) => { changed(); setFiles(files.filter((_, index) => index !== i)); }} disabled={pending} />
      {error && <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
        <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground"><LockKeyhole aria-hidden className="size-3.5" />작성자와 운영팀만 볼 수 있어요</span>
        <Button type="submit" size="lg" disabled={pending || (!body.trim() && !files.length)} className="h-11 grow rounded-xl px-5 font-semibold text-background sm:grow-0">
          {pending ? <LoaderCircle aria-hidden className="animate-spin" /> : <Send aria-hidden />}
          {pending ? "보내는 중…" : isNew ? "피드백 보내기" : isStaff ? "답변 보내기" : "추가 의견 보내기"}
        </Button>
      </div>
    </form>
  );
}
