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
      {content.format === "board" ? (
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
      {(layout.incomplete || content.format !== layout.format) && text && (
        <details className="text-sm"><summary className="cursor-pointer text-muted-foreground">원문 보기</summary>
          <pre className="mt-2 whitespace-pre-wrap break-words">{text}</pre>
        </details>
      )}
    </article>
  );
}
