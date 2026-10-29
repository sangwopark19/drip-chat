"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Check, ImageIcon, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { listMyLibraryImages } from "@/app/(main)/ai-image/actions";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { LibraryImage } from "@/lib/queries/images";
import { cn } from "@/lib/utils";

const STYLE_ALL = "__all";

/**
 * "AI 라이브러리에서 가져오기": 내가 만든 이미지를 여러 장 골라 에셋으로 넣는다.
 * mode="main"이면 한 장만 골라 대표 이미지로 정한다.
 */
export function AiLibraryDialog({
  open,
  onOpenChange,
  mode = "asset",
  remaining,
  allowAdult,
  existingUrls,
  styles,
  onAdd,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mode?: "asset" | "main";
  remaining: number;
  /** 성인 캐릭터면 성인 이미지도 고를 수 있다 */
  allowAdult: boolean;
  /** 고를 수 없는 이미지 (에셋: 이미 넣은 이미지, 대표: 지금 대표 이미지) */
  existingUrls: string[];
  styles: { id: string; label: string }[];
  onAdd: (urls: string[]) => void;
}) {
  const [images, setImages] = useState<LibraryImage[] | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [style, setStyle] = useState(STYLE_ALL);
  const [sort, setSort] = useState<"recent" | "rating">("recent");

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
  const existing = useMemo(() => new Set(existingUrls), [existingUrls]);
  const usedStyles = useMemo(() => {
    const ids = new Set((images ?? []).map((i) => i.style));
    return styles.filter((s) => s.id && ids.has(s.id));
  }, [images, styles]);
  const visible = useMemo(() => {
    const list = (images ?? []).filter((i) => style === STYLE_ALL || i.style === style);
    return sort === "rating" ? [...list].sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0)) : list;
  }, [images, style, sort]);

  function toggle(img: LibraryImage) {
    if (img.isAdult && !allowAdult) return void toast.info("성인 이미지는 성인 캐릭터에만 넣을 수 있어요");
    if (existing.has(img.url)) {
      return void toast.info(isMain ? "지금 대표 이미지예요" : "이미 에셋에 들어 있는 이미지예요");
    }
    setSelected((prev) => {
      if (prev.includes(img.url)) return prev.filter((u) => u !== img.url);
      if (isMain) return [img.url];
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
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{isMain ? "AI 라이브러리에서 대표 이미지 고르기" : "AI 라이브러리에서 가져오기"}</DialogTitle>
          <DialogDescription>
            {isMain
              ? "AI 이미지에서 만든 이미지 한 장을 대표 이미지로 정해요."
              : `AI 이미지에서 만든 이미지를 골라 에셋으로 넣어요. 남은 자리 ${remaining}장.`}
          </DialogDescription>
        </DialogHeader>
        {images === null ? (
          <div className="flex justify-center py-16">
            <Loader2 className="size-6 animate-spin text-muted-foreground" />
          </div>
        ) : images.length === 0 ? (
          <div className="flex flex-col items-center gap-3 py-12 text-center text-sm text-muted-foreground">
            <ImageIcon className="size-7" />
            아직 만든 AI 이미지가 없어요.
            <Button asChild variant="outline" size="sm">
              <Link href="/ai-image" target="_blank">
                AI 이미지 만들러 가기
              </Link>
            </Button>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            <div className="scrollbar-none flex gap-1 overflow-x-auto">
              {[{ id: STYLE_ALL, label: "전체" }, ...usedStyles].map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setStyle(s.id)}
                  className={cn(
                    "h-7 shrink-0 rounded-full px-2.5 text-xs font-medium",
                    style === s.id ? "bg-foreground text-background" : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {s.label}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setSort(sort === "recent" ? "rating" : "recent")}
                className="ml-auto h-7 shrink-0 rounded-full px-2.5 text-xs text-muted-foreground hover:text-foreground"
              >
                {sort === "recent" ? "최신순" : "별점순"}
              </button>
            </div>
            <ul className="grid grid-cols-3 gap-1.5 sm:grid-cols-5">
              {visible.map((img) => {
                const checked = selected.includes(img.url);
                const disabled = (img.isAdult && !allowAdult) || existing.has(img.url);
                return (
                  <li key={img.id}>
                    <button
                      type="button"
                      onClick={() => toggle(img)}
                      aria-pressed={checked}
                      className={cn(
                        "relative block aspect-square w-full overflow-hidden rounded-lg bg-muted",
                        checked && "ring-2 ring-primary",
                        disabled && "opacity-40",
                      )}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={img.url} alt="" loading="lazy" className="size-full object-cover" />
                      {img.isAdult && (
                        <span className="absolute left-1 top-1 rounded bg-red-600 px-1 text-[10px] font-bold text-white">19</span>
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
          </div>
        )}
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={() => close(false)}>
            취소
          </Button>
          <Button
            type="button"
            disabled={!selected.length}
            onClick={() => {
              onAdd(selected);
              close(false);
            }}
          >
            {isMain ? "대표 이미지로 정하기" : `${selected.length}장 가져오기`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
