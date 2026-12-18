"use client";

import { useState } from "react";
import { ChevronLeft, ChevronRight, LockKeyhole, X } from "lucide-react";
import type { CharacterImage } from "@/db/schema";
import { AreunMark } from "@/components/brand/logo";
import { Dialog, DialogClose, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

/** 공개 목록만 받는다. 원래 3:4 구도에는 글자를 얹지 않고, 열면 원본 비율로 비교한다. */
export function ProfileGallery({ images, hiddenCount = 0, name }: { images: CharacterImage[]; hiddenCount?: number; name: string }) {
  const [selected, setSelected] = useState<string>();
  const index = Math.max(0, images.findIndex(img => img.id === selected));
  const current = images[index];
  const many = images.length > 1;
  const step = (n: number) => setSelected(images[(index + n + images.length) % images.length].id);
  const frame = "relative flex aspect-[3/4] w-full items-center justify-center overflow-hidden rounded-[10px] bg-muted lg:rounded-[14px]";
  if (!current) return <div className={frame}><AreunMark className="size-1/4" /></div>;
  return (
    <Dialog>
      <DialogTrigger asChild>
        <button
          type="button"
          className={cn(frame, "cursor-zoom-in focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary")}
          aria-label={`${name} 이미지 크게 보기 · 공개 ${images.length}장`}
        >
          <Artwork key={current.url} image={current} name={name} />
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
          <Artwork key={current.url} image={current} name={name} full />
        </div>
        <div className="flex items-center justify-center gap-3">
          {many && <button type="button" className="grid size-11 shrink-0 place-items-center" aria-label="이전 이미지" onClick={() => step(-1)}><ChevronLeft /></button>}
          <p aria-live="polite" aria-atomic className="min-w-0 text-center">
            {current.emotion} <span className="ml-1 text-muted-foreground tabular-nums">{index + 1} / {images.length}</span>
          </p>
          {many && <button type="button" className="grid size-11 shrink-0 place-items-center" aria-label="다음 이미지" onClick={() => step(1)}><ChevronRight /></button>}
        </div>
        {many && (
          <div className="flex min-w-0 gap-2 overflow-x-auto p-1">
            {images.map((img, i) => (
              <button
                key={img.id}
                type="button"
                onClick={() => setSelected(img.id)}
                className={cn("h-16 w-12 shrink-0 overflow-hidden rounded-md bg-muted", i === index && "ring-2 ring-primary ring-offset-2 ring-offset-popover")}
                aria-pressed={i === index}
                aria-label={`${i + 1}번째 ${img.emotion} 이미지 보기`}
              >
                <Artwork image={img} name="" />
              </button>
            ))}
          </div>
        )}
        {hiddenCount > 0 && (
          <p className="flex items-center justify-center gap-1.5 text-sm text-muted-foreground">
            <LockKeyhole className="size-4 shrink-0" /> 비공개 이미지 {hiddenCount}장 · 대화하면서 만나 보세요
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
}

function Artwork({ image, name, full }: { image: CharacterImage; name: string; full?: boolean }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <span className="grid size-full place-items-center" role="img" aria-label="이미지를 불러오지 못했어요"><AreunMark className="size-1/4" /></span>;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={image.url} alt={name ? `${name} ${image.emotion}` : ""} draggable={false}
      onError={() => setFailed(true)} className={cn("size-full", full ? "object-contain" : "object-cover")} />
  );
}
