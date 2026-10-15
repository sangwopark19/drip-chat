"use client";

import { useState } from "react";
import { ChevronDown, History as HistoryIcon, MessageCircle, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import type { ImageBatch } from "@/lib/queries/images";
import { POINT_NAME } from "@/lib/config";
import { formatDate, relativeTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { cssAspect } from "./api";
import { ImageSettings } from "./library";
import type { StudioConfig } from "./types";

/** 생성 기록: 한 번의 요청 단위로 묶어 보여 준다 */
export function GenerationHistory({
  batches,
  config,
  onReuse,
}: {
  batches: ImageBatch[];
  config: StudioConfig;
  onReuse: (batch: ImageBatch) => void;
}) {
  const [open, setOpen] = useState<string | null>(batches[0]?.batchId ?? null);

  if (!batches.length) {
    return (
      <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed px-6 py-16 text-center">
        <span className="flex size-12 items-center justify-center rounded-full bg-primary/12 text-primary">
          <HistoryIcon className="size-6" />
        </span>
        <p className="font-semibold">생성 기록이 없어요</p>
        <p className="text-sm text-muted-foreground">이미지를 만들면 요청마다 프롬프트와 설정이 기록돼요.</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <p className="text-xs text-muted-foreground">
        기록 {batches.length}개 · 실패한 장은 기록되지 않고 {POINT_NAME}이 자동으로 돌아가요.
      </p>
      <ul className="flex flex-col gap-2">
        {batches.map((b) => {
          const expanded = open === b.batchId;
          return (
            <li key={b.batchId}>
              <Collapsible open={expanded} onOpenChange={(v) => setOpen(v ? b.batchId : null)}>
                <div className="rounded-2xl border border-border/70 bg-card">
                  <CollapsibleTrigger asChild>
                    <button type="button" className="flex w-full items-center gap-3 p-3 text-left sm:p-4">
                      <div className="flex shrink-0 -space-x-3">
                        {b.images.slice(0, 3).map((img) => (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            key={img.id}
                            src={img.url}
                            alt=""
                            loading="lazy"
                            className="size-12 rounded-lg border-2 border-card object-cover"
                          />
                        ))}
                      </div>
                      <div className="flex min-w-0 flex-1 flex-col gap-1">
                        <p className="line-clamp-1 text-sm font-medium">{b.prompt}</p>
                        <p className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                          {b.fromChat && (
                            <span className="flex items-center gap-0.5 text-sky-400">
                              <MessageCircle className="size-3" /> 대화 장면
                            </span>
                          )}
                          <span>{b.modelName}</span>
                          <span>{config.aspectLabels[b.aspectRatio] ?? b.aspectRatio}</span>
                          <span>{b.count}장</span>
                          <span>
                            {b.totalCost.toLocaleString()} {POINT_NAME}
                          </span>
                          <span title={formatDate(b.createdAt)}>{relativeTime(b.createdAt)}</span>
                        </p>
                      </div>
                      <ChevronDown className={cn("size-4 shrink-0 text-muted-foreground transition", expanded && "rotate-180")} />
                    </button>
                  </CollapsibleTrigger>
                  <CollapsibleContent>
                    <div className="flex flex-col gap-3 border-t border-border/60 p-3 sm:p-4">
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                        {b.images.map((img) => (
                          <a
                            key={img.id}
                            href={img.url}
                            target="_blank"
                            rel="noopener"
                            className="overflow-hidden rounded-lg bg-muted"
                            style={{ aspectRatio: cssAspect(b.aspectRatio) }}
                          >
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={img.url} alt="" loading="lazy" className="size-full object-cover" />
                          </a>
                        ))}
                      </div>
                      <ImageSettings
                        image={{ ...b, cost: b.totalCost, feedback: "", count: b.count }}
                        config={config}
                      />
                      {!b.fromChat && (
                        <Button type="button" size="sm" className="w-fit" onClick={() => onReuse(b)}>
                          <RotateCcw /> 같은 설정으로 다시
                        </Button>
                      )}
                    </div>
                  </CollapsibleContent>
                </div>
              </Collapsible>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
