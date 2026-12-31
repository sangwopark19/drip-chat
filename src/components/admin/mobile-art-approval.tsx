"use client";

import { useState } from "react";
import { ActionButton } from "@/components/admin/action-button";
import type { ActionResult } from "@/lib/actions/result";
import { cn } from "@/lib/utils";

type Art = { id: string; url: string; emotion: string };

/** 앱에 함께 공개할 그림을 눈으로 고른 뒤 승인한다. 뺀 그림은 웹에만 남는다. */
export function MobileArtApproval({ art, approve }: { art: Art[]; approve: (reason: string, art: string[]) => Promise<ActionResult<unknown>> }) {
  const [skipped, setSkipped] = useState<string[]>([]);
  const picked = art.filter((img) => !skipped.includes(img.id));
  return (
    <div className="grid justify-items-start gap-3">
      {art.length > 0 && (
        <>
          <p className="text-muted-foreground">앱에 공개할 그림 {picked.length}/{art.length} · 누르면 빠져요</p>
          <div className="flex flex-wrap gap-2" data-track-mask>
            {art.map((img, i) => {
              const on = !skipped.includes(img.id);
              return (
                <button
                  key={img.id}
                  type="button"
                  aria-pressed={on}
                  aria-label={img.emotion || `${i + 1}번째 그림`}
                  className={cn("h-44 w-32 overflow-hidden rounded-lg border-2 bg-muted", on ? "border-primary" : "border-transparent opacity-30 grayscale")}
                  onClick={() => setSkipped(on ? [...skipped, img.id] : skipped.filter((id) => id !== img.id))}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={img.url} alt="" loading="lazy" className="size-full object-cover" />
                </button>
              );
            })}
          </div>
        </>
      )}
      <ActionButton
        action={(reason) => approve(reason, picked.map((img) => img.id))}
        success="앱 공개를 승인했어요."
        confirm={{
          title: "이 제출본을 앱에서 공개할까요?",
          description: picked.length ? `그림 ${picked.length}장도 함께 공개해요.` : "그림 없이 공개해요.",
          confirmLabel: "승인",
        }}
      >
        앱 공개 승인
      </ActionButton>
    </div>
  );
}
