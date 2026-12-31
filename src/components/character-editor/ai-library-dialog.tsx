"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Check, ImageIcon, Loader2, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { listMyLibraryImages } from "@/app/(main)/ai-image/actions";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { IMAGE_STYLES, normalizeImageStyle } from "@/lib/image-styles";
import type { LibraryImage } from "@/lib/queries/images";
import { cn } from "@/lib/utils";

const STYLE_ALL = "__all";
const STYLE_CHIPS = [{ id: STYLE_ALL, label: "전체" }, ...IMAGE_STYLES.map(({ id, label }) => ({ id, label }))];
type Sort = "latest" | "oldest";

/**
 * 투킷 「AI 라이브러리」: 내가 AI로 만든 이미지를 골라 에셋으로 넣는다.
 * mode="main"이면 한 장만 골라 대표 이미지로 정하고, "cover"면 목록 썸네일로, "replace"면 한 장만 골라 에셋 그림을 바꾼다.
 * "reference"는 AI 이미지 생성 화면의 레퍼런스 이미지 한 장을 고른다.
 */
export function AiLibraryDialog({
  open,
  onOpenChange,
  mode = "asset",
  remaining,
  allowAdult,
  existingUrls,
  onAdd,
  onGenerate,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mode?: "asset" | "main" | "cover" | "replace" | "reference";
  remaining: number;
  /** 성인 캐릭터면 성인 이미지도 고를 수 있다 */
  allowAdult: boolean;
  /** 고를 수 없는 이미지 (에셋: 이미 넣은 이미지, 대표·썸네일: 지금 그 자리의 이미지) */
  existingUrls: string[];
  onAdd: (urls: string[]) => void;
  /** 비었을 때 「AI 이미지 생성하기」: 주면 제작 화면의 AI 생성 창을 연다 (없으면 AI 이미지 화면을 새 탭으로) */
  onGenerate?: () => void;
}) {
  const [images, setImages] = useState<LibraryImage[] | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [style, setStyle] = useState(STYLE_ALL);
  const [sort, setSort] = useState<Sort>("latest");

  useEffect(() => {
    if (!open || images) return;
    let cancelled = false;
    void listMyLibraryImages().then((res) => {
      if (cancelled) return;
      if (!res.ok) {
        toast.error(res.error);
        setImages([]);
      } else setImages(res.data);
    });
    return () => {
      cancelled = true;
    };
  }, [open, images]);

  const isMain = mode === "main";
  const single = mode !== "asset";
  const existing = useMemo(() => new Set(existingUrls), [existingUrls]);
  const visible = useMemo(() => {
    const list = (images ?? []).filter((i) => style === STYLE_ALL || normalizeImageStyle(i.style) === style);
    // 서버는 최신순으로 준다.
    return sort === "oldest" ? [...list].reverse() : list;
  }, [images, style, sort]);

  function toggle(img: LibraryImage) {
    if (img.isAdult && !allowAdult) return void toast.info("성인 이미지는 성인 캐릭터에만 넣을 수 있어요");
    if (existing.has(img.url)) {
      return void toast.info(isMain ? "지금 대표 이미지예요" : mode === "cover" ? "지금 썸네일이에요" : "이미 에셋에 들어 있는 이미지예요");
    }
    setSelected((prev) => {
      if (prev.includes(img.url)) return prev.filter((u) => u !== img.url);
      if (single) return [img.url];
      if (prev.length >= remaining) {
        toast.info(`에셋은 ${remaining}장 더 넣을 수 있어요`);
        return prev;
      }
      return [...prev, img.url];
    });
  }

  function close(v: boolean) {
    onOpenChange(v);
    if (!v) {
      setSelected([]);
      // 다음에 열 때 새로 만든 이미지까지 다시 불러온다.
      setImages(null);
    }
  }

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="flex max-h-[92dvh] flex-col gap-3 sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>AI 라이브러리</DialogTitle>
          <DialogDescription className="sr-only">
            {isMain
              ? "AI로 만든 이미지 한 장을 대표 이미지로 정해요."
              : mode === "cover"
                ? "AI로 만든 이미지 한 장을 목록 썸네일로 정해요."
                : mode === "reference"
                ? "AI로 만든 이미지 한 장을 레퍼런스 이미지로 골라요."
                : "AI로 만든 이미지를 골라 에셋으로 넣어요."}
          </DialogDescription>
        </DialogHeader>
        {images === null ? (
          <div className="flex justify-center py-16">
            <Loader2 className="size-6 animate-spin text-muted-foreground" />
          </div>
        ) : images.length === 0 ? (
          <div className="flex flex-col items-center gap-3 py-12 text-center">
            <ImageIcon className="size-8 text-muted-foreground" />
            <p className="text-sm font-semibold">아직 AI로 생성된 이미지가 없어요</p>
            <p className="whitespace-pre-line text-xs leading-relaxed text-muted-foreground">
              {"AI로 이미지를 생성하면 라이브러리에 저장되며\n언제든지 에셋으로 추가할 수 있어요\nAI로 이미지를 생성해 보세요!"}
            </p>
            {onGenerate ? (
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  close(false);
                  onGenerate();
                }}
                className="bg-primary mt-1 text-primary-foreground"
              >
                <Sparkles /> AI 이미지 생성하기
              </Button>
            ) : (
              <Button asChild size="sm" className="mt-1">
                <Link href="/ai-image" target="_blank">
                  <Sparkles /> AI 이미지 생성하기
                </Link>
              </Button>
            )}
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm font-semibold">
                AI 생성 이미지 <span className="tabular-nums text-primary">{images.length}</span>
              </p>
              <Select value={sort} onValueChange={(v) => setSort(v as Sort)}>
                <SelectTrigger size="sm" className="w-28" aria-label="정렬">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent align="end">
                  <SelectItem value="latest">최신순</SelectItem>
                  <SelectItem value="oldest">오래된순</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="scrollbar-none -mx-1 flex gap-1.5 overflow-x-auto px-1">
              {STYLE_CHIPS.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setStyle(s.id)}
                  aria-pressed={style === s.id}
                  className={cn(
                    "h-8 shrink-0 rounded-full border px-3 text-xs font-medium transition-colors",
                    style === s.id
                      ? "border-foreground bg-foreground text-background"
                      : "border-border text-muted-foreground hover:text-foreground",
                  )}
                >
                  {s.label}
                </button>
              ))}
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto">
              {visible.length === 0 ? (
                <p className="py-12 text-center text-sm text-muted-foreground">선택한 조건에 맞는 이미지가 없어요</p>
              ) : (
                <ul className="grid grid-cols-4 gap-1.5">
                  {visible.map((img) => {
                    const checked = selected.includes(img.url);
                    const disabled = (img.isAdult && !allowAdult) || existing.has(img.url);
                    return (
                      <li key={img.id}>
                        <button
                          type="button"
                          onClick={() => toggle(img)}
                          aria-pressed={checked}
                          aria-label={checked ? "선택 해제" : "선택"}
                          className={cn(
                            "relative block aspect-square w-full overflow-hidden rounded-lg bg-muted",
                            checked && "ring-2 ring-primary ring-offset-1 ring-offset-background",
                            disabled && "opacity-40",
                          )}
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={img.url} alt="" loading="lazy" className="size-full object-cover" />
                          {img.isAdult && (
                            <span className="absolute left-1 top-1 rounded bg-red-600 px-1 text-xs font-bold text-white">19</span>
                          )}
                          {img.pro && (
                            <span className="absolute bottom-0 right-0 rounded-tl-md bg-black/50 px-1.5 py-0.5 text-xs text-white">PRO</span>
                          )}
                          <span
                            className={cn(
                              "absolute right-1 top-1 flex size-5 items-center justify-center rounded-full border-2 border-white",
                              checked ? "bg-primary" : "bg-black/40",
                            )}
                          >
                            {checked && <Check className="size-3 text-white" />}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>
        )}
        {images !== null && images.length > 0 && (
          <DialogFooter className="flex-row items-center justify-between sm:justify-between">
            <p className="text-sm text-muted-foreground">
              <span className="tabular-nums font-semibold text-foreground">{selected.length}</span>장의 이미지 선택
            </p>
            <Button
              type="button"
              disabled={!selected.length}
              onClick={() => {
                onAdd(selected);
                close(false);
              }}
              className="bg-primary text-primary-foreground hover:bg-primary/90"
            >
              선택 완료
            </Button>
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}
