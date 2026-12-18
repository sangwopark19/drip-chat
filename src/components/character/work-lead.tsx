import { Quote } from "lucide-react";
import { publicText } from "@/lib/character-intro";
import { cn } from "@/lib/utils";

/** 상세 제목 아래의 한 줄 소개와 대표 대사는 각각 따로 표시한다. */
export function WorkLead({ name, tagline, quote, className }: { name: string; tagline: string; quote: string | null; className?: string }) {
  return (
    <>
      {tagline && (
        <p className={cn("-mt-1.5 break-words text-[15px] leading-relaxed text-muted-foreground lg:text-base", className)}>{publicText(tagline, name)}</p>
      )}
      {quote && (
        <blockquote className={cn("relative pt-4 lg:pt-5", className)}>
          <Quote aria-hidden className="absolute -left-1.5 -top-1 size-11 fill-muted text-muted lg:size-14" />
          <p className="relative font-serif text-[19px] leading-[1.5] tracking-tight text-foreground/90 lg:text-[22px]">“{quote}”</p>
        </blockquote>
      )}
    </>
  );
}
