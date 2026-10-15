import { Fragment } from "react";
import { splitSegments } from "@/lib/chat-format";
import { cn } from "@/lib/utils";

/** *지문* 은 흐리게 기울여, "대사" 는 밝게 보여준다. */
export function MessageBody({ text, className }: { text: string; className?: string }) {
  const paragraphs = text.split(/\n{2,}/);
  return (
    <div className={cn("flex flex-col gap-3 whitespace-pre-wrap break-words", className)}>
      {paragraphs.map((para, i) => (
        <p key={i}>
          {splitSegments(para).map((seg, j) => (
            <Fragment key={j}>
              {seg.kind === "narration" ? (
                <span className="italic text-muted-foreground">{seg.text}</span>
              ) : seg.kind === "dialogue" ? (
                <span className="font-medium text-foreground">{seg.text}</span>
              ) : (
                <span className="text-foreground/90">{seg.text}</span>
              )}
            </Fragment>
          ))}
        </p>
      ))}
    </div>
  );
}
