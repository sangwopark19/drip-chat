"use client";

import { useState } from "react";
import type { CharacterImage } from "@/db/schema";
import { cn } from "@/lib/utils";

export function ProfileGallery({ images, name }: { images: CharacterImage[]; name: string }) {
  const [index, setIndex] = useState(0);
  const current = images[index];
  return (
    <div className="flex flex-col gap-2">
      <div className="relative aspect-[3/4] w-full overflow-hidden rounded-2xl bg-muted">
        {current && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={current.url} alt={`${name} ${current.emotion}`} className="size-full object-cover" />
        )}
        {images.length > 1 && (
          <span className="absolute bottom-2 right-2 rounded-md bg-black/60 px-2 py-0.5 text-xs text-white">
            {current?.emotion} · {index + 1}/{images.length}
          </span>
        )}
      </div>
      {images.length > 1 && (
        <div className="scrollbar-none flex gap-1.5 overflow-x-auto">
          {images.map((img, i) => (
            <button
              key={img.id}
              type="button"
              onClick={() => setIndex(i)}
              className={cn("size-14 shrink-0 overflow-hidden rounded-lg ring-2 ring-transparent", i === index && "ring-primary")}
              aria-label={`${img.emotion} 이미지 보기`}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={img.url} alt="" className="size-full object-cover" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
