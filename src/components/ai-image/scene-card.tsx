"use client";

import { useRef, useState } from "react";
import { ImagePlus, Loader2, Sparkles, X } from "lucide-react";
import { toast } from "sonner";
import { AiLibraryDialog } from "@/components/character-editor/ai-library-dialog";
import { UploadSourceDialog } from "@/components/character-editor/asset-upload-dialog";
import { IMAGE_ACCEPT, uploadImage } from "@/components/character-editor/upload";
import { cn } from "@/lib/utils";
import { CHIP, IMAGE_PROMPT_MAX } from "./constants";

/** 장면 설명에 덧붙이는 도움 칩: 누르면 끝에 「표정: 」처럼 붙이고 이어 쓰게 한다 */
const HELPERS = ["표정", "옷차림", "배경"] as const;

/**
 * 「2 어떤 장면인가요?」(문장으로): 장면 설명, 도움 칩, 자동으로 써 주기, 참고 그림(같은 인물로 그리기).
 * 참고 그림은 기기 업로드나 AI 라이브러리에서 고른다. 데스크톱은 오른쪽 칸, 휴대폰은 칩으로 둔다.
 */
export function SceneCard({
  value,
  onChange,
  reference,
  onReferenceChange,
  writing,
  writeLabel,
  onWrite,
}: {
  value: string;
  onChange: (v: string) => void;
  reference: string | null;
  onReferenceChange: (url: string | null) => void;
  writing: boolean;
  /** 자동으로 써 주기 버튼 이름 (캐릭터가 있으면 「캐릭터 정보로 쓰기」) */
  writeLabel: string;
  onWrite: () => void;
}) {
  const textRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [dialog, setDialog] = useState<"source" | "library" | null>(null);
  const [uploading, setUploading] = useState(false);

  async function handleFile(file: File | undefined) {
    if (fileRef.current) fileRef.current.value = "";
    if (!file) return;
    setUploading(true);
    try {
      onReferenceChange(await uploadImage(file));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "그림을 올리지 못했어요");
    } finally {
      setUploading(false);
    }
  }

  function addHelper(label: string) {
    const next = `${value.trimEnd()}${value.trim() ? ", " : ""}${label}: `.slice(0, IMAGE_PROMPT_MAX);
    onChange(next);
    requestAnimationFrame(() => {
      const el = textRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(next.length, next.length);
    });
  }

  return (
    <div className="flex gap-3.5 rounded-card border border-border bg-card p-4">
      <div className="flex min-w-0 flex-1 flex-col gap-2.5">
        <textarea
          ref={textRef}
          value={value}
          maxLength={IMAGE_PROMPT_MAX}
          onChange={(e) => onChange(e.target.value)}
          rows={4}
          placeholder="인물의 외모·옷차림·표정·배경을 적을수록 원하는 그림에 가까워져요"
          aria-label="장면 설명"
          className="min-h-24 w-full resize-none bg-transparent text-base leading-relaxed outline-none placeholder:text-muted-foreground"
        />
        <div className="flex flex-wrap items-center gap-2">
          {HELPERS.map((h) => (
            <button
              key={h}
              type="button"
              onClick={() => addHelper(h)}
              className={cn(CHIP, "border border-border text-muted-foreground hover:text-foreground")}
            >
              + {h}
            </button>
          ))}
          {reference ? (
            <button type="button" onClick={() => onReferenceChange(null)} aria-label="참고 그림 빼기" className="relative size-11 overflow-hidden rounded-xl bg-muted lg:hidden">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={reference} alt="" className="size-full object-cover" />
              <span className="absolute inset-0 flex items-center justify-center bg-black/45 text-white"><X aria-hidden className="size-4" /></span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setDialog("source")}
              disabled={uploading}
              className={cn(CHIP, "border border-dashed border-muted-foreground/40 text-muted-foreground lg:hidden")}
            >
              {uploading ? <Loader2 className="size-3.5 animate-spin" /> : <ImagePlus className="size-3.5" />}
              참고 그림
            </button>
          )}
          <button
            type="button"
            onClick={onWrite}
            disabled={writing}
            className={cn(CHIP, "bg-primary/15 font-semibold text-primary hover:bg-primary/25 disabled:opacity-60")}
          >
            {writing ? <Loader2 className="size-3.5 animate-spin" /> : <Sparkles className="size-3.5" />}
            {writeLabel}
          </button>
          <span className="ml-auto text-label tabular-nums text-muted-foreground">
            {value.length.toLocaleString()} / {IMAGE_PROMPT_MAX.toLocaleString()}
          </span>
        </div>
      </div>
      <div className="hidden w-28 shrink-0 lg:block">
        {reference ? (
          <div className="relative h-full min-h-32 overflow-hidden rounded-xl bg-muted">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={reference} alt="참고 그림" className="absolute inset-0 size-full object-cover" />
            <button type="button" onClick={() => onReferenceChange(null)} aria-label="참고 그림 빼기" className="absolute top-0 right-0 flex size-11 items-start justify-end p-1.5">
              <span className="flex size-6 items-center justify-center rounded-full bg-black/60 text-white"><X aria-hidden className="size-3.5" /></span>
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setDialog("source")}
            disabled={uploading}
            className="flex size-full min-h-32 flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-muted-foreground/40 bg-background text-label text-muted-foreground hover:text-foreground"
          >
            {uploading ? <Loader2 className="size-5 animate-spin" /> : <ImagePlus className="size-5" />}
            <span className="whitespace-pre-line text-center">{"참고 그림\n같은 인물로"}</span>
          </button>
        )}
      </div>

      <input ref={fileRef} type="file" accept={IMAGE_ACCEPT} className="hidden" onChange={(e) => void handleFile(e.target.files?.[0])} />
      <UploadSourceDialog
        open={dialog === "source"}
        onOpenChange={(open) => !open && setDialog((d) => (d === "source" ? null : d))}
        title="참고 그림"
        onDevice={() => fileRef.current?.click()}
        onLibrary={() => setDialog("library")}
      />
      <AiLibraryDialog
        open={dialog === "library"}
        onOpenChange={(open) => !open && setDialog(null)}
        mode="reference"
        remaining={1}
        allowAdult={false}
        existingUrls={[]}
        onAdd={(urls) => urls[0] && onReferenceChange(urls[0])}
      />
    </div>
  );
}
