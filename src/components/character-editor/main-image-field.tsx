"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { Loader2, Sparkles, Upload } from "lucide-react";
import { toast } from "sonner";
import { DripMark } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { AiImageDialog, type AiImagePick } from "./ai-image-dialog";
import { AiLibraryDialog } from "./ai-library-dialog";
import { UploadSourceDialog } from "./asset-upload-dialog";
import { RequiredMark } from "./field";
import { withMainImage } from "./main-image";
import { hasProblem, type EditorImageConfig, type TabProps } from "./types";
import { IMAGE_ACCEPT, uploadImage } from "./upload";

type PickerDialog = "source" | "library" | "ai";

/** 프로필 탭의 「대표 이미지 *」: 정사각 썸네일 + 「업로드」(기기·AI 라이브러리) + 「AI 생성」 (투킷과 같다) */
export function MainImageField({
  draft,
  update,
  problems,
  imageConfig,
  characterId,
}: TabProps & { imageConfig: EditorImageConfig; characterId?: string }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [dialog, setDialog] = useState<PickerDialog | null>(null);
  const main = draft.images[0];
  const invalid = hasProblem(problems, "image");

  function pickMain(url: string) {
    const fromAssets = draft.images.findIndex((i) => i.url === url) > 0;
    update((d) => ({ images: withMainImage(d.images, url) }));
    if (fromAssets) toast.success("에셋을 대표 이미지로 올리고 원래 대표 이미지는 에셋으로 옮겼어요");
  }

  function applyAi(picks: AiImagePick[]) {
    const pick = picks[0];
    if (!pick) return;
    pickMain(pick.url);
    toast.success("대표 이미지로 설정됐어요");
  }

  async function handleFile(file: File | undefined) {
    if (fileRef.current) fileRef.current.value = "";
    if (!file) return;
    setUploading(true);
    try {
      pickMain(await uploadImage(file));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "이미지를 올리지 못했어요");
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <span className="flex items-center gap-1 text-[15px] font-semibold">
          대표 이미지
          <RequiredMark />
        </span>
        <p className="text-xs leading-relaxed text-muted-foreground">작품을 대표하는 이미지를 등록해 주세요 (1:1 이미지 비율 권장)</p>
      </div>
      <div className="flex items-start gap-4">
        <div
          className={cn(
            "relative flex size-28 shrink-0 items-center justify-center overflow-hidden rounded-xl border bg-muted/50",
            invalid ? "border-destructive ring-3 ring-destructive/20" : "border-border",
          )}
        >
          {main ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={main.url} alt="대표 이미지" className="size-full object-cover" />
          ) : (
            <DripMark className="size-10 opacity-40 grayscale" />
          )}
          {uploading && (
            <span className="absolute inset-0 flex items-center justify-center bg-black/60 text-white">
              <Loader2 className="size-6 animate-spin" />
            </span>
          )}
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <div className="grid grid-cols-2 gap-2">
            <Button type="button" variant="outline" disabled={uploading} onClick={() => setDialog("source")} className="h-9">
              <Upload /> 업로드
            </Button>
            <Button
              type="button"
              variant="secondary"
              disabled={uploading}
              onClick={() => setDialog("ai")}
              className="h-9 text-primary"
            >
              <Sparkles /> AI 생성
            </Button>
          </div>
          <ul className="flex flex-col gap-0.5 text-[11px] leading-relaxed text-muted-foreground">
            <li>· PNG, JPG, Webp 이미지 파일만 올릴 수 있어요</li>
            <li>· 1:1 비율을 권장하며, 용량은 5MB 이하만 가능해요</li>
            <li>
              · 부적절한 이미지는 제한될 수 있으며, 자세한 내용은{" "}
              <Link href="/policy/character-creation" target="_blank" className="underline underline-offset-2 hover:text-foreground">
                제작 정책
              </Link>
              을 참고해 주세요
            </li>
          </ul>
        </div>
      </div>
      <input ref={fileRef} type="file" accept={IMAGE_ACCEPT} className="hidden" onChange={(e) => void handleFile(e.target.files?.[0])} />

      <UploadSourceDialog
        open={dialog === "source"}
        onOpenChange={(open) => !open && setDialog((d) => (d === "source" ? null : d))}
        title="대표 이미지 업로드"
        onDevice={() => fileRef.current?.click()}
        onLibrary={() => setDialog("library")}
      />
      <AiLibraryDialog
        open={dialog === "library"}
        onOpenChange={(open) => !open && setDialog(null)}
        mode="main"
        remaining={1}
        allowAdult={draft.isAdult}
        existingUrls={main ? [main.url] : []}
        styles={imageConfig.styles}
        onAdd={(urls) => urls[0] && pickMain(urls[0])}
        onGenerate={() => setDialog("ai")}
      />
      {dialog === "ai" && (
        <AiImageDialog
          open
          onOpenChange={(open) => !open && setDialog(null)}
          mode="main"
          draft={draft}
          characterId={characterId}
          config={imageConfig}
          remaining={1}
          onAdd={applyAi}
        />
      )}
    </div>
  );
}
