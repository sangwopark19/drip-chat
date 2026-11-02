"use client";

import { useRef, useState } from "react";
import { ImagePlus, Loader2, Plus, Sparkles, X } from "lucide-react";
import { toast } from "sonner";
import { AiLibraryDialog } from "@/components/character-editor/ai-library-dialog";
import { UploadSourceDialog } from "@/components/character-editor/asset-upload-dialog";
import { IMAGE_ACCEPT, uploadImage } from "@/components/character-editor/upload";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { IMAGE_PROMPT_MAX } from "./constants";
import { OptionLabel } from "./option-pickers";

/**
 * 프로 생성 프롬프트 칸 (투킷과 같은 배치): 레퍼런스 이미지 칸, 프롬프트, 글자 수, 「프롬프트 자동 생성」.
 * 레퍼런스는 기기 업로드나 AI 라이브러리에서 고르고, 그리면 같은 인물·그림체로 새로 그린다.
 */
export function PromptCard({
  value,
  onChange,
  reference,
  onReferenceChange,
  suggesting,
  onAutoGenerate,
}: {
  value: string;
  onChange: (v: string) => void;
  reference: string | null;
  onReferenceChange: (url: string | null) => void;
  suggesting: boolean;
  onAutoGenerate: () => void;
}) {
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
      toast.error(err instanceof Error ? err.message : "이미지를 올리지 못했어요");
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className="flex w-full flex-col gap-4">
      <OptionLabel>프롬프트</OptionLabel>
      <div className="flex min-h-[200px] flex-col gap-3 rounded-lg bg-secondary p-3 max-lg:border max-lg:border-border">
        <div className="flex flex-wrap gap-3">
          {reference ? (
            <div className="relative size-[72px] shrink-0 overflow-hidden rounded-lg bg-muted lg:size-[120px]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={reference} alt="레퍼런스 이미지" className="size-full object-cover" />
              <button
                type="button"
                onClick={() => onReferenceChange(null)}
                className="absolute right-1 top-1 flex size-6 items-center justify-center rounded-full bg-black/60 text-white hover:bg-black/80"
                aria-label="레퍼런스 이미지 빼기"
              >
                <X className="size-3.5" />
              </button>
            </div>
          ) : (
            <>
              <button
                type="button"
                onClick={() => setDialog("source")}
                disabled={uploading}
                className="hidden size-[120px] shrink-0 flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-muted-foreground/40 p-2 text-muted-foreground transition-transform active:scale-[0.97] lg:flex"
              >
                {uploading ? <Loader2 className="size-6 animate-spin" /> : <ImagePlus className="size-6" />}
                <span className="whitespace-pre-line text-center text-xs">{"레퍼런스 이미지를\n첨부해 주세요"}</span>
              </button>
              <button
                type="button"
                onClick={() => setDialog("source")}
                disabled={uploading}
                className="flex h-9 items-center gap-1.5 rounded-md bg-muted px-3 text-sm lg:hidden"
              >
                {uploading ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}
                레퍼런스 이미지
              </button>
            </>
          )}
        </div>
        <textarea
          value={value}
          maxLength={IMAGE_PROMPT_MAX}
          onChange={(e) => onChange(e.target.value)}
          placeholder="성별, 포즈, 얼굴, 표정, 배경 등 만들고 싶은 이미지를 설명해 주세요"
          aria-label="프롬프트"
          className="min-h-20 flex-1 resize-none bg-transparent text-base leading-relaxed outline-none placeholder:text-muted-foreground max-lg:min-h-40"
        />
        <div className="flex items-end justify-between gap-2">
          <span className="text-xs tabular-nums text-muted-foreground">
            {value.length.toLocaleString()} / {IMAGE_PROMPT_MAX.toLocaleString()}
          </span>
          <Button
            type="button"
            onClick={onAutoGenerate}
            disabled={suggesting}
            className={cn("h-10 gap-1 rounded-lg bg-primary/15 px-2.5 text-base font-medium text-primary hover:bg-primary/25")}
          >
            {suggesting ? <Loader2 className="size-5 animate-spin" /> : <Sparkles className="size-5" />}
            프롬프트 자동 생성
          </Button>
        </div>
      </div>

      <input ref={fileRef} type="file" accept={IMAGE_ACCEPT} className="hidden" onChange={(e) => void handleFile(e.target.files?.[0])} />
      <UploadSourceDialog
        open={dialog === "source"}
        onOpenChange={(open) => !open && setDialog((d) => (d === "source" ? null : d))}
        title="레퍼런스 이미지"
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
