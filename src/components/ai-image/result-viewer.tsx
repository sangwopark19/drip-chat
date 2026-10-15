"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ChevronLeft, ChevronRight, CornerUpLeft, ImageIcon, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { addImagesToCharacter } from "@/app/(main)/ai-image/actions";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { cssAspect } from "./api";
import { ImageActionBar, ImageRating } from "./image-actions";
import type { ResultImage, StudioCharacter } from "./types";

export type AssetTarget = { characterId: string; characterName: string; returnTo: string };

/** 방금 만든 이미지 보기: 이전/다음, 저장, 에셋 추가, 대표 이미지, 별점, 신고 */
export function ResultViewer({
  images,
  characters,
  defaultCharacterId,
  target,
  generating,
  pendingCount,
  aspectRatio,
  onImageChange,
}: {
  images: ResultImage[];
  characters: StudioCharacter[];
  defaultCharacterId?: string | null;
  target?: AssetTarget | null;
  generating: boolean;
  pendingCount: number;
  aspectRatio: string;
  onImageChange: (image: ResultImage) => void;
}) {
  const router = useRouter();
  const [index, setIndex] = useState(0);
  const [adding, startAdding] = useTransition();
  const current = images[Math.min(index, images.length - 1)];

  if (generating) {
    return (
      <div className="flex flex-col gap-3 rounded-2xl border border-border/70 bg-card p-4 sm:p-5">
        <h2 className="text-base font-semibold">결과</h2>
        <div className="grid grid-cols-2 gap-2">
          {Array.from({ length: pendingCount }, (_, i) => (
            <div
              key={i}
              className="flex animate-pulse items-center justify-center rounded-xl bg-muted"
              style={{ aspectRatio: cssAspect(aspectRatio) }}
            >
              <Loader2 className="size-6 animate-spin text-muted-foreground" />
            </div>
          ))}
        </div>
        <p className="text-center text-xs text-muted-foreground">이미지를 그리고 있어요…</p>
      </div>
    );
  }

  if (!current) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-border px-6 py-16 text-center">
        <span className="flex size-12 items-center justify-center rounded-full bg-primary/12 text-primary">
          <ImageIcon className="size-6" />
        </span>
        <div className="flex flex-col gap-1">
          <p className="font-semibold">여기에 결과가 나타나요</p>
          <p className="text-sm text-muted-foreground">프롬프트와 옵션을 고른 뒤 이미지를 만들어 보세요.</p>
        </div>
      </div>
    );
  }

  const position = images.indexOf(current);

  function addToTarget() {
    if (!target || !current) return;
    startAdding(async () => {
      const res = await addImagesToCharacter({ generationIds: [current.id], characterId: target.characterId, emotion: "기본" });
      if (!res.ok) return void toast.error(res.error);
      toast.success(`${target.characterName}에 에셋을 추가했어요. 감정 라벨을 바꿔 주세요`);
      router.push(target.returnTo);
    });
  }

  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-border/70 bg-card p-4 sm:p-5">
      <div className="flex items-center justify-between">
        <h2 className="text-base font-semibold">결과</h2>
        <span className="text-xs tabular-nums text-muted-foreground">
          {position + 1} / {images.length}
        </span>
      </div>
      <div className="relative overflow-hidden rounded-xl bg-muted" style={{ aspectRatio: cssAspect(current.aspectRatio) }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={current.url} alt="생성한 이미지" className="size-full object-contain" />
        {images.length > 1 && (
          <>
            <Button
              type="button"
              variant="secondary"
              size="icon"
              onClick={() => setIndex((position - 1 + images.length) % images.length)}
              className="absolute left-2 top-1/2 -translate-y-1/2 rounded-full bg-black/55 text-white hover:bg-black/70"
              aria-label="이전 이미지"
            >
              <ChevronLeft />
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="icon"
              onClick={() => setIndex((position + 1) % images.length)}
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full bg-black/55 text-white hover:bg-black/70"
              aria-label="다음 이미지"
            >
              <ChevronRight />
            </Button>
          </>
        )}
      </div>
      {images.length > 1 && (
        <div className="scrollbar-none flex gap-1.5 overflow-x-auto">
          {images.map((img, i) => (
            <button
              key={img.id}
              type="button"
              onClick={() => setIndex(i)}
              className={cn(
                "size-14 shrink-0 overflow-hidden rounded-lg border-2",
                i === position ? "border-primary" : "border-transparent opacity-70 hover:opacity-100",
              )}
              aria-label={`${i + 1}번 이미지 보기`}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={img.url} alt="" className="size-full object-cover" />
            </button>
          ))}
        </div>
      )}

      {target && (
        <Button type="button" onClick={addToTarget} disabled={adding} className="bg-brand h-10 font-semibold text-white">
          {adding ? <Loader2 className="animate-spin" /> : <CornerUpLeft />}
          {target.characterName}에 추가하고 돌아가기
        </Button>
      )}
      <ImageActionBar image={current} characters={characters} defaultCharacterId={defaultCharacterId} />
      <ImageRating
        key={current.id}
        image={current}
        onSaved={(rating, feedback) => onImageChange({ ...current, rating, feedback })}
      />
    </div>
  );
}
