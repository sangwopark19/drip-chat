import { createElement, type ReactNode } from "react";
import { Blocks } from "@/components/chat/message-body";
import { publicText } from "@/lib/character-intro";
import type { MdBlock, MdInline } from "@/lib/chat-markdown";
import type { IntroContent } from "@/lib/intro-design";
import { styleKey, type StatusTemplateNode } from "@/lib/status-template";

// 이름에 서식·이미지 코드가 있어도 문법이 되지 않게 파싱한 뒤 글에만 채운다.
function fillBlocks(blocks: MdBlock[], name: string): MdBlock[] {
  const inline = (items: MdInline[]): MdInline[] => items.map(item => {
    if ("children" in item) return { ...item, children: inline(item.children) };
    if ("text" in item) return { ...item, text: publicText(item.text, name) };
    return item;
  });
  return blocks.map(block => {
    switch (block.type) {
      case "heading":
      case "paragraph": return { ...block, children: inline(block.children) };
      case "quote": return { ...block, children: fillBlocks(block.children, name) };
      case "list": return { ...block, items: block.items.map(inline) };
      case "table": return { ...block, head: block.head.map(inline), rows: block.rows.map(row => row.map(inline)) };
      case "code": return { ...block, text: publicText(block.text, name) };
      default: return block;
    }
  });
}

function htmlNodes(nodes: StatusTemplateNode[], name: string): ReactNode {
  return nodes.map((n, key) => {
    if (typeof n === "string") return publicText(n, name);
    const style = n.a?.style ? Object.fromEntries(n.a.style.map(([k, v]) => [styleKey(k), v])) : undefined;
    return createElement(n.t, { key, style, open: n.t === "details" ? n.a?.open : undefined },
      n.t === "hr" || n.t === "br" ? undefined : htmlNodes(n.c ?? [], name));
  });
}

export function IntroBody({ content, name }: { content: IntroContent; name: string }) {
  if (content.format === "markdown") return <Blocks blocks={fillBlocks(content.blocks, name)} />;
  return (
    <div className="min-w-0 overflow-x-auto [contain:paint] [&_*]:min-w-0 [&_summary]:cursor-pointer [&_summary]:font-semibold [&_details]:py-1 [&_ul]:list-disc [&_ol]:list-decimal [&_li]:ml-5">
      {htmlNodes(content.nodes, name)}
    </div>
  );
}
