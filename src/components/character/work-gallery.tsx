"use client";

import { createContext, use, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight, LockKeyhole, X } from "lucide-react";
import type { CharacterImage } from "@/db/schema";
import { AreunMark } from "@/components/brand/logo";
import { Dialog, DialogClose, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { CoverArt } from "./cover-art";
import { PosterImage } from "./poster-image";

/*
 * 작품 상세의 그림. 큰 표지(WorkCover)와 썸네일 줄(WorkThumbs)은 떨어져 있지만 고른 그림을 함께 쓴다.
 * 공개 목록만 받는다. 썸네일을 고르면 표지가 바뀌고, 표지를 누르면 원본 비율로 크게 본다.
 */

type Gallery = {
  images: CharacterImage[];
  hiddenCount: number;
  name: string;
  index: number;
  select: (id: string) => void;
};

const GalleryContext = createContext<Gallery | null>(null);

function useGallery() {
  const gallery = use(GalleryContext);
  if (!gallery) throw new Error("WorkGallery 안에서만 쓸 수 있어요");
  return gallery;
}

export function WorkGallery({ images, hiddenCount = 0, name, children }: { images: CharacterImage[]; hiddenCount?: number; name: string; children: ReactNode }) {
  const [selected, select] = useState<string>();
  const index = Math.max(0, images.findIndex(img => img.id === selected));
  return <GalleryContext value={{ images, hiddenCount, name, index, select }}>{children}</GalleryContext>;
}

/** 3:4 표지. children은 그림 위에 얹는 버튼이다. 자리의 폭과 모서리는 className으로 정한다 */
export function WorkCover({ children, className }: { children?: ReactNode; className?: string }) {
  const { images, hiddenCount, name, index, select } = useGallery();
  const current = images[index];
  const many = images.length > 1;
  const step = (n: number) => select(images[(index + n + images.length) % images.length].id);
  return (
    <div className={cn("work-profile-artwork relative aspect-[3/4] overflow-hidden bg-muted", className)}>
      {current ? (
        <Dialog>
          <DialogTrigger asChild>
            <button
              type="button"
              className="absolute inset-0 cursor-zoom-in focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
              aria-label={`${name} 이미지 크게 보기 · 공개 ${images.length}장`}
            >
              <CoverArt src={current.url} priority />
            </button>
          </DialogTrigger>
          <DialogContent
            className="work-profile-artwork max-h-[96dvh] gap-3 overflow-y-auto p-3 sm:max-w-[min(90vw,48rem)]"
            overlayClassName="bg-black/70"
            showCloseButton={false}
            aria-describedby={undefined}
            onKeyDown={e => {
              if (many && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
                e.preventDefault();
                step(e.key === "ArrowLeft" ? -1 : 1);
              }
            }}
          >
            <div className="flex min-w-0 items-center justify-between gap-2">
              <DialogTitle className="min-w-0 break-words">{name}</DialogTitle>
              <DialogClose aria-label="이미지 닫기" className="grid size-11 shrink-0 place-items-center"><X /></DialogClose>
            </div>
            <div className="flex h-[min(58dvh,44rem)] items-center justify-center overflow-hidden rounded-lg bg-muted">
              <Artwork key={current.url} image={current} name={name} />
            </div>
            <div className="flex items-center justify-center gap-3">
              {many && <button type="button" className="grid size-11 shrink-0 place-items-center" aria-label="이전 이미지" onClick={() => step(-1)}><ChevronLeft /></button>}
              <p aria-live="polite" aria-atomic className="min-w-0 text-center">
                {current.emotion} <span className="ml-1 text-muted-foreground tabular-nums">{index + 1} / {images.length}</span>
              </p>
              {many && <button type="button" className="grid size-11 shrink-0 place-items-center" aria-label="다음 이미지" onClick={() => step(1)}><ChevronRight /></button>}
            </div>
            {many && <WorkThumbs />}
            {hiddenCount > 0 && (
              <p className="flex items-center justify-center gap-1.5 text-sm text-muted-foreground">
                <LockKeyhole className="size-4 shrink-0" /> 비공개 이미지 {hiddenCount}장 · 대화하면서 만나 보세요
              </p>
            )}
          </DialogContent>
        </Dialog>
      ) : <span className="grid size-full place-items-center"><AreunMark className="size-1/4" /></span>}
      {children}
    </div>
  );
}

/** 공개 이미지 전부를 한 줄로. 넘치면 옆으로 넘긴다. 비공개 이미지는 끝에 장수만 알린다 */
export function WorkThumbs({ className }: { className?: string }) {
  const { images, hiddenCount, index, select } = useGallery();
  if (images.length + hiddenCount < 2) return null;
  const tile = "relative h-[4.5rem] w-[3.375rem] shrink-0 overflow-hidden rounded-lg bg-muted";
  return (
    <div role="group" aria-label="공개 이미지" className={cn("work-profile-artwork scrollbar-none flex min-w-0 gap-2 overflow-x-auto p-0.5", className)}>
      {images.map((img, i) => (
        <button
          key={img.id}
          type="button"
          onClick={() => select(img.id)}
          className={cn(tile, i === index ? "ring-2 ring-primary" : "opacity-60 hover:opacity-100", "focus-visible:opacity-100 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary")}
          aria-pressed={i === index}
          aria-label={`${i + 1}번째 ${img.emotion} 이미지 보기`}
        >
          <PosterImage src={img.url} />
        </button>
      ))}
      {hiddenCount > 0 && (
        <span role="img" aria-label={`비공개 이미지 ${hiddenCount}장. 대화하면서 만나 보세요`} className={cn(tile, "flex flex-col items-center justify-center gap-1 text-label text-muted-foreground")}>
          <LockKeyhole aria-hidden className="size-4" />{hiddenCount}장
        </span>
      )}
    </div>
  );
}

function Artwork({ image, name }: { image: CharacterImage; name: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <span className="grid size-full place-items-center" role="img" aria-label="이미지를 불러오지 못했어요"><AreunMark className="size-1/4" /></span>;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={image.url} alt={`${name} ${image.emotion}`} draggable={false} onError={() => setFailed(true)} className="size-full object-contain" />
  );
}
