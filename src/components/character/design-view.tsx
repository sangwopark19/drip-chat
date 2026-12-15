import { createElement, Fragment, type ReactNode } from "react";
import type { IntroNode } from "@/lib/intro-design";
import { styleKey } from "@/lib/status-template";

export const designClass = "min-w-0 overflow-x-auto [contain:paint] [overflow-wrap:anywhere] [&_*]:min-w-0 [&_summary]:cursor-pointer [&_summary]:font-semibold [&_details]:py-1 [&_ul]:list-disc [&_ol]:list-decimal [&_li]:ml-5";

/** 소개와 단축어는 동일한 허용 트리만 그린다. AI 값은 React의 글자·마크다운 노드로만 채운다. */
export function DesignView({ nodes, text, rows = 0 }: {
  nodes: IntroNode[]; text: (s: string, row?: number) => ReactNode; rows?: number;
}) {
  function render(list: IntroNode[], row?: number): ReactNode {
    return list.map((node, key) => {
      if (typeof node === "string") return <Fragment key={key}>{text(node, row)}</Fragment>;
      if (node.asset) {
        // eslint-disable-next-line @next/next/no-img-element
        return <img key={key} src={node.asset.url} alt={node.asset.alt} loading="lazy" className="my-2 max-w-full rounded-lg" />;
      }
      const style = node.a?.style ? Object.fromEntries(node.a.style.map(([k, v]) => [styleKey(k), v])) : undefined;
      const element = (index?: number, elementKey = key) => createElement(node.t, { key: elementKey, style, open: node.t === "details" ? node.a?.open : undefined },
        node.t === "hr" || node.t === "br" ? undefined : render(node.c ?? [], index));
      return node.a?.repeat && row === undefined ? Array.from({ length: rows }, (_, i) => element(i, i)) : element(row);
    });
  }
  return <div className={designClass}>{render(nodes)}</div>;
}
