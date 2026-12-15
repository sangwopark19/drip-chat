import { DesignView } from "./design-view";
import { Blocks } from "@/components/chat/message-body";
import { publicText } from "@/lib/character-intro";
import type { MdBlock, MdInline } from "@/lib/chat-markdown";
import type { IntroContent } from "@/lib/intro-design";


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

export function IntroBody({ content, name }: { content: IntroContent; name: string }) {
  if (content.format === "markdown") return <Blocks blocks={fillBlocks(content.blocks, name)} />;
  return <DesignView nodes={content.nodes} text={s => publicText(s, name)} />;
}
