import { Fragment, type ReactNode } from "react";
import { parseMarkdown, type BodyImages, type MdBlock, type MdInline, type ParseState } from "@/lib/chat-markdown";
import { cn } from "@/lib/utils";

/**
 * 답변 본문. *지문* 은 흐리게 기울여, "대사" 는 밝게, **굵게**·표·인용·코드는 마크다운 모양으로 보여준다.
 * HTML 문자열을 쓰지 않고 React 요소로만 그린다 (본문의 HTML은 글자 그대로).
 */
export function MessageBody({
  text,
  className,
  images,
  slot,
}: {
  text: string;
  className?: string;
  /** 본문 이미지(img:코드, ![](주소)). 없으면 이미지 문법을 글자 그대로 보여준다 (사용자가 쓴 메시지). */
  images?: BodyImages;
  /** 본문 at 위치에 끼워 넣을 요소 (성인 장면 모드의 장면 이미지 자리) */
  slot?: { at: number; node: ReactNode };
}) {
  const options = { images };
  // 본문을 나눠 읽어도 멀티 이미지 장수 제한은 답변 전체로 센다.
  const state: ParseState = { images: 0 };
  const parts = slot
    ? [parseMarkdown(text.slice(0, slot.at).trimEnd(), options, state), parseMarkdown(text.slice(slot.at).trimStart(), options, state)]
    : [parseMarkdown(text, options, state)];
  return (
    <div className={cn("flex flex-col gap-3 break-words text-foreground/90", className)}>
      <Blocks blocks={parts[0]} />
      {slot && (
        <>
          {slot.node}
          <Blocks blocks={parts[1]} />
        </>
      )}
    </div>
  );
}

/** 마크다운 블록들 (채팅 모드 조각 화면도 표·코드·인용 블록을 이걸로 그린다) */
export function Blocks({ blocks }: { blocks: MdBlock[] }) {
  return blocks.map((block, i) => <Block key={i} block={block} />);
}

const ALIGN_CLASS = { left: "text-left", center: "text-center", right: "text-right" } as const;

function Block({ block }: { block: MdBlock }) {
  switch (block.type) {
    case "paragraph":
      return (
        <p className="whitespace-pre-wrap">
          <Inlines nodes={block.children} />
        </p>
      );
    case "heading":
      return (
        <p className={cn("whitespace-pre-wrap font-semibold text-foreground", block.level <= 2 && "text-[1.1em]")}>
          <Inlines nodes={block.children} />
        </p>
      );
    case "hr":
      return <hr className="border-border" />;
    case "list": {
      const List = block.ordered ? "ol" : "ul";
      return (
        <List className={cn("space-y-1 pl-6", block.ordered ? "list-decimal" : "list-disc")}>
          {block.items.map((item, i) => <li key={i}><Inlines nodes={item} /></li>)}
        </List>
      );
    }
    case "quote":
      return (
        <blockquote className="flex flex-col gap-2 border-l-2 border-primary/40 bg-muted/40 py-1.5 pl-3 pr-2 text-[0.95em]">
          <Blocks blocks={block.children} />
        </blockquote>
      );
    case "code":
      return (
        <pre className="whitespace-pre-wrap break-words rounded-lg bg-muted/70 px-3 py-2 font-mono text-[max(0.75rem,0.85em)] leading-relaxed text-foreground/90">
          {block.text}
        </pre>
      );
    case "table":
      return (
        <div className="max-w-full overflow-x-auto rounded-lg ring-1 ring-border">
          <table className="w-full border-collapse text-[0.9em]">
            <thead className="bg-muted/60">
              <tr>
                {block.head.map((cell, c) => (
                  <th
                    key={c}
                    className={cn(
                      "whitespace-pre-wrap border-b border-border px-2.5 py-1.5 font-semibold text-foreground",
                      ALIGN_CLASS[block.align[c] ?? "left"],
                    )}
                  >
                    <Inlines nodes={cell} />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {block.rows.map((row, r) => (
                <tr key={r} className="border-b border-border/60 last:border-0">
                  {row.map((cell, c) => (
                    <td key={c} className={cn("whitespace-pre-wrap px-2.5 py-1.5 align-top", block.align[c] && ALIGN_CLASS[block.align[c]!])}>
                      <Inlines nodes={cell} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
  }
}

/** 인라인 노드들 (채팅 모드의 지문 줄·대사 말풍선이 쓴다) */
export function Inlines({ nodes }: { nodes: MdInline[] }) {
  return nodes.map((node, i) => <Fragment key={i}>{inline(node)}</Fragment>);
}

function inline(node: MdInline): ReactNode {
  switch (node.type) {
    case "text":
      return node.text;
    case "narration":
      return (
        <span className="italic text-muted-foreground">
          <Inlines nodes={node.children} />
        </span>
      );
    case "dialogue":
      return (
        <span className="font-medium text-foreground">
          <Inlines nodes={node.children} />
        </span>
      );
    case "strong":
      return (
        <strong className="font-bold text-foreground">
          <Inlines nodes={node.children} />
        </strong>
      );
    case "code":
      return <code className="rounded bg-muted px-1 py-0.5 font-mono text-[max(0.75rem,0.85em)] not-italic">{node.text}</code>;
    case "image":
      return (
        <span className="my-1 block">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={node.src}
            alt={node.alt}
            loading="lazy"
            referrerPolicy="no-referrer"
            className="max-h-[28rem] w-auto max-w-full rounded-xl object-contain ring-1 ring-border sm:max-w-sm"
          />
        </span>
      );
  }
}
