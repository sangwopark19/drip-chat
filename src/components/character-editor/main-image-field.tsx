"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { Loader2, Sparkles, Upload } from "lucide-react";
import { toast } from "sonner";
import { AreunMark } from "@/components/brand/logo";
import { FaceImg } from "@/components/common/face-img";
import { cn } from "@/lib/utils";
import { Button } from "./button";
import { CropButton } from "./image-crop-dialog";
import { FaceFocusButton } from "./face-focus-dialog";
import { AiImageOverlay } from "./ai-image-overlay";
import { AiLibraryDialog } from "./ai-library-dialog";
import { UploadSourceDialog } from "./asset-upload-dialog";
import { RequiredMark } from "./field";
import { withMainImage } from "./main-image";
import { hasProblem, type EditorImageConfig, type TabProps } from "./types";
import { IMAGE_ACCEPT, uploadImage } from "./upload";
import { TAP } from "./tap";

type PickerDialog = "source" | "library" | "ai";

/** 프로필 탭의 「대표 이미지 *」: 미리보기 + 「업로드」(기기·AI 라이브러리) + 「AI 생성」. 대화방 얼굴로 쓰며 썸네일이 없으면 목록과 상세 첫 장에도 보인다 */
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

  function applyAi(url: string) {
    pickMain(url);
    toast.success("대표 이미지로 넣었어요");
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
    <div className="flex min-w-0 flex-col gap-3">
      <div className="flex flex-col gap-1">
        <span className="flex items-center gap-1 text-[15px] font-semibold">
          대표 이미지
          <RequiredMark />
        </span>
        <p className="text-xs leading-relaxed text-muted-foreground">
          대화방 얼굴이에요. 썸네일이 없으면 표지로도 쓰여요.
        </p>
      </div>
      <div className="flex items-start gap-4">
        {/* 대화방에서 보이는 모양(원)으로 그려 세로 카드인 표지와 구분한다 */}
        <div className="flex w-[84px] shrink-0 flex-col items-center gap-1.5">
          <div
            className={cn(
              "relative flex size-[84px] items-center justify-center overflow-hidden rounded-full border bg-muted/50",
              invalid ? "border-destructive ring-3 ring-destructive/20" : "border-border",
            )}
          >
            {main ? (
              <FaceImg src={main.url} face={main.face} className="size-full" />
            ) : (
              <AreunMark className="size-10 opacity-40 grayscale" />
            )}
            {uploading && (
              <span className="absolute inset-0 flex items-center justify-center bg-black/60 text-white">
                <Loader2 className="size-6 animate-spin" />
              </span>
            )}
          </div>
          <span className="text-xs text-muted-foreground">대화방 얼굴</span>
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <div className="grid grid-cols-[repeat(auto-fit,minmax(5.5rem,1fr))] gap-2">
            <Button type="button" id="character-main-image" aria-describedby={invalid ? "character-issues" : undefined} variant="outline" disabled={uploading} onClick={() => setDialog("source")} className="h-11 px-2">
              <Upload /> 업로드
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={uploading}
              onClick={() => setDialog("ai")}
              className="h-11 px-2 text-primary"
            >
              <Sparkles /> AI 생성
            </Button>
          </div>
          {!uploading && (
            <div className="flex flex-wrap gap-2">
              <CropButton target="main" draft={draft} update={update} />
              {main && <FaceFocusButton image={main} label="대표 이미지" update={update} />}
            </div>
          )}
          <ul className="flex flex-col gap-0.5 text-xs leading-relaxed text-muted-foreground">
            <li>PNG·JPG·WebP · 세로 3:4 · 5MB 이하</li>
            <li>
              이미지 제한은{" "}
              <Link href="/policy/character-creation" target="_blank" className={cn(TAP, "underline underline-offset-2 hover:text-foreground")}>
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
        onAdd={(urls) => urls[0] && pickMain(urls[0])}
        onGenerate={() => setDialog("ai")}
      />
      {dialog === "ai" && (
        <AiImageOverlay
          mode="main"
          draft={draft}
          characterId={characterId}
          config={imageConfig}
          onPick={applyAi}
          onClose={() => setDialog(null)}
        />
      )}
    </div>
  );
}
