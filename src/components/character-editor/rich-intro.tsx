"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { AlignCenter, Bold, FoldVertical, Italic, Square, Underline } from "lucide-react";
import { designClass } from "@/components/character/design-view";
import type { ImageAsset } from "@/lib/chat-markdown";
import { designHtml } from "@/lib/design-html";
import { INTRO_HTML_MAX } from "@/lib/intro-design";
import type { StatusTemplateNode } from "@/lib/status-template";
import { cn } from "@/lib/utils";
import { Button } from "./button";
import { InputBox } from "./field";

export function escapedText(text: string) {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replace(/\r?\n/g, "<br>");
}

// 클립보드·저장 원문을 브라우저에 그대로 파싱시키지 않는다. 허용한 요소로만 편집 DOM을 만든다.
function picture(asset: ImageAsset) {
  const img = document.createElement("img");
  img.dataset.introCode = asset.code;
  img.alt = asset.alt;
  img.src = asset.url;
  img.draggable = false;
  img.className = "my-2 max-w-full rounded-lg";
  return img;
}

function fragment(nodes: StatusTemplateNode[], assets: ImageAsset[] = []): DocumentFragment {
  const part = document.createDocumentFragment();
  for (const n of nodes) {
    if (typeof n === "string") {
      for (const item of n.split(/(img:\[[^\]\n]{1,40}\])/gi)) {
        const code = /^img:\[(.+)\]$/i.exec(item)?.[1]?.toLowerCase();
        const asset = code && assets.find(a => a.code.toLowerCase() === code);
        if (item) part.append(asset ? picture(asset) : item);
      }
    } else {
      const el = document.createElement(n.t);
      for (const [prop, value] of n.a?.style ?? []) el.style.setProperty(prop, value);
      if (n.a?.open) el.setAttribute("open", "");
      if (n.c) el.append(fragment(n.c, assets));
      part.append(el);
    }
  }
  return part;
}

const marks = [
  { name: "굵게", tag: "strong", icon: Bold },
  { name: "기울임", tag: "em", icon: Italic },
  { name: "밑줄", tag: "u", icon: Underline },
  { name: "가운데 정렬", tag: "div", style: "text-align:center", icon: AlignCenter },
  { name: "테두리", tag: "div", style: "border:1px solid #9383bc;border-radius:12px;padding:12px", icon: Square },
  { name: "접기", tag: "details", icon: FoldVertical },
];

