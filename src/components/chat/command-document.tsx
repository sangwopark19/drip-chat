import { Fragment } from "react";
import { DesignView } from "@/components/character/design-view";
import { SLOT } from "@/lib/command-template";
import { type BodyImages } from "@/lib/chat-markdown";
import { documentParts, FORMAT_LABEL, type ReplyLayout } from "@/lib/reply-layout";
import { cn } from "@/lib/utils";
import { Blocks } from "./message-body";

export function CommandDocument({ layout, text, images, className }: {
  layout: ReplyLayout;
  text: string;
  images: BodyImages;
  className?: string;
}) {
  const content = documentParts(layout, text, images);
  return (
    <article className={cn("flex min-w-0 flex-col gap-3 rounded-xl border bg-card p-4 break-words", className)}>
      <header className="text-xs font-semibold text-muted-foreground">
        {FORMAT_LABEL[content.format]}{layout.incomplete && " · 중단된 답변"}
      </header>
      {content.format === "custom" ? (
        <DesignView nodes={content.template.nodes} rows={content.rows.length} text={(s, index) => s.split(SLOT).map((part, i) => {
          const row = index === undefined ? undefined : content.rows[index];
          if (part === "{{본문}}") return <Blocks key={i} blocks={content.post} />;
          if (part === "{{내용}}" && row) return <Blocks key={i} blocks={row.blocks} />;
          return <Fragment key={i}>{part === "{{제목}}" ? content.title : part === "{{이름}}" ? row?.name : part}</Fragment>;
        })} />
      ) : content.format === "board" ? (
        <>
          <h3 className="text-lg font-bold">{content.title}</h3>
          <Blocks blocks={content.post} />
          <h4 className="border-t pt-3 text-sm font-semibold">댓글</h4>
          <Blocks blocks={content.comments} />
        </>
      ) : content.format === "messenger" ? (
        <ol className="divide-y">
          {content.rows.map(({ name, blocks }, i) => (
            <li key={i} className="flex flex-col gap-1 py-2 first:pt-0 last:pb-0">
              <strong className="text-sm text-primary">{name}</strong>
              <Blocks blocks={blocks} />
            </li>
          ))}
        </ol>
      ) : <Blocks blocks={content.blocks} />}
      {(layout.incomplete || content.format !== layout.format || layout.format === "custom") && text && (
        <details className="text-sm"><summary className="cursor-pointer text-muted-foreground">원문 보기</summary>
          <pre className="mt-2 whitespace-pre-wrap break-words">{text}</pre>
        </details>
      )}
    </article>
  );
}
