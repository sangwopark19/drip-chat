"use client";

import { useState } from "react";
import { LockKeyhole } from "lucide-react";
import type { CharacterImage } from "@/db/schema";
import { cn } from "@/lib/utils";

/**
 * 프로필 갤러리. 비공개 에셋(hidden)은 서버에서 빼고 넘기며, 개수만 알려 준다
 * (대화 중 등장하면 그 방에서 해금된다). 비공개 이미지 주소가 클라이언트로 가지 않게 한다.
 */
export function ProfileGallery({ images: visible, hiddenCount = 0, name }: { images: CharacterImage[]; hiddenCount?: number; name: string }) {
  const [index, setIndex] = useState(0);
  const current = visible[index] ?? visible[0];
  return (
    <div className="flex min-w-0 flex-col gap-2.5">
      <div className="relative aspect-[3/4] w-full overflow-hidden rounded-2xl border border-black/5 bg-muted shadow-sm lg:rounded-3xl">
        {current && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={current.url} alt={`${name} ${current.emotion}`} className="size-full object-cover" />
        )}
        {visible.length > 1 && (
          <span className="absolute bottom-3 right-3 rounded-full bg-black/55 px-2.5 py-1 text-xs font-medium text-white backdrop-blur">
            {current?.emotion} · {index + 1}/{visible.length}
          </span>
        )}
      </div>
      {visible.length > 1 && (
        <div className="scrollbar-none flex gap-2 overflow-x-auto p-0.5">
          {visible.map((img, i) => (
            <button
              key={img.id}
              type="button"
              onClick={() => setIndex(i)}
              className={cn(
                "size-14 shrink-0 overflow-hidden rounded-xl opacity-70 ring-2 ring-transparent transition hover:opacity-100",
                i === index && "opacity-100 ring-primary",
              )}
              aria-label={`${img.emotion} 이미지 보기`}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={img.url} alt="" className="size-full object-cover" />
            </button>
          ))}
        </div>
      )}
      {hiddenCount > 0 && (
        <p className="flex items-center justify-center gap-2 rounded-xl border border-dashed px-3 py-2.5 text-xs text-muted-foreground">
          <LockKeyhole className="size-4 shrink-0 text-primary" />
          비공개 이미지 {hiddenCount}장 — 대화하면서 만나 보세요
        </p>
      )}
    </div>
  );
}
