import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { NIGHT_CLASS, NIGHT_STYLE } from "./palette";

/** 운세 화면의 바탕 */
export function FortuneStage({ children }: { children: ReactNode }) {
  return (
    <div className={cn(NIGHT_CLASS, "min-h-[calc(100dvh-var(--header-height))] w-full")} style={NIGHT_STYLE}>
      <div className="mx-auto flex w-full max-w-xl flex-col gap-4 px-[var(--catalog-gutter)] pb-10 pt-6 sm:pt-8">{children}</div>
    </div>
  );
}

export function PreviewBanner({ children }: { children: ReactNode }) {
  return <p className="rounded-xl border border-dashed border-border px-3 py-2 text-xs text-muted-foreground">{children}</p>;
}
