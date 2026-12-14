import { Sparkles } from "lucide-react";
import { AI_IMAGE_LABEL, AI_IMAGE_NOTICE } from "@/lib/ai-image-label";
import { cn } from "@/lib/utils";

/*
 * AI가 만든 이미지의 화면 표시. 그림을 가리지 않도록 그림 위가 아니라 그림 옆·아래에 둔다
 * (제작자가 표지·에셋으로 쓰는 이미지라 그림 위 워터마크는 쓰지 않는다. 파일 안의 표시는 lib/ai-image-metadata.ts).
 */

/** 그림 바로 아래에 붙이는 짧은 표시: 「AI 생성」 */
export function AiImageLabel({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1 text-[11px] text-muted-foreground", className)}>
      <Sparkles className="size-3" aria-hidden />
      {AI_IMAGE_LABEL}
    </span>
  );
}

/** 크게 보기·내려받기 옆 안내: 「AI 생성」 표시와 밖에 올릴 때 밝혀 달라는 문장 */
export function AiImageNotice({ className }: { className?: string }) {
  return (
    <p className={cn("flex items-start gap-1.5 text-xs leading-relaxed text-muted-foreground", className)}>
      <span className="shrink-0 rounded bg-secondary px-1.5 py-0.5 text-[11px] font-semibold leading-none text-foreground">{AI_IMAGE_LABEL}</span>
      <span>{AI_IMAGE_NOTICE}</span>
    </p>
  );
}
