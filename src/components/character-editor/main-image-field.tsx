"use client";

import { useRef, useState } from "react";
import { EyeOff, ImagePlus, Images, Library, Loader2, RefreshCw, Sparkles, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import type { DraftImage } from "@/lib/validation/character";
import { AiImageDialog, type AiImagePick } from "./ai-image-dialog";
import { AiLibraryDialog } from "./ai-library-dialog";
import { withMainImage } from "./main-image";
import type { EditorImageConfig, TabProps } from "./types";
import { IMAGE_ACCEPT, uploadImage } from "./upload";

type PickerDialog = "ai" | "library" | "assets";

/** 프로필 탭의 대표 이미지: 기기 업로드·AI 라이브러리·캐릭터 에셋·AI 생성 중에서 고른다. */
export function MainImageField({
  draft,
  update,
  imageConfig,
  characterId,
}: TabProps & { imageConfig: EditorImageConfig; characterId?: string }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [dialog, setDialog] = useState<PickerDialog | null>(null);
  const main = draft.images[0];
  const assets = draft.images.slice(1);

  function setMain(url: string) {
    update((d) => ({ images: withMainImage(d.images, url) }));
  }

  function pickMain(url: string) {
    const fromAssets = draft.images.findIndex((i) => i.url === url) > 0;
    setMain(url);
    toast.success(
      fromAssets ? "에셋을 대표 이미지로 올리고 원래 대표 이미지는 에셋으로 옮겼어요. 저장해야 반영돼요" : "대표 이미지를 바꿨어요. 저장해야 반영돼요",
    );
  }

  function applyAi(picks: AiImagePick[]) {
    const pick = picks[0];
    if (pick) pickMain(pick.url);
  }

  async function handleFile(file: File | undefined) {
    if (!file) return;
    setUploading(true);
    try {
      const url = await uploadImage(file);
      setMain(url);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "이미지를 올리지 못했어요");
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  // 이미지 칸과 「변경」 버튼이 같은 선택지를 연다.
  const menuItems = (
    <DropdownMenuContent align="start" className="w-52">
      <DropdownMenuItem onSelect={() => fileRef.current?.click()}>
        <Upload /> 기기에서 올리기
      </DropdownMenuItem>
      <DropdownMenuItem onSelect={() => setDialog("library")}>
        <Library /> AI 라이브러리에서 고르기
      </DropdownMenuItem>
      <DropdownMenuItem disabled={!assets.length} onSelect={() => setDialog("assets")}>
        <Images /> 캐릭터 에셋에서 고르기
      </DropdownMenuItem>
      <DropdownMenuItem onSelect={() => setDialog("ai")}>
        <Sparkles /> AI로 새로 만들기
      </DropdownMenuItem>
    </DropdownMenuContent>
  );

  return (
    <div className="flex flex-col gap-2">
      <span className="flex items-center gap-1 text-sm font-medium">
        대표 이미지<span className="text-primary">*</span>
      </span>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            disabled={uploading}
            className="group relative flex aspect-[3/4] w-40 items-center justify-center overflow-hidden rounded-xl border border-dashed border-input bg-muted/40 text-muted-foreground transition hover:border-primary/60 hover:text-foreground sm:w-full"
            aria-label={main ? "대표 이미지 변경" : "대표 이미지 등록"}
          >
            {main ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={main.url} alt="" className="size-full object-cover" />
            ) : (
              <span className="flex flex-col items-center gap-2 text-xs">
                <ImagePlus className="size-7" />
                이미지 등록
              </span>
            )}
            {uploading && (
              <span className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/60 text-xs text-white">
                <Loader2 className="size-6 animate-spin" />
                업로드 중…
              </span>
            )}
          </button>
        </DropdownMenuTrigger>
        {menuItems}
      </DropdownMenu>
      <input
        ref={fileRef}
        type="file"
        accept={IMAGE_ACCEPT}
        className="hidden"
        onChange={(e) => void handleFile(e.target.files?.[0])}
      />
      <Button
        type="button"
        variant="secondary"
        size="xs"
        disabled={uploading}
        onClick={() => setDialog("ai")}
        className="w-fit text-primary"
      >
        <Sparkles /> AI로 생성
      </Button>
      {main && (
        <div className="flex gap-1.5">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button type="button" variant="outline" size="xs" disabled={uploading}>
                <RefreshCw /> 변경
              </Button>
            </DropdownMenuTrigger>
            {menuItems}
          </DropdownMenu>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            disabled={uploading}
            onClick={() => update((d) => ({ images: d.images.slice(1) }))}
            className="text-muted-foreground"
          >
            <Trash2 /> 삭제
          </Button>
        </div>
      )}
      <p className="text-xs leading-relaxed text-muted-foreground">
        3:4 비율을 권장해요. 기기에서 올릴 땐 5MB 이하 PNG·JPG·WebP·GIF.
      </p>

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
      <AiLibraryDialog
        open={dialog === "library"}
        onOpenChange={(open) => !open && setDialog(null)}
        mode="main"
        remaining={1}
        allowAdult={draft.isAdult}
        existingUrls={main ? [main.url] : []}
        styles={imageConfig.styles}
        onAdd={(urls) => urls[0] && pickMain(urls[0])}
      />
      <AssetPickDialog
        open={dialog === "assets"}
        onOpenChange={(open) => !open && setDialog(null)}
        assets={assets}
        onPick={pickMain}
      />
    </div>
  );
}

/** 이미 넣은 캐릭터 에셋 중 한 장을 대표 이미지로 올린다. */
function AssetPickDialog({
  open,
  onOpenChange,
  assets,
  onPick,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  assets: DraftImage[];
  onPick: (url: string) => void;
}) {
  const [selected, setSelected] = useState<string | null>(null);

  function close(v: boolean) {
    onOpenChange(v);
    if (!v) setSelected(null);
  }

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>캐릭터 에셋에서 대표 이미지 고르기</DialogTitle>
          <DialogDescription>
            고른 에셋이 대표 이미지가 되고, 원래 대표 이미지는 그 에셋 자리로 옮겨요. 대표 이미지는 항상 공개돼요.
          </DialogDescription>
        </DialogHeader>
        <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4">
          {assets.map((image, i) => {
            const checked = selected === image.url;
            return (
              <li key={image.id}>
                <button
                  type="button"
                  onClick={() => setSelected(checked ? null : image.url)}
                  aria-pressed={checked}
                  aria-label={`${i + 1}번 에셋 (${image.emotion || "라벨 없음"})`}
                  className={cn(
                    "relative block aspect-[3/4] w-full overflow-hidden rounded-lg bg-muted",
                    checked && "ring-2 ring-primary",
                  )}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={image.url} alt="" loading="lazy" className="size-full object-cover" />
                  <span className="absolute left-1 top-1 rounded-md bg-black/65 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                    {i + 1}
                  </span>
                  {image.hidden && (
                    <span className="absolute right-1 top-1 flex items-center gap-0.5 rounded-md bg-primary/90 px-1 py-0.5 text-[10px] font-semibold text-white">
                      <EyeOff className="size-3" />
                      비공개
                    </span>
                  )}
                  {image.emotion && (
                    <span className="absolute inset-x-0 bottom-0 truncate bg-black/55 px-1.5 py-1 text-[11px] text-white">
                      {image.emotion}
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={() => close(false)}>
            취소
          </Button>
          <Button
            type="button"
            disabled={!selected}
            onClick={() => {
              if (selected) onPick(selected);
              close(false);
            }}
          >
            대표 이미지로 정하기
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