export function RichIntro({ assets, source, change, invalid, insertRef }: {
  assets: ImageAsset[];
  source: string; change: (s: string) => void; invalid: boolean;
  insertRef: React.RefObject<((code: string) => void) | null>;
}) {
  const field = useRef<HTMLDivElement>(null);
  const written = useRef<string | null>(null);
  const selection = useRef<Range | null>(null);
  const [notice, setNotice] = useState("");
  const [color, setColor] = useState("#7256ac");
  const [background, setBackground] = useState("#ede6ff");

  // 본인이 친 글을 매번 덮어쓰면 한글 조합·선택·실행 취소가 깨진다.
  useLayoutEffect(() => {
    if (!field.current || written.current === source) return;
    field.current.replaceChildren(fragment(designHtml(source).nodes, assets));
    selection.current = null;
    written.current = source;
  }, [source, assets]);

  function remember() {
    const s = window.getSelection();
    if (!s?.rangeCount) return;
    const range = s.getRangeAt(0);
    if (field.current?.contains(range.commonAncestorContainer)) selection.current = range.cloneRange();
  }

  function sync() {
    const root = field.current!;
    const copy = root.querySelector("img") ? root.cloneNode(true) as HTMLDivElement : root;
    for (const image of copy.querySelectorAll("img")) {
      image.replaceWith(image.dataset.introCode ? "img:[" + image.dataset.introCode + "]" : "");
    }
    const value = copy.innerHTML;
    written.current = value;
    change(value);
    remember();
  }

  function insert(build: (content: DocumentFragment) => Node, replace = false) {
    const root = field.current!;
    const range = selection.current ?? document.createRange();
    if (!root.contains(range.commonAncestorContainer)) {
      range.selectNodeContents(root);
      range.collapse(false);
    }
    if (replace) range.deleteContents();
    const node = build(range.extractContents());
    const last = node instanceof DocumentFragment ? node.lastChild : node;
    range.insertNode(node);
    if (last) range.setStartAfter(last);
    range.collapse(true);
    root.focus({ preventScroll: true });
    const s = window.getSelection();
    s?.removeAllRanges();
    s?.addRange(range);
    sync();
  }

  useLayoutEffect(() => {
    insertRef.current = code => {
      const asset = assets.find(a => a.code === code);
      if (asset) insert(() => picture(asset));
    };
    return () => { insertRef.current = null; };
  });

  function wrap(tag: string, style?: string) {
    insert(content => {
      const el = document.createElement(tag);
      if (style) el.style.cssText = style;
      if (tag === "details") {
        const summary = document.createElement("summary");
        summary.textContent = "더 보기";
        el.append(summary);
        el.setAttribute("open", "");
      }
      el.append(content.hasChildNodes() ? content : "내용");
      return el;
    });
  }

  return (
    <div className="flex min-w-0 flex-col gap-2" data-track-mask>
      <div role="group" aria-label="바로 꾸미기" className="flex flex-wrap items-center gap-1">
        {marks.map(({ name, tag, style, icon: Icon }) => (
          <Button key={name} type="button" variant="ghost" size="icon-lg" className="[&_svg]:size-4" title={name} aria-label={name}
            onMouseDown={e => e.preventDefault()} onClick={() => wrap(tag, style)}><Icon /></Button>
        ))}
        <label className="flex items-center gap-1 px-1 text-xs">글자색
          <input type="color" value={color} className="size-11 cursor-pointer bg-transparent" onChange={e => setColor(e.target.value)} />
        </label>
        <Button size="sm" type="button" variant="outline" onClick={() => wrap("span", "color:" + color)}>글자색 적용</Button>
        <label className="flex items-center gap-1 px-1 text-xs">배경색
          <input type="color" value={background} className="size-11 cursor-pointer bg-transparent" onChange={e => setBackground(e.target.value)} />
        </label>
        <Button size="sm" type="button" variant="outline" onClick={() => wrap("span", "background-color:" + background)}>배경 적용</Button>
      </div>
      <InputBox count={source.length} max={INTRO_HTML_MAX} invalid={invalid}>
        <div id="character-description" ref={field} role="textbox" aria-label="작품 소개 꾸미기" aria-multiline contentEditable
          className={cn(designClass, "max-h-[50dvh] min-h-44 overflow-y-auto p-3 text-base leading-relaxed outline-none empty:before:text-muted-foreground empty:before:content-['글을_입력하고_선택해서_꾸며_보세요']")}
          onSelect={remember} onBlur={remember} onInput={sync} onDrop={e => e.preventDefault()}
          onPaste={e => {
            e.preventDefault();
            const html = e.clipboardData.getData("text/html");
            const plain = e.clipboardData.getData("text/plain");
            const raw = html || escapedText(plain);
            const cleaned = designHtml(raw);
            if (raw.length > INTRO_HTML_MAX || cleaned.error) {
              setNotice("한 번에 가져올 수 있는 분량을 넘었어요. 글을 나눠 붙이거나 HTML에서 원문을 확인하세요.");
              return;
            }
            const part = fragment(cleaned.nodes);
            if (!part.hasChildNodes()) {
              setNotice("가져올 수 있는 글이 없어요. 그림은 공개 에셋에서 넣어 주세요.");
              return;
            }
            remember();
            insert(() => part, true);
            setNotice(cleaned.issues.length ? "일부 서식을 제외했어요. " + cleaned.issues.slice(0, 4).join(" · ") : "");
          }} />
      </InputBox>
      {notice && <p role="status" className="text-xs text-muted-foreground">{notice}</p>}
    </div>
  );
}
