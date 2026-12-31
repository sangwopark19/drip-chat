"use client";

import { useRef, useState } from "react";
import { Loader2, Sparkles, Upload, X } from "lucide-react";
import { toast } from "sonner";
import { AreunMark } from "@/components/brand/logo";
import { cn } from "@/lib/utils";
import { Button } from "./button";
import { CropButton } from "./image-crop-dialog";
import { AiImageOverlay } from "./ai-image-overlay";
import { AiLibraryDialog } from "./ai-library-dialog";
import { UploadSourceDialog } from "./asset-upload-dialog";
import { hasProblem, type EditorImageConfig, type TabProps } from "./types";
import { IMAGE_ACCEPT, uploadImage } from "./upload";

type PickerDialog = "source" | "library" | "ai";

/**
 * 프로필 탭의 「썸네일 (선택)」: 목록 카드·검색·공유 미리보기에 보일 그림 (2026-12 제작자 요청).
 * 캐릭터가 아닌 그림(제목을 넣은 표지, 풍경 등)도 쓸 수 있다. 비우면 대표 이미지가 그 자리에 보이고,
 * 대화방 얼굴은 썸네일과 상관없이 대표 이미지다. 에셋 목록에는 넣지 않는다(AI가 쓰는 그림이 아니다).
 */
export function CoverImageField({
  draft,
  update,
  problems,
  imageConfig,
  characterId,
}: TabProps & { imageConfig: EditorImageConfig; characterId?: string }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [dialog, setDialog] = useState<PickerDialog | null>(null);
  const cover = draft.coverImage;
  const fallback = draft.images[0]?.url;
  const invalid = hasProblem(problems, "coverImage");

  function pick(url: string) {
    if (draft.images.some((image) => image.hidden && image.url === url)) {
      toast.error("비공개 에셋은 썸네일로 쓸 수 없어요. 다른 그림을 골라 주세요.");
      return;
    }
    update({ coverImage: url });
  }

  async function handleFile(file: File | undefined) {
    if (fileRef.current) fileRef.current.value = "";
    if (!file) return;
    setUploading(true);
    try {
      pick(await uploadImage(file));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "이미지를 올리지 못했어요");
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div className="flex flex-col gap-1">
        <span className="text-[15px] font-semibold">표지 썸네일 (선택)</span>
        <p className="text-xs leading-relaxed text-muted-foreground">
          목록과 상세에서 가장 먼저 보이는 카드예요.
        </p>
      </div>
      <div className="flex items-start gap-4">
        {/* 목록 카드처럼 세로 그림 아래에 이름을 붙여, 둥근 대표 이미지와 구분한다 */}
        <div className="flex w-[84px] shrink-0 flex-col gap-1.5">
          <div
            className={cn(
              "relative flex aspect-[3/4] w-[84px] shrink-0 items-center justify-center overflow-hidden rounded-poster border bg-muted/50",
              invalid ? "border-destructive ring-3 ring-destructive/20" : "border-border",
            )}
          >
            {cover ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={cover} alt="썸네일" className="size-full object-cover" />
            ) : fallback ? (
              <>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={fallback} alt="" className="size-full object-cover opacity-40" />
                <span className="absolute inset-x-0 bottom-0 bg-black/55 py-0.5 text-center text-xs font-medium text-white">대표 이미지</span>
              </>
            ) : (
              <AreunMark className="size-8 opacity-40 grayscale" />
            )}
            {uploading && (
              <span className="absolute inset-0 flex items-center justify-center bg-black/60 text-white">
                <Loader2 className="size-6 animate-spin" />
              </span>
            )}
          </div>
          <span className="truncate text-xs font-semibold">{draft.name.trim() || "작품 이름"}</span>
          <span className="-mt-1.5 text-xs text-muted-foreground">목록 카드</span>
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <div className="grid grid-cols-[repeat(auto-fit,minmax(5.5rem,1fr))] gap-2">
            <Button type="button" id="character-cover-image" aria-describedby={invalid ? "character-issues" : undefined} variant="outline" disabled={uploading} onClick={() => setDialog("source")} className="h-11 px-2">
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
          {cover && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={uploading}
              onClick={() => update({ coverImage: "" })}
              className="h-auto min-h-9 self-start whitespace-normal px-1.5 text-muted-foreground"
            >
              <X /> 대표 이미지로 되돌리기
            </Button>
          )}
          {!uploading && <CropButton target="cover" draft={draft} update={update} />}
          <ul className="flex flex-col gap-0.5 text-xs leading-relaxed text-muted-foreground">
            <li>세로 3:4 권장 · 5MB 이하</li>
          </ul>
        </div>
      </div>
      <input ref={fileRef} type="file" accept={IMAGE_ACCEPT} className="hidden" onChange={(e) => void handleFile(e.target.files?.[0])} />

      <UploadSourceDialog
        open={dialog === "source"}
        onOpenChange={(open) => !open && setDialog((d) => (d === "source" ? null : d))}
        title="썸네일 업로드"
        onDevice={() => fileRef.current?.click()}
        onLibrary={() => setDialog("library")}
      />
      <AiLibraryDialog
        open={dialog === "library"}
        onOpenChange={(open) => !open && setDialog(null)}
        mode="cover"
        remaining={1}
        allowAdult={draft.isAdult}
        existingUrls={cover ? [cover] : []}
        onAdd={(urls) => urls[0] && pick(urls[0])}
        onGenerate={() => setDialog("ai")}
      />
      {dialog === "ai" && (
        <AiImageOverlay
          mode="cover"
          draft={draft}
          characterId={characterId}
          config={imageConfig}
          onPick={(url) => {
            pick(url);
            toast.success("썸네일로 넣었어요");
          }}
          onClose={() => setDialog(null)}
        />
      )}
    </div>
  );
}
